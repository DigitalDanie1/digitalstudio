// 지속 모드 (api 182): 고른 영상들을 1차 컷까지 저절로 이어서 돌려요.
//  소스 확인 → 영상 받기 → 가안 → (가안은 AI 가 골라요, 이미 고른 가안이 있으면 그것) → 1차 컷 → 다음 영상
//  - 동시에 slots 개까지. 사람이 직접 돌리는 영상도 같이 세서 맥이 느려지지 않게 해요
//  - 실패하면 한 번만 다시, 또 실패하면 '실패'로 두고 다음 영상으로
//  - AI 한도면 풀리는 시각까지 기다렸다 저절로 이어서 (엔진을 바꾸면 바로, api 184). 로그인 문제면 전체를 멈춰요
//  - 사람이 그 영상을 직접 돌리거나 멈추면 손을 떼요 (hold)
//  - 순서는 파일에 적어 둬서 실행기가 꺼졌다 켜져도 이어져요
import fs from 'node:fs';

export const PRE = ['research', 'download', 'aidraft'];
export const STOP_ALL = /사용 한도에 걸렸어요|로그인이 필요해요\. 맥 터미널|실행 프로그램이 없어요/;
const LIVE = ['wait', 'run'];

// d: { file, find(it) → E|null, create(spec) → E, running() → 도는 영상 수, start(E, ids, it), closing() }
export function makeAuto(d) {
  let S = { on: false, slots: 2, items: [], why: '', endedAt: 0 };
  try {
    const j = JSON.parse(fs.readFileSync(d.file, 'utf8'));
    if (j && Array.isArray(j.items)) S = { ...S, ...j, items: j.items.filter(x => x && x.id) };
  } catch {}
  for (const it of S.items) if (it.state === 'run') it.state = 'wait';   // 꺼지면서 끊긴 영상은 실패로 세지 않고 다시
  let last = JSON.stringify(S);
  const save = () => { const t = JSON.stringify(S); if (t === last) return; fs.writeFileSync(d.file + '.tmp', t); fs.renameSync(d.file + '.tmp', d.file); last = t; };
  const st = (E, id) => E.s.steps[id] || {};
  const drop = it => { S.items = S.items.filter(x => x !== it); };
  const set = (it, state, error = '') => { it.state = state; it.error = error; if (!LIVE.includes(state)) it.endedAt = Date.now(); };

  function begin(it) {
    let E = d.find(it);
    if (!E) {
      if (it.ep || !it.spec) { drop(it); return; }   // 돌리던 영상을 지웠어요
      E = d.create(it.spec);
    }
    it.ep = E.s.ep;
    if (E.running) return;
    if (st(E, 'aicut').status === 'done') { set(it, 'done'); return; }
    const pre = PRE.filter(id => st(E, id).status !== 'done');
    set(it, 'run'); d.start(E, pre.length ? pre : ['aicut'], it);
  }
  const tryBegin = it => { try { begin(it); } catch (e) { set(it, 'fail', String(e.message || e).slice(0, 300)); } };

  // 한도가 풀리기를 기다리는 중 (영상마다 AI 가 다를 수 있어서 영상마다 따로, api 186). 그 영상의 AI 를 바꾸면 바로 이어서
  const isHeld = it => !!it.until && Date.now() < it.until && d.engine?.(it) === it.engine;
  function tick() {
    if (d.closing()) return;
    const held = it => isHeld(it);
    for (const it of S.items) if (it.until && !held(it)) { delete it.until; delete it.engine; }
    for (const it of S.items.filter(x => x.state === 'run')) {
      const E = d.find(it);
      if (!E) { drop(it); continue; }
      if (E.running) continue;
      if (st(E, 'aicut').status === 'done') { set(it, 'done'); continue; }
      if (E.ctrl.aborted) { set(it, 'hold', '직접 멈췄어요.'); continue; }
      const bad = [...PRE, 'aicut'].map(id => st(E, id)).find(x => x.status === 'failed');
      if (bad && E.fail?.limit) { it.state = 'wait'; it.until = E.fail.limit.until; it.engine = E.fail.limit.engine; continue; }
      if (bad && STOP_ALL.test(bad.error || '')) { it.state = 'wait'; S.on = false; S.why = bad.error; continue; }
      if (bad && (it.tries = (it.tries || 0) + 1) > 1) { set(it, 'fail', bad.error || ''); continue; }
      if (S.on && !d.pause?.()) tryBegin(it); else it.state = 'wait';
    }
    if (S.on && !d.pause?.()) for (const it of S.items.filter(x => x.state === 'wait' && !held(x))) {
      if (d.running() >= S.slots) break;
      const E = d.find(it); if (E && E.running) continue;   // 사람이 돌리는 중이면 다음 영상 먼저
      tryBegin(it);
    }
    if (S.on && !S.items.some(x => LIVE.includes(x.state))) { S.on = false; S.why = ''; S.endedAt = Date.now(); }
    save();
  }

  // 남은 영상이 모두 한도를 기다릴 때만 '몇 시에 이어서'를 알려요 (가장 이른 것)
  const waiting = () => { const L = S.items.filter(x => LIVE.includes(x.state)), h = L.filter(isHeld).sort((a, b) => a.until - b.until); return h.length && h.length === L.length ? { until: h[0].until, engine: h[0].engine } : { until: 0, engine: '' }; };
  const free = () => { for (const it of S.items) { delete it.until; delete it.engine; } };
  return {
    tick,
    view: () => ({ on: S.on, slots: S.slots, why: S.why, ...waiting(), endedAt: S.endedAt, items: S.items.map(({ id, ep, title, state, error, endedAt }) => ({ id, ep: ep || '', title, state, error: error || '', endedAt: endedAt || 0 })) }),
    add(list) {
      const fresh = [];
      for (const x of list) {
        if (S.items.some(q => q.id === x.id && LIVE.includes(q.state)) || fresh.some(q => q.id === x.id)) continue;
        const E = d.find(x); if (E && st(E, 'aicut').status === 'done') continue;
        fresh.push({ ...x, state: 'wait', tries: 0, error: '' });
      }
      if (fresh.length) S.items = [...S.items.filter(q => q.state !== 'done' && !fresh.some(f => f.id === q.id)), ...fresh];
      if (S.items.some(x => LIVE.includes(x.state))) { S.on = true; S.why = ''; }
      tick(); save(); return fresh.length;
    },
    power(on) { S.on = !!on && S.items.some(x => LIVE.includes(x.state)); S.why = ''; free(); tick(); save(); },
    // 기다리는 것·끝난 것만 빼요. 도는 것은 먼저 멈춰야 해요
    remove(ids) { S.items = S.items.filter(x => !ids.includes(x.id) || x.state === 'run'); tick(); save(); },
    clear() { S.items = []; S.on = false; S.why = ''; save(); },
    touch(ep) { const it = S.items.find(x => LIVE.includes(x.state) && d.find(x)?.s.ep === ep); if (it) { set(it, 'hold', '직접 작업해서 지속 모드에서 뺐어요.'); save(); } },
  };
}

// 롱폼 시리즈 기획 (2026-12-12) — 롱폼 전용 사이트(FIELDNOTE LONGFORM)가 /series/* 로 불러요.
// 채널마다 Claude 가 '롱폼에 맞는 시리즈'(회차 공통 구조 + 회차 8개)를 제안 → 내가 채택 → 회차마다 '제작 시작'을 누르면 롱폼 작업(/lf)이 시리즈 맥락을 달고 생겨요.
// 저장: ~/Desktop/유투브/롱폼/시리즈/series.json (회차 → 롱폼 작업 id 연결 포함)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { StepError, StopError, lastLines } from './util.mjs';
import { askClaude, skills } from './ai.mjs';
import { engineOf } from './engines.mjs';

// 작업판(FIELDNOTE) YouTube 채널과 같은 id·성격. longform = 이 채널 롱폼의 방향 (Claude 가 시리즈를 짤 때 참고)
export const SERIES_CHANNELS = [
  { id: 'yt-wrestling', name: '만두귀 김대리', tab: '레슬링', brand: 'matstory',
    persona: '채널 이름은 "만두귀 김대리"(@만두귀김대리)이고, 화자는 (주)평범상사 영업2팀 김대리다. 퇴근하고 매트에 가는 30대 직장인 생활체육 레슬러가 직접 운영하는 채널이다(20대 후반에 시작한 일반인, 주 5회 운동). 방송·해설 채널 말투가 아니라 운동 끝나고 친구한테 영상 보여 주듯 말하고, 프로 기술도 직장인 레슬러 내 몸으로 해 보면 어떤지를 기준으로 비교한다. 주 시청자는 레슬링·주짓수·MMA를 취미로 하는 20~40대 직장인. 경기 기록과 내 의견을 구분하고, 겪지 않은 일화나 숫자는 지어내지 않는다.',
    longform: '과학 근거 해설(헬마드식), 선수 한 명 깊게 파기, 나라별 레슬링 문화, 기술 계통도, 직장인 레슬러 성장기처럼 쇼츠로는 못 담는 "왜·어떻게"를 푸는 시리즈.' },
  { id: 'yt-asia', name: 'Asia Wrestling 채널', tab: 'Asia wrestling', brand: 'matstory',
    persona: '아시아 레슬링·그래플링을 영어로 다루는 채널(ASIAN WRESTLING · TAPE STUDY, @tapestudyfilm)이다. 화자는 귀가 만두귀인 한국 직장인 생활체육 레슬러이고, 일본·이란·한국·중국·북한·몽골·카자흐 등 아시아 선수와 세계 정상급 선수의 기술·경기를 필름룸처럼 뜯어본다. 주 시청자는 레슬링·주짓수·MMA를 하는 영어권 팬. 기술 이름은 영어권 표준 용어로, 선수 이름은 공식 영어 표기로 쓴다. 경기 기록과 내 의견을 구분하고, 확인되지 않은 이름·기록·숫자는 지어내지 않는다.',
    longform: '아시아 레전드 선수 한 명 깊게 파기, 나라별(일본·이란·몽골·카자흐) 레슬링 문화와 훈련법, 아시아 선수의 주특기 계통도를 영어로 푸는 필름룸 시리즈.' },
  { id: 'yt-wrestling-kr', name: '레슬링 KOREA 채널', tab: '레슬링 KOREA', brand: 'matstory',
    persona: '해외 레슬링 영상(러시아·카자흐·다게스탄·일본·튀르키예·이란·몽골·조지아·미국 등)의 해설·인터뷰·코치 설명을 한국어로 정확히 옮겨 한국 시청자에게 전달하는 전담 채널. 원어 발언과 내 해설을 구분하고, 영상에 없는 말을 지어내지 않는다. 선수·대회·체급은 확인된 것만.',
    longform: '해외 명코치 강의·인터뷰를 통째로 옮기고 풀어 주는 시리즈, 나라별 레슬링 강국의 훈련 문화, 전설 선수 인터뷰 번역 다큐.' },
  { id: 'yt-christian', name: '기독교 채널', tab: '기독교', brand: '',
    persona: '성경과 교리를 쉽게, 이단의 황당한 주장은 날카롭게. 교단 공식 판단과 개인 의견을 구분하고 사람을 조롱하지 않는다.',
    longform: '성경 한 권·교리 한 주제를 회차로 나눠 끝까지 가는 시리즈, 이단 주장 하나를 성경 본문으로 차근차근 반박하는 시리즈.' },
  { id: 'yt-politics', name: '크리스천 가치관 정치·이민 채널', tab: '정치·이민', brand: '',
    persona: '크리스천 보수 가치관으로 이민·다문화·이슬람 정책을 비판. 정책과 주장을 비판하되 특정 국적·종교의 사람을 비하하지 않는다. 출처 있는 사실 중심.',
    longform: '나라별 이민 정책 비교, 법·통계로 보는 정책 해설, 한 정책의 역사와 결과를 따라가는 시리즈. 숫자와 출처가 화면 카드로 나간다.' },
  { id: 'yt-program-review', name: '프로그램 리뷰 채널', tab: '프로그램 리뷰', brand: '',
    persona: '리얼리티·연애·서바이벌·관찰 예능의 한 장면을 맥락과 편집 방식까지 분석한다. 출연자 개인을 조롱하거나 단정하지 않고, 방송에서 확인되는 장면·자막·인터뷰와 내 해석을 구분한다. 스포일러는 제목·썸네일·도입에서 명확히 알린다.',
    longform: '한 시즌을 회차별로 따라가는 분석, 편집·연출 기법 해부, 장르(연애·서바이벌) 공식 비교 시리즈.' },
];
const CH = Object.fromEntries(SERIES_CHANNELS.map(c => [c.id, c]));

const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const uid = p => p + crypto.randomBytes(4).toString('hex');
const MINUTES = [4, 5, 6, 7, 8];

export function normEpisodes(list, old = []) {
  const prev = new Map(old.map(e => [e.id, e]));
  return (Array.isArray(list) ? list : []).slice(0, 40).map(e => {
    const o = prev.get(e && e.id) || {};
    return { id: str(e && e.id, 16) || uid('e'), n: 0, title: str(e && e.title, 80), angle: str(e && e.angle, 240), hook: str(e && e.hook, 200), lfId: str(o.lfId || (e && e.lfId), 80) };
  }).filter(e => e.title).map((e, i) => ({ ...e, n: i + 1 }));
}
export function normSeries(x, ch) {
  return { id: str(x.id, 16) || uid('s'), ch, status: ['proposal', 'active', 'archived'].includes(x.status) ? x.status : 'proposal',
    title: str(x.title, 60), logline: str(x.logline, 300), why: str(x.why, 300), audience: str(x.audience, 200), format: str(x.format, 400),
    minutes: MINUTES.includes(+x.minutes) ? +x.minutes : 6, cadence: str(x.cadence, 40) || '주 1편', created: +x.created || Date.now(),
    episodes: normEpisodes(x.episodes) };
}
export function planErrors(j) {
  const list = j && Array.isArray(j.series) ? j.series : null;
  if (!list || !list.length) return 'series 배열이 비었어요.';
  for (const s of list) {
    if (!str(s.title, 60)) return '시리즈 제목이 없어요.';
    if (!str(s.format, 400)) return `「${s.title}」 회차 공통 구조(format)가 없어요.`;
    const eps = Array.isArray(s.episodes) ? s.episodes.filter(e => e && str(e.title, 80)) : [];
    if (eps.length < 4) return `「${s.title}」 회차가 4개보다 적어요.`;
  }
  return '';
}

export function createSeries({ root, lf }) {
  const dir = path.join(root, '시리즈'), file = path.join(dir, 'series.json'), work = path.join(dir, '_claude');
  fs.mkdirSync(path.join(work, '편집'), { recursive: true });
  let db = { v: 1, items: [] };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(j.items)) db = j; } catch {}
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 1)); fs.renameSync(file + '.tmp', file); };
  const runs = {};   // 채널 id → { kind, status, msg, log, started, ended, sid }
  const get = id => { const s = db.items.find(x => x.id === id); if (!s) throw new StepError('없는 시리즈예요.'); return s; };
  const chOf = id => { const c = CH[id]; if (!c) throw new StepError('없는 채널이에요: ' + id); return c; };

  const epView = e => { const info = e.lfId && lf.info ? lf.info(e.lfId) : null; return { ...e, lf: info }; };
  const view = s => ({ ...s, episodes: s.episodes.map(epView) });

  function startRun(ch, kind, fn) {
    if (runs[ch] && runs[ch].status === 'running') throw new StepError('이 채널에서 Claude 가 이미 기획 중이에요. 끝난 뒤 다시 눌러 주세요.');
    const R = runs[ch] = { kind, status: 'running', msg: '', log: [], started: Date.now(), ctrl: { aborted: false, child: null } };
    const ctx = { stepId: 'series', log: m => { m = String(m).replace('영상을 보는 중', '기획하는 중'); R.log.push(m); if (R.log.length > 40) R.log.splice(0, R.log.length - 40); R.msg = String(m); }, pct: () => {}, aborted: () => R.ctrl.aborted, setChild: c => { R.ctrl.child = c; }, aiEngine: engineOf() };   // 시작할 때 엔진으로 끝까지
    (async () => {
      try { await fn(ctx); R.status = 'done'; }
      catch (e) { R.status = R.ctrl.aborted || e instanceof StopError ? 'stopped' : 'error'; R.msg = e instanceof StepError || e instanceof StopError ? e.message : `${e.message} ${lastLines(e.err, 2)}`; }
      R.ended = Date.now();
    })();
    return runView(ch);
  }
  const runView = ch => { const R = runs[ch]; return R ? { kind: R.kind, status: R.status, msg: R.msg, started: R.started, ended: R.ended || 0 } : null; };
  const E = { dir: work, p: (...a) => path.join(work, ...a) };

  const sameCh = ch => db.items.filter(s => s.ch === ch && s.status !== 'archived').map(s => `- ${s.title}: ${s.logline}`).join('\n') || '(아직 없음)';
  const ground = `규칙: 지어낸 사실·숫자·인용을 쓰지 않는다. 사람·국적·종교 집단을 비하하지 않는다. 회차 제목은 실제 유튜브 제목처럼 구체적으로 (40자 이내, 낚시성 거짓 금지).`;

  async function plan(c, hint, count, ctx) {
    ctx.log(`Claude 가 「${c.tab}」 롱폼 시리즈 ${count}개를 짜요 · 2~6분`);
    const j = await askClaude(E, ctx, `${skills(ctx, ['hook-first-script'])}너는 유튜브 채널 "${c.name}"의 롱폼 편성 PD다.
채널 성격: ${c.persona}
이 채널 롱폼 방향: ${c.longform}
이번 할 일: 쇼츠가 아니라 4~8분 롱폼에 맞는 "시리즈" ${count}개를 새로 기획한다.${hint ? `\n내가 원하는 방향: ${hint}` : ''}
이미 있는 시리즈 (겹치지 말 것):
${sameCh(c.id)}

시리즈 조건:
- 매주 같은 틀로 찍어 낼 수 있게 회차 공통 구조(format)가 분명하다. 예 "통념 하나 → 연구·기록 3개 → 반전 → 내 몸으로 해 본 체감 → 체크리스트".
- 쇼츠로는 안 되고 롱폼이라야 하는 이유(why)가 있다: 맥락·비교·과정·근거가 필요한 주제.
- 시청자가 다음 편을 보고 싶게 회차가 이어진다 (쉬운 것 → 깊은 것, 또는 하나의 큰 질문을 나눠 푼다).
- 회차 8개. 회차마다 title(유튜브 제목), angle(이 편에서 푸는 것 한 줄), hook(첫 15초 첫 문장).
- 필요하면 WebSearch 로 이 주제의 유튜브 롱폼 수요·비슷한 채널을 가볍게 확인한다 (확인 못 한 숫자는 쓰지 않는다).
${ground}

JSON 하나만 답해라:
{"series":[{"title":"시리즈 이름 (짧고 기억에 남게)","logline":"한 줄 소개","why":"롱폼이라야 하는 이유","audience":"누가 보나","format":"회차 공통 구조","minutes":6,"cadence":"주 1편","episodes":[{"title":"","angle":"","hook":""}]}]}`, planErrors);
    const made = j.series.slice(0, count).map(x => normSeries({ ...x, status: 'proposal' }, c.id));
    db.items.unshift(...made); save();
    ctx.log(`시리즈 ${made.length}개 제안 완료: ${made.map(s => '「' + s.title + '」').join(' ')}`);
  }
  async function more(s, count, ctx) {
    const c = chOf(s.ch);
    ctx.log(`「${s.title}」 회차 ${count}개를 더 짜요 · 1~4분`);
    const j = await askClaude(E, ctx, `너는 유튜브 채널 "${c.name}"의 롱폼 편성 PD다.
채널 성격: ${c.persona}
이번 할 일: 진행 중인 롱폼 시리즈 「${s.title}」에 이어질 회차 ${count}개를 더 기획한다.
시리즈 소개: ${s.logline}
회차 공통 구조: ${s.format}
지금까지 회차 (겹치지 말고 이어서):
${s.episodes.map(e => `${e.n}. ${e.title} — ${e.angle}`).join('\n')}
${ground}

JSON 하나만 답해라: {"episodes":[{"title":"","angle":"","hook":""}]}`, x => (x && Array.isArray(x.episodes) && x.episodes.filter(e => e && str(e.title, 80)).length >= Math.min(2, count) ? '' : '회차가 비었어요.'));
    const cur = get(s.id);
    cur.episodes = normEpisodes([...cur.episodes, ...j.episodes.slice(0, count)], cur.episodes); save();
    ctx.log(`회차 ${Math.min(count, j.episodes.length)}개 추가 (지금 ${cur.episodes.length}편)`);
  }

  function update(s, b) {
    if (typeof b.status === 'string' && ['proposal', 'active', 'archived'].includes(b.status)) s.status = b.status;
    for (const [k, n] of [['title', 60], ['logline', 300], ['format', 400], ['cadence', 40], ['why', 300], ['audience', 200]]) if (typeof b[k] === 'string') s[k] = str(b[k], n);
    if (MINUTES.includes(+b.minutes)) s.minutes = +b.minutes;
    if (Array.isArray(b.episodes)) s.episodes = normEpisodes(b.episodes, s.episodes);
    save(); return view(s);
  }
  function produce(s, b) {
    const e = s.episodes.find(x => x.id === b.eid); if (!e) throw new StepError('없는 회차예요.');
    if (e.lfId && lf.info && lf.info(e.lfId)) return { series: view(s), lfId: e.lfId, existed: true };
    const c = chOf(s.ch), next = s.episodes.find(x => x.n === e.n + 1);
    const J = lf.start({ topic: e.title, angle: [e.angle, e.hook ? `첫 문장 후보: ${e.hook}` : ''].filter(Boolean).join(' / '), minutes: MINUTES.includes(+b.minutes) ? +b.minutes : s.minutes, voice: b.voice,
      ctx: { ch: c.id, chName: c.name, persona: c.persona, brand: c.brand, seriesId: s.id, series: s.title, logline: s.logline, format: s.format, n: e.n, total: s.episodes.length, nextTitle: next ? next.title : '' } });
    e.lfId = J.id; if (s.status === 'proposal') s.status = 'active'; save();
    if (b.script !== false) { try { lf.run(J.id, 'script'); } catch {} }
    return { series: view(s), lfId: J.id };
  }

  // GET /series/channels · GET /series/list?ch= · POST /series/plan {ch,hint,count} · /series/more {id,count} · /series/save {id,…} · /series/delete {id} · /series/produce {id,eid,minutes,voice} · /series/stop {ch}
  async function route(method, pathname, body, q) {
    const b = body || {};
    try {
      if (pathname === '/series/channels' && method === 'GET') return { json: { ok: true, items: SERIES_CHANNELS.map(c => ({ ...c, count: db.items.filter(s => s.ch === c.id && s.status === 'active').length, proposals: db.items.filter(s => s.ch === c.id && s.status === 'proposal').length, running: runs[c.id]?.status === 'running' })) } };
      if (pathname === '/series/list' && method === 'GET') { const ch = chOf(q && q.get('ch')).id; return { json: { ok: true, ch, items: db.items.filter(s => s.ch === ch).map(view), run: runView(ch) } }; }
      if (method !== 'POST') return null;
      if (pathname === '/series/plan') { const c = chOf(b.ch), count = Math.min(3, Math.max(1, +b.count || 3)), hint = str(b.hint, 400); return { json: { ok: true, run: startRun(c.id, 'plan', ctx => plan(c, hint, count, ctx)) } }; }
      if (pathname === '/series/stop') { const R = runs[chOf(b.ch).id]; if (R && R.status === 'running') { R.ctrl.aborted = true; try { R.ctrl.child?.kill('SIGTERM'); } catch {} } return { json: { ok: true } }; }
      const s = get(str(b.id, 16));
      if (pathname === '/series/more') { const count = Math.min(8, Math.max(1, +b.count || 4)); return { json: { ok: true, run: startRun(s.ch, 'more', ctx => more(s, count, ctx)) } }; }
      if (pathname === '/series/save') return { json: { ok: true, series: update(s, b) } };
      if (pathname === '/series/delete') { if (s.episodes.some(e => e.lfId)) throw new StepError('제작을 시작한 회차가 있어서 지울 수 없어요. 보관을 눌러 주세요.'); db.items = db.items.filter(x => x !== s); save(); return { json: { ok: true } }; }
      if (pathname === '/series/produce') return { json: { ok: true, ...produce(s, b) } };
      return null;
    } catch (e) { if (e instanceof StepError) { const x = new Error(e.message); x.code = 400; throw x; } throw e; }
  }
  return { route, anyRunning: () => Object.values(runs).some(R => R.status === 'running'), shutdown: () => { for (const R of Object.values(runs)) { R.ctrl.aborted = true; try { R.ctrl.child?.kill('SIGTERM'); } catch {} } } };
}

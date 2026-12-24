// 후보 받은편지함: outputs/inbox/yt-candidates.json 의 유튜브 원본 링크를 '저장된 주제'에 보여줘요.
// 후보 1만여 개는 브라우저 저장 공간(약 5MB)에 넣지 않아요. 페이지를 열 때마다 파일에서 읽어 목록에만 붙이고,
// 저장(브라우저·클라우드·백업)할 때는 빼요. 작업판에 올린 것(ytStarted)이나 고친 것만 저장돼요.
(function () {
  const STARTED = 'fieldnote-inbox-started', WORK = 'fieldnote-inbox-work';
  const readSet = k => { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch (_) { return new Set(); } };
  const isCand = i => i && String(i.id || '').startsWith('inbox-');
  const noteWork = () => { const w = readSet(WORK); for (const i of db.ideas) if (isCand(i) && i.ytStarted && !i.ytHidden) w.add(i.id); try { localStorage.setItem(WORK, JSON.stringify([...w])); } catch (_) {} };
  let waited = 0, cand = new Map();
  const ready = () => typeof db === 'object' && db && Array.isArray(db.ideas) && typeof cloud === 'object' && !cloud.booting && (!cloud.on || cloud.loaded || (cloud.state === 'offline' && waited > 16));
  const isTemp = i => isCand(i) && !i.ytStarted && cand.has(i.id) && cand.get(i.id) === sig(i);
  const sig = i => (i.title || '') + '\u0001' + (i.note || '') + '\u0001' + (i.sources || '');
  // 이 파일은 스튜디오 본 스크립트보다 먼저 읽혀요 → 저장 함수 감싸기는 준비된 뒤(merge 시작)에 해요
  const lean = fn => function (...a) { if (fn === window.__inboxPersist) noteWork(); const all = db.ideas; db.ideas = all.filter(i => !isTemp(i)); try { return fn.apply(this, a); } finally { db.ideas = all; } };
  const wrap = () => { for (const name of ['persist', 'cacheLocal', 'syncPayload', 'backupData']) { const f = window[name]; if (typeof f === 'function' && !f.__lean) { if (name === 'persist') window.__inboxPersist = f; const w = lean(f); w.__lean = true; window[name] = w; } } };
  try { localStorage.removeItem('fieldnote-inbox-seen'); } catch (_) {}

  // 유튜브 스튜디오 '조사' 화면에서 고른 영상 목록 → 작업 중 목록에서 따로 묶어 보여줘요 (못 읽으면 예전처럼 한 목록)
  async function studio() {
    try { const r = await fetch('./inbox/yt-studio.json', { cache: 'no-cache' }); if (!r.ok) return; const s = await r.json(); window.YT_STUDIO = { label: s.label, sub: s.sub, since: Date.parse(s.since) || 0, ids: new Set(s.ids || []) }; } catch (_) {}
  }
  async function merge() {
    wrap(); await studio();
    let j; try { const r = await fetch('./inbox/yt-candidates.json', { cache: 'no-cache' }); if (!r.ok) return; j = await r.json(); } catch (_) { return; }
    const gone = typeof ytGoneIds === 'function' ? ytGoneIds() : new Set(), goneV = typeof ytGoneVids === 'function' ? ytGoneVids() : new Set();   // 지운 영상은 '복구해'를 누를 때만 돌아와요
    const drop = new Set((j.drop || []).map(id => 'inbox-' + id));
    // 예전에 저장 공간에 넣어 둔 후보(작업판에 안 올린 것)는 빼고 파일에서 다시 붙여요 → 저장 공간이 가벼워져요
    const before = db.ideas.length; const work = new Set([...readSet(WORK)].filter(id => !gone.has(id)));
    db.ideas = db.ideas.filter(i => !gone.has(i.id) && !drop.has(i.id) && !(isCand(i) && !i.ytStarted && !work.has(i.id))); let changed = before !== db.ideas.length;
    const have = new Set(db.ideas.flatMap(i => (String(i.sources || '').match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([\w-]{11})/g) || []).map(m => m.slice(-11))));
    const now = Date.now(), add = [];
    for (const [k, x] of (j.items || []).entries()) {
      if (!/^[\w-]{11}$/.test(x.id) || have.has(x.id) || gone.has('inbox-' + x.id) || goneV.has(x.id)) continue;
      const i = { id: 'inbox-' + x.id, title: x.t ? `[${x.who}] ${x.t}` : `[${x.who}] ${x.title}`, note: [x.a ? `1차 주제 · ${x.a}` : '', `원본 · ${x.title} (${x.channel})${x.dur ? ' · ' + x.dur : ''}${x.views ? ' · 조회수 ' + Number(x.views).toLocaleString() : ''}`, `후보 묶음 · ${x.batch || j.batch || ''}`].filter(Boolean).join('\n'),
        sources: 'https://www.youtube.com/watch?v=' + x.id, preferredChannel: 'youtube', ytChannel: j.ch || 'yt-wrestling', ytFormat: 'shorts', sample: false, created: now - 100000 - k, fromLinks: true, inbox: true };
      cand.set(i.id, sig(i)); add.push(i); have.add(x.id);
    }
    db.ideas.push(...add);
    // 작업판에 올렸던 후보는 언제든 다시 '작업 중'으로 (다른 탭이 덮어써도 되살아나요)
    for (const i of db.ideas) if (work.has(i.id) && !i.ytStarted) { i.ytStarted = now; delete i.ytHidden; changed = true; }
    let st; try { st = new Set(JSON.parse(localStorage.getItem(STARTED) || '[]')); } catch (_) { st = new Set(); }
    for (const [k, x] of (j.items || []).entries()) {
      if (!x.start || st.has(x.id) || gone.has('inbox-' + x.id) || goneV.has(x.id)) continue;
      const i = db.ideas.find(d => d.id === 'inbox-' + x.id) || db.ideas.find(d => String(d.sources || '').includes(x.id));
      if (!i) continue;
      st.add(x.id); if (!i.ytStarted) { i.ytStarted = now - k; delete i.ytHidden; changed = true; }
    }
    try { localStorage.setItem(STARTED, JSON.stringify([...st])); } catch (_) {}
    if (changed) persist();
    if (typeof render === 'function') render();
  }
  let tries = 0; const t = setInterval(() => { waited++; if (ready()) { clearInterval(t); merge(); } else if (++tries > 120) clearInterval(t); }, 500);
})();

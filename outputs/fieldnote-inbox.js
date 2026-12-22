// 후보 받은편지함: outputs/inbox/yt-candidates.json 의 유튜브 원본 링크를 '저장된 주제'에 더해요 (이미 있는 영상·한 번 넣었던 영상은 건너뜀, 덮어쓰지 않음)
(function () {
  const SEEN = 'fieldnote-inbox-seen';
  let waited = 0;
  const ready = () => typeof db === 'object' && db && Array.isArray(db.ideas) && typeof cloud === 'object' && !cloud.booting && (!cloud.on || cloud.loaded || (cloud.state === 'offline' && waited > 16));
  async function merge() {
    let j; try { const r = await fetch('./inbox/yt-candidates.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return; j = await r.json(); } catch (_) { return; }
    let seen; try { seen = new Set(JSON.parse(localStorage.getItem(SEEN) || '[]')); } catch (_) { seen = new Set(); }
    const have = new Set(db.ideas.flatMap(i => (String(i.sources || '').match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([\w-]{11})/g) || []).map(m => m.slice(-11))));
    const now = Date.now(); let n = 0, up = 0;
    const drop = new Set((j.drop || []).map(id => 'inbox-' + id));
    if (drop.size) { const before = db.ideas.length; db.ideas = db.ideas.filter(i => !drop.has(i.id)); up += before - db.ideas.length; for (const id of j.drop) seen.add(id); }
    const byId = new Map(db.ideas.filter(i => i.inbox).map(i => [i.id, i]));
    for (const x of (j.items || [])) {
      const i = byId.get('inbox-' + x.id);
      if (i && x.t && i.title === `[${x.who}] ${x.title}`) { i.title = `[${x.who}] ${x.t}`; if (x.a) i.note = `1차 주제 · ${x.a}\n` + (i.note || ''); up++; }
    }
    for (const [k, x] of (j.items || []).entries()) {
      if (!/^[\w-]{11}$/.test(x.id) || seen.has(x.id) || have.has(x.id)) { seen.add(x.id); continue; }
      db.ideas.push({ id: 'inbox-' + x.id, title: x.t ? `[${x.who}] ${x.t}` : `[${x.who}] ${x.title}`, note: [x.a ? `1차 주제 · ${x.a}` : '', `원본 · ${x.title} (${x.channel})${x.dur ? ' · ' + x.dur : ''}${x.views ? ' · 조회수 ' + Number(x.views).toLocaleString() : ''}`, `후보 묶음 · ${x.batch || j.batch || ''}`].filter(Boolean).join('\n'),
        sources: 'https://www.youtube.com/watch?v=' + x.id, preferredChannel: 'youtube', ytChannel: j.ch || 'yt-wrestling', ytFormat: 'shorts', sample: false, created: now - 100000 - k, fromLinks: true, inbox: true });
      seen.add(x.id); n++;
    }
    try { localStorage.setItem(SEEN, JSON.stringify([...seen])); } catch (_) {}
    let st; try { st = new Set(JSON.parse(localStorage.getItem('fieldnote-inbox-started') || '[]')); } catch (_) { st = new Set(); }
    let started = 0;
    for (const [k, x] of (j.items || []).entries()) {
      if (!x.start || st.has(x.id)) continue;
      const i = db.ideas.find(d => d.id === 'inbox-' + x.id) || db.ideas.find(d => String(d.sources || '').includes(x.id));
      if (!i) continue;
      st.add(x.id); if (!i.ytStarted) { i.ytStarted = now - k; delete i.ytHidden; started++; }
    }
    try { localStorage.setItem('fieldnote-inbox-started', JSON.stringify([...st])); } catch (_) {}
    up += started;
    if (!n && !up) return;
    persist(); if (typeof render === 'function') render();
    if (typeof toast === 'function') toast(started ? `작업판에 새 작업 ${started}개를 만들어 뒀어요.` : n ? `원본 링크 후보 ${n}개를 '저장된 주제'에 넣었어요.` : `후보 ${up}개를 고쳤어요.`);
  }
  let tries = 0; const t = setInterval(() => { waited++; if (ready()) { clearInterval(t); merge(); } else if (++tries > 120) clearInterval(t); }, 500);
})();

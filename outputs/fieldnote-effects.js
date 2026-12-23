/* FIELDNOTE - 🎯 효과 입히기 (실행기 api 164). 아무 영상이나 골라 원하는 프레임에 예상 동작 멈춤을 넣어요.
   사이드바에 항목을 붙이는 drop-in. 작업은 맥의 ~/Desktop/유투브/효과/<id>/ 에 있고, 원본 영상은 바꾸지 않아요. */
(function () {
  if (window.__fxv) return; window.__fxv = 1;
  const API = 164, FPS = 30, COL = ['#ff2a30', '#1668ff'], NAME = ['빨강', '파랑'], KEY = 'fieldnote-fxv-last';
  const css = document.createElement('style');
  css.textContent = `.fxv{display:grid;gap:16px;margin-top:6px}.fxv h1{margin:0 0 4px;font-size:24px}.fxv h2{margin:0;font-size:16px}.fxv p{margin:0}
.fxv-card{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:16px 18px;display:grid;gap:12px;min-width:0}
.fxv-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.fxv-row .grow{flex:1;min-width:180px}
.fxv-vids{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;max-height:300px;overflow:auto}
.fxv-vid{font:inherit;text-align:left;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:9px;padding:10px 12px;cursor:pointer;display:grid;gap:3px;min-height:44px}.fxv-vid:hover{border-color:#ff2a30}.fxv-vid b{font-size:13px;overflow-wrap:anywhere}.fxv-vid span{font-size:11px;color:var(--muted)}
.fxv-work{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(280px,1fr);gap:18px;align-items:start}.fxv-left{display:grid;gap:10px;min-width:0;position:sticky;top:12px}@media(max-width:980px){.fxv-work{grid-template-columns:minmax(0,1fr)}.fxv-left{position:static}}
.fxv-stage{position:relative;background:#000;border-radius:10px;overflow:hidden;margin:0 auto;touch-action:none;user-select:none;-webkit-user-select:none;width:min(100%,calc(50vh*var(--r)));aspect-ratio:var(--r)}
.fxv-stage>video,.fxv-stage>img,.fxv-stage>svg{position:absolute;inset:0;width:100%;height:100%}.fxv-stage.edit{cursor:crosshair}.fxv-wait{position:absolute;inset:0;display:grid;place-items:center;background:#0009;color:#fff;font-size:13px;text-align:center;padding:12px}
.fxv-tl{position:relative;height:34px}.fxv-tl input{position:absolute;inset:0;width:100%;height:34px;margin:0;accent-color:#ff2a30}.fxv-tl i{position:absolute;top:0;width:4px;height:9px;margin-left:-2px;border-radius:2px;background:#ffd23c;pointer-events:none}
.fxv .btn{min-height:40px}.fxv-num{width:92px;font-variant-numeric:tabular-nums}.fxv-chip{font:inherit;font-size:12px;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:99px;padding:8px 13px;cursor:pointer;min-height:36px}.fxv-chip.on{border-color:#ff2a30;background:#ff2a3026;font-weight:700}.fxv-chip:disabled{opacity:.5;cursor:default}
.fxv label.f{display:grid;gap:4px;font-size:12px;color:var(--muted)}.fxv label.f input[type=range]{width:100%;accent-color:#ff2a30}
.fxv fieldset{border:1px solid var(--line);border-left:4px solid var(--c);border-radius:8px;margin:0;padding:8px 12px;display:grid;gap:8px;min-width:0}.fxv legend{font-weight:700;padding:0 6px;font-size:13px}
.fxv-bar{height:6px;background:#242930;border-radius:3px;overflow:hidden}.fxv-bar i{display:block;height:100%;background:#ff2a30}.fxv-out{width:min(100%,calc(56vh*var(--r)));aspect-ratio:var(--r);border-radius:10px;background:#000;margin:0 auto;display:block}
.fxv button:focus-visible,.fxv input:focus-visible,.fxv .fxv-stage:focus-visible{outline:3px solid #ffd23c;outline-offset:2px}`;
  document.head.appendChild(css);

  let J = null, items = null, vids = null, sel = -1, frame = 0, prev = '', msg = '', busy = '', list = [], orig = '', pics = {}, timer = 0, err = '', q = '', up = 0, seq = 0;
  const E = s => esc(s == null ? '' : String(s)), $p = () => document.querySelector('#content .fxv');
  const bare = l => l.map(({ f, hold, look, note, who }) => ({ f, hold, look, note, who })), sig = l => JSON.stringify(bare(l));
  const url = (p, t, dl) => `${RUNNER}/fxv/${encodeURIComponent(J.id)}/file?path=${encodeURIComponent(p)}&t=${t || 1}${dl ? '&dl=1' : ''}`;
  const post = (act, body) => runnerFetch(`/fxv/${encodeURIComponent(J.id)}/${act}`, body || {});
  const secs = f => { const s = f / FPS; return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; };
  const lastF = () => Math.max(0, J.frames - 12), running = () => J && J.run && J.run.status === 'running', cur = () => list[sel];

  async function load() {
    err = '';
    try { const h = await runnerFetch('/health'); if (!(h.api >= API)) { err = '맥 실행기를 업데이트해야 이 화면을 쓸 수 있어요. 작업판 위쪽의 실행기 업데이트를 눌러 주세요.'; paint(); return; }
      const d = await runnerFetch('/fxv/list'); items = d.items; vids = d.videos; }
    catch (e) { err = '맥 실행기가 꺼져 있어요. 맥에서 실행기를 켠 뒤 다시 열어 주세요.'; paint(); return; }
    if (!J) { let id = ''; try { id = localStorage.getItem(KEY) || ''; } catch {} const x = items.find(i => i.id === id); if (x) take(x); }
    paint();
  }
  function take(x) { J = x; list = x.list.map(m => JSON.parse(JSON.stringify(m))); orig = sig(list); sel = list.length ? 0 : -1; frame = list.length ? list[0].f : 0; prev = ''; pics = {}; msg = ''; busy = ''; seq++; try { localStorage.setItem(KEY, x.id); } catch {} poll(); }
  function poll() { clearTimeout(timer); if (!running()) return; const id = J.id;
    timer = setTimeout(async () => { if (!J || J.id !== id) return; try { const was = J.run.step, r = await runnerFetch('/fxv/' + encodeURIComponent(id)); if (!J || J.id !== id) return; J = r; if (!running()) { if (was === 'render' && J.run.status === 'done') { orig = sig(J.list); toast('효과를 넣은 영상이 나왔어요.'); } paint(); return; } const b = $p() && $p().querySelector('[data-run]'); if (b) b.innerHTML = runHtml(); } catch {} poll(); }, 1000); }
  const runHtml = () => { const R = J.run; return `<p class="small" role="status">${R.step === 'prepare' ? '영상 준비 중' : '영상 만드는 중'} ${R.pct || 0}%${R.msg ? ' · ' + E(R.msg) : ''}</p><div class="fxv-bar"><i style="width:${R.pct || 0}%"></i></div>`; };

  // 한 번에 하나씩: 재는 동안 버튼을 잠그고, 다른 영상으로 바꾸면 결과를 버려요
  async function job(text, fn) { if (busy) return; const my = seq; busy = text; msg = ''; paintSide(); try { const t = await fn(() => my === seq); if (my === seq) msg = t || ''; } catch (e) { if (my === seq) msg = e.message || String(e); } if (my !== seq) return; busy = ''; paintSide(); }
  const blank = () => ({ on: false, x: Math.round(J.w / 2), y: Math.round(J.h / 2), dx: 0, dy: 0, rot: 0, part: 'all', r: 150 });
  function measure(m, keep) {
    const p = m.who.filter(x => x.on), pts = p.length === 2 ? m.who.map(x => [x.x, x.y]) : p.map(x => [x.x, x.y]);
    return job(keep ? '선수를 나누는 중…' : '실제 움직임을 재는 중…', async ok => { const r = await post('look', { f: m.f, ...(pts.length ? { pts } : {}) }); if (!ok()) return ''; pics[m.f] = url(r.pic, Date.now());
      if (keep) return r.who.length ? '' : '이 프레임에서는 선수를 못 찾았어요.'; if (!r.who.length) throw new Error('이 프레임에서는 선수를 못 찾았어요. 조금 앞뒤로 옮겨 보세요.');
      m.who = [0, 1].map(i => r.who[i] ? { ...r.who[i], part: (m.who[i] || {}).part || 'all', r: (m.who[i] || {}).r || 150 } : blank()); return warn(r); });
  }
  const warn = r => r.who.length < 2 ? '한 명만 따로 잡혔어요. 두 선수가 엉켜 있으면 조금 앞 프레임이 잘 돼요.' : r.trust < 0.3 ? '이 프레임은 움직임이 정확하지 않을 수 있어요. 미리보기로 확인해 주세요.' : '';
  function add() {
    const f = Math.min(lastF(), frame); if (list.length >= 20) { msg = '한 영상에 20번까지 넣을 수 있어요.'; return paintSide(); }
    const near = list.findIndex(x => Math.abs(x.f - f) < FPS / 2); if (near >= 0) { msg = `${secs(list[near].f)}에 이미 효과가 있어요. 멈춤끼리는 0.5초 이상 떨어져야 해요.`; return paintSide(); }
    job('실제 움직임을 재는 중…', async ok => { const r = await post('look', { f }); if (!ok()) return ''; if (!r.who.length) throw new Error('이 프레임에서는 선수를 못 찾았어요. 조금 앞뒤로 옮겨 보세요.');
      pics[r.f] = url(r.pic, Date.now()); const m = { f: r.f, hold: r.hold, look: (cur() || {}).look || 'ghost', note: '', who: [0, 1].map(i => r.who[i] || blank()) }; list = [...list, m].sort((a, b) => a.f - b.f); sel = list.indexOf(m); prev = ''; return warn(r); });
  }
  function moveTo() { const m = cur(), f = Math.min(lastF(), frame); if (!m || m.f === f) return; if (list.some(x => x !== m && Math.abs(x.f - f) < FPS / 2)) { msg = '다른 효과와 너무 가까워요. 0.5초 이상 떨어져야 해요.'; return paintSide(); } m.f = f; list.sort((a, b) => a.f - b.f); sel = list.indexOf(m); prev = ''; m.who = m.who.map(p => ({ ...p })); measure(m, false); }

  function arrows(m) {
    const k = Math.min(J.w, J.h) / 1080;
    return `<svg viewBox="0 0 ${J.w} ${J.h}" aria-hidden="true">${m.who.map((p, i) => { if (!p.on) return ''; const L = Math.hypot(p.dx, p.dy), u = L > 1 ? [p.dx / L, p.dy / L] : [1, 0], x = p.x + p.dx, y = p.y + p.dy;
      return `${p.part === 'near' ? `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="none" stroke="#fff" stroke-width="6" stroke-dasharray="18 14"/>` : ''}${L > 30 ? `<path d="M${p.x} ${p.y}L${x} ${y}M${x - (u[0] * .8 - u[1] * .6) * 46} ${y - (u[0] * .6 + u[1] * .8) * 46}L${x} ${y}L${x - (u[0] * .8 + u[1] * .6) * 46} ${y - (-u[0] * .6 + u[1] * .8) * 46}" fill="none" stroke="#fff" stroke-width="${12 * k}" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<circle cx="${p.x}" cy="${p.y}" r="30" fill="${COL[i]}" stroke="#fff" stroke-width="8"/><circle cx="${x}" cy="${y}" r="${L > 30 ? 20 : 44}" fill="${L > 30 ? '#fff' : 'none'}" stroke="#fff" stroke-width="5"/>`; }).join('')}</svg>`;
  }
  const pickHtml = () => { const k = q.trim().toLowerCase(), v = (vids || []).filter(x => !k || (x.name + x.kind).toLowerCase().includes(k)), old = (items || []).slice(0, 12);
    return `<section class="fxv-card"><h2>영상 고르기</h2><div class="fxv-row"><label class="btn primary" style="cursor:pointer">내 컴퓨터에서 영상 올리기<input type="file" accept="video/*,.mkv" data-file hidden></label><input class="pl-input grow" type="search" data-q value="${E(q)}" placeholder="작업판 영상 이름으로 찾기" aria-label="영상 찾기"></div>
      ${up ? `<p class="small" role="status">올리는 중 ${up}%</p><div class="fxv-bar"><i style="width:${up}%"></i></div>` : ''}${msg && !J ? `<p class="small pl-error" role="alert">${E(msg)}</p>` : ''}
      ${old.length ? `<p class="small"><b>하던 작업</b></p><div class="fxv-vids">${old.map(x => `<button type="button" class="fxv-vid" data-old="${E(x.id)}"><b>${E(x.name)}</b><span>효과 ${x.list.length}개${x.out ? ' · 완성본 있음' : ''}</span></button>`).join('')}</div>` : ''}
      <p class="small"><b>작업판 영상</b></p>${v.length ? `<div class="fxv-vids">${v.map(x => `<button type="button" class="fxv-vid" data-path="${E(x.path)}" data-name="${E(x.name)}"><b>${E(x.name)}</b><span>${E(x.kind)} · ${new Date(x.at).toLocaleDateString('ko-KR')}</span></button>`).join('')}</div>` : `<p class="small">${k ? '그 이름의 영상이 없어요.' : '아직 작업판에 영상이 없어요. 위에서 파일을 올려 주세요.'}</p>`}</section>`; };

  function paint() {
    const box = $p(); if (!box) return; const f0 = document.activeElement && document.activeElement.matches && document.activeElement.matches('.fxv [data-q]');
    const head = '<header><h1>효과 입히기</h1><p class="small">아무 영상이나 골라, 원하는 프레임에서 멈추고 빨강·파랑 예상 동작을 넣어요. 원본 영상은 그대로 두고 새 파일로 만들어요.</p></header>';
    if (err) { box.innerHTML = head + `<section class="fxv-card"><p class="pl-error" role="alert">${E(err)}</p><div><button type="button" class="btn" data-a="reload">다시 확인</button></div></section>`; return; }
    if (!items) { box.innerHTML = head + '<p class="small">불러오는 중…</p>'; return; }
    if (!J) { box.innerHTML = head + pickHtml(); if (f0) { const i = box.querySelector('[data-q]'); i.focus(); i.setSelectionRange(q.length, q.length); } return; }
    const top = `<div class="fxv-row"><button type="button" class="btn" data-a="back">다른 영상 고르기</button><b class="grow">${E(J.name)}</b></div>`;
    if (!J.frames) { box.innerHTML = head + `<section class="fxv-card">${top}<div data-run>${running() ? runHtml() : `<p class="pl-error" role="alert">${E((J.run && J.run.msg) || '영상을 준비하지 못했어요.')}</p>`}</div><div>${running() ? '<button type="button" class="btn" data-a="stop">멈추기</button>' : '<button type="button" class="btn primary" data-a="prepare">다시 준비하기</button>'}</div></section>`; return; }
    box.innerHTML = head + `<section class="fxv-card" style="--r:${J.w / J.h}">${top}<div class="fxv-work"><div class="fxv-left"><div class="fxv-stage" data-player tabindex="0" aria-label="영상. 왼쪽·오른쪽 화살표로 한 프레임씩 움직여요"><video playsinline preload="auto" src="${E(url('작업용.mp4', J.created))}"></video></div>
        <div class="fxv-tl"><input type="range" min="0" max="${J.frames - 1}" step="1" value="${frame}" data-seek aria-label="프레임 고르기"><span data-marks></span></div>
        <div class="fxv-row"><button type="button" class="btn" data-step="-10" aria-label="10프레임 뒤로">−10</button><button type="button" class="btn" data-step="-1" aria-label="1프레임 뒤로">−1</button><button type="button" class="btn" data-a="play">재생</button><button type="button" class="btn" data-step="1" aria-label="1프레임 앞으로">+1</button><button type="button" class="btn" data-step="10" aria-label="10프레임 앞으로">+10</button>
          <label class="small">프레임 <input class="pl-input fxv-num" type="number" min="0" max="${J.frames - 1}" value="${frame}" data-frame></label><span class="small" data-tc></span></div>
        <div class="fxv-row"><button type="button" class="btn primary" data-a="add">이 프레임에 효과 넣기</button><button type="button" class="btn" data-a="find">쓸 만한 순간 찾아 줘</button></div></div>
      <div data-side style="display:grid;gap:12px;min-width:0"></div></div></section><div data-out></div>`;
    const v = box.querySelector('[data-player] video');
    v.addEventListener('loadedmetadata', () => seek(frame), { once: true });
    v.addEventListener('timeupdate', () => { if (!v.paused) { frame = Math.min(J.frames - 1, Math.floor(v.currentTime * FPS + 0.01)); tick(); } });
    for (const n of ['play', 'pause', 'ended']) v.addEventListener(n, () => { if (n !== 'play') { frame = Math.min(J.frames - 1, Math.floor(v.currentTime * FPS + 0.01)); } tick(); });
    v.addEventListener('error', () => { msg = '영상을 못 불러왔어요. 실행기가 켜져 있는지 확인해 주세요.'; paintSide(); });
    paintSide();
  }
  const vid = () => $p() && $p().querySelector('[data-player] video');
  // 프레임 한가운데로 옮겨야 그 프레임이 정확히 보여요
  function seek(f) { frame = Math.min(J.frames - 1, Math.max(0, Math.round(f) || 0)); const v = vid(); if (v) { v.pause(); v.currentTime = (frame + 0.5) / FPS; } tick(); }
  function tick() { const b = $p(); if (!b || !J || !J.frames) return; const s = b.querySelector('[data-seek]'), n = b.querySelector('[data-frame]'), v = vid(); if (!s) return; s.value = frame; if (document.activeElement !== n) n.value = frame; b.querySelector('[data-tc]').textContent = `${secs(frame)} / ${secs(J.frames)}`; b.querySelector('[data-a="play"]').textContent = v.paused ? '재생' : '멈춤';
    const mv = b.querySelector('[data-a="moveto"]'), m = cur(); if (mv && m) mv.disabled = !!busy || running() || m.f === Math.min(lastF(), frame); }
  function paintSide() {
    const box = $p(), side = box && box.querySelector('[data-side]'); if (!side) return; const m = cur(), off = busy || running() ? 'disabled' : '', dirty = sig(list) !== orig, a = document.activeElement, fk = a && side.contains(a) && a.dataset.f;
    box.querySelectorAll('[data-a="add"],[data-a="find"]').forEach(x => { x.disabled = !!off; });
    box.querySelector('[data-marks]').innerHTML = list.map(x => `<i style="left:calc(8px + (100% - 16px)*${x.f / Math.max(1, J.frames - 1)})"></i>`).join('');
    const seg = (k, val, o) => `<div class="fxv-row" role="group">${o.map(([v, t]) => `<button type="button" class="fxv-chip ${val === v ? 'on' : ''}" aria-pressed="${val === v}" data-set="${k}" data-v="${v}" ${off}>${t}</button>`).join('')}</div>`;
    if (m && !pics[m.f] && !busy && !running() && !m.tried) { Object.defineProperty(m, 'tried', { value: true, enumerable: false }); setTimeout(() => measure(m, true), 0); }
    side.innerHTML = `<p class="small" role="status" style="min-height:18px">${E(busy || msg)}</p>${list.length ? `<div class="fxv-row">${list.map((x, i) => `<button type="button" class="fxv-chip ${i === sel ? 'on' : ''}" aria-pressed="${i === sel}" data-sel="${i}">${secs(x.f)}</button>`).join('')}</div>` : '<p class="small">영상을 원하는 프레임에 맞추고 <b>이 프레임에 효과 넣기</b>를 누르세요.</p>'}
      ${m ? `<div class="fxv-stage ${prev ? '' : 'edit'}" data-edit>${prev ? `<video src="${E(prev)}" autoplay loop muted playsinline></video>` : `${pics[m.f] ? `<img src="${E(pics[m.f])}" alt="">` : ''}${arrows(m)}${busy ? `<div class="fxv-wait">${E(busy)}</div>` : ''}`}</div>
        <div class="fxv-row"><button type="button" class="btn primary" data-a="prev" ${off}>${prev ? '화살표 고치기' : '움직임 미리보기'}</button><button type="button" class="btn" data-a="moveto" ${off}>지금 프레임으로 옮기기</button><button type="button" class="btn" data-a="redo" ${off}>움직임 다시 재기</button><button type="button" class="btn ghost" data-a="del" ${off}>이 효과 빼기</button></div>
        <p class="small">색 점을 끌면 다른 선수로, 화살표 끝을 끌면 움직일 방향이 바뀌어요.</p>
        ${seg('look', m.look, [['ghost', '빨강·파랑'], ['point', '선수만 컬러']])}
        <label class="f">${m.look === 'point' ? '손글씨' : '아래 자막 (빨강·파랑이라고 쓰면 그 색으로)'} · 비워도 돼요<input class="pl-input" maxlength="24" value="${E(m.note)}" data-f="note" placeholder="${m.look === 'point' ? '예: 여기서 못 버틴다' : '예: 빨강은 파고들고 파랑은 일어난다'}" ${off}></label>
        <label class="f"><span>멈추는 시간 <output>${m.hold}초</output></span><input type="range" min="2" max="4" step="0.2" value="${m.hold}" data-f="hold" ${off}></label>
        ${m.who.map((p, i) => `<fieldset style="--c:${COL[i]}"><legend><label><input type="checkbox" data-on="${i}" ${p.on ? 'checked' : ''} ${off}> ${NAME[i]} 선수</label></legend>${p.on ? `<label class="f"><span>상체 기울기 <output>${p.rot}°</output></span><input type="range" min="-60" max="60" value="${p.rot}" data-f="rot${i}" ${off}></label>${m.look === 'ghost' ? seg('part' + i, p.part, [['all', '온몸'], ['upper', '상체만'], ['near', '동그라미 안만']]) : ''}${m.look === 'ghost' && p.part === 'near' ? `<label class="f">동그라미 크기<input type="range" min="50" max="400" step="10" value="${p.r}" data-f="r${i}" ${off}></label>` : ''}` : '<span class="small">칠하지 않아요.</span>'}</fieldset>`).join('')}` : ''}`;
    if (fk) { const x = side.querySelector(`[data-f="${fk}"]`); if (x) { x.focus(); if (fk === 'note') x.setSelectionRange(x.value.length, x.value.length); } }
    const R = J.run, fresh = J.out && J.outList === sig(list);
    box.querySelector('[data-out]').innerHTML = `<section class="fxv-card" style="--r:${J.w / J.h}"><h2>완성본</h2>${running() ? `<div data-run>${runHtml()}</div><div><button type="button" class="btn" data-a="stop">멈추기</button></div>` : `<div class="fxv-row"><button type="button" class="btn primary" data-a="render" ${!list.length || off ? 'disabled' : ''}>효과 넣은 영상 만들기</button>${J.out ? `<a class="btn" href="${E(url(J.out, J.outAt, 1))}">내려받기</a>` : ''}<span class="small">${!list.length ? '효과를 하나 이상 넣으면 만들 수 있어요.' : J.out && !fresh ? '고친 게 있어요. 다시 만들어야 완성본에 들어가요.' : ''}</span></div>`}
      ${R && !running() && R.msg && (R.step === 'render') ? `<p class="small ${R.status === 'error' ? 'pl-error' : ''}" role="status">${E(R.msg)}</p>` : ''}${J.out && !running() ? `<video class="fxv-out" controls playsinline preload="metadata" src="${E(url(J.out, J.outAt))}"></video>` : ''}</section>`;
    tick();
    clearTimeout(paintSide.t); if (dirty && !busy && !running()) { const id = J.id; paintSide.t = setTimeout(() => { if (J && J.id === id && !busy && !running()) { const s = sig(list); post('save', { list: bare(list) }).then(() => { if (J && J.id === id) orig = s; }).catch(() => {}); } }, 800); }
  }
  async function openPath(path, name) { msg = ''; try { take(await runnerFetch('/fxv/open', { path, name })); } catch (e) { msg = e.message || String(e); } paint(); }
  function upload(file) { const x = new XMLHttpRequest(); up = 1; msg = ''; paint(); x.open('POST', `${RUNNER}/upload?name=${encodeURIComponent(file.name)}`);
    x.upload.onprogress = e => { const p = Math.max(1, Math.round(e.loaded / e.total * 100)); if (p !== up) { up = p; if (!J) paint(); } };
    x.onload = () => { up = 0; let d = {}; try { d = JSON.parse(x.responseText); } catch {} if (x.status === 200) openPath(d.path, file.name.replace(/\.[^.]+$/, '')); else { msg = d.error || '영상을 올리지 못했어요.'; paint(); } };
    x.onerror = () => { up = 0; msg = '영상을 올리지 못했어요. 실행기가 켜져 있는지 확인해 주세요.'; paint(); }; x.send(file); }

  function wire(box) {
    box.addEventListener('click', e => { const g = s => e.target.closest(s); let b;
      if (b = g('[data-old]')) { const x = items.find(i => i.id === b.dataset.old); if (x) runnerFetch('/fxv/' + encodeURIComponent(x.id)).then(r => { take(r); paint(); }).catch(er => { msg = er.message; paint(); }); return; }
      if (b = g('[data-path]')) return void openPath(b.dataset.path, b.dataset.name);
      if (b = g('[data-step]')) return seek(frame + +b.dataset.step);
      if (b = g('[data-sel]')) { sel = +b.dataset.sel; prev = ''; msg = ''; seek(cur().f); return paintSide(); }
      const m = cur();
      if ((b = g('[data-set]')) && m) { const k = b.dataset.set; if (k === 'look') m.look = b.dataset.v; else m.who[+k.slice(4)].part = b.dataset.v; prev = ''; return paintSide(); }
      if (!(b = g('[data-a]'))) return; const a = b.dataset.a, v = vid();
      if (a === 'reload') { items = null; err = ''; paint(); return void load(); }
      if (a === 'back') { if (v) v.pause(); if (sig(list) !== orig && J.frames && !running()) post('save', { list: bare(list) }).catch(() => {}); clearTimeout(paintSide.t); clearTimeout(timer); J = null; seq++; msg = ''; busy = ''; try { localStorage.removeItem(KEY); } catch {} paint(); return void load(); }
      if (a === 'play') return void (v.paused ? v.play().catch(() => {}) : v.pause());
      if (a === 'stop') return void post('stop').catch(er => toast(er.message));
      if (a === 'prepare') return void post('prepare').then(r => { J = r; paint(); poll(); }).catch(er => toast(er.message));
      if (a === 'add') { seek(frame); return add(); }
      if (a === 'find') return void job('영상을 훑어 두 선수가 또렷한 순간을 찾는 중… (20초 안팎)', async ok => { const r = await post('find'); if (!ok()) return ''; const n = r.moves.filter(x => !list.some(y => Math.abs(y.f - x.f) < FPS / 2)).slice(0, 20 - list.length); list = [...list, ...n].sort((x, y) => x.f - y.f); if (n.length) { sel = list.indexOf(n[0]); prev = ''; seek(n[0].f); } return n.length ? `${n.length}곳을 찾았어요. 마음에 안 드는 순간은 빼세요.` : r.moves.length ? '찾은 순간이 이미 다 들어 있어요.' : '두 선수가 따로 또렷하게 보이는 순간을 못 찾았어요. 직접 프레임을 골라 넣어 보세요.'; });
      if (!m) return;
      if (a === 'moveto') return moveTo();
      if (a === 'redo') { prev = ''; return void measure(m, false); }
      if (a === 'del') { list.splice(sel, 1); sel = list.length ? Math.max(0, sel - 1) : -1; prev = ''; return paintSide(); }
      if (a === 'prev') { if (prev) { prev = ''; return paintSide(); } return void job('움직임을 그리는 중… (10초 안팎)', async ok => { const r = await post('preview', { move: bare([m])[0] }); if (ok()) prev = url(r.path, r.at); return ''; }); }
      if (a === 'render') { clearTimeout(paintSide.t); post('render', { list: bare(list) }).then(r => { J = r; orig = sig(list); paintSide(); poll(); }).catch(er => { msg = er.message; paintSide(); }); }
    });
    box.addEventListener('input', e => { const d = e.target.dataset, m = cur();
      if (d.q != null) { q = e.target.value; return paint(); } if (d.seek != null) return seek(+e.target.value); if (d.frame != null) { if (e.target.value !== '') seek(+e.target.value); return; }
      if (d.on != null && m) { if (!e.target.checked && !m.who[1 - +d.on].on) { msg = '적어도 한 선수는 있어야 해요.'; } else m.who[+d.on].on = e.target.checked; prev = ''; return paintSide(); }
      if (!d.f || !m) return; if (d.f === 'note') m.note = e.target.value; else if (d.f === 'hold') m.hold = +e.target.value; else m.who[+d.f.slice(-1)][d.f.slice(0, -1)] = +e.target.value;
      const o = e.target.parentElement.querySelector('output'); if (o) o.textContent = e.target.value + (d.f === 'hold' ? '초' : '°'); const s = box.querySelector('[data-edit] svg'); if (s) s.outerHTML = arrows(m); });
    box.addEventListener('change', e => { if (e.target.dataset.file != null && e.target.files[0]) return upload(e.target.files[0]); if (e.target.dataset.f && cur()) { prev = ''; setTimeout(paintSide, 0); } });
    box.addEventListener('keydown', e => { if (!e.target.closest('[data-player]')) return; const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); seek(frame + k * (e.shiftKey ? 10 : 1)); } else if (e.key === ' ') { e.preventDefault(); const v = vid(); v.paused ? v.play().catch(() => {}) : v.pause(); } });
    box.addEventListener('pointerdown', e => { const st = e.target.closest('[data-edit]'), m = cur(); if (!st || !m || prev || busy || running()) return; e.preventDefault();
      const pt = ev => { const R = st.getBoundingClientRect(); return [Math.round(Math.min(J.w, Math.max(0, (ev.clientX - R.left) / R.width * J.w))), Math.round(Math.min(J.h, Math.max(0, (ev.clientY - R.top) / R.height * J.h)))]; }, p0 = pt(e);
      const c = m.who.flatMap((p, i) => p.on ? [{ i, end: 1, d: Math.hypot(p.x + p.dx - p0[0], p.y + p.dy - p0[1]) - 1 }, { i, end: 0, d: Math.hypot(p.x - p0[0], p.y - p0[1]) }] : []).sort((a, b) => a.d - b.d)[0]; if (!c || c.d > 130) return;
      const p = m.who[c.i], lim = n => Math.max(-500, Math.min(500, n)); st.setPointerCapture(e.pointerId);
      const mv = ev => { const [x, y] = pt(ev); if (c.end) { p.dx = lim(x - p.x); p.dy = lim(y - p.y); if (Math.hypot(p.dx, p.dy) < 30) p.dx = p.dy = 0; } else { p.x = x; p.y = y; } const s = st.querySelector('svg'); if (s) s.outerHTML = arrows(m); };
      const done = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', done); st.removeEventListener('pointercancel', done); if (c.end) paintSide(); else measure(m, true); };
      st.addEventListener('pointermove', mv); st.addEventListener('pointerup', done); st.addEventListener('pointercancel', done); });
  }
  function open() {
    const c = document.getElementById('content'); if (!c || (typeof canLeave === 'function' && !canLeave())) return;
    [...c.children].forEach(k => { if (!k.matches('footer') && !k.matches('.fxv')) k.style.display = 'none'; });
    let box = $p(); if (!box) { box = document.createElement('section'); box.className = 'fxv'; c.prepend(box); wire(box); }
    document.querySelectorAll('#sidebar .nav').forEach(n => { n.classList.remove('active'); n.removeAttribute('aria-current'); });
    const me = document.querySelector('#sidebar [data-fxv-side]'); if (me) { me.classList.add('active'); me.setAttribute('aria-current', 'page'); }
    document.getElementById('sidebar').classList.remove('open'); window.scrollTo(0, 0); paint(); void load(); poll();
  }
  function addSide() {
    const side = document.querySelector('#sidebar [data-fxv-side]'); if (side) { if (!$p() && side.classList.contains('active')) { side.classList.remove('active'); side.removeAttribute('aria-current'); } return; }
    const ref = document.querySelector('#sidebar [data-ytf-side]') || document.querySelector('#sidebar .nav[data-view="youtube"]'); if (!ref) return;
    const b = document.createElement('button'); b.className = 'nav pf-nav'; b.dataset.fxvSide = '1'; b.style.setProperty('--pc', '#ff2a30'); b.innerHTML = '<span class="navicon"><i class="pf-dot"></i></span>효과 입히기';
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); open(); }, true); ref.before(b);
  }
  new MutationObserver(addSide).observe(document.body, { childList: true, subtree: true }); addSide();
})();

/* 최종 효과 미리보기 (실행기 api 181): 숫자 올라가기 · 쿵 번쩍 · 펜으로 표시.
   내 영상 위에 바로 그려 보여 주고, "영상에 넣기"를 누르면 실행기가 같은 코드로 그려서 미리 본 그대로 들어가요.
   fieldnote-pipeline.js 가 FNMots.html(ep) 로 자리를 놓고, 그린 뒤 FNMots.hydrate() 를 불러요. */
(() => {
/* MOTS-CORE 시작: runner/mots.mjs 와 outputs/fieldnote-mots.js 에 똑같이 들어 있어요 (scripts/test-mots.mjs 가 같은지 검사). 한쪽만 고치지 마세요 */
const MOTS = (() => {
  // 좌표는 1080x1920, lt = 효과가 시작되고 지난 초. 도형 {p:[[x,y]…], c, a, b} · 글자 {t, x, y, s, c, a, b} (b = 검은 테두리, a = 진하기 0~1)
  const KINDS = ['count', 'flash', 'pen'], SHAPES = ['loop', 'line', 'arrow'], COUNT = 0.9, FLASH = 0.35, DRAW = 0.55, OUT = 0.2;
  const num = (v, lo, hi, df) => v !== '' && v != null && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : df, r2 = x => Math.round(x * 100) / 100;
  const txt = (v, n) => String(v == null ? '' : v).replace(/[{}\\\n\r]/g, '').slice(0, n), col = c => /^[0-9a-f]{6}$/i.test(c || '') ? c.toUpperCase() : 'FFD600';
  const clean = (list, d) => (Array.isArray(list) ? list : []).filter(m => m && KINDS.includes(m.k) && Number.isFinite(+m.t)).slice(0, 20).map(m => {
    const o = { k: m.k, t: r2(num(m.t, 0, Math.max(0, d - 0.3), 0)), x: Math.round(num(m.x, 0, 1080, 540)), y: Math.round(num(m.y, 0, 1920, 900)) };
    if (m.k === 'flash') return { ...o, p: Math.round(num(m.p, 1, 3, 2)) };
    o.b = Math.round(num(m.b, 1, 6, 2) * 10) / 10; o.c = col(m.c);
    if (m.k === 'count') return { ...o, from: r2(num(m.from, -999999, 9999999, 0)), to: r2(num(m.to, -999999, 9999999, 10)), pre: txt(m.pre, 12), unit: txt(m.unit, 6), s: Math.round(num(m.s, 60, 420, 240)) };
    return { ...o, shape: SHAPES.includes(m.shape) ? m.shape : 'loop', w: Math.round(num(m.w, -1000, 1000, 420)), h: Math.round(num(m.h, -1000, 1000, 260)) };
  }).sort((a, b) => a.t - b.t);
  const len = m => m.k === 'flash' ? FLASH : m.b;
  const fmt = (v, dp) => { const [a, b] = Math.abs(v).toFixed(dp).split('.'); return (v < 0 && +v.toFixed(dp) !== 0 ? '-' : '') + a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b : ''); };
  // 선 따라 두께 w 의 띠 (양 끝은 살짝 가늘게)
  const ribbon = (P, w) => { const L = [], R = []; P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = w / 2 * (0.55 + 0.45 * Math.min(1, i / 5, (P.length - 1 - i) / 5 + 0.2)), nx = -(b[1] - a[1]) / n * e, ny = (b[0] - a[0]) / n * e; L.push([p[0] + nx, p[1] + ny]); R.unshift([p[0] - nx, p[1] - ny]); }); return [...L, ...R]; };
  const penPaths = m => {
    const N = 60, x = m.x, y = m.y, w = m.w / 2, h = m.h / 2, line = (a, b, n, bow = 0) => Array.from({ length: n + 1 }, (_, i) => { const u = i / n, dx = b[0] - a[0], dy = b[1] - a[1], k = Math.sin(u * Math.PI) * bow; return [a[0] + dx * u - dy * k, a[1] + dy * u + dx * k]; });
    if (m.shape === 'line') return [line([x - Math.abs(w), y + 6], [x + Math.abs(w), y - 6], 30, 0.012)];
    if (m.shape === 'arrow') { const A = [x - w, y - h], B = [x + w, y + h], P = line(A, B, 30, 0.07), q = P[25], n = Math.hypot(B[0] - q[0], B[1] - q[1]) || 1, u = [(B[0] - q[0]) / n, (B[1] - q[1]) / n], g = Math.min(80, Math.hypot(w, h) * 0.7), wing = s => [B[0] - g * (u[0] * 0.8 - s * u[1] * 0.6), B[1] - g * (u[1] * 0.8 + s * u[0] * 0.6)]; return [P, [...line(wing(1), B, 6), ...line(B, wing(-1), 6).slice(1)]]; }
    return [Array.from({ length: N + 1 }, (_, i) => { const u = i / N, a = (-115 + 395 * u) * Math.PI / 180, g = 1.05 - 0.09 * u; return [x + Math.cos(a) * w * g, y + Math.sin(a) * h * g]; })];
  };
  const pen = (x, y, c) => [{ p: [[x, y], [x + 16, y - 42], [x + 42, y - 16]], c, a: 1, b: 4 }, { p: [[x + 16, y - 42], [x + 116, y - 142], [x + 142, y - 116], [x + 42, y - 16]], c: 'F4F4F4', a: 1, b: 4 }];
  function shapes(m, lt) {
    const D = len(m); if (lt < 0 || lt >= D) return [];
    if (m.k === 'flash') { const a = 0.3 * m.p * Math.pow(Math.max(0, 1 - lt / 0.2), 2); return a > 0.01 ? [{ p: [[0, 0], [1080, 0], [1080, 1920], [0, 1920]], c: 'FFFFFF', a, b: 0 }] : []; }
    const a = Math.min(1, (D - lt) / OUT);
    if (m.k === 'count') {
      const u = Math.min(1, lt / COUNT), dp = Math.min(2, Math.max(...[m.from, m.to].map(v => (String(v).split('.')[1] || '').length))), v = m.from + (m.to - m.from) * (1 - Math.pow(1 - u, 3)), q = lt - COUNT, z = q >= 0 && q < 0.25 ? 1 + 0.16 * Math.pow(1 - q / 0.25, 2) : 1;
      return [...(m.pre.trim() ? [{ t: m.pre.trim(), x: m.x, y: m.y - m.s * 0.74, s: m.s * 0.4, c: 'FFFFFF', a, b: Math.max(4, m.s * 0.03) }] : []), { t: fmt(v, dp) + m.unit.trim(), x: m.x, y: m.y, s: m.s * z, c: m.c, a, b: Math.max(5, m.s * 0.045) }];
    }
    const P = penPaths(m), n = P.reduce((k, p) => k + p.length - 1, 0), u = Math.min(1, lt / DRAW), at = n * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)), out = []; let k = 0, tip = P[0][0];
    for (const p of P) { const e = Math.min(p.length - 1, at - k); if (e <= 0) break; const i = Math.floor(e), f = e - i, cut = p.slice(0, i + 1); if (f > 0.01 && p[i + 1]) cut.push([p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f]); if (cut.length > 1) { out.push({ p: ribbon(cut, 17), c: m.c, a, b: 4 }); tip = cut[cut.length - 1]; } k += p.length - 1; }
    if (lt < DRAW + 0.12) out.push(...pen(tip[0], tip[1], m.c));
    return out;
  }
  const zoom = (m, lt) => m.k === 'flash' && lt >= 0 && lt < FLASH ? 1 + 0.05 * m.p * Math.pow(1 - lt / FLASH, 2) : 1;
  return { KINDS, SHAPES, COUNT, FLASH, DRAW, clean, len, shapes, zoom };
})();
/* MOTS-CORE 끝 */
  const NEED = 181, ST = {}, FONT = "'Apple SD Gothic Neo'";
  const NAME = { count: '숫자 올라가기', flash: '쿵 번쩍', pen: '펜으로 표시' }, WHY = { count: '점수·체급·전적', flash: '기술이 들어가는 순간', pen: '손·다리·잡은 곳' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const css = document.createElement('style');
  css.textContent = `.mot{margin-top:14px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}.mot h4{margin:0;font-size:15px}
.mot-row{display:flex;gap:18px;align-items:flex-start;flex-wrap:wrap;margin-top:12px}.mot-l{flex:none;width:min(300px,100%);display:grid;gap:8px}.mot-r{flex:1;min-width:min(260px,100%);display:grid;gap:14px;align-content:start}
.mot-st{position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}.mot-st video,.mot-st canvas{position:absolute;inset:0;width:100%;height:100%}.mot-st canvas{pointer-events:none}
.mot-g{position:absolute;border:2px solid #4da3ff;border-radius:4px;cursor:move;touch-action:none;box-sizing:border-box}.mot-g i{position:absolute;right:-9px;bottom:-9px;width:16px;height:16px;border-radius:50%;background:#4da3ff;border:2px solid #fff;cursor:nwse-resize}.mot-g.dot{border-radius:50%;border-style:dashed}.mot-g.ends{border:0}.mot-g.ends i{right:auto;bottom:auto;transform:translate(-50%,-50%)}
.mot-tl{position:relative;height:30px;border-radius:8px;background:var(--panel);border:1px solid var(--line);cursor:pointer;touch-action:none}.mot-tl button{position:absolute;top:4px;height:20px;min-width:10px;padding:0;border:0;border-radius:5px;background:color-mix(in srgb,var(--pc,#c4f27b) 50%,transparent);cursor:pointer}.mot-tl button.on{background:var(--pc,#c4f27b)}.mot-tl u{position:absolute;top:0;bottom:0;width:2px;background:#fff;pointer-events:none}
.mot-ctl{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.mot-add{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.mot-add button{display:grid;gap:4px;padding:8px;text-align:left;border:1px solid var(--line);border-radius:10px;background:var(--panel);color:inherit;cursor:pointer;font:inherit}.mot-add button:hover:not(:disabled){border-color:var(--pc,#c4f27b)}.mot-add canvas{width:100%;aspect-ratio:4/3;border-radius:6px;background:#23272f}
.mot-ed{display:grid;gap:12px}.mot-ed label.small{display:grid;gap:4px}.mot-ed input[type=range]{width:100%;accent-color:var(--pc)}.mot-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.mot-sw{width:30px;height:30px;border-radius:50%;border:2px solid var(--line);cursor:pointer;padding:0}.mot-sw[aria-pressed=true]{outline:3px solid #4da3ff;outline-offset:2px}`;
  document.head.appendChild(css);

  // libass 의 글자 크기는 줄 높이라서, 글꼴 비율로 나눠야 화면 글자 크기가 같아져요
  let FK = null; const mc = document.createElement('canvas').getContext('2d');
  const fk = () => { if (FK) return FK; mc.font = `700 200px ${FONT}`; const m = mc.measureText('가0'); const u = m.fontBoundingBoxAscent / 200, d = m.fontBoundingBoxDescent / 200; return (FK = { k: u + d || 1.2, u }); };
  function paint(c, shapes) {
    c.lineJoin = 'round';
    for (const s of shapes) { c.globalAlpha = s.a; c.fillStyle = '#' + s.c; c.strokeStyle = '#000'; c.lineWidth = s.b * 2;
      if (s.t != null) { const F = fk(), px = s.s / F.k; c.font = `700 ${px}px ${FONT}, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; const y = s.y - s.s / 2 + F.u * px; if (s.b) c.strokeText(s.t, s.x, y); c.fillText(s.t, s.x, y); continue; }
      c.beginPath(); s.p.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.closePath(); if (s.b) c.stroke(); c.fill(); }
    c.globalAlpha = 1;
  }
  const post = (S, t) => S.d.holds.reduce((s, h) => h.t < t ? s + h.h : s, t);
  const pre = (S, x) => { let acc = 0; for (const h of S.d.holds) { const a = h.t + acc; if (x <= a) break; if (x < a + h.h) return h.t; acc += h.h; } return Math.min(S.d.dur, Math.max(0, x - acc)); };
  const epOf = id => (typeof runnerData !== 'undefined' && runnerData && runnerData.episodes || []).find(e => e.ep === id);
  const api = () => typeof runnerApi !== 'undefined' && runnerApi || 0;
  const url = (id, S) => `${RUNNER}/file?ep=${encodeURIComponent(id)}&path=${encodeURIComponent(S.d.base)}&t=${S.d.at}`;
  const boxes = () => [...document.querySelectorAll('.fn-mots')];
  const colors = ep => ep && ep.channel === 'yt-asia' ? ['2ED47A', 'FFFFFF'] : ['FFD600', 'FFFFFF', 'FF3B30', '2ED47A'];

  function mount(box) {
    const id = box.dataset.ep, ep = epOf(id); if (!ep || !id) return;
    if (api() < NEED) { if (box.dataset.k !== 'old') { box.dataset.k = 'old'; box.innerHTML = '<div class="mot"><h4>효과 넣기</h4><p class="small" style="margin:6px 0 0">위 "실행기 업데이트"를 누르면 숫자·쿵·펜 효과를 내 영상 위에서 미리 보고 넣을 수 있어요.</p></div>'; } return; }
    const S = ST[id] || (ST[id] = { sel: -1 }), files = (ep.steps || []).flatMap(s => s.id === 'aistyle' || s.id === 'aisubs' ? (s.outputs || []).map(o => o.mtime || 0) : []);
    const key = JSON.stringify([files, ep.mots || [], runnerBlk(ep), !!ep.running]);
    if (S.key !== key && !S.loading) { S.loading = true;
      runnerFetch(`/mots?ep=${encodeURIComponent(id)}`).then(d => { S.err = ''; const same = S.d && S.d.base === d.base && S.d.at === d.at; S.d = d; if (!S.list || !dirty(S)) { S.list = JSON.parse(JSON.stringify(d.mots)); S.orig = JSON.stringify(d.mots); if (S.sel >= S.list.length) S.sel = S.list.length - 1; } if (!same) box.dataset.shell = ''; })
        .catch(e => { S.err = e.message || String(e); }).finally(() => { S.key = key; S.loading = false; boxes().forEach(mount); }); }
    if (S.err || !S.d) { box.dataset.shell = ''; box.innerHTML = `<div class="mot"><h4>효과 넣기</h4><p class="small" style="margin:6px 0 0">${esc(S.err || '영상 불러오는 중…')}</p></div>`; return; }
    const sk = S.d.base + S.d.at;
    if (box.dataset.shell !== sk || !box.querySelector('.mot-st')) { box.dataset.shell = sk;
      box.innerHTML = `<div class="mot"><h4>효과 넣기</h4><p class="small" style="margin:4px 0 0">영상을 원하는 순간에 멈추고 효과를 고르세요. 여기서 보이는 그대로 영상에 들어가요.</p>
        <div class="mot-row"><div class="mot-l"><div class="mot-st"><video playsinline preload="auto" src="${esc(url(id, S))}"></video><canvas width="1080" height="1920"></canvas><div data-mot-g></div></div>
          <div class="mot-tl" data-mot-tl role="slider" tabindex="0" aria-label="영상 시각"></div>
          <div class="mot-ctl"><button type="button" class="btn" data-mot="play">재생</button><button type="button" class="btn" data-mot="mute">소리 끄기</button><span class="small" data-mot-tc></span></div></div>
          <div class="mot-r" data-mot-r></div></div></div>`;
      const v = box.querySelector('video'); v.muted = !!S.mute; v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(S.at || 0, v.duration || 0); }, { once: true }); }
    side(box, S, ep); run();
  }
  const dirty = S => JSON.stringify(MOTS.clean(S.list, S.d.dur)) !== JSON.stringify(MOTS.clean(JSON.parse(S.orig || '[]'), S.d.dur));
  function side(box, S, ep, keep) {
    const R = box.querySelector('[data-mot-r]'); if (!R) return; const m = S.list[S.sel], off = S.busy || runnerBlk(ep), act = document.activeElement;
    const tl = box.querySelector('[data-mot-tl]'), v = box.querySelector('video'), T = v.duration || post(S, S.d.dur) || 1;
    tl.innerHTML = S.list.map((x, i) => `<button type="button" class="${i === S.sel ? 'on' : ''}" data-mot-sel="${i}" title="${NAME[x.k]}" aria-label="${x.t.toFixed(1)}초 ${NAME[x.k]}" style="left:${post(S, x.t) / T * 100}%;width:${MOTS.len(x) / T * 100}%"></button>`).join('') + '<u></u>';
    if (keep) { stat(box, S, ep); return; }
    const k = JSON.stringify([S.list, S.sel, off, S.msg]); if (R.dataset.k === k && R.childElementCount) { stat(box, S, ep); return; } R.dataset.k = k;
    const foc = act && R.contains(act) ? act.dataset.motF : '';
    const chip = (f, val, o) => `<div class="pl-chips">${o.map(([x, t]) => `<button type="button" class="pl-chip ${val === x ? 'on' : ''}" aria-pressed="${val === x}" data-mot-set="${f}" data-v="${x}">${t}</button>`).join('')}</div>`;
    const rng = (f, lab, a, b, st, u) => `<label class="small"><span>${lab} <output>${m[f]}${u}</output></span><input type="range" min="${a}" max="${b}" step="${st}" value="${m[f]}" data-mot-f="${f}" data-u="${u}"></label>`;
    const inp = (f, lab, ph, t = 'text', n = 12) => `<label class="small">${lab}<input class="pl-input" type="${t}" ${t === 'number' ? 'step="any"' : `maxlength="${n}"`} value="${esc(m[f])}" placeholder="${ph}" data-mot-f="${f}"></label>`;
    const sw = () => `<div class="mot-ctl" role="group" aria-label="색">${colors(ep).map(c => `<button type="button" class="mot-sw" style="background:#${c}" data-mot-set="c" data-v="${c}" aria-pressed="${m.c === c}" aria-label="색 ${c}"></button>`).join('')}</div>`;
    R.innerHTML = `<div class="mot-add">${MOTS.KINDS.map(x => `<button type="button" data-mot-add="${x}" ${off ? 'disabled' : ''}><canvas width="400" height="300" data-mot-demo="${x}" aria-hidden="true"></canvas><b>${NAME[x]}</b><span class="small">${WHY[x]}</span></button>`).join('')}</div>
      ${m ? `<div class="mot-ed"><b>${post(S, m.t).toFixed(1)}초 · ${NAME[m.k]}</b>
        ${m.k === 'count' ? `<div class="mot-2">${inp('from', '시작 숫자', '0', 'number')}${inp('to', '멈출 숫자', '10', 'number')}${inp('pre', '위에 작은 글 (비워도 돼요)', '예: 통산 전적')}${inp('unit', '숫자 뒤 글자 (비워도 돼요)', '예: 승', 'text', 6)}</div>${rng('s', '글자 크기', 60, 420, 5, '')}${sw()}` : ''}
        ${m.k === 'pen' ? `${chip('shape', m.shape, [['loop', '동그라미'], ['line', '밑줄'], ['arrow', '화살표']])}${sw()}` : ''}
        ${m.k === 'flash' ? chip('p', m.p, [[1, '약하게'], [2, '보통'], [3, '세게']]) + '<p class="small" style="margin:0">점선 동그라미를 기술이 들어가는 곳으로 옮기면 그쪽으로 확 커져요.</p>' : rng('b', '떠 있는 시간', 1, 6, 0.1, '초')}
        <div class="mot-ctl"><button type="button" class="btn primary" data-mot="see">이 효과 보기</button><button type="button" class="btn" data-mot="here">지금 순간으로 옮기기</button><button type="button" class="btn ghost" data-mot="del">빼기</button></div></div>`
      : `<p class="small" style="margin:0">${S.list.length ? '시간 막대의 칸을 누르면 그 효과를 고칠 수 있어요.' : '아직 넣은 효과가 없어요.'}</p>`}
      <div class="mot-ctl"><button type="button" class="btn primary" data-mot="save">영상에 넣기</button><button type="button" class="btn" data-mot="undo">되돌리기</button><span class="small" role="status" data-mot-s></span></div>`;
    if (foc) { const e = R.querySelector(`[data-mot-f="${foc}"]`); if (e) e.focus(); }
    stat(box, S, ep);
  }
  function stat(box, S, ep) {
    const d = dirty(S), off = S.busy || runnerBlk(ep), q = s => box.querySelector(s); if (!q('[data-mot-s]')) return;
    q('[data-mot="save"]').disabled = !d || off; q('[data-mot="undo"]').disabled = !d || off;
    q('[data-mot-s]').textContent = S.msg || (runnerBlk(ep) ? '맥에서 만드는 중이에요.' : d ? '아직 영상에는 안 들어갔어요.' : S.list.length ? '영상에 들어가 있어요.' : '');
  }
  // 고른 효과의 손잡이: 숫자·펜은 네모(끌어서 이동, 점으로 크기), 화살표는 양 끝 점, 쿵은 점선 동그라미
  function guide(box, S, on) {
    const G = box.querySelector('[data-mot-g]'), m = S.list[S.sel]; if (!G) return;
    const k = !m || !on ? '' : JSON.stringify(m); if (G.dataset.k === k) return; G.dataset.k = k; if (!k) { G.innerHTML = ''; return; }
    const at = (x, y, w, h) => `left:${(x - w / 2) / 10.8}%;top:${(y - h / 2) / 19.2}%;width:${w / 10.8}%;height:${h / 19.2}%`;
    if (m.k === 'flash') { G.innerHTML = `<div class="mot-g dot" data-mot-h="move" style="${at(m.x, m.y, 170, 170)}"></div>`; return; }
    if (m.k === 'count') { const s = MOTS.shapes(m, MOTS.COUNT + 0.3).find(x => x.c === m.c && x.s >= m.s * 0.9) || { t: '0' }; mc.font = `700 ${m.s / fk().k}px ${FONT}`; G.innerHTML = `<div class="mot-g" data-mot-h="move" style="${at(m.x, m.y, mc.measureText(s.t).width + 40, m.s)}"><i data-mot-h="size"></i></div>`; return; }
    if (m.shape === 'arrow') { G.innerHTML = `<div class="mot-g ends" data-mot-h="move" style="${at(m.x, m.y, Math.max(90, Math.abs(m.w)), Math.max(90, Math.abs(m.h)))}"></div><div class="mot-g ends" style="left:${(m.x - m.w / 2) / 10.8}%;top:${(m.y - m.h / 2) / 19.2}%"><i data-mot-h="tail"></i></div><div class="mot-g ends" style="left:${(m.x + m.w / 2) / 10.8}%;top:${(m.y + m.h / 2) / 19.2}%"><i data-mot-h="tip"></i></div>`; return; }
    G.innerHTML = `<div class="mot-g" data-mot-h="move" style="${at(m.x, m.y, Math.abs(m.w), m.shape === 'line' ? 60 : Math.abs(m.h))}"><i data-mot-h="size"></i></div>`;
  }
  // 화면 그리기: 영상의 지금 시각에 맞춰 (실행기처럼 1/30초 단위로)
  let raf = 0;
  const demo = { count: { k: 'count', t: 0, b: 2, x: 540, y: 420, from: 0, to: 130, pre: '', unit: 'kg', s: 300, c: 'FFD600' }, pen: { k: 'pen', t: 0, b: 2, x: 540, y: 400, shape: 'loop', w: 620, h: 420, c: 'FFD600' }, flash: { k: 'flash', t: 0, x: 540, y: 400, p: 3 } };
  function frame() {
    raf = 0; const L = boxes().filter(b => b.offsetParent); if (!L.length) return;
    for (const box of L) { const S = ST[box.dataset.ep], v = box.querySelector('video'), cv = box.querySelector('.mot-st canvas'); if (!S || !S.list || !v || !cv) continue;
      const x = Math.floor(v.currentTime * 30 + 1e-3) / 30, sig = JSON.stringify(S.list) + x; S.at = v.currentTime;
      if (S.stop && v.currentTime >= S.stop) { S.stop = 0; v.pause(); }
      if (cv._s !== sig) { cv._s = sig; const c = cv.getContext('2d'); c.clearRect(0, 0, 1080, 1920); let z = 0, fx = 0.5, fy = 0.5;
        for (const m of S.list) { const lt = x - post(S, m.t); if (lt < -1e-6 || lt >= MOTS.len(m)) continue; const e = Math.max(0, lt); paint(c, MOTS.shapes(m, e)); if (m.k === 'flash') { z += MOTS.zoom(m, e) - 1; fx += m.x / 1080 - 0.5; fy += m.y / 1920 - 0.5; } }
        v.style.transformOrigin = `${fx * 100}% ${fy * 100}%`; v.style.transform = z ? `scale(${1 + z})` : ''; }
      const m = S.list[S.sel], lt = m ? x - post(S, m.t) : -1; guide(box, S, v.paused && m && lt > -0.05 && lt < Math.max(MOTS.len(m), 0.4));
      const u = box.querySelector('.mot-tl u'); if (u) u.style.left = v.currentTime / (v.duration || 1) * 100 + '%';
      const tc = box.querySelector('[data-mot-tc]'), t = `${v.currentTime.toFixed(1)} / ${(v.duration || 0).toFixed(1)}초`; if (tc && tc.textContent !== t) tc.textContent = t;
      const pb = box.querySelector('[data-mot="play"]'), pt = v.paused ? '재생' : '멈춤'; if (pb.textContent !== pt) pb.textContent = pt; const mb = box.querySelector('[data-mot="mute"]'), mt = v.muted ? '소리 켜기' : '소리 끄기'; if (mb.textContent !== mt) mb.textContent = mt;
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches, dt = still ? 1.2 : (performance.now() / 1000) % 2.4;
      box.querySelectorAll('[data-mot-demo]').forEach(d => { const m = demo[d.dataset.motDemo], c = d.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 400, 300); const z = MOTS.zoom(m, still ? 0.08 : dt); c.setTransform(0.37 * z, 0, 0, 0.37 * z, 200 - 540 * 0.37 * z, 150 - 405 * 0.37 * z);
        if (m.k !== 'count') { c.fillStyle = '#8b93a1'; for (const o of [-1, 1]) { c.beginPath(); c.arc(540 + o * 90, 300, 48, 0, 7); c.fill(); c.beginPath(); c.roundRect(540 + o * 90 - 60, 360, 120, 190, 50); c.fill(); } }
        paint(c, MOTS.shapes(m, still && m.k === 'flash' ? 0.08 : dt)); });
    }
    run();
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const ctxOf = e => { const box = e.target.closest && e.target.closest('.fn-mots'), S = box && ST[box.dataset.ep]; return S && S.list && S.d ? { box, S, ep: epOf(box.dataset.ep), v: box.querySelector('video'), m: S.list[S.sel] } : null; };
  const seek = (c, t) => { c.S.stop = 0; c.v.pause(); c.v.currentTime = Math.min(Math.max(0, t), (c.v.duration || 1) - 0.03); };
  const settle = m => m.k === 'flash' ? 0.034 : 1;
  const pick = (c, i) => { c.S.sel = i; const m = c.S.list[i]; if (m) seek(c, post(c.S, m.t) + settle(m)); side(c.box, c.S, c.ep); };
  document.addEventListener('click', e => { const c = ctxOf(e); if (!c || !c.ep) return; const { box, S, v, m } = c, q = s => e.target.closest(s), re = () => side(box, S, c.ep);
    const sl = q('[data-mot-sel]'); if (sl) { pick(c, +sl.dataset.motSel); return; }
    const ad = q('[data-mot-add]'); if (ad) { if (S.list.length >= 20) { S.msg = '한 영상에 20개까지 넣을 수 있어요.'; re(); return; } const k = ad.dataset.motAdd, col = colors(c.ep)[0], t = pre(S, v.currentTime);
      const n = MOTS.clean([{ k, t, x: 540, y: k === 'count' ? 700 : 900, c: col, b: 2, from: 0, to: 10, s: 240, shape: 'loop', p: 2 }], S.d.dur)[0]; S.msg = ''; S.list.push(n); S.list.sort((a, b) => a.t - b.t); pick(c, S.list.indexOf(n)); return; }
    const st = q('[data-mot-set]'); if (st && m) { const f = st.dataset.motSet; m[f] = f === 'p' ? +st.dataset.v : st.dataset.v; S.msg = ''; re(); return; }
    const b = q('[data-mot]'); if (!b) return; const a = b.dataset.mot;
    if (a === 'play') { S.stop = 0; v.paused ? v.play().catch(() => {}) : v.pause(); }
    else if (a === 'mute') { v.muted = !v.muted; S.mute = v.muted; }
    else if (a === 'see' && m) { const t = post(S, m.t); v.currentTime = Math.max(0, t - 0.7); S.stop = Math.min((v.duration || 9e9) - 0.05, t + MOTS.len(m) + 0.4); v.play().catch(() => {}); }
    else if (a === 'here' && m) { m.t = Math.round(Math.min(S.d.dur - 0.3, pre(S, v.currentTime)) * 100) / 100; S.list.sort((x, y) => x.t - y.t); pick(c, S.list.indexOf(m)); }
    else if (a === 'del' && m) { S.list.splice(S.sel, 1); S.sel = -1; re(); }
    else if (a === 'undo') { S.list = JSON.parse(S.orig || '[]'); S.sel = -1; S.msg = ''; re(); }
    else if (a === 'save') { S.busy = true; S.msg = '시작하는 중…'; re(); const list = MOTS.clean(S.list, S.d.dur);
      runnerFetch('/run', { ep: box.dataset.ep, steps: ['aistyle'], mots: list }).then(() => { S.orig = JSON.stringify(list); S.msg = ''; toast('효과를 영상에 넣는 중이에요. 본편은 다시 안 그려요.'); return runnerRefresh(); }).catch(x => { S.msg = x.message || String(x); }).finally(() => { S.busy = false; const ep = epOf(box.dataset.ep); boxes().forEach(b => side(b, S, ep)); }); }
  });
  document.addEventListener('input', e => { const f = e.target.dataset && e.target.dataset.motF, c = f && ctxOf(e); if (!c || !c.m) return; const num = e.target.type !== 'text'; if (num && e.target.value === '') return; c.m[f] = num ? +e.target.value : e.target.value; c.S.msg = '';
    const o = e.target.parentElement.querySelector('output'); if (o) o.textContent = e.target.value + e.target.dataset.u; side(c.box, c.S, c.ep, true); });
  document.addEventListener('keydown', e => { const c = ctxOf(e); if (!c || !e.target.matches('[data-mot-tl]')) return; const d = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key]; if (d) { e.preventDefault(); seek(c, c.v.currentTime + d); } });
  document.addEventListener('pointerdown', e => { const c = ctxOf(e); if (!c) return; const { box, S, v, m } = c, tl = e.target.closest('[data-mot-tl]');
    const track = (mv, up) => { const M = ev => ev.pointerId === e.pointerId && mv(ev), U = ev => { if (ev.pointerId !== e.pointerId) return; for (const [n, h] of [['pointermove', M], ['pointerup', U], ['pointercancel', U]]) window.removeEventListener(n, h); if (up) up(); }; for (const [n, h] of [['pointermove', M], ['pointerup', U], ['pointercancel', U]]) window.addEventListener(n, h); };
    if (tl && !e.target.closest('button')) { const go = ev => { const R = tl.getBoundingClientRect(); seek(c, (ev.clientX - R.left) / R.width * (v.duration || 0)); }; go(e); track(go); return; }
    const h = e.target.closest('[data-mot-h]'); if (!h || !m || S.busy || runnerBlk(c.ep)) return; e.preventDefault();
    const R = box.querySelector('.mot-st').getBoundingClientRect(), f = 1080 / R.width, g = { ...m }, x0 = e.clientX, y0 = e.clientY, k = h.dataset.motH, cl = (x, a, b) => Math.round(Math.min(b, Math.max(a, x))), cx = R.left + g.x / f, cy = R.top + g.y / f, d0 = Math.max(12, Math.hypot(x0 - cx, y0 - cy));
    track(ev => { const dx = (ev.clientX - x0) * f, dy = (ev.clientY - y0) * f; S.msg = '';
      if (k === 'move') { m.x = cl(g.x + dx, 0, 1080); m.y = cl(g.y + dy, 0, 1920); }
      else if (k === 'size' && m.k === 'count') m.s = cl(g.s * Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0, 60, 420);
      else if (k === 'size') { m.w = cl(Math.abs(g.w) + dx * 2, 60, 1000); if (m.shape === 'loop') m.h = cl(Math.abs(g.h) + dy * 2, 60, 1000); }
      else { const s = k === 'tip' ? 1 : -1, o = [g.x - s * g.w / 2, g.y - s * g.h / 2], p = [cl(g.x + s * g.w / 2 + dx, 0, 1080), cl(g.y + s * g.h / 2 + dy, 0, 1920)]; m.x = Math.round((o[0] + p[0]) / 2); m.y = Math.round((o[1] + p[1]) / 2); m.w = Math.round(s * (p[0] - o[0])); m.h = Math.round(s * (p[1] - o[1])); }
    }, () => side(box, S, c.ep)); });
  window.FNMots = { html: ep => ep && ep.ep ? `<div class="fn-mots" data-keep-id="mots-${esc(ep.ep)}" data-ep="${esc(ep.ep)}"></div>` : '', hydrate: () => boxes().forEach(mount) };
})();

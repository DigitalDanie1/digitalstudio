/* FIELDNOTE - 썸네일 제작소 (route: thumbStudio). 단계(제작 라인)와 따로, 사진만 넣으면 바로 썸네일을 만드는 화면.
   전부 브라우저 안에서 그려요 (실행기 필요 없음). 글자·설정은 이 브라우저에만 저장, 사진은 저장 안 함. */
(function(){
if (window.__thumbStudio) return; window.__thumbStudio = 1;

const css = `.ts-wrap{display:grid;grid-template-columns:minmax(0,360px) minmax(0,1fr);gap:18px;align-items:start}
@media(max-width:980px){.ts-wrap{grid-template-columns:1fr}}
.ts-panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:12px;min-width:0}
.ts-panel h3{margin:0;font-size:13px;color:var(--muted);font-weight:600;letter-spacing:.02em}
.ts-row{display:flex;gap:8px;flex-wrap:wrap}
.ts-chip{border:1px solid var(--line);background:#101318;color:var(--text);border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer}
.ts-chip.on{border-color:var(--lime);box-shadow:0 0 0 1px var(--lime);color:var(--lime)}
.ts-fmts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.ts-fmt{text-align:left;border:1px solid var(--line);background:#101318;color:var(--text);border-radius:9px;padding:8px 10px;cursor:pointer;display:flex;flex-direction:column;gap:2px}
.ts-fmt b{font-size:12.5px}.ts-fmt span{font-size:11px;color:var(--muted);line-height:1.35}
.ts-fmt.on{border-color:var(--lime);box-shadow:0 0 0 1px var(--lime)}
.ts-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
.ts-field input[type=text],.ts-field select{font:inherit;font-size:14px;color:var(--text);background:#0f1217;border:1px solid var(--line);border-radius:7px;padding:8px 10px;min-width:0;width:100%}
.ts-field .cnt{font-size:11px}.ts-field .cnt.bad{color:var(--red)}
.ts-slots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.ts-slot{border:1px dashed var(--line);border-radius:9px;padding:8px;display:flex;flex-direction:column;gap:6px;min-width:0}
.ts-slot .pv{aspect-ratio:16/9;border-radius:6px;background:#0b0d10 center/cover no-repeat;display:grid;place-items:center;font-size:11px;color:var(--muted);text-align:center;padding:4px}
.ts-slot.drag{border-color:var(--lime)}
.ts-slot input[type=range]{width:100%;accent-color:var(--lime)}
.ts-slot label{font-size:11px;color:var(--muted)}
.ts-stage{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;position:sticky;top:12px}
.ts-canvas{width:100%;height:auto;border-radius:8px;background:#000;display:block;cursor:grab;touch-action:none}
.ts-canvas.port{max-width:380px;margin:0 auto}
.ts-errs{font-size:12px;color:var(--orange);min-height:16px}
.ts-board{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.ts-board figure{margin:0;position:relative}.ts-board img{width:100%;border-radius:6px;border:1px solid var(--line);display:block}
.ts-board button{position:absolute;top:4px;right:4px;background:rgba(0,0,0,.75);color:#fff;border:0;border-radius:99px;width:22px;height:22px;cursor:pointer}
.ts-refs{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
.ts-ref{color:var(--text);text-decoration:none;display:flex;flex-direction:column;gap:4px;min-width:0}
.ts-ref img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:7px;border:1px solid var(--line)}
.ts-ref b{font-size:11.5px;color:var(--red)}.ts-ref span{font-size:11.5px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ts-tip{font-size:12px;color:var(--muted);line-height:1.5;margin:0}`;
const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
const fl = document.createElement('link'); fl.rel = 'stylesheet';
fl.href = 'https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=Do+Hyeon&family=Jua&family=Gothic+A1:wght@900&family=Noto+Sans+KR:wght@900&family=Anton&family=Bebas+Neue&display=swap';
document.head.appendChild(fl);

const FONTS = [['Black Han Sans', '검은고딕 (기본)'], ['Do Hyeon', '배민 도현'], ['Jua', '배민 주아'], ['Gothic A1', '고딕 A1 블랙'], ['Noto Sans KR', '본고딕 블랙']];
const EN_FONTS = { 'Black Han Sans': 'Anton', 'Do Hyeon': 'Anton', 'Jua': 'Bebas Neue', 'Gothic A1': 'Anton', 'Noto Sans KR': 'Anton' };
const COL = { yellow: '#FFE600', red: '#E10600', blue: '#0047FF', white: '#FFFFFF', black: '#000000' };
const BANNED = /(그리고|그래서|했는데|하지만|그런데|때문에)/;
const yt = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

// 구도: 레퍼런스는 실제 유튜브 썸네일 (조회수는 2026-12-02 기준)
const FMT = [
  { id: 'tier3', name: '3단 원색', tip: '노랑 후킹 / 액션 | 리액션 / 빨강·파랑 반전. 기본 추천', slots: ['왼쪽 · 액션', '오른쪽 · 얼굴 리액션'], top: 12, bot: 16, ex: ['30대 첫 스파링', '20대한테 3초 만에 깔렸다'],
    refs: [] },
  { id: 'versus', name: 'VS 대결', tip: '두 사람을 좌우에. 숫자를 붙이면 더 셈 (1명 vs 10명)', slots: ['왼쪽 편', '오른쪽 편'], top: 14, bot: 12, ex: ['30대 직장인 / 선수 출신 코치', '몇 초 버틸까?'], botLabel: '아래 질문',
    refs: [['uvwDUHWZ-pI', '2.0만', '국가대표 1명 vs 전국 최강 동호인 10명'], ['vN3lmUOg8cQ', '184만', '정지현 VS 김동현']] },
  { id: 'bigword', name: '큰 단어', tip: '두세 글자 단어 하나로 화면 아래를 꽉. 1초 만에 읽힘', slots: ['메인 장면'], top: 14, bot: 4, ex: ['선수 출신 코치랑 붙었다', '참교육'], topLabel: '작은 윗줄', botLabel: '큰 단어',
    refs: [['19Rpy8xZu2E', '3.1만', '국가대표vs구독자 공포의 레슬링 스파링'], ['-wqX1mY7s9M', '3.2만', '부천 레슬링체육관vs국가대표 스파링']] },
  { id: 'lead', name: '리드 문구 + 강조', tip: '장면 한 컷 + 큰 문구. 강조할 단어를 [[ ]]로 감싸면 노랑', slots: ['메인 장면'], top: 0, bot: 22, ex: ['', '국대 훈련을 [[30대]]가 받으면?'], botLabel: '큰 문구 ([[강조]], 줄바꿈은 /)',
    refs: [['PHE67B4sOoA', '1.5만', '일반인이 국대의 훈련을 받는다면?']] },
  { id: 'question', name: '질문 + 동그라미', tip: '안 하던 질문을 던지고, 결정적 디테일에 빨간 동그라미 (사진을 눌러 위치 지정)', slots: ['메인 장면'], top: 14, bot: 0, ex: ['이 손 위치 보이세요?', ''], topLabel: '질문',
    refs: [['kEpxCQCTyak', '3.0만', '[야차] 금메달 선수를 일반인이 이길 수 있을까?']] },
  { id: 'poster', name: '포스터 · 플레이리스트', tip: '어둡게 깔고 큰 제목. 롱폼 다큐·플레이리스트용', slots: ['배경 장면'], top: 14, bot: 24, ex: ['JUST WRESTLE', '퇴근하고 매트 위에서 듣는 노래'], topLabel: '큰 제목', botLabel: '작은 줄',
    refs: [['3WYSGCENgLo', '17.0만', 'Money Comics 플레이리스트'], ['yRI5R9KD5uo', '3.5만', '저승사자 김대리 1화 (AI 드라마)']] },
];
const FMB = Object.fromEntries(FMT.map(f => [f.id, f]));

const KEY = 'fieldnote.thumbStudio.v1';
const defaults = () => ({ fmt: 'tier3', size: 'long', font: 'Black Han Sans', botColor: 'red', accent: 'yellow', badge: true, badgeText: 'MAT STORY', dark: 45, texts: {}, circle: { x: .62, y: .5, r: .14, on: true } });
let S = defaults();
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') S = { ...S, ...s, circle: { ...S.circle, ...(s.circle || {}) } }; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const slots = [{}, {}];   // { img, url, zoom, ox, oy } — 사진은 메모리에만
const board = [];         // 비교 보드 (이번 세션)

const F = () => FMB[S.fmt] || FMB.tier3;
const txt = i => { const t = S.texts[S.fmt]; return (t && t[i] != null) ? t[i] : F().ex[i]; };
const clean = s => String(s || '').replace(/\[\[|\]\]/g, '').replace(/\//g, '');
const len = s => [...clean(s).replace(/\s/g, '')].length;
const dims = () => S.size === 'short' ? [1080, 1920] : [1280, 720];
const E = s => (typeof esc === 'function' ? esc(s) : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));

function errors() {
  const f = F(), e = [], a = txt(0), b = txt(1);
  if (f.top && len(a) > f.top) e.push(`${f.topLabel || '위 문구'} ${f.top}자 이하`);
  if (f.bot && len(b) > f.bot) e.push(`${f.botLabel || '아래 문구'} ${f.bot}자 이하`);
  if (f.id === 'tier3' && (BANNED.test(a) || BANNED.test(b))) e.push('설명하는 연결어(그리고·그래서·하지만…) 빼기');
  f.slots.forEach((n, i) => { if (!slots[i].img) e.push(`${n} 사진 넣기`); });
  return e;
}

// ---------- 그리기 ----------
function cover(ctx, s, x, y, w, h, label) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  if (s.img) {
    const z = s.zoom || 1, k = Math.max(w / s.img.width, h / s.img.height) * z;
    const iw = s.img.width * k, ih = s.img.height * k;
    ctx.drawImage(s.img, x + (w - iw) / 2 + (s.ox || 0), y + (h - ih) / 2 + (s.oy || 0), iw, ih);
  } else {
    ctx.fillStyle = '#23272f'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#8b929e'; ctx.font = `600 ${Math.round(h * .07)}px "Noto Sans KR", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label + ' 사진', x + w / 2, y + h / 2);
  }
  ctx.restore();
}
function segs(s) { const out = []; String(s).split(/(\[\[.*?\]\])/).forEach(p => { if (!p) return; const hi = p.startsWith('[['); out.push({ t: hi ? p.slice(2, -2) : p, hi }); }); return out; }
function fontFor(size, latin) { return `${S.font === 'Noto Sans KR' || S.font === 'Gothic A1' ? '900 ' : ''}${size}px "${latin ? EN_FONTS[S.font] : S.font}", "${S.font}", "Noto Sans KR", sans-serif`; }
function isLatin(s) { return /^[\x20-\x7e]+$/.test(clean(s)) && /[A-Za-z]/.test(s); }
// 한 줄(또는 / 로 나눈 여러 줄)을 상자에 꽉 맞춰 그리기
function textBox(ctx, s, x, y, w, h, o = {}) {
  const lines = String(s || '').split('/').map(l => l.trim()).filter(Boolean); if (!lines.length) return;
  const latin = isLatin(s), lh = 1.08;
  let size = Math.floor(h / lines.length / lh);
  const width = sz => Math.max(...lines.map(l => { ctx.font = fontFor(sz, latin); return segs(l).reduce((a, g) => a + ctx.measureText(g.t).width, 0); }));
  while (size > 10 && width(size) > w) size -= 2;
  if (o.max) size = Math.min(size, o.max);
  ctx.font = fontFor(size, latin); ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const total = lines.length * size * lh;
  lines.forEach((l, i) => {
    const gs = segs(l), lw = gs.reduce((a, g) => a + ctx.measureText(g.t).width, 0);
    let cx = o.align === 'left' ? x : o.align === 'right' ? x + w - lw : x + (w - lw) / 2;
    const cy = y + (h - total) / 2 + size * lh * (i + .5);
    gs.forEach(g => {
      if (o.stroke) { ctx.lineWidth = Math.max(4, size * .12); ctx.strokeStyle = o.stroke; ctx.strokeText(g.t, cx, cy); }
      if (o.glow) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = size * .15; }
      ctx.fillStyle = g.hi ? COL[S.accent] : (o.color || '#fff'); ctx.fillText(g.t, cx, cy); ctx.shadowBlur = 0;
      cx += ctx.measureText(g.t).width;
    });
  });
}
function badge(ctx, W, H, y) {
  if (!S.badge || !S.badgeText.trim()) return;
  const s = Math.round(Math.min(W, H) * .036);
  ctx.font = `${s}px "Black Han Sans", "Noto Sans KR", sans-serif`;
  const t = S.badgeText.trim(), w = ctx.measureText(t).width + s * 1.1, h = s * 1.6, x = W - w - s * .7;
  ctx.fillStyle = '#000'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, s * .3) : ctx.rect(x, y, w, h); ctx.fill();
  ctx.fillStyle = '#FFE600'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(t, x + s * .55, y + h / 2);
}
function shade(ctx, x, y, w, h, a) { const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, `rgba(0,0,0,${a * .25})`); g.addColorStop(1, `rgba(0,0,0,${a})`); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); }

// 각 구도가 사진 칸(rects)을 돌려주고 그 위에 글자를 그려요
function layout(ctx, W, H) {
  const f = F(), P = W < H, rects = [];
  ctx.textAlign = 'left'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const a = txt(0), b = txt(1);
  if (f.id === 'tier3') {
    const t = Math.round(H * (P ? .16 : .22)), bt = t, m = H - t - bt;
    if (P) { rects.push([0, t, W, m / 2 - 4], [0, t + m / 2 + 4, W, m / 2 - 4]); }
    else { const hw = (W - 8) / 2; rects.push([0, t, hw, m], [hw + 8, t, W - hw - 8, m]); }
    rects.forEach((r, i) => cover(ctx, slots[i], ...r, f.slots[i]));
    ctx.fillStyle = '#fff'; P ? ctx.fillRect(0, t + m / 2 - 4, W, 8) : ctx.fillRect((W - 8) / 2, t, 8, m);
    ctx.fillStyle = COL.yellow; ctx.fillRect(0, 0, W, t);
    textBox(ctx, a, W * .04, t * .1, W * .92, t * .8, { color: '#000' });
    ctx.fillStyle = COL[S.botColor]; ctx.fillRect(0, H - bt, W, bt);
    textBox(ctx, b, W * .04, H - bt + bt * .12, W * .92, bt * .76, { color: '#fff', stroke: '#000' });
    badge(ctx, W, H, t + H * .02);
  } else if (f.id === 'versus') {
    if (P) rects.push([0, 0, W, H / 2 - 3], [0, H / 2 + 3, W, H / 2 - 3]); else rects.push([0, 0, W / 2 - 3, H], [W / 2 + 3, 0, W / 2 - 3, H]);
    rects.forEach((r, i) => cover(ctx, slots[i], ...r, f.slots[i]));
    ctx.fillStyle = '#fff'; P ? ctx.fillRect(0, H / 2 - 3, W, 6) : ctx.fillRect(W / 2 - 3, 0, 6, H);
    shade(ctx, 0, H * .55, W, H * .45, S.dark / 100 + .3);
    const [l, r] = String(a).split('/').map(s => s.trim());
    const by = P ? H * .34 : H * .58, bh = P ? H * .1 : H * .2;
    textBox(ctx, l || '', W * .03, P ? H * .36 : by, P ? W * .94 : W * .44, bh, { color: '#fff', stroke: '#000' });
    textBox(ctx, r || '', P ? W * .03 : W * .53, P ? H * .86 : by, P ? W * .94 : W * .44, bh, { color: COL[S.accent], stroke: '#000' });
    ctx.save(); ctx.translate(W / 2, P ? H / 2 : H * .42); ctx.rotate(-.12);
    const vs = Math.round(Math.min(W, H) * .2); ctx.font = `${vs}px "Anton", "Black Han Sans", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = vs * .12; ctx.strokeStyle = '#000'; ctx.strokeText('VS', 0, 0); ctx.fillStyle = COL[S.botColor]; ctx.fillText('VS', 0, 0); ctx.restore(); ctx.textAlign = 'left';
    if (b) textBox(ctx, b, W * .1, H * (P ? .92 : .82), W * .8, H * (P ? .06 : .14), { color: '#fff', stroke: '#000' });
    badge(ctx, W, H, H * .03);
  } else if (f.id === 'bigword') {
    rects.push([0, 0, W, H]); cover(ctx, slots[0], ...rects[0], f.slots[0]);
    shade(ctx, 0, H * .45, W, H * .55, S.dark / 100 + .35);
    if (a) textBox(ctx, a, W * .05, H * (P ? .58 : .5), W * .9, H * (P ? .05 : .1), { color: '#fff', stroke: '#000' });
    textBox(ctx, b, W * .03, H * (P ? .63 : .6), W * .94, H * (P ? .2 : .36), { color: COL[S.accent], stroke: '#000' });
    badge(ctx, W, H, H * .03);
  } else if (f.id === 'lead') {
    rects.push([0, 0, W, H]); cover(ctx, slots[0], ...rects[0], f.slots[0]);
    shade(ctx, 0, H * .35, W, H * .65, S.dark / 100 + .3);
    textBox(ctx, b, W * .05, H * (P ? .6 : .48), W * .9, H * (P ? .3 : .46), { color: '#fff', stroke: '#000', align: P ? 'center' : 'left' });
    badge(ctx, W, H, H * .03);
  } else if (f.id === 'question') {
    rects.push([0, 0, W, H]); cover(ctx, slots[0], ...rects[0], f.slots[0]);
    const c = S.circle, r = Math.min(W, H) * c.r;
    if (c.on) { ctx.lineWidth = Math.max(8, r * .09); ctx.strokeStyle = COL.red; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 12; ctx.beginPath(); ctx.arc(W * c.x, H * c.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0; }
    const th = H * (P ? .14 : .24);
    ctx.fillStyle = COL.yellow; ctx.fillRect(0, P ? H * .06 : H * .05, W * (P ? 1 : .62), th);
    textBox(ctx, a, W * .03, (P ? H * .06 : H * .05) + th * .1, W * (P ? .94 : .56), th * .8, { color: '#000' });
    badge(ctx, W, H, H - H * .1);
  } else if (f.id === 'poster') {
    rects.push([0, 0, W, H]); cover(ctx, slots[0], ...rects[0], f.slots[0]);
    ctx.fillStyle = `rgba(0,0,0,${S.dark / 100})`; ctx.fillRect(0, 0, W, H);
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .2, W / 2, H / 2, Math.max(W, H) * .7); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.75)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    textBox(ctx, a, W * .06, H * (P ? .36 : .28), W * .88, H * (P ? .16 : .3), { color: '#fff', glow: true });
    ctx.fillStyle = COL[S.botColor]; ctx.fillRect(W * .42, H * (P ? .55 : .62), W * .16, Math.max(6, H * .01));
    textBox(ctx, b, W * .12, H * (P ? .58 : .67), W * .76, H * (P ? .05 : .1), { color: '#f1ede4' });
    badge(ctx, W, H, H * .04);
  }
  return rects;
}

let rectsNow = [];
function draw() {
  const cv = document.getElementById('tsCanvas'); if (!cv) return;
  const [W, H] = dims(); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const ctx = cv.getContext('2d'); rectsNow = layout(ctx, W, H);
  const er = document.getElementById('tsErrs'); if (er) { const e = errors(); er.textContent = e.length ? '⚠ ' + e.join(' · ') : '✓ 규칙 통과'; er.style.color = e.length ? 'var(--orange)' : 'var(--lime)'; }
  document.querySelectorAll('[data-ts-cnt]').forEach(el => { const i = +el.dataset.tsCnt, max = i ? F().bot : F().top, n = len(txt(i)); el.textContent = `${n}/${max}자`; el.classList.toggle('bad', n > max); });
}
let fontsReady = false;
function redrawSoon() { requestAnimationFrame(draw); if (!fontsReady && document.fonts) { const fams = [...FONTS.map(f => f[0]), 'Anton', 'Bebas Neue']; Promise.all(fams.map(f => document.fonts.load(`900 60px "${f}"`).catch(() => {}))).then(() => { fontsReady = true; draw(); }); } }

function loadFile(i, file) {
  if (!file || !/^image\//.test(file.type)) { if (typeof toast === 'function') toast('사진 파일만 넣을 수 있어요.'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { if (slots[i].url) URL.revokeObjectURL(slots[i].url); slots[i] = { img, url, zoom: 1, ox: 0, oy: 0 }; if (typeof render === 'function') render(); };
  img.src = url;
}

// ---------- 화면 ----------
window.thumbStudioPage = function () {
  const f = F(), sel = (id, v) => id === v ? 'on' : '';
  setTimeout(redrawSoon, 0);
  const field = (i, label, max) => max ? `<label class="ts-field">${E(label)} <input type="text" id="tsT${i}" data-ts-text="${i}" value="${E(txt(i))}" autocomplete="off"><span class="cnt" data-ts-cnt="${i}"></span></label>` : '';
  const slot = (n, i) => `<div class="ts-slot" data-ts-drop="${i}"><div class="pv" style="${slots[i].url ? `background-image:url('${slots[i].url}')` : ''}">${slots[i].url ? '' : '사진을 끌어다 놓거나<br>⌘V 로 붙여넣기'}</div>
    <b style="font-size:12px">${E(n)}</b><input type="file" accept="image/*" data-ts-file="${i}" id="tsFile${i}">
    <label for="tsZoom${i}">확대 <input type="range" min="1" max="3" step="0.05" id="tsZoom${i}" data-ts-zoom="${i}" value="${slots[i].zoom || 1}"></label></div>`;
  const refs = f.refs.length ? f.refs.map(([id, v, t]) => `<a class="ts-ref" href="https://www.youtube.com/watch?v=${E(id)}" target="_blank" rel="noopener"><img loading="lazy" alt="" src="${yt(id)}"><b>조회 ${E(v)}</b><span>${E(t)}</span></a>`).join('')
    : '<p class="ts-tip">3단 원색은 MAT STORY 기본 구도예요. 레퍼런스 보드의 시안 4장을 참고하세요.</p>';
  const H = typeof head === 'function' ? head('썸네일 제작소', '사진 넣고, 글자 쓰고, 저장. 단계 안의 썸네일과 별개로 언제든 바로 만들어요.', false) : '<h1>썸네일 제작소</h1>';
  return H + `<div class="ts-wrap" id="tsRoot">
  <div class="ts-panel">
    <h3>크기</h3><div class="ts-row"><button class="ts-chip ${sel('long', S.size)}" data-ts-size="long">롱폼 16:9 · 1280×720</button><button class="ts-chip ${sel('short', S.size)}" data-ts-size="short">쇼츠 표지 9:16 · 1080×1920</button></div>
    <h3>구도</h3><div class="ts-fmts">${FMT.map(x => `<button class="ts-fmt ${sel(x.id, S.fmt)}" data-ts-fmt="${x.id}"><b>${E(x.name)}</b><span>${E(x.tip)}</span></button>`).join('')}</div>
    <h3>사진</h3><div class="ts-slots">${f.slots.map(slot).join('')}</div>
    <p class="ts-tip">미리보기 위에서 사진을 끌면 위치가 옮겨져요.${f.id === 'question' ? ' 동그라미는 사진을 한 번 누른 자리로 가요.' : ''}</p>
    <h3>글자</h3>
    ${field(0, (f.topLabel || '위 문구') + (f.id === 'versus' ? ' (왼쪽 / 오른쪽)' : ''), f.top)}
    ${field(1, f.botLabel || '아래 문구', f.bot)}
    <div class="ts-row"><button class="ts-chip" data-ts-ex>예시 문구 넣기</button></div>
    <label class="ts-field">글꼴 <select id="tsFont" data-ts-font>${FONTS.map(([v, n]) => `<option value="${E(v)}" ${v === S.font ? 'selected' : ''}>${E(n)}</option>`).join('')}</select></label>
    <h3>색</h3>
    <div class="ts-row">${['red', 'blue'].map(c => `<button class="ts-chip ${sel(c, S.botColor)}" data-ts-bot="${c}">${c === 'red' ? '빨강 (충격)' : '파랑 (기록·사실)'}</button>`).join('')}</div>
    <div class="ts-row">${['yellow', 'red', 'white'].map(c => `<button class="ts-chip ${sel(c, S.accent)}" data-ts-acc="${c}">강조 ${c === 'yellow' ? '노랑' : c === 'red' ? '빨강' : '흰색'}</button>`).join('')}</div>
    <label class="ts-field" for="tsDark">배경 어둡게 <input type="range" id="tsDark" min="0" max="80" step="1" value="${S.dark}" data-ts-dark></label>
    ${f.id === 'question' ? `<label class="ts-field" for="tsCirc">동그라미 크기 <input type="range" id="tsCirc" min="0.05" max="0.3" step="0.01" value="${S.circle.r}" data-ts-circ></label>` : ''}
    <label class="checkrow"><input type="checkbox" id="tsBadge" data-ts-badge ${S.badge ? 'checked' : ''}> <span>채널 배지</span></label>
    <label class="ts-field">배지 글자 <input type="text" id="tsBadgeT" data-ts-badget value="${E(S.badgeText)}" maxlength="20"></label>
  </div>
  <div class="ts-stage">
    <canvas id="tsCanvas" class="ts-canvas ${S.size === 'short' ? 'port' : ''}" width="${dims()[0]}" height="${dims()[1]}" aria-label="썸네일 미리보기"></canvas>
    <div class="ts-errs" id="tsErrs"></div>
    <div class="ts-row"><button class="btn primary" data-ts-save>PNG로 저장</button><button class="btn" data-ts-board>비교 보드에 담기</button><button class="btn ghost" data-ts-reset>글자·설정 처음으로</button></div>
    ${board.length ? `<h3 style="margin:6px 0 0;font-size:13px;color:var(--muted)">비교 보드 (A/B 고르기 · 새로고침하면 사라져요)</h3><div class="ts-board">${board.map((u, i) => `<figure><img src="${u}" alt="후보 ${i + 1}"><button data-ts-unboard="${i}" aria-label="빼기">×</button></figure>`).join('')}</div>` : ''}
    <h3 style="margin:8px 0 0;font-size:13px;color:var(--muted)">이 구도의 레퍼런스</h3>
    <div class="ts-refs">${refs}</div>
  </div></div>`;
};

// ---------- 이벤트 ----------
const inRoot = el => el && el.closest && el.closest('#tsRoot');
document.addEventListener('click', e => {
  const t = e.target; if (!inRoot(t)) return;
  const b = t.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.tsSize) { S.size = d.tsSize; save(); render(); return; }
  if (d.tsFmt) { S.fmt = d.tsFmt; save(); render(); return; }
  if (d.tsBot) { S.botColor = d.tsBot; save(); render(); return; }
  if (d.tsAcc) { S.accent = d.tsAcc; save(); render(); return; }
  if ('tsEx' in d) { delete S.texts[S.fmt]; save(); render(); return; }
  if ('tsReset' in d) { const keep = S.size; S = defaults(); S.size = keep; save(); render(); return; }
  if ('tsSave' in d) {
    draw(); const cv = document.getElementById('tsCanvas');
    cv.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = `thumb-${S.fmt}-${S.size}-${new Date().toISOString().slice(0, 10)}.png`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); if (typeof toast === 'function') toast('PNG로 저장했어요.'); }, 'image/png');
    return;
  }
  if ('tsBoard' in d) { draw(); board.unshift(document.getElementById('tsCanvas').toDataURL('image/jpeg', .8)); if (board.length > 8) board.pop(); render(); return; }
  if (d.tsUnboard) { board.splice(+d.tsUnboard, 1); render(); }
});
document.addEventListener('input', e => {
  const t = e.target; if (!inRoot(t)) return; const d = t.dataset;
  if (d.tsText != null) { S.texts[S.fmt] = S.texts[S.fmt] || [txt(0), txt(1)]; S.texts[S.fmt][+d.tsText] = t.value; save(); draw(); }
  else if (d.tsZoom != null) { slots[+d.tsZoom].zoom = +t.value; draw(); }
  else if ('tsDark' in d) { S.dark = +t.value; save(); draw(); }
  else if ('tsCirc' in d) { S.circle.r = +t.value; save(); draw(); }
  else if ('tsBadget' in d) { S.badgeText = t.value; save(); draw(); }
});
document.addEventListener('change', e => {
  const t = e.target; if (!inRoot(t)) return; const d = t.dataset;
  if (d.tsFile != null && t.files && t.files[0]) loadFile(+d.tsFile, t.files[0]);
  else if ('tsFont' in d) { S.font = t.value; save(); draw(); }
  else if ('tsBadge' in d) { S.badge = t.checked; save(); draw(); }
});
// 끌어다 놓기 · 붙여넣기
document.addEventListener('dragover', e => { const s = e.target.closest && e.target.closest('[data-ts-drop]'); if (s) { e.preventDefault(); s.classList.add('drag'); } });
document.addEventListener('dragleave', e => { const s = e.target.closest && e.target.closest('[data-ts-drop]'); if (s) s.classList.remove('drag'); });
document.addEventListener('drop', e => { const s = e.target.closest && e.target.closest('[data-ts-drop]'); if (!s) return; e.preventDefault(); s.classList.remove('drag'); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(+s.dataset.tsDrop, f); });
document.addEventListener('paste', e => {
  if (!document.getElementById('tsRoot')) return; if (/^(INPUT|TEXTAREA)$/.test((e.target.tagName || '')) && e.target.type === 'text') return;
  const it = [...(e.clipboardData?.items || [])].find(x => x.type.startsWith('image/')); if (!it) return;
  e.preventDefault(); const empty = F().slots.findIndex((_, i) => !slots[i].img); loadFile(empty < 0 ? 0 : empty, it.getAsFile());
});
// 미리보기에서 사진 옮기기 · 동그라미 위치
let drag = null;
const pt = (cv, e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
document.addEventListener('pointerdown', e => {
  const cv = e.target; if (!cv || cv.id !== 'tsCanvas') return;
  const [x, y] = pt(cv, e), i = rectsNow.findIndex(r => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]);
  drag = { cv, i, x, y, moved: false, ox: i >= 0 ? (slots[i].ox || 0) : 0, oy: i >= 0 ? (slots[i].oy || 0) : 0 };
  cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing';
});
document.addEventListener('pointermove', e => {
  if (!drag) return; const [x, y] = pt(drag.cv, e), dx = x - drag.x, dy = y - drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
  if (drag.i >= 0 && slots[drag.i].img) { slots[drag.i].ox = drag.ox + dx; slots[drag.i].oy = drag.oy + dy; draw(); }
});
document.addEventListener('pointerup', e => {
  if (!drag) return; drag.cv.style.cursor = '';
  if (!drag.moved && S.fmt === 'question') { const [x, y] = pt(drag.cv, e); S.circle.x = x / drag.cv.width; S.circle.y = y / drag.cv.height; save(); draw(); }
  drag = null;
});
})();

// 최종 효과 (api 181): 숫자 올라가기 · 쿵 번쩍 · 펜으로 표시. 다 그린 영상 위에 마지막으로 얹어요.
// 작업판 미리보기(outputs/fieldnote-mots.js)와 그리는 코드가 똑같아서, 미리 본 그대로 나와요.
// 효과 없는 영상은 <이름>_효과전.mp4 로 남겨 둬요 → 효과만 바꿀 때는 본편을 다시 안 그리고 이것만 다시 얹어요.
import fs from 'node:fs';
import { ff, FONT_NAME } from './util.mjs';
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
export default MOTS;

const FPS = 30, W = 1080, H = 1920;
const ts = x => { const m = Math.floor(x / 60), s = x - m * 60; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const hex = c => `&H${c.slice(4, 6)}${c.slice(2, 4)}${c.slice(0, 2)}&`, al = a => `&H${Math.round(255 * (1 - Math.min(1, Math.max(0, a)))).toString(16).toUpperCase().padStart(2, '0')}&`;
const tagOf = s => s.t != null
  ? `{\\an5\\pos(${s.x.toFixed(1)},${s.y.toFixed(1)})\\fs${s.s.toFixed(1)}\\bord${s.b.toFixed(1)}\\c${hex(s.c)}\\alpha${al(s.a)}}${s.t}`
  : `{\\an7\\pos(0,0)\\bord${s.b}\\c${hex(s.c)}\\alpha${al(s.a)}\\p1}m ${s.p.map((q, i) => `${i === 1 ? 'l ' : ''}${Math.round(q[0])} ${Math.round(q[1])}`).join(' ')}`;
// list 의 t 는 멈춤까지 들어간 완성 영상 시각. 한 프레임씩 그리고, 똑같은 프레임이 이어지면 한 줄로 합쳐요
export function motsAss(list, font = FONT_NAME) {
  const cs = n => Math.floor(n * 100 / FPS + 1e-6) / 100, ev = [];
  list.forEach((m, li) => {
    const n0 = Math.ceil(m.t * FPS - 1e-6), open = new Map();
    for (let n = n0; ; n++) {
      const lt = n / FPS - m.t, S = lt < MOTS.len(m) ? MOTS.shapes(m, lt) : [];
      S.forEach((s, i) => { const x = tagOf(s), o = open.get(i); if (o && o.x === x) o.e = n + 1; else { if (o) ev.push(o); open.set(i, { x, s: n, e: n + 1, l: li * 10 + i }); } });
      for (const [i, o] of open) if (i >= S.length) { ev.push(o); open.delete(i); }
      if (lt >= MOTS.len(m)) break;
    }
  });
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\nYCbCr Matrix: None\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: M,${font},100,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`
    + ev.sort((a, b) => a.s - b.s || a.l - b.l).map(o => `Dialogue: ${o.l},${ts(cs(o.s))},${ts(cs(o.e))},M,,0,0,0,,${o.x}`).join('\n') + '\n';
}
const side = out => ({ plain: out.replace(/\.mp4$/, '_효과전.mp4'), meta: out.replace(/\.mp4$/, '_효과.json'), ass: out.replace(/\.mp4$/, '_효과.ass') });
const stamp = f => { const s = fs.statSync(f); return `${s.size}|${Math.round(s.mtimeMs)}`; };
// 효과를 얹기 전 영상. 효과를 얹은 뒤에 다른 단계가 영상을 새로 그렸으면 그 새 영상이 효과 전 영상이에요
export function motsPlain(out) {
  const { plain, meta } = side(out);
  try { if (JSON.parse(fs.readFileSync(meta, 'utf8')).out === stamp(out) && fs.existsSync(plain)) return plain; } catch {}
  return out;
}
const post = (t, holds) => holds.reduce((s, h) => h.t < t ? s + h.h : s, t);
export async function bakeMots(out, list, { holds = [], q, fontsDir, recolor = x => x }, ctx) {
  const { plain, meta, ass } = side(out), src = motsPlain(out), drop = () => { for (const f of [plain, meta, ass]) fs.rmSync(f, { force: true }); };
  if (!list.length) { if (src === plain) { fs.renameSync(plain, out); fs.utimesSync(out, new Date(), new Date()); } drop(); return false; }
  if (src === out) { fs.rmSync(plain, { force: true }); fs.copyFileSync(out, plain, fs.constants.COPYFILE_FICLONE); }
  const L = list.map(m => ({ ...m, t: post(m.t, holds) })), Z = L.filter(m => m.k === 'flash'), tmp = out.replace(/\.mp4$/, '_효과중.mp4');
  fs.writeFileSync(ass, recolor(motsAss(L)));
  // 쿵: 고른 점을 중심으로 화면이 확 커졌다 돌아와요 (MOTS.zoom 과 같은 식)
  const sum = f => Z.map(m => `gte(t,${m.t})*lt(t,${(m.t + MOTS.FLASH).toFixed(3)})*${f(m)}`).join('+'), z = Z.length ? `(1+${sum(m => `${0.05 * m.p}*pow(1-(t-${m.t})/${MOTS.FLASH},2)`)})` : '';
  const fx = Z.length ? `(0.5+${sum(m => (m.x / W - 0.5).toFixed(4))})` : '', fy = Z.length ? `(0.5+${sum(m => (m.y / H - 0.5).toFixed(4))})` : '';
  const sub = `subtitles=filename='${q(ass)}':fontsdir='${q(fontsDir)}'`;
  const vf = Z.length ? `[0:v]fps=${FPS},split[a][b];[b]scale=w='2*round(${W}*${z}/2)':h='2*round(${H}*${z}/2)':eval=frame:flags=bicubic[c];[a][c]overlay=x='(W-w)*${fx}':y='(H-h)*${fy}':eval=frame,${sub}[v]` : `[0:v]fps=${FPS},${sub}[v]`;
  try {
    await ff(['-i', plain, '-filter_complex', vf, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmp], ctx);
    fs.renameSync(tmp, out); fs.writeFileSync(meta, JSON.stringify({ out: stamp(out), list }));
  } finally { fs.rmSync(tmp, { force: true }); }
  return true;
}

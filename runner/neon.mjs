// 🌈 네온 라인업 (레퍼런스 쇼츠 qvbhEQmI60M): 검은 바탕 + 3:4 어두운 화면. 여는 말이 단어마다 켜지고,
// 사람마다 1초 움직임 → 박자에 맞춰 화면이 세로로 번지며 멈춤 → 네온 이름판. 사람마다 색이 바뀌어요
// 이름판 글자 = 그 장면의 자막 한 줄 ("작은 줄\n[[큰 줄]]"). 자막이 뜨는 순간이 곧 멈추는 순간이라, 자막 칸에서 글자도 때도 고칠 수 있어요
import { spawnSync } from 'node:child_process';
import { beastTimes, bodyX } from './beast.mjs';
const r2 = x => Math.round(x * 100) / 100, fr = t => Math.round(t * 30);
export const NEON_LAY = { vy: 240, vh: 1440, bg: 'black', key: 'neon' };
export const NEON_BAR = 8 / 3, NEON_LEAD = 1, NEON_OPEN = 3.4;   // 한 사람 = 한 마디(90bpm) · 움직이는 시간 · 여는 말 길이
export const NEON_COLS = ['39FF14', 'FF2D2D', '2BFFD5', 'FF8A1F', 'C6FF1A', '2E9BFF', 'B44CFF', 'FFD21F'];
const plain = t => String(t ?? '').replace(/\[\[|\]\]/g, '').trim(), lines = t => String(t ?? '').split(/\\n|\\N|\n/).map(x => x.trim()).filter(Boolean);

// 1차 컷을 박자에 맞춰요: 첫 컷 = 여는 장면, 나머지 = 한 사람씩 [멈출 순간 1초 전 ~ 한 마디]
export function neonTighten(plan) {
  const src = (plan.cuts || []).filter(c => +c.b > +c.a), out = [];
  src.forEach((c, i) => {
    const a = +c.a, b = +c.b;
    if (!i) { out.push({ ...c, speed: 1, a: r2(a), b: r2(Math.min(b, a + NEON_OPEN)) }); return; }
    const hit = Math.min(b, Math.max(a + Math.min(NEON_LEAD, b - a), c.hit != null ? +c.hit : a + (b - a) * 0.5));
    if (out.slice(1).some(x => Math.abs(x.hit - hit) < 1)) return;   // 같은 장면 다시 보기는 한 번만
    const s = Math.max(a, hit - NEON_LEAD); out.push({ ...c, speed: 1, a: r2(s), b: r2(s + NEON_BAR), hit: r2(hit) });
  });
  return { ...plan, cuts: out };
}
// 선수가 화면 가운데에 크게 오게 (가로·세로 위치와 살짝 확대). 내가 잡아 둔 위치는 그대로
export function neonFrame(plan, file, ffmpeg, aspect = 16 / 9) {
  let framed = 0; const box = 1080 / NEON_LAY.vh, zoom = 1.3, ratio = Math.min(1, box / aspect) / zoom, pan = (v, q) => Math.round(Math.min(1, Math.max(0, (v - q / 2) / (1 - q))) * 1000) / 1000;
  const cuts = plan.cuts.map(c => { if (c.hit == null || c.panX != null || c.zoom != null) return c;
    const look = (w, h, vf, q) => { const r = spawnSync(ffmpeg, ['-v', 'error', '-ss', String(Math.max(0, c.hit - 0.45)), '-t', '0.5', '-i', file, '-vf', `fps=15,scale=96:54,format=gray${vf}`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }); return r.status || !r.stdout?.length ? null : bodyX(r.stdout, w, h, q); };
    const A = Array.isArray(c.at) && c.at.length === 2 && c.at.every(v => +v > 0 && +v < 1) ? c.at.map(Number) : null;   // AI 가 본 선수 자리가 먼저 (움직임만 보면 심판을 따라가는 일이 있어요)
    const x = A ? A[0] : look(96, 54, '', ratio); if (x == null) return c; const y = A ? A[1] : look(54, 96, ',transpose=1,hflip', 1 / zoom); framed++;
    return { ...c, zoom, panX: pan(x, ratio), panY: Math.min(0.08, y == null ? 0.08 : pan(y, 1 / zoom)) }; });   // 아래 21%는 점수판·원본 로고 자리라 화면 밖으로
  return { ...plan, cuts, framed };
}
// 시각표: open 여는 장면 · hits 사람마다 [멈추는 순간 t, 끝 b]. 자막이 그 장면 안에서 시작하면 그때 멈춰요
export function neonScore(plan, caps = []) {
  const T = beastTimes(plan), end = T.length ? T.at(-1).b : 0;
  return { end: r2(end), open: T[0] ? { a: 0, b: r2(T[0].b) } : null, hits: T.slice(1).map((x, k) => { const d = x.b - x.a, q = caps.find(c => +c[0] >= x.a - 0.06 && +c[0] < x.b - 0.3);
    return { k, a: r2(x.a), b: r2(x.b), t: r2(Math.min(x.b - Math.min(0.6, d / 2), Math.max(x.a + Math.min(0.3, d / 3), q ? +q[0] : x.a + (x.c.hit != null ? x.c.hit - x.c.a : Math.min(NEON_LEAD, d / 2))))) }; }) };
}
// AI 에게 알려 줄 자리
export const neonSeats = S => [`- 여는 말: 0초 ~ ${r2(S.open.b - 0.1)}초 (한 줄짜리 자막 두 개가 아니라 두 줄짜리 자막 하나)`, ...S.hits.map(h => `- ${h.k + 1}번째 장면: 이름판은 ${h.t}초 ~ ${h.b}초 (컷 ${h.a}~${h.b}초)`)].join('\n');
// AI 가 쓴 자막을 자리에 맞춰요. 쓸 수 없으면 이유를 돌려줘요
export function neonCheck(j, S) {
  const c = j.captions, open = [], plate = S.hits.map(() => null);
  for (const q of c) { const m = (+q[0] + +q[1]) / 2; if (!Number.isFinite(m)) return '자막 시각이 이상해요.'; const k = S.hits.findIndex(h => m >= h.a && m < h.b + 0.05); if (k < 0) open.push(q); else if (plate[k]) return `${k + 1}번째 장면에 이름판이 두 개예요. 하나만.`; else plate[k] = q; }
  if (open.length !== 1) return '여는 말은 두 줄짜리 자막 하나여야 해요.';
  const miss = plate.findIndex(x => !x); if (miss >= 0) return `${miss + 1}번째 장면 이름판이 없어요.`;
  for (const [i, q] of [open[0], ...plate].entries()) { const L = lines(q[2]), n = i ? `${i}번째 이름판` : '여는 말', lim = i ? [20, 16] : [14, 14];
    if (L.length !== 2) return `${n}은 두 줄이어야 해요 (작은 줄, 큰 줄).`;
    for (const k of [0, 1]) if ([...plain(L[k])].length > lim[k]) return `${n} ${k + 1}번째 줄은 ${lim[k]}자 이내로 줄여라.`; }
  const who = Array.isArray(j.who) ? j.who : []; if (who.length !== plate.length) return `who 는 장면 수(${plate.length}개)만큼 있어야 해요.`;
  for (const [i, w] of who.entries()) { const nm = String(w?.name || '').trim(); if (nm && String(w?.seen || '').trim().length < 6) return `${i + 1}번째 이름 "${nm}" 을 어디서 확인했는지(seen) 적어라. 확인하지 못했으면 이름 대신 기술 이름을 쓰고 name 은 "" 로 비운다.`; }
  const big = plate.map(q => plain(lines(q[2])[1])); if (new Set(big).size !== big.length) return '큰 줄이 같은 이름판이 있어요. 장면마다 달라야 해요.';
  const put = (q, a, b) => [a, b, `${plain(lines(q[2])[0])}\n[[${plain(lines(q[2])[1])}]]`, ...q.slice(3)];
  j.captions = [put(open[0], 0, r2(S.open.b - 0.1)), ...plate.map((q, k) => put(q, S.hits[k].t, S.hits[k].b))];
  return '';
}
// 원본 밝기에 맞춰 어둡게: 새까만 바탕에 사람만 또렷하게
export const NEON_GRADE = "curves=all='0/0 0.25/0.05 0.5/0.34 0.75/0.74 1/0.98',huesaturation=saturation=-0.5:intensity=-0.35:colors=c+b:strength=3,eq=saturation=0.9";
export const neonGrade = y => { const v = Math.min(0.9, Math.max(0.08, ((+y || 120) - 16) / 219)), g = Math.min(1.5, Math.max(0.55, Math.log(v) / Math.log(0.38))); return `${Math.abs(g - 1) > 0.04 ? `eq=gamma=${r2(g)},` : ''}${NEON_GRADE}`; };
// 멈춤 + 세로 번짐 + 빛 번짐 + 가장자리 어둡게 (길이는 그대로)
export function neonMotion(vIn, out, L, S) {
  const vw = L.vw || 1080, vx = L.vx || 0, T = '((on-1)/30)', H = S.hits, sum = f => H.length ? H.map(h => `between(${T},${h.t},${r2(h.b - 0.02)})*${f(`(${T}-${h.t})`)}`).join('+') : '0';
  const Z = `(1.01+${sum(u => `(0.34*exp(-15*${u})+0.03*${u})`)})`, Y = `max(-H/2*(${Z}-1)/${Z},min(H/2*(${Z}-1)/${Z},${sum(u => `190*exp(-17*${u})`)}))`;
  const at = (a, b) => H.map(h => `between(n,${fr(h.t) + a},${fr(h.t) + b})`).join('+'), f = [`fps=30`, `trim=end_frame=${fr(S.end)}`, `crop=${vw}:${L.vh}:${vx}:${L.vy}`];
  if (H.length) f.push(`select='not(${H.map(h => `between(n,${fr(h.t) + 1},${fr(h.b) - 1})`).join('+')})'`, 'fps=30', 'tpad=stop_mode=clone:stop_duration=4', `trim=end_frame=${fr(S.end)}`);
  f.push(`perspective=x0='W/2-W/2/${Z}':y0='H/2-H/2/${Z}+${Y}':x1='W/2+W/2/${Z}':y1='H/2-H/2/${Z}+${Y}':x2='W/2-W/2/${Z}':y2='H/2+H/2/${Z}+${Y}':x3='W/2+W/2/${Z}':y3='H/2+H/2/${Z}+${Y}':sense=source:eval=frame`);
  if (H.length) for (const [a, b, s] of [[0, 0, 90], [1, 1, 48], [2, 2, 24], [3, 4, 10], [5, 6, 4]]) f.push(`gblur=sigma=0.6:sigmaV=${s}:steps=2:enable='${at(a, b)}'`);
  return [`${vIn}split[nn0][nn1]`, `[nn1]${f.join(',')},format=gbrp,split[nn2][nn3]`, `[nn3]scale=270:-2,gblur=sigma=7,scale=${vw}:${L.vh}[nn4]`, `[nn2][nn4]blend=all_mode=screen:all_opacity=0.22,format=yuv420p,vignette=PI/4.3,setsar=1[nn5]`, `[nn0][nn5]overlay=${vx}:${L.vy}[${out}]`];
}
// 글자. add(시작, 끝, 층, 스타일, 글) · size(글) = 글자 폭(1 = 글자 크기)
const bgr = h => `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`;
const core = c => '&H00' + c.slice(4, 10).match(/../g).map(h => Math.round(parseInt(h, 16) * 0.72 + 255 * 0.28).toString(16).padStart(2, '0')).join('').toUpperCase() + '&';   // 글자 속은 조금 더 밝게 (네온관)
export function neonText(add, caps, S, { esc, size, cx = 540, cy = 905 }) {
  const fit = (t, s) => Math.round(Math.min(s, 900 / Math.max(1, size(t)))), glow = (a, b, pos, col, fs, body, smear) => {
    add(a, b, 4, 'CapNeon', `{\\an5${pos}\\fs${fs}\\1a&HFF&\\3c${col}\\3a&H50&\\bord${Math.round(fs / 9)}\\shad0\\blur${Math.round(fs / 5)}${smear}}${body}`);
    add(a, b, 5, 'CapNeon', `{\\an5${pos}\\fs${fs}\\c${core(col)}\\3c&H00000000&\\3a&H90&\\bord3\\shad0\\blur${smear ? 14 : 1}${smear}}${body}`); };
  let red = 0;
  for (const [a, b, t] of caps) {
    const L = lines(t), k = S.hits.findIndex(h => +a >= h.a - 0.06 && +a < h.b - 0.3);
    if (k >= 0) {   // 이름판: 화면과 같이 세로로 번졌다가 딱 맞춰져요
      const two = L.length > 1, smear = '\\fscy300\\t(0,190,0.45,\\fscy100\\blur1)', hot = bgr(NEON_COLS[k % NEON_COLS.length]), s = S.hits[k].t, big = plain(L.slice(two ? 1 : 0).join(' ')), fs = fit(big, 112);
      if (two) glow(s, b, `\\pos(${cx},${cy - Math.round(fs / 2) - 16})`, '&H00FFFFFF&', fit(plain(L[0]), 54), esc(plain(L[0])), smear);
      glow(s, b, `\\pos(${cx},${cy + 42})`, hot, fs, esc(big), smear); continue;
    }
    // 여는 말: 단어가 하나씩 켜져요. 둘째 줄(또는 [[ ]] 단어)이 네온색
    const words = L.flatMap((x, i) => x.split(/\s+/).filter(Boolean).map(w => ({ w, i }))), step = Math.min(0.42, (b - a) * 0.62 / Math.max(1, words.length)) * 1000, hot = bgr(NEON_COLS[red++ % 2]); let n = 0;
    L.forEach((x, i) => { const ws = words.filter(q => q.i === i), on = /\[\[/.test(x) || (i && !/\[\[/.test(t)), fs = fit(plain(x), 104);
      glow(a, b, `\\pos(${cx},${cy + (L.length > 1 ? (i ? 62 : -62) : 0)})`, on ? hot : '&H00FFFFFF&', fs, ws.map(q => { const s = Math.round(n++ * step); return `{\\alpha&HFF&\\t(${s},${s + 70},\\alpha&H00&)}${esc(plain(q.w))}`; }).join(' '), ''); });
  }
}
// 현장 소리: 여는 장면만 들리고, 이름판에서는 음악에 자리를 비켜요
export const neonDuck = S => `volume='if(lt(t,${S.open?.b || 0}),0.5,0.12)':eval=frame`;
// 자작곡 (90bpm · 단조 · 사람마다 첫 박에 쾅). 파일 없이 계산으로 만들어 저작권 걱정이 없어요
export function neonTrack(S, end, music = true) {
  const SR = 48000, TAU = Math.PI * 2, N = Math.ceil(end * SR), dry = new Float32Array(N), wet = new Float32Array(N); let sd = 7;
  const nz = () => (sd = (sd * 1664525 + 1013904223) >>> 0) / 2147483648 - 1;
  const put = (t, d, f, w = 0.2) => { const a = Math.round(t * SR), n = Math.round(d * SR); for (let i = 0; i < n; i++) { const k = a + i; if (k < 0 || k >= N) continue; const y = f(i / SR); dry[k] += y; wet[k] += y * w; } };
  const lp = () => { let y = 0; return (x, f) => (y += (1 - Math.exp(-TAU * f / SR)) * (x - y)); }, hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const boom = (t, v) => { const l = lp(), h = lp(); put(t, 1.9, u => { const x = nz(); return v * (Math.tanh(2.2 * Math.sin(TAU * (38 * u + 4.5 * (1 - Math.exp(-14 * u))))) * Math.exp(-2.4 * u) + 1.2 * l(x, 2600) * Math.exp(-16 * u) + 0.22 * (x - h(x, 5000)) * Math.exp(-5 * u)); }, 0.45); };
  const whoosh = (b, d, v) => { const l = lp(), h = lp(); put(b - d, d, u => { const q = u / d, x = nz(); return v * (l(x, 400 + 6000 * q * q) - h(x, 200 + 900 * q)) * q * q; }, 0.1); };
  const pad = (t, d, ms, v) => { const l = lp(), l2 = lp(); put(t, d, u => { const s = ms.reduce((z, m) => z + 2 * ((hz(m) * u) % 1) + 2 * ((hz(m) * 1.006 * u) % 1) - 2, 0) / ms.length; return v * l2(l(s, 260 + 1500 * Math.exp(-3 * u)), 1400) * Math.min(1, u * 90, (d - u) * 12); }, 0.6); };
  const pluck = (t, m, v) => { const l = lp(); put(t, 0.5, u => v * l(2 * ((hz(m) * u) % 1) - 1, 300 + 4200 * Math.exp(-16 * u)) * Math.exp(-7 * u), 0.7); };
  const kick = (t, v) => put(t, 0.35, u => v * Math.tanh(2.6 * Math.sin(TAU * (46 * u + 4 * (1 - Math.exp(-30 * u))))) * Math.exp(-8 * u), 0.03);
  const clap = (t, v) => { const l = lp(), h = lp(); put(t, 0.3, u => { const x = nz(); return v * (l(x, 5200) - h(x, 900)) * Math.exp(-17 * u); }, 0.6); };
  const hat = (t, v) => { const l = lp(); put(t, 0.05, u => { const x = nz(); return v * (x - l(x, 7000)) * Math.exp(-80 * u); }, 0.05); };
  const CH = [[38, 50, 57, 62, 65], [34, 46, 53, 58, 62], [41, 53, 57, 60, 65], [36, 48, 55, 60, 64]], ARP = [0, 2, 1, 2, 3, 2, 1, 2], q = NEON_BAR / 4;
  if (music && S.open) { const o = S.hits[0]?.t ?? end; pad(0, o, [38, 50, 57], 0.3); for (let t = 0, k = 0; t < o - 0.1; t += q / 2, k++) { if (k % 2 === 0) kick(t, 0.5); pluck(t, CH[0][1 + ARP[k % 8]] + 12, 0.13); } }
  S.hits.forEach((h, i) => { const nx = S.hits[i + 1]?.t ?? end, c = CH[i % 4]; boom(h.t, i ? 1 : 1.25); if (!music) return; whoosh(h.t - 0.07, 0.55, 0.9);
    pad(h.t, nx - h.t, c, 0.5); { const d = nx - h.t - 0.1; put(h.t, d, u => 0.42 * Math.tanh(1.8 * Math.sin(TAU * hz(c[0]) * u)) * Math.min(1, u * 60, (d - u) * 30) * (0.55 + 0.45 * Math.min(1, ((u % q) / q) * 2.4)), 0.02); }
    for (let k = 0; h.t + k * q / 4 < nx - 0.62; k++) { const t = h.t + k * q / 4; if (k && k % 16 in { 6: 1, 10: 1 }) kick(t, 0.8); if (k % 8 === 4) clap(t, 0.55); if (k % 2 === 0) { hat(t, k % 4 ? 0.2 : 0.11); pluck(t, c[1 + ARP[(k / 2) % 8]] + 12, 0.16); } } });
  for (const h of S.hits) { const a = Math.round((h.t - 0.07) * SR), z = Math.round(h.t * SR) - 1; for (let i = Math.max(0, a); i < z && i < N; i++) { const g = Math.max(0.05, 1 - (i - a) / 600); dry[i] *= g; wet[i] *= g; } }   // 쾅 직전 짧은 정적
  return [0, 1].map(ch => { const o = new Float32Array(N); for (const L of ch ? [1687, 2053, 2251, 1423] : [1557, 1977, 2099, 1356]) { const b = new Float32Array(L); let k = 0, y = 0; for (let i = 0; i < N; i++) { const v = b[k]; y = v * 0.7 + y * 0.3; b[k] = wet[i] + y * 0.8; o[i] += v * 0.25; k = (k + 1) % L; } }
    for (let i = 0; i < N; i++) o[i] = Math.tanh(0.85 * (dry[i] + o[i])) * Math.min(1, (N - i) / (SR * 0.25)); return o; });
}
// 자막 지시문
export const neonAsk = ({ head, frame, check, caps, S, frames, memo, en, src = '' }) => `${head}
이미 정한 제목: ${JSON.stringify(frame)}
${check}
이번 할 일: 네온 라인업 글자. 화면에 나오는 글은 여는 말 하나와 장면마다 이름판 하나뿐이다.
자리 (완성 영상 초):
${neonSeats(S)}
${caps}
${frames}${memo ? `- 사용자가 적은 내용을 여는 말과 이름판에 먼저 반영한다: ${memo}\n` : ''}${src}
${en ? '- 영어로만 쓴다.\n' : ''}JSON 하나만 답해라: {"captions":[[시작,끝,"작은 줄\\n[[큰 줄]]"]],"who":[{"name":"이름판에 쓴 선수 이름, 안 썼으면 빈 문자열","seen":"그 이름을 본 파일과 읽은 글자, 그 사람이 기술을 거는 쪽이라는 근거"}],"facts":["쓴 사실과 근거 한 줄씩"]}`;

// 💀 BEAST MODE 그리기 (2027-01-01 세 번째: 경외감). 꾸밈 대신 '꽂히는 순간' 하나에 다 걸어요:
// 숨죽임(흑백·심장) → 들어 올림(천천히 다가가며 소리가 차오름) → 완전한 정적 → 쾅(화면이 멈추고 뒤집히고 흔들림) → 아무 말 없는 여운. ai.mjs 가 불러요.
import { spawnSync } from 'node:child_process';
const W = 1080, H = 1920, r2 = x => Math.round(x * 100) / 100, n = x => Math.round(x);
// 늘 같은 그림이 나오게 씨앗 있는 난수
const rnd = seed => { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
// 질감: 배경은 새까맣게 죽이고 피부 결·근육만 살려요 (잡티 지우기 → 큰 결 세우기 → 어두운 곳 누르기 → 매트·간판 색 빼기 → 잔결). 2027-01-01 사용자가 고른 참고 쇼츠 느낌
export const BEAST_GRADE = "hqdn3d=3:3:5:5,unsharp=13:13:1.2:3:3:0,curves=all='0/0 0.22/0.02 0.4/0.27 0.62/0.68 0.8/0.89 1/0.98',huesaturation=saturation=-0.45:colors=y+g+c+b+m:strength=3,eq=saturation=0.78,colorbalance=rs=-0.06:gs=0.01:bs=0.06:rh=-0.02:bh=0.03,unsharp=5:5:1.2:3:3:0"

const spd = c => Math.min(1, Math.max(0.1, +c.speed || 1)), slow = c => spd(c) < 1, big = c => /MONEY|PUNCH/i.test(String(c.tag || ''));
// 컷마다 완성 화면의 진짜 시작·끝 (c.out 은 0.1초로 반올림돼 있어서 충격이 어긋나요)
export function beastTimes(plan) { let t = 0; return (plan.cuts || []).map(c => { const d = (c.b - c.a) / spd(c), x = { c, a: t, b: t + d }; t += d; return x; }); }
// 시각표 (완성 화면 초). 컷의 hit = 몸이 매트에 꽂히는 원본 초
// hits 충격 · main 가장 큰 충격(슬로우로 들어 올린 뒤 처음 꽂히는 것) · lock 숨죽임 · lift 들어 올림 · gap 정적 · still 여운 · tail 마지막 여운
export function beastScore(plan) {
  const T = beastTimes(plan), end = T.length ? T.at(-1).b : 0, hits = [];
  T.forEach((x, i) => { const h = +x.c.hit; if (!Number.isFinite(h) || h < x.c.a - 0.01 || h > x.c.b + 0.01) return; const t = r2(x.a + (h - x.c.a) / spd(x.c)); if (!hits.length || t - hits.at(-1).t >= 0.45) hits.push({ t, i, slow: slow(x.c) }); });
  const S = { hits, main: null, lock: null, lift: null, gap: null, still: null, tail: null, end: r2(end) }; if (!hits.length) return S;
  // 바로 앞에 슬로우가 이어진 충격이 주인공. 없으면 두 번째(첫 장면은 맛보기), 하나뿐이면 그것
  const M = S.main = hits.find(h => h.i > 0 && slow(T[h.i - 1].c)) || hits.find(h => h.i > 0 && h.slow) || hits.find(h => h.i > 0) || hits[0], prev = hits[hits.indexOf(M) - 1];
  const floor = prev ? prev.t + 0.25 : 0; let k = M.i; while (k > 0 && slow(T[k - 1].c) && (T[k].c.a - T[k - 1].c.b) < 0.6 && T[k].c.a >= T[k - 1].c.a) k--;
  const up = Math.max(floor, M.t - 4.5, Math.min(T[k].a, M.t - 0.5)); S.gap = { a: r2(Math.max(0, M.t - 0.24)), b: M.t }; if (S.gap.a - up >= 0.25) S.lift = { a: r2(up), b: S.gap.a };
  const lo = Math.max(floor, up - 5), st = T.filter((x, i) => i && i < k + (T[k].a < up ? 1 : 0) && x.a >= lo - 0.2).map(x => Math.max(x.a, prev ? prev.t + 0.2 : 0)), la = st.length ? Math.min(...st) : lo; if (up - la >= 0.8) S.lock = { a: r2(la), b: r2(up) };
  const nx = hits[hits.indexOf(M) + 1], after = T.slice(M.i + 1).find((x, i) => x.a > M.t + 0.7); S.still = { a: r2(M.t + 0.3), b: r2(Math.min(nx ? nx.t - 0.3 : end, after ? after.a : end, M.t + 2.2)) }; if (S.still.b - S.still.a < 0.3) S.still = { a: S.still.a, b: r2(S.still.a + 0.3) };
  const L = T.at(-1), lastHit = hits.at(-1).t; if (L.a > lastHit + 0.2 && L.b - L.a >= 0.8) S.tail = r2(L.a);
  return S;
}
// 컷에 hit 이 없으면 화면에서 찾아요: 큰 장면(MONEY·PUNCH) 묶음에서 움직임이 가장 컸다가 뚝 멎는 순간 = 몸이 매트에 닿은 순간
export function motionHit(m, fps) {   // m = 프레임마다 바뀐 양
  const k = Math.max(1, Math.round(fps * 0.1)), w = Math.max(2, Math.round(fps * 0.3)), sm = m.map((_, i) => { const q = m.slice(Math.max(0, i - 1), i + 2); return q.reduce((a, b) => a + b, 0) / q.length; }), avg = (a, b) => { const q = sm.slice(Math.max(0, a), Math.max(1, b)); return q.length ? q.reduce((s, x) => s + x, 0) / q.length : 0; };
  let best = -1, at = -1; for (let i = w; i < m.length - k; i++) { const v = avg(i - w, i) - avg(i + 1, i + 1 + w); if (v > best) { best = v; at = i; } }
  return best > avg(0, m.length) * 0.25 ? at / fps : null;
}
export function fillHits(plan, file, ffmpeg) {
  const cuts = plan.cuts || []; if (cuts.some(c => Number.isFinite(+c.hit) && c.hit != null)) return { ...plan, found: 0 };
  let found = 0; const fps = 24, sw = 64, sh = 36, out = cuts.map(c => ({ ...c }));
  out.forEach((c, i) => { if (!big(c) || c.b - c.a < 0.5) return; const nx = out[i + 1]; if (slow(c) && nx && big(nx) && Math.abs(nx.a - c.b) < 0.3) return;   // 이어지는 동작이면 마지막 컷에서만 꽂혀요
    const r = spawnSync(ffmpeg, ['-v', 'error', '-ss', String(c.a), '-t', String(c.b - c.a), '-i', file, '-vf', `fps=${fps},scale=${sw}:${sh},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }); const b = r.stdout, z = sw * sh, m = [0]; if (r.status || !b) return;
    for (let f = 1; (f + 1) * z <= b.length; f++) { let s = 0; for (let p = 0; p < z; p++) s += Math.abs(b[f * z + p] - b[(f - 1) * z + p]); m.push(s / z); }
    const h = motionHit(m, fps); if (h != null) { c.hit = r2(Math.max(c.a, c.a + h - 0.1)); found++; } });   // 멎은 순간은 닿은 순간보다 0.1초쯤 늦어요
  return { ...plan, cuts: out, found };
}
// 화면 움직임 (경기 화면 칸만). 끝나면 정확히 제자리라 동그라미 위치가 안 밀려요
export function beastMotion(vIn, out, L, S) {
  if (!S.hits.length) return [`${vIn}null[${out}]`];
  const vx = L.vx || 0, vw = L.vw || W, vh = Math.min(L.vh, H - L.vy), T = '((on-1)/30)', M = S.main, amp = h => h === M ? 1 : 0.62, D = 0.8;
  const sum = f => S.hits.map(h => `between(${T},${h.t},${r2(h.t + D)})*${amp(h)}*${f(`(${T}-${h.t})`)}`).join('+'), ease = (a, b, z) => `between(${T},${a},${r2(b - 0.01)})*${z}*pow(max(0,${T}-${a})/${r2(Math.max(0.1, b - a))},1.6)`;
  const Z = `(1+${sum(u => `0.42*exp(-6*${u})*(1-${u}/${D})`)}${S.lock ? '+' + ease(S.lock.a, S.lock.b, 0.1) : ''}${S.lift ? '+' + ease(S.lift.a, M.t, 0.16) : ''}${S.tail ? `+gte(${T},${S.tail})*0.05*(${T}-${S.tail})/${r2(Math.max(0.5, S.end - S.tail))}` : ''})`;
  const X = `(${sum(u => `52*exp(-6*${u})*(1-${u}/${D})*sin(71*${u})`)})`, Y = `(${sum(u => `74*exp(-6*${u})*(1-${u}/${D})*cos(58*${u})`)})`;
  const lim = (v, m) => `max(-${m}*(${Z}-1)/${Z},min(${m}*(${Z}-1)/${Z},${v}))`, x = lim(X, 'W/2'), y = lim(Y, 'H/2');   // 당긴 만큼 안에서만 흔들려서 빈 자리가 안 보여요
  const on = (a, b, list = S.hits) => list.map(h => `between(t,${r2(h.t + a)},${r2(h.t + b)})`).join('+'), f = [];
  f.push(`perspective=x0='W/2-W/2/${Z}+${x}':y0='H/2-H/2/${Z}+${y}':x1='W/2+W/2/${Z}+${x}':y1='H/2-H/2/${Z}+${y}':x2='W/2-W/2/${Z}+${x}':y2='H/2+H/2/${Z}+${y}':x3='W/2+W/2/${Z}+${x}':y3='H/2+H/2/${Z}+${y}':sense=source:eval=frame`);
  if (S.lock) { const e = `enable='between(t,${S.lock.a},${r2(S.lock.b - 0.02)})'`; f.push(`hue=s=0.06:${e}`, `eq=contrast=1.12:brightness=0.03:gamma=1.32:${e}`); }
  f.push('vignette=PI/4.6');
  // 충격 프레임: 흑백이 뒤집힌 한 순간 → 진한 흑백 → 색이 돌아와요. 한 번씩만 (깜빡이지 않게)
  f.push(`hue=s=0:enable='${on(-0.01, 0.15)}'`, `eq=contrast=1.7:brightness=0.03:enable='${on(-0.01, 0.15)}'`, `negate=enable='${on(-0.01, 0.05)}'`, `rgbashift=rh=16:bh=-16:enable='${on(0.16, 0.26)}'`);
  // 히트스톱: 닿는 프레임에서 화면이 얼어붙어요 (전체 길이는 그대로)
  const fz = S.hits.map((h, i) => { const k = n(h.t * 30), z = h === M ? 8 : 4; return `[bz${i}][bf${i}]freezeframes=first=${k}:last=${k + z}:replace=${k}[bz${i + 1}]`; }), N = S.hits.length;
  return [`${vIn}fps=30,split=${N + 1}[bz0]${S.hits.map((_, i) => `[bf${i}]`).join('')}`, ...fz, `[bz${N}]split[bm0][bm1]`, `[bm1]crop=${vw}:${vh}:${vx}:${L.vy},${f.join(',')}[bm2]`, `[bm0][bm2]overlay=${vx}:${L.vy}[${out}]`];
}
// 현장 소리 크기: 숨죽임엔 멀리, 들어 올릴 땐 반만, 정적과 여운엔 없음
export const beastDuck = S => { const v = [], z = (x, q) => x && v.push(`volume=${q}:enable='between(t,${x.a},${r2(x.b - 0.01)})'`); z(S.lock, 0.08); z(S.lift, 0.3); z(S.gap, 0); z(S.still, 0.05); return v.join(','); };

// 거칠게 찢긴 네모
function torn(x0, y0, x1, y1, amp, R, sides = 'tblr') {
  const p = [], j = () => (R() - 0.5) * 2 * amp, step = 26;
  for (let x = x0; x < x1; x += step * (0.5 + R())) p.push([x, y0 + (sides.includes('t') ? j() : 0)]);
  for (let y = y0; y < y1; y += step * 0.45) p.push([x1 + (sides.includes('r') ? j() * 1.8 : 0), y]);
  for (let x = x1; x > x0; x -= step * (0.5 + R())) p.push([x, y1 + (sides.includes('b') ? j() : 0)]);
  for (let y = y1; y > y0; y -= step * 0.45) p.push([x0 + (sides.includes('l') ? j() * 1.8 : 0), y]);
  return `m ${n(p[0][0])} ${n(p[0][1])} l ` + p.slice(1).map(q => `${n(q[0])} ${n(q[1])}`).join(' ');
}
// 화면 장식: 도장 하나뿐이에요. 숨죽임부터 여운까지는 도장도 비켜서 기술만 보여요. add(a,b,층,스타일,글), L = 경기 화면 칸, red = ASS 빨강, tw = 도장 글자 폭(글자 크기 1일 때)
export function beastDecor(add, { S, L, red, end, tw, serNo }) {
  const R = rnd(7), top = L.vy, fs = 50, x0 = 34, y0 = top + 34, w = n(tw * fs * 1.02) + 44, txt = `BEAST MODE${serNo ? ' #' + serNo : ''}`, a1 = torn(8, 10, w + 7, 78, 6, R), a2 = torn(0, 0, w, 70, 6, R);
  const hide = S.lock || S.lift ? [(S.lock || S.lift).a, S.still ? S.still.b : S.main.t + 1] : null;
  for (const [a, b] of hide ? [[0, hide[0]], [hide[1], end]] : [[0, end]]) { if (b - a < 0.1) continue; const slam = `\\org(${x0},${y0 + 35})\\frz3\\fscx135\\fscy135\\alpha&H60&\\t(0,130,0.6,\\fscx100\\fscy100\\alpha&H00&)`;
    add(a, b, 6, 'Draw', `{\\an7\\pos(${x0},${y0})\\bord0\\shad0${slam}\\1c&H000000&\\p1}${a1}{\\p0}`);
    add(a, b, 6, 'Draw', `{\\an7\\pos(${x0},${y0})\\bord0\\shad0${slam}\\1c${red}\\p1}${a2}{\\p0}`);
    add(a, b, 7, 'BeastTag', `{\\an5\\pos(${x0 + w / 2},${y0 + 36})\\fs${fs}\\fax-0.18${slam}}${txt}`); }
}
// 자막 한 줄. quiet(숨죽임·여운) = 조용한 흰 글씨의 크기, 아니면 위에서 내리찍혀요: 짧을수록 화면을 꽉 채워요. w = 글자 크기 1일 때 가장 긴 줄 폭
export const beastCap = (txt, red, w, quiet = 0) => {
  if (quiet) return { tag: `\\fs${quiet}\\bord5\\fsp4\\fad(140,60)`, text: txt.replace(/\[\[|\]\]/g, '') };
  return { tag: `\\fs${n(Math.max(64, Math.min(340, 900 / Math.max(1, w))))}\\fax-0.12\\fscx230\\fscy230\\blur8\\alpha&H90&\\t(0,100,0.5,\\fscx100\\fscy106\\blur0\\alpha&H00&)`,
    text: txt.replace(/\[\[(.+?)\]\]/g, `{\\c${red}}$1{\\c&HFFFFFF&}`) }; };

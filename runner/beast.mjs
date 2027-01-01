// 💀 BEAST MODE 그리기 (2027-01-01 세 번째: 경외감). 꾸밈 대신 '꽂히는 순간' 하나에 다 걸어요:
// 숨죽임(흑백·심장) → 들어 올림(천천히 다가가며 소리가 차오름) → 완전한 정적 → 쾅(화면이 멈추고 뒤집히고 흔들림) → 아무 말 없는 여운. ai.mjs 가 불러요.
import { spawnSync } from 'node:child_process';
import { beastBeat } from './beast-sound.mjs';
const W = 1080, H = 1920, r2 = x => Math.round(x * 100) / 100, n = x => Math.round(x);
// 늘 같은 그림이 나오게 씨앗 있는 난수
const rnd = seed => { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
// 질감: 배경은 새까맣게 죽이고 피부 결·근육만 살려요 (잡티 지우기 → 큰 결 세우기 → 어두운 곳 누르기 → 매트·간판 색 빼기 → 잔결). 2027-01-01 사용자가 고른 참고 쇼츠 느낌
export const BEAST_GRADE = "hqdn3d=3:3:5:5,unsharp=13:13:1.2:3:3:0,curves=all='0/0 0.22/0.02 0.4/0.27 0.62/0.68 0.8/0.89 1/0.98',huesaturation=saturation=-0.45:colors=y+g+c+b+m:strength=3,eq=saturation=0.78,colorbalance=rs=-0.06:gs=0.01:bs=0.06:rh=-0.02:bh=0.03,unsharp=5:5:1.2:3:3:0"

// 원본이 어두운 경기장이면 먼저 밝혀요: 배경은 까맣게 두되 선수까지 묻히면 안 돼요. y = 원본 평균 밝기(16~235), 밝은 원본은 그대로
export const beastGrade = y => { const v = (Math.min(200, Math.max(30, +y || 120)) - 16) / 219, g = Math.min(1.6, Math.log(v) / Math.log(0.44)); return g > 1.04 ? `eq=gamma=${r2(g)},${BEAST_GRADE}` : BEAST_GRADE; };
export function sourceLuma(plan, file, ffmpeg) {   // 큰 장면 몇 군데의 가운데 밝기
  const C = (plan.cuts || []).filter(big), L = (C.length ? C : plan.cuts || []).slice(0, 6), v = [];
  for (const c of L) { const r = spawnSync(ffmpeg, ['-hide_banner', '-ss', String((+c.a + +c.b) / 2), '-i', file, '-frames:v', '1', '-vf', 'scale=160:-2,signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-'], { encoding: 'utf8' }), m = /YAVG=([\d.]+)/.exec(r.stderr || ''); if (m) v.push(+m[1]); }
  return v.length ? v.sort((a, b) => a - b)[v.length >> 1] : null;
}
const spd = c => Math.min(1, Math.max(0.1, +c.speed || 1)), slow = c => spd(c) < 1, big = c => /MONEY|PUNCH/i.test(String(c.tag || ''));
// 컷마다 완성 화면의 진짜 시작·끝 (c.out 은 0.1초로 반올림돼 있어서 충격이 어긋나요)
export function beastTimes(plan) { let t = 0; return (plan.cuts || []).map(c => { const d = (c.b - c.a) / spd(c), x = { c, a: t, b: t + d }; t += d; return x; }); }
// 시각표 (완성 화면 초). 컷의 hit = 몸이 매트에 꽂히는 원본 초
// hits 충격 · main 가장 큰 충격(슬로우로 들어 올린 뒤 처음 꽂히는 것) · lock 숨죽임 · lift 들어 올림 · gap 정적 · still 여운 · tail 마지막 여운
export function beastScore(plan) {
  const T = beastTimes(plan), end = T.length ? T.at(-1).b : 0, hits = [];
  T.forEach((x, i) => { const h = +x.c.hit; if (!Number.isFinite(h) || h < x.c.a - 0.01 || h > x.c.b + 0.01) return; const t = r2(x.a + (h - x.c.a) / spd(x.c)); if (!hits.length || t - hits.at(-1).t >= 0.45) hits.push({ t, i, slow: slow(x.c), ...(x.c.echo && { echo: +x.c.echo }) }); });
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
// 더 자극적으로 (2027-01-01 "뭔가 더 자극적이어야해"): AI 가 고른 컷을 몰아치게 다시 짜요.
// 첫 2초 = 서로 다른 던지기 셋이 쾅쾅쾅 (마지막 던지기는 아껴 둬요) → 숨죽임·들어 올림은 짧게 → 쾅 → 같은 순간을 점점 당기며 두 번 더 → 다시 보기·여운은 절반. 꽂히는 곳을 모르거나 너무 짧아지면 그대로 둬요
export function beastTighten(plan) {
  const C = plan.cuts || [], S = beastScore(plan), M = S.main, len = L => L.reduce((t, c) => t + (c.b - c.a) / spd(c), 0); if (!M || C.length < 3 || C.some(c => c.echo || c.volley)) return plan;
  const has = c => c.hit != null && +c.hit >= +c.a - 0.01 && +c.hit <= +c.b + 0.01, mc = C[M.i], same = (x, y) => Math.abs(x - y) < 0.8, U = [];   // U = 서로 다른 던지기
  for (const c of [mc, ...C]) if (has(c) && !U.some(u => same(u.hit, +c.hit))) U.push({ hit: +c.hit, a: Math.min(...C.filter(x => has(x) && same(+x.hit, +c.hit)).map(x => +x.a)), b: Math.max(...C.filter(x => has(x) && same(+x.hit, +c.hit)).map(x => +x.b)) });
  const shot = (u, pre, post, o) => ({ a: r2(Math.max(u.a, u.hit - pre)), b: r2(Math.min(u.b, u.hit + post)), speed: 1, tag: 'MONEY', hit: u.hit, ...o });
  const out = (U.length > 2 ? U.slice(0, -1) : U.slice(0, 1)).slice(0, 3).map((u, i) => shot(u, 0.4, 0.2, { role: i ? 'score' : C[0].role, beat: 'hook', volley: 1 })), cap = (c, d, end) => { const s = Math.min(c.b - c.a, d * spd(c)); return end ? { ...c, a: r2(c.b - s) } : { ...c, b: r2(+c.a + s) }; };
  const near = C[M.i + 1] && !has(C[M.i + 1]) && Math.abs(C[M.i + 1].a - mc.b) < 0.5 ? M.i + 1 : M.i;   // 연타는 여운 바로 뒤에
  C.forEach((c, i) => { if (!i) return; const last = i === C.length - 1, pv = C[i - 1], joined = pv && Math.abs(pv.b - c.a) < 0.1;
    if (has(c)) out.push(slow(c) ? { ...c, a: r2(Math.max(c.a, c.hit - 0.45)), b: r2(Math.min(c.b, +c.hit + 0.3)), speed: Math.max(0.35, spd(c)) } : { ...c, a: joined ? c.a : r2(Math.max(c.a, c.hit - 0.8)), b: r2(Math.min(c.b, +c.hit + (i === M.i ? 0.3 : 0.5))) });
    else if (last) out.push(cap(c, 1.6)); else if (slow(c) && big(c)) out.push({ ...c, speed: r2(Math.min(1, Math.max(spd(c), (c.b - c.a) / (i < M.i ? 2.2 : 1.3)))) });
    else if (i === near) out.push(cap(c, 0.8)); else if (!/REACT/i.test(String(c.tag || ''))) out.push(cap(c, i < M.i ? 1.6 : 1.2, true));
    if (i === near) for (const k of [1, 2]) out.push(shot(U[0], 0.3, 0.22, { role: mc.role, beat: mc.beat, echo: k })); });
  if (!out.some((c, i) => i && c.role === 'outro')) out.at(-1).role = C.at(-1).role;
  return len(out) < 12 || len(out) > len(C) + 1 ? plan : { ...plan, cuts: out.map(({ out: _, ...c }) => c) };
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
// 선수를 화면 가운데에: 카메라가 움직인 만큼 맞춰 겹친 뒤, 남은 움직임(= 몸)이 가장 많이 들어오는 가로 자리를 찾아요. b = 회색 프레임들(w×h), ratio = 세로 화면이 원본 폭에서 차지하는 비율. 못 찾으면 null
export function bodyX(b, w, h, ratio) {
  const z = w * h, N = Math.floor(b.length / z), col = new Float64Array(w), y0 = Math.round(h * 0.2), y1 = Math.round(h * 0.95), R = Math.round(w / 8);
  for (let f = 1; f < N; f++) { let best = Infinity, dx = 0, dy = 0; const P = (f - 1) * z, Q = f * z;
    for (let v = -2; v <= 2; v++) for (let u = -R; u <= R; u++) { let s = 0, k = 0; for (let y = 2; y < h - 2; y += 2) for (let x = R; x < w - R; x += 2) { s += Math.min(30, Math.abs(b[Q + y * w + x] - b[P + (y + v) * w + x + u])); k++; } if ((s /= k) < best) { best = s; dx = u; dy = v; } }
    for (let y = y0; y < y1; y++) for (let x = Math.max(0, -dx); x < w - Math.max(0, dx); x++) { const q = P + Math.min(h - 1, Math.max(0, y + dy)) * w + x + dx, d = Math.abs(b[Q + y * w + x] - b[q]) - 12 - best; if (d > 0) col[x] += Math.min(40, d) * (0.5 + f / N); } }
  const tot = col.reduce((a, c) => a + c, 0), win = Math.max(1, Math.round(w * ratio)); if (!(tot > z * 0.02)) return null;
  let bs = -1, at = 0; for (let i = 0; i + win <= w; i++) { let s = 0; for (let x = i; x < i + win; x++) s += col[x] * (1 - 0.5 * Math.abs((x - i) / win - 0.5) * 2); if (s > bs) { bs = s; at = i; } }
  let m = 0, s = 0; for (let x = at; x < at + win; x++) { m += col[x]; s += col[x] * (x + 0.5); } return s / m / w;
}
// 컷마다 가로 위치(panX)를 정해요. 꽂히는 컷은 꽂히는 순간을, 나머지는 전체를 봐요. 내가 잡아 둔 위치는 그대로
export function beastFrame(plan, file, ffmpeg, aspect = 16 / 9) {
  const w = 96, h = 54, ratio = Math.min(1, (W / H) / aspect); let n0 = 0; if (ratio > 0.95) return { ...plan, framed: 0 };
  const cuts = (plan.cuts || []).map(c => { if (c.panX != null) return c; const hit = c.hit != null, a = hit ? Math.max(0, c.hit - 0.3) : +c.a, d = hit ? 0.55 : Math.min(2.5, c.b - c.a);
    const r = spawnSync(ffmpeg, ['-v', 'error', '-ss', String(a), '-t', String(d), '-i', file, '-vf', `fps=${hit ? 15 : 8},scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }); if (r.status || !r.stdout?.length) return c;
    const x = bodyX(r.stdout, w, h, ratio); if (x == null) return c; n0++; return { ...c, panX: Math.round(Math.min(1, Math.max(0, (x - ratio / 2) / (1 - ratio))) * 1000) / 1000 }; });
  return { ...plan, cuts, framed: n0 };
}
// 자막이 다음 던지기 장면까지 넘어가지 않게: 원본이 3초 넘게 건너뛰는 자리에서 끊어요
export const beastClip = (caps, plan) => { const T = beastTimes(plan), J = T.filter((x, i) => i && Math.abs(x.c.a - T[i - 1].c.b) > 3).map(x => x.a); return caps.map(q => { const j = J.find(t => t > q[0] + 0.3 && t < q[1]); return j ? [q[0], r2(j), ...q.slice(2)] : q; }); };
// 제목 검사: 물음표·기술 이름은 힘이 빠져요
export const beastTitle = f => { const t = [f?.l1, f?.l2].map(x => String(x || '').replace(/\[\[|\]\]/g, '').trim()); return t.some(x => /[?？]|까$|들기$|하기$|넘기기$|방법|기술/.test(x)) ? '위 제목은 묻거나 기술 이름을 쓰지 말고, 센 동사로 잘라 말해요 (예: "130kg을" / "[[뽑는다]]").' : t.some(x => x.length > 10) ? '위 제목은 한 줄 8자 이내로 더 짧게.' : ''; };
// 화면 움직임 (경기 화면 칸만). 끝나면 정확히 제자리라 동그라미 위치가 안 밀려요
export function beastMotion(vIn, out, L, S) {
  if (!S.hits.length) return [`${vIn}null[${out}]`];
  const vx = L.vx || 0, vw = L.vw || W, vh = Math.min(L.vh, H - L.vy), T = '((on-1)/30)', M = S.main, Z9 = S.hits.at(-1), amp = h => h === M ? 1.35 : h === Z9 ? 1.15 : 0.85, D = 0.8, B = beastBeat(S), TT = beastPunch(S);
  const sum = f => S.hits.map(h => `between(${T},${h.t},${r2(h.t + D)})*${amp(h)}*${f(`(${T}-${h.t})`)}`).join('+'), ease = (a, b, z) => `between(${T},${a},${r2(b - 0.01)})*${z}*pow(max(0,${T}-${a})/${r2(Math.max(0.1, b - a))},1.6)`;
  const Z = `(1+${sum(u => `0.42*exp(-6*${u})*(1-${u}/${D})`)}${S.lock ? '+' + ease(S.lock.a, S.lock.b, 0.1) : ''}${S.lift ? '+' + ease(S.lift.a, M.t, 0.16) : ''}${S.tail ? `+gte(${T},${S.tail})*0.05*(${T}-${S.tail})/${r2(Math.max(0.5, S.end - S.tail))}` : ''}${TT.map(p => `+between(${T},${p.a},${r2(p.b - 0.01)})*${p.z}`).join('')}${B ? `+between(${T},${B.t0},${B.stop})*0.045*(${B.at.map(k => `exp(-9*mod(${T}-${B.t0}+${r2(B.bar * 4 - k)},${B.bar}))`).join('+')})` : ''})`;   // 북소리마다 화면도 쿵
  const X = `(${sum(u => `52*exp(-6*${u})*(1-${u}/${D})*sin(71*${u})`)})`, Y = `(${sum(u => `74*exp(-6*${u})*(1-${u}/${D})*cos(58*${u})`)})`;
  const lim = (v, m) => `max(-${m}*(${Z}-1)/${Z},min(${m}*(${Z}-1)/${Z},${v}))`, x = lim(X, 'W/2'), y = lim(Y, 'H/2');   // 당긴 만큼 안에서만 흔들려서 빈 자리가 안 보여요
  const on = (a, b, list = S.hits) => list.map(h => `between(t,${r2(h.t + a)},${r2(h.t + b)})`).join('+'), f = [];
  f.push(`perspective=x0='W/2-W/2/${Z}+${x}':y0='H/2-H/2/${Z}+${y}':x1='W/2+W/2/${Z}+${x}':y1='H/2-H/2/${Z}+${y}':x2='W/2-W/2/${Z}+${x}':y2='H/2+H/2/${Z}+${y}':x3='W/2+W/2/${Z}+${x}':y3='H/2+H/2/${Z}+${y}':sense=source:eval=frame`);
  if (S.lock) { const e = `enable='between(t,${S.lock.a},${r2(S.lock.b - 0.02)})'`; f.push(`hue=s=0.06:${e}`, `eq=contrast=1.12:brightness=0.03:gamma=1.32:${e}`); }
  f.push('vignette=PI/4.6');
  // 충격 프레임: 흑백이 뒤집힌 한 순간 → 진한 흑백 → 색이 돌아와요. 한 번씩만 (깜빡이지 않게)
  f.push(`hue=s=0:enable='${on(-0.01, 0.15)}'`, `eq=contrast=1.7:brightness=0.03:enable='${on(-0.01, 0.15)}'`, `negate=enable='${on(-0.01, 0.05)}'`, `rgbashift=rh=22:bh=-22:enable='${on(0.16, 0.28)}'`);
  f.push(`colorchannelmixer=rr=1.25:rg=0.3:gg=0.12:bb=0.1:enable='${on(0.06, 0.16, [M])}'`);   // 가장 큰 충격 한 번만 핏빛
  // 히트스톱: 닿는 프레임에서 화면이 얼어붙어요 (전체 길이는 그대로)
  const fz = S.hits.map((h, i) => { const k = n(h.t * 30), z = h === M ? 8 : 4; return `[bz${i}][bf${i}]freezeframes=first=${k}:last=${k + z}:replace=${k}[bz${i + 1}]`; }), N = S.hits.length;
  return [`${vIn}fps=30,split=${N + 1}[bz0]${S.hits.map((_, i) => `[bf${i}]`).join('')}`, ...fz, `[bz${N}]split[bm0][bm1]`, `[bm1]crop=${vw}:${vh}:${vx}:${L.vy},${f.join(',')}[bm2]`, `[bm0][bm2]overlay=${vx}:${L.vy}[${out}]`];
}
// 연타 구간은 번째마다 더 당겨요
export const beastPunch = S => S.hits.filter(h => h.echo).map(h => ({ a: r2(h.t - 0.3), b: r2(h.t + 0.22), z: h.echo * 0.16 }));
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

// 자막 자리: 컷 시각표를 글로. AI 가 어디서 조용하고 어디서 외칠지 이걸 보고 정해요
export function beastSeats(S) {
  const f = (a, b) => `${r2(a)}~${r2(b)}초`, v = [];
  if (S.lock) v.push(`숨죽임 ${f(S.lock.a, S.lock.b)}: 하나만, 조용히`);
  if (S.lift) v.push(`들어 올림 ${f(S.lift.a, S.lift.b)}: 비우거나 "든다..?" 하나`);
  if (S.gap) v.push(`정적과 꽂힘 ${f(S.gap.a, S.main.t + 0.3)}: 자막 금지`);
  if (S.still) v.push(`여운 ${f(S.main.t + 0.4, S.still.b)}: "헐..?" 같은 한마디 하나`);
  for (const h of S.hits) if (S.main && !h.echo && h.t > S.main.t + 0.5) v.push(`${h.slow ? '느린 다시 보기' : '또 꽂힘'} ${h.t}초: 여기서 시작하는 한 방 하나`);
  if (S.tail) v.push(`마지막 장면 ${f(S.tail, S.end)}: 말을 잃은 한 줄`);
  return v.map(x => '- ' + x).join('\n');
}
// 자막 검사: 설명이 섞이면 BEAST 가 아니에요. 문제가 있으면 까닭, 없으면 ''
export function beastCheck(caps, d, S) {
  if (!Array.isArray(caps) || !caps.length) return '자막이 없어요.';
  if (caps.length > 9) return `자막이 ${caps.length}줄이에요. 9줄 이하로 줄여요.`;
  let end = 0;
  for (const [i, q] of caps.entries()) { const t = String(q[2] || '').replace(/\[\[|\]\]/g, ''), n = t.replace(/\\n|\n/g, '').trim();
    if (!(q[0] >= 0 && q[1] > q[0] && q[1] <= d + 0.05)) return `자막 ${i + 1}번 시각이 0~${d}초 밖이에요.`;
    if (q[0] < end - 0.01) return `자막 ${i + 1}번이 앞 자막과 겹쳐요.`; end = q[1];
    if (!n) return `자막 ${i + 1}번이 비었어요.`; if (n.length > 11) return `자막 ${i + 1}번이 너무 길어요 (${n.length}자). 11자 이내의 한마디로.`;
    if (/[①-⑩■]/.test(t)) return `자막 ${i + 1}번이 기술 설명이에요. 번호·설명 없이 저절로 나오는 말로.`;
    if (S.gap && q[0] < S.main.t + 0.3 && q[1] > S.gap.a) return `자막 ${i + 1}번이 꽂히는 순간(${S.gap.a}~${r2(S.main.t + 0.3)}초)을 가려요. 그 자리는 비워요.`; }
  return '';
}

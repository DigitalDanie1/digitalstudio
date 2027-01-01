// 💀 BEAST MODE 소리: 동작 시각에 딱 맞춰 만드는 전용 배경음 (북·저음·차오르는 소리·정적·쾅). 파일 없이 계산으로 만들어서 저작권 걱정이 없어요
import fs from 'node:fs';
const SR = 48000, TAU = Math.PI * 2;
const noise = seed => { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; }; };
const lp = f => { let y = 0; const k = 1 - Math.exp(-TAU * f / SR); return (x, g) => (y += (g == null ? k : 1 - Math.exp(-TAU * g / SR)) * (x - y)); };

// 충격들이 반 박자마다 떨어지는 가장 가까운 빠르기 (느릴수록 무거워서 66~92)
export function beastBpm(ts) { let best = 74, err = Infinity; for (let b = 66; b <= 92; b += 0.25) { const h = 30 / b, e = ts.reduce((s, t) => s + Math.abs(t - Math.round(t / h) * h), 0) + Math.abs(b - 74) * 0.0008; if (e < err - 1e-9) { err = e; best = b; } } return best; }
// 여운이 끝나면 터지는 음악의 박: 첫 박·한 마디 길이·북 자리·끝. 화면도 이 박에 맞춰 쿵쿵거려요
export const KICKS = [0, 6, 10];
export function beastBeat(S) { if (!S.main) return null; const t0 = S.still ? S.still.b : S.main.t, q = 60 / beastBpm(S.hits.filter(h => h.t > t0 + 0.3).map(h => h.t - t0)), stop = S.tail ? Math.min(S.end, S.tail + q * 2) : S.end - 0.25, r = x => Math.round(x * 1000) / 1000;
  return stop - t0 > q ? { t0: r(t0), stop: r(stop), bar: r(q * 4), at: KICKS.map(k => r(k * q / 4)) } : null; }
// S = beastScore(plan) 의 시각표. music=false 면(내 BGM 이 있으면) 북·저음은 빼고 충격 소리만
export function beastTrack(S, end, music = true) {
  const N = Math.ceil(end * SR), dry = new Float32Array(N), wet = new Float32Array(N), nz = noise(11);
  const put = (t, d, f, w = 0.3) => { const a = Math.round(t * SR), n = Math.round(d * SR); for (let i = 0; i < n; i++) { const k = a + i; if (k < 0 || k >= N) continue; const y = f(i / SR); dry[k] += y; wet[k] += y * w; } };
  const taiko = (t, v) => { const l = lp(1500); put(t, 0.7, u => v * (Math.tanh(1.8 * Math.sin(TAU * (52 * u + 3.2 * (1 - Math.exp(-22 * u))))) * Math.exp(-6.5 * u) + l(nz()) * 0.8 * Math.exp(-38 * u)), 0.35); };
  const heart = (t, v) => { for (const [d, g] of [[0, 1], [0.24, 0.7]]) put(t + d, 0.3, u => v * g * Math.sin(TAU * (46 * u + 0.6 * (1 - Math.exp(-30 * u)))) * Math.exp(-15 * u) * Math.min(1, u * 300), 0.2); };
  const slam = (t, v) => { const l = lp(700), l2 = lp(5200); put(t, 2.6, u => { const x = nz(); return v * (
      1.0 * Math.tanh(2.6 * Math.sin(TAU * (31 * u + 5.5 * (1 - Math.exp(-9 * u)))) * Math.exp(-1.9 * u))   // 배 속까지 울리는 저음
    + 1.5 * l(x) * Math.exp(-7 * u) + 0.95 * l2(x) * Math.exp(-46 * u)   // 몸이 매트에 닿는 소리 + 갈라지는 소리
    + 0.16 * (Math.sin(TAU * 97 * u) + Math.sin(TAU * 143 * u) * 0.7 + Math.sin(TAU * 211 * u) * 0.5) * Math.exp(-3.4 * u)); }, 0.55); };
  const braam = (t, d, v) => { const l = lp(300), l2 = lp(300), saw = f => u => 2 * ((f * u) % 1) - 1, o = [36.7, 36.95, 55.05, 73.4, 73.95].map(saw);
    put(t, d, u => { const e = Math.min(1, u / 0.05) * Math.pow(Math.max(0, 1 - u / d), 1.3), f = 130 + 1100 * Math.exp(-2.2 * u); return v * Math.tanh(1.5 * l2(l(o.reduce((s, x) => s + x(u), 0) / 3, f), f)) * e; }, 0.6); };
  const drone = (a, b, v) => { const d = b - a; if (d > 0) put(a, d, u => v * (Math.sin(TAU * 36.7 * u) + 0.6 * Math.sin(TAU * 55.05 * u + Math.sin(u * 2)) + 0.25 * Math.sin(TAU * 73.9 * u)) * Math.min(1, u / 0.4, (d - u) / 0.05) * (0.75 + 0.25 * Math.sin(u * 5)), 0.25); };
  const riser = (a, b, v) => { const d = b - a, l = lp(300), h = lp(200); let ph = 0; if (d > 0.3) put(a, d, u => { const q = u / d, x = nz(), f = 300 + 7000 * q * q; ph += (55 * Math.pow(2, 2 * q)) / SR; const nn = l(x, f) - h(x, f * 0.35), s = 2 * (ph % 1) - 1, s2 = 2 * ((ph * 1.503) % 1) - 1;
      return v * (nn * 0.9 + 0.22 * (s + s2) * q) * Math.pow(q, 2.2) * Math.min(1, (d - u) / 0.012); }, 0.12); };   // 차오르다가 뚝 끊겨요

  const M = S.main;
  for (const h of S.hits) slam(h.t, h === M ? 1.7 : h === S.hits.at(-1) ? 1.3 : 0.95);
  if (music) for (const h of S.hits) if (h !== M && h.t > 0.2) { const d = Math.min(0.32, h.t - 0.08); riser(h.t - 0.08 - d, h.t - 0.08, 0.5); }   // 슈욱 → 뚝 → 쾅
  if (music && M) {
    // 자작곡: 아주 느리고 찌그러진 저음 + 쇳소리 (여운이 끝나는 순간이 첫 박). 뒤에 나오는 충격들이 박자에 떨어지게 빠르기를 골라요
    const t0 = S.still ? S.still.b : M.t, bpm = beastBpm(S.hits.filter(h => h.t > t0 + 0.3).map(h => h.t - t0)), q = 60 / bpm, step = q / 4;
    const NOTE = [0, null, null, 0, null, null, 0, null, 1, null, null, 1, null, -2, null, null], KICK = KICKS, CLAP = [8];
    // 저음 한 마디를 구간에 깔기. open(초) = 0 먹먹함 ~ 1 활짝
    const bass = (a, b, v, open) => { let ph = 0, ph2 = 0, f = 36.7, env = 0, y1 = 0, y2 = 0; put(a, b - a, u => { const t = a + u - t0, k = Math.floor(t / step + 1e-6), i = ((k % 16) + 16) % 16, inS = t - k * step; let j = i; while (NOTE[j] == null) j--; const age = inS + (i - j) * step, len = (j === 0 || j === 8 ? 2.6 : 1.7) * step;
        f += (36.7 * Math.pow(2, NOTE[j] / 12) - f) * 0.002; env += ((age < len ? 1 : 0) - env) * 0.004; ph += f / SR; ph2 += f * 2.006 / SR; const o = open(a + u), g = Math.exp(-7 * age);
        const x = Math.tanh((2 + 7 * o) * (Math.sin(TAU * ph + (0.6 + 2.6 * o * g) * Math.sin(TAU * ph2)) + 0.5 * o * (2 * (ph2 % 1) - 1))), c = 1 - Math.exp(-TAU * (90 + 2400 * o * (0.25 + 0.75 * g)) / SR); y1 += c * (x - y1); y2 += c * (y1 - y2);
        const kt = Math.min(...KICK.map(z => { const d = t - (Math.floor(t / (16 * step)) * 16 + z) * step; return d >= 0 ? d : 9; }));
        return v * env * (0.75 * y2 + 0.55 * Math.sin(TAU * ph)) * Math.min(1, 0.25 + kt * 6, (b - a - u) / 0.02); }, 0.06); };
    const kick = (t, v) => put(t, 0.42, u => v * Math.tanh(3.2 * Math.sin(TAU * (43 * u + 4.2 * (1 - Math.exp(-26 * u)))) * Math.exp(-6 * u)), 0.05);
    const clap = (t, v) => { const l = lp(3800), h = lp(700); put(t, 0.45, u => { const x = nz(); return v * (l(x) - h(x)) * (Math.exp(-15 * u) + 0.8 * (u < 0.03 ? Math.exp(-160 * (u % 0.011)) : 0)); }, 0.9); };
    const clang = (t, v) => put(t, 0.9, u => v * Math.tanh(1.6 * (Math.sin(TAU * 311 * u + 3.4 * Math.exp(-9 * u) * Math.sin(TAU * 467 * u)) + 0.6 * Math.sin(TAU * 829 * u))) * Math.exp(-6.5 * u), 0.6);
    const hat = (t, v) => { const l = lp(6500); put(t, 0.06, u => { const x = nz(); return v * (x - l(x)) * Math.exp(-70 * u); }, 0.1); };
    const near = t => S.hits.some(h => Math.abs(h.t - t) < 0.13), beat = (a, b, full) => { for (let k = Math.ceil((a - t0) / step - 1e-6); t0 + k * step < b - 0.05; k++) { const t = t0 + k * step, i = ((k % 16) + 16) % 16; if (near(t)) continue;
      if (KICK.includes(i)) kick(t, full * (i ? 0.75 : 0.95)); if (full > 0.6) { if (CLAP.includes(i)) clap(t, 0.7); if (i === 4 || i === 14) clang(t, i === 4 ? 0.2 : 0.13); if (i % 2 === 0) hat(t, i % 4 ? 0.16 : 0.09); } } };
    const L0 = S.lock || S.lift;
    if (L0 && L0.a > 0.3) braam(0, Math.min(1.2, L0.a), 0.5);
    if (S.lock) { drone(S.lock.a, S.lock.b, 0.12); bass(S.lock.a, S.lock.b, 0.4, () => 0.02); for (let t = S.lock.a + 0.15; t < S.lock.b - 0.3; t += q) heart(t, 0.5); }   // 숨죽임: 벽 너머에서 들리는 듯한 저음
    if (S.lift) { const d = S.lift.b - S.lift.a; bass(S.lift.a, S.lift.b, 0.62, t => 0.02 + 0.55 * Math.pow((t - S.lift.a) / d, 2)); riser(S.lift.a, S.lift.b, 0.62);   // 들어 올릴수록 소리가 열리고 북이 빨라져요
      for (let z = 0, k = 0; z < 0.97 && k < 24; k++) { taiko(S.lift.a + z * d, 0.3 + 0.45 * z); z += Math.max(0.045, 0.2 * (1 - z)); } }
    const stop = S.tail ? Math.min(end, S.tail + q * 2) : end - 0.25;   // 끝: 두 박만 더 가고 뚝 → 길게 남는 저음
    if (stop - t0 > q) { bass(t0, stop, 0.8, () => 0.85); beat(t0, stop, 0.95); braam(t0, 1.6, 0.45); }
    if (S.tail) braam(S.tail, Math.max(1.2, end - S.tail), 0.8);
  }
  for (const h of S.hits) if (h !== M) { const a = Math.round((h.t - 0.08) * SR), z = Math.round(h.t * SR) - 1; for (let i = Math.max(0, a); i < z && i < N; i++) { const g = Math.max(0.04, 1 - (i - a) / 700); dry[i] *= g; wet[i] *= g; } }   // 모든 쾅 직전에 숨이 끊겨요
  if (S.gap) { const a = Math.round(S.gap.a * SR), z = Math.round(S.gap.b * SR) - 1; for (let i = a; i < z && i < N; i++) dry[i] *= Math.max(0, 1 - (i - a) / 1400); }   // 북소리 꼬리도 정적 앞에서 뚝
  // 넓은 경기장 울림: 길이가 다른 메아리 여섯 겹 + 좌우 다르게
  const out = [0, 1].map(ch => { const o = new Float32Array(N), taps = ch ? [1687, 1601, 2053, 2251, 1423, 1777] : [1557, 1617, 1491, 1422, 1277, 1356].map(x => x + 420); for (const L of taps) { const b = new Float32Array(L); let k = 0, y = 0; for (let i = 0; i < N; i++) { y = b[k] * 0.45 + y * 0.55; b[k] = wet[i] + y * 0.84; o[i] += b[k] * 0.09; k = (k + 1) % L; } }
    if (S.gap) { const a = Math.round(S.gap.a * SR), z = Math.round(S.gap.b * SR); for (let i = a; i < z && i < N; i++) o[i] *= Math.max(0, 1 - (i - a) / 1400); }   // 꽂히기 직전은 울림까지 없는 진짜 정적
    for (let i = 0; i < N; i++) o[i] = Math.tanh(0.9 * (dry[i] + o[i])); return o; });
  return out;
}
export function writeTrack(file, [l, r]) {
  const n = l.length, b = Buffer.alloc(44 + n * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(l[i] * 32000), 44 + i * 4); b.writeInt16LE(Math.round(r[i] * 32000), 46 + i * 4); }
  fs.writeFileSync(file, b);
}

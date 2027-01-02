// ❓ 왜? 해설 + 경기 스타일 공통 규칙 + 인트로 뒤 로고: 빈말 첫 줄 · 한 줄 자막 · 동그라미 짧게 · 위 제목 없음 · 진짜로 그려지는지
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const { whySpot, spotPut, spotCheck, whyCheck, whyScore, whyMotion, whyRings, whyTrack, whyAsk, vague, easyOk, WHY_Y, WHY_HOLD } = await import('../runner/why.mjs'), { AI_STYLES, buildAss, styleOf, holdsOf, cutBoxOf, introLogoOn } = await import('../runner/ai.mjs');
assert.ok(vague('여기 진짜 괴력을 가진 사나이가 있는데요')); assert.ok(vague('여기 [[대단한]] 선수가 있어요')); for (const t of ['공 하나만 잘 차도 연봉 100억', '체육관에 곰을 데려온 선수가 있습니다', '여기 130kg를 던지는 선수가 있어요', '여기서 허리를 잡으면 끝']) assert.ok(!vague(t), t);
const E = (look, x = {}) => ({ s: { channel: 'yt-wrestling', look, band: true, ...x }, p: () => '/없는/파일' }), st = styleOf(E('yt-why'));
for (const l of ['yt-mat', 'yt-replay', 'yt-queen', 'yt-asia']) assert.ok(easyOk(styleOf(E(l))), l); for (const l of ['yt-talk', 'yt-beast', 'yt-neon', 'yt-why', 'yt-tech-focus', 'yt-xray']) assert.ok(!easyOk(styleOf(E(l))), l);
for (const v of ['highlight', 'analysis', 'info', 'profile']) { const q = styleOf(E('yt-why', { vtype: v })); assert.equal(q.cut, AI_STYLES['yt-why'].cut, '영상 종류가 스타일 규칙을 덮지 않음 ' + v); assert.equal(q.caps, AI_STYLES['yt-why'].caps); }
assert.equal(styleOf(E('yt-why', { vtype: 'top5' })).skin, 'toplist'); assert.deepEqual([cutBoxOf(E('yt-why')).vy, cutBoxOf(E('yt-why')).vh], [0, 1920], '제목 띠를 켜 둬도 꽉 찬 화면');
const plan = { duration: 10, cuts: [{ a: 20, b: 22, out: [0, 2] }, { a: 5, b: 8, out: [2, 5] }, { a: 8, b: 10, out: [5, 7] }, { a: 30, b: 33, out: [7, 10] }] };
const caps = () => [[0, 1.5, '[[3초]] 만에 끝났는데요'], [1.5, 3, '왜 못 [[막았을까요?]]'], [3, 4.5, '[[허리]]를 잡혔거든요'], [4.5, 6, '발이 뜨면\\n힘이 안 들어가죠'], [6, 8, '[[2배]] 무거워도 같습니다'], [8, 9.8, '그래서 허리부터 지킵니다']], j = () => ({ captions: caps(), facts: ['화면'] });
const S = whyScore(plan, caps()); assert.deepEqual(S.cuts, [2, 7], '이어지는 장면은 휙 넘기지 않음'); assert.equal(S.punch, 8);
{ const x = j(); assert.equal(whyCheck(x, 10), ''); assert.equal(x.captions.at(-1)[1], 10); assert.ok(!/\n|\\n/.test(x.captions[3][2]), '한 줄로'); }
const bad = f => { const x = j(); f(x); return whyCheck(x, 10); };
assert.match(bad(x => { x.captions[0][2] = '여기 대단한 선수가 있는데요'; }), /빈말/); assert.match(bad(x => { x.captions[1][2] = '정말 놀랍습니다'; }), /질문/); assert.match(bad(x => { x.captions[2][2] = '이 한 줄은 화면에 다 들어가지 못할 만큼 깁니다'; }), /16자/); assert.match(bad(x => { x.captions[1][1] = 4; }), /겹쳐/); assert.match(bad(x => { x.facts = []; }), /facts/);
const fx = whyRings([[3, 5, { type: 'ring', x: 0.4, y: 0.5, r: 0.1, t: '허리' }], [6, 7, { type: 'label', k: 'x' }]]); assert.deepEqual([fx.length, fx[0][1], fx[0][2].hold], [1, 3.5, WHY_HOLD]); assert.deepEqual(holdsOf(fx, 10).map(h => h.h), [1]);
const ass = buildAss({ frame: { l1: '위제목', l2: '둘째줄' }, captions: caps(), credits: [[0, 10, '채널']], fx }, plan, st, { w: 1920, h: 1080, cb: 0 });
assert.ok(!/Dialogue.*(위제목|둘째줄|BandT|,Mark,)/.test(ass), '위 제목 없음'); assert.ok(ass.includes(`\\pos(540,${WHY_Y})`)); assert.match(ass, /Credit,.*pos\(\d+,1890\).*영상: 채널/); assert.match(ass, /Style: CapWhy/); assert.equal((ass.match(/!!!/g) || []).length, 1);
assert.ok(buildAss({ frame: { l1: '위제목', l2: '둘째줄' }, captions: [], fx: [] }, plan, st, { w: 1920, h: 1080, cb: 0 }).includes('위제목'), '자막 전 미리보기');
assert.ok(whyAsk({ head: '', frame: {}, check: '', caps: st.caps, plan, fx, d: 10, memo: '내 메모' }).includes('내 메모'));
// 동그라미 자리 다시 보기: 보이는 칸 안 비율 → 원본 비율, 안 보이면 빼기
{ const q = whySpot({ cuts: [{ a: 20, b: 24, speed: 0.5, panX: 1, out: [0, 8] }] }, 2), l = fx.map(x => ({ x, win: q.win })), ok = { ok: true, x: 0.5, y: 0.3, r: 0.15 }; assert.equal(q.src, 21); assert.ok(Math.abs(q.win[0] + q.win[1] - 1) < 1e-9);
  const f = spotPut(fx, l, [ok]); assert.ok(Math.abs(f[0][2].x - (q.win[0] + q.win[1] / 2)) < 0.002); assert.equal(f[0][2].hold, WHY_HOLD); assert.deepEqual(spotPut(fx, l, [{ ok: false }]), []); assert.equal(spotCheck({ spots: [ok] }, 1), ''); assert.ok(spotCheck({ spots: [] }, 1)); assert.ok(spotCheck({ spots: [{ ...ok, x: 3 }] }, 1)); }
// 로고: 새 영상은 빼고, 전에 만든 영상은 그대로, 내가 고르면 그대로
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'why-')), old = { s: {}, p: () => T }; assert.equal(introLogoOn(E('')), false); assert.equal(introLogoOn(old), true); old.s.introLogo = false; assert.equal(introLogoOn(old), false);
const [l] = whyTrack(S, 10, [3]), rms = (a, b) => { let s = 0; for (let i = Math.round(a * 48000); i < b * 48000; i++) s += l[i] ** 2; return Math.sqrt(s / ((b - a) * 48000)); }; assert.ok(l.every(x => Math.abs(x) <= 1)); assert.ok(rms(8, 8.3) > 2 * rms(7.5, 7.8), '한 방에서 쿵');
try { const o = spawnSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=4', '-filter_complex', whyMotion('[0:v]', 'v', { end: 4, cuts: [2], punch: 3 }).join(';') + ';[v]scale=54:96,format=gray[o]', '-map', '[o]', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }), z = 54 * 96, n = o.stdout.length / z; assert.equal(o.status, 0, String(o.stderr));
  const F = k => o.stdout.subarray(k * z, k * z + z), mean = k => F(k).reduce((a, b) => a + b, 0) / z, edge = k => { const f = F(k); let s = 0; for (let i = 1; i < z; i++) if (i % 54) s += Math.abs(f[i] - f[i - 1]); return s / z; };
  assert.equal(n, 120, '길이 그대로'); assert.ok(edge(60) < 0.6 * edge(45), '넘길 때 번짐'); assert.ok(mean(100) < 0.6 * mean(80), '한 방에서 어두워짐'); } finally { fs.rmSync(T, { recursive: true, force: true }); }
console.log('왜? 해설 통과');

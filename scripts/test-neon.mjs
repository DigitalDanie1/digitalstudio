// 🌈 네온 라인업: 박자에 맞춘 컷 · 자막이 뜨는 순간 = 멈추는 순간 · 이름 근거 검사 · 글자 · 소리 · 실제로 멈추는지
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const { neonTighten, neonFrame, neonScore, neonCheck, neonMotion, neonTrack, neonGrade, neonAsk, NEON_BAR, NEON_LAY, NEON_COLS } = await import('../runner/neon.mjs'), { AI_STYLES, buildAss, styleOf, cutBoxOf } = await import('../runner/ai.mjs');
const raw = { cuts: [{ a: 50, b: 58, role: 'intro' }, { a: 10, b: 14, hit: 12, speed: 0.5 }, { a: 20, b: 23, hit: 20.2 }, { a: 10.5, b: 13, hit: 12.3 }, { a: 30, b: 33, role: 'outro' }] }, p = neonTighten(raw), S = neonScore(p);
assert.equal(p.cuts.length, 4, '같은 장면은 한 번만'); assert.ok(p.cuts.every(c => c.speed === 1)); assert.ok(p.cuts[0].b - p.cuts[0].a <= 3.4 + 1e-9);
for (const c of p.cuts.slice(1)) { assert.ok(Math.abs(c.b - c.a - NEON_BAR) < 0.011, '한 사람 = 한 마디'); assert.ok(c.hit - c.a >= 0.99, '움직임 1초 뒤에 멈춤'); } assert.equal(p.cuts[2].a, 20, '앞 장면으로 넘어가지 않음');
for (let i = 1; i < S.hits.length; i++) assert.ok(Math.abs(S.hits[i].t - S.hits[i - 1].t - NEON_BAR) < 0.03, '쾅이 일정한 박자');
{ const q = neonFrame({ cuts: [{ a: 0, b: 1 }, { a: 1, b: 3, hit: 2, at: [0.4, 0.6] }, { a: 1, b: 3, hit: 2, at: [0.4, 0.6], panX: 0.9 }] }, '없는 파일', 'ffmpeg'); assert.ok(q.cuts[1].zoom > 1 && q.cuts[1].panX > 0.2 && q.cuts[1].panX < 0.5 && q.cuts[1].panY === 0.08, 'AI 가 본 선수 자리로'); assert.equal(q.cuts[2].panX, 0.9, '내가 잡은 위치는 그대로'); assert.equal(q.cuts[0].panX, undefined); }
const caps = () => [[0, 3, '세계 최고의\\n[[괴물들의 무대]]'], ...S.hits.map((h, i) => [h.t + 0.1, h.b - 0.2, `65KG\\n[[선수 ${i}]]`])], who = S.hits.map((_, i) => ({ name: '선수 ' + i, seen: 'p1_1.jpg 점수판 글자' }));
const j = { captions: caps(), who }; assert.equal(neonCheck(j, S), ''); assert.deepEqual(j.captions.slice(1).map(q => [q[0], q[1]]), S.hits.map(h => [h.t, h.b]), '이름판은 멈추는 순간에 딱');
assert.match(neonCheck({ captions: caps(), who: who.map((w, i) => i ? w : { name: '아무개', seen: '' }) }, S), /어디서 확인/); assert.match(neonCheck({ captions: caps().slice(0, -1), who }, S), /이름판이 없어요/); assert.match(neonCheck({ captions: caps().map((q, i) => i === 1 ? [q[0], q[1], '한 줄'] : q), who }, S), /두 줄/);
// 내가 자막 시각을 옮기면 멈추는 때도 따라가요
const h0 = S.hits[0]; assert.equal(neonScore(p, [[h0.t + 0.4, h0.b, 'x']]).hits[0].t, Math.round((h0.t + 0.4) * 100) / 100);
const E = { s: { channel: 'yt-wrestling', look: 'yt-neon', band: true } }, st = styleOf(E), plan = { ...p, duration: S.end, cuts: p.cuts.map((c, i) => ({ ...c, out: i ? [S.hits[i - 1].a, S.hits[i - 1].b] : [0, S.open.b] })) };
assert.deepEqual([cutBoxOf(E).vy, cutBoxOf(E).vh], [240, 1440], '제목 띠를 켜 둬도 3:4 화면');
const ass = buildAss({ frame: { l1: '제목', l2: '둘째' }, captions: j.captions, credits: [[0, S.end, '채널']], fx: [] }, plan, st, { w: 1920, h: 1080, cb: 0 }), col = h => `&H00${h.slice(4)}${h.slice(2, 4)}${h.slice(0, 2)}&`;
S.hits.forEach((_, i) => assert.ok(ass.includes(col(NEON_COLS[i])), '사람마다 다른 색')); assert.ok(!/Dialogue.*(BandT|제목)/.test(ass), '여는 말이 있으면 제목을 겹쳐 쓰지 않음'); assert.match(ass, /Credit,.*pos\(\d+,1890\).*영상: 채널/); assert.match(ass, /Style: CapNeon/);
assert.ok(buildAss({ frame: { l1: '제목', l2: '둘째' }, captions: [], fx: [] }, plan, st, { w: 1920, h: 1080, cb: 0 }).includes('제목'), '자막 전에는 제목으로 미리 보여요');
assert.ok(neonAsk({ head: '', frame: {}, check: '', caps: AI_STYLES['yt-neon'].caps, S, frames: '', memo: '내 메모' }).includes('내 메모'));
assert.ok(+/gamma=([\d.]+)/.exec(neonGrade(170))[1] < 1 && +/gamma=([\d.]+)/.exec(neonGrade(50))[1] > 1, '밝으면 어둡게, 어두우면 밝게');
const [l, r] = neonTrack(S, S.end), rms = (a, b) => { let s = 0; for (let i = Math.round(a * 48000); i < b * 48000; i++) s += l[i] ** 2; return Math.sqrt(s / ((b - a) * 48000)); };
assert.equal(l.length, r.length); for (const h of S.hits) assert.ok(rms(h.t, h.t + 0.15) > 3 * rms(h.t - 0.04, h.t - 0.005), '쾅 직전은 조용'); assert.ok(l.every(x => Math.abs(x) <= 1));
// 진짜로 그려서: 멈춘 동안 화면이 거의 그대로, 그 전에는 움직여요
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-')), s2 = { end: 4, open: { a: 0, b: 1 }, hits: [{ k: 0, a: 1, b: 4, t: 2 }] }, L = { ...NEON_LAY, vw: 1080 }, FF = process.env.FFMPEG || 'ffmpeg';
try { const o = spawnSync(FF, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=4,scroll=h=0.02:v=0.01', '-filter_complex', neonMotion('[0:v]', 'v', L, s2).join(';') + ';[v]crop=1080:1440:0:240,scale=54:72,format=gray[o]', '-map', '[o]', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }); assert.equal(o.status, 0, String(o.stderr)); const z = 54 * 72, n = o.stdout.length / z, df = (a, b) => { let s = 0; for (let i = 0; i < z; i++) s += Math.abs(o.stdout[a * z + i] - o.stdout[b * z + i]); return s / z; };
  assert.equal(n, 120, '길이 그대로'); assert.ok(df(45, 50) > 3 * df(95, 100), `멈춤 ${df(45, 50)} ${df(95, 100)}`); assert.ok(df(60, 75) > df(80, 95), '멈추는 순간 번짐'); } finally { fs.rmSync(T, { recursive: true, force: true }); }
console.log('네온 라인업 통과');

// BEAST MODE 시험: 꽂히는 순간 시각표 · 화면이 끝나면 정확히 제자리 · 꽂히기 직전 정적과 쾅 · 자막 크기
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= path.join(os.homedir(), '.local/bin/ffmpeg');
const { beastScore, beastTighten, beastPunch, bodyX, beastFrame, beastClip, beastTitle, beastTimes, motionHit, fillHits, beastMotion, beastDuck, beastDecor, beastCap, BEAST_GRADE, beastGrade, beastSeats, beastCheck } = await import('../runner/beast.mjs'), { beastTrack, beastBpm, beastBeat, writeTrack } = await import('../runner/beast-sound.mjs'), { FFMPEG } = await import('../runner/util.mjs');
const c = (a, b, speed = 1, hit, tag = 'MONEY') => ({ a, b, speed, tag, ...(hit != null && { hit }) });
const plan = { cuts: [c(50, 51, 1, 50.7), c(10, 12, 1, null, 'SETUP'), c(20, 21, 0.5), c(21, 21.6, 1, 21.5), c(21.6, 21.8, 0.2), c(30, 31, 1, 30.6), c(40, 42, 1, null, 'REACT')] };
const S = beastScore(plan); assert.deepEqual(S.hits.map(h => h.t), [0.7, 5.5, 7.2]); assert.equal(S.main.t, 5.5, '슬로우로 든 뒤 꽂히는 것이 주인공');
assert.deepEqual(S.gap, { a: 5.26, b: 5.5 }); assert.deepEqual(S.lift, { a: 3, b: 5.26 }); assert.deepEqual(S.lock, { a: 1, b: 3 }); assert.equal(S.tail, 7.6); assert.ok(Math.abs(S.end - beastTimes(plan).at(-1).b) < 0.01);
assert.equal(beastScore({ cuts: [] }).main, null); assert.equal(beastScore({ cuts: [c(0, 3)] }).main, null); assert.equal(beastScore({ cuts: [c(0, 3, 1, 9)] }).main, null, '컷 밖의 hit 은 버려요');
assert.ok(beastScore({ cuts: [c(0, 1, 1, 0.5)] }).main, '컷 하나여도 돼요');
const m = Array.from({ length: 48 }, (_, i) => i < 30 ? 4 + i * 0.4 : 1); assert.ok(Math.abs(motionHit(m, 24) - 30 / 24) < 0.1); assert.equal(motionHit(Array(48).fill(3), 24), null, '움직임이 그대로면 못 찾은 것으로');
assert.equal(fillHits(plan, '없는파일', FFMPEG).found, 0); assert.equal(fillHits({ cuts: [c(0, 2)] }, '없는파일', FFMPEG).cuts[0].hit, undefined, '원본을 못 읽어도 멈추지 않아요');
// 소리: 정적은 조용하고, 꽂히는 순간이 가장 커요. 박자는 충격에 맞아요
const T = beastTrack(S, S.end), rms = (a, b) => { const q = T[0].subarray(Math.round(a * 48000), Math.round(b * 48000)); return Math.sqrt(q.reduce((s, x) => s + x * x, 0) / q.length); };
assert.ok(T.every(x => x.length === Math.ceil(S.end * 48000) && x.every(v => Number.isFinite(v) && Math.abs(v) <= 1)));
assert.ok(rms(5.3, 5.49) < 0.02, '꽂히기 직전 정적'); assert.ok(rms(5.5, 5.8) > 0.4, '쾅'); assert.ok(rms(5.5, 5.8) > rms(1.5, 2.8) * 2, '숨죽임보다 훨씬 커요'); assert.ok(rms(4.6, 5.2) > rms(3.1, 3.7), '들어 올릴수록 커져요');
const Q = beastTrack(S, S.end, false); assert.ok(Q[0].subarray(0, 0.6 * 48000).every(v => v === 0), '내 BGM 이 있으면 충격 소리만'); assert.equal(beastBpm([]), 74); { const b = beastBpm([1.5, 3]); assert.ok(b >= 66 && b <= 92 && Math.abs(1.5 / (30 / b) - Math.round(1.5 / (30 / b))) < 0.05); }
assert.match(beastDuck(S), /volume=0:enable='between\(t,5.26,5.49\)'/); assert.equal(beastDuck(beastScore({ cuts: [] })), '');
const ev = [], red = '&H001F2AFF&'; beastDecor((a, b, l, s, t) => ev.push([a, b, t]), { S, L: { vy: 0, vh: 1920 }, red, end: S.end, tw: 4.5 });
assert.ok(ev.length && ev.every(([a, b, t]) => b > a && !/NaN|undefined/.test(t) && (b <= S.lock.a || a >= S.still.b)), '숨죽임부터 여운까지는 도장도 없어요');
const fs_ = q => +/\\fs(\d+)/.exec(q.tag)[1]; assert.ok(fs_(beastCap('가', red, 0.7)) > fs_(beastCap('가', red, 9))); assert.match(beastCap('[[또]]', red, 1).text, /1F2AFF&\}또/); assert.equal(beastCap('[[헐]]', red, 1, 130).text, '헐'); assert.equal(fs_(beastCap('헐', red, 1, 130)), 130);
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'beast-')), one = beastScore({ cuts: [c(0, 2, 1, 0.5)] }), L = { vy: 330, vh: 1590 };
writeTrack(path.join(d, 't.wav'), T); assert.equal(spawnSync(FFMPEG, ['-v', 'error', '-xerror', '-i', path.join(d, 't.wav'), '-f', 'null', '-']).status, 0);
const sh = n => { const o = path.join(d, `${n}.png`), r = spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'color=gray:s=1080x1920:r=30:d=2,drawgrid=w=90:h=90:t=6:c=white', '-filter_complex', `${beastMotion('[0:v]', 'o', L, one).join(';')};[o]select='eq(n,${n})'[v]`, '-map', '[v]', '-frames:v', '1', o], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return o; };
const psnr = (x, y) => { const m = /average:(inf|[\d.]+)/.exec(spawnSync(FFMPEG, ['-hide_banner', '-i', x, '-i', y, '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)[1]; return m === 'inf' ? 99 : +m; };
const [f16, f45, f50] = [sh(16), sh(45), sh(50)]; assert.ok(psnr(f45, f50) > 45, '끝나면 제자리'); assert.ok(psnr(f16, f50) < 20, '꽂히는 순간엔 뒤집힘');
{ const full = beastScore(plan), r = spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=0.4', '-filter_complex', beastMotion('[0:v]', 'o', { vy: 0, vh: 1920 }, full).join(';'), '-map', '[o]', '-f', 'null', '-'], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }
assert.deepEqual(beastMotion('[0:v]', 'o', L, beastScore({ cuts: [] })), ['[0:v]null[o]']);
assert.equal(spawnSync(FFMPEG, ['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:d=0.1', '-vf', BEAST_GRADE, '-f', 'null', '-']).status, 0);
assert.equal(beastGrade(130), BEAST_GRADE, '밝은 원본은 그대로'); assert.equal(beastGrade(null), BEAST_GRADE); assert.match(beastGrade(80), /^eq=gamma=1\.\d+,hqdn3d/); assert.ok(!/NaN/.test(beastGrade(0)));
assert.equal(spawnSync(FFMPEG, ['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:d=0.1', '-vf', beastGrade(60), '-f', 'null', '-']).status, 0);
const OK = [[1.2, 2.8, '숨 참아'], [5.9, 6.3, '헐..?'], [7.2, 7.6, '[[미쳤다]]']]; assert.equal(beastCheck(OK, S.end, S), '');
for (const [bad, why] of [[[[1.2, 2.8, '① 중심 낮추기']], /설명/], [[[1.2, 2.8, '허리 감고 골반을 밑에 넣어서 들기']], /길어요/], [[[5, 5.6, '쾅']], /가려요/], [[[1, 2, '가'], [1.5, 2.5, '나']], /겹쳐요/], [[], /없어요/]]) assert.match(beastCheck(bad, S.end, S), why);
assert.match(beastSeats(S), /숨죽임 1~3초[\s\S]*자막 금지[\s\S]*마지막 장면/); assert.equal(beastSeats(beastScore({ cuts: [] })), '');
// 몰아치기: 첫 2초 세 번, 연타 두 번, 마지막 던지기는 아껴 두고, 짧아져요
{ const P = { cuts: [{ ...c(50, 51.5, 1, 51.2), role: 'intro' }, c(46, 49.2, 1, null, 'SETUP'), c(49.2, 50.4, 0.4), c(50.4, 51.5, 1, 51.2), c(51.5, 52.1, 0.4, null, 'REACT'), c(50.5, 51.5, 0.3, 51.2), c(70, 71.1, 1, 70.8), c(71.1, 72.2, 1, null, 'REACT'), c(80, 81.1, 1, 80.8), c(88, 90.4, 1, null, 'ESCALATE'), c(90.4, 91.6, 1, 91.2), { ...c(91.6, 92.6, 0.35, null, 'REACT'), role: 'outro' }] }, t = beastTighten(P), s = beastScore(t), tot = q => beastTimes(q).at(-1).b;
  assert.deepEqual(s.hits.slice(0, 3).map(h => h.t), [0.4, 1, 1.6]); assert.ok(!t.cuts.slice(0, 3).some(x => x.hit === 91.2), '마지막 던지기는 아껴요'); assert.equal(t.cuts[s.main.i].hit, 51.2); assert.ok(!t.cuts[s.main.i].volley && s.lock && s.lift); assert.equal(s.hits.filter(h => h.echo).length, 2);
  assert.ok(tot(t) < tot(P) * 0.85 && tot(t) >= 12, String(tot(t))); assert.ok(t.cuts.every(x => x.b > x.a && x.speed > 0 && x.speed <= 1)); assert.equal(t.cuts.at(-1).role, 'outro'); assert.deepEqual(beastTighten(t), t, '두 번 돌려도 그대로'); assert.deepEqual(beastTighten({ cuts: [c(0, 9), c(20, 29), c(30, 39)] }).cuts.length, 3);
  for (let i = 1; i < s.hits.length; i++) assert.ok(s.hits[i].t - s.hits[i - 1].t >= 0.34, '번쩍임은 1초에 세 번을 넘지 않아요'); assert.deepEqual(beastPunch(s).map(p => p.z), [0.16, 0.32]); const b = beastBeat(s); assert.ok(b.stop > b.t0 && b.bar > 2); assert.equal(beastBeat(beastScore({ cuts: [] })), null);
  const T2 = beastTrack(s, s.end), lv = (a, z) => { const q = T2[0].subarray(Math.round(a * 48000), Math.round(z * 48000)); return Math.sqrt(q.reduce((m, x) => m + x * x, 0) / q.length); }; assert.ok(lv(0.4, 0.6) > 0.35 && lv(0.35, 0.395) < lv(0.4, 0.6) / 3, '첫 0.4초에 쾅, 직전엔 뚝');
  const r = spawnSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=0.6', '-filter_complex', beastMotion('[0:v]', 'o', { vy: 0, vh: 1920 }, s).join(';'), '-map', '[o]', '-f', 'null', '-'], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }
// 화면 잡기: 카메라가 옆으로 밀려도 몸만 따라가요. 멈춘 화면은 모른다고 해요
{ const w = 96, h = 54, N = 7, b = Buffer.alloc(w * h * N), bg = (x, y) => 60 + ((x * 7919 + y * 104729) % 97); for (let f = 0; f < N; f++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = x + f * 2, in_ = x > 66 && x < 82 && y > 14 && y < 46; b[f * w * h + y * w + x] = in_ ? ((x * 31 + y * 17 + f * 53) % 2 ? 230 : 10) : bg(q, y); }
  const at = bodyX(b, w, h, 0.316); assert.ok(Math.abs(at - 74.5 / 96) < 0.06, '몸 위치 ' + at); assert.equal(bodyX(Buffer.alloc(w * h * 4, 90), w, h, 0.316), null);
  assert.equal(beastFrame({ cuts: [{ ...c(0, 1), panX: 0.2 }, c(0, 1)] }, '없는파일', FFMPEG).cuts[0].panX, 0.2, '내가 잡은 위치는 그대로'); assert.equal(beastFrame({ cuts: [c(0, 1)] }, '없는파일', FFMPEG).cuts[0].panX, undefined);
  assert.deepEqual(beastClip([[0.5, 1.8, '또'], [1.1, 1.9, '헐']], { cuts: [c(0, 1), c(50, 52)] }), [[0.5, 1, '또'], [1.1, 1.9, '헐']]); assert.match(beastTitle({ l1: '허리 감고 들기', l2: '130kg [[뜰까]]' }), /센 동사/); assert.equal(beastTitle({ l1: '130kg을', l2: '[[뽑는다]]' }), ''); }
fs.rmSync(d, { recursive: true, force: true }); console.log('BEAST MODE 시험 통과');

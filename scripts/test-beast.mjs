// BEAST MODE 시험: 꽂히는 순간 시각표 · 화면이 끝나면 정확히 제자리 · 꽂히기 직전 정적과 쾅 · 자막 크기
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= path.join(os.homedir(), '.local/bin/ffmpeg');
const { beastScore, beastTimes, motionHit, fillHits, beastMotion, beastDuck, beastDecor, beastCap, BEAST_GRADE } = await import('../runner/beast.mjs'), { beastTrack, beastBpm, writeTrack } = await import('../runner/beast-sound.mjs'), { FFMPEG } = await import('../runner/util.mjs');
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
fs.rmSync(d, { recursive: true, force: true }); console.log('BEAST MODE 시험 통과');

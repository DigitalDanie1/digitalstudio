// 롱폼 재가공 시험 (AI 없이): 대본 검사·시각·확인 고치기 + 가짜 원본으로 자르기 → 원본 소리 살리기 → 완성. 맥에서만 돌아요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= path.join(os.homedir(), '.local/bin/ffmpeg'); process.env.FIELDNOTE_NO_DOWNLOADS = '1';
const { remixErrors, toScenes, applyFixes, sheetTimes, talkText, tstr, recordScript } = await import('../runner/remix.mjs');
const { createLongform, normScenes } = await import('../runner/longform.mjs');
const { probe, FFMPEG } = await import('../runner/util.mjs');

assert.equal(tstr(65.24), '1:05.2'); assert.equal(tstr(59.97), '1:00.0'); assert.equal(tstr(3725), '1:02:05.0');
assert.ok(sheetTimes(7200).length <= 151 && sheetTimes(7200).at(-1) > 7100); assert.ok(sheetTimes(60).every(t => t < 60));
assert.ok(talkText(Array.from({ length: 3000 }, (_, i) => ({ start: i * 3, end: i * 3 + 2, text: '긴 말이 계속 이어지는 줄 ' + i }))).length <= 26000);

const say = i => ({ type: 'say', say: '이 장면에서 먼저 허리를 잡고 버티는 순간을 보세요 정말 중요합니다', at: 10 + i * 9, label: '' });
const good = () => ({ titles: ['a', 'b', 'c'], thumb: { l1: '왜', l2: '못 막나' }, scenes: [say(0), { type: 'chapter', title: '물러나면 따라간다', say: '먼저 이겁니다.' }, ...Array.from({ length: 25 }, (_, i) => say(i + 1)), { type: 'chapter', title: '안 통한 날', say: '안 통한 날도 있습니다.' }, { type: 'orig', say: '계속 눌러라', at: 300, end: 308 }, say(33)] });
const o = { minutes: 3, dur: 400, hasTalk: true };
assert.equal(remixErrors(good(), o), '');
const bad = (f, re, opt = o) => { const g = good(); f(g); assert.match(remixErrors(g, opt), re); };
bad(g => { g.scenes[3].at = 399.5; }, /밖/); bad(g => { g.scenes[28].end = 330; }, /orig/); bad(g => { for (let i = 3; i < 8; i++) g.scenes[i].at = 50; }, /3번 넘게/);
bad(g => { g.scenes = g.scenes.filter(s => s.type !== 'orig'); }, /원본 목소리/); bad(() => {}, /맞춰라/, { ...o, minutes: 10 }); bad(g => { g.scenes.reverse().unshift(g.scenes.find(s => s.type === 'chapter')); }, /첫 장면|chapter/);
const sc = toScenes(good().scenes); assert.equal(sc[28].orig, true); assert.equal(sc[28].clip.end, '5:08.0'); assert.equal(sc[1].card.title, '물러나면 따라간다');
assert.equal(applyFixes(sc, [{ n: 1, at: 77 }, { n: 29, at: 5 }, { n: 99, at: 5 }, { n: 3, at: 9999 }], 400), 1); assert.equal(sc[0].clip.start, '1:17.0');
const n = normScenes(sc); assert.equal(n[28].orig, true); assert.equal(n[28].clip.end, '5:08.0'); assert.ok(!('orig' in n[0]) && !('end' in n[0].clip));

// 가짜 원본: 70초, 10초마다 색이 바뀌고 440Hz 소리
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rx-test-')), src = path.join(root, '원본 시험.mp4'), LF = createLongform({ root: path.join(root, 'lf'), homeRoot: path.join(os.homedir(), 'Desktop/유투브') });
assert.equal(spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=70', '-f', 'lavfi', '-i', 'sine=f=440:d=70', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src]).status, 0);
const r = (m, p, b) => LF.route(m, p, b).then(x => x.json), wait = async id => { for (;;) { await new Promise(r => setTimeout(r, 300)); const d = await r('GET', `/lf/${id}`); if (d.run.status !== 'running') return d; } };
await assert.rejects(r('POST', '/lf/start', { src: '아무 글' }), /링크/);
let d = await r('POST', '/lf/start', { src, minutes: 3, ch: 'yt-christian' }); const id = encodeURIComponent(d.id);
assert.ok(d.src.url === src && d.topicAuto);
d = await r('POST', `/lf/${id}/save`, { title: '시험 재가공', thumb: { l1: '왜', l2: '못 막나' }, scenes: [
  { say: '이 장면부터 보세요.', show: 'clip', clip: { start: '0:05' } }, { say: '먼저 이겁니다.', show: 'card', card: { kind: 'chapter', title: '물러나면 따라간다' } }, { say: '계속 눌러라', show: 'clip', orig: true, clip: { start: '0:20.0', end: '0:23.0' } }] });
await r('POST', `/lf/${id}/run`, { step: 'remix' }); d = await wait(id); assert.equal(d.run.status, 'done', d.run.msg);   // 대본이 있으면 AI 없이 이어서 만들어요
const out = path.join(LF.dirOf(d.id), d.outFile), pr = await probe(out);
assert.ok(pr.hasAudio && pr.width === 1920 && Math.abs(pr.duration - LF_t(d).at(-1)) < 0.12, `길이 ${pr.duration} / ${LF_t(d).at(-1)}`);
const vol = (a, t) => +/mean_volume: (-?[\d.]+)/.exec(spawnSync(FFMPEG, ['-hide_banner', '-ss', String(a), '-t', String(t), '-i', out, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)[1];
const t = LF_t(d); function LF_t(x) { const c = s => s.orig ? 3 : Math.max(1.4, (s.dur || s.say.length / 6.5) + 0.2); return x.scenes.reduce((a, s) => [...a, a.at(-1) + c(s)], [0]); }
const vo = vol(t[2] + 0.5, 1.5), vs = vol(t[0] + 0.3, 1), vc = vol(t[1] + 0.3, 0.8);
assert.ok(vo > vs + 6 && vs > -60 && vc < -60, `소리 크기 원본 ${vo} · 해설 ${vs} · 장 제목 ${vc}`);
assert.ok(d.record.includes('[원본] 계속 눌러라') && d.upload.includes('시험 재가공') && d.thumbFile);
assert.match(recordScript('가', [{ say: '나' }], [{ a: 0, b: 2, d: 2 }], 3), /0:03\.0~0:05\.0 \(2\.0초\) 나/);
fs.rmSync(root, { recursive: true, force: true }); console.log('롱폼 재가공 시험 통과');

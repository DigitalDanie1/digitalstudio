// 롱폼 제작 실제 시험 (Claude 없이): 짧은 대본 → 맥 음성 → 설명 카드·합치기 → 썸네일 → 업로드 글. 맥(say·크롬·ffmpeg)에서만 돌아요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= path.join(os.homedir(), '.local/bin/ffmpeg');
const { createLongform, scriptErrors, normScenes, cardHtml, chapterList, LF_WRAPS } = await import('../runner/longform.mjs');
const { KO_INTRO_16, ASIA_INTRO_16 } = await import('../runner/ai.mjs');
const { probe, FFMPEG } = await import('../runner/util.mjs');
// 완성본 1.5초 화면이 어느 인트로와 같은지 (PSNR 이 높은 쪽)
const assets = fileURLToPath(new URL('../outputs/assets/', import.meta.url));
const psnr = (x, y) => { const m = /average:(inf|[\d.]+)/.exec(spawnSync(FFMPEG, ['-hide_banner', '-ss', '1.5', '-i', x, '-ss', '1.5', '-i', y, '-lavfi', '[0:v]scale=480:270,format=yuv420p[a];[1:v]scale=480:270,format=yuv420p[b];[a][b]psnr', '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr); assert.ok(m, 'PSNR 측정 실패'); return m[1] === 'inf' ? 999 : +m[1]; };
assert.equal(LF_WRAPS['yt-asia'].intro[0], ASIA_INTRO_16);
for (const c of ['yt-wrestling', 'yt-wrestling-kr']) assert.equal(LF_WRAPS[c].intro[0], KO_INTRO_16);
assert.match(scriptErrors({ scenes: [] }, 5), /장면/);
assert.equal(normScenes([{ say: '가', show: 'x' }])[0].show, 'card');
assert.ok(cardHtml({ kind: 'number', value: '2.3배', title: '악력', sub: '' }, {}).includes('2.3배'));
const cs = [{ show: 'clip' }, { show: 'card', card: { kind: 'chapter', title: '첫', sub: '버티기' } }, { show: 'card', part: 'summary', card: { kind: 'list' } }], ct = [{ a: 0 }, { a: 20 }, { a: 61 }];
assert.deepEqual(chapterList(cs, ct), [['0:00', '시작'], ['0:20', '첫 버티기'], ['1:01', '정리']]);
assert.deepEqual(chapterList(cs, ct, 3), [['0:00', '시작'], ['0:23', '첫 버티기'], ['1:04', '정리']]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-test-')), LF = createLongform({ root, homeRoot: path.join(os.homedir(), 'Desktop/유투브') });
const r = (m, p, b) => LF.route(m, p, b).then(x => x.json), wait = async id => { for (;;) { await new Promise(r => setTimeout(r, 500)); const d = await r('GET', `/lf/${id}`); if (d.run.status !== 'running') return d; } };
let d = await r('POST', '/lf/start', { topic: '시험 주제', minutes: 4, ch: 'yt-christian' });
const script = { title: '시험 제목', thumb: { l1: '레슬러는 왜', l2: '힘이 셀까?' }, scenes: [
  { part: 'hook', say: '레슬러는 왜 이렇게 힘이 셀까요?', show: 'clip', clip: { query: '레슬링 장면' } },
  { part: 'point', say: '자, 첫 번째는 버티는 힘입니다.', show: 'card', card: { kind: 'chapter', title: '첫 번째', sub: '버티는 힘' } },
  { part: 'summary', say: '결국 이렇게 정리됩니다.', show: 'card', card: { kind: 'list', title: '정리', items: ['버티기', '목', '연결'] } }] };
d = await r('POST', `/lf/${d.id}/save`, script);
for (const step of ['voice', 'render', 'thumb']) { await r('POST', `/lf/${d.id}/run`, { step }); d = await wait(d.id); assert.equal(d.run.status, 'done', `${step}: ${d.run.msg}`); }
const out = path.join(LF.dirOf(d.id), d.outFile), pr = await probe(out);
assert.equal(pr.width, 1920); assert.ok(pr.duration > 4, '목소리가 비었어요 (영어 음성이 골라졌을 수 있어요)');
assert.ok(d.thumbFile && d.upload.includes('시험 제목'));
assert.ok(!pr.hasAudio, '표에 없는 채널은 본편 그대로');
// 인트로·아웃트로 채널: 같은 대본이면 본편 + 인트로 3초 + 아웃트로 8초. 소리 없는 본편·있는 본편 둘 다, 다시 만들어도 한 번만 붙어요
for (const [ch, own, other] of [['yt-asia', ASIA_INTRO_16, KO_INTRO_16], ['yt-wrestling', KO_INTRO_16, ASIA_INTRO_16], ['yt-wrestling-kr', KO_INTRO_16, ASIA_INTRO_16]]) {
  let a = await r('POST', '/lf/start', { topic: `${ch} 시험`, minutes: 4, ch });
  assert.equal(a.ch, ch);
  a = await r('POST', `/lf/${a.id}/save`, script);
  for (const noVoice of [true, false]) {
    await r('POST', `/lf/${a.id}/run`, { step: 'render', noVoice }); a = await wait(a.id); assert.equal(a.run.status, 'done', a.run.msg);
    const f = path.join(LF.dirOf(a.id), a.outFile), x = await probe(f);
    assert.ok(Math.abs(x.duration - pr.duration - 11) < 0.3, `${ch} 길이 ${x.duration} (본편 ${pr.duration} + 11)`);
    assert.ok(x.hasAudio && x.width === 1920 && x.height === 1080);
    assert.ok(psnr(f, assets + own) > psnr(f, assets + other) + 5, `${ch} 인트로가 ${own} 이 아니에요`);
  }
}
// 챕터: 8초 뒤에 번호 카드·정리가 오는 긴 대본. 한국 채널은 표에 없는 채널보다 정확히 3초 뒤
const long = { ...script, scenes: [{ ...script.scenes[0], say: '레슬러는 왜 이렇게 힘이 셀까요? '.repeat(6).trim() }, ...script.scenes.slice(1)] };
const stamps = async ch => {
  let a = await r('POST', '/lf/start', { topic: `${ch} 챕터`, minutes: 4, ch });
  a = await r('POST', `/lf/${a.id}/save`, long);
  await r('POST', `/lf/${a.id}/run`, { step: 'render', noVoice: true }); a = await wait(a.id); assert.equal(a.run.status, 'done', a.run.msg);
  return [...a.upload.matchAll(/^(\d+):(\d\d) /gm)].map(m => +m[1] * 60 + +m[2]);
};
const plain = await stamps('yt-christian');
assert.equal(plain.length, 3, `챕터 3개가 나와야 해요: ${plain}`);
for (const ch of ['yt-wrestling', 'yt-wrestling-kr']) assert.deepEqual(await stamps(ch), [0, plain[1] + 3, plain[2] + 3], `${ch} 챕터`);
fs.rmSync(root, { recursive: true, force: true });
console.log(`롱폼 시험 통과: 장면 3개 · ${pr.duration.toFixed(1)}초 · 1920x1080 · 썸네일 · 업로드 글`);

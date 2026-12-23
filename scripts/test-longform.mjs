// 롱폼 제작 실제 시험 (Claude 없이): 짧은 대본 → 맥 음성 → 설명 카드·합치기 → 썸네일 → 업로드 글. 맥(say·크롬·ffmpeg)에서만 돌아요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= path.join(os.homedir(), '.local/bin/ffmpeg');
const { createLongform, scriptErrors, normScenes, cardHtml, chapterList } = await import('../runner/longform.mjs');
const { probe } = await import('../runner/util.mjs');
assert.match(scriptErrors({ scenes: [] }, 5), /장면/);
assert.equal(normScenes([{ say: '가', show: 'x' }])[0].show, 'card');
assert.ok(cardHtml({ kind: 'number', value: '2.3배', title: '악력', sub: '' }, {}).includes('2.3배'));
const cs = [{ show: 'clip' }, { show: 'card', card: { kind: 'chapter', title: '첫', sub: '버티기' } }, { show: 'card', part: 'summary', card: { kind: 'list' } }], ct = [{ a: 0 }, { a: 20 }, { a: 61 }];
assert.deepEqual(chapterList(cs, ct), [['0:00', '시작'], ['0:20', '첫 버티기'], ['1:01', '정리']]);
assert.deepEqual(chapterList(cs, ct, 3), [['0:00', '시작'], ['0:23', '첫 버티기'], ['1:04', '정리']]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-test-')), LF = createLongform({ root, homeRoot: path.join(os.homedir(), 'Desktop/유투브') });
const r = (m, p, b) => LF.route(m, p, b).then(x => x.json), wait = async id => { for (;;) { await new Promise(r => setTimeout(r, 500)); const d = await r('GET', `/lf/${id}`); if (d.run.status !== 'running') return d; } };
let d = await r('POST', '/lf/start', { topic: '시험 주제', minutes: 4, ch: 'yt-wrestling' });
const script = { title: '시험 제목', thumb: { l1: '레슬러는 왜', l2: '힘이 셀까?' }, scenes: [
  { part: 'hook', say: '레슬러는 왜 이렇게 힘이 셀까요?', show: 'clip', clip: { query: '레슬링 장면' } },
  { part: 'point', say: '자, 첫 번째는 버티는 힘입니다.', show: 'card', card: { kind: 'chapter', title: '첫 번째', sub: '버티는 힘' } },
  { part: 'summary', say: '결국 이렇게 정리됩니다.', show: 'card', card: { kind: 'list', title: '정리', items: ['버티기', '목', '연결'] } }] };
d = await r('POST', `/lf/${d.id}/save`, script);
for (const step of ['voice', 'render', 'thumb']) { await r('POST', `/lf/${d.id}/run`, { step }); d = await wait(d.id); assert.equal(d.run.status, 'done', `${step}: ${d.run.msg}`); }
const out = path.join(LF.dirOf(d.id), d.outFile), pr = await probe(out);
assert.equal(pr.width, 1920); assert.ok(pr.duration > 4, '목소리가 비었어요 (영어 음성이 골라졌을 수 있어요)');
assert.ok(d.thumbFile && d.upload.includes('시험 제목'));
// yt-asia: 같은 대본이면 본편 + 인트로 3초 + 아웃트로 8초. 소리 없는 본편·있는 본편 둘 다, 다시 만들어도 한 번만 붙어요
let a = await r('POST', '/lf/start', { topic: '아시아 시험', minutes: 4, ch: 'yt-asia' });
assert.equal(a.ch, 'yt-asia');
a = await r('POST', `/lf/${a.id}/save`, script);
for (const noVoice of [true, false]) {
  await r('POST', `/lf/${a.id}/run`, { step: 'render', noVoice }); a = await wait(a.id); assert.equal(a.run.status, 'done', a.run.msg);
  const x = await probe(path.join(LF.dirOf(a.id), a.outFile));
  assert.ok(Math.abs(x.duration - pr.duration - 11) < 0.3, `yt-asia 길이 ${x.duration} (본편 ${pr.duration} + 11)`);
  assert.ok(x.hasAudio && x.width === 1920 && x.height === 1080);
}
assert.ok(!pr.hasAudio, '다른 채널은 그대로');
fs.rmSync(root, { recursive: true, force: true });
console.log(`롱폼 시험 통과: 장면 3개 · ${pr.duration.toFixed(1)}초 · 1920x1080 · 썸네일 · 업로드 글`);

// 실제 ffmpeg로 장면 추출·크롭·선택한 시점의 최종 출력까지 검증. Claude는 가짜 응답 사용.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thumb-scenes-'));
process.env.HOME = tmp;
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const fake = path.join(tmp, 'claude');
fs.writeFileSync(fake, `#!${process.execPath}\nconsole.log(JSON.stringify({scenes:[{t:0.5,x:0.3,why:'공중 동작'},{t:2,x:0.5,why:'역전'},{t:3.5,x:0.7,why:'표정'}]}));\n`, { mode: 0o755 });
process.env.FIELDNOTE_CLAUDE = fake;
process.env.FIELDNOTE_CHROME = path.join(tmp, 'no-chrome');
const { ff, probe } = await import('../runner/util.mjs');
const { sceneFr, sceneFrFilter, thumbSceneValue, thumbSceneFrame, thumbSceneIdeas, AI_FN } = await import('../runner/ai.mjs');
const ctx = { log() {}, aborted: () => false, setChild() {} };
const E = { dir: tmp, p: (...a) => path.join(tmp, ...a), s: { channel: 'yt-wrestling', look: 'yt-christian' } };
const write = (f, v) => fs.writeFileSync(E.p(f), JSON.stringify(v));
try {
  fs.mkdirSync(E.p('편집'), { recursive: true }); fs.mkdirSync(E.p('frames'));
  await ff(['-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=10:duration=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', E.p('source.mp4')], ctx);
  write('소스.json', [{ local: true, url: E.p('source.mp4'), title: 'test' }]);
  write('편집/AI컷.json', { cuts: [{ a: 0, b: 4.8 }], window: [0, 5] });
  for (const v of [null, { t: -1, x: .5 }, { t: 5, x: .5 }, { t: NaN, x: .5 }, { t: 1, x: 2 }, { t: null, x: .5 }]) assert.throws(() => thumbSceneValue(v, 5));
  const a = await thumbSceneFrame(E, { t: .5, x: .3 });
  const b = await thumbSceneFrame(E, { t: 2, x: .7 });
  assert.notEqual(a.path, b.path);
  assert.notDeepEqual(fs.readFileSync(E.p(a.path)), fs.readFileSync(E.p(b.path)));
  assert.equal((await probe(E.p(a.path), ctx)).height, 380);
  assert.deepEqual(await thumbSceneFrame(E, a), a);
  await assert.rejects(thumbSceneFrame(E, { t: 99, x: .5 }));
  fs.copyFileSync(E.p(a.path), E.p('frames/fine_001.jpg'));
  const ideas = await thumbSceneIdeas(E, ctx);
  assert.equal(ideas.scenes.length, 3);
  assert.ok(ideas.scenes.every(f => fs.existsSync(E.p(f.path))));
  write('편집/AI썸네일.json', { top: 'TEST', bot: 'SCENE', color: 'red', left: { t: .5, x: .3 }, right: { t: 3.5, x: .7 } });
  E.s.thumbText = { left: b, font: 'paperlogy', fontEn: 'anton' };
  // 가짜 Claude는 top/bot이 없으므로, 이 호출의 성공은 재추천 없이 선택한 장면으로 그렸다는 뜻.
  await AI_FN.aithumb(E, ctx);
  let j = JSON.parse(fs.readFileSync(E.p('편집/AI썸네일.json')));
  assert.equal(j.left.t, 2); assert.equal(j.left.x, .7); assert.equal(j.top, 'TEST'); assert.equal(j.right.t, 3.5);
  assert.equal((await probe(E.p('편집/AI썸네일.jpg'), ctx)).height, 1920);
  const old = fs.readFileSync(E.p('편집/AI썸네일.jpg'));
  E.s.thumbText.left = a;
  await AI_FN.aithumb(E, ctx);
  assert.notDeepEqual(old, fs.readFileSync(E.p('편집/AI썸네일.jpg')));
  E.s.look = 'yt-mat';
  const poster = await thumbSceneFrame(E, a);
  assert.equal((await probe(E.p(poster.path), ctx)).height, 480);
  await AI_FN.aithumb(E, ctx);
  assert.ok(fs.existsSync(E.p('편집/AI썸네일_장면.jpg')));
  // 직접 맞춘 화면 (api 175): 위치·크기·기울기가 저장되고 실제 썸네일에 반영돼요
  assert.equal(sceneFr(null), null); assert.deepEqual(sceneFr({ cx: 9, cy: -1, z: 99, r: 'x' }), { cx: 1, cy: 0, z: 4, r: 0 });
  assert.equal(poster.fw, 640); assert.equal(poster.fh, 360); assert.ok(fs.existsSync(E.p(poster.full)));
  // 왼쪽 위 네모만 빨간 그림으로 자리를 재요: 그 네모를 가운데 놓으면 가운데가 빨강, 90도 가까이 돌려도 가운데는 그대로
  await ff(['-y', '-f', 'lavfi', '-i', 'color=blue:s=640x360,drawbox=x=100:y=60:w=80:h=80:color=red:t=fill', '-frames:v', '1', E.p('mark.png')], ctx);
  const px = async (fr, x, y) => { const o = E.p('px.raw'); await ff(['-y', '-i', E.p('mark.png'), '-filter_complex', sceneFrFilter(sceneFr(fr), 640, 360, 270, 480) + `;[v]crop=2:2:${x}:${y},format=rgb24[o]`, '-map', '[o]', '-frames:v', '1', '-f', 'rawvideo', o], ctx); const b = fs.readFileSync(o); return b[0] > 150 && b[2] < 90 ? 'red' : 'blue'; };
  const c = { cx: 140 / 640, cy: 100 / 360 };
  for (const [z, r] of [[1, 0], [2, 0], [1, 30], [0.5, 0], [0.5, -40]]) assert.equal(await px({ ...c, z, r }, 134, 240), 'red', `z ${z} r ${r}`);
  assert.equal(await px({ cx: .5, cy: .5, z: 1, r: 0 }, 134, 240), 'blue');
  assert.equal(await px({ cx: .5, cy: .5, z: .3164, r: 0 }, 59, 206), 'red');   // 전체 보이게: 네모가 제자리에
  const before = fs.readFileSync(E.p('편집/AI썸네일_장면.jpg'));
  E.s.thumbText.left = await thumbSceneFrame(E, { ...a, fr: { cx: .3, cy: .4, z: 1.6, r: 12 } });
  await AI_FN.aithumb(E, ctx);
  assert.deepEqual(JSON.parse(fs.readFileSync(E.p('편집/AI썸네일.json'))).left.fr, { cx: .3, cy: .4, z: 1.6, r: 12 });
  assert.notDeepEqual(before, fs.readFileSync(E.p('편집/AI썸네일_장면.jpg')));
  E.s.look = 'yt-christian'; E.s.thumbText.right = { t: 3, x: .5, fr: { cx: .5, cy: .5, z: .6, r: -8 } };
  await AI_FN.aithumb(E, ctx);
  assert.equal((await probe(E.p('편집/AI썸네일.jpg'), ctx)).height, 1920); assert.ok(!fs.existsSync(E.p('편집/AI썸네일_칸0.jpg')));
  console.log('썸네일 장면 검사 통과: 입력 검증, 서로 다른 프레임·크롭, 추천 후보 추출, 선택 시점의 최종 출력·카피 보존');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

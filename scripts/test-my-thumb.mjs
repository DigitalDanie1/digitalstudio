// 내가 올린 이미지를 그대로 썸네일로 (thumb.imgAs full): 찌그러지지 않고 1080x1920, AI 를 부르지 않고, 컷·점검이 덮어쓰지 않게
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { thumbAsIs, thumbImgFilter } from '../runner/ai.mjs';
assert.equal(thumbAsIs({ img: true, imgAs: 'full' }), true);
for (const x of [null, {}, { img: true }, { img: true, imgAs: 'copy' }, { img: false, imgAs: 'full' }]) assert.equal(thumbAsIs(x), false);
const fill = thumbImgFilter('fill', 0.2, 0.5), whole = thumbImgFilter('whole', 0.5, 0.5);
assert.match(fill, /increase,crop=1080:1920:x='\(iw-1080\)\*0\.200'/); assert.ok(!fill.includes('gblur'));
assert.match(whole, /force_original_aspect_ratio=decrease\[fg\]/); assert.match(whole, /gblur/);
const src = fs.readFileSync(new URL('../runner/ai.mjs', import.meta.url), 'utf8'), draw = src.slice(src.indexOf('async function drawThumb('));
assert.ok(draw.indexOf('if (thumbAsIs(my))') < draw.indexOf('askClaude('), '내 이미지는 AI 를 부르기 전에 끝나요');
assert.ok(src.includes("...(thumbAsIs(E.s.thumbText) ? [] : ['aithumb'])"), '컷을 다시 해도 내 썸네일은 그대로');
assert.ok(src.includes("(id !== 'thumb' || thAI)"), '내 이미지는 카피 점검에서 빼요');
const ui = fs.readFileSync(new URL('../outputs/fieldnote-pipeline.js', import.meta.url), 'utf8');
assert.ok(ui.includes('data-thm-file') && ui.includes('/thumbimg?ep='), '작업판에 올리기 버튼');
console.log('my-thumb ok');

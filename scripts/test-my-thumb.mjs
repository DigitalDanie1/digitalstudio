// 내가 올린 이미지를 그대로 썸네일로 (thumb.imgAs full): 찌그러지지 않고 1080x1920, AI 를 부르지 않고, 컷·점검이 덮어쓰지 않게
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { thumbAsIs, thumbImgFilter, thumbTextLines, thumbTextHtml } from '../runner/ai.mjs';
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
// 내 이미지 위 글 (api 174): 적은 칸만 들어가고, 비운 칸은 AI 가 채우지 않아요
assert.deepEqual(thumbTextLines(''), []); assert.deepEqual(thumbTextLines('앞줄 / 뒷줄'), ['앞줄', '뒷줄']); assert.deepEqual(thumbTextLines('레슬링은 매력적이다'), ['레슬링은', '매력적이다']);
for (const l of thumbTextLines('정말 [[두 단어 강조]] 맞나요')) assert.equal((l.match(/\[\[/g) || []).length, (l.match(/\]\]/g) || []).length, '강조 묶음은 줄에서 안 갈라져요');
const only = thumbTextHtml({ top: '', bot: '밑 <글> [[강조]]' }, 'file:///x.png');
assert.ok(only.includes('class="tx bot"') && !only.includes('class="tx top"') && only.includes('&lt;글&gt;') && only.includes('<span class="em">강조</span>'));
assert.ok(!/#bg\{[^}]*filter/.test(only), '사진 색은 그대로');
assert.ok(only.includes('top:1750px;transform:translateY(-100.0%)'), '아래 글은 맨 아래에서 시작'); assert.ok(thumbTextHtml({ top: '글', topY: 0 }, '').includes('top:170px')); assert.ok(thumbTextHtml({ bot: '글', botY: 0 }, '').includes('top:170px'), '높이 0 도 그대로');
const thmUi = ui.slice(ui.indexOf('const asIs = thAsIs(ep)'), ui.indexOf('const asIs = thAsIs(ep)') + 9000);
assert.ok(thmUi.includes('id="plThTop"') && thmUi.includes('id="plThBot"') && !/thAsIs\(ep\) \? ytThumbMine\(/.test(ui), '내 이미지여도 글 칸이 보여요');
const cutFn = (t, name) => { const i = t.indexOf('function ' + name + '('); return new Function('return ' + t.slice(i, t.indexOf('\n' + (name === 'thmLines' ? '  ' : '') + '}', i) + (name === 'thmLines' ? 4 : 2)))(); };
for (const t of ['', '짧은 글', '레슬링은 매력적이다', 'a / b / c / d', '정말 [[두 단어 강조]] 맞나요']) assert.deepEqual(cutFn(ui, 'thmLines')(t), thumbTextLines(t), '미리보기와 완성본의 줄 나눔이 같아요');
console.log('my-thumb ok');

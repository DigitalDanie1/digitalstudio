// 실제 ffmpeg 출력·스타일 저장·기존 카피 재사용을 검사 (네트워크·Claude 불필요).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff, probe } = await import('../runner/util.mjs');
const { AI_FN, normalizeBrandVar, BRAND_FONTS, INTRO_STYLES, normalizeIntroStyle, introStyleOf, introScenes, introPreview, OUTRO_STYLES, normalizeOutroStyle, brandLookOf } = await import('../runner/ai.mjs');
// 틀은 하나로 고정, 고를 수 있는 건 색·글꼴 (잘못된 값은 기본으로)
assert.deepEqual(normalizeBrandVar({ tape: '#2f6bff', text: 'zz', font: 'nope' }), { tape: '2F6BFF', text: '', font: 'sd' });
assert.deepEqual(normalizeBrandVar(null), { tape: '', text: '', font: 'sd' });
const ui = fs.readFileSync(new URL('../outputs/fieldnote-pipeline.js', import.meta.url), 'utf8');
for (const id of Object.keys(BRAND_FONTS)) assert.ok(ui.includes(`'${id}'`), `작업판에 글꼴 ${id}`);
// 인트로 스타일 (api 178): 작업판과 실행기의 목록이 같고, 이상한 값은 기본으로
for (const id of Object.keys(INTRO_STYLES)) assert.ok(ui.includes(`{ id: '${id}', name: '${INTRO_STYLES[id].name}'`), `작업판에 인트로 스타일 ${id}`);
for (const v of ['highlight', 'analysis', 'top5', 'info', 'profile']) assert.equal(ui.split(`vt: ['${v}']`).length, 2, `영상 종류 ${v} 용 인트로는 하나`);
for (const id of Object.keys(OUTRO_STYLES)) assert.ok(ui.includes(`{ id: '${id}', name: '${OUTRO_STYLES[id].name}'`), `작업판에 아웃트로 스타일 ${id}`);
assert.equal(normalizeOutroStyle({ id: 'constructor' }).id, ''); assert.equal(normalizeOutroStyle(null).id, '');
assert.deepEqual(normalizeIntroStyle(null), { id: '', scenes: [] }); assert.equal(normalizeIntroStyle({ id: 'constructor' }).id, '');
assert.deepEqual(normalizeIntroStyle({ id: 'twist', scenes: [{ t: '1.26', x: 9 }] }).scenes, [{ t: 1.3, x: 1 }, { t: null, x: 0.5 }]);
assert.equal(introStyleOf({ s: { channel: 'yt-asia', introStyle: { id: 'quiz' } } }).id, '', '영어 채널은 기본 인트로');
assert.deepEqual(introScenes(normalizeIntroStyle({ id: 'quiz', scenes: [{ t: 99 }] }), {}, 10), [{ t: 9.3, x: 0.5 }]);
assert.equal(introScenes(normalizeIntroStyle({ id: 'quiz' }), {}, 10, [4])[0].t, 4, 'AI 가 고른 장면');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-styles-'));
const ctx = { log() {}, aborted: () => false, setChild() {} };
const E = { dir: tmp, homeRoot: tmp, p: (...a) => path.join(tmp, ...a), s: { channel: 'yt-wrestling', look: 'yt-mat', brandText: { intro: { l1: '이 기술,', l2: '나도 [[써먹을까?]]' }, outro: { l1: '다음 훈련에서', l2: '[[하나만 써보자.]]', cta: '퇴근 후 레슬링' } } } };
const write = (f, v) => fs.writeFileSync(E.p(f), JSON.stringify(v));
try {
  fs.mkdirSync(E.p('편집'));
  await ff(['-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=3.5', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', E.p('편집/AI1차컷.mp4')], ctx);
  fs.copyFileSync(E.p('편집/AI1차컷.mp4'), E.p('편집/AI스타일본.mp4'));
  write('소스.json', [{ local: true, url: E.p('편집/AI1차컷.mp4') }]);
  write('편집/AI컷.json', { duration: 3.5 }); write('편집/AI완성.json', {});
  const outputs = [];
  const VARS = [{}, { tape: '2F6BFF', text: 'FFFFFF', font: 'dohyeon' }, { tape: 'FFC400', text: '111111', font: 'gmarket' }];
  for (const v of VARS) {
    E.s.brandStyle = { intro: 'impact', outro: 'replay' };   // 예전 스타일 값이 남아 있어도 틀은 고정
    E.s.brandVar = v;
    await AI_FN.aibrand(E, ctx);
    const j = JSON.parse(fs.readFileSync(E.p('편집/AI인트로아웃트로.json')));
    assert.deepEqual(j.style, { intro: 'legacy', outro: 'legacy' });
    assert.equal(j.intro.l1, '이 기술,');
    const a = await probe(E.p('편집/AI인트로.mp4'), ctx), b = await probe(E.p('편집/AI아웃트로.mp4'), ctx), c = await probe(E.p('편집/AI최종.mp4'), ctx);
    assert.equal(a.width, 1080); assert.equal(b.height, 1920);
    assert.ok(Math.abs(a.duration - 3.6) < .15, `intro ${a.duration}`); assert.ok(Math.abs(b.duration - 3.2) < .15);
    // 경기: 인트로는 본편 첫 2.2초 위에 얹혀요, 인트로 뒤 만두귀 컷 1.4초 (api 114) → 1.4 + 본편 3.5 + 아웃트로 3.2
    assert.ok(Math.abs(c.duration - 8.1) < .2, `duration ${c.duration}`);
    assert.equal(j.outro.cta, '퇴근 후 레슬링');   // 내가 쓴 cta
    const ass = fs.readFileSync(E.p('편집/AI인트로.ass'), 'utf8'), outroAss = fs.readFileSync(E.p('편집/AI아웃트로.ass'), 'utf8');
    const fam = BRAND_FONTS[v.font || 'sd'].family, bgrOf = h => `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`;
    assert.ok(ass.includes(`Style: Big,${fam},`) && outroAss.includes(`Style: Mid,${fam},`), '글꼴');
    if (v.tape) assert.ok(ass.includes(`\\1c${bgrOf(v.tape)}`) && outroAss.includes(`,${bgrOf(v.tape)},&H00000000&`), '테이프 색');
    if (v.text) assert.ok(ass.includes(`\\c${bgrOf(v.text)}`), '글자 색');
    assert.ok(!outroAss.includes('m 80 356 l 1000 356'), '아웃트로 둘째 줄은 테이프 상자 없이 (레퍼런스)');
    assert.ok(outroAss.includes('pos(540,420)') && outroAss.includes('pos(540,1460)'), '아웃트로 두 줄 + 테이프 구독 줄 자리');
    outputs.push(fs.readFileSync(E.p('편집/AI인트로.mp4')));
    console.log(`통과: 고정 틀 · ${JSON.stringify(v)} · 1080×1920 · 길이·글꼴·색`);
    E.s.brandText = { intro: { l1: '이 기술,' }, outro: { l1: '다음 훈련에서', cta: '퇴근 후 레슬링' } }; E.s.brandReuse = true;   // 빈 칸은 기존 카피 재사용 (Claude 없이)
  }
  // 인트로 스타일: 내가 쓴 글이면 Claude 없이, 인트로 2.2 + 만두귀 컷 + 본편 전부 (한국어 쇼츠는 아웃트로를 안 정하면 안 붙여요)
  E.s.brandReuse = false; E.s.brandVar = {};
  for (const [id, S] of Object.entries(INTRO_STYLES)) {
    E.s.introStyle = { id, scenes: [] }; E.s.brandText = { intro: { l1: S.ex[0], l2: S.ex[1] } };
    await AI_FN.aibrand(E, ctx);
    const j = JSON.parse(fs.readFileSync(E.p('편집/AI인트로아웃트로.json'))), i = await probe(E.p('편집/AI인트로.mp4'), ctx), c = await probe(E.p('편집/AI최종.mp4'), ctx);
    assert.equal(j.introStyle, id); assert.equal(j.intro.l1, S.ex[0]);
    assert.equal(i.width, 1080); assert.equal(i.height, 1920); assert.ok(Math.abs(c.duration - i.duration - 3.5) < .2, `${id} 인트로 ${i.duration} 전체 ${c.duration}`);
    const pv = await introPreview(E, { style: { id } }, ctx), pd = await probe(pv.file, ctx); assert.equal(pd.width, 360); assert.ok(Math.abs(pd.duration - 2.2) < .1); assert.equal(pv.scenes.length, S.n);
    console.log(`통과: 인트로 스타일 ${id} · 인트로 ${i.duration.toFixed(2)}초 · 전체 ${c.duration.toFixed(2)}초`);
  }
  E.s.introStyle = { id: '' }; E.s.brandText = {}; E.s.brandReuse = true; await AI_FN.aibrand(E, ctx);   // 기본으로 되돌리면 전처럼 첫 동작부터
  assert.ok(Math.abs((await probe(E.p('편집/AI최종.mp4'), ctx)).duration - 3.5) < .15, '기본 = 본편 그대로');
  // 아웃트로 스타일 (api 189): 본편 + 3.2초. 한국어 쇼츠도 고르면 붙어요
  for (const [id, S] of Object.entries(OUTRO_STYLES)) {
    E.s.outroStyle = { id }; E.s.brandReuse = false; E.s.brandText = { intro: { l1: '가', l2: '나' }, outro: { l1: '누가 이길까요?', l2: '정답은?', cta: '구독' } }; E.s.introStyle = { id: 'quote' };
    await AI_FN.aibrand(E, ctx);
    const j = JSON.parse(fs.readFileSync(E.p('편집/AI인트로아웃트로.json'))), i = await probe(E.p('편집/AI인트로.mp4'), ctx), o = await probe(E.p('편집/AI아웃트로.mp4'), ctx), c = await probe(E.p('편집/AI최종.mp4'), ctx);
    assert.equal(j.outroStyle, id); assert.equal(o.height, 1920); assert.ok(Math.abs(o.duration - 3.2) < .1); assert.ok(Math.abs(c.duration - i.duration - 3.5 - 3.2) < .2, `${id} 전체 ${c.duration}`);
    if (id !== 'card') { const pv = await introPreview(E, { part: 'outro', style: { id } }, ctx), pd = await probe(pv.file, ctx); assert.equal(pd.width, 360); assert.ok(Math.abs(pd.duration - 3.2) < .1); assert.equal(j.outro.cta, ''); }
    console.log(`통과: 아웃트로 스타일 ${id} · 전체 ${c.duration.toFixed(2)}초`);
  }
  // 토크: 고른 쪽만 붙고, 안 고르면 본편 그대로
  const { readRefAnalysis } = await import('../runner/ai.mjs'), look = 'ref-32BtVOUel_U';
  const T = { ...E, s: { channel: 'yt-wrestling', look, refStyle: { look, ...readRefAnalysis('32BtVOUel_U', 'sport').style }, brandText: { intro: { l1: '진짜 제일', l2: '무서운…' }, outro: { l1: '누가 이길까요?' } } } }, len = async () => (await probe(E.p('편집/AI최종.mp4'), ctx)).duration;
  assert.equal(brandLookOf(T).introStyles, true, '토크도 인트로 스타일을 고를 수 있어요');
  T.s.introStyle = { id: 'quote' }; T.s.outroStyle = { id: 'comment' }; await AI_FN.aibrand(T, ctx); const both = await len(); assert.ok(both > 3.5 + 2.2 + 3.1, `토크 둘 다 ${both}`);
  T.s.outroStyle = { id: '' }; T.s.brandText = { intro: { l1: '진짜 제일', l2: '무서운…' } }; await AI_FN.aibrand(T, ctx); assert.ok(Math.abs(both - await len() - 3.2) < .2, '토크 인트로만');
  T.s.introStyle = { id: '' }; T.s.outroStyle = { id: 'recall' }; T.s.brandText = { outro: { l1: '그래서', l2: '누구?' } }; await AI_FN.aibrand(T, ctx); assert.ok(Math.abs(await len() - 3.5 - 3.2) < .2, '토크 아웃트로만');
  assert.equal(JSON.parse(fs.readFileSync(E.p('편집/AI인트로아웃트로.json'))).intro.l1, '', '안 고른 인트로 글은 비워요');
  T.s.outroStyle = { id: '' }; T.s.brandText = {}; await AI_FN.aibrand(T, ctx); assert.ok(Math.abs(await len() - 3.5) < .15, '안 고르면 본편 그대로');
  console.log('통과: 토크 인트로·아웃트로 고른 쪽만');
  assert.notDeepEqual(outputs[0], outputs[1]); assert.notDeepEqual(outputs[1], outputs[2]);
} finally { if (!process.env.KEEP) fs.rmSync(tmp, { recursive: true, force: true }); else console.log(tmp); }

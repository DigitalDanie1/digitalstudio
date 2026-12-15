// 실제 ffmpeg 출력·스타일 저장·기존 카피 재사용을 검사 (네트워크·Claude 불필요).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff, probe } = await import('../runner/util.mjs');
const { AI_FN, normalizeBrandVar, BRAND_FONTS } = await import('../runner/ai.mjs');
// 틀은 하나로 고정, 고를 수 있는 건 색·글꼴 (잘못된 값은 기본으로)
assert.deepEqual(normalizeBrandVar({ tape: '#2f6bff', text: 'zz', font: 'nope' }), { tape: '2F6BFF', text: '', font: 'sd' });
assert.deepEqual(normalizeBrandVar(null), { tape: '', text: '', font: 'sd' });
const ui = fs.readFileSync(new URL('../outputs/fieldnote-pipeline.js', import.meta.url), 'utf8');
for (const id of Object.keys(BRAND_FONTS)) assert.ok(ui.includes(`'${id}'`), `작업판에 글꼴 ${id}`);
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
    assert.ok(Math.abs(a.duration - 2.2) < .15, `intro ${a.duration}`); assert.ok(Math.abs(b.duration - 3.2) < .15);
    // 경기: 인트로는 본편 첫 2.2초 위에 얹혀요, 인트로 뒤 로고 컷 없음 → 본편 3.5 + 아웃트로 3.2
    assert.ok(Math.abs(c.duration - 6.7) < .2, `duration ${c.duration}`);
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
    E.s.brandText = {}; E.s.brandReuse = true;   // 기존 카피 재사용 (Claude 없이)
  }
  assert.notDeepEqual(outputs[0], outputs[1]); assert.notDeepEqual(outputs[1], outputs[2]);
} finally { if (!process.env.KEEP) fs.rmSync(tmp, { recursive: true, force: true }); else console.log(tmp); }

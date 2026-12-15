// 실제 ffmpeg 출력·스타일 저장·기존 카피 재사용을 검사 (네트워크·Claude 불필요).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff, probe } = await import('../runner/util.mjs');
const { AI_FN, normalizeBrandStyle, BRAND_STYLES } = await import('../runner/ai.mjs');
assert.deepEqual(normalizeBrandStyle({ intro: 'nope', outro: 'impact' }), { intro: 'legacy', outro: 'impact' });
assert.deepEqual(normalizeBrandStyle(null), { intro: 'legacy', outro: 'legacy' });
const ui = fs.readFileSync(new URL('../outputs/fieldnote-pipeline.js', import.meta.url), 'utf8');
for (const id of BRAND_STYLES) assert.ok(ui.includes(`id: '${id}'`));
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
  for (const [intro, outro] of [['documentary', 'analysis'], ['analysis', 'impact'], ['impact', 'documentary'], ['legacy', 'legacy'], ['legacy', 'replay']]) {
    E.s.brandStyle = { intro, outro };
    await AI_FN.aibrand(E, ctx);
    const j = JSON.parse(fs.readFileSync(E.p('편집/AI인트로아웃트로.json')));
    assert.deepEqual(j.style, { intro, outro });
    assert.equal(j.intro.l1, '이 기술,');
    const a = await probe(E.p('편집/AI인트로.mp4'), ctx), b = await probe(E.p('편집/AI아웃트로.mp4'), ctx), c = await probe(E.p('편집/AI최종.mp4'), ctx);
    assert.equal(a.width, 1080); assert.equal(b.height, 1920);
    assert.ok(Math.abs(a.duration - 3.6) < .15); assert.ok(Math.abs(b.duration - 3.2) < .15);
    // 경기(MAT STORY): 인트로는 본편 첫 2.2초 위에 얹혀요 → 본편 3.5 + 채널 모션 1.4 + 아웃트로 3.2
    assert.ok(Math.abs(c.duration - 8.1) < .2, `duration ${c.duration}`);
    assert.equal(j.outro.cta, '퇴근 후 레슬링');   // 내가 쓴 cta 가 채널 고정 문장보다 먼저
    const ass = fs.readFileSync(E.p('편집/AI인트로.ass'), 'utf8');
    assert.ok(ass.includes('\\pos('));
    const outroAss = fs.readFileSync(E.p('편집/AI아웃트로.ass'), 'utf8');
    if (outro === 'legacy') assert.ok(outroAss.includes('m 80 356 l 1000 356'));
    if (outro === 'replay') {
      assert.ok(outroAss.includes('pos(540,690)'));
      assert.ok(!outroAss.includes('m 80 356 l 1000 356'));
    }
    outputs.push(fs.readFileSync(E.p('편집/AI인트로.mp4')));
    console.log(`통과: ${intro} / ${outro} · 1080×1920 · 길이·문구·스타일 저장`);
    // 기존 카피가 있으면 스타일 변경만으로도 Claude 호출 없이 재사용한다.
    E.s.brandText = {}; E.s.brandReuse = true;
  }
  assert.notDeepEqual(outputs[0], outputs[1]); assert.notDeepEqual(outputs[1], outputs[2]);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

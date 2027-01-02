// Youtube-Asia wrestling(yt-asia) 채널 고유 색: 인트로·아웃트로 .ass 에 먹·초록·크림(+흰·검·회색) 말고 다른 유채색이 없어야 해요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff, probe } = await import('../runner/util.mjs');
const { AI_FN, palAss, CH_PAL, styleOf, enEpisode } = await import('../runner/ai.mjs');
const P = CH_PAL['yt-asia'], G = '7AD42E';   // 초록 2ED47A 의 BBGGRR
// 0) 경기 화면은 컬러: yt-asia 는 yt-mat(BREAKDOWN 흑백)을 펼쳐 만들지만 gray 는 물려받지 않아요
for (const look of ['yt-asia', '']) assert.equal(styleOf({ s: { channel: 'yt-asia', look } }).gray, false, 'yt-asia 는 컬러');
// 1) 변환 규칙: 유채색 → 초록, 흰·검·회색은 그대로, 투명도 앞자리 유지
assert.equal(palAss('&H00302BFF& &H80FFFFFF& &H00C4C4C4& {\\c&H0000E6FF&}', P), `&H00${G}& &H80FFFFFF& &H00C4C4C4& {\\c&H00${G}&}`);
assert.equal(palAss('\\3c&H302BFF&', P), `\\3c&H${G}&`);
const chromatic = txt => [...txt.matchAll(/&H(?:[0-9A-Fa-f]{2})?([0-9A-Fa-f]{6})&/g)].map(m => m[1].toUpperCase())
  .filter(h => { const v = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) > 40 && h !== G; });
// 2) 실제 인트로·아웃트로: yt-asia 는 초록만, 같은 영상을 yt-wrestling 으로 그리면 예전 빨강·노랑이 남아요 (필터가 다른 채널은 안 건드림)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asia-pal-'));
const ctx = { log() {}, aborted: () => false, setChild() {} };
try {
  for (const ch of ['yt-asia', 'yt-wrestling']) {
    const d = path.join(tmp, ch); fs.mkdirSync(path.join(d, '편집'), { recursive: true });
    const E = { dir: d, homeRoot: tmp, p: (...a) => path.join(d, ...a), s: { channel: ch, look: 'yt-mat', brandText: { intro: { l1: 'This move,', l2: 'can [[you]] use it?' }, outro: { l1: 'Day job', l2: '[[full-time]] soon', cta: 'Subscribe' } }, brandReuse: true } };
    const w = (f, v) => fs.writeFileSync(E.p(f), JSON.stringify(v));
    await ff(['-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=3.5', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', E.p('편집/AI1차컷.mp4')], ctx);
    fs.copyFileSync(E.p('편집/AI1차컷.mp4'), E.p('편집/AI스타일본.mp4'));
    w('소스.json', [{ local: true, url: E.p('편집/AI1차컷.mp4') }]); w('편집/AI컷.json', { duration: 3.5 }); w('편집/AI완성.json', {});
    await AI_FN.aibrand(E, ctx);
    const bad = ['편집/AI인트로.ass', '편집/AI아웃트로.ass'].filter(f => fs.existsSync(E.p(f))).flatMap(f => chromatic(fs.readFileSync(E.p(f), 'utf8')));
    if (ch === 'yt-asia') assert.deepEqual(bad, [], 'yt-asia 인트로·아웃트로에 다른 색: ' + bad.join(','));
    else assert.ok(bad.length > 0, '다른 채널은 원래 색 그대로');
    // 길이: 훅 2.2 + 채널 컷 + 본편 나머지(3.5 - 2.2) + 아웃트로. yt-asia = 김대리 컷 2초 + 아웃트로 4.8초, yt-wrestling = 만두귀 1.4초 + 그린 아웃트로 3.2초 그대로
    const len = async f => (await probe(E.p(f), ctx)).duration, near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.2, `${ch} ${m}: ${a}초 (기대 ${b}초)`);
    const [cut, out] = ch === 'yt-asia' ? [2, 4.8] : [1.4, 3.2];
    near(await len('편집/AI인트로.mp4'), 2.2 + cut, '인트로');
    near(await len('편집/AI아웃트로.mp4'), out, '아웃트로');
    near(await len('편집/AI최종.mp4'), 3.5 + cut + out, '최종');
    if (ch === 'yt-asia') { const E2 = enEpisode(E); E2.s.brandReuse = true; E2.s.brandText = E.s.brandText;
      fs.mkdirSync(E.p('영어판/편집'), { recursive: true }); fs.writeFileSync(E2.p('편집/AI완성.json'), '{}'); fs.copyFileSync(E.p('편집/AI스타일본.mp4'), E.p('영어판/편집/AI완성.mp4')); await AI_FN.aibrand(E2, ctx);
      near((await probe(E.p('영어판/편집/AI최종.mp4'), ctx)).duration, 3.5 + cut + out, '영어판 경로'); }
  }
  console.log('통과: yt-asia 채널 고유 색 (먹·초록·크림) + 김대리 인트로 컷·아웃트로 영상 길이');
} finally { if (!process.env.KEEP) fs.rmSync(tmp, { recursive: true, force: true }); else console.log(tmp); }
// 3) Asia 흰 상자 틀 요소 넣기/빼기: asiaOff 에 넣은 요소는 그리지 않아요
{
  const { styleOf, buildAss } = await import('../runner/ai.mjs');
  const plan = { duration: 6, cuts: [{ out: [0, 3], speed: 1 }] };
  const fin = { frame: { l1: 'A vs B', l2: 'Hook' }, captions: [[0, 3, 'Watch the left hand.'], [3, 6, 'Hand first.']], fx: [[0, 6, { type: 'label', k: 'Ankle pick', s: '+2' }], [0, 6, { type: 'ring', x: 0.5, y: 0.5 }]] };
  const draw = off => buildAss(fin, plan, styleOf({ s: { channel: 'yt-asia', asiaOff: off } }), { w: 1920, h: 1080, cb: 0 });
  const all = draw([]);
  assert.ok(/TBoxG,.*∴\\hHand first\./.test(all) && /TBoxG,.*ANKLE PICK\\h\\h\+2/.test(all) && /TBox,.*Watch the left hand/.test(all) && /Style: TBox,Helvetica Neue/.test(all), '기본: 흰 상자 자막, 초록 상자 결론·기술');
  const cut = draw(['proof', 'tag', 'data', 'nope']);
  assert.ok(!cut.includes('∴') && !cut.includes('ANKLE') && /TBox,.*Hand first\./.test(cut), '뺀 요소만 빠짐');
  assert.equal(styleOf({ s: { channel: 'yt-asia', asiaOff: ['gray'] } }).grade, '', '채도 낮춤 빼기');
  console.log('통과: Asia 흰 상자 틀 요소 넣기/빼기');
}
// 4) 흰 상자 틀을 한국 채널에서 고르면 한국어 자막·한글 글꼴·한국 핸들·"영상:" 출처 + band:true 여도 꽉 찬 화면 유지 + 만두귀 브랜드 유지
{
  const { styleOf, buildAss } = await import('../runner/ai.mjs');
  const st = styleOf({ s: { channel: 'yt-wrestling', look: 'yt-asia', band: true } });
  assert.equal(st.handle, '@만두귀김대리'); assert.ok(/한국어/.test(st.caps)); assert.ok(/한글/.test(st.fx), '한국 채널 fx 규칙');
  assert.ok(!st.band, 'yt-asia 는 band:true 여도 제목 띠로 바뀌지 않음');
  assert.equal(st.brand.corner, '브랜드/matstory_corner.png', '한국 채널은 만두귀 캐릭터 유지');
  const ass = buildAss({ frame: { l1: 'A vs B', l2: '후크' }, captions: [[0, 3, '왼손 봐.'], [3, 6, '손 먼저.']], credits: [[0, 6, 'UWW']], fx: [] }, { duration: 6, cuts: [{ out: [0, 6], speed: 1 }] }, st, { w: 1920, h: 1080, cb: 0 });
  assert.ok(!/Style: TBox,Helvetica Neue/.test(ass) && ass.includes('영상: UWW') && !ass.includes('Footage'), '한국 채널 글꼴·출처');
  assert.ok(ass.includes('TCtx') && ass.includes('TBox') && !ass.includes('Dialogue: 5,0:00:00.00,0:00:06.00,BandT'), 'band:true 여도 clean 제목 유지');
  assert.equal(styleOf({ s: { channel: 'yt-asia', band: true } }).band, undefined, 'yt-asia 채널도 band 무시');
  assert.equal(styleOf({ s: { channel: 'yt-asia' } }).handle, '@asianwrestlingfilm');
  console.log('통과: 흰 상자 틀 한국 채널 + band 제외');
}
// 5) Youtube-Asia wrestling (@asianwrestlingfilm) 채널은 어떤 스타일이든 인트로·아웃트로·전반에 아시아 캐릭터·브랜드 애셋 적용
{
  const { styleOf, brandAssetOf, brandLookOf } = await import('../runner/ai.mjs');
  for (const look of ['', 'yt-asia', 'yt-mat', 'yt-replay', 'yt-post', 'yt-beast', 'yt-neon', 'yt-why']) {
    const E = { s: { channel: 'yt-asia', look }, homeRoot: '/tmp/nonexistent-home-fallback-check' };
    const st = styleOf(E);
    assert.equal(st.handle, '@asianwrestlingfilm', `look=${look} 핸들`);
    assert.equal(st.logo, '브랜드/asianwrestling_avatar.png', `look=${look} 아바타`);
    assert.equal(st.brand.corner, '브랜드/asianwrestling_corner.png', `look=${look} 코너 캐릭터`);
    assert.equal(st.brand.lockup, '브랜드/asianwrestling_lockup.png', `look=${look} 락업`);
    assert.equal(st.brand.handle, '브랜드/asianwrestling_handle.png', `look=${look} 핸들 PNG`);
    assert.equal(st.brand.tape, '2ED47A', `look=${look} 초록 테이프`);
    assert.equal(st.brand.tapeText, '111111', `look=${look} 테이프 위 먹색 글씨`);
    assert.ok(brandAssetOf(E, 'logo') && brandAssetOf(E, 'corner') && brandAssetOf(E, 'lockup') && brandAssetOf(E, 'handle'), `look=${look} 내장 애셋 폴백`);
    const bl = brandLookOf(E);
    assert.equal(bl.afterWork, false, `look=${look} 만두귀 한국 채널 컷 비활성`);
    assert.equal(bl.logo, true); assert.equal(bl.corner, true); assert.equal(bl.lockup, true); assert.equal(bl.handleImg, true);
  }
  console.log('통과: @asianwrestlingfilm 인트로·아웃트로·전반 스타일 캐릭터 애셋');
}

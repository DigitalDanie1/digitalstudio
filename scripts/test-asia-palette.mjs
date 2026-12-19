// Youtube-Asia wrestling(yt-asia) 채널 고유 색: 인트로·아웃트로 .ass 에 먹·초록·크림(+흰·검·회색) 말고 다른 유채색이 없어야 해요.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff } = await import('../runner/util.mjs');
const { AI_FN, palAss, CH_PAL } = await import('../runner/ai.mjs');
const P = CH_PAL['yt-asia'], G = '7AD42E';   // 초록 2ED47A 의 BBGGRR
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
  }
  console.log('통과: yt-asia 채널 고유 색 (먹·초록·크림)');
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

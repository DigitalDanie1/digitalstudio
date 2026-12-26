// 인트로·아웃트로 글을 내가 옮긴 자리로 (api 177): 자리·크기·세로쓰기·위에서 내려오기 + 수다 리액션은 적은 쪽만 붙이기. 네트워크·Claude 불필요
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff, probe } = await import('../runner/util.mjs');
const { aibrand, normalizeBrandLay, readRefAnalysis, styleOf } = await import('../runner/ai.mjs');
// 안 옮긴 글은 빠지고, 화면 밖·이상한 값은 안으로
assert.deepEqual(normalizeBrandLay(null), {});
assert.deepEqual(normalizeBrandLay({ i1: { x: -50, y: 9999, s: 5, v: 1, m: 'x' }, i2: { x: 'a', y: 1, s: 1 }, zz: { x: 1, y: 1, s: 50 }, o2: { x: 900, y: 700, s: 92, v: true, m: 'down' } }),
  { i1: { x: 0, y: 1920, s: 30, v: true, m: 'pop' }, o2: { x: 900, y: 700, s: 92, v: true, m: 'down' } });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-lay-')), src = path.join(tmp, 'src.mp4'), ctx = { log() {}, aborted: () => false, setChild() {} };
const ep = (name, s) => {
  const d = path.join(tmp, name), E = { dir: d, homeRoot: tmp, p: (...a) => path.join(d, ...a), s }; fs.mkdirSync(E.p('편집'), { recursive: true });
  for (const f of ['AI1차컷', 'AI스타일본', 'AI완성']) fs.copyFileSync(src, E.p(`편집/${f}.mp4`));
  fs.writeFileSync(E.p('소스.json'), JSON.stringify([{ local: true, url: src }])); fs.writeFileSync(E.p('편집/AI컷.json'), '{"duration":3.5}'); fs.writeFileSync(E.p('편집/AI완성.json'), '{}');
  return E;
};
const read = (E, f) => fs.readFileSync(E.p('편집/' + f), 'utf8');
const layCheck = async () => {
  const E = ep('lay', { channel: 'yt-wrestling', look: 'yt-mat', brandText: { intro: { l1: '이 기술', l2: '나도 [[써먹을까]]' }, outro: { l1: '다음 훈련', l2: '[[하나만]] 써보자', cta: '구독' } },
    brandLay: { i1: { x: 200, y: 700, s: 130, v: true, m: 'pop' }, i2: { x: 540, y: 1500, s: 120, v: false, m: 'down' }, cta: { x: 540, y: 1700, s: 60, v: false, m: 'pop' } } });
  await aibrand(E, ctx);
  const i = read(E, 'AI인트로.ass'), o = read(E, 'AI아웃트로.ass');
  assert.ok(i.includes('\\pos(200,700)\\fs130') && i.includes('이\\N\\N{'), '첫 줄: 옮긴 자리에 세로로 (띄어쓰기는 빈 줄)');
  assert.ok(/\\move\(540,-?\d+,540,1500,0,260\)\\fs120/.test(i) && !i.includes('pos(540,640)'), '둘째 줄: 위에서 내려와요');
  assert.ok(o.includes('pos(540,1700)') && o.includes('\\fs60') && o.includes('pos(540,420)'), '구독 줄만 옮기고 나머지는 제자리');
};
const talkCheck = async (name, bt, adds) => {
  const look = 'ref-32BtVOUel_U', E = ep(name, { channel: 'yt-wrestling', look, refStyle: { look, ...readRefAnalysis('32BtVOUel_U', 'sport').style }, brandText: bt });
  assert.equal(styleOf(E).skin, 'talk');
  await aibrand(E, ctx);
  const d = (await probe(E.p('편집/AI최종.mp4'), ctx)).duration, j = JSON.parse(read(E, 'AI인트로아웃트로.json'));
  // 인트로는 본편 첫 2.2초 위에 얹히고 뒤에 채널 로고가 최대 1.5초, 아웃트로는 3.2초
  assert.ok(adds ? Math.abs(d - 6.7) < 0.3 : d > 3.3 && d < 5.2, `${name}: 길이 ${d}`);
  assert.deepEqual([j.intro.l1, j.outro.l1], [bt.intro?.l1 || '', bt.outro?.l1 || ''], '안 적은 쪽은 AI 글로 채우지 않아요');
};
try {
  await ff(['-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:rate=30:duration=3.5', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', src], ctx);
  await Promise.all([layCheck(), talkCheck('인트로만', { intro: { l1: '내 인트로' } }, false), talkCheck('아웃트로만', { outro: { l1: '내 끝 줄' } }, true)]);
  console.log('인트로·아웃트로 글 옮기기 통과');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

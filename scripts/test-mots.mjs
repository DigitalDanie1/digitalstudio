// 최종 효과 숫자·쿵·펜 (api 181): 작업판 미리보기와 실행기가 같은 코드인지 + 얹기·다시 얹기·빼기. 네트워크·Claude 불필요
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.FIELDNOTE_FFMPEG ||= '/opt/homebrew/bin/ffmpeg';
const { ff, probe } = await import('../runner/util.mjs');
const { default: MOTS, motsAss, motsPlain, bakeMots } = await import('../runner/mots.mjs');
const core = f => { const t = fs.readFileSync(new URL(f, import.meta.url), 'utf8'), m = /\/\* MOTS-CORE 시작[\s\S]*?MOTS-CORE 끝 \*\//.exec(t); assert.ok(m, f); return m[0]; };
assert.equal(core('../runner/mots.mjs'), core('../outputs/fieldnote-mots.js'), '미리보기와 완성본의 그리기 코드가 달라요: 두 파일의 MOTS-CORE 를 똑같이 맞추세요');
// 정리: 이상한 값은 빼거나 안으로, 두 번 정리해도 그대로
const L = MOTS.clean([{ k: 'count', t: 1, to: 1300, unit: '승{\\b1}', x: -5, y: 700, b: 99, c: 'zz' }, { k: '?', t: 1 }, null, { k: 'pen', t: 0.5, shape: 'arrow', w: -300, h: 200 }, { k: 'flash', t: 99, p: 9 }], 3.5);
assert.deepEqual(L.map(m => [m.k, m.t]), [['pen', 0.5], ['count', 1], ['flash', 3.2]]);
assert.deepEqual([L[1].x, L[1].b, L[1].c, L[1].from, L[1].unit, L[2].p], [0, 6, 'FFD600', 0, '승b1', 3]);
assert.deepEqual(MOTS.clean(L, 3.5), L);
// 숫자는 정확히 적은 수에서 멈춰요
const main = (m, t) => MOTS.shapes(m, t).at(-1).t, c = MOTS.clean([{ k: 'count', t: 0, from: 0, to: 1300, unit: '승' }, { k: 'count', t: 0, from: 10, to: -2.5 }], 9);
assert.deepEqual([main(c[0], 0), main(c[0], 1), main(c[1], 1)], ['0승', '1,300승', '-2.5']);
assert.deepEqual(MOTS.shapes(c[0], c[0].b), []);
const ass = motsAss(c.slice(0, 1)); assert.ok(ass.includes('}1,300승') && !/NaN|undefined/.test(ass + motsAss(L)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mots-')), out = path.join(tmp, 'v.mp4'), plain = path.join(tmp, 'v_효과전.mp4'), ctx = { log() {}, aborted: () => false, setChild() {} }, opt = { q: p => p, fontsDir: '/System/Library/Fonts' };
const make = col => ff(['-f', 'lavfi', '-i', `color=${col}:s=1080x1920:r=30:d=3.5`, '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', out], ctx);
try {
  await make('gray'); const orig = fs.readFileSync(out);
  assert.equal(await bakeMots(out, [], opt, ctx), false); assert.ok(!fs.existsSync(plain));
  assert.ok(await bakeMots(out, L, { ...opt, holds: [{ t: 0.8, h: 0.5 }] }, ctx));
  assert.ok(fs.readFileSync(path.join(tmp, 'v_효과.ass'), 'utf8').includes('0:00:01.50'), '멈춤 뒤 효과는 멈춘 만큼 늦게');
  const p = await probe(out, ctx); assert.ok(Math.abs(p.duration - 3.5) < 0.15 && p.hasAudio && p.width === 1080 && p.height === 1920);
  assert.equal(motsPlain(out), plain); assert.ok(fs.readFileSync(plain).equals(orig), '효과 전 영상은 그대로');
  await bakeMots(out, L.slice(0, 1), opt, ctx); assert.ok(fs.readFileSync(plain).equals(orig), '효과 위에 또 얹지 않아요');
  await bakeMots(out, [], opt, ctx); assert.ok(fs.readFileSync(out).equals(orig) && !fs.existsSync(plain), '모두 빼면 원래 영상');
  await bakeMots(out, L, opt, ctx); await make('blue'); assert.equal(motsPlain(out), out, '본편을 새로 그리면 그게 새 효과 전 영상');
  console.log('최종 효과(숫자·쿵·펜) 통과');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

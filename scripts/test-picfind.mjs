// 사진 찾아 넣기: 검색 결과 읽기, 안전한 주소만, AI 가 고른 사진, 출처 줄
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { FFMPEG } from '../runner/util.mjs';
import { parseBing, privateIp, sniff, readPick, wantsGif, findPics, fetchPic, grab } from '../runner/picfind.mjs';
import { picsClean, picCredits } from '../runner/ai.mjs';

const it = (murl, purl, t) => `<a class="iusc" m="${JSON.stringify({ murl, purl, turl: 'https://th.bing.com/1', t }).replace(/"/g, '&quot;')}">`;
const P = parseBing(it('https://a.com/1.jpg', 'https://www.a.com/x', 'Khabib &amp;amp; Conor') + it('https://a.com/1.jpg', 'https://a.com', 'dup') + it('https://c.alamy.com/2.jpg', 'https://alamy.com', 'stock') + it('javascript:1', 'https://a.com', 'bad'));
assert.equal(P.length, 1); assert.equal(P[0].site, 'a.com'); assert.equal(P[0].title, 'Khabib & Conor');
for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.0.1', '172.16.3.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0']) assert.ok(privateIp(ip), ip);
for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!privateIp(ip), ip);
await assert.rejects(grab('http://127.0.0.1:4777/health')); await assert.rejects(grab('http://localhost/')); await assert.rejects(grab('file:///etc/passwd')); await assert.rejects(grab('http://[::1]/'));
assert.equal(sniff(Buffer.from('<html>not a picture')), ''); assert.equal(sniff(Buffer.from('GIF89a......')), '.gif');
assert.ok(wantsGif('놀란 고양이 짤')); assert.ok(!wantsGif('하빕'));
assert.deepEqual(readPick('답: {"what":"하빕","picks":[3,3,99,"1"]}', 4), { what: '하빕', picks: [2, 0], retry: '' }); assert.equal(readPick('몰라요', 4), null);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picfind-')), J = path.join(dir, 's.jpg');
try {
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=300x200', '-frames:v', '1', J]);
  const jpg = fs.readFileSync(J), list = [1, 2, 3].map(i => ({ url: `https://a.com/${i}`, thumb: `https://t/${i}`, title: 't' + i, site: 'a.com' }));
  const ctx = { log() {}, aborted: () => false, setChild() {} }, get = async u => u.endsWith('/2') ? Buffer.from('<html>') : jpg, asked = [], words = [];
  const base = { title: '제목', ctx, get, search: async q => { words.push(q); return list; } };
  const a = await findPics({ ...base, q: '하빕', dir: path.join(dir, 'a'), ask: async p => { asked.push(p); return { out: '{"what":"하빕 누르마고메도프","picks":[2]}' }; } });
  assert.deepEqual([a.list.length, a.picks, a.list[1].title], [2, [1], 't3']);   // 못 연 후보는 빠지고 번호가 그림과 맞아요
  assert.ok(asked[0].includes('"하빕"') && fs.existsSync(path.join(dir, 'a/sheet.jpg')) && fs.existsSync(path.join(dir, 'a/1.jpg')) && !fs.existsSync(path.join(dir, 'a/2.jpg')));
  assert.ok((await fetchPic(path.join(dir, 'a'), a.list[0], get)).endsWith('full.jpg')); assert.equal(await fetchPic(path.join(dir, 'a'), list[1], get), null);
  words.length = 0; let k = 0;
  const b = await findPics({ ...base, q: '하빕', dir: path.join(dir, 'b'), ask: async () => ({ out: k++ ? '{"what":"하빕","picks":[1]}' : '{"what":"","picks":[],"retry":"Khabib Nurmagomedov"}' }) });
  assert.deepEqual([words, b.picks], [['하빕', 'Khabib Nurmagomedov'], [0]]);
  const c = await findPics({ ...base, q: '하빕', dir: path.join(dir, 'c'), ask: async () => { throw new Error('한도'); } });
  assert.equal(c.picks.length, 0); assert.ok(c.note && c.list.length === 2);   // AI 가 막히면 확인 안 된 사진을 자동으로 넣지 않아요
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

const pics = picsClean([{ f: '편집/사진/p_1.jpg', a: 2, b: 4, src: 'facts.net' }, { f: '편집/사진/p_2.jpg', a: 6, b: 7, src: 'x}{\\an8' }], 10);
assert.equal(pics[0].src, 'facts.net'); assert.ok(!('src' in pics[1]));
assert.deepEqual(picCredits([[0, 10, '채널']], pics, false).filter(x => x[2] !== '채널'), [[2, 4, '채널 · 사진: facts.net']]);
const plain = [[0, 10, '채널']]; assert.equal(picCredits(plain, [], false), plain);
console.log('사진 찾아 넣기 검사 통과');

// 네트워크 없이 한 에피소드를 끝까지 돌려 보는 검사:  node test.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { FFMPEG, probe, run } from './util.mjs';
import { parseRanges, rangeSecs, rangeSpeed } from './util.mjs';
import { pickHighlights, scoreSeries, graphicFactor, DT, GAP } from './highlights.mjs';
import { parseTracklist, planSegments, thumbErrors } from './playlist.mjs';
import { tts, voiceLines, voiceMixFilter, voiceSettings, cloneBatch, saveSample, readSample, readSamples, sampleDir, textLang, pickSample, cloneSupported, ensureUv, lineSpec, CLONE_NO } from './voice.mjs';
import { humanizeCheck, srcOnlyRule, memoCaptionPrompt } from './ai.mjs';
import { matItems, splitAnswer, CHANNEL_PROFILES, profileOf, promptFor, parseVtt, transcriptFor, parseScript, parseHook, hookFromTitle, parseLine, parseBanner, bannerFromTitle, bwSpans, buildAss, resolveLook, lookOf, LOOK_CHOICES, lookKeyOf, migrateState, srcCues, translateCues, buildSrcAss, STEP_DEFS, FX_PACKS, fxPackOf, buildFxEvents, fxVideoFilter, parseFxTimes, parseMark, chunkLine, stepLabels, clipMap, LOOK_PACK, SFX_SYNTH } from './steps.mjs';
// 옛 버전과 비교하는 검사: backup-20261118-banner 폴더가 있는 맥에서만 실행 (없으면 건너뜀)
let oldBuildAss = null;
try { ({ buildAss: oldBuildAss } = await import('./backup-20261118-banner/steps.mjs')); } catch {}
const sameAsOld = P => { if (oldBuildAss) assert.equal(buildAss(P), oldBuildAss(P)); };

const API_WANT = Number(/const API_LEVEL = (\d+)/.exec(fs.readFileSync(new URL('./server.mjs', import.meta.url), 'utf8'))[1]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-test-'));
const PORT = +(process.env.FIELDNOTE_TEST_PORT || process.env.TEST_PORT || 4790), B = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, FIELDNOTE_RUNNER_PORT: PORT, FIELDNOTE_RUNNER_DATA: path.join(tmp, 'data'), FIELDNOTE_RUNNER_HOME: path.join(tmp, 'home'), FIELDNOTE_TRASH_DIR: path.join(tmp, 'trash'), FIELDNOTE_ENGINE_STATE: path.join(tmp, 'engines.json'), ANTHROPIC_API_KEY: '' };
delete env.ANTHROPIC_API_KEY;

// ---- Codex 그림 테스트용 가짜 환경 ----
const art = path.join(tmp, 'art'), gen = path.join(tmp, 'generated'), fakeLog = path.join(tmp, 'fake-codex.log');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
for (const f of ['otter-couple-assets/C.png', 'otter-couple-assets/A.png', 'instagram-toon/set-demo/01.png', 'instagram-toon/set-demo/02.png', 'instagram-toon/style-previews/A-cute.png']) { fs.mkdirSync(path.dirname(path.join(art, f)), { recursive: true }); fs.writeFileSync(path.join(art, f), PNG); }
fs.mkdirSync(gen, { recursive: true });
const fakeBin = path.join(tmp, 'fake-codex.mjs');
fs.writeFileSync(fakeBin, `#!${process.execPath}
import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2), prompt = a[1] || '';
fs.appendFileSync(${JSON.stringify(fakeLog)}, JSON.stringify({ t0: Date.now(), args: a }) + '\\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (prompt.includes('FAKE_LOGIN')) { console.error('Error: Not logged in. Run codex login.'); process.exit(1); }
if (prompt.includes('FAKE_FAIL')) { console.error('boom: something broke'); process.exit(2); }
if (prompt.includes('FAKE_NOIMG')) { console.log('{"type":"message"}'); process.exit(0); }
if (prompt.includes('FAKE_SLOW')) { await sleep(60000); }
await sleep(prompt.includes('FAKE_TOUCH') ? 700 : 350);
const d = path.join(${JSON.stringify(gen)}, 'thread-' + process.pid); fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(d, 'exec-' + Date.now() + '.png'), Buffer.from(${JSON.stringify(PNG.toString('base64'))}, 'base64'));
fs.appendFileSync(${JSON.stringify(fakeLog)}, JSON.stringify({ t1: Date.now() }) + '\\n');
console.log('saved');
`, { mode: 0o755 });
Object.assign(env, { FIELDNOTE_CODEX_BIN: fakeBin, FIELDNOTE_GENERATED_DIR: gen, FIELDNOTE_ART_ROOT: art, FIELDNOTE_STYLES_FILE: path.join(tmp, 'styles.json'), FIELDNOTE_IMG_TIMEOUT_MS: '2500' });
let srv, ok = 0;
const check = (name, fn) => Promise.resolve().then(fn).then(() => { ok++; console.log('  통과 -', name); }, e => { console.error('  실패 -', name, '\n    ', e.message); process.exitCode = 1; throw e; });
const J = async (p, body, init = {}) => { const r = await fetch(B + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...init } : init); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { r, d }; };
const start = () => new Promise((res, rej) => { srv = spawn(process.execPath, ['server.mjs'], { cwd: path.dirname(fileURLToPath(import.meta.url)), env, stdio: ['ignore', 'pipe', 'inherit'] }); srv.stdout.on('data', d => /실행기 주소/.test(d) && res()); srv.on('error', rej); });
const stop = () => new Promise(r => { srv.once('exit', r); srv.kill('SIGTERM'); });
const ep = async () => (await J('/status')).d.episodes[0];
async function waitIdle(timeout = 120000) {
  const t0 = Date.now();
  for (;;) { await new Promise(r => setTimeout(r, 300)); const e = await ep(); if (!e.running) return e; if (Date.now() - t0 > timeout) throw new Error('시간 초과'); }
}
const step = (e, id) => e.steps.find(s => s.id === id);

// ---------- 목소리 (api 142): 순수 함수 + 가짜 복제 일꾼 ----------
async function voiceTests() {
  const sub = { speech: [{ s: 3, e: 4, en: 'nice shot', ko: '' }], ai: [[0.5, 2, '[[언더훅]] 잡고\n넘겨', ''], [2, 3, '끝', '']], mine: [[4, 5, '내 말']] };
  await check('목소리: 읽을 줄 (종류 고르기 · [[ ]] 와 줄바꿈 정리 · 같은 열쇠 · 화면에 없는 줄 빼기)', () => {
    const v = voiceSettings(null, { engine: 'clone' }, { ko: { at: 5 } }), a = voiceLines(sub, null, v);
    assert.deepEqual(a.map(l => [l.k, l.kind, l.text]), [['ai-0.5', 'ai', '언더훅 잡고 넘겨'], ['ai-2', 'ai', '끝'], ['my-4', 'my', '내 말']]);
    assert.deepEqual(voiceLines(sub, null, { ...v, kinds: { ai: false, my: false, sp: true } }).map(l => [l.k, l.lang]), [['sp-3', 'en']]);
    const b = voiceLines(sub, null, { ...v, seed: 7 }); assert.deepEqual(b.map(l => l.k), a.map(l => l.k)); assert.notEqual(b[0].hash, a[0].hash);
    assert.deepEqual(voiceLines(sub, { captions: [[0.5, 2, '언더훅 잡고\\n넘겨', '']], mine: [] }, v).map(l => l.k), ['ai-0.5']);
    assert.equal(v.seed, 1234); assert.equal(v.duck, 0.3); assert.equal(v.model, 'hq'); assert.deepEqual(v.sampleAts, { ko: 5, en: 0 });
    assert.notEqual(voiceLines(sub, null, { ...v, sampleAts: { ko: 6, en: 0 } })[0].hash, a[0].hash, '새로 녹음하면 다시');
    assert.notEqual(voiceLines(sub, null, { ...v, model: 'fast' })[0].hash, a[0].hash);
  });
  await check('목소리: 기본 엔진 (녹음 있으면 clone, 없으면 edge · 고른 엔진은 그대로 · 없어진 값은 기본)', () => {
    assert.equal(voiceSettings(null).engine, 'edge'); assert.equal(voiceSettings(null, {}, { ko: { at: 1 } }).engine, 'clone'); assert.equal(voiceSettings(null, {}, { en: { at: 1 } }).engine, 'clone');
    assert.equal(voiceSettings({ engine: 'say' }, {}, { ko: { at: 1 } }).engine, 'say');
    assert.equal(voiceSettings({ engine: 'voicebox' }, {}, { ko: { at: 1 } }).engine, 'clone'); assert.equal(voiceSettings({ engine: 'voicebox' }).engine, 'edge');
  });
  await check('목소리: 줄 언어로 녹음 고르기 (한글 → ko · 영어 → en · 하나뿐이면 그것 · 예전 설정·열쇠 그대로)', () => {
    assert.deepEqual(['안녕 takedown', 'Clean takedown!', '3-0 !', 'ㅋㅋ'].map(textLang), ['ko', 'en', 'ko', 'ko']);
    const ko = { lang: 'ko', at: 5 }, en = { lang: 'en', at: 9 };
    assert.equal(pickSample({ ko, en }, '싱글렉'), ko); assert.equal(pickSample({ ko, en }, 'Nice'), en);
    assert.equal(pickSample({ ko, en: null }, 'Nice'), ko); assert.equal(pickSample({ ko: null, en }, '싱글렉'), en); assert.equal(pickSample({ ko: null, en: null }, '가'), null);
    const s2 = { ai: [[0, 1, '싱글렉 연습', ''], [2, 3, 'Clean takedown', '']] }, both = voiceSettings(null, { engine: 'clone' }, { ko, en }), a = voiceLines(s2, null, both);
    assert.deepEqual(a.map(l => [l.lang, l.use]), [['ko', 'ko'], ['en', 'en']]);
    const newEn = voiceLines(s2, null, { ...both, sampleAts: { ko: 5, en: 10 } });
    assert.equal(newEn[0].hash, a[0].hash, 'English 를 새로 녹음해도 한국어 줄은 그대로'); assert.notEqual(newEn[1].hash, a[1].hash);
    const only = voiceLines(s2, null, { ...both, sampleAts: { ko: 5, en: 0 } }), old = voiceLines(s2, null, { ...both, sampleAts: undefined, sampleAt: 5 });
    assert.deepEqual(only.map(l => l.use), ['ko', 'ko']); assert.equal(only[0].hash, a[0].hash); assert.notEqual(only[1].hash, a[1].hash);
    assert.deepEqual(old.map(l => l.hash), only.map(l => l.hash));
    assert.deepEqual([lineSpec(both, a[1]).sampleLang, lineSpec(both, a[1]).sampleAt], ['en', 9]);
  });
  await check('목소리: 인텔 맥은 복제 대신 edge · uv 는 없을 때만 한 번 설치', async () => {
    assert.equal(cloneSupported('darwin', 'arm64'), true); assert.equal(cloneSupported('darwin', 'x64'), false); assert.equal(cloneSupported('linux', 'arm64'), false);
    assert.equal(voiceSettings(null, {}, { ko: { at: 1 } }, false).engine, 'edge'); assert.equal(voiceSettings({ engine: 'clone' }, {}, null, false).engine, 'edge');
    assert.match(CLONE_NO, /인텔.*edge-tts·맥 기본 목소리/);
    let n = 0, have = '';
    assert.equal(await ensureUv({}, { find: () => '/x/uv', install: async () => { n++; } }), '/x/uv'); assert.equal(n, 0);
    assert.equal(await ensureUv({}, { find: () => have, install: async () => { n++; have = '/y/uv'; } }), '/y/uv'); assert.equal(n, 1);
    await assert.rejects(ensureUv({}, { find: () => '', install: async () => { n++; throw new Error('인터넷 없음'); } }), /uv 를 설치하지 못했어요.*인터넷 없음/); assert.equal(n, 2);
  });
  await check('목소리: 섞기 필터 (입력 번호 · 지연 ms · 줄이기 식 · [ao] 로 끝)', () => {
    const m = voiceMixFilter([{ f: 'a.wav', s: 0.5, e: 2, dur: 1 }, { f: 'b.wav', s: 3, e: 4 }], 5, 0.25);
    assert.deepEqual(m.inputs, ['-i', 'a.wav', '-i', 'b.wav']);
    assert.match(m.chain, /\[vcx\]volume=0\.25:enable='between\(t,0\.5,1\.5\)\+between\(t,3,4\)'/);
    assert.match(m.chain, /\[5:a\].*adelay=500:all=1\[vc0\]/); assert.match(m.chain, /\[6:a\].*adelay=3000:all=1\[vc1\]/);
    assert.match(m.chain, /amix=inputs=3:duration=first:normalize=0\[ao\]$/);
    assert.deepEqual(voiceMixFilter([], 1, 0.3), { inputs: [], chain: '' });
  });
  await check('가상 시청자 100명: 시간순 · 사람은 줄기만 · 첫 3초와 끝이 없으면 다시', async () => {
    const { viewFix } = await import('./ai.mjs'), v = [{ t: 30, n: 20, why: '끝', up: '' }, { t: 2, n: 70, why: '훅', up: '얼굴 먼저' }, { t: 12, n: 75, why: '설명', up: '' }];
    assert.deepEqual(viewFix(v, 30).map(x => [x.t, x.n]), [[2, 70], [12, 70], [30, 20]]);
    assert.equal(viewFix(v.slice(0, 2), 30), null); assert.equal(viewFix(v.map(x => ({ ...x, t: x.t + 4 })), 34), null);
    assert.equal(viewFix(v, 60), null); assert.equal(viewFix(null, 30), null);
  });
  await check('AI 티 빼기 검사 · 근거 규칙', () => {
    const o = [[1, '[[언더훅]] 3점\\n넘겼어']];
    assert.equal(humanizeCheck(o, { lines: [[1, '[[언더훅]]으로 3점\\n넘겼지']] }), '');
    for (const bad of ['', '[[언더훅 3점 넘겼어', '언더훅 5점 넘겼어', '언더훅 3점 '.repeat(6)]) assert.ok(humanizeCheck(o, { lines: [[1, bad]] }), bad);
    assert.ok(humanizeCheck(o, { lines: [] }));
    const r = srcOnlyRule('메모', '/x/조사/research.md', [{ ko: '좋아' }]); assert.match(r, /research\.md/); assert.match(r, /좋아/);
    assert.ok(memoCaptionPrompt('메모', { duration: 5, cuts: [] }, 'ko', '반말', [], r).includes(r));
  });
  const vt = path.join(tmp, 'vo-unit'), out = path.join(vt, 'line.wav'), wav = path.join(vt, 'sine.wav');
  fs.mkdirSync(vt, { recursive: true });
  const sine = (f, d) => run(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=f=300:d=${d}`, '-ac', '2', '-ar', '44100', f]);
  await sine(wav, 8);
  // 가짜 복제 일꾼: 받은 job 을 적어 두고 줄마다 1초 사인파를 써요. 글에 FAIL 이 있으면 ERROR
  const stubFile = path.join(vt, 'stub.mjs'), jobsLog = path.join(vt, 'jobs.log');
  fs.writeFileSync(stubFile, `#!${process.execPath}
import fs from 'node:fs';
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.appendFileSync(${JSON.stringify(jobsLog)}, JSON.stringify(job) + '\\n');
for (const [i, x] of job.items.entries()) {
  if (x.text.includes('FAIL')) { console.log('ERROR 가짜 실패'); process.exit(1); }
  const n = 24000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let k = 0; k < n; k++) b.writeInt16LE(Math.round(8000 * Math.sin(k / 12)), 44 + k * 2);
  fs.writeFileSync(x.out, b); console.log('PROGRESS ' + (i + 1) + ' ' + job.items.length);
}
console.log('DONE');
`, { mode: 0o755 });
  const jobs = () => fs.existsSync(jobsLog) ? fs.readFileSync(jobsLog, 'utf8').trim().split('\n').map(x => JSON.parse(x)) : [];
  const keep = { py: process.env.FIELDNOTE_CLONE_PY, home: process.env.FIELDNOTE_CLONE_HOME, data: env.FIELDNOTE_RUNNER_DATA, rhome: env.FIELDNOTE_RUNNER_HOME };
  Object.assign(process.env, { FIELDNOTE_CLONE_PY: stubFile, FIELDNOTE_CLONE_HOME: path.join(vt, 'clone') });
  try {
    await check('목소리: tts 잘못된 요청 거절', async () => {
      await assert.rejects(tts({ engine: 'x', text: 'a', out }), /엔진/);
      await assert.rejects(tts({ engine: 'say', text: ' ', out, voice: 'Eddy' }), /읽을 글/);
      await assert.rejects(tts({ engine: 'say', text: 'a', out: 'rel.wav', voice: 'Eddy' }), /저장/);
      await assert.rejects(tts({ engine: 'edge', text: 'a', out, voice: 'nope' }), /edge-tts 목소리/);
      await assert.rejects(tts({ engine: 'clone', text: 'a', out }), /녹음/);
    });
    const uhome = path.join(vt, 'home');
    await check('내 목소리 저장: 24k 모노 · 30초까지 · 짧거나 글 없으면 거절', async () => {
      const short = path.join(vt, 'short.wav'), long = path.join(vt, 'long.wav'); await sine(short, 3); await sine(long, 40);
      await assert.rejects(saveSample(uhome, fs.readFileSync(short), '안녕'), /5초 넘게/);
      await assert.rejects(saveSample(uhome, fs.readFileSync(wav), ' '), /읽은 글/);
      await assert.rejects(saveSample(uhome, fs.readFileSync(wav), '가'.repeat(100)), /녹음이 글보다 짧아요/);
      await assert.rejects(saveSample(uhome, Buffer.alloc(5000, 7), '안녕'), /읽지 못/);
      assert.equal(readSample(uhome), null);
      await assert.rejects(saveSample(uhome, fs.readFileSync(wav), 'hi', 'jp'), /ko 나 en/);
      const r = await saveSample(uhome, fs.readFileSync(wav), ' 안녕  하세요 '); assert.equal(r.text, '안녕 하세요'); assert.ok(r.dur > 7.5 && r.dur < 8.5); assert.equal(r.cut, false);
      const h = fs.readFileSync(path.join(sampleDir(uhome), 'sample-ko.wav')); assert.equal(h.readUInt16LE(22), 1); assert.equal(h.readUInt32LE(24), 24000);
      const l = await saveSample(uhome, fs.readFileSync(long), '긴 글'); assert.equal(l.cut, true); assert.equal(l.dur, 30);
      assert.deepEqual(fs.readdirSync(sampleDir(uhome)).sort(), ['sample-ko.json', 'sample-ko.wav']);
    });
    await check('내 목소리 옮기기: 예전 sample.wav → 한국어 녹음 (시각·글 그대로)', async () => {
      const h = path.join(vt, 'old-home'), d = sampleDir(h); fs.mkdirSync(d, { recursive: true });
      fs.copyFileSync(wav, path.join(d, 'sample.wav')); fs.writeFileSync(path.join(d, 'sample.json'), JSON.stringify({ text: '예전 글', at: 77, dur: 8 }));
      const s = readSamples(h); assert.deepEqual([s.ko.text, s.ko.at, s.ko.lang, s.en], ['예전 글', 77, 'ko', null]);
      assert.deepEqual(fs.readdirSync(d).sort(), ['sample-ko.json', 'sample-ko.wav']); assert.equal(readSample(h).at, 77);
    });
    await check('English 녹음: 따로 저장 · 영어는 단어 빠르기로 확인', async () => {
      const h = path.join(vt, 'en-home'), script = 'Hey, it is me again, straight from the office to the wrestling room. My legs feel heavy tonight.';
      const r = await saveSample(h, fs.readFileSync(wav), script, 'en'); assert.equal(r.lang, 'en');   // 8초에 18단어: 글자 수로는 한국어 한도를 넘어요
      await assert.rejects(saveSample(h, fs.readFileSync(wav), script, 'ko'), /글보다 짧아요/);
      await assert.rejects(saveSample(h, fs.readFileSync(wav), 'go '.repeat(60), 'en'), /글보다 짧아요/);
      assert.equal(readSample(h, 'ko'), null); assert.equal(readSample(h, 'en').text, script);
    });
    await check('목소리 복제: 여러 줄을 일꾼 한 번에 (줄별 시드·저장 위치) · 실패는 짧은 말로', async () => {
      const sample = readSample(uhome), items = [{ text: '하나', out: path.join(vt, 'a.wav'), seed: 1234 }, { text: '둘', out: path.join(vt, 'b.wav'), seed: 7 }], got = [];
      await cloneBatch({ model: 'fast', sample, items }, {}, (i, r) => got.push([i, r.dur > 0.9]));
      assert.deepEqual(got, [[0, true], [1, true]]); assert.equal(jobs().length, 1);
      const j = jobs()[0]; assert.match(j.model, /0\.6B-Base/); assert.equal(j.ref_audio, sample.wav); assert.equal(j.ref_text, '긴 글'); assert.deepEqual(j.items.map(x => x.ref_audio), [sample.wav, sample.wav]);
      assert.deepEqual(j.items.map(x => [x.text, x.seed, x.out]), [['하나', 1234, items[0].out + '.raw.wav'], ['둘', 7, items[1].out + '.raw.wav']]);
      for (const x of items) { assert.ok(fs.existsSync(x.out)); assert.ok(!fs.existsSync(x.out + '.raw.wav')); }
      await assert.rejects(cloneBatch({ sample, items: [{ text: 'FAIL', out: path.join(vt, 'c.wav') }] }), /가짜 실패/);
      await saveSample(uhome, fs.readFileSync(wav), 'my English line', 'en');
      const two = readSamples(uhome), before = jobs().length;
      await cloneBatch({ samples: two, items: [{ text: '한국어 줄', out: path.join(vt, 'k.wav') }, { text: 'English line', out: path.join(vt, 'e.wav') }] });
      assert.equal(jobs().length, before + 1, '일꾼 한 번');
      assert.deepEqual(jobs().at(-1).items.map(x => [x.ref_audio, x.ref_text]), [[two.ko.wav, '긴 글'], [two.en.wav, 'my English line']]);
      assert.equal(jobs().at(-1).ref_audio, two.ko.wav);
      await assert.rejects(cloneBatch({ samples: { ko: null, en: null }, items: [{ text: '하나', out: path.join(vt, 'n.wav') }] }), /녹음/);
    });
    // 실행기 통째로: 녹음 저장 → 만들기 → 영상에 넣기 → 빼기 (Claude 없이), 롱폼 목소리
    const data = path.join(tmp, 'vo-data'), home = path.join(tmp, 'vo-home'), dir = path.join(data, 'voice-ep'), lf = path.join(home, '롱폼', 'lf1');
    fs.mkdirSync(path.join(dir, '편집'), { recursive: true }); fs.mkdirSync(path.join(lf, '목소리'), { recursive: true });
    const put = (f, o) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o)), src = path.join(dir, 'src.mp4');
    await run(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=1080x1920:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=300:d=4', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', src]);
    fs.copyFileSync(src, path.join(dir, '편집/AI1차컷.mp4'));
    put('state.json', { ep: 'voice-ep', title: '목소리 시험', channel: 'yt-wrestling', format: 'shorts', sources: [{ url: src, ranges: [] }], steps: { aisubs: { status: 'done' } } });
    put('소스.json', [{ url: src, local: true, title: 't', channel: 'c', sdrChecked: true }]);
    put('편집/AI컷.json', { duration: 4, window: [0, 4], cuts: [{ a: 0, b: 4, out: [0, 4] }] });
    put('편집/AI완성.json', { frame: { l1: '위', l2: '아래' }, capStyle: 'mat', fx: [], captions: [[0.5, 2, '안녕 [[테스트]]', '']], mine: [] });
    put('편집/AI자막.json', { speech: [], ai: [[0.5, 2, '안녕 [[테스트]]', '']], mine: [], humanized: [{ s: 0.5, before: '가', after: '나' }] });
    fs.writeFileSync(path.join(lf, 'job.json'), JSON.stringify({ created: 1, topic: '시험', voice: 'Eddy', rate: 205, style: 'classic', scenes: [{ id: 's1', part: 'hook', say: '안녕하세요', show: 'card', card: { kind: 'title', title: 't' }, clip: {} }], sources: [], done: {}, thumb: {}, tags: [], titles: [] }));
    Object.assign(env, { FIELDNOTE_RUNNER_DATA: data, FIELDNOTE_RUNNER_HOME: home, FIELDNOTE_CLONE_PY: stubFile, FIELDNOTE_CLONE_HOME: path.join(vt, 'clone-srv') });
    await start();
    const until = async f => { for (let i = 0; i < 300; i++) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 300)); } throw new Error('시간 초과'); };
    const vo = async () => (await J('/vo/ep?ep=voice-ep')).d;
    const made = () => until(async () => { const x = await vo(); return !x.job.running && x; });
    const upload = (file, text, lang) => J('/vo/sample?' + (lang ? `lang=${lang}&` : '') + 'text=' + encodeURIComponent(text), null, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: fs.readFileSync(file) });
    await check('목소리 /vo/sample: 준비 전 상태 · 짧으면 400 · 저장하면 기본 엔진이 clone', async () => {
      const s = (await J('/vo/status')).d; assert.equal(s.sample, null); assert.equal(s.clone.ok, true); assert.equal(s.clone.ready.hq, false);
      assert.equal((await vo()).settings.engine, 'edge');
      assert.equal((await J('/vo/sample')).d.ok, false); assert.equal((await J('/vo/samplefile')).r.status, 404);
      assert.equal((await J('/vo/make', { ep: 'voice-ep', engine: 'clone' })).r.status, 400, '녹음 없이');
      const short = path.join(vt, 'short.wav'), no = await upload(short, '안녕'); assert.equal(no.r.status, 400); assert.match(no.d.error, /5초 넘게/);
      assert.equal((await upload(wav, '내가 읽은 글')).r.status, 200);
      const g = (await J('/vo/sample')).d; assert.equal(g.ok, true); assert.equal(g.ko.text, '내가 읽은 글'); assert.ok(g.ko.dur > 7 && g.ko.at > 0); assert.equal(g.en, null);
      assert.equal((await J('/vo/samplefile?lang=en')).r.status, 404); assert.equal((await J('/vo/samplefile?lang=xx')).r.status, 404);
      assert.equal((await J('/vo/samplefile')).r.headers.get('content-type'), 'audio/wav');
      assert.equal((await vo()).settings.engine, 'clone');
      await J('/vo/prepare', { model: 'hq' });
      await until(async () => { const x = (await J('/vo/status')).d.clone; return !x.preparing && x.ready.hq; });
    });
    await check('목소리 /vo: 만들기 → 다시(새 시드) → 영상에 넣기 → 빼기 → 새로 녹음하면 다시 만들기', async () => {
      let d = await vo(); assert.equal(d.lines.length, 1); assert.equal(d.lines[0].ok, false); assert.equal(d.humanized.length, 1);
      assert.equal((await J('/vo/apply', { ep: 'voice-ep', on: true })).r.status, 409);
      assert.equal((await J('/vo/make', { ep: 'voice-ep' })).d.total, 1);
      d = await made(); assert.equal(d.job.error, ''); assert.equal(d.lines[0].ok, true); assert.ok(fs.existsSync(path.join(dir, d.lines[0].f)));
      assert.equal(jobs().at(-1).items[0].seed, 1234);
      const first = d.lines[0].f;
      await J('/vo/make', { ep: 'voice-ep', only: [d.lines[0].k], reseed: true });
      d = await made(); assert.notEqual(d.lines[0].f, first); assert.notEqual(d.lines[0].seed, 1234); assert.equal(d.lines[0].ok, true);
      assert.equal(jobs().at(-1).items[0].seed, d.lines[0].seed);
      for (const on of [true, false]) {
        const a = await J('/vo/apply', { ep: 'voice-ep', on }); assert.equal(a.r.status, 200, JSON.stringify(a.d));
        await until(async () => !(await J('/status')).d.episodes[0].running);
        const e = (await J('/status')).d.episodes[0], log = fs.readFileSync(path.join(dir, '로그/aisubs.log'), 'utf8');
        assert.equal(e.steps.find(x => x.id === 'aisubs').status, 'done', log);
        assert.match(log, on ? /목소리 1줄 \(원래 소리 30%/ : /목소리를 빼고/); assert.equal((await vo()).on, on);
        assert.equal((await probe(path.join(dir, '편집/AI완성.mp4'))).hasAudio, true);
      }
      await upload(wav, '새로 읽은 글'); assert.equal((await vo()).lines[0].ok, false);
    });
    await check('목소리 /vo: 두 녹음 → 줄 언어대로 한 번에 읽기', async () => {
      assert.equal((await upload(wav, 'new English script', 'en')).r.status, 200);
      const g = (await J('/vo/sample')).d; assert.deepEqual([g.ko.text, g.en.text], ['새로 읽은 글', 'new English script']);
      assert.equal((await J('/vo/samplefile?lang=en')).r.headers.get('content-type'), 'audio/wav');
      assert.equal((await J('/vo/status')).d.samples.en.text, 'new English script');
      const two = [[0.5, 2, '안녕 [[테스트]]', ''], [2.2, 3.5, 'Clean takedown', '']];
      put('편집/AI완성.json', { frame: { l1: '위', l2: '아래' }, capStyle: 'mat', fx: [], captions: two, mine: [] });
      put('편집/AI자막.json', { speech: [], ai: two, mine: [] });
      const before = jobs().length;
      assert.equal((await J('/vo/make', { ep: 'voice-ep', engine: 'clone' })).r.status, 200);
      const d = await made(); assert.equal(d.job.error, ''); assert.deepEqual(d.lines.map(l => [l.use, l.ok]), [['ko', true], ['en', true]]);
      assert.equal(jobs().length, before + 1);
      assert.deepEqual(jobs().at(-1).items.map(x => [path.basename(x.ref_audio), x.ref_text]), [['sample-ko.wav', '새로 읽은 글'], ['sample-en.wav', 'new English script']]);
    });
    await check('롱폼 목소리: 내 목소리 엔진으로 장면 읽기', async () => {
      const r = await J('/lf/lf1/run', { step: 'voice', engine: 'clone', cloneModel: 'fast', seed: 5 }); assert.equal(r.r.status, 200, JSON.stringify(r.d));
      const d = await until(async () => { const x = (await J('/lf/lf1')).d; return x.run?.status !== 'running' && x; });
      assert.equal(d.run.status, 'done', d.run.msg); assert.match(d.scenes[0].vf, /\.wav$/);
      assert.equal(jobs().at(-1).items[0].seed, 5); assert.equal(jobs().at(-1).items[0].ref_text, '새로 읽은 글');
    });
    await stop();
  } finally {
    Object.assign(env, { FIELDNOTE_RUNNER_DATA: keep.data, FIELDNOTE_RUNNER_HOME: keep.rhome }); delete env.FIELDNOTE_CLONE_PY; delete env.FIELDNOTE_CLONE_HOME;
    for (const [k, v] of [['FIELDNOTE_CLONE_PY', keep.py], ['FIELDNOTE_CLONE_HOME', keep.home]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}


try {
  await voiceTests();
  await start();

  // ---- 채널별 설정 (네트워크·ffmpeg 필요 없음) ----
  const fakeE = (channel, extra = {}) => ({ s: { title: '제목', note: '', format: 'shorts', channel, ...extra } });
  const prompt = (E, info = [{ title: 'T', channel: 'C' }]) => promptFor(E, info, [{ duration: 12 }], 12);
  await check('내 동그라미: 원본 시각으로 저장 → 슬로우를 빼서 컷 시간이 바뀌어도 같은 장면으로 옮겨요', async () => {
    const { ringsToSrc, ringsFromSrc } = await import('./ai.mjs');
    const withSlow = { duration: 12, cuts: [{ a: 10, b: 11, speed: 1, role: 'intro', out: [0, 1] }, { a: 2, b: 6, speed: 1, role: 'main', out: [1, 5] }, { a: 4, b: 6, speed: 0.5, role: 'slow', out: [5, 9] }, { a: 8, b: 11, speed: 1, role: 'outro', out: [9, 12] }] };
    const fx = [[0.2, 0.8, { type: 'label', k: 'x' }], [3, 4.5, { type: 'ring', px: 500, py: 900, r: 0.12, t: '허리 감기' }], [6, 7, { type: 'ring', x: 0.4, y: 0.4, r: 0.1, t: '슬로우 속' }]];
    const saved = ringsToSrc(fx, withSlow);
    assert.equal(saved.length, 2); assert.equal(saved[0].sa, 4); assert.equal(saved[1].sa, 4.5); assert.equal(saved[1].slow, true);
    const noSlow = { duration: 8, cuts: [{ a: 10, b: 11, speed: 1, role: 'intro', out: [0, 1] }, { a: 2, b: 6, speed: 1, role: 'main', out: [1, 5] }, { a: 8, b: 11, speed: 1, role: 'outro', out: [5, 8] }] };
    const back = ringsFromSrc(saved, noSlow);
    assert.equal(back.length, 2); assert.deepEqual(back[0].slice(0, 2), [3, 4.5]); assert.equal(back[0][2].t, '허리 감기'); assert.equal(back[0][2].px, 500);
    assert.deepEqual(back[1].slice(0, 2), [3.5, 4.5], '슬로우가 없어지면 본 장면의 같은 순간으로');
    assert.deepEqual(ringsFromSrc(saved, withSlow).map(x => x.slice(0, 2)), [[3, 4.5], [6, 7]], '컷이 그대로면 시간도 그대로');
    assert.deepEqual(ringsFromSrc([{ sa: 30, sb: 31, len: 1, role: 'main', f: { type: 'ring' } }], noSlow), [], '새 컷에 없는 장면은 빼요');
  });
  await check('영어판: 한글 글자만 모으고 바꾸기 · 한국어 파일은 그대로 두고 영어판/ 으로만 쓰기', async () => {
    const { enCollect, enReplace, enCaptions, enEpisode } = await import('./ai.mjs');
    const fin = { frame: { l1: '[[더블렉]] 한 방', l2: 'WOW' }, capFont: '지마켓', captions: [[0, 1, '이게 진짜', 'This is real', null], [1, 2, '두 번째', '', { look: '노랑' }]], fx: [[0, 1, { type: 'label', t: '역전!', f: '편집/사진/a.jpg' }]] };
    const caps = enCaptions(fin.captions);
    assert.deepEqual(caps[0].slice(0, 4), [0, 1, 'This is real', '']);
    const texts = enCollect({ ...fin, captions: caps });
    assert.deepEqual(texts.sort(), ['[[더블렉]] 한 방', '두 번째', '역전!'].sort());
    const out = enReplace({ ...fin, captions: caps }, new Map([['[[더블렉]] 한 방', '[[Double leg]] KO'], ['두 번째', 'Second'], ['역전!', 'COMEBACK!']]));
    assert.equal(out.frame.l1, '[[Double leg]] KO'); assert.equal(out.capFont, '지마켓'); assert.equal(out.captions[1][2], 'Second');
    assert.equal(out.captions[1][4].look, '노랑'); assert.equal(out.fx[0][2].t, 'COMEBACK!'); assert.equal(out.fx[0][2].f, '편집/사진/a.jpg');
    const E = { dir: '/ep', p: (...a) => path.join('/ep', ...a), s: { steps: { aibrand: { status: 'done' } } } }, E2 = enEpisode(E);
    assert.equal(E2.p('편집/AI완성.mp4'), '/ep/영어판/편집/AI완성.mp4'); assert.equal(E2.p('편집', 'AI최종.mp4'), '/ep/영어판/편집/AI최종.mp4');
    assert.equal(E2.p('편집/진행_aibrand.json'), '/ep/영어판/편집/진행_aibrand.json');
    assert.equal(E2.p('편집/AI1차컷.mp4'), '/ep/편집/AI1차컷.mp4'); assert.equal(E2.p('조사/research.md'), '/ep/조사/research.md');
    E2.s.brandText = { x: 1 }; E2.s.steps.aibrand.status = 'todo';
    assert.equal(E.s.brandText, undefined); assert.equal(E.s.steps.aibrand.status, 'done', '한국어 에피소드 상태는 그대로');
  });
  await check('채널 설정: 채널이 없거나 모르면 레슬링', () => {
    assert.equal(profileOf(fakeE(undefined)), CHANNEL_PROFILES['yt-wrestling']);
    assert.equal(profileOf(fakeE('nope')), CHANNEL_PROFILES['yt-wrestling']);
    assert.equal(profileOf({ s: {} }), CHANNEL_PROFILES['yt-wrestling']);
    const p = prompt(fakeE(''));
    assert.match(p, /30대 직장인 생활체육 레슬러/); assert.doesNotMatch(p, /한국어로만|채널 목소리|영상 속 실제 발언/);
    assert.match(p, /5\. 번호, 따옴표, 머리말/);  // 규칙은 예전처럼 5개
  });
  await check('채널 설정: 기독교 프롬프트 = 한국어만 + 충실한 번역 + 목소리', () => {
    const info = [{ title: 'Debate', channel: 'Liberty Hangout', transcript: [{ range: '0:10-0:20', text: 'God is love and truth.' }] }];
    const p = prompt(fakeE('yt-christian', { voice: '차분하고 단단하게' }), info);
    assert.match(p, /기독교 해설/); assert.match(p, /모두 한국어로만/); assert.match(p, /그는 ~라고 말해요/);
    assert.match(p, /영상에 없는 발언을 지어내지 마/); assert.match(p, /교단의 공식 판단과 내 의견/);
    assert.match(p, /25자 이내/); assert.match(p, /채널 목소리: 차분하고 단단하게/);
    assert.match(p, /영상 속 실제 발언 \(영어 자동 자막, 오류가 있을 수 있음\):\n\[소스 1 · 0:10-0:20\] God is love/);
    assert.match(p, /한국어로 충실하게 옮겨/); assert.doesNotMatch(p, /레슬링/);
    assert.doesNotMatch(prompt(fakeE('yt-christian')), /영상 속 실제 발언/);  // 자막이 없으면 블록 없음
  });
  await check('채널 설정: 자막은 약 3000자까지만', () => {
    const info = [{ title: 'T', channel: 'C', transcript: [{ range: '0:00-0:15', text: 'word '.repeat(2000) }] }];
    const p = prompt(fakeE('yt-politics'), info), blk = p.split('오류가 있을 수 있음):\n')[1].split('\n\n규칙')[0];
    assert.ok(blk.length <= 3000, String(blk.length));
  });
  await check('VTT: 구간 글만 뽑고, 자동자막이 되풀이하는 줄은 한 번만', () => {
    const vtt = `WEBVTT\nKind: captions\nLanguage: en\n\n00:00:01.000 --> 00:00:03.000 align:start position:0%\nHello and <00:00:01.500><c>welcome</c><c> everyone</c>\n\n00:00:03.000 --> 00:00:03.010 align:start position:0%\nHello and welcome everyone\n \n\n00:00:03.010 --> 00:00:05.000 align:start position:0%\nHello and welcome everyone\ntoday we talk &amp; pray\n\n00:00:05.000 --> 00:00:05.010 align:start position:0%\ntoday we talk &amp; pray\n \n\n00:00:05.010 --> 00:00:08.000 align:start position:0%\ntoday we talk &amp; pray\nabout grace\n\n00:00:20.000 --> 00:00:22.000\nfar away line\n`;
    const cues = parseVtt(vtt);
    assert.deepEqual(cues.map(c => c.text), ['Hello and welcome everyone', 'today we talk & pray', 'about grace', 'far away line']);
    const tr = transcriptFor(cues, ['0:02-0:05', '0:19-0:21']);
    assert.deepEqual(tr, [{ range: '0:02-0:05', text: 'Hello and welcome everyone today we talk & pray' }, { range: '0:19-0:21', text: 'far away line' }]);
    assert.deepEqual(parseVtt(''), []);
  });
  await check('채널 설정: 채널마다 태그·고지문이 달라요', () => {
    const w = CHANNEL_PROFILES['yt-wrestling'], c = CHANNEL_PROFILES['yt-christian'], pol = CHANNEL_PROFILES['yt-politics'];
    assert.deepEqual(w.tags, ['레슬링', '주짓수', 'MMA']); assert.match(w.disclaimer, /^경기 장면은 해설·분석 목적으로/);
    assert.deepEqual(c.tags, ['기독교', '성경', '신앙', '변증']); assert.match(c.disclaimer, /영어 발언은 한국어로 옮겨/);
    assert.deepEqual(pol.tags, ['정치', '이민', '시사']);
    assert.ok(!w.transcript && c.transcript && pol.transcript);
  });
  // ---- 배너 룩 (네트워크·ffmpeg 필요 없음) ----
  await check('배너 룩: 줄 읽기 (배너·나레이션·영어·강조)', () => {
    const txt = '# 제목\n> 배너: 고통 속의 질문 / 답은 있다\n> 메모: x\n\n나레이션: 미국의 *목사* 팀 켈러예요\nN: 둘째 소개\n1. 고통에도 *의미*가 있어요 | Suffering has *meaning*.\n그냥 한국어만\n';
    assert.deepEqual(parseBanner(txt), { small: '고통 속의 질문', big: '답은 있다', raw: '고통 속의 질문 / 답은 있다' });
    assert.equal(parseBanner('> 배너: 한 줄만').big, '한 줄만'); assert.equal(parseBanner('아무것도 없음'), null);
    const raw = parseScript(txt); assert.equal(raw.length, 4);  // '>' 줄은 대사가 아니에요
    const L = raw.map(parseLine);
    assert.deepEqual(L.map(l => l.narr), [true, true, false, false]);
    assert.equal(L[0].text, '미국의 목사 팀 켈러예요'); assert.equal(L[0].ko, '미국의 *목사* 팀 켈러예요');
    assert.equal(L[2].text, '고통에도 의미가 있어요'); assert.equal(L[2].en, 'Suffering has *meaning*.');
    assert.equal(L[3].text, '그냥 한국어만'); assert.equal(L[3].en, '');
    assert.ok(L.every(l => !l.text.includes('*') && !l.text.includes('|')));
    assert.deepEqual(parseLine('별표 없는 평범한 줄'), { narr: false, ko: '별표 없는 평범한 줄', en: '', text: '별표 없는 평범한 줄' });
    assert.deepEqual(bwSpans([{ narr: true, start: 0, end: 2 }, { narr: true, start: 2, end: 4 }, { narr: false, start: 4, end: 6 }, { narr: true, start: 6, end: 7 }]), [[0, 4], [6, 7]]);
  });
  await check('배너 룩: 제목으로 배너 대신 만들기', () => {
    assert.deepEqual(bannerFromTitle("'신이 있다면 왜 고통이 있나' 캠퍼스에서 들은 한 가지 답"), { small: '신이 있다면 왜 고통이 있나', big: '캠퍼스에서 들은 한 가지 답' });
    assert.deepEqual(bannerFromTitle('한단어'), { small: '', big: '한단어' });
    assert.ok([...bannerFromTitle('가나다 '.repeat(20)).big].length <= 16);
  });
  const plan = look => ({ title: 'T 제목', width: 1080, height: 1920, total: 12, ...(look ? { look: resolveLook(look), banner: { small: '작은 줄', big: '큰 줄' } } : {}),
    lines: [{ i: 0, text: '소개해요', ko: '*소개*해요', en: '', narr: true, start: 0, end: 4, clip: 0 }, { i: 1, text: '고통에도 의미가 있죠', ko: '고통에도 *의미*가 있죠', en: 'Suffering has *meaning*.', narr: false, start: 4, end: 12, clip: 0 }] });
  await check('배너 룩: 크리스천 ASS = 배너·민트·영어 줄·띠', () => {
    const a = buildAss(plan(CHANNEL_PROFILES['yt-christian'].look));
    assert.match(a, /Style: BanB,.*,&H00C0E03D,/); assert.match(a, /Dialogue: 2,[^\n]*,BanS,[^\n]*작은 줄/); assert.match(a, /Dialogue: 2,[^\n]*,BanB,[^\n]*큰 줄/);
    assert.match(a, /,Bar,,0,0,0,,\{\\p1\\pos\(0,0\)\\bord0\\shad0\}m 460 207 l 620 207/);
    assert.match(a, /,Narr,[^\n]*\{\\c&HC0E03D&\}소개\{\\c&HFFFFFF&\}해요/);
    assert.match(a, /,Sub,[^\n]*고통에도 \{\\c&HC0E03D&\}의미\{\\c&HFFFFFF&\}가 있죠\\N\{\\fs52[^\n]*Suffering has \{\\c&HC0E03D&\}meaning\{\\c&HFFFFFF&\}\./);
    assert.ok(!a.includes('*') && !a.includes('Style: Title'));  // 제목 카드 없음
  });
  await check('자막 상자(subBox): 켜면 한국어+영어 한 상자 + 나레이션 상자, 끄면 없음', () => {
    const L0 = CHANNEL_PROFILES['yt-christian'].look, count = a => (a.match(/\\1a&H1A&/g) || []).length;
    const on = buildAss(plan(L0)), off = buildAss(plan({ ...L0, subBox: false }));
    assert.equal(count(on), 2);  // 나레이션 1 + (한국어·영어 묶음) 1
    assert.match(on, /Dialogue: 0,0:00:04\.00,0:00:12\.00,Bar,[^\n]*\\1c&H331B0E&\\1a&H1A&\}m /);   // 남색 #0E1B33, 투명도 20%
    assert.match(on, /Dialogue: 1,0:00:04\.00,0:00:12\.00,Sub,/); assert.match(on, /m 4\d\d \d+ l 6\d\d /);  // 화면 가운데 860px 이상
    assert.equal(count(off), 0); assert.match(off, /Dialogue: 0,0:00:04\.00,0:00:12\.00,Sub,/);
    const pl = P => buildAss({ ...P, hook: { text: '훅', dur: 1 }, bw: [] }), pp = look => plan(look).lines && ({ ...plan(look), lines: plan(look).lines.map(l => ({ ...l, narr: false, punch: false })) });
    const PL = CHANNEL_PROFILES['yt-politics'].look;
    assert.equal(count(pl(pp(PL))), 0); assert.equal(count(pl(pp({ ...PL, subBox: true }))), 2);  // 펀치 룩은 기본 꺼짐, 켤 수도 있어요
  });
  await check('배너 룩: 다른 채널·롱폼·look 없는 계획은 예전과 똑같은 ASS', () => {
    for (const P of [plan(null), { ...plan(null), lines: plan(null).lines.map(({ i, text, start, end, clip }) => ({ i, text, start, end, clip })) }, { ...plan(CHANNEL_PROFILES['yt-christian'].look), width: 1920, height: 1080 }]) sameAsOld(P);
    assert.ok(!CHANNEL_PROFILES['yt-wrestling'].look); assert.equal(CHANNEL_PROFILES['yt-politics'].look.kind, 'punch');
    assert.equal(lookOf(fakeE('yt-wrestling')), null); assert.equal(lookOf(fakeE('yt-politics', { format: 'long' })), null);
    assert.equal(lookOf(fakeE('yt-christian', { format: 'long' })), null); assert.equal(lookOf(fakeE('yt-christian')).accent, '#3DE0C0');
  });
  await check('배너 룩: 크리스천 쇼츠 프롬프트에 형식 안내 (롱폼·다른 채널엔 없음)', () => {
    const p = prompt(fakeE('yt-christian'));
    assert.match(p, /이펙트 단계에서 영상 제목으로/); assert.match(p, /나레이션: /); assert.match(p, /한국어 \| English original/); assert.match(p, /\*별표\*/);
    assert.doesNotMatch(prompt(fakeE('yt-christian', { format: 'long' })), /배너/); assert.doesNotMatch(prompt(fakeE('yt-politics')), /배너/); assert.doesNotMatch(prompt(fakeE('')), /배너/);
  });
  await check('펀치 룩: 훅·! 펀치·강조 읽기 + ASS (영어 줄 없음, 배너 없음)', () => {
    const txt = '> 훅: 런던 거리의 위협\n이 *정책*, 정말 괜찮을까요?\n!그 순간!\n영어 | 줄은 그냥 한국어\n';
    assert.equal(parseHook(txt).text, '런던 거리의 위협'); assert.equal(parseHook('없음'), null);
    assert.equal(hookFromTitle("“If You Blaspheme the Prophet Muhammad, We’ll Beat You Up!”").text, 'If You Blaspheme');
    const L = parseScript(txt).map(l => parseLine(l, 'punch'));
    assert.equal(L.length, 3); assert.deepEqual(L.map(l => l.punch), [false, true, false]);
    assert.equal(L[0].text, '이 정책, 정말 괜찮을까요?'); assert.equal(L[1].text, '그 순간!'); assert.equal(L[2].en, ''); assert.equal(L[2].text, '영어 | 줄은 그냥 한국어');
    const P = { title: 'T', width: 1080, height: 1920, total: 10, look: resolveLook(CHANNEL_PROFILES['yt-politics'].look), hook: { text: '런던 거리의 위협', dur: 1.3 }, bw: [],
      lines: L.map((l, i) => ({ i, text: l.text, ko: l.ko, en: '', narr: false, punch: l.punch, start: i * 3, end: i * 3 + 3, clip: 0 })) };
    const a = buildAss(P);
    assert.match(a, /,Hook,[^\n]*런던 거리의/); assert.match(a, /Style: Hook,.*,&H0000D4FF,/);   // #FFD400 → &HBBGGRR
    assert.match(a, /Dialogue: 0,0:00:01\.30,0:00:03\.00,Cap,[^\n]*이 \{\\c&H00D4FF&\}정책\{\\c&HFFFFFF&\},/);  // 훅 동안은 자막 쉼
    assert.match(a, /,Punch,[^\n]*\\frz-4\\fscx130\\fscy130\\t\(0,120,\\fscx100\\fscy100\)\}그 순간!/);
    assert.match(a, /,WM,[^\n]*\\alpha&H40&\}FIELDNOTE/); assert.ok(!a.includes('Style: Bar') && !a.includes('Style: Title') && !a.includes('*'));
  });
  await check('펀치 룩: 레슬링은 예전과 똑같고, 정치 쇼츠 프롬프트에만 훅 안내', () => {
    const P = { title: 'T', width: 1080, height: 1920, total: 10, lines: [{ i: 0, text: '가나다', start: 0, end: 5, clip: 0 }] };
    sameAsOld(P);
    const p = prompt(fakeE('yt-politics'));
    assert.match(p, /이펙트 단계에서 영상 제목으로/); assert.match(p, /"!" 를 붙여/); assert.match(p, /집단으로 조롱하거나 비하하지 마/); assert.match(p, /모두 한국어로만/); assert.doesNotMatch(p, /English/);
    assert.doesNotMatch(prompt(fakeE('yt-politics', { format: 'long' })), /훅/); assert.doesNotMatch(prompt(fakeE('yt-wrestling')), /훅/);
  });
  // 합성 소스: 10초 가로 영상 + 소리
  const src = path.join(tmp, 'source.mp4');
  await run(FFMPEG, ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', src]);
  // 소스 옆 자막 파일 (자막 자동화가 읽어요): 소스 2~4초 / 4.5~5초 / 7.5~9초
  fs.writeFileSync(path.join(tmp, 'source.vtt'), 'WEBVTT\n\n00:00:02.000 --> 00:00:04.000\nGod is love\n\n00:00:04.500 --> 00:00:05.000\nTruth\n\n00:00:07.500 --> 00:00:09.000\nBeyond\n\n00:00:09.200 --> 00:00:09.900\n[Music]\n');
  // 합성 음악
  fs.mkdirSync(path.join(tmp, 'home/소리/BGM'), { recursive: true });
  await run(FFMPEG, ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=5', path.join(tmp, 'home/소리/BGM/test-bgm.mp3')]);

  await check('매트 스토리 룩: 슬로우 구간 x0.5 · [태그]/[점수] 줄 · ASS (제목 2줄·출처·SLOW / 자막·태그·도장)', () => {
    assert.deepEqual(parseRanges('0:30-0:42, 1:05-1:09x0.5 2:00-2:04*0.4'), ['0:30-0:42', '1:05-1:09x0.5', '2:00-2:04x0.4']);
    assert.deepEqual(rangeSecs('1:05-1:09x0.5'), [65, 69]); assert.equal(rangeSpeed('1:05-1:09x0.5'), 0.5); assert.equal(rangeSpeed('0:30-0:42'), 1);
    assert.throws(() => parseRanges('0:30-0:34x2'), /0.25~1/);
    assert.deepEqual(parseRanges('전체'), ['전체']); assert.deepEqual(rangeSecs('전체'), [0, Infinity]); assert.throws(() => parseRanges('전체, 0:01-0:03'), /혼자만/);
    const it = matItems(['[태그] 로페스 (쿠바) / 2016 리우', '첫 *자막*', '[점수] 4 : 0 / 쿠바 4 : 터키 0', '둘째']);
    assert.equal(it.length, 2); assert.deepEqual(it[0].tag, { main: '로페스 (쿠바)', sub: '2016 리우' }); assert.equal(it[0].text, '첫 자막'); assert.equal(it[1].stamp.main, '4 : 0');
    assert.deepEqual(splitAnswer('```\n구간: 0:01-0:05x0.5\n> 배너: a / b\n줄\n```'), { ranges: '0:01-0:05x0.5', text: '> 배너: a / b\n줄' });
    const P = { width: 1080, height: 1920, total: 10, look: resolveLook(CHANNEL_PROFILES['yt-mat'].look), banner: { small: '위 줄', big: '아랫줄 ㄷㄷ' }, credit: 'UWW',
      clips: [{ start: 0, duration: 4 }, { start: 4, duration: 6, speed: 0.5 }], lines: [{ start: 0, end: 5, text: '첫 자막', ko: '첫 *자막*', tag: { main: '로페스', sub: '리우' } }, { start: 5, end: 10, text: '둘째', ko: '둘째', stamp: { main: 'FALL', sub: '폴승' } }] };
    const fx = buildAss(P, 'fx'), ln = buildAss(P, 'lines');
    { const src = fs.readFileSync(new URL('./ai.mjs', import.meta.url), 'utf8'); const cr = src.match(/'Credit', [^;]*(?:영상|\$\{cred\}):/g) || []; assert.ok(cr.length >= 5); for (const c of cr) assert.doesNotMatch(c.replace(/pos\(\d+,18[5-9]\d\)/g, ''), /pos\(/, '출처 줄은 모든 스타일에서 맨 아래(y≥1850): ' + c); }
    assert.match(fx, /위 줄/); assert.match(fx, /아랫줄 ㄷㄷ/); assert.match(fx, /\\an2\\pos\(\d+,1890\)\}[^\n]*영상: /);   // 출처는 항상 맨 아래 assert.match(fx, /SLOW 0\.5x/); assert.match(fx, /만두귀/); assert.doesNotMatch(fx, /첫 /);   // 워터마크 = 채널 이름 (MAT STORY → 만두귀 김대리)
    assert.match(ln, /Cap,,0,0,0,,.*첫 /); assert.match(ln, /Tag,,.*로페스/); assert.match(ln, /Stamp,,.*FALL/); assert.doesNotMatch(ln, /SLOW/);
    assert.match(promptFor({ s: { title: 'T', note: '', format: 'shorts', channel: 'yt-wrestling', look: 'yt-mat' } }, [{ title: 'T', channel: 'C' }], [{ duration: 30 }], 30), /> 배너[\s\S]*\[태그\][\s\S]*\[점수\]/);
  });
  await check('CORS: 허용 사이트 + 사설망 헤더', async () => {
    const r = await fetch(B + '/status', { method: 'OPTIONS', headers: { Origin: 'https://digitalstudio-eight.vercel.app', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' } });
    assert.equal(r.status, 204); assert.equal(r.headers.get('access-control-allow-origin'), 'https://digitalstudio-eight.vercel.app'); assert.equal(r.headers.get('access-control-allow-private-network'), 'true');
    const bad = await fetch(B + '/status', { headers: { Origin: 'https://evil.example' } }); assert.equal(bad.status, 403);
    const loc = await fetch(B + '/status', { headers: { Origin: 'http://localhost:5178' } }); assert.equal(loc.headers.get('access-control-allow-origin'), 'http://localhost:5178');
  });
  await check('잘못된 구간(3분 초과)은 거절', async () => { const { r, d } = await J('/episodes', { title: 'x', url: src, ranges: '0:00-3:01' }); assert.equal(r.status, 400); assert.match(d.error, /180초/); });

  let E;
  await check('에피소드 만들기', async () => {
    const { r, d } = await J('/episodes', { title: '테스트: 그레코로만 던지기?', note: '허리 던지기 한 장면\n상대 균형을 먼저 무너뜨린다', url: src, ranges: '0:01-0:07, 0:03-0:08', ideaId: 'idea-1' });
    assert.equal(r.status, 200); E = d.ep; assert.ok(E);
    const e = await ep(); assert.equal(e.ideaId, 'idea-1'); assert.deepEqual(e.sources[0].ranges, ['0:01-0:07', '0:03-0:08']);
    assert.deepEqual(e.steps.map(s => s.id), ['research', 'download', 'clip', 'plan', 'rough', 'subs', 'fx', 'script', 'mix', 'upload', 'aidraft', 'aicut', 'aistyle', 'aisubs', 'aibrand', 'aien', 'aithumb', 'aicheck', 'aiupload']);
    assert.equal(e.look, ''); assert.equal(e.lookUsed, 'yt-wrestling');
    assert.ok(step(e, 'script').gate); assert.equal(e.gate, false);
  });
  await check('/runall: 소스확인 → 받기 → 자르기 → 계획 → 가편집 → 자막 → 이펙트 → 대본(게이트)', async () => {
    const { d } = await J('/runall', { ep: E }); assert.equal(d.from, 'research');
    const e = await waitIdle();
    for (const id of ['research', 'download', 'clip', 'plan', 'rough', 'subs', 'fx', 'script']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    assert.equal(e.gate, true); assert.equal(step(e, 'mix').status, 'todo');
    assert.equal(step(e, 'clip').outputs.filter(o => o.exists).length, 2);
    assert.ok(!step(e, 'subs').outputs[0].exists, '자막 넣기는 꺼 둠'); assert.ok(step(e, 'fx').outputs[0].exists);
    assert.ok(step(e, 'script').outputs[0].exists);
    assert.ok(fs.existsSync(path.join(tmp, 'data', E, '편집/대본-요청.txt')));
    const pr = await probe(path.join(tmp, 'data', E, '편집/완성본.mp4'));
    assert.equal(pr.width, 1080); assert.equal(pr.height, 1920); assert.ok(pr.hasAudio); assert.ok(Math.abs(pr.duration - 11) < 0.3, '길이 ' + pr.duration);
    const P = JSON.parse(fs.readFileSync(path.join(tmp, 'data', E, '편집/편집계획.json'), 'utf8'));
    assert.deepEqual(P.lines, []); assert.equal(P.clips.length, 2); assert.equal(P.clips[0].range, '0:01-0:07'); assert.equal(P.clips[1].si, 0); assert.equal(P.clips[1].a, 3); assert.equal(P.srcSubs, false);
  });
  await check('GET /draft: transcript 배열 (소스 옆 VTT 의 쓰는 구간 글)', async () => {
    const { d } = await J('/draft?ep=' + encodeURIComponent(E));
    assert.ok(Array.isArray(d.transcript)); assert.ok(d.transcript.length >= 1);
    assert.match(d.transcript.map(t => t.text).join(' '), /God is love/); assert.ok(d.transcript.every(t => t.range && t.text));
  });
  await check('자막: 소스 자막을 편집 시간으로 옮기는 계산은 그대로, 입히기는 꺼 둠 ([Music] 같은 줄은 뺌)', async () => {
    const P = JSON.parse(fs.readFileSync(path.join(tmp, 'data', E, '편집/편집계획.json'), 'utf8')), info = JSON.parse(fs.readFileSync(path.join(tmp, 'data', E, '소스.json'), 'utf8'));
    const fakeEp = { p: (...a) => path.join(tmp, 'data', E, ...a), s: { sources: [{ url: src, ranges: ['0:01-0:07', '0:03-0:08'] }] } };
    const cues = srcCues(fakeEp, P, info);
    const want = [[1, 3, 'God is love'], [3.5, 4, 'Truth'], [6, 7, 'God is love'], [7.5, 8, 'Truth'], [10.5, 11, 'Beyond']];   // 클립 길이는 프레임 단위라 0.1초까지 차이 허용
    assert.equal(cues.length, want.length); cues.forEach((c, i) => { assert.equal(c.en, want[i][2]); assert.ok(Math.abs(c.start - want[i][0]) < 0.1 && Math.abs(c.end - want[i][1]) < 0.1, JSON.stringify([c.start, c.end, want[i]])); });
    assert.ok(!fs.existsSync(path.join(tmp, 'data', E, '편집/원본자막.ass')));
    const log = fs.readFileSync(path.join(tmp, 'data', E, '로그/subs.log'), 'utf8'); assert.match(log, /자막 넣기는 꺼 두었어요/);
  });
  await check('/runall, /continue: 게이트 중에는 막고, 빈 양식 대본은 거절', async () => {
    assert.equal((await J('/runall', { ep: E })).r.status, 400);
    const c = await J('/continue', { ep: E }); assert.equal(c.r.status, 400); assert.match(c.d.error, /여기에 대사/);
  });
  await check('GET/POST /script: 요청문 읽기, 번호·따옴표 정리, 빈/양식/너무 긴 대본 거절', async () => {
    const g = await J('/script?ep=' + encodeURIComponent(E)); assert.equal(g.r.status, 200);
    assert.equal(g.d.hasPlaceholder, true); assert.equal(g.d.ai, false); assert.deepEqual(g.d.lines, []); assert.match(g.d.request, /대사/);
    for (const text of ['', '# 제목\n> 메모\n\n', '첫 줄\n[여기에 대사]\n셋째']) { const r = await J('/script', { ep: E, text }); assert.equal(r.r.status, 400, text); }
    assert.match((await J('/script', { ep: E, text: '첫 줄\n[여기에 대사]' })).d.error, /2번째/);
    assert.equal((await J('/script', { ep: E, text: Array(31).fill('가').join('\n') })).r.status, 400);
    assert.equal((await J('/script', { ep: 'nope', text: 'a' })).r.status, 404);
    const f = path.join(tmp, 'data', E, '편집/대본.md'); assert.match(fs.readFileSync(f, 'utf8'), /여기에 대사/);  // 거절하면 파일은 그대로
    const ok = await J('/script', { ep: E, text: '# 무시\n1. 첫 대사예요\n- “둘째 대사예요”\n\n> 무시\n3) 셋째 대사예요\n' });
    assert.equal(ok.r.status, 200); assert.equal(ok.d.lines, 3);
    const t = fs.readFileSync(f, 'utf8'); assert.match(t, /^# 테스트/); assert.ok(!t.includes('여기에 대사')); assert.ok(!t.includes('대본-요청'));
    assert.ok(t.endsWith('첫 대사예요\n둘째 대사예요\n셋째 대사예요\n'), t);
    assert.match(fs.readFileSync(path.join(tmp, 'data', E, '편집/대본.bak.md'), 'utf8'), /여기에 대사/);
    assert.ok(fs.existsSync(path.join(tmp, 'data', E, '편집/대본-요청.txt')));
    const g2 = (await J('/script?ep=' + encodeURIComponent(E))).d; assert.equal(g2.hasPlaceholder, false); assert.equal(g2.lines.length, 3);
    const e = await ep(); assert.equal(e.gate, true); assert.equal(step(e, 'script').status, 'done');
  });
  await check('대본 확인 → 줄마다 시간표 (영상은 다시 안 돌림)', async () => {
    const f = path.join(tmp, 'data', E, '편집/대본.md');
    fs.writeFileSync(f, '# 제목\n> 메모\n허리 던지기, 이렇게 시작해요\n상대의 균형을 먼저 무너뜨려요\n1. 허리를 깊게 넣고 끝까지 돌려요\n마무리는 이렇게!\n');
    const before = fs.statSync(path.join(tmp, 'data', E, '편집/완성본.mp4')).mtimeMs;
    const { r, d } = await J('/continue', { ep: E }); assert.equal(r.status, 200); assert.equal(d.from, 'mix');
    const e = await ep(); assert.ok(!e.running); assert.equal(e.gate, false); assert.equal(step(e, 'mix').status, 'todo');
    assert.equal(fs.statSync(path.join(tmp, 'data', E, '편집/완성본.mp4')).mtimeMs, before);
    const plan = JSON.parse(fs.readFileSync(path.join(tmp, 'data', E, '편집/편집계획.json'), 'utf8')); assert.equal(plan.lines.length, 4);
    assert.equal(plan.lines[0].start, 0); assert.ok(Math.abs(plan.lines[3].end - 11) < 0.1); assert.ok(plan.lines.every((l, i) => i === 0 || Math.abs(l.start - plan.lines[i - 1].end) < 0.02));
  });
  let lines;
  await check('/lines: 줄·길이·음악 목록', async () => {
    const { d } = await J('/lines?ep=' + encodeURIComponent(E)); lines = d.lines;
    assert.equal(lines.length, 4); assert.ok(lines.every(l => l.file === null && l.end > l.start));
    assert.deepEqual(d.assets.bgm, ['test-bgm.mp3']); assert.deepEqual(d.assets.sting, []);
  });
  await check('/voice: webm/opus 업로드 → m4a 변환', async () => {
    const wb = path.join(tmp, 'v.webm');
    await run(FFMPEG, ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=2', '-c:a', 'libopus', wb]);
    for (const i of [0, 1, 3]) {
      const r = await fetch(`${B}/voice?ep=${encodeURIComponent(E)}&idx=${i}`, { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: fs.readFileSync(wb) });
      assert.equal(r.status, 200, await r.text());
    }
    const { d } = await J('/lines?ep=' + encodeURIComponent(E)); assert.deepEqual(d.lines.map(l => !!l.file), [true, true, false, true]);
    const a = await fetch(`${B}/file?ep=${encodeURIComponent(E)}&path=${encodeURIComponent('편집/녹음/' + d.lines[0].file)}`); assert.equal(a.status, 200);
    assert.equal((await J('/voice?ep=' + encodeURIComponent(E) + '&idx=99', null, { method: 'POST', body: 'x'.repeat(500) })).r.status, 400);
  });
  await check('/mixset 저장 + 없는 파일 거절', async () => {
    assert.equal((await J('/mixset', { ep: E, bgm: 'nope.mp3', sting: '' })).r.status, 400);
    assert.equal((await J('/mixset', { ep: E, bgm: 'test-bgm.mp3', sting: '' })).r.status, 200);
    assert.equal((await J('/lines?ep=' + encodeURIComponent(E))).d.mix.bgm, 'test-bgm.mp3');
  });
  await check('/run mix → 최종본.mp4 (영상+소리, 길이 일치)', async () => {
    assert.equal((await J('/run', { ep: E, step: 'mix' })).r.status, 200);
    const e = await waitIdle(); assert.equal(step(e, 'mix').status, 'done', step(e, 'mix').error);
    const f = path.join(tmp, 'data', E, '편집/최종본.mp4'), pr = await probe(f);
    assert.ok(pr.hasVideo && pr.hasAudio); assert.equal(pr.width, 1080); assert.equal(pr.height, 1920); assert.ok(Math.abs(pr.duration - 11) < 0.4, '길이 ' + pr.duration);
    const vol = await run(FFMPEG, ['-hide_banner', '-nostdin', '-i', f, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).catch(e => e);
    const m = /mean_volume: (-?[\d.]+) dB/.exec((vol.err || '')); assert.ok(m && +m[1] > -60, '무음이에요: ' + (m && m[1]));
    assert.ok(fs.statSync(f).size > 50000);
    assert.ok(fs.existsSync(path.join(tmp, 'data', E, '편집/대본자막.ass')));
    assert.match(fs.readFileSync(path.join(tmp, 'data', E, '로그/mix.log'), 'utf8'), /대본 자막 4줄을 영상에 입혀요/);
    assert.match(fs.readFileSync(path.join(tmp, 'data', E, '편집/대본자막.ass'), 'utf8'), /Dialogue: 0,0:00:00\.00,[^\n]*Cap,[^\n]*허리 던지기/);
  });
  await check('/run upload → 업로드 패키지', async () => {
    await J('/run', { ep: E, step: 'upload' }); const e = await waitIdle(); assert.equal(step(e, 'upload').status, 'done', step(e, 'upload').error);
    const o = step(e, 'upload').outputs; assert.ok(o.every(x => x.exists), JSON.stringify(o));
    const pk = JSON.parse(fs.readFileSync(path.join(tmp, 'data', E, '업로드/업로드.json'), 'utf8')); assert.equal(pk.fromVideo, '편집/최종본.mp4'); assert.match(pk.description, /경기 장면은/);
  });
  await check('결과 파일에 mtime(ms) 이 붙고, 없는 파일에는 안 붙음', async () => {
    const e = await ep(), o = step(e, 'mix').outputs[0], real = fs.statSync(path.join(tmp, 'data', E, '편집/최종본.mp4')).mtimeMs;
    assert.ok(o.exists); assert.ok(Math.abs(o.mtime - real) < 2, `mtime ${o.mtime} vs ${real}`);
    const miss = step(e, 'upload').outputs.concat(step(e, 'download').outputs).filter(x => !x.exists); for (const x of miss) assert.equal(x.mtime, undefined);
  });
  await check('/run steps:[...] 여러 단계를 순서대로 · 잘못된 요청은 거절', async () => {
    assert.equal((await J('/run', { ep: E, steps: [] })).r.status, 400);
    assert.equal((await J('/run', { ep: E, steps: ['plan', 'nope'] })).r.status, 400);
    assert.equal((await J('/run', { ep: E, steps: ['plan', 5] })).r.status, 400);
    assert.equal((await J('/run', { ep: E })).r.status, 400);
    const before = fs.statSync(path.join(tmp, 'data', E, '편집/완성본.mp4')).mtimeMs;
    const { r, d } = await J('/run', { ep: E, steps: ['fx', 'rough', 'fx'] });   // 순서·중복은 서버가 정리
    assert.equal(r.status, 200); assert.deepEqual(d.steps, ['rough', 'fx']);
    assert.equal((await J('/run', { ep: E, steps: ['plan'] })).r.status, 409);   // 도는 중엔 막음
    const e = await waitIdle();
    assert.equal(step(e, 'rough').status, 'done', step(e, 'rough').error); assert.equal(step(e, 'fx').status, 'done', step(e, 'fx').error);
    const after = fs.statSync(path.join(tmp, 'data', E, '편집/완성본.mp4')).mtimeMs; assert.ok(after > before, '완성본이 새로 만들어져야 해요');
    assert.ok(step(e, 'fx').outputs[0].mtime > before - 1);
    const lr = fs.readFileSync(path.join(tmp, 'data', E, '로그/rough.log'), 'utf8'), lf = fs.readFileSync(path.join(tmp, 'data', E, '로그/fx.log'), 'utf8');
    assert.ok(lr && lf);
  });
  await check('/run steps 에 대본이 있으면 게이트가 다시 열리고 거기서 멈춤', async () => {
    const { d } = await J('/run', { ep: E, steps: ['script', 'plan'] }); assert.deepEqual(d.steps, ['plan', 'script']);   // 계획이 대본보다 앞
    const e = await waitIdle(); assert.equal(step(e, 'script').status, 'done', step(e, 'script').error); assert.equal(e.gate, true);
    assert.notEqual(step(e, 'plan').status, 'running');
  });
  await check('/file: Range, 경로 탈출 차단', async () => {
    const p = encodeURIComponent('편집/최종본.mp4');
    const r = await fetch(`${B}/file?ep=${encodeURIComponent(E)}&path=${p}`, { headers: { Range: 'bytes=0-99' } });
    assert.equal(r.status, 206); assert.match(r.headers.get('content-range'), /^bytes 0-99\//); assert.equal((await r.arrayBuffer()).byteLength, 100);
    assert.equal((await fetch(`${B}/file?ep=${encodeURIComponent(E)}&path=${encodeURIComponent('../../../etc/hosts')}`)).status, 403);
    assert.equal((await fetch(`${B}/file?ep=${encodeURIComponent(E)}&path=${encodeURIComponent('/etc/hosts')}`)).status, 403);
    assert.equal((await fetch(`${B}/file?ep=${encodeURIComponent('../data')}&path=state.json`)).status, 404);
  });
  await check('/log, /source, /link', async () => {
    const t = await (await fetch(`${B}/log?ep=${encodeURIComponent(E)}&step=mix&tail=6000`)).text(); assert.match(t, /최종본\.mp4 완성/);
    assert.equal((await J('/source', { ep: E, url: src, ranges: '0:00-0:05' })).r.status, 200); assert.equal((await ep()).sources.length, 2);
    assert.equal((await J('/link', { ep: E, ideaId: 'idea-2' })).r.status, 200);
  });
  await check('실패 사유는 한국어: 없는 파일 소스', async () => {
    await J('/source', { ep: E, url: '/nonexistent/video.mp4', ranges: '0:00-0:05' });
    await J('/run', { ep: E, step: 'research' }); const e = await waitIdle(); assert.equal(step(e, 'research').status, 'failed'); assert.match(step(e, 'research').error, /찾을 수 없어요/);
  });
  await check('/stop: 실행 중 멈춤', async () => {
    // 정상 소스를 다시 만들어 download 를 시작하자마자 멈춘다
    const e0 = await ep(); const s = e0.sources.filter(x => x.url === src);
    assert.ok(s.length);
    const { d } = await J('/episodes', { title: '멈춤 테스트', url: src, ranges: '0:00-0:10' }); const E2 = d.ep;
    await J('/run', { ep: E2, step: 'research' }); await new Promise(r => setTimeout(r, 1500));
    await J('/run', { ep: E2, step: 'download' }); await J('/stop', { ep: E2 });
    for (let i = 0; i < 50; i++) { const e = (await J('/status')).d.episodes.find(x => x.ep === E2); if (!e.running) break; await new Promise(r => setTimeout(r, 200)); }
    const e = (await J('/status')).d.episodes.find(x => x.ep === E2); assert.ok(!e.running);
    assert.ok(['failed', 'done'].includes(step(e, 'download').status));
  });

  // ---------- 새 순서 (링크 → 룩 → 영상 → 컷 → 자막 → 이펙트 → 대본·녹음 → 패키지) ----------
  let L1;
  await check('룩: 편집 레퍼런스 목록 + 기본 = 채널 룩 (영상마다 고를 수 있음)', async () => {
    assert.deepEqual(LOOK_CHOICES.map(l => l.id), ['yt-wrestling', 'yt-christian', 'yt-politics', 'yt-mat', 'yt-raw', 'yt-steps', 'yt-words', 'yt-tags']);
    assert.ok(LOOK_CHOICES.every(l => /룩/.test(l.name) && l.desc));
    assert.deepEqual((await J('/status')).d.looks.map(l => l.id), LOOK_CHOICES.map(l => l.id));
    assert.equal(lookKeyOf(fakeE('yt-politics')), 'yt-politics'); assert.equal(lookKeyOf(fakeE('yt-politics', { look: 'yt-christian' })), 'yt-christian');
    assert.equal(lookKeyOf(fakeE('yt-politics', { look: 'nope' })), 'yt-politics'); assert.equal(lookKeyOf(fakeE('')), 'yt-wrestling');
    assert.equal(lookOf(fakeE('yt-politics', { look: 'yt-christian' })).kind, 'banner'); assert.equal(lookOf(fakeE('yt-christian', { look: 'yt-wrestling' })), null);
    assert.equal(lookOf(fakeE('yt-christian', { look: 'yt-politics', format: 'long' })), null);
  });
  await check('링크 영상 다운 → 구간 없이도 소스 확인·영상 받기가 되고, 자르기는 구간을 요구', async () => {
    const { r, d } = await J('/episodes', { title: '룩 테스트', url: src, deferRanges: true, channel: 'yt-politics' }); assert.equal(r.status, 200); L1 = d.ep;
    const get = async () => (await J('/status')).d.episodes.find(x => x.ep === L1);
    let e = await get(); assert.deepEqual(e.sources[0].ranges, []); assert.equal(e.look, ''); assert.equal(e.lookUsed, 'yt-politics');
    await J('/run', { ep: L1, steps: ['research', 'download'] });
    for (let i = 0; i < 100 && (await get()).running; i++) await new Promise(r => setTimeout(r, 200));
    e = await get(); assert.equal(step(e, 'research').status, 'done', step(e, 'research').error); assert.equal(step(e, 'download').status, 'done', step(e, 'download').error);
    await J('/run', { ep: L1, step: 'clip' });
    for (let i = 0; i < 100 && (await get()).running; i++) await new Promise(r => setTimeout(r, 200));
    e = await get(); assert.equal(step(e, 'clip').status, 'failed'); assert.match(step(e, 'clip').error, /구간이 아직 없어요/);
  });
  await check('/ranges: 3분 규칙·빈 구간 거절, 바뀌면 자르기부터 되돌림', async () => {
    assert.equal((await J('/ranges', { ep: L1, ranges: '0:00-3:01' })).r.status, 400);
    assert.equal((await J('/ranges', { ep: L1, ranges: '' })).r.status, 400);
    assert.equal((await J('/ranges', { ep: 'nope', ranges: '0:00-0:05' })).r.status, 404);
    assert.equal((await J('/ranges', { ep: L1, ranges: '0:01-0:05', source: 3 })).r.status, 400);
    const ok = await J('/ranges', { ep: L1, ranges: '0:01-0:06' }); assert.equal(ok.r.status, 200); assert.deepEqual(ok.d.ranges, ['0:01-0:06']); assert.equal(ok.d.reset, true);
    assert.equal((await J('/ranges', { ep: L1, ranges: '0:01-0:06' })).d.reset, false);
    assert.deepEqual((await J('/status')).d.episodes.find(x => x.ep === L1).sources[0].ranges, ['0:01-0:06']);
  });
  await check('/look: 모르는 룩 거절 · 같은 룩이면 그대로 · 다른 룩이면 영상 단계만 되돌림 (소스·대본은 그대로)', async () => {
    assert.equal((await J('/look', { ep: L1, look: 'nope' })).r.status, 400); assert.equal((await J('/look', { ep: 'nope', look: 'yt-christian' })).r.status, 404);
    const same = await J('/look', { ep: L1, look: 'yt-politics' }); assert.equal(same.d.reset, false); assert.equal((await J('/status')).d.episodes.find(x => x.ep === L1).look, 'yt-politics');
    const ch = await J('/look', { ep: L1, look: 'yt-christian' }); assert.equal(ch.r.status, 200); assert.equal(ch.d.reset, true); assert.equal(ch.d.lookUsed, 'yt-christian');
    // 고른 룩(배너)으로 컷 → 자막 → 이펙트: 채널(정치)이 아니라 고른 룩을 써요
    await J('/run', { ep: L1, steps: ['clip', 'plan', 'rough', 'subs', 'fx'] });
    let e; for (let i = 0; i < 300; i++) { e = (await J('/status')).d.episodes.find(x => x.ep === L1); if (!e.running) break; await new Promise(r => setTimeout(r, 200)); }
    for (const id of ['clip', 'plan', 'rough', 'subs', 'fx']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    const P = JSON.parse(fs.readFileSync(path.join(tmp, 'data', L1, '편집/편집계획.json'), 'utf8'));
    assert.equal(P.look.kind, 'banner'); assert.equal(P.banner.big.length > 0, true); assert.deepEqual(P.bw, [[0, 1.5]]); assert.ok(!P.hook);   // 5초 영상: 인트로 = 30% = 1.5초
    const pr = await probe(path.join(tmp, 'data', L1, '편집/완성본.mp4')); assert.equal(pr.width, 1080); assert.equal(pr.height, 1920);
    const back = await J('/look', { ep: L1, look: 'yt-wrestling' }); assert.equal(back.d.reset, true);
    e = (await J('/status')).d.episodes.find(x => x.ep === L1);
    for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload']) assert.equal(step(e, id).status, 'todo', id);
    for (const id of ['research', 'download']) assert.equal(step(e, id).status, 'done', id);
  });
  await check('룩: 기본 룩은 look 없는 계획 + 펀치 룩은 훅·워터마크가 이펙트에 (대본 줄은 따로)', async () => {
    await J('/run', { ep: L1, steps: ['clip', 'plan'] });
    let e; for (let i = 0; i < 300; i++) { e = (await J('/status')).d.episodes.find(x => x.ep === L1); if (!e.running) break; await new Promise(r => setTimeout(r, 200)); }
    assert.ok(!JSON.parse(fs.readFileSync(path.join(tmp, 'data', L1, '편집/편집계획.json'), 'utf8')).look);
    const P = { title: 'T', width: 1080, height: 1920, total: 10, look: resolveLook(CHANNEL_PROFILES['yt-politics'].look), hook: { text: '훅 문구', dur: 1.3 }, bw: [],
      lines: [{ i: 0, text: '이 정책', ko: '이 *정책*', en: '', narr: false, punch: false, start: 2, end: 6, clip: 0 }] };
    const fxA = buildAss(P, 'fx'), lnA = buildAss(P, 'lines'), all = buildAss(P);
    assert.match(fxA, /,Hook,[^\n]*훅 문구/); assert.match(fxA, /,WM,/); assert.ok(!/,Cap,/.test(fxA.split('[Events]')[1]));
    assert.match(lnA, /,Cap,[^\n]*이 /); assert.ok(!/,Hook,|,WM,/.test(lnA.split('[Events]')[1]));
    assert.equal(all.split('[Events]')[1].split('\n').filter(l => l.startsWith('Dialogue')).length, fxA.split('[Events]')[1].split('\n').filter(l => l.startsWith('Dialogue')).length + lnA.split('[Events]')[1].split('\n').filter(l => l.startsWith('Dialogue')).length);
    const B = { ...P, look: resolveLook(CHANNEL_PROFILES['yt-christian'].look), banner: { small: '작은', big: '큰' }, lines: [{ i: 0, text: '고통에도 의미가', ko: '고통에도 *의미*가', en: 'Suffering has *meaning*.', narr: false, start: 2, end: 6, clip: 0 }] };
    assert.match(buildAss(B, 'fx'), /,BanB,[^\n]*큰/); assert.ok(!/,Sub,/.test(buildAss(B, 'fx').split('[Events]')[1])); assert.match(buildAss(B, 'lines'), /,Sub,[^\n]*Suffering/);
    assert.ok(!/,BanB,/.test(buildAss(B, 'lines').split('[Events]')[1]));
    assert.ok(!/Suffering/.test(buildAss({ ...B, srcSubs: true }, 'lines')), '원본 자막이 영어 원문을 이미 보여 주면 영어 줄은 빼요');
  });
  // ---- 최종 결과물 레퍼런스(이펙트 팩) ----
  const fxP = id => FX_PACKS.find(p => p.id === id);
  const fxPlan = { total: 6, width: 1080, height: 1920, title: 'T', clips: [{ start: 0, duration: 2 }, { start: 2, duration: 2, speed: 0.5 }, { start: 4, duration: 2 }],
    lines: [{ i: 0, start: 1, end: 3, text: '이 정책', ko: '이 *정책*', punch: false }, { i: 1, start: 3, end: 4, text: '그 순간', ko: '!그 순간!', punch: true, stamp: { main: '4 : 0' } }, { i: 2, start: 4.5, end: 6, text: '끝', ko: '끝' }] };
  await check('이펙트 팩: 팩 4개 · 채널별 기본(기독교=잔잔, 정치=펀치, 나머지=경기) · 직접 고른 것이 먼저', () => {
    assert.deepEqual(FX_PACKS.map(p => p.id), ['none', 'raw', 'steps', 'words', 'tags', 'match', 'calm', 'punch']);
    for (const p of FX_PACKS) { assert.ok(p.name && p.desc && typeof p.ref === 'string', p.id); assert.ok(p.desc.split(' · ').length >= 2, p.id + ' desc 는 효과를 " · " 로 나열'); }
    assert.equal(fxP('calm').ref, 'https://www.youtube.com/shorts/op51yRlhjjI'); assert.equal(fxP('punch').ref, 'https://www.youtube.com/shorts/1zpjOi8_LH0'); assert.equal(fxP('match').ref, 'https://www.youtube.com/shorts/H-wcWuDSIvg');
    assert.deepEqual(['raw', 'steps', 'words', 'tags'].map(i => fxP(i).ref), ['vvXC-IW5oOE', 'hML9vjR6wX0', 'mJIVHZUGw40', 'qDD40BckF20'].map(x => 'https://www.youtube.com/shorts/' + x)); assert.ok(['raw', 'steps', 'words', 'tags'].every(i => /회$/.test(fxP(i).views)));
    assert.equal(fxPackOf(fakeE('yt-christian')).id, 'calm'); assert.equal(fxPackOf(fakeE('yt-politics')).id, 'punch');
    for (const c of ['yt-wrestling', 'yt-mat', '', 'nope', undefined]) assert.equal(fxPackOf(fakeE(c)).id, 'match', String(c));
    assert.equal(fxPackOf(fakeE('yt-politics', { fxPack: 'none' })).id, 'none'); assert.equal(fxPackOf(fakeE('yt-politics', { fxPack: 'zzz' })).id, 'punch');
  });
  await check('레슬링 레퍼런스 룩 4개: 풀리고 ASS 가 오류 없이 나오며 짝 팩이 정해져요 (직접 고른 팩이 먼저, 채널 기본은 그대로)', () => {
    const pairs = { 'yt-raw': 'raw', 'yt-steps': 'steps', 'yt-words': 'words', 'yt-tags': 'tags' };
    assert.deepEqual(LOOK_PACK, pairs);
    for (const [id, pk] of Object.entries(pairs)) {
      const L = resolveLook(CHANNEL_PROFILES[id].look); assert.equal(L.kind, 'punch'); assert.equal(L.audio, 'orig'); assert.equal(L.hookScale === 1 || L.hookDur === 0, true, id); assert.equal(L.watermark, '');
      assert.equal(lookOf(fakeE('yt-wrestling', { look: id })).kind, 'punch'); assert.equal(lookKeyOf(fakeE('yt-wrestling', { look: id })), id);
      assert.equal(fxPackOf(fakeE('yt-wrestling', { look: id })).id, pk); assert.equal(fxPackOf(fakeE('yt-wrestling', { look: id, fxPack: 'none' })).id, 'none');
      const P = { title: 'T', width: 1080, height: 1920, total: 10, look: L, hook: { text: '훅 문구', dur: L.hookDur }, bw: [], fxPack: pk, fxTitle: { text: '훅', dur: 2.5 }, fxSteps: [{ start: 0, end: 5, label: '1단계' }], fxEvents: [{ t: 2, kind: 'label', text: '라벨' }], clips: [{ start: 0, duration: 8 }, { start: 8, duration: 2, speed: 0.5, replay: true }],
        lines: [{ i: 0, text: '이 정책', ko: '이 *정책*', start: 1, end: 4 }, { i: 1, text: '✕ 이러면 안 돼', ko: '✕ 이러면 안 돼', start: 4, end: 6 }, { i: 2, text: '✓ 이렇게', ko: '✓ 이렇게', start: 6, end: 8 }] };
      for (const part of ['fx', 'lines', 'all']) assert.match(buildAss(P, part), /\[Events\]/, id + part);
    }
    assert.equal(fxPackOf(fakeE('yt-wrestling')).id, 'match'); assert.equal(fxPackOf(fakeE('yt-wrestling', { look: 'yt-mat' })).id, 'match');
    assert.equal(CHANNEL_PROFILES['yt-raw'].look.capColor, '#FFD400'); assert.equal(CHANNEL_PROFILES['yt-tags'].look.bg, '#1E88FF'); assert.equal(CHANNEL_PROFILES['yt-words'].look.accent, '#3EE6FF');
    assert.match(promptFor(fakeE('yt-wrestling', { look: 'yt-raw' }), [{ title: 'T', channel: 'C' }], [{ duration: 12 }], 12), /\*별표\*/);
  });
  await check('새 팩 계산: 한 방 리얼 = 끝에 리플레이 클립 정확히 1개 (다른 팩은 0개) · 시간+문구 읽기 · 말자막 쪼개기 · ✕✓ · 단계 라벨', () => {
    const E = (pack, ranges = ['0:10-0:20']) => ({ s: { title: 't', format: 'shorts', channel: 'yt-wrestling', fxPack: pack, sources: [{ ranges: ['0:01-0:05', ...ranges] }] } });
    const m = clipMap(E('raw')); assert.equal(m.length, 3); assert.equal(m.filter(c => c.replay).length, 1); assert.deepEqual({ ...m[2], range: 0 }, { si: 0, range: 0, a: 18, b: 20, speed: 0.5, replay: true }); assert.equal(m[2].range, '0:18-0:20x0.5');
    for (const p of ['none', 'steps', 'words', 'tags', 'match', 'calm', 'punch']) assert.equal(clipMap(E(p)).length, 2, p);
    assert.equal(clipMap(E('raw', ['0:10-0:11'])).length, 2, '2초보다 짧으면 안 붙여요'); assert.equal(clipMap(E('raw', ['0:10-0:14x0.5'])).length, 2, '이미 슬로우면 안 붙여요');
    assert.equal(clipMap(E('raw', ['전체']), [{ duration: 1 }]).length, 2); assert.equal(clipMap(E('raw', ['전체']), [{ duration: 30 }]).at(-1).a, 28);
    assert.deepEqual(parseFxTimes('0:03 벽처럼 서기, 0:06 레벨 체인지').entries, [{ t: 3, text: '벽처럼 서기' }, { t: 6, text: '레벨 체인지' }]);
    assert.equal(parseFxTimes('0:03 벽처럼 서기, 0:06').text, '0:03 벽처럼 서기, 0:06'); assert.deepEqual(parseFxTimes('0:03 0:07').secs, [3, 7]); assert.deepEqual(parseFxTimes('0:03, 0:07').entries.map(e => e.text), ['', '']);
    assert.throws(() => parseFxTimes('벽 0:03'), /시간 모양/);
    const ev = buildFxEvents({ s: { fxTimes: '0:03 벽처럼 서기, 0:05' } }, fxPlan, fxP('tags'));
    assert.deepEqual(ev.filter(e => e.kind === 'label').map(e => [e.t, e.text]), [[1, '정책'], [3, '벽처럼 서기']].slice(0, 2)); assert.deepEqual(ev.filter(e => e.kind === 'hit').map(e => e.t), [5]);
    const ch = chunkLine('이 *기술* 을 쓰면 상대가 무너져요 정말로', 2, 8); assert.ok(ch.length >= 2);
    assert.ok(ch.every(c => c.words.length >= 2 && c.words.length <= 4), JSON.stringify(ch)); assert.equal(ch[0].start, 2); assert.equal(ch.at(-1).end, 8);
    assert.ok(ch.every((c, i) => i === 0 || c.start === ch[i - 1].end)); assert.equal(ch.flatMap(c => c.words).filter(w => w.hl).map(w => w.t).join(), '기술');
    for (const n of [2, 3, 4, 5, 7, 10, 13, 22]) { const c = chunkLine(Array.from({ length: n }, (_, i) => 'w' + i).join(' '), 0, 10); assert.ok(c.every(x => x.words.length >= 2 && x.words.length <= 4), n); assert.equal(c.reduce((a, x) => a + x.words.length, 0), n); assert.equal(c.at(-1).end, 10); }
    const lenTotal = chunkLine('가나다라마 바 사아', 0, 9); assert.ok(lenTotal[0].end - lenTotal[0].start > 0); assert.equal(chunkLine('', 0, 1).length, 0);
    assert.deepEqual(parseMark('✕ 이러면 안 돼'), { mark: 'x', text: '이러면 안 돼' }); assert.deepEqual(parseMark('X 틀림'), { mark: 'x', text: '틀림' }); assert.deepEqual(parseMark('✓좋아'), { mark: 'ok', text: '좋아' }); assert.deepEqual(parseMark('O 맞음'), { mark: 'ok', text: '맞음' }); assert.equal(parseMark('Xylophone').mark, '');
    const wev = buildFxEvents({ s: {} }, { ...fxPlan, lines: [{ start: 1, end: 2, text: '✕ 틀림' }, { start: 3, end: 4, text: '✓ 맞음' }] }, fxP('words')); assert.deepEqual(wev.filter(e => e.kind === 'x' || e.kind === 'ok').map(e => [e.t, e.kind]), [[1, 'x'], [3, 'ok']]);
    assert.deepEqual(stepLabels([], 3), ['1단계', '2단계', '다 합치면']); assert.deepEqual(stepLabels(['낮추기', '밀기'], 3), ['1. 낮추기', '2. 밀기', '다 합치면']); assert.deepEqual(stepLabels([], 2), ['1단계', '2단계']);
  });
  await check('이펙트 팩: 직접 적은 시간 읽기(모양·개수 검사) + 강조 순간 목록(0~총길이로 자르고 0.25초 안은 합침)', () => {
    assert.deepEqual(parseFxTimes('0:03, 0:07.5').secs, [3, 7.5]); assert.equal(parseFxTimes('').text, ''); assert.deepEqual(parseFxTimes('5 9').secs, [5, 9]);
    assert.throws(() => parseFxTimes('abc'), /시간 모양/); assert.throws(() => parseFxTimes(Array(31).fill('1').join(',')), /30개/);
    const ev = buildFxEvents({ s: { fxTimes: '0:05.3, 0:05.2, 0:99' } }, fxPlan, fxP('punch'));
    assert.deepEqual(ev.filter(e => e.kind === 'cut').map(e => e.t), [2, 4]); assert.deepEqual(ev.filter(e => e.kind === 'slow').map(e => e.t), [2]);
    assert.deepEqual(ev.filter(e => e.kind === 'hit').map(e => e.t), [1, 3, 5.2, 6]);   // 5.3 은 5.2 와 0.25초 안이라 합쳐짐, 99 는 6 으로 잘림
    assert.ok(ev.every((e, i) => i === 0 || ev[i - 1].t <= e.t));
    assert.deepEqual(buildFxEvents({ s: {} }, fxPlan, fxP('calm')).filter(e => e.kind === 'hit').map(e => e.t), [1], '잔잔: 첫 강조점 하나');
    assert.deepEqual(buildFxEvents({ s: {} }, { ...fxPlan, lines: [] }, fxP('calm')).filter(e => e.kind === 'hit').map(e => e.t), [0.5], '강조가 없으면 0.5초');
    assert.deepEqual(buildFxEvents({ s: {} }, fxPlan, fxP('match')).filter(e => e.kind === 'hit').map(e => e.t), [3], '경기: 점수 도장·펀치 줄만');
  });
  await check('이펙트 팩: 이펙트 없음 = 필터 없음 · 펀치 = 줌·흔들림·플래시 · 잔잔 = 천천히 줌 + 어둡게 · 경기 = 슬로우 플래시 + 줌 유지', () => {
    const f = id => fxVideoFilter(fxP(id), fxPlan, buildFxEvents({ s: {} }, fxPlan, fxP(id)), 1080, 1920);
    assert.equal(f('none'), ''); assert.equal(fxVideoFilter(null, fxPlan, [], 1080, 1920), '');
    assert.match(f('punch'), /scale=w='trunc\(1080\*\(1\+.*sin\(PI\*\(t-2\)\/0\.35\).*:eval=frame/); assert.match(f('punch'), /crop=w=1080:h=1920:x='.*sin\(t\*61\)/); assert.match(f('punch'), /drawbox=.*color=white@0\.8:t=fill:enable='between\(t,1,1\.08\)\+between\(t,3,3\.08\)/);
    assert.doesNotMatch(f('punch'), /eq=/);
    assert.match(f('calm'), /0\.06\*\(t-0\)\/2/); assert.match(f('calm'), /eq=brightness='-0\.45\*max\(0,1-abs\(t-2\)\/0\.06\)/); assert.doesNotMatch(f('calm'), /drawbox|sin\(t\*61\)/);
    assert.match(f('match'), /0\.1\*min\(1,\(t-2\)\/0\.15\)/); assert.match(f('match'), /drawbox=.*enable='between\(t,2,2\.08\)'/); assert.match(f('match'), /sin\(t\*61\)/);
    assert.equal(fxVideoFilter(fxP('calm'), fxPlan, [], 1080, 1920).includes('eq='), false, '컷이 없으면 어둡게는 없어요');
  });
  await check('이펙트 팩: 강조 단어 팝은 fxPop 일 때만 ASS 에 (이펙트 없음 = 예전과 같은 ASS)', () => {
    const look = n => resolveLook(CHANNEL_PROFILES[n].look), mk = (n, extra = {}) => ({ ...fxPlan, look: look(n), banner: { small: '', big: '' }, hook: { text: '훅', dur: 1 }, bw: [], ...extra });
    for (const n of ['yt-politics', 'yt-christian', 'yt-mat']) {
      const plain = buildAss(mk(n), 'lines'), off = buildAss(mk(n, { fxPop: false }), 'lines'), on = buildAss(mk(n, { fxPop: true }), 'lines');
      assert.equal(plain, off, n); assert.doesNotMatch(plain, /fscx125/, n); assert.match(on, /\\c&H[0-9A-F]{6}&\\fscx125\\fscy125\\t\(0,160,\\fscx100\\fscy100\)}정책/, n);
    }
    const basic = { ...fxPlan }; assert.equal(buildAss(basic, 'lines'), buildAss({ ...basic, fxPop: true }, 'lines'));
  });
  await check('이펙트 팩: 효과음 기본 소리 4개는 ffmpeg 로 만들어져요 (팡·휙·쾅·띵)', async () => {
    for (const [n, x] of Object.entries(SFX_SYNTH)) {
      const out = path.join(tmp, `sfx-${n}.wav`); await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-f', 'lavfi', '-t', String(x.d), '-i', x.src, '-af', 'volume=0.8', out]);
      const pr = await probe(out); assert.ok(Math.abs(pr.duration - x.d) < 0.1, n + ' ' + pr.duration);
    }
  });
  await check('이펙트 팩 ffmpeg 확인: 팩 4개 × 룩 틀 5개 모두 오류 없이 돌고 길이·크기가 그대로', async () => {
    const src6 = path.join(tmp, 'fx-src.mp4');
    await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1080x1920:rate=30:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src6]);
    for (const p of FX_PACKS) for (const [look, W, H] of [['기본', 1080, 1920], ['배너', 1080, 1480], ['매트', 1080, 970], ['펀치', 1080, 1920], ['가로', 1920, 1080]]) {
      const out = path.join(tmp, `fx-${p.id}-${look}.mp4`), f = fxVideoFilter(p, fxPlan, buildFxEvents({ s: { fxTimes: '0:05' } }, fxPlan, p), W, H);
      await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-i', src6, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1${f ? ',' + f : ''}`, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out]);
      const pr = await probe(out); assert.ok(Math.abs(pr.duration - 6) < 0.2 && pr.width === W && pr.height === H, `${p.id} ${look} ${pr.duration} ${pr.width}x${pr.height}`);
    }
  });
  await check('/fxpack: 모르는 팩·이상한 시간 거절 · 같으면 그대로 · 바뀌면 이펙트·목소리·업로드만 되돌림 · status 에 fxPacks', async () => {
    assert.equal((await J('/fxpack', { ep: L1, pack: 'nope' })).r.status, 400); assert.equal((await J('/fxpack', { ep: L1, pack: 'punch', times: 'abc' })).r.status, 400);
    assert.equal((await J('/fxpack', { ep: 'nope', pack: 'punch' })).r.status, 404);
    const st0 = (await J('/status')).d; assert.deepEqual(st0.fxPacks.map(p => p.id), FX_PACKS.map(p => p.id));
    let e = st0.episodes.find(x => x.ep === L1); assert.equal(e.fxPack, ''); assert.equal(e.fxPackUsed, 'punch');   // 정치 채널 기본
    assert.equal((await J('/fxpack', { ep: L1, pack: 'punch' })).d.reset, false);   // 지금 쓰는 팩과 같음 (직접 고른 것으로 저장만)
    await J('/run', { ep: L1, steps: ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload'] }); e = await waitIdle(180000);
    for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    const r = await J('/fxpack', { ep: L1, pack: 'calm', times: '0:02, 0:03' }); assert.equal(r.r.status, 200); assert.equal(r.d.reset, true); assert.equal(r.d.fxTimes, '0:02, 0:03');
    e = (await J('/status')).d.episodes.find(x => x.ep === L1); assert.equal(e.fxPack, 'calm'); assert.equal(e.fxPackUsed, 'calm'); assert.equal(e.fxTimes, '0:02, 0:03');
    for (const id of ['fx', 'mix', 'upload']) assert.equal(step(e, id).status, 'todo', id);
    for (const id of ['research', 'download', 'clip', 'plan', 'rough', 'subs']) assert.equal(step(e, id).status, 'done', id);
    assert.equal((await J('/fxpack', { ep: L1, pack: 'calm', times: '0:02,0:03' })).d.reset, false);   // 모양만 다른 같은 시간
  });
  await check('/fxpack: 한 방 리얼으로 바꾸거나 돌아올 때는 클립부터 되돌림 · 단계 이름(labels)은 이펙트부터만', async () => {
    const st = async () => (await J('/status')).d.episodes.find(x => x.ep === L1);
    await J('/run', { ep: L1, steps: ['clip', 'plan', 'rough', 'subs'] }); let e = await waitIdle(180000);
    for (const id of ['clip', 'plan', 'rough', 'subs']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    let r = await J('/fxpack', { ep: L1, pack: 'steps', labels: ['낮추기', ' 밀기 ', ''] }); assert.equal(r.d.reset, true); assert.deepEqual(r.d.fxLabels, ['낮추기', '밀기']);
    e = await st(); assert.deepEqual(e.fxLabels, ['낮추기', '밀기']); assert.equal(step(e, 'clip').status, 'done'); assert.equal(step(e, 'fx').status, 'todo');
    assert.equal((await J('/fxpack', { ep: L1, pack: 'steps', labels: '낮추기,밀기' })).d.reset, false);
    assert.equal((await J('/fxpack', { ep: L1, pack: 'steps', labels: ['낮추기', '당기기'] })).d.reset, true); assert.equal(step(await st(), 'clip').status, 'done');
    r = await J('/fxpack', { ep: L1, pack: 'raw' }); assert.equal(r.d.reset, true); e = await st();
    for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload']) assert.equal(step(e, id).status, 'todo', 'raw 로 ' + id);
    assert.equal(step(e, 'download').status, 'done');
    await J('/run', { ep: L1, steps: ['clip', 'plan', 'rough', 'subs'] }); e = await waitIdle(180000);
    for (const id of ['clip', 'plan', 'rough', 'subs']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    r = await J('/fxpack', { ep: L1, pack: 'calm' }); assert.equal(r.d.reset, true); e = await st(); assert.equal(step(e, 'clip').status, 'todo', 'raw 에서 나오면 클립부터');
    await J('/run', { ep: L1, steps: ['clip', 'plan', 'rough', 'subs'] }); e = await waitIdle(180000);
    for (const id of ['clip', 'plan', 'rough', 'subs']) assert.equal(step(e, id).status, 'done', id);
  });
  await check('이펙트 팩 실제 실행: 펀치 팩 이펙트 → 완성본 크기·길이 그대로 + fxEvents/fxPop 기록 + 효과음 기본 소리 → 최종본 + 업로드에 [이펙트]', async () => {
    const dir = path.join(tmp, 'data', L1), planF = path.join(dir, '편집/편집계획.json'), read = () => JSON.parse(fs.readFileSync(planF, 'utf8'));
    assert.equal((await J('/fxpack', { ep: L1, pack: 'punch', times: '0:02, 0:03' })).d.reset, true);
    await J('/run', { ep: L1, steps: ['fx', 'mix', 'upload'] }); const e = await waitIdle(180000);
    for (const id of ['fx', 'mix', 'upload']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    const P = read(); assert.equal(P.fxPack, 'punch'); assert.equal(P.fxPop, true); assert.deepEqual(P.fxEvents.filter(x => x.kind === 'hit').map(x => x.t), [2, 3]);
    const pr = await probe(path.join(dir, '편집/완성본.mp4')), pf = await probe(path.join(dir, '편집/최종본.mp4'));
    assert.equal(pr.width, 1080); assert.equal(pr.height, 1920); assert.ok(Math.abs(pr.duration - P.total) < 0.3, pr.duration); assert.ok(Math.abs(pf.duration - P.total) < 0.3, pf.duration); assert.ok(pf.hasAudio);
    const fxlog = fs.readFileSync(path.join(dir, '로그/fx.log'), 'utf8'), mlog = fs.readFileSync(path.join(dir, '로그/mix.log'), 'utf8');
    assert.match(fxlog, /이펙트 팩: 펀치 · 컷 0곳 · 슬로우 0곳 · 강조 2곳 · 강조 단어 팝/);
    assert.match(mlog, /효과음 "팡": 소리\/효과음 폴더에 파일이 없어서 기본 소리로 만들어요/); assert.match(mlog, /효과음 팡 · 2\.0초 \(강조\)/); assert.match(mlog, /효과음 팡 · 3\.0초 \(강조\)/);
    assert.match(fs.readFileSync(path.join(dir, '업로드/업로드.txt'), 'utf8'), /\[이펙트\] 펀치/);
    // 효과음 폴더에 팡 파일이 있으면 그걸 써요
    const sd = path.join(tmp, 'home', '소리/효과음'); fs.mkdirSync(sd, { recursive: true });
    await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-f', 'lavfi', '-t', '0.5', '-i', 'sine=f=300', path.join(sd, '팡.wav')]);
    await J('/run', { ep: L1, step: 'mix' }); const e2 = await waitIdle(120000); assert.equal(step(e2, 'mix').status, 'done', step(e2, 'mix').error);
    assert.match(fs.readFileSync(path.join(dir, '로그/mix.log'), 'utf8'), /효과음 "팡": 팡\.wav/);
  });
  await check('이펙트 팩 실제 실행: 이펙트 없음 = 계획에 팩 자국 없음 · 효과음 없음 · 예전과 같은 로그', async () => {
    const dir = path.join(tmp, 'data', L1), planF = path.join(dir, '편집/편집계획.json');
    assert.equal((await J('/fxpack', { ep: L1, pack: 'none' })).d.reset, true);
    await J('/run', { ep: L1, steps: ['fx', 'mix'] }); const e = await waitIdle(180000);
    for (const id of ['fx', 'mix']) assert.equal(step(e, id).status, 'done', id + ' ' + step(e, id).error);
    const P = JSON.parse(fs.readFileSync(planF, 'utf8')); assert.ok(!('fxPack' in P) && !('fxEvents' in P) && !('fxPop' in P), Object.keys(P).join());
    assert.doesNotMatch(fs.readFileSync(path.join(dir, '로그/fx.log'), 'utf8'), /이펙트 팩/); assert.doesNotMatch(fs.readFileSync(path.join(dir, '로그/mix.log'), 'utf8'), /효과음/);
    const pr = await probe(path.join(dir, '편집/완성본.mp4')); assert.equal(pr.height, 1920);
    await J('/run', { ep: L1, step: 'upload' }); await waitIdle(60000); assert.doesNotMatch(fs.readFileSync(path.join(dir, '업로드/업로드.txt'), 'utf8'), /\[이펙트\]/);
    await J('/fxpack', { ep: L1, pack: 'punch' });   // 뒤 테스트를 위해 되돌림
  });
  await check('이펙트 팩 실제 실행: 룩 틀마다(펀치 훅 분할·배너·매트) 이펙트 → 최종본까지 오류 없이, 크기 1080x1920', async () => {
    const dir = path.join(tmp, 'data', L1);
    for (const [look, pack] of [['yt-politics', 'punch'], ['yt-christian', 'calm'], ['yt-mat', 'match']]) {
      assert.equal((await J('/look', { ep: L1, look })).r.status, 200); assert.equal((await J('/fxpack', { ep: L1, pack, times: '0:02' })).r.status, 200);
      await J('/run', { ep: L1, steps: ['clip', 'plan', 'rough', 'subs', 'fx', 'mix'] }); const e = await waitIdle(240000);
      for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix']) assert.equal(step(e, id).status, 'done', `${look}/${pack} ${id} ${step(e, id).error}`);
      const pr = await probe(path.join(dir, '편집/최종본.mp4')); assert.equal(pr.width, 1080); assert.equal(pr.height, 1920); assert.ok(pr.hasAudio, look);
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '편집/편집계획.json'), 'utf8')).fxPack, pack);
    }
    await J('/look', { ep: L1, look: 'yt-wrestling' });
  });
  await check('자막 자동화: 영어 → 한국어 번역(키 있을 때) · 실패하면 영어 그대로 · 룩별 모양', async () => {
    const cues = [{ start: 0, end: 1, en: 'a' }, { start: 1, end: 2, en: 'b' }, { start: 2, end: 3, en: 'c' }];
    const ok = await translateCues(cues, async () => '여기 JSON: ["에이","비","씨"]'); assert.deepEqual(ok.map(c => c.ko), ['에이', '비', '씨']);
    const bad = await translateCues(cues, async () => '["하나만"]', { log() {} }); assert.ok(bad.every(c => !c.ko));
    const thr = await translateCues(cues, async () => { throw new Error('x'); }, { log() {} }); assert.ok(thr.every(c => c.en));
    const wide = { title: 'T', width: 1080, height: 1920, total: 5, lines: [] };
    assert.match(buildSrcAss(wide, ok), /PlayResY: 1920/); assert.match(buildSrcAss(wide, ok), /Src,,0,0,0,,에이/);
    const ban = { ...wide, look: resolveLook(CHANNEL_PROFILES['yt-christian'].look) };
    assert.match(buildSrcAss(ban, ok), /PlayResY: 1480/); assert.match(buildSrcAss(ban, ok), /Src,,0,0,0,,에이\\N\{\\fs39\\b0\}a/);   // 배너 룩 = 한·영 두 줄, 영상 칸 높이 기준
    assert.match(buildSrcAss({ ...wide, look: resolveLook(CHANNEL_PROFILES['yt-politics'].look) }, ok), /Style: Src,[^,]*,56,&H0000D4FF,/);
    assert.match(buildSrcAss({ ...wide, width: 1920, height: 1080 }, cues), /Style: Src,[^,]*,42,/);
  });
  await check('예전 에피소드(8단계) → 새 단계로 옮기기', async () => {
    const legacy = (channel, st) => ({ ep: 'x', channel, format: 'shorts', sources: [{ url: 'u', ranges: ['0:00-0:15'] }], steps: Object.fromEntries(['research', 'download', 'script', 'plan', 'rough', 'finish', 'mix', 'upload'].map(id => [id, { status: st[id] || 'todo' }])) });
    const a = migrateState(legacy('yt-politics', { research: 'done', download: 'done', script: 'done', plan: 'done', rough: 'done', finish: 'done' }));
    assert.deepEqual(STEP_DEFS.slice(0, 10).map(d => a.steps[d.id]?.status), ['done', 'done', 'done', 'done', 'done', 'done', 'done', 'done', 'todo', 'todo']);
    assert.equal(a.look, 'yt-politics'); assert.equal(a.legacyBurn, true); assert.ok(!a.steps.finish);
    const b = migrateState(legacy('yt-christian', { research: 'done', download: 'todo' })); assert.equal(b.steps.clip.status, 'todo'); assert.equal(b.steps.subs.status, 'todo'); assert.equal(b.steps.fx.status, 'todo'); assert.ok(!b.legacyBurn);
    const c = legacy('', { research: 'done', download: 'done', finish: 'failed' }); c.steps.finish.error = '실패 사유';
    const cm = migrateState(c); assert.equal(cm.steps.fx.status, 'failed'); assert.equal(cm.steps.fx.error, '실패 사유'); assert.equal(cm.steps.subs.status, 'todo'); assert.equal(cm.look, 'yt-wrestling');
    assert.equal(migrateState(structuredClone(a)).legacyBurn, true);   // 두 번 해도 같음
    const fresh = { channel: 'yt-politics', look: '', steps: Object.fromEntries(STEP_DEFS.map(d => [d.id, { status: 'todo' }])) };
    assert.equal(migrateState(fresh).look, '');   // 새 에피소드는 룩을 직접 고를 때까지 비워 둠
    // 실제로 폴더에 놓인 예전 state.json 도 재시작 때 옮겨져요 (아래 '재시작 복구' 에서 확인)
    const dir = path.join(tmp, 'data', 'legacy-ep'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...legacy('yt-christian', { research: 'done', download: 'done', script: 'done', plan: 'done', rough: 'done', finish: 'done' }), ep: 'legacy-ep', title: '예전 영상', created: 1, gate: false, mix: {}, voices: {} }));
  });
  await check('예전 에피소드: 대본 자막이 이미 들어 있으면 음악 단계가 자막을 또 입히지 않음', async () => {
    const dir = path.join(tmp, 'data', 'legacy-ep');
    await run(FFMPEG, ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1080x1920:r=30:d=3', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-c:a', 'aac', '-t', '3', (fs.mkdirSync(path.join(dir, '편집'), { recursive: true }), path.join(dir, '편집/완성본.mp4'))]).catch(async () => {
      await run(FFMPEG, ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1080x1920:r=30:d=3', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', path.join(dir, '편집/완성본.mp4')]);
    });
    fs.writeFileSync(path.join(dir, '편집/편집계획.json'), JSON.stringify({ title: 'x', width: 1080, height: 1920, total: 3, clips: [], lines: [{ i: 0, text: '예전 줄', start: 0, end: 3, clip: 0 }] }));
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')) }));
  });
  // ---------- Codex 그림 ----------
  const gen1 = b => J('/img/generate', { account: 'insta-sing', projectId: 'p1', styleId: 'otter-c', lang: 'ko', ...b });
  const jobsOf = async pid => (await J('/img/jobs?projectId=' + pid)).d.jobs;
  async function waitJobs(pid, n, timeout = 20000) { const t0 = Date.now(); for (;;) { const js = await jobsOf(pid); if (js.length >= n && js.every(j => j.status === 'done' || j.status === 'failed')) return js; if (Date.now() - t0 > timeout) throw new Error('그림 작업 시간 초과 ' + JSON.stringify(js)); await new Promise(r => setTimeout(r, 150)); } }
  const logLines = () => fs.readFileSync(fakeLog, 'utf8').trim().split('\n').map(l => JSON.parse(l));

  await check('그림체 목록: 폴더·낱장·시안 스캔 + 설명 덮어쓰기', async () => {
    fs.writeFileSync(path.join(tmp, 'styles.json'), JSON.stringify({ 'otter-c': { name: '수달 C', desc: 'otter desc' } }));
    const { d } = await J('/img/styles'); const ids = d.styles.map(s => s.id);
    for (const id of ['otter-a', 'otter-c', 'set-set-demo', 'preview-a-cute']) assert.ok(ids.includes(id), id + ' 없음: ' + ids);
    const c = d.styles.find(s => s.id === 'otter-c'); assert.equal(c.name, '수달 C'); assert.equal(c.desc, 'otter desc'); assert.equal(c.refs.length, 1);
    assert.equal(d.styles.find(s => s.id === 'set-set-demo').refs.length, 2);
  });
  await check('그림체 저장(POST): 새 스타일 추가 + 밖의 파일은 거절', async () => {
    const ref = path.join(art, 'instagram-toon/set-demo/01.png');
    const ok1 = await J('/img/styles', { name: '내 그림체', desc: 'mine', refs: [ref] }); assert.equal(ok1.r.status, 200); assert.equal(ok1.d.style.id, 'my-내-그림체');
    assert.ok((await J('/img/styles')).d.styles.some(s => s.id === 'my-내-그림체'));
    const bad = await J('/img/styles', { name: 'x', refs: ['/etc/hosts'] }); assert.equal(bad.r.status, 400);
  });
  await check('/file: 허용 폴더만 읽기, 밖은 403', async () => {
    const f = path.join(art, 'otter-couple-assets/C.png');
    const r = await fetch(`${B}/file?path=${encodeURIComponent(f)}`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png');
    const t = await fetch(`${B}/file?path=${encodeURIComponent(f)}&thumb=1`); assert.equal(t.status, 200);
    assert.equal((await fetch(`${B}/file?path=${encodeURIComponent('/etc/hosts')}`)).status, 403);
    assert.equal((await fetch(`${B}/file?path=${encodeURIComponent(art + '/instagram-toon/../../../etc/hosts')}`)).status, 403);
    assert.equal((await fetch(`${B}/file?path=${encodeURIComponent(path.join(art, 'nope.png'))}`)).status, 404);
    fs.writeFileSync(path.join(tmp, 'secret.txt'), 'x'); fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(art, 'instagram-toon/link.png'));
    assert.equal((await fetch(`${B}/file?path=${encodeURIComponent(path.join(art, 'instagram-toon/link.png'))}`)).status, 403);
  });
  await check('그림 작업: 입력 검사', async () => {
    assert.equal((await gen1({ prompt: '' })).r.status, 400); assert.equal((await gen1({ prompt: 'a', styleId: 'nope' })).r.status, 400);
    assert.equal((await J('/img/generate', { prompt: 'a', styleId: 'otter-c' })).r.status, 400);
  });
  await check('그림 작업: 대기열은 하나씩, 결과를 폴더에 복사, 옛 버전 유지', async () => {
    fs.writeFileSync(fakeLog, '');
    const a = await gen1({ cardIndex: 0, prompt: 'scene one', text: ['안녕', '반가워'] }), b = await gen1({ cardIndex: 1, prompt: 'scene two FAKE_TOUCH' }), c = await gen1({ cardIndex: 0, prompt: 'scene one again' });
    assert.equal(a.r.status, 200); assert.ok(['queued', 'running'].includes(a.d.job.status));
    const js = await waitJobs('p1', 3); assert.deepEqual(js.map(j => j.status), ['done', 'done', 'done']);
    for (const j of js) { assert.ok(fs.existsSync(j.file)); assert.ok(j.file.includes(path.join('instagram-toon', 'fieldnote', 'insta-sing', 'p1'))); }
    assert.match(path.basename(js[0].file), /^01-\d+\.png$/); assert.match(path.basename(js[1].file), /^02-\d+\.png$/);
    assert.notEqual(js[0].file, js[2].file); assert.ok(fs.existsSync(js[0].file) && fs.existsSync(js[2].file), '옛 버전이 남아야 해요');
    const L = logLines(), starts = L.filter(x => x.t0), ends = L.filter(x => x.t1);
    assert.equal(starts.length, 3); for (let i = 1; i < 3; i++) assert.ok(starts[i].t0 >= ends[i - 1].t1, '두 번째 작업이 첫 작업 끝나기 전에 시작됨');
    const args = starts[0].args; assert.equal(args[0], 'exec'); assert.ok(args.includes('--skip-git-repo-check')); assert.equal(args[args.indexOf('-s') + 1], 'workspace-write');
    assert.ok(args.includes('-C')); assert.ok(args.includes(path.join(art, 'otter-couple-assets/C.png')) && args[args.indexOf('-i') - 0] === '-i');
    assert.match(args[1], /ONCE/); assert.match(args[1], /scene one/); assert.match(args[1], /"안녕"/); assert.match(args[1], /Korean/); assert.match(args[1], /otter desc/);
    assert.equal(starts[0].args.filter(x => x === '-i').length, 1);
    assert.equal(((await J('/img/jobs')).d.jobs).length >= 3, true);
  });
  await check('그림 작업: 그림체 refs 여러 장이면 -i 여러 개', async () => {
    fs.writeFileSync(fakeLog, ''); await J('/img/generate', { account: 'insta-krsg', projectId: 'p2', cardIndex: 4, styleId: 'set-set-demo', prompt: 'x', lang: 'en', text: ['Hello'] });
    const js = await waitJobs('p2', 1); assert.equal(js[0].status, 'done'); assert.match(path.basename(js[0].file), /^05-/);
    const a = logLines().find(x => x.t0).args; assert.equal(a.filter(x => x === '-i').length, 2); assert.match(a[1], /English/);
  });
  await check('그림 작업: 오류 번역 (로그인·일반 실패·그림 없음)', async () => {
    await gen1({ projectId: 'p3', prompt: 'FAKE_LOGIN' }); await gen1({ projectId: 'p3', prompt: 'FAKE_FAIL', cardIndex: 1 }); await gen1({ projectId: 'p3', prompt: 'FAKE_NOIMG', cardIndex: 2 });
    const js = await waitJobs('p3', 3); assert.deepEqual(js.map(j => j.status), ['failed', 'failed', 'failed']);
    assert.match(js[0].error, /ChatGPT 로그인이 필요해요 — ChatGPT 앱에서 Codex를 한 번 열어 주세요/);
    assert.match(js[1].error, /^Codex가 그림을 못 만들었어요: .*boom/); assert.match(js[2].error, /^Codex가 그림을 못 만들었어요: 그림 파일이 생기지 않았어요/);
    assert.equal(js[0].file, '');
  });
  await check('그림 작업: 시간 초과 시 멈추고, 다음 작업은 이어서', async () => {
    await gen1({ projectId: 'p4', prompt: 'FAKE_SLOW' }); await gen1({ projectId: 'p4', prompt: 'after', cardIndex: 1 });
    const t0 = Date.now(), js = await waitJobs('p4', 2, 15000);
    assert.equal(js[0].status, 'failed'); assert.match(js[0].error, /안에 못 끝내서 멈췄어요/); assert.ok(Date.now() - t0 < 12000); assert.equal(js[1].status, 'done');
  });
  await check('그림 작업: 취소 (대기 중 / 실행 중)', async () => {
    const a = await gen1({ projectId: 'p5', prompt: 'FAKE_SLOW' }), b = await gen1({ projectId: 'p5', prompt: 'queued one', cardIndex: 1 });
    await new Promise(r => setTimeout(r, 500));
    assert.equal((await J('/img/cancel', { id: b.d.job.id })).d.job.status, 'failed'); assert.equal((await J('/img/cancel', { id: a.d.job.id })).r.status, 200);
    const js = await waitJobs('p5', 2, 8000); assert.ok(js.every(j => j.status === 'failed')); assert.match(js[1].error, /취소/);
    assert.equal((await J('/img/cancel', { id: 'zzz' })).r.status, 404);
  });
  await check('에피소드 만들기: channel·voice 저장 (거르기·기본값)', async () => {
    const mk = async b => { const { r, d } = await J('/episodes', { title: '채널 테스트', url: src, ranges: '0:01-0:05', ...b }); assert.equal(r.status, 200); return d.ep; };
    const a = await mk({ channel: 'YT-Christian<1>', voice: 'v'.repeat(3000) }), b = await mk({}), c = await mk({ channel: 'a'.repeat(100) });
    const eps = (await J('/status')).d.episodes, f = id => eps.find(x => x.ep === id), st = id => JSON.parse(fs.readFileSync(path.join(tmp, 'data', id, 'state.json'), 'utf8'));
    assert.equal(f(a).channel, 'yt-christian'); assert.equal(f(b).channel, ''); assert.equal(f(c).channel.length, 40);
    assert.equal(st(a).voice.length, 2000); assert.equal(st(b).voice, '');
  });
  await check('/health: 버전(version)과 기능 수준(api = server.mjs 의 API_LEVEL)', async () => {
    const { r, d } = await J('/health');
    assert.equal(r.status, 200); assert.equal(d.ok, true);
    assert.equal(d.api, API_WANT);
    assert.equal(typeof d.version, 'string'); assert.ok(d.version.length > 0);
  });
  await check('재시작 복구: running → failed(한국어)', async () => {
    await stop();
    const sf = path.join(tmp, 'data', E, 'state.json'), s = JSON.parse(fs.readFileSync(sf, 'utf8')); s.steps.fx = { status: 'running' }; fs.writeFileSync(sf, JSON.stringify(s));
    await start(); const e = (await J('/status')).d.episodes.find(x => x.ep === E);
    assert.equal(step(e, 'fx').status, 'failed'); assert.match(step(e, 'fx').error, /다시 실행/); assert.ok(step(e, 'mix').outputs[0].exists);
    const lg = (await J('/status')).d.episodes.find(x => x.ep === 'legacy-ep'); assert.ok(lg, '예전 에피소드가 읽혀야 해요');
    assert.deepEqual(lg.steps.map(x => x.id), STEP_DEFS.map(d => d.id)); assert.equal(lg.look, 'yt-christian');
    assert.deepEqual(lg.steps.map(x => x.status), STEP_DEFS.map((d, i) => i < 8 ? 'done' : 'todo'));   // 예전 8단계는 끝남, 그 뒤(목소리·업로드·AI 단계)는 할 일
    assert.ok(step(lg, 'fx').outputs[0].exists);
    // 예전 방식 완성본에는 대본 자막이 이미 들어 있어서 음악 단계는 자막을 또 입히지 않아요
    await J('/run', { ep: 'legacy-ep', step: 'mix' });
    for (let i = 0; i < 100; i++) { const x = (await J('/status')).d.episodes.find(y => y.ep === 'legacy-ep'); if (!x.running) break; await new Promise(r => setTimeout(r, 200)); }
    const lg2 = (await J('/status')).d.episodes.find(x => x.ep === 'legacy-ep'); assert.equal(step(lg2, 'mix').status, 'done', step(lg2, 'mix').error);
    const mlog = fs.readFileSync(path.join(tmp, 'data', 'legacy-ep', '로그/mix.log'), 'utf8'); assert.ok(!/대본 자막/.test(mlog), mlog);
  });

  // ---- 하이라이트 찾기 ----
  const lcg = (() => { let x = 12345; return () => (x = (x * 1664525 + 1013904223) % 4294967296) / 4294967296; })();
  const synth = (secs, bursts, { cuts = [], spikes = [] } = {}) => {   // bursts: [시각, 높이]
    const n = secs * 4, motion = [], loud = [];
    for (let i = 0; i < n; i++) {
      const t = i * DT; let m = 2 + lcg() * 0.6, l = -40 + lcg() * 2;
      for (const [bt, h] of bursts) if (t >= bt - 1.5 && t <= bt + 1.5) { m += h; l += h * 3; }
      for (const sp of spikes) if (Math.abs(t - sp) < 0.3) m += 80;
      motion.push(m); loud.push(l);
    }
    return { dt: DT, duration: secs, motion, loud, cuts };
  };
  await check('하이라이트 봉우리 고르기: 진짜 봉우리 찾기 · 20초 간격 · 구간 맞추기 · 정점은 끝 쪽', () => {
    const an = synth(200, [[30, 12], [80, 8], [85, 6], [150, 12], [3, 9], [198, 9]]);
    const r = pickHighlights(an, { count: 8, len: 10 });
    const peaks = r.map(c => c.peak).sort((a, b) => a - b);
    for (const t of [30, 80, 150]) assert.ok(peaks.some(p => Math.abs(p - t) < 2), `${t}초 봉우리를 못 찾았어요: ${peaks}`);
    assert.ok(!peaks.some(p => Math.abs(p - 85) < 2), '80초 옆의 85초는 20초 안이라 빠져야 해요');
    for (let i = 1; i < peaks.length; i++) assert.ok(peaks[i] - peaks[i - 1] >= GAP - 0.01, '봉우리 간격 ' + peaks);
    for (const c of r) { assert.ok(c.a >= 0 && c.b <= 200 && c.b - c.a === 10, JSON.stringify(c)); assert.ok(c.peak >= c.a - 0.01 && c.peak <= c.b + 0.01); }
    const mid = r.find(c => Math.abs(c.peak - 80) < 2); assert.ok(mid.peak - mid.a >= 6 && mid.peak - mid.a <= 8, '정점이 구간 끝 쪽이어야 해요: ' + (mid.peak - mid.a));
    const first = r.find(c => c.peak < 6), last = r.find(c => c.peak > 195);
    assert.ok(first && first.a === 0 && first.b === 10, '맨 앞 봉우리는 0초에서 시작: ' + JSON.stringify(first));
    assert.ok(last && last.b === 200 && last.b - last.a === 10, '맨 뒤 봉우리는 영상 끝에서 끝나요: ' + JSON.stringify(last));
    assert.deepEqual(r.map(c => c.rank), r.map((_, i) => i + 1)); assert.ok(r.every((c, i) => i === 0 || r[i - 1].score >= c.score));
    assert.equal(pickHighlights(an, { count: 2, len: 5 }).length, 2); assert.equal(pickHighlights(an, { count: 3, len: 999 })[0].b - pickHighlights(an, { count: 3, len: 999 })[0].a, 180);
  });
  await check('하이라이트: 장면 전환(컷) 순간은 움직임이 아니고, 컷 덩어리 구간은 점수가 깎여요', () => {
    const an = synth(120, [[60, 10]], { spikes: [100], cuts: [100] });
    const r = pickHighlights(an, { count: 5, len: 10 });
    assert.ok(!r.some(c => Math.abs(c.peak - 100) < 1), '컷 순간이 봉우리로 뽑혔어요: ' + JSON.stringify(r.map(c => c.peak)));
    const two = synth(150, [[40, 10], [110, 10]], { cuts: [105, 106.5, 108, 109, 110.5, 112] });
    const s = pickHighlights(two, { count: 2, len: 10 }), a = s.find(c => Math.abs(c.peak - 40) < 2), b = s.find(c => Math.abs(c.peak - 110) < 3);
    assert.ok(a && b && a.score > b.score && b.cuts >= 3, JSON.stringify(s));
    assert.equal(scoreSeries({ dt: DT, motion: [1, 1, 1, 1], loud: null, cuts: [] }).score.length, 4);   // 소리가 없는 영상도 계산돼요
  });
  await check('롱폼 시리즈: 채널 목록 · 제안 검사 · 회차 정리 · 없는 채널/시리즈는 400', async () => {
    const { planErrors, normSeries } = await import('./series.mjs');
    assert.match(planErrors({ series: [] }), /비었/);
    assert.match(planErrors({ series: [{ title: 'A', format: 'f', episodes: [{ title: '1' }] }] }), /4개/);
    assert.equal(planErrors({ series: [{ title: 'A', format: 'f', episodes: [1, 2, 3, 4].map(n => ({ title: 'ep' + n })) }] }), '');
    const s = normSeries({ title: 'T', minutes: 99, episodes: [{ title: 'a' }, { title: '' }, { title: 'b', lfId: 'x' }] }, 'yt-wrestling');
    assert.equal(s.minutes, 6); assert.equal(s.episodes.length, 2); assert.deepEqual(s.episodes.map(e => e.n), [1, 2]); assert.equal(s.status, 'proposal');
    const ch = (await J('/series/channels')).d; assert.equal(ch.items.length, 6); assert.ok(ch.items.find(c => c.id === 'yt-asia')); assert.ok(ch.items.find(c => c.id === 'yt-wrestling').brand === 'matstory');
    const l = (await J('/series/list?ch=yt-christian')).d; assert.deepEqual(l.items, []); assert.equal(l.run, null);
    assert.equal((await J('/series/list?ch=nope')).r.status, 400);
    assert.equal((await J('/series/save', { id: 'nope' })).r.status, 400);
  });
  await check('플레이리스트: 설명란 타임라인에서 곡 목록 · 재편집 조각은 같은 영상이 연달아 안 나와요 · 썸네일 카피 규칙', () => {
    const t = parseTracklist('🎧\n0:00 Never Give Up\n4:11 Haunt\n7:42 Artist X - Song Y\n광고 줄', null, 600);
    assert.deepEqual(t.map(x => [x.title, x.artist, x.dur]), [['Never Give Up', '', '4:11'], ['Haunt', '', '3:31'], ['Song Y', 'Artist X', '2:18']]);
    assert.deepEqual(parseTracklist('타임라인 없음', null, 100), []);
    const s = planSegments([10, 4, 12], 'mix', 99);
    assert.ok(s.length >= 5 && s.every((x, i) => i === 0 || x.clip !== s[i - 1].clip || s.slice(i).every(y => y.clip === x.clip)));
    assert.deepEqual(planSegments([10, 4, 12], 'mix', 99), s);   // 시드가 같으면 같은 조합
    assert.notDeepEqual(planSegments([10, 4, 12], 'mix', 100), s);
    assert.deepEqual(thumbErrors({ top: '태클 한 번에 끝', bottom: '상대는 일어나지 못했다', bg: 'red' }), []);
    assert.equal(thumbErrors({ top: '그리고 이건 너무 긴 위 카피예요', bottom: 'x', bg: 'green' }).length, 3);
  });
  await check('하이라이트: 화면이 통째로 바뀌거나 밝기가 출렁이는 구간(중계 그래픽·카메라 휙)은 깎여요', () => {
    const n = 400, calm = Buffer.alloc(n * 144, 120), flash = Buffer.alloc(n * 144, 120);
    for (let i = 0; i < n; i++) for (let k = 0; k < 144; k++) { calm[i * 144 + k] = 120 + ((i * 7 + k) % 5); flash[i * 144 + k] = (i % 2 ? 40 : 200) + (k % 7); }   // flash = 프레임마다 크게 바뀜
    assert.equal(graphicFactor(calm, n, 100, 140).f, 1); assert.ok(graphicFactor(flash, n, 100, 140).f <= 0.35);
    assert.equal(graphicFactor(null, n, 100, 140).f, 1);
    const an = synth(120, [[40, 10], [90, 10]]); an.sig = Buffer.alloc(an.motion.length * 144, 120);
    for (let i = 85 * 4; i < 96 * 4; i++) for (let k = 0; k < 144; k++) an.sig[i * 144 + k] = i % 2 ? 30 : 220;
    const r = pickHighlights(an, { count: 2, len: 10 }), a = r.find(c => Math.abs(c.peak - 40) < 2), b = r.find(c => Math.abs(c.peak - 90) < 2);
    assert.ok(a && (!b || a.score > b.score * 2), JSON.stringify(r));
  });
  const HL_DIR = path.join(tmp, '하이라이트'), hlWait = async (id, timeout = 120000) => {
    const t0 = Date.now();
    for (;;) { const { d } = await J('/hl/' + encodeURIComponent(id)); if (!d.running && d.status !== 'queued') return d; if (Date.now() - t0 > timeout) throw new Error('하이라이트 시간 초과: ' + JSON.stringify(d).slice(0, 300)); await new Promise(r => setTimeout(r, 300)); }
  };
  const hlsrc = path.join(tmp, 'match.mp4');
  await run(FFMPEG, ['-hide_banner', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=gray:s=320x240:r=25:d=70,noise=alls=100:allf=t:enable='between(t,20,26)+between(t,48,54)'`,
    '-f', 'lavfi', '-i', `aevalsrc='0.02*sin(2*PI*220*t)+0.6*sin(2*PI*440*t)*(between(t,21,26)+between(t,49,54))':s=44100:d=70`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', hlsrc]);
  let HE, HJ, hlDetail;
  await check('하이라이트 찾기: 이미 받은 에피소드 영상으로 시작 → 분석 → 후보(썸네일 3장 + 미리보기)', async () => {
    const { d } = await J('/episodes', { title: '긴 경기', url: hlsrc, ranges: '0:01-0:05', channel: 'yt-wrestling' }); HE = d.ep;
    await J('/run', { ep: HE, step: 'research' });
    for (let i = 0; i < 100; i++) { const e = (await J('/status')).d.episodes.find(x => x.ep === HE); if (!e.running) break; await new Promise(r => setTimeout(r, 200)); }
    assert.equal((await J('/hl/start', { url: 'ftp://x' })).r.status, 400);
    assert.equal((await J('/hl/start', { episode: 'nope' })).r.status, 404);
    const st = await J('/hl/start', { episode: HE, count: 4, len: 10 }); assert.equal(st.r.status, 200, JSON.stringify(st.d)); HJ = st.d.id;
    assert.equal((await J('/hl/start', { episode: HE })).r.status, 400);   // 이미 돌고 있을 땐 거절
    hlDetail = await hlWait(HJ); assert.equal(hlDetail.status, 'done', hlDetail.error + hlDetail.log);
    assert.ok(hlDetail.candidates.length >= 2 && hlDetail.candidates.length <= 4);
    const top = hlDetail.candidates.slice(0, 2).map(c => c.peak).sort((a, b) => a - b);
    assert.ok(top[0] > 19 && top[0] < 27 && top[1] > 47 && top[1] < 55, '상위 둘이 노이즈 구간이어야 해요: ' + top);
    for (const c of hlDetail.candidates) { assert.equal(c.thumbs.length, 3); assert.ok(c.preview); assert.ok(c.b - c.a === 10); for (const f of [...c.thumbs, c.preview]) assert.ok(fs.existsSync(path.join(HL_DIR, HJ, f)), f); }
    assert.ok(fs.existsSync(path.join(HL_DIR, HJ, '원본.mp4')) && fs.existsSync(path.join(HL_DIR, HJ, '분석.json')));
    const list = (await J('/hl/list')).d; assert.ok(list.jobs.some(j => j.id === HJ && j.found === hlDetail.candidates.length));
    assert.equal((await J('/hl/nope')).r.status, 404);
  });
  await check('하이라이트: 개수·길이만 바꿔 다시 고르기(분석은 그대로) + 파일 서빙 · 경로 막기', async () => {
    const mt = fs.statSync(path.join(HL_DIR, HJ, '분석.json')).mtimeMs;
    const { r } = await J(`/hl/${encodeURIComponent(HJ)}/pick`, { count: 3, len: 7 }); assert.equal(r.status, 200);
    const d = await hlWait(HJ); assert.equal(d.status, 'done', d.error); assert.equal(fs.statSync(path.join(HL_DIR, HJ, '분석.json')).mtimeMs, mt);
    assert.ok(d.candidates.length <= 3 && d.candidates.every(c => c.b - c.a === 7)); assert.match(d.log, /이미 분석한 영상/);
    hlDetail = d;
    const f = p => fetch(`${B}/hl/${encodeURIComponent(HJ)}/file?path=${encodeURIComponent(p)}`);
    const t = await f(d.candidates[0].thumbs[0]); assert.equal(t.status, 200); assert.equal(t.headers.get('content-type'), 'image/jpeg'); assert.ok((await t.arrayBuffer()).byteLength > 500);
    const v = await fetch(`${B}/hl/${encodeURIComponent(HJ)}/file?path=${encodeURIComponent(d.candidates[0].preview)}`, { headers: { Range: 'bytes=0-99' } }); assert.equal(v.status, 206); assert.equal(v.headers.get('content-type'), 'video/mp4');
    for (const bad of ['../job.json', '../../data/' + HE + '/state.json', '/etc/hosts', '후보/../../' + HE, '', '후보']) assert.ok([403, 404].includes((await f(bad)).status), '막혀야 해요: ' + bad);
    assert.equal((await f('../job.json')).status, 403);
    assert.equal((await fetch(`${B}/hl/${encodeURIComponent('../' + HE)}/file?path=x`)).status, 404);
  });
  await check('하이라이트 → 에피소드: 각각(each) = 후보마다 에피소드 하나, 구간 3분 이하', async () => {
    const c = hlDetail.candidates, picks = c.slice(0, 2).map(x => ({ a: x.a, b: x.b, rank: x.rank }));
    const { r, d } = await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'each', picks, channel: 'yt-politics' }); assert.equal(r.status, 200, JSON.stringify(d));
    assert.equal(d.episodes.length, 2); const eps = (await J('/status')).d.episodes;
    for (const [i, m] of d.episodes.entries()) {
      const e = eps.find(x => x.ep === m.ep); assert.ok(e, m.ep); assert.equal(e.channel, 'yt-politics'); assert.equal(e.title, `긴 경기 하이라이트 ${picks[i].rank}`);
      assert.equal(e.sources.length, 1); assert.equal(e.sources[0].ranges.length, 1); const [x, y] = rangeSecs(e.sources[0].ranges[0]); assert.ok(y - x <= 180 && x === picks[i].a && y === picks[i].b);
    }
    assert.equal((await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'each', picks: [{ a: 5, b: 5 }] })).r.status, 400);
    assert.equal((await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'each', picks: [{ a: 0, b: 200 }] })).r.status, 400);
    assert.equal((await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'each', picks: [{ a: 60, b: 80 }] })).r.status, 400);
    assert.equal((await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'x', picks })).r.status, 400);
    assert.equal((await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'each', picks: [] })).r.status, 400);
  });
  await check('하이라이트 → 에피소드: 합치기(merge) = 에피소드 하나, 구간은 시간 순서', async () => {
    const picks = [{ a: 48, b: 55, rank: 1 }, { a: 12, b: 19, rank: 2 }, { a: 30, b: 37, rank: 3 }];
    const { r, d } = await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'merge', picks }); assert.equal(r.status, 200, JSON.stringify(d));
    assert.equal(d.episodes.length, 1); assert.deepEqual(d.episodes[0].ranges, ['0:12-0:19', '0:30-0:37', '0:48-0:55']); assert.equal(d.warnings.length, 0);
    const e = (await J('/status')).d.episodes.find(x => x.ep === d.episodes[0].ep); assert.equal(e.title, '긴 경기 하이라이트 모음'); assert.equal(e.channel, 'yt-wrestling'); assert.deepEqual(e.sources[0].ranges, d.episodes[0].ranges);
    const many = await J(`/hl/${encodeURIComponent(HJ)}/make`, { mode: 'merge', picks: Array.from({ length: 6 }, (_, i) => ({ a: i * 10, b: i * 10 + 10 })) }); assert.equal(many.d.warnings.length, 0, '60초는 쇼츠 한도(3분) 안');
  });
  await check('하이라이트 → 에피소드(링크 영상): 받아 둔 통영상을 하드링크로 붙이고 소스 확인·영상 받기는 끝난 상태', async () => {
    await stop();
    const fid = '가짜 링크 영상', fdir = path.join(HL_DIR, fid); fs.mkdirSync(path.join(fdir, '후보'), { recursive: true }); fs.mkdirSync(path.join(fdir, '원본/자막'), { recursive: true });
    fs.copyFileSync(hlsrc, path.join(fdir, '원본.mp4')); fs.writeFileSync(path.join(fdir, '원본/자막/abc123.en.vtt'), 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nhello there\n');
    fs.writeFileSync(path.join(fdir, 'job.json'), JSON.stringify({ id: fid, title: '가짜 링크 영상', url: 'https://www.youtube.com/watch?v=abc123', videoId: 'abc123', duration: 70, channel: 'Chan', license: null, created: Date.now(), status: 'done', progress: 1, count: 8, len: 10, candidates: [], subFile: '원본/자막/abc123.en.vtt' }));
    await start();
    const { r, d } = await J(`/hl/${encodeURIComponent(fid)}/make`, { mode: 'each', picks: [{ a: 20, b: 30 }] }); assert.equal(r.status, 200, JSON.stringify(d));
    const dir = path.join(tmp, 'data', d.episodes[0].ep), full = path.join(dir, '원본/full_1.mp4');
    assert.ok(fs.existsSync(full)); assert.equal(fs.statSync(full).ino, fs.statSync(path.join(fdir, '원본.mp4')).ino, '하드링크여야 해요');
    const info = JSON.parse(fs.readFileSync(path.join(dir, '소스.json'), 'utf8'))[0];
    assert.equal(info.full, '원본/full_1.mp4'); assert.equal(info.url, 'https://www.youtube.com/watch?v=abc123'); assert.deepEqual(info.ranges, ['0:20-0:30']); assert.equal(info.local, false); assert.ok(fs.existsSync(path.join(dir, info.subFile)));
    const e = (await J('/status')).d.episodes.find(x => x.ep === d.episodes[0].ep);
    assert.equal(step(e, 'research').status, 'done'); assert.equal(step(e, 'download').status, 'done'); assert.ok(step(e, 'download').outputs[0].exists); assert.equal(step(e, 'clip').status, 'todo');
    await J('/run', { ep: e.ep, step: 'clip' });   // 받기 없이 곧바로 자르기
    for (let i = 0; i < 150; i++) { const x = (await J('/status')).d.episodes.find(y => y.ep === e.ep); if (!x.running) break; await new Promise(r => setTimeout(r, 200)); }
    const e2 = (await J('/status')).d.episodes.find(x => x.ep === e.ep); assert.equal(step(e2, 'clip').status, 'done', step(e2, 'clip').error);
    assert.ok(step(e2, 'clip').outputs.length === 1 && step(e2, 'clip').outputs[0].exists);
  });
  await check('/preview 견본: 룩×팩 조합마다 540x960 약 4초 mp4 · 같은 입력은 캐시 · 없는 에피소드/룩/팩 거절 · 에피소드 단계는 그대로', async () => {
    await stop(); await start();
    const all0 = (await J('/status')).d.episodes, e0 = all0.find(x => step(x, 'download').status === 'done'); assert.ok(e0, '받기가 끝난 에피소드가 있어야 해요');
    const stateOf = async () => { const x = (await J('/status')).d.episodes.find(y => y.ep === e0.ep); return JSON.stringify({ running: x.running, look: x.look, fxPack: x.fxPack, round: x.round, steps: x.steps.map(s => [s.id, s.status, s.error || '', s.outputs.map(o => [o.path, o.exists, o.mtime])]) }); };
    const before = await stateOf();
    const combos = [['yt-mat', 'match'], ['yt-raw', 'raw'], ['yt-steps', 'steps'], ['yt-words', 'words'], ['yt-tags', 'tags'], ['yt-christian', 'calm'], ['yt-politics', 'punch'], ['yt-wrestling', 'none']];
    const made = {};
    for (const [look, pack] of combos) {
      const { r, d } = await J('/preview', { ep: e0.ep, look, pack, times: '0:01 벽처럼 서기', labels: ['낮추기', '밀기'] }); assert.equal(r.status, 200, look + '/' + pack + ' ' + JSON.stringify(d));
      assert.equal(d.ok, true); assert.ok(new RegExp(`^미리보기/${look}-${pack}-[0-9a-f]{10}\\.mp4$`).test(d.path), d.path);
      const f = path.join(tmp, 'data', e0.ep, d.path), pr = await probe(f);
      assert.equal(pr.width, 540, look); assert.equal(pr.height, 960, look); assert.ok(pr.hasAudio, look + ' 소리');
      assert.ok(pr.duration > (pack === 'raw' ? 4.0 : 3.5) && pr.duration < (pack === 'raw' ? 4.6 : 4.6), look + ' 길이 ' + pr.duration);
      const g = await fetch(B + '/file?ep=' + encodeURIComponent(e0.ep) + '&path=' + encodeURIComponent(d.path)); assert.equal(g.status, 200); assert.equal(g.headers.get('content-type'), 'video/mp4'); await g.arrayBuffer();
      made[look] = { path: d.path, mtime: fs.statSync(f).mtimeMs };
    }
    const again = await J('/preview', { ep: e0.ep, look: 'yt-mat', pack: 'match', times: '0:01 벽처럼 서기', labels: ['낮추기', '밀기'] });
    assert.equal(again.r.status, 200); assert.equal(again.d.cached, true); assert.equal(again.d.path, made['yt-mat'].path); assert.equal(fs.statSync(path.join(tmp, 'data', e0.ep, again.d.path)).mtimeMs, made['yt-mat'].mtime, '캐시를 다시 만들면 안 돼요');
    assert.notEqual((await J('/preview', { ep: e0.ep, look: 'yt-mat', pack: 'punch' })).d.path, made['yt-mat'].path, '팩이 다르면 다른 파일');
    assert.equal((await J('/preview', { ep: 'nope', look: 'yt-mat', pack: 'match' })).r.status, 404);
    assert.equal((await J('/preview', { ep: e0.ep, look: 'yt-zzz', pack: 'match' })).r.status, 400);
    assert.equal((await J('/preview', { ep: e0.ep, look: 'yt-mat', pack: 'zzz' })).r.status, 400);
    assert.equal((await J('/preview', { ep: e0.ep, look: 'yt-mat', pack: 'tags', times: 'abc' })).r.status, 400);
    const nov = await J('/episodes', { title: '받기 전', url: 'https://example.com/x', ranges: '0:00-0:05' });
    const none = await J('/preview', { ep: nov.d.ep, look: 'yt-mat', pack: 'match' }); assert.equal(none.r.status, 400); assert.match(none.d.error, /먼저/);
    // 새 요청이 오면 옛 요청은 멈추거나(409) 이미 끝나 있어요 · 마지막 요청은 꼭 만들어져요
    const p1 = J('/preview', { ep: e0.ep, look: 'yt-tags', pack: 'tags', times: '0:02 휙' }); await new Promise(r => setTimeout(r, 120));
    const p2 = J('/preview', { ep: e0.ep, look: 'yt-tags', pack: 'punch', times: '0:02 휙' });
    const [r1, r2] = await Promise.all([p1, p2]); assert.ok([200, 409].includes(r1.r.status), 'p1 ' + r1.r.status + JSON.stringify(r1.d)); assert.equal(r2.r.status, 200, JSON.stringify(r2.d));
    assert.ok(!fs.readdirSync(path.join(tmp, 'data', e0.ep, '미리보기')).some(f => f.startsWith('.tmp-')), '임시 폴더가 남으면 안 돼요');
    assert.equal(await stateOf(), before, '견본은 에피소드 단계·결과 파일을 바꾸면 안 돼요');
  });
  await check('에피소드 완전히 지우기: 휴지통 폴더로 옮기고 /status 에서 사라져요 (+ 없는 에피소드·경로 검사)', async () => {
    await stop(); await start();
    assert.equal((await J('/health')).d.api, API_WANT);
    const mk = await J('/episodes', { title: '지울 주제', url: 'https://example.com/x', ranges: '0:00-0:05' }); assert.equal(mk.r.status, 200, JSON.stringify(mk.d));
    const name = mk.d.ep, dir = path.join(tmp, 'data', name), trash = path.join(tmp, 'trash');
    fs.writeFileSync(path.join(dir, '원본', 'keep.txt'), 'hi'); assert.ok(fs.existsSync(dir));
    assert.equal((await J('/episode/delete', { ep: 'nope' })).r.status, 404);
    assert.equal((await J('/episode/delete', {})).r.status, 404);
    assert.equal((await J('/episode/delete', { ep: '../home' })).r.status, 404);
    assert.ok(fs.existsSync(dir), '잘못된 요청에 폴더가 남아야 해요');
    const { r, d } = await J('/episode/delete', { ep: name }); assert.equal(r.status, 200, JSON.stringify(d));
    assert.equal(d.ok, true); assert.ok(d.trashed.startsWith(trash + path.sep), d.trashed);
    assert.ok(!fs.existsSync(dir), '데이터 폴더에서 빠져야 해요'); assert.equal(fs.readFileSync(path.join(d.trashed, '원본', 'keep.txt'), 'utf8'), 'hi');
    assert.ok(!(await J('/status')).d.episodes.some(x => x.ep === name));
    assert.equal((await J('/episode/delete', { ep: name })).r.status, 404, '두 번째는 없는 에피소드');
    { const g = (await J('/status')).d.deleted.find(x => x.ep === name); assert.equal(g.id, 'ep-' + name); assert.equal(g.trash, d.trashed); }
    // '복구해'를 눌러야만 폴더가 돌아와요 · 다시 지우면 또 빠져요
    { const b = await J('/episode/restore', { id: 'ep-' + name }); assert.equal(b.d.files, 1, JSON.stringify(b.d)); assert.equal(fs.readFileSync(path.join(dir, '원본', 'keep.txt'), 'utf8'), 'hi');
      const s = (await J('/status')).d; assert.ok(s.episodes.some(x => x.ep === name)); assert.ok(!s.deleted.some(x => x.ep === name));
      assert.equal((await J('/episode/delete', { ep: name })).r.status, 200); assert.ok(!fs.existsSync(dir)); }
    // 다시 켜도 안 살아나요
    await stop(); await start(); assert.ok(!(await J('/status')).d.episodes.some(x => x.ep === name));
  });
  await check('에피소드 폴더를 밖에서 지웠으면: /status 에서 빠지고, 지우기도 오류 없이 돼요', async () => {
    const one = await J('/episodes', { title: '밖에서 지울 주제', url: 'https://example.com/y', ranges: '0:00-0:05' }); assert.equal(one.r.status, 200, JSON.stringify(one.d));
    const two = await J('/episodes', { title: '밖에서 지울 주제 둘', url: 'https://example.com/z', ranges: '0:00-0:05' }); assert.equal(two.r.status, 200, JSON.stringify(two.d));
    fs.rmSync(path.join(tmp, 'data', one.d.ep), { recursive: true, force: true });
    const del = await J('/episode/delete', { ep: one.d.ep }); assert.equal(del.r.status, 200, JSON.stringify(del.d)); assert.equal(del.d.trashed, null);
    fs.rmSync(path.join(tmp, 'data', two.d.ep), { recursive: true, force: true });
    assert.ok(!(await J('/status')).d.episodes.some(x => x.ep === two.d.ep), '폴더가 없으면 목록에서 빠져야 해요');
  });
  await check('최종 효과 사진 넣기: picsClean 정리 · 4모드(카드·꽉·통째로·위 절반)가 그 구간에만 얹힘 · POST /fxpic 업로드', async () => {
    const { picsClean, picFilter } = await import('./ai.mjs');
    const c = picsClean([{ f: '편집/사진/a.jpg', a: -3, b: 99, mode: 'zzz', s: 5000 }, { f: '../../etc/passwd', a: 1, b: 2 }, { f: '편집/사진/b.png', a: 3, b: 3.1 }], 8);
    assert.equal(c.length, 1); assert.deepEqual([c[0].a, c[0].b, c[0].mode, c[0].s], [0, 8, 'card', 1000]);
    const D = path.join(tmp, 'pics'); fs.mkdirSync(D, { recursive: true });
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x204060:s=1080x1920:r=30:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(D, 'base.mp4')]);
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=800x600', '-frames:v', '1', path.join(D, 'r.jpg')]);
    const pics = picsClean(['card', 'full', 'fit', 'top'].map((mode, k) => ({ f: '편집/사진/r.jpg', a: k, b: k + 0.8, mode })), 4).map(p => ({ ...p, file: path.join(D, 'r.jpg') }));
    const pf = picFilter(pics, { vy: 470, vh: 970 }, 1, 'pv0');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(D, 'base.mp4'), ...pf.inputs, '-filter_complex', ['[0:v]null[pv0]', ...pf.chains, `[${pf.out}]null[vo]`].join(';'), '-map', '[vo]', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', path.join(D, 'out.mp4')]);
    const px = async (t, x, y) => { const f = path.join(D, `p${t}.raw`); await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(t), '-i', path.join(D, 'out.mp4'), '-frames:v', '1', '-vf', `crop=4:4:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', f]); return [...fs.readFileSync(f)]; };
    const red = v => v[0] > 180 && v[1] < 80 && v[2] < 80, base = v => Math.abs(v[0] - 0x20) < 20 && Math.abs(v[2] - 0x60) < 20;
    assert.ok(red(await px(0.5, 540, 900)), '카드: 가운데 빨강'); assert.ok(base(await px(0.5, 540, 200)), '카드: 위 칸은 그대로');
    assert.ok(red(await px(1.5, 100, 600)), '꽉 채우기: 경기 화면 칸 덮음'); assert.ok(base(await px(1.5, 540, 1700)), '꽉 채우기: 경기 화면 밖은 그대로');
    assert.ok(red(await px(2.5, 540, 950)), '통째로: 가운데 빨강');
    assert.ok(red(await px(3.5, 540, 600)), '위 절반: 위쪽 빨강'); assert.ok(base(await px(3.5, 540, 1300)), '위 절반: 아래쪽은 경기 그대로');
    assert.ok(base(await px(0.95, 540, 900)) && base(await px(3.95, 540, 600)), '구간이 끝나면 사라져요');
    await waitIdle();
    const ep = (await J('/status')).d.episodes[0].ep;
    const bad = await fetch(`${B}/fxpic?ep=${encodeURIComponent(ep)}&name=x.txt`, { method: 'POST', body: 'hi' }); assert.equal(bad.status, 400);
    const up = await fetch(`${B}/fxpic?ep=${encodeURIComponent(ep)}&name=me.png`, { method: 'POST', body: PNG }), u = await up.json();
    assert.equal(up.status, 200, JSON.stringify(u)); assert.match(u.f, /^편집\/사진\/p_\w+\.png$/);
  });
  await check('최종 효과 밈 넣기: 움직이는 밈(mp4)이 구간 동안 되풀이 · 밈 소리 섞임 · 스티커 · GIF 업로드 → mp4+표지 · 밈 서랍(/memesave·/memes·/memefile·/memeuse)', async () => {
    const { picsClean, picFilter, picAudio } = await import('./ai.mjs');
    const c = picsClean([{ f: '편집/사진/m.mp4', a: 0.5, b: 2.5, mode: 'sticker' }, { f: '편집/사진/n.mp4', a: 3, b: 4, snd: false }, { f: '편집/사진/x.gif', a: 1, b: 2 }], 4);
    assert.equal(c.length, 2); assert.deepEqual([c[0].mode, c[0].snd, c[1].snd], ['sticker', true, false]);
    const D = path.join(tmp, 'memes'); fs.mkdirSync(D, { recursive: true });
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x204060:s=1080x1920:r=30:d=4', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(D, 'base.mp4')]);
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=400x400:r=30:d=1', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', path.join(D, 'm.mp4')]);
    const pics = [{ ...c[0], x: 540, y: 900, file: path.join(D, 'm.mp4') }], pf = picFilter(pics, { vy: 470, vh: 970 }, 1, 'pv0');
    assert.equal(pf.auds.length, 1);
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(D, 'base.mp4'), ...pf.inputs, '-filter_complex', ['[0:v]null[pv0]', ...pf.chains, `[${pf.out}]null[vo]`].join(';') + picAudio(pf.auds, '0:a', 'ao'),
      '-map', '[vo]', '-map', '[ao]', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', path.join(D, 'out.mp4')]);
    const px = async (t, x, y) => { const f = path.join(D, `p${t}.raw`); await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(t), '-i', path.join(D, 'out.mp4'), '-frames:v', '1', '-vf', `crop=4:4:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', f]); return [...fs.readFileSync(f)]; };
    const green = v => v[1] > 180 && v[0] < 80 && v[2] < 80, base = v => Math.abs(v[0] - 0x20) < 20 && Math.abs(v[2] - 0x60) < 20;
    assert.ok(green(await px(1.0, 540, 900)), '스티커: 밈이 보여요'); assert.ok(green(await px(2.2, 540, 900)), '밈(1초)보다 구간이 길면 되풀이');
    assert.ok(base(await px(1.0, 540, 600)), '스티커: 테두리 없음 (밈 바깥은 그대로)'); assert.ok(base(await px(2.8, 540, 900)), '구간이 끝나면 사라져요');
    const pcm = path.join(D, 'a.raw'); await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(D, 'out.mp4'), '-ac', '1', '-ar', '8000', '-f', 's16le', pcm]);
    const S = new Int16Array(fs.readFileSync(pcm).buffer.slice(0)), rms = (a, b) => { let t = 0, n = 0; for (let i = Math.round(a * 8000); i < Math.round(b * 8000); i++) { t += S[i] * S[i]; n++; } return Math.sqrt(t / n); };
    assert.ok(rms(0.7, 2.3) > 1000, '밈 소리가 들려요 ' + rms(0.7, 2.3)); assert.ok(rms(3, 3.8) < 100, '구간 밖은 조용 ' + rms(3, 3.8));
    // 업로드: 움직이는 GIF → mp4 + 표지, 한 장짜리 GIF → png
    await waitIdle();
    const ep = (await J('/status')).d.episodes[0].ep, E = enc => `${B}${enc}`, epQ = encodeURIComponent(ep);
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x120:r=10:d=0.6', path.join(D, 'm.gif')]);
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64', '-frames:v', '1', path.join(D, 'one.gif')]);
    const g = await (await fetch(E(`/fxpic?ep=${epQ}&name=m.gif`), { method: 'POST', body: fs.readFileSync(path.join(D, 'm.gif')) })).json();
    assert.match(g.f || '', /^편집\/사진\/p_\w+\.mp4$/, JSON.stringify(g)); assert.equal(g.vid, true); assert.equal(g.snd, false); assert.ok(g.len >= 0.4 && g.len <= 0.8, 'len ' + g.len);
    const epDir = path.join(tmp, 'data', ep); assert.ok(fs.existsSync(path.join(epDir, g.f.replace(/\.mp4$/, '.jpg'))), '표지 jpg');
    assert.ok(/Audio:/.test((await probe(path.join(epDir, g.f))).raw), '소리 없는 밈도 무음 소리 길이 있어야 섞을 수 있어요');
    const o = await (await fetch(E(`/fxpic?ep=${epQ}&name=one.gif`), { method: 'POST', body: fs.readFileSync(path.join(D, 'one.gif')) })).json();
    assert.match(o.f || '', /^편집\/사진\/p_\w+\.png$/, JSON.stringify(o));
    // 밈 서랍
    const sv = await (await fetch(E(`/memesave?ep=${epQ}&f=${encodeURIComponent(g.f)}&name=${encodeURIComponent('웃긴 짤.gif')}`), { method: 'POST' })).json();
    assert.equal(sv.name, '웃긴 짤.mp4', JSON.stringify(sv)); assert.ok(fs.existsSync(path.join(tmp, 'home', '밈', '웃긴 짤.mp4')));
    const sv2 = await (await fetch(E(`/memesave?ep=${epQ}&f=${encodeURIComponent(g.f)}&name=${encodeURIComponent('웃긴 짤')}`), { method: 'POST' })).json(); assert.equal(sv2.name, '웃긴 짤 2.mp4');
    assert.equal((await fetch(E(`/memesave?ep=${epQ}&f=${encodeURIComponent('../state.json')}`), { method: 'POST' })).status, 404);
    const ml = (await J('/memes')).d; assert.ok(ml.list.some(x => x.name === '웃긴 짤.mp4' && x.kind === 'vid'), JSON.stringify(ml));
    const mf = await fetch(E(`/memefile?name=${encodeURIComponent('웃긴 짤.mp4')}`)); assert.equal(mf.status, 200); assert.equal(mf.headers.get('content-type'), 'video/mp4');
    assert.equal((await fetch(E(`/memefile?name=${encodeURIComponent('../../data')}`))).status, 400);
    const mu = await (await fetch(E(`/memeuse?ep=${epQ}&name=${encodeURIComponent('웃긴 짤.mp4')}`), { method: 'POST' })).json();
    assert.match(mu.f || '', /^편집\/사진\/p_\w+\.mp4$/, JSON.stringify(mu)); assert.notEqual(mu.f, g.f);
    assert.equal((await fetch(E(`/memeuse?ep=${epQ}&name=nope.gif`), { method: 'POST' })).status, 404);
  });
  await check('원본 박힌 자막 자연스럽게 없애기: 검은 여백 자막 자동 감지 · 순수 검정/배경 선형 복원/잘라내기 ffmpeg 실측 · GET /subclean · POST /subclean/detect', async () => {
    const { subCleanFilter, detectSubClean } = await import('./ai.mjs');
    const D = path.join(tmp, 'subclean'); fs.mkdirSync(D, { recursive: true });
    // 1) 검은 여백 아래 흰 영어 자막이 박힌 1080x1920 (mat 틀: 영상 y=470..1440, 그중 y=1300..1440 검은 레터박스 + 흰 영어 자막)
    const barVid = path.join(D, 'bar.mp4');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=1080x1920:r=15:d=2',
      '-vf', "drawbox=x=0:y=470:w=1080:h=830:color=0x2c6ca8:t=fill,drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:text='Carolyn could lock his arms around':fontcolor=white:fontsize=54:x=40:y=1330:enable='lt(t,1)',drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:text='their bodies on the mat right now':fontcolor=white:fontsize=54:x=60:y=1330:enable='gte(t,1)'",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', barVid]);
    const fakeE = { dir: D, s: { look: 'yt-mat', channel: 'yt-wrestling' }, p: (...a) => path.join(D, ...a) };
    fs.mkdirSync(path.join(D, '편집'), { recursive: true });
    fs.writeFileSync(path.join(D, '편집/AI컷.json'), JSON.stringify({ duration: 2, cuts: [{ a: 0, b: 2, speed: 1, out: [0, 2] }] }));
    fs.copyFileSync(barVid, path.join(D, '편집/AI1차컷.mp4'));
    const det = await detectSubClean(fakeE, { log() {}, aborted: () => false, setChild() {} }, { strict: true });
    assert.equal(det.found, true, '검은 여백 영어 자막을 자동 감지해야 해요: ' + JSON.stringify(det));
    assert.equal(det.boxes[0].kind, 'bar'); assert.ok(det.boxes[0].y >= 1296 && det.boxes[0].y <= 1324, '밝은 영상 경계 아래 스냅: ' + det.boxes[0].y);
    const lay = { vy: 470, vh: 970 };
    const px = async (f, x, y, w = 8, h = 8) => { const r = path.join(D, `px_${x}_${y}.raw`); await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '0.4', '-i', f, '-frames:v', '1', '-vf', `crop=${w}:${h}:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', r]); return [...fs.readFileSync(r)]; };
    // auto(검은 띠) 적용: 흰 글자는 완전히 사라지고(luma < 10) 위쪽 파란 영상은 그대로
    const sfBar = subCleanFilter('[0:v]', 'vo', 1080, 1920, det.boxes, 'auto', lay);
    const barOut = path.join(D, 'bar_clean.mp4');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', barVid, '-filter_complex', sfBar.chains.join(';'), '-map', sfBar.out, '-c:v', 'libx264', '-preset', 'ultrafast', barOut]);
    const barSub = await px(barOut, 200, 1340, 600, 48), barTop = await px(barOut, 540, 1240);
    assert.ok(Math.max(...barSub) < 12, '검은 여백 흰 영어 자막이 흐림 없이 순수 검정으로 사라져야 해요: ' + barSub);
    assert.ok(barTop[2] > 140 && barTop[0] < 80, '위쪽 파란 경기 영상은 그대로: ' + barTop);
    // crop(잘라내기) 적용: 검은 띠가 잘리고 파란 영상이 y=1410 까지 꽉 참
    const sfCrop = subCleanFilter('[0:v]', 'vo', 1080, 1920, det.boxes, 'crop', lay);
    const cropOut = path.join(D, 'bar_crop.mp4');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', barVid, '-filter_complex', sfCrop.chains.join(';'), '-map', sfCrop.out, '-c:v', 'libx264', '-preset', 'ultrafast', cropOut]);
    const cropBot = await px(cropOut, 540, 1400);
    assert.ok(cropBot[2] > 140 && cropBot[0] < 80, '잘라내기 모드: 파란 영상이 아래 끝까지 채워짐: ' + cropBot);
    // 2) 컬러 장면 위 가장자리까지 닿는 흰 자막: blend(maskedmerge 선형 복원)로 흰 글자 없이 배경색 복원
    const scVid = path.join(D, 'scene.mp4');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=1080x1920:r=15:d=2',
      '-vf', "drawbox=x=0:y=470:w=1080:h=970:color=0x8a4b2a:t=fill,drawtext=fontfile=/System/Library/Fonts/Helvetica.ttc:text='Carolyn could lock his arms around their':fontcolor=white:fontsize=56:borderw=3:bordercolor=black:x=0:y=1280",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', scVid]);
    const sfBlend = subCleanFilter('[0:v]', 'vo', 1080, 1920, [{ x: 0, y: 1264, w: 1080, h: 100, kind: 'scene' }], 'blend', lay);
    const blendOut = path.join(D, 'scene_blend.mp4');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', scVid, '-filter_complex', sfBlend.chains.join(';'), '-map', sfBlend.out, '-c:v', 'libx264', '-preset', 'ultrafast', blendOut]);
    const scPix = await px(blendOut, 100, 1280, 880, 60);
    assert.ok(Math.abs(scPix[0] - 0x8a) < 18 && Math.abs(scPix[1] - 0x4b) < 18 && Math.abs(scPix[2] - 0x2a) < 18, '컬러 배경 위 자막이 배경색으로 자연스럽게 복원: ' + scPix);
    // 서버 API 확인: /subclean 및 /subclean/detect (1차 컷 없으면 409)
    await waitIdle();
    const ep = (await J('/status')).d.episodes[0].ep;
    assert.equal((await J('/subclean?ep=' + encodeURIComponent(ep))).r.status, 409);
    const epDir = path.join(tmp, 'data', ep);
    fs.mkdirSync(path.join(epDir, '편집'), { recursive: true });
    fs.writeFileSync(path.join(epDir, '편집/AI컷.json'), JSON.stringify({ duration: 2, cuts: [{ a: 0, b: 2, speed: 1, out: [0, 2] }] }));
    fs.copyFileSync(barVid, path.join(epDir, '편집/AI1차컷.mp4'));
    const gsc = await J('/subclean?ep=' + encodeURIComponent(ep));
    assert.equal(gsc.r.status, 200, JSON.stringify(gsc.d)); assert.equal(gsc.d.vy, 470); assert.equal(gsc.d.vh, 970);
    const dsc = await J('/subclean/detect', { ep });
    assert.equal(dsc.r.status, 200, JSON.stringify(dsc.d)); assert.equal(dsc.d.found, true); assert.equal(dsc.d.boxes[0].kind, 'bar');
  });
  await check('효과 입히기(/fxv): 허용 폴더 밖·영상 아님은 거절, 열면 작업용 영상 준비, 목록은 프레임 순서로 저장, 원본 그대로', async () => {
    const up = path.join(tmp, 'home', '업로드'); fs.mkdirSync(up, { recursive: true });
    const src = path.join(up, '202612230000_효과 시험.mp4');
    await run(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=25:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', src]); const size = fs.statSync(src).size;
    assert.equal((await J('/fxv/open', { path: '/etc/hosts' })).r.status, 400);
    const out = path.join(tmp, '밖.mp4'); fs.copyFileSync(src, out); assert.equal((await J('/fxv/open', { path: out })).r.status, 403);
    assert.equal((await J('/fxv/없는것')).r.status, 404);
    assert.ok((await J('/fxv/list')).d.videos.some(v => v.path === src && v.name === '효과 시험'));
    const o = await J('/fxv/open', { path: src, name: '효과 시험' }); assert.equal(o.r.status, 200, JSON.stringify(o.d));
    let x; for (let i = 0; i < 120; i++) { x = (await J('/fxv/' + o.d.id)).d; if (x.run?.status !== 'running') break; await new Promise(r => setTimeout(r, 250)); }
    assert.equal(x.run.status, 'done', JSON.stringify(x.run)); assert.ok(x.frames > 20 && x.w > 0 && x.h > 0);
    const who = [{ x: 100, y: 100, dx: 50, dy: 0 }], sv = await J(`/fxv/${o.d.id}/save`, { list: [{ f: 30, who }, { f: 5, who }] });
    assert.equal(sv.r.status, 200, JSON.stringify(sv.d)); assert.deepEqual((await J('/fxv/' + o.d.id)).d.list.map(m => m.f), [5, 30]);
    assert.equal((await J('/fxv/open', { path: src })).d.id, o.d.id, '같은 영상은 하던 작업을 이어서');
    assert.equal(fs.statSync(src).size, size);
  });
  await check('유튜브 초기화(/reset): 돌고 있으면 409로 아무것도 안 옮기고, 아니면 에피소드·하이라이트를 휴지통 한 폴더로 (+ 재시작해도 비어 있음)', async () => {
    await waitIdle();
    const trash = path.join(tmp, 'trash'), dataDir = path.join(tmp, 'data'), before = (await J('/status')).d.episodes.map(x => x.ep).sort();
    const hlBefore = (await J('/hl/list')).d.jobs.map(j => j.id).sort();
    assert.ok(before.length >= 1 && hlBefore.length >= 1, '지울 게 있어야 해요');
    assert.equal((await J('/reset', {})).r.status, 400); assert.equal((await J('/reset', { scope: 'blog' })).r.status, 400);
    const trashBefore = fs.existsSync(trash) ? fs.readdirSync(trash).sort() : [];
    const run = await J('/run', { ep: before[0], steps: ['rough', 'fx'] }); assert.equal(run.r.status, 200, JSON.stringify(run.d));
    const busy = await J('/reset', { scope: 'youtube' }); assert.equal(busy.r.status, 409, JSON.stringify(busy.d)); assert.match(busy.d.error, /영상 단계/);
    const sw = await J('/ai/engine', { engine: 'codex' }); assert.equal(sw.r.status, 200, '작업이 돌고 있어도 AI 엔진은 바꿀 수 있어요 ' + JSON.stringify(sw.d));
    assert.equal(sw.d.selected, 'codex'); assert.ok(sw.d.running.length >= 1, '돌고 있는 작업을 알려 줘요'); assert.equal((await J('/ai/engine', { engine: 'nope' })).r.status, 400);
    assert.deepEqual((await J('/status')).d.episodes.map(x => x.ep).sort(), before, '막혔을 땐 아무것도 안 옮겨요');
    for (const n of before) assert.ok(fs.existsSync(path.join(dataDir, n)));
    assert.deepEqual(fs.existsSync(trash) ? fs.readdirSync(trash).sort() : [], trashBefore, '휴지통도 그대로');
    await waitIdle();
    const { r, d } = await J('/reset', { scope: 'youtube' }); assert.equal(r.status, 200, JSON.stringify(d));
    assert.equal(d.ok, true); assert.equal(d.episodes, before.length); assert.equal(d.highlights, hlBefore.length);
    assert.match(path.basename(d.trashed), /^유투브 초기화 \d{8}-\d{6}$/); assert.equal(path.dirname(d.trashed), trash);
    assert.deepEqual(fs.readdirSync(path.join(d.trashed, '에피소드')).sort(), before);
    assert.deepEqual(fs.readdirSync(path.join(d.trashed, '하이라이트')).sort(), hlBefore);
    assert.ok(fs.existsSync(path.join(d.trashed, '에피소드', before[0], 'state.json')));
    assert.deepEqual(fs.readdirSync(dataDir).filter(n => !n.startsWith('.')), [], '에피소드 폴더는 비어야 해요');
    assert.deepEqual(fs.readdirSync(path.join(tmp, '하이라이트')), []);
    assert.equal((await J('/status')).d.episodes.length, 0); assert.equal((await J('/hl/list')).d.jobs.length, 0);
    assert.ok(fs.existsSync(path.join(tmp, 'home')), '소리 폴더 등 나머지는 그대로');
    assert.equal((await J('/reset', { scope: 'youtube' })).d.episodes, 0, '또 눌러도 괜찮아요');
    await stop(); await start();
    assert.equal((await J('/status')).d.episodes.length, 0); assert.equal((await J('/hl/list')).d.jobs.length, 0);
    assert.equal((await J('/health')).d.api, API_WANT);
  });
  console.log(`\n전부 통과 (${ok}개)  · 산출물: ${tmp}`);
} catch (e) { console.error('\n테스트 실패:', e.message); process.exitCode = 1; }
finally { try { await stop(); } catch {} if (process.env.KEEP !== '1' && !process.exitCode) fs.rmSync(tmp, { recursive: true, force: true }); }

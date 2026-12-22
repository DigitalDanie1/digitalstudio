// 목소리 (api 143): 대본 한 줄 → WAV. clone(내 녹음을 맥에서 복제, Qwen3-TTS · mlx-audio) · edge-tts(무료) · 맥 say. 작업판 '🎙 대본 → 내 목소리'(/vo/*)와 롱폼이 같이 써요
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HOME, StepError, StopError, run, ff, probe, lastLines, exists } from './util.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SEED = 1234;
export const ENGINES_TTS = ['clone', 'edge', 'say'];
export const CLONE_MODELS = { hq: 'mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16', fast: 'mlx-community/Qwen3-TTS-12Hz-0.6B-Base-bf16' };
export const EDGE_VOICES = ['ko-KR-InJoonNeural', 'ko-KR-SunHiNeural', 'ko-KR-HyunsuMultilingualNeural', 'en-US-GuyNeural', 'en-US-JennyNeural', 'en-GB-RyanNeural'];
export const SAY_VOICES = ['Eddy', 'Reed', 'Rocko', 'Yuna', 'Flo', 'Sandy'];
// 맥 음성은 같은 이름이 여러 언어에 있어요 (Eddy = 영어·한국어…). 이름만 주면 영어 목소리가 골라져 한글을 안 읽어요 → 한국어 이름을 통째로
export const sayVoice = v => `${v} (Korean (South Korea))`;
// edge-tts: ~/.local/bin 먼저, 없으면 PATH 에서
export function edgeBin() {
  const local = path.join(HOME, '.local/bin/edge-tts'); if (exists(local)) return local;
  return String(process.env.PATH || '').split(':').filter(Boolean).map(d => path.join(d, 'edge-tts')).find(exists) || '';
}
const EMPTY = '목소리가 비었어요.';
const stopCheck = ctx => { if (ctx.aborted?.()) throw new StopError('멈췄어요'); };
// 앞쪽 무음을 잘라 48k WAV 로 → 길이(초)
async function finish(raw, out, c) {
  const tmp = `${out}.tmp.wav`;
  try {
    try { await ff(['-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', tmp], c); }
    catch (e) { if (e instanceof StopError) throw e; throw new StepError(`${EMPTY} ${lastLines(e.err, 1)}`.trim()); }
    const dur = (await probe(tmp, c)).duration || 0;
    if (dur < 0.3) throw new StepError(EMPTY);
    fs.renameSync(tmp, out);
    return { dur: Math.round(dur * 100) / 100 };
  } finally { fs.rmSync(tmp, { force: true }); }
}

// ---------- 내 목소리 녹음: <유투브 폴더>/소리/내목소리/sample-ko.wav·json (한국어) + sample-en.wav·json (English) ----------
export const sampleDir = homeRoot => path.join(homeRoot, '소리/내목소리');
export const SAMPLE_LANGS = ['ko', 'en'];
// 줄의 언어: 한글이 있으면 ko, 없고 영어 글자가 있으면 en (숫자·기호뿐이면 ko)
export const textLang = t => /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(t) ? 'ko' : /[A-Za-z]/.test(t) ? 'en' : 'ko';
// 예전 sample.wav·json (하나뿐일 때) → 한국어 녹음으로
function migrateSample(dir) {
  const at = f => path.join(dir, f);
  if (exists(at('sample-ko.json')) || !exists(at('sample.wav')) || !exists(at('sample.json'))) return;
  try { fs.renameSync(at('sample.wav'), at('sample-ko.wav')); fs.renameSync(at('sample.json'), at('sample-ko.json')); } catch {}
}
export function readSample(homeRoot, lang = 'ko') {
  if (!SAMPLE_LANGS.includes(lang)) return null;
  const dir = sampleDir(homeRoot), wav = path.join(dir, `sample-${lang}.wav`);
  migrateSample(dir);
  try { const j = JSON.parse(fs.readFileSync(path.join(dir, `sample-${lang}.json`), 'utf8')); return exists(wav) && j.text ? { lang, wav, text: String(j.text), dur: +j.dur || 0, at: +j.at || 0 } : null; }
  catch { return null; }
}
export const readSamples = homeRoot => ({ ko: readSample(homeRoot, 'ko'), en: readSample(homeRoot, 'en') });
// 이 글을 읽을 녹음: 같은 언어 → 없으면 있는 것 하나
export function pickSample(samples, text) {
  const lang = textLang(text);
  return samples?.[lang] || samples?.[lang === 'ko' ? 'en' : 'ko'] || null;
}
// 글과 소리 길이가 맞는지 (글이 훨씬 길면 덜 읽은 것). 한국어 = 1초에 글자, 영어 = 1초에 단어·글자
function tooShort(text, lang, sec) {
  const letters = text.replace(/[^가-힣A-Za-z0-9]/g, '').length;
  if (lang !== 'en') return letters / sec > 9;
  return (text.match(/[A-Za-z0-9가-힣'’]+/g) || []).length / sec > 4.5 || letters / sec > 22;
}
// 브라우저 녹음·올린 파일 → 24k 모노 WAV. 앞뒤 무음을 자르고 30초까지만
export async function saveSample(homeRoot, buf, text, lang = 'ko') {
  if (!SAMPLE_LANGS.includes(lang)) throw new StepError('녹음 언어는 ko 나 en 이어야 해요.');
  text = String(text || '').replace(/\s+/g, ' ').trim();
  if (!text) throw new StepError('녹음할 때 읽은 글을 적어 주세요.');
  if (text.length > 600) throw new StepError('읽은 글이 너무 길어요 (600자까지).');
  if (!buf || buf.length < 1000) throw new StepError('녹음이 비어 있어요. 다시 녹음해 주세요.');
  const dir = sampleDir(homeRoot); fs.mkdirSync(dir, { recursive: true });
  migrateSample(dir);
  const raw = path.join(dir, `upload-${lang}.raw`), tmp = path.join(dir, `upload-${lang}.tmp.wav`), trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1';
  fs.writeFileSync(raw, buf);
  try {
    try { await ff(['-i', raw, '-vn', '-af', `${trim},areverse,${trim},areverse`, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', tmp]); }
    catch { throw new StepError('녹음 파일을 읽지 못했어요. wav·m4a·mp3 파일로 다시 해 주세요.'); }
    const full = (await probe(tmp)).duration || 0;
    if (full < 5) throw new StepError('5초 넘게 읽어 주세요.');
    if (tooShort(text, lang, Math.min(full, 30))) throw new StepError('녹음이 글보다 짧아요. 글을 끝까지 읽었는지 확인하고, 덜 읽었으면 읽은 만큼만 남겨 주세요.');   // 글과 소리가 다르면 복제가 엉뚱한 말을 덧붙여요
    const cut = full > 30.05;
    if (cut) { await ff(['-i', tmp, '-t', '30', '-c:a', 'pcm_s16le', raw + '.wav']); fs.renameSync(raw + '.wav', tmp); }
    const j = { text, at: Date.now(), dur: Math.round(Math.min(full, 30) * 100) / 100 };
    fs.renameSync(tmp, path.join(dir, `sample-${lang}.wav`));
    fs.writeFileSync(path.join(dir, `sample-${lang}.json`), JSON.stringify(j));
    return { ...j, lang, cut };
  } finally { for (const f of [raw, tmp, raw + '.wav']) fs.rmSync(f, { force: true }); }
}

// ---------- 목소리 복제 도구: ~/.fieldnote/clone-tts (파이썬 환경 + 모델, iCloud 밖) ----------
const cloneHome = () => process.env.FIELDNOTE_CLONE_HOME || path.join(HOME, '.fieldnote/clone-tts');
const venvPy = () => path.join(cloneHome(), 'venv/bin/python');
const stub = () => process.env.FIELDNOTE_CLONE_PY || '';   // 시험용 가짜 일꾼 (있으면 설치·모델 없이 이것만 불러요)
const marker = n => path.join(cloneHome(), `${n}.ok`);
export const CLONE_NO = '이 맥(인텔)에서는 내 목소리 복제가 안 돼요. edge-tts·맥 기본 목소리를 써 주세요.';
export const cloneSupported = (platform = process.platform, arch = process.arch) => platform === 'darwin' && arch === 'arm64';
const supported = () => !!stub() || cloneSupported();
const uvBin = () => [path.join(HOME, '.local/bin/uv'), '/opt/homebrew/bin/uv', ...String(process.env.PATH || '').split(':').filter(Boolean).map(d => path.join(d, 'uv'))].find(exists) || '';
const log = (ctx, m) => ctx.log?.(m);
// uv 가 없으면 공식 설치 파일을 한 번 돌려요 (~/.local/bin 에 깔려요). find·install 은 시험용
const installUv = ctx => run('/bin/bash', ['-c', 'set -o pipefail; curl -LsSf https://astral.sh/uv/install.sh | sh'], ctx);
export async function ensureUv(ctx = {}, { find = uvBin, install = installUv } = {}) {
  let uv = find(), why = '';
  if (uv) return uv;
  log(ctx, 'uv 를 설치해요 (한 번만)…');
  try { await install(ctx); } catch (e) { if (e instanceof StopError) throw e; why = lastLines(e.err, 1) || e.message || ''; }
  uv = find();
  if (!uv) throw new StepError(`uv 를 설치하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요. ${why}`.trim());
  return uv;
}
export async function ensureClone(ctx = {}) {
  if (stub()) return;
  if (!supported()) throw new StepError(CLONE_NO);
  const py = venvPy(), check = () => run(py, ['-c', 'import mlx_audio.tts'], ctx);
  if (exists(py)) { try { await check(); fs.writeFileSync(marker('installed'), ''); return; } catch (e) { if (e instanceof StopError) throw e; } }
  const uv = await ensureUv(ctx);
  log(ctx, '목소리 복제 도구를 처음 설치해요 (몇 분, 한 번만)…');
  fs.mkdirSync(cloneHome(), { recursive: true });
  try {
    await run(uv, ['venv', '--python', '3.12', '--allow-existing', path.join(cloneHome(), 'venv')], ctx);
    await run(uv, ['pip', 'install', '--python', py, 'mlx-audio'], ctx);
    await check();
  } catch (e) { if (e instanceof StopError) throw e; throw new StepError('목소리 복제 도구를 설치하지 못했어요: ' + (lastLines(e.err, 2) || e.message)); }
  fs.writeFileSync(marker('installed'), '');
}

// 일꾼은 한 번에 하나만 (모델이 메모리를 많이 써요)
let chain = Promise.resolve();
const oneAtATime = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
async function worker(job, ctx, onLine) {
  const hf = path.join(cloneHome(), 'hf'); fs.mkdirSync(hf, { recursive: true });
  const jobFile = path.join(cloneHome(), `job-${process.pid}-${crypto.randomBytes(4).toString('hex')}.json`);
  fs.writeFileSync(jobFile, JSON.stringify(job));
  let buf = '', said = '';
  const onOut = d => { buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop(); for (const l of lines) { if (l.startsWith('ERROR ')) said = l.slice(6); else onLine?.(l); } };
  try {
    const [cmd, args] = stub() ? [stub(), [jobFile]] : [venvPy(), [path.join(HERE, 'clone_tts.py'), jobFile]];
    await run(cmd, args, ctx, { onOut, env: { HF_HOME: hf, HF_HUB_DISABLE_TELEMETRY: '1', PYTHONUNBUFFERED: '1' } });
  } catch (e) { if (e instanceof StopError) throw e; throw new StepError('내 목소리를 못 만들었어요: ' + (said || lastLines(e.err, 2) || e.message)); }
  finally { fs.rmSync(jobFile, { force: true }); }
}
// 모델을 처음 쓰면 알려 주고, 한 번 성공하면 표시해 둬요
async function withModel(model, ctx, fn) {
  const key = CLONE_MODELS[model] ? model : 'hq';
  await ensureClone(ctx);
  if (!exists(marker(key))) log(ctx, `목소리 모델을 처음 받아요 (약 ${key === 'hq' ? '4GB' : '2GB'}, 한 번만)…`);
  await fn(CLONE_MODELS[key]);
  fs.mkdirSync(cloneHome(), { recursive: true }); fs.writeFileSync(marker(key), '');
}
// 여러 줄을 모델 한 번 올려서: items [{text, out, seed, sample?}] → 줄마다 onItem(i, {dur})
// 줄마다 쓸 녹음: item.sample → samples(ko/en)에서 글 언어로 → sample(하나)
export function cloneBatch({ model, sample, samples, items }, ctx = {}, onItem) {
  const refs = items.map(x => x.sample || pickSample(samples, x.text) || sample);
  const base = sample || samples?.ko || samples?.en || refs[0];
  if (!base || [base, ...refs].some(r => !r?.wav || !exists(r.wav))) return Promise.reject(new StepError('먼저 내 목소리를 녹음해 저장해 주세요.'));
  return oneAtATime(async () => {
    stopCheck(ctx);
    const c = { aborted: ctx.aborted, setChild: ctx.setChild, log: ctx.log };
    const list = items.map((x, i) => ({ text: x.text, out: `${x.out}.raw.wav`, seed: Number.isInteger(x.seed) ? x.seed : SEED, ref_audio: refs[i].wav, ref_text: refs[i].text }));
    for (const x of items) fs.mkdirSync(path.dirname(x.out), { recursive: true });
    let done = Promise.resolve(), n = 0, failed = null;
    const finishOne = () => { const i = n++; done = done.then(async () => { if (failed) return; try { onItem?.(i, await finish(list[i].out, items[i].out, { aborted: ctx.aborted })); } catch (e) { failed = e; } }); };
    try {
      try { await withModel(model, c, id => worker({ model: id, ref_audio: base.wav, ref_text: base.text, items: list }, c, l => { if (/^PROGRESS /.test(l) && n < items.length) finishOne(); })); }
      finally { await done; }
      if (failed) throw failed;
      if (n < items.length) throw new StepError(EMPTY);
    } finally { for (const x of list) fs.rmSync(x.out, { force: true }); }
  });
}
// 미리 준비: 설치 + 모델 받기 (화면의 '처음 한 번 준비')
const prep = { running: false, model: '', msg: '', error: '', child: null, aborted: false };
export const clonePreparing = () => prep.running;
export function prepareClone(model) {
  if (prep.running) return false;
  const key = CLONE_MODELS[model] ? model : 'hq';
  Object.assign(prep, { running: true, model: key, msg: '준비하는 중이에요…', error: '', child: null, aborted: false });
  const ctx = { log: m => { prep.msg = String(m); }, aborted: () => prep.aborted, setChild: c => { prep.child = c; } };
  oneAtATime(() => withModel(key, ctx, id => worker({ model: id, items: [] }, ctx)))
    .catch(e => { prep.error = e.message || String(e); }).finally(() => { prep.running = false; prep.msg = ''; });
  return true;
}
export function stopPrepare() { prep.aborted = true; try { prep.child?.kill('SIGTERM'); } catch {} }

export function voiceStatus(homeRoot) {
  const all = readSamples(homeRoot), pub = s => s ? { text: s.text, dur: s.dur, at: s.at } : null;
  return { clone: { ok: supported(), why: supported() ? '' : CLONE_NO, ready: { hq: exists(marker('hq')), fast: exists(marker('fast')) }, preparing: prep.running, model: prep.model, msg: prep.msg, error: prep.error },
    samples: { ko: pub(all.ko), en: pub(all.en) }, sample: pub(all.ko || all.en),   // sample = 하나라도 있는지 (롱폼 화면)
    edge: { ok: !!edgeBin(), voices: EDGE_VOICES }, say: { ok: process.platform === 'darwin' && exists('/usr/bin/say'), voices: SAY_VOICES } };
}

// 한 줄 만들기: out(절대 경로)에 48k WAV. 앞쪽 무음은 잘라요. → { dur }
export async function tts({ engine, text, out, model, sample, samples, voice, seed, rate } = {}, ctx = {}) {
  text = String(text || '').trim();
  if (!ENGINES_TTS.includes(engine)) throw new StepError('모르는 목소리 엔진이에요.');
  if (!text) throw new StepError('읽을 글이 없어요.');
  if (text.length > 2000) throw new StepError('한 번에 읽을 글이 너무 길어요 (2000자까지).');
  if (!out || !path.isAbsolute(out)) throw new StepError('저장할 곳이 이상해요.');
  if (engine === 'edge' && !EDGE_VOICES.includes(voice)) throw new StepError('모르는 edge-tts 목소리예요.');
  if (engine === 'say' && !SAY_VOICES.includes(voice)) throw new StepError('모르는 맥 목소리예요.');
  if (engine === 'clone') { let r; await cloneBatch({ model, sample, samples, items: [{ text, out, seed }] }, ctx, (i, x) => { r = x; }); return r; }
  const c = { aborted: ctx.aborted, setChild: ctx.setChild };
  const raw = `${out}.raw.${engine === 'say' ? 'aiff' : 'mp3'}`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    if (engine === 'edge') {
      const bin = edgeBin(); if (!bin) throw new StepError('edge-tts 가 이 맥에 없어요.');
      const n = Math.round(+rate || 0), pct = Math.abs(n) <= 50 ? n : 0;
      try { await run(bin, ['--voice', voice, `--text=${text}`, `--rate=${pct < 0 ? '' : '+'}${pct}%`, '--write-media', raw], c); }
      catch (e) { if (e instanceof StopError) throw e; throw new StepError('edge-tts 가 목소리를 못 만들었어요 (인터넷 연결을 확인해 주세요).'); }
    } else {
      try { await run('/usr/bin/say', ['-v', sayVoice(voice), '-r', String(+rate >= 140 && +rate <= 240 ? Math.round(+rate) : 200), '-o', raw, '--', text], c); }
      catch (e) { if (e instanceof StopError) throw e; throw new StepError('맥 목소리를 못 만들었어요.'); }
    }
    return await finish(raw, out, c);
  } finally { fs.rmSync(raw, { force: true }); }
}

// ---------- 에피소드 대본 (순수 함수) ----------
export const sayText = t => String(t ?? '').replace(/\[\[|\]\]|\{[^}]*\}/g, '').replace(/\\[nN]|\n/g, ' ').replace(/\s+/g, ' ').trim();
const sha = x => crypto.createHash('sha1').update(x).digest('hex').slice(0, 10);
// 작업판에서 온 설정 + 전에 저장한 설정 → 안전한 값. samples = 저장한 내 녹음 {ko, en} (있으면 기본 엔진이 clone)
export function voiceSettings(prev, body = {}, samples = null, can = supported()) {
  const v = { ...(prev || {}) }, b = body || {};
  for (const k of ['engine', 'model', 'voice', 'spVoice', 'seed', 'kinds', 'duck']) if (b[k] !== undefined) v[k] = b[k];
  const sampleAts = { ko: samples?.ko?.at || 0, en: samples?.en?.at || 0 };
  let engine = ENGINES_TTS.includes(v.engine) ? v.engine : sampleAts.ko || sampleAts.en ? 'clone' : 'edge';
  if (engine === 'clone' && !can) engine = 'edge';   // 인텔 맥
  const seed = Math.floor(+v.seed), duck = +v.duck;
  return {
    engine, model: CLONE_MODELS[v.model] ? v.model : 'hq',
    voice: engine === 'say' ? (SAY_VOICES.includes(v.voice) ? v.voice : 'Eddy') : (EDGE_VOICES.includes(v.voice) ? v.voice : EDGE_VOICES[0]),
    spVoice: EDGE_VOICES.includes(v.spVoice) ? v.spVoice : 'ko-KR-SunHiNeural',
    seed: v.seed !== '' && v.seed != null && seed >= 0 && seed <= 2147483647 ? seed : SEED,
    sampleAts,
    kinds: { ai: v.kinds?.ai !== false, my: v.kinds?.my !== false, sp: v.kinds?.sp === true },
    duck: v.duck != null && v.duck !== '' && duck >= 0 && duck <= 1 ? duck : 0.3,
    on: !!v.on, lines: v.lines && typeof v.lines === 'object' ? v.lines : {},
  };
}
// 이 글에 쓸 녹음 언어 (예전에 저장한 설정은 sampleAt 하나 = 한국어 녹음)
const sampleFor = (v, text) => {
  const ats = v.sampleAts || { ko: v.sampleAt }, lang = textLang(text), use = ats[lang] ? lang : lang === 'ko' ? 'en' : 'ko';
  return { sampleLang: ats[use] ? use : '', sampleAt: ats[use] || 0 };
};
// 이 줄을 만들 때 tts() 에 줄 값. 영상 원문(sp)은 edge-tts 의 다른 목소리로
export const lineSpec = (v, l) => l.kind === 'sp' ? { engine: 'edge', voice: v.spVoice || 'ko-KR-SunHiNeural' }
  : v.engine === 'clone' ? { engine: 'clone', model: v.model, seed: v.seed, ...sampleFor(v, l.text) } : { engine: v.engine, voice: v.voice };
// 한국어 녹음은 예전 열쇠 그대로 (만들어 둔 소리를 계속 써요), English 녹음이면 'en' 을 붙여요
const specKey = s => s.engine === 'clone' ? [s.engine, s.model, s.seed, s.sampleAt, ...(s.sampleLang === 'en' ? ['en'] : [])] : [s.engine, s.voice];
// 편집/AI자막.json → 읽을 줄. fin(그리는 AI완성.json)을 주면 거기 실제로 있는 줄만 (자막을 바꾼 뒤 옛 목소리가 섞이지 않게)
export function voiceLines(sub, fin, opt = {}) {
  const kinds = { ai: true, my: true, sp: false, ...(opt.kinds || {}) }, rows = [], seen = new Map();
  if (kinds.sp) for (const x of sub?.speech || []) rows.push(['sp', x.s, x.e, x.ko || x.en]);
  if (kinds.ai) for (const q of sub?.ai || []) rows.push(['ai', q[0], q[1], q[2]]);
  if (kinds.my) for (const q of sub?.mine || []) rows.push(['my', q[0], q[1], q[2]]);
  const shown = fin ? [...(fin.captions || []), ...(fin.mine || [])].map(c => [+c[0], sayText(c[2])]) : null;
  return rows.map(([kind, s, e, t]) => ({ kind, s: +s, e: +e, text: sayText(t) }))
    .filter(l => l.text && Number.isFinite(l.s) && (!shown || shown.some(([a, x]) => Math.abs(a - l.s) < 0.05 && x === l.text)))
    .sort((a, b) => a.s - b.s)
    .map(l => { const base = `${l.kind}-${l.s}`, n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const use = l.kind === 'sp' ? '' : sampleFor(opt, l.text).sampleLang;   // 이 줄을 읽을 내 녹음 (ko·en)
      return { k: n > 1 ? `${base}-${n}` : base, ...l, lang: textLang(l.text), ...(use ? { use } : {}), hash: sha(JSON.stringify([l.text, ...specKey(lineSpec(opt, l))])) }; });
}
// 영상 소리([vcx] = 원래 [ao]) 를 말하는 동안 줄이고 목소리를 얹어요. lines: [{f, s, e, dur}] · i0 = 첫 목소리 입력 번호
export function voiceMixFilter(lines, i0, duck = 0.3) {
  const inputs = [], n = t => Math.round(t * 100) / 100;
  if (!lines.length) return { inputs, chain: '' };
  const spans = lines.map(l => `between(t,${n(l.s)},${n(l.dur ? l.s + l.dur : l.e)})`).join('+');
  let chain = `;[vcx]volume=${duck}:enable='${spans}'[vcd]`;
  lines.forEach((l, k) => { inputs.push('-i', l.f); chain += `;[${i0 + k}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${Math.max(0, Math.round(l.s * 1000))}:all=1[vc${k}]`; });
  chain += `;[vcd]${lines.map((_, k) => `[vc${k}]`).join('')}amix=inputs=${lines.length + 1}:duration=first:normalize=0[ao]`;
  return { inputs, chain };
}

// 목소리 (api 141): 대본 한 줄 → WAV. Voicebox(내 목소리 클로닝) · edge-tts(무료) · 맥 say. 작업판 '🎙 대본 → 내 목소리'(/vo/*)와 롱폼이 같이 써요
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, StepError, StopError, run, ff, probe, lastLines, exists } from './util.mjs';

export const vbUrl = () => String(process.env.FIELDNOTE_VOICEBOX_URL || 'http://127.0.0.1:17493').replace(/\/+$/, '');
export const VB_INSTRUCT = '숨소리 없이 첫 음절부터 바로, 또박또박 자연스럽게';
export const VB_SEED = 1234;
export const ENGINES_TTS = ['voicebox', 'edge', 'say'];
export const EDGE_VOICES = ['ko-KR-InJoonNeural', 'ko-KR-SunHiNeural', 'ko-KR-HyunsuMultilingualNeural', 'en-US-GuyNeural', 'en-US-JennyNeural', 'en-GB-RyanNeural'];
export const SAY_VOICES = ['Eddy', 'Reed', 'Rocko', 'Yuna', 'Flo', 'Sandy'];
// 맥 음성은 같은 이름이 여러 언어에 있어요 (Eddy = 영어·한국어…). 이름만 주면 영어 목소리가 골라져 한글을 안 읽어요 → 한국어 이름을 통째로
export const sayVoice = v => `${v} (Korean (South Korea))`;
// edge-tts: ~/.local/bin 먼저, 없으면 PATH 에서
export function edgeBin() {
  const local = path.join(HOME, '.local/bin/edge-tts'); if (exists(local)) return local;
  return String(process.env.PATH || '').split(':').filter(Boolean).map(d => path.join(d, 'edge-tts')).find(exists) || '';
}
const VB_OFF = 'Voicebox 가 꺼져 있어요. 앱을 켜고 다시 눌러 주세요.';
const EMPTY = '목소리가 비었어요.';

async function vbFetch(p, opts = {}, ms = 30000) {
  try { return await fetch(vbUrl() + p, { ...opts, signal: AbortSignal.timeout(ms) }); }
  catch { throw new StepError(VB_OFF); }
}
async function vbProfiles(ms) {
  const r = await vbFetch('/profiles', {}, ms);
  let j; try { j = await r.json(); } catch {}
  if (!r.ok || !Array.isArray(j)) throw new StepError('Voicebox 답이 이상해요. 앱을 다시 켜 주세요.');
  return j.map(x => ({ id: String(x.id), name: String(x.name || x.id), language: String(x.language || '') }));
}
export async function voiceStatus() {
  const vb = { ok: false, url: vbUrl(), profiles: [] };
  try { vb.profiles = await vbProfiles(1500); vb.ok = true; } catch (e) { vb.error = e.message; }
  return { voicebox: vb, edge: { ok: !!edgeBin(), voices: EDGE_VOICES }, say: { ok: process.platform === 'darwin' && exists('/usr/bin/say'), voices: SAY_VOICES } };
}

const pause = ms => new Promise(r => setTimeout(r, ms));
const stopCheck = ctx => { if (ctx.aborted?.()) throw new StopError('멈췄어요'); };
// Voicebox: /generate (비동기) → /audio/{id} 가 진짜 소리를 줄 때까지 기다려요. 옛/다른 버전이면 /v1/audio/speech
async function voicebox(o, ctx) {
  const list = await vbProfiles(5000), prof = list.find(p => p.id === o.profile);
  if (!prof) throw new StepError('이 목소리 프로필이 없어요.');
  const post = (p, body, ms) => vbFetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, ms);
  const r = await post('/generate', { text: o.text, profile_id: prof.id, language: o.lang === 'en' ? 'en' : 'ko', ...(Number.isInteger(o.seed) ? { seed: o.seed } : {}), ...(o.instruct ? { instruct: o.instruct } : {}) }, 180000);
  if ([404, 405, 422].includes(r.status)) {
    const s = await post('/v1/audio/speech', { model: 'tts-1', voice: o.profileName || prof.name, input: o.text }, 180000);
    if (!s.ok || /text\/html|json/.test(s.headers.get('content-type') || '')) throw new StepError(`Voicebox 가 목소리를 못 만들었어요 (${s.status}).`);
    return Buffer.from(await s.arrayBuffer());
  }
  let j; try { j = await r.json(); } catch {}
  if (!r.ok || !j?.id) throw new StepError(`Voicebox 가 목소리를 못 만들었어요 (${r.status}).`);
  const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    stopCheck(ctx);
    const a = await vbFetch('/audio/' + encodeURIComponent(j.id), {}, 30000);
    const type = a.headers.get('content-type') || '', buf = Buffer.from(await a.arrayBuffer());   // 없는 주소는 200 + 화면(html)이 올 수 있어요
    if (a.ok && (buf.subarray(0, 4).toString() === 'RIFF' || (/^audio\//.test(type) && buf.length > 100))) return buf;
    await pause(1000);
  }
  throw new StepError('Voicebox 가 3분 안에 소리를 안 줬어요. 앱을 확인해 주세요.');
}

// 한 줄 만들기: out(절대 경로)에 48k WAV. 앞쪽 무음은 잘라요. → { dur }
export async function tts({ engine, text, out, profile, profileName, voice, seed, instruct, lang, rate } = {}, ctx = {}) {
  text = String(text || '').trim();
  if (!ENGINES_TTS.includes(engine)) throw new StepError('모르는 목소리 엔진이에요.');
  if (!text) throw new StepError('읽을 글이 없어요.');
  if (text.length > 2000) throw new StepError('한 번에 읽을 글이 너무 길어요 (2000자까지).');
  if (!out || !path.isAbsolute(out)) throw new StepError('저장할 곳이 이상해요.');
  if (engine === 'voicebox' && !profile) throw new StepError('목소리 프로필을 골라 주세요.');
  if (engine === 'edge' && !EDGE_VOICES.includes(voice)) throw new StepError('모르는 edge-tts 목소리예요.');
  if (engine === 'say' && !SAY_VOICES.includes(voice)) throw new StepError('모르는 맥 목소리예요.');
  const c = { aborted: ctx.aborted, setChild: ctx.setChild };
  const raw = `${out}.raw.${engine === 'say' ? 'aiff' : engine === 'edge' ? 'mp3' : 'wav'}`, tmp = `${out}.tmp.wav`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    if (engine === 'voicebox') fs.writeFileSync(raw, await voicebox({ text, profile, profileName, seed, instruct, lang }, c));
    else if (engine === 'edge') {
      const bin = edgeBin(); if (!bin) throw new StepError('edge-tts 가 이 맥에 없어요.');
      const n = Math.round(+rate || 0), pct = Math.abs(n) <= 50 ? n : 0;
      try { await run(bin, ['--voice', voice, `--text=${text}`, `--rate=${pct < 0 ? '' : '+'}${pct}%`, '--write-media', raw], c); }
      catch (e) { if (e instanceof StopError) throw e; throw new StepError('edge-tts 가 목소리를 못 만들었어요 (인터넷 연결을 확인해 주세요).'); }
    } else {
      try { await run('/usr/bin/say', ['-v', sayVoice(voice), '-r', String(+rate >= 140 && +rate <= 240 ? Math.round(+rate) : 200), '-o', raw, '--', text], c); }
      catch (e) { if (e instanceof StopError) throw e; throw new StepError('맥 목소리를 못 만들었어요.'); }
    }
    try { await ff(['-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', tmp], c); }
    catch (e) { if (e instanceof StopError) throw e; throw new StepError(`${EMPTY} ${lastLines(e.err, 1)}`.trim()); }
    const dur = (await probe(tmp, c)).duration || 0;
    if (dur < 0.3) throw new StepError(EMPTY);
    fs.renameSync(tmp, out);
    return { dur: Math.round(dur * 100) / 100 };
  } finally { fs.rmSync(raw, { force: true }); fs.rmSync(tmp, { force: true }); }
}

// ---------- 에피소드 대본 (순수 함수) ----------
export const sayText = t => String(t ?? '').replace(/\[\[|\]\]|\{[^}]*\}/g, '').replace(/\\[nN]|\n/g, ' ').replace(/\s+/g, ' ').trim();
const sha = x => crypto.createHash('sha1').update(x).digest('hex').slice(0, 10);
// 작업판에서 온 설정 + 전에 저장한 설정 → 안전한 값
export function voiceSettings(prev, body = {}) {
  const v = { ...(prev || {}) }, b = body || {};
  for (const k of ['engine', 'profile', 'profileName', 'voice', 'spVoice', 'seed', 'instruct', 'kinds', 'duck']) if (b[k] !== undefined) v[k] = b[k];
  const engine = ENGINES_TTS.includes(v.engine) ? v.engine : 'voicebox', seed = Math.floor(+v.seed), duck = +v.duck;
  return {
    engine, profile: /^[\w-]{1,80}$/.test(v.profile || '') ? String(v.profile) : '', profileName: String(v.profileName || '').slice(0, 60),
    voice: engine === 'say' ? (SAY_VOICES.includes(v.voice) ? v.voice : 'Eddy') : (EDGE_VOICES.includes(v.voice) ? v.voice : EDGE_VOICES[0]),
    spVoice: EDGE_VOICES.includes(v.spVoice) ? v.spVoice : 'ko-KR-SunHiNeural',
    seed: v.seed !== '' && v.seed != null && seed >= 0 && seed <= 2147483647 ? seed : VB_SEED,
    instruct: typeof v.instruct === 'string' ? v.instruct.slice(0, 200) : VB_INSTRUCT,
    kinds: { ai: v.kinds?.ai !== false, my: v.kinds?.my !== false, sp: v.kinds?.sp === true },
    duck: v.duck != null && v.duck !== '' && duck >= 0 && duck <= 1 ? duck : 0.3,
    on: !!v.on, lines: v.lines && typeof v.lines === 'object' ? v.lines : {},
  };
}
// 이 줄을 만들 때 tts() 에 줄 값. 영상 원문(sp)은 edge-tts 의 다른 목소리로
export const lineSpec = (v, l) => l.kind === 'sp' ? { engine: 'edge', voice: v.spVoice || 'ko-KR-SunHiNeural' }
  : { engine: v.engine, profile: v.profile, profileName: v.profileName, voice: v.voice, seed: v.seed, instruct: v.instruct };
const specKey = s => s.engine === 'voicebox' ? [s.engine, s.profile, s.seed, s.instruct] : [s.engine, s.voice];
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
      return { k: n > 1 ? `${base}-${n}` : base, ...l, lang: /[가-힣]/.test(l.text) ? 'ko' : 'en', hash: sha(JSON.stringify([l.text, ...specKey(lineSpec(opt, l))])) }; });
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

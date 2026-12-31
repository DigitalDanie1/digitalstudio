// 롱폼 제작 (2026-12-02) — 헬마드식 과학 해설 롱폼 (4~6분, 1920x1080). 작업판 '🎙 롱폼 제작' 이 /lf/* 로 불러요.
// 1 대본: Claude 가 조사(A·B 등급)하고 헬마드 공식(후크 → 인사·약속 → 번호 포인트 + 연구 숫자 → 반전 → 체크리스트 → 구독 인사)으로 장면별 대본을 써요
// 2 목소리: 장면마다 맥 음성(say, 기본 Eddy)으로 임시 내레이션. 고친 장면만 다시 만들어요
// 3 영상 장면: 'clip' 장면에 내가 넣은 링크·시작 시각에서 그 장면 길이만큼만 받아요 (없으면 그 장면은 설명 카드로)
// 4 만들기: 설명 카드(어두운 배경 + 오른쪽 마스코트 + 왼쪽 제목·부제·목록·숫자·비교)를 크롬으로 그리고, 장면을 이어 붙여 아래 자막·왼쪽 위 로고·배경음악까지
// 5 썸네일: 1280x720 (마스코트 + 흰 줄/빨간 줄 2줄)
// 작업 폴더: ~/Desktop/유투브/롱폼/<id>/ (job.json · 조사/research.md · 목소리/ · 카드/ · 소스/ · 조각/ · 결과/)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { FFMPEG, YTDLP, HOME, StopError, StepError, run, ff, probe, lastLines, exists, sanitize, FONT_DIR, FONT_NAME } from './util.mjs';
import { SRC_FORMAT } from './steps.mjs';
import { AI_STYLES, askClaude, skills, CHROME, brandClip, ASIA_INTRO_16, ASIA_INTRO_16_SHA, ASIA_OUTRO_16, ASIA_OUTRO_16_SHA, KO_INTRO_16, KO_INTRO_16_SHA, KO_OUTRO_16, KO_OUTRO_16_SHA } from './ai.mjs';
import { engineOf } from './engines.mjs';
import { fetchSource, writeRemix, recordScript } from './remix.mjs';
import { tts, cloneBatch, readSamples, pickSample, cloneSupported, sayVoice, SAY_VOICES, EDGE_VOICES, ENGINES_TTS, CLONE_MODELS, SEED } from './voice.mjs';

export const LF_VOICES = SAY_VOICES;   // 목록은 voice.mjs
// 목소리를 다시 만들지 정하는 열쇠 (say 는 예전 그대로라 예전 작업이 그대로 써요)
// 다시 읽어야 하는지 가르는 열쇠. sampleAt = 저장한 내 녹음 시각 (새로 녹음하면 다시 읽어요), sampleLang = 쓴 녹음 (ko 는 예전 열쇠 그대로)
export const lfVoiceKey = (s, sampleAt = 0, sampleLang = 'ko') => !s.engine || s.engine === 'say' ? s.voice + s.rate
  : (s.engine === 'clone' ? [s.engine, s.cloneModel || 'hq', s.seed ?? SEED, sampleAt, ...(sampleLang === 'en' ? ['en'] : [])] : [s.engine, s.edgeVoice, s.rate]).join('|');
export const CARD_KINDS = ['chapter', 'title', 'list', 'number', 'vs', 'quote'];
export const PARTS = ['hook', 'intro', 'point', 'twist', 'summary', 'cta', 'sponsor'];
export const LF_STYLES = ['siseon', 'youmat', 'maestro', 'baron', 'classic'];
export const STYLE_META = {
  siseon: { id: 'siseon', name: '④ 격투시선 · 시네마 분석', file: '결과/롱폼_siseon.mp4', dl: '4_격투시선_시네마_분석.mp4' },
  youmat: { id: 'youmat', name: '① 유맛 · 풀영상 다큐', file: '결과/롱폼_youmat.mp4', dl: '1_유맛_풀영상_다큐.mp4' },
  maestro: { id: 'maestro', name: '② 스포츠마에스트로 · 스포츠다큐', file: '결과/롱폼_maestro.mp4', dl: '2_스포츠마에스트로_스포츠다큐.mp4' },
  baron: { id: 'baron', name: '③ Baron · 캐릭터·일러스트', file: '결과/롱폼_baron.mp4', dl: '3_Baron_캐릭터_일러스트.mp4' },
  classic: { id: 'classic', name: '기본 설명 카드', file: '결과/롱폼.mp4', dl: '롱폼.mp4' },
};
const ACCENTS = ['#FF4D57', '#FFD600', '#3DDC84', '#4FB3FF'];
const MINS = [3, 4, 5, 6, 7, 8, 10, 12];
const CPS = 6.5;   // 한국어 내레이션 초당 글자 수 (어림)
const sha = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
const clean = t => String(t || '').replace(/\[\[|\]\]/g, '').replace(/\s+/g, ' ').trim();
const secOf = v => { const s = String(v ?? '').trim(); if (!s) return null; if (/^\d+(\.\d+)?$/.test(s)) return +s; const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s); return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : null; };
const mmss = x => { x = Math.max(0, Math.round(x)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
const hesc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 대본 검사 (Claude 답·내가 고친 대본 모두)
export function scriptErrors(j, minutes) {
  if (!j || !Array.isArray(j.scenes)) return 'scenes 가 없어요.';
  if (j.scenes.length < 20 || j.scenes.length > 140) return `장면이 ${j.scenes.length}개예요 (20~140개).`;
  for (const [i, s] of j.scenes.entries()) {
    const n = clean(s.say).length;
    if (n < 4 || n > 120) return `장면 ${i + 1}번 내레이션이 ${n}자예요 (4~120자, 한 장면 = 1~2문장).`;
    if (!['card', 'clip'].includes(s.show)) return `장면 ${i + 1}번 show 는 card 또는 clip.`;
    if (s.show === 'card' && (!s.card || !CARD_KINDS.includes(s.card.kind))) return `장면 ${i + 1}번 card.kind 는 ${CARD_KINDS.join('·')} 중 하나.`;
    if (s.show === 'card' && s.card.kind === 'number' && !String(s.card.value || '').trim()) return `장면 ${i + 1}번 number 카드에 value(큰 숫자)가 없어요.`;
    if (s.show === 'card' && s.card.kind === 'vs' && !(s.card.left && s.card.left.name && s.card.right && s.card.right.name)) return `장면 ${i + 1}번 vs 카드에 left.name·right.name 이 없어요.`;
    if (s.show === 'clip' && !(s.clip && String(s.clip.query || '').trim())) return `장면 ${i + 1}번 clip.query (필요한 화면 설명)이 없어요.`;
    if (s.show === 'clip' && /도식|그래픽|애니메이션|다이어그램|인포그래픽|일러스트|차트|그래프/.test(s.clip.query)) return `장면 ${i + 1}번은 도식·그래픽이 필요해요. 이런 장면은 show "card" (vs·list·number·title) 로 바꿔라. clip 은 실제로 찍힌 경기·훈련 영상만.`;
  }
  const total = j.scenes.reduce((a, s) => a + clean(s.say).length, 0), want = minutes * 60 * CPS;
  if (minutes && (total < want * 0.65 || total > want * 1.4)) return `내레이션이 모두 ${total}자예요. ${minutes}분이면 ${Math.round(want * 0.8)}~${Math.round(want * 1.15)}자 정도로.`;
  const cards = j.scenes.filter(s => s.show === 'card').length / j.scenes.length;
  if (cards < 0.25 || cards > 0.6) return `카드 장면 비율이 ${Math.round(cards * 100)}% 예요 (35~45% 로).`;
  if (!Array.isArray(j.titles) || j.titles.length < 3) return 'titles 가 3개 이상 있어야 해요.';
  if (!j.thumb || !clean(j.thumb.l1) || !clean(j.thumb.l2)) return 'thumb.l1, thumb.l2 가 있어야 해요.';
  return '';
}
const str = (v, n) => String(v ?? '').slice(0, n);
const strs = (a, k, n) => (Array.isArray(a) ? a : []).map(x => str(x, n)).filter(Boolean).slice(0, k);
function normCard(c) {
  if (!c || typeof c !== 'object') return null;
  const side = o => ({ name: str(o && o.name, 30), items: strs(o && o.items, 4, 40) });
  return { kind: CARD_KINDS.includes(c.kind) ? c.kind : 'title', title: str(c.title, 60), sub: str(c.sub, 80), items: strs(c.items, 5, 50), value: str(c.value, 16), left: side(c.left), right: side(c.right) };
}
export function normScenes(list) {
  return (Array.isArray(list) ? list : []).slice(0, 150).map((s, i) => ({
    id: str(s.id || 's' + (i + 1), 12), part: PARTS.includes(s.part) ? s.part : 'point', say: str(s.say, 200), show: s.show === 'clip' ? 'clip' : 'card',
    card: normCard(s.card) || { kind: 'title', title: clean(s.say).slice(0, 24), sub: '', items: [], value: '', left: { name: '', items: [] }, right: { name: '', items: [] } },
    clip: { query: str(s.clip && s.clip.query, 120), url: str(s.clip && s.clip.url, 600).trim(), start: str(s.clip && s.clip.start, 16).trim(), ...(s.orig ? { end: str(s.clip && s.clip.end, 16).trim() } : {}), note: str(s.clip && s.clip.note, 120) },
    dur: Number.isFinite(+s.dur) ? +s.dur : 0, vt: str(s.vt, 200), bgFile: str(s.bgFile, 120), ...(s.orig ? { orig: true } : {}),
  }));
}

// 설명 카드 HTML (1920x1080). 마스코트 = 브랜드/matstory_mascot.png (투명 배경, 여백 없이 잘라 둔 정사각형 → 카드 760px · 썸네일 500px) → 없으면 프로필 동그라미
export function cardHtml(card, o) {
  const len = [...String(card.title || '')].length, tsz = len <= 12 ? 118 : len <= 20 ? 96 : len <= 32 ? 76 : 62;
  const a = o.accent || ACCENTS[0], k = card.kind, li = (x, n) => `<div class="li"><b style="background:${a}">${n}</b><span>${hesc(String(x).replace(/^\s*(?:[①-⑩]|\d+[.)])\s*/, ''))}</span></div>`;
  const side = (s, c) => `<div class="vc" style="border-color:${c}"><div class="vn" style="color:${c}">${hesc(s.name)}</div>${(s.items || []).map(x => `<div class="vi">${hesc(x)}</div>`).join('')}</div>`;
  const body = k === 'chapter' ? `<div class="lab" style="color:${a}">POINT</div><div class="t" style="font-size:${Math.max(tsz, 96)}px">${hesc(card.title)}</div>${card.sub ? `<div class="s big" style="color:${a}">${hesc(card.sub)}</div>` : ''}`
    : k === 'list' ? `<div class="t sm">${hesc(card.title)}</div>${card.sub ? `<div class="s" style="color:${a}">${hesc(card.sub)}</div>` : ''}<div class="ls">${card.items.map((x, i) => li(x, i + 1)).join('')}</div>`
    : k === 'number' ? `<div class="n" style="color:${a};font-size:${(() => { const n = [...String(card.value || '')].length; return n <= 4 ? 270 : n <= 6 ? 210 : n <= 9 ? 150 : 110; })()}px">${hesc(card.value)}</div><div class="t sm">${hesc(card.title)}</div>${card.sub ? `<div class="s" style="color:#cfd3d8">${hesc(card.sub)}</div>` : ''}`
    : k === 'vs' ? `<div class="t sm">${hesc(card.title)}</div><div class="vs">${side(card.left, a)}<div class="vx">VS</div>${side(card.right, '#cfd3d8')}</div>`
    : k === 'quote' ? `<div class="q" style="font-size:${Math.min(92, tsz)}px">“${hesc(card.title)}”</div>${card.sub ? `<div class="s" style="color:${a}">— ${hesc(card.sub)}</div>` : ''}`
    : `<div class="t" style="font-size:${tsz}px">${hesc(card.title)}</div>${card.sub ? `<div class="s" style="color:${a}">${hesc(card.sub)}</div>` : ''}`;
  const art = o.mascot ? `<img class="ms" src="${o.mascot}">` : o.avatar ? `<img class="av" src="${o.avatar}" style="box-shadow:0 0 0 14px #0b0d10,0 0 0 20px ${a}55,0 30px 120px #000">` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=Noto+Sans+KR:wght@500;700;900&display=block" rel="stylesheet"><style>
html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#0b0d10;font-family:'Noto Sans KR','Apple SD Gothic Neo',sans-serif;color:#f4f5f6}
.bg{position:absolute;inset:0;background:radial-gradient(ellipse 55% 75% at 76% 58%,#2b313b 0%,#13161b 58%,#08090b 100%)}
.bg:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,9,11,.92) 0%,rgba(8,9,11,.55) 48%,rgba(8,9,11,0) 70%)}
.ms{position:absolute;right:40px;bottom:-10px;height:760px;filter:drop-shadow(0 30px 60px #000)}
.av{position:absolute;right:200px;top:240px;width:560px;height:560px;border-radius:50%;object-fit:cover}
.L{position:absolute;left:140px;top:0;bottom:0;width:920px;display:flex;flex-direction:column;justify-content:center;gap:30px}
.lab{font-family:'Black Han Sans';font-size:40px;letter-spacing:8px}
.t{font-family:'Black Han Sans';font-size:118px;line-height:1.08;letter-spacing:-2px;word-break:keep-all}.t.sm{font-size:84px}
.s{font-size:46px;font-weight:700;line-height:1.35;word-break:keep-all}.s.big{font-size:58px}
.ls{display:flex;flex-direction:column;gap:18px;margin-top:6px}
.li{display:flex;gap:24px;align-items:center;font-size:50px;font-weight:700;background:rgba(255,255,255,.06);padding:18px 28px;border-radius:12px}
.li b{flex:none;width:58px;height:58px;border-radius:50%;display:grid;place-items:center;color:#0b0d10;font-size:34px;font-weight:900}
.n{font-family:'Black Han Sans';font-size:270px;line-height:.95;letter-spacing:-4px}
.vs{display:flex;gap:26px;align-items:stretch;margin-top:10px}.vc{flex:1;border:4px solid;border-radius:18px;padding:26px 30px;background:rgba(255,255,255,.04)}
.vn{font-family:'Black Han Sans';font-size:64px;margin-bottom:12px}.vi{font-size:40px;font-weight:700;line-height:1.5}.vx{align-self:center;font-family:'Black Han Sans';font-size:56px;color:#8a9099}
.q{font-family:'Black Han Sans';font-size:92px;line-height:1.2;word-break:keep-all}
.lg{position:absolute;left:44px;top:36px;height:58px;opacity:.9}
</style></head><body><div class="bg"></div>${art}<div class="L">${body}</div>${o.logo ? `<img class="lg" src="${o.logo}">` : ''}</body></html>`;
}
export function thumbHtml(t, o) {
  return `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=block" rel="stylesheet"><style>
html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#07080a}
.bg{position:absolute;inset:0;background:radial-gradient(ellipse 50% 80% at 78% 50%,#3a1216 0%,#16090b 55%,#07080a 100%)}
.ms{position:absolute;right:-10px;bottom:-20px;height:500px;filter:drop-shadow(0 20px 40px #000)}
.av{position:absolute;right:90px;top:120px;width:460px;height:460px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 12px #07080a,0 0 0 18px #D3242E,0 30px 90px #000}
.T{position:absolute;left:56px;top:0;bottom:0;width:690px;display:flex;flex-direction:column;justify-content:center;gap:6px;transform:skewX(-7deg)}
.l{font-family:'Black Han Sans';line-height:1.02;letter-spacing:-3px;white-space:nowrap;-webkit-text-stroke:3px #000;paint-order:stroke fill;text-shadow:0 8px 0 #000}
.l1{color:#fff;font-size:${o.s1}px}.l2{color:#FF2B35;font-size:${o.s2}px}
.ar{position:absolute;left:${o.arrowX}px;top:330px;width:120px;height:60px}
</style></head><body><div class="bg"></div>${o.mascot ? `<img class="ms" src="${o.mascot}">` : o.avatar ? `<img class="av" src="${o.avatar}">` : ''}
<div class="T"><div class="l l1">${hesc(t.l1)}</div><div class="l l2">${hesc(t.l2)}</div></div></body></html>`;
}

// 업로드 글 챕터. off = 본편 앞에 붙인 인트로 길이(초). '0:00 시작'은 그대로 두고 나머지만 밀어요 (8초 기준은 본편 시각이라 고르는 챕터는 같아요)
export function chapterList(scenes, tl, off = 0) {
  const ch = [['0:00', '시작']];
  scenes.forEach((s, i) => { if (s.show === 'card' && s.card.kind === 'chapter' && tl[i].a > 8) ch.push([mmss(tl[i].a + off), clean(`${s.card.title} ${s.card.sub}`)]); });
  const sum = scenes.findIndex(s => s.part === 'summary'); if (sum > 0 && tl[sum].a > 8) ch.push([mmss(tl[sum].a + off), '정리']);
  return ch;
}

// 완성본 앞뒤에 16:9 인트로·아웃트로를 붙여 같은 파일에 다시 써요 (1920x1080 30fps). 본편에 소리가 없으면 본편 길이만큼 무음을 넣어요
export async function wrapClips(file, intro, outro, ctx) {
  const list = [intro, file, outro], info = [];
  for (const f of list) info.push(await probe(f, ctx));
  const silent = info.map((x, i) => x.hasAudio ? '' : i).filter(i => i !== '');
  const inputs = [...list.flatMap(f => ['-i', f]), ...silent.flatMap(i => ['-f', 'lavfi', '-t', info[i].duration.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo'])];
  const chains = list.map((f, i) => `[${i}:v]scale=1920:1080,setsar=1,fps=30,format=yuv420p[v${i}];[${silent.includes(i) ? list.length + silent.indexOf(i) : i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
  const temp = file + '.wrap.mp4';
  try {
    await ff(['-y', ...inputs, '-filter_complex', `${chains.join(';')};${list.map((f, i) => `[v${i}][a${i}]`).join('')}concat=n=${list.length}:v=1:a=1[v][a]`,
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', temp], ctx);
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force: true }); }
  return { intro: info[0].duration, outro: info[2].duration };
}

// 채널별 롱폼 인트로·아웃트로 [파일, sha256]. 여기 없는 채널은 본편만
const KO_WRAP = { label: '한국 레슬링', intro: [KO_INTRO_16, KO_INTRO_16_SHA], outro: [KO_OUTRO_16, KO_OUTRO_16_SHA] };
export const LF_WRAPS = {
  'yt-asia': { label: '아시아', intro: [ASIA_INTRO_16, ASIA_INTRO_16_SHA], outro: [ASIA_OUTRO_16, ASIA_OUTRO_16_SHA] },
  'yt-wrestling': KO_WRAP,
  'yt-wrestling-kr': KO_WRAP,
};

export function createLongform({ root, homeRoot }) {
  fs.mkdirSync(root, { recursive: true });
  const jobs = new Map();
  const p = (J, ...a) => path.join(J.dir, ...a);
  const save = J => { fs.writeFileSync(p(J, 'job.json') + '.tmp', JSON.stringify(J.s, null, 1)); fs.renameSync(p(J, 'job.json') + '.tmp', p(J, 'job.json')); };
  for (const id of fs.readdirSync(root)) {
    try { const s = JSON.parse(fs.readFileSync(path.join(root, id, 'job.json'), 'utf8')); if (s.run && s.run.status === 'running') s.run = { ...s.run, status: 'error', msg: '실행기가 다시 켜져서 멈췄어요. 다시 눌러 주세요.' }; jobs.set(id, { id, dir: path.join(root, id), s, ctrl: {} }); } catch {}
  }
  const dlRel = J => J.s.src ? `유투브 롱폼/${J.s.dl || J.id}` : J.id;   // 재가공은 롱폼 폴더에 편별로
  const dlDir = J => path.join(HOME, 'Downloads', dlRel(J));
  const exportToDownloads = (J, rel, customName = '') => {
    try {
      if (path.resolve(root).startsWith(path.resolve(os.tmpdir()))) return;
      const src = p(J, rel); if (!exists(src)) return;
      const d = dlDir(J); fs.mkdirSync(d, { recursive: true });
      fs.copyFileSync(src, path.join(d, customName || path.basename(rel)));
    } catch {}
  };
  const exportClipToDownloads = (J, srcPath, fileName) => {
    try {
      if (path.resolve(root).startsWith(path.resolve(os.tmpdir()))) return;
      if (!exists(srcPath)) return;
      const d = path.join(dlDir(J), '자료'); fs.mkdirSync(d, { recursive: true });
      fs.copyFileSync(srcPath, path.join(d, fileName));
    } catch {}
  };
  const get = id => { const J = jobs.get(String(id || '')); if (!J) throw new StepError('없는 롱폼 작업이에요.'); return J; };
  const brand = rel => { const f = path.join(homeRoot, '브랜드', rel); return exists(f) ? f : ''; };
  const fileUrl = f => 'file://' + f.split(path.sep).map(encodeURIComponent).join('/') + '?v=' + Math.round(fs.statSync(f).mtimeMs); // 그림을 바꾸면 카드 캐시도 새로
  const noBrand = J => !!(J && J.s.ctx && J.s.ctx.brand !== 'matstory');   // 시리즈 사이트의 다른 채널: MAT STORY 마스코트·로고 안 씀
  const art = J => noBrand(J) ? { mascot: '', avatar: '', logo: '' } : ({ mascot: brand('matstory_mascot.png') ? fileUrl(brand('matstory_mascot.png')) : '', avatar: brand('matstory_avatar.png') ? fileUrl(brand('matstory_avatar.png')) : '', logo: brand('matstory_mark.png') ? fileUrl(brand('matstory_mark.png')) : '' });
  // 원본 소리 장면은 목소리가 아니라 고른 구간 길이
  const origLen = s => Math.min(20, Math.max(1.2, (secOf(s.clip.end) ?? 0) - (secOf(s.clip.start) ?? 0)));
  const timeline = J => { let t = 0; return J.s.scenes.map(s => { const d0 = s.orig ? origLen(s) : Math.max(1.4, (s.dur || clean(s.say).length / CPS) + 0.2), d = J.s.src ? Math.ceil(d0 * 30 - 0.01) / 30 : d0   /* 재가공: 프레임에 딱 맞춰야 장면이 많아도 자막·소리가 안 밀려요 */, a = t; t += d; return { a, b: t, d }; }); };
  const detail = J => {
    const tl = timeline(J), total = tl.length ? tl[tl.length - 1].b : 0, rd = f => { try { return fs.readFileSync(p(J, f), 'utf8'); } catch { return ''; } };
    const st = LF_STYLES.includes(J.s.style) ? J.s.style : 'siseon';
    const sf = {
      siseon: exists(p(J, STYLE_META.siseon.file)) ? STYLE_META.siseon.file : '',
      youmat: exists(p(J, STYLE_META.youmat.file)) ? STYLE_META.youmat.file : '',
      maestro: exists(p(J, STYLE_META.maestro.file)) ? STYLE_META.maestro.file : '',
      baron: exists(p(J, STYLE_META.baron.file)) ? STYLE_META.baron.file : '',
    };
    return { ok: true, id: J.id, ...J.s, style: st, styles: LF_STYLES, styleFiles: sf, noVoice: J.s.noVoice !== false,
      total: Math.round(total), voiced: J.s.scenes.filter(s => s.orig || s.dur && s.vt === clean(s.say)).length,
      clipsReady: J.s.scenes.filter(s => s.show === 'clip' && s.clipFile && exists(p(J, s.clipFile))).length,
      bgReady: J.s.scenes.filter(s => (s.clipFile && exists(p(J, s.clipFile))) || (s.bgFile && exists(p(J, s.bgFile)))).length,
      dlDir: `~/Downloads/${dlRel(J)}`,
      research: exists(p(J, '조사/research.md')), outFile: exists(p(J, '결과/롱폼.mp4')) ? '결과/롱폼.mp4' : '', previewFile: exists(p(J, '결과/미리보기.mp4')) ? '결과/미리보기.mp4' : '',
      thumbFile: exists(p(J, '결과/썸네일.jpg')) ? '결과/썸네일.jpg' : '', upload: rd('결과/업로드.txt'), record: rd('결과/녹음원고.txt'), voices: LF_VOICES, engine: lfEngine(J.s), edgeVoice: J.s.edgeVoice || EDGE_VOICES[0], seed: J.s.seed ?? SEED, cloneModel: J.s.cloneModel || 'hq', mascot: noBrand(J) || !!brand('matstory_mascot.png'), chrome: !!CHROME, mascotPath: path.join(homeRoot, '브랜드', 'matstory_mascot.png') };
  };

  // 시리즈 맥락 (롱폼 전용 사이트 /series/produce 가 넣어요): 채널·시리즈·회차
  function normCtx(c) {
    if (!c || typeof c !== 'object') return null;
    const t = (v, n) => str(v, n).replace(/\s+/g, ' ').trim();
    return { ch: t(c.ch, 40), chName: t(c.chName, 60), persona: t(c.persona, 900), brand: c.brand === 'matstory' ? 'matstory' : '', seriesId: t(c.seriesId, 16), series: t(c.series, 60), logline: t(c.logline, 300), format: t(c.format, 400), n: Math.max(0, Math.round(+c.n || 0)), total: Math.max(0, Math.round(+c.total || 0)), nextTitle: t(c.nextTitle, 80) };
  }
  const chOf = J => J.s.ch || J.s.ctx?.ch || '';   // 작업의 채널 (예전 작업은 ch 가 없어요)
  // LF_WRAPS 에 있는 채널 롱폼만 인트로·아웃트로. 영상을 못 구하면 본편 그대로 둬요
  async function wrapChannel(J, out, ctx) {
    const none = { intro: 0, outro: 0 }, ch = chOf(J);
    if (!Object.hasOwn(LF_WRAPS, ch)) return none;
    const w = LF_WRAPS[ch];
    const intro = await brandClip(homeRoot, ctx, ...w.intro, `${w.label} 롱폼 인트로를`, '본편 그대로 둬요.');
    const outro = intro && await brandClip(homeRoot, ctx, ...w.outro, `${w.label} 롱폼 아웃트로를`, '본편 그대로 둬요.');
    if (!outro) return none;
    ctx.log('김대리 인트로·아웃트로를 붙이는 중…');
    return wrapClips(out, intro, outro, ctx);
  }
  function start(b) {
    const src = b.src ? str(b.src, 600).trim() : ''; let topic = str(b.topic, 120).trim();
    if (src && !/^(https?:\/\/|\/|~\/|file:\/\/)/.test(src)) throw new StepError('영상 링크(https://…)를 넣거나 파일을 올려 주세요.');
    if (!topic && !src) throw new StepError('주제를 적어 주세요.');
    const topicAuto = !topic; if (topicAuto) topic = str(b.srcTitle, 120).trim() || (/^https?:/.test(src) ? '롱폼 재가공' : path.basename(src).replace(/\.[^.]+$/, '')) || '롱폼 재가공';
    const id = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '_' + (sanitize(topic, 24) || 'longform');
    const J = { id, dir: path.join(root, id), s: {}, ctrl: {} };
    for (const d of ['조사', '목소리', '카드', '소스', '조각', '결과']) fs.mkdirSync(p(J, d), { recursive: true });
    J.s = { created: Date.now(), ch: String(b.ch || '').replace(/[^\w-]/g, '').slice(0, 40), topic, angle: str(b.angle, 400), minutes: MINS.includes(+b.minutes) ? +b.minutes : 5, voice: LF_VOICES.includes(b.voice) ? b.voice : 'Eddy', rate: 205,
      style: LF_STYLES.includes(b.style) ? b.style : 'siseon', noVoice: b.noVoice !== false,
      title: '', titles: [], thumb: { l1: '', l2: '' }, desc: '', tags: [], sources: [], scenes: [], done: {}, run: null, ctx: normCtx(b.ctx), ...(src ? { src: { url: src, title: str(b.srcTitle, 200).trim() }, topicAuto } : {}) };
    jobs.set(id, J); save(J); return detail(J);
  }
  function update(J, b) {
    if (J.s.run && J.s.run.status === 'running') throw new StepError('작업이 도는 중이에요. 끝나거나 멈춘 뒤 바꿔 주세요.');
    for (const k of ['topic', 'angle', 'title', 'desc']) if (typeof b[k] === 'string') J.s[k] = b[k].slice(0, k === 'desc' ? 3000 : 400);
    if (MINS.includes(+b.minutes)) J.s.minutes = +b.minutes;
    if (LF_VOICES.includes(b.voice)) J.s.voice = b.voice;
    if (ENGINES_TTS.includes(b.engine)) J.s.engine = b.engine;
    if (CLONE_MODELS[b.cloneModel]) J.s.cloneModel = b.cloneModel;
    if (EDGE_VOICES.includes(b.edgeVoice)) J.s.edgeVoice = b.edgeVoice;
    if (b.seed !== '' && b.seed != null && Number.isInteger(+b.seed) && +b.seed >= 0 && +b.seed <= 2147483647) J.s.seed = +b.seed;
    if (LF_STYLES.includes(b.style)) J.s.style = b.style;
    if (typeof b.noVoice === 'boolean') J.s.noVoice = b.noVoice;
    if (+b.rate >= 140 && +b.rate <= 240) J.s.rate = Math.round(+b.rate);
    if (b.thumb && typeof b.thumb === 'object') J.s.thumb = { l1: str(b.thumb.l1 ?? J.s.thumb.l1, 20), l2: str(b.thumb.l2 ?? J.s.thumb.l2, 20) };
    if (J.s.src && b.srcCredit !== undefined) J.s.src.channel = str(b.srcCredit, 80).trim();   // 화면 맨 아래 "영상:" 출처
    if (Array.isArray(b.scenes)) { const old = new Map(J.s.scenes.map(s => [s.id, s])); J.s.scenes = normScenes(b.scenes).map(s => { const o = old.get(s.id) || {}; return { ...s, dur: o.dur || 0, vt: o.vt || '', clipFile: o.clipFile && o.clipKey === clipKey(s, o) ? o.clipFile : '', clipKey: o.clipKey || '', bgFile: (o.bgFile && exists(p(J, o.bgFile))) ? o.bgFile : (s.bgFile || '') }; }); }
    save(J); return detail(J);
  }
  const clipKey = (s, o = s) => sha([s.clip.url, s.clip.start, s.orig ? 'orig' + s.clip.end : Math.round(((o.dur || s.dur) || clean(s.say).length / CPS) * 10)].join('|'));

  // ---- 1 대본 (Claude, 조사 포함) ----
  async function stepScript(J, ctx) {
    const st = AI_STYLES['yt-mat'], min = J.s.minutes, chars = Math.round(min * 60 * CPS * 0.95), rs = p(J, '조사/research.md');
    const E = { dir: J.dir, p: (...a) => p(J, ...a) };
    ctx.log(`Claude 가 조사하고 대본을 써요 (${min}분, 내레이션 약 ${chars}자) · 3~8분`);
    const C = J.s.ctx, mat = !C || C.brand === 'matstory';
    const who = mat ? `너는 레슬링·그래플링 해설 유튜브 채널 "만두귀 김대리"(${st.handle})의 롱폼 작가다.\n화자: ${st.voice}${C && C.ch === 'yt-wrestling-kr' ? `\n이 영상은 "${C.chName}" 쪽이다. 해외 원어 발언과 내 해설을 구분한다.` : ''}` : `너는 유튜브 채널 "${C.chName}"의 롱폼 작가다.\n채널 성격: ${C.persona}`;
    const ser = C && C.series ? `\n[시리즈] 이 영상은 시리즈 「${C.series}」 ${C.n}편${C.total ? `(전 ${C.total}편)` : ''}이다. 시리즈 소개: ${C.logline}\n회차 공통 구조: ${C.format} — 이 구조를 아래 대본 구조 안에 녹인다. 인사에서 "「${C.series}」 ${C.n}편"을 한 번 말한다.${C.nextTitle ? `\ncta 에서 다음 편 「${C.nextTitle}」을 한 문장으로 예고한다.` : ''}\n제목 후보 중 2개는 끝에 "| ${C.series} ${C.n}편" 처럼 시리즈 이름을 붙인다.` : '';
    const j = await askClaude(E, ctx, `${skills(ctx, ['source-check-research', 'hook-first-script'])}${who}
이번 할 일: "헬마드(헬스 건강 정보 채널)" 식 과학 해설 롱폼 대본. 길이 ${min}분, 내레이션 모두 약 ${chars}자 (한국어 초당 6.5자).
주제: ${J.s.topic}${J.s.angle ? `\n내 각도·하고 싶은 말: ${J.s.angle}` : ''}${ser}

먼저 할 일: 이 주제를 source-check-research 방식(한·영 WebSearch, A/B/C 등급, 교차 확인, 확인 못 한 것 표시)으로 조사해서 Write 도구로 ${rs} 에 저장한다. ${mat ? '연구 논문·메타분석·공식 통계(UWW, 올림픽, UFC Stats 등)를 찾는다.' : '원문·공식 자료·법령·통계·방송 원본 같은 1차 출처를 찾는다.'} 대본의 숫자·연구·인용은 A·B 등급만 쓴다. 지어내지 않는다.

대본 구조 (헬마드 공식, 순서 그대로):
1) hook (0~20초): ${mat ? `유명 선수·코치의 말 또는 흔한 통념 하나 + 질문 2~3개. 결론을 다 말하지 않는다. 예 "올림픽 레슬러를 만나 본 사람들은 다 똑같은 말을 합니다. '힘이 사람 힘이 아니다.' 근육이 더 큰 보디빌더보다 왜 셀까요?"` : '흔한 통념이나 실제 발언·장면 하나 + 질문 2~3개. 결론을 다 말하지 않는다.'}
2) intro: ${mat ? '"안녕하세요, 퇴근하고 매트 가는 만두귀 김대리입니다."' : `"안녕하세요, ${C.chName} 입니다." 처럼 채널 이름으로 짧게 인사`} + 오늘 무엇을 풀지 약속 한 문장.
3) point 3~5개: 전환어 고정 ("자, 첫 번째는 ~입니다", "자, 다음은 ~", "그리고 하나 더", "마지막으로"). 포인트 시작마다 chapter 카드. 포인트마다 근거(연구·숫자·원문) 하나 이상 + ${mat ? '직장인 생활체육 레슬러로서 체감·실천 한 줄' : '시청자 삶에 닿는 한 줄'}.
4) twist 한 번: "그런데 이렇게 단순한데 왜 ~?" 같은 의외의 원인.
5) summary: list 카드로 체크리스트 3~5줄 ("결국, ~는 이렇게 정리됩니다").
6) cta: 구독·좋아요·알림 부탁 + ${mat ? '고정 인사 "오늘도 매트 위에서 다치지 마시고요, 퇴근 후에 또 뵙겠습니다."' : '짧은 끝인사'}
말투: 존댓말, 짧은 문장, "~거든요 / ~죠 / ~는 겁니다". 수치·연도를 자주 말한다. 영상에 없는 일화를 지어내지 않는다.

장면(scenes): 한 장면 = 내레이션 1~2문장 (15~60자, 2~8초). 장면마다 화면을 정한다:
- show "card" (전체의 35~45%): card.kind = chapter(title "첫 번째" 처럼 번호, sub 포인트 이름) / title(큰 제목 + sub 부제) / list(title + items 2~5개) / number(value 큰 숫자 예 "2.3배", title 설명, sub 출처 예 "2019 메타분석") / vs(title, left {name, items}, right {name, items}) / quote(title = 인용문, sub = 누가). 카드 글은 짧게 (title 14자 안팎, items 각 16자 안팎).
- 도식·그래픽·비교·숫자가 필요한 설명은 반드시 card 로 (vs·list·number·title). clip 은 실제로 찍힌 경기·훈련 영상만.
- show "clip": clip.query = 어떤 실제 영상이 필요한지 구체적으로 (예 ${mat ? '"레슬러 그립 파이팅 클로즈업", "UWW 결승 들어 던지기 장면", "체육관 스파링"' : '"해당 방송 장면", "관련 뉴스 화면", "현장 자료 화면"'}). 남의 경기 영상을 길게 쓰지 않도록 clip 장면은 8초 이하.
part: hook | intro | point | twist | summary | cta

또 정할 것:
- titles: 제목 후보 6개 (${mat ? '' : '채널 성격에 맞게 · '}헬마드 공식: "안타깝게도, ~는 정말 이렇게 ~합니다..", "~하는 과학적인 이유", "~ (과학 근거 기반)", 따옴표 핵심어 '…'). 40자 이내.
- thumb: l1 (흰 줄, 8자 이내), l2 (빨간 줄, 8자 이내). 예 ${mat ? 'l1 "레슬러는 왜", l2 "힘이 셀까?"' : 'l1 "진짜 이유는", l2 "따로 있다"'}
- desc: 설명란 첫 두 줄 (검색어 포함, 120자 이내)
- tags: 10개
- sources: 대본에 쓴 사실과 출처 [{"fact":"","url":"","grade":"A|B"}]

JSON 하나만 답해라:
{"titles":[""],"thumb":{"l1":"","l2":""},"desc":"","tags":[""],"sources":[{"fact":"","url":"","grade":"A"}],
"scenes":[{"part":"hook","say":"","show":"clip","clip":{"query":""}},{"part":"point","say":"","show":"card","card":{"kind":"chapter","title":"첫 번째","sub":""}},{"part":"point","say":"","show":"card","card":{"kind":"number","value":"","title":"","sub":""}}]}`, x => scriptErrors(x, min));
    J.s.titles = strs(j.titles, 8, 80); J.s.title = J.s.title || J.s.titles[0] || J.s.topic;
    J.s.thumb = { l1: str(j.thumb.l1, 20), l2: str(j.thumb.l2, 20) }; J.s.desc = str(j.desc, 600); J.s.tags = strs(j.tags, 15, 40);
    J.s.sources = (Array.isArray(j.sources) ? j.sources : []).slice(0, 30).map(x => ({ fact: str(x.fact, 200), url: str(x.url, 400), grade: str(x.grade, 2) }));
    J.s.scenes = normScenes(j.scenes.map((s, i) => ({ ...s, id: 's' + (i + 1) })));
    ctx.log(`대본 완성: 장면 ${J.s.scenes.length}개 · 카드 ${J.s.scenes.filter(s => s.show === 'card').length}개 · 영상 ${J.s.scenes.filter(s => s.show === 'clip').length}개`);
  }

  // ---- 롱폼 재가공: 원본 받기 → 대본 → 장면 자르기 → 목소리 길이 → 완성 → 썸네일까지 한 번에 ----
  async function stepRemix(J, ctx, opts = {}) {
    if (!J.s.src) throw new StepError('재가공할 원본 영상이 없는 작업이에요.');
    const P = (...a) => p(J, ...a);
    await fetchSource(J, P, ctx); save(J);
    if (opts.rewrite || !J.s.scenes.length) {
      const j = await writeRemix(J, P, ctx);
      J.s.topic = str(clean(j.topic) || J.s.topic, 120);
      J.s.titles = strs(j.titles, 8, 80); J.s.title = J.s.titles[0] || J.s.topic; J.s.thumb = { l1: str(j.thumb.l1, 20), l2: str(j.thumb.l2, 20) }; J.s.desc = str(j.desc, 600); J.s.tags = strs(j.tags, 15, 40);
      J.s.sources = (Array.isArray(j.sources) ? j.sources : []).slice(0, 30).map(x => ({ fact: str(x.fact, 200), url: str(x.url, 400), grade: str(x.grade, 2) }));
      J.s.scenes = normScenes(j.scenes); J.s.dl ||= `${sanitize(J.s.title, 50) || J.id} (재가공 ${J.id.slice(4, 8)})`; save(J);
    }
    const sub = (a, b) => ({ ...ctx, pct: n => ctx.pct(Math.round(a + n * (b - a) / 100)) });
    await stepRender(J, sub(70, 98), {});
    await stepThumb(J, ctx);
    ctx.log(`재가공 초안 완성 · ~/Downloads/${dlRel(J)}/ · 아래에서 말과 장면을 고치고 다시 만들 수 있어요`);
  }
  // 원본에서 장면마다 잘라요 (소리째, 이미 자른 장면은 그대로)
  async function cutSource(J, ctx) {
    const src = p(J, J.s.src.file || '소스/원본.mp4'); if (!exists(src)) throw new StepError('원본 영상이 없어요. "처음부터 다시"를 눌러 주세요.');
    const todo = J.s.scenes.filter(s => s.show === 'clip' && !s.clip.url); let next = 0;
    await Promise.all(Array.from({ length: 3 }, async () => { while (next < todo.length) {
      const s = todo[next++], key = clipKey(s), f = `소스/${s.id}_${key}.mp4`; if (ctx.aborted()) throw new StopError('멈췄어요');
      if (!exists(p(J, f))) {
        const len = s.orig ? origLen(s) + 0.3 : Math.max(1.6, (s.dur || clean(s.say).length / CPS) + 0.6), a = Math.min(secOf(s.clip.start) || 0, Math.max(0, J.s.src.duration - len)), tmp = p(J, f + '.tmp.mp4');
        await ff(['-y', '-ss', a.toFixed(2), '-t', len.toFixed(2), '-i', src, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-ar', '48000', '-ac', '2', tmp], ctx); fs.renameSync(tmp, p(J, f));
      }
      s.clipFile = f; s.clipKey = key;
    } })); save(J);
  }

  // ---- 2 목소리 (맥 say · 내 목소리 복제 · edge-tts, 고친 장면만) ----
  // 아직 안 고른 작업: 옛 say 설정 그대로 (예전에 지운 엔진이 남아 있으면 내 녹음이 있을 때 clone, 없으면 edge)
  const lfEngine = s => !s.engine ? 'say' : ENGINES_TTS.includes(s.engine) ? s.engine : pickSample(readSamples(homeRoot), '') && cloneSupported() ? 'clone' : 'edge';
  // 맥 say 가 가끔 끝나지 않고 멈춰요: 40초가 지나면 끄고 두 번까지 다시 해요
  async function saySafe(args, out, ctx) {
    for (let i = 0; ; i++) {
      let child = null, late = false; const tm = setTimeout(() => { late = true; try { child?.kill('SIGKILL'); } catch {} }, 40000);
      try { return await run('/usr/bin/say', args, { ...ctx, setChild: c => { child = c; ctx.setChild(c); } }); }
      catch (e) { if (!late || ctx.aborted()) throw e; fs.rmSync(out, { force: true }); if (i >= 2) throw new StepError('맥 음성이 계속 멈춰요. 맥을 다시 켠 뒤 해 보거나, 다른 목소리를 골라 주세요.'); ctx.log('맥 음성이 멈춰서 다시 만들어요…'); }
      finally { clearTimeout(tm); }
    }
  }
  async function stepVoice(J, ctx) {
    if (!J.s.scenes.length) throw new StepError('대본을 먼저 만들어 주세요.');
    const engine = lfEngine(J.s), samples = engine === 'clone' ? readSamples(homeRoot) : null;
    if (engine === 'clone' && !pickSample(samples, '')) throw new StepError('먼저 내 목소리를 녹음해 저장해 주세요 (유튜브 7번 자막·대본·목소리 칸).');
    // 장면마다: 한글이면 한국어 녹음, 영어면 English 녹음
    const sampleOf = s => samples && pickSample(samples, clean(s.say)), keyOf = s => lfVoiceKey({ ...J.s, engine }, sampleOf(s)?.at, sampleOf(s)?.lang);
    const who = engine === 'say' ? J.s.voice : engine === 'edge' ? J.s.edgeVoice || EDGE_VOICES[0] : '내 목소리';
    const todo = J.s.scenes.filter(s => !s.orig && !(s.dur && s.vt === clean(s.say) && s.vf && exists(p(J, s.vf)) && s.vv === keyOf(s)));
    ctx.log(`목소리 ${todo.length}개 만들어요 (${who}, 고친 장면만)`);
    const fileOf = s => `목소리/${s.id}_${sha(clean(s.say) + keyOf(s))}.${engine === 'say' ? 'aiff' : 'wav'}`;
    let n = 0;
    const took = async s => {
      const t = clean(s.say), f = fileOf(s), dd = (await probe(p(J, f), ctx)).duration || 0;
      if (dd < Math.max(0.4, t.length / 25)) { fs.rmSync(p(J, f), { force: true }); throw new StepError(engine === 'say' ? `장면 ${s.id} 목소리가 비었어요 (${J.s.voice} 한국어 음성이 이 맥에 있는지 확인: 시스템 설정 → 손쉬운 사용 → 읽기 및 말하기).` : `장면 ${s.id} 목소리가 너무 짧아요. 다시 눌러 주세요.`); }
      s.vf = f; s.vt = t; s.vv = keyOf(s); s.dur = Math.round(dd * 100) / 100;
      ctx.pct(Math.round(++n / todo.length * 100)); if (n % 8 === 0) save(J);
    };
    if (engine === 'clone') {   // 모델을 한 번만 올려서 한꺼번에
      const make = todo.filter(s => !exists(p(J, fileOf(s))));
      for (const s of todo) if (!make.includes(s)) await took(s);
      if (make.length) {
        let done = Promise.resolve(), failed = null;
        await cloneBatch({ model: J.s.cloneModel, items: make.map(s => ({ text: clean(s.say), seed: J.s.seed ?? SEED, out: p(J, fileOf(s)), sample: sampleOf(s) })) }, ctx,
          i => { done = done.then(() => took(make[i])).catch(e => { failed ||= e; }); }).finally(() => done);
        if (failed) throw failed;
      }
    } else for (const s of todo) {
      if (ctx.aborted()) throw new StopError('멈췄어요');
      const t = clean(s.say), f = fileOf(s);
      if (!exists(p(J, f))) {
        if (engine === 'say') await saySafe(['-v', sayVoice(J.s.voice), '-r', String(J.s.rate), '-o', p(J, f), '--', t], p(J, f), ctx);
        else await tts({ engine, text: t, out: p(J, f), voice: J.s.edgeVoice || EDGE_VOICES[0], rate: Math.max(-50, Math.min(50, Math.round((J.s.rate / 205 - 1) * 100))) }, ctx);
      }
      await took(s);
    }
    const tl = timeline(J); ctx.log(`목소리 끝 · 전체 길이 약 ${mmss(tl.length ? tl[tl.length - 1].b : 0)}`);
  }

  // ---- 3 영상 장면 받기 (내가 넣은 링크·시작 시각에서 그 장면 길이만큼) ----
  async function stepClips(J, ctx) {
    const want = J.s.scenes.filter(s => s.show === 'clip' && s.clip.url);
    if (!want.length) throw new StepError('영상 장면에 링크를 하나도 안 넣었어요. 링크가 없는 영상 장면은 만들기에서 설명 카드로 그려요.');
    for (const [i, s] of want.entries()) {
      if (ctx.aborted()) throw new StopError('멈췄어요');
      const key = clipKey(s), f = `소스/${s.id}_${key}.mp4`;
      if (s.clipFile === f && exists(p(J, f))) continue;
      const a = secOf(s.clip.start) || 0, len = Math.min(12, Math.max(2, (s.dur || clean(s.say).length / CPS) + 1));
      ctx.log(`장면 ${s.id} 받는 중 (${mmss(a)}부터 ${len.toFixed(1)}초)`);
      try {
        if (/^https?:\/\//.test(s.clip.url)) await run(YTDLP, ['--no-warnings', '--no-playlist', '-f', SRC_FORMAT, '--merge-output-format', 'mp4', '--download-sections', `*${a}-${a + len}`, '--force-keyframes-at-cuts', '--ffmpeg-location', path.dirname(FFMPEG), '-o', p(J, f), s.clip.url], ctx);
        else { const src = s.clip.url.replace(/^~(?=\/)/, HOME); if (!exists(src)) throw new StepError('파일이 없어요: ' + src); await ff(['-y', '-ss', String(a), '-t', String(len), '-i', src, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-an', p(J, f)], ctx); }
      } catch (e) { if (e instanceof StopError) throw e; ctx.log(`  장면 ${s.id} 못 받았어요 (카드로 그려요): ${String(lastLines(e.err) || e.message).slice(0, 140)}`); continue; }
      if (exists(p(J, f))) { s.clipFile = f; s.clipKey = key; }
      ctx.pct(Math.round((i + 1) / want.length * 100)); save(J);
    }
  }

  // ---- 3-A 영상·사진 자동 찾기 (유튜브 액션 클립 우선 + 위키백과 사진 폴백) ----
  async function searchYtClip(query, ctx) {
    try {
      const r = await run(YTDLP, [
        '--no-warnings', '--no-playlist',
        '--extractor-args', 'youtube:player_client=web_safari',
        '--flat-playlist', '--dump-json', `ytsearch5:${query}`
      ], ctx);
      const list = [];
      for (const line of String(r.out || '').split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const j = JSON.parse(line);
          const dur = Number(j.duration || 0);
          const u = j.webpage_url || (j.id ? `https://www.youtube.com/watch?v=${j.id}` : '');
          if (!u || /\/shorts\//.test(u)) continue;
          if (dur >= 25 && dur <= 1800) list.push({ id: j.id || u, url: u, dur, title: j.title || '' });
        } catch {}
      }
      return list;
    } catch (e) { if (e instanceof StopError) throw e; return []; }
  }
  async function wikiFallbackClip(query, outPath, durSec, ctx) {
    try {
      const u = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=4&prop=imageinfo&iiprop=url|size&iiurlwidth=1600&format=json&gsrsearch=${encodeURIComponent(query)}`;
      const res = await fetch(u, { headers: { 'User-Agent': 'FieldnoteLongform/1.0' } });
      if (!res.ok) return false;
      const data = await res.json();
      const pages = Object.values((data && data.query && data.query.pages) || {});
      for (const pg of pages) {
        const info = (pg.imageinfo || [])[0];
        if (!info) continue;
        const imgUrl = info.thumburl || info.url;
        if (!imgUrl || !/\.(jpe?g|png)/i.test(imgUrl) || (info.width && info.width < 600)) continue;
        const ir = await fetch(imgUrl, { headers: { 'User-Agent': 'FieldnoteLongform/1.0' } });
        if (!ir.ok) continue;
        const buf = Buffer.from(await ir.arrayBuffer());
        if (buf.length < 15000) continue;
        const tmpImg = outPath + '.img.jpg';
        fs.writeFileSync(tmpImg, buf);
        const fr = Math.max(90, Math.round(durSec * 30));
        try {
          await ff(['-y', '-i', tmpImg, '-vf', `scale=2600:1462:force_original_aspect_ratio=increase,crop=2600:1462,zoompan=z='min(1+0.0003*on,1.09)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${fr}:s=1920x1080:fps=30,vignette=PI/7,setsar=1,format=yuv420p`,
            '-t', durSec.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-an', outPath], ctx);
          return exists(outPath);
        } finally { fs.rmSync(tmpImg, { force: true }); }
      }
    } catch (e) { if (e instanceof StopError) throw e; }
    return false;
  }
  async function stepAutoClips(J, ctx, opts = {}) {
    const includeCards = opts.all !== false;
    const todo = J.s.scenes.filter(s =>
      (s.show === 'clip' && !(s.clipFile && exists(p(J, s.clipFile)))) ||
      (includeCards && s.show === 'card' && !(s.bgFile && exists(p(J, s.bgFile))))
    );
    if (!todo.length) { ctx.log('모든 장면의 영상·사진 자료가 이미 준비돼 있어요.'); return; }
    ctx.log(`장면 ${todo.length}개에 어울리는 실제 영상·사진을 자동으로 찾아요…`);
    const usedBuckets = new Set();
    let okN = 0;
    for (const [i, s] of todo.entries()) {
      if (ctx.aborted()) throw new StopError('멈췄어요');
      const baseQ = (s.clip && clean(s.clip.query)) || [s.card?.title, s.card?.sub, J.s.topic].filter(Boolean).map(clean).join(' ');
      const len = Math.min(10, Math.max(3.5, (s.dur || clean(s.say).length / CPS) + 1.2));
      ctx.log(`[${i + 1}/${todo.length}] ${s.id} 찾는 중: ${baseQ.slice(0, 42)}`);
      let fetchedRel = '';
      const cands = await searchYtClip(baseQ, ctx);
      for (const c of cands) {
        let a = Math.max(15, Math.min(Math.round(c.dur * 0.28), Math.max(15, c.dur - 15)));
        while (usedBuckets.has(`${c.id}:${Math.floor(a / 12)}`) && a + 15 < c.dur - 12) a += 14;
        const bk = `${c.id}:${Math.floor(a / 12)}`;
        if (usedBuckets.has(bk)) continue;
        usedBuckets.add(bk);
        const rel = `소스/${s.id}_auto_${sha(c.url + '|' + a + '|' + len.toFixed(1))}.mp4`;
        try {
          await run(YTDLP, [
            '--no-warnings', '--no-playlist', '--extractor-args', 'youtube:player_client=web_safari',
            '-f', SRC_FORMAT, '--merge-output-format', 'mp4',
            '--download-sections', `*${a}-${a + len}`, '--force-keyframes-at-cuts',
            '--ffmpeg-location', path.dirname(FFMPEG), '-o', p(J, rel), c.url
          ], ctx);
          if (exists(p(J, rel))) {
            if (s.show === 'clip') { s.clip.url = c.url; s.clip.start = mmss(a); s.clipFile = rel; s.clipKey = clipKey(s); }
            else s.bgFile = rel;
            fetchedRel = rel;
            break;
          }
        } catch (e) { if (e instanceof StopError) throw e; }
      }
      if (!fetchedRel) {
        const rel = `소스/${s.id}_wiki_${sha(baseQ)}.mp4`;
        if (await wikiFallbackClip(baseQ, p(J, rel), Math.max(6, len), ctx)) {
          if (s.show === 'clip') { s.clipFile = rel; s.clipKey = clipKey(s); }
          else s.bgFile = rel;
          fetchedRel = rel;
        }
      }
      if (fetchedRel) {
        okN++;
        exportClipToDownloads(J, p(J, fetchedRel), `${s.id}.mp4`);
      }
      ctx.pct(Math.round((i + 1) / todo.length * 100));
      if (i % 3 === 2 || i === todo.length - 1) save(J);
    }
    ctx.log(`자동 자료 찾기 끝 · ${okN}/${todo.length}장면 연결 완료 (~/Downloads/${dlRel(J)}/자료/)`);
  }

  // 크롬으로 HTML 한 장 찍기
  async function shot(html, png, w, h, ctx, opts = {}) {   // 다른 크롬과 부딪치면 못 찍을 때가 있어서 한 번 더 해요
    try { return await shotOnce(html, png, w, h, ctx, opts); } catch (e) { if (e instanceof StopError || ctx.aborted?.()) throw e; await new Promise(r => setTimeout(r, 1500)); return shotOnce(html, png, w, h, ctx, opts); }
  }
  async function shotOnce(html, png, w, h, ctx, opts = {}) {
    const hf = png.replace(/\.png$/, '.html'); fs.writeFileSync(hf, html); try { fs.unlinkSync(png); } catch {}
    const bgArgs = opts.transparent ? ['--default-background-color=00000000'] : [];
    await new Promise((res, rej) => { const c = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--allow-file-access-from-files', ...bgArgs, `--user-data-dir=${path.join(os.tmpdir(), `fieldnote-chrome-lf-${process.pid}`)}`, '--virtual-time-budget=6000', `--window-size=${w},${h}`, `--screenshot=${png}`, fileUrl(hf)], { stdio: 'ignore' }); ctx.setChild?.(c);
      const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch {} }, 45000); c.on('exit', () => { clearTimeout(t); res(); }); c.on('error', e => { clearTimeout(t); rej(e); }); });
    fs.rmSync(hf, { force: true });
    if (!exists(png)) throw new StepError('크롬으로 카드를 못 그렸어요.');
  }
  async function shotTransparent(bodyHtml, png, ctx) {
    if (exists(png)) return png;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0;padding:0}html,body{width:1920px;height:1080px;overflow:hidden;background:transparent!important;font-family:'Apple SD Gothic Neo','Noto Sans KR',sans-serif;color:#fff}</style></head><body>${bodyHtml}</body></html>`;
    await shot(html, png, 1920, 1080, ctx, { transparent: true });
    return png;
  }
  // 재가공 장 제목: 검은 화면에 흰 글씨 (격투시선 방식)
  const chapterPng = (J, s, ctx) => { const t = clean(s.card.title), h = `<div style="position:absolute;inset:0;background:#000;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 200px;font-size:${t.length > 14 ? 78 : 96}px;font-weight:800;letter-spacing:-2px;word-break:keep-all;line-height:1.25">${hesc(t)}</div>`; return shotTransparent(h, p(J, `카드/장_${sha(h)}.png`), ctx); };
  // 아래 자막: 한 줄 26자 안팎으로 나눠 차례로 (헬마드처럼 한 줄씩)
  function pieces(t, maxChars = 26) { const ws = clean(t).split(' '), out = ['']; for (const w of ws) { if (out[out.length - 1] && (out[out.length - 1] + ' ' + w).length > maxChars) out.push(w); else out[out.length - 1] = (out[out.length - 1] + ' ' + w).trim(); } return out.filter(Boolean); }
  const ts = x => { x = Math.max(0, x); return `${Math.floor(x / 3600)}:${String(Math.floor(x % 3600 / 60)).padStart(2, '0')}:${(x % 60).toFixed(2).padStart(5, '0')}`; };
  const assEsc = s => String(s).replace(/[{}\\]/g, '');

  // ---- 4가지 비교 스타일 오버레이 & 자막 생성기 ----
  function siseonLabelHtml(s, J) {
    const raw = clean((s && s.clip && s.clip.note) || (s && s.card && (s.card.sub || s.card.title)) || '');
    const lbl = raw.replace(/^출처:\s*/i, '').slice(0, 64);
    if (!lbl) return '';
    return `<div style="position:absolute;left:44px;top:27px;font-size:21px;font-weight:600;color:#b4bac4;letter-spacing:-0.2px">${hesc(lbl)}</div>`;
  }
  function overlayHtmlFor(style, s, J) {
    if (style === 'siseon') return siseonLabelHtml(s, J);
    const card = (s && s.card) || {};
    const k = card.kind || 'title';
    if (style === 'youmat') {
      const top = k === 'number' ? `${card.value || ''} · ${card.title || ''}`
        : k === 'quote' ? `“${card.title || ''}”`
        : k === 'chapter' ? `${card.title || ''} — ${card.sub || ''}`
        : (card.title || '');
      const sub = k === 'chapter' ? (J.s.ctx?.series ? `${J.s.ctx.series} ${J.s.ctx.n || ''}편` : J.s.topic) : (card.sub || (card.items || []).slice(0, 3).join(' · '));
      return `<div style="position:absolute;left:64px;bottom:122px;max-width:960px;background:rgba(10,12,16,.76);border-left:5px solid #ff4d57;border-radius:0 10px 10px 0;padding:14px 24px;box-shadow:0 8px 30px rgba(0,0,0,.5)">
        <div style="font-size:30px;font-weight:800;line-height:1.25;color:#f7f8fa">${hesc(top)}</div>
        ${sub ? `<div style="font-size:20px;font-weight:600;color:#cfd5de;margin-top:4px">${hesc(sub)}</div>` : ''}
      </div>`;
    }
    if (style === 'maestro') {
      if (k === 'number') {
        return `<div style="position:absolute;left:56px;top:44px;background:rgba(12,14,18,.84);border:1px solid rgba(255,224,51,.45);border-left:6px solid #ffe033;border-radius:10px;padding:16px 26px;box-shadow:0 10px 34px rgba(0,0,0,.55)">
          <div style="font-size:48px;font-weight:900;color:#ffe033;line-height:1.05">${hesc(card.value)}</div>
          <div style="font-size:24px;font-weight:800;color:#fff;margin-top:4px">${hesc(card.title)}</div>
          ${card.sub ? `<div style="font-size:17px;font-weight:600;color:#b8c0cc;margin-top:2px">${hesc(card.sub)}</div>` : ''}
        </div>`;
      }
      if (k === 'vs') {
        const L = card.left || {}, R = card.right || {};
        return `<div style="position:absolute;right:56px;top:44px;width:540px;background:rgba(12,14,18,.86);border:1px solid rgba(255,255,255,.22);border-radius:12px;padding:18px 22px;box-shadow:0 12px 36px rgba(0,0,0,.6)">
          <div style="font-size:22px;font-weight:900;color:#ffe033;margin-bottom:10px">${hesc(card.title)}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
            <div style="background:rgba(255,255,255,.06);border-radius:8px;padding:10px 12px"><div style="font-size:19px;font-weight:900;color:#7ec8ff;margin-bottom:4px">${hesc(L.name)}</div>${(L.items || []).map(x => `<div style="font-size:16px;color:#e5e9f0;line-height:1.45">• ${hesc(x)}</div>`).join('')}</div>
            <div style="background:rgba(255,224,51,.1);border:1px solid rgba(255,224,51,.4);border-radius:8px;padding:10px 12px"><div style="font-size:19px;font-weight:900;color:#ffe033;margin-bottom:4px">${hesc(R.name)}</div>${(R.items || []).map(x => `<div style="font-size:16px;color:#fff;line-height:1.45">• ${hesc(x)}</div>`).join('')}</div>
          </div>
        </div>`;
      }
      if (k === 'list') {
        return `<div style="position:absolute;left:56px;top:44px;max-width:600px;background:rgba(12,14,18,.84);border-left:6px solid #ffe033;border-radius:10px;padding:16px 24px;box-shadow:0 10px 34px rgba(0,0,0,.55)">
          <div style="font-size:24px;font-weight:900;color:#ffe033;margin-bottom:8px">${hesc(card.title)}</div>
          ${(card.items || []).map(x => `<div style="font-size:20px;font-weight:700;color:#f4f6fa;line-height:1.5">• ${hesc(x)}</div>`).join('')}
        </div>`;
      }
      return `<div style="position:absolute;left:56px;top:44px;background:rgba(12,14,18,.82);border-left:6px solid #ffe033;border-radius:10px;padding:14px 24px;box-shadow:0 10px 30px rgba(0,0,0,.55)">
        <div style="font-size:28px;font-weight:900;color:#fff">${hesc(card.title)}</div>
        ${card.sub ? `<div style="font-size:20px;font-weight:700;color:#ffe033;margin-top:3px">${hesc(card.sub)}</div>` : ''}
      </div>`;
    }
    // baron: 좌측 캐릭터 자리 비워 두고 우측·중앙 크림 종이 코믹 잉크 팝업 카드
    let inner = '';
    if (k === 'number') {
      inner = `<div style="font-size:22px;font-weight:900;color:#c92a2a;letter-spacing:2px;margin-bottom:6px">KEY RECORD</div>
        <div style="font-size:108px;font-weight:900;color:#d92b32;line-height:1;letter-spacing:-3px">${hesc(card.value)}</div>
        <div style="font-size:38px;font-weight:900;color:#181c22;margin-top:12px;line-height:1.25">${hesc(card.title)}</div>
        ${card.sub ? `<div style="font-size:22px;font-weight:700;color:#5c6470;margin-top:8px">${hesc(card.sub)}</div>` : ''}`;
    } else if (k === 'vs') {
      const L = card.left || {}, R = card.right || {};
      inner = `<div style="font-size:36px;font-weight:900;color:#181c22;margin-bottom:18px;text-align:center">${hesc(card.title)}</div>
        <div style="display:grid;grid-template-columns:1fr auto 1fr;gap:16px;align-items:stretch">
          <div style="background:#edf2f8;border:3px solid #2b6cb0;border-radius:14px;padding:18px"><div style="font-size:30px;font-weight:900;color:#1e4e8c;margin-bottom:10px">${hesc(L.name)}</div>${(L.items || []).map(x => `<div style="font-size:23px;font-weight:700;color:#222;line-height:1.5">• ${hesc(x)}</div>`).join('')}</div>
          <div style="display:flex;align-items:center;font-size:40px;font-weight:900;color:#d92b32">VS</div>
          <div style="background:#fff1f1;border:3px solid #d92b32;border-radius:14px;padding:18px"><div style="font-size:30px;font-weight:900;color:#c92a2a;margin-bottom:10px">${hesc(R.name)}</div>${(R.items || []).map(x => `<div style="font-size:23px;font-weight:700;color:#222;line-height:1.5">• ${hesc(x)}</div>`).join('')}</div>
        </div>`;
    } else if (k === 'list') {
      inner = `<div style="font-size:38px;font-weight:900;color:#181c22;margin-bottom:14px">${hesc(card.title)}</div>
        <div style="display:flex;flex-direction:column;gap:10px">${(card.items || []).map((x, idx) => `<div style="display:flex;align-items:center;gap:14px;background:#fff;border:2px solid #d8d0c0;border-radius:12px;padding:12px 18px;font-size:27px;font-weight:800;color:#181c22"><span style="width:36px;height:36px;border-radius:50%;background:#d92b32;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:20px;font-weight:900;flex:none">${idx + 1}</span><span>${hesc(x)}</span></div>`).join('')}</div>`;
    } else if (k === 'quote') {
      inner = `<div style="font-size:48px;font-weight:900;color:#181c22;line-height:1.3">“${hesc(card.title)}”</div>${card.sub ? `<div style="font-size:26px;font-weight:800;color:#d92b32;margin-top:14px">— ${hesc(card.sub)}</div>` : ''}`;
    } else {
      inner = `${k === 'chapter' ? '<div style="font-size:22px;font-weight:900;color:#d92b32;letter-spacing:3px;margin-bottom:6px">POINT</div>' : ''}<div style="font-size:58px;font-weight:900;color:#181c22;line-height:1.15">${hesc(card.title)}</div>${card.sub ? `<div style="font-size:32px;font-weight:800;color:#d92b32;margin-top:10px">${hesc(card.sub)}</div>` : ''}`;
    }
    return `<div style="position:absolute;left:440px;right:84px;top:50%;transform:translateY(-54%);background:rgba(248,243,232,.95);border:5px solid #181c22;border-radius:22px;padding:34px 40px;box-shadow:12px 14px 0 rgba(0,0,0,.65)">${inner}</div>`;
  }
  function buildStyleAss(style, scenes, J, assPath) {
    const cfg = style === 'siseon'
      ? { def: `Style: Sub,${FONT_NAME},38,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,0,0,2,80,80,30,1`, maxC: 34 }
      : style === 'youmat'
      ? { def: `Style: Sub,${FONT_NAME},40,&H00FFFFFF&,&H000000FF&,&H40000000&,&H55000000&,-1,0,0,0,100,100,0,0,3,11,0,2,40,40,36,1`, maxC: 30 }
      : style === 'maestro'
      ? { def: `Style: Sub,${FONT_NAME},46,&H00FFFFFF&,&H000000FF&,&H00000000&,&H80000000&,-1,0,0,0,100,100,0,0,1,3,2,2,50,50,48,1`, maxC: 28 }
      : style === 'baron'
      ? { def: `Style: Sub,${FONT_NAME},46,&H00FFFFFF&,&H000000FF&,&H00000000&,&H90000000&,-1,0,0,0,100,100,0,0,1,4,2,2,60,60,44,1`, maxC: 23 }
      : { def: `Style: Sub,${FONT_NAME},50,&H00FFFFFF&,&H000000FF&,&H70000000&,&H70000000&,-1,0,0,0,100,100,0,0,3,16,0,2,0,0,58,1`, maxC: 26 };
    const kws = new Set();
    if (style === 'maestro') {
      for (const s of J.s.scenes) {
        for (const w of [s.card?.value, s.card?.left?.name, s.card?.right?.name]) if (clean(w).length >= 2) kws.add(clean(w));
      }
    }
    const kwList = [...kws].sort((a, b) => b.length - a.length);
    const ev = [];
    for (const x of scenes) {
      if (J.s.src && x.s.show === 'card' && x.s.card.kind === 'chapter') continue;   // 장 제목이 이미 화면 가운데에
      const ps = pieces(x.s.say, cfg.maxC), tot = ps.reduce((a, q) => a + q.length, 0) || 1;
      let t = x.a;
      for (const q of ps) {
        const d = (x.d - 0.14) * q.length / tot;
        let line = assEsc(q);
        if (style === 'maestro') {
          let hit = false;
          for (const kw of kwList) { if (line.includes(kw)) { line = line.replace(kw, `{\\c&H0033E0FF&}${kw}{\\c&H00FFFFFF&}`); hit = true; break; } }
          if (!hit) line = line.replace(/(\d+(?:\.\d+)?(?:년|월|일|개|배|%|kg|승|연패|연승|회))/, '{\\c&H0033E0FF&}$1{\\c&H00FFFFFF&}');
        }
        ev.push(`Dialogue: 0,${ts(t)},${ts(t + d)},Sub,,0,0,0,,${x.s.orig ? '{\\b0}' : ''}${line}`);
        t += d;
      }
    }
    // 출처는 늘 맨 아래 (재가공)
    const cr = J.s.src && scenes.length ? assEsc(clean(J.s.src.channel || J.s.src.title)) : '';
    if (cr) ev.push(`Dialogue: 1,${ts(0)},${ts(scenes[scenes.length - 1].b)},Sub,,0,0,0,,{\\an2\\pos(960,1076)\\fs20\\b0\\bord1\\shad0\\c&HB4B4B4&}영상: ${cr}`);
    fs.writeFileSync(assPath, `[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${cfg.def}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${ev.join('\n')}\n`);
  }
  function findNearestClip(scenes, idx, J) {
    const cur = scenes[idx]?.s;
    if (cur?.clipFile && exists(p(J, cur.clipFile))) return cur.clipFile;
    if (cur?.bgFile && exists(p(J, cur.bgFile))) return cur.bgFile;
    for (let d = 1; d < scenes.length; d++) {
      for (const k of [idx - d, idx + d]) {
        const sc = scenes[k]?.s;
        if (!sc) continue;
        if (sc.clipFile && exists(p(J, sc.clipFile))) return sc.clipFile;
        if (sc.bgFile && exists(p(J, sc.bgFile))) return sc.bgFile;
      }
    }
    return '';
  }

  // ---- 4 만들기 ----
  async function renderOneStyle(J, ctx, style, opts = {}, pctBase = 0, pctSpan = 100) {
    const A = art(J), tl = timeline(J), upto = opts.preview ? 40 : Infinity;
    const scenes = J.s.scenes.map((s, i) => ({ s, ...tl[i] })).filter(x => x.a < upto);
    let ci = 0; const chap = J.s.scenes.map(s => (s.show === 'card' && s.card.kind === 'chapter' ? ++ci : ci));
    const mascotFs = noBrand(J) ? '' : brand('matstory_mascot.png');
    const badgeLabel = !noBrand(J) ? '만두귀' : (J.s.ctx?.chName || '다큐').slice(0, 4);
    const youmatBadge = style === 'youmat' ? await shotTransparent(`<div style="position:absolute;top:28px;right:34px;width:54px;height:54px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ff4d57,#b8141e);border:2.5px solid rgba(255,255,255,.88);box-shadow:0 4px 16px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:15px;color:#fff">${hesc(badgeLabel)}</div>`, p(J, `카드/st_youmat_badge_${sha(badgeLabel)}.png`), ctx) : '';
    const maestroGrad = style === 'maestro' ? await shotTransparent(`<div style="position:absolute;left:0;right:0;bottom:0;height:230px;background:linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,.58) 50%,rgba(0,0,0,.88) 100%)"></div>`, p(J, '카드/st_maestro_grad.png'), ctx) : '';
    ctx.log(`[${STYLE_META[style]?.name || style}] 장면 ${scenes.length}개 렌더링 중${opts.preview ? ' (40초 미리보기)' : ''}…`);

    const quiet = typeof opts.noVoice === 'boolean' ? opts.noVoice : (J.s.noVoice !== false), RX = !!J.s.src;   // 재가공: 원본 소리를 살려요
    const parts = [];
    for (const [i, x] of scenes.entries()) {
      if (ctx.aborted()) throw new StopError('멈췄어요');
      const s = x.s;
      const black = RX && s.show === 'card' && s.card.kind === 'chapter';
      const clipRel = black ? '' : style === 'classic'
        ? (s.show === 'clip' && s.clipFile && exists(p(J, s.clipFile)) ? s.clipFile : '')
        : findNearestClip(scenes, i, J);
      const ovHtml = black ? '' : style === 'siseon' ? siseonLabelHtml(s, J) : (style !== 'classic' && s.show === 'card' ? overlayHtmlFor(style, s, J) : '');
      const ovPng = ovHtml
        ? await shotTransparent(ovHtml, p(J, `카드/st_${style}_${s.id}_${sha(ovHtml + badgeLabel)}.png`), ctx)
        : '';
      const seg = `조각/${style}_${s.id}_${sha(['v4', style, clipRel, ovPng ? path.basename(ovPng) : '', s.show === 'card' ? JSON.stringify(s.card) : s.say, s.vf, x.d.toFixed(2), A.mascot, A.avatar, ...(RX ? ['rx2', quiet, !!s.orig] : [])].join('|'))}.${RX ? 'mov' : 'mp4'}`;
      if (!exists(p(J, seg))) {
        let aF = `[1:a]aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=${x.d.toFixed(3)}[a]`;
        const voiceIn = s.orig || (RX && quiet) ? ['-f', 'lavfi', '-t', x.d.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo'] : ['-i', p(J, s.vf)];
        if (RX) {   // 원본 목소리 장면은 100%, 해설 장면은 작게 (내 목소리가 없으면 조금 더 크게), 이음새는 짧게 흐리게
          const say = `[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${quiet ? 0 : 1},apad=whole_dur=${x.d.toFixed(3)},atrim=0:${x.d.toFixed(3)}[vo1]`;
          const has = clipRel && (await probe(p(J, clipRel), ctx)).hasAudio, vol = s.orig ? 1 : quiet ? 0.3 : 0.12;
          aF = has ? `${say};[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=${vol},atrim=0:${x.d.toFixed(3)},afade=t=in:d=0.06,afade=t=out:st=${Math.max(0, x.d - 0.08).toFixed(3)}:d=0.08[or1];[vo1][or1]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]` : say.replace('[vo1]', '[a]');
        }
        if (clipRel) {
          const srcPath = p(J, clipRel), pr = (RX || style === 'maestro' || style === 'siseon') ? await probe(srcPath, ctx).catch(() => ({})) : {};
          const isNarrow = pr.width && pr.height && (pr.width / pr.height) < 1.48;
          const ins = ['-stream_loop', '-1', '-i', srcPath, ...voiceIn];
          let idxNext = 2;
          let fc = style === 'siseon'
            ? (isNarrow
              ? `[0:v]scale=1920:896:force_original_aspect_ratio=decrease,pad=1920:896:(ow-iw)/2:(oh-ih)/2:color=black,pad=1920:1080:0:82:color=black,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${x.d.toFixed(3)},trim=duration=${x.d.toFixed(3)},setpts=PTS-STARTPTS[v0]`
              : `[0:v]scale=1920:896:force_original_aspect_ratio=increase,crop=1920:896,pad=1920:1080:0:82:color=black,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${x.d.toFixed(3)},trim=duration=${x.d.toFixed(3)},setpts=PTS-STARTPTS[v0]`)
            : (style === 'maestro' && isNarrow)
            ? `[0:v]fps=30,trim=duration=${x.d.toFixed(3)},setpts=PTS-STARTPTS,split=2[bg0][fg0];[bg0]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,gblur=sigma=28,eq=brightness=-0.22:saturation=0.8[bg];[fg0]scale=1380:840:force_original_aspect_ratio=decrease,pad=iw+6:ih+6:3:3:color=0xc8cfd8[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2-24[v0]`
            : (() => {
              const grade = style === 'youmat' ? ',eq=contrast=1.06:saturation=1.08:brightness=-0.02,vignette=PI/7' : (style === 'baron' && ovPng ? ',eq=brightness=-0.12' : '');
              return `[0:v]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=${x.d.toFixed(3)},trim=duration=${x.d.toFixed(3)},setpts=PTS-STARTPTS${grade}[v0]`;
            })();
          let curV = 'v0';
          if (maestroGrad) { ins.push('-i', maestroGrad); fc += `;[${curV}][${idxNext}:v]overlay=0:0[vg]`; curV = 'vg'; idxNext++; }
          if (youmatBadge) { ins.push('-i', youmatBadge); fc += `;[${curV}][${idxNext}:v]overlay=0:0[vb]`; curV = 'vb'; idxNext++; }
          if (ovPng) { ins.push('-i', ovPng); fc += `;[${curV}][${idxNext}:v]overlay=0:0[vo]`; curV = 'vo'; idxNext++; }
          if (style === 'baron' && mascotFs) { ins.push('-i', mascotFs); fc += `;[${idxNext}:v]scale=-1:320:flags=neighbor[ms];[${curV}][ms]overlay=34:H-h-28-8*abs(sin(t*3.2))[vm]`; curV = 'vm'; idxNext++; }
          fc += `;[${curV}]format=yuv420p[v];${aF}`;
          await ff(['-y', ...ins, '-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-t', x.d.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...(RX ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '160k']), p(J, seg)], ctx);
        } else {
          const card = s.show === 'card' ? s.card : { kind: 'title', title: clean(s.say), sub: '' };
          const png = black ? await chapterPng(J, s, ctx) : p(J, `카드/${sha('v2' + JSON.stringify(card) + A.mascot + A.avatar + chap[J.s.scenes.indexOf(s)])}.png`);
          if (!exists(png)) await shot(cardHtml(card, { ...A, logo: '', accent: ACCENTS[(chap[J.s.scenes.indexOf(s)] || 0) % ACCENTS.length] }), png, 1920, 1080, ctx);
          await ff(['-y', '-loop', '1', '-framerate', '30', '-t', x.d.toFixed(3), '-i', png, ...voiceIn,
            '-filter_complex', `[0:v]scale=2016:1134,zoompan=z='min(1+0.0006*on,1.04)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=30,setsar=1,format=yuv420p[v];${aF}`,
            '-map', '[v]', '-map', '[a]', '-t', x.d.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...(RX ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', '160k']), p(J, seg)], ctx);
        }
      }
      parts.push(seg);
      ctx.pct(Math.round(pctBase + ((i + 1) / scenes.length) * (pctSpan * 0.85)));
    }
    const list = p(J, `조각/목록_${style}.txt`); fs.writeFileSync(list, parts.map(f => `file '${p(J, f).replace(/'/g, "'\\''")}'`).join('\n'));
    const body = p(J, `조각/본편_${style}.${J.s.src ? 'mov' : 'mp4'}`); await ff(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', body], ctx);
    const assF = p(J, `조각/자막_${style}.ass`); buildStyleAss(style, scenes, J, assF);
    const bgmDir = path.join(homeRoot, '소리/BGM'), bgm = exists(bgmDir) ? fs.readdirSync(bgmDir).filter(f => /\.(mp3|m4a|wav|aac)$/i.test(f)).sort()[0] : null;
    const mark = (style === 'classic' && !noBrand(J)) ? brand('matstory_mark.png') : '';
    const q = s => s.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    const total = scenes.length ? scenes[scenes.length - 1].b : 0;
    const meta = STYLE_META[style] || STYLE_META.classic;
    const outRel = opts.preview ? '결과/미리보기.mp4' : meta.file;
    const out = p(J, outRel);
    const noVoice = typeof opts.noVoice === 'boolean' ? opts.noVoice : (J.s.noVoice !== false);
    const ins = ['-i', body, ...(mark ? ['-i', mark] : []), ...(!noVoice && bgm ? ['-stream_loop', '-1', '-i', path.join(bgmDir, bgm)] : [])], bi = mark ? 2 : 1;
    const vf = `${mark ? '[1:v]scale=-1:60,format=rgba,colorchannelmixer=aa=0.85[lg];[0:v][lg]overlay=40:32[vl];[vl]' : '[0:v]'}subtitles=filename='${q(assF)}':fontsdir='${q(FONT_DIR)}'[v]`;
    if (noVoice && J.s.src) {   // 재가공은 내 목소리만 빼고 원본 소리는 남겨요
      await ff(['-y', ...ins, '-filter_complex', vf, '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', total.toFixed(3), out], ctx);
    } else if (noVoice) {
      await ff(['-y', ...ins, '-filter_complex', vf, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart', '-t', total.toFixed(2), out], ctx);
    } else {
      const af = bgm ? `;[${bi}:a]volume=0.07,atrim=0:${total.toFixed(2)},afade=t=out:st=${Math.max(0, total - 3).toFixed(2)}:d=3[bg];[0:a][bg]amix=inputs=2:duration=first:normalize=0[a]` : ';[0:a]anull[a]';
      await ff(['-y', ...ins, '-filter_complex', vf + af, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', total.toFixed(2), out], ctx);
    }
    const added = (!opts.preview && !opts.noWrap) ? await wrapChannel(J, out, ctx) : { intro: 0, outro: 0 };
    exportToDownloads(J, outRel, opts.preview ? '' : meta.dl);
    if (!opts.preview && outRel !== '결과/롱폼.mp4' && !opts.keepMain) {
      fs.copyFileSync(out, p(J, '결과/롱폼.mp4'));
      exportToDownloads(J, '결과/롱폼.mp4');
    }
    ctx.pct(Math.round(pctBase + pctSpan));
    return { total: added.intro + total + added.outro, intro: added.intro, outRel };
  }

  async function stepRender(J, ctx, opts = {}) {
    if (!CHROME) throw new StepError('크롬이 없어서 설명 카드를 못 그려요. Google Chrome 을 설치해 주세요.');
    const mute = typeof opts.noVoice === 'boolean' ? opts.noVoice : (J.s.noVoice !== false);
    // 재가공을 목소리 없이 만들 때는 음성을 만들지 않고 글자 수로 길이를 잡아요 (빠르고, 녹음 원고의 시각도 그대로)
    if (J.s.src && mute) { for (const s of J.s.scenes) if (s.vt !== clean(s.say)) { s.dur = 0; s.vf = ''; s.vt = ''; } } else
    await stepVoice(J, { ...ctx, pct: () => {} });
    if (J.s.src) { if (J.s.scenes.some(s => s.show === 'clip' && s.clip.url)) await stepClips(J, { ...ctx, pct: () => {} }); ctx.log('원본에서 장면을 잘라요…'); await cutSource(J, ctx); }
    const req = (opts.style === 'all' || LF_STYLES.includes(opts.style)) ? opts.style : (LF_STYLES.includes(J.s.style) ? J.s.style : 'classic');
    if (req === 'all' && !opts.preview) {
      const list = ['siseon', 'youmat', 'maestro', 'baron'];
      let total = 0, intro = 0;
      for (const [k, st] of list.entries()) {
        const r = await renderOneStyle(J, ctx, st, { ...opts, keepMain: st !== 'siseon' }, k * 25, 25);
        total = r.total;
        if (st === 'siseon') intro = r.intro;
      }
      writeUpload(J, timeline(J), intro);
      ctx.log(`4종 스타일 완성 (${mmss(total)}) · ~/Downloads/${dlRel(J)}/ 에 모두 저장했어요`);
      return;
    }
    const st = LF_STYLES.includes(req) ? req : 'siseon';
    const r = await renderOneStyle(J, ctx, st, opts, 0, 100);
    if (!opts.preview) { J.s.style = st; writeUpload(J, timeline(J), r.intro); }
    ctx.log(`완성 (${mmss(r.total)}) · ~/Downloads/${dlRel(J)}/ 에 저장했어요`);
  }
  // 업로드 글: 제목 · 설명 두 줄 · 챕터(번호 카드 시각) · 출처
  function writeUpload(J, tl, off = 0) {
    const ch = chapterList(J.s.scenes, tl, off);
    const clips = [...new Set(J.s.scenes.filter(s => s.show === 'clip' && s.clipFile && /^https?:/.test(s.clip.url)).map(s => s.clip.url))];
    if (J.s.src) { fs.writeFileSync(p(J, '결과/녹음원고.txt'), recordScript(J.s.title, J.s.scenes, tl, off)); exportToDownloads(J, '결과/녹음원고.txt'); if (J.s.src.channel || J.s.src.link) clips.unshift(`${J.s.src.title}${J.s.src.channel ? ' · ' + J.s.src.channel : ''}${J.s.src.link ? ' ' + J.s.src.link : ''}`); }
    const txt = [`제목: ${J.s.title}`, '', J.s.desc, '', ...(ch.length >= 3 ? ch.map(([t, n]) => `${t} ${n}`) : []), '',
      ...(J.s.sources.length ? ['참고 자료', ...J.s.sources.map(s => `- ${s.fact}${s.url ? ' ' + s.url : ''}`)] : []), '',
      ...(clips.length ? ['영상 출처', ...clips.map(u => '- ' + u)] : []), '', (J.s.tags || []).map(t => '#' + String(t).replace(/\s+/g, '')).join(' ')].join('\n').replace(/\n{3,}/g, '\n\n');
    fs.writeFileSync(p(J, '결과/업로드.txt'), txt.trim() + '\n');
    exportToDownloads(J, '결과/업로드.txt');
  }

  // ---- 5 썸네일 ----
  async function stepThumb(J, ctx) {
    if (!CHROME) throw new StepError('크롬이 없어서 썸네일을 못 그려요.');
    const t = { l1: clean(J.s.thumb.l1), l2: clean(J.s.thumb.l2) }; if (!t.l1 || !t.l2) throw new StepError('썸네일 두 줄을 적어 주세요.');
    const n = s => [...s].reduce((a, c) => a + (c === ' ' ? 0.3 : /[ -~]/.test(c) ? 0.55 : 1), 0), fit = (s, base) => Math.min(base, Math.floor(650 / Math.max(1, n(s))));
    const png = p(J, '결과/썸네일.png');
    await shot(thumbHtml(t, { ...art(J), s1: fit(t.l1, 150), s2: fit(t.l2, 170) }), png, 1280, 720, ctx);
    await ff(['-y', '-i', png, '-q:v', '2', p(J, '결과/썸네일.jpg')], ctx); fs.rmSync(png, { force: true });
    exportToDownloads(J, '결과/썸네일.jpg');
    ctx.log(`썸네일 완성 · ~/Downloads/${dlRel(J)}/썸네일.jpg`);
  }

  const STEPS = { script: stepScript, remix: stepRemix, voice: stepVoice, clips: stepClips, autoclips: stepAutoClips, render: stepRender, thumb: stepThumb };
  function runStep(J, step, opts = {}) {
    const fn = STEPS[step]; if (!fn) throw new StepError('없는 단계예요: ' + step);
    if (J.s.run && J.s.run.status === 'running') throw new StepError('다른 단계가 도는 중이에요.');
    if (!['script', 'remix'].includes(step) && !J.s.scenes.length) throw new StepError('대본을 먼저 만들어 주세요.');
    const R = J.s.run = { step, status: 'running', pct: 0, msg: '', log: [], started: Date.now(), preview: !!opts.preview };
    const ctrl = J.ctrl = { aborted: false, child: null };
    const ctx = { log: m => { R.log.push(String(m)); if (R.log.length > 80) R.log.splice(0, R.log.length - 80); R.msg = String(m); }, pct: n => { R.pct = n; }, aborted: () => ctrl.aborted, setChild: c => { ctrl.child = c; }, aiEngine: engineOf() };   // 시작할 때 엔진으로 끝까지
    save(J);
    (async () => {
      try { await fn(J, ctx, opts); R.status = 'done'; R.pct = 100; J.s.done[step + (opts.preview ? '_preview' : '')] = Date.now(); }
      catch (e) { R.status = ctrl.aborted || e instanceof StopError ? 'stopped' : 'error'; R.msg = e instanceof StepError || e instanceof StopError ? e.message : `${e.message} ${lastLines(e.err, 2)}`; ctx.log(R.msg); }
      R.ended = Date.now(); save(J);
    })();
    return detail(J);
  }
  function stop(J) { if (J.ctrl) { J.ctrl.aborted = true; try { J.ctrl.child?.kill('SIGTERM'); } catch {} } }

  // /lf/list · /lf/start · /lf/<id> · /lf/<id>/save|run|stop|delete
  async function route(method, pathname, body) {
    try {
      if (pathname === '/lf/list' && method === 'GET') return { json: { ok: true, items: [...jobs.values()].sort((a, b) => b.s.created - a.s.created).map(J => ({ id: J.id, topic: J.s.topic, title: J.s.title, created: J.s.created, ch: J.s.ctx?.ch || '', series: J.s.ctx?.series || '', n: J.s.ctx?.n || 0, running: J.s.run?.status === 'running', scenes: J.s.scenes.length, out: exists(p(J, '결과/롱폼.mp4')), remix: !!J.s.src })) } };
      if (pathname === '/lf/start' && method === 'POST') return { json: start(body || {}) };
      const m = /^\/lf\/([^/]+)(?:\/(save|run|stop))?$/.exec(pathname); if (!m) return null;
      const J = get(decodeURIComponent(m[1])), act = m[2] || '';
      if (!act && method === 'GET') return { json: detail(J) };
      if (act === 'save' && method === 'POST') return { json: update(J, body || {}) };
      if (act === 'run' && method === 'POST') { const b = body || {}; if (Object.keys(b).some(k => !['step', 'preview', 'style', 'all', 'noVoice', 'rewrite'].includes(k))) update(J, b); else { if (LF_STYLES.includes(b.style)) update(J, { style: b.style }); if (typeof b.noVoice === 'boolean') update(J, { noVoice: b.noVoice }); } return { json: runStep(J, b.step, { preview: !!b.preview, style: b.style, all: b.all, noVoice: b.noVoice, rewrite: !!b.rewrite }) }; }
      if (act === 'stop' && method === 'POST') { stop(J); return { json: { ok: true } }; }
      return null;
    } catch (e) { if (e instanceof StepError) { const x = new Error(e.message); x.code = 400; throw x; } throw e; }
  }
  // 시리즈 사이트용: 회차 → 롱폼 작업 진행 상태 / 만들고 바로 대본 돌리기
  const info = id => { const J = jobs.get(String(id || '')); if (!J) return null; const r = J.s.run; return { id: J.id, title: J.s.title, scenes: J.s.scenes.length, done: J.s.done, out: exists(p(J, '결과/롱폼.mp4')), thumb: exists(p(J, '결과/썸네일.jpg')), run: r ? { step: r.step, status: r.status, pct: r.pct || 0 } : null }; };
  return { route, info, start: b => start(b || {}), run: (id, step) => runStep(get(id), step), dirOf: id => get(id).dir, shutdown: () => { for (const J of jobs.values()) stop(J); }, anyRunning: () => [...jobs.values()].some(J => J.s.run && J.s.run.status === 'running') };
}

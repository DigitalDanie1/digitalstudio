// 플레이리스트 영상 (2026-12-01): 음악 여러 곡 + 경기·훈련 영상을 다르게 재편집해서 합친 긴 영상 + 롱폼 썸네일.
//  1) 플레이리스트 링크 → 곡 목록(챕터·설명란 타임라인) + 음악 준비(참고 영상 소리 or 내 곡 파일)
//  2) 경기 영상 링크 → 구간만 받기 (유료 중계·프로 단체·재업로드는 받지 않아요)
//  3) 재편집: 3~6초 조각으로 자르고 조각마다 확대·속도·색·좌우를 다르게 + 섞기 (같은 영상이 연달아 안 나오게)
//  4) 합치기: 음악 길이만큼 영상을 돌리고 곡이 바뀔 때 "♪ 아티스트 - 곡명" 자막
//  5) 썸네일 1280x720: 3단 원색 (노랑 후킹 / 액션|리액션 / 빨강·파랑 반전) · 크롬으로 그림, 없으면 ffmpeg
// 폴더: ~/Desktop/유투브/플레이리스트/<id>/  (job.json, 음악/, 원본/, 재편집/, 결과/)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FFMPEG, YTDLP, HOME, StopError, StepError, run, ff, probe, lastLines, exists, fmtTime, sanitize, isLocalSource, localPath, parseTime } from './util.mjs';
import { SRC_FORMAT } from './steps.mjs';
import { THUMB_FONTS, THUMB_FONT_DEFAULT } from './ai.mjs';

export const PL_BAD_KINDS = new Set(['flo', 'pro', 'reupload']);
export const PL_STYLES = {
  mix: '조각마다 아래 셋을 섞어요',
  cinema: '시네마: 위아래 검은 띠 · 살짝 느리게 · 차분한 색',
  bw: '흑백 필름: 흑백 · 강한 대비 · 필름 노이즈',
  hype: '하이프: 빠르게 · 진한 색 · 선명하게',
};
const W = 1920, H = 1080, FPS = 30;
const KFONT = ['/System/Library/Fonts/AppleSDGothicNeo.ttc', '/System/Library/Fonts/Supplemental/AppleGothic.ttf'].find(exists) || '';
const CHROME = process.env.FIELDNOTE_CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(HOME, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')].find(exists) || '';
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|opus|webm)$/i;

// ---------- 순수 계산 (검사용으로 export) ----------
// 설명란·챕터에서 곡 목록: "0:00 Never Give Up", "12:34 - Artist - Title", "1:02:03 Title"
export function parseTracklist(desc, chapters, total) {
  let rows = [];
  if (Array.isArray(chapters) && chapters.length > 1) rows = chapters.map(c => ({ at: +c.start_time || 0, name: String(c.title || '').trim() }));
  else for (const line of String(desc || '').split(/\r?\n/)) {
    const m = /^\s*[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–—|.:]?\s*(.+?)\s*$/.exec(line);
    if (m) rows.push({ at: parseTime(m[1]), name: m[2] });
  }
  rows = rows.filter((r, i) => r.name && Number.isFinite(r.at) && (i === 0 || r.at > rows[i - 1].at));
  if (rows.length < 2) return [];
  return rows.map((r, i) => {
    const end = i + 1 < rows.length ? rows[i + 1].at : (total || r.at);
    const parts = r.name.split(/\s+[-–—]\s+/);
    const [artist, title] = parts.length >= 2 ? [parts[0], parts.slice(1).join(' - ')] : ['', r.name];
    return { title: title.replace(/^[-–—\s]+/, ''), artist, at: r.at, dur: fmtTime(Math.max(0, end - r.at)) };
  });
}
// 시드가 같으면 같은 결과 (다시 돌리면 시드를 바꿔서 매번 다르게)
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
// 클립 길이들 → 조각 [{clip, a, len, look, z, sp, flip}]
export function planSegments(durs, style, seed, opts = {}) {
  const R = rng(seed), out = [], looks = ['cinema', 'bw', 'hype'];
  durs.forEach((d, ci) => {
    if (!(d > 2)) return;
    let t = Math.min(0.4, d * 0.05);
    while (t + 2 <= d) {
      const len = Math.min(d - t, 2.5 + R() * 3.5);
      if (len < 2) break;
      const look = style === 'mix' ? looks[Math.floor(R() * looks.length)] : style;
      out.push({ clip: ci, a: +t.toFixed(2), len: +len.toFixed(2), look, z: +(1.04 + R() * 0.2).toFixed(3), x: +R().toFixed(3),
        sp: look === 'hype' ? +(1.05 + R() * 0.15).toFixed(2) : look === 'cinema' ? +(0.7 + R() * 0.15).toFixed(2) : +(0.85 + R() * 0.25).toFixed(2),
        flip: !!opts.flip && R() < 0.35 });
      t += len + R() * 1.2;
    }
  });
  // 섞기: 같은 클립이 바로 이어지지 않게
  const pool = out.slice(), order = [];
  while (pool.length) {
    const prev = order.length ? order[order.length - 1].clip : -1;
    const cand = pool.map((s, i) => i).filter(i => pool[i].clip !== prev);
    const pick = (cand.length ? cand : pool.map((s, i) => i))[Math.floor(R() * (cand.length || pool.length))];
    order.push(pool.splice(pick, 1)[0]);
  }
  return order;
}
export function segFilter(s, vertical) {
  const zW = Math.round(W * s.z / 2) * 2, zH = Math.round(H * s.z / 2) * 2;
  const crop = `crop=${W}:${H}:${Math.round((zW - W) * s.x)}:${Math.round((zH - H) * 0.5)}`;
  const base = vertical
    ? `split=2[bg][fg];[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:2,eq=brightness=-0.12[bgb];[fg]scale=-2:${H}[fgs];[bgb][fgs]overlay=(W-w)/2:0`
    : `scale=${zW}:${zH}:force_original_aspect_ratio=increase,${crop}`;
  const look = {
    cinema: `eq=contrast=1.1:saturation=0.8:gamma=0.97,colorbalance=rs=0.04:bs=-0.04:rh=0.03:bh=-0.05,drawbox=x=0:y=0:w=iw:h=120:color=black:t=fill,drawbox=x=0:y=ih-120:w=iw:h=120:color=black:t=fill`,
    bw: `hue=s=0,eq=contrast=1.35:brightness=0.02,noise=alls=14:allf=t+u`,
    hype: `eq=contrast=1.12:saturation=1.35,unsharp=5:5:0.8`,
  }[s.look] || 'null';
  return `${base},${s.flip ? 'hflip,' : ''}setpts=PTS/${s.sp},${look},fps=${FPS},format=yuv420p,setsar=1`;
}
// 썸네일 카피 검사 (3단 규칙): 상단 12자, 하단 16자, 접속어 금지
// 썸네일 구도 (레퍼런스: x.com/MarioJoos 15가지 구도 · x.com/designbykashyap 20가지 제목+썸네일 공식). two = 장면 2개, top/bottom = 글자 칸 최대 길이
export const THUMB_FORMATS = {
  tier3: { name: '3단 원색', two: true, top: 12, bottom: 16 },
  leadtext: { name: '리드 문구 + 강조', two: false, top: 14, bottom: 18 },
  question: { name: '맥락 질문', two: false, top: 12, bottom: 16 },
  circle: { name: '확대 동그라미', two: true, top: 10, bottom: 16 },
  transform: { name: '변신 과정 A → B', two: true, top: 8, bottom: 8 },
  versus: { name: '[숫자][그룹] vs [숫자][그룹]', two: true, top: 10, bottom: 10 },
  poster: { name: '포스터', two: false, top: 12, bottom: 20 },
  name: { name: '이름', two: false, top: 10, bottom: 16 },
  blur: { name: '흐림 (정답 숨기기)', two: false, top: 12, bottom: 10 },
  midref: { name: '장면 + 레퍼런스 라벨', two: false, top: 10, bottom: 14 },
  // 유튜브 'workout wrestling music' 상위 영상 + Money Comics 'LONG' 썸네일에서 온 플레이리스트 구도
  splitword: { name: '큰 단어 쪼개기 (LO | NG)', two: false, top: 10, bottom: 40 },
  sidestack: { name: '옆 세로 문구 (NEVER / GIVE / UP)', two: false, top: 16, bottom: 24 },
  glowtitle: { name: '빛나는 기울임 제목', two: false, top: 14, bottom: 20 },
};
// 썸네일 글꼴. 한글 = kfont, 영문·숫자 = lfont (영문 글꼴이 먼저 적용되고 한글은 한글 글꼴로)
const NOON = 'https://fastly.jsdelivr.net/gh/projectnoonnu/';
export const PL_KFONTS = {
  paperlogy: { name: '페이퍼로지 블랙', fam: 'FN Paperlogy', file: NOON + '2408-3@1.0/Paperlogy-9Black.woff2' },
  jalnan: { name: '여기어때 잘난체', fam: 'FN Jalnan', file: NOON + 'noonfonts_four@1.2/JalnanOTF00.woff' },
  aggro: { name: 'SB 어그로체', fam: 'FN SBAggro', file: NOON + 'noonfonts_2108@1.1/SBAggroB.woff' },
  gmarket: { name: 'G마켓 산스 볼드', fam: 'FN Gmarket', file: NOON + 'noonfonts_2001@1.1/GmarketSansBold.woff' },
  chab: { name: '롯데리아 촵땡겨체', fam: 'FN Chab', file: NOON + 'noonfonts_2302@1.0/LOTTERIACHAB.woff2' },
  ssurround: { name: '카페24 써라운드', fam: 'FN Ssurround', file: NOON + 'noonfonts_2105_2@1.0/Cafe24Ssurround.woff' },
  monsori: { name: '티몬 몬소리', fam: 'FN Monsori', file: NOON + 'noonfonts_two@1.0/TmonMonsori.woff' },
  scoredream: { name: '에스코어 드림 블랙', fam: 'FN SCoreDream', file: NOON + 'noonfonts_six@1.2/S-CoreDream-9Black.woff' },
  blackhan: { name: '검은고딕 (Black Han Sans)', fam: 'Black Han Sans', g: 'Black+Han+Sans' },
  bagel: { name: '베이글 (Bagel Fat One)', fam: 'Bagel Fat One', g: 'Bagel+Fat+One' },
  dohyeon: { name: '배민 도현', fam: 'Do Hyeon', g: 'Do+Hyeon' },
  jua: { name: '배민 주아', fam: 'Jua', g: 'Jua' },
  gugi: { name: '구기', fam: 'Gugi', g: 'Gugi' },
  bwpicture: { name: '흑백사진', fam: 'Black And White Picture', g: 'Black+And+White+Picture' },
  dokdo: { name: '동해 독도 (붓글씨)', fam: 'East Sea Dokdo', g: 'East+Sea+Dokdo' },
  gothica1: { name: '고딕 A1 블랙', fam: 'Gothic A1', g: 'Gothic+A1:wght@900' },
};
export const PL_LFONTS = {
  none: { name: '한글 글꼴 그대로', fam: '' },
  graduate: { name: 'Graduate (대학 스포츠 슬랩)', fam: 'Graduate', g: 'Graduate' },
  bebas: { name: 'Bebas Neue (좁고 높게)', fam: 'Bebas Neue', g: 'Bebas+Neue' },
  anton: { name: 'Anton (두껍고 좁게)', fam: 'Anton', g: 'Anton' },
  oswald: { name: 'Oswald Bold', fam: 'Oswald', g: 'Oswald:wght@700' },
  teko: { name: 'Teko (스포츠 중계)', fam: 'Teko', g: 'Teko:wght@700' },
  archivo: { name: 'Archivo Black (넓고 두껍게)', fam: 'Archivo Black', g: 'Archivo+Black' },
  bungee: { name: 'Bungee (간판)', fam: 'Bungee', g: 'Bungee' },
  russo: { name: 'Russo One (게임·격투)', fam: 'Russo One', g: 'Russo+One' },
  blackops: { name: 'Black Ops One (스텐실)', fam: 'Black Ops One', g: 'Black+Ops+One' },
  alfaslab: { name: 'Alfa Slab (서부·포스터)', fam: 'Alfa Slab One', g: 'Alfa+Slab+One' },
  montserrat: { name: 'Montserrat ExtraBold (깔끔한 포스터)', fam: 'Montserrat', g: 'Montserrat:wght@800' },
  poppins: { name: 'Poppins ExtraBold', fam: 'Poppins', g: 'Poppins:wght@800' },
};
// 채널 색 (MAT STORY = runner/ai.mjs AI_STYLES 의 brand: cream F1EBDD · tape D3242E · 먹색 100E0C). vivid = 원색 그대로
export const PL_SCHEMES = { matstory: 'MAT STORY 채널 색 (크림·빨강 테이프)', vivid: '원색 (노랑·빨강·파랑)' };
const MAT = { cream: '#F1EBDD', tape: '#D3242E', ink: '#100E0C' };
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const ACCENT = { yellow: '#FFD21F', red: '#E10600', blue: '#1E6BFF', white: '#FFFFFF', green: '#00D26A' };
// 썸네일 HTML (완성본과 실시간 미리보기가 같은 코드). L, R = 그림 주소(file:// 또는 http)
export function thumbHtml(t, L, R) {
  const h = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const K = PL_KFONTS[t.font] || PL_KFONTS.paperlogy, Lf = PL_LFONTS[t.fontEn] || (['splitword', 'sidestack', 'glowtitle'].includes(t.format) ? PL_LFONTS[{ splitword: 'graduate', sidestack: 'bebas', glowtitle: 'anton' }[t.format]] : PL_LFONTS.none);
  const scheme = PL_SCHEMES[t.scheme] ? t.scheme : 'matstory', mat = scheme === 'matstory';
  const bot = t.bg === 'blue' ? '#0047FF' : '#E10600', fmt = THUMB_FORMATS[t.format] ? t.format : 'tier3', AC = mat ? ({ yellow: MAT.cream, red: MAT.tape, white: '#FFFFFF' }[t.color || 'yellow'] || ACCENT[t.color]) : (ACCENT[t.color] || ACCENT.yellow);
  const hi = x => h(x).replace(/\[\[(.+?)\]\]/g, '<mark>$1</mark>'), plain = x => h(String(x || '').replace(/\[\[|\]\]/g, ''));
  const img = f => `url('${String(f || '').replace(/'/g, '%27')}')`, arrow = `<svg viewBox="0 0 100 60" width="190" height="114"><path d="M2 22h62V4l34 26-34 26V38H2z" fill="#FFE600" stroke="#000" stroke-width="5" stroke-linejoin="round"/></svg>`;
  const top = String(t.top || '').replace(/\[\[|\]\]/g, ''), cut = top.includes('/') ? top.indexOf('/') : Math.ceil(top.replace(/\s+$/, '').length / 2);
  const [w1, w2] = top.includes('/') ? [top.slice(0, cut).trim(), top.slice(cut + 1).trim()] : [top.slice(0, cut).trim(), top.slice(cut).trim()];
  const stack = (top.includes('/') ? top.split('/') : top.split(/\s+/)).map(x => x.trim()).filter(Boolean).slice(0, 4);
  const sub = x => h(x).replace(/\[\[(.+?)\]\]/g, `<b style="color:${mat ? MAT.tape : AC === '#FFFFFF' ? '#FFD21F' : AC}">$1</b>`);
  const body = {
    tier3: `<div class="band" style="top:0;background:#FFE600"><div id="t" class="k" style="font-size:118px;color:#000">${plain(t.top)}</div></div><div style="position:absolute;left:0;top:158px;width:1280px;height:404px;display:flex;gap:8px;background:#fff"><div class="ph" style="background-image:${img(L)}"></div><div class="ph" style="background-image:${img(R)}"></div></div><div class="band" style="top:562px;background:${bot}"><div id="b" class="k ol" style="font-size:92px">${plain(t.bottom)}</div></div>`,
    leadtext: `<div class="full" style="background-image:${img(L)}"></div><div class="shade" style="background:linear-gradient(0deg,rgba(0,0,0,.9),rgba(0,0,0,0) 62%)"></div><div style="position:absolute;left:60px;right:60px;bottom:56px"><div id="t" class="k" style="font-size:120px;color:#fff">${hi(t.top)}</div><div id="b" class="k" style="font-size:52px;color:#FFE600;margin-top:16px">${plain(t.bottom)}</div></div>`,
    question: `<div class="full" style="background-image:${img(L)}"></div><div style="position:absolute;right:50px;top:60px;transform:rotate(-3deg);background:#FFE600;border:8px solid #000;border-radius:22px;padding:18px 34px;box-shadow:12px 12px 0 #000"><div id="t" class="k" style="font-size:96px;color:#000">${plain(t.top)}</div></div><div style="position:absolute;left:60px;bottom:50px"><div id="b" class="k ol" style="font-size:74px">${plain(t.bottom)}</div></div>`,
    circle: `<div class="full" style="background-image:${img(L)}"></div><div class="shade" style="background:rgba(0,0,0,.12)"></div><div style="position:absolute;right:70px;top:140px;width:420px;height:420px;border-radius:50%;border:14px solid #E10600;background:${img(R)} center/170% no-repeat;box-shadow:0 0 0 8px #fff,0 18px 50px rgba(0,0,0,.6)"></div><div style="position:absolute;right:500px;top:330px;transform:rotate(180deg)">${arrow}</div><div style="position:absolute;right:120px;top:50px;background:#FFE600;padding:10px 26px;border:6px solid #000"><div id="t" class="k" style="font-size:70px;color:#000">${plain(t.top)}</div></div><div style="position:absolute;left:60px;bottom:50px"><div id="b" class="k ol" style="font-size:78px">${plain(t.bottom)}</div></div>`,
    transform: `<div style="position:absolute;inset:0;display:flex;gap:10px;background:#000"><div class="ph" style="background-image:${img(L)};filter:grayscale(.6) brightness(.85)"></div><div class="ph" style="background-image:${img(R)};filter:saturate(1.25)"></div></div><div class="lab" style="left:60px;background:#fff;color:#000"><div id="t" class="k" style="font-size:88px">${plain(t.top)}</div></div><div class="lab" style="right:60px;background:#00C853;color:#000"><div id="b" class="k" style="font-size:88px">${plain(t.bottom)}</div></div><div style="position:absolute;left:545px;top:300px">${arrow}</div>`,
    versus: `<div style="position:absolute;inset:0;display:flex;gap:10px;background:#000"><div class="ph" style="background-image:${img(L)}"></div><div class="ph" style="background-image:${img(R)}"></div></div><div class="lab" style="left:40px;background:#000;color:#fff;border:5px solid #fff"><div id="t" class="k" style="font-size:72px">${plain(t.top)}</div></div><div class="lab" style="right:40px;background:#000;color:#fff;border:5px solid #fff"><div id="b" class="k" style="font-size:72px">${plain(t.bottom)}</div></div><div style="position:absolute;left:540px;top:260px;width:200px;height:200px;border-radius:50%;background:#E10600;border:10px solid #fff;display:grid;place-items:center"><div class="k" style="font-size:96px;color:#fff;font-style:italic">VS</div></div>`,
    poster: `<div class="full" style="background-image:${img(L)};filter:contrast(1.1) saturate(.75)"></div><div class="shade" style="background:radial-gradient(ellipse at center,rgba(0,0,0,0) 35%,rgba(0,0,0,.85) 100%),linear-gradient(0deg,rgba(0,0,0,.85),rgba(0,0,0,0) 55%)"></div><div style="position:absolute;left:0;right:0;bottom:70px;text-align:center"><div id="t" class="k" style="font-size:128px;color:#F1EBDD;letter-spacing:4px;display:inline-block">${plain(t.top)}</div><div style="width:240px;height:12px;background:#D3242E;margin:22px auto 18px"></div><div id="b" class="k" style="font-size:42px;color:#F1EBDD;letter-spacing:6px;display:inline-block">${plain(t.bottom)}</div></div>`,
    name: `<div class="full" style="background-image:${img(L)}"></div><div class="shade" style="background:linear-gradient(90deg,rgba(0,0,0,.85),rgba(0,0,0,0) 60%)"></div><div style="position:absolute;left:60px;top:90px;max-width:760px"><div id="t" class="k ol" style="font-size:150px;white-space:normal;line-height:.95">${plain(t.top)}</div><div id="b" class="k" style="font-size:52px;color:#FFE600;margin-top:22px">${plain(t.bottom)}</div></div>`,
    blur: `<div class="full" style="background-image:${img(L)}"></div><div style="position:absolute;left:640px;top:0;right:0;bottom:0;backdrop-filter:blur(26px);-webkit-backdrop-filter:blur(26px);background:rgba(0,0,0,.15)"></div><div style="position:absolute;left:640px;right:0;top:230px;text-align:center"><div id="b" class="k ol" style="font-size:200px">${plain(t.bottom)}</div></div><div style="position:absolute;left:50px;top:50px;background:#FFE600;padding:10px 26px;border:6px solid #000"><div id="t" class="k" style="font-size:76px;color:#000">${plain(t.top)}</div></div>`,
    midref: `<div class="full" style="background-image:${img(L)}"></div><div class="shade" style="background:linear-gradient(0deg,rgba(0,0,0,.75),rgba(0,0,0,0) 45%)"></div><div style="position:absolute;left:50px;top:46px;background:#E10600;padding:10px 26px;border-radius:12px"><div id="t" class="k" style="font-size:66px;color:#fff">${plain(t.top)}</div></div><div style="position:absolute;left:60px;bottom:50px"><div id="b" class="k ol" style="font-size:92px">${plain(t.bottom)}</div></div>`,
    splitword: `<div class="full" style="background-image:${img(L)}"></div><div class="shade" style="background:linear-gradient(0deg,rgba(0,0,0,.75),rgba(0,0,0,0) 34%)"></div>
      <div id="t1" class="k big" style="position:absolute;left:4px;top:6px;font-size:520px;color:${AC};text-align:left">${h(w1)}</div><div id="t2" class="k big" style="position:absolute;right:4px;top:6px;font-size:520px;color:${AC};text-align:right">${h(w2)}</div>
      <div style="position:absolute;left:0;right:0;bottom:22px;text-align:center"><div class="k" style="font-size:44px;color:#fff;letter-spacing:1px;text-shadow:0 3px 10px #000">PLAYLIST</div><div id="b" class="k" style="font-size:32px;color:#fff;font-weight:500;letter-spacing:0;text-shadow:0 3px 10px #000;display:inline-block">${sub(t.bottom)}</div></div>`,
    sidestack: `<div class="full" style="background-image:${img(L)};background-position:30% center"></div><div class="shade" style="background:linear-gradient(270deg,rgba(0,0,0,.85),rgba(0,0,0,.35) 45%,rgba(0,0,0,0) 65%)"></div>
      <div style="position:absolute;right:56px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;align-items:flex-end;max-width:560px">${stack.map((x, i) => `<div class="k sk" style="font-size:${stack.length > 3 ? 120 : 150}px;color:${i === stack.length - 1 ? AC : '#fff'};line-height:.92;text-shadow:0 6px 24px rgba(0,0,0,.6)">${h(x)}</div>`).join('')}${t.bottom ? `<div id="b" class="k" style="font-size:36px;color:#fff;margin-top:18px;letter-spacing:2px">${sub(t.bottom)}</div>` : ''}</div>`,
    glowtitle: `<div class="full" style="background-image:${img(L)};filter:contrast(1.08) brightness(.85)"></div><div class="shade" style="background:radial-gradient(ellipse at 50% 40%,rgba(0,0,0,0) 30%,rgba(0,0,0,.8) 100%)"></div>
      <div style="position:absolute;left:0;right:0;bottom:90px;text-align:center"><div id="t" class="k" style="display:inline-block;font-size:150px;color:#fff;font-style:italic;transform:skewX(-8deg);letter-spacing:2px;text-shadow:0 0 18px ${AC},0 0 42px ${AC},0 0 80px ${AC}">${plain(t.top)}</div></div>${t.bottom ? `<div style="position:absolute;left:48px;top:40px"><div id="b" class="k" style="font-size:40px;color:#fff;letter-spacing:3px;border-left:8px solid ${AC};padding-left:14px">${plain(t.bottom)}</div></div>` : ''}`,
  }[fmt];
  const gfams = [K, Lf].filter(f => f && f.g).map(f => 'family=' + f.g).join('&');
  const fam = `${Lf.fam ? `'${Lf.fam}',` : ''}'${K.fam}','Apple SD Gothic Neo',sans-serif`;
  const pos = o => `#t,#t1,#t2,.sk{translate:${num(o.tx, -1200, 1200, 0)}px ${num(o.ty, -700, 700, 0)}px;scale:${num(o.ts, 0.3, 2, 1)}}#b{translate:${num(o.bx, -1200, 1200, 0)}px ${num(o.by, -700, 700, 0)}px;scale:${num(o.bs, 0.3, 2, 1)}}`;
  let out = `<!doctype html><html><head><meta charset="utf-8">${gfams ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${gfams}&display=block">` : ''}<style>${K.file ? `@font-face{font-family:'${K.fam}';src:url("${K.file}");font-weight:900}` : ''}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:1280px;height:720px;overflow:hidden;background:#000;position:relative}
.k{font-family:${fam};font-weight:900;white-space:nowrap;word-break:keep-all;letter-spacing:-2px;line-height:1.05}.big{line-height:.9;letter-spacing:-4px;text-shadow:0 8px 30px rgba(0,0,0,.35)}
.ol{color:#fff;-webkit-text-stroke:7px #000;paint-order:stroke fill;text-shadow:0 6px 18px rgba(0,0,0,.5)}mark{background:#FFE600;color:#000;padding:0 14px;border-radius:8px}
.band{position:absolute;left:0;width:1280px;height:158px;display:flex;align-items:center;justify-content:center}
.full{position:absolute;inset:0;background-size:cover;background-position:center}.shade{position:absolute;inset:0}.ph{flex:1;background-size:cover;background-position:center}
.lab{position:absolute;top:44px;padding:12px 28px;border-radius:14px}</style></head><body>${body}
<script>document.fonts.ready.then(()=>{const fit=(el,max)=>{if(!el)return;let f=parseFloat(getComputedStyle(el).fontSize);while(el.scrollWidth>max&&f>30){f-=4;el.style.fontSize=f+'px'}};
for(const id of ['t','b'])fit(document.getElementById(id),1180);
const a=document.getElementById('t1'),b=document.getElementById('t2');if(a&&b){fit(a,610);fit(b,610);const m=Math.min(parseFloat(a.style.fontSize||520),parseFloat(b.style.fontSize||520));a.style.fontSize=b.style.fontSize=m+'px'}
document.querySelectorAll('.sk').forEach(e=>fit(e,560));document.body.dataset.ready=1});
addEventListener('message',e=>{const d=e.data;if(!d||d.type!=='fnpos')return;const n=(v,a,b,x)=>{v=Number(v);return Number.isFinite(v)?Math.min(b,Math.max(a,v)):x};document.getElementById('pos').textContent='#t,#t1,#t2,.sk{translate:'+n(d.tx,-1200,1200,0)+'px '+n(d.ty,-700,700,0)+'px;scale:'+n(d.ts,.3,2,1)+'}#b{translate:'+n(d.bx,-1200,1200,0)+'px '+n(d.by,-700,700,0)+'px;scale:'+n(d.bs,.3,2,1)+'}'})</script></body></html>`;
  out = out.replace('</head>', `<style id="pos">${pos(t)}</style></head>`);
  if (mat) out = out.replace(/#FFE600/g, MAT.cream).replace(/#E10600/g, MAT.tape).replace(/#00C853/g, MAT.tape).replace(/#0047FF/g, MAT.tape).replace(/color:#fff\b/g, 'color:' + MAT.cream).replace(/background:#000\b/g, 'background:' + MAT.ink).replace(/#000\b/g, MAT.ink);
  return out;
}
export function thumbErrors(t) {
  const len = s => [...String(s || '').replace(/\s|\[\[|\]\]|\//g, '')].length, banned = /(그리고|그래서|했는데|하지만|그런데|때문에)/, e = [];
  const F = THUMB_FORMATS[t.format] || THUMB_FORMATS.tier3;
  if (!t.top || len(t.top) > F.top) e.push(`위(큰) 카피는 ${F.top}자 이하로 (띄어쓰기 빼고)`);
  if (!t.bottom || len(t.bottom) > F.bottom) e.push(`아래(작은) 카피는 ${F.bottom}자 이하로`);
  if (banned.test(t.top || '') || banned.test(t.bottom || '')) e.push('설명하는 말(그리고·그래서·했는데·하지만·그런데·때문에)은 빼요');
  if (!['red', 'blue'].includes(t.bg)) e.push('아래 띠 색은 빨강 또는 파랑');
  return e;
}

// ---------- 작업 ----------
export function createPlaylist({ root }) {
  fs.mkdirSync(root, { recursive: true });
  const jobs = new Map();   // id → { id, dir, s, ctrl }
  const p = (J, ...a) => path.join(J.dir, ...a);
  const save = J => fs.writeFileSync(p(J, 'job.json'), JSON.stringify(J.s, null, 2));
  for (const id of fs.readdirSync(root)) {
    const f = path.join(root, id, 'job.json');
    try { const s = JSON.parse(fs.readFileSync(f, 'utf8')); if (s.run && s.run.status === 'running') s.run = { ...s.run, status: 'error', msg: '실행기가 다시 켜져서 멈췄어요. 다시 눌러 주세요.' }; jobs.set(id, { id, dir: path.join(root, id), s, ctrl: {} }); } catch {}
  }
  const get = id => { const J = jobs.get(String(id || '')); if (!J) throw new StepError('없는 플레이리스트예요.'); return J; };
  const ls = (J, d, re) => { try { return fs.readdirSync(p(J, d)).filter(f => re.test(f) && !f.startsWith('.')).sort(); } catch { return []; } };
  const detail = J => ({ ok: true, id: J.id, ...J.s, music: ls(J, '음악', AUDIO_EXT), clipsDone: ls(J, '원본', /\.mp4$/), frames: ls(J, '재편집/frames', /\.jpg$/).map(f => '재편집/frames/' + f),
    remixFile: exists(p(J, '재편집/재편집.mp4')) ? '재편집/재편집.mp4' : '', outFile: exists(p(J, '결과/플레이리스트.mp4')) ? '결과/플레이리스트.mp4' : '',
    previewFile: exists(p(J, '결과/미리보기.mp4')) ? '결과/미리보기.mp4' : '', thumbFile: exists(p(J, '결과/썸네일.jpg')) ? '결과/썸네일.jpg' : '', styles: PL_STYLES, chrome: !!CHROME });

  async function start({ ref, title }) {
    const u = String(ref || '').trim();
    if (!/^https?:\/\//.test(u)) throw new StepError('플레이리스트 유튜브 링크를 넣어 주세요.');
    let info = {};
    try { const r = await run(YTDLP, ['--no-warnings', '--skip-download', '--no-playlist', '-J', u]); info = JSON.parse(r.out); }
    catch (e) { throw new StepError('링크 정보를 못 읽었어요: ' + lastLines(e.err || e.message, 2)); }
    const tracks = parseTracklist(info.description, info.chapters, info.duration);
    // 곡마다 아티스트가 없으면 제목 끝 "| NEFFEX #neffex" 같은 부분을 아티스트로
    const guess = /\|\s*([^|#]+?)\s*(?:#.*)?$/.exec(info.title || '');
    if (guess && tracks.length && tracks.every(t => !t.artist)) tracks.forEach(t => { t.artist = guess[1].trim(); });
    const id = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '_' + (sanitize(title || info.title || 'playlist', 24) || 'playlist');
    const J = { id, dir: path.join(root, id), s: {}, ctrl: {} };
    for (const d of ['음악', '원본', '재편집', '결과']) fs.mkdirSync(p(J, d), { recursive: true });
    J.s = { created: Date.now(), ref: u, refTitle: info.title || '', refChannel: info.channel || info.uploader || '', refDur: info.duration || 0, title: title || '', tracks,
      musicMode: 'ref', clips: [], style: 'mix', flip: false, seed: 1, thumb: { top: '', bottom: '', bg: 'red', left: '', right: '', font: THUMB_FONT_DEFAULT }, done: { tracks: !!tracks.length }, run: null };
    jobs.set(id, J); save(J);
    return detail(J);
  }
  function update(J, b) {
    if (J.s.run && J.s.run.status === 'running') throw new StepError('작업이 도는 중이에요. 끝나거나 멈춘 뒤 바꿔 주세요.');
    if (typeof b.title === 'string') J.s.title = b.title.slice(0, 120);
    if (Array.isArray(b.tracks)) J.s.tracks = b.tracks.slice(0, 80).map(t => ({ title: String(t.title || '').slice(0, 120), artist: String(t.artist || '').slice(0, 80), dur: String(t.dur || '').slice(0, 10) }));
    if (['ref', 'files'].includes(b.musicMode)) J.s.musicMode = b.musicMode;
    if (Array.isArray(b.clips)) J.s.clips = b.clips.slice(0, 60).map(c => ({ url: String(c.url || '').trim().slice(0, 600), range: String(c.range || '').trim().slice(0, 40), kind: String(c.kind || 'own'), note: String(c.note || '').slice(0, 200) }));
    if (PL_STYLES[b.style]) J.s.style = b.style;
    if (typeof b.flip === 'boolean') J.s.flip = b.flip;
    if (b.thumb && typeof b.thumb === 'object') { const P = { tx: [-1200, 1200], ty: [-700, 700], ts: [0.3, 2], bx: [-1200, 1200], by: [-700, 700], bs: [0.3, 2] }; for (const [k, [lo, hi]] of Object.entries(P)) if (b.thumb[k] !== undefined) J.s.thumb = { ...J.s.thumb, [k]: num(b.thumb[k], lo, hi, k.endsWith('s') ? 1 : 0) }; }
    if (b.thumb && typeof b.thumb === 'object') J.s.thumb = { ...J.s.thumb, ...Object.fromEntries(['top', 'bottom', 'bg', 'left', 'right', 'font', 'fontEn', 'color', 'format', 'scheme'].filter(k => typeof b.thumb[k] === 'string').map(k => [k, b.thumb[k].slice(0, 200)])) };
    if (typeof b.desc === 'string') J.s.desc = b.desc.slice(0, 5000);
    save(J); return detail(J);
  }

  // ---- 단계별 일 ----
  async function stepMusic(J, ctx) {
    if (J.s.musicMode === 'files') {
      const files = ls(J, '음악', AUDIO_EXT);
      if (!files.length) throw new StepError(`음악 폴더가 비어 있어요. ${p(J, '음악')} 에 곡 파일을 01_, 02_ 순서로 넣어 주세요.`);
      ctx.log(`곡 파일 ${files.length}개를 찾았어요.`); return;
    }
    for (const f of ls(J, '음악', /^ref\./)) fs.rmSync(p(J, '음악', f), { force: true });
    ctx.log('참고 플레이리스트의 소리를 받는 중… (길면 몇 분)');
    await run(YTDLP, ['--no-warnings', '--no-playlist', '--newline', '-f', 'ba[ext=m4a]/ba', '-o', p(J, '음악', 'ref.%(ext)s'), J.s.ref], ctx, { tee: true });
    if (!ls(J, '음악', /^ref\./).length) throw new StepError('소리를 못 받았어요.');
  }
  async function stepClips(J, ctx) {
    const list = J.s.clips.filter(c => c.url);
    if (!list.length) throw new StepError('경기 영상 링크를 하나 이상 넣어 주세요.');
    for (const f of ls(J, '원본', /\.mp4$/)) fs.rmSync(p(J, '원본', f), { force: true });
    let n = 0;
    for (const [i, c] of list.entries()) {
      if (PL_BAD_KINDS.has(c.kind)) { ctx.log(`${i + 1}번은 출처가 ❌ (${c.kind}) 라서 건너뛰어요.`); continue; }
      const out = p(J, '원본', `clip_${String(i + 1).padStart(2, '0')}.mp4`);
      ctx.log(`${i + 1}/${list.length} 받는 중: ${c.url.slice(0, 80)}${c.range ? ' · ' + c.range : ''}`); ctx.pct(Math.round(i / list.length * 100));
      if (isLocalSource(c.url)) { const src = localPath(c.url); if (!exists(src)) throw new StepError(`파일이 없어요: ${src}`); fs.copyFileSync(src, out); n++; continue; }
      const sec = c.range && /\d/.test(c.range) ? ['--download-sections', '*' + c.range.replace(/\s/g, ''), '--force-keyframes-at-cuts'] : [];
      try { await run(YTDLP, ['--no-warnings', '--no-playlist', '-f', SRC_FORMAT, '--merge-output-format', 'mp4', ...sec, '-o', out, c.url], ctx); n++; }
      catch (e) { if (e instanceof StopError) throw e; ctx.log(`  ${i + 1}번을 못 받았어요: ${lastLines(e.err || e.message, 1)}`); }
    }
    if (!n) throw new StepError('받은 영상이 없어요. 링크와 출처를 확인해 주세요.');
    ctx.log(`영상 ${n}개를 받았어요.`);
  }
  async function stepRemix(J, ctx) {
    const files = ls(J, '원본', /\.mp4$/);
    if (!files.length) throw new StepError('2단계에서 경기 영상을 먼저 받아 주세요.');
    const metas = [];
    for (const f of files) metas.push(await probe(p(J, '원본', f), ctx));
    J.s.seed = (J.s.seed || 1) + 1;   // 누를 때마다 다른 조합
    const segs = planSegments(metas.map(m => m.duration || 0), J.s.style || 'mix', J.s.seed * 7919, { flip: !!J.s.flip });
    if (!segs.length) throw new StepError('영상이 너무 짧아요 (각각 3초 이상 필요).');
    const sd = p(J, '재편집/조각'); fs.rmSync(sd, { recursive: true, force: true }); fs.mkdirSync(sd, { recursive: true });
    const lines = [];
    for (const [k, s] of segs.entries()) {
      const m = metas[s.clip], vertical = m.height && m.width && m.height > m.width, out = path.join(sd, `s_${String(k).padStart(3, '0')}.mp4`);
      ctx.pct(Math.round(k / segs.length * 90)); if (k % 5 === 0) ctx.log(`조각 ${k + 1}/${segs.length} (${s.look}${s.flip ? ' · 좌우반전' : ''})`);
      await ff(['-ss', String(s.a), '-t', String(s.len), '-i', p(J, '원본', files[s.clip]), '-an', '-filter_complex', `[0:v]${segFilter(s, vertical)}[v]`, '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', String(FPS), out], ctx);
      lines.push(`file '${out.replace(/'/g, "'\\''")}'`);
    }
    fs.writeFileSync(path.join(sd, 'list.txt'), lines.join('\n'));
    await ff(['-f', 'concat', '-safe', '0', '-i', path.join(sd, 'list.txt'), '-c', 'copy', p(J, '재편집/재편집.mp4')], ctx);
    J.s.remix = { segs: segs.length, style: J.s.style, seed: J.s.seed, dur: segs.reduce((a, s) => a + s.len / s.sp, 0) };
    // 썸네일 고르기용 장면 24장
    const fd = p(J, '재편집/frames'); fs.rmSync(fd, { recursive: true, force: true }); fs.mkdirSync(fd, { recursive: true });
    const dur = (await probe(p(J, '재편집/재편집.mp4'), ctx)).duration || J.s.remix.dur;
    // 썸네일 장면은 원본에서 (재편집본은 세로 영상 옆이 흐려서 썸네일에 안 좋아요). 클립마다 고르게 24장
    const per = Math.max(1, Math.ceil(24 / files.length));
    let fi = 0;
    for (const [ci, f] of files.entries()) for (let i = 0; i < per && fi < 24; i++, fi++) {
      const d = metas[ci].duration || 1;
      await ff(['-ss', (d * (i + 0.5) / per).toFixed(2), '-i', p(J, '원본', f), '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '3', path.join(fd, `f_${String(fi).padStart(2, '0')}.jpg`)], ctx);
    }
    ctx.log(`재편집 끝: 조각 ${segs.length}개 · ${fmtTime(dur)} (이 길이가 음악 길이만큼 반복돼요)`);
  }
  function trackTimes(J, audioDurs) {
    if (J.s.musicMode === 'files' && audioDurs.length) { let t = 0; return audioDurs.map((d, i) => { const at = t; t += d - (i < audioDurs.length - 1 ? 2 : 0); return at; }); }
    let t = 0; return J.s.tracks.map(tr => { const at = t; t += parseTime(tr.dur) || 0; return at; });
  }
  async function stepMerge(J, ctx, opts) {
    if (!exists(p(J, '재편집/재편집.mp4'))) throw new StepError('3단계 재편집을 먼저 해 주세요.');
    const preview = !!opts.preview, files = J.s.musicMode === 'files' ? ls(J, '음악', AUDIO_EXT).filter(f => !/^ref\./.test(f)) : ls(J, '음악', /^ref\./);
    if (!files.length) throw new StepError(J.s.musicMode === 'files' ? '음악 폴더에 곡 파일이 없어요.' : '1단계에서 음악을 먼저 준비해 주세요.');
    const ad = []; for (const f of files) ad.push((await probe(p(J, '음악', f), ctx)).duration || 0);
    const times = trackTimes(J, J.s.musicMode === 'files' ? ad : []);
    const total = J.s.musicMode === 'files' ? ad.reduce((a, d) => a + d, 0) - 2 * Math.max(0, ad.length - 1) : ad[0];
    const len = preview ? Math.min(30, total) : total;
    // 오디오 입력
    const ain = files.flatMap(f => ['-i', p(J, '음악', f)]);
    let af = '';
    if (files.length === 1) af = `[1:a]aresample=48000,atrim=0:${len.toFixed(2)}[a]`;
    else { let prev = '[1:a]'; for (let i = 2; i <= files.length; i++) { const o = i === files.length ? '[ax]' : `[x${i}]`; af += `${prev}[${i}:a]acrossfade=d=2:c1=tri:c2=tri${o};`; prev = o; } af += `[ax]aresample=48000,atrim=0:${len.toFixed(2)}[a]`; }
    // 곡 제목 자막 (textfile 로 넣어서 따옴표·콜론 걱정 없게)
    const td = p(J, '결과/자막'); fs.rmSync(td, { recursive: true, force: true }); fs.mkdirSync(td, { recursive: true });
    const names = J.s.musicMode === 'files' ? files.map((f, i) => { const t = J.s.tracks[i]; return t && t.title ? `${t.artist ? t.artist + ' - ' : ''}${t.title}` : f.replace(/^\d+[_.\s-]*/, '').replace(AUDIO_EXT, ''); }) : J.s.tracks.map(t => `${t.artist ? t.artist + ' - ' : ''}${t.title}`);
    let vf = '[0:v]null';
    if (KFONT) names.forEach((n, i) => {
      const at = times[i]; if (!(at < len) || !n) return;
      const tf = path.join(td, `t${i}.txt`); fs.writeFileSync(tf, '♪ ' + n);
      vf += `,drawtext=fontfile='${KFONT}':textfile='${tf}':fontsize=42:fontcolor=white:box=1:boxcolor=black@0.5:boxborderw=18:x=70:y=h-150:enable='between(t,${(at + 0.6).toFixed(2)},${(at + 6.5).toFixed(2)})'`;
    });
    vf += '[v]';
    const out = preview ? p(J, '결과/미리보기.mp4') : p(J, '결과/플레이리스트.mp4');
    ctx.log(`${preview ? '미리보기 30초' : '전체 ' + fmtTime(len)} 만드는 중… ${preview ? '' : '(전체는 길이에 따라 10~30분 걸려요)'}`);
    ctx.onTime = t => ctx.pct(Math.min(99, Math.round(t / len * 100)));
    await ff(['-stream_loop', '-1', '-i', p(J, '재편집/재편집.mp4'), ...ain, '-filter_complex', `${vf};${af}`, '-map', '[v]', '-map', '[a]', '-t', len.toFixed(2),
      '-c:v', 'libx264', '-preset', preview ? 'veryfast' : 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], ctx);
    if (!preview) { fs.writeFileSync(p(J, '결과/설명란.txt'), J.s.desc || ''); J.s.done.merge = true; }
    ctx.log('끝: ' + out);
  }
  async function renderThumbChrome(J, t, L, R) {
    const url = f => 'file://' + encodeURI(f).replace(/#/g, '%23');
    const html = thumbHtml(t, url(L), url(R));
    const hf = p(J, '결과/썸네일.html'), png = p(J, '결과/썸네일.png');
    fs.writeFileSync(hf, html); fs.rmSync(png, { force: true });
    await new Promise((res, rej) => { const c = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--allow-file-access-from-files', `--user-data-dir=${path.join(os.tmpdir(), 'fieldnote-chrome-pl')}`, '--virtual-time-budget=8000', '--window-size=1280,720', `--screenshot=${png}`, url(hf)], { stdio: 'ignore' });
      const to = setTimeout(() => { c.kill('SIGKILL'); rej(new Error('크롬이 90초 안에 안 끝났어요')); }, 90000); c.on('error', e => { clearTimeout(to); rej(e); }); c.on('exit', () => { clearTimeout(to); res(); }); });
    return exists(png) ? png : '';
  }
  async function stepThumb(J, ctx) {
    const t = J.s.thumb || {}, errs = thumbErrors(t);
    if (errs.length) throw new StepError('썸네일 카피를 고쳐 주세요: ' + errs.join(' · '));
    const pick = rel => { const f = rel && path.resolve(J.dir, rel); if (!f || !f.startsWith(J.dir + path.sep) || !exists(f)) return ''; return f; };
    const F = THUMB_FORMATS[t.format] || THUMB_FORMATS.tier3, L = pick(t.left), R = F.two ? pick(t.right) : L;
    if (!L || !R) throw new StepError(F.two ? '장면 두 개를 골라 주세요.' : '메인 장면을 골라 주세요.');
    if (t.format && t.format !== 'tier3' && !CHROME) throw new StepError(`'${F.name}' 구도는 크롬이 있어야 그려요. 크롬을 깔거나 3단 원색을 골라 주세요.`);
    let png = '';
    if (CHROME) { try { png = await renderThumbChrome(J, t, L, R); } catch (e) { ctx.log('크롬으로 못 그려서 기본 글꼴로 그려요: ' + String(e.message || e).slice(0, 100)); } }
    if (png) { await ff(['-i', png, '-q:v', '2', p(J, '결과/썸네일.jpg')], ctx); fs.rmSync(png, { force: true }); }
    else {
      const tf = p(J, '결과/top.txt'), bf = p(J, '결과/bot.txt'); fs.writeFileSync(tf, t.top); fs.writeFileSync(bf, t.bottom);
      const fc = t.bg === 'blue' ? '0x0047FF' : '0xE10600';
      await ff(['-i', L, '-i', R, '-filter_complex',
        `color=c=0xFFE600:s=1280x158[top];color=c=${fc}:s=1280x158[bot];[0:v]scale=636:404:force_original_aspect_ratio=increase,crop=636:404[l];[1:v]scale=636:404:force_original_aspect_ratio=increase,crop=636:404[r];` +
        `color=c=white:s=1280x404[m0];[m0][l]overlay=0:0[m1];[m1][r]overlay=644:0[mid];[top][mid][bot]vstack=3,` +
        `drawtext=fontfile='${KFONT}':textfile='${tf}':fontsize=100:fontcolor=black:x=(w-tw)/2:y=(158-th)/2,` +
        `drawtext=fontfile='${KFONT}':textfile='${bf}':fontsize=80:fontcolor=white:borderw=6:bordercolor=black:x=(w-tw)/2:y=562+(158-th)/2[o]`,
        '-map', '[o]', '-frames:v', '1', '-q:v', '2', p(J, '결과/썸네일.jpg')], ctx);
    }
    J.s.done.thumb = true; ctx.log('썸네일 완성: ' + p(J, '결과/썸네일.jpg'));
  }

  const STEPS = { music: stepMusic, clips: stepClips, remix: stepRemix, merge: stepMerge, thumb: stepThumb };
  function runStep(J, step, opts = {}) {
    const fn = STEPS[step]; if (!fn) throw new StepError('없는 단계예요: ' + step);
    if (J.s.run && J.s.run.status === 'running') throw new StepError('다른 단계가 도는 중이에요.');
    const R = J.s.run = { step, status: 'running', pct: 0, msg: '', log: [], started: Date.now(), preview: !!opts.preview };
    const ctrl = J.ctrl = { aborted: false, child: null };
    const ctx = { log: m => { R.log.push(String(m)); if (R.log.length > 60) R.log.splice(0, R.log.length - 60); R.msg = String(m); }, pct: n => { R.pct = n; }, aborted: () => ctrl.aborted, setChild: c => { ctrl.child = c; } };
    save(J);
    (async () => {
      try { await fn(J, ctx, opts); R.status = 'done'; R.pct = 100; J.s.done[step] = true; }
      catch (e) { R.status = ctrl.aborted || e instanceof StopError ? 'stopped' : 'error'; R.msg = e instanceof StepError || e instanceof StopError ? e.message : `${e.message} ${lastLines(e.err, 2)}`; ctx.log(R.msg); }
      R.ended = Date.now(); save(J);
    })();
    return detail(J);
  }
  function stop(J) { if (J.ctrl) { J.ctrl.aborted = true; try { J.ctrl.child?.kill('SIGTERM'); } catch {} } }

  // /pl/list · /pl/start · /pl/<id> · /pl/<id>/save|run|stop
  async function route(method, pathname, body) {
    try {
      if (pathname === '/pl/list' && method === 'GET') return { json: { ok: true, items: [...jobs.values()].sort((a, b) => b.s.created - a.s.created).map(J => ({ id: J.id, title: J.s.title || J.s.refTitle, created: J.s.created, running: J.s.run?.status === 'running' })) } };
      if (pathname === '/pl/start' && method === 'POST') return { json: await start(body) };
      const m = /^\/pl\/([^/]+)(?:\/(save|run|stop))?$/.exec(pathname); if (!m) return null;
      const J = get(decodeURIComponent(m[1])), act = m[2] || '';
      if (!act && method === 'GET') return { json: detail(J) };
      if (act === 'save' && method === 'POST') return { json: update(J, body) };
      if (act === 'run' && method === 'POST') { if (body && Object.keys(body).some(k => k !== 'step' && k !== 'preview')) update(J, body); return { json: runStep(J, body.step, { preview: !!body.preview }) }; }
      if (act === 'stop' && method === 'POST') { stop(J); return { json: { ok: true } }; }
      return null;
    } catch (e) { if (e instanceof StepError) { const x = new Error(e.message); x.code = 400; throw x; } throw e; }
  }
  // 실시간 미리보기: 사이트가 iframe 으로 열어요. t = 지금 화면의 썸네일 설정(저장 전이어도 됨)
  function thumbPreview(id, t) {
    const J = get(id), q = { ...(J.s.thumb || {}), ...(t && typeof t === 'object' ? t : {}) };
    const rel = r => { const f = r && path.resolve(J.dir, String(r)); return f && f.startsWith(J.dir + path.sep) && exists(f) ? `file?path=${encodeURIComponent(path.relative(J.dir, f))}` : ''; };
    const F = THUMB_FORMATS[q.format] || THUMB_FORMATS.tier3, L = rel(q.left) || rel((J.s.thumb || {}).left), R = F.two ? (rel(q.right) || L) : L;
    return thumbHtml(q, L, R);
  }
  return { route, dirOf: id => get(id).dir, shutdown: () => { for (const J of jobs.values()) stop(J); }, thumbPreview, anyRunning: () => [...jobs.values()].some(J => J.s.run && J.s.run.status === 'running') };
}

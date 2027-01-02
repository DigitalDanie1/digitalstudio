// ❓ 왜? 해설 (제로브레인 쇼츠 60개 분석, 2027-01-02): 충격 사실 → 왜? → 이유 2~3개 → 빨간 한 방.
// 꽉 찬 화면 + 화면 가운데 조금 아래 한 줄 자막 + 말하는 그 부위에 빨간 동그라미와 큰 화살표. 위 제목·도장·로고는 없어요
// 자막 글 = 자막 칸의 글 그대로 ([[단어]] 만 색). 색은 자리로 정해져요: 숫자 노랑 · 나머지 하늘색 · 첫 줄과 마지막 줄은 빨강
import { beastTimes } from './beast.mjs';
const r2 = x => Math.round(x * 100) / 100, fr = t => Math.round(t * 30);
export const WHY_LAY = { vy: 0, vh: 1920, bg: 'black', key: 'why' };
export const WHY_Y = 1235, WHY_LEN = 22, WHY_RING = 0.5, WHY_HOLD = 1;   // 자막 가운데 높이(64%) · 기본 길이 · 동그라미가 떠 있는 시간 + 멈춤
const plain = t => String(t ?? '').replace(/\[\[|\]\]/g, '').replace(/\\n|\\N|\n/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- 모든 경기 스타일이 같이 쓰는 규칙 ----------
// 누가·무엇인지 하나도 안 나오는 첫마디. 조회수가 안 나온 쇼츠들이 이렇게 시작했어요 ("여기 진짜 괴력을 가진 사나이가 있는데요")
export const vague = t => /^(여기|이곳에|세상에|레슬링계에)[^0-9]{0,24}(사람|선수|사나이|남자|여자|인물|괴물)[이가]?\s*(한\s*명\s*)?(있|등장|나타)/.test(plain(t));
export const VAGUE_MSG = '첫 자막이 누구인지 무엇인지 알 수 없는 빈말이에요. 숫자·대비·뜻밖의 행동이 들어간 구체적인 사실로 시작해라.';
export const EASY_RULE = `[보기 쉬운 쇼츠 · 위 자막 규칙과 부딪히면 이것이 먼저]
- 첫 자막은 레슬링을 모르는 사람도 "왜?" 하고 멈출 구체적인 사실 하나. "여기 진짜 대단한 선수가 있는데요" 같은 빈말 금지.
- 점수를 차례로 읽는 중계를 하지 않는다. 처음 네 자막 안에 그 "왜?"를 실제로 묻고("왜 못 버틸까?"), 영상 전체가 그 하나에 답한다. 자막마다 이유가 한 걸음씩 나온다.
- 장면이 바뀌어도 "이번엔", "다음 상대는" 하고 새로 소개하지 않는다. 앞에서 말한 이유를 이어받는다 ("무거워도 똑같아").
- 자막은 그 순간 화면에 보이는 것을 말한다. 동그라미(fx ring)가 뜨는 시각의 자막은 동그라미 친 그 부위를 말한다.
- 한 자막은 한 줄이 기본. 두 줄은 꼭 필요할 때만.
- 마지막 자막은 설명이 아니라 첫 자막을 받아치는 짧은 한 방.`;
export const asks = caps => caps.slice(0, 4).some(q => /왜|이유|까\?|까요|어떻게|why|how/i.test(String(q[2] || '')));
export const ASK_MSG = '처음 네 자막 안에 이 영상이 답할 질문("왜 …?")을 묻는 줄이 없어요.';
export const easyOk = st => st.kind === 'sport' && !st.stepsMode && !st.xray && !['talk', 'beast', 'neon', 'toplist', 'why'].includes(st.skin);

// ---------- 새 스타일 ----------
export const WHY_STYLE = { lay: 'why', skin: 'why', len: WHY_LEN, ring: 'FF2A2A', yellow: 'FFE02E', red: 'FF3B30', grade: '', voice: '', roles: 'intro|reason|outro',
  tone: '짧고 단정한 존댓말 해설. "…는데요", "…거든요", "…죠", "…입니다". 레슬링을 모르는 사람에게 말하듯 쉬운 말로. 감탄사·이모지·말장난 금지.',
  pick: '레슬링을 모르는 사람도 "왜 저러지?" 할 장면 하나와, 그 이유가 눈에 보이는 장면 2~3개(손 위치, 허리, 발, 표정, 훈련, 귀·목 같은 몸). 경기·훈련·얼굴을 섞으면 더 좋다',
  cut: `왜? 해설: 충격 사실 → 왜? → 이유 2~3개 → 한 방. 점수 순서대로 보여 주지 않는다.
- 첫 컷 (role intro, beat hook, tag MONEY, 1.5~3초): 가장 뜻밖의 장면. 동작 한가운데서 시작한다.
- 가운데 컷 (role reason, 각 1~3초): 이유를 하나씩. 한 컷 = 말할 것 하나. 말하려는 부위(손·허리·발·얼굴)가 크게 잘 보이는 장면을 고른다. 같은 장면을 다시 보여 줄 때는 panX·확대가 아니라 다른 순간을 쓴다.
- 마지막 컷 (role outro, beat 결, 2~3초): 이유를 알고 나면 다르게 보이는 가장 센 장면이나 얼굴. 이 위에 마지막 한 방이 뜬다.
- 모두 6~11컷, speed 1. 꼭 봐야 하는 동작 하나만 speed 0.5 까지.
전체 출력 길이는 17~27초.`,
  title: '제목 2줄 (l1, l2 각 14자 이내): 이 영상이 답하는 "왜?" 하나. 예 "허리 한 번 잡히면" / "[[왜 끝날까?]]". 화면에는 안 나오고 인트로·업로드 제목의 바탕이 된다.',
  fx: '자막으로 짚을 부위에만 링 (type ring, x, y = 원본 프레임에서 그 부위 중심 0~1, r 0.07~0.14, t = 부위나 동작 이름 2~6자). 이유마다 1개, 전체 2~4개, 2.3초 뒤부터. 라벨·팝업·화살표는 쓰지 않는다 (화살표는 링에 저절로 붙는다).',
  caps: '- 왜? 해설 톤: 한 줄에 하나씩, 쉬운 말로 이유를 풀어 준다. 마지막은 짧은 한 방.' };
export const WHY_BRAIN = '[편집 뇌 · 왜?] 비트는 hook(충격 사실) → 기(왜?) → 승(첫 이유) → 전(더 결정적인 이유) → 결(한 방). story.question 은 영상이 답할 "왜 …?" 한 문장, story.punch 는 첫 사실을 받아치는 한 줄. 질문의 답은 원본 화면에서 눈으로 보이거나 조사로 확인되는 것이어야 한다. 근거가 안 보이면 질문을 바꾼다.';

// 시각표: cuts 장면이 바뀌는 순간 · punch 마지막 한 방이 뜨는 순간
export function whyScore(plan, caps = []) {
  const T = beastTimes(plan), end = T.length ? r2(T.at(-1).b) : 0, last = caps.length > 1 ? caps.at(-1) : null;
  return { end, cuts: T.slice(1).filter((x, i) => { const p = T[i].c, c = x.c; return !(Math.abs(+c.a - +p.b) < 0.15 && (+c.speed || 1) === (+p.speed || 1)); }).map(x => r2(x.a)), punch: last && +last[0] > end * 0.5 ? r2(Math.min(+last[0], end - 0.3)) : null };
}
// 동그라미: 그 부위를 벗어나지 않게 뜨자마자 멈추고 곧 사라져요
export const whyRings = fx => (fx || []).filter(x => x?.[2]?.type === 'ring').map(([a, , f]) => [a, r2(+a + WHY_RING), { ...f, hold: f.hold ?? WHY_HOLD }]);

export function whyCheck(j, d) {
  const c = j.captions; c.sort((p, q) => p[0] - q[0]);
  for (const q of c) q[2] = String(q[2] ?? '').replace(/\\n|\\N|\n/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [i, q] of c.entries()) {
    if (!(+q[0] >= 0 && +q[1] > +q[0] && +q[1] <= d + 0.6)) return `자막 ${i + 1}번 시각이 0~${d}초 밖이에요.`;
    const n = [...plain(q[2])].length; if (!n) return `자막 ${i + 1}번이 비었어요.`; if (n > 18) return `자막 ${i + 1}번이 ${n}자예요. 한 줄 16자 이내로 줄이거나 두 자막으로 나눠라.`;
    if (i && +q[0] < +c[i - 1][1] - 0.05) return `자막 ${i + 1}번이 앞 자막과 겹쳐요.`; }
  if (c.length < 6) return '자막이 너무 적어요. 사실 → 왜? → 이유 2~3개 → 한 방이 이어지게 7~13개.';
  if (c.length > 15) return '자막이 너무 많아요. 13개 이내로.';
  if (+c[0][0] > 0.3) return '첫 자막이 0초에 시작해야 해요.';
  if (vague(c[0][2])) return VAGUE_MSG;
  if (!asks(c)) return ASK_MSG;
  if (+c.at(-1)[1] < d - 1) return '마지막 한 방이 영상 끝까지 가야 해요.';
  if (+c.at(-1)[1] - +c.at(-1)[0] < 1.3) return '마지막 한 방은 1.3초 이상 보여야 해요.';
  const seen = new Set(); for (const [i, q] of c.entries()) { const k = plain(q[2]).replace(/[\s.,!?~]/g, ''); if (seen.has(k)) return `자막 ${i + 1}번이 앞 자막과 같은 말이에요.`; seen.add(k); }
  if (!Array.isArray(j.facts) || !j.facts.length) return 'facts 에 쓴 사실과 근거를 적어라.';
  c[0][0] = 0; c.at(-1)[1] = d; return '';
}
export const whyAsk = ({ head, frame, check, caps, plan, fx, d, memo, src = '', en }) => `${head}
이 영상이 답할 질문: ${JSON.stringify(frame)}${plan.story?.punch ? ` · 마지막 한 방 초안: "${plan.story.punch}"` : ''}
${check}
이번 할 일: "왜? 해설" 자막. 완성 영상 길이 ${d}초. 소리 없이 자막만 읽어도 이야기가 이어져야 한다.
순서: 충격 사실(첫 1~2줄) → "왜 …까요?" → 이유 2~3개 → 한 방.
컷 (완성 영상 초):
${plan.cuts.map((c, i) => `- ${i + 1}번 ${c.out?.[0]}~${c.out?.[1]}초 [${c.beat || ''}] ${c.step || ''}`).join('\n')}
동그라미가 뜨는 시각과 부위: ${(fx || []).filter(x => x?.[2]?.type === 'ring').map(x => `${x[0]}초 "${x[2].t || ''}"`).join(', ') || '없음'}. 그 시각에 떠 있는 자막은 그 부위를 말한다.
- 첫 자막: 레슬링을 모르는 사람도 멈출 구체적인 사실. 숫자·대비·뜻밖의 행동. "여기 진짜 대단한 선수가 있는데요" 같은 빈말 금지.
- 자막 7~13개, 한 자막은 반드시 한 줄, 띄어쓰기까지 16자 이내. 긴 문장은 두세 자막으로 나눠 이어 말한다. 빈 시간이 1초를 넘지 않게.
- 점수를 차례로 읽지 않는다. 화면에 보이는 것과 확인된 것만 쓴다. 확인 못 한 이름·기록·비율은 쓰지 않는다.
- 자막마다 핵심 단어 하나만 [[단어]].
- 동그라미 이름("발 띄우기", "허리 잠금")을 명사로 그대로 읽지 않는다. 사람이 말하듯 동사로 푼다 ("발 띄우기에 무너지죠" → "발이 뜨면 버틸 데가 없죠"). 모든 줄이 앞줄을 이어받는다. 이야기와 상관없는 농담·채널 이야기 금지.
- 마지막 자막: 첫 사실을 받아치는 짧은 한 방, 1.5초 이상, ${d}초까지.
${caps}
${memo ? `- 사용자가 적은 내용을 먼저 반영한다: ${memo}\n` : ''}${src}
${en ? '- 영어로만 쓴다 (한 줄 18자 이내, 질문에 까? 대신 "왜"의 영어 표현).\n' : ''}JSON 하나만 답해라: {"captions":[[시작,끝,"글"]],"facts":["쓴 사실과 근거 한 줄씩"]}`;

// 동그라미 자리 다시 보기: 처음엔 작은 시트 칸(384px)만 보고 찍어서 빗나가요 → 그 순간의 화면을 크게 뽑아 한 번 더 물어요
// 완성 영상 t초에 보이는 원본 시각과, 세로 화면에 실제로 보이는 원본의 가로 범위 [왼쪽, 폭] (0~1)
export function whySpot(plan, t, aspect = 16 / 9) {
  const c = plan.cuts.find(x => x.out && t >= x.out[0] - 0.01 && t < x.out[1]) || plan.cuts.at(-1), w = Math.min(1, (1080 / 1920) / aspect), pan = c.panX == null ? 0.5 : +c.panX;
  return { src: r2(Math.min(+c.b - 0.05, +c.a + (t - c.out[0]) * (+c.speed || 1))), win: c.zoom > 1 ? [0, 1] : [(1 - w) * pan, w] };
}
export const spotAsk = list => `레슬링 쇼츠에서 말하는 부위에 빨간 동그라미를 친다. 아래 그림을 Read 도구로 한 장도 빼지 말고 보고, 그 부위의 한가운데를 그림 안 비율로 답해라 (x: 0=왼쪽 1=오른쪽, y: 0=위 1=아래, r: 그 부위를 감싸는 반지름 ÷ 그림 폭, 0.1~0.24).
${list.map((q, i) => `${i + 1}. "${q.t}" : ${q.file}`).join('\n')}
- 동작 이름이면 그 동작이 실제로 일어나는 곳을 고른다 (허리 감기 = 허리를 두른 손과 팔, 발 띄우기 = 바닥에서 뜬 발).
- 그 부위가 그 그림에 안 보이거나 가려졌으면 ok 를 false 로 한다. 짐작하지 않는다.
JSON 하나만 답해라: {"spots":[{"ok":true,"x":0.5,"y":0.5,"r":0.15,"see":"그 자리에 실제로 보이는 것"}]}`;
export const spotCheck = (j, n) => !Array.isArray(j.spots) || j.spots.length !== n ? `spots 는 ${n}개여야 해요.` : j.spots.some(q => q.ok && !(+q.x >= 0 && +q.x <= 1 && +q.y >= 0 && +q.y <= 1 && +q.r > 0 && +q.r < 0.5)) ? 'x, y 는 0~1, r 은 0.1~0.24 여야 해요.' : '';
// 안 보인다고 한 동그라미는 빼요. 빗나간 동그라미보다 없는 게 나아요
export const spotPut = (fx, list, spots) => fx.flatMap(x => { const i = list.findIndex(q => q.x === x); if (i < 0) return [x]; const q = spots[i], [l, w] = list[i].win; return q.ok ? [[x[0], x[1], { ...x[2], x: Math.round((l + q.x * w) * 1000) / 1000, y: Math.round(q.y * 1000) / 1000, r: Math.min(0.22, Math.max(0.09, +q.r)) }]] : []; });

// ---------- 그리기 ----------
// 장면이 바뀔 때 옆으로 휙 번지고, 마지막 한 방에서는 화면이 어두워져요 (길이는 그대로)
export function whyMotion(vIn, out, S) {
  const at = (a, b) => S.cuts.map(t => `between(n,${fr(t) + a},${fr(t) + b})`).join('+'), f = ['fps=30', `trim=end_frame=${fr(S.end)}`];
  if (S.cuts.length) for (const [a, b, s] of [[-2, -2, 18], [-1, -1, 60], [0, 0, 90], [1, 1, 45], [2, 2, 14]]) f.push(`gblur=sigma=${s}:sigmaV=0.6:steps=2:enable='${at(a, b)}'`);
  if (S.punch != null) f.push(`colorlevels=romax=0.52:gomax=0.52:bomax=0.52:enable='gte(t,${S.punch})'`);
  return [`${vIn}${f.join(',')},format=yuv420p,setsar=1[${out}]`];
}
const WHITE = '&H00FFFFFF&', RED = '&H003232FF&', CYAN = '&H00FFE23C&', YEL = '&H002EE0FF&', BLACK = '&H00000000&';
export const whyTone = (t, i, n) => i === n - 1 && n > 1 ? { base: RED, hot: YEL } : { base: WHITE, hot: i === 0 ? RED : /\d/.test((/\[\[(.+?)\]\]/.exec(t) || [])[1] || '') ? YEL : CYAN };
export function whyText(add, caps, { esc, size, cx = 540, cy = WHY_Y }) {
  caps.forEach(([a, b, t, en], i) => {
    const s = plain(t), fs = Math.round(Math.min(i === caps.length - 1 && i ? 112 : 96, 960 / Math.max(1, size(s)))), T = whyTone(t, i, caps.length);
    const body = esc(String(t).replace(/\\n|\\N|\n/g, ' ')).replace(/\[\[(.+?)\]\]/g, `{\\c${T.hot}}$1{\\c${T.base}}`), bare = esc(s);
    // 들어올 때 빨강·하늘색이 양옆으로 갈라졌다가 합쳐져요
    for (const [dx, c] of [[-22, '&H000000FF&'], [22, '&H00FFFF00&']]) add(a, Math.min(b, +a + 0.14), 5, 'CapWhy', `{\\an5\\move(${cx + dx},${cy},${cx},${cy},0,130)\\fs${fs}\\c${c}\\1a&H50&\\bord0\\shad0\\blur3}${bare}`);
    add(a, b, 6, 'CapWhy', `{\\an5\\pos(${cx},${cy})\\fs${fs}\\c${T.base}\\3c${BLACK}\\bord${Math.round(fs / 11)}\\shad4\\blur6\\t(0,110,\\blur0.6)}${body}${en ? `\\N{\\fs44\\c${WHITE}}${esc(en)}` : ''}`);
    if (!i || i === caps.length - 1) { const y = cy - fs / 2 - 78, mark = i ? '!!!' : '!!', w = i ? 86 : 64, x = a, z = Math.min(b, +a + 0.9), pop = `\\fscx40\\fscy40\\t(0,90,\\fscx112\\fscy112)\\t(90,150,\\fscx100\\fscy100)`;   // 검은 딱지 !!
      add(x, z, 7, 'Draw', `{\\an7\\pos(${cx},${Math.round(y)})${pop}\\1c${BLACK}\\bord0\\shad0\\p1}m ${-w} -44 l ${w} -44 ${w} 44 ${-w} 44`);
      add(x, z, 8, 'CapWhy', `{\\an5\\pos(${cx},${Math.round(y)})${pop}\\fs76\\c${WHITE}\\bord0\\shad0}${mark}`); }
  });
}
// 빨간 동그라미 + 흰 테두리 큰 화살표 (넓은 쪽에서 비스듬히). 이름은 자막이 말하니까 안 쓰고, 겹치면 자막이 위에 와요
export function whyMark(add, a, b, X, Y, r) {
  const k = Math.round(r * 0.5523), o = `m 0 ${-r} b ${k} ${-r} ${r} ${-k} ${r} 0 b ${r} ${k} ${k} ${r} 0 ${r} b ${-k} ${r} ${-r} ${k} ${-r} 0 b ${-r} ${-k} ${-k} ${-r} 0 ${-r}`, s = X < 540 ? 1 : -1, up = Y > 420 ? -1 : 1, q = Math.SQRT1_2;
  const tip = [X + s * (r + 16) * q, Y + up * (r + 16) * q], pts = [[0, 0], [70, -62], [70, -26], [210, -34], [210, 34], [70, 26], [70, 62]].map(([x, y]) => [Math.round((x * s - y * up) * q), Math.round((x * up + y * s) * q)]);
  add(a, b, 3, 'Draw', `{\\an7\\pos(${X},${Y})\\1a&HFF&\\3c${WHITE}\\bord17\\shad0\\p1}${o}`);
  add(a, b, 4, 'Draw', `{\\an7\\pos(${X},${Y})\\1a&HFF&\\3c${RED}\\bord11\\shad0\\p1}${o}`);
  add(a, b, 4, 'Draw', `{\\an7\\pos(${Math.round(tip[0])},${Math.round(tip[1])})\\1c${RED}\\3c${WHITE}\\bord9\\shad0\\p1}m ${pts[0].join(' ')} l ${pts.slice(1).map(p => p.join(' ')).join(' ')}`);
}
// 소리: 장면이 바뀔 때 휙, 동그라미에 딸깍, 마지막 한 방에 쿵. 음악은 작게 두근거리는 저음만 (파일 없이 계산으로)
export function whyTrack(S, end, rings = [], music = true) {
  const SR = 48000, TAU = Math.PI * 2, N = Math.ceil(end * SR), o = new Float32Array(N); let sd = 11;
  const nz = () => (sd = (sd * 1664525 + 1013904223) >>> 0) / 2147483648 - 1, lp = () => { let y = 0; return (x, f) => (y += (1 - Math.exp(-TAU * f / SR)) * (x - y)); };
  const put = (t, d, f) => { const a = Math.round(t * SR), n = Math.round(d * SR); for (let i = 0; i < n; i++) if (a + i >= 0 && a + i < N) o[a + i] += f(i / SR); };
  const boom = (t, v) => put(t, 1.2, u => v * Math.min(1, u * 200) * Math.tanh(2.2 * Math.sin(TAU * (44 * u + 4 * (1 - Math.exp(-18 * u))))) * Math.exp(-3.4 * u));
  for (const t of S.cuts) { const l = lp(), h = lp(); put(t - 0.14, 0.3, u => { const x = nz(), e = Math.sin(Math.PI * u / 0.3) ** 2; return 0.5 * e * (l(x, 900 + 9000 * u) - h(x, 300)); }); }
  for (const t of rings) put(t, 0.16, u => 0.34 * Math.sin(TAU * (1250 - 1800 * u) * u) * Math.exp(-28 * u));
  boom(0, 0.55); if (S.punch != null) boom(S.punch, 0.95);
  const stop = S.punch ?? end, q = 60 / 104;
  if (music) for (let t = q, k = 1; t < stop - 0.2; t += q, k++) { put(t, 0.28, u => 0.26 * Math.sin(TAU * (48 * u + 2.5 * (1 - Math.exp(-30 * u)))) * Math.exp(-11 * u)); if (k % 2) { const l = lp(); put(t + q / 2, 0.05, u => { const x = nz(); return 0.07 * (x - l(x, 7000)) * Math.exp(-70 * u); }); } }
  for (let i = 0; i < N; i++) o[i] = Math.tanh(o[i]) * Math.min(1, (N - i) / (SR * 0.2));
  return [o, o];
}

// AI 편집 (yt-wrestling 작업판): 하이라이트 1차 컷 -> 스타일 입히기 -> 자막. 판단은 이 맥의 Claude Code(claude -p), 그리기는 ffmpeg.
// 단계: aicut(편집/AI컷.json, AI1차컷.mp4) -> aistyle(편집/AI완성.json 제목·라벨·팝업, AI스타일본.mp4) -> aisubs(자막 추가, AI완성.mp4)
// 인트로·아웃트로는 모든 단계에서 후크로 다뤄요: 컷(첫 컷 intro, 마지막 컷 outro) / 스타일(위 제목) / 자막(0초 후크, 마지막 줄 후크).
// 경기(레슬링) 쇼츠 규칙 (조회 데이터 2026-12): 25~35초 · 0초 = 가장 센 장면(넘기기·들기) 콜드오픈 → 되감기 · 0~1초 동작 위에 큰 제목 훅 글자 · 페르소나는 코멘트 한 줄 + 아웃트로 한 줄.
import fs from 'node:fs';
import { askEngine, engineName } from './engines.mjs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { HOME, FFMPEG, YTDLP, FONT_DIR, FONT_NAME, StepError, StopError, run, ff, probe, lastLines, exists, parseVtt, rangeSecs, ensureH264 } from './util.mjs';
import { voiceLines, voiceMixFilter } from './voice.mjs';
import { movesClean, withMoves, drawMove } from './moves.mjs';
import { BEAST_GRADE, beastGrade, sourceLuma, beastSeats, beastCheck, beastScore, beastTighten, beastFrame, beastClip, beastTitle, fillHits, beastMotion, beastDuck, beastDecor, beastCap } from './beast.mjs';
import { beastTrack, writeTrack } from './beast-sound.mjs';
import { ASK_MSG, asks, spotAsk, spotCheck, spotPut, whySpot, WHY_STYLE, WHY_LAY, WHY_BRAIN, EASY_RULE, VAGUE_MSG, easyOk, vague, whyAsk, whyCheck, whyMark, whyMotion, whyRings, whyScore, whyText, whyTrack } from './why.mjs';
import { NEON_LAY, NEON_GRADE, neonAsk, neonCheck, neonDuck, neonFrame, neonGrade, neonMotion, neonScore, neonText, neonTighten, neonTrack } from './neon.mjs';
import MOTS, { bakeMots, motsPlain } from './mots.mjs';

export function captionFontDir(E) {
  if (E.s.channel === 'yt-asia') {
    const fonts = path.join(os.homedir(), 'Library', 'Fonts');
    if (fs.existsSync(fonts)) return fonts;
  }
  return process.env.FIELDNOTE_AI_FONT_DIR || FONT_DIR;
}
const FONT = process.env.FIELDNOTE_AI_FONT || FONT_NAME;
const W = 1080, H = 1920, VY = 470, VH = 970;   // 화면 틀: 경기 화면은 y=470 부터 1080x970
// 채널마다: 무엇을 하이라이트로 보는지(kind), 말투, 브랜드. 로고·핸들이 없으면 인트로·아웃트로는 글자만 넣어요.
// 경기 쇼츠 기본 길이 (작업판 길이 '알아서'): 30초, 25~35초 안
export const SPORT_LEN = 30;
// 경기 쇼츠 제목 훅 (조회 데이터: 잘 된 쇼츠 제목은 의문형 "여자들이 이렇게 한다고?" · 과장 주장형 "남자 99% 정리하는 여자 레슬러").
// 한 문장이 위 고정 제목 → 0~1초 인트로 글자 → 업로드 제목으로 그대로 이어져요 (제목으로 들어온 사람을 첫 1초에 잡게).
const HOOK_TITLE = `제목 훅 규칙 (경기 쇼츠): 설명형("레슬링의 꽃 / 그레코로만", "레전드의 정수") 금지. 의문형(예 "여자들이 이렇게 한다고?") 또는 과장 주장형(예 "남자 99% 정리하는 여자 레슬러")으로 쓴다. 남녀 대결·체급 차이·해외 레전드면 그 대비를 숫자나 한 단어로 앞에 세운다 (예 "60kg가 100kg를 던졌다?"). 영상에 실제로 나오는 장면만 약속한다.`;
const hookTitleOk = st => st.kind === 'sport' && !/TOP/.test(st.title || '');
// 썸네일 → 인트로 → 위 제목은 시청자가 이 순서로 읽는 한 이야기 (api 154)
const ONE_STORY = '시청자는 썸네일 → 인트로 문장 → 위 제목 순서로 읽는다. 셋이 같은 대상과 같은 핵심 단어 하나를 붙잡고 이어져야 한다: 썸네일이 궁금증을 걸고, 인트로가 그 말을 받아 키우고, 위 제목이 무엇을 보면 되는지 말한다. 중간에 다른 이야기로 바꾸지 않는다 (나쁜 예: "최강 압박" → "걸리면 죽습니다" → "가장 강한 남자들"). 똑같은 문장을 되풀이하지도 않는다.';
const SPORT = {
  kind: 'sport',
  pick: '한 번에 보이는 결정적 기술(들어 던지기, 테이크다운, 폴, 역전), 점수판이 크게 바뀌는 순간, 관중/중계가 터지는 순간',
  cut: `결정적 기술 하나를 중심으로 짠다. 결말 먼저 → 되감기 (클라이맥스 콜드오픈).
1) intro (후크, 1.5~3초): 0초 첫 프레임 = 가장 센 장면(넘기는·들어올리는 순간)의 한가운데. 몸이 공중에 떠 있거나 막 들리는 프레임에서 시작해 착지까지 보여 준다. 설명·셋업·악수·대기 장면은 여기 넣지 않고 뒤로 보낸다 (조회 데이터: 첫 5~7초에 셋업이 나오면 유지율이 100% → 60% 로 떨어졌다).
1-1) 그다음에 되감기: 그 순간이 나오기까지의 셋업(누가·체급 차이·상황)을 짧게.
2) 점수판/결과가 보이는 장면이 있으면 짧게 (role score, 1.5~3초)
3) 같은 기술을 슬로우로 다시: 동작을 2~3단계(예: 낮추기 / 허리 감기 / 넘기기)로 나눠 단계마다 컷 하나 (role slow, step 에 단계 이름). speed 는 0.15~0.5, 단계 하나가 출력에서 4~7초가 되게.
4) 기술 뒤 반응/세리머니가 있으면 원속도 (role after)
5) outro (후크, 2~4초): 다시 보고 싶게. 마지막 프레임이 intro 첫 프레임으로 이어지는 루프가 기본.
전체 출력 길이는 25~35초 (시청자는 길이와 상관없이 15~30초에서 나간다. 길게 끌지 않는다).
소재: 경기 영상이 본편이다 (남녀 대결·체급 차이·해외 레전드가 잘 된다). 직접 찍은 훈련 장면은 넣더라도 맨 끝 2~3초만 (훈련 영상이 본편인 쇼츠는 80% 넘게 넘겨졌다).`,
  roles: 'intro|score|slow|after|outro',
  who: '선수/팀/대회. 누가 어느 쪽인지는 싱글릿 글씨·색·점수판 이름 같은 화면 근거로만 정하고 근거를 괄호로 적어라. 확실하지 않으면 빈칸',
  check: '1차 컷의 who 와 moments 의 선수 구분(누가 누구를 넘겼는지, 누가 이겼는지)은 틀릴 수 있다. 조사 결과와 프레임(싱글릿 글씨·색)으로 다시 확인한다.',
  fx: '선수 이름표(type label)와 점수 팝업(type pop)은 쓰지 않는다.',
  caps: '- slow 컷에는 그 단계 이름을 "① ...", "② ...", "③ ..." 로 그 컷 구간에 정확히 맞춘다.',
  thumbL: '주인공의 결정적 액션 컷', thumbR: '관중/상대/코치의 리액션 컷 (얼굴 표정이 보여야 함)',
};
const TALK = {
  kind: 'talk',
  pick: '가장 논쟁적이거나 감정이 터지는 발언, 청중·상대 반응이 터지는 순간 (중계 자막을 꼭 보고 판단)',
  cut: `화자의 가장 강한 발언 하나를 중심으로 짠다. 모든 컷은 speed 1 (슬로우 없음).
1) intro (후크, 2~4초): 가장 센 한 마디가 나오는 순간. 맥락 설명 없이 바로.
2) main 컷 1~3개: 그 발언의 맥락과 핵심 논지. 문장 중간에서 끊지 마라 (중계 자막 시각으로 문장 경계를 확인).
3) 청중·상대 반응이 있으면 짧게 (role react, 1.5~3초)
4) outro (후크, 2~4초): 결론 한 마디, 또는 반박이 나오기 직전에서 끊기.
전체 출력 길이는 30~55초.`,
  roles: 'intro|main|react|outro',
  who: '화자 이름·직함·자리(토론회, 설교, 인터뷰 등). 화면 이름 자막이나 중계 자막 근거로만 적고 근거를 괄호로. 확실하지 않으면 빈칸',
  check: '1차 컷의 who 와 moments 는 틀릴 수 있다. 조사 결과와 화면 이름 자막·중계 자막으로 다시 확인한다.',
  fx: '인트로가 끝난 직후 화자 라벨 하나 (type label, k=이름, s=직함 · 자리). 점수·숫자 팝업(type pop)은 쓰지 않는다.',
  caps: '- 화자의 영어 발언은 뜻이 바뀌지 않게 한국어로 옮기고, 그 말이 나오는 시각에 맞춘다. 영상에 없는 말을 지어내지 마라.',
  thumbL: '화자가 가장 강한 표정·손짓을 하는 컷', thumbR: '청중/상대의 리액션 컷 (얼굴 표정이 보여야 함)',
};
const TALK_RULES = ['자막과 문장은 모두 한국어로만. 영어 문장을 그대로 두지 않는다.', '화자의 말을 옮길 때 누가 한 말인지 분명히 밝힌다.', '영상에 없는 발언을 지어내지 않는다.'];
export const AI_STYLES = {
  'yt-mat': { ...SPORT, genre: '레슬링', name: '만두귀 김대리', handle: '@만두귀김대리', logo: '브랜드/matstory_avatar.png', logoAlt: '브랜드/matstory_logo.png', watermark: ['만두귀', '김대리'],
    // 채널 애셋(프로필 구두·레슬링화 + 배너 MAT/STORY·빨간 막대): ~/Desktop/유투브/브랜드 의 투명 PNG, 없으면 예전처럼 글자·옛 로고로
    outroLine: '퇴근하고 매트 가는 30대가 매주 분석합니다', outroLineEn: 'A 30-something office worker breaks down wrestling every week',
    brand: { corner: '브랜드/matstory_corner.png', mascot: '브랜드/matstory_mascot.png', mark: '브랜드/matstory_mark.png', lockup: '브랜드/matstory_lockup.png', handle: '브랜드/matstory_handle.png', tape: 'D3242E', cream: 'F1EBDD', thumb: 'poster', tag: '퇴근 후 분석' }, yellow: 'FFD600', red: 'FF3B30', tone: '반말, 짧고 세게. 레슬링을 모르는 사람도 알아듣게. 위 제목 2줄 끝에 "ㄷㄷ" 가능.',
    // 화자: 채널이 아니라 퇴근하고 매트에 가는 30대 직장인 생활체육 레슬러 (MAT STORY | Wrestling Breakdowns After Work)
    voice: `이 채널은 방송·해설 채널이 아니라, 퇴근하고 매트에 가는 30대 직장인 생활체육 레슬러 한 사람이 운영한다 (20대 후반에 레슬링을 시작한 일반인, 주 5회 운동).
- 말투는 운동 끝나고 친구한테 영상 보여 주며 하는 말. 프로 해설자·뉴스 말투, "여러분", "오늘은 ~를 알아보겠습니다" 금지.
- 일반인 직장인 레슬러의 눈으로 본다: 프로 기술을 보며 "직장인은 이 각도 절대 안 나옴", "퇴근하고 이거 따라 하면 허리 나감", "스파링에서 이거 당하면 진짜 아무것도 못 함" 처럼 내 몸·내 체육관 기준으로 비교한다.
- 피곤하지만 레슬링이 좋아서 하는 사람의 솔직한 감탄과 자조 섞인 유머 (예: "내일 출근인데...", "월요일 무릎 각"). 한 쇼츠에 한두 번만, 억지로 넣지 않는다.
- 30대 아재 감성이 이 채널의 정체성이다: 몸이 예전 같지 않은 걸 아는 사람의 자조("이제 이거 하면 이틀 앓음", "20대 때 나였으면 했다"), 가끔 아재개그 한 줄, 젊은 선수 보고 감탄하는 삼촌 시선. 그렇다고 꼰대처럼 훈계하지 않는다.
- 가르치려 들지 않고 같이 보는 사람처럼. 선수는 존중한다.
- 내 경험처럼 쓰는 말은 직장인 레슬러라면 누구나 겪는 수준까지만. 대회 성적·숫자·특정 일화는 지어내지 않는다.
- 페르소나는 영상 소재가 아니라 덧입히는 층이다: 경기 영상 위에 이 사람의 한 줄 코멘트 하나(예: "직접 해보면 이게 진짜 어려운 이유") + 아웃트로 한 줄("퇴근하고 매트 가는 30대가 매주 분석합니다") 정도만. 화면의 주인공은 경기 속 선수다.
- 영어로 쓸 때도 같은 사람: "a tired 30-something office worker who wrestles after work". e.g. "Tried this after work. My back said no.", "Pros make it look easy. Monday me can't."` },
  'yt-christian': { ...TALK, genre: '기독교 해설', name: '', handle: '', logo: '브랜드/christian_logo.png', watermark: null, yellow: '3DE0C0', red: 'FFFFFF', cta: '0E1B33', rules: TALK_RULES,
    tone: '존댓말, 차분하지만 단호하게. 성경과 교리는 쉬운 말로. 이단성 주장에는 날카롭게, 교단의 공식 판단과 의견은 나눠서. 사람을 조롱하지 않는다.' },
  'yt-politics': { ...TALK, genre: '보수·기독교 가치 관점의 정치·이민 시사 해설', name: '', handle: '', logo: '브랜드/politics_logo.png', watermark: ['FIELD', 'NOTE'], yellow: 'FFD400', red: 'FF3B30', rules: TALK_RULES,
    tone: '존댓말, 짧고 단단하게. 사실, 추정("~로 알려져 있어요"), 의견("제 생각엔")을 나눠서. 사람을 조롱하지 않는다.' },
};
// MAT STORY 브랜드 틀 4개 (스타일 선택 단계에서 고름, 시안 ~/Desktop/유투브/브랜드/영상아이덴티티/스타일시안/스타일시안_v2.html).
// lay = 화면 틀, skin = 그리는 모양 (breakdown 필름룸 · noway 풀스크린 · reacts 노트 · rank 출근부), ring = 동그라미 색 (시리즈 색). 한 화면 2색 + Impact(영어) 크게.
// yt-breakdown · yt-wordpop 은 예전 영상용 별칭 (각각 BREAKDOWN · NO WAY 와 같아요).
const MAT = AI_STYLES['yt-mat'];
const PT = '(type ring 은 x,y = 프레임 시트에서 본 그 부위의 위치, 0=왼쪽/위 1=오른쪽/아래)';
Object.assign(AI_STYLES, {
  'yt-replay': { ...MAT, lay: 'full', skin: 'noway', ring: 'FFD600', glow: true,
    fx: `결정적 순간에 링 하나 (type ring, x, y) ${PT}. 라벨·팝업은 쓰지 않는다. 깔끔하게.`,
    caps: '- 자막은 짧고 세게: 믿기 힘든 장면에 대한 한마디 (예: "그냥 들어 버림", "이게 된다고?"). 한 줄 10자 안팎. 가장 센 단어 하나는 [[단어]] 로 감싸면 노랗게 강조돼요.' },
  'yt-breakdown': { ...MAT, lay: 'full', explain: true, ring: 'FFFFFF', glow: true,
    fx: `슬로우 단계마다 그 단계의 핵심 부위(손·발·허리·머리)에 링 하나 (type ring, x, y) ${PT}, 필요하면 화살표 (type arrow, x, y = 화살표 끝이 가리킬 곳). 선수 이름표(type label)는 쓰지 않는다.`,
    caps: '- 해설자처럼 기술을 풀어 준다. slow 컷마다 "① ...", "② ...", "③ ..." 로 그 단계에서 무엇을 보는지 정확히 짚는다.' },
  'yt-top5': { ...MAT, lay: 'rank', skin: 'rank', ring: 'EE1F21',
    title: '위 제목: l1 = "TOP 3" 처럼 순위 개수 (ranks 개수와 같게), l2 = 주제 키워드 (예: 들어 던지기). 각 10자 이내.',
    extra: 'ranks: 인트로·아웃트로를 뺀 컷들로 순위 목록을 만든다. 큰 숫자부터 1위 순서로 나오게 [[시작, 끝, "순위 이름(12자 이내)"]], 2~5개, 시각은 그 장면이 나오는 구간.',
    extraJson: ',"ranks":[[시작,끝,"이름"]]',
    fx: '팝업·라벨은 쓰지 않는다 (순위 목록이 대신해요). 기술 동그라미만 넣는다.',
    caps: '- 자막은 화면 아래에 짧게. 순위가 바뀌는 순간 "3위: ..." 처럼 순위를 말해 준다.' },
  'yt-wordpop': { ...MAT, lay: 'full', words: true,
    fx: `때리는 순간·넘기는 순간마다 화살표 (type arrow, x, y = 화살표 끝이 가리킬 곳) 또는 링 (type ring, x, y) ${PT}. 3~6개.`,
    caps: '- 자막은 한 단어씩 화면 가운데 튀어나와요. 한 자막은 짧은 말(2~5단어), 쉬운 말로 계속 이어지게 말하듯 쓴다.' },
  'yt-post': { ...MAT, lay: 'post', skin: 'reacts', ring: '2F6BFF',
    title: '위 제목: 검은 굵은 글씨 2줄 (l1, l2 각 14자 이내). 이것이 인트로 후크다. 예: "외국인들도 충격받는 / 심권호의 레전드 기술".',
    extra: 'note: 영상 아래 카드에 채널이 남기는 한마디 (20자 이내, 시청자인 척하지 말고 채널 말투로. 예: "이 속도가 진짜 말이 안 됨").',
    extraJson: ',"note":""',
    fx: '라벨·팝업은 쓰지 않는다. 기술 동그라미만 넣는다.',
    caps: '- 자막은 영상 안 아래쪽에 짧게 (예: "(순식간에 뒤집힘)"). 괄호 감탄도 좋다. 강조 단어는 [[단어]] 로 감싸면 파랗게.' },
});
// 여자 레슬러 틀 2개 (12/12): NO WAY 풀스크린 뼈대에 색·도장·자막 모양·말투만 달라요. 외모·몸매 평가는 어느 쪽이든 금지 (실력과 분위기만)
const FEM = '- 주인공은 여자 레슬러다. 외모·몸매·옷차림 평가, "여자치고" 같은 비교는 절대 쓰지 않는다. 실력·기술·표정·분위기만 말한다.';
Object.assign(AI_STYLES, {
  'yt-queen': { ...MAT, lay: 'full', skin: 'queen', ring: 'E8B53A', glow: true, yellow: 'E8B53A', grade: 'eq=contrast=1.12:saturation=0.82:brightness=-0.03',
    title: '위 제목 2줄 (l1, l2 각 10자 이내, 영어면 대문자): 압도적인 한 사람을 소개하는 말. 예: "매트의 여왕" / "[[아무도]] 못 버틴다". 가장 센 단어 하나는 [[단어]] 로 감싸면 금색.',
    fx: `선수 이름표(type label)는 쓰지 않는다. 가장 압도적인 순간에 링 하나 (type ring, x, y) ${PT}.`,
    caps: `- 패왕 톤: 짧고 낮고 단단하게. 상대를 압도하는 장면을 담담하게 선언하듯 (예: "그냥 지배함", "[[3초]]면 끝", "이게 여왕의 레슬링"). 한 줄 10자 안팎. 가장 센 단어 하나는 [[단어]] 로 감싸면 금색.\n${FEM}` },
  'yt-girl': { ...MAT, lay: 'full', skin: 'girl', ring: 'FF5FA2', glow: true, yellow: 'FF5FA2', grade: 'eq=saturation=1.12:brightness=0.03:gamma=1.04',
    title: '위 제목 2줄 (l1, l2 각 10자 이내): 귀엽고 밝은 첫인상 + 실력 반전. 예: "웃으면서 들어옴" / "근데 [[실력]]이 미침". 반전 단어 하나는 [[단어]] 로 감싸면 핑크.',
    fx: `선수 이름표(type label)는 쓰지 않는다. 반전이 터지는 순간에 링 하나 (type ring, x, y) ${PT}.`,
    caps: `- 소녀 톤: 밝고 다정하게, 끝에 반전 (예: "표정은 해맑은데", "기술은 [[무자비]]", "웃으면서 넘김 ㅋㅋ"). 한 줄 12자 안팎. 반전 단어 하나는 [[단어]] 로 감싸면 핑크.\n${FEM}` },
});
// 💀 BEAST MODE (12/16): '개빡세다·개멋지다' 느낌. NO WAY 뼈대. 2027-01-01 부터 익스트림 스포츠(액션캠) 느낌: 밝고 쨍한 화면·어안 쾅·휙 전환·REC 표시
Object.assign(AI_STYLES, {
  'yt-beast': { ...MAT, lay: 'full', skin: 'beast', cut: MAT.cut + `\nBEAST MODE 추가 규칙 (위 규칙보다 우선): 목표는 경외감이다. 보는 사람이 "헐..?" 하고 말을 잃어야 한다. 기술 하나에 다 건다.
- 순서: ① 맛보기: 던져져 매트에 꽂히는 순간까지 (0.8~1.2초) ② 숨죽임: 눈빛·얼굴 클로즈업·눈싸움·맞잡고 버티기 (2~4초, 말 없는 장면) ③ 들어 올림: 허리를 감고 드는 동작, speed 0.4~0.5, 출력 2~3초, tag MONEY ④ 꽂힘: ③에 바로 이어서 speed 1, 매트에 닿고 나서 0.3초까지, tag MONEY ⑤ 여운: 바로 이어서 누워 있거나 멎은 순간 speed 0.25~0.4, 출력 1~1.5초 ⑥ 다시 보기: 같은 순간을 speed 0.2~0.3 으로 2.5~3.5초, tag MONEY ⑦ 또, 또, 또: 서로 다른 던지기·제압이 원본에 있으면 0.8~1.2초씩 3~4개, 갈수록 센 것 (가장 무겁거나 높이 뜨는 것을 맨 끝에), tag MONEY ⑧ 마지막: 이긴 사람의 뒷모습·눈빛·선 자세 1.5~2.5초, tag REACT.
- 닿기 전에 자르지 않는다. 꽂히는 컷은 반드시 몸이 매트에 닿고 0.3초 뒤까지 넣는다.
- 몸이 매트에 닿는 컷에는 "hit": 닿는 순간의 원본 초(소수 둘째 자리까지)를 함께 적는다. 안 보이면 쓰지 않는다.
- 던지기를 넣었으면 꽂히는 순간까지 보여 준다. 고른 구간 안에서 꽂히지 않으면 그 던지기는 빼고 다른 던지기를 쓴다. 맞잡기만 하는 컷은 MONEY·PUNCH 로 쓰지 않는다.
- 마지막 컷은 이긴 사람이 화면 가운데에 크게 있는 장면만. 카메라가 사람을 놓치는 장면은 쓰지 않는다.
- 상관없는 사람의 얼굴이나 설명 장면은 넣지 않는다.`, ring: 'FF2A1F', glow: true, yellow: 'FF2A1F', grade: BEAST_GRADE,
    title: '위 제목 2줄 (l1, l2 각 8자 이내, 영어면 대문자): 눈에 보이는 사실 하나를 짧고 무겁게 잘라 말한다. 물음표·기술 이름·설명 금지, 동사는 뽑는다·꽂는다·날아간다처럼 센 것. 예: "130kg을" / "[[뽑는다]]", "사람이" / "[[날아간다]]". 숫자(무게·시간·점수)는 확인된 것만 쓴다. 가장 센 단어 하나는 [[단어]] 로 감싸면 빨강.',
    fx: `가장 무자비한 순간(들어 올림·메치기·제압)에 링 하나 (type ring, x, y) ${PT}. 라벨·팝업은 쓰지 않는다.`,
    caps: '- BEAST 톤: 말이 거의 없다. 전체 4~7줄, 한 줄 1~6자, 보는 사람이 저절로 뱉는 말. 숨죽임 구간: 하나만, 조용히 ("숨 참아", "딱 한 번"), [[ ]] 없이. 들어 올릴 때: 비우거나 "든다..?" 하나. 꽂히는 순간에는 자막을 넣지 않는다(화면이 말한다). 꽂히고 0.4초 뒤 여운: "헐..?" 하나, [[ ]] 없이. 느린 다시 보기: "[[미쳤다]]" 처럼 1~4자 한 방. 다른 던지기가 이어지면 꽂히는 순간마다 "또", "[[또]]". 마지막 장면: 말을 잃은 한 줄 ("이게 사람이야?"). 설명·ㅋㅋ·귀여운 말·이모지·존댓말 금지. 가장 센 단어 하나는 [[단어]] 로 감싸면 빨강. 욕설·비하 금지.' },
  // ❓ 왜? 해설 (1/2, 제로브레인 쇼츠 분석): 충격 사실 → 왜? → 이유 → 한 방. 규칙과 그리는 법은 why.mjs
  'yt-why': { ...MAT, ...WHY_STYLE },
  // 🌈 네온 라인업 (1/1, 레퍼런스 쇼츠 qvbhEQmI60M): 선수·기술을 한 마디에 하나씩 소개. 그리는 법은 neon.mjs
  'yt-neon': { ...MAT, lay: 'neon', skin: 'neon', multi: true, roles: 'intro|person|outro', ring: '39FF14', glow: true, yellow: '39FF14', grade: NEON_GRADE,
    pick: '서로 다른 선수(또는 서로 다른 기술)가 크게 잘 보이는 장면 5~8개. 몸이 들리거나 꺾인 순간, 정면 얼굴·선 자세처럼 그대로 멈춰도 사진이 되는 장면. 같은 선수·같은 장면 두 번 금지. 점수판·이름 자막으로 누구인지 확인되는 장면을 먼저',
    cut: `네온 라인업: 여는 장면 하나 뒤에 선수(또는 기술)를 한 컷에 하나씩 소개한다. 편집기가 컷마다 1초 움직인 뒤 화면을 멈추고 이름판을 띄운다.
- 첫 컷: role intro, 3.4초. 여러 사람이나 경기장이 보이거나 가장 큰 동작이 나오는 장면. 이 위에 여는 말이 나온다.
- 나머지 컷: 한 컷 = 한 사람(또는 한 기술), speed 1, 2.7초. role person, 마지막 컷만 role outro. 모두 5~8개. 갈수록 세게, 가장 센 장면을 맨 끝에.
- 첫 컷을 뺀 컷마다 "hit": 화면을 멈출 원본 초(소수 둘째 자리). 동작이 가장 크고 사람이 가리지 않고 또렷한 순간. hit 는 그 컷의 a 보다 1초 이상 뒤, 장면이 바뀌기 전이어야 한다. "at":[x,y] 도 함께: hit 순간 소개할 선수 몸 한가운데 위치 (프레임 시트 칸 안에서 0=왼쪽/위, 1=오른쪽/아래). 심판·관중이 아니라 선수.
- 슬로우·다시 보기·설명 장면은 쓰지 않는다.
전체 출력 길이는 17~25초.`,
    title: '제목 2줄 (l1, l2 각 14자 이내): 무엇을 모아 소개하는 영상인지. 예 "매트 위의" / "[[괴물들]]". 가장 센 단어 하나는 [[단어]].',
    fx: '아무것도 쓰지 않는다. fx 는 빈 배열 [] 로 둔다.',
    caps: '- 여는 말: 두 줄, 줄마다 14자 이내. 첫 줄은 소개말, 둘째 줄은 가장 센 말 (예: "세계 최고의\\n[[괴물들의 무대]]"). 단어가 하나씩 켜진다.\n- 이름판: 두 줄. 첫 줄은 작은 글씨로 체급·대회·별명 (20자 이내), 둘째 줄은 크게 선수 이름 (16자 이내). 이름을 확인하지 못했으면 둘째 줄에 화면에 보이는 기술 이름을 쓰고 첫 줄에는 그 기술을 한마디로 쓴다. 확인되지 않은 이름·기록은 절대 쓰지 않는다.\n- 설명·질문·감탄·이모지·구독 말은 쓰지 않는다.' },
});
// 💬 수다 리액션 틀 (12/22, 내장 레퍼런스 32BtVOUel_U 의 바탕): 캠터리 흐름. 검은 바탕 + 둥근 영상 카드 + 위 제목 2줄(흰 + 노랑) + 아래 MAT STORY 한 줄.
// 자막은 핵심어가 박자마다 한 줄씩 쌓이고(괄호 한마디 + [L]/[R]/[C] 자리), ■ 는 카드 암전 펀치라인, 끝에 ㅋㅋㅋ 웃음 꼬리(TALK_TAIL초)가 자동으로 붙어요. 고르는 판에는 안 나오고 레퍼런스로만 써요.
const TALK_CUT = `이 스타일은 대화·수다 영상용이다 (캠터리 흐름). 위·아래 기본 규칙의 기술·슬로우·되감기·MONEY, "hook 은 뒤쪽 장면을 앞으로" 는 적용하지 않는다. 컷은 원본 시간순, 모두 speed 1.
흐름 (완성 길이 비율): ① 깔기 0~45% = 한 사람의 주장·자랑 (한 박자 = 한 컷 2~4초) → ② 받기 ~65% = 다른 사람이 받아침 또는 칭찬을 받음 → ③ 찌르기 ~72% = 슬쩍 한마디·반전 (다른 장면 컷어웨이 허용) → ④ 당한 쪽 반응 ~87% (두 번째 사람이 있으면, "?!" 로 끝나는 말) → ⑤ 암전 펀치 87~100% (약 3초, 제일 웃긴 대사가 나오는 구간. 이 컷이 마지막 outro, 소리가 중요).
ㅋㅋㅋ 웃음 꼬리는 실행기가 끝에 자동으로 붙이므로 컷으로 만들지 않는다. 첫 컷(intro)은 ① 의 첫 말.`;
const TALK_CAPS = `- 캠터리 자막 = 말 그대로 옮기지 않고 **핵심어 압축** (한 줄 2~6글자 안팎, 많아도 10자, 한 박자 최대 3줄). 뜻·말한 사람이 바뀌면 안 되고, 없는 말은 지어내지 않는다.
- 한 박자 = 한 컷 (2~5초). 컷이 2초보다 짧으면 같은 말이 이어지는 컷 2~3개를 한 박자로 묶고 괄호·자리를 그대로 둔다. 그 말이 실제로 나오는 순간에 한 줄씩 **쌓는다**: 자막마다 지금까지 쌓인 전체를 쓴다. 예: [0.2,3.6,"[LT] (수지쌤 평가 들어감) 기초 체력"], [3.6,4.9,"[LT] (수지쌤 평가 들어감) 기초 체력\\n[[~서보라 했더니]]"]. 같은 박자는 괄호를 똑같이 쓰고, 다음 박자는 괄호를 새로 쓴다. 자막끼리 시간이 겹치지 않게.
- 자막 맨 앞에 자리 태그 두 글자: 좌우 L 왼쪽·R 오른쪽·C 가운데 + 위아래 T 위·B 아래. 예 [LT] [RB]. **얼굴·입을 절대 가리지 않는 빈자리**에 놓는다: 얼굴이 오른쪽이면 [LT] 나 [LB], 왼쪽이면 [RB]. 한 박자 안에서는 자리를 바꾸지 않고, 박자가 바뀌면 자리도 옮겨 다닌다 (같은 자리 3박자 연속 금지). 머리 위나 옆에 빈 벽이 있으면 1~2줄 박자는 위(T)를 먼저 쓴다: 전체 박자의 1/3 이상은 T. 얼굴이 카드 맨 위까지 차서 정말 자리가 없을 때만 예외. 3줄 쌓이는 박자는 얼굴에 닿지 않는지 특히 확인한다.
- 괄호 편집자 한마디 "(…)" 를 박자마다 붙인다 (4~10자. 예: "철강왕 내구성ㅋ", "남들은 다 퍼짐ㅋ", "국대 유일 기록!", "꾸준함의 비결", "슬쩍 눈빛 발사ㅋ"). 지금 말·표정에 딱 붙는 드립이나 요약으로. 모두 ㅋ 로 끝내지 말고 절반쯤만. 바로 아래 자막 줄과 같은 말을 되풀이하지 않는다. 화면에 안 보이는 표정·웃음·행동은 쓰지 않는다.
- 색: 한 박자에 흰색과 색 줄을 섞는다. 센 단어 [[노랑]](밑줄이 같이 그어진다), 이어지는 말 [[~민트]], 나쁜 일·펀치 [[!빨강]](밑줄). 색은 줄 전체에 건다. 첫 줄부터 센 단어면 첫 줄이 노랑·빨강이어도 된다. 예: "[[지옥주간]]\\n하루도", "다 하루\\n[[!아웃됨]]", "대표팀서\\n[[수술 0회]]\\n[[~저뿐임]]", "남들 쉴\\n[[~온전하게]]\\n[[꾸준히!]]".
- 줄은 말을 토막 낸 짧은 핵심어다. ! 와 ?! 는 정말 외치거나 따질 때만 (영상 전체에서 3~4번). 줄마다 붙이지 않는다.
- ⑤ 암전 펀치: 자막 맨 앞에 ■ (예: "■ (국대 피셜ㅋㅋ) 아 크로스핏은 못 하겠다…", 다음 "■ (국대 피셜ㅋㅋ) 아 크로스핏은 못 하겠다…\\n[[!그냥 레슬링 하겠습니다!!]]"). 그 동안 화면은 검고 작은 글씨만, 소리는 계속. 핵심 대사를 2줄로 다시 보여 주고 둘째 줄은 빨강. 영상 전체에서 한 박자만, 87% 이후에 시작해서 영상 끝까지 (약 3초).
- "ㅋㅋㅋ" 웃음 꼬리는 실행기가 영상 뒤에 자동으로 붙이므로 자막으로 쓰지 않는다. 마지막 자막은 ■ 펀치. 대신 laugh 칸에 웃음 꼬리 위에 붙일 괄호 한마디를 적는다 (괄호 없이 4~10자, 예 "스튜디오 초토화ㅋ"). 단 화면에 실제로 웃는 모습이 없으면 웃었다고 쓰지 말고 말 내용으로 쓴다.`;
const TALK_TITLE = '위 제목: 2줄 (l1, l2 각 16자 이내, 흰 줄 + 초록 줄). 떡밥 질문 모양으로, l2 는 "…한 말ㅋㅋ"처럼 ㅋㅋ 로 끝낸다. 제목의 답은 끝의 암전 펀치에서만 나온다 (제목에 답을 말하지 않는다). 예: "코치가 극찬한 레슬링 국대가" / "크로스핏 끝나고 한 말ㅋㅋ". 레퍼런스 문장은 베끼지 않는다.';
// 재미 기준 (12/24 Daniel: "말을 재미있게 표현하고 사람들이 흡입있게"). 에피소드에 저장된 스타일(refStyle)과 상관없이 자막을 쓸 때마다 붙여요
const TALK_FUN = `- **재미가 먼저다.** 받아쓰기가 아니라 예능 편집자가 다는 자막이다. 소리를 꺼도 웃기고 다음 줄이 궁금해야 한다.
  · 박자마다 "깔기 → 뒤집기": 흰 첫 줄은 궁금하게 끊고("안 하는 이유", "메달리스트한텐"), 색 줄에서 터뜨린다("[[!죽을까 봐]]", "[[!절대 안 됨]]"). 답을 첫 줄에 다 주지 않는다.
  · 맹물 줄 금지: "안 되지", "하자고 했는데", "그래서", "UFC 선수"처럼 빼도 뜻이 안 바뀌는 줄, 앞 줄을 다른 말로 되풀이하는 줄은 쓰지 않는다. 쓸 말이 없으면 2줄에서 끝낸다. 말하는 사람의 센 단어·사투리·속어는 순하게 바꾸지 말고 그대로 살린다(욕설 제외).
  · 괄호 한마디는 요약·정보가 아니라 옆에서 보는 편집자의 속마음이다: 과장된 별명, 상황 비유, 태연한 딴지 (예 "철강왕 내구성ㅋ", "광대 승천ㅋ", "국대 무릎 꿇음ㅋ"). 박자마다 다른 종류로 쓰고, "일단 인정부터", "결론", "선언" 같은 설명 제목은 쓰지 않는다. 상대 선수를 깎아내리거나 화면에 없는 행동을 지어내지 않는다.
  · 첫 자막은 넘기려던 손이 멈출 만큼 센 말. 같은 펀치 문구를 두 번 쓰지 않는다. ■ 펀치가 영상 전체에서 제일 세야 한다.`;
// 💬 토크 티키타카 (12/30 Daniel "김민석 편이랑 비슷하게 묶어줘. 말 많을 때, 토크할 때", 레퍼런스 40bZ2B6srcs): 수다 리액션과 같은 카드 틀(skin talk)에 tiki 표시만 더한 형제 스타일.
// 다른 점: 기울인 제목(둘째 줄 노랑, 반전을 먼저 말함) · 실제 말 그대로 짧게, 묻고 받는 말이 계단처럼 대각선 · 강조 줄 = 기울인 흰 글자 + 색 번짐 + 흰 밑줄 · 암전은 중간의 되묻는 말에 크게
const TIKI_CUT = `이 스타일은 두 사람 이상이 묻고 답하는 토크 영상용이다. 위·아래 기본 규칙의 기술·슬로우·되감기·MONEY, "hook 은 뒤쪽 장면을 앞으로" 는 적용하지 않는다. 컷은 원본 시간순, 모두 speed 1.
흐름: 첫 컷(intro)은 인사·설명 없이 사건이 되는 말 한마디부터 → 묻고 답하기를 짧게 주고받기 (한 컷 1~3초, 말하는 사람 얼굴로 바로 넘김) → 되묻거나 어이없어하는 순간 → 이유가 밝혀짐 → 마지막 한마디(outro)에서 뚝 끝낸다. 말 사이 빈 곳과 군말은 잘라 숨 돌릴 틈이 없게 한다. 단 어이없어서 말이 막힌 표정은 0.5~1초 남긴다.
ㅋㅋㅋ 웃음 꼬리는 실행기가 끝에 자동으로 붙이므로 컷으로 만들지 않는다.`;
const TIKI_CAPS = `- 토크 티키타카 자막 = **실제로 한 말 그대로 짧게 끊어서** (한 줄 2~9글자, 많아도 13자). 요약하거나 새로 지어내지 않는다. "어", "그" 같은 군말과 되풀이만 뺀다. 한 자막 최대 3줄.
- **주고받기가 한 묶음이다**: 묻는 말이 첫 줄, 받는 말이 다음 줄. 받는 말이 나오는 순간 첫 줄은 그대로 두고 둘째 줄을 **쌓는다** (자막마다 지금까지 쌓인 전체를 쓴다). 예: [0.2,1.6,"[CB] 몇 킬로 빼요?"], [1.6,2.8,"[CB] 몇 킬로 빼요?\n[[~하루에 7킬로]]"]. 줄은 실행기가 왼쪽 위에서 오른쪽 아래로 계단처럼 놓는다. 한 사람이 길게 말하면 말을 토막 내 같은 방식으로 쌓는다. 주고받기가 끝나면 새 자막으로 비우고 다시 시작한다.
- 자막 맨 앞에 자리 태그: [CB] 아래(기본) · [CT] 위. 얼굴·입을 가리지 않는 쪽. 위(T)는 2줄까지만.
- 색 줄은 두세 자막에 한 줄만: 답·자랑·좋은 말 [[~초록]], 놀람·따짐·나쁜 일 [[!분홍]], 맞장구·비꼼 [[노랑]]. 색은 줄 전체에 건다. 보통 말은 흰 줄 그대로 둔다.
- ■ 암전: 어이없어서 **되묻는 말**이나 핵심 한마디에서 화면을 까맣게 하고 글자만 크게 (소리는 계속). 자막 맨 앞에 ■ (예: "■ [[~하루에 7킬로를]]", 다음 "■ [[~하루에 7킬로를]]\n[[!뺀다고요?]]"). 영상 가운데쯤 1번, 많아도 2번, 한 번에 1~2초.
- 괄호 편집자 한마디는 쓰지 않는다. 물음표·느낌표는 실제로 묻거나 외친 줄에만.
- "ㅋㅋㅋ" 웃음 꼬리는 자동이다. laugh 칸에 그 위에 붙일 괄호 한마디(괄호 없이 4~10자)를 적는다. 화면에 웃는 모습이 없으면 말 내용으로 쓴다.`;
const TIKI_TITLE = '위 제목: 2줄 (l1, l2 각 14자 이내, 흰 줄 + 노란 줄). l1 = 무슨 일이 있었는지, l2 = 그런데 앞뒤가 안 맞는 반전을 "근데 …ㅋㅋ" 로 먼저 말해 버린다 ("어쩌다가?" 가 궁금해서 보게). 영상에서 실제로 나온 내용만. 예: "하루에 7킬로 뺀 선수" / "근데 시합은 다음 날ㅋㅋ". 레퍼런스 문장은 베끼지 않는다.';
const TIKI_FUN = `- **대화의 재미가 먼저다.** 편집자가 끼어들지 않고, 두 사람이 주고받는 박자만으로 웃긴다.
  · 첫 자막은 넘기려던 손이 멈출 만큼 센 말. 앞 설명 없이 바로 시작한다.
  · 묻는 줄에서 궁금하게 끊고, 받는 줄에서 터뜨린다. 답을 묻는 줄보다 먼저 띄우지 않는다.
  · 센 단어·사투리·속어는 그대로 살린다(욕설 제외). 빼도 뜻이 안 바뀌는 말은 줄로 만들지 않는다. 사람을 깎아내리지 않는다.`;
AI_STYLES['yt-talk'] = { ...MAT, lay: 'card', skin: 'talk', ring: 'FFE600', glow: false, yellow: 'FFE600', red: 'FF3B30', hideMark: true, grade: 'eq=saturation=1.06:contrast=1.04',
  cut: TALK_CUT, caps: TALK_CAPS, title: TALK_TITLE, fx: '동그라미·라벨·팝업·줌·효과음을 쓰지 않는다 (fx 는 빈 배열).' };
// 선수 소개 틀 (12/12): 한 선수를 소개하는 쇼츠. 처음에 크림 인사기록카드(PLAYER FILE)가 뜨고, 장면마다 MOVE 01·02 기술 이름표, 끝에 빨간 SCOUTED 도장.
// MAT STORY 직장인 정체성: 선수를 신입 사원 인사카드처럼 소개해요. 카드 내용은 조사로 확인된 것만 (모르면 빈칸).
Object.assign(AI_STYLES, {
  'yt-player': { ...MAT, lay: 'full', skin: 'file', ring: '19D3A2', glow: true, yellow: '19D3A2',
    title: '위 제목 2줄 (l1, l2 각 12자 이내): 이 선수가 왜 볼 만한지 한 줄 후크. l1 = 누구 (예 "17살에 세계 1위"), l2 = 반전·질문 (예 "[[왜]] 아무도 못 이길까"). 이름은 카드에 따로 나오니 반복하지 않아도 된다. 가장 센 단어 하나는 [[단어]] 로 감싸면 민트색.',
    extra: `player: 인사기록카드. name = 선수 이름 (한글 표기, 8자 이내), en = 영문 이름 (대문자, 20자 이내), from = 국가 · 체급 (예 "러시아 · 자유형 65kg"), sig = 주특기 기술 (10자 이내), best = 대표 성적 한 줄 (예 "2023 세계선수권 금", 18자 이내), line = 한 줄 평 (채널 말투, 16자 이내 예 "직장인 눈엔 반칙 수준"). 조사(research.md)에서 B등급 이상으로 확인된 것만 쓰고, 확인 못 한 칸은 "" 로 비운다. 지어내지 않는다.
- moves: 인트로·아웃트로를 뺀 컷마다 그 장면의 기술 이름 [[시작, 끝, "기술 이름(10자 이내)"]], 2~5개, 시간 순서. 화면 아래 MOVE 01, 02 … 로 나와요.`,
    extraJson: ',"player":{"name":"","en":"","from":"","sig":"","best":"","line":""},"moves":[[시작,끝,"기술"]]',
    fx: `라벨·팝업은 쓰지 않는다 (인사카드가 대신해요). 그 선수의 주특기가 터지는 순간에 링 하나 (type ring, x, y) ${PT}.`,
    caps: '- 선수 소개 톤: 같이 경기 보는 직장인 레슬러가 친구한테 "이 사람 진짜 봐야 돼" 하듯. 장면마다 그 선수만의 무기를 한마디로 (예: "이 선수 [[손목]]부터 잡음", "3초면 뒤로 감"). 한 줄 10자 안팎. 가장 센 단어 하나는 [[단어]] 로 감싸면 민트색. 확인 안 된 성적·나이는 말하지 않는다.' },
});
// 예전에 쓰던 틀 6개 (MAT STORY 브랜드 틀 전 모양 그대로 · skin 없음). 12/12 사용자가 다시 쓰고 싶어 해서 브랜드 틀과 같이 고를 수 있게 둬요 (id 끝 -c)
Object.assign(AI_STYLES, {
  'yt-mat-c': { ...MAT },
  'yt-replay-c': { ...MAT, lay: 'full', ring: 'FFFFFF', glow: true, fx: AI_STYLES['yt-replay'].fx,
    caps: '- 자막은 짧은 말풍선처럼: 선수·코치·중계가 할 법한 한마디 또는 짧은 상황 설명 (예: "준비됐어?", "끝났다"). 한 줄 10자 안팎.' },
  'yt-breakdown-c': { ...AI_STYLES['yt-breakdown'] },
  'yt-top5-c': { ...AI_STYLES['yt-top5'], skin: undefined, ring: undefined },
  'yt-wordpop-c': { ...AI_STYLES['yt-wordpop'] },
  'yt-post-c': { ...AI_STYLES['yt-post'], skin: undefined, ring: undefined, white: true,
    caps: '- 자막은 영상 안 아래쪽에 노란 글씨로 짧게 (예: "(순식간에 뒤집힘)"). 괄호 감탄도 좋다.' },
});
for (const k of ['yt-top5-c', 'yt-post-c']) for (const f of ['skin', 'ring']) delete AI_STYLES[k][f];
Object.assign(AI_STYLES['yt-mat'], { skin: 'breakdown', gray: true, ring: 'D3242E' });   // 기본 = BREAKDOWN 필름룸 (흑백 + 빨강)
AI_STYLES['yt-breakdown'] = { ...AI_STYLES['yt-mat'] };
AI_STYLES['yt-wordpop'] = { ...AI_STYLES['yt-replay'] };
// Youtube-Asia wrestling (@asianwrestlingfilm) 채널 캐릭터·브랜드 애셋 (먹 111111 · 초록 2ED47A · 크림 F4F1EA)
export const ASIA_BRAND = {
  en: true,
  name: 'ASIAN WRESTLING', handle: '@asianwrestlingfilm',
  logo: '브랜드/asianwrestling_avatar.png', logoAlt: '브랜드/asianwrestling_avatar.png',
  watermark: ['ASIAN', 'WRESTLING'],
  outroLine: 'SUBSCRIBE = HELP ME QUIT', outroLineEn: 'SUBSCRIBE = HELP ME QUIT',
  brand: {
    corner: '브랜드/asianwrestling_corner.png',
    mascot: '브랜드/asianwrestling_mascot.png',
    cutout: '브랜드/asianwrestling_mascot_cutout.png',
    mark: '브랜드/asianwrestling_mark.png',
    lockup: '브랜드/asianwrestling_lockup.png',
    handle: '브랜드/asianwrestling_handle.png',
    tape: '2ED47A', cream: 'F4F1EA', tapeText: '111111',
    thumb: 'poster', tag: 'ROAD TO SPARRING KHABIB',
  },
};
// ASIAN WRESTLING 영어 채널 기본 틀 (12/18, 영어권 조사): 제목 띠·큰 자막·도장 없이 경기 화면을 꽉 채우고, 작은 라벨만 (왼쪽 위 대회 한 줄, 기술 이름 초록 상자, 점수).
// 이야기는 캡션·제목이 맡아요. 색은 먹·초록·크림 3색. 인트로·아웃트로 캐릭터는 @asianwrestlingfilm.
AI_STYLES['yt-asia'] = { ...MAT, ...ASIA_BRAND, lay: 'full', skin: 'clean', name: '', watermark: null, glow: false, gray: false, grade: 'eq=saturation=0.8:contrast=1.05',
  yellow: '2ED47A', red: 'F4F1EA', ring: '2ED47A', cta: '2ED47A',
  title: 'frame: l1 = small context line, UPPERCASE, under 32 chars: who vs who · event (e.g. "IRAN vs RUSSIA · 2026 WORLDS"), only what the footage or research confirms. l2 = the story hook in one short sentence under 30 chars (e.g. "Down 12-3. Then this."). No hype words like INSANE.',
  fx: `For each technique, one label (type label, k = technique name in UPPERCASE, 1-3 words, e.g. "ANKLE PICK"; s = score change if visible, e.g. "+4"). One ring at the decisive moment (type ring, x, y) ${PT}. No pops.`,
  caps: '- Captions in English only, few and short (max 6 words), like a calm wrestler friend pointing things out: "Watch the left hand." "No setup. Just speed." Not every second needs a caption; leave the action alone. The key word may be wrapped [[word]] to turn green. The LAST caption is the takeaway, written like the conclusion of a proof (e.g. "Hand first, then hips."); it is shown in a green box with ∴ in front.' };
AI_STYLES['yt-tech-focus'] = { ...MAT, skin:'steps', lay:'mat', stepsMode:true, gray:false, grade:'eq=contrast=1.06:saturation=1.05',
  fx:'Use FOUR chronological type label entries timed to four observable phases of the move, starting after a short opening hook. k = first line, s = key phrase on line two. Include why and key on at least one step to explain the visible mechanics in two short lines. Use Korean for every field on Korean channels. No invented statistics. Each line max 22 English or 12 Korean characters. At the exact start of each visible technique entry, include a ring with a short t label and hold 1.5 seconds to isolate the wrestlers. Include at least one entry.',
  caps:'Short coaching cues only. Do not repeat the step titles.' };
AI_STYLES['yt-xray'] = { ...AI_STYLES['yt-asia'], skin:'xray', lay:'mat', xray:true, gray:false,
  grade:'eq=contrast=1.11:saturation=0.84',
  title:'frame.l1 = verified matchup or event, under 28 characters. frame.l2 = an English visual cue in 2-3 words, e.g. WATCH RED. Max 15 characters.',
  fx:'Place one ring at the key technique moment with a short English technique name in t. No other overlays.' };
// 브랜드 색 (영상 아이덴티티 v1): 시리즈 3색 + 브랜드 레드 · 먹 · 크림 종이 · 줄노트 파랑
// NO WAY 뼈대를 같이 쓰는 틀: 왼쪽 위 도장 글자
const NW = { noway: 'NO WAY', beast: 'BEAST MODE', queen: 'QUEEN', girl: 'PRETTY & STRONG', file: 'PLAYER FILE', neon: 'LINE UP', why: 'WHY?' };
// 채널 고유 색 (12/18): Youtube-Asia wrestling(yt-asia) 은 채널 아트와 같은 3색만 써요 — 먹 111111 · 초록 2ED47A · 크림 F4F1EA.
// 스타일이 무엇이든 화면 글자·도장·동그라미·인트로·아웃트로·썸네일 .ass 의 유채색은 전부 초록으로 바꿔요 (흰·검·회색·크림은 그대로).
// Asia 분석 노트 틀에서 작업판이 넣고 뺄 수 있는 요소 (E.s.asiaOff = 뺀 것들)
// 흰 상자 틀(yt-asia)을 한국 채널에서 쓸 때 덮어쓰는 것 (12/19): 한국어 자막·한글 글꼴·만두귀 캐릭터/브랜드
const CLEAN_KO = { en: false, handle: '@만두귀김대리', logo: MAT.logo, logoAlt: MAT.logoAlt, brand: { ...MAT.brand }, outroLine: '', outroLineEn: '',
  title: 'frame: l1 = 작은 맥락 한 줄 (누구 vs 누구 · 대회, 18자 이내, 영상·조사로 확인된 것만). l2 = 이야기 후크 한 문장 (16자 이내, 예: "12-3으로 지다가 이거 한 방"). 과장어 금지.',
  fx: `기술마다 라벨 하나 (type label, k = 기술 한글 이름 2~8자 예 "발목 잡기" "싱글렉", s = 점수가 보이면 예 "+4"). 결정적 순간에 동그라미 하나 (type ring, x, y) ${PT}. 팝업 없음.`,
  caps: '- 자막은 한국어로 짧게 (한 줄 14자 이내), 차분한 레슬링 친구 말투: "왼손 봐." "준비 동작 없이 바로." 모든 순간에 자막을 달지 말고 동작은 그냥 보여 줘요. 핵심 단어는 [[단어]] 로 감싸면 초록. 마지막 자막은 결론 한 줄 (예: "손 먼저, 그다음 골반.") — 초록 상자에 ∴ 를 붙여 보여요.' };
export const ASIA_PARTS = { case: '대회 줄', tag: '기술 이름표', data: '점수', aim: '초록 동그라미', hook: '후크 문장', caps: '자막', proof: '마지막 결론 (∴ 초록 상자)', gray: '채도 살짝 낮춤', handle: '@핸들' };
export const normAsiaOff = v => [...new Set((Array.isArray(v) ? v : []).filter(k => ASIA_PARTS[k]))];
export const CH_PAL = { 'yt-asia': { accent: '2ED47A', ink: '111111', cream: 'F4F1EA' } };
const palHex = (hex, acc) => { const r = parseInt(hex.slice(4, 6), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(0, 2), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) > 40 ? acc.slice(4, 6) + acc.slice(2, 4) + acc.slice(0, 2) : hex; };   // ASS 색은 BBGGRR
export const palAss = (txt, pal) => String(txt).replace(/&H([0-9A-Fa-f]{2})?([0-9A-Fa-f]{6})&/g, (m, a, h) => `&H${a || ''}${palHex(h.toUpperCase(), pal.accent)}&`);
const chPal = (E, txt) => { const pal = CH_PAL[E?.s?.channel]; return pal ? palAss(txt, pal) : txt; };
export const BRAND_C = { breakdown: 'D3242E', noway: 'FFD600', reacts: '2F6BFF', rank: 'EE1F21', ink: '0B0B0C', paper: 'F3EAD6', rule: 'C9D6E6' };
// 기술 동그라미: 모든 레슬링(sport) 스타일 공통. 스타일·레퍼런스의 fx 규칙 뒤에 늘 붙여요 (레퍼런스가 fx 없음이어도 동그라미는 넣어요).
export const MARK_RULE = `[기술 동그라미 · 모든 스타일 공통, 위 fx 규칙보다 우선] 기술이 들어가는 순간(미끼, 손목·팔 잡기, 발 넣기, 레벨 체인지, 허리 감기, 엘보 핀치, 마무리)마다 그 부위에 동그라미 하나 (type ring, x, y = 원본 프레임에서 그 부위 중심 0~1 (0=왼쪽/위), r = 동그라미 반지름 0.07~0.16 (화면 폭 비율, 팔·어깨 하나면 0.1 안팎, 두 사람 몸통이면 0.15), t = 그 순간 이름 2~6자 예 "미끼", "손목 컨트롤", "엘보 핀치"). slow 컷마다 1개가 기본, 전체 2~5개, 한 번에 1개만, 하나에 1.2~2.5초. 부위가 거의 안 움직이는 순간을 골라 프레임 시트에서 위치를 정확히 본다. 인트로·아웃트로에는 두지 않는다.`;
export const MARK_RULE_EN = `[Technique Ring · applies to all styles, overrides fx rules above] At decisive technique moments (feint, wrist/arm control, foot placement, level change, waist lock, elbow pinch, finish), place one ring (type ring, x, y = center 0~1 on source frame, r = radius 0.07~0.16 of frame width, t = short ENGLISH technique label, 1-3 words, max 16 chars, e.g. "Waist Lock", "Wrist Control", "Hip Defense", "Body Lift"). 1 per slow cut by default, 2-5 total, 1 at a time, 1.2-2.5s each. Pick moments where the body part barely moves using the frame sheets. None during intro/outro.`;
export const AI_OUT = { aidraft: ['편집/AI가안.json'], aicut: ['편집/AI컷.json', '편집/AI1차컷.mp4'], aistyle: ['조사/research.md', '편집/AI완성.json', '편집/AI스타일본.mp4'], aisubs: ['편집/AI자막.json', '편집/AI완성.mp4'], aibrand: ['편집/AI인트로.mp4', '편집/AI아웃트로.mp4', '편집/AI최종.mp4'], aien: ['영어판/AI최종_EN.mp4', '영어판/업로드_EN.txt', '영어판/영어판.json'], aithumb: ['편집/AI썸네일.jpg', '편집/AI썸네일.json', '편집/AI썸네일_장면.jpg'], aicheck: ['편집/AI점검.json', '편집/AI최종.mp4'], aiupload: ['업로드/업로드.txt', '업로드/업로드.json', '업로드/영상.mp4', '업로드/썸네일.jpg'] };

// 맥의 Claude Code 스킬(~/.claude/skills). 단계마다 해당 스킬 규칙을 먼저 읽고 따르게 해요. 없으면 건너뛰어요.
const SKILL_DIR = path.join(HOME, '.claude/skills');
// 플러그인으로 깐 스킬: ~/.claude/plugins/cache/<마켓>/<플러그인>/<버전>/skills/<이름>/SKILL.md (또는 marketplaces/<마켓>/skills/<이름>)
const PLUGIN_DIR = path.join(HOME, '.claude/plugins');
const pluginSkill = n => {
  const ls = d => { try { return fs.readdirSync(d).sort().reverse().map(x => path.join(d, x)); } catch { return []; } };
  return [...ls(path.join(PLUGIN_DIR, 'cache')).flatMap(ls).flatMap(ls), ...ls(path.join(PLUGIN_DIR, 'marketplaces'))].map(d => path.join(d, 'skills', n, 'SKILL.md')).find(exists) || '';
};
const skillFile = n => { const f = path.join(SKILL_DIR, n, 'SKILL.md'); return exists(f) ? f : pluginSkill(n); };
const skills = (ctx, names) => {
  const have = names.filter(skillFile);
  if (have.length < names.length) ctx.log('  없는 스킬은 건너뛰어요: ' + names.filter(n => !have.includes(n)).join(', '));
  return have.length ? `먼저 Read 도구로 아래 스킬 규칙을 읽고, 이 일에 맞는 규칙을 그대로 따라라 (스킬이 말하는 파일 저장 위치는 무시하고, 아래 지시한 형식으로만 답해라):\n${have.map(n => '- ' + skillFile(n)).join('\n')}\n\n` : '';
};
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1)); };
const r1 = n => Math.round(n * 10) / 10;
// 채널의 AI 스타일: 고른 룩이 AI 스타일이면 그것, 아니면 채널 기본
const CH_STYLE = { 'yt-wrestling': 'yt-mat', 'yt-wrestling-kr': 'yt-mat', 'yt-asia': 'yt-asia', 'yt-christian': 'yt-christian', 'yt-politics': 'yt-politics' };
// 영상 종류 (레슬링): 처음에 고르면 1차 컷·자막·라벨이 그 틀로 짜여요. 없으면 하이라이트.
export const VTYPES = {
  highlight: { vname: '하이라이트' },
  analysis: { vname: '분석',
    pick: '기술 하나가 준비 자세 → 진입 → 마무리까지 깨끗하게 다 보이는 장면',
    cut: `기술 하나를 해부한다 (Fight Lab "A closer look" 방식).
1) intro (1.5~2.5초): 기술이 터지는 결과 장면, 원속도.
2) setup (role setup, 2~4초): 기술 직전 자세, speed 0.5.
3) 기술을 3~4단계로 쪼개 단계마다 컷 하나 (role slow, step 에 단계 이름). speed 0.15~0.35, 단계 하나가 출력에서 5~8초. 손 위치·발 위치·무게중심이 보이는 순간으로.
4) outro (2~4초): 같은 기술을 원속도로 처음부터 끝까지 한 번 더.
전체 출력 길이는 30~55초.`,
    roles: 'intro|setup|slow|outro',
    fx: '선수 이름표(type label)와 점수 팝업(type pop)은 쓰지 않는다.',
    caps: '- slow 컷마다 "① 단계 이름" 다음 줄에 왜 되는지 한 줄 (손·발·무게중심·타이밍 중 하나). 결과 자랑보다 원리 설명.' },
  top5: { vname: 'TOP 5', multi: true,
    pick: '순위에 올릴 항목 3~5개 (기술 TOP 5면 서로 다른 기술, 선수 TOP 5면 서로 다른 선수). 항목마다 그 기술·선수가 한 번에 딱 보이는 장면 하나 (모음 영상이면 다른 경기로 바뀌기 전까지의 한 장면만). 같은 항목 중복 금지, 같은 선수 두 번 금지. 점수판·자막으로 선수가 확인되는 장면을 먼저',
    cut: `기술·선수 TOP N 을 그냥 차례로 나열한다. 다른 장면을 섞지 않는다 (1위 미리 보기·티저·다시 보기·슬로우 반복 없음).
- 컷 하나 = 순위 하나. 낮은 순위부터 1위까지 한 번씩만 (항목 5개면 5위→4위→3위→2위→1위, 컷도 정확히 5개). 각 컷 원속도 speed 1, 4~9초, step 에 "N위 · 기술/선수 이름".
- 첫 컷(가장 낮은 순위)은 role intro, 마지막 컷(1위)은 role outro, 그 사이는 role rank. beat 는 hook → 기 → 승 → 전 → 결 차례로.
- 각 컷은 그 항목이 시작되는 순간부터 끝나는 순간까지 (기술이면 셋업 2초 + 성공 순간).
전체 출력 길이는 20~45초.`,
    roles: 'intro|rank|outro',
    // 화면 양식 (2026-12-17 사용자 확정, 레퍼런스 영상 RXWe8W8Mq5Q 로 만든 TOP 5): 고른 룩과 상관없이 이 틀로 그려요 (skin toplist)
    // 흐린 배경 + 가운데 영상 · 위 제목 한 줄 · 순위 배지 · 영상 아래 선수 이름(한/영) + 기술 이름(한/영) · 순위마다 다른 색
    // 순위가 바뀔 때마다 그 장면 첫 프레임을 TOP_CARD 초 멈추고 큰 "N위" 카드를 띄워요
    lay: 'rank', skin: 'toplist',
    title: '위 제목 한 줄: l1 = 주제 (예 "MMA 테이크다운", 12자 이내), l2 = "TOP N" (N = ranks 개수). 화면에는 "l1 TOP N" 한 줄로 나와요.',
    extra: `ranks: 순위 컷마다 하나씩, 5위(가장 낮은 순위)부터 1위 차례로 (컷 순서와 같게, 개수 = 컷 개수) [[시작, 끝, "선수 한글 이름", "기술 한글 이름", "선수 영문 이름", "기술 영문 이름"]]. 시작·끝 = 그 컷의 출력 구간. 선수 이름은 원본 챕터·자막·점수판·조사로 확인된 것만 (모르면 "" ), 기술 이름은 화면에 보이는 그 기술 (한글 12자 이내, 예 "바디락 테이크다운", "언더훅 니탭"). 영문은 선수 이름 대문자 (예 "KHABIB NURMAGOMEDOV"), 기술 영문 (예 "Underhook knee tap"). 마지막 칸 = 근거: 선수 이름과 기술 이름을 어디서 확인했는지 (예 "점수판 'CHIMAEV' r2_1.jpg · UFC 267 UFCStats A / 기술: 원본 라벨 'rear body locks'").`,
    extraJson: ',"ranks":[[시작,끝,"선수","기술","PLAYER","Technique","근거"]]',
    fx: '라벨·팝업은 쓰지 않는다 (순위 카드와 선수·기술 이름표가 대신해요).',
    caps: '- 순위·선수·기술 이름은 화면에 이미 크게 나온다. 자막은 이 기술·선수가 왜 이 순위인지 한 줄만 (이름 반복 금지). 다른 장면 이야기는 하지 않는다.' },
  info: { vname: '간단 정보',
    pick: '팁 하나·실수 하나·규칙 하나를 보여 주기 좋은 장면 (실수하는 순간, 규칙이 적용되는 순간, 위험한 습관)',
    cut: `정보 한 가지만 전한다 (예: "프로 선수들도 무심코 하는 최악의 습관"). 짧게.
1) intro (1.5~3초): 문제 장면(실수·반칙·위험한 습관)부터.
2) main 1~2컷 (원속도 또는 speed 0.5): 왜 문제인지 보이는 장면.
3) fix 컷이 있으면 (role fix): 올바른 모습.
4) outro (2~3초): 핵심 한 줄로 끝낼 장면.
전체 출력 길이는 15~30초.`,
    roles: 'intro|main|slow|fix|outro',
    fx: '라벨 하나 (type label, k=주제 이름, s=한 줄 설명). 팝업 없음.',
    caps: '- 정보 하나만. 질문 → 이유 → 답 순서. 문장은 짧게.' },
  // 인물 소개 + 경기 영상: 고른 스타일의 자막·이펙트 규칙은 그대로 두고 덧붙이기만 해요 (add)
  profile: { vname: '인물 소개 + 경기', add: true,
    pick: '주인공 한 명. ① 그 사람이 누구인지 보이는 장면 (인터뷰·얼굴 클로즈업·입장·소개 화면·훈련·일상, 없으면 경기 시작 전이나 경기 뒤에 얼굴이 잘 보이는 장면) 1~2개와 ② 같은 사람이 경기에서 기술을 성공시키는 장면 1~3개를 둘 다 고른다. 원본이 여러 개면 소개 영상과 경기 영상에서 각각 고르고, 이름·자막·점수판·옷으로 같은 사람임이 확인되는 장면만 쓴다. ①은 주인공 얼굴이 화면에서 알아볼 만큼 보여야 한다: 뒷모습·마스크로 가린 얼굴·상대 선수·구경하는 사람은 소개 장면이 아니다. 고르는 순서: 앉아서 말하는 장면·인터뷰 → 입장·소개 화면 → 세리머니·시상식 → 얼굴이 보이는 훈련. 몸이 엉켜 얼굴이 가려지는 기술 시범은 소개로 고르지 않는다. 자막에 붙은 이름표는 말하는 사람 이름이지 화면에 크게 나온 사람 이름이 아닐 수 있으니, 이름이 붙은 다른 장면의 얼굴·옷과 맞춰 본다. 소개 영상에 없으면 경기 영상에서 얼굴이 크게 잡힌 순간(입장, 경기 직후, 세리머니, 시상식)을 찾는다. ①에 해당하는 구간은 tags 에 "WHO" 를 넣는다',
    cut: `주인공 한 명을 소개하고, 그 사람의 경기 영상으로 증명한다. 두 부분을 하나로 합친다 (이 순서는 위 비트 배분·컷 길이 규칙보다 우선).
1) intro (1~2.5초): 주인공의 가장 센 경기 장면, 원속도 (tag MONEY).
2) 인물 소개 (role who, beat 기, 1~3컷, 합계 5~12초, speed 1): 얼굴·인터뷰·입장·훈련처럼 누구인지 보이는 장면. 말하는 장면이면 문장이 끝나는 곳에서 자른다. 그런 장면이 없으면 경기 앞뒤에 얼굴이 잘 보이는 장면을 쓴다.
3) 경기 (role main 또는 slow, beat 승·전, 2컷 이상): 같은 사람의 경기 장면. 원속도로 먼저 보여 주고, 결정적 기술 하나만 slow (speed 0.3~0.5) 로 한 번 더. 소개한 내용이 경기에서 보이는 장면을 먼저 고른다.
4) outro (2~4초): 이긴 순간·세리머니·결정적 기술.
인물 소개 첫 컷은 얼굴이 가장 잘 보이는 장면(말하는 장면이 있으면 그것)으로 하고, 얼굴이 컷의 절반 넘게 보여야 한다. 컷마다 "face" 칸에 주인공 얼굴이 어떻게 보이는지 적는다 (예: "정면 클로즈업, 인터뷰 중"). 뒷모습·마스크·상대 선수·구경하는 사람만 보이는 장면은 role who 로 쓰지 않는다. 프레임 시트를 다 봐도 주인공 얼굴이 보이는 장면이 정말 하나도 없을 때만 "no_face" 에 이유를 적고 가장 잘 보이는 장면을 쓴다.
인물 소개 컷은 모두 경기 컷보다 앞에 둔다. 상대 선수를 주인공으로 착각하지 않는다.`,
    roles: 'intro|who|main|slow|outro',
    caps: '- [인물 소개 + 경기] 소개 컷(role who)에서는 이 사람이 누구인지 한 줄에 하나씩: 이름 → 대표 이력 → 특징 (조사에서 A·B 등급으로 확인된 것만, 확인 안 된 이름·기록은 쓰지 않는다). 경기 컷에서는 이력을 되풀이하지 않고, 소개한 특징이 화면에서 어떻게 나오는지 말한다. 말투·글자 수·모양은 위 규칙 그대로.' },
};
// 인물 소개 + 경기: 소개 컷이 있고, 경기보다 앞에 있는지
export function profileCheck(cuts, noFace = '') {
  const len = c => (c.b - c.a) / (+c.speed || 1), who = cuts.map((c, i) => c.role === 'who' ? i : -1).filter(i => i >= 0), play = cuts.map((c, i) => c.role === 'main' || c.role === 'slow' ? i : -1).filter(i => i >= 0);
  if (!who.length) return '인물 소개 컷(role who)이 없어요. 주인공이 누구인지 보이는 장면(얼굴·인터뷰·입장·훈련, 없으면 경기 앞뒤 얼굴)을 5~12초 넣어라.';
  if (!play.length) return '경기 컷(role main 또는 slow)이 없어요. 소개한 사람의 경기 장면을 넣어라.';
  if (Math.max(...who) > Math.min(...play)) return '인물 소개 컷(role who)은 모두 경기 컷보다 앞에 있어야 해요.';
  if (!String(noFace || '').trim()) { const i = who.find(k => !String(cuts[k].face || '').trim()); if (i !== undefined) return `${i + 1}번째 컷(인물 소개)에 face 가 없어요. 주인공 얼굴이 보이는 장면인지 프레임에서 확인하고 face 에 어떻게 보이는지 적어라. 얼굴이 안 보이면 다른 장면으로 바꿔라.`; }
  const t = who.reduce((s, i) => s + len(cuts[i]), 0);
  return t < 3 || t > 14 ? `인물 소개가 ${r1(t)}초예요. 합계 5~12초로 맞춰라.` : '';
}
// ---------- 편집 뇌 (서사 엔진) ----------
// 원본을 시간순으로 줄이지 않는다. 질문 하나를 세우고, 그 답으로 닫히게 재조립한다. 모든 YouTube 작업판(레슬링·KOREA·기독교·Stupid)의 컷·제목·자막·인트로/아웃트로가 이 뇌로 판단해요.
// 레퍼런스: 퍽퍽퍽 "정지현을본 외국 파이터들 반응"(정체공개) / 송곳주먹 "격투기선수를 던져버리는 레슬링 레전드"(계단식) / 매미킴 도장깨기 EP.7(도발-참교육)
export const BEATS = ['hook', '기', '승', '전', '결'];
export const ENGINES = {
  sport: {
    reveal: { name: '정체공개', how: '주변·상대가 주인공을 모르거나 의심한다(DOUBT) → 붙어 보고 놀란다(MONEY, REACT) → 정체·권위가 드러난다(REVEAL). 질문 "저 사람 누구야?". 결 = 정체 확인 + 한 줄 펀치(개그 가능).' },
    ladder: { name: '계단식', how: '압도 장면(MONEY)이 2개 이상, 상대가 점점 세진다(체급·명성·인원). 질문 "어디까지 되나?". 전 = 제일 센 상대. 결 = 겉모습·나이와 실력의 반전 한 줄.' },
    taunt: { name: '도발-참교육', how: '누군가 자신 있게 도발한다(TAUNT) → 맞붙는다(TRY) → 압도당한다(MONEY). 질문 "진짜 이길 수 있을까?". 결 = 압도 뒤 주인공 또는 진 쪽의 한 줄 교훈·소감.' },
    clutch: { name: '역전', how: '지고 있거나 위기처럼 보인다(TRY) → 버틴다 → 뒤집는다(MONEY). 질문 "여기서 뒤집힐까?". 결 = 역전 결과·점수 + 리액션.' },
  },
  talk: {
    clash: { name: '충돌', how: '한쪽이 센 주장을 한다(TAUNT) → 상대·청중이 반박하거나 술렁인다(REACT) → 결정타 발언(MONEY). 질문 "누가 이기나?". 결 = 결정타 한 마디 + 반응.' },
    selfown: { name: '자폭', how: '화자가 자신만만하게 말한다(TAUNT) → 말이 꼬이거나 스스로 모순된다(MONEY) → 본인·청중 반응(REACT). 질문 "이 말 괜찮아?". 결 = 가장 어이없는 한 마디를 그대로 + 리액션. 조롱하는 말은 쓰지 않는다. 말 그대로 보여 준다.' },
    reveal: { name: '반전', how: '처음엔 평범하거나 반대로 들린다(SETUP) → 맥락이 쌓인다(ESCALATE) → 진짜 요지가 드러난다(REVEAL). 질문 "무슨 말을 하려는 거지?". 결 = 핵심 한 문장.' },
  },
};
const engOf = st => ENGINES[st.kind === 'sport' ? 'sport' : 'talk'];
const TAGS = 'SETUP(누가·어디서·뭘 하는지) · DOUBT(주인공을 의심/모름) · TAUNT(도발·자신감 선언) · TRY(시도, 위기처럼 보이는 순간) · MONEY(압도·결정적 순간) · REACT(주변·상대 리액션 얼굴/소리) · ESCALATE(판이 커지는 정보: 더 센 상대, 남은 시간, 숫자) · REVEAL(정체·권위·진짜 요지 공개) · PUNCH(한 줄로 닫는 대사·개그·교훈)';
const engList = st => Object.entries(engOf(st)).map(([k, e]) => `- ${k} (${e.name}): ${e.how}`).join('\n');
// 1) 장면 고를 때: 재료(태그)부터 찾고 엔진 하나를 정한다
const AJAE_PICK = `[MAT STORY 소재 우선순위 — 조회 데이터 기준] 잘 된 쇼츠는 전부 경기 영상이었다: 남녀 대결 > 체급 차이(작은 선수가 큰 선수를 넘김) > 해외 레전드의 결정적 장면. MONEY 는 넘기는·들어올리는 순간이 화면에 크게 보이는 것을 먼저 고른다. 훈련·드릴 장면은 본편 재료로 고르지 않는다 (넣더라도 끝 2~3초).
[MAT STORY 장면 고르기 = 30대 직장인 아재 레슬러의 눈] 같은 힘이면 이 사람이 "이거 나다" 할 재료를 먼저 고른다: 나이·체력 격차, 숨이 차는 순간, 일반인·동호인이 프로·메달리스트를 상대하는 장면, 지쳐도 다시 들어가는 순간, 따라 해 볼 만한 한 동작, 끝나고 웃거나 밥 먹는 사람 냄새 나는 장면.
주의: 30대 아재는 영상 밖에서 보는 화자(나)다. 영상 속 인물을 '아재'·'일반인'으로 지어내지 마라. 영상 속 인물이 누구인지(예: 프로 선수, 체육관 수강생)는 화면 자막·이름표·말에서 확인된 대로만 쓰고, 모르면 모른다. 작업 제목·메모에 '아재'·'예시' 같은 말이 있어도 그건 말투 지시일 뿐 영상 내용이 아니다. 서사 질문은 영상 속 사실로 세우고, 아재 눈은 고르는 기준과 말투에만 쓴다.`;
const AJAE_CUT = `- [MAT STORY] 숨 몰아쉬는 얼굴, 지쳐 눕는 순간, 끝나고 웃는 장면처럼 사람 냄새 나는 컷을 승·결에 하나 이상 넣는다. 셀프체크에 하나 더: 30대 직장인 아재가 "이거 나다" 할 순간이 있나.`;
const brainPick = st => `[편집 뇌] 가장 센 한 장면만 고르지 마라. 서사 재료를 찾는다.
원본 전체에서 아래 태그가 붙는 순간을 찾는다. 태그가 안 붙는 구간(인사, 소개, 광고·PPL, 이동, 식사, 잡담)은 버린다:
${TAGS}
그리고 엔진 하나를 고른다 (우선순위: TAUNT 있으면 도발 계열 > DOUBT+REVEAL 있으면 정체공개 계열 > MONEY 2개 이상이면 계단식 계열):
${engList(st)}
${st.voice ? AJAE_PICK + '\n' : ''}재료는 원본 여기저기 흩어져 있어도 된다 (예: 12분의 도발 대사 + 20분의 스파링 + 28분의 소감). MONEY 가 없으면 그 영상은 약하다고 why 에 적는다.`;
// 2) 컷 짤 때: 비트 배분·컷 규칙·셀프체크
const brainCut = (st, T) => {
  if (st.skin === 'why') return WHY_BRAIN;
  if (st.skin === 'neon') return '[편집 뇌 · 라인업] 서사를 새로 짜지 않는다. 여는 장면 하나, 그다음 한 사람(또는 한 기술)씩 차례로. 순위·콜드오픈·리액션 컷·다시 보기·슬로우를 넣지 않는다. story.engine 은 ladder, question 은 "다음은 누구?" 같은 한 문장.';
  // TOP N 은 서사 재조립이 아니라 순위 나열: 콜드오픈·리액션 컷·2.5초 제한을 쓰지 않아요 (다른 장면을 섞지 않게)
  if (st.multi) return `[편집 뇌 · 순위 나열] 서사를 새로 짜지 않는다. 순위 항목을 낮은 순위부터 1위까지 한 컷씩 차례로 보여 준다. 콜드오픈·1위 미리 보기·리액션 컷·같은 장면 다시 보기·슬로우를 넣지 않는다. 컷 수 = 순위 수. story.engine 은 ladder, question 은 "1위는 뭘까?" 같은 한 문장.`;
  const L = T || (st.kind === 'sport' ? SPORT_LEN : 45), sec = p => Math.max(1, Math.round(L * p));
  return `[편집 뇌] 원본 시간순으로 줄이지 마라. 서사 질문 하나를 세우고 그 답으로 닫히게 재조립한다. 엔진 (하나만, 섞지 않는다):
${engList(st)}
태그: ${TAGS}
비트 배분 (출력 ${L}초 기준): hook 0~2초 / 기 약 ${sec(0.15)}초 (SETUP + DOUBT·TAUNT) / 승 약 ${sec(0.3)}초 (TRY → 첫 MONEY → REACT) / 전 약 ${sec(0.35)}초 (ESCALATE → 가장 큰 MONEY → REACT) / 결 약 ${sec(0.15)}초 (REVEAL·PUNCH).
- hook: 정체공개·반전 계열이면 결의 REVEAL 대사를 맨 앞에 붙인다 (콜드오픈, 본편 결에서 같은 장면이 다시 나와 회수된다). ${st.kind === 'sport' ? '경기(sport)는 결말 먼저: 가장 센 MONEY(넘기는·들어올리는 순간)를 0초 첫 프레임부터 착지까지 원속도로 1.5~3초 보여 주고, 그다음 기에서 되감아 셋업을 보여 준다. 0~3초에 셋업·설명·정지 화면을 넣지 않는다.' : '나머지는 가장 센 MONEY 를 0.8~2초만 보여 주고 결론은 숨긴다.'}
- 컷마다 beat(hook|기|승|전|결)와 tag 를 붙인다. 첫 컷 = hook(intro), 마지막 컷 = 결(outro). beat 순서는 hook → 기 → 승 → 전 → 결 로만 간다.
- 일반 컷은 출력 2.5초 이하. MONEY 만 예외 (원속도 한 번 + 슬로우 한 번 가능).
- MONEY 바로 다음 컷은 REACT (리액션 얼굴·관중). 액션 → 리액션이 한 세트.
- 전에서는 반드시 판이 커진다: 상대가 세지거나, 시간이 줄거나, 의심이 커지거나.
- 0.7초 넘게 아무 일도 안 일어나는 구간은 넣지 않는다. 같은 각도 3컷 연속 금지.
- 마지막 컷은 얼굴(주인공이나 리액션한 사람)로 끝내는 것이 기본. 얼굴이 없으면 intro 첫 프레임으로 이어지는 루프.
- 아래 장르 규칙(슬로우 단계, 말 끊지 않기 등)은 MONEY 를 보여 주는 방법이다. 이 비트 순서 안에서 쓴다.
${st.voice ? AJAE_CUT + '\n' : ''}셀프체크 (하나라도 아니면 다시 짠다): 질문을 한 문장으로 쓸 수 있나 / ${st.kind === 'sport' ? '0초 첫 프레임이 넘기는·들어올리는 동작 한가운데인가 (셋업·정지 화면이 아닌가) / 전체가 25~35초인가 /' : '0~2초에 결과 예고나 최고 장면이 나오나 /'} 전에서 판이 커지나 / 결이 한 줄(대사·개그·교훈)로 닫히나 / 원본 시간순 그대로가 아닌가.`;
};
// 3) 이후 단계(제목·자막·인트로/아웃트로·썸네일)가 보는 서사 요약
export function storyTxt(plan) {
  const s = plan && plan.story; if (!s) return '';
  const cuts = (plan.cuts || []).map((c, i) => `${i + 1}. [${c.beat || '?'}${c.tag ? '·' + c.tag : ''}] ${c.out ? `완성 ${c.out[0]}~${c.out[1]}초` : `원본 ${c.a}~${c.b}초`}${c.step ? ' · ' + c.step : ''}`).join('\n');
  return `[편집 뇌 · 이 쇼츠의 서사] 엔진: ${s.engine}${s.engineName ? ' (' + s.engineName + ')' : ''} / 질문: ${s.question} / 결의 펀치: ${s.punch || '(없음)'}
비트별 컷:
${cuts}`;
}
// 완성 영상에서 원본 순서가 끊기는 자리 (재배치·점프): 자막 내레이션(L2)이 이어 줘야 하는 곳
export function joinsOf(plan) {
  const c = plan.cuts || [], out = [];
  for (let i = 1; i < c.length; i++) if (c[i].out && Math.abs(+c[i].a - +c[i - 1].b) > 1.5 && c[i].beat !== c[i - 1].beat) out.push({ t: +c[i].out[0], beat: c[i].beat, tag: c[i].tag || '' });
  return out;
}
const brainCaps = `[편집 뇌 · 자막 3레이어] 자막은 컷과 컷을 이어서 서사를 만드는 내레이터다.
- L1 위 고정 제목 (이미 정함): 상황 / 질문·반전 키워드.
- L2 내레이션 (컷을 잇는 접착제): 원본이 점프하는 자리와 비트가 바뀌는 자리마다 한 줄. 연결어를 쓴다: 상황 열기 "~하는데", "~하던 중" / 연결 "그 모습을 보고", "그러자", "결국" / 판 키우기 "이번엔 ~", "이번 상대는 ~" / 긴장 "...?" 말줄임 ("백 잡히는...?"). 내레이션은 판단하지 않고 상황만 던진다.
- L3 대사·리액션: 원어 대사는 짧게 옮기고, 리액션은 소리 그대로 ("우와", "와"). 숫자는 꼭 살린다 ("90kg가 날아갔어").
- 결의 PUNCH 는 한 줄로 닫는다. 괄호 속 편집자 한마디 "(친구한테 물어봤나 봄)" 는 영상 전체에서 한 번만.
- 결론을 hook 자막에서 다 말하지 않는다. 질문을 던지고 결에서 답한다.`;

// 레퍼런스 쇼츠 룩 (look = "ref-<영상ID>"): 스타일 입히기 때 그 쇼츠를 받아 Claude 가 보고 가장 가까운 틀 + 색·제목·이펙트·자막 규칙을 정해요 (E.s.refStyle)
export const isRefLook = l => /^ref-[\w-]{11}$/.test(l || '');
const REF_BASES = { 'yt-mat': 'BREAKDOWN 필름룸: 흑백 경기 화면, 위에 왼쪽 정렬 굵은 제목 2줄, 단계 번호, 아래 검은 띠 자막 (기술 해설·슬로우)', 'yt-replay': 'NO WAY 풀스크린: 꽉 찬 컬러 화면, 크고 짧은 한마디 자막, 결정적 순간 링 (원속도 한 방)', 'yt-top5': '출근부 랭킹: 위 "TOP N" + 키워드, 흐린 배경 위 경기 화면, 아래 순위 카드가 하나씩 채워짐', 'yt-post': 'REACTS 노트: 종이 바탕 게시물 모양, 굵은 제목 2줄, 가운데 영상 카드, 아래 채널 한마디 말풍선 (리액션·코믹)' };
const REF_FX = { 'yt-mat': 'badge, ring', 'yt-top5': 'ring', 'yt-post': 'ring' };
export const styleOf = E => { const rs = isRefLook(E.s.look) && E.s.refStyle && E.s.refStyle.look === E.s.look ? E.s.refStyle : null;
  // 레퍼런스는 구조(컷 리듬·후크·자막 방식)만 따르고 겉(색·글꼴·틀)은 MAT STORY 브랜드 틀 그대로 (skin 이 있는 레슬링 틀)
  // 단 경기 화면은 늘 컬러 (바탕이 BREAKDOWN 이어도 흑백을 물려받지 않음, 레퍼런스 영상은 컬러)
  const rb = rs && AI_STYLES[rs.base], st = rs ? { ...rb, ...rs.over, ...(rb && rb.skin ? { yellow: rb.yellow, red: rb.red } : {}), gray: false } : (E.s.channel === 'yt-asia' && !E.s.look ? AI_STYLES['yt-asia'] : AI_STYLES[E.s.look || ''] || AI_STYLES[CH_STYLE[E.s.channel] || 'yt-mat']); const v = st.kind === 'sport' && (st.skin !== 'why' || VTYPES[E.s.vtype]?.skin) && VTYPES[E.s.vtype], s2 = !v ? st : v.add ? { ...st, vname: v.vname, caps: `${st.caps || ''}\n${v.caps}`, ...(st.skin === 'talk' ? {} : { pick: v.pick, cut: v.cut, roles: v.roles, profile: true }) } : { ...st, ...v, ...(st.skin === 'talk' || !v.skin ? { caps: st.caps ? `${v.caps ? `${v.caps}\n- 위는 영상 종류(${v.vname})의 내용 참고다. 자막 모양·말투·길이는 아래 고른 스타일 규칙이 먼저다.\n` : ''}${st.caps}` : v.caps, title: st.title } : {}), ...(st.skin === 'talk' ? { fx: st.fx } : {}) };   /* 고른 스타일이 자막·제목을 정해요: 영상 종류가 덮어쓰지 않아요 (수다 api 188, 모든 스타일 api 192). TOP 5(toplist)만 확정된 자기 틀 */ const s2b = s2.skin === 'clean' ? (o => ({ ...s2, off: o, grade: o.includes('gray') ? '' : s2.grade }))(normAsiaOff(E.s.asiaOff)) : s2, s3 = E.s.band === true && bandable(s2b) ? { ...s2b, band: true } : s2b, cp = CH_PAL[E.s.channel];
  const s4 = s3.skin === 'clean' && E.s.channel !== 'yt-asia' ? { ...s3, ...CLEAN_KO } : s3;   // 흰 상자 틀을 한국 채널에서 고르면: 한국어 자막·한글 글꼴·만두귀 핸들·캐릭터
  if (E.s.channel === 'yt-asia' && cp) return { ...s4, ...ASIA_BRAND, name: s4.skin === 'clean' ? '' : ASIA_BRAND.name, watermark: s4.skin === 'clean' ? null : ASIA_BRAND.watermark, yellow: cp.accent, red: cp.cream, ring: cp.accent, cta: cp.accent, brand: { ...(s4.brand || {}), ...ASIA_BRAND.brand } };
  return cp ? { ...s4, yellow: cp.accent, red: cp.cream, ring: cp.accent, cta: cp.accent, brand: { ...(s4.brand || {}), tape: cp.accent, cream: cp.cream } } : s4; };

// 원본 여러 개를 한 영상으로 이어 붙인 합본의 구간 설명 (Claude 프롬프트의 "원본 제목"으로 들어가요)
export const partsTitle = parts => `원본 ${parts.length}개 합본 — ` + parts.map((p, i) => `[${Math.round(p.offset)}~${Math.round(p.offset + p.dur)}초] 원본${i + 1} "${p.title || ''}" (${p.channel || ''})`).join(' / ');
function source(E) {
  let list; try { list = readJson(E.p('소스.json')); } catch { list = null; }
  const m0 = Array.isArray(list) && list.length > 1 && list[0] && list[0].mergedFile && exists(E.p(list[0].mergedFile)) ? list[0] : null;
  if (m0) {
    const parts = list.map(x => ({ title: x.title, channel: x.channel, url: x.url, local: !!x.local, offset: +x.offset || 0, dur: +x.mdur || 0 }));
    return { ...m0, file: E.p(m0.mergedFile), subFile: undefined, ranges: [], local: false, url: parts.map(x => x.url).filter(Boolean).join(' '), title: partsTitle(parts), channel: [...new Set(parts.map(x => x.channel).filter(Boolean))].join(' · '), parts };
  }
  let info = Array.isArray(list) ? list[0] : null;
  if (!info) throw new StepError('소스 확인이 먼저예요.');
  const file = srcFileOf(E, info);
  if (!file || !exists(file)) throw new StepError('영상을 아직 못 받았어요. 영상 받기를 먼저 해 주세요.');
  return { ...info, file };
}

// Claude Code 에게 묻고 JSON 하나를 받아요. check 가 오류 문장을 돌려주면 그걸 알려 주고 한 번 더 물어요.
// Claude 가 지금 하는 일 (어떤 장면 시트를 보는지, 무엇을 검색하는지, 뭐라고 쓰는지) 을 편집/진행_claude.json 에 실시간으로
function thinkLog(E, ctx, ask) {
  const F = E.p ? E.p('편집/진행_claude.json') : path.join(E.dir, '진행_claude.json'), P = { engine: engineName(ctx), step: ctx.stepId || '', ask, started: Date.now(), events: [] };
  let buf = '', last = 0;
  const save = (force) => { const now = Date.now(); if (!force && now - last < 500) return; last = now; try { writeJson(F, { ...P, t: now }); } catch {} };
  const rel = f => { const a = String(f || ''); return a.startsWith(E.dir) ? a.slice(E.dir.length + 1) : a; };
  const push = (kind, text, extra = {}) => { P.events.push({ at: Date.now(), kind, text: String(text || '').slice(0, 600), ...extra }); if (P.events.length > 60) P.events.splice(0, P.events.length - 60); save(); };
  const onEv = ev => {
    if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') push('text', ev.item.text);
    if (ev.type === 'item.started' && ev.item?.type === 'command_execution') push('read', '자료 확인 중');
    if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) for (const c of ev.message.content) {
      if (c.type === 'thinking' && c.thinking) push('think', c.thinking.trim());
      else if (c.type === 'text' && c.text && c.text.trim()) push('text', c.text.trim());
      else if (c.type === 'tool_use') { const i = c.input || {};
        if (c.name === 'Read') { const f = rel(i.file_path); if (/SKILL\.md$/.test(f) || f.includes('/skills/')) push('skill', f.split('/').slice(-2, -1)[0] || f); else { push('read', f, { file: f }); ctx.log('  Claude 가 보는 중: ' + f); } }
        else if (c.name === 'WebSearch') { push('search', i.query); ctx.log('  Claude 검색: ' + i.query); }
        else if (c.name === 'WebFetch') push('fetch', i.url);
        else if (c.name === 'Write') push('write', rel(i.file_path));
        else push('tool', c.name); }
    }
  };
  save(true);
  return { onOut: d => { buf += d; let k; while ((k = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1); if (!line) continue; try { onEv(JSON.parse(line)); } catch {} } },
    engine: n => { if (P.engine !== n) { P.engine = n; save(true); } }, note: (kind, text) => push(kind, text), done: () => { P.ended = Date.now(); save(true); } };
}
// Claude 가 한글 경로를 옮겨 적다 틀려서(예: 분석 -> 분析) 파일을 못 읽고 맴도는 일이 있어요.
// 그래서 프레임 폴더는 영어 이름(AN)으로, 에피소드 폴더는 영어 이름 바로가기(~/.fieldnote/ep/<해시>)로 알려 줘요.
const AN = 'frames';
function epAlias(dir) {
  try {
    const a = path.join(HOME, '.fieldnote', 'ep', crypto.createHash('sha1').update(dir).digest('hex').slice(0, 10));
    fs.mkdirSync(path.dirname(a), { recursive: true });
    let ok = false; try { ok = fs.realpathSync(a) === fs.realpathSync(dir); } catch {}
    if (!ok) { fs.rmSync(a, { force: true }); fs.symlinkSync(dir, a); }
    return a;
  } catch { return dir; }
}
export function koShort(s) {
  if (!['yt-wrestling','yt-wrestling-kr','yt-politics','yt-christian'].includes(s.channel) || s.englishOutput || s.longform) return false;
  const o=s.subsOpt||{};
  const langs=[o.tech!==false && o.techLang,o.speech!==false && o.speechLang].filter(Boolean);
  return langs.length ? langs.every(l=>l==='ko') : (s.shortLang||o.techLang||o.speechLang||'ko')==='ko';
}
export function shortBrief(s) {
  if (!koShort(s)) return '';
  const sport=s.channel.startsWith('yt-wrestling');
  return `한국어 쇼츠 공통 편집 기준. 사용자가 정한 컷과 원문, 출력 형식, 기존 색과 소리는 유지한다.
첫 1초에 ${sport?'확인된 결정적 기술의 동작':'핵심 장면이나 근거'}부터 보여주고 로고와 소개는 앞에 붙이지 않는다.
제목 첫 줄은 구체적인 ${sport?'기술 또는 수비':'쟁점'}, 둘째 줄은 장면으로 답할 수 있는 짧은 질문. 막연한 감탄은 뺀다.
첫 해설은 ${sport?'손, 지지점 또는 중심 이동 한 곳을 짚고 그 동작이 결과에 미친 이유를 김대리 말투로':'확인한 근거와 그 의미를 한 문장으로'} 설명한다. 추측이나 허구의 경험은 쓰지 않는다.
오른쪽 버튼과 하단 정보를 피해 자막과 표시를 놓고, 점수판과 핵심 동작을 가리지 않는다. 리액션은 분석 포인트에서 한 번만. 발화가 없으면 입을 움직이지 않는다.
구독 요청은 첫 분석이 끝난 뒤 화면에서 한 번만 처리한다. 대사 및 엔딩에는 추가하지 않는다.\n`;
}
export function shortBeat(fin,d,ai=[]) {
  const cues=[...ai].filter(q=>q[0]>=0 && q[1]>q[0] && q[1]<=d && !/구독|좋아요/.test(q[2])).sort((a,b)=>a[0]-b[0]);
  const first=cues.find(q=>/(때문|그래서|하려고|해야|막아|막는|버티|짚|중심|지지|무게|회전|눌러|당기|밀어|고정|잠그|잡아|벌려|원리|이유|덕분|차이)/.test(q[2]) && !/[?？]$/.test(q[2]));
  const label=(fin.fx||[]).filter(q=>q[2]?.type==='label' && q[2].s && q[1]>q[0]).sort((a,b)=>a[0]-b[0])[0];
  const point=first||label;
  const hasCTA=[...(fin.captions||[]),...(fin.mine||[]),[0,0,JSON.stringify(fin.frame||{})]].some(q=>/구독|좋아요/.test(q[2]));
  return {gesture:point ? +point[0]+.25 : -10,cta:point && !hasCTA && point[1]>=1.5 && point[1]+2.5<d ? +point[1]+.08 : null};
}
async function poseTrack(E,ctx,base,d,beat,speech,remap=null) {
  const pcm=E.p('편집/김대리발화.pcm'), cmd=E.p('편집/김대리동작.txt');
  let samples=Buffer.alloc(0);
  if (speech.length) {
    try {
      await ff(['-i',base,'-vn','-t',String(d),'-af','highpass=f=180,lowpass=f=3500','-ar','8000','-ac','1','-f','s16le',pcm],{...ctx,liveJpg:null,onTime:null});
      samples=fs.readFileSync(pcm);
    } catch(e) { if(e instanceof StopError) throw e; ctx.log('발화 음량을 읽지 못해 입을 닫은 상태로 그려요.'); }
    finally {fs.rmSync(pcm,{force:true});}
  }
  const rms=Array.from({length:Math.ceil(d*15)},(_,i)=>{
    const t=i/15;
    if(!speech.some(x=>x.s<=t && t<x.e))return 0;
    let sum=0;
    for(let j=Math.floor(t*8000)*2;j<Math.floor(t*8000)*2+1066 && j+1<samples.length;j+=2)sum+=samples.readInt16LE(j)**2;
    return Math.sqrt(sum/533);
  });
  const peak=Math.max(170,...rms), lines=[];
  let last=-1;
  rms.forEach((value,i)=>{
    const t=i/15,dist=Math.abs(t-beat.gesture);
    const pose=dist<.24?2:dist<.43?1:(i%61===39?3:0);
    const mouth=value<Math.max(100,peak*.065)?0:value<peak*.40?1:2;
    const y=(remap?remap(pose,mouth):pose*3+mouth)*336;
    if(y!==last)lines.push(t.toFixed(4)+' crop@pose y '+y+';');
    last=y;
  });
  fs.writeFileSync(cmd,lines.join('\n')+'\n');
  return cmd;
}

async function askClaude(E, ctx, prompt, check, tries = 2) {
  const alias = epAlias(E.dir);
  const al = t => alias === E.dir ? t : String(t).split(E.dir).join(alias);
  let p = al(prompt), why = '';
  const ls = String(prompt).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && !/^[-=]{3,}/.test(l));
  const what = ls.find(l => /이번 할 일/.test(l)) || ls.find(l => /^너는/.test(l)) || ls[0] || '';
  for (let i = 0; i < tries; i++) {
    ctx.log(i ? '  답을 고쳐 달라고 한 번 더 물어요…' : `  ${engineName(ctx)} 가 영상을 보는 중… (2~5분)`);
    const tl = thinkLog(E, ctx, what.slice(0, 200));
    if (i) tl.note('retry', '답을 고쳐 달라고 한 번 더 물어요');
    let out;
    try { ({ out } = await askEngine(p, ctx, { cwd: E.dir, dirs: [alias, E.dir, SKILL_DIR], onOut: tl.onOut, onEngine: tl.engine })); }
    finally { tl.done(); }
    const text = out;
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    let j = null, err = '';
    if (s < 0 || e < s) err = 'JSON 이 없어요.'; else { try { j = JSON.parse(text.slice(s, e + 1)); } catch (x) { err = 'JSON 모양이 깨졌어요: ' + x.message; } }
    if (!err) err = check(j, i === tries - 1) || '';
    tl.note(err ? 'bad' : 'ok', err ? '답에 문제: ' + err : '답을 받았어요');
    tl.done();
    if (!err) return j;
    ctx.log('  답에 문제가 있어요: ' + err); why = err;
    const prev = s >= 0 && e > s ? text.slice(s, e + 1) : '';
    p = al(prompt) + `\n\n${prev ? `방금 네 답 (이것을 바탕으로 문제만 고쳐라, 프레임을 처음부터 다시 볼 필요 없다):\n${prev.slice(0, 12000)}\n\n` : ''}방금 네 답의 문제: ${err}\n고쳐서 JSON 하나만 다시 답해라.`;
  }
  throw new StepError(engineName(ctx) + ` 답을 ${tries}번 받았는데 쓸 수 없었어요. 이유: ${why.slice(0, 220)}`);
}

function transcript(E, info) {
  const f = info.subFile && E.p(info.subFile);
  if (!f || !exists(f)) return '';
  const lines = []; let t = 0;
  for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^(\d+):(\d+):(\d+)\.\d+ -->/.exec(l) || /^(\d+):(\d+)\.\d+ -->/.exec('0:' + l);
    if (m) { t = +m[1] * 3600 + +m[2] * 60 + +m[3]; continue; }
    const txt = l.replace(/<[^>]+>/g, '').trim();
    if (txt && !/^(WEBVTT|Kind:|Language:|\d+$)/.test(txt) && lines[lines.length - 1]?.txt !== txt) lines.push({ t, txt });
  }
  return lines.map(x => `[${x.t}s] ${x.txt}`).join('\n').slice(0, 20000);
}

// 원본 영어 자막 -> 완성 영상 시각의 말 덩어리 (컷 순서·자르기 반영). 말 자막 시각은 코드가 정해서 말과 자막이 어긋나지 않게 해요.
// 슬로우 컷은 소리가 없어서 빼요.
export function speechSegs(cues, cuts) {
  const out = [];
  for (const c of cuts) {
    const a = +c.a, b = +c.b, sp = +c.speed || 1, o = +c.out[0];
    if (sp < 1) continue;
    let cur = null;
    for (const q of cues) {
      if (q.end <= a || q.start >= b) continue;
      const s = r1(o + (Math.max(q.start, a) - a) / sp), e = r1(o + (Math.min(q.end, b) - a) / sp);
      if (e - s < 0.25) continue;
      if (cur && s - cur.e < 0.4 && e - cur.s <= 3.2 && (cur.t + ' ' + q.text).split(/\s+/).length <= 14) { cur.e = e; cur.t += ' ' + q.text; }
      else { cur = { s, e, t: q.text }; out.push(cur); }
    }
  }
  return out.map((x, i) => ({ id: i + 1, ...x }));
}
// ---------- 소리 받아 적기 (Whisper) ----------
// 처음 한 번: ~/.fieldnote/whisper 에 @huggingface/transformers 설치 + 모델(whisper-large-v3-turbo, 약 1.1GB) 받기. iCloud 바깥이라 동기화 안 돼요.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WH_DIR = path.join(HOME, '.fieldnote', 'whisper'), WH_MODEL = 'onnx-community/whisper-large-v3-turbo';
const NODE_DIR = path.dirname(process.execPath);
async function ensureWhisper(ctx) {
  if (exists(path.join(WH_DIR, 'node_modules/@huggingface/transformers/dist/transformers.node.mjs'))) return;
  fs.mkdirSync(WH_DIR, { recursive: true });
  if (!exists(path.join(WH_DIR, 'package.json'))) fs.writeFileSync(path.join(WH_DIR, 'package.json'), '{"name":"fieldnote-whisper","private":true}');
  const npm = [path.join(NODE_DIR, 'npm'), '/opt/homebrew/bin/npm', '/usr/local/bin/npm'].find(exists);
  if (!npm) throw new StepError('음성 받아 적기에 필요한 npm 을 못 찾았어요. node 를 nodejs.org 에서 설치하면 같이 들어와요.');
  ctx.log('음성 받아 적기(Whisper)를 처음 설치해요 (몇 분, 한 번만)…');
  try { await run(npm, ['install', '@huggingface/transformers@3', '--no-audit', '--no-fund', '--onnxruntime-node-install-cuda=skip'], ctx, { cwd: WH_DIR, path: NODE_DIR }); }
  catch (e) { if (e instanceof StopError) throw e; throw new StepError('Whisper 설치를 못 했어요: ' + (lastLines(e.err) || e.message)); }
}
// 미리 설치: 패키지 + 모델을 받아 둬요 (1초 무음을 한 번 받아 적어서 모델까지 내려받기)
export async function prepWhisper(ctx) {
  await ensureWhisper(ctx);
  const raw = path.join(WH_DIR, 'silence.raw'), out = path.join(WH_DIR, 'silence.json');
  fs.writeFileSync(raw, Buffer.alloc(16000 * 4));
  await run(process.execPath, [path.join(HERE, 'whisper.mjs'), WH_DIR, path.join(WH_DIR, 'models'), WH_MODEL, raw, out, 'english'], ctx, { onOut: d => { const m = /PROGRESS (\S+) (\d+)/.exec(String(d)); if (m) ctx.log(`Whisper 모델 받는 중: ${m[1]} ${m[2]}%`); } });
  ctx.log('Whisper 준비 끝');
}
// Whisper 에 넘길 말 언어. 자동이면 제목·채널 이름의 글자로 짐작해요 (Whisper 가 스스로 못 고르고 영어로 받아 적어서).
export const WH_LANGS = ['korean', 'english', 'russian', 'kazakh', 'japanese', 'turkish', 'persian', 'mongolian', 'georgian', 'azerbaijani', 'ukrainian', 'spanish', 'french', 'hindi', 'arabic', 'chinese'];
export function guessLang(t) {
  t = String(t || '');
  if (/[가-힣]/.test(t)) return 'korean';
  if (/[\u3040-\u30FF]/.test(t)) return 'japanese';
  if (/[\u10A0-\u10FF]/.test(t)) return 'georgian';
  if (/[\u0600-\u06FF]/.test(t)) return /[پچژگکی]/.test(t) ? 'persian' : 'arabic';
  if (/[\u0400-\u04FF]/.test(t)) return /[әғқңұһӘҒҚҢҰҺ]/.test(t) ? 'kazakh' : /[їєґЇЄҐ]/.test(t) ? 'ukrainian' : /[өүӨҮ]/.test(t) ? 'mongolian' : 'russian';
  if (/[\u4E00-\u9FFF]/.test(t)) return 'chinese';
  if (/[\u0900-\u097F]/.test(t)) return 'hindi';
  if (/[əƏ]/.test(t)) return 'azerbaijani';
  if (/[ğışİĞŞ]/.test(t)) return 'turkish';
  if (/[ñ¿¡]/.test(t)) return 'spanish';
  return 'english';
}
const HALLU = /^(감사합니다\.?|시청해\s?주셔서 감사합니다\.?|구독과 좋아요.*|MBC 뉴스.*|thank you( for watching)?\.?|thanks for watching!?|you|\.+)$/i;
const cleanAsr = t => String(t || '').replace(/>>/g, ' ').replace(/[\[(](noise|applause|music|laughter|cheering|박수|음악|웃음)[\])]/gi, ' ').replace(/[♪♫]/g, ' ').replace(/\s+/g, ' ').trim();
// Whisper 가 음악·소음 위에 지어내는 말 (여러 언어): "채널 구독해", "시청해 주셔서 감사합니다", "자막 제공" 같은 것. 들어 있으면 버려요
const HALLU_ANY = /(구독|좋아요\s*(와|랑)?\s*알림|시청해\s?주셔서|자막\s*(제공|by)|subscribe|thanks? for watching|subtitles? by|amara\.org|подпис(ывайтесь|ывайся|аться)|субтитр|продолжение следует|редактор субтитров|اشترك|ترجمة|abone ol|izlediğiniz için|チャンネル登録|ご視聴|مشترک|زیرنویس|захиалаарай|жазылыңыз)/i;
const HALLU_ONLY = /^(음악|music|музыка|موسيقى|موسیقی|müzik|音楽|[\s.,!?…-]+)$/i;   // 이 말 하나뿐인 줄
// 받아 적은 덩어리([{s,e,t}], 구간 시작 a 초) → 자막 후보. 지어낸 말·말이 너무 성긴 긴 덩어리·3번 넘게 똑같은 줄은 빼요
export function asrCues(chunks, a = 0) {
  const out = [];
  for (const c of chunks || []) {
    const t = cleanAsr(c.t), dur = Math.max(0, (+c.e || 0) - (+c.s || 0)), words = t ? t.split(/\s+/).length : 0;
    if (!t || HALLU.test(t) || HALLU_ONLY.test(t) || HALLU_ANY.test(t)) continue;
    if (dur > 10 && words / dur < 0.5) continue;   // 10초 넘게 몇 단어뿐: 음악 위에 지어낸 말
    out.push({ start: r1(a + c.s), end: r1(a + Math.max(c.e, c.s + 0.4)), text: t });
  }
  const n = new Map(); for (const q of out) { const k = q.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); n.set(k, (n.get(k) || 0) + 1); }
  return out.filter(q => (n.get(q.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) || 0) < 4);
}
// 파일의 a~b 초를 받아 적어요 (롱폼 재가공). 결과는 dir/whisper_*.json 에 남겨 다시 안 해요
export async function whisperPart(file, a, b, lang, dir, ctx) {
  await ensureWhisper(ctx);
  const out = path.join(dir, `whisper_${lang}_${r1(a)}_${r1(b)}.json`), raw = path.join(dir, 'whisper.raw');
  if (!exists(out)) {
    await ff(['-y', '-ss', String(a), '-t', String(b - a), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', raw], ctx);
    try { await run(process.execPath, [path.join(HERE, 'whisper.mjs'), WH_DIR, path.join(WH_DIR, 'models'), WH_MODEL, raw, out, lang], ctx, { onOut: d => { const m = /PROGRESS (\S+) (\d+)/.exec(String(d)); if (m) ctx.log(`Whisper 모델 받는 중: ${m[1]} ${m[2]}%`); } }); }
    catch (e) { if (e instanceof StopError) throw e; throw new StepError('소리를 받아 적지 못했어요: ' + (lastLines(e.err) || e.message)); }
    finally { fs.rmSync(raw, { force: true }); }
  }
  return asrCues(readJson(out).chunks, a);
}
// 컷에 쓰인 원본 구간만 받아 적어요 (구간마다 앞뒤 1초 여유, 가까운 구간은 합쳐서). 결과는 분석/whisper_*.json 에 남겨 다시 안 해요.
async function whisperCues(E, ctx, info, plan, lang, prog) {
  await ensureWhisper(ctx);
  const rs = plan.cuts.map(c => [Math.max(0, +c.a - 1), +c.b + 1]).sort((a, b) => a[0] - b[0]), merged = [];
  for (const r of rs) { const m = merged[merged.length - 1]; if (m && r[0] <= m[1] + 3) m[1] = Math.max(m[1], r[1]); else merged.push([...r]); }
  const cues = [];
  fs.mkdirSync(E.p(AN), { recursive: true });
  for (const [k, [a, b]] of merged.entries()) {
    const out = E.p(AN, `whisper_${lang}_${r1(a)}_${r1(b)}.json`);
    if (!exists(out)) {
      const raw = E.p(AN, 'whisper.raw');
      ctx.log(`  소리 받아 적는 중 ${k + 1}/${merged.length} (원본 ${r1(a)}~${r1(b)}초, ${lang === 'korean' ? '한국어' : lang === 'english' ? '영어' : lang})…`);
      prog && prog({ info: [['받아 적기', `${k + 1}/${merged.length} 구간`]] });
      await ff(['-ss', String(a), '-t', String(b - a), '-i', info.file, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', raw], ctx);
      try { await run(process.execPath, [path.join(HERE, 'whisper.mjs'), WH_DIR, path.join(WH_DIR, 'models'), WH_MODEL, raw, out, lang], ctx, { onOut: d => { const m = /PROGRESS (\S+) (\d+)/.exec(String(d)); if (m) ctx.log(`  Whisper 모델 받는 중: ${m[1]} ${m[2]}%`); } }); }
      catch (e) { if (e instanceof StopError) throw e; throw new StepError('소리를 받아 적지 못했어요: ' + (lastLines(e.err) || e.message)); }
      finally { fs.rmSync(raw, { force: true }); }
    }
    cues.push(...asrCues(readJson(out).chunks, a));
  }
  return cues.sort((x, y) => x.start - y.start);
}

// ---------- 단어 시각 (whisper.cpp DTW): 자막 줄이 그 말이 나오는 순간에 뜨게 ----------
const WCLI = () => [process.env.FIELDNOTE_WHISPER_CLI, '/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].filter(Boolean).find(exists);
const WGGML = () => [path.join(WH_DIR, 'ggml-small.bin'), path.join(HOME, '.cache/hyperframes/whisper/models/ggml-small.bin')].find(exists);
const WLANG = { korean: 'ko', english: 'en', japanese: 'ja', russian: 'ru', kazakh: 'kk', turkish: 'tr', persian: 'fa', mongolian: 'mn', georgian: 'ka', azerbaijani: 'az', ukrainian: 'uk', spanish: 'es', french: 'fr', hindi: 'hi', arabic: 'ar', chinese: 'zh' };
// 토큰 [{t,x}] + 말이 다시 시작되는 순간들 → 단어 [{t,w}]. 모델 시각은 실제보다 0.1초쯤 늦어서, 바로 앞에 말 시작이 있으면 거기에 붙이고 없으면 0.1초 당겨요
export function wordsFrom(tokens, onsets = []) {
  const raw = [];
  for (const k of tokens) { const x = String(k.x || ''); if (!x || /^\[.*\]$/.test(x)) continue;
    // 띄어쓰기는 진짜 빈칸만 (바이트 글자라 trim·\s 를 쓰면 '선'·'고' 같은 글자의 조각까지 지워져요)
    if (!raw.length || x[0] === ' ') raw.push({ t: +k.t, w: x.replace(/^ +/, '') }); else raw[raw.length - 1].w += x; }
  const ws = raw.filter(x => /[\p{L}\p{N}\x80-\xff]/u.test(x.w)); let prev = -1;
  return ws.map(x => { const on = onsets.filter(o => o > prev && o >= x.t - 0.4 && o <= x.t + 0.08).at(-1);
    const t = Math.max(0, prev + 0.02, on ?? x.t - 0.1); prev = t; return { t: Math.round(t * 100) / 100, w: x.w }; });
}
// 원본 단어들 → 완성 영상 시각 (컷 순서 반영, 번호 붙여서)
export function wordsOnCuts(words, cuts) {
  const out = [];
  for (const c of cuts) { if ((+c.speed || 1) < 1) continue;
    // 컷 시작에 걸친 단어도 넣어요 (앞이 0.15초 안쪽으로 잘렸고, 다음 단어까지 컷 안에서 0.15초 넘게 들릴 때)
    for (const [i, x] of words.entries()) if (x.t < c.b - 0.08 && (x.t >= c.a - 0.03 || (x.t >= c.a - 0.15 && (words[i + 1]?.t ?? Infinity) > c.a + 0.15))) out.push({ t: Math.round((c.out[0] + Math.max(0, x.t - c.a)) * 100) / 100, w: x.w }); }
  return out.map((x, i) => ({ id: i + 1, ...x }));
}
async function wordTimes(E, ctx, info, plan, lang) {
  const cli = WCLI(), model = WGGML();
  if (!cli || !model || !WLANG[lang]) { ctx.log('  단어 시각을 재는 도구(whisper-cli + ggml-small)가 없어서 덩어리 시각으로 맞춰요.'); return []; }
  const merged = []; for (const r of plan.cuts.map(c => [Math.max(0, +c.a - 1), +c.b + 1]).sort((a, b) => a[0] - b[0])) { const m = merged.at(-1); if (m && r[0] <= m[1] + 3) m[1] = Math.max(m[1], r[1]); else merged.push([...r]); }
  const words = []; fs.mkdirSync(E.p(AN), { recursive: true });
  for (const [a, b] of merged) {
    const f = E.p(AN, `words_${lang}_${r1(a)}_${r1(b)}.json`);
    if (!exists(f)) {
      const wav = E.p(AN, 'words.wav'), of = E.p(AN, 'words_raw');
      try {
        await ff(['-ss', String(a), '-t', String(b - a), '-i', info.file, '-vn', '-ac', '1', '-ar', '16000', wav], ctx);
        await run(cli, ['-m', model, '-l', WLANG[lang], '-dtw', 'small', '-nfa', '-ojf', '-of', of, '-f', wav], ctx);
        const sil = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', wav, '-af', 'silencedetect=noise=-30dB:d=0.12', '-f', 'null', '-'], ctx);
        const onsets = [...String(sil.err || '').matchAll(/silence_end: ([\d.]+)/g)].map(m => +m[1]);
        // 한글 한 글자가 토큰 둘로 갈리기도 해서, 바이트 그대로 이어 붙인 뒤 풀어요
        const j = JSON.parse(fs.readFileSync(of + '.json', 'latin1')), tok = j.transcription.flatMap(s => s.tokens || []).filter(k => k.t_dtw >= 0).map(k => ({ t: k.t_dtw / 100, x: k.text }));
        writeJson(f, wordsFrom(tok, onsets).map(x => ({ t: x.t, w: Buffer.from(x.w, 'latin1').toString('utf8') })));
      } catch (e) { if (e instanceof StopError) throw e; ctx.log('  단어 시각을 못 쟀어요: ' + (lastLines(e.err) || e.message)); return []; }
      finally { for (const x of [wav, of + '.json']) fs.rmSync(x, { force: true }); }
    }
    words.push(...readJson(f).map(x => ({ t: a + x.t, w: x.w })));
  }
  return wordsOnCuts(words, plan.cuts);
}
// [[단어 번호, 글], …] → [[시작, 끝, 글], …]: 시작 = 그 단어가 나오는 순간, 끝 = 다음 자막이 뜨는 순간
export function capsByWord(rows, words, d, last = false) {   // last: 마지막 답이면 0.2초 간격까지 받아요
  const at = new Map(words.map(w => [w.id, w.t]));
  // 0.4초 안에 바로 한 줄 더 쌓이는 자막은 되묻지 않고 합쳐요 (뒤 자막에 앞 줄이 다 들어 있으니 빠지는 말이 없어요)
  if (Array.isArray(rows)) rows = rows.reduce((o, q) => { const p = o.at(-1), gap = p && at.get(+q?.[0]) - at.get(+p[0]);
    if (p && gap >= 0 && gap < 0.4 && String(q[1]).replace(/\\n/g, '\n').startsWith(String(p[1]).replace(/\\n/g, '\n') + '\n')) o[o.length - 1] = [p[0], q[1]]; else o.push(q); return o; }, []);
  for (const [i, q] of rows.entries()) {
    if (!Array.isArray(q) || q.length !== 2 || !at.has(+q[0])) return { err: `자막 ${i + 1}번은 [단어 번호, "글"] 이어야 하고 번호가 단어 목록에 있어야 해요.` };
    if (i && at.get(+q[0]) - at.get(+rows[i - 1][0]) < (last ? 0.2 : 0.4)) return { err: `자막 ${i + 1}번이 앞 자막보다 0.4초 넘게 뒤 단어에서 시작해야 해요. 더 뒤 단어를 고르거나 두 자막을 합쳐 주세요.` };
  }
  return { captions: rows.map((q, i) => [at.get(+q[0]), i + 1 < rows.length ? at.get(+rows[i + 1][0]) : d, String(q[1])]) };
}

// 자막 편집기용: 원문 자막 덩어리 (Claude 없이 바로)
export function aiSegs(E) { const plan = readJson(E.p('편집/AI컷.json')); return { dur: plan.duration, segs: segsOf(E, source(E), plan).map(g => ({ s: g.s, e: g.e, t: g.t })) }; }
export const junkSpeech = t => { const c = String(t || '').replace(/[\s.,!?…~\-'"]+/g, ''); return c.length <= 1 || /(.{1,4})\1{6,}/u.test(c) || (c.length > 40 && new Set(c).size <= 3); };
const segsOf = (E, info, plan) => { const f = info.subFile && E.p(info.subFile); return f && exists(f) ? speechSegs(parseVtt(fs.readFileSync(f, 'utf8')), plan.cuts) : []; };
// Claude 답 {lines:[[[S번호..],"한국어"]], captions:[[a,b,"글"]]} -> captions 하나로. lines 의 시각은 S 시각 그대로.
export function mergeCaps(j, segs) {
  const byId = new Map(segs.map(x => [x.id, x])), made = [];
  for (const [i, l] of (j.lines || []).entries()) {
    const ids = (Array.isArray(l[0]) ? l[0] : [l[0]]).map(Number);
    if (!ids.length || ids.some(k => !byId.has(k))) return { err: `lines ${i + 1}번의 S 번호가 없어요.` };
    if (ids.some((k, n) => n && k !== ids[n - 1] + 1)) return { err: `lines ${i + 1}번의 S 번호는 이어져야 해요.` };
    if (!String(l[1] || '').trim()) return { err: `lines ${i + 1}번 한국어가 비었어요.` };
    made.push([byId.get(ids[0]).s, byId.get(ids[ids.length - 1]).e, String(l[1]), true]);
  }
  for (const [i, c] of (j.captions || []).entries()) {
    if (made.some(m => m[3] && c[0] < m[1] - 0.05 && c[1] > m[0] + 0.05)) return { err: `captions ${i + 1}번이 말 자막(lines)과 겹쳐요. 말이 있는 곳은 lines 로만.` };
    made.push([+c[0], +c[1], String(c[2])]);
  }
  made.sort((x, y) => x[0] - y[0]);
  for (const [k, m] of made.entries()) {   // 너무 짧은 말 자막은 다음 자막 전까지 조금 늘려서 읽히게
    const nx = made[k + 1]; if (m[3] && m[1] - m[0] < 1.2) m[1] = r1(Math.min(m[0] + 1.2, nx ? nx[0] : m[0] + 1.2));
  }
  return { captions: made.map(m => [m[0], m[1], m[2]]) };
}

// 썸네일 시트: a 부터 fps 로 뽑아 cols x rows 로 붙여요
async function sheets(E, ctx, src, name, a, dur, fps, cols, rows, width) {
  const out = E.p(AN); fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) if (f.startsWith(name + '_')) fs.rmSync(path.join(out, f));
  await ff(['-ss', String(a), '-t', String(dur), '-i', src, '-vf', `fps=${fps},scale=${width}:-2,tile=${cols}x${rows}`, '-q:v', '4', path.join(out, `${name}_%03d.jpg`)], ctx);
  const per = cols * rows, step = 1 / fps;
  return fs.readdirSync(out).filter(f => f.startsWith(name + '_')).sort().map((f, k) => `- ${path.join(out, f)}: 타일 ${cols}x${rows}, 왼쪽 위부터 가로로 읽기. 타일 i 의 원본 시각 = ${r1(a + k * per * step)} + i*${step} 초`).join('\n');
}

// 단계별 실시간 보기: 편집/진행_<단계>.json 에 지금 단계·정한 것·장면 사진을 그때그때 적어요 (작업판이 몇 초마다 읽어요)
function progOf(E, id, stages) {
  const P = { stages, stage: stages[0][0], info: [], images: [], rows: null }, f = E.p(`편집/진행_${id}.json`);
  for (const x of (() => { try { return fs.readdirSync(E.p('편집')); } catch { return []; } })()) if (x.startsWith(`진행_${id}_`)) fs.rmSync(E.p('편집', x), { force: true });
  const prog = (o = {}) => { if (o.info) { for (const [k, v] of o.info) { const i = P.info.findIndex(x => x[0] === k); if (i >= 0) P.info[i] = [k, v]; else P.info.push([k, v]); } delete o.info; }
    if (o.image) { P.images.push(o.image); delete o.image; } Object.assign(P, o); try { writeJson(f, { ...P, t: Date.now() }); } catch {} };
  // 영상의 한 장면을 사진으로 (t 초)
  prog.snap = async (ctx, rel, t, cap) => { const n = P.images.length + 1, out = `편집/진행_${id}_${n}.jpg`;
    try { await ff(['-ss', String(Math.max(0, t)), '-i', E.p(rel), '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', E.p(out)], ctx); prog({ image: { path: out, cap } }); } catch (e) { if (e instanceof StopError) throw e; } };
  prog();
  return prog;
}
// 그리는 동안: 만드는 중인 화면(편집/진행_<단계>_live.jpg)과 몇 % 인지를 진행 파일에 적어요
const liveCtx = (ctx, E, id, label, total, prog) => { let last = 0; const rel = `편집/진행_${id}_live.jpg`;
  return { ...ctx, liveJpg: E.p(rel), onTime: t => { ctx.onTime?.(t); const now = Date.now(); if (now - last > 700) { last = now; prog({ live: { path: rel, label, pct: Math.min(100, Math.round(t / Math.max(0.1, total) * 100)) } }); } } }; };
const fxTxt = fx => (fx || []).map(f => { const o = f[2] || {}; return `${r1(+f[0])}-${r1(+f[1])}초 ${o.type === 'ring' ? (o.look === 'spot' ? '스포트라이트' : '동그라미') : o.type || ''} ${[o.k, o.s, o.text, o.sub, o.t].filter(Boolean).join(' ')}`.trim(); }).join(' / ');

// ---------- 2. 하이라이트 1차 컷 ----------
// 사용자 기획 메모 (작업판 '내가 원하는 영상'): 1차 컷·가안에서 장르 규칙보다 먼저 따라요
export const briefOf = E => String(E.s.brief || '').trim().slice(0, 1500);
// 핵심 메모 (작업판 '핵심 메모' 칸, E.s.keyMemo): 채널 주인이 강조할 포인트 + 확실히 아는 정보. 위 제목·자막·업로드 글이 먼저 따라요
export const memoOf = E => String(E.s.keyMemo || '').trim().slice(0, 800);
// 메모를 자막 대본으로 쓸지 (api 192): "이걸 강조하는" 같은 한두 줄은 방향일 뿐이라 대본·원문 근거 검사에 걸려 자막이 아예 안 나왔어요
export const memoScript = (E, st) => { const m = memoOf(E); return st.skin === 'talk' || m.length < 60 ? '' : m; };
const memoBlock = (E, rules = '') => { const m = memoOf(E); return m ? `★ 채널 주인의 핵심 메모 — 가장 먼저 따른다. 무엇을 강조할지(핀트)는 이 메모가 정한다. 여기 적힌 이름·국적·소속·대회·기록은 주인이 확인한 사실이니 철자 그대로 쓴다.
[메모 시작]
${m}
[메모 끝]
${rules ? rules + '\n' : ''}  - 메모에 없는 사실을 덧붙여 부풀리지 않는다.
` : ''; };
const briefBlock = (E, what) => { const b = briefOf(E); return b ? `\n★★ 사용자 기획 — 가장 먼저 따를 것 (장르 규칙·서사 엔진·영상 종류 설명과 부딪히면 이 기획이 이긴다). ${what}. 기획에 적힌 장면·순서·길이·강조·분위기를 빠짐없이 반영한다. 원본에 없어서 못 하는 부분은 지어내거나 비슷한 걸로 바꾸지 말고 brief_gap 에 적는다.\n[기획 시작]\n${b}\n[기획 끝]\n` : ''; };
const BRIEF_JSON = ',"brief_fit":["기획 요구 하나마다: 무엇을 → 어느 컷(원본 몇 초)에서 어떻게 반영했는지"],"brief_gap":"원본에 없어 못 한 것 (없으면 빈 문자열)"';
const briefCheck = j => !Array.isArray(j.brief_fit) || !j.brief_fit.length ? 'brief_fit 에 기획 요구를 하나씩 어디에 반영했는지 적어라.' : typeof j.brief_gap !== 'string' ? 'brief_gap 은 문자열이어야 해요 (없으면 "").' : '';

async function aicut(E, ctx) {
  if (E.s.redrawOnly) {   // 작업판 장면 편집기(위치·확대·길이)에서 저장한 컷 그대로 1차 컷만 다시 그려요 (Claude 없이)
    delete E.s.redrawOnly; ctx.log('직접 고친 장면(위치·확대·길이)대로 1차 컷을 다시 그려요…'); await renderCut(E, ctx, source(E)); return;
  }
  if (E.s.slowOnly) {   // 스타일 선택에서 슬로우 넣기/빼기를 누른 순간: Claude 없이 컷만 다시 짜서 1차 컷을 바로 다시 그려요
    delete E.s.slowOnly;
    const p0 = readJson(E.p('편집/AI컷.json'));
    if (applySlow(E, p0)) { writeJson(E.p('편집/AI컷.json'), p0); ctx.log(`슬로우 ${({ off: '빼기', on: '넣기', auto: '원래대로' })[p0.slowMode]}: 컷 ${p0.cuts.length}개로 1차 컷을 다시 그려요…`); await renderCut(E, ctx, source(E)); }
    else ctx.log('슬로우: 바뀐 컷이 없어요.');
    return;
  }
  if (isRefLook(E.s.look) && readRefAnalysis(E.s.look.slice(4), refKind(E.s.channel))) await refStyle(E, ctx);   // 분석한 레퍼런스를 골랐으면 컷 리듬도 따라요
  const st = styleOf(E);
  const info = source(E); await ensureH264(info.file, ctx); const dur = (await probe(info.file, ctx)).duration;
  if (!dur) throw new StepError('영상 길이를 못 읽었어요.');
  const tr = transcript(E, info), trTxt = tr ? '영어 중계 자막(원본 시각):\n' + tr : '(중계 자막 없음)';
  const BR = briefOf(E); if (BR) ctx.log(`내 기획대로 잘라요: "${BR.length > 80 ? BR.slice(0, 80) + '…' : BR}"`);
  // 쇼츠 길이 (작업판에서 고른 목표 초) · 하이라이트 찾기로 만든 에피소드는 고른 구간 안에서만 봐요
  // 길이를 '알아서'(0)로 두면 경기(sport)는 30초 ±5 (25~35초, 조회 데이터: 15~30초에서 나감)
  const T0 = +E.s.target >= 10 ? Math.min(180, Math.round(+E.s.target)) : 0; let T = T0 || (st.kind === 'sport' ? st.len || SPORT_LEN : 0), tol = T0 ? Math.max(3, Math.round(T * 0.1)) : T ? 5 : 0;
  const rgs = (Array.isArray(info.ranges) ? info.ranges : []).map(r => rangeSecs(r)).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).map(([a, b]) => [Math.max(0, a - 2), Math.min(dur, b + 2)]);
  const span = rgs.length ? [Math.min(...rgs.map(x => x[0])), Math.max(...rgs.map(x => x[1]))] : [0, dur], spanDur = span[1] - span[0];
  let win = span, picks = rgs.length > 1 ? rgs : null, story = null;
  if (E.s.autoPick) {   // 지속모드 (api 184): 사람이 고르지 않은 가안은 AI 가 골라요. 한도에 걸리면 autoPick 이 남아서 다시 골라요
    if (!rgs.length && !E.s.draft && exists(E.p('편집/AI가안.json'))) E.s.draft = await pickDraft(E, ctx);
    delete E.s.autoPick;
  }
  const more = st.skin === 'beast' ? 1.5 : 0;   // BEAST: 가안 구간이 꽂히기 직전에 끝나는 일이 있어서 조금 더 봐요
  const dr = !rgs.length && E.s.draft && Array.isArray(E.s.draft.picks) ? E.s.draft.picks.map(([a, b]) => [Math.max(0, +a), Math.min(dur, +b + more)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]) : [];
  if (dr.length) { picks = dr.length > 1 ? dr : null; win = [dr[0][0], dr[dr.length - 1][1]]; story = E.s.draft.story || null;
    ctx.log(`고른 가안 ${(+E.s.draft.i || 0) + 1}번으로 잘라요: ${dr.map(x => `${r1(x[0])}~${r1(x[1])}`).join(', ')}`); }
  if (picks) ctx.log(`하이라이트로 고른 구간 ${picks.length}개 안에서만 잘라요: ${picks.map(x => `${r1(x[0])}~${r1(x[1])}`).join(', ')}`);
  else if (rgs.length) ctx.log(`하이라이트로 고른 구간 ${r1(span[0])}~${r1(span[1])}초 안에서만 잘라요.`);
  { const mat = picks ? picks.reduce((t, [a, b]) => t + b - a, 0) : win[1] - win[0], f = fitTarget(T, tol, mat, E.s.slow);
    if (f.T !== T) { ctx.log(`  쓸 수 있는 장면이 ${r1(mat)}초뿐이고 슬로우가 꺼져 있어서, 목표 ${T}초를 못 채워요 → ${f.T - f.tol}~${f.T + f.tol}초로 맞춰요.`); T = f.T; tol = f.tol; } }
  // 작업판에서 컷이 어떻게 되고 있는지 실시간으로 보게: 단계·본 장면 시트·고른 구간·컷 계획을 그때그때 적어요
  const P = { dur: r1(dur), stage: 'scan', sheets: [], fine: [], window: null, picks: null, why: '', cuts: null };
  const prog = o => { Object.assign(P, o); try { writeJson(E.p('편집/AI컷_진행.json'), { ...P, t: Date.now() }); } catch {} };
  const shots = pre => { try { return fs.readdirSync(E.p(AN)).filter(f => f.startsWith(pre)).sort().map(f => AN + '/' + f); } catch { return []; } };
  prog({});
  if (!dr.length && !picks && spanDur > Math.max(60, T * 1.5)) {
    ctx.log(rgs.length ? '고른 구간을 2초 간격으로 훑어봐요…' : '전체 영상을 2초 간격으로 훑어봐요…');
    const coarse = await sheets(E, ctx, info.file, 'coarse', span[0], spanDur, 0.5, 6, 5, 320);
    prog({ stage: 'pick', sheets: shots('coarse_') });
    const pMax = T ? Math.max(15, Math.round(T / 3) + 5) : 15, sLo = T ? Math.max(8, Math.round(T * 0.6)) : 15, sHi = T ? Math.round(T * 1.3) : 40, sMax = T ? Math.round(T * 1.6) + 5 : 60;
    if (st.multi) {
      const pk = await askClaude(E, ctx, `너는 ${st.genre} 쇼츠 편집자다. 아래 영상에서 ${st.skin === 'neon' ? '선수·기술을 하나씩 소개하는 라인업' : 'TOP 랭킹'} 쇼츠에 넣을 장면을 고른다.
영상: "${info.title}" (${info.channel}), 길이 ${Math.round(dur)}초.${rgs.length ? ` 원본 ${r1(span[0])}~${r1(span[1])}초 안에서만 고른다.` : ''}
아래 썸네일 시트를 Read 도구로 전부 보고 판단해라:
${coarse}
${trTxt}
고를 기준: ${st.pick}.${briefBlock(E, '이번에는 기획에 맞는 장면을 고른다')}
JSON 하나만 답해라: {"picks":[{"a": 시작초, "b": 끝초, "why": "한 줄"}]}  (장면 ${st.skin === 'neon' ? '6~9' : '3~5'}개, 각 b-a 는 4~${pMax}초, 결정적 순간 앞 2초 이상 포함)`,
        j => !Array.isArray(j.picks) || j.picks.length < 3 || j.picks.length > (st.skin === 'neon' ? 9 : 5) ? `picks 는 3~${st.skin === 'neon' ? 9 : 5}개여야 해요.` : j.picks.some(x => !(x.b > x.a) || x.a < span[0] - 1 || x.b > span[1] + 1 || x.b - x.a > pMax + 5) ? `각 장면은 ${Math.round(span[0])}~${Math.round(span[1])}초 안, ${pMax + 5}초 이하.` : '');
      picks = pk.picks.map(x => [Math.max(0, +x.a), Math.min(dur, +x.b)]);
      win = [Math.min(...picks.map(x => x[0])), Math.max(...picks.map(x => x[1]))];
      ctx.log(`  고른 장면 ${picks.length}개: ${picks.map(x => `${r1(x[0])}~${r1(x[1])}`).join(', ')}`);
      prog({ stage: 'fine', picks: picks.map(x => [r1(x[0]), r1(x[1])]), window: win });
      story = { engine: 'ladder', engineName: engOf(st).ladder ? engOf(st).ladder.name : '계단식', question: '어디까지 되나?', punch: '' };
    } else {
    const eks = Object.keys(engOf(st)), tMax = sMax + 25;
    const pick = await askClaude(E, ctx, `너는 ${st.genre} 쇼츠 편집자다. 아래 영상으로 세로 쇼츠 하나를 만든다.
영상: "${info.title}" (${info.channel}), 길이 ${Math.round(dur)}초.${rgs.length ? ` 원본 ${r1(span[0])}~${r1(span[1])}초 안에서만 고른다.` : ''}
아래 썸네일 시트를 Read 도구로 전부 보고 판단해라:
${coarse}
${trTxt}
${brainPick(st)}
MONEY 를 고르는 기준: ${st.pick}.
이번 할 일: 서사 재료 구간 1~4개를 고른다. MONEY 구간은 결정적 순간 앞 3초 이상 포함. 재료가 한곳에 모여 있으면 구간 하나로 충분하다.${briefBlock(E, '이번에는 기획에 필요한 재료 구간을 고른다 (기획이 말하는 장면이 빠지면 안 된다)')}
JSON 하나만 답해라: {"engine":"${eks.join('|')}","question":"이 쇼츠가 던질 질문 한 문장","punch":"결에서 닫을 한 줄(대사·개그·교훈, 원본에 있는 것. 원본 대사면 자막·음성에 나온 그대로, 지어내거나 바꾸지 않는다)","picks":[{"a":시작초,"b":끝초,"tags":["TAUNT"],"why":"한 줄"}]}  (각 구간 b-a 는 3~${sHi}초, 합계 ${sLo}~${tMax}초)`,
      j => { const p = j.picks; if (!eks.includes(j.engine)) return `engine 은 ${eks.join(', ')} 중 하나여야 해요.`; if (!String(j.question || '').trim()) return 'question 이 없어요.';
        if (!Array.isArray(p) || !p.length || p.length > 4) return 'picks 는 1~4개여야 해요.';
        for (const [i, x] of p.entries()) { if (!(+x.b > +x.a)) return `${i + 1}번 구간 b 가 a 보다 커야 해요.`; if (x.a < span[0] - 1 || x.b > span[1] + 1) return `시각은 ${Math.round(span[0])}~${Math.round(span[1])}초 안이어야 해요.`; if (x.b - x.a > sHi + 5) return `${i + 1}번 구간이 ${sHi + 5}초를 넘어요.`; }
        if (st.profile && !BR && !p.some(x => (x.tags || []).includes('WHO'))) return '주인공 얼굴이 보이는 인물 소개 구간(tags 에 WHO)이 없어요. 뒷모습·마스크·상대 선수 말고 얼굴이 보이는 구간을 하나 이상 넣어라.';
        const tot = p.reduce((t, x) => t + (x.b - x.a), 0); return tot > tMax ? `구간 합계 ${r1(tot)}초가 ${tMax}초를 넘어요.` : ''; });
    const ps = pick.picks.map(x => [Math.max(0, +x.a), Math.min(dur, +x.b)]).sort((x, y) => x[0] - y[0]);
    story = { engine: pick.engine, engineName: engOf(st)[pick.engine].name, question: String(pick.question).trim(), punch: String(pick.punch || '').trim(), materials: pick.picks.map(x => ({ a: r1(+x.a), b: r1(+x.b), tags: x.tags || [], why: x.why || '' })) };
    if (ps.length > 1) picks = ps;
    win = [ps[0][0], ps[ps.length - 1][1]];
    const why = `[${story.engineName}] ${story.question}`;
    ctx.log(`  서사: ${why} · 재료 ${ps.map(x => `${r1(x[0])}~${r1(x[1])}`).join(', ')}`);
    prog({ stage: 'fine', window: win, picks: picks ? picks.map(x => [r1(x[0]), r1(x[1])]) : null, why, story });
    }
  }
  ctx.log('고른 장면을 0.2초 간격으로 봐요…');
  let fine;
  if (picks) { try { for (const f of fs.readdirSync(E.p(AN))) if (f.startsWith('fine_')) fs.rmSync(E.p(AN, f)); } catch {} const parts = []; for (const [k, [a, b]] of picks.entries()) parts.push(await sheets(E, ctx, info.file, `fine_${k + 1}`, a, b - a, 5, 5, 5, 384)); fine = parts.join('\n'); }
  else fine = await sheets(E, ctx, info.file, 'fine', win[0], win[1] - win[0], win[1] - win[0] > 60 ? 2 : 5, 5, 5, 384);
  prog({ stage: 'plan', window: P.window || win, fine: shots('fine') });
  // 기획에 시각을 직접 적은 구간 안의 화면 전환은 그 장면의 일부예요 (영화는 한 장면에도 카메라가 여러 번 바뀜) → 막지 않아요
  const mySpans = briefSpans(BR, picks || [win]);
  const scn = (st.multi || st.skin === 'why' ? await sceneTimes(ctx, info.file, picks || [win]) : []).filter(t => !mySpans.some(([a, b]) => t > a + 0.15 && t < b - 0.15));
  if (scn.length) ctx.log(`  원본에서 장면이 바뀌는 곳 ${scn.length}군데를 찾았어요 → 컷 하나가 두 장면에 걸치지 않게 해요`);
  const plan = await askClaude(E, ctx, `${shortBrief(E.s)}${skills(ctx, ['shorts-blueprint', 'edit-plan-sheet'])}너는 ${st.genre} 쇼츠 편집자다. 아래는 "${info.title}" 의 ${picks ? `골라 둔 장면 ${picks.length}개(${picks.map(x => `${r1(x[0])}~${r1(x[1])}초`).join(', ')})` : `원본 ${r1(win[0])}~${r1(win[1])}초`}를 0.2초 간격으로 뽑은 프레임 시트다. Read 도구로 전부 봐라:
${fine}
${trTxt}

할 일: 세로 쇼츠 1차 컷 편집안을 짠다. 인트로와 아웃트로가 제일 중요하다. 둘 다 후크여야 한다. 스크롤을 멈추게 하는 장면으로 시작한다.
${brainCut(st, T)}
${BURN_WATCH}${E.s.resub ? '\n' + RESUB_CUT : ''}${scn.length ? `\n[장면 바뀜] 원본에서 화면이 다른 장면(다른 경기·다른 선수)으로 바뀌는 시각(초): ${scn.join(', ')}. 컷 하나(a~b)는 이 시각을 넘지 않는다. 한 컷 = 한 장면${st.skin === 'why' ? '' : ' = 한 선수. 순위마다 서로 다른 선수'}.` : ''}
${briefBlock(E, '이번에는 1차 컷 편집안을 기획대로 짠다. 아래 장르 규칙은 기획이 말하지 않은 부분에만 쓴다')}${story ? (dr.length ? `사용자가 고른 가안 (이 장면들과 흐름을 그대로 따른다. 장면을 바꾸거나 빼지 않는다): ${JSON.stringify(story)}\n` : `앞에서 정한 서사 (따르되, 프레임을 보고 더 맞는 게 있으면 바꿔도 된다${BR ? ' — 단 기획에서 벗어나지 않게' : ''}): ${JSON.stringify(story)}\n`) : ''}장르 규칙 (MONEY 를 보여 주는 방법):
${st.cut}
${E.s.slow === 'off' ? '[슬로우 빼기] 이번 쇼츠는 슬로우를 쓰지 않는다. 위 규칙에 slow·speed 가 있어도 모든 컷은 speed 1, 같은 장면 다시 보기 컷도 넣지 않는다.\n' : ''}${T ? `목표 출력 길이: ${T}초 (${T - tol}~${T + tol}초). 위 설명에 적힌 전체 길이보다 이 목표를 따른다. 원속도 컷을 늘리거나 줄여서 맞춘다.\n` : ''}각 컷의 출력 길이는 (b-a)/speed. 첫 컷은 반드시 intro, 마지막 컷은 반드시 outro.
시각은 반드시 프레임에서 직접 확인한 원본 초(소수점 1자리)로 적어라.

JSON 하나만 답해라:
{"story":{"engine":"${Object.keys(engOf(st)).join('|')}","question":"질문 한 문장","punch":"결을 닫는 한 줄"},
 "moments":[{"t":원본초,"what":"그 순간 화면에 보이는 것","tag":"TAUNT 등 태그"}],
 "cuts":[{"a":원본초,"b":원본초,"speed":1,"role":"${st.roles}","beat":"hook|기|승|전|결","tag":"MONEY 등 태그","step":"슬로우 단계 이름(slow 일 때만)"${st.profile ? ',"face":"role who 일 때만: 주인공 얼굴이 어떻게 보이는지"' : ''}}],${st.profile ? '\n "no_face":"주인공 얼굴이 보이는 장면이 정말 하나도 없을 때만 이유 (있으면 빈 문자열)",' : ''}
 "who":"${st.who}",
 "crop_bottom": 화면 아래쪽 중계 띠(뉴스 티커·광고 띠 등)가 차지하는 높이 비율 0~0.25 (없으면 0. 장면이 잘리지 않게)${st.skin === 'talk' ? ',\n "speakers": 말하는 사람 수,\n "tail": {"a":원본초,"b":원본초} (누가 크게 웃는 1.6초 구간, 확실하지 않으면 이 칸을 빼라)' : ''}${BURN_JSON}${E.s.resub ? RESUB_JSON : ''}${BR ? BRIEF_JSON : ''}}`,
    j => {
      const c = j.cuts;
      if (!Array.isArray(c) || c.length < 3) return 'cuts 가 3개 이상 있어야 해요.';
      // 첫·마지막 컷의 이름표(role·beat)는 자리만 뜻해요. 틀리면 다시 묻지 않고(5~10분) 여기서 바로 고쳐요.
      if (c[0].role !== 'intro') { ctx.log(`  첫 컷 role "${c[0].role}" → intro 로 고쳤어요.`); c[0].role = 'intro'; }
      if (c[c.length - 1].role !== 'outro') { ctx.log(`  마지막 컷 role "${c[c.length - 1].role}" → outro 로 고쳤어요.`); c[c.length - 1].role = 'outro'; }
      if (c[0].beat !== 'hook') c[0].beat = 'hook';
      if (c[c.length - 1].beat !== '결') c[c.length - 1].beat = '결';
      const sy = j.story || {}, eks = Object.keys(engOf(st));
      if (!eks.includes(sy.engine) || !String(sy.question || '').trim()) return `story 에 engine(${eks.join(', ')} 중 하나)과 question 이 있어야 해요.`;
      if (c.some(x => !BEATS.includes(x.beat))) return 'cuts 마다 beat(hook, 기, 승, 전, 결)가 있어야 해요.';
      if (c[0].beat !== 'hook' || c[c.length - 1].beat !== '결') return '첫 컷 beat 는 hook, 마지막 컷 beat 는 결이어야 해요.';
      if (BR) { const bad = briefCheck(j); if (bad) return bad; }
      if (!BR) for (let i = 1; i < c.length; i++) if (BEATS.indexOf(c[i].beat) < BEATS.indexOf(c[i - 1].beat)) return `${i + 1}번째 컷 beat 순서가 거꾸로예요 (hook → 기 → 승 → 전 → 결).`;
      if (!BR && st.profile && !dr.length) { const bad = profileCheck(c, j.no_face); if (bad) return bad; }
      if (!BR && c.length >= 5 && !c.some(x => x.beat === '전')) return '전(판이 커지는 구간) 컷이 없어요.';
      if (!BR && !st.multi && st.skin !== 'talk' && !dr.length && c.length >= 4 && c.every((x, i) => !i || +x.a >= +c[i - 1].a)) return '원본 시간순 그대로예요. hook 은 뒤쪽 장면을 앞으로 당겨야 해요.';
      if (!BR && !st.multi && st.skin !== 'talk' && st.kind === 'sport' && !/MONEY/i.test(String(c[0].tag || ''))) return '첫 컷(hook)은 가장 센 MONEY(넘기는·들어올리는 순간)여야 해요. 결말 먼저 보여 주고 셋업은 뒤로 (콜드오픈 → 되감기).';
      for (const [i, x] of c.entries()) {
        if (!(+x.b > +x.a)) return `${i + 1}번째 컷의 b 가 a 보다 커야 해요.`;
        if (x.a < 0 || x.b > dur + 0.5) return `${i + 1}번째 컷이 영상 길이(0~${r1(dur)}초)를 벗어나요.`;
        if (!(+x.speed >= 0.1 && +x.speed <= 1)) return `${i + 1}번째 컷 speed 는 0.1~1 이어야 해요.`;
        if (x.hit != null && !(+x.hit >= +x.a && +x.hit <= +x.b)) delete x.hit;   // BEAST: 컷 밖의 꽂힘 시각은 버리고 화면에서 찾아요
        if (scn.length) { const f = sceneFit(+x.a, +x.b, scn);
          if (f.err) return `${i + 1}번째 ${f.err}`;
          if (f.a !== +x.a || f.b !== +x.b) { ctx.log(`  ${i + 1}번째 컷 ${x.a}~${x.b}초가 장면 바뀜에 걸쳐서 한 장면 ${f.a}~${f.b}초만 남겨요.`); x.a = f.a; x.b = f.b; } }
      }
      if (j.crop_bottom != null && !(+j.crop_bottom >= 0 && +j.crop_bottom <= 0.25)) return 'crop_bottom 은 0~0.25 여야 해요.';
      { const bad = burnedCheck(j, !!(picks || info.parts)); if (bad) return bad; }
      if (E.s.resub) { const bad = resubCheck(j); if (bad) return bad; }
      const total = c.reduce((t, x) => t + (x.b - x.a) / x.speed, 0);
      if (T) return total > T + tol ? `출력 길이가 ${r1(total)}초예요. ${T + tol}초 이하로 줄여라.` : total < T - tol ? `출력 길이가 ${r1(total)}초예요. ${T - tol}초 이상으로 늘려라.` : '';
      return total > 58 ? `출력 길이가 ${r1(total)}초예요. 58초 이하로 줄여라.` : total < 15 ? `출력 길이가 ${r1(total)}초예요. 너무 짧아요.` : '';
    });
  if (st.profile) ctx.log(String(plan.no_face || '').trim() ? `  이 영상에는 주인공 얼굴이 잘 보이는 장면이 없어요: ${String(plan.no_face).slice(0, 200)} → 인터뷰나 소개 영상 링크를 같이 넣으면 좋아져요.` : `  인물 소개: ${plan.cuts.filter(c => c.role === 'who').map(c => `${c.a}~${c.b}초 ${String(c.face || '').slice(0, 60)}`).join(' · ')}`);
  plan.story = { ...(story || {}), ...plan.story, engineName: engOf(st)[plan.story.engine].name };
  if (BR) { E.s.briefGap = String(plan.brief_gap || '').trim().slice(0, 400);
    for (const x of plan.brief_fit || []) ctx.log(`  기획 반영: ${String(x).slice(0, 160)}`);
    ctx.log(E.s.briefGap ? `  기획에서 못 한 것: ${E.s.briefGap}` : '  기획을 전부 반영했어요.'); } else delete E.s.briefGap;
  if (Array.isArray(plan.burned) && plan.burned.length) ctx.log(`  원본에 박힌 자막 ${plan.burned.length}개를 찾아 자연스럽게 지워요: ${plan.burned.map(b => `${Math.round(b[0] * 100)}~${Math.round(b[1] * 100)}%${b.length > 3 ? ` (${r1(+b[2])}~${r1(+b[3])}초)` : ''}`).join(', ')}`);
  for (const [i, c] of plan.cuts.entries()) if (!Array.isArray(plan.burned) || !plan.burned.length) break; else { const on = plan.burned.filter(q => q.length < 4 || (+q[2] <= +c.b && +q[3] >= +c.a)).length; if (on > burnAt(plan, +c.a, +c.b).burned.length) ctx.log(`  ${i + 1}번째 컷: 원본 글자가 화면을 너무 많이 차지해서 지우지 않고 그대로 둬요 (지우면 화면이 뭉개져요).`); }
  if (E.s.slow === 'off' || E.s.slow === 'on') { const p0 = { cuts: plan.cuts }; applySlow(E, p0); plan.cuts0 = p0.cuts0; plan.cuts = p0.cuts; plan.slowMode = p0.slowMode; ctx.log(`  슬로우 ${E.s.slow === 'off' ? '빼기' : '넣기'}: 컷 ${p0.cuts0.length}개 → ${plan.cuts.length}개`); }
  if (st.skin === 'beast' && !BR) { const n0 = plan.cuts.length, t0 = plan.cuts.reduce((t, c) => t + (c.b - c.a) / (+c.speed || 1), 0), q0 = beastTighten(fillHits(plan, info.file, FFMPEG)), vs = await probe(info.file, ctx), q = beastFrame(q0, info.file, FFMPEG, (vs.width || 16) / (vs.height || 9)); plan.cuts = q.cuts; if (q.framed) ctx.log(`  BEAST 화면 잡기: 컷 ${q.framed}개에서 선수를 가운데로 옮겼어요`); if (q.cuts.some(c => c.volley)) ctx.log(`  BEAST 몰아치기: 첫 2초에 연달아 꽂고 늘어지는 곳을 잘랐어요 (컷 ${n0}→${q.cuts.length}개, ${r1(t0)}→${r1(q.cuts.reduce((t, c) => t + (c.b - c.a) / (+c.speed || 1), 0))}초)`); }
  if (st.skin === 'why' && !BR) { const vs = await probe(info.file, ctx), q = beastFrame(plan, info.file, FFMPEG, (vs.width || 16) / (vs.height || 9)); plan.cuts = q.cuts; if (q.framed) ctx.log(`  왜? 해설 화면 잡기: 컷 ${q.framed}개에서 선수를 가운데로 옮겼어요`); }
  if (st.skin === 'neon' && !BR) { const n0 = plan.cuts.length, vs = await probe(info.file, ctx), q = neonFrame(neonTighten(plan), info.file, FFMPEG, (vs.width || 16) / (vs.height || 9)); plan.cuts = q.cuts; ctx.log(`  네온 라인업: 컷 ${n0}→${q.cuts.length}개를 한 마디(2.7초)씩 맞추고, ${q.framed}개에서 선수를 가운데로 당겼어요`); }
  writeJson(E.p('편집/AI컷.json'), { window: win, target: T || null, vtype: E.s.vtype || 'highlight', brief: BR || null, sheets: fine, ...plan });
  prog({ stage: 'render', story: plan.story, why: `[${plan.story.engineName}] ${plan.story.question}`, cuts: plan.cuts.map(c => ({ a: r1(+c.a), b: r1(+c.b), role: c.role || '', beat: c.beat || '', tag: c.tag || '', speed: +c.speed || 1, note: String(c.step || c.note || c.why || '').slice(0, 60) })) });
  for (const f of ['편집/AI완성.json', '편집/AI스타일본.mp4', '편집/AI완성.mp4']) fs.rmSync(E.p(f), { force: true });
  if (E.s.subClean?.auto) delete E.s.subClean;
  for (const id of ['aistyle', 'aisubs', 'aibrand', ...(thumbAsIs(E.s.thumbText) ? [] : ['aithumb'])]) if (E.s.steps[id]) E.s.steps[id] = { status: 'todo' };   // 내 이미지 썸네일은 컷이 바뀌어도 그대로
  await renderCut(E, liveCtx(ctx, E, 'aicut', '1차 컷 그리는 중', plan.cuts.reduce((t, c) => t + (c.b - c.a) / Math.min(1, Math.max(0.1, +c.speed || 1)), 0), prog), info);
  prog({ stage: 'done', live: null });
}

// ---------- 남의 쇼츠 재가공 (자막·음성 있음, E.s.resub) ----------
// 박힌 자막은 지울 수 없어서, 그 가로 띠만 흐리게 덮어요. 올린 사람이 씌운 틀(위 제목 띠·종이 무늬·출처 칸)은 잘라내고 진짜 영상 칸만 써요. 원본 목소리는 그대로 둬요.
// 목표 길이 맞추기: 슬로우를 끄면 같은 장면 다시 보기도 없어서 출력이 쓸 수 있는 장면 길이(mat)를 넘을 수 없어요 → 목표를 그 안으로
// (예: 원본 35.4초 · 목표 45초(40~50) → 35초(30~40). 안 그러면 AI 가 몇 번을 다시 해도 검사를 못 넘어요)
// TOP 5 처럼 여러 장면을 순위로 나열할 때: 컷 하나가 원본의 장면 바뀜(다른 선수·다른 경기)에 걸치면 그 안에서 가장 긴 한 장면만 남겨요
// (모음 영상은 3~4초마다 다른 경기로 바뀌어서, 6초 컷이면 한 순위에 선수 2~3명이 섞였어요 · 2026-12-17)
export function oneShot(a, b, scn) {
  const ins = (scn || []).filter(t => t > a + 0.15 && t < b - 0.15); if (!ins.length) return [a, b];
  const pts = [a, ...ins, b]; let best = [a, a];
  for (let i = 0; i < pts.length - 1; i++) { const p = [i ? pts[i] + 0.05 : pts[i], i < pts.length - 2 ? pts[i + 1] - 0.05 : pts[i + 1]]; if (p[1] - p[0] > best[1] - best[0]) best = p; }
  return [Math.ceil(best[0] * 10 - 1e-6) / 10, Math.floor(best[1] * 10 + 1e-6) / 10];
}
// 장면 바뀜에 걸친 컷만 손봐요. 안 걸친 컷은 짧아도 그대로 (전에는 0.7초 슬로우 컷도 '걸쳐 있다'고 퇴짜 놔서 1차 컷이 계속 실패했어요 · 2026-12-30)
export function sceneFit(a, b, scn) {
  const [p, q] = oneShot(a, b, scn); if (p === a && q === b) return { a, b };
  if (q - p < 2.5) return { err: `컷(${a}~${b}초)이 장면 바뀜(${scn.filter(t => t > a && t < b).join(', ')}초)에 걸쳐 있어요. 이 시각을 넘지 않게 한 장면 안에서 다시 골라라.` };
  return { a: p, b: q };
}
// 기획에 "173.9~178.3" · "3:28~3:31" 처럼 시각을 적은 구간 (고른 장면과 1초 안으로 맞는 것만)
export function briefSpans(brief, picks) {
  const T = '(?:(\\d+):)?(\\d+(?:\\.\\d+)?)', sec = (m, s) => (+m || 0) * 60 + +s;
  const own = [...String(brief || '').matchAll(new RegExp(`${T}\\s*[~\\-–]\\s*${T}`, 'g'))].map(m => [sec(m[1], m[2]), sec(m[3], m[4])]).filter(([a, b]) => b > a);
  return (picks || []).filter(([a, b]) => own.some(([x, y]) => Math.abs(x - a) <= 1 && Math.abs(y - b) <= 1));
}
async function sceneTimes(ctx, file, wins) {
  const out = [];
  for (const [a, b] of wins) { if (!(b > a)) continue;
    try { const r = await run(FFMPEG, ['-hide_banner', '-nostdin', '-ss', String(Math.max(0, a - 1)), '-t', String(r1(b - a + 2)), '-i', file, '-an', '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'], ctx);
      for (const m of r.err.matchAll(/pts_time:([\d.]+)/g)) out.push(Math.round((Math.max(0, a - 1) + +m[1]) * 100) / 100); }
    catch (e) { if (e instanceof StopError) throw e; } }
  return [...new Set(out)].sort((p, q) => p - q);
}
export function fitTarget(T, tol, mat, slow) {
  if (!T || slow !== 'off' || !(mat > 0) || T - tol <= mat - 0.5) return { T, tol };
  const nT = Math.max(10, Math.floor(mat)), nTol = Math.max(3, Math.round(nT * 0.1));
  return { T: nT, tol: nTol };
}
const RESUB_CUT = `[재가공] 이 원본은 남이 이미 편집한 쇼츠다. 화면에 박힌 자막과 사람 목소리가 있다.
- 말이 문장 중간에서 끊기지 않게 문장 단위로 자른다. 말하는 구간에는 슬로우(speed<1)를 쓰지 않는다 (목소리가 늘어진다).
- 프레임을 보고 아래 area 와 burned 를 꼭 적는다. 위치는 프레임 높이 비율(0=맨 위, 1=맨 아래).`;
// [박힌 자막 감지] 재가공 여부와 상관없이 늘 켜 둬요: 경기 원본이라도 올린 사람·중계가 이미 박아 넣은 자막·번역·댓글 캡처가 있을 수 있어요(내가 나중에 넣을 자막과 겹치면 글자가 뭉개져요)
const BURN_WATCH = `[박힌 자막] 프레임을 보다가 화면 안이나 위·아래 검은 여백에 이미 박힌 영어·외국어 자막·번역·댓글 캡처 같은 글자가 보이면(원본 업로더·중계·리포스터가 입힌 것이지 내가 나중에 넣을 자막이 아니다) 아래 burned 에 그 가로 띠를 적어라. 그 자리는 자연스럽게 지워지고 내 자막이 그 위에 새로 올라간다. 그런 글자가 전혀 없으면 빈 배열.`;
const ok01 = (x, y) => +x >= 0 && +y <= 1 && +y > +x;
// 여러 장면·여러 원본이면(many) 글자가 나오는 시각도 있어야 해요. 너무 높은 띠는 되묻지 않고 burnAt 이 안 지워요
export const burnedCheck = (j, many = false) => {
  if (!Array.isArray(j.burned) || j.burned.length > 6 || j.burned.some(b => !Array.isArray(b) || !ok01(b[0], b[1]) || (b.length > 2 && !(+b[2] >= 0 && +b[3] > +b[2])))) return 'burned 는 [[위, 아래, 시작초, 끝초], ...] 0~6개여야 해요 (위·아래는 비율 0~1, 초는 원본 시각).';
  return many && j.burned.some(b => b.length < 4) ? 'burned 마다 그 글자가 나오는 원본 시작초·끝초를 적어라 ([위, 아래, 시작초, 끝초]). 안 적으면 다른 장면까지 지워져요.' : '';
};
const BURN_JSON = `,
 "burned": [[위, 아래, 시작초, 끝초], ...] 화면 안·검은 여백에 이미 박힌 자막·글자(원본에 있던 것, 내가 넣을 자막이 아님)가 나오는 가로 띠 비율과 그 글자가 나오는 원본 시각 (0~6개, 없으면 []. 글자가 없는 다른 장면까지 지워지지 않게 시각을 꼭 적는다)`;
const RESUB_JSON = `,
 "area": [위, 아래] 진짜 영상이 나오는 칸의 위·아래 끝 비율. 올린 사람이 씌운 틀(위 제목 띠, 아래 종이 무늬·출처 칸, 검은 여백)은 뺀다. 틀이 없으면 [0, 1]`;
const resubCheck = j => { const a = j.area; return !Array.isArray(a) || !ok01(a[0], a[1]) || +a[1] - +a[0] < 0.3 ? 'area 는 [위, 아래] 비율 (0~1, 높이 0.3 이상) 이어야 해요.' : ''; };
// 틀 가장자리(찢긴 종이 테두리 등)가 비치지 않게 위·아래를 1.2%씩 더 안쪽으로 잘라요
const srcArea = plan => { const a = plan.area; return Array.isArray(a) && (+a[0] > 0.01 || +a[1] < 0.99) ? [+a[0] > 0.01 ? +a[0] + 0.012 : 0, +a[1] < 0.99 ? +a[1] - 0.012 : 1] : null; };
// ---------- 원본 박힌 자막 자연스럽게 없애기 (subClean, api 91) ----------
// 1) 검은 여백(레터박스) 위 자막 → 밝은 영상 경계 아래로 정확히 맞춰 순수 배경색으로 깔끔하게 지움 (흐림·회색 번짐 없음)
// 2) 영상 장면 위 자막 → 안쪽 작은 박스는 4면 확장 delogo + 부드러운 테두리·결, 가로로 넓거나 가장자리에 닿은 박스는 위·아래 깨끗한 띠 1px 평균 선형 복원(maskedmerge) + 결 + 부드러운 테두리
// 3) 잘라내기(crop) 모드 → 아래/위 자막 띠를 잘라내고 남은 깨끗한 영상으로 화면 칸을 채움
export const SUBCLEAN_MODES = ['auto', 'blend', 'crop', 'black'];
export const SUBCLEAN_NAMES = { auto: '자연스럽게 (자동)', blend: '배경 복원', crop: '잘라내기 (화면 채우기)', black: '깔끔한 검은 띠' };
const ev2 = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v / 2) * 2));
export function subCleanClean(v) {
  if (!v || typeof v !== 'object') return null;
  const mode = SUBCLEAN_MODES.includes(v.mode) ? v.mode : 'auto';
  const off = !!v.off, auto = !!v.auto;
  const boxes = (Array.isArray(v.boxes) ? v.boxes : []).slice(0, 4).map(b => {
    if (!b || typeof b !== 'object') return null;
    const x = Math.max(0, Math.min(W - 16, Math.floor((+b.x || 0) / 2) * 2));
    const y = Math.max(0, Math.min(H - 12, Math.floor((+b.y || 0) / 2) * 2));
    const w = Math.max(0, Math.min(W - x, Math.ceil((+b.w || 0) / 2) * 2));
    const h = Math.max(0, Math.min(H - y, Math.ceil((+b.h || 0) / 2) * 2));
    if (w < 16 || h < 12) return null;
    const kind = ['auto', 'bar', 'scene'].includes(b.kind) ? b.kind : 'auto';
    const color = /^0x[0-9a-fA-F]{6}$/.test(String(b.color || '')) ? String(b.color).toLowerCase() : undefined;
    return { x, y, w, h, kind, ...(color ? { color } : {}) };
  }).filter(Boolean);
  if (!off && !boxes.length) return null;
  return { mode, off, ...(auto ? { auto: true } : {}), boxes };
}
export function subCleanActive(sc, lay) {
  const c = subCleanClean(sc);
  if (!c || c.off || !c.boxes.length) return null;
  const vx = lay?.vx || 0, vy = lay?.vy || 0, vw = lay?.vw || W, vh = lay?.vh || H;
  const boxes = c.boxes.map(b => {
    const rx0 = Math.max(vx, b.x), ry0 = Math.max(vy, b.y);
    const rx1 = Math.min(vx + vw, b.x + b.w), ry1 = Math.min(vy + vh, b.y + b.h);
    if (rx1 - rx0 < 16 || ry1 - ry0 < 10) return null;
    const x0 = ev2(rx0, vx, vx + vw - 16), y0 = ev2(ry0, vy, vy + vh - 10);
    const x1 = ev2(rx1, x0 + 16, vx + vw), y1 = ev2(ry1, y0 + 10, vy + vh);
    return { ...b, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }).filter(Boolean);
  return boxes.length ? { ...c, boxes } : null;
}
// 박스 하나를 자연스럽게 없애는 ffmpeg 필터 체인 생성 (inLab = '[0:v]', outLab = 'sc0')
export function cleanBoxChain(inLab, outLab, tag, FW, FH, box, mode, vp) {
  const vx = vp?.vx || 0, vy = vp?.vy || 0, vw = vp?.vw || FW, vh = vp?.vh || FH;
  const x = ev2(Math.max(vx, box.x), vx, vx + vw - 4), y = ev2(Math.max(vy, box.y), vy, vy + vh - 4);
  const w = ev2(Math.min(vx + vw - x, box.w), 4, vx + vw - x), h = ev2(Math.min(vy + vh - y, box.h), 4, vy + vh - y);
  if (mode === 'black' || (mode === 'auto' && box.kind === 'bar')) {
    const col = /^0x[0-9a-fA-F]{6}$/.test(box.color || '') ? box.color : '0x000000';
    return [`${inLab}drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${col}:t=fill[${outLab}]`];
  }
  const topSp = y - vy, botSp = (vy + vh) - (y + h), leftSp = x - vx, rightSp = (vx + vw) - (x + w);
  // 안쪽 컴팩트 박스: 4면 확장 delogo + 내부 미세 정리 + 결 + 바깥 페더 마스크
  if (leftSp >= 24 && rightSp >= 24 && topSp >= 16 && botSp >= 16 && w < vw * 0.72) {
    const pad = 12, px = x - pad, py = y - pad, pw = w + pad * 2, ph = h + pad * 2;
    if (px >= 2 && py >= 2 && px + pw <= FW - 2 && py + ph <= FH - 2) {
      return [
        `${inLab}split[${tag}o][${tag}d]`,
        `[${tag}d]delogo=x=${px}:y=${py}:w=${pw}:h=${ph},crop=${pw}:${ph}:${px}:${py},gblur=sigma=3.5:steps=2,noise=alls=3:allf=t,format=rgba[${tag}p]`,
        `color=c=black:s=${pw}x${ph}:r=30:d=0.04,trim=end_frame=1,drawbox=x=6:y=6:w=${pw - 12}:h=${ph - 12}:color=white:t=fill,gblur=sigma=2.5:steps=2,format=gray[${tag}m]`,
        `[${tag}p][${tag}m]alphamerge[${tag}a]`,
        `[${tag}o][${tag}a]overlay=${px}:${py}:shortest=1[${outLab}]`,
      ];
    }
  }
  // 가로로 넓거나 가장자리에 닿은 박스: 위·아래 깨끗한 띠 1px 평균 선형 복원 (양옆 잘린 글자 절대 번지지 않음)
  const padT = ev2(Math.min(10, Math.max(0, topSp - 6)), 0, 10);
  const padB = ev2(Math.min(10, Math.max(0, botSp - 6)), 0, 10);
  const padL = leftSp >= 14 ? 8 : 0, padR = rightSp >= 14 ? 8 : 0;
  const px = x - padL, py = y - padT, pw = w + padL + padR, ph = h + padT + padB;
  const tsH = Math.min(12, Math.max(0, py - vy)), tsY = py - tsH;
  const bsH = Math.min(12, Math.max(0, (vy + vh) - (py + ph))), bsY = py + ph;
  const chains = [];
  if (tsH >= 2 && bsH >= 2) {
    chains.push(
      `${inLab}split=3[${tag}o][${tag}t][${tag}b]`,
      `[${tag}t]crop=${pw}:${tsH}:${px}:${tsY},format=gbrp,scale=${pw}:1:flags=area,gblur=sigma=4:sigmaV=0,scale=${pw}:${ph}:flags=neighbor[${tag}t1]`,
      `[${tag}b]crop=${pw}:${bsH}:${px}:${bsY},format=gbrp,scale=${pw}:1:flags=area,gblur=sigma=4:sigmaV=0,scale=${pw}:${ph}:flags=neighbor[${tag}b1]`,
      `gradients=s=${pw}x${ph}:c0=0x000000:c1=0xffffff:x0=0:y0=0:x1=0:y1=${Math.max(1, ph - 1)}:r=30:d=0.04,trim=end_frame=1,format=gbrp[${tag}g]`,
      `[${tag}t1][${tag}b1][${tag}g]maskedmerge,noise=alls=3:allf=t,format=rgba[${tag}p]`,
    );
  } else if (tsH >= 2) {
    chains.push(
      `${inLab}split[${tag}o][${tag}t]`,
      `[${tag}t]crop=${pw}:${tsH}:${px}:${tsY},format=gbrp,scale=${pw}:1:flags=area,gblur=sigma=4:sigmaV=0,scale=${pw}:${ph}:flags=neighbor,noise=alls=3:allf=t,format=rgba[${tag}p]`,
    );
  } else if (bsH >= 2) {
    chains.push(
      `${inLab}split[${tag}o][${tag}b]`,
      `[${tag}b]crop=${pw}:${bsH}:${px}:${bsY},format=gbrp,scale=${pw}:1:flags=area,gblur=sigma=4:sigmaV=0,scale=${pw}:${ph}:flags=neighbor,noise=alls=3:allf=t,format=rgba[${tag}p]`,
    );
  } else {
    return [`${inLab}drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=0x000000:t=fill[${outLab}]`];
  }
  if (padT > 0 || padB > 0 || padL > 0 || padR > 0) {
    const mx = Math.floor(padL / 2), my = Math.floor(padT / 2);
    const mw = Math.max(4, pw - mx - Math.floor(padR / 2)), mh = Math.max(4, ph - my - Math.floor(padB / 2));
    chains.push(
      `color=c=black:s=${pw}x${ph}:r=30:d=0.04,trim=end_frame=1,drawbox=x=${mx}:y=${my}:w=${mw}:h=${mh}:color=white:t=fill,gblur=sigma=2.5:steps=2,format=gray[${tag}m]`,
      `[${tag}p][${tag}m]alphamerge[${tag}a]`,
      `[${tag}o][${tag}a]overlay=${px}:${py}:shortest=1[${outLab}]`,
    );
  } else {
    chains.push(`[${tag}o][${tag}p]overlay=${px}:${py}:shortest=1[${outLab}]`);
  }
  return chains;
}
export function subCleanFilter(inLab, outLab, FW, FH, boxes, mode = 'auto', lay = LAY.mat) {
  if (!Array.isArray(boxes) || !boxes.length) return { chains: [], out: inLab };
  const vx = lay?.vx || 0, vy = lay?.vy || 0, vw = lay?.vw || FW, vh = lay?.vh || FH;
  const vp = { vx, vy, vw, vh };
  const chains = [];
  let cur = inLab, rest = boxes;
  if (mode === 'crop') {
    const botBoxes = boxes.filter(b => b.y >= vy + vh * 0.55 && b.y + b.h >= vy + vh - 40);
    const topBoxes = boxes.filter(b => b.y <= vy + 40 && b.y + b.h <= vy + vh * 0.45);
    const cutBot = botBoxes.length ? Math.min(Math.round(vh * 0.38), Math.max(...botBoxes.map(b => (vy + vh) - b.y))) : 0;
    const cutTop = topBoxes.length ? Math.min(Math.round(vh * 0.35), Math.max(...topBoxes.map(b => (b.y + b.h) - vy))) : 0;
    const keepH = ev2(vh - cutTop - cutBot, 0, vh);
    if ((cutTop >= 8 || cutBot >= 8) && keepH >= vh * 0.52) {
      rest = boxes.filter(b => !botBoxes.includes(b) && !topBoxes.includes(b));
      const next = rest.length ? 'sccr' : outLab;
      const cropY = ev2(vy + cutTop, vy, vy + vh - keepH);
      if (vx === 0 && vy === 0 && vw === FW && vh === FH) {
        chains.push(`${cur}crop=${vw}:${keepH}:0:${cropY},scale=${vw}:${vh}:force_original_aspect_ratio=increase,crop=${vw}:${vh},setsar=1[${next}]`);
      } else {
        chains.push(
          `${cur}split[scc0][scc1]`,
          `[scc1]crop=${vw}:${keepH}:${vx}:${cropY},scale=${vw}:${vh}:force_original_aspect_ratio=increase,crop=${vw}:${vh},setsar=1[scc2]`,
          `[scc0][scc2]overlay=${vx}:${vy}[${next}]`,
        );
      }
      cur = `[${next}]`;
    }
  }
  const boxMode = mode === 'crop' ? 'blend' : mode;
  rest.forEach((b, k) => {
    const next = k === rest.length - 1 ? outLab : `scx${k}`;
    chains.push(...cleanBoxChain(cur, next, `sc${k}`, FW, FH, b, boxMode, vp));
    cur = `[${next}]`;
  });
  return { chains, out: cur };
}
// 인물 소개 컷(role who): 다른 컷의 점수판을 지우려고 잡은 위쪽 띠가 얼굴을 뭉개지 않게, 아래 자막 자리만 지워요
export const faceSafe = plan => Array.isArray(plan.burned) ? { ...plan, burned: plan.burned.filter(b => +b[0] >= 0.7) } : plan;
// 원본 한 장면 입력(inL)에 붙일 앞부분: 박힌 자막 띠 자연스럽게 제거 → 영상 칸만 자르기. 끝은 라벨이나 'filter,' 라서 뒤에 필터를 바로 이어 써요
// 박힌 자막 지우기는 그 글자가 나오는 장면에만 (burned 의 3·4번째 칸 = 원본 시작·끝 초, 없으면 영상 전체).
// 붙어 있는 띠가 화면 높이의 30% 를 넘으면 지우지 않아요: 글자보다 뭉개진 화면이 더 나빠요 (2026-12-30 존 윅 자막 때문에 다섯 장면이 다 뭉개짐)
export function burnAt(plan, a, b = a) {
  if (!Array.isArray(plan.burned) || !plan.burned.length) return plan;
  const on = plan.burned.filter(q => q.length < 4 || (+q[2] <= b && +q[3] >= a)).map(q => [+q[0], +q[1]]).sort((x, y) => x[0] - y[0]), runs = [];
  for (const q of on) { const w = runs.at(-1); if (w && q[0] - w.b < 0.03) { w.b = Math.max(w.b, q[1]); w.q.push(q); } else runs.push({ a: q[0], b: q[1], q: [q] }); }
  return { ...plan, burned: runs.filter(w => w.b - w.a <= 0.3 + 1e-6).flatMap(w => w.q) };
}
function srcPre(plan, pr, inL, tag, soft = false) {   // soft = 박힌 자막 띠를 복원 대신 뿌옇게 (수다 리액션 카드 틀)
  const sw = pr.width, sh = pr.height; if (!sw || !sh) return inL;
  const ev = x => Math.max(0, Math.min(sh, 2 * Math.round(x * sh / 2)));
  let cur = inL, out = '';
  (Array.isArray(plan.burned) ? plan.burned : []).slice(0, 3).forEach(([a, b], k) => {
    const y = ev(+a - 0.012), h = ev(+b + 0.012) - y; if (!(h >= 4)) return;
    const ch = soft ? [`${cur}split[${tag}c${k}a][${tag}c${k}b]`, `[${tag}c${k}b]crop=${sw}:${h}:0:${y},boxblur=${Math.max(1, Math.min(24, Math.floor(h / 4) - 1))}:4[${tag}c${k}c]`, `[${tag}c${k}a][${tag}c${k}c]overlay=0:${y}[${tag}o${k}]`]
      : cleanBoxChain(cur, `${tag}o${k}`, `${tag}c${k}`, sw, sh, { x: 0, y, w: sw, h, kind: 'scene' }, 'blend', { vx: 0, vy: 0, vw: sw, vh: sh });
    out += ch.join(';') + ';';
    cur = `[${tag}o${k}]`;
  });
  const ar = srcArea(plan); if (ar) { const y = ev(ar[0]), h = ev(ar[1]) - y; if (h >= 2) return `${out}${cur}crop=${sw}:${h}:0:${y},`; }
  return out + cur;
}
// 영상에서 균등 간격 RGB24 저해상도 프레임 뽑기 (0.3초 이내, Claude 없이 박힌 자막 분석)
function ffRaw(args, ctx) {
  return new Promise((resolve, reject) => {
    if (ctx?.aborted?.()) return reject(new StopError());
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = []; let total = 0, err = '';
    ctx?.setChild?.(p);
    p.stdout.on('data', d => { total += d.length; if (total <= 24 * 1024 * 1024) chunks.push(d); });
    p.stderr.on('data', d => { err += d; });
    p.on('error', reject);
    p.on('close', code => {
      ctx?.setChild?.(null);
      if (ctx?.aborted?.()) return reject(new StopError());
      if (code !== 0) return reject(new Error(lastLines(err) || 'ffmpeg frame sample failed'));
      resolve(Buffer.concat(chunks));
    });
  });
}
async function sampleViewportFrames(file, lay, count = 10, ctx = QUIET) {
  const vx = lay?.vx || 0, vy = lay?.vy || 0, vw = lay?.vw || W, vh = lay?.vh || H;
  const pr = await probe(file, ctx);
  const dur = Math.max(0.2, pr.duration || 1);
  const SW = 270, SH = Math.max(40, Math.round(SW * vh / vw));
  const fps = Math.max(0.15, Math.min(count / dur, 4));
  const buf = await ffRaw(['-i', file, '-vf', `fps=${fps.toFixed(4)},crop=${vw}:${vh}:${vx}:${vy},scale=${SW}:${SH}:flags=area,format=rgb24`, '-frames:v', String(count), '-f', 'rawvideo', '-'], ctx);
  const fSize = SW * SH * 3, frames = [];
  for (let off = 0; off + fSize <= buf.length; off += fSize) frames.push(buf.subarray(off, off + fSize));
  return { frames, SW, SH, dur };
}
const rgbHex = (r, g, b) => '0x' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
// 사용자가 그린(또는 감지된) 박스의 실제 배경 분석: 검은/어두운 레터박스 띠인지('bar') 영상 장면 위인지('scene') + 밝은 영상 경계 안쪽 스냅
export function analyzeBoxesOnFrames(frames, SW, SH, boxes, lay = LAY.mat) {
  if (!frames.length || !boxes.length) return boxes;
  const vx = lay?.vx || 0, vy = lay?.vy || 0, vw = lay?.vw || W, vh = lay?.vh || H;
  return boxes.map(box => {
    const bx0 = Math.max(0, Math.min(SW - 2, Math.floor((box.x - vx) * SW / vw)));
    const bx1 = Math.max(bx0 + 2, Math.min(SW, Math.ceil((box.x + box.w - vx) * SW / vw)));
    const by0 = Math.max(0, Math.min(SH - 2, Math.floor((box.y - vy) * SH / vh)));
    const by1 = Math.max(by0 + 2, Math.min(SH, Math.ceil((box.y + box.h - vy) * SH / vh)));
    const rowInfo = []; let dr = 0, dg = 0, db = 0, dn = 0, nonBrightSum = 0, nonBrightN = 0;
    for (let r = by0; r < by1; r++) {
      let dark = 0, neutralOrText = 0, tot = 0, maxEd = 0;
      for (const f of frames) {
        const rowOff = r * SW * 3;
        let prevL = -1, ed = 0;
        for (let c = bx0; c < bx1; c++) {
          const i = rowOff + c * 3, R = f[i], G = f[i + 1], B = f[i + 2];
          const L = (R * 77 + G * 150 + B * 29) >> 8, ch = Math.max(R, G, B) - Math.min(R, G, B);
          tot++;
          if (L < 80) { nonBrightSum += L; nonBrightN++; }
          if (L < 30 && ch < 24) { dark++; neutralOrText++; dr += R; dg += G; db += B; dn++; }
          else if (ch < 36 || (R >= 170 && G >= 150 && B <= 130 && L >= 110)) neutralOrText++;
          if (prevL >= 0 && Math.abs(L - prevL) >= 55 && Math.min(L, prevL) < 55 && Math.max(L, prevL) >= 115) ed++;
          prevL = L;
        }
        if (ed > maxEd) maxEd = ed;
      }
      const frac = tot ? dark / tot : 0, ntFrac = tot ? neutralOrText / tot : 0;
      const isBar = frac >= 0.58 || (frac >= 0.28 && maxEd >= 6 && ntFrac >= 0.85);
      rowInfo.push({ r, frac, isBar });
    }
    const barRows = rowInfo.filter(x => x.isBar).length;
    const avgDarkBase = nonBrightN ? nonBrightSum / nonBrightN : 255;
    if (barRows >= rowInfo.length * 0.62 && avgDarkBase < 26 && dn > 0) {
      // 위쪽 몇 줄이 밝은 영상 가장자리와 겹쳤으면 검은 띠가 시작하는 줄로 깔끔하게 내림
      let firstDark = 0;
      while (firstDark < rowInfo.length - 2 && !rowInfo[firstDark].isBar) firstDark++;
      let lastDark = rowInfo.length - 1;
      while (lastDark > firstDark + 1 && !rowInfo[lastDark].isBar) lastDark--;
      const mr = dr / dn, mg = dg / dn, mb = db / dn;
      const color = Math.max(mr, mg, mb) < 16 ? '0x000000' : rgbHex(mr, mg, mb);
      const ny0 = firstDark > 0 ? ev2(vy + Math.ceil((by0 + firstDark + 0.5) * vh / SH), vy, vy + vh - 12) : box.y;
      const ny1 = lastDark < rowInfo.length - 1 ? ev2(vy + Math.floor((by0 + lastDark + 1) * vh / SH), ny0 + 12, vy + vh) : box.y + box.h;
      return { ...box, y: ny0, h: Math.max(12, ny1 - ny0), kind: 'bar', color };
    }
    return { ...box, kind: 'scene' };
  });
}
// 프레임 배열에서 박힌 자막 자동 감지: 1) 검은 레터박스 위 밝은 자막(초고정확도, strict 모드 포함) 2) 영상 하단/상단 고대비 변화 텍스트 띠
export function detectBurnedOnFrames(frames, SW, SH, lay = LAY.mat, { strict = false } = {}) {
  if (!frames.length) return { boxes: [], method: 'none' };
  const vx = lay?.vx || 0, vy = lay?.vy || 0, vw = lay?.vw || W, vh = lay?.vh || H;
  const N = frames.length;
  const darkFrac = new Float32Array(SH), ntFrac = new Float32Array(SH), brightFrac = new Float32Array(SH);
  const maxEdges = new Int32Array(SH), activeF = new Int32Array(SH);
  const darkR = new Float64Array(SH), darkG = new Float64Array(SH), darkB = new Float64Array(SH), darkN = new Int32Array(SH);
  for (let r = 0; r < SH; r++) {
    let dark = 0, nt = 0, bright = 0;
    for (let fi = 0; fi < N; fi++) {
      const f = frames[fi], rowOff = r * SW * 3;
      let prevL = -1, ed = 0;
      for (let c = 0; c < SW; c++) {
        const i = rowOff + c * 3, R = f[i], G = f[i + 1], B = f[i + 2];
        const L = (R * 77 + G * 150 + B * 29) >> 8, ch = Math.max(R, G, B) - Math.min(R, G, B);
        if (L < 30 && ch < 24) { dark++; nt++; darkR[r] += R; darkG[r] += G; darkB[r] += B; darkN[r]++; }
        else if (ch < 36 || (R >= 170 && G >= 150 && B <= 130 && L >= 110)) nt++;
        if (L >= 140) bright++;
        if (prevL >= 0 && Math.abs(L - prevL) >= 55 && Math.min(L, prevL) < 55 && Math.max(L, prevL) >= 115) ed++;
        prevL = L;
      }
      if (ed > maxEdges[r]) maxEdges[r] = ed;
      if (ed >= 6) activeF[r]++;
    }
    darkFrac[r] = dark / (N * SW);
    ntFrac[r] = nt / (N * SW);
    brightFrac[r] = bright / (N * SW);
  }
  const isBarRow = r => darkFrac[r] >= 0.60 || (darkFrac[r] >= 0.28 && maxEdges[r] >= 6 && ntFrac[r] >= 0.85);
  const boxes = [];
  let method = 'none';
  const minActive = N <= 2 ? 1 : 2;
  // 1) 아래 검은 레터박스 바 + 밝은 자막 감지
  const minBotStart = Math.floor(SH * 0.56);
  let barStart = SH;
  for (let r = SH - 1; r >= minBotStart; r--) {
    if (isBarRow(r)) barStart = r;
    else if (r > minBotStart && isBarRow(r - 1) && darkFrac[r] >= 0.35 && ntFrac[r] >= 0.78) barStart = r;
    else break;
  }
  if (SH - barStart >= Math.max(8, Math.round(SH * 0.05))) {
    let textRows = 0, firstText = SH;
    for (let r = barStart + 1; r < SH - 1; r++) {
      if (maxEdges[r] >= 6 && brightFrac[r] <= 0.55 && activeF[r] >= minActive) { textRows++; if (r < firstText) firstText = r; }
    }
    if (textRows >= Math.max(3, Math.round(SH * 0.015))) {
      const snapRow = Math.min(barStart + 1, Math.max(barStart, firstText - 2));
      let sr = 0, sg = 0, sb = 0, sn = 0;
      for (let r = snapRow; r < SH; r++) { sr += darkR[r]; sg += darkG[r]; sb += darkB[r]; sn += darkN[r]; }
      const color = sn && Math.max(sr / sn, sg / sn, sb / sn) < 16 ? '0x000000' : sn ? rgbHex(sr / sn, sg / sn, sb / sn) : '0x000000';
      const yPx = ev2(Math.ceil(snapRow * vh / SH), 0, vh - 12);
      boxes.push({ x: vx, y: vy + yPx, w: vw, h: vh - yPx, kind: 'bar', color });
      method = 'bar';
    }
  }
  // 1-b) 위 검은 레터박스 바 + 밝은 자막 감지
  const maxTopEnd = Math.floor(SH * 0.28);
  let barEnd = -1;
  for (let r = 0; r <= maxTopEnd; r++) {
    if (isBarRow(r)) barEnd = r; else break;
  }
  if (barEnd + 1 >= Math.max(8, Math.round(SH * 0.05))) {
    let textRows = 0, lastText = 0;
    for (let r = 1; r < barEnd; r++) {
      if (maxEdges[r] >= 6 && brightFrac[r] <= 0.55 && activeF[r] >= minActive) { textRows++; lastText = r; }
    }
    if (textRows >= Math.max(3, Math.round(SH * 0.015))) {
      const snapEnd = Math.max(barEnd - 1, Math.min(barEnd, lastText + 2));
      let sr = 0, sg = 0, sb = 0, sn = 0;
      for (let r = 0; r <= snapEnd; r++) { sr += darkR[r]; sg += darkG[r]; sb += darkB[r]; sn += darkN[r]; }
      const color = sn && Math.max(sr / sn, sg / sn, sb / sn) < 16 ? '0x000000' : sn ? rgbHex(sr / sn, sg / sn, sb / sn) : '0x000000';
      const hPx = ev2(Math.floor((snapEnd + 1) * vh / SH), 12, vh);
      boxes.push({ x: vx, y: vy, w: vw, h: hPx, kind: 'bar', color });
      method = 'bar';
    }
  }
  if (strict || boxes.length) return { boxes, method };
  // 2) 영상 장면 위(하단 56~98%) 고대비 변화 자막 띠 감지 (자동 찾기 버튼용)
  const rStart = Math.floor(SH * 0.56), rEnd = SH - 2;
  const rowHit = new Uint8Array(SH), rowX0 = new Int32Array(SH).fill(SW), rowX1 = new Int32Array(SH).fill(0);
  const lum = (f, off) => (f[off] * 77 + f[off + 1] * 150 + f[off + 2] * 29) >> 8;
  for (let r = rStart; r < rEnd; r++) {
    const rowOff = r * SW * 3;
    let fHits = 0, dynHits = 0, x0 = SW, x1 = 0;
    let prevMask = null;
    for (let fi = 0; fi < N; fi++) {
      const f = frames[fi], curMask = new Uint8Array(SW);
      let strokes = 0, fx0 = SW, fx1 = 0;
      for (let c = 3; c < SW - 3; c++) {
        const i = rowOff + c * 3, R = f[i], G = f[i + 1], B = f[i + 2];
        const L = (R * 77 + G * 150 + B * 29) >> 8;
        const isBrightText = L >= 195 || (R >= 185 && G >= 165 && B <= 115);
        if (!isBrightText) continue;
        // 주변 3px 안에 어두운 테두리/배경 대비가 있는 선명한 글자 획인지 확인
        let minN = 255;
        for (let d = -3; d <= 3; d++) { const nl = lum(f, rowOff + (c + d) * 3); if (nl < minN) minN = nl; }
        if (L - minN >= 75) {
          curMask[c] = 1;
          if (!curMask[c - 1]) strokes++;
          if (c < fx0) fx0 = c;
          if (c > fx1) fx1 = c;
        }
      }
      if (strokes >= 7 && (fx1 - fx0) >= SW * 0.16) {
        fHits++;
        if (fx0 < x0) x0 = fx0;
        if (fx1 > x1) x1 = fx1;
      }
      if (prevMask) {
        let diff = 0, union = 0;
        for (let c = 3; c < SW - 3; c++) { if (curMask[c] || prevMask[c]) union++; if (curMask[c] !== prevMask[c]) diff++; }
        if (union >= 8 && diff / union >= 0.25) dynHits++;
      }
      prevMask = curMask;
    }
    const okF = N <= 2 ? fHits >= 1 : (fHits >= Math.max(2, Math.ceil(N * 0.25)) && dynHits >= 1);
    if (okF) { rowHit[r] = 1; rowX0[r] = x0; rowX1[r] = x1; }
  }
  // 연속된 자막 줄 묶기 (줄 사이 6행 이하 빈틈 허용)
  const clusters = [];
  for (let r = rStart; r < rEnd; r++) {
    if (!rowHit[r]) continue;
    const last = clusters[clusters.length - 1];
    if (last && r - last.y1 <= 6) { last.y1 = r; last.hits++; last.x0 = Math.min(last.x0, rowX0[r]); last.x1 = Math.max(last.x1, rowX1[r]); }
    else clusters.push({ y0: r, y1: r, hits: 1, x0: rowX0[r], x1: rowX1[r] });
  }
  const best = clusters.filter(c => c.hits >= 3 && (c.y1 - c.y0 + 1) <= SH * 0.34).sort((a, b) => b.hits - a.hits)[0];
  if (best) {
    const padY = 14, padX = 28;
    const fullW = best.x0 <= SW * 0.08 || best.x1 >= SW * 0.92;
    const x0 = fullW ? vx : ev2(vx + Math.floor(best.x0 * vw / SW) - padX, vx, vx + vw - 32);
    const x1 = fullW ? vx + vw : ev2(vx + Math.ceil(best.x1 * vw / SW) + padX, x0 + 32, vx + vw);
    const y0 = ev2(vy + Math.floor(best.y0 * vh / SH) - padY, vy, vy + vh - 16);
    const y1 = ev2(vy + Math.ceil((best.y1 + 1) * vh / SH) + padY, y0 + 16, vy + vh);
    const refined = analyzeBoxesOnFrames(frames, SW, SH, [{ x: x0, y: y0, w: x1 - x0, h: y1 - y0, kind: 'scene' }], lay);
    boxes.push(...refined);
    method = refined[0]?.kind === 'bar' ? 'bar' : 'scene';
  }
  return { boxes, method };
}
export async function subCleanMeta(E) {
  if (!exists(E.p('편집/AI컷.json'))) throw new StepError('1차 컷이 먼저예요.');
  const st = styleOf(E), lay = layOf(st), plan = readJson(E.p('편집/AI컷.json'));
  const base = markBase(E, st);
  return { w: W, h: H, vx: lay.vx || 0, vy: lay.vy, vw: lay.vw || W, vh: lay.vh, dur: plan.duration, base, subClean: E.s.subClean || null };
}
export async function detectSubClean(E, ctx = QUIET, { strict = false, ai = false } = {}) {
  if (!exists(E.p('편집/AI컷.json'))) throw new StepError('1차 컷이 먼저예요.');
  const st = styleOf(E), lay = layOf(st), baseRel = layBase(st);
  const baseFile = exists(E.p(baseRel)) ? E.p(baseRel) : E.p('편집/AI1차컷.mp4');
  if (!exists(baseFile)) throw new StepError('1차 컷 영상이 없어요.');
  const { frames, SW, SH, dur } = await sampleViewportFrames(baseFile, lay, 10, ctx);
  if (!ai) {
    const res = detectBurnedOnFrames(frames, SW, SH, lay, { strict });
    if (res.boxes.length || strict) return { boxes: res.boxes, mode: 'auto', found: res.boxes.length > 0, method: res.method };
    return { boxes: [], mode: 'auto', found: false, method: 'none' };
  }
  // AI 정밀 찾기: 깨끗한 컷 영상의 6장면(3x2 시트)을 AI 가 직접 보고 박힌 자막 위치 반환
  const vx = lay.vx || 0, vy = lay.vy, vw = lay.vw || W, vh = lay.vh;
  const sheet = E.p(AN, 'subclean_sheet.jpg');
  fs.mkdirSync(E.p(AN), { recursive: true });
  const fps = Math.max(0.1, Math.min(6 / Math.max(0.5, dur), 2));
  await ff(['-y', '-i', baseFile, '-vf', `fps=${fps.toFixed(4)},crop=${vw}:${vh}:${vx}:${vy},scale=540:-2,tile=3x2`, '-frames:v', '1', '-q:v', '3', sheet], ctx);
  const j = await askClaude(E, ctx, `너는 영상 편집자다. 아래 이미지는 원본 영상 클립에서 뽑은 6개 프레임(3x2 타일)이다.
Read 도구로 ${sheet} 를 보고, 원본 영상에 이미 박혀 있는 자막(영어 자막, 외국어 자막, 번역, 아래 검은 여백의 자막 포함)이 있는 영역을 찾아라.
- 좌표는 각 타일 안에서의 비율 0~1: [x0, y0, x1, y1] (x0<x1, y0<y1).
- 글자 전체(위아래 여유 포함)가 들어가되, 검은 여백 위의 자막이면 위쪽 밝은 영상 영역을 건드리지 않게 검은 여백 안으로 잡는다.
- 박힌 자막이 전혀 없으면 빈 배열 [].
JSON 하나만 답해라: {"boxes":[[x0,y0,x1,y1]]}`,
    x => !Array.isArray(x?.boxes) || x.boxes.length > 3 || x.boxes.some(b => !Array.isArray(b) || b.length < 4 || !ok01(b[0], b[2]) || !ok01(b[1], b[3])) ? 'boxes 는 [[x0,y0,x1,y1], ...] (0~1, 최대 3개) 여야 해요.' : '');
  const rawBoxes = j.boxes.map(([x0, y0, x1, y1]) => ({
    x: ev2(vx + x0 * vw, vx, vx + vw - 16),
    y: ev2(vy + y0 * vh, vy, vy + vh - 12),
    w: ev2((x1 - x0) * vw, 16, vw),
    h: ev2((y1 - y0) * vh, 12, vh),
    kind: 'auto',
  }));
  const boxes = analyzeBoxesOnFrames(frames, SW, SH, rawBoxes, lay);
  return { boxes, mode: 'auto', found: boxes.length > 0, method: boxes.length ? 'ai' : 'none' };
}
async function autoSubCleanIfNeeded(E, ctx, st, plan) {
  if (E.s.subClean) return false;   // 이미 사용자가 정했거나 명시적으로 끔(off)
  const lay = layOf(st), baseRel = layBase(st);
  if (lay !== LAY.mat) {
    const t = f => { try { return fs.statSync(E.p(f)).mtimeMs; } catch { return 0; } };
    if (t(baseRel) < t('편집/AI컷.json')) await renderCut(E, ctx, source(E), lay, baseRel);
  }
  const baseFile = exists(E.p(baseRel)) ? E.p(baseRel) : E.p('편집/AI1차컷.mp4');
  if (!exists(baseFile)) return false;
  try {
    const { frames, SW, SH } = await sampleViewportFrames(baseFile, lay, 10, ctx);
    const det = detectBurnedOnFrames(frames, SW, SH, lay, { strict: true });
    if (!det.boxes.length) return false;
    E.s.subClean = { mode: 'auto', off: false, auto: true, boxes: det.boxes };
    ctx.log(`원본 영상에 박힌 자막 ${det.boxes.length}곳을 자동 감지해 자연스럽게 없애요.`);
    if (exists(E.p('편집/AI스타일.json'))) {
      const sty = readJson(E.p('편집/AI스타일.json'));
      await render(E, ctx, st, plan, { ...sty, captions: [] }, '편집/AI스타일본.mp4');
    }
    return true;
  } catch (e) { if (e instanceof StopError) throw e; return false; }
}

// 화면 틀: 영상 칸 y(vy)·높이(vh)·바탕. mat 이 기본 (1차 컷은 늘 이 틀로 만들고, 다른 틀은 스타일을 입힐 때 같은 컷으로 다시 그려요)
// 전체화면 틀 아래 자막 바닥: 경기 화면 안에서 살짝 아래 (예전 1250). 1340 = 오른쪽 아래 마스코트(위 1362) 바로 위 (2026-12-15 사용자: "살짝 아래로, 화면 안에")
export const CAP_Y_FULL = 1330;
const MASCOT = { w: 270, x: W - 270 - 22, y: 1362, rise: 150 };   // 오른쪽 아래 채널 마스코트(+@핸들 띠) 자리 (mat 틀)
// TOP 5 양식 (skin toplist) 화면 틀: 경기 영상을 꽉 차게 (2026-12-17 사용자: "실제 영상이 너무 작아, 꽉차게"). 위 제목·순위 배지 → 영상 1080x1120 → 아래 선수·기술 이름표
const TOP_LAY = { vy: 290, vh: 1120, bg: 'blur', key: 'top' };
const TOP_MASCOT_Y = TOP_LAY.vy + TOP_LAY.vh - 260;   // 김대리 구석 마스코트: mat 틀처럼 경기 화면 오른쪽 아래 모서리 (이름표와 안 겹치게 영상 안쪽)
// note = REACTS 노트 (post 틀의 레슬링 브랜드판): 크림 줄노트 위에 양옆 60px 여백을 둔 영상 카드 (vx·vw)
const LAY = { mat: { vy: VY, vh: VH, bg: 'black' }, full: { vy: 0, vh: H, bg: 'black' }, rank: { vy: 430, vh: 608, bg: 'blur' }, post: { vy: 500, vh: 866, bg: 'white' },
  neon: NEON_LAY, why: WHY_LAY,
  note: { vy: 540, vh: 800, vx: 60, vw: 960, bg: 'cream', key: 'note' },
  // band = 제목 띠 + 꽉 찬 영상 (api 112, 레퍼런스 쇼츠 qJexHDcgxM8): 위 검은 띠는 제목 두 줄 자리만, 그 아래는 화면 끝까지 영상
  band: { vy: 330, vh: 1590, bg: 'black', key: 'band' },
  // card = 💬 수다 리액션: 검은 바탕 위 둥근 모서리(r) 영상 카드
  card: { vy: 320, vh: 1286, vx: 60, vw: 960, bg: 'black', key: 'card2', r: 128, edge: 1 } };
LAY.top = TOP_LAY;
export const BAND_TY = [180, 272];   // 띠 안 제목 두 줄 가운데 y
const bandable = st => !st.stepsMode && !st.xray && st.skin !== 'reacts' && st.skin !== 'clean' && (!st.lay || st.lay === 'mat' || st.lay === 'full');
const layOf = st => st.skin === 'toplist' ? LAY.top : st.skin === 'reacts' ? LAY.note : st.band && bandable(st) ? LAY.band : LAY[st.lay] || LAY.mat;
// 다른 틀의 1차 컷 파일 (틀마다 따로 그려 둬요)
const layBase = st => { const L = layOf(st); return L === LAY.mat ? '편집/AI1차컷.mp4' : `편집/AI1차컷_${L.key || st.lay}.mp4`; };
// 슬로우 넣기/빼기 (스타일 선택 단계 스위치, E.s.slow = auto | on | off). Claude 가 짠 원래 컷(cuts0)은 남겨 두고 거기서 다시 만들어요
//  off: 슬로우 컷 중 원속도 컷과 겹치는 다시 보기는 빼고, 나머지는 원속도로 / on: 슬로우가 하나도 없으면 가장 긴 본 장면 끝 2.5초를 0.4배로 한 번 더 / auto: 원래 컷 그대로
export function applySlow(E, plan) {
  const mode = E.s.slow === 'off' || E.s.slow === 'on' ? E.s.slow : 'auto', cl = x => JSON.parse(JSON.stringify(x));
  if (!plan.cuts0 || !plan.slowMode) plan.cuts0 = cl(plan.cuts);
  let cuts = cl(plan.cuts0);
  const slow = c => (+c.speed || 1) < 1;
  if (mode === 'off') {
    const full = cuts.filter(c => !slow(c));
    cuts = cuts.filter(c => !slow(c) || !full.some(f => +c.a >= +f.a - 0.3 && +c.b <= +f.b + 0.3)).map(c => slow(c) ? { ...c, speed: 1, role: c.role === 'slow' || c.role === 'setup' ? 'main' : c.role } : c);
  } else if (mode === 'on' && !cuts.some(slow) && cuts.length) {
    const mid = cuts.length > 2 ? cuts.slice(1, -1) : cuts, play = mid.filter(c => c.role !== 'who'), body = play.length ? play : mid, m = body.reduce((x, c) => (c.b - c.a) > (x.b - x.a) ? c : x), i = cuts.indexOf(m);
    cuts.splice(i + 1, 0, { ...m, a: r1(Math.max(+m.a, +m.b - 2.5)), b: +m.b, speed: 0.4, role: 'slow', step: m.step || '다시 보기' });
  }
  const changed = JSON.stringify(cuts) !== JSON.stringify(plan.cuts) || (!!plan.slowMode && plan.slowMode !== mode);
  plan.cuts = cuts; plan.slowMode = mode;
  return changed;
}
// 컷별 프레임 수 (30fps). 누적 시각에서 반올림해서, 컷이 많아도 계획한 시각과 1프레임 넘게 안 벌어져요
export function cutFrames(cuts) {
  let t = 0, n = 0;
  return cuts.map(c => { t += (c.b - c.a) / Math.min(1, Math.max(0.1, +c.speed || 1)); const k = Math.max(1, Math.round(t * 30) - n); n += k; return k; });
}
export async function renderCut(E, ctx, info, lay = LAY.mat, outRel = '편집/AI1차컷.mp4') {
  const VY = lay.vy, VH = lay.vh, VX = lay.vx || 0, VW = lay.vw || W;
  const plan = readJson(E.p('편집/AI컷.json')), pr = await probe(info.file, ctx), hasA = pr.hasAudio, args = [], fc = [];
  const cb = srcArea(plan) ? 0 : Math.min(0.25, Math.max(0, +plan.crop_bottom || 0)), crop = cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : '';
  const frames = cutFrames(plan.cuts);   // 컷마다 정확한 프레임 수: 조금씩 길어지면 뒤로 갈수록 말이 자막보다 늦어져요
  plan.cuts.forEach((c, i) => {
    const s = Math.min(1, Math.max(0.1, +c.speed || 1)), nf = frames[i], sec = (nf / 30).toFixed(5);
    args.push('-ss', String(c.a), '-t', (c.b - c.a + 0.1).toFixed(3), '-i', info.file);
    // 화면 잡기 (작업판 장면 편집기): 확대한 만큼 크게 채운 뒤, 고른 위치(panX·panY)로 화면 칸만큼 잘라요. 기본(1·가운데) = 예전과 같아요
    const fr = cutFrameOf(c), zw = 2 * Math.round(VW * fr.zoom / 2), zh = 2 * Math.round(VH * fr.zoom / 2);
    fc.push(`${srcPre(burnAt(c.role === 'who' ? faceSafe(plan) : plan, +c.a, +c.b), pr, `[${i}:v]`, 'r' + i, lay === LAY.card)}${crop}setpts=(PTS-STARTPTS)/${s},scale=${zw}:${zh}:force_original_aspect_ratio=increase,crop=${VW}:${VH}:(iw-ow)*${fr.panX.toFixed(4)}:(ih-oh)*${fr.panY.toFixed(4)},fps=30,tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${nf},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[v${i}]`);
    const at = []; let x = s; while (x < 0.5) { at.push('atempo=0.5'); x /= 0.5; } if (x < 0.999) at.push(`atempo=${+x.toFixed(3)}`);
    // 슬로우 구간은 배경음 없이 (늘어진 현장음은 지저분해요)
    fc.push(hasA && s >= 1 ? `[${i}:a]asetpts=PTS-STARTPTS${at.length ? ',' + at.join(',') : ''},aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${sec},asetpts=PTS-STARTPTS[a${i}]`
      : `anullsrc=r=48000:cl=stereo,atrim=0:${sec}[a${i}]`);
  });
  fc.push(`${plan.cuts.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${plan.cuts.length}:v=1:a=1[cv][ca]`, lay.bg === 'blur'
    ? `[cv]split[cf][cb];[cb]scale=-2:${H},crop=${W}:${H},boxblur=28:2,eq=brightness=-0.3[bb];[bb][cf]overlay=0:${VY}[vo]`
    : `[cv]pad=${W}:${H}:${VX}:${VY}:${lay.bg === 'white' ? 'white' : lay.bg === 'cream' ? '0x' + BRAND_C.paper : 'black'}[vo]`);
  ctx.log(outRel === '편집/AI1차컷.mp4' ? '1차 컷 렌더링…' : '고른 스타일의 화면 틀로 컷을 다시 그려요…');
  await ff([...args, '-filter_complex', fc.join(';'), '-map', '[vo]', '-map', '[ca]', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', E.p(outRel)], ctx);
  let t = 0; plan.cuts.forEach(c => { const d = (c.b - c.a) / Math.min(1, Math.max(0.1, +c.speed || 1)); c.out = [r1(t), r1(t + d)]; t += d; });
  plan.duration = r1(t); writeJson(E.p('편집/AI컷.json'), plan);
  if (outRel !== '편집/AI1차컷.mp4') { const now = new Date(); fs.utimesSync(E.p(outRel), now, now); }   // 틀 컷이 AI컷.json 보다 새것으로 (다음 렌더에 또 그리지 않게)
  ctx.log(`1차 컷 완성 (${plan.duration}초) · 인트로 ${plan.cuts[0].out.join('~')}초 · 아웃트로 ${plan.cuts[plan.cuts.length - 1].out.join('~')}초`);
}

// ---------- 작업판 장면 편집기 (api 110): 원본 한 장면 사진 · 컷 고치기 · 화면 칸 ----------
// 원본 t초 장면 (1차 컷과 같은 전처리: 위아래 여백 자르기만) → 편집/컷프레임/<t>.jpg (0.1초 단위로 남겨 둬요)
export async function cutFrame(E, t, ctx = {}) {
  const info = source(E), plan = exists(E.p('편집/AI컷.json')) ? readJson(E.p('편집/AI컷.json')) : {}, pr = await probe(info.file, ctx);
  const tt = Math.max(0, Math.min(Math.max(0, (pr.duration || 0) - 0.05), +t || 0)), rel = `편집/컷프레임/${tt.toFixed(1)}.jpg`;
  if (exists(E.p(rel))) return E.p(rel);
  fs.mkdirSync(E.p('편집/컷프레임'), { recursive: true });
  const ar = srcArea(plan), cb = ar ? 0 : Math.min(0.25, Math.max(0, +plan.crop_bottom || 0)), sh = pr.height || 0;
  const crop = ar && sh ? `crop=iw:${2 * Math.round((ar[1] - ar[0]) * sh / 2)}:0:${2 * Math.round(ar[0] * sh / 2)},` : cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : '';
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(tt), '-i', info.file, '-frames:v', '1', '-vf', `${crop}scale='min(960,iw)':-2`, '-q:v', '4', E.p(rel)], ctx);
  return E.p(rel);
}
// 작업판에서 고친 컷 검사: 컷 수 그대로, 빼기(del)·시작/끝(a,b)·확대·위치만. 길이가 바뀌었는지(timing)도 알려 줘요
export function cutEdits(plan, edits) {
  const cuts = plan && plan.cuts || [];
  if (!Array.isArray(edits) || edits.length !== cuts.length) throw new StepError('컷 수가 달라요. 작업판을 새로고침해 주세요.');
  let timing = false;
  const out = cuts.map((c, i) => { const e = edits[i] || {}; if (e.del) { timing = true; return null; }
    const a = Math.round(+e.a * 100) / 100, b = Math.round(+e.b * 100) / 100;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0) throw new StepError(`${i + 1}번 장면 시간이 이상해요.`);
    if (b - a < 0.3) throw new StepError(`${i + 1}번 장면이 너무 짧아요 (0.3초 이상).`);
    if (b - a > 90) throw new StepError(`${i + 1}번 장면이 너무 길어요 (90초까지).`);
    if (Math.abs(a - c.a) > 0.005 || Math.abs(b - c.b) > 0.005) timing = true;
    const f = cutFrameOf(e); return { ...c, a, b, zoom: +f.zoom.toFixed(3), panX: +f.panX.toFixed(4), panY: +f.panY.toFixed(4) }; }).filter(Boolean);
  if (!out.length) throw new StepError('장면을 하나 이상 남겨 주세요.');
  return { cuts: out, timing };
}
export function saveCutEdits(E, edits) {
  if (!exists(E.p('편집/AI컷.json'))) throw new StepError('1차 컷을 먼저 만들어 주세요.');
  const plan = readJson(E.p('편집/AI컷.json')), r = cutEdits(plan, edits);
  plan.cuts = r.cuts; plan.cuts0 = JSON.parse(JSON.stringify(r.cuts)); plan.slowMode = E.s.slow === 'off' || E.s.slow === 'on' ? E.s.slow : 'auto'; plan.edited = Date.now();
  writeJson(E.p('편집/AI컷.json'), plan); return r;
}
export const cutBoxOf = E => { try { const L = layOf(styleOf(E)); return { w: W, h: H, vy: L.vy, vh: L.vh, vx: L.vx || 0, vw: L.vw || W }; } catch { return null; } };

// ---------- 4. 스타일 입히기 / 5. 자막: Claude 가 AI완성.json 을 쓰고 그려요 ----------
// 동그라미·화살표 좌표 정리: 화살표를 x1,y1,x2,y2 로 주면 끝점(x2,y2)을 x,y 로, 0~100 은 % 로 보고 0~1 로. 그래도 0~1 밖이면 그 이펙트만 빼요.
export function fixFxXY(fx) {
  const pct = v => v == null || v === '' || !Number.isFinite(+v) ? v : +v > 1 && +v <= 100 ? +v / 100 : +v;
  return fx.filter(f => {
    const o = f && f[2]; if (!o || !['ring', 'arrow'].includes(o.type)) return true;
    if (o.type === 'arrow' && (o.x == null || o.y == null) && o.x2 != null && o.y2 != null) { o.x = o.x2; o.y = o.y2; }
    o.x = pct(o.x); o.y = pct(o.y);
    return Number.isFinite(+o.x) && Number.isFinite(+o.y) && +o.x >= 0 && +o.x <= 1 && +o.y >= 0 && +o.y <= 1;
  });
}
const fineList = E => { try { return fs.readdirSync(E.p(AN)).filter(f => f.startsWith('fine_')).sort().map(f => E.p(AN, f)).join(', '); } catch { return ''; } };
// TOP 5 정확도 (2026-12-17 사용자: "정확한 순위와 기술 및 이름이 제일 중요, TOP 5 는 무조건"): 순위마다 근거(7번째 칸)가 있어야 하고,
// 선수 이름을 적었으면 근거에 그 선수 이름(영문 성이나 한글 이름)이 나와야 해요 = 점수판·자막·조사 어디서 봤는지. 못 대면 이름은 비워요 (작업판에 "확인 안 됨"으로 떠요)
export function topProof(x) {
  const pf = String(x[6] || '').trim(), kr = String(x[2] || '').trim(), en = String(x[4] || '').trim();
  if (pf.length < 6) return '근거(마지막 칸)가 없어요. 선수·기술 이름을 어디서 확인했는지 적어라 (점수판·이름 자막·원본 라벨·조사 A·B). 확인 못 한 선수 이름은 "" 로 비운다.';
  if (kr || en) { const low = pf.toLowerCase(), sur = en.split(/\s+/).filter(w => w.length >= 3).pop() || '', kp = kr.split(/\s+/).filter(w => w.length >= 2);
    if (!((sur && low.includes(sur.toLowerCase())) || kp.some(w => pf.includes(w)))) return `선수 "${kr || en}" 를 근거에서 확인할 수 없어요. 근거에 그 이름이 보인 곳(점수판 글자·이름 자막·조사 A·B 의 대회·상대)을 적거나, 확인 못 했으면 선수 이름을 "" 로 비운다.`; }
  return '';
}
export function checkFinal(plan, needCaps, st = {}) {
  const d = plan.duration, inT = (a, b) => a >= 0 && b > a && b <= d + 0.6, in01 = v => +v >= 0 && +v <= 1;
  return j => {
    if (!needCaps && st.skin === 'talk') j.fx = [];   // 수다 리액션은 동그라미·라벨 없음
    if (!needCaps && Array.isArray(j.fx)) j.fx = fixFxXY(j.fx).filter(f => !(f && f[2] && f[2].type === 'pop'));   // 점수 팝업은 어떤 스타일이든 자동으로 넣지 않아요   // 좌표 모양이 달라도 다시 묻지 않고 맞춰요 (화살표 x1~y2 → 끝점, % → 비율, 못 고치면 그 이펙트만 빼기)
    if (!needCaps) for (const [i, f] of (j.fx || []).entries()) if (f && f[2] && ['ring', 'arrow'].includes(f[2].type) && !(in01(f[2].x) && in01(f[2].y))) return `fx ${i + 1}번 x, y 는 0~1 이어야 해요.`;
    if (!needCaps) for (const [i, f] of (j.fx || []).entries()) if (f && f[2] && f[2].type === 'ring') {
      const ringLim = st.en ? 20 : 8;
      if (f[2].t != null && [...String(f[2].t)].length > ringLim) return `fx ${i + 1}번 동그라미 이름(t)이 길어요 (${st.en ? '16자 안팎 영문' : '6자 안팎'}).`;
      if (f[2].r != null && !(+f[2].r >= 0.04 && +f[2].r <= 0.3)) return `fx ${i + 1}번 r 은 0.07~0.16 사이로 주세요.`;
    }
    if (!needCaps && st.lay === 'rank') {
      const rankLim = st.en ? 28 : 14;
      const r = j.ranks, top = st.skin === 'toplist'; if (!Array.isArray(r) || !top && (r.length < 2 || r.length > 5)) return top ? `ranks 는 컷 개수(${plan.cuts.length}개)만큼 있어야 해요.` : 'ranks 가 2~5개 있어야 해요.';   // TOP 5 양식은 컷 개수가 기준 (컷이 6개면 2~5개 규칙과 부딪혀 어떤 답도 통과 못 했어요, api 187)
      if (st.skin === 'toplist') {   // TOP 5 양식: 순위 = 컷 하나씩, 선수 이름은 모르면 비워도 되고 기술 이름은 꼭
        if (r.length !== plan.cuts.length) return `ranks 는 컷 개수(${plan.cuts.length}개)와 같아야 해요 (컷 하나 = 순위 하나).`;
        for (const [i, x] of r.entries()) { if (!inT(x[0], x[1])) return `ranks ${i + 1}번 시각이 0~${d}초 밖이에요.`;
          if ([...String(x[2] || '')].length > rankLim) return `ranks ${i + 1}번 선수 이름이 길어요 (${rankLim - 2}자 이내).`;
          if (!x[3] || [...String(x[3])].length > rankLim) return `ranks ${i + 1}번 기술 이름이 없거나 길어요 (${rankLim - 2}자 이내).`;
          if (!x[2] && !x[3]) return `ranks ${i + 1}번에 선수나 기술 이름이 있어야 해요.`;
          const bad = topProof(x); if (bad) return `ranks ${i + 1}번(${r.length - i}위): ${bad}`; }
      } else
      for (const [i, x] of r.entries()) { if (!inT(x[0], x[1])) return `ranks ${i + 1}번 시각이 0~${d}초 밖이에요.`; if (!x[2] || String(x[2]).length > rankLim) return `ranks ${i + 1}번 이름이 없거나 길어요 (${rankLim - 2}자 이내).`; }
    }
    if (!needCaps && st.skin === 'file') {
      const pLim = st.en ? { name: 24, fields: [['en', 28], ['from', 34], ['sig', 22], ['best', 34], ['line', 36]], move: 24 } : { name: 12, fields: [['en', 24], ['from', 22], ['sig', 12], ['best', 22], ['line', 20]], move: 12 };
      const p = j.player; if (!p || !p.name || [...String(p.name)].length > pLim.name) return `player.name 이 없거나 길어요 (${pLim.name}자 이내).`;
      for (const [k, n] of pLim.fields) if (p[k] && [...String(p[k])].length > n) return `player.${k} 가 길어요 (${n - 2}자 이내).`;
      const m = j.moves; if (!Array.isArray(m) || m.length < 2 || m.length > 5) return 'moves 가 2~5개 있어야 해요.';
      for (const [i, x] of m.entries()) { if (!inT(x[0], x[1])) return `moves ${i + 1}번 시각이 0~${d}초 밖이에요.`; if (!x[2] || [...String(x[2])].length > pLim.move) return `moves ${i + 1}번 기술 이름이 없거나 길어요 (${pLim.move - 2}자 이내).`; }
    }
    const noteLim = st.en ? 48 : 24, titleLim = st.en ? 36 : 16, capLim = st.en ? 36 : 18;
    if (!needCaps && st.lay === 'post' && (!j.note || String(j.note).length > noteLim)) return `note 가 없거나 길어요 (${noteLim - 4}자 이내).`;
    if (!needCaps) {
      if (!j.frame || !j.frame.l1 || !j.frame.l2) return 'frame.l1, frame.l2 가 있어야 해요.';
      if (j.frame.l1.length > titleLim || j.frame.l2.length > titleLim) return `위 제목 한 줄이 너무 길어요 (${titleLim - 2}자 안팎).`;
    }
    if (!needCaps && st.stepsMode) {
      if (d>3 && !(j.fx||[]).some(x=>x?.[2]?.type==='ring' && x[0]>=IN_D && x[0]<d-.3 && holdOf(x[2])>0)) return 'Mark a visible technique entry with a ring after 2.2 seconds and before the final 0.3 seconds.';
      const labels=(j.fx||[]).filter(x=>x?.[2]?.type==='label');
      if(labels.length!==4 || labels.some(([a,,f],i)=>!f.k || !f.s || a<0.5 || (i && a<=labels[i-1][0])))
        return 'Provide four ordered label entries with k and s after the opening hook.';
      if(st.en && labels.some(x=>/[가-힣]/.test([x[2].why,x[2].key].join(' ')))) return 'Write science notes in English.';
    }
    if (!needCaps && st.en) {
      const hasKo = v => /[가-힣]/.test(String(v ?? ''));
      const koHits = [j.frame?.l1, j.frame?.l2, j.note, ...(j.fx || []).flatMap(x => [x?.[2]?.t, x?.[2]?.k, x?.[2]?.s]),
        ...(j.player ? [j.player.name, j.player.en, j.player.from, j.player.sig, j.player.best, j.player.line] : []),
        ...(j.moves || []).map(x => x?.[2])].some(hasKo);
      if (koHits) return '영어 채널(yt-asia)입니다. 화면 제목·라벨·동그라미 이름표는 영어로만 써 주세요 (한글 금지).';
    }
    if (!needCaps) for (const [i, f] of (j.fx || []).entries()) if (!inT(f[0], f[1]) || !f[2] || !f[2].type) return `fx ${i + 1}번이 이상해요 (시각 0~${d}초, type 필요).`;
    if (!needCaps) return '';
    const c = j.captions || [];
    if (c.length < 4) return '자막이 너무 적어요.';
    for (const [i, x] of c.entries()) {
      if (!inT(x[0], x[1])) return `자막 ${i + 1}번 시각이 0~${d}초 밖이에요.`;
      if (String(x[2]).split(/\n|\\n/).some(l => l.replace(/\[\[|\]\]/g, '').length > capLim)) return `자막 ${i + 1}번 한 줄이 ${capLim - 2}자를 넘어요.`;
      if (st.en && /[가-힣]/.test(String(x[2] || ''))) return '영어 채널(yt-asia)입니다. 자막은 영어로만 써 주세요 (한글 금지).';
    }
    if (c[0][0] > 0.3) return '첫 자막(인트로 후크)이 0초에 시작해야 해요.';
    if (c[c.length - 1][1] < d - 1.5) return '마지막 자막(아웃트로 후크)이 영상 끝까지 가야 해요.';
    return '';
  };
}
const common = (E, st, info, plan, noTr = false) => `${st.en ? `You are the editor for the English ${st.genre} shorts channel "${st.name || 'ASIAN WRESTLING'}" (${st.handle || '@asianwrestlingfilm'}).` : `너는 한국어 ${st.genre} 쇼츠 채널${st.name ? ` "${st.name}"` : ''}의 편집 작가다.`}
원본: "${info.title}" (${info.channel}) ${info.url}
1차 컷 편집안 (cuts 의 out = 완성 영상의 [시작초, 끝초], a/b = 원본 초, moments = 원본 시각에 보이는 것). 완성 영상 길이 ${plan.duration}초:
${JSON.stringify({ moments: plan.moments, cuts: plan.cuts, who: plan.who }, null, 1)}
${storyTxt(plan)}
프레임 시트 (Read 로 확인):
${plan.sheets || `원본 ${r1(plan.window[0])}초부터 0.2초 간격, 5x5 타일: ${fineList(E)}`}
${!noTr && transcript(E, info) ? '영어 중계 자막(원본 시각):\n' + transcript(E, info) : ''}
말투: ${st.tone}
${st.voice ? '화자: ' + st.voice + '\n' : ''}${(st.rules || []).map(r => '- ' + r).join('\n')}
${memoBlock(E, '  - 위 제목·후크(인트로)·결(아웃트로)·[[강조어]]는 메모의 포인트로 잡는다. 메모가 말하는 장면이 나올 때 그 정보를 자막에 살린다.')}사실은 ${memoOf(E) ? '위 핵심 메모, ' : ''}화면/중계 자막에서 확인된 것, 또는 조사 파일 ${E.p('조사/research.md')} 의 A·B 등급만 쓴다. 확인 못 한 숫자/기록/과장은 쓰지 않는다.
- 1차 컷의 who(등장인물)는 짐작일 수 있다. 선수 이름·국적·소속·대회·나이·점수는 ${memoOf(E) ? '메모·' : ''}화면 글자·중계·조사 A·B 로 확인된 것만 쓰고 (원본 계정 이름·핸들을 선수 이름으로 바꿔 쓰지 않는다), 모르면 "이 선수", "빨간 싱글렛"처럼 화면에 보이는 걸로 부른다. 기술 이름도 확실하지 않으면 동작 그대로 쓴다 ("허리 감고 들기").
시각은 모두 완성 영상 기준 초.${st.en ? `\n[ENGLISH CHANNEL RULE — MANDATORY] This is an English YouTube channel (${st.handle || '@asianwrestlingfilm'}). ALL viewer-facing text (frame.l1, frame.l2, fx label.k/label.s, fx ring.t, ranks, player, moves, note, captions) MUST be in crisp, natural English ONLY — ZERO Korean characters. Keep ring.t short (1-3 English words, e.g. "Waist Lock", "Hip Defense", "Body Lift", "Wrist Control").` : ''}`;

// ---------- 레퍼런스 쇼츠 분석 (작업판에 먼저 보여 주고, 고르면 그대로 적용) ----------
// ~/Desktop/유투브/레퍼런스/<영상ID>/ 에 ref.mp4, 시트/, 장면/, analysis-sport.json|analysis-talk.json
export const refDir = id => path.join(HOME, 'Desktop/유투브/레퍼런스', id);
export const refKind = ch => AI_STYLES[CH_STYLE[ch] || 'yt-mat'].kind !== 'sport' ? 'talk' : 'sport';
// (조회수는 로그인 필요 없어서 --ignore-config: 맥의 yt-dlp 설정에 쿠키 옵션이 있어도 안 막혀요)
// 스타일 선택 묶음용: 슬로우를 쓰는 쇼츠인지 (분석 글의 리듬·이펙트·강조에서 · 적용 팁은 우리 쪽 제안이라 뺌), 조회수 (meta.json 에 7일 캐시, yt-dlp 로 뒤에서 받아요)
export const refSlow = a => [a.rhythm, ...['effects', 'emphasis'].flatMap(k => Array.isArray(a[k]) ? a[k] : [])].map(x => typeof x === 'string' ? x : JSON.stringify(x || ''))
  .some(t => /슬로우|슬로모|slow[\s-]?mo|SLOW|느린\s*재생|0\.5\s*배|x0\.5/i.test(t) && !/(슬로우|slow)[^.,;]{0,20}(없음|없이|안 씀|안 쓰|쓰지 않|최소|금지)|모두 없음/i.test(t));
const refViewQ = new Set(); let refViewBusy = false;
export function refViews(id) {
  let m = {}; try { m = readJson(path.join(refDir(id), 'meta.json')); } catch {}
  if (!(Date.now() - (+m.viewsAt || 0) < 7 * 864e5)) { refViewQ.add(id); pumpRefViews(); }
  return Number.isFinite(+m.views) && m.views !== null ? +m.views : null;
}
async function pumpRefViews() {
  if (refViewBusy) return; refViewBusy = true;
  try {
    while (refViewQ.size) {
      const id = refViewQ.values().next().value; refViewQ.delete(id);
      let v = NaN; try { v = parseInt((await run(YTDLP, ['--ignore-config', '--skip-download', '--no-warnings', '--no-playlist', '-O', '%(view_count)s', 'https://www.youtube.com/shorts/' + id], {})).out.trim(), 10); } catch {}
      const f = path.join(refDir(id), 'meta.json'); let m = {}; try { m = readJson(f); } catch {}
      fs.mkdirSync(refDir(id), { recursive: true }); writeJson(f, { ...m, ...(Number.isFinite(v) ? { views: v } : {}), viewsAt: Date.now() });
    }
  } finally { refViewBusy = false; }
}
// 내장 레퍼런스: 분석을 미리 써 둔 쇼츠 (모든 맥에서 바로 고를 수 있어요). 실행기가 '다시 분석'하면 그 파일이 우선.
// 32BtVOUel_U = 캠터리 "지옥주간 … 조준호가 쳐다본 곳" (12/22, Daniel): 대화 많고 유머러스한 영상용. 겉은 한국 예능 쇼츠 모양 yt-talk 틀 (검은 띠 제목 + 꽉 찬 영상 + 큰 테두리 자막).
export const BUILTIN_REFS = {
  '32BtVOUel_U': { title: '지옥주간 하루도 안 쉬고 스쿼트 200kg 든 조준호가 쳐다본 곳', dur: 37, at: 1798034400000, kind: 'sport',
    name: '💬 수다 리액션', desc: '대화 많고 유머러스한 영상에 좋은 스타일 · 둥근 영상 카드 + 핵심어가 쌓이는 색깔 자막 + 암전 펀치 + 웃음 꼬리',
    summary: '말을 핵심어로 줄여 한 줄씩 쌓고 편집자 괄호 한마디를 붙인 뒤, 제일 웃긴 말은 암전으로 다시 보여 줘서 그냥 수다도 예능처럼 웃긴다.',
    hook: { t: [0, 3], what: '검은 바탕 + 둥근 영상 카드, 위 제목 2줄(흰 + 초록 "…ㅋㅋ") 고정 + 첫 핵심어 자막 + 작은 괄호 "(철강왕 내구성ㅋ)"', why: '제목이 "뭘 봤길래?" 하고 떡밥을 걸고, 답은 끝의 암전에서만 나옴', shot: 1 },
    rhythm: '37초에 컷 7개. ① 깔기(0~45%, 한 사람의 자랑, 2~4초 컷) → ② 받기(~65%) → ③ 찌르기(~72%, 슬쩍 한마디) → ④ 당한 쪽 반응(~87%) → ⑤ 암전 펀치(약 3초) → ⑥ 웃음 꼬리.',
    cuts: { times: [6.2, 16.2, 24.7, 26.5, 32.4, 35.8], count: 7, avg: 5.3 },
    timeline: [
      [0.5, 'hook', '① 깔기: 첫 핵심어 "지옥주간" + 작은 괄호 "(철강왕 내구성ㅋ)"', '첫 단어부터 센 단어 + 편집자 드립'],
      [4.5, 'text', '말하는 순서대로 한 줄씩 쌓임: "지옥주간 / 하루도"', '말 속도대로 읽혀서 소리 없이도 따라감'],
      [7.5, 'text', '"다 하루 / 아웃됨" 펀치 단어만 빨강', '색만 바뀌어도 웃음 포인트가 보임'],
      [10.5, 'text', '"스쿼트 / 200 무탈" 민트 다음 줄은 노랑', '숫자 = 믿음 + 자랑 포인트'],
      [13.5, 'text', '"대표팀서 / 수술 0회" + 괄호 "(국대 유일 기록!)"', '한 박자 = 한 컷, 새 박자엔 새 괄호'],
      [19.5, 'cut', '② 받기: 듣는 사람 얼굴로 컷 "이것도 / 튼튼하게 태어난거"', '상대 리액션으로 판을 넘김'],
      [21.5, 'text', '③ 찌르기: "유리몸도" + 괄호 "(슬쩍 눈빛 발사ㅋ)"', '슬쩍 던진 한마디가 사건'],
      [27.5, 'cut', '④ 당한 쪽 반응: "그걸 왜 / 저쪽으로?!"', '눈빛이 누구를 향했는지 따지며 판이 커짐'],
      [33.5, 'reveal', '⑤ 암전: 검은 카드에 작은 글씨 2줄, 둘째 줄 빨강, 소리는 계속', '그림을 빼서 펀치라인 글자만 보게 함'],
      [36.3, 'reveal', '⑥ 웃음 꼬리: 웃는 얼굴 아래에 "(스튜디오 초토화ㅋ)" + 노란 ㅋㅋㅋ', '웃음으로 닫아서 다시 보기·공유를 부름'],
    ],
    emphasis: ['자막은 말 그대로가 아니라 핵심어 요약 (한 줄 2~6글자), 말하는 순서대로 1줄 → 2줄 → 3줄 쌓임', '흰 줄과 색 줄(노랑·민트·빨강)을 섞고 노랑·빨강 줄엔 같은 색 밑줄, 같은 색으로 번지는 테두리', '박자마다 위에 작은 괄호 한마디 "(…ㅋ)" = 편집자 코멘트', '자막은 얼굴을 피해 박자마다 자리를 옮김 (왼쪽 위 / 왼쪽 아래 / 오른쪽 아래)', '위 2줄 제목은 끝까지 고정, 둘째 줄은 "…ㅋㅋ"'],
    effects: ['줌·흔들림·플래시·효과음·스티커 없음', '펀치라인은 약 3초 암전 + 작은 글씨, 소리는 계속', '맨 끝은 웃는 얼굴 + 괄호 한마디 + 노란 ㅋㅋㅋ', '동그라미·화살표 없음'],
    attention: ['첫 핵심어를 0초에 띄우기', '말하면서 남을 쳐다보거나 손짓하는 순간에 괄호 한마디', '대답·반박하는 사람이 나오면 바로 그 얼굴로 컷', '제목의 답은 암전에서만 공개', '끝은 웃는 얼굴 + ㅋㅋㅋ 웃음 꼬리'],
    apply: ['대화·인터뷰·수다가 많은 레슬링 영상(선수 인터뷰, 팟캐스트, 코치 잔소리, 퇴근 후 체육관 수다)에 쓴다', '흐름: 깔기 → 받기 → 찌르기 → 당한 쪽 반응 → 암전 펀치 → 웃음 꼬리(자동)', '겉: 검은 바탕 + 둥근 영상 카드 + 위 제목 2줄(흰 + 초록) + 아래 MAT STORY 한 줄', '괄호 한마디는 김대리 말투: 놀리지 말고 같이 웃는 톤', '대사는 영상에서 실제로 한 말만 줄여 쓴다. 지어내지 않는다', '경기 기술 해설이 중심이면 이 스타일 말고 BREAKDOWN·NO WAY 를 쓴다'] },
  // 40bZ2B6srcs = 미라디제이 (12/30, Daniel): 말이 많고 주고받는 토크용. 수다 리액션과 같은 카드 틀 + tiki
  '40bZ2B6srcs': { title: '영양제 먹고 응급실 온 여자', dur: 25, at: 1798609000000, kind: 'sport', tiki: true,
    name: '💬 토크 티키타카', desc: '말이 많고 주고받는 토크에 좋은 스타일 · 수다 리액션과 같은 카드 틀 + 계단처럼 쌓이는 실제 대사 + 색이 번지는 강조 줄 + 중간 암전',
    summary: '실제 대사를 짧게 끊어 묻는 말과 받는 말을 계단처럼 쌓고, 어이없는 순간에 화면을 까맣게 해서 대화 박자만으로 끝까지 보게 한다.',
    hook: { t: [0, 1.7], what: '검은 바탕 + 둥근 영상 카드, 기울인 제목 2줄(흰 + 노랑 "근데 …ㅋㅋ") 고정, 0초부터 바로 대사 자막', why: '제목이 앞뒤 안 맞는 반전을 먼저 말해서 "어쩌다가?" 가 궁금해짐', shot: 1 },
    rhythm: '25초 동안 말이 거의 안 끊긴다. 한마디에 한 줄(약 1초마다 새 줄), 말하는 사람 얼굴로 바로 넘기고, 암전 2번(가운데와 3분의 2 지점), 마지막 한마디에서 뚝 끝.',
    cuts: { times: [1, 2.6, 5, 6.9, 10.2, 11.7, 12.5, 15.3, 16.8, 17.9, 20], count: 12, avg: 2 },
    timeline: [
      [0.5, 'hook', '첫 프레임부터 대사 자막, 인사·설명 없음', '사건 한가운데서 시작해 넘길 틈이 없음'],
      [4, 'text', '앞말은 왼쪽 위에 남고 다음 말이 오른쪽 아래에 쌓임', '눈이 대각선으로 내려가며 대화 순서가 바로 읽힘'],
      [6, 'text', '강조 줄만 기울인 흰 글자 + 초록·노랑 번짐 + 밑줄', '글자는 늘 흰색이라 읽기 쉽고 감정만 색으로 보임'],
      [10.6, 'reveal', '되묻는 말에서 화면을 까맣게, 큰 글자 두 줄', '그림을 빼서 어이없는 한마디만 남김'],
      [14.5, 'reveal', '이유가 밝혀지는 말에 분홍 번짐', '반전이 어디인지 소리 없이도 보임'],
      [17, 'reveal', '두 번째 암전: 따지는 말 한 줄', '긴장을 한 번 더 끌어올림'],
      [22.9, 'text', '말이 막힌 표정을 잠깐 그대로 둠', '마지막 한마디 앞의 쉼표'],
      [24, 'loop', '마지막 한마디에서 바로 끝', '여운 없이 끝나 다시 처음으로 돌아감'],
    ],
    emphasis: ['자막은 실제 대사를 짧게 끊은 것, 한마디에 한 줄', '묻는 말 → 받는 말이 왼쪽 위에서 오른쪽 아래로 계단처럼 쌓임', '보통 말은 흰 글자 + 검은 테두리, 강조 줄만 기울인 흰 글자에 색 번짐과 흰 밑줄', '괄호 편집자 한마디 없음', '위 2줄 제목은 기울여서 끝까지 고정, 둘째 줄 노랑'],
    effects: ['줌·흔들림·플래시·스티커 없음', '중간 암전 1~2번, 글자는 크게, 소리는 계속', '동그라미·화살표 없음'],
    attention: ['0초에 센 대사부터', '말하는 사람이 바뀌면 바로 그 얼굴로 컷', '되묻는 순간 암전', '말이 막힌 표정 뒤에 마지막 한마디'],
    apply: ['두 사람 이상이 묻고 답하는 레슬링 토크(인터뷰, 코치와 제자, 체육관 잡담)에 쓴다', '한 사람이 혼자 길게 말하거나 편집자 드립으로 웃길 영상은 수다 리액션을 쓴다', '대사는 영상에서 실제로 한 말만. 지어내지 않는다'] },
};
function builtinRef(id, kind) {
  const b = BUILTIN_REFS[id]; if (!b || b.kind !== kind) return null;
  const P = { ...AI_STYLES['yt-talk'], ...(b.tiki ? { cut: TIKI_CUT, caps: TIKI_CAPS, title: TIKI_TITLE } : {}) }, dir = refDir(id), img = t => { const f = `장면/t_${String(t).replace('.', '_')}.jpg`; return exists(path.join(dir, f)) ? f : ''; };
  const timeline = b.timeline.map(([t, k, what, why]) => ({ t, kind: k, what, why, img: img(t) }));
  const over = { yellow: 'FFE600', red: 'FF3B30',
    tone: P.tone + ' 예능 자막 말투: 짧고 가볍게, 같이 웃는 톤. 사람을 깎아내리거나 놀리지 않는다.',
    cut: P.cut + '\n레퍼런스 컷 리듬을 따른다: ' + b.rhythm,
    caps: P.caps + '\n- 레퍼런스 강조 방식: ' + b.emphasis.join(' / ') + '\n- 적용 규칙: ' + b.apply.join(' / '),
    title: P.title, fx: P.fx, ...(b.tiki ? { tiki: true } : {}) };
  return { v: 2, id, kind, title: b.title, dur: b.dur, at: b.at, builtin: true, name: b.name, desc: b.desc, summary: b.summary,
    hook: { t: b.hook.t, what: b.hook.what, why: b.hook.why, img: img(b.hook.shot) }, rhythm: b.rhythm, cuts: b.cuts, timeline,
    emphasis: b.emphasis, effects: b.effects, attention: b.attention, apply: b.apply, style: { base: 'yt-talk', lay: 'yt-talk', yellow: over.yellow, red: over.red, over } };
}
export const readRefAnalysis = (id, kind) => { try { const a = readJson(path.join(refDir(id), `analysis-${kind}.json`)); if (a.id === id && a.v === 2) return a; } catch {} return builtinRef(id, kind); };
const KINDS = ['hook', 'cut', 'zoom', 'slow', 'text', 'effect', 'reveal', 'loop'];
export async function analyzeRef(id, channel, ctx) {
  const dir = refDir(id), vid = path.join(dir, 'ref.mp4'), kind = refKind(channel);
  fs.mkdirSync(dir, { recursive: true });
  let title = '';
  try { title = readJson(path.join(dir, 'meta.json')).title || ''; } catch {}
  if (!exists(vid)) {
    ctx.log('레퍼런스 쇼츠를 받아요…');
    try { const r = await run(YTDLP, ['--no-playlist', '--no-warnings', '--no-simulate', '-O', 'title', '-f', 'b[height<=720][ext=mp4]/bv*[height<=720]+ba/b', '--merge-output-format', 'mp4', '--force-overwrites', '-o', vid, 'https://www.youtube.com/shorts/' + id], ctx); title = r.out.trim().split('\n')[0] || ''; writeJson(path.join(dir, 'meta.json'), { title }); }
    catch (e) { if (e instanceof StopError) throw e; throw new StepError('레퍼런스 쇼츠를 받지 못했어요: ' + (lastLines(e.err) || e.message)); }
  }
  const dur = (await probe(vid, ctx)).duration || 60;
  // 컷(장면 바뀜)은 ffmpeg 가 직접 세요: Claude 의 눈대중이 아니라 실제 시각
  ctx.log('컷 위치를 찾아요…');
  let cutT = [];
  try { const r = await run(FFMPEG, ['-hide_banner', '-nostdin', '-i', vid, '-an', '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'], ctx); cutT = [...r.err.matchAll(/pts_time:([\d.]+)/g)].map(m => r1(+m[1])); }
  catch (e) { if (e instanceof StopError) throw e; }
  const cuts = { times: cutT, count: cutT.length + 1, avg: r1(dur / (cutT.length + 1)) };
  ctx.log('프레임 시트를 만들어요…');
  const sheets = path.join(dir, 'sheets'), step = r1(Math.max(0.5, dur / 80)); fs.rmSync(sheets, { recursive: true, force: true }); fs.mkdirSync(sheets, { recursive: true });
  await ff(['-i', vid, '-vf', `fps=${(1 / step).toFixed(3)},scale=216:-2,tile=5x4`, '-q:v', '4', path.join(sheets, 's_%02d.jpg')], ctx);
  const list = fs.readdirSync(sheets).sort().map((f, i) => `- ${path.join(sheets, f)} (${r1(i * 20 * step)}~${r1(Math.min(dur, (i * 20 + 19) * step))}초)`).join('\n');
  const talk = kind === 'talk', chKey = CH_STYLE[channel] || 'yt-mat';
  const bases = talk ? { mat: '검은 바탕, 위 2줄 제목, 가운데 영상, 아래 자막, 화자 라벨', full: '꽉 찬 화면, 자막과 라벨을 영상 위에 얹기, 위 제목 작게', post: '흰 바탕 SNS 게시물 모양, 검은 굵은 제목 2줄, 가운데 영상, 아래 채널 한마디 카드' } : REF_BASES;
  const fxTypes = talk ? 'mat·full 은 label. post 는 없음 (빈 배열)' : 'mat 은 ' + REF_FX['yt-mat'] + ', top5·post 는 ring 만, 나머지는 ring, arrow, label (점수 팝업 pop 은 쓰지 않는다)';
  ctx.log('Claude 가 레퍼런스의 편집·강조·이펙트·후크를 뜯어봐요…');
  const j = await askClaude({ dir }, ctx, `너는 바이럴 쇼츠 편집 분석가다. 레퍼런스 쇼츠 "${title}" (https://www.youtube.com/shorts/${id}, ${r1(dur)}초) 를 뜯어봐서, 무엇이 사람들의 눈을 붙잡는지 편집자가 바로 따라할 수 있게 정리한다.
프레임 시트 (Read 로 모두 본다. 5x4 타일, 왼쪽 위부터 가로로, 한 칸 = ${step}초. n번째 칸(0부터)의 시각 = 시트 시작초 + n x ${step}):
${list}
ffmpeg 가 찾은 컷(장면 바뀜) 시각: ${cutT.length ? cutT.join(', ') : '(없음: 원테이크)'} → 컷 ${cuts.count}개, 평균 ${cuts.avg}초.
본 것만 쓴다. 소리는 들을 수 없으니 소리는 추측하지 말고 화면에 보이는 것만 쓴다. 레퍼런스의 문장을 베끼지 말고 방식만 쓴다. 모두 한국어, 짧게.
1) summary: 이 쇼츠가 왜 먹히는지 한 줄.
2) hook: 첫 0~3초. t=[시작초,끝초], what=화면에 무엇이 보이는지, why=왜 스크롤을 멈추게 하는지.
3) rhythm: 컷 리듬 한 줄 (빠른 컷/원테이크/슬로우 반복 등, 어디서 빨라지고 느려지는지).
4) timeline: 이목을 끄는 순간 6~12개를 시간순으로. 각 {"t":초,"kind":"${KINDS.join('|')}","what":"보이는 것","why":"왜 눈이 가는지"}. t 는 프레임 시트의 칸 시각.
5) emphasis: 글자·자막 강조 방식 2~5개 (위치, 색, 크기, 한 단어 강조, 등장 방식).
6) effects: 이펙트 2~6개 (링·화살표·줌·흔들림·플래시·슬로우·정지 화면 등, 언제 얼마나).
7) attention: 우리가 그대로 따라할 이목 장치 3~6개 (명령문, 예: "결정 장면 직전 0.5초 정지 + 빨간 링").
8) apply: 우리 쇼츠에 적용할 규칙 3~5개 (명령문).
그리고 우리 렌더러 틀 중 가장 가까운 하나를 base 로 고른다:
${Object.entries(bases).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- yellow, red: 강조색 hex 6자리 (# 없이). title: 위 제목 2줄 쓰는 법 (각 14자 이내, 레퍼런스에 위 제목이 없으면 짧은 후크로 쓴다고 적는다).
- fx: 어떤 이펙트를 언제 몇 개 (쓸 수 있는 type: ${fxTypes}). caps: 자막 규칙. tone: 말투 한 줄.
- name: 스타일 이름 12자 이내, desc: 한 줄 설명 40자 이내.
JSON 하나만 답해라: {"summary":"","hook":{"t":[0,2],"what":"","why":""},"rhythm":"","timeline":[{"t":0,"kind":"hook","what":"","why":""}],"emphasis":[""],"effects":[""],"attention":[""],"apply":[""],"base":"${Object.keys(bases)[0]}","name":"","desc":"","yellow":"FFD600","red":"FF3B30","title":"","fx":"","caps":"","tone":""}`,
    x => !bases[x.base] ? 'base 는 ' + Object.keys(bases).join(', ') + ' 중 하나여야 해요.' : !/^[0-9A-Fa-f]{6}$/.test(x.yellow || '') || !/^[0-9A-Fa-f]{6}$/.test(x.red || '') ? 'yellow, red 는 hex 6자리여야 해요.' : !x.name || !x.caps ? 'name, caps 가 있어야 해요.'
      : !x.hook || !Array.isArray(x.hook.t) ? 'hook.t 는 [시작초, 끝초] 여야 해요.' : !Array.isArray(x.timeline) || x.timeline.length < 3 || x.timeline.some(e => !(e.t >= 0 && e.t <= dur + 0.5) || !e.what) ? `timeline 은 3개 이상, t 는 0~${r1(dur)}초, what 이 있어야 해요.`
      : !Array.isArray(x.attention) || !x.attention.length || !Array.isArray(x.apply) || !x.apply.length ? 'attention, apply 가 있어야 해요.' : '');
  const arr = (v, n) => (Array.isArray(v) ? v : []).map(s => String(s).slice(0, 120)).filter(Boolean).slice(0, n);
  const timeline = j.timeline.slice(0, 12).map(e => ({ t: r1(Math.min(dur - 0.05, Math.max(0, +e.t))), kind: KINDS.includes(e.kind) ? e.kind : 'effect', what: String(e.what).slice(0, 120), why: String(e.why || '').slice(0, 120) })).sort((a, b) => a.t - b.t);
  // 화면에 보여 줄 장면 사진 (그 시각의 실제 프레임)
  ctx.log('장면 사진을 뽑아요…');
  const shots = path.join(dir, '장면'); fs.rmSync(shots, { recursive: true, force: true }); fs.mkdirSync(shots, { recursive: true });
  const hookT = r1(Math.min(dur - 0.05, Math.max(0, (+j.hook.t[0] + +(j.hook.t[1] ?? j.hook.t[0])) / 2)));
  for (const e of [{ t: hookT, hook: true }, ...timeline]) {
    const f = `장면/t_${String(e.t).replace('.', '_')}.jpg`;
    if (!exists(path.join(dir, f))) try { await ff(['-ss', String(e.t), '-i', vid, '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '4', path.join(dir, f)], ctx); } catch (x) { if (x instanceof StopError) throw x; }
    if (exists(path.join(dir, f))) { if (e.hook) j.hook.img = f; else e.img = f; }
  }
  const attention = arr(j.attention, 6), apply = arr(j.apply, 5), effects = arr(j.effects, 6), emphasis = arr(j.emphasis, 5);
  // 적용: 분석 내용을 그대로 스타일 입히기·자막 단계의 규칙으로 넣어요
  const bk = talk ? chKey : j.base, base = AI_STYLES[bk];
  const over = { yellow: j.yellow.toUpperCase(), red: j.red.toUpperCase(), tone: base.tone + ' ' + (j.tone || ''),
    cut: base.cut + `\n레퍼런스 컷 리듬을 따른다: ${String(j.rhythm || '')} (레퍼런스는 ${r1(dur)}초에 컷 ${cuts.count}개, 평균 ${cuts.avg}초). 첫 컷(intro)은 레퍼런스 후크처럼: ${j.hook.what}`,
    caps: (talk ? base.caps + '\n' : '') + '- ' + j.caps + '\n- 레퍼런스 강조 방식: ' + emphasis.join(' / ') + '\n- 레퍼런스에서 따라할 이목 장치: ' + attention.join(' / ') + '\n- 적용 규칙: ' + apply.join(' / ') + '\n- 인트로 후크는 레퍼런스처럼: ' + j.hook.what + ' (' + (j.hook.why || '') + ')' };
  const flat = talk ? j.base === 'post' : ['yt-top5', 'yt-post'].includes(j.base);
  if (talk && j.base !== 'mat') { over.lay = j.base; if (j.base === 'post') { const P = AI_STYLES['yt-post']; Object.assign(over, { white: true, extra: P.extra, extraJson: P.extraJson }); } }
  if (j.title && j.base !== 'yt-top5') over.title = '위 제목: ' + j.title + ' l1, l2 각 14자 이내. 이것이 인트로 후크다. 레퍼런스 후크: ' + j.hook.what;
  if (flat) over.fx = '라벨·팝업은 쓰지 않는다. fx 는 빈 배열.';
  else over.fx = (j.fx || base.fx) + ' 레퍼런스 이펙트 타이밍: ' + effects.join(' / ') + '.' + (talk || j.base === 'yt-mat' ? '' : ' ' + PT);
  const a = { v: 2, id, kind, title, dur: r1(dur), at: Date.now(), name: String(j.name).slice(0, 20), desc: String(j.desc || '').slice(0, 60), summary: String(j.summary || '').slice(0, 160),
    hook: { t: j.hook.t.slice(0, 2).map(x => r1(+x)), what: String(j.hook.what || '').slice(0, 120), why: String(j.hook.why || '').slice(0, 120), img: j.hook.img || '' },
    rhythm: String(j.rhythm || '').slice(0, 160), cuts, timeline, emphasis, effects, attention, apply,
    style: { base: bk, lay: j.base, yellow: over.yellow, red: over.red, over } };
  writeJson(path.join(dir, `analysis-${kind}.json`), a);
  ctx.log(`레퍼런스 분석 끝: ${a.name}`);
  return a;
}

async function refStyle(E, ctx) {
  if (!isRefLook(E.s.look)) return;
  const id = E.s.look.slice(4);
  let a = readRefAnalysis(id, refKind(E.s.channel));
  if (E.s.refStyle && E.s.refStyle.look === E.s.look && (!a || (E.s.refStyle.at === a.at && E.s.refStyle.base === a.style.base))) return;   // 다시 분석했거나 내장 레퍼런스의 바탕 틀이 바뀌었으면(예: yt-post → yt-talk) 새 것으로 바꿔요
  if (a) ctx.log(`레퍼런스 분석을 그대로 적용해요: ${a.name} (작업판에 보여 준 것)`); else a = await analyzeRef(id, E.s.channel, ctx);
  E.s.refStyle = { look: E.s.look, id, at: a.at, title: a.title, base: a.style.base, lay: a.style.lay, name: a.name, desc: a.desc, over: a.style.over };
}

// ---------- 동그라미 편집기 (작업판에서 끌어서 옮기기 · 크기 · 이름표 글 · 쪽) ----------
const QUIET = { log() {}, aborted: () => false, setChild() {} };
async function srcOf(E, plan) { const info = source(E), pr = await probe(info.file, QUIET), ar = srcArea(plan);
  return ar ? { w: pr.width || 1920, h: Math.round((pr.height || 1080) * (ar[1] - ar[0])), cb: 0 } : { w: pr.width || 1920, h: pr.height || 1080, cb: Math.min(0.25, Math.max(0, +plan.crop_bottom || 0)) }; }
const markBase = (E, st) => { const b = layBase(st); return exists(E.p(b)) ? b : '편집/AI스타일본.mp4'; };
// 지금 그려지는 동그라미들을 완성 화면(1080x1920) 좌표로: k = AI스타일.json fx 의 번호
export async function marksOf(E) {
  if (!exists(E.p('편집/AI스타일.json'))) throw new StepError('스타일 입히기를 먼저 해 주세요.');
  const plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI스타일.json')), st = styleOf(E), L = layOf(st), conv = vxy(await srcOf(E, plan), L, plan);
  const marks = [];
  (j.fx || []).forEach((x, k) => { const f = x && x[2]; if (!f || f.type !== 'ring') return;
    const [X, Yp] = ringAt(f, conv, +x[0]), rx = ringR(f), ry = Math.round(rx * 0.8), cy = Math.min(L.vy + L.vh - ry - 10, Math.max(L.vy + ry + 10, Yp));
    marks.push({ k, a: r1(+x[0]), b: r1(+x[1]), t: String(f.t || ''), r: +(+f.r || 0.11).toFixed(3), side: f.side || 'auto', look: f.look === 'spot' ? 'spot' : 'ring', area: areaOf(f), hold: holdOf(f), px: X, py: cy, moved: hasPx(f) }); });
  let caps = []; try { caps = (readJson(E.p(exists(E.p('편집/AI완성.json')) ? '편집/AI완성.json' : '편집/AI스타일.json')).captions || []).map(c => [r1(+c[0]), r1(+c[1]), String(c[2] || '').replace(/\{[^}]*\}/g, '').replace(/\\N|\n/g, ' ').replace(/\[\[|\]\]/g, '').trim()]).filter(c => c[2] && c[1] > c[0]).slice(0, 80); } catch {}
  let talk = null;   // 수다 리액션은 자막 편집기가 따로 없어서 사진·밈 칸에서 대사를 고쳐요 (api 186)
  if (st.skin === 'talk') try { const f = readJson(E.p('편집/AI완성.json')), D = talkDark({ ...f, darkSec: E.s.darkSec }, plan), z = D.rows.at(-1);
    talk = { caps: (f.captions || []).map((c, i) => { const p = talkParse(c[2]); return { i, a: r1(+c[0]), b: r1(+c[1]), was: String(c[2]), aside: p.aside, text: p.lines.map(talkPlain).join('\n'), dark: p.dark }; }), darkSec: z?.dark ? +E.s.darkSec || DARK_SEC : null, darkDone: E.s.darkDone || 0 }; } catch {}
  return { talk, w: W, h: H, vy: L.vy, vh: L.vh, vx: L.vx || 0, vw: L.vw || W, gray: !!st.gray, dur: plan.duration, caps, pics: picsClean(E.s.pics, plan.duration), col: '#' + (st.stepsMode ? 'FFD840' : st.ring || st.yellow || 'FFD600'), glow: !!st.glow, marks, base: markBase(E, st), at: fs.statSync(E.p('편집/AI스타일.json')).mtimeMs };
}
// 그 시각의 깨끗한 화면 (제목·자막·동그라미 없이, 틀만) → 편집/동그라미/f_<0.1초>.jpg
export async function markFrame(E, t) {
  const st = styleOf(E), base = markBase(E, st); if (!exists(E.p(base))) throw new StepError('1차 컷 영상이 없어요.');
  const out = `편집/동그라미/f_${Math.max(0, Math.round(+t * 10))}.jpg`, mt = f => { try { return fs.statSync(E.p(f)).mtimeMs; } catch { return 0; } };
  if (mt(out) < mt(base)) { fs.mkdirSync(E.p('편집/동그라미'), { recursive: true }); await ff(['-y', '-ss', String(Math.max(0, +t)), '-i', E.p(base), '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '4', E.p(out)], QUIET); }
  return out;
}
// 고친 내용 적용: edits = [{k, px, py, r, t, side, look, area, a, b, del}] (look = ring 동그라미 | spot 스포트라이트, area = 내가 그린 강조 영역 · 빈 배열이면 지움) (k 가 없거나 -1 이면 새 동그라미)
export function applyMarks(fx, edits, d) {
  const tm = (a, b) => { a = Math.max(0, Math.min(d - 0.3, +a || 0)); b = Math.max(a + 0.3, Math.min(d, +b || a + 2)); return [r1(a), r1(b)]; };
  const merge = (x, e) => { const f = { ...(x[2] || {}), type: 'ring' };
    if (hasPx(e)) { f.px = Math.round(+e.px); f.py = Math.round(+e.py); }
    if (e.r != null) f.r = +e.r; if (e.t != null) f.t = String(e.t); if (e.hold != null && Number.isFinite(+e.hold)) f.hold = Math.min(4, Math.max(0, +e.hold)); if (e.side) { if (e.side === 'auto') delete f.side; else f.side = e.side; }
    if (e.look) { if (e.look === 'spot') f.look = 'spot'; else delete f.look; }
    if (Array.isArray(e.area)) { const ar = areaOf(e); if (ar.length) f.area = ar.map(p => p.map(q => [Math.round(+q[0]), Math.round(+q[1])])); else delete f.area; }
    if (!hasPx(f) && !(f.x >= 0)) { f.x = 0.5; f.y = 0.5; }
    return [...tm(e.a != null ? e.a : x[0], e.b != null ? e.b : x[1]), f]; };
  const out = [];
  (fx || []).forEach((x, k) => { const e = edits.find(e => e.k === k); if (!x || !x[2] || x[2].type !== 'ring' || !e) { out.push(x); return; } if (!e.del) out.push(merge(x, e)); });
  for (const e of edits) if ((e.k == null || e.k < 0) && !e.del) out.push(merge([e.a, e.b, { type: 'ring' }], e));
  return out.sort((p, q) => (+p[0]) - (+q[0]));
}

// 내가 스타일 단계에서 적은 위 제목 두 줄 (빈 줄은 Claude 것 그대로)
const myTitle = (E, frame) => { const t = E.s.titleText || {}; return { ...(frame || {}), ...(t.l1 ? { l1: t.l1 } : {}), ...(t.l2 ? { l2: t.l2 } : {}) }; };
// ---------- 내가 고친 동그라미 지키기 (api 124) ----------
// 동그라미 편집기로 고친 동그라미는 편집/내동그라미.json 에 '원본 영상 몇 초' 기준으로 따로 저장해요.
// 스타일을 바꾸거나(AI 가 동그라미를 새로 정함) 슬로우를 넣고 빼서 컷 시간이 바뀌어도, 새 컷 시간으로 옮겨서 그대로 다시 써요.
export const MY_RINGS = '편집/내동그라미.json';
const isRing = x => !!(x && x[2] && x[2].type === 'ring');
const cutAt = (cuts, t) => (cuts || []).find(c => Array.isArray(c.out) && t >= +c.out[0] - 1e-6 && t < +c.out[1] - 1e-6) || (cuts || []).filter(c => Array.isArray(c.out)).slice(-1)[0];
export function ringsToSrc(fx, plan) {
  return (fx || []).filter(isRing).map(x => { const c = cutAt(plan.cuts, +x[0]); if (!c) return null; const sp = +c.speed || 1;
    const sa = +c.a + (+x[0] - +c.out[0]) * sp, sb = +c.a + (Math.min(+x[1], +c.out[1]) - +c.out[0]) * sp;
    return { sa: Math.round(sa * 100) / 100, sb: Math.round(sb * 100) / 100, len: r1(+x[1] - +x[0]), role: c.role || '', slow: sp < 1, f: x[2] }; }).filter(Boolean);
}
export function ringsFromSrc(saved, plan) {
  const cuts = (plan.cuts || []).filter(c => Array.isArray(c.out)), d = +plan.duration || 0, out = [];
  for (const r of saved || []) {
    const has = c => +r.sa >= +c.a - 0.05 && +r.sa <= +c.b + 0.05;
    const c = cuts.find(c => has(c) && c.role === r.role && ((+c.speed || 1) < 1) === !!r.slow) || cuts.find(c => has(c) && !['intro', 'outro'].includes(c.role)) || cuts.find(has);
    if (!c) continue;   // 그 장면이 새 컷에 없으면 빼요
    const sp = +c.speed || 1, t0 = r1(+c.out[0] + (Math.max(+r.sa, +c.a) - +c.a) / sp);
    const t1 = r1(Math.min(+c.out[1], d || Infinity, t0 + Math.max(0.3, +r.len || ((+r.sb - +r.sa) / sp))));
    if (t1 - t0 >= 0.3) out.push([t0, t1, { ...r.f, type: 'ring' }]);
  }
  return out;
}
function saveMyRings(E, fx, plan) { try { writeJson(E.p(MY_RINGS), { at: Date.now(), rings: ringsToSrc(fx, plan) }); } catch {} }
function myRingsFor(E, plan) { try { const j = readJson(E.p(MY_RINGS)); return Array.isArray(j.rings) ? ringsFromSrc(j.rings, plan) : null; } catch { return null; } }
// 스타일 파일을 새로 덮어쓰기 전에 편집/이전/ 에 남겨요 (최근 10개)
function keepPrevStyle(E) {
  try { if (!exists(E.p('편집/AI스타일.json'))) return; const dir = E.p('편집/이전'); fs.mkdirSync(dir, { recursive: true });
    const ts = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15); fs.copyFileSync(E.p('편집/AI스타일.json'), path.join(dir, `AI스타일_${ts}.json`));
    const old = fs.readdirSync(dir).filter(f => /^AI스타일_.*\.json$/.test(f)).sort(); for (const f of old.slice(0, Math.max(0, old.length - 10))) fs.rmSync(path.join(dir, f), { force: true }); } catch {}
}

async function aistyle(E, ctx) {
  if (E.s.band === undefined && !E.s.subCleanOnly && !E.s.marksOnly && !E.s.titleOnly && !E.s.lookOnly) E.s.band = !['beast', 'neon', 'why'].includes(styleOf(E).skin);   // 제목 띠 + 꽉 찬 영상이 새 기본 (api 112, 작업판에서 끌 수 있어요)
  if (E.s.subCleanOnly) {   // 원본 박힌 자막만 자연스럽게 없애고 다시 그리기 (Claude 없이)
    E.s.subCleanOnly = false;
    const prog = progOf(E, 'aistyle', [['render', '원본 자막 자연스럽게 없애고 다시 그리기'], ['done', '끝']]);
    const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI스타일.json'));
    const hadMain = exists(E.p('편집/AI완성.mp4'));
    let fin = j; try { fin = { ...readJson(E.p('편집/AI완성.json')) }; } catch {}
    const sc = subCleanActive(E.s.subClean, layOf(st));
    const n = sc ? sc.boxes.length : 0;
    ctx.log(n ? `원본 영상 자막 영역 ${n}곳을 자연스럽게 없애고 다시 그려요 (${SUBCLEAN_NAMES[sc.mode] || '자동'}, Claude 없이)${hadMain ? ' · 자막 넣은 본편도 같이' : ''}` : `원본 자막 없애기를 해제하고 다시 그려요${hadMain ? ' · 자막 넣은 본편도 같이' : ''}`);
    prog({ stage: 'render', info: [['원본 자막 없애기', n ? `${n}곳 (${SUBCLEAN_NAMES[sc.mode] || '자동'})` : '끔 (원본 그대로)']] });
    await render(E, liveCtx(ctx, E, 'aistyle', '원본 자막 없애고 스타일본 그리는 중', plan.duration, prog), st, plan, { ...j, captions: [] }, '편집/AI스타일본.mp4');
    if (hadMain) await render(E, liveCtx(ctx, E, 'aistyle', '자막 넣은 본편 다시 그리는 중', plan.duration, prog), st, plan, fin, '편집/AI완성.mp4');
    prog({ live: null });
    await prog.snap(ctx, hadMain ? '편집/AI완성.mp4' : '편집/AI스타일본.mp4', Math.min(plan.duration - 0.1, plan.duration * 0.5), '원본 자막 정리 후');
    prog({ stage: 'done' });
    return;
  }
  if (E.s.motsOnly) {   // 효과만 바꾸기 (api 181): 본편은 다시 안 그리고, 효과 전 영상 위에 다시 얹어요
    E.s.motsOnly = false;
    const prog = progOf(E, 'aistyle', [['render', '효과 얹기'], ['done', '끝']]), d = +readJson(E.p('편집/AI컷.json')).duration || 0, holds = holdsFor(E), n = MOTS.clean(E.s.mots, d).length;
    ctx.log(n ? `효과 ${n}개를 얹어요 (Claude 없이, 본편은 그대로)` : '효과를 모두 빼요');
    prog({ stage: 'render', info: [['효과', n ? `${n}개` : '없음']] });
    for (const f of ['편집/AI스타일본.mp4', '편집/AI완성.mp4']) if (exists(E.p(f))) await drawMots(E, ctx, f, d, holds);
    prog({ stage: 'done' });
    return;
  }
  if (E.s.marksOnly) {   // 동그라미만 고쳐 다시 그리기: 조사·제목·라벨·자막은 그대로, Claude 없이. 자막까지 만든 본편(AI완성.mp4)도 같이 다시 그려요
    E.s.marksOnly = false;
    const prog = progOf(E, 'aistyle', [['render', '고친 동그라미로 다시 그리기'], ['done', '끝']]);
    const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI스타일.json'));
    keepPrevStyle(E);
    j.fx = applyMarks(j.fx, E.s.marksEdit || [], plan.duration); E.s.marksEdit = null;
    writeJson(E.p('편집/AI스타일.json'), j); saveMyRings(E, j.fx, plan);   // 내가 고친 동그라미 따로 저장 (스타일을 바꿔도 지켜요)
    const hadMain = exists(E.p('편집/AI완성.mp4'));
    let fin = j; try { fin = { ...readJson(E.p('편집/AI완성.json')), fx: j.fx }; } catch {}
    const ce = E.s.capsEdit; E.s.capsEdit = null;
    if (ce?.length && st.skin === 'talk' && fin !== j) {   // 사진·밈 칸에서 고친 대사
      const R = applyCaps(fin.captions, ce); fin.captions = R.caps; ctx.log(`고친 대사 ${R.n}줄을 넣었어요.${R.n < ce.length ? ` (${ce.length - R.n}줄은 자막이 새로 바뀌어서 못 넣었어요)` : ''}`);
      try { const f = readJson(E.p('편집/AI자막.json')); f.ai = (f.ai || []).flatMap(c => { const k = c[2] + '@' + c[0]; return !R.map.has(k) ? [c] : R.map.get(k) === null ? [] : [[c[0], c[1], R.map.get(k), ...c.slice(3)]]; }); writeJson(E.p('편집/AI자막.json'), f); } catch {}
    }
    writeJson(E.p('편집/AI완성.json'), fin);
    const n = j.fx.filter(x => x && x[2] && x[2].type === 'ring').length;
    ctx.log(`동그라미 ${n}개로 다시 그려요 (Claude 없이)${hadMain ? ' · 자막 넣은 본편도 같이' : ''}`);
    prog({ stage: 'render', info: [['동그라미', fxTxt(j.fx.filter(x => x && x[2] && x[2].type === 'ring')) || '없음']] });
    await render(E, liveCtx(ctx, E, 'aistyle', '동그라미 다시 그리는 중', plan.duration, prog), st, plan, { ...j, captions: [] }, '편집/AI스타일본.mp4');
    if (hadMain) await render(E, liveCtx(ctx, E, 'aistyle', '자막 넣은 본편 다시 그리는 중', plan.duration, prog), st, plan, fin, '편집/AI완성.mp4');
    prog({ live: null });
    const r0 = j.fx.find(x => x && x[2] && x[2].type === 'ring'); if (r0) await prog.snap(ctx, '편집/AI스타일본.mp4', Math.min(plan.duration - 0.1, +r0[0] + 0.6), `${r1(+r0[0] + 0.6)}초 동그라미`);
    prog({ stage: 'done' });
    return;
  }
  if (E.s.topOnly) {   // TOP 5 글자·글꼴만 바꿔 다시 그리기: AI 가 정한 순위·장면은 그대로, 내가 고친 선수·기술 이름과 글꼴로 Claude 없이
    E.s.topOnly = false;
    const prog = progOf(E, 'aistyle', [['render', '고친 순위 글자로 다시 그리기'], ['done', '끝']]);
    const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI스타일.json'));
    j.frame = myTitle(E, j.frame); j.captions = []; applyTop(E, j);
    writeJson(E.p('편집/AI완성.json'), j); writeJson(E.p('편집/AI스타일.json'), j);
    fs.rmSync(E.p('편집/AI완성.mp4'), { force: true });
    for (const id of ['aisubs', 'aibrand']) if (E.s.steps[id]) E.s.steps[id] = { status: 'todo' };
    const txt = (j.ranks || []).map((r, k, a) => `${a.length - k}위 ${[r[2], r[3]].filter(Boolean).join(' · ')}`).join(' / ');
    ctx.log(`순위 글자·글꼴만 바꿔요: ${txt}${j.topFont ? ' · 글꼴 ' + (CAP_FONTS[j.topFont]?.name || j.topFont) : ''}`);
    prog({ stage: 'render', info: [['순위', txt], ['글꼴', CAP_FONTS[j.topFont || '']?.name || '기본']] });
    await render(E, liveCtx(ctx, E, 'aistyle', '순위 글자 바꿔 그리는 중', plan.duration, prog), st, plan, j, '편집/AI스타일본.mp4');
    prog({ live: null });
    await prog.snap(ctx, '편집/AI스타일본.mp4', Math.min(plan.duration - 0.1, 2.5), '2.5초');
    prog({ stage: 'done' });
    return;
  }
  if (E.s.lookOnly) {   // 김대리 제목판 디자인만 바꿔 다시 그리기: 제목·동그라미·자막은 그대로, Claude 없이. 자막 넣은 본편도 같이 (api 168)
    E.s.lookOnly = false;
    const prog = progOf(E, 'aistyle', [['render', '고른 제목판으로 다시 그리기'], ['done', '끝']]);
    const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI스타일.json')), name = KIM_LOOKS[kimLookOf(E.s.subsOpt?.kimLook)].name;
    let fin = null; try { fin = readJson(E.p('편집/AI완성.json')); } catch {}
    const subs = !!fin?.captions?.length;
    ctx.log(`제목판 디자인만 바꿔요: ${name}${subs ? ` · 자막 ${fin.captions.length}줄은 그대로` : ''}`);
    prog({ stage: 'render', info: [['제목판', name]] });
    await render(E, liveCtx(ctx, E, 'aistyle', '제목판 바꿔 그리는 중', plan.duration, prog), st, plan, { ...j, captions: [] }, '편집/AI스타일본.mp4');
    if (subs) { await render(E, liveCtx(ctx, E, 'aistyle', '자막 넣은 본편 다시 그리는 중', plan.duration, prog), st, plan, fin, '편집/AI완성.mp4'); if (E.s.steps.aisubs) E.s.steps.aisubs = { status: 'done' }; }
    prog({ live: null });
    await prog.snap(ctx, '편집/AI스타일본.mp4', 0.8, '0.8초');
    prog({ stage: 'done' });
    return;
  }
  if (E.s.titleOnly) {   // 제목만 바꿔 다시 그리기: 조사·라벨·팝업은 그대로, Claude 없이
    E.s.titleOnly = false;
    const prog = progOf(E, 'aistyle', [['render', '바꾼 제목으로 다시 그리기'], ['done', '끝']]);
    const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI스타일.json'));
    let subs = null;   // 수다 리액션은 자막 단계가 따로 없어서, 만들어 둔 자막을 지우지 않고 새 제목으로 같이 다시 그려요 (api 170)
    if (st.skin === 'talk') try { const f = readJson(E.p('편집/AI완성.json')); if (f.captions?.length) subs = f; } catch {}
    j.frame = myTitle(E, j.frame); j.captions = [];
    if (subs) subs.frame = j.frame;
    writeJson(E.p('편집/AI완성.json'), subs || j); writeJson(E.p('편집/AI스타일.json'), j);
    if (!subs) fs.rmSync(E.p('편집/AI완성.mp4'), { force: true });
    for (const id of ['aisubs', 'aibrand']) if (E.s.steps[id] && !(subs && id === 'aisubs')) E.s.steps[id] = { status: 'todo' };
    ctx.log(`위 제목만 바꿔요: ${[j.frame.l1, j.frame.l2].filter(Boolean).join(' / ')}`);
    prog({ stage: 'render', info: [['위 제목', [j.frame.l1, j.frame.l2].filter(Boolean).join(' / ')]] });
    await render(E, liveCtx(ctx, E, 'aistyle', '제목 바꿔 그리는 중', plan.duration, prog), st, plan, j, '편집/AI스타일본.mp4');
    if (subs) { await render(E, liveCtx(ctx, E, 'aistyle', '자막 넣은 본편 다시 그리는 중', plan.duration, prog), st, plan, subs, '편집/AI완성.mp4'); if (E.s.steps.aisubs) E.s.steps.aisubs = { status: 'done' }; }
    prog({ live: null });
    await prog.snap(ctx, '편집/AI스타일본.mp4', 0.8, '0.8초');
    prog({ stage: 'done' });
    return;
  }
  const prog = progOf(E, 'aistyle', [['ref', '레퍼런스 스타일'], ['research', '조사 + 제목·라벨·팝업 정하기'], ['render', '스타일 입혀 그리기'], ['done', '끝']]);
  await refStyle(E, ctx);
  { const p0 = readJson(E.p('편집/AI컷.json'));   // 스타일 선택에서 슬로우 넣기/빼기를 바꿨으면 컷을 다시 짜고 1차 컷도 다시 그려요
    if (applySlow(E, p0)) { writeJson(E.p('편집/AI컷.json'), p0); ctx.log(`슬로우 ${({ off: '빼기', on: '넣기', auto: '원래대로' })[p0.slowMode]}: 컷 ${p0.cuts.length}개로 1차 컷을 다시 그려요…`); await renderCut(E, ctx, source(E)); } }
  const st = styleOf(E), info = source(E), plan = readJson(E.p('편집/AI컷.json'));
  prog({ stage: 'research', info: [['스타일', E.s.refStyle && E.s.refStyle.look === E.s.look ? E.s.refStyle.name + ' (레퍼런스)' : (st.name || E.s.look || '기본')]] });
  ctx.log('Claude 가 사실을 조사하고(source-check-research) 위 제목·기술 동그라미를 정해요…');
  fs.mkdirSync(E.p('조사'), { recursive: true });
  if (st.skin === 'toplist' && !(plan.cuts?.length >= 2 && plan.cuts.length <= 10)) throw new StepError(`TOP 5 양식은 컷 하나가 순위 하나라 컷이 2~10개여야 해요 (지금 ${plan.cuts?.length || 0}개). 1차 컷 단계에서 컷을 줄이거나 영상 종류를 바꿔 주세요.`);
  if (st.skin === 'toplist' && plan.cuts.length > 5) ctx.log(`컷이 ${plan.cuts.length}개라 순위도 ${plan.cuts.length}위부터 나와요. 순위 영상이 아니면 1차 컷 단계에서 영상 종류를 바꿔 주세요.`);
  const topF = st.skin === 'toplist' ? await topFrames(E, ctx, info, plan) : '';
  const j = await askClaude(E, ctx, `${shortBrief(E.s)}${skills(ctx, ['source-check-research', 'shorts-blueprint'])}${common(E, st, info, plan)}
${topF}
주의: ${st.check} 다르면 조사와 화면을 따른다.
먼저 할 일: 이 경기·선수·대회·기록을 source-check-research 방식(한·영 검색, A/B/C 등급, 교차 확인, 확인 못 한 것 표시)으로 조사해서 Write 도구로 ${E.p('조사/research.md')} 에 저장한다.

이번 할 일: 스타일 요소만 정한다 (자막은 다음 단계).
- ${st.title || '위 고정 제목 l1, l2: 각 14자 이내. 이것이 인트로 후크다. 설명·인사 금지.'}
${hookTitleOk(st) && !['talk', 'beast', 'neon', 'why'].includes(st.skin) ? '- ' + HOOK_TITLE + ' 이 위 제목 두 줄이 0~1초 인트로 글자와 업로드 제목의 원문이 된다.\n' : ''}${st.skin === 'beast' ? '- 위 제목은 질문이 아니라 선언이다. 기술 이름·설명·물음표를 쓰지 않는다. 화면에서 실제로 일어나는 일만 말한다.' : st.skin === 'neon' ? '- 위 제목은 질문이 아니라 소개말이다. 물음표를 쓰지 않는다.' : `- [편집 뇌] 위 제목은 이 쇼츠의 서사 질문을 프레임으로 건다. l1 = 상황(누가·무엇을, 예 "정지현의 레슬링을 본" / "격투기 선수를 던져"), l2 = 질문·반전 키워드 (예 "외국 파이터들의 반응" / "버리는 레슬링 레전드"). 결의 답(누가 이겼는지, 정체)을 다 말하지 않는다. 숫자가 서사의 핵심이면 넣는다.`}
- fx: ${st.fx} 남발 금지. 아웃트로에는 fx 를 두지 않는다.${st.kind === 'sport' && st.skin !== 'talk' ? '\n- ' + (st.en ? MARK_RULE_EN : MARK_RULE) : ''}${st.extra ? '\n- ' + st.extra : ''}
${st.en ? '- [ENGLISH ONLY] Output frame.l1, frame.l2, fx (label.k, label.s, ring.t), ranks, player, moves, note in crisp English ONLY (zero Korean). Keep l1 and l2 under 28 chars each.\n' : ''}- credits: [[0, ${plan.duration}, "원본 채널명"]]
JSON 하나만 답해라: {"frame":{"l1":"","l2":""},"fx":[[시작,끝,{"type":"label","k":"","s":""${st.stepsMode ? ',"why":"","key":""' : ''}}]${st.kind === 'sport' ? `,[시작,끝,{"type":"ring","x":0.5,"y":0.5,"r":0.1,"t":"${st.en ? 'Waist Lock' : '미끼'}"}]` : ''}${st.lay && st.lay !== 'mat' ? ',[시작,끝,{"type":"arrow","x":0.5,"y":0.5}]' : ''}]${st.extraJson || ''},"credits":[[0,${plan.duration},"${info.channel || ''}"]],"facts":["쓴 사실과 근거 한 줄씩"]}`, st.skin === 'beast' && !st.en ? (x, last) => checkFinal(plan, false, st)(x, last) || beastTitle(x.frame) : checkFinal(plan, false, st));
  j.captions = []; j.frame = myTitle(E, j.frame);   // 내가 적은 제목이 있으면 그걸로
  { const mine = st.skin === 'toplist' || st.skin === 'talk' ? null : myRingsFor(E, plan);   // 내가 고친 동그라미가 있으면 AI 가 새로 정한 동그라미 대신 그걸 (새 컷 시간으로 옮겨서)
    if (mine) { const ai = (j.fx || []).filter(isRing).length; j.fx = [...(j.fx || []).filter(x => !isRing(x)), ...mine].sort((p, q) => (+p[0]) - (+q[0])); ctx.log(`내가 고친 동그라미 ${mine.length}개를 그대로 써요 (AI 가 새로 정한 동그라미 ${ai}개는 안 씀)`); } }
  if (st.skin === 'neon') j.fx = [];
  if (st.skin === 'why' && !myRingsFor(E, plan)) j.fx = await spotRings(E, ctx, info, plan, whyRings(j.fx));
  if (st.skin === 'beast' && !myRingsFor(E, plan)) j.fx = (j.fx || []).filter(x => !isRing(x));   // BEAST: 동그라미가 뜰 때마다 1.5초씩 멈춰서 긴장이 끊겨요. 내가 직접 넣은 것만 써요
  keepPrevStyle(E);
  if (st.skin === 'toplist') { topCards(j, plan); if (E.s.topText) delete E.s.topText.ranks; applyTop(E, j); }   // TOP 5 양식: 순위 = 컷 구간, 순위마다 카드 멈춤 · AI 가 새로 정했으니 예전에 고친 이름은 버리고 글꼴만 그대로
  writeJson(E.p('편집/AI완성.json'), j); writeJson(E.p('편집/AI스타일.json'), j);   // 자막 단계는 늘 이 원본에서 시작
  fs.rmSync(E.p('편집/AI완성.mp4'), { force: true });
  for (const id of ['aisubs', 'aibrand']) if (E.s.steps[id]) E.s.steps[id] = { status: 'todo' };
  let rs = ''; try { rs = fs.readFileSync(E.p('조사/research.md'), 'utf8').replace(/\s+/g, ' ').slice(0, 240); } catch {}
  prog({ stage: 'render', info: [['위 제목', [j.frame && j.frame.l1, j.frame && j.frame.l2].filter(Boolean).join(' / ')], ['라벨·팝업·동그라미', fxTxt(j.fx) || '없음'], ...(rs ? [['조사 메모', rs + '…']] : [])] });
  await render(E, liveCtx(ctx, E, 'aistyle', '스타일 입히는 중', plan.duration, prog), st, plan, j, '편집/AI스타일본.mp4');
  prog({ live: null });
  for (const [k, t] of [[1, 0.8], [2, plan.duration * 0.45], [3, plan.duration * 0.8]]) await prog.snap(ctx, '편집/AI스타일본.mp4', t, `${r1(t)}초`);
  prog({ stage: 'done' });
}

// 자막 3갈래 (작업판에서 켜고 끔, E.s.subsOpt): en = 영상 원문(영어 자동자막, 말 시각 그대로) / ko = 그 말의 한국어 번역 (원문과 1:1)
// / ai = Claude 해설·후크 자막 (말이 없는 곳 + 인트로·아웃트로) / mine = 내가 넣는 자막 (시각·글, 위쪽에 따로 그림)
export function parseMine(text) {
  const out = [];
  for (const [n, raw] of String(text || '').split(/\r?\n/).entries()) {
    const l = raw.trim(); if (!l) continue;
    const m = /^(\d+(?::\d{1,2})?(?:\.\d+)?)\s*[-~]\s*(\d+(?::\d{1,2})?(?:\.\d+)?)\s+(.+)$/.exec(l);
    if (!m) throw new Error(`내 자막 ${n + 1}번째 줄 모양이 달라요: "${l}" (예: 0:03-0:06 넣을 말)`);
    const sec = t => t.split(':').reduce((a, x) => a * 60 + +x, 0), a = sec(m[1]), b = sec(m[2]);
    if (!(b > a)) throw new Error(`내 자막 ${n + 1}번째 줄: 끝 시각이 시작보다 뒤여야 해요.`);
    out.push([r1(a), r1(b), m[3].slice(0, 60)]);
  }
  return out;
}
// 위 고정 제목: 작업판에서 적은 두 줄이 있으면 그걸로 (비우면 스타일 단계에서 AI 가 쓴 그대로)
const topOf = (base, o) => ({ ...(base.frame || {}), ...(o.top1 ? { l1: o.top1 } : {}), ...(o.top2 ? { l2: o.top2 } : {}) });
// 메모가 있는 해설은 기술 분석과 별도의 대본으로 작성한다.
export function memoCaptionPrompt(memo, plan, lang, tone, speech = [], rule = '') {
  return `이번 할 일: 시청자에게 전달할 핵심 메모를 짧고 이어지는 영상 자막으로 다시 쓴다.
핵심 메모(JSON 문자열, 자료와 작가의 의도): ${JSON.stringify(memo)}
- 메모에서 시청자가 기억해야 할 메시지와 구체적 근거를 먼저 파악해라. 작성 방향은 반영하되 지시 문구를 자막으로 읽지 마라. 링크를 열거나 도구를 쓰지 않는다.
- 첫 자막부터 메모의 주제나 인상적인 사실로 시작하고, 중간은 구체적인 사실을 하나씩 연결하고 마지막은 전달하려던 의미로 닫는다. 인물 소개라면 초반에 이름과 정체를 밝히고 소속·경력·대회 성적·다른 활동 등 메모의 주요 항목을 시간 안에 고르게 담는다. 같은 말을 반복하지 마라.
- 화면 동작 나열, 기술 단계 설명, 뻔한 반전 예고나 댓글 유도는 메모가 요청할 때만 쓴다. 메모에 없는 이름·기록·수치·인과관계를 만들지 않는다. 추측은 단정하지 않고 근삿값은 그대로 살린다. URL, 복사된 표 제목과 중복은 걷어낸다.
- 완성 영상 ${plan.duration}초. 컷 시각은 호흡 참고용: ${JSON.stringify(plan.cuts.map(c=>c.out))}. 0초부터 끝까지 대본을 구성하되 읽기 쉽게 한 자막당 보통 2~3초. 시각은 초 단위 숫자, 순서대로 겹치지 않게.
${speech.length ? '영상 속 말은 별도 자막으로 빈 구간에만 표시된다. 필요하면 해당 시각을 비워도 된다: '+JSON.stringify(speech.map(x=>[x.s,x.e])) : ''}
- 말투: ${tone}. 한국어는 한 줄 16자, 영어는 32자 이내, 언어당 최대 두 줄. 줄바꿈은 JSON의 \\n 사용. 중요 단어만 [[강조]] 가능.
- 각 자막은 [시작초,끝초,${lang === 'en' ? '"영어"' : lang === 'both' ? '"한국어","같은 뜻의 영어"' : '"한국어"'}].
- 근거 확인용 sources 배열에 [자막번호(1부터), "메모에 실제로 있는 연속된 원문 구절", "그 사실에 대응하는 실제 자막 속 연속된 핵심 표현"]을 넣는다. 자막 절반 이상에 근거를 달고, 원문과 자막에서 각각 정확히 복사한다. 번역 가능. 근거 표시는 자막에 넣지 않는다.${rule}
JSON 하나만 답해라: {"captions":[...],"sources":[...]}`;
}
export function checkMemoCaptions(memo, captions, sources, duration) {
  const norm = t => String(t ?? '').toLowerCase().replace(/\\n|[\s\[\]*]/g,'');
  const text = norm(memo), covered = new Set();
  for (const [i,q] of captions.entries()) {
    if (!Array.isArray(q) || !Number.isFinite(q[0]) || !Number.isFinite(q[1]) || q[1] > duration || (i && q[0] < captions[i-1][1])) return '자막 시각을 영상 길이 안에서 겹치지 않게 고쳐 주세요.';
    if (!norm(q[2]) || q.slice(2).some(t=>String(t).split(/\n|\\n/).length>2)) return '한 자막은 언어별로 한두 줄로 써 주세요.';
  }
  for (const row of Array.isArray(sources) ? sources : []) {
    if (!Array.isArray(row)) continue;
    const [i,quote,phrase] = row, q = captions[i-1];
    if (Number.isInteger(i) && q && norm(quote).length >= Math.min(2,text.length) && text.includes(norm(quote)) &&
        norm(phrase).length >= Math.min(2,text.length) && q.slice(2).some(t=>norm(t).includes(norm(phrase)))) covered.add(i);
  }
  return covered.size * 2 >= captions.length ? '' : '핵심 메모를 바탕으로 자막을 다시 쓰고 절반 이상에 정확한 원문과 자막 표현을 sources로 연결해 주세요.';
}

// 말 자막과 조금 겹친 해설 줄은 겹친 만큼만 잘라요 (api 192, 전에는 한 줄만 겹쳐도 자막이 통째로 안 나왔어요). 남는 틈이 0.6초보다 짧으면 그 줄만 빼요
export function capsAround(caps, fixed) {
  return caps.flatMap(q => { let free = [[+q[0], +q[1]]]; if (!(free[0][1] > free[0][0])) return [q];
    if (!fixed.some(f => q[0] < f.e - 0.05 && q[1] > f.s + 0.05)) return [q];
    for (const f of fixed) free = free.flatMap(([a, b]) => f.e <= a || f.s >= b ? [[a, b]] : [[a, f.s], [f.e, b]].filter(([x, y]) => y > x));
    const best = free.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0]; return best && best[1] - best[0] >= 0.6 ? [[r2s(best[0]), r2s(best[1]), ...q.slice(2)]] : []; });
}
const r2s = x => Math.round(x * 100) / 100;
// 말 자막(한국어 원문)도 고른 스타일로 (api 192): 전에는 받아 적은 말을 통째로 올려 화면 옆이 잘렸어요. 뜻과 말한 사람의 단어는 그대로, 군말만 빼요
export const KO_LINE = 13;
export const speechRule = st => `- 한국어(ko): 말한 사람의 단어와 뜻은 그대로 두고 잘못 들은 단어만 바로잡는다. 군말(뭐, 이제, 솔직히, 그)과 앞 번호에서 이미 나온 말은 뺀다. 핵심만 최대 2줄, 줄당 ${KO_LINE}자 이내, 줄바꿈은 \\n. 하지 않은 말은 쓰지 않는다.\n${st.caps ? `- 고른 스타일의 자막 규칙 (길이·강조 [[단어]]·분위기만 따른다. 말한 내용은 바꾸지 않고, 예시 문구는 베끼지 않는다. 전체 줄 수나 자막을 비우라는 규칙은 해설 자막 이야기이니 여기서는 번호마다 빠짐없이 쓴다):\n${st.caps}\n` : ''}`;
// 긴 줄은 띄어쓰기에서 접어요 (글자는 하나도 안 빠져요). [[강조]] 는 나누지 않아요
export function wrapKo(t, max = KO_LINE) {
  const len = x => x.replace(/\[\[[!~]?|\]\]/g, '').length;
  return String(t || '').split(/\\n|\n/).flatMap(l => { const out = []; for (const w of l.trim().match(/\S*\[\[.+?\]\]\S*|\S+/g) || []) { const c = out.length ? out.at(-1) + ' ' + w : w; if (out.length && len(c) <= max) out[out.length - 1] = c; else out.push(w); } return out; }).join('\n');
}
// 자막 지시문 고르기: 수다·티키타카는 핵심 메모가 있어도 스타일 지시문(talkAsk, 메모는 common 의 메모 칸에 들어가요). 다른 스타일의 메모 대본에는 고른 스타일 자막 규칙을 붙여요. '' = 기본 지시문
export const captionAsk = ({ st, memo, plan, aiLang, speech, srcRule = '', talkAsk = '', brief = '' }) => talkAsk || (memo ? brief + memoCaptionPrompt(memo, plan, aiLang, st.tone, speech, `${st.caps ? `\n- 고른 스타일의 자막 규칙 (내용은 메모에서, 자막 모양·말투는 이 규칙대로):\n${st.caps}` : ''}${srcRule}`) : '');
// 근거에 있는 것만 쓰기 (api 141, 작업판 '근거에 있는 것만 쓰기' · 기본 켬)
export function srcOnlyRule(memo, research, speech = []) {
  const said = speech.map(x => String(x.ko || x.en || '').replace(/\n|\\n/g, ' ').trim()).filter(Boolean).join(' / ').slice(0, 3000);
  return `\n- ★ 근거에 있는 것만 쓰기 (다른 규칙보다 우선): 이름·숫자·대회·날짜·기록·결과 같은 사실은 아래 근거에서만 가져온다. 근거: ${[memo ? '핵심 메모' : '', research ? `조사 파일 ${research} (Read 로 열어 확인, A·B 등급만)` : '', said ? `영상 속 말 [${said}]` : ''].filter(Boolean).join(' · ') || '없음'}. 근거에 없으면 화면에 보이는 것만 묘사한다. 지어내지 않는다.`;
}
// 휴먼라이즈 코리안: 고친 줄 검사. orig = [[번호, 원래 줄]]
export function humanizeCheck(orig, x) {
  const rows = x?.lines;
  if (!Array.isArray(rows) || rows.length !== orig.length) return `lines 는 ${orig.length}개여야 해요.`;
  const got = new Map(rows.map(r => [+r?.[0], String(r?.[1] ?? '')])), split = t => t.split(/\n|\\n/);
  const len = l => l.replace(/\[\[|\]\]/g, '').length, nums = t => (t.replace(/\\n/g, ' ').match(/\d+/g) || []).sort().join();
  for (const [i, before] of orig) {
    const after = got.get(i);
    if (after === undefined) return `${i}번 줄이 빠졌어요.`;
    if (!after.replace(/\[\[|\]\]|\\n|\s/g, '')) return `${i}번 줄이 비었어요.`;
    const lim = Math.max(18, ...split(before).map(len));
    if (split(after).length > Math.max(2, split(before).length) || split(after).some(l => len(l) > lim)) return `${i}번 줄이 너무 길어요 (한 줄 ${lim}자, 두 줄까지).`;
    if ((after.match(/\[\[/g) || []).length !== (after.match(/\]\]/g) || []).length) return `${i}번 줄의 [[ ]] 짝이 안 맞아요.`;
    if (nums(after) !== nums(before)) return `${i}번 줄의 숫자가 바뀌었어요.`;
  }
  return '';
}
// AI 가 쓴 한국어 자막만 사람 말투로 (영상 속 말·영어는 손대지 않아요). ai 를 고치고 바뀐 줄 [{s, before, after}] 를 돌려줘요. 실패하면 원래대로
async function humanizeCaps(E, ctx, ai, tone) {
  const orig = ai.map((q, i) => [i + 1, String(q[2])]).filter(([, t]) => /[가-힣]/.test(t));
  if (!orig.length) return [];
  let j;
  try {
    j = await askClaude(E, ctx, `${skills(ctx, ['humanize-korean'])}이번 할 일: 휴먼라이즈 코리안 (AI 티 빼기). 아래 영상 자막을 한국인이 직접 쓴 말처럼 말투만 다듬는다.
- 뜻·사실·숫자·이름은 바꾸지 않는다. 새 정보를 넣거나 빼지 않는다.
- 번역투(~를 통해 / ~에 대해 / ~에 있어서 / ~에 의해 / ~되어진다)를 고친다.
- AI 관용구(결론적으로 / 시사하는 바가 크다 / 주목할 만하다 / 혁신적인)를 뺀다.
- 기계적인 나열, 같은 어미 반복을 깬다. 과한 수식을 줄인다.
- 필요한 곳만 고친다 (30% 넘게 바꾸지 않는다). 괜찮은 줄은 그대로 둔다.
- [[강조]] 표시와 줄바꿈(\\n)은 지킨다. 한 줄 18자 이내. 원래 말투를 지킨다 (반말 구어체면 반말 구어체).${tone ? ` 채널 말투: ${tone}` : ''}
번호와 자막: ${JSON.stringify(orig)}
JSON 하나만 답해라 (모든 번호를 빠짐없이): {"lines":[[번호,"고친 문장"]]}`, x => humanizeCheck(orig, x));
  } catch (e) { if (e instanceof StopError) throw e; ctx.log('AI 티 빼기는 건너뛰고 원래 자막을 써요: ' + e.message); return []; }
  const got = new Map(j.lines.map(r => [+r[0], String(r[1])])), changed = [];
  for (const [i, before] of orig) { const after = got.get(i); if (after !== before) { changed.push({ s: ai[i - 1][0], before, after }); ai[i - 1][2] = after; } }
  ctx.log(`AI 티 빼기: ${changed.length}줄 고침`);
  return changed;
}

async function aisubs(E, ctx) {
  if (isRefLook(E.s.look) && readRefAnalysis(E.s.look.slice(4), refKind(E.s.channel))) await refStyle(E, ctx);   // 레퍼런스 규칙이 바뀌었으면 자막만 다시 써도 새 규칙으로
  if (E.s.voiceOnly) {   // 목소리 넣기/빼기 (api 141): 만들어 둔 자막 그대로 Claude 없이 다시 그려요
    E.s.voiceOnly = false;
    const prog = progOf(E, 'aisubs', [['render', E.s.voice?.on ? '목소리 넣어 다시 그리기' : '목소리 빼고 다시 그리기'], ['done', '끝']]);
    const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), j = readJson(E.p('편집/AI완성.json'));
    let n = 0; try { n = voiceLines(readJson(E.p('편집/AI자막.json')), j, E.s.voice).length; } catch {}
    ctx.log(E.s.voice?.on ? `목소리 ${n}줄 넣어 다시 그려요 (Claude 없이)` : '목소리를 빼고 다시 그려요');
    await render(E, liveCtx(ctx, E, 'aisubs', '다시 그리는 중', plan.duration, prog), st, plan, j, '편집/AI완성.mp4');
    prog({ live: null, stage: 'done' });
    return;
  }
  const st = styleOf(E), info = source(E), plan = readJson(E.p('편집/AI컷.json'));
  let base; try { base = readJson(E.p(exists(E.p('편집/AI스타일.json')) ? '편집/AI스타일.json' : '편집/AI완성.json')); } catch { throw new StepError('스타일 입히기를 먼저 해 주세요.'); }
  await autoSubCleanIfNeeded(E, ctx, st, plan);
  const o = { en: true, ko: true, ai: true, mine: [], ...(E.s.subsOpt || {}) };
  if (st.stepsMode && !st.en && !E.s.subsOpt) Object.assign(o,{ en:false, aiLang:'ko' });
  if (['beast', 'neon', 'why'].includes(st.skin) && !E.s.subsOpt) Object.assign(o, { en: false, ko: false });   // BEAST: 말이 거의 없는 스타일. 배경음을 잘못 들은 '(경찰 음악)' 같은 줄이 끼지 않게 (말 자막을 직접 켜면 넣어요)
  if (E.s.channel === 'yt-asia') {
    Object.assign(o, { capFont: CAP_FONTS[o.capFont]?.family ? o.capFont : 'anton', aiLang: 'en', ko: false, en: o.speech ?? o.en });
    if (o.edit) o.edit = o.edit.map(r => ({ ...r, en: r.en || r.ko, ko: '' }));
    if (/[가-힣]/.test(JSON.stringify([o.top1, o.top2, o.edit || o.mine]))) throw new StepError('YT Asia 제목과 자막을 영어로 입력해 주세요.');
  }
  if (koShort(E.s) && o.kimHeader && Array.isArray(o.edit)) {
    if (o.edit.some(r=>r.en && !r.ko)) throw new StepError('김대리 스튜디오에서는 영어만 있는 자막에 한국어를 입력해 주세요.');
    o.edit = o.edit.map(r=>({...r,en:''}));
  }
  if (o.nobottom) {   // 하단 자막 안 함: 위 고정 제목만 그리고 아래 자막 자리는 비워요 (캡컷에서 직접 넣어요)
    const prog = progOf(E, 'aisubs', [['render', '위 제목만 그리기 (하단 비움)'], ['done', '끝']]);
    const j = { frame: topOf(base, o), capStyle: CAP_STYLES[o.capStyle] ? o.capStyle : 'mat', capFont: CAP_FONTS[o.capFont] ? o.capFont : '', fx: base.fx, credits: base.credits, captions: [], mine: [] };
    if (base.ranks) j.ranks = base.ranks; if (base.topFont) j.topFont = base.topFont; if (base.note) j.note = base.note; if (base.player) j.player = base.player; if (base.moves) j.moves = base.moves;
    writeJson(E.p('편집/AI자막.json'), { opt: { en: false, ko: false, ai: false, nobottom: true }, speech: [], ai: [], mine: [] });
    if (E.s.steps.aibrand) E.s.steps.aibrand = { status: 'todo' };
    writeJson(E.p('편집/AI완성.json'), j);
    ctx.log('하단 자막 안 함: 위 제목만 그리고 아래는 비워 둬요 (캡컷에서 직접).');
    prog({ stage: 'render', info: [['하단 자막', '안 함 (캡컷에서 직접)'], ['위 제목', [j.frame && j.frame.l1, j.frame && j.frame.l2].filter(Boolean).join(' / ') || '없음']] });
    await render(E, liveCtx(ctx, E, 'aisubs', '위 제목 그리는 중', plan.duration, prog), st, plan, j, '편집/AI완성.mp4');
    prog({ live: null, stage: 'done' });
    return;
  }
  if (Array.isArray(o.edit)) {   // 작업판 자막 편집기에서 내가 고친 그대로: Claude 없이 바로 그려요
    const prog = progOf(E, 'aisubs', [['render', '내가 고친 자막 입혀 그리기'], ['done', '끝']]), d = plan.duration;
    // 편집기 시각은 동그라미 멈춤이 들어간 영상 기준 → 멈춤 전 시각으로 바꿔서 그려요 (멈춤 길이만큼 늦게 뜨거나 길이 넘침 오류 나던 것)
    const holds = holdsFor(E), dPost = r1(d + holds.reduce((t, x) => t + x.h, 0));
    if (o.edit.some(r => (r.ko || r.en) && (r.s >= dPost || r.e > dPost + 0.05))) throw new StepError(`영상 길이(${dPost}초)를 넘는 자막이 있어요. 자막 편집기에서 영상 길이에 맞춘 뒤 다시 그려 주세요.`);
    const rows = o.edit.filter(r => r.e > r.s && (r.ko || r.en)).map(r => { const r2 = x => Math.round(x * 100) / 100, s = r2(toPreT(r.s, holds, true)); let e = Math.min(d, r2(toPreT(Math.min(r.e, dPost), holds, false))); if (!(e > s)) e = r1(Math.min(d, s + 0.3)); return { ...r, s, e }; }).filter(r => r.e > r.s).sort((a, b) => a.s - b.s);
    if (holds.length) ctx.log(`편집기 시각(동그라미 멈춤 ${holds.length}번 포함 ${dPost}초)을 그리기 시각(${d}초)으로 맞췄어요.`);
    // 모양·자리를 고른 줄(look·pos)은 그 값도 같이 (내 자막도 모양을 고르면 아래 자막 줄로 그려요)
    const lk = r => { const m = capMeta(r); return m ? { look: m.look, pos: m.pos } : {}; };
    const speech = rows.filter(r => r.kind === 'sp').map(r => ({ s: r.s, e: r.e, en: r.en || '', ko: r.ko || '', ...lk(r) }));
    const ai = rows.filter(r => r.kind === 'ai' || (r.kind === 'my' && capMeta(r))).map(r => { const m = capMeta(r); return m ? [r.s, r.e, r.ko || r.en, '', m] : [r.s, r.e, r.ko || r.en]; });
    const mine = rows.filter(r => r.kind === 'my' && !capMeta(r)).map(r => [r.s, r.e, r.ko || r.en]);
    const caps = [...speech.map(x => [x.s, x.e, x.ko || x.en, x.ko && x.en ? x.en : '', capMeta(x)]), ...ai.map(q => [q[0], q[1], q[2], q[3] || '', q[4] || null])].sort((a, b) => a[0] - b[0]);
    const j = { frame: topOf(base, o), capStyle: CAP_STYLES[o.capStyle] ? o.capStyle : 'mat', capFont: CAP_FONTS[o.capFont] ? o.capFont : '', fx: base.fx, credits: base.credits, captions: caps, mine };
    if (base.ranks) j.ranks = base.ranks; if (base.topFont) j.topFont = base.topFont; if (base.note) j.note = base.note; if (base.player) j.player = base.player; if (base.moves) j.moves = base.moves;
    try { const l = readJson(E.p('편집/AI완성.json')).laugh; if (l) j.laugh = l; } catch {}
    let humanized = []; try { humanized = readJson(E.p('편집/AI자막.json')).humanized || []; } catch {}
    writeJson(E.p('편집/AI자막.json'), { opt: { en: o.en, ko: o.ko, ai: o.ai }, speech, ai, mine, edited: true, pre: true, humanized });
    if (E.s.steps.aibrand) E.s.steps.aibrand = { status: 'todo' };
    writeJson(E.p('편집/AI완성.json'), j);
    ctx.log(`내가 고친 자막으로 그려요: 원문 ${speech.length}줄 · 해설/후크 ${ai.length}줄 · 내 자막 ${mine.length}줄`);
    prog({ info: [['자막', `${rows.length}줄 (편집기에서 고친 그대로)`]] });
    await render(E, liveCtx(ctx, E, 'aisubs', '자막 입히는 중', d, prog), st, plan, j, '편집/AI완성.mp4');
    prog({ live: null });
    for (const c of caps.filter((_, k) => k % Math.max(1, Math.ceil(caps.length / 3)) === 0).slice(0, 3)) await prog.snap(ctx, '편집/AI완성.mp4', (c[0] + c[1]) / 2, `${r1(c[0])}초 자막`);
    prog({ stage: 'done' });
    return;
  }
  const memo = memoScript(E, st);   // 대본으로 쓸 만큼 자세한 메모만. 짧은 메모·수다는 common 의 메모 칸으로 강조할 방향만 전해요
  const prog = progOf(E, 'aisubs', [['segs', '소리 받아 적기'], ['ko', '번역'], ['ai', memo ? '핵심 메모로 자막 쓰기' : '기술 설명 자막'], ['render', '자막 입혀 그리기'], ['done', '끝']]);
  const d = plan.duration, beats = st.skin === 'talk', wantSpeech = beats || o.en || o.ko;   // beats(수다 리액션): 말은 받아 적기만 하고 AI 가 핵심어 자막으로 압축
  // 0) 영상 속 말: Whisper 로 원본 소리를 직접 받아 적어요 (한국어 영상·내 파일도). 안 되면 유튜브 영어 자막으로.
  const lang = WH_LANGS.includes(o.srcLang) ? o.srcLang : guessLang(`${info.title || ''} ${info.channel || ''}`);
  const L = lang === 'korean' ? 'ko' : lang === 'english' ? 'en' : 'other', LNAME = { korean: '한국어', english: '영어', russian: '러시아어', kazakh: '카자흐어', japanese: '일본어', turkish: '튀르키예어', persian: '페르시아어', mongolian: '몽골어', georgian: '조지아어', azerbaijani: '아제르바이잔어', ukrainian: '우크라이나어', spanish: '스페인어', french: '프랑스어', hindi: '힌디어', arabic: '아랍어', chinese: '중국어' }[lang] || lang;
  let segs = [];
  if (wantSpeech) {
    try { segs = speechSegs(await whisperCues(E, ctx, info, plan, lang, prog), plan.cuts); ctx.log(`  받아 적은 말: ${segs.length}덩어리 (${LNAME})`); }
    catch (e) { if (e instanceof StopError) throw e; ctx.log('  ' + e.message + ' · 유튜브 영어 자막으로 대신해요.'); segs = L === 'en' ? segsOf(E, info, plan) : []; }
  // 음성 인식 헛소리 빼기: '아아아아…' 같은 반복, 한 글자 감탄사('아', '어')만 있는 줄
  { const n0 = segs.length; segs = segs.filter(g => !junkSpeech(g.t)); if (segs.length < n0) ctx.log(`  헛소리 ${n0 - segs.length}줄 뺌 (반복·한 글자)`); }
  }
  const talk = segs.reduce((t, g) => t + (g.e - g.s), 0);
  if (wantSpeech && talk < 1.5 && !o.ai) { o.ai = true; ctx.log('  말이 거의 없는 영상이에요. 하단은 기술 설명 자막으로 채워요.'); }
  // 수다 리액션은 한국어 예능 자막이 곧 스타일이라, 채널 언어가 영어여도 자막 언어를 직접 고르지(langSet) 않았으면 한국어로 써요
  const aiLang = beats && !o.langSet ? 'ko' : ['ko', 'en', 'both'].includes(o.aiLang) ? o.aiLang : (st.en ? 'en' : 'ko');
  if (!o.ai && !segs.length && !o.mine.length) throw new StepError('넣을 자막을 하나 이상 골라 주세요.');
  // 1) 번역: 원문 한 줄에 한 줄 (시각은 원문 그대로). 원문 언어가 이미 맞으면 안 옮겨요.
  // 원문 언어 줄도 같이 받아요: 음성 인식이 잘못 들은 이름·기술 이름만 바로잡은 원문
  const need = beats ? [] : [...(o.ko ? ['ko'] : []), ...(o.en ? ['en'] : [])];
  const tr = { ko: new Map(), en: new Map() };
  if (need.length && segs.length) {
    prog({ stage: 'ko', info: [['받아 적은 말', segs.length + '줄']], rows: { head: ['시각', '원문'], rows: segs.map(g => [`${g.s}-${g.e}`, g.t]) } });
    ctx.log(`${engineName(ctx)}가 받아 적은 말 ${segs.length}줄을 다듬고 ${need.map(x => x === 'ko' ? '한국어' : '영어').join('·')} 자막으로 만들어요 (한 줄에 한 줄, 시각은 말 그대로)…`);
    const j = await askClaude(E, ctx, `너는 ${st.genre} 쇼츠의 자막 번역가다. 원본: "${info.title}" (${info.channel}). 등장인물: ${JSON.stringify(plan.who || '')}
아래는 영상에서 나오는 말을 음성 인식으로 받아 적은 것이다 (원문 언어: ${LNAME}). 번호마다 그 줄에 있는 말만 옮긴다.
- 한 줄에 한 줄. 앞뒤 줄의 말을 끌어오거나 합치지 마라. 문장이 중간에 끊겨 있으면 끊긴 그대로 자연스럽게.
- 받아 적기가 틀린 단어(이름, 기술 이름)는 앞뒤 뜻으로 바로잡는다. 없는 말을 지어내지 마라.${memoOf(E) ? `\n- 이름·기술 이름 철자는 채널 주인 메모를 따른다: ${JSON.stringify(memoOf(E))}` : ''}
${need.includes('ko') ? (L === 'ko' ? speechRule(st) : `- 한국어(ko): 말투 ${st.tone} 최대 2줄, 줄당 18자 이내, 줄바꿈은 \\n.\n`) : ''}${need.includes('en') ? (L === 'en' ? '- 영어(en): 원문 그대로 둔다. 잘못 들은 단어(이름·기술 이름)만 바로잡는다.\n' : '- 영어(en): 자연스러운 구어 영어, 최대 2줄, 줄당 32자 이내, 줄바꿈은 \\n.\n') : ''}${segs.map(x => `${x.id}. ${x.t}`).join('\n')}
JSON 하나만 답해라: {${need.map(k => `"${k}":[[1,"..."],[2,"..."]]`).join(',')}}`,
      (x, last) => { for (const k of need) { const m = new Map((x[k] || []).map(r => [+r[0], String(r[1] || '')])); const miss = segs.filter(g => !m.get(g.id)); if (miss.length) return `${k} 에 빠진 번호가 있어요: ${miss.slice(0, 8).map(g => g.id).join(', ')}`;
          if (k === 'ko' && L === 'ko') { const long = !last && segs.find(g => wrapKo(m.get(g.id)).split('\n').length > 2); if (long) return `ko ${long.id}번이 너무 길어요. 군말과 앞줄에서 이미 한 말을 빼고 두 줄(줄당 ${KO_LINE}자) 안으로 줄여 주세요.`; continue; }
          if (k === (L === 'ko' ? 'ko' : 'en') && L !== 'other') continue; const lim = k === 'ko' ? 20 : 36, long = segs.find(g => m.get(g.id).split(/\n|\\n/).some(l => l.length > lim)); if (long) return `${k} ${long.id}번 한 줄이 너무 길어요.`; } return ''; });
    for (const k of need) tr[k] = new Map(j[k].map(r => [+r[0], k === 'ko' ? wrapKo(r[1]) : String(r[1])]));
  }
  let speech = (beats ? [] : segs).map(g => ({ s: g.s, e: g.e, en: o.en ? tr.en.get(g.id) || (L === 'en' ? g.t : '') : '', ko: o.ko ? tr.ko.get(g.id) || (L === 'ko' ? g.t : '') : '' }));
  if (speech.length) prog({ info: [['받아 적은 말', segs.length + '줄'], ['자막 언어', need.join('·')]], rows: { head: ['시각', '원문', '자막'], rows: segs.map((g, i) => [`${g.s}-${g.e}`, g.t, [speech[i].ko, speech[i].en].filter(Boolean).join(' / ')]) } });
  // 2) Claude 해설·후크 자막: 말 자막이 없는 곳에만 (인트로·아웃트로 컷 안에서는 말 자막보다 앞서요)
  let ai = [], humanized = [], laugh = '';
  if (o.ai) {
    const hookCuts = plan.cuts.filter(c => c.role === 'intro' || c.role === 'outro').map(c => c.out), joins = joinsOf(plan);
    const who1 = st.profile ? (plan.cuts.find(c => c.role === 'who') || {}).out || null : null;   // 인물 소개 첫 컷: 말 자막보다 이름·이력이 먼저
    const inHook = (a, b) => [...hookCuts, ...(who1 ? [who1] : [])].some(([x, y]) => a < y && b > x);
    const fixed = memo ? [] : speech.filter(x => !inHook(x.s, x.e));
    prog({ stage: 'ai' });
    ctx.log(memo ? '핵심 메모를 대본으로 삼아 정보와 메시지를 순서대로 전달해요.' : `${engineName(ctx)}가 해설·후크 자막을 써요 (shorts-blueprint 자막 규칙${fixed.length ? ', 말 자막 ' + fixed.length + '줄은 비워 둔 자리' : ''})…`);
    const research = exists(E.p('조사/research.md')) ? E.p('조사/research.md') : '';
    const srcRule = o.srcOnly !== false ? srcOnlyRule(memoOf(E), research, speech) : '';   // 영상 속 말은 줄이 빠지기 전 전체
    if (beats) await fixDrift(E, ctx, info, st, plan);
    const seat = beats ? await talkSeat(E, ctx, st, plan) : null, words = beats ? await wordTimes(E, ctx, info, plan, lang) : [];
    if (words.length) ctx.log(`  단어 ${words.length}개가 나오는 순간을 쟀어요. 자막 줄마다 그 순간에 떠요.`);
    const talkAsk = beats ? `${common(E, st, info, plan, segs.length > 0)}
이미 정한 위 제목: ${JSON.stringify(base.frame)}
${st.check}
${seat ? `자막 자리 확인용 시트 (꼭 Read 로 본다. 실제로 보이는 카드 화면이다. 5칸씩 왼쪽 위부터, 칸마다 완성 영상 초: ${seat.times.join(', ')}): ${seat.f}\n칸마다 얼굴이 어디 있는지 보고 자리 태그를 정한다. 박자가 걸쳐 있는 칸을 모두 확인한다. 두 사람이 나란히 나오는 칸은 좌우 위(LT·RT)가 바로 얼굴 자리이니 쓰지 말고, 두 얼굴 사이 위가 비었으면 [CT], 아니면 아래(B)로 간다.${st.tiki ? '' : ' 한 사람 클로즈업은 가운데로 몰지 말고 얼굴 아래 왼쪽·오른쪽([LB]·[RB])을 번갈아 쓴다.'}\n` : ''}이번 할 일: ${st.tiki ? '토크 티키타카(주고받는 대화)' : '수다 리액션(캠터리 흐름)'} 자막. 완성 영상 길이 ${d}초. 말하는 사람 수: ${plan.speakers || '화면에서 확인'}.
${segs.length ? `받아 적은 말 (완성 영상 초):\n${segs.map(x => `[${x.s}-${x.e}] ${x.t}`).join('\n')}\n` : ''}${st.caps}
${st.tiki ? TIKI_FUN : TALK_FUN}
${aiLang === 'en' ? `- 영어로만 쓴다 (한글·ㅋ 금지, 웃음은 lol). 글자 수는 위 한국어 기준 대신: 한 줄 ${TALK_LIM.en.line}자 이내, ■ 줄 ${TALK_LIM.en.dark}자 이내, 괄호 한마디 ${TALK_LIM.en.aside}자 이내.\n` : ''}${words.length ? `단어가 실제로 나오는 순간 (번호:초:단어). 철자는 틀릴 수 있으니 위 받아 적은 말·화면 자막·조사로 바로잡되, 위 받아 적은 말이 같은 말만 되풀이하면 이 목록을 믿는다:\n${words.map(w => `${w.id}:${w.t}:${w.w}`).join(' ')}
**자막 시각은 네가 초로 쓰지 않는다.** 위 규칙 예시의 [시작,끝,글] 대신 [단어 번호,"글"] 로 쓴다. 번호 = 이번에 새로 뜨는 줄의 **첫 단어를 말하는 바로 그 단어**의 번호. 새 줄에 적은 말이 아직 안 나왔는데 먼저 띄우거나, 다 지나간 뒤 띄우면 안 된다. 줄은 말한 순서대로 쌓고, 말에 있는 단어로 시작한다. 이 목록에 없는 말은 컷에서 잘려 안 들리는 말이니 자막 줄로 쓰지 않는다 (꼭 필요한 이름·배경은 괄호 한마디에). 말이 이어지는 동안 2초 넘게 자막이 그대로 멈춰 있지 않게 한다. ■ 암전도 그 말이 나오는 단어 번호로. 첫 자막은 처음 1초 안의 단어.\n` : ''}JSON 하나만 답해라: {"captions":${words.length ? `[[단어 번호,"${st.tiki ? '[CB]' : '[LT] (괄호 한마디)'} 줄1\\n줄2"]]` : `[[시작,끝,"${st.tiki ? '[CB]' : '[LT] (괄호 한마디)'} 줄1\\n줄2"]]`},"laugh":"웃음 꼬리 괄호 한마디","facts":["쓴 사실과 근거 한 줄씩"]}` : '';
    const BC = st.skin === 'beast' ? beastScore(fillHits(plan, info.file, FFMPEG)) : null;   // BEAST: 설명 자막 규칙 대신 스타일 규칙만 (숨죽임·여운·한 방 자리를 시각으로 알려 줘요)
    const beastAsk = BC && !memo ? `${common(E, st, info, plan, segs.length > 0)}
이미 정한 위 제목: ${JSON.stringify(base.frame)}
${st.check}
이번 할 일: BEAST MODE 자막. 완성 영상 길이 ${d}초. 보는 사람이 기술에 압도돼 저절로 뱉는 말만 쓴다. 기술 설명·순서 번호·방법·비유·농담·채널 이야기·댓글 유도는 한 줄도 쓰지 않는다.
시각표 (완성 영상 초):
${beastSeats(BC)}
${st.caps}
- 한 자막은 줄바꿈까지 합쳐 ${aiLang === 'en' ? '11자 이내의 영어 ("NO WAY", "AGAIN", "INSANE")' : '11자 이내'}. 모든 자리를 채울 필요는 없다. 비어 있는 시간이 더 많아야 한다. 같은 말은 "또" 말고는 되풀이하지 않는다.
- 0초부터 위 제목이 보이니 첫 꽂힘 전에는 자막을 넣지 않는다.
- 체급·점수는 조사나 화면으로 확인된 것만 쓴다 (예 "이번엔 130kg").${srcRule}
${fixed.length ? `- 아래 시각에는 말 자막이 나온다. 겹치지 않게:\n${fixed.map(x => `  [${x.s}-${x.e}] ${x.en || x.ko}`).join('\n')}\n` : ''}JSON 하나만 답해라: {"captions":[[시작,끝,"글"${aiLang === 'both' ? ',"영어"' : ''}]],"facts":["쓴 사실과 근거 한 줄씩"]}` : '';
    const NS = st.skin === 'neon' && plan.cuts.length > 1 ? neonScore(plan) : null, nAsk = NS && neonAsk({ head: common(E, st, info, plan, segs.length > 0), frame: base.frame, check: st.check, caps: st.caps, S: NS, memo, en: aiLang === 'en', src: srcRule, frames: await neonFrames(E, ctx, info, plan) });
    const wAsk = st.skin === 'why' && whyAsk({ head: common(E, st, info, plan, segs.length > 0), frame: base.frame, check: st.check, caps: st.caps, plan, fx: base.fx, d, memo, src: srcRule, en: aiLang === 'en' }), easy = easyOk(st);
    const shapeNote = (caps, last) => { const w = last && talkShape(caps, d, st.tiki); if (w) ctx.log('  ⚠️ 자막이 고른 스타일과 조금 달라요 (여러 번 물어도 못 맞췄어요): ' + w); };
    const j = await askClaude(E, ctx, nAsk || wAsk || beastAsk || captionAsk({ st, memo, plan, aiLang, speech, srcRule, talkAsk, brief: shortBrief(E.s) }) || `${shortBrief(E.s)}${skills(ctx, ['shorts-blueprint'])}${common(E, st, info, plan, segs.length > 0)}
이미 정한 위 제목·라벨·팝업: ${JSON.stringify({ frame: base.frame, fx: base.fx })}
${st.check}
이번 할 일: 기술 설명 자막 (해설 + 후크). 인트로와 아웃트로가 제일 중요하다. 둘 다 후크다.
${brainCaps}
${joins.length ? `- L2 내레이션이 꼭 있어야 하는 자리 (원본이 점프하거나 비트가 바뀌는 곳, 완성 영상 초): ${joins.map(x => `${x.t}초(${x.beat}${x.tag ? '·' + x.tag : ''})`).join(', ')}. 그 시각부터 1초 안에 시작하는 자막 하나씩.\n` : ''}${plan.story && plan.story.punch ? `- 마지막 자막(결)은 이 펀치로 닫는다: "${plan.story.punch}" (뜻을 살려 짧게 다듬어도 된다)\n` : ''}기술 설명 자막은 MAT STORY 레퍼런스처럼, 보는 사람이 그 기술·하이라이트를 하나하나 따라가게 만든다:
- 원속도 구간: 지금 무슨 일이 일어나는지 반말 구어체 한 줄 ("일부러 다리를 내줬어.", "스나이더가 다리 잡았지?", "이게 미끼야.").
- 슬로우 구간(SLOW): 기술을 단계로 쪼갠다. 단계마다 번호를 붙인다: "① 확 낮추기" → "② 허리 감고 들기" → "③ 그대로 넘기기". 단계 이름은 동작 그대로 짧게 (8~12자).
${st.kind === 'sport' ? `- 해결책보다 실수 먼저: 슬로우 단계(①②③) 바로 앞 자막 하나는 이 기술에서 보통 망하는 지점을 짚는다 ("보통 여기서 허리를 숙여.", "여기서 손 놓으면 끝이야."). 화면에 보이는 동작 기준. "90%" 같은 비율 숫자는 조사 근거 없으면 쓰지 마라 ("보통", "처음엔" 처럼).
- 기술 이름은 일상 비유로: 기술 이름(언더훅·수플렉스·더블렉 등)이 처음 나오는 자막 또는 바로 다음 자막에 누구나 아는 말로 한 번 풀어 준다 ("언더훅 = 겨드랑이에 팔 끼워 문 잠그기"). 비유는 동작 모양만 설명하고 새 사실을 만들지 않는다.
- 중간 떡밥: 영상 가운데쯤(${r1(d * 0.35)}~${r1(d * 0.65)}초)에 다음 장면을 궁금하게 만드는 한 줄 ("근데 진짜는 다음 동작이야.", "여기서 끝난 줄 알았지?"). 답은 바로 다음 컷에서 보여 준다.
- 군더더기 삭제: 같은 내용을 두 번 쓰지 마라 (앞 자막을 다른 말로 되풀이하는 것도 금지). 자막마다 새 정보 하나.
` : ''}- 숫자·결과는 정확히 (경기 시간, 점수). 모르는 건 쓰지 않는다.${srcRule}
- 강조할 핵심 단어 하나만 [[단어]] (노란색이 된다).
- 인트로(intro 컷 ${JSON.stringify(hookCuts[0] || [0, 2])}): 0초에 바로 시작. 결과/숫자/반전을 먼저 던진다. 인사, 설명, "오늘은" 금지.
- 아웃트로(outro 컷): 영상 끝(${d}초)까지. 다시 보게 만드는 한 줄 또는 댓글을 부르는 질문.
${st.caps}
${easy ? EASY_RULE + '\n' : ''}${who1 ? `- 인물 소개 첫 컷(${JSON.stringify(who1)}): 이 시각 안에서 시작하는 자막 하나로 누구인지 바로 알려 준다. 첫 줄 이름, 둘째 줄 대표 이력 하나 (예: "[[심권호]]\\n올림픽 2연패 레슬러"). 이름이 확인되지 않았으면 이름 없이 확인된 이력만.\n` : ''}- 한 자막 최대 2줄, 줄당 16자 이내, 줄바꿈은 \\n. 강조할 단어 하나만 [[단어]]. 자막끼리 겹치지 않게.
${fixed.length ? `- 아래 시각에는 영상 원문 자막(말)이 이미 나온다. 그 시각과 겹치게 쓰지 마라:\n${fixed.map(x => `  [${x.s}-${x.e}] ${x.en || x.ko}`).join('\n')}` : ''}
${aiLang === 'ko' ? '' : `- 언어: ${aiLang === 'en' ? '영어로만 쓴다 (자연스러운 영어 쇼츠 말투, 한 줄 32자 이내, 최대 2줄). 세 번째 칸에 영어.' : '한국어와 영어 둘 다. 세 번째 칸 한국어, 네 번째 칸 같은 뜻의 자연스러운 영어 (한 줄 32자 이내, 최대 2줄, [[ ]] 없이).'}`}
JSON 하나만 답해라: {"captions":[[시작,끝,"${aiLang === 'en' ? '영어' : '한국어'}"${aiLang === 'both' ? ',"영어"' : ''}]],"facts":["쓴 사실과 근거 한 줄씩"]}`,
      (x, last) => { const c = x.captions || []; if (!Array.isArray(c) || !c.length) return '자막이 없어요.';
        if (nAsk) return neonCheck(x, NS);
        if (wAsk) return whyCheck(x, d);
        if (beastAsk) { c.splice(0, c.length, ...capsAround(c, fixed)); return beastCheck(c, d, BC); }
        if (memo && !beats) { const err = checkMemoCaptions(memo, c, x.sources, d); if (err) return err; }
        if (beats && words.length) { const r = capsByWord(c, words, d, last); if (r.err) return r.err; r.captions = talkTag(r.captions); if (last) r.captions = talkLow(r.captions); const bad = talkCheck(r.captions, d, true, aiLang, last, st.tiki); if (!bad) { x.captions = r.captions; shapeNote(x.captions, last); } return bad; }
        if (beats) { x.captions = talkTag(c); const bad = talkCheck(x.captions, d, false, aiLang, last, st.tiki); if (!bad) shapeNote(x.captions, last); return bad; }
        c.splice(0, c.length, ...capsAround(c, fixed)); if (!c.length) return '자막이 모두 원문 자막과 겹쳐요. 비어 있는 시각에 써 주세요.';
        const lim = aiLang === 'en' ? 34 : 18; if (aiLang === 'both' && c.some(q => !String(q[3] || '').trim())) return '영어 칸(네 번째)이 빈 자막이 있어요.';
        if (aiLang === 'en' && c.some(q => /[가-힣]/.test(String(q[2] || '')))) return '영어 자막(en)에 한글이 섞였어요. 영어로만 써 주세요.';
        for (const [i, q] of c.entries()) { if (!(q[0] >= 0 && q[1] > q[0] && q[1] <= d + 0.6)) return `자막 ${i + 1}번 시각이 0~${d}초 밖이에요.`;
          if (String(q[2]).split(/\n|\\n/).some(l => l.replace(/\[\[|\]\]/g, '').length > lim)) return `자막 ${i + 1}번 한 줄이 ${lim - 2}자를 넘어요.`;
          const hit = fixed.find(f => q[0] < f.e - 0.05 && q[1] > f.s + 0.05); if (hit) return `자막 ${i + 1}번이 원문 자막 [${hit.s}-${hit.e}] 과 겹쳐요.`; }
        { const nz = t => String(t || '').replace(/\[\[|\]\]|\\n|\n|[\s.,!?~…"'“”]/g, ''), seen = new Map(); for (const [i, q] of c.entries()) { const k = nz(q[2]); if (k.length >= 4 && seen.has(k)) return `자막 ${i + 1}번이 ${seen.get(k) + 1}번과 같은 말이에요. 같은 내용은 한 번만.`; seen.set(k, i); } }
        if (c[0][0] > 0.3) return '첫 자막(인트로 후크)이 0초에 시작해야 해요.';
        if (c[c.length - 1][1] < d - 1.5) return '마지막 자막(아웃트로 후크)이 영상 끝까지 가야 해요.';
        if (memo) return '';
        if (easy && !who1 && vague(c[0][2])) return VAGUE_MSG;
        if (easy && !who1 && !last && !asks(c)) return ASK_MSG;   // 한 번만 다시 물어요. 끝내 없으면 그대로 쓰고 내가 고쳐요
        if (who1 && !c.some(q => q[0] >= who1[0] - 0.1 && q[0] < who1[1] - 0.5)) return `인물 소개 첫 컷(${who1[0]}~${who1[1]}초)에 누구인지 알려 주는 자막이 없어요.`;
        const miss = joins.filter(x => !c.some(q => q[0] >= x.t - 0.6 && q[0] <= x.t + 1.2) && !fixed.some(f => f.s <= x.t + 1.2 && f.e >= x.t));
        if (joins.length && miss.length > joins.length / 2) return `컷이 이어지는 자리에 내레이션 자막이 비어 있어요: ${miss.map(x => x.t + '초').join(', ')}`;
        return ''; }, beats ? 3 : 2);
    if (beats) laugh = String(j.laugh || '').trim();
    ai = j.captions.map(q => [+q[0], +q[1], String(q[2]), aiLang === 'both' ? String(q[3] || '') : '']);
    if (beastAsk) ai = beastClip(ai, plan);
    if (o.humanize !== false && aiLang !== 'en' && !beats && !beastAsk && !nAsk && !wAsk) humanized = await humanizeCaps(E, ctx, ai, st.tone);
    speech = speech.filter(x => !ai.some(q => x.s < q[1] - (memo ? 0 : 0.05) && x.e > q[0] + (memo ? 0 : 0.05)));   // 후크가 이기는 자리의 말 자막은 빼요
  }
  // 3) 하나로: [시작, 끝, 큰 글(한국어 또는 영어), 작은 영어 줄]
  const caps = [...speech.filter(x => x.ko || x.en).map(x => [x.s, x.e, x.ko || x.en, x.ko && x.en ? x.en : '']), ...ai.map(q => [q[0], q[1], q[2], q[3] || ''])].sort((a, b) => a[0] - b[0]);
  for (const [k, c] of caps.entries()) { const nx = caps[k + 1]; if (!['beast', 'neon', 'why'].includes(st.skin) && c[1] - c[0] < 1.2) c[1] = r1(Math.min(c[0] + 1.2, nx ? nx[0] : c[0] + 1.2)); }
  const j = { frame: topOf(base, o), capStyle: CAP_STYLES[o.capStyle] ? o.capStyle : 'mat', capFont: CAP_FONTS[o.capFont] ? o.capFont : '', fx: base.fx, credits: base.credits, captions: caps, mine: o.mine.filter(m => m[0] < d) };
  if (laugh) j.laugh = laugh;
  if (base.ranks) j.ranks = base.ranks; if (base.topFont) j.topFont = base.topFont; if (base.note) j.note = base.note; if (base.player) j.player = base.player; if (base.moves) j.moves = base.moves;
  writeJson(E.p('편집/AI자막.json'), { opt: { en: o.en, ko: o.ko, ai: o.ai, aiLang, lang }, speech, ai, mine: j.mine, humanized });
  if (E.s.steps.aibrand) E.s.steps.aibrand = { status: 'todo' };
  writeJson(E.p('편집/AI완성.json'), j);
  ctx.log(`자막: 원문 ${speech.filter(x => x.en).length}줄 · 번역 ${speech.filter(x => x.ko).length}줄 · 해설/후크 ${ai.length}줄 · 내 자막 ${j.mine.length}줄`);
  prog({ stage: 'render', info: [['해설·후크', ai.length ? ai.length + '줄' : '끔'], ['내 자막', j.mine.length + '줄']],
    rows: { head: ['시각', '종류', '영어 원문', '한국어 / 자막'], rows: [...speech.map(x => [x.s, '원문', x.en, x.ko]), ...ai.map(q => [q[0], '해설·후크', '', q[2]]), ...j.mine.map(q => [q[0], '내 자막', '', q[2]])].sort((a, b) => a[0] - b[0]).map(r => [r1(r[0]) + '초', r[1], r[2], String(r[3]).replace(/\\n|\n/g, ' / ')]) } });
  await render(E, liveCtx(ctx, E, 'aisubs', '자막 입히는 중', plan.duration, prog), st, plan, j, '편집/AI완성.mp4');
  prog({ live: null });
  for (const c of caps.filter((_, k) => k % Math.max(1, Math.ceil(caps.length / 3)) === 0).slice(0, 3)) await prog.snap(ctx, '편집/AI완성.mp4', (c[0] + c[1]) / 2, `${r1(c[0])}초 자막`);
  prog({ stage: 'done' });
}

// ---------- 자막 모양 (MAT STORY 브랜드 4개: 스타일 기본 + 시리즈 3색) ----------
// top: 위 칸 배경 / l1·l2: 위 고정 제목 두 줄 (c 글자색, box 박스색, acc [[강조]] 색) / cap: 아래 말·설명 자막 (c, box 또는 outline, size, q 따옴표, acc [[강조]] 색)
// 위 칸 틀은 MAT 틀에서만 바뀌고, 아래 자막 색·박스는 모든 틀에 적용돼요. 예전 레퍼런스 자막 id 는 모르는 값 → 스타일 기본으로 그려요.
export const CAP_STYLES = {
  mat: { name: '스타일 기본' },
  breakdown: { name: 'BREAKDOWN · 흰 제목 + 빨간 강조 / 먹색 띠 자막', top: 'black', l1: { c: 'FFFFFF', acc: 'D3242E' }, l2: { c: 'C4C4C4', acc: 'D3242E' }, cap: { c: 'FFFFFF', box: '0B0B0C', size: 64, acc: 'D3242E' } },
  noway: { name: 'NO WAY · 흰·노랑 제목 / 크고 굵은 흰 자막 + 노란 강조', top: 'black', l1: { c: 'FFFFFF', acc: 'FFD600' }, l2: { c: 'FFD600', acc: 'FFFFFF' }, cap: { c: 'FFFFFF', outline: '000000', size: 84, acc: 'FFD600' } },
  reacts: { name: 'REACTS · 크림 제목 + 파란 띠 / 크림 상자 자막', top: 'black', l1: { c: 'F3EAD6', acc: '2F6BFF' }, l2: { c: 'FFFFFF', box: '2F6BFF' }, cap: { c: '0B0B0C', box: 'F3EAD6', size: 60, acc: '2F6BFF' } },
};
// 자막 글꼴 (api 112): 맥에 깔린 한글 글꼴만 (libass 가 찾아요). 제목·자막에 같이 써요
export const CAP_FONTS = {
  anton: { name: 'Anton', family: 'Anton' },
  bebas: { name: 'Bebas Neue', family: 'Bebas Neue' },
  bangers: { name: 'Bangers', family: 'Bangers' },
  blackops: { name: 'Black Ops One', family: 'Black Ops One' },
  helvetica: { name: 'Helvetica Neue', family: 'Helvetica Neue' },
  impact: { name: 'Impact', family: 'Impact' },
  arialblack: { name: 'Arial Black', family: 'Arial Black' },

  '': { name: '산돌고딕 (기본)', family: '' },
  dohyeon: { name: '배민 도현 (굵고 각진)', family: 'BM Dohyeon' },
  gmarket: { name: 'G마켓 산스 (깔끔 굵게)', family: 'Gmarket Sans TTF Bold' },
  nanum: { name: '나눔고딕 ExtraBold', family: 'NanumGothic ExtraBold' },
  kirang: { name: '기랑해랑 (손글씨 장난)', family: 'BM Kirang Haerang' },
  yeonsung: { name: '연성 (손글씨 붓펜)', family: 'BM Yeonsung' },
  pen: { name: '나눔 손글씨 펜', family: 'Nanum Pen Script' },
};
// 자막 줄마다 모양 (레퍼런스 쇼츠: 설명 = 흰 글씨 굵은 테두리 · 반전 = 빨강 글씨 검은 상자 · 펀치 = 노랑 · 반응 = 빨강 크게 "???")
export const CAP_LOOKS = {
  desc: { name: '설명 · 흰 글씨 굵은 테두리', style: 'LkDesc', acc: '&H0000E6FF&' },
  twist: { name: '반전 · 빨강 글씨 검은 상자', style: 'LkTwist', acc: '&H00FFFFFF&' },
  punch: { name: '펀치 · 노랑 글씨', style: 'LkPunch', acc: '&H00FFFFFF&' },
  react: { name: '반응 · 빨강 크게 (??? !!!)', style: 'LkReact', acc: '&H0000E6FF&' },
};
export const CAP_POS = ['', 'mid', 'top'];   // 아래(틀 기본) · 가운데 · 위 (영상 칸 안)
const capMeta = r => { const look = CAP_LOOKS[r && r.look] ? r.look : '', pos = CAP_POS.includes(r && r.pos) ? r.pos : ''; return look || pos ? { look, pos } : null; };
const capQ = (cs, t) => cs?.cap?.q ? cs.cap.q + t + cs.cap.q : t;

// ---------- 그리기 (ASS) ----------
const bgr = hex => `&H00${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}&`;
// 브랜드 그림: 브랜드 폴더(~/Desktop/유투브) 기준 상대 경로들 중 처음으로 있는 파일 (없으면 리포 내장 애셋 확인, 없으면 null)
const brandFile = (root, ...rels) => {
  for (const r of rels.filter(Boolean)) {
    const p = path.join(root, r); if (exists(p)) return p;
    if (/^브랜드\/asianwrestling_/.test(r)) { const fb = path.join(HERE, '../outputs/assets/asianwrestling', path.basename(r)); if (exists(fb)) return fb; }
  }
  return null;
};
// 한 줄 글자 폭 (Apple SD Gothic Neo Bold, 글자 크기 1 기준 실측): 한글 0.72 · 띄어쓰기 0.25 · 영문 대문자·숫자 0.47 · 소문자 0.38
const textW = t => [...String(t)].reduce((a, c) => a + (c === ' ' ? 0.25 : /[A-Z0-9]/.test(c) ? 0.47 : /[a-z]/.test(c) ? 0.38 : /[ -~]/.test(c) ? 0.4 : 0.72), 0);
// [[강조]] 단어 뒤에 깔 빨간 테이프 (ASS 그리기). 줄은 가운데(540, y) 정렬, fs = 그 줄 글자 크기
const tapeDraw = (t, y, fs, col, cx = 540, drop = 0) => { const m = /\[\[(.+?)\]\]/.exec(String(t)); if (!m) return null;
  // 글씨 쪽(hiT)에서 강조어 앞뒤에 띄어쓰기 폭(\\h)을 넣어 테이프 자리를 만들어요 → 폭 계산에도 같은 띄어쓰기를 넣어요
  const plain = String(t).replace(/\[\[(.+?)\]\]/, ' $1 ').replace(/\[\[|\]\]/g, ''), pre = String(t).slice(0, m.index).replace(/\[\[|\]\]/g, '');
  const x = Math.round(cx - textW(plain) * fs / 2 + textW(pre) * fs + 0.04 * fs), w = Math.round(textW(' ' + m[1] + ' ') * fs - 0.08 * fs), y0 = Math.round(y - 0.56 * fs), h = Math.round(fs);
  return `{\\an7${drop ? `\\move(${x},${y0 - drop},${x},${y0},0,${LAY_DROP})` : `\\pos(${x},${y0})`}\\org(${x + w / 2},${y0 + h / 2})\\frz1.5\\bord0\\shad0\\1c${col}\\fad(60,0)\\p1}m 0 0 l ${w} 0 ${w} ${h} 0 ${h}{\\p0}`; };
const esc = s => String(s ?? '').replace(/\\n/g, '\n').replace(/[{}\\]/g, '').replace(/\r?\n/g, '\\N');
// 작은 영어 원문 줄: 한 줄 38자 안팎으로 접어요 (ASS 는 자동 줄바꿈을 끔)
const wrapEn = t => { const ls = ['']; for (const w of String(t).split(/\s+/)) { if (ls[ls.length - 1] && (ls[ls.length - 1] + ' ' + w).length > 38) ls.push(w); else ls[ls.length - 1] = (ls[ls.length - 1] + ' ' + w).trim(); } return ls.slice(0, 3).map(esc).join('\\N'); };
// 영어로만 된 큰 자막은 글씨를 줄여요 (한 줄 30자 안팎이 화면에 들어가게)
// 영어로만 된 긴 큰 자막은 32자 안팎에서 접어요 (이미 줄바꿈이 있으면 그대로)
const wrapMain = t => { t = String(t); if (/[가-힣]/.test(t) || /\n|\\n/.test(t) || t.length <= 32) return t; const ls = ['']; for (const w of t.split(/\s+/)) { if (ls[ls.length - 1] && (ls[ls.length - 1] + ' ' + w).length > 32) ls.push(w); else ls[ls.length - 1] = (ls[ls.length - 1] + ' ' + w).trim(); } return ls.slice(0, 3).join('\n'); };
const latin = t => /[가-힣]/.test(String(t)) ? '' : '{\\fs54}';
const enTail = en => en ? `\\N{\\fs40\\b0\\bord4\\c&HDCDCDC&}${wrapEn(en)}` : '';
// 내 자막: 노란 글씨, 영상 위쪽 (다른 자막과 안 겹치게)
const mineEv = (fin, add, y) => { for (const [a, b, t] of fin.mine || []) add(a, b, 8, 'Cap', `{\\an8\\pos(540,${y})\\fs58\\c&H00E6FF&\\bord6}${esc(t)}`); };
const ts = x => { x = Math.max(0, x); const h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), s = x % 60; return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
// 고른 자막 모양의 ASS 스타일 줄들 (Title·Title2·T1·T2·Cap)
const capSty = (S, cs) => { const t = cs.l1 || { c: 'FFFFFF' }, t2 = cs.l2 || { c: 'FFFFFF' }, c = cs.cap, oc = c.box ? bgr(c.box) : c.outline ? bgr(c.outline) : '&H00000000&';
  return [S('Title', 84, bgr(t.c), 0), S('Title2', 84, bgr(t2.c), 0), S('T1', 80, bgr(t.c), 14, 3, bgr(t.box || '000000')), S('T2', 80, bgr(t2.c), 14, 3, bgr(t2.box || '000000')),
    c.box ? S('Cap', c.size, bgr(c.c), 14, 3, oc) : S('Cap', c.size, bgr(c.c), 7).replace(/,&H00000000&,&H00000000&,-1/, `,${oc},&H00000000&,-1`)]; };
// ---------- 기술 동그라미 (모든 틀 공통) ----------
// 원본 프레임 x,y(0~1) → 틀의 영상 칸 좌표. 1차 컷은 영상 칸을 꽉 채우게 키우고 가운데를 잘라요 (scale increase + crop)
// 원본 좌표(0~1) → 화면 좌표. plan 을 주면 그 시각(t, 출력 기준)의 컷 확대(zoom)·위치(panX·panY)대로 (작업판 장면 편집기, api 110)
const vxy = (src, L, plan) => { const VX = L.vx || 0, VW = L.vw || W, sh = src.h * (1 - (src.cb || 0)), sc0 = Math.max(VW / src.w, L.vh / sh);
  return (x, y, padY = 40, t) => { const f = cutFrameOf(plan && t != null ? (plan.cuts || []).find(c => c.out && t >= c.out[0] && t < c.out[1]) : null), sc = sc0 * f.zoom,
    ox = (src.w * sc - VW) * f.panX, oy = (sh * sc - L.vh) * f.panY;
    return [Math.round(Math.min(VX + VW - 60, Math.max(VX + 60, x * src.w * sc - ox + VX))), Math.round(Math.min(L.vy + L.vh - padY, Math.max(L.vy + padY, y * src.h * sc - oy + L.vy)))]; }; };
// 컷 화면 잡기: zoom 1~4 (1 = 화면 칸을 꽉 채우는 기본), panX·panY 0~1 (0 = 왼쪽/위 끝, 0.5 = 가운데, 1 = 오른쪽/아래 끝)
const cl01 = (v, d = 0.5) => v == null || v === '' || !Number.isFinite(+v) ? d : Math.min(1, Math.max(0, +v));
export const cutFrameOf = c => ({ zoom: c && Number.isFinite(+c.zoom) ? Math.min(4, Math.max(1, +c.zoom)) : 1, panX: cl01(c && c.panX), panY: cl01(c && c.panY) });
// 손으로 그린 듯한 타원: 한 바퀴 조금 넘게 돌고(끝이 살짝 겹침) 반지름이 조금씩 흔들려요
const handEllipse = (rx, ry) => { const pts = [], a0 = -2.2, n = 44;
  for (let k = 0; k <= n; k++) { const t = a0 + (2 * Math.PI + 0.45) * k / n, w = 1 + 0.035 * Math.sin(3 * t + 0.6) + 0.02 * k / n;
    pts.push(`${Math.round(rx + rx * w * Math.cos(t))} ${Math.round(ry + ry * w * Math.sin(t))}`); }
  return `m ${pts[0]} l ${pts.slice(1).join(' ')}`; };
// 동그라미 + (이름이 있으면) 화살표 + 이름표. 왼쪽부터 쓱 그려지고, 이름표는 조금 뒤에 나와요.
// col = 선 색(ASS &H..&), glow = 흰 빛 번짐 (리플레이·분석 룩)
// 매끈한 타원 (스포트라이트 구멍). dir = -1 이면 반대 방향으로 돌아서 큰 네모 안에서 구멍이 돼요 (채우기 규칙과 상관없이)
const smoothEllipse = (cx, cy, rx, ry, dir = 1) => { const pts = [], n = 48;
  for (let k = 0; k < n; k++) { const t = dir * 2 * Math.PI * k / n; pts.push(`${Math.round(cx + rx * Math.cos(t))} ${Math.round(cy + ry * Math.sin(t))}`); }
  return `m ${pts[0]} l ${pts.slice(1).join(' ')}`; };
// 스포트라이트 (look 'spot'): 동그라미 바깥 경기 화면을 검게 누르고(가장자리 부드럽게), 안쪽은 노랗게 살짝 물들여요. 자막·제목보다 아래 층(1)이라 글은 그대로 보여요.
// 스포트라이트 (look 'spot'): 강조 자리 바깥 경기 화면을 검게 누르고(가장자리 부드럽게), 안쪽은 노랗게 살짝 물들여요. 자막·제목보다 아래 층(1)이라 글은 그대로 보여요.
// hole = 큰 네모 안에서 구멍이 되는 반대 방향 도형, fill = 같은 자리 정방향 도형 (ASS 그림 명령)
const SPOT_C = '&H0000D6FF&';   // 스포트라이트 안쪽은 어느 틀이든 노랑 (테두리만 틀 색)
function spotDraw(add, a, b, hole, fill, L, col) {
  const y1 = L.vy + L.vh, clip = `\\clip(${L.vx || 0},${L.vy},${(L.vx || 0) + (L.vw || W)},${y1})`, fade = '\\fad(220,180)';
  add(a, b, 1, 'Draw', `{\\an7\\pos(0,0)${clip}\\1c&H000000&\\1a&H24&\\bord0\\shad0\\blur28${fade}\\p1}m 0 ${L.vy - 60} l ${W} ${L.vy - 60} l ${W} ${y1 + 60} l 0 ${y1 + 60} ${hole}`);
  add(a, b, 1, 'Draw', `{\\an7\\pos(0,0)${clip}\\1c${SPOT_C}\\1a&HD0&\\bord0\\shad0\\blur22${fade}\\p1}${fill}`);
}
// 내가 그리거나 칠한 강조 영역 (f.area = [[[x,y],…],…], 완성 화면 1080x1920 좌표). 3점 넘는 도형만, 최대 8개
export const areaOf = f => Array.isArray(f && f.area) ? f.area.filter(p => Array.isArray(p) && p.length >= 3 && p.every(q => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1]))).slice(0, 8) : [];
const polyArea = p => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + (+q[0]) * (+r[1]) - (+r[0]) * (+q[1]); }, 0);
// dir = 1 정방향(네모와 같은 쪽), -1 반대 방향 = 네모 안의 구멍
const polyPath = (p, dir = 1) => { const q = Math.sign(polyArea(p)) === dir ? p : [...p].reverse(); const pts = q.map(([x, y]) => `${Math.round(+x)} ${Math.round(+y)}`); return `m ${pts[0]} l ${pts.slice(1).join(' ')}`; };
const INST = f => holdOf(f) >= 0.2;   // 멈춤 동그라미 = 즉시 뜨기
function markDraw(add, a, b, f, X, Yp, L, col, glow) {
  let rx = ringR(f), ry = Math.round(rx * 0.8);
  let cy = Math.min(L.vy + L.vh - ry - 10, Math.max(L.vy + ry + 10, Yp));
  const ar = f.look === 'spot' ? areaOf(f) : [];
  if (ar.length) {   // 내가 정한 영역: 그 모양 그대로 구멍 + 노란 테두리
    const xs = ar.flat().map(q => +q[0]), ys = ar.flat().map(q => +q[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    X = Math.round((bx0 + bx1) / 2); cy = Math.round((by0 + by1) / 2); rx = Math.max(30, Math.round((bx1 - bx0) / 2)); ry = Math.max(30, Math.round((by1 - by0) / 2));
    spotDraw(add, a, b, ar.map(p => polyPath(p, -1)).join(' '), ar.map(p => polyPath(p, 1)).join(' '), L, col);
    const shape = ar.map(p => polyPath(p, 1)).join(' '), clip = `\\clip(${L.vx || 0},${L.vy},${(L.vx || 0) + (L.vw || W)},${L.vy + L.vh})`;
    add(a, b, 8, 'Draw', `{\\an7\\pos(0,0)${clip}\\1a&HFF&\\3c${col}\\3a&H70&\\bord18\\blur12\\fad(200,160)\\p1}${shape}`);
    add(a, b, 9, 'Draw', `{\\an7\\pos(0,0)${clip}\\1a&HFF&\\3c${col}\\bord6\\blur0.8\\fad(200,160)\\p1}${shape}`);
  } else {
    const x0 = X - rx, y0 = cy - ry, shape = handEllipse(rx, ry);
    if (f.look === 'spot') { const hx = Math.round(rx * 1.12), hy = Math.round(ry * 1.12); spotDraw(add, a, b, smoothEllipse(X, cy, hx, hy, -1), smoothEllipse(X, cy, hx, hy), L, col); glow = true; }
    // 멈춤이 있는 동그라미는 그리는 효과 없이 한 번에 떠요 → 나오자마자 영상이 멈춰도 동그라미·이름표가 다 보여요
    const wipe = INST(f) ? '' : `\\clip(${x0 - 30},${y0 - 30},${x0 - 30},${y0 + 2 * ry + 30})\\t(0,280,\\clip(${x0 - 30},${y0 - 30},${x0 + 2 * rx + 40},${y0 + 2 * ry + 30}))`;
    add(a, b, 8, 'Draw', `{\\an7\\pos(${x0},${y0})\\1a&HFF&\\3c&H000000&\\3a&H90&\\bord${glow ? 18 : 13}\\blur${glow ? 12 : 5}${glow ? `\\3c${col}\\3a&H70&` : ''}${wipe}\\fad(0,160)\\p1}${shape}`);
    add(a, b, 9, 'Draw', `{\\an7\\pos(${x0},${y0})\\1a&HFF&\\3c${col}\\bord7\\blur0.8${wipe}\\fad(0,160)\\p1}${shape}`);
  }
  const t = String(f.t || '').replace(/[{}\\]/g, '').trim(); if (!t) return;
  const fs = 66, tw = Math.round(textW(t) * fs), AL = 96, ay = cy - Math.round(ry * 0.35), late = INST(f) ? '' : '\\alpha&HFF&\\t(240,360,\\alpha&H00&)';
  const right = X + rx + 18 + AL + 14 + tw <= W - 24, left = X - rx - 18 - AL - 14 - tw >= 24;
  const side = f.side === 'right' ? 1 : f.side === 'left' ? -1 : f.side === 'top' ? 0 : right && (X <= W / 2 || !left) ? 1 : left ? -1 : 0;
  if (side) {   // 옆: ← 이름  /  이름 →  (화살표 끝이 동그라미 테두리를 가리켜요)
    const tip = X + side * (rx + 18), tail = tip + side * AL;
    const arrow = `m 0 0 l ${30 * side} -17 l ${30 * side} -5 l ${AL * side} -5 l ${AL * side} 5 l ${30 * side} 5 l ${30 * side} 17`;
    add(a, b, 9, 'Draw', `{\\an7\\pos(${tip},${ay})\\1c${col}\\3c&H000000&\\bord3\\shad0${late}\\p1}${arrow}`);
    add(a, b, 9, 'MarkT', `{\\an${side > 0 ? 4 : 6}\\pos(${tail + side * 14},${ay})\\c${col}${late}}${t}`);
  } else {      // 양옆이 좁으면 위에: 이름 ↓
    const tip = cy - ry - 14;
    add(a, b, 9, 'Draw', `{\\an7\\pos(${X},${tip})\\1c${col}\\3c&H000000&\\bord3\\shad0${late}\\p1}m 0 0 l -17 -30 l -5 -30 l -5 -${AL - 20} l 5 -${AL - 20} l 5 -30 l 17 -30`);
    add(a, b, 9, 'MarkT', `{\\an2\\pos(${X},${tip - AL + 14})\\c${col}${late}}${t}`);
  }
}
const markStyle = (S, size = 66) => S('MarkT', size, '&H00FFFFFF&', 6);
// 동그라미 자리: 작업판에서 내가 옮겼으면(px, py = 완성 화면 좌표) 그 자리, 아니면 Claude 가 본 원본 프레임 x,y 를 틀 좌표로
const hasPx = f => f.px != null && f.px !== '' && Number.isFinite(+f.px) && Number.isFinite(+f.py);
const ringAt = (f, conv, t) => hasPx(f) ? [Math.round(Math.min(W, Math.max(0, +f.px))), Math.round(Math.min(H, Math.max(0, +f.py)))] : conv(+f.x, +f.y, undefined, t);
const ringR = f => Math.round(Math.min(260, Math.max(70, (+f.r || 0.11) * W)));
// 동그라미 멈춤: 동그라미와 이름표가 뜨는 바로 그 프레임 영상을 그 장면에서 h초 멈춰요 (시청자가 글을 다 읽게).
// f.hold = 멈출 초 (0 = 안 멈춤). 안 정했으면 동그라미는 HOLD0초, 스포트라이트(하이라이트)는 안 멈춤. 인트로(처음 IN_D초)·맨 끝 0.3초 안은 멈추지 않아요
export const HOLD0 = 1.5;
// TOP 5 순위 카드(type card): 순위가 바뀌는 첫 장면을 TOP_CARD 초 멈추고 그 위에 큰 "N위" 카드 (fx [a, a+TOP_CARD_ON, {type:'card', hold}])
// 카드는 TOP_CARD_ON 초(6프레임) 그리고 그 한가운데서 멈춰요. 0.05초(1~2프레임)만 그리면 프레임이 하나만 어긋나도 카드 없는 빈 화면이 멈췄어요 (2026-12-17)
export const TOP_CARD_ON = 0.2;
export const TOP_CARD = 1.3;
export const TOP_C = { 5: '4FC3F7', 4: '81C784', 3: 'FF8A65', 2: 'CFD8DC', 1: 'FFD54F' };   // 순위 색: 5위 하늘 · 4위 초록 · 3위 주황 · 2위 은 · 1위 금
export const holdOf = f => !f ? 0 : f.type === 'card' ? Math.min(4, Math.max(0, +f.hold || TOP_CARD)) : f.type !== 'ring' ? 0 : f.hold != null && f.hold !== '' && Number.isFinite(+f.hold) ? Math.min(4, Math.max(0, +f.hold)) : f.look === 'spot' ? 0 : HOLD0;
export function holdsOf(fx, d, t0 = 2.2) {
  const out = [];
  for (const x of fx || []) { const h = x && holdOf(x[2]); if (!(h >= 0.2)) continue;
    // 동그라미가 뜨는 첫 프레임에서 바로 멈춤 (동그라미·이름표는 그리는 효과 없이 바로 떠요). 카드는 카드가 보이는 구간 한가운데서
    const t = Math.round((x[2].type === 'card' ? (+x[0] + +x[1]) / 2 : Math.min(+x[1] - 0.05, +x[0] + 0.01)) * 1000) / 1000;
    if (!(t >= t0 && t <= d - 0.3)) continue;   // 인트로(브랜드 단계가 처음 IN_D 초를 훅 글자 장면으로 바꿔요)·맨 끝은 멈추지 않아요
    const o = out.find(y => Math.abs(y.t - t) < 0.2); if (o) o.h = Math.max(o.h, h); else out.push({ t, h: r1(h) }); }
  return out.sort((p, q) => p.t - q.t);
}
// TOP 5 양식 내가 고치기 (E.s.topText = {ranks: [[선수, 기술, 선수 영문, 기술 영문]…] 5위부터, font: CAP_FONTS 키}): AI 가 정한 ranks 글자를 덮고 글꼴(j.topFont)을 정해요
export function applyTop(E, j) {
  const T = E.s.topText; if (!T) return j;
  if (T.font != null) { if (CAP_FONTS[T.font] && T.font) j.topFont = T.font; else delete j.topFont; }
  if (Array.isArray(T.ranks) && Array.isArray(j.ranks) && T.ranks.length === j.ranks.length)
    j.ranks = j.ranks.map((r, k) => { const e = T.ranks[k] || []; return [r[0], r[1], ...[0, 1, 2, 3].map(i => e[i] != null ? String(e[i]).trim() : (r[i + 2] || '')), ...r.slice(6)]; });
  return j;
}
// TOP 5 양식: 순위 시각을 컷 출력 구간에 딱 맞추고(컷 하나 = 순위 하나), 순위마다 카드 멈춤 fx 를 붙여요. 첫 순위는 인트로 안이라 멈추지 않고 움직이는 장면 위에 카드만
export function topCards(j, plan) {
  const r = j.ranks, c = plan.cuts || [], q = n => Math.round(n * 1000) / 1000;
  if (!Array.isArray(r) || r.length !== c.length || c.some(x => !x.out)) return j;
  j.ranks = r.map((x, k) => [q(+c[k].out[0]), q(+c[k].out[1]), ...x.slice(2)]);
  // 확정 양식에는 동그라미·이름표가 없어요 (순위마다 1.5초씩 더 멈춰 순위 흐름이 끊겼어요) → 카드만
  j.fx = (j.fx || []).filter(f => !(f && f[2] && (f[2].type === 'card' || f[2].type === 'ring')));
  for (const x of j.ranks) j.fx.push([x[0], q(Math.min(x[1], x[0] + TOP_CARD_ON)), { type: 'card', hold: TOP_CARD }]);
  return j;
}
// 네온 라인업 이름 확인용: 장면마다 움직임 시작·멈추는 순간을 크게 (점수판 글자를 읽어야 해요)
async function neonFrames(E, ctx, info, plan) {
  const dir = E.p('편집/이름프레임'), out = []; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  for (const [k, c] of plan.cuts.slice(1).entries()) for (const [i, t] of [+c.a + 0.1, c.hit != null ? +c.hit : +c.a + 1, (c.hit != null ? +c.hit : +c.a + 1) + 1.3].entries()) { const f = path.join(dir, `p${k + 1}_${i + 1}.jpg`);
    try { await ff(['-ss', String(r1(t)), '-i', info.file, '-frames:v', '1', '-vf', 'scale=1600:-2', '-q:v', '3', f], { ...ctx, onTime: null, liveJpg: null }); if (exists(f)) out.push(`${k + 1}번째 장면 ${['시작', '멈추는 순간', '그 뒤 (다른 경기로 바뀌었으면 무시)'][i]}: ${f}`); } catch (e) { if (e instanceof StopError) throw e; } }
  return `[이름 정확도: 이 영상에서 가장 중요하다] 아래 원본 프레임을 Read 로 한 장도 빼지 말고 본다:\n${out.join('\n')}\n- 점수판에 두 사람이 있으면 기술을 거는 쪽이 누구인지 유니폼 색·학교·국가 글자로 맞춰 본다. 넘긴 쪽과 착지 뒤 위에 있는 쪽이 다르거나 누가 걸었는지 애매하면 한 사람 이름만 쓰지 말고 점수판의 두 이름을 "A vs B" 로 쓴다. 점수판도 안 보이면 이름을 쓰지 않는다. 사람 이름의 한글 표기는 널리 쓰는 표기로, 모르면 점수판에 보이는 성만 쓴다. 화면에 "M. Shapiro" 처럼 줄여 적혀 있으면 조사로 전체 이름이 확인될 때만 늘려 쓴다.\n`;
}
// 왜? 해설: 동그라미마다 그 순간 화면을 크게 뽑아 자리를 다시 물어요. 못 물으면 처음 자리 그대로
async function spotRings(E, ctx, info, plan, fx) {
  if (!fx.length) return fx; const dir = E.p('편집/동그라미프레임'), list = [], vs = await probe(info.file, ctx), ar = srcArea(plan); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  for (const [i, x] of fx.entries()) { const q = whySpot(plan, +x[0], (vs.width || 16) / (vs.height || 9)), win = ar ? [0, 1] : q.win, file = path.join(dir, `o${i + 1}.jpg`);
    try { await ff(['-ss', String(q.src), '-i', info.file, '-frames:v', '1', '-vf', `crop=iw*${win[1].toFixed(4)}:ih:iw*${win[0].toFixed(4)}:0,scale=-2:1280`, '-q:v', '3', file], { ...ctx, onTime: null, liveJpg: null }); if (exists(file)) list.push({ x, t: x[2].t || '', file, win }); } catch (e) { if (e instanceof StopError) throw e; } }
  if (!list.length) return fx;
  try { const j = await askClaude(E, ctx, spotAsk(list), x => spotCheck(x, list.length)); for (const [i, q] of j.spots.entries()) ctx.log(`  동그라미 ${i + 1} "${list[i].t}": ${q.ok ? '자리 확인 (' + String(q.see || '').slice(0, 50) + ')' : '그 순간에 안 보여서 뺐어요'}`); return spotPut(fx, list, j.spots); }
  catch (e) { if (e instanceof StopError) throw e; ctx.log('  동그라미 자리를 다시 확인하지 못해 처음 자리를 써요: ' + String(e.message || e).slice(0, 120)); return fx; }
}
// TOP 5 정확도: 순위 컷마다 원본 프레임 3장을 크게(1600px) 뽑아 점수판·이름 자막 글자를 직접 읽게 해요 (5x5 시트 칸은 384px 라 점수판 글자를 못 읽어요)
async function topFrames(E, ctx, info, plan) {
  const dir = E.p('편집/순위프레임'), n = (plan.cuts || []).length, out = [];
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  for (const [k, c] of (plan.cuts || []).entries()) { const a = +c.a, b = +c.b, ts = [a + Math.min(0.3, (b - a) / 4), (a + b) / 2, b - Math.min(0.3, (b - a) / 4)], fs3 = [];
    for (const [i, t] of ts.entries()) { const f = path.join(dir, `r${k + 1}_${i + 1}.jpg`);
      try { await ff(['-ss', String(r1(t)), '-i', info.file, '-frames:v', '1', '-vf', 'scale=1600:-2', '-q:v', '3', f], { ...ctx, onTime: null, liveJpg: null }); if (exists(f)) fs3.push(f); }
      catch (e) { if (e instanceof StopError) throw e; } }
    out.push(`- ${n - k}위 (ranks ${k + 1}번, 원본 ${r1(a)}~${r1(b)}초): ${fs3.join(' , ')}`); }
  ctx.log(`순위마다 원본 프레임을 크게 뽑았어요 (${n}개 순위 × 3장) → 점수판·이름 자막으로 선수를 확인해요`);
  return `
[TOP 5 정확도 — 이 쇼츠에서 가장 중요하다. 틀린 선수 이름·틀린 기술 이름은 절대 안 된다]
순위마다 원본 프레임을 크게 뽑았다. Read 로 한 장도 빼지 말고 보고, 점수판·이름 자막·원본 라벨 글자를 직접 읽는다:
${out.join('\n')}
- 선수 이름: (1) 그 순위 프레임의 점수판·이름 자막에 그 선수 이름이 보이거나, (2) 프레임의 대회 표시·상대 이름·경기 시각으로 그 경기를 특정하고 조사(UFCStats·UFC.com·Sherdog 등)에서 A·B 등급으로 확인한 경우만 쓴다. 점수판에 두 선수가 있으면 기술을 거는 쪽이 누구인지(트렁크 색·점수판 색 표시)까지 확인한다. 하나라도 불확실하면 "" 로 비운다 (사람이 작업판에서 채운다). 짐작·비슷해 보임·유명해서는 근거가 아니다.
- 기술 이름: 원본 화면 라벨(예 "rear body locks")이 있으면 그것을 한글로, 없으면 프레임에 실제로 보이는 동작 그대로. 다른 순위와 이름이 겹치면 차이가 드러나게 (예 "리어 바디락 리프트" / "리어 바디락 트립").
- 근거(ranks 마지막 칸): 선수 이름을 본 곳(파일 이름 + 읽은 글자, 또는 조사 출처·등급)과 기술 이름을 본 곳을 적는다.
- 같은 선수가 두 순위에 나오면 정말 같은 선수인지 다시 확인한다.
`;
}
// 자막 편집기는 멈춤이 들어간 스타일본(AI스타일본.mp4)을 보며 고쳐요 → 그 시각(멈춤 후)을 그리기 시각(멈춤 전)으로 바꿔요 (api 115)
const HOLD_C = new Map();
// 예상 동작 멈춤 목록. 수다 리액션(yt-talk)은 끝에 장면이 더 붙는 틀이라 넣지 않아요
export const movesFor = (E, d) => E.s.moves && styleOf(E).skin !== 'talk' ? movesClean(E.s.moves, d, IN_D) : [];
// 최종 효과 (E.s.mots, api 181): 숫자·쿵·펜. 시각은 멈춤 전 기준으로 저장하고, 다 그린 영상 위에 마지막으로 얹어요
const MOT_NAMES = { count: '숫자', flash: '쿵', pen: '펜' };
async function drawMots(E, ctx, outRel, d, holds) {
  const han = /[가-힣ㄱ-ㅎ]/, en = v => E.s.englishOutput && han.test(v || '') ? '' : v;   // 영어판에는 한글 단위·이름을 빼요
  const list = MOTS.clean(E.s.mots, d).map(m => m.k === 'count' ? { ...m, pre: en(m.pre), unit: en(m.unit) } : m);
  const q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  try { if (await bakeMots(E.p(outRel), list, { holds, q, fontsDir: captionFontDir(E), recolor: x => chPal(E, x) }, ctx)) ctx.log(`효과 ${list.length}개: ${list.map(m => `${r1(m.t)}초 ${MOT_NAMES[m.k]}`).join(', ')}`); }
  catch (e) { if (e instanceof StopError) throw e; throw new StepError('효과를 얹지 못했어요: ' + (lastLines(e.err) || e.message)); }
}
// 작업판 미리보기: 효과를 얹기 전 완성 영상과 멈춤 시각
export function motsView(E) {
  const rel = ['편집/AI완성.mp4', '편집/AI스타일본.mp4'].find(f => exists(E.p(f))); if (!rel) throw new StepError('스타일 입히기를 먼저 해 주세요.');
  const d = r1(+readJson(E.p('편집/AI컷.json')).duration || 0), f = motsPlain(E.p(rel));
  return { mots: MOTS.clean(E.s.mots, d), dur: d, holds: holdsFor(E), base: path.join(path.dirname(rel), path.basename(f)), at: Math.round(fs.statSync(f).mtimeMs) };
}
export function holdsFor(E) {
  if (E.s.look === 'yt-xray') return [];
  try { const a = E.p('편집/AI컷.json'), b = E.p('편집/AI스타일.json'); if (!exists(a) || !exists(b)) return [];
    const mk = E.s.moves ? JSON.stringify(E.s.moves) : '', k = `${fs.statSync(a).mtimeMs}|${fs.statSync(b).mtimeMs}|${mk}`, c = HOLD_C.get(E.p('')); if (c && c.k === k) return c.v;
    const plan = readJson(a), fx = readJson(b).fx || [], d = r1(+plan.duration || 0), v = withMoves(holdsOf(fx, d, IN_D), movesFor(E, d)).map(x => ({ t: x.t, h: x.h })); HOLD_C.set(E.p(''), { k, v }); return v; } catch { return []; }
}
// 멈춤 후 시각 → 멈춤 전 시각. 멈춘 동안(정지 화면)의 시각은 그 멈춤 시각으로 (start 는 정지 화면에 보이게 살짝 앞)
export function toPreT(t, holds, start) { let acc = 0; t = +t || 0;
  for (const x of holds || []) { const a = x.t + acc; if (t <= a) break; if (t < a + x.h) return start ? Math.max(0, x.t - 0.05) : x.t; acc += x.h; }
  return Math.max(0, t - acc); }
// 멈춤 전 시각 → 멈춤 후 시각 (자동 자막을 편집기에 띄울 때)
export function toPostT(t, holds) { let acc = 0; t = +t || 0; for (const x of holds || []) { if (x.t < t) acc += x.h; else break; } return t + acc; }
// 멈춤 넣기 (filter_complex 조각): [vi][ai] 를 멈출 시각마다 잘라 그 마지막 장면을 h초 늘려요 (소리는 그동안 조용히) → [vo][ao]
export function holdFilter(holds, d, vi, ai, vo, ao) {
  const cuts = [0, ...holds.map(x => x.t), d], n = cuts.length - 1, f = [];
  f.push(`[${vi}]split=${n}${[...Array(n)].map((_, i) => `[hv${i}]`).join('')}`, `[${ai}]asplit=${n}${[...Array(n)].map((_, i) => `[ha${i}]`).join('')}`);
  for (let i = 0; i < n; i++) { const h = holds[i] ? holds[i].h : 0;
    f.push(`[hv${i}]trim=start=${cuts[i]}:end=${cuts[i + 1]},setpts=PTS-STARTPTS${h ? `,tpad=stop_mode=clone:stop_duration=${h}` : ''}[hw${i}]`,
      `[ha${i}]atrim=start=${cuts[i]}:end=${cuts[i + 1]},asetpts=PTS-STARTPTS${h ? `,apad=pad_dur=${h}` : ''}[hb${i}]`); }
  f.push(`${[...Array(n)].map((_, i) => `[hw${i}][hb${i}]`).join('')}concat=n=${n}:v=1:a=1[${vo}][${ao}]`);
  return f.join(';');
}

// 멈춤을 두 번째 패스로: 다 그린 영상을 구간마다 하나씩 따로 그려(끝 장면 늘리기) 작은 파일로 만든 뒤 그대로 이어 붙여요(-c copy).
// 한 그래프에서 split + trim 이나 여러 입력 concat 으로 하면 기다리는 구간 프레임이 메모리에 쌓여(5GB+) 맥이 ffmpeg 를 강제로 꺼요 (오류 글 없음).
// Keep the colour of both athletes. Vision runs once per freeze on the Mac.
const PERSON_MASK = `
import Vision
import CoreImage
import Foundation
do {
  let h = VNImageRequestHandler(url:URL(fileURLWithPath:CommandLine.arguments[1]))
  let req = VNGeneratePersonSegmentationRequest()
  req.qualityLevel = .accurate
  req.outputPixelFormat = kCVPixelFormatType_OneComponent8
  try h.perform([req])
  guard let px = req.results?.first?.pixelBuffer else { exit(2) }
  CVPixelBufferLockBaseAddress(px,.readOnly)
  let w=CVPixelBufferGetWidth(px), rows=CVPixelBufferGetHeight(px), stride=CVPixelBufferGetBytesPerRow(px)
  let data=CVPixelBufferGetBaseAddress(px)!.assumingMemoryBound(to:UInt8.self)
  var count=0
  for y in 0..<rows { for x in 0..<w { if data[y*stride+x]>110 {count+=1} } }
  CVPixelBufferUnlockBaseAddress(px,.readOnly)
  guard count>w*rows/50 && count<w*rows*95/100 else { exit(3) }
  let m=CIImage(cvPixelBuffer:px)
  try CIContext(options:[.useSoftwareRenderer:true]).writePNGRepresentation(of:m,to:URL(fileURLWithPath:CommandLine.arguments[2]),format:.L8,colorSpace:CGColorSpaceCreateDeviceGray())
} catch { print(error); exit(1) }
`;
async function freezeFilter(base,dir,t,len,h,ctx,subs='') {
  const frame=path.join(dir,'frame.png'), mask=path.join(dir,'person.png');
  const swift=path.join(dir,'focus.swift');
  fs.writeFileSync(swift,PERSON_MASK);
  const cache=path.join(os.homedir(),'Library','Caches','DigitalStudio','Vision');
  fs.mkdirSync(cache,{recursive:true});
  const quiet={...ctx,liveJpg:null,onTime:null};
  const at=Math.max(0,Math.ceil(t*30-1e-5)-1)/30;
  await ff(['-ss',String(at),'-i',base,'-vf',`crop=${W}:${VH}:0:${VY}`,'-frames:v','1',frame],quiet);
  await run('/usr/bin/swift',['-module-cache-path',cache,swift,frame,mask],quiet);
  // 어두운 배경은 글자 없는 화면으로 만들고 그 위에 글자·동그라미를 다시 얹어요 (동그라미 이름표까지 어두워져 안 읽히던 것, api 167)
  const dark=path.join(dir,'dark.png');
  await ff(['-i',frame,'-vf',`hue=s=0,eq=brightness=-0.04:contrast=0.26,eq=brightness=-0.31,format=yuv444p,pad=${W}:${H}:0:${VY}:black${subs?`,settb=1/10000,setpts=${(at+.002).toFixed(4)}/TB,${subs}`:''},format=rgb24`,'-frames:v','1',dark],quiet);
  const fade=Math.min(.14,h*.28);
  // Fade the alpha only after the stop. Outside the mat the mask stays opaque.
  const graph=[
    `[0:v]tpad=stop_mode=clone:stop_duration=${h}[full]`,
    `[1:v]format=gray,scale=${W}:${VH},lut=y='min(255,val*1.4)',gblur=sigma=5,pad=${W}:${H}:0:${VY}:white,negate[bgmask]`,
    `[2:v]format=yuva420p[dark]`,
    `[dark][bgmask]alphamerge,fade=t=in:st=${len}:d=${fade}:alpha=1,fade=t=out:st=${len+h-fade}:d=${fade}:alpha=1[layer]`,
    `[full][layer]overlay=shortest=1:enable='gte(t,${len})'[focus]`
  ];
  return ['-i',mask,'-loop','1','-framerate','30','-t',String(r1(len+h+1)),'-i',dark,'-filter_complex',graph.join(';'),'-map','[focus]','-map','0:a','-af',`apad=pad_dur=${h}`];
}

// 예상 동작(moves.mjs)에 필요한 것: 바탕 컷·틀·자막 글 (작업판 미리보기도 같은 걸 써요)
export function moveEnv(E) {
  if (E.s.look === 'yt-xray') throw new StepError('X-RAY 스타일에는 예상 동작을 넣을 수 없어요.');
  if (styleOf(E).skin === 'talk') throw new StepError('수다 리액션 스타일에는 예상 동작을 넣을 수 없어요.');
  if (!exists(E.p('편집/AI스타일.json')) || !exists(E.p('편집/AI컷.json'))) throw new StepError('스타일 입히기를 먼저 해 주세요.');
  const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json')), base = E.p(markBase(E, st)), a = E.p('편집/AI완성.ass'), q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  if (!exists(base)) throw new StepError('1차 컷 영상이 없어요.');
  return { base, L: layOf(st), d: r1(+plan.duration || 0), t0: IN_D, cuts: (plan.cuts || []).map(c => c.out).filter(Array.isArray), subs: exists(a) ? `subtitles=filename='${q(a)}':fontsdir='${q(captionFontDir(E))}'` : '' };
}

export async function applyHolds(src, holds, d, out, ctx, focusBase=null, moveOpt=null) {
  holds = holds.filter(x => x.t > 0 && x.t < d);
  const cuts = [0, ...holds.map(x => x.t), d], n = cuts.length - 1, dir = out.replace(/\.mp4$/, '_멈춤조각'), parts = [];
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  try {
    for (let i = 0; i < n; i++) { let mv = holds[i]?.move && moveOpt ? holds[i].move : null, h = holds[i] ? holds[i].h : 0; const len = Math.round((cuts[i + 1] - cuts[i]) * 1000) / 1000; if (len <= 0) continue;
      const mf = path.join(dir, `m${i}.mp4`);
      if (mv) {   // 예상 동작: 이 구간은 그대로 두고, 멈춘 장면 영상을 따로 그려 바로 뒤에 붙여요
        try { ctx.log?.(`예상 동작 그리는 중 ${mv.t}초 (${mv.look === 'point' ? '선수만 컬러 · 화살표' : '빨강·파랑'})…`); await drawMove(mv, { ...moveOpt, full: src, out: mf }, ctx); h = 0; }
        catch (e) { if (e instanceof StopError) throw e; mv = null; ctx.log?.(`예상 동작을 못 그려서 ${holds[i].t}초는 그냥 멈춘 화면으로 둬요 (${e.message})`); }
      }
      const f = path.join(dir, `p${i}.mp4`);   // exact(효과 입히기): 자르는 시각이 프레임 경계라, 길이 반올림으로 한 프레임이 더 들어오지 않게 0.01초 짧게
      let filters=h ? ['-vf', `tpad=stop_mode=clone:stop_duration=${h}`, '-af', `apad=pad_dur=${h}`] : [];
      if (h && focusBase) {
        try {
          filters=await freezeFilter(focusBase,dir,cuts[i+1],len,h,ctx,moveOpt?.subs);
          ctx.log?.(`선수 컬러 · 배경 암전 ${cuts[i+1]}초`);
        } catch (e) {
          if (e instanceof StopError) throw e;
          ctx.log?.(`선수 분리 실패 · 이 장면은 기본 정지 화면으로 유지 (${e.message})`);
        }
      }
      await ff(['-ss', String(cuts[i]), '-t', String(len), '-i', src, ...filters,
        '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-t', String(Math.round((len + h - (moveOpt?.exact ? 0.01 : 0)) * 1000) / 1000), f], { ...ctx, onTime: null, liveJpg: null });
      parts.push(f); if (mv) parts.push(mf); }
    const list = path.join(dir, 'list.txt'); fs.writeFileSync(list, parts.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
    await ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out], { ...ctx, onTime: null, liveJpg: null });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// BREAKDOWN 자막: 가운데 정렬 글 뒤에 먹색 띠 + 왼쪽 빨간 막대 (yB = 글 아래 끝). 띠 크기는 글자 폭 실측값(textW)으로 어림해요
function capBand(add, a, b, t, en, yB, red, hi, cx=540) {
  const ko = /[가-힣]/.test(String(t)), fs = ko ? 66 : 54, ls = String(wrapMain(t)).split(/\\n|\n/), el = en ? wrapEn(en).split('\\N') : [];
  const w = Math.round(Math.max(...ls.map(l => textW(l.replace(/\[\[|\]\]/g, '')) * fs), ...el.map(l => textW(l) * 40), 120)), h = Math.round(ls.length * fs * 1.22 + el.length * 40 * 1.25);
  const x0 = Math.max(24, cx - w / 2 - 34), x1 = Math.min(W - 24, cx + w / 2 + 34), y0 = yB - h - 22, y1 = yB + 18;
  add(a, b, 2, 'CapBg', `{\\an7\\pos(0,0)\\1c&H0B0B0C&\\1a&H28&\\bord0\\shad0\\fad(80,0)\\p1}m ${x0} ${y0} l ${x1} ${y0} ${x1} ${y1} ${x0} ${y1}{\\p0}`);
  add(a, b, 2, 'CapBg', `{\\an7\\pos(0,0)\\1c${red}\\bord0\\shad0\\fad(80,0)\\p1}m ${x0} ${y0} l ${x0 + 12} ${y0} ${x0 + 12} ${y1} ${x0} ${y1}{\\p0}`);
  add(a, b, 3, 'CapB', `{\\an2\\pos(${cx},${yB})${ko ? '' : '\\fs54'}}${hi(wrapMain(t), '&H00FFFFFF&', red)}${en ? `\\N{\\fs40\\c&HDCDCDC&}${wrapEn(en)}` : ''}`);
}
// ---------- 💬 수다 리액션 (캠터리 흐름): 쌓이는 핵심어 자막 + 둥근 영상 카드 + 암전 펀치 + 웃음 꼬리 ----------
export const TALK_FONT = 'AppleSDGothicNeo-Heavy';   // (\fn 에는 PostScript 이름이어야 Heavy 로 그려져요)
const TALK_MINT = '45E6E0', TALK_GREEN = '3DFF4F';   // 레퍼런스 색: 민트 자막 줄, 제목 둘째 줄
export const DARK_SEC = 2.5;   // 마지막 암전 펀치(검은 배경)가 적어도 이만큼은 보여요 (12/30 Daniel: 너무 짧다). 말이 먼저 끝나면 검은 화면을 소리 없이 더 이어요. 작업판에서 바꿔요 (E.s.darkSec, api 186)
export const TALK_TAIL = 1.6;   // 끝에 붙는 ㅋㅋㅋ 웃음 꼬리(초). plan.duration 은 본편 길이 그대로, render 가 뒤에 더해요
// [[노랑]] [[!빨강]] [[~민트]] → ASS 색 (base = 나머지 글자 색)
export const talkHi = (q, base, Y, R) => esc(q).replace(/\[\[!(.+?)\]\]/g, `{\\c${R}}$1{\\c${base}}`).replace(/\[\[~(.+?)\]\]/g, `{\\c${bgr(TALK_MINT)}}$1{\\c${base}}`).replace(/\[\[(.+?)\]\]/g, `{\\c${Y}}$1{\\c${base}}`);
const talkPlain = t => String(t).replace(/\[\[[!~]?|\]\]/g, '');
// "■ [L] (괄호) 줄1\n줄2" → { dark, side, aside, lines }  (■·태그·괄호는 모두 없어도 돼요)
export function talkParse(t) {
  let s = String(t || '').replace(/\\n/g, '\n').trim(), side = '', top = false, aside = '', dark = false;
  for (let again = true; again;) {
    again = false; let m;
    if (/^■/.test(s)) { dark = again = true; s = s.slice(1).trim(); }
    else if ((m = /^\[([LRC])([TB])?\]/.exec(s))) { side = m[1]; top = m[2] === 'T'; s = s.slice(m[0].length).trim(); again = true; }
    else if (!aside && (m = /^\(([^()]{1,30})\)/.exec(s))) { aside = m[1]; s = s.slice(m[0].length).trim(); again = true; }
  }
  return { dark, side, top, aside, lines: s.split('\n').map(x => x.trim()).filter(Boolean) };
}
// 자막들 → 박자 자리: 이어지는 같은 괄호 = 한 박자 (자리 고정), 앞 자막에 이미 있던 줄은 가만히·새 줄만 톡. 태그가 없으면 한 사람 = 가운데, 여럿 = 박자마다 왼쪽/오른쪽
export function talkBeats(captions, end, speakers = 0) {
  const rows = (captions || []).map(([a, b, t]) => ({ a: +a, b: Math.min(+b, end), ...talkParse(t) })).filter(r => r.a < end && r.b > r.a && (r.lines.length || r.aside)).sort((x, y) => x.a - y.a);
  const beats = [];
  rows.forEach((r, i) => {
    const next = rows[i + 1], p = rows[i - 1];
    if (next && (next.a < r.b || next.a - r.b < 0.6)) r.b = next.a;   // 겹침 없애고, 짧은 틈은 이어서 (깜빡임 방지)
    const stacked = p && p.lines.length && p.lines.every((l, k) => talkPlain(l) === talkPlain(r.lines[k] || ''));
    const same = p && p.dark === r.dark && (r.aside ? r.aside === p.aside : stacked);
    if (same) { r.keep = 0; while (r.keep < p.lines.length && talkPlain(p.lines[r.keep]) === talkPlain(r.lines[r.keep] || '')) r.keep++; if (!r.aside) r.aside = p.aside; beats[beats.length - 1].push(r); }
    else { r.keep = 0; beats.push([r]); }
  });
  let last = 'R';
  return beats.flatMap(beat => {
    const side = beat.find(r => r.side)?.side || (+speakers === 1 ? 'C' : last === 'L' ? 'R' : 'L');
    if (side !== 'C') last = side;
    const top = !!beat[0].top;   // 한 박자 동안은 자리를 안 옮겨요
    return beat.map((r, k) => ({ ...r, side, top, first: !k }));
  }).filter(r => r.b > r.a);
}
// 마지막 암전을 want 초까지: { rows, hold } (hold = 본편 뒤에 더 붙는 검은 화면 초). 마지막 자막이 암전이 아니면 그대로
export function talkDark(fin, plan) {
  const end = plan.duration, rows = talkBeats(fin.captions, end, plan.speakers), z = rows.at(-1); if (!z || !z.dark) return { rows, hold: 0 };
  let k = rows.length - 1; while (k > 0 && rows[k - 1].dark && rows[k].a - rows[k - 1].b < 0.05) k--;
  z.b = Math.max(z.b, Math.round((rows[k].a + (+fin.darkSec || DARK_SEC)) * 100) / 100); if (z.b < end && end - z.b < 0.3) z.b = end;
  return { rows, hold: Math.max(0, Math.round((z.b - end) * 100) / 100) };
}
// 작업판에서 고친 대사 넣기: 자리([CT])·암전(■)·줄 색은 그대로 두고 글만. 뒤 자막이 같은 줄을 이어서 쌓고 있으면 그 줄도 같이. 다 비우면 그 자막을 빼요
export function applyCaps(caps, edits) {
  const src = (caps || []).map(c => [...c]), P = src.map(c => talkParse(c[2])), head = src.map(c => (/^(?:\s*(?:■|\[[LRC][TB]?\]))*/.exec(String(c[2])) || [''])[0].trim()), done = new Map();
  const clean = (t, n) => String(t || '').replace(/[{}\\]|\[\[|\]\]/g, '').replace(/^\s*■/, '').trim().slice(0, n);
  const paint = (was, now) => { if (!was || talkPlain(was) === now) return was || now; const m = /^\[\[([!~]?)(.+?)\]\]$/.exec(was.trim()); if (m) return `[[${m[1]}${now}]]`; const w = /\[\[([!~]?)(.+?)\]\]/.exec(was); return w && now.includes(w[2]) ? now.replace(w[2], () => w[0]) : now; };
  for (const e of edits || []) { const p = P[e.i]; if (!p || String(src[e.i][2]) !== e.was) continue;
    done.set(e.i, { aside: clean(e.aside, 24).replace(/[()]/g, ''), lines: String(e.text || '').split('\n').map(x => clean(x, 40)).filter(Boolean).slice(0, 3).map((x, k) => paint(p.lines[k], x)) }); }
  for (const [i, q] of [...done]) for (let j = i + 1; j < P.length && !done.has(j) && P[j].dark === P[i].dark && P[j].aside === P[i].aside && P[i].lines.length && P[i].lines.every((l, k) => talkPlain(l) === talkPlain(P[j].lines[k] || '')); j++)
    if (P[i].aside || P[j].lines.length > P[i].lines.length) done.set(j, { aside: q.aside, lines: [...q.lines, ...P[j].lines.slice(P[i].lines.length)] }); else break;
  const map = new Map(); let n = 0;
  const out = src.filter((c, i) => { const q = done.get(i); if (!q) return true; const old = String(c[2]); n++; if (!q.aside && !q.lines.length) { map.set(old + '@' + c[0], null); return false; }
    c[2] = [head[i], q.aside && `(${q.aside})`, q.lines.join('\n')].filter(Boolean).join(' '); map.set(old + '@' + c[0], c[2]); return true; });
  return { caps: out, n, map };
}
// 자막 한 상태 그리기 (레퍼런스 실측). 위 자리 = 괄호 382 · 첫 줄 488 / 아래 자리 = 괄호 1134 · 첫 줄 1238, 줄 간격 128 / 암전 = 640 · 694 부터 68 간격
// 색 줄은 같은 색으로 번지는 테두리(글로우), 노랑·빨강 줄은 같은 색 밑줄 (민트는 셋째 줄에 올 때만)
function talkCap(add, r, Y, R) {
  const Wh = '&H00FFFFFF&', d = r.dark, side = d ? 'C' : r.side, an = { L: 4, C: 5, R: 6 }[side], x = { L: 92, C: 540, R: 988 }[side];
  const size = d ? 60 : 124, fit = d ? 1000 : 880, y0 = d ? 694 : r.top ? 488 : 1238, gap = d ? 68 : 128;
  const widest = Math.max(1, ...r.lines.map(l => textW(talkPlain(l)) * size * 0.86)), fs = Math.round(size * Math.min(1, fit / widest));
  const pop = '\\fscx80\\fscy80\\t(0,100,\\fscx100\\fscy100)';
  if (r.aside) add(r.a, r.b, 5, 'CapA', `{\\an${an}\\pos(${x + (side === 'L' ? 8 : side === 'R' ? -8 : 0)},${d ? 640 : y0 - 104})\\fn${TALK_FONT}\\fs${d ? 34 : 50}\\bord${d ? 3 : 6}\\fsp-0.5}(${esc(r.aside)})`);
  r.lines.slice(0, 3).forEach((l, i) => {
    const mark = /\[\[([!~]?)/.exec(l)?.[1], col = mark === undefined ? '' : mark === '!' ? R : mark === '~' ? bgr(TALK_MINT) : Y;
    const pos = `\\an${an}\\pos(${x},${y0 + i * gap})\\fn${TALK_FONT}\\fs${fs}\\fsp${d ? -1 : -3}`, an2 = r.first || i >= r.keep ? pop : '';
    if (col && !d) add(r.a, r.b, 3, 'CapT', `{${pos}\\bord19\\blur7\\3c${col}\\c${col}${an2}}${esc(talkPlain(l))}`);
    add(r.a, r.b, 4, 'CapT', `{${pos}\\bord${d ? 4 : 12}${an2}}${talkHi(l, Wh, Y, R)}`);
    if (col && !r.plain && (mark !== '~' || i === 2)) {   // 밑줄은 글자 바로 아래에 따로 그려요 (글꼴 밑줄은 받침을 파고들어서)
      const w = Math.round(textW(talkPlain(l)) * fs * 0.95 - talkPlain(l).length * (d ? 1 : 3)), h = d ? 4 : 8, ux = side === 'L' ? x : side === 'R' ? x - w : Math.round(x - w / 2), uy = Math.round(y0 + i * gap + fs * 0.47);
      add(r.a, r.b, 4, 'Draw', `{\\an7\\pos(${ux},${uy})\\bord${d ? 2 : 5}\\shad0\\3c&H000000&\\1c${col}\\p1}m 0 0 l ${w} 0 ${w} ${h} 0 ${h}`);
    }
  });
}
// 작업판 실시간 미리보기 (api 187): talkCap 과 같은 치수를 화면용 숫자로. 치수를 바꾸면 둘 다 (scripts/test-talk-card.mjs 가 맞는지 봐요)
const cssCol = c => { const m = /&H(?:[0-9A-F]{2})?([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})&?/i.exec(c); return m ? '#' + m[3] + m[2] + m[1] : '#FFFFFF'; };
export function talkGeo(r, Y, R) {
  const d = r.dark, side = d ? 'C' : r.side, x = { L: 92, C: 540, R: 988 }[side], size = d ? 60 : 124, y0 = d ? 694 : r.top ? 488 : 1238, gap = d ? 68 : 128;
  const widest = Math.max(1, ...r.lines.map(l => textW(talkPlain(l)) * size * 0.86)), fs = Math.round(size * Math.min(1, (d ? 1000 : 880) / widest)), T = [], B = [];
  if (r.aside) T.push({ side, x: x + (side === 'L' ? 8 : side === 'R' ? -8 : 0), y: d ? 640 : y0 - 104, fs: d ? 34 : 50, sp: -0.5, bord: d ? 3 : 6, parts: [[`(${r.aside})`, '#FFFFFF']] });
  r.lines.slice(0, 3).forEach((l, i) => {
    const mark = /\[\[([!~]?)/.exec(l)?.[1], c = k => k === '!' ? cssCol(R) : k === '~' ? '#' + TALK_MINT : cssCol(Y), parts = []; let at = 0;
    for (const m of l.matchAll(/\[\[([!~]?)(.+?)\]\]/g)) { if (m.index > at) parts.push([l.slice(at, m.index), '#FFFFFF']); parts.push([m[2], c(m[1])]); at = m.index + m[0].length; }
    if (at < l.length) parts.push([l.slice(at), '#FFFFFF']);
    T.push({ side, x, y: y0 + i * gap, fs, sp: d ? -1 : -3, bord: d ? 4 : 12, parts, glow: mark !== undefined && !d ? c(mark) : '' });
    if (mark !== undefined && !r.plain && (mark !== '~' || i === 2)) { const w = Math.round(textW(talkPlain(l)) * fs * 0.95 - talkPlain(l).length * (d ? 1 : 3)); B.push({ x: side === 'L' ? x : side === 'R' ? x - w : Math.round(x - w / 2), y: Math.round(y0 + i * gap + fs * 0.47), w, h: d ? 4 : 8, bord: d ? 2 : 5, c: c(mark) }); }
  });
  return { a: r.a, b: r.b, dark: d, T, B };
}
// 💬 토크 티키타카 자막 한 상태의 자리·크기·색 (레퍼런스 실측). 완성본(tikiCap)과 작업판 미리보기(talkView)가 같은 숫자를 써요
const TIKI_GLOW = { '': 'FFE600', '!': 'FF2D6B', '~': '1FE05A' };
const TIKI_AT = { X: [[540], [440, 640], [400, 540, 680]], B: [[1260], [1170, 1330], [1060, 1200, 1340]], T: [[500], [490, 660], [490, 650, 810]], D: [[960], [810, 1130], [720, 960, 1200]] };
// 한 묶음이 끝까지 몇 줄이 되는지: 둘째 줄이 쌓여도 첫 줄이 안 움직이게
export function tikiRows(rows) { let k = -1; const g = rows.map((r, i) => (r.first || !i ? ++k : k)), n = []; rows.forEach((r, i) => { n[g[i]] = Math.max(n[g[i]] || 1, Math.min(3, r.lines.length)); }); return rows.map((r, i) => ({ ...r, n: n[g[i]] })); }
export function tikiGeo(r) {
  const T = [], B = [], n = Math.max(r.n || 1, Math.min(3, r.lines.length) || 1), Y = TIKI_AT[r.dark ? 'D' : r.top ? 'T' : 'B'][n - 1], X = TIKI_AT.X[n - 1], shift = r.side === 'L' ? -60 : r.side === 'R' ? 60 : 0;
  r.lines.slice(0, 3).forEach((l, i) => {
    const t = talkPlain(l), mark = /\[\[([!~]?)/.exec(l)?.[1], hot = mark !== undefined, w1 = textW(t) * 0.98, fs = Math.round(Math.min(hot ? 118 : 112, 840 / Math.max(0.1, w1))), w = Math.round(w1 * fs), half = w / 2 + 16, x = Math.round(Math.min(1000 - half, Math.max(80 + half, X[i] + shift)));
    T.push({ side: 'C', x, y: Y[i], fs, sp: -3, bord: 11, parts: [[t, '#FFFFFF']], glow: hot ? '#' + TIKI_GLOW[mark] : '', it: hot, i });
    if (hot) B.push({ x: Math.round(x - w / 2), y: Math.round(Y[i] + fs * 0.47), w, h: 6, bord: 4, c: '#FFFFFF' });
  });
  if (r.aside && T.length) T.push({ side: 'C', x: T[0].x, y: Y[0] - 104, fs: 50, sp: -0.5, bord: 6, parts: [[`(${r.aside})`, '#FFFFFF']], glow: '', i: -1 });
  return { a: r.a, b: r.b, dark: r.dark, T, B };
}
function tikiCap(add, r) {
  const g = tikiGeo(r), pop = '\\fscx80\\fscy80\\t(0,100,\\fscx100\\fscy100)';
  for (const o of g.T) { const pos = `\\an5\\pos(${o.x},${o.y})\\fn${TALK_FONT}\\fs${o.fs}\\fsp${o.sp}${o.it ? '\\i1' : ''}`, an = r.first || o.i >= r.keep ? pop : '', t = esc(o.parts[0][0]), c = o.glow && bgr(o.glow.slice(1));
    if (c) add(r.a, r.b, 3, 'CapT', `{${pos}\\bord22\\blur9\\3c${c}\\c${c}${an}}${t}`);
    add(r.a, r.b, 4, 'CapT', `{${pos}\\bord${o.bord}\\c&H00FFFFFF&${an}}${t}`); }
  for (const o of g.B) add(r.a, r.b, 4, 'Draw', `{\\an7\\pos(${o.x},${o.y})\\bord${o.bord}\\shad0\\3c&H000000&\\1c&HFFFFFF&\\p1}m 0 0 l ${o.w} 0 ${o.w} ${o.h} 0 ${o.h}`);
}
export function talkView(E, edits, darkSec) {
  const st = styleOf(E); if (st.skin !== 'talk') throw new StepError('수다 리액션 영상에서만 볼 수 있어요.');
  const plan = readJson(E.p('편집/AI컷.json')), f = readJson(E.p('편집/AI완성.json')), D = talkDark({ captions: applyCaps(f.captions, edits).caps, darkSec: +darkSec || E.s.darkSec }, plan), Y = bgr(st.yellow), R = bgr(st.red);
  return { rows: st.tiki ? tikiRows(D.rows).map(tikiGeo) : D.rows.map(r => talkGeo(r, Y, R)), hold: D.hold };
}
// 카드 틀 전체: 둥근 모서리 + 제목 2줄 + 브랜드 줄 + 자막 + 암전 + 웃음 꼬리 자막. end = 본편 길이 + 더 이어 준 검은 화면
function talkCard(add, fin, plan, st, L, Y, R) {
  const { rows, hold } = talkDark(fin, plan), end = plan.duration + hold, all = end + TALK_TAIL, Wh = '&H00FFFFFF&';
  const x0 = L.vx + L.edge, y0 = L.vy, x1 = L.vx + L.vw - L.edge, y1 = L.vy + L.vh, r = L.r, k = Math.round(r * 0.45);
  add(0, all, 1, 'Draw', `{\\an7\\pos(0,0)\\1c&H000000&\\bord0\\shad0\\p1}m ${x0 - 4} ${y0} l ${x0} ${y0} ${x0} ${y1} ${x0 - 4} ${y1} m ${x1} ${y0} l ${x1 + 4} ${y0} ${x1 + 4} ${y1} ${x1} ${y1}`);
  add(0, all, 1, 'Draw', `{\\an7\\pos(0,0)\\1c&H000000&\\bord0\\shad0\\p1}`
    + `m ${x0} ${y0} l ${x0 + r} ${y0} b ${x0 + k} ${y0} ${x0} ${y0 + k} ${x0} ${y0 + r} `
    + `m ${x1} ${y0} l ${x1} ${y0 + r} b ${x1} ${y0 + k} ${x1 - k} ${y0} ${x1 - r} ${y0} `
    + `m ${x1} ${y1} l ${x1 - r} ${y1} b ${x1 - k} ${y1} ${x1} ${y1 - k} ${x1} ${y1 - r} `
    + `m ${x0} ${y1} l ${x0} ${y1 - r} b ${x0} ${y1 - k} ${x0 + k} ${y1} ${x0 + r} ${y1}`);
  const title = (t, y, col) => { if (!t) return; const plain = talkPlain(t), fs = Math.round(80 * Math.min(1, 1020 / Math.max(1, textW(plain) * 80 * 0.86)));
    add(0, all, 5, 'CapT', `{\\an5\\pos(540,${y})\\fn${TALK_FONT}\\fs${fs}\\bord2\\fsp-2${st.tiki ? '\\i1' : ''}\\c${col}}${talkHi(t, col, Y, R)}`); };
  title(fin.frame?.l1, 180, Wh); title(fin.frame?.l2, 268, st.tiki ? Y : bgr(TALK_GREEN));
  add(0, all, 5, 'CapA', `{\\an5\\pos(540,1657)\\fn${TALK_FONT}\\fs35\\bord0\\fsp2\\c${bgr('8A8478')}}{\\c${bgr('F1EBDD')}}MAT STORY{\\c${bgr('8A8478')}} · 퇴근 후 수다`);
  for (const q of st.tiki ? tikiRows(rows) : rows) {
    if (q.dark) add(q.a, q.b, 2, 'Draw', `{\\an7\\pos(0,0)\\1c&H000000&\\bord0\\shad0\\p1}m ${x0} ${y0} l ${x1} ${y0} ${x1} ${y1} ${x0} ${y1}`);
    if (st.tiki) tikiCap(add, q); else talkCap(add, q, Y, R);
  }
  // 웃음 꼬리: 얼굴 아래에 괄호 한마디 + 노란 ㅋ 가 하나씩 셋 (레퍼런스 끝 장면 그대로) · 2026-12-24 Daniel 확정, 바꾸지 말 것 (scripts/test-talk-card.mjs 잠금 검사)
  const laugh = String(fin.laugh || '').replace(/[(){}\\]/g, '').trim().slice(0, 16) || '여기서 다 터짐ㅋ';
  for (let i = 0; i < 3; i++) talkCap(add, { a: end + i * 0.18, b: i < 2 ? end + (i + 1) * 0.18 : all, dark: false, side: 'C', top: false, aside: laugh, lines: ['[[' + 'ㅋ'.repeat(i + 1) + ']]'], first: true, keep: 0, plain: true }, Y, R);
}
// 예전 실행기가 그린 1차 컷은 컷마다 0.05~0.1초씩 길어서 뒤로 갈수록 말이 늦어요 → 자막을 새로 쓸 때 계획대로 다시 그려요
async function fixDrift(E, ctx, info, st, plan) {
  const rel = layBase(st), d = exists(E.p(rel)) ? (await probe(E.p(rel), ctx)).duration || 0 : 0;
  if (d && Math.abs(d - plan.duration) < 0.12) return;
  if (d) ctx.log(`  1차 컷이 계획보다 ${(d - plan.duration).toFixed(1)}초 어긋나 있어서 말과 맞게 다시 그려요…`);
  await renderCut(E, ctx, info, layOf(st), rel);
}
// 컷마다 카드에 실제로 보이는 장면 한 칸씩 → Claude 가 얼굴을 피해 자막 자리를 고르게
async function talkSeat(E, ctx, st, plan) {
  const v = E.p(layBase(st)); if (!exists(v)) return null;
  const times = plan.cuts.map(c => r1((c.out[0] + c.out[1]) / 2)).slice(0, 30), f = E.p('frames/자막자리.jpg');
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const L = layOf(st), n = times.length;
    await ff([...times.flatMap(t => ['-ss', String(t), '-i', v]), '-filter_complex', times.map((_, i) => `[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS,crop=${L.vw}:${L.vh}:${L.vx}:${L.vy},scale=240:-2,setsar=1[s${i}]`).join(';') + ';' + times.map((_, i) => `[s${i}]`).join('') + `concat=n=${n}:v=1:a=0,tile=5x${Math.ceil(n / 5)}[o]`, '-map', '[o]', '-frames:v', '1', '-q:v', '4', f], ctx);
    return { f, times };
  } catch (e) { if (e instanceof StopError) throw e; ctx.log('  자막 자리 시트를 못 만들었어요: ' + e.message); return null; }
}
// 자막 검사 (수다 리액션): 쌓는 줄·태그·괄호를 떼고 줄 길이를 봐요
// 위(T) 자리에 3줄이 쌓이는 박자는 박자 전체를 아래(B)로 내려요 (마지막 답에서만)
export function talkLow(caps) {
  const key = t => { const p = talkParse(t); return p.dark ? '' : p.side + '|' + p.aside; }, tall = new Set(caps.filter(q => { const p = talkParse(q[2]); return !p.dark && p.top && p.lines.length > 2; }).map(q => key(q[2])));
  return caps.map(q => tall.has(key(q[2])) ? [q[0], q[1], String(q[2]).replace(/^\s*\[([LRC])T\]/, '[$1B]')] : q);
}
// 자리 태그를 덜 적었거나([B]·[L]) 뒤집어 적었거나([BL]) 빠뜨리면 되묻지 않고(몇 분 걸려요) 채워요: 좌우가 없으면 가운데, 위아래가 없으면 아래, 통째로 없으면 앞 자막 자리
export function talkTag(caps) {
  let was = 'CB';
  return caps.map(q => { const m0 = q.length > 2 ? 2 : 1, t = String(q[m0] ?? '').trim();
    if (/^■/.test(t) || talkParse(t).dark) return q;
    const m = /^\[([LRCTB]{1,2})\]\s*/.exec(t), s = m ? m[1] : '';
    const tag = s ? (/[LRC]/.exec(s)?.[0] || 'C') + (/[TB]/.exec(s)?.[0] || 'B') : was; was = tag;
    const o = [...q]; o[m0] = `[${tag}] ` + t.slice(m ? m[0].length : 0); return o; });
}
// 글자 수는 자막 언어마다 달라요 (전에는 영어도 한글 12자로 봐서 자막이 통째로 안 나왔어요). 긴 줄은 한꺼번에 알려 주고,
// 마지막 답(last)에서는 모양 규칙(길이·느낌표·같은 자리)만 어긴 자막은 받아요: 그릴 때 폭에 맞춰 줄어들고, 자막이 아예 없는 것보다 나아요
export const TALK_LIM = { ko: { line: 12, dark: 18, aside: 16 }, en: { line: 18, dark: 30, aside: 26 } };
// 고른 스타일 모양이 났는지 (api 192): 쌓기·괄호·자리·색. 박자 5개부터 봐요. '' = 괜찮음
export function talkShape(caps, d, tiki = false) {
  const beats = []; for (const r of talkBeats(caps, d)) { if (r.dark) continue; if (r.first) beats.push([]); beats.at(-1)?.push(r); }
  const n = beats.length, k = f => beats.filter(f).length, out = []; if (n < 5) return '';
  const stack = k(b => b.some(r => r.lines.length > 1)), need = Math.ceil(n * (tiki ? 0.3 : 0.5));
  if (stack < need) out.push(`한 줄씩 갈아 끼우지 말고 같은 박자 안에서 앞 줄을 남긴 채 다음 줄을 쌓아 주세요 (2~3줄로 쌓인 박자 ${stack}/${n}, ${need}개 이상)`);
  if (tiki) return out.join(' / ');
  const aside = k(b => b.some(r => r.aside)), side = k(b => b[0].side !== 'C'), col = k(b => b.some(r => r.lines.some(l => /\[\[/.test(l))));
  if (aside < Math.ceil(n * 0.8)) out.push(`박자마다 괄호 한마디 "(…)" 를 붙여 주세요 (지금 ${aside}/${n})`);
  if (side < Math.ceil(n * 0.4)) out.push(`자막이 가운데에 몰렸어요. 얼굴을 피해 왼쪽·오른쪽([LT]·[LB]·[RT]·[RB])으로 옮겨 주세요 (지금 ${side}/${n}, ${Math.ceil(n * 0.4)}개 이상)`);
  if (col < Math.ceil(n * 0.5)) out.push(`흰 줄과 색 줄([[노랑]]·[[~민트]]·[[!빨강]])을 섞어 주세요 (색 있는 박자 ${col}/${n})`);
  return out.join(' / ');
}
export function talkCheck(caps, d, synced = false, lang = 'ko', last = false, tiki = false) {
  const L0 = TALK_LIM[lang] || TALK_LIM.ko, LIM = tiki ? { ...L0, line: L0.line + 2, dark: L0.line + 2 } : L0, long = [];
  if (!Array.isArray(caps) || caps.length < 4) return '자막이 너무 적어요.';
  for (const [i, q] of caps.entries()) {
    if (!(+q[0] >= 0 && +q[1] > +q[0] && +q[1] <= d + 0.6)) return `자막 ${i + 1}번 시각이 0~${d}초 밖이에요.`;
    const p = talkParse(q[2]), lim = p.dark ? LIM.dark : LIM.line;
    if (!p.lines.length || p.lines.length > 3) return `자막 ${i + 1}번은 1~3줄이어야 해요.`;
    for (const l of p.lines) if (talkPlain(l).length > (last ? lim * 2 : lim)) long.push(`${i + 1}번 줄 "${talkPlain(l)}" (${lim}자 이내)`);
    if (!p.dark && !/^\s*\[[LRC][TB]\]/.test(String(q[2]))) return `자막 ${i + 1}번 맨 앞에 자리 태그([LT]·[RB] 처럼 두 글자)가 없어요.`;
    if (!last && p.aside.length > LIM.aside) long.push(`${i + 1}번 괄호 "${p.aside}" (${LIM.aside}자 이내)`);
  }
  if (long.length) return `긴 자막이 있어요. 모두 핵심어로 줄여 주세요: ${[...new Set(long)].join(', ')}`;
  { const k = caps.findIndex(q => { const p = talkParse(q[2]); return !p.dark && p.top && p.lines.length > 2; }); if (k >= 0) return `자막 ${k + 1}번: 위(T) 자리는 2줄까지만이에요 (3줄은 얼굴을 덮어요). 그 박자는 아래(B)로 옮기거나 2줄로 줄여 주세요.`; }
  { const n = caps.filter((q, i) => { const l = talkParse(q[2]).lines, was = i ? talkParse(caps[i - 1][2]).lines : []; return /[!?！？]/.test(talkPlain(l.at(-1)).slice(-1)) && talkPlain(l.at(-1)) !== talkPlain(was.at(-1) || ''); }).length;
    if (!last && n > Math.max(4, caps.length * (tiki ? 0.6 : 0.3))) return `느낌표·물음표로 끝나는 줄이 ${n}개로 너무 많아요. 정말 외치는 3~4줄만 남겨 주세요.`;
    const beats = talkBeats(caps, d).filter(r => r.first && !r.dark), at = r => r.side + r.top;
    if (!last && !tiki && beats.some((r, i) => i > 1 && at(r) === at(beats[i - 1]) && at(r) === at(beats[i - 2]))) return '자막이 같은 자리에 3박자 연속이에요. 얼굴을 피해 위·아래·좌우로 옮겨 주세요.'; }
  if (!last) { const w = talkShape(caps, d, tiki); if (w) return '고른 스타일 모양이 아니에요. ' + w; }
  if (!caps.some(q => talkParse(q[2]).dark)) return tiki ? '암전 자막(맨 앞 ■)이 없어요. 되묻는 말이나 핵심 한마디 하나를 암전으로 해 주세요.' : '끝의 암전 펀치 자막(맨 앞 ■)이 없어요.';
  if (+caps[0][0] > (synced ? 1.2 : 0.3)) return synced ? '첫 자막은 처음 1초 안에 나오는 단어에서 시작해야 해요.' : '첫 자막이 0초에 시작해야 해요.';
  if (+caps[caps.length - 1][1] < d - 1.5) return `마지막 자막${tiki ? '' : '(■ 펀치)'}이 영상 끝까지 가야 해요.`;
  return '';
}
// 웃음 꼬리 바탕 (ㅋ 글자는 talkCard 의 ASS). tail {a,b} = 원본에서 누가 웃는 순간 → 그 영상·소리를 다른 컷처럼 카드에.
// 없으면 마지막 장면 얼굴을 그대로 멈춰 두고(암전이 걷히면서 얼굴이 다시 보여요) 소리는 무음
function talkTail({ plan, pr, file, base, tail, grade, n, lay, dark = 0 }) {
  const T = TALK_TAIL, a = +tail?.a, len = Math.min(T, +tail?.b - a), live = a >= 0 && len > 0.1 && (!pr.duration || a < pr.duration - 0.1);
  const wait = dark ? `,adelay=${Math.round(dark * 1000)}:all=1` : '';   // 검은 화면을 더 보여 준 다음에 웃음 꼬리
  const end = `setsar=1,format=yuv420p${dark ? `,tpad=start_duration=${dark}:color=black` : ''}[tv]`, hold = `tpad=stop_mode=clone:stop_duration=${T},trim=0:${T},setpts=PTS-STARTPTS`;
  const silent = `anullsrc=r=48000:cl=stereo,atrim=0:${T}${wait}[ta]`;
  if (live) {
    // 화면 잡기·위아래 자르기는 renderCut 과 같게: 그 시각이 든 컷(없으면 마지막 컷)의 확대·위치
    const c = (plan.cuts || []).find(c => a >= +c.a && a < +c.b) || (plan.cuts || []).at(-1), fr = cutFrameOf(c), VW = lay.vw, VH = lay.vh;
    const cb = srcArea(plan) ? 0 : Math.min(0.25, Math.max(0, +plan.crop_bottom || 0)), crop = cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : '';
    const zw = 2 * Math.round(VW * fr.zoom / 2), zh = 2 * Math.round(VH * fr.zoom / 2);
    return { inputs: ['-ss', String(a), '-t', len.toFixed(2), '-i', file],
      chains: [`${srcPre(burnAt(plan, a, a + len), pr, `[${n}:v]`, 'tl', true)}${crop}setpts=PTS-STARTPTS,scale=${zw}:${zh}:force_original_aspect_ratio=increase,crop=${VW}:${VH}:(iw-ow)*${fr.panX.toFixed(4)}:(ih-oh)*${fr.panY.toFixed(4)},fps=30,${hold},${grade}pad=${W}:${H}:${lay.vx}:${lay.vy}:black,${end}`],
      audio: pr.hasAudio ? `[${n}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${T},asetpts=PTS-STARTPTS${wait}[ta]` : silent };
  }
  return { inputs: ['-ss', Math.max(0, plan.duration - 0.1).toFixed(2), '-i', base],
    chains: [`[${n}:v]trim=end_frame=1,fps=30,${hold},${grade}${end}`], audio: silent };
}
function buildAssCore(fin, plan, st, src) {
  if (st.lay && st.lay !== 'mat') {   // 다른 틀: 아래 자막 색·박스·따옴표만 고른 모양으로
    const c2 = st.skin !== 'talk' && CAP_STYLES[fin.capStyle] && fin.capStyle !== 'mat' ? CAP_STYLES[fin.capStyle] : null;
    const ass = buildAssLay(c2 ? { ...fin, capOver: c2, captions: (fin.captions || []).map(q => [q[0], q[1], capQ(c2, q[2]), q[3]]) } : fin, plan, st, src || { w: 1920, h: 1080, cb: 0 });
    if (!c2) return ass;
    const S = (n, size, col, outline, border = 1, back = '&H00000000&') => `Style: ${n},${FONT},${size},${col},&H000000FF&,${border === 3 ? back : '&H00000000&'},${back},-1,0,0,0,100,100,0,0,${border},${outline},0,5,0,0,0,1`;
    return ass.replace(/^Style: Cap,.*$/m, capSty(S, c2)[4]);
  }
  const cs = CAP_STYLES[fin.capStyle] && fin.capStyle !== 'mat' ? CAP_STYLES[fin.capStyle] : null;
  const Y = bgr(st.yellow), R = bgr(st.red), capC = cs ? bgr(cs.cap.c) : '&H00FFFFFF&', capA = cs && cs.cap.acc ? bgr(cs.cap.acc) : Y, hi = (s, base = capC, acc = capA) => esc(s).replace(/\[\[(.+?)\]\]/g, `{\\c${acc}}$1{\\c${base}}`);
  const LM = st.band ? LAY.band : LAY.mat, TY = st.band ? BAND_TY : [262, 354];   // 띠 틀: 제목은 띠 안, 나머지는 영상 칸 기준
  const end = plan.duration, ev = [], mxy = vxy(src || { w: 1920, h: 1080, cb: 0 }, LM, plan);
  const add = (a, b, layer, style, text) => ev.push(`Dialogue: ${layer},${ts(a)},${ts(b)},${style},,0,0,0,,${text}`);
  // BREAKDOWN 필름룸 (yt-mat 기본): 빨간 꼬리표 + 왼쪽 정렬 굵은 제목(강조어 빨강) + 작은 회색 둘째 줄 + 슬로우 단계 번호 + 검은 띠 자막(빨간 막대)
  const bd = st.skin === 'breakdown', RD = bgr(BRAND_C.breakdown), Wh = '&H00FFFFFF&';
  if (bd) {
    add(0, end, 6, 'Tag', `{\\an7\\pos(60,${st.band ? LM.vy + 24 : 92})\\fnImpact}BREAKDOWN${st.serNo ? ' #' + st.serNo : ''}`);
    let k = 0; for (const c of plan.cuts) if ((+c.speed || 1) < 1 && c.out) add(c.out[0], c.out[1], 6, 'Step', `{\\an7\\pos(0,${LM.vy + (st.band ? 90 : 0)})\\fnImpact\\fad(120,0)}${String(++k).padStart(2, '0')}`);
  }
  if (!cs && bd) {
    add(0, end, 5, 'Title', `{\\an4\\pos(60,${st.band ? TY[0] - 6 : 262})\\fnImpact\\fs${st.band ? 84 : 92}\\c${Wh}}${hi(fin.frame?.l1, Wh, RD)}`);
    add(0, end, 5, 'Title', `{\\an4\\pos(62,${st.band ? TY[1] + 4 : 372})\\fs50\\c&H00C4C4C4&}${hi(fin.frame?.l2, '&H00C4C4C4&', RD)}`);
  } else if (!cs) {
    // 띠 틀: 레퍼런스처럼 첫 줄 흰색 + 둘째 줄 노랑 (강조어는 서로 반대 색)
    const [c1, c2, a1, a2] = st.band ? ['&H00FFFFFF&', '&H0000E6FF&', '&H0000E6FF&', '&H00FFFFFF&'] : [Y, R, '&H00FFFFFF&', Y];
    add(0, end, 5, 'Title', `{\\an5\\pos(540,${TY[0]})\\c${c1}${st.band ? '\\fs88' : ''}}${hi(fin.frame?.l1, c1, a1)}`);
    add(0, end, 5, 'Title', `{\\an5\\pos(540,${TY[1]})\\c${c2}${st.band ? '\\fs88' : ''}}${hi(fin.frame?.l2, c2, a2)}`);
  } else if (!cs.noTitle) {
    if (fin.frame?.l1) add(0, end, 5, cs.l1.box ? 'T1' : 'Title', `{\\an5\\pos(540,${TY[0]})}${hi(fin.frame.l1, bgr(cs.l1.c), bgr(cs.l1.acc || 'FFD400'))}`);
    if (fin.frame?.l2) add(0, end, 5, cs.l2.box ? 'T2' : 'Title2', `{\\an5\\pos(540,${TY[1] + (cs.l2.box ? 10 : 0)})}${hi(fin.frame.l2, bgr(cs.l2.c), bgr(cs.l2.acc || 'FFD400'))}`);
  }
  if (st.watermark) add(0, end, 4, 'Mark', `{\\an3\\pos(1050,1424)}${st.watermark[0]} {\\c${Y}}${st.watermark[1]}`);
  const cred = st.en ? 'Footage' : '영상';
  for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', `{\\an2\\pos(540,1890)}${cred}: ${esc(t)}`);   // 출처는 어떤 스타일이든 항상 맨 아래
  for (const [a, b, t, en] of fin.captions || []) {
    if (bd && !cs) { capBand(add, a, b, t, en, st.mobileKo?1260:1345, RD, hi, st.mobileKo?485:540); continue; }
    add(a, b, 3, 'Cap', `{\\an2\\pos(540,1345)}${cs ? (latin(t) && `{\\fs${Math.round(cs.cap.size * 0.75)}}`) : latin(t)}${hi(capQ(cs, wrapMain(t)))}${enTail(en)}`);
  }
  mineEv(fin, add, LM.vy + 40);
  for (const [a, b, f] of (fin.fx || []).filter(x => x && x[2] && x[2].type !== 'pop')) {
    if (f.type === 'label' && st.kind !== 'sport') { const ly = LM.vy + (bd ? 115 : 35); add(a, b, 6, 'Label', `{\\an7\\pos(44,${ly})}${esc(f.k)}`); if (f.s) add(a, b, 6, 'Sub', `{\\an7\\pos(44,${ly + 93})}${esc(f.s)}`); }
    else if (f.type === 'pop') {
      const y = +f.y || 660;
      add(a, b, 7, 'Pop', `{\\an8\\pos(540,${y})\\frz6\\fscx130\\fscy130\\t(0,160,\\fscx100\\fscy100)\\c${Y}}${esc(f.text)}`);
      if (f.sub) add(a, b, 7, 'PopSub', `{\\an8\\pos(540,${y + 215})\\frz6}${esc(f.sub)}`);
    } else if (f.type === 'badge') add(a, b, 6, 'Badge', `{\\an9\\pos(1040,${LM.vy + 30})}${esc(f.text)}`);
    else if (f.type === 'ring') { const [X, Yp] = ringAt(f, mxy, a); markDraw(add, a, b, f, X, Yp, LM, st.ring ? bgr(st.ring) : Y, !!st.glow); }
  }
  if (!(fin.fx || []).some(([, , f]) => f.type === 'badge'))   // 슬로우 컷에는 SLOW 배지 자동
    for (const c of plan.cuts) if ((+c.speed || 1) < 1) add(c.out[0], c.out[1], 6, 'Badge', `{\\an9\\pos(1040,${LM.vy + 30})${bd ? '\\fnImpact' : ''}}SLOW ${+(+c.speed).toFixed(2)}x`);
  const S = (n, size, col, outline, border = 1, back = '&H00000000&') => `Style: ${n},${FONT},${size},${col},&H000000FF&,${border === 3 ? back : '&H00000000&'},${back},-1,0,0,0,100,100,0,0,${border},${outline},0,5,0,0,0,1`;
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${[...(cs ? capSty(S, cs) : [S('Title', 84, '&H00FFFFFF&', 0), S('Cap', 74, '&H00FFFFFF&', 7)]), S('Label', 50, '&H00FFFFFF&', 14, 3, bd ? RD : R), S('Sub', 36, '&H00FFFFFF&', 12, 3, '&H80303030&'),
    S('Pop', 230, '&H00FFFFFF&', 12), S('PopSub', 62, '&H00FFFFFF&', 7), bd ? S('Badge', 44, Wh, 10, 3, '&H300B0B0C&') : S('Badge', 44, '&H00000000&', 10, 3, Y),
    S('Tag', 48, Wh, 10, 3, RD), S('Step', 70, Wh, 16, 3, RD), S('CapB', 66, Wh, 0), S('CapBg', 10, Wh, 0), S('Mark', 46, '&H00FFFFFF&', 3), S('Credit', 34, '&H00FFFFFF&', 0), S('Draw', 10, '&H00FFFFFF&', 0), markStyle(S)].join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ev.join('\n')}
`;
}

// 그리기 바깥 틀: 모양·자리를 고른 자막 줄은 여기서 따로 그리고(LkDesc 등), 자막·제목 글꼴을 바꿔요
export function buildAss(fin, plan, st, src) {
  const caps = fin.captions || [], isL = c => !!(c && c[4] && (CAP_LOOKS[c[4].look] || c[4].pos));
  const looked = caps.filter(isL);
  let ass = buildAssCore(looked.length ? { ...fin, captions: caps.filter(c => !isL(c)) } : fin, plan, st, src);
  const L = layOf(st), mat = !st.lay || st.lay === 'mat';
  const yBot = mat ? 1345 : st.lay === 'full' ? (st.explain ? 1560 : CAP_Y_FULL) : L.vy + L.vh - 30;
  const Y = bgr(st.yellow || 'FFD600'), ev = [];
  for (const [a, b, t, en, m] of looked) {
    const lk = CAP_LOOKS[m.look], an = m.pos === 'mid' ? 5 : m.pos === 'top' ? 8 : 2, y = m.pos === 'mid' ? Math.round(L.vy + L.vh * 0.55) : m.pos === 'top' ? L.vy + 150 : yBot;
    const txt = esc(wrapMain(t)).replace(/\[\[(.+?)\]\]/g, `{\\c${lk ? lk.acc : Y}}$1{\\r}`), pop = m.look === 'react' ? '\\frz-6\\fscx140\\fscy140\\t(0,150,\\fscx100\\fscy100)' : lk ? '\\fscx110\\fscy110\\t(0,110,\\fscx100\\fscy100)' : '';
    ev.push(`Dialogue: 3,${ts(a)},${ts(b)},${lk ? lk.style : 'Cap'},,0,0,0,,{\\an${an}\\pos(540,${y})${pop}}${m.look === 'react' ? '' : latin(t)}${txt}${enTail(en)}`);   // 반응(??? !!!)은 영어 줄여 쓰기 없이 크게
  }
  const S = (n, size, col, oc, outline, border = 1) => `Style: ${n},${FONT},${size},${col},&H000000FF&,${oc},&H00000000&,-1,0,0,0,100,100,0,0,${border},${outline},0,5,0,0,0,1`, K = '&H00000000&';
  const sty = [S('LkDesc', 72, '&H00FFFFFF&', K, 9), S('LkTwist', 66, '&H00302BFF&', K, 12, 3), S('LkPunch', 78, '&H0000E6FF&', K, 9), S('LkReact', 150, '&H002D2DFF&', K, 8), S('BandT', 84, '&H00FFFFFF&', K, 0),
    ...(f => [S('TBox', 56, '&H00111111&', '&H00FFFFFF&', 14, 3), S('TBoxG', 52, '&H00111111&', '&H007AD42E&', 12, 3), S('TCtx', 34, '&H00FFFFFF&', K, 3)].map(x => x.replace(FONT, f)))(st.en === false ? FONT : 'Helvetica Neue')].join('\n');   // 영어 채널 흰·초록 상자 (해외 쇼츠 캡션 모양)
  ass = ass.replace(/^(Format: Name, Fontname[^\n]*\n)/m, `$1${sty}\n`);
  if (ev.length) ass = ass.replace(/\n*$/, '\n') + ev.join('\n') + '\n';
  const fam = CAP_FONTS[fin.capFont]?.family || (st.en ? 'Anton' : '');
  if (st.en && CAP_STYLES[fin.capStyle]?.cap) {
    // Keep the placement and animation of the hook, labels and conclusion.
    const cap = ass.match(/^Style: Cap,(.*)$/m)?.[1];
    if (cap) ass = ass.replace(/^Style: (TBoxG?|Word),.*$/gm, (_, name) => 'Style: ' + name + ',' + cap);
  }
  if (st.en && fam) {
    const names = '(?:TBoxG?|TCtx|Cap\\w*|Lk\\w+|Title\\w*|T1|T2|BandT|Word|Pop|PopSub|Label|Sub|Rank|Badge|StampG?|FTag|FName|FStamp|FCard|Top\\w*)';
    ass = ass.replace(new RegExp('^Style: (' + names + '),[^,]+,', 'gm'), (_, n) => 'Style: ' + n + ',' + fam + ',')
      .replace(new RegExp('^Dialogue: [^,]*,[^,]*,[^,]*,' + names + ',.*$', 'gm'), line => line.replace(/\\fn[^\\}]+/g, ''));
  }
  if (fam) ass = ass.replace(/^Style: (Cap\w*|Lk\w+|Title\w*|T1|T2|BandT|Word|PopSub),[^,]+,/gm, (x, n) => `Style: ${n},${fam},`);
  const tf = CAP_FONTS[fin.topFont] && CAP_FONTS[fin.topFont].family;   // TOP 5 양식 글꼴 (작업판에서 고름): 제목·순위·카드·선수·기술 글자 전부
  if (tf && !(st.en && fam)) ass = ass.replace(/^Style: (Top\w*),[^,]+,/gm, (x, n) => `Style: ${n},${tf},`);
  return ass;
}

// 선수 소개 인사카드가 떠 있는 시간: 인트로 + 3.5초 (짧은 영상이면 끝 2초 전까지)
const fileT = (intro, end) => +Math.max(2.5, Math.min((+intro[1] || 2) + 3.5, end - 2)).toFixed(2);
// 선수 소개 인사기록카드 (크림 종이 + 먹 머리띠 + 민트 세로줄): 위 제목 2줄 → 카드 위, 이름·영문·국가·주특기·대표 성적·한 줄 평
function fileCard(add, fin, intro, end, Y, hi, serNo, noTitle, st = {}) {
  const P = fin.player || {}, F = fin.frame || {}, t1 = fileT(intro, end), ink = bgr(BRAND_C.ink), paper = bgr(BRAND_C.paper), RD0 = bgr(BRAND_C.breakdown);
  const x0 = 72, x1 = 1008, y0 = 430, rows = (st.en
    ? [['COUNTRY · CLASS', P.from], ['SIGNATURE', P.sig], ['BEST RESULT', P.best]]
    : [['국가 · 체급', P.from], ['주특기', P.sig], ['대표 성적', P.best]]
  ).filter(r => r[1]), y1 = y0 + 300 + rows.length * 74 + (P.line ? 96 : 20);
  const o = `\\org(540,${y0})\\frz-1.5`, inn = `\\fad(0,220)\\fscx92\\fscy92\\alpha&H80&\\t(0,200,\\fscx100\\fscy100\\alpha&H00&)`;
  const box = (a, b, c, d) => `m ${a} ${b} l ${c} ${b} ${c} ${d} ${a} ${d}`;
  // 위 제목 2줄 (후크, 카드 위)
  if (F.l1 && !noTitle) add(0, t1, 5, 'Title', `{\\an5\\pos(540,200)\\fnImpact\\fs96\\fad(0,220)}${hi(F.l1, Y, '&H00FFFFFF&')}`);
  if (F.l2 && !noTitle) add(0, t1, 5, 'Title', `{\\an5\\pos(540,312)\\fnImpact\\fs96\\c${Y}\\fad(0,220)}${hi(F.l2, '&H00FFFFFF&', Y)}`);
  add(0, t1, 2, 'Draw', `{\\an7\\pos(0,0)${o}${inn}\\1c&H000000&\\1a&H70&\\bord0\\shad0\\blur18\\p1}${box(x0 + 14, y0 + 18, x1 + 14, y1 + 18)}{\\p0}`);
  add(0, t1, 3, 'Draw', `{\\an7\\pos(0,0)${o}${inn}\\1c${paper}\\bord0\\shad0\\p1}${box(x0, y0, x1, y1)}{\\p0}`);
  add(0, t1, 4, 'Draw', `{\\an7\\pos(0,0)${o}${inn}\\1c${ink}\\bord0\\shad0\\p1}${box(x0, y0, x1, y0 + 78)}{\\p0}`);
  add(0, t1, 4, 'Draw', `{\\an7\\pos(0,0)${o}${inn}\\1c${Y}\\bord0\\shad0\\p1}${box(x0, y0 + 78, x0 + 16, y1)}{\\p0}`);
  add(0, t1, 5, 'FCard', `{\\an4\\pos(${x0 + 36},${y0 + 40})${o}${inn}\\fnImpact\\c&H00FFFFFF&}${esc(st.name || '만두귀 김대리')}  ·  PLAYER FILE`);
  add(0, t1, 5, 'FCard', `{\\an6\\pos(${x1 - 30},${y0 + 40})${o}${inn}\\fnImpact\\c${Y}}${serNo ? 'No.' + serNo : 'SCOUTING'}`);
  add(0, t1, 5, 'FCard', `{\\an7\\pos(${x0 + 52},${y0 + 108})${o}${inn}\\fs108}${esc(P.name || '')}`);
  if (P.en) add(0, t1, 5, 'FCard', `{\\an7\\pos(${x0 + 56},${y0 + 232})${o}${inn}\\fnImpact\\fs44\\c${RD0}}${esc(P.en)}`);
  rows.forEach(([k, v], i) => { const y = y0 + 330 + i * 74;
    add(0, t1, 4, 'Draw', `{\\an7\\pos(0,0)${o}${inn}\\1c&H00C9BFAE&\\bord0\\shad0\\p1}${box(x0 + 52, y - 40, x1 - 40, y - 38)}{\\p0}`);
    add(0, t1, 5, 'FCard', `{\\an4\\pos(${x0 + 52},${y})${o}${inn}\\fs34\\c&H00706A60&}${k}`);
    add(0, t1, 5, 'FCard', `{\\an4\\pos(${x0 + 290},${y})${o}${inn}\\fs46}${esc(v)}`); });
  if (P.line) add(0, t1, 5, 'FCard', `{\\an4\\pos(${x0 + 52},${y1 - 56})${o}${inn}\\fs42\\c${RD0}}“${esc(P.line)}”`);
}

// 새 틀(full·rank·post)용 ASS. 링·화살표의 x,y(원본 프레임 0~1)는 틀의 영상 칸 좌표로 바꿔요.
function buildAssLay(fin, plan, st, src) {
  const L = layOf(st), Y = bgr(st.yellow), R = bgr(st.red), end = plan.duration, ev = [], white = st.lay === 'post', cred = st.en ? 'Footage' : '영상';
  const hi = (s, c = Y, back = '&HFFFFFF&') => esc(s).replace(/\[\[(.+?)\]\]/g, `{\\c${c}}$1{\\c${back}}`);
  const add = (a, b, layer, style, text) => ev.push(`Dialogue: ${layer},${ts(a)},${ts(b)},${style},,0,0,0,,${text}`);
  const xy = vxy(src, L, plan);
  const intro = plan.cuts[0]?.out || [0, 2];
  // 링 = 기술 동그라미 (markDraw: 손그림 타원 + 화살표 + 이름표)
  const ring = (a, b, f, col, glow) => { const [X, Yp] = ringAt(f, xy, a); markDraw(add, a, b, f, X, Yp, L, col, glow); };
  // 화살표: 끝이 (x,y) 를 가리켜요. 오른쪽 위에서 왼쪽 아래로.
  const arrow = (a, b, f, col) => { const [X, Yp] = xy(+f.x, +f.y, undefined, a);
    add(a, b, 9, 'Draw', `{\\an7\\pos(${X - 60},${Yp - 180})\\org(${X},${Yp})\\frz-35\\1c${col}\\3c&H000000&\\bord3\\fscx70\\fscy70\\t(0,160,\\fscx100\\fscy100)\\p1}m 60 180 l 0 105 l 38 105 l 38 0 l 82 0 l 82 105 l 120 105 l 60 180`); };
  const fxs = (fin.fx || []).filter(x => x && x[2] && x[2].type !== 'pop');   // 점수 팝업은 그리지 않아요
  for (const [a, b, f] of fxs) {
    if (!f) continue;
    if (st.skin === 'why') { if (f.type === 'ring') { const [X, Yp] = ringAt(f, xy, a); whyMark(add, a, b, X, Yp, Math.round(ringR(f) * 0.95)); } continue; }
    if (f.type === 'ring' && st.skin === 'clean') { if (!(st.off || []).includes('aim')) ring(a, b, f, Y, false); }   // 해외 쇼츠식: 장식 없는 초록 동그라미 하나
    else if (f.type === 'ring') ring(a, b, f, st.ring ? bgr(st.ring) : Y, !!st.glow);
    else if (f.type === 'arrow') arrow(a, b, f, st.words ? '&H2B2BFF&' : '&HFFFFFF&');
    else if (f.type === 'label' && st.skin === 'file') continue;
    else if (f.type === 'label' && st.skin === 'clean') { const off = st.off || []; if (!off.includes('tag')) add(a, b, 6, 'TBoxG', `{\\an8\\pos(540,250)\\fscx110\\fscy110\\t(0,110,\\fscx100\\fscy100)}${esc(String(f.k || '').toUpperCase())}${f.s && !off.includes('data') ? `\\h\\h${esc(f.s)}` : ''}`); }   // 해외 쇼츠식: 초록 상자 + 먹색 굵은 글자 (기술 이름 + 점수)
    else if (f.type === 'label' && st.kind === 'sport') continue;   // 레슬링: 왼쪽 위 빨간 이름표(이름·소속)는 안 그려요 (api 151, 사용자 결정). 예전에 만든 영상도 다시 그리면 빠져요
    else if (f.type === 'label') { const ly = L.vy + (NW[st.skin] ? 230 : 60), lc = st.skin === 'queen' || st.skin === 'girl' ? `\\3c${Y}\\4c${Y}${st.skin === 'queen' ? '\\c&H000000&' : ''}` : ''; add(a, b, 6, 'Label', `{\\an7\\pos(44,${ly})${lc}}${esc(String(f.k || '').replace(/[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2600}-\u{27BF}\uFE0F]/gu, '').replace(/\s+/g, ' ').trim())}`); if (f.s) add(a, b, 6, 'Sub', `{\\an7\\pos(44,${ly + 92})}${esc(f.s)}`); }
    else if (f.type === 'pop') { const y = L.vy + Math.round(L.vh * 0.3); add(a, b, 7, 'Pop', `{\\an8\\pos(540,${y})\\frz6\\fscx130\\fscy130\\t(0,160,\\fscx100\\fscy100)\\c${Y}}${esc(f.text)}`); if (f.sub) add(a, b, 7, 'PopSub', `{\\an8\\pos(540,${y + 215})\\frz6}${esc(f.sub)}`); }
  }
  // 자막 모양을 따로 골랐으면(fin.capOver) 브랜드 틀의 자막 칸도 그 모양 색으로 (Cap 스타일 줄은 buildAss 가 바꿔요)
  const co = fin.capOver, cHi = (t, c, back) => co ? hi(t, bgr(co.cap.acc || 'FFD600'), bgr(co.cap.c)) : hi(t, c, back);
  const sk = st.skin, B = BRAND_C, ink = bgr(B.ink), BL = bgr(B.reacts), RK = bgr(B.rank), Wh0 = '&H00FFFFFF&';
  if (st.lay === 'full' && sk !== 'beast') for (const c of plan.cuts) if ((+c.speed || 1) < 1) add(c.out[0], c.out[1], 6, 'Badge', `{\\an9\\pos(1040,${st.band ? L.vy + 40 : st.words ? 150 : 120})${sk ? '\\fnImpact' : ''}}SLOW ${+(+c.speed).toFixed(2)}x`);
  const caps = fin.captions || [];
  // NO WAY 풀스크린: 왼쪽 위 노란 도장 (처음에 쾅 찍히고 영상 내내)
  if (sk === 'noway' || sk === 'queen') add(0, end, 6, 'Stamp', `{\\an7\\pos(56,${st.band ? L.vy + 30 : sk === 'queen' ? 120 : 96})\\org(200,140)\\frz${sk === 'queen' ? 0 : 5}\\fnImpact\\fscx150\\fscy150\\alpha&H60&\\t(0,180,\\fscx100\\fscy100\\alpha&H00&)}${NW[sk]}${st.serNo ? ' #' + st.serNo : ''}`);
  if (sk === 'queen') {   // 패왕: 위아래 검은 띠 + 금색 가는 선 + 도장 위 왕관
    add(0, end, 1, 'Draw', `{\\an7\\pos(0,0)\\1c&H000000&\\1a&H50&\\bord0\\shad0\\blur30\\p1}m 0 0 l ${W} 0 ${W} 250 0 250 m 0 ${H - 300} l ${W} ${H - 300} ${W} ${H} 0 ${H}{\\p0}`);
    add(0, end, 2, 'Draw', `{\\an7\\pos(0,0)\\1c${Y}\\bord0\\shad0\\p1}m 56 212 l ${W - 56} 212 ${W - 56} 215 56 215 m 56 ${H - 250} l ${W - 56} ${H - 250} ${W - 56} ${H - 247} 56 ${H - 247}{\\p0}`);
    add(0, end, 7, 'Draw', `{\\an7\\pos(62,46)\\1c${Y}\\3c&H000000&\\bord3\\shad0\\fscx60\\fscy60\\alpha&HFF&\\t(120,300,\\alpha&H00&)\\p1}m 0 90 l 0 20 l 35 55 l 60 0 l 85 55 l 120 20 l 120 90{\\p0}`);
  }
  const NS = sk === 'neon' ? neonScore(plan, caps) : null;
  if (sk === 'beast') beastDecor(add, { S: beastScore(plan), L, red: Y, end, tw: textW(NW.beast + (st.serNo ? ' #' + st.serNo : '')), serNo: st.serNo });
  if (sk === 'girl') {   // 소녀: 핑크 둥근 스티커 도장 + 반짝이 별
    const tw = Math.round(textW(NW.girl) * 48) + 70, pill = (x0, y0, w, h, r) => `m ${x0 + r} ${y0} l ${x0 + w - r} ${y0} b ${x0 + w} ${y0} ${x0 + w} ${y0 + h} ${x0 + w - r} ${y0 + h} l ${x0 + r} ${y0 + h} b ${x0} ${y0 + h} ${x0} ${y0} ${x0 + r} ${y0}`;
    const pop = '\\fscx140\\fscy140\\alpha&H60&\\t(0,200,\\fscx100\\fscy100\\alpha&H00&)';
    add(0, end, 6, 'Draw', `{\\an7\\pos(0,0)\\org(${56 + tw / 2},130)\\frz-4${pop}\\1c${Y}\\3c&HFFFFFF&\\bord6\\shad0\\p1}${pill(56, 96, tw, 76, 38)}{\\p0}`);
    add(0, end, 7, 'StampG', `{\\an5\\pos(${56 + tw / 2},134)\\org(${56 + tw / 2},130)\\frz-4${pop}}${NW.girl}${st.serNo ? ' #' + st.serNo : ''}`);
    const star = 'm 0 -30 b 4 -6 6 -4 30 0 b 6 4 4 6 0 30 b -4 6 -6 4 -30 0 b -6 -4 -4 -6 0 -30';
    for (const [x, y, k, d] of [[96 + tw, 104, 70, 0], [140 + tw, 160, 45, 300], [990, 560, 80, 150], [110, 720, 55, 450]]) add(0, end, 7, 'Draw', `{\\an7\\pos(${x},${y})\\1c&HFFFFFF&\\3c${Y}\\bord3\\blur1\\shad0\\fscx${k}\\fscy${k}\\alpha&HFF&\\t(${d},${d + 250},\\alpha&H00&)\\t(${d + 250},${d + 1400},\\frz90)\\p1}${star}{\\p0}`);
  }
  if (sk === 'file') {   // 선수 소개: 왼쪽 위 민트 PLAYER FILE 꼬리표 + 이름 (카드가 걷힌 뒤) · 장면마다 MOVE 0N 이름표 · 끝에 빨간 SCOUTED 도장
    const P = fin.player || {}, t0 = fileT(intro, end), tw = Math.round(textW(NW.file) * 34) + 44;
    add(t0, end, 6, 'Draw', `{\\an7\\pos(0,0)\\1c${Y}\\bord0\\shad0\\fad(200,0)\\p1}m 56 96 l ${56 + tw} 96 ${56 + tw} 160 56 160{\\p0}`);
    add(t0, end, 7, 'FTag', `{\\fnImpact\\an4\\pos(78,129)\\fad(200,0)}${NW.file}${st.serNo ? ' #' + st.serNo : ''}`);
    if (P.name) add(t0, end, 7, 'FName', `{\\an4\\pos(${76 + tw},129)\\fad(200,0)}${esc(P.name)}`);
    (fin.moves || []).forEach(([a, b, t], k) => { const no = 'MOVE ' + String(k + 1).padStart(2, '0'), nw = Math.round(textW(no) * 32) + 40;
      add(+a, +b, 6, 'Draw', `{\\an7\\pos(0,0)\\1c${Y}\\bord0\\shad0\\fad(120,120)\\p1}m 56 1430 l ${56 + nw} 1430 ${56 + nw} 1492 56 1492{\\p0}`);
      add(+a, +b, 6, 'Draw', `{\\an7\\pos(0,0)\\1c&H000000&\\1a&H40&\\bord0\\shad0\\fad(120,120)\\p1}m ${56 + nw} 1430 l ${56 + nw + Math.round(textW(t) * 52) + 50} 1430 ${56 + nw + Math.round(textW(t) * 52) + 50} 1492 ${56 + nw} 1492{\\p0}`);
      add(+a, +b, 7, 'FTag', `{\\fnImpact\\an4\\pos(76,1461)\\fs40\\fad(120,120)}${no}`);
      add(+a, +b, 7, 'FName', `{\\an4\\pos(${76 + nw},1461)\\fs52\\fad(120,120)}${esc(t)}`); });
    const s0 = Math.max(t0, end - 2.6), RD0 = bgr(B.breakdown), bx = 640, by = 250, bw = 380, bh = 132, th = 9;
    const frame = `m ${bx} ${by} l ${bx + bw} ${by} ${bx + bw} ${by + th} ${bx} ${by + th} m ${bx} ${by + bh - th} l ${bx + bw} ${by + bh - th} ${bx + bw} ${by + bh} ${bx} ${by + bh} m ${bx} ${by} l ${bx + th} ${by} ${bx + th} ${by + bh} ${bx} ${by + bh} m ${bx + bw - th} ${by} l ${bx + bw} ${by} ${bx + bw} ${by + bh} ${bx + bw - th} ${by + bh}`;
    const slam = `\\org(${bx + bw / 2},${by + bh / 2})\\frz-9\\fscx170\\fscy170\\alpha&HC0&\\t(0,160,\\fscx100\\fscy100\\alpha&H10&)`;
    add(s0, end, 8, 'Draw', `{\\an7\\pos(0,0)${slam}\\1c${RD0}\\bord0\\shad0\\p1}${frame}{\\p0}`);
    add(s0, end, 8, 'FStamp', `{\\fnImpact\\an5\\pos(${bx + bw / 2},${by + bh / 2 + 4})${slam}}SCOUTED`);
  }
  if (st.lay === 'rank' && sk === 'toplist') {   // TOP 5 양식 (2026-12-17 사용자 확정): 위 제목 한 줄 · 순위 배지 · 영상 아래 선수(한/영)·기술(한/영) · 순위마다 색 · 순위 시작에 큰 "N위" 카드
    const l1 = fin.frame?.l1 || '', l2 = fin.frame?.l2 || '', gold = bgr(TOP_C[1]);
    add(0, end, 5, 'TopH', `{\\an5\\pos(540,${L.vy - 205})}${esc(l1)}${l1 && l2 ? ' ' : ''}{\\c${gold}}${esc(l2)}`);
    const ranks = fin.ranks || [], n = ranks.length, vb = L.vy + L.vh;
    ranks.forEach((r, k) => {
      const no = n - k, C = bgr(TOP_C[no] || 'FFFFFF'), a = +r[0], b = +r[1], [, , kr, tk, en, te] = r;
      // 카드: 인트로 뒤 순위는 카드 첫 프레임에서 멈춰요(fx card, TOP_CARD 초). 인트로 안(첫 순위)은 안 멈추니 움직이는 장면 위에 TOP_CARD 초
      const c1 = a >= IN_D ? Math.min(b, a + TOP_CARD_ON) : Math.min(b, a + TOP_CARD);
      add(a, c1, 8, 'Draw', `{\\an7\\pos(0,0)\\1c&H000000&\\1a&H50&\\bord0\\shad0\\p1}m 0 0 l ${W} 0 ${W} ${H} 0 ${H}{\\p0}`);
      add(a, c1, 9, 'Draw', `{\\an7\\pos(0,0)\\1c${C}\\bord0\\shad0\\p1}m 0 880 l ${W} 880 ${W} 892 0 892{\\p0}`);
      add(a, c1, 9, 'TopBig', `{\\an2\\pos(540,860)\\c${C}}${st.en ? `#${no}` : `${no}위`}`);
      if (kr) add(a, c1, 9, 'TopName', `{\\an8\\pos(540,950)\\fs92}${esc(kr)}`);
      if (en) add(a, c1, 9, 'TopEn', `{\\an8\\pos(540,${kr ? 1066 : 950})\\fs46}${esc(en)}`);
      if (tk) add(a, c1, 9, 'TopTe', `{\\an8\\pos(540,${kr ? 1146 : 1030})\\fs58\\c${C}}${esc(tk)}`);
      // 장면: 순위 배지 + 영상 아래 이름표
      add(c1, b, 6, 'Draw', `{\\an7\\pos(0,0)\\1c${C}\\bord0\\shad0\\fad(120,0)\\p1}m 400 ${L.vy - 140} l 680 ${L.vy - 140} 680 ${L.vy - 20} 400 ${L.vy - 20}{\\p0}`);
      add(c1, b, 7, 'TopRank', `{\\an5\\pos(540,${L.vy - 78})\\fad(120,0)}${st.en ? `#${no}` : `${no}위`}`);
      let y = vb + 22;
      if (kr) { add(c1, b, 6, 'TopName', `{\\an8\\pos(540,${y})\\fad(120,0)}${esc(kr)}`); y += 104; }
      if (en) { add(c1, b, 6, 'TopEn', `{\\an8\\pos(540,${y})\\fad(120,0)}${esc(en)}`); y += 92; }
      if (tk) { add(c1, b, 6, 'TopT', `{\\an8\\pos(540,${y + 22})\\3c${C}\\4c${C}\\fad(120,0)}${esc(tk)}`); y += 130; }
      if (te) add(c1, b, 6, 'TopTe', `{\\an8\\pos(540,${y})\\c${C}\\fad(120,0)}${esc(te)}`);
    });
    for (const [a, b, t, en] of caps) add(a, b, 3, 'Cap', `{\\an2\\pos(540,${vb - 30})}${latin(t)}${cHi(t, gold, Wh0)}${enTail(en)}`);
    for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', `{\\an2\\pos(540,1890)}${cred}: ${esc(t)}`);
  } else if (st.lay === 'rank' && sk === 'rank') {   // 출근부 랭킹: 위 TOP N(숫자 빨강) + 키워드, 아래 크림 출근부 카드에 순위가 찍혀요, 1위에 빨간 MVP 도장
    add(0, end, 5, 'Title', `{\\an7\\pos(60,60)\\fnImpact\\fs150}${esc(fin.frame?.l1).replace(/(\d+)/, `{\\c${RK}}$1{\\c${Wh0}}`)}`);
    add(0, end, 5, 'Title', `{\\an7\\pos(64,262)\\fs62\\bord0\\c&H00D6EAF3&}${esc(fin.frame?.l2)}`);
    const ranks = fin.ranks || [], n = ranks.length, rh = n > 3 ? 112 : 138, cy0 = 1090, cy1 = cy0 + 120 + n * rh + 30;
    add(0, end, 2, 'Draw', `{\\an7\\pos(0,0)\\org(540,${cy0})\\frz-0.8\\1c${bgr(B.paper)}\\bord0\\shad0\\p1}m 60 ${cy0} l 1020 ${cy0} 1020 ${cy1} 60 ${cy1}{\\p0}`);
    add(0, end, 3, 'RankH', `{\\an4\\pos(100,${cy0 + 62})\\org(540,${cy0})\\frz-0.8}${st.en ? `${esc(st.name || 'ASIAN WRESTLING')} ROSTER` : '만두귀 김대리 출근부'}`);
    add(0, end, 3, 'RankH', `{\\an6\\pos(980,${cy0 + 62})\\org(540,${cy0})\\frz-0.8\\fnImpact}CLOCK-IN`);
    ranks.forEach((r, k) => { const no = n - k, y = cy0 + 120 + (no - 1) * rh + rh / 2, o = `\\org(540,${cy0})\\frz-0.8`, num = no === 1 ? RK : ink;
      add(0, end, 3, 'Draw', `{\\an7\\pos(0,0)${o}\\1c${ink}\\1a&HC0&\\bord0\\shad0\\p1}m 100 ${Math.round(y - rh / 2)} l 980 ${Math.round(y - rh / 2)} 980 ${Math.round(y - rh / 2) + 3} 100 ${Math.round(y - rh / 2) + 3}{\\p0}`);
      add(0, end, 4, 'RankN', `{\\an4\\pos(100,${y})${o}\\c${num}}${no}`);
      add(0, r[0], 4, 'RankT', `{\\an4\\pos(200,${y})${o}\\c&H00A0A0A0&}? ? ?`);
      add(r[0], end, 4, 'RankT', `{\\an4\\pos(200,${y})${o}\\fscx115\\fscy115\\t(0,150,\\fscx100\\fscy100)}${esc(r[2])}`);
      add(r[0], end, 4, 'RankC', `{\\an6\\pos(980,${y})${o}\\fnImpact}${['08:59', '09:00', '09:01', '09:03', '09:07'][no - 1] || '09:10'}`);
      if (no === 1) { const pop = `\\org(790,${y})\\frz-12\\fscx170\\fscy170\\alpha&H80&\\t(0,160,\\fscx100\\fscy100\\alpha&H00&)`;   // 빨간 테두리 도장
        add(r[0] + 0.25, end, 6, 'Draw', `{\\an5\\pos(790,${y - 2})${pop}\\1a&HFF&\\3c${RK}\\bord5\\shad0\\p1}m 0 0 l 150 0 150 80 0 80{\\p0}`);
        add(r[0] + 0.25, end, 6, 'MVP', `{\\an5\\pos(790,${y - 2})${pop}\\fnImpact}MVP`); } });
    for (const [a, b, t, en] of caps) add(a, b, 3, 'Cap', `{\\an2\\pos(540,${L.vy + L.vh - 24})}${latin(t)}${cHi(t, RK, Wh0)}${enTail(en)}`);
    for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', `{\\an2\\pos(540,1890)}${cred}: ${esc(t)}`);
  } else if (st.lay === 'rank') {
    add(0, end, 5, 'Title', `{\\an5\\pos(540,120)}${esc(fin.frame?.l1)}`);
    add(0, end, 5, 'Title', `{\\an5\\pos(540,240)\\c${R}\\fs96}"${esc(fin.frame?.l2)}"`);
    const ranks = fin.ranks || [], n = ranks.length;
    ranks.forEach((r, k) => { const no = n - k, y = 1120 + (no - 1) * 84;   // 1위가 맨 위
      add(0, end, 5, 'Rank', `{\\an4\\pos(110,${y})}${no}.`);
      add(r[0], end, 5, 'Rank', `{\\an4\\pos(180,${y})\\fscx120\\fscy120\\t(0,150,\\fscx100\\fscy100)}${esc(r[2])}`); });
    for (const [a, b, t, en] of caps) add(a, b, 3, 'Cap', `{\\an2\\pos(540,${L.vy + L.vh - 24})}${latin(t)}${hi(t)}${enTail(en)}`);
    for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', `{\\an2\\pos(540,1880)}${cred}: ${esc(t)}`);
  } else if (st.lay === 'post' && sk === 'reacts') {   // REACTS 노트: 크림 줄노트 + 프로필 + 파란 꼬리표 + 테두리·파란 그림자 영상 카드 + 캐릭터 말풍선
    const x0 = L.vx, x1 = L.vx + L.vw, y0 = L.vy, y1 = L.vy + L.vh, ic = `\\iclip(${x0},${y0},${x1},${y1})`;
    const rules = []; for (let y = 120; y < H; y += 64) rules.push(`m 0 ${y} l ${W} ${y} ${W} ${y + 2} 0 ${y + 2}`);
    add(0, end, 0, 'Draw', `{\\an7\\pos(0,0)${ic}\\1c${bgr(B.rule)}\\bord0\\shad0\\p1}${rules.join(' ')}{\\p0}`);
    add(0, end, 0, 'Draw', `{\\an7\\pos(0,0)${ic}\\1c${bgr(B.breakdown)}\\1a&H90&\\bord0\\shad0\\p1}m 34 0 l 37 0 37 ${H} 34 ${H}{\\p0}`);
    add(0, end, 1, 'Draw', `{\\an7\\pos(0,0)${ic}\\1c${BL}\\bord0\\shad0\\p1}m ${x0 + 18} ${y0 + 18} l ${x1 + 18} ${y0 + 18} ${x1 + 18} ${y1 + 18} ${x0 + 18} ${y1 + 18}{\\p0}`);
    add(0, end, 2, 'Draw', `{\\an7\\pos(0,0)\\1a&HFF&\\3c${ink}\\bord5\\shad0\\p1}m ${x0} ${y0} l ${x1} ${y0} ${x1} ${y1} ${x0} ${y1}{\\p0}`);
    if (st.name) add(0, end, 5, 'Name', `{\\an4\\pos(206,150)\\fnImpact\\fs58}${esc(st.name)}`);
    if (st.handle) add(0, end, 5, 'Name', `{\\an4\\pos(208,212)\\fs34\\c&H00707070&\\b0}${esc(st.handle)}`);
    add(0, end, 5, 'RTag', `{\\an4\\pos(${206 + Math.round(textW(st.name || '') * 58) + 30},152)\\fnImpact}9-TO-5 REACTS${st.serNo ? ' #' + st.serNo : ''}`);
    add(0, end, 5, 'Title', `{\\an4\\pos(72,330)}${hi(fin.frame?.l1, BL, ink)}`);
    add(0, end, 5, 'Title', `{\\an4\\pos(72,430)}${hi(fin.frame?.l2, BL, ink)}`);
    for (const [a, b, t, en] of caps) add(a, b, 3, 'Cap', `{\\an2\\pos(540,${y1 - 34})}${latin(t)}${cHi(t, BL, ink)}${enTail(en)}`);
    if (fin.note) {   // 말풍선: 흰 상자 + 먹 테두리 + 오른쪽 캐릭터 쪽 파란 꼬리
      const bx0 = 60, bx1 = 760, by0 = 1430, by1 = 1600;
      add(0, end, 3, 'Draw', `{\\an7\\pos(0,0)\\1c&HFFFFFF&\\3c${BL}\\bord5\\shad0\\p1}m ${bx1} ${by0 + 60} l ${bx1 + 50} ${by0 + 85} ${bx1} ${by0 + 110}{\\p0}`);
      add(0, end, 3, 'Draw', `{\\an7\\pos(0,0)\\1c&HFFFFFF&\\3c${BL}\\bord5\\shad0\\p1}m ${bx0 + 30} ${by0} l ${bx1 - 30} ${by0} b ${bx1} ${by0} ${bx1} ${by0} ${bx1} ${by0 + 30} l ${bx1} ${by1 - 30} b ${bx1} ${by1} ${bx1} ${by1} ${bx1 - 30} ${by1} l ${bx0 + 30} ${by1} b ${bx0} ${by1} ${bx0} ${by1} ${bx0} ${by1 - 30} l ${bx0} ${by0 + 30} b ${bx0} ${by0} ${bx0} ${by0} ${bx0 + 30} ${by0}{\\p0}`);
      add(0, end, 4, 'Note', `{\\an4\\pos(${bx0 + 40},${(by0 + by1) / 2})}${esc(fin.note)}`);
    }
    for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', `{\\an2\\pos(540,1890)}${cred}: ${esc(t)}`);
  } else if (st.lay === 'post') {
    if (st.name) add(0, end, 5, 'Name', `{\\an4\\pos(212,150)}${esc(st.name)}`);
    if (st.handle) add(0, end, 5, 'Name', `{\\an4\\pos(212,212)}${esc(st.handle)}`);
    add(0, end, 5, 'Title', `{\\an5\\pos(540,350)}${esc(fin.frame?.l1)}`);
    add(0, end, 5, 'Title', `{\\an5\\pos(540,445)}${esc(fin.frame?.l2)}`);
    for (const [a, b, t, en] of caps) add(a, b, 3, 'Cap', `{\\an2\\pos(540,${L.vy + L.vh - 30})}${latin(t)}${hi(t, '&HFFFFFF&', Y)}${enTail(en)}`);
    if (fin.note) {
      add(0, end, 4, 'Draw', `{\\an7\\pos(80,1415)\\1c&HE6E6E6&\\bord0\\p1}m 55 0 b 85 0 110 25 110 55 b 110 85 85 110 55 110 b 25 110 0 85 0 55 b 0 25 25 0 55 0`);
      add(0, end, 5, 'NoteName', `{\\an4\\pos(232,1440)}${esc(st.name || '')}`);
      add(0, end, 5, 'Note', `{\\an4\\pos(232,1500)}${esc(fin.note)}`);
    }
    for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', `{\\an2\\pos(540,1880)}${cred}: ${esc(t)}`);
  } else if (sk === 'talk') {   // 💬 수다 리액션 카드 틀
    talkCard(add, fin, plan, st, L, Y, R);
    for (const [a, b, t] of fin.credits || []) add(a, +b >= end - 0.2 ? end + talkDark(fin, plan).hold + TALK_TAIL : b, 5, 'Credit', `{\\an2\\pos(540,1890)}${cred}: ${esc(t)}`);
  } else {   // full
    const lines = fin.frame && (fin.frame.l1 || fin.frame.l2);
    if (sk === 'why') { if (lines && !caps.length) whyText(add, [[0, intro[1], `${fin.frame.l1 || ''} ${fin.frame.l2 || ''}`]], { esc, size: textW }); }   // 위 제목은 안 그려요 (자막 전에는 첫 자리에 미리 보여요)
    else if (st.band && !NS) {   // 제목 띠: 두 줄(흰 + 노랑)이 영상 내내 띠 안에 (선수 소개 카드는 제목 없이 카드만)
      if (fin.frame?.l1) add(0, end, 5, 'BandT', `{\\an5\\pos(540,${BAND_TY[0]})}${hi(fin.frame.l1, Y, Wh0)}`);
      if (fin.frame?.l2) add(0, end, 5, 'BandT', `{\\an5\\pos(540,${BAND_TY[1]})\\c${Y}}${hi(fin.frame.l2, Wh0, Y)}`);
      if (lines && sk === 'file') fileCard(add, fin, intro, end, Y, hi, st.serNo, true, st);
    } else if (sk === 'clean') {   // 영어 채널 (12/19 해외 인기 쇼츠 조사): 틱톡식 흰 상자 + 먹색 굵은 글자 한 줄, 장식 없음
      const off = st.off || [];
      if (fin.frame?.l1 && !off.includes('case')) add(0, end, 5, 'TCtx', `{\\an7\\pos(44,70)}${esc(String(fin.frame.l1).replace(/\[\[|\]\]/g, '').toUpperCase())}`);
      if (fin.frame?.l2 && !off.includes('hook')) add(intro[0], Math.max(intro[1], intro[0] + 2.5), 5, 'TBox', `{\\an8\\pos(540,420)\\fs62\\fad(120,200)}${esc(String(fin.frame.l2).replace(/\[\[|\]\]/g, ''))}`);
    } else if (lines && sk === 'file') fileCard(add, fin, intro, end, Y, hi, st.serNo, false, st);
    else if (lines && sk === 'beast') { const BSt = beastScore(plan); [fin.frame.l1, fin.frame.l2].forEach((t, i) => { if (!t) return; const tw = textW(String(t).replace(/\[\[|\]\]/g, ''));   // 처음 2초만 크게 떴다가 사라지는 제목 (띠 없는 꽉 찬 화면)
      add(intro[0], BSt.lock && BSt.lock.a >= 0.8 ? BSt.lock.a : Math.max(intro[1], intro[0] + 1.6), 5, 'CapBeast', `{\\an5\\pos(539,${[330, 490][i]})\\fs${Math.round(Math.min(i ? 190 : 120, 900 / Math.max(1, tw)))}\\fax-0.16\\fad(0,160)${i ? `\\c${Y}\\3c&HFFFFFF&` : ''}}${esc(String(t).replace(/\[\[|\]\]/g, ''))}`); }); }
    else if (NS) { if (lines && !caps.some(c => c[0] < NS.open.b)) neonText(add, [[0, NS.open.b - 0.1, `${fin.frame.l1 || ''}\n${fin.frame.l2 || ''}`]], NS, { esc, size: textW }); }
    else if (lines && NW[sk]) { add(intro[0], intro[1], 5, 'Title', `{\\an5\\pos(540,330)\\fnImpact\\fs118\\fad(0,200)}${hi(fin.frame.l1, Y, Wh0)}`); add(intro[0], intro[1], 5, 'Title', `{\\an5\\pos(540,460)\\fnImpact\\fs118\\c${Y}\\fad(0,200)}${hi(fin.frame.l2, Wh0, Y)}`); }
    else if (lines) { add(intro[0], intro[1], 5, 'Title', `{\\an5\\pos(540,300)\\fad(0,200)}${esc(fin.frame.l1)}`); add(intro[0], intro[1], 5, 'Title', `{\\an5\\pos(540,400)\\c${Y}\\fad(0,200)}${esc(fin.frame.l2)}`); }
    if (st.words) {   // 한 단어씩: 자막 시간을 단어 길이대로 나눠요
      for (const [a, b, t] of caps) {
        const words = String(t).replace(/\\n|\n/g, ' ').split(/\s+/).filter(Boolean), tot = words.reduce((x, w) => x + w.replace(/\[\[|\]\]/g, '').length + 1, 0);
        let s0 = a; for (const w of words) { const d = (b - a) * (w.replace(/\[\[|\]\]/g, '').length + 1) / tot, hot = /\[\[/.test(w);
          add(s0, s0 + d, 3, 'Word', `{\\an5\\pos(540,1150)\\fscx125\\fscy125\\t(0,90,\\fscx100\\fscy100)${hot ? `\\c${Y}` : ''}}${esc(w.replace(/\[\[|\]\]/g, ''))}`); s0 += d; }
      }
    } else if (sk === 'girl' && !co) for (const [a, b, t, en] of caps) add(a, b, 3, 'CapG', `{\\an2\\pos(540,1340)\\fscx108\\fscy108\\t(0,120,\\fscx100\\fscy100)}${hi(wrapMain(t), Y, bgr(BRAND_C.ink))}${en ? `\\N{\\fs40\\b0\\c&H00605858&}${wrapEn(en)}` : ''}`);   // 흰 상자 + 먹색 글자 + 핑크 강조
    else if (sk === 'beast' && !co) { const S = beastScore(plan), inq = (z, m) => !!z && m >= z.a && m < z.b; for (const [a, b, t, en] of caps) { const mid = (+a + +b) / 2, q = inq(S.lock, mid) ? 118 : inq(S.still, Math.min(mid, +a + 0.4)) ? 130 : 0, c = beastCap(esc(wrapMain(t)), Y, Math.max(...String(wrapMain(t)).replace(/\[\[|\]\]/g, '').split(/\\n|\\N|\n/).map(textW)), q); add(a, b, 6, 'CapBeast', `{\\an2\\pos(539,1555)${/[가-힣]/.test(t) || fin.capFont ? '' : '\\fnImpact'}${c.tag}}${c.text}${enTail(en)}`); } }
    else if (NS) neonText(add, caps, NS, { esc, size: textW });
    else if (sk === 'why') whyText(add, caps, { esc, size: textW });
    else if (NW[sk] && !co) for (const [a, b, t, en] of caps) add(a, b, 3, 'CapN', `{\\an2\\pos(540,1340)\\fnImpact${/[가-힣]/.test(t) ? '' : '\\fs92'}\\fscx112\\fscy112\\t(0,110,\\fscx100\\fscy100)}${hi(wrapMain(t), Y, Wh0)}${enTail(en)}`);
    else if (sk === 'clean') caps.forEach(([a, b, t], k) => { const off = st.off || [], last = k === caps.length - 1 && caps.length > 1 && !off.includes('proof'); if (off.includes('caps')) return;   // 마지막 자막 = 결론: 초록 상자 + ∴
      add(a, b, 3, last ? 'TBoxG' : 'TBox', `{\\an2\\pos(540,1560)\\fscx106\\fscy106\\t(0,100,\\fscx100\\fscy100)}${last ? '∴\\h' : ''}${esc(wrapMain(t)).replace(/\[\[(.+?)\]\]/g, last ? '$1' : `{\\c${Y.replace('&H00', '&H00')}}$1{\\r}`)}`); });
    else for (const [a, b, t, en] of caps) add(a, b, 3, 'Cap', `{\\an2\\pos(540,${st.explain ? 1560 : CAP_Y_FULL})}${latin(t)}${hi(t, st.explain ? Y : R)}${enTail(en)}`);
    if (sk === 'clean' && st.handle && !(st.off || []).includes('handle')) add(0, end, 4, 'Mark', `{\\an3\\pos(1040,1890)\\fs32\\bord3\\c&H00B0B0B0&}${esc(st.handle)}`);
    if (st.name && !NW[sk] && !st.hideMark) add(0, end, 4, 'Mark', `{\\an5\\pos(540,1470)}${esc(st.name)}`);
    for (const [a, b, t] of fin.credits || []) add(a, b, 4, 'Credit', (sk === 'clean' && st.en !== false) || NW[sk] ? `{\\an1\\pos(30,1890)}${cred}: ${esc(t)}` : `{\\an2\\pos(540,1890)}${cred}: ${esc(t)}`);   // 출처는 항상 맨 아래
  }
  const S = (n, size, col, outline, oc = '&H00000000&', border = 1, back = '&H00000000&', bold = -1) => `Style: ${n},${FONT},${size},${col},&H000000FF&,${oc},${back},${bold},0,0,0,100,100,0,0,${border},${outline},0,5,0,0,0,1`;
  const K = '&H00000000&', Wh = '&H00FFFFFF&';
  mineEv(fin, add, L.vy + 40);
  const styles = sk === 'reacts'
    ? [S('Title', 82, ink, 0), S('Name', 46, ink, 0), S('RTag', 34, Wh, 9, BL, 3, BL), S('Cap', 56, ink, 14, '&H00FFFFFF&', 3, '&H00FFFFFF&'), S('Note', 50, ink, 0, K, 1, K), S('Credit', 30, '&H00807870&', 0), S('Draw', 10, Wh, 0), markStyle(S), S('Label', 46, Wh, 12, BL, 3, BL), S('Sub', 34, Wh, 10, '&H80303030&', 3, '&H80303030&')]
    : sk === 'toplist'
      ? [S('TopH', 66, Wh, 5), S('TopBig', 320, Wh, 7), S('TopRank', 96, K, 0), S('TopName', 84, Wh, 5), S('TopEn', 42, '&H00DDDDDD&', 3), S('TopT', 62, K, 22, Wh, 3, Wh), S('TopTe', 38, Wh, 3),
        S('Cap', 60, Wh, 5), S('Credit', 30, Wh, 2), S('Draw', 10, Wh, 0), markStyle(S)]
    : sk === 'rank'
      ? [S('Title', 110, Wh, 6), S('RankH', 38, ink, 0, K, 1, K), S('RankN', 84, ink, 0), S('RankT', 58, ink, 0), S('RankC', 44, '&H00808080&', 0),
        S('MVP', 64, RK, 0), S('Cap', 60, Wh, 5), S('Credit', 30, Wh, 2), S('Draw', 10, Wh, 0), markStyle(S), S('Label', 46, Wh, 12, RK, 3, RK), S('Sub', 34, Wh, 10, '&H80303030&', 3, '&H80303030&')]
    : st.lay === 'post'
    ? [S('Title', 86, K, 0), S('Name', 46, K, 0), S('Cap', 62, Y, 5), S('NoteName', 36, '&H00AAAAAA&', 0), S('Note', 50, '&H00222222&', 0, K, 1, K, 0), S('Credit', 30, '&H00888888&', 0), S('Draw', 10, Wh, 0), markStyle(S)]
    : st.lay === 'rank'
      ? [S('Title', 110, Wh, 6), S('Rank', 62, Wh, 5), S('Cap', 60, Wh, 5), S('Credit', 30, Wh, 2), S('Draw', 10, Wh, 0), markStyle(S)]
      : [S('Title', 84, Wh, 7), S('Cap', st.explain ? 70 : 60, st.explain ? Wh : Y, 6), S('Word', 104, Wh, 9, '&H00FF6B1E&'),
        S('Label', 50, Wh, 14, R, 3, R), S('Sub', 36, Wh, 12, '&H80303030&', 3, '&H80303030&'), S('Pop', 230, Wh, 12), S('PopSub', 62, Wh, 7),
        S('Badge', 44, K, 10, Y, 3, Y), S('Mark', 34, '&H40FFFFFF&', 2, '&H80000000&'), S('Credit', 28, '&H40FFFFFF&', 2), S('Draw', 10, Wh, 0), markStyle(S),
        S('Stamp', 70, K, 14, Y, 3, Y), S('CapN', 104, Wh, 9, K), ...(sk === 'neon' ? [S('CapNeon', 104, Wh, 3, K).replace(FONT, TALK_FONT)] : []), ...(sk === 'why' ? [S('CapWhy', 96, Wh, 9, K).replace(FONT, TALK_FONT)] : []), ...(sk === 'beast' ? [S('CapBeast', 116, Wh, 11, K).replace(FONT, TALK_FONT), S('BeastTag', 84, Wh, 0, K).replace(FONT, 'Impact')] : []), S('CapT', 124, Wh, 15, K), S('CapA', 50, Wh, 9, K), S('StampG', 48, Wh, 0, K, 1, K), S('CapG', 76, bgr(BRAND_C.ink), 18, Wh, 3, Wh),
        S('FTag', 40, ink, 0, K, 1, K), S('FName', 44, Wh, 4, K), S('FStamp', 92, bgr(BRAND_C.breakdown), 0, K, 1, K), S('FCard', 40, ink, 0, K, 1, K)];
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes${sk === 'talk' ? '\nYCbCr Matrix: None' : ''}\n\n[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ev.join('\n')}
`;
}

// ---------- 사진 넣기 (최종 효과 단계, E.s.pics = [{f, a, b, mode, x, y, s}] 완성 화면 초·1080x1920 좌표) ----------
// mode: card 카드(흰 폴라로이드 테두리·빨간 테이프·살짝 기울임, 아래에서 톡 올라옴, x·y = 가운데, s = 너비) · full 꽉 채우기(경기 화면 칸을 덮고 천천히 확대)
//       fit 통째로(잘리지 않게 다 보이고 뒤는 같은 사진을 흐리게 — 기사·표 캡처용) · top 위 절반(경기 화면 위쪽 반을 덮고 아래는 경기 그대로)
//       sticker 스티커(테두리 없이 그대로 — 배경 뺀 png·밈 짤용, 카드처럼 톡 올라옴)
// 밈(움직이는 짤): 편집/사진/p_*.mp4 (GIF·짧은 영상을 올리면 mp4 로 바꿔 둠) — 구간이 더 길면 되풀이, snd 면 밈 소리도 섞고 그동안 원래 소리는 작게
// 자막·제목·동그라미(ASS)보다 아래 층이라 사진이 글자를 가리지 않아요
export const PIC_MODES = ['card', 'full', 'fit', 'top', 'sticker'];
export const PIC_NAMES = { card: '카드', full: '꽉 채우기', fit: '통째로', top: '위 절반', sticker: '스티커' };
export const PIC_DIR = '편집/사진';
export function picsClean(list, d) {
  const n = (v, lo, hi, df) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : df;
  return (Array.isArray(list) ? list : []).filter(p => p && /^편집\/사진\/[\w.-]+\.(jpg|png|mp4)$/.test(String(p.f || ''))).slice(0, 12).map(p => {
    const a = r1(n(p.a, 0, Math.max(0, d - 0.3), 0)), b = r1(n(p.b, a + 0.3, d, a + 2)), vid = /\.mp4$/.test(p.f);
    return { f: String(p.f), a, b, mode: PIC_MODES.includes(p.mode) ? p.mode : 'card', x: Math.round(n(p.x, 0, W, W / 2)), y: Math.round(n(p.y, 0, H, H / 2)), s: Math.round(n(p.s, 160, 1000, 560) / 2) * 2, ...(vid ? { snd: p.snd !== false } : {}), ...(/^[\w.-]{3,60}$/.test(p.src || '') ? { src: p.src } : {}) };
  }).filter(p => p.b - p.a >= 0.3).sort((p, q) => p.a - q.a);
}
// 찾아 넣은 사진은 떠 있는 동안 맨 아래 출처 줄에 사진 출처도 같이 (api 190)
export function picCredits(credits, pics, en) {
  const P = (pics || []).filter(p => p.src); if (!P.length) return credits;
  return (credits || []).flatMap(([a, b, t]) => {
    const cut = [...new Set([a, b, ...P.flatMap(p => [p.a, p.b])])].filter(x => x >= a && x <= b).sort((x, y) => x - y);
    return cut.slice(1).map((e, i) => { const s = cut[i], on = [...new Set(P.filter(p => p.a < e && p.b > s).map(p => p.src))]; return [s, e, on.length ? `${t} · ${en ? 'Photo' : '사진'}: ${on.join(', ')}` : t]; });
  });
}
// 사진마다 -loop 입력 하나 + 그 사진 구간에만 얹는 overlay. inLab = 지금까지의 화면 라벨, idx0 = 첫 사진 입력 번호
export function picFilter(pics, lay, idx0, inLab) {
  const vx = lay.vx || 0, vw = lay.vw || W, vy = lay.vy, vh = lay.vh, ev = v => Math.round(v / 2) * 2;
  const inputs = [], chains = [], auds = []; let cur = inLab;
  pics.forEach((p, k) => {
    const dur = r1(p.b - p.a), i = idx0 + k, q = `pq${k}`, nx = `pv${k + 1}`, vid = /\.mp4$/i.test(p.file);
    if (vid) { inputs.push('-stream_loop', '-1', '-t', String(dur), '-i', p.file); if (p.snd && p.aud !== false) auds.push({ i, a: p.a, dur }); }
    else inputs.push('-loop', '1', '-framerate', '30', '-t', String(dur), '-i', p.file);
    const src = vid ? `[${i}:v]fps=30,setpts=PTS-STARTPTS,` : `[${i}:v]`;
    const tail = `format=rgba,fade=t=in:st=0:d=0.18:alpha=1,fade=t=out:st=${r1(Math.max(0, dur - 0.15))}:d=0.15:alpha=1,setpts=PTS+${p.a}/TB`;
    let x = vx, y = vy, extra = '';
    if (p.mode === 'full') chains.push(vid ? `${src}scale=${vw}:${vh}:force_original_aspect_ratio=increase,crop=${vw}:${vh},setsar=1,${tail}[${q}]` : `${src}scale=${vw * 2}:${vh * 2}:force_original_aspect_ratio=increase,crop=${vw * 2}:${vh * 2},setsar=1,zoompan=z='1+0.08*on/${Math.max(1, Math.round(dur * 30))}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=${vw}x${vh}:fps=30,${tail}[${q}]`);
    else if (p.mode === 'fit') chains.push(`${src}setsar=1,split[${q}a][${q}b]`, `[${q}a]scale=${vw}:${vh}:force_original_aspect_ratio=increase,crop=${vw}:${vh},boxblur=24:2,eq=brightness=-0.18[${q}c]`, `[${q}b]scale=${vw - 60}:${vh - 60}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2[${q}d]`, `[${q}c][${q}d]overlay=(W-w)/2:(H-h)/2,${tail}[${q}]`);
    else if (p.mode === 'top') { const hh = ev(vh / 2); chains.push(`${src}scale=${vw}:${hh}:force_original_aspect_ratio=increase,crop=${vw}:${hh},setsar=1,drawbox=x=0:y=ih-8:w=iw:h=8:color=0xD3242E:t=fill,${tail}[${q}]`); }
    else if (p.mode === 'sticker') {   // 스티커: 테두리 없이 (png 투명 그대로)
      chains.push(`${src}scale=${p.s}:1100:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,${tail}[${q}]`);
      x = `'${p.x}-w/2'`; y = `'${p.y}-h/2+60*pow(max(0,1-(t-${p.a})/0.22),2)'`; extra = ':eval=frame';
    } else {   // 카드
      const ang = (k % 2 ? 1 : -1) * 0.05;
      chains.push(`${src}scale=${p.s}:1100:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,pad=iw+28:ih+28:14:14:white,pad=iw+6:ih+6:3:3:black,format=rgba,drawbox=x=iw/2-70:y=0:w=140:h=30:color=0xD3242E@0.92:t=fill,rotate=${ang}:c=none:ow=rotw(${ang}):oh=roth(${ang}),${tail}[${q}]`);
      x = `'${p.x}-w/2'`; y = `'${p.y}-h/2+60*pow(max(0,1-(t-${p.a})/0.22),2)'`; extra = ':eval=frame';
    }
    chains.push(`[${cur}][${q}]overlay=x=${x}:y=${y}:eof_action=pass${extra}[${nx}]`);
    cur = nx;
  });
  return { inputs, chains, out: cur, auds };
}
// 밈 소리: 밈마다 그 구간에만 깔고, 그동안 원래 소리(목소리·BGM)는 35% 로 줄여요. afIn = 지금까지 소리 라벨
export function picAudio(auds, afIn, out) {
  if (!auds.length) return `;[${afIn}]anull[${out}]`;
  const duck = auds.map(m => `between(t,${m.a},${r1(m.a + m.dur)})`).join('+');
  return `;[${afIn}]volume=0.35:enable='${duck}'[pmd]` + auds.map((m, k) => `;[${m.i}:a]atrim=0:${m.dur},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:d=0.04,afade=t=out:st=${r1(Math.max(0, m.dur - 0.15))}:d=0.15,adelay=${Math.round(m.a * 1000)}:all=1[pma${k}]`).join('')
    + `;[pmd]${auds.map((m, k) => `[pma${k}]`).join('')}amix=inputs=${auds.length + 1}:duration=first:normalize=0[${out}]`;
}
// ---------- 효과음 (api 112, E.s.sfx = [{n, t, v}] 완성 화면 초) ----------
// n = 기본 소리 id(SFX_BUILTIN, ffmpeg 로 만들어 ~/Desktop/유투브/소리/효과음/.기본 에 남겨 둬요) 또는 그 폴더에 넣은 내 소리 파일 이름
export const SFX_BUILTIN = {
  pang: { name: '팡 (때리기)', d: 0.45, src: "aevalsrc='0.9*sin(2*PI*(170-220*t)*t)*exp(-10*t)+0.5*(2*random(0)-1)*exp(-40*t)':d=0.45:s=48000" },
  kwang: { name: '쾅 (큰 충격)', d: 1.2, src: "aevalsrc='0.95*sin(2*PI*(70-50*t)*t)*exp(-3.5*t)+0.55*(2*random(0)-1)*exp(-14*t)':d=1.2:s=48000" },
  boom: { name: '쿠구궁 (묵직한 충격)', d: 1.8, src: "aevalsrc='0.85*tanh(3*sin(2*PI*(38*t+14*(1-exp(-9*t))))*exp(-2.4*t))+0.6*(2*random(0)-1)*exp(-22*t)+0.16*(2*random(1)-1)*exp(-3*t)':d=1.8:s=48000,lowpass=f=5200" },
  heart: { name: '심장 소리 (두근)', d: 2.2, src: "aevalsrc='0.9*sin(2*PI*48*mod(t,1.05))*exp(-13*mod(t,1.05))+0.65*sin(2*PI*42*(mod(t,1.05)-0.27))*exp(-13*(mod(t,1.05)-0.27))*gte(mod(t,1.05),0.27)':d=2.2:s=48000" },
  whoosh: { name: '휙 (지나가기)', d: 0.45, src: 'anoisesrc=d=0.45:c=pink:a=0.9:r=48000,bandpass=f=1400:width_type=h:w=1800,volume=5,afade=t=in:st=0:d=0.2,afade=t=out:st=0.2:d=0.25' },
  ding: { name: '띵 (정답)', d: 0.9, src: "aevalsrc='0.5*sin(2*PI*1318*t)*exp(-4*t)+0.25*sin(2*PI*2637*t)*exp(-7*t)':d=0.9:s=48000" },
  boing: { name: '뾰잉 (튕김)', d: 0.6, src: "aevalsrc='0.6*sin(2*PI*(220*t+40*sin(2*PI*14*t)/(2*PI*14))*(1+1.5*t))*exp(-4*t)':d=0.6:s=48000" },
  dudung: { name: '두둥 (긴장)', d: 1.4, src: "aevalsrc='0.9*sin(2*PI*55*t)*exp(-6*t)+0.9*sin(2*PI*49*(t-0.45))*exp(-4*(t-0.45))*gte(t,0.45)':d=1.4:s=48000" },
  beep: { name: '삐- (검열)', d: 0.6, src: "aevalsrc='0.35*sin(2*PI*1000*t)':d=0.6:s=48000,afade=t=in:d=0.01,afade=t=out:st=0.57:d=0.03" },
  pop: { name: '뽁 (톡)', d: 0.2, src: "aevalsrc='0.7*sin(2*PI*(900-2400*t)*t)*exp(-28*t)':d=0.2:s=48000" },
  spring: { name: '띠요옹 (황당)', d: 0.9, src: "aevalsrc='0.45*sin(2*PI*(300*t+180*t*t)+3*sin(2*PI*9*t))*exp(-1.6*t)':d=0.9:s=48000" },
  tada: { name: '짠 (등장)', d: 1.1, src: "aevalsrc='0.22*(sin(2*PI*523*t)+sin(2*PI*659*t)+sin(2*PI*784*t)+0.6*sin(2*PI*1046*t))*exp(-2.6*t)':d=1.1:s=48000" },
  thud: { name: '쿵 (떨어지기)', d: 0.7, src: "aevalsrc='1.0*sin(2*PI*(60-30*t)*t)*exp(-7*t)+0.25*(2*random(0)-1)*exp(-30*t)':d=0.7:s=48000" },
  record: { name: '끼익 (멈춤)', d: 0.7, src: "aevalsrc='0.4*sin(2*PI*(900-1200*t)*t)*(0.6+0.4*sin(2*PI*40*t))*exp(-2*t)':d=0.7:s=48000" },
};
export const SFX_EXT = /\.(mp3|wav|m4a|aac|ogg|aif|aiff|caf)$/i;
export const sfxDir = root => path.join(root || path.join(HOME, 'Desktop/유투브'), '소리/효과음');
export function sfxList(root) {
  const dir = sfxDir(root), mine = exists(dir) ? fs.readdirSync(dir).filter(f => !f.startsWith('.') && SFX_EXT.test(f)).sort() : [];
  return [...Object.entries(SFX_BUILTIN).map(([id, x]) => ({ id, name: x.name, kind: 'builtin' })), ...mine.map(f => ({ id: f, name: f.replace(SFX_EXT, ''), kind: 'file' }))];
}
// 소리 파일 경로 (기본 소리는 처음 쓸 때 wav 로 만들어 둬요)
export async function sfxFile(root, id, ctx = {}) {
  const dir = sfxDir(root);
  if (SFX_BUILTIN[id]) { const f = path.join(dir, '.기본', `${id}.wav`); if (!exists(f)) { fs.mkdirSync(path.dirname(f), { recursive: true });
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', SFX_BUILTIN[id].src, '-t', String(SFX_BUILTIN[id].d), '-af', 'alimiter=limit=0.95', '-ac', '2', '-ar', '48000', f + '.part.wav'], ctx); fs.renameSync(f + '.part.wav', f); } return f; }
  const f = path.join(dir, path.basename(String(id || ''))); return SFX_EXT.test(f) && exists(f) ? f : null;
}
export function sfxClean(list, d, root) {
  const ok = id => !!SFX_BUILTIN[id] || (SFX_EXT.test(String(id || '')) && exists(path.join(sfxDir(root), path.basename(String(id)))));
  return (Array.isArray(list) ? list : []).filter(x => x && ok(x.n) && Number.isFinite(+x.t)).slice(0, 60)
    .map(x => ({ n: SFX_BUILTIN[x.n] ? x.n : path.basename(String(x.n)), t: r1(Math.min(Math.max(0, d - 0.1), Math.max(0, +x.t))), v: Math.round(Math.min(2, Math.max(0.1, Number.isFinite(+x.v) ? +x.v : 1)) * 100) / 100 }))
    .sort((a, b) => a.t - b.t);
}
const picsOf = async (E, d) => { const L = picsClean(E.s.pics, d).map(p => ({ ...p, file: E.p(p.f) })).filter(p => exists(p.file));
  for (const p of L) if (p.snd) p.aud = (await probe(p.file).catch(() => ({}))).hasAudio === true;
  return L; };

// X-Ray uses the same first-cut frame coordinates as the point picker.
// Step cards are timed to the action, not equal divisions of the video.
export function stepSheet(fin,plan,st,src,headerCard) {
  const en=!!st.en, d=plan.duration, events=[], fx=fin.fx||[];
  const font=CAP_FONTS[fin.capFont]?.family || (en?'Helvetica Neue':FONT);
  const clean=s=>esc(s).replace(/\[\[|\]\]|\\N/g,' ').replace(/\s+/g,' ').trim();
  const fit=(s,max)=>Math.min(max,Math.floor(932/Math.max(1,[...s].reduce((n,c)=>n+(/[가-힣]/.test(c)?.91:/[A-Z]/.test(c)?.66:.5),0))));
  const put=(a,b,name,x,y,t,opts='')=>{
    if(t && b>a) events.push(`Dialogue: 2,${ts(a)},${ts(b)},${name},,0,0,0,,{\\pos(${x},${y})${opts}}${t}`);
  };
  function card(a,b,kicker,line,focus) {
    if (headerCard) return headerCard(a,b,line,focus,kicker);
    const one=clean(line), two=clean(focus);
    const beat=Math.min(b,a+Math.min(.48,(b-a)*.32));
    put(a,b,'Small',540,227,kicker,'\\fsp4\\fad(80,40)');
    put(a,b,'Text',540,310,one,'\\fs'+fit(one,76));
    put(a,beat,'Text',540,396,two,'\\fs'+fit(two,76));
    put(beat,b,'Highlight',540,396,two,'\\fs'+fit(two,76));
  }
  const labels=fx.filter(x=>x[2]?.type==='label' && x[2].k && x[2].s).sort((a,b)=>a[0]-b[0]).slice(0,4);
  const end=d>10 && labels.length && labels.at(-1)[0]<d-3.3 ? d-2 : d;
  // 김대리 스튜디오 제목판(headerCard)이면 위 칸은 처음부터 끝까지 위 제목 두 줄 그대로 (자막 편집기 미리보기와 같게, 12/24 Daniel: 자막 단계에서 위 칸이 바뀌면 헷갈림)
  if (headerCard) card(0,d,'',fin.frame?.l1,fin.frame?.l2);
  else {
    card(0,labels[0]?.[0]??d,'',fin.frame?.l1,fin.frame?.l2);
    labels.forEach(([a,,f],i)=>{
      const b=labels[i+1]?.[0]??end;
      const sci=f.why && f.key && !(!en && /^[a-z_\s-]+$/i.test(f.key));   // 한국어 영상에서 key 가 "result" 같은 영어 꼬리표면 기술 원리 칸을 안 그려요 (편집 메모가 화면에 찍히던 것)
      const t=sci && b-a>=2.5 ? a+(b-a)*.55 : b;
      card(a,t,en?'STEP '+(i+1):(i+1)+'단계',f.k,f.s);
      if(t<b) card(t,b,en?'SCIENCE':'기술 원리',f.why,f.key);
    });
    if(end<d) card(end,d,en?'YOUR TURN':'직접 해보기',en?'Which step':'어느 단계를',en?'did you miss?':'놓쳤나요?');
  }
  const xy=vxy(src,LAY.mat,plan);
  // 동그라미 편집기에서 고친 동그라미(px·py)와 하이라이트는 편집기에 보이는 모양 그대로 그려요. x·y 만 보던 때는 고친 동그라미가 통째로 빠졌어요 (api 167)
  const mine=f=>f && f.type==='ring' && (hasPx(f) || f.look==='spot');
  const addMark=(a,b,layer,name,text)=>events.push(`Dialogue: ${layer},${ts(a)},${ts(b)},${name},,0,0,0,,${text}`);
  for(const [a,b,f] of fx) if(mine(f) && (hasPx(f) || areaOf(f).length || Number.isFinite(f.x) && Number.isFinite(f.y))){
    const [x,y]=hasPx(f) || Number.isFinite(f.x) ? ringAt(f,xy,a) : [W/2,LAY.mat.vy+LAY.mat.vh/2];
    markDraw(addMark,a,b,f,x,y,LAY.mat,'&H0040D8FF&',false);
  }
  for(const [a,b,f] of fx) if(f.type==='ring' && !mine(f) && Number.isFinite(f.x) && Number.isFinite(f.y)){
    const [x,y]=xy(f.x,f.y,65,a), side=x>540?-1:1;
    const dx=side*120, dy=y<730?133:-133;
    put(Math.max(0,a-.08),b,'Mark',x-34,y-34,'m 0 34 b 0 -11 68 -11 68 34 b 68 79 0 79 0 34','\\an7\\p1\\1a&HFF&\\bord4\\3c&HFFFFFF&');
    put(Math.max(0,a-.08),b,'Mark',0,0,`m ${x} ${y-15} l ${x+3} ${y-15} ${x+3} ${y+15} ${x} ${y+15} m ${x-15} ${y} l ${x+15} ${y} ${x+15} ${y+3} ${x-15} ${y+3}`,'\\an7\\p1');
    const note=clean(f.t);
    if(note){
      let dots='';
      for(let i=4;i<11;i++){
        const u=Math.round(x+dx*i/13),v=Math.round(y+dy*i/13);
        dots+=`m ${u} ${v} l ${u+4} ${v} ${u+4} ${v+4} ${u} ${v+4} `;
      }
      put(Math.max(0,a-.08),b,'Mark',0,0,dots,'\\an7\\p1');
      put(Math.max(0,a-.08),b,'Note',Math.max(245,Math.min(835,x+dx)),y+dy,note,'\\fs'+Math.round(fit(note,100)*.46));
    }
  }
  for(const [a,b,t,alt,m] of [...(fin.captions||[]),...(fin.mine||[])]){
    const line=clean(t);
    put(a,b,'Text',540,m?.pos==='mid'?960:1550,esc(t).replace(/\[\[(.+?)\]\]/g,'{\\c&H40D8FF&}$1{\\r}'),'\\fs'+fit(line,61)+'\\bord3');
    if(alt) put(a,b,'Small',540,1630,clean(alt));
  }
  for(const [a,b,t] of fin.credits||[]) put(a,b,'Small',540,1810,clean(t),'\\fs28');
  const style=(n,size,c,outline=0,box=1,oc='101010')=>`Style: ${n},${font},${size},&H00${c},&H000000FF,&H00${oc},&H00${oc},-1,0,0,0,100,100,0,0,${box},${outline},0,5,0,0,0,1`;
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${[style('Text',74,'FFFFFF'),style('Highlight',74,'101010',6,3,'40D8FF'),style('Small',34,'B9B9B9'),style('Note',44,'40D8FF',3),style('Mark',20,'FFFFFF'),style('Draw',20,'FFFFFF'),style('MarkT',66,'FFFFFF',6)].join('\n')}
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}\n`;
}

function xraySheet(fin, duration, mode, points = [], tag = '') {
  const font = CAP_FONTS[fin.capFont]?.family || 'Anton';
  const events = [], green = '{\\c&H85FA49&}';
  const add = (a,b,x,y,text,style='',layer=2) => events.push(`Dialogue: ${layer},${ts(a)},${ts(b)},A,,0,0,0,,{\\pos(${x},${y})${style}}${text}`);
  const text = s => esc(s).replace(/\\N/g,' ').replace(/\[\[|\]\]/g,'').trim();
  const small = (a,b,y,t,size=48) => add(a,b,540,y,t,`\\fnHelvetica Neue\\b1\\fs${Math.min(size,Math.floor(1650/Math.max(1,t.length)))}\\fad(70,60)`);
  const title = (a,b,s) => {
    const words = text(s).toUpperCase().split(/\s+/), last=words.pop();
    add(a,b,540,267,[...words,green+last].join(' '),`\\fs${Math.min(223,Math.floor(1700/Math.max(1,text(s).length)))}\\fad(65,45)\\fscy85\\t(0,170,\\fscy100)`);
  };
  const poly = (a,b,pts) => add(a,b,0,0,'m '+pts.map(p=>p.map(Math.round).join(' ')).join(' l '),'\\an7\\p1\\c&H85FA49&\\fad(90,0)',1);
  poly(0,duration,[[50,67],[104,67],[89,103],[35,103]]);
  add(0,duration,122,85,'ASIAN WRESTLING FILM','\\an4\\fnHelvetica Neue\\b1\\fs34\\fsp1');
  add(0,duration,1025,85,green+'TAPE STUDY','\\an6\\fnHelvetica Neue\\b1\\fs32');
  const credit = text(fin.credits?.[0]?.[2] || '');
  small(0,duration,1812,[text(fin.frame?.l1),credit && 'Footage: '+credit].filter(Boolean).join('   /   '),31);
  add(0,duration,54,1756,'m 0 0 l 972 0 972 5 0 5',`\\an7\\p1\\c&H85FA49&\\fscx0\\t(0,${Math.round(duration*1000)},1,\\fscx100)`);
  if (!mode) {
    title(0,duration,fin.frame?.l2 || 'WATCH CLOSELY.');
    for (const [a,b,t,,meta] of [...(fin.captions||[]),...(fin.mine||[])]) {
      const line = text(t), c = CAP_STYLES[fin.capStyle]?.cap;
      const size = Math.min(c?.size || 74,Math.floor(1830/Math.max(1,line.length)));
      const box = c?.box ? `\\3c${bgr(c.box)}\\bord13` : '';
      add(a,b,540,meta?.pos==='mid'?955:meta?.pos==='top'?400:1595,esc(t).replace(/\[\[(.+?)\]\]/g,green+'$1{\\r}'),`\\fs${size}\\fad(60,50)\\c${bgr(c?.c || 'F4F1EA')}${box}`);
    }
  } else {
    title(0,2,'WATCH CLOSELY.'); small(0,2,1600,'0.5×   /   SLOW MOTION');
    title(2,4.8,tag || 'THE KEY FRAME.');
    small(2,4.8,1600,points.length===3?'Watch the three points.':'Watch the position.');
    title(4.8,duration,'THE REPLAY.'); small(4.8,duration,1600,'Back at full speed.');
    points.forEach(([x,y],i)=>{
      const a=2.12+i*.16;
      if(points.length===3){
        const [u,v]=points[(i+1)%3],k=Math.atan2(v-y,u-x),dx=5*Math.sin(k),dy=5*Math.cos(k);
        poly(a,4.8,[[x-dx,y+dy],[u-dx,v+dy],[u+dx,v-dy],[x+dx,y-dy]]);
      }
      const r=points.length===1?95:17;
      add(a,4.8,x-r,y-r,'m '+Array.from({length:48},(_,j)=>[Math.round(r+r*Math.cos(j*Math.PI/24)),Math.round(r+r*Math.sin(j*Math.PI/24))].join(' ')).join(' l '),
        '\\an7\\p1\\fad(100,0)\\c&H85FA49&'+(points.length===1?'\\1a&HFF&\\3c&H85FA49&\\bord7':'\\bord5'));
    });
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: A,${font},90,&H00EBF1F4,&H000000FF,&H00111111,&H00111111,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}\n`;
}

async function xrayReplay(E,ctx,fin,plan,src,base,main,out) {
  const ring = fin.fx?.find(r=>r[2]?.type==='ring'), d=plan.duration;
  const manual=E.s.xray?.t<d ? E.s.xray : null;
  const t=Math.max(0,Math.min(d-.067,manual?.t ?? ring?.[0] ?? d*.5));
  const pts=manual ? manual.points.map(([x,y])=>[x*W,y*H]) :
    ring && Number.isFinite(ring[2].x) && Number.isFinite(ring[2].y) ? [vxy(src,LAY.mat,plan)(ring[2].x,ring[2].y,40,t)] : [];
  const start=Math.max(0,Math.min(t-2,d-3.6)), len=Math.min(3.6,d);
  const file=E.p('편집/XRay.ass'), q=s=>s.replace(/'/g,"\\'").replace(/:/g,'\\:');
  fs.writeFileSync(file,xraySheet(fin,4.8+len,true,pts,manual?.label || (!manual && ring?.[2]?.t)));
  const graph=[
    '[0:v]setsar=1,fps=30[main]',
    '[1:v]fps=30,eq=contrast=1.11:saturation=.84,split=3[s][f][r]',
    `[s]trim=start=${Math.max(0,t-1-start)}:end=${Math.max(.034,t-start)},setpts=2*(PTS-STARTPTS),fps=30,tpad=stop_mode=clone:stop_duration=2,trim=end_frame=60[slow]`,
    `[f]trim=start_frame=${Math.round((t-start)*30)},setpts=PTS-STARTPTS,trim=end_frame=1,hue=s=.16,eq=brightness=-.14,tpad=stop_mode=clone:stop_duration=2.8,trim=end_frame=84[still]`,
    `[r]trim=duration=${len},setpts=PTS-STARTPTS[replay]`,
    `[slow][still][replay]concat=n=3:v=1:a=0,setsar=1,subtitles=filename='${q(file)}':fontsdir='${q(captionFontDir(E))}'[extra]`,
    '[main][extra]concat=n=2:v=1:a=0,fps=30[v]',
    `[1:a]atrim=duration=${len},asetpts=PTS-STARTPTS,adelay=4800:all=1[arena]`,
    "aevalsrc='0.42*sin(2*PI*60*t)*exp(-10*t)':s=48000:d=0.4,asplit=2[b1][b2]",
    '[b1]adelay=2000:all=1[hit]','[b2]adelay=4800:all=1[go]',
    '[arena][hit][go]amix=inputs=3:duration=first:normalize=0[tail]',
    '[0:a][tail]concat=n=2:v=0:a=1[a]'
  ];
  await ff(['-i',main,'-ss',String(start),'-t',String(len),'-i',E.p(base),'-filter_complex',graph.join(';'),'-map','[v]','-map','[a]','-c:v','libx264','-preset','veryfast','-crf','18','-c:a','aac','-movflags','+faststart',out],ctx);
}

export async function render(E, ctx, st, plan, fin, outRel) {
  if (st.skin === 'toplist') fin = topCards({ ...fin }, plan);   // TOP 5 양식: 순위 카드 멈춤이 빠졌으면(동그라미만 고친 경우 등) 다시 붙여요
  const info = source(E), lay = layOf(st);
  let base = '편집/AI1차컷.mp4';
  if (lay !== LAY.mat) {   // 다른 틀: 같은 컷을 그 틀로 다시 그려요 (컷이 바뀌었을 때만)
    base = layBase(st);
    const t = f => { try { return fs.statSync(E.p(f)).mtimeMs; } catch { return 0; } };
    if (t(base) < t('편집/AI컷.json')) await renderCut(E, ctx, info, lay, base);
  }
  {   // 바탕 컷 파일이 계획보다 짧으면(중간에 끊긴 파일) 다시 그려요: 짧은 컷 위에 긴 계획을 얹으면 ffmpeg 가 메모리를 끝없이 잡아 맥이 강제로 꺼요
    const bd = (await probe(E.p(base), ctx)).duration || 0;
    if (bd && bd < plan.duration - 1) { ctx.log(`1차 컷 파일이 ${r1(bd)}초로 짧아요 (계획 ${r1(plan.duration)}초) · 다시 그려요…`); await renderCut(E, ctx, info, lay, base); }
  }
  let BS = null; if (st.skin === 'beast') { plan = fillHits(plan, info.file, FFMPEG); if (plan.found) ctx.log(`BEAST 꽂히는 순간 ${plan.found}곳을 화면 움직임으로 찾았어요`); BS = beastScore(plan); }
  const NS = st.skin === 'neon' ? neonScore(plan, fin.captions) : null, WS = st.skin === 'why' ? whyScore(plan, fin.captions) : null;
  const pr = await probe(info.file, ctx), ar = srcArea(plan), src = ar ? { w: pr.width || 1920, h: Math.round((pr.height || 1080) * (ar[1] - ar[0])), cb: 0 } : { w: pr.width || 1920, h: pr.height || 1080, cb: Math.min(0.25, Math.max(0, +plan.crop_bottom || 0)) };
  const root = E.homeRoot || path.join(HOME, 'Desktop/유투브'), logoPath = brandFile(root, st.logo, st.logoAlt), logo = st.lay === 'post' && !!logoPath;
  // 워터마크: 채널 애셋 PNG(배너 MAT/STORY + 빨간 막대)가 있으면 그림으로, 없으면 예전처럼 글자로
  // 채널 마스코트(빨간 원 캐릭터)가 있으면 그걸 오른쪽 아래 고정으로, 없으면 MAT/STORY 마크
  // NO WAY 풀스크린도 mat 틀처럼 오른쪽 아래 마스코트(+@핸들 띠), REACTS 노트는 말풍선 옆에 캐릭터만
  const matLike = lay === LAY.mat || lay === LAY.band;
  const mascotPath = !st.stepsMode && !st.xray && (matLike || NW[st.skin] || st.skin === 'toplist') && !logo ? brandFile(root, st.brand?.corner, st.brand?.mascot) : null;
  const markPath = !st.stepsMode && !st.xray && matLike && !logo ? (mascotPath || brandFile(root, st.brand?.mark)) : mascotPath;
  const cutoutPath = st.skin === 'reacts' ? brandFile(root, st.brand?.cutout, '브랜드/matstory_mascot_cutout.png', st.brand?.mascot) : null;
  // 시리즈 번호: 인트로를 이 틀의 시리즈로 골랐을 때만 꼬리표에 #N
  const serNo = normalizeBrandStyle(E.s.brandStyle).intro === st.skin ? normalizeSeriesNo(E.s.seriesNo) : 0;
  const korean = koShort(E.s) && !st.en;
  if(korean) st={...st,mobileKo:true};
  const studio = korean && matLike && E.s.subsOpt?.kimHeader !== false &&
    ['yt-wrestling','yt-wrestling-kr'].includes(E.s.channel);
  const header = studio ? kimTitles(lay.vy, E.s.subsOpt?.kimLook, plan.duration) : null;
  const talk = lay === LAY.card;
  if (talk) fin = { ...fin, fx: [], darkSec: E.s.darkSec };   // 수다 리액션: 동그라미·멈춤·효과음 없음
  if (talk && fin.captions?.length) E.s.darkDone = +fin.darkSec || DARK_SEC;   // 이 영상에 들어간 검은 배경 길이 (작업판이 '아직 예전 길이'를 알려 줘요)
  const dark = talk ? talkDark(fin, plan).hold : 0, tailD = talk ? TALK_TAIL + dark : 0;
  const assF = E.p('편집/AI완성.ass'); fs.writeFileSync(assF, st.stepsMode ? stepSheet(fin,plan,st,src,header?.card) : st.xray ? xraySheet(fin,plan.duration,false) : chPal(E, buildAss({ ...fin, credits: picCredits(fin.credits, picsClean(E.s.pics, plan.duration), st.en) }, plan, { ...st, serNo, ...(markPath ? { watermark: null, hideMark: true } : {}) }, src)));
  const bgmDir = path.join(E.homeRoot || path.join(HOME, 'Desktop/유투브'), '소리/BGM');
  const bgm = !talk && exists(bgmDir) ? fs.readdirSync(bgmDir).filter(f => /\.(mp3|m4a|wav|aac)$/i.test(f)).sort()[0] : null;   // 수다 리액션은 말소리가 주인공이라 BGM 없음
  const d = plan.duration, q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const sub = `subtitles=filename='${q(assF)}':fontsdir='${q(captionFontDir(E))}'`, li = bgm ? 2 : 1;
  const sub2 = !st.stepsMode && !st.xray && matLike && CAP_STYLES[fin.capStyle]?.top === 'white' ? `drawbox=x=0:y=0:w=${W}:h=${lay.vy}:color=white:t=fill,${sub}` : sub;   // 흰 위 칸 자막 모양
  // 워터마크 그림 (오른쪽 끝 1050, 아래 1428 = 경기 화면 오른쪽 아래). 로고(post 틀)와는 같이 쓰이지 않아요 (워터마크는 mat 틀만)
  // 마스코트(빨간 원 뺀 캐릭터 + @MATSTORYHQ 띠, 없으면 프로필 마스코트): 270px, 경기 화면 오른쪽 아래 모서리에 반쯤 걸치게(위 1365 = 자막 바닥 1345 아래), 처음 0.45초에 아래에서 올라와요
  // 덧그림: 로고(post 틀) · 마스코트 · REACTS 캐릭터. BREAKDOWN 은 경기 화면만 흑백 (그 위 캐릭터·글자는 컬러)
  const ovs = [];
  if (logo) ovs.push({ f: logoPath, pre: 'scale=110:-1,format=rgba', x: 70, y: 118 });
  if (korean && mascotPath) ovs.push({f:mascotPath, pre:'scale=176:-1,format=rgba',...(NS?{x:880,y:lay.vy+lay.vh-190}:st.skin==='beast'?{x:870,y:lay.vy+(st.band?116:200)}:{x:704,y:1352})});
  else if (mascotPath) ovs.push({ f: mascotPath, pre: `scale=${MASCOT.w}:-1,format=rgba`, x: MASCOT.x, y: `'${st.skin === 'toplist' ? TOP_MASCOT_Y : MASCOT.y}+${MASCOT.rise}*pow(max(0,1-t/0.45),2)':eval=frame` });
  else if (markPath) ovs.push({ f: markPath, pre: 'format=rgba,colorchannelmixer=aa=0.92', x: korean ? 704 : 908, y: st.skin === 'beast' ? lay.vy + (st.band ? 116 : 200) : 1326 });
  if (cutoutPath) ovs.push({ f: cutoutPath, pre: 'scale=250:-1,format=rgba', x: W - 250 - 40, y: `'1395+150*pow(max(0,1-t/0.45),2)':eval=frame` });
  let subs={};
  if(korean && outRel==='편집/AI완성.mp4')try{subs=readJson(E.p('편집/AI자막.json'));}catch{}
  const beat=shortBeat(fin,d,subs.ai||[]);
  if (talk || !korean || subs.opt?.nobottom || E.s.brandText?.outro?.cta) beat.cta=null;
  if (korean && !talk && outRel==='편집/AI완성.mp4') {
    // Preserve authored positions. Keep the default lower caption above the corner mark.
    const safe=fs.readFileSync(assF,'utf8').split('\n').map(line=>
      !fin.captions?.some(c=>c[4]?.pos) && /^Dialogue: \d+,[^,]+,[^,]+,Cap[^,]*,/.test(line)
      ? line.replace(/\\pos\(540,(1[3-8]\d\d)\)/g,'\\pos(485,1260)') : line).join('\n');
    fs.writeFileSync(assF,safe);
    if (!studio && beat.cta!=null && /Style: Cap,/.test(safe)) {
      if (st.skin !== 'beast' && !NS && !WS) fs.appendFileSync(assF,`\nDialogue: 6,${ts(beat.cta)},${ts(beat.cta+1.85)},Cap,,0,0,0,,{\\an8\\pos(480,520)\\fs40\\fad(100,140)}다음 편도 함께 보려면 구독\n`);   // BEAST: 들어 올리는 순간에 구독 글이 끼면 몰입이 깨져요
    }
  }
  if (studio) {
    const clip = await kimClip(root, ctx, header.cut ? 'kim-cut.png' : 'kim-poses.png');
    const pose=await poseTrack(E,ctx,E.p(base),d,beat,subs.speech||[],header.pose);
    if (beat.cta!=null) {
      header.invite(beat.cta,st.stepsMode);
      ctx.log('첫 분석 직후 구독 문구 · '+r1(beat.cta)+'초');
    }
    if (!st.stepsMode) header.card(0,d,fin.frame?.l1,fin.frame?.l2);
    const titleFile = E.p('편집/김대리상단.ass');
    fs.writeFileSync(titleFile,header.sheet());
    const backFile = E.p('편집/김대리바탕.ass');
    if (header.cut) fs.writeFileSync(backFile,header.backSheet());
    ovs.push({ f:clip, loop:false, x:0, y:0, pre:header.filter({ pose:q(pose), frontF:q(titleFile), backF:q(backFile) }) });
    ctx.log('김대리 스튜디오 · 제목판 ' + KIM_LOOKS[kimLookOf(E.s.subsOpt?.kimLook)].name);
  }
  // 순서: 원본 박힌 자막 제거 → 흑백 → 사진·밈 → 글자·동그라미(ASS) → 덧그림 (우리 자막은 깨끗하게 위에 올라가요)
  const GR = st.gray ? [] : (E.s.grays || []).map(g => [Math.max(0, +g[0]), Math.min(d, +g[1])]).filter(g => g[1] - g[0] >= 0.1);
  const luma = st.skin === 'beast' || NS ? sourceLuma(plan, info.file, FFMPEG) : null, look = NS ? neonGrade(luma) : st.skin === 'beast' ? beastGrade(luma) : st.grade; if (!NS && look !== st.grade) ctx.log(`원본이 어두워서(밝기 ${Math.round(luma)}) 선수가 보이게 밝혀요`);
  const grade = look ? look + ',' : '', pre = [];
  let vIn = '[0:v]';
  const sc = subCleanActive(E.s.subClean, lay);
  if (sc) {
    if (sc.mode === 'auto' && sc.boxes.some(b => b.kind === 'auto')) {
      try {
        const { frames, SW, SH } = await sampleViewportFrames(E.p(base), lay, 8, ctx);
        sc.boxes = analyzeBoxesOnFrames(frames, SW, SH, sc.boxes, lay);
        if (E.s.subClean && Array.isArray(E.s.subClean.boxes)) E.s.subClean.boxes = sc.boxes;
      } catch (e) { if (e instanceof StopError) throw e; }
    }
    const sf = subCleanFilter(vIn, 'sc_out', W, H, sc.boxes, sc.mode, lay);
    if (sf.chains.length) {
      pre.push(...sf.chains);
      vIn = sf.out;
      ctx.log(`원본 박힌 자막 제거 (${SUBCLEAN_NAMES[sc.mode] || sc.mode} · ${sc.boxes.length}곳)`);
    }
  }
  let g0 = `${vIn}${st.gray ? 'hue=s=0,' : ''}${grade}`;
  if (GR.length) {
    const vx = lay.vx || 0, vw = lay.vw || W, en = GR.map(g => `between(t,${r1(g[0])},${r1(g[1])})`).join('+');
    const keep = (fin.fx || []).filter(x => x && x[2] && x[2].look === 'spot' && areaOf(x[2]).length);
    pre.push(`${vIn}${grade}split=${keep.length ? 3 : 2}[gs0][gs1]${keep.length ? '[gc]' : ''}`, `[gs1]crop=${vw}:${lay.vh}:${vx}:${lay.vy},hue=s=0[gg]`, `[gs0][gg]overlay=${vx}:${lay.vy}:enable='${en}'[${keep.length ? 'gb' : 'g0'}]`);
    if (keep.length) {   // 하이라이트 모양대로 흰 마스크 → 그 자리만 원래 컬러를 덮어요
      const maskF = E.p('편집/AI흑백마스크.ass');
      fs.writeFileSync(maskF, chPal(E, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: M,${FONT},10,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H00000000&,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`
        + keep.map(([a, b, f]) => `Dialogue: 0,${ts(+a)},${ts(+b)},M,,0,0,0,,{\\an7\\pos(0,0)\\bord0\\shad0\\blur10\\p1}${areaOf(f).map(p => polyPath(p, 1)).join(' ')}`).join('\n') + '\n'));
      pre.push(`color=c=black:s=${W}x${H}:r=30:d=${r1(d + 0.5)},subtitles=filename='${q(maskF)}',format=gray[gm]`, `[gc][gm]alphamerge[gk]`, `[gb][gk]overlay=0:0:shortest=1[g0]`);
    }
    g0 = '[g0]';
    ctx.log(`흑백 장면 ${GR.map(g => `${r1(g[0])}~${r1(g[1])}초`).join(', ')}${keep.length ? ` · 하이라이트 ${keep.length}곳은 컬러로` : ''}`);
  }
  if (BS) { pre.push(...beastMotion(g0, 'bmv', lay, BS)); g0 = '[bmv]'; ctx.log(`BEAST 꽂히는 순간 ${BS.hits.length}번: ${BS.hits.map(h => h.t + '초' + (h === BS.main ? '(가장 큰 것)' : '')).join(', ')}`); }
  if (NS) { pre.push(...neonMotion(g0, 'nmv', lay, NS)); g0 = '[nmv]'; ctx.log(`네온 이름판 ${NS.hits.length}번: ${NS.hits.map(h => h.t + '초').join(', ')}`); }
  if (WS) { pre.push(...whyMotion(g0, 'wmv', WS)); g0 = '[wmv]'; ctx.log(`왜? 해설: 장면 넘김 ${WS.cuts.length}번${WS.punch == null ? '' : ` · 마지막 한 방 ${WS.punch}초`}`); }
  // 사진 넣기: 경기 화면 위·글자(ASS) 아래. 입력 번호는 덧그림 다음
  const PICS = await picsOf(E, d), pf = picFilter(PICS, lay, li + ovs.length, 'pv0');
  if (PICS.length) ctx.log(`사진·밈 ${PICS.length}개: ${PICS.map(p => `${r1(p.a)}~${r1(p.b)}초 ${/\.mp4$/.test(p.f) ? '밈 ' : ''}${PIC_NAMES[p.mode]}${p.snd && p.aud ? '+소리' : ''}`).join(', ')}`);
  // 수다 리액션 웃음 꼬리: 본편을 d 초로 맞춘 뒤 이어 붙이고 그 위에 글자(ASS)를 얹어요. 꼬리 바탕(tl)은 입력 번호를 아는 아래에서 만들어요
  const vSrc = PICS.length ? `[${pf.out}]` : g0;
  const vfs = [...pre, ...(PICS.length ? [`${g0}null[pv0]`, ...pf.chains] : []), ...(talk ? [`${vSrc}trim=0:${d},setpts=PTS-STARTPTS,fps=30,setsar=1,format=yuv420p[tm]`, `[tm][tv]concat=n=2:v=1:a=0,${sub2}[${ovs.length ? 'vs' : 'vo'}]`] : [`${vSrc}${sub2}[${ovs.length ? 'vs' : 'vo'}]`])];
  ovs.forEach((o, k) => vfs.push(`[${li + k}:v]${o.pre}[o${k}]`, `[${k ? 'c' + (k - 1) : 'vs'}][o${k}]overlay=x=${o.x}:y=${o.y}[${k === ovs.length - 1 ? 'vo' : 'c' + k}]`));
  const vf = vfs.join(';');
  // BGM 도 슬로우 구간에서는 꺼요
  // BEAST: 슬로우가 터지는 순간이라 음악을 끄지 않고, 대신 바로 앞 집중 구간에서 꺼요
  const slowOff = BS ? [BS.lock, BS.gap, BS.still].filter(Boolean).map(z => `volume=0:enable='between(t,${z.a},${z.b})'`).join(',') : plan.cuts.filter(c => (+c.speed || 1) < 1 && c.out).map(c => `volume=0:enable='between(t,${c.out[0]},${c.out[1]})'`).join(',');
  const af0 = bgm ? `;[1:a]volume=${E.s.resub ? 0.1 : 0.22},atrim=0:${d},${slowOff ? slowOff + ',' : ''}afade=t=out:st=${Math.max(0, d - 1.5)}:d=1.5[b];[0:a][b]amix=inputs=2:duration=first:normalize=0[${pf.auds.length ? 'am' : 'ao'}]` : pf.auds.length ? '' : ';[0:a]anull[ao]';
  let af = af0 + (pf.auds.length ? picAudio(pf.auds, bgm ? 'am' : '0:a', 'ao') : '');
  if (BS && beastDuck(BS)) af = af.replace('[0:a]', `[0:a]${beastDuck(BS)},`);   // 숨죽임·정적·여운: 현장 소리가 비켜요
  if (NS) af = af.replace('[0:a]', `[0:a]${neonDuck(NS)},`);
  // 효과음: 고른 시각에 한 번씩 (다른 소리 위에 그대로 얹어요). 입력 번호는 사진·밈 다음
  const SFX = talk ? [] : sfxClean(E.s.sfx?.length ? E.s.sfx : [], d, E.homeRoot), sfxIn = [];
  if (((BS || NS)?.hits.length || WS) && !E.s.sfx?.length) {   // BEAST 전용 소리: 동작에 맞춰 만든 한 줄 (내가 효과음을 고르면 내 것만)
    const f = E.p(WS ? '편집/왜소리.wav' : NS ? '편집/네온소리.wav' : '편집/BEAST소리.wav'); writeTrack(f, WS ? whyTrack(WS, d, (fin.fx || []).filter(x => x?.[2]?.type === 'ring').map(x => +x[0]), !bgm && !E.s.beastQuiet) : NS ? neonTrack(NS, d, !bgm && !E.s.beastQuiet) : beastTrack(BS, d, !bgm && !E.s.beastQuiet)); const i = li + ovs.length + pf.inputs.filter(x => x === '-i').length; sfxIn.push('-i', f);
    af = af.replace(/\[ao\]$/, '[ax]') + `;[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[bt0];[bt0]volume=0.86[bt];[ax]volume=0.5[axv];[axv][bt]amix=inputs=2:duration=first:normalize=0,${WS ? 'acompressor=threshold=0.08:ratio=4:attack=5:release=140:makeup=3.2,afade=t=in:d=0.12,' : ''}alimiter=limit=0.7:attack=2:release=60:level=0[ao]`; ctx.log(`${WS ? '왜? 해설' : NS ? '네온' : 'BEAST'} 소리: ${bgm ? '효과음만 (BGM 있음)' : WS ? '넘김·딸깍·쿵을 장면에 맞춰 만들었어요' : '북·저음·정적까지 동작에 맞춰 만들었어요'}`);
  }
  if (SFX.length) {
    const i0 = li + ovs.length + pf.inputs.filter(x => x === '-i').length, lab = []; let sc = '';
    for (const [k, x] of SFX.entries()) { const f = await sfxFile(E.homeRoot, x.n, ctx); if (!f) continue; const i = i0 + sfxIn.length / 2; sfxIn.push('-i', f);
      sc += `;[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:4,asetpts=PTS-STARTPTS,volume=${x.v},adelay=${Math.round(x.t * 1000)}:all=1[sx${k}]`; lab.push(`[sx${k}]`); }
    if (lab.length) { af = af.replace(/\[ao\]$/, '[ax]') + sc + `;[ax]${lab.join('')}amix=inputs=${lab.length + 1}:duration=first:normalize=0[ao]`; ctx.log(`효과음 ${lab.length}개: ${SFX.map(x => `${r1(x.t)}초 ${(SFX_BUILTIN[x.n] || {}).name || x.n}`).join(', ')}`); }
  }
  // 목소리 (api 141): 만들어 둔 줄을 그 자막 시각에 얹고, 말하는 동안 원래 소리를 줄여요. 입력 번호는 효과음 다음
  let voIn = [];
  if (E.s.voice?.on) {
    let lines = [];
    try { lines = voiceLines(readJson(E.p('편집/AI자막.json')), fin, E.s.voice).flatMap(l => { const x = E.s.voice.lines?.[l.k]; return x && x.hash === l.hash && l.s < d && exists(E.p(x.f)) ? [{ f: E.p(x.f), s: l.s, e: Math.min(d, l.e), dur: Math.min(x.dur, d - l.s) }] : []; }); } catch {}
    if (lines.length) {
      const duck = E.s.voice.duck ?? 0.3, mx = voiceMixFilter(lines, li + ovs.length + pf.inputs.filter(x => x === '-i').length + sfxIn.length / 2, duck);
      voIn = mx.inputs; af = af.replace(/\[ao\]$/, '[vcx]') + mx.chain; ctx.log(`목소리 ${lines.length}줄 (원래 소리 ${Math.round(duck * 100)}%로 줄임)`);
    }
  }
  let tl = { inputs: [], chains: [] };
  if (talk) {
    tl = talkTail({ plan, pr, file: info.file, base: E.p(base), tail: fin.tail || plan.tail, grade, lay, dark,
      n: li + ovs.length + [...pf.inputs, ...sfxIn, ...voIn].filter(x => x === '-i').length });
    af = af.replace(/\[ao\]$/, '[mx]') + `;[mx]apad,atrim=0:${d},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[mm];${tl.audio};[mm][ta]concat=n=2:v=0:a=1[ao]`;
  }
  // 동그라미가 다 그려진 순간마다 영상을 잠깐 멈춰요 (글을 다 읽게)
  const holds = st.xray ? [] : withMoves(holdsOf(fin.fx, d, IN_D), movesFor(E, d)), holdT = holds.reduce((t, x) => t + x.h, 0);
  const passOut = holds.length || st.xray ? E.p(outRel).replace(/\.mp4$/, '_멈춤전.mp4') : E.p(outRel);
  if (holds.length) ctx.log(`멈춤 ${holds.map(x => `${x.t}초 ${x.h}초`).join(', ')} → 본편 ${r1(d + holdT)}초`);
  ctx.log(`그리는 중 (${st.name}${bgm ? ' · BGM ' + bgm : talk ? ' · BGM 없이' : ' · BGM 없음: ~/Desktop/유투브/소리/BGM 에 넣으면 깔려요'})…`);
  try {
    await ff(['-i', E.p(base), ...(bgm ? ['-stream_loop', '-1', '-i', path.join(bgmDir, bgm)] : []), ...ovs.flatMap(o => o.loop ? ['-stream_loop','-1','-i',o.f] : ['-i', o.f]), ...pf.inputs, ...sfxIn, ...voIn, ...tl.inputs, '-filter_complex', [...tl.chains, vf].join(';') + af,
      '-map', '[vo]', '-map', '[ao]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', '-t', String(r1(d + tailD)), '-movflags', '+faststart', passOut], ctx);
    if (st.xray) {
      ctx.log('X-RAY · 0.5× / freeze / replay');
      await xrayReplay(E,ctx,fin,plan,src,base,passOut,E.p(outRel));
      fs.rmSync(passOut,{force:true});
    }
    if (holds.length) { ctx.log('멈춤 붙이는 중…'); await applyHolds(passOut, holds, d, E.p(outRel), ctx, st.stepsMode ? E.p(base) : null, { base: E.p(base), L: lay, subs: sub, keep: (mascotPath || markPath) && !st.gray && !st.grade ? [690, 1320, W, lay.vy + lay.vh] : null }); fs.rmSync(passOut, { force: true }); }
  } catch (e) {
    if (e instanceof StopError) throw e;
    throw new StepError(/No such filter: 'subtitles'|Filter not found/.test(e.err || '') ? 'ffmpeg 에 자막 기능(libass)이 없어요.' : 'ffmpeg 오류: ' + (lastLines(e.err) || `${e.message} (오류 글 없이 꺼졌어요: 맥이 메모리 부족 등으로 강제로 끈 것일 수 있어요. 다시 눌러 주세요)`));
  }
  await drawMots(E, ctx, outRel, d, holds);
  ctx.log('완성: ' + outRel);
}

// ---------- 6. 인트로·아웃트로: 채널 로고가 들어간 후크 클립을 만들고 본편 앞뒤에 붙여요 ----------
export const BRAND_STYLES = ['legacy', 'documentary', 'analysis', 'impact'];
// 시리즈 인트로 (기획: ~/Desktop/유투브/시리즈_기획.md). 인트로에서만 골라요 — 고르면 그 영상이 그 시리즈 몇 화가 돼요
export const SERIES = {
  breakdown: { tag: 'BREAKDOWN', color: 'D3242E', ink: 'F1EBDD', name: '🔍 기술분석', tone: '기술 하나를 풀어 주는 시리즈. 인트로는 "이 기술이 왜 통하는지" 궁금하게 만드는 질문·결과. 차분하지만 확신 있게.' },
  noway: { tag: 'NO WAY', color: 'FFD600', ink: '000000', name: '🔥 흥미', tone: '"말도 안 돼" 장면 시리즈 (괴력·변칙·일상·동물 레슬링). 인트로는 짧고 세게, 감탄·숫자·믿기 힘든 결과. 답은 숨긴다.' },
  reacts: { tag: '9-TO-5 REACTS', color: '2F6BFF', ink: 'FFFFFF', name: '😂 코믹', tone: '퇴근한 30대 직장인이 웃긴 레슬링 장면에 리액션하는 시리즈. l1 은 상황 설명(위 글), l2 는 캐릭터 말풍선에 들어갈 아재 한마디(자조·아재개그, 예: "이거 완전 나잖아"). 선수 조롱 금지, 웃음은 상황과 나 자신에게.' },
};
export function normalizeBrandStyle(value) {
  const pick = (v, extra) => BRAND_STYLES.includes(v) || (extra && SERIES[v]) ? v : 'legacy';
  return { intro: pick(value?.intro, true), outro: value?.outro === 'replay' ? 'replay' : pick(value?.outro) };
}
export const normalizeSeriesNo = v => Number.isInteger(+v) && +v > 0 && +v < 1000 ? +v : 0;
const IN_D = 2.2, OUT_D = 3.2;
// 인트로·아웃트로 틀은 하나로 고정 (만두귀 김대리 쇼츠 byA3wBmdw7I 그대로): 인트로 = 경기 동작 꽉 + 흰 줄 / 테이프 줄, 아웃트로 = 흐린 멈춤 장면 + 두 줄 + 로고·이름판 + 테이프 구독 줄 + 핸들
// 바꿀 수 있는 건 색(테이프·글자) · 멘트 · 글꼴 뿐 (E.s.brandVar)
export const BRAND_FONTS = {
  sd: { name: '산돌고딕 (기본)', family: FONT },
  dohyeon: { name: '배민 도현', family: 'BM Dohyeon' },
  nanum: { name: '나눔고딕 ExtraBold', family: 'NanumGothic ExtraBold' },
  gmarket: { name: 'G마켓 산스', family: 'Gmarket Sans TTF Bold' },
};
export const BRAND_CTA = '구독하면, 레슬링 잘해짐';
export function normalizeBrandVar(v) {
  const hex = x => { const h = String(x || '').replace('#', '').toUpperCase(); return /^[0-9A-F]{6}$/.test(h) ? h : ''; };
  return { tape: hex(v?.tape), text: hex(v?.text), font: BRAND_FONTS[v?.font] ? v.font : 'sd' };
}
// 내가 고른 인트로·아웃트로 장면 시각(초) → 영상 안에 들어가게. 안 골랐으면 인트로 0, 아웃트로 null(맨 끝)
// 인트로·아웃트로 글을 작업판에서 직접 옮긴 자리 (api 177): 글마다 {x, y = 가운데(1080x1920), s = 글자 크기, v = 세로쓰기, m = 'down' 위에서 내려오기}. 안 옮긴 글은 원래 틀 그대로
export const LAY_KEYS = ['i1', 'i2', 'o1', 'o2', 'cta'], LAY_DROP = 260;
export function normalizeBrandLay(v) {
  const n = (x, lo, hi) => Math.round(Math.min(hi, Math.max(lo, +x))), out = {};
  for (const k of LAY_KEYS) { const l = v && v[k]; if (!l || typeof l !== 'object' || ![l.x, l.y, l.s].every(x => x != null && x !== '' && Number.isFinite(+x))) continue;
    out[k] = { x: n(l.x, 0, W), y: n(l.y, 0, H), s: n(l.s, 30, 420), v: !!l.v, m: l.m === 'down' ? 'down' : 'pop' }; }
  return out;
}
export function brandAtOf(v, dur, need, none = null) {
  if (v == null || v === '' || !Number.isFinite(+v)) return none;
  const max = Math.max(0, (+dur || 0) - need); return Math.round(Math.min(Math.max(0, +v), max) * 10) / 10;
}
// 경기(sport) 쇼츠: 인트로를 본편 앞에 따로 붙이지 않고 본편 첫 IN_D 초 동작 장면 위에 훅 문장을 얹어요 (정지 카드·흰 섬광 없이, 0초 첫 프레임부터 글자가 보이게).
const introOver = st => st.kind === 'sport';
const afterWorkBrand = st => introOver(st) && st.handle === AI_STYLES['yt-mat'].handle;
const KIM_CLIP_SHA = { 'kim-poses.png': '60ceaafa4d452d6b2be4dbc0bda7d1cdb9ef5b5d389bdb02151bf5871f182bc4', 'kim-cut.png': '7ef0732ad65c469c4547465e7f557bc6595cdf2d501e80dd83705930e7224efa' };   // 스튜디오 사진 포함 · 배경 오려 낸 것(+ 12 웃는 얼굴, 13 비명)
async function kimClip(root, ctx, KIM_CLIP = 'kim-poses.png') {
  const local = brandFile(root, `브랜드/${KIM_CLIP}`) || brandFile(HERE, `../outputs/assets/${KIM_CLIP}`, KIM_CLIP);
  if (local) return local;
  try {
    const url = `https://raw.githubusercontent.com/DigitalDanie1/digitalstudio/main/outputs/assets/${KIM_CLIP}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (crypto.createHash('sha256').update(data).digest('hex') !== KIM_CLIP_SHA[KIM_CLIP]) throw new Error('파일 검증 실패');
    const cached = path.join(HERE, KIM_CLIP);
    const temp = cached + '.' + crypto.randomUUID();
    fs.writeFileSync(temp, data);
    fs.renameSync(temp, cached);
    return cached;
  } catch (error) {
    throw new StepError('김대리 스튜디오 영상을 불러오지 못했어요. ' + error.message);
  }
}
// 김대리 스튜디오 제목판 (api 150): 구도부터 다른 디자인 6개 (E.s.subsOpt.kimLook).
// tape 만 스튜디오 사진(kim-poses)을 쓰고, 나머지는 배경을 오려 낸 김대리(kim-cut)를 키우고·기울이고·늘려요
export const KIM_LOOKS = {
  tape: { name: '기본 테이프', use: '어떤 영상이든' },
  hype: { name: '개쩌는 영상', use: '한 방·KO급 장면' },
  explain: { name: '설명충', use: '기술을 하나하나 풀 때' },
  analyst: { name: '분석가', use: '왜 통했는지 파고들 때' },
  awe: { name: '경외', use: '레전드·대기록' },
  laugh: { name: '빵 터짐', use: '웃긴 장면·리액션' },
};
export const kimLookOf = v => Object.hasOwn(KIM_LOOKS, v) ? v : 'tape';
const KIM_FONTS = { gm: ['Gmarket Sans TTF Bold', 1], doh: ['BM Dohyeon', 0.95], myj: ['NanumMyeongjoExtraBold', 0.97], pen: ['Nanum Pen Script', 0.62] };   // [글꼴, G마켓 산스 대비 글자 너비 (실측)]
// 글자 너비 (글자 크기 1 기준). 상자 길이·줄 맞춤에 써요
const kimWidth = t => [...t].reduce((w, c) => w + (/[ㄱ-힝]/.test(c) ? 0.962 : c === ' ' ? 0.28 : /[.,!'’:;·|il]/.test(c) ? 0.32 : /[0-9]/.test(c) ? 0.7 : /[MW]/.test(c) ? 1.16 : /[A-Z]/.test(c) ? 0.84 : /[\x21-\x7e]/.test(c) ? 0.74 : 0.962) / 1.15, 0);
export function kimTitles(height, lookId, dur = 60) {
  const look = kimLookOf(lookId), H = height, mid = H/2, X = 42;
  const back = [], front = [];   // 김대리 뒤 · 앞
  let out = front;
  const clean = raw => esc(raw).replace(/\[\[|\]\]|\\N/g,' ').replace(/\s+/g,' ').trim();
  const put = (layer,start,end,body) => out.push(`Dialogue: ${layer},${ts(start)},${ts(end)},Header,,0,0,0,,${body}`);
  const col = (hex,n=1) => `\\${n}c&H${hex.slice(4)}${hex.slice(2,4)}${hex.slice(0,2)}&`;
  const alpha = (v,n=1) => `\\${n}a&H${Math.round(v*255).toString(16).padStart(2,'0').toUpperCase()}&`;
  const path = pts => `m ${pts.map((p,i)=>(i===1?'l ':'')+Math.round(p[0])+' '+Math.round(p[1])).join(' ')}`;
  const poly = (layer,a,b,hex,pts,tag='') => put(layer,a,b,`{\\an7\\pos(0,0)${col(hex)}\\bord0\\shad0${tag}\\p1}${path(pts)}{\\p0}`);
  const box = (x,y,w,h) => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
  const oval = (cx,cy,rx,ry,n=28) => [...Array(n)].map((_,i)=>[cx+Math.cos(i/n*2*Math.PI)*rx,cy+Math.sin(i/n*2*Math.PI)*ry]);
  const line = (x1,y1,x2,y2,w) => { const d=Math.hypot(x2-x1,y2-y1)||1, nx=(y2-y1)/d*w/2, ny=-(x2-x1)/d*w/2; return [[x1+nx,y1+ny],[x2+nx,y2+ny],[x2-nx,y2-ny],[x1-nx,y1-ny]]; };
  const size = (t,f,limit,wide) => Math.min(limit,Math.floor(wide/Math.max(1,kimWidth(t)*KIM_FONTS[f][1])));
  const span = (t,f,fs) => kimWidth(t)*KIM_FONTS[f][1]*fs;
  const text = (layer,a,b,t,f,fs,x,y,hex,tag='',an=4) => put(layer,a,b,`{\\an${an}\\pos(${Math.round(x)},${Math.round(y)})\\fn${KIM_FONTS[f][0]}\\fs${fs}${col(hex)}${tag}}${t}`);
  // 디자인마다: 바탕(scene, 영상 내내) · 작은 줄(tag) · 큰 줄(big). ys = [작은 줄 y, 큰 줄 y, 큰 줄 최대 크기]
  const D = {
    tape: {
      scene() { poly(0,0,dur,'0B1423',box(0,0,544,H)); for (let i=0;i<34;i++) poly(0,0,dur,'0B1423',box(544+i*4,0,4,H),alpha(((i+1)/35)**1.2)); },
      tag(a,b,t,y,lim) { const f=size(t,'gm',lim,546), w=span(t,'gm',f)+44, h=f*.68; poly(2,a,b,'D3242E',[[X+9,y-h],[X+w+9,y-h],[X+w,y+h],[X,y+h]]); text(3,a,b,t,'gm',f,X+26,y+f*.04,'FFFFFF'); },
      sub(a,b,t,y) { text(3,a,b,t,'gm',size(t,'gm',64,590),X,y,'FFFFFF','\\bord3\\shad5'); },
      fit: (t,lim) => size(t,'gm',lim,590), two: { cap: 84, tag: -34, mid: 14 },
      big(a,b,t,y,f) { text(3,a,b,t,'gm',f,X,y,'FFD93D','\\bord3\\shad5'); },
      invite(a,b,steps) { text(5,a,b,'다음 기술도 함께 보려면 구독','gm',31,X,steps?H-27:H-36,'FFFFFF','\\bord2\\fad(100,140)'); },
    },
    hype: {   // 불길을 등지고 선 거대한 검은 김대리, 눈만 타오름
      scene() {
        const cy = Math.round(H*.36), flick = (lo,hi,k) => { let q=''; for (let t=0;t<dur*1000;t+=900) q+=`\\t(${t+k},${t+k+380},${alpha(lo)})\\t(${t+k+380},${t+k+900},${alpha(hi)})`; return q; };
        out=back; poly(0,0,dur,'0A0101',box(0,0,1080,H)); poly(1,0,dur,'8E0B06',oval(540,cy+30,640,H*.72),'\\blur70'+alpha(.15)); poly(1,0,dur,'FF3B0A',oval(540,cy+10,350,H*.5),'\\blur50'+alpha(.25)+flick(.12,.32,0)); poly(2,0,dur,'FFB45A',oval(540,cy,215,H*.36),'\\blur38'+alpha(.3)+flick(.15,.4,200));
        for (let i=0;i<18;i++) { const q=i/18*2*Math.PI+.1, w=.02+.018*(i%3), R=900; poly(2,0,dur,'FF6A22',[[540,cy],[540+Math.cos(q-w)*R,cy+Math.sin(q-w)*R],[540+Math.cos(q+w)*R,cy+Math.sin(q+w)*R]],'\\blur8'+alpha(.8)); }
        out=front;
        for (const [x,y] of [[438,cy],[643,cy+8]]) { poly(1,0,dur,'FF2A00',oval(x,y,78,56),'\\blur24'+alpha(.35)+flick(.25,.5,0)); poly(2,0,dur,'FF7A1E',oval(x,y,46,38),'\\blur7'); poly(3,0,dur,'FFF4CF',oval(x,y,30,24),'\\blur4'); poly(2,0,dur,'FF5A14',[[x-190,y],[x,y-5],[x+190,y],[x,y+5]],'\\blur5'+alpha(.25)); }
        for (let i=0;i<34;i++) poly(4,0,dur,'0A0101',box(0,H-170+i*2.6,1080,2.8),alpha(1-(i+1)/36*.92)); poly(4,0,dur,'0A0101',box(0,H-82,1080,82),alpha(.08));
        for (let k=0;k<30;k++) { const x=(k*389)%1080, z=2+k%4, life=2.6+(k%3)*.7; for (let t=-(k*.61%life);t<dur;t+=life) { const a=Math.max(0,t), e=Math.min(dur,t+life); if (e-a>.3) put(5,a,e,`{\\an7\\move(${x},${H+10},${x+((k%7)-3)*40},-20,${Math.round((t-a)*1000)},${Math.round((t+life-a)*1000)})${col(k%3?'FF7A2A':'FFD08A')}${alpha(.15+.12*(k%4))}\\bord0\\shad0\\blur1.2\\p1}m 0 0 l ${z} 0 ${z} ${z*2} 0 ${z*2}{\\p0}`); } }
      },
      tag(a,b,t,y,lim) { out=front; text(7,a,b,t,'gm',size(t,'gm',lim-14,900),540,y,'FFB45A','\\bord4\\blur1'+col('0A0101',3),5); },
      sub(a,b,t,y) { text(7,a,b,t,'gm',size(t,'gm',52,900),540,y,'FFFFFF','\\bord4'+col('0A0101',3),5); },
      fit: (t,lim) => size(t,'gm',Math.round(lim*1.12),1010), two: { cap: 72, tag: -64, low: 6 },
      big(a,b,t,y,f) { const p=Math.max(100,Math.min(114,Math.floor(1030/span(t,'gm',f)*100))), pop=`\\fscx${p}\\fscy${p}`+'\\t(0,130,\\fscx97\\fscy97)\\t(130,210,\\fscx100\\fscy100)'; text(7,a,b,t,'gm',f,540,y,'FF3B0A',pop+'\\blur16\\bord9'+col('E0200A',3)+alpha(.35,3),5); text(8,a,b,t,'gm',f,540,y,'FFFFFF',pop+'\\bord4'+col('1A0302',3),5); },
      invite(a,b) { poly(8,a,b,'0A0101',box(300,0,480,44),alpha(.2)); text(9,a,b,'다음 기술도 함께 보려면 구독','gm',29,540,22,'FFFFFF','',5); },
      ys: k => k ? [mid+42,mid+168,86] : [H-138,H-60,96],
      kim: { pose: () => 0, chain: () => 'scale=840:-1:flags=neighbor,format=gbrap,colorchannelmixer=rr=.085:gg=.02:bb=.02', at: ['129', `${Math.round(H*.36)-414}`] },
    },
    explain: {   // 불 꺼진 강의실, 칠판에 조명 하나. 뒤에는 희미한 분필 풀이, 구석에 초록빛으로 물든 김대리
      scene() {
        out=back; const C='BFE8CF'; poly(0,0,dur,'020B07',box(0,0,1080,H)); poly(1,0,dur,'0A4A30',oval(430,mid-10,560,H*.55),'\\blur80'+alpha(.25)); poly(1,0,dur,'1F8257',oval(420,mid-20,330,H*.32),'\\blur70'+alpha(.5));
        poly(2,0,dur,'D9FFE8',[[430,-20],[570,-20],[1000,H+20],[0,H+20]],'\\blur26'+alpha(.9));
        const F=alpha(.74), ln=(...q)=>poly(3,0,dur,C,line(...q),F+'\\blur.8'), ring=(x,y,r)=>{const e=oval(x,y,r,r,30);e.forEach((p,i)=>{const n=e[(i+1)%30];if(i%3<2)poly(3,0,dur,C,line(p[0],p[1],n[0],n[1],3),F+'\\blur.8');});};
        const man=(x,y,z,l)=>{ const e=oval(x,y,15*z,15*z,16); e.forEach((p,i)=>{const n=e[(i+1)%16];ln(p[0],p[1],n[0],n[1],4);}); for (const q of l) ln(x+q[0]*z,y+q[1]*z,x+q[2]*z,y+q[3]*z,4); };
        man(196,H*.24,1.25,[[0,15,6,58],[3,28,-24,48],[3,28,28,40],[6,58,-10,96],[6,58,26,94]]); man(92,H*.24+52,1.25,[[14,6,62,18],[14,10,66,34],[8,14,-30,34],[-30,34,-22,60],[-30,34,-62,54]]); ring(196,H*.24+70,96);
        for (const q of [[300,58,410,34,4],[410,34,394,28,4],[410,34,398,48,4]]) ln(...q); text(3,0,dur,'F = m × a','pen',58,770,46,C,F+'\\frz-3'); text(3,0,dur,'중심 ↓  각도 45°','pen',46,60,H-34,C,F+'\\frz2'); ln(690,H-30,860,H-30,3); ln(690,H-30,812,H-116,3); for (let i=0;i<6;i++) { const u=i/6*.62,v=(i+1)/6*.62; ln(690+Math.cos(u)*60,H-30-Math.sin(u)*60,690+Math.cos(v)*60,H-30-Math.sin(v)*60,3); }
        out=front; for (let k=0;k<16;k++) { const x=140+(k*263)%760, life=7; for (let t=-(k*1.9%life);t<dur;t+=life) { const a=Math.max(0,t), e=Math.min(dur,t+life); if (e-a>.4) put(2,a,e,`{\\an7\\move(${x},-10,${x+30},${H+10},${Math.round((t-a)*1000)},${Math.round((t+life-a)*1000)})${col('E9FFF2')}${alpha(.55)}\\bord0\\shad0\\blur1.5\\p1}m 0 0 l 4 0 4 4 0 4{\\p0}`); } }
      },
      tag(a,b,t,y,lim) { out=front; const f=size(t,'gm',lim-14,700), w=span(t,'gm',f); text(6,a,b,t,'gm',f,420,y,'FFE27A','\\bord4\\blur1'+col('020B07',3),5); },
      sub(a,b,t,y) { text(6,a,b,t,'gm',size(t,'gm',52,730),420,y,'EFFFF5','\\bord4'+col('020B07',3),5); },
      fit: (t,lim) => size(t,'doh',Math.round(lim*1.18),740), two: { cap: 88, tag: -44, mid: 6 },
      big(a,b,t,y,f,last) { const w=Math.min(740,span(t,'doh',f)), u=y+f*.6, x=420-w/2; text(6,a,b,t,'doh',f,420,y,'8CFFC4','\\blur14\\bord7'+col('1D8A58',3)+alpha(.45,3),5); text(7,a,b,t,'doh',f,420,y,'F6FFF9','\\bord3'+col('03150D',3),5); if (last) poly(6,a,b,'FFE27A',[[x,u+2],[x+w*.5,u-3],[x+w,u],[x+w,u+5],[x+w*.5,u+4],[x,u+8]],`\\blur.8\\clip(0,0,0,${H})\\t(250,800,\\clip(0,0,1080,${H}))`); },
      invite(a,b) { poly(8,a,b,'020B07',box(180,0,480,44),alpha(.2)); text(9,a,b,'다음 기술도 함께 보려면 구독','gm',29,420,22,'FFFFFF','',5); },
      ys: k => k ? [mid-130,mid+50,86] : [mid-72,mid+26,96],
      kim: { pose: (p,m) => (p === 3 ? 3 : 2)*3+m, chain: () => 'scale=258:-1:flags=neighbor,format=gbrap,colorchannelmixer=rr=.24:rg=.18:rb=.03:gr=.30:gg=.44:gb=.08:br=.20:bg=.30:bb=.10', at: ['822', `${H-252}`] },
    },
    analyst: {   // 화면 가득 안경 클로즈업. 렌즈가 하얗게 빛나고 글씨는 아래 가운데
      scene() {
        out=front; const L=[[411,mid-62],[697,mid-50]];
        for (let i=0;i<40;i++) poly(1,0,dur,'010A10',box(0,H-172+i*2.4,1080,2.6),alpha(1-(i+1)/41)); poly(1,0,dur,'010A10',box(0,H-76,1080,76));
        for (const [cx,cy] of L) { poly(2,0,dur,'37F2FF',oval(cx,cy,92,86),'\\blur22'+alpha(.45)); poly(3,0,dur,'DDFDFF',oval(cx,cy,79,75),'\\blur1.5'); }
        const clip=`\\clip(${path(oval(...L[0],79,75))} ${path(oval(...L[1],79,75))})`;
        for (const [cx,cy] of L) { poly(4,0,dur,'8BEFFA',[[cx-90,cy+90],[cx-90,cy+20],[cx+30,cy-90],[cx+100,cy-90]],clip+alpha(.35)); }
        for (let t=.2;t<dur;t+=3.2) put(5,t,Math.min(dur,t+.7),`{\\an7\\move(-60,0,820,0)${col('FFFFFF')}\\bord0\\shad0\\blur4${clip}\\p1}m 240 0 l 330 0 210 ${H} 120 ${H}{\\p0}`);
      },
      tag(a,b,t,y,lim) { out=front; const f=size(t,'gm',lim-14,900), w=span(t,'gm',f); text(6,a,b,t,'gm',f,540,y,'37F2FF','\\bord4\\blur1'+col('010A10',3),5); for (const s of [-1,1]) poly(6,a,b,'37F2FF',box(540+s*(w/2+68)-40,y-2,80,4)); },
      sub(a,b,t,y) { text(6,a,b,t,'gm',size(t,'gm',52,900),540,y,'FFFFFF','\\bord4'+col('010A10',3),5); },
      fit: (t,lim) => size(t,'gm',lim+4,1000), two: { cap: 72, tag: -70, low: 6 },
      big(a,b,t,y,f) { text(6,a,b,t,'gm',f,540,y,'37F2FF','\\blur12\\bord5'+col('0AA5C0',3)+alpha(.5,3),5); text(7,a,b,t,'gm',f,540,y,'FFFFFF','\\bord3'+col('010A10',3),5); },
      invite(a,b) { poly(8,a,b,'010A10',box(300,0,480,44),alpha(.2)); text(9,a,b,'다음 기술도 함께 보려면 구독','gm',29,540,22,'FFFFFF','',5); },
      ys: k => k ? [mid+42,mid+168,86] : [H-132,H-58,96],
      kim: { pose: () => 0, bg: '010A10', chain: () => 'scale=1158:-1:flags=neighbor,format=gbrap,colorchannelmixer=rr=.06:rg=.08:rb=.03:gr=.16:gg=.24:gb=.08:br=.20:bg=.30:bb=.12', at: ['-16', `${mid-62-571}`] },
    },
    awe: {   // 하늘에서 쏟아지는 빛 + 초대형 금글씨 + 그 앞에 선 아주 작은 김대리
      scene() {
        out=back; poly(0,0,dur,'050302',box(0,0,1080,H)); poly(1,0,dur,'7A4A08',oval(540,mid-10,520,mid*.95),'\\blur60'+alpha(.35)); poly(1,0,dur,'FFC94A',oval(540,H-10,190,95),'\\blur34'+alpha(.15));
        for (let i=0;i<15;i++) { const q=(i-7)*.17, w=.024+.02*((i*7)%3), x=540, y=-120, R=H+520, p=v=>[x+Math.sin(v)*R,y+Math.cos(v)*R]; const lo=alpha(.80), hi=alpha(.60+.05*(i%4)); let tr=''; for (let t=0;t<dur*1000;t+=2600) tr+=`\\t(${t+(i%5)*260},${t+1300+(i%5)*260},${hi})\\t(${t+1300+(i%5)*260},${t+2600+(i%5)*260},${lo})`; poly(2,0,dur,'FFD978',[[x,y],p(q-w),p(q+w)],'\\blur9'+lo+tr); }
        out=front;
        for (let k=0;k<26;k++) { const x=(k*397)%1080, s=2+k%3, t0=-(k*1.37%6), life=6; for (let t=t0;t<dur;t+=life) { const a=Math.max(0,t), e=Math.min(dur,t+life); if (e-a>.4) put(2,a,e,`{\\an7\\move(${x},${H+10},${x+((k%5)-2)*30},-20,${Math.round((t-a)*1000)},${Math.round((t+life-a)*1000)})${col('FFE6A0')}${alpha(.25+.1*(k%4))}\\bord0\\shad0\\blur1.5\\p1}m 0 0 l ${s*2} 0 ${s*2} ${s*2} 0 ${s*2}{\\p0}`); } }
      },
      tag(a,b,t,y,lim) { out=front; text(4,a,b,t,'myj',size(t,'myj',lim-10,Math.min(880,1000-10*t.length)),540,y,'FFF1CC','\\fsp10\\fad(600,0)\\bord2\\blur1'+col('1A0F02',3),5); },
      sub(a,b,t,y) { text(4,a,b,t,'myj',size(t,'myj',56,900),540,y,'FFF1CC','\\fad(600,0)\\bord2'+col('1A0F02',3),5); },
      fit: (t,lim) => size(t,'myj',Math.round(lim*1.42),1000), two: { cap: 104, tag: 0, mid: 8 },
      big(a,b,t,y,f) { const z=`\\fscx88\\fscy88\\t(0,1400,.4,\\fscx100\\fscy100)`; text(3,a,b,t,'myj',f,540,y,'FFB52E',z+'\\blur24\\bord14'+col('E08A10',3)+alpha(.45,3)+'\\fad(900,0)',5); text(5,a,b,t,'myj',f,540,y,'FFE9A8',z+'\\bord4'+col('4A2C04',3)+'\\fad(600,0)',5); },
      invite(a,b) { text(6,a,b,'다음 기술도 함께 보려면 구독','gm',27,34,H-26,'FFF1CC','\\bord2\\fad(100,140)'); },
      ys: k => k ? [mid-160,mid+10,92] : [44,mid-30,100],
      kim: { pose: () => 0, chain: () => `scale=132:-1:flags=neighbor,format=gbrap,colorchannelmixer=rr=.62:gg=.50:bb=.36`, at: ['474', `${H-122}`] },
    },
    laugh: {   // 불 꺼진 코미디 무대: ㅋㅋㅋ 네온 간판 앞에서 웃다 우는 김대리 (분홍 한 색)
      scene() {
        const cy=Math.round(H*.38); out=back; poly(0,0,dur,'0C020C',box(0,0,1080,H)); poly(1,0,dur,'8A0F63',oval(540,cy,620,H*.6),'\\blur70'+alpha(.2)); poly(1,0,dur,'FF4FB0',oval(540,cy+10,230,H*.36),'\\blur46'+alpha(.4));
        const neon=(x,t,fs,rot,k)=>{ let fl=''; for (let q=0;q<dur*1000;q+=2400) fl+=`\\t(${q+k},${q+k+40},${alpha(.75)}${alpha(.75,3)})\\t(${q+k+90},${q+k+130},${alpha(0)}${alpha(0,3)})`;
          text(2,0,dur,t,'doh',fs,x,cy,'FF2E9A',`\\frz${rot}\\blur16\\bord8${col('FF2E9A',3)}${fl}`,5); text(3,0,dur,t,'doh',fs,x,cy,'FFD9EF',`\\frz${rot}\\blur1.2\\bord3${col('FF4FB0',3)}${fl}`,5); };
        neon(162,'ㅋㅋㅋ',128,7,300); neon(918,'ㅋㅋㅋ',128,-7,1500);
        out=front; for (let i=0;i<34;i++) poly(4,0,dur,'0C020C',box(0,H-170+i*2.6,1080,2.8),alpha(1-(i+1)/36*.94)); poly(4,0,dur,'0C020C',box(0,H-82,1080,82),alpha(.06));
      },
      tag(a,b,t,y,lim) { out=front; text(7,a,b,t,'gm',size(t,'gm',lim-14,900),540,y,'FF9AD2','\\bord4\\blur1'+col('0C020C',3),5); },
      sub(a,b,t,y) { text(7,a,b,t,'gm',size(t,'gm',52,900),540,y,'FFFFFF','\\bord4'+col('0C020C',3),5); },
      fit: (t,lim) => size(t,'doh',Math.round(lim*1.16),1010), two: { cap: 76, tag: -64, low: 6 },
      big(a,b,t,y,f) { let w=''; for (let q=0;q<(b-a)*1000;q+=900) w+=`\\t(${q},${q+450},\\frz1.2)\\t(${q+450},${q+900},\\frz-1.2)`; text(7,a,b,t,'doh',f,540,y,'FF4FB0','\\frz-1.2\\blur14\\bord8'+col('FF2E9A',3)+alpha(.4,3)+w,5); text(8,a,b,t,'doh',f,540,y,'FFFFFF','\\frz-1.2\\bord4'+col('1C0418',3)+w,5); },
      invite(a,b) { poly(8,a,b,'0C020C',box(300,0,480,44),alpha(.2)); text(9,a,b,'다음 기술도 함께 보려면 구독','gm',29,540,22,'FFFFFF','',5); },
      ys: k => k ? [mid+42,mid+168,86] : [H-138,H-60,96],
      kim: { pose: () => 12, bg: '0C020C', chain: () => 'scale=410:-1:flags=neighbor,format=gbrap,colorchannelmixer=rr=.44:rg=.28:rb=.06:gr=.05:gg=.13:gb=.06:br=.26:bg=.22:bb=.16', at: ['335', `${Math.round(H*.38)-240}+5*abs(sin(9*t))`] },
    },
  }[look];
  D.scene();
  // 큰 줄이 길면 띄어쓰기에서 두 줄로 나눠요. 한 줄로 줄이는 것보다 글자가 25% 넘게 커질 때만
  const layBig = (t, lim) => {
    const f1 = D.fit(t, lim), w = t.split(' '); let best = null;
    for (let i=1;i<w.length;i++) { const p=[w.slice(0,i).join(' '),w.slice(i).join(' ')], m=Math.max(...p.map(kimWidth)); if (!best || m < best.m) best={p,m}; }
    if (best) { const f=Math.min(D.two.cap,...best.p.map(x=>D.fit(x,lim))); if (f > f1*1.25) return { lines: best.p, f }; }
    return { lines: [t], f: f1 };
  };
  const drawBig = (a,b,t,y,L) => {
    if (L.lines.length < 2) return D.big(a,b,t,y,L.f,true);
    const g=L.f*1.06, y0 = D.two.low != null ? y+D.two.low-g : y+D.two.mid-g/2;
    L.lines.forEach((x,i) => D.big(a,b,x,y0+g*i,L.f,i===1));
  };
  function card(a,b,first,second,kicker) {
    if (b <= a) return;
    out = front;
    const one = clean(first), two = clean(second), k = clean(kicker), y = D.ys ? D.ys(!!k) : k ? [mid-100,mid+62,84] : [mid-68,mid+34,100];
    if (k) { D.tag(a,b,k,y[0],40); if (one) D.sub(a,b,one,(y[0]+y[1])/2-(look==='tape'?3:look==='analyst'?0:8)); if (two) D.big(a,b,two,y[1],D.fit(two,y[2]),true); }
    else if (one && two) { const L=layBig(two,y[2]); D.tag(a,b,one,y[0]+(L.lines.length>1?D.two.tag:0),56); drawBig(a,b,two,y[1],L); }
    else if (one || two) { const t=one||two; drawBig(a,b,t,look==='analyst'?y[1]:look==='tape'?mid:mid+8,layBig(t,y[2])); }
  }
  const invite = (a,steps) => { out = front; D.invite(a,a+1.85,steps); };
  const sheet = (events=front) => `[Script Info]
PlayResX: 1080
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Header,${KIM_FONTS.gm[0]},70,&H00FFFFFF,&H00FFFFFF,&H0014090A,&H0014090A,0,0,0,0,100,100,0,0,1,0,0,4,0,0,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
  // ffmpeg: 포즈 그림 한 장 → 제목판 영상. pose·frontF·backF 는 이미 이스케이프한 파일 길. 이름표는 kq* 만 써요
  const filter = ({ pose, frontF, backF }) => {
    const src = w => `loop=loop=-1:size=1:start=0,setpts=N/(15*TB),trim=duration=${dur},sendcmd=f='${pose}',crop@pose=${w}:336:0:0,`, fit = `scale=1080:${H},`;
    if (!D.kim) return `${src(540)}pad=1080:max(ih\\,${H}):540:(oh-ih)/2:color=0x0b1423,crop=1080:${H},format=yuv420p,subtitles=filename='${frontF}'`;   // RGB 그대로 글자를 얹으면 색이 탁해져요
    const K = D.kim, bg = `color=c=0x${K.bg||'000000'}:s=1080x${H}:r=30:d=${dur},format=yuv420p,subtitles=filename='${backF}'[kqb]`;
    if (!K.multi) return `${src(300)}${K.chain()}[kqk];${bg};[kqb][kqk]overlay=x='${K.at[0]}':y='${K.at[1]}':eval=frame:shortest=1,subtitles=filename='${frontF}'`;
    const m = K.multi(H);
    return `${src(300)}fps=30,split=${m.length}${m.map((_,i)=>`[kqs${i}]`).join('')};${m.map((x,i)=>`[kqs${i}]${x[0]}[kqk${i}]`).join(';')};${bg};${m.map((x,i)=>`[kq${i?'o'+(i-1):'b'}][kqk${i}]overlay=x='${x[1]}':y='${x[2]}':eval=frame:shortest=1${i<m.length-1?`[kqo${i}];`:''}`).join('')},subtitles=filename='${frontF}'`;
  };
  return { card, invite, sheet, backSheet: () => sheet(back), filter, cut: !!D.kim, pose: D.kim?.pose || null };
}

// 제목판 미리보기 한 장 (작업판 스타일 단계에서 입력하는 대로, api 167). 완성본과 같은 kimTitles 로 그려요
export async function kimPreview(E, { look, l1, l2 }, ctx = {}) {
  const lay = layOf(styleOf(E)), H0 = lay === LAY.mat || lay === LAY.band ? lay.vy : LAY.mat.vy, id = kimLookOf(look);
  const dir = path.join(os.tmpdir(), 'fieldnote-kimtitle'); fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, crypto.createHash('sha1').update(JSON.stringify([KIM_PREV_V, H0, id, l1, l2])).digest('hex').slice(0, 20)), out = base + '.jpg';
  if (exists(out)) return out;
  const head = kimTitles(H0, id, 1.5), q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"), tmp = base + '.' + crypto.randomUUID().slice(0, 8);
  const F = { pose: tmp + '.txt', front: tmp + '.ass', back: tmp + '.back.ass', jpg: tmp + '.jpg' };
  head.card(0, 1.5, l1, l2);
  try {
    fs.writeFileSync(F.pose, `0.0000 crop@pose y ${(head.pose ? head.pose(0, 0) : 0) * 336};\n`);
    fs.writeFileSync(F.front, head.sheet()); fs.writeFileSync(F.back, head.backSheet());
    const clip = await kimClip(E.homeRoot || path.join(HOME, 'Desktop/유투브'), { log() {}, ...ctx }, head.cut ? 'kim-cut.png' : 'kim-poses.png');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', clip, '-filter_complex', `[0:v]${head.filter({ pose: q(F.pose), frontF: q(F.front), backF: q(F.back) })}[v]`, '-map', '[v]', '-ss', '1', '-frames:v', '1', '-q:v', '3', F.jpg], ctx);
    fs.renameSync(F.jpg, out);
  } finally { for (const f of Object.values(F)) fs.rmSync(f, { force: true }); }
  return out;
}
const KIM_PREV_V = 1;

const MANDU_INTRO = 'mandu-ear-intro-v1.mp4';
const MANDU_INTRO_SHA = '383c4bdac1fce266b01f77f645f3fca03404ed7da0600d89c3ab636a772d28a2';
// Youtube-Asia wrestling(yt-asia) 김대리 인트로 컷 2초 + 아웃트로 4.8초 (둘 다 1080x1920, 소리 있음). 16:9 판(-16x9-v1)은 롱폼(longform.mjs)이 앞뒤에 붙여요
const ASIA_INTRO = 'asianwrestling-intro-v1.mp4';
const ASIA_INTRO_SHA = '7fb39cedfcc8fc642c3515960bf321dfec546655f7c89e0032e4c619da33eacb';
const ASIA_OUTRO = 'asianwrestling-outro-v1.mp4';
const ASIA_OUTRO_SHA = '67aaceba5be042e547888657c6fbe135a264451702206d0836b64db7b29a7313';
export const ASIA_INTRO_16 = 'asianwrestling-intro-16x9-v1.mp4';
export const ASIA_INTRO_16_SHA = '19f4900ee5bd6a1f2cc1ecd34823bc3a38da83570f37c757da910e6c17f29162';
export const ASIA_OUTRO_16 = 'asianwrestling-outro-16x9-v1.mp4';
export const ASIA_OUTRO_16_SHA = '8a6ad9d20ae765e5fc8147062b7b4fe255aed0b65e17b4cad2883e1ee86d1ac1';
// 한국 레슬링(yt-wrestling · yt-wrestling-kr) 롱폼용 만두귀 김대리 16:9 인트로 3초 + 아웃트로 8초 (소리 있음, 아웃트로 오른쪽 절반은 유튜브 최종 화면 자리)
export const KO_INTRO_16 = 'mandu-kim-intro-16x9-v1.mp4';
export const KO_INTRO_16_SHA = '0205fe634b145e36ae470428e3969f88a25ffd108e726f7921583758542d7900';
export const KO_OUTRO_16 = 'mandu-kim-outro-16x9-v1.mp4';
export const KO_OUTRO_16_SHA = '2c782fc3aea3b9c09243494beebd9dc5d1720a412e0fdcea5072ab27f0df9228';
// 브랜드 영상 찾기: <root>/브랜드 → 저장소 outputs/assets·실행기 옆에 받아 둔 것 → GitHub 에서 받아 확인(sha256) 후 실행기 옆에 저장. 못 구하면 null
export async function brandClip(root, ctx, name, sha, label, fallback = '기존 인트로로 이어가요.', timeout = 20000) {
  const local = brandFile(root, `브랜드/${name}`) || brandFile(HERE, `../outputs/assets/${name}`, name);
  if (local) return local;
  try {
    const url = `https://raw.githubusercontent.com/DigitalDanie1/digitalstudio/main/outputs/assets/${name}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (crypto.createHash('sha256').update(data).digest('hex') !== sha) throw new Error('파일 검증 실패');
    const cached = path.join(HERE, name);
    const temp = cached + '.' + crypto.randomUUID();
    fs.writeFileSync(temp, data);
    fs.renameSync(temp, cached);
    return cached;
  } catch (error) {
    ctx.log(`${label} 불러오지 못했어요 (${error.message}). ${fallback}`);
    return null;
  }
}
// 인트로 뒤 채널 로고 1.4초 (api 194): 새 영상은 빼고 바로 본편으로. 내가 고른 것이 먼저고, 전에 로고를 넣어 만든 영상은 그대로 넣어요
export const introLogoOn = E => typeof E.s.introLogo === 'boolean' ? E.s.introLogo : exists(E.p('편집/AI인트로아웃트로.json'));
const manduIntro = (root, ctx) => brandClip(root, ctx, MANDU_INTRO, MANDU_INTRO_SHA, '만두귀 채널 컷을', '기존 인트로로 이어가요.', 5000);

// 작업판 미리보기용: 인트로·아웃트로 글 색·테이프 (aibrand 와 같은 값)
export function brandAssetOf(E, k) { const st = styleOf(E), B = st.brand || {}, root = E.homeRoot || path.join(HOME, 'Desktop/유투브');
  return k === 'logo' ? brandFile(root, st.logo, st.logoAlt) : k === 'lockup' ? brandFile(root, B.lockup) : k === 'handle' ? brandFile(root, B.handle) : k === 'corner' ? brandFile(root, B.corner, B.mascot) : null; }
export function brandLookOf(E) { try { const st = styleOf(E), B = st.brand || {}, a = k => { try { return !!brandAssetOf(E, k); } catch { return false; } };
  return { introStyles: !(st.en || E.s.channel === 'yt-asia' || E.s.englishOutput), talk: st.skin === 'talk', afterWork: afterWorkBrand(st), tape: B.tape || '', cream: B.cream || '', tapeText: B.tapeText || '', outroLine: st.outroLine || '', yellow: st.yellow || 'FFD600', red: st.red || 'FF3B30', cta: st.cta || '', name: st.name || '', handle: st.handle || '', thumb: B.thumb || '', tag: B.tag || '', logo: a('logo'), lockup: a('lockup'), handleImg: a('handle'), corner: a('corner') }; } catch { return null; } }
// ---------- 인트로 스타일 (api 178): 영상 종류에 맞춰 고르는 첫 2.2초. 안 고르면('') 기존 기본 인트로 그대로 ----------
// n = 쓰는 장면 수 (1차 컷에서 고른 시각 t초 · 좌우 x 0~1), two = 둘째 줄도 쓰는지, ex = 미리보기 보기 글, rule = AI 가 글을 쓸 때 지킬 것, pick = AI 가 장면을 고를 때 지킬 것
// 스타일을 쓰면 인트로 2.2초 → 채널 컷(만두귀) → 본편 처음부터 전부 (본편은 자르지 않아요). 정답은 인트로에서 보여 주지 않아요
export const INTRO_STYLES = {
  pick3: { name: '셋 중 1위는?', n: 3, two: false, ex: ['셋 중 1위는?', ''], rule: 'l1 = 세 장면 중 하나를 고르게 하는 질문 (9자 이내, 예 "셋 중 1위는?"). 답은 쓰지 않는다. l2 = 빈 문자열.', pick: '서로 다른 기술·선수 장면 3개' },
  quiz: { name: '맞혀 보세요', n: 1, two: true, ex: ['넘어갔을까?', '넘어갔다 / 막았다'], rule: 'l1 = 다음에 어떻게 될지 묻는 질문 (8자 이내, 예 "넘어갔을까?"). 답은 쓰지 않는다. l2 = 보기 두 개를 " / " 로 나눠서 (각 5자 이내, 예 "넘어갔다 / 막았다").', pick: '결과가 나오기 0.8초쯤 전 장면 1개 (결과가 보이면 안 된다)' },
  rewind: { name: '되감기', n: 2, two: true, ex: ['쾅', '여기서 이미 끝났다'], rule: 'l1 = 결과 순간의 소리나 한마디 (4자 이내, 예 "쾅"). l2 = 되감은 뒤 나오는 한마디 (10자 이내, 예 "여기서 이미 끝났다"). 결과가 그 순간에 정해진 게 맞을 때만 단정한다.', pick: '1번 = 결과가 터지는 순간, 2번 = 그 기술이 시작된 순간 (1번보다 앞)' },
  beats: { name: '큰 글자 세 박자', n: 3, two: false, ex: ['잡고 / 들고 / 꽂는다', ''], rule: 'l1 = 장면에서 실제로 하는 동작 세 개를 " / " 로 나눠서 (각 4자 이내, 예 "잡고 / 들고 / 꽂는다"). l2 = 빈 문자열.', pick: '동작 순서대로 장면 3개 (l1 의 세 낱말과 짝이 맞게)' },
  boss: { name: '부장님 알림', n: 1, two: false, ex: ['김대리, 이기면 퇴근해', ''], rule: 'l1 = 부장님이 김대리에게 보낸 알림 한 줄 (13자 이내, 예 "김대리, 이기면 퇴근해"). 장면과 맞는 직장 농담으로. l2 = 빈 문자열.', pick: '몸이 크게 움직이기 시작하는 장면 1개' },
  twist: { name: '평범한 얼굴의 반전', n: 2, two: true, ex: ['이 아저씨', '알고 보니'], rule: 'l1 = 평범해 보이는 모습 (8자 이내, 예 "이 산타 할아버지"). l2 = 정체 한마디 (7자 이내, 예 "세계챔피언"). 정체는 조사 파일에서 확인된 사실만.', pick: '1번 = 평범해 보이는 얼굴, 2번 = 그 사람이 기술을 거는 장면' },
  versus: { name: '맞대결', n: 2, two: true, ex: ['붙으면', '누가 이길까?'], rule: 'l1 = 누구와 누구인지 또는 차이 (8자 이내, 예 "UFC 선수랑"). l2 = 이어지는 질문 (7자 이내, 예 "레슬링하면?"). 이름·체급은 확인된 사실만.', pick: '1번 = 두 사람 얼굴이 함께 보이는 장면, 2번 = 둘이 맞붙은 장면' },
  // 토크용 (api 189): 말하는 얼굴과 진짜 목소리로 시작
  quote: { name: '한마디 먼저', n: 1, two: true, ex: ['진짜 제일', '무서운 사람은…'], rule: 'l1·l2 = 영상에서 실제로 나온 제일 센 말 한마디를 두 줄로 나눈 것 (각 9자 이내). 자막에 있는 말만 쓰고, 정답이나 결말이 되는 말은 "…" 로 끊는다.', pick: '그 말을 하는 사람 얼굴이 크게 보이는 장면 1개 (그 말이 시작되는 순간)' },
  chat: { name: '질문 톡', n: 1, two: false, ex: ['제일 무서운 사람 누구예요?', ''], rule: 'l1 = 영상에서 실제로 오간 질문을 카톡 한 줄로 (16자 이내, 예 "제일 무서운 사람 누구예요?"). 답은 쓰지 않는다. l2 = 빈 문자열.', pick: '질문을 듣고 답하기 직전, 표정이 크게 보이는 장면 1개' },
};
// ---------- 아웃트로 스타일 (api 189): 마지막 3.2초. 안 고르면('') 전과 같아요 (글을 적었을 때만 채널 카드) ----------
export const OUTRO_STYLES = {
  card: { name: '채널 카드' },   // 지금까지 쓰던 아웃트로: 두 줄 + 로고 + 구독 줄
  comment: { name: '댓글로 물어보기', two: false, ex: ['여러분은 누가 제일 무서워요?', ''], rule: 'l1 = 보는 사람이 댓글로 답하고 싶은 질문 (16자 이내, 예 "여러분은 누가 제일 무서워요?"). 영상 이야기와 이어지고 한 단어로 답할 수 있게. l2 = 빈 문자열, cta = 빈 문자열.' },
  recall: { name: '한마디 더', two: true, ex: ['그래서 제일', '무서운 사람은?'], rule: 'l1·l2 = 검은 화면에 차례로 뜨는 마지막 한마디 (각 9자 이내). 영상에서 나온 말을 되받아 한 번 더 웃기거나 뒤집는다. 없는 사실은 만들지 않는다. cta = 빈 문자열.' },
};
export const normalizeOutroStyle = v => { const id = String(v?.id || ''); return { id: Object.hasOwn(OUTRO_STYLES, id) ? id : '' }; };
export const outroStyleOf = E => { try { const st = styleOf(E); return st.en || E.s.channel === 'yt-asia' || E.s.englishOutput ? { id: '' } : normalizeOutroStyle(E.s.outroStyle); } catch { return { id: '' }; } };
export function normalizeIntroStyle(v) {
  const id = Object.hasOwn(INTRO_STYLES, String(v?.id || '')) ? String(v.id) : ''; if (!id) return { id: '', scenes: [] };
  const num = (x, lo, hi) => x == null || x === '' || !Number.isFinite(+x) ? null : Math.min(hi, Math.max(lo, +x));
  return { id, scenes: Array.from({ length: INTRO_STYLES[id].n }, (_, i) => { const s = Array.isArray(v.scenes) ? v.scenes[i] : null, t = num(s?.t, 0, 3600), x = num(s?.x, 0, 1); return { t: t == null ? null : Math.round(t * 10) / 10, x: x == null ? 0.5 : Math.round(x * 100) / 100 }; }) };
}
// 영어 출력(yt-asia · 영어판)은 인트로 스타일을 쓰지 않아요 (글이 한국어 틀). 수다 리액션은 api 189 부터 고를 수 있어요 (안 고르면 없음 그대로)
export const introStyleOf = E => { try { const st = styleOf(E); return st.en || E.s.channel === 'yt-asia' || E.s.englishOutput ? { id: '', scenes: [] } : normalizeIntroStyle(E.s.introStyle); } catch { return { id: '', scenes: [] }; } };
// 장면을 안 골랐을 때: 첫 컷(제일 센 장면)과 그 뒤 컷에서 자동으로. ai = AI 가 고른 시각(초)
export function introScenes(style, plan, dur, ai = []) {
  const S = INTRO_STYLES[style.id], outs = (plan?.cuts || []).map(c => c?.out).filter(o => Array.isArray(o) && Number.isFinite(+o[0]) && Number.isFinite(+o[1])), d0 = +dur || 0;
  const at = i => outs.length ? +outs[Math.min(outs.length - 1, i)][0] + 0.1 : d0 * i / 4, len = outs.length ? outs[0][1] - outs[0][0] : 2;
  const auto = { pick3: [at(0), at(Math.max(1, Math.round((outs.length - 1) / 2))), at(Math.max(2, outs.length - 1))], quiz: [0], rewind: [Math.max(0.6, len - 0.8), 0], beats: [0, Math.max(0, len - 0.95) / 2, Math.max(0, len - 0.95)], boss: [0], twist: [at(1), 0], versus: [at(1), 0], quote: [0], chat: [0] }[style.id];
  return Array.from({ length: S.n }, (_, i) => { const mine = style.scenes[i] || {}, a = Number.isFinite(ai?.[i]) ? ai[i] : null, t = mine.t ?? a ?? auto[i]; return { t: r1(Math.min(Math.max(0, t), Math.max(0, d0 - 0.7))), x: mine.x ?? 0.5 }; });
}
const INTRO_W = { sd: 0.73, dohyeon: 0.81, nanum: 0.83, gmarket: 0.84 };   // 한글 한 글자 폭 ÷ 글자 크기 (글꼴마다 실제로 잰 값)
// 토크용 스타일: 세로로 자를 때 제일 큰 얼굴이 가운데 오게 (맥 Vision, 처음 한 번만 컴파일). 얼굴이 없거나 안 되면 null → 가운데 그대로
const FACE_SWIFT = `import Foundation
import Vision
let r = VNDetectFaceRectanglesRequest()
try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1]), options: [:]).perform([r])
if let f = (r.results ?? []).max(by: { $0.boundingBox.width < $1.boundingBox.width }) { print(f.boundingBox.midX) }
`;
let faceBin = null;
const faceTool = () => faceBin ||= (async () => {
  const dir = path.join(os.homedir(), 'Library', 'Caches', 'DigitalStudio', 'Vision'), bin = path.join(dir, 'face-' + crypto.createHash('sha1').update(FACE_SWIFT).digest('hex').slice(0, 12));
  if (!exists(bin)) { fs.mkdirSync(dir, { recursive: true }); const src = `${bin}.${process.pid}.swift`, tmp = `${bin}.${process.pid}.tmp`; fs.writeFileSync(src, FACE_SWIFT);
    try { await run('/usr/bin/swiftc', ['-O', '-module-cache-path', dir, src, '-o', tmp], { log() {} }); fs.renameSync(tmp, bin); } finally { for (const f of [src, tmp]) fs.rmSync(f, { force: true }); } }
  return bin;
})().catch(() => { faceBin = null; return ''; });
async function faceAt(video, t, box, ctx0) {
  const ctx = { ...ctx0, log() {}, onTime: null, liveJpg: null };
  if (process.platform !== 'darwin') return null;
  const jpg = path.join(os.tmpdir(), `fieldnote-face-${crypto.randomUUID()}.jpg`);
  try { const bin = await faceTool(); if (!bin) return null;
    await ff(['-ss', String(t), '-i', video, '-frames:v', '1', '-vf', `crop=${box.w}:${box.h}:${box.x}:${box.y}`, jpg], ctx);
    const { out } = await run(bin, [jpg], ctx), x = parseFloat(out); return Number.isFinite(x) ? x : null;
  } catch (e) { if (e instanceof StopError) throw e; return null; } finally { fs.rmSync(jpg, { force: true }); }
}
export async function renderIntroStyle(E, ctx, { style, l1, l2, scenes, out, small = false, outro = false }) {
  const d = outro ? OUT_D : IN_D, st = styleOf(E), L = layOf(st), CUT = E.p('편집/AI1차컷.mp4'), BV = normalizeBrandVar(E.s.brandVar), kw = INTRO_W[BV.font];
  const plain = t => String(t || '').replace(/\[\[|\]\]/g, '').trim(), parts = t => plain(t).split('/').map(x => x.trim()).filter(Boolean), a = plain(l1), b = plain(l2);
  const hiHex = BV.tape || 'FFD54F', lum = h => 0.299 * parseInt(h.slice(0, 2), 16) + 0.587 * parseInt(h.slice(2, 4), 16) + 0.114 * parseInt(h.slice(4, 6), 16);
  const HI = bgr(hiHex), HT = bgr(BV.text || (lum(hiHex) > 140 ? '111111' : 'FFFFFF')), WHT = bgr(BV.text || 'FFFFFF'), W0 = bgr('FFFFFF');
  const units = t => [...t].reduce((n, c) => n + (c === ' ' ? 0.3 : /[ -~]/.test(c) ? 0.6 : 1), 0), fit = (t, base, w = 980) => Math.min(base, Math.floor(w / Math.max(0.6, units(t) * kw)));
  const ev = [], add = (from, to, sty, txt, layer = 1) => ev.push(`Dialogue: ${layer},${ts(from)},${ts(to)},${sty},,0,0,0,,${txt}`);
  const word = (t, x, y, base, { c = WHT, w = 980, from = 0, to = d, bord = 0.055, pop = false, an = 5 } = {}) => { if (!t) return; const fs1 = fit(t, base, pop ? w / 1.08 : w); add(from, to, 'T', `{\\an${an}\\pos(${x},${y})\\fs${fs1}\\c${c}\\bord${Math.round(fs1 * bord)}${pop ? '\\fscx108\\fscy108\\t(0,120,\\fscx100\\fscy100)' : ''}}${esc(t)}`, 3); };
  const label = (t, x, y, base, { bg = HI, c = HT, w = 900, from = 0, to = d, an = 5, pop = false } = {}) => { if (!t) return; const fs1 = fit(t, base, w); add(from, to, 'B', `{\\an${an}\\pos(${x},${y})\\fs${fs1}\\c${c}\\3c${bg}\\bord${Math.max(10, Math.round(fs1 * 0.16))}${pop ? '\\fscx108\\fscy108\\t(0,120,\\fscx100\\fscy100)' : ''}}${esc(t)}`, 3); };
  const rect = (x, y, w, h, c, layer = 1, r = 0, tag = '') => add(0, d, 'T', `{\\an7${tag || `\\pos(${x},${y})`}\\bord0\\shad0\\c${c}\\p1}${r ? `m ${r} 0 l ${w - r} 0 b ${w} 0 ${w} 0 ${w} ${r} l ${w} ${h - r} b ${w} ${h} ${w} ${h} ${w - r} ${h} l ${r} ${h} b 0 ${h} 0 ${h} 0 ${h - r} l 0 ${r} b 0 0 0 0 ${r} 0` : `m 0 0 l ${w} 0 ${w} ${h} 0 ${h}`}{\\p0}`, layer);
  // 장면 하나: 경기 화면 칸(위 제목·검은 띠 빼고)에서 w:h 비율로 잘라 채워요. x = 좌우 위치. 모자라면 마지막 그림으로 채워요
  // 1차 컷에 검은 띠가 있으면 그 안의 진짜 그림 칸만 (어두운 장면을 잘못 재면 틀의 칸 그대로)
  const box0 = { x: L.vx || 0, y: L.vy, w: L.vw || W, h: L.vh }, boxes = await Promise.all(scenes.map(async s => { try {
    const { err } = await run(FFMPEG, ['-hide_banner', '-ss', String(s.t), '-t', '0.6', '-i', CUT, '-vf', `crop=${box0.w}:${box0.h}:${box0.x}:${box0.y},fps=10,cropdetect=24:2:0`, '-an', '-f', 'null', '-'], ctx);
    const m = [...String(err).matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].pop(); return m && +m[1] >= box0.w * 0.6 && +m[2] >= box0.h * 0.45 ? { x: box0.x + +m[3], y: box0.y + +m[4], w: +m[1], h: +m[2] } : box0; } catch (e) { if (e instanceof StopError) throw e; return box0; } }));
  // 좌우를 안 골랐으면(가운데) 말하는 얼굴을 가운데로. 그 사이에 컷이 바뀌면 컷마다 따로 맞춰요
  let faceX = null;
  if (['quote', 'chat', 'comment'].includes(style) && scenes[0].x === 0.5) {
    const b = boxes[0], t0 = scenes[0].t, cw = 2 * Math.floor(Math.min(b.w, b.h * W / H) / 2); let cutsAt = []; try { cutsAt = readJson(E.p('편집/AI컷.json')).cuts.map(c => +c.out?.[0]).filter(t => t > t0 + 0.05 && t < t0 + d); } catch {}
    if (b.w - cw > 2) {
      const from = [0, ...cutsAt.map(t => t - t0)], xs = await Promise.all(from.map((f, i) => faceAt(CUT, t0 + f + Math.min(0.3, ((from[i + 1] ?? d) - f) / 2), b, ctx)));
      const px = xs.map(fx => Math.round(b.x + (fx == null ? (b.w - cw) / 2 : Math.min(b.w - cw, Math.max(0, fx * b.w - cw / 2)))));
      faceX = px.slice(1).reduceRight((acc, x, i) => acc.replace('@', `if(lt(t\\,${(from[i + 1] - 0.017).toFixed(3)})\\,@\\,${x})`), '@').replace('@', px[0]);
    }
  }
  const cropOf = (i, w, h) => { const b = boxes[i], cw = 2 * Math.floor(Math.min(b.w, b.h * w / h) / 2), ch = 2 * Math.floor(Math.min(b.h, b.w * h / w) / 2); return `crop=${cw}:${ch}:${faceX ?? Math.round(b.x + (b.w - cw) * scenes[i].x)}:${Math.round(b.y + (b.h - ch) / 2)}`; };
  const args = [], fc = [];
  const scene = (i, len, w, h, slow = 1, lab = 'c' + i) => { const s = scenes[i], n = args.filter(x => x === '-i').length;
    args.push('-ss', String(s.t), '-t', String(Math.max(0.1, len / slow + 0.1)), '-i', CUT);
    fc.push(`[${n}:v]${cropOf(i, w, h)},scale=${w}:${h}:flags=lanczos,setpts=${slow}*(PTS-STARTPTS),fps=30,tpad=stop_mode=clone:stop_duration=${len},trim=duration=${len},setpts=PTS-STARTPTS,setsar=1,format=yuv420p[${lab}]`); return n; };
  const hits = [], boom = (t, v) => hits.push([t, `${v}*sin(2*PI*(45*t+9*(1-exp(-t*14))))*exp(-t*7)`]), tick = (t, f, v) => hits.push([t, `${v}*sin(2*PI*${f}*t)*exp(-t*9)`]);
  const canvas = (c, over) => fc.push(`color=c=0x${c}:s=${W}x${H}:r=30:d=${d},format=yuv420p[k0];` + over.map(([lab, y], i) => `[k${i}][${lab}]overlay=0:${y}[k${i + 1}]`).join(';') + `;[k${over.length}]null[base]`);
  const cat = labs => fc.push(`${labs.map(x => `[${x}]`).join('')}concat=n=${labs.length}:v=1:a=0[base]`);
  if (style === 'pick3') {
    [0, 1, 2].forEach(i => scene(i, d, W, 520, 1.6)); canvas('0B0B0D', [['c0', 300], ['c1', 828], ['c2', 1356]]);
    word(a, 540, 165, 170, { c: BV.tape ? HI : bgr('FFD54F') });
    ['4FC3F7', 'FF8A65', 'FFD54F'].forEach((c, i) => label('ABC'[i], 58, 326 + i * 528, 120, { bg: bgr(c), c: bgr('111111'), an: 7 })); boom(0, 0.5);
  } else if (style === 'quiz') {
    scene(0, d, W, 880, 2.2, 'raw'); fc.push(`[raw]trim=duration=1.45,tpad=stop_mode=clone:stop_duration=${d},trim=duration=${d}[c0]`); canvas('0F1A3A', [['c0', 420]]);
    word(a, 540, 215, 190);
    const [q1 = '된다', q2 = '안 된다'] = parts(b);
    add(0, d, 'T', `{\\an7\\pos(40,360)\\bord0\\shad0\\c${bgr('FF4438')}\\t(0,${d * 1000},\\fscx0)\\p1}m 0 0 l 1000 0 1000 34 0 34{\\p0}`, 1);   // 줄어드는 시간 막대
    rect(40, 1340, 485, 200, bgr('FF4438')); rect(555, 1340, 485, 200, bgr('2979FF'));
    word(q1, 282, 1440, 120, { c: W0, w: 430, bord: 0 }); word(q2, 797, 1440, 120, { c: W0, w: 430, bord: 0 });
    word('정답은 뒤에서', 540, 1640, 76, { c: BV.tape ? HI : bgr('FFD54F'), from: 1.1 }); for (let i = 0; i < 8; i++) tick(i * 0.27, i < 6 ? 1100 : 1500, 0.2);
  } else if (style === 'rewind') {
    const A = scenes[0].t, B0 = scenes[1].t, lo = Math.min(A, B0), hi = Math.max(A, B0) + 0.7, sp = (hi - lo) / 0.7;
    scene(0, 0.75, W, H); const n = args.filter(x => x === '-i').length;
    args.push('-ss', String(lo), '-t', String(r1(hi - lo)), '-i', CUT);   // 먼저 빠르게 줄이고 나서 뒤집어요 (뒤집기는 그림을 다 들고 있어서 메모리를 많이 써요)
    fc.push(`[${n}:v]${cropOf(1, W, H)},setpts=(PTS-STARTPTS)/${sp.toFixed(4)},fps=30,scale=${W}:${H},reverse,hue=s=0.25,noise=alls=26:allf=t,drawgrid=w=0:h=6:t=2:c=black@0.35,tpad=stop_mode=clone:stop_duration=1,trim=duration=0.7,setpts=PTS-STARTPTS,setsar=1,format=yuv420p[rw]`);
    scene(1, r1(d - 1.45), W, H, 1.6); cat(['c0', 'rw', 'c1']);
    word(a, 540, 300, 400, { c: bgr('FF4438'), to: 0.75, pop: true });
    for (const x of [300, 390]) add(0.75, 1.45, 'T', `{\\an7\\pos(${x - 120},240)\\c${W0}\\bord6\\p1}m 90 0 l 90 120 0 60{\\p0}`, 3);
    word('되감기', 690, 300, 190, { c: W0, w: 620, from: 0.75, to: 1.45 }); label(b, 540, 300, 190, { from: 1.45, pop: true }); boom(0, 0.7); boom(1.45, 0.5);
  } else if (style === 'beats') {
    const w3 = parts(a), T = [0, 0.65, 1.3, d]; [0, 1, 2].forEach(i => scene(i, r1((T[i + 1] - T[i]) * 100) / 100, W, H)); cat(['c0', 'c1', 'c2']);
    w3.slice(0, 3).forEach((t, i) => { word(t, 540, 1290, 460, { c: i === 2 ? (BV.tape ? HI : bgr('FFD54F')) : WHT, from: T[i], to: T[i + 1], pop: true }); boom(T[i], i === 2 ? 0.9 : 0.6); });
  } else if (style === 'boss') {
    scene(0, d, W, 1540, 1.5); canvas('1B2A52', [['c0', 380]]);
    word('17:59', 540, 135, 230, { c: W0, bord: 0 });
    const mv = (x, y) => `\\move(${x},${y - 26},${x},${y},0,120)`, txt = (t, x, y, size, c, an = 7) => add(0, d, 'T', `{\\an${an}${mv(x, y)}\\fs${size}\\bord0\\c${c}}${esc(t)}`, 4);
    rect(40, 262, 1000, 200, bgr('F4F4F6'), 2, 48, mv(40, 262)); rect(78, 302, 120, 120, bgr('FFD54F'), 3, 28, mv(78, 302));
    txt('부', 138, 362, 84, bgr('222222'), 5); txt('부장님', 232, 292, 48, bgr('555555')); txt('지금', 1000, 292, 48, bgr('888888'), 9); txt(a, 232, 352, fit(a, 84, 770), bgr('111111'));
    tick(0.02, 988, 0.35); tick(0.16, 1319, 0.35);
  } else if (style === 'twist') {
    scene(0, 0.95, W, H); scene(1, r1(d - 0.95), W, H, 1.2); cat(['c0', 'c1']);
    word(a, 540, 290, 170, { to: 0.95 }); label(b, 540, 300, 250, { from: 0.95, pop: true }); boom(0.95, 0.9);
  } else if (style === 'quote') {   // 얼굴 꽉 + 진짜 목소리 (느리게 하지 않아요)
    scene(0, d, W, H); rect(0, 1210, W, 710, bgr('000000') + '\\1a&H48&', 1);
    word('“', 130, 1310, 240, { c: BV.tape ? HI : bgr('FFD54F'), bord: 0 }); word(a, 540, 1430, 180, { pop: true }); word(b, 540, 1650, 220, { c: BV.tape ? HI : bgr('FFD54F'), from: 0.6, pop: true });
    fc.push('[c0]null[base]'); boom(0.6, 0.6);
  } else if (style === 'chat') {   // 질문 말풍선 → 답 쓰는 중 ···
    scene(0, d, W, H); fc.push('[c0]null[base]');
    const bub = (x, y, w, h, c, from, tail) => add(from, d, 'T', `{\\an7\\move(${x},${y + 40},${x},${y},0,130)\\bord0\\shad0\\c${bgr(c)}\\p1}m 48 0 l ${w - 48} 0 b ${w} 0 ${w} 0 ${w} 48 l ${w} ${h - 48} b ${w} ${h} ${w} ${h} ${w - 48} ${h} l 48 ${h} b 0 ${h} 0 ${h} 0 ${h - 48} l 0 48 b 0 0 0 0 48 0 ${tail < 0 ? `m 0 60 l -34 40 0 110` : `m ${w} 60 l ${w + 34} 40 ${w} 110`}{\\p0}`, 2);
    const fs1 = fit(a, 92, 800), w1 = Math.min(900, Math.round(units(a) * kw * fs1 + 110));
    bub(70, 1180, w1, 190, 'FFFFFF', 0, -1); add(0, d, 'T', `{\\an5\\move(${70 + w1 / 2},1315,${70 + w1 / 2},1275,0,130)\\fs${fs1}\\bord0\\c${bgr('111111')}}${esc(a)}`, 4);
    bub(730, 1430, 280, 160, 'FEE500', 0.8, 1); for (let i = 0; i < 3; i++) for (let t0 = 0.93; t0 + i * 0.18 < d; t0 += 0.75) add(t0 + i * 0.18, Math.min(d, t0 + 0.7), 'T', `{\\an5\\pos(${800 + i * 70},1505)\\fs44\\bord0\\c${bgr('222222')}}●`, 4);
    tick(0.02, 988, 0.35); tick(0.8, 1319, 0.3);
  } else if (style === 'comment') {   // 마지막 얼굴 위에 질문 + 댓글 칸
    scene(0, d, W, H, 2.2, 'raw'); fc.push(`[raw]eq=brightness=-0.16,drawbox=x=0:y=1330:w=${W}:h=590:color=0x181818:t=fill[base]`);
    word(a, 540, 1240, 170, { pop: true, w: 960 }); word('댓글', 60, 1410, 62, { c: W0, bord: 0, an: 4 });
    add(0.35, d, 'T', `{\\an7\\pos(220,1500)\\bord0\\shad0\\c${bgr('333333')}\\p1}m 60 0 l 740 0 b 800 0 800 120 740 120 l 60 120 b 0 120 0 0 60 0{\\p0}`, 2);
    const typed = '저는요…'; [...typed].forEach((_, i) => add(0.9 + i * 0.22, i === typed.length - 1 ? d : 0.9 + (i + 1) * 0.22, 'T', `{\\an4\\pos(270,1562)\\fs58\\bord0\\c${W0}}${typed.slice(0, i + 1)}`, 4));
    add(0.35, 0.9, 'T', `{\\an4\\pos(270,1562)\\fs58\\bord0\\c${bgr('AAAAAA')}}댓글 추가…`, 4); boom(0, 0.4); for (let i = 0; i < 4; i++) tick(0.9 + i * 0.22, 1500, 0.12);
  } else if (style === 'recall') {   // 검은 화면에 한마디씩
    fc.push(`color=c=black:s=${W}x${H}:r=30:d=${d},format=yuv420p[base]`);
    word(a, 540, 840, 170, { from: 0.15, pop: true }); word(b, 540, 1060, 230, { c: BV.tape ? HI : bgr('FFD54F'), from: 1.05, pop: true }); boom(0.15, 0.5); boom(1.05, 0.9);
  } else {   // versus
    scene(0, 0.9, W, 1080, 1.5); scene(1, r1(d - 0.9), W, 1080, 1.4); fc.push('[c0][c1]concat=n=2:v=1:a=0[both]'); canvas('0B0B0D', [['both', 430]]);
    word(a, 540, 270, 230); label(b, 540, 1650, 220, { from: 0.9, pop: true }); boom(0, 0.5); boom(0.9, 0.8);
  }
  let cred = ''; try { cred = String(readJson(E.p('편집/AI완성.json')).credits?.[0]?.[2] || ''); } catch {}
  if (cred && style !== 'recall') add(0, d, 'T', `{\\an2\\pos(540,1902)\\fs${fit('영상: ' + cred, 34, 1000)}\\bord2\\c${W0}}영상: ${esc(cred)}`, 5);   // 출처는 늘 맨 아래
  const assF = out.replace(/\.mp4$/, '.ass'), q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"), fam = BRAND_FONTS[BV.font].family;
  fs.writeFileSync(assF, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: T,${fam},100,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,6,0,5,0,0,0,1
Style: B,${fam},100,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,3,16,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ev.join('\n')}
`);
  // 소리: 첫 장면 현장음 + 장면이 바뀌는 순간의 짧은 울림
  const face = style === 'comment' ? brandFile(E.homeRoot || path.join(HOME, 'Desktop/유투브'), st.logo, st.logoAlt) : null;   // 댓글 칸 옆 내 얼굴 (없으면 비워요)
  if (face) { const n = args.filter(x => x === '-i').length; args.push('-loop', '1', '-t', String(d), '-i', face); fc.push(`[${n}:v]scale=130:130:force_original_aspect_ratio=decrease,format=rgba[me];[base][me]overlay=x=60+(130-w)/2:y=1495+(130-h)/2:shortest=1[faced]`); }
  const ai = args.filter(x => x === '-i').length; args.push('-ss', String(scenes[0].t), '-t', String(d), '-i', CUT);
  fc.push(`[${face ? 'faced' : 'base'}]trim=duration=${d},setpts=PTS-STARTPTS,subtitles=filename='${q(assF)}':fontsdir='${q(captionFontDir(E))}'${small ? ',scale=360:640' : ''},format=yuv420p[v]`);
  fc.push(`[${ai}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${outro ? 0 : style === 'quote' ? 1 : 0.75},apad,atrim=duration=${d}[a0]`, ...hits.map(([t, x], i) => `aevalsrc='${x}':d=0.6:s=48000,aformat=channel_layouts=stereo,adelay=${Math.round(t * 1000)}:all=1[h${i}]`),
    `[a0]${hits.map((_, i) => `[h${i}]`).join('')}amix=inputs=${hits.length + 1}:duration=first:normalize=0,alimiter=limit=0.97:level=0,afade=t=out:st=${d - 0.12}:d=0.12[a]`);
  await ff([...args, '-filter_complex', fc.join(';'), '-map', '[v]', '-map', '[a]', '-t', String(d), '-c:v', 'libx264', '-crf', small ? '26' : '19', '-preset', small ? 'ultrafast' : 'veryfast', '-c:a', 'aac', '-b:a', small ? '96k' : '160k', '-movflags', '+faststart', out], ctx);
}
// 작업판 9단계 미리보기: 완성본과 같은 코드로 작게(360x640) 그려요. 에피소드 폴더에는 아무것도 쓰지 않아요
const introBusy = new Map(), INTRO_PREV_V = 6;
const outroScenes = (at, dur) => { const max = Math.max(0, r1((+dur || 0) - 0.7)), t = at == null || at === '' || !Number.isFinite(+at) ? max : Math.min(max, Math.max(0, +at)); return [{ t, x: 0.5 }]; };   // 안 고르면 1차 컷 맨 끝
export async function introPreview(E, { style, look, l1, l2, part = 'intro', at = null }, ctx = {}) {
  const outro = part === 'outro', S = outro ? normalizeOutroStyle(style) : normalizeIntroStyle(style), cut = E.p('편집/AI1차컷.mp4'); if (!S.id || outro && S.id === 'card') throw new StepError(`${outro ? '아웃' : '인'}트로 스타일을 골라 주세요.`);
  if (!exists(cut)) throw new StepError('1차 컷이 있어야 미리보기를 그릴 수 있어요.');
  const E2 = { ...E, s: { ...E.s, brandVar: normalizeBrandVar(look || E.s.brandVar) } }, m = fs.statSync(cut); let prev = null, plan = {}, cred = '';
  try { prev = readJson(E.p('편집/AI인트로아웃트로.json')); } catch {} try { plan = readJson(E.p('편집/AI컷.json')); } catch {} try { cred = readJson(E.p('편집/AI완성.json')).credits?.[0]?.[2] || ''; } catch {}
  const old = prev?.[part + 'Style'] === S.id ? prev[part] : null, ex = (outro ? OUTRO_STYLES : INTRO_STYLES)[S.id].ex, dur = (await probe(cut, ctx)).duration || 0, scenes = outro ? outroScenes(at, dur) : introScenes(S, plan, dur, old && prev.scenesAi), T = [l1 || old?.l1 || ex[0], l2 || old?.l2 || ex[1]];
  const dir = path.join(os.tmpdir(), 'fieldnote-intro'); fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, crypto.createHash('sha1').update(JSON.stringify([INTRO_PREV_V, cut, m.size, m.mtimeMs, layOf(styleOf(E2)), S.id, scenes, T, E2.s.brandVar, cred])).digest('hex').slice(0, 20)), out = base + '.mp4';
  if (!exists(out)) {
    if (!introBusy.has(out)) introBusy.set(out, (async () => { const tmp = `${base}.${crypto.randomUUID().slice(0, 8)}.mp4`;
      try { await renderIntroStyle(E2, { log() {}, ...ctx }, { style: S.id, l1: T[0], l2: T[1], scenes, out: tmp, small: true, outro }); fs.renameSync(tmp, out); }
      finally { for (const f of [tmp, tmp.replace(/\.mp4$/, '.ass')]) fs.rmSync(f, { force: true }); introBusy.delete(out); } })());
    await introBusy.get(out);
  }
  return { file: out, scenes, dur };
}
export async function aibrand(E, ctx) {
  const st = styleOf(E);
  // 본편: 자막 단계를 했으면 AI완성.mp4, 안 했으면 스타일본 (자막 단계는 작업판에서 뺐어요)
  const MAIN = exists(E.p('편집/AI완성.mp4')) ? '편집/AI완성.mp4' : '편집/AI스타일본.mp4';
  if (!exists(E.p(MAIN))) throw new StepError('스타일 입히기를 먼저 해 주세요.');
  // 수다 리액션: 두 줄 제목이 훅, ㅋㅋㅋ 꼬리가 마무리라 인트로·아웃트로를 붙이지 않아요. 다음 단계가 찾는 AI최종.mp4 는 본편 그대로
  // 단, 작업판에서 글을 직접 적었으면 적은 쪽(인트로·아웃트로)만 붙여요 (api 177)
  const talk = st.skin === 'talk', wrote = o => ['l1', 'l2', 'cta'].some(f => String((o || {})[f] || '').trim()), IST = introStyleOf(E), OST = outroStyleOf(E), talkIn = talk && (!!IST.id || wrote(E.s.brandText?.intro)), talkOut = talk && (!!OST.id || wrote(E.s.brandText?.outro));   // 스타일을 골라도 붙여요 (api 189)
  if (talk && !talkIn && !talkOut) {
    E.s.brandReuse = false;
    fs.copyFileSync(E.p(MAIN), E.p('편집/AI최종.mp4'));
    writeJson(E.p('편집/AI인트로아웃트로.json'), { none: 'talk' });   // 다른 스타일 때 만든 인트로 글이 썸네일·점검·업로드에 섞이지 않게
    ctx.log('💬 수다 리액션은 인트로·아웃트로 없이 그대로 써요');
    progOf(E, 'aibrand', [['done', '끝']])({ stage: 'done', live: null, info: [['길이', '본편 그대로']] });
    return;
  }
  const info = source(E), plan = readJson(E.p('편집/AI컷.json'));
  const root = E.homeRoot || path.join(HOME, 'Desktop/유투브'), logoPath = brandFile(root, st.logo, st.logoAlt), hasLogo = !!logoPath;
  if (!hasLogo) ctx.log(`  채널 로고가 없어서 글자만 넣어요 (${path.join(root, st.logo || '')} 에 넣으면 들어가요)`);
  // 채널 애셋 (있는 것만): 핸들·배너 문구 그림, 강조어 빨간 테이프, 크림색 글씨
  const B = st.brand || {}, handleImg = brandFile(root, B.handle), lockImg = brandFile(root, B.lockup);
  const enBrand = E.s.channel === 'yt-asia';
  const BV = normalizeBrandVar(E.s.brandVar), BFONT = (enBrand && CAP_FONTS[E.s.subsOpt?.capFont]?.family) || (enBrand && !(E.s.brandVar && E.s.brandVar.font) ? 'Helvetica Neue' : BRAND_FONTS[BV.font].family);
  const TAPE = bgr(BV.tape || B.tape || 'D3242E'), CREAM = bgr(BV.text || B.cream || 'FFFFFF'), TAPE_TXT = B.tapeText && !BV.text ? bgr(B.tapeText) : CREAM;
  const stillIn = (p, d) => ['-loop', '1', '-t', String(d), '-i', p];
  const fadeIn = at => `format=rgba,fade=in:st=${at}:d=0.2:alpha=1`;
  const logoIn = d => hasLogo ? ['-loop', '1', '-t', String(d), '-i', logoPath] : ['-f', 'lavfi', '-t', String(d), '-i', 'color=c=black@0.0:s=16x16,format=rgba'];
  const fin = readJson(E.p('편집/AI완성.json'));
  // 인트로·아웃트로 장면: 내가 고른 시각 (E.s.brandAt, 초). 안 고르면 인트로 = 1차 컷 맨 앞, 아웃트로 = 본편 맨 끝
  const AT = E.s.brandAt || {}, cutDur = (await probe(E.p('편집/AI1차컷.mp4'), ctx)).duration || 0;
  // 아웃트로 바탕도 1차 컷 (글자 없는 경기 화면): 본편(AI완성)에는 위 제목·선수 카드·자막·마스코트가 박혀 있어서 아웃트로 글자와 겹쳐요
  const inAt = brandAtOf(AT.intro, cutDur, IN_D, 0), outAt = brandAtOf(AT.outro, cutDur, 0.2), CUT = E.p('편집/AI1차컷.mp4');
  if (inAt > 0) ctx.log(`인트로 장면: 1차 컷 ${inAt}초부터 (내가 고름)`);
  if (outAt != null) ctx.log(`아웃트로 장면: 1차 컷 ${outAt}초 (내가 고름)`);
  const prog = progOf(E, 'aibrand', [['hook', '후크 문장 쓰기'], ['intro', '인트로 그리기'], ['outro', '아웃트로 그리기'], ['join', '붙이기'], ['done', '끝']]);
  prog({ info: [['로고', hasLogo ? '있음' : '없음 (글자로)']] });
  const short = (t, n) => String(t || '').replace(/\[\[|\]\]/g, '').length <= n;
  // 내가 직접 쓴 인트로·아웃트로 글 (비운 칸만 Claude). 전에 만든 글이 있으면 빈 칸은 그걸 써서 Claude 없이 바로 다시 그려요
  const brandStyle = { intro: 'legacy', outro: 'legacy' }, SER = null, serNo = 0;   // 틀 고정 (위 BRAND_FONTS 설명)
  const afterWork = afterWorkBrand(st), replayOutro = false;
  // 만두귀 김대리: 훅 인트로(레퍼런스 틀 그대로) 뒤에 채널 컷 1.4초 (만두 → 귀 → 김대리, outputs/assets/mandu-ear-intro-v1.mp4) → 본편. api 100 때 잘못 꺼 둔 걸 다시 켬 (api 114)
  // yt-asia: 훅 인트로 뒤에 아시아 김대리 컷 2초, 아웃트로는 그려 만드는 대신 아웃트로 영상 (못 구하면 예전처럼)
  const introLogo = null, keepLogo = introLogoOn(E), signature = afterWork ? keepLogo ? await manduIntro(root, ctx) : null : enBrand ? await brandClip(root, ctx, ASIA_INTRO, ASIA_INTRO_SHA, '아시아 인트로 컷을', '인트로 컷 없이 이어가요.') : null;
  if (afterWork) E.s.introLogo = keepLogo;   // 한 번 정해진 대로 계속 (다시 그려도 안 바뀌게)
  const logoDuration = signature ? (enBrand ? 2 : 1.4) : introLogo ? 0.9 : 0;
  const outroClip = enBrand ? await brandClip(root, ctx, ASIA_OUTRO, ASIA_OUTRO_SHA, '아시아 아웃트로 영상을', '아웃트로를 직접 그려서 이어가요.') : null;
  const outDur = outroClip ? r1((await probe(outroClip, ctx)).duration || 4.8) : OUT_D;
  const MY = E.s.brandText || {}, myI = MY.intro || {}, myO = MY.outro || {};
  const myAny = [myI.l1, myI.l2, myO.l1, myO.l2, myO.cta].some(t => String(t || '').trim());
  let prevB = null; try { prevB = readJson(E.p('편집/AI인트로아웃트로.json')); } catch {}
  const mergeMy = x => { for (const [k, o] of [['intro', myI], ['outro', myO]]) { x[k] = x[k] || {}; for (const f of ['l1', 'l2', 'cta']) if (String(o[f] || '').trim()) x[k][f] = String(o[f]).trim(); } return x; };
  // 인트로 스타일(api 178): 고른 스타일이 전과 다르면 전에 쓴 인트로 글은 모양이 안 맞아서 다시 써요 (아웃트로 글은 그대로)
  const OSTY = OST.id && OST.id !== 'card' ? OUTRO_STYLES[OST.id] : null, ISTY = IST.id ? INTRO_STYLES[IST.id] : null, inFields = ISTY && !ISTY.two ? ['l1'] : ['l1', 'l2'];
  const noOutro = !talk && koShort(E.s) && !st.en && !myO.l1 && !myO.l2 && !myO.cta && outAt == null && !OST.id;   // 한국어 쇼츠는 아웃트로를 직접 정했을 때만 붙여요 (전과 같음)
  const mineIn = inFields.every(f => String(myI[f] || '').trim()), restyled = (prevB?.introStyle || '') !== IST.id, restyledOut = (prevB?.outroStyle || '') !== OST.id && !(OST.id === 'card' && !prevB?.outroStyle && prevB?.outro?.l1);
  const directStart = talk ? !talkIn : !IST.id && koShort(E.s) && !st.en && !(inAt > 0) && !myI.l1 && !myI.l2;
  const outFields = OSTY ? (OSTY.two ? ['l1', 'l2'] : ['l1']) : afterWork ? ['l1', 'l2'] : ['l1', 'l2', 'cta'], mineOut = outFields.every(f => String(myO[f] || '').trim());
  const allMine = talk ? (!IST.id || mineIn) && (!OST.id || mineOut) : mineIn && (ISTY && noOutro || mineOut);
  let j;
  const reuse = !!E.s.brandReuse; E.s.brandReuse = false;
  const reusable = prevB?.intro && prevB?.outro && (!afterWork || prevB.afterWork);
  const reuseCopy = !allMine && (myAny || reuse) && reusable && (!restyled || mineIn || directStart) && (!restyledOut || mineOut || noOutro || talk && !talkOut);
  if (talk && !IST.id && !OST.id) { j = mergeMy({ intro: { l1: '', l2: '' }, outro: { l1: '', l2: '', cta: '' } }); ctx.log(`💬 수다 리액션: 내가 적은 ${[talkIn && '인트로', talkOut && '아웃트로'].filter(Boolean).join('·')}만 붙여요 (비운 칸은 비워 둬요).`); }
  else if (allMine || reuseCopy) {
    j = mergeMy(allMine ? { intro: {}, outro: {}, scenesAi: restyled ? undefined : prevB?.scenesAi } : JSON.parse(JSON.stringify(prevB)));
    ctx.log(allMine ? '인트로·아웃트로 글을 내가 쓴 그대로 써요 (Claude 없이).' : '내가 쓴 칸만 바꾸고 나머지는 전에 만든 글 그대로 (Claude 없이).');
  } else {
  ctx.log('Claude 가 인트로·아웃트로 후크 문장을 써요…');
  const fixed = myAny ? `\n아래 칸은 내가 정했다. 그대로 쓴다: ${JSON.stringify({ intro: myI, outro: myO })} (빈 칸만 네가 쓴다)` : '';
  const brPrompt = enBrand
    ? `${skills(ctx, ['shorts-blueprint'])}You are the editor for the English wrestling shorts channel "ASIAN WRESTLING" (${st.handle}).
Voice: Office worker in Seoul who wrestles after work ("Road to sparring Khabib"). Calm, sharp, technical, zero clickbait hype ("INSANE", "CRAZY" forbidden).
Write the intro (${IN_D}s) and outro (${OUT_D}s) hooks in ENGLISH ONLY.
Main short: frame ${JSON.stringify(fin.frame)}, captions ${JSON.stringify(fin.captions)}
First-cut info: ${JSON.stringify({ moments: plan.moments, who: plan.who })}
${storyTxt(plan)}
Facts: only A/B verified facts from ${E.p('조사/research.md')} (Read to verify). Never invent unverified names/stats.
- Intro: stops scrolling in 0.1s over the opening action. l1 = short setup (under 20 chars), l2 = sharp punch/hook (under 22 chars), wrap ONE key word in [[word]] for green tape highlight. Viewers read thumbnail, then intro, then the top title: keep one subject and reuse the title's key word, never switch to a new claim.${thumbNow(E) ? ` Existing thumbnail copy: ${JSON.stringify(thumbNow(E))}.` : ''}
- Outro: lands the takeaway. l1 = callback/insight (under 24 chars), l2 = training takeaway or next watch (under 24 chars), cta = "" (channel default "${st.outroLine}" is filled automatically).
Reply with ONE JSON object only: {"intro":{"l1":"","l2":""},"outro":{"l1":"","l2":"","cta":""}}${fixed}`
    : `${skills(ctx, ['shorts-blueprint'])}너는 한국어 ${st.genre} 쇼츠 채널${st.name ? ` "${st.name}"` : ''}${st.handle ? ` (${st.handle})` : ''}의 편집 작가다.
본편 쇼츠 앞에 붙일 인트로(${IN_D}초)와 뒤에 붙일 아웃트로(${OUT_D}초) 문장을 쓴다.
본편: 위 제목 ${JSON.stringify(fin.frame)}, 자막 ${JSON.stringify(fin.captions)}
1차 컷 정보: ${JSON.stringify({ moments: plan.moments, who: plan.who })}
${storyTxt(plan)}
${afterWork ? `[만두귀 김대리] 오프닝과 엔딩을 한 쌍으로 쓴다.
- 오프닝 l1·l2는 줄만 나눈 한 문장이다. 첫 경기 동작에서 실제 보이는 것 하나(그립·발·들어올리는 순간 등)를 짚고 끝에서 되받을 표현을 심는다. 인트로 문장에 채널 이름을 쓰지 않는다.
- 엔딩 l1은 그 표현을 자연스럽게 되받고, l2는 같은 동작을 내 체육관에 대입한 첫인칭 한마디다. 다음 훈련에서 뭘 볼지, 어디서 막힐 것 같은지, 내 몸 기준으로 뭐가 어려운지 한 가지를 말하고 끝낸다. 상투적 구독 멘트, 다음 편 예고, 댓글 질문은 쓰지 않는다.
- 내가 실제로 해봤다는 말과 훈련 결과는 내 메모에 있는 경우에만 쓴다. 메모가 없으면 다음 훈련에서 해 볼 일이나 지금 보는 장면에 대한 감상으로 쓴다.
- 내 메모 (소재 데이터): ${JSON.stringify({ keyMemo: E.s.keyMemo || '', brief: briefOf(E) })}` : '[편집 뇌] 인트로에서 서사 질문을 던지고 아웃트로에서 결말을 되받아 질문으로 돌려준다.'}
사실은 조사 파일 ${E.p('조사/research.md')} 의 A·B 등급만 쓴다 (Read 로 확인). ${st.check}
말투: ${st.tone}
${st.voice ? '화자: ' + st.voice + '\n' : ''}${SER ? `시리즈: ${SER.tag}${serNo ? ' #' + serNo : ''} (${SER.name}) — ${SER.tone} 인트로 화면에 시리즈 이름이 따로 붙으니 문장에 시리즈 이름은 쓰지 않는다.\n` : ''}- 인트로: 0.1초 만에 스크롤을 멈추게 하는 한 방. 결과·숫자·반전·질문 중 하나. 인사·채널 소개·"오늘은" 금지. l1 은 짧은 도발(10자 이내), l2 는 핵심 한 방(12자 이내). 강조 단어 하나만 [[단어]].${introOver(st) ? `
  [이어지는 말] ${ONE_STORY} 위 제목의 핵심 단어를 인트로에도 쓴다.${thumbNow(E) ? ` 이미 만든 썸네일 카피: ${JSON.stringify(thumbNow(E))}` : ''}
  이 인트로 문장은 영상 0~1초에 경기 동작 위로 크게 뜨는 제목 훅이다 (따로 된 정지 카드가 아니다). 위 제목 ${JSON.stringify(fin.frame || {})} 과 같은 훅 문장을 l1·l2 길이에 맞게 그대로 옮긴다 (업로드 제목도 이 문장으로 만든다). 위 제목이 설명형이면 같은 뜻을 의문형·과장형으로 바꾼다. ${HOOK_TITLE} 남녀 대결·체급 차이·레전드면 그 대비를 숫자로 (예: "남자 99% / [[정리하는]] 여자 레슬러", "60kg가 / [[100kg]]를 던졌다?").` : ''}
${afterWork ? '- 아웃트로 l1·l2는 14자 이내로 각각 채운다. cta는 빈 문자열로 둔다.' : `- 아웃트로: 끝까지 본 사람이 다시 보거나 구독하게 만드는 한 방. l1 은 여운/반전/질문(12자 이내), l2 는 다음 편 예고나 떡밥(12자 이내), ${st.outroLine && !String(myO.cta || '').trim() ? `cta 는 채널 고정 문장 "${st.outroLine}" 이 들어간다 (빈 문자열로 둔다)` : 'cta 는 구독 유도 한 줄(14자 이내, 예: "구독하고 다음 기술 보기")'}.`}
${ISTY ? `[인트로 스타일: ${ISTY.name}] 위의 인트로 글자 수·형식 대신 이 규칙을 따른다.
- ${ISTY.rule} [[ ]] 강조는 쓰지 않는다. 쉬운 말로 짧게, 화면에 보이는 것과 확인된 사실만.
- scenes = 인트로에 쓸 장면의 시작 시각(초) ${ISTY.n}개: ${ISTY.pick}. 1차 컷 안의 시각(0~${r1(Math.max(0, cutDur - 1))})으로 답한다. 얼굴이나 큰 움직임이 보이는 곳을 고른다.
  1차 컷 구성 (a~b = 원본 초, out = 1차 컷 초): ${JSON.stringify((plan.cuts || []).map(c => ({ a: c.a, b: c.b, out: c.out, tag: c.tag })))} (위 moments 의 t 는 원본 초다)
` : ''}${OSTY ? `[아웃트로 스타일: ${OSTY.name}] 위의 아웃트로 규칙 대신 이 규칙을 따른다.
- ${OSTY.rule} [[ ]] 강조는 쓰지 않는다.
` : ''}${talk ? '이 영상은 말이 많은 토크 영상이다. 기술 설명 말투 대신 대화처럼 쓰고, 영상에서 실제로 나온 말과 확인된 사실만 쓴다.\n' : ''}JSON 하나만 답해라: {"intro":{"l1":"","l2":""},"outro":{"l1":"","l2":"","cta":""}${ISTY ? ',"scenes":[]' : ''}}${fixed}`;
  j = await askClaude(E, ctx, brPrompt,
    x => { if (!x.intro || !x.outro) return 'intro, outro 가 있어야 해요.'; mergeMy(x);
      if (afterWork && [...inFields.map(f => x.intro[f]), ...outFields.map(f => x.outro[f])].some(line => typeof line !== 'string' || !line.trim())) return '시작과 끝 문장 두 줄씩 채워 주세요.';
      if (ISTY) { const n = f => String(x.intro[f] || '').split('/').map(t => t.trim()).filter(Boolean).length;
        if (!String(myI.l1 || '').trim() && IST.id === 'beats' && n('l1') !== 3) return 'l1 은 낱말 세 개를 " / " 로 나눠 주세요.';
        if (!String(myI.l2 || '').trim() && IST.id === 'quiz' && n('l2') !== 2) return 'l2 는 보기 두 개를 " / " 로 나눠 주세요.'; }
      const okL = (k, f, n) => String((k === 'intro' ? myI : myO)[f] || '').trim() || short(x[k][f], n);
      const [il1, il2, ol1, ol2, oc] = enBrand ? [26, 28, 30, 30, 32] : [ISTY ? 18 : 12, 14, OSTY ? 18 : 14, 14, 16];
      return !okL('intro', 'l1', il1) || !okL('intro', 'l2', il2) ? '인트로 문장이 너무 길어요.' : !okL('outro', 'l1', ol1) || !okL('outro', 'l2', ol2) || (!st.outroLine && !okL('outro', 'cta', oc)) ? '아웃트로 문장이 너무 길어요.' : ''; });
  if (ISTY) { j.scenesAi = (Array.isArray(j.scenes) ? j.scenes : []).slice(0, ISTY.n).map(t => Number.isFinite(+t) && +t >= 0 && +t < cutDur ? r1(+t) : null); delete j.scenes; }
  if (restyledOut && !restyled && reusable && !myI.l1 && !myI.l2) { j.intro = JSON.parse(JSON.stringify(prevB.intro)); j.scenesAi = prevB.scenesAi; }   // 아웃트로 스타일만 바꿨으면 인트로 글은 그대로
  if (restyled && !restyledOut && reusable && !myO.l1 && !myO.l2) j.outro = JSON.parse(JSON.stringify(prevB.outro));   // 인트로 스타일만 바꿨으면 아웃트로 글은 그대로
  mergeMy(j);
  }
  if (talk) {   // 스타일을 안 고른 쪽은 내가 적은 글만 (비운 칸은 비워 둬요)
    if (!IST.id) j.intro = { l1: myI.l1 || '', l2: myI.l2 || '' };
    if (!OST.id) j.outro = { l1: myO.l1 || '', l2: myO.l2 || '', cta: myO.cta || '' };
  }
  if (afterWork) {
    j.afterWork = true;
    j.outro.cta = String(myO.cta || (reuseCopy && j.outro.cta) || BRAND_CTA).trim();
  } else if (st.outroLine && !String(j.outro.cta || '').trim()) j.outro.cta = st.outroLine;
  if ((talk || koShort(E.s)) && !myO.cta && OST.id !== 'card') j.outro.cta='';
  const OVER = introOver(st);
  for (const k of ['intro', 'outro']) for (const f of ['l1', 'l2']) j[k][f] = String(j[k][f] || '');
  if (ISTY && !ISTY.two) j.intro.l2 = '';
  if (OSTY) { if (!OSTY.two) j.outro.l2 = ''; j.outro.cta = ''; }
  j.outroStyle = OST.id; j.introStyle = IST.id; if (!ISTY) delete j.scenesAi;
  j.style = brandStyle; if (SER) j.series = { id: brandStyle.intro, no: serNo };
  writeJson(E.p('편집/AI인트로아웃트로.json'), j);
  prog({ stage: 'intro', info: [['인트로 후크', [j.intro.l1, j.intro.l2].join(' / ')], ['아웃트로 후크', [j.outro.l1, j.outro.l2, j.outro.cta].filter(Boolean).join(' / ')]] });
  const Y = bgr(st.yellow), R = bgr(st.red), hi = t => esc(t).replace(/\[\[(.+?)\]\]/g, `{\\c${Y}}$1{\\c&HFFFFFF&}`);
  // 테이프 강조: 강조어는 외곽선 없이 테이프 위 글자색(크림 또는 먹색), 그 뒤에 테이프(tapeDraw). 아웃트로 강조어는 빨강/초록 글씨
  const hiT = (t, bord) => `{\\c${CREAM}}` + esc(t).replace(/\[\[(.+?)\]\]/, `\\h{\\c${TAPE_TXT}\\bord0\\shad0}$1{\\c${CREAM}\\bord${bord}}\\h`).replace(/\[\[|\]\]/g, '');
  const hiR = t => `{\\c${CREAM}}` + esc(t).replace(/\[\[(.+?)\]\]/g, `{\\c${B.tapeText ? Y : R}}$1{\\c${CREAM}}`);
  const ass = (d, lines) => `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Big,${BFONT},156,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,11,0,5,0,0,0,1
Style: Mid,${BFONT},100,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,9,0,5,0,0,0,1
Style: Small,${BFONT},56,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,4,0,5,0,0,0,1
Style: Tag,${BFONT},60,&H00FFFFFF&,&H000000FF&,&H002E24D3&,&H00000000&,-1,0,0,0,100,100,0,0,3,16,0,5,0,0,0,1
${TAPE ? `Style: Tape,${BFONT},76,${TAPE_TXT},&H000000FF&,${TAPE},&H00000000&,-1,0,0,0,100,100,0,0,3,16,0,5,0,0,0,1\n` : ''}
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${lines.filter(Boolean).map(([a, sty, txt, layer = 1, end = d]) => `Dialogue: ${layer},${ts(a)},${ts(end)},${sty},,0,0,0,,${txt}`).join('\n')}
`;
  const q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"), fd = q(captionFontDir(E));
  // 한 줄이 화면 폭(약 960px)을 넘지 않게 글자 크기를 줄여요 (한글 한 글자 ≈ 글자 크기 1칸, 띄어쓰기 ≈ 0.35칸)
  const fit = (t, base) => { const n = [...String(t).replace(/\[\[|\]\]/g, '')].reduce((a, c) => a + (c === ' ' ? 0.35 : /[ -~]/.test(c) ? 0.6 : 1), 0); return Math.min(base, Math.floor(960 / Math.max(1, n))); };
  const pop = (x, y, t, base) => `{\\an5\\pos(${x},${y})\\fs${fit(t, base)}\\fscx130\\fscy130\\t(0,140,\\fscx100\\fscy100)}`;
  // 작업판에서 옮긴 글: 자리·크기·세로쓰기·내려오기. 안 옮긴 글은 pop 그대로
  const LAY = normalizeBrandLay(E.s.brandLay);
  // 영어판은 글이 길어져서: 높이만 따르고 가로 가운데 · 화면 폭에 맞는 크기 · 가로쓰기
  if (E.s.englishOutput) for (const [k, t] of [['i1', j.intro.l1], ['i2', j.intro.l2], ['o1', j.outro.l1], ['o2', j.outro.l2], ['cta', j.outro.cta]]) if (LAY[k]) LAY[k] = { ...LAY[k], x: 540, v: false, s: fit(t, LAY[k].s) };
  const layH = (k, t) => { const l = LAY[k]; return l.v ? [...String(t).replace(/\[\[|\]\]/g, '')].reduce((a, c) => a + (c === ' ' ? 0.5 : 1), 0) * l.s : l.s; }, layDrop = (k, t) => LAY[k]?.m === 'down' ? LAY[k].y + Math.ceil(layH(k, t) / 2) + 40 : 0;
  const put = (k, x, y, t, base) => { const l = LAY[k]; if (!l) return pop(x, y, t, base); const dr = layDrop(k, t);
    return dr ? `{\\an5\\move(${l.x},${l.y - dr},${l.x},${l.y},0,${LAY_DROP})\\fs${l.s}}` : `{\\an5\\pos(${l.x},${l.y})\\fs${l.s}\\fscx130\\fscy130\\t(0,140,\\fscx100\\fscy100)}`; };
  // 세로쓰기: 한 글자에 한 줄 (띄어쓰기는 반 칸), 강조어는 색으로
  const vert = (t, body, hot) => { let on = false; const o = []; for (const p of String(t).split(/(\[\[|\]\])/)) { if (p === '[[') { on = true; continue; } if (p === ']]') { on = false; continue; } for (const c of p) o.push(c === ' ' ? '' : `{\\c${on ? hot : body}}${esc(c)}`); } return o.join('\\N'); };
  const inkOf = (k, t, body, hot, flat) => LAY[k]?.v ? vert(t, body, hot) : flat;
  const ctaTag = (x, y, base, extra) => { const l = LAY.cta, t = j.outro.cta, dr = l ? layDrop('cta', t) : 0; return `{\\an5${l ? dr ? `\\move(${l.x},${l.y - dr},${l.x},${l.y},0,${LAY_DROP})` : `\\pos(${l.x},${l.y})` : `\\pos(${x},${y})`}${extra}${l || base ? `\\fs${l ? l.s : base}` : ''}}` + (l?.v ? [...String(t)].map(c => c === ' ' ? '' : esc(c)).join('\\N') : esc(t)); };
  const logoF = (size, at) => TAPE ? `scale=${size}:-2,format=rgba,fade=in:st=${at}:d=0.2:alpha=1`
    : `scale=w='${size}*min(1\\,0.55+max(0\\,t-${at})*3)':h=-1:eval=frame,format=rgba,fade=in:st=${at}:d=0.15:alpha=1`;
  // 선택형 스타일: 미리보기와 같은 좌표. 기존 테이프형은 아래 경로를 그대로 써요.
  async function renderBrandPart(part, style) {
    const intro = part === 'intro', d = intro ? IN_D : OUT_D, text = j[part];
    const isImpact = style === 'impact', isAnalysis = style === 'analysis';
    const red = '&H4640ED&', white = '&HF5F5F5&';
    const ink = t => String.raw`{\c${white}}` + esc(t).replace(/\[\[(.+?)\]\]/g, (_, word) => String.raw`{\c${red}}${word}{\c${white}}`);
    const line = (t, y, size, accent = false, center = false) => [0, 'Mid', String.raw`{\an${center ? 5 : 7}\pos(${center ? 540 : 84},${y})\fs${fit(t, size)}\bord${OVER && intro ? 6 : 0}\shad1${OVER && intro ? '' : '\\fad(100,0)'}${accent ? String.raw`\c` + red : ''}}` + (accent ? esc(t).replace(/\[\[|\]\]/g, '') : ink(t))];
    const name = st.name || '', handle = st.handle || '';
    const lines = isImpact
      ? [line(text.l1, 330, 112, false, true), line(text.l2, 510, 144, true, true), line(name, 1500, 64, false, true), line(handle, 1590, 38, false, true)]
      : [line(isAnalysis ? 'REPLAY / BREAKDOWN' : '', 170, 34), line(text.l1, isAnalysis ? 260 : 230, 88), line(text.l2, isAnalysis ? 390 : 370, 102), line(name, 1530, 60), line(handle, 1620, 36)];
    if (!intro && text.cta) lines.push(line(text.cta, 1420, 44, false, isImpact));
    const assPath = E.p(intro ? '편집/AI인트로.ass' : '편집/AI아웃트로.ass');
    fs.writeFileSync(assPath, chPal(E, ass(d, lines)));
    const input = CUT;
    const offset = intro ? ['-ss', String(inAt)] : outAt != null ? ['-ss', String(Math.min(outAt, Math.max(0, cutDur - d)))] : ['-sseof', '-' + d];
    const bg = isAnalysis
      ? `scale=${W}:${H},drawbox=x=0:y=0:w=iw:h=470:color=black@0.85:t=fill,drawbox=x=84:y=220:w=120:h=6:color=0xED4046:t=fill`
      : `crop=${W}:${layOf(st).vh}:0:${layOf(st).vy},scale=-2:${H},crop=${W}:${H},eq=brightness=-0.14,drawbox=x=0:y=0:w=iw:h=650:color=black@0.28:t=fill`;
    // 짧은 입력은 마지막 프레임/무음으로 채워도 정확한 길이를 유지해요.
    await ff([...offset, '-i', input, '-filter_complex',
      `[0:v]setpts=PTS-STARTPTS,${bg},tpad=stop_mode=clone:stop_duration=${d},trim=duration=${d},fps=30,setsar=1,subtitles=filename='${q(assPath)}':fontsdir='${fd}',format=yuv420p[v];[0:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${d},afade=t=out:st=${d - 0.2}:d=0.2[a]`,
      '-map', '[v]', '-map', '[a]', '-t', String(d), '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', E.p(intro ? '편집/AI인트로.mp4' : '편집/AI아웃트로.mp4')], liveCtx(ctx, E, 'aibrand', `${intro ? '인트로' : '아웃트로'} · ${style}`, d, prog));
  }
  // 시리즈 인트로 3종: 🔍 BREAKDOWN 필름룸(흑백 격자·빨간 꼬리표) / 🔥 NO WAY 노란 도장 쾅 + 화면 흔들림 / 😂 9-TO-5 REACTS 파란 꼬리표 + 캐릭터 말풍선
  async function renderSeriesIntro(id) {
    const S = SERIES[id], d = IN_D, T = j.intro, tag = S.tag + (serNo ? ' #' + serNo : ''), C = bgr(S.color), INK = bgr(S.ink), WHT = '&HFFFFFF&', BLK = '&H000000&';
    const plain = t => esc(t).replace(/\[\[|\]\]/g, ''), mark = (t, c, back) => esc(t).replace(/\[\[(.+?)\]\]/g, `{\\c${c}}$1{\\c${back}}`).replace(/\[\[|\]\]/g, '');
    const fitW = (t, base, w) => { const n = [...String(t).replace(/\[\[|\]\]/g, '')].reduce((a, c) => a + (c === ' ' ? 0.35 : /[ -~]/.test(c) ? 0.6 : 1), 0); return Math.min(base, Math.floor(w / Math.max(1, n * 0.7))); };   // 이 글꼴은 한 글자가 글자 크기의 약 0.7칸
    const popS = (t, fs, max) => { const n = [...plain(t)].reduce((a, c) => a + (c === ' ' ? 0.35 : /[ -~]/.test(c) ? 0.6 : 1), 0), p = Math.max(100, Math.min(max, Math.floor(1030 / Math.max(1, n * 0.7 * fs) * 100))); return `\\fscx${p}\\fscy${p}`; };   // 커진 채 시작해도 화면 밖으로 안 나가게
    const tagBox = (x, y, an, size, rot = 0, popIn = false) => [0, 'Tag', `{\\an${an}\\pos(${x},${y})\\fs${size}\\c${INK}\\3c${C}\\bord${Math.round(size * 0.28)}${rot ? `\\frz${rot}` : ''}${popIn ? '\\fscx170\\fscy170\\t(0,130,\\fscx100\\fscy100)' : '\\fad(90,0)'}}` + esc(tag)];
    const mascot = brandFile(root, B.mascot), crop = `crop=${W}:${layOf(st).vh}:0:${layOf(st).vy},scale=-2:${H},crop=${W}:${H}`;
    let lines, vf, extra = [];
    if (id === 'breakdown') {
      lines = [tagBox(84, 190, 7, 84),
        [0.05, 'Small', `{\\an9\\pos(996,200)\\fs52\\alpha&H40&\\bord3}▶ REPLAY  0.5x`],
        [0.08, 'Mid', `{\\an7\\move(40,340,84,340,0,180)\\fs${fitW(T.l1, 140, 920)}\\bord7\\fad(120,0)}` + mark(T.l1, C, WHT)],
        [0.2, 'Big', `{\\an7\\move(40,510,84,510,0,180)\\fs${fitW(T.l2, 196, 860)}\\c${C}\\bord9\\fad(120,0)}` + plain(T.l2)],
        [0.5, 'Small', `{\\an1\\pos(84,1840)\\fs52\\bord3\\fad(150,0)}${esc([st.name, st.handle].filter(Boolean).join('  ·  '))}`]];
      vf = `[0:v]${crop},scale=w='${W}*(1+0.035*t)':h=-2:eval=frame,crop=${W}:${H},eq=saturation=0.45:brightness=-0.2:contrast=1.08,drawgrid=w=108:h=108:t=1:c=white@0.07,drawbox=x=0:y=0:w=iw:h=760:color=black@0.5:t=fill,drawbox=x=84:y=298:w=170:h=7:color=0x${S.color}:t=fill,fps=30,setsar=1`;
    } else if (id === 'noway') {
      lines = [[0.1, 'Tag', tagBox(540, 340, 5, 150, -5, true)[2]],
        [0.28, 'Mid', `{\\an5\\pos(540,600)\\fs${fitW(T.l1, 150, 900)}\\bord10${popS(T.l1, fitW(T.l1, 150, 900), 130)}\\t(0,140,\\fscx100\\fscy100)}` + mark(T.l1, C, WHT)],
        [0.4, 'Big', `{\\an5\\pos(540,800)\\fs${fitW(T.l2, 210, 880)}\\c${C}\\bord13${popS(T.l2, fitW(T.l2, 210, 880), 140)}\\t(0,140,\\fscx100\\fscy100)}` + plain(T.l2)],
        [0.6, 'Small', `{\\an2\\pos(540,1840)\\fs52\\bord3}${esc([st.name, st.handle].filter(Boolean).join('  ·  '))}`]];
      // 도장이 찍히는 순간(0.1~0.45초) 화면이 흔들려요
      vf = `[0:v]${crop},scale=w='${W + 60}*(1+0.06*t)':h=-2:eval=frame,crop=${W}:${H}:x='(iw-${W})/2+if(between(t,0.1,0.45),14*sin(t*95),0)':y='(ih-${H})/2+if(between(t,0.1,0.45),11*cos(t*120),0)',eq=saturation=1.35:brightness=-0.1:contrast=1.1,fade=in:st=0:d=0.16:color=white,drawbox=x=0:y=0:w=iw:h=920:color=black@0.32:t=fill,fps=30,setsar=1`;
    } else {   // reacts
      const bub = fitW(T.l2, 120, 620);
      lines = [tagBox(84, 170, 7, 80),
        [0.05, 'Mid', `{\\an7\\pos(84,300)\\fs${fitW(T.l1, 132, 920)}\\bord8\\fad(100,0)}` + mark(T.l1, C, WHT)],
        [0.55, 'Tag', `{\\an5\\pos(${mascot ? 640 : 540},${mascot ? 1120 : 1300})\\fs${bub}\\c${BLK}\\3c${WHT}\\bord${Math.round(bub * 0.42)}\\frz2\\fscx60\\fscy60\\t(0,140,\\fscx100\\fscy100)}` + plain(T.l2)],
        mascot ? [0.55, 'Small', `{\\an7\\pos(${mascot ? 470 : 380},${mascot ? 1160 : 1340})\\p1\\c${WHT}\\bord0\\shad0}m 0 0 l 110 0 l 10 120{\\p0}`, 0] : null];
      vf = `[0:v]${crop},eq=brightness=-0.05:saturation=1.1,drawbox=x=0:y=0:w=iw:h=520:color=black@0.45:t=fill,fps=30,setsar=1`;
      if (mascot) { extra = ['-loop', '1', '-t', String(d), '-i', mascot];
        vf += `[bg];[1:v]scale=760:-1,format=rgba,fade=in:st=0.25:d=0.1:alpha=1[ms];[bg][ms]overlay=x='-60':y='H-h+40+max(0\\,0.42-t)*1500':eval=frame`; }   // 아래에서 쑥 올라와요
    }
    if (OVER) { lines = lines.map(l => l && l[1] !== 'Small' ? [0, l[1], String(l[2]).replace(/\\fad\(\d+,0\)/g, ''), ...l.slice(3)] : l); vf = vf.replace(',fade=in:st=0:d=0.16:color=white', ''); }   // 0초 첫 프레임부터 훅 글자 + 동작 (흰 섬광 없이)
    const assPath = E.p('편집/AI인트로.ass');
    fs.writeFileSync(assPath, chPal(E, ass(d, lines.filter(Boolean))));
    ctx.log(`시리즈 인트로 그리는 중… (${tag})`);
    await ff(['-ss', String(inAt), '-t', String(d), '-i', E.p('편집/AI1차컷.mp4'), ...extra, '-filter_complex',
      `${vf},tpad=stop_mode=clone:stop_duration=${d},trim=duration=${d},subtitles=filename='${q(assPath)}':fontsdir='${fd}',format=yuv420p[v];[0:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${d},afade=t=out:st=${d - 0.3}:d=0.3[a]`,
      '-map', '[v]', '-map', '[a]', '-t', String(d), '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', E.p('편집/AI인트로.mp4')], liveCtx(ctx, E, 'aibrand', `시리즈 인트로 · ${tag}`, d, prog));
  }
  if (ISTY) {
    ctx.log(`인트로 스타일: ${ISTY.name}`);
    await renderIntroStyle(E, liveCtx(ctx, E, 'aibrand', `인트로 · ${ISTY.name}`, IN_D, prog), { style: IST.id, l1: j.intro.l1, l2: j.intro.l2, scenes: introScenes(IST, plan, cutDur, j.scenesAi), out: E.p('편집/AI인트로.mp4') });
  } else if (SER) await renderSeriesIntro(brandStyle.intro);
  else if (brandStyle.intro !== 'legacy') await renderBrandPart('intro', brandStyle.intro);
  else {
  // 인트로: 본편 인트로 장면을 꽉 채워 살짝 줌인 + 흰 섬광 + 후크 2줄 + 로고
  const inAss = E.p('편집/AI인트로.ass');
  const tapeAt = (k, a, y, t, base) => { const l = LAY[k], d = TAPE && !l?.v && (l ? tapeDraw(t, l.y, l.s, TAPE, l.x, layDrop(k, t)) : tapeDraw(t, y, fit(t, base), TAPE)); return d ? [a + 0.14, 'Small', d, 0] : null; };
  // 경기(동작 위 인트로): 두 줄 다 0초부터, 핸들·채널 이름은 빼요 (오른쪽 아래 마스코트 띠에 @핸들이 있어요)
  const inLines = TAPE ? [[0, 'Mid', put('i1', 540, 460, j.intro.l1, 100) + inkOf('i1', j.intro.l1, CREAM, TAPE, hiT(j.intro.l1, 9))], tapeAt('i1', 0, 460, j.intro.l1, 100), [0.12, 'Big', put('i2', 540, 640, j.intro.l2, 156) + inkOf('i2', j.intro.l2, CREAM, TAPE, hiT(j.intro.l2, 11))], tapeAt('i2', 0.12, 640, j.intro.l2, 156)]
    : [[0, 'Mid', put('i1', 540, 460, j.intro.l1, 100) + inkOf('i1', j.intro.l1, '&HFFFFFF&', Y, hi(j.intro.l1))], [0.12, 'Big', put('i2', 540, 640, j.intro.l2, 156) + inkOf('i2', j.intro.l2, Y, '&HFFFFFF&', `{\\c${Y}}` + hi(j.intro.l2))]];
  const headline = introLogo ? [   // 채널 컷(signature)이 있어도 훅 글자는 레퍼런스 틀 그대로
    [0, 'Mid', pop(540, 850, j.intro.l1, 105) + hiR(j.intro.l1)],
    [0, 'Big', pop(540, 1000, j.intro.l2, 142) + hiR(j.intro.l2)],
  ] : null;
  fs.writeFileSync(inAss, chPal(E, ass(IN_D, headline || inLines.filter(Boolean).map(l => [0, ...l.slice(1)]))));
  ctx.log('인트로 그리는 중…');
  const inHd = '[lv]';
  await ff(['-ss', String(inAt), '-t', String(IN_D), '-i', E.p('편집/AI1차컷.mp4'), ...logoIn(IN_D), '-filter_complex',
    `[0:v]crop=${W}:${VH}:0:${VY},scale=w='${H}*16/9*(1+0.05*t)':h=-2:eval=frame,crop=${W}:${H},eq=brightness=-0.05:saturation=1.15,fps=30,setsar=1[bg];` +
    '[bg]null[lv];' + `${inHd}subtitles=filename='${q(inAss)}':fontsdir='${fd}',format=yuv420p[v];` +
    `[0:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=out:st=${IN_D - 0.3}:d=0.3[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(IN_D), '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', E.p('편집/AI인트로.mp4')], liveCtx(ctx, E, 'aibrand', '인트로 그리는 중', IN_D, prog));
  }
  // 고정 틀(레퍼런스 쇼츠): 인트로 오른쪽 아래에 늘 채널 마스코트(+@핸들 띠)를 얹어요. 화면 틀(mat·full…)과 상관없이 (아래에서 쑥 올라와요)
  const cornerPath = brandFile(root, B.corner, B.mascot);
  if (cornerPath && !ISTY) {   // 인트로 스타일은 화면을 꽉 채운 틀이라 마스코트를 얹지 않아요
    const tmpI = E.p('편집/AI인트로_마스코트.mp4');
    await ff(['-i', E.p('편집/AI인트로.mp4'), '-loop', '1', '-t', String(IN_D), '-i', cornerPath, '-filter_complex',
      `[1:v]scale=${MASCOT.w}:-1,format=rgba[mk];[0:v][mk]overlay=x=${MASCOT.x}:y='${MASCOT.y}+${MASCOT.rise}*pow(max(0,1-t/0.45),2)':eval=frame:shortest=1,format=yuv420p[v]`,
      '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'copy', tmpI], ctx);
    fs.renameSync(tmpI, E.p('편집/AI인트로.mp4'));
  }
  await prog.snap(ctx, '편집/AI인트로.mp4', IN_D * 0.6, '인트로');
  if (signature) {
    const introPath = E.p('편집/AI인트로.mp4');
    const tmpIntro = E.p('편집/AI인트로_만두귀.mp4');
    await ff(['-i', introPath, '-i', signature, '-filter_complex',
      `[0:v]setpts=PTS-STARTPTS,setsar=1,format=yuv420p[hook];[0:a]aresample=48000,aformat=channel_layouts=stereo[hooka];` +
      `[1:v]scale=${W}:${H}:flags=lanczos,fps=30,setsar=1,format=yuv420p[logo];[1:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${logoDuration}[sting];` +
      '[hook][hooka][logo][sting]concat=n=2:v=1:a=1[v][a]',
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', tmpIntro], ctx);
    fs.renameSync(tmpIntro, introPath);
    await prog.snap(ctx, '편집/AI인트로.mp4', IN_D + 1.15, enBrand ? '아시아 채널 컷' : '만두귀 채널 컷');
  } else if (introLogo) {
    const introPath = E.p('편집/AI인트로.mp4');
    const tmpIntro = E.p('편집/AI인트로_로고.mp4');
    const mascot = brandFile(root, '브랜드/matstory_mascot_cutout.png');
    const sting = brandFile(root, '소리/시그니처/matstory_sting.wav');
    const art = mascot || introLogo;
    const logoAss = E.p('편집/AI로고.ass');
    const pulse = (radius, color, alpha) => {
      const handle = Math.round(radius * 0.5523);
      const circle = `m 0 -${radius} b ${handle} -${radius} ${radius} -${handle} ${radius} 0 b ${radius} ${handle} ${handle} ${radius} 0 ${radius} b -${handle} ${radius} -${radius} ${handle} -${radius} 0 b -${radius} -${handle} -${handle} -${radius} 0 -${radius}`;
      return [0, 'Mid', String.raw`{\an7\pos(540,743)\1a&HFF&\3a&H${alpha}&\3c${color}\bord5\shad0\fscx65\fscy65\t(0,190,\fscx100\fscy100)\p1}` + circle, 0];
    };
    const stroke = String.raw`{\an7\move(406,1306,506,1306,90,240)\c${bgr('EF303A')}\bord0\shad0\p1}m 0 0 l 68 0 68 9 0 9`;
    const name = (text, y, delay) => [delay, 'Big', String.raw`{\an5\move(540,${y+65},540,${y},0,145)\c${CREAM}\3c${CREAM}\bord3\shad0\fs176\fscx110\fscy110\t(0,145,\fscx100\fscy100)}` + text, 2];
    fs.writeFileSync(logoAss, chPal(E, ass(logoDuration, [
      pulse(372, bgr('70262B'), '65'), pulse(282, bgr('EF303A'), '23'),
      name('만두귀', 1040, 0.03), name('김대리', 1207, 0.10), [0.09, 'Mid', stroke, 2],
    ])));
    await ff(['-i', introPath, ...stillIn(art, logoDuration),
      ...(sting ? ['-i', sting] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
      '-filter_complex', `[0:v]setsar=1,format=yuv420p[hook];[0:a]aresample=48000,aformat=channel_layouts=stereo[hooka];` +
        `color=c=0x100E11:s=${W}x${H}:r=30:d=${logoDuration},subtitles=filename='${q(logoAss)}':fontsdir='${fd}'[mat];` +
        `[1:v]fps=30,scale=${mascot ? 436 : 330}:-2,format=rgba[mark];` +
        `[mat][mark]overlay=x=(W-w)/2:y='743-h/2+155*pow(max(0,1-t/0.18),2)':eval=frame,setsar=1,format=yuv420p[logo];` +
        `[2:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.7,apad,atrim=duration=${logoDuration}[sting];` +
        '[hook][hooka][logo][sting]concat=n=2:v=1:a=1[v][a]',
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', tmpIntro], ctx);
    fs.renameSync(tmpIntro, introPath);
    await prog.snap(ctx, '편집/AI인트로.mp4', IN_D + logoDuration / 2, '채널 로고 컷');
  }
  prog({ stage: 'outro' });
  if (outroClip) {
    ctx.log(`아웃트로 영상 붙일 준비 중… (${outDur}초)`);
    await ff(['-i', outroClip, '-vf', `scale=${W}:${H}:flags=lanczos,fps=30,setsar=1,format=yuv420p`, '-af', 'aresample=48000,aformat=channel_layouts=stereo',
      '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', E.p('편집/AI아웃트로.mp4')], liveCtx(ctx, E, 'aibrand', '아웃트로 영상 준비 중', outDur, prog));
  } else if (OSTY) {
    ctx.log(`아웃트로 스타일: ${OSTY.name}`);
    await renderIntroStyle(E, liveCtx(ctx, E, 'aibrand', `아웃트로 · ${OSTY.name}`, OUT_D, prog), { style: OST.id, l1: j.outro.l1, l2: j.outro.l2, scenes: outroScenes(outAt, cutDur), out: E.p('편집/AI아웃트로.mp4'), outro: true });
  } else if (replayOutro) {
    const outAss = E.p('편집/AI아웃트로.ass');
    const beat = 0.95;
    const caption = (text, size) => String.raw`{\an5\pos(540,690)\fs${fit(text, size)}}` + hiR(text);
    const lines = [[0, 'Mid', caption(j.outro.l1, 94), 1, beat], [beat, 'Mid', caption(j.outro.l2, 108)]];
    if (j.outro.cta) lines.push([beat, 'Small', String.raw`{\an5\pos(540,830)}` + esc(j.outro.cta)]);
    fs.writeFileSync(outAss, chPal(E, ass(OUT_D, lines)));
    const input = CUT;
    const start = outAt == null ? inAt : Math.min(outAt, Math.max(0, cutDur - OUT_D));
    const crop = '';
    await ff(['-ss', String(start), '-i', input, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-vf', `${crop}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},tpad=stop_mode=clone:stop_duration=${OUT_D},fps=30,setsar=1,subtitles=filename='${q(outAss)}':fontsdir='${fd}',format=yuv420p`,
      '-map', '0:v', '-map', '1:a', '-t', String(OUT_D), '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', E.p('편집/AI아웃트로.mp4')],
    liveCtx(ctx, E, 'aibrand', '첫 장면을 훈련 한마디로 되받는 중', OUT_D, prog));
  } else if (brandStyle.outro !== 'legacy') {
    await renderBrandPart('outro', brandStyle.outro);
  } else {
  const outAss = E.p('편집/AI아웃트로.ass');
  fs.writeFileSync(outAss, chPal(E, ass(OUT_D, TAPE ? [[0, 'Mid', put('o1', 540, 300, j.outro.l1, 92) + inkOf('o1', j.outro.l1, CREAM, B.tapeText ? Y : R, hiR(j.outro.l1))], [0.15, 'Mid', put('o2', 540, 420, j.outro.l2, 92) + inkOf('o2', j.outro.l2, CREAM, B.tapeText ? Y : R, hiR(j.outro.l2))],
      j.outro.cta && [0.7, 'Tape', ctaTag(540, 1460, fit(j.outro.cta, 76), LAY.cta?.v ? '' : '\\frz1.5')], ...(st.handle && !handleImg ? [[0.7, 'Small', `{\\an5\\pos(540,1590)}${esc(st.handle)}`]] : []), ...(!hasLogo && st.name ? [[0.3, 'Big', `{\\an5\\pos(540,810)}${esc(st.name)}`]] : [])]
    : [[0, 'Mid', put('o1', 540, 360, j.outro.l1, 100) + inkOf('o1', j.outro.l1, '&HFFFFFF&', Y, hi(j.outro.l1))], [0.15, 'Mid', put('o2', 540, 470, j.outro.l2, 100) + inkOf('o2', j.outro.l2, Y, '&HFFFFFF&', `{\\c${Y}}` + hi(j.outro.l2))],
    [0.7, 'Mid', ctaTag(540, 1420, 0, `\\3c${st.cta ? bgr(st.cta) : R}\\bord10`)], ...(st.handle ? [[0.7, 'Small', `{\\an5\\pos(540,1540)}${esc(st.handle)}`]] : []), ...(!hasLogo && st.name ? [[0.3, 'Big', `{\\an5\\pos(540,930)}${esc(st.name)}`]] : [])])));
  ctx.log('아웃트로 그리는 중…');
  // 채널 애셋이 있으면: 프로필(가운데 위) + 배너 문구 MAT STORY · AFTER WORK. ON THE MAT. + 핸들 (입력 3·4번)
  const outX = TAPE ? [lockImg, handleImg].filter(Boolean) : [];
  // 1차 컷에서 실제 그림이 있는 칸(검은 띠 빼고)을 찾아 화면을 꽉 채워 흐려요 (레퍼런스처럼 아웃트로 전체가 경기 장면). 못 찾으면 틀의 경기 화면 칸
  let outBox = `crop=${W}:${layOf(st).vh}:0:${layOf(st).vy}`;
  try { const { err } = await run(FFMPEG, ['-hide_banner', ...(outAt != null ? ['-ss', String(outAt)] : ['-sseof', '-1']), '-i', CUT, '-vf', 'cropdetect=24:2:0', '-frames:v', '8', '-f', 'null', '-'], ctx);
    const m = [...String(err).matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].pop(); if (m && +m[1] >= 200 && +m[2] >= 200) outBox = `crop=${m[1]}:${m[2]}:${m[3]}:${m[4]}`; } catch {}
  const outOv = outX.map((p, i) => `[${3 + i}:v]${fadeIn(p === lockImg ? 0.45 : 0.7)}[x${i}];[o${i}][x${i}]overlay=x='(W-w)/2':y='${p === lockImg ? 1190 : 1590}-h/2'[o${i + 1}];`).join('');
  await ff([...(outAt != null ? ['-ss', String(outAt)] : ['-sseof', '-0.2']), '-i', CUT, ...logoIn(OUT_D), '-f', 'lavfi', '-t', String(OUT_D), '-i', 'anullsrc=r=48000:cl=stereo', ...outX.flatMap(p => stillIn(p, OUT_D)), '-filter_complex',
    `[0:v]trim=end_frame=1,loop=loop=-1:size=1,trim=duration=${OUT_D},setpts=PTS-STARTPTS,${outBox},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2,eq=brightness=-0.32,fps=30,setsar=1[bg];` +
    `[1:v]${logoF(TAPE ? 420 : 660, 0.3)}[lg];[bg][lg]overlay=x='(W-w)/2':y='${TAPE ? 810 : 930}-h/2':eval=frame[o0];${outOv}[o${outX.length}]subtitles=filename='${q(outAss)}':fontsdir='${fd}',fade=out:st=${OUT_D - 0.25}:d=0.25,format=yuv420p[v]`,
    '-map', '[v]', '-map', '2:a', '-t', String(OUT_D), '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', E.p('편집/AI아웃트로.mp4')], liveCtx(ctx, E, 'aibrand', '아웃트로 그리는 중', OUT_D, prog));
  }
  await prog.snap(ctx, '편집/AI아웃트로.mp4', outDur * 0.7, '아웃트로');
  prog({ stage: 'join' });
  // 동작 위 인트로(OVER)는 본편 첫 2.2초를 대신해요. 인트로 장면을 다른 곳에서 골랐으면 본편은 처음부터 다 붙여요 (첫 장면을 잃지 않게)
  const directEnd = directStart && noOutro;
  if(directStart) {
    const output=E.p('편집/AI최종.mp4');
    if(directEnd) fs.copyFileSync(E.p(MAIN),output);
    else await ff(['-i',E.p(MAIN),'-i',E.p('편집/AI아웃트로.mp4'),'-filter_complex',
      '[0:v]fps=30,setsar=1[v0];[1:v]fps=30,setsar=1[v1];[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[v][a]',
      '-map','[v]','-map','[a]','-c:v','libx264','-preset','veryfast','-crf','19','-c:a','aac',output],ctx);
    ctx.log('한국어 쇼츠 · 첫 동작부터 바로 시작');
    prog({stage:'done',live:null,info:[['길이',directEnd?'본편 그대로':'본편 + 직접 설정한 엔딩']]});
    return;
  }
  const overCut = OVER && !(inAt > 0) && !ISTY, skipOut = !!ISTY && noOutro;
  ctx.log(overCut ? `본편 첫 ${IN_D}초를 훅 글자 얹은 장면으로 바꾸고 아웃트로 붙이는 중…` : skipOut ? '인트로 + 본편 붙이는 중…' : '인트로 + 본편 + 아웃트로 붙이는 중…');
  if (talk && !talkOut) {   // 수다 리액션에 인트로 글만 적었을 때: 웃음 꼬리가 마무리니까 아웃트로는 안 붙여요
    await ff(['-i', E.p('편집/AI인트로.mp4'), ...(overCut ? ['-ss', String(IN_D)] : []), '-i', E.p(MAIN), '-filter_complex',
      [0, 1].map(i => `[${i}:v]fps=30,scale=${W}:${H},setsar=1,format=yuv420p[v${i}];[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`).join(';') + ';[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]',
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', E.p('편집/AI최종.mp4')], ctx);
    ctx.log('완성: 편집/AI최종.mp4 (인트로 + 본편)');
    prog({ stage: 'done', live: null, info: [['길이', '인트로 + 본편']] });
    return;
  }
  const norm = i => `[${i}:v]fps=30,scale=${W}:${H},setsar=1,format=yuv420p[v${i}];[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`;
  await ff(['-i', E.p('편집/AI인트로.mp4'), ...(overCut ? ['-ss', String(IN_D)] : []), '-i', E.p(MAIN), ...(skipOut ? [] : ['-i', E.p('편집/AI아웃트로.mp4')]), '-filter_complex',
    skipOut ? `${norm(0)};${norm(1)};[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]` : `${norm(0)};${norm(1)};${norm(2)};[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[v][a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', E.p('편집/AI최종.mp4')], liveCtx(ctx, E, 'aibrand', '인트로 + 본편 + 아웃트로 붙이는 중', (overCut ? 0 : IN_D) + logoDuration + (skipOut ? 0 : outDur) + plan.duration, prog));
  const lenTxt = overCut ? `본편 ${plan.duration}초 (첫 ${IN_D}초에 훅 글자) + 아웃트로 ${outDur}초` : `인트로 ${IN_D}초 + 본편 ${plan.duration}초${skipOut ? '' : ` + 아웃트로 ${outDur}초`}`;
  const totalTxt = logoDuration ? `${lenTxt} · 인트로 뒤 ${enBrand ? '채널 컷' : '로고'} ${logoDuration}초 추가` : lenTxt;
  ctx.log(`완성: 편집/AI최종.mp4 (${totalTxt})`);
  prog({ stage: 'done', live: null, info: [['길이', totalTxt]] });
}

// ---------- 7. 썸네일: 예쁘게 말고 3단 원색 대비 (상단 노랑 카피 / 액션·리액션 위아래 2분할 / 하단 빨강·파랑 반전 카피) ----------
// 쇼츠 크기 1080x1920, 쇼츠 목록에서 잘 보이는 배치 (레퍼런스: 검은 바탕 위에 화면 폭을 꽉 채우는 큰 카피 → 그 아래 장면).
// 목록 카드는 위아래를 조금 잘라서 (약 9:14) 글자는 y 160 아래에 둬요. 장면 띠는 본편 경기 화면과 같은 높이 (y 680~1440)
const TW = 1080, TH = 1920, TY = 300, BB = [455, 175], VB = [680, 760];   // TY = 상단 카피 가운데 y, BB/VB = [시작 y, 높이]
// 채널 포스터 썸네일 (2026-12 사용자 지정 레퍼런스 @magseek 쇼츠): 장면 하나 꽉(대비 세게·따뜻한 시네마 톤) + 아래 1/3 에 두 줄 제목
// (1줄 흰 수식어, 2줄 핵심 단어 크게 강조색 + 강조 모양: 밑줄·테이프·형광펜·외곽선) · 프로필·채널명·막대·작은 줄 없음. [[단어]] 가 있으면 그 단어만 강조. 예: "멈출 줄 모르는 / [[폭주]]", "심판의 목을 / [[조른 이유]]".
// 글꼴이 맥에 없어서 크롬으로 그려요 (웹 글꼴). 크롬이 없거나 실패하면 null → 기본 3단 배치로 그려요
// 포스터 제목 한글 글꼴 (작업판에서 골라요). 사용자가 견본 12개 중 고른 5개 · 모두 무료·상업 이용 가능 (눈누 jsDelivr 웹폰트, file = 글꼴 파일 주소) css = 불러올 주소, ls = 190px 기준 자간, lh = 줄 간격
export const THUMB_FONTS = {
  paperlogy: { name: '페이퍼로지 9 Black', family: "'FN Paperlogy'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/2408-3@1.0/Paperlogy-9Black.woff2' },
  jalnan: { name: '여기어때 잘난체', family: "'FN Jalnan'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_four@1.2/JalnanOTF00.woff' },
  aggro: { name: 'SB 어그로체', family: "'FN SBAggro'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_2108@1.1/SBAggroB.woff' },
  monsori: { name: '티몬 몬소리', family: "'FN Monsori'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_two@1.0/TmonMonsori.woff' },
  scoredream: { name: '에스코어 드림 9', family: "'FN SCoreDream'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_six@1.2/S-CoreDream-9Black.woff' },
  gmarket: { name: 'G마켓 산스 Bold', family: "'FN Gmarket'", weight: 700, ls: -6, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_2001@1.1/GmarketSansBold.woff' },
  blackhan: { name: '검은고딕 (Black Han Sans)', family: "'Black Han Sans'", weight: 400, ls: -3, lh: 1.04, css: 'https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=block' },
};
// 포스터 제목 강조 색 (기본 = 주황) · 강조 모양 (2줄째 또는 [[단어]] 에 적용). 색은 작업판에서 칩 또는 직접 고른 hex
export const THUMB_ACCENT_DEFAULT = 'FFA41B';
export const THUMB_MARKS = { under: '굵은 밑줄', box: '테이프 박스', marker: '형광펜', stroke: '검은 외곽선', none: '색만' };
export const THUMB_MARK_DEFAULT = 'under';
export const THUMB_FONT_DEFAULT = 'paperlogy';
// 영어 글꼴 (영문·숫자만 이 글꼴, 한글은 위 한글 글꼴로). 기억에 남는 스포츠·포스터 글꼴 위주 (모두 Google Fonts, 상업 이용 가능)
export const THUMB_LATIN = {
  anton: { name: 'Anton', family: "'Anton'", css: 'https://fonts.googleapis.com/css2?family=Anton&display=block' },
  bigshoulders: { name: 'Big Shoulders (경기장)', family: "'Big Shoulders Display'", css: 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&display=block' },
  graduate: { name: 'Graduate (대학 체육복)', family: "'Graduate'", css: 'https://fonts.googleapis.com/css2?family=Graduate&display=block' },
  blackops: { name: 'Black Ops (스텐실)', family: "'Black Ops One'", css: 'https://fonts.googleapis.com/css2?family=Black+Ops+One&display=block' },
  bungee: { name: 'Bungee (간판)', family: "'Bungee'", css: 'https://fonts.googleapis.com/css2?family=Bungee&display=block' },
  rubikmono: { name: 'Rubik Mono (넓고 두꺼움)', family: "'Rubik Mono One'", css: 'https://fonts.googleapis.com/css2?family=Rubik+Mono+One&display=block' },
  alfaslab: { name: 'Alfa Slab (서부·포스터)', family: "'Alfa Slab One'", css: 'https://fonts.googleapis.com/css2?family=Alfa+Slab+One&display=block' },
  staatliches: { name: 'Staatliches', family: "'Staatliches'", css: 'https://fonts.googleapis.com/css2?family=Staatliches&display=block' },
  bebas: { name: 'Bebas Neue', family: "'Bebas Neue'", css: 'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=block' },
  none: { name: '한글 글꼴 그대로', family: '' },
};
export const THUMB_LATIN_DEFAULT = 'anton';
const CHROME = process.env.FIELDNOTE_CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.join(HOME, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')].find(exists) || '';
const thumbEm = (accent, mark) => {
  const A = /^[0-9A-F]{6}$/i.test(accent || '') ? accent.toUpperCase() : THUMB_ACCENT_DEFAULT, M = THUMB_MARKS[mark] ? mark : THUMB_MARK_DEFAULT, rgba = a => `rgba(${parseInt(A.slice(0, 2), 16)},${parseInt(A.slice(2, 4), 16)},${parseInt(A.slice(4, 6), 16)},${a})`;
  return { none: `color:#${A}`, under: `color:#${A};background:linear-gradient(#${A},#${A}) no-repeat 0 96%/100% .11em;padding:0 .04em .03em`,
    box: `display:inline-block;line-height:1.08;margin-top:.1em;color:#0B0A09;background:#${A};padding:.04em .14em .02em;text-shadow:none;box-shadow:0 .06em 0 rgba(0,0,0,.45);-webkit-box-decoration-break:clone`,
    marker: `color:#fff;background:linear-gradient(180deg,transparent 52%,${rgba(.92)} 52%,${rgba(.92)} 92%,transparent 92%);padding:0 .06em`,
    stroke: `color:#${A};-webkit-text-stroke:.08em #0B0A09;paint-order:stroke fill` }[M];
};
async function thumbShot(E, html, ctx) {   // 1080x1920 한 장을 크롬으로 찍어요
  if (!CHROME) return null;
  const hf = E.p('편집/AI썸네일.html'), png = E.p('편집/AI썸네일.png');
  fs.writeFileSync(hf, html); try { fs.unlinkSync(png); } catch {}
  try {
    await new Promise((res, rej) => { const c = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--allow-file-access-from-files', `--user-data-dir=${path.join(os.tmpdir(), 'fieldnote-chrome')}`, '--virtual-time-budget=8000', '--window-size=1080,1920', `--screenshot=${png}`, 'file://' + encodeURI(hf).replace(/#/g, '%23')], { stdio: 'ignore' });
      const t = setTimeout(() => { c.kill('SIGKILL'); rej(new Error('크롬이 90초 안에 끝나지 않았어요')); }, 90000); c.on('error', e => { clearTimeout(t); rej(e); }); c.on('exit', () => { clearTimeout(t); res(); }); });
  } catch (e) { ctx.log('  크롬으로 그리기 실패: ' + String(e.message || e).slice(0, 120)); return null; }
  return exists(png) ? png : null;
}
export async function posterThumb(E, ctx, j, st, frame) {
  if (!CHROME) { ctx.log('  크롬이 없어서 기본 썸네일 모양으로 그려요.'); return null; }
  const B = st.brand || {}, logo = brandAssetOf(E, 'logo'), h = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // 위 제목 두 줄: "/" 로 직접 나누거나, 아니면 가운데에 가까운 띄어쓰기에서 나눠요
  const raw = String(j.top || '').trim(); let lines = raw.includes('/') ? raw.split('/').map(x => x.trim()).filter(Boolean).slice(0, 2) : [raw];
  if (lines.length === 1 && /\s/.test(raw) && raw.replace(/\[\[|\]\]/g, '').length > 4) { const sp = [...raw.matchAll(/\s+/g)].map(m => m.index), mid = raw.length / 2, k = sp.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]; lines = [raw.slice(0, k).trim(), raw.slice(k).trim()]; }
  const A = /^[0-9A-F]{6}$/i.test(j.accent || '') ? j.accent.toUpperCase() : THUMB_ACCENT_DEFAULT, M = THUMB_MARKS[j.mark] ? j.mark : THUMB_MARK_DEFAULT;
  const anyEm = /\[\[.+?\]\]/.test(raw);
  const hi = t => h(t).replace(/\[\[(.+?)\]\]/g, '<span class="em">$1</span>'), emL = t => anyEm ? hi(t) : `<span class="em">${h(t)}</span>`;
  const EM = thumbEm(A, M);
  const url = f => 'file://' + encodeURI(f).replace(/#/g, '%23');
  const F = THUMB_FONTS[j.font] || THUMB_FONTS[THUMB_FONT_DEFAULT], LT = THUMB_LATIN[j.fontEn] || THUMB_LATIN[THUMB_LATIN_DEFAULT], k = n => (n / 190).toFixed(4) + 'em';
  const html = `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Anton&family=JetBrains+Mono:wght@500&display=block" rel="stylesheet">${F.css ? `<link href="${F.css}" rel="stylesheet">` : ''}${F.file ? `<style>@font-face{font-family:${F.family};src:url('${F.file}');font-weight:100 900;font-display:block}</style>` : ''}${LT.css ? `<link href="${LT.css}" rel="stylesheet">` : ''}
<style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#0B0A09}
.kr{font-family:${LT.family ? LT.family + ',' : ''}${F.family},'Apple SD Gothic Neo',sans-serif;font-weight:${F.weight};letter-spacing:${k(F.ls)};white-space:nowrap;display:table;margin:0 auto;transform:skewX(-5deg)}
#bg{position:absolute;inset:0;background:url("${url(frame)}") center/cover;filter:contrast(1.28) saturate(1.18) brightness(.96) sepia(.14)}
#vg{position:absolute;inset:0;background:radial-gradient(ellipse 85% 70% at 50% 38%,rgba(0,0,0,0) 45%,rgba(0,0,0,.55) 100%)}
#sh{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.25) 0%,rgba(0,0,0,0) 18%,rgba(0,0,0,0) 48%,rgba(0,0,0,.6) 66%,rgba(0,0,0,.92) 100%)}
#t1{color:#fff;font-size:${Math.round(150 * (F.sz || 1))}px;line-height:1.08;text-shadow:0 8px 0 rgba(0,0,0,.45),0 0 46px rgba(0,0,0,.85)}
#t2{color:#fff;font-size:${Math.round(250 * (F.sz || 1))}px;line-height:1.02;text-shadow:0 10px 0 rgba(0,0,0,.5),0 0 60px rgba(0,0,0,.9)}
.em{${EM}}${M === 'marker' ? '#t2{margin-top:.1em}' : ''}</style></head><body>
<div id="bg"></div><div id="vg"></div><div id="sh"></div>
<div style="position:absolute;left:40px;right:40px;bottom:${lines.length > 1 ? 170 : 210}px">${lines.length > 1 ? `<div id="t1" class="kr">${hi(lines[0])}</div><div id="t2" class="kr">${emL(lines[1])}</div>` : `<div id="t2" class="kr">${emL(lines[0])}</div>`}</div>
<script>document.fonts.ready.then(()=>{for(const id of ['t1','t2']){const el=document.getElementById(id);if(!el)continue;let fs=parseFloat(getComputedStyle(el).fontSize);while(el.scrollWidth>990&&fs>40){fs-=4;el.style.fontSize=fs+'px'}}})</script></body></html>`;
  const png = await thumbShot(E, html, ctx);
  if (!png) { ctx.log('  기본 모양으로 그려요.'); return null; }
  await ff(['-y', '-i', png, '-q:v', '2', E.p('편집/AI썸네일.jpg')], ctx);
  try { fs.unlinkSync(png); } catch {}
  return true;
}
// 원본 시각을 사용: 재배치·슬로우가 있는 본편 시각과 혼동하지 않아요.
export function thumbSceneValue(v, dur) {
  if (!v || typeof v !== 'object' || typeof v.t !== 'number' || !Number.isFinite(v.t) || v.t < 0 || v.t >= dur || typeof v.x !== 'number' || !Number.isFinite(v.x) || v.x < 0 || v.x > 1) throw new StepError('장면의 원본 시각·가로 위치가 올바르지 않아요.');
  const fr = sceneFr(v.fr);
  return { t: v.t, x: v.x, why: String(v.why || '직접 고른 장면').slice(0, 160), ...(fr ? { fr } : {}) };
}
// 직접 맞춘 화면 (api 175): cx·cy = 칸 가운데에 올 원본 자리(0~1), z = 크기(1 = 칸을 꽉 채움, 작으면 뒤는 같은 장면을 흐리게), r = 기울기(도, 시계 방향)
export function sceneFr(f) {
  if (!f || typeof f !== 'object') return null;
  const n = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d, k = (v, m) => Math.round(v * m) / m;
  return { cx: k(n(f.cx, 0, 1, 0.5), 1e4), cy: k(n(f.cy, 0, 1, 0.5), 1e4), z: k(n(f.z, 0.2, 4, 1), 1e3), r: k(n(f.r, -45, 45, 0), 10) };
}
// 그 시각의 자르지 않은 장면 한 장 (작업판에서 끌어 맞추는 사진 = 실제 썸네일에 쓰는 사진)
async function sceneFull(E, t, ctx = QUIET) {
  const info = source(E), pr = await probe(info.file, ctx), plan = readJson(E.p('편집/AI컷.json'));
  const key = crypto.createHash('sha1').update(JSON.stringify([info.file, fs.statSync(info.file).mtimeMs, plan.area, plan.burned, plan.crop_bottom, t])).digest('hex').slice(0, 20), out = `편집/썸네일장면/full_${key}.jpg`;
  if (!exists(E.p(out))) {
    fs.mkdirSync(E.p('편집/썸네일장면'), { recursive: true });
    const cb = srcArea(plan) ? 0 : Math.min(0.25, Math.max(0, +plan.crop_bottom || 0));
    await ff(['-y', '-ss', String(t), '-i', info.file, '-filter_complex', `${srcPre(burnAt(plan, +t), pr, '[0:v]', 'tf')}trim=end_frame=1,setpts=PTS-STARTPTS,${cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : ''}setsar=1[v]`, '-map', '[v]', '-frames:v', '1', '-q:v', '2', E.p(out)], ctx);
    if (!exists(E.p(out))) throw new StepError('이 시각의 장면을 읽지 못했어요. 조금 앞 시각을 골라 주세요.');
  }
  const q = await probe(E.p(out), ctx);
  return { full: out, fw: q.width, fh: q.height };
}
// 맞춘 대로 w x h 칸에 그리는 필터. 작업판 미리보기(thfApply)와 같은 계산
export function sceneFrFilter(fr, fw, fh, w, h) {
  const s = Math.max(w / fw, h / fh) * fr.z, sw = Math.max(2, Math.round(fw * s)), sh = Math.max(2, Math.round(fh * s)), a = fr.r * Math.PI / 180;
  const vx = (fr.cx - 0.5) * sw, vy = (fr.cy - 0.5) * sh, mx = w / 2 - (vx * Math.cos(a) - vy * Math.sin(a)), my = h / 2 - (vx * Math.sin(a) + vy * Math.cos(a));
  const rot = fr.r ? `,format=rgba,rotate=${a.toFixed(6)}:c=none:ow='rotw(${a.toFixed(6)})':oh='roth(${a.toFixed(6)})'` : '';
  return `[0:v]split[a][b];[a]scale=w=${w}:h=${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=${(w / 26).toFixed(1)},eq=brightness=-0.12[bg];[b]scale=${sw}:${sh}${rot}[fg];[bg][fg]overlay=x='${mx.toFixed(2)}-w/2':y='${my.toFixed(2)}-h/2',setsar=1[v]`;
}
async function sceneFrDraw(E, f, w, h, out, ctx) {
  const F = await sceneFull(E, f.t, ctx);
  await ff(['-y', '-i', E.p(F.full), '-filter_complex', sceneFrFilter(f.fr, F.fw, F.fh, w, h), '-map', '[v]', '-frames:v', '1', '-q:v', '2', out], ctx);
}
export async function thumbSceneFrame(E, v, ctx = QUIET) {
  const info = source(E), pr = await probe(info.file, ctx), f = thumbSceneValue(v, pr.duration), plan = readJson(E.p('편집/AI컷.json'));
  const poster = (styleOf(E).brand || {}).thumb === 'poster', w = 270, h = poster ? 480 : 380;
  const key = crypto.createHash('sha1').update(JSON.stringify([info.file, fs.statSync(info.file).mtimeMs, plan.area, plan.burned, plan.crop_bottom, f.t, f.x, poster, f.fr || 0])).digest('hex').slice(0, 20);
  const out = `편집/썸네일장면/${key}.jpg`;
  if (!exists(E.p(out))) {
    fs.mkdirSync(E.p('편집/썸네일장면'), { recursive: true });
    const cb = srcArea(plan) ? 0 : Math.min(0.25, Math.max(0, +plan.crop_bottom || 0));
    if (f.fr) await sceneFrDraw(E, f, w, h, E.p(out), ctx);
    else await ff(['-y', '-ss', String(f.t), '-i', info.file, '-filter_complex', `${srcPre(burnAt(plan, +f.t), pr, '[0:v]', 'ts')}trim=end_frame=1,setpts=PTS-STARTPTS,${cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : ''}scale=w=${w}:h=${h}:force_original_aspect_ratio=increase,crop=${w}:${h}:x='(iw-${w})*${f.x.toFixed(3)}':y='(ih-${h})/2',setsar=1[v]`, '-map', '[v]', '-frames:v', '1', '-q:v', '3', E.p(out)], ctx);
    if (!exists(E.p(out))) throw new StepError('이 시각의 장면을 읽지 못했어요. 조금 앞 시각을 골라 주세요.');
  }
  return { ...f, path: out, ...(await sceneFull(E, f.t, ctx)) };
}
export async function thumbSceneIdeas(E, ctx) {
  const info = source(E), plan = readJson(E.p('편집/AI컷.json')), dur = (await probe(info.file, ctx)).duration;
  const sheets = fs.readdirSync(E.p(AN)).filter(f => /^(coarse|fine)_/.test(f)).sort().map(f => E.p(AN, f));
  if (!sheets.length) throw new StepError('1차 컷을 먼저 만들어 주세요.');
  const j = await askClaude(E, ctx, `너는 썸네일 장면 선정 감독이다. 썸네일이 가장 중요하다. 본 영상에 실제 포함된 장면 중 가장 자극적이고 강렬해서 스크롤을 멈추게 하는 순간 6~8개를 우선순위대로 골라라.
영상: ${info.title}
본편 컷(원본 시각 a~b): ${JSON.stringify(plan.cuts)}
장면 정보: ${JSON.stringify(plan.moments)}
반드시 아래 시트들을 Read 로 직접 보고 고른다. 제목만 보고 추측하지 않는다.
${sheets.join('\n')}
전체 coarse 시트 k(1부터), 타일 i(0부터)의 원본 초 = ((k-1)*30+i)*2.
정밀 fine 시각: ${plan.sheets || `window 시작 ${plan.window?.[0] || 0}초 + ((k-1)*25+i)*0.2`}
- 본편 컷 a <= t < b 안에서만 고른다. 다른 영상·본편에 없는 사건은 금지.
- 들어 올려 몸이 뜬 정점, 뒤집히는 순간, 충돌 직전·직후, 극적인 역전, 놀란 표정 등 한 장으로 긴장이 보이는 프레임 우선.
- 같은 동작의 비슷한 프레임만 나열하지 말고 서로 다른 순간과 표정을 비교한다. 전후 0.2초 프레임도 살펴 흐림·가림보다 동작과 얼굴이 명확한 것을 선택.
- 화면만 보고 실제 보이는 동작을 why 에 설명한다. 부상·결과·인물 관계를 지어내지 않는다.
- x 는 주 피사체의 가로 중심 0~1. 세로 크롭에서도 핵심 동작이 남아야 한다.
JSON: {"scenes":[{"t":원본초,"x":0.5,"why":"강렬한 이유"}]}`, x => {
    if (!Array.isArray(x?.scenes) || x.scenes.length < 3 || x.scenes.length > 8) return '서로 다른 장면 3~8개를 주세요.';
    try { x.scenes.forEach(f => thumbSceneValue(f, dur)); } catch (e) { return e.message; }
    if (x.scenes.some(f => !(plan.cuts || []).some(c => f.t >= +c.a && f.t < +c.b))) return '본편에 실제 포함된 컷 안에서만 골라 주세요.';
    if (x.scenes.some((f, i) => x.scenes.slice(0, i).some(g => Math.abs(f.t - g.t) < 0.5))) return '0.5초 이상 떨어진 서로 다른 순간을 골라 주세요.';
    return '';
  });
  const scenes = [];
  for (const f of j.scenes) scenes.push(await thumbSceneFrame(E, f, ctx));
  return { scenes, duration: dur, at: Date.now() };
}
const brandNow = E => { try { return readJson(E.p('편집/AI인트로아웃트로.json')).intro || null; } catch { return null; } };
const thumbNow = E => { try { const t = readJson(E.p('편집/AI썸네일.json')); if (t.asIs && !t.top && !t.bot) return null; return { top: t.top, bot: t.bot }; } catch { return null; } };
// 내가 올린 이미지를 그대로 썸네일로 (색은 안 바꾸고, 글은 내가 적은 것만). whole = 잘리지 않게 전체 (남는 곳은 같은 사진을 흐리게), 아니면 꽉 채우고 x·y 자리로 잘라요
export const thumbAsIs = my => !!(my && my.img && my.imgAs === 'full');
export function thumbImgFilter(fit, x, y, w = TW, h = TH) {
  const fill = `scale=w=${w}:h=${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`;
  return fit === 'whole' ? `[0:v]split[a][b];[a]${fill},gblur=sigma=42,eq=brightness=-0.12[bg];[b]scale=w=${w}:h=${h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]`
    : `[0:v]${fill}:x='(iw-${w})*${(+x).toFixed(3)}':y='(ih-${h})*${(+y).toFixed(3)}',setsar=1[v]`;
}
// 업로드 묶음을 먼저 만들어 뒀으면 썸네일도 새것으로
const upThumb = E => { if (exists(E.p('업로드/썸네일.jpg')) && exists(E.p('편집/AI썸네일.jpg'))) fs.copyFileSync(E.p('편집/AI썸네일.jpg'), E.p('업로드/썸네일.jpg')); };
// 내 이미지 위에 내가 적은 글만 얹어요 (api 174): 위 글은 위쪽, 아래 글은 아래쪽. 사진 색은 그대로 두고, 비운 칸은 아무것도 안 넣어요. "/" 로 줄 나눔, [[단어]] 강조
export function thumbTextLines(t) {
  const raw = String(t || '').trim(); if (!raw) return [];
  if (raw.includes('/')) return raw.split('/').map(x => x.trim()).filter(Boolean).slice(0, 3);
  if (!/\s/.test(raw) || raw.replace(/\[\[|\]\]|\s/g, '').length <= 8) return [raw];
  const sp = [...raw.matchAll(/\s+/g)].map(m => m.index).filter(i => (raw.slice(0, i).match(/\[\[/g) || []).length === (raw.slice(0, i).match(/\]\]/g) || []).length);   // [[두 단어]] 가운데서는 안 나눠요
  if (!sp.length) return [raw];
  const mid = raw.length / 2, k = sp.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  return [raw.slice(0, k).trim(), raw.slice(k).trim()];
}
export const thumbY = (v, d) => v != null && v !== '' && Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : d;
export function thumbTextHtml(j, frameUrl) {
  const h = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const F = THUMB_FONTS[j.font] || THUMB_FONTS[THUMB_FONT_DEFAULT], LT = THUMB_LATIN[j.fontEn] || THUMB_LATIN[THUMB_LATIN_DEFAULT];
  // y = 글 높이 0(맨 위)~1(맨 아래): 170~1750 안에서만 움직여서 쇼츠 목록에서 안 잘려요
  const block = (k, t, y) => { const L = thumbTextLines(t); return L.length ? `<div class="tx ${k}" style="top:${Math.round(170 + y * 1580)}px;transform:translateY(${(-100 * y).toFixed(1)}%)">${L.map(x => `<div class="ln">${h(x).replace(/\[\[(.+?)\]\]/g, '<span class="em">$1</span>')}</div>`).join('')}</div>` : ''; };
  return `<!doctype html><html><head><meta charset="utf-8">${F.css ? `<link href="${F.css}" rel="stylesheet">` : ''}${F.file ? `<style>@font-face{font-family:${F.family};src:url('${F.file}');font-weight:100 900;font-display:block}</style>` : ''}${LT.css ? `<link href="${LT.css}" rel="stylesheet">` : ''}
<style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#000}
#bg{position:absolute;inset:0;width:1080px;height:1920px}
.tx{position:absolute;left:0;right:0;font-family:${LT.family ? LT.family + ',' : ''}${F.family},'Apple SD Gothic Neo',sans-serif;font-weight:${F.weight};letter-spacing:${(F.ls / 190).toFixed(4)}em;color:#fff;-webkit-text-stroke:.09em #0B0A09;paint-order:stroke fill;text-shadow:0 .05em .02em rgba(0,0,0,.55),0 0 .25em rgba(0,0,0,.6)}

.ln{white-space:nowrap;display:table;margin:0 auto;line-height:1.12;font-size:200px}.bot .ln{font-size:170px}
.em{${thumbEm(j.accent, j.mark)}}</style></head><body><img id="bg" src="${frameUrl}">${block('top', j.top, thumbY(j.topY, 0))}${block('bot', j.bot, thumbY(j.botY, 1))}
<script>document.fonts.ready.then(()=>{for(const el of document.querySelectorAll('.ln')){let fs=parseFloat(getComputedStyle(el).fontSize);while(el.scrollWidth>990&&fs>40){fs-=4;el.style.fontSize=fs+'px'}}})</script></body></html>`;
}
async function aithumb(E, ctx) { await drawThumb(E, ctx); upThumb(E); }
async function drawThumb(E, ctx) {
  const info = source(E), plan = readJson(E.p('편집/AI컷.json')), dur = (await probe(info.file, ctx)).duration;
  let fin = {}; try { fin = readJson(E.p('편집/AI완성.json')); } catch {}
  const sheetsOf = pre => { try { return fs.readdirSync(E.p(AN)).filter(f => f.startsWith(pre + '_')).sort().map(f => E.p(AN, f)); } catch { return []; } };
  const coarse = sheetsOf('coarse'), fine = sheetsOf('fine');
  const nos = t => String(t || '').replace(/\s/g, '').length;
  const st = styleOf(E), my = E.s.thumbText || {}, myTop = String(my.top || '').trim(), myBot = String(my.bot || '').trim(), myFont = THUMB_FONTS[my.font] ? my.font : '', myEn = THUMB_LATIN[my.fontEn] ? my.fontEn : '';
  const myAcc = /^[0-9A-F]{6}$/i.test(my.accent || '') ? my.accent.toUpperCase() : '', myMark = THUMB_MARKS[my.mark] ? my.mark : '';
  let prev = null; try { prev = readJson(E.p('편집/AI썸네일.json')); } catch {}
  const kept = prev && prev.asIs ? prev.ai || null : prev;   // 내 이미지로 바꾸기 전에 AI 가 만든 썸네일 정보 (되돌릴 때 카피·장면을 다시 안 만들게)
  // 내가 올린 이미지 (편집/내썸네일.jpg): 켜 두면 그 사진이 장면이 돼요 (포스터 = 꽉, 2분할 = 왼쪽 액션 칸). x, y = 잘라낼 때 볼 자리
  const myImgF = E.p('편집/내썸네일.jpg'), useImg = !!my.img && exists(myImgF), ix = Number.isFinite(+my.imgX) ? +my.imgX : 0.5, iy = Number.isFinite(+my.imgY) ? +my.imgY : 0.5;
  const imgKey = useImg ? `${Math.round(fs.statSync(myImgF).mtimeMs)}:${ix.toFixed(3)}:${iy.toFixed(3)}` : '';
  const prog = progOf(E, 'aithumb', [['pick', '카피·장면 고르기'], ['render', '그리기'], ['done', '끝']]);
  if (thumbAsIs(my)) {
    if (!exists(myImgF)) throw new StepError('올린 이미지가 없어요. 이미지를 다시 올려 주세요.');
    const out = E.p('편집/AI썸네일.jpg'), tmp = E.p('편집/AI썸네일_새.jpg'), fit = my.imgFit === 'whole' ? 'whole' : 'fill';
    prog({ stage: 'render', info: [['썸네일', '내가 올린 이미지'], ...(myTop ? [['위 글', myTop]] : []), ...(myBot ? [['아래 글', myBot]] : [])] });
    ctx.log(`내가 올린 이미지를 그대로 썸네일로 써요 (${fit === 'whole' ? '전체 보이게' : '꽉 채우기'}).`);
    const look = { top: myTop, bot: myBot, topY: thumbY(my.topY, 0), botY: thumbY(my.botY, 1), font: myFont || THUMB_FONT_DEFAULT, fontEn: myEn || THUMB_LATIN_DEFAULT, accent: myAcc || THUMB_ACCENT_DEFAULT, mark: myMark || THUMB_MARK_DEFAULT };
    let inp = myImgF, vf = thumbImgFilter(fit, ix, iy);
    if (myTop || myBot) {
      const fr = E.p('편집/AI썸네일_내이미지.png'); await ff(['-y', '-i', myImgF, '-filter_complex', vf, '-map', '[v]', '-frames:v', '1', fr], ctx);
      inp = await thumbShot(E, thumbTextHtml(look, 'file://' + encodeURI(fr).replace(/#/g, '%23')), ctx); fs.rmSync(fr, { force: true });
      if (!inp) throw new StepError('이미지 위에 글을 못 넣었어요. 맥에 크롬이 있는지 확인하고 다시 만들어 주세요.');
      vf = `[0:v]crop=${TW}:${TH}:0:0,setsar=1[v]`;
    }
    for (const q of ['2', '5', '9']) { await ff(['-y', '-i', inp, '-filter_complex', vf, '-map', '[v]', '-frames:v', '1', '-q:v', q, tmp], ctx); if (fs.statSync(tmp).size < 1.9e6) break; }
    if (inp !== myImgF) fs.rmSync(inp, { force: true });   // 유튜브 썸네일은 2MB 까지
    fs.renameSync(tmp, out);
    writeJson(E.p('편집/AI썸네일.json'), { asIs: true, layout: 'mine', w: TW, h: TH, ...look, imgKey: 'full:' + imgKey, fit, myImg: { x: ix, y: iy }, ai: kept });
    ctx.log(`완성: 편집/AI썸네일.jpg (내 이미지${myTop ? ` · 위 "${myTop}"` : ''}${myBot ? ` · 아래 "${myBot}"` : ''})`);
    prog({ stage: 'done', image: { path: '편집/AI썸네일.jpg', cap: '썸네일' } });
    return;
  }
  const wasMine = !!(prev && prev.asIs); prev = kept;
  if (myTop || myBot) prog({ info: [['내 카피', [myTop || '(Claude)', myBot || '(Claude)'].join(' / ')]] });
  const selected = {};
  for (const side of ['left', 'right']) if (my[side] != null) selected[side] = thumbSceneValue(my[side], dur);
  let j;
  if ((wasMine || Object.keys(selected).length || myTop || myBot || (myFont && myFont !== prev?.font) || (myEn && myEn !== prev?.fontEn) || (myAcc && myAcc !== prev?.accent) || (myMark && myMark !== prev?.mark) || imgKey !== (prev?.imgKey || '')) && prev && prev.left && prev.right) {   // 내가 적은 카피·글꼴·내 이미지만 바꿀 때: Claude 없이 바로 다시 그려요
    j = { ...prev, top: myTop || prev.top, bot: myBot || prev.bot, mine: { top: !!myTop, bot: !!myBot } };
    ctx.log(Object.keys(selected).length ? '직접 선택한 영상 장면으로 다시 그려요.' : imgKey !== (prev.imgKey || '') ? (useImg ? '내가 올린 이미지로 바로 다시 그려요 (카피는 전과 같아요).' : '내 이미지를 빼고 영상 장면으로 다시 그려요.') : '내가 적은 카피로 바로 다시 그려요 (장면은 전과 같아요).');
  } else {
  ctx.log('Claude 가 썸네일 카피와 액션·리액션 장면을 골라요…');
  j = await askClaude(E, ctx, `${skills(ctx, ['thumbnail-3tier'])}너는 ${st.genre} 쇼츠 썸네일 작가다. 규칙: 예쁘게 말고 3단 원색 대비.
- 상단 카피(노랑, 검정 띠): 결정적 순간 1개만. 공백 빼고 12자 이하.
- 카피 아래 장면 2분할: 왼쪽 = ${st.thumbL}, 오른쪽 = ${st.thumbR}.
- 하단 카피(흰 글씨, 빨강 또는 파랑 띠): 반전/궁금증. 공백 빼고 16자 이하.
- 내용 설명형 문장 금지 (그리고/그래서/했는데/하면서 금지). 파스텔·분홍 금지.
- 띄어쓰기는 맞춤법대로 한다 (글자 수는 공백을 빼고 센다).
- 오른쪽 리액션 컷은 사람 얼굴(관중·코치·상대·화자)이 크게 보이는 프레임을 우선한다. 본편에 별도 리액션 컷이 없으면 실제 상대 표정이나 긴장감이 읽히는 다른 순간을 골라라. 없는 반응을 지어내지 않는다.
썸네일이 가장 중요하다. 본편의 가장 강렬한 순간(몸이 뜬 정점·넘어가는 순간·극적 역전·폭발적인 표정)을 우선하고, 정적인 준비 자세보다 한눈에 충격이 읽히는 선명한 프레임을 골라라. 실제 영상에 없는 사건은 만들지 않는다.
본편 컷: ${JSON.stringify(plan.cuts)}. left/right 는 이 컷 a <= t < b 안에서만 고른다.
원본: "${info.title}" (${info.channel}), 길이 ${Math.round(dur)}초.
본편 제목·자막: ${JSON.stringify({ frame: fin.frame, captions: fin.captions })}
${st.skin === 'talk' ? '[이어지는 말] 이 영상은 인트로가 없어 썸네일을 누르면 바로 위 제목이 보인다. 위 제목의 핵심 단어를 상단이나 하단 카피에 꼭 쓴다.' : `인트로 문장 (썸네일을 누르면 바로 나오는 말): ${JSON.stringify(brandNow(E))}
[이어지는 말] ${ONE_STORY} 이미 정해진 인트로와 위 제목의 핵심 단어를 상단이나 하단 카피에 꼭 쓴다.`}
장면 정보: ${JSON.stringify({ moments: plan.moments, who: plan.who })}
${plan.story ? `[편집 뇌] 이 쇼츠의 질문: "${plan.story.question}" (${plan.story.engineName || plan.story.engine}). 상단 = 그 질문의 MONEY 순간, 왼쪽 = MONEY 컷, 오른쪽 = REACT 컷, 하단 = 답을 숨긴 반전/궁금증.` : ''}
사실은 조사 파일 ${E.p('조사/research.md')} 의 A·B 등급만 (Read 로 확인). ${st.check}
${st.voice ? '카피 화자: ' + st.voice + '\n' : ''}프레임 시트를 Read 로 보고 장면을 골라라:
${coarse.length ? `- 전체 영상 2초 간격 6x5 타일: 시트 k(1부터) 타일 i 의 시각 = ((k-1)*30 + i)*2 초\n${coarse.map(f => '  ' + f).join('\n')}\n` : ''}- 고른 구간 0.2초 간격 5x5 타일:
${plan.sheets || `원본 ${r1(plan.window[0])}초부터: 시트 k 타일 i 의 시각 = ${r1(plan.window[0])} + ((k-1)*25 + i)*0.2 초\n${fine.map(f => '  ' + f).join('\n')}`}
x 는 그 프레임에서 인물이 있는 가로 위치(0=왼쪽 끝, 0.5=가운데, 1=오른쪽 끝). 썸네일은 쇼츠 세로 화면이라 장면 칸이 세로로 길어서(각 540x760) x 기준으로 잘라낸다.
${st.en ? '[ENGLISH ONLY] Write top and bot in crisp English ONLY (zero Korean). top <= 24 non-space chars, bot <= 32 non-space chars.\n' : ''}${(st.brand || {}).thumb === 'poster' ? '이 채널 썸네일은 왼쪽(left) 장면 하나만 화면 가득 크게 쓴다 (격투 매거진 포스터 느낌). left 는 선수 얼굴·표정이 크게 보이고 몸이 부딪히는 순간(들어 올림·메치기·잡기 직전)의 프레임으로 골라라. 멀리서 찍힌 전체 화면보다 두 사람이 가까이 크게 잡힌 프레임. x 는 얼굴 쪽에 맞춘다.\n상단 카피(top)는 화면 아래쪽에 두 줄로 크게 들어간다: "1줄 / 2줄" 로 "/" 를 넣어 나눈다. 1줄 = 흰 수식어(4~9자, 예 "멈출 줄 모르는", "심판의 목을", "혼돈의"), 2줄 = 별명·사건 핵심 단어(2~5자, 주황으로 아주 크게, 예 "폭주", "조른 이유", "거인", "괴물"). 선수를 캐릭터처럼 부르는 별명형이 좋다 ("반칙왕의 폭주", "한물간 괴물"). 하단 카피(bot)는 썸네일에 안 들어가고 기록용 한 줄.\n' : ''}${myTop ? `상단 카피는 내가 정했다. 그대로 쓴다: "${myTop}"\n` : ''}${myBot ? `하단 카피는 내가 정했다. 그대로 쓴다: "${myBot}"\n` : ''}JSON 하나만 답해라: {"top":"","bot":"","color":"red|blue","left":{"t":원본초,"x":0.5,"why":""},"right":{"t":원본초,"x":0.5,"why":""}}`,
    x => { Object.assign(x, selected); if (myTop) x.top = myTop; if (myBot) x.bot = myBot; const topLim = st.en ? 26 : 12, botLim = st.en ? 34 : 16;
      return !x.top || !x.bot ? 'top, bot 이 있어야 해요.' : !myTop && nos(x.top) > topLim ? `상단 카피가 ${nos(x.top)}자예요 (${topLim}자 이하).` : !myBot && nos(x.bot) > botLim ? `하단 카피가 ${nos(x.bot)}자예요 (${botLim}자 이하).`
      : st.en && /[가-힣]/.test((myTop ? '' : x.top) + (myBot ? '' : x.bot)) ? '영어 채널(yt-asia)입니다. 썸네일 카피는 영어로만 써 주세요 (한글 금지).'
      : !st.en && /(그리고|그래서|했는데|하면서)/.test((myTop ? '' : x.top) + (myBot ? '' : x.bot)) ? '내용 설명형 단어가 있어요.' : [myTop ? '' : x.top, myBot ? '' : x.bot].some(t => nos(t) >= 7 && !/\s/.test(t)) ? '띄어쓰기가 없어요. 맞춤법대로 띄어 써라.' : !['red', 'blue'].includes(x.color) ? 'color 는 red 또는 blue.'
      : ![x.left, x.right].every(f => f && typeof f.t === 'number' && Number.isFinite(f.t) && f.t >= 0 && f.t < dur && typeof f.x === 'number' && Number.isFinite(f.x) && f.x >= 0 && f.x <= 1) ? `left/right 의 t 는 0~${Math.round(dur)}, x 는 0~1.` : [x.left, x.right].some((f, i) => !selected[i ? 'right' : 'left'] && !(plan.cuts || []).some(c => f.t >= +c.a && f.t < +c.b)) ? '본편에 포함된 컷 안에서 장면을 골라라.' : !Object.keys(selected).length && Math.abs(x.left.t - x.right.t) < 0.5 ? '왼쪽과 오른쪽은 다른 장면이어야 해요.' : ''; });
  j.mine = { top: !!myTop, bot: !!myBot };
  }
  Object.assign(j, selected);
  j.w = TW; j.h = TH; j.font = myFont || j.font || THUMB_FONT_DEFAULT; j.fontEn = myEn || j.fontEn || THUMB_LATIN_DEFAULT; j.accent = myAcc || j.accent || THUMB_ACCENT_DEFAULT; j.mark = myMark || j.mark || THUMB_MARK_DEFAULT; j.imgKey = imgKey; j.myImg = useImg ? { x: ix, y: iy } : null;
  writeJson(E.p('편집/AI썸네일.json'), j);
  prog({ stage: 'render', info: [['상단', j.top], ['하단', j.bot], ['색', j.color === 'blue' ? '파랑' : '빨강'], ['왼쪽 장면', useImg ? '내가 올린 이미지' : `${r1(j.left.t)}초 ${j.left.why || ''}`], ['오른쪽 장면', `${r1(j.right.t)}초 ${j.right.why || ''}`]] });
  const fitT = (t, base, w) => { const n = [...String(t)].reduce((a, c) => a + (c === ' ' ? 0.35 : /[ -~]/.test(c) ? 0.6 : 1), 0); return Math.min(base, Math.floor(w / Math.max(1, n))); };
  const assF = E.p('편집/AI썸네일.ass');
  fs.writeFileSync(assF, chPal(E, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${TW}\nPlayResY: ${TH}\nScaledBorderAndShadow: yes\n\n[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: T,${FONT},96,&H0000E6FF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,-2,0,1,6,0,5,0,0,0,1
Style: B,${FONT},84,&H00FFFFFF&,&H000000FF&,&H00000000&,&H00000000&,-1,0,0,0,100,100,-2,0,1,5,3,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 1,0:00:00.00,0:00:05.00,T,,0,0,0,,{\\an5\\pos(${TW / 2},${TY})\\fs${Math.min(250, Math.floor(1020 / Math.max(1, textW(String(j.top).replace(/\[\[|\]\]/g, '')))))}}${esc(j.top).replace(/\[\[(.+?)\]\]/g, '{\\c&H3A30FF&}$1{\\c&H0000E6FF&}')}
Dialogue: 1,0:00:00.00,0:00:05.00,B,,0,0,0,,{\\an5\\pos(${TW / 2},${BB[0] + BB[1] / 2 + 2})\\fs${Math.min(130, Math.floor(960 / Math.max(1, textW(j.bot))))}}${esc(j.bot)}
`));
  const q = p => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"), CW = TW / 2, CH = VB[1];
  const cb = srcArea(plan) ? 0 : Math.min(0.25, Math.max(0, +plan.crop_bottom || 0)), spr = await probe(info.file, ctx);
  const cell = (i, x) => `${srcPre(burnAt(plan, +(i ? j.right : j.left)?.t || 0), spr, `[${i}:v]`, 't' + i)}trim=end_frame=1,setpts=PTS-STARTPTS,${cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : ''}scale=w=${CW}:h=${CH}:force_original_aspect_ratio=increase,crop=${CW}:${CH}:x='(iw-${CW})*${(+x).toFixed(3)}':y='(ih-${CH})/2',setsar=1[c${i}]`;
  ctx.log('썸네일 그리는 중…');
  if ((st.brand || {}).thumb === 'poster') {   // 채널 포스터: 왼쪽(액션) 장면 하나를 1080x1920 으로 꽉 채워 뽑고 크롬으로 그려요
    const fr = E.p('편집/AI썸네일_장면.jpg');
    if (useImg) await ff(['-y', '-i', myImgF, '-frames:v', '1', '-vf', `scale=w=${TW}:h=${TH}:force_original_aspect_ratio=increase,crop=${TW}:${TH}:x='(iw-${TW})*${ix.toFixed(3)}':y='(ih-${TH})*${iy.toFixed(3)}',setsar=1`, '-q:v', '2', fr], ctx);
    else if (j.left.fr) await sceneFrDraw(E, j.left, TW, TH, fr, ctx);
    else await ff(['-y', '-ss', String(j.left.t), '-i', info.file, '-filter_complex', `${srcPre(burnAt(plan, +j.left.t), spr, '[0:v]', 'p0')}trim=end_frame=1,setpts=PTS-STARTPTS,${cb ? `crop=iw:trunc(ih*${(1 - cb).toFixed(3)}/2)*2:0:0,` : ''}scale=w=${TW}:h=${TH}:force_original_aspect_ratio=increase,crop=${TW}:${TH}:x='(iw-${TW})*${(+j.left.x).toFixed(3)}':y='(ih-${TH})/2',setsar=1[v]`, '-map', '[v]', '-frames:v', '1', '-q:v', '2', fr], ctx);
    if (await posterThumb(E, ctx, j, st, fr)) { j.layout = 'poster'; writeJson(E.p('편집/AI썸네일.json'), j); ctx.log(`완성: 편집/AI썸네일.jpg (채널 포스터) · 상단 "${j.top}" · 하단 "${j.bot}"`); prog({ stage: 'done', image: { path: '편집/AI썸네일.jpg', cap: '썸네일' } }); return; }
  }
  const cellImg = `[0:v]scale=w=${CW}:h=${CH}:force_original_aspect_ratio=increase,crop=${CW}:${CH}:x='(iw-${CW})*${ix.toFixed(3)}':y='(ih-${CH})*${iy.toFixed(3)}',setsar=1[c0]`;
  const own = {};   // 직접 맞춘 칸은 먼저 한 장으로 그려 둬요
  for (const [i, side] of ['left', 'right'].entries()) if (j[side].fr && !(useImg && !i)) { own[side] = E.p(`편집/AI썸네일_칸${i}.jpg`); await sceneFrDraw(E, j[side], CW, CH, own[side], ctx); }
  const still = f => ['-loop', '1', '-t', '1', '-i', f];
  await ff([...(useImg ? still(myImgF) : own.left ? still(own.left) : ['-ss', String(j.left.t), '-i', info.file]), ...(own.right ? still(own.right) : ['-ss', String(j.right.t), '-i', info.file]), '-filter_complex',
    `${useImg ? cellImg : own.left ? '[0:v]setsar=1[c0]' : cell(0, j.left.x)};${own.right ? '[1:v]setsar=1[c1]' : cell(1, j.right.x)};color=c=black:s=${TW}x${TH}:d=1[bg];[bg][c0]overlay=0:${VB[0]}:shortest=1[a];[a][c1]overlay=${CW}:${VB[0]}[b];` +
    `[b]drawbox=x=${CW - 4}:y=${VB[0]}:w=8:h=${VB[1]}:color=0xFFE600:t=fill,drawbox=x=0:y=${BB[0]}:w=${TW}:h=${BB[1]}:color=${j.color === 'blue' ? '0x0047FF' : '0xE60012'}:t=fill,` +
    `subtitles=filename='${q(assF)}':fontsdir='${q(process.env.FIELDNOTE_AI_FONT_DIR || FONT_DIR)}'[v]`,
    '-map', '[v]', '-frames:v', '1', '-q:v', '2', E.p('편집/AI썸네일.jpg')], ctx);
  for (const f of Object.values(own)) fs.rmSync(f, { force: true });
  ctx.log(`완성: 편집/AI썸네일.jpg · 상단 "${j.top}" · 하단 "${j.bot}"`);
  prog({ stage: 'done', image: { path: '편집/AI썸네일.jpg', cap: '썸네일' } });
}


// ---------- 7. 업로드 글: YouTube Studio 에 그대로 붙여 넣는 제목·설명란·해시태그·고정 댓글 ----------
// 제목은 한국어 3안 + 영어판, 설명란은 한국어 2줄 → 영어 2줄 → 기술 단계/챕터 → 출처(자동) → 해시태그.
const UP_VIDS = ['편집/AI최종.mp4', '편집/AI완성.mp4', '편집/AI스타일본.mp4', '편집/AI1차컷.mp4'];
const hashOf = t => '#' + String(t || '').replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
const mmss = s => { s = Math.max(0, Math.round(+s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export function upRanges(cuts) {   // 1차 컷이 쓴 원본 구간을 시간 순서로 합쳐요 (2초 안 틈은 이어 붙임)
  const r = (Array.isArray(cuts) ? cuts : []).map(c => [+c.a, +c.b]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]), out = [];
  for (const [a, b] of r) { const l = out[out.length - 1]; if (l && a <= l[1] + 2) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out.map(([a, b]) => `${mmss(a)}~${mmss(b)}`);
}
export function upTitle(ko, tags, short) {   // 제목 끝에 해시태그 (띄어쓰기 한 칸씩), 100자 안으로
  let t = String(ko || '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
  if (!short) return t.slice(0, 100);
  for (const h of tags.map(hashOf).filter(h => h.length > 1)) { if ((t + ' ' + h).length > 100) break; t += ' ' + h; }
  return t;
}
// ---------- 마지막 점검 (api 151) ----------
// 완성본을 한 번에 봐요: 모양·검은 화면·소리·자막 속도는 재고, 나머지는 AI 가 화면을 보고 판단. 통과한 항목은 그대로 두고 안 맞는 것만 고칠 문구와 함께 내놔요.
export const CHECKS = { file: '영상 모양', black: '검은 화면', sound: '소리 크기', read: '자막 읽는 속도', hook: '첫 3초', link: '이어지는 말', title: '위 제목', fact: '이름·사실', cover: '가림', words: '오타·상투어', dup: '겹치는 말', end: '끝맺음', thumb: '썸네일' };
const AI_CHECKS = ['link', 'hook', 'title', 'fact', 'cover', 'words', 'dup', 'end', 'thumb'], CHECK_GO = ['cut', 'marks', 'subs', 'brand', 'thumb'];
// 평가표 (api 154): 완성본을 본 AI 의 예상 점수. 통과·불합격과는 따로라 업로드를 막지 않아요.
export const SCORES = { fresh: '소재 신선도', chara: '캐릭터 개성', feel: '시청자 공감도', story: '스토리 개연성', next: '다음 화 기대감' };
export const scoreFix = list => { const a = Array.isArray(list) ? list : [], out = [];
  for (const [id, name] of Object.entries(SCORES)) { const q = a.find(y => y && y.id === id); if (!q || typeof q.n !== 'number' || !(q.n >= 0 && q.n <= 10) || !String(q.why || '').trim()) return null;
    out.push({ id, name, n: Math.round(q.n * 2) / 2, why: String(q.why).trim().slice(0, 120), up: String(q.up || '').trim().slice(0, 120) }); }
  return out; };
// 가상 시청자 100명 (api 176, 쇼츠만): 완성본을 처음 본 100명이 어디서 넘기는지 AI 가 짐작해요. 통과·불합격과는 따로라 업로드를 막지 않아요.
// [{t: 완성본 초, n: 그때 남은 사람, why, up}] · 시간순, 사람은 줄기만 함, 3초 안 지점과 끝 지점은 꼭 있어요
export const viewFix = (list, dur) => { const a = (Array.isArray(list) ? list : []).filter(x => x && typeof x.t === 'number' && typeof x.n === 'number' && x.t > 0 && x.t <= dur + 1 && x.n >= 0 && x.n <= 100 && String(x.why || '').trim()).sort((x, y) => x.t - y.t), out = [];
  for (const x of a) { const t = r1(Math.min(dur, x.t)), n = Math.min(Math.round(x.n), out.length ? out[out.length - 1].n : 100); if (out.length && t <= out[out.length - 1].t) continue;
    out.push({ t, n, why: String(x.why).trim().slice(0, 120), up: String(x.up || '').trim().slice(0, 120) }); }
  return out.length >= 3 && out.length <= 8 && out[0].t <= 3 && out[out.length - 1].t >= dur - 1.5 ? out : null; };
export const checkRows = E => { let j; try { j = readJson(E.p('편집/AI자막.json')); } catch { return []; }
  return [...(j.speech || []).map(x => ({ s: x.s, e: x.e, kind: 'sp', ko: x.ko || '', en: x.en || '', look: x.look, pos: x.pos })),
    ...(j.ai || []).map(q => ({ s: q[0], e: q[1], kind: 'ai', ko: q[2] || '', en: q[3] || '', look: q[4]?.look, pos: q[4]?.pos })), ...(j.mine || []).map(q => ({ s: q[0], e: q[1], kind: 'my', ko: q[2] || '', en: '' }))]; };
const plainCap = r => String(r.ko || r.en || '').replace(/\[\[|\]\]/g, '').replace(/\s+/g, ' ').trim();
// 너무 빨리 지나가거나 너무 긴 줄 (한글 1초 10자, 영어 1초 20자 넘음)
export const hardRows = rows => rows.map((r, i) => ({ i, t: plainCap(r), d: r.e - r.s })).filter(x => { const n = x.t.replace(/\s/g, '').length, ko = /[가-힣]/.test(x.t); return n > 3 && (n / Math.max(0.1, x.d) > (ko ? 10 : 20) || n > (ko ? 34 : 64)); });
// 고친 줄(i → 글)을 자막 편집기 줄로: 시각은 동그라미 멈춤이 들어간 영상 기준으로 바꿔요 (빈 글 = 그 줄 빼기)
export function checkEdit(E, subs = []) {
  const holds = holdsFor(E), fix = new Map(subs.map(x => [+x.i, String(x.t ?? '').trim()]));
  return checkRows(E).map((r, i) => { const t = fix.get(i), o = { ...r, s: r1(toPostT(r.s, holds)), e: r1(toPostT(r.e, holds)) };
    if (t === undefined) return o; if (r.ko) { o.ko = t; if (!t) o.en = ''; } else o.en = t; return o; }).filter(r => r.ko || r.en).map(({ look, pos, ...r }) => ({ ...r, ...(look ? { look } : {}), ...(pos ? { pos } : {}) }));
}
export const checkVideo = E => UP_VIDS.slice(0, 2).find(f => exists(E.p(f))) || '';
export function parseScan(err) {
  const black = [...err.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => [r1(+m[1]), r1(+m[2])]);
  const lu = [...err.matchAll(/I:\s+(-?[\d.]+|-inf) LUFS/g)].pop();
  return { black, lufs: lu ? (lu[1] === '-inf' ? -99 : +lu[1]) : null };
}
function mediaScan(file, ctx, audio) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-vf', 'scale=270:-2,blackdetect=d=0.2:pic_th=0.98:pix_th=0.08', ...(audio ? ['-af', 'ebur128'] : ['-an']), '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; ctx.setChild?.(p); p.stderr.on('data', d => { err += d; }); p.on('error', reject);
    p.on('close', code => { ctx.setChild?.(null); if (ctx.aborted?.()) return reject(new StopError()); code ? reject(new StepError('완성 영상을 재지 못했어요: ' + lastLines(err))) : resolve(parseScan(err)); });
  });
}
async function aicheck(E, ctx) {
  const vid = checkVideo(E); if (!vid) throw new StepError('완성 영상이 먼저예요. 자막까지 끝내세요.');
  const rd = (f, d) => { try { return readJson(E.p(f)); } catch { return d; } };
  const prev = rd('편집/AI점검.json', null), only = Array.isArray(E.s.checkOnly) && prev ? [...E.s.checkOnly, ...(E.s.checkOnly.includes('link') ? ['hook', 'title', 'thumb'] : [])] : null; delete E.s.checkOnly;
  const prog = progOf(E, 'aicheck', [['scan', '화면·소리 재기'], ['look', '완성본 보기'], ['done', '끝']]);
  let pr = await probe(E.p(vid), ctx), m = await mediaScan(E.p(vid), ctx, pr.hasAudio);
  const loudOk = x => x == null || (x >= -20 && x <= -10);
  if (E.s.soundFit && pr.hasAudio && !loudOk(m.lufs) && m.lufs > -50) {   // 소리 맞추기를 고른 영상: 화면은 그대로 복사하고 소리만 -14 LUFS 로
    const tmp = E.p('편집/AI점검_소리.mp4'); ctx.log(`소리 크기 맞추기 (${m.lufs} → -14 LUFS)`);
    await ff(['-i', E.p(vid), '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp], ctx);
    fs.renameSync(tmp, E.p(vid)); m = await mediaScan(E.p(vid), ctx, true);
  }
  const fin = rd('편집/AI완성.json', {}), plan = rd('편집/AI컷.json', {}), th = rd('편집/AI썸네일.json', {}), hasTh = exists(E.p('편집/AI썸네일.jpg')), thAI = hasTh && !th.asIs;   // 내가 올린 이미지는 AI 가 카피를 점검·교체하지 않아요
  const rows = checkRows(E), hard = hardRows(rows), st = styleOf(E), talk = st.skin === 'talk', br = talk ? {} : rd('편집/AI인트로아웃트로.json', {}), short = E.s.format !== 'long', W = short ? 1080 : 1920, H = short ? 1920 : 1080;
  let score = prev?.score || null, view = short && prev?.view || null; const wantView = short && pr.duration >= 6;
  const items = {}, put = (id, ok, why, x = {}) => { items[id] = { id, name: CHECKS[id], ok, why, ...x }; };
  const fileBad = [pr.width !== W || pr.height !== H ? `${pr.width}×${pr.height} 이에요 (${W}×${H} 이어야 해요)` : '', short && pr.duration > 180 ? `${Math.round(pr.duration)}초예요. 쇼츠는 180초까지예요` : ''].filter(Boolean).join(' · ');
  put('file', !fileBad, fileBad || `${pr.width}×${pr.height} · ${r1(pr.duration)}초`, fileBad ? { go: 'cut' } : {});
  put('black', !m.black.length, m.black.length ? `${m.black.map(b => `${b[0]}~${b[1]}초`).join(', ')} 화면이 까매요` : '검은 화면이 없어요', m.black.length ? { go: 'cut', at: m.black[0][0] } : {});
  const quiet = !pr.hasAudio || m.lufs != null && m.lufs <= -50;
  put('sound', !quiet && loudOk(m.lufs), quiet ? '소리가 거의 없어요' : loudOk(m.lufs) ? '휴대폰에서 듣기 알맞은 크기예요' : m.lufs < -20 ? '소리가 작아요' : '소리가 너무 커요', quiet ? { go: 'subs' } : loudOk(m.lufs) ? {} : { sound: true });
  put('read', !hard.length, hard.length ? `읽기 전에 지나가는 줄이 ${hard.length}개 있어요` : '모두 읽을 시간이 있어요');
  const ask = [...AI_CHECKS.filter(id => (id !== 'thumb' || thAI) && (id !== 'link' || br.intro && fin.frame) && (id !== 'words' && id !== 'dup' || rows.length)), ...(hard.length ? ['read'] : [])].filter(id => !only || only.includes(id) || id === 'read' || !prev.items.some(x => x.id === id));
  if (only) for (const x of prev.items) if (AI_CHECKS.includes(x.id) && !ask.includes(x.id)) items[x.id] = x;
  if (ask.length) {
    prog({ stage: 'look' });
    const fps = pr.duration <= 60 ? 2 : 1, list = await sheets(E, ctx, E.p(vid), 'final', 0, pr.duration, fps, 5, 4, 270);
    const RULE = {
      link: `${ONE_STORY} 셋이 다른 이야기를 하면 불합격. 고칠 때는 thumb·intro·title 을 한 세트로 모두 쓴다 (고칠 필요 없는 칸은 지금 문구 그대로, 화면에 실제로 나오는 내용만).${thAI ? '' : th.asIs ? ' 썸네일은 사용자가 직접 올린 이미지라 평가하지 말고 인트로와 위 제목만 본다.' : ' 썸네일이 아직 없으니 인트로와 위 제목만 본다.'}`,
      hook: '첫 3초 안에 핵심 동작이나 궁금증이 나온다. 소개·로고 때문에 늦어지면 불합격. (go: cut 또는 brand)',
      title: '화면 위 두 줄 제목이 관전 포인트 하나를 구체적으로 약속하고, 영상 안에 그 답이 있다. (title 로 새 제목)',
      fact: '화면·자막의 선수 이름·대회·기록·기술 이름이 아래 확인된 정보와 맞는다. 확인된 정보에 없는 이름·기록을 단정하면 불합격. 주인이 직접 적은 이름일 수 있으니 why 는 "OO 이름이 맞는지 확인해 주세요"처럼 쓴다. 고칠 문구는 새 이름을 지어내지 말고 그 이름·수치만 뺀 자연스러운 말로. 옷 색이나 차림으로 사람을 부르지 않는다 (예: "남색 싱글릿" 금지). (subs 또는 title)',
      cover: '자막·동그라미·로고가 선수의 결정적 동작이나 점수판을 가리지 않는다. 원본 방송 그래픽끼리 겹친 것은 제외. (go: marks 또는 subs)',
      words: '오타·깨진 글자·"놀라운 기술입니다" 같은 상투어가 없다. 실제로 말한 감탄사는 괜찮다. (subs)',
      dup: '위 제목과 자막, 또는 자막끼리 같은 말을 되풀이하지 않고 구독 요청은 한 번만 나온다. (subs, 뺄 줄은 t 를 "")',
      end: '답이 나온 뒤 늘어지지 않고, 말이나 동작이 중간에 잘리지 않고 끝난다. (go: cut 또는 brand)',
      thumb: `썸네일 ${E.p('편집/AI썸네일.jpg')} 을 Read 로 본다. 작게 봐도 글자가 읽히고 영상에 실제로 있는 내용이다. (thumb 로 새 카피)`,
      read: `이 줄들은 읽기 전에 지나간다고 측정됐다: ${JSON.stringify(hard)}. 반드시 ok=false 로 두고 줄마다 뜻을 지킨 짧은 문구를 subs 에 쓴다 (한글 1초 9자 이하).`,
    };
    ctx.log(`완성본에서 ${ask.length}가지를 봐요: ${ask.map(id => CHECKS[id]).join(', ')}`);
    const j = await askClaude(E, ctx, `너는 ${st.name || '유튜브'} 채널(${st.genre}) ${short ? '쇼츠' : '영상'}의 마지막 검수자다. 완성본을 보고 아래 항목만 판단한다.
원칙: 그냥 올려도 되는 정도면 ok=true. 취향 차이나 "더 좋게" 할 수 있는 정도로는 불합격시키지 않는다. 시청자가 바로 이상하다고 느낄 문제만 ok=false.
완성본 프레임 (Read 로 모두 본다, 시각은 완성본 기준):
${list}
확인된 정보 (이것만 사실로 본다):
- 원본: ${JSON.stringify(rd('소스.json', []).map(x => ({ title: x.title, channel: x.channel })))} · 에피소드: ${JSON.stringify({ title: E.s.title, note: E.s.note || '' })}
- 선수: ${JSON.stringify(plan.who || '')} · 주인 메모: ${JSON.stringify(memoOf(E))} · 조사 ${E.p('조사/research.md')} (있으면 Read)
${talk ? '이 영상 형식: 인트로·아웃트로가 없다. 두 줄 제목이 훅이고 끝의 ㅋㅋㅋ 웃음 장면이 마무리다 (늘어진 것도 오타도 아니다). go "brand" 는 쓰지 않는다.\n' : ''}화면 위 제목: ${JSON.stringify({ l1: fin.frame?.l1 || '', l2: fin.frame?.l2 || '' })} · 인트로·아웃트로: ${JSON.stringify(br.intro ? { intro: br.intro, outro: br.outro } : null)} · 썸네일 카피: ${JSON.stringify(hasTh ? { top: th.top, bot: th.bot } : null)}
자막 (i = 줄 번호, 시각은 인트로 빼고): ${JSON.stringify(rows.map((r, i) => ({ i, s: r.s, e: r.e, t: r.ko || r.en, 말: r.kind === 'sp' })))}
항목:
${ask.map(id => `- ${id}: ${RULE[id]}`).join('\n')}
답 규칙: why = 무엇이 문제인지(또는 왜 괜찮은지) 쉬운 한국어 한 문장 50자 이하. at = 문제가 보이는 완성본 시각(초, 없으면 null). ok=false 면 고칠 방법을 하나 꼭 넣는다: subs [{"i":줄 번호,"t":"새 문구"}] / title {"l1":"","l2":""} (각 14자 안팎, 지금 제목과 같은 언어) / intro {"l1":"","l2":""} (link 만, 각 12자 안팎, 지금 인트로와 같은 언어) / thumb {"top":"","bot":""} (공백 빼고 top 12자·bot 16자 이하) / go ("cut" 컷, "marks" 동그라미, "subs" 자막, "brand" 인트로·아웃트로, "thumb" 썸네일). 문구로 고칠 수 있으면 go 대신 문구를 쓴다. 강조 표시 [[ ]] 는 유지한다.
평가표: 위 항목과 별개로, 완성본 전체를 처음 보는 시청자 눈으로 채점한다 (0~10점, 0.5점 단위).
- fresh 소재 신선도: 이미 많이 본 장면·주제인가, 처음 보는 볼거리인가
- chara 캐릭터 개성: 화면의 선수나 진행자가 기억에 남는가
- feel 시청자 공감도: 레슬링을 하거나 보는 사람이 "맞아"라고 느낄 부분이 있는가
- story 스토리 개연성: 제목의 약속 → 장면 → 답이 자연스럽게 이어지는가
- next 다음 화 기대감: 끝나고 이 채널의 다음 영상을 보고 싶어지는가
채점 기준: 5 = 흔한 쇼츠 수준, 7 = 확실히 좋음, 9 이상 = 화면에서 근거를 바로 댈 수 있을 만큼 뛰어남. 후하게 주지 말고 항목끼리 차이를 둔다. why = 화면에서 본 근거 한 문장, up = 점수를 올릴 가장 쉬운 방법 하나 (둘 다 쉬운 한국어 50자 이하, 지어낸 이름·기록 금지, 옷 색으로 사람을 부르지 않기).
${wantView ? `가상 시청자: 이 채널을 모르는 사람 100명이 쇼츠를 넘기다가 이 완성본을 처음 만났다고 상상한다. 레슬링을 모르는 사람이 절반 넘게 섞여 있다. 처음부터 순서대로 보며 어디서 몇 명이 넘기는지 적는다.
- viewers 는 4~7개, 시간순. 첫 지점은 t 3 이하, 마지막 지점은 영상 끝(t ${r1(pr.duration)}), 사이는 사람이 많이 빠지는 순간을 고른다. t = 완성본 시각(초), n = 그때까지 남은 사람 수 (0~100, 뒤로 갈수록 같거나 줄어든다).
- 후하게 주지 않는다. why = 앞 지점부터 여기까지 사람들이 넘긴 이유를 화면에서 본 근거로 한 문장, up = 덜 넘기게 할 가장 쉬운 방법 하나. 채널 로고·인트로·아웃트로는 주인이 넣기로 정한 것이라 빼라고 하지 말고 그 앞뒤 장면·자막으로 푼다 (둘 다 쉬운 한국어 50자 이하, 지어낸 이름·기록 금지, 옷 색으로 사람을 부르지 않기).
` : ''}JSON 하나만: {"items":[{"id":"","ok":true,"why":"","at":null}],"scores":[{"id":"fresh","n":6.5,"why":"","up":""}]${wantView ? ',"viewers":[{"t":3,"n":70,"why":"","up":""}]' : ''}}`, x => {
      if (!Array.isArray(x.items)) return 'items 배열이 있어야 해요.';
      if (!scoreFix(x.scores)) return `scores 에 ${Object.keys(SCORES).join(', ')} 가 모두 있고 n(0~10 숫자)과 why 가 있어야 해요.`;
      if (wantView && !viewFix(x.viewers, pr.duration)) return `viewers 는 4~7개, 첫 t 는 3 이하, 마지막 t 는 ${r1(pr.duration)}, n(0~100 숫자)과 why 가 모두 있어야 해요.`;
      const used = new Set(); let title = false, linked = false;
      for (const id of ask) {
        const q = x.items.find(y => y && y.id === id); if (!q) return `${id} 항목이 빠졌어요.`;
        if (typeof q.ok !== 'boolean' || !String(q.why || '').trim()) return `${id} 에 ok(true/false)와 why 가 있어야 해요.`;
        if (id === 'read') q.ok = false;
        if (q.ok) continue;
        q.subs = (Array.isArray(q.subs) ? q.subs : []).filter(y => y && Number.isInteger(y.i) && rows[y.i] && typeof y.t === 'string' && y.t.trim() !== (rows[y.i].ko || rows[y.i].en) && !used.has(y.i)).map(y => ({ i: y.i, t: y.t.trim().slice(0, 120) })); q.subs.forEach(y => used.add(y.i));
        const two = (o, a, b, n) => o && (String(o[a] || '').trim() || String(o[b] || '').trim()) ? { [a]: String(o[a] || '').trim().slice(0, n), [b]: String(o[b] || '').trim().slice(0, n) } : null;
        q.title = title ? null : two(q.title, 'l1', 'l2', 30); if (q.title) title = true;
        q.intro = id === 'link' ? two(q.intro, 'l1', 'l2', 24) : null; const claimed = linked && (id === 'title' || id === 'thumb');
        q.thumb = (id === 'thumb' && !linked) || (id === 'link' && thAI) ? two(q.thumb, 'top', 'bot', 30) : null;
        if (id === 'link') { if (!q.intro || !q.title || (thAI && !q.thumb)) return 'link 가 불합격이면 intro, title' + (thAI ? ', thumb' : '') + ' 를 한 세트로 써야 해요.'; linked = true; q.subs = []; }
        if (claimed && !q.subs.length) { q.ok = true; q.why = '"이어지는 말"에서 같이 고쳐요'; continue; }
        if (!CHECK_GO.includes(q.go)) q.go = '';
        if (talk && q.go === 'brand') q.go = 'cut';
        if (!q.subs.length && !q.title && !q.thumb && !q.intro && !q.go) q.go = { hook: 'cut', end: 'cut', cover: 'marks', thumb: 'thumb' }[id] || 'subs';
      }
      return '';
    });
    score = scoreFix(j.scores); if (wantView) view = viewFix(j.viewers, pr.duration);
    for (const id of ask) { const q = j.items.find(y => y.id === id), at = Number.isFinite(q.at) && q.at >= 0 && q.at <= pr.duration ? r1(q.at) : null;
      put(id, q.ok, id === 'read' ? items.read.why : String(q.why).trim().slice(0, 120), { ...(at != null ? { at } : {}), ...(q.ok ? {} : { ...(q.subs.length ? { subs: q.subs.map(y => ({ ...y, was: rows[y.i].ko || rows[y.i].en })) } : {}), ...(q.title ? { title: q.title, was: { l1: fin.frame?.l1 || '', l2: fin.frame?.l2 || '' } } : {}), ...(q.thumb ? { thumb: q.thumb, wasThumb: { top: th.top || '', bot: th.bot || '' } } : {}), ...(q.intro ? { intro: q.intro, wasIntro: { l1: br.intro?.l1 || '', l2: br.intro?.l2 || '' } } : {}), ...(q.go && !q.subs.length && !q.title && !q.thumb ? { go: q.go } : {}) }) }); }
  }
  for (const x of prev?.items || []) if (x.skip && items[x.id] && !items[x.id].ok) items[x.id].skip = true;   // "이대로 둘게요" 는 다시 점검해도 안 물어요
  const out = Object.keys(CHECKS).map(id => items[id]).filter(Boolean), bad = out.filter(x => !x.ok && !x.skip);
  if (exists(E.p('업로드/영상.mp4'))) { fs.copyFileSync(E.p(vid), E.p('업로드/영상.mp4')); if (hasTh) fs.copyFileSync(E.p('편집/AI썸네일.jpg'), E.p('업로드/썸네일.jpg')); }   // 업로드 글을 먼저 만들었으면 올릴 파일도 새것으로
  writeJson(E.p('편집/AI점검.json'), { at: Date.now(), video: vid, videoM: Math.round(fs.statSync(E.p(vid)).mtimeMs), items: out, ...(score ? { score } : {}), ...(view ? { view } : {}) });
  prog({ stage: 'done' });
  ctx.log(bad.length ? `고칠 것 ${bad.length}개: ${bad.map(x => x.name).join(', ')} · 통과 ${out.length - bad.length}개` : `모두 통과 (${out.length}개)`);
}
export function checkView(E) {
  try { const j = readJson(E.p('편집/AI점검.json')), v = checkVideo(E); return { ...j, stale: v !== j.video || Math.abs(fs.statSync(E.p(v)).mtimeMs - j.videoM) > 1500 }; } catch { return null; }
}

async function aiupload(E, ctx) {
  const vid = UP_VIDS.find(f => exists(E.p(f)));
  if (!vid) throw new StepError('완성 영상이 먼저예요. AI 편집 단계를 끝내세요.');
  const rd = (f, d) => { try { return readJson(E.p(f)); } catch { return d; } };
  const st = styleOf(E), short = E.s.format !== 'long', srcs = rd('소스.json', []);
  const plan = rd('편집/AI컷.json', {}), fin = rd('편집/AI완성.json', {}), th = rd('편집/AI썸네일.json', {}), br = st.skin === 'talk' ? {} : rd('편집/AI인트로아웃트로.json', {});
  const capsTxt = (() => { try { return fs.readFileSync(E.p('편집/AI자막.json'), 'utf8').slice(0, 3000); } catch { return ''; } })();
  const ranges = upRanges(plan.cuts), dur = r1((Array.isArray(plan.cuts) ? plan.cuts : []).reduce((t, c) => t + (c.b - c.a) / Math.min(1, Math.max(0.1, +c.speed || 1)), 0));
  const emph = memoOf(E);
  ctx.log(emph ? `Claude 가 핵심 메모대로 제목·설명란·해시태그를 써요… ("${emph.slice(0, 60)}${emph.length > 60 ? '…' : ''}")` : 'Claude 가 제목·설명란·해시태그를 써요…');
  const j = await askClaude(E, ctx, `${skills(ctx, ['upload-pack-maker'])}너는 ${st.name || '만두귀 김대리'} 유튜브 채널(${st.genre}) ${short ? '쇼츠' : '롱폼'} 업로드 담당이다. 이 영상의 제목·설명란·해시태그·고정 댓글을 쓴다.
${memoBlock(E, `  - 제목 3안 중 2안 이상에 메모의 키워드(또는 핵심 정보)를 앞쪽 20자 안에 넣는다.
  - desc_ko 1줄과 desc_en 1줄에 반드시 넣는다. 정보(국적·소속·기록·대회 등)는 설명란에 그대로 살린다.
  - hashtags 1개 이상, tags 2개 이상을 메모 키워드에서 만든다.`)}${st.voice ? '채널 화자: ' + st.voice + '\n' : ''}영상 정보 (지어내지 말고 여기 있는 것만):
- 원본: ${JSON.stringify(srcs.map(s => ({ title: s.title, channel: s.channel })))}
- 에피소드 제목·메모: ${JSON.stringify({ title: E.s.title, note: E.s.note || '' })}
- 편집 서사: ${JSON.stringify(plan.story || null)} · 장면: ${JSON.stringify((plan.moments || []).slice(0, 12))} · 선수: ${JSON.stringify(plan.who || '')}
- 화면 위 제목: ${JSON.stringify(fin.frame || E.s.titleText || null)} · 썸네일 카피: ${JSON.stringify({ top: th.top, bot: th.bot })} · 인트로·아웃트로: ${JSON.stringify(br.intro ? { intro: br.intro, outro: br.outro } : st.skin === 'talk' ? null : E.s.brandText || null)}
- 자막 (일부): ${capsTxt || '(없음)'}
- 조사 파일 ${E.p('조사/research.md')} 이 있으면 Read 로 보고 A·B 등급 사실만 쓴다. 확인 안 된 선수 이름·대회·기록은 쓰지 않는다${emph ? ' (단 ★ 핵심 메모에 있는 정보는 써도 된다)' : ''}. 원본 계정 이름·핸들(예: suiduova_kaz)을 선수 이름으로 바꿔 쓰지 않는다 (출처 줄에는 자동으로 들어가요).
규칙:
- 제목은 한국어로 3안(ko). 각 안은 결과·질문·숫자 등 다른 각도. 핵심 단어(기술 이름·선수 이름)를 앞쪽 20자 안에. 해시태그(#)는 제목에 넣지 않는다 (따로 붙여요). 공백 포함 ${short ? 40 : 60}자 이하. 영상에 없는 내용은 약속하지 않는다.
${short && hookTitleOk(st) ? `- ${HOOK_TITLE}
- 3안 중 하나는 영상 0~1초 화면 훅(${st.skin === 'talk' ? '' : `인트로 ${JSON.stringify(br.intro || (E.s.brandText || {}).intro || null)} · `}위 제목 ${JSON.stringify(fin.frame || E.s.titleText || null)})과 같은 문장으로 쓰고 그 안을 pick 으로 고른다 (제목으로 들어온 사람이 첫 1초에 같은 말을 보게). 나머지 두 안은 의문형 하나, 과장 주장형 하나.
` : ''}- 각 안마다 영어판(en)도: 같은 뜻, 자연스러운 영어, ${short ? 50 : 70}자 이하.
- hashtags: 3개, # 없이. 한국어 1~2개 + 영어 1개 (예: 레슬링, wrestling, 기술 이름). 띄어쓰기 없이.
- desc_ko: 설명란 첫 두 줄 (검색에 보이는 부분). 1줄 = 이 영상에서 보는 기술·장면, 2줄 = 왜 볼 만한지. 각 60자 이하.
- desc_en: 같은 내용 영어 두 줄.
- ${short ? 'steps: 기술 단계 2~4개, "① ..." 처럼 짧게 (한국어).' : 'chapters: [["0:00","도입"], ...] 3개 이상, 각 10초 이상, 0:00 으로 시작 (완성 영상 기준, 길이 약 ' + dur + '초).'}
- pinned: 고정 댓글 한 줄 질문 (시청자가 자기 경험을 답하게, 한국어 + " / " + 영어).
- tags: 검색 태그 8~12개 (한국어·영어 섞어서, 동의어 포함).
JSON 하나만 답해라:
{"titles":[{"ko":"","en":"","why":"이 각도인 이유 한 줄"}],"pick":0,"hashtags":["","",""],"desc_ko":["",""],"desc_en":["",""],${short ? '"steps":["① "]' : '"chapters":[["0:00",""]]'},"pinned":"","tags":[""]}`,
    x => {
      if (!Array.isArray(x.titles) || x.titles.length < 3) return 'titles 3개가 있어야 해요.';
      for (const [i, t] of x.titles.entries()) {
        if (!t || !String(t.ko || '').trim() || !String(t.en || '').trim()) return `${i + 1}번째 제목에 ko, en 이 있어야 해요.`;
        t.ko = String(t.ko).replace(/#\S+/g, '').replace(/\s+/g, ' ').trim(); t.en = String(t.en).replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
        if (t.ko.length > (short ? 48 : 70)) return `${i + 1}번째 한국어 제목이 ${t.ko.length}자예요 (${short ? 40 : 60}자 이하).`;
      }
      if (!Number.isInteger(+x.pick) || +x.pick < 0 || +x.pick >= x.titles.length) x.pick = 0;
      x.hashtags = (Array.isArray(x.hashtags) ? x.hashtags : []).map(h => hashOf(h).slice(1)).filter(Boolean).slice(0, 3);
      if (x.hashtags.length < 2) return 'hashtags 가 2~3개 있어야 해요.';
      if (!Array.isArray(x.desc_ko) || !x.desc_ko.filter(Boolean).length || !Array.isArray(x.desc_en) || !x.desc_en.filter(Boolean).length) return 'desc_ko, desc_en 이 있어야 해요.';
      if (short && (!Array.isArray(x.steps) || !x.steps.length)) x.steps = [];
      if (!short && (!Array.isArray(x.chapters) || x.chapters.length < 3 || String(x.chapters[0][0]) !== '0:00')) return 'chapters 는 0:00 으로 시작해 3개 이상이어야 해요.';
      x.tags = (Array.isArray(x.tags) ? x.tags : []).map(t => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 15);
      return '';
    });
  const pick = j.titles[+j.pick] || j.titles[0];
  const multi = srcs.length > 1 && srcs.every(x => Number.isFinite(+x.mdur) && +x.mdur > 0), per = multi ? partRanges(srcs.map(x => ({ offset: +x.offset || 0, dur: +x.mdur })), plan.cuts) : null;
  const credit = srcs.map((s, i) => { const rg = per ? per[i] : ranges; if (per && !rg.length) return null; return `- ${s.channel ? s.channel + ' · ' : ''}${s.title || ''}${s.local ? '' : s.url ? ' (' + s.url + ')' : ''}${rg.length ? ' · 사용 구간 ' + rg.join(', ') : ''}`; }).filter(Boolean);
  const desc = [...j.desc_ko.filter(Boolean), '', ...j.desc_en.filter(Boolean), '',
    ...(short ? (j.steps.length ? ['[기술 단계]', ...j.steps] : []) : ['[Chapters]', ...j.chapters.map(([t, n]) => `${t} ${n}`)]), ...(short ? (j.steps.length ? [''] : []) : ['']),
    '[출처 · Source]', ...(credit.length ? credit : ['- (없음)']), 'Clips used for commentary and analysis.', st.disclaimer || '경기 장면은 해설·분석 목적으로 일부만 사용했습니다.', '',
    j.hashtags.map(hashOf).join(' ')].join('\n').slice(0, 5000);
  const titles = j.titles.map(t => ({ ...t, full: upTitle(t.ko, j.hashtags, short), fullEn: upTitle(t.en, j.hashtags, short) }));
  fs.mkdirSync(E.p('업로드'), { recursive: true });
  fs.copyFileSync(E.p(vid), E.p('업로드/영상.mp4'));
  const thumb = exists(E.p('편집/AI썸네일.jpg')) ? (fs.copyFileSync(E.p('편집/AI썸네일.jpg'), E.p('업로드/썸네일.jpg')), '업로드/썸네일.jpg') : null;
  const pack = { ai: true, title: st.en ? upTitle(pick.en, j.hashtags, short) : upTitle(pick.ko, j.hashtags, short), titleEn: upTitle(pick.en, j.hashtags, short), titles, pick: +j.pick || 0, description: desc, hashtags: j.hashtags, tags: j.tags, pinned: j.pinned || '',
    format: short ? 'shorts' : 'long', video: '업로드/영상.mp4', fromVideo: vid, thumbnail: thumb, sources: srcs.map(s => ({ url: s.url, title: s.title, channel: s.channel })), ranges, created: new Date().toISOString() };
  writeJson(E.p('업로드/업로드.json'), pack);
  fs.writeFileSync(E.p('업로드/업로드.txt'), `제목\n${pack.title}\n\n다른 제목\n${titles.map((t, i) => `${i + 1}. ${t.full}\n   EN: ${t.fullEn}`).join('\n')}\n\n설명란\n${desc}\n\n고정 댓글\n${pack.pinned}\n\n태그\n${pack.tags.join(', ')}\n\n영상: 업로드/영상.mp4 (${vid.replace('편집/', '')})\n썸네일: ${thumb || '(없음)'}\n\n※ 실행기는 유튜브에 직접 올리지 않아요. YouTube Studio 에 위 내용을 복사해 올리세요.\n`);
  ctx.log(`업로드 글 완성: "${pack.title}"`);
}

const srcFileOf = (E, info) => info.sdrFile && exists(E.p(info.sdrFile)) ? E.p(info.sdrFile) : info.local ? String(info.url || '').replace(/^file:\/\//, '') : info.full && E.p(info.full);
// 합본 시각 → 원본마다 쓴 구간 (설명란 출처용). parts = [{offset, dur}]
export function partRanges(parts, cuts) {
  const per = parts.map(() => []);
  for (const c of Array.isArray(cuts) ? cuts : []) {
    let a = +c.a; const b = +c.b; if (!(b > a)) continue;
    for (const [i, p] of parts.entries()) { const s = +p.offset || 0, e = s + (+p.dur || 0); if (a < e && b > s) per[i].push({ a: Math.max(a, s) - s, b: Math.min(b, e) - s }); }
  }
  return per.map(r => upRanges(r));
}

// ---------- 가안: 1차 컷을 그리기 전에 Claude 가 쇼츠 가안 2~3개를 내고, 내가 하나 골라 장면을 빼고 확정해요 ----------
// 편집/AI가안.json {file, dur, parts, drafts:[{concept, engine, engineName, question, punch, total, scenes:[{a,b,role,why,img,src,la,lb}]}]}
// 고른 가안은 /run aicut body.draft {i, keep} → E.s.draft {i, picks, story} → 1차 컷이 장면 고르기를 건너뛰고 그 장면으로 잘라요.
const DRAFT_ROLES = ['hook', '근거', '전환', '마무리'];
async function aidraft(E, ctx) {
  const st = styleOf(E), info = source(E); await ensureH264(info.file, ctx); const dur = (await probe(info.file, ctx)).duration;
  if (!dur) throw new StepError('영상 길이를 못 읽었어요.');
  delete E.s.draft;
  const T = (+E.s.target >= 10 ? Math.min(180, Math.round(+E.s.target)) : 0) || (st.kind === 'sport' ? st.len || SPORT_LEN : 0), sLo = T ? Math.max(8, Math.round(T * 0.6)) : 15, sHi = T ? Math.round(T * 1.3) : 40, tMax = (T ? Math.round(T * 1.6) + 5 : 60) + 25;
  const tr = transcript(E, info), eks = Object.keys(engOf(st));
  ctx.log(info.parts ? `원본 ${info.parts.length}개 합본을 2초 간격으로 훑어봐요…` : '전체 영상을 2초 간격으로 훑어봐요…');
  const coarse = await sheets(E, ctx, info.file, 'coarse', 0, dur, 0.5, 6, 5, 320);
  ctx.log(briefOf(E) ? `Claude 가 내 기획대로 가안 2~3개를 짜요… ("${briefOf(E).slice(0, 60)}${briefOf(E).length > 60 ? '…' : ''}")` : 'Claude 가 가안 2~3개를 짜요…');
  const j = await askClaude(E, ctx, `${shortBrief(E.s)}너는 ${st.genre} 쇼츠 편집자다. 아래 영상으로 만들 세로 쇼츠의 가안을 서로 다른 방향으로 2~3개 낸다. 사람이 이 중 하나를 골라 1차 컷을 만든다.
영상: "${info.title}" (${info.channel}), 길이 ${Math.round(dur)}초.${info.parts ? ' 여러 원본의 장면을 섞어 하나의 이야기로 엮어도 된다 (같은 기술 비교, 한 선수 모음, 역전 흐름 등). 단 원본마다 다른 사람·다른 경기일 수 있다: 이름·자막·얼굴로 같은 사람임이 확실할 때만 한 인물로 엮고, 아니면 "다른 선수들의 같은 기술"처럼 사실대로 엮는다. 한 장면은 한 원본 안에서만 (위 [초~초] 경계를 넘지 말 것).' : ''}
아래 썸네일 시트를 Read 도구로 전부 보고 판단해라:
${coarse}
${tr ? '영어 중계 자막(원본 시각):\n' + tr : ''}
${brainPick(st)}
MONEY 를 고르는 기준: ${st.pick}.
가안마다: concept = 한 줄 컨셉 (예: "같은 싱글렉 3경기 비교", "1분 만에 뒤집힌 역전"), engine, question = 이 쇼츠가 던질 질문, punch = 결을 닫는 한 줄(원본에 있는 것만), scenes = 쓸 장면 2~5개 [{a, b, role, why}] (role 은 ${DRAFT_ROLES.join('|')}, 각 b-a 는 3~${sHi}초, 합계 ${sLo}~${tMax}초, 결정적 순간 앞 2초 이상 포함).
가안끼리는 장면 조합이나 이야기 방향이 확실히 달라야 한다. 시각은 시트에서 직접 확인한 초(소수점 1자리).${briefBlock(E, '가안 2~3개 모두 이 기획 안에서 짠다. 가안끼리는 기획을 해석하는 방식(장면 선택·순서·강조)만 다르게 하고, 기획 밖의 다른 영상을 제안하지 않는다. 가안마다 못 한 것은 그 가안의 gap 에 적는다')}
JSON 하나만 답해라: {"drafts":[{"concept":"","engine":"${eks.join('|')}","question":"","punch":""${briefOf(E) ? ',"gap":"이 가안에서 기획 중 원본에 없어 못 한 것 (없으면 빈 문자열)"' : ''},"scenes":[{"a":0,"b":0,"role":"hook","why":"한 줄"}]}]}`,
    x => {
      if (!Array.isArray(x.drafts) || x.drafts.length < 2 || x.drafts.length > 3) return 'drafts 는 2~3개여야 해요.';
      for (const [i, d] of x.drafts.entries()) {
        if (!d || !String(d.concept || '').trim()) return `${i + 1}번 가안에 concept 가 없어요.`;
        if (!eks.includes(d.engine)) d.engine = eks[0];
        if (!Array.isArray(d.scenes) || !d.scenes.length || d.scenes.length > 5) return `${i + 1}번 가안 scenes 는 1~5개여야 해요.`;
        for (const [k, c] of d.scenes.entries()) { if (!(+c.b > +c.a)) return `${i + 1}번 가안 ${k + 1}번 장면 b 가 a 보다 커야 해요.`; if (+c.a < 0 || +c.b > dur + 1) return `${i + 1}번 가안 장면 시각은 0~${Math.round(dur)}초 안이어야 해요.`; if (!DRAFT_ROLES.includes(c.role)) c.role = k ? '근거' : 'hook'; }
        const tot = d.scenes.reduce((t, c) => t + (c.b - c.a), 0); if (tot > tMax + 10) return `${i + 1}번 가안 장면 합계 ${r1(tot)}초가 너무 길어요 (${tMax}초 이하).`;
      }
      return '';
    });
  fs.mkdirSync(E.p('편집/가안'), { recursive: true });
  for (const f of fs.readdirSync(E.p('편집/가안'))) fs.rmSync(E.p('편집/가안', f), { force: true });
  const parts = info.parts || null, partOf = t => parts ? Math.max(0, parts.findIndex(p => t >= p.offset && t < p.offset + p.dur)) : 0;
  const drafts = [];
  for (const [i, d] of j.drafts.entries()) {
    const scenes = [];
    for (const [k, c] of d.scenes.entries()) {
      const a = r1(Math.max(0, +c.a)), pe = parts ? parts[partOf(a)].offset + parts[partOf(a)].dur : dur, b = r1(Math.min(dur, pe, +c.b)), mid = r1((a + b) / 2), img = `편집/가안/d${i + 1}_${k + 1}.jpg`;
      try { await ff(['-y', '-ss', String(mid), '-i', info.file, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', E.p(img)], ctx); } catch (e) { if (e instanceof StopError) throw e; }
      const si = partOf(a), off = parts ? parts[si].offset : 0;
      scenes.push({ a, b, role: c.role, why: String(c.why || '').slice(0, 120), img: exists(E.p(img)) ? img : '', src: si, la: r1(a - off), lb: r1(b - off) });
    }
    drafts.push({ gap: String(d.gap || '').trim().slice(0, 200), concept: String(d.concept).trim(), engine: d.engine, engineName: engOf(st)[d.engine].name, question: String(d.question || '').trim(), punch: String(d.punch || '').trim(), total: r1(scenes.reduce((t, c) => t + c.b - c.a, 0)), scenes });
  }
  writeJson(E.p('편집/AI가안.json'), { brief: briefOf(E) || null, vtype: E.s.vtype || 'highlight', at: Date.now(), file: path.relative(E.dir, info.file), dur: r1(dur), parts: parts ? parts.map(p => ({ title: p.title, channel: p.channel, offset: p.offset, dur: p.dur })) : [{ title: info.title, channel: info.channel, offset: 0, dur: r1(dur) }], drafts });
  ctx.log(`가안 ${drafts.length}개: ${drafts.map((d, i) => `${i + 1}) ${d.concept}`).join(' · ')}`);
}
// 지속모드: 가안 2~3개 가운데 하나를 AI 가 골라요 (글만 보고, 영상은 다시 안 봐요)
async function pickDraft(E, ctx) {
  const J = readJson(E.p('편집/AI가안.json')), st = styleOf(E);
  const j = await askClaude(E, ctx, `너는 ${st.genre} 쇼츠 편집자다. 이번 할 일: 아래 가안 중 1차 컷으로 만들 하나를 고른다. 파일은 읽지 말고 이 글만 보고 정해라.
기준 (중요한 순서): ① 기획에 맞고 못 한 것(gap)이 적다 ② 첫 2초에 멈추게 하는 장면으로 시작한다 ③ 질문과 마무리가 한 이야기로 이어진다.
${J.brief ? '기획: ' + J.brief : '기획: (없음)'}
${JSON.stringify(J.drafts.map((d, i) => ({ n: i + 1, concept: d.concept, question: d.question, punch: d.punch, gap: d.gap || '', total: d.total, scenes: d.scenes.map(c => ({ role: c.role, sec: r1(c.b - c.a), why: c.why })) })))}
JSON 하나만 답해라: {"n":1,"why":"고른 이유 한 줄"}`, x => J.drafts[+x.n - 1] ? '' : `n 은 1~${J.drafts.length} 이어야 해요.`);
  ctx.log(`AI 가 가안 ${+j.n}번을 골랐어요: ${String(j.why || '').slice(0, 160)}`);
  return { ...draftChoice(E, { i: +j.n - 1 }), auto: true, why: String(j.why || '').slice(0, 160) };
}
// 고른 가안 → 1차 컷에 넘길 장면·서사 (keep = 남길 장면 번호들)
export function draftChoice(E, sel) {
  let J; try { J = readJson(E.p('편집/AI가안.json')); } catch { throw new StepError('가안이 없어요. 가안 만들기를 먼저 해 주세요.'); }
  const d = J.drafts[+sel.i]; if (!d) throw new StepError('그런 가안이 없어요.');
  const keep = Array.isArray(sel.keep) ? sel.keep.map(Number).filter(k => d.scenes[k]) : d.scenes.map((_, k) => k);
  if (!keep.length) throw new StepError('장면을 하나 이상 남겨 주세요.');
  const sc = keep.map(k => d.scenes[k]);
  return { i: +sel.i, picks: sc.map(c => [c.a, c.b]), story: { engine: d.engine, engineName: d.engineName, question: d.question, punch: d.punch, materials: sc.map(c => ({ a: c.a, b: c.b, tags: [c.role], why: c.why })) } };
}

// ---------- HDR 원본 → 일반(SDR) 한 번만 바꾸기 ----------
// HDR(PQ·HLG) 영상을 그대로 쓰면 완성본에 HDR 표시가 따라가서, 폰·브라우저가 화면 전체를 HDR 로 보여 줘요.
// 그러면 위 제목 노랑(#FFD600)이 주황처럼, 빨강이 탁하게 보여요. 그래서 AI 단계 전에 원본을 한 번 SDR(BT.709)로 바꿔 둬요 (소스.json sdrFile).
export const isHdrRaw = raw => /smpte2084|arib-std-b67/i.test(String(raw || ''));
export async function ensureSdr(E, ctx) {
  let list; try { list = readJson(E.p('소스.json')); } catch { return; }
  if (!Array.isArray(list)) return;
  let changed = false;
  for (const [i, info] of list.entries()) {
    if (!info || (info.sdrFile && exists(E.p(info.sdrFile))) || info.sdrChecked) continue;
    const file = info.local ? String(info.url || '').replace(/^file:\/\//, '') : info.full && E.p(info.full);
    if (!file || !exists(file)) continue;
    const pr = await probe(file, ctx);
    if (!isHdrRaw(pr.raw)) { info.sdrChecked = true; changed = true; continue; }
    const rel = `원본/sdr_${i + 1}.mp4`;
    ctx.log('원본이 HDR 영상이에요. 색이 틀어지지 않게 일반(SDR) 영상으로 한 번 바꿔요… (영상 길이의 절반쯤 걸려요)');
    try {
      await toSdr(file, E.p(rel), ctx);
      info.sdrFile = rel; changed = true; ctx.log(`일반 영상으로 바꿨어요: ${rel}`);
    } catch (e) {
      if (e instanceof StopError) throw e;
      fs.rmSync(E.p(rel), { force: true }); info.sdrChecked = true; changed = true;
      ctx.log('HDR → 일반 변환을 못 했어요 (이 맥에서 OpenCL 을 못 씀). 원본 그대로 써요. 색이 조금 다르게 보일 수 있어요: ' + lastLines(e.err || e.message));
    }
  }
  if (changed) writeJson(E.p('소스.json'), list);
  if (list.length > 1) await ensureMerged(E, ctx, list);
  // 스타일·자막은 1차 컷 영상(AI1차컷*.mp4) 위에 그려요. HDR 원본으로 만든 1차 컷이 남아 있으면 그것도 같은 길이 그대로 일반 영상으로 바꿔요 (Claude 다시 안 불러요)
  let cuts = []; try { cuts = fs.readdirSync(E.p('편집')).filter(f => /^AI1차컷(_\w+)?\.mp4$/.test(f)); } catch {}
  for (const f of cuts) {
    const abs = E.p('편집', f); if (!isHdrRaw((await probe(abs, ctx)).raw)) continue;
    const tmp = E.p('편집', '.sdr_' + f);
    ctx.log(`1차 컷(${f})도 HDR 이라 일반 영상으로 바꿔요…`);
    try { await toSdr(abs, tmp, ctx); fs.renameSync(tmp, abs); }
    catch (e) { if (e instanceof StopError) throw e; fs.rmSync(tmp, { force: true }); ctx.log('1차 컷 변환을 못 했어요: ' + lastLines(e.err || e.message)); }
  }
}
// 원본이 여러 개면 한 영상(원본/merged.mp4)으로 이어 붙여요: 1920x1080 안에 맞추고(남는 곳은 검게), 30fps, 소리 없는 원본은 무음.
// 원본마다 합본 속 시작(offset)·길이(mdur)를 소스.json 에 적어 두고, 출처·사용 구간을 원본 시각으로 되돌릴 때 써요.
async function ensureMerged(E, ctx, list) {
  const files = list.map(x => srcFileOf(E, x));
  if (files.some(f => !f || !exists(f))) {
    if (list[0].mergedFile && exists(E.p(list[0].mergedFile)) && list.every(x => x.mdur > 0)) { ctx.log('원본 중 없어진 파일이 있어서, 전에 만든 합본을 그대로 써요.'); return; }
    throw new StepError('원본 영상을 아직 다 못 받았어요. 영상 받기를 먼저 해 주세요.');
  }
  const key = 'v2|' + files.map(f => f + ':' + Math.round(fs.statSync(f).mtimeMs)).join('|');
  if (list[0].mergeKey === key && list[0].mergedFile && exists(E.p(list[0].mergedFile))) return;
  ctx.log(`원본 ${list.length}개를 한 영상으로 이어 붙여요… (가안·1차 컷은 이 합본에서 장면을 골라요)`);
  const prs = []; for (const f of files) prs.push(await probe(f, ctx));
  if (prs.some(p => !p.duration)) throw new StepError('원본 영상 길이를 못 읽었어요.');
  // 화면 방향: 세로 원본이 더 길면 세로(1080x1920) 합본, 아니면 가로 — 세로 쇼츠끼리 섞을 때 검은 띠가 안 생기게
  const portSecs = prs.reduce((t, p) => t + (p.width && p.height && p.height > p.width ? p.duration : 0), 0), total = prs.reduce((t, p) => t + p.duration, 0);
  const [W, H] = portSecs > total / 2 ? [1080, 1920] : [1920, 1080];
  const fc = [], args = [];
  files.forEach((f, i) => { args.push('-i', f);
    fc.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,fps=30,setsar=1,format=yuv420p[v${i}]`);
    fc.push(prs[i].hasAudio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${prs[i].duration.toFixed(3)}[a${i}]`); });
  fc.push(`${files.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${files.length}:v=1:a=1[v][a]`);
  await ff(['-y', ...args, '-filter_complex', fc.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', E.p('원본/merged.mp4')], ctx);
  let t = 0; list.forEach((x, i) => { x.offset = r1(t); x.mdur = r1(prs[i].duration); t += prs[i].duration; });
  list[0].mergedFile = '원본/merged.mp4'; list[0].mergeKey = key; writeJson(E.p('소스.json'), list);
  ctx.log(`합본 완성: ${list.map((x, i) => `원본${i + 1} ${x.offset}~${r1(x.offset + x.mdur)}초`).join(' · ')}`);
}
// HDR → SDR (BT.709): 맥 OpenCL 톤매핑. 소리·길이는 그대로
async function toSdr(src, dst, ctx) {
  await ff(['-y', '-init_hw_device', 'opencl=ocl', '-filter_hw_device', 'ocl', '-i', src, '-map', '0:v:0', '-map', '0:a?',
    '-vf', 'format=p010le,hwupload,tonemap_opencl=tonemap=hable:desat=0:t=bt709:m=bt709:p=bt709:r=tv:format=nv12,hwdownload,format=nv12,format=yuv420p',
    '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', dst], ctx);
}
// ---------- AI 영어판 (api 123) ----------
// 한국어 최종본(AI최종.mp4)과 똑같은 영상을 영어 채널용으로 하나 더: 화면 글자(위 제목·자막·라벨·이름표·인트로·아웃트로)만 영어로 바꿔 같은 틀로 다시 그려요.
// 한국어 파일은 하나도 안 바꿔요. 영어판 결과는 에피소드 안 영어판/ 폴더 (그리는 중간 파일도 거기).
const EN_DIR = '영어판';
const EN_OWN = /^(AI완성|AI최종|AI인트로|AI아웃트로|AI로고|AI흑백마스크|진행_)/;
const HANGUL = /[가-힣ㄱ-ㅎ]/;
const EN_SKIP_KEY = /font|style|look|pos|type|file|path|src|color|col$|^f$|^id$|side|area|snd|mode|url|handle/i;
// 그리기 함수(render·aibrand)는 E.p 로만 파일을 찾아요 → 영어판이 새로 쓰는 파일만 영어판/ 으로 돌리고, 나머지(1차 컷·원본·조사)는 한국어판 것을 그대로 읽어요
export function enEpisode(E) {
  const dir = E.p(EN_DIR);
  const p = (...a) => {
    const rel = path.join(...a.map(String)), parts = rel.split(path.sep);
    if (parts[0] === '편집' && parts.length === 2 && EN_OWN.test(parts[1])) return path.join(dir, rel);
    return E.p(rel);
  };
  return { ...E, p, s: { ...E.s, englishOutput:true, subsOpt: { ...E.s.subsOpt, kimHeader: false }, voice: null, steps: JSON.parse(JSON.stringify(E.s.steps || {})), brandReuse: false } };
}
// 글자 모으기: 한글이 들어간 글만 (글꼴·색·파일 이름 같은 설정 값은 건너뛰어요)
export function enCollect(o, out = [], key = '') {
  if (typeof o === 'string') { if (HANGUL.test(o) && !EN_SKIP_KEY.test(key) && !/\.(mp4|jpg|jpeg|png|mp3|wav|m4a|ttf|otf)$/i.test(o)) out.push(o); return out; }
  if (Array.isArray(o)) { o.forEach(x => enCollect(x, out, key)); return out; }
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) enCollect(v, out, k);
  return out;
}
export function enReplace(o, map, key = '') {
  if (typeof o === 'string') return map.has(o) && !EN_SKIP_KEY.test(key) ? map.get(o) : o;
  if (Array.isArray(o)) return o.map(x => enReplace(x, map, key));
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enReplace(v, map, k)]));
  return o;
}
// 자막 줄 [시작, 끝, 본 줄, 아래 영어 줄, 모양]: 원래 영어 말(아래 줄)이 있으면 그걸 본 줄로, 아래 줄은 비워요 (영어판은 한 줄)
export function enCaptions(caps) {
  return (caps || []).map(c => Array.isArray(c) && HANGUL.test(String(c[2] || '')) && String(c[3] || '').trim() && !HANGUL.test(String(c[3])) ? [c[0], c[1], String(c[3]), '', ...c.slice(4)] : Array.isArray(c) && String(c[3] || '').trim() && !HANGUL.test(String(c[2] || '')) ? [c[0], c[1], c[2], '', ...c.slice(4)] : c);
}
async function aien(E, ctx) {
  const st = styleOf(E), plan = readJson(E.p('편집/AI컷.json'));
  if (!exists(E.p('편집/AI최종.mp4'))) throw new StepError('한국어 최종본(인트로·아웃트로)을 먼저 만들어 주세요.');
  let fin; try { fin = readJson(E.p('편집/AI완성.json')); } catch { throw new StepError('한국어 본편 글자(AI완성.json)가 없어요. 스타일 입히기부터 다시 해 주세요.'); }
  let brand = null; try { brand = readJson(E.p('편집/AI인트로아웃트로.json')); } catch {}
  const prog = progOf(E, 'aien', [['tr', '영어로 옮기기'], ['main', '영어 본편 그리기'], ['brand', '영어 인트로·아웃트로 붙이기'], ['done', '끝']]);
  fs.mkdirSync(E.p(EN_DIR, '편집'), { recursive: true });
  const finC = { ...fin, captions: enCaptions(fin.captions) };
  const bIn = brand ? { intro: brand.intro || {}, outro: brand.outro || {} } : { intro: {}, outro: {} };
  const texts = [...new Set([...enCollect(finC), ...enCollect(bIn)])];
  let up0 = null; try { up0 = readJson(E.p('업로드/업로드.json')); } catch {}
  ctx.log(`영어로 옮길 화면 글자 ${texts.length}개`);
  prog({ info: [['옮길 글자', texts.length + '개']] });
  const j = await askClaude(E, ctx, `너는 미국·영어권 ${st.genre || '레슬링'} 쇼츠 채널의 편집 작가다. 한국어 채널에 올린 쇼츠와 똑같은 영상을 영어 채널에도 올린다.
영상 위에 박히는 한국어 글자를 영어로 옮긴다. 직역하지 말고, 영어권 팬이 실제로 쓰는 말로 짧고 세게.
규칙
- texts 의 순서·개수를 그대로 (${texts.length}개). 각 칸은 같은 자리에 들어가니 한국어 길이와 비슷하게 짧게 (한국어 n자 → 영어 대략 n*1.6자 이내).
- [[ ]] 로 감싼 강조어는 영어에서도 해당 단어를 [[ ]] 로 감싼다. " / " 나 줄바꿈이 있으면 같은 자리에 둔다.
- 선수 이름은 공식 영어 표기, 기술은 영어권 표준 용어 (double leg, single leg, body lock, ankle pick, snap-down, gut wrench 등). 숫자·점수는 그대로.
- 한국어 말장난·밈은 같은 느낌의 영어 표현으로.
- 업로드용 영어 제목(title, 70자 이내, 끝에 #shorts), 설명(desc, 첫 두 줄에 핵심 + 해시태그 3개), 태그(tags, 쉼표로 15개 안팎)도 같이 쓴다.
JSON 하나만 답해라: {"texts":["..."],"title":"","desc":"","tags":""}

본편 정보: ${JSON.stringify({ who: plan.who, moments: plan.moments })}
${up0 ? `한국어 업로드 글: ${JSON.stringify({ title: up0.title, desc: String(up0.desc || up0.description || '').slice(0, 600) })}\n` : ''}texts:
${JSON.stringify(texts)}`, x => !Array.isArray(x.texts) ? 'texts 배열이 있어야 해요.' : x.texts.length !== texts.length ? `texts 는 ${texts.length}개여야 해요 (지금 ${x.texts.length}개).` : x.texts.some(t => typeof t !== 'string' || !t.trim()) ? '빈 칸이 있어요.' : x.texts.filter(t => HANGUL.test(t)).length > 0 ? '아직 한글이 남은 칸이 있어요.' : '');
  const map = new Map(texts.map((t, i) => [t, String(j.texts[i]).trim()]));
  const finEn = enReplace(finC, map), bEn = enReplace(bIn, map);
  writeJson(E.p(EN_DIR, '영어판.json'), { at: Date.now(), texts: texts.map((t, i) => ({ ko: t, en: map.get(t) })), title: j.title || '', desc: j.desc || '', tags: j.tags || '' });
  fs.writeFileSync(E.p(EN_DIR, '업로드_EN.txt'), `${j.title || ''}\n\n${j.desc || ''}\n\n태그: ${j.tags || ''}\n`);
  prog({ stage: 'main', info: [['영어 제목', j.title || '']] });
  const E2 = enEpisode(E);
  writeJson(E2.p('편집/AI완성.json'), finEn);
  await render(E2, liveCtx(ctx, E, 'aien', '영어 본편 그리는 중', plan.duration, prog), st, plan, finEn, '편집/AI완성.mp4');
  prog({ live: null, stage: 'brand' });
  // 인트로·아웃트로: 영어로 옮긴 글을 '내가 쓴 글'로 넘겨서 Claude 없이 같은 틀로 그려요
  const fill = (o, k, alt) => String((o || {})[k] || '').trim() || (st.skin === 'talk' ? '' : alt);   // 수다 리액션은 한국어판에 적은 글만
  E2.s.brandText = { intro: { l1: fill(bEn.intro, 'l1', 'WATCH THIS'), l2: fill(bEn.intro, 'l2', String(finEn.frame?.l1 || 'WRESTLING').replace(/\[\[|\]\]/g, '')) },
    outro: { l1: fill(bEn.outro, 'l1', 'What do you think?'), l2: fill(bEn.outro, 'l2', 'More every week'), cta: fill(bEn.outro, 'cta', 'FOLLOW FOR MORE') } };
  await aibrand(E2, ctx);
  fs.copyFileSync(E2.p('편집/AI최종.mp4'), E.p(EN_DIR, 'AI최종_EN.mp4'));
  await prog.snap(ctx, EN_DIR + '/AI최종_EN.mp4', Math.min(3, plan.duration * 0.3), '영어판');
  prog({ stage: 'done' });
  ctx.log(`완성: ${EN_DIR}/AI최종_EN.mp4 · 영어 업로드 글: ${EN_DIR}/업로드_EN.txt`);
}
const withSdr = fn => async (E, ctx) => { await ensureSdr(E, ctx); return fn(E, ctx); };
export const AI_FN = { aidraft: withSdr(aidraft), aicut: withSdr(aicut), aistyle: withSdr(aistyle), aisubs: withSdr(aisubs), aibrand: withSdr(aibrand), aien: withSdr(aien), aithumb: withSdr(aithumb), aicheck, aiupload };

// ---------- 테마별 소스 링크 -> 주제 뽑기 (작업판 'AI 주제 발굴') ----------
// 링크(채널·영상·재생목록)에서 영상 목록을 yt-dlp 로 모으고, Claude 가 테마에 맞는 영상을 골라 주제(한국어 제목·각도·후크)로 만들어요.
const vidOf = u => (/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/)([\w-]{11})/.exec(u) || [])[1] || '';
async function linkVideos(u, format, ctx) {
  const rows = async (url, flat) => { try { const r = await run(YTDLP, [...(flat ? ['--flat-playlist', '-I', '1:30'] : ['--skip-download']), '--no-warnings', '--print', '%(id)s\t%(view_count)s\t%(channel,uploader,playlist_uploader)s\t%(title)s', url], ctx);
    return r.out.split('\n').map(l => l.split('\t')).filter(x => /^[\w-]{11}$/.test(x[0] || '')).map(([id, v, ch, ...t]) => ({ id, views: +v || 0, from: ch && ch !== 'NA' ? ch : '', title: t.join(' ').trim() })); } catch { return []; } };
  const v = vidOf(u);
  if (v && !/[?&]list=/.test(u)) return rows(`https://www.youtube.com/watch?v=${v}`, false);
  if (/[?&]list=/.test(u) || /\/search\?/.test(u)) return rows(u, true);   // 재생목록 · 채널 안 검색 (예: @채널/search?query=күрес)
  const base = u.replace(/[?#].*$/, '').replace(/\/(shorts|videos|featured|streams)\/?$/i, '').replace(/\/$/, '');
  const tabs = format === 'long' ? ['videos', 'shorts'] : ['shorts', 'videos'];
  for (const t of tabs) { const a = await rows(`${base}/${t}`, true); if (a.length) return a.map(x => ({ ...x, from: x.from || base.split('/').pop() })); }
  return [];
}
// 썸네일 카피 추천: 이 영상 (제목·자막·컷 서사·조사) 을 보고 위/아래 카피 후보를 여러 개. 작업판에서 눌러 칸에 넣어요
export async function thumbCopyIdeas(E, ctx, { lang = 'both', note = '', count = 6 } = {}) {
  const info = source(E); let plan = {}, fin = {}; try { plan = readJson(E.p('편집/AI컷.json')); } catch {} try { fin = readJson(E.p('편집/AI완성.json')); } catch {}
  const st = styleOf(E), en = lang === 'en' || lang === 'both', ko = lang !== 'en', poster = (st.brand || {}).thumb === 'poster';
  const research = exists(E.p('조사/research.md')) ? `사실은 조사 파일 ${E.p('조사/research.md')} 의 A·B 등급만 (Read 로 확인). ${st.check || ''}` : '확인 안 된 사실(이름·기록·대회)은 쓰지 않는다.';
  const j = await askClaude(E, ctx, `${skills(ctx, ['thumbnail-3tier'])}너는 ${st.genre} 쇼츠 채널${st.name ? ` "${st.name}"` : ''} 의 썸네일 카피라이터다.
이번 할 일: 이 영상의 쇼츠 썸네일 카피 후보 ${count}개. 쇼츠 목록에서 스크롤을 멈추게 하는 한 방.
${poster ? '- 썸네일 모양 (격투 매거진 포스터): 장면 하나 꽉 + 화면 아래쪽 두 줄 제목. top = "1줄 / 2줄", 1줄은 흰 수식어(4~9자), 2줄은 주황으로 아주 크게 들어갈 별명·사건 핵심 단어(2~5자). 예 "멈출 줄 모르는 / 폭주", "심판의 목을 / 조른 이유", "혼돈의 / 거인". bot 은 썸네일에 안 들어가는 보조 한 줄.' : '- 썸네일 모양: 위 노랑 큰 카피 + 아래 빨강/파랑 띠 카피.'}
- 위(top): 결정적 순간·인물·반전 중 하나. 공백 빼고 12자 이하. 아래(bot): 궁금증·도발·답을 숨긴 한 줄, 공백 빼고 16자 이하.
- 후보끼리 각도가 겹치지 않게: 인물 권위 / 숫자·기록 / 반전 / 질문 / 도발 / 직장인 시점(채널 화자) 처럼 서로 다르게.
- 내용 설명형 문장 금지 (그리고/그래서/했는데/하면서 금지). 낚시성 거짓 금지 — 영상에 실제로 있는 장면만.
${st.voice ? '화자: ' + st.voice + '\n' : ''}말투: ${st.tone || ''}
원본: "${info.title}" (${info.channel})
본편 위 제목·자막: ${JSON.stringify({ frame: fin.frame, captions: (fin.captions || []).slice(0, 30) })}
장면 정보: ${JSON.stringify({ moments: plan.moments, who: plan.who })}
${plan.story ? `이 쇼츠의 질문: "${plan.story.question}"` : ''}
${research}
${note ? '내 메모 (반영): ' + note + '\n' : ''}${ko ? '' : '카피는 영어로만 쓴다.\n'}JSON 하나만 답해라: {"ideas":[{"top":"","bot":"","angle":"각도 이름","why":"왜 멈추게 하는지 한 줄"${en && ko ? ',"en_top":"영어판 위","en_bot":"영어판 아래"' : ''}}]}`,
    x => !x || !Array.isArray(x.ideas) || x.ideas.length < 3 ? 'ideas 를 3개 이상 주세요.' : x.ideas.some(i => !i.top || !i.bot) ? '모든 후보에 top, bot 이 있어야 해요.' : '');
  return { ideas: j.ideas.slice(0, 10).map(i => ({ top: String(i.top).slice(0, 40), bot: String(i.bot).slice(0, 50), angle: String(i.angle || '').slice(0, 30), why: String(i.why || '').slice(0, 160), en_top: String(i.en_top || '').slice(0, 50), en_bot: String(i.en_bot || '').slice(0, 60) })) };
}
export async function pickThemeTopics({ channelName, persona, theme, note, format, links, count, existing, used }, ctx) {
  const seen = new Set(used || []), cands = [];
  for (const u of links) { ctx.log('영상 목록 모으는 중: ' + u); for (const x of await linkVideos(u, format, ctx)) if (!seen.has(x.id) && x.title) { seen.add(x.id); cands.push(x); } }
  if (!cands.length) throw new StepError('링크에서 아직 안 쓴 영상을 찾지 못했어요. 유튜브 채널·영상·재생목록 주소인지 확인해 주세요.');
  const list = cands.slice(0, 120), n = Math.min(count, list.length);
  const dir = path.join(HOME, '.fieldnote', 'themes'); fs.mkdirSync(dir, { recursive: true });
  const j = await askClaude({ dir }, ctx, `너는 유튜브 "${channelName}" 채널의 기획자다.
채널 성격: ${persona}
이번 할 일: 테마 "${theme}" 에 맞는 ${format === 'long' ? '롱폼(8~10분)' : '쇼츠(60초)'} 주제 ${n}개를, 아래 소스 영상 목록에서 골라 만든다.
테마 설명: ${note || '(없음)'}
소스 영상 목록 (번호. [조회수] 제목 · 출처):
${list.map((x, i) => `${i + 1}. [${x.views}] ${x.title} · ${x.from}`).join('\n')}
이미 있는 주제 제목 (겹치지 않게):
${(existing || []).slice(0, 80).map(t => '- ' + t).join('\n') || '(없음)'}
규칙:
- 채널 성격과 테마에 맞는 영상만 고른다. 다른 종목·다른 분야 영상(예: 레슬링 채널인데 축구·복싱)은 조회수가 높아도 절대 고르지 않는다. 맞는 영상이 ${n}개보다 적으면 적게 고르고, 하나도 없으면 topics 를 빈 배열로 답한다.
- 영상 하나에 주제 하나. 그중 조회수·장면이 좋은 영상을 서로 다른 각도로.
- title: 우리 채널에 올릴 한국어 영상 제목. 구체적으로, 과장·낚시 없이, 40자 이내.
- angle: 이 영상으로 던질 서사 질문 한 문장 + 어떤 흐름(도발→참교육, 정체공개, 계단식 레벨업, 역전, 충돌, 자폭, 반전 중 하나)으로 닫을지. hook: 첫 3초에 할 말 한 문장 (답은 숨기고 질문을 던진다). why: 이 영상을 고른 이유 한 문장.
- 영상 제목에 없는 사실(선수 이름·대회·결과·숫자)은 지어내지 않는다. 필요하면 "[확인 필요: …]" 로 남긴다.
- 원어 이름은 발음대로 정확히 한국어로 옮기고, 자신 없으면 원어를 괄호로 같이 쓴다.
- 파일을 읽거나 검색하지 말고 목록만 보고 답한다.
JSON 하나만 답해라: {"topics":[{"n":번호,"title":"","angle":"","hook":"","why":""}]}`,
    x => { if (!Array.isArray(x && x.topics)) return 'topics 배열이 없어요.'; const t = x.topics; if (!t.length) return '';
      const ns = t.map(y => +y.n); if (ns.some(k => !(k >= 1 && k <= list.length))) return '없는 번호가 있어요.'; if (new Set(ns).size !== ns.length) return '같은 영상을 두 번 골랐어요.';
      return t.some(y => !String(y.title || '').trim()) ? '제목이 빈 주제가 있어요.' : ''; });
  if (!j.topics.length) throw new StepError(`링크 속 영상 ${cands.length}개 중에 이 채널·테마에 맞는 영상이 없었어요. 레슬링만 모인 링크(예: 채널 안 검색 주소 @채널/search?query=레슬링)를 넣어 보세요.`);
  return { scanned: cands.length, topics: j.topics.slice(0, n).map(y => { const x = list[+y.n - 1]; return { videoId: x.id, url: `https://www.youtube.com/watch?v=${x.id}`, srcTitle: x.title, views: x.views, from: x.from, title: String(y.title).trim().slice(0, 80), angle: String(y.angle || '').trim(), hook: String(y.hook || '').trim(), why: String(y.why || '').trim() }; }) };
}

// 롱폼 제작(longform.mjs)이 같은 Claude 호출·스킬 규칙·크롬을 써요
export { askClaude, skills, CHROME };

// FIELDNOTE 실행기: 유튜브 쇼츠 제작을 이 맥에서 돌려 주는 작은 서버 (127.0.0.1:4777)
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { HOME, StepError, StopError, sanitize, exists, parseRanges, isLocalSource, localPath, run, probe, FFMPEG, YTDLP, lastLines, fmtTime, MAX_RANGE } from './util.mjs';
import { createHighlights, LEN_MIN, LEN_MAX } from './highlights.mjs';
import { createPlaylist } from './playlist.mjs';
import { createEffects, FXV_EXT } from './effects.mjs';
import MOTS from './mots.mjs';
import { makeAuto } from './auto.mjs';
import { movesClean, findMoments, lookMoment, drawMove } from './moves.mjs';
import { voiceStatus, voiceSettings, voiceLines, lineSpec, tts, cloneBatch, readSamples, pickSample, saveSample, sampleDir, SAMPLE_LANGS, prepareClone, clonePreparing, stopPrepare } from './voice.mjs';
import { createLongform } from './longform.mjs';
import { createSeries } from './series.mjs';
import { introLogoOn, talkView, motsView, normalizeBrandLay, introPreview, normalizeIntroStyle, normalizeOutroStyle, kimPreview, ASIA_PARTS, checkView, checkEdit, kimLookOf, normAsiaOff, holdsFor, moveEnv, cutFrame, saveCutEdits, cutBoxOf, CAP_FONTS, CAP_LOOKS, CAP_POS, sfxList, sfxFile, sfxClean, sfxDir, SFX_EXT, draftChoice, prepWhisper, pickThemeTopics, WH_LANGS, AI_STYLES, brandLookOf, brandAssetOf, normalizeBrandStyle, normalizeBrandVar, BRAND_FONTS, normalizeSeriesNo, thumbCopyIdeas, isRefLook, parseMine, aiSegs, analyzeRef, refSlow, refViews, readRefAnalysis, refDir, refKind, marksOf, markFrame, picsClean, PIC_DIR, thumbSceneIdeas, thumbSceneFrame, subCleanClean, subCleanMeta, detectSubClean } from './ai.mjs';
import { planAsk } from './plan.mjs';
import { engineStatus, selectEngine, engineOf, setFallback, fallbackOn, aiQueueState, aiQueuePos, moveAi, ENGINE_NAMES } from './engines.mjs';
import * as KP from './keep.mjs';
import { findPics, fetchPic, FIND_DIR } from './picfind.mjs';
import { listStyles, saveStyle, enqueue, cancelJob, listJobs, resolveReadable, thumbOf, shutdownImages, ImgError } from './images.mjs';
import { STEP_DEFS, STEP_FN, outputsFor, listAssets, checkScript, cleanPasted, parseScript, parseBanner, parseHook, PLACEHOLDER, SCRIPT_MAX_LINES, CHANNEL_PROFILES, LOOK_CHOICES, lookKeyOf, isInsta, linkTitle, FX_PACKS, fxPackOf, parseFxTimes, migrateState, layoutLines, draftText, draftTranscript, splitAnswer, feedbackPrompt, callClaude, parseCredit, previewPlan, renderPreview } from './steps.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// 작업판이 쓰는 기능 수준. 3 = 새 9칸 순서 (/look, /ranges, deferRanges, 단계 clip·subs·fx)
const WH = { state: 'idle', log: [] };
let themeBusy = false;
// 예상 동작: 맥이 버벅이지 않게 재기·그리기는 한 번에 하나씩
let moveBusy = false;
const MOVE_CTX = { log() {}, aborted: () => false, setChild() {} }, moveRel = t => `편집/예상동작/m_${Math.round(t * 100)}.jpg`, moveDir = E => { const d = E.p('편집/예상동작'); fs.mkdirSync(d, { recursive: true }); return d; };
async function moveWrap(fn, heavy) {
  if (heavy && moveBusy) throw new HttpError(409, '다른 순간을 재는 중이에요. 잠깐 뒤에 다시 눌러 주세요.');
  if (heavy) moveBusy = true;
  try { return { json: await fn() }; } catch (e) { throw new HttpError(409, e.message || String(e)); } finally { if (heavy) moveBusy = false; }
}
// 111 = 💀 BEAST MODE 틀 yt-beast (개빡세고 개멋진 한 방: 어둡고 대비 센 화면·비네트 + 빨간 BEAST MODE 도장·할퀸 자국 + 거대한 흰 Impact 자막(강조어 빨강) + 슬로우 컷 시작마다 빨간 섬광) · 작업판 스타일 고르기는 자주 쓰는 4개 + 인기 레퍼런스 3개만 보이고 나머지는 더 보기. 110 = 1차 컷 장면 편집기: 컷마다 위치(panX·panY)·확대(zoom)·시작/끝·빼기를 작업판에서 정함 (POST /cutedit → /run aicut redraw, GET /cutframe 원본 한 장면, /status cutBox). 109 = 멈춤은 구간별 작은 파일 → 그대로 이어 붙이기(메모리 0.5GB), 바탕 1차 컷이 계획보다 짧으면 다시 그림. 108 = 동그라미 멈춤을 두 번째 패스로 (split+trim 이 프레임을 메모리에 쌓아 맥이 ffmpeg 를 강제로 끄던 문제, 오류 글 없는 ffmpeg 오류). 107 = 107 = 레퍼런스 스타일은 바탕이 BREAKDOWN 이어도 경기 화면을 흑백으로 안 바꿈 (컬러). 106 = 106 = 쇼츠 작업판도 단계가 끝날 때마다 결과물(영상·사진·글)을 ~/Downloads/<에피소드 이름>/ 에 복사 (롱폼은 93 부터). 105 = 105 = 자막 비키기(103·104) 되돌림 → 아래 자막을 경기 화면 안에서 살짝 아래로 (전체화면 틀 1250→1330, NO WAY 계열 1320→1340, 소녀 1330→1340). 102 = 인트로 오른쪽 아래 마스코트(+@핸들 띠)를 화면 틀과 상관없이 늘 얹음 (레퍼런스 쇼츠처럼), 작업판 미리보기용 /brand k=corner. 101 = 동그라미 멈춤: 동그라미·이름표가 다 그려진 순간 영상을 그 장면에서 잠깐 멈춤 (fx ring 의 hold 초, 기본 1.5 · 0 = 안 멈춤, /marks 의 hold, 편집기 edits.hold) · 100 = 인트로·아웃트로 틀 하나로 고정 (만두귀 김대리 쇼츠 byA3wBmdw7I): 인트로 = 경기 동작 위 흰 줄 + 테이프 줄(흰 섬광·로고 도장·인트로 뒤 로고 컷 없음), 아웃트로 = 흐린 멈춤 장면 + 두 줄(테이프 상자 없이) + 로고·이름판 + 테이프 구독 줄(비우면 '구독하면, 레슬링 잘해짐') + 핸들 · 고를 수 있는 건 body.brand.look {tape, text, font} → E.s.brandVar (색 hex · 글꼴 sd·dohyeon·nanum·gmarket), /status brandVar·brandFonts · 스타일·시리즈 인트로 고르기는 무시 · 99 = 99 = 아웃트로 바탕을 늘 1차 컷(글자 없는 경기 화면)에서: 본편(AI완성)을 쓰면 위 제목·선수 카드·자막·마스코트가 아웃트로 글자와 겹쳤어요 · brandAt.outro 도 1차 컷 기준 초 · 98 = 98 = 테이프형 아웃트로 복구 및 리플레이를 별도 스타일로 선택 · 97 = 롱폼 3종 스타일(youmat 유맛·maestro 스포츠마에스트로·baron 캐릭터) 비교·선택 제작 및 1클릭 영상·사진 자동 찾기(autoclips) · 96 = 확정된 만두귀 채널 모션을 레슬링 인트로 뒤에 삽입 · 93 = 롱폼 완성 영상·미리보기·썸네일·업로드 글을 ~/Downloads/<id>/ 에 자동 저장 · 92 = AI 사용량 조회가 비어 있거나 실패하면 이전 수치와 조회 오류 유지 · 91 = 원본 영상 박힌 영어 자막 자연스럽게 없애기: 자막 단계에서 자동 감지(GET /subclean · POST /subclean/detect) 또는 영역 직접 지정 → run aistyle body.subClean {mode:'auto'|'blend'|'crop'|'black', boxes, off, only:true} 로 Claude 없이 스타일본·완성본·최종본 바로 다시 그림 (검은 여백 자막은 경계 안쪽 순수 배경으로, 영상 위 자막은 1px 선형 복원 maskedmerge / 4면 확장 delogo + 결 + 부드러운 테두리, 잘라내기 모드 지원) · aisubs 실행 시 검은 여백 박힌 자막 자동 감지 · srcPre 도 흐림(gblur) 대신 선형 배경 복원으로 · 90 = 인트로·아웃트로 장면 고르기: POST /run aibrand body.brand.at {intro, outro} (초) → E.s.brandAt, /status brandAt · 인트로는 1차 컷 그 시각부터 2.2초, 아웃트로는 본편 그 시각(멈춘 장면·3.2초), 안 고르면 예전처럼 맨 앞·맨 끝 · 동작 위 인트로를 다른 장면으로 고르면 본편은 처음부터 다 붙임 · 89 = 89 = AI 엔진은 작업이 돌고 있어도 바꿔요 (POST /ai/engine 이 409 대신 running 목록을 돌려줌): 에피소드 실행·롱폼·롱폼 시리즈·레퍼런스 분석은 시작할 때 엔진(ctx.aiEngine)을 붙여 끝까지 그 엔진으로, 새 작업부터 새 엔진 → 쇼츠와 롱폼을 다른 엔진으로 동시에 · 88 = 1차 컷: 슬로우를 끄면 목표 길이를 쓸 수 있는 장면 길이 안으로 맞춤 (원본 35초 · 목표 45초면 AI 가 몇 번을 다시 해도 검사를 못 넘던 것) · 87 = Claude 로그인 판정을 claude auth status 로 (사용량 조회 401·429 는 %만 못 가져온 걸로, 로그인 필요로 막지 않음 · 429 면 10분 쉼) · 오류 판정에서 시각 숫자(resetsAt 의 401·429)를 오류로 오해하지 않게 · 86 = 사진 넣기 → '사진·밈 넣기': /fxpic 이 GIF·mp4·mov·webm 밈도 받아 편집/사진/p_*.mp4(+표지 jpg, 최대 15초, 소리 없으면 무음 길)로 · pics 의 mp4 는 구간 동안 되풀이 + snd 면 밈 소리 섞고 그동안 원래 소리 35% · 모양 sticker(테두리 없이) · 밈 서랍 ~/Desktop/유투브/밈: GET /memes · GET /memefile?name · POST /memeuse?ep&name · POST /memesave?ep&f&name · 85 = 최종 효과 '사진 넣기': POST /fxpic?ep&name (사진 → 편집/사진/p_*.jpg|png, 긴 변 1600) · run aistyle body.marks.pics [{f,a,b,mode,x,y,s}] → E.s.pics (mode card 폴라로이드 카드·full 꽉 채우기+천천히 확대·fit 통째로+흐린 뒤판·top 위 절반, 경기 화면 위·글자 아래) · GET /marks 에 pics·caps(완성 자막 줄 [a,b,글], 구간 고르기용) · /status pics · 84 = (설명 없음) · 83 = 선수 소개 틀 yt-player (🪪 PLAYER FILE: 인사기록카드 + MOVE 0N 기술 이름표 + SCOUTED 도장, player·moves 필드). 82 = 82 = 롱폼 시리즈 기획 /series/* (롱폼 전용 사이트 FIELDNOTE LONGFORM: 채널별 Claude 시리즈 제안 → 채택 → 회차마다 /lf 작업을 시리즈 맥락 ctx 달고 생성, 다른 채널은 MAT STORY 마스코트·로고 빼고 채널 성격으로 대본) · 허용 사이트에 fieldnote-longform.vercel.app·localhost:5180 · 81 = 슬로우 스위치 누르면 바로 1차 컷 다시(/run aicut slowOnly) · 여자 레슬러 틀 2개 yt-queen(👑 패왕, 금·검정)·yt-girl(🎀 소녀, 핑크 스티커·흰 둥근 자막) · st.grade 색보정 · 80 = 예전 틀 6개 다시(yt-*-c, 브랜드 틀 전 모양) · POST /slow 슬로우 넣기/빼기(auto|on|off, 스타일 입히기 때 컷 다시 짜고 1차 컷 다시) · 최종 효과 흑백 장면(marks.grays → E.s.grays, 경기 화면만 흑백·하이라이트는 컬러) · /status slow·grays · 79 = 경기 쇼츠 자막 대본 공식: 실수 먼저(①②③ 앞) · 기술 이름 일상 비유 · 가운데 떡밥 한 줄 · 같은 말 되풀이 금지(검사) · 78 = 1차 컷을 짤 때 원본에 이미 박힌 자막·번역·댓글 캡처 같은 글자를 '재가공' 표시 없이도 항상 찾아서(burned) 그 자리를 흐리게 가리고 내 자막을 새로 올려요 (예전엔 '재가공' 형식을 골라야만 찾았어요) · 77 = 레슬링 스타일을 MAT STORY 브랜드 틀 4개로 (남의 쇼츠 본뜬 틀·자막 대신): yt-mat = 🔍 BREAKDOWN 필름룸(흑백 화면·빨간 꼬리표 #N·왼쪽 정렬 Impact 제목·슬로우 단계 번호·먹색 띠 자막), yt-replay = 🔥 NO WAY 풀스크린(노란 도장·큰 자막·마스코트), yt-post = 😂 REACTS 노트(크림 줄노트·영상 카드 vx 60·파란 그림자·말풍선·캐릭터), yt-top5 = 📋 출근부 랭킹(크림 출근부 카드·1위 MVP 도장) · yt-breakdown·yt-wordpop 은 별칭 · 자막 모양 4개(mat·breakdown·noway·reacts, 예전 id 는 기본으로) · 레퍼런스는 구조만, 색은 내 틀 · 스포트라이트 안쪽은 늘 노랑 · GET /marks 에 vx·vw·gray · 76 = 동그라미 편집기 '모양' (look): ring 동그라미 · spot 스포트라이트 (강조 영역 area = 내가 타원·네모로 그리거나 붓으로 칠한 도형들, 비우면 동그라미 모양) = 동그라미 바깥 경기 화면을 검게 누르고 안쪽은 노랗게 빛나게 (자막·제목은 그대로 보임), GET /marks 에 look · 75 = 포스터 썸네일 강조 색(칩·직접 고르기, 캐릭터 빨강·크림)·강조 모양(굵은 밑줄·테이프 박스·형광펜·검은 외곽선·색만) + 글꼴 2개(G마켓 산스·검은고딕) · 74 = MAT STORY 포스터 썸네일을 격투 매거진 포스터(레퍼런스 @magseek 쇼츠)로: 장면 하나 꽉 + 대비 세게·따뜻한 톤 + 아래 1/3 두 줄(흰 수식어 / [[주황 핵심 단어]] 크게), 프로필·채널명·막대·작은 줄 없음 · 카피 지시도 별명·사건형 · 73 = 경기 쇼츠 제목 훅 한 줄기: 위 고정 제목을 의문형·과장 주장형으로(설명형 금지) → 0~1초 인트로 글자는 그 위 제목 문장 그대로 → 업로드 제목 3안 중 하나는 화면 훅과 같은 문장(pick) + 의문형 하나 + 과장형 하나 · 72 = 경기 쇼츠 동작 위 인트로(첫 2.2초)에도 오른쪽 아래 채널 마스코트(brand.corner, 본편과 같은 자리·0.45초 올라옴) + 훅 두 줄 다 0초부터, 인트로의 핸들·채널 이름 글자는 뺌(마스코트 띠에 있음) · 71 = 경기 쇼츠 리텐션 규칙 (조회 데이터): 길이 '알아서'면 30초(25~35) · 1차 컷 첫 컷 = 가장 센 MONEY 콜드오픈 → 되감기(검사) · 인트로는 본편 앞에 붙이지 않고 본편 첫 2.2초 동작 위에 훅 글자(0초부터, 흰 섬광·로고 도장 없이) · MAT 아웃트로 cta 기본 = '퇴근하고 매트 가는 30대가 매주 분석합니다' · 훈련 장면은 끝 2~3초만 · 70 = 자막 만들 때 음성 인식 헛소리(아아아… 반복·한 글자 감탄사) 줄 뺌 · 69 = mat 틀 완성 영상 오른쪽 아래에 채널 마스코트(brand.corner = 캐릭터 + @MATSTORYHQ 띠, 없으면 brand.mascot) 고정 · 처음 0.45초 아래에서 올라옴, 없으면 예전 MAT/STORY 마크 · 68 = GET /ref/status 에 slow(슬로우 쓰는지)·views(조회수, meta.json 7일 캐시 · yt-dlp 로 뒤에서)·base(가까운 틀) — 스타일 선택에서 레퍼런스를 기본 스타일과 한 판에 인기·슬로우 있음/없음으로 묶어요 · 67 = 핵심 메모(POST /run aistyle·aisubs·aiupload body.keyMemo → E.s.keyMemo, /status keyMemo): 내가 강조할 포인트·확실한 정보 → 위 제목·자막의 핀트와 설명란·제목·해시태그에 먼저, 메모·화면·조사 A·B 에 없는 이름·국적·대회·기록은 안 씀(1차 컷 who 는 짐작 취급) · 66 = 기획 메모(POST /run body.brief → E.s.brief): 1차 컷·가안 프롬프트 최상단, brief_fit/brief_gap, 기획이 있으면 서사 순서 강제 검사 끔 · 65 = 65 = 원본 여러 개(POST /episodes body.urls, 최대 5개 → 원본/merged.mp4 합본) + AI 가안 단계 aidraft (편집/AI가안.json, /run aicut body.draft {i, keep})
const API_LEVEL = 194;   // 194 = ❓ 왜? 해설 스타일 yt-why (충격 사실 → 왜? → 이유 → 한 방, 빨간 동그라미+화살표) · 경기 스타일 자막에 보기 쉬운 쇼츠 규칙 · 인트로 뒤 채널 로고 넣기/빼기 (brand.logo, 새 영상은 빼기) · 193 = 🌈 네온 라인업 스타일 yt-neon (선수·기술을 한 마디씩: 움직임 → 세로로 번지며 멈춤 → 네온 이름판, 자막 한 줄 = 이름판) · 192 = 고른 스타일이 자막·제목을 정해요: 영상 종류·핵심 메모가 스타일 자막 규칙을 안 지움, 수다·티키타카는 쌓기·괄호·자리·색이 빠지면 다시 쓰게 함 · 191 = BEAST MODE 를 '꽂히는 순간' 중심으로(고대비 질감·숨죽임→정적→쾅→여운·동작에 맞춘 자작곡) + 롱폼 재가공: 롱폼 영상 하나를 받아 보고 주제에 맞는 장면으로 새 롱폼 (POST /lf/start 의 src, /lf/<id>/run 의 step remix·rewrite, 장면 orig = 원본 소리) · 190 = 사진·밈 찾아 넣기: 글로 적으면 이미지 검색 후 AI 가 보고 골라 넣기 (POST /picfind·/picfinduse, pics.src 는 사진이 뜨는 동안 맨 아래 출처 줄에) · 189 = 토크(수다 리액션·티키타카)도 인트로 스타일을 골라요 + 토크용 인트로 2개(한마디 먼저·질문 톡), 아웃트로 스타일 3개(채널 카드·댓글로 물어보기·한마디 더). 안 고르면 전과 같아요 · 188 = 💬 토크 티키타카 스타일 (내장 레퍼런스 40bZ2B6srcs, 수다 리액션과 같은 카드 틀의 형제), 영상 종류를 고르면 수다 리액션 자막 규칙이 통째로 빠지던 것 고침 · 187 = TOP 5 양식에서 컷이 6개 이상이면 순위 개수 규칙끼리 부딪혀 늘 실패하던 것 고침, 수다 리액션 대사를 고치는 대로 미리보기 (POST /capview) · 186 = 막히면 다른 AI 로 (engines.mjs askEngine · POST /ai/fallback · /status 의 ai 와 영상마다 ai): 고른 AI 가 한도·로그인에 막히면 돌던 일과 기다리던 일이 다른 AI 로 넘어가고, 어떤 AI 로 도는지 보여 줌. 영상마다 AI 따로 (POST /ai/move, 한도 대기도 영상마다). 수다 리액션: 대사를 사진·밈 칸에서 고침 (marks.caps), 마지막 검은 배경은 적어도 2.5초 (marks.darkSec) · 185 = 원본에 박힌 글자는 그 글자가 나오는 장면에서만 지우고, 화면의 30% 를 넘으면 안 지움 (burned [위,아래,시작초,끝초]). 184 = 지속 모드에 합침 (keep.mjs · POST /keep · /run 의 queue): 가안은 AI 가 비교해 고름, 한도에 걸리면 풀리는 시각에 저절로 이어서, 도는 중에 누른 수정은 예약. 183 = 멀쩡한 AI 답을 퇴짜 놓던 검사 고침 (장면 바뀜에 안 걸친 짧은 컷 · 기획에 적은 구간 안의 화면 전환 · 수다 자막 자리 태그 [B]) + 실패 문구에 이유. 182 = 지속 모드 (auto.mjs · POST /auto, /auto/add, /auto/remove · /status 의 auto): 고른 영상을 1차 컷까지 저절로 이어서, 동시에 2개까지. 직접 누른 AI 일이 먼저. 181 = 최종 효과 숫자·쿵·펜 (mots.mjs · GET /mots · body.mots): 내 영상 위에서 미리 본 그대로 마지막에 얹음, 효과만 바꾸면 본편은 다시 안 그림. HyperFrames 고르기(/hfblocks)는 영상에 안 들어가서 뺌 · 180 = 제목의 이모지가 잘려 "에피소드를 찾을 수 없어요"가 뜨던 작업 고침. 179 = 롱폼 기본 스타일 ④ 격투시선(siseon) 시네마 레터박스 분석 포맷 추가(상단 검은 바 출처 라벨 + 중앙 레터박스 + 하단 흰 한 줄 자막 + 0초 인트로 생략) · 178 = 인트로 스타일 고르기 (brand.introStyle {id, scenes:[{t,x}]} · E.s.introStyle · GET /intropv 미리보기 영상): 셋 중 1위는? · 맞혀 보세요 · 되감기 · 큰 글자 세 박자 · 부장님 알림 · 평범한 얼굴의 반전 · 맞대결. 177 = 인트로·아웃트로 글을 끌어서 옮기기: 글마다 자리·크기·세로쓰기·위에서 내려오기 (brandLay, body.brand.lay) · 수다 리액션도 내가 글을 적으면 인트로·아웃트로를 붙임. 176 = 마지막 점검에 가상 시청자 100명 (쇼츠: 어디서 몇 명이 넘기는지 예상 · check.view). 175 = 썸네일 장면을 직접 맞추기: 장면마다 fr {cx,cy,z,r} (위치·크기·기울기), /thumbframe 이 자르지 않은 장면(full·fw·fh)도 돌려줘요. 174 = 썸네일: 내가 올린 이미지 위에도 내가 적은 위 글·아래 글을 얹어요. 173 = 썸네일: 내가 올린 이미지를 그대로 (thumb.imgAs full · imgFit fill|whole). 172 = 영상 종류 '인물 소개 + 경기 영상' (vtype profile). 171 = 수다 리액션에서 제목만 바꿔도 자막이 남아요 (작업판은 자막 단계를 건너뛰어요). 170 = 지운 영상은 '복구해'를 누를 때만 돌아와요: 지운 기록(.지운영상.json, /status 의 deleted), POST /episode/restore, 지운 폴더를 늦게 끝난 작업이 다시 만들지 않게. 169 = 수다 리액션 자막: 언어를 직접 안 골랐으면 한국어 · 영어일 때 글자 수 기준 따로 · 긴 줄 때문에 자막이 통째로 빠지지 않게. 168 = 김대리 제목판 디자인만 바꾸기: 자막은 그대로 두고 자막 넣은 본편도 같이 다시 그림 + 그리는 중에 다른 디자인을 고르면 마지막에 고른 것으로 다시 시작. 167 = 김대리 제목판: 긴 제목이 첫 화면에서 잘리지 않게 (커지며 시작하는 크기 제한 · 아주 길면 두 줄) + GET /kimtitle 제목판 미리보기 한 장 · 4단계 기술 분석에서 편집기로 고친 동그라미·하이라이트가 안 그려지던 것 고침. 166 = 김대리 제목판 디자인을 바꾸면 스타일본 위 칸만 Claude 없이 다시 그려요 (POST /run {step:'aistyle', kimLook}) → 자막 편집기 미리보기 위 칸 = 완성본 위 칸. 165 = 4단계 기술 해부 + 김대리 스튜디오 제목판: 위 칸은 처음부터 끝까지 위 제목 두 줄 그대로 (단계·기술 원리 카드로 바뀌던 것, 자막 편집기 미리보기와 같게), key 가 영어 꼬리표(result)면 기술 원리 칸 안 그림. 164 = 🎯 효과 입히기 (runner/effects.mjs): 아무 영상이나 골라 원하는 프레임에 예상 동작 멈춤 넣기. GET /fxv/list·/fxv/<id>·/fxv/<id>/file, POST /fxv/open·/fxv/<id>/find·look·preview·save·render·stop. 163 = 💬 수다 리액션을 레퍼런스(32BtVOUel_U) 실제 화면대로: 초록 제목 둘째 줄, 더 둥근 카드, 얼굴을 피해 박자마다 옮겨 다니는 자막([LT]·[RB]), 밑줄·번지는 테두리, 끝은 얼굴 + ㅋㅋㅋ · 자막 줄이 그 단어를 말하는 순간에 뜸 (whisper-cli 단어 시각) · 1차 컷이 컷마다 0.05~0.1초씩 길어져 말이 자막보다 늦던 것 고침 (모든 스타일). 162 = 예상 동작 멈춤 새 모양 (빨강·파랑): 진한 색 + 흰 테두리, 맞닿은 곳부터 동그랗게 칠하기, 점선→굵은 선 각도 표시, 아래 자막 띠(빨강·파랑 글자색), 기본 3.4초. 161 = 예상 동작 멈춤 (runner/moves.mjs: 빨강·파랑으로 칠한 몸이 다음 동작으로 먼저 움직임 / 선수만 컬러 + 무게중심·화살표·손글씨): GET /moves, POST /moves/find·look·preview, /run marks.moves → E.s.moves. 160 = 💬 수다 리액션(yt-talk)을 캠터리 흐름 틀로: 검은 바탕 둥근 영상 카드 + 위 제목 2줄(흰·노랑) + 핵심어 자막이 박자마다 한 줄씩 쌓임(괄호 한마디, [L]/[R]/[C], 민트·노랑·빨강) + ■ 암전 작은 글씨 펀치라인 + 끝 1.6초 웃는 장면 위 ㅋ 쏟아짐 (tail{a,b}) · 인트로·아웃트로·BGM·동그라미·효과음 없음 · 말은 시간 맞추기에만 씀. 159 = 한국 레슬링 롱폼에 만두귀 김대리 16:9 인트로·아웃트로 (yt-wrestling · yt-wrestling-kr, 본편 앞 3초·뒤 8초, 챕터 시각도 3초 밀어요). 158 = 레퍼런스 룩: 내장 레퍼런스의 바탕 틀이 바뀌면(yt-post → yt-talk) 에피소드의 refStyle 도 새로 받아요 (같은 at 이라 예전 틀이 남던 것). 157 = yt-asia 롱폼에 16:9 김대리 인트로·아웃트로 (본편 앞 3초·뒤 8초, 챕터 시각도 3초 밀어요). 156 = AI 는 엔진마다 한 줄 (같은 엔진은 하나씩 줄 서기, Claude·Codex 는 동시에, 기다리는 중 멈추기 가능). 155 = 155 = yt-asia 김대리 인트로 컷·아웃트로 영상 (훅 인트로 뒤 2초 컷, 아웃트로는 4.8초 영상 · 못 구하면 예전처럼). 154 = 마지막 점검에 평가표 (완성본을 본 AI 의 예상 점수 5개 → AI점검.json score) + 썸네일→인트로→위 제목이 이어지는지 보는 항목 link (fix.intro). 153 = Claude 한도 문구(5-hour·weekly limit)를 알아보고 풀리는 시각 안내 ('종료 코드 1' 로만 보이던 것). 152 = yt-asia 경기 화면 컬러로 고침 (BREAKDOWN 의 gray 를 물려받던 것). 151 = 마지막 점검 단계 aicheck (완성본을 재고 AI 가 봄 → 편집/AI점검.json, /status check, POST /run {step:'aicheck', fix:{ids,subs,title,thumb,sound}} 로 그 자리에서 고치고 그 항목만 재점검, POST /check 로 이대로 두기) + 제목판 5개를 구도부터 새로(배경 오린 김대리 kim-cut.png). 150 = 김대리 스튜디오 제목판 디자인 6개 고르기 (subs.kimLook: tape·hype 개쩌는 영상·explain 설명충·analyst 분석가·awe 경외·laugh 빵 터짐, /status subsOpt.kimLook). 149 = 김대리 스튜디오 제목판 새 디자인: 첫 줄 빨간 테이프, 둘째 줄 크게(G마켓 산스), 그림 쪽으로 흐려지는 바탕, 탁하던 색 고침. 148 = AV1 원본은 가안·1차 컷 전에 맥 하드웨어로 H.264 로 한 번 바꿔요(훑기가 15분+ 걸려 멈춘 것처럼 보이던 문제), 영상 받기는 H.264 먼저. 147 = 영상 받기 중 HTTP 403(YouTube 가 잠깐 막음)이면 새 주소로·다른 플레이어로 자동 다시 받기. 146 = 💬 수다 리액션 겉을 쇼츠식 yt-talk 틀로 (검은 띠 제목 + 꽉 찬 영상 + Apple SD Gothic Neo Heavy 큰 테두리 자막 [[노랑]] [[!빨강]], 괄호 한마디는 작게 위, 왼쪽 위↔오른쪽 아래 번갈아, ■ 펀치라인 암전). 145 = 내장 레퍼런스 (runner/ai.mjs BUILTIN_REFS): 32BtVOUel_U '💬 수다 리액션' 대화·유머 영상용 분석이 미리 들어 있어 분석 없이 바로 고름 (겉은 REACTS 노트 틀). 144 = Claude 데스크톱 앱 안의 Claude Code 도 찾아요(설치 필요로 뜨던 문제). 143 = 내 목소리 녹음 두 개(한국어·English, 줄 언어로 골라 써요 · /vo/sample?lang=), uv 자동 설치, 인텔 맥은 복제 안 됨 안내. 142 = 내 녹음을 맥에서 복제하는 목소리(Qwen3-TTS · mlx-audio, /vo/sample·/vo/prepare). Voicebox·말투 지시는 뺐어요. 141 = 자막에 'AI 티 빼기'·'근거에 있는 것만 쓰기', 대본 → 목소리(/vo/*, edge-tts·맥), 롱폼 목소리 엔진. 134 = Youtube-Asia wrestling (@asianwrestlingfilm) 캐릭터·브랜드 애셋(asianwrestling_avatar·corner·mascot·lockup·handle·mark)을 인트로·아웃트로·전반 스타일에 적용 + 영어 인트로·아웃트로 후크·초록 테이프 먹색 글씨. 133 = 흰 상자 틀(yt-asia)을 한국 레슬링 탭에서도 고를 수 있게: 한국 채널이면 한국어 자막·한글 글꼴·@만두귀김대리·"영상:" 출처 (CLEAN_KO). 132 = main 의 127(롱폼 렌더링 기본 무음 noVoice)과 Asia 작업(127~131) 합침. 131 = Asia 틀을 해외 인기 쇼츠식으로: 흰 상자+먹색 굵은 자막(Helvetica Neue), 초록 상자 기술 이름·점수·마지막 결론(∴), 초록 동그라미 하나, 코드 글꼴·좌표·CASE·Q.E.D. 없앰. 130 = Asia 분석 노트에서 영상 위 모눈 격자 없앰 (요소 목록에서도 뺌). 129 = Asia 분석 노트 틀 요소 넣기/빼기: POST /asiaparts {ep, off} → E.s.asiaOff (모눈·CASE 줄·기술 이름표·시각/점수·조준점·좌표·후크·자막·Q.E.D.·채도·핸들), /status asiaOff·asiaParts. 128 = Asia 틀을 수학 분석 노트로: 모눈종이 격자 · 코드 글꼴 데이터 칸(CASE 번호·대회·기술·실제 시각·점수) · 동그라미 대신 십자 조준점+좌표 · 마지막 자막 ∴ … Q.E.D. · 채도 낮춤. 127 = Asia 채널 기본 틀 yt-asia (skin clean): 제목 띠·도장 없이 꽉 찬 화면 + 왼쪽 위 대회 한 줄 + 초록 기술 이름표 + 작은 영어 자막, 한국 로고·워터마크 없음. 126 = 126 = Youtube-Asia wrestling 채널 고유 색: yt-asia 영상은 어떤 스타일이든 화면 글자·도장·동그라미·인트로·아웃트로·썸네일의 유채색을 채널 초록(2ED47A)으로, 제목 둘째 색은 크림(F4F1EA) — 먹·초록·크림 3색만 (CH_PAL, palAss). 125 = Youtube-Asia wrestling 채널 (yt-asia): 레슬링 채널과 같은 룩(yt-mat)·같은 제작 순서, 채널 성격만 아시아 레슬링 영어 채널. 124 = 내가 고친 동그라미 지키기: 동그라미 편집기로 고치면 편집/내동그라미.json 에 원본 영상 시각 기준으로 저장 → 스타일을 바꾸거나 슬로우를 넣고 빼서 AI 스타일 입히기를 다시 해도 AI 동그라미 대신 내 동그라미를 새 컷 시간으로 옮겨 그대로 씀 · 스타일 파일 덮어쓰기 전에 편집/이전/ 에 10개까지 남김. 123 = AI 영어판 단계 aien: 인트로·아웃트로(aibrand)를 돌리면 바로 이어서, 같은 영상의 화면 글자만 영어로 옮겨 같은 틀로 다시 그림 → 영어판/AI최종_EN.mp4 · 영어판/업로드_EN.txt (한국어 파일은 안 바뀜, POST /run body.en === false 면 건너뜀). 122 = 122 = TOP 5 정확도: 순위마다 원본 프레임 3장을 크게 뽑아 점수판·이름 자막을 읽게 함, ranks 7번째 칸 = 근거 (선수 이름을 적으면 근거에 그 이름이 있어야 통과, 못 대면 이름 비움), /status aiProof. 121 = TOP 5 바로잡기: 컷 하나가 원본 장면 바뀜(다른 경기·선수)에 걸치면 한 장면만 남김 (ffmpeg 장면 감지, AI 에게도 장면 바뀜 시각을 줌), 순위 카드 0.2초 그리고 한가운데서 멈춤 (빈 화면이 멈추던 것), TOP 5 에선 동그라미 안 씀. 120 = TOP 5 양식 내가 고치기: POST /run aistyle body.top {font: 자막 글꼴 키, ranks: [[선수, 기술, 선수 영문, 기술 영문]…5위부터], only} → E.s.topText, only 면 Claude 없이 글자·글꼴만 다시 그림 (topOnly) · 글꼴은 AI 스타일 입히기 때도 적용 · /status aiRanks·topText. 119 = TOP 5 양식 화면 틀 TOP_LAY: 경기 영상 칸 1080x608 → 1080x1120 (꽉 차게, 가운데 잘라 채우고 장면 편집기로 위치 조정), 순위 배지·이름표·김대리 마스코트 자리 다시 맞춤. 118 = TOP 5 양식 본편에도 오른쪽 아래 김대리 마스코트(+@핸들 띠), 기술 이름표 아래 빈 자리(y 1580). 117 = TOP 5 양식 화면: 고른 룩과 상관없이 흐린 배경 + 위 제목 + 순위 배지 + 영상 아래 선수(한/영)·기술(한/영), 순위별 색, 순위마다 첫 프레임 1.3초 멈춤 + 큰 "N위" 카드 (ranks 에 기술·영문 이름). 동그라미 멈춤이 인트로 2.2초 안에서도 멈추던 것 고침 (검사가 주석 안에 들어가 있었음). 116 = TOP 5 는 순위 나열: 컷 하나 = 순위 하나(낮은 순위→1위), 1위 미리 보기·다시 보기·슬로우·리액션 컷 없음, 콜드오픈·시간순 검사 제외. 115 = 자막 편집기 시각 = 동그라미 멈춤 들어간 영상 기준: 고친 자막을 멈춤 전 시각으로 바꿔 그림 (멈춤만큼 밀리거나 '영상 길이 넘는 자막' 오류 나던 것), /status 에 holds
// 114 = 만두귀 김대리 인트로: 훅 장면 뒤 채널 컷 1.4초(만두 → 귀 → 김대리) 다시 켬 (api 100 때 꺼졌던 것)
// 113 = 동그라미 멈춤을 뜨는 바로 그 프레임에서 (동그라미가 뜬 첫 프레임 = 나오고 0.01초, 구간 길이 1ms 단위), 편집기 재생도 그 순간에 멈춤. 112 = 레퍼런스 쇼츠 반영: ① 제목 띠 + 꽉 찬 영상 틀 (E.s.band, POST /band, 새 스타일은 기본 켜짐) ② 자막 줄마다 모양(설명·반전·펀치·반응)·자리(아래·가운데·위) + 자막 글꼴(subsOpt.capFont) ③ 효과음 (E.s.sfx, GET /sfx·/sfxfile, POST /sfxup, /run marks.sfx). 110 = 1차 컷 장면 편집기: 컷마다 위치(panX·panY)·확대(zoom)·시작/끝·빼기를 작업판에서 정함 (POST /cutedit → /run aicut redraw, GET /cutframe 원본 한 장면, /status cutBox). 109 = 멈춤은 구간별 작은 파일 → 그대로 이어 붙이기(메모리 0.5GB), 바탕 1차 컷이 계획보다 짧으면 다시 그림. 108 = 동그라미 멈춤을 두 번째 패스로 (split+trim 이 프레임을 메모리에 쌓아 맥이 ffmpeg 를 강제로 끄던 문제, 오류 글 없는 ffmpeg 오류). 107 = 107 = 레퍼런스 스타일은 바탕이 BREAKDOWN 이어도 경기 화면을 흑백으로 안 바꿈 (컬러). 106 = 106 = 쇼츠 작업판도 단계가 끝날 때마다 결과물(영상·사진·글)을 ~/Downloads/<에피소드 이름>/ 에 복사 (롱폼은 93 부터). 105 = 105 = 자막 비키기(103·104) 되돌림 → 아래 자막을 경기 화면 안에서 살짝 아래로 (전체화면 틀 1250→1330, NO WAY 계열 1320→1340, 소녀 1330→1340). 102 = 인트로 오른쪽 아래 마스코트(+@핸들 띠)를 화면 틀과 상관없이 늘 얹음 (레퍼런스 쇼츠처럼), 작업판 미리보기용 /brand k=corner. 101 = 동그라미 멈춤: 동그라미·이름표가 다 그려진 순간 영상을 그 장면에서 잠깐 멈춤 (fx ring 의 hold 초, 기본 1.5 · 0 = 안 멈춤, /marks 의 hold, 편집기 edits.hold) · 100 = 인트로·아웃트로 틀 하나로 고정 (만두귀 김대리 쇼츠 byA3wBmdw7I): 인트로 = 경기 동작 위 흰 줄 + 테이프 줄(흰 섬광·로고 도장·인트로 뒤 로고 컷 없음), 아웃트로 = 흐린 멈춤 장면 + 두 줄(테이프 상자 없이) + 로고·이름판 + 테이프 구독 줄(비우면 '구독하면, 레슬링 잘해짐') + 핸들 · 고를 수 있는 건 body.brand.look {tape, text, font} → E.s.brandVar (색 hex · 글꼴 sd·dohyeon·nanum·gmarket), /status brandVar·brandFonts · 스타일·시리즈 인트로 고르기는 무시 · 99 = 99 = 아웃트로 바탕을 늘 1차 컷(글자 없는 경기 화면)에서: 본편(AI완성)을 쓰면 위 제목·선수 카드·자막·마스코트가 아웃트로 글자와 겹쳤어요 · brandAt.outro 도 1차 컷 기준 초 · 98 = 98 = 테이프형 아웃트로 복구 및 리플레이를 별도 스타일로 선택 · 97 = 롱폼 3종 스타일(youmat 유맛·maestro 스포츠마에스트로·baron 캐릭터) 비교·선택 제작 및 1클릭 영상·사진 자동 찾기(autoclips) · 96 = 확정된 만두귀 채널 모션을 레슬링 인트로 뒤에 삽입 · 93 = 롱폼 완성 영상·미리보기·썸네일·업로드 글을 ~/Downloads/<id>/ 에 자동 저장 · 92 = AI 사용량 조회가 비어 있거나 실패하면 이전 수치와 조회 오류 유지 · 91 = 원본 영상 박힌 영어 자막 자연스럽게 없애기: 자막 단계에서 자동 감지(GET /subclean · POST /subclean/detect) 또는 영역 직접 지정 → run aistyle body.subClean {mode:'auto'|'blend'|'crop'|'black', boxes, off, only:true} 로 Claude 없이 스타일본·완성본·최종본 바로 다시 그림 (검은 여백 자막은 경계 안쪽 순수 배경으로, 영상 위 자막은 1px 선형 복원 maskedmerge / 4면 확장 delogo + 결 + 부드러운 테두리, 잘라내기 모드 지원) · aisubs 실행 시 검은 여백 박힌 자막 자동 감지 · srcPre 도 흐림(gblur) 대신 선형 배경 복원으로 · 90 = 인트로·아웃트로 장면 고르기: POST /run aibrand body.brand.at {intro, outro} (초) → E.s.brandAt, /status brandAt · 인트로는 1차 컷 그 시각부터 2.2초, 아웃트로는 본편 그 시각(멈춘 장면·3.2초), 안 고르면 예전처럼 맨 앞·맨 끝 · 동작 위 인트로를 다른 장면으로 고르면 본편은 처음부터 다 붙임 · 89 = 89 = AI 엔진은 작업이 돌고 있어도 바꿔요 (POST /ai/engine 이 409 대신 running 목록을 돌려줌): 에피소드 실행·롱폼·롱폼 시리즈·레퍼런스 분석은 시작할 때 엔진(ctx.aiEngine)을 붙여 끝까지 그 엔진으로, 새 작업부터 새 엔진 → 쇼츠와 롱폼을 다른 엔진으로 동시에 · 88 = 1차 컷: 슬로우를 끄면 목표 길이를 쓸 수 있는 장면 길이 안으로 맞춤 (원본 35초 · 목표 45초면 AI 가 몇 번을 다시 해도 검사를 못 넘던 것) · 87 = Claude 로그인 판정을 claude auth status 로 (사용량 조회 401·429 는 %만 못 가져온 걸로, 로그인 필요로 막지 않음 · 429 면 10분 쉼) · 오류 판정에서 시각 숫자(resetsAt 의 401·429)를 오류로 오해하지 않게 · 86 = 사진 넣기 → '사진·밈 넣기': /fxpic 이 GIF·mp4·mov·webm 밈도 받아 편집/사진/p_*.mp4(+표지 jpg, 최대 15초, 소리 없으면 무음 길)로 · pics 의 mp4 는 구간 동안 되풀이 + snd 면 밈 소리 섞고 그동안 원래 소리 35% · 모양 sticker(테두리 없이) · 밈 서랍 ~/Desktop/유투브/밈: GET /memes · GET /memefile?name · POST /memeuse?ep&name · POST /memesave?ep&f&name · 85 = 최종 효과 '사진 넣기': POST /fxpic?ep&name (사진 → 편집/사진/p_*.jpg|png, 긴 변 1600) · run aistyle body.marks.pics [{f,a,b,mode,x,y,s}] → E.s.pics (mode card 폴라로이드 카드·full 꽉 채우기+천천히 확대·fit 통째로+흐린 뒤판·top 위 절반, 경기 화면 위·글자 아래) · GET /marks 에 pics·caps(완성 자막 줄 [a,b,글], 구간 고르기용) · /status pics · 84 = (설명 없음) · 83 = 선수 소개 틀 yt-player (🪪 PLAYER FILE: 인사기록카드 + MOVE 0N 기술 이름표 + SCOUTED 도장, player·moves 필드). 82 = 82 = 롱폼 시리즈 기획 /series/* (롱폼 전용 사이트 FIELDNOTE LONGFORM: 채널별 Claude 시리즈 제안 → 채택 → 회차마다 /lf 작업을 시리즈 맥락 ctx 달고 생성, 다른 채널은 MAT STORY 마스코트·로고 빼고 채널 성격으로 대본) · 허용 사이트에 fieldnote-longform.vercel.app·localhost:5180 · 81 = 슬로우 스위치 누르면 바로 1차 컷 다시(/run aicut slowOnly) · 여자 레슬러 틀 2개 yt-queen(👑 패왕, 금·검정)·yt-girl(🎀 소녀, 핑크 스티커·흰 둥근 자막) · st.grade 색보정 · 80 = 예전 틀 6개 다시(yt-*-c, 브랜드 틀 전 모양) · POST /slow 슬로우 넣기/빼기(auto|on|off, 스타일 입히기 때 컷 다시 짜고 1차 컷 다시) · 최종 효과 흑백 장면(marks.grays → E.s.grays, 경기 화면만 흑백·하이라이트는 컬러) · /status slow·grays · 79 = 경기 쇼츠 자막 대본 공식: 실수 먼저(①②③ 앞) · 기술 이름 일상 비유 · 가운데 떡밥 한 줄 · 같은 말 되풀이 금지(검사) · 78 = 1차 컷을 짤 때 원본에 이미 박힌 자막·번역·댓글 캡처 같은 글자를 '재가공' 표시 없이도 항상 찾아서(burned) 그 자리를 흐리게 가리고 내 자막을 새로 올려요 (예전엔 '재가공' 형식을 골라야만 찾았어요) · 77 = 레슬링 스타일을 MAT STORY 브랜드 틀 4개로 (남의 쇼츠 본뜬 틀·자막 대신): yt-mat = 🔍 BREAKDOWN 필름룸(흑백 화면·빨간 꼬리표 #N·왼쪽 정렬 Impact 제목·슬로우 단계 번호·먹색 띠 자막), yt-replay = 🔥 NO WAY 풀스크린(노란 도장·큰 자막·마스코트), yt-post = 😂 REACTS 노트(크림 줄노트·영상 카드 vx 60·파란 그림자·말풍선·캐릭터), yt-top5 = 📋 출근부 랭킹(크림 출근부 카드·1위 MVP 도장) · yt-breakdown·yt-wordpop 은 별칭 · 자막 모양 4개(mat·breakdown·noway·reacts, 예전 id 는 기본으로) · 레퍼런스는 구조만, 색은 내 틀 · 스포트라이트 안쪽은 늘 노랑 · GET /marks 에 vx·vw·gray · 76 = 동그라미 편집기 '모양' (look): ring 동그라미 · spot 스포트라이트 (강조 영역 area = 내가 타원·네모로 그리거나 붓으로 칠한 도형들, 비우면 동그라미 모양) = 동그라미 바깥 경기 화면을 검게 누르고 안쪽은 노랗게 빛나게 (자막·제목은 그대로 보임), GET /marks 에 look · 75 = 포스터 썸네일 강조 색(칩·직접 고르기, 캐릭터 빨강·크림)·강조 모양(굵은 밑줄·테이프 박스·형광펜·검은 외곽선·색만) + 글꼴 2개(G마켓 산스·검은고딕) · 74 = MAT STORY 포스터 썸네일을 격투 매거진 포스터(레퍼런스 @magseek 쇼츠)로: 장면 하나 꽉 + 대비 세게·따뜻한 톤 + 아래 1/3 두 줄(흰 수식어 / [[주황 핵심 단어]] 크게), 프로필·채널명·막대·작은 줄 없음 · 카피 지시도 별명·사건형 · 73 = 경기 쇼츠 제목 훅 한 줄기: 위 고정 제목을 의문형·과장 주장형으로(설명형 금지) → 0~1초 인트로 글자는 그 위 제목 문장 그대로 → 업로드 제목 3안 중 하나는 화면 훅과 같은 문장(pick) + 의문형 하나 + 과장형 하나 · 72 = 경기 쇼츠 동작 위 인트로(첫 2.2초)에도 오른쪽 아래 채널 마스코트(brand.corner, 본편과 같은 자리·0.45초 올라옴) + 훅 두 줄 다 0초부터, 인트로의 핸들·채널 이름 글자는 뺌(마스코트 띠에 있음) · 71 = 경기 쇼츠 리텐션 규칙 (조회 데이터): 길이 '알아서'면 30초(25~35) · 1차 컷 첫 컷 = 가장 센 MONEY 콜드오픈 → 되감기(검사) · 인트로는 본편 앞에 붙이지 않고 본편 첫 2.2초 동작 위에 훅 글자(0초부터, 흰 섬광·로고 도장 없이) · MAT 아웃트로 cta 기본 = '퇴근하고 매트 가는 30대가 매주 분석합니다' · 훈련 장면은 끝 2~3초만 · 70 = 자막 만들 때 음성 인식 헛소리(아아아… 반복·한 글자 감탄사) 줄 뺌 · 69 = mat 틀 완성 영상 오른쪽 아래에 채널 마스코트(brand.corner = 캐릭터 + @MATSTORYHQ 띠, 없으면 brand.mascot) 고정 · 처음 0.45초 아래에서 올라옴, 없으면 예전 MAT/STORY 마크 · 68 = GET /ref/status 에 slow(슬로우 쓰는지)·views(조회수, meta.json 7일 캐시 · yt-dlp 로 뒤에서)·base(가까운 틀) — 스타일 선택에서 레퍼런스를 기본 스타일과 한 판에 인기·슬로우 있음/없음으로 묶어요 · 67 = 핵심 메모(POST /run aistyle·aisubs·aiupload body.keyMemo → E.s.keyMemo, /status keyMemo): 내가 강조할 포인트·확실한 정보 → 위 제목·자막의 핀트와 설명란·제목·해시태그에 먼저, 메모·화면·조사 A·B 에 없는 이름·국적·대회·기록은 안 씀(1차 컷 who 는 짐작 취급) · 66 = 기획 메모(POST /run body.brief → E.s.brief): 1차 컷·가안 프롬프트 최상단, brief_fit/brief_gap, 기획이 있으면 서사 순서 강제 검사 끔 · 65 = 65 = 원본 여러 개(POST /episodes body.urls, 최대 5개 → 원본/merged.mp4 합본) + AI 가안 단계 aidraft (편집/AI가안.json, /run aicut body.draft {i, keep})
//   // 64 = 시리즈 인트로 3종 (brandStyle.intro = breakdown·noway·reacts, body.brand.seriesNo → 꼬리표 #N, /status 의 seriesNo): 🔍 BREAKDOWN 흑백 격자·빨간 꼬리표, 🔥 NO WAY 노란 도장 쾅 + 흔들림, 😂 9-TO-5 REACTS 파란 꼬리표 + 마스코트 말풍선 (브랜드/matstory_mascot.png), Claude 후크도 시리즈 말투로. 63 = 롱폼 마스코트 크기를 CSS 로 (카드 760px · 썸네일 500px, 그림은 여백 없이), 썸네일 제목 칸 690px·글자 맞춤 650px 로 줄여 마스코트 빨간 원과 안 겹침, 브랜드 그림을 바꾸면 카드 캐시도 새로(?v=mtime). 62 = 롱폼: 도식·그래픽 장면은 카드로 (clip 검사), number·vs 카드 빈칸 검사, 큰 숫자 길이에 맞춰 줄이기, 목록 번호 겹침 없앰. 61 = 61 = 플레이리스트 썸네일: 실시간 미리보기 GET /pl/<id>/thumbhtml?t= (완성본과 같은 HTML), 구도 3개 추가(큰 단어 쪼개기·옆 세로 문구·빛나는 기울임 제목), 글꼴 한글 16·영문 10 (thumb.font·fontEn·color), 채널 색 thumb.scheme (matstory 기본 = 크림·빨강 테이프), 글 위치·크기 tx·ty·ts·bx·by·bs (미리보기는 postMessage fnpos 로 바로 움직임). 60 = 🎙 롱폼 제작 /lf/* (longform.mjs): 주제 → Claude 조사·헬마드식 장면 대본 → 맥 음성(say) → 영상 장면 구간 받기 → 설명 카드(크롬)·자막·로고·BGM 합치기 1920x1080 → 썸네일 1280x720 → 업로드 글(챕터·출처). 59 = 59 = AI 업로드 글 단계 aiupload (Claude: 제목 3안·영어판·설명란·해시태그·고정 댓글·태그, 출처·사용 구간은 자동) + /status 의 upload (업로드/업로드.json). 58 = 업데이트·다시 켜기는 Claude 가 따로 도는 일(카피·장면 추천, 기획, 주제 발굴, 레퍼런스 분석)과 그림·플레이리스트가 끝날 때까지 기다려요 (busyList, 자동 업데이트도 미뤄짐). 57 = 장면 추천 중에도 다른 버튼이 안 막혀요 (mustIdle 에서 thumbScenesBusy 뺌, /thumbframe 은 늘 됨, /status 에 thumbScenesBusy 시작 시각) · 인트로·아웃트로 스타일 고르기 작업판 (다큐·분석·임팩트·기존 따로, 미리보기) + /status 의 brandStyle. 56 = 썸네일 장면 고르기(54)·인트로/아웃트로 스타일(55)·썸네일 내 이미지를 플레이리스트(53) 위로 합침. 55 = 인트로·아웃트로 독립 스타일 선택 (다큐·분석·임팩트·기존) · brand.style · 54 = 강렬한 본편 장면 추천·직접 시각 선택 /thumbscenes · /thumbframe · thumb.left/right · 53(썸네일 내 이미지, 이 번호는 플레이리스트와 겹쳐요) = 썸네일에 내 이미지: POST /thumbimg?ep&name (사진 바이트 → 편집/내썸네일.jpg, sips 로 jpg·2400px), POST /thumbimg/clear {ep}, /status 의 thumbImg {path,mtime,w,h,name}, run aithumb body.thumb {img, imgX, imgY} = 그 이미지를 장면으로 (포스터는 꽉, 2분할은 왼쪽 칸) · 카피가 이미 있으면 Claude 없이. 52 = 실행기 업데이트 안전장치: 받을 파일 목록을 새 server.mjs 에서 읽고(새로 생긴 파일도 받기), 바꾸기 전에 ./ 가져오기가 모두 있는지 검사 (plan.mjs 가 빠져 실행기가 안 켜졌던 문제). 51 = POST /plan 에 kind postDraft {title, body} 추가: 블로그·X·Telegram·Threads·인스타 카드뉴스의 'AI 초안 만들기'와 그림툰 '겪은 일 → 컷 대본'을 유료 API 대신 맥의 Claude Code 로 50 = 인스타 릴스 링크: GET /linkinfo?url= (인스타만, yt-dlp 로 제목·계정·세로 여부 · 제목은 본문 첫 줄), 소스 확인도 같은 제목 + site:'instagram'. 49 = 인스타 기획 POST /plan {kind: toonPlan|reelPlan|toonDraft|reelDraft, prompt} → Claude 답 JSON (중심단어 → 기획안 → 1차 가안, plan.mjs · 도구 없이). 48 = 동그라미 편집기: GET /marks?ep (완성 화면 좌표 px,py·크기 r·이름표 t·쪽 side), GET /markframe?ep&t (그 시각 깨끗한 화면 사진 경로), run aistyle body.marks {edits:[{k,px,py,r,t,side,a,b,del}]} = Claude 없이 동그라미만 다시 그리기 (자막 본편도 같이, 인트로·아웃트로 했으면 전에 쓴 글로 다시 붙임). 47 = 기술 동그라미: 모든 레슬링 AI 스타일(매트·레퍼런스 포함)에 fx ring {x,y,r,t} — 손그림 타원이 쓱 그려지고 화살표+이름표(t), 매트 틀에도 그림. 46 = 썸네일 한글 글꼴을 사용자가 고른 5개로 (페이퍼로지·잘난체·어그로체·몬소리·에스코어드림, 눈누 웹폰트 파일 @font-face · 기본 페이퍼로지). 45 = 썸네일 카피 추천 POST /thumbcopy {ep, lang, note} → {ideas:[{top,bot,angle,why,en_top,en_bot}]} (Claude) + 기억에 남는 글꼴 목록 (가석체·동해독도·흑백사진 등 Google Fonts). 44 = 포스터 썸네일 제목 글꼴 고르기 (body.thumb.font 한글 · fontEn 영어, 프리텐다드 블랙 기본 · 글꼴만 바꾸면 Claude 없이 다시 그림). 43 = 채널 포스터 썸네일 (MAT STORY: 장면 하나 꽉 + 큰 크림 제목 Black Han Sans + 빨간 막대 + 프로필, 크롬으로 그림 · 크롬 없으면 기본 배치) + brandLook.thumb·tag. 42 = 썸네일을 쇼츠 크기 세로 1080x1920 으로 (액션·리액션 위아래, 카피 띠는 가운데 4:5 안 · 가로 1280x720 은 쇼츠 목록에서 잘렸음). 41 = 인트로·아웃트로 글을 직접 (body.brand {intro:{l1,l2},outro:{l1,l2,cta}}, 비운 칸은 전에 만든 글 → 없으면 Claude) + /episodes 에 brandText·brandLook, GET /brand 로고 그림 (작업판 미리보기). 40 = 스타일 단계에서 위 고정 제목 두 줄을 직접 (body.title {l1,l2}, only=true 면 Claude 없이 제목만 바꿔 다시 그리기). 39 = 39 = 받아 적기에서 Whisper 가 지어낸 말 빼기 (여러 언어 '채널 구독해'·'시청 감사', 10초 넘게 몇 단어뿐인 덩어리, 4번 넘게 똑같은 줄). 38 = 38 = 자막 단계 '하단 자막 안 함' (subs.nobottom): 소리 받아 적기·Claude 없이 위 제목만 그리고 아래 자막 자리는 비워요 (캡컷에서 직접). 37 = 37 = 쇼츠 재가공 · 자막·음성 있음 (POST /episodes body.resub): 1차 컷이 원본 틀(area)·박힌 자막 띠(burned)를 찾아 틀은 자르고 띠는 흐리게, 말 단위로 자르고 BGM 낮춤 · 36 = yt-dlp 를 늘 tv 플레이어 코드(player_js_variant=tv)로: YouTube 변경으로 'Requested format is not available' 나던 문제, 그 오류도 다른 플레이어로 다시 시도 · 35 = MAT STORY 채널 애셋: 워터마크·인트로·아웃트로를 프로필(구두·레슬링화)·배너 MAT/STORY·빨간 테이프 PNG 로 (브랜드/matstory_*.png, 없으면 예전 그대로) · 34 = Claude 가 한글 경로를 틀리게 옮겨 적어 프레임을 못 읽고 맴돌던 문제: 프레임 폴더 frames, 에피소드 폴더는 영어 바로가기로 알려 줌 · 33 = 아재는 영상 밖 화자: 영상 속 인물을 아재·일반인으로 지어내지 않기, 펀치 대사는 원본 그대로 · 32 = MAT STORY 1차 컷: 장면 고르기·컷 셀프체크도 30대 아재 레슬러 눈으로 · 31 = 레슬링 화자에 30대 아재 감성(자조·가끔 아재개그·삼촌 시선) · 30 = 편집 뇌(서사 엔진): 1차 컷이 재료 태그·엔진·beat(hook·기·승·전·결)로 재조립, AI컷.json story, 제목·자막 L2 내레이션·인트로/아웃트로·썸네일·주제 발굴에 서사 반영 · 29 = 쇼츠 길이 (run body.target, hl make target) · 1차 컷이 하이라이트 구간 안에서만 · 28 = yt-dlp 가 봇 확인으로 막히면 다른 플레이어(tv·mweb·web_safari·ios)로 다시 시도 · 27 = AI 주제 발굴: 테마별 소스 링크에서 주제 뽑기 (POST /themes/pick) · 26 = YouTube - Wrestling KOREA 채널 (yt-wrestling-kr), 영상 속 말 언어 16가지 (자동이면 제목 글자로 짐작) · 25 = 자막: Whisper 로 영상 소리 직접 받아 적기 (한국어·영어), 위 고정 제목 두 줄 고치기 (top1·top2), 자막 모양 7가지 (capStyle) · 24 = 자막: 기술 설명(tech)·영상 음성(speech) + 언어(ko|en|both) · 23 = Claude 가 지금 하는 일 실시간 (편집/진행_claude.json, stream-json) · 22 = 그리는 중인 화면 실시간 (진행_<단계>_live.jpg) · 21 = 자막 편집기 (GET /segs, run body.subs.edit) · 20 = 사이트에서 실행기 업데이트 (POST /update: GitHub 최신 runner 파일 받아서 검사 후 바꾸고 다시 켜기), 레퍼런스 분석 줄 세우기 (queued) · 19 = 모든 AI 단계 실시간 보기 (편집/진행_<단계>.json) · 18 = 1차 컷 실시간 보기 (편집/AI컷_진행.json) · 17 = 레퍼런스 쇼츠 분석 (POST /ref/analyze, GET /ref/status, GET /ref/<id>: 컷·후크·이펙트·이목 장치를 먼저 보여 주고 고르면 그대로 적용) · 16 = 자막 원문·번역·해설·내 자막 나눠 켜기 (run body.subs), 썸네일 내 카피 (run body.thumb) · 15 = 실행기 다시 켜기 (POST /restart, health.disk) · 14 = 내 영상 올리기 (POST /upload) · 13 = 레퍼런스 쇼츠 룩 (look ref-<영상ID>, view.refStyle) · 12 = 한 구간·하이라이트 길이 최대 3분(30초·1분·2분·3분), 쇼츠 최대 3분 · 11 = 하이라이트 '지난 작업' 초기화(/hl/reset, 돌고 있으면 멈추고 휴지통 한 폴더로) · 10 = AI 편집 단계(aicut·aistyle·aisubs, 맥의 Claude Code) · 9 = 유튜브 초기화(/reset, 에피소드·하이라이트 전부 휴지통 한 폴더로) · 8 = 미리보기 견본(/preview, 고른 룩·이펙트를 실제 영상 4초로) · 7 = 에피소드 완전히 지우기(/episode/delete, 휴지통으로) · 6 = 하이라이트 찾기(/hl/*) ·  4 = 7칸 순서 (/edit 1차·2차 편집, /draft, /feedback, 슬로우 구간 x0.5, 매트 스토리 룩) · 5 = 최종 결과물 레퍼런스(이펙트 팩: /fxpack, status.fxPacks) · 53 = 플레이리스트 영상 /pl/* (playlist.mjs): 링크 → 곡 목록·음악, 경기 영상 구간 받기, 조각 재편집(확대·속도·색·좌우·섞기), 음악과 합치기(곡 제목 자막·30초 미리보기), 3단 원색 롱폼 썸네일 1280x720. 52 = 실행기 업데이트 안전장치: 받을 파일 목록을 새 server.mjs 에서 읽고(새로 생긴 파일도 받기), 바꾸기 전에 ./ 가져오기가 모두 있는지 검사 (plan.mjs 가 빠져 실행기가 안 켜졌던 문제). 51 = POST /plan 에 kind postDraft {title, body} 추가: 블로그·X·Telegram·Threads·인스타 카드뉴스의 'AI 초안 만들기'와 그림툰 '겪은 일 → 컷 대본'을 유료 API 대신 맥의 Claude Code 로 50 = 인스타 릴스 링크: GET /linkinfo?url= (인스타만, yt-dlp 로 제목·계정·세로 여부 · 제목은 본문 첫 줄), 소스 확인도 같은 제목 + site:'instagram'. 49 = 인스타 기획 POST /plan {kind: toonPlan|reelPlan|toonDraft|reelDraft, prompt} → Claude 답 JSON (중심단어 → 기획안 → 1차 가안, plan.mjs · 도구 없이). 48 = 동그라미 편집기: GET /marks?ep (완성 화면 좌표 px,py·크기 r·이름표 t·쪽 side), GET /markframe?ep&t (그 시각 깨끗한 화면 사진 경로), run aistyle body.marks {edits:[{k,px,py,r,t,side,a,b,del}]} = Claude 없이 동그라미만 다시 그리기 (자막 본편도 같이, 인트로·아웃트로 했으면 전에 쓴 글로 다시 붙임). 47 = 기술 동그라미: 모든 레슬링 AI 스타일(매트·레퍼런스 포함)에 fx ring {x,y,r,t} — 손그림 타원이 쓱 그려지고 화살표+이름표(t), 매트 틀에도 그림. 46 = 썸네일 한글 글꼴을 사용자가 고른 5개로 (페이퍼로지·잘난체·어그로체·몬소리·에스코어드림, 눈누 웹폰트 파일 @font-face · 기본 페이퍼로지). 45 = 썸네일 카피 추천 POST /thumbcopy {ep, lang, note} → {ideas:[{top,bot,angle,why,en_top,en_bot}]} (Claude) + 기억에 남는 글꼴 목록 (가석체·동해독도·흑백사진 등 Google Fonts). 44 = 포스터 썸네일 제목 글꼴 고르기 (body.thumb.font 한글 · fontEn 영어, 프리텐다드 블랙 기본 · 글꼴만 바꾸면 Claude 없이 다시 그림). 43 = 채널 포스터 썸네일 (MAT STORY: 장면 하나 꽉 + 큰 크림 제목 Black Han Sans + 빨간 막대 + 프로필, 크롬으로 그림 · 크롬 없으면 기본 배치) + brandLook.thumb·tag. 42 = 썸네일을 쇼츠 크기 세로 1080x1920 으로 (액션·리액션 위아래, 카피 띠는 가운데 4:5 안 · 가로 1280x720 은 쇼츠 목록에서 잘렸음). 41 = 인트로·아웃트로 글을 직접 (body.brand {intro:{l1,l2},outro:{l1,l2,cta}}, 비운 칸은 전에 만든 글 → 없으면 Claude) + /episodes 에 brandText·brandLook, GET /brand 로고 그림 (작업판 미리보기). 40 = 스타일 단계에서 위 고정 제목 두 줄을 직접 (body.title {l1,l2}, only=true 면 Claude 없이 제목만 바꿔 다시 그리기). 39 = 39 = 받아 적기에서 Whisper 가 지어낸 말 빼기 (여러 언어 '채널 구독해'·'시청 감사', 10초 넘게 몇 단어뿐인 덩어리, 4번 넘게 똑같은 줄). 38 = 38 = 자막 단계 '하단 자막 안 함' (subs.nobottom): 소리 받아 적기·Claude 없이 위 제목만 그리고 아래 자막 자리는 비워요 (캡컷에서 직접). 37 = 37 = 쇼츠 재가공 · 자막·음성 있음 (POST /episodes body.resub): 1차 컷이 원본 틀(area)·박힌 자막 띠(burned)를 찾아 틀은 자르고 띠는 흐리게, 말 단위로 자르고 BGM 낮춤 · 36 = yt-dlp 를 늘 tv 플레이어 코드(player_js_variant=tv)로: YouTube 변경으로 'Requested format is not available' 나던 문제, 그 오류도 다른 플레이어로 다시 시도 · 35 = MAT STORY 채널 애셋: 워터마크·인트로·아웃트로를 프로필(구두·레슬링화)·배너 MAT/STORY·빨간 테이프 PNG 로 (브랜드/matstory_*.png, 없으면 예전 그대로) · 34 = Claude 가 한글 경로를 틀리게 옮겨 적어 프레임을 못 읽고 맴돌던 문제: 프레임 폴더 frames, 에피소드 폴더는 영어 바로가기로 알려 줌 · 33 = 아재는 영상 밖 화자: 영상 속 인물을 아재·일반인으로 지어내지 않기, 펀치 대사는 원본 그대로 · 32 = MAT STORY 1차 컷: 장면 고르기·컷 셀프체크도 30대 아재 레슬러 눈으로 · 31 = 레슬링 화자에 30대 아재 감성(자조·가끔 아재개그·삼촌 시선) · 30 = 편집 뇌(서사 엔진): 1차 컷이 재료 태그·엔진·beat(hook·기·승·전·결)로 재조립, AI컷.json story, 제목·자막 L2 내레이션·인트로/아웃트로·썸네일·주제 발굴에 서사 반영 · 29 = 쇼츠 길이 (run body.target, hl make target) · 1차 컷이 하이라이트 구간 안에서만 · 28 = yt-dlp 가 봇 확인으로 막히면 다른 플레이어(tv·mweb·web_safari·ios)로 다시 시도 · 27 = AI 주제 발굴: 테마별 소스 링크에서 주제 뽑기 (POST /themes/pick) · 26 = YouTube - Wrestling KOREA 채널 (yt-wrestling-kr), 영상 속 말 언어 16가지 (자동이면 제목 글자로 짐작) · 25 = 자막: Whisper 로 영상 소리 직접 받아 적기 (한국어·영어), 위 고정 제목 두 줄 고치기 (top1·top2), 자막 모양 7가지 (capStyle) · 24 = 자막: 기술 설명(tech)·영상 음성(speech) + 언어(ko|en|both) · 23 = Claude 가 지금 하는 일 실시간 (편집/진행_claude.json, stream-json) · 22 = 그리는 중인 화면 실시간 (진행_<단계>_live.jpg) · 21 = 자막 편집기 (GET /segs, run body.subs.edit) · 20 = 사이트에서 실행기 업데이트 (POST /update: GitHub 최신 runner 파일 받아서 검사 후 바꾸고 다시 켜기), 레퍼런스 분석 줄 세우기 (queued) · 19 = 모든 AI 단계 실시간 보기 (편집/진행_<단계>.json) · 18 = 1차 컷 실시간 보기 (편집/AI컷_진행.json) · 17 = 레퍼런스 쇼츠 분석 (POST /ref/analyze, GET /ref/status, GET /ref/<id>: 컷·후크·이펙트·이목 장치를 먼저 보여 주고 고르면 그대로 적용) · 16 = 자막 원문·번역·해설·내 자막 나눠 켜기 (run body.subs), 썸네일 내 카피 (run body.thumb) · 15 = 실행기 다시 켜기 (POST /restart, health.disk) · 14 = 내 영상 올리기 (POST /upload) · 13 = 레퍼런스 쇼츠 룩 (look ref-<영상ID>, view.refStyle) · 12 = 한 구간·하이라이트 길이 최대 3분(30초·1분·2분·3분), 쇼츠 최대 3분 · 11 = 하이라이트 '지난 작업' 초기화(/hl/reset, 돌고 있으면 멈추고 휴지통 한 폴더로) · 10 = AI 편집 단계(aicut·aistyle·aisubs, 맥의 Claude Code) · 9 = 유튜브 초기화(/reset, 에피소드·하이라이트 전부 휴지통 한 폴더로) · 8 = 미리보기 견본(/preview, 고른 룩·이펙트를 실제 영상 4초로) · 7 = 에피소드 완전히 지우기(/episode/delete, 휴지통으로) · 6 = 하이라이트 찾기(/hl/*) ·  4 = 7칸 순서 (/edit 1차·2차 편집, /draft, /feedback, 슬로우 구간 x0.5, 매트 스토리 룩) · 5 = 최종 결과물 레퍼런스(이펙트 팩: /fxpack, status.fxPacks)
let VERSION = 'dev';
try { VERSION = fs.readFileSync(path.join(HERE, 'version.txt'), 'utf8').trim() || 'dev'; } catch {}
const PORT = +(process.env.FIELDNOTE_RUNNER_PORT || 4777);
const HOME_ROOT = process.env.FIELDNOTE_RUNNER_HOME || path.join(HOME, 'Desktop/유투브');
const DATA = process.env.FIELDNOTE_RUNNER_DATA || path.join(HOME_ROOT, '에피소드');
const ORIGINS = new Set(['https://digitalstudio-eight.vercel.app', 'https://fieldnote-longform.vercel.app', 'http://localhost:5180', 'http://127.0.0.1:5180', 'http://localhost:5178', 'http://localhost:5179', 'http://127.0.0.1:5178', 'http://127.0.0.1:5179',
  ...String(process.env.FIELDNOTE_RUNNER_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)]);

// 대본 AI 키: 환경변수 또는 실행기/anthropic-key.txt 첫 줄
if (!process.env.ANTHROPIC_API_KEY) {
  try { const k = fs.readFileSync(path.join(HERE, 'anthropic-key.txt'), 'utf8').split(/\r?\n/)[0].trim(); if (k) process.env.ANTHROPIC_API_KEY = k; } catch {}
}
const HL_DATA = process.env.FIELDNOTE_HIGHLIGHT_DATA || path.join(path.dirname(DATA), '하이라이트');
for (const d of [DATA, path.join(HOME_ROOT, '소리/BGM'), path.join(HOME_ROOT, '소리/시그니처'), path.join(HOME_ROOT, '소리/효과음')]) fs.mkdirSync(d, { recursive: true });

// ---------- 에피소드 저장소 ----------
const episodes = new Map();   // ep -> E
const stamp = () => new Date().toTimeString().slice(0, 8);

function makeEpisode(dir, s) {
  const E = { dir, s, p: (...a) => path.join(dir, ...a), soundRoot: HOME_ROOT, homeRoot: HOME_ROOT, ctrl: { aborted: false, child: null }, running: null };
  return E;
}
const save = E => { if (E.gone) return; fs.mkdirSync(E.dir, { recursive: true }); const f = E.p('state.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(E.s, null, 2)); fs.renameSync(f + '.tmp', f); };

// 지운 영상 기록: 작업판이 이걸 보고 지운 카드를 다시 만들지 않아요. '복구해'(POST /episode/restore)나 새로 시작할 때만 빠져요
const GONE_FILE = path.join(DATA, '.지운영상.json');
const goneList = () => { try { const a = JSON.parse(fs.readFileSync(GONE_FILE, 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } };
const goneSave = a => { fs.writeFileSync(GONE_FILE + '.tmp', JSON.stringify(a, null, 1)); fs.renameSync(GONE_FILE + '.tmp', GONE_FILE); };
const goneAdd = (E, trash) => { const s = E.s, id = s.ideaId || 'ep-' + s.ep;
  goneSave([{ id, ep: s.ep, title: s.title, note: s.note || '', sources: (s.sources || []).map(x => x.url).join('\n'), channel: s.channel || '', format: s.format, ...(s.resub ? { resub: true } : {}), at: Date.now(), trash: trash || '' }, ...goneList()]); };

function loadAll() {
  for (const name of fs.readdirSync(DATA)) {
    const dir = path.join(DATA, name), f = path.join(dir, 'state.json');
    if (!exists(f)) continue;
    try {
      const s = migrateState(JSON.parse(fs.readFileSync(f, 'utf8')));   // 예전 8단계 에피소드는 새 단계로 옮겨요
      const E = makeEpisode(dir, s);
      for (const d of STEP_DEFS) {
        const st = s.steps[d.id] ||= { status: 'todo' };
        if (st.status === 'running') { if (s.pend?.length) s.pendPause = true; st.status = 'failed'; st.error = '실행기가 꺼지면서 이 단계가 중간에 멈췄어요. 다시 실행하세요.'; }
      }
      s.ep = name;   // 폴더 이름이 기준: 이모지가 잘려 이름이 어긋난 예전 작업도 다시 찾아져요
      save(E); episodes.set(name, E);
    } catch (e) { console.error('상태 파일을 못 읽었어요:', f, e.message); }
  }
}

// 썸네일에 쓸 내 이미지 (작업판에서 올림): 편집/내썸네일.jpg
const THUMB_IMG = '편집/내썸네일.jpg';
const thumbImgOf = E => { try { const st = fs.statSync(E.p(THUMB_IMG)); return { path: THUMB_IMG, mtime: st.mtimeMs, w: (E.s.thumbImgInfo || {}).w || 0, h: (E.s.thumbImgInfo || {}).h || 0, name: (E.s.thumbImgInfo || {}).name || '' }; } catch { return null; } };
function view(E) {
  return {
    ep: E.s.ep, title: E.s.title, note: E.s.note || '', ideaId: E.s.ideaId || '', format: E.s.format, resub: !!E.s.resub, channel: E.s.channel || '',
    introStyle: normalizeIntroStyle(E.s.introStyle), outroStyle: normalizeOutroStyle(E.s.outroStyle), introLogo: introLogoOn(E), xray: E.s.xray || null, holds: holdsFor(E), cutBox: cutBoxOf(E), band: E.s.band === undefined ? null : !!E.s.band, asiaOff: normAsiaOff(E.s.asiaOff), asiaParts: ASIA_PARTS, sfx: E.s.sfx || [], look: E.s.look || '', lookUsed: lookKeyOf(E), slow: E.s.slow || 'auto', grays: E.s.grays || [], moves: E.s.moves || [], mots: E.s.mots || [], pics: E.s.pics || [], subClean: E.s.subClean || null, vtype: E.s.vtype || '', target: E.s.target || 0, brief: E.s.brief || '', briefGap: E.s.briefGap || '', keyMemo: E.s.keyMemo || '', subsOpt: E.s.subsOpt ? { kimHeader: !!E.s.subsOpt.kimHeader, kimLook: kimLookOf(E.s.subsOpt.kimLook), en: E.s.subsOpt.en, ko: E.s.subsOpt.ko, ai: E.s.subsOpt.ai, tech: E.s.subsOpt.tech, speech: E.s.subsOpt.speech, techLang: E.s.subsOpt.techLang, speechLang: E.s.subsOpt.speechLang, mine: E.s.subsOpt.mineText || '', capFont: E.s.subsOpt.capFont || '', capStyle: E.s.subsOpt.capStyle || 'mat', srcOnly: E.s.subsOpt.srcOnly !== false, humanize: E.s.subsOpt.humanize !== false, top1: E.s.subsOpt.top1 || '', top2: E.s.subsOpt.top2 || '', srcLang: E.s.subsOpt.srcLang || '', nobottom: !!E.s.subsOpt.nobottom } : null, aiFrame: (() => { try { return JSON.parse(fs.readFileSync(E.p(fs.existsSync(E.p('편집/AI스타일.json')) ? '편집/AI스타일.json' : '편집/AI완성.json'), 'utf8')).frame || null; } catch { return null; } })(), thumbText: E.s.thumbText || null, thumbImg: thumbImgOf(E), titleText: E.s.titleText || null, topText: E.s.topText || null, aiRanks: (() => { try { const r = JSON.parse(fs.readFileSync(E.p('편집/AI스타일.json'), 'utf8')).ranks; return Array.isArray(r) ? r.map(x => x.slice(2, 6)) : null; } catch { return null; } })(), aiProof: (() => { try { const r = JSON.parse(fs.readFileSync(E.p('편집/AI스타일.json'), 'utf8')).ranks; return Array.isArray(r) ? r.map(x => String(x[6] || '')) : null; } catch { return null; } })(), brandText: E.s.brandText || null, brandStyle: normalizeBrandStyle(E.s.brandStyle), brandVar: normalizeBrandVar(E.s.brandVar), brandFonts: Object.fromEntries(Object.entries(BRAND_FONTS).map(([k, f]) => [k, f.name])), brandLay: E.s.brandLay || {}, brandAt: E.s.brandAt || null, seriesNo: normalizeSeriesNo(E.s.seriesNo), upload: (() => { try { const u = JSON.parse(fs.readFileSync(E.p('업로드/업로드.json'), 'utf8')); return u && u.ai ? u : null; } catch { return null; } })(), check: checkView(E), checkFixing: !!(E.running && E.s.checkOnly), thumbScenesBusy: E.thumbScenesBusy || 0, thumbIdeas: E.s.thumbIdeas || null, thumbScenes: E.s.thumbScenes || null, brandLook: brandLookOf(E), refStyle: E.s.refStyle && E.s.refStyle.look === E.s.look ? { name: E.s.refStyle.name, desc: E.s.refStyle.desc, base: E.s.refStyle.base } : null,
    fxPack: E.s.fxPack || '', fxPackUsed: fxPackOf(E).id, fxTimes: E.s.fxTimes || '', fxLabels: E.s.fxLabels || [],
    sources: E.s.sources.map(x => ({ url: x.url, ranges: x.ranges })),
    steps: STEP_DEFS.map(d => {
      const st = E.s.steps[d.id], o = { id: d.id, name: d.name, status: st.status, outputs: outputsFor(d.id, E).map(p => { const ex = exists(E.p(p)), r = { path: p, exists: ex }; if (ex) { try { r.mtime = Math.round(fs.statSync(E.p(p)).mtimeMs); } catch {} } return r; }) };
      if (d.gate) o.gate = true;
      if (st.error) o.error = st.error;
      return o;
    }),
    keep: keepView(E),
    running: E.running, lookBusy: !!(E.lookBusy && E.running), gate: !!E.s.gate,
    ai: aiOf(E), aiPick: E.s.aiPick || '', aiLast: E.s.aiLast || '',
    progress: E.prog ? editPct(E) : E.aiProg ? aiPct(E) : null,
    round: E.s.round || 0, editRound: E.s.editRound || 0, editAt: E.s.editAt || 0, feedbackAt: E.s.feedbackAt || 0, hasScript: hasScript(E),
  };
}

// 이 영상이 지금 쓰는 AI: {engine, state: run(쓰는 중)·wait(차례 기다림)·idle(AI 일은 끝나고 그리는 중)·next(곧 부름), pos, from, why}
const aiOf = E => !E.running || !/^ai/.test(E.running) && !E.ai ? null : E.ai ? { engine: E.ai.engine, state: E.ai.state, pos: E.ai.state === 'wait' ? aiQueuePos(E.ai.ctx) : 0, from: E.ai.from, why: E.ai.why } : { engine: E.s.aiPick || E.aiEngine || engineOf(), state: 'next', pos: 0, from: '', why: '' };
const hasScript = E => { if (E.s.steps?.script?.status !== 'done') return false; try { checkScript(E); return true; } catch { return false; } };
// ---------- 실행 ----------
const logFile = (E, id) => E.p('로그', id + '.log');
function makeCtx(E, id) {
  fs.mkdirSync(E.p('로그'), { recursive: true });
  const f = logFile(E, id);
  const ctx = {
    log: l => { if (l == null || l === '') return; try { fs.appendFileSync(f, `[${stamp()}] ${l}\n`); } catch {} },
    aborted: () => E.ctrl.aborted, setChild: c => { E.ctrl.child = c; }, stepId: id, auto: () => !!E.auto,
    onAi: (x, c) => { E.ai = { ...x, ctx: c }; if (x.state === 'run' && E.s.aiLast !== x.engine) { E.s.aiLast = x.engine; save(E); } },   // 지금 어떤 AI 로 도는지 (작업판 표시, api 186)
    aiEngine: E.s.aiPick || E.aiEngine || engineOf(),   // aiPick = 이 영상만 카드에서 따로 고른 AI. 이 작업이 시작할 때 고른 엔진으로 끝까지 (도중에 엔진을 바꿔도 새 작업부터)
  };
  if (E.prog && EDIT_W[id]) {   // 편집 중이면 ffmpeg 진행을 퍼센트로 (여러 번 돌면 이어서 더해요)
    const P = E.prog; P.cur = id; P.sub = 0; let base = 0, last = 0; const exp = expectSecs(E);
    ctx.onTime = t => { if (t + 0.5 < last) base += last; last = t; P.sub = Math.min(1, (base + t) / exp); };
  }
  return ctx;
}
// 모든 작업판 결과물(영상·사진·글)은 ~/Downloads/<에피소드 이름>/ 에도 복사 (단계가 끝날 때마다, 같은 이름은 덮어씀)
function exportStepToDownloads(E, id, ctx) {
  try {
    if (process.env.FIELDNOTE_NO_DOWNLOADS || path.resolve(DATA).startsWith(path.resolve(os.tmpdir()))) return;
    const files = outputsFor(id, E).filter(r => /\.(mp4|mov|jpg|jpeg|png|txt|srt|md)$/i.test(r) && !/진행_|_live\./.test(r) && exists(E.p(r)));
    if (!files.length) return;
    const d = path.join(HOME, 'Downloads', path.basename(E.dir)); fs.mkdirSync(d, { recursive: true });
    for (const r of files) fs.copyFileSync(E.p(r), path.join(d, path.basename(r)));
    ctx.log(`다운로드 폴더에도 저장: ~/Downloads/${path.basename(E.dir)}/ (${files.map(r => path.basename(r)).join(', ')})`);
  } catch (e) { ctx.log(`다운로드 폴더 복사 실패: ${e.message}`); }
}
async function runStep(E, id) {
  E.ai = null;
  const st = E.s.steps[id], ctx = E.stepCtx = makeCtx(E, id), def = STEP_DEFS.find(d => d.id === id);
  fs.writeFileSync(logFile(E, id), '');
  E.running = id; st.status = 'running'; delete st.error; save(E);
  ctx.log(`▶ ${def.name} 시작`);
  try {
    await STEP_FN[id](E, ctx);
    st.status = 'done'; delete st.error; ctx.log(`✔ ${def.name} 끝났어요.`); exportStepToDownloads(E, id, ctx);
    return true;
  } catch (e) {
    st.status = 'failed';
    st.error = e instanceof StopError ? '사용자가 멈췄어요.' : e instanceof StepError ? e.message : `예상 못 한 오류: ${e.message}`;
    if (!(e instanceof StepError || e instanceof StopError)) console.error(e);
    E.fail = { stop: e instanceof StopError, limit: e.limit || null, error: st.error };
    ctx.log(`✖ ${st.error}`);
    if (id === 'script') E.s.gate = false;
    return false;
  } finally { E.running = null; E.stepCtx = null; E.ctrl.child = null; save(E); }
}
// 지금 도는 프로그램 하나만 멈춰요 (3초 뒤에도 살아 있으면 강제로). 바로 이어서 새로 시작한 것은 건드리지 않아요
function stopRun(E) { E.ctrl.aborted = true; killChild(E); }
function killChild(E) {
  const c = E.ctrl.child; if (!c) return;
  try { c.kill('SIGTERM'); setTimeout(() => { try { if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL'); } catch {} }, 3000).unref(); } catch {}
}
// 한 단계 또는 여러 단계를 백그라운드로 돌린다. chain=true 면 게이트·목소리 단계에서 멈춘다.
function launch(E, ids, chain) {
  E.ctrl.aborted = false; E.fail = null; E.plan = ids; delete E.s.hold;
  E.running = ids[0]; E.aiEngine = engineOf();
  const ai = ids.filter(id => AI_SECS[id]);
  E.aiProg = ai.length ? { ids: ai, cur: '', t0: 0 } : null;
  (async () => {
    for (const id of ids) {
      if (E.ctrl.aborted) break;
      if (chain && E.s.steps[id].status === 'done' && id !== ids[0]) continue;
      if (chain && id === 'mix') { makeCtx(E, 'mix').log('목소리 녹음 단계에서 멈췄어요. "음악/녹음"에서 녹음하고 "목소리·음악 넣기"를 누르세요.'); break; }
      if (E.aiProg) { E.aiProg.cur = id; E.aiProg.t0 = Date.now(); }
      const ok = await runStep(E, id);
      if (!ok && E.fail?.limit && !E.auto && !quitting) E.s.hold = { ids: ids.slice(ids.indexOf(id)), ...E.fail.limit };   // 한도가 풀리면 여기부터 (keepTick)
      if (ok && E.aiProg && AI_SECS[id]) aiLearn(id, (Date.now() - E.aiProg.t0) / 1000);
      if (!ok) break;
      if (id === 'script') break;  // 게이트
    }
    E.running = null; E.aiProg = null; E.aiEngine = null; E.plan = null; save(E);
    if (E.fail && E.s.pend?.length && !E.fail.limit) { E.s.pendPause = true; save(E); }
    if (E.lookNext) { E.lookNext = false; E.s.lookOnly = true; if (ids.includes('aibrand')) E.s.brandReuse = true; launch(E, ids, false); }   // 그리는 중에 고른 마지막 제목판 디자인으로
    else E.lookBusy = false;
    setTimeout(keepTick, 50);
  })();
}
// ---------- 지속 모드 (api 182) ----------
const capEdits = l => (Array.isArray(l) ? l : []).slice(0, 200).filter(c => c && Number.isInteger(c.i)).map(c => ({ i: c.i, was: String(c.was ?? '').slice(0, 400), aside: String(c.aside ?? '').slice(0, 30), text: String(c.text ?? '').slice(0, 160) }));
const AUTO_FIND = it => (it.ep && episodes.get(it.ep)) || (it.id && [...episodes.values()].find(E => E.s.ideaId === it.id)) || null;
const AUTO = makeAuto({
  file: path.join(DATA, '.지속모드.json'), closing: () => closing || quitting,
  engine: it => { const E = AUTO_FIND(it); return E?.s.aiPick || engineOf(); }, pause: () => wantUpdate,
  find: it => AUTO_FIND(it),
  create: spec => createEpisode({ ...spec, deferRanges: true, format: 'shorts' }),
  running: () => [...episodes.values()].filter(E => E.running).length,
  start: (E, ids, it) => {
    if (it.vtype) E.s.vtype = it.vtype;
    if (it.target != null) E.s.target = it.target;
    if (it.brief) E.s.brief = it.brief;
    if (ids[0] === 'aicut') {
      if (!E.s.draft) E.s.autoPick = true;   // 직접 고른 가안이 있으면 그대로, 없으면 AI 가 골라요 (api 184)
      delete E.s.moves; delete E.s.slowOnly; delete E.s.redrawOnly;
    }
    E.auto = true; save(E); launch(E, ids, false);
  },
});
function autoItem(x) {   // 작업판이 보낸 한 줄 → 큐에 넣을 모양
  const id = String(x && x.id || '').slice(0, 200), title = String(x && x.title || '').trim().slice(0, 300); if (!id || !title) throw new HttpError(400, '영상 정보가 비어 있어요.');
  const urls = (Array.isArray(x.urls) ? x.urls : []).map(u => String(u).trim()).filter(Boolean).slice(0, 5), t = +x.target || 0;
  const E = [...episodes.values()].find(q => q.s.ep === x.ep || q.s.ideaId === id);
  if (!E && !urls.length) throw new HttpError(400, `"${title.slice(0, 24)}" 는 원본 링크가 없어요.`);
  return { id, title, ...(E ? { ep: E.s.ep } : { spec: { title, note: String(x.note || ''), url: urls[0], urls, ideaId: id, channel: String(x.channel || 'yt-wrestling'), resub: !!x.resub } }),
    ...(/^[a-z0-9]{1,20}$/.test(x.vtype || '') ? { vtype: x.vtype } : {}), ...(x.target == null ? {} : { target: t >= 10 && t <= 180 ? Math.round(t) : 0 }), brief: String(x.brief || '').trim().slice(0, 1500) };
}
// ---------- 수정 예약 · 한도 뒤 이어 하기 (api 184, 판단은 keep.mjs) ----------
// E.s.hold = 직접 돌리다 한도에 걸린 단계 {ids, engine, until} (지속 모드 영상은 auto.mjs 가 맡아요) · E.s.pend = 예약한 수정
let wantUpdate = false, quitting = false, pendN = 0;
const keepView = E => ({ pick: E.s.draft?.auto ? { i: E.s.draft.i, why: E.s.draft.why || '' } : null, hold: E.s.hold ? { step: E.s.hold.ids[0], engine: E.s.hold.engine, until: E.s.hold.until } : null,
  pend: (E.s.pend || []).map(({ id, name }) => ({ id, name })), pendPause: !!E.s.pendPause, pendErr: E.s.pendErr || '' });
function keepTick() {
  if (closing || quitting) return;
  const en = engineOf(), now = Date.now();
  for (const E of [...episodes.values()]) {
    if (E.running || E.gone) continue;
    if (E.s.hold) { const h = E.s.hold; if (now >= h.until || h.engine !== (E.s.aiPick || en)) { E.auto = false; launch(E, h.ids, false); } continue; }
    if (!E.s.pend?.length || E.s.pendPause) continue;
    const P = E.s.pend.shift(); if (!E.s.pend.length) delete E.s.pend; delete E.s.pendErr;
    try { routes['POST /run']({ body: { ...P.body, ep: E.s.ep } }); } catch (e) { E.s.pendErr = `${P.name}: ${e.message}`; save(E); }
  }
  if (wantUpdate && !busyList().length) { wantUpdate = false; void routes['POST /update']({ body: {} }).catch(() => {}); }   // 새 버전이 기다리면 다음 영상을 시작하기 전에 바꿔요
}
// ---------- AI 편집 진행 퍼센트 ----------
// Claude 가 영상을 보는 동안은 진행을 알 수 없어서, 단계마다 지난번에 걸린 시간으로 어림해요 (처음엔 기본값). 끝나기 전에는 95%를 넘지 않아요.
const AI_SECS = { research: 10, download: 60, aidraft: 240, aicut: 300, aistyle: 240, aisubs: 150, aibrand: 120, aien: 240, aithumb: 120, aicheck: 120, aiupload: 90 };
const AI_TIMES_F = path.join(DATA, '.ai-times.json');
let aiTimes = {}; try { aiTimes = JSON.parse(fs.readFileSync(AI_TIMES_F, 'utf8')); } catch {}
const aiExp = id => aiTimes[id] || AI_SECS[id];
function aiLearn(id, sec) { if (!(sec > 1)) return; aiTimes[id] = Math.round(aiTimes[id] ? aiTimes[id] * 0.6 + sec * 0.4 : sec); try { fs.writeFileSync(AI_TIMES_F, JSON.stringify(aiTimes)); } catch {} }
function aiPct(E) {
  const P = E.aiProg, total = P.ids.reduce((t, id) => t + aiExp(id), 0); let done = 0;
  for (const id of P.ids) {
    if (id === P.cur) { const x = (Date.now() - P.t0) / 1000 / aiExp(id); done += aiExp(id) * (x < 0.9 ? x : 0.9 + 0.09 * (1 - Math.exp(-(x - 0.9) * 3))); break; }
    done += aiExp(id);
  }
  return Math.min(95, Math.max(1, Math.round(done / total * 100)));
}
// ---------- 1차·2차 편집 진행 퍼센트 ----------
// 단계 무게(합 100): 자르기·이펙트·합치기가 오래 걸려요. 단계 안에서는 ffmpeg 가 만든 길이 / 예상 길이.
const EDIT_W = { clip: 30, plan: 2, rough: 15, subs: 10, fx: 20, script: 3, mix: 20 };
const editPct = E => { const P = E.prog; let done = 0; for (const id of Object.keys(EDIT_W)) { if (id === P.cur) return Math.min(99, Math.round(done + EDIT_W[id] * Math.min(1, P.sub || 0))); done += EDIT_W[id]; } return 99; };   // cur 앞 단계는 끝난(또는 건너뛴) 것
function expectSecs(E) {   // 결과 영상 예상 길이 (편집 계획이 있으면 그 길이)
  try { const P = JSON.parse(fs.readFileSync(E.p('편집/편집계획.json'), 'utf8')); if (P.total > 0) return P.total; } catch {}
  let t = 0, info = []; try { info = JSON.parse(fs.readFileSync(E.p('소스.json'), 'utf8')); } catch {}
  for (const [i, s] of E.s.sources.entries()) for (const r of s.ranges) { if (r === '전체') { t += Math.min(180, info[i]?.duration || 180); continue; } const m = /^(\d+(?::\d+)*)-(\d+(?::\d+)*)(?:x([\d.]+))?$/.exec(r); if (!m) continue; const sec = x => x.split(':').reduce((a, n) => a * 60 + +n, 0); t += (sec(m[2]) - sec(m[1])) / (m[3] ? +m[3] : 1); }
  return t || 30;
}
// 1차·2차 편집: 자르기 → 계획 → 가편집 → 자막 → 이펙트 → (대본이 없으면 양식) → 대본 자막·소리 합치기(최종본). 대본 확인에서 멈추지 않아요.
function launchEdit(E, round) {
  E.ctrl.aborted = false; E.s.editRound = round; E.running = 'clip'; E.prog = { cur: 'clip', sub: 0 }; save(E);
  (async () => {
    try {
      for (const id of ['clip', 'plan', 'rough', 'subs', 'fx']) { if (E.ctrl.aborted || !(await runStep(E, id))) return; }
      if (E.s.steps.script.status !== 'done' && !(await runStep(E, 'script'))) return;
      E.s.gate = false; save(E);
      const ctx = makeCtx(E, 'mix');
      if (hasScript(E)) { try { layoutLines(E, ctx); } catch (e) { ctx.log('대본 시간표를 못 짰어요: ' + e.message); } }
      else {   // 대본이 아직 빈 양식이면 자막 없이 만들어요 (자막 넣기 단계에서 자막을 넣어요)
        try { const f = E.p('편집/편집계획.json'), P = JSON.parse(fs.readFileSync(f, 'utf8')); P.lines = []; fs.writeFileSync(f, JSON.stringify(P, null, 2)); } catch {}
      }
      if (E.ctrl.aborted) return;
      const keep = fs.existsSync(logFile(E, 'mix')) ? fs.readFileSync(logFile(E, 'mix'), 'utf8') : '';
      if (await runStep(E, 'mix')) {
        if (keep) try { fs.writeFileSync(logFile(E, 'mix'), keep + fs.readFileSync(logFile(E, 'mix'), 'utf8')); } catch {}
        E.s.round = Math.max(E.s.round || 0, round); E.s.editAt = Date.now(); save(E);
      }
    } finally { E.running = null; E.prog = null; }
  })();
}
// 고친 구간 저장 (바뀌면 자르기부터 다시 해야 해요)
function setRanges(E, ranges) {
  const src = E.s.sources[0]; if (!src) throw new HttpError(400, '소스가 없어요.');
  let rg; try { rg = parseRanges(ranges); } catch (e) { throw new HttpError(400, e.message); }
  if (!rg.length) throw new HttpError(400, '구간을 하나 이상 넣어 주세요. (예: 0:30-0:42)');
  const changed = JSON.stringify(rg) !== JSON.stringify(src.ranges);
  src.ranges = rg;
  if (changed) { for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload']) { const st = E.s.steps[id]; if (st.status !== 'todo') { st.status = 'todo'; delete st.error; } } delete E.s.legacyBurn; }
  return changed;
}
// 고친 대본 저장 ("> 배너:"·"> 출처:" 줄 + 대사 줄)
function saveDraftText(E, text) {
  const lines = cleanPasted(text);
  if (!lines.length) throw new HttpError(400, '대사가 한 줄도 없어요.');
  const bad = lines.findIndex(l => l.includes(PLACEHOLDER));
  if (bad >= 0) throw new HttpError(400, `${bad + 1}번째 줄에 "${PLACEHOLDER}" 가 남아 있어요. 진짜 대사로 바꿔 주세요.`);
  if (lines.length > SCRIPT_MAX_LINES) throw new HttpError(400, `대사가 너무 많아요. ${SCRIPT_MAX_LINES}줄 이하로 줄여 주세요.`);
  const ban = parseBanner(text), credit = parseCredit(text);
  if (ban && /\[여기에/.test(ban.raw)) throw new HttpError(400, '배너 줄에 "[여기에 …]" 가 남아 있어요.');
  const f = E.p('편집/대본.md'); fs.mkdirSync(E.p('편집'), { recursive: true });
  if (exists(f)) fs.copyFileSync(f, E.p('편집/대본.bak.md'));
  const head = `# ${E.s.title}\n> 한 줄 = 자막 한 장면. "#"·">" 로 시작하는 줄은 무시돼요.\n` + (ban ? `> 배너: ${ban.raw}\n` : '') + (credit ? `> 출처: ${credit}\n` : '');
  fs.writeFileSync(f, head + '\n' + lines.join('\n') + '\n');
  E.s.steps.script = { status: 'done' }; E.s.gate = false;
  for (const id of ['fx', 'mix', 'upload']) { const st = E.s.steps[id]; if (st.status === 'done') st.status = 'todo'; }   // 제목·자막이 바뀌었으니 다시 입혀요
  return lines.length;
}
const orderIds = () => STEP_DEFS.map(d => d.id);
const firstNotDone = E => orderIds().find(id => E.s.steps[id].status !== 'done');

// ---------- 라우터 ----------
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
// 파인더에서 폴더를 지운 에피소드는 목록에서도 빼요 (돌고 있는 건 그대로)
const pruneGone = () => { for (const [k, E] of episodes) if (!E.running && !exists(E.dir)) { episodes.delete(k); try { HL.dropEpisodeRef(k); } catch {} } };
const getEp = name => { const E = episodes.get(String(name || '')); if (!E) throw new HttpError(404, '에피소드를 찾을 수 없어요.'); return E; };
// 장면 추천(Claude 2~5분)은 따로 돌아요: 그동안에도 다른 단계·장면 직접 고르기는 돼요 (예전엔 추천 중이면 모든 버튼이 막혔어요)
const mustIdle = E => { if (E.running) throw new HttpError(409, '지금 다른 단계가 돌고 있어요. 끝나거나 멈춘 뒤에 눌러 주세요.'); };

function addSource(E, url, ranges, defer = false) {
  url = String(url || '').trim(); if (!url) return;
  if (!isLocalSource(url) && !/^https?:\/\//i.test(url)) throw new HttpError(400, '소스 주소가 이상해요. https:// 로 시작하는 유튜브 주소를 넣어 주세요.');
  let rg; try { rg = parseRanges(ranges); } catch (e) { throw new HttpError(400, e.message); }
  if (!rg.length && !defer) rg = ['0:00-0:15'];   // defer: 구간은 컷 편집에서 나중에 정해요
  E.s.sources.push({ url, ranges: rg });
}

// 에피소드 하나 만들기 (POST /episodes 와 하이라이트 만들기가 같이 써요)
function createEpisode(body, nameBase = '') {
  const title = String(body.title || '').trim(); if (!title) throw new HttpError(400, '제목이 필요해요.');
  let ep = sanitize(nameBase || title) || '새 주제', n = 1; const base = ep;
  while (exists(path.join(DATA, ep))) ep = `${base}-${++n}`;
  const s = { ep, title, note: String(body.note || ''), ideaId: body.ideaId || '', format: body.format === 'long' ? 'long' : 'shorts', ...(body.resub && body.format !== 'long' ? { resub: true } : {}),
    channel: String(body.channel || '').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 40), look: CHANNEL_PROFILES[body.look] ? body.look : '', voice: String(body.voice || '').slice(0, 2000), sources: [], created: Date.now(), gate: false, mix: {}, voices: {},
    steps: Object.fromEntries(STEP_DEFS.map(d => [d.id, { status: 'todo' }])) };
  const E = makeEpisode(path.join(DATA, ep), s);
  addSource(E, body.url, body.ranges, !!body.deferRanges);
  for (const u of (Array.isArray(body.urls) ? body.urls : []).map(x => String(x || '').trim()).filter(x => x && x !== String(body.url || '').trim()).slice(0, 4)) addSource(E, u, '', true);   // 원본 여러 개 (최대 5개, 구간은 AI 가 골라요)
  for (const d of ['원본', '클립', '편집/녹음', '업로드', '로그']) fs.mkdirSync(E.p(d), { recursive: true });
  save(E); episodes.set(ep, E);
  if (s.ideaId) { const g = goneList(), k = g.filter(x => x.id !== s.ideaId); if (k.length !== g.length) goneSave(k); }   // 지웠던 것을 다시 시작함
  return E;
}

// ---------- 하이라이트 찾기 ----------
const HL = createHighlights({ dataDir: HL_DATA });
const PL = createPlaylist({ root: path.join(HOME_ROOT, '플레이리스트') });
// 🎯 효과 입히기에서 고를 영상: 작업판 완성본(가장 마지막 것) + 올린 파일
function fxvVideos() {
  const out = [];
  for (const E of episodes.values()) { const f = ['편집/AI최종.mp4', '편집/AI완성.mp4', '편집/최종본.mp4', '편집/완성본.mp4', '편집/AI1차컷.mp4'].map(r => E.p(r)).find(exists); if (f) out.push({ path: f, name: E.s.title || E.s.ep, kind: /1차컷/.test(f) ? '1차 컷' : '완성본', at: fs.statSync(f).mtimeMs }); }
  try { const d = path.join(HOME_ROOT, '업로드'); for (const n of fs.readdirSync(d)) if (FXV_EXT.test(n)) { const f = path.join(d, n), st = fs.statSync(f); if (st.isFile()) out.push({ path: f, name: n.replace(/^\d{12}_/, '').replace(/\.[^.]+$/, ''), kind: '올린 파일', at: st.mtimeMs }); } } catch {}
  return out.sort((a, b) => b.at - a.at).slice(0, 200);
}
const FXV = createEffects({ root: path.join(HOME_ROOT, '효과'), allow: () => [HOME_ROOT, DATA], videos: fxvVideos });
const LF = createLongform({ root: path.join(HOME_ROOT, '롱폼'), homeRoot: HOME_ROOT });
const SR = createSeries({ root: path.join(HOME_ROOT, '롱폼'), lf: LF });   // 롱폼 시리즈 기획 (롱폼 전용 사이트)   // 🎙 롱폼 제작 (헬마드식 해설 롱폼)
const refJobs = new Map();   // 레퍼런스 분석 작업: id -> {status: queued|running|done|failed, stage, error, kind}. 한 번에 하나씩 차례대로
function refNext() {
  if ([...refJobs.values()].some(J => J.status === 'running')) return;
  const next = [...refJobs.entries()].filter(([, J]) => J.status === 'queued').sort((a, b) => a[1].at - b[1].at)[0];
  if (!next) return;
  const [id, J] = next; J.status = 'running'; J.stage = '시작';
  const ctx = { log: l => { if (l) J.stage = String(l).trim().slice(0, 120); }, aborted: () => J.aborted, setChild: c => { J.child = c; }, aiEngine: engineOf() };
  analyzeRef(id, J.ch, ctx).then(() => { J.status = 'done'; }, e => { J.status = 'failed'; J.error = e instanceof StepError || e instanceof StopError ? e.message : '예상 못 한 오류: ' + e.message; if (!(e instanceof StepError || e instanceof StopError)) console.error(e); }).finally(refNext);
}
const readJsonSafe = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const getHL = id => { const J = HL.get(id); if (!J) throw new HttpError(404, '이 하이라이트 작업을 찾을 수 없어요.'); return J; };
const hlErr = e => { if (e instanceof StepError) throw new HttpError(400, e.message); throw e; };
const linkOrCopy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.rmSync(to, { force: true }); try { fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); } };
// 하이라이트 → 에피소드. 받아 둔 통영상을 그대로 붙이고(하드링크, 안 되면 복사) "소스 확인·영상 받기"는 끝난 걸로 해 둬요. 구간 자르기부터 이어서 하면 돼요.
function hlMake(J, body) {
  const s = J.s, v = HL.videoOf(J);
  if (!exists(v)) throw new HttpError(409, '원본 영상이 아직 없어요. 분석이 끝난 뒤에 눌러 주세요.');
  const mode = body.mode === 'merge' ? 'merge' : body.mode === 'each' ? 'each' : ''; if (!mode) throw new HttpError(400, 'mode 는 each 또는 merge 여야 해요.');
  if (!Array.isArray(body.picks) || !body.picks.length) throw new HttpError(400, '체크한 후보가 없어요.');
  if (body.picks.length > 40) throw new HttpError(400, '한 번에 40개까지만 만들 수 있어요.');
  const picks = body.picks.map((p, i) => {
    const a = Math.round(+p?.a), b = Math.round(+p?.b);
    if (!(a >= 0) || !(b > a)) throw new HttpError(400, `${i + 1}번째 구간이 이상해요. 끝이 시작보다 늦어야 해요.`);
    if (b - a > MAX_RANGE) throw new HttpError(400, `${i + 1}번째 구간이 ${MAX_RANGE}초를 넘어요 (${fmtTime(a)}-${fmtTime(b)}).`);
    if (s.duration && b > s.duration + 0.5) throw new HttpError(400, `${i + 1}번째 구간이 영상 길이(${fmtTime(s.duration)})를 넘어요.`);
    return { a, b, rank: Number.isInteger(p?.rank) && p.rank > 0 ? p.rank : i + 1 };
  });
  const channel = String(body.channel || 'yt-wrestling').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 40) || 'yt-wrestling';
  const isLocal = isLocalSource(s.url), shortTitle = sanitize(s.title, 30) || '하이라이트';
  const range = p => `${fmtTime(p.a)}-${fmtTime(p.b)}`;
  const groups = mode === 'each' ? picks.map(p => ({ title: `${s.title} 하이라이트 ${p.rank}`, name: `${shortTitle} 하이라이트 ${p.rank}`, ranges: [range(p)] }))
    : [{ title: `${s.title} 하이라이트 모음`, name: `${shortTitle} 하이라이트 모음`, ranges: [...picks].sort((x, y) => x.a - y.a).map(range) }];
  const made = [], warns = [];
  for (const g of groups) {
    const E = createEpisode({ title: g.title, url: s.url, ranges: g.ranges, channel, format: 'shorts' }, g.name);
    if (+body.target >= 10 && +body.target <= 180) E.s.target = Math.round(+body.target);   // 작업판에서 고른 쇼츠 길이
    const info = { url: s.url, local: isLocal, title: s.title, channel: s.channel || (isLocal ? '(내 파일)' : ''), duration: s.duration || null, id: s.videoId || path.basename(s.url), license: s.license || null, ranges: parseRanges(g.ranges) };
    if (!isLocal) {
      linkOrCopy(v, E.p('원본/full_1.mp4')); info.full = '원본/full_1.mp4';
      const sub = s.subFile && path.join(J.dir, s.subFile);
      if (sub && exists(sub)) { const rel = `원본/자막/${path.basename(sub)}`; fs.mkdirSync(E.p('원본/자막'), { recursive: true }); fs.copyFileSync(sub, E.p(rel)); info.subFile = rel; } else info.subFile = '';
    }
    fs.writeFileSync(E.p('소스.json'), JSON.stringify([info], null, 2));
    E.s.steps.research = { status: 'done' }; E.s.steps.download = { status: 'done' };
    save(E);
    const total = g.ranges.reduce((t, r) => { const [x, y] = r.split('-').map(z => z.split(':').reduce((a, n) => a * 60 + +n, 0)); return t + y - x; }, 0);
    if (total > 180 && !E.s.target) warns.push(`"${g.title}" 는 합치면 ${fmtTime(total)}라서 쇼츠 한도(3분)를 넘어요. 컷 편집에서 줄여 주세요.`);
    made.push({ ep: E.s.ep, title: g.title, ranges: g.ranges });
  }
  return { ok: true, mode, episodes: made, warnings: warns };
}
const hlStart = async body => {
  try {
    if (body.episode) {
      const E = getEp(body.episode), info = readJsonSafe(E.p('소스.json')), si = Number.isInteger(body.source) ? body.source : 0, s = info?.[si];
      if (!s) throw new HttpError(400, '이 에피소드는 소스 확인과 영상 받기가 먼저예요.');
      const local = s.local ? localPath(s.url) : (s.full && exists(E.p(s.full)) ? E.p(s.full) : '');
      if (!local || !exists(local)) throw new HttpError(400, '이 에피소드는 영상을 아직 못 받았어요. 영상 받기를 먼저 해 주세요.');
      const J = await HL.start({ local, info: { url: s.url, title: s.local ? E.s.title : s.title, id: s.id, duration: s.duration, channel: s.channel, license: s.license }, count: body.count, len: body.len, fromEpisode: E.s.ep });
      const sub = !s.local && s.subFile && E.p(s.subFile);
      if (sub && exists(sub) && !J.s.subFile) { const rel = `원본/자막/${path.basename(sub)}`; fs.mkdirSync(path.join(J.dir, '원본/자막'), { recursive: true }); fs.copyFileSync(sub, path.join(J.dir, rel)); J.s.subFile = rel; }
      return J;
    }
    return await HL.start({ url: body.url, count: body.count, len: body.len });
  } catch (e) { hlErr(e); }
};
// /hl/<id>, /hl/<id>/make|stop|pick
const HL_RESERVED = new Set(['start', 'list']);
const hlDynamic = async (method, url, body) => {
  const m = /^\/hl\/([^/]+)(?:\/(make|stop|pick))?$/.exec(url.pathname); if (!m) return null;
  let id; try { id = decodeURIComponent(m[1]); } catch { throw new HttpError(400, '주소가 이상해요.'); }
  if (HL_RESERVED.has(id)) return null;
  const J = getHL(id), act = m[2] || '';
  if (!act && method === 'GET') return { json: HL.detail(J) };
  if (act === 'make' && method === 'POST') return { json: hlMake(J, body) };
  if (act === 'stop' && method === 'POST') { HL.stop(J); return { json: { ok: true } }; }
  if (act === 'pick' && method === 'POST') { try { HL.repick(J, body); } catch (e) { hlErr(e); } return { json: { ok: true } }; }
  return null;
};

const imgWrap = fn => a => { try { return fn(a); } catch (e) { if (e instanceof ImgError) throw new HttpError(e.code || 400, e.message); throw e; } };
// ---------- 휴지통 ----------
const trashRoot = () => process.env.FIELDNOTE_TRASH_DIR || path.join(os.homedir(), '.Trash');
const tsNow = () => { const d = new Date(), p2 = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`; };
// src 폴더를 parent/name 으로 옮겨요 (이름이 있으면 -2, -3). 다른 디스크면 복사한 뒤 지워요. 옮긴 곳을 돌려줘요.
function moveToTrash(src, parent, name) {
  fs.mkdirSync(parent, { recursive: true });
  let dest = path.join(parent, name), n = 1;
  while (exists(dest)) dest = path.join(parent, `${name}-${++n}`);
  try { fs.renameSync(src, dest); }
  catch (e) {
    // 바탕화면이 iCloud 로 동기화되면 내용은 iCloud 에만 있고 이름만 남은 파일이 생겨요. 자동 실행(launchd)으로 켜진 실행기는 그걸 못 내려받아 옮기기·복사가 모두 막혀요 (EDEADLK). 맥의 휴지통 명령은 돼요
    if (!process.env.FIELDNOTE_TRASH_DIR && exists('/usr/bin/trash')) { spawnSync('/usr/bin/trash', [src], { timeout: 60000 }); if (!exists(src)) return path.join(parent, path.basename(src)); }
    try { fs.cpSync(src, dest, { recursive: true }); fs.rmSync(src, { recursive: true, force: true }); }
    catch (e2) { try { fs.rmSync(dest, { recursive: true, force: true }); } catch {} throw new HttpError(500, '휴지통으로 옮기지 못했어요: ' + e2.message); }
  }
  return dest;
}
// ---------- 견본 작업 (한 번에 하나) ----------
let pvJob = null;   // { key, ctrl, promise }
async function previewRun(E, spec) {
  let plan;
  try { plan = await previewPlan(E, spec); } catch (e) { if (e instanceof StepError) throw new HttpError(400, e.message); throw e; }
  if (exists(E.p(plan.rel))) return { ok: true, path: plan.rel, cached: true };
  const key = E.s.ep + '|' + plan.rel;
  if (pvJob && pvJob.key === key) return pvJob.promise;   // 같은 견본을 이미 만드는 중이면 그걸 기다려요
  if (pvJob) { pvJob.ctrl.aborted = true; try { pvJob.ctrl.child?.kill('SIGTERM'); } catch {} }   // 새 요청이 오면 옛 견본은 멈춰요
  const ctrl = { aborted: false, child: null }, job = { key, ctrl, promise: null };
  job.promise = (async () => {
    try { await renderPreview(E, plan, { aborted: () => ctrl.aborted, setChild: c => { ctrl.child = c; } }); return { ok: true, path: plan.rel }; }
    catch (e) {
      if (e instanceof StopError) throw new HttpError(409, '새 견본 요청이 와서 이 견본은 멈췄어요.');
      if (e instanceof StepError) throw new HttpError(422, e.message);
      throw e;
    } finally { if (pvJob === job) pvJob = null; }
  })();
  pvJob = job;
  return job.promise;
}

const topCache = new Map(), linkCache = new Map();
let planBusy = false;   // POST /plan 은 한 번에 하나씩
// 지금 도는 일 (업데이트·다시 켜기 전에 확인): 에피소드 단계뿐 아니라 Claude 가 따로 도는 일(카피·장면 추천, 기획, 주제 발굴, 레퍼런스 분석)과 그림·플레이리스트까지.
// 예전엔 에피소드 단계·하이라이트·레퍼런스만 봐서, 업데이트가 돌던 카피 추천을 끊었어요.
let closing = false;   // 곧 꺼졌다 켜져요: 그 0.3초 사이의 새 부탁은 받지 않아요 (받으면 시작하자마자 끊겨요)
function busyList() {
  const out = [], n = t => out.push(t);
  for (const E of episodes.values()) {
    const name = `"${String(E.s.title || E.s.ep).slice(0, 24)}"`;
    if (E.running) n(`${name} ${E.running} 단계`);
    if (E.thumbIdeasBusy) n(`${name} 썸네일 카피 추천`);
    if (E.thumbScenesBusy) n(`${name} 썸네일 장면 추천`);
    if (voRunning(E.s.ep)) n(`${name} 목소리 만들기`);
  }
  if (HL.anyRunning()) n('하이라이트 찾기');
  if ([...refJobs.values()].some(J => J.status === 'running' || J.status === 'queued')) n('레퍼런스 분석');
  if (planBusy) n('인스타 기획');
  if (themeBusy) n('주제 발굴');
  try { if (PL.anyRunning && PL.anyRunning()) n('플레이리스트 작업'); } catch {}
  try { if (FXV.anyRunning()) n('효과 입히기'); } catch {}
  try { if (LF.anyRunning()) n('롱폼 제작'); } catch {}
  try { if (SR.anyRunning()) n('롱폼 시리즈 기획'); } catch {}
  try { if (listJobs().some(j => j.status === 'running' || j.status === 'queued')) n('인스타 그림 그리기'); } catch {}
  if (clonePreparing()) n('목소리 준비');
  return out;
}
const busyErr = (what, list) => new HttpError(409, `지금 ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` 외 ${list.length - 3}개` : ''} 이(가) 돌고 있어요. 끝난 뒤에 ${what} 주세요.`);
// ---------- 대본 → 목소리 (api 141, 내 목소리 복제 142) ----------
const voJobs = new Map();   // 에피소드 이름 → { running, done, total, error, cur, ctrl }
const voRunning = ep => !!voJobs.get(ep)?.running;
const voRead = (E, f) => { try { return JSON.parse(fs.readFileSync(E.p(f), 'utf8')); } catch { return null; } };
// 지금 설정으로 읽을 줄 + 만들어 둔 소리가 맞는지
const voSettings = (E, body) => voiceSettings(E.s.voice, body, readSamples(HOME_ROOT));
function voState(E, v = voSettings(E)) {
  const sub = voRead(E, '편집/AI자막.json'), fin = voRead(E, '편집/AI완성.json');
  const lines = sub ? voiceLines(sub, fin, v).map(l => { const x = v.lines[l.k], has = !!x && exists(E.p(x.f)); return { ...l, ...(has ? { f: x.f, dur: x.dur, seed: x.seed } : {}), ok: has && x.hash === l.hash, long: has && x.hash === l.hash && x.dur > l.e - l.s + 0.3 }; }) : [];
  return { v, sub, fin, lines };
}
async function voRun(name, todo, job, reseed, force) {
  const ctx = { aborted: () => job.ctrl.aborted, setChild: c => { job.ctrl.child = c; }, log: m => { job.msg = String(m); } };
  const ep = () => { const E = episodes.get(name); if (!E) throw new Error('에피소드가 없어졌어요.'); return E; };   // 오래 걸리는 동안 바뀌었을 수 있어요
  const put = (x, dur) => { const E = ep(); E.s.voice.lines[x.l.k] = { f: x.f, dur, hash: x.l.hash, seed: x.seed, ...(x.own ? { own: true } : {}) }; save(E); job.done++; };
  try {
    const clone = [];   // 내 목소리 줄은 모아서 모델을 한 번만 올려요
    for (const l of todo) {
      if (job.ctrl.aborted) break;
      const E = ep(), v = E.s.voice, old = v.lines[l.k], spec = lineSpec(v, l), mine = spec.engine === 'clone';
      const own = mine && (reseed || !!old?.own), seed = !mine ? v.seed : reseed ? crypto.randomInt(1, 2147483647) : own ? old.seed : v.seed;
      const x = { l, spec, own, seed, f: `편집/목소리/${l.k}_${l.hash}${mine ? '_' + seed : ''}.wav` };
      job.cur = l.text;
      let dur = 0;
      if (!force && exists(E.p(x.f))) dur = (await probe(E.p(x.f), ctx)).duration || 0;
      if (dur >= 0.3) put(x, dur);
      else if (mine) clone.push(x);
      else put(x, (await tts({ ...spec, text: l.text, out: E.p(x.f) }, ctx)).dur);
    }
    if (clone.length && !job.ctrl.aborted) {
      const E = ep(), samples = readSamples(HOME_ROOT);   // 줄마다 한국어·영어 녹음을 골라요 (모델은 한 번만)
      job.cur = clone[0].l.text;
      await cloneBatch({ model: clone[0].spec.model, items: clone.map(x => ({ text: x.l.text, seed: x.seed, out: E.p(x.f), sample: pickSample(samples, x.l.text) })) }, ctx,
        (i, r) => { job.msg = ''; put(clone[i], r.dur); job.cur = clone[i + 1]?.l.text || ''; });
    }
  } catch (e) { job.error = e.message || String(e); }
  finally { job.running = false; job.cur = ''; job.msg = ''; }
}

const routes = {
  'GET /vo/status': () => ({ json: { ok: true, ...voiceStatus(HOME_ROOT) } }),
  'GET /vo/sample': () => {
    const { ko, en } = readSamples(HOME_ROOT), pub = x => x ? { text: x.text, dur: x.dur, at: x.at } : null;
    return { json: { ok: !!(ko || en), ko: pub(ko), en: pub(en) } };
  },
  'POST /vo/prepare': ({ body }) => { prepareClone(body.model); return { json: { ok: true } }; },
  'GET /vo/ep': ({ q }) => {
    const E = getEp(q.get('ep')), { v, sub, lines } = voState(E), { lines: _, on, ...settings } = v, J = voJobs.get(E.s.ep);
    return { json: { ok: true, ready: !!sub && exists(E.p('편집/AI완성.json')), settings, on, lines,
      job: J ? { running: J.running, done: J.done, total: J.total, error: J.error, cur: J.cur, msg: J.msg } : { running: false, done: 0, total: 0, error: '', cur: '', msg: '' },
      humanized: Array.isArray(sub?.humanized) ? sub.humanized : [] } };
  },
  'POST /vo/make': ({ body }) => {
    const E = getEp(body.ep); if (voRunning(E.s.ep)) throw new HttpError(409, '목소리를 만드는 중이에요.');
    const prev = voSettings(E), v = voSettings(E, body);
    if (v.seed !== prev.seed) v.lines = Object.fromEntries(Object.entries(v.lines).map(([k, x]) => [k, { ...x, own: false }]));
    const { sub, lines } = voState(E, v);
    if (!sub) throw new HttpError(409, '자막을 먼저 넣어 주세요.');
    if (!lines.length) throw new HttpError(400, '읽을 줄이 없어요.');
    const only = Array.isArray(body.only) ? body.only.map(String) : null;
    const todo = lines.filter(l => only ? only.includes(l.k) : !l.ok);
    if (v.engine === 'clone' && !pickSample(readSamples(HOME_ROOT), '') && todo.some(l => l.kind !== 'sp')) throw new HttpError(400, '먼저 내 목소리를 녹음해 저장해 주세요.');
    E.s.voice = v; save(E);
    const job = { running: true, done: 0, total: todo.length, error: '', cur: '', msg: '', ctrl: { aborted: false, child: null } };
    voJobs.set(E.s.ep, job);
    voRun(E.s.ep, todo, job, !!body.reseed && !!only, !!only);
    return { json: { ok: true, total: todo.length } };
  },
  'POST /vo/apply': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    if (voRunning(E.s.ep)) throw new HttpError(409, '목소리를 만드는 중이에요.');
    const v = voSettings(E, body.duck === undefined ? {} : { duck: body.duck }), { sub, fin, lines } = voState(E, v);
    if (!sub || !fin || !E.s.steps.aisubs || E.s.steps.aisubs.status === 'todo') throw new HttpError(409, '자막 넣기를 먼저 해 주세요.');
    v.on = !!body.on;
    if (v.on && (!lines.length || lines.some(l => !l.ok))) throw new HttpError(409, '아직 안 만든 줄이 있어요. "목소리 만들기"를 먼저 눌러 주세요.');
    E.s.voice = v; E.s.voiceOnly = true; E.s.marksOnly = false;
    const ids = ['aisubs'];
    if (E.s.steps.aibrand?.status === 'done') { ids.push('aibrand'); E.s.brandReuse = true; }   // 인트로·아웃트로도 다시 붙여요
    save(E); launch(E, ids, false);
    return { json: { ok: true, steps: ids } };
  },
  'GET /ai/engines': async ({ q }) => ({ json: await engineStatus(q.get('refresh') === '1') }),
  'POST /ai/fallback': async ({ body }) => { setFallback(body.on !== false); return { json: await engineStatus() }; },
  // 이 영상만 다른 AI 로 (작업 카드의 AI 이름표). engine '' = 위에서 고른 AI 를 따르기. 하던·기다리던 AI 일은 바로 옮기고, 영상을 그리는 중이면 다음 AI 일부터
  'POST /ai/move': ({ body }) => {
    const E = getEp(body.ep), id = String(body.engine || ''); if (id && !Object.hasOwn(ENGINE_NAMES, id)) throw new HttpError(400, 'AI를 선택해 주세요.');
    E.s.aiPick = id; save(E); setTimeout(() => { keepTick(); AUTO.tick(); }, 50);   // 한도를 기다리던 영상이면 고른 AI 로 바로 이어서
    const to = id || engineOf(), a = E.running && E.ai; let moved = '';
    if (E.stepCtx) E.stepCtx.aiEngine = to;   // 준비 중이거나 그리는 중이면 이 단계의 다음 AI 일부터
    if (a && a.ctx) {
      if (a.engine !== to && (a.state === 'run' || a.state === 'wait')) { moved = moveAi(a.ctx, to); if (moved === 'run') killChild(E); }
      else a.ctx.aiEngine = to;
    }
    return { json: { ok: true, engine: to, moved } };
  },
  'POST /ai/engine': async ({ body }) => {
    // 돌고 있는 작업이 있어도 바꿔요: 작업마다 시작할 때 엔진을 붙여 둬서, 돌던 건 그 엔진으로 끝까지 가고 새로 시작하는 작업부터 새 엔진
    try { selectEngine(body.engine); } catch (e) { throw new HttpError(400, e.message); }
    return { json: { ...(await engineStatus()), running: busyList() } };
  },
  'GET /img/styles': imgWrap(() => ({ json: { styles: listStyles() } })),
  'POST /img/styles': imgWrap(({ body }) => ({ json: { ok: true, style: saveStyle(body) } })),
  'POST /img/generate': imgWrap(({ body }) => ({ json: { ok: true, job: enqueue(body) } })),
  'GET /img/jobs': ({ q }) => ({ json: { jobs: listJobs(q.get('projectId') || '') } }),
  'POST /img/cancel': imgWrap(({ body }) => ({ json: { ok: true, job: cancelJob(body.id) } })),
  // 레퍼런스 쇼츠 분석: 한 번에 하나. 끝나면 ~/Desktop/유투브/레퍼런스/<id>/analysis-<kind>.json
  'POST /ref/analyze': ({ body }) => {
    const id = String(body.id || ''), ch = String(body.channel || 'yt-wrestling');
    if (!/^[\w-]{11}$/.test(id)) throw new HttpError(400, '쇼츠 ID 가 이상해요.');
    const cur = refJobs.get(id);
    if (cur && (cur.status === 'running' || cur.status === 'queued')) return { json: { ok: true, status: cur.status } };
    const J = { status: 'queued', stage: '차례를 기다려요', error: '', kind: refKind(ch), ch, aborted: false, child: null, at: Date.now() };
    refJobs.set(id, J); refNext();
    return { json: { ok: true, status: J.status } };
  },
  'GET /ref/status': ({ q }) => {
    const kind = refKind(String(q.get('channel') || 'yt-wrestling')), out = {};
    for (const id of String(q.get('ids') || '').split(',').filter(x => /^[\w-]{11}$/.test(x)).slice(0, 60)) {
      const J = refJobs.get(id), a = readRefAnalysis(id, kind);
      out[id] = J && (J.status === 'running' || J.status === 'queued') ? { status: J.status, stage: J.stage } : a ? { status: 'done', name: a.name, desc: a.desc, slow: refSlow(a), base: (a.style && a.style.base) || '' } : J && J.status === 'failed' && J.kind === kind ? { status: 'failed', error: J.error } : { status: 'none' };
      out[id].views = refViews(id);
    }
    return { json: { refs: out } };
  },
  'GET /hl/list': () => ({ json: { jobs: HL.list(), dir: HL.dir, limits: { lenMin: LEN_MIN, lenMax: LEN_MAX } } }),
  'POST /hl/start': async ({ body }) => { const J = await hlStart(body); return { json: { ok: true, id: J.id } }; },
  // 하이라이트 '지난 작업' 초기화: 돌고 있으면 멈추고, 작업 폴더를 전부 휴지통 '하이라이트 초기화 <시각>' 한 폴더로. 에피소드는 그대로
  'POST /hl/reset': async () => {
    for (const J of HL.jobs.values()) if (J.running) HL.stop(J);
    for (let i = 0; i < 50 && HL.anyRunning(); i++) await new Promise(r => setTimeout(r, 100));
    if (HL.anyRunning()) throw new HttpError(409, '아직 멈추는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
    const dest = path.join(trashRoot(), `하이라이트 초기화 ${tsNow()}`);
    let n = 0;
    try { n = HL.resetAll((dir, name) => { if (exists(dir)) moveToTrash(dir, dest, name); }); }
    catch (e) { if (e instanceof StepError) throw new HttpError(409, e.message); throw e; }
    return { json: { ok: true, trashed: exists(dest) ? dest : '', highlights: n } };
  },
  'GET /': () => ({ text: '실행기가 켜져 있어요.' }),
  // 레퍼런스 탭: 채널 링크의 대표 영상(최근 쇼츠 50개 중 조회수 1위). 한 번 찾으면 기억해요.
  'GET /yt/top': async ({ q }) => {
    let u = String(q.get('url') || '').trim();
    if (!/^https:\/\/(www\.|m\.)?youtube\.com\/(@[^/?#]+|channel\/[^/?#]+|c\/[^/?#]+|user\/[^/?#]+)/i.test(u)) throw new HttpError(400, '유튜브 채널 주소가 아니에요.');
    u = u.replace(/[?#].*$/, '').replace(/\/(shorts|videos|featured|streams)\/?$/i, '').replace(/\/$/, '');
    if (topCache.has(u)) return { json: topCache.get(u) };
    const pick = async tab => {
      let r; try { r = await run(YTDLP, ['--flat-playlist', '-I', '1:50', '--no-warnings', '--print', '%(id)s\t%(view_count)s\t%(title)s', `${u}/${tab}`]); } catch { return null; }
      const rows = r.out.split('\n').map(l => l.split('\t')).filter(x => /^[\w-]{11}$/.test(x[0] || '')).map(([id, v, ...t]) => ({ videoId: id, views: +v || 0, title: t.join('\t') }));
      return rows.sort((a, b) => b.views - a.views)[0] || null;
    };
    const best = (await pick('shorts')) || (await pick('videos'));
    if (!best) throw new HttpError(404, '이 채널에서 영상을 찾지 못했어요.');
    const out = { ok: true, ...best }; topCache.set(u, out); return { json: out };
  },
  'GET /health': () => { let disk = ''; try { disk = fs.readFileSync(path.join(HERE, 'version.txt'), 'utf8').trim(); } catch {}
    return { json: { ok: true, api: API_LEVEL, engine: engineOf(), version: VERSION, disk, auto: !!process.env.XPC_SERVICE_NAME && process.env.XPC_SERVICE_NAME.includes('digitalstudio'), ffmpeg: exists(FFMPEG), data: DATA, ai: !!process.env.ANTHROPIC_API_KEY } }; },
  // 실행기 다시 켜기: 새 파일을 받은 뒤 사이트 버튼으로. 자동실행(launchd KeepAlive)이 곧바로 새 버전으로 다시 켜요.
  // 사이트의 '실행기 업데이트': GitHub main 의 runner 파일을 받아 문법 검사 후 바꾸고 다시 켜요 (자동실행이면 launchd 가 새 버전으로 다시 띄워요)
  'POST /update': async () => {
    { const b = busyList(); if (b.length) throw busyErr('업데이트해', b); }
    if (typeof fetch !== 'function') throw new HttpError(500, '이 맥의 node 가 너무 예전 버전이라 업데이트를 못 받아요.');
    const REPO = 'DigitalDanie1/digitalstudio', get = async (u, json) => { const r = await fetch(u, { headers: { 'User-Agent': 'fieldnote-runner' } }); if (!r.ok) throw new HttpError(502, `GitHub 에서 못 받았어요 (${r.status}): ${u.split('/').slice(-2).join('/')}`); return json ? r.json() : r.text(); };
    const sha = String((await get(`https://api.github.com/repos/${REPO}/commits/main`, true)).sha || '');
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new HttpError(502, 'GitHub 최신 버전을 못 읽었어요.');
    const to = sha.slice(0, 7), auto = !!process.env.XPC_SERVICE_NAME && process.env.XPC_SERVICE_NAME.includes('digitalstudio');
    const FILES = ['engines.mjs', 'engine-quota.mjs', 'server.mjs', 'steps.mjs', 'ai.mjs', 'plan.mjs', 'longform.mjs', 'series.mjs', 'util.mjs', 'images.mjs', 'highlights.mjs', 'playlist.mjs', 'voice.mjs', 'moves.mjs', 'mots.mjs', 'auto.mjs', 'keep.mjs', 'picfind.mjs', 'remix.mjs', 'beast.mjs', 'beast-sound.mjs', 'neon.mjs', 'why.mjs', 'effects.mjs', 'clone_tts.py', 'whisper.mjs', 'styles.json', 'README.md', '실행기 켜기.command', '자동실행 켜기.command', '자동실행 끄기.command', '유튜브 로그인 연결.command'];
    let files = FILES;
    // 받을 파일 목록은 새 server.mjs 의 것을 따라요: 새 버전에 새 파일이 생겨도 같이 받아요 (예전엔 이 목록만 써서 plan.mjs 가 빠지고 실행기가 안 켜졌어요)
    const newSrv = await get(`https://raw.githubusercontent.com/${REPO}/${sha}/runner/server.mjs`);
    const fm = /(?:const|let) FILES = (\[[^\]\n]*\]);/.exec(newSrv);
    if (fm) { try { const arr = JSON.parse(fm[1].replace(/'/g, '"')); if (Array.isArray(arr) && arr.includes('server.mjs') && arr.every(f => typeof f === 'string' && f && !/[\\/]|^\./.test(f))) files = [...new Set(arr)]; } catch {} }
    if (to === VERSION && files.every(f => exists(path.join(HERE, f)))) return { json: { ok: true, same: true, version: VERSION } };   // 빠진 파일이 있으면 같은 버전이어도 다시 받아요
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldnote-update-'));
    try {
      for (const f of files) {
        fs.writeFileSync(path.join(tmp, f), f === 'server.mjs' ? newSrv : await get(`https://raw.githubusercontent.com/${REPO}/${sha}/runner/${encodeURIComponent(f)}`));
        if (f.endsWith('.mjs')) { const c = spawnSync(process.execPath, ['--check', path.join(tmp, f)], { encoding: 'utf8' }); if (c.status !== 0) throw new HttpError(500, `${f} 검사에서 걸렸어요. 업데이트를 멈췄어요: ${lastLines(c.stderr || '')}`); }
      }
      // 바꾸기 전에: 새 파일들이 가져오는(import './x.mjs') 파일이 모두 받은 목록에 있는지. 하나라도 없으면 지금 실행기를 그대로 둬요
      for (const f of files.filter(x => x.endsWith('.mjs'))) {
        const src = fs.readFileSync(path.join(tmp, f), 'utf8');
        for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"]\.\/([^'"]+)['"]/gm)) if (!files.includes(m[1])) throw new HttpError(500, `새 버전의 ${f} 가 ${m[1]} 를 쓰는데 받을 목록에 없어요. 업데이트를 멈췄어요 (실행기는 그대로예요).`);
      }
      { const b = busyList(); if (b.length) throw busyErr('업데이트해', b); }   // 받는 몇 초 사이에 누른 일이 있으면 끊지 않고 다음 번에 바꿔요 (예전엔 처음 한 번만 봐서, 막 누른 '마지막 점검'이 끊겼어요)
      closing = auto;
      for (const f of files) { fs.copyFileSync(path.join(tmp, f), path.join(HERE, f)); if (f.endsWith('.command')) fs.chmodSync(path.join(HERE, f), 0o755); }
      fs.writeFileSync(path.join(HERE, 'version.txt'), to + '\n');
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`실행기 업데이트: ${VERSION} -> ${to}`);
    if (auto) setTimeout(bye, 300);
    return { json: { ok: true, from: VERSION, to, restarting: auto } };
  },
  // 인스타 기획 (그림툰·영상): 사이트가 만든 부탁 글을 Claude 로 돌려 JSON 답만 돌려줘요 (30초~2분). 한 번에 하나씩
  'POST /plan': async ({ body: b }) => {
    if (planBusy) throw new HttpError(409, '기획을 이미 만드는 중이에요. 끝난 뒤에 다시 눌러 주세요.');
    planBusy = true;
    try { return { json: { ok: true, ...(await planAsk(String(b.kind || ''), String(b.prompt || ''), { log: m => console.log('[plan]', m) })) } }; }
    catch (e) { throw new HttpError(e instanceof StepError ? 400 : 500, e.message || String(e)); }
    finally { planBusy = false; }
  },
  'POST /thumbscenes': async ({ body }) => {
    const E = getEp(body.ep);
    if (E.thumbScenesBusy) throw new HttpError(409, `강렬한 장면을 이미 찾는 중이에요 (${Math.max(1, Math.round((Date.now() - E.thumbScenesBusy) / 60000))}분째 · 보통 2~5분). 끝나면 후보가 저절로 떠요.`);
    if (E.running === 'aicut') throw new HttpError(409, '1차 컷을 만드는 중이에요. 끝난 뒤에 눌러 주세요.');
    E.thumbScenesBusy = Date.now();
    try { const r = await thumbSceneIdeas(E, { log: m => console.log('[thumbscenes]', m) }); E.s.thumbScenes = r; save(E); return { json: r }; }
    catch (e) { throw new HttpError(400, e.message || String(e)); }
    finally { E.thumbScenesBusy = false; }
  },
  'POST /thumbframe': async ({ body }) => {
    const E = getEp(body.ep);   // 그 시각 장면 사진 한 장만 뽑아요: 추천·다른 단계가 돌아도 돼요
    try { return { json: await thumbSceneFrame(E, body.scene) }; }
    catch (e) { throw new HttpError(400, e.message || String(e)); }
  },
  'POST /thumbcopy': async ({ body: b }) => {   // 썸네일 카피 추천 (Claude · 1~3분). 에피소드 단계가 돌고 있으면 안 해요
    const E = getEp(b.ep); mustIdle(E);
    if (E.thumbIdeasBusy) throw new HttpError(409, '카피 추천을 이미 뽑는 중이에요.');
    E.thumbIdeasBusy = true;
    try { const r = await thumbCopyIdeas(E, { log: m => console.log('[thumbcopy]', m) }, { lang: ['ko', 'en', 'both'].includes(b.lang) ? b.lang : 'both', note: String(b.note || '').slice(0, 300) }); E.s.thumbIdeas = { ...r, at: Date.now() }; save(E); return { json: r }; }
    catch (e) { throw new HttpError(500, e.message || String(e)); }
    finally { E.thumbIdeasBusy = false; }
  },
  // AI 주제 발굴: 테마별 소스 링크에서 영상 목록을 모으고 Claude 가 테마에 맞는 영상을 골라 주제로 (1~3분)
  'POST /themes/pick': async ({ body: b }) => {
    const S = (v, n) => String(v || '').slice(0, n), links = (Array.isArray(b.links) ? b.links : []).map(u => S(u, 300).trim()).filter(u => /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(u)).slice(0, 10);
    if (!links.length) throw new HttpError(400, '유튜브 채널·영상·재생목록 링크를 한 줄에 하나씩 넣어 주세요.');
    if (themeBusy) throw new HttpError(409, '다른 테마의 주제를 뽑는 중이에요. 끝난 뒤에 다시 눌러 주세요.');
    themeBusy = true;
    try {
      const r = await pickThemeTopics({ channelName: S(b.channelName, 60), persona: S(b.persona, 1500), theme: S(b.theme, 80), note: S(b.note, 1500), format: b.format === 'long' ? 'long' : 'shorts', links,
        count: Math.max(1, Math.min(10, +b.count || 5)), existing: (Array.isArray(b.existing) ? b.existing : []).map(t => S(t, 200)).slice(0, 200), used: (Array.isArray(b.used) ? b.used : []).map(t => S(t, 11)) },
        { log: l => console.log('[주제 뽑기] ' + l), aborted: () => false, setChild: () => {}, onTime: () => {}, stepId: 'themes' });
      return { json: { ok: true, ...r } };
    } catch (e) { if (e instanceof StepError) throw new HttpError(422, e.message); throw e; }
    finally { themeBusy = false; }
  },
  'POST /whisper/prep': () => {   // Whisper 미리 설치 (패키지 + 모델 약 1GB). 상태는 GET /whisper
    if (WH.state !== 'running') { WH.state = 'running'; WH.log = []; prepWhisper({ log: l => { WH.log.push(l); WH.log = WH.log.slice(-20); }, aborted: () => false, setChild: () => {}, onTime: () => {} }).then(() => { WH.state = 'done'; }, e => { WH.state = 'error'; WH.log.push(e.message); }); }
    return { json: { ok: true, state: WH.state } };
  },
  'GET /whisper': () => ({ json: { state: WH.state, log: WH.log } }),
  'POST /restart': () => {
    { const b = busyList(); if (b.length) throw busyErr('다시 켜', b); }
    closing = true; setTimeout(bye, 300); return { json: { ok: true } };
  },
  'GET /linkinfo': async ({ q }) => {   // 원본 링크 칸: 인스타 릴스 제목 미리 보기 (유튜브는 작업판이 oEmbed 로 직접 읽어요)
    const u = String(q.get('url') || '').trim().slice(0, 300); if (!isInsta(u) || !/\/(p|reels?|tv)\/[\w-]{5,}/.test(u)) throw new HttpError(400, '인스타 게시물·릴스 주소가 아니에요.');
    if (linkCache.has(u)) return { json: linkCache.get(u) };
    let r; try { r = await run(YTDLP, ['-O', '%(.{id,title,channel,uploader,duration,width,height,description})j', '--no-playlist', '--no-warnings', u], { log() {}, aborted: () => false, setChild() {} }); }
    catch (e) { throw new HttpError(502, 'yt-dlp 가 이 게시물을 못 읽었어요: ' + String(lastLines(e.err) || e.message).slice(0, 200)); }
    let j; try { j = JSON.parse(r.out.split('\n').filter(Boolean)[0]); } catch { throw new HttpError(502, 'yt-dlp 응답을 읽지 못했어요.'); }
    const out = { id: j.id, title: linkTitle(j), author: j.uploader || j.channel || '', handle: j.channel || '', duration: j.duration ?? null, vertical: +j.height > +j.width };
    linkCache.set(u, out); if (linkCache.size > 50) linkCache.delete(linkCache.keys().next().value);
    return { json: out };
  },
  'POST /thumbimg/clear': ({ body }) => {   // 내 썸네일 이미지 빼기 (다음 썸네일부터 다시 영상 장면)
    const E = getEp(body.ep); if (E.running === 'aithumb') throw new HttpError(409, '썸네일을 만드는 중이에요.');
    fs.rmSync(E.p(THUMB_IMG), { force: true }); E.s.thumbImgInfo = null; if (E.s.thumbText) E.s.thumbText.img = false; save(E);
    return { json: { ok: true } };
  },
  'POST /capview': ({ body }) => { const E = getEp(body.ep); try { return { json: talkView(E, capEdits(body.caps), body.darkSec) }; } catch (e) { throw new HttpError(409, e.message || String(e)); } },   // 고치는 대사 실시간 미리보기 (api 187)
  'GET /marks': async ({ q }) => { const E = getEp(q.get('ep')); try { return { json: { ...(await marksOf(E)), grays: E.s.grays || [] } }; } catch (e) { throw new HttpError(409, e.message || String(e)); } },
  'GET /subclean': async ({ q }) => { const E = getEp(q.get('ep')); try { return { json: { ok: true, ...(await subCleanMeta(E)) } }; } catch (e) { throw new HttpError(409, e.message || String(e)); } },
  'POST /subclean/detect': async ({ body }) => {
    const E = getEp(body.ep);
    const ctx = { log: l => console.log('[subclean]', l), aborted: () => false, setChild: () => {}, stepId: 'subclean', aiEngine: engineOf() };
    try { return { json: { ok: true, ...(await detectSubClean(E, ctx, { strict: !!body.strict, ai: !!body.ai })) } }; }
    catch (e) { throw new HttpError(e instanceof StepError ? 409 : 500, e.message || String(e)); }
  },
  // 예상 동작 멈춤 (api 155): 목록 · 쓸 만한 순간 찾기 · 한 순간 재기 · 미리보기. 모두 맥에서 해요 (무료)
  'GET /mots': ({ q }) => { const E = getEp(q.get('ep')); try { return { json: motsView(E) }; } catch (e) { throw new HttpError(409, e.message || String(e)); } },
  'GET /moves': ({ q }) => { const E = getEp(q.get('ep')); return moveWrap(() => { const v = moveEnv(E); return { moves: movesClean(E.s.moves, v.d, v.t0), dur: v.d, t0: v.t0, vy: v.L.vy, vh: v.L.vh, base: path.relative(E.p(''), v.base) }; }); },
  'POST /moves/find': ({ body }) => { const E = getEp(body.ep); return moveWrap(async () => { const v = moveEnv(E); return { moves: (await findMoments(v.base, v.L, v.d, v.cuts, moveDir(E), MOVE_CTX, { t0: v.t0 })).map(m => ({ ...m, pic: moveRel(m.t) })) }; }, true); },
  'POST /moves/look': ({ body }) => { const E = getEp(body.ep); return moveWrap(async () => { const v = moveEnv(E), t = Math.round(Math.min(v.d - 0.35, Math.max(v.t0, +body.t || 0)) * 100) / 100, c = v.cuts.find(c => t >= c[0] && t < c[1]), dir = moveDir(E);
    const pts = Array.isArray(body.pts) ? body.pts.slice(0, 2).filter(p => Array.isArray(p) && p.every(n => Number.isFinite(+n))).map(p => [+p[0], +p[1]]) : null;
    return { t, pic: moveRel(t), ...(await lookMoment(v.base, v.L, t, path.join(dir, path.basename(moveRel(t))), MOVE_CTX, { pts, until: c ? c[1] : v.d })) }; }, true); },
  'POST /moves/preview': ({ body }) => { const E = getEp(body.ep); return moveWrap(async () => { const v = moveEnv(E), m = movesClean([body.move], v.d, v.t0)[0]; if (!m) throw new Error('칠할 선수가 없어요.');
    const rel = '편집/예상동작/미리보기.mp4'; moveDir(E); await drawMove(m, { base: v.base, L: v.L, subs: v.subs, out: E.p(rel) }, MOVE_CTX); return { path: rel, at: Date.now() }; }, true); },
  'GET /markframe': async ({ q }) => { const E = getEp(q.get('ep')); try { return { json: { path: await markFrame(E, +q.get('t') || 0) } }; } catch (e) { throw new HttpError(409, e.message || String(e)); } },
  'GET /segs': ({ q }) => { const E = getEp(q.get('ep')); try { return { json: aiSegs(E) }; } catch (e) { throw new HttpError(409, '1차 컷을 먼저 만들어 주세요.'); } },
  'GET /status': () => { pruneGone(); return { json: { looks: LOOK_CHOICES, fxPacks: FX_PACKS, deleted: goneList(), auto: AUTO.view(), ai: { selected: engineOf(), fallback: fallbackOn(), lanes: aiQueueState() }, episodes: [...episodes.values()].sort((a, b) => b.s.created - a.s.created).map(view) } }; },
  'GET /episodes': () => routes['GET /status'](),
  // 지속 모드: 켜기·끄기 / 영상 넣기 / 빼기. 끄면 지금 하던 단계만 마치고 멈춰요
  'GET /auto': () => ({ json: AUTO.view() }),
  'POST /auto': ({ body }) => { AUTO.power(body.on === true); return { json: { ok: true, auto: AUTO.view() } }; },
  'POST /auto/add': ({ body }) => {
    const list = (Array.isArray(body.items) ? body.items : []).slice(0, 60).map(autoItem);
    if (!list.length) throw new HttpError(400, '지속 모드로 돌릴 영상을 골라 주세요.');
    return { json: { ok: true, added: AUTO.add(list), auto: AUTO.view() } };
  },
  'POST /auto/remove': ({ body }) => { AUTO.remove((Array.isArray(body.ids) ? body.ids : []).map(String)); return { json: { ok: true, auto: AUTO.view() } }; },
  'POST /episodes': ({ body }) => { const E = createEpisode(body); return { json: { ok: true, ep: E.s.ep } }; },
  'POST /source': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    if (!String(body.url || '').trim()) throw new HttpError(400, '영상 주소를 넣어 주세요.');
    addSource(E, body.url, body.ranges);
    // 소스가 바뀌면 소스에서 파생되는 단계는 다시 돌려야 해요 (대본은 그대로 둠)
    for (const id of ['research', 'download', 'clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload']) E.s.steps[id].status = 'todo';
    save(E); return { json: { ok: true, sources: E.s.sources.length } };
  },
  // ② 편집 레퍼런스(룩) 고르기. 룩이 바뀌면 영상 모양에 영향을 받는 단계(구간 자르기부터 업로드까지)를 다시 돌려야 해요. 대본·소스는 그대로.
  'POST /look': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    const look = String(body.look || ''); if (!CHANNEL_PROFILES[look] && !AI_STYLES[look] && !isRefLook(look)) throw new HttpError(400, '모르는 편집 룩이에요: ' + look);
    if (look === 'yt-xray' && E.s.channel !== 'yt-asia') throw new HttpError(400,'YT Asia only');
    const was = AI_STYLES[E.s.look] || isRefLook(E.s.look) ? E.s.look : lookKeyOf(E);
    E.s.look = look;
    if (look !== was) for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload', 'aistyle', 'aisubs', 'aibrand', 'aien']) { const st = E.s.steps[id]; if (st.status !== 'todo') { st.status = 'todo'; delete st.error; } }
    if (look !== was) delete E.s.legacyBurn;
    save(E); return { json: { ok: true, look, lookUsed: lookKeyOf(E), reset: look !== was } };
  },
  // 슬로우 넣기/빼기 (스타일 선택 단계): auto = 스타일·1차 컷 그대로, on = 넣기, off = 빼기. 바뀌면 스타일 입히기부터 다시 (1차 컷은 그때 다시 짜요)
  // 1차 컷 장면 편집기: 컷마다 시작/끝·확대·위치·빼기를 저장 → 작업판이 /run aicut (redraw) 로 1차 컷만 다시 그려요. 스타일 다음 단계는 다시 해야 해요
  'POST /cutedit': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    let r; try { r = saveCutEdits(E, body.cuts); } catch (e) { throw new HttpError(400, e.message); }
    for (const id of ['aistyle', 'aisubs', 'aibrand', 'aien']) { const st = E.s.steps[id]; if (st && st.status !== 'todo') { st.status = 'todo'; delete st.error; } }
    save(E); return { json: { ok: true, cuts: r.cuts.length, timing: r.timing } };
  },
  // 제목 띠 + 꽉 찬 영상 틀 켜기/끄기 (api 111). 스타일을 이미 입혔으면 작업판이 /run aistyle (marks.edits=[]) 로 Claude 없이 다시 그려요
  // Asia 분석 노트 틀 요소 넣기/빼기 (api 129): body.off = 뺄 요소 id 들 (ASIA_PARTS). 스타일을 이미 입혔으면 작업판이 Claude 없이 다시 그려요
  'POST /asiaparts': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E); E.s.asiaOff = normAsiaOff(body.off); save(E);
    return { json: { ok: true, off: E.s.asiaOff, restyle: exists(E.p('편집/AI스타일.json')) } };
  },
  'POST /band': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E); E.s.band = !!body.band; save(E);
    return { json: { ok: true, band: E.s.band, restyle: exists(E.p('편집/AI스타일.json')) } };
  },
  'POST /slow': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    const v = ['on', 'off'].includes(body.slow) ? body.slow : 'auto', was = E.s.slow || 'auto';
    if (v === 'auto') delete E.s.slow; else E.s.slow = v;
    if (v !== was) for (const id of ['aistyle', 'aisubs', 'aibrand', 'aien']) { const st = E.s.steps[id]; if (st && st.status !== 'todo') { st.status = 'todo'; delete st.error; } }
    save(E); return { json: { ok: true, slow: v, reset: v !== was } };
  },
  // ③ 최종 결과물 레퍼런스(이펙트 팩) 고르기. 바뀌면 이펙트(영상 효과)와 목소리·음악(효과음)을 다시 만들어야 해요. 컷·자막·대본은 그대로.
  'POST /fxpack': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    const pack = String(body.pack || ''); if (!FX_PACKS.some(p => p.id === pack)) throw new HttpError(400, '모르는 이펙트 팩이에요: ' + pack);
    let times; try { times = parseFxTimes(body.times).text; } catch (e) { throw new HttpError(400, e.message); }
    const labels = (Array.isArray(body.labels) ? body.labels : String(body.labels || '').split(',')).map(x => String(x || '').replace(/[{}\\]/g, '').trim().slice(0, 20)).slice(0, 12);
    while (labels.length && !labels[labels.length - 1]) labels.pop();
    const was = fxPackOf(E).id, wasTimes = E.s.fxTimes || '', wasLabels = (E.s.fxLabels || []).join('\n'), changed = pack !== was || times !== wasTimes || labels.join('\n') !== wasLabels;
    const clipsChange = (pack === 'raw') !== (was === 'raw');   // 한 방 리얼은 끝에 리플레이 클립이 붙어서, 들어가고 나올 때 클립부터 다시 만들어요
    E.s.fxPack = pack; E.s.fxTimes = times; E.s.fxLabels = labels;
    if (changed) for (const id of clipsChange ? ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload'] : ['fx', 'mix', 'upload']) { const st = E.s.steps[id]; if (st.status !== 'todo') { st.status = 'todo'; delete st.error; } }
    save(E); return { json: { ok: true, pack, fxPackUsed: fxPackOf(E).id, fxTimes: times, fxLabels: labels, reset: changed } };
  },
  // ④ 컷 편집: 쓸 구간 정하기 (소스 하나의 구간 목록을 통째로 바꿔요). 구간이 바뀌면 자르기부터 다시 돌려야 해요.
  'POST /ranges': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    const si = Number.isInteger(body.source) ? body.source : 0, src = E.s.sources[si]; if (!src) throw new HttpError(400, '소스가 없어요.');
    let rg; try { rg = parseRanges(body.ranges); } catch (e) { throw new HttpError(400, e.message); }
    if (!rg.length) throw new HttpError(400, '구간을 하나 이상 넣어 주세요. (예: 0:30-0:42)');
    const changed = JSON.stringify(rg) !== JSON.stringify(src.ranges);
    src.ranges = rg;
    if (changed) for (const id of ['clip', 'plan', 'rough', 'subs', 'fx', 'mix', 'upload']) { const st = E.s.steps[id]; if (st.status !== 'todo') { st.status = 'todo'; delete st.error; } }
    if (changed) delete E.s.legacyBurn;
    save(E); return { json: { ok: true, ranges: rg, reset: changed } };
  },
  // ④·⑥ 1차·2차 편집 (구간을 같이 보내면 먼저 저장)
  'POST /edit': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    if (E.s.steps.download.status !== 'done') throw new HttpError(400, '링크 영상 다운이 먼저예요.');
    if (String(body.ranges || '').trim()) setRanges(E, body.ranges);
    if (!E.s.sources.some(s => s.ranges.length)) throw new HttpError(400, '쓸 구간을 넣어 주세요. (예: 0:30-0:42, 슬로우는 0:30-0:34x0.5)');
    const round = Math.max(1, Math.min(9, +body.round || (E.s.round || 0) + 1));
    save(E); launchEdit(E, round); return { json: { ok: true, round } };
  },
  // ⑤ 자막 넣기: 지금 구간·자막·원본 영어 자막 읽기 / 고친 것 저장 / 고칠 점 글 → (AI 키가 있으면 바로 반영, 없으면 Claude 채팅용 요청문)
  'GET /draft': ({ q }) => { const E = getEp(q.get('ep')); return { json: { ranges: (E.s.sources[0]?.ranges || []).join(', '), text: draftText(E), hasScript: hasScript(E), ai: !!process.env.ANTHROPIC_API_KEY, feedback: E.s.feedback || '', transcript: draftTranscript(E) } }; },
  'POST /draft': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    let ranges = body.ranges, text = body.text;
    if (body.answer != null) { const a = splitAnswer(body.answer); if (!a.text) throw new HttpError(400, 'Claude 답이 비어 있어요. 받은 답을 통째로 붙여 넣어 주세요.'); text = a.text; if (a.ranges) ranges = a.ranges; }
    let changed = false, n = 0;
    if (String(ranges || '').trim()) changed = setRanges(E, ranges);
    if (text != null && String(text).trim()) n = saveDraftText(E, text);
    if (body.feedback != null) E.s.feedback = String(body.feedback).slice(0, 4000);
    E.s.feedbackAt = Date.now(); save(E);
    return { json: { ok: true, rangesChanged: changed, lines: n, ranges: (E.s.sources[0]?.ranges || []).join(', ') } };
  },
  'POST /feedback': async ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    E.s.feedback = String(body.feedback || '').slice(0, 4000); save(E);
    const prompt = await feedbackPrompt(E, E.s.feedback);
    if (!process.env.ANTHROPIC_API_KEY || body.copyOnly) return { json: { ok: true, ai: false, request: prompt } };
    let txt; try { txt = await callClaude(prompt); } catch (e) { throw new HttpError(502, 'Claude 호출 실패: ' + e.message); }
    const a = splitAnswer(txt); let changed = false;
    if (a.ranges) changed = setRanges(E, a.ranges);
    const n = saveDraftText(E, a.text); E.s.feedbackAt = Date.now(); save(E);
    return { json: { ok: true, ai: true, lines: n, rangesChanged: changed, text: draftText(E), ranges: (E.s.sources[0]?.ranges || []).join(', ') } };
  },
  'POST /link': ({ body }) => { const E = getEp(body.ep); E.s.ideaId = String(body.ideaId || ''); save(E); return { json: { ok: true } }; },
  'POST /run': ({ body }) => {
    const E = getEp(body.ep);
    if (E.lookBusy && E.running && body.step === 'aistyle' && typeof body.kimLook === 'string') {   // 제목판 디자인을 그리는 중에 또 고름: 거절하지 않고, 멈춘 뒤 마지막에 고른 디자인으로 다시 그려요 (api 168)
      E.s.subsOpt = { ...(E.s.subsOpt || {}), kimHeader: true, kimLook: kimLookOf(body.kimLook) }; save(E);
      E.lookNext = true; stopRun(E);
      return { json: { ok: true, step: 'aistyle', restarted: true } };
    }
    if (body.queue === true && (E.running || E.s.pend?.length)) {   // 지속모드: 도는 중에 누른 수정은 거절하지 않고 예약 (api 184)
      for (const id of KP.stepsOf(body)) if (!STEP_FN[id]) throw new HttpError(400, '모르는 단계예요: ' + id);
      const plan = E.running ? (E.plan || [E.running]).slice(Math.max(0, (E.plan || []).indexOf(E.running))) : [], no = KP.pendRefuse(body, plan);
      if (E.running && no) throw new HttpError(409, no);
      if (!no) { E.s.pend = KP.pendAdd(E.s.pend || [], body, `${Date.now().toString(36)}${(++pendN).toString(36)}`); delete E.s.pendErr; delete E.s.pendPause; save(E); setTimeout(keepTick, 20); return { json: { ok: true, queued: true, name: KP.pendName(body) } }; }
    }
    mustIdle(E); E.lookBusy = false; AUTO.touch(E.s.ep); E.auto = false;
    if (KP.stepsOf(body).some(id => KP.AUTO_STEPS.includes(id))) { delete E.s.pend; delete E.s.pendPause; delete E.s.autoPick; }   // 1차 컷이 바뀌면 예약한 수정은 시각이 안 맞아요
    // 한 단계(step) 또는 여러 단계(steps: [...]). 여러 단계는 순서대로 돌고, 하나가 실패하거나 대본(게이트)에서 멈춘다.
    let ids;
    if (Array.isArray(body.steps)) {
      if (!body.steps.length) throw new HttpError(400, '돌릴 단계가 비어 있어요.');
      for (const id of body.steps) if (typeof id !== 'string' || !STEP_FN[id]) throw new HttpError(400, '모르는 단계예요: ' + id);
      ids = orderIds().filter(id => body.steps.includes(id));
    } else {
      const id = String(body.step || ''); if (!STEP_FN[id]) throw new HttpError(400, '모르는 단계예요: ' + id);
      ids = [id];
    }
    if (ids.includes('script')) E.s.gate = false;
    if (ids.includes('aicut')) { delete E.s.moves; delete E.s.mots; }   // 컷이 바뀌면 그 순간·그 선수가 아니에요
    if (body.slowOnly && ids.length === 1 && ids[0] === 'aicut' && exists(E.p('편집/AI컷.json'))) E.s.slowOnly = true; else delete E.s.slowOnly;   // 슬로우 스위치: 1차 컷만 바로 다시
    if (body.redraw && ids.length === 1 && ids[0] === 'aicut' && exists(E.p('편집/AI컷.json'))) E.s.redrawOnly = true; else delete E.s.redrawOnly;   // 장면 편집기: 저장한 컷 그대로 다시 그리기
    if (['ko','en','both'].includes(body.shortLang)) E.s.shortLang=body.shortLang;
    if (typeof body.vtype === 'string' && /^[a-z0-9]{1,20}$/.test(body.vtype)) E.s.vtype = body.vtype;   // AI 편집: 영상 종류
    if ((ids.includes('aicut') || ids.includes('aidraft')) && typeof body.brief === 'string') { const b = body.brief.replace(/\r/g, '').trim().slice(0, 1500); if (b) E.s.brief = b; else { delete E.s.brief; delete E.s.briefGap; } }   // 내가 원하는 영상 (기획 메모)
    if (['aistyle', 'aisubs', 'aiupload'].some(x => ids.includes(x)) && typeof body.keyMemo === 'string') { const b = body.keyMemo.replace(/\r/g, '').trim().slice(0, 800); if (b) E.s.keyMemo = b; else delete E.s.keyMemo; }   // 핵심 메모: 강조할 포인트·내가 아는 정보 (위 제목·자막·업로드 글)
    if (ids.includes('aicut') && body.draft !== undefined) { if (body.draft === null) delete E.s.draft; else { try { E.s.draft = draftChoice(E, body.draft); } catch (e) { throw new HttpError(400, e.message); } } }   // 고른 가안으로 1차 컷
    if (body.target != null) E.s.target = +body.target >= 10 && +body.target <= 180 ? Math.round(+body.target) : 0;   // 쇼츠 길이 (초, 0 = 알아서)
    if (ids.includes('aisubs')) E.s.voiceOnly = false;
    if (ids.includes('aisubs') && body.subs && typeof body.subs === 'object') {   // AI 자막: 원문(en)·번역(ko)·해설/후크(ai) 켜고 끄기 + 내 자막
      let mine; try { mine = parseMine(body.subs.mine); } catch (e) { throw new HttpError(400, e.message); }
      const b = E.s.channel === 'yt-asia' ? { ...body.subs, techLang: 'en', speechLang: 'en' } : body.subs, L = x => ['ko', 'en', 'both'].includes(x) ? x : null;
      const kimHeader = b.kimHeader !== false && ['yt-wrestling','yt-wrestling-kr'].includes(E.s.channel)
        && b.techLang === 'ko' && b.speechLang === 'ko'
        && (['yt-mat','yt-mat-c','yt-breakdown','yt-tech-focus'].includes(E.s.look || 'yt-mat') || (E.s.band && ['yt-replay','yt-noway'].includes(E.s.look)));
      // 새 방식: tech(기술 설명 자막) + techLang, speech(영상 음성 자막) + speechLang (ko|en|both)
      if ('tech' in b || 'speech' in b) { const defLang = E.s.channel === 'yt-asia' ? 'en' : 'ko'; E.s.subsOpt = { kimHeader, kimLook: kimLookOf(b.kimLook), ai: !!b.tech, aiLang: L(b.techLang) || defLang, en: !!b.speech && (L(b.speechLang) || 'both') !== 'ko', ko: !!b.speech && (L(b.speechLang) || 'both') !== 'en', tech: !!b.tech, speech: !!b.speech, techLang: L(b.techLang) || defLang, speechLang: L(b.speechLang) || 'both', mine, mineText: String(b.mine || '').slice(0, 4000),
        capStyle: String(b.capStyle || 'mat').replace(/[^\w-]/g, '').slice(0, 20), top1: String(b.top1 || '').trim().slice(0, 30), top2: String(b.top2 || '').trim().slice(0, 30), srcLang: WH_LANGS.includes(b.srcLang) ? b.srcLang : '', nobottom: !!b.nobottom, capFont: CAP_FONTS[b.capFont] ? b.capFont : '', srcOnly: b.srcOnly !== false, humanize: b.humanize !== false, ...(b.langSet ? { langSet: true } : {}) }; }
      else E.s.subsOpt = { srcOnly: b.srcOnly !== false, humanize: b.humanize !== false, en: b.en !== false, ko: b.ko !== false, ai: b.ai !== false, mine, mineText: String(b.mine || '').slice(0, 4000), capFont: CAP_FONTS[b.capFont] ? b.capFont : '' };
      if (Array.isArray(body.subs.edit)) {   // 자막 편집기: [{s, e, kind: sp|ai|my, ko, en}]
        if (body.subs.edit.length > 400) throw new HttpError(400, '자막이 너무 많아요 (400줄까지).');
        E.s.subsOpt.edit = body.subs.edit.map(r => ({ s: Math.max(0, Math.round(+r.s * 10) / 10 || 0), e: Math.round(+r.e * 10) / 10 || 0, kind: ['sp', 'ai', 'my'].includes(r.kind) ? r.kind : 'ai', ko: String(r.ko || '').slice(0, 120), en: String(r.en || '').slice(0, 200), ...(CAP_LOOKS[r.look] ? { look: r.look } : {}), ...(CAP_POS.includes(r.pos) && r.pos ? { pos: r.pos } : {}) }));
      }
    }
    if (E.s.look === 'yt-xray' && ids.includes('aistyle') && 'xray' in body) {
      const x = body.xray;
      if (x && !(Number.isFinite(x.t) && x.t >= 0 && Array.isArray(x.points) && x.points.length === 3 &&
        x.points.every(p => Array.isArray(p) && p.length===2 && p.every(n => Number.isFinite(n) && n>=0 && n<=1))))
        throw new HttpError(400,'Select three points on the same frame.');
      E.s.xray = x ? { t:x.t, points:x.points, label:String(x.label||'').replace(/[^a-zA-Z0-9 .'-]/g,'').slice(0,22) } : null;
    }
    if (ids.includes('aistyle') && body.title && typeof body.title === 'object') {   // 위 고정 제목: 내가 적은 두 줄 (비우면 Claude 가 써요)
      E.s.titleText = { l1: String(body.title.l1 || '').trim().slice(0, 30), l2: String(body.title.l2 || '').trim().slice(0, 30) };
      E.s.titleOnly = !!body.title.only && exists(E.p('편집/AI스타일.json'));
    }
    if (ids.includes('aistyle') && typeof body.kimLook === 'string' && ['yt-wrestling', 'yt-wrestling-kr'].includes(E.s.channel)) {   // 김대리 제목판 디자인만 바꿔 다시 그리기 (자막 편집기 미리보기 = 완성본 위 칸, api 166)
      E.s.subsOpt = { ...(E.s.subsOpt || {}), kimHeader: true, kimLook: kimLookOf(body.kimLook) };
      if (exists(E.p('편집/AI스타일.json'))) {   // 조사·자막은 그대로 (api 168)
        E.s.lookOnly = true; E.s.titleOnly = false; E.s.marksOnly = false; E.lookBusy = true;
        if (E.s.steps.aibrand?.status === 'done' && !ids.includes('aibrand')) { ids.push('aibrand'); E.s.brandReuse = true; }   // 붙여 둔 인트로·아웃트로도 전에 쓴 글로 다시
      }
    }
    if (ids.includes('aistyle') && body.top && typeof body.top === 'object') {   // TOP 5 양식 내가 고치기: 글꼴 + (only 면) 순위마다 선수·기술 이름 (api 120)
      const T = E.s.topText || {};
      if (body.top.font != null) T.font = CAP_FONTS[body.top.font] ? String(body.top.font) : '';
      if (Array.isArray(body.top.ranks)) T.ranks = body.top.ranks.slice(0, 5).map(r => (Array.isArray(r) ? r : []).slice(0, 4).map((x, i) => String(x ?? '').trim().slice(0, i % 2 ? 24 : 30)));
      E.s.topText = T;
      if (body.top.only) { if (!exists(E.p('편집/AI스타일.json'))) throw new HttpError(409, '스타일 입히기를 먼저 해 주세요.'); E.s.topOnly = true; E.s.titleOnly = false; }
    }
    E.s.subCleanOnly = false;
    if (body.subClean && typeof body.subClean === 'object') {   // 원본 영상 박힌 자막 자연스럽게 없애기 (api 91)
      const sc = subCleanClean(body.subClean);
      if (sc) E.s.subClean = sc; else delete E.s.subClean;
      if (ids.includes('aistyle') && body.subClean.only) {
        if (!exists(E.p('편집/AI스타일.json'))) throw new HttpError(409, '스타일 입히기를 먼저 해 주세요.');
        E.s.subCleanOnly = true; E.s.marksOnly = false; E.s.titleOnly = false;
        if (E.s.steps.aibrand && E.s.steps.aibrand.status === 'done' && !ids.includes('aibrand')) { ids.push('aibrand'); E.s.brandReuse = true; }
      }
    }
    E.s.motsOnly = false;
    if (ids.includes('aistyle') && Array.isArray(body.mots)) {   // 최종 효과 숫자·쿵·펜 (api 181): 효과만 다시 얹어요
      let d = 0; try { d = +JSON.parse(fs.readFileSync(E.p('편집/AI컷.json'), 'utf8')).duration || 0; } catch {}
      if (!d || !exists(E.p('편집/AI스타일본.mp4'))) throw new HttpError(409, '스타일 입히기를 먼저 해 주세요.');
      const mo = MOTS.clean(body.mots, d); if (mo.length) E.s.mots = mo; else delete E.s.mots;
      E.s.motsOnly = true; E.s.marksOnly = false; E.s.titleOnly = false; E.s.lookOnly = false; E.s.topOnly = false;
      if (E.s.steps.aibrand?.status === 'done' && !ids.includes('aibrand')) { ids.push('aibrand'); E.s.brandReuse = true; }
    }
    if (ids.includes('aistyle') && body.marks && Array.isArray(body.marks.edits)) {   // 동그라미 편집기: 고친 자리·크기·이름표만 반영해서 다시 그리기 (Claude 없이)
      if (!exists(E.p('편집/AI스타일.json'))) throw new HttpError(409, '스타일 입히기를 먼저 해 주세요.');
      const n = (v, lo, hi) => v == null || v === '' || !Number.isFinite(+v) ? null : Math.min(hi, Math.max(lo, +v));
      E.s.marksEdit = body.marks.edits.slice(0, 16).map(e => ({ k: Number.isInteger(+e.k) && +e.k >= 0 ? +e.k : -1, px: n(e.px, 0, 1080), py: n(e.py, 0, 1920), r: n(e.r, 0.04, 0.3),
        t: e.t == null ? null : String(e.t).replace(/[{}\\\n\r]/g, '').trim().slice(0, 24), side: ['auto', 'left', 'right', 'top'].includes(e.side) ? e.side : null, look: ['ring', 'spot'].includes(e.look) ? e.look : null, area: !Array.isArray(e.area) ? null : e.area.slice(0, 8).filter(Array.isArray).map(p => p.slice(0, 400).filter(q => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1])).map(q => [Math.round(Math.min(1080, Math.max(0, +q[0]))), Math.round(Math.min(1920, Math.max(0, +q[1])))])).filter(p => p.length >= 3), a: n(e.a, 0, 600), b: n(e.b, 0, 600), hold: n(e.hold, 0, 4), del: !!e.del }));
      if (Array.isArray(body.marks.pics)) {   // 사진 넣기: 올려 둔 사진(편집/사진/)만
        let d = 600; try { d = +JSON.parse(fs.readFileSync(E.p('편집/AI컷.json'), 'utf8')).duration || 600; } catch {}
        const pc = picsClean(body.marks.pics, d).filter(x => exists(E.p(x.f))); if (pc.length) E.s.pics = pc; else delete E.s.pics;
      }
      if (Array.isArray(body.marks.sfx)) {   // 효과음 (api 111)
        let d = 600; try { d = +JSON.parse(fs.readFileSync(E.p('편집/AI컷.json'), 'utf8')).duration || 600; } catch {}
        const sx = sfxClean(body.marks.sfx, d, HOME_ROOT); if (sx.length) E.s.sfx = sx; else delete E.s.sfx;
      }
      if (Array.isArray(body.marks.moves)) {   // 예상 동작 멈춤 (api 155)
        let d = 600; try { d = +JSON.parse(fs.readFileSync(E.p('편집/AI컷.json'), 'utf8')).duration || 600; } catch {}
        const mv = movesClean(body.marks.moves, d); if (mv.length) E.s.moves = mv; else delete E.s.moves;
      }
      if (Array.isArray(body.marks.grays)) { const g = body.marks.grays.filter(Array.isArray).map(x => [Math.round(Math.max(0, +x[0] || 0) * 10) / 10, Math.round(Math.max(0, +x[1] || 0) * 10) / 10]).filter(x => x[1] - x[0] >= 0.1).slice(0, 12); if (g.length) E.s.grays = g; else delete E.s.grays; }   // 흑백 장면
      if (Array.isArray(body.marks.caps)) E.s.capsEdit = capEdits(body.marks.caps);   // 수다 리액션 대사 고치기 (api 186)
      if (body.marks.darkSec != null) E.s.darkSec = Math.min(6, Math.max(0.5, Math.round(+body.marks.darkSec * 10) / 10 || 2.5));   // 마지막 검은 배경 길이
      E.s.marksOnly = true; E.s.titleOnly = false;
      if (E.s.steps.aibrand && E.s.steps.aibrand.status === 'done' && !ids.includes('aibrand')) { ids.push('aibrand'); E.s.brandReuse = true; }   // 인트로·아웃트로를 이미 붙였으면 전에 쓴 글로 다시 붙여요
    }
    if (ids.includes('aibrand') && body.brand && typeof body.brand === 'object') {   // 인트로·아웃트로: 내가 적은 글 (비운 칸은 Claude 또는 전에 만든 글)
      const b = body.brand;
      if (b.style) E.s.brandStyle = normalizeBrandStyle(b.style);
      if (b.look && typeof b.look === 'object') E.s.brandVar = normalizeBrandVar(b.look);   // 틀은 고정, 색(테이프·글자)·글꼴만 (api 100)
      if (b.introStyle && typeof b.introStyle === 'object') E.s.introStyle = normalizeIntroStyle(b.introStyle);   // 인트로 스타일과 장면 (api 178). id 가 비면 기본 인트로
      if (b.outroStyle && typeof b.outroStyle === 'object') E.s.outroStyle = normalizeOutroStyle(b.outroStyle);   // 아웃트로 스타일 (api 189)
      if (typeof b.logo === 'boolean') E.s.introLogo = b.logo;   // 인트로 뒤 채널 로고 (api 194)
      if (b.seriesNo != null) E.s.seriesNo = normalizeSeriesNo(b.seriesNo);   // 시리즈 몇 화 (인트로 꼬리표 #N)
      if (exists(E.p('편집/AI인트로아웃트로.json'))) E.s.brandReuse = true;
      const t = (o, k, n) => String((o && o[k]) || '').trim().slice(0, n);
      if (b.at && typeof b.at === 'object') {   // 인트로·아웃트로 장면 (api 90): 초, 비우면 기본(인트로 맨 앞 · 아웃트로 맨 끝)
        const f = v => v == null || v === '' || !Number.isFinite(+v) ? null : Math.round(Math.min(3600, Math.max(0, +v)) * 10) / 10;
        E.s.brandAt = { intro: f(b.at.intro), outro: f(b.at.outro) };
      }
      if (b.lay && typeof b.lay === 'object') E.s.brandLay = normalizeBrandLay(b.lay);   // 글마다 내가 옮긴 자리·크기 (api 177)
      E.s.brandText = { intro: { l1: t(b.intro, 'l1', 30), l2: t(b.intro, 'l2', 30) }, outro: { l1: t(b.outro, 'l1', 30), l2: t(b.outro, 'l2', 30), cta: t(b.outro, 'cta', 30) } };
    }
    if (ids.includes('aithumb')) {   // 썸네일: 내가 적은 상단·하단 카피 (비우면 Claude 가 써요)
      const t = body.thumb || {}, f01 = v => Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : 0.5;
      E.s.thumbText = { top: String(t.top || '').trim().slice(0, 30), bot: String(t.bot || '').trim().slice(0, 40), font: String(t.font || '').slice(0, 20), fontEn: String(t.fontEn || '').slice(0, 20), accent: /^[0-9a-f]{6}$/i.test(String(t.accent || '').replace('#', '')) ? String(t.accent).replace('#', '').toUpperCase() : '', mark: String(t.mark || '').slice(0, 10),
        img: !!t.img && !!thumbImgOf(E), imgAs: t.imgAs === 'full' ? 'full' : 'copy', imgFit: t.imgFit === 'whole' ? 'whole' : 'fill', imgX: f01(t.imgX), imgY: f01(t.imgY), topY: t.topY == null ? 0 : f01(t.topY), botY: t.botY == null ? 1 : f01(t.botY), left: t.left || null, right: t.right || null };   // 내가 올린 이미지를 장면으로 (x, y = 잘라낼 때 볼 자리 0~1)
    }
    // 영어판: 한국어 인트로·아웃트로를 붙이면 바로 이어서 영어판도 (body.en === false 면 이번엔 건너뜀)
    if (ids.includes('aibrand') && !ids.includes('aien') && body.en !== false && !E.s.subsOpt?.kimHeader) ids.splice(ids.indexOf('aibrand') + 1, 0, 'aien');
    delete E.s.checkOnly;
    if (ids.length === 1 && ids[0] === 'aicheck' && body.fix && typeof body.fix === 'object') {   // 마지막 점검에서 고치기 (api 151): 고른 문구로 다시 그리고 그 항목만 다시 봐요
      const f = body.fix, C = checkView(E), T = (o, a, b, n) => o && typeof o === 'object' ? { [a]: String(o[a] || '').trim().slice(0, n), [b]: String(o[b] || '').trim().slice(0, n) } : null;
      if (!C || C.stale) throw new HttpError(409, '점검한 뒤에 영상이 바뀌었어요. 다시 점검해 주세요.');
      const fixIds = (Array.isArray(f.ids) ? f.ids : []).filter(id => C.items.some(x => x.id === id && !x.ok)), subs = (Array.isArray(f.subs) ? f.subs : []).filter(x => x && Number.isInteger(x.i)).slice(0, 100).map(x => ({ i: x.i, t: String(x.t ?? '').slice(0, 120) })), title = T(f.title, 'l1', 'l2', 30), thumb = T(f.thumb, 'top', 'bot', 30), intro = T(f.intro, 'l1', 'l2', 24), pre = [];
      if (!fixIds.length) throw new HttpError(400, '고칠 항목이 없어요.');
      if (f.sound) E.s.soundFit = true;
      if (subs.length || title) {
        const o = { ...(E.s.subsOpt || { en: false, ko: true, ai: true, mine: [] }) };
        if (title) { o.top1 = title.l1; o.top2 = title.l2; }
        if (!o.nobottom) o.edit = checkEdit(E, subs);
        E.s.subsOpt = o; E.s.voiceOnly = false; pre.push('aisubs');
        if (E.s.steps.aibrand?.status === 'done') { pre.push('aibrand'); E.s.brandReuse = true; }
      }
      if (intro && E.s.steps.aibrand?.status === 'done') { E.s.brandText = { ...(E.s.brandText || {}), intro: { ...(E.s.brandText?.intro || {}), ...intro } }; E.s.brandReuse = true; if (!pre.includes('aibrand')) pre.push('aibrand'); }
      if (thumb) { E.s.thumbText = { ...(E.s.thumbText || {}), ...thumb }; pre.push('aithumb'); }
      E.s.checkOnly = fixIds; ids.unshift(...pre);
    }
    launch(E, ids, false); return { json: { ok: true, step: ids[0], steps: ids } };
  },
  'POST /check': ({ body }) => {   // 마지막 점검 항목을 이대로 두기 / 되돌리기
    const E = getEp(body.ep); mustIdle(E); const C = checkView(E), x = C && C.items.find(q => q.id === body.id);
    if (!x) throw new HttpError(404, '점검 항목이 없어요.');
    if (body.skip) x.skip = true; else delete x.skip;
    const { stale, ...j } = C; fs.writeFileSync(E.p('편집/AI점검.json'), JSON.stringify(j, null, 1));
    return { json: { ok: true } };
  },
  'POST /runall': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E); AUTO.touch(E.s.ep); E.auto = false;
    if (E.s.gate) throw new HttpError(400, '대본 확인이 먼저예요. 대본을 읽고 "계속"을 눌러 주세요.');
    const from = firstNotDone(E); if (!from) throw new HttpError(400, '모든 단계가 이미 끝났어요.');
    if (from === 'mix') throw new HttpError(400, '다음은 목소리·음악 단계예요. "음악/녹음"에서 녹음한 뒤 "목소리·음악 넣기"를 누르세요.');
    launch(E, orderIds().slice(orderIds().indexOf(from)), true);
    return { json: { ok: true, from } };
  },
  'GET /script': ({ q }) => {
    const E = getEp(q.get('ep')), rd = rel => { try { return fs.readFileSync(E.p(rel), 'utf8'); } catch { return ''; } };
    const all = parseScript(rd('편집/대본.md')), hasPlaceholder = all.some(l => l.includes(PLACEHOLDER));
    return { json: { request: rd('편집/대본-요청.txt'), lines: all.filter(l => !l.includes(PLACEHOLDER)), hasPlaceholder, ai: !!process.env.ANTHROPIC_API_KEY } };
  },
  'POST /script': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    const lines = cleanPasted(body.text);
    if (!lines.length) throw new HttpError(400, '대사가 한 줄도 없어요. 받은 대사를 붙여 넣어 주세요.');
    const bad = lines.findIndex(l => l.includes(PLACEHOLDER));
    if (bad >= 0) throw new HttpError(400, `${bad + 1}번째 줄에 "${PLACEHOLDER}" 가 남아 있어요. 진짜 대사로 바꿔 주세요.`);
    if (lines.length > SCRIPT_MAX_LINES) throw new HttpError(400, `대사가 너무 많아요. ${SCRIPT_MAX_LINES}줄 이하로 줄여 주세요.`);
    const f = E.p('편집/대본.md'); fs.mkdirSync(E.p('편집'), { recursive: true });
    let head = '';
    if (exists(f)) {
      const old = fs.readFileSync(f, 'utf8'); fs.copyFileSync(f, E.p('편집/대본.bak.md'));
      for (const l of old.split(/\r?\n/)) { const t = l.trim(); if (!t) continue; if (!/^[#>]/.test(t)) break; if (!t.includes('대본-요청.txt')) head += t + '\n'; }
    }
    if (!head) head = `# ${E.s.title}\n> 한 줄 = 자막 한 장면(25자 안팎). "#"·">" 로 시작하는 줄은 무시돼요.\n`;
    for (const [tag, fn] of [['배너', parseBanner], ['훅', parseHook]]) {  // 붙여 넣은 글의 "> 배너:" / "> 훅:" 줄은 머리말에 남겨요
      const t = fn(body.text); if (t) head = head.split('\n').filter(l => !new RegExp(`^>\\s*${tag}`).test(l)).join('\n').replace(/\n*$/, '\n') + `> ${tag}: ${t.raw}\n`;
    }
    fs.writeFileSync(f, head + '\n' + lines.join('\n') + '\n');
    if (E.s.steps.script.status !== 'done') E.s.gate = true;  // 막 만든 대본은 사람이 한 번 더 확인
    E.s.steps.script = { status: 'done' }; save(E);
    return { json: { ok: true, lines: lines.length } };
  },
  'POST /continue': ({ body }) => {
    const E = getEp(body.ep); mustIdle(E);
    if (E.s.steps.script.status !== 'done') throw new HttpError(400, '대본이 아직 안 만들어졌어요.');
    try { checkScript(E); } catch (e) { throw new HttpError(400, e.message); }
    // 대본을 확인했어요 → 줄마다 시간표를 짜요 (영상은 이미 만들어져 있어서 더 돌릴 것 없이 녹음으로 넘어가요)
    try { layoutLines(E); } catch (e) { throw new HttpError(400, e.message); }
    E.s.gate = false; save(E);
    return { json: { ok: true, from: 'mix' } };
  },
  // 예약한 수정·한도 대기: {drop:{ep,id}} 예약 빼기 · {resume: ep} 쉬는 예약 이어서 · {unhold: ep} 한도 뒤 이어 하기 취소 · {seen: ep} 오류 표시 지우기
  'POST /keep': ({ body }) => {
    const E = getEp(body.drop?.ep || body.resume || body.unhold || body.seen);
    if (body.drop) { E.s.pend = (E.s.pend || []).filter(x => x.id !== body.drop.id); if (!E.s.pend.length) { delete E.s.pend; delete E.s.pendPause; } }
    else if (body.resume) delete E.s.pendPause; else if (body.unhold) delete E.s.hold; else delete E.s.pendErr;
    save(E); setTimeout(keepTick, 20); return { json: { ok: true } };
  },
  'POST /stop': ({ body }) => {
    const E = getEp(body.ep); E.lookNext = false; delete E.s.hold; if (E.s.pend?.length) E.s.pendPause = true; save(E); stopRun(E);
    return { json: { ok: true } };
  },
  'POST /episode/delete': async ({ body }) => {
    const E = getEp(body.ep);
    const root = path.resolve(DATA), dir = path.resolve(E.dir);
    if (path.dirname(dir) !== root || dir === root || E.s.ep !== path.basename(dir)) throw new HttpError(400, '이 폴더는 지울 수 없어요.');
    if (E.running) {   // 돌고 있으면 먼저 멈추고 쉬는 상태가 될 때까지 잠깐 기다려요
      E.ctrl.aborted = true;
      try { E.ctrl.child?.kill('SIGTERM'); setTimeout(() => { try { E.ctrl.child?.kill('SIGKILL'); } catch {} }, 3000); } catch {}
      for (let i = 0; i < 50 && E.running; i++) await new Promise(r => setTimeout(r, 100));
      if (E.running) throw new HttpError(409, '아직 멈추는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
    }
    E.gone = true;   // 늦게 끝난 작업이 저장하면서 지운 폴더를 다시 만들지 않게
    let dest; try { dest = exists(dir) ? moveToTrash(dir, trashRoot(), `${path.basename(dir)} ${tsNow()}`) : null; } catch (e) { E.gone = false; throw e; }   // 폴더가 이미 없으면(파인더에서 지움 등) 목록에서만 빼요
    episodes.delete(E.s.ep); goneAdd(E, dest);
    try { HL.dropEpisodeRef(E.s.ep); } catch {}
    return { json: { ok: true, trashed: dest } };
  },
  // '복구해': 휴지통에 폴더가 남아 있으면 제자리로. 없으면(휴지통 비움) 기록만 풀고 files: 0 → 작업판은 카드만 돌려놔요
  'POST /episode/restore': ({ body }) => {
    const id = String(body.id || ''), all = goneList(), mine = all.filter(x => x.id === id);
    if (!mine.length) return { json: { ok: true, files: 0 } };
    const hit = mine.find(x => x.trash && exists(path.join(x.trash, 'state.json'))); let ep = '';
    if (hit) {
      let name = path.basename(hit.ep), n = 1; while (exists(path.join(DATA, name))) name = `${path.basename(hit.ep)}-${++n}`;
      const dir = path.join(DATA, name);
      try { fs.renameSync(hit.trash, dir); }
      catch { try { fs.cpSync(hit.trash, dir, { recursive: true }); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw new HttpError(500, '휴지통에서 되돌리지 못했어요: ' + e.message); } }
      const E = makeEpisode(dir, migrateState(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))));
      E.s.ep = name; E.s.ideaId = id; for (const k of ['autoPick', 'hold', 'pend', 'pendPause', 'pendErr']) delete E.s[k];   // 복구해도 저절로 시작하지 않아요
      for (const st of Object.values(E.s.steps)) if (st.status === 'running') { st.status = 'failed'; st.error = '지우면서 이 단계가 중간에 멈췄어요. 다시 실행하세요.'; }
      save(E); episodes.set(name, E); ep = name;
    }
    goneSave(all.filter(x => x.id !== id));
    return { json: { ok: true, files: hit ? 1 : 0, ep } };
  },
  // 유튜브 초기화: 에피소드·하이라이트 작업을 전부 휴지통 '유투브 초기화 <시각>' 한 폴더로. 소리 폴더·스타일·키는 그대로. 뭐가 돌고 있으면 409
  'POST /reset': async ({ body }) => {
    if (!body || body.scope !== 'youtube') throw new HttpError(400, '지울 범위(scope)가 이상해요.');
    const busy = [...episodes.values()].find(E => E.running);
    if (busy) throw new HttpError(409, `영상 단계가 돌고 있어요(${busy.s.title || busy.s.ep}). 끝나거나 멈춘 뒤에 눌러 주세요.`);
    if (pvJob) throw new HttpError(409, '결과물 미리보기(견본)를 만드는 중이에요. 끝난 뒤에 눌러 주세요.');
    if (HL.anyRunning()) throw new HttpError(409, '하이라이트 찾기가 돌고 있어요. 끝나거나 멈춘 뒤에 눌러 주세요.');
    const dest = path.join(trashRoot(), `유투브 초기화 ${tsNow()}`);
    let epN = 0, hlN = 0;
    for (const [name, E] of [...episodes]) {
      const dir = path.resolve(E.dir);
      if (path.dirname(dir) !== path.resolve(DATA) || E.s.ep !== path.basename(dir)) continue;
      E.gone = true; let to; try { to = moveToTrash(dir, path.join(dest, '에피소드'), name); } catch (e) { E.gone = false; throw e; }
      episodes.delete(name); goneAdd(E, to); epN++;
    }
    try { hlN = HL.resetAll((dir, name) => moveToTrash(dir, path.join(dest, '하이라이트'), name)); }
    catch (e) { if (e instanceof StepError) throw new HttpError(409, e.message); throw e; }
    AUTO.clear();
    return { json: { ok: true, trashed: exists(dest) ? dest : '', episodes: epN, highlights: hlN } };
  },
  // 견본: 고른 룩·이펙트 팩이 이 에피소드의 진짜 영상에서 어떻게 보이는지 4초짜리(540x960)로. 에피소드 단계·상태는 건드리지 않아요. 한 번에 하나만, 새 요청이 오면 옛 요청은 멈춰요.
  'POST /preview': async ({ body }) => {
    const E = getEp(body.ep);
    return { json: await previewRun(E, { look: body.look || lookKeyOf(E), pack: body.pack || '', times: body.times, labels: body.labels }) };
  },
  'POST /open': ({ body }) => { const E = getEp(body.ep); spawn('/usr/bin/open', [E.dir], { stdio: 'ignore', detached: true }).unref(); return { json: { ok: true } }; },
  'GET /log': ({ q }) => {
    const E = getEp(q.get('ep')), id = String(q.get('step') || ''); if (!STEP_FN[id]) throw new HttpError(400, '모르는 단계예요.');
    const f = logFile(E, id), tail = Math.min(+q.get('tail') || 6000, 200000);
    if (!exists(f)) return { text: '' };
    const buf = fs.readFileSync(f); return { text: buf.subarray(Math.max(0, buf.length - tail)).toString('utf8') };
  },
  'GET /lines': ({ q }) => {
    const E = getEp(q.get('ep'));
    let P = null; try { P = JSON.parse(fs.readFileSync(E.p('편집/편집계획.json'), 'utf8')); } catch {}
    const lines = (P?.lines || []).map(l => {
      const v = E.s.voices?.[l.i], ok = v && v.text === l.text && exists(E.p('편집/녹음', v.file));
      return { i: l.i, text: l.text, start: l.start, end: l.end, file: ok ? v.file : null };
    });
    return { json: { lines, assets: { bgm: listAssets(E, 'bgm'), sting: listAssets(E, 'sting') }, mix: E.s.mix || {} } };
  },
  'POST /mixset': ({ body }) => {
    const E = getEp(body.ep), pick = (k, v) => { v = String(v || ''); if (v && !listAssets(E, k).includes(v)) throw new HttpError(400, `목록에 없는 파일이에요: ${v}`); return v; };
    E.s.mix = { bgm: pick('bgm', body.bgm), sting: pick('sting', body.sting) }; save(E); return { json: { ok: true, mix: E.s.mix } };
  },
};

async function readBody(req, limit) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new HttpError(413, '파일이 너무 커요.'); chunks.push(c); }
  return Buffer.concat(chunks);
}
const MIME = { '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.webm': 'audio/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.ass': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.mov': 'video/quicktime', '.m4v': 'video/mp4' };

// 사진·밈 가져오기: raw(올린 파일·밈 서랍 파일)를 편집/사진/p_<시각>.jpg|png|mp4 로. 움직이는 GIF·영상은 mp4 (최대 15초, 긴 변 1080, 소리 없으면 무음 소리 길 붙임) + 표지 jpg
const PIC_EXT = /^\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?|avif|mp4|mov|m4v|webm)$/;
const MEME_DIR = path.join(HOME_ROOT, '밈');
const picFinding = new Set();
async function picFromFind(E, dir, r, n, small) {   // small = 큰 그림을 못 받으면 작은 미리보기라도
  const c = r.list[n]; let f = await fetchPic(dir, c); if (!f && small) f = path.join(dir, `${n}.jpg`); if (!f) return null;
  fs.mkdirSync(E.p(PIC_DIR), { recursive: true });
  try { return { ...await picImport(E, f, (r.what || r.q) + path.extname(f)), src: c.site }; } finally { if (/^full\./.test(path.basename(f))) fs.rmSync(f, { force: true }); }
}
async function picImport(E, raw, nm) {
  const ext = path.extname(raw).toLowerCase(), id = 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name = path.basename(nm).slice(0, 80);
  if (/^\.(gif|mp4|mov|m4v|webm)$/.test(ext)) {
    const pr0 = await probe(raw).catch(() => ({}));
    if (!pr0.hasVideo) throw new HttpError(422, '밈 파일을 읽지 못했어요. mp4 나 gif 로 바꿔서 올려 주세요.');
    const rel = `${PIC_DIR}/${id}.mp4`, dest = E.p(rel), snd = !!pr0.hasAudio;
    const vf = "fps=30,scale='if(gte(iw,ih),min(1080,iw),-2)':'if(gte(iw,ih),-2,min(1080,ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p";
    const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...(ext === '.gif' ? ['-ignore_loop', '1'] : []), '-i', raw, ...(snd ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']), '-t', '15',
      '-map', '0:v:0', '-map', snd ? '0:a:0' : '1:a:0', '-vf', vf, '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-shortest', '-movflags', '+faststart', dest], { encoding: 'utf8' });
    const pr = r.status === 0 && exists(dest) ? await probe(dest).catch(() => ({})) : {};
    if (!pr.duration) { fs.rmSync(dest, { force: true }); throw new HttpError(422, '밈을 바꾸지 못했어요: ' + lastLines(r.stderr || '')); }
    if (pr.duration >= 0.2) {   // 정말 움직이는 밈
      spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(Math.min(0.5, pr.duration / 2)), '-i', dest, '-frames:v', '1', '-q:v', '3', E.p(`${PIC_DIR}/${id}.jpg`)]);
      return { ok: true, f: rel, w: pr.width || 0, h: pr.height || 0, name, vid: true, len: Math.round(pr.duration * 10) / 10, snd };
    }
    fs.rmSync(dest, { force: true });   // 한 장짜리 GIF → 사진으로
  }
  const png = ext === '.png' || ext === '.gif', rel = `${PIC_DIR}/${id}.${png ? 'png' : 'jpg'}`, dest = E.p(rel);
  let ok = ext !== '.gif' && spawnSync('/usr/bin/sips', ['-s', 'format', png ? 'png' : 'jpeg', ...(png ? [] : ['-s', 'formatOptions', '90']), '-Z', '1600', raw, '--out', dest], { encoding: 'utf8' }).status === 0 && exists(dest);
  if (!ok) ok = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-frames:v', '1', '-vf', "scale='min(1600,iw)':-2", ...(png ? [] : ['-q:v', '2']), dest]).status === 0 && exists(dest);
  if (!ok) { fs.rmSync(dest, { force: true }); throw new HttpError(422, '사진을 읽지 못했어요. jpg 나 png 로 바꿔서 올려 주세요.'); }
  const pr = await probe(dest).catch(() => ({}));
  return { ok: true, f: rel, w: pr.width || 0, h: pr.height || 0, name };
}
function serveFile(req, res, E, rel, dlName = '') {
  const full = path.resolve(E.dir, String(rel || ''));
  if (!rel || !(full === E.dir || full.startsWith(E.dir + path.sep))) throw new HttpError(403, '이 폴더 밖의 파일은 열 수 없어요.');
  let real; try { real = fs.realpathSync(full); } catch { throw new HttpError(404, '파일이 없어요.'); }
  if (!real.startsWith(fs.realpathSync(E.dir) + path.sep)) throw new HttpError(403, '이 폴더 밖의 파일은 열 수 없어요.');
  const st = fs.statSync(real); if (!st.isFile()) throw new HttpError(404, '파일이 아니에요.');
  const type = MIME[path.extname(real).toLowerCase()] || 'application/octet-stream';
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (dlName) h['Content-Disposition'] = `attachment; filename="download${path.extname(real)}"; filename*=UTF-8''${encodeURIComponent(dlName)}`;   // ⑦ 내려받기
  let start = 0, end = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], end); } else { start = Math.max(0, st.size - +m[2]); }
    if (start > end || start >= st.size) { res.writeHead(416, { ...h, 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    code = 206; h['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  h['Content-Length'] = end - start + 1;
  res.writeHead(code, h);
  if (req.method === 'HEAD' || st.size === 0) return res.end();
  fs.createReadStream(real, { start, end }).on('error', () => res.destroy()).pipe(res);
}

async function saveVoice(E, q, req) {
  const idx = +q.get('idx'); let P = null;
  try { P = JSON.parse(fs.readFileSync(E.p('편집/편집계획.json'), 'utf8')); } catch {}
  if (!P || !P.lines?.length) throw new HttpError(400, '대본을 확인한 뒤에 녹음할 수 있어요. 대본 단계에서 "대본 확인 완료 · 계속"을 눌러 주세요.');
  const line = P.lines[idx]; if (!Number.isInteger(idx) || !line) throw new HttpError(400, '줄 번호가 이상해요.');
  const buf = await readBody(req, 60e6); if (buf.length < 200) throw new HttpError(400, '녹음이 비어 있어요. 다시 녹음해 주세요.');
  fs.mkdirSync(E.p('편집/녹음'), { recursive: true });
  const base = String(idx + 1).padStart(2, '0'), raw = E.p('편집/녹음', `${base}.raw`), out = E.p('편집/녹음', `${base}.m4a`);
  fs.writeFileSync(raw, buf);
  try {
    await run(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-i', raw, '-vn', '-ac', '1', '-ar', '44100',
      '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1', '-c:a', 'aac', '-b:a', '128k', out]);
  } catch (e) { throw new HttpError(422, '녹음 파일을 읽지 못했어요: ' + lastLines(e.err)); }
  finally { fs.rmSync(raw, { force: true }); }
  E.s.voices[idx] = { file: `${base}.m4a`, text: line.text }; save(E);
  return { json: { ok: true, file: `${base}.m4a` } };
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin, host = String(req.headers.host || '').toLowerCase();
  const send = (code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  const cors = {};
  if (origin && ORIGINS.has(origin)) Object.assign(cors, { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || 'Content-Type', 'Access-Control-Max-Age': '600',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' });
  const origWrite = res.writeHead.bind(res);
  res.writeHead = (code, h = {}) => origWrite(code, { ...cors, ...h });
  try {
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return send(403, JSON.stringify({ error: '이 주소로는 쓸 수 없어요.' }));
    if (origin && !ORIGINS.has(origin)) return send(403, JSON.stringify({ error: '허용되지 않은 사이트예요.' }));
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const url = new URL(req.url, 'http://127.0.0.1'), key = `${req.method === 'HEAD' ? 'GET' : req.method} ${url.pathname}`;
    if (key === 'GET /file' && !url.searchParams.get('ep') && url.searchParams.get('path')) {   // 그림 도서관·생성 그림 (읽기 전용)
      let real; try { real = resolveReadable(url.searchParams.get('path')); } catch (e) { throw new HttpError(e.code || 403, e.message); }
      if (url.searchParams.get('thumb')) real = await thumbOf(real);
      const ext = path.extname(real).toLowerCase(); res.writeHead(200, { 'Content-Type': ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png', 'Cache-Control': 'no-cache' });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(real).pipe(res);
    }
    if (key === 'GET /cutframe') {   // 장면 편집기: 원본 t초 한 장면 (jpg, 읽기 전용, 0.1초 단위로 남겨 둬요)
      const E = getEp(url.searchParams.get('ep')); let f; try { f = await cutFrame(E, +url.searchParams.get('t')); } catch (e) { throw new HttpError(400, e.message || '장면을 못 뽑았어요.'); }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' }); return req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res);
    }
    if (key === 'GET /kimtitle') {   // 김대리 제목판 미리보기 (jpg, 읽기 전용): 완성본과 같은 코드로 한 장만 그려요
      const E = getEp(url.searchParams.get('ep')), v = k => String(url.searchParams.get(k) || '').trim().slice(0, 30);
      const f = await kimPreview(E, { look: v('look'), l1: v('l1'), l2: v('l2') });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache' }); return req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res);
    }
    if (key === 'GET /intropv') {   // 인트로 스타일 미리보기 (작은 mp4, 읽기 전용): 완성본과 같은 코드로 그려요. 쓴 장면 시각은 머리말로
      const E = getEp(url.searchParams.get('ep')), v = k => String(url.searchParams.get(k) || '').trim().slice(0, 30); let style, look;
      try { style = JSON.parse(url.searchParams.get('style') || '{}'); look = JSON.parse(url.searchParams.get('look') || 'null'); } catch { throw new HttpError(400, '인트로 스타일 값이 잘못됐어요.'); }
      let r; try { r = await introPreview(E, { style, look, l1: v('l1'), l2: v('l2'), part: url.searchParams.get('part') === 'outro' ? 'outro' : 'intro', at: url.searchParams.get('at') }); } catch (e) { throw new HttpError(400, e.message || '미리보기를 못 그렸어요.'); }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-cache', 'X-Intro-Scenes': JSON.stringify({ t: r.scenes.map(s => s.t), dur: r.dur }), 'Access-Control-Expose-Headers': 'X-Intro-Scenes' }); return req.method === 'HEAD' ? res.end() : fs.createReadStream(r.file).pipe(res);
    }
    if (key === 'GET /brand') {   // 채널 로고·배너 문구·핸들 그림 (작업판 인트로·아웃트로 미리보기용, 읽기 전용)
      const E = getEp(url.searchParams.get('ep')), f = brandAssetOf(E, url.searchParams.get('k')); if (!f) throw new HttpError(404, '그림이 없어요.');
      res.writeHead(200, { 'Content-Type': /\.jpe?g$/i.test(f) ? 'image/jpeg' : 'image/png', 'Cache-Control': 'no-cache' }); return req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res);
    }
    if (key === 'GET /file') { const E = getEp(url.searchParams.get('ep')), rel = url.searchParams.get('path'); return serveFile(req, res, E, rel, url.searchParams.get('dl') ? `${sanitize(E.s.title, 60) || E.s.ep}-${path.basename(String(rel || ''))}` : ''); }
    if (key === 'POST /upload') {   // 내 영상 파일 올리기: ~/Desktop/유투브/업로드/ 에 저장하고 그 경로를 소스로 써요
      const name = sanitize(path.basename(String(url.searchParams.get('name') || '')).replace(/\.[^.]+$/, ''), 60) || 'video', ext = (path.extname(String(url.searchParams.get('name') || '')).toLowerCase() || '.mp4');
      if (!/^\.(mp4|mov|m4v|mkv|webm|avi)$/.test(ext)) throw new HttpError(400, '영상 파일(mp4, mov, m4v, mkv, webm, avi)만 올릴 수 있어요.');
      const dir = path.join(HOME_ROOT, '업로드'); fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, ''), dest = path.join(dir, `${stamp}_${name}${ext}`), part = dest + '.part';
      let n = 0; const out = fs.createWriteStream(part);
      try { for await (const c of req) { n += c.length; if (n > 8e9) throw new HttpError(413, '파일이 너무 커요 (8GB 까지).'); if (!out.write(c)) await new Promise(r => out.once('drain', r)); } await new Promise((r, j) => out.end(e => e ? j(e) : r())); }
      catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
      fs.renameSync(part, dest);
      const pr = await probe(dest).catch(() => ({}));
      if (!pr.hasVideo) { fs.rmSync(dest, { force: true }); throw new HttpError(422, '영상 파일을 읽지 못했어요.'); }
      return send(200, JSON.stringify({ ok: true, path: dest, name: path.basename(dest), duration: pr.duration || null, bytes: n }));
    }
    if (key === 'POST /fxpic') {   // 최종 효과에 넣을 사진·밈 올리기: 사진 → 편집/사진/p_<시각>.jpg|png, GIF·짧은 영상 → p_<시각>.mp4 (+ 같은 이름 .jpg 표지)
      const E = getEp(url.searchParams.get('ep'));
      const nm = String(url.searchParams.get('name') || ''), ext = (path.extname(nm).toLowerCase() || '.jpg');
      if (!PIC_EXT.test(ext)) throw new HttpError(400, '사진(jpg·png·webp·heic)이나 밈(gif·mp4·mov·webm)만 올릴 수 있어요.');
      fs.mkdirSync(E.p(PIC_DIR), { recursive: true });
      const raw = E.p(`${PIC_DIR}/up_${Date.now().toString(36)}${ext}`), part = raw + '.part', out = fs.createWriteStream(part); let n = 0;
      try { for await (const c of req) { n += c.length; if (n > 80e6) throw new HttpError(413, '파일이 너무 커요 (80MB 까지).'); if (!out.write(c)) await new Promise(r => out.once('drain', r)); } await new Promise((r, j) => out.end(e => e ? j(e) : r())); }
      catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
      fs.renameSync(part, raw);
      try { return send(200, JSON.stringify(await picImport(E, raw, nm))); } finally { fs.rmSync(raw, { force: true }); }
    }
    if (key === 'GET /sfx') {   // 효과음 목록: 기본 소리 + ~/Desktop/유투브/소리/효과음 에 넣은 내 소리
      fs.mkdirSync(sfxDir(HOME_ROOT), { recursive: true });
      return send(200, JSON.stringify({ ok: true, dir: sfxDir(HOME_ROOT), list: sfxList(HOME_ROOT) }));
    }
    if (key === 'GET /sfxfile') {   // 효과음 듣기 (읽기 전용, 기본 소리는 처음에 만들어 둬요)
      const f = await sfxFile(HOME_ROOT, String(url.searchParams.get('name') || '')); if (!f) throw new HttpError(404, '그 효과음이 없어요.');
      return serveFile(req, res, { dir: path.dirname(f) }, path.basename(f));
    }
    if (key === 'POST /sfxup') {   // 내 효과음 올리기 → 소리/효과음/<이름> (mp3·wav·m4a…, 10MB 까지)
      const nm = path.basename(String(url.searchParams.get('name') || '')).replace(/[\/:*?"<>|]/g, '').slice(0, 80);
      if (!nm || !SFX_EXT.test(nm)) throw new HttpError(400, '소리 파일(mp3·wav·m4a·aac·ogg)만 올릴 수 있어요.');
      const dir = sfxDir(HOME_ROOT); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, nm), part = f + '.part', out = fs.createWriteStream(part); let n = 0;
      try { for await (const c of req) { n += c.length; if (n > 10e6) throw new HttpError(413, '소리 파일이 너무 커요 (10MB 까지).'); if (!out.write(c)) await new Promise(r => out.once('drain', r)); } await new Promise((r, j) => out.end(e => e ? j(e) : r())); }
      catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
      fs.renameSync(part, f); return send(200, JSON.stringify({ ok: true, id: nm }));
    }
    if (key === 'GET /memes') {   // 밈 서랍: ~/Desktop/유투브/밈 폴더 (Finder 로 넣어도 되고, 작업판 '⭐ 밈 서랍에 넣기'로도)
      fs.mkdirSync(MEME_DIR, { recursive: true });
      const list = fs.readdirSync(MEME_DIR).filter(f => !f.startsWith('.') && PIC_EXT.test(path.extname(f).toLowerCase())).map(f => { const st = fs.statSync(path.join(MEME_DIR, f)); return { name: f, t: st.mtimeMs, size: st.size, kind: /\.(mp4|mov|m4v|webm)$/i.test(f) ? 'vid' : /\.gif$/i.test(f) ? 'gif' : 'img' }; })
        .sort((a, b) => b.t - a.t).slice(0, 300);
      return send(200, JSON.stringify({ ok: true, dir: MEME_DIR, list }));
    }
    if (key === 'POST /picfind') {   // "하빕" 처럼 적으면 사진을 찾아 이 에피소드에 바로 넣기 (1등 하나 + 나머지는 후보)
      const E = getEp(url.searchParams.get('ep')), q = String(url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!q) throw new HttpError(400, '찾을 사진을 적어 주세요.');
      if (picFinding.has(E.dir)) throw new HttpError(409, '다른 사진을 찾는 중이에요. 끝나면 다시 눌러 주세요.');
      picFinding.add(E.dir);
      try {
        const id = 'q' + Date.now().toString(36), dir = E.p(`${FIND_DIR}/${id}`);
        for (const f of exists(E.p(FIND_DIR)) ? fs.readdirSync(E.p(FIND_DIR)).filter(x => /^q\w+$/.test(x)).sort().slice(0, -4) : []) fs.rmSync(E.p(`${FIND_DIR}/${f}`), { recursive: true, force: true });   // 후보 그림은 최근 5번만
        const r = await findPics({ q, title: E.s.title || '', dir, ctx: { log() {}, aborted: () => false, setChild() {} } });
        let pic = null, used = -1;
        for (const n of r.picks) { pic = await picFromFind(E, dir, r, n, false).catch(() => null); if (pic) { used = n; break; } }
        const order = [...r.picks, ...r.list.map((_, i) => i).filter(i => !r.picks.includes(i))];
        return send(200, JSON.stringify({ ok: true, id, q, what: r.what, pic, used, note: pic ? '' : r.note || '고른 사진을 내려받지 못했어요. 아래에서 다른 사진을 눌러 주세요.', list: order.map(n => ({ n, title: r.list[n].title, site: r.list[n].site, img: `${FIND_DIR}/${id}/${n}.jpg`, good: r.picks.includes(n) })) }));
      } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, e.message || '사진을 찾지 못했어요.'); } finally { picFinding.delete(E.dir); }
    }
    if (key === 'POST /picfinduse') {   // 찾은 후보 중 하나를 골라 넣기 (주소는 실행기가 갖고 있는 목록에서만)
      const E = getEp(url.searchParams.get('ep')), id = String(url.searchParams.get('id') || ''), n = +url.searchParams.get('n'), dir = E.p(`${FIND_DIR}/${id}`);
      if (!/^q[a-z0-9]+$/.test(id) || !exists(path.join(dir, 'list.json'))) throw new HttpError(404, '찾아 둔 사진이 없어요. 다시 찾아 주세요.');
      const r = JSON.parse(fs.readFileSync(path.join(dir, 'list.json'), 'utf8')); if (!r.list[n]) throw new HttpError(404, '그 사진이 없어요.');
      return send(200, JSON.stringify(await picFromFind(E, dir, r, n, true)));
    }
    if (key === 'GET /memefile') {   // 밈 서랍 파일 보기 (읽기 전용)
      const f = path.basename(String(url.searchParams.get('name') || '')); if (!f || !PIC_EXT.test(path.extname(f).toLowerCase())) throw new HttpError(400, '밈 파일 이름이 이상해요.');
      return serveFile(req, res, { dir: MEME_DIR }, f);
    }
    if (key === 'POST /memeuse') {   // 밈 서랍의 파일을 이 에피소드 편집/사진 으로 가져오기 (/fxpic 과 같은 답)
      const E = getEp(url.searchParams.get('ep')), f = path.basename(String(url.searchParams.get('name') || ''));
      const src = path.join(MEME_DIR, f); if (!f || !PIC_EXT.test(path.extname(f).toLowerCase()) || !exists(src)) throw new HttpError(404, '밈 서랍에 그 파일이 없어요.');
      fs.mkdirSync(E.p(PIC_DIR), { recursive: true });
      return send(200, JSON.stringify(await picImport(E, src, f)));
    }
    if (key === 'POST /memesave') {   // 이 에피소드에 넣은 사진·밈을 밈 서랍에 넣어 두기 (다른 영상에서도 쓰게)
      const E = getEp(url.searchParams.get('ep')), rel = String(url.searchParams.get('f') || '');
      if (!/^편집\/사진\/p_\w+\.(jpg|png|mp4)$/.test(rel) || !exists(E.p(rel))) throw new HttpError(404, '그 사진이 없어요.');
      fs.mkdirSync(MEME_DIR, { recursive: true });
      const ext = path.extname(rel), base = sanitize(String(url.searchParams.get('name') || '').replace(/\.[^.]+$/, ''), 40).replace(/[\\/:]/g, '') || 'meme';
      let name = base + ext; for (let k = 2; exists(path.join(MEME_DIR, name)); k++) name = `${base} ${k}${ext}`;
      fs.copyFileSync(E.p(rel), path.join(MEME_DIR, name));
      return send(200, JSON.stringify({ ok: true, name }));
    }
    if (key === 'POST /thumbimg') {   // 썸네일에 쓸 내 이미지 올리기: 에피소드 편집/내썸네일.jpg 로 (사진은 jpg 로 바꾸고 긴 변 2400px)
      const E = getEp(url.searchParams.get('ep'));
      if (E.running === 'aithumb') throw new HttpError(409, '썸네일을 만드는 중이에요. 끝난 뒤에 올려 주세요.');
      const nm = String(url.searchParams.get('name') || ''), ext = (path.extname(nm).toLowerCase() || '.jpg');
      if (!/^\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?|avif)$/.test(ext)) throw new HttpError(400, '사진 파일(jpg, png, webp, heic)만 올릴 수 있어요.');
      fs.mkdirSync(E.p('편집'), { recursive: true });
      const raw = E.p('편집/내썸네일_원본' + ext), part = raw + '.part', out = fs.createWriteStream(part); let n = 0;
      try { for await (const c of req) { n += c.length; if (n > 40e6) throw new HttpError(413, '사진이 너무 커요 (40MB 까지).'); if (!out.write(c)) await new Promise(r => out.once('drain', r)); } await new Promise((r, j) => out.end(e => e ? j(e) : r())); }
      catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
      fs.renameSync(part, raw);
      const dest = E.p(THUMB_IMG), tmpJ = dest + '.new.jpg';
      let ok = spawnSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', '-Z', '2400', raw, '--out', tmpJ], { encoding: 'utf8' }).status === 0 && exists(tmpJ);
      if (!ok) ok = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-frames:v', '1', '-vf', "scale='min(2400,iw)':-2", '-q:v', '2', tmpJ]).status === 0 && exists(tmpJ);
      fs.rmSync(raw, { force: true });
      if (!ok) { fs.rmSync(tmpJ, { force: true }); throw new HttpError(422, '사진을 읽지 못했어요. jpg 나 png 로 바꿔서 올려 주세요.'); }
      { const up = dest + '.up.jpg';   // 휴대폰 사진의 '돌려 보기' 표시를 실제 방향으로 굳혀요 (가로·세로 크기도 맞게)
        if (spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', tmpJ, '-frames:v', '1', '-q:v', '2', up]).status === 0 && exists(up)) fs.renameSync(up, tmpJ); else fs.rmSync(up, { force: true }); }
      fs.renameSync(tmpJ, dest);
      const g = spawnSync('/usr/bin/sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', dest], { encoding: 'utf8' }).stdout || '';
      E.s.thumbImgInfo = { w: +(/pixelWidth:\s*(\d+)/.exec(g) || [])[1] || 0, h: +(/pixelHeight:\s*(\d+)/.exec(g) || [])[1] || 0, name: path.basename(nm).slice(0, 80) };
      E.s.thumbText = { ...(E.s.thumbText || {}), img: true }; save(E);
      return send(200, JSON.stringify({ ok: true, ...thumbImgOf(E) }));
    }
    if (key === 'POST /vo/sample') {   // 내 목소리 녹음 저장: ~/Desktop/유투브/소리/내목소리/sample-ko|en.wav (본문 = 녹음 파일, ?lang=ko|en&text= 읽은 글)
      const buf = await readBody(req, 20e6);
      let j; try { j = await saveSample(HOME_ROOT, buf, url.searchParams.get('text'), url.searchParams.get('lang') || 'ko'); } catch (e) { if (e instanceof StepError) throw new HttpError(400, e.message); throw e; }
      return send(200, JSON.stringify({ ok: true, ...j }));
    }
    if (key === 'GET /vo/samplefile') {
      const lang = url.searchParams.get('lang') || 'ko';
      if (!SAMPLE_LANGS.includes(lang) || !readSamples(HOME_ROOT)[lang]) throw new HttpError(404, '저장한 녹음이 없어요.');
      return serveFile(req, res, { dir: sampleDir(HOME_ROOT) }, `sample-${lang}.wav`);
    }
    if (key === 'POST /voice') { const r = await saveVoice(getEp(url.searchParams.get('ep')), url.searchParams, req); return send(200, JSON.stringify(r.json)); }
    const rm = /^\/ref\/([\w-]{11})(\/file)?$/.exec(url.pathname);
    if (rm && req.method !== 'POST') {
      if (rm[2]) return serveFile(req, res, { dir: refDir(rm[1]) }, url.searchParams.get('path'));
      const a = readRefAnalysis(rm[1], refKind(String(url.searchParams.get('channel') || 'yt-wrestling')));
      if (!a) throw new HttpError(404, '아직 분석하지 않았어요.');
      return send(200, JSON.stringify({ ok: true, analysis: a }));
    }
    const lm = /^\/lf\/([^/]+)\/file$/.exec(url.pathname);
    if (lm && (req.method === 'GET' || req.method === 'HEAD')) { let dir; try { dir = LF.dirOf(decodeURIComponent(lm[1])); } catch (e) { throw new HttpError(404, e.message); } return serveFile(req, res, { dir }, url.searchParams.get('path'), url.searchParams.get('dl') ? path.basename(String(url.searchParams.get('path') || '')) : undefined); }
    const pt = /^\/pl\/([^/]+)\/thumbhtml$/.exec(url.pathname);
    if (pt && req.method === 'GET') { let t = {}; try { t = JSON.parse(url.searchParams.get('t') || '{}'); } catch {} let html; try { html = PL.thumbPreview(decodeURIComponent(pt[1]), t); } catch (e) { throw new HttpError(404, e.message); } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(html); }
    const xm = /^\/fxv\/([^/]+)\/file$/.exec(url.pathname);
    if (xm && (req.method === 'GET' || req.method === 'HEAD')) { let dir; try { dir = FXV.dirOf(decodeURIComponent(xm[1])); } catch (e) { throw new HttpError(404, e.message); } return serveFile(req, res, { dir }, url.searchParams.get('path'), url.searchParams.get('dl') ? path.basename(String(url.searchParams.get('path') || '')) : ''); }
    const pm = /^\/pl\/([^/]+)\/file$/.exec(url.pathname);
    if (pm && (req.method === 'GET' || req.method === 'HEAD')) { let dir; try { dir = PL.dirOf(decodeURIComponent(pm[1])); } catch (e) { throw new HttpError(404, e.message); } return serveFile(req, res, { dir }, url.searchParams.get('path'), url.searchParams.get('dl') ? path.basename(String(url.searchParams.get('path') || '')) : ''); }
    const hm = /^\/hl\/([^/]+)\/file$/.exec(url.pathname);
    if (hm && key === 'GET /hl/' + hm[1] + '/file') { let id; try { id = decodeURIComponent(hm[1]); } catch { throw new HttpError(400, '주소가 이상해요.'); } return serveFile(req, res, { dir: getHL(id).dir }, url.searchParams.get('path')); }
    let fn = routes[key];
    if (!fn && url.pathname.startsWith('/fxv/')) fn = async ({ body }) => { let r; try { r = await FXV.route(req.method === 'HEAD' ? 'GET' : req.method, url.pathname, body); } catch (e) { if (e.code >= 400 && e.code < 500) throw new HttpError(e.code, e.message); throw e; } if (!r) throw new HttpError(404, '없는 주소예요: ' + url.pathname); return r; };
    if (!fn && url.pathname.startsWith('/pl/')) fn = async ({ body }) => { let r; try { r = await PL.route(req.method === 'HEAD' ? 'GET' : req.method, url.pathname, body); } catch (e) { if (e.code === 400) throw new HttpError(400, e.message); throw e; } if (!r) throw new HttpError(404, '없는 주소예요: ' + url.pathname); return r; };
    if (!fn && url.pathname.startsWith('/series/')) fn = async ({ body, q }) => { let r; try { r = await SR.route(req.method === 'HEAD' ? 'GET' : req.method, url.pathname, body, q); } catch (e) { if (e.code === 400) throw new HttpError(400, e.message); throw e; } if (!r) throw new HttpError(404, '없는 주소예요: ' + url.pathname); return r; };
    if (!fn && url.pathname.startsWith('/lf/')) fn = async ({ body }) => { let r; try { r = await LF.route(req.method === 'HEAD' ? 'GET' : req.method, url.pathname, body); } catch (e) { if (e.code === 400) throw new HttpError(400, e.message); throw e; } if (!r) throw new HttpError(404, '없는 주소예요: ' + url.pathname); return r; };
    if (!fn && url.pathname.startsWith('/hl/')) fn = async ({ body }) => { const r = await hlDynamic(req.method === 'HEAD' ? 'GET' : req.method, url, body); if (!r) throw new HttpError(404, '없는 주소예요: ' + url.pathname); return r; };
    if (!fn) throw new HttpError(404, '없는 주소예요: ' + url.pathname);
    if (closing && req.method === 'POST') throw new HttpError(503, '실행기를 새 버전으로 바꾸는 중이에요. 5초 뒤에 다시 눌러 주세요.');
    let body = {};
    if (req.method === 'POST') { const raw = (await readBody(req, 1e6)).toString('utf8'); try { body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, '요청이 JSON 이 아니에요.'); } }
    const r = await fn({ body, q: url.searchParams });
    if (r.json) return send(200, JSON.stringify(r.json));
    return send(200, r.text ?? '', 'text/plain; charset=utf-8');
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (e instanceof HttpError) return send(e.code, JSON.stringify({ error: e.message }));
    console.error(e); send(500, JSON.stringify({ error: '실행기 안에서 오류가 났어요: ' + e.message }));
  }
});

loadAll();
setInterval(() => { try { AUTO.tick(); } catch (e) { console.error('지속 모드:', e.message); } }, 2000).unref();
setTimeout(keepTick, 1500); setInterval(keepTick, 5000).unref();
// 알아서 업데이트: 자동실행(launchd)으로 켜져 있으면 1분 뒤, 그다음 10분마다 GitHub 최신 실행기를 확인해서 일이 없을 때 바꾸고 다시 켜요
if (process.env.XPC_SERVICE_NAME && process.env.XPC_SERVICE_NAME.includes('digitalstudio')) {
  const newerOut = async () => { try { const r = await fetch('https://api.github.com/repos/DigitalDanie1/digitalstudio/commits/main', { headers: { 'User-Agent': 'fieldnote-runner' } }); return r.ok && String((await r.json()).sha || '').slice(0, 7) !== VERSION; } catch { return false; } };
  const autoUpdate = async () => { try { const r = await routes['POST /update']({ body: {}, q: new URLSearchParams() }); if (r && r.json && r.json.to) console.log(`자동 업데이트: ${r.json.from} -> ${r.json.to}`); } catch (e) { if (e.code === 409) wantUpdate = await newerOut(); else console.log('자동 업데이트 못 함: ' + e.message); } };
  setTimeout(autoUpdate, 60e3); setInterval(autoUpdate, 10 * 60e3);
}
// 실행기가 켜져 있는 동안 맥이 스스로 잠들지 않게 (화면은 꺼져도 돼요). 실행기를 끄면 같이 풀려요.
if (process.platform === 'darwin') { try { spawn('/usr/bin/caffeinate', ['-i', '-s', '-w', String(process.pid)], { stdio: 'ignore', detached: true }).unref(); } catch {} }
server.listen(PORT, '127.0.0.1', () => console.log(`실행기 주소 http://127.0.0.1:${PORT} · 에피소드 폴더 ${DATA}${process.env.ANTHROPIC_API_KEY ? ' · 대본 AI 켜짐' : ''}`));
const bye = () => { quitting = true; for (const J of voJobs.values()) { J.ctrl.aborted = true; try { J.ctrl.child?.kill('SIGTERM'); } catch {} } stopPrepare(); shutdownImages(); try { PL.shutdown(); } catch {} try { FXV.shutdown(); } catch {} try { LF.shutdown(); } catch {} try { SR.shutdown(); } catch {} try { if (pvJob) { pvJob.ctrl.aborted = true; pvJob.ctrl.child?.kill('SIGTERM'); } } catch {} HL.shutdown(); for (const E of episodes.values()) { E.ctrl.aborted = true; try { E.ctrl.child?.kill('SIGTERM'); } catch {} } setTimeout(() => process.exit(0), 300); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);

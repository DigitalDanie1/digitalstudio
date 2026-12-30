# FIELDNOTE 작업 규칙 (여러 Claude 세션이 같이 고쳐요)

- 고치기 전에 `git pull --rebase`. 올릴 때는 커밋한 뒤 `npm run ready` → 통과하면 `git push origin HEAD:main`.
  - `npm run ready` 가 최신 main 위로 옮기고, 겹친 `API_LEVEL` 번호(내가 더한 줄의 `runnerApi >= N`·`NEED = N`·`api N` 까지)·`?v=`·FILES·`vercel.json` 을 알아서 맞춘 뒤 검사까지 돌려요. 진짜 코드가 부딪히면 원래대로 되돌리고 파일을 알려 줘요.
  - 손으로 할 때는 올리기 직전에 다시 `git pull --rebase` 하고 `npm run check` 가 통과해야 push.
  - `npm run check | tail` 처럼 파이프로 이으면 실패해도 통과처럼 보여요. 파이프 없이 돌리거나 `set -o pipefail`.
  - Vercel 도 배포 때 `npm run check` 를 먼저 돌려요 (package.json 의 vercel-build). 걸리면 배포가 멈추고 사이트는 예전 그대로예요.
- `outputs/fieldnote-studio.html` 에 새 `<script>`·`<link>` 파일을 넣으면 `vercel.json` rewrites 에 같은 경로를 꼭 추가 (안 하면 사이트에서 404, 빈 화면).
  - 스크립트를 바꾸면 `?v=` 값이 바뀌어야 해요 (브라우저 캐시). `npm run ready` 가 파일 내용으로 매겨요.
- 실행기(runner/) 에 새 파일을 만들면 세 군데 목록에 같이 넣어요: `runner/설치·업데이트.command` 의 FILES, `runner/server.mjs` `/update` 의 FILES, (검사가 확인해요).
- 실행기 기능을 바꾸면 `runner/server.mjs` 의 `API_LEVEL` 을 1 올리고 주석 맨 앞에 무엇이 바뀌었는지 써요. 다른 세션과 겹치면 `npm run ready` 가 번호를 다시 매겨요.
- 전체 시험: `npm test` (ffmpeg 필요, 서로 상관없는 것끼리 동시에). 하나만: `node scripts/test-all.mjs mots`. 새 시험은 `scripts/test-이름.mjs` 로 만들면 저절로 들어가요. 포트는 고정하지 말고 빈 포트를 쓰고, 걸린 시간으로 합격을 정하지 마세요. 기능을 바꿔서 시험이 틀리게 되면 시험도 같이 고쳐요.
- 맥에 실행기를 올리는 건 사이트의 '실행기 업데이트' 버튼 (POST /update) 이 GitHub main 을 받아요. 맥마다 한 번 `유튜브 로그인 연결.command` 가 필요해요 (YouTube 봇 확인 차단).
- 사용자 결정 (바꾸지 말 것): 자막 입히기 단계는 꺼 둠, 실행기 AI 는 맥의 Claude Code (API 키 없음).
- 💬 수다 리액션(yt-talk) 모양은 2026-12-24 Daniel 확정 (품바 김민석 편 = `레퍼런스/32BtVOUel_U/수다리액션_확정견본.mp4`): 검은 바탕 둥근 카드 + 위 제목 2줄(흰·초록) + 쌓이는 핵심어 자막 + ■ 암전 펀치 + 끝은 괄호 한마디와 노란 ㅋ 하나씩 셋(ㅋ 홍수 아님) + 인트로·아웃트로·BGM 없음. 바꾸려면 먼저 Daniel 에게 물어요. 잠금 검사: `node scripts/test-talk-card.mjs --no-render` (npm test 에 포함).
- 💬 토크 티키타카(내장 레퍼런스 40bZ2B6srcs, 2026-12-30 Daniel)는 수다 리액션과 같은 카드 틀에 `st.tiki` 만 더한 형제예요. 티키타카를 고칠 때 수다 리액션 확정 모양이 바뀌면 안 돼요. 자막 자리는 `tikiGeo` 한 곳(완성본·미리보기 공용).
- 토크(수다 리액션·티키타카)의 인트로·아웃트로는 기본이 '없음'(확정)이고, 작업판에서 스타일을 고르거나 글을 적은 쪽만 붙어요 (api 189, 2026-12-30 Daniel). 인트로는 `INTRO_STYLES`, 아웃트로는 `OUTRO_STYLES`, 작업판 카드는 `INTRO_ST`·`OUTRO_ST` 와 id·이름이 같아야 해요. 완성본과 미리보기는 `renderIntroStyle` 한 곳에서 그려요.

// ===== YouTube '🎵 플레이리스트' (2026-12-01) — 5단계, 맥 실행기(/pl/*)가 진짜로 만들어요 =====
// 1. 플레이리스트 유튜브 링크 → 곡 목록 + 음악 준비
// 2. 경기 영상 링크 → 구간 받기 (출처 위험도: ✅ 내 촬영·허락·CC·스톡 / ⚠️ 대학·NCAA / ❌ 유료 중계·프로 단체·재업로드 = 안 받음)
// 3. 경기 영상 재편집 (다르게): 3~6초 조각마다 확대·속도·색·좌우를 바꾸고 섞기. 누를 때마다 다른 조합
// 4. 둘이 합치기: 음악 길이만큼 영상 반복 + 곡 제목 자막 (30초 미리보기 → 전체)
// 5. 롱폼 썸네일 1280x720: 3단 원색 (노랑 후킹 12자 / 액션|리액션 / 빨강·파랑 반전 16자)
// 작업은 맥의 ~/Desktop/유투브/플레이리스트/<id>/ 에 있어요. 이 브라우저는 지금 고른 작업 id만 기억해요 (db.ytPlaylists[채널].jobId).
(function () {
  const st = document.createElement('style');
  st.textContent = `.ypl{display:flex;flex-direction:column;gap:12px}.ypl-step{border:1px solid var(--line);border-radius:10px;background:var(--panel);padding:14px 16px}
.ypl-step.off{opacity:.55}.ypl-sh{display:flex;align-items:center;gap:10px;margin-bottom:6px}.ypl-num{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;background:#242a24;color:var(--lime);flex-shrink:0}
.ypl-step.done .ypl-num{background:var(--lime);color:#14200e}.ypl-sh h3{font-size:14px;margin:0}.ypl-badge{margin-left:auto;font-size:11px;color:var(--muted)}
.ypl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}.ypl-grid label,.ypl-lab{font-size:11px;color:var(--muted);display:flex;flex-direction:column;gap:4px}
.ypl-list{list-style:none;margin:6px 0;padding:0;display:flex;flex-direction:column;gap:6px}
.ypl-tr{display:grid;grid-template-columns:26px minmax(0,2fr) minmax(0,1fr) 70px 22px;gap:6px;align-items:center}.ypl-n{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.ypl-cl{display:grid;grid-template-columns:22px minmax(0,2fr) minmax(0,1.3fr) 96px minmax(0,1.4fr) 22px;gap:6px;align-items:center;padding:6px 0 6px 8px}.ypl-why{grid-column:2/-1;margin-top:-2px}
.ypl-run{font-size:12px;margin:8px 0 0;padding:8px 10px;border-radius:7px;background:#101318;border:1px solid var(--line)}.ypl-bar{height:4px;background:#242930;border-radius:3px;margin-top:6px;overflow:hidden}.ypl-bar i{display:block;height:100%;background:var(--lime)}
.ypl video{width:100%;max-width:640px;border-radius:8px;background:#000;margin-top:8px}.ypl-frames{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:6px;margin:8px 0}
.ypl-fr{position:relative;border:2px solid transparent;border-radius:6px;padding:0;overflow:hidden;background:#000}.ypl-fr img{width:100%;display:block}.ypl-fr.l{border-color:var(--orange)}.ypl-fr.r{border-color:#4aa3ff}
.ypl-fr span{position:absolute;left:4px;top:4px;font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;background:#000c;color:#fff}
.ypl-thumb{width:100%;max-width:640px;border-radius:8px;margin-top:8px;display:block}.ypl-mock{max-width:640px;aspect-ratio:16/9;display:grid;grid-template-rows:22% 56% 22%;border-radius:8px;overflow:hidden;margin-top:8px}
.ypl-mock .t{background:#FFE600;color:#000;display:grid;place-items:center;font-weight:900;font-size:clamp(16px,3.6vw,34px);letter-spacing:-1px}.ypl-mock .m{display:grid;grid-template-columns:1fr 4px 1fr;background:#fff}.ypl-mock .m div{background:#222 center/cover}
.ypl-mock .b{display:grid;place-items:center;color:#fff;font-weight:900;font-size:clamp(14px,3vw,28px);-webkit-text-stroke:1.5px #000;paint-order:stroke fill}
.ypl-tfs{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;margin-top:8px}.ypl-tf{display:flex;flex-direction:column;gap:4px;text-align:left;padding:8px;border:1px solid var(--line);border-radius:9px;background:#101318}.ypl-tf.on{border-color:var(--lime);box-shadow:0 0 0 1px var(--lime)}.ypl-tf b{font-size:12px}.ypl-tfm{position:relative;display:block;width:100%;aspect-ratio:16/9;border-radius:5px;overflow:hidden;background:#000}.ypl-tfm i{display:block}.ypl-pv{position:relative;display:block;width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:6px;background:#000}.ypl-pv iframe{position:absolute;left:0;top:0;width:1280px;height:720px;border:0;transform-origin:0 0;pointer-events:none}.ypl-live{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:14px;margin-top:12px;align-items:start}.ypl-live-form{display:flex;flex-direction:column;gap:8px}.ypl-live-form label{font-size:11px;color:var(--muted);display:flex;flex-direction:column;gap:4px}@media(max-width:820px){.ypl-live{grid-template-columns:1fr}}.ypl-drag{position:absolute;left:0;right:0;top:0;aspect-ratio:16/9;cursor:move;touch-action:none;border-radius:6px}.ypl-drag:hover{outline:2px dashed var(--lime);outline-offset:-2px}.ypl-posbox{border:1px solid var(--line);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px}.ypl-pos{display:grid;grid-template-columns:52px repeat(3,minmax(0,1fr));gap:6px;align-items:center}.ypl-pos label{display:flex;flex-direction:column;gap:2px;font-size:10px}.ypl-pos input{width:100%;accent-color:var(--lime)}.ypl-tfv{position:relative;display:block;width:100%;aspect-ratio:16/9;border-radius:6px;overflow:hidden;background:#000}.ypl-tfv>a,.ypl-tfv>img{display:block;width:100%;height:100%}.ypl-tfv img{width:100%;height:100%;object-fit:cover;display:block}.ypl-tfv>.ypl-pv{position:absolute;inset:0}.ypl-tag{position:absolute;left:6px;top:6px;font-size:10px;font-weight:700;padding:1px 6px;border-radius:4px;background:#000c;color:#fff;pointer-events:none}.ypl-inset{position:absolute;right:6px;bottom:6px;width:42%;border:2px solid var(--lime);border-radius:6px;overflow:hidden;box-shadow:0 4px 14px #000a;background:#000}.ypl-inset em{position:absolute;left:4px;bottom:3px;font-size:9px;font-style:normal;font-weight:700;color:#14200e;background:var(--lime);padding:0 4px;border-radius:3px}.ypl-inset .ypl-pv{border-radius:0}.ypl-reflab{line-height:1.35}.ypl-more{display:flex;gap:4px}.ypl-more img{width:64px;aspect-ratio:16/9;object-fit:cover;border-radius:4px;display:block}.ypl-cnt{font-size:10px}.ypl-cnt.bad{color:var(--red)}
@media(max-width:720px){.ypl-tr{grid-template-columns:24px 1fr 70px 22px}.ypl-tr .ypl-art{display:none}.ypl-cl{grid-template-columns:22px 1fr 22px}.ypl-cl>*:not(.ypl-risk):not([data-ypl-cdel]){grid-column:2/3}}`;
  document.head.appendChild(st);

  const API = 53;
  const KINDS = [
    { id: 'own', label: '내가 찍은 영상', risk: 'ok', why: '100% 내 것. 가장 좋아요.' },
    { id: 'permission', label: '허락받은 영상', risk: 'ok', why: '허락 답장을 캡처해서 보관하세요.' },
    { id: 'cc', label: 'CC 라이선스 영상', risk: 'ok', why: '설명란에 원본 채널을 꼭 적어요.' },
    { id: 'stock', label: '유료 스톡 영상', risk: 'ok', why: '라이선스 범위 안에서 써요.' },
    { id: 'college', label: '대학팀·NCAA 공식', risk: 'warn', why: '클레임·차단이 올 수 있어요. 허락받으면 ✅로 바꾸세요.' },
    { id: 'flo', label: 'FloWrestling 등 유료 중계', risk: 'bad', why: '돈 버는 중계라 삭제 요청이 적극적이에요. 실행기가 안 받아요.' },
    { id: 'pro', label: 'WWE·UFC 프로 단체', risk: 'bad', why: '저작권 경고 위험이 커요. 실행기가 안 받아요.' },
    { id: 'reupload', label: '재업로드 채널', risk: 'bad', why: '원본 채널을 찾아 주세요. 실행기가 안 받아요.' },
  ];
  const KIND = Object.fromEntries(KINDS.map(k => [k.id, k]));
  const RISK = { ok: ['✅', 'var(--green)'], warn: ['⚠️', 'var(--orange)'], bad: ['❌', 'var(--red)'] };
  const STYLES = [['mix', '🎲 섞기'], ['cinema', '🎬 시네마'], ['bw', '🎞️ 흑백 필름'], ['hype', '⚡ 하이프']];
  const KFONTS = [['paperlogy', '페이퍼로지 블랙'], ['jalnan', '여기어때 잘난체'], ['aggro', 'SB 어그로체'], ['gmarket', 'G마켓 산스 볼드'], ['chab', '롯데리아 촵땡겨체'], ['ssurround', '카페24 써라운드'], ['monsori', '티몬 몬소리'], ['scoredream', '에스코어 드림 블랙'],
    ['blackhan', '검은고딕'], ['bagel', '베이글 (둥글고 두껍게)'], ['dohyeon', '배민 도현'], ['jua', '배민 주아'], ['gugi', '구기'], ['bwpicture', '흑백사진'], ['dokdo', '동해 독도 (붓글씨)'], ['gothica1', '고딕 A1 블랙']];
  const LFONTS = [['', '구도 기본'], ['none', '한글 글꼴 그대로'], ['graduate', 'Graduate · 대학 스포츠 슬랩'], ['bebas', 'Bebas Neue · 좁고 높게'], ['anton', 'Anton · 두껍고 좁게'], ['oswald', 'Oswald Bold'], ['teko', 'Teko · 스포츠 중계'], ['archivo', 'Archivo Black · 넓고 두껍게'], ['bungee', 'Bungee · 간판'], ['russo', 'Russo One · 격투 게임'], ['blackops', 'Black Ops One · 스텐실'], ['alfaslab', 'Alfa Slab · 포스터'], ['montserrat', 'Montserrat · 깔끔한 포스터'], ['poppins', 'Poppins · 둥근 굵게']];
  const SCHEMES = [['matstory', 'MAT STORY 채널 색 (크림 · 빨강 테이프)'], ['vivid', '원색 (노랑 · 빨강 · 파랑)']];
  const COLORS = [['yellow', '노랑'], ['red', '빨강'], ['blue', '파랑'], ['white', '흰색'], ['green', '초록']];
  const PREVIEW_API = 61;
  // 썸네일 구도 · 레퍼런스: Mario Joos '15 thumbnail formats' / Kash '20 title + thumbnail formats'
  const XREF = { mario: 'https://x.com/MarioJoos/status/2126740929394462798', kash: 'https://x.com/designbykashyap/status/2126452347127927207', yt: 'https://www.youtube.com/results?search_query=workout+wrestling+music', money: 'https://www.youtube.com/watch?v=zMm5QNQ1o2A' };
  const TF = [
    { id: 'splitword', refs: [{ img: 'ref-zMm5QNQ1o2A', vid: 'zMm5QNQ1o2A', label: 'Money Comics · WE WANT LONG · 9.7만' }], pl: true, name: '큰 단어 쪼개기 (LO | NG)', two: false, top: 10, bottom: 40, ref: 'money', tip: '거대한 단어를 양옆으로 쪼개고 가운데 인물. 아래 PLAYLIST + 한 줄 ([[강조]]). 나누는 곳은 / 로', a: '메인 장면 (인물이 가운데)', ph: ['JUST/SHOOT', '퇴근하고 매트로, we want [[JUST WRESTLE]]'] },
    { id: 'sidestack', refs: [{ img: 'ref-KrrIRKTljs4', vid: 'KrrIRKTljs4', label: 'WRESTLINGG · NEVER GIVE UP · 20.7만' }], pl: true, name: '옆 세로 문구 (NEVER / GIVE / UP)', two: false, top: 16, bottom: 24, ref: 'yt', tip: '인물은 왼쪽, 오른쪽에 짧은 단어 3줄. 마지막 줄만 강조 색', a: '메인 장면 (인물이 왼쪽)', ph: ['NEVER GIVE UP', 'WRESTLING WORKOUT MIX'] },
    { id: 'glowtitle', refs: [{ img: 'ref-lqjraJPV0nE', vid: 'lqjraJPV0nE', label: 'USA Wrestling Pump Up · PRAY FOR EM · 11.9만' }], pl: true, name: '빛나는 기울임 제목', two: false, top: 14, bottom: 20, ref: 'yt', tip: '어두운 장면 + 빛나는 기울임 제목 (PRAY FOR EM). 강조 색이 빛 색', a: '메인 장면', ph: ['JUST SHOOT', '1 HOUR PLAYLIST'] },
    { id: 'tier3', refs: [{ img: 'mock-saitiev', vid: '', label: 'MAT STORY 시안 · 3단 원색' }, { img: 'mock-first-spar', vid: '', label: 'MAT STORY 시안' }], name: '3단 원색', two: true, top: 12, bottom: 16, ref: '', tip: '노랑 후킹 / 액션 | 리액션 / 빨강·파랑 반전. 기본 추천', a: '왼쪽 · 액션', b: '오른쪽 · 리액션 (표정)', ph: ['태클 한 번에 끝', '상대는 일어나지 못했다'] },
    { id: 'leadtext', refs: [{ img: 'ref-PHE67B4sOoA', vid: 'PHE67B4sOoA', label: 'SKLIKE · 국대 훈련을 일반인이 받는다면? · 1.5만' }], name: '리드 문구 + 강조', two: false, top: 14, bottom: 18, ref: 'mario', tip: '실제 장면 한 컷 + 큰 문구, 단어 하나만 노랑 강조. [[단어]]로 감싸요. 다큐·롱폼에 좋음', a: '메인 장면', ph: ['1분 만에 [[끝난]] 경기', '대학 레슬링 결승'] },
    { id: 'question', refs: [{ img: 'ref-kEpxCQCTyak', vid: 'kEpxCQCTyak', label: '두친구 · [야차] 일반인이 이길 수 있을까? · 3.0만' }], name: '맥락 질문', two: false, top: 12, bottom: 16, ref: 'mario', tip: '보는 사람이 안 하던 질문을 던져요. 짧은 수수께끼일수록 좋음', a: '메인 장면', ph: ['이게 가능해?', '체급 차이 20kg'] },
    { id: 'circle', name: '확대 동그라미', two: true, top: 10, bottom: 16, ref: 'mario', tip: '넓은 장면 + 동그라미 속 결정적 디테일 (손·발 위치)', a: '넓은 장면', b: '동그라미 속 디테일', ph: ['여기 손 봐', '심판도 못 본 장면'] },
    { id: 'transform', name: '변신 과정 A → B', two: true, top: 8, bottom: 8, ref: 'kash', tip: '"[비호감]에서 [호감]까지". 숫자 대비가 제일 셈 ($0 → $1M, 3:59 → 2:48)', a: '전 (A)', b: '후 (B)', ph: ['첫 달', '1년 뒤'] },
    { id: 'versus', refs: [{ img: 'ref-vN3lmUOg8cQ', vid: 'vN3lmUOg8cQ', label: 'StungunTV · 정지현 VS 김동현 · 184만' }, { img: 'ref-uvwDUHWZ-pI', vid: 'uvwDUHWZ-pI', label: 'SKLIKE · 국대 1명 vs 동호인 10명 · 2.0만' }], name: '[숫자][그룹] vs [숫자][그룹]', two: true, top: 10, bottom: 10, ref: 'kash', tip: '1 대 10, 언더독 대 집단. 대비가 클수록 클릭', a: '왼쪽 편', b: '오른쪽 편', ph: ['1 신입', '10 고인물'] },
    { id: 'poster', refs: [{ img: 'ref-yRI5R9KD5uo', vid: 'yRI5R9KD5uo', label: '저승사자 김대리 · 3.6만' }, { img: 'ref-3WYSGCENgLo', vid: '3WYSGCENgLo', label: 'Money Comics 플레이리스트 · 17만' }], name: '포스터', two: false, top: 12, bottom: 20, ref: 'mario', tip: '영화 포스터처럼 어둡고 큰 제목. 깊이 있는 롱폼·플레이리스트에', a: '메인 장면', ph: ['MAT STORY', '레슬링 연습 플레이리스트'] },
    { id: 'name', refs: [{ img: 'ref-19Rpy8xZu2E', vid: '19Rpy8xZu2E', label: '욱자 레슬링선수 · 국가대표vs구독자 · 3.1만' }, { img: 'ref--wqX1mY7s9M', vid: '-wqX1mY7s9M', label: '욱자 레슬링선수 · 체육관vs국가대표 · 3.2만' }], name: '이름', two: false, top: 10, bottom: 16, ref: 'mario', tip: '유명 선수 이름 하나로 확인시켜요', a: '선수 장면', ph: ['카일 스나이더', '역대 최연소 금메달'] },
    { id: 'blur', name: '흐림 (정답 숨기기)', two: false, top: 12, bottom: 10, ref: 'mario', tip: '오른쪽 절반을 흐려 정답을 숨겨요. 남용 금지', a: '메인 장면', ph: ['이 기술 이름?', '???'] },
    { id: 'midref', refs: [{ img: 'ref-0xFhMfshfnc', vid: '0xFhMfshfnc', label: '레슬링코리아 · 생활체육 대회 직캠 · 1.2만' }], name: '장면 + 레퍼런스 라벨', two: false, top: 10, bottom: 14, ref: 'mario', tip: '유명 대회·쇼 이름 라벨로 맥락을 줘요 (NCAA, 올림픽)', a: '메인 장면', ph: ['NCAA 결승', '마지막 10초'] },
  ];
  const TFB = Object.fromEntries(TF.map(f => [f.id, f]));
  const TITLES = ['[숫자]분이면 [큰 주제] 이해됨', '[무엇]을 [무엇]으로 바꿨다', '모든 [범위]의 [대상]을 [행동]해봤다', '[X]를 모르면 [Y]도 모른다', '[숫자][그룹] vs [숫자][그룹]', '[대상]의 통쾌한 몰락',
    '[그룹]에게 [질문]을 물어봤다', '[사람], 실제로 얼마나 셀까?', '[활동]이 어려웠다, [변수][숫자] 전까지', '[결과]하는 [형용사] 방법', '[대상] 전부 순위 매겨봤다', '[무엇]을 처음부터 다시 한다면 이렇게',
    '[도전], 운이 아님을 증명하려고', '[X]년 [분야] 지식을 [시간]에', '[나이]에 알았으면 좋았을 냉정한 진실 [숫자]가지', '[비호감]에서 [호감]까지 간 방법', '[대상]의 모든 역사', '[목표]할 때까지 방에 갇혀봤다', '[무엇]을 전부 사봤다', '[플랫폼]의 큰 변화, [그룹] 전부 바뀐다'];
  const CHECKS = [
    ['music', '곡 사용 조건을 확인했어요 (크레딧 문구 포함)'],
    ['noBad', '❌ 영상이 하나도 없어요'],
    ['studio', 'YouTube Studio에 비공개로 올려 저작권 검사를 돌렸어요 (차단 곡이 있으면 빼기)'],
    ['credit', '설명란에 곡 크레딧과 영상 출처를 넣었어요'],
    ['funnel', '설명란·고정 댓글에 메인 채널(또는 쇼츠)로 가는 링크를 넣었어요'],
  ];
  const CC_SEARCH = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&sp=EgIwAQ%253D%253D';
  const len = s => [...String(s || '').replace(/\s/g, '')].length;
  const BANNED = /(그리고|그래서|했는데|하지만|그런데|때문에)/;
  const secs = d => { const p = String(d || '').trim().split(':').map(Number); return p.some(isNaN) ? 0 : p.reduce((a, n) => a * 60 + n, 0); };
  const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

  let J = null, jobs = null, loadingId = '', pollT = 0, frameSide = 'l', msg = '', moveTarget = 't';
  const ch = () => (typeof ytTab === 'function' && ytTab()) || 'yt-wrestling';
  const mem = () => { if (!db.ytPlaylists || typeof db.ytPlaylists !== 'object') db.ytPlaylists = {}; return db.ytPlaylists[ch()] = db.ytPlaylists[ch()] || { checks: {} }; };
  const fileUrl = rel => `${RUNNER}/pl/${encodeURIComponent(J.id)}/file?path=${encodeURIComponent(rel)}&t=${J.run?.ended || J.created || 0}`;
  const running = () => !!(J && J.run && J.run.status === 'running');
  async function api(p, body) { return runnerFetch(p, body); }
  async function load(id) {
    if (!id || loadingId === id) return; loadingId = id;
    try { J = await api('/pl/' + encodeURIComponent(id)); mem().jobId = J.id; persist(); } catch (e) { J = null; mem().jobId = ''; msg = '예전 작업을 못 찾았어요: ' + e.message; }
    loadingId = ''; render(); poll();
  }
  async function loadJobs() { try { jobs = (await api('/pl/list')).items || []; } catch { jobs = []; } render(); }
  function poll() {
    clearTimeout(pollT); if (!running()) return;
    pollT = setTimeout(async () => {
      if (!document.querySelector('.ypl')) return;
      try { const was = J.run.status; J = await api('/pl/' + encodeURIComponent(J.id)); if (J.run?.status !== was) render(); else paintRun(); } catch {}
      poll();
    }, 1500);
  }
  function paintRun() { const el = document.getElementById('yplRun'); if (el) el.outerHTML = runBox(); }
  const runBox = () => {
    const R = J && J.run; if (!R) return '<div id="yplRun"></div>';
    const name = { music: '음악 준비', clips: '경기 영상 받기', remix: '재편집', merge: R.preview ? '30초 미리보기' : '전체 합치기', thumb: '썸네일' }[R.step] || R.step;
    const st = R.status === 'running' ? `⏳ ${name} 중… ${R.pct || 0}%` : R.status === 'done' ? `✅ ${name} 끝` : R.status === 'stopped' ? `⏹ ${name} 멈춤` : `⚠️ ${name} 실패`;
    return `<div id="yplRun" class="ypl-run" role="status" aria-live="polite"><b>${st}</b>${R.msg ? ` · <span class="small">${esc(R.msg)}</span>` : ''}${R.status === 'running' ? `<div class="ypl-bar"><i style="width:${R.pct || 0}%"></i></div><button type="button" class="linkbtn" data-ypl-stop>멈추기</button>` : ''}</div>`;
  };
  async function save(patch) { if (!J) return; try { J = await api(`/pl/${encodeURIComponent(J.id)}/save`, patch); } catch (e) { toast(e.message); } }
  async function runStep(step, extra) {
    if (!J) return;
    try { J = await api(`/pl/${encodeURIComponent(J.id)}/run`, { step, ...(extra || {}) }); render(); poll(); } catch (e) { toast(e.message); }
  }

  function description() {
    if (!J) return '';
    const m = mem(), lines = [J.title || J.refTitle || '플레이리스트', '', '🎧 Playlist'];
    let t = 0; J.tracks.forEach(tr => { lines.push(`${clock(t)} ${tr.artist ? tr.artist + ' - ' : ''}${tr.title}`); t += secs(tr.dur); });
    if (J.tracks.some(x => x.artist)) { lines.push('', '🎵 Music'); J.tracks.forEach(tr => lines.push(`${tr.artist ? tr.artist + ' - ' : ''}${tr.title}`)); }
    const used = (J.clips || []).filter(c => c.url && KIND[c.kind] && KIND[c.kind].risk !== 'bad');
    if (used.length) { lines.push('', '🎬 영상 출처'); used.forEach(c => lines.push(`${c.note || KIND[c.kind].label} · ${c.url}`)); }
    if (m.funnel) lines.push('', m.funnel);
    lines.push('', '#wrestling #workoutmusic #playlist #레슬링');
    return lines.join('\n');
  }
  const tlen = s => len(String(s || '').replace(/\[\[|\]\]|\//g, ''));
  function thumbErrs(t) {
    const F = TFB[t.format] || TFB.tier3, e = [];
    if (!t.top || tlen(t.top) > F.top) e.push(`큰 카피 ${F.top}자 이하`);
    if (!t.bottom || tlen(t.bottom) > F.bottom) e.push(`작은 카피 ${F.bottom}자 이하`);
    if (BANNED.test(t.top || '') || BANNED.test(t.bottom || '')) e.push('설명하는 접속어 빼기');
    if (!t.left) e.push(`${F.a} 고르기`);
    if (F.two && !t.right) e.push(`${F.b} 고르기`);
    return e;
  }

  const card = (n, title, done, body, off) => `<section class="ypl-step ${done ? 'done' : ''} ${off ? 'off' : ''}" aria-label="${n}단계 ${esc(title)}"><div class="ypl-sh"><span class="ypl-num">${done ? '✓' : n}</span><h3>${esc(title)}</h3><span class="ypl-badge">${done ? '끝' : off ? '앞 단계 먼저' : ''}</span></div>${body}</section>`;
  const dis = c => c || running() ? 'disabled' : '';

  function step1() {
    if (!J) return card(1, '플레이리스트 유튜브 링크', false, `<p class="small">참고할 음악 플레이리스트 영상 링크를 넣으면 설명란·챕터에서 곡 목록을 뽑아요.</p>
      <div class="ypl-grid"><label>플레이리스트 링크<input class="pl-input" id="yplRef" placeholder="https://www.youtube.com/watch?v=…" value="https://www.youtube.com/watch?v=rNH2tyarXoM"></label><label>내 영상 제목 (선택)<input class="pl-input" id="yplTitle" placeholder="레슬링 운동할 때 듣는 노래 🔥"></label></div>
      <div class="actions" style="margin-top:8px"><button type="button" class="btn primary" data-ypl-start>곡 목록 가져오기</button>${jobs && jobs.length ? `<select class="pl-input" data-ypl-pick style="max-width:280px" aria-label="예전 작업 열기"><option value="">예전 작업 열기…</option>${jobs.map(j => `<option value="${esc(j.id)}">${esc(j.title || j.id)}</option>`).join('')}</select>` : ''}</div>
      ${msg ? `<p class="small pl-error">${esc(msg)}</p>` : ''}`);
    const total = J.tracks.reduce((a, t) => a + secs(t.dur), 0), music = J.musicMode === 'files';
    return card(1, '플레이리스트 유튜브 링크', !!(J.done && J.done.music), `<p class="small">참고: <a class="pl-link" href="${esc(J.ref)}" target="_blank" rel="noopener noreferrer">${esc(J.refTitle || J.ref)} ↗</a>${J.refChannel ? ' · ' + esc(J.refChannel) : ''} · <button type="button" class="pl-link" data-ypl-new>새 플레이리스트</button></p>
      <label class="ypl-lab">내 영상 제목<input class="pl-input" data-ypl-f="title" value="${esc(J.title || '')}" placeholder="${esc(J.refTitle || '')}"></label>
      <p class="small" style="margin-top:8px"><b>곡 ${J.tracks.length}개 · ${clock(total)}</b> ${J.tracks.length ? '' : '· 설명란에서 곡 목록을 못 찾았어요. 직접 적어 주세요.'}</p>
      <ol class="ypl-list">${J.tracks.map((t, i) => `<li class="ypl-tr"><span class="ypl-n">${String(i + 1).padStart(2, '0')}</span><input class="pl-input" data-ypl-t="${i}" data-k="title" value="${esc(t.title)}" aria-label="${i + 1}번 곡"><input class="pl-input ypl-art" data-ypl-t="${i}" data-k="artist" value="${esc(t.artist)}" placeholder="아티스트" aria-label="${i + 1}번 아티스트"><input class="pl-input" data-ypl-t="${i}" data-k="dur" value="${esc(t.dur)}" aria-label="${i + 1}번 길이"><button type="button" class="linkbtn" data-ypl-tdel="${i}" aria-label="${i + 1}번 삭제">✕</button></li>`).join('')}</ol>
      <button type="button" class="btn" data-ypl-tadd>＋ 곡</button>
      <p class="small" style="margin-top:10px"><b>음악은 어디서?</b></p>
      <label class="checkrow"><input type="radio" name="yplMusic" data-ypl-music="ref" ${!music ? 'checked' : ''}> <span>참고 영상 소리 그대로 쓰기 <span class="warning">· 모객용. 남의 업로드 재사용이라 클레임·차단 가능</span></span></label>
      <label class="checkrow"><input type="radio" name="yplMusic" data-ypl-music="files" ${music ? 'checked' : ''}> <span>내가 받은 곡 파일 쓰기 <span class="small">· 맥 <code>~/Desktop/유투브/플레이리스트/${esc(J.id)}/음악/</code> 에 01_, 02_ 순서로</span></span></label>
      ${J.music && J.music.length ? `<p class="small">음악 폴더: ${J.music.map(esc).join(', ')}</p>` : ''}
      <div class="actions"><button type="button" class="btn primary" data-ypl-run="music" ${dis()}>${music ? '곡 파일 확인' : '음악 받기'}</button></div>`);
  }
  function step2() {
    const off = !J, clips = J ? J.clips : [], bad = clips.filter(c => KIND[c.kind]?.risk === 'bad').length;
    return card(2, '경기 영상 링크', !!(J && J.done && J.done.clips), off ? '<p class="small">1단계를 먼저 해 주세요.</p>' : `<p class="small">링크마다 출처를 고르세요. 구간(예: 0:30-0:45)을 적으면 그 부분만 받아요. ❌는 실행기가 받지 않아요.</p>
      <p class="small">CC 영상 찾기: <a class="pl-link" href="${CC_SEARCH('wrestling training')}" target="_blank" rel="noopener noreferrer">wrestling training ↗</a> · <a class="pl-link" href="${CC_SEARCH('college wrestling')}" target="_blank" rel="noopener noreferrer">college wrestling ↗</a> · <a class="pl-link" href="${CC_SEARCH('wrestling drills')}" target="_blank" rel="noopener noreferrer">wrestling drills ↗</a></p>
      <ul class="ypl-list">${clips.map((c, i) => { const k = KIND[c.kind] || KIND.own, [ic, col] = RISK[k.risk]; return `<li class="ypl-cl" style="border-left:3px solid ${col}"><span class="ypl-risk" title="${esc(k.why)}">${ic}</span>
        <input class="pl-input" data-ypl-c="${i}" data-k="url" value="${esc(c.url)}" placeholder="유튜브·인스타 링크 또는 맥 파일 경로" aria-label="${i + 1}번 링크">
        <select class="pl-input" data-ypl-c="${i}" data-k="kind" aria-label="${i + 1}번 출처">${KINDS.map(x => `<option value="${x.id}" ${x.id === k.id ? 'selected' : ''}>${RISK[x.risk][0]} ${esc(x.label)}</option>`).join('')}</select>
        <input class="pl-input" data-ypl-c="${i}" data-k="range" value="${esc(c.range)}" placeholder="0:30-0:45" aria-label="${i + 1}번 구간">
        <input class="pl-input" data-ypl-c="${i}" data-k="note" value="${esc(c.note)}" placeholder="출처 표기 (설명란에 들어가요)" aria-label="${i + 1}번 출처 표기">
        <button type="button" class="linkbtn" data-ypl-cdel="${i}" aria-label="${i + 1}번 삭제">✕</button><span class="small ypl-why">${esc(k.why)}</span></li>`; }).join('') || '<li class="small muted">아직 링크가 없어요.</li>'}</ul>
      <div class="actions"><button type="button" class="btn" data-ypl-cadd>＋ 영상 링크</button><button type="button" class="btn primary" data-ypl-run="clips" ${dis(!clips.some(c => c.url && KIND[c.kind]?.risk !== 'bad'))}>영상 받기</button>${J.clipsDone && J.clipsDone.length ? `<span class="small">받은 영상 ${J.clipsDone.length}개</span>` : ''}${bad ? `<span class="small" style="color:var(--red)">❌ ${bad}개는 건너뛰어요</span>` : ''}</div>`, off);
  }
  function step3() {
    const off = !J || !(J.clipsDone && J.clipsDone.length);
    return card(3, '경기 영상 재편집 (다르게)', !!(J && J.remixFile), off ? '<p class="small">2단계에서 영상을 먼저 받아 주세요.</p>' : `<p class="small">받은 영상을 3~6초 조각으로 자르고 조각마다 <b>확대·위치·속도·색</b>을 다르게 바꿔서 섞어요. 같은 영상이 연달아 나오지 않아요. 누를 때마다 새 조합이에요.</p>
      <div class="pl-chips" role="radiogroup" aria-label="재편집 스타일">${STYLES.map(([id, n]) => `<button type="button" class="pl-chip ${J.style === id ? 'on' : ''}" data-ypl-style="${id}" aria-pressed="${J.style === id}" title="${esc((J.styles || {})[id] || '')}">${n}</button>`).join('')}</div>
      <label class="checkrow"><input type="checkbox" data-ypl-flip ${J.flip ? 'checked' : ''}> <span>가끔 좌우 반전 <span class="small">(원본과 더 달라 보여요. 등번호·글자가 거꾸로 보일 수 있어요)</span></span></label>
      <div class="actions"><button type="button" class="btn primary" data-ypl-run="remix" ${dis()}>${J.remixFile ? '다르게 다시 재편집' : '재편집 시작'}</button>${J.remix ? `<span class="small">조각 ${J.remix.segs}개 · ${clock(J.remix.dur)} (음악 길이만큼 반복)</span>` : ''}</div>
      ${J.remixFile ? `<video controls preload="metadata" src="${fileUrl(J.remixFile)}"></video>` : ''}`, off);
  }
  function step4() {
    const off = !J || !J.remixFile || !(J.done && J.done.music), m = J ? mem() : {};
    return card(4, '둘이 합치기', !!(J && J.outFile), off ? '<p class="small">1단계 음악 준비와 3단계 재편집이 끝나면 열려요.</p>' : `<p class="small">음악 길이만큼 재편집 영상을 돌리고, 곡이 바뀔 때마다 왼쪽 아래에 "♪ 아티스트 - 곡명"이 5초 떠요. 먼저 30초 미리보기로 확인하세요.</p>
      <div class="actions"><button type="button" class="btn" data-ypl-merge="preview" ${dis()}>30초 미리보기</button><button type="button" class="btn primary" data-ypl-merge="full" ${dis()}>전체 만들기</button><span class="small">전체는 길이에 따라 10~30분 걸려요. 실행기 창은 닫지 마세요.</span></div>
      ${J.previewFile ? `<p class="small" style="margin:8px 0 0">미리보기</p><video controls preload="metadata" src="${fileUrl(J.previewFile)}"></video>` : ''}
      ${J.outFile ? `<p class="small" style="margin:8px 0 0">완성본 · <a class="pl-link" href="${fileUrl(J.outFile)}&dl=1">내려받기 ↓</a></p><video controls preload="metadata" src="${fileUrl(J.outFile)}"></video>` : ''}
      <label class="ypl-lab" style="margin-top:10px">메인 채널로 보내는 한 줄 (설명란에 들어가요)<input class="pl-input" data-ypl-funnel value="${esc(m.funnel || '')}" placeholder="▶ 레슬링 기술 쇼츠는 @matstory 에서"></label>
      <details class="pl-peek"><summary>설명란 (곡 타임라인 · 크레딧 · 영상 출처)</summary><textarea readonly rows="10" style="width:100%">${esc(description())}</textarea><button type="button" class="btn" data-ypl-copydesc>설명란 복사</button></details>
      <p class="small" style="margin-top:10px"><b>올리기 전 점검 ${CHECKS.filter(([k]) => (m.checks || {})[k]).length}/${CHECKS.length}</b></p>
      ${CHECKS.map(([k, t]) => `<label class="checkrow"><input type="checkbox" data-ypl-chk="${k}" ${(m.checks || {})[k] ? 'checked' : ''}> <span>${esc(t)}</span></label>`).join('')}`, off);
  }
  // 썸네일 미리보기 = 실행기가 완성본과 같은 HTML 을 그려 줘요 (iframe)
  function pvState(t, fid) {
    const f = TFB[fid] || TFB.tier3, fr = J.frames || [], o = { ...t, format: f.id };
    if (!o.left) o.left = fr[0] || ''; if (f.two && !o.right) o.right = fr[Math.min(6, fr.length - 1)] || o.left;
    if (!o.top || fid !== t.format) o.top = fid === t.format && t.top ? t.top : f.ph[0];
    if (!o.bottom || fid !== t.format) o.bottom = fid === t.format && t.bottom ? t.bottom : f.ph[1];
    return o;
  }
  const pvUrl = o => `${RUNNER}/pl/${encodeURIComponent(J.id)}/thumbhtml?t=${encodeURIComponent(JSON.stringify(o))}`;
  const canPv = () => !(typeof runnerApi === 'number' && runnerApi && runnerApi < PREVIEW_API);
  const pvFrame = (o, cls, lazy) => `<span class="ypl-pv ${cls}"><iframe src="${esc(pvUrl(o))}" title="썸네일 미리보기" tabindex="-1" ${lazy ? 'loading="lazy"' : ''} sandbox="allow-scripts allow-same-origin"></iframe></span>`;
  function fitPv() { document.querySelectorAll('.ypl-pv').forEach(b => { const f = b.querySelector('iframe'); if (f) f.style.transform = `scale(${b.clientWidth / 1280})`; }); }
  window.addEventListener('resize', () => fitPv());
  // 구도 카드 그림: 실제 레퍼런스 썸네일(진짜 유튜브 영상) + 오른쪽 아래에 '내 장면으로 그리면' 작은 미리보기
  const REFIMG = n => `refs/thumb/${n}.jpg`;
  function tfVisual(f, t, pv) {
    const mine = pv ? pvFrame(pvState(t, f.id), 'mini', true) : '';
    if (!f.refs || !f.refs.length) return `<span class="ypl-tfv">${mine}<span class="ypl-tag">내 장면으로 그리면</span></span>`;
    const r = f.refs[0], more = f.refs.slice(1);
    const img = `<img src="${REFIMG(r.img)}" alt="${esc(r.label)}" loading="lazy">`;
    return `<span class="ypl-tfv ref">${r.vid ? `<a href="https://www.youtube.com/watch?v=${esc(r.vid)}" target="_blank" rel="noopener noreferrer" title="${esc(r.label)} · 유튜브에서 보기">${img}</a>` : img}<span class="ypl-tag">${r.vid ? '실제 영상' : '시안'}</span>${mine ? `<span class="ypl-inset" title="내 장면으로 그리면">${mine}<em>내 장면</em></span>` : ''}</span>
      <span class="small ypl-reflab">${esc(r.label)}${r.vid ? ' ↗' : ''}</span>${more.length ? `<span class="ypl-more">${more.map(m => m.vid ? `<a href="https://www.youtube.com/watch?v=${esc(m.vid)}" target="_blank" rel="noopener noreferrer" title="${esc(m.label)}"><img src="${REFIMG(m.img)}" alt="${esc(m.label)}" loading="lazy"></a>` : `<img src="${REFIMG(m.img)}" alt="${esc(m.label)}" loading="lazy">`).join('')}</span>` : ''}`;
  }
  function step5() {
    const off = !J || !(J.frames && J.frames.length), t = J ? J.thumb || {} : {}, F = TFB[t.format] || TFB.tier3, errs = J ? thumbErrs(t) : [];
    const fr = rel => rel ? fileUrl(rel) : '';
    const cnt = (s, max) => `<span class="ypl-cnt ${tlen(s) > max ? 'bad' : ''}">${tlen(s)}/${max}자</span>`;
    if (off) return card(5, '롱폼 썸네일 (클릭하기 좋게)', false, '<p class="small">3단계 재편집이 끝나면 장면을 골라 만들 수 있어요.</p>', true);
    const side = F.two ? frameSide : 'l', pv = canPv(), mat = (t.scheme || 'matstory') === 'matstory';
    const posRow = (g, lab) => `<div class="ypl-pos"><b class="small">${lab}</b>${[[g + 'x', '←→', -640, 640, 0], [g + 'y', '↑↓', -360, 360, 0], [g + 's', '크기', 0.4, 1.8, 1]].map(([k, n, lo, hi, d]) => `<label class="small">${n}<input type="range" min="${lo}" max="${hi}" step="${k.endsWith('s') ? 0.05 : 2}" value="${t[k] ?? d}" data-ypl-pos="${k}"></label>`).join('')}</div>`;
    const gallery = `<div class="ypl-tfs" role="radiogroup" aria-label="썸네일 구도">${TF.map(f => `<button type="button" role="radio" aria-checked="${F.id === f.id}" class="ypl-tf ${F.id === f.id ? 'on' : ''}" data-ypl-tf="${f.id}">${tfVisual(f, t, pv)}<b>${f.pl ? '🎵 ' : ''}${esc(f.name)}</b><span class="small">${esc(f.tip)}</span>${f.refs && f.refs[0] && f.refs[0].vid ? `<a class="pl-link small" href="https://www.youtube.com/watch?v=${esc(f.refs[0].vid)}" target="_blank" rel="noopener noreferrer">레퍼런스 영상 ↗</a>` : f.ref ? `<a class="pl-link small" href="${XREF[f.ref]}" target="_blank" rel="noopener noreferrer">구도 설명 ↗</a>` : '<span class="small muted">썸네일 기본 규칙</span>'}</button>`).join('')}</div>`;
    setTimeout(fitPv, 0);
    return card(5, '롱폼 썸네일 (클릭하기 좋게)', !!J.thumbFile, `<p class="small"><b>구도를 고르세요.</b> 카드마다 <b>내 장면으로 실제로 그린 모습</b>이에요. 🎵 = 플레이리스트에 많이 쓰는 구도.</p>
      <p class="small">레퍼런스: <a class="pl-link" href="${XREF.yt}" target="_blank" rel="noopener noreferrer">유튜브 'workout wrestling music' 상위 영상 ↗</a> · <a class="pl-link" href="${XREF.money}" target="_blank" rel="noopener noreferrer">Money Comics 'WE WANT LONG' ↗</a> · <a class="pl-link" href="${XREF.mario}" target="_blank" rel="noopener noreferrer">Mario Joos 15가지 ↗</a> · <a class="pl-link" href="${XREF.kash}" target="_blank" rel="noopener noreferrer">Kash 20가지 ↗</a></p>
      ${pv ? '' : '<p class="small warning">실행기를 업데이트하면 구도마다 실제 미리보기가 보여요.</p>'}
      ${gallery}
      <div class="ypl-live">
        <div class="ypl-live-pv" style="position:relative">${pv ? pvFrame(pvState(t, F.id), 'big') + '<div class="ypl-drag" data-ypl-drag title="끌어서 글 옮기기" aria-label="미리보기에서 글을 끌어서 옮기기"></div>' : ''}<p class="small muted" style="margin:4px 0 0">실시간 미리보기 · 글자를 치면 바로 바뀌고, 위에서 끌면 글이 움직여요 · 완성본도 이 모습 그대로</p></div>
        <div class="ypl-live-form">
          <label>큰 카피 ${cnt(t.top, F.top)}<input class="pl-input" data-ypl-th="top" value="${esc(t.top || '')}" placeholder="${esc(F.ph[0])}"></label>
          <label>작은 카피 ${cnt(t.bottom, F.bottom)}<input class="pl-input" data-ypl-th="bottom" value="${esc(t.bottom || '')}" placeholder="${esc(F.ph[1])}"></label>
          ${F.id === 'tier3' ? `<label>아래 띠 색<select class="pl-input" data-ypl-th="bg"><option value="red" ${t.bg !== 'blue' ? 'selected' : ''}>빨강 · 충격·압도</option><option value="blue" ${t.bg === 'blue' ? 'selected' : ''}>파랑 · 냉정한 기록</option></select></label>` : `<label>강조 색<select class="pl-input" data-ypl-th="color">${(mat ? [['yellow', '크림 (채널)'], ['red', '빨강 테이프 (채널)'], ['white', '흰색']] : COLORS).map(([k, n]) => `<option value="${k}" ${(t.color || 'yellow') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`}
          <label>한글 글꼴<select class="pl-input" data-ypl-th="font">${KFONTS.map(([k, n]) => `<option value="${k}" ${(t.font || 'paperlogy') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>채널 색<select class="pl-input" data-ypl-th="scheme">${SCHEMES.map(([k, n]) => `<option value="${k}" ${(t.scheme || 'matstory') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>영문·숫자 글꼴<select class="pl-input" data-ypl-th="fontEn">${LFONTS.map(([k, n]) => `<option value="${k}" ${(t.fontEn || '') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <div class="ypl-posbox"><p class="small" style="margin:0"><b>글 위치·크기</b> · 미리보기에서 <button type="button" class="pl-chip ${moveTarget === 't' ? 'on' : ''}" data-ypl-move="t">큰 글</button> <button type="button" class="pl-chip ${moveTarget === 'b' ? 'on' : ''}" data-ypl-move="b">작은 글</button> 을 골라 끌어서 옮겨요 · <button type="button" class="pl-link" data-ypl-posreset>처음 자리로</button></p>${posRow('t', '큰 글')}${posRow('b', '작은 글')}</div>
          <p class="small">${F.id === 'splitword' ? '쪼갤 곳에 / 를 넣어요 (JUST/WRESTLE). 영어 대문자가 제일 세요.' : '숫자·기록을 앞에 두고, 설명하는 문장은 빼요.'} 작은 카피에서 [[이렇게]] 감싸면 강조돼요.</p>
        </div>
      </div>
      <p class="small" style="margin-top:10px">장면 고르기: ${F.two ? `<button type="button" class="pl-chip ${side === 'l' ? 'on' : ''}" data-ypl-side="l">${esc(F.a)}</button> <button type="button" class="pl-chip ${side === 'r' ? 'on' : ''}" data-ypl-side="r">${esc(F.b)}</button> 을 누른 뒤 아래 장면을 클릭` : `아래에서 <b>${esc(F.a)}</b>을 클릭하면 위 미리보기에 바로 들어가요`}</p>
      <div class="ypl-frames">${J.frames.map(f => `<button type="button" class="ypl-fr ${t.left === f ? 'l' : ''} ${F.two && t.right === f ? 'r' : ''}" data-ypl-frame="${esc(f)}" aria-label="장면 ${esc(f)}"><img src="${fr(f)}" alt="" loading="lazy">${t.left === f ? `<span>${esc(F.two ? F.a : '메인')}</span>` : F.two && t.right === f ? `<span>${esc(F.b)}</span>` : ''}</button>`).join('')}</div>
      ${errs.length ? `<p class="small warning">${errs.map(esc).join(' · ')}</p>` : ''}
      <div class="actions"><button type="button" class="btn primary" data-ypl-run="thumb" ${dis(errs.length)}>이대로 썸네일 만들기 (1280x720)</button>${J.chrome ? '' : '<span class="small">크롬이 없으면 3단 원색만 그릴 수 있어요.</span>'}</div>
      ${J.thumbFile ? `<img class="ypl-thumb" src="${fileUrl(J.thumbFile)}" alt="완성 썸네일"><p class="small"><a class="pl-link" href="${fileUrl(J.thumbFile)}&dl=1">썸네일 내려받기 ↓</a> · 1280x720</p>` : ''}
      <details class="pl-peek" style="margin-top:10px"><summary>제목 공식 20개 (Kash) · 누르면 1단계 영상 제목에 들어가요</summary><div class="pl-chips">${TITLES.map(x => `<button type="button" class="pl-chip" data-ypl-title="${esc(x)}">${esc(x)}</button>`).join('')}</div></details>`);
  }
  // 글 위치: 슬라이더·드래그는 iframe 에 postMessage 로 바로 옮기고(다시 그리지 않음), 손을 떼면 저장
  const posOf = () => { const t = (J && J.thumb) || {}; return { type: 'fnpos', tx: t.tx || 0, ty: t.ty || 0, ts: t.ts ?? 1, bx: t.bx || 0, by: t.by || 0, bs: t.bs ?? 1 }; };
  const sendPos = () => { const f = document.querySelector('.ypl-pv.big iframe'); if (f && f.contentWindow) f.contentWindow.postMessage(posOf(), '*'); };
  const syncSliders = () => document.querySelectorAll('.ypl [data-ypl-pos]').forEach(x => { const v = (J.thumb || {})[x.dataset.yplPos]; if (v !== undefined) x.value = v; });
  document.addEventListener('input', e => { const el = e.target; if (!el.matches || !el.matches('.ypl [data-ypl-pos]') || !J) return; J.thumb = { ...(J.thumb || {}), [el.dataset.yplPos]: Number(el.value) }; sendPos(); });
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const o = e.target.closest && e.target.closest('[data-ypl-drag]'); if (!o || !J) return;
    const t = J.thumb || {}, k = moveTarget; drag = { o, x: e.clientX, y: e.clientY, ox: t[k + 'x'] || 0, oy: t[k + 'y'] || 0, k }; o.setPointerCapture(e.pointerId); e.preventDefault();
  });
  document.addEventListener('pointermove', e => {
    if (!drag) return; const r = 1280 / drag.o.clientWidth;
    J.thumb = { ...(J.thumb || {}), [drag.k + 'x']: Math.round(drag.ox + (e.clientX - drag.x) * r), [drag.k + 'y']: Math.round(drag.oy + (e.clientY - drag.y) * r) };
    sendPos(); syncSliders();
  });
  document.addEventListener('pointerup', async () => { if (!drag) return; const k = drag.k; drag = null; await save({ thumb: { [k + 'x']: J.thumb[k + 'x'], [k + 'y']: J.thumb[k + 'y'] } }); });
  // 글자를 치는 동안 큰 미리보기만 바로 바꿔요 (저장은 칸을 벗어날 때)
  let pvT = 0;
  document.addEventListener('input', e => {
    const el = e.target; if (!el.matches || !el.matches('.ypl [data-ypl-th]') || !J) return;
    clearTimeout(pvT); pvT = setTimeout(() => {
      const t = { ...(J.thumb || {}) }; document.querySelectorAll('.ypl [data-ypl-th]').forEach(x => { t[x.dataset.yplTh] = x.value; });
      const f = document.querySelector('.ypl-pv.big iframe'); if (f) f.src = pvUrl(pvState(t, t.format || 'tier3'));
      const lab = el.closest('label')?.querySelector('.ypl-cnt'), F = TFB[t.format] || TFB.tier3;
      if (lab) { const max = el.dataset.yplTh === 'top' ? F.top : F.bottom; lab.textContent = `${tlen(el.value)}/${max}자`; lab.classList.toggle('bad', tlen(el.value) > max); }
    }, 250);
  });

  window.ytPlaylistEmbed = function () {
    if (runnerOnline === false) return '<p class="pl-error" role="alert"><b>실행기가 꺼져 있어요.</b> 플레이리스트는 맥 실행기가 만들어요. <code>~/Desktop/유투브/실행기/실행기 켜기.command</code> 를 더블클릭하세요.</p>';
    if (typeof runnerApi === 'number' && runnerApi && runnerApi < API) return '<p class="pl-error" role="alert"><b>실행기를 업데이트해야 플레이리스트를 쓸 수 있어요.</b> 사이트의 \'실행기 업데이트\' 버튼을 누르거나 <code>runner/설치·업데이트.command</code> 를 더블클릭하세요.</p>';
    const want = mem().jobId;
    if (want && (!J || J.id !== want)) { load(want); return '<p class="small">플레이리스트 작업을 불러오는 중…</p>'; }
    if (!want && J) J = null;
    if (!J && jobs === null) loadJobs();
    return `<div class="ypl">${runBox()}${step1()}${step2()}${step3()}${step4()}${step5()}</div>`;
  };

  // ---------- 이벤트 ----------
  document.addEventListener('click', async e => {
    if (e.target.closest('button[data-pl-playlist]')) { ytPipe.playlist = true; ytPipe.longform = false; ytPipe.ideaId = ''; render(); return; }
    if (e.target.closest('button[data-yp-format]')) { ytPipe.playlist = false; return; }
    if (!e.target.closest('.ypl')) return;
    const b = sel => e.target.closest(sel);
    if (b('[data-ypl-start]')) {
      const ref = (document.getElementById('yplRef')?.value || '').trim(), title = (document.getElementById('yplTitle')?.value || '').trim();
      msg = ''; const btn = b('[data-ypl-start]'); btn.disabled = true; btn.textContent = '곡 목록 읽는 중…';
      try { J = await api('/pl/start', { ref, title }); mem().jobId = J.id; persist(); jobs = null; } catch (err) { msg = err.message; }
      render(); return;
    }
    if (b('[data-ypl-new]')) { mem().jobId = ''; persist(); J = null; jobs = null; render(); return; }
    if (b('[data-ypl-stop]')) { try { await api(`/pl/${encodeURIComponent(J.id)}/stop`, {}); } catch {} return; }
    if (!J) return;
    if (b('[data-ypl-tadd]')) { J.tracks.push({ title: '', artist: J.tracks.at(-1)?.artist || '', dur: '' }); await save({ tracks: J.tracks }); render(); return; }
    const td = b('[data-ypl-tdel]'); if (td) { J.tracks.splice(+td.dataset.yplTdel, 1); await save({ tracks: J.tracks }); render(); return; }
    if (b('[data-ypl-cadd]')) { J.clips.push({ url: '', kind: 'own', range: '', note: '' }); await save({ clips: J.clips }); render(); return; }
    const cd = b('[data-ypl-cdel]'); if (cd) { J.clips.splice(+cd.dataset.yplCdel, 1); await save({ clips: J.clips }); render(); return; }
    const sty = b('[data-ypl-style]'); if (sty) { await save({ style: sty.dataset.yplStyle }); render(); return; }
    const tfb = b('[data-ypl-tf]'); if (tfb && !e.target.closest('a')) { await save({ thumb: { format: tfb.dataset.yplTf } }); frameSide = 'l'; render(); return; }
    const tt = b('[data-ypl-title]'); if (tt) { await save({ title: tt.dataset.yplTitle }); toast('1단계 영상 제목에 넣었어요. [ ] 부분을 바꿔 주세요.'); render(); return; }
    const mv = b('[data-ypl-move]'); if (mv) { moveTarget = mv.dataset.yplMove; document.querySelectorAll('.ypl [data-ypl-move]').forEach(x => x.classList.toggle('on', x === mv)); return; }
    if (b('[data-ypl-posreset]')) { await save({ thumb: { tx: 0, ty: 0, ts: 1, bx: 0, by: 0, bs: 1 } }); render(); return; }
    const side = b('[data-ypl-side]'); if (side) { frameSide = side.dataset.yplSide; render(); return; }
    const fr = b('[data-ypl-frame]'); if (fr) { const two = (TFB[(J.thumb || {}).format] || TFB.tier3).two, k = !two || frameSide === 'l' ? 'left' : 'right'; await save({ thumb: { [k]: fr.dataset.yplFrame } }); if (two && frameSide === 'l') frameSide = 'r'; render(); return; }
    const rs = b('[data-ypl-run]'); if (rs) { await runStep(rs.dataset.yplRun); return; }
    const mg = b('[data-ypl-merge]'); if (mg) { await runStep('merge', { preview: mg.dataset.yplMerge === 'preview', desc: description() }); return; }
    if (b('[data-ypl-copydesc]')) { const ok = await copyText(description()); toast(ok ? '설명란을 복사했어요.' : '복사에 실패했어요.'); }
  });
  document.addEventListener('change', async e => {
    const el = e.target; if (!el.closest || !el.closest('.ypl')) return;
    if (el.matches('[data-ypl-pick]')) { if (el.value) { mem().jobId = el.value; persist(); render(); } return; }
    if (!J) return;
    const m = mem();
    if (el.dataset.yplF) await save({ [el.dataset.yplF]: el.value.trim() });
    else if (el.dataset.yplT !== undefined) { const t = J.tracks[+el.dataset.yplT]; if (t) { t[el.dataset.k] = el.value.trim(); await save({ tracks: J.tracks }); } }
    else if (el.dataset.yplC !== undefined) { const c = J.clips[+el.dataset.yplC]; if (c) { c[el.dataset.k] = el.value.trim(); await save({ clips: J.clips }); } }
    else if (el.dataset.yplMusic) await save({ musicMode: el.dataset.yplMusic });
    else if (el.matches('[data-ypl-flip]')) await save({ flip: el.checked });
    else if (el.dataset.yplPos) { await save({ thumb: { [el.dataset.yplPos]: Number(el.value) } }); return; }
    else if (el.dataset.yplTh) await save({ thumb: { [el.dataset.yplTh]: el.value.trim() } });
    else if (el.matches('[data-ypl-funnel]')) { m.funnel = el.value.trim(); persist(); }
    else if (el.dataset.yplChk) { m.checks = m.checks || {}; m.checks[el.dataset.yplChk] = el.checked; persist(); }
    else return;
    render();
  });

  // 아이디어 뱅크 '심판의 관점' 메모에 1인칭 시점 구현 방법을 한 번만 덧붙임
  window.ytPlaylistMigrate = function () {
    if (!Array.isArray(db.wrestlingIdeaBank) || db.wrestlingBankPovNote) return;
    const it = db.wrestlingIdeaBank.find(i => i.id === 'referee-view');
    if (it) it.note = (it.note || '') + '\n\n[1인칭 심판 시점 구현] 참고 릴은 심판이 몸에 단 카메라 원본(부랴트 대회 준결승, 38초, 점수 자막만 얹음). 방송 영상으로는 못 만듦. ① 체육관 스파링에서 내가 심판 보고 가슴·머리에 액션캠 (참가자 동의) ② 심판 POV 촬영자에게 허락·협업 요청. 롱폼 = POV 경기 1개 통째 + "지금 심판인 나는 뭘 보나" 실시간 해설, 판정 순간 규칙 자막, 끝에 "이 판정 맞았을까?"';
    db.wrestlingBankPovNote = true; persist();
  };
})();

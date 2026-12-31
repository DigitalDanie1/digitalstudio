// ===== YouTube '🎙 롱폼 제작' (2026-12-02) — 헬마드식 과학 해설 롱폼 (4~6분, 1920x1080), 맥 실행기(/lf/*)가 만들어요 =====
// 1 주제 → 2 대본(Claude 조사 + 장면별 대본, 고칠 수 있음) → 3 목소리(맥 음성 임시) → 4 영상 장면(링크·시작 시각) → 5 만들기(미리보기·전체) → 6 썸네일 → 7 업로드 글
// 작업은 맥의 ~/Desktop/유투브/롱폼/<id>/ 에 있어요. 이 브라우저는 지금 고른 작업 id만 기억해요 (db.ytLongform[채널].jobId).
(function () {
  const st = document.createElement('style');
  st.textContent = `.ylf{display:flex;flex-direction:column;gap:12px}.ylf-step{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:16px 18px}
.ylf-step.off{opacity:.55}.ylf-sh{display:flex;align-items:center;gap:10px;margin-bottom:8px}.ylf-num{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:800;background:var(--panel2);border:1px solid var(--line)}
.ylf-step.done .ylf-num{background:var(--lime,#3ddc84);color:#0d1a10;border-color:transparent}.ylf-sh h3{font-size:16px;margin:0}.ylf-badge{margin-left:auto;font-size:13px;color:var(--muted)}
.ylf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}.ylf label,.ylf .ylf-lab{font-size:13px;color:var(--muted);display:flex;flex-direction:column;gap:5px}
.ylf .actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}
.ylf-run{font-size:14px;padding:10px 12px;border-radius:9px;background:#101318;border:1px solid var(--line)}.ylf-bar{height:5px;background:#242930;border-radius:3px;margin-top:8px;overflow:hidden}.ylf-bar i{display:block;height:100%;background:var(--pc,#ff6b6b)}
.ylf-sc{display:grid;grid-template-columns:34px 74px minmax(0,1.6fr) minmax(0,1.4fr);gap:8px;align-items:start;padding:10px 0;border-top:1px solid var(--line)}
.ylf-sc .n{font-size:12px;color:var(--muted);padding-top:10px;font-variant-numeric:tabular-nums}.ylf-part{font-size:11px;font-weight:700;padding:3px 7px;border-radius:99px;background:var(--panel2);border:1px solid var(--line);text-align:center;margin-top:8px}
.ylf-sc textarea,.ylf-sc input,.ylf-sc select{width:100%;box-sizing:border-box;font-size:14px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:#0f1216;color:var(--text)}
.ylf-sc textarea{min-height:58px;resize:vertical;line-height:1.45}.ylf-vis{display:grid;gap:6px}.ylf-vis .row{display:flex;gap:6px}.ylf-vis .row>*{flex:1;min-width:0}
.ylf-scs{max-height:640px;overflow:auto;margin-top:6px;padding-right:4px}
.ylf-ttl{display:grid;gap:6px;margin:6px 0}.ylf-ttl label{flex-direction:row;align-items:center;gap:8px;font-size:15px;color:var(--text);cursor:pointer}.ylf-ttl input{width:18px;height:18px}
.ylf video{width:100%;max-width:720px;border-radius:10px;background:#000;margin-top:10px;display:block}.ylf-th{width:100%;max-width:560px;border-radius:10px;margin-top:10px;display:block;border:1px solid var(--line)}
.ylf-up{width:100%;box-sizing:border-box;min-height:220px;font-size:13px;line-height:1.5;padding:10px 12px;border-radius:8px;border:1px solid var(--line);background:#0f1216;color:var(--text)}
.ylf-src{margin:6px 0 0 18px;padding:0;font-size:13px;color:var(--muted);display:grid;gap:3px}.ylf-note{font-size:13px;color:var(--muted);line-height:1.55;margin:6px 0 0}
.ylf-warn{font-size:13px;color:#ffcc66;margin:6px 0 0}
@media(max-width:720px){.ylf-sc{grid-template-columns:28px 1fr}.ylf-sc .ylf-part{grid-column:2}.ylf-sc>textarea,.ylf-sc>.ylf-vis{grid-column:1/-1}}`;
  document.head.appendChild(st);

  const API = 60;
  const PART = { hook: '후크', intro: '인사', point: '포인트', twist: '반전', summary: '정리', cta: '마무리', sponsor: '협찬' };
  const KIND = { chapter: '번호 장', title: '큰 제목', list: '목록', number: '큰 숫자', vs: '비교', quote: '인용' };
  const TOPIC_EX = '레슬러가 유독 힘이 센 과학적 이유';
  let J = null, jobs = null, loadingId = '', pollT = 0, msg = '';
  const ch = () => (typeof ytTab === 'function' && ytTab()) || 'yt-wrestling';
  const mem = () => { if (!db.ytLongform || typeof db.ytLongform !== 'object') db.ytLongform = {}; return db.ytLongform[ch()] = db.ytLongform[ch()] || {}; };
  const fileUrl = (rel, dl) => `${RUNNER}/lf/${encodeURIComponent(J.id)}/file?path=${encodeURIComponent(rel)}&t=${(J.run && J.run.ended) || J.created || 0}${dl ? '&dl=1' : ''}`;
  const rx = () => !!ytPipe.remix, cur = () => (rx() ? mem().remixId : mem().jobId) || '', setCur = id => { mem()[rx() ? 'remixId' : 'jobId'] = id; persist(); };   // 재가공과 제작은 따로 기억해요
  const mine = () => (jobs || []).filter(x => !!x.remix === rx());
  const running = () => !!(J && J.run && J.run.status === 'running');
  const api = (p, body) => runnerFetch(p, body);
  const rerender = () => { if (typeof render === 'function') render(); };
  async function load(id) {
    if (!id || loadingId === id) return; loadingId = id;
    try { J = await api('/lf/' + encodeURIComponent(id)); setCur(J.id); } catch (e) { J = null; setCur(''); msg = '예전 작업을 못 찾았어요: ' + e.message; }
    loadingId = ''; rerender(); poll();
  }
  async function loadJobs() { try { jobs = (await api('/lf/list')).items || []; } catch { jobs = []; } rerender(); }
  function poll() {
    clearTimeout(pollT); if (!running()) return;
    pollT = setTimeout(async () => {
      if (!document.querySelector('.ylf')) return;
      try { const was = J.run.status; J = await api('/lf/' + encodeURIComponent(J.id)); if (J.run?.status !== was) rerender(); else paintRun(); } catch {}
      poll();
    }, 1500);
  }
  async function save(patch) { try { J = await api(`/lf/${encodeURIComponent(J.id)}/save`, patch); } catch (e) { toast(e.message); } }
  async function runStep(step, extra = {}) { try { J = await api(`/lf/${encodeURIComponent(J.id)}/run`, { step, ...extra }); rerender(); poll(); } catch (e) { toast(e.message); } }
  const NAME = { remix: '롱폼 재가공', script: '대본 만들기', voice: '목소리', clips: '영상 장면 받기', render: '만들기', thumb: '썸네일' };
  const runBox = () => {
    const R = J && J.run; if (!R) return '<div id="ylfRun"></div>';
    const name = R.step === 'render' && R.preview ? '앞 40초 미리보기' : NAME[R.step] || R.step;
    const s = R.status === 'running' ? `⏳ ${name} 중… ${R.pct ? R.pct + '%' : ''}` : R.status === 'done' ? `✅ ${name} 끝` : R.status === 'stopped' ? `⏹ ${name} 멈춤` : `⚠️ ${name} 실패`;
    return `<div id="ylfRun" class="ylf-run" role="status" aria-live="polite"><b>${s}</b>${R.msg ? ` · <span class="small">${esc(R.msg)}</span>` : ''}${R.status === 'running' ? `<div class="ylf-bar"><i style="width:${R.pct || 3}%"></i></div><button type="button" class="pl-link" data-ylf-stop>멈추기</button>` : ''}</div>`;
  };
  function paintRun() { const el = document.getElementById('ylfRun'); if (el) el.outerHTML = runBox(); }
  const dis = (extra) => (running() || extra ? 'disabled' : '');
  const step = (n, title, done, body, badge = '', off = false) => `<section class="ylf-step ${done ? 'done' : ''} ${off ? 'off' : ''}"><div class="ylf-sh"><span class="ylf-num">${done ? '✓' : n}</span><h3>${title}</h3>${badge ? `<span class="ylf-badge">${badge}</span>` : ''}</div>${body}</section>`;
  const mmss = x => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;

  function s1() {
    if (J) return step(1, '주제', true, `<p style="margin:0"><b>${esc(J.topic)}</b> · ${J.minutes}분 · 목소리 ${esc(J.voice)}${J.angle ? `<br><span class="small">각도: ${esc(J.angle)}</span>` : ''}</p>
      <div class="actions"><button type="button" class="btn" data-ylf-new>＋ 새 롱폼</button>${mine().length > 1 ? `<label class="ylf-lab" style="flex-direction:row;align-items:center">다른 작업 <select class="pl-input" data-ylf-pick style="min-height:40px"><option value="">고르기</option>${mine().map(x => `<option value="${esc(x.id)}" ${x.id === J.id ? 'selected' : ''}>${esc(x.title || x.topic)}</option>`).join('')}</select></label>` : ''}</div>`);
    if (jobs === null) loadJobs();
    const old = mine().length ? `<div class="actions"><label class="ylf-lab" style="flex-direction:row;align-items:center">하던 롱폼 열기 <select class="pl-input" data-ylf-pick style="min-height:40px"><option value="">고르기</option>${mine().map(x => `<option value="${esc(x.id)}">${esc(x.title || x.topic)}${x.out ? ' · 완성' : ''}</option>`).join('')}</select></label></div>` : '';
    if (rx()) return r1(old);
    return step(1, '주제', false, `<p class="ylf-note">헬마드식 과학 해설 롱폼이에요: 후크 → 인사·약속 → 번호 포인트 3~5개(포인트마다 연구 숫자) → 반전 → 체크리스트 → 구독 인사. 화면은 설명 카드와 실제 영상이 번갈아 나와요.</p>
      <div class="ylf-grid" style="margin-top:10px"><label style="grid-column:1/-1">주제<input class="pl-input" id="ylfTopic" maxlength="120" placeholder="예: ${TOPIC_EX}" value="${esc(mem().draftTopic || '')}"></label>
      <label style="grid-column:1/-1">내 각도·꼭 넣고 싶은 말 (선택)<textarea class="pl-input" id="ylfAngle" rows="2" maxlength="400" placeholder="예: 직장인 레슬러 눈으로, 보디빌더 근육과 레슬러 힘의 차이를 중심으로">${esc(mem().draftAngle || '')}</textarea></label>
      <label>길이<select class="pl-input" id="ylfMin">${[4, 5, 6, 7].map(m => `<option value="${m}" ${m === 5 ? 'selected' : ''}>${m}분</option>`).join('')}</select></label>
      <label>임시 목소리 (맥 음성)<select class="pl-input" id="ylfVoice">${['Eddy', 'Reed', 'Rocko', 'Yuna', 'Flo', 'Sandy'].map(v => `<option>${v}</option>`).join('')}</select></label></div>
      ${msg ? `<p class="pl-error">${esc(msg)}</p>` : ''}<div class="actions"><button type="button" class="btn primary" data-ylf-start>이 주제로 대본 만들기 (Claude 3~8분)</button></div>${old}`);
  }
  function sceneRow(s, i) {
    const c = s.card || {}, cl = s.clip || {}, card = s.show === 'card';
    const kind = `<select data-ylf-s="${i}" data-k="card.kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
    const cardF = c.kind === 'list' ? `<input data-ylf-s="${i}" data-k="card.items" value="${esc((c.items || []).join(' / '))}" placeholder="목록 (/ 로 나눠요)">`
      : c.kind === 'number' ? `<div class="row"><input data-ylf-s="${i}" data-k="card.value" value="${esc(c.value)}" placeholder="큰 숫자 (예: 2.3배)"><input data-ylf-s="${i}" data-k="card.sub" value="${esc(c.sub)}" placeholder="출처·부제"></div>`
      : c.kind === 'vs' ? `<div class="row"><input data-ylf-s="${i}" data-k="card.left.name" value="${esc(c.left?.name)}" placeholder="왼쪽 이름"><input data-ylf-s="${i}" data-k="card.right.name" value="${esc(c.right?.name)}" placeholder="오른쪽 이름"></div><div class="row"><input data-ylf-s="${i}" data-k="card.left.items" value="${esc((c.left?.items || []).join(' / '))}" placeholder="왼쪽 (/ 로)"><input data-ylf-s="${i}" data-k="card.right.items" value="${esc((c.right?.items || []).join(' / '))}" placeholder="오른쪽 (/ 로)"></div>`
      : `<input data-ylf-s="${i}" data-k="card.sub" value="${esc(c.sub)}" placeholder="${c.kind === 'quote' ? '누가 한 말' : '부제'}">`;
    const vis = card ? `<div class="row">${kind}<input data-ylf-s="${i}" data-k="card.title" value="${esc(c.title)}" placeholder="카드 제목"></div>${cardF}`
      : `<div class="small">필요한 화면: <b>${esc(cl.query)}</b></div><div class="row"><input data-ylf-s="${i}" data-k="clip.url" value="${esc(cl.url)}" placeholder="유튜브 링크 또는 내 파일 경로"><input data-ylf-s="${i}" data-k="clip.start" value="${esc(cl.start)}" placeholder="시작 (예 1:23)" style="max-width:120px"></div>${s.clipFile ? '<div class="small">✓ 받아 둠</div>' : cl.url ? '<div class="small">받기 전</div>' : '<div class="small">링크가 없으면 이 장면은 큰 글씨 카드로 나가요</div>'}`;
    return `<div class="ylf-sc"><span class="n">${i + 1}</span><span class="ylf-part">${esc(PART[s.part] || s.part)}</span>
      <textarea data-ylf-s="${i}" data-k="say" aria-label="장면 ${i + 1} 내레이션">${esc(s.say)}</textarea>
      <div class="ylf-vis"><div class="row"><select data-ylf-s="${i}" data-k="show"><option value="card" ${card ? 'selected' : ''}>🟥 설명 카드</option><option value="clip" ${card ? '' : 'selected'}>🎬 실제 영상</option></select></div>${vis}</div></div>`;
  }
  function s2() {
    const has = J.scenes.length, cards = J.scenes.filter(s => s.show === 'card').length;
    if (!has) return step(2, '대본', false, `<p class="ylf-note">Claude 가 주제를 조사(한·영 검색, A·B 등급 사실만)하고 헬마드 공식으로 장면별 대본을 써요.</p><div class="actions"><button type="button" class="btn primary" data-ylf-run="script" ${dis()}>대본 만들기 (Claude 3~8분)</button></div>`);
    const titles = [...new Set([J.title, ...(J.titles || [])].filter(Boolean))];
    return step(2, '대본', true, `<div class="ylf-lab">영상 제목 (고르거나 직접)</div><div class="ylf-ttl" role="radiogroup">${titles.map(t => `<label><input type="radio" name="ylfTitle" data-ylf-title="${esc(t)}" ${t === J.title ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>
      <label>제목 직접 고치기<input class="pl-input" data-ylf-f="title" maxlength="100" value="${esc(J.title)}"></label>
      <p class="ylf-note" style="margin-top:12px"><b>장면 ${has}개</b> · 설명 카드 ${cards} · 실제 영상 ${has - cards} · 예상 길이 ${mmss(J.total || 0)}. 말이나 화면을 고치면 바로 저장돼요 (목소리·카드는 고친 장면만 다시 만들어요).</p>
      <div class="ylf-scs">${J.scenes.map(sceneRow).join('')}</div>
      ${J.sources && J.sources.length ? `<details style="margin-top:10px"><summary>대본에 쓴 사실과 출처 (${J.sources.length})</summary><ul class="ylf-src">${J.sources.map(x => `<li>[${esc(x.grade)}] ${esc(x.fact)} ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">출처 ↗</a>` : ''}</li>`).join('')}</ul></details>` : ''}
      ${J.research ? `<p class="small"><a class="pl-link" href="${esc(fileUrl('조사/research.md'))}" target="_blank" rel="noopener">조사 파일 research.md ↗</a></p>` : ''}
      <div class="actions"><button type="button" class="btn" data-ylf-run="script" ${dis()} data-ylf-confirm="대본을 처음부터 다시 쓸까요? 지금 고친 내용은 사라져요.">대본 다시 만들기</button></div>`, `${has}장면`);
  }
  // 목소리 엔진 (실행기 api 142): 맥 기본 / 내 목소리 (맥에서 복제) / edge-tts
  let VO = null, voAt = 0;
  async function loadVo() { if (voAt && Date.now() - voAt < 15000) return; voAt = Date.now(); try { VO = await api('/vo/status'); rerender(); } catch {} }
  function voiceFields() {
    const sel = (f, list, cur, label) => `<label>${label}<select class="pl-input" data-ylf-f="${f}">${list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    const say = sel('voice', (J.voices || []).map(v => [v, v]), J.voice, '목소리');
    if (!(runnerApi >= 143)) return say + '<p class="ylf-note">내 목소리·edge-tts: 맥 실행기 업데이트 필요</p>';
    loadVo();
    const en = J.engine || 'say', eng = sel('engine', [['say', '맥 기본'], ['clone', '내 목소리 (맥에서 복제)'], ['edge', 'edge-tts']], en, '목소리 엔진');
    if (en === 'say') return eng + say;
    if (en === 'edge') return eng + sel('edgeVoice', (VO?.edge.voices || [J.edgeVoice]).map(v => [v, v]), J.edgeVoice, `edge-tts 목소리${VO && !VO.edge.ok ? ' (이 맥에 edge-tts 없음)' : ''}`);
    const note = !VO ? '' : !VO.clone.ok ? '이 맥(인텔)에서는 내 목소리 복제가 안 돼요. edge-tts·맥 기본 목소리를 써 주세요.' : !VO.sample ? '유튜브 7번 "자막·대본·목소리" 칸의 "① 내 목소리 녹음"에서 먼저 저장해 주세요.' : !VO.clone.ready[J.cloneModel] ? '처음에는 목소리 모델을 받아서 오래 걸려요.' : '';
    return eng + sel('cloneModel', [['hq', '고품질 (1.7B)'], ['fast', '빠름 (0.6B)']], J.cloneModel, '품질')
      + `<label>시드 <span class="small">(고정하면 톤이 일정해요)</span><input class="pl-input" type="number" min="0" data-ylf-f="seed" value="${esc(J.seed)}"></label>`
      + (note ? `<p class="ylf-note" style="grid-column:1/-1">${esc(note)}</p>` : '');
  }
  function s3() {
    const ok = J.scenes.length && J.voiced === J.scenes.length, en = J.engine || 'say';
    return step(3, '목소리 (임시)', ok, `<p class="ylf-note">장면마다 읽어서 길이를 맞춰요. 고친 장면만 다시 읽어요. 설정을 바꾸면 아래 버튼을 다시 눌러 주세요.</p>
      <div class="ylf-grid" style="margin-top:8px">${voiceFields()}
      ${en === 'clone' ? '' : `<label>말 빠르기 <span class="small">(${J.rate})</span><input type="range" min="170" max="235" step="5" value="${J.rate}" data-ylf-f="rate"></label>`}</div>
      <p style="margin:8px 0 0"><label class="small" style="display:flex;flex-direction:row;align-items:center;gap:8px"><input type="checkbox" style="width:auto" data-ylf-f="noVoice" ${J.noVoice === false ? 'checked' : ''}> 완성 영상에 이 목소리 넣기 (끄면 소리 없이 만들어서 캡컷에서 직접 녹음해요)</label></p>
      <div class="actions"><button type="button" class="btn primary" data-ylf-run="voice" ${dis(!J.scenes.length)}>${ok ? '목소리 다시 맞추기' : '임시 목소리 만들기'}</button><span class="small">${J.voiced || 0}/${J.scenes.length} 장면 · 전체 ${mmss(J.total || 0)}</span></div>`, ok ? mmss(J.total) : '', !J.scenes.length);
  }
  function s4() {
    const clips = J.scenes.filter(s => s.show === 'clip'), linked = clips.filter(s => s.clip && s.clip.url).length;
    return step(4, '실제 영상 장면', clips.length > 0 && J.clipsReady === linked && linked > 0, `<p class="ylf-note">대본의 🎬 장면마다 링크와 시작 시각을 넣으면 그 장면 길이만큼만 받아요. 링크가 없는 장면은 큰 글씨 카드로 나가요.</p>
      <p class="ylf-warn">남의 경기 영상은 저작권(Content ID) 위험이 커요. 내 촬영·허락받은 영상·UWW 공식 위주로, 한 장면 8초 이하로 써요.</p>
      <div class="actions"><button type="button" class="btn primary" data-ylf-run="clips" ${dis(!linked)}>영상 장면 받기</button><span class="small">영상 장면 ${clips.length}개 · 링크 넣음 ${linked} · 받아 둠 ${J.clipsReady || 0}</span></div>`, `${J.clipsReady || 0}/${clips.length}`, !J.scenes.length);
  }
  function s5() {
    const v = J.outFile || J.previewFile;
    return step(5, '만들기 (1920x1080)', !!J.outFile, `${J.mascot ? '' : `<p class="ylf-note">마스코트 그림이 아직 없어서 프로필 사진으로 그려요. 투명 배경 전신 그림을 <code>${esc(J.mascotPath)}</code> 로 넣으면 카드·썸네일에 들어가요.</p>`}
      <div class="actions"><button type="button" class="btn" data-ylf-run="render" data-ylf-preview ${dis(!J.scenes.length)}>앞 40초 미리보기</button><button type="button" class="btn primary" data-ylf-run="render" ${dis(!J.scenes.length)}>전체 만들기</button></div>
      ${v ? `<video id="ylfVid" controls playsinline preload="metadata" src="${esc(fileUrl(v))}"></video><p class="small">${J.outFile ? '전체 영상' : '앞 40초 미리보기'} · <a class="pl-link" href="${esc(fileUrl(v, true))}">내려받기 ⬇</a></p>` : ''}`, J.outFile ? mmss(J.total) : '', !J.scenes.length);
  }
  function s6() {
    return step(6, '썸네일 (1280x720)', !!J.thumbFile, `<div class="ylf-grid"><label>흰 줄 (8자 안팎)<input class="pl-input" data-ylf-th="l1" maxlength="20" value="${esc(J.thumb?.l1)}"></label><label>빨간 줄 (8자 안팎)<input class="pl-input" data-ylf-th="l2" maxlength="20" value="${esc(J.thumb?.l2)}"></label></div>
      <div class="actions"><button type="button" class="btn primary" data-ylf-run="thumb" ${dis(!(J.thumb?.l1 && J.thumb?.l2))}>썸네일 만들기</button></div>
      ${J.thumbFile ? `<img class="ylf-th" alt="롱폼 썸네일" src="${esc(fileUrl(J.thumbFile))}"><p class="small"><a class="pl-link" href="${esc(fileUrl(J.thumbFile, true))}">내려받기 ⬇</a></p>` : ''}`, '', !J.scenes.length);
  }
  function s7() {
    return step(7, '업로드 글', !!J.upload, J.upload ? `<textarea class="ylf-up" readonly>${esc(J.upload)}</textarea><div class="actions"><button type="button" class="btn" data-ylf-copy>복사하기</button><span class="small">챕터는 번호 장 카드 시각으로 자동이에요.</span></div>` : '<p class="ylf-note">전체 만들기가 끝나면 제목·설명·챕터·참고 자료·영상 출처가 생겨요.</p>', '', !J.outFile);
  }

  // ---------- ♻️ 롱폼 재가공 ----------
  const RX_API = 191, RX = { url: '', name: '', up: '' };
  const MINS = [3, 5, 8, 10, 12];
  function r1(old) {
    const d = mem().rxDraft || {};
    return step(1, '롱폼 영상 넣기', false, `<div class="ylf-grid"><label style="grid-column:1/-1">유튜브 링크<input class="pl-input" id="ylfSrc" autocomplete="off" placeholder="https://www.youtube.com/watch?v=…" value="${esc(RX.url || d.url || '')}"></label>
      <label style="grid-column:1/-1">또는 내 영상 파일 올리기<input type="file" id="ylfFile" accept="video/*,.mkv"><span class="small" id="ylfUp" role="status" aria-live="polite">${esc(RX.up)}</span></label>
      <label style="grid-column:1/-1">주제 <span class="small">(비우면 AI가 영상을 보고 정해요)</span><input class="pl-input" id="ylfRxTopic" maxlength="120" placeholder="예: 심권호의 옆굴리기는 왜 못 막았을까" value="${esc(d.topic || '')}"></label>
      <label style="grid-column:1/-1">꼭 넣고 싶은 말 (선택)<textarea class="pl-input" id="ylfRxAngle" rows="2" maxlength="400">${esc(d.angle || '')}</textarea></label>
      <label>완성 길이<select class="pl-input" id="ylfRxMin">${MINS.map(m => `<option value="${m}" ${m === (+d.minutes || 5) ? 'selected' : ''}>약 ${m}분</option>`).join('')}</select></label></div>
      <p class="ylf-warn">남의 영상은 저작권 신고(Content ID)가 걸릴 수 있어요. 내 촬영이나 허락받은 영상이 안전해요.</p>
      ${msg ? `<p class="pl-error" role="alert">${esc(msg)}</p>` : ''}<div class="actions"><button type="button" class="btn primary" data-ylf-rxstart>내 스타일로 다시 만들기</button><span class="small">초안 영상까지 한 번에 만들어요. 영상 길이에 따라 10~30분.</span></div>${old}`);
  }
  function r1done() {
    const S = J.src || {}, again = J.scenes.length ? `<button type="button" class="btn" data-ylf-run="remix" data-ylf-rewrite ${dis()} data-ylf-confirm="주제와 길이에 맞춰 대본을 처음부터 다시 쓸까요? 지금 고친 내용은 사라져요.">대본부터 다시 만들기</button>` : `<button type="button" class="btn primary" data-ylf-run="remix" ${dis()}>이어서 만들기</button>`;
    return step(1, '원본 영상', !!S.file, `<p style="margin:0"><b>${esc(S.title || S.url)}</b>${S.channel ? ' · ' + esc(S.channel) : ''}${S.duration ? ' · ' + mmss(S.duration) : ''}</p>
      <div class="ylf-grid" style="margin-top:10px"><label style="grid-column:1/-1">주제<input class="pl-input" data-ylf-f="topic" maxlength="120" value="${esc(J.topicAuto && !J.scenes.length ? '' : J.topic)}" placeholder="AI가 영상을 보고 정해요"></label><label>화면 맨 아래 출처<input class="pl-input" data-ylf-f="srcCredit" maxlength="80" value="${esc(S.channel || '')}" placeholder="${esc(S.title || '채널 이름')}"></label><label>완성 길이<select class="pl-input" data-ylf-f="minutes">${[...new Set([...MINS, J.minutes])].sort((a, b) => a - b).map(m => `<option value="${m}" ${m === J.minutes ? 'selected' : ''}>약 ${m}분</option>`).join('')}</select></label></div>
      <div class="actions">${again}<button type="button" class="btn ghost" data-ylf-new>＋ 다른 영상 넣기</button>${mine().length > 1 ? `<label class="ylf-lab" style="flex-direction:row;align-items:center">하던 작업 <select class="pl-input" data-ylf-pick style="min-height:40px"><option value="">고르기</option>${mine().map(x => `<option value="${esc(x.id)}" ${x.id === J.id ? 'selected' : ''}>${esc(x.title || x.topic)}</option>`).join('')}</select></label>` : ''}</div>`);
  }
  function r2() {   // 완성 영상
    const v = J.outFile, STY = { siseon: '격투시선 (기본)', youmat: '유맛 · 풀영상 다큐', maestro: '스포츠 다큐', baron: '캐릭터' };
    return step(2, '완성 영상', !!v, `${v ? `<video id="ylfVid" controls playsinline preload="metadata" src="${esc(fileUrl(v))}"></video><p class="small"><a class="pl-link" href="${esc(fileUrl(v, true))}">내려받기 ⬇</a> · 맥에는 <code>${esc(J.dlDir)}</code> 에도 있어요</p>` : '<p class="ylf-note">다 만들면 여기에서 볼 수 있어요.</p>'}
      <div class="ylf-grid" style="margin-top:8px"><label>화면 스타일<select class="pl-input" data-ylf-f="style">${Object.entries(STY).map(([k, l]) => `<option value="${k}" ${k === J.style ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <p style="margin:10px 0 0"><label class="small" style="display:flex;flex-direction:row;align-items:center;gap:8px"><input type="checkbox" style="width:auto" data-ylf-f="noVoice" ${J.noVoice === false ? 'checked' : ''}> 해설을 임시 목소리로 넣기 (끄면 원본 소리와 자막만. 내 목소리는 아래 녹음 원고로 녹음해요)</label></p>
      ${J.noVoice === false ? `<div class="ylf-grid" style="margin-top:8px">${voiceFields()}</div>` : ''}
      <div class="actions"><button type="button" class="btn primary" data-ylf-run="render" ${dis(!J.scenes.length)}>고친 대로 다시 만들기</button><span class="small">고친 장면만 새로 만들어요</span></div>`, v ? mmss(J.total) : '', !J.scenes.length);
  }
  function rxRow(s, i) {
    const chap = s.show === 'card', c = s.clip || {}, f = (k, v, ph, w) => `<input data-ylf-s="${i}" data-k="${k}" value="${esc(v)}" placeholder="${ph}" aria-label="장면 ${i + 1} ${ph}" ${w ? `style="max-width:${w}px"` : ''}>`;
    return `<div class="ylf-sc"><span class="n">${i + 1}</span><span class="ylf-part">${chap ? '장 제목' : s.orig ? '원본 소리' : '해설'}</span>
      <textarea data-ylf-s="${i}" data-k="say" aria-label="장면 ${i + 1} ${s.orig ? '자막' : '해설'}">${esc(s.say)}</textarea>
      <div class="ylf-vis">${chap ? f('card.title', s.card?.title, '검은 화면에 뜰 제목') : `<div class="row"><button type="button" class="btn ghost" data-ylf-see="${i}" title="원본에서 이 장면 보기">▶ 보기</button><button type="button" class="btn ghost" data-ylf-now="${i}" title="위 원본 영상이 멈춘 곳으로 바꾸기">⏱ 지금 장면으로</button></div>
        <div class="row">${f('clip.start', c.start, '시작', 110)}${s.orig ? f('clip.end', c.end, '끝', 110) : ''}${f('clip.note', c.note, '왼쪽 위 글씨 (경기 · 연도)')}</div>`}
        <button type="button" class="pl-link" data-ylf-del="${i}" style="justify-self:start">이 장면 빼기</button></div></div>`;
  }
  function r3() {
    const n = J.scenes.length; if (!n) return step(3, '말과 장면 고치기', false, '<p class="ylf-note">대본이 나오면 줄마다 고칠 수 있어요.</p>', '', true);
    const o = J.scenes.filter(s => s.orig).length, titles = [...new Set([J.title, ...(J.titles || [])].filter(Boolean))];
    return step(3, '말과 장면 고치기', true, `<div class="ylf-lab">영상 제목</div><div class="ylf-ttl" role="radiogroup">${titles.map(t => `<label><input type="radio" name="ylfTitle" data-ylf-title="${esc(t)}" ${t === J.title ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>
      <div style="position:sticky;top:0;z-index:2;background:var(--panel);padding:8px 0"><div class="small">원본 영상 · 장면을 바꾸려면 여기에서 멈추고 그 줄의 "⏱ 지금 장면으로"</div><video id="ylfSrcVid" controls playsinline preload="metadata" style="max-width:420px" src="${esc(`${RUNNER}/lf/${encodeURIComponent(J.id)}/file?path=${encodeURIComponent(J.src.file || '소스/원본.mp4')}`)}"></video></div>
      <p class="ylf-note"><b>장면 ${n}개</b> · 원본 소리 ${o}개 · 약 ${mmss(J.total || 0)}. 고치면 바로 저장돼요. 다 고치고 위 "고친 대로 다시 만들기"를 누르세요.</p>
      <div class="ylf-scs">${J.scenes.map(rxRow).join('')}</div>
      ${J.sources && J.sources.length ? `<details style="margin-top:10px"><summary>대본에 쓴 사실과 출처 (${J.sources.length})</summary><ul class="ylf-src">${J.sources.map(x => `<li>[${esc(x.grade)}] ${esc(x.fact)} ${/^https?:/.test(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">출처 ↗</a>` : ''}</li>`).join('')}</ul></details>` : ''}`, `${n}장면`);
  }
  const r4 = () => J.record ? step(4, '녹음 원고', true, `<p class="ylf-note">줄마다 완성 영상 시각과 쓸 수 있는 초가 적혀 있어요.</p><textarea class="ylf-up" readonly aria-label="녹음 원고">${esc(J.record)}</textarea><div class="actions"><button type="button" class="btn" data-ylf-copyrec>복사하기</button></div>`) : '';

  window.ytLongformEmbed = function () {
    if (runnerOnline === false) return '<p class="pl-error" role="alert"><b>실행기가 꺼져 있어요.</b> 롱폼은 맥 실행기가 만들어요. <code>~/Desktop/유투브/실행기/실행기 켜기.command</code> 를 더블클릭하세요.</p>';
    if (typeof runnerApi === 'number' && runnerApi && runnerApi < API) return '<p class="pl-error" role="alert"><b>실행기를 업데이트해야 롱폼 제작을 쓸 수 있어요.</b> 사이트의 \'실행기 업데이트\' 버튼을 눌러 주세요.</p>';
    if (rx() && typeof runnerApi === 'number' && runnerApi && runnerApi < RX_API) return '<p class="pl-error" role="alert"><b>실행기를 업데이트하면 롱폼 재가공을 쓸 수 있어요.</b> 위 "실행기 업데이트" 버튼을 눌러 주세요.</p>';
    const want = cur();
    if (want && (!J || J.id !== want)) { load(want); return '<p class="small">롱폼 작업을 불러오는 중…</p>'; }
    if (!want && J) J = null;
    if (!J) return `<div class="ylf">${s1()}</div>`;
    if (J.src) { if (jobs === null) loadJobs(); return `<div class="ylf">${runBox()}${r1done()}${r2()}${r3()}${r4()}${J.scenes.length ? s6().replace('>6<', '>5<') + s7().replace('>7<', '>6<') : ''}</div>`; }
    return `<div class="ylf">${runBox()}${s1()}${s2()}${s3()}${s4()}${s5()}${s6()}${s7()}</div>`;
  };

  // ---------- 이벤트 ----------
  document.addEventListener('click', async e => {
    if (e.target.closest('button[data-pl-lfremix]')) { ytPipe.longform = ytPipe.remix = true; ytPipe.playlist = false; ytPipe.ideaId = ''; msg = ''; rerender(); return; }
    if (e.target.closest('button[data-pl-longform]')) { ytPipe.remix = false; ytPipe.longform = true; ytPipe.playlist = false; ytPipe.ideaId = ''; rerender(); return; }
    if (e.target.closest('button[data-yp-format],button[data-pl-playlist]')) { ytPipe.longform = false; return; }
    if (!e.target.closest('.ylf')) return;
    const b = sel => e.target.closest(sel);
    if (b('[data-ylf-start]')) {
      const topic = (document.getElementById('ylfTopic')?.value || '').trim() || TOPIC_EX, angle = (document.getElementById('ylfAngle')?.value || '').trim();
      const minutes = +(document.getElementById('ylfMin')?.value || 5), voice = document.getElementById('ylfVoice')?.value || 'Eddy';
      msg = ''; const btn = b('[data-ylf-start]'); btn.disabled = true; btn.textContent = '시작하는 중…';
      try { J = await api('/lf/start', { topic, angle, minutes, voice, ch: ch() }); mem().jobId = J.id; mem().draftTopic = ''; mem().draftAngle = ''; persist(); jobs = null; J = await api(`/lf/${encodeURIComponent(J.id)}/run`, { step: 'script' }); poll(); } catch (err) { msg = err.message; }
      rerender(); return;
    }
    if (b('[data-ylf-rxstart]')) {
      const v = id => (document.getElementById(id)?.value || '').trim(), src = v('ylfSrc'); if (RX.upping) { toast('파일이 다 올라간 뒤 눌러 주세요.'); return; }
      if (!src) { msg = '유튜브 링크를 넣거나 영상 파일을 올려 주세요.'; rerender(); return; }
      msg = ''; const btn = b('[data-ylf-rxstart]'); btn.disabled = true; btn.textContent = '시작하는 중…';
      try { J = await api('/lf/start', { src, srcTitle: src === RX.url ? RX.name : '', topic: v('ylfRxTopic'), angle: v('ylfRxAngle'), minutes: +v('ylfRxMin') || 5, ch: ch() }); mem().rxDraft = {}; RX.url = RX.name = RX.up = ''; setCur(J.id); jobs = null; J = await api(`/lf/${encodeURIComponent(J.id)}/run`, { step: 'remix' }); poll(); } catch (err) { msg = err.message; }
      rerender(); return;
    }
    if (b('[data-ylf-new]')) { setCur(''); J = null; jobs = null; rerender(); return; }
    if (b('[data-ylf-stop]')) { try { await api(`/lf/${encodeURIComponent(J.id)}/stop`, {}); } catch {} return; }
    if (!J) return;
    const see = b('[data-ylf-see]'), now = b('[data-ylf-now]'), del = b('[data-ylf-del]'), sv = document.getElementById('ylfSrcVid');
    if (see && sv) { const s = J.scenes[+see.dataset.ylfSee]; sv.currentTime = secs(s.clip.start); sv.play().catch(() => {}); return; }
    if (now && sv) { const s = J.scenes[+now.dataset.ylfNow], L = s.orig ? secs(s.clip.end) - secs(s.clip.start) : 0; const at = SV.id === J.id ? SV.t : sv.currentTime; s.clip.start = tstr(at); if (s.orig) s.clip.end = tstr(at + Math.max(1.5, L)); await save({ scenes: J.scenes });
      for (const k of ['start', 'end']) { const el = document.querySelector(`[data-ylf-s="${now.dataset.ylfNow}"][data-k="clip.${k}"]`); if (el) el.value = s.clip[k]; } toast('이 장면으로 바꿨어요.'); return; }
    if (del) { if (!confirm('이 장면을 뺄까요?')) return; await save({ scenes: J.scenes.filter((_, i) => i !== +del.dataset.ylfDel) }); rerender(); return; }
    if (b('[data-ylf-copyrec]')) { try { await navigator.clipboard.writeText(J.record || ''); toast('녹음 원고를 복사했어요.'); } catch { toast('복사에 실패했어요. 글을 직접 선택해 복사해 주세요.'); } return; }
    const rs = b('[data-ylf-run]'); if (rs) { if (rs.dataset.ylfConfirm && !confirm(rs.dataset.ylfConfirm)) return; await runStep(rs.dataset.ylfRun, rs.hasAttribute('data-ylf-preview') ? { preview: true } : rs.hasAttribute('data-ylf-rewrite') ? { rewrite: true } : {}); return; }
    if (b('[data-ylf-copy]')) { try { await navigator.clipboard.writeText(J.upload || ''); toast('업로드 글을 복사했어요.'); } catch { toast('복사에 실패했어요. 글을 직접 선택해 복사해 주세요.'); } }
  });
  const secs = t => String(t || '0').split(':').reduce((a, x) => a * 60 + (+x || 0), 0), tstr = x => { x = Math.round(Math.max(0, x) * 10) / 10; const h = Math.floor(x / 3600), m = Math.floor(x % 3600 / 60), s = (x % 60).toFixed(1).padStart(4, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
  function upload(file) {
    if (!file) return; const x = new XMLHttpRequest(), show = t => { RX.up = t; const el = document.getElementById('ylfUp'); if (el) el.textContent = t; }; RX.upping = true;
    x.open('POST', RUNNER + '/upload?name=' + encodeURIComponent(file.name)); x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = e => e.lengthComputable && show(`올리는 중 ${Math.round(e.loaded / e.total * 100)}%`);
    x.onload = () => { RX.upping = false; let j = {}; try { j = JSON.parse(x.responseText); } catch {} if (x.status !== 200 || !j.path) return show('올리지 못했어요: ' + (j.error || x.status)); RX.url = j.path; RX.name = file.name.replace(/\.[^.]+$/, ''); const i = document.getElementById('ylfSrc'); if (i) i.value = j.path; show('✓ 올렸어요: ' + file.name); };
    x.onerror = () => { RX.upping = false; show('올리지 못했어요. 실행기가 켜져 있는지 봐 주세요.'); }; x.send(file);
  }
  // 원본 영상 위치 기억: 칸을 고치면 화면을 새로 그려서, 멈춰 둔 곳으로 되돌려요
  const SV = { id: '', t: 0, el: null };
  for (const ev of ['timeupdate', 'seeking', 'seeked']) document.addEventListener(ev, e => { if (e.target.id === 'ylfSrcVid' && SV.el === e.target) SV.t = e.target.currentTime; }, true);
  document.addEventListener('loadedmetadata', e => { const v = e.target; if (v.id !== 'ylfSrcVid' || !J) return; if (SV.id !== J.id) { SV.id = J.id; SV.t = 0; } const t = SV.t; SV.el = v; if (t) v.currentTime = t; }, true);
  const setPath = (o, k, v) => { const ks = k.split('.'); let x = o; for (const q of ks.slice(0, -1)) x = x[q] = x[q] || {}; x[ks[ks.length - 1]] = v; };
  document.addEventListener('input', e => {
    const el = e.target; if (!el.closest || !el.closest('.ylf')) return;
    const dk = { ylfSrc: 'url', ylfRxTopic: 'topic', ylfRxAngle: 'angle' }[el.id]; if (dk) { (mem().rxDraft ||= {})[dk] = el.value; if (dk === 'url') RX.url = ''; persist(); return; }
    if (el.id === 'ylfTopic') { mem().draftTopic = el.value; persist(); } else if (el.id === 'ylfAngle') { mem().draftAngle = el.value; persist(); }
  });
  document.addEventListener('change', async e => {
    const el = e.target; if (!el.closest || !el.closest('.ylf')) return;
    if (el.id === 'ylfFile') { upload(el.files && el.files[0]); return; }
    if (el.id === 'ylfRxMin') { (mem().rxDraft ||= {}).minutes = +el.value; persist(); return; }
    if (el.matches('[data-ylf-pick]')) { if (el.value) { setCur(el.value); J = null; rerender(); } return; }
    if (!J) return;
    if (el.dataset.ylfTitle != null) { await save({ title: el.dataset.ylfTitle }); rerender(); return; }
    if (el.dataset.ylfF === 'noVoice') { await save({ noVoice: !el.checked }); rerender(); return; }
    if (el.dataset.ylfF) { await save({ [el.dataset.ylfF]: el.dataset.ylfF === 'rate' ? +el.value : el.value.trim() }); rerender(); return; }
    if (el.dataset.ylfTh) { await save({ thumb: { ...J.thumb, [el.dataset.ylfTh]: el.value.trim() } }); rerender(); return; }
    if (el.dataset.ylfS != null) {
      const s = J.scenes[+el.dataset.ylfS]; if (!s) return; const k = el.dataset.k;
      const v = /items$/.test(k) ? el.value.split('/').map(x => x.trim()).filter(Boolean) : el.value;
      setPath(s, k, v);
      await save({ scenes: J.scenes });
      if (k === 'show' || k === 'card.kind') rerender(); else { const n = document.querySelector('.ylf-step .ylf-note b'); if (n) n.textContent = `장면 ${J.scenes.length}개`; }
    }
  });
})();

// ===== 플랫폼 공통 "한 단계씩" 작업 틀 =====
// 모든 플랫폼 화면이 같은 틀을 쓴다: 위에 단계 막대 → 가운데 지금 단계 카드(큰 버튼 하나) → 결과 상자 → 이전/다음.
// 플랫폼마다 단계 정의 {id,name,title,desc,btn,isDone(item),result(item),run(item)} 만 다르다.
// 기존 기능(원고 만들기·편집기·네이버 복사·브리지·게시 확인·유튜브 실행기·인스타툰)은 그대로 부르고 새로 만들지 않는다.
// 이 파일이 "오늘 글 하나 쓰기"(fieldnote-steps.js)의 흐름도 흡수했다.
(() => {
  const KEY = 'fieldnote-pipeline-v1', OLD_KEY = 'fieldnote-steps-v1';
  const CLAUDE_URL = 'https://claude.ai/new';
  const PAGE = 5;
  const WRITE_URL = { blog: 'https://blog.naver.com/PostWriteForm.naver', x: 'https://x.com/compose/post', telegram: 'https://web.telegram.org/', insta: 'https://www.instagram.com/', threads: 'https://www.threads.com/', youtube: 'https://studio.youtube.com/' };
  const NAME = { blog: '네이버', x: 'X', telegram: 'Telegram', insta: '인스타', threads: 'Threads', youtube: 'YouTube Studio' };

  // ----- 저장되는 상태 (이 브라우저) -----
  let S = { sel: {}, opened: {}, instaMode: 'toon', igSel: {}, igLoaded: 'insta-sing' };
  try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) {}
  S.sel = S.sel || {}; S.opened = S.opened || {}; S.igSel = S.igSel || {}; S.fxRefs = S.fxRefs || {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
  // 예전 "오늘 글 하나 쓰기"에서 하던 작업 이어받기
  try {
    const old = JSON.parse(localStorage.getItem(OLD_KEY) || '{}'), c = PF_KEY[old.pf];
    if (c && old.postId && !S.sel[c] && !S.migrated) { S.sel[c] = { postId: old.postId }; }
    S.migrated = true; save();
  } catch (_) {}
  // 인스타 계정마다 '작업 중' 선택을 따로 기억한다 (계정을 바꾸면 선택을 맞바꿈)
  const T0 = () => T;
  function igSync() {
    const want = igCur();
    if (!IG_BY_ID[S.igLoaded]) S.igLoaded = 'insta-sing';
    if (want === S.igLoaded) return;
    S.igSel[S.igLoaded] = S.sel.insta; S.sel.insta = S.igSel[want] || {}; S.igLoaded = want;
    for (const k of ['view', 'pick', 'custom', 'page', 'manual', 'err', 'askCopied', 'busy', 'answer', 'url', 'seen', 'link']) { const o = T0()[k]; if (o) delete o.insta; }
    save();
  }
  // 오늘 할 일: 다른 계정·채널의 진행 상황을 잠깐 그쪽 기준으로 계산
  function withRoute(route, fn) {
    const pIg = igLock, pYt = db.profile.ytChannelTab;
    try {
      if (IG_BY_ID[route]) igLock = route;
      else if (route === 'youtube') { if (YT_LOCKS[pYt]) db.profile.ytChannelTab = 'yt-wrestling'; }
      else if (YT_LOCKS[route]) db.profile.ytChannelTab = route;
      return fn();
    } finally { igLock = pIg; db.profile.ytChannelTab = pYt; }
  }
  // ----- 잠깐 쓰는 상태 -----
  const T = { view: {}, manual: {}, busy: {}, err: {}, askCopied: {}, answer: {}, pick: {}, custom: {}, page: {}, url: {}, seen: {}, link: {}, caption: {}, logOpen: null, ytFmt: null, redo1: {} };

  const marksOf = body => {
    const b = String(body || '');
    const mine = (b.match(/\[(?:내|직접) 경험[^\]]*\]/g) || []).length, check = (b.match(/\[확인 필요[^\]]*\]/g) || []).length;
    const other = placeholderLines(b).filter(l => !/^\[(?:내|직접) 경험|^\[확인 필요/.test(l)).length;
    return { mine, check, other, total: mine + check + other };
  };
  const marksText = m => `[내 경험] ${m.mine}곳 · [확인 필요] ${m.check}곳${m.other ? ` · 빈 자리 ${m.other}곳` : ''}`;
  const num = n => Number(n).toLocaleString('ko-KR');
  const isLocalOnly = () => !/^https?:$/.test(location.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  // ===== 공통 도우미 =====
  const unfinished = c => db.posts.filter(p => p.channel === c && !p.publicationCheck && (c !== 'insta' || igOf(p) === igCur())).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const pfIdeas = pf => db.ideas.filter(i => ideaPlatform(i) === pf && (pf !== 'Instagram' || igOf(i) === igCur()))
    .sort((a, b) => (a.sample === b.sample ? 0 : a.sample ? 1 : -1) || (b.created || 0) - (a.created || 0));
  const sampleTag = p => (p && p.sample ? ' <span class="sampletag">예시</span>' : '');

  const DRAFT_JSON = '답은 이 모양으로만 (앞뒤 설명 없이):\n<title>제목</title>\n<body>\n본문 전체 (마크다운)\n</body>';
  function askText(c, idea, fmt) {
    const pf = PF_NAME[c], tone = c === 'blog' ? (db.profile.blogVoice || db.profile.tone) : db.profile.tone;
    if (c === 'insta') {
      const a = igOf(idea.igAccount ? idea : { igAccount: igCur() }), en = IG_BY_ID[a].lang === 'en', rules = en ? ['Facts first: keep fact, quote and opinion separate, and name the source.', 'Cross-check key numbers and dates; mark anything unverified as [확인 필요].', 'Never invent prices, dates, quotes or availability.', 'Do not generalise one person or scene to a whole country or group.', 'Use only short, credited quotes and visuals.'] : COMMON_RULES;
      return [
        en ? `Write an Instagram card-news post for the account "${igName(a)}".` : `인스타그램 카드뉴스 원고를 한국어로 써 주세요. 계정: ${igName(a)}.`,
        `${en ? 'Topic' : '주제'}: ${idea.title}`,
        idea.note ? `${en ? 'Notes' : '메모'}:\n${idea.note}` : '',
        idea.sources ? `${en ? 'Sources' : '참고 자료'}:\n${idea.sources}` : '',
        `${en ? 'Account voice' : '계정 소개·말투'}:\n${igVoice(a)}`,
        igDirective(a),
        idea.fromLink ? igLinkDirective(idea) : '',
        (en ? 'Rules:\n' : '꼭 지켜 주세요:\n') + rules.map(r => '- ' + r).join('\n'),
        fmt || (en ? 'Reply format: first line = title, blank line, then the cards and caption. No other commentary.' : '답은 이렇게만 주세요:\n첫 줄에 제목\n한 줄 비우고 본문\n(다른 설명은 붙이지 마세요)'),
      ].filter(Boolean).join('\n\n');
    }
    return [
      `${pf}에 올릴 글을 한국어로 써 주세요.`,
      `주제: ${idea.title}`,
      idea.note ? `메모:\n${idea.note}` : '',
      idea.sources ? `참고 자료:\n${idea.sources}` : '',
      `형식: ${PLATFORM_FORMAT[pf] || ''}`,
      tone ? `말투:\n${tone}` : '',
      '꼭 지켜 주세요:\n' + [...COMMON_RULES,
        '제가 직접 겪은 일은 지어내지 말고 [내 경험: 무엇을 쓸지] 자리로 비워 두세요.',
        '확인하지 못한 숫자·사실·링크는 만들지 말고 [확인 필요]로 표시하세요.'].map(r => '- ' + r).join('\n'),
      fmt || '답은 이렇게만 주세요:\n첫 줄에 제목\n한 줄 비우고 본문\n(다른 설명은 붙이지 마세요)',
    ].filter(Boolean).join('\n\n');
  }
  function readAnswer(text) {
    const clean = String(text || '').trim().replace(/^\x60{3}[a-z]*\s*/i, '').replace(/\s*\x60{3}$/, '').trim();
    if (!clean) throw Error('AI가 쓴 답을 먼저 붙여 넣어 주세요.');
    try {
      const j = JSON.parse(clean);
      if (j && typeof j.title === 'string' && typeof j.body === 'string' && j.title.trim() && j.body.trim()) return { title: j.title.trim(), body: j.body.trim(), sources: typeof j.sources === 'string' ? j.sources : '' };
    } catch (_) {}
    const lines = clean.split(/\r?\n/), at = lines.findIndex(l => l.trim());
    const title = lines[at].trim().replace(/^[#*\s]+|[*\s]+$/g, '').replace(/^제목\s*[:：]\s*/, '').replace(/^[*\s]+/, '').trim();
    const body = lines.slice(at + 1).join('\n').trim();
    if (!body) throw Error('제목 아래에 본문이 없어요. Claude의 답을 처음부터 끝까지 모두 복사해 붙여 넣어 주세요.');
    if (title.length > 200) throw Error('첫 줄이 너무 길어요. 첫 줄에는 제목만 있어야 해요.');
    return { title, body, sources: '' };
  }
  const igCaption = p => { const cap = window.CodexImg && CodexImg.splitDraft(p.body).caption; return cap ? markdownToPlain(cap) : markdownToPlain(p.body); };
  const postText = (c, p) => c === 'blog' ? naverCopyText(p) : c === 'insta' ? igCaption(p) : markdownToPlain(p.body);

  // 올렸는지(복사·열기·브리지 전송을 했는지)
  const uploaded = (key, p) => !!(S.opened[key] || (p && ['queued', 'published'].includes(p.publish?.state)));
  const urlFormHtml = (key, extra = '') => `<form class="pl-url" data-pl-urlform novalidate>
      <label for="plUrl">올린 글 주소 <span class="small">(올린 글 화면 맨 위 주소창을 복사)</span></label>
      <input id="plUrl" class="pl-input" type="url" inputmode="url" placeholder="https://" value="${esc(T.url[key] || '')}" data-pl-urlinput="${esc(key)}">
      <label class="pl-check"><input type="checkbox" data-pl-seen="${esc(key)}" ${T.seen[key] ? 'checked' : ''}><span>올린 글을 열어 제목·내용·공개 상태를 확인했어요</span></label>${extra}</form>`;
  // 주소 남기기: 성공하면 기록 객체를 돌려준다
  function readUrl(key) {
    const raw = String(T.url[key] || '').trim(), url = raw && workflowURL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (!url) throw Error('주소는 https:// 로 시작해야 해요. 올린 글을 열고 맨 위 주소창을 복사해 붙여 넣으세요.');
    if (!T.seen[key]) throw Error('올린 글을 열어 확인했는지 체크해 주세요.');
    return { url, note: '', at: Date.now() };
  }
  const doneLink = chk => chk && !chk.url ? '올림 · 비공개 채널이라 글 주소가 없어요' : chk ? `올림 · <a href="${esc(chk.url)}" target="_blank" rel="noopener noreferrer">${esc(chk.url)}</a>` : '';

  // ===== 일반 플랫폼 (블로그·X·Telegram·Threads, 인스타 카드뉴스/릴스) =====
  function gItem(c) {
    const s = S.sel[c] = S.sel[c] || {};
    let post = s.postId && db.posts.find(p => p.id === s.postId && p.channel === c) || null;
    if (!post) s.postId = '';
    if (!post && !s.ideaId && !s.empty) { const u = unfinished(c)[0]; if (u) { post = u; s.postId = u.id; } }
    const idea = post ? (db.ideas.find(i => i.id === post.ideaId) || null) : (s.ideaId ? db.ideas.find(i => i.id === s.ideaId) || null : null);
    return { c, post, idea, key: post ? 'p:' + post.id : idea ? 'i:' + idea.id : '', title: post ? post.title : idea ? idea.title : '' };
  }
  function pickerHtml(c, it) {
    const pf = PF_NAME[c], list = pfIdeas(pf), pages = Math.max(1, Math.ceil(list.length / PAGE)), pg = (T.page[c] || 0) % pages, shown = list.slice(pg * PAGE, pg * PAGE + PAGE);
    const cur = T.pick[c] || (it.idea && it.idea.id) || (shown[0] && shown[0].id) || '';
    T.pick[c] = cur;
    return `<div class="pl-picker">${shown.length ? `<div class="pl-topics" role="radiogroup" aria-label="주제">${shown.map(t => `<button type="button" role="radio" aria-checked="${t.id === cur}" class="pl-topic ${t.id === cur ? 'on' : ''}" data-pl-pick="${esc(t.id)}"><span>${esc(t.title)}</span>${t.sample ? '<em>예시</em>' : ''}</button>`).join('')}</div>${pages > 1 ? `<button type="button" class="pl-link" data-pl-more>다른 주제 보기 (${pg + 1}/${pages})</button>` : ''}` : '<p class="small">이 플랫폼에는 아직 주제가 없어요. 아래에 직접 적어 주세요.</p>'}
      <label class="pl-own"><span>또는 직접 적기</span><input id="plCustom" class="pl-input" maxlength="200" placeholder="예) 처음 손절했던 날 배운 것" value="${esc(T.custom[c] || '')}"></label></div>`;
  }
  function commitTopic(c) {
    const own = String(T.custom[c] || '').trim(), pf = PF_NAME[c];
    let idea;
    if (own) {
      idea = { id: uid(), title: own, note: '', sources: '', platform: pf, sample: false, created: Date.now(), ...(c === 'blog' ? { preferredChannel: 'blog' } : c === 'insta' ? { preferredChannel: 'insta', igAccount: igCur() } : {}) };
      db.ideas.unshift(idea); log('새 주제: ' + own); persist(); T.custom[c] = '';
    } else idea = db.ideas.find(i => i.id === T.pick[c]);
    if (!idea) { toast('주제를 하나 골라 주세요.'); return false; }
    const ex = db.posts.find(p => p.ideaId === idea.id && p.channel === c && !p.publicationCheck);
    S.sel[c] = ex ? { postId: ex.id } : { ideaId: idea.id };
    if (ex) toast('이 주제로 만든 원고가 있어서 이어서 해요.');
    save(); return true;
  }
  // AI 초안: 맥 실행기(맥의 Claude Code 구독)로 먼저. 실행기가 없으면 서버 AI(유료, 보통 꺼져 있음) → 그것도 안 되면 Claude 채팅 복사로.
  // requestAiDraft 를 바꿔 끼워서 단계 틀의 'AI 초안 만들기'와 편집기의 '원고 생성' 버튼이 둘 다 이 길로 가요.
  // requestAiDraft 는 페이지 맨 끝 스크립트에 있어서, 페이지가 다 뜬 뒤(DOMContentLoaded)에 바꿔 끼워요.
  function installDraft() {
    if (typeof requestAiDraft !== 'function' || requestAiDraft.viaRunner) return;
    const paidDraft = requestAiDraft;
    const wrapped = async function (c, categoryName, idea) {
      try {
        const j = await FNPlan.runner('postDraft', askText(c, idea, DRAFT_JSON), 51);
        return { title: String(j.title).trim().slice(0, 300), body: String(j.body).trim(), memo: 'AI 1차 초안 · 맥 실행기(Claude Code)' };
      } catch (e) {
        if (!e.offline) throw e;
        try { return await paidDraft(c, categoryName, idea); } catch (_) { throw e; }
      }
    };
    wrapped.viaRunner = true;
    requestAiDraft = wrapped;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installDraft); else installDraft();
  async function autoDraft(c, it) {
    if (T.busy[c]) return;
    installDraft();
    T.busy[c] = true; T.err[c] = ''; repaint(c);
    try {
      const r = await requestAiDraft(c, it.idea.naverCategory, it.idea);
      const post = newPost(it.idea, c, it.idea.sample);
      Object.assign(post, { title: r.title, body: r.body, memo: [post.memo, r.memo].filter(Boolean).join('\n\n'), aiDraft: true });
      db.posts.unshift(post); log('AI 원고 생성: ' + post.title); persist();
      S.sel[c] = { postId: post.id }; save(); toast('AI 초안을 만들었어요.');
    } catch (e) {
      T.manual[c] = true; T.err[c] = e.offline ? e.message + ' 그래서 Claude 채팅으로 이어가요.' : 'AI 자동 생성이 안 됐어요. (' + e.message + ')';
      toast('자동 생성을 못 썼어요. Claude 채팅으로 이어가요.');
    } finally { T.busy[c] = false; repaint(c); }
  }
  function saveManual(c, it) {
    try {
      const d = readAnswer(T.answer[c]);
      const post = newPost(it.idea, c, false);
      Object.assign(post, { title: d.title, body: d.body, sources: d.sources || it.idea.sources || '', status: 'draft', aiDraft: true });
      db.posts.unshift(post); log('원고 저장: ' + post.title); persist();
      S.sel[c] = { postId: post.id }; save(); T.answer[c] = ''; T.err[c] = ''; T.askCopied[c] = false;
      toast('원고를 저장했어요.');
    } catch (e) { T.err[c] = e.message; }
    repaint(c);
  }
  async function manualCopy(c, it) {
    const ok = await copyText(askText(c, it.idea));
    window.open(CLAUDE_URL, '_blank', 'noopener');
    T.askCopied[c] = ok ? true : 'fail';
    toast(ok ? '복사했어요. Claude 입력칸에 붙여 넣고 보내세요.' : '복사하지 못했어요. "부탁 글 보기"를 열어 직접 복사해 주세요.');
    repaint(c);
  }
  function approve(c, it) {
    const p = it.post, m = marksOf(p.body);
    if (m.total) T.err[c] = `아직 빈칸이 ${m.total}개 남았어요. 원고를 열어 먼저 채워 주세요.`;
    else if (!p.checks.every(Boolean)) T.err[c] = '3가지를 모두 체크해야 승인할 수 있어요.';
    else { T.err[c] = ''; p.status = 'approved'; p.updated = Date.now(); log('원고 검수 승인: ' + p.title); persist(); toast('승인했어요. 이제 올릴 차례예요.'); }
    repaint(c);
  }
  function openEditor(it) { if (!it.post || !canLeave()) return; editing = it.post.id; dirty = false; render(); window.scrollTo(0, 0); }
  function copyOpen(c, p) {
    if (p.sample) { toast('예시 원고는 올릴 수 없어요.'); return; }
    if (c === 'blog') { copyToNaver(p.id); S.opened[p.id] = true; save(); setTimeout(() => repaint(c), 400); return; }
    const pending = copyText(postText(c, p)); window.open(WRITE_URL[c], '_blank', 'noopener');
    pending.then(ok => {
      if (!ok) { toast('복사하지 못했어요. 원고를 열어 직접 복사해 주세요.'); return; }
      p.publish = { state: 'queued', requestedAt: Date.now(), url: '', message: '수동 발행 준비' }; S.opened[p.id] = true; save();
      log(CH[c].short + ' 수동 발행 준비: ' + p.title); persist(); toast(`글을 복사했고 ${NAME[c]}를 열었어요. 붙여 넣고 올린 뒤 돌아와 주소를 남기세요.`); repaint(c);
    });
  }
  function recordUrl(c, key, target, label) {
    try {
      target.publicationCheck = readUrl(key); T.err[c] = ''; log('게시물 확인 완료: ' + label); persist(); toast('주소를 남겼어요. 하나 끝냈어요!');
    } catch (e) { T.err[c] = e.message; }
    repaint(c);
  }


  // ===== Telegram 자동 올리기 (서버가 봇으로 채널에 보낸다) =====
  const TG = { info: null, loading: false, sending: {} };   // info: null(모름) | {configured, target}
  function tgLoad() {
    if (TG.info || TG.loading) return;
    if (!/^https?:$/.test(location.protocol)) { TG.info = { configured: false, target: null }; return; }
    TG.loading = true;
    fetch('/api/publish/telegram', { cache: 'no-store', credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
      TG.loading = false; TG.info = { configured: !!(j && j.ok && j.configured), target: j && j.target || null };
      window.tgInfo = TG.info; repaint('telegram', true);
      if (typeof render === 'function' && typeof view !== 'undefined' && view === 'settings') render();
    });
  }
  window.tgLoad = tgLoad;
  const tgOn = () => !!(TG.info && TG.info.configured);
  const tgText = p => `# ${p.title}\n\n${String(p.body || '').trim()}`;
  function tgConfirm(p, again) {
    if (!p || p.sample || TG.sending[p.id]) return;
    const prev = markdownToPlain(tgText(p)).replace(/\s+/g, ' ').trim().slice(0, 140);
    modal(`<div class="modalhead"><h2 id="modalTitle">${again ? '텔레그램에 다시 올릴까요?' : '텔레그램에 올릴까요?'}</h2><button class="close" data-action="close" aria-label="닫기">×</button></div>
      <p>채널 · <b>${esc(TG.info.target || '')}</b></p><p class="small" style="white-space:pre-wrap">${esc(prev)}…</p>
      <p><b>이 채널에 바로 올라가요. 되돌릴 수 없어요.</b>${again ? ' 이미 올린 글은 그대로 남고, 새 글이 하나 더 올라가요.' : ''}</p>
      <div class="modalfooter"><button type="button" class="btn ghost" data-action="close">취소</button><button type="button" class="btn primary" data-pl-tgyes="${esc(p.id)}" data-again="${again ? 1 : ''}">올리기</button></div>`);
  }
  async function tgSend(id, again) {
    const p = db.posts.find(x => x.id === id);
    if (!p || p.sample || TG.sending[id] || (p.publish?.state === 'published' && !again)) return;
    TG.sending[id] = true; T.err.telegram = ''; repaint('telegram', true);
    try {
      const r = await fetch('/api/publish/telegram', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: tgText(p), postId: p.id, force: !!again }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok) throw Error(j && j.message || (r.status === 401 ? '로그인이 필요해요. 다시 로그인하세요.' : '올리지 못했어요. 잠시 뒤에 다시 해 주세요.'));
      const url = j.url || '';
      p.publish = { state: 'published', requestedAt: Date.now(), url, message: '텔레그램 자동 올리기' };
      p.publicationCheck = { url, note: '자동 올리기', at: Date.now(), auto: true };
      p.updated = Date.now(); S.opened[p.id] = true; save();
      log('텔레그램 자동 올리기: ' + p.title); persist(); toast('텔레그램에 올렸어요');
    } catch (e) { T.err.telegram = e.message || '올리지 못했어요.'; }
    delete TG.sending[id]; repaint('telegram', true);
  }
  const tgHelp = () => `<details class="pl-help"><summary>자동 올리기 켜기</summary><ol class="small">
      <li>Telegram에서 <b>@BotFather</b> → <code>/newbot</code> → 토큰을 받아요.</li>
      <li>그 봇을 내 채널 <b>관리자</b>로 추가해요 (글 올리기 권한 켜기).</li>
      <li>Vercel → Settings → Environment Variables에 <code>TELEGRAM_BOT_TOKEN</code>, <code>TELEGRAM_CHAT_ID</code>(<code>@채널아이디</code>)를 넣고 Redeploy 해요.</li></ol></details>`;


  // ===== 링크 → 주제 (링크 먼저 계정: KR Content for SG · 덧글배심원) =====
  const LK = c => T.link[c] || (T.link[c] = { url: '', busy: false, res: null, options: null, answer: '', copied: false, paste: '', pasteOpen: false });
  const normUrl = raw => { const u = String(raw || '').trim(); return u && !/^[a-z][a-z0-9+.-]*:/i.test(u) ? 'https://' + u : u; };
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
  // 서버가 안 될 때: 링크(와 붙여 넣은 본문)만으로 부탁 글을 브라우저에서 만든다
  function offlineRes(account, url, pasted) {
    const source = { url, finalUrl: url, siteName: hostOf(url), host: hostOf(url), title: '', description: '', image: '', date: '', channel: '', textChars: (pasted || '').length, text: (pasted || '').slice(0, 12000), partial: !pasted, pasted: !!pasted, truncated: false };
    return { ok: true, offline: true, mode: 'manual', source, prompt: FNLink.buildPrompt(account, source) };
  }
  async function linkRead(c, usePaste) {
    const L = LK(c), a = igCur(), url = normUrl(L.url), pasted = usePaste ? String(L.paste || '').trim() : '';
    if (!url) { T.err[c] = '링크를 먼저 붙여 넣어 주세요.'; repaint(c, true); return; }
    try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw 0; } catch (_) { T.err[c] = '링크 형식이 올바르지 않아요. https:// 로 시작하는 주소를 붙여 넣어 주세요.'; repaint(c, true); return; }
    if (usePaste && !pasted) { T.err[c] = '붙여 넣을 본문이나 댓글을 먼저 적어 주세요.'; repaint(c, true); return; }
    L.url = url; L.busy = true; L.options = null; L.answer = ''; L.copied = false; if (!usePaste) L.res = null; T.err[c] = ''; repaint(c, true);
    try {
      let data = null, status = 0;
      try {
        const r = await jfetch('/api/generate/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, account: a, ...(pasted ? { pastedText: pasted.slice(0, 12000) } : {}) }) }, 90000);
        status = r.status; data = await r.json().catch(() => null);
      } catch (_) { data = null; }
      if (!data || (typeof data.ok !== 'boolean')) {
        L.res = offlineRes(a, url, pasted); T.err[c] = '이 화면에서는 서버가 링크를 읽을 수 없어요(서버 연결 없음). 링크만으로 Claude 채팅용 부탁 글을 만들었어요. 본문을 직접 붙여 넣어도 돼요.';
      } else if (!data.ok) {
        L.res = { ok: false, mode: 'manual', source: { ...offlineRes(a, url, pasted).source, ...(data.source || {}) }, prompt: data.prompt || offlineRes(a, url, pasted).prompt, failed: true };
        T.err[c] = status === 401 ? data.message || '로그인이 필요해요. 다시 로그인하세요.' : data.message || '링크를 읽지 못했어요.'; if (status !== 401) L.pasteOpen = true;
      } else {
        L.res = data;
        if (data.mode === 'ai' && Array.isArray(data.options)) L.options = data.options.map(o => ({ title: String(o.title || ''), angle: String(o.angle || ''), cardOutline: o.cardOutline || [], keyFacts: o.keyFacts || [], caution: String(o.caution || '') })).filter(o => o.title);
        if (data.aiError) T.err[c] = data.aiError;
        if (data.source && data.source.partial && !data.source.pasted) L.pasteOpen = true;
      }
    } finally { L.busy = false; repaint(c, true); }
  }
  async function linkCopy(c) {
    const L = LK(c); if (!L.res) return;
    const ok = await copyText(L.res.prompt); window.open(CLAUDE_URL, '_blank', 'noopener');
    L.copied = ok ? true : 'fail';
    toast(ok ? '복사했어요. Claude 입력칸에 붙여 넣고 보내세요.' : '복사하지 못했어요. "부탁 글 보기"를 열어 직접 복사해 주세요.'); repaint(c, true);
  }
  function linkParse(c) {
    const L = LK(c);
    try { L.options = FNLink.parseAnswer(L.answer); T.err[c] = ''; } catch (e) { T.err[c] = e.message; }
    repaint(c, true);
  }
  function linkPick(c, i) {
    const L = LK(c), o = L.options && L.options[i], a = igCur(); if (!o || !L.res) return;
    const day = FNLink.today(), f = FNLink.ideaFields(a, o, L.res.source, day);
    const idea = { id: uid(), title: f.title, note: f.note, sources: f.sources, platform: PF_NAME[c], sample: false, created: Date.now(), preferredChannel: 'insta', igAccount: a, fromLink: { url: L.res.source.url, account: a, checked: day } };
    db.ideas.unshift(idea); log('링크로 만든 주제: ' + idea.title); persist();
    S.sel[c] = { ideaId: idea.id }; save(); T.link[c] = null; T.err[c] = ''; T.view[c] = 1; toast('주제를 정했어요. 이제 초안을 만들어요.'); repaint(c, true);
  }
  function linkBody(c, it, pickerBody) {
    if (it.post) return pickerBody(it);
    const L = LK(c), a = igCur(), cfg = FNLink.ACCOUNTS[a], res = L.res, src = res && res.source;
    const input = `<div class="pl-link-in"><label class="pl-own" for="plLinkUrl"><span class="pl-link-label">${esc(cfg.label)}</span><input id="plLinkUrl" class="pl-input pl-biginput" type="url" inputmode="url" autocomplete="off" placeholder="${esc(cfg.placeholder)}" value="${esc(L.url)}"></label>
      <button type="button" class="pl-primary pl-bigbtn" data-pl-lkread ${L.busy ? 'disabled' : ''}>${L.busy ? '링크 읽는 중…' : '이 링크로 주제 만들기'}</button></div>`;
    let read = '';
    if (src) {
      const thumb = src.image ? `<img class="pl-link-thumb" src="${esc(src.image)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : '';
      const warn = src.pasted ? '<p class="pl-warn">붙여 넣은 본문·댓글을 기준으로 해요.</p>' : src.partial ? '<p class="pl-warn">일부만 읽혔을 수 있어요. 사이트가 읽기를 막았다면 아래 "본문·댓글 직접 붙여 넣기"를 써 주세요.</p>' : '';
      read = `<div class="pl-link-read">${thumb}<div class="pl-link-meta"><b>${esc(src.title || '(제목을 못 읽었어요)')}</b><span class="small">${esc([src.siteName, src.channel, src.date && String(src.date).slice(0, 10)].filter(Boolean).join(' · '))}</span><span class="small">읽은 내용 ${num(src.textChars || 0)}자${src.truncated ? ' · 너무 커서 앞부분만' : ''}</span></div></div>${warn}`;
    }
    let opts = '';
    if (L.options && L.options.length) opts = `<div class="pl-link-opts" role="group" aria-label="주제 후보"><p class="pl-note">마음에 드는 주제를 누르세요.</p>${L.options.map((o, i) => `<button type="button" class="pl-link-opt" data-pl-lkpick="${i}"><b>${esc(o.title)}</b>${o.angle ? `<span class="pl-link-angle">${esc(o.angle)}</span>` : ''}${o.cardOutline.length ? `<ol class="pl-link-cards">${o.cardOutline.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}${o.caution ? `<span class="pl-warn">확인: ${esc(o.caution)}</span>` : ''}</button>`).join('')}</div>`;
    else if (res) opts = `<div class="pl-manual"><p class="pl-note">Claude 채팅(구독)으로 이어가요. 부탁 글을 복사해 Claude에 붙여 넣고, 받은 답을 아래에 붙여 넣으세요.</p>
        <button type="button" class="pl-primary again" data-pl-lkcopy>Claude 채팅용으로 복사 · 열기</button>
        ${L.copied === 'fail' ? '<p class="pl-error" role="alert">복사가 안 됐어요. 아래 "부탁 글 보기"를 열어 직접 복사해 주세요.</p>' : ''}
        <label class="pl-own" for="plLinkAnswer"><span>Claude 답 붙여 넣기</span><textarea id="plLinkAnswer" class="pl-answer" placeholder="여기에 Claude의 답 붙여 넣기" aria-label="Claude의 답">${esc(L.answer)}</textarea></label>
        <button type="button" class="pl-primary again" data-pl-lkparse>주제 만들기</button>
        <details class="pl-peek"><summary>부탁 글 보기</summary><pre>${esc(res.prompt)}</pre></details></div>`;
    const paste = res ? `<details class="pl-peek pl-paste" ${L.pasteOpen ? 'open' : ''}><summary>본문·댓글 직접 붙여 넣기</summary><p class="small">${esc(cfg.pasteHint)} 붙여 넣은 글이 있으면 사이트에서 읽은 내용 대신 이것을 써요.</p><textarea id="plLinkPaste" class="pl-answer" placeholder="여기에 붙여 넣기" aria-label="본문·댓글">${esc(L.paste)}</textarea><button type="button" class="pl-primary again" data-pl-lkpaste>이 내용으로 다시 만들기</button></details>` : '';
    return input + read + opts + paste + `<details class="pl-peek pl-list"><summary>또는 목록에서 고르기</summary>${pickerBody(it)}<button type="button" class="pl-primary again" data-pl-lkcommit>이 주제로 정하기</button></details>`;
  }
  function linkStep1(c, S1) {
    const S1body = S1.body;
    return {
      title: '링크로 주제 만들기', desc: '글 링크를 붙여 넣으면 주제 3개를 만들어 드려요. 링크가 안 읽히면 본문을 직접 붙여 넣을 수 있어요.',
      noBtn: true, body: it => linkBody(c, it, S1body), run: () => {},
    };
  }

  function genericSteps(c) {
    const pf = PF_NAME[c], blog = c === 'blog', pbook = PLATFORM_PLAYBOOK[pf] || {};
    const S1 = {
      id: 'topic', name: '주제', title: '주제 고르기', desc: `${blog ? '블로그에' : pf + '에'} 쓸 주제를 하나 정하세요. 목록에서 고르거나 직접 적어도 돼요.`,
      btn: '이 주제로 정하기',
      isDone: it => !!(it.post || it.idea),
      hideBtn: it => !!it.post,
      result: it => it.post || it.idea ? `<b>${esc(it.title)}</b>${sampleTag(it.post || it.idea)}` : '',
      body: it => it.post ? '<p class="pl-note">원고가 이미 있어서 주제는 바꿀 수 없어요. 다른 글은 위의 <b>＋ 새 작업</b>으로 시작하세요.</p>' : pickerHtml(c, it),
      run: it => { if (commitTopic(c)) { T.view[c] = 0; repaint(c); } },
    };
    const lf = c === 'insta' && !!IG_BY_ID[igCur()].linkFirst;
    if (lf) Object.assign(S1, linkStep1(c, S1));
    const S2 = {
      id: 'draft', name: '초안', title: blog ? 'AI 초안 만들기' : '초안 만들기',
      desc: 'AI가 첫 초안을 써요. 직접 겪은 일은 [내 경험]으로 비워 두고, 확인 못 한 사실은 [확인 필요]로 표시해요.',
      btn: it => T.busy[c] ? '만드는 중…' : T.manual[c] ? (T.askCopied[c] === true ? '원고로 저장하기' : '부탁 글 복사 · Claude 열기') : 'AI 초안 만들기',
      disabled: it => !!T.busy[c] || !it.idea,
      hideBtn: it => !!it.post,
      isDone: it => !!it.post,
      result: it => { if (!it.post) return ''; const m = marksOf(it.post.body); return `<b>${num(it.post.body.length)}자 초안</b> · ${marksText(m)}`; },
      body: it => {
        if (it.post) return '';
        if (!it.idea) return '<p class="pl-note">먼저 앞 단계에서 주제를 정해 주세요.</p>';
        const copied = T.askCopied[c];
        const manual = T.manual[c] ? `<div class="pl-manual"><p class="pl-note">Claude 채팅(구독)으로 이어가요. 부탁 글을 복사해 Claude에 붙여 넣고, 받은 답을 아래에 붙여 넣으세요.</p>
          ${copied === 'fail' ? '<p class="pl-error" role="alert">복사가 안 됐어요. 아래 "부탁 글 보기"를 열어 직접 복사해 주세요.</p>' : ''}
          ${copied ? `<textarea id="plAnswer" class="pl-answer" placeholder="여기에 Claude의 답 붙여 넣기" aria-label="Claude의 답">${esc(T.answer[c] || '')}</textarea><p class="small"><button type="button" class="pl-link" data-pl-recopy>부탁 글 다시 복사</button> · <button type="button" class="pl-link" data-pl-retryauto>자동 생성 다시 시도</button></p>` : '<p class="small"><button type="button" class="pl-link" data-pl-retryauto>자동 생성 다시 시도</button></p>'}
          <details class="pl-peek"><summary>부탁 글 보기</summary><pre>${esc(askText(c, it.idea))}</pre></details></div>` : '';
        return manual + (!T.manual[c] ? `<p class="pl-note">주제 · <b>${esc(it.idea.title)}</b><br><button type="button" class="pl-link" data-pl-manualmode>Claude 채팅으로 직접 하기</button></p>` : '');
      },
      run: it => {
        if (!T.manual[c]) return autoDraft(c, it);
        if (T.askCopied[c] === true) return saveManual(c, it);
        return manualCopy(c, it);
      },
    };
    const fill = {
      id: 'fill', name: '빈칸', title: '빈칸 채우기', desc: '[내 경험]은 직접 겪은 일로, [확인 필요]는 확인한 사실로 바꿔 넣으세요. 다 채우거나 지우면 다음으로 갈 수 있어요.',
      btn: '원고 열어서 빈칸 채우기', disabled: it => !it.post,
      isDone: it => !!it.post && marksOf(it.post.body).total === 0,
      result: it => { if (!it.post) return ''; const m = marksOf(it.post.body); return m.total ? `남은 빈칸 <b>${m.total}곳</b> · ${marksText(m)}` : '<b>✓ 빈칸 없음</b>'; },
      run: it => openEditor(it),
    };
    const checkBody = it => !it.post ? '' : `<div class="pl-checks">${checks.map((t, k) => `<label class="pl-check"><input type="checkbox" data-pl-check="${k}" ${it.post.checks[k] ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`
      + (it.post.status === 'approved' ? '<p class="small"><button type="button" class="pl-link" data-pl-unapprove>승인 취소하고 다시 고치기</button></p>' : '');
    const review = blog ? {
      id: 'review', name: '검수·승인', title: '검수 3가지 확인', desc: '아래 3가지를 읽고 맞으면 하나씩 체크한 뒤 승인하세요.',
      btn: '승인하기', disabled: it => !it.post, hideBtn: it => it.post && it.post.status === 'approved',
      isDone: it => !!it.post && it.post.status === 'approved',
      result: it => !it.post ? '' : it.post.status === 'approved' ? '<b>✓ 승인 완료</b> · 이제 올릴 수 있어요' : `체크 ${it.post.checks.filter(Boolean).length}/3 · 승인 전`,
      body: checkBody, run: it => approve(c, it),
    } : {
      id: 'review', name: '확인·승인', title: '확인하고 승인하기', desc: '빈칸을 채우고 아래 3가지를 체크한 뒤 승인하세요.',
      btn: it => it.post && marksOf(it.post.body).total ? '원고 열어서 빈칸 채우기' : '승인하기', disabled: it => !it.post,
      hideBtn: it => it.post && it.post.status === 'approved',
      isDone: it => !!it.post && it.post.status === 'approved',
      result: it => { if (!it.post) return ''; if (it.post.status === 'approved') return '<b>✓ 승인 완료</b> · 이제 올릴 수 있어요'; const m = marksOf(it.post.body); return m.total ? `남은 빈칸 <b>${m.total}곳</b> · ${marksText(m)}` : `빈칸 없음 · 체크 ${it.post.checks.filter(Boolean).length}/3`; },
      body: checkBody, run: it => marksOf(it.post.body).total ? openEditor(it) : approve(c, it),
    };
    const bridgeOn = blog && isConnected('blog');
    const tg = c === 'telegram', auto = it => tg && tgOn() && !(it.post && it.post.sample);
    if (tg) tgLoad();
    const upload = {
      id: 'upload', name: '업로드', title: blog ? '네이버 블로그에 올리기' : `${NAME[c]}에 올리기`,
      desc: it => auto(it) ? '버튼을 누르면 확인 창이 떠요. 올리면 채널에 바로 게시돼요.' : blog ? (bridgeOn ? '자동 채우기로 네이버 글쓰기 칸에 넣어요. 올린 뒤 글 주소를 남기세요.' : '본문을 복사하고 네이버 글쓰기를 열어요. 붙여 넣고 올린 뒤 글 주소를 남기세요.')
        : `글을 복사하고 ${NAME[c]}를 열어요. 붙여 넣고 올린 뒤 글 주소를 남기세요.`,
      btn: it => !it.post ? '올리기' : auto(it) && !uploaded(it.post.id, it.post) ? (TG.sending[it.post.id] ? '올리는 중…' : '텔레그램에 올리기') : uploaded(it.post.id, it.post) ? '주소 남기기' : blog ? (bridgeOn ? '네이버 자동 채우기' : '본문 복사 · 네이버 글쓰기 열기') : `글 복사 · ${NAME[c]} 열기`,
      disabled: it => !it.post || it.post.status !== 'approved' || !!it.post.sample || !!TG.sending[it.post.id],
      hideBtn: it => !!(it.post && it.post.publicationCheck),
      isDone: it => !!(it.post && it.post.publicationCheck),
      result: it => it.post && it.post.publicationCheck ? `<b>${doneLink(it.post.publicationCheck)}</b>` : it.post && uploaded(it.post.id, it.post) ? '올리는 중 · 올린 뒤 아래에 글 주소를 남겨 주세요' : '',
      body: it => {
        if (!it.post) return '';
        if (it.post.sample) return '<p class="pl-error">예시 원고는 올릴 수 없어요. 진짜 원고로 만들어 주세요.</p>';
        if (it.post.status !== 'approved') return '<p class="pl-note">먼저 앞 단계에서 승인해 주세요.</p>';
        if (tg && it.post.publicationCheck && it.post.publish?.state === 'published' && auto(it)) return `<p class="small"><button type="button" class="pl-nav-btn" data-pl-tgagain ${TG.sending[it.post.id] ? 'disabled' : ''}>다시 올리기</button></p>`;
        const tgHint = tg && !it.post.publicationCheck ? (auto(it) ? (uploaded(it.post.id, it.post) ? '<p class="small"><button type="button" class="pl-link" data-pl-tgauto>직접 올리기 대신 자동으로 올리기</button></p>' : `<p class="small">올릴 곳 · <b>${esc(TG.info.target || '')}</b></p>`) : TG.info ? tgHelp() : '') : '';
        const fail = it.post.publish?.state === 'failed' ? `<p class="pl-error" role="alert">자동 채우기 실패: ${esc(it.post.publish.message || '')}</p>` : '';
        const alt = bridgeOn && !it.post.publicationCheck ? '<p class="small"><button type="button" class="pl-link" data-pl-copyopen>자동 채우기 대신 복사해서 직접 올리기</button></p>' : '';
        const form = it.post.publicationCheck ? '' : uploaded(it.post.id, it.post) ? urlFormHtml(it.post.id) : '';
        const manualAlt = auto(it) && !it.post.publicationCheck && !uploaded(it.post.id, it.post) ? '<p class="small"><button type="button" class="pl-link" data-pl-copyopen>복사해서 직접 올리기</button></p>' : '';
        return fail + form + tgHint + manualAlt + alt + (blog && it.post.naverCategory ? `<p class="small">네이버 카테고리 · <b>${esc(it.post.naverCategory)}</b></p>` : '');
      },
      run: it => {
        const p = it.post;
        if (p.publicationCheck) return;
        if (auto(it) && !uploaded(p.id, p)) return tgConfirm(p, false);
        if (!uploaded(p.id, p)) {
          if (bridgeOn) { Promise.resolve(sendToBridge(p.id)).then(() => repaint(c)); return; }
          return copyOpen(c, p);
        }
        recordUrl(c, p.id, p, p.title);
      },
    };
    if (c !== 'insta') return blog ? [S1, S2, fill, review, upload] : [S1, S2, review, upload];
    // 인스타(카드뉴스): 확인·승인 뒤에 그림(Codex) 단계, 업로드에서는 캡션 복사 + 그림 파일 저장
    const art = codexArtStep(c, it => postOpts(c, it));
    const b0 = upload.body;
    upload.desc = '캡션을 복사하고 인스타를 열어요. 아래에서 그림을 파일로 저장해 순서대로 올리고, \'AI 정보\' 표시를 켠 뒤 글 주소를 남기세요.';
    upload.btn = it => !it.post ? '올리기' : uploaded(it.post.id, it.post) ? '주소 남기기' : '캡션 복사 · 인스타 열기';
    upload.body = it => {
      const o = postOpts(c, it);
      const imgs = o ? `<div class="pl-imgs"><p class="pl-note"><b>올릴 그림 ${CodexImg.doneCount(o)}/${o.cards.length}장</b> · 인스타에는 아래 순서대로 올리세요.</p>${CodexImg.gallery(o)}<p><button type="button" class="pl-nav-btn" data-pl-cxdl ${CodexImg.doneCount(o) ? '' : 'disabled'}>그림 전부 파일로 저장</button></p></div>` : '';
      return b0(it) + imgs;
    };
    return [S1, S2, review, art, upload];
  }

  // ===== YouTube (맥 실행기 단계를 같은 틀에 그린다) =====
  // 유튜브 작업 순서 (모든 채널·형식 같음, 8칸): 원본 링크 → 편집 스타일 선택 → 최종 결과물 레퍼런스 → 링크 영상 다운 → 1차 편집 → 자막 넣기 → 2차 편집 → 최종 편집안 다운로드
  // 편집 룩 목록: 실행기 /status 의 looks 와 같아요. 실행기가 꺼져 있어도 고를 수 있게 여기에도 둬요.
  const YT_LOOKS = [
    { id: 'yt-wrestling', name: '기본 룩', desc: '흰 자막 + 첫 1.5초 제목 카드 (레슬링 채널 기본)' },
    { id: 'yt-christian', name: '배너 룩', desc: '남색 배너 + 민트 강조 + 흑백 인트로 + 한·영 자막 (기독교 채널 기본)' },
    { id: 'yt-politics', name: '펀치 룩', desc: '첫 1초 훅 제목 + 굵은 자막 + 노란 강조 + 워터마크 (정치 채널 기본)' },
    { id: 'yt-mat', name: '매트 스토리 룩', desc: '검은 바탕 + 위 2줄 제목(노랑·빨강) + 굵은 자막 + 선수 태그·점수 도장·SLOW 표시 + 원본 경기 소리 (레슬링 추천)' },
    { id: 'yt-raw', name: '리얼 룩', desc: '꽉 찬 경기 화면 + 노란 굵은 자막(검은 테두리) + 제목 카드 없음 + 원본 소리 · 참고: Lethal Double Leg 쇼츠 310만 회', pack: 'raw' },
    { id: 'yt-steps', name: '단계 룩', desc: '위에 검은 상자 흰 글씨 제목 + 아래 흰 굵은 자막 + 원본 소리 · 참고: 더블렉 단계 강의 쇼츠 180만 회', pack: 'steps' },
    { id: 'yt-words', name: '말자막 룩', desc: '굵은 기울임 흰 자막(두꺼운 검은 테두리) + 하늘색 강조 단어 + 원본 소리 · 참고: 코치 말자막 강의 쇼츠 71만 회', pack: 'words' },
    { id: 'yt-tags', name: '라벨 룩', desc: '파란 둥근 알약 상자에 흰 굵은 자막 + 아래쪽 배치 + 원본 소리 · 참고: 라벨 태그 기술 쇼츠 150만 회', pack: 'tags' },
  ];
  // 룩 미리보기: 9:16 미니 화면 (HTML/CSS만, 이미지·네트워크 없음). 모르는 id는 빈 문자열 → 칩은 글자만.
  const YT_LOOK_MOCKS = {
    'yt-wrestling': '<i class="lm-v"></i><i class="lm-a lm-w1" style="top:10%;left:0;right:0">오늘의 경기</i><i class="lm-a lm-sub" style="top:68%;left:0;right:0">이 기술 보세요</i>',
    'yt-christian': '<i class="lm-a" style="top:0;left:0;right:0;height:23%;background:#0E1B33"></i><i class="lm-a lm-s" style="top:4%;left:0;right:0">오늘의 말씀</i><i class="lm-a" style="top:11%;left:8%;right:8%;height:1px;background:#3DE0C0"></i><i class="lm-a lm-b" style="top:14%;left:0;right:0;font-size:9px">은혜의 <u>길</u></i><i class="lm-v" style="top:23%;filter:grayscale(1)"></i><i class="lm-a" style="top:60%;left:7%;right:7%;height:8%;border-radius:4px;background:rgba(10,14,24,.78)"></i><i class="lm-a lm-s" style="top:60.6%;left:0;right:0;font-size:5.5px;font-weight:700">빛 가운데 <u>걸으라</u></i><i class="lm-a lm-s" style="top:64.6%;left:0;right:0;font-size:4px;opacity:.85">Walk in the light</i>',
    'yt-politics': '<i class="lm-v" style="left:11%;right:11%;top:11%;bottom:11%"></i><i class="lm-a" style="top:2.5%;left:6%;font-size:4px;font-weight:700;color:#fff;letter-spacing:.3px">FIELDNOTE</i><i class="lm-a lm-p" style="top:59%;left:14%;transform:rotate(-4deg)">폭로!</i><i class="lm-a lm-y" style="top:71%;left:0;right:0">오늘의 핵심</i>',
    'yt-mat': '<i class="lm-a lm-t1" style="top:11.5%;left:0;right:0;font-size:7px;color:#FFE100">레슬링 명승부</i><i class="lm-a lm-t1" style="top:17%;left:0;right:0;font-size:7px;color:#FF2B2B">역전의 순간</i><i class="lm-v" style="top:24%;bottom:25%"></i><i class="lm-a" style="top:25.5%;left:3%;padding:1px 3px;border-radius:6px;background:#F23A3A;color:#fff;font-size:4px;font-weight:800">선수 A</i><i class="lm-a" style="top:25.8%;right:3%;font-size:3.5px;font-weight:800;color:#fff;opacity:.85">SLOW</i><i class="lm-a lm-stamp" style="top:40%;left:50%">+2</i><i class="lm-a lm-sub" style="top:61%;left:0;right:0">이 순간 보세요</i><i class="lm-a" style="top:70%;right:3%;font-size:3px;font-weight:800;color:#fff;opacity:.55">MAT STORY</i>',
  };
  YT_LOOK_MOCKS['yt-raw'] = '<i class="lm-v"></i><i class="lm-a lm-y" style="top:68%;left:0;right:0;font-size:9px">이 한 방!</i>';
  YT_LOOK_MOCKS['yt-steps'] = '<i class="lm-v"></i><i class="lm-a" style="top:6%;left:16%;right:16%;padding:2px 0;background:#000;color:#fff;font-size:5px;font-weight:800">1. 낮추기</i><i class="lm-a lm-sub" style="top:80%;left:0;right:0">낮게 시작해요</i>';
  YT_LOOK_MOCKS['yt-words'] = '<i class="lm-v"></i><i class="lm-a lm-wd" style="top:58%;left:0;right:0">머리를 <u style="color:#3EE6FF">낮추고</u></i>';
  YT_LOOK_MOCKS['yt-tags'] = '<i class="lm-v"></i><i class="lm-a" style="top:70%;left:12%;right:12%;padding:3px 0;border-radius:99px;background:#1E88FF;color:#fff;font-size:5.5px;font-weight:800">이 기술 보세요</i>';
  // MAT STORY 브랜드 틀 미니 화면 (84x150, 시안 스타일시안_v2 와 같은 배치). 영어 큰 글씨 = Impact 계열
  const IMP = "font-family:Impact,'Anton','Arial Narrow',sans-serif;font-weight:400;letter-spacing:.1px";
  YT_LOOK_MOCKS['yt-mat'] = `<i class="lm-a" style="inset:0;background:#0B0B0C"></i><i class="lm-a" style="top:5%;left:7%;padding:0 2px;background:#D3242E;color:#fff;font-size:4px;${IMP}">BREAKDOWN #2</i><i class="lm-a" style="top:10.5%;left:7%;font-size:8px;color:#fff;${IMP}">WATCH THE <span style="color:#D3242E">HIPS</span></i><i class="lm-a" style="top:18.5%;left:7%;font-size:3.6px;color:#c4c4c4;font-weight:700">다리 말고 허리를 봐</i><i class="lm-v" style="top:24.5%;bottom:25%;filter:grayscale(1)"></i><i class="lm-a" style="top:24.5%;left:0;padding:0 2px;background:#D3242E;color:#fff;font-size:6px;${IMP}">01</i><i class="lm-a" style="top:65%;left:20%;right:20%;padding:1px 0;background:rgba(11,11,12,.85);border-left:1.5px solid #D3242E;font-size:4px;font-weight:800">허리부터 잡아요</i>`;
  YT_LOOK_MOCKS['yt-replay'] = `<i class="lm-v" style="filter:saturate(1.4)"></i><i class="lm-a" style="top:5%;left:6%;padding:0 3px;background:#FFD600;color:#000;font-size:6.5px;transform:rotate(-5deg);${IMP}">NO WAY #3</i><i class="lm-a" style="top:58%;left:0;right:0;font-size:10px;line-height:1;color:#fff;text-shadow:-.6px 0 #000,.6px 0 #000,0 .6px #000,0 -.6px #000;${IMP}">HE JUST<br><span style="color:#FFD600">LIFTS HIM</span></i><i class="lm-a" style="bottom:3%;right:3%;width:14px;height:14px;border-radius:50%;background:#EE1F21"></i>`;
  YT_LOOK_MOCKS['yt-post'] = `<i class="lm-a" style="inset:0;background:#F3EAD6 repeating-linear-gradient(transparent 0 4.6px,#C9D6E6 4.6px 5px)"></i><i class="lm-a" style="top:4%;left:6%;width:8px;height:8px;border-radius:50%;background:#EE1F21"></i><i class="lm-a" style="top:4.6%;left:18%;font-size:4px;color:#0B0B0C;font-weight:900">만두귀 김대리</i><i class="lm-a" style="top:4.6%;left:45%;padding:0 1.5px;background:#2F6BFF;color:#fff;font-size:3px;${IMP}">9-TO-5 REACTS</i><i class="lm-a" style="top:13%;left:7%;font-size:5px;font-weight:900;color:#0B0B0C;text-align:left;line-height:1.3">레슬링 3개월 차가<br>이걸 <span style="color:#2F6BFF">따라 하면</span></i><i class="lm-v" style="top:28%;bottom:30%;left:6%;right:6%;border:1px solid #0B0B0C;box-shadow:2px 2px 0 #2F6BFF"></i><i class="lm-a" style="top:75%;left:6%;width:52%;padding:2px 0;background:#fff;border:1px solid #2F6BFF;border-radius:3px;color:#0B0B0C;font-size:3.8px;font-weight:800">월요일 아침의 나</i><i class="lm-a" style="top:73%;right:6%;width:13px;height:13px;border-radius:50%;background:#EE1F21"></i>`;
  YT_LOOK_MOCKS['yt-top5'] = `<i class="lm-a" style="inset:0;background:#26201f"></i><i class="lm-a" style="top:3%;left:7%;font-size:10px;color:#fff;${IMP}">TOP <span style="color:#EE1F21">3</span></i><i class="lm-a" style="top:12.5%;left:7%;font-size:4px;color:#F3EAD6;font-weight:800">들어 던지기</i><i class="lm-v" style="top:22%;bottom:46%"></i><i class="lm-a" style="top:57%;left:6%;right:6%;height:36%;background:#F3EAD6;transform:rotate(-.8deg)"></i><i class="lm-a" style="top:59%;left:10%;font-size:2.8px;color:#0B0B0C;font-weight:800">만두귀 김대리 출근부</i><i class="lm-a" style="top:65%;left:10%;font-size:4.2px;color:#0B0B0C;font-weight:800;text-align:left;line-height:1.75"><span style="color:#EE1F21">1</span> 허리 감아 들기<br>2 ? ? ?<br>3 ? ? ?</i><i class="lm-a" style="top:65%;right:11%;padding:0 1.5px;border:.8px solid #EE1F21;color:#EE1F21;font-size:4px;transform:rotate(-12deg);${IMP}">MVP</i>`;
  // 여자 레슬러 틀 미니 화면: 👑 패왕(금·검정 띠·왕관) / 🎀 소녀(핑크 스티커·흰 둥근 자막·반짝이)
  YT_LOOK_MOCKS['yt-queen'] = `<i class="lm-v" style="filter:contrast(1.15) saturate(.8) brightness(.9)"></i><i class="lm-a" style="top:0;left:0;right:0;height:13%;background:linear-gradient(#000c,#0000)"></i><i class="lm-a" style="bottom:0;left:0;right:0;height:16%;background:linear-gradient(#0000,#000c)"></i><i class="lm-a" style="top:12%;left:6%;right:6%;height:1px;background:#E8B53A"></i><i class="lm-a" style="top:3%;left:6%;color:#E8B53A;font-size:6px">♛</i><i class="lm-a" style="top:6.5%;left:6%;padding:0 3px;background:#E8B53A;color:#000;font-size:6.5px;${IMP}">QUEEN</i><i class="lm-a" style="top:58%;left:0;right:0;font-size:10px;line-height:1;color:#fff;text-shadow:-.6px 0 #000,.6px 0 #000,0 .6px #000,0 -.6px #000;${IMP}">NOBODY<br><span style="color:#E8B53A">SURVIVES</span></i>`;
  // 💀 BEAST MODE (1/1 경외감): 새까만 배경에 사람만 떠오르고, 꽂히는 순간 한마디
  YT_LOOK_MOCKS['yt-beast'] = `<i class="lm-v" style="background:radial-gradient(ellipse 60% 34% at 50% 44%,#5b636b 0,#1a1d20 55%,#000 100%)"></i><i class="lm-a" style="left:0;right:0;top:27%;text-align:center;font-size:40px;filter:grayscale(1) contrast(1.8) drop-shadow(0 3px 5px #000)">🤼</i><i class="lm-a" style="top:5%;left:5%;padding:1px 5px;background:#FF2A1F;color:#fff;font-size:7.5px;transform:rotate(-4deg)">BEAST MODE</i><i class="lm-a" style="left:0;right:0;bottom:14%;text-align:center;font-size:23px;font-weight:900;color:#FF2A1F;transform:skewX(-8deg);-webkit-text-stroke:1px #000">미쳤다</i>`;
  // 🌈 네온 라인업: 검은 바탕 + 어두운 3:4 화면, 가운데 흰 작은 줄 + 네온 큰 줄
  YT_LOOK_MOCKS['yt-neon'] = `<i class="lm-v" style="background:#000"></i><i class="lm-v" style="top:12.5%;bottom:12.5%;background:radial-gradient(ellipse 70% 55% at 50% 45%,#2b3038 0,#101318 60%,#000 100%)"></i><i class="lm-a" style="left:0;right:0;top:24%;text-align:center;font-size:34px;filter:brightness(.75) contrast(1.3)">🤼</i><i class="lm-a" style="left:0;right:0;top:50%;text-align:center;font-size:7px;color:#fff;text-shadow:0 0 5px #fff">65KG CHAMPION</i><i class="lm-a" style="left:0;right:0;top:55%;text-align:center;font-size:15px;font-weight:900;color:#39FF14;text-shadow:0 0 8px #39FF14">선수 이름</i>`;
  // ❓ 왜? 해설: 꽉 찬 화면 + 빨간 동그라미·화살표 + 가운데 조금 아래 한 줄 자막
  YT_LOOK_MOCKS['yt-why'] = `<i class="lm-v" style="background:radial-gradient(ellipse 70% 45% at 50% 42%,#7d8fa3 0,#39434f 60%,#1a2027 100%)"></i><i class="lm-a" style="left:0;right:0;top:27%;text-align:center;font-size:38px">🤼</i><i class="lm-a" style="left:50%;top:56.5%;transform:translateX(-50%);padding:0 4px;background:#000;color:#fff;font-size:7px;font-weight:900">!!</i><i class="lm-a" style="left:0;right:0;top:62%;text-align:center;font-size:9px;font-weight:900;color:#fff;text-shadow:-1px 0 #000,1px 0 #000,0 1px #000,0 -1px #000">왜 <span style="color:#3CE2FF">허리</span>부터 잡을까요?</i>`;
  // ⬜ 해외 쇼츠 캡션 (yt-asia): 꽉 찬 화면 + 흰 상자 먹색 굵은 자막 + 초록 상자 기술 이름·결론 + 초록 동그라미
  YT_LOOK_MOCKS['yt-tech-focus'] = '<i class="lm-v" style="top:25%;height:50%;filter:contrast(1.15)"></i><i class="lm-a" style="top:7%;width:100%;text-align:center;font-size:6px;color:white">STEP 1<br><b style="background:#ffd840;color:#111;padding:0 2px">GET LOW</b></i><i class="lm-a" style="top:48%;left:42%;font-size:13px;color:white">⊕</i>';
  YT_LOOK_MOCKS['yt-xray'] = '<i class="lm-v" style="filter:grayscale(1) brightness(.68)"></i><i class="lm-a" style="top:9%;left:9%;color:#49fa85;font:15px Anton,sans-serif">WIDE BASE.</i><svg viewBox="0 0 84 150" style="position:absolute;inset:0;width:100%"><path d="M42 73 L12 105 H72 Z" stroke="#49fa85" stroke-width="2" fill="none"/></svg>';
  YT_LOOK_MOCKS['yt-asia'] = `<i class="lm-v" style="filter:saturate(.8) contrast(1.05)"></i><i class="lm-a" style="top:4%;left:5%;font-size:3.2px;font-weight:800;color:#fff;text-shadow:0 1px 2px #000">2026 WORLDS</i><i class="lm-a" style="top:13%;left:50%;transform:translateX(-50%);padding:1px 4px;background:#2ED47A;color:#111;font-size:4.2px;font-weight:900;white-space:nowrap">ANKLE PICK +4</i><i class="lm-a" style="top:72%;left:50%;transform:translateX(-50%);padding:1.5px 5px;background:#fff;color:#111;font-size:5px;font-weight:900;white-space:nowrap">손 먼저, 그다음 골반</i><i class="lm-a" style="top:81%;left:50%;transform:translateX(-50%);padding:1px 5px;background:#2ED47A;color:#111;font-size:4.2px;font-weight:900;white-space:nowrap">∴ 거리 싸움 끝</i>`;
  YT_LOOK_MOCKS['yt-girl'] = `<i class="lm-v" style="filter:saturate(1.15) brightness(1.05)"></i><i class="lm-a" style="top:5%;left:6%;padding:1px 4px;border-radius:6px;background:#FF5FA2;border:1px solid #fff;color:#fff;font-size:4.5px;font-weight:800;transform:rotate(-4deg)">PRETTY &amp; STRONG</i><i class="lm-a" style="top:4%;left:62%;color:#fff;font-size:7px;text-shadow:0 0 2px #FF5FA2">✦</i><i class="lm-a" style="top:30%;right:8%;color:#fff;font-size:8px;text-shadow:0 0 2px #FF5FA2">✦</i><i class="lm-a" style="top:66%;left:14%;right:14%;padding:2px 0;border-radius:4px;background:#fff;color:#0B0B0C;font-size:6px;font-weight:800">근데 <span style="color:#FF5FA2">실력</span>이 미침</i>`;
  // 선수 소개 미니 화면: 크림 인사카드 + 민트 꼬리표 + MOVE 01 이름표
  YT_LOOK_MOCKS['yt-player'] = `<i class="lm-v"></i><i class="lm-a" style="top:6%;left:0;right:0;font-size:6.5px;line-height:1.1;color:#fff;text-shadow:-.5px 0 #000,.5px 0 #000,0 .5px #000,0 -.5px #000;${IMP}">17살에 세계 1위<br><span style="color:#19D3A2">왜 못 이길까</span></i><i class="lm-a" style="top:23%;left:7%;right:7%;height:30%;background:#F3EAD6;transform:rotate(-1.5deg);box-shadow:1.5px 1.5px 0 #0006;border-left:2px solid #19D3A2"></i><i class="lm-a" style="top:23%;left:7%;right:7%;height:4.5%;background:#0B0B0C;transform:rotate(-1.5deg);color:#fff;font-size:3px;text-align:left;padding-left:4px;line-height:6px;${IMP}">PLAYER FILE</i><i class="lm-a" style="top:30%;left:13%;font-size:7px;font-weight:900;color:#0B0B0C">아미르 자레</i><i class="lm-a" style="top:37%;left:13%;font-size:3.5px;color:#D3242E;${IMP}">AMIR ZARE</i><i class="lm-a" style="top:42%;left:13%;font-size:3.2px;color:#0B0B0C;font-weight:700;text-align:left;line-height:1.5">주특기 싱글렉<br>2023 세계 금</i><i class="lm-a" style="top:76%;left:6%;padding:0 2px;background:#19D3A2;color:#0B0B0C;font-size:3.6px;${IMP}">MOVE 01</i><i class="lm-a" style="top:76%;left:28%;padding:0 2px;background:#000a;color:#fff;font-size:3.8px;font-weight:800">싱글렉</i>`;
  // 예전에 쓰던 틀 6개 미니 화면 (브랜드 틀 전 모양 그대로, 실행기 AI_STYLES 의 *-c)
  YT_LOOK_MOCKS['yt-mat-c'] = '<i class="lm-a lm-t1" style="top:11.5%;left:0;right:0;font-size:7px;color:#FFE100">레슬링 명승부</i><i class="lm-a lm-t1" style="top:17%;left:0;right:0;font-size:7px;color:#FF2B2B">역전의 순간</i><i class="lm-v" style="top:24%;bottom:25%"></i><i class="lm-a" style="top:25.5%;left:3%;padding:1px 3px;border-radius:6px;background:#F23A3A;color:#fff;font-size:4px;font-weight:800">선수 A</i><i class="lm-a" style="top:25.8%;right:3%;font-size:3.5px;font-weight:800;color:#fff;opacity:.85">SLOW</i><i class="lm-a lm-stamp" style="top:40%;left:50%">+2</i><i class="lm-a lm-sub" style="top:61%;left:0;right:0">이 순간 보세요</i><i class="lm-a" style="top:70%;right:3%;font-size:3px;font-weight:800;color:#fff;opacity:.55">MAT STORY</i>';
  YT_LOOK_MOCKS['yt-replay-c'] = '<i class="lm-v"></i><i class="lm-a" style="top:64%;left:0;right:0;font-size:5.5px;font-weight:900;color:#FFD400;text-shadow:-1px 0 #000,1px 0 #000,0 1px #000,0 -1px #000">준비됐어?</i><i class="lm-a" style="top:76%;left:0;right:0;font-size:3.5px;font-weight:800;opacity:.6">MAT STORY</i>';
  YT_LOOK_MOCKS['yt-breakdown-c'] = '<i class="lm-v"></i><i class="lm-a" style="top:5%;right:4%;padding:1px 2px;background:#FFD600;color:#000;font-size:3.5px;font-weight:800">SLOW</i><i class="lm-a lm-sub" style="top:80%;left:0;right:0">① 낮추기</i>';
  YT_LOOK_MOCKS['yt-top5-c'] = '<i class="lm-a" style="inset:0;background:#3a3f4a"></i><i class="lm-a" style="top:4%;left:0;right:0;font-size:8px;font-weight:900">TOP 3</i><i class="lm-a" style="top:12%;left:0;right:0;font-size:6px;font-weight:900;color:#FF3B30">"들어 던지기"</i><i class="lm-v" style="top:22%;bottom:46%"></i><i class="lm-a" style="top:58%;left:12%;font-size:5px;font-weight:800;text-align:left;line-height:1.5">1.<br>2. 허리 감기<br>3. 낮추기</i>';
  YT_LOOK_MOCKS['yt-wordpop-c'] = '<i class="lm-v"></i><i class="lm-a" style="top:58%;left:0;right:0;font-size:9px;font-weight:900;color:#fff;text-shadow:-1px 0 #1E6BFF,1px 0 #1E6BFF,0 1px #1E6BFF,0 -1px #1E6BFF">펀치</i>';
  YT_LOOK_MOCKS['yt-post-c'] = '<i class="lm-a" style="inset:0;background:#fff"></i><i class="lm-a" style="top:5%;left:6%;width:9px;height:9px;border-radius:50%;background:#FF7A1A"></i><i class="lm-a" style="top:5.5%;left:22%;font-size:3.5px;font-weight:800;color:#000;text-align:left">만두귀 김대리</i><i class="lm-a" style="top:15%;left:0;right:0;font-size:5.5px;font-weight:900;color:#000;line-height:1.3">충격받는<br>레전드 기술</i><i class="lm-v" style="top:26%;bottom:29%"></i><i class="lm-a" style="top:62%;left:0;right:0;font-size:4.5px;font-weight:800;color:#FFD400;text-shadow:-1px 0 #000,1px 0 #000">(순식간에)</i><i class="lm-a" style="top:76%;left:8%;right:8%;font-size:4px;color:#222;text-align:left">● 이 속도가 말이 안 됨</i>';
  const ytLookMock = id => (YT_LOOK_MOCKS[id] ? `<span class="lm" aria-hidden="true">${YT_LOOK_MOCKS[id]}</span>` : '');
  // 기술 동그라미 (레슬링 AI 편집의 모든 스타일 공통, 실행기 ai.mjs markDraw 와 같은 모양): 손그림 타원이 쓱 그려지고 ← 화살표 + 이름표
  // 미니 화면(84x150) 좌표. 동그라미 자리 = 그 스타일의 영상 칸 가운데쯤. 리플레이·분석 룩은 흰 빛, 나머지는 노랑.
  const YT_MARK_AT = { 'yt-mat-c': [66, 80], 'yt-top5-c': [50, 56], 'yt-post-c': [50, 70], 'yt-mat': [60, 72], 'yt-top5': [50, 56], 'yt-post': [52, 63], ref: [46, 78] };
  const YT_MARK_GLOW = new Set(['yt-beast', 'yt-player', 'yt-queen', 'yt-girl', 'yt-replay', 'yt-wordpop', 'yt-replay-c', 'yt-breakdown-c']);
  const YT_MARK_COL = { 'yt-asia': '#2ED47A', 'yt-beast': '#FF2A1F', 'yt-neon': '#39FF14', 'yt-why': '#FF2A2A', 'yt-player': '#19D3A2', 'yt-queen': '#E8B53A', 'yt-girl': '#FF5FA2', 'yt-replay-c': '#fff', 'yt-breakdown-c': '#fff', 'yt-mat': '#D3242E', 'yt-breakdown': '#D3242E', 'yt-replay': '#FFD600', 'yt-wordpop': '#FFD600', 'yt-post': '#2F6BFF', 'yt-top5': '#EE1F21' };
  function ytMarkSvg(id, label = '미끼') {
    const [cx, cy] = YT_MARK_AT[id] || [50, 74], rx = 12, ry = 9.5, n = 36, a0 = -2.2, pts = [];
    for (let k = 0; k <= n; k++) { const t = a0 + (2 * Math.PI + 0.45) * k / n, w = 1 + 0.035 * Math.sin(3 * t + 0.6) + 0.02 * k / n; pts.push(`${(cx + rx * w * Math.cos(t)).toFixed(1)} ${(cy + ry * w * Math.sin(t)).toFixed(1)}`); }
    const glow = YT_MARK_GLOW.has(id), col = YT_MARK_COL[id] || '#FFD600', ay = (cy - ry * 0.35).toFixed(1), tip = cx - rx - 2;
    return `<svg class="lm-mk${glow ? ' glow' : ''}" viewBox="0 0 84 150" preserveAspectRatio="none" aria-hidden="true"><path class="mk-o" pathLength="1" d="M${pts.join('L')}" stroke="${col}"/><g class="mk-l" fill="${col}"><path d="M${tip} ${ay}l-4 -2.3v1.6h-7v1.4h7v1.6z" stroke="#000" stroke-width=".4"/><text x="${tip - 12.5}" y="${(+ay + 2.2).toFixed(1)}" text-anchor="end">${esc(label)}</text></g></svg>`;
  }
  const ytLookMockMk = id => (YT_LOOK_MOCKS[id] ? `<span class="lm" aria-hidden="true">${YT_LOOK_MOCKS[id]}${['yt-tech-focus','yt-xray'].includes(id)?'':ytMarkSvg(id)}</span>` : '');
  // 고른 스타일을 크게: 동그라미가 실제로 어떻게 얹히는지 (레퍼런스 쇼츠는 그 썸네일 위에)
  function ytMarkPv(pick, refLooks) {
    const r = isRef(pick) ? refLooks.find(x => x.id === pick) : null;
    const scr = r ? `<span class="lm" aria-hidden="true"><img src="https://i.ytimg.com/vi/${esc(r.vid)}/oar2.jpg" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">${ytMarkSvg('ref')}</span>` : ytLookMockMk(pick);
    const col = r ? '가장 가까운 만두귀 김대리 틀의 색' : { 'yt-asia': '초록 선', 'yt-beast': '빨간 선', 'yt-why': '흰 테두리 빨간 선 + 큰 화살표', 'yt-queen': '금색 선', 'yt-girl': '핑크 선', 'yt-player': '민트 선', 'yt-mat': '빨간 선', 'yt-replay': '노란 선 + 빛 번짐', 'yt-post': '파란 선', 'yt-top5': '빨간 선' }[pick] || '노란 선';
    return `<div class="ya-mkpv"><div class="ya-mkpv-s">${scr}</div><div class="ya-mkpv-t"><b>이렇게 보여요 · 기술 동그라미</b><span class="small">기술이 들어가는 순간(미끼·손목 잡기·발 넣기·허리 감기·엘보 핀치)마다 그 부위에 동그라미가 쓱 그려지고, 화살표와 이름표가 붙어요. 모든 스타일에 똑같이 들어가요.</span><span class="small">슬로우 컷마다 1개 · 영상 전체 2~5개 · 하나에 1~2.5초 · 선 색: ${col}</span><span class="small">자리와 이름은 스타일 입히기 때 AI가 프레임을 보고 정해요. 움직임이 적은 순간에 얹어요.</span></div></div>`;
  }
  const ytLooks = () => (runnerData && runnerData.looks && runnerData.looks.length ? runnerData.looks : YT_LOOKS);
  const ytLookDefault = ch => (ch === 'yt-wrestling' || !ch ? 'yt-mat' : YT_LOOKS.some(l => l.id === ch) ? ch : 'yt-mat');
  const ytLookPick = (it, ep) => (it.idea && ytPipe.lookIdea === it.idea.id && ytPipe.look) || (ep && ep.look) || ytLookDefault(ytCh(it.idea));

  // 최종 결과물 레퍼런스(이펙트 팩): 실행기 /status 의 fxPacks 와 같아요 (desc 는 " · " 로 효과를 나열). 실행기가 꺼져 있어도 고를 수 있게 여기에도 둬요.
  const YT_FX_PACKS = [
    { id: 'none', name: '이펙트 없음', desc: '지금처럼 그대로 · 줌·흔들림·효과음 없음', ref: '' },
    { id: 'raw', name: '한 방 리얼', desc: '진짜 경기 화면 그대로 · 훅 문구를 영상 내내 고정 · 줌·흔들림 없음 · 끝에 마지막 2초 0.5배 REPLAY', ref: 'https://www.youtube.com/shorts/vvXC-IW5oOE', views: '310만 회' },
    { id: 'steps', name: '단계 강의', desc: '처음 2.5초 제목 상자 · 구간마다 번호 라벨 · 움직임 순간에 잔상 · 마지막은 "다 합치면"', ref: 'https://www.youtube.com/shorts/hML9vjR6wX0', views: '180만 회' },
    { id: 'words', name: '말자막 강의', desc: '말 자막이 2~4단어씩 나타남 · 강조 단어 하늘색 · ✕ ✓ 아이콘 팝 · 컷마다 빠른 줌 · "띵"/"팡"', ref: 'https://www.youtube.com/shorts/mJIVHZUGw40', views: '71만 회' },
    { id: 'tags', name: '라벨 태그', desc: '핵심 순간마다 파란 알약 라벨이 톡 · 슬로우 시작에 흔들림 · 라벨마다 "휙"', ref: 'https://www.youtube.com/shorts/qDD40BckF20', views: '150만 회' },
    { id: 'match', name: '경기 하이라이트', desc: '슬로우 시작에 흰 플래시 + 줌인 유지 · 컷마다 "휙" · 점수 도장·강조에 흔들림 + "쾅"', ref: 'https://www.youtube.com/shorts/H-wcWuDSIvg' },
    { id: 'calm', name: '잔잔', desc: '클립마다 천천히 줌인 · 컷 사이 짧게 어둡다 밝아짐 · 첫 강조점에 부드러운 "띵"', ref: 'https://www.youtube.com/shorts/op51yRlhjjI' },
    { id: 'punch', name: '펀치', desc: '컷마다 빠른 줌 펀치 · 강조 순간 흔들림 + 흰 플래시 · "팡" 효과음 · 강조 단어 팝', ref: 'https://www.youtube.com/shorts/1zpjOi8_LH0' },
  ];  // 이펙트 미리보기: 9:16 미니 화면이 2.4초마다 되풀이 (CSS 애니메이션만). 룩 미리보기(.lm)와 같은 크기·틀.
  // 팩 하나 = 영상 칸에 붙는 움직임(v) + 영상 칸 안의 층(vo: 플래시·어둡게·잔상) + 화면 위에 얹는 글·도장(o) + 따로 볼 때만 쓰는 자막(own) + 룩의 줄 자막을 가리는지(strip).
  // 칩 하나만 볼 때는 회색 영상 칸 + own + o, "이렇게 나와요" 패널에서는 고른 룩의 그림이 바탕이 되고 그 위에 팩의 층이 얹혀요.
  const ytSub = t => `<i class="lm-a lm-sub" style="top:68%;left:0;right:0">${t}</i>`;
  const YT_FX_LAYERS = {
    none: { v: '', vo: '', o: '', own: ytSub('이펙트 없음') },
    calm: { v: 'fxm-kb', vo: '<i class="fxm-dip"></i>', o: '<i class="lm-a fxm-t fxm-ding" style="top:30%;left:0;right:0">띵</i>', own: ytSub('잔잔하게') },
    punch: { v: 'fxm-pz', vo: '<i class="fxm-flash fxm-fl-p"></i>', o: '<i class="lm-a fxm-t fxm-pop" style="top:30%;left:0;right:0">팡!</i>', own: ytSub('오늘의 <u class="fxm-word">핵심</u>') },
    match: { v: 'fxm-mz', vo: '<i class="fxm-flash fxm-fl-m"></i>', o: '<i class="lm-a fxm-slow" style="top:7%;right:5%">SLOW</i><i class="lm-a fxm-t fxm-swish" style="top:36%;left:0;right:0">휙</i>', own: ytSub('역전 순간') },
    raw: { v: '', vo: '', o: '<i class="lm-a lm-y" style="top:68%;left:0;right:0;font-size:9px">이 한 방!</i><i class="lm-a fxm-rep" style="top:6%;right:5%">REPLAY</i>', own: '', strip: true },
    steps: { v: '', vo: '<i class="fxm-ghost"></i>', o: '<i class="lm-a fxm-box fxm-st0" style="top:6%;left:14%;right:14%">더블렉 강의</i><i class="lm-a fxm-box fxm-st1" style="top:6%;left:20%;right:20%">1. 낮추기</i><i class="lm-a fxm-box fxm-st2" style="top:6%;left:20%;right:20%">2. 밀기</i>', own: '' },
    words: { v: 'fxm-wz', vo: '', o: '<i class="lm-a lm-wd fxm-w1" style="top:58%;left:0;right:0">머리를</i><i class="lm-a lm-wd fxm-w2" style="top:58%;left:0;right:0">낮추고 <u style="color:#3EE6FF">밀어요</u></i><i class="lm-a fxm-x" style="top:22%;left:50%">✕</i>', own: '', strip: true },
    tags: { v: '', vo: '', o: '<i class="lm-a fxm-pill" style="top:62%;left:10%;right:10%">레벨 체인지</i>', own: '' },
  };
  // 영상 칸(<i class="lm-v">) 하나를 감싸는 칸으로: 줌·흔들림이 칸 밖으로 번지지 않게 (룩의 검은 띠를 덮지 않도록)
  const YT_VBOX_RE = /<i class="lm-v"(?: style="([^"]*)")?><\/i>/;
  const YT_STRIP_RE = /<i class="lm-a lm-(?:sub|y|wd)"[^>]*>.*?<\/i>/g;
  // 룩(바탕) + 팩(움직임·글) 합친 9:16 미니 화면. lookId 가 없으면 회색 영상 칸 하나 (칩 하나만 볼 때: alone)
  function ytMockHtml(lookId, packId, alone) {
    const L = YT_FX_LAYERS[packId] || YT_FX_LAYERS.none;
    let base = !alone && YT_LOOK_MOCKS[lookId] ? YT_LOOK_MOCKS[lookId] : '<i class="lm-v"></i>';
    if (L.strip && !alone) base = base.replace(YT_STRIP_RE, '');
    base = base.replace(YT_VBOX_RE, (m, st) => `<i class="lm-vw"${st ? ` style="${st}"` : ''}><i class="lm-v fxm-v ${L.v}"></i>${L.vo}</i>`);
    return `<span class="lm fxm fxm-${YT_FX_LAYERS[packId] ? packId : 'none'}" aria-hidden="true">${base}${alone ? L.own : ''}${L.o}</span>`;
  }
  const ytFxMock = id => (YT_FX_LAYERS[id] ? ytMockHtml('', id, true) : '');
  const ytFxPacks = () => (runnerData && runnerData.fxPacks && runnerData.fxPacks.length ? runnerData.fxPacks : YT_FX_PACKS);
  const ytFxDefault = ch => (ch === 'yt-christian' ? 'calm' : ch === 'yt-politics' ? 'punch' : 'match');
  // 짝: 레퍼런스 룩 ↔ 이펙트 팩. 팩을 직접 고르기 전에는 고른 룩의 짝 팩이 미리 골라져 있어요.
  const ytLookPackOf = id => ((ytLooks().find(l => l.id === id) || {}).pack) || '';
  const ytPackLookOf = id => ytLooks().find(l => l.pack === id) || null;
  const ytLesson = it => (it.idea && ytCh(it.idea) === 'yt-wrestling' ? '<p class="small pl-lesson">잘 되는 레슬링 쇼츠: 5~15초 · 한 번에 찍은 장면 · 결정 장면은 맨 끝 · 이펙트는 적게</p>' : '');
  const ytFxPick = (it, ep) => (it.idea && ytPipe.fxIdea === it.idea.id && ytPipe.fxPack) || (ep && ep.fxPack) || ytLookPackOf(ytLookPick(it, ep)) || (ep && ep.fxPackUsed) || ytFxDefault(ytCh(it.idea));
  const ytFxLabels = (it, ep) => (it.idea && ytPipe.fxIdea === it.idea.id && ytPipe.fxLabels != null ? ytPipe.fxLabels : ((ep && ep.fxLabels) || []).join(', '));
  const ytFxTimes = (it, ep) => (it.idea && ytPipe.fxIdea === it.idea.id && ytPipe.fxTimes != null ? ytPipe.fxTimes : (ep && ep.fxTimes) || '');
  const ytFxRef = p => (S.fxRefs && S.fxRefs[p.id]) || p.ref || '';   // 내가 넣은 링크가 먼저
  const ytFxOld = () => typeof runnerApi === 'number' && runnerApi < 5;
  // ===== "이렇게 나와요" 패널: 지금 고른 대로 만들면 최종 영상이 어떻게 나오는지 (모든 유튜브 단계 카드에 붙어요) =====
  // 그림(CSS 움직이는 미니 화면) + 한 줄 요약 + (링크 영상을 받은 뒤) 실행기가 진짜 영상으로 만든 4초 견본. 칩을 누르면 정하기 전에도 바로 바뀌어요.
  const YT_ORIG_AUDIO = new Set(['yt-mat', 'yt-raw', 'yt-steps', 'yt-words', 'yt-tags']);   // 원본 경기 소리를 살리는 룩 (실행기 MAT_DEFAULTS.audio)
  const YT_SFX_PACKS = new Set(['words', 'tags', 'match', 'calm', 'punch']);                // 효과음이 들어가는 팩
  const ytClock = x => String(x).split(':').reduce((a, n) => a * 60 + (+n || 0), 0);
  // "0:30-0:42, 1:05-1:09x0.5" → { n, sec, all }  (슬로우는 길어져요: 0.5배 = 2배 길이)
  function ytRangeInfo(str) {
    const s = String(str || '').trim(); if (!s) return null;
    if (/^(전체|all)$/i.test(s)) return { n: 1, sec: 58, all: true };
    let n = 0, sec = 0;
    for (const t of s.split(/[,\s]+/).filter(Boolean)) {
      const m = /^(\d+(?::\d{1,2}){0,2})\s*[-~–]\s*(\d+(?::\d{1,2}){0,2})(?:[x×*@](\d*\.?\d+))?$/i.exec(t); if (!m) continue;
      const a = ytClock(m[1]), b = ytClock(m[2]), sp = m[3] == null ? 1 : +m[3];
      if (b > a) { n++; sec += (b - a) / (sp >= 0.25 && sp <= 1 ? sp : 1); }
    }
    return n ? { n, sec } : null;
  }
  const ytDlOk = ep => !!ep && ['research', 'download'].every(id => (ep.steps || []).some(x => x.id === id && x.status === 'done'));
  const ytRangesNow = (it, ep) => ytPipe.ranges || ((ep && ep.sources && ep.sources[0] && ep.sources[0].ranges) || []).join(', ');
  function ytOutInfo(it) {
    const ep = it.ep, has = !!it.idea;
    if (!has) return { has: false };
    const look = ytLookPick(it, ep), pack = ytFxPick(it, ep), lk = ytLooks().find(l => l.id === look), pk = ytFxPacks().find(p => p.id === pack);
    const lookSet = (ytPipe.lookIdea === it.idea.id && ytPipe.look) || (ep && ep.look), packSet = (ytPipe.fxIdea === it.idea.id && ytPipe.fxPack) || (ep && ep.fxPack);
    const r = ytRangeInfo(ytRangesNow(it, ep));
    const sec = r ? Math.min(58, Math.round(r.sec + (pack === 'raw' && !r.all && r.sec >= 2 ? 4 : 0))) : 0;   // 한 방 리얼: 끝에 마지막 2초를 0.5배로 한 번 더 (= 4초)
    const orig = YT_ORIG_AUDIO.has(look), sfx = YT_SFX_PACKS.has(pack);
    return { has: true, look, pack, lookName: lk ? lk.name : look, packName: pk ? pk.name : pack, lookSet: !!lookSet, packSet: !!packSet,
      n: r ? (r.all ? '전체' : r.n + '개') : '', sec, sound: (orig ? '원본 경기 소리' : '목소리·배경음악') + (sfx ? ' + 효과음' : '') };
  }
  // 견본 상태 (실행기 api 8 이상). 같은 입력이면 다시 만들지 않고, 바뀌면 600ms 뒤에 요청해요.
  const YP = { key: '', state: 'idle', path: '', msg: '', mode: 'real', seq: 0, timer: 0, cache: new Map(), ms: 0 };
  const ytPrevOn = () => typeof runnerApi === 'number' && runnerApi >= 8 && runnerOnline === true;
  function ytPrevWanted(it) {
    const ep = it.ep; if (!ep || !ytPrevOn() || !ytDlOk(ep)) return null;
    const dl = ((ep.steps || []).find(x => x.id === 'download') || { outputs: [] }).outputs.map(o => o.mtime || 0).join(',');
    const look = ytLookPick(it, ep), pack = ytFxPick(it, ep), times = ytFxTimes(it, ep).trim(), labels = ytFxLabels(it, ep).split(',').map(x => x.trim()).filter(Boolean);
    const first = ((ep.sources && ep.sources[0] && ep.sources[0].ranges) || [])[0] || '';
    return { body: { ep: ep.ep, look, pack, times, labels }, key: JSON.stringify([ep.ep, look, pack, times, labels, first, dl]) };
  }
  const ytPrevMsg = m => { const t = String(m || '').replace(/^Error:\s*/, ''); return /Failed to fetch|NetworkError|Load failed/i.test(t) ? '실행기와 연결이 끊겼어요.' : t.length > 80 ? t.slice(0, 80) + '…' : t || '견본을 만들지 못했어요.'; };
  function ytPrevSync() {
    if (!document.getElementById('plRoot')) return;
    const { it } = evalSteps('youtube'), w = ytPrevWanted(it);
    if (!w) { clearTimeout(YP.timer); YP.seq++; YP.key = ''; YP.state = 'idle'; YP.path = ''; ytOutRefresh(); return; }
    if (w.key === YP.key) return;
    YP.key = w.key; clearTimeout(YP.timer); const seq = ++YP.seq, hit = YP.cache.get(w.key);
    if (hit) { YP.state = 'ok'; YP.path = hit; ytOutRefresh(); return; }
    YP.state = 'wait'; YP.path = ''; YP.msg = ''; ytOutRefresh();
    YP.timer = setTimeout(async () => {
      if (seq !== YP.seq) return;
      YP.state = 'busy'; YP.ms = Date.now(); ytOutRefresh();
      try { const r = await runnerFetch('/preview', w.body); if (seq !== YP.seq) return; YP.cache.set(w.key, r.path); YP.path = r.path; YP.state = 'ok'; }
      catch (e) { if (seq !== YP.seq) return; if (/멈췄어요/.test(e.message)) return; YP.state = 'err'; YP.msg = ytPrevMsg(e.message); }
      ytOutRefresh();
    }, 600);
  }
  // 패널만 다시 그려요 (카드 전체를 다시 그리면 입력 중인 글이 끊겨서). 보던 견본 영상은 그대로 두고요.
  function ytOutRefresh() {
    const el = document.getElementById('plOut'); if (!el) return;
    const { it } = evalSteps('youtube'), tmp = document.createElement('div'); tmp.innerHTML = ytOutHtml(it);
    const nx = tmp.firstElementChild, ov = el.querySelector('#plOutVid'), nv = nx.querySelector('#plOutVid');
    if (ov && nv && ov.getAttribute('src') === nv.getAttribute('src')) nv.replaceWith(ov);
    el.replaceWith(nx);
  }
  const ytOutOpen = () => (T.outOpen != null ? T.outOpen : !(window.matchMedia && matchMedia('(max-width:640px)').matches));
  function ytOutHtml(it) {
    const I = ytOutInfo(it), open = ytOutOpen(), ep = it.ep, real = I.has && YP.state === 'ok' && YP.path && YP.mode === 'real' && ep;
    const can = I.has && !!ytPrevWanted(it);
    const line = I.has
      ? `<span><i>스타일</i> <b>${esc(I.lookName)}</b>${I.lookSet ? '' : ' <small>(자동)</small>'}</span><span><i>레퍼런스</i> <b>${esc(I.packName)}</b>${I.packSet ? '' : ' <small>(자동)</small>'}</span><span><i>구간</i> <b>${I.n ? esc(I.n) : '아직'}</b></span><span><i>예상 길이</i> <b>${I.sec ? '약 ' + I.sec + '초' : '아직'}</b></span><span><i>소리</i> <b>${esc(I.sound)}</b></span>`
      : '<span><i>스타일</i> <b>아직</b></span><span><i>레퍼런스</i> <b>아직</b></span><span><i>구간</i> <b>아직</b></span><span><i>예상 길이</i> <b>아직</b></span><span><i>소리</i> <b>아직</b></span>';
    const pv = real
      ? `<video id="plOutVid" class="pl-out-vid" muted loop playsinline autoplay preload="auto" src="${esc(`${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(YP.path)}`)}" aria-label="실제 영상으로 만든 견본"></video>`
      : `<span class="pl-out-mock${I.has ? '' : ' dim'}">${ytMockHtml(I.has ? I.look : 'yt-mat', I.has ? I.pack : 'none')}</span>`;
    let st = '';
    if (ytPrevOn() && I.has) {
      if (!ytDlOk(ep)) st = '링크 영상을 받으면 실제 영상으로 견본을 보여 줘요.';
      else if (YP.state === 'wait' || YP.state === 'busy') st = '견본 만드는 중…';
      else if (YP.state === 'err') st = YP.msg;
      else if (YP.state === 'ok' && YP.mode === 'real') st = '실제 영상 4초 견본이에요 (자막은 예시 문구).';
      else if (YP.state === 'ok') st = '움직이는 그림이에요. "실제 견본"을 누르면 진짜 영상으로 봐요.';
    }
    const seg = can ? `<div class="pl-out-seg" role="group" aria-label="보기 방식"><button type="button" data-pl-outmode="mock" aria-pressed="${YP.mode === 'mock'}">그림</button><button type="button" data-pl-outmode="real" aria-pressed="${YP.mode === 'real'}">실제 견본</button></div>` : '';
    const big = real ? `<a class="pl-link" href="${esc(`${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(YP.path)}`)}" target="_blank" rel="noopener noreferrer">크게 보기 ↗</a>` : '';
    const mini = I.has ? `${esc(I.lookName)}${I.sec ? ' · 약 ' + I.sec + '초' : ''}` : '아직';
    return `<section class="pl-out ${open ? 'open' : ''}" id="plOut" aria-label="이렇게 나와요"><button type="button" class="pl-out-h" data-pl-outtoggle aria-expanded="${open}"><b>이렇게 나와요</b><span class="pl-out-mini">${mini}</span><i class="pl-out-car" aria-hidden="true">▾</i></button>
      <div class="pl-out-b"><div class="pl-out-pv">${pv}</div><div class="pl-out-tx"><p class="pl-out-line">${line}</p>${seg}${st ? `<p class="small pl-out-st ${YP.state === 'err' ? 'err' : ''}" role="status">${esc(st)}</p>` : ''}${big}</div></div></section>`;
  }
  // 칸마다 자기 결과물을 바로 볼 수 있게: 받은 원본 · 편집본 · 최종본·썸네일·업로드 글
  const ytSrc = (ep, p, mt) => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(p)}${mt ? '&t=' + mt : ''}`;
  const ytVideoBox = (id, ep, o, label, preload, poster) => `<figure class="pl-vid"><video id="${id}" controls playsinline preload="${preload || 'metadata'}"${poster ? ` poster="${esc(poster)}"` : ''} src="${esc(ytSrc(ep, o.path, o.mtime))}"></video><figcaption class="small">${esc(label)} · <a class="pl-link" href="${esc(ytSrc(ep, o.path, o.mtime))}" target="_blank" rel="noopener noreferrer">새 창 ↗</a></figcaption></figure>`;
  const ytUpTxt = new Map();   // 업로드 글 (경로+시각 → 글). 칸을 다시 그려도 깜빡이지 않게 모아 둬요
  async function ytUpTextHydrate() {
    for (const el of document.querySelectorAll('#plRoot [data-pl-uptxt]')) {
      const k = el.dataset.plUptxt, [p, mt] = k.split('|'), ep = ytItem().ep; if (!ep) continue;
      const key = ep.ep + '|' + k;
      if (ytUpTxt.has(key)) { el.textContent = ytUpTxt.get(key); continue; }
      try { const r = await fetch(ytSrc(ep, p, mt)); if (!r.ok) throw new Error(r.status); const t = (await r.text()).trim(); ytUpTxt.set(key, t); el.textContent = t || '(비어 있어요)'; }
      catch (_) { el.textContent = '업로드 글을 불러오지 못했어요. 위 "제목·설명·태그" 버튼으로 내려받으세요.'; }
    }
  }
  const YT_GROUPS = [
    { id: 'g-dl', name: '링크 영상 다운', ids: ['research', 'download'], desc: '링크의 영상을 맥에 통째로 받아요. 영어 자막이 있으면 같이 받아요.', go: '영상 받기' },
    { id: 'g-cut', name: '컷 편집', ids: ['clip', 'plan', 'rough'], desc: '쓸 구간을 넣으세요. 한 구간은 3분까지예요. 구간을 잘라 이어 붙여 가편집을 만들어요.', go: '컷 편집 실행' },
    { id: 'g-fx', name: '이펙트', ids: ['fx'], desc: '고른 룩의 배너·훅 제목·흑백 인트로·워터마크를 입혀요. 끝나면 위에서 바로 볼 수 있어요.', go: '이펙트 넣기' },
    { id: 'g-voice', name: '음악/녹음', ids: ['script', 'mix'], desc: '대본을 만들고 한 번 읽어 본 뒤, 줄마다 내 목소리를 녹음하고 배경음악을 골라 합쳐요. 대본 자막도 이때 영상에 들어가요.', go: '대본 만들기' },
    { id: 'g-upload', name: '업로드 패키지', ids: ['upload'], desc: '제목·설명란·태그·썸네일 문구를 한 파일로 만들어요.', go: '업로드 패키지 만들기' },
  ];
  const YT_STEP_NAME = { research: '소스 확인', download: '영상 받기', clip: '구간 자르기', plan: '편집 계획', rough: '가편집', subs: '자막 자동화', fx: '이펙트', script: '대본', mix: '목소리·음악', upload: '업로드 패키지' };
  const YT_PLACEHOLDER = ['원본 링크', '편집 스타일 선택', '최종 결과물 레퍼런스', '링크 영상 다운', '1차 편집', '자막 넣기', '2차 편집', '최종 편집안 다운로드'];
  // 실행기 단계들을 칸(그룹)으로 묶은 상태
  function ytGroupState(ep, g) {
    const sts = g.ids.map(id => (ep.steps || []).find(x => x.id === id)).filter(Boolean);
    const gate = !!ep.gate && g.ids.includes('script');
    const running = sts.find(x => ep.running === x.id) || null, failed = sts.find(x => x.status === 'failed') || null;
    return { sts, gate, running, failed, done: sts.length === g.ids.length && sts.every(x => x.status === 'done') && !gate };
  }
  const ytVideoRe = /\.(mp4|mov|webm)$/i;
  // 편집 영상: 최종본 > 완성본 > 가편집
  function ytEditVideo(ep) {
    if (!ep) return null;
    for (const [sid, file, label] of [['mix', '편집/최종본.mp4', ep.round >= 2 ? `${ep.round}차 편집본` : ep.round === 1 ? '1차 편집본' : '최종본'], ['fx', '편집/완성본.mp4', '완성본 (목소리 전)'], ['subs', '편집/자막본.mp4', '자막본 (이펙트 전)'], ['rough', '편집/가편집.mp4', '가편집 (자막 전)']]) {
      const o = ((ep.steps || []).find(x => x.id === sid) || { outputs: [] }).outputs.find(x => x.path === file && x.exists);
      if (o) return { path: o.path, label, mtime: o.mtime };
    }
    return null;
  }
  const ytVideoSrc = (ep, v) => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(v.path)}${v.mtime ? '&t=' + v.mtime : ''}`;
  function ytPlayerHtml(it) {
    if (runnerOnline === false || !it.ep) return '';
    const v = ytEditVideo(it.ep); if (!v) return '';
    const src = ytVideoSrc(it.ep, v);
    return `<section class="pl-player" id="ytPlayer" aria-label="편집본"><div class="pl-player-h"><b>편집본</b><span class="pl-player-v">${esc(v.label)}</span><a class="pl-link" href="${esc(src)}" target="_blank" rel="noopener noreferrer">새 창에서 열기 ↗</a></div><video id="ytPlayerVid" controls playsinline preload="metadata" src="${esc(src)}"></video></section>`;
  }
  // ===== 링크 제공 (1단계): 유튜브 링크 → 제목 → 주제 =====
  const YL = { url: '', title: '', view: '', orig: '', author: '', state: '', vid: '', edited: false, timer: 0, more: [] };
  const YT_URL_RE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/)|youtu\.be\/)([\w-]{6,})/;
  const ytVidOf = u => { const m = String(u || '').trim().match(YT_URL_RE); return m ? m[1] : ''; };
  // 인스타 게시물·릴스 링크 (실행기 yt-dlp 로 받아요). 제목은 실행기 GET /linkinfo (api 52) 가 본문 첫 줄로 읽어 줘요
  const IG_URL_RE = /^https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]{5,})/i;
  const igIdOf = u => { const m = String(u || '').trim().match(IG_URL_RE); return m ? m[1] : ''; };
  const IG_TIP = '인스타 릴스는 세로 영상이에요. 매트 스토리 룩은 가운데만 잘라 써서 위아래가 잘려요 → 스타일은 꽉 찬 화면(리플레이·기술 분석·한 단어 자막)이 잘 맞아요.';
  function ytLinkSources(ch) {
    const g = (typeof YT_SOURCE_CHANNELS !== 'undefined' ? YT_SOURCE_CHANNELS : []).find(x => x.id === ch), seen = {};
    return (g ? g.sources : []).filter(s => s.enabled !== false && s.candidate && s.candidate.url && !seen[s.candidate.url] && (seen[s.candidate.url] = 1)).slice(0, 4);
  }
  function ytLinkReset() { Object.assign(YL, { url: '', title: '', view: '', orig: '', author: '', state: '', vid: '', ig: false, edited: false, upMsg: '', more: [] }); clearTimeout(YL.timer); }
  function ylPaint() {
    const o = document.getElementById('plYlOrig'), t = document.getElementById('plYlTitle'), h = document.getElementById('plYlHint');
    if (o) o.textContent = YL.orig ? `원본: ${YL.orig}${YL.author ? ' · ' + YL.author : ''}` : '';
    if (t && t.value !== YL.title) t.value = YL.title;
    if (t) t.placeholder = YL.state === 'fail' ? '제목을 직접 적어 주세요' : YL.state === 'load' ? '제목 읽는 중…' : '링크를 넣으면 제목이 들어와요';
    if (h) h.textContent = (YL.state === 'fail' ? '제목을 직접 적어 주세요.' : '한국어 제목으로 바꿔도 돼요.') + (YL.ig ? ' ' + IG_TIP : '');
  }
  function ylFetch() {
    const url = YL.url.trim(), ig = igIdOf(url), vid = ytVidOf(url) || (ig ? 'ig:' + ig : '');
    YL.ig = !!ig;
    if (!vid) { YL.vid = ''; YL.orig = ''; YL.author = ''; YL.state = ''; ylPaint(); return; }
    if (ig) {   // 인스타: 브라우저에서는 제목을 못 읽어서 맥 실행기에 물어봐요 (꺼져 있거나 옛 버전이면 직접 적기)
      if (vid !== YL.vid) { YL.vid = vid; YL.orig = ''; YL.author = ''; YL.edited = false; }
      if (!(runnerOnline && runnerApi >= 52)) { YL.state = 'fail'; ylPaint(); return; }
      YL.state = 'load'; ylPaint();
      runnerFetch('/linkinfo?url=' + encodeURIComponent(url)).then(d => { if (YL.vid !== vid) return; YL.orig = d.title || ''; YL.author = d.author ? d.author + (d.handle ? ' (@' + d.handle + ')' : '') : ''; YL.state = YL.orig ? 'ok' : 'fail'; if (!YL.edited && YL.orig) YL.title = YL.orig; ylPaint(); })
        .catch(() => { if (YL.vid !== vid) return; YL.state = 'fail'; ylPaint(); });
      return;
    }
    if (vid !== YL.vid) { YL.vid = vid; YL.orig = ''; YL.author = ''; YL.edited = false; }
    YL.state = 'load'; ylPaint();
    fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url))
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { if (YL.vid !== vid) return; YL.orig = d.title || ''; YL.author = d.author_name || ''; YL.state = YL.orig ? 'ok' : 'fail'; if (!YL.edited && YL.orig) YL.title = YL.orig; ylPaint(); })
      .catch(() => { if (YL.vid !== vid) return; YL.state = 'fail'; ylPaint(); });
  }
  function ylSetUrl(u, now) {
    YL.url = u; const i = document.getElementById('plYlUrl'); if (i && i.value !== u) i.value = u;
    clearTimeout(YL.timer); YL.timer = setTimeout(ylFetch, now ? 0 : 450);
  }
  // 내 영상 파일 올리기: 맥 실행기에 보내서 ~/Desktop/유투브/업로드/ 에 저장, 그 경로를 소스로 써요
  function ylUpload(file) {
    if (!file) return;
    if (runnerOnline === false) { toast('실행기가 꺼져 있어요. 맥에서 실행기를 켜 주세요.'); return; }
    const box = document.getElementById('plYlUp'), show = t => { YL.upMsg = t; if (box) box.textContent = t; };
    const mb = n => (n / 1048576).toFixed(0) + 'MB';
    const x = new XMLHttpRequest(); YL.upping = true;
    x.open('POST', RUNNER + '/upload?name=' + encodeURIComponent(file.name));
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = e => e.lengthComputable && show(`올리는 중 ${Math.round(e.loaded / e.total * 100)}% (${mb(e.loaded)} / ${mb(e.total)})`);
    x.onload = () => {
      YL.upping = false; let j = {}; try { j = JSON.parse(x.responseText); } catch {}
      if (x.status !== 200 || !j.path) { show('올리지 못했어요: ' + (j.error || x.status)); return; }
      clearTimeout(YL.timer); YL.url = j.path; YL.vid = ''; YL.author = ''; YL.state = 'ok'; YL.orig = file.name;
      if (!YL.edited || !YL.title) { YL.title = file.name.replace(/\.[^.]+$/, ''); YL.edited = false; }
      const i = document.getElementById('plYlUrl'); if (i) i.value = j.path;
      show(`올렸어요: ${file.name}${j.duration ? ' · ' + Math.floor(j.duration / 60) + '분 ' + Math.round(j.duration % 60) + '초' : ''}. 제목을 확인하고 "이 링크로 시작"을 누르세요.`); ylPaint();
    };
    x.onerror = () => { YL.upping = false; show('올리지 못했어요. 실행기가 켜져 있는지, 이 맥의 크롬인지 확인하세요.'); };
    show('올리는 중 0%'); x.send(file);
  }
  function ytLinkStart(it) {
    if (it.idea) return;
    const url = YL.url.trim(), local = /^(\/|~\/)/.test(url), vid = local ? '' : ytVidOf(url) || igIdOf(url), title = YL.title.trim();
    if (YL.upping) { toast('영상을 다 올린 뒤에 시작하세요.'); return; }
    if (!vid && !local) { toast('유튜브·인스타 영상 링크를 넣거나 내 영상 파일을 올려 주세요.'); return; }
    if (!title) { toast('영상 제목을 적어 주세요.'); return; }
    const ch = ytLock || ytTab();
    let idea = db.ideas.find(i => ideaPlatform(i) === 'YouTube' && ytCh(i) === ch && String(i.sources || '').includes(vid || url));
    if (!idea) {
      const g = (typeof YT_SOURCE_CHANNELS !== 'undefined' ? YT_SOURCE_CHANNELS : []).find(x => x.id === ch);
      const hit = vid && g && g.sources.find(s => s.candidate && ytVidOf(s.candidate.url) === vid);
      const def = typeof ytTabDefs === 'function' ? ytTabDefs(ch)[0] : null;
      const topicId = (hit && hit.candidate.topic) || (def && def.id) || (g && g.sources[0] && g.sources[0].topics[0]) || '';
      const note = [YL.view.trim(), YL.orig ? '원본 영상: ' + YL.orig + (YL.author ? ' · ' + YL.author : '') : ''].filter(Boolean).join('\n\n');
      const extra = (YL.more || []).map(u => u.trim()).filter(u => u && u !== url && (/^(\/|~\/)/.test(u) || ytVidOf(u) || igIdOf(u))).slice(0, 4);
      idea = { id: uid(), title, note, sources: [url, ...extra].join('\n'), preferredChannel: 'youtube', ytChannel: ch, ytFormat: ytPipe.format === 'long' ? 'long' : 'shorts', ...(ytPipe.format !== 'long' && ytPipe.resub ? { ytResub: true } : {}), topicId, sample: false, created: Date.now() };
      db.ideas.unshift(idea);
    }
    if (!idea.ytStarted) idea.ytStarted = Date.now();
    delete idea.ytHidden; persist();
    selectYt(idea.id); ytPipe.url = url; T.view.youtube = null; ytLinkReset();
  }
  function ytCh(i) { return ytValidCh(i.ytChannel) || (typeof ytChannelOfTopic === 'function' && ytChannelOfTopic(i.topicId)) || 'yt-wrestling'; }
  function ytIdeas() { return db.ideas.filter(i => ideaPlatform(i) === 'YouTube' && ytFormatOf(i) === ytPipe.format && (ytPipe.format === 'long' || !!i.ytResub === !!ytPipe.resub) && ytCh(i) === ytTab()).sort((a, b) => ytRank(a) - ytRank(b) || (b.created || 0) - (a.created || 0)); }
  function ytEp(idea) { return idea && runnerData ? (runnerData.episodes || []).find(e => e.ideaId === idea.id) || null : null; }
  function ytItem() {
    const s = S.sel.youtube = S.sel.youtube || {};
    if (ytPipe.ideaId && ytPipe.ideaId !== s.ideaId && !T.ytSkipAdopt) { s.ideaId = ytPipe.ideaId; s.empty = false; }
    let idea = s.ideaId ? db.ideas.find(i => i.id === s.ideaId) || null : null;
    if (idea && ytCh(idea) !== ytTab()) idea = null; // 다른 채널 주제는 이 채널 화면에 보이지 않음
    if (!idea && !s.empty && runnerData) { const e = (runnerData.episodes || []).find(x => x.ideaId && db.ideas.some(i => i.id === x.ideaId && !i.publicationCheck && ytCh(i) === ytTab())); if (e) { idea = db.ideas.find(i => i.id === e.ideaId); s.ideaId = idea.id; } }
    if (idea && ytPipe.ideaId !== idea.id) ytPick(idea.id);
    return { c: 'youtube', idea, ep: ytEp(idea), key: idea ? 'y:' + idea.id : '', title: idea ? idea.title : '' };
  }
  const ytFileLink = (ep, o) => runnerFileLink(ep, o.path);
  function ytStepsFor(it) {
    const ep = it.ep, off = runnerOnline === false;
    const offMsg = '<p class="pl-error" role="alert"><b>실행기가 꺼져 있어요.</b> 맥에서 <code>~/Desktop/유투브/실행기/실행기 켜기.command</code> 를 더블클릭하세요. 켜진 창은 닫지 마세요.<br><span class="small">이 맥의 크롬에서만 돼요. "로컬 네트워크 접근"을 물으면 허용을 누르세요.</span></p>';
    const topic = {
      id: 'topic', name: '원본 링크', title: '원본 링크', desc: () => ytPipe.longform && ytPipe.remix ? '롱폼 영상을 하나 넣으면 AI가 처음부터 끝까지 보고, 주제에 맞는 장면만 골라 내 해설과 격투시선 스타일의 새 롱폼으로 다시 만들어요.' : ytPipe.longform ? '헬마드식 과학 해설 롱폼(4~7분)을 만들어요. 주제만 넣으면 AI가 조사·대본을 쓰고, 설명 카드·목소리·자막·썸네일까지 맥 실행기가 만들어요.' : ytPipe.playlist ? '곡 여러 개를 이어 붙이고 경기·훈련 영상을 깐 긴 영상을 만들어요. 사람 모으는 용도예요. 아래에서 곡 목록, 영상 클립, 점검표를 채우세요.' : ytPipe.format === 'long' ? '긴 롱폼 영상을 넣으면 하이라이트 장면 여러 개를 먼저 뽑아요. 체크한 장면마다 쇼츠 작업이 생기고, 하나씩 골라 아래 단계로 재가공해요.' : ytPipe.resub ? '남이 만든 쇼츠(자막·목소리가 이미 있는 영상) 링크를 넣으세요. 올린 사람이 씌운 틀(위 제목 띠·종이 무늬)은 잘라내고, 화면에 박힌 자막 띠는 흐리게 덮은 뒤 내 포맷으로 다시 만들어요. 원본 목소리는 그대로 두고 말이 끊기지 않게 잘라요.' : '쇼츠 영상 링크를 넣거나, 내가 받아 둔 영상 파일을 올리세요. 그 영상을 재가공해서 내 쇼츠 하나를 만들어요.',
      btn: '이 링크로 시작',
      hideBtn: it => !!it.idea,
      get noBtn() { return ytPipe.format === 'long' || !!ytPipe.playlist || !!ytPipe.longform; },   // 롱폼 → 하이라이트: 시작은 아래 '하이라이트 찾기'로
      isDone: it => !!it.idea,
      result: it => it.idea ? `<b>${esc(it.idea.title)}</b>${/^https?:/.test(ytFirstUrl(it.idea)) ? ` · <a class="pl-link" href="${esc(ytFirstUrl(it.idea))}" target="_blank" rel="noopener noreferrer">원본 링크 ↗</a>` : ytFirstUrl(it.idea) ? ' · 내 영상 파일' : ''}${it.ep ? '' : ' <button type="button" class="pl-link" data-pl-ytchange>다른 링크로 바꾸기</button>'}` : '',
      body: it => {
        if (it.idea) return '';
        const tabs = ytLock ? '' : `<div class="filters yt-tabs pl-ytabs" role="tablist" aria-label="유튜브 채널">${YT_CHANNELS.filter(y => !YT_LOCKS[y.id]).map(y => `<button class="filter ${ytTab() === y.id ? 'active' : ''}" role="tab" aria-selected="${ytTab() === y.id}" data-yt-tab="${y.id}" title="${esc(ytChName(y.id))}">${esc(y.tab)}</button>`).join('')}</div>`;
        // 쇼츠 재가공 두 가지: 그냥(경기 원본 등) / 자막·음성 있음(남이 이미 편집한 쇼츠). 둘 다 format 은 shorts, 뒤엣것만 ytPipe.resub
        const fmt = f => { const on = !ytPipe.playlist && !ytPipe.longform && (f === 'resub' ? ytPipe.format === 'shorts' && !!ytPipe.resub : ytPipe.format === f && !(f === 'shorts' && ytPipe.resub));
          return `<button type="button" class="pl-chip ${on ? 'on' : ''}" data-yp-format="${f === 'resub' ? 'shorts' : f}" data-yp-resub="${f === 'resub' ? 1 : 0}" aria-pressed="${on}">${f === 'long' ? '🎬 롱폼 → 하이라이트 쇼츠 여러 개' : f === 'resub' ? '💬 쇼츠 재가공 · 자막·음성 있음' : '📱 쇼츠 재가공'}</button>`; };
        const vids = ytLinkSources(ytLock || ytTab());
        const chips = vids.length ? `<div class="pl-chips" role="group" aria-label="추천 소스 영상">${vids.map(x => `<button type="button" class="pl-chip" data-pl-ylchip="${esc(x.candidate.url)}" title="${esc(x.candidate.title || '')}">${esc(x.name)}</button>`).join('')}</div>` : '';
        const orig = YL.orig ? `원본: ${esc(YL.orig)}${YL.author ? ' · ' + esc(YL.author) : ''}` : '';
        const moreRows = `${(YL.more || []).map((u, i) => `<div class="pl-yl-more"><input class="pl-input" data-yl-more="${i}" placeholder="영상 링크 ${i + 2}" autocomplete="off" value="${esc(u)}"><button type="button" class="btn ghost" data-yl-more-del="${i}" aria-label="링크 ${i + 2} 빼기">✕</button></div>`).join('')}${(YL.more || []).length < 4 ? `<button type="button" class="pl-link" data-yl-more-add>＋ 링크 추가 <span class="small">(여러 영상을 섞어 한 편으로 · 최대 5개 · 다음 단계에서 가안을 보고 골라요)</span></button>` : '<p class="small">링크는 5개까지예요.</p>'}`;
        const form = `<div class="pl-yl"><label>유튜브·인스타 영상 링크<input class="pl-input pl-yl-url" id="plYlUrl" data-yl="url" placeholder="https://www.youtube.com/watch?v=… 또는 https://www.instagram.com/reel/…" autocomplete="off" value="${esc(YL.url)}"></label>${moreRows}${chips}
          <label class="pl-yl-file">또는 내 영상 파일 올리기 <span class="small">(mp4·mov 등, 맥 실행기로 바로 올라가요)</span><input type="file" id="plYlFile" accept="video/*,.mkv" ${runnerOnline === false ? 'disabled' : ''}></label>
          <p class="small" id="plYlUp" aria-live="polite">${esc(YL.upMsg || '')}</p>
          <p class="small pl-yl-orig" id="plYlOrig" aria-live="polite">${orig}</p>
          <label>영상 제목<input class="pl-input" id="plYlTitle" data-yl="title" placeholder="${esc(YL.state === 'fail' ? '제목을 직접 적어 주세요' : '링크를 넣으면 제목이 들어와요')}" value="${esc(YL.title)}"></label>
          <p class="small" id="plYlHint">${esc((YL.state === 'fail' ? '제목을 직접 적어 주세요.' : '한국어 제목으로 바꿔도 돼요.') + (YL.ig ? ' ' + IG_TIP : ''))}</p>
          <label>내 관점 한 줄 (선택)<textarea class="pl-input" rows="2" id="plYlView" data-yl="view" placeholder="이 영상에서 내가 말하고 싶은 것">${esc(YL.view)}</textarea></label></div>`;
        const list = ytIdeas(), pg = (T.page.youtube || 0) % Math.max(1, Math.ceil(list.length / PAGE)), shown = list.slice(pg * PAGE, pg * PAGE + PAGE), longMode = ytPipe.format === 'long';
        const vw = v => ytLock ? ytLock + '/' + v : v;
        const saved = `<details class="pl-peek"><summary>저장된 주제에서 고르기 (${list.length})</summary>${list.length ? `<div class="pl-topics" role="radiogroup" aria-label="주제">${shown.map(t => longMode ? `<button type="button" class="pl-topic" data-pl-hlurl="${esc(ytFirstUrl(t))}" ${ytFirstUrl(t) ? '' : 'disabled'}><span>${esc(t.title)}</span></button>` : `<button type="button" role="radio" aria-checked="false" class="pl-topic" data-pl-ytpick="${esc(t.id)}"><span>${esc(t.title)}</span></button>`).join('')}</div>${list.length > PAGE ? `<button type="button" class="pl-link" data-pl-more>다른 주제 보기 (${pg + 1}/${Math.ceil(list.length / PAGE)})</button>` : ''}` : `<p class="small">이 채널에 저장된 ${ytPipe.format === 'long' ? '롱폼' : '쇼츠'} 주제가 아직 없어요. <button type="button" class="pl-link" data-view="${vw('youtubePlan')}">AI 주제 발굴</button>에서 찾아 저장하거나, <button type="button" class="pl-link" data-view="${vw('ytSources')}">소스</button>에서 '소재 등록'을 누르면 여기에 모여요.</p>`}</details>`;
        const plChip = `<button type="button" class="pl-chip ${ytPipe.playlist ? 'on' : ''}" data-pl-playlist aria-pressed="${!!ytPipe.playlist}">🎵 플레이리스트 · 음악 + 경기·훈련 영상</button>`;
        const lfOn = !!ytPipe.longform && !ytPipe.playlist, rxOn = lfOn && !!ytPipe.remix, lfChip = `<button type="button" class="pl-chip ${rxOn ? 'on' : ''}" data-pl-lfremix aria-pressed="${rxOn}">♻️ 롱폼 재가공 · 내 스타일로</button><button type="button" class="pl-chip ${lfOn && !rxOn ? 'on' : ''}" data-pl-longform aria-pressed="${lfOn && !rxOn}">🎙 롱폼 제작 · 해설 영상</button>`;
        const fmts = `<div class="pl-chips" role="group" aria-label="작업 방식">${fmt('shorts')}${fmt('resub')}${fmt('long')}${plChip}${lfChip}</div>`;
        if (ytPipe.playlist) return tabs + fmts + (typeof window.ytPlaylistEmbed === 'function' ? window.ytPlaylistEmbed() : '<p class="pl-error">플레이리스트 코드를 못 불러왔어요. 새로고침해 주세요.</p>');
        if (lfOn) return tabs + fmts + (typeof window.ytLongformEmbed === 'function' ? window.ytLongformEmbed() : '<p class="pl-error">롱폼 제작 코드를 못 불러왔어요. 새로고침해 주세요.</p>');
        if (longMode) return tabs + fmts + (typeof window.ytHighlightEmbed === 'function' ? window.ytHighlightEmbed() : '<p class="pl-error">하이라이트 찾기 코드를 못 불러왔어요. 새로고침해 주세요.</p>') + saved;
        return tabs + fmts + form + saved;
      },
      run: it => ytLinkStart(it),
    };
    const look = {
      id: 'look', name: '편집 스타일 선택', title: '편집 스타일 선택', desc: it => it.idea ? '이 영상에 쓸 편집 스타일을 고르세요. 레슬링은 매트 스토리 룩이 골라져 있어요.' : '앞 단계를 끝내면 열려요.',
      btn: it => (it.ep ? '이 룩으로 바꾸기' : '이 룩으로 정하기'),
      attrs: it => { const pick = ytLookPick(it, it.ep), ch = it.ep && it.ep.look && it.ep.look !== pick, cut = it.ep && (it.ep.steps || []).some(x => x.id === 'clip' && x.status === 'done');
        return `data-ya-act="look" data-ya-look="${esc(pick)}"${ch && cut ? ' data-ya-confirm="룩을 바꾸면 컷 편집부터 다시 해야 해요. 대본과 받은 영상은 그대로예요. 계속할까요?"' : ''}`; },
      disabled: it => !it.idea || off || runnerOnline === null || !!(it.ep && it.ep.running) || !!(it.ep && it.ep.look && it.ep.look === ytLookPick(it, it.ep)),
      isDone: it => !!(it.ep && it.ep.look),
      result: it => it.ep && it.ep.look ? `<b>${esc((ytLooks().find(l => l.id === it.ep.look) || { name: it.ep.look }).name)}</b>로 정했어요 · <span class="small">아래에서 다른 룩을 고르면 바꿀 수 있어요.</span>` : '',
      body: it => {
        if (!it.idea) return '';
        const pick = ytLookPick(it, it.ep), def = ytLookDefault(ytCh(it.idea));
        const chips = `<div class="pl-looks" role="radiogroup" aria-label="편집 룩">${ytLooks().map(l => `<button type="button" role="radio" aria-checked="${pick === l.id}" class="pl-topic ${pick === l.id ? 'on' : ''}" data-ya-lookpick="${esc(l.id)}">${ytLookMock(l.id)}<span class="pl-lk-txt"><b>${esc(l.name)}${l.id === def ? ' · 이 채널 기본' : ''}</b><span class="small">${esc(l.desc)}</span>${l.pack ? `<span class="small pl-pair">짝: ${esc((ytFxPacks().find(p => p.id === l.pack) || { name: l.pack }).name)}</span>` : ''}</span></button>`).join('')}</div>`;
        return (off ? offMsg : runnerOld ? RUNNER_OLD_MSG : '') + ytLesson(it) + chips;
      },
      run: () => {},
    };
    // 최종 결과물 레퍼런스: 룩 = 색·틀·자막 모양 / 이 칸 = 영상 속 강조(줌·흔들림·플래시·효과음·단어 팝). 고른 팩은 실행기가 이펙트·목소리·음악 단계에서 진짜로 입혀요.
    const fxref = {
      id: 'fxref', name: '최종 결과물 레퍼런스', title: '최종 결과물 레퍼런스',
      desc: it => (it.ep ? '영상 속 강조 효과를 고르세요. 편집 스타일은 색과 틀, 이 칸은 움직임과 소리예요.' : '앞 단계를 끝내면 열려요.'),
      btn: it => (it.ep && it.ep.fxPack ? '이 레퍼런스로 바꾸기' : '이 레퍼런스로 정하기'),
      attrs: it => `data-ya-act="fxpack" data-ya-fxpack="${esc(ytFxPick(it, it.ep))}"`,
      disabled: it => !it.ep || off || runnerOnline === null || ytFxOld() || !!it.ep.running || (it.ep.fxPack === ytFxPick(it, it.ep) && ytFxTimes(it, it.ep).trim() === (it.ep.fxTimes || '') && (ytFxPick(it, it.ep) !== 'steps' || ytFxLabels(it, it.ep).trim() === (it.ep.fxLabels || []).join(', '))),
      isDone: it => { const ep = it.ep; if (!ep) return false; if (ytFxOld() || ep.fxPack || (ep.round || 0) >= 1) return true; const ok = id => (ep.steps || []).some(x => x.id === id && x.status === 'done'); return ok('research') && ok('download'); },
      result: it => { const ep = it.ep; if (!ep || ytFxOld()) return '';
        const used = ytFxPacks().find(p => p.id === (ep.fxPack || ep.fxPackUsed)); if (!used) return '';
        return `<b>${esc(used.name)}</b> 이펙트${ep.fxPack ? '로 정했어요' : ytLookPackOf(ep.look) === used.id ? '로 만들어요 (고른 룩과 짝)' : '로 만들어요 (이 채널 기본)'}${ep.fxTimes ? ` · 더 강조할 시간 ${esc(ep.fxTimes)}` : ''} · <span class="small">아래에서 다른 팩을 고르면 바꿀 수 있어요.</span>`; },
      body: it => {
        if (!it.idea || !it.ep) return '';
        if (ytFxOld()) return '<p class="pl-error" role="alert"><b>실행기를 업데이트해야 이 칸을 쓸 수 있어요.</b> 저장소를 <code>git pull</code> 한 뒤 <code>runner/설치·업데이트.command</code> 를 더블클릭하세요. 이 칸은 건너뛰어도 돼요.</p>';
        const pick = ytFxPick(it, it.ep), def = ytFxDefault(ytCh(it.idea)), packs = ytFxPacks(), cur = packs.find(p => p.id === pick) || packs[0];
        const chips = `<div class="pl-looks pl-fxs" role="radiogroup" aria-label="이펙트 팩">${packs.map(p => {
          const on = pick === p.id, ref = ytFxRef(p);
          return `<div class="pl-fxc ${on ? 'on' : ''}"><button type="button" role="radio" aria-checked="${on}" class="pl-fxb" data-ya-fxpick="${esc(p.id)}">${ytFxMock(p.id)}<span class="pl-lk-txt"><b>${esc(p.name)}${p.id === def ? ' · 이 채널 기본' : ''}</b><ul class="pl-fxl">${String(p.desc || '').split(' · ').filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${p.views ? `<span class="small pl-views">참고 쇼츠 ${esc(p.views)}</span>` : ''}${ytPackLookOf(p.id) ? `<span class="small pl-pair">짝: ${esc(ytPackLookOf(p.id).name)}</span>` : ''}</span></button>${p.id === 'none' ? '' : ref ? `<a class="pl-fxlink" href="${esc(ref)}" target="_blank" rel="noopener noreferrer">레퍼런스 영상 ↗</a>` : '<span class="small pl-fxlink">예시 영상은 아래에서 직접 넣어요</span>'}</div>`;
        }).join('')}</div>`;
        let extra = '';
        if (cur.id !== 'none') {
          const ref = ytFxRef(cur), vid = ytVidOf(ref);
          extra += `<div class="pl-fxsel"><b class="small">${esc(cur.name)} 레퍼런스 영상</b>${vid ? `<div class="pl-fxvidw"><iframe id="plFxVid" class="pl-fxvid" src="https://www.youtube-nocookie.com/embed/${esc(vid)}" title="${esc(cur.name)} 레퍼런스 영상" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>` : ref ? `<p class="small"><a class="pl-link" href="${esc(ref)}" target="_blank" rel="noopener noreferrer">${esc(ref)} ↗</a></p>` : '<p class="small">아직 예시 영상이 없어요. 아래에 내 레퍼런스 링크를 넣으면 여기서 볼 수 있어요.</p>'}
            <label class="pl-fxown">내 레퍼런스 링크 (선택)<input class="pl-input" data-fx-ref="${esc(cur.id)}" placeholder="https://www.youtube.com/shorts/…" value="${esc((S.fxRefs && S.fxRefs[cur.id]) || '')}" autocomplete="off"></label><p class="small">비워 두면 기본 예시를 써요. 링크는 이 브라우저에만 저장돼요.</p></div>`;
          extra += `<div class="pl-ya-form"><label>더 강조할 시간 (선택, 쉼표로)<input class="pl-input" data-ya-new="fxtimes" placeholder="0:03 벽처럼 서기, 0:06 레벨 체인지" value="${esc(ytFxTimes(it, it.ep))}" autocomplete="off"></label><p class="small">시간만 적어도 돼요 (0:03, 0:07). 시간 뒤에 문구를 적으면 라벨 태그 팩이 그 문구를 알약 라벨로 보여 줘요. 대본의 강조 줄은 자동으로 잡아요.</p></div>`;
          if (cur.id === 'steps') extra += `<div class="pl-ya-form"><label>단계 이름 (쉼표로)<input class="pl-input" data-ya-new="fxlabels" placeholder="낮추기, 밀기, 들기" value="${esc(ytFxLabels(it, it.ep))}" autocomplete="off"></label><p class="small">구간 하나가 한 단계예요. 비워 두면 "1단계", "2단계"로 나와요. 구간이 3개 이상이면 마지막은 "다 합치면"이에요.</p></div>`;
        }
        return (off ? offMsg : runnerOld ? RUNNER_OLD_MSG : '') + ytLesson(it) + chips + extra;
      },
      run: () => {},
    };
    const mid = YT_GROUPS.filter(g => g.id === 'g-dl').map(g => {
      const base = { id: g.id, name: g.name, title: g.name };
      if (!ep) return { ...base, desc: '앞 단계를 끝내면 열려요.', btn: g.go, disabled: () => true, isDone: () => false, result: () => '', run: () => {} };
      const G = ytGroupState(ep, g), isVoice = g.id === 'g-voice', isCut = g.id === 'g-cut', scrPanel = isVoice && ytScriptShow(ep), saveMode = G.gate && scrPanel && ytScrBlocked(ep);
      const stOf = id => ep.steps.find(x => x.id === id), okSt = id => !!stOf(id) && stOf(id).status === 'done';
      const scriptDone = okSt('script') && !ep.gate, mixDone = okSt('mix');
      const todo = G.sts.filter(x => x.status !== 'done').map(x => x.id), all = g.ids.slice();
      const ids = G.done || !todo.length ? all : todo;
      // 앞 칸이 끝나야 열려요: 영상 다운 → 컷 편집 → 자막 → 이펙트 → (음악/녹음, 업로드 패키지)
      const prev = { 'g-dl': null, 'g-cut': ['research', 'download'], 'g-fx': ['clip', 'plan', 'rough'], 'g-voice': ['fx'], 'g-upload': ['fx'] }[g.id];
      const locked = !!prev && !prev.every(okSt);
      const lockMsg = { 'g-cut': '링크 영상을 먼저 받아 주세요.', 'g-fx': '컷 편집이 끝나면 열려요.', 'g-voice': '이펙트가 끝나면 열려요.', 'g-upload': '이펙트가 끝나면 열려요.' }[g.id];
      const desc = G.gate ? '대본이 만들어졌어요. 아래 결과에서 대본을 열어 읽어 보고, 괜찮으면 "대본 확인 완료 · 계속"을 누르세요.'
        : locked ? lockMsg : isVoice && !scriptDone ? '먼저 대본을 만들어요. 다 되면 한 번 읽어 보고 계속 진행하세요.'
        : isVoice ? '대본이 정해졌어요. "녹음·음악 열기"에서 줄마다 녹음하고 배경음악을 골라 "목소리·음악 넣기"를 누르세요.' : g.desc;
      const nameOf = id => (YT_STEP_NAME[id] || id);
      const openRec = isVoice && scriptDone;
      return {
        ...base, desc,
        btn: it => G.gate ? (saveMode ? '대본 저장하고 계속' : '대본 확인 완료 · 계속') : G.running ? '실행 멈춤' : openRec ? (recState.open ? '녹음·음악 닫기' : '녹음·음악 열기') : G.done ? '다시 실행' : G.failed ? '다시 실행' : g.go,
        attrs: it => G.gate ? (saveMode ? 'data-ya-act="scriptsave"' : 'data-ya-act="continue"') : G.running ? 'data-ya-act="stop"' : openRec ? 'data-ya-recopen' : isCut ? 'data-ya-act="cut"' : `data-ya-steps="${esc((isVoice ? ['script'] : ids).join(','))}"`,
        cls: G.running ? 'danger' : '',
        disabled: it => (!!ep.running && !G.running && !G.gate) || (locked && !G.running) || (G.gate && scrPanel && ytScrWaiting(ep)),
        isDone: it => G.done,
        statusLine: () => G.running ? `실행 중… (${esc(nameOf(G.running.id))}) 끝나면 자동으로 바뀌어요.` : G.failed ? '실패했어요. 아래 로그를 보고 다시 실행하세요.' : '',
        result: it => {
          const parts = [];
          if (G.failed && G.failed.error) parts.push(`<p class="pl-error"><b>${esc(G.failed.name)}</b> · ${esc(runnerFriendly(G.failed.error))}${!isVoice && /여기에 대사/.test(G.failed.error) ? ' <button type="button" class="pl-link" data-ya-goscript>대본 단계로 가기</button>' : ''}</p>`);
          if (g.id === 'g-dl') { const dl = G.sts.flatMap(x => x.outputs).find(o => o.exists && ytVideoRe.test(o.path)); if (dl) parts.push(ytVideoBox('plDlVid', ep, dl, '받은 원본 영상')); }
          parts.push(`<p class="small pl-subs">${G.sts.map(x => `${esc(x.name)} ${x.status === 'done' ? '✓' : x.status === 'running' ? '…' : x.status === 'failed' ? '✕' : '·'}`).join(' · ')}</p>`);
          const files = G.sts.flatMap(x => x.outputs.filter(o => o.exists));
          parts.push(files.length ? `<ul class="pl-files">${files.map(o => `<li>${ytFileLink(ep.ep, o)}</li>`).join('')}</ul>` : (G.running ? '' : '<span class="small">아직 결과 파일이 없어요.</span>'));
          if (isVoice && scriptDone && !G.running) parts.push('<p class="small"><button type="button" class="pl-link" data-ya-steps="script" data-ya-confirm="대본을 처음부터 다시 만들어요. 직접 고친 대본은 사라지고, 녹음한 줄은 글이 바뀐 줄만 다시 녹음해야 해요. 계속할까요?">대본 다시 만들기</button></p>');
          parts.push(`<div class="pl-logs">${G.sts.map(x => `<button type="button" class="pl-link" data-pl-log="${esc(x.id)}" aria-expanded="${T.logOpen === x.id}">${esc(x.name)} 로그${T.logOpen === x.id ? ' 닫기' : ''}</button>`).join('')}</div>${G.sts.some(x => x.id === T.logOpen) ? '<pre class="pl-log" id="plLog">불러오는 중…</pre>' : ''}`);
          return parts.join('');
        },
        body: it => {
          let b = '';
          if (isCut && !locked && !G.running) {
            const cur = ((ep.sources && ep.sources[0] && ep.sources[0].ranges) || []).join(', ');
            b += `<div class="pl-ya-form"><label>쓸 구간 (쉼표로 여러 개 · 한 구간은 3분까지)<input class="pl-input" data-ya-new="ranges" placeholder="0:30-0:42, 1:05-1:12" value="${esc(ytPipe.ranges || cur)}"></label></div>`;
          }
          return b + (scrPanel ? ytScriptPanel(ep, saveMode) : '') + (isVoice && recState.open ? `<div id="yaRec">${recPanel()}</div>` : '');
        },
        run: () => {},
      };
    });
    const edits = ytEditCards(it, ep, off);
    const last = {
      id: 'post', name: '올리기', title: 'YouTube에 올리기', desc: '업로드 패키지의 제목·설명란을 복사해 YouTube Studio에 올려요. 올린 뒤 영상 주소를 남기세요.',
      btn: it => it.idea && S.opened[it.key] ? '주소 남기기' : 'YouTube Studio 열기',
      disabled: it => !it.ep,
      hideBtn: it => !!(it.idea && it.idea.publicationCheck),
      isDone: it => !!(it.idea && it.idea.publicationCheck),
      result: it => it.idea && it.idea.publicationCheck ? `<b>${doneLink(it.idea.publicationCheck)}</b>` : '',
      body: it => {
        if (!it.ep) return '';
        const pack = it.ep.steps.find(s => s.id === 'upload')?.outputs.find(o => o.exists);
        return `${pack ? `<p>${ytFileLink(it.ep.ep, pack)}</p>` : ''}${it.idea && S.opened[it.key] && !it.idea.publicationCheck ? urlFormHtml(it.key) : ''}`;
      },
      run: it => {
        if (!S.opened[it.key]) { window.open(WRITE_URL.youtube, '_blank', 'noopener'); S.opened[it.key] = true; save(); repaint('youtube'); return; }
        recordUrl('youtube', it.key, it.idea, it.idea.title);
      },
    };
    if (AI_CH[it.idea ? ytCh(it.idea) : ytTab()]) return [topic, ...ytAiCards(it, ep, off)];
    return [topic, look, fxref, ...mid, ...edits];
  }
  // ===== 레슬링 작업판 (AI 편집, 맥의 Claude Code): 링크 → 하이라이트 1차 컷 → 스타일 선택 → 스타일 입히기 → 자막 → 다운로드 =====
  // 인트로·아웃트로는 모든 단계에서 후크: 1차 컷(첫 컷 intro·마지막 컷 outro) / 스타일(위 제목) / 자막(0초 후크·마지막 줄 후크)
  // AI 편집 작업판을 쓰는 채널 → 그 채널의 AI 편집 스타일(룩). 실행기 runner/ai.mjs 의 CH_STYLE 과 같아요.
  const AI_CH = { 'yt-wrestling': 'yt-mat', 'yt-wrestling-kr': 'yt-mat', 'yt-asia': 'yt-asia', 'yt-christian': 'yt-christian', 'yt-politics': 'yt-politics' };
  // 레슬링 AI 편집의 MAT STORY 브랜드 틀 4개 (실행기 runner/ai.mjs 의 AI_STYLES skin 과 같아요). yt-mat 이 기본.
  // yt-breakdown · yt-wordpop 은 예전 영상용 별칭 (hidden): 고르는 판에는 안 나오고, 그 영상은 BREAKDOWN · NO WAY 로 그려져요.
  const YT_AI_LOOKS = [
    { id: 'yt-mat', name: '🔍 BREAKDOWN 필름룸', desc: '흑백 경기 화면 + 빨간 BREAKDOWN 꼬리표 + 왼쪽 정렬 굵은 제목 + 슬로우 단계 번호 01·02 + 먹색 띠 자막 · 기술 해설 (기본)', slow: true },
    { id: 'yt-replay', name: '🔥 NO WAY 풀스크린', desc: '꽉 찬 컬러 화면 + 노란 NO WAY 도장 + 크고 굵은 자막(강조어 노랑) + 오른쪽 아래 캐릭터 · 말도 안 되는 한 방', slow: false },
    { id: 'yt-post', name: '😂 REACTS 노트', desc: '크림 줄노트 + 프로필·파란 REACTS 꼬리표 + 테두리 영상 카드 + 캐릭터 말풍선 한마디 · 퇴근 후 리액션', slow: true },
    { id: 'yt-top5', name: '📋 출근부 랭킹', desc: '위 TOP N + 아래 크림 출근부 카드에 순위가 한 칸씩 찍히고 1위에 빨간 MVP 도장', slow: false },
    // 개빡센·개멋진 틀 (12/16, 실행기 api 111)
    { id: 'yt-beast', name: '💀 BEAST MODE', desc: '새까만 배경에 근육만 살아나는 거친 화면 · 숨죽임 → 들어 올림 → 정적 → 매트에 꽂히는 순간 쾅 → 말없는 여운. 느리고 찌그러진 저음 자작곡이 동작에 딱 맞춰 깔려요 (내 BGM 을 넣으면 내 노래로)', slow: true, api: 111 },
    { id: 'yt-neon', name: '🌈 네온 라인업', desc: '선수·기술을 하나씩 소개할 때 · 검은 바탕에 어두운 화면. 여는 말이 단어마다 켜지고, 1초 움직인 뒤 박자에 맞춰 화면이 번지며 멈추고 네온 이름판이 떠요. 색은 사람마다 바뀌고, 이름판 글자는 자막 칸에서 고쳐요', api: 193 },
    { id: 'yt-why', name: '❓ 왜? 해설', desc: '"왜 저러지?" 하나를 풀어 줄 때 · 꽉 찬 화면에 충격 사실 → 왜? → 이유 2~3개 → 빨간 한 방. 말하는 부위에 빨간 동그라미와 큰 화살표, 자막은 가운데 조금 아래 한 줄. 위 제목·로고 없음', api: 194 },
    { id: 'yt-breakdown', name: '🔍 BREAKDOWN 필름룸', desc: '', hidden: true },
    // 해외 인기 쇼츠식 흰 상자 틀 (12/19, 실행기 api 133부터 모든 레슬링 탭 · Asia 탭은 기본, 한국 탭은 한국어 자막)
    { id:'yt-tech-focus', name:'4단계 기술 분석', desc:'기술 진입 순간 정지 · 선수만 컬러로 강조 · 배경 암전 · 4단계 분석', api:138 },
    { id:'yt-xray', name:'CINEMATIC × X-RAY', desc:'0.5× slow motion · freeze-frame analysis · neon markers · full-speed replay', slow:true, api:136 },
    { id: 'yt-asia', name: '⬜ 해외 쇼츠 캡션', desc: '꽉 찬 화면 + 흰 상자 먹색 굵은 자막 한 줄 + 초록 상자 기술 이름·결론 + 초록 동그라미 하나 · FloWrestling 같은 해외 인기 쇼츠 모양', slow: true, api: 133 },
    // 여자 레슬러 틀 2개 (12/12)
    { id: 'yt-queen', fem: true, name: '👑 QUEEN 패왕', desc: '대비 강한 컬러 화면 + 위아래 검은 띠·금색 선 + 왕관 QUEEN 도장 + 굵은 흰 자막(강조어 금색) · 압도적인 여자 레슬러', slow: false },
    { id: 'yt-girl', fem: true, name: '🎀 PRETTY & STRONG 소녀', desc: '밝은 컬러 화면 + 핑크 둥근 스티커 도장 + 반짝이 + 흰 둥근 상자 자막(강조어 핑크) · 해맑은데 실력은 반전', slow: false },
    // 선수 소개 틀 (12/12)
    { id: 'yt-player', name: '🪪 선수 소개 스타일', desc: '처음에 크림 인사기록카드(이름·국가·체급·주특기·대표 성적·한 줄 평) → 장면마다 MOVE 01·02 기술 이름표 → 끝에 빨간 SCOUTED 도장 · 특정 선수 한 명 소개', slow: true },
    // 예전에 쓰던 틀 6개 (브랜드 틀 전 모양 그대로). 12/12 다시 넣음
    { id: 'yt-mat-c', old: true, name: '매트 스토리 룩 (예전)', desc: '검은 바탕 + 위 2줄 제목(노랑·빨강) + 굵은 자막 + 선수 태그·점수 도장·SLOW 표시', slow: true },
    { id: 'yt-replay-c', old: true, name: '리플레이 룩', desc: '꽉 찬 경기 화면 + 짧은 노란 말자막 + 결정적 순간 링 + 제목 없음', slow: false },
    { id: 'yt-breakdown-c', old: true, name: '기술 분석 룩', desc: '꽉 찬 화면 + 핵심 부위에 빛나는 링·화살표 + ①②③ 해설 자막 + SLOW 표시', slow: true },
    { id: 'yt-top5-c', old: true, name: '랭킹 룩', desc: '위 "TOP 3" + 빨간 키워드 + 흐린 배경 위 경기 화면 + 아래 순위 목록이 하나씩 채워짐', slow: false },
    { id: 'yt-wordpop-c', old: true, name: '한 단어 자막 룩', desc: '꽉 찬 화면 + 가운데 한 단어씩 튀어나오는 흰 자막(파란 테두리) + 빨간 화살표·노란 링', slow: false },
    { id: 'yt-post-c', old: true, name: '게시물 룩', desc: '흰 바탕 + 로고·채널명 + 검은 굵은 제목 2줄 + 가운데 영상(노란 자막) + 아래 채널 한마디 카드', slow: true },
    { id: 'yt-wordpop', name: '🔥 NO WAY 풀스크린', desc: '', hidden: true },
  ];
  // 4단계 스타일 고르기: 탭마다 추천 3개만 먼저, 나머지는 쓰임새로 묶어 접어 둬요
  const LOOK_REC = ch => ch === 'yt-asia' ? ['yt-asia', 'yt-tech-focus', 'yt-xray'] : ['yt-mat-c', 'yt-mat', 'yt-replay'];
  const LOOK_USE = [['🔍 기술 설명', ['yt-why', 'yt-tech-focus', 'yt-xray', 'yt-mat', 'yt-asia']], ['🔥 한 방 하이라이트', ['yt-replay', 'yt-beast', 'yt-queen', 'yt-girl']], ['🏆 랭킹·선수 소개', ['yt-top5', 'yt-player', 'yt-neon']], ['💬 대화·리액션', ['yt-post']]];
  const LOOK_WHEN = { 'yt-mat-c': '어떤 영상이든', 'yt-mat': '기술을 풀어 줄 때', 'yt-replay': '한 방 장면', 'yt-asia': '어떤 영상이든', 'yt-why': '궁금증 하나를 풀 때', 'yt-tech-focus': '기술을 네 단계로 풀 때', 'yt-xray': '한 순간을 깊게 볼 때' };
  const AI_LOOKS = [...Object.values(AI_CH), ...YT_AI_LOOKS.map(l => l.id)];
  const isRef = id => /^ref-[\w-]{11}$/.test(id || '');
  const aiLookOk = id => AI_LOOKS.includes(id) || isRef(id);
  const aiLookName = id => isRef(id) ? '레퍼런스 쇼츠 스타일' : (YT_AI_LOOKS.find(l => l.id === id) || ytLooks().find(l => l.id === id) || { name: id }).name;
  // #ytRefs 탭의 쇼츠 (이미 위 스타일의 참고 영상인 것은 빼요)
  const ytRefLooks = ch => (typeof window.ytRefShorts === 'function' ? window.ytRefShorts(ch) : []).filter(r => !YT_AI_LOOKS.some(l => (l.ref || '').includes(r.id))).map(r => ({ id: 'ref-' + r.id, vid: r.id, title: r.title, from: r.from, featured: r.featured || '' }));
  // 자막·썸네일 입력 칸 초안 (화면이 다시 그려져도 남게): 에피소드별
  const YD = {};
  // 김대리 스튜디오 제목판 디자인 (실행기 runner/ai.mjs KIM_LOOKS 와 같은 id)
  const KIM_LOOKS = [['tape', '기본 테이프', '어떤 영상이든'], ['hype', '개쩌는 영상', '한 방·KO급 장면'], ['explain', '설명충', '기술을 하나하나 풀 때'], ['analyst', '분석가', '왜 통했는지 파고들 때'], ['awe', '경외', '레전드·대기록'], ['laugh', '빵 터짐', '웃긴 장면·리액션']];
  const KLSENT = {};   // 에피소드별로 제목판 바꾸기를 보낸 횟수 (마지막 것만 화면에 반영)
  function ytSubDraft(ep) { const k = 's:' + (ep ? ep.ep : ''); if (!YD[k]) { let o = (ep && ep.subsOpt) || {}; const wrestling=['yt-wrestling','yt-wrestling-kr'].includes(ep?.channel); if (wrestling && !o.langSet) o = { ...o, techLang: 'ko', speechLang: 'ko' };   // 한국어 채널: 언어를 직접 고르기 전에는 채널 타깃이 영어여도 한국어 자막 (영어 채널은 yt-asia)
      const chLang = wrestling ? 'ko' : ep?.look==='yt-tech-focus' && ep?.channel!=='yt-asia' ? 'ko' : (ep && typeof ytChTarget === 'function' && ytChTarget(ep.channel).lang) || 'both'; YD[k] = { tech: o.tech != null ? !!o.tech : true, techLang: o.techLang || chLang, speech: o.speech != null ? !!o.speech : !['yt-beast', 'yt-neon', 'yt-why'].includes(ep?.look), speechLang: o.speechLang || chLang, srcLang: o.srcLang || '', capStyle: o.capStyle || 'mat', capFont: o.capFont || '', top1: o.top1 || '', top2: o.top2 || '', kimHeader: wrestling && (o.techLang||chLang)==='ko' && (o.speechLang||chLang)==='ko' && (o.kimHeader ?? !['yt-beast', 'yt-neon', 'yt-why'].includes(ep?.look)), kimLook: o.kimLook || 'tape', nobottom: !!o.nobottom, srcOnly: o.srcOnly !== false, humanize: o.humanize !== false, mine: '' };
      if (ep?.channel === 'yt-asia') Object.assign(YD[k], { techLang: 'en', speechLang: 'en', capFont: EN_FONTS[o.capFont] ? o.capFont : 'anton' });
      if (o.langSet) YD[k].langSet = true;
    }
    // 수다 리액션은 한국어 예능 자막이 곧 스타일: 자막 언어를 직접 고르기 전에는 채널 언어(영어)가 아니라 한국어 (실행기 api 169 와 같은 규칙)
    if (ep && !YD[k].langSet && ytIsTalk(ep)) YD[k].techLang = YD[k].speechLang = 'ko';
    if (ep && ytIsTalk(ep)) YD[k].nobottom = false;   // 자막 칸이 없는 스타일이라 전에 켜 둔 '하단 비우기'가 남아 있으면 안 돼요
    return YD[k]; }
  // 💬 수다 리액션(yt-talk): 자막이 곧 스타일이라 '자막·대본·목소리' 단계 없이 스타일 입히기에서 자막까지 끝내요 (12/24 Daniel)
  function ytIsTalk(ep) { return !!ep && ep.channel !== 'yt-asia' && (refInfo(ytEpPick(ep, db.ideas.find(d => d.id === ep.ideaId))) || {}).base === 'yt-talk'; }
  function ytThumbDraft(ep) { const k = 't:' + (ep ? ep.ep : ''); if (!YD[k]) { const o = (ep && ep.thumbText) || {}; YD[k] = { left: o.left || null, right: o.right || null, img: !!o.img, imgAs: o.imgAs || (o.img ? 'copy' : 'full'), imgFit: o.imgFit || 'fill', imgX: o.imgX ?? 0.5, imgY: o.imgY ?? 0.5, topY: o.topY ?? 0, botY: o.botY ?? 1, top: o.top || '', bot: o.bot || '', font: TF_KO[o.font] ? o.font : TF_KO[db.ytThumbFont] ? db.ytThumbFont : 'paperlogy', fontEn: TF_EN[o.fontEn] ? o.fontEn : TF_EN[db.ytThumbFontEn] ? db.ytThumbFontEn : 'anton', accent: thHex(o.accent) || thHex(db.ytThumbAccent) || 'FFA41B', mark: TH_MARK[o.mark] ? o.mark : TH_MARK[db.ytThumbMark] ? db.ytThumbMark : 'under' }; if (ep && ep.thumbImg && YD[k].img && YD[k].imgAs === 'full' && o.botY == null) thmSwap(ep, YD[k]); } return YD[k]; }
  // 채널 포스터는 '상단 카피'가 화면 아래쪽 제목이에요 → 내 이미지로 바꾸면 그 글을 '아래 글'로, 되돌리면 다시 제목 칸으로 옮겨요 (글이 사라지거나 얼굴을 가리지 않게)
  function thmSwap(ep, d) { if (((ep && ep.brandLook) || {}).thumb !== 'poster') return; if (d.imgAs === 'full' && d.img) { if (d.top && !d.bot) { d.bot = d.top; d.top = ''; } } else if (d.bot && !d.top) { d.top = d.bot; d.bot = ''; } }
  // 자막·제목 글꼴 (실행기 ai.mjs CAP_FONTS 와 같은 값, api 112) · 맥에 깔린 글꼴이라 미리보기도 그 글꼴로
  const CAP_FONTS = { '': ['산돌고딕 (기본)', "'Apple SD Gothic Neo'"], dohyeon: ['배민 도현 (굵고 각진)', "'BM Dohyeon'"], gmarket: ['G마켓 산스 (깔끔 굵게)', "'Gmarket Sans TTF'"], nanum: ['나눔고딕 ExtraBold', "'NanumGothic ExtraBold','Nanum Gothic'"],
    kirang: ['기랑해랑 (손글씨 장난)', "'BM Kirang Haerang'"], yeonsung: ['연성 (손글씨 붓펜)', "'BM Yeonsung'"], pen: ['나눔 손글씨 펜', "'Nanum Pen Script'"] };
  const asiaCaptionCss = k => ({
    breakdown:'color:white;background:#0b0b0c;padding:.1em .25em',
    noway:'color:white;-webkit-text-stroke:.12em black;paint-order:stroke',
    reacts:'color:#111;background:#f3ead6;padding:.1em .25em'
  })[k] || 'color:#111;background:white;padding:.1em .25em';
  const EN_FONTS = {
    anton: ['Anton', "'Anton'"],
    bebas: ['Bebas Neue', "'Bebas Neue'"],
    bangers: ['Bangers', "'Bangers'"],
    blackops: ['Black Ops One', "'Black Ops One'"],
    helvetica: ['Helvetica Neue', "'Helvetica Neue'"],
    impact: ['Impact', "'Impact'"],
    arialblack: ['Arial Black', "'Arial Black'"],
  };
  const fontCss = document.createElement('style');
  fontCss.textContent = Object.values(EN_FONTS).slice(0, 4).map(([name]) =>
    `@font-face{font-family:'${name}';src:local('${name}'),url('/outputs/assets/enfonts/${name.replaceAll(' ', '')}-Regular.ttf');font-display:swap;font-weight:100 900}`).join('');
  document.head.append(fontCss);
  const capFam = k => (EN_FONTS[k] || CAP_FONTS[k] || CAP_FONTS[''])[1] + ",'Apple SD Gothic Neo',sans-serif";
  // TOP 5 양식 고치기 칸: 글꼴(스타일 입히기 전에도 골라 둘 수 있어요) + 스타일을 입힌 뒤엔 순위마다 선수·기술 이름 (한/영)
  function ytTopForm(ep, done, busy) {
    const d = ytTopDraft(ep), n = d.ranks.length, inp = (k, i, ph, v) => `<input class="pl-input" data-pl-top="${k}:${i}" maxlength="${i % 2 ? 24 : 30}" placeholder="${ph}" value="${esc(v)}" style="min-width:0">`;
    const fonts = `<div role="radiogroup" aria-label="TOP 5 글꼴" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">${Object.entries(CAP_FONTS).map(([k, [nm]]) => `<label class="pl-chip ${(d.font || '') === k ? 'on' : ''}" style="cursor:pointer;display:grid;gap:2px;padding:8px 12px"><input type="radio" name="plTopFont" data-pl-topfont value="${k}" ${(d.font || '') === k ? 'checked' : ''} style="position:absolute;opacity:0"><span style="font-family:${capFam(k)};font-size:22px;font-weight:800;line-height:1.1;color:#fff;-webkit-text-stroke:3px #000;paint-order:stroke">1위 함자트 치마예프</span><span class="small">${esc(nm)}</span></label>`).join('')}</div>`;
    // TOP 5 정확도 (실행기 api 122): AI 가 이름을 어디서 확인했는지(근거) 순위마다 보여 주고, 선수 이름이 비었으면 빨갛게 "확인 안 됨"
    const pf = (ep && ep.aiProof) || [], miss = d.ranks.filter(r => !String(r[0] || '').trim()).length;
    const rows = done && n ? d.ranks.map((r, k) => `<div style="display:grid;grid-template-columns:44px 1fr 1fr;gap:6px;align-items:center;margin-top:8px"><b>${n - k}위</b>${inp(k, 0, '선수 이름', r[0])}${inp(k, 1, '기술 이름', r[1])}<span></span>${inp(k, 2, 'PLAYER NAME', r[2])}${inp(k, 3, 'Technique', r[3])}<span></span><span class="small" style="grid-column:2/4;${String(r[0] || '').trim() ? 'color:#9aa' : 'color:#ff6b6b;font-weight:700'}">${String(r[0] || '').trim() ? '' : '선수 확인 안 됨 — 직접 넣어 주세요 · '}${pf[k] ? '근거: ' + esc(pf[k]) : '근거 없음'}</span></div>`).join('') : '';
    const warn = done && miss ? `<p style="margin:8px 0 0;padding:8px 10px;border-radius:8px;background:rgba(255,80,80,.14);color:#ff8a8a;font-weight:700">선수 이름이 확인 안 된 순위 ${miss}개 · 근거 없이 이름을 쓰지 않았어요. 올리기 전에 꼭 채워 주세요</p>` : '';
    return `<div class="pl-ya-form" style="margin-top:12px"><b>TOP 5 글자·글꼴 고치기</b> <span class="small">${done ? '(AI가 정한 선수·기술 이름 · 고치고 아래 버튼을 누르면 Claude 없이 바로 다시 그려요)' : '(글꼴은 지금 골라 두면 스타일 입힐 때 바로 써요 · 선수·기술 이름은 스타일을 입힌 뒤 고칠 수 있어요)'}</span>
      ${warn}${rows}<div style="margin-top:10px"><span class="small">글꼴 (제목·순위 카드·배지·선수·기술 글자 전부)</span>${fonts}</div>
      ${done ? `<p style="margin:8px 0 0"><button type="button" class="btn" data-pl-retop ${busy ? 'disabled' : ''}>글자·글꼴만 바꿔 다시 그리기</button> <span class="small">순위·장면은 그대로 (자막·인트로는 다시 만들어야 해요)</span></p>` : ''}</div>`;
  }
  // 자막 줄마다 모양·자리 (실행기 CAP_LOOKS·CAP_POS)
  const CAP_LOOKS = { '': '기본', desc: '설명 · 흰 굵은 테두리', twist: '반전 · 빨강 상자', punch: '펀치 · 노랑', react: '반응 · 빨강 크게' };
  const CAP_POS = { '': '아래', mid: '가운데', top: '위' };
  const capLookCss = (lk, sc = 1) => lk === 'desc' ? `color:#fff;-webkit-text-stroke:calc(${9 * sc}/1080*100cqw) #000;font-size:calc(${72 * sc}/1080*100cqw)`
    : lk === 'twist' ? `color:#ff2b30;background:#000;padding:0 .25em;-webkit-text-stroke:0;font-size:calc(${66 * sc}/1080*100cqw)`
    : lk === 'punch' ? `color:#ffe600;-webkit-text-stroke:calc(${9 * sc}/1080*100cqw) #000;font-size:calc(${78 * sc}/1080*100cqw)`
    : lk === 'react' ? `color:#ff2d2d;-webkit-text-stroke:calc(${8 * sc}/1080*100cqw) #000;font-size:calc(${150 * sc}/1080*100cqw);display:inline-block;transform:rotate(-6deg)` : '';
  // 포스터 썸네일 글꼴 (실행기 ai.mjs THUMB_FONTS / THUMB_LATIN 와 같은 값)
  const TF_KO = {
    paperlogy: { name: '페이퍼로지 9 Black', family: "'FN Paperlogy'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/2408-3@1.0/Paperlogy-9Black.woff2' },
    jalnan: { name: '여기어때 잘난체', family: "'FN Jalnan'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_four@1.2/JalnanOTF00.woff' },
    aggro: { name: 'SB 어그로체', family: "'FN SBAggro'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_2108@1.1/SBAggroB.woff' },
    monsori: { name: '티몬 몬소리', family: "'FN Monsori'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_two@1.0/TmonMonsori.woff' },
    scoredream: { name: '에스코어 드림 9', family: "'FN SCoreDream'", weight: 900, ls: -5, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_six@1.2/S-CoreDream-9Black.woff' },
    gmarket: { name: 'G마켓 산스 Bold', family: "'FN Gmarket'", weight: 700, ls: -6, lh: 1.04, file: 'https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_2001@1.1/GmarketSansBold.woff' },
    blackhan: { name: '검은고딕 (Black Han Sans)', family: "'Black Han Sans'", weight: 400, ls: -3, lh: 1.04, css: 'https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=swap' } };
  // 포스터 제목 강조 색 · 모양 (실행기 THUMB_ACCENT·THUMB_MARKS 와 같아요)
  const TH_ACC = { FFA41B: '주황', D3242E: '캐릭터 빨강', F1EBDD: '캐릭터 크림', FFD400: '노랑', FFFFFF: '흰색' };
  const TH_MARK = { under: '굵은 밑줄', box: '테이프 박스', marker: '형광펜', stroke: '검은 외곽선', none: '색만' };
  const thHex = v => /^#?[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).replace('#', '').toUpperCase() : '';
  const thEmCss = (A, M) => { const r = a => `rgba(${parseInt(A.slice(0, 2), 16)},${parseInt(A.slice(2, 4), 16)},${parseInt(A.slice(4, 6), 16)},${a})`;
    return { none: `color:#${A}`, under: `color:#${A};background:linear-gradient(#${A},#${A}) no-repeat 0 96%/100% .11em;padding:0 .04em .03em`,
      box: `display:inline-block;line-height:1.08;margin-top:.1em;color:#0B0A09;background:#${A};padding:.04em .14em .02em;text-shadow:none;box-shadow:0 .06em 0 rgba(0,0,0,.45);-webkit-box-decoration-break:clone`,
      marker: `color:#fff;background:linear-gradient(180deg,transparent 52%,${r(.92)} 52%,${r(.92)} 92%,transparent 92%);padding:0 .06em`,
      stroke: `color:#${A};-webkit-text-stroke:.08em #0B0A09;paint-order:stroke fill` }[TH_MARK[M] ? M : 'under']; };
  const TF_EN = {
    anton: { name: 'Anton', family: "'Anton'", css: 'https://fonts.googleapis.com/css2?family=Anton&display=swap' },
    bigshoulders: { name: 'Big Shoulders (경기장)', family: "'Big Shoulders Display'", css: 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&display=swap' },
    graduate: { name: 'Graduate (대학 체육복)', family: "'Graduate'", css: 'https://fonts.googleapis.com/css2?family=Graduate&display=swap' },
    blackops: { name: 'Black Ops (스텐실)', family: "'Black Ops One'", css: 'https://fonts.googleapis.com/css2?family=Black+Ops+One&display=swap' },
    bungee: { name: 'Bungee (간판)', family: "'Bungee'", css: 'https://fonts.googleapis.com/css2?family=Bungee&display=swap' },
    rubikmono: { name: 'Rubik Mono (넓고 두꺼움)', family: "'Rubik Mono One'", css: 'https://fonts.googleapis.com/css2?family=Rubik+Mono+One&display=swap' },
    alfaslab: { name: 'Alfa Slab (서부·포스터)', family: "'Alfa Slab One'", css: 'https://fonts.googleapis.com/css2?family=Alfa+Slab+One&display=swap' },
    staatliches: { name: 'Staatliches', family: "'Staatliches'", css: 'https://fonts.googleapis.com/css2?family=Staatliches&display=swap' },
    bebas: { name: 'Bebas Neue', family: "'Bebas Neue'", css: 'https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap' },
    none: { name: '한글 글꼴 그대로', family: '' }, };
  const tfLoad = css => { if (!css || document.querySelector(`[data-tf="${css}"]`)) return; let l; if (/\.woff2?$/.test(css)) { const f = Object.values(TF_KO).find(x => x.file === css); l = document.createElement('style'); l.textContent = `@font-face{font-family:${f.family};src:url('${css}');font-weight:100 900;font-display:swap}`; } else { l = document.createElement('link'); l.rel = 'stylesheet'; l.href = css; } l.dataset.tf = css; document.head.appendChild(l); };
  const tfFamily = (ko, en) => `${en.family ? en.family + ',' : ''}${ko.family},'Apple SD Gothic Neo',sans-serif`;
  // 위 고정 제목 두 줄 (스타일 단계에서 내가 직접 · 비우면 AI가 써요)
  // TOP 5 양식 내가 고치기 (실행기 api 120): 순위마다 [선수, 기술, 선수 영문, 기술 영문] (5위부터) + 글꼴. AI 가 다시 정하면(aiRanks 가 바뀌면) 새로 시작
  function ytTopDraft(ep) { const ai = (ep && ep.aiRanks) || [], k = 'p:' + (ep ? ep.ep : '') + ':' + JSON.stringify(ai); if (!YD[k]) { const o = (ep && ep.topText) || {}, mine = Array.isArray(o.ranks) && o.ranks.length === ai.length ? o.ranks : null; YD[k] = { font: o.font || '', ranks: ai.map((r, i) => [0, 1, 2, 3].map(j => String(((mine && mine[i]) || r)[j] ?? ''))) }; } return YD[k]; }
  const isTop5 = ep => !!ep && ep.vtype === 'top5' && runnerApi >= 120;
  function ytTitleDraft(ep) { const k = 'h:' + (ep ? ep.ep : ''); if (!YD[k]) { const o = (ep && ep.titleText) || {}; YD[k] = { l1: o.l1 || '', l2: o.l2 || '' }; } return YD[k]; }
  // 인트로·아웃트로 글 (내가 직접 · 비우면 전에 만든 글, 없으면 Claude)
  function ytBrandDraft(ep) { const k = 'b:' + (ep ? ep.ep : ''); if (!YD[k]) { const o = (ep && ep.brandText) || {}, i = o.intro || {}, u = o.outro || {}; YD[k] = { i1: i.l1 || '', i2: i.l2 || '', o1: u.l1 || '', o2: u.l2 || '', cta: u.cta || '', sno: ep?.seriesNo ? String(ep.seriesNo) : '', styles: { intro: 'legacy', outro: 'legacy' }, look: { tape: ep?.brandVar?.tape || '', text: ep?.brandVar?.text || '', font: ep?.brandVar?.font || 'sd' }, at: { intro: ep?.brandAt?.intro ?? null, outro: ep?.brandAt?.outro ?? null }, lay: JSON.parse(JSON.stringify(ep?.brandLay || {})), ist: { id: ep?.introStyle?.id || '', scenes: (ep?.introStyle?.scenes || []).map(x => ({ ...x })) }, ost: ep?.outroStyle?.id || '' }; } return YD[k]; }
  const xrDraft = new Map();
  function xrPanel(ep, cut) {
    if (ep?.look !== 'yt-xray' || !cut) return '';
    const id = ep.ep;
    if (!xrDraft.has(id)) xrDraft.set(id, ep.xray || null);
    const x = xrDraft.get(id);
    return `<section data-keep-id="xr-${esc(id)}-${cut.mtime}" data-xr="${esc(id)}" style="margin:16px 0;padding:16px;border:1px solid var(--line);border-radius:12px">
      <b style="color:#49fa85">CINEMATIC × X-RAY</b>
      <p>Pause on the key frame. Tap three points on the athlete to draw a triangle, or leave it on Auto for a single focus marker.</p>
      <div style="width:min(100%,300px);position:relative;background:black">
        <video muted controls playsinline preload="metadata" style="width:100%;display:block;aspect-ratio:9/16" src="${esc(ytSrc(ep,cut.path,cut.mtime))}#t=${x?.t || .01}"></video>
        <svg viewBox="0 0 1080 970" data-xr-pad style="position:absolute;top:24.479%;width:100%;height:50.521%;left:0;cursor:crosshair"></svg>
      </div>
      <p><button class="btn ghost" type="button" data-xr-clear>Reset to Auto</button> <output>${x ? '3 / 3 · '+x.t.toFixed(2)+'s' : 'Auto'}</output></p>
      <input class="pl-input" data-xr-label maxlength="22" placeholder="Analysis title (e.g. WIDE BASE)" value="${esc(x?.label||'')}">
      <p class="small">Apply the style to render the analysis at the end of the cut. The replay adds up to 8.4 seconds.</p></section>`;
  }
  function xrPaint(panel) {
    const video=panel.querySelector('video'), x=xrDraft.get(panel.dataset.xr);
    const points=x?.points || [];
    panel.querySelector('output').textContent=x ? points.length+' / 3 · '+x.t.toFixed(2)+'s' : 'Auto';
    const p=points.map(([a,b])=>[a*1080,b*1920-470]);
    panel.querySelector('svg').innerHTML=!x || Math.abs(video.currentTime-x.t)>.04 ? '' :
      `<polygon fill="none" stroke="#49fa85" stroke-width="10" points="${p.join(' ')}"/>`+p.map(([a,b])=>`<circle cx="${a}" cy="${b}" r="20" fill="#49fa85" stroke="#101010" stroke-width="5"/>`).join('');
  }
  document.addEventListener('timeupdate',e=>{const p=e.target.closest?.('[data-xr]'); if(p) xrPaint(p);},true);
  document.addEventListener('click',e=>{
    const panel=e.target.closest('[data-xr]');
    if(!panel) return;
    const id=panel.dataset.xr, pad=e.target.closest('[data-xr-pad]');
    if(e.target.closest('[data-xr-clear]')) xrDraft.set(id,null);
    else if(pad){
      const video=panel.querySelector('video'); video.pause();
      const r=video.getBoundingClientRect(), t=video.currentTime, x=xrDraft.get(id);
      const points=x && Math.abs(t-x.t)<.04 && x.points.length<3 ? x.points.slice() : [];
      points.push([(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]);
      xrDraft.set(id,{t,points});
    } else return;
    xrPaint(panel);
  });
  window.ytAiExtra = (ep, ids) => { const x = {};
    if (ep && !ep.longform && AI_CH[ep.channel]) {
      const o=ytSubDraft(ep);
      x.shortLang=ep.channel==='yt-asia'?'en':o.tech===false?o.speechLang:o.techLang;
    }
    if (ids.includes('aistyle') && ep?.look==='yt-xray' && xrDraft.has(ep.ep)) {
      const draft=xrDraft.get(ep.ep);
      if(draft && draft.points.length!==3) throw new Error('Select all three points or reset to Auto.');
      x.xray=draft ? {...draft,label:document.querySelector('[data-xr-label]')?.value || draft.label || ''} : null;
    }
    if (['aistyle', 'aisubs', 'aiupload'].some(k => ids.includes(k)) && runnerApi >= 67) { const i = ep && ep.ideaId ? db.ideas.find(d => d.id === ep.ideaId) : null; const box = document.getElementById('plKeyMemo_aisubs'); x.keyMemo = String((box && box.dataset.ep === ep?.ep ? box.value : null) ?? i?.ytKeyMemo ?? ep?.keyMemo ?? ''); } if (ids.includes('aibrand')) { const b = ytBrandDraft(ep); x.brand = { style: { intro: 'legacy', outro: 'legacy' }, look: { ...b.look }, ...(runnerApi >= 194 && typeof b.logo === 'boolean' ? { logo: b.logo } : {}), seriesNo: 0, intro: { l1: b.i1, l2: b.i2 }, outro: { l1: b.o1, l2: b.o2, cta: b.cta } }; if (runnerApi >= 90) x.brand.at = { ...b.at }; if (runnerApi >= 177) x.brand.lay = { ...b.lay }; if (runnerApi >= 178) x.brand.introStyle = { id: b.ist.id, scenes: b.ist.scenes.map(v => ({ ...v })) }; if (runnerApi >= 189) x.brand.outroStyle = { id: b.ost }; } if (ids.includes('aistyle')) x.title = { ...ytTitleDraft(ep) }; if (ids.includes('aistyle') && isTop5(ep)) x.top = { font: ytTopDraft(ep).font }; if (ids.includes('aisubs')) x.subs = { ...ytSubDraft(ep) }; if (ids.includes('aithumb')) x.thumb = { ...ytThumbDraft(ep) }; return x; };
  // 만든 자막 목록 (편집/AI자막.json) 은 실행기에서 받아 와서 기억해요
  const SJ = {};
  function ytSubJson(ep, o) { const k = ep.ep + ':' + (o.mtime || ''); if (SJ[k] !== undefined) return SJ[k]; SJ[k] = null;
    fetch(`${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(o.path)}`).then(r => r.json()).then(d => { SJ[k] = { speech: d.speech || [], ai: d.ai || [], mine: d.mine || [] }; repaint('youtube', true); }).catch(() => { SJ[k] = { speech: [], ai: [], mine: [] }; });
    return null; }
  // 레퍼런스 쇼츠 분석 (실행기 api 17): 고르기 전에 편집·강조·이펙트·이목 장치를 먼저 보여 주고, 고르면 그 분석이 그대로 스타일 입히기·자막에 들어가요
  const refPaint = () => { repaint('youtube', true); if (typeof view !== 'undefined' && view === 'ytRefAnalyze' && typeof render === 'function') render(); };
  const RA = { st: {}, det: {}, open: '', key: '', at: 0, timer: null };
  // 스타일 '더 보기' 를 연 채로 두기 (판이 다시 그려져도 닫히지 않게)
  document.addEventListener('toggle', e => { if (e.target && e.target.matches && e.target.matches('[data-ya-lookmore]')) RA.more = e.target.open; }, true);
  const RK = { hook: '후크', cut: '컷', zoom: '줌', slow: '슬로우', text: '자막', effect: '이펙트', reveal: '반전', loop: '루프' };
  function refPoll(ch, ids) {
    if (!ids.length || !(runnerApi >= 17)) return;
    const key = ch + ':' + ids.join(',');
    if (RA.key === key && Date.now() - RA.at < 4000) return;
    if (RA.key.split(':')[0] !== ch) { RA.st = {}; RA.det = {}; }
    RA.key = key; RA.at = Date.now();
    runnerFetch(`/ref/status?channel=${encodeURIComponent(ch)}&ids=${ids.join(',')}`).then(d => {
      const refs = d.refs || {}, before = JSON.stringify(RA.st);
      for (const [id, s] of Object.entries(refs)) { if (RA.st[id] && /^(running|queued)$/.test(RA.st[id].status) && s.status === 'done') { delete RA.det[id]; RA.open = id; } RA.st[id] = s; }
      clearTimeout(RA.timer); if (Object.values(refs).some(x => x.status === 'running' || x.status === 'queued')) RA.timer = setTimeout(() => { RA.at = 0; refPaint(); }, 5000);
      if (JSON.stringify(RA.st) !== before) refPaint();
    }).catch(() => {});
  }
  // 고른 레퍼런스의 바탕 틀·이름: 스타일을 입히기 전엔 ep.refStyle 이 없으니 실행기 분석(/ref/status)에서 읽어요
  function refInfo(ep) {
    if (!isRef(ep.look)) return null;
    if (ep.refStyle) return ep.refStyle;
    const id = ep.look.slice(4), s = RA.st[id] || {};
    if (!RA.st[id]) refPoll(ep.channel, [id]);
    return s.status === 'done' && s.base ? { base: s.base, name: s.name } : null;
  }
  function refDetail(ch, id) {
    if (RA.det[id] === 0) return; RA.det[id] = 0;
    runnerFetch(`/ref/${id}?channel=${encodeURIComponent(ch)}`).then(d => { RA.det[id] = d.analysis; refPaint(); }).catch(e => { RA.det[id] = { err: e.message }; refPaint(); });
  }
  const refImg = (id, p, w = 72) => p ? `<img src="${RUNNER}/ref/${id}/file?path=${encodeURIComponent(p)}" alt="" loading="lazy" style="width:${w}px;aspect-ratio:9/16;object-fit:cover;border-radius:6px;border:1px solid var(--line);flex:none">` : '';
  function refStart(id, ch, btn) {
    if (btn) btn.disabled = true;
    return runnerFetch('/ref/analyze', { id, channel: ch }).then(d => { RA.st[id] = { status: d.status || 'running', stage: d.status === 'queued' ? '차례를 기다려요' : '시작' }; RA.at = 0; refPaint(); }).catch(e => { if (btn) btn.disabled = false; toast('분석을 시작하지 못했어요: ' + e.message); throw e; });
  }
  function refPanel(id, ch, pick, standalone) {
    const a = RA.det[id];
    if (a === undefined || a === 0) { refDetail(ch, id); return '<p class="small" style="margin-top:12px">분석 불러오는 중…</p>'; }
    if (a.err) return `<p class="pl-error" style="margin-top:12px">분석을 못 불러왔어요: ${esc(a.err)}</p>`;
    const li = xs => `<ul style="margin:6px 0 0 18px;padding:0;display:grid;gap:3px">${(xs || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const sec = (h, body) => `<div style="margin-top:16px"><div style="font-weight:700;font-size:14px">${h}</div>${body}</div>`;
    const sw = c => `<span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:#${esc(c)};vertical-align:-2px;border:1px solid var(--line)"></span>`;
    const pos = t => Math.max(0, Math.min(100, t / (a.dur || 1) * 100)).toFixed(2);
    const bar = `<div style="position:relative;height:22px;border-radius:6px;background:var(--line);margin:8px 0 4px;overflow:hidden"><i style="position:absolute;left:0;top:0;bottom:0;width:${pos(a.hook.t[1] || 0)}%;background:#${esc(a.style.yellow)}33"></i>${(a.cuts.times || []).map(t => `<i title="컷 ${t}초" style="position:absolute;left:${pos(t)}%;top:0;bottom:0;width:2px;background:rgba(255,255,255,.75)"></i>`).join('')}${a.timeline.map(e => `<i title="${esc(e.t + '초 · ' + e.what)}" style="position:absolute;left:calc(${pos(e.t)}% - 5px);top:6px;width:10px;height:10px;border-radius:50%;background:#${esc(a.style.red)};border:1px solid #000"></i>`).join('')}</div><div class="small">노란 칸 = 첫 후크 · 흰 줄 = 컷 · 빨간 점 = 이목을 끄는 순간 (0초 ~ ${a.dur}초)</div>`;
    const rows = a.timeline.map(e => `<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)">${refImg(id, e.img, 54)}<div style="min-width:0"><div><b>${e.t}초</b> <span class="pl-tag" style="font-size:11px;border:1px solid var(--line);border-radius:99px;padding:0 7px">${esc(RK[e.kind] || e.kind)}</span> ${esc(e.what)}</div>${e.why ? `<div class="small">왜 눈이 가나: ${esc(e.why)}</div>` : ''}</div></div>`).join('');
    return `<div style="margin-top:14px;border:1px solid var(--line);border-radius:12px;padding:16px">
<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><b style="font-size:16px">${esc(a.name)} · 레퍼런스 분석</b><span class="small">강조색 ${sw(a.style.yellow)} ${sw(a.style.red)} · 화면 틀 ${esc((YT_AI_LOOKS.find(l => l.id === a.style.lay) || { name: { 'yt-mat': '매트 룩', mat: '매트', full: '꽉 찬 화면', post: '게시물' }[a.style.lay] || a.style.lay }).name)} <button type="button" class="pl-link" ${standalone ? 'data-ra-open' : 'data-ya-refopen'}="${esc(id)}">닫기</button></span></div>
<p style="margin:6px 0 0">${esc(a.summary)}</p>
${sec(`① 첫 후크 (${a.hook.t[0]}~${a.hook.t[1]}초)`, `<div style="display:flex;gap:12px;margin-top:8px;align-items:flex-start">${refImg(id, a.hook.img, 90)}<div><div>${esc(a.hook.what)}</div><div class="small" style="margin-top:4px">왜 멈추나: ${esc(a.hook.why)}</div></div></div>`)}
${sec('② 편집 (컷 리듬)', `<div style="margin-top:6px">컷 <b>${a.cuts.count}개</b> · 평균 <b>${a.cuts.avg}초</b> · 길이 ${a.dur}초</div>${bar}<div style="margin-top:4px">${esc(a.rhythm)}</div>`)}
${sec(`③ 이목을 끄는 순간 ${a.timeline.length}개`, `<div style="margin-top:6px">${rows}</div>`)}
${sec('④ 강조 (글자·자막)', li(a.emphasis))}
${sec('⑤ 이펙트', li(a.effects))}
${sec('⑥ 따라할 이목 장치', li(a.attention))}
${sec('⑦ 우리 쇼츠에 이렇게 적용해요', li(a.apply) + '<p class="small" style="margin-top:6px">이 스타일로 정하면 ①~⑦ 이 그대로 스타일 입히기(위 제목·이펙트)와 자막 규칙에 들어가요.</p>')}
<div style="margin-top:14px">${standalone ? '<p class="small">작업판의 <b>편집 / 쇼츠 스타일 선택</b>에서 이 레퍼런스를 고르면 위 분석이 그대로 적용돼요.</p>' : pick !== 'ref-' + id ? `<button type="button" class="btn primary" data-ya-lookpick="ref-${esc(id)}">이 레퍼런스 스타일 고르기</button>` : '<p class="small"><b>골랐어요.</b> 위의 "이 스타일로 정하기"를 누르면 적용돼요.</p>'}</div></div>`;
  }
  // 1차 컷 실시간 보기: 실행기가 쓰는 편집/AI컷_진행.json 을 돌고 있는 동안 몇 초마다 받아요
  const CP = {};
  function ytCutProg(ep, live) {
    const c = CP[ep.ep] || (CP[ep.ep] = { at: 0, d: null, busy: false });
    if (!c.busy && (c.at === 0 || (live && Date.now() - c.at > (c.d && c.d.live ? 900 : 2500)))) {
      c.busy = true; c.at = Date.now();
      fetch(`${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent('편집/AI컷_진행.json')}&_=${Date.now()}`).then(r => r.ok ? r.json() : null)
        .then(d => { c.busy = false; if (d && (!c.d || d.t !== c.d.t)) { c.d = d; repaint('youtube'); } }).catch(() => { c.busy = false; });
      if (live) setTimeout(() => { if (ep.running === 'aicut') repaint('youtube'); }, c.d && c.d.live ? 1000 : 3000);
    }
    return c.d;
  }
  function ytCutLive(ep, live) {
    const d = ytCutProg(ep, live); if (!d) return live ? '<p class="small">실시간 보기 준비 중…</p>' : '';
    const img = r => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(r)}&v=${d.t}`;
    const ST = [['scan', '전체 훑기'], ['pick', '장면 고르기'], ['fine', '0.2초로 자세히'], ['plan', '컷 계획'], ['render', '1차 컷 그리기'], ['done', '끝']];
    const cur = ST.findIndex(x => x[0] === d.stage), D = d.dur || 1, pct = x => (Math.max(0, Math.min(D, x)) / D * 100).toFixed(2);
    const fmt = x => Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0');
    const col = { intro: '#ff5a5a', outro: '#7b8cff', slow: '#ffd600' };
    const bar = `<div style="position:relative;height:26px;background:var(--line);border-radius:6px;overflow:hidden;margin:6px 0 2px" aria-label="원본 영상 전체에서 고른 곳">
      ${(d.picks || (d.window ? [d.window] : [])).map(w => `<div title="고른 장면 ${fmt(w[0])}-${fmt(w[1])}" style="position:absolute;top:0;bottom:0;left:${pct(w[0])}%;width:${Math.max(0.6, pct(w[1]) - pct(w[0]))}%;background:rgba(255,255,255,.18)"></div>`).join('')}
      ${(d.cuts || []).map((k, i) => `<div title="${i + 1}. ${esc(k.role)} ${fmt(k.a)}-${fmt(k.b)}${k.speed < 1 ? ' 슬로우 x' + k.speed : ''}" style="position:absolute;top:5px;bottom:5px;left:${pct(k.a)}%;width:${Math.max(0.5, pct(k.b) - pct(k.a))}%;background:${col[k.role] || (k.speed < 1 ? col.slow : '#5ad19a')};border-radius:2px"></div>`).join('')}
    </div><div class="small" style="display:flex;justify-content:space-between"><span>0:00</span><span>원본 ${fmt(D)}</span></div>`;
    const sh = (d.stage === 'pick' || !d.fine.length ? d.sheets : d.fine) || [];
    const shots = sh.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px;margin-top:8px">${sh.slice(0, 24).map(r => `<a href="${img(r)}" target="_blank" rel="noopener"><img src="${img(r)}" alt="" loading="lazy" style="width:100%;border-radius:4px;display:block"></a>`).join('')}</div><p class="small">${d.stage === 'pick' ? 'AI가 지금 보고 있는 전체 영상 장면 (2초 간격)' : 'AI가 자세히 보는 고른 장면 (0.2초 간격)'} · 누르면 크게</p>` : '';
    const cuts = d.cuts ? `<table style="width:100%;font-size:13px;border-collapse:collapse;margin-top:8px"><thead><tr><th style="text-align:left">#</th><th style="text-align:left">역할</th><th style="text-align:left">서사</th><th style="text-align:left">원본 구간</th><th style="text-align:left">속도</th><th style="text-align:left">메모</th></tr></thead><tbody>${d.cuts.map((k, i) => `<tr style="border-top:1px solid var(--line)"><td>${i + 1}</td><td><span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${col[k.role] || (k.speed < 1 ? col.slow : '#5ad19a')};margin-right:6px"></span>${esc(k.role)}</td><td>${esc([k.beat, k.tag].filter(Boolean).join(' · '))}</td><td>${fmt(k.a)}-${fmt(k.b)} (${(k.b - k.a).toFixed(1)}초)</td><td>${k.speed < 1 ? 'x' + k.speed : '보통'}</td><td>${esc(k.note || '')}</td></tr>`).join('')}</tbody></table>` : '';
    return `<details class="pl-peek" ${live ? 'open' : ''}><summary><b>컷 실시간 보기</b> · ${esc((ST[cur] || ST[0])[1])}${live ? ' 중' : ''}</summary>${ytLiveFrame(ep, d, live)}${ytThinkFeed(ep, 'aicut', live)}
      <ol style="display:flex;flex-wrap:wrap;gap:6px;list-style:none;padding:0;margin:8px 0">${ST.map((x, i) => `<li class="pl-chip ${i === cur ? 'on' : ''}" style="opacity:${i <= cur ? 1 : .45}">${i < cur ? '✓ ' : ''}${x[1]}</li>`).join('')}</ol>
      ${d.story ? `<p class="small"><b>편집 뇌:</b> ${esc(d.story.engineName || d.story.engine || '')} · 질문 "${esc(d.story.question || '')}"${d.story.punch ? ` · 결 "${esc(d.story.punch)}"` : ''}</p>` : d.why ? `<p class="small"><b>고른 이유:</b> ${esc(d.why)}</p>` : ''}${bar}${cuts}${d.stage === 'done' ? '' : shots}</details>`;
  }
  // 모든 AI 단계 실시간 보기: 편집/진행_<단계>.json + 로그 끝 몇 줄을 돌고 있는 동안 몇 초마다 받아요
  const LP = {};
  function ytLiveGet(ep, rel, live, kind) {
    const k = ep.ep + '|' + rel, c = LP[k] || (LP[k] = { at: 0, d: null, busy: false });
    if (!c.busy && (c.at === 0 || (live && Date.now() - c.at > (c.d && c.d.live ? 900 : 2500)))) {
      c.busy = true; c.at = Date.now();
      fetch(`${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(rel)}&_=${Date.now()}`).then(r => r.ok ? (kind === 'text' ? r.text() : r.json()) : null)
        .then(d => { c.busy = false; const same = JSON.stringify(d) === JSON.stringify(c.d); c.d = d; if (!same) repaint('youtube'); }).catch(() => { c.busy = false; });
      if (live) setTimeout(() => { if (ep.running) repaint('youtube'); }, c.d && c.d.live ? 1000 : 3000);
    }
    return c.d;
  }
  // 지금 그리고 있는 영상 화면 (실행기가 만드는 중인 프레임을 계속 덮어써요)
  function ytLiveFrame(ep, d, live) {
    if (!d || !d.live || !live) return '';
    const u = `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(d.live.path)}&v=${d.t}`;
    return `<div style="display:flex;gap:14px;align-items:flex-start;margin:8px 0;flex-wrap:wrap"><img src="${u}" alt="지금 만들어지고 있는 화면" style="width:220px;aspect-ratio:9/16;object-fit:contain;background:#000;border-radius:10px;display:block">
      <div style="flex:1;min-width:180px"><p style="margin:0 0 6px"><b>지금 만들어지는 화면</b> · ${esc(d.live.label || '')}</p><div style="height:10px;background:var(--line);border-radius:5px;overflow:hidden"><div style="height:100%;width:${+d.live.pct || 0}%;background:#ff5a5a"></div></div>
      <p class="small" style="margin-top:6px">${+d.live.pct || 0}% · 영상의 앞에서부터 한 장면씩 그려지는 걸 1초마다 보여 줘요.</p></div></div>`;
  }
  // AI가 지금 하는 일: 어떤 장면 시트를 보는지, 무엇을 검색하는지, 뭐라고 생각·쓰는지 (편집/진행_claude.json)
  function ytThinkFeed(ep, id, live) {
    if (!live || runnerApi < 23) return '';
    const d = ytLiveGet(ep, '편집/진행_claude.json', live); if (!d || d.step !== id || (d.ended && Date.now() - d.ended > 15000 && ep.running !== id)) return '';
    const img = r => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(r)}`;
    const IC = { read: '📖 보는 중', search: '🔎 검색', fetch: '🌐 읽는 중', write: '✍️ 파일 쓰기', skill: '📘 스킬 읽기', think: '🤔 생각', text: '💬 ' + (d.engine || 'AI'), tool: '🛠', retry: '↩️', bad: '⚠️', ok: '✅' };
    const ago = t => { const x = Math.max(0, Math.round((Date.now() - t) / 1000)); return x < 60 ? x + '초 전' : Math.floor(x / 60) + '분 전'; };
    const ev = (d.events || []).slice(-14);
    const el = Math.round(((d.ended || Date.now()) - d.started) / 1000);
    return `<section style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:8px 0">
      <p style="margin:0 0 6px"><b>${esc(d.engine || 'AI')}가 지금 하는 일</b> <span class="small">· ${d.ended ? '끝남' : '진행 중'} · ${Math.floor(el / 60)}분 ${el % 60}초째</span></p>
      ${d.ask ? `<p class="small" style="margin:0 0 8px">시킨 일: ${esc(d.ask)}</p>` : ''}
      ${ev.length ? `<ol style="list-style:none;padding:0;margin:0;display:grid;gap:6px">${ev.map((e, k) => `<li style="display:flex;gap:10px;align-items:flex-start;${k === ev.length - 1 && !d.ended ? 'background:rgba(255,90,90,.08);border-radius:6px;padding:4px' : ''}">
        <span class="small" style="white-space:nowrap;min-width:76px">${IC[e.kind] || e.kind}</span>
        <span style="flex:1;min-width:0;font-size:13px;white-space:pre-wrap;word-break:break-word">${esc(e.kind === 'read' ? e.text.split('/').pop() : e.text)}${e.kind === 'read' && /\.(jpg|png)$/i.test(e.file || '') ? `<br><a href="${img(e.file)}" target="_blank" rel="noopener"><img src="${img(e.file)}" alt="" loading="lazy" style="max-width:100%;width:420px;border-radius:6px;margin-top:4px"></a>` : ''}</span>
        <span class="small" style="white-space:nowrap">${ago(e.at)}</span></li>`).join('')}</ol>` : '<p class="small">AI를 켜는 중…</p>'}
    </section>`;
  }
  function ytStepLive(ep, id, live) {
    const d = ytLiveGet(ep, `편집/진행_${id}.json`, live), lg = live ? ytLiveGet(ep, `로그/${id}.log`, live, 'text') : null;
    if (!d) return live ? '<p class="small">실시간 보기 준비 중…</p>' : '';
    const img = r => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(r)}&v=${d.t}`;
    const cur = d.stages.findIndex(x => x[0] === d.stage), clean = t => esc(String(t || '').replace(/\[\[|\]\]/g, ''));
    const tail = lg ? String(lg).trim().split('\n').slice(-6).map(l => esc(l)).join('\n') : '';
    return `<details class="pl-peek" ${live ? 'open' : ''}><summary><b>실시간 보기</b> · ${esc((d.stages[cur] || d.stages[0])[1])}${live && d.stage !== 'done' ? ' 중' : ''}</summary>${ytLiveFrame(ep, d, live)}${ytThinkFeed(ep, id, live)}
      <ol style="display:flex;flex-wrap:wrap;gap:6px;list-style:none;padding:0;margin:8px 0">${d.stages.map((x, i) => `<li class="pl-chip ${i === cur ? 'on' : ''}" style="opacity:${i <= cur ? 1 : .45}">${i < cur || d.stage === 'done' ? '✓ ' : ''}${esc(x[1])}</li>`).join('')}</ol>
      ${d.info.length ? `<dl style="display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:6px 0;font-size:14px">${d.info.map(([k, v]) => `<dt class="small" style="margin:0">${esc(k)}</dt><dd style="margin:0">${clean(v)}</dd>`).join('')}</dl>` : ''}
      ${d.images.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(${id === 'aithumb' ? 320 : 120}px,1fr));gap:8px;margin:8px 0">${d.images.map(m => `<figure style="margin:0"><a href="${img(m.path)}" target="_blank" rel="noopener"><img src="${img(m.path)}" alt="" loading="lazy" style="width:100%;border-radius:6px;display:block"></a><figcaption class="small">${esc(m.cap || '')}</figcaption></figure>`).join('')}</div>` : ''}
      ${d.rows ? `<div style="max-height:260px;overflow:auto"><table style="width:100%;font-size:13px;border-collapse:collapse"><thead><tr>${d.rows.head.map(h => `<th style="text-align:left;position:sticky;top:0;background:var(--card)">${esc(h)}</th>`).join('')}</tr></thead><tbody>${d.rows.rows.map(r => `<tr style="border-top:1px solid var(--line)">${r.map((c, i) => `<td style="padding:3px 8px 3px 0;${i === 0 ? 'white-space:nowrap' : ''}">${clean(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      ${tail ? `<pre class="small" style="white-space:pre-wrap;margin:8px 0 0;opacity:.85">${tail}</pre>` : ''}</details>`;
  }
  window.ytRefA = { RA, RK, poll: refPoll, panel: refPanel, start: refStart, img: refImg };
  // ===== 인트로·아웃트로 미리보기: 실행기 aibrand 와 같은 자리·크기·색 (1080x1920 기준, 채널 테이프 스타일이면 강조어 뒤 빨간 테이프) =====
  const BR_STYLES = [
    { id: 'documentary', name: '다큐형', desc: '제안 시안 · 경기 장면을 크게, 왼쪽 제목과 작은 채널 서명', sample: '이 기술,', accent: '나도 써먹을까?' },
    { id: 'analysis', name: '분석형', desc: '상단 분석 노트와 빨간 선 · 본편 경기 프레임 유지', sample: '어디서 갈렸을까?', accent: '포인트 하나' },
    { id: 'impact', name: '임팩트형', desc: '중앙의 큰 질문 · 빨간 핵심 문구', sample: '방금 봤어?', accent: '이 한 동작' },
    { id: 'legacy', name: '기존 테이프형', desc: '현재 채널 디자인 · 강조 테이프와 로고', sample: '결정적 순간', accent: '다시 보기' }
  ];
  const BR_REPLAY = { id: 'replay', name: '훈련 리플레이형', desc: '첫 장면을 다시 보여주며 훈련 한마디로 마무리', sample: '그 한 발부터', accent: '오늘 내 드릴 숙제' };
  const isReplayOutro = () => false;   // 틀 고정 (api 100): 아웃트로는 늘 흐린 멈춤 장면 + 로고·이름판
  // 시리즈 인트로 (실행기 api 64): 인트로에서만 골라요. 기획 = ~/Desktop/유투브/시리즈_기획.md
  const SER_STYLES = [
    { id: 'breakdown', tag: 'BREAKDOWN', icon: '🔍', name: '기술분석', color: '#D3242E', ink: '#F1EBDD', desc: '흑백 격자 필름룸 · 빨간 꼬리표 · 기술이 왜 통하는지', l1: '15살이 성인을', l2: '이 각도로 넘긴다' },
    { id: 'noway', tag: 'NO WAY', icon: '🔥', name: '흥미', color: '#FFD600', ink: '#000', desc: '흰 섬광 · 노란 도장 쾅 + 흔들림 · 말도 안 되는 장면', l1: '체급이 2배인데', l2: '그냥 들어 버림' },
    { id: 'reacts', tag: '9-TO-5 REACTS', icon: '😂', name: '코믹', color: '#2F6BFF', ink: '#fff', desc: '파란 꼬리표 · 캐릭터가 올라와 말풍선 · 아재 리액션', l1: '관장님: 가볍게 하자', l2: '이거 완전 나잖아' }
  ];
  const serOf = id => SER_STYLES.find(x => x.id === id) || null;
  function ytSeriesPick(ep, d, disabled) {
    const cur = serOf(d.styles.intro), ready = runnerApi >= 64;
    return `<fieldset style="border:1px solid var(--line);border-radius:12px;padding:12px;margin:14px 0"><legend style="font-weight:800;padding:0 6px">시리즈 인트로 <span class="small">— 고르면 이 영상이 그 시리즈 몇 화가 돼요</span></legend>
      ${!ready ? '<p class="pl-error">시리즈 인트로를 영상에 넣으려면 상단 ‘실행기 업데이트’를 먼저 눌러 주세요.</p>' : ''}
      <div role="radiogroup" aria-label="시리즈 인트로" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">${SER_STYLES.map(o => {
        const on = d.styles.intro === o.id, cq = '';
        const art = o.id === 'breakdown'
          ? `<div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,#ffffff10 0 1px,transparent 1px 12px),repeating-linear-gradient(90deg,#ffffff10 0 1px,transparent 1px 12px),linear-gradient(#000c 0 42%,#2a2d31 42%);filter:grayscale(1)"></div>
             <div style="position:relative;display:inline-block;background:${o.color};color:${o.ink};font-size:10px;padding:2px 5px">${o.tag} #2</div><div style="position:relative;font-size:13px;margin-top:6px">${o.l1}</div><div style="position:relative;font-size:16px;color:${o.color}">${o.l2}</div>`
          : o.id === 'noway'
          ? `<div style="position:absolute;inset:0;background:linear-gradient(155deg,#5a4a2a,#1a1410 60%,#3a2a1a)"></div><div style="position:relative;text-align:center;margin-top:4px"><span style="display:inline-block;background:${o.color};color:#000;font-size:15px;padding:3px 8px;transform:rotate(-5deg)">${o.tag} #3</span><div style="font-size:12px;margin-top:10px">${o.l1}</div><div style="font-size:17px;color:${o.color};-webkit-text-stroke:.6px #000">${o.l2}</div></div>`
          : `<div style="position:absolute;inset:0;background:linear-gradient(155deg,#2d3b55,#121722 65%)"></div><div style="position:relative;display:inline-block;background:${o.color};color:#fff;font-size:9px;padding:2px 5px">${o.tag} #1</div><div style="position:relative;font-size:11px;margin-top:5px">${o.l1}</div>
             <div style="position:absolute;right:8px;top:52%;background:#fff;color:#000;font-size:10px;padding:3px 6px;transform:rotate(2deg)">${o.l2}</div>${ep && ep.brandLook && ep.brandLook.logo ? `<img alt="" src="${RUNNER}/brand?ep=${encodeURIComponent(ep.ep)}&k=logo" style="position:absolute;left:-6px;bottom:-10px;width:56%;border-radius:50%">` : '<div style="position:absolute;left:-6px;bottom:-10px;width:52%;aspect-ratio:1;border-radius:50%;background:#e8282e"></div>'}`;
        return `<label style="position:relative;cursor:pointer;padding:10px;border:2px solid ${on ? o.color : 'var(--line)'};border-radius:12px;background:var(--panel,#17191e);display:flex;flex-direction:column;gap:8px">
          <div aria-hidden="true" style="aspect-ratio:9/10;border-radius:6px;position:relative;overflow:hidden;padding:12px;color:#fff;font-weight:800">${art}</div>
          <span><input type="radio" name="plBrandStyle_intro" data-pl-brstyle="intro" value="${o.id}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}> <b>${o.icon} ${o.tag}</b> <span class="small">${o.name}</span></span><span class="small">${o.desc}</span></label>`;
      }).join('')}</div>
      ${cur ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px"><label>${cur.icon} ${cur.tag} 몇 화? <input class="pl-input" data-pl-br="sno" type="number" min="1" max="999" inputmode="numeric" placeholder="비우면 번호 없이" value="${esc(d.sno || '')}" style="width:130px" ${disabled ? 'disabled' : ''}></label>
        <button type="button" class="btn ghost" data-pl-brstyle-clear ${disabled ? 'disabled' : ''}>시리즈 아님 (일반 인트로로)</button></div>` : '<p class="small" style="margin:8px 0 0">시리즈가 아니면 고르지 말고 아래 일반 인트로 스타일을 쓰세요.</p>'}</fieldset>`;
  }
  // 인트로·아웃트로 틀은 하나로 고정 (만두귀 김대리 쇼츠 byA3wBmdw7I 그대로, 실행기 api 100). 바꾸는 건 색·글꼴·멘트(아래 칸)만
  const BR_TAPES = [['D3242E', '빨강'], ['2ED47A', '아시아 초록'], ['2F6BFF', '파랑'], ['FFC400', '노랑'], ['19A36B', '초록'], ['111111', '검정']];
  const BR_TEXTS = [['F1EBDD', '크림'], ['FFFFFF', '흰색'], ['FFD600', '노랑'], ['111111', '검정']];
  const BR_FONTS = [['sd', '산돌고딕 (기본)', "'Apple SD Gothic Neo'", 800], ['dohyeon', '배민 도현', "'BM Dohyeon','BM DoHyeon OTF'", 400], ['nanum', '나눔고딕 ExtraBold', "'NanumGothic','Nanum Gothic'", 800], ['gmarket', 'G마켓 산스', "'Gmarket Sans TTF','GmarketSans'", 700]];
  const brFontCss = id => { const f = BR_FONTS.find(x => x[0] === id) || BR_FONTS[0]; return `font-family:${f[2]},'Apple SD Gothic Neo',sans-serif;font-weight:${f[3]};`; };
  // 인트로 스타일 (실행기 api 178 INTRO_STYLES 와 같은 id). scenes = 장면 막대 이름, fit = 어울리는 영상, vt = 이 영상 종류면 추천, art = 카드 그림
  const IS_BOX = (x, y, w, h, c, t = '', e = '') => `<span style="position:absolute;left:${x}%;top:${y}%;width:${w}%;height:${h}%;background:${c};display:grid;place-items:center;${e}">${t}</span>`;
  const IS_PIC = 'linear-gradient(160deg,#6b7486,#2c313c 70%)', IS_T = (y, t, z = 13, c = '#fff', e = '') => `<span style="position:absolute;left:0;right:0;top:${y}%;text-align:center;font-size:${z}px;line-height:1.1;color:${c};${e}">${t}</span>`;
  const INTRO_ST = [
    { id: '', name: '기본', kind: '공통', fit: '지금까지 쓰던 방식 그대로', scenes: [], art: IS_BOX(0, 0, 100, 100, IS_PIC) + IS_T(24, '첫 줄', 11) + `<span style="position:absolute;left:14%;right:14%;top:36%;background:#D3242E;color:#fff;text-align:center;font-size:14px">둘째 줄</span>` },
    { id: 'pick3', name: '셋 중 1위는?', kind: 'TOP 5', fit: '순위 · 모음 영상', vt: ['top5'], two: 0, l1: ['고르게 하는 질문', '셋 중 1위는?'], scenes: ['A 장면', 'B 장면', 'C 장면'], art: IS_T(4, '1위는?', 14, '#FFD54F') + ['#4FC3F7', '#FF8A65', '#FFD54F'].map((c, i) => IS_BOX(0, 18 + i * 27, 100, 25, IS_PIC) + IS_BOX(5, 21 + i * 27, 17, 12, c, 'ABC'[i], 'color:#111;font-size:11px')).join('') },
    { id: 'quiz', name: '맞혀 보세요', kind: '하이라이트', fit: '한 판 공방 · 승부가 갈리는 순간', vt: ['highlight'], two: 1, l1: ['질문', '넘어갔을까?'], l2: ['보기 두 개 · / 로 나눠요', '넘어갔다 / 막았다'], scenes: ['결과 나오기 직전 장면'], art: IS_BOX(0, 0, 100, 100, '#0F1A3A') + IS_T(8, '넘어갔을까?', 13) + IS_BOX(5, 20, 60, 2, '#FF4438') + IS_BOX(0, 25, 100, 42, IS_PIC) + IS_BOX(5, 72, 43, 13, '#FF4438', '예', 'color:#fff;font-size:11px') + IS_BOX(52, 72, 43, 13, '#2979FF', '아니오', 'color:#fff;font-size:11px') },
    { id: 'rewind', name: '되감기', kind: '간단 정보', fit: '결정적 순간의 이유를 되감아 보여줘요', vt: ['info'], two: 1, l1: ['결과 순간 한마디', '쾅'], l2: ['되감은 뒤 한마디', '여기서 이미 끝났다'], scenes: ['결과 순간', '시작된 순간'], art: IS_BOX(0, 0, 100, 100, 'repeating-linear-gradient(0deg,#0006 0 2px,transparent 2px 5px),linear-gradient(160deg,#777,#2b2b2b)') + IS_T(10, '쾅', 34, '#FF4438', '-webkit-text-stroke:1px #000') + IS_T(48, '◀◀ 되감기', 13) },
    { id: 'beats', name: '큰 글자 세 박자', kind: '분석', fit: '기술 동작 세 단계', vt: ['analysis'], two: 0, l1: ['동작 낱말 세 개 · / 로 나눠요', '잡고 / 들고 / 꽂는다'], scenes: ['첫째 낱말', '둘째 낱말', '셋째 낱말'], art: IS_BOX(0, 0, 100, 100, IS_PIC) + IS_T(16, '잡고', 24) + IS_T(40, '들고', 24) + IS_T(64, '꽂는다', 24, '#FFD54F') },
    { id: 'boss', name: '부장님 알림', kind: '공통', fit: '어떤 영상에나 · 만두귀 김대리 캐릭터로 시작', two: 0, l1: ['부장님이 보낸 알림', '김대리, 이기면 퇴근해'], scenes: ['움직이기 시작하는 장면'], art: IS_BOX(0, 0, 100, 100, '#1B2A52') + IS_T(5, '17:59', 18) + IS_BOX(0, 24, 100, 76, IS_PIC) + `<span style="position:absolute;left:5%;right:5%;top:18%;background:#F4F4F6;color:#111;border-radius:5px;padding:4px 5px;font-size:9px;line-height:1.3">부장님<br><b>이기면 퇴근해</b></span>` },
    { id: 'twist', name: '평범한 얼굴의 반전', kind: '인물 소개', fit: '알고 보니 고수', vt: ['profile'], two: 1, l1: ['평범해 보이는 모습', '이 산타 할아버지'], l2: ['정체 한마디 · 확인된 사실만', '세계챔피언'], scenes: ['평범한 얼굴', '기술 거는 장면'], art: IS_BOX(0, 0, 100, 48, 'linear-gradient(160deg,#9aa7b5,#56606e)') + IS_T(8, '이 아저씨', 13) + IS_BOX(0, 50, 100, 50, IS_PIC) + `<span style="position:absolute;left:10%;right:10%;top:62%;background:#FFD54F;color:#111;text-align:center;font-size:14px;padding:2px 0">챔피언</span>` },
    { id: 'versus', name: '맞대결', kind: '하이라이트', fit: '체급 · 실력 차이가 큰 대결', two: 1, l1: ['누구와 누구 · 차이', 'UFC 선수랑'], l2: ['이어지는 질문', '레슬링하면?'], scenes: ['두 사람 얼굴', '맞붙은 장면'], art: IS_BOX(0, 0, 100, 100, '#0B0B0D') + IS_T(8, 'UFC 선수랑', 13) + IS_BOX(0, 24, 49, 48, 'linear-gradient(160deg,#7d8797,#343a46)') + IS_BOX(51, 24, 49, 48, 'linear-gradient(200deg,#8a6d63,#3a2f2c)') + `<span style="position:absolute;left:8%;right:8%;top:78%;background:#FFD54F;color:#111;text-align:center;font-size:12px;padding:2px 0">레슬링하면?</span>` },
    { id: 'quote', name: '한마디 먼저', kind: '토크', fit: '제일 센 말 한마디를 진짜 목소리로 먼저', talk: 1, two: 1, l1: ['센 말 첫 줄', '진짜 제일'], l2: ['센 말 둘째 줄 · 정답은 … 로 끊어요', '무서운 사람은…'], scenes: ['말하는 얼굴'], art: IS_BOX(0, 0, 100, 100, IS_PIC) + IS_BOX(0, 60, 100, 40, '#000a') + `<span style="position:absolute;left:8%;top:60%;font-size:24px;line-height:1;color:#FFD54F">“</span>` + IS_T(70, '진짜 제일', 13) + IS_T(83, '무서운 사람은…', 14, '#FFD54F') },
    { id: 'chat', name: '질문 톡', kind: '토크', fit: '질문이 톡으로 오고, 답 쓰는 중 ···', talk: 1, two: 0, l1: ['영상에서 오간 질문', '제일 무서운 사람 누구예요?'], scenes: ['답하기 직전 얼굴'], art: IS_BOX(0, 0, 100, 100, IS_PIC) + `<span style="position:absolute;left:6%;top:56%;background:#fff;color:#111;border-radius:7px;padding:5px 6px;font-size:10px">제일 무서운 사람?</span><span style="position:absolute;right:6%;top:75%;background:#FEE500;color:#222;border-radius:7px;padding:3px 9px;font-size:12px">···</span>` },
  ];
  // 아웃트로 스타일 (실행기 api 189 OUTRO_STYLES 와 같은 id). '' = 전과 같아요 (글을 적었을 때만 채널 카드)
  const OUTRO_ST = [
    { id: '', name: '없음', fit: '본편 끝 그대로. 아래 칸에 글을 쓰면 채널 카드가 붙어요', art: IS_BOX(0, 0, 100, 100, IS_PIC) + IS_T(44, '본편 끝', 13) },
    { id: 'card', name: '채널 카드', fit: '두 줄 + 내 캐릭터 + 구독 줄', art: IS_BOX(0, 0, 100, 100, '#1b1b1f') + IS_T(12, '두 줄 멘트', 12) + `<span style="position:absolute;left:31%;top:32%;width:38%;aspect-ratio:1;border-radius:50%;background:#D3242E"></span>` + IS_T(76, '구독하면…', 11, '#fff') },
    { id: 'comment', name: '댓글로 물어보기', fit: '마지막 얼굴 위 질문 + 댓글 쓰는 칸', talk: 1, two: 0, l1: ['댓글로 답할 질문', '여러분은 누가 제일 무서워요?'], art: IS_BOX(0, 0, 100, 100, IS_PIC) + IS_T(54, '누가 제일 무서워요?', 11) + IS_BOX(0, 69, 100, 31, '#181818') + IS_BOX(7, 77, 15, 11, '#D3242E', '', 'border-radius:50%') + IS_BOX(27, 77, 66, 12, '#333', '저는요…', 'border-radius:9px;color:#fff;font-size:10px') },
    { id: 'recall', name: '한마디 더', fit: '검은 화면에 한 줄씩, 마지막 한 방', talk: 1, two: 1, l1: ['첫 줄', '그래서 제일'], l2: ['한 박자 뒤 둘째 줄', '무서운 사람은?'], art: IS_BOX(0, 0, 100, 100, '#000') + IS_T(38, '그래서 제일', 12) + IS_T(52, '무서운 사람은?', 14, '#FFD54F') },
  ];
  const outroStOk = ep => !!ep && runnerApi >= 189 && !!ep.brandLook?.introStyles;
  const outroStOf = ep => (outroStOk(ep) && OUTRO_ST.find(x => x.id === ytBrandDraft(ep).ost)) || OUTRO_ST[0];
  const outroMov = ep => ['comment', 'recall'].includes(outroStOf(ep).id);   // 실행기가 그려 주는 움직이는 미리보기를 쓰는 스타일
  const isCard = (o, on, tag, name, attr, ok, disabled) => `<label style="cursor:${ok ? 'pointer' : 'default'};padding:8px;border:2px solid ${on ? 'var(--pc,#e11d48)' : 'var(--line)'};border-radius:12px;display:flex;flex-direction:column;gap:6px;width:150px;max-width:100%;box-sizing:border-box;${ok ? '' : 'opacity:.55'}">
        <span aria-hidden="true" style="position:relative;display:block;aspect-ratio:9/12;border-radius:6px;overflow:hidden;background:#111;font-weight:800">${o.art}</span>
        ${tag ? `<span class="small" style="color:var(--pc,#e11d48);font-weight:800">${tag}</span>` : ''}<span><input type="radio" name="${name}" ${attr} value="${o.id}" ${on ? 'checked' : ''} ${disabled || !ok ? 'disabled' : ''}> <b>${o.name}</b></span><span class="small">${o.fit}</span></label>`;
  function ytOutroPick(ep, disabled) {
    if (!outroStOk(ep)) return '';
    const cur = outroStOf(ep), talk = ytIsTalk(ep), list = talk ? [...OUTRO_ST.filter(o => o.talk), ...OUTRO_ST.filter(o => !o.talk)] : OUTRO_ST;
    return `<section aria-label="아웃트로 스타일" style="margin-bottom:18px"><h3>아웃트로 스타일</h3><p class="small">마지막 3.2초예요. 글을 비우면 AI가 써요.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">${list.map(o => isCard(o, cur.id === o.id, talk && o.talk ? '토크용' : '', 'plOutroStyle', 'data-pl-outrostyle', true, disabled)).join('')}</div></section>`;
  }
  const introStOk = ep => !!ep && runnerApi >= 178 && !!ep.brandLook?.introStyles;
  const introStOf = ep => (introStOk(ep) && INTRO_ST.find(x => x.id === ytBrandDraft(ep).ist.id)) || INTRO_ST[0];
  function ytIntroPick(ep, disabled) {
    if (!ep || ep.channel === 'yt-asia' || ep.brandLook && ep.brandLook.introStyles === false) return '';
    // 이 영상 종류용 하나 + 공통. 나머지 종류는 접어 둬요 (2026-12-26 사용자: "공통용 하나, 하이라이트용 하나 이런 식으로")
    const cur = introStOf(ep), recs = INTRO_ST.filter(x => ytIsTalk(ep) ? x.talk && runnerApi >= 189 : (x.vt || []).includes(ep.vtype)), ok = introStOk(ep), base = ['boss', ''].map(id => INTRO_ST.find(x => x.id === id)), rest = INTRO_ST.filter(x => !recs.includes(x) && !base.includes(x) && (!x.talk || runnerApi >= 189));
    const talk = ytIsTalk(ep), none = { ...INTRO_ST[0], name: '없음', fit: '바로 본편부터. 아래 칸에 글을 쓰면 기본 모양으로 붙어요', art: IS_BOX(0, 0, 100, 100, IS_PIC) + IS_T(44, '바로 본편', 13) };
    const card = (o, tag) => isCard(talk && !o.id ? none : o, cur.id === o.id, tag ? o.kind + '용' : '', 'plIntroStyle', 'data-pl-introstyle', ok, disabled);
    const group = (t, list, tag) => `<div role="group" aria-label="${t}"><b style="display:block;margin-bottom:6px">${t}</b><div style="display:flex;gap:10px;flex-wrap:wrap">${list.map(o => card(o, tag)).join('')}</div></div>`;
    // 인트로 뒤 채널 로고 1.4초 (실행기 api 194). 새 영상은 빼기가 기본: 2~4초에 로고가 나오면 그때 많이 넘겨요
    const lg = ytBrandDraft(ep).logo ?? !!ep.introLogo, lch = (v, t) => `<button type="button" class="pl-chip ${lg === v ? 'on' : ''}" data-pl-intrologo="${v ? 1 : 0}" aria-pressed="${lg === v}"${disabled ? ' disabled' : ''}>${t}</button>`, logoBox = runnerApi >= 194 && !talk ? `<div role="group" aria-label="인트로 뒤 채널 로고" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0"><b>채널 로고 1.4초</b>${lch(false, '빼고 바로 본편')}${lch(true, '넣기')}</div>` : '';
    return `<section aria-label="인트로 스타일" style="margin-bottom:18px"><h3>인트로 스타일</h3>
      <p class="small">첫 2.2초예요. 이 영상 종류에 맞춘 것이나 공통을 고르세요. <b>인트로 → ${lg && !talk ? '채널 로고 → ' : ''}본편 처음부터</b> 순서로 붙어요.</p>
      ${!ok && runnerApi ? '<p class="pl-error">인트로 스타일을 고르려면 상단 ‘실행기 업데이트’를 먼저 눌러 주세요.</p>' : ''}
      ${logoBox}
      <div style="display:flex;gap:18px 28px;flex-wrap:wrap;margin-top:8px">${recs.length ? group(recs[0].kind + '용', recs) : ''}${group('공통', base)}</div>
      <details data-intro-more style="margin-top:12px" ${rest.includes(cur) ? 'open' : ''}><summary style="cursor:pointer">다른 종류용 인트로 ${rest.length}개</summary><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">${rest.map(o => card(o, 1)).join('')}</div></details></section>`;
  }
  // 인트로 스타일 미리보기: 실행기가 완성본과 같은 코드로 작은 영상을 그려 줘요. 입력이 잠깐 멈추면 다시 그리고, 늦게 온 옛 영상은 버려요
  const IPV = { t: 0, key: '', url: '' };
  function ytIntroPrev(box, ep) {
    const v = box.querySelector('[data-intropv]'), msg = box.querySelector('[data-intropv-msg]'); if (!v) return;
    const d = ytBrandDraft(ep), cut = (((ep.steps || []).find(x => x.id === 'aicut') || {}).outputs || []).find(o => o.path === '편집/AI1차컷.mp4') || {}, st = introStOf(ep);
    const label = () => box.querySelectorAll('[data-is-t]').forEach(r => { const i = +r.dataset.isT, my = d.ist.scenes[i]?.t, auto = IPV.info?.[ep.ep + st.id]; if (auto) { r.max = String(Math.max(0, Math.floor((auto.dur - 0.7) * 10) / 10)); r.value = String(my ?? auto.t[i] ?? 0); } const lab = box.querySelector(`[data-is-lab="${i}"]`); if (lab) lab.textContent = my == null ? (auto ? `${brTime(auto.t[i] ?? 0)} (자동)` : '자동') : brTime(my); });
    label();
    const q = new URLSearchParams({ ep: ep.ep, style: JSON.stringify(d.ist), look: JSON.stringify(d.look), l1: d.i1.trim(), l2: d.i2.trim() }).toString(), key = q + '|' + (cut.mtime || '') + '|' + ((BRJ[ep.ep] || {}).m || '');
    if (v.dataset.k === key) return; v.dataset.k = key; clearTimeout(IPV.t); if (msg) msg.textContent = '미리보기 그리는 중…';
    IPV.t = setTimeout(async () => {
      try {
        const r = await fetch(`${RUNNER}/intropv?${q}`); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || '');
        const info = JSON.parse(r.headers.get('X-Intro-Scenes') || 'null'), b = await r.blob(); if (v.dataset.k !== key || !v.isConnected) return;
        if (info) (IPV.info = IPV.info || {})[ep.ep + st.id] = info;
        if (IPV.url) URL.revokeObjectURL(IPV.url); IPV.url = URL.createObjectURL(b); v.src = IPV.url; v.play().catch(() => {}); label(); if (msg) msg.textContent = '실제 영상에 들어갈 모양 그대로예요.';
      } catch (e) { if (v.dataset.k !== key) return; v.dataset.k = ''; if (msg) msg.textContent = '미리보기를 못 그렸어요. ' + (e.message || '맥 실행기가 켜져 있는지 확인해 주세요.'); }
    }, 450);
  }
  const OPV = { t: 0, url: '', dur: {} };
  function ytOutroPrev(box, ep) {   // 아웃트로 스타일 미리보기: 인트로와 같은 방식 (실행기가 완성본과 같은 코드로 그려요)
    const v = box.querySelector('[data-outropv]'), msg = box.querySelector('[data-outropv-msg]'); if (!v) return;
    const d = ytBrandDraft(ep), cut = (((ep.steps || []).find(x => x.id === 'aicut') || {}).outputs || []).find(o => o.path === '편집/AI1차컷.mp4') || {}, r = box.querySelector('[data-os-t]'), lab = box.querySelector('[data-os-lab]');
    const label = () => { const max = OPV.dur[ep.ep]; if (r && max) { r.max = String(max); r.value = String(d.at.outro ?? max); } if (lab) lab.textContent = d.at.outro == null ? '맨 끝 (자동)' : brTime(d.at.outro); };
    label();
    const p = { ep: ep.ep, part: 'outro', style: JSON.stringify({ id: d.ost }), look: JSON.stringify(d.look), l1: d.o1.trim(), l2: d.o2.trim() }; if (d.at.outro != null) p.at = d.at.outro;
    const q = new URLSearchParams(p).toString(), key = q + '|' + (cut.mtime || '') + '|' + ((BRJ[ep.ep] || {}).m || '');
    if (v.dataset.k === key) return; v.dataset.k = key; clearTimeout(OPV.t); if (msg) msg.textContent = '미리보기 그리는 중…';
    OPV.t = setTimeout(async () => {
      try {
        const res = await fetch(`${RUNNER}/intropv?${q}`); if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '');
        const info = JSON.parse(res.headers.get('X-Intro-Scenes') || 'null'), b = await res.blob(); if (v.dataset.k !== key || !v.isConnected) return;
        if (info) OPV.dur[ep.ep] = Math.max(0, Math.floor((info.dur - 0.7) * 10) / 10);
        if (OPV.url) URL.revokeObjectURL(OPV.url); OPV.url = URL.createObjectURL(b); v.src = OPV.url; v.play().catch(() => {}); label(); if (msg) msg.textContent = '실제 영상에 들어갈 모양 그대로예요.';
      } catch (e) { if (v.dataset.k !== key) return; v.dataset.k = ''; if (msg) msg.textContent = '미리보기를 못 그렸어요. ' + (e.message || '맥 실행기가 켜져 있는지 확인해 주세요.'); }
    }, 450);
  }
  function ytBrandStyles(ep, disabled) {
    const d = ytBrandDraft(ep), L = ep?.brandLook || {}, ok = runnerApi >= 100, tape = d.look.tape || L.tape || 'D3242E', text = d.look.text || L.cream || 'F1EBDD';
    const chips = (k, list, cur) => `<div role="radiogroup" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${list.map(([v, n]) => `<label class="pl-chip ${cur === v ? 'on' : ''}" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center"><input type="radio" name="plBrLook_${k}" data-pl-brlook="${k}" value="${v}" ${cur === v ? 'checked' : ''} ${disabled ? 'disabled' : ''} style="position:absolute;opacity:0"><span aria-hidden="true" style="width:14px;height:14px;border-radius:3px;background:#${v};border:1px solid #fff5"></span>${n}</label>`).join('')}<label class="small" style="display:inline-flex;gap:6px;align-items:center">직접<input type="color" data-pl-brlook="${k}" value="#${cur}" ${disabled ? 'disabled' : ''} aria-label="${k === 'tape' ? '테이프' : '글자'} 색 직접 고르기"></label></div>`;
    return `${ytIntroPick(ep, disabled)}${ytOutroPick(ep, disabled)}<section aria-label="인트로·아웃트로 모양" style="margin-bottom:18px"><h3>색·글꼴</h3>
      <p class="small">${introStOf(ep).id ? '강조 색과 글꼴이에요. 색을 안 고르면 스타일 기본 색(노랑)을 써요.' : '<b>기본 인트로</b>: 경기 장면 위에 흰 줄과 테이프 줄. <b>아웃트로</b>: 흐린 장면 위에 두 줄, 로고·이름판, 테이프 구독 줄, 핸들.'} 멘트는 아래 칸에 써요.</p>
      ${!ok && runnerApi ? '<p class="pl-error">색·글꼴을 영상에 넣으려면 상단 ‘실행기 업데이트’를 먼저 눌러 주세요.</p>' : ''}
      <div style="display:grid;gap:10px;margin-top:8px">
        <div><b class="small" style="color:var(--text)">테이프 색</b>${chips('tape', BR_TAPES, tape)}</div>
        <div><b class="small" style="color:var(--text)">글자 색</b>${chips('text', BR_TEXTS, text)}</div>
        ${ep?.channel === 'yt-asia' ? `<div>인트로·아웃트로에도 자막 단계에서 적용한 글꼴을 사용해요. <b style="font-family:${capFam(ep.subsOpt?.capFont)}">${EN_FONTS[ep.subsOpt?.capFont]?.[0] || 'Helvetica Neue'}</b></div>` : `<div><b class="small" style="color:var(--text)">글꼴</b><div role="radiogroup" style="display:flex;gap:6px;flex-wrap:wrap">${BR_FONTS.map(([v, n]) => `<label class="pl-chip ${d.look.font === v ? 'on' : ''}" style="cursor:pointer;${brFontCss(v)}"><input type="radio" name="plBrLook_font" data-pl-brlook="font" value="${v}" ${d.look.font === v ? 'checked' : ''} ${disabled ? 'disabled' : ''} style="position:absolute;opacity:0">${n}</label>`).join('')}</div></div>`}
      </div></section>`;
  }
  const BRJ = {};

  // ===== 스타일 입히기 미리보기: 1차 컷 영상 위에 고른 스타일의 틀·위 제목 2줄(입력하는 대로)·예시 라벨·동그라미·SLOW·로고·출처 =====
  // 좌표는 실행기 ai.mjs 와 같아요 (1080x1920, mat: 경기 화면 y470~1440, 제목 y262·354 84px, 로고 1050,1424, 출처 y1466)
  const ST_LAY = { mat: { vy: 470, vh: 970, bg: '#0B0B0C' }, full: { vy: 0, vh: 1920, bg: '#000' }, neon: { vy: 240, vh: 1440, bg: '#000' }, rank: { vy: 430, vh: 608, bg: '#111' }, post: { vy: 540, vh: 800, bg: '#F3EAD6' },
    card: { vy: 320, vh: 1286, vx: 60, vw: 960, r: 128, bg: '#000' } };   // card = 💬 수다 리액션(yt-talk): 검은 바탕 + 둥근 영상 카드 (실행기 LAY.card)
  const lookLay = id => ({ 'yt-neon': 'neon', 'yt-why': 'full', 'yt-asia': 'full', 'yt-beast': 'full', 'yt-player': 'full', 'yt-queen': 'full', 'yt-girl': 'full', 'yt-replay': 'full', 'yt-wordpop': 'full', 'yt-top5': 'rank', 'yt-post': 'post', 'yt-talk': 'card', 'yt-replay-c': 'full', 'yt-breakdown-c': 'full', 'yt-wordpop-c': 'full', 'yt-top5-c': 'rank', 'yt-post-c': 'post' })[id] || 'mat';
  // 카드에서 골랐지만 아직 저장(/look) 안 한 스타일. 없으면 ''
  function ytPendLook(ep, idea) { idea = idea || (typeof runnerIdea === 'function' ? runnerIdea() : null); return ep && idea && ytPipe.look && ytPipe.lookIdea === idea.id && ytPipe.look !== ep.look ? ytPipe.look : ''; }
  // 미리보기·버튼은 고른 스타일 기준으로 보여요 (refStyle 은 예전 스타일 것이라 빼요)
  function ytEpPick(ep, idea) { const l = ytPendLook(ep, idea); return l ? { ...ep, look: l, refStyle: null } : ep; }
  // 김대리 제목판을 쓰는 영상이면 고른 디자인 id, 아니면 '' (실행기 render 의 studio 조건과 같아요)
  function ytKimOn(ep) {
    if (!ep || !['yt-wrestling', 'yt-wrestling-kr'].includes(ep.channel) || runnerApi < 167) return '';
    const base = /^ref-/.test(ep.look || '') ? (refInfo(ep) || {}).base || 'yt-mat' : ep.look || 'yt-mat', SO = ytSubDraft(ep);
    return SO.kimHeader && ['yt-mat', 'yt-mat-c', 'yt-breakdown', 'yt-tech-focus'].includes(base) ? SO.kimLook || 'tape' : '';
  }
  // 제목판 미리보기 그림: 입력이 잠깐 멈추면 실행기가 완성본과 같은 코드로 한 장 그려 줘요. 늦게 온 옛 그림은 버려요
  let kimPvT = 0;
  function ytKimPrev(box, ep, look, l1, l2) {
    const im = box.querySelector('[data-sp="kim"]'), msg = box.querySelector('[data-sp="kimmsg"]'); if (!im) return;
    const cl = t => String(t || '').replace(/\[\[|\]\]/g, '').trim(), a = cl(l1), b = cl(l2), key = look && (a || b) ? JSON.stringify([ep.ep, look, a, b]) : '';
    if (im.dataset.k === key) return; im.dataset.k = key; clearTimeout(kimPvT);
    if (!key) { im.style.display = 'none'; if (msg) msg.textContent = ''; return; }
    if (msg) msg.textContent = '제목판 그리는 중…';
    kimPvT = setTimeout(() => {
      const n = new Image(), u = `${RUNNER}/kimtitle?ep=${encodeURIComponent(ep.ep)}&look=${encodeURIComponent(look)}&l1=${encodeURIComponent(a)}&l2=${encodeURIComponent(b)}`;
      n.onload = () => { if (im.dataset.k !== key) return; im.src = u; im.style.display = 'block'; if (msg) msg.textContent = '위 제목판은 영상에 실제로 들어갈 모양 그대로예요.'; };
      n.onerror = () => { if (im.dataset.k !== key) return; im.style.display = 'none'; im.dataset.k = ''; if (msg) msg.textContent = '제목판 미리보기를 못 그렸어요. 맥 실행기가 켜져 있는지 확인해 주세요.'; };
      n.src = u;
    }, 350);
  }
  function ytStPrevMount() {
    const box = document.getElementById('plStPrev'); if (!box) return;
    const epId = box.dataset.ep, ep = ytEpPick((runnerData && runnerData.episodes || []).find(e => e.ep === epId)); if (!ep) return;
    const step = id => (ep.steps || []).find(x => x.id === id) || {}, has = (id, r) => (step(id).outputs || []).find(o => o.path === r && o.exists);
    const cut = has('aicut', '편집/AI1차컷.mp4'); if (!cut) { box.innerHTML = ''; return; }
    // 레퍼런스 룩(ref-…)은 실행기가 정한 바탕 틀(refStyle.base)로 그려요. 전엔 늘 BREAKDOWN(mat)으로 보여서 고른 스타일과 달랐어요.
    const REF = /^ref-/.test(ep.look || ''), RI = refInfo(ep), BASE = (RI && RI.base) || ep.look, WHY = BASE === 'yt-why', NOFX = BASE === 'yt-neon' || REF && /^(yt-talk|yt-post)$/.test(BASE);
    const OLD = /-c$/.test(ep.look || ''), lay = lookLay(BASE), L = OLD ? { mat: { vy: 470, vh: 970, bg: '#000' }, full: ST_LAY.full, rank: ST_LAY.rank, post: { vy: 500, vh: 866, bg: '#fff' } }[lay] : ST_LAY[lay], T = ytTitleDraft(ep), FR = ep.aiFrame || {};
    const BL = ep.brandLook || {}, Y = '#' + ({ 'yt-asia': '2ED47A', 'yt-beast': 'FF2A1F', 'yt-neon': '39FF14', 'yt-why': 'FF2A2A', 'yt-player': '19D3A2', 'yt-queen': 'E8B53A', 'yt-girl': 'FF5FA2' }[ep.look] || BL.yellow || 'FFD600'), R = '#' + (BL.red || 'FF3B30');
    // MAT STORY 틀 색 (실행기 skin 과 같아요): 위 두 줄 색·강조색·정렬, 동그라미 색, 경기 화면 흑백
    const SK = { mat: { c1: '#fff', a1: '#D3242E', c2: '#c4c4c4', a2: '#D3242E', left: 60, imp: 1, s2: 50, ring: '#D3242E', lab: '#D3242E', gray: 1 },
      full: { c1: '#fff', a1: Y, c2: Y, a2: '#fff', imp: 1, ring: WHY ? '#FF2A2A' : ep.look === 'yt-asia' ? '#2ED47A' : '#FFD600', lab: ep.look === 'yt-asia' ? '#2ED47A' : R }, post: { c1: '#0B0B0C', a1: '#2F6BFF', c2: '#0B0B0C', a2: '#2F6BFF', left: 72, ring: '#2F6BFF', lab: '#2F6BFF' },
      rank: { c1: '#fff', a1: '#EE1F21', c2: '#F3EAD6', a2: '#EE1F21', left: 60, imp: 1, s2: 62, ring: '#EE1F21', lab: '#EE1F21' },
      card: { c1: '#fff', a1: '#FFE600', c2: '#3DFF4F', a2: '#fff', ring: '#FFE600', lab: R }, neon: { c1: '#fff', a1: '#fff', c2: Y, a2: Y, ring: Y, lab: R } }[lay];
    if (/^ref-/.test(ep.look || '')) SK.gray = 0;   // 레퍼런스 스타일은 경기 화면 컬러 (실행기 api 107)
    // 4단계 기술 분석(yt-tech-focus): 실행기 stepSheet 와 같게 — 컬러 화면, 가운데 정렬, 위에 'N단계' + 두 줄(둘째 줄 노랑 띠), BREAKDOWN 태그 없음
    const STEPS = !REF && ep.look === 'yt-tech-focus', STEN = STEPS && ep.channel === 'yt-asia';
    if (STEPS) Object.assign(SK, { c1: '#fff', c2: '#111', left: 0, imp: 0, gray: 0 });
    if (OLD) Object.assign(SK, { c1: lay === 'post' ? '#111' : Y, a1: '#fff', c2: lay === 'post' ? '#111' : R, a2: Y, left: 0, imp: 0, s2: 0, ring: lay === 'full' ? '#fff' : Y, lab: R, gray: 0 });
    const IMPF = "font-family:Impact,'Anton','Arial Narrow',sans-serif;font-weight:400;letter-spacing:0;";
    const hi = (t, base, acc) => esc(t || '').replace(/\[\[(.+?)\]\]/g, `<span style="color:${acc}">$1</span>`);
    const l1 = T.l1 || FR.l1 || '', l2 = T.l2 || FR.l2 || '', auto = !T.l1 && !T.l2;
    const KIM = lay === 'mat' ? ytKimOn(ep) : '';
    const credit = (String(ep.note || '').split('·').pop() || '').trim() || '원본 채널';
    const key = cut.mtime + '|' + ep.slow + '|' + lay + '|' + (OLD ? 'c' : '') + '|' + ep.look + '|' + (RI ? RI.name : '') + '|' + (KIM ? 'kim' : '');
    if (box.dataset.k !== key) {   // 영상·틀이 바뀔 때만 다시 그려요 (제목은 아래에서 글자만 바꿔요)
      box.dataset.k = key;
      const k = Math.max(1, L.vh / 970), vw = 1080 * k, vh = 1920 * k;
      const ex = (h, css) => `<div style="position:absolute;${css}">${h}</div>`;
      box.innerHTML = `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;margin:10px 0 4px">
        <div style="width:270px;height:480px;border-radius:18px;overflow:hidden;position:relative;flex:none;box-shadow:0 0 0 1px var(--line)">
          <div style="width:1080px;height:1920px;transform:scale(.25);transform-origin:0 0;position:absolute;left:0;top:0;background:${L.bg};font-family:-apple-system,'Apple SD Gothic Neo','Pretendard',sans-serif">
            <div style="position:absolute;left:${L.vx || 0}px;top:${L.vy}px;width:${L.vw || 1080}px;height:${L.vh}px;overflow:hidden;border-radius:${L.r || 0}px">
              <video src="${esc(ytSrc(ep, cut.path, cut.mtime))}" muted autoplay loop playsinline style="${SK.gray ? 'filter:grayscale(1);' : ''}${lay === 'card' ? 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover' : `position:absolute;width:${vw}px;height:${vh}px;left:${(1080 - vw) / 2}px;top:${L.vh / 2 - 955 * k}px;object-fit:fill`}${lay === 'neon' ? ';filter:brightness(.6) contrast(1.35)' : ''}"></video></div>
            <div data-sp="l1" style="position:absolute;left:${SK.left || 0}px;width:${1080 - 2 * (SK.left || 0)}px;top:${STEPS ? 310 : WHY ? 1180 : lay === 'neon' ? 843 : lay === 'card' ? 180 : lay === 'full' ? 330 : lay === 'post' ? 330 : lay === 'rank' ? 130 : 262}px;transform:translateY(-50%);text-align:${SK.left ? 'left' : 'center'};font-size:84px;font-weight:900;letter-spacing:-2px;${SK.imp ? IMPF : ''}color:${SK.c1};${lay === 'neon' ? 'text-shadow:0 0 26px currentColor;' : lay === 'full' ? 'text-shadow:0 4px 14px #000,0 0 6px #000;' : ''}white-space:nowrap"></div>
            <div data-sp="l2" style="position:absolute;left:${SK.left || 0}px;width:${1080 - 2 * (SK.left || 0)}px;top:${STEPS ? 404 : WHY ? 1290 : lay === 'neon' ? 967 : lay === 'card' ? 272 : lay === 'full' ? 460 : lay === 'post' ? 430 : lay === 'rank' ? 295 : 372}px;transform:translateY(-50%);text-align:${SK.left ? 'left' : 'center'};font-size:84px;font-weight:900;letter-spacing:-2px;${lay === 'full' ? IMPF : ''}color:${SK.c2};${lay === 'neon' ? 'text-shadow:0 0 26px currentColor;' : lay === 'full' ? 'text-shadow:0 4px 14px #000,0 0 6px #000;' : ''}white-space:nowrap"></div>
            ${AI_CH[ep.channel] && !String(ep.channel).startsWith('yt-wrestling') && ep.channel !== 'yt-asia' ? ex(`<div style="background:${SK.lab};color:#fff;font-size:50px;font-weight:800;padding:6px 18px">선수 이름 (팀)</div><div style="background:rgba(48,48,48,.8);color:#fff;font-size:36px;padding:4px 18px;display:inline-block">대회 · 체급</div>`, `left:44px;top:${L.vy + 35}px`) : ''}
            ${ep.slow === 'off' || NOFX || WHY ? '' : ex(`<div style="background:${Y};color:#000;font-size:44px;font-weight:900;padding:6px 16px;border-radius:6px">SLOW 0.5x</div>`, `right:30px;top:${L.vy + 35}px`)}
            ${NOFX ? '' : ex(`<div style="width:240px;height:240px;border:12px solid ${SK.ring};border-radius:50%;box-shadow:0 0 18px rgba(0,0,0,.6)"></div><div style="position:absolute;left:250px;top:80px;color:#fff;font-size:60px;font-weight:900;white-space:nowrap;text-shadow:0 3px 10px #000">${WHY ? '<span style="font-size:150px;line-height:60px;color:#FF2A2A">←</span>' : '← 기술 이름'}</div>`, `left:330px;top:${L.vy + L.vh * 0.42}px`)}
            ${lay === 'card' ? ex(`<div style="width:1080px;text-align:center;color:#fff;font-size:40px;font-weight:800;letter-spacing:6px">MAT STORY</div>`, 'left:0;top:1660px') : ''}
            ${STEPS ? ex(`<div style="width:1080px;text-align:center;color:#fff;font-size:46px;font-weight:800;letter-spacing:4px">${STEN ? 'STEP 1' : '1단계'}</div>`, 'left:0;top:200px') : ''}
            ${lay === 'mat' && !OLD && !STEPS ? ex(`<div style="background:#D3242E;color:#fff;font-size:48px;padding:4px 14px;${IMPF}">BREAKDOWN</div>`, 'left:60px;top:80px') + ex(`<div style="width:1080px;text-align:center;color:#fff;font-size:34px">영상: ${esc(credit)}</div>`, 'left:0;top:1466px') : ''}
            <img data-sp="kim" alt="위 제목판 미리보기" style="display:none;position:absolute;left:0;top:0;width:1080px;height:470px">
            ${lay === 'neon' || WHY ? '' : ex(`<div style="width:900px;margin-left:90px;text-align:center;color:rgba(255,255,255,.55);font-size:44px;border:4px dashed rgba(255,255,255,.35);border-radius:16px;padding:14px 0">하단 자막 자리 (5단계)</div>`, `left:0;top:${lay === 'mat' ? 1560 : L.vy + L.vh - 260}px`)}
          </div></div>
        <div class="small" style="max-width:300px;display:grid;gap:6px">
          <b style="font-size:14px">스타일 입힌 모습 미리보기</b>
          <span>스타일: <b>${esc(RI ? RI.name : ep.look === 'yt-tech-focus' && ep.channel === 'yt-asia' ? '4-Step Breakdown' : aiLookName(ep.look))}</b>${lay === 'mat' && !STEPS ? '' : ' · 대략적인 모습'}</span>${STEPS && !KIM ? `<span>영상이 <b>네 단계</b>로 나뉘고, 단계마다 위 칸이 ${STEN ? 'STEP 1→4' : '1단계→4단계'} 제목으로 바뀌어요. 지금은 첫 장면(영상 제목)과 1단계 자리를 보여줘요.</span>` : ''}
          <span><button type="button" class="btn" data-pl-golook>스타일 바꾸기</button></span>
          ${WHY ? '<span>이 스타일은 위 제목이 <b>영상에 안 나와요</b>. 제목은 영상이 답할 질문이 되고, 이 자리에는 다음 단계(자막)의 한 줄 자막이 떠요. 말하는 부위에 빨간 동그라미와 큰 화살표가 붙어요.</span>' : ''}<span>위 두 줄은 <b>입력하는 대로 바로</b> 바뀌어요. <span data-sp="auto"></span></span>${KIM ? '<span data-sp="kimmsg" role="status"></span>' : ''}
          ${NOFX ? `<span>${lay === 'neon' ? '이 스타일은 동그라미·SLOW 없이 <b>장면마다 멈추고 네온 이름판</b>이 떠요. 이름판 글자는 다음 단계(자막)에서 AI가 먼저 쓰고, 거기서 고칠 수 있어요.' : '이 스타일은 동그라미·SLOW 없이 <b>쌓이는 자막·괄호 한마디</b>로 가요.'}</span>` : ''}<span style="${NOFX ? 'display:none' : ''}">동그라미${ep.slow === 'off' || WHY ? '' : '·SLOW'}는 <b>예시 자리</b>예요. ${WHY ? '실제 자리는' : '실제 기술 이름·점수 도장은'} AI가 조사하고 장면을 보고 정해요.</span>
          <span>${lay === 'card' ? '아래 자막은 스타일을 입힌 뒤 <b>자동으로 이어서</b> 넣어요.' : '아래 빈칸은 다음 단계(자막)에서 채워요.'}</span></div></div>`;
    }
    const a = box.querySelector('[data-sp="l1"]'), b = box.querySelector('[data-sp="l2"]'), au = box.querySelector('[data-sp="auto"]');
    const fit = t => { const n = [...String(t).replace(/\[\[|\]\]/g, '')].reduce((x, c) => x + (/[ -~]/.test(c) ? 0.55 : 1), 0); return Math.min(84, Math.floor(1000 / Math.max(1, n))); };
    let SK2 = /-c$/.test(ep.look || '') ? [Y, lookLay(ep.look) === 'post' ? '#2F6BFF' : '#fff', Y, 0] : { mat: ['#fff', '#D3242E', '#D3242E', 50], full: ['#fff', Y, '#fff', 0], post: ['#0B0B0C', '#2F6BFF', '#2F6BFF', 0], rank: ['#fff', '#EE1F21', '#EE1F21', 62], card: ['#fff', '#FFE600', '#FFE600', 0] }[lay] || ['#fff', Y, Y, 0];
    if (ep.look === 'yt-tech-focus') SK2 = ['#fff', '#FFD840', '#111', 0];
    if (a) { a.innerHTML = hi(l1, '', SK2[1]) || '<span style="opacity:.35">첫째 줄</span>'; a.style.fontSize = fit(l1) + 'px'; }
    if (b) { b.innerHTML = hi(l2, '', SK2[2]) || '<span style="opacity:.35">둘째 줄</span>'; b.style.fontSize = (SK2[3] || fit(l2)) + 'px';
      if (box.querySelector('[data-sp="l1"]') && ep.look === 'yt-tech-focus' && !/^ref-/.test(ep.look || '')) { b.innerHTML = `<span style="background:#FFD840;color:#111;padding:2px 22px;border-radius:6px">${hi(l2, '', '#111') || '둘째 줄'}</span>`; b.style.fontSize = Math.min(76, fit(l2)) + 'px'; a.style.fontSize = Math.min(76, fit(l1)) + 'px'; } }
    ytKimPrev(box, ep, KIM, l1, l2);
    if (au) au.textContent = auto ? (FR.l1 ? '(비워 두면 전에 AI가 쓴 제목이 보여요)' : '(비워 두면 AI가 써요)') : '';
  }


  // ===== 가안 보기: 편집/AI가안.json 을 불러와 가안마다 장면 카드(썸네일·원본 번호·원본 시각·역할·이유), 고르기·빼기·재생 =====
  const DRS = {}; let ytBriefSave = 0;
  const drT = x => { x = Math.max(0, +x || 0); return Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0'); };
  function ytDraftMount() {
    const box = document.getElementById('plDraft'); if (!box) return;
    const epId = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return;
    const o = ((ep.steps || []).find(x => x.id === 'aidraft') || {}).outputs || [], js = o.find(x => x.path === '편집/AI가안.json' && x.exists); if (!js) return;
    const fileUrl = r => `${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent(r)}&t=${js.mtime || ''}`;
    const S = DRS[epId] || (DRS[epId] = { m: null, j: null, sel: 0, drop: {} });
    if (S.m !== js.mtime) { S.m = js.mtime; S.j = null; S.sel = 0; S.drop = {}; fetch(fileUrl('편집/AI가안.json')).then(r => r.json()).then(j => { S.j = j; box.dataset.k = ''; ytDraftMount(); }).catch(() => { box.innerHTML = '<p class="pl-error">가안을 못 불러왔어요.</p>'; }); box.innerHTML = '<p class="small">가안 불러오는 중…</p>'; return; }
    if (!S.j) return;
    const key = S.m + '|' + S.sel + '|' + JSON.stringify(S.drop); if (box.dataset.k === key) return; box.dataset.k = key;
    const J = S.j, P = J.parts || [], multi = P.length > 1, run = !!ep.running;
    box.innerHTML = `${J.brief ? `<p class="small" style="margin:0 0 8px"><b>기획:</b> ${esc(J.brief.length > 140 ? J.brief.slice(0, 140) + '…' : J.brief)}</p>` : ''}${multi ? `<p class="small" style="margin:0 0 8px">합본: ${P.map((p, i) => `<b>원본${i + 1}</b> ${esc(p.title || '')}`).join(' · ')}</p>` : ''}
      <div class="dr-list">${J.drafts.map((d, i) => { const dr = S.drop[i] || {}, kept = d.scenes.filter((_, k) => !dr[k]), tot = kept.reduce((t, c) => t + c.b - c.a, 0);
        return `<section class="dr ${S.sel === i ? 'on' : ''}"><label class="dr-h"><input type="radio" name="plDrSel" data-dr-sel="${i}" ${S.sel === i ? 'checked' : ''}><span><b>가안 ${i + 1}</b> · ${esc(d.concept)}</span></label>
          ${d.gap ? `<p class="small" style="color:var(--warn,#f2c94c);margin:2px 0">기획에서 못 한 것: ${esc(d.gap)}</p>` : ''}<p class="small dr-q">[${esc(d.engineName || d.engine)}] ${esc(d.question)}${d.punch ? ` · 마무리: "${esc(d.punch)}"` : ''} · 장면 ${kept.length}개 · 약 ${Math.round(tot)}초</p>
          <div class="dr-scenes">${d.scenes.map((c, k) => `<figure class="dr-sc ${dr[k] ? 'off' : ''}"><button type="button" class="dr-img" data-dr-play="${i}:${k}" title="이 구간 재생">${c.img ? `<img src="${esc(fileUrl(c.img))}" alt="">` : ''}<span>▶</span></button>
            <figcaption><b>${esc(({ hook: '후크' })[c.role] || c.role)}</b>${multi ? ` · 원본${c.src + 1}` : ''} · ${drT(c.la)}~${drT(c.lb)} <span class="small">(${(c.b - c.a).toFixed(1)}초)</span><br><span class="small">${esc(c.why || '')}</span></figcaption>
            <button type="button" class="btn ghost dr-x" data-dr-drop="${i}:${k}">${dr[k] ? '다시 넣기' : '빼기'}</button></figure>`).join('')}</div></section>`; }).join('')}</div>
      <video id="plDrVid" class="dr-vid" controls muted playsinline preload="metadata" src="${esc(fileUrl(J.file))}"></video>
      <p style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button type="button" class="btn primary" data-dr-go ${run ? 'disabled' : ''}>이 가안으로 1차 컷 만들기 (가안 ${S.sel + 1})</button><span class="small">${run ? '다른 단계가 도는 중이에요.' : '고른 장면 그대로 잘라요. 순서·후크는 AI가 다시 짜요.'}</span></p>`;
  }
  document.addEventListener('click', e => {
    const box = e.target.closest && e.target.closest('#plDraft'); if (!box) return;
    const S = DRS[box.dataset.ep]; if (!S || !S.j) return;
    const sel = e.target.closest('[data-dr-sel]'); if (sel) { S.sel = +sel.dataset.drSel; ytDraftMount(); return; }
    const dp = e.target.closest('[data-dr-drop]'); if (dp) { const [i, k] = dp.dataset.drDrop.split(':').map(Number); const d = S.drop[i] || (S.drop[i] = {}); d[k] = !d[k]; S.sel = i; ytDraftMount(); return; }
    const pl = e.target.closest('[data-dr-play]'); if (pl) { const [i, k] = pl.dataset.drPlay.split(':').map(Number), c = S.j.drafts[i].scenes[k], v = document.getElementById('plDrVid'); if (!v) return;
      v.currentTime = c.a; v.play().catch(() => {}); const stop = () => { if (v.currentTime >= c.b) { v.pause(); v.removeEventListener('timeupdate', stop); } }; v.addEventListener('timeupdate', stop); v.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    const go = e.target.closest('[data-dr-go]'); if (go) {
      const epId = box.dataset.ep, ep = (runnerData.episodes || []).find(x => x.ep === epId), d = S.j.drafts[S.sel], dr = S.drop[S.sel] || {}, keep = d.scenes.map((_, k) => k).filter(k => !dr[k]);
      if (!keep.length) { toast('장면을 하나 이상 남겨 주세요.'); return; }
      if ((ep.steps || []).some(x => x.id === 'aicut' && x.status === 'done') && !confirm('1차 컷을 이 가안으로 다시 만들어요. 스타일·자막도 다시 해야 해요. 계속할까요?')) return;
      const idea = ytItem().idea, vtype = (idea && ytPipe.vtypeIdea === idea.id && ytPipe.vtype) || ep.vtype || 'highlight', target = idea && ytPipe.targetIdea === idea.id && ytPipe.target != null ? ytPipe.target : (ep.target || 0);
      if (vtype === 'profile' && S.j.vtype !== 'profile' && !confirm('이 가안은 "인물 소개 + 경기 영상"으로 짠 게 아니라서 인물 소개가 빠질 수 있어요.\n취소하고 "가안 다시 짜기"를 누르면 그 종류로 새로 짜요. 그래도 이 가안으로 만들까요?')) return;
      go.disabled = true;
      runnerFetch('/run', { ep: epId, steps: ['aicut'], draft: { i: S.sel, keep }, vtype, target, ...(runnerApi >= 66 ? { brief: (idea && idea.ytBrief) || '' } : {}) }).then(() => { toast(`고른 가안(${S.sel + 1}번)으로 1차 컷을 만들어요 (몇 분).`); runnerRefresh(); }).catch(err => { go.disabled = false; toast(err.message); });
    }
  });

  // ===== 🔊 효과음 (실행기 api 112): 영상을 보면서 원하는 순간에 소리를 꽂아요 → Claude 없이 다시 그리기 =====
  // 시각 = 사진·밈과 같은 본편 시각(1차 컷 기준). 기본 소리 12개 + ~/Desktop/유투브/소리/효과음 에 넣은(올린) 내 소리
  const SFXS = {}; let SFX_LIB = null, SFX_AT = 0;
  const sfxUrl = id => `${RUNNER}/sfxfile?name=${encodeURIComponent(id)}`;
  const sfxName = id => ((SFX_LIB || []).find(x => x.id === id) || {}).name || String(id || '').replace(/\.[^.]+$/, '');
  const sfxPlay = (id, v = 1) => { try { const a = new Audio(sfxUrl(id)); a.volume = Math.min(1, Math.max(0, v)); a.play().catch(() => {}); } catch {} };
  const sfxLib = force => { if (!force && Date.now() - SFX_AT < 30000) return; SFX_AT = Date.now();
    fetch(RUNNER + '/sfx').then(r => r.json()).then(j => { SFX_LIB = j.list || []; SFX_DIR = j.dir || ''; document.querySelectorAll('#plSfx').forEach(b => { b.dataset.k = ''; }); ytSfxMount(); }).catch(() => { SFX_LIB = SFX_LIB || []; }); };
  let SFX_DIR = '';
  function ytSfxMount() {
    const box = document.getElementById('plSfx'); if (!box || !(runnerApi >= 112)) return;
    const epId = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return;
    const S = SFXS[epId] || (SFXS[epId] = { list: null, orig: '', sel: 'pang', d: null });
    const saved = JSON.stringify(ep.sfx || []);
    if (!S.list || (!S.dirty && saved !== S.orig)) { S.list = (ep.sfx || []).map(x => ({ n: x.n, t: +x.t, v: +x.v || 1 })); S.orig = saved; }
    if (!S.d && !S.loading) { S.loading = true; runnerFetch(`/marks?ep=${encodeURIComponent(epId)}`).then(d => { S.d = { base: d.base || '편집/AI1차컷.mp4', dur: +d.dur || 0, at: d.at }; S.loading = false; box.dataset.k = ''; ytSfxMount(); })
      .catch(e => { S.loading = false; box.innerHTML = `<p class="pl-error">효과음 편집기를 못 열었어요: ${esc(e.message || e)}</p>`; }); }
    if (!SFX_LIB) sfxLib(true);
    if (!S.d || !SFX_LIB) { if (!box.childElementCount) box.innerHTML = '<p class="small">효과음 불러오는 중…</p>'; return; }
    const shellKey = `${S.d.base}|${S.d.at}`;
    if (box.dataset.shell !== shellKey) { box.dataset.shell = shellKey;
      box.innerHTML = `<section class="mk-box" style="margin-top:14px"><div class="mk-h"><b>🔊 효과음</b><span class="small"><b>①</b> 영상을 넣고 싶은 순간에 멈추고 <b>②</b> 오른쪽에서 소리를 골라 들어 본 뒤 <b>③</b> "＋ 지금 여기에" <b>④</b> "효과음 넣어 다시 그리기" (Claude 없이)</span></div>
        <div class="mk-row"><div class="mk-col"><div style="position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden"><video id="plSfxVid" playsinline preload="auto" src="${esc(`${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent(S.d.base)}`)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain"></video></div>
          <div class="mk-ctl"><button type="button" class="btn" data-sfx="play">▶ 재생</button><span class="small sfx-tc"></span></div>
          <div class="sfx-tl" title="누르면 그 시각으로 · 빨간 점 = 효과음" style="position:relative;height:28px;border-radius:6px;background:rgba(255,255,255,.08);cursor:pointer;margin-top:6px"></div>
          <label class="small" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" data-sfx-hear ${S.hear === false ? '' : 'checked'}> 재생할 때 효과음도 같이 듣기 (미리듣기)</label></div>
        <div class="mk-side sfx-side"></div></div></section>`;
      const v = box.querySelector('#plSfxVid');
      let last = 0;
      const loop = () => { const t = v.currentTime || 0;
        if (!v.paused && S.hear !== false) for (const x of S.list) if (x.t > last && x.t <= t && t - x.t < 0.4) sfxPlay(x.n, x.v);
        last = t; sfxTick(box, S); if (!v.paused && document.body.contains(v)) requestAnimationFrame(loop); };
      v.addEventListener('play', () => { last = v.currentTime || 0; requestAnimationFrame(loop); });
      v.addEventListener('pause', () => sfxTick(box, S)); v.addEventListener('seeked', () => { last = v.currentTime || 0; sfxTick(box, S); }); v.addEventListener('loadedmetadata', () => sfxTick(box, S));
      box.dataset.k = '';
    }
    const key = JSON.stringify([S.list, S.sel, S.busy, runnerBlk(ep), !!ep.running, (SFX_LIB || []).length, S.msg || '']); if (box.dataset.k === key) return; box.dataset.k = key;
    const side = box.querySelector('.sfx-side'), dirty = JSON.stringify(S.list) !== S.orig, mine = SFX_LIB.filter(x => x.kind === 'file');
    const chip = x => `<button type="button" class="pl-chip ${S.sel === x.id ? 'on' : ''}" data-sfx-pick="${esc(x.id)}" aria-pressed="${S.sel === x.id}" title="누르면 들어 보고 골라요">🔈 ${esc(x.name)}</button>`;
    side.innerHTML = `<div class="mk-time"><b>소리 고르기</b> <span class="small">누르면 바로 들려요</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${SFX_LIB.filter(x => x.kind === 'builtin').map(chip).join('')}</div>
        <p class="small" style="margin:8px 0 4px"><b>내 소리</b> ${mine.length ? '' : '— 아직 없어요. 밈 소리·유행어·효과음 파일(mp3·wav·m4a)을 올리면 다른 영상에서도 계속 써요.'}</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${mine.map(chip).join('')}<label class="pl-chip" style="cursor:pointer">＋ 내 소리 올리기<input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" multiple data-sfx-file hidden></label></div>
        ${SFX_DIR ? `<p class="small" style="margin:4px 0 0">폴더: ${esc(SFX_DIR)} (Finder 로 넣어도 돼요)</p>` : ''}
        <p class="mk-ctl" style="margin-top:10px"><button type="button" class="btn primary" data-sfx="add" ${runnerBlk(ep) ? 'disabled' : ''}>＋ 지금 여기에 「${esc(sfxName(S.sel))}」</button></p></div>
      <div class="mk-time"><b>넣은 효과음 ${S.list.length}개</b>
        ${S.list.length ? `<div style="display:grid;gap:6px;margin-top:6px">${S.list.map((x, i) => `<div data-sfx-row="${i}" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;border:1px solid var(--line);border-radius:8px;padding:6px 8px">
            <button type="button" class="btn ghost" data-sfx="hear" data-i="${i}" title="이 순간부터 영상과 같이 듣기" style="padding:2px 8px">▶</button>
            <input class="pl-input" type="number" step="0.1" min="0" max="${S.d.dur}" value="${(+x.t).toFixed(1)}" data-sfx-t="${i}" aria-label="효과음 시각 (초)" style="width:72px;padding:3px 6px">초
            <button type="button" class="btn ghost" data-sfx="now" data-i="${i}" title="지금 시각으로" style="padding:2px 6px">⏱</button>
            <select class="pl-input" data-sfx-n="${i}" aria-label="소리" style="padding:3px 6px">${SFX_LIB.map(o => `<option value="${esc(o.id)}" ${o.id === x.n ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}${SFX_LIB.some(o => o.id === x.n) ? '' : `<option value="${esc(x.n)}" selected>${esc(x.n)}</option>`}</select>
            <label class="small" style="display:flex;gap:4px;align-items:center">크기<input type="range" min="0.2" max="2" step="0.1" value="${x.v}" data-sfx-v="${i}" aria-label="소리 크기"></label>
            <button type="button" class="btn ghost" data-sfx="del" data-i="${i}" style="padding:2px 8px">빼기</button></div>`).join('')}</div>` : '<p class="small" style="margin:4px 0 0">아직 없어요. 영상을 멈추고 위에서 "＋ 지금 여기에"를 누르세요.</p>'}</div>
      <div class="mk-go"><button type="button" class="btn primary" data-sfx="save" ${!dirty || S.busy || runnerBlk(ep) ? 'disabled' : ''}>효과음 넣어 다시 그리기</button><button type="button" class="btn" data-sfx="reset" ${dirty && !S.busy ? '' : 'disabled'}>되돌리기</button>
        <span class="small" role="status">${esc(S.msg || (S.busy ? '다시 그리는 중…' : runnerBlk(ep) ? '다른 단계가 도는 중이에요.' : dirty ? '고친 게 있어요. 다시 그려야 영상에 들어가요.' : '영상과 같아요.'))}</span></div>
      <p class="small">자막·인트로까지 만들었으면 그것도 같이 다시 붙여요 (글은 그대로).</p>`;
    sfxTick(box, S);
  }
  function sfxTick(box, S) {
    const v = box.querySelector('#plSfxVid'), tl = box.querySelector('.sfx-tl'), D = S.d; if (!v || !tl || !D) return;
    const dur = D.dur || v.duration || 1, t = v.currentTime || 0, pct = x => (Math.max(0, Math.min(dur, x)) / dur * 100).toFixed(2) + '%';
    const k = JSON.stringify(S.list.map(x => x.t)); if (tl.dataset.k !== k) { tl.dataset.k = k; tl.innerHTML = S.list.map((x, i) => `<i data-sfx-dot="${i}" title="${esc(sfxName(x.n))} ${(+x.t).toFixed(1)}초" style="position:absolute;top:6px;width:12px;height:16px;margin-left:-6px;border-radius:3px;background:#ff3b30;left:${pct(x.t)}"></i>`).join('') + '<i class="sfx-ph" style="position:absolute;top:0;bottom:0;width:2px;background:#fff"></i>'; }
    const ph = tl.querySelector('.sfx-ph'); if (ph) ph.style.left = pct(t);
    const tc = box.querySelector('.sfx-tc'); if (tc) tc.textContent = `${t.toFixed(1)} / ${(+dur).toFixed(1)}초`;
    const pb = box.querySelector('[data-sfx="play"]'); if (pb) pb.textContent = v.paused ? '▶ 재생' : '⏸ 멈춤';
  }
  // 예상 동작 멈춤 (api 155): 멈춘 장면에서 선수 몸이 빨강·파랑으로 칠해져 다음 동작으로 먼저 움직여요 / 선수만 컬러 + 무게중심·화살표
  const MVS = {}, MV_C = ['#ff2d1e', '#3a55ff'], MV_N = ['빨강', '파랑'];
  const mvUrl = (id, p, v) => `${RUNNER}/file?ep=${encodeURIComponent(id)}&path=${encodeURIComponent(p)}${v ? '&t=' + v : ''}`;
  const mvBare = l => l.map(({ t, hold, look, note, who }) => ({ t, hold, look, note, who }));
  const mvSig = l => JSON.stringify(mvBare(l));
  function mvArrows(m) {
    return `<svg viewBox="0 0 1080 1920" aria-hidden="true">${m.who.map((p, i) => { if (!p.on) return ''; const L = Math.hypot(p.dx, p.dy), u = L > 1 ? [p.dx / L, p.dy / L] : [1, 0], x = p.x + p.dx, y = p.y + p.dy, c = MV_C[i];
      return `${p.part === 'near' ? `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="none" stroke="#fff" stroke-width="6" stroke-dasharray="18 14"/>` : ''}${L > 30 ? `<path d="M${p.x} ${p.y}L${x} ${y}M${x - (u[0] * .8 - u[1] * .6) * 46} ${y - (u[0] * .6 + u[1] * .8) * 46}L${x} ${y}L${x - (u[0] * .8 + u[1] * .6) * 46} ${y - (-u[0] * .6 + u[1] * .8) * 46}" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<circle cx="${p.x}" cy="${p.y}" r="30" fill="${c}" stroke="#fff" stroke-width="8"/><circle cx="${x}" cy="${y}" r="${L > 30 ? 20 : 44}" fill="${L > 30 ? '#fff' : 'none'}" stroke="#fff" stroke-width="5"/>`; }).join('')}</svg>`;
  }
  function ytMvMount() {
    const box = document.getElementById('plMv'); if (!box || !(runnerApi >= 161)) return;
    const id = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === id); if (!ep) return;
    const S = MVS[id] || (MVS[id] = { list: null, orig: '', sel: 0, d: null, msg: '' }), saved = JSON.stringify([ep.moves || [], ep.lookUsed, (ep.steps || []).find(s => s.id === 'aicut')?.status]);
    if (S.saved !== saved && !S.loading && !S.busy) { S.loading = true;
      runnerFetch(`/moves?ep=${encodeURIComponent(id)}`).then(d => { S.d = d; S.err = ''; if (!S.list || !S.dirty) { S.list = d.moves; S.orig = mvSig(d.moves); S.sel = Math.min(S.sel, Math.max(0, d.moves.length - 1)); } })
        .catch(e => { S.err = e.message || String(e); }).finally(() => { S.saved = saved; S.loading = false; box.dataset.k = ''; ytMvMount(); }); }
    if (S.err) { if (box.dataset.k !== S.err) { box.dataset.k = S.err; box.dataset.shell = ''; box.innerHTML = `<p class="small">예상 동작: ${esc(S.err)}</p>`; } return; }
    if (!S.d || !S.list) { if (!box.childElementCount) box.innerHTML = '<p class="small">예상 동작 불러오는 중…</p>'; return; }
    if (box.dataset.shell !== S.d.base + S.d.dur) { box.dataset.shell = S.d.base + S.d.dur; box.dataset.k = '';
      box.innerHTML = `<section class="mk-box" style="margin-top:14px"><div class="mk-h"><b>예상 동작 멈춤</b><span class="small">결정적 순간에 영상이 멈추고, 색칠된 선수 몸이 다음 동작으로 먼저 움직여요. 움직이는 방향은 바로 뒤 장면에서 실제로 움직인 만큼을 재서 넣어요. (맥에서 바로, Claude 없이)</span></div>
        <div class="mv-go"><button type="button" class="btn primary" data-mv="find">쓸 만한 순간 찾아 줘</button><span class="small" role="status" data-mv-msg></span></div>
        <div class="mk-row"><div class="mk-col"><div class="mv-vid"><video playsinline muted preload="auto" src="${esc(mvUrl(id, S.d.base))}"></video></div>
          <input type="range" min="${S.d.t0}" max="${Math.max(S.d.t0, S.d.dur - 0.35)}" step="0.03" value="${S.d.t0}" data-mv-seek aria-label="멈출 순간 찾기">
          <div class="mk-ctl"><button type="button" class="btn" data-mv="play">재생</button><button type="button" class="btn" data-mv="add">이 순간에 넣기</button><span class="small" data-mv-tc></span></div></div>
        <div class="mk-side" data-mv-side></div></div></section>`;
      const v = box.querySelector('video'), sk = box.querySelector('[data-mv-seek]'), tick = () => { box.querySelector('[data-mv-tc]').textContent = `${v.currentTime.toFixed(1)}초`; if (document.activeElement !== sk || !v.paused) sk.value = v.currentTime; box.querySelector('[data-mv="play"]').textContent = v.paused ? '재생' : '멈춤'; };
      for (const n of ['timeupdate', 'seeked', 'play', 'pause', 'loadedmetadata']) v.addEventListener(n, tick);
      v.addEventListener('loadedmetadata', () => { v.currentTime = S.d.t0; }, { once: true });
    }
    S.dirty = mvSig(S.list) !== S.orig; const off = S.busy || runnerBlk(ep), m = S.list[S.sel];
    const msg = box.querySelector('[data-mv-msg]'); msg.textContent = S.msg || (runnerBlk(ep) ? '다른 단계가 도는 중이에요.' : ''); box.querySelectorAll('[data-mv="find"],[data-mv="add"]').forEach(b => { b.disabled = !!off; });
    if (m && !m.pic && !S.busy && S.picTry !== m.t) { S.picTry = m.t; setTimeout(() => mvLook(box, S, m, m.who.filter(p => p.on).length === 2 ? m.who.map(p => [p.x, p.y]) : null, true), 0); }
    const key = JSON.stringify([S.list, S.sel, S.busy, S.prev, S.dirty, runnerBlk(ep), !!ep.running]); if (box.dataset.k === key) return; box.dataset.k = key;
    const side = box.querySelector('[data-mv-side]'), f = document.activeElement && side.contains(document.activeElement) && document.activeElement.dataset.mvF;
    const seg = (name, val, o) => `<span class="mv-seg" role="group">${o.map(([v, t]) => `<button type="button" class="pl-chip ${val === v ? 'on' : ''}" aria-pressed="${val === v}" data-mv-set="${name}" data-v="${v}" ${off ? 'disabled' : ''}>${t}</button>`).join('')}</span>`;
    side.innerHTML = `${S.list.length ? `<div class="mk-list">${S.list.map((x, i) => `<button type="button" class="mk-chip ${i === S.sel ? 'on' : ''}" data-mv-sel="${i}" aria-pressed="${i === S.sel}">${x.t.toFixed(1)}초</button>`).join('')}</div>` : `<p class="small">아직 없어요. "쓸 만한 순간 찾아 줘"를 누르거나, 영상을 멈추고 "이 순간에 넣기"를 누르세요.</p>`}
      ${m ? `<div class="mv-edit"><div><div class="mk-stage" data-mv-stage tabindex="0" aria-label="화살표 끝을 끌어 움직일 방향을 바꿔요">${S.prev ? `<video src="${esc(S.prev)}" autoplay loop muted playsinline></video>` : `${m.pic ? `<img src="${esc(mvUrl(id, m.pic, m.picAt || 1))}" alt="" style="top:${S.d.vy / 19.2}%;height:${S.d.vh / 19.2}%;object-fit:fill">` : '<span class="mk-ld small">선수를 나누는 중…</span>'}${mvArrows(m)}`}</div>
          <p class="mk-ctl" style="margin-top:8px"><button type="button" class="btn" data-mv="prev" ${off ? 'disabled' : ''}>${S.prev ? '화살표 고치기' : '움직임 미리보기'}</button></p></div>
        <div class="mv-ctl"><div><b>모양</b>${seg('look', m.look, [['ghost', '빨강·파랑'], ['point', '선수만 컬러']])}</div>
          <p class="small" style="margin:0">색 점을 끌면 다른 선수로, 화살표 끝을 끌면 움직일 방향이 바뀌어요.</p>
          ${m.who.map((p, i) => `<fieldset class="mv-who" style="--mv:${MV_C[i]}"><legend><label><input type="checkbox" data-mv-on="${i}" ${p.on ? 'checked' : ''} ${off ? 'disabled' : ''}> ${MV_N[i]} 선수</label></legend>${p.on ? `
            <label class="small">상체 기울기 <output>${p.rot}°</output><input type="range" min="-60" max="60" step="1" value="${p.rot}" data-mv-f="rot${i}" ${off ? 'disabled' : ''}></label>
            ${m.look === 'ghost' ? seg('part' + i, p.part, [['all', '온몸'], ['upper', '상체만'], ['near', '동그라미 안만']]) : ''}${m.look === 'ghost' && p.part === 'near' ? `<label class="small">동그라미 크기<input type="range" min="50" max="400" step="10" value="${p.r}" data-mv-f="r${i}" ${off ? 'disabled' : ''}></label>` : ''}` : ''}</fieldset>`).join('')}
          <label class="small">${m.look === 'point' ? '손글씨' : '아래 자막 (빨강·파랑이라고 쓰면 그 색으로)'} · 비워도 돼요<input class="pl-input" maxlength="24" value="${esc(m.note || '')}" data-mv-f="note" placeholder="${m.look === 'point' ? '예: 여기서 못 버틴다' : '예: 빨강은 파고들고 파랑은 일어난다'}" ${off ? 'disabled' : ''}></label>
          <label class="small">멈추는 시간 <output>${m.hold}초</output><input type="range" min="2" max="4" step="0.2" value="${m.hold}" data-mv-f="hold" ${off ? 'disabled' : ''}></label>
          <div class="mk-ctl"><button type="button" class="btn" data-mv="redo" ${off ? 'disabled' : ''}>실제 움직임 다시 재기</button><button type="button" class="btn ghost" data-mv="del" ${off ? 'disabled' : ''}>이 멈춤 빼기</button></div></div></div>` : ''}
      <div class="mk-go"><button type="button" class="btn primary" data-mv="save" ${!S.dirty || off ? 'disabled' : ''}>예상 동작 넣어 다시 그리기</button><button type="button" class="btn" data-mv="reset" ${S.dirty && !off ? '' : 'disabled'}>되돌리기</button>
        <span class="small">${S.dirty ? '고친 게 있어요. 다시 그려야 영상에 들어가요.' : S.list.length ? '영상과 같아요.' : ''}</span></div>`;
    if (f) { const el = side.querySelector(`[data-mv-f="${f}"]`); if (el) { el.focus(); if (f === 'note') el.setSelectionRange(el.value.length, el.value.length); } }
  }
  const mvRe = box => { box.dataset.k = ''; ytMvMount(); };
  const mvJob = (box, S, msg, fn) => { S.busy = true; S.msg = msg; mvRe(box); return fn().then(t => { S.msg = t || ''; }).catch(e => { S.msg = e.message || String(e); }).finally(() => { S.busy = false; const b = document.getElementById('plMv'); if (b) mvRe(b); }); };
  // 그 순간의 두 선수를 다시 보고 방향을 재요. keep = 내가 정한 방향은 그대로 두고 그림만
  function mvLook(box, S, m, pts, keep) {
    return mvJob(box, S, keep ? '선수를 나누는 중…' : '실제 움직임을 재는 중…', () => runnerFetch('/moves/look', { ep: box.dataset.ep, t: m.t, ...(pts ? { pts } : {}) }).then(r => {
      m.pic = r.pic; m.picAt = Date.now();
      if (!r.who.length) { if (!keep) throw new Error('이 순간에는 선수를 못 찾았어요. 조금 앞뒤로 옮겨 보세요.'); return ''; }
      if (!keep) { m.t = r.t; m.who = [0, 1].map(i => r.who[i] ? { ...r.who[i], part: m.who[i]?.part || 'all', r: m.who[i]?.r || 150 } : { on: false, x: 540, y: S.d.vy + Math.round(S.d.vh / 2), dx: 0, dy: 0, rot: 0, part: 'all', r: 150 });
        return r.who.length < 2 ? '한 명만 따로 잡혔어요. 두 선수가 엉켜 있으면 조금 앞 순간이 잘 돼요.' : r.trust < 0.3 ? '이 순간은 움직임이 정확하지 않을 수 있어요. 미리보기로 확인해 주세요.' : ''; }
      return ''; }));
  }
  const mvBox = e => { const b = e.target.closest && e.target.closest('#plMv'), S = b && MVS[b.dataset.ep]; return S && S.d && S.list ? [b, S, S.list[S.sel]] : [null]; };
  document.addEventListener('click', e => {
    const [box, S, m] = mvBox(e); if (!box) return; const v = box.querySelector('.mv-vid video'), q = s => e.target.closest(s), id = box.dataset.ep;
    const sl = q('[data-mv-sel]'); if (sl) { S.sel = +sl.dataset.mvSel; S.prev = ''; S.picTry = null; try { v.pause(); v.currentTime = S.list[S.sel].t; } catch {} mvRe(box); return; }
    const st = q('[data-mv-set]'); if (st && m) { const k = st.dataset.mvSet; if (k === 'look') m.look = st.dataset.v; else m.who[+k.slice(4)].part = st.dataset.v; S.prev = ''; mvRe(box); return; }
    const b = q('[data-mv]'); if (!b) return; const act = b.dataset.mv;
    if (act === 'play') { v.paused ? v.play().catch(() => {}) : v.pause(); return; }
    if (act === 'find') { mvJob(box, S, '영상을 훑어 두 선수가 또렷한 순간을 찾는 중… (20초 안팎)', () => runnerFetch('/moves/find', { ep: id }).then(r => {
      const n = r.moves.filter(x => !S.list.some(y => Math.abs(y.t - x.t) < 0.5)); S.list = [...S.list, ...n].sort((a, c) => a.t - c.t).slice(0, 8); S.prev = ''; if (n.length) S.sel = Math.max(0, S.list.indexOf(n[0]));
      return n.length ? `${n.length}곳을 찾았어요. 마음에 안 드는 순간은 빼세요.` : r.moves.length ? '찾은 순간이 이미 다 들어 있어요.' : '두 선수가 따로 또렷하게 보이는 순간을 못 찾았어요. 영상을 멈추고 직접 넣어 보세요.'; })); return; }
    if (act === 'add') { v.pause(); const t = Math.round(v.currentTime * 100) / 100; if (S.list.length >= 8) { S.msg = '한 영상에 8번까지 넣을 수 있어요.'; mvRe(box); return; } if (S.list.some(x => Math.abs(x.t - t) < 0.5)) { S.msg = '이 근처에 이미 있어요.'; mvRe(box); return; }
      const x = { t, hold: 3.4, look: m ? m.look : 'ghost', note: '', who: [] }; S.prev = '';
      mvJob(box, S, '실제 움직임을 재는 중…', () => runnerFetch('/moves/look', { ep: id, t }).then(r => { if (!r.who.length) throw new Error('이 순간에는 선수를 못 찾았어요. 조금 앞뒤로 옮겨 보세요.');
        x.t = r.t; x.pic = r.pic; x.picAt = Date.now(); x.who = [0, 1].map(i => r.who[i] || { on: false, x: 540, y: S.d.vy + Math.round(S.d.vh / 2), dx: 0, dy: 0, rot: 0, part: 'all', r: 150 }); S.list = [...S.list, x].sort((a, c) => a.t - c.t); S.sel = S.list.indexOf(x);
        return r.who.length < 2 ? '한 명만 따로 잡혔어요. 두 선수가 엉켜 있으면 조금 앞 순간이 잘 돼요.' : ''; })); return; }
    if (act === 'reset') { S.list = JSON.parse(S.orig || '[]'); S.sel = 0; S.prev = ''; S.msg = ''; S.picTry = null; mvRe(box); return; }
    if (!m && act !== 'save') return;
    if (act === 'redo') { S.prev = ''; mvLook(box, S, m, m.who.filter(p => p.on).length === 2 ? m.who.map(p => [p.x, p.y]) : null); return; }
    if (act === 'del') { S.list.splice(S.sel, 1); S.sel = Math.max(0, S.sel - 1); S.prev = ''; S.picTry = null; mvRe(box); return; }
    if (act === 'prev') { if (S.prev) { S.prev = ''; mvRe(box); return; }
      mvJob(box, S, '움직임을 그리는 중… (5초 안팎)', () => runnerFetch('/moves/preview', { ep: id, move: mvBare([m])[0] }).then(r => { S.prev = mvUrl(id, r.path, r.at); return ''; })); return; }
    if (act === 'save') mvJob(box, S, '다시 그리기를 시작하는 중…', () => runnerFetch('/run', { ep: id, steps: ['aistyle'], marks: { edits: [], moves: mvBare(S.list) } }).then(() => { S.orig = mvSig(S.list); toast('예상 동작을 넣어 다시 그려요 (Claude 없이).'); runnerRefresh(); return ''; }));
  });
  document.addEventListener('input', e => {
    const [box, S, m] = mvBox(e); if (!box) return; const d = e.target.dataset;
    if (d.mvSeek != null) { const v = box.querySelector('.mv-vid video'); v.pause(); v.currentTime = +e.target.value; return; }
    if (d.mvOn != null && m) { const o = m.who[1 - +d.mvOn]; if (!e.target.checked && !o.on) { e.target.checked = true; S.msg = '적어도 한 선수는 있어야 해요.'; } else m.who[+d.mvOn].on = e.target.checked; S.prev = ''; mvRe(box); return; }
    const k = d.mvF; if (!k || !m) return;
    if (k === 'note') m.note = e.target.value; else if (k === 'hold') m.hold = +e.target.value; else m.who[+k.slice(-1)][k.slice(0, -1)] = +e.target.value;
    const o = e.target.parentElement.querySelector('output'); if (o) o.textContent = e.target.value + (k === 'hold' ? '초' : '°');
    const sv = box.querySelector('[data-mv-stage] svg'); if (sv) sv.outerHTML = mvArrows(m);
  });
  document.addEventListener('change', e => { const [box, S, m] = mvBox(e); if (box && m && e.target.dataset.mvF) { S.prev = ''; mvRe(box); } });
  document.addEventListener('pointerdown', e => {
    const st = e.target.closest && e.target.closest('[data-mv-stage]'); if (!st) return; const [box, S, m] = mvBox(e); if (!box || !m || S.busy || S.prev) return; e.preventDefault();
    const pt = ev => { const R = st.getBoundingClientRect(); return [Math.round(Math.min(1080, Math.max(0, (ev.clientX - R.left) / R.width * 1080))), Math.round(Math.min(S.d.vy + S.d.vh, Math.max(S.d.vy, (ev.clientY - R.top) / R.height * 1920)))]; };
    const p0 = pt(e), c = m.who.flatMap((p, i) => p.on ? [{ i, w: 'end', d: Math.hypot(p.x + p.dx - p0[0], p.y + p.dy - p0[1]) - 1 }, { i, w: 'dot', d: Math.hypot(p.x - p0[0], p.y - p0[1]) }] : []).sort((a, b) => a.d - b.d)[0]; if (!c || c.d > 130) return;
    const p = m.who[c.i]; st.setPointerCapture(e.pointerId);
    const mv = ev => { const [x, y] = pt(ev); if (c.w === 'end') { p.dx = Math.max(-500, Math.min(500, x - p.x)); p.dy = Math.max(-500, Math.min(500, y - p.y)); if (Math.hypot(p.dx, p.dy) < 30) p.dx = p.dy = 0; } else { p.x = x; p.y = y; } const s = st.querySelector('svg'); if (s) s.outerHTML = mvArrows(m); };
    const up = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', up); st.removeEventListener('pointercancel', up); if (c.w === 'dot') mvLook(box, S, m, m.who.filter(q => q.on).map(q => [q.x, q.y]), true); else mvRe(box); };
    st.addEventListener('pointermove', mv); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  });
  const sfxBox = e => { const box = e.target.closest && e.target.closest('#plSfx'); return box && SFXS[box.dataset.ep] && SFXS[box.dataset.ep].d ? [box, SFXS[box.dataset.ep]] : [null, null]; };
  const sfxRe = (box, S) => { S.dirty = JSON.stringify(S.list) !== S.orig; S.msg = ''; box.dataset.k = ''; ytSfxMount(); };
  document.addEventListener('click', e => {
    const [box, S] = sfxBox(e); if (!box) return; const v = box.querySelector('#plSfxVid'), q = s => e.target.closest(s), now = () => Math.round((v ? v.currentTime : 0) * 10) / 10;
    const tl = q('.sfx-tl'); if (tl && v) { const R = tl.getBoundingClientRect(); try { v.currentTime = Math.max(0, (e.clientX - R.left) / R.width * (S.d.dur || v.duration || 0)); } catch {} return; }
    const pk = q('[data-sfx-pick]'); if (pk) { S.sel = pk.dataset.sfxPick; sfxPlay(S.sel); box.dataset.k = ''; ytSfxMount(); return; }
    const b = q('[data-sfx]'); if (!b) return; const act = b.dataset.sfx, i = +b.dataset.i;
    if (act === 'play' && v) { v.paused ? v.play().catch(() => {}) : v.pause(); return; }
    if (act === 'add') { S.list.push({ n: S.sel, t: Math.min(now(), Math.max(0, S.d.dur - 0.1)), v: 1 }); S.list.sort((a, c) => a.t - c.t); sfxRe(box, S); return; }
    if (act === 'now' && S.list[i]) { S.list[i].t = now(); S.list.sort((a, c) => a.t - c.t); sfxRe(box, S); return; }
    if (act === 'del') { S.list.splice(i, 1); sfxRe(box, S); return; }
    if (act === 'hear' && S.list[i] && v) { try { v.currentTime = Math.max(0, S.list[i].t - 0.8); } catch {} S.hear = true; const hb = box.querySelector('[data-sfx-hear]'); if (hb) hb.checked = true; v.play().catch(() => {}); return; }
    if (act === 'reset') { S.list = JSON.parse(S.orig || '[]'); sfxRe(box, S); return; }
    if (act === 'save') { const epId = box.dataset.ep; S.busy = true; S.msg = ''; box.dataset.k = ''; ytSfxMount();
      runnerFetch('/run', { ep: epId, steps: ['aistyle'], marks: { edits: [], sfx: S.list } }).then(() => { S.dirty = false; S.orig = JSON.stringify(S.list); S.busy = false; toast('효과음 넣어 다시 그려요 (Claude 없이, 1분 안팎).'); return runnerRefresh(); })
        .catch(err => { S.busy = false; S.msg = err.message; box.dataset.k = ''; ytSfxMount(); }); }
  });
  document.addEventListener('change', e => {
    const [box, S] = sfxBox(e); if (!box) return; const d = e.target.dataset;
    if (d.sfxHear != null) { S.hear = e.target.checked; return; }
    if (d.sfxT != null && S.list[+d.sfxT]) { S.list[+d.sfxT].t = Math.round(Math.min(S.d.dur - 0.1, Math.max(0, +e.target.value || 0)) * 10) / 10; S.list.sort((a, c) => a.t - c.t); sfxRe(box, S); return; }
    if (d.sfxN != null && S.list[+d.sfxN]) { S.list[+d.sfxN].n = e.target.value; sfxPlay(e.target.value, S.list[+d.sfxN].v); sfxRe(box, S); return; }
    if (d.sfxV != null && S.list[+d.sfxV]) { S.list[+d.sfxV].v = +e.target.value; sfxPlay(S.list[+d.sfxV].n, S.list[+d.sfxV].v); sfxRe(box, S); return; }
    if (d.sfxFile != null) { const files = [...(e.target.files || [])]; if (!files.length) return; S.msg = `내 소리 ${files.length}개 올리는 중…`; box.dataset.k = ''; ytSfxMount();
      files.reduce((p, f) => p.then(() => fetch(`${RUNNER}/sfxup?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f }).then(r => r.json().then(j => { if (!r.ok) throw new Error(j.error || r.status); S.sel = j.id; }))), Promise.resolve())
        .then(() => { S.msg = '올렸어요. 이제 골라서 넣으세요.'; sfxLib(true); }).catch(err => { S.msg = '못 올렸어요: ' + (err.message || err); box.dataset.k = ''; ytSfxMount(); }); }
  });

  // ===== 1차 컷 장면 편집기 (실행기 api 110): 장면마다 화면 위치(끌기)·확대·시작/끝·빼기를 내가 정해요 → 1차 컷만 다시 그리기 (Claude 없이) =====
  // 미리보기 = 핸드폰 화면 그대로 (1080×1920 틀, 경기 화면 칸 cutBox) + 유튜브 쇼츠 버튼·제목 자리를 겹쳐 봐요
  const CES = {};
  const CE_ROLE = { intro: '인트로', outro: '아웃트로', slow: '슬로우', setup: '준비', main: '본 장면', hook: '후크', reveal: '반전', reaction: '반응' };
  const ceT = x => { x = Math.max(0, +x || 0); return Math.floor(x / 60) + ':' + (x % 60).toFixed(1).padStart(4, '0'); };
  const ceFrame = (epId, t) => `${RUNNER}/cutframe?ep=${encodeURIComponent(epId)}&t=${(Math.round(Math.max(0, t) * 10) / 10).toFixed(1)}`;
  const ceLen = c => (c.b - c.a) / Math.min(1, Math.max(0.1, +c.speed || 1));
  function ytCutEdMount() {
    const box = document.getElementById('plCutEd'); if (!box) return;
    const epId = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return;
    const o = ((ep.steps || []).find(x => x.id === 'aicut') || {}).outputs || [], js = o.find(x => x.path === '편집/AI컷.json' && x.exists); if (!js) return;
    const S = CES[epId] || (CES[epId] = { m: null, plan: null, ed: null, sel: 0, ui: true });
    if (S.m !== js.mtime) { S.m = js.mtime; S.plan = null;
      fetch(`${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent('편집/AI컷.json')}&t=${js.mtime || ''}`).then(r => r.json()).then(p => {
        S.plan = p; S.ed = p.cuts.map(c => ({ a: +c.a, b: +c.b, speed: +c.speed || 1, role: c.role || '', zoom: +c.zoom || 1, panX: c.panX == null ? 0.5 : +c.panX, panY: c.panY == null ? 0.5 : +c.panY, del: false, t: null }));
        S.sel = Math.min(S.sel, S.ed.length - 1); box.dataset.k = ''; ytCutEdMount(); }).catch(() => { box.innerHTML = '<p class="pl-error">컷 정보를 못 불러왔어요. 새로고침해 주세요.</p>'; });
    }
    if (!S.ed) return;
    const key = JSON.stringify([S.m, S.sel, S.ed, S.ui, !!ep.running]); if (box.dataset.k === key) return; box.dataset.k = key;
    const B = ep.cutBox || { w: 1080, h: 1920, vy: 470, vh: 970, vx: 0, vw: 1080 }, c = S.ed[S.sel], t = c.t != null ? c.t : (c.a + c.b) / 2;
    const changed = S.ed.some((e, i) => { const p = S.plan.cuts[i]; return e.del || Math.abs(e.a - p.a) > 0.005 || Math.abs(e.b - p.b) > 0.005 || Math.abs(e.zoom - (+p.zoom || 1)) > 0.001 || Math.abs(e.panX - (p.panX == null ? 0.5 : +p.panX)) > 0.001 || Math.abs(e.panY - (p.panY == null ? 0.5 : +p.panY)) > 0.001; });
    const total = S.ed.filter(e => !e.del).reduce((s, e) => s + ceLen(e), 0), pc = (v, of) => (v / of * 100).toFixed(3) + '%';
    const ui = S.ui ? `<div aria-hidden="true" style="position:absolute;left:${pc(940, 1080)};top:${pc(980, 1920)};width:${pc(110, 1080)};height:${pc(720, 1920)};border:1px dashed rgba(255,255,255,.55);border-radius:8px;background:rgba(255,255,255,.08);pointer-events:none"></div>
      <div aria-hidden="true" style="position:absolute;left:${pc(40, 1080)};top:${pc(1560, 1920)};width:${pc(860, 1080)};height:${pc(250, 1920)};border:1px dashed rgba(255,255,255,.55);border-radius:8px;background:rgba(255,255,255,.08);pointer-events:none"></div>` : '';
    box.innerHTML = `<details class="pl-peek" open><summary><b>장면 직접 고르기</b> · 위치·확대·길이를 정해요 (핸드폰 화면 그대로)</summary>
      <div class="ce-strip" role="listbox" aria-label="장면 목록" style="display:flex;gap:8px;overflow-x:auto;padding:8px 0">${S.ed.map((e, i) => `<button type="button" role="option" aria-selected="${i === S.sel}" data-ce-sel="${i}" style="flex:0 0 auto;width:88px;padding:4px;border-radius:8px;border:2px solid ${i === S.sel ? 'var(--accent,#ff5a5a)' : 'var(--line)'};background:var(--panel,#111);color:inherit;opacity:${e.del ? .4 : 1};cursor:pointer;text-align:left">
        <img src="${esc(ceFrame(epId, (e.a + e.b) / 2))}" alt="" loading="lazy" style="width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:4px;display:block"><span class="small" style="display:block;margin-top:3px"><b>${i + 1}</b> ${esc(CE_ROLE[e.role] || e.role || '장면')}${e.speed < 1 ? ' · 슬로우' : ''}<br>${e.del ? '뺌' : ceLen(e).toFixed(1) + '초'}${e.zoom > 1.01 ? ` · ${e.zoom.toFixed(1)}배` : ''}</span></button>`).join('')}</div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start">
        <figure style="margin:0;width:min(270px,80vw)"><div class="ce-phone" style="position:relative;aspect-ratio:9/16;background:#000;border-radius:18px;overflow:hidden;border:6px solid #222;box-shadow:0 8px 30px rgba(0,0,0,.4)">
          <div class="ce-box" data-ce-drag style="position:absolute;left:${pc(B.vx, B.w)};top:${pc(B.vy, B.h)};width:${pc(B.vw, B.w)};height:${pc(B.vh, B.h)};overflow:hidden;cursor:grab;touch-action:none;background:#111;opacity:${c.del ? .35 : 1}">
            <img class="ce-img" alt="원본 ${ceT(t)} 장면" draggable="false" src="${esc(ceFrame(epId, t))}" style="position:absolute;left:0;top:0;max-width:none;user-select:none;pointer-events:none"></div>${ui}</div>
          <figcaption class="small" style="margin-top:6px">화면을 <b>끌어서</b> 위치를, 아래 막대로 <b>확대</b>를 정해요.${S.ui ? ' 점선 = 유튜브 버튼·제목 자리' : ''}</figcaption></figure>
        <div style="flex:1;min-width:240px;display:grid;gap:12px">
          <p style="margin:0"><b>${S.sel + 1}번 장면</b> · ${esc(CE_ROLE[c.role] || c.role || '장면')}${c.speed < 1 ? ` · 슬로우 ×${c.speed}` : ''} · 원본 ${ceT(c.a)}~${ceT(c.b)} · 영상에서 <b>${ceLen(c).toFixed(1)}초</b></p>
          <label class="small" style="display:grid;gap:4px"><span><b>확대</b> <output data-ce-zout>${c.zoom.toFixed(2)}배</output></span>
            <input type="range" min="1" max="3" step="0.05" value="${c.zoom}" data-ce-zoom aria-label="확대 배율"></label>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${[1, 1.3, 1.6, 2, 2.5].map(z => `<button type="button" class="btn ghost" data-ce-zset="${z}">${z}배</button>`).join('')}<button type="button" class="btn ghost" data-ce-center>가운데로</button></div>
          ${['a', 'b'].map(k => `<div class="small" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b style="width:28px">${k === 'a' ? '시작' : '끝'}</b>
            ${[-0.5, -0.1].map(d => `<button type="button" class="btn ghost" data-ce-nudge="${k}:${d}">${d}</button>`).join('')}
            <input type="number" class="pl-input" step="0.1" min="0" value="${c[k].toFixed(1)}" data-ce-time="${k}" aria-label="${k === 'a' ? '시작' : '끝'} (원본 초)" style="width:86px">
            ${[0.1, 0.5].map(d => `<button type="button" class="btn ghost" data-ce-nudge="${k}:${d}">+${d}</button>`).join('')}<button type="button" class="btn ghost" data-ce-peek="${k}">이 순간 보기</button></div>`).join('')}
          <label class="small" style="display:grid;gap:4px"><span><b>보는 순간</b> ${ceT(t)} (화면 잡기는 장면 전체에 똑같이 적용돼요)</span>
            <input type="range" min="${c.a}" max="${c.b}" step="0.1" value="${t}" data-ce-t aria-label="미리보기 순간"></label>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn ghost" data-ce-del>${c.del ? '다시 넣기' : '이 장면 빼기'}</button>
            <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-ce-ui ${S.ui ? 'checked' : ''}>유튜브 화면 겹쳐 보기</label></div>
        </div></div>
      <p style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px"><button type="button" class="btn primary" data-ce-go ${!changed || ep.running ? 'disabled' : ''}>이대로 1차 컷 다시 그리기</button>
        <button type="button" class="btn ghost" data-ce-reset ${changed ? '' : 'disabled'}>처음대로</button>
        <span class="small">전체 ${total.toFixed(1)}초 · ${ep.running ? '다른 단계가 도는 중이에요.' : changed ? 'Claude 없이 1차 컷만 다시 그려요 (1~2분). 길이를 바꾸면 스타일·자막은 다시 해야 해요.' : '바꾼 게 없어요.'}</span></p></details>`;
    ceLayout(box, S);
    const img = box.querySelector('.ce-img'); if (img && !img.complete) img.addEventListener('load', () => ceLayout(box, S), { once: true });
  }
  // 고른 확대·위치대로 원본 사진을 경기 화면 칸 안에 놓아요 (실행기 renderCut 과 같은 계산: 칸을 꽉 채운 뒤 zoom 배, 남는 만큼 panX·panY 비율로 밀기)
  function ceLayout(box, S) {
    const c = S.ed[S.sel], fb = box.querySelector('.ce-box'), img = box.querySelector('.ce-img'); if (!fb || !img || !img.naturalWidth) return;
    const BW = fb.clientWidth, BH = fb.clientHeight, s = Math.max(BW / img.naturalWidth, BH / img.naturalHeight) * c.zoom, w = img.naturalWidth * s, h = img.naturalHeight * s;
    img.style.width = w + 'px'; img.style.height = h + 'px'; img.style.left = -(w - BW) * c.panX + 'px'; img.style.top = -(h - BH) * c.panY + 'px';
    S.span = [w - BW, h - BH];
  }
  const ceS = box => box && CES[box.dataset.ep] && CES[box.dataset.ep].ed ? CES[box.dataset.ep] : null;
  const ceRe = box => { box.dataset.k = ''; ytCutEdMount(); };
  document.addEventListener('click', e => {
    const box = e.target.closest && e.target.closest('#plCutEd'), S = ceS(box); if (!S) return;
    const c = S.ed[S.sel], q = s => e.target.closest(s);
    if (q('[data-ce-sel]')) { S.sel = +q('[data-ce-sel]').dataset.ceSel; ceRe(box); return; }
    if (q('[data-ce-zset]')) { c.zoom = +q('[data-ce-zset]').dataset.ceZset; ceRe(box); return; }
    if (q('[data-ce-center]')) { c.panX = 0.5; c.panY = 0.5; ceRe(box); return; }
    if (q('[data-ce-del]')) { c.del = !c.del; ceRe(box); return; }
    if (q('[data-ce-peek]')) { c.t = q('[data-ce-peek]').dataset.cePeek === 'a' ? c.a : Math.max(c.a, c.b - 0.1); ceRe(box); return; }
    if (q('[data-ce-nudge]')) { const [k, d] = q('[data-ce-nudge]').dataset.ceNudge.split(':'); ceSetTime(c, k, c[k] + +d); c.t = k === 'a' ? c.a : Math.max(c.a, c.b - 0.1); ceRe(box); return; }
    if (q('[data-ce-reset]')) { S.m = null; ytCutEdMount(); return; }
    const go = q('[data-ce-go]'); if (go) { const epId = box.dataset.ep, timing = S.ed.some((x, i) => x.del || Math.abs(x.a - S.plan.cuts[i].a) > 0.005 || Math.abs(x.b - S.plan.cuts[i].b) > 0.005);
      const later = ((runnerData.episodes || []).find(x => x.ep === epId)?.steps || []).some(x => ['aistyle', 'aisubs', 'aibrand'].includes(x.id) && x.status === 'done');
      if (later && !confirm(timing ? '장면 길이가 바뀌어서 스타일·자막·인트로아웃트로를 다시 해야 해요. 계속할까요?' : '1차 컷을 다시 그리면 스타일 입히기부터 다시 해야 영상에 반영돼요 (글·자막은 그대로). 계속할까요?')) return;
      go.disabled = true;
      runnerFetch('/cutedit', { ep: epId, cuts: S.ed.map(x => ({ a: x.a, b: x.b, zoom: x.zoom, panX: x.panX, panY: x.panY, del: x.del })) })
        .then(() => runnerFetch('/run', { ep: epId, steps: ['aicut'], redraw: true })).then(() => { toast('고른 화면대로 1차 컷을 다시 그려요 (1~2분).'); S.m = null; return runnerRefresh(); })
        .catch(err => { go.disabled = false; toast(err.message); });
    }
  });
  function ceSetTime(c, k, v) { v = Math.round(Math.max(0, +v || 0) * 10) / 10; if (k === 'a') c.a = Math.min(v, c.b - 0.3); else c.b = Math.max(v, c.a + 0.3); c.a = Math.round(c.a * 10) / 10; c.b = Math.round(c.b * 10) / 10; }
  document.addEventListener('input', e => {
    const box = e.target.closest && e.target.closest('#plCutEd'), S = ceS(box); if (!S) return;
    const c = S.ed[S.sel], d = e.target.dataset;
    // 막대를 끄는 동안은 화면만 바꾸고(다시 그리면 막대가 놓쳐요), 손을 떼면(change) 다시 그려요
    if (d.ceZoom != null) { c.zoom = +e.target.value; const o = box.querySelector('[data-ce-zout]'); if (o) o.textContent = c.zoom.toFixed(2) + '배'; ceLayout(box, S); return; }
    if (d.ceT != null) { c.t = +e.target.value; clearTimeout(S.tt); S.tt = setTimeout(() => { const img = box.querySelector('.ce-img'); if (img) { img.onload = () => ceLayout(box, S); img.src = ceFrame(box.dataset.ep, c.t); } }, 200); return; }
    if (d.ceUi != null) { S.ui = e.target.checked; ceRe(box); return; }
  });
  document.addEventListener('change', e => {
    const box = e.target.closest && e.target.closest('#plCutEd'), S = ceS(box); if (!S) return;
    if (e.target.dataset.ceZoom != null || e.target.dataset.ceT != null) { ceRe(box); return; }
    if (!e.target.dataset.ceTime) return;
    const c = S.ed[S.sel], k = e.target.dataset.ceTime; ceSetTime(c, k, e.target.value); c.t = k === 'a' ? c.a : Math.max(c.a, c.b - 0.1); ceRe(box);
  });
  // 끌어서 위치 잡기 (마우스·손가락): 움직인 만큼 반대로 밀어요 → panX·panY
  document.addEventListener('pointerdown', e => {
    const fb = e.target.closest && e.target.closest('[data-ce-drag]'), box = fb && fb.closest('#plCutEd'), S = ceS(box); if (!S) return;
    const c = S.ed[S.sel], x0 = e.clientX, y0 = e.clientY, p0 = [c.panX, c.panY], sp = S.span || [0, 0]; fb.setPointerCapture(e.pointerId); fb.style.cursor = 'grabbing';
    const mv = ev => { if (sp[0] > 0) c.panX = Math.min(1, Math.max(0, p0[0] - (ev.clientX - x0) / sp[0])); if (sp[1] > 0) c.panY = Math.min(1, Math.max(0, p0[1] - (ev.clientY - y0) / sp[1])); ceLayout(box, S); };
    const up = () => { fb.removeEventListener('pointermove', mv); fb.removeEventListener('pointerup', up); fb.removeEventListener('pointercancel', up); fb.style.cursor = 'grab'; ceRe(box); };
    fb.addEventListener('pointermove', mv); fb.addEventListener('pointerup', up); fb.addEventListener('pointercancel', up); e.preventDefault();
  });

  // 인트로·아웃트로 장면 막대 ↔ 미리보기 화면·글자 맞추기. 인트로는 2.2초가 들어가게, 아웃트로(멈춘 장면 0.2초 / 움직이는 3.2초)도 끝을 넘지 않게
  const brTime = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  function brAtSync(box, ep) {
    const D = ytBrandDraft(ep), replay = isReplayOutro(ep.brandLook, D.styles.outro);
    const replayVideo = box.querySelector('[data-br-replay]');
    if (replayVideo) {
      replayVideo.style.display = D.at.outro == null ? '' : 'none';
      const t = D.at.intro ?? 0;
      if (replayVideo.duration > 0 && Math.abs(replayVideo.currentTime - t) > 0.05) replayVideo.currentTime = t;
    }
    for (const [id, k] of [['in', 'intro'], ['out', 'outro']]) {
      const r = box.querySelector(`[data-br-at="${id}"]`), v = box.querySelector(`[data-br="${id}"] video:not([data-br-replay])`), lab = box.querySelector(`[data-br-at-lab="${id}"]`); if (!r || !v || !(v.duration > 0)) continue;
      const need = id === 'in' ? 2.2 : D.styles.outro === 'legacy' && !replay ? 0.2 : 3.2, max = Math.max(0, Math.floor((v.duration - need) * 10) / 10), my = D.at[k];
      const t = my == null ? (id === 'in' ? 0 : max) : Math.min(max, Math.max(0, +my));
      r.max = String(max); r.value = String(t);
      if (Math.abs(v.currentTime - Math.max(0.05, t)) > 0.05) v.currentTime = Math.max(0.05, t);
      if (lab) lab.textContent = my == null ? (id === 'in' ? '맨 앞 (기본)' : replay ? '인트로 장면 다시 보기' : '맨 끝 (기본)') : `${brTime(t)} ${id === 'in' ? '부터 2.2초' : D.styles.outro === 'legacy' && !replay ? '장면에서 멈춤' : '부터 3.2초'}`;
      const rb = box.querySelector(`[data-br-at-reset="${id}"]`); if (rb) rb.hidden = my == null;
    }
  }
  // 글을 PPT처럼 (실행기 api 177): 끌어서 옮기기 · 오른쪽 아래 점으로 크기 · 세로쓰기 · 위에서 내려오기. 자리는 1080x1920 가운데 기준 (실행기 put 과 같은 값)
  const BR_EL = { i1: '인트로 첫 줄', i2: '인트로 둘째 줄', o1: '아웃트로 첫 줄', o2: '아웃트로 둘째 줄', cta: '구독 줄' }, BR_K = {};
  const brFontK = css => { if (BR_K[css]) return BR_K[css]; const d = document.createElement('span'); d.style.cssText = css + 'position:absolute;visibility:hidden;white-space:nowrap;line-height:normal;font-size:200px'; d.textContent = '가A'; document.body.appendChild(d); const k = d.getBoundingClientRect().height / 200; d.remove(); return k > 0.8 && k < 2 ? (BR_K[css] = k) : 1.2; };
  const brEpOf = box => (runnerData && runnerData.episodes || []).find(x => x.ep === box.dataset.ep);
  function brTools(box, ep, ok) {
    const T = box.querySelector('[data-br-tools]'); if (!T) return;
    if (!ok) { T.innerHTML = runnerApi < 177 ? '<p class="small" style="margin-top:12px">글을 끌어서 옮기고 크기를 바꾸려면 위 "실행기 업데이트"를 눌러 주세요.</p>' : ''; return; }
    const k = box._sel, g = k && box._geo[k], D = ytBrandDraft(ep), moved = Object.keys(D.lay).length, act = document.activeElement;
    if (g && act && T.contains(act) && act.matches('input[type=range]') && T.dataset.sel === k) { const o = T.querySelector('output'); if (o) o.textContent = g.s; return; }   // 막대를 끄는 동안은 다시 안 그려요
    T.dataset.sel = k || '';
    const chip = (a, on, name) => `<button type="button" class="pl-chip ${on ? 'on' : ''}" aria-pressed="${on}" data-br-act="${a}">${name}</button>`;
    T.innerHTML = `<div class="br-tools">${!g ? '<b>글을 눌러서 고르세요</b><span class="small">끌면 옮겨지고, 고른 글의 오른쪽 아래 점을 끌면 크기가 바뀌어요.</span>' : `<b>${BR_EL[k]}</b>
      <label class="small" style="display:grid;gap:4px">글자 크기 <output>${g.s}</output><input type="range" data-br-s min="30" max="420" step="2" value="${g.s}" aria-label="글자 크기"></label>
      <div><span class="small">방향</span><div class="pl-chips">${chip('h', !g.v, '가로쓰기')}${chip('v', g.v, '세로쓰기 (위 → 아래)')}</div></div>
      <div><span class="small">나오는 움직임</span><div class="pl-chips">${chip('pop', g.m !== 'down', '제자리에서 톡')}${chip('down', g.m === 'down', '위에서 내려오기')}</div></div>
      <div class="pl-chips">${chip('mid', false, '가로 가운데로')}${D.lay[k] ? chip('reset', false, '이 글 원래대로') : ''}</div>`}
      ${moved ? '<button type="button" class="pl-link" data-br-act="resetAll" style="justify-self:start">모든 글 원래 자리로</button>' : ''}</div>`;
  }
  function brEdBind(box) {
    if (box.dataset.edBound) return; box.dataset.edBound = '1';
    const D = () => { const ep = brEpOf(box); return ep && runnerApi >= 177 && !ep.running ? ytBrandDraft(ep) : null; };
    const own = k => { const d = D(); if (!d || !box._geo?.[k]) return null; return d.lay[k] || (d.lay[k] = { ...box._geo[k] }); };
    const clamp = (x, a, b) => Math.round(Math.min(b, Math.max(a, x)));
    box.addEventListener('pointerdown', e => { const ph = e.target.closest('[data-br]'); if (!ph || !D()) return; const el = e.target.closest('[data-br-el]');
      if (!el) { if (box._sel) { box._sel = ''; ytBrPrevMount(); } return; }
      e.preventDefault(); const k = el.dataset.brEl, size = !!e.target.closest('[data-br-size]'), R = ph.getBoundingClientRect(), f = 1080 / R.width, g = { ...box._geo[k] }, x0 = e.clientX, y0 = e.clientY;
      const cx = R.left + g.x / f, cy = R.top + g.y / f, d0 = Math.max(12, Math.hypot(x0 - cx, y0 - cy)); box._sel = k; let on = false;
      const mv = ev => { if (ev.pointerId !== e.pointerId) return; if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; on = true; const l = own(k); if (!l) return;
        if (size) l.s = clamp(g.s * Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0, 30, 420);
        else { l.x = clamp(g.x + (ev.clientX - x0) * f, 0, 1080); l.y = clamp(g.y + (ev.clientY - y0) * f, 0, 1920); if (Math.abs(l.x - 540) < 16) l.x = 540; ph.classList.toggle('br-mid', l.x === 540); }
        ytBrPrevMount(); };
      const up = ev => { if (ev.pointerId !== e.pointerId) return; for (const [n, h] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(n, h); ph.classList.remove('br-mid'); ytBrPrevMount(); box.querySelector(`[data-br-el="${k}"]`)?.focus({ preventScroll: true }); };
      for (const [n, h] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) window.addEventListener(n, h);
      ytBrPrevMount(); });
    box.addEventListener('keydown', e => { const el = e.target.closest('[data-br-el]'); if (!el) return; const k = el.dataset.brEl, n = e.shiftKey ? 40 : 8, dx = { ArrowLeft: -n, ArrowRight: n }[e.key] || 0, dy = { ArrowUp: -n, ArrowDown: n }[e.key] || 0, pick = e.key === 'Enter' || e.key === ' ';
      if (!dx && !dy && !pick) return; e.preventDefault(); box._sel = k; if (!pick) { const l = own(k); if (!l) return; l.x = clamp(l.x + dx, 0, 1080); l.y = clamp(l.y + dy, 0, 1920); } ytBrPrevMount(); box.querySelector(`[data-br-el="${k}"]`)?.focus({ preventScroll: true }); });
    box.addEventListener('input', e => { if (!e.target.matches('[data-br-s]') || !box._sel) return; const l = own(box._sel); if (l) { l.s = +e.target.value; ytBrPrevMount(); } });
    box.addEventListener('click', e => { const b = e.target.closest('[data-br-act]'), d = b && D(); if (!d) return; const a = b.dataset.brAct, k = box._sel;
      if (a === 'resetAll') { d.lay = {}; ytBrPrevMount(); return; } if (!k) return;
      if (a === 'reset') delete d.lay[k]; else { const l = own(k); if (!l) return; if (a === 'h' || a === 'v') l.v = a === 'v'; else if (a === 'mid') l.x = 540; else l.m = a; }
      ytBrPrevMount();
      if (a === 'down' || a === 'pop') box.querySelector(`[data-br-el="${k}"]`)?.animate(a === 'down' ? [{ translate: `0 -${box.querySelector('[data-br]').clientHeight}px` }, { translate: '0 0' }] : [{ scale: 1.3 }, { scale: 1 }], { duration: a === 'down' ? 260 : 140 }); });
  }
  function ytBrPrevMount() {
    const box = document.getElementById('plBrPrev'); if (!box) return;
    const epId = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return;
    const step = id => (ep.steps || []).find(x => x.id === id) || {}, has = (id, r) => (step(id).outputs || []).find(o => o.path === r && o.exists);
    const fileUrl = (r, m) => `${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent(r)}&t=${m || ''}`;
    const cut = has('aicut', '편집/AI1차컷.mp4'), main = has('aisubs', '편집/AI완성.mp4') || has('aistyle', '편집/AI스타일본.mp4'), done = step('aibrand').status === 'done';
    const fin = has('aibrand', '편집/AI최종.mp4'), fm = fin && fin.mtime;
    if (done && (!BRJ[epId] || BRJ[epId].m !== fm)) { BRJ[epId] = { m: fm, j: null }; fetch(fileUrl('편집/AI인트로아웃트로.json', Date.now())).then(r => r.ok ? r.json() : null).then(j => { BRJ[epId].j = j; ytBrPrevMount(); }).catch(() => {}); }
    brEdBind(box);
    const L = ep.brandLook || {}, LK = ytBrandDraft(ep).look, tape = '#' + (LK.tape || L.tape || 'D3242E'), cream = '#' + (LK.text || L.cream || 'FFFFFF'), tapeTxt = '#' + (!LK.text && L.tapeText ? L.tapeText : (LK.text || L.cream || 'FFFFFF')), Y = '#' + (L.yellow || 'FFD600'), R = '#' + (L.tapeText ? (L.yellow || '2ED47A') : (L.red || 'FF3B30'));
    const styles = ytBrandDraft(ep).styles, atOk = runnerApi >= 90, replay = isReplayOutro(L, styles.outro);
    const key = runnerApi + '|' + (cut && cut.mtime) + '|' + (main && main.mtime) + '|' + styles.intro + '|' + styles.outro + '|' + replay + '|' + introStOf(ep).id + '|' + (outroMov(ep) ? outroStOf(ep).id : '');
    if (box.dataset.k !== key) {
      box.dataset.k = key;
      const frame = (o, f, css, reprise = false) => o ? `<video ${reprise ? "data-br-replay" : ""} muted playsinline preload="auto" data-br-f="${f}" src="${esc(fileUrl(o.path, o.mtime))}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;${css}"></video>` : '';
      const phone = (id, lab, bg) => `<figure style="margin:0;width:${runnerApi >= 177 ? 'min(300px,47%)' : 'min(240px,44%)'}"><div data-br="${id}" style="position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden;container-type:inline-size;border:1px solid var(--line)">${bg}<div data-br-layer style="position:absolute;inset:0"></div></div><figcaption class="small" style="text-align:center;margin-top:4px">${lab}</figcaption>${atOk ? `<div style="display:grid;gap:2px;margin-top:6px"><span class="small"><b style="color:var(--text)">장면 고르기</b> — 막대를 밀어서 골라요</span><input type="range" data-br-at="${id}" min="0" max="0" step="0.1" value="0" aria-label="${id === 'in' ? '인트로' : '아웃트로'} 장면 고르기" style="width:100%;accent-color:var(--pc,#e11d48)"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><span class="small" data-br-at-lab="${id}"></span><button type="button" class="pl-link" data-br-at-reset="${id}">기본으로</button></div></div>` : ''}</figure>`;
      const introPhone = o => { const D = ytBrandDraft(ep); return `<figure style="margin:0;width:min(300px,47%)"><div style="position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden;border:1px solid var(--line)"><video data-intropv muted loop autoplay playsinline controls aria-label="인트로 미리보기" style="position:absolute;inset:0;width:100%;height:100%"></video></div><figcaption class="small" style="text-align:center;margin-top:4px">인트로 · ${o.name} (2.2초)</figcaption><p class="small" data-intropv-msg role="status" style="text-align:center;margin:2px 0 6px"></p>
        ${o.scenes.map((n, i) => `<div style="display:grid;gap:2px;margin-top:8px"><span class="small"><b style="color:var(--text)">${n}</b> <span data-is-lab="${i}"></span></span><input type="range" data-is-t="${i}" min="0" max="${D.ist.scenes[i]?.t ?? 0}" step="0.1" value="${D.ist.scenes[i]?.t ?? 0}" aria-label="${n} 고르기" style="width:100%;accent-color:var(--pc,#e11d48)">${o.id === 'pick3' ? '' : `<label class="small" style="display:flex;gap:6px;align-items:center">왼쪽<input type="range" data-is-x="${i}" min="0" max="1" step="0.05" value="${D.ist.scenes[i]?.x ?? 0.5}" aria-label="${n} 좌우 위치" style="flex:1;min-width:0">오른쪽</label>`}</div>`).join('')}<button type="button" class="pl-link" data-is-reset style="margin-top:6px">장면 자동으로</button></figure>`; };
      const outroPhone = o => `<figure style="margin:0;width:min(300px,47%)"><div style="position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden;border:1px solid var(--line)"><video data-outropv muted loop autoplay playsinline controls aria-label="아웃트로 미리보기" style="position:absolute;inset:0;width:100%;height:100%"></video></div><figcaption class="small" style="text-align:center;margin-top:4px">아웃트로 · ${o.name} (3.2초)</figcaption><p class="small" data-outropv-msg role="status" style="text-align:center;margin:2px 0 6px"></p>
        ${o.id === 'recall' ? '' : `<div style="display:grid;gap:2px;margin-top:8px"><span class="small"><b style="color:var(--text)">마지막 얼굴</b> <span data-os-lab></span></span><input type="range" data-os-t min="0" max="${ytBrandDraft(ep).at.outro ?? 0}" step="0.1" value="${ytBrandDraft(ep).at.outro ?? 0}" aria-label="아웃트로 장면 고르기" style="width:100%;accent-color:var(--pc,#e11d48)"></div><button type="button" class="pl-link" data-os-reset style="margin-top:6px">장면 자동으로</button>`}</figure>`;
      box.innerHTML = `<p class="small" style="margin:14px 0 6px"><b style="color:var(--text)">미리보기</b> — 선택한 스타일과 입력 문구의 배치예요. 실제 영상은 움직이며, 재생 중인 장면에 따라 화면이 달라져요.</p>
        <div style="display:flex;gap:14px;flex-wrap:wrap">${introStOf(ep).id ? introPhone(introStOf(ep)) : phone('in', atOk ? '인트로 (2.2초, 1차 컷에서)' : '인트로 (2.2초, 영상 맨 앞)', frame(cut, 0.02, styles.intro === 'breakdown' ? 'transform:scale(2.02);filter:grayscale(.55) brightness(.78) contrast(1.08)' : styles.intro === 'noway' ? 'transform:scale(2.1);filter:saturate(1.35) brightness(.9)' : styles.intro === 'reacts' ? 'transform:scale(1.98);filter:brightness(.95)' : styles.intro === 'legacy' ? 'transform:scale(1.98);filter:brightness(.87) saturate(1.25)' : styles.intro === 'analysis' ? '' : 'transform:scale(1.98);filter:brightness(.86)'))}${outroMov(ep) ? outroPhone(outroStOf(ep)) : phone('out', atOk ? '아웃트로 (3.2초, 1차 컷에서)' : '아웃트로 (3.2초, 영상 맨 끝)', frame(atOk ? cut : main, 0.995, replay ? 'transform:scale(1.98)' : styles.outro === 'legacy' ? 'transform:scale(1.15);filter:blur(2.2cqw) brightness(.68)' : styles.outro === 'analysis' ? '' : 'transform:scale(1.98);filter:brightness(.86)') + (replay ? frame(cut, 0, '', true) : ''))}</div><div data-br-tools></div>`;
      box.querySelectorAll('video[data-br-f]').forEach(v => v.addEventListener('loadedmetadata', () => { v.currentTime = Math.max(0, (v.duration || 0) * +v.dataset.brF); if (atOk) brAtSync(box, ep); }, { once: true }));
      if (!box.dataset.isBound) { box.dataset.isBound = '1';   // 인트로 스타일 장면 막대
        const curOf = () => (runnerData && runnerData.episodes || []).find(x => x.ep === box.dataset.ep);
        box.addEventListener('input', e => { const r = e.target.closest('[data-os-t]'), cur = curOf(); if (r && cur) { ytBrandDraft(cur).at.outro = +r.value; ytOutroPrev(box, cur); } });
        box.addEventListener('click', e => { const cur = curOf(); if (cur && e.target.closest('[data-os-reset]')) { ytBrandDraft(cur).at.outro = null; ytOutroPrev(box, cur); } });
        box.addEventListener('input', e => { const r = e.target.closest('[data-is-t],[data-is-x]'), cur = curOf(); if (!r || !cur) return; const ist = ytBrandDraft(cur).ist, i = +(r.dataset.isT ?? r.dataset.isX); while (ist.scenes.length <= i) ist.scenes.push({ t: null, x: 0.5 }); ist.scenes[i][r.dataset.isT != null ? 't' : 'x'] = +r.value; ytIntroPrev(box, cur); });
        box.addEventListener('click', e => { const cur = curOf(); if (!cur || !e.target.closest('[data-is-reset]')) return; ytBrandDraft(cur).ist.scenes = []; box.querySelectorAll('[data-is-x]').forEach(r => { r.value = '0.5'; }); ytIntroPrev(box, cur); }); }
      if (atOk && !box.dataset.atBound) { box.dataset.atBound = '1';   // 장면 고르기 (실행기 api 90): 막대 = 초, 기본으로 = 인트로 맨 앞 · 아웃트로 맨 끝
        box.addEventListener('input', e => { const r = e.target.closest('[data-br-at]'), cur = (runnerData && runnerData.episodes || []).find(x => x.ep === box.dataset.ep); if (!r || !cur) return; ytBrandDraft(cur).at[r.dataset.brAt === 'in' ? 'intro' : 'outro'] = +r.value; brAtSync(box, cur); });
        box.addEventListener('click', e => { const b = e.target.closest('[data-br-at-reset]'), cur = (runnerData && runnerData.episodes || []).find(x => x.ep === box.dataset.ep); if (!b || !cur) return; ytBrandDraft(cur).at[b.dataset.brAtReset === 'in' ? 'intro' : 'outro'] = null; brAtSync(box, cur); }); }
    }
    const B = ytBrandDraft(ep), J = (BRJ[epId] && BRJ[epId].j) || {}, JI = !L.afterWork || J.afterWork ? J.intro || {} : {}, JO = !L.afterWork || J.afterWork ? J.outro || {} : {};
    const pick = (mine, prev, ph) => { const m = String(mine || '').trim(); return m ? [m, 1] : prev ? [prev, 1] : [ph, 0]; };
    const fit = (t, base) => { const n = [...String(t).replace(/\[\[|\]\]/g, '')].reduce((a, c) => a + (c === ' ' ? 0.35 : /[ -~]/.test(c) ? 0.6 : 1), 0); return Math.min(base, Math.floor(960 / Math.max(1, n))); };
    const cq = px => (px / 10.8).toFixed(2) + 'cqw', escH = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    // y: 1920 기준 가운데 높이, base: 글자 크기, bord: 외곽선 굵기, body: 글자색, hi: 강조어 (tape=테이프 / 색)
    // 완성 영상과 같은 크기로: ASS 글자 크기는 줄 높이(글꼴의 위+아래)라서, 그 비율로 나눠야 CSS 글자 크기가 돼요
    const fontCss = ep.channel === 'yt-asia' ? `font-family:${capFam(ep.subsOpt?.capFont || 'helvetica')};font-weight:800;` : brFontCss(LK.font), fk = brFontK(fontCss);
    const edOk = runnerApi >= 177 && styles.intro === 'legacy' && styles.outro === 'legacy', lay = edOk ? B.lay : {}, geo = box._geo = box._geo || {};
    const line = (t, real, y, base, bord, body, hi, extra = '', key = '') => { const l = key && lay[key], P = l || { x: 540, y, s: fit(t, base), v: false, m: 'pop' }; if (key) geo[key] = { ...P };
      const mark = w => hi === 'tape' ? P.v ? `<span style="color:${tape}">${w}</span>` : `<span style="background:${tape};color:${tapeTxt};-webkit-text-stroke:0;padding:0 ${cq(14)}">${w}</span>` : `<span style="color:${hi}">${w}</span>`;
      let inner; if (P.v) { let on = false; inner = String(t).split(/(\[\[|\]\])/).map(p => p === '[[' ? (on = true, '') : p === ']]' ? (on = false, '') : [...p].map(c => c === ' ' ? '<div style="height:.5lh"></div>' : `<div>${on ? mark(escH(c)) : escH(c)}</div>`).join('')).join(''); }
      else inner = escH(t).replace(/\[\[(.+?)\]\]/g, (_, w) => mark(w));
      return `<div ${key && edOk ? `data-br-el="${key}" class="br-el${box._sel === key ? ' on' : ''}" tabindex="0" role="button" aria-label="${BR_EL[key]} 글 옮기기"` : ''} style="position:absolute;left:${(P.x / 10.8).toFixed(2)}%;top:${(P.y / 19.2).toFixed(2)}%;transform:translate(-50%,-50%);text-align:center;white-space:nowrap;${fontCss}line-height:normal;font-size:${cq(P.s / fk)};color:${body};-webkit-text-stroke:${cq(bord * 2)} #000;paint-order:stroke fill;opacity:${real ? 1 : .45};${extra}">${inner}${key && edOk && box._sel === key ? '<i data-br-size aria-hidden="true"></i>' : ''}</div>`; };
    const bImg = (k, y, w) => `<img alt="" src="${RUNNER}/brand?ep=${encodeURIComponent(epId)}&k=${k}" style="position:absolute;left:50%;top:${(y / 19.2).toFixed(2)}%;transform:translate(-50%,-50%);width:${cq(w)}">`;
    const logo = (y, w) => L.logo ? bImg('logo', y, w) : `<div style="position:absolute;left:50%;top:${(y / 19.2).toFixed(2)}%;transform:translate(-50%,-50%);width:${cq(w)};aspect-ratio:1;border:2px dashed rgba(255,255,255,.55);border-radius:50%;display:grid;place-items:center;color:#fff;font-size:${cq(44)};font-weight:700;text-align:center;line-height:1.2">${escH(L.name || '로고')}<br>로고</div>`;
    const defCta = L.outroLine || '구독하면, 레슬링 잘해짐';
    const [i1, r1] = pick(B.i1, JI.l1, ep.channel === 'yt-asia' ? 'DOWN 12-3.' : '인트로 첫 줄'), [i2, r2] = pick(B.i2, JI.l2, ep.channel === 'yt-asia' ? 'THEN [[THIS]].' : '인트로 [[둘째]] 줄'), [o1, r3] = pick(B.o1, JO.l1, ep.channel === 'yt-asia' ? 'HAND FIRST,' : '아웃트로 첫 줄'), [o2, r4] = pick(B.o2, JO.l2, ep.channel === 'yt-asia' ? 'THEN [[HIPS]].' : '아웃트로 둘째 줄'), [ct, r5] = pick(B.cta, JO.cta || defCta, defCta);
    const handle = (y) => tape && L.handleImg ? bImg('handle', y, 520) : L.handle ? `<div style="position:absolute;left:0;right:0;top:${(y / 19.2).toFixed(2)}%;transform:translateY(-50%);text-align:center;color:#fff;font-weight:700;font-size:${cq(56)};-webkit-text-stroke:${cq(8)} #000;paint-order:stroke fill">${escH(L.handle)}</div>` : '';
    // 인트로 오른쪽 아래 마스코트(+@핸들 띠): 실행기와 같은 자리 (폭 270, x 788, y 1362 → 가운데 1362+139)
    const corner = L.corner ? `<img alt="" src="${RUNNER}/brand?ep=${encodeURIComponent(epId)}&k=corner" style="position:absolute;left:${cq(788)};top:${(1362 / 19.2).toFixed(2)}%;width:${cq(270)}">` : '';
    const inL = tape ? line(i1, r1, 460, 100, 9, cream, 'tape', '', 'i1') + line(i2, r2, 640, 156, 11, cream, 'tape', '', 'i2') + corner
      : line(i1, r1, 460, 100, 9, '#fff', Y, '', 'i1') + line(i2, r2, 640, 156, 11, Y, lay.i2?.v ? '#fff' : Y, '', 'i2') + logo(1290, 470) + handle(1570);
    const ctaBox = tape ? line(ct, r5, 1460, 76, 0, tapeTxt, tapeTxt, `-webkit-text-stroke:0;background:${tape};padding:${cq(16)};${lay.cta?.v ? '' : 'transform:translate(-50%,-50%) rotate(-1.5deg);'}`, 'cta')
      : line(ct, r5, 1420, 100, 0, '#fff', '#fff', `-webkit-text-stroke:${cq(20)} ${L.cta ? '#' + L.cta : R};`, 'cta');
    const outL = tape ? line(o1, r3, 300, 92, 9, cream, R, '', 'o1') + line(o2, r4, 420, 92, 9, cream, R, '', 'o2') + logo(810, 420) + (L.lockup ? bImg('lockup', 1190, 820) : '') + (r5 ? ctaBox : '') + handle(1590)
      : line(o1, r3, 360, 100, 9, '#fff', Y, '', 'o1') + line(o2, r4, 470, 100, 9, Y, lay.o2?.v ? '#fff' : Y, '', 'o2') + logo(930, 520) + ctaBox + handle(1540);
    const li = box.querySelector('[data-br="in"] [data-br-layer]'), lo = box.querySelector('[data-br="out"] [data-br-layer]');
    // 시리즈 인트로 미리보기 (실행기 renderSeriesIntro 와 같은 자리, 1080x1920 기준 · 글자 크기는 대략)
    const serVariant = o => {
      const pct = y => (y / 19.2).toFixed(2) + '%', no = String(B.sno || '').trim(), tag = o.tag + (+no > 0 ? ' #' + +no : '');
      const box = (t, x, y, size, bg, fg, extra = '') => `<div style="position:absolute;left:${cq(x)};top:${pct(y)};font-family:'Apple SD Gothic Neo','Noto Sans KR',sans-serif;font-weight:800;font-size:${cq(size)};line-height:1.1;background:${bg};color:${fg};padding:${cq(size * 0.18)} ${cq(size * 0.3)};white-space:nowrap;${extra}">${escH(t)}</div>`;
      const txt = (t, real, x, y, size, color, extra = '') => `<div style="position:absolute;left:${x === 'c' ? 0 : cq(x)};right:${x === 'c' ? 0 : 'auto'};top:${pct(y)};text-align:${x === 'c' ? 'center' : 'left'};font-family:'Apple SD Gothic Neo','Noto Sans KR',sans-serif;font-weight:800;line-height:1.1;font-size:${cq(size)};color:${color};-webkit-text-stroke:${cq(8)} #000;paint-order:stroke fill;white-space:nowrap;opacity:${real ? 1 : .45};${extra}">${escH(String(t).replace(/\[\[|\]\]/g, ''))}</div>`;
      const fitC = (t, base, w) => { const n = [...String(t).replace(/\[\[|\]\]/g, '')].reduce((a, c) => a + (c === ' ' ? 0.35 : /[ -~]/.test(c) ? 0.6 : 1), 0); return Math.min(base * 0.72, Math.floor(w / Math.max(1, n))); };
      const sign = (y, center) => txt([L.name, L.handle].filter(Boolean).join('  ·  '), 1, center ? 'c' : 84, y, 38, '#fff', '-webkit-text-stroke:0;');
      if (o.id === 'breakdown') return `<div style="position:absolute;inset:0;background:linear-gradient(#0008 0 39.6%,transparent 39.6%),repeating-linear-gradient(0deg,#ffffff12 0 1px,transparent 1px 10%),repeating-linear-gradient(90deg,#ffffff12 0 1px,transparent 1px 10%)"></div>` +
        box(tag, 84, 175, 60, o.color, o.ink) + `<div style="position:absolute;right:${cq(84)};top:${pct(182)};color:#fffc;font-weight:700;font-size:${cq(38)}">▶ REPLAY 0.5x</div>` + `<div style="position:absolute;left:${cq(84)};top:${pct(298)};width:${cq(170)};height:${cq(7)};background:${o.color}"></div>` +
        txt(i1, r1, 84, 330, fitC(i1, 140, 900), '#fff') + txt(i2, r2, 84, 490, fitC(i2, 196, 860), o.color) + sign(1790);
      if (o.id === 'noway') return `<div style="position:absolute;inset:0;background:linear-gradient(#0005 0 47.9%,transparent 47.9%)"></div>` +
        `<div style="position:absolute;left:0;right:0;top:${pct(260)};text-align:center"><span style="display:inline-block;background:${o.color};color:#000;font-weight:900;font-family:'Apple SD Gothic Neo',sans-serif;font-size:${cq(108)};padding:${cq(18)} ${cq(34)};transform:rotate(-5deg)">${escH(tag)}</span></div>` +
        txt(i1, r1, 'c', 540, fitC(i1, 150, 900), '#fff') + txt(i2, r2, 'c', 720, fitC(i2, 210, 880), o.color, `-webkit-text-stroke:${cq(12)} #000;`) + sign(1790, true);
      return `<div style="position:absolute;inset:0;background:linear-gradient(#0007 0 27%,transparent 27%)"></div>` + box(tag, 84, 150, 58, o.color, o.ink) + txt(i1, r1, 84, 270, fitC(i1, 132, 920), '#fff') +
        (L.logo ? `<img alt="" src="${RUNNER}/brand?ep=${encodeURIComponent(epId)}&k=logo" style="position:absolute;left:${cq(-20)};bottom:${cq(-40)};width:${cq(640)};border-radius:50%">` : '') +
        `<div style="position:absolute;left:${cq(380)};top:${pct(1080)};background:#fff;color:#000;font-weight:800;font-family:'Apple SD Gothic Neo',sans-serif;font-size:${cq(fitC(i2, 120, 620))};padding:${cq(30)} ${cq(40)};transform:rotate(2deg);white-space:nowrap;opacity:${r2 ? 1 : .55}">${escH(String(i2).replace(/\[\[|\]\]/g, ''))}</div>`;
    };
    const variant = (part, style) => {
      if (part === 'intro' && serOf(style)) return serVariant(serOf(style));
      if (style === 'legacy') {
        if (false) {
          return line(i1, r1, 850, 105, 9, cream, R) + line(i2, r2, 1000, 142, 11, cream, R);
        }
        return part === 'intro' ? inL : outL;
      }
      const analysis = style === 'analysis', impact = style === 'impact', intro = part === 'intro';
      const first = intro ? i1 : o1, second = intro ? i2 : o2, real1 = intro ? r1 : r3, real2 = intro ? r2 : r4;
      const text = (t, real, y, size, accent = false, center = false) => line(t, real, y, size, 0, accent ? '#ed4046' : '#f5f5f5', '#ed4046', `left:${center ? 0 : cq(84)};right:${center ? 0 : cq(84)};text-align:${center ? 'center' : 'left'};${center ? '' : 'transform:none;'}-webkit-text-stroke:0;text-shadow:0 1px 1px #000;`);
      return `<div style="position:absolute;inset:0;background:${analysis ? 'linear-gradient(#080a0dd9 0 24.48%,transparent 24.48%)' : 'linear-gradient(#0005 0 33.85%,transparent 33.85%)'}"></div>` +
        (analysis ? text('REPLAY / BREAKDOWN', 1, 170, 34) + `<div style="position:absolute;left:${cq(84)};top:${cq(220)};width:${cq(120)};height:${cq(6)};background:#ed4046"></div>` : '') +
        text(first, real1, impact ? 330 : analysis ? 260 : 230, impact ? 112 : 88, false, impact) + text(second, real2, impact ? 510 : analysis ? 390 : 370, impact ? 144 : 102, impact, impact) +
        text(L.name || '', 1, impact ? 1500 : 1530, impact ? 64 : 60, false, impact) + text(L.handle || '', 1, impact ? 1590 : 1620, impact ? 38 : 36, false, impact) +
        (!intro ? text(ct, r5, 1420, 44, false, impact) : '');
    };
    if (introStOf(ep).id) { ytIntroPrev(box, ep); if (/^i\d$/.test(box._sel || '')) box._sel = ''; }   // 스타일 인트로는 글 자리가 정해져 있어요
    if (outroMov(ep)) { ytOutroPrev(box, ep); if (/^(o\d|cta)$/.test(box._sel || '')) box._sel = ''; }
    if (li) li.innerHTML = variant('intro', styles.intro); if (lo) lo.innerHTML = replay ? line(o2, r4, 690, 108, 9, cream, R) + (r5 ? line(ct, r5, 830, 56, 4, cream, R) : '') : variant('outro', styles.outro);
    brTools(box, ep, edOk && !(introStOf(ep).id && outroMov(ep)));   // 둘 다 자리가 정해진 스타일이면 옮길 글이 없어요
    const mov = x => ['comment', 'recall'].includes(x) ? x : '', sameOut = mov(J.outroStyle) === mov(outroStOf(ep).id);
    const sameIn = (J.introStyle || '') === introStOf(ep).id;   // 다른 스타일 때 쓴 인트로 글은 보기로 보여 주지 않아요
    document.querySelectorAll('[data-pl-br]').forEach(el => { const ph = { i1: sameIn && JI.l1, i2: sameIn && JI.l2, o1: sameOut && JO.l1, o2: sameOut && JO.l2, cta: JO.cta }[el.dataset.plBr]; if (ph) el.placeholder = ph; });
  }
  // ===== 썸네일 미리보기: 실행기 aithumb 과 같은 쇼츠 세로 1080x1920 배치 (위 큰 카피 y300 · 빨강/파랑 띠 455~630 · 장면 2분할 680~1440) =====
  const TSC = { busy: {}, err: {}, side: {} };
  const THJ = {}, TCI = { busy: {}, err: {}, note: {} };
  // 내 이미지로 썸네일: 올리면 바로 그 이미지가 썸네일이 돼요 (api 173). 그대로 쓰기 / 카피 얹기, 꽉 채우기 / 전체 보이게, 보이는 자리
  const thMine = ep => { const d = ytThumbDraft(ep); return !!(ep && ep.thumbImg && d.img); }, thAsIs = ep => thMine(ep) && ytThumbDraft(ep).imgAs === 'full';
  const thImgUrl = ep => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(ep.thumbImg.path)}&t=${ep.thumbImg.mtime || ''}`;
  const TMI = { up: {}, err: {}, t: 0, run: {} };
  function ytThumbMine(ep, disabled) {
    if (!ep) return '';
    if (runnerApi < 173) return '<p class="small">내 이미지를 썸네일로 쓰려면 실행기를 업데이트해 주세요.</p>';
    const d = ytThumbDraft(ep), on = thMine(ep), full = on && d.imgAs === 'full', busy = TMI.up[ep.ep], I = ep.thumbImg || {}, dis = disabled || busy ? 'disabled' : '';
    const wide = !I.w || !I.h || I.w / I.h > 9 / 16, k = wide ? 'imgX' : 'imgY', whole = d.imgFit === 'whole', exact = I.w && I.h && Math.abs(I.w / I.h - 9 / 16) < 0.01;
    const chip = (key, v, name) => `<button type="button" class="pl-chip ${d[key] === v ? 'on' : ''}" role="radio" aria-checked="${d[key] === v}" data-thm-k="${key}" data-thm-v="${v}" ${dis}>${name}</button>`;
    const pos = `object-position:${(d.imgX * 100).toFixed(1)}% ${(d.imgY * 100).toFixed(1)}%`;
    return `<div data-thm-drop style="border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:14px">
      <b>🖼 내 이미지로 썸네일</b><p class="small">내가 만든 이미지나 사진을 올리면 바로 이 영상의 썸네일이 돼요. 세로 1080x1920 이 딱 맞아요. (jpg·png·webp·아이폰 사진, 40MB까지 · 여기로 끌어다 놓아도 돼요)</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label class="btn primary" style="cursor:pointer;${dis ? 'opacity:.5;pointer-events:none' : ''}">${busy ? '올리는 중…' : on ? '다른 이미지로 바꾸기' : '이미지 올리기'}<input type="file" accept="image/*,.heic,.heif" data-thm-file ${dis} style="position:absolute;width:1px;height:1px;opacity:0"></label>
        ${on ? `<button type="button" class="btn ghost" data-thm-off ${dis}>내 이미지 빼기</button>` : ep.thumbImg ? `<button type="button" class="btn ghost" data-thm-on ${dis}>전에 올린 이미지 쓰기</button>` : ''}</div>
      ${TMI.err[ep.ep] ? `<p class="pl-error" role="alert">${esc(TMI.err[ep.ep])}</p>` : ''}
      ${on ? `<div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;margin-top:12px">${full ? `<div style="position:relative;width:min(270px,60%);aspect-ratio:9/16;background:#000;container-type:inline-size;overflow:hidden;border-radius:10px;border:1px solid var(--line)">${whole ? `<img src="${esc(thImgUrl(ep))}" alt="" style="position:absolute;inset:-8%;width:116%;height:116%;object-fit:cover;filter:blur(14px) brightness(.85)">` : ''}<img data-thm-pv src="${esc(thImgUrl(ep))}" alt="내 썸네일" style="position:absolute;inset:0;width:100%;height:100%;object-fit:${whole ? 'contain' : 'cover'};${whole ? '' : pos}"><div data-thm-tx="${esc(ep.ep)}" style="position:absolute;inset:0"></div></div>` : ''}
        <div style="display:grid;gap:10px;flex:1;min-width:200px"><div><b class="small">어떻게 쓸까요?</b><div class="pl-chips" role="radiogroup" aria-label="내 이미지 쓰는 방법">${chip('imgAs', 'full', '내 이미지 + 내가 쓴 글')}${chip('imgAs', 'copy', '채널 모양 + AI 카피')}</div></div>
          ${full && !exact ? `<div><b class="small">크기 맞추기</b><div class="pl-chips" role="radiogroup" aria-label="크기 맞추기">${chip('imgFit', 'fill', '꽉 채우기')}${chip('imgFit', 'whole', '잘리지 않게 전체')}</div></div>` : ''}
          ${!exact && (!full || !whole) ? `<label class="small">보이는 자리 (${wide ? '왼쪽 ↔ 오른쪽' : '위 ↕ 아래'})<input type="range" min="0" max="1" step="0.01" value="${d[k]}" data-thm-pos="${k}" ${dis} style="width:100%"></label>` : ''}
          <p class="small" style="margin:0">${full ? runnerApi >= 174 ? '글은 아래 "위 글·아래 글" 칸에 쓰세요. 비우면 글 없이 이미지만 써요. 바꾸면 바로 다시 만들어요.' : '이미지 위에 글을 넣으려면 실행기를 업데이트해 주세요. 지금 만들면 글 없이 나와요.' : '아래에서 카피와 글꼴을 고르고 "썸네일 만들기 / 다시 만들기"를 누르세요.'}</p></div></div>` : ''}</div>`;
  }
  // 내 이미지 위 글 미리보기: 실행기 ai.mjs thumbTextLines·thumbTextHtml 과 같은 자리·크기·줄 나눔 (화면 폭 1080 = 100cqw)
  function thmLines(t) {
    const raw = String(t || '').trim(); if (!raw) return [];
    if (raw.includes('/')) return raw.split('/').map(x => x.trim()).filter(Boolean).slice(0, 3);
    if (!/\s/.test(raw) || raw.replace(/\[\[|\]\]|\s/g, '').length <= 8) return [raw];
    const sp = [...raw.matchAll(/\s+/g)].map(m => m.index).filter(i => (raw.slice(0, i).match(/\[\[/g) || []).length === (raw.slice(0, i).match(/\]\]/g) || []).length);
    if (!sp.length) return [raw];
    const mid = raw.length / 2, k = sp.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]; return [raw.slice(0, k).trim(), raw.slice(k).trim()];
  }
  function thmText() {
    const box = document.querySelector('[data-thm-tx]'); if (!box) return; const ep = (runnerData && runnerData.episodes || []).find(e => e.ep === box.dataset.thmTx); if (!ep) return;
    const T = ytThumbDraft(ep), F = TF_KO[T.font] || TF_KO.paperlogy, L = TF_EN[T.fontEn] || TF_EN.anton, cq = px => (px / 10.8).toFixed(3) + 'cqw'; tfLoad(F.file || F.css); tfLoad(L.css);
    const em = thEmCss(thHex(T.accent) || 'FFA41B', T.mark), fam = tfFamily(F, L).replace(/"/g, "'");
    const block = (t, y, size) => { const ls = thmLines(t); return ls.length ? `<div style="position:absolute;left:0;right:0;top:${cq(170 + y * 1580)};transform:translateY(${-100 * y}%);font-family:${fam};font-weight:${F.weight};letter-spacing:${(F.ls / 190).toFixed(4)}em;color:#fff;-webkit-text-stroke:.09em #0B0A09;paint-order:stroke fill;text-shadow:0 .05em .02em rgba(0,0,0,.55),0 0 .25em rgba(0,0,0,.6)">${ls.map(x => `<div data-ln="${size}" style="white-space:nowrap;display:table;margin:0 auto;line-height:1.12;font-size:${cq(size)}">${esc(x).replace(/\[\[(.+?)\]\]/g, `<span style="${em}">$1</span>`)}</div>`).join('')}</div>` : ''; };
    box.innerHTML = runnerApi < 174 ? '' : block(T.top, T.topY, 200) + block(T.bot, T.botY, 170);
    const W = box.clientWidth * 990 / 1080; if (W > 0) box.querySelectorAll('[data-ln]').forEach(el => { let px = +el.dataset.ln; while (el.scrollWidth > W && px > 40) { px -= 4; el.style.fontSize = cq(px); } });
    const fk = T.font + T.fontEn; if (document.fonts && thmText.fk !== fk) { thmText.fk = fk; setTimeout(() => document.fonts.ready.then(thmText), 300); }
  }
  // 바꾼 대로 바로 다시 그리기: 앞에 누른 것이 도는 중이면 끝난 뒤 마지막 값으로 한 번 더
  function thmApply(ep, wait = 0) {
    clearTimeout(TMI.t); TMI.t = setTimeout(async () => {
      const id = ep.ep; if (TMI.run[id]) { TMI.run[id] = 2; return; } TMI.run[id] = 1; TMI.err[id] = '';
      try {
        do { TMI.run[id] = 1;
          for (let k = 0; ; k++) { try { await runnerFetch('/run', { ep: id, steps: ['aithumb'], ...window.ytAiExtra(ep, ['aithumb']) }); break; } catch (e) { if (k >= 5) throw e; await new Promise(r => setTimeout(r, 1500)); } }
        } while (TMI.run[id] === 2);
        toast('내 이미지로 썸네일을 만들었어요.');
      } catch (e) { TMI.err[id] = `이미지는 올려 뒀는데 썸네일을 아직 못 만들었어요: ${e.message} 지금 도는 작업이 끝나면 "썸네일 만들기"를 눌러 주세요.`; }
      TMI.run[id] = 0; setTimeout(() => runnerRefresh().finally(() => repaint('youtube', true)), 1200);
    }, wait);
  }
  // 글·글꼴·색을 바꾸면 잠시 뒤 저절로 다시 만들어요 (칸을 벗어났을 때). 그 사이 만들기 버튼을 누르면 그쪽만 돌아요
  const thmAuto = ep => { if (thAsIs(ep) && runnerApi >= 174) thmApply(ep, 800); };
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-ya-steps]'); if (b && !b.disabled && String(b.dataset.yaSteps).split(',').includes('aithumb')) clearTimeout(TMI.t); }, true);
  async function thmUpload(ep, file) {
    if (!ep || !file || TMI.up[ep.ep]) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?|avif)$/i.test(file.name)) { toast('이미지 파일만 올릴 수 있어요 (jpg, png, webp, heic).'); return; }
    TMI.up[ep.ep] = true; TMI.err[ep.ep] = ''; repaint('youtube', true);
    try {
      const name = /\.\w+$/.test(file.name) ? file.name : 'image.' + (file.type.split('/')[1] || 'jpg');
      const r = await fetch(`${RUNNER}/thumbimg?ep=${encodeURIComponent(ep.ep)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }), j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || '올리지 못했어요 (' + r.status + ')');
      ep.thumbImg = { path: j.path, mtime: j.mtime, w: j.w, h: j.h, name: j.name };
      const d = ytThumbDraft(ep), a = j.w && j.h ? j.w / j.h : 9 / 16; if (!d.img) d.imgAs = 'full';
      d.img = true; thmSwap(ep, d); d.imgX = d.imgY = 0.5; d.imgFit = a > 0.75 || a < 0.42 ? 'whole' : 'fill';   // 가로 사진은 잘리지 않게 전체로 시작
      if (d.imgAs === 'full') thmApply(ep); else toast('이미지를 올렸어요. "다시 만들기"를 누르면 들어가요.');
    } catch (e) { TMI.err[ep.ep] = e instanceof TypeError ? '올리지 못했어요. 맥 실행기가 켜져 있는지 확인해 주세요.' : e.message; }
    TMI.up[ep.ep] = false; repaint('youtube', true);
  }
  const thmEp = () => evalSteps('youtube').it.ep;
  document.addEventListener('dragover', e => { if (e.target.closest && e.target.closest('[data-thm-drop]') && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', e => { if (!e.target.closest || !e.target.closest('[data-thm-drop]') || !e.dataTransfer?.files?.length) return; e.preventDefault(); thmUpload(thmEp(), e.dataTransfer.files[0]); });
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.thmPos; if (!k) return; const ep = thmEp(); if (!ep) return; const d = ytThumbDraft(ep); d[k] = +e.target.value; const pv = document.querySelector('[data-thm-pv]'); if (pv) pv.style.objectPosition = `${d.imgX * 100}% ${d.imgY * 100}%`; if (k === 'topY' || k === 'botY') thmText(); });
  document.addEventListener('change', e => { const t = e.target; if (!t.dataset) return;
    if (t.dataset.plTh === 'top' || t.dataset.plTh === 'bot') { const ep = thmEp(); if (ep) thmAuto(ep); return; }   // 글은 다 쓰고 칸을 벗어났을 때
    if (t.hasAttribute('data-thm-file')) { const f = t.files && t.files[0]; t.value = ''; thmUpload(thmEp(), f); }
    else if (t.dataset.thmPos) { const ep = thmEp(); if (!ep) return; if (thAsIs(ep)) thmApply(ep, 300); else ytThPrevMount(); } });
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-thm-k],[data-thm-off],[data-thm-on]'); if (!t || t.disabled) return; const ep = thmEp(); if (!ep) return; const d = ytThumbDraft(ep);
    if (t.dataset.thmK) d[t.dataset.thmK] = t.dataset.thmV; else d.img = t.hasAttribute('data-thm-on'); if (t.dataset.thmK !== 'imgFit') thmSwap(ep, d);
    repaint('youtube', true); if (thAsIs(ep)) thmApply(ep, 200); else { setTimeout(ytThPrevMount, 0); toast(d.img ? '카피를 고르고 "다시 만들기"를 누르세요.' : '내 이미지를 뺐어요. "다시 만들기"를 누르면 영상 장면 썸네일로 돌아가요.'); } });
  // ===== 썸네일 장면 직접 맞추기 (실행기 api 175): 미리보기의 사진을 끌어 옮기고, 크기·기울기를 정해요. fr = {cx, cy, z, r}, 계산은 실행기 sceneFrFilter 와 같아요 =====
  const thfOk = () => runnerApi >= 175, THF = { busy: {} };
  const thfSide = ep => (ep.brandLook || {}).thumb === 'poster' ? 'left' : TSC.side[ep.ep] || 'left';
  const thfAsp = ep => (ep.brandLook || {}).thumb === 'poster' ? 1080 / 1920 : 540 / 760;   // 칸 모양 (가로/세로)
  const thfBase = (ep, f) => Math.max(thfAsp(ep) / (f.fw / f.fh), 1);   // 꽉 채울 때 사진 너비 / 칸 높이에 맞춘 너비
  const thfFit = (ep, f) => { const a = thfAsp(ep), b = f.fw / f.fh; return Math.min(a / b, b / a); };   // 사진 전체가 보이는 크기
  function thfFr(ep, f) {   // 예전에 고른 장면(가로 위치 x 만 있음)도 같은 화면에서 시작해요
    if (!f.fr) { const a = thfAsp(ep), sw = f.fw / f.fh * thfBase(ep, f); f.fr = { cx: (a / 2 + (sw - a) * (f.x ?? 0.5)) / sw, cy: 0.5, z: 1, r: 0 }; }
    return f.fr;
  }
  function thfClamp(ep, f) {   // 사진이 칸보다 크면 빈틈이 안 생기게, 작으면 칸 밖으로 안 나가게
    const fr = f.fr, a = thfAsp(ep), sh = thfBase(ep, f) * fr.z, sw = sh * f.fw / f.fh;
    const one = (c, s, w) => { const e = w / 2 / s, lo = Math.min(e, 1 - e), hi = Math.max(e, 1 - e); return Math.min(1, Math.max(0, Math.min(hi, Math.max(lo, c)))); };
    fr.z = Math.min(4, Math.max(0.2, fr.z)); fr.r = Math.min(45, Math.max(-45, fr.r));
    if (!fr.r) { fr.cx = one(fr.cx, sw, a); fr.cy = one(fr.cy, sh, 1); } else { fr.cx = Math.min(1, Math.max(0, fr.cx)); fr.cy = Math.min(1, Math.max(0, fr.cy)); }
  }
  const thfStage = (f, side, url, filter) => `<div data-thf="${side}" style="position:absolute;inset:0;overflow:hidden;background:#000;${filter ? 'filter:' + filter : ''}"><img src="${esc(url)}" alt="" draggable="false" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:blur(10px) brightness(.88)"><img data-thf-img src="${esc(url)}" alt="선택한 장면" draggable="false" style="position:absolute;max-width:none"></div>`;
  const thfGrab = side => `<div data-thf-grab="${side}" tabindex="0" role="application" aria-label="장면 위치 맞추기: 끌거나 방향키로 옮겨요" style="position:absolute;inset:0;cursor:grab;touch-action:none"></div>`;
  function thfApply(ep) {
    const box = document.getElementById('plThPrev'); if (!box || !ep) return; const d = ytThumbDraft(ep);
    box.querySelectorAll('[data-thf]').forEach(el => { const f = d[el.dataset.thf], im = el.querySelector('[data-thf-img]'); if (!f || !f.fw || !im) return;
      const fr = thfFr(ep, f), H = el.clientHeight, W = el.clientWidth, s = Math.max(W / f.fw, H / f.fh) * fr.z, w = f.fw * s, h = f.fh * s;
      Object.assign(im.style, { width: w + 'px', height: h + 'px', left: W / 2 - fr.cx * w + 'px', top: H / 2 - fr.cy * h + 'px', transformOrigin: `${fr.cx * w}px ${fr.cy * h}px`, transform: `rotate(${fr.r}deg)` }); });
    const f = d[thfSide(ep)]; if (!f || !f.fw) return; const fr = thfFr(ep, f), put = (k, v) => { const e = box.querySelector(k); if (e && document.activeElement !== e) e.value = v; }, txt = (k, v) => { const e = box.querySelector(k); if (e) e.textContent = v; };
    put('[data-thf-k="z"]', Math.log2(fr.z)); put('[data-thf-k="r"]', fr.r); txt('[data-thf-v="z"]', Math.round(fr.z * 100) + '%'); txt('[data-thf-v="r"]', (fr.r > 0 ? '+' : '') + Math.round(fr.r * 10) / 10 + '°');
  }
  const thfPanel = (ep, dis) => `<div data-thf-panel style="display:grid;gap:12px;flex:1;min-width:220px;max-width:340px">
      <div><b>화면 맞추기</b><p class="small" style="margin:4px 0 0">사진을 끌어서 옮기세요. 보이는 그대로 썸네일이 돼요.${(ep.brandLook || {}).thumb === 'poster' ? '' : ' 만진 쪽 장면의 크기·기울기를 바꿔요.'}</p></div>
      <label class="small">크기 <b data-thf-v="z"></b><input type="range" min="-2.3" max="2" step="0.01" data-thf-k="z" aria-label="장면 크기" style="width:100%"></label>
      <label class="small">기울기 <b data-thf-v="r"></b><input type="range" min="-45" max="45" step="0.5" data-thf-k="r" aria-label="장면 기울기" style="width:100%"></label>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn" data-thf-do="fill">꽉 채우기</button><button type="button" class="btn" data-thf-do="whole">전체 보이게</button><button type="button" class="btn" data-thf-do="level">기울기 0°</button></div></div>`;
  // 자르지 않은 장면이 아직 없으면 (AI 추천 장면, 예전에 고른 장면) 실행기에서 한 장 받아요
  function thfLoad(ep) {
    if (!thfOk() || !ep) return; const d = ytThumbDraft(ep);
    for (const side of ['left', 'right']) { const f = d[side], k = ep.ep + side; if (!f || f.full || f.noFull || THF.busy[k] || (side === 'left' && thMine(ep))) continue; THF.busy[k] = true;
      runnerFetch('/thumbframe', { ep: ep.ep, scene: { t: f.t, x: f.x, why: f.why, ...(f.fr ? { fr: f.fr } : {}) } }).then(r => { if (d[side] === f) d[side] = r; }).catch(() => { f.noFull = true; }).finally(() => { THF.busy[k] = false; ytThPrevMount(); }); }
  }
  const thfEp = el => { const b = el.closest('#plThPrev'); return b && (runnerData && runnerData.episodes || []).find(e => e.ep === b.dataset.ep); };
  const thfTouch = (ep, side) => { if ((ep.brandLook || {}).thumb !== 'poster' && TSC.side[ep.ep] !== side) { TSC.side[ep.ep] = side; const s = document.querySelector('[data-pl-thside]'); if (s) s.value = side; } };
  document.addEventListener('pointerdown', e => { const g = e.button === 0 && e.target.closest && e.target.closest('[data-thf-grab]'); if (!g) return; const ep = thfEp(g), f = ep && ytThumbDraft(ep)[g.dataset.thfGrab]; if (!f || !f.fw) return;
    e.preventDefault(); g.focus({ preventScroll: true }); thfTouch(ep, g.dataset.thfGrab); try { g.setPointerCapture(e.pointerId); } catch {} g.style.cursor = 'grabbing';
    const fr = thfFr(ep, f), x0 = e.clientX, y0 = e.clientY, c0 = { ...fr }, s = Math.max(g.clientWidth / f.fw, g.clientHeight / f.fh) * fr.z, a = -fr.r * Math.PI / 180;
    const mv = q => { const dx = q.clientX - x0, dy = q.clientY - y0; fr.cx = c0.cx - (dx * Math.cos(a) - dy * Math.sin(a)) / (f.fw * s); fr.cy = c0.cy - (dx * Math.sin(a) + dy * Math.cos(a)) / (f.fh * s); thfClamp(ep, f); thfApply(ep); };
    const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); g.style.cursor = 'grab'; };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); thfApply(ep); });
  document.addEventListener('keydown', e => { const g = e.target.closest && e.target.closest('[data-thf-grab]'), D = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!g || !D) return; const ep = thfEp(g), f = ep && ytThumbDraft(ep)[g.dataset.thfGrab]; if (!f || !f.fw) return;
    e.preventDefault(); e.stopPropagation(); thfTouch(ep, g.dataset.thfGrab); const fr = thfFr(ep, f), k = (e.shiftKey ? 0.05 : 0.01) / fr.z; fr.cx -= D[0] * k; fr.cy -= D[1] * k; thfClamp(ep, f); thfApply(ep); }, true);
  document.addEventListener('wheel', e => { const g = e.ctrlKey && e.target.closest && e.target.closest('[data-thf-grab]'); if (!g) return; const ep = thfEp(g), f = ep && ytThumbDraft(ep)[g.dataset.thfGrab]; if (!f || !f.fw) return;   // 트랙패드 두 손가락 벌리기
    e.preventDefault(); thfTouch(ep, g.dataset.thfGrab); thfFr(ep, f).z *= Math.exp(-e.deltaY * 0.01); thfClamp(ep, f); thfApply(ep); }, { passive: false });
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.thfK; if (!k) return; const ep = thfEp(e.target), f = ep && ytThumbDraft(ep)[thfSide(ep)]; if (!f || !f.fw) return;
    const fr = thfFr(ep, f); if (k === 'z') { fr.z = 2 ** +e.target.value; if (Math.abs(fr.z - 1) < 0.03) fr.z = 1; } else fr.r = Math.abs(+e.target.value) < 1 ? 0 : +e.target.value; thfClamp(ep, f); thfApply(ep); });
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-thf-do],[data-th-step]'); if (!b) return;
    if (b.dataset.thStep) { const v = document.getElementById('plThSource'); if (v) { v.pause(); v.currentTime = Math.min(v.duration || 1e9, Math.max(0, v.currentTime + +b.dataset.thStep)); } return; }
    const ep = thfEp(b), f = ep && ytThumbDraft(ep)[thfSide(ep)]; if (!f || !f.fw) return; const fr = thfFr(ep, f), k = b.dataset.thfDo;
    if (k === 'level') fr.r = 0; else { fr.z = k === 'fill' ? 1 : thfFit(ep, f); if (k === 'whole') { fr.cx = fr.cy = 0.5; fr.r = 0; } } thfClamp(ep, f); thfApply(ep); });
  window.addEventListener('resize', () => { const b = document.getElementById('plThPrev'); if (b) thfApply(thfEp(b)); });
  function ytThumbScenes(ep, disabled) {
    if (!ep) return '';
    if (runnerApi < 54) return '<p class="small">다른 영상 장면을 골라 썸네일을 만들려면 실행기를 업데이트해 주세요.</p>';
    const d = ytThumbDraft(ep), poster = (ep.brandLook || {}).thumb === 'poster', side = poster ? 'left' : TSC.side[ep.ep] || 'left', selected = d[side];
    const url = f => `${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(f.path)}`;
    const src = ((ep.steps || []).find(x => x.id === 'download')?.outputs || []).find(o => o.exists && /\.(mp4|mov|m4v|webm|mkv)$/i.test(o.path));
    const scenes = ep.thumbScenes?.scenes || [], busy = TSC.busy[ep.ep] || !!ep.thumbScenesBusy, mins = ep.thumbScenesBusy ? Math.max(1, Math.round((Date.now() - ep.thumbScenesBusy) / 60000)) : 0, off = disabled || busy;
    return `<div style="border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:14px">
      <b>🔥 썸네일 장면 고르기</b><p class="small">썸네일이 가장 중요해요. 본편 속 가장 강렬한 액션·역전·표정을 우선 추천해요. 다른 순간들을 비교해서 고르면 아래 미리보기에 반영돼요.</p>
      ${poster ? '' : `<label>바꿀 장면 <select class="pl-input" data-pl-thside><option value="left" ${side === 'left' ? 'selected' : ''}>왼쪽 · 액션</option><option value="right" ${side === 'right' ? 'selected' : ''}>오른쪽 · 리액션</option></select></label>`}
      <button type="button" class="btn primary" data-pl-thscenes ${off ? 'disabled' : ''}>${busy ? `강렬한 순간 찾는 중… ${mins ? mins + '분째 · ' : ''}보통 2~5분` : scenes.length ? '다른 강렬한 장면 다시 추천' : '강렬한 장면 추천받기'}</button>
      ${TSC.err[ep.ep] ? `<p class="pl-error" role="alert">${esc(TSC.err[ep.ep])}</p>` : ''}
      <div role="group" aria-label="썸네일 장면 후보" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:12px">${scenes.map((f, i) => `<button type="button" class="btn ghost" data-pl-thscene="${i}" aria-pressed="${!!selected && selected.t === f.t && selected.x === f.x}" ${off ? 'disabled' : ''} style="display:grid;gap:6px;padding:8px;text-align:left;white-space:normal;${selected && selected.t === f.t && selected.x === f.x ? 'border:2px solid var(--accent,#f45)' : ''}"><img loading="lazy" src="${esc(url(f))}" alt="${esc(f.why)}" style="width:100%;max-height:220px;object-fit:contain;border-radius:6px"><b>${i === 0 ? '★ 추천 1위' : '후보 ' + (i + 1)} · ${f.t.toFixed(1)}초</b><span class="small">${esc(f.why)}</span></button>`).join('')}</div>
      <p class="small">${selected ? `선택: 원본 ${selected.t.toFixed(1)}초 · ${esc(selected.why)}. ‘썸네일 만들기 / 다시 만들기’를 누르면 저장돼요.` : '선택하지 않으면 AI가 가장 강렬한 장면을 골라요.'}</p>
      ${thfOk() ? `<details data-th-pick ${scenes.length && !selected ? '' : 'open'}><summary>영상에서 직접 고르기</summary><p class="small">영상을 원하는 순간에 멈추고 <b>이 장면으로 쓰기</b>를 누르세요. 위치·크기·기울기는 아래 미리보기에서 맞춰요.</p>
        ${src ? `<div data-keep-id="thsrc-${esc(ep.ep)}"><video id="plThSource" controls playsinline preload="metadata" src="${esc(url(src))}#t=${selected?.t || 0.1}" style="width:100%;max-height:420px;background:#000;border-radius:8px"></video></div>` : ''}
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px"><button type="button" class="btn primary" data-pl-thcapture ${off || !src ? 'disabled' : ''}>이 장면으로 쓰기</button>${[[-1, '1초 앞'], [-0.1, '0.1초 앞'], [0.1, '0.1초 뒤'], [1, '1초 뒤']].map(([v, n]) => `<button type="button" class="btn ghost" data-th-step="${v}">${n}</button>`).join('')}</div>` : `<details><summary>영상에서 직접 다른 순간 고르기</summary><p class="small">원본 영상 기준 초예요. 영상을 멈춘 뒤 현재 장면을 고르거나, 시각을 직접 입력하세요. 가로 위치로 핵심 동작이 잘리지 않게 맞춰요.</p>
        ${src ? `<video id="plThSource" controls playsinline preload="metadata" src="${esc(url(src))}" style="width:100%;max-height:300px"></video>` : ''}
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><label>원본 초 <input id="plThTime" class="pl-input" type="number" min="0" step="0.1" value="${selected?.t || 0}" style="width:110px"></label><label>가로 위치 <input id="plThX" type="range" min="0" max="1" step="0.01" value="${selected?.x ?? 0.5}"></label><button type="button" class="btn" data-pl-thcapture ${off || !src ? 'disabled' : ''}>영상의 현재 장면 선택</button><button type="button" class="btn ghost" data-pl-thtime ${off ? 'disabled' : ''}>입력한 시각 선택</button></div>`}
      </details></div>`;
  }
  // 채널 포스터 썸네일 미리보기 (격투 매거진 포스터 · 레퍼런스 @magseek): 실행기 posterThumb 와 같은 배치·글꼴 — 아래 1/3 두 줄 (흰 수식어 / 주황 핵심 단어)
  function ytThPoster(box, ep, step, has, fileUrl, J) {
    if (!document.getElementById('fnPosterFonts')) { const l = document.createElement('link'); l.id = 'fnPosterFonts'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Anton&family=Black+Han+Sans&family=JetBrains+Mono:wght@500&display=swap'; document.head.appendChild(l); }
    const L = ep.brandLook || {}, cream = '#' + (L.cream || 'F1EBDD'), red = '#' + (L.tape || 'D3242E'), epId = ep.ep;
    const scene = has('aithumb', '편집/AI썸네일_장면.jpg'), src = (step('download').outputs || []).find(o => o.exists && /\.(mp4|mov|m4v|webm|mkv)$/i.test(o.path));
    const mineD = ytThumbDraft(ep), chosen = thMine(ep) ? { path: ep.thumbImg.path, mtime: ep.thumbImg.mtime, pos: `object-position:${mineD.imgX * 100}% ${mineD.imgY * 100}%;` } : mineD.left;
    const live = !thMine(ep) && thfOk() && chosen?.full;
    const key = (live ? 'L' + chosen.full : JSON.stringify(chosen)) + 'p' + ((scene && scene.mtime) || '') + ((src && src.mtime) || '');
    if (box.dataset.k !== key) {
      box.dataset.k = key;
      const bg = live ? thfStage(chosen, 'left', fileUrl({ path: chosen.full }), 'contrast(1.28) saturate(1.18) brightness(.96) sepia(.14)') : chosen?.path ? `<img src="${esc(fileUrl(chosen))}" alt="선택한 장면" style="${chosen.pos || ''}position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:contrast(1.28) saturate(1.18) brightness(.96) sepia(.14)">` : scene ? `<img src="${esc(fileUrl(scene))}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:contrast(1.28) saturate(1.18) brightness(.96) sepia(.14)">`
        : src ? `<video muted playsinline preload="auto" data-th-f="0.35" src="${esc(fileUrl(src))}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:contrast(1.28) saturate(1.18) brightness(.96) sepia(.14)"></video>` : '';
      const cq = px => (px / 10.8).toFixed(3) + 'cqw', crop = y => `<div style="position:absolute;left:0;right:0;top:${(y / 19.2).toFixed(3)}%;border-top:1px dashed rgba(255,255,255,.5)"></div>`;
      box.innerHTML = `<p class="small" style="margin:14px 0 6px"><b style="color:var(--text)">미리보기</b> — 만두귀 김대리 채널 포스터 (세로 1080x1920). 쓰는 대로 바로 바뀌어요. 점선 밖은 쇼츠 목록에서 잘려요. ${chosen && chosen.pos ? '장면은 내가 올린 이미지.' : chosen ? '장면은 방금 선택한 순간.' : scene ? '장면은 지금 썸네일 장면.' : '장면은 예시 (실제 장면은 AI가 골라요).'}</p>
        <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap"><div data-pv style="position:relative;width:min(270px,60%);aspect-ratio:9/16;background:#100E0C;container-type:inline-size;overflow:hidden;border-radius:10px;border:1px solid var(--line)">${bg}
          <div style="position:absolute;inset:0;background:radial-gradient(ellipse 85% 70% at 50% 38%,rgba(0,0,0,0) 45%,rgba(0,0,0,.55) 100%)"></div>
          <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.25) 0%,rgba(0,0,0,0) 18%,rgba(0,0,0,0) 48%,rgba(0,0,0,.6) 66%,rgba(0,0,0,.92) 100%)"></div>
          <div data-th="wrap" style="position:absolute;left:${cq(40)};right:${cq(40)};bottom:${cq(170)};text-align:center"><div data-th="t1" style="color:#fff;line-height:1.08;white-space:nowrap;transform:skewX(-5deg);text-shadow:0 ${cq(8)} 0 rgba(0,0,0,.45),0 0 ${cq(46)} rgba(0,0,0,.85)"></div><br><div data-th="t2" style="color:#FFA41B;line-height:1.02;white-space:nowrap;transform:skewX(-5deg);text-shadow:0 ${cq(10)} 0 rgba(0,0,0,.5),0 0 ${cq(60)} rgba(0,0,0,.9)"></div></div>
          ${crop(120)}${crop(1800)}${live ? thfGrab('left') : ''}</div>
        <div style="display:grid;gap:14px;flex:1;min-width:220px;max-width:340px">${live ? thfPanel(ep) : ''}<p class="small" data-th-note style="margin:0;max-width:260px"></p></div></div>`;
      box.querySelectorAll('video[data-th-f]').forEach(v => v.addEventListener('loadedmetadata', () => { v.currentTime = (v.duration || 0) * +v.dataset.thF; }, { once: true }));
    }
    if (live) thfApply(ep); else thfLoad(ep);
    const T = ytThumbDraft(ep), escH = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const FK = TF_KO[T.font] || TF_KO.paperlogy, FE = TF_EN[T.fontEn] || TF_EN.anton; tfLoad(FK.file || FK.css); tfLoad(FE.css);
    box.querySelectorAll('[data-th="t1"],[data-th="t2"]').forEach(el => { el.style.fontFamily = tfFamily(FK, FE); el.style.fontWeight = FK.weight; el.style.letterSpacing = (FK.ls / 190).toFixed(4) + 'em'; });
    const raw = String(T.top || '').trim() || J.top || '위 제목 / 두 줄', real = !!(String(T.top || '').trim() || J.top);
    let lines = raw.includes('/') ? raw.split('/').map(x => x.trim()).filter(Boolean).slice(0, 2) : [raw];
    if (lines.length === 1 && /\s/.test(raw) && raw.replace(/\[\[|\]\]/g, '').length > 4) { const sp = [...raw.matchAll(/\s+/g)].map(m => m.index), mid = raw.length / 2, k = sp.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]; lines = [raw.slice(0, k).trim(), raw.slice(k).trim()]; }
    const pv = box.querySelector('[data-pv]'), W = pv ? pv.clientWidth * 990 / 1080 : 0;
    const fitEl = (el, px) => { el.style.fontSize = (px / 10.8) + 'cqw'; el.style.display = 'inline-block'; let f = px; while (W && el.scrollWidth > W + 1 && f > 40) { f -= 4; el.style.fontSize = (f / 10.8) + 'cqw'; } };
    const A = thHex(T.accent) || 'FFA41B', EM = thEmCss(A, T.mark), anyEm = /\[\[.+?\]\]/.test(raw);
    const t1 = box.querySelector('[data-th="t1"]'), t2 = box.querySelector('[data-th="t2"]'), wrap = box.querySelector('[data-th="wrap"]');
    const hi = t => escH(t).replace(/\[\[(.+?)\]\]/g, `<span style="${EM}">$1</span>`), emL = t => anyEm ? hi(t) : `<span style="${EM}">${escH(t)}</span>`;
    if (t1 && t2) { const two = lines.length > 1; t1.style.display = two ? 'inline-block' : 'none'; t1.innerHTML = two ? hi(lines[0]) : '';
      t2.innerHTML = emL(two ? lines[1] : lines[0]); t2.style.color = '#fff'; t2.style.marginTop = T.mark === 'marker' ? '.1em' : '0';
      if (wrap) wrap.style.bottom = (two ? 170 : 210) / 10.8 + 'cqw'; wrap.style.opacity = real ? 1 : .45;
      if (two) fitEl(t1, Math.round(150 * (FK.sz || 1))); fitEl(t2, Math.round(250 * (FK.sz || 1))); }
    const fk = T.font + T.fontEn; if (document.fonts && box.dataset.fw !== fk) { box.dataset.fw = fk; setTimeout(() => document.fonts.ready.then(() => ytThPrevMount()), 300); }
    const note = box.querySelector('[data-th-note]');
    if (note) note.innerHTML = ['제목은 아래쪽 두 줄: 앞줄 흰 수식어, 뒷줄 주황 큰 핵심 단어. 직접 나누려면 <b>/</b> (예: 멈출 줄 모르는 / 폭주).', '<b>[[단어]]</b> 를 쓰면 그 단어만 강조 (안 쓰면 둘째 줄 전체). 아래 한 줄은 썸네일에 안 들어가요.', step('aithumb').status === 'done' && J.layout !== 'poster' ? '지금 썸네일은 예전 모양이에요. "다시 만들기"를 누르면 이 모양으로 다시 그려요.' : ''].filter(Boolean).join('<br>');
  }
  function ytThPrevMount() {
    thmText();
    const box = document.getElementById('plThPrev'); if (!box) return;
    const epId = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return;
    const step = id => (ep.steps || []).find(x => x.id === id) || {}, has = (id, r) => (step(id).outputs || []).find(o => o.path === r && o.exists);
    const fileUrl = (o) => `${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent(o.path)}&t=${o.mtime || ''}`;
    const js = has('aithumb', '편집/AI썸네일.json'), J = (THJ[epId] && THJ[epId].j) || {};
    if (js && (!THJ[epId] || THJ[epId].m !== js.mtime)) { THJ[epId] = { m: js.mtime, j: null }; fetch(fileUrl(js)).then(r => r.json()).then(j => { THJ[epId].j = j; ytThPrevMount(); }).catch(() => {}); }
    if ((ep.brandLook || {}).thumb === 'poster') return ytThPoster(box, ep, step, has, fileUrl, J);
    const img = step('aithumb').status === 'done' && J.w === 1080 && has('aithumb', '편집/AI썸네일.jpg'), cut = (step('download').outputs || []).find(o => o.exists && /\.(mp4|mov|m4v|webm|mkv)$/i.test(o.path)) || has('aicut', '편집/AI1차컷.mp4');
    if (js && (!THJ[epId] || THJ[epId].m !== js.mtime)) { THJ[epId] = { m: js.mtime, j: null }; fetch(fileUrl(js)).then(r => r.json()).then(j => { THJ[epId].j = j; ytThPrevMount(); }).catch(() => {}); }
    const picks = thMine(ep) ? { ...ytThumbDraft(ep), left: { path: ep.thumbImg.path, mtime: ep.thumbImg.mtime } } : ytThumbDraft(ep);
    const lv = Object.fromEntries(['left', 'right'].map(k => [k, thfOk() && !!picks[k]?.full && !(k === 'left' && thMine(ep))])), anyLv = lv.left || lv.right;
    const key = JSON.stringify([lv.left ? 'L' + picks.left.full : picks.left, lv.right ? 'L' + picks.right.full : picks.right]) + (img ? 'i' + (img.mtime || '') : 'c' + ((cut && cut.mtime) || ''));
    const pc = y => (y / 19.2).toFixed(3) + '%';
    if (box.dataset.k !== key) {
      box.dataset.k = key;
      const cell = (f, left) => `<video muted playsinline preload="auto" data-th-f="${f}" src="${esc(fileUrl(cut))}" style="position:absolute;top:${pc(680)};height:${pc(760)};left:${left};width:50%;object-fit:cover"></video>`;
      const mid = img ? `<img src="${esc(fileUrl(img))}" alt="지금 썸네일" style="position:absolute;inset:0;width:100%;height:100%">`
        : cut ? cell(0.35, '0') + cell(0.75, '50%') + `<div style="position:absolute;top:${pc(680)};height:${pc(760)};left:calc(50% - .37cqw);width:.74cqw;background:#FFE600"></div>`
        : `<div style="position:absolute;top:${pc(680)};height:${pc(760)};inset-inline:0;display:grid;place-items:center;color:#777;font-size:5cqw">장면 (1차 컷 뒤에)</div>`;
      const cropLine = y => `<div style="position:absolute;left:0;right:0;top:${pc(y)};border-top:1px dashed rgba(255,255,255,.5)"></div>`;
      box.innerHTML = `<p class="small" style="margin:14px 0 6px"><b style="color:var(--text)">미리보기</b> — 쇼츠 크기(세로 1080x1920)로, 쓰는 대로 바로 바뀌어요. 점선 밖은 쇼츠 목록에서 잘려요. ${picks.left || picks.right ? '선택한 장면을 반영했어요.' : img ? '장면은 지금 썸네일 그대로.' : '장면은 예시 (실제 액션·리액션은 AI가 골라요).'}</p>
        <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap"><div style="position:relative;width:min(270px,60%);aspect-ratio:9/16;background:#000;container-type:inline-size;overflow:hidden;border-radius:10px;border:1px solid var(--line)">${mid}${['left', 'right'].map((side, i) => lv[side] ? `<div style="position:absolute;top:${pc(680)};height:${pc(760)};left:${i * 50}%;width:50%">${thfStage(picks[side], side, fileUrl({ path: picks[side].full }))}${thfGrab(side)}</div>` : picks[side]?.path ? `<img src="${esc(fileUrl(picks[side]))}" alt="선택한 ${i ? '리액션' : '액션'}" style="position:absolute;top:${pc(680)};height:${pc(760)};left:${i * 50}%;width:50%;object-fit:cover">` : '').join('')}
          <div data-th="top" style="position:absolute;inset-inline:0;top:${pc(300)};transform:translateY(-50%);text-align:center;white-space:nowrap;color:#FFE600"></div>
          <div data-th="bot" style="position:absolute;inset-inline:0;top:${pc(455)};height:${pc(175)};display:flex;align-items:center;justify-content:center;white-space:nowrap;color:#fff"></div>${cropLine(120)}${cropLine(1800)}</div>
        <div style="display:grid;gap:14px;flex:1;min-width:220px;max-width:340px">${anyLv ? thfPanel(ep) : ''}<p class="small" data-th-note style="margin:0;max-width:260px"></p></div></div>`;
      box.querySelectorAll('video[data-th-f]').forEach(v => v.addEventListener('loadedmetadata', () => { v.currentTime = (v.duration || 0) * +v.dataset.thF; }, { once: true }));
    }
    if (anyLv) thfApply(ep); thfLoad(ep);
    const T = ytThumbDraft(ep), nos = t => String(t || '').replace(/\s|\[\[|\]\]/g, '').length;
    const textW = t => [...String(t).replace(/\[\[|\]\]/g, '')].reduce((a, c) => a + (c === ' ' ? 0.25 : /[A-Z0-9]/.test(c) ? 0.47 : /[a-z]/.test(c) ? 0.38 : /[ -~]/.test(c) ? 0.4 : 0.72), 0);
    const escH = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const put = (k, mine, prev, ph, size, stroke) => { const el = box.querySelector(`[data-th="${k}"]`); if (!el) return; const t = String(mine || '').trim() || prev || ph, real = !!(String(mine || '').trim() || prev);
      el.innerHTML = escH(t).replace(/\[\[(.+?)\]\]/g, k === 'top' ? '<span style="color:#FF303A">$1</span>' : '$1');
      el.style.cssText += `;font-family:'Apple SD Gothic Neo','Noto Sans KR',sans-serif;font-weight:800;letter-spacing:-.185cqw;line-height:1.1;font-size:${(size(t) / 10.8).toFixed(2)}cqw;-webkit-text-stroke:${stroke}cqw #000;paint-order:stroke fill;opacity:${real ? 1 : .45}`;
      const W = box.querySelector('[data-th]').parentElement.clientWidth * 0.96; if (W > 0 && el.scrollWidth > W) { el.style.fontSize = (parseFloat(el.style.fontSize) * W / el.scrollWidth).toFixed(2) + 'cqw'; } };
    put('top', T.top, J.top, '상단 [[카피]]', t => Math.min(250, Math.floor(1020 / Math.max(1, textW(t)))), 1.1);
    put('bot', T.bot, J.bot, '하단 카피 (비우면 Claude)', t => Math.min(130, Math.floor(960 / Math.max(1, textW(t)))), 0.93);
    const bot = box.querySelector('[data-th="bot"]'); if (bot) bot.style.background = J.color === 'blue' ? '#0047FF' : '#E60012';
    const note = box.querySelector('[data-th-note]'), tn = nos(T.top), bn = nos(T.bot);
    if (note) note.innerHTML = ['상단 카피에 <b>[[단어]]</b> 를 쓰면 그 단어만 빨강이에요.', tn > 12 ? `상단 ${tn}자 — 12자 이하가 크게 잘 읽혀요.` : '', bn > 16 ? `하단 ${bn}자 — 16자 이하가 잘 읽혀요.` : '', J.color ? '' : '띠 색(빨강/파랑)은 AI가 골라요.', step('aithumb').status === 'done' && J.w !== 1080 ? '지금 썸네일은 예전 가로 크기예요. "다시 만들기"를 누르면 쇼츠 크기로 다시 그려요.' : ''].filter(Boolean).join('<br>');
  }
  // ===== 자막 편집기 (CapCut 처럼): 영상 위에 자막이 바로 보이고, 줄마다 시각·글을 고쳐요 =====
  const SED = {};
  // ===== 동그라미 편집기 (스타일 입히기 칸, 실행기 api 48): 그 시각의 깨끗한 화면 위에서 동그라미를 끌어 옮기고, 이름표 글·크기·쪽·시간을 고쳐요 → Claude 없이 다시 그리기 =====
  // 좌표는 완성 화면 1080x1920. 모양·이름표 자리 계산은 실행기 ai.mjs markDraw 와 같아요.
  const MK = {};
  const MK_HOLDS = [[0, '안 멈춤'], [1, '1초'], [1.5, '1.5초'], [2.5, '2.5초'], [4, '4초']];
  const mkHold = m => m && m.hold != null ? +m.hold : m && m.look === 'spot' ? 0 : 1.5;   // 실행기 ai.mjs holdOf 와 같은 기본값
  const MK_SIDES = [['auto', '자동'], ['left', '왼쪽'], ['right', '오른쪽'], ['top', '위']];
  // ===== 강조 영역 (스포트라이트, 실행기 api 76): 붓·타원·네모로 칠한 걸 1/6 크기 칸에 그려 두고, 바깥 윤곽만 따서 도형(완성 화면 좌표)으로 저장 =====
  const MK_TOOLS = [['move', '✋ 옮기기'], ['brush', '🖌 칠하기'], ['ellipse', '⬭ 타원'], ['rect', '▭ 네모'], ['erase', '🧽 지우개']];
  const AR_S = 6, AR_W = 180, AR_H = 320, AR_CV = new WeakMap();
  const arOf = m => (m && m.look === 'spot' && Array.isArray(m.area) ? m.area.filter(p => p && p.length >= 3) : []);
  function arCv(m) {
    let c = AR_CV.get(m); if (c) return c;
    c = document.createElement('canvas'); c.width = AR_W; c.height = AR_H; const g = c.getContext('2d'); g.fillStyle = '#fff';
    for (const p of m.area || []) { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x / AR_S, y / AR_S) : g.moveTo(x / AR_S, y / AR_S)); g.closePath(); g.fill(); }
    AR_CV.set(m, c); return c;
  }
  // 칠한 칸 → 바깥 윤곽 도형들 (속 구멍은 메우고, 아주 작은 점은 버려요)
  function arTrace(cv) {
    const W = AR_W, H = AR_H, d = cv.getContext('2d').getImageData(0, 0, W, H).data, G = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) G[i] = d[i * 4 + 3] > 127 ? 1 : 0;
    const out = new Uint8Array(W * H), q = [], push = i => { if (!G[i] && !out[i]) { out[i] = 1; q.push(i); } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (y > 0) push(i - W); if (y < H - 1) push(i + W); }
    for (let i = 0; i < W * H; i++) if (!out[i]) G[i] = 1;
    const lab = new Int32Array(W * H), D8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], polys = []; let n = 0;
    for (let s0 = 0; s0 < W * H && polys.length < 8; s0++) {
      if (!G[s0] || lab[s0]) continue; n++; let cnt = 0; const stk = [s0]; lab[s0] = n;
      while (stk.length) { const i = stk.pop(), x = i % W, y = (i / W) | 0; cnt++; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && G[j] && !lab[j]) { lab[j] = n; stk.push(j); } }
      if (cnt < 12) continue;
      const ins = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === n, pts = [s0]; let cur = s0, back = 4;
      for (let it = 0; it < 4 * cnt + 16; it++) {   // 무어 이웃 따라 돌기 (시계 방향)
        const cx = cur % W, cy = (cur / W) | 0; let nx = -1, fd = -1;
        for (let k = 1; k <= 8; k++) { const dd = (back + k) % 8, x = cx + D8[dd][0], y = cy + D8[dd][1]; if (ins(x, y)) { nx = y * W + x; fd = dd; break; } }
        if (nx < 0) break;
        const pd = (fd + 7) % 8, bx = cx + D8[pd][0] - nx % W, by = cy + D8[pd][1] - ((nx / W) | 0); back = D8.findIndex(([x, y]) => x === bx && y === by);
        if (cur === s0 && pts.length > 1 && nx === pts[1]) break;
        cur = nx; pts.push(nx);
      }
      if (pts.length > 1 && pts[pts.length - 1] === s0) pts.pop();
      let P = pts.map(i => [i % W + 0.5, ((i / W) | 0) + 0.5]);
      const rdp = (A, e) => { if (A.length < 3) return A; const [ax, ay] = A[0], [bx, by] = A[A.length - 1], L = Math.hypot(bx - ax, by - ay) || 1; let mi = 0, md = 0;
        for (let i = 1; i < A.length - 1; i++) { const dd = Math.abs((bx - ax) * (ay - A[i][1]) - (ax - A[i][0]) * (by - ay)) / L; if (dd > md) { md = dd; mi = i; } }
        return md > e ? [...rdp(A.slice(0, mi + 1), e).slice(0, -1), ...rdp(A.slice(mi), e)] : [A[0], A[A.length - 1]]; };
      if (P.length > 8) { const h = P.length >> 1; P = [...rdp(P.slice(0, h + 1), 0.8).slice(0, -1), ...rdp(P.slice(h).concat([P[0]]), 0.8).slice(0, -1)]; }
      for (let k = 0; k < 2 && P.length >= 3 && P.length < 200; k++) P = P.flatMap((a, i) => { const b = P[(i + 1) % P.length]; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]]; });
      if (P.length >= 3) polys.push(P.slice(0, 380).map(([x, y]) => [Math.round(x * AR_S), Math.round(y * AR_S)]));
    }
    return polys;
  }
  const arBox = ar => { const xs = ar.flat().map(q => q[0]), ys = ar.flat().map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const arD = ar => ar.map(p => 'M' + p.map(q => q.join(' ')).join('L') + 'Z').join(' ');
  const mkKey = ep => { const s = (ep.steps || []).find(x => x.id === 'aistyle'); return ((s && s.outputs) || []).map(o => o.path + ':' + (o.mtime || 0)).join(','); };
  const mkR = r => Math.round(Math.min(260, Math.max(70, (+r || 0.11) * 1080)));
  const mkTW = t => [...String(t)].reduce((a, c) => a + (c === ' ' ? 0.25 : /[A-Z0-9]/.test(c) ? 0.47 : /[a-z]/.test(c) ? 0.38 : /[ -~]/.test(c) ? 0.4 : 0.72), 0);
  function mkShape(cx, cy, rx, ry) { const pts = [], n = 44, a0 = -2.2;
    for (let k = 0; k <= n; k++) { const t = a0 + (2 * Math.PI + 0.45) * k / n, w = 1 + 0.035 * Math.sin(3 * t + 0.6) + 0.02 * k / n; pts.push(`${Math.round(cx + rx * w * Math.cos(t))} ${Math.round(cy + ry * w * Math.sin(t))}`); }
    return 'M' + pts.join('L'); }
  function mkSvg(D, m) {
    let rx = mkR(m.r), ry = Math.round(rx * 0.8), X = Math.round(m.px), cy = Math.min(D.vy + D.vh - ry - 10, Math.max(D.vy + ry + 10, Math.round(m.py))); const col = esc(D.col), ar = arOf(m);
    if (ar.length) { const [x0, y0, x1, y1] = arBox(ar); X = Math.round((x0 + x1) / 2); cy = Math.round((y0 + y1) / 2); rx = Math.max(30, Math.round((x1 - x0) / 2)); ry = Math.max(30, Math.round((y1 - y0) / 2)); }
    let lab = ''; const t = String(m.t || '').trim();
    if (t) { const tw = mkTW(t) * 66, AL = 96, ay = cy - Math.round(ry * 0.35);
      const right = X + rx + 18 + AL + 14 + tw <= 1056, left = X - rx - 18 - AL - 14 - tw >= 24;
      const sd = m.side === 'right' ? 1 : m.side === 'left' ? -1 : m.side === 'top' ? 0 : right && (X <= 540 || !left) ? 1 : left ? -1 : 0;
      if (sd) { const tip = X + sd * (rx + 18), q = (dx, dy) => `${tip + dx * sd},${ay + dy}`;
        lab = `<polygon points="${[q(0, 0), q(30, -17), q(30, -5), q(AL, -5), q(AL, 5), q(30, 5), q(30, 17)].join(' ')}" fill="${col}" stroke="#000" stroke-width="3"/><text x="${tip + sd * (AL + 14)}" y="${ay}" text-anchor="${sd > 0 ? 'start' : 'end'}" dominant-baseline="central" fill="${col}">${esc(t)}</text>`;
      } else { const tip = cy - ry - 14, q = (dx, dy) => `${X + dx},${tip + dy}`;
        lab = `<polygon points="${[q(0, 0), q(-17, -30), q(-5, -30), q(-5, -76), q(5, -76), q(5, -30), q(17, -30)].join(' ')}" fill="${col}" stroke="#000" stroke-width="3"/><text x="${X}" y="${tip - 82}" text-anchor="middle" fill="${col}">${esc(t)}</text>`; } }
    // 스포트라이트 (실행기 api 76): 경기 화면은 검게, 동그라미 안은 노랗게 — 실행기 spotDraw 와 같은 크기(1.12배)·진하기
    const hx = Math.round(rx * 1.12), hy = Math.round(ry * 1.12), spot = m.look === 'spot';
    const hole = ar.length ? arD(ar) : `M${X + hx} ${cy}a${hx} ${hy} 0 1 0 ${-2 * hx} 0a${hx} ${hy} 0 1 0 ${2 * hx} 0Z`;
    const sp = spot ? `<g clip-path="url(#mkVa)" style="filter:blur(9px)"><path d="M0 ${D.vy - 40}H1080V${D.vy + D.vh + 40}H0Z ${hole}" fill="#000" fill-opacity=".86" fill-rule="evenodd"/><path d="${hole}" fill="#FFD600" fill-opacity=".19"/></g>` : '';
    const glow = spot ? ` style="filter:drop-shadow(0 0 12px ${col})"` : D.glow ? ' style="filter:drop-shadow(0 0 10px #fff)"' : '';
    if (ar.length) return `${sp}<g clip-path="url(#mkVa)"><path d="${hole}" fill="none" stroke="${col}" stroke-width="6" stroke-linejoin="round"${glow}/></g>${lab}`;
    return `${sp}<path d="${mkShape(X, cy, rx, ry)}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="16" stroke-linejoin="round"/><path d="${mkShape(X, cy, rx, ry)}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"${glow}/>${lab}`;
  }
  // 고른 쪽에 이름표가 안 들어가면 (화면 밖으로 잘림) 알려 줘요
  const mkCut = m => { const t = String(m.t || '').trim(); if (!t || m.del) return false; const rx = mkR(m.r), w = rx + 18 + 96 + 14 + mkTW(t) * 66;
    return m.side === 'right' ? m.px + w > 1056 : m.side === 'left' ? m.px - w < 24 : m.side === 'top' ? mkTW(t) * 33 > Math.min(m.px, 1080 - m.px) : false; };
  const mkTime = m => Math.round(Math.min(m.b - 0.05, m.a + 0.6) * 10) / 10;
  const mkFileUrl = (epId, p) => `${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent(p)}`;
  function mkFrame(epId, M, m) {
    const t = mkTime(m), k = String(t); if (M.frames[k] !== undefined) return M.frames[k];
    M.frames[k] = 0;
    runnerFetch(`/markframe?ep=${encodeURIComponent(epId)}&t=${t}`).then(r => { M.frames[k] = r.path; mkStage(epId); }).catch(() => { M.frames[k] = ''; mkStage(epId); });
    return 0;
  }
  // 💬 수다 리액션 대사 고치기 (api 186): 사진·밈 칸의 대사 목록에서 바로. M.capEd = { 자막 번호: {was, aside, text} } 고친 것만
  const mkTalk = M => runnerApi >= 186 && M.d && M.d.talk || null, capEdN = M => Object.keys(M.capEd || {}).length;
  const capOf = (M, c) => { const T = mkTalk(M); return T ? T.caps.find(x => x.a === c[0] && x.b === c[1]) || null : null; };
  function capSet(M, i, k, v) { const x = mkTalk(M).caps.find(q => q.i === i); if (!x) return; const E = M.capEd = M.capEd || {}, n = { was: x.was, aside: x.aside, text: x.text, ...(E[i] || {}), [k]: v }; if (n.aside.trim() === x.aside && n.text.trim() === x.text) delete E[i]; else E[i] = n; }
  const mkDarkDue = M => { const T = mkTalk(M); return !!T && T.darkSec != null && (M.dark || T.darkSec) !== T.darkDone; };   // 고른 검은 배경 길이가 아직 영상에 없음
  const capRows = (M, caps, edit) => caps.map((c, i) => { const x = capOf(M, c), e = x && (M.capEd || {})[x.i], open = edit && x && M.capOpen === x.i;
    const txt = e ? (e.aside.trim() || e.text.trim() ? `${e.aside.trim() ? `(${e.aside.trim()}) ` : ''}${e.text.trim().replace(/\n/g, ' ')}` : '(이 자막 빼기)') : capText(c[2]);
    return `<div class="pic-capr"><button type="button" class="pic-cap" data-mk-cap="${i}"><b>${(+c[0]).toFixed(1)}</b><span>${x && x.dark ? '🌑 ' : ''}<span data-cap-txt="${x ? x.i : ''}">${esc(txt)}</span></span></button>${edit && x ? `<button type="button" class="btn pic-ce${e ? ' primary' : ''}" data-mk-cedit="${x.i}" aria-expanded="${!!open}">${open ? '닫기' : e ? '고침' : '고치기'}</button>` : ''}</div>${open ? `<div class="pic-cf"><label>괄호 속 한마디 <span class="small">(비우면 없음)</span><input class="pl-input" data-mk-cf="aside" maxlength="24" value="${esc(e ? e.aside : x.aside)}"></label><label>대사 <span class="small">(엔터 = 줄 나누기, 3줄까지)</span><textarea class="pl-input" data-mk-cf="text" rows="2" maxlength="120">${esc(e ? e.text : x.text)}</textarea></label><p class="small" style="margin:0">글자 색과 자리는 그대로예요. 두 칸을 다 비우면 이 자막을 빼요.</p>${e ? `<button type="button" class="btn ghost" data-mk-cundo="${x.i}">원래 글로</button>` : ''}</div>` : ''}`; }).join('');
  const DARKS = [1.5, 2.5, 3.5, 5];
  const darkBox = M => { const T = mkTalk(M); if (!T || T.darkSec == null) return ''; const now = M.dark || T.darkSec; return `<div class="mk-time" style="margin:12px 0"><b>🌑 마지막 검은 배경 길이</b><div class="mk-ctl">${[...new Set([...DARKS, now])].sort((a, b) => a - b).map(v => `<button type="button" class="btn${v === now ? ' primary' : ''}" data-mk-dark="${v}" aria-pressed="${v === now}">${v}초</button>`).join('')}</div><p class="small" style="margin:0">반전 자막이 검은 화면에 이만큼 떠 있어요. 말이 먼저 끝나면 나머지는 소리 없이 이어지고, 그다음 ㅋㅋㅋ가 나와요.</p></div>`; };
  const mkDirty = M => !!M.list && (capEdN(M) > 0 || (!!M.dark && !!mkTalk(M) && M.dark !== mkTalk(M).darkSec) || JSON.stringify(M.list) !== M.orig || JSON.stringify(M.grays || []) !== (M.gOrig || '[]') || JSON.stringify(M.pics || []) !== (M.pOrig || '[]'));
  // 동그라미 자동 저장 (12/24 Daniel: 고친 동그라미가 다시 그리기·새로고침 때 사라짐): 고치는 즉시 브라우저에 저장, 다시 열면 되살려요. "저장"으로 영상에 넣으면 지워요.
  const mkCutOf = ep => { const s = (ep.steps || []).find(x => x.id === 'aicut'); const o = ((s && s.outputs) || []).find(o => o.path === '편집/AI컷.json'); return String((o && o.mtime) || ''); };
  function mkAutoSave(epId, M, dirty) {
    if (!dirty || !M.list) return;
    const sig = JSON.stringify([M.list, M.grays || [], M.pics || [], M.capEd || {}, M.dark || 0]); if (M.savedSig === sig) return;
    const ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId);
    M.savedSig = sig; (db.ytMkEdits = db.ytMkEdits || {})[epId] = { list: M.list, grays: M.grays || [], pics: M.pics || [], caps: M.capEd || {}, dark: M.dark || 0, cut: ep ? mkCutOf(ep) : '', at: Date.now() }; persist();
  }
  function mkDropSaved(epId) { if (db.ytMkEdits && db.ytMkEdits[epId]) { delete db.ytMkEdits[epId]; persist(); } }
  // 동그라미 고치기 칸은 동그라미만, 최종 효과 칸(data-mode="hl")은 하이라이트(스포트라이트)만 보여 줘요. 저장은 둘 다 같이
  const mkHl = el => !!el && el.dataset.mode === 'hl';
  const mkVis = (M, hl) => (M.list || []).map((x, i) => i).filter(i => (M.list[i].look === 'spot') === hl);
  const mkTool = (M, hl) => M.tool || (hl ? 'tap' : 'move');
  // 하이라이트: 누른 자리에 사람 크기(세로로 긴) 타원 빛. S = 빛 높이(1920 기준 px)
  const HL_S0 = 620;
  const hlEll = (x, y, S) => { const rx = S * 0.36, ry = S / 2, P = []; for (let k = 0; k < 36; k++) { const a = k / 36 * 2 * Math.PI; P.push([Math.round(Math.min(1080, Math.max(0, x + rx * Math.cos(a)))), Math.round(Math.min(1920, Math.max(0, y + ry * Math.sin(a))))]); } return [P]; };
  const hlSize = m => { const ar = arOf(m); if (m.hs) return m.hs; if (!ar.length) return HL_S0; const b = arBox(ar); return Math.max(120, Math.round(b[3] - b[1])); };
  const HL_TOOLS = [['tap', '👆 누르기·옮기기'], ['brush', '🖌 붓으로 더 칠하기'], ['erase', '🧽 지우개']];
  const HL_DUR = [1, 2, 3, 5];
  // 📷 사진 넣기 (최종 효과, 실행기 api 85): 사진을 올리고 → 자막 줄을 누르거나 시간 막대를 끌어 구간을 정하고 → 모양을 골라요
  const PIC_MODES = [['card', '🃏 카드'], ['sticker', '✂️ 스티커'], ['full', '⬛ 꽉 채우기'], ['fit', '🖼 통째로'], ['top', '⬒ 위 절반']];
  const PIC_TIP = { sticker: '테두리 없이 그대로 톡 올라와요. 배경 지운 png·밈 짤에 좋아요. 화면에서 끌어 옮기고, 크기는 아래 막대로.', card: '영상 위에 폴라로이드 카드가 툭 올라와요. 화면에서 끌어 옮기고, 크기는 아래 막대로.', full: '경기 화면 칸을 사진으로 꽉 채우고 천천히 확대돼요. 얼굴·장면 사진에 좋아요.', fit: '사진이 잘리지 않게 통째로 보여 줘요. 뒤는 같은 사진을 흐리게 — 기사·표·대진표 캡처에 좋아요.', top: '경기 화면 위쪽 반은 사진, 아래쪽 반은 경기가 그대로 보여요. 말하면서 비교할 때 좋아요.' };
  const PIC_NAME = { card: '카드', sticker: '스티커', full: '꽉 채우기', fit: '통째로', top: '위 절반' };
  const picVid = p => /\.mp4$/.test(p.f || '');
  const picImg = (epId, p) => mkFileUrl(epId, picVid(p) ? p.f.replace(/\.mp4$/, '.jpg') : p.f);   // 움직이는 밈은 표지 jpg 로 미리보기
  const picLabel = p => `${p.a.toFixed(1)}~${p.b.toFixed(1)}초 · ${picVid(p) ? '밈 ' : ''}${PIC_NAME[p.mode]}${picVid(p) && p.snd !== false ? ' 🔊' : ''}`;
  let MEMES = null, MEMES_AT = 0;   // 밈 서랍 (~/Desktop/유투브/밈, 에피소드끼리 같이 써요)
  const memeUrl = n => `${RUNNER}/memefile?name=${encodeURIComponent(n)}`;
  const memeLoad = (id, force) => { if (runnerApi < 86 || (!force && Date.now() - MEMES_AT < 60000)) return; MEMES_AT = Date.now();
    fetch(RUNNER + '/memes').then(r => r.json()).then(j => { MEMES = j && j.list ? j : { list: [] }; const el = document.getElementById('plMk'); if (el && el.dataset.ep === id) mkPaint(id); }).catch(() => { MEMES = { list: [] }; }); };
  const PIC_DIM = {};
  const picDim = (epId, p, cb) => { const k = p.f; if (PIC_DIM[k]) return PIC_DIM[k]; PIC_DIM[k] = p.w && p.h ? [p.w, p.h] : [4, 3];
    if (!(p.w && p.h)) { const im = new Image(); im.onload = () => { PIC_DIM[k] = [im.naturalWidth || 4, im.naturalHeight || 3]; cb && cb(); }; im.src = picImg(epId, p); } return PIC_DIM[k]; };
  // 사진·밈 단계 미리보기: 지금까지 만든 작업본(자막·효과·소리)을 그대로 틀어요. 자막이 스타일본보다 옛날 것이거나 아직 없으면 스타일본, 그것도 없으면 1차 컷
  function mkFinOf(epId) {
    const ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return null;
    const out = (id, f) => { const st = (ep.steps || []).find(x => x.id === id && x.status === 'done'), o = st && (st.outputs || []).find(x => x.path === f && x.exists); return o || null; };
    const sty = out('aistyle', '편집/AI스타일본.mp4'), sub = out('aisubs', '편집/AI완성.mp4'), o = sub && (!sty || (sub.mtime || 0) >= (sty.mtime || 0)) ? sub : sty;
    return o ? { path: o.path, mtime: o.mtime || 0, subs: o === sub, holds: (ep.holds || []).map(x => ({ t: +x.t, h: +x.h })) } : null;
  }
  // 💬 자막 단계 실시간 미리보기 (api 187): 자막 없는 스타일본 위에, 고치는 대사를 실행기가 계산한 자리·색 그대로 얹어요
  const mkCapBase = epId => { const ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId), s = ep && (ep.steps || []).find(x => x.id === 'aistyle'), o = s && (s.outputs || []).find(x => x.path === '편집/AI스타일본.mp4' && x.exists); return o && runnerApi >= 187 ? { path: o.path, mtime: o.mtime || 0, subs: false, holds: [] } : null; };
  const capSend = M => Object.entries(M.capEd || {}).map(([i, q]) => ({ i: +i, was: q.was, aside: q.aside, text: q.text }));
  function capView(epId) {
    const M = MK[epId]; if (!M || !mkTalk(M) || runnerApi < 187) return; const sig = JSON.stringify([capSend(M), M.dark || 0, M.d.at]); if (M.cvSig === sig) return; M.cvSig = sig;
    runnerFetch('/capview', { ep: epId, caps: capSend(M), darkSec: M.dark || mkTalk(M).darkSec || 0 }).then(d => { if (M.cvSig !== sig) return; M.cv = d; const el = document.getElementById('plMk'); if (el && el.dataset.cap && el.dataset.ep === epId) mkLive(el, M); }).catch(() => { M.cvSig = ''; });
  }
  const capSvg = (M, t) => { const V = M.cv; if (!V || (M.capHeld && t >= M.d.dur - 0.06)) return ''; const D = M.d, r = V.rows.find(q => t >= q.a && t < q.b) || (M.capHold ? V.rows[V.rows.length - 1] : null); if (!r) return '';
    const F = "font-family:'Apple SD Gothic Neo','AppleSDGothicNeo-Heavy',sans-serif;font-weight:900;paint-order:stroke;stroke-linejoin:round", an = { L: 'start', C: 'middle', R: 'end' };
    const tx = (o, glow) => `<text x="${o.x}" y="${o.y + o.fs * 0.3}" text-anchor="${an[o.side]}" xml:space="preserve" style="${F};font-size:${(o.fs * 0.83).toFixed(1)}px;letter-spacing:${o.sp}px${o.it ? ';font-style:italic' : ''};stroke:${glow || '#000'};stroke-width:${(glow ? 19 : o.bord) * 2}px${glow ? ';filter:blur(7px)' : ''}">${o.parts.map(([s, c]) => `<tspan fill="${glow || c}">${esc(s)}</tspan>`).join('')}</text>`;
    return (r.dark ? `<rect x="${D.vx || 0}" y="${D.vy}" width="${D.vw || 1080}" height="${D.vh}" fill="#000"/>` : '') + r.T.filter(o => o.glow).map(o => tx(o, o.glow)).join('') + r.T.map(o => tx(o)).join('') + r.B.map(o => `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${o.c}" stroke="#000" stroke-width="${o.bord * 2}" paint-order="stroke"/>`).join(''); };
  // 말이 먼저 끝나면 검은 화면을 고른 시간만큼 멈춰서 보여 주고, 그다음 ㅋㅋㅋ
  function capTick(el, M, v) {
    const D = M.d, h = M.cv && M.cv.hold || 0; if (v.currentTime < D.dur - 0.3) { M.capHeld = false; if (M.capHold) { clearTimeout(M.capHold); M.capHold = 0; } return; }
    if (h > 0 && !M.capHeld && !M.capHold && !v.paused && v.currentTime >= D.dur - 0.05) { v.pause(); M.capHold = setTimeout(() => { M.capHold = 0; M.capHeld = true; if (document.body.contains(v)) v.play().catch(() => {}); }, h * 1000); mkLive(el, M); }
  }
  // 작업본은 동그라미 멈춤만큼 길어요: 영상 시각 ↔ 편집 시각(멈춤 전). 1차 컷을 틀 때(M.fin 없음)는 그대로. 실행기 toPreT·toPostT 와 같은 계산
  const mkPre = (M, x) => { const F = M.fin; if (!F) return x; let acc = 0; for (const h of F.holds) { const a = h.t + acc; if (x <= a) break; if (x < a + h.h) return h.t; acc += h.h; } return Math.min(+M.d.dur || 9e9, Math.max(0, x - acc)); };
  const mkPost = (M, t) => { const F = M.fin; if (!F) return t; let acc = 0; for (const h of F.holds) { if (h.t < t) acc += h.h; else break; } return t + acc; };
  const mkNow = (M, v) => v && Number.isFinite(v.currentTime) ? mkPre(M, v.currentTime) : (M.t || 0);
  const picSig = p => JSON.stringify([p.f, p.a, p.b, p.mode, p.x, p.y, p.s, p.snd !== false]);
  const picBaked = M => new Set(M.fin ? JSON.parse(M.pOrig || '[]').map(picSig) : []);   // 작업본에 이미 그려져 있는 사진
  const picGone = M => { const now = new Set((M.pics || []).map(picSig)); return [...picBaked(M)].some(x => !now.has(x)); };   // 작업본에는 있는데 지금은 옮기거나 뺀 사진
  const capText = t => String(t || '').replace(/^\s*\[[LRC][TB]?\]\s*/, '').replace(/^■\s*/, '').replace(/(^|\s)[!~](?=\S)/g, '$1').trim();   // 수다 리액션 자막의 자리·색 표시는 빼고 읽기 좋게
  const picAt = (M, t) => (M.pics || []).map((p, i) => ({ p, i })).filter(({ p }) => t >= p.a && t < p.b);
  const picOrder = M => { const o = (M.pics || []).map((p, i) => i).sort((x, y) => M.pics[x].a - M.pics[y].a); return i => o.indexOf(i); };
  const picCard = (p, dim) => { let w = p.s, h = Math.round(p.s * dim[1] / dim[0]); if (h > 1100) { w = Math.round(w * 1100 / h); h = 1100; } return [w, h]; };
  function picSvg(epId, D, M, p, i, ghost) {
    const u = esc(picImg(epId, p)), vx = D.vx || 0, vw = D.vw || 1080, op = ghost ? ' opacity=".4"' : '';
    if (p.mode === 'full') return `<image href="${u}" x="${vx}" y="${D.vy}" width="${vw}" height="${D.vh}" preserveAspectRatio="xMidYMid slice"${op}/>`;
    if (p.mode === 'top') { const hh = Math.round(D.vh / 2); return `<g${op}><image href="${u}" x="${vx}" y="${D.vy}" width="${vw}" height="${hh}" preserveAspectRatio="xMidYMid slice"/><rect x="${vx}" y="${D.vy + hh - 8}" width="${vw}" height="8" fill="#D3242E"/></g>`; }
    if (p.mode === 'fit') return `<g${op} clip-path="url(#mkVa)"><image href="${u}" x="${vx}" y="${D.vy}" width="${vw}" height="${D.vh}" preserveAspectRatio="xMidYMid slice" style="filter:blur(14px) brightness(.8)"/><image href="${u}" x="${vx + 30}" y="${D.vy + 30}" width="${vw - 60}" height="${D.vh - 60}" preserveAspectRatio="xMidYMid meet"/></g>`;
    if (p.mode === 'sticker') { const [w, h] = picCard(p, picDim(epId, p, () => mkLive(document.getElementById('plMk'), M)));
      return `<g transform="translate(${p.x} ${p.y})"${op}><image href="${u}" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" preserveAspectRatio="none"/>${i === M.psel && !ghost ? `<rect x="${-w / 2 - 8}" y="${-h / 2 - 8}" width="${w + 16}" height="${h + 16}" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="16 10"/>` : ''}</g>`; }
    const [w, h] = picCard(p, picDim(epId, p, () => mkLive(document.getElementById('plMk'), M))), ang = (picOrder(M)(i) % 2 ? 1 : -1) * 2.86, W2 = w + 34, H2 = h + 34;
    return `<g transform="translate(${p.x} ${p.y}) rotate(${ang})"${op}><rect x="${-W2 / 2}" y="${-H2 / 2}" width="${W2}" height="${H2}" fill="#000"/><rect x="${-W2 / 2 + 3}" y="${-H2 / 2 + 3}" width="${W2 - 6}" height="${H2 - 6}" fill="#fff"/><image href="${u}" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" preserveAspectRatio="none"/><rect x="-70" y="${-H2 / 2}" width="140" height="30" fill="#D3242E" fill-opacity=".92"/>${i === M.psel && !ghost ? `<rect x="${-W2 / 2 - 8}" y="${-H2 / 2 - 8}" width="${W2 + 16}" height="${H2 + 16}" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="16 10"/>` : ''}</g>`;
  }
  // 자막 줄 고르기: 고른 줄과 이어진 줄을 누르면 늘어나고, 떨어진 줄을 누르면 그 줄로 새로, 끝 줄을 다시 누르면 줄어요
  function picCapPick(p, caps, i) {
    const c = caps[i], inR = x => x[0] >= p.a - 0.05 && x[1] <= p.b + 0.05, sel = caps.map((x, k) => inR(x) ? k : -1).filter(k => k >= 0);
    if (inR(c)) { if (sel.length > 1 && (i === sel[0] || i === sel[sel.length - 1])) { const rest = sel.filter(k => k !== i); p.a = caps[rest[0]][0]; p.b = caps[rest[rest.length - 1]][1]; } else { p.a = c[0]; p.b = c[1]; } }
    else if (sel.length && (i === sel[0] - 1 || i === sel[sel.length - 1] + 1)) { p.a = Math.min(p.a, c[0]); p.b = Math.max(p.b, c[1]); }
    else { p.a = c[0]; p.b = c[1]; }
    if (p.b - p.a < 0.5) p.b = p.a + 0.5;
  }
  // 화면(사진 + 동그라미)과 목록 글자만 다시: 입력 중인 칸은 그대로 둬요
  function mkStage(epId) {
    const el = document.getElementById('plMk'), M = MK[epId]; if (!el || el.dataset.ep !== epId || !M || !M.d) return;
    const m = M.list[M.sel], st = el.querySelector('#plMkStage'); if (!st) return;
    mkLive(el, M); const hl = mkHl(el);
    el.querySelectorAll('[data-mk-sel]').forEach(b => { const x = M.list[+b.dataset.mkSel]; b.textContent = `${x.a.toFixed(1)}~${x.b.toFixed(1)}초 · ${x.t || (hl ? '하이라이트' : '(글 없음)')}`; b.classList.toggle('del', !!x.del); });
    const dirty = mkDirty(M), ep = ytItem().ep, run = !!(ep && ep.running); mkAutoSave(epId, M, dirty);
    const sv = el.querySelector('[data-mk-act="save"]'), rs = el.querySelector('[data-mk-act="reset"]'), ms = el.querySelector('.mk-msg');
    const due = !!el.dataset.cap && mkDarkDue(M); if (sv) sv.disabled = !(dirty || due) || M.busy || run; if (rs) rs.disabled = !dirty || M.busy;
    if (ms) ms.textContent = m && mkCut(m) ? '⚠ 이름표가 화면 밖으로 잘려요. 동그라미를 옮기거나 이름표 쪽을 바꾸세요.' : M.busy ? '다시 그리는 중…' : run ? '다른 단계가 도는 중이에요. 끝나면 다시 그릴 수 있어요.' : dirty ? `고친 게 있어요${capEdN(M) ? ` (대사 ${capEdN(M)}줄)` : ''}. 다시 그려야 영상에 들어가요.` : due ? `지금 영상은 검은 배경이 예전 길이예요. 다시 그리면 ${M.dark || mkTalk(M).darkSec}초로 바뀌어요.` : '영상과 같아요.';
    const dl = el.querySelector('[data-mk-act="del"]'); if (dl && m) dl.textContent = m.del ? '되살리기' : hl ? '이 하이라이트 빼기' : '이 동그라미 빼기';
    el.querySelectorAll('[data-mk-psel]').forEach(b => { const p = (M.pics || [])[+b.dataset.mkPsel], s0 = b.querySelector('span'); if (p && s0) s0.textContent = picLabel(p); });
    const pw = el.querySelector('.pic-when'), ps = (M.pics || [])[M.psel]; if (pw && ps) pw.textContent = `${ps.a.toFixed(1)} ~ ${ps.b.toFixed(1)}초 (${(ps.b - ps.a).toFixed(1)}초)`;
    if (ps) { el.querySelectorAll('[data-mk-cap]').forEach(b => { const c = (M.d.caps || [])[+b.dataset.mkCap]; if (c) b.classList.toggle('on', c[0] >= ps.a - 0.05 && c[1] <= ps.b + 0.05); }); for (const f of ['a', 'b']) { const inp = el.querySelector(`[data-mk-pf="${f}"]`); if (inp && inp !== document.activeElement) inp.value = ps[f].toFixed(1); } }
    if (m) for (const f of ['a', 'b']) { const inp = el.querySelector(`[data-mk-f="${f}"]`); if (inp && inp !== document.activeElement) inp.value = (Math.round(m[f] * 10) / 10).toFixed(1); }
  }
  // 실시간: 영상이 도는 시각에 보이는 동그라미를 그대로 그려요 (고르는 중인 동그라미는 시간 밖이어도 흐리게 보여서 끌 수 있어요)
  function mkLive(el, M) {
    const st = el.querySelector('#plMkStage'), v = st && st.querySelector('video'); if (!st || !M || !M.d) return;
    const D = M.d, t = mkNow(M, v), sel = M.list[M.sel], hl = mkHl(el);
    const pt = hl && M.tab === 'pic', on = pt ? [] : M.list.map((x, i) => ({ x, i })).filter(({ x }) => !x.del && (x.look === 'spot') === hl && t >= x.a && t < x.b);
    const baked = pt ? picBaked(M) : null, pv = pt ? picAt(M, t).filter(({ p, i }) => !baked.has(picSig(p)) || (i === M.psel && v && v.paused)) : [], psel = pt && (M.pics || [])[M.psel], pg = psel && !(t >= psel.a && t < psel.b) ? picSvg(el.dataset.ep, D, M, psel, M.psel, true) : '';
    const ghost = pt ? pg : sel && !sel.del && !(t >= sel.a && t < sel.b) ? `<g opacity=".35">${mkSvg(D, sel)}</g>` : '';
    st.querySelector('svg').innerHTML = `<defs><clipPath id="mkVa"><rect x="${D.vx || 0}" y="${D.vy}" width="${D.vw || 1080}" height="${D.vh}"/></clipPath></defs><rect x="${(D.vx || 0) + 2}" y="${D.vy}" width="${(D.vw || 1080) - 4}" height="${D.vh}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="4" stroke-dasharray="18 14"/>${ghost}${on.map(({ x, i }) => `<g opacity="${i === M.sel ? 1 : 0.6}">${mkSvg(D, x)}</g>`).join('')}${pv.map(({ p, i }) => picSvg(el.dataset.ep, D, M, p, i, false)).join('')}${el.dataset.cap ? capSvg(M, t) : ''}${hl && !pt && !on.length && (!v || v.paused) ? '<text x="540" y="220" text-anchor="middle" fill="#fff" style="font-size:60px">강조할 사람을 누르세요</text>' : ''}${M.drag ? `<rect x="0" y="0" width="1080" height="1920" fill="#000" fill-opacity=".55"/><text x="540" y="960" text-anchor="middle" fill="#fff" style="font-size:64px">여기에 놓으면 사진 추가</text>` : ''}${M.cur && sel && sel.look === 'spot' && /brush|erase/.test(mkTool(M, hl)) ? `<circle cx="${M.cur[0]}" cy="${M.cur[1]}" r="${(M.brush || (hl ? 120 : 70)) / 2}" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="${M.tool === 'erase' ? '10 8' : '0'}"/>` : ''}`;
    const tl = el.querySelector('#plMkTl'); if (tl) {
      const pct = x => (Math.max(0, Math.min(D.dur, x)) / (D.dur || 1) * 100).toFixed(2) + '%';
      tl.querySelector('.mk-ph').style.left = pct(t);
      tl.querySelectorAll('[data-mk-pseg]').forEach(b => { const p = (M.pics || [])[+b.dataset.mkPseg]; if (!p) return; b.style.left = pct(p.a); b.style.width = `calc(${pct(p.b)} - ${pct(p.a)})`; b.classList.toggle('on', +b.dataset.mkPseg === M.psel); });
      const dr = tl.querySelector('.mk-drag'); if (dr) { if (M.tlDrag) { const [x0, x1] = [Math.min(...M.tlDrag), Math.max(...M.tlDrag)]; dr.style.display = 'block'; dr.style.left = pct(x0); dr.style.width = `calc(${pct(x1)} - ${pct(x0)})`; } else dr.style.display = 'none'; }
      tl.querySelectorAll('[data-mk-seg]').forEach(b => { const x = M.list[+b.dataset.mkSeg]; if (!x) return; b.style.left = pct(x.a); b.style.width = `calc(${pct(x.b)} - ${pct(x.a)})`; b.classList.toggle('on', +b.dataset.mkSeg === M.sel); b.classList.toggle('del', !!x.del); });
    }
    if (pt) { const k = (D.caps || []).findIndex(c => t >= c[0] - 0.02 && t < c[1]); el.querySelectorAll('[data-mk-cap]').forEach(b => { const on = +b.dataset.mkCap === k; if (on && !b.classList.contains('now') && v && !v.paused) { const bx = b.closest('.pic-caps'); bx.scrollTop = Math.max(0, b.offsetTop - bx.offsetTop - bx.clientHeight / 2); } b.classList.toggle('now', on); });
      const gn = el.querySelector('.mk-gone'); if (gn) gn.hidden = !picGone(M); }
    if (v && hl && !M.fin) { const g = (M.grays || []).some(x => t >= x[0] && t < x[1]); v.style.filter = D.gray || g ? 'grayscale(1)' : ''; }
    const tc = el.querySelector('.mk-tc'); if (tc) tc.textContent = `${t.toFixed(1)} / ${(+D.dur || 0).toFixed(1)}초`;
    const pb = el.querySelector('[data-mk-act="play"]'); if (pb && v) pb.textContent = v.paused ? '▶ 재생' : '⏸ 멈춤';
  }
  function mkPaint(epId) {
    const el = document.getElementById('plMk'), M = MK[epId]; if (!el || !M) return;
    if (el.dataset.only) M.tab = el.dataset.only;   // 사진·밈 단계 / 최종 효과 단계: 각자 자기 것만
    const capOnly = !!el.dataset.cap; if (capOnly) M.psel = -1;   // 수다 리액션의 자막 단계: 대사 고치기만 (사진은 사진·밈 단계에서)
    el.dataset.ep = epId;
    const hl = mkHl(el), W = hl ? '하이라이트' : '동그라미';
    if (M.err) { el.innerHTML = `<section class="mk-box"><p class="pl-error">${esc(M.err)}</p></section>`; return; }
    if (!M.d) { el.innerHTML = `<section class="mk-box"><p class="small">${W} 불러오는 중…</p></section>`; return; }
    M.fin = capOnly ? mkCapBase(epId) || mkFinOf(epId) : hl && M.tab === 'pic' && !M.raw ? mkFinOf(epId) : null; if (capOnly) { if (!mkCapBase(epId)) M.cv = null; else capView(epId); } el.dataset.fin = M.fin ? M.fin.path + M.fin.mtime : '';
    const vis = mkVis(M, hl); if (!vis.includes(M.sel)) M.sel = vis.length ? vis[0] : -1;
    const m = M.list[M.sel], D = M.d, n = v => (Math.round(v * 10) / 10).toFixed(1), tool = mkTool(M, hl);
    const time = m ? `<div class="wide mk-time"><b>보이는 시간</b><div class="mk-f"><label>나오는 시각 (초)<input class="pl-input" type="number" data-mk-f="a" min="0" max="${D.dur}" step="0.1" value="${n(m.a)}"></label>
        <label>사라지는 시각 (초)<input class="pl-input" type="number" data-mk-f="b" min="0" max="${D.dur}" step="0.1" value="${n(m.b)}"></label></div>
        <p class="small" style="margin:0"><button type="button" class="pl-link" data-mk-act="seekA">▶ 이 구간 보기</button> · 숫자를 고치거나, 영상을 멈추고 <b>[</b> 지금부터 · <b>]</b> 지금까지</p></div>` : '';
    const side = m ? `<label>이름표 쪽<select class="pl-input" data-mk-f="side">${MK_SIDES.map(([v, l]) => `<option value="${v}"${m.side === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : '';
    const del = m ? `<p class="wide"><button type="button" class="btn" data-mk-act="del">${m.del ? '되살리기' : `이 ${W} 빼기`}</button></p>` : '';
    const fields = !m ? `<p class="small">${hl ? '아직 하이라이트가 없어요. 왼쪽 영상을 강조할 순간에 멈추고 사람을 누르세요.' : '동그라미가 없어요. "＋ 동그라미 추가"로 넣으세요.'}</p>`
      : hl ? `<div class="mk-f">
        <div class="wide mk-time"><b>모양</b>
          <div class="mk-ctl">${HL_TOOLS.map(([v, l]) => `<button type="button" class="btn${tool === v ? ' primary' : ''}" data-mk-tool="${v}" aria-pressed="${tool === v}">${l}</button>`).join('')}</div>
          ${tool === 'tap' ? `<label class="small">빛 크기 <input type="range" data-mk-hs min="240" max="1400" step="20" value="${hlSize(m)}"${arOf(m).length ? '' : ' disabled'}></label>
          <p class="small" style="margin:0">화면에서 사람을 누르면 그 사람을 감싸는 빛이 생기고, 끌면 따라 옮겨져요.</p>`
          : `<label class="small">붓 크기 <input type="range" data-mk-brush min="40" max="300" step="10" value="${M.brush || 120}"></label>
          <p class="small" style="margin:0">${tool === 'erase' ? '빛에서 빼고 싶은 곳을 문지르세요.' : '빛을 더 넓히고 싶은 곳(팔·다리 등)을 문지르세요.'}</p>`}</div>
        <div class="wide mk-time"><b>${n(m.a)}초부터 얼마나 보일까</b>
          <div class="mk-ctl">${HL_DUR.map(d => `<button type="button" class="btn${Math.abs(m.b - m.a - d) < 0.05 ? ' primary' : ''}" data-mk-dur="${d}">${d}초</button>`).join('')}<button type="button" class="btn ghost" data-mk-act="seekA">▶ 확인</button></div>
          <details><summary class="small">시간 직접 고치기</summary><div class="mk-f" style="margin-top:8px"><label>나오는 시각 (초)<input class="pl-input" type="number" data-mk-f="a" min="0" max="${D.dur}" step="0.1" value="${n(m.a)}"></label>
            <label>사라지는 시각 (초)<input class="pl-input" type="number" data-mk-f="b" min="0" max="${D.dur}" step="0.1" value="${n(m.b)}"></label></div></details></div>
        <label class="wide">이름표 글 <span class="small">(선택 · 비우면 빛만)</span><input class="pl-input" data-mk-f="t" maxlength="12" value="${esc(m.t)}" placeholder="예: 엄마"></label>
        ${del}</div>`
      : `<div class="mk-f">${time}
        <label class="wide">화살표 이름표 글 <span class="small">(비우면 동그라미만)</span><input class="pl-input" data-mk-f="t" maxlength="12" value="${esc(m.t)}" placeholder="예: 미끼, 손목 컨트롤"></label>
        <label>동그라미 크기<input type="range" data-mk-f="r" min="0.065" max="0.24" step="0.005" value="${m.r}"></label>
        ${side}${runnerApi >= 101 ? `<div class="wide mk-time"><b>⏸ 동그라미가 뜨면 영상 멈추기</b>
          <div class="mk-ctl">${MK_HOLDS.map(([v, l]) => `<button type="button" class="btn${Math.abs(mkHold(m) - v) < 0.05 ? ' primary' : ''}" data-mk-hold="${v}" aria-pressed="${Math.abs(mkHold(m) - v) < 0.05}">${l}</button>`).join('')}</div>
          <p class="small" style="margin:0">동그라미와 이름표가 다 그려진 순간 화면을 그대로 멈춰서, 보는 사람이 글을 다 읽고 넘어가요. 그만큼 영상이 길어져요. (처음 2초 인트로 안에서는 안 멈춰요)</p></div>` : ''}${del}</div>`;
    const head = hl ? '<b>하이라이트</b><span class="small"><b>①</b> 재생하다 강조할 순간에 멈추고 <b>②</b> 화면에서 사람을 누르면 그 사람만 밝게, 나머지는 어둡게 돼요 <b>③</b> "하이라이트 넣어 다시 그리기"</span>'
      : '<b>동그라미 고치기</b><span class="small">영상을 틀어 놓고 보면서 고쳐요. 화면을 누르거나 끌면 동그라미가 그 자리로 가고, "지금부터 나오기 / 지금까지 보이기"로 나오는 시간을 정해요. 다 고치고 "다시 그리기"를 누르면 Claude 없이 바로 그려요. 점선 = 영상 칸.</span>';
    const pt = hl && M.tab === 'pic', rate = pt ? M.rateP || 1 : M.rate || 0.5, canFin = pt && !capOnly && !!mkFinOf(epId), P = M.pics || [], ps = P[M.psel], caps = D.caps || [], pOld = runnerApi < 85;
    if (pt && !capOnly && !ps && P.length) { M.psel = 0; return mkPaint(epId); }
    const tabs = hl && !el.dataset.only ? `<div class="mk-tabs" role="tablist"><button type="button" role="tab" class="mk-tab${pt ? '' : ' on'}" aria-selected="${!pt}" data-mk-tab="hl">✨ 하이라이트·흑백</button><button type="button" role="tab" class="mk-tab${pt ? ' on' : ''}" aria-selected="${pt}" data-mk-tab="pic">📷 사진·밈 넣기${P.length ? ` <span class="mk-n">${P.length}</span>` : ''}</button></div>` : '';
    const pHead = '<b>사진·밈 넣기</b><span class="small"><b>①</b> 글로 찾기, 직접 올리기, 또는 밈 서랍에서 고르기 <b>②</b> 자막 줄을 눌러 그 말이 나오는 동안 띄우기 (또는 왼쪽 시간 막대를 끌기) <b>③</b> 모양 고르기 → "다시 그리기"</span>';
    const mOld = runnerApi < 86, ML = MEMES && MEMES.list || [];
    const drawer = mOld ? '' : `<details class="pic-drawer"${!P.length || M.drawer ? ' open' : ''} data-mk-drawer><summary><b>🗂 밈 서랍</b> <span class="small">${MEMES ? `${ML.length}개 · 누르면 이 영상에 들어가요` : '불러오는 중…'}</span></summary>
      ${ML.length ? `<div class="meme-grid">${ML.slice(0, 120).map(m => `<button type="button" class="meme" data-mk-meme="${esc(m.name)}" title="${esc(m.name)}">${m.kind === 'vid' ? `<video src="${esc(memeUrl(m.name))}" muted loop autoplay playsinline preload="metadata"></video><i>▶</i>` : `<img src="${esc(memeUrl(m.name))}" alt="" loading="lazy">${m.kind === 'gif' ? '<i>GIF</i>' : ''}`}<span>${esc(m.name.replace(/\.[^.]+$/, ''))}</span></button>`).join('')}</div>` : MEMES ? '<p class="small" style="margin:6px 0">아직 비어 있어요. 넣은 사진·밈에서 <b>⭐ 밈 서랍에 넣어 두기</b>를 누르거나, 맥의 <b>유투브/밈</b> 폴더에 짤을 넣어 두면 여기 떠요.</p>' : ''}</details>`;
    if (pt && !mOld) memeLoad(epId);
    // 글로 적으면 AI 가 사진을 찾아 넣어요 (12/30 Daniel: "하빕" 이라고 치면 알아서)
    const FD = M.find || {}, FR = FD.res, fOk = runnerApi >= 190;
    const finder = `<form class="mk-time pic-find" data-mk-find><b>🔎 글로 찾아 넣기</b>
      <div class="mk-ctl"><input class="pl-input" data-mk-findq maxlength="80" aria-label="찾을 사진" placeholder="예: 하빕 · 놀란 고양이 짤" value="${esc(FD.q || '')}" ${fOk && !FD.busy ? '' : 'disabled'} style="flex:1;min-width:160px"><button class="btn primary" ${fOk && !FD.busy ? '' : 'disabled'}>${FD.busy ? '찾는 중…' : 'AI가 찾아 넣기'}</button></div>
      <p class="small" role="status" style="margin:0">${!fOk ? '맥 실행기를 업데이트하면 쓸 수 있어요.' : FD.busy ? `<b>"${esc(FD.busy)}"</b> 사진을 찾아서 AI가 하나씩 보고 고르는 중이에요. 1분 안팎 걸려요.` : FD.err ? `<b>${esc(FD.err)}</b>` : FR ? (FR.pic ? `<b>${esc(FR.what || FR.q)}</b> 사진을 넣었어요 (출처: ${esc(FR.pic.src)}). 마음에 안 들면 아래에서 바꾸세요.` : esc(FR.note)) : '사람 이름이나 상황을 적으면 AI가 맞는 사진을 골라 지금 멈춘 장면에 넣어요. 출처는 사진이 뜨는 동안 맨 아래 줄에 나와요.'}</p>
      ${FR && FR.list.length && !FD.busy ? `<div class="meme-grid">${FR.list.map(x => `<button type="button" class="meme${x.n === FD.used ? ' on' : ''}" data-mk-found="${x.n}" aria-pressed="${x.n === FD.used}" title="${esc(x.title)}"><img src="${esc(mkFileUrl(epId, x.img))}" alt="${esc(x.title)}" loading="lazy">${x.good ? '<i>AI 추천</i>' : ''}<span>${esc(x.site)}</span></button>`).join('')}</div>` : ''}</form>`;
    const cPanel = !mkTalk(M) || !caps.length ? '<p class="small">아직 고칠 대사가 없어요. 자막을 먼저 넣어 주세요.</p>' : `<div class="mk-time"><b>대사 ${caps.length}줄</b><p class="small" style="margin:0">대사를 누르면 그 장면부터 소리와 함께 나와요. <b>고치기</b>를 누르고 글을 바꾸면 왼쪽 영상 자막이 <b>바로</b> 바뀌어요.</p><div class="pic-caps cap-all">${capRows(M, caps, true)}</div></div>${darkBox(M)}`;
    const cHead = '<b>대사 고치기</b><span class="small"><b>①</b> 줄마다 <b>고치기</b>를 눌러 글 바꾸기 <b>②</b> 마지막 검은 배경 길이 고르기 <b>③</b> "고친 대로 다시 그리기" (AI 없이, 1분 안팎)</span>';
    const pPanel = capOnly ? cPanel : pOld ? '<p class="small">맥 실행기를 업데이트하면 사진을 넣을 수 있어요 (위 "실행기 업데이트" 버튼).</p>' : `<div class="mk-list">${P.map((x, i) => `<button type="button" class="mk-chip pic-chip${i === M.psel ? ' on' : ''}" data-mk-psel="${i}" aria-pressed="${i === M.psel}"><img src="${esc(picImg(epId, x))}" alt="">${picVid(x) ? '<i>▶</i>' : ''}<span></span></button>`).join('')}<label class="mk-chip add pic-add">＋ 사진·밈 올리기<input type="file" accept="image/*,video/*,.gif" multiple data-mk-pfile hidden></label></div>${finder}
      ${M.pUp ? `<p class="small">${esc(M.pUp)}</p>` : ''}${mOld ? '<p class="small">맥 실행기를 업데이트하면 움직이는 밈(GIF·영상)과 밈 서랍도 쓸 수 있어요.</p>' : ''}
      ${!ps ? `${caps.length ? `<div class="mk-time" style="margin-bottom:12px">${ytSubPending(epId)?.unrendered ? '<p class="pl-error" role="status" style="margin:0"><b>자막 편집기에서 고친 글이 아직 영상에 안 들어갔어요.</b> 그래서 아래 대사와 달라요. <button type="button" class="btn" data-se-render>고친 자막 넣기</button></p>' : ''}<b>대사 보고 고르기</b><p class="small" style="margin:0">대사를 누르면 그 장면부터 소리와 함께 나와요. 멈춘 뒤 사진·밈을 고르면 <b>그 대사에</b> 붙어요.${mkTalk(M) ? ' 글은 앞의 <b>자막</b> 단계에서 고쳐요.' : ''}</p><div class="pic-caps">${capRows(M, caps)}</div></div>` : ''}<div class="pic-drop">사진·밈을 여기로 끌어다 놓거나 <b>＋ 사진·밈 올리기</b>를 누르세요.<br><span class="small">선수 얼굴·대진표·기사 캡처 같은 사진, 리액션 짤(GIF·mp4, 15초까지)이 좋아요.</span></div>${drawer}` : `<div class="mk-f">
        <div class="wide mk-time"><b>언제 나올까 · <span class="pic-when"></span></b>
          ${caps.length ? `<p class="small" style="margin:0">자막 줄을 누르면 그 말이 나오는 동안 사진이 떠요. 바로 다음 줄을 더 누르면 길어져요.</p><div class="pic-caps">${capRows(M, caps)}</div>` : '<p class="small" style="margin:0">자막 줄이 없어요. 왼쪽 시간 막대를 끌어서 구간을 정하세요.</p>'}
          <div class="mk-ctl"><button type="button" class="btn" data-mk-act="pA">⟵ 지금부터</button><button type="button" class="btn" data-mk-act="pB">지금까지 ⟶</button><button type="button" class="btn ghost" data-mk-act="pSeek">▶ 확인</button></div>
          <details><summary class="small">시간 직접 고치기 · 시간 막대 끌기</summary><p class="small" style="margin:6px 0">왼쪽 시간 막대를 왼쪽에서 오른쪽으로 끌면 그만큼이 구간이 돼요.</p><div class="mk-f"><label>나오는 시각 (초)<input class="pl-input" type="number" data-mk-pf="a" min="0" max="${D.dur}" step="0.1"></label><label>사라지는 시각 (초)<input class="pl-input" type="number" data-mk-pf="b" min="0" max="${D.dur}" step="0.1"></label></div></details></div>
        <div class="wide mk-time"><b>어떻게 보일까</b>
          <div class="mk-ctl">${PIC_MODES.map(([v, l]) => `<button type="button" class="btn${ps.mode === v ? ' primary' : ''}" data-mk-pmode="${v}" aria-pressed="${ps.mode === v}">${l}</button>`).join('')}</div>
          <p class="small" style="margin:0">${PIC_TIP[ps.mode]}</p>
          ${ps.mode === 'card' || ps.mode === 'sticker' ? `<label class="small">${ps.mode === 'card' ? '카드' : '스티커'} 크기 <input type="range" data-mk-ps min="160" max="1000" step="20" value="${ps.s}"></label>` : ''}</div>
        ${picVid(ps) ? `<div class="wide mk-time"><b>밈</b><div class="mk-ctl">${ps.hasA === false ? '<span class="small">소리 없는 밈이에요</span>' : `<button type="button" class="btn${ps.snd !== false ? ' primary' : ''}" data-mk-act="pSnd" aria-pressed="${ps.snd !== false}">${ps.snd !== false ? '🔊 밈 소리 켜짐' : '🔇 밈 소리 꺼짐'}</button>`}${ps.len ? `<button type="button" class="btn" data-mk-act="pLen">⏱ 밈 길이대로 (${ps.len.toFixed(1)}초)</button>` : ''}</div>
          <p class="small" style="margin:0">구간이 밈보다 길면 되풀이돼요.${ps.snd !== false && ps.hasA !== false ? ' 소리가 켜져 있으면 그동안 원래 소리는 작아져요.' : ''}</p></div>` : ''}
        <p class="wide mk-ctl"><button type="button" class="btn" data-mk-act="pDel">이 ${picVid(ps) ? '밈' : '사진'} 빼기</button>${mOld ? '' : `<button type="button" class="btn ghost" data-mk-act="pKeep">⭐ 밈 서랍에 넣어 두기</button>`}</p></div>${drawer}`}`;
    el.innerHTML = `<section class="mk-box">${tabs}<div class="mk-h">${capOnly ? cHead : pt ? pHead : head}</div>
      <div class="mk-row"><div class="mk-col"><div class="mk-stage" id="plMkStage" tabindex="0" role="application" aria-label="${hl ? '하이라이트: 화면 위를 칠하기' : '동그라미 자리: 끌거나 화살표 키로 옮기기'}"><video${pt && !M.mute ? '' : ' muted'} playsinline preload="auto"${D.gray && !M.fin ? ' style="filter:grayscale(1)"' : ''} src="${esc(M.fin ? mkFileUrl(epId, M.fin.path) + '&t=' + M.fin.mtime : mkFileUrl(epId, D.base || '편집/AI1차컷.mp4'))}"></video><span class="mk-ld small"></span><svg viewBox="0 0 1080 1920" aria-hidden="true"></svg></div>
        <div class="mk-ctl"><button type="button" class="btn" data-mk-act="play">▶ 재생</button><select class="pl-input" data-mk-rate aria-label="재생 속도">${[[0.25, '0.25배'], [0.5, '0.5배'], [1, '1배']].map(([v, l]) => `<option value="${v}"${rate === v ? ' selected' : ''}>${l}</option>`).join('')}</select>${pt ? `<button type="button" class="btn" data-mk-act="pMute" aria-pressed="${!M.mute}">${M.mute ? '🔇 소리 꺼짐' : '🔊 소리 켜짐'}</button>` : ''}<span class="small mk-tc"></span></div>
        ${canFin ? `<div class="mk-ctl"><button type="button" class="btn${M.fin ? ' primary' : ''}" data-mk-act="pFin" aria-pressed="${!!M.fin}">지금 작업본</button><button type="button" class="btn${M.fin ? '' : ' primary'}" data-mk-act="pRaw" aria-pressed="${!M.fin}">자막 없는 원본</button></div>${M.fin ? '<p class="small mk-gone" hidden style="margin:0">옮기거나 뺀 사진이 작업본에는 아직 예전 그대로 보여요. "다시 그리기"를 누르면 바뀌어요.</p>' : ''}` : ''}
        <div class="mk-tl${pt ? ' pic' : ''}" id="plMkTl" title="${capOnly ? '누르면 그 시각으로' : pt ? '누르면 그 시각으로 · 끌면 고른 사진의 구간 · 색 띠 = 사진이 보이는 동안' : `누르면 그 시각으로 · 색 띠 = ${W}가 보이는 동안`}">${capOnly ? '' : pt ? P.map((x, i) => `<button type="button" class="mk-seg" data-mk-pseg="${i}" aria-label="사진 ${i + 1}"></button>`).join('') + '<i class="mk-drag"></i>' : vis.map(i => `<button type="button" class="mk-seg" data-mk-seg="${i}" aria-label="${esc(M.list[i].t || W + ' ' + (vis.indexOf(i) + 1))}"></button>`).join('')}<i class="mk-ph"></i></div>
        ${hl ? `<p class="small" style="margin:0">${pt && !capOnly ? '시간 막대를 끌면 고른 사진이 나오는 구간이 정해져요. ' : ''}단축키: <b>스페이스</b> 재생·멈춤</p></div>` : `<div class="mk-ctl"><button type="button" class="btn" data-mk-act="setA">⟵ 지금부터 나오기</button><button type="button" class="btn" data-mk-act="setB">지금까지 보이기 ⟶</button></div>
        <button type="button" class="btn ghost" data-mk-act="addNow">＋ 지금 여기에 동그라미</button>
        <p class="small" style="margin:0">재생하면서 화면을 누르거나 끌어 옮기세요. 단축키: <b>스페이스</b> 재생·멈춤 · <b>[</b> 지금부터 · <b>]</b> 지금까지</p></div>`}
      <div class="mk-side">${pt ? pPanel : `<div class="mk-list">${vis.map(i => `<button type="button" class="mk-chip${i === M.sel ? ' on' : ''}" data-mk-sel="${i}" aria-pressed="${i === M.sel}"></button>`).join('')}<button type="button" class="mk-chip add" data-mk-act="${hl ? 'addNow' : 'add'}">＋ ${W} 추가</button></div>
      ${fields}
      ${hl ? `<div class="mk-gray" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><b>⚫ 흑백 장면</b> <span class="small">이 시간 동안 경기 화면만 흑백이 돼요. 위에서 칠한 하이라이트는 컬러로 남아서 더 튀어요.</span>
        <div style="display:grid;gap:6px;margin-top:6px">${(M.grays || []).map((g, i) => `<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap"><input class="pl-input" type="number" step="0.1" min="0" data-mk-g="${i}:0" value="${(+g[0]).toFixed(1)}" style="width:72px;padding:4px 6px" aria-label="흑백 시작 초">~<input class="pl-input" type="number" step="0.1" min="0" data-mk-g="${i}:1" value="${(+g[1]).toFixed(1)}" style="width:72px;padding:4px 6px" aria-label="흑백 끝 초">초<button type="button" class="btn ghost" data-mk-act="gB" data-i="${i}" style="padding:3px 8px">⏱ 지금까지</button><button type="button" class="btn ghost" data-mk-act="gDel" data-i="${i}" style="padding:3px 8px">빼기</button></div>`).join('') || '<span class="small">아직 없어요.</span>'}</div>
        <button type="button" class="btn" data-mk-act="gAdd" style="margin-top:8px">＋ 지금부터 흑백</button></div>` : ''}`}
      <div class="mk-go"><button type="button" class="btn primary" data-mk-act="save">${hl ? (capOnly ? '고친 대로 다시 그리기' : pt ? '사진·밈 넣어 다시 그리기' : el.dataset.only ? '하이라이트·흑백 넣어 다시 그리기' : '사진·하이라이트·흑백 넣어 다시 그리기') : '고친 동그라미로 다시 그리기'}</button><button type="button" class="btn" data-mk-act="reset">되돌리기</button><span class="small mk-msg" role="status"></span></div>
      <p class="small">자막·인트로까지 만들었으면 그것도 같이 다시 붙여요 (글은 그대로).</p></div></div></section>`;
    const v = el.querySelector('#plMkStage video');
    if (v) { v.playbackRate = rate; const go = () => { try { v.currentTime = Math.min(mkPost(M, M.t || 0), Math.max(0, (v.duration || 9e9) - 0.05)); } catch {} mkLive(el, M); };
      v.addEventListener('loadedmetadata', go, { once: true });
      // 미리보기도 완성본처럼: 동그라미가 다 그려진 순간(나오고 0.45초 뒤) 그만큼 멈췄다가 다시 재생
      const holdAt = (t0, t1) => runnerApi >= 101 && !hl && t1 > t0 && t1 - t0 < 0.5 ? (M.list || []).find(m => !m.del && mkHold(m) >= 0.2 && (m.look || 'ring') === 'ring' && (h => h >= 2.2 && h > t0 && h <= t1)(+m.a)) : null;   // 동그라미가 나오는 그 순간에 멈춰요 (실행기 api 113 과 같게)
      const loop = () => { const t0 = M.t || 0; M.t = mkNow(M, v); const hm = !v.paused && holdAt(t0, M.t);
        if (hm) { v.pause(); try { v.currentTime = +hm.a + 0.02; M.t = v.currentTime; } catch {} const tok = M.holdTok = {}; setTimeout(() => { if (M.holdTok === tok && v.paused && document.body.contains(v)) v.play().catch(() => {}); }, mkHold(hm) * 1000); }
        if (el.dataset.cap) capTick(el, M, v); mkLive(el, M); if (!v.paused && document.body.contains(v)) requestAnimationFrame(loop); };
      v.addEventListener('seeking', () => { M.holdTok = null; });
      v.addEventListener('play', () => { if (M.capHold) { clearTimeout(M.capHold); M.capHold = 0; M.capHeld = true; } requestAnimationFrame(loop); }); v.addEventListener('pause', () => { M.t = mkNow(M, v); mkLive(el, M); }); v.addEventListener('seeked', () => { M.t = mkNow(M, v); mkLive(el, M); });
      v.addEventListener('error', () => { const ld = el.querySelector('.mk-ld'); if (ld) ld.textContent = '영상을 못 불러왔어요'; }); }
    mkStage(epId);
  }
  function mkLoad(epId) {
    const M = MK[epId], key = M.key;
    runnerFetch(`/marks?ep=${encodeURIComponent(epId)}`).then(d => {
      if (M.key !== key) return;
      M.d = d; M.list = d.marks.map(x => ({ k: x.k, a: +x.a, b: +x.b, t: x.t || '', r: +x.r || 0.11, side: x.side || 'auto', look: x.look === 'spot' ? 'spot' : 'ring', area: Array.isArray(x.area) ? x.area : [], ...(x.hold != null ? { hold: +x.hold } : {}), px: +x.px, py: +x.py, del: false }));
      M.grays = (d.grays || []).map(g => [+g[0], +g[1]]); M.gOrig = JSON.stringify(M.grays);
      M.pics = (d.pics || []).map(x => ({ f: x.f, a: +x.a, b: +x.b, mode: x.mode || 'card', x: +x.x || 540, y: +x.y || 960, s: +x.s || 560, ...(/\.mp4$/.test(x.f) ? { snd: x.snd !== false } : {}), ...(x.src ? { src: x.src } : {}) })); M.pOrig = JSON.stringify(M.pics); M.psel = Math.min(M.psel || 0, Math.max(0, M.pics.length - 1));
      M.capEd = {}; M.dark = 0; M.capOpen = null;
      M.orig = JSON.stringify(M.list); M.sel = Math.min(M.sel || 0, Math.max(0, M.list.length - 1));
      const dr = (db.ytMkEdits || {})[epId], ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId);
      const drCaps = mkTalk(M) ? Object.fromEntries(Object.entries(dr && dr.caps || {}).filter(([i, q]) => M.d.talk.caps.some(x => x.i === +i && x.was === q.was))) : {};
      if (dr && Array.isArray(dr.list) && (dr.list.length || Object.keys(drCaps).length || dr.dark)) {
        if (!dr.cut || !ep || dr.cut === mkCutOf(ep)) {   // 같은 1차 컷이면 그대로 되살려요
          M.list = dr.list; M.grays = dr.grays || M.grays; M.pics = dr.pics || M.pics; M.capEd = drCaps; M.dark = mkTalk(M) && dr.dark || 0; M.savedSig = JSON.stringify([M.list, M.grays, M.pics, M.capEd, M.dark]);
          M.sel = Math.min(M.sel || 0, Math.max(0, M.list.length - 1));
          toast(Object.keys(drCaps).length ? '고치다 만 대사를 되살렸어요. "다시 그리기"를 눌러야 영상에 들어가요.' : '저장 안 한 동그라미를 되살렸어요. "저장"을 눌러야 영상에 들어가요.');
        } else toast('1차 컷이 새로 바뀌어서 예전에 고친 동그라미(' + new Date(dr.at).toLocaleString('ko-KR') + ')는 시간이 안 맞아 자동으로 못 옮겼어요.');
      }
      mkPaint(epId);
    }).catch(e => { if (M.key !== key) return; M.err = '동그라미를 못 불러왔어요: ' + (e.message || e); mkPaint(epId); });
  }
  function mkBind(el) {
    const cur = () => { const id = el.dataset.ep, M = MK[id]; return M && M.list ? { id, M, m: M.list[M.sel] } : null; };
    const vid = () => el.querySelector('#plMkStage video');
    const ptOf = (e, st) => { const R = st.getBoundingClientRect(); return [Math.round(Math.min(1080, Math.max(0, (e.clientX - R.left) / R.width * 1080))), Math.round(Math.min(1920, Math.max(0, (e.clientY - R.top) / R.height * 1920)))]; };
    const moveTo = (e, st) => { const c = cur(); if (!c || !c.m || el.classList.contains('off')) return; const [x, y] = ptOf(e, st), dx = x - c.m.px, dy = y - c.m.py;
      if (arOf(c.m).length) { c.m.area = c.m.area.map(p => p.map(([a, b]) => [Math.min(1080, Math.max(0, a + dx)), Math.min(1920, Math.max(0, b + dy))])); AR_CV.delete(c.m); }   // 영역도 같이 옮겨요
      c.m.px = x; c.m.py = y; c.m.del = false; mkStage(c.id); };
    // 영역 그리기: 붓·지우개는 지나간 자리, 타원·네모는 누른 곳부터 뗀 곳까지. 그릴 때마다 윤곽을 다시 따요
    const arDraw = (c, tool, p0, p1, snap) => { const cv = arCv(c.m), g = cv.getContext('2d'), s = AR_S;
      if (snap) g.putImageData(snap, 0, 0);
      g.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over'; g.fillStyle = g.strokeStyle = '#fff';
      if (tool === 'brush' || tool === 'erase') { g.lineCap = g.lineJoin = 'round'; g.lineWidth = (c.M.brush || (mkHl(el) ? 120 : 70)) / s; g.beginPath(); g.moveTo(p0[0] / s, p0[1] / s); g.lineTo(p1[0] / s + 0.01, p1[1] / s); g.stroke(); }
      else { const x = Math.min(p0[0], p1[0]) / s, y = Math.min(p0[1], p1[1]) / s, w = Math.abs(p1[0] - p0[0]) / s, h = Math.abs(p1[1] - p0[1]) / s; g.beginPath();
        if (tool === 'rect') g.rect(x, y, w, h); else g.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, 2 * Math.PI); g.fill(); }
      g.globalCompositeOperation = 'source-over';
      c.m.area = arTrace(cv); c.m.del = false;
      if (c.m.area.length) { const [x0, y0, x1, y1] = arBox(c.m.area); c.m.px = Math.round((x0 + x1) / 2); c.m.py = Math.round((y0 + y1) / 2); } };
    el.addEventListener('pointermove', e => { const st = e.target.closest('#plMkStage'), c = cur(); if (!st || !c || !/brush|erase/.test(mkTool(c.M, mkHl(el))) || !c.m || c.m.look !== 'spot') return; c.M.cur = ptOf(e, st); mkLive(el, c.M); });
    el.addEventListener('pointerleave', () => { const c = cur(); if (c && c.M.cur) { c.M.cur = null; mkLive(el, c.M); } }, true);
    const picAdd = (c, j, at) => {   // 올린 사진·밈(또는 밈 서랍에서 고른 것)을 지금 자막 줄(또는 지금 시각)에 붙여요. 밈은 밈 길이만큼
      const M = c.M, D = M.d, v = vid(), t = Math.round((at ?? mkNow(M, v)) * 10) / 10, cap = (D.caps || []).find(x => t >= x[0] - 0.05 && t < x[1]);
      const a = cap ? cap[0] : Math.max(0, Math.min(D.dur - 0.5, t)), b = j.vid ? Math.min(D.dur, a + Math.max(1, Math.min(8, j.len || 2))) : cap ? cap[1] : Math.min(D.dur, a + 2);
      if (j.w && j.h) PIC_DIM[j.f] = [j.w, j.h];
      M.pics = M.pics || []; M.pics.push({ f: j.f, a, b: Math.max(b, a + 0.5), mode: 'card', x: 540, y: D.vy + Math.round(D.vh / 2), s: 560, name: j.name, ...(j.vid ? { snd: !!j.snd, hasA: !!j.snd, len: j.len } : {}), ...(j.src ? { src: j.src } : {}) });
      M.psel = M.pics.length - 1; M.t = a; M.tab = 'pic'; M.drawer = false;
    };
    const picPost = (c, url, body, label) => { const M = c.M; M.pUpN = (M.pUpN || 0) + 1; M.pUp = `${label} ${M.pUpN}개 올리는 중…`; mkPaint(c.id);
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body })
        .then(r => r.json().then(j => { if (!r.ok || !j.f) throw new Error(j.error || r.status); return j; }))
        .then(j => picAdd(c, j)).catch(err => toast('못 넣었어요: ' + (err.message || err)))
        .finally(() => { M.pUpN--; M.pUp = M.pUpN > 0 ? `${label} ${M.pUpN}개 올리는 중…` : ''; mkPaint(c.id); }); };
    const findAdd = (c, j, n, at) => {   // 찾은 사진 넣기. 방금 찾아 넣은 사진이 아직 있으면 그 자리에서 바꿔요
      const M = c.M, F = M.find, i = (M.pics || []).findIndex(p => p.f === F.f), old = M.pics && M.pics[i];
      if (old) { M.pics.splice(i, 1); picAdd(c, j, old.a); const p = M.pics[M.pics.length - 1]; Object.assign(p, { a: old.a, mode: old.mode, x: old.x, y: old.y, s: old.s }, j.vid ? { b: Math.max(p.b, old.a + 0.5) } : { b: old.b }); }
      else picAdd(c, j, at ?? F.at);
      F.f = j.f; F.used = n;
    };
    const findCall = (c, url, busy, then) => { const F = c.M.find; F.busy = busy; F.err = ''; mkPaint(c.id);
      return fetch(url, { method: 'POST' }).then(r => r.json().then(j => { if (!r.ok) throw new Error(j.error || r.status); then(j, F); }))
        .catch(err => { F.err = '못 찾았어요: ' + (err.message || err); }).finally(() => { F.busy = ''; mkPaint(c.id); }); };
    el.addEventListener('input', e => { if (!e.target.matches || !e.target.matches('[data-mk-findq]')) return; const c = cur(); if (c) (c.M.find = c.M.find || {}).q = e.target.value; });
    el.addEventListener('submit', e => { if (!e.target.matches || !e.target.matches('[data-mk-find]')) return; e.preventDefault(); const c = cur(); if (!c) return;
      const F = c.M.find = c.M.find || {}, q = String(F.q || '').trim(); if (F.busy) return; if (!q) { toast('찾을 사진을 적어 주세요. 예: 하빕'); return; }
      const v = vid(); if (v && !v.paused) v.pause(); const t = mkNow(c.M, v);
      findCall(c, `${RUNNER}/picfind?ep=${encodeURIComponent(c.id)}&q=${encodeURIComponent(q)}`, q, (j, F) => { F.res = j; F.f = ''; F.used = -1; F.at = t; if (j.pic) findAdd(c, j.pic, j.used); }); });
    const picUpload = (c, files) => {
      files = [...(files || [])].filter(f => /^(image|video)\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|avif|mp4|mov|m4v|webm)$/i.test(f.name)); if (!files.length) { toast('사진이나 밈(GIF·mp4) 파일만 넣을 수 있어요.'); return; }
      if (runnerApi < 85) { toast('맥 실행기를 업데이트하면 사진을 넣을 수 있어요.'); return; }
      if (runnerApi < 86 && files.some(f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name))) toast('움직이는 밈은 맥 실행기를 업데이트해야 넣을 수 있어요. 사진만 올려요.');
      files.filter(f => runnerApi >= 86 || !(/^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name))).slice(0, 12)
        .forEach(file => picPost(c, `${RUNNER}/fxpic?ep=${encodeURIComponent(c.id)}&name=${encodeURIComponent(file.name)}`, file, '사진·밈'));
    };
    el.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('[data-mk-drawer]')) { const c = cur(); if (c) c.M.drawer = e.target.open; } }, true);
    el.addEventListener('change', e => { if (!e.target.matches || !e.target.matches('[data-mk-pfile]')) return; const c = cur(); if (c) picUpload(c, e.target.files); e.target.value = ''; });
    el.addEventListener('dragover', e => { const c = cur(); if (!c || !mkHl(el) || el.dataset.only === 'hl' || el.dataset.cap || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); if (!c.M.drag) { c.M.drag = true; if (c.M.tab !== 'pic') { c.M.tab = 'pic'; mkPaint(c.id); } else mkLive(el, c.M); } });
    el.addEventListener('dragleave', e => { const c = cur(); if (c && c.M.drag && !el.contains(e.relatedTarget)) { c.M.drag = false; mkLive(el, c.M); } });
    el.addEventListener('drop', e => { const c = cur(); if (!c || !mkHl(el) || el.dataset.only === 'hl' || el.dataset.cap) return; e.preventDefault(); c.M.drag = false; picUpload(c, e.dataTransfer && e.dataTransfer.files); });
    // 사진 탭: 시간 막대를 끌면 고른 사진의 구간
    el.addEventListener('pointerdown', e => { const tl = e.target.closest('#plMkTl'), c = cur(); if (!tl || !c || !mkHl(el) || c.M.tab !== 'pic' || e.target.closest('[data-mk-pseg]')) return;
      const ps = (c.M.pics || [])[c.M.psel]; if (!ps) return; const R = tl.getBoundingClientRect(), tOf = ev => Math.round(Math.max(0, Math.min(1, (ev.clientX - R.left) / R.width)) * c.M.d.dur * 10) / 10, t0 = tOf(e);
      tl.setPointerCapture(e.pointerId); c.M.tlDrag = [t0, t0];
      const mv = ev => { c.M.tlDrag = [t0, tOf(ev)]; mkLive(el, c.M); };
      const up = ev => { tl.removeEventListener('pointermove', mv); tl.removeEventListener('pointerup', up); tl.removeEventListener('pointercancel', up); const [x0, x1] = [Math.min(t0, tOf(ev)), Math.max(t0, tOf(ev))]; c.M.tlDrag = null;
        if (x1 - x0 >= 0.3) { ps.a = x0; ps.b = x1; c.M.tlJust = true; seek(c, x0); mkStage(c.id); } else mkLive(el, c.M); };
      tl.addEventListener('pointermove', mv); tl.addEventListener('pointerup', up); tl.addEventListener('pointercancel', up); });
    el.addEventListener('pointerdown', e => { const st = e.target.closest('#plMkStage'); if (!st) return; e.preventDefault(); st.focus(); st.setPointerCapture(e.pointerId);
      const p0 = cur(); if (p0 && mkHl(el) && p0.M.tab === 'pic') {   // 사진 탭: 고른 카드 사진을 끌어 옮기기
        const ps = (p0.M.pics || [])[p0.M.psel]; if (!ps || (ps.mode !== 'card' && ps.mode !== 'sticker') || el.classList.contains('off')) return;
        const v = vid(); if (v && !v.paused) v.pause(); const q = ptOf(e, st), ox = ps.x - q[0], oy = ps.y - q[1];
        const mv = ev => { const r = ptOf(ev, st); ps.x = Math.round(Math.min(1080, Math.max(0, r[0] + ox))); ps.y = Math.round(Math.min(1920, Math.max(0, r[1] + oy))); mkStage(p0.id); };
        const up = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', up); st.removeEventListener('pointercancel', up); };
        st.addEventListener('pointermove', mv); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up); return;
      }
      const h0 = cur(); if (mkHl(el) && h0 && runnerApi >= 76 && mkTool(h0.M, true) === 'tap') {
        if (el.classList.contains('off')) return;
        const v = vid(); if (v && !v.paused) v.pause();
        const M = h0.M, D = M.d, t = Math.round((v ? v.currentTime : M.t || 0) * 10) / 10, p = ptOf(e, st), at = x => x && x.look === 'spot' && !x.del && t >= x.a - 0.05 && t < x.b;
        M.t = t; let m = at(h0.m) ? h0.m : null;
        if (!m) { const i = M.list.findIndex(at); if (i >= 0) { M.sel = i; m = M.list[i]; } }
        if (!m) { const a = Math.max(0, Math.min(D.dur - 0.5, t)); m = { k: -1, a, b: Math.min(D.dur, a + 2), t: '', r: 0.11, side: 'auto', look: 'spot', area: [], px: p[0], py: p[1], del: false }; M.list.push(m); M.sel = M.list.length - 1; }
        if (!arOf(m).length) { m.hs = m.hs || HL_S0; m.area = hlEll(p[0], p[1], m.hs); m.px = p[0]; m.py = p[1]; m.del = false; AR_CV.delete(m); mkStage(h0.id); } else moveTo(e, st);
        const mv = ev => moveTo(ev, st), up = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', up); st.removeEventListener('pointercancel', up); mkPaint(h0.id); };
        st.addEventListener('pointermove', mv); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up); return;
      }
      const c = cur(), tool = c && c.m && c.m.look === 'spot' && runnerApi >= 76 ? mkTool(c.M, mkHl(el)) : 'move';
      if (tool !== 'move' && !el.classList.contains('off')) {
        const p0 = ptOf(e, st), snap = /ellipse|rect/.test(tool) ? arCv(c.m).getContext('2d').getImageData(0, 0, AR_W, AR_H) : null; let last = p0, raf = 0;
        arDraw(c, tool, p0, p0, snap); mkStage(c.id);
        const mv = ev => { const p = ptOf(ev, st); c.M.cur = p; if (snap) arDraw(c, tool, p0, p, snap); else { arDraw(c, tool, last, p); last = p; } if (!raf) raf = requestAnimationFrame(() => { raf = 0; mkStage(c.id); }); };
        const up = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', up); st.removeEventListener('pointercancel', up); mkPaint(c.id); };
        st.addEventListener('pointermove', mv); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up); return;
      }
      moveTo(e, st);
      const mv = ev => moveTo(ev, st), up = () => { st.removeEventListener('pointermove', mv); st.removeEventListener('pointerup', up); st.removeEventListener('pointercancel', up); };
      st.addEventListener('pointermove', mv); st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up); });
    el.addEventListener('keydown', e => { if (!e.target.closest('#plMkStage')) return; const c = cur(); if (!c || !c.m) return;
      const d = e.shiftKey ? 40 : 10, dx = { ArrowLeft: -d, ArrowRight: d }[e.key] || 0, dy = { ArrowUp: -d, ArrowDown: d }[e.key] || 0; if (!dx && !dy) return;
      e.preventDefault(); if (arOf(c.m).length) { c.m.area = c.m.area.map(p => p.map(([a, b]) => [Math.min(1080, Math.max(0, a + dx)), Math.min(1920, Math.max(0, b + dy))])); AR_CV.delete(c.m); }
      c.m.px = Math.min(1080, Math.max(0, c.m.px + dx)); c.m.py = Math.min(1920, Math.max(0, c.m.py + dy)); mkStage(c.id); });
    el.addEventListener('input', e => { const c = cur(), ps = c && (c.M.pics || [])[c.M.psel]; if (!ps || !e.target.dataset) return;
      if (e.target.matches('[data-mk-ps]')) { ps.s = +e.target.value; mkStage(c.id); return; }
      const f = e.target.dataset.mkPf; if (f) { const x = Math.round(Math.max(0, Math.min(c.M.d.dur, +e.target.value || 0)) * 10) / 10; ps[f] = x; if (ps.b < ps.a + 0.3) { if (f === 'a') ps.b = Math.min(c.M.d.dur, ps.a + 0.3); else ps.a = Math.max(0, ps.b - 0.3); } mkStage(c.id); } });
    el.addEventListener('input', e => { if (e.target.matches && e.target.matches('[data-mk-brush]')) { const c = cur(); if (c) c.M.brush = +e.target.value; return; }
      if (e.target.matches && e.target.matches('[data-mk-hs]')) { const c = cur(); if (!c || !c.m || !arOf(c.m).length) return; const S = +e.target.value, f = S / hlSize(c.m), [x0, y0, x1, y1] = arBox(arOf(c.m)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        c.m.area = arOf(c.m).map(P => P.map(([x, y]) => [Math.round(Math.min(1080, Math.max(0, cx + (x - cx) * f))), Math.round(Math.min(1920, Math.max(0, cy + (y - cy) * f)))])); c.m.hs = S; c.M.hs = S; AR_CV.delete(c.m); mkStage(c.id); } });
    el.addEventListener('input', e => { const f = e.target.dataset && e.target.dataset.mkF, c = cur(); if (!f || !c || !c.m) return;
      const v = e.target.value; if (f === 't') c.m.t = v.replace(/[{}\\]/g, '').slice(0, 12); else if (f === 'r') c.m.r = +v; else if (f === 'side') c.m.side = v;
      else if (f === 'a' || f === 'b') { const x = Math.max(0, Math.min(c.M.d.dur, +v || 0)); c.m[f] = x; if (c.m.b < c.m.a + 0.3) { if (f === 'a') c.m.b = Math.min(c.M.d.dur, c.m.a + 0.3); else c.m.a = Math.max(0, c.m.b - 0.3); } }
      mkStage(c.id); });
    const seek = (c, t) => { const v = vid(); c.M.t = Math.max(0, Math.min(c.M.d.dur, t)); if (v) { try { v.currentTime = mkPost(c.M, c.M.t); } catch {} } mkLive(el, c.M); };
    const setAB = (c, f) => { if (!c.m) return; const t = Math.round((vid() ? vid().currentTime : c.M.t || 0) * 10) / 10, D = c.M.d;
      if (f === 'a') { c.m.a = t; if (c.m.b < t + 0.3) c.m.b = Math.min(D.dur, t + 1.5); } else { c.m.b = Math.max(0.3, t); if (c.m.a > c.m.b - 0.3) c.m.a = Math.max(0, c.m.b - 1.5); }
      c.m.del = false; mkPaint(c.id); };
    el.addEventListener('input', e => { const g = e.target.dataset && e.target.dataset.mkG, c = cur(); if (!g || !c) return; const [i, j] = g.split(':').map(Number); if (c.M.grays && c.M.grays[i]) { c.M.grays[i][j] = Math.max(0, Math.round((+e.target.value || 0) * 10) / 10); mkStage(c.id); mkLive(el, c.M); } });
    el.addEventListener('change', e => { const r = e.target.closest && e.target.closest('[data-mk-rate]'); if (!r) return; const c = cur(); if (!c) return; if (mkHl(el) && c.M.tab === 'pic') c.M.rateP = +r.value; else c.M.rate = +r.value; const v = vid(); if (v) v.playbackRate = +r.value; });
    el.addEventListener('keydown', e => { if (e.target.closest('input,select,textarea,button')) return; const c = cur(); if (!c) return;
      if (e.key === ' ') { e.preventDefault(); const v = vid(); if (v) v.paused ? v.play() : v.pause(); return; }
      if (e.key === '[' || e.key === ']') { e.preventDefault(); setAB(c, e.key === '[' ? 'a' : 'b'); } });
    el.addEventListener('click', e => { const c = cur(); if (!c) return;
      const tab = e.target.closest('[data-mk-tab]'); if (tab) { c.M.tab = tab.dataset.mkTab; mkPaint(c.id); return; }
      if (mkHl(el) && c.M.tab === 'pic') {   // 사진 탭
        const P = c.M.pics || [], ps = P[c.M.psel], pick = i => { c.M.psel = i; c.M.t = P[i].a + 0.05; mkPaint(c.id); seek(c, c.M.t); };
        const tl = e.target.closest('#plMkTl'); if (tl) { if (c.M.tlJust) { c.M.tlJust = false; return; } const sg = e.target.closest('[data-mk-pseg]'); if (sg) { pick(+sg.dataset.mkPseg); return; } const R = tl.getBoundingClientRect(); seek(c, (e.clientX - R.left) / R.width * c.M.d.dur); return; }
        const ch = e.target.closest('[data-mk-psel]'); if (ch) { pick(+ch.dataset.mkPsel); return; }
        const ce = e.target.closest('[data-mk-cedit],[data-mk-cundo],[data-mk-dark]');
        if (ce) { const top = el.querySelector('.pic-caps')?.scrollTop || 0;
          if (ce.dataset.mkDark) c.M.dark = +ce.dataset.mkDark; else if (ce.dataset.mkCundo) delete c.M.capEd[ce.dataset.mkCundo]; else { const i = +ce.dataset.mkCedit; c.M.capOpen = c.M.capOpen === i ? null : i; if (c.M.capOpen === i) { const v = vid(), x = mkTalk(c.M).caps.find(q => q.i === i); if (v) v.pause(); if (x) c.M.t = Math.min(c.M.d.dur - 0.06, (x.a + Math.min(x.b, c.M.d.dur)) / 2); } }
          mkPaint(c.id); const bx = el.querySelector('.pic-caps'), ta = el.querySelector('.pic-cf textarea'); if (bx) bx.scrollTop = top; if (ta && ce.dataset.mkCedit) { ta.focus({ preventScroll: true }); ta.closest('.pic-cf').scrollIntoView({ block: 'nearest' }); } return; }
        const cp = e.target.closest('[data-mk-cap]'); if (cp && !ps) { const x = (c.M.d.caps || [])[+cp.dataset.mkCap]; if (x) { seek(c, x[0] + 0.02); const v = vid(); if (v && v.paused) v.play().catch(() => {}); } return; }
        if (cp && ps) { picCapPick(ps, c.M.d.caps || [], +cp.dataset.mkCap); mkStage(c.id); seek(c, ps.a + 0.05); return; }
        const md = e.target.closest('[data-mk-pmode]'); if (md && ps) { ps.mode = md.dataset.mkPmode; mkPaint(c.id); return; }
        const pa = e.target.closest('[data-mk-act]') && e.target.closest('[data-mk-act]').dataset.mkAct;
        if (pa === 'pMute') { c.M.mute = !c.M.mute; const v = vid(), b = e.target.closest('[data-mk-act]'); if (v) v.muted = c.M.mute; b.textContent = c.M.mute ? '🔇 소리 꺼짐' : '🔊 소리 켜짐'; b.setAttribute('aria-pressed', String(!c.M.mute)); return; }
        if (pa === 'pFin' || pa === 'pRaw') { c.M.raw = pa === 'pRaw'; mkPaint(c.id); return; }
        if (pa === 'pA' || pa === 'pB') { if (!ps) return; const v = vid(), t = Math.round(mkNow(c.M, v) * 10) / 10, D = c.M.d;
          if (pa === 'pA') { ps.a = Math.min(t, D.dur - 0.3); if (ps.b < ps.a + 0.3) ps.b = Math.min(D.dur, ps.a + 2); } else { ps.b = Math.max(0.3, t); if (ps.a > ps.b - 0.3) ps.a = Math.max(0, ps.b - 2); } mkStage(c.id); return; }
        if (pa === 'pSeek' && ps) { seek(c, ps.a); const v = vid(); if (v && v.paused) v.play().catch(() => {}); return; }
        const fo = e.target.closest('[data-mk-found]'); if (fo) { const F = c.M.find, n = +fo.dataset.mkFound; if (F && F.res && !F.busy && n !== F.used) findCall(c, `${RUNNER}/picfinduse?ep=${encodeURIComponent(c.id)}&id=${encodeURIComponent(F.res.id)}&n=${n}`, F.res.q, j => { if (!F.res.pic) F.res.pic = j; F.res.pic = { ...F.res.pic, src: j.src }; findAdd(c, j, n); }); return; }
        const mm = e.target.closest('[data-mk-meme]'); if (mm) { picPost(c, `${RUNNER}/memeuse?ep=${encodeURIComponent(c.id)}&name=${encodeURIComponent(mm.dataset.mkMeme)}`, undefined, '밈'); return; }
        if (pa === 'pSnd' && ps) { ps.snd = ps.snd === false; mkPaint(c.id); return; }
        if (pa === 'pLen' && ps && ps.len) { ps.b = Math.min(c.M.d.dur, Math.round((ps.a + Math.max(0.5, ps.len)) * 10) / 10); mkStage(c.id); return; }
        if (pa === 'pKeep' && ps) { const nm = prompt('밈 서랍에 어떤 이름으로 넣어 둘까요?', (ps.name || '').replace(/\.[^.]+$/, '') || '밈'); if (nm === null) return;
          fetch(`${RUNNER}/memesave?ep=${encodeURIComponent(c.id)}&f=${encodeURIComponent(ps.f)}&name=${encodeURIComponent(nm)}`, { method: 'POST' }).then(r => r.json().then(j => { if (!r.ok) throw new Error(j.error || r.status); return j; }))
            .then(j => { toast(`밈 서랍에 '${j.name}'(으)로 넣어 뒀어요. 다른 영상에서도 꺼내 쓸 수 있어요.`); memeLoad(c.id, true); }).catch(err => toast('못 넣었어요: ' + (err.message || err))); return; }
        if (pa === 'pDel' && ps) { P.splice(c.M.psel, 1); c.M.psel = Math.max(0, c.M.psel - 1); mkPaint(c.id); return; }
      }
      const tl = e.target.closest('#plMkTl'); if (tl) { const sg = e.target.closest('[data-mk-seg]');
        if (sg) { c.M.sel = +sg.dataset.mkSeg; c.M.t = c.M.list[c.M.sel].a + 0.05; mkPaint(c.id); return; }
        const R = tl.getBoundingClientRect(); seek(c, (e.clientX - R.left) / R.width * c.M.d.dur); return; }
      const sb = e.target.closest('[data-mk-sel]'); if (sb) { c.M.sel = +sb.dataset.mkSel; c.M.t = c.M.list[c.M.sel].a + 0.05; mkPaint(c.id); return; }
      const hb = e.target.closest('[data-mk-hold]'); if (hb && c.m) { c.m.hold = +hb.dataset.mkHold; c.m.del = false; mkPaint(c.id); return; }
      const du = e.target.closest('[data-mk-dur]'); if (du && c.m) { c.m.b = Math.min(c.M.d.dur, c.m.a + +du.dataset.mkDur); c.m.del = false; mkPaint(c.id); return; }
      const a0 = e.target.closest('[data-mk-act]') && e.target.closest('[data-mk-act]').dataset.mkAct;
      const tb = e.target.closest('[data-mk-tool]'); if (tb) { c.M.tool = tb.dataset.mkTool; c.M.cur = null; if (c.M.tool !== 'move') { const v = vid(); if (v && !v.paused) v.pause(); } mkPaint(c.id); return; }
      if (a0 === 'areaClear' && c.m) { c.m.area = []; AR_CV.delete(c.m); mkPaint(c.id); return; }
      if (a0 === 'play') { const v = vid(); if (v) v.paused ? v.play() : v.pause(); return; }
      if (a0 === 'setA' || a0 === 'setB') { setAB(c, a0 === 'setA' ? 'a' : 'b'); return; }
      if (a0 === 'seekA' && c.m) { seek(c, c.m.a); const v = vid(); if (v && v.paused) v.play().catch(() => {}); return; }
      if (a0 === 'addNow') { const D = c.M.d, t = Math.round((vid() ? vid().currentTime : c.M.t || 0) * 10) / 10, a = Math.max(0, Math.min(D.dur - 0.5, t));
        if (mkHl(el)) { const v = vid(); if (v && !v.paused) v.pause(); c.M.tool = 'tap';
          c.M.list.push({ k: -1, a, b: Math.min(D.dur, a + 2), t: '', r: 0.11, side: 'auto', look: 'spot', area: [], px: 540, py: D.vy + Math.round(D.vh / 2), del: false }); c.M.sel = c.M.list.length - 1; c.M.t = a; mkPaint(c.id); toast('화면에서 강조할 사람을 누르세요.'); return; }
        c.M.list.push({ k: -1, a, b: Math.min(D.dur, a + 1.5), t: '', r: 0.11, side: 'auto', px: 540, py: D.vy + Math.round(D.vh / 2), del: false }); c.M.sel = c.M.list.length - 1; c.M.t = a; mkPaint(c.id); toast('화면을 눌러 동그라미 자리를 정하세요.'); return; }
      const act = e.target.closest('[data-mk-act]') && e.target.closest('[data-mk-act]').dataset.mkAct; if (!act) return;
      if (act === 'add') { const D = c.M.d, base = c.m || { a: Math.max(0, D.dur / 2 - 1), b: D.dur / 2 + 1 }, a = Math.round(Math.min(D.dur - 2.1, base.b + 0.5) * 10) / 10;
        c.M.list.push({ k: -1, a: Math.max(0, a), b: Math.min(D.dur, Math.max(0, a) + 2), t: '', r: 0.11, side: 'auto', px: 540, py: D.vy + Math.round(D.vh / 2), del: false }); c.M.sel = c.M.list.length - 1; mkPaint(c.id); return; }
      if (act === 'del' && c.m) { if (c.m.k < 0 && !c.m.del) { c.M.list.splice(c.M.sel, 1); c.M.sel = Math.max(0, c.M.sel - 1); } else c.m.del = !c.m.del; mkPaint(c.id); return; }
      if (act === 'gAdd' || act === 'gB' || act === 'gDel') { const v = vid(), t = Math.round((v ? v.currentTime : c.M.t || 0) * 10) / 10, D = c.M.d, G = c.M.grays = c.M.grays || [], i = +e.target.closest('[data-mk-act]').dataset.i;
        if (act === 'gAdd') G.push([t, Math.round(Math.min(+D.dur || t + 2, t + 2) * 10) / 10]); else if (act === 'gB' && G[i]) G[i][1] = Math.max(G[i][0] + 0.1, t); else if (act === 'gDel') G.splice(i, 1);
        mkPaint(c.id); return; }
      if (act === 'reset') { mkDropSaved(c.id); c.M.savedSig = ''; c.M.capEd = {}; c.M.dark = 0; c.M.capOpen = null; c.M.pics = JSON.parse(c.M.pOrig || '[]'); c.M.psel = 0; c.M.grays = JSON.parse(c.M.gOrig || '[]'); c.M.list = JSON.parse(c.M.orig); c.M.sel = Math.min(c.M.sel, Math.max(0, c.M.list.length - 1)); mkPaint(c.id); return; }
      if (act === 'save') { const edits = c.M.list.map(x => ({ k: x.k, px: x.px, py: x.py, r: x.r, t: x.t, side: x.side, look: x.look || 'ring', area: x.area || [], a: x.a, b: x.b, ...(x.hold != null ? { hold: x.hold } : {}), del: x.del }));
        c.M.busy = true; mkStage(c.id);
        runnerFetch('/run', { ep: c.id, steps: ['aistyle'], marks: { edits, ...(runnerApi >= 80 ? { grays: c.M.grays || [] } : {}), ...(runnerApi >= 85 ? { pics: (c.M.pics || []).map(({ f, a, b, mode, x, y, s, snd, src }) => ({ f, a, b, mode, x, y, s, snd, src })) } : {}), ...(mkTalk(c.M) ? { caps: capSend(c.M), ...(mkTalk(c.M).darkSec != null ? { darkSec: c.M.dark || mkTalk(c.M).darkSec } : {}) } : {}) } }).then(() => { mkDropSaved(c.id); toast(el.dataset.cap ? '고친 대로 다시 그려요 (AI 없이, 1분 안팎).' : mkHl(el) ? '사진·하이라이트 넣어 다시 그려요 (Claude 없이, 1분 안팎).' : '고친 동그라미로 다시 그려요 (Claude 없이, 1분 안팎).'); runnerRefresh(); })
          .catch(err => { c.M.busy = false; mkStage(c.id); toast(err.message); }); }
    });
    el.addEventListener('input', e => { const f = e.target.closest('[data-mk-cf]'), c = f && cur(); if (!c || c.M.capOpen == null) return; const i = c.M.capOpen; capSet(c.M, i, f.dataset.mkCf, f.value);
      const q = c.M.capEd[i], x = mkTalk(c.M).caps.find(z => z.i === i), s = q || x, t = el.querySelector(`[data-cap-txt="${i}"]`); if (t) t.textContent = s.aside.trim() || s.text.trim() ? `${s.aside.trim() ? `(${s.aside.trim()}) ` : ''}${s.text.trim().replace(/\n/g, ' ')}` : '(이 자막 빼기)'; mkStage(c.id); capView(c.id); });
  }
  function ytMkMount() {
    const el = document.getElementById('plMk'); if (!el || !(runnerApi >= 48)) return;
    const ep = ytItem().ep; if (!ep) return;
    const M = MK[ep.ep] || (MK[ep.ep] = { sel: 0, frames: {} }), key = mkKey(ep), run = !!ep.running;
    if (!el.dataset.bound) { mkBind(el); el.dataset.bound = '1'; }
    el.classList.toggle('off', run);
    if (M.key !== key) { M.key = key; M.d = null; M.list = null; M.err = ''; M.busy = false; M.frames = {}; mkLoad(ep.ep); mkPaint(ep.ep); return; }
    const fin = M.d && el.dataset.cap ? (run ? null : mkCapBase(ep.ep) || mkFinOf(ep.ep)) : M.d && el.dataset.only === 'pic' && !M.raw && !run ? mkFinOf(ep.ep) : null;
    if (el.dataset.ep !== ep.ep || !el.childElementCount || (fin && el.dataset.fin !== fin.path + fin.mtime)) mkPaint(ep.ep); else mkStage(ep.ep);
  }

  window.fnAfterRunner = () => setTimeout(ytSubEdMount, 0);
  // 내가 고친 자막 지키기 (12/16): 고친 자막이 영상에 안 들어간 채 인트로·아웃트로로 넘어가거나, "자막 다시 쓰기"(Claude)가 고친 걸 덮어쓰지 않게
  const subSig = rows => JSON.stringify((rows || []).map(r => [Math.round(+r.s * 10), Math.round(+r.e * 10), r.kind || '', String(r.ko || '').trim(), String(r.en || '').trim(), r.look || '', r.pos || '']));
  // 한글이 한 줄도 없는 자막 목록 (영어 원문만 남은 상태)
  const subNoKo = rows => !!(rows || []).length && !rows.some(r => /[가-힣]/.test(String(r.ko || '')));
  // 한국어로 만든 자막이 있는데 편집기에는 영어 줄만 남았으면, 지킬 작업이 아니라 옛 자막이에요
  const subStaleEn = (ep, rows) => ep.channel !== 'yt-asia' && ep.subsOpt?.techLang === 'ko' && ep.subsOpt?.speechLang === 'ko' && subNoKo(rows);
  function ytSubPending(epId) {
    if (ytIsTalk((runnerData?.episodes || []).find(e => e.ep === epId))) return null;   // 수다 리액션은 자막 편집기가 없어요: 브라우저에 남은 옛 편집본이 새 자막을 덮지 않게 (기록은 그대로 둬요)
    const st = SED[epId], sv = (db.ytSubEdits || {})[epId], src = st && st.rows ? st : sv;
    if (!src || !src.edited || !(src.rows || []).length) return null;
    const ep0 = (runnerData?.episodes || []).find(e => e.ep === epId); if (ep0 && subStaleEn(ep0, src.rows)) return null;
    return { rows: src.rows, st, unrendered: subSig(src.rows) !== (src.renderedSig || '') };
  }
  function ytSubRenderEdits(ep, P) {
    return runnerFetch('/run', { ep: ep.ep, steps: ['aisubs'], subs: { ...ytSubDraft(ep), edit: P.rows } }).then(() => {
      if (P.st) { P.st.renderedSig = subSig(P.rows); if (P.st.keep) P.st.keep(); } else { const sv = (db.ytSubEdits || {})[ep.ep]; if (sv) { sv.renderedSig = subSig(P.rows); persist(); } }
      toast('고친 자막으로 그려요 (Claude 없이). 끝나면 다음 단계로 이어서 하세요.'); return runnerRefresh();
    }).catch(err => toast('고친 자막을 못 그렸어요: ' + (err.message || err)));
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#plRoot [data-se-render]'); if (!b) return;
    const ep = evalSteps('youtube').it.ep, P = ep && ytSubPending(ep.ep); if (!P) return; b.disabled = true; ytSubRenderEdits(ep, P); });
  window.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#plRoot [data-ya-steps]'); if (!b || b.disabled) return;
    const steps = String(b.dataset.yaSteps || '').split(/[,\s]+/), isSubs = steps.includes('aisubs'), isBrand = steps.includes('aibrand');
    if (!isSubs && !isBrand) return;
    let ep; try { ep = evalSteps('youtube').it.ep; } catch (_) { return; } if (!ep) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (b.hasAttribute('data-se-ko')) { if (b.dataset.go) delete b.dataset.go; else { stop(); const s0 = SED[ep.ep]; if (s0 && s0.koAuto) s0.koAuto(b); } return; }   // ✨ 자동 한국어 자막: 편집기가 언어·덮어쓰기를 정리한 뒤 다시 눌러요
    const P = ytSubPending(ep.ep); if (!P) return;
    if (isSubs && steps.includes('aistyle')) {   // 스타일을 바꿔 입힐 때: 자막도 새 스타일로 쓸지 먼저 물어요 (내가 고친 자막은 말없이 안 지워요)
      if (confirm(`고른 스타일에 맞춰 자막도 새로 쓸까요?\n\n확인 = 새 스타일로 자막 새로 쓰기 (내가 고친 ${P.rows.length}줄은 바뀌어요)\n취소 = 스타일만 입히고 내가 고친 자막은 그대로 두기`)) { if (P.st) P.st.edited = false; const sv = (db.ytSubEdits || {})[ep.ep]; if (sv) { sv.edited = false; persist(); } }
      else b.dataset.yaSteps = steps.filter(x => x !== 'aisubs').join(',');
      return;
    }
    if (isSubs) {
      if (confirm(`자막 편집기에서 내가 고친 자막 ${P.rows.length}줄이 있어요.\n\n확인 = 고친 자막 그대로 영상에 그리기 (Claude 없이)\n취소 = 다른 선택`)) { stop(); ytSubRenderEdits(ep, P); return; }
      if (!confirm('Claude가 자막을 처음부터 새로 쓸까요?\n내가 고친 자막은 사라져요.')) { stop(); return; }
      if (P.st) P.st.edited = false; const sv = (db.ytSubEdits || {})[ep.ep]; if (sv) { sv.edited = false; persist(); }
      return;
    }
    if (isBrand && P.unrendered && ok_aisubsRendered(ep)) {
      if (confirm(`고친 자막 ${P.rows.length}줄이 아직 영상에 안 들어갔어요. 이대로면 처음 자막 영상에 인트로·아웃트로가 붙어요.\n\n확인 = 고친 자막부터 그리기 (끝나면 인트로·아웃트로를 다시 눌러 주세요)\n취소 = 그래도 이대로 진행`)) { stop(); ytSubRenderEdits(ep, P); }
    }
  }, true);
  const ok_aisubsRendered = ep => ((ep.steps || []).find(x => x.id === 'aisubs') || {}).status === 'done';
  function ytSubEdMount() {
    const box = document.getElementById('plSubEd'); if (!box) return;
    const epId = box.dataset.ep, ep = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!ep) return;
    // 자막을 새로 만들면(AI자막.json 이 바뀌면) 편집기가 그 자막으로 바로 채워져요 → 만들고 나서 여기서 바로 고치기
    const ajOf = e => ((e.steps || []).find(x => x.id === 'aisubs') || {}).outputs?.find(o => o.path === '편집/AI자막.json' && o.exists);
    const amOf = e => { const o = ajOf(e); return o ? String(o.mtime || '') : ''; };
    const baseM = ep.steps?.find(x => x.id === 'aistyle')?.outputs?.find(o => o.path === '편집/AI스타일본.mp4' && o.exists)?.mtime;
    if (box.childElementCount && box.dataset.baseM === String(baseM)) { const s0 = SED[epId]; if (s0 && s0.syncClean) s0.syncClean(ep); if (s0 && s0.syncEmpty) s0.syncEmpty(); if (s0 && s0.sync && amOf(ep) && amOf(ep) !== s0.srcM) s0.sync(); return; }
    if (box.childElementCount) {
      const oldV = box.querySelector('#plSeVid');
      if (oldV && SED[epId] && Number.isFinite(oldV.currentTime)) SED[epId].lastT = oldV.currentTime;
      // Replace the old media element and its delegated listeners together.
      const fresh = box.cloneNode(false); box.replaceWith(fresh); return ytSubEdMount();
    }
    box.dataset.baseM = String(baseM);
    const st = SED[epId] || (SED[epId] = { rows: null });
    const fileUrl = r => `${RUNNER}/file?ep=${encodeURIComponent(epId)}&path=${encodeURIComponent(r)}`;
    const step = id => (ep.steps || []).find(x => x.id === id) || {}, has = (id, r) => (step(id).outputs || []).find(o => o.path === r && o.exists);
    const base = has('aistyle', '편집/AI스타일본.mp4');
    if (!base) { box.innerHTML = '<p class="small">스타일을 입히면 자막 편집기가 열려요.</p>'; return; }
    const t1 = x => (Math.round((+x || 0) * 10) / 10).toFixed(1), clamp = x => Math.max(0, Math.round((+x || 0) * 10) / 10);
    const scOk = runnerApi >= 91;
    const scSaved = ep.subClean && !ep.subClean.off && Array.isArray(ep.subClean.boxes) && ep.subClean.boxes.length ? ep.subClean : null;
    if (!st.sc || st.sc.justApplied) {
      const wasApplied = !!(st.sc && st.sc.justApplied);
      st.sc = { mode: scSaved?.mode || 'auto', boxes: scSaved ? scSaved.boxes.map(b => ({ ...b })) : [], draw: false, busy: false, msg: wasApplied ? (scSaved ? '✓ 원래 영상 자막을 자연스럽게 없앴어요. 왼쪽 영상에서 바로 확인해 보세요.' : '✓ 원래 영상 그대로 되돌렸어요.') : '', justApplied: false };
    } else if (scSaved && !st.sc.dirty && !st.sc.draw) {
      st.sc.mode = scSaved.mode || 'auto';
      st.sc.boxes = scSaved.boxes.map(b => ({ ...b }));
    }
    box.innerHTML = `<section style="border:1px solid var(--line);border-radius:12px;padding:12px;margin:12px 0">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="margin:0;font-size:16px">자막 편집기 <span class="small" style="font-weight:400">— AI가 먼저 쓴 초안을 줄마다 고치고 "이 자막으로 그리기". 처음부터 직접 쓰려면 "모두 지우기"</span></h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${ep.channel === 'yt-asia' ? '' : '<button type="button" class="btn primary" data-ya-steps="aisubs" data-se-ko>✨ 자동 한국어 자막</button>'}<button type="button" class="btn" data-se="load-ai">자동 자막 불러오기</button><button type="button" class="btn ghost" data-se="load-src">영어 원문만 불러오기</button><button type="button" class="btn ghost" data-se="clear">모두 지우기</button><button type="button" class="btn primary" data-se="keep">💾 작업 저장</button></div></div>
      <div id="plSeCleanBar" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-top:10px;background:rgba(255,255,255,.02)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div><b>🧹 원래 영상 자막 없애기</b> <span id="plSeCleanBadge" class="small"></span></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn primary" data-sc="auto" ${scOk ? '' : 'disabled'}>✨ 자동 찾아서 없애기</button>
            <button type="button" class="btn" data-sc="draw" ${scOk ? '' : 'disabled'}>영역 직접 지정</button>
            <button type="button" class="btn ghost" data-sc="ai" ${scOk ? '' : 'disabled'} title="자동 찾기가 못 잡으면 AI가 프레임을 보고 정밀하게 찾아요">AI 정밀 찾기</button>
          </div>
        </div>
        <div id="plSeCleanOpt" hidden style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line)">
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="small">없애는 방식</span>
            <div role="radiogroup" aria-label="원본 자막 없애는 방식" style="display:flex;gap:5px;flex-wrap:wrap" id="plSeCleanModes"></div>
          </div>
          <div id="plSeCleanBoxes" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px"></div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px">
            <button type="button" class="btn primary" data-sc="apply">이 영역 자연스럽게 없애기</button>
            <button type="button" class="btn" data-sc="add-bot">＋ 아래 자막 영역 추가</button>
            <button type="button" class="btn ghost" data-sc="reset" hidden>되돌리기 (원본 그대로)</button>
          </div>
        </div>
        <p id="plSeCleanMsg" class="small" aria-live="polite" style="margin:6px 0 0">${scOk ? '' : '맥 실행기를 업데이트하면(위 "실행기 업데이트" 버튼) 원래 영상에 박힌 영어 자막을 자연스럽게 없앨 수 있어요 (api 91).'}</p>
      </div>
      <p id="plSeSaved" class="small" aria-live="polite" style="margin:6px 0 0;text-align:right"></p>
      <div style="display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:14px;margin-top:10px;align-items:start">
        <div style="position:sticky;top:8px"><div id="plSeStage" style="position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden;container-type:inline-size">
          <video id="plSeVid" src="${fileUrl(base.path)}&t=${base.mtime || ''}" playsinline preload="metadata" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain"></video>
          <div id="plSeMine" style="position:absolute;left:4%;right:4%;top:26.6%;text-align:center;font-weight:800;color:#ffe600;font-size:calc(58/1080*100cqw);-webkit-text-stroke:calc(5/1080*100cqw) #000;paint-order:stroke;line-height:1.2;pointer-events:none"></div>
          <div id="plSeCap" style="position:absolute;left:3%;right:3%;bottom:29.9%;text-align:center;font-weight:800;color:#fff;font-size:calc(74/1080*100cqw);-webkit-text-stroke:calc(7/1080*100cqw) #000;paint-order:stroke;line-height:1.25;pointer-events:none"></div>
          <div id="plSeClean" style="position:absolute;inset:0;z-index:5;pointer-events:none"></div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap"><button type="button" class="btn primary" data-se="play">▶ 재생</button><span id="plSeT" class="small">0.0초</span></div>
        <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button type="button" class="btn" data-se="add-ai">＋ 지금 위치에 자막</button><button type="button" class="btn" data-se="add-my">＋ 지금 위치에 내 자막 (노랑)</button></div>
        <p class="small" style="margin-top:6px">미리보기는 자막 위치·크기를 비슷하게 보여 줘요. 정확한 건 "이 자막으로 그리기" 뒤 완성본에서 봐요.</p></div>
        <div><div data-se-overflow role="alert" hidden style="color:#ff9393;margin-bottom:10px"><span></span> <button type="button" class="btn ghost" data-se="fit">영상 길이에 맞추기</button></div><div id="plSeList"  style="max-height:620px;overflow:auto;display:grid;gap:6px"></div>
          <div style="display:flex;gap:8px;margin-top:10px;align-items:center;flex-wrap:wrap"><button type="button" class="btn primary" data-se="save">이 자막으로 그리기</button></div><p id="plSeMsg" class="small" aria-live="polite" style="margin:6px 0 0"></p></div>
      </div></section>`;
    const vid = box.querySelector('#plSeVid'), list = box.querySelector('#plSeList'), cap = box.querySelector('#plSeCap'), mineEl = box.querySelector('#plSeMine'), tEl = box.querySelector('#plSeT'), msg = box.querySelector('#plSeMsg');
    const stage = box.querySelector('#plSeStage'), cleanLayer = box.querySelector('#plSeClean'), cleanOpt = box.querySelector('#plSeCleanOpt'), cleanModes = box.querySelector('#plSeCleanModes'), cleanBoxesEl = box.querySelector('#plSeCleanBoxes'), cleanBadge = box.querySelector('#plSeCleanBadge'), cleanMsg = box.querySelector('#plSeCleanMsg'), cleanResetBtn = box.querySelector('[data-sc="reset"]'), cleanDrawBtn = box.querySelector('[data-sc="draw"]');
    const SC_MODES = [['auto', '자연스럽게 (자동)'], ['crop', '잘라내기 (화면 채우기)'], ['blend', '배경 복원'], ['black', '검은 띠']];
    const ev2 = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v / 2) * 2));
    let curEp = ep;
    const scHasSaved = () => !!(curEp.subClean && !curEp.subClean.off && Array.isArray(curEp.subClean.boxes) && curEp.subClean.boxes.length);
    const paintClean = () => {
      const sc = st.sc, busy = !!sc.busy || !!curEp.running;
      cleanBadge.innerHTML = scHasSaved() ? `<span style="color:#4ade80;font-weight:700">✓ 적용 중 (${curEp.subClean.boxes.length}곳)</span>` : '원본 영상에 박힌 영어 자막을 자연스럽게 지워요 (Claude 없이 바로)';
      cleanDrawBtn.textContent = sc.draw ? '영역 지정 닫기' : '영역 직접 지정';
      cleanDrawBtn.classList.toggle('primary', !!sc.draw);
      cleanOpt.hidden = !scOk || (!sc.draw && !sc.boxes.length && !scHasSaved());
      cleanResetBtn.hidden = !scHasSaved();
      cleanModes.innerHTML = SC_MODES.map(([k, l]) => `<button type="button" class="pl-chip ${sc.mode === k ? 'on' : ''}" data-sc-mode="${k}" aria-pressed="${sc.mode === k}" ${busy ? 'disabled' : ''}>${l}</button>`).join('');
      cleanBoxesEl.innerHTML = sc.boxes.length
        ? sc.boxes.map((b, i) => `<span class="pl-chip on" style="display:inline-flex;align-items:center;gap:5px;font-size:12px">영역 ${i + 1} (${Math.round(b.y / 19.2)}~${Math.round((b.y + b.h) / 19.2)}%${b.kind === 'bar' ? ' · 검은 띠' : ''}) <button type="button" data-sc-del="${i}" aria-label="영역 ${i + 1} 지우기" style="border:0;background:none;color:inherit;cursor:pointer;padding:0 2px;font-weight:700">×</button></span>`).join('')
          + (sc.draw ? '<span class="small">왼쪽 영상 위 박스를 끌어서 위치·크기를 맞추세요.</span>' : '')
        : (sc.draw ? '<span class="small">왼쪽 영상에서 영어 자막이 있는 곳을 드래그하거나 "＋ 아래 자막 영역 추가"를 누르세요.</span>' : '');
      for (const b of box.querySelectorAll('[data-sc]')) b.disabled = !scOk || busy;
      if (scOk) {
        const applyBtn = box.querySelector('[data-sc="apply"]');
        if (applyBtn) applyBtn.disabled = busy || !sc.boxes.length;
      }
      if (curEp.running === 'aistyle' && st.sc.justApplied) {
        const pct = Number.isFinite(curEp.progress) ? ` ${curEp.progress}%` : '';
        cleanMsg.textContent = `원본 자막을 자연스럽게 없애고 다시 그리는 중…${pct} (Claude 없이 바로)`;
      } else if (!curEp.running && st.sc.justApplied && ((curEp.steps || []).find(x => x.id === 'aistyle') || {}).status === 'failed') {
        st.sc.justApplied = false;
        st.sc.msg = '적용하지 못했어요: ' + (((curEp.steps || []).find(x => x.id === 'aistyle') || {}).error || '오류');
        cleanMsg.textContent = st.sc.msg;
      } else if (scOk) cleanMsg.textContent = sc.msg || '';
      cap.style.opacity = sc.draw ? '0.25' : '1';
      mineEl.style.opacity = sc.draw ? '0.25' : '1';
      cleanLayer.style.pointerEvents = sc.draw ? 'auto' : 'none';
      cleanLayer.style.cursor = sc.draw ? 'crosshair' : 'default';
      cleanLayer.style.touchAction = sc.draw ? 'none' : '';
      cleanLayer.innerHTML = (sc.draw ? sc.boxes : []).map((b, i) => {
        const l = (b.x / 1080 * 100).toFixed(2), tp = (b.y / 1920 * 100).toFixed(2), ww = (b.w / 1080 * 100).toFixed(2), hh = (b.h / 1920 * 100).toFixed(2);
        return `<div data-sc-box="${i}" data-sc-drag="move" style="position:absolute;left:${l}%;top:${tp}%;width:${ww}%;height:${hh}%;border:2px dashed #38bdf8;background:rgba(56,189,248,.22);box-sizing:border-box;cursor:move">
          <span style="position:absolute;left:2px;top:-16px;font-size:10px;font-weight:700;background:#0ea5e9;color:#000;padding:0 4px;border-radius:3px;pointer-events:none">자막 ${i + 1}</span>
          <button type="button" data-sc-del="${i}" style="position:absolute;right:-2px;top:-18px;width:16px;height:16px;border:0;border-radius:50%;background:#ef4444;color:#fff;font-size:11px;line-height:16px;padding:0;cursor:pointer" aria-label="영역 지우기">×</button>
          <i data-sc-box="${i}" data-sc-drag="n" style="position:absolute;left:15%;right:15%;top:-5px;height:10px;cursor:ns-resize"></i>
          <i data-sc-box="${i}" data-sc-drag="s" style="position:absolute;left:15%;right:15%;bottom:-5px;height:10px;cursor:ns-resize"></i>
          <i data-sc-box="${i}" data-sc-drag="w" style="position:absolute;top:15%;bottom:15%;left:-5px;width:10px;cursor:ew-resize"></i>
          <i data-sc-box="${i}" data-sc-drag="e" style="position:absolute;top:15%;bottom:15%;right:-5px;width:10px;cursor:ew-resize"></i>
        </div>`;
      }).join('');
    };
    const applySubClean = (boxes, off) => {
      st.sc.busy = true; st.sc.dirty = false; st.sc.justApplied = true;
      st.sc.msg = off ? '원래 영상 그대로 되돌리는 중…' : '원본 자막을 자연스럽게 없애고 다시 그리는 중… (Claude 없이 바로)';
      paintClean();
      return runnerFetch('/run', { ep: epId, steps: ['aistyle'], subClean: { mode: st.sc.mode, off: !!off, boxes: off ? [] : boxes, only: true } })
        .then(() => { st.sc.busy = false; paintClean(); runnerRefresh(); })
        .catch(err => { st.sc.busy = false; st.sc.justApplied = false; st.sc.msg = err.message; paintClean(); });
    };
    st.syncClean = e2 => { curEp = e2; paintClean(); };
    // 영상 위 드래그로 원본 자막 영역 직접 지정·이동·크기 조절
    cleanLayer.addEventListener('pointerdown', e => {
      if (!st.sc.draw || e.target.closest('[data-sc-del]')) return;
      e.preventDefault();
      const R = stage.getBoundingClientRect(), toX = cx => ev2((cx - R.left) / R.width * 1080, 0, 1080), toY = cy => ev2((cy - R.top) / R.height * 1920, 0, 1920);
      const sx = toX(e.clientX), sy = toY(e.clientY);
      const hEl = e.target.closest('[data-sc-drag]');
      let idx, mode, orig;
      if (hEl) {
        idx = +hEl.dataset.scBox; mode = hEl.dataset.scDrag; orig = { ...st.sc.boxes[idx] };
      } else {
        if (st.sc.boxes.length >= 4) { st.sc.msg = '영역은 최대 4개까지 지정할 수 있어요.'; paintClean(); return; }
        st.sc.boxes.push({ x: sx, y: sy, w: 16, h: 12, kind: 'auto' });
        idx = st.sc.boxes.length - 1; mode = 'new'; orig = { x: sx, y: sy, w: 16, h: 12 };
      }
      st.sc.dirty = true;
      cleanLayer.setPointerCapture?.(e.pointerId);
      const mv = ev => {
        const cx = toX(ev.clientX), cy = toY(ev.clientY), b = st.sc.boxes[idx]; if (!b) return;
        if (mode === 'new') {
          const x0 = Math.min(sx, cx), y0 = Math.min(sy, cy), x1 = Math.max(sx, cx), y1 = Math.max(sy, cy);
          b.x = x0; b.y = y0; b.w = Math.max(16, x1 - x0); b.h = Math.max(12, y1 - y0); b.kind = 'auto';
        } else if (mode === 'move') {
          b.x = ev2(orig.x + (cx - sx), 0, 1080 - orig.w); b.y = ev2(orig.y + (cy - sy), 0, 1920 - orig.h); b.kind = 'auto';
        } else if (mode === 'n') {
          const y0 = ev2(cy, 0, orig.y + orig.h - 12); b.y = y0; b.h = orig.y + orig.h - y0; b.kind = 'auto';
        } else if (mode === 's') {
          const y1 = ev2(cy, orig.y + 12, 1920); b.h = y1 - orig.y; b.kind = 'auto';
        } else if (mode === 'w') {
          const x0 = ev2(cx, 0, orig.x + orig.w - 16); b.x = x0; b.w = orig.x + orig.w - x0; b.kind = 'auto';
        } else if (mode === 'e') {
          const x1 = ev2(cx, orig.x + 16, 1080); b.w = x1 - orig.x; b.kind = 'auto';
        }
        paintClean();
      };
      const up = () => {
        cleanLayer.removeEventListener('pointermove', mv); cleanLayer.removeEventListener('pointerup', up); cleanLayer.removeEventListener('pointercancel', up);
        const b = st.sc.boxes[idx];
        if (mode === 'new' && b && (b.w < 24 && b.h < 18)) st.sc.boxes.splice(idx, 1);
        paintClean();
      };
      cleanLayer.addEventListener('pointermove', mv); cleanLayer.addEventListener('pointerup', up); cleanLayer.addEventListener('pointercancel', up);
    });
    paintClean();
    const duration = () => Number.isFinite(vid.duration) ? Math.floor(vid.duration * 10 + 0.01) / 10 : 0;
    const endTime = () => Math.max(0, ...(st.rows || []).map(r => r.e));
    const overflow = box.querySelector('[data-se-overflow]');
    const checkLength = () => {
      const d = duration(), end = endTime();
      overflow.hidden = !d || end <= d;
      if (!overflow.hidden) overflow.querySelector('span').textContent = `영상은 ${t1(d)}초에 끝나지만 자막은 ${t1(end)}초까지 있어요. 글은 유지하고 전체 시각을 비례 조정할 수 있어요.`;
      for (const b of list.querySelectorAll('[data-se="seek"]')) {
        const r = st.rows[+b.dataset.i]; b.disabled = !!d && r.s >= d;
        b.title = b.disabled ? '영상이 끝난 뒤예요. 자막 시각을 조정하세요.' : '여기부터 재생';
      }
    };
    vid.addEventListener('loadedmetadata', () => {
      if (st.lastT > 0 && Number.isFinite(vid.duration)) { vid.currentTime = Math.min(vid.duration - 0.05, st.lastT); st.lastT = 0; }
      checkLength(); draw();
    });
    const KIND = { sp: '원문·번역', ai: '자막', my: '내 자막' };
    const escH = t => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const fmt = t => escH(t).replace(/\\n|\n/g, '<br>').replace(/\[\[(.+?)\]\]/g, '<span style="color:#ffd600">$1</span>');
    const draw = () => {
      const t = vid.currentTime || 0, on = (st.rows || []).filter(r => t >= r.s && t < r.e);
      const c = on.find(r => r.kind !== 'my'), m = on.find(r => r.kind === 'my');
      const lk = c && c.look || '', ps = c && c.pos || '';   // 줄 모양·자리 (api 112)
      cap.style.fontFamily = runnerApi >= 112 ? capFam(ytSubDraft(curEp).capFont || '') : '';
      cap.style.top = ps === 'top' ? '25%' : ps === 'mid' ? '48%' : ''; cap.style.bottom = ps ? 'auto' : '29.9%';
      cap.innerHTML = c ? (c.ko ? (lk ? `<span style="${capLookCss(lk)}">${fmt(c.ko)}</span>` : fmt(c.ko)) : '') + (c.en ? `<div style="font-size:calc(40/1080*100cqw);font-weight:500;color:#dcdcdc;-webkit-text-stroke:calc(4/1080*100cqw) #000;margin-top:.2em">${escH(c.en)}</div>` : '') : '';
      if (curEp.channel === 'yt-asia') {
        const opt = ytSubDraft(curEp);
        cap.style.bottom = ps ? 'auto' : '18.75%';
        mineEl.style.fontFamily = cap.style.fontFamily;
        cap.innerHTML = c ? `<span style="-webkit-text-stroke:0;text-shadow:none;font-size:calc(${({mat:56,breakdown:64,noway:84,reacts:60})[opt.capStyle] || 56}/1080*100cqw);${lk ? capLookCss(lk) : asiaCaptionCss(opt.capStyle)}">${fmt(c.en || c.ko)}</span>` : '';
      }
      mineEl.innerHTML = m ? fmt(m.ko || m.en) : '';
      tEl.textContent = t1(t) + '초' + (duration() ? ' / ' + t1(duration()) + '초' : '');
      list.querySelectorAll('[data-row]').forEach(el => { const r = st.rows[+el.dataset.row]; el.style.borderColor = r && t >= r.s && t < r.e ? '#ff5a5a' : 'var(--line)'; });
    };
    // 작업 저장: 고칠 때마다 0.8초 뒤 자동으로 (db 에 넣어서 새로고침·로그인한 다른 브라우저에서도 이어서). 💾 버튼은 바로 저장
    const SK = () => (db.ytSubEdits = db.ytSubEdits && typeof db.ytSubEdits === 'object' ? db.ytSubEdits : {});
    const hhmm = t => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const savedTxt = t => { const el = box.querySelector('#plSeSaved'); if (el) el.textContent = t; };
    let keepT = 0, track = false;
    const keep = now => { if (!track && !now) return; clearTimeout(keepT);
      const go = () => { SK()[epId] = { rows: (st.rows || []).map(r => ({ s: r.s, e: r.e, kind: r.kind, ko: r.ko || '', en: r.en || '', ...(r.look ? { look: r.look } : {}), ...(r.pos ? { pos: r.pos } : {}) })), at: Date.now(), srcM: st.srcM || '', edited: !!st.edited, renderedSig: st.renderedSig || '' }; persist(); savedTxt('✓ 저장됨 ' + hhmm(SK()[epId].at) + ' · 고치면 자동 저장'); };
      if (now) go(); else { savedTxt('저장 중…'); keepT = setTimeout(go, 800); } };
    st.keep = () => keep(true);
    // 자막이 아직 없을 때: 쓰는 중이면 그렇게, 아니면 여기서 바로 AI 초안을 받아요
    const emptyHtml = () => { const e2 = (runnerData && runnerData.episodes || []).find(e => e.ep === epId) || ep, on = e2.running === 'aisubs', wait = !on && !!e2.running, bad = (e2.steps || []).find(x => x.id === 'aisubs')?.status === 'failed';
      return on ? '<p class="small" role="status" data-se-empty="on"><b>AI가 자막 초안을 쓰는 중이에요…</b> 다 쓰면 여기에 줄마다 떠요. 그때 고치면 돼요.</p>'
        : `<div data-se-empty="${wait ? 'wait' : bad ? 'bad' : 'off'}"><p class="small"><b>${bad ? '자막을 쓰다가 멈췄어요.' : '아직 자막이 없어요.'}</b> AI가 먼저 초안을 쓰면, 여기에서 줄마다 고칠 수 있어요.</p><p style="margin:8px 0"><button type="button" class="btn primary" data-ya-steps="aisubs" ${ep.channel === 'yt-asia' ? '' : 'data-se-ko'} ${wait ? 'disabled' : ''}>✨ ${ep.channel === 'yt-asia' ? 'AI 자막 초안 받기' : '자동 한국어 자막'}</button>${wait ? ' <span class="small">지금 하는 작업이 끝나면 누를 수 있어요.</span>' : ''}</p><p class="small">직접 쓰려면 영상을 멈추고 "＋ 지금 위치에 자막"을 누르세요.</p></div>`; };
    st.syncEmpty = () => { const el = list.querySelector('[data-se-empty]'); if (el) { const h = emptyHtml(), k = (h.match(/data-se-empty="(\w+)"/) || [])[1]; if (k !== el.dataset.seEmpty) list.innerHTML = h; } };
    const paint = () => {
      const rows = st.rows || [];
      list.innerHTML = rows.length ? rows.map((r, i) => `<div data-row="${i}" style="border:1px solid var(--line);border-radius:8px;padding:6px 8px;display:grid;grid-template-columns:auto 1fr auto;gap:6px;align-items:center">
        <button type="button" class="btn ghost" data-se="seek" data-i="${i}" title="여기로 가기" style="padding:2px 6px;font-size:12px">▶</button>
        <span style="display:flex;gap:3px;align-items:center;font-size:12px"><input class="pl-input" data-sef="s" data-i="${i}" type="number" step="0.1" min="0" value="${t1(r.s)}" style="width:62px;padding:3px 4px" aria-label="시작 초"><button type="button" class="btn ghost" data-se="now-s" data-i="${i}" title="지금 시각을 시작으로" style="padding:2px 4px;font-size:11px">⏱</button>~<input class="pl-input" data-sef="e" data-i="${i}" type="number" step="0.1" min="0" value="${t1(r.e)}" style="width:62px;padding:3px 4px" aria-label="끝 초"><button type="button" class="btn ghost" data-se="now-e" data-i="${i}" title="지금 시각을 끝으로" style="padding:2px 4px;font-size:11px">⏱</button></span>
        <span style="display:grid;gap:3px;grid-column:1/-1;order:9"><input class="pl-input" data-sef="${curEp.channel === 'yt-asia' && r.kind === 'sp' ? 'en' : 'ko'}" data-i="${i}" value="${escH(String(curEp.channel === 'yt-asia' && r.kind === 'sp' ? r.en || r.ko || '' : r.ko || '').replace(/\\n|\n/g, ' / '))}" placeholder="${curEp.channel === 'yt-asia' ? 'English caption' : r.kind === 'sp' ? '한국어 번역' : '자막 글'} ( / 로 줄바꿈, [[단어]] 강조)" style="padding:6px 8px;font-size:15px">${curEp.channel !== 'yt-asia' && r.kind === 'sp' ? `<input class="pl-input" data-sef="en" data-i="${i}" value="${escH(r.en)}" placeholder="영어 원문" style="padding:3px 6px;font-size:12px;opacity:.85">` : ''}</span>
        <span style="display:grid;gap:3px;justify-items:end"><select class="pl-input" data-sef="kind" data-i="${i}" style="padding:2px 4px;font-size:11px">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>${runnerApi >= 112 ? `<select class="pl-input" data-sef="look" data-i="${i}" aria-label="자막 모양" title="이 줄 모양" style="padding:2px 4px;font-size:11px">${Object.entries(CAP_LOOKS).map(([k, v]) => `<option value="${k}" ${(r.look || '') === k ? 'selected' : ''}>${v}</option>`).join('')}</select><select class="pl-input" data-sef="pos" data-i="${i}" aria-label="자막 자리" title="이 줄 자리" style="padding:2px 4px;font-size:11px">${Object.entries(CAP_POS).map(([k, v]) => `<option value="${k}" ${(r.pos || '') === k ? 'selected' : ''}>자리: ${v}</option>`).join('')}</select>` : ''}<button type="button" class="btn ghost" data-se="del" data-i="${i}" aria-label="이 자막 지우기" style="padding:2px 6px;font-size:11px">지우기</button></span></div>`).join('')
        : amOf(ep) ? '<p class="small">자막이 없어요. 위에서 불러오거나, 영상을 멈추고 "＋ 지금 위치에 자막"을 누르세요.</p>' : emptyHtml();
      draw(); checkLength();
      keep();
    };
    const sort = () => st.rows.sort((a, b) => a.s - b.s);
    // 음성 인식 헛소리(아아아아… 같은 반복) 줄은 빼요
    const junk = t => { t = String(t || '').replace(/\s+/g, ''); return t.length > 120 || /(.{1,4})\1{7,}/.test(t); };
    const lp = m => m && typeof m === 'object' ? { ...(m.look ? { look: m.look } : {}), ...(m.pos ? { pos: m.pos } : {}) } : {};
    // 자동 자막(AI자막.json)은 멈춤 전 시각 → 편집기 영상(동그라미 멈춤 들어간 스타일본) 시각으로 (실행기 api 115 holds)
    const postT = t => { let acc = 0; t = +t || 0; for (const x of ep.holds || []) { if (x.t < t) acc += x.h; else break; } return Math.round((t + acc) * 10) / 10; };
    const fromJson = d0 => { const d = d0 && (d0.pre || !d0.edited) && (ep.holds || []).length ? { ...d0, speech: (d0.speech || []).map(x => ({ ...x, s: postT(x.s), e: postT(x.e) })), ai: (d0.ai || []).map(q => [postT(q[0]), postT(q[1]), ...q.slice(2)]), mine: (d0.mine || []).map(q => [postT(q[0]), postT(q[1]), ...q.slice(2)]) } : d0; return fromJson0(d); };
    const fromJson0 = d => [...(d.speech || []).map(x => ({ s: x.s, e: x.e, kind: 'sp', ko: x.ko || '', en: x.en || '', ...lp(x) })), ...(d.ai || []).map(q => ({ s: q[0], e: q[1], kind: 'ai', ko: String(q[2] || ''), en: '', ...lp(q[4]) })), ...(d.mine || []).map(q => ({ s: q[0], e: q[1], kind: 'my', ko: String(q[2] || ''), en: '' }))].filter(r => !junk(r.ko) && !junk(r.en) && (r.ko || r.en)).sort((a, b) => a.s - b.s);
    const loadAi = () => { const o = has('aisubs', '편집/AI자막.json'); if (!o) { msg.textContent = ep.channel === 'yt-asia' ? 'AI 자막이 아직 없어요. "AI 자막 초안 받기"를 먼저 누르세요.' : 'AI 자막이 아직 없어요. "자동 한국어 자막"을 먼저 누르세요.'; return Promise.resolve(false); }
      const m = String(o.mtime || '');
      return fetch(fileUrl(o.path) + '&_=' + Date.now()).then(r => r.json()).then(d => { st.rows = fromJson(d); st.srcM = m; st.edited = false; st.cleared = false; st.renderedSig = ''; if (!box.isConnected) { ytSubEdMount(); st.repaint && st.repaint(); return true; } paint(); keep(true); msg.textContent = d.opt && d.opt.nobottom ? '하단 자막 안 함으로 만들어서 비어 있어요. 아래에서 켜고 "자막 넣기" 하거나, 여기서 직접 추가하세요.' : `만든 자막 ${st.rows.length}줄을 불러왔어요. 글은 바로 고치고, ⏱ 로 시각을 맞추세요.`; return true; }).catch(() => { msg.textContent = '자동 자막을 못 읽었어요.'; return false; }); };
    // ✨ 자동 한국어 자막: 한국어로 만들어 둔 게 있으면 바로 채우고, 없으면 AI가 받아 적고 번역해서 새로 써요
    st.koAuto = async b => {
      const e2 = (runnerData && runnerData.episodes || []).find(e => e.ep === epId) || ep;
      if (e2.running) { msg.textContent = e2.running === 'aisubs' ? '한국어 자막을 쓰는 중이에요. 다 쓰면 여기에 채워져요.' : '지금 하는 작업이 끝나면 눌러 주세요.'; return; }
      const o = has('aisubs', '편집/AI자막.json');
      if (o && (!(st.rows || []).length || subNoKo(st.rows))) {
        const d = await fetch(fileUrl(o.path) + '&_=' + Date.now()).then(r => r.json()).catch(() => null);
        if (d && fromJson(d).some(r => /[가-힣]/.test(r.ko))) { loadAi(); return; }
      }
      if (st.edited && (st.rows || []).length && !subNoKo(st.rows) && !confirm(`내가 고친 자막 ${st.rows.length}줄을 새 한국어 자막으로 바꿀까요?`)) return;
      const q = ytSubDraft(ep); q.techLang = q.speechLang = 'ko'; q.langSet = true; if (!q.tech && !q.speech) q.tech = q.speech = true;
      st.edited = false; if (track) keep(true);
      msg.textContent = 'AI가 한국어 자막을 쓰는 중이에요 (1~3분). 다 쓰면 여기에 줄마다 채워져요.';
      b.dataset.go = '1'; b.click();
    };
    const loadSrc = () => runnerFetch('/segs?ep=' + encodeURIComponent(epId)).then(d => { st.rows = (d.segs || []).map(g => ({ s: g.s, e: g.e, kind: 'sp', ko: '', en: g.t })); paint(); msg.textContent = d.segs && d.segs.length ? `영어 원문 ${d.segs.length}줄을 불러왔어요. 한국어 칸을 채우세요.` : '이 영상은 원문 자막이 없어요.'; }).catch(e => { msg.textContent = e.message; });
    box.addEventListener('click', e => {
      const scDel = e.target.closest('[data-sc-del]');
      if (scDel) { e.stopPropagation(); st.sc.boxes.splice(+scDel.dataset.scDel, 1); st.sc.dirty = true; paintClean(); return; }
      const scMode = e.target.closest('[data-sc-mode]');
      if (scMode) { st.sc.mode = scMode.dataset.scMode; st.sc.dirty = true; paintClean(); return; }
      const scBtn = e.target.closest('[data-sc]');
      if (scBtn) {
        const act = scBtn.dataset.sc;
        if (act === 'draw') {
          st.sc.draw = !st.sc.draw;
          if (st.sc.draw && !vid.paused) vid.pause();
          paintClean(); return;
        }
        if (act === 'add-bot') {
          if (st.sc.boxes.length >= 4) { st.sc.msg = '영역은 최대 4개까지 지정할 수 있어요.'; paintClean(); return; }
          const pushBot = vp => {
            const h = ev2(Math.round(vp.vh * 0.16), 40, vp.vh);
            st.sc.boxes.push({ x: vp.vx, y: ev2(vp.vy + vp.vh - h, vp.vy, vp.vy + vp.vh - 12), w: vp.vw, h, kind: 'auto' });
            st.sc.draw = true; st.sc.dirty = true;
            if (!vid.paused) vid.pause();
            st.sc.msg = '왼쪽 영상 위 파란 박스를 끌어 원래 영어 자막에 맞춘 뒤 "이 영역 자연스럽게 없애기"를 누르세요.';
            paintClean();
          };
          if (st.sc.vp) { pushBot(st.sc.vp); return; }
          runnerFetch('/subclean?ep=' + encodeURIComponent(epId)).then(d => { st.sc.vp = { vx: d.vx || 0, vy: d.vy ?? 470, vw: d.vw || 1080, vh: d.vh || 970 }; pushBot(st.sc.vp); })
            .catch(() => pushBot({ vx: 0, vy: 470, vw: 1080, vh: 970 }));
          return;
        }
        if (act === 'auto' || act === 'ai') {
          st.sc.busy = true;
          st.sc.msg = act === 'ai' ? 'AI가 영상 프레임을 보고 원본 영어 자막 위치를 찾는 중… (30초~1분)' : '영상에서 원본 영어 자막 위치를 찾는 중…';
          paintClean();
          runnerFetch('/subclean/detect', { ep: epId, ai: act === 'ai' }).then(d => {
            st.sc.busy = false;
            if (d && d.found && Array.isArray(d.boxes) && d.boxes.length) {
              st.sc.boxes = d.boxes.map(b => ({ ...b }));
              st.sc.mode = d.mode || st.sc.mode || 'auto';
              st.sc.dirty = true;
              if (act === 'auto') {
                st.sc.draw = false;
                applySubClean(st.sc.boxes, false);
              } else {
                st.sc.draw = true;
                if (!vid.paused) vid.pause();
                st.sc.msg = `AI가 원본 자막 영역 ${d.boxes.length}곳을 찾았어요. 왼쪽 영상에서 확인하고 "이 영역 자연스럽게 없애기"를 누르세요.`;
                paintClean();
              }
            } else {
              st.sc.draw = true;
              if (!vid.paused) vid.pause();
              st.sc.msg = act === 'ai' ? 'AI도 박힌 자막을 찾지 못했어요. 왼쪽 영상 위에서 영어 자막 부분을 직접 드래그해 지정하세요.' : '자동으로 못 찾았어요. "AI 정밀 찾기"를 누르거나, 왼쪽 영상 위에서 영어 자막 부분을 직접 드래그해 지정하세요.';
              paintClean();
            }
          }).catch(err => { st.sc.busy = false; st.sc.msg = err.message; paintClean(); });
          return;
        }
        if (act === 'apply') {
          if (!st.sc.boxes.length) { st.sc.msg = '먼저 없앨 영역을 지정해 주세요.'; paintClean(); return; }
          st.sc.draw = false;
          applySubClean(st.sc.boxes, false);
          return;
        }
        if (act === 'reset') {
          st.sc.boxes = []; st.sc.draw = false;
          applySubClean([], true);
          return;
        }
      }
      const b = e.target.closest('[data-se]'); if (!b) return; const i = +b.dataset.i, r = st.rows && st.rows[i], now = clamp(vid.currentTime);
      const a = b.dataset.se;
      if (['del', 'add-ai', 'add-my', 'now-s', 'now-e', 'clear'].includes(a)) st.edited = true;   // 내가 손댄 자막 → 새 자동 자막이 와도 덮어쓰지 않아요
      if (a === 'play') { if (vid.paused) vid.play(); else vid.pause(); }
      else if (a === 'seek' && r) { vid.currentTime = r.s; draw(); vid.play().catch(() => { msg.textContent = '재생 버튼을 눌러 주세요.'; }); }
      else if (a === 'fit' && duration() && endTime() > duration()) {
        const ratio = duration() / endTime();
        const fitted = st.rows.map(row => ({ ...row, s: clamp(row.s * ratio), e: clamp(row.e * ratio) }));
        if (fitted.some(row => row.e <= row.s)) { msg.textContent = '너무 짧은 자막이 있어요. 시각을 직접 조정해 주세요.'; return; }
        st.rows = fitted; paint(); keep(true); msg.textContent = '전체 자막 시각을 맞췄어요. 확인 후 이 자막으로 그리기를 누르세요.';
      }
      else if (a === 'now-s' && r) { r.s = now; if (r.e <= r.s) r.e = clamp(r.s + 1.5); sort(); paint(); }
      else if (a === 'now-e' && r) { r.e = Math.max(now, clamp(r.s + 0.3)); paint(); }
      else if (a === 'del' && r) { st.rows.splice(i, 1); paint(); }
      else if (a === 'add-ai' || a === 'add-my') { st.rows = st.rows || []; st.rows.push({ s: now, e: clamp(now + 2), kind: a === 'add-my' ? 'my' : 'ai', ko: '', en: '' }); sort(); paint(); const k = st.rows.findIndex(x => x.s === now && !x.ko); const inp = list.querySelector(`[data-sef="ko"][data-i="${k}"]`); if (inp) inp.focus(); }
      else if (a === 'load-ai') { if (!st.rows || !st.rows.length || confirm('지금 고치던 자막을 자동 자막으로 바꿀까요? (저장한 작업도 바뀌어요)')) loadAi(); }
      else if (a === 'keep') keep(true);
      else if (a === 'load-src') { if (!st.rows || !st.rows.length || confirm('지금 자막을 영어 원문으로 바꿀까요?')) loadSrc(); }
      else if (a === 'clear') { if (confirm('자막을 모두 지울까요?')) { st.rows = []; st.cleared = true; paint(); } }
      else if (a === 'save') {
        if (!st.rows || !st.rows.length) { msg.textContent = '그릴 자막이 없어요.'; return; }
        if (!duration() || endTime() > duration()) { checkLength(); msg.textContent = duration() ? '영상 끝을 넘는 자막 시각을 먼저 맞춰 주세요.' : '영상 길이를 확인하고 있어요.'; return; }
        const bad = st.rows.findIndex(x => !(x.e > x.s)); if (bad >= 0) { msg.textContent = `${bad + 1}번째 줄: 끝 시각이 시작보다 뒤여야 해요.`; return; }
        b.disabled = true; msg.textContent = '보내는 중…';
        runnerFetch('/run', { ep: epId, steps: ['aisubs'], subs: { ...ytSubDraft(ep), edit: st.rows } }).then(() => { st.edited = true; st.renderedSig = subSig(st.rows); keep(true); msg.textContent = '그리는 중이에요. 끝나면 위 결과에 완성본이 나와요 (Claude 없이 바로).'; runnerRefresh(); }).catch(err => { msg.textContent = err.message; }).finally(() => { b.disabled = false; });
      }
    });
    // 글·시각 고치기: 입력할 때마다 미리보기에 바로 (한글 조합 중에도 끊기지 않게 다시 그리지 않아요)
    box.addEventListener('input', e => { const f = e.target.closest('[data-sef]'); if (!f) return; const r = st.rows[+f.dataset.i]; if (!r) return; st.edited = true;
      const k = f.dataset.sef; if (k === 's' || k === 'e') r[k] = clamp(f.value); else if (k === 'ko' || (curEp.channel === 'yt-asia' && k === 'en')) r[k] = f.value.replace(/\s*\/\s*/g, '\n'); else r[k] = f.value; draw(); if (k === "s" || k === "e") checkLength(); keep(); });
    box.addEventListener('change', e => { const f = e.target.closest('[data-sef]'); if (!f) return; st.edited = true; if (f.dataset.sef === 's' || f.dataset.sef === 'kind') { sort(); paint(); } else if (f.dataset.sef === 'look' || f.dataset.sef === 'pos') { const r = st.rows[+f.dataset.i]; if (r && !r[f.dataset.sef]) delete r[f.dataset.sef]; draw(); keep(); } });
    vid.addEventListener('timeupdate', draw); vid.addEventListener('seeked', draw);
    st.drawCaption = draw;
    vid.addEventListener('play', () => { const tick = () => { draw(); if (!vid.paused) requestAnimationFrame(tick); }; tick(); box.querySelector('[data-se="play"]').textContent = '❚❚ 멈춤'; });
    vid.addEventListener('pause', () => { box.querySelector('[data-se="play"]').textContent = '▶ 재생'; });
    vid.addEventListener('click', () => { if (vid.paused) vid.play(); else vid.pause(); });
    const sv = SK()[epId], am = amOf(ep);
    // 새로 만든 자막이 있으면(저장한 작업이 그 전 자막 기준이면) 새 자막으로
    st.repaint = () => { track = true; paint(); };
    st.sync = () => { const e2 = (runnerData && runnerData.episodes || []).find(e => e.ep === epId); if (!e2) return; st.srcM = amOf(e2); ep.steps = e2.steps; ep.holds = e2.holds;
      if (st.edited && (st.rows || []).length && !subStaleEn(e2, st.rows)) { keep(true); msg.textContent = '자동 자막이 새로 만들어졌지만, 내가 고친 자막은 그대로 뒀어요. 새 자동 자막으로 바꾸려면 "자동 자막 불러오기"를 누르세요.'; return; }
      loadAi(); };
    const svOld = sv && (sv.srcM ? sv.srcM !== am : +am > (+sv.at || 0));   // 저장한 작업이 지금 자막 파일보다 옛것
    const none = !(st.rows || []).length && !st.cleared;   // 비어 있으면(내가 '모두 지우기' 한 게 아니면) 만들어 둔 자막으로 늘 채워요
    const cur = st.rows || (sv && sv.rows), stale = !!am && st.koTried !== am && subStaleEn(ep, cur); if (stale) st.koTried = am;   // 자막 파일마다 한 번만
    const prot = stale ? false : st.rows ? !!st.edited && !none : !!(sv && sv.edited && (sv.rows || []).length);   // 내가 고친 작업은 새 자동 자막이 와도 그대로
    if (am && !prot && (stale || (st.rows ? none && !(sv && sv.edited && (sv.rows || []).length) || st.srcM && st.srcM !== am : (!sv || !(sv.rows || []).length || svOld)))) { st.rows = st.rows || []; track = true; loadAi(); }
    else if (st.rows) { st.srcM = st.srcM || am; paint(); track = true; if (sv) savedTxt('✓ 저장됨 ' + hhmm(sv.at) + ' · 고치면 자동 저장'); }
    else if (sv && Array.isArray(sv.rows) && sv.rows.length) { st.rows = sv.rows.map(r => ({ ...r })); st.srcM = am; st.edited = !!sv.edited; st.renderedSig = sv.renderedSig || ''; paint(); track = true; savedTxt('✓ 저장됨 ' + hhmm(sv.at) + ' · 고치면 자동 저장'); msg.textContent = `저장해 둔 작업 ${st.rows.length}줄을 이어서 열었어요. 자동 자막으로 새로 시작하려면 "자동 자막 불러오기".`; }
    else { st.rows = []; st.srcM = am; loadAi().then(ok => { if (!ok) paint(); track = true; }); }
  }
  // 1차 컷 전/후: 컷 계획(편집/AI컷_진행.json)으로 "완성 시각 -> 원본 시각" 을 맞춰요
  function ytCutMap(ep) { const d = ytCutProg(ep, false); if (!d || !d.cuts) return null; let t = 0;
    return d.cuts.map(c => { const sp = Math.min(1, Math.max(0.1, +c.speed || 1)), dur = (c.b - c.a) / sp, o = [t, t + dur, c.a, sp]; t += dur; return o; }); }
  const baFollow = a => { const box = a.closest('.pl-ba'); if (!box) return; const b = box.querySelector('video[data-ba-role="b"]'); if (!b) return;
    const m = box.dataset.baMap, t = a.currentTime; let bt = t;
    if (m && m[0] === '[') { try { const cs = JSON.parse(m), c = cs.find(x => t >= x[0] && t < x[1]) || cs[cs.length - 1]; if (c) bt = c[2] + (Math.min(t, c[1]) - c[0]) * c[3]; } catch {} }
    else bt = t - (+m || 0);
    bt = Math.max(0, bt); if (Math.abs(b.currentTime - bt) > 0.25) b.currentTime = bt;
    b.playbackRate = 1; if (a.paused !== b.paused) { if (a.paused) b.pause(); else if (t >= (+m > 0 ? +m : 0)) b.play().catch(() => {}); } };
  for (const ev of ['play', 'pause', 'seeked', 'timeupdate']) document.addEventListener(ev, e => { const a = e.target; if (a && a.dataset && a.dataset.baRole === 'a') baFollow(a); }, true);
  // ===== 마지막 점검 =====
  const CK_GO = { cut: ['ai1', '컷 고치러 가기'], marks: ['ai4', '동그라미 고치러 가기'], subs: ['ai5', '자막 고치러 가기'], brand: ['ai8', '인트로·아웃트로 고치러 가기'], thumb: ['ai9', '썸네일 고치러 가기'] }, CKD = {};
  const ckDraft = ep => { const k = ep.ep + ':' + (ep.check && ep.check.at); return CKD[k] || (CKD[k] = {}); };
  const ckCanFix = x => !!((x.subs || []).length || x.title || x.thumb || x.intro || x.sound);
  const ckTime = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  function ckFixBody(ep) {   // 화면에 적힌 문구 그대로 보내요
    const D = ckDraft(ep), xs = (ep.check.items || []).filter(x => !x.ok && !x.skip && ckCanFix(x)), f = { ids: xs.map(x => x.id), subs: [] };
    for (const x of xs) { for (const q of x.subs || []) f.subs.push({ i: q.i, t: D['s' + q.i] ?? q.t }); if (x.title) f.title = { l1: D.l1 ?? x.title.l1, l2: D.l2 ?? x.title.l2 }; if (x.thumb) f.thumb = { top: D.top ?? x.thumb.top, bot: D.bot ?? x.thumb.bot }; if (x.intro) f.intro = { l1: D.i1 ?? x.intro.l1, l2: D.i2 ?? x.intro.l2 }; if (x.sound) f.sound = true; }
    return f;
  }
  document.addEventListener('input', e => { const t = e.target; if (!t.dataset || t.dataset.ck == null || !t.closest('#plRoot')) return; const ep = ytItem().ep; if (ep) ckDraft(ep)[t.dataset.ck] = t.value; });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#plRoot [data-ck-fix],#plRoot [data-ck-skip],#plRoot [data-ck-go],#plRoot [data-ck-seek]'); if (!b || b.disabled) return;
    const { it, steps } = evalSteps('youtube'), ep = it.ep; if (!ep) return;
    if (b.dataset.ckSeek != null) { const v = document.getElementById('plCkVid'); if (v) { v.currentTime = +b.dataset.ckSeek; v.pause(); v.scrollIntoView({ behavior: 'smooth', block: 'center' }); } return; }
    if (b.dataset.ckGo) { const to = (CK_GO[b.dataset.ckGo] || [])[0]; let k = steps.findIndex(x => x.id === to); if (k < 0 && to === 'ai5') k = steps.findIndex(x => x.id === 'ai3'); if (k >= 0) { go('youtube', k); showStep(); } return; }
    if (b.dataset.ckSkip) { b.disabled = true; runnerFetch('/check', { ep: ep.ep, id: b.dataset.ckSkip, skip: b.dataset.on !== '0' }).then(() => runnerRefresh()).then(() => repaint('youtube', true)).catch(err => { b.disabled = false; toast('저장하지 못했어요: ' + (err.message || err)); }); return; }
    const P = ytSubPending(ep.ep), f = ckFixBody(ep);
    if ((f.subs.length || f.title) && P && P.unrendered) { toast('자막 편집기에서 고친 자막이 아직 영상에 안 들어갔어요. 자막 단계에서 먼저 그린 뒤 다시 점검해 주세요.'); return; }
    b.disabled = true;
    runnerFetch('/run', { ep: ep.ep, step: 'aicheck', fix: f }).then(() => {
      if (f.subs.length || f.title) { delete SED[ep.ep]; if (db.ytSubEdits) delete db.ytSubEdits[ep.ep]; }   // 편집기는 새로 그린 자막을 다시 읽어요
      if (f.title) Object.assign(ytSubDraft(ep), { top1: f.title.l1, top2: f.title.l2 });
      if (f.thumb) Object.assign(ytThumbDraft(ep), f.thumb);
      if (f.intro) Object.assign(ytBrandDraft(ep), { i1: f.intro.l1, i2: f.intro.l2 });
      persist(); toast('고치고 있어요. 끝나면 고친 항목만 다시 봐요.'); return runnerRefresh();
    }).then(() => repaint('youtube', true)).catch(err => { b.disabled = false; toast('고치지 못했어요: ' + (err.message || err)); });
  });
  function ytAiCards(it, ep, off) {
    const names = ['가안 (장면 고르기)', '1차 컷 (영상 종류)', '스타일 선택', '스타일 입히기', '동그라미 고치기', '자막·대본·목소리', '사진·밈·효과음', '최종 효과', '인트로·아웃트로', '썸네일', '업로드 (제목·설명란)'];
    const chId = ep?.channel === 'yt-asia' ? 'yt-asia' : it.idea ? ytCh(it.idea) : ytTab(), sport = chId === 'yt-wrestling' || chId === 'yt-wrestling-kr' || chId === 'yt-asia', myLook = AI_CH[chId] || 'yt-mat';
    const st = id => (ep && (ep.steps || []).find(x => x.id === id)) || { status: 'todo', outputs: [] }, ok = id => st(id).status === 'done' || (id === 'aistyle' && !!ep?.lookBusy);   // 제목판 디자인만 바꾸는 중(api 168)에는 끝난 단계로 봐요: 고르는 칸이 사라지지 않게
    const out = (id, p) => (st(id).outputs || []).find(o => o.path === p && o.exists);
    const old = !!ep && !(ep.steps || []).some(x => x.id === 'aicut');
    const oldMsg = '<p class="pl-error" role="alert"><b>맥의 실행기를 업데이트해야 AI 편집을 쓸 수 있어요.</b> 저장소를 <code>git pull</code> 한 뒤 <code>runner/설치·업데이트.command</code> 를 더블클릭하세요.</p>';
    const runIn = ids => !!(ep && ep.running && ids.includes(ep.running));
    const busyElse = ids => !!(ep && ep.running && !ids.includes(ep.running));
    const errOf = ids => { const f = ids.map(st).find(x => x.status === 'failed'); return f && f.error ? `<p class="pl-error"><b>${esc(f.name)}</b> · ${esc(runnerFriendly(f.error))}</p>` : ''; };
    const logs = ids => `<div class="pl-logs">${ids.map(id => `<button type="button" class="pl-link" data-pl-log="${id}" aria-expanded="${T.logOpen === id}">${esc(st(id).name || id)} 로그${T.logOpen === id ? ' 닫기' : ''}</button>`).join('')}</div>${ids.includes(T.logOpen) ? '<pre class="pl-log" id="plLog">불러오는 중…</pre>' : ''}`;
    const vid = (id, p, label) => { const o = out(id, p); return o ? ytVideoBox('plAi' + id, ep, o, label) : ''; };
    // 전/후 나란히: 뒤(after) 영상을 틀면 앞(before) 영상이 같은 순간으로 따라가요. map: 'cut'(원본 구간으로) / 숫자(시간 차이)
    // 단계마다 결과 영상 내려받기
    const getf = (id, list) => { const fs = list.map(([p, l]) => [out(id, p), l]).filter(x => x[0]); return fs.length ? `<p class="pl-files" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="small">내려받기:</span>${fs.map(([o, l]) => `<a class="btn ghost ya-file" href="${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(o.path)}&dl=1">⬇ ${esc(l)}</a>`).join('')}</p>` : ''; };
    const ba = (bId, bP, aId, aP, labB, labA, map = 0) => { const ob = bId === 'src' ? (st('download').outputs || []).find(o => o.exists) : out(bId, bP), oa = out(aId, aP);
      if (!oa) return ''; if (!ob) return vid(aId, aP, labA);
      const cuts = map === 'cut' ? ytCutMap(ep) : null;
      return `<div class="pl-ba" data-ba="${esc(aId)}" data-ba-map="${cuts ? esc(JSON.stringify(cuts)) : map}" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0">
        <figure class="pl-vid" style="margin:0"><video id="plBAb_${aId}" data-ba-role="b" muted playsinline preload="metadata" src="${esc(ytSrc(ep, ob.path, ob.mtime))}" style="width:100%;background:#000;border-radius:8px"></video><figcaption class="small"><b>전</b> · ${esc(labB)}</figcaption></figure>
        <figure class="pl-vid" style="margin:0"><video id="plBAa_${aId}" data-ba-role="a" controls playsinline preload="metadata" src="${esc(ytSrc(ep, oa.path, oa.mtime))}" style="width:100%;background:#000;border-radius:8px"></video><figcaption class="small"><b>후</b> · ${esc(labA)} · <a class="pl-link" href="${esc(ytSrc(ep, oa.path, oa.mtime))}" target="_blank" rel="noopener noreferrer">새 창 ↗</a></figcaption></figure>
        <p class="small" style="grid-column:1/-1;margin:0">오른쪽(후)을 재생·이동하면 왼쪽(전)이 같은 순간을 따라가요. 무엇이 바뀌었는지 나란히 보세요.</p></div>`; };
    const runLine = ids => () => { if (!runIn(ids)) return ''; const pct = Number.isFinite(ep.progress) ? ep.progress : null, ai = window.runnerAiText && runnerAiText(ep);
      return `<b>${pct != null ? pct + '%' : '실행 중…'}</b> · ${esc(st(ep.running).name || ep.running)}${ai ? ` · <b>${esc(ai.line)}</b>.${ai.moved ? ' ' + esc(ai.moved) : ''}` : ' 하는 중.'} AI가 영상을 보는 단계는 몇 분 걸려요 (%는 지난번 걸린 시간으로 어림). 끝나면 자동으로 바뀌어요.${pct != null ? `<div style="height:8px;border-radius:99px;background:var(--line);margin-top:6px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--accent,#ff5b5b);transition:width .6s"></div></div>` : ''}`; };
    const stopOr = (ids, attrs) => () => runIn(ids) ? 'data-ya-act="stop"' : attrs;
    const card = (i, o) => ({ id: 'ai' + i, name: names[i], title: names[i], run: () => {}, ...o });
    const CUT = ['research', 'download', 'aicut'], cutDone = ok('aicut'), lookOk = !!ep && aiLookOk(ep.look);
    // 영상 종류 (레슬링만): 1차 컷을 만들기 전에 고르고, 1차 컷·자막·라벨이 그 틀로 짜여요
    const VT = [
      { id: 'highlight', name: '하이라이트 중심', desc: '결정적 기술 하나 · 원속도 → 단계별 슬로우 → 원속도 (지금까지 만든 것)' },
      { id: 'analysis', name: '분석 중심', desc: '기술 하나를 해부 · 준비 자세 → 3~4단계 슬로우 + 왜 되는지 설명', ref: 'https://www.youtube.com/@officialfightlab/shorts' },
      { id: 'top5', name: 'TOP 5', desc: '기술·선수 3~5개를 5위부터 1위까지 한 컷씩 차례로 나열 (다른 장면 안 섞음) · 순위마다 "N위" 카드 → 순위 배지 + 선수 이름·기술 이름, 순위별 색', ref: 'https://www.youtube.com/watch?v=RXWe8W8Mq5Q' },
      { id: 'info', name: '간단한 정보', desc: '팁·실수·규칙 하나만 · 질문 → 이유 → 답 · 15~30초', ref: 'https://www.youtube.com/shorts/WHy8SK2vi3s' },
      { id: 'profile', name: '인물 소개 + 경기 영상', desc: '한 사람을 소개하고 바로 그 사람 경기로 · 센 장면 → 누구인지 5~12초 → 경기 장면 → 마무리 · 소개 영상과 경기 영상 링크를 같이 넣으면 하나로 합쳐요', need: 172 },
    ].filter(v => !v.need || runnerApi >= v.need);
    const vpick = (it.idea && ytPipe.vtypeIdea === it.idea.id && ytPipe.vtype) || (ep && ep.vtype) || 'highlight';
    // 내가 원하는 영상 (기획 메모): 적으면 가안·1차 컷에서 AI가 장르 규칙보다 먼저 따라요. 주제(idea)마다 저장
    const briefOk = runnerApi >= 66, BR_PH = '예) 첫 장면은 2:10 싱글렉 성공. 같은 기술을 원속도→슬로우 2단계→원속도로 3번. 중간에 코치 리액션 넣고, 마지막은 관중 환호로 끝. 30초 안쪽. 개그 말고 진지하게.';
    const briefBox = () => it.idea ? `<div class="pl-brief"><label for="plBrief"><b>내가 원하는 영상</b> <span class="small">— 적으면 AI가 이걸 제일 먼저 따라요 (장면·순서·길이·분위기). 비우면 아래 종류대로 알아서 짜요.</span></label>
      <textarea id="plBrief" class="pl-input" data-ya-brief rows="4" maxlength="1500" placeholder="${esc(BR_PH)}" ${briefOk ? '' : 'disabled'}>${esc(it.idea.ytBrief || '')}</textarea>${briefOk ? (ep && ep.brief && ep.brief !== (it.idea.ytBrief || '').trim() ? '<p class="small">기획을 바꿨어요. 다시 자르면 새 기획으로 짜요.</p>' : '') : '<p class="small">맥 실행기를 업데이트하면 쓸 수 있어요.</p>'}</div>` : '';
    const vtChips = (tip = '고른 종류로 1차 컷을 짜요. 바꾸면 "AI 가 다시 자르기"로 다시 짜요.') => sport ? `<p class="small"><b>어떤 영상을 원하세요?</b> ${tip}</p><div class="pl-looks" role="radiogroup" aria-label="영상 종류">${VT.map(v => `<button type="button" role="radio" aria-checked="${vpick === v.id}" class="pl-topic ${vpick === v.id ? 'on' : ''}" data-ya-vtype="${v.id}"><span class="pl-lk-txt"><b>${esc(v.name)}</b><span class="small">${esc(v.desc)}</span></span></button>`).join('')}</div><p class="small">레퍼런스: ${VT.filter(v => v.ref).map(v => `<a href="${esc(v.ref)}" target="_blank" rel="noopener">${esc(v.name)}</a>`).join(' · ')}</p>` : '';
    // 쇼츠 길이: 1차 컷의 출력 길이 목표 (0 = 영상 종류에 맞게 알아서)
    const tpick = it.idea && ytPipe.targetIdea === it.idea.id && ytPipe.target != null ? ytPipe.target : (ep && ep.target) || 0;
    const lenChips = () => runnerApi >= 29 ? `<p class="small" style="margin-top:12px"><b>쇼츠 길이</b> · 1차 컷을 이 길이에 맞춰 잘라요. 바꾸면 "AI 가 다시 자르기"로 다시 잘라요.</p><div class="pl-chips" role="radiogroup" aria-label="쇼츠 길이">${[[0, '알아서'], [15, '15초'], [30, '30초'], [45, '45초'], [60, '1분'], [70, '1분 10초'], [90, '1분 30초'], [120, '2분']].map(([v, l]) => `<button type="button" role="radio" aria-checked="${tpick === v}" class="pl-chip ${tpick === v ? 'on' : ''}" data-ya-target="${v}">${l}</button>`).join('')}</div>` : '';
    // ⓪ 가안: 1차 컷을 그리기 전에 AI가 원본(여러 개면 합본)을 보고 가안 2~3개를 짜요 → 하나 골라 장면을 빼고 → 그 가안으로 1차 컷 (건너뛰어도 돼요)
    const DR = ['research', 'download', 'aidraft'], drDone = ok('aidraft'), drOk = runnerApi >= 65;
    const cDr = card(0, {
      need: () => !it.idea ? '*' : '',
      desc: !it.idea ? '앞 단계를 끝내면 열려요.' : !drOk ? '실행기를 업데이트하면 가안을 먼저 볼 수 있어요. 지금은 바로 1차 컷 단계로 가세요.' : drDone ? '가안 하나를 고르고, 빼고 싶은 장면은 "빼기"를 누른 뒤 "이 가안으로 1차 컷 만들기"를 누르세요. 장면을 누르면 그 구간이 재생돼요.' : `1차 컷을 그리기 전에 AI가 원본${(it.idea.sources || '').split(/\n/).filter(Boolean).length > 1 ? ' 여러 개를 한 영상으로 이어 붙여' : '을'} 보고 서로 다른 가안 2~3개를 짜요 (몇 분). 고른 가안으로 1차 컷을 만들어요. 건너뛰려면 다음 단계에서 바로 "1차 컷 만들기".`,
      btn: () => runIn(DR) ? '실행 멈춤' : drDone ? '가안 다시 짜기' : '가안 만들기',
      attrs: stopOr(DR, `data-ya-act="aidraft"${drDone ? ' data-ya-confirm="가안을 새로 짜요. 지금 가안은 사라져요. 계속할까요?"' : ''}`),
      cls: runIn(DR) ? 'danger' : '',
      hideBtn: () => !drOk,
      disabled: () => !it.idea || off || runnerOnline === null || old || busyElse(DR),
      isDone: () => drDone || cutDone,
      statusLine: runLine(DR),
      result: () => ep ? errOf(DR) + (runnerApi >= 19 && runIn(DR) ? ytStepLive(ep, 'aidraft', true) : '') : '',
      body: () => (drOk && !drDone && !cutDone ? briefBox() : '') + (drOk && it.idea && !cutDone ? vtChips('가안도 1차 컷도 고른 종류로 짜요.' + (drDone ? ' 바꿨으면 "가안 다시 짜기"를 누르세요.' : '')) : '') + (ep && drDone ? `<div data-keep-id="dr-${esc(ep.ep)}" id="plDraft" data-ep="${esc(ep.ep)}"></div>` : ''),
    });
    const c1 = card(1, {
      need: () => !it.idea ? '*' : '',
      desc: !it.idea ? '앞 단계를 끝내면 열려요.' : (sport ? `먼저 어떤 영상을 원하는지 고르세요. AI가 영상을 처음부터 끝까지 보고 그 종류(지금: ${(VT.find(v => v.id === vpick) || VT[0]).name})로 1차 컷을 만들어요. 인트로는 제일 충격적인 순간부터, 아웃트로는 다시 보고 싶게 잘라요.` : 'AI가 영상과 영어 자막을 처음부터 끝까지 보고 가장 센 발언을 골라 1차 컷을 만들어요. 인트로는 가장 센 한 마디부터, 문장 중간에서 끊지 않고, 아웃트로는 결론 한 마디나 반박 직전에서 끊어요.'),
      btn: () => runIn(CUT) ? '실행 멈춤' : cutDone ? 'AI 가 다시 자르기' : '1차 컷 만들기',
      attrs: stopOr(CUT, `data-ya-act="aicut"${cutDone ? ' data-ya-confirm="1차 컷을 다시 만들어요. 스타일·자막도 다시 해야 해요. 계속할까요?"' : ''}`),
      cls: runIn(CUT) ? 'danger' : '',
      disabled: () => !it.idea || off || runnerOnline === null || old || busyElse(CUT),
      isDone: () => cutDone,
      statusLine: runLine(CUT),
      result: () => ep ? errOf(CUT) + (runnerApi >= 18 && (runIn(CUT) || cutDone) ? ytCutLive(ep, runIn(CUT)) : '') + (cutDone && ep.brief ? (ep.briefGap ? `<p class="pl-error" role="note"><b>기획에서 못 한 것:</b> ${esc(ep.briefGap)}</p>` : '<p class="small">✓ 적어 둔 기획을 전부 반영했다고 해요. 영상으로 확인해 보세요.</p>') : '') + (cutDone ? `<p><b>1차 컷이 나왔어요.</b> 인트로·아웃트로가 후크인지 보고, 아니면 "AI 가 다시 자르기"를 누르세요.${runnerApi >= 110 ? ' 화면 위치·확대·길이는 아래 "장면 직접 고르기"에서 내가 정할 수 있어요.' : ''}</p>` + (runnerApi >= 110 ? `<div data-keep-id="ce-${esc(ep.ep)}" id="plCutEd" data-ep="${esc(ep.ep)}"></div>` : '') + ba('src', '', 'aicut', '편집/AI1차컷.mp4', '원본 (같은 순간)', '1차 컷', 'cut') + getf('aicut', [['편집/AI1차컷.mp4', '1차 컷 영상']]) : '') + logs(CUT) : '',
      body: () => (off ? '<p class="pl-error" role="alert"><b>실행기가 꺼져 있어요.</b></p>' : old ? oldMsg : '') + (it.idea ? briefBox() + vtChips() + lenChips() : ''),
    });
    const refWait = id => runnerApi >= 17 && (RA.st[id.slice(4)] || {}).status !== 'done';
    const refLooks = ytRefLooks(chId), choices = [myLook, ...(sport ? YT_AI_LOOKS.filter(l => !l.hidden && (l.id !== 'yt-xray' || chId === 'yt-asia') && l.id !== myLook).map(l => l.id) : []), ...refLooks.map(r => r.id)];
    const picked = it.idea && ytPipe.lookIdea === it.idea.id && choices.includes(ytPipe.look) ? ytPipe.look : '';
    const pick = picked || (lookOk && choices.includes(ep.look) ? ep.look : myLook), same = lookOk && ep.look === pick;
    // 스타일 카드 한 판 (기본 스타일 + 레퍼런스 쇼츠). 기본 스타일의 슬로우·조회수는 참고 쇼츠 기준, 레퍼런스는 실행기 분석(/ref/status slow·views, api 68)
    // 기본 틀 = MAT STORY 브랜드 틀 (남의 쇼츠 조회수·원본 링크는 붙이지 않아요). 레퍼런스는 실행기 분석(/ref/status slow·views, api 68)
    const fmtV = v => v >= 1e8 ? (v / 1e8).toFixed(1).replace(/\.0$/, '') + '억' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString() + '만' : Number(v).toLocaleString();
    const baseVids = [];
    const lookItems = () => [
      ...choices.filter(id => !isRef(id)).map(id => { const l = YT_AI_LOOKS.find(x => x.id === id) || ytLooks().find(x => x.id === id) || { name: id, desc: '' };
        const enSteps=id==='yt-tech-focus' && chId==='yt-asia';
        return { id, base: true, name: enSteps?'4-Step Breakdown':l.name, desc: enSteps?'Freeze on entry · athletes in color · dark background · four steps':String(l.desc || '').replace(/\s*·\s*참고:.*$/, ''), views: 0, slow: sport ? !!l.slow : null, href: '' }; }),
      ...refLooks.map(r => { const s = RA.st[r.vid] || {}, mine = ep && ep.look === r.id && ep.refStyle, done = s.status === 'done';
        return { id: r.id, ref: r, s, featured: r.featured, name: mine ? ep.refStyle.name : done && s.name ? s.name : r.title ? r.title.slice(0, 40) : '레퍼런스 쇼츠', views: +s.views || 0, slow: done && typeof s.slow === 'boolean' ? s.slow : null, base: s.base || '',
          desc: mine ? ep.refStyle.desc : done ? s.desc : s.status === 'running' ? '분석 중… ' + (s.stage || '') : s.status === 'queued' ? '분석 차례를 기다려요' : s.status === 'failed' ? '분석 실패: ' + s.error : r.from + ' · 아직 분석 전' }; })];
    const lkBadges = x => `<span class="pl-lk-b">${x.featured ? `<i style="background:#ffe600;color:#111;font-weight:800">${esc(x.featured)}</i>` : ''}${x.views ? `<i>▶ ${fmtV(x.views)}회</i>` : ''}${x.slow === true ? '<i>🐢 슬로우</i>' : x.slow === false ? '<i>⚡ 원속도</i>' : ''}${x.when ? `<i style="background:var(--pc);color:#111;font-weight:800">${esc(x.when)}</i>` : ''}${x.ref ? '<i>레퍼런스</i>' : x.id === myLook && choices.length > 1 && !x.when ? '<i>기본</i>' : ''}${x.base && x.base !== 'yt-mat' && AI_LOOKS.includes(x.base) ? `<i>틀: ${esc(aiLookName(x.base))}</i>` : ''}</span>`;
    const lookCard = x => {
      const on = pick === x.id;
      if (!x.ref) return `<button type="button" role="radio" aria-checked="${on}" class="pl-topic ${on ? 'on' : ''}"${choices.length > 1 ? ` data-ya-lookpick="${esc(x.id)}"` : ''}>${sport ? (x.id==='yt-tech-focus' && chId!=='yt-asia' ? ytLookMockMk(x.id).replace('STEP 1','1단계').replace('GET LOW','자세를 낮춰') : ytLookMockMk(x.id)) : ytLookMock(x.id)}<span class="pl-lk-txt"><b>${esc(x.name)}</b>${lkBadges(x)}<span class="small">${esc(x.desc)}</span>${x.href ? `<a class="small" href="${esc(x.href)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">참고 쇼츠 ↗</a>` : ''}</span></button>`;
      const r = x.ref, s = x.s;
      return `<div style="display:grid;gap:4px"><button type="button" role="radio" aria-checked="${on}" class="pl-topic ${on ? 'on' : ''}" data-ya-lookpick="${esc(r.id)}"><span class="lm" aria-hidden="true"><img src="https://i.ytimg.com/vi/${esc(r.vid)}/oar2.jpg" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">${sport ? ytMarkSvg('ref') : ''}</span><span class="pl-lk-txt"><b>${esc(x.name)}</b>${lkBadges(x)}<span class="small">${esc(x.desc)}</span></span></button><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><a class="small" href="https://www.youtube.com/shorts/${esc(r.vid)}" target="_blank" rel="noopener">쇼츠 보기 ↗</a>${runnerApi >= 17 ? (s.status === 'done' ? `<button type="button" class="pl-link" data-ya-refopen="${esc(r.vid)}">${RA.open === r.vid ? '분석 닫기' : '분석 보기'}</button><button type="button" class="pl-link" data-ya-refan="${esc(r.vid)}" data-ya-confirm="이 레퍼런스를 다시 분석할까요? (2~5분)">다시 분석</button>` : s.status === 'running' || s.status === 'queued' ? '' : `<button type="button" class="pl-link" data-ya-refan="${esc(r.vid)}">${s.status === 'failed' ? '다시 분석' : '분석하기'}</button>`) : ''}</div></div>`;
    };
    const c2 = card(2, {
      need: () => !cutDone ? 'ai1' : '',
      peek: sport || refLooks.length > 0,   // 레슬링: 1차 컷 전에도 눌러서 스타일을 미리 볼 수 있어요
      desc: sport || (refLooks.length && !cutDone) ? (cutDone ? '이 쇼츠에 입힐 편집 스타일을 고르세요. 바꾸면 스타일 입히기부터 다시 해요 (1차 컷은 그대로).' : '미리 골라 두세요. 1차 컷이 끝나면 "이 스타일로 정하기"가 열려요.') : !cutDone ? '1차 컷이 끝나면 열려요.' : (refLooks.length ? '이 쇼츠에 입힐 편집 스타일을 고르세요. 기본 스타일 또는 레퍼런스 탭의 쇼츠 중에서 골라요 (말투·사실 규칙은 채널 그대로).' : '이 쇼츠에 입힐 편집 스타일을 고르세요. 레퍼런스 탭에 쇼츠를 넣으면 여기서 고를 수 있어요.'),
      btn: same ? '이 스타일로 정했어요' : lookOk ? '이 스타일로 바꾸기' : '이 스타일로 정하기',
      attrs: () => `data-ya-act="look" data-ya-look="${esc(pick)}"${lookOk && !same && ok('aistyle') ? ' data-ya-confirm="스타일을 바꾸면 스타일 입히기·자막·인트로·아웃트로를 다시 해야 해요. 1차 컷은 그대로예요. 계속할까요?"' : ''}`,
      disabled: () => off || !cutDone || same || (pick==='yt-tech-focus' && runnerApi<138) || (pick==='yt-xray' && runnerApi<136) || !!ep.running || (isRef(pick) && refWait(pick)),
      isDone: () => cutDone && lookOk,
      result: () => lookOk ? `<b>${esc(isRef(ep.look) && ep.refStyle ? ep.refStyle.name + ' (레퍼런스)' : ep.look === 'yt-tech-focus' && ep.channel === 'yt-asia' ? '4-Step Breakdown' : aiLookName(ep.look))}</b>로 정했어요.${isRef(ep.look) && !ep.refStyle ? ' <span class="small">스타일 입히기 때 이 쇼츠를 받아 보고 스타일을 정해요.</span>' : ''}${choices.length > 1 ? ' <span class="small">다른 스타일을 고르면 바꿀 수 있어요.</span>' : ''}` : '',
      body: () => {
        if (!(cutDone || ((sport || refLooks.length) && it.idea))) return '';
        if (refLooks.length || sport) refPoll(chId, [...refLooks.map(r => r.vid), ...(sport ? baseVids : [])]);   // 기본 스타일 참고 쇼츠도 조회수만 받아요
        const all = lookItems();
        const tail = (RA.open && refLooks.some(r => r.vid === RA.open) ? refPanel(RA.open, chId, pick) : '') + (isRef(pick) && !same && refWait(pick) ? '<p class="pl-error" role="alert">이 레퍼런스는 아직 분석 전이에요. <b>분석하기</b>로 편집·강조·이펙트·이목 장치를 먼저 확인한 뒤 정하세요.</p>' : '');
        if (!sport) return `<div class="pl-looks" role="radiogroup" aria-label="편집 스타일">${all.map(lookCard).join('')}</div>${refLooks.length ? '' : '<p class="small">레퍼런스 탭에 쇼츠를 넣으면 여기서 같이 고를 수 있어요.</p>'}` + tail;
        // 순서: 추천 3개 → (접힌) 쓰임새별 나머지 → 미리보기 → 세부 설정. 한 스타일은 한 번만 나와요
        const recIds = [...new Set([...(LOOK_REC(myLook).includes(myLook) ? [] : [myLook]), ...LOOK_REC(myLook)])].slice(0, 3);
        const base = all.filter(x => x.base === true).map(x => { const need = (YT_AI_LOOKS.find(l => l.id === x.id) || {}).api; return need && runnerApi < need ? { ...x, desc: x.desc + ` · 맥 실행기를 업데이트해야 그려져요 (api ${need})` } : x; });
        const rec = recIds.map(id => base.find(x => x.id === id)).filter(Boolean).map(x => ({ ...x, when: LOOK_WHEN[x.id] })), others = base.filter(x => !recIds.includes(x.id));
        const olds = others.filter(x => /-c$/.test(x.id)), news = others.filter(x => !/-c$/.test(x.id)), used = new Set(LOOK_USE.flatMap(u => u[1]));
        const refs = all.filter(x => x.base !== true && !x.featured).sort((a, b) => b.views - a.views), picks = all.filter(x => x.featured);
        const slowBox = () => { if (!ep || runnerApi < 80) return ''; const v = ep.slow || 'auto', dis = ep.running ? ' disabled' : '';
          const ch = (k, l) => `<button type="button" class="pl-chip ${v === k ? 'on' : ''}" data-ya-slow="${k}" aria-pressed="${v === k}" title="누르면 바로 1차 컷을 다시 그려요 (Claude 없이 1~2분). 그다음 스타일 입히기를 다시 해 주세요."${dis}>${l}</button>`;
          return `<div role="group" aria-label="슬로우모션" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 12px"><b style="margin-right:4px">슬로우</b>${ch('auto', '그대로')}${ch('on', '🐢 넣기')}${ch('off', '⚡ 빼기')}</div>`; };
        // 📱 화면 틀 (실행기 api 112): 제목 띠 + 꽉 찬 영상 (레퍼런스 쇼츠) ↔ 예전 가운데 칸. 새로 스타일을 입히면 띠가 기본 (해외 쇼츠 캡션·노트·랭킹은 자체 틀이라 숨김)
        const bandBox = () => { if (!ep || runnerApi < 112 || ['yt-tech-focus','yt-xray','yt-asia', 'yt-neon', 'yt-why', 'yt-post', 'yt-post-c', 'yt-top5', 'yt-top5-c'].includes(pick)) return ''; const on = ep.band === true || (ep.band == null && !ok('aistyle') && pick !== 'yt-beast'), dis = ep.running ? ' disabled' : '';
          const ch = (k, l) => `<button type="button" class="pl-chip ${on === k ? 'on' : ''}" data-ya-band="${k ? 1 : 0}" aria-pressed="${on === k}"${dis}>${l}</button>`;
          const mock = b => `<span aria-hidden="true" style="display:inline-block;width:27px;height:48px;border-radius:4px;background:#000;border:1px solid var(--line);position:relative;overflow:hidden;vertical-align:middle;margin-right:6px"><i style="position:absolute;left:0;right:0;top:${b ? '17%' : '24%'};bottom:${b ? 0 : '25%'};background:linear-gradient(160deg,#5b7da0,#2b3a48)"></i><i style="position:absolute;left:18%;right:18%;top:${b ? '5%' : '10%'};height:3px;background:#fff"></i><i style="position:absolute;left:22%;right:22%;top:${b ? '11%' : '16%'};height:3px;background:#ffe600"></i></span>`;
          return `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 12px"><b>📱 화면 틀</b> <span class="small">핸드폰 화면 기준. 제목 띠는 위 검은 칸을 제목 두 줄 자리만 남기고 그 아래를 전부 영상으로 채워요.${ok('aistyle') ? ' 바꾸면 Claude 없이 바로 다시 그려요 (1~2분).' : ''}</span>
            <div role="group" aria-label="화면 틀" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center">${ch(true, mock(true) + '제목 띠 + 꽉 찬 영상')}${ch(false, mock(false) + '가운데 칸 (예전)')}</div></div>`; };
        // 📐 Asia 분석 노트 요소 넣기/빼기 (실행기 api 129): 칩을 누를 때마다 저장, 스타일을 입혔으면 Claude 없이 다시 그려요
        const asiaBox = () => { if (!ep || runnerApi < 129 || pick !== 'yt-asia' || !ep.asiaParts) return ''; const off = new Set(ep.asiaOff || []), dis = ep.running ? ' disabled' : '';
          const chips = Object.entries(ep.asiaParts).map(([k, l]) => `<button type="button" class="pl-chip ${off.has(k) ? '' : 'on'}" data-ya-asiapart="${esc(k)}" aria-pressed="${!off.has(k)}"${dis}>${off.has(k) ? '＋ ' : '✓ '}${esc(l)}</button>`).join('');
          return `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 12px"><b>⬜ 해외 쇼츠 캡션 요소</b> <span class="small">✓ 는 넣기, ＋ 는 빠진 것. 누르면 넣기/빼기가 바뀌어요.</span>
            <div role="group" aria-label="분석 노트 요소" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${chips}</div></div>`; };
        const grid = (label, list) => `<div class="pl-looks" role="radiogroup" aria-label="${esc(label)}">${list.map(lookCard).join('')}</div>`;
        const grp = (title, sub, list) => list.length ? `<h4 class="pl-lk-g">${title}${sub ? ` <span class="small">${sub}</span>` : ''}</h4>${grid(title, list)}` : '';
        const moreList = [...others, ...picks, ...refs], moreOpen = RA.more || moreList.some(x => x.id === pick);
        const more = moreList.length ? `<details class="pl-peek" data-ya-lookmore${moreOpen ? ' open' : ''} style="margin-top:12px"><summary>다른 스타일 ${moreList.length}개</summary>`
          + LOOK_USE.map(([t, ids]) => grp(t, '', [...ids.map(id => news.find(x => x.id === id)).filter(Boolean), ...(t.startsWith('💬') ? picks : [])])).join('')
          + grp('그 밖', '', news.filter(x => !used.has(x.id))) + grp('레퍼런스 쇼츠', '조회수 순 · 구조만 따르고 겉은 내 틀', refs) + grp('📼 예전 틀', '', olds) + '</details>' : '';
        const setBox = bandBox() + slowBox() + asiaBox();
        return grp('추천', '쓰임새를 보고 고르세요. 고민되면 "어떤 영상이든"이요.', rec).replace('class="pl-looks"', 'class="pl-looks pl-looks-rec"') + more
          + ytMarkPv(pick, refLooks)
          + (setBox ? `<h4 class="pl-lk-g">세부 설정 <span class="small">안 바꿔도 돼요</span></h4>${setBox}` : '')
          + `<p class="small" style="margin-top:10px">레퍼런스를 고르면 스타일 입히기 때 AI가 그 쇼츠를 받아 보고 컷 리듬·후크·자막 방식(구조)만 따라요. 색·글꼴·틀은 가장 가까운 MAT STORY 틀 그대로예요. <a href="#ytRefs">레퍼런스 더 넣기</a></p>` + tail;
      },
    });
    const talk = !!ep && ytIsTalk(ep), talkSubs = ok('aisubs') || ok('aibrand');
    const ST = talk ? ['aistyle', 'aisubs'] : ['aistyle'], styDone = ok('aistyle');
    // 스타일 카드만 고르고 "이 스타일로 바꾸기"를 안 눌러도, 입히기를 누르면 고른 스타일부터 저장하고 입혀요 (전엔 예전 스타일로 다시 입혀졌어요)
    const pend = ytPendLook(ep, it.idea), epS = ytEpPick(ep, it.idea), pendWait = !!pend && isRef(pend) && refWait(pend), pendName = pend ? ((refInfo(epS) || {}).name || aiLookName(pend)) : '';
    // 💬 수다 리액션은 쌓이는 자막이 곧 스타일이라, 스타일을 입히면 자막까지 이어서 넣고, 따로 있는 자막 단계는 건너뛰어요
    // 다른 스타일도 AI가 자막 초안을 먼저 써 두고 자막 단계에서 고쳐요 (12/30 Daniel: "1차적으로 AI가 먼저 자막 만들어주고 내가 수정"). 내가 고친 자막이 있거나 하단 자막을 끄거나 건너뛰었으면 안 써요
    const autoDraft = !talk && !!ep && ep.channel !== 'yt-asia' && !ytSubDraft(ep).nobottom && !(db.ytSubSkip || {})[ep.ep] && (!!pend || !ytSubPending(ep.ep)), autoSub = talk || autoDraft;
    const TI = ytTitleDraft(ep), FR0 = (ep && ep.aiFrame) || {}, tiOk = runnerApi >= 40;
    const c3 = card(3, {
      need: () => !cutDone ? 'ai1' : !lookOk && !pend ? 'ai2' : '',
      body: () => (lookOk || pend) && cutDone ? `${pend ? `<p class="pl-error" role="status" data-pl-pend><b>고른 스타일: ${esc(pendName)}</b> · ${pendWait ? '아직 분석 전이에요. 스타일 선택 단계에서 <b>분석하기</b>를 먼저 눌러 주세요.' : `아직 영상에는 안 입혔어요. 아래 <b>${styDone ? '이 스타일로 다시 입히기' : '이 스타일로 입히기'}</b>를 누르면 이 스타일로 바뀌어요.${ok('aisubs') || ok('aibrand') ? ' 자막·인트로·아웃트로는 다시 만들어야 해요.' : ''}`}</p>` : ''}${xrPanel(ep,out('aicut','편집/AI1차컷.mp4'))}<div class="pl-ya-form"><b>위 고정 제목 직접 쓰기</b> <span class="small">${tiOk ? '(영상 내내 위에 떠 있는 두 줄 · 비우면 AI가 써요 · [[단어]] 는 강조색)' : '(맥 실행기를 업데이트하면 쓸 수 있어요)'}</span>
        <label>첫째 줄 <span class="small">(노랑)</span><input class="pl-input" id="plTiL1" data-pl-ti="l1" maxlength="30" ${tiOk ? '' : 'disabled'} placeholder="${esc(FR0.l1 || '예: 키르기스 거한 슈플렉스')}" value="${esc(TI.l1)}"></label>
        <label>둘째 줄 <span class="small">(빨강)</span><input class="pl-input" id="plTiL2" data-pl-ti="l2" maxlength="30" ${tiOk ? '' : 'disabled'} placeholder="${esc(FR0.l2 || '예: 누구 붙어도 이기나 ㄷㄷ')}" value="${esc(TI.l2)}"></label>
        ${tiOk && styDone && !pend ? '<p style="margin:2px 0 0"><button type="button" class="btn" data-pl-retitle ' + (runnerBlk(ep) ? 'disabled' : '') + '>제목만 바꿔 다시 그리기</button> <span class="small">조사·라벨은 그대로, Claude 없이 바로 ' + (talk ? '(자막은 그대로예요)' : '(자막·인트로는 다시 만들어야 해요)') + '</span></p>' : ''}</div>${talk ? memoBox('aisubs', '자막') : ''}${isTop5(epS) ? ytTopForm(ep, styDone, runIn(ST) || busyElse(ST)) : ''}${ep ? `<div data-keep-id="stpv-${esc(ep.ep)}" id="plStPrev" data-ep="${esc(ep.ep)}"></div>` : ''}` : '',
      desc: !lookOk && !pend ? '스타일을 고르면 열려요.' : (sport ? 'AI가 경기·선수·기록을 조사하고(A·B 등급 사실만), 위 2줄 제목(인트로 후크)·점수 팝업·기술 동그라미를 정해서 고른 스타일로 입혀요.' + (talk ? ' 이 스타일은 자막까지 한 번에 넣어요. 글은 다음 자막 단계에서 고쳐요.' : autoDraft ? ' 이어서 AI가 자막 초안도 써 둬요. 글은 자막 단계에서 줄마다 고치면 돼요.' : '') : 'AI가 화자·발언·배경을 조사하고(A·B 등급 사실만), 위 2줄 제목(인트로 후크)·화자 라벨을 정해서 고른 스타일로 입혀요.'),
      btn: () => runIn(ST) ? '실행 멈춤' : (pend ? (styDone ? '이 스타일로 다시 입히기' : '이 스타일로 입히기') : styDone ? '다시 입히기' : '스타일 입히기') + (talk ? ' + 자막 넣기' : autoDraft ? ' + AI 자막 초안' : ''),
      attrs: stopOr(ST, `data-ya-steps="${autoSub ? 'aistyle,aisubs' : 'aistyle'}"${pend ? ` data-ya-setlook="${esc(pend)}"` : ''}`), cls: runIn(ST) ? 'danger' : '',
      disabled: () => off || (!lookOk && !pend) || pendWait || !cutDone || busyElse(ST),
      isDone: () => styDone && (!talk || talkSubs), statusLine: runLine(ST),
      result: () => ep ? errOf(ST) + (runnerApi >= 19 && (runIn(ST) || styDone) ? ytStepLive(ep, talk && (ep.running === 'aisubs' || (!ep.running && st('aisubs').status !== 'todo')) ? 'aisubs' : ST[0], runIn(ST)) : '')
        + (talk && styDone && !pend && !runIn(ST) ? `<p class="${talkSubs ? 'small' : 'pl-error'}">${talkSubs ? '' : '<b>자막이 아직 안 들어갔어요.</b> '}<button type="button" class="btn" data-ya-steps="aisubs" ${off || busyElse(ST) ? 'disabled' : ''}>${talkSubs ? '자막 문구만 새로 쓰기' : '자막만 넣기'}</button> 컷과 제목은 그대로예요. (2~3분)</p>` : '')
        + (styDone ? (talk && ok('aisubs') ? ba('aicut', '편집/AI1차컷.mp4', 'aisubs', '편집/AI완성.mp4', '1차 컷', '스타일 + 자막') + getf('aisubs', [['편집/AI완성.mp4', '자막 넣은 영상']]) : ba('aicut', '편집/AI1차컷.mp4', 'aistyle', '편집/AI스타일본.mp4', '1차 컷', '스타일 입힌 뒤 (자막 전)') + getf('aistyle', [['편집/AI스타일본.mp4', '스타일본 영상']])) + (out('aistyle', '조사/research.md') ? `<p class="small">${ytFileLink(ep.ep, { path: '조사/research.md' })} · 제목·라벨에 쓴 사실의 근거</p>` : '') : '') + logs(ST) : '',
    });
    // ⑤ 동그라미 고치기: 스타일을 입힌 뒤 기술 동그라미 자리·크기·이름표·시간을 직접 고치고 Claude 없이 다시 그리기 (안 고쳐도 다음 단계로)
    // 스타일 입히기가 그리다 실패해도 AI 가 정한 동그라미(AI완성.json)가 있으면 바로 고칠 수 있게 열어요 (고친 뒤 다시 그리기 = Claude 없이)
    const mkOk = styDone || !!out('aistyle', '편집/AI완성.json');
    const cMk = card(4, {
      need: () => !mkOk ? 'ai3' : '',
      body: () => mkOk && sport ? (true ? (runnerApi >= 48 ? '<div class="mk" id="plMk" data-keep-id="mk"></div>' : '<p class="small">맥 실행기를 업데이트하면 동그라미를 직접 옮기고 이름표 글을 고칠 수 있어요.</p>') : '') : '',
      desc: !mkOk ? '스타일을 입히면 열려요.' : !styDone ? '스타일 입히기가 그리다 멈췄어요. AI 가 정한 동그라미는 남아 있으니 여기서 고치고 "다시 그리기"를 누르면 Claude 없이 다시 그려요.' : !sport ? '이 스타일에는 기술 동그라미가 없어요. 다음 단계로 넘어가세요.' : '스타일을 입힐 때 AI가 넣은 기술 동그라미를 직접 옮기고, 크기·이름표·나오는 시간을 고쳐요. 고칠 게 없으면 다음 단계로 넘어가세요.',
      hideBtn: () => true,
      disabled: () => off || !mkOk,
      isDone: () => styDone,
      result: () => '',
    });
    const SU = ['aisubs'], subDone = ok('aisubs');
    // 자막: 원문(영어)·번역(한국어)·해설/후크(AI)·내 자막을 나눠 켜고, 만든 뒤 줄별로 확인
    const SO = ytSubDraft(ep), subJ = out('aisubs', '편집/AI자막.json'), subSkip = !!(ep && (db.ytSubSkip || {})[ep.ep]);
    const fmtT = x => { x = +x || 0; return Math.floor(x / 60) + ':' + (x % 60).toFixed(1).padStart(4, '0'); };
    const subTable = () => { if (!subJ) return ''; const d = ytSubJson(ep, subJ); if (!d) return '<p class="small">자막 목록 읽는 중…</p>';
      const rows = [...d.speech.map(x => [x.s, x.e, 'sp', x.en, x.ko]), ...d.ai.map(q => [q[0], q[1], 'ai', '', q[2]]), ...d.mine.map(q => [q[0], q[1], 'my', '', q[2]])].sort((a, b) => a[0] - b[0]);
      const tag = { sp: '원문', ai: 'AI 해설·후크', my: '내 자막' };
      return `<details class="pl-peek" open><summary>자막 목록 ${rows.length}줄 (완성 영상 시각)</summary><table class="pl-subt" style="width:100%;font-size:13px;border-collapse:collapse"><thead><tr><th style="text-align:left">시각</th><th style="text-align:left">종류</th><th style="text-align:left">영어 원문</th><th style="text-align:left">한국어 / 자막</th></tr></thead><tbody>${rows.map(r => `<tr style="border-top:1px solid var(--line)"><td style="white-space:nowrap;padding:4px 6px 4px 0">${fmtT(r[0])}-${fmtT(r[1])}</td><td style="white-space:nowrap;padding-right:6px">${tag[r[2]]}</td><td style="color:var(--muted)">${esc(r[3] || '')}</td><td>${esc(String(r[4] || '').replace(/\\n|\n/g, ' / '))}</td></tr>`).join('')}</tbody></table></details>`; };
    // 자막: ① 기술 설명 자막 (AI가 기술·하이라이트를 하나하나) ② 영상 음성 자막 (영상 속 말 그대로) · 각각 한국어 / 영어 / 한+영
    const asiaEn = chId === 'yt-asia' || ep?.channel === 'yt-asia';
    const LANGS = asiaEn ? [['en', '영어']] : [['ko', '한국어'], ['en', '영어'], ['both', '한국어 + 영어']];
    const radios = (lk, list, label) => `<div role="radiogroup" aria-label="${label}" style="display:flex;gap:6px;flex-wrap:wrap">${list.map(([v, l]) => `<label class="pl-chip ${SO[lk] === v ? 'on' : ''}" style="cursor:pointer"><input type="radio" name="plSub_${lk}" data-pl-sub="${lk}" value="${v}" ${SO[lk] === v ? 'checked' : ''} style="margin-right:5px">${l}</label>`).join('')}</div>`;
    // 자막 모양: MAT STORY 브랜드 4개 (스타일 기본 + 시리즈 3색). 실행기 ai.mjs CAP_STYLES 와 같은 값
    const FR = (ep && ep.aiFrame) || {}, T1 = SO.top1 || FR.l1 || '위 제목 첫 줄', T2 = SO.top2 || FR.l2 || '둘째 줄';
    const capMock = (k, c) => {
      if (asiaEn) return `<div style="background:#34404c;padding:25px 0;text-align:center"><span style="${asiaCaptionCss(k)};font-size:${k === 'noway' ? 18 : 14}px">TAKEDOWN</span></div>`; const bx = (o, txt) => `<span style="color:#${o.c};${o.box ? `background:#${o.box};padding:1px 5px;` : ''}">${esc(txt).replace(/\[\[(.+?)\]\]/g, `<span style="color:#${o.acc || 'FFD400'}">$1</span>`)}</span>`, q = c.cap.q || '';
      return `<div style="width:96px;height:170px;background:#000;border-radius:6px;overflow:hidden;display:flex;flex-direction:column;font-weight:800;font-size:9px;line-height:1.35;text-align:center">
        <div style="height:42px;background:${c.top === 'white' ? '#fff' : '#000'};display:flex;flex-direction:column;justify-content:center;gap:2px">${c.noTitle ? '' : `<div>${bx(c.l1, T1)}</div><div>${bx(c.l2, T2)}</div>`}</div>
        <div style="flex:1;background:linear-gradient(160deg,#4a5a6a,#2a3440);display:flex;align-items:flex-end;justify-content:center;padding:0 4px 8px"><span style="color:#${c.cap.c};${c.cap.box ? `background:#${c.cap.box};padding:1px 4px;` : `text-shadow:0 0 2px #${c.cap.outline || '000'},0 0 2px #${c.cap.outline || '000'};`}font-size:${Math.round(c.cap.size / 7)}px">${q}말 자막이 여기${q}</span></div>
        <div style="height:20px"></div></div>`; };
    const CAPS = { mat: { name: '스타일 기본 (고른 틀 그대로)', top: 'black', l1: { c: 'FFFFFF' }, l2: { c: 'D3242E' }, cap: { c: 'FFFFFF', outline: '000000', size: 70 } },
      breakdown: { name: 'BREAKDOWN · 빨간 강조 / 먹색 띠', top: 'black', l1: { c: 'FFFFFF', acc: 'D3242E' }, l2: { c: 'C4C4C4' }, cap: { c: 'FFFFFF', box: '0B0B0C', size: 64 } },
      noway: { name: 'NO WAY · 노란 강조 / 크고 굵게', top: 'black', l1: { c: 'FFFFFF', acc: 'FFD600' }, l2: { c: 'FFD600' }, cap: { c: 'FFFFFF', outline: '000000', size: 84 } },
      reacts: { name: 'REACTS · 파란 띠 / 크림 상자', top: 'black', l1: { c: 'F3EAD6' }, l2: { c: 'FFFFFF', box: '2F6BFF' }, cap: { c: '0B0B0C', box: 'F3EAD6', size: 60 } } };
    const capPick = runnerApi >= 25 ? `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 10px">
      <b>위 고정 제목</b> <span class="small">(영상 내내 위에 떠 있는 두 줄. 비우면 스타일 단계에서 AI 가 쓴 그대로 · [[단어]] 는 강조색)</span>
      <div class="pl-ya-form" style="margin-top:6px"><input class="pl-input" id="plSubTop1" data-pl-sub="top1" maxlength="30" placeholder="${esc(FR.l1 || '첫 줄')}" value="${esc(SO.top1)}"><input class="pl-input" id="plSubTop2" data-pl-sub="top2" maxlength="30" placeholder="${esc(FR.l2 || '둘째 줄')}" value="${esc(SO.top2)}"></div>
      <p style="margin:12px 0 6px"><b>${asiaEn ? "Caption style" : "자막 모양"}</b> <span class="small">${asiaEn ? 'English preview' : '위 제목 + 아래 자막 조합'}</span></p>
      <div role="radiogroup" aria-label="자막 모양" style="display:flex;gap:10px;flex-wrap:wrap">${Object.entries(CAPS).map(([k, c]) => `<label style="cursor:pointer;width:118px;border:2px solid ${SO.capStyle === k ? 'var(--accent,#3b82f6)' : 'var(--line)'};border-radius:10px;padding:8px;display:flex;flex-direction:column;align-items:center;gap:6px" data-cap-card>
        <input type="radio" name="plSub_capStyle" data-pl-sub="capStyle" value="${k}" ${SO.capStyle === k ? 'checked' : ''} style="position:absolute;opacity:0">${capMock(k, c)}<span class="small" style="text-align:center;line-height:1.3">${asiaEn ? ({mat:'Original',breakdown:'Black bar',noway:'Bold outline',reacts:'Cream box'})[k] : esc(c.name)}</span></label>`).join('')}</div></div>` : '';
    // 자막·제목 글꼴 (api 112): 고르면 아래 글씨가 그 글꼴로 보여요
    const fontPick = runnerApi >= 112 ? `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 10px"><b>${asiaEn ? 'Caption font' : '자막 글꼴'}</b> <span class="small">${asiaEn ? 'Applies to titles and captions. Customize each line in the caption editor.' : '위 제목과 아래 자막에 같이 써요. 줄마다 색과 모양은 자막 편집기에서 골라요.'}</span>
      <div role="radiogroup" aria-label="${asiaEn ? 'Caption font' : '자막 글꼴'}" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${Object.entries(asiaEn ? EN_FONTS : CAP_FONTS).map(([k, [nm]]) => `<label class="pl-chip ${(SO.capFont || '') === k ? 'on' : ''}" style="cursor:pointer;display:grid;gap:2px;padding:8px 12px"><input type="radio" name="plSub_capFont" data-pl-sub="capFont" value="${k}" ${(SO.capFont || '') === k ? 'checked' : ''} style="position:absolute;opacity:0"><span style="font-family:${capFam(k)};font-size:22px;font-weight:800;line-height:1.1;color:#fff;-webkit-text-stroke:3px #000;paint-order:stroke">${asiaEn ? "WIDE BASE." : "물리법칙 이해함 ㄷㄷ"}</span><span class="small">${esc(nm)}</span></label>`).join('')}</div></div>` : '';
    const opt = (k, title, hint, lk) => `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 10px">
      <div style="display:flex;gap:10px;align-items:baseline"><input type="checkbox" id="plSub_${k}" data-pl-sub="${k}" ${SO[k] ? 'checked' : ''} style="width:18px;height:18px;flex:none;position:relative;top:3px"><label for="plSub_${k}" style="cursor:pointer"><b>${title}</b> <span class="small">${hint}</span></label></div>
      <div role="radiogroup" aria-label="${title} 언어" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 0 28px">${LANGS.map(([v, l]) => `<label class="pl-chip ${SO[lk] === v ? 'on' : ''}" style="cursor:pointer"><input type="radio" name="plSub_${lk}" data-pl-sub="${lk}" value="${v}" ${SO[lk] === v ? 'checked' : ''} style="margin-right:5px">${l}</label>`).join('')}</div></div>`;
    // 대본 다듬기 (실행기 api 141): 근거에 있는 사실만 + 휴먼라이즈 코리안. 둘 다 기본 켬
    const tidy = (k, title, hint) => `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 10px"><div style="display:flex;gap:10px;align-items:baseline"><input type="checkbox" id="plSub_${k}" data-pl-sub="${k}" ${SO[k] !== false ? 'checked' : ''} ${runnerApi >= 141 ? '' : 'disabled'} style="width:18px;height:18px;flex:none;position:relative;top:3px"><label for="plSub_${k}" style="cursor:pointer"><b>${title}</b> <span class="small">${runnerApi >= 141 ? hint : '맥 실행기 업데이트 필요'}</span></label></div></div>`;
    const tidyBox = tidy('srcOnly', '근거에 있는 것만 쓰기', '핵심 메모·조사 자료·영상 속 말에 있는 사실만 써요. 헛소리가 줄어요.') + tidy('humanize', 'AI 티 빼기 (휴먼라이즈 코리안)', '뜻은 그대로 두고 번역투·딱딱한 나열만 사람 말투로 고쳐요.');
    // 하단 자막 안 함: 위 제목만 그리고 아래는 비워 둬요 (캡컷에서 직접). 실행기 API 38 부터
    const nbOk = runnerApi >= 38, nb = nbOk && !!SO.nobottom;
    const nbBox = `<div style="border:1px solid ${nb ? 'var(--accent,#3b82f6)' : 'var(--line)'};border-radius:10px;padding:10px 14px;margin:0 0 10px">
      <div style="display:flex;gap:10px;align-items:baseline"><input type="checkbox" id="plSub_nobottom" data-pl-sub="nobottom" ${nb ? 'checked' : ''} ${nbOk ? '' : 'disabled'} style="width:18px;height:18px;flex:none;position:relative;top:3px"><label for="plSub_nobottom" style="cursor:pointer"><b>하단 자막 안 함</b> <span class="small">${nbOk ? '아무것도 안 넣어요. 위 고정 제목만 그리고 아래 자막 자리는 비워 둬요 (캡컷에서 직접 작업). 소리 받아 적기·Claude 도 안 돌아서 빨라요.' : '맥 실행기를 업데이트하면 쓸 수 있어요 (실행기 업데이트 버튼).'}</span></label></div></div>`;
    const kimChannel = !asiaEn && ['yt-wrestling','yt-wrestling-kr'].includes(ep?.channel || chId);
    const kimAvailable = ['yt-mat','yt-mat-c','yt-breakdown','yt-tech-focus'].includes(ep?.look || 'yt-mat') || (ep?.band && ['yt-replay','yt-noway'].includes(ep?.look));
    const kimBox = kimChannel ? `<div style="border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:14px">
      <label style="display:flex;align-items:center;gap:9px;cursor:pointer">
        <input type="checkbox" data-pl-sub="kimHeader" ${SO.kimHeader && kimAvailable ? 'checked':''} ${runnerApi<139 || !kimAvailable ? 'disabled':''}>
        <b>① 김대리 스튜디오 · 한국어 자동 적용</b>
      </label>
      <div role="radiogroup" aria-label="김대리 제목판 디자인" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;margin-top:10px${SO.kimHeader && kimAvailable ? '' : ';opacity:.45'}">${KIM_LOOKS.map(([k, nm, use]) => { const on = (SO.kimLook || 'tape') === k; return `<label data-cap-card class="${on ? 'on' : ''}" style="position:relative;display:block;cursor:pointer;border:2px solid ${on ? 'var(--accent,#3b82f6)' : 'var(--line)'};border-radius:10px;overflow:hidden">
        <input type="radio" name="plSub_kimLook" data-pl-sub="kimLook" value="${k}" ${on ? 'checked' : ''} ${(runnerApi < 151 && k !== 'tape') || !SO.kimHeader || !kimAvailable ? 'disabled' : ''} style="position:absolute;opacity:0">
        <img src="/assets/kim-looks/${k}.jpg" alt="" loading="lazy" style="display:block;width:100%;aspect-ratio:1080/330;object-fit:cover"><span style="display:block;padding:7px 10px"><b>${nm}</b> <span class="small">${use}</span></span></label>`; }).join('')}</div>
      ${ep?.lookBusy ? `<p role="status" style="margin:10px 0 0"><b>고른 제목판으로 다시 그리는 중이에요…</b> <span class="small">자막은 그대로예요. 다른 걸 누르면 바로 그 디자인으로 바꿔 그려요.</span></p>` : ''}
      <p class="small" style="margin:10px 0 0">${runnerApi >= 139 && runnerApi < 150 ? '기본 테이프 말고 다른 디자인은 맥 실행기를 업데이트하면 고를 수 있어요 (api 150). ' : ''}${runnerApi<139?'실행기를 139 이상으로 업데이트해 주세요.':!kimAvailable?'스타일에서 매트 스토리 룩, BREAKDOWN 필름룸 또는 4단계 기술 분석을 골라 주세요.':'영상 분위기에 맞는 제목판을 고르고 자막을 다시 그리면 바뀌어요. 분석 시점에만 손짓하고 첫 해설 뒤 여유가 있으면 구독 문구를 한 번 넣습니다. 영어판 자동 생성은 건너뜁니다.'}</p></div>` : '';
    const subForm = `${kimBox}${ep && !nb && runnerApi >= 21 ? `<div data-keep-id="subed-${esc(ep.ep)}" id="plSubEd" data-ep="${esc(ep.ep)}"></div>` : ''}${nbBox}<div ${nb ? 'style="opacity:.4;pointer-events:none" aria-disabled="true"' : ''}>${opt('tech', 'AI 해설 자막', '핵심 메모가 있으면 그 내용으로 처음부터 끝까지 이야기를 만들어요. 메모를 비우면 장면과 기술을 설명해요.', 'techLang')}
      ${opt('speech', '영상 음성 자막 (아래)', runnerApi >= 25 ? '자동. 맥에서 Whisper 가 영상 소리를 직접 받아 적어요 (한국어·영어 영상, 내 파일도). 말이 거의 없으면 AI 해설로 채워요. 처음 한 번은 Whisper 설치·모델(약 1GB) 받느라 몇 분 더 걸려요.' : '자동. 영상 속 말(중계·인터뷰)을 그대로, 말하는 시각에 맞춰요. 유튜브 자막이 있는 영상만 돼요.', 'speechLang')}
      ${runnerApi >= 25 ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:-4px 0 12px 14px"><span class="small">영상 속 말 언어</span><select class="pl-input" style="width:auto" data-pl-sub="srcLang" aria-label="영상 속 말 언어">${(runnerApi >= 26 ? [['', '자동 (제목 글자로 짐작)'], ['english', '영어'], ['russian', '러시아어'], ['kazakh', '카자흐어'], ['japanese', '일본어'], ['turkish', '튀르키예어'], ['persian', '페르시아어 (이란)'], ['mongolian', '몽골어'], ['georgian', '조지아어'], ['azerbaijani', '아제르바이잔어'], ['ukrainian', '우크라이나어'], ['spanish', '스페인어'], ['french', '프랑스어'], ['hindi', '힌디어'], ['arabic', '아랍어'], ['chinese', '중국어'], ['korean', '한국어']] : [['', '자동 (제목 보고)'], ['korean', '한국어'], ['english', '영어']]).map(([v, l]) => `<option value="${v}" ${SO.srcLang === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
      ${tidyBox}</div>${capPick}${fontPick}
      <p class="small">둘 다 켜면 메모 해설이 먼저 나오고 빈 구간에 영상 속 말이 들어가요. 메모가 없으면 영상 속 말을 우선해요. ${asiaEn ? '기존 문구와 타이밍을 유지하려면 편집기에서 ‘이 자막으로 그리기’를 누르세요.' : '한국어 + 영어는 큰 한국어 아래 작은 영어 줄로 나와요.'} 자막이 필요 없으면 아래 "자막 없이 다음 단계로".</p>
      ${!subDone && !subSkip ? '<p><button type="button" class="pl-link" data-pl-subskip>자막 없이 다음 단계로 →</button></p>' : ''}`;
    // 핵심 메모: 강조할 포인트 + 내가 아는 정보 → 위 제목·자막·설명란이 먼저 따라요 (실행기 api 67, idea.ytKeyMemo · 자막·업로드 칸이 같은 메모)
    const memoBox = (step, what) => { if (!it.idea) return ''; const okM = runnerApi >= 67, cur = String(it.idea.ytKeyMemo ?? ep?.keyMemo ?? '').trim(), changed = okM && ok(step) && (ep && (ep.keyMemo || '')) !== cur;
      return `<div class="pl-brief"><label for="plKeyMemo_${step}"><b>핵심 메모</b> <span class="small">— 시청자에게 전할 이야기와 근거 자료를 함께 적어 주세요. 자막과 설명란에서 같은 메모를 써요.</span></label>
      <textarea id="plKeyMemo_${step}" class="pl-input" data-ya-keymemo data-ep="${esc(ep?.ep || '')}" rows="6"  maxlength="800" placeholder="${esc('예) 선수 소개가 목적이에요. 이름과 국가대표 경력, 대회 성적, 코치 활동 순으로 이야기해 주세요.')}" ${okM ? '' : 'disabled'}>${esc(it.idea.ytKeyMemo ?? ep?.keyMemo ?? '')}</textarea>${okM ? (changed ? `<p class="small">메모를 바꿨어요. 다시 만들면 반영돼요.</p>` : '') : '<p class="small">맥 실행기를 업데이트하면 쓸 수 있어요.</p>'}</div>`; };
    const c4 = card(5, {
      need: () => !styDone ? 'ai3' : '',
      body: () => styDone ? memoBox('aisubs', '자막') + subForm : '',
      desc: !styDone ? '자막(대본) 만들기 → AI 티 빼기 → 내 목소리 넣기. 스타일을 입히면 열려요. 녹음은 지금 해도 돼요.' : subSkip && !subDone ? '자막 없이 넘어갔어요. 넣고 싶으면 골라서 "자막 넣기"를 누르세요.' : subDone ? '자막(대본) 만들기 → AI 티 빼기 → 내 목소리 넣기. 아래에서 자막을 다듬고 목소리를 입혀요.' : '자막(대본) 만들기 → AI 티 빼기 → 내 목소리 넣기. 먼저 AI 해설 자막을 켜고 언어를 골라 주세요.',
      btn: () => runIn(SU) ? '실행 멈춤' : nb ? (subDone ? '하단 비우고 다시 그리기' : '하단 비우고 그리기') : subDone ? '자막 다시 쓰기' : '자막 넣기',
      attrs: stopOr(SU, 'data-ya-steps="aisubs"'), cls: runIn(SU) ? 'danger' : '',
      disabled: () => off || !styDone || busyElse(SU),
      isDone: () => subDone || subSkip || ok('aibrand'), statusLine: runLine(SU),
      result: () => (ep ? errOf(SU) + (runnerApi >= 19 && (runIn(SU) || subDone) ? ytStepLive(ep, SU[0], runIn(SU)) : '') + (subDone ? ba('aistyle', '편집/AI스타일본.mp4', 'aisubs', '편집/AI완성.mp4', '스타일본 (자막 전)', '자막 넣은 뒤') + getf('aisubs', [['편집/AI완성.mp4', '자막 넣은 영상']]) + (ep && !SO.nobottom && runnerApi >= 21 ? '' : subTable()) : '') : '') + (window.FNVoice && runnerOnline ? FNVoice.html(ep, runnerApi, subDone || (!!subJ && ['running', 'failed'].includes(st('aisubs').status))) : '') + (ep ? logs(SU) : ''),
    });
    // 💬 수다 리액션의 자막 단계 (12/30 Daniel: 대사 고치기는 무조건 자막 부분에): 자막은 스타일과 같이 들어가 있어서, 여기서는 대사 줄 고치기 + 마지막 검은 배경 길이
    const c4t = card(5, {
      need: () => !styDone ? 'ai3' : '',
      body: () => !styDone ? '' : !talkSubs ? '' : runnerApi >= 186 ? '<div class="mk" id="plMk" data-mode="hl" data-only="pic" data-cap="1" data-keep-id="mk-cap"></div>' : '<p class="small">맥 실행기를 업데이트하면 대사를 여기서 바로 고칠 수 있어요 (위 "실행기 업데이트" 버튼).</p>',
      desc: !styDone ? '스타일을 입히면 자막까지 같이 들어가요. 그다음 여기서 대사를 고쳐요.' : talkSubs ? '영상에 들어간 대사를 줄마다 바로 고쳐요. 마지막 검은 배경이 얼마나 떠 있을지도 여기서 정해요. 고칠 게 없으면 다음 단계로 넘어가세요.' : '자막이 아직 안 들어갔어요. 아래 버튼을 누르면 AI가 대사를 써서 넣어요. 그다음 여기서 고쳐요.',
      btn: () => runIn(SU) ? '실행 멈춤' : talkSubs ? 'AI가 자막 새로 쓰기' : '자막 넣기', attrs: stopOr(SU, 'data-ya-steps="aisubs"'), cls: runIn(SU) ? 'danger' : '',
      disabled: () => off || !styDone || busyElse(SU), isDone: () => styDone && talkSubs, statusLine: runLine(SU),
      result: () => ep ? errOf(SU) + (runIn(SU) ? ytStepLive(ep, SU[0], true) : '') + (talkSubs ? getf('aisubs', [['편집/AI완성.mp4', '자막 넣은 영상']]) : '') + logs(SU) : '',
    });
    // ⑦ 최종 효과: 인물·영역을 붓으로 칠해 하이라이트(칠한 곳만 밝게, 나머지 어둡게) → Claude 없이 다시 그리기. 동그라미는 ⑤ 에서
    const fxDone = subDone || subSkip || ok('aibrand');
    // ⑦ 사진·밈: 사진·짤·밈(GIF·영상)을 자막 줄에 맞춰 띄우기 (실행기 api 85·86). 최종 효과와 같은 편집기·같은 저장, 이 칸은 사진·밈만
    const cPic = card(6, {
      need: () => !fxDone ? 'ai5' : '',
      body: () => fxDone && sport ? (runnerApi >= 85 ? '<div class="mk" id="plMk" data-mode="hl" data-only="pic" data-keep-id="mk-pic"></div>' + (runnerApi >= 112 && ep ? `<div id="plSfx" data-keep-id="sfx-${esc(ep.ep)}" data-ep="${esc(ep.ep)}"></div>` : '') : '<p class="small">맥 실행기를 업데이트하면 사진·밈을 넣을 수 있어요 (위 "실행기 업데이트" 버튼).</p>') : '',
      desc: !fxDone ? '자막까지 끝나면 열려요.' : !sport ? '이 스타일에는 사진·밈을 넣을 수 없어요. 다음 단계로 넘어가세요.' : '선수 사진·기사 캡처·리액션 짤(GIF·mp4)을 올리고, 자막 줄을 눌러 그 말이 나오는 동안 띄워요. 아래 🔊 효과음에서 원하는 순간에 소리도 꽂아요. 안 넣어도 돼요 — 그냥 다음 단계로 넘어가세요.',
      hideBtn: () => true,
      disabled: () => off || !fxDone,
      isDone: () => fxDone,
      result: () => '',
    });
    const cMk2 = card(7, {
      need: () => !fxDone ? 'ai5' : '',
      peek: true,
      body: () => (fxDone && sport ? (runnerApi >= 76 ? (runnerApi >= 161 && ep ? `<div id="plMv" data-keep-id="mv-${esc(ep.ep)}" data-ep="${esc(ep.ep)}"></div>` : '<p class="small">맥 실행기를 업데이트하면 예상 동작 멈춤(빨강·파랑으로 다음 동작 보여 주기)을 넣을 수 있어요.</p>') + '<div class="mk" id="plMk" data-mode="hl" data-only="hl" data-keep-id="mk-hl"></div>' : '<p class="small">맥 실행기를 업데이트하면 하이라이트를 칠할 수 있어요.</p>') : '') + (fxDone && window.FNMots ? FNMots.html(ep) : ''),
      desc: !fxDone ? '자막까지 끝나면 열려요.' : !sport ? '숫자·쿵·펜 효과를 내 영상 위에서 미리 보고 넣어요. 안 넣어도 돼요.' : '결정적 순간에 멈춰 다음 동작을 먼저 보여 주거나, 하이라이트를 칠하고, 숫자·쿵·펜 효과를 내 영상 위에서 미리 보고 넣어요.',
      hideBtn: () => true,
      disabled: () => off || !fxDone,
      isDone: () => fxDone,
      result: () => '',
    });
    const BR = ['aibrand'], brDone = ok('aibrand'), BT = ytBrandDraft(ep), brOk = runnerApi >= 41;
    const afterWork = !!ep?.brandLook?.afterWork;
    const brandMotion = false ? `<details data-keep-id="mandu-brand-motion" style="margin:12px 0">
      <summary>만두귀 김대리 채널 모션 미리보기</summary>
      <p class="small">경기 훅 → 채널 모션 → 본편</p>
      <video controls playsinline preload="none" aria-label="만두귀 김대리 채널 모션" src="/assets/mandu-ear-intro-v1.mp4" style="width:min(240px,100%);aspect-ratio:9/16;background:#100c0e;border-radius:8px"></video>
      ${runnerApi && runnerApi < 96 ? '<p class="small">실행기를 업데이트하면 이 모션으로 영상을 만들어요.</p>' : ''}</details>` : '';

    // 🇺🇸 영어판 (실행기 api 123): 인트로·아웃트로를 만들면 실행기가 바로 이어서 같은 영상의 영어판을 만들어요 (화면 글자만 영어로)
    const EN = ['aien'], enDone = ok('aien'), enV = out('aien', '영어판/AI최종_EN.mp4');
    const enBox = () => {
      if (!ep || !brDone && !runIn(EN) && !enDone) return '';
      const head = '<b style="font-size:15px">🇺🇸 영어판</b> <span class="small">같은 영상 · 화면 글자(제목·자막·라벨·인트로·아웃트로)만 영어로</span>';
      if (runnerApi < 123) return `<div class="pl-en" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">${head}<p class="small">맥 실행기를 업데이트하면 한국어판과 영어판이 같이 만들어져요.</p></div>`;
      const body = runIn(EN) ? '<p class="small">영어판 만드는 중… (글자 옮기기 → 같은 틀로 다시 그리기, 3~5분)</p>' + ytStepLive(ep, 'aien', true)
        : enDone && enV ? vid('aien', '영어판/AI최종_EN.mp4', '영어판 최종본') + getf('aien', [['영어판/AI최종_EN.mp4', '영어판 최종본'], ['영어판/업로드_EN.txt', '영어 제목·설명']])
        : errOf(EN) + '<p class="small">한국어판 인트로·아웃트로를 만들면 자동으로 이어서 만들어요. 지금 바로 만들려면 아래 버튼.</p>';
      const btn = runIn(EN) ? '' : `<button type="button" class="btn ghost" data-ya-steps="aien" ${off || busyElse(EN) ? 'disabled' : ''}>${enDone ? '영어판 다시 만들기' : '영어판 만들기'}</button>`;
      return `<div class="pl-en" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px;display:grid;gap:8px">${head}${body}<div>${btn}</div>${enDone || st('aien').status === 'failed' ? logs(EN) : ''}</div>`;
    };
    const brIn = (k, lab, ph) => `<label>${lab}<input class="pl-input" data-pl-br="${k}" maxlength="30" placeholder="${esc(ph)}" value="${esc(BT[k])}" ${brOk ? '' : 'disabled'}></label>`;
    const c5 = card(8, {
      need: () => !styDone ? 'ai3' : '',
      body: () => brandMotion + (styDone ? `${ytBrandStyles(ep, off || busyElse(BR) || runIn(BR))}<div class="pl-ya-form">${introStOf(ep).id ? (o => brIn('i1', `인트로 글 <span class="small">(${o.l1[0]})</span>`, '예: ' + o.l1[1]) + (o.two ? brIn('i2', `인트로 글 2 <span class="small">(${o.l2[0]})</span>`, '예: ' + o.l2[1]) : ''))(introStOf(ep)) : brIn('i1', '인트로 첫 줄 <span class="small">(짧은 도발 · 10자 안팎)</span>', '예: 이 아저씨 누군데') + brIn('i2', '인트로 둘째 줄 <span class="small">(크게 · [[단어]] 는 강조)</span>', '예: 아무도 [[못 버텨]]')}
        ${outroMov(ep) ? (o => brIn('o1', `아웃트로 글 <span class="small">(${o.l1[0]})</span>`, '예: ' + o.l1[1]) + (o.two ? brIn('o2', `아웃트로 글 2 <span class="small">(${o.l2[0]})</span>`, '예: ' + o.l2[1]) : ''))(outroStOf(ep)) : afterWork
          ? brIn('o1', '아웃트로 첫 줄 <span class="small">(첫 장면에서 던진 말)</span>', '예: 저 발 한 칸이') + brIn('o2', '아웃트로 둘째 줄 <span class="small">(내 훈련 한마디)</span>', '예: 오늘 내 드릴 숙제') + brIn('cta', '구독 줄 <span class="small">(테이프 · 비우면 ‘구독하면, 레슬링 잘해짐’)</span>', '구독하면, 레슬링 잘해짐')
          : brIn('o1', '아웃트로 첫 줄 <span class="small">(여운·반전·질문)</span>', ep?.channel === 'yt-asia' ? 'e.g. HAND FIRST,' : '예: 다음은 누가 버틸까?') + brIn('o2', '아웃트로 둘째 줄 <span class="small">(다음 편 떡밥)</span>', ep?.channel === 'yt-asia' ? 'e.g. THEN [[HIPS]].' : '예: 2탄 바로 간다') + brIn('cta', `구독 유도 한 줄 <span class="small">(${ep?.brandLook?.outroLine ? `비우면 ‘${esc(ep.brandLook.outroLine)}’` : '14자 안팎'})</span>`, ep?.brandLook?.outroLine || '예: 구독하고 다음 기술 보기')}</div>
        <p class="small">${brOk && runnerApi >= 177 && ytIsTalk(ep) ? (outroStOk(ep) ? '💬 토크 영상은 고른 쪽만 붙어요. 스타일을 고르고 글을 비우면 AI가 영상에 나온 말로 써요. 둘 다 ‘없음’이고 글도 비우면 본편 그대로예요.' : '💬 수다 리액션은 내가 적은 쪽만 붙어요. 비운 칸은 비워 두고, 다 비우면 본편 그대로예요.') : brOk ? '비운 칸은 전에 만든 글 그대로, 처음이면 AI가 써요. 이미 만든 뒤 글만 바꾸면 Claude 없이 바로 다시 그려요.' : '실행기를 업데이트하면 직접 쓸 수 있어요.'}</p>
        ${ep ? `<div data-keep-id="brpv-${esc(ep.ep)}" id="plBrPrev" data-ep="${esc(ep.ep)}"></div>` : ''}` : ''),
      desc: !styDone ? '스타일을 입히면 열려요.' : introStOk(ep) ? '영상 종류에 맞는 인트로를 고르고, 장면과 글을 미리보기로 확인하세요. 비운 칸은 AI가 써요. 기본 인트로와 아웃트로는 미리보기에서 글을 끌어 옮길 수 있어요.' : runnerApi >= 100 ? '인트로는 경기 장면 위 한 문장(흰 줄 + 테이프 줄), 아웃트로는 흐린 장면 위 두 줄과 로고·구독 줄이에요. ' + (runnerApi >= 177 ? '아래 미리보기에서 글을 끌어 자리·크기·방향까지 바꿀 수 있어요.' : '색·글꼴·멘트만 바꿀 수 있어요.') : afterWork ? '첫 경기 장면에서 던진 말을 마지막에 내 훈련 한마디로 되받아요.' : `채널 로고가 들어간 인트로·아웃트로를 따로 만들어 본편 앞뒤에 붙여요 (로고 파일이 없으면 글자만). 인트로는 스크롤을 멈추게 하는 한 방, 아웃트로는 다시 보게·구독하게 만드는 한 방.`,
      btn: () => runIn(BR) ? '실행 멈춤' : brDone ? '다시 만들기' : '인트로·아웃트로 만들기',
      attrs: stopOr(BR, 'data-ya-steps="aibrand"'), cls: runIn(BR) ? 'danger' : '',
      disabled: () => off || !styDone || busyElse(BR) || (runnerApi < 55 && Object.values(BT.styles).some(v => v !== 'legacy')) || (runnerApi < 64 && !!serOf(BT.styles.intro)),
      isDone: () => brDone, statusLine: runLine(BR),
      result: () => ep ? errOf(BR) + (runnerApi >= 19 && (runIn(BR) || brDone) ? ytStepLive(ep, BR[0], runIn(BR)) : '') + (brDone ? ba(subDone ? 'aisubs' : 'aistyle', subDone ? '편집/AI완성.mp4' : '편집/AI스타일본.mp4', 'aibrand', '편집/AI최종.mp4', '완성본 (인트로·아웃트로 전)', '최종본 (인트로 + 본편 + 아웃트로)', 2.2) + getf('aibrand', [['편집/AI최종.mp4', '최종본'], ['편집/AI인트로.mp4', '인트로'], ['편집/AI아웃트로.mp4', '아웃트로']]) + `<div class="pl-files">${['편집/AI인트로.mp4', '편집/AI아웃트로.mp4'].filter(p => out('aibrand', p)).map(p => ytFileLink(ep.ep, { path: p })).join(' ')}</div>` : '') + logs(BR) + enBox() : '',
    });
    const TH = ['aithumb'], thDone = ok('aithumb'), thImg = out('aithumb', '편집/AI썸네일.jpg');
    const TT = ytThumbDraft(ep);
    // 썸네일 카피 추천 (AI가 이 영상을 보고 위/아래 카피 후보 여러 개 · 눌러서 칸에 넣기)
    const thIdeas = () => { if (!ep || runnerApi < 45) return ''; const I = ep.thumbIdeas, busy = TCI.busy[ep.ep], err = TCI.err[ep.ep], lang = (typeof ytChTarget === 'function' && ytChTarget(ep.channel).lang) || 'both';
      const red = t => esc(t).replace(/\s*\/\s*/g, ' / ').replace(/\[\[(.+?)\]\]/g, '<span style="color:#ff5a5a">$1</span>');
      const card = (x, i) => `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;display:grid;gap:4px">
          <div class="small" style="opacity:.75">${esc(x.angle || '후보 ' + (i + 1))}</div><div style="font-weight:800;font-size:17px;line-height:1.3">${red(x.top)}</div><div style="font-size:14px">${esc(x.bot)}</div>
          ${x.en_top ? `<div class="small" style="margin-top:2px">EN · <b>${red(x.en_top)}</b> — ${esc(x.en_bot)}</div>` : ''}${x.why ? `<div class="small" style="opacity:.7">${esc(x.why)}</div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button type="button" class="btn" data-pl-thuse="${i}" data-l="ko">이거 쓰기</button>${x.en_top ? `<button type="button" class="btn ghost" data-pl-thuse="${i}" data-l="en">영어판 쓰기</button>` : ''}</div></div>`;
      return `<div style="border:1px solid var(--line);border-radius:12px;padding:12px;margin:0 0 12px">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>✨ 카피 추천</b><span class="small">이 영상의 장면·자막·조사를 보고 AI가 각도가 다른 후보를 뽑아요 (1~3분). 누르면 아래 칸에 들어가요.</span></div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><input class="pl-input" id="plThNote" style="flex:1;min-width:200px" maxlength="300" placeholder="원하는 방향 (선택) · 예: 직장인 시점으로, 더 도발적으로" value="${esc(TCI.note[ep.ep] || '')}"><button type="button" class="btn primary" data-pl-thidea ${busy || runIn(TH) || busyElse(TH) ? 'disabled' : ''}>${busy ? '뽑는 중… (1~3분)' : I ? '다시 추천 받기' : '추천 받기'}</button></div>
        ${err ? `<p class="pl-error">${esc(err)}</p>` : ''}${I && I.ideas ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;margin-top:10px">${I.ideas.map(card).join('')}</div><p class="small" style="margin:6px 0 0">언어: ${lang === 'ko' ? '한국어' : lang === 'en' ? '영어' : '한국어 + 영어판'} (채널 머리글의 자막 언어)</p>` : ''}</div>`; };
    const asIs = thAsIs(ep);   // 내 이미지: 장면 고르기만 숨기고 글·글꼴·색 칸은 그대로 (api 174)
    const c6 = card(9, {
      need: () => !cutDone ? 'ai1' : '',
      body: () => cutDone ? `${ytThumbMine(ep, off || busyElse(TH) || (!asIs && runIn(TH)))}${asIs ? '' : ytThumbScenes(ep, off || runIn(TH) || busyElse(TH))}${thIdeas()}<div class="pl-ya-form"><label>${asIs ? '위 글 <span class="small">(이미지 위쪽 · 비우면 안 넣어요 · / 로 줄 나눔, [[단어]] 는 강조)</span>' : '상단 카피 직접 쓰기 <span class="small">(비우면 AI가 써요 · 큰 노랑 글씨, [[단어]] 는 빨강)</span>'}<input class="pl-input" id="plThTop" data-pl-th="top" maxlength="30" placeholder="예: 금메달이 잡았다" value="${esc(TT.top)}"></label>${asIs && runnerApi >= 174 ? `<label class="small">위 글 높이 (위 ↕ 아래)<input type="range" min="0" max="1" step="0.01" value="${TT.topY}" data-thm-pos="topY" style="width:100%"></label>` : ''}
        <label>${asIs ? '아래 글 <span class="small">(이미지 아래쪽 · 비우면 안 넣어요 · / 로 줄 나눔, [[단어]] 는 강조)</span>' : '하단 카피 직접 쓰기 <span class="small">(비우면 AI가 써요 · 흰 글씨, 빨강/파랑 띠)</span>'}<input class="pl-input" id="plThBot" data-pl-th="bot" maxlength="40" placeholder="예: 도발했다가 1초 만에 넘어갔다" value="${esc(TT.bot)}"></label>${asIs && runnerApi >= 174 ? `<label class="small">아래 글 높이 (위 ↕ 아래)<input type="range" min="0" max="1" step="0.01" value="${TT.botY}" data-thm-pos="botY" style="width:100%"></label>` : ''}
        ${ep && (asIs || (ep.brandLook || {}).thumb === 'poster') ? (() => { Object.values(TF_KO).forEach(f => tfLoad(f.file || f.css)); Object.values(TF_EN).forEach(f => tfLoad(f.css)); const ok = runnerApi >= 44, chips = (k, list, sample) => `<div role="radiogroup" style="display:flex;gap:6px;flex-wrap:wrap">${Object.entries(list).map(([v, f]) => `<label class="pl-chip ${TT[k] === v ? 'on' : ''}" style="cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:6px 10px"><input type="radio" name="plTh_${k}" data-pl-th="${k}" value="${v}" ${TT[k] === v ? 'checked' : ''} ${ok ? '' : 'disabled'} style="position:absolute;opacity:0"><span style="font-family:${esc(k === 'font' ? tfFamily(f, { family: '' }) : (f.family || "'Pretendard'") + ',sans-serif')};font-weight:${k === 'font' ? f.weight : 900};font-size:20px;line-height:1.1">${sample}</span><span class="small">${esc(f.name)}</span></label>`).join('')}</div>`;
          return `<div style="grid-column:1/-1"><b>제목 글꼴 · 한글</b> <span class="small">(고르면 바로 미리보기에. 다음 썸네일에도 기억해요)</span>${chips('font', TF_KO, '전설의 방어')}
            <p style="margin:10px 0 4px"><b>제목 글꼴 · 영어</b> <span class="small">(영문·숫자만 이 글꼴, 한글은 위 글꼴로)</span></p>${chips('fontEn', TF_EN, 'THE WALL 20')}
            ${(() => { const ok2 = runnerApi >= 75, A = thHex(TT.accent) || 'FFA41B', acc = { ...TH_ACC }; const tape = thHex((ep.brandLook || {}).tape); if (tape && !acc[tape]) acc[tape] = '캐릭터 색';
              const sw = Object.entries(acc).map(([v, n]) => `<label class="pl-chip ${A === v ? 'on' : ''}" data-v="${v}" style="cursor:pointer;display:flex;align-items:center;gap:6px;padding:6px 10px"><input type="radio" name="plTh_accent" data-pl-th="accent" value="${v}" ${A === v ? 'checked' : ''} ${ok2 ? '' : 'disabled'} style="position:absolute;opacity:0"><span style="width:18px;height:18px;border-radius:50%;background:#${v};box-shadow:0 0 0 1px rgba(0,0,0,.35)"></span><span class="small">${esc(n)}</span></label>`).join('')
                + `<label class="pl-chip ${acc[A] ? '' : 'on'}" data-v="custom" style="cursor:pointer;display:flex;align-items:center;gap:6px;padding:4px 10px"><input type="color" data-pl-th="accent" value="#${A.toLowerCase()}" ${ok2 ? '' : 'disabled'} style="width:24px;height:22px;border:0;padding:0;background:none"><span class="small">직접 고르기</span></label>`;
              const mk = Object.entries(TH_MARK).map(([v, n]) => `<label class="pl-chip ${TT.mark === v ? 'on' : ''}" data-v="${v}" style="cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 12px;background:#1a1714"><input type="radio" name="plTh_mark" data-pl-th="mark" value="${v}" ${TT.mark === v ? 'checked' : ''} ${ok2 ? '' : 'disabled'} style="position:absolute;opacity:0"><span style="font-family:'FN Paperlogy','Apple SD Gothic Neo',sans-serif;font-weight:900;font-size:22px;line-height:1.15;color:#fff"><span style="${thEmCss(A, v)}">철벽</span></span><span class="small" style="color:#ddd">${esc(n)}</span></label>`).join('');
              return `<p style="margin:12px 0 4px"><b>강조 색</b> <span class="small">(${asIs ? '' : '둘째 줄 · '}[[단어]] 색. 캐릭터 색도 골라요)</span></p><div role="radiogroup" data-th-group="accent" style="display:flex;gap:6px;flex-wrap:wrap">${sw}</div>
                <p style="margin:12px 0 4px"><b>강조 모양</b> <span class="small">(강조 글자에 밑줄·테이프·형광펜)</span></p><div role="radiogroup" data-th-group="mark" style="display:flex;gap:6px;flex-wrap:wrap">${mk}</div>${ok2 ? '' : '<p class="small">실행기를 업데이트하면 색·강조 모양이 썸네일에 들어가요.</p>'}`; })()}${ok ? '' : '<p class="small">실행기를 업데이트하면 고를 수 있어요.</p>'}</div>`; })() : ''}
        ${asIs ? '' : '<p class="small">썸네일을 한 번 만든 뒤에 카피·글꼴만 바꾸면, 장면은 그대로 두고 바로 다시 그려요 (몇 초).</p>'}</div>${ep && !asIs ? `<div data-keep-id="thpv-${esc(ep.ep)}" id="plThPrev" data-ep="${esc(ep.ep)}"></div>` : ''}` : '',
      desc: !cutDone ? '1차 컷이 끝나면 열려요.' : thAsIs(ep) ? '내가 올린 이미지에 내가 쓴 글을 얹어 썸네일로 써요.' : '내 이미지를 올려서 바로 쓰거나, 본편의 가장 강렬한 순간으로 세로 썸네일(1080x1920)을 만들어요.',
      btn: () => runIn(TH) ? '실행 멈춤' : thAsIs(ep) ? (thDone ? '이 이미지로 다시 만들기' : '이 이미지로 썸네일 만들기') : thDone ? '다시 만들기' : '썸네일 만들기',
      attrs: stopOr(TH, 'data-ya-steps="aithumb"'), cls: runIn(TH) ? 'danger' : '',
      disabled: () => off || !cutDone || (busyElse(TH) && runnerBlk(ep)),
      isDone: () => thDone, statusLine: runLine(TH),
      result: () => ep ? (thDone ? getf('aithumb', [['편집/AI썸네일.jpg', '썸네일 이미지']]) : '') + errOf(TH) + (runnerApi >= 19 && (runIn(TH) || thDone) ? ytStepLive(ep, TH[0], runIn(TH)) : '') + (thDone && thImg ? `<p><img src="${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(thImg.path)}&t=${thImg.mtime || ''}" alt="썸네일" style="width:100%;max-width:270px;border-radius:8px;border:1px solid var(--line)"></p>` : '') + logs(TH) : '',
    });
    const dl = p => { const o = out('aibrand', p) || out('aisubs', p) || out('aistyle', p) || out('aithumb', p); return o ? `<a class="btn ghost ya-file" href="${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(o.path)}&dl=1">${esc(p.replace('편집/AI', '').replace(/\.(mp4|jpg)$/, ''))} 내려받기 ⬇</a>` : ''; };
    const fin = out('aibrand', '편집/AI최종.mp4');
    // 마지막 점검 (실행기 api 151): 다 만든 뒤 한 번에 보고, 안 맞는 것만 그 자리에서 고쳐요. 통과 안 해도 업로드는 막지 않아요
    const CK = ['aicheck'], ckOk = runnerApi >= 151, C = ep && ep.check, ckItems = C && C.items || [], ckBad = ckItems.filter(x => !x.ok && !x.skip), ckGood = ckItems.filter(x => x.ok), ckSkip = ckItems.filter(x => !x.ok && x.skip), ckFix = ckBad.filter(ckCanFix), ckReady = !!fin || subDone;
    const ckOff = off || !!(ep && ep.running);
    const ckBody = () => {
      if (!ckReady || !ckOk || runIn(CK) || !C) return '';
      const cv = out('aibrand', '편집/AI최종.mp4') || out('aisubs', '편집/AI완성.mp4'), vv = cv ? `<div class="pl-ck-vid">${ytVideoBox('plCkVid', ep, cv, '완성본')}</div>` : '';
      if (ep.checkFixing) return `<p class="pl-ck-sum" role="status"><b>고치는 중이에요…</b> ${esc(st(ep.running).name || '')}</p><p class="small">끝나면 고친 항목만 다시 보고 여기에 알려 줘요.</p>`;
      if (C.stale) return vv + '<p class="small"><b>점검한 뒤에 영상이 바뀌었어요.</b> 아래 버튼으로 다시 점검해 주세요.</p>';
      const D = ckDraft(ep), inp = (k, v, lab) => `<input class="pl-input" data-ck="${esc(k)}" maxlength="120" aria-label="${esc(lab)}" value="${esc(D[k] ?? v)}">`;
      const sc = Array.isArray(C.score) ? C.score : [], avg = sc.length ? sc.reduce((t, x) => t + x.n, 0) / sc.length : 0, low = sc.reduce((m, x) => !m || x.n < m.n ? x : m, null);
      const scoreBox = sc.length ? `<section class="pl-sc" aria-label="평가표"><h4>평가 <span class="small">완성본을 본 AI의 예상 점수예요. 실제 조회수와는 다를 수 있어요.</span></h4>
        <table><thead><tr><th scope="col">항목</th><th scope="col">예상 점수</th></tr></thead><tbody>${sc.map(x => `<tr><th scope="row">${esc(x.name)}<small>${esc(x.why)}</small></th><td><b>${x.n}</b>/10</td></tr>`).join('')}<tr class="avg"><th scope="row">평균</th><td><b>${avg.toFixed(1)}</b>/10</td></tr></tbody></table>
        ${low && low.up ? `<p><b>점수를 가장 쉽게 올리는 방법 (${esc(low.name)})</b><br>${esc(low.up)}</p>` : ''}</section>` : runnerApi >= 154 ? '<p class="small">"다시 점검"을 누르면 평가표도 나와요.</p>' : '';
      const vw = Array.isArray(C.view) ? C.view : [], v3 = vw.filter(x => x.t <= 3).pop(), drop = vw.reduce((m, x, i) => { const d = (i ? vw[i - 1].n : 100) - x.n; return !m || d > m.d ? { d, x, from: i ? vw[i - 1].t : 0 } : m; }, null);
      const viewBox = vw.length && v3 ? `<section class="pl-sc" aria-label="가상 시청자 100명"><h4>가상 시청자 100명 <span class="small">처음 보는 사람 100명이라고 치고 AI가 짐작한 수예요. 실제 시청 지속률이 아니에요.</span></h4>
        <p><b>첫 ${v3.t}초에 ${v3.n}명</b>, <b>끝까지 ${vw[vw.length - 1].n}명</b> 남아요.</p>
        <table><thead><tr><th scope="col">여기까지</th><th scope="col">남은 사람</th></tr></thead><tbody>${vw.map(x => `<tr><th scope="row"><button type="button" class="pl-link" data-ck-seek="${+x.t}">${esc(ckTime(x.t))}</button><small>${esc(x.why)}</small></th><td><b>${+x.n}</b>명</td></tr>`).join('')}</tbody></table>
        ${drop && drop.d > 0 ? `<p><b>가장 많이 넘기는 곳: ${esc(ckTime(drop.from))}~${esc(ckTime(drop.x.t))} (${drop.d}명)</b>${drop.x.up ? `<br>${esc(drop.x.up)}` : ''}</p>` : ''}</section>` : '';
      const row = x => `<div class="pl-ck-item"><div class="pl-ck-h"><b>${esc(x.name)}</b>${x.at != null ? `<button type="button" class="pl-link" data-ck-seek="${+x.at}">${esc(ckTime(x.at))} 장면 보기</button>` : ''}</div><p>${esc(x.why)}</p>
        ${(x.subs || []).map(q => `<div class="pl-ck-ed"><span class="small">지금 자막: <s>${esc(String(q.was || '').replace(/\[\[|\]\]/g, ''))}</s></span>${inp('s' + q.i, q.t, '새 자막')}${q.t ? '' : '<span class="small">비워 두면 이 자막을 빼요.</span>'}</div>`).join('')}
        ${x.thumb ? `<div class="pl-ck-ed"><span class="small">${x.intro ? '① ' : ''}썸네일${x.wasThumb ? ` <s>${esc([x.wasThumb.top, x.wasThumb.bot].filter(Boolean).join(' / ').replace(/\[\[|\]\]/g, ''))}</s>` : ''}</span>${inp('top', x.thumb.top, '썸네일 첫 줄')}${inp('bot', x.thumb.bot, '썸네일 둘째 줄')}</div>` : ''}
        ${x.intro ? `<div class="pl-ck-ed"><span class="small">${x.intro ? '② ' : ''}인트로${x.wasIntro ? ` <s>${esc([x.wasIntro.l1, x.wasIntro.l2].filter(Boolean).join(' / ').replace(/\[\[|\]\]/g, ''))}</s>` : ''}</span>${inp('i1', x.intro.l1, '인트로 첫 줄')}${inp('i2', x.intro.l2, '인트로 둘째 줄')}</div>` : ''}
        ${x.title ? `<div class="pl-ck-ed"><span class="small">${x.intro ? '③ ' : ''}위 제목${x.was ? ` <s>${esc([x.was.l1, x.was.l2].filter(Boolean).join(' / ').replace(/\[\[|\]\]/g, ''))}</s>` : ''}</span>${inp('l1', x.title.l1, '위 제목 첫 줄')}${inp('l2', x.title.l2, '위 제목 둘째 줄')}</div>` : ''}
        ${x.sound ? '<p class="small">고치면 소리를 휴대폰에서 듣기 알맞은 크기로 맞춰요.</p>' : ''}
        <div class="pl-ck-f">${x.go ? `<button type="button" class="btn" data-ck-go="${esc(x.go)}">${esc(CK_GO[x.go]?.[1] || '고치러 가기')}</button>` : ''}<button type="button" class="pl-link" data-ck-skip="${esc(x.id)}" ${ckOff ? 'disabled' : ''}>이대로 둘게요</button></div></div>`;
      return `<div class="pl-ck-2">${vv}<div>${ckBad.length ? `<p class="pl-ck-sum"><b>고칠 것 ${ckBad.length}개</b> · 통과 ${ckGood.length}개</p><div class="pl-ck">${ckBad.map(row).join('')}</div>${ckFix.length ? `<button type="button" class="pl-primary" data-ck-fix ${ckOff ? 'disabled' : ''}>${ckFix.length === 1 ? '고치기' : `${ckFix.length}개 한 번에 고치기`}</button><p class="small">위 문구대로 다시 그리고, 고친 항목만 다시 봐요. [[ ]] 안은 강조색이에요.</p>` : ''}`
        : `<p class="pl-ck-sum ok"><b>✓ 올려도 돼요.</b> ${ckSkip.length ? `통과 ${ckGood.length}개 · 이대로 두기 ${ckSkip.length}개` : `${ckGood.length}개 모두 통과했어요.`}</p>`}
        ${ckGood.length || ckSkip.length ? `<details class="pl-peek"><summary>통과한 항목 보기 (${ckGood.length + ckSkip.length})</summary><ul class="pl-ck-ok">${ckGood.map(x => `<li><b>${esc(x.name)}</b> ${esc(x.why)}</li>`).join('')}${ckSkip.map(x => `<li><b>${esc(x.name)}</b> 이대로 두기로 했어요 <button type="button" class="pl-link" data-ck-skip="${esc(x.id)}" data-on="0">되돌리기</button></li>`).join('')}</ul></details>` : ''}${viewBox}${scoreBox}</div></div>`;
    };
    const cCk = { id: 'aicheck', name: '마지막 점검', title: '마지막 점검', run: () => {},
      need: () => !ckReady ? 'ai5' : '',
      body: ckBody,
      desc: !ckReady ? '영상이 완성되면 열려요.' : !ckOk ? '맥 실행기를 업데이트하면 쓸 수 있어요 (151 이상).' : C ? '' : '다 만든 영상을 한 번에 훑어봐요. 맞는 건 그대로 두고, 안 맞는 것만 여기서 바로 고쳐요. (1~3분)',
      btn: () => runIn(CK) ? '실행 멈춤' : ep && ep.checkFixing ? '고치는 중…' : C ? '다시 점검' : '점검 시작',
      attrs: stopOr(CK, 'data-ya-steps="aicheck"'), cls: runIn(CK) ? 'danger' : '',
      hideBtn: () => !ckReady || !ckOk,
      disabled: () => off || !ckReady || busyElse(CK),
      isDone: () => ok('aicheck') && !!C && !C.stale && !ckBad.length, statusLine: runLine(CK),
      result: () => !ep || !ckReady ? '' : errOf(CK) + (runIn(CK) ? ytStepLive(ep, 'aicheck', true) : '') + (C || st('aicheck').status === 'failed' ? logs(CK) : ''),
    };
    // ⑦ 업로드: AI가 쓴 제목 3안(한국어 + 영어판)·설명란·고정 댓글·태그를 칸마다 복사 → YouTube Studio 에 붙여 넣기
    const UP = ['aiupload'], upOk = runnerApi >= 59, U = ep && ep.upload, upDone = ok('aiupload') && !!U;
    const cp = (id, val, rows) => `<div style="display:flex;gap:6px;align-items:flex-start">${rows ? `<textarea class="pl-input" id="${id}" readonly rows="${rows}" style="flex:1;font-size:14px;line-height:1.5">${esc(val)}</textarea>` : `<input class="pl-input" id="${id}" readonly value="${esc(val)}" style="flex:1">`}<button type="button" class="btn" data-up-copy="${id}">복사</button></div>`;
    const upBody = () => !U ? '' : `<div class="pl-ya-form" style="display:grid;gap:12px">
        <div><b>제목</b> <span class="small">(${U.format === 'long' ? '롱폼' : '쇼츠 · 끝에 해시태그 포함'} · 하나 골라 복사)</span>
          <div style="display:grid;gap:8px;margin-top:6px">${(U.titles || []).map((t, i) => `<div style="border:1px solid ${i === U.pick ? 'var(--pc, #ff6b6b)' : 'var(--line)'};border-radius:10px;padding:8px 10px;display:grid;gap:6px">
            <div class="small">${i === U.pick ? '⭐ 추천 · ' : ''}${esc(t.why || '후보 ' + (i + 1))}</div>${cp('plUpT' + i, t.full)}${cp('plUpE' + i, t.fullEn)}</div>`).join('')}</div></div>
        <div><b>설명란</b> <span class="small">(한국어 → 영어 → ${U.format === 'long' ? '챕터' : '기술 단계'} → 출처·사용 구간 → 해시태그)</span>${cp('plUpDesc', U.description, 12)}</div>
        ${U.pinned ? `<div><b>고정 댓글</b>${cp('plUpPin', U.pinned)}</div>` : ''}
        ${(U.tags || []).length ? `<div><b>태그</b> <span class="small">(YouTube Studio → 자세히 보기 → 태그)</span>${cp('plUpTags', U.tags.join(', '))}</div>` : ''}
        <p class="small">Studio 에서: 제목 칸 → 설명 칸 → 썸네일 업로드 → 공개 후 고정 댓글. 출처·사용 구간은 실행기가 자동으로 넣어요.</p></div>`;
    const bgmLinks = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 12px"><b style="font-size:13px">🎵 배경음악 사이트</b><a class="btn ghost" href="https://www.audiolibrary.com.co/" target="_blank" rel="noopener noreferrer">Audio Library ↗</a><a class="btn ghost" href="https://pixabay.com/ko/music/" target="_blank" rel="noopener noreferrer">Pixabay 음악 ↗</a></div>`;
    const c7 = card(10, {
      need: () => !fin ? 'ai8' : '',
      body: () => bgmLinks + (fin ? (upOk ? memoBox('aiupload', '설명란') : '') + upBody() : ''),
      desc: !fin ? '인트로·아웃트로까지 끝나면 열려요.' : !upOk ? '실행기를 업데이트하면 AI가 제목·설명란을 써 줘요. 지금은 최종본과 썸네일만 내려받을 수 있어요.' : upDone ? '복사해서 YouTube Studio 에 붙여 넣으세요. 영상·썸네일도 아래에서 받을 수 있어요.' : 'AI가 이 영상의 장면·자막·썸네일을 보고 제목 3안(한국어 + 영어판), 설명란, 해시태그, 고정 댓글을 써요 (1~2분). 출처와 사용 구간은 자동으로 들어가요.',
      btn: () => runIn(UP) ? '실행 멈춤' : upDone ? '다시 쓰기' : '제목·설명란 만들기',
      attrs: stopOr(UP, 'data-ya-steps="aiupload"'), cls: runIn(UP) ? 'danger' : '',
      hideBtn: () => !fin || !upOk,
      disabled: () => off || !fin || busyElse(UP),
      isDone: () => upDone, statusLine: runLine(UP),
      result: () => fin ? errOf(UP) + (runnerApi >= 19 && runIn(UP) ? ytStepLive(ep, UP[0], true) : '') + `<div class="pl-files">${['편집/AI최종.mp4', '편집/AI썸네일.jpg', '편집/AI인트로.mp4', subDone ? '편집/AI완성.mp4' : '편집/AI스타일본.mp4', '편집/AI아웃트로.mp4'].map(dl).join(' ')}</div>` : '',
    });
    return [cDr, c1, c2, c3, cMk, talk ? c4t : c4, cPic, cMk2, c5, c6, cCk, c7];
  }
  // ===== ④ 1차 편집 · ⑤ 자막 넣기 · ⑥ 2차 편집 · ⑦ 최종 편집안 다운로드 =====
  function ytEditCards(it, ep, off) {
    const names = ['1차 편집', '자막 넣기', '2차 편집', '최종 편집안 다운로드'];
    if (!ep) return names.map((n, i) => ({ id: 'e' + i, name: n, title: n, desc: '앞 단계를 끝내면 열려요.', btn: n, disabled: () => true, isDone: () => false, result: () => '', run: () => {} }));
    const st = id => (ep.steps || []).find(x => x.id === id) || { status: 'todo', outputs: [] }, ok = id => st(id).status === 'done';
    const dlDone = ok('research') && ok('download'), round = ep.round || 0, editing = !!ep.running && ['clip', 'plan', 'rough', 'subs', 'fx', 'script', 'mix'].includes(ep.running);
    const fbNew = (ep.feedbackAt || 0) > (ep.editAt || 0), busyOther = !!ep.running && !editing;
    const EDIT_IDS = ['clip', 'plan', 'rough', 'subs', 'fx', 'mix'];
    const failed = EDIT_IDS.map(st).find(x => x.status === 'failed');
    const pct = Number.isFinite(ep.progress) ? ep.progress : null;
    const runLine = () => editing ? `<b>${pct != null ? pct + '%' : '실행 중…'}</b> · ${esc(YT_STEP_NAME[ep.running] || ep.running)} 하는 중. 끝나면 자동으로 바뀌어요.${pct != null ? `<div style="height:8px;border-radius:99px;background:var(--line);margin-top:6px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--accent,#ff5b5b);transition:width .6s"></div></div>` : ''}` : '';
    const logs = () => `<div class="pl-logs">${EDIT_IDS.map(id => `<button type="button" class="pl-link" data-pl-log="${id}" aria-expanded="${T.logOpen === id}">${esc(YT_STEP_NAME[id])} 로그${T.logOpen === id ? ' 닫기' : ''}</button>`).join('')}</div>${EDIT_IDS.includes(T.logOpen) ? '<pre class="pl-log" id="plLog">불러오는 중…</pre>' : ''}`;
    const redo = !!(T.redo1 && T.redo1[it.key]) && round >= 1;
    const redoBtn = (hint, cls) => round >= 1 && !editing && !ep.running ? `<p class="${cls || 'small'}"><button type="button" class="pl-nav-btn" data-pl-redo1>↺ 1차 편집 다시</button>${hint ? ' ' + esc(hint) : ''}</p>` : '';
    const editResult = r => () => {
      const parts = [];
      if (failed && failed.error && (ep.editRound || 1) === r) parts.push(`<p class="pl-error"><b>${esc(failed.name)}</b> · ${esc(runnerFriendly(failed.error))}</p>`);
      if (round >= r) { const v = ytEditVideo(ep); parts.push(`<p><b>${r}차 편집본이 나왔어요.</b>${v ? ' 아래에서 바로 볼 수 있어요. ' + ytFileLink(ep.ep, { path: v.path }) : ''}</p>`); if (v) parts.push(ytVideoBox('plEdVid' + r, ep, v, v.label)); if (!ep.hasScript) parts.push('<p class="small">아직 자막이 없어서 자막 없이 만들었어요. 다음 \'자막 넣기\'에서 자막을 넣어요.</p>'); }
      parts.push(logs()); return parts.join('');
    };
    const rangesNow = ((ep.sources && ep.sources[0] && ep.sources[0].ranges) || []).join(', ');
    const e1 = {
      id: 'e1', name: '1차 편집', title: '1차 편집',
      desc: !dlDone ? '링크 영상을 먼저 받아 주세요.' : '쓸 구간을 넣으면 고른 스타일로 1차 편집본을 만들어요. 한 구간은 3분까지, 끝에 x0.5 를 붙이면 0.5배 슬로우예요.',
      btn: () => editing && (ep.editRound || 1) === 1 ? '실행 멈춤' : round >= 1 && !redo ? '1차 편집 다시 만들기' : '1차 편집 만들기',
      attrs: () => editing && (ep.editRound || 1) === 1 ? 'data-ya-act="stop"' : `data-ya-act="edit" data-ya-round="1"${round >= 1 && !redo ? ' data-ya-confirm="1차 편집을 다시 만들어요. 계속할까요?"' : ''}`,
      cls: editing && (ep.editRound || 1) === 1 ? 'danger' : '',
      disabled: () => off || !dlDone || busyOther || (editing && (ep.editRound || 1) !== 1),
      isDone: () => round >= 1,
      statusLine: () => (ep.editRound || 1) === 1 ? runLine() : '',
      result: editResult(1),
      body: () => dlDone && !editing ? `<div class="pl-ya-form"><label>쓸 구간 (쉼표로 여러 개 · 슬로우: 0:30-0:34x0.5)<input class="pl-input" data-ya-new="ranges" placeholder="0:30-0:42, 1:05-1:09x0.5" value="${esc(ytPipe.ranges || rangesNow)}"></label><div class="pl-chips"><button type="button" class="pl-chip ${(ytPipe.ranges || rangesNow) === '전체' ? 'on' : ''}" data-ya-allrange>영상 전체 쓰기</button><span class="small">구간을 고르지 않고 영상 전체를 써요 (쇼츠는 앞 3분까지).</span></div></div>` : '',
      run: () => {},
    };
    const e2 = {
      id: 'e2', name: '자막 넣기', title: '자막 넣기',
      desc: round < 1 ? '1차 편집이 끝나면 열려요.' : '영상에 들어갈 한국어 자막을 넣어요. Claude에게 한 번에 받거나, 한 줄씩 직접 써요.',
      btn: '자막 저장',
      attrs: () => 'data-ya-act="draftsave"',
      disabled: () => off || round < 1 || !!ep.running,
      isDone: () => fbNew || (round >= 2 && !fbNew),
      result: () => fbNew ? '<b>자막을 저장했어요.</b> 2차 편집을 누르면 자막이 들어가요.' : '',
      body: () => round >= 1 ? redoBtn('1차 편집본이 마음에 안 들면 눌러요. 구간·스타일을 바꿔 다시 만들 수 있어요.') + ytSubsPanel(ep) : '',
      run: () => {},
    };
    const e3 = {
      id: 'e3', name: '2차 편집', title: '2차 편집',
      desc: round < 1 ? '1차 편집이 끝나면 열려요.' : fbNew || round < 2 ? '다시 편집해요. 제목·선수 태그·점수 도장·원본 소리·배경음악이 들어가요.' : "다시 고치려면 '자막 넣기'에서 자막을 저장하고 누르세요.",
      btn: () => editing && (ep.editRound || 0) >= 2 ? '실행 멈춤' : round >= 2 ? `${round + 1}차 편집 만들기` : '2차 편집 만들기',
      attrs: () => editing && (ep.editRound || 0) >= 2 ? 'data-ya-act="stop"' : `data-ya-act="edit" data-ya-round="${Math.max(round + 1, 2)}"`,
      cls: editing && (ep.editRound || 0) >= 2 ? 'danger' : '',
      disabled: () => off || round < 1 || busyOther || (editing && (ep.editRound || 0) < 2),
      isDone: () => round >= 2 && !fbNew,
      statusLine: () => (ep.editRound || 0) >= 2 ? runLine() : '',
      result: editResult(Math.max(2, ep.editRound || 2)),
      body: () => round >= 1 ? redoBtn('1차 편집본이 마음에 안 들면 눌러요. 구간·스타일을 바꿔 다시 만들 수 있어요.') : '',
      run: () => {},
    };
    const up = st('upload'), upDone = up.status === 'done', has = p => (up.outputs || []).find(o => o.path === p && o.exists);
    const dlLink = (p, label) => `<a class="btn ghost ya-file" href="${RUNNER}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(p)}&dl=1">${esc(label)} ⬇</a>`;
    const e4 = {
      id: 'e4', name: '최종 편집안 다운로드', title: '최종 편집안 다운로드',
      desc: round < 1 ? '편집본이 나오면 열려요.' : '마지막 편집본을 영상 파일·썸네일·제목/설명 파일로 내려받아요. 유튜브에는 YouTube Studio 에서 직접 올리세요.',
      btn: () => ep.running === 'upload' ? '만드는 중…' : !upDone ? '최종 편집안 만들기' : it.idea && S.opened[it.key] ? '올린 영상 주소 남기기' : 'YouTube Studio 열기',
      attrs: () => upDone ? '' : 'data-ya-steps="upload"',
      hideBtn: () => !!(upDone && it.idea && it.idea.publicationCheck),
      disabled: () => off || round < 1 || !!ep.running,
      isDone: () => upDone,
      result: () => {
        if (!upDone) return '';
        const vid = has('업로드/영상.mp4'), th = has('업로드/썸네일.jpg'), tx = has('업로드/업로드.txt'), thSrc = th ? ytSrc(ep, th.path, th.mtime) : '', txKey = tx ? `${tx.path}|${tx.mtime || ''}` : '';
        return `<div class="pl-files">${vid ? dlLink('업로드/영상.mp4', '영상 내려받기') : ''} ${th ? dlLink('업로드/썸네일.jpg', '썸네일') : ''} ${tx ? dlLink('업로드/업로드.txt', '제목·설명·태그') : ''}</div>
          <div class="pl-fin">${vid ? ytVideoBox('plFinVid', ep, vid, '최종 영상', 'none', thSrc) : ''}${th ? `<figure class="pl-th"><img src="${esc(thSrc)}" alt="썸네일" loading="lazy"><figcaption class="small">썸네일</figcaption></figure>` : ''}</div>
          ${tx ? `<div class="pl-uptx"><b class="small">올릴 때 쓸 글 (제목·설명·태그)</b><pre class="pl-up" data-pl-uptxt="${esc(txKey)}">${esc(ytUpTxt.get(ep.ep + '|' + txKey) || '불러오는 중…')}</pre></div>` : ''}`;
      },
      body: () => {
        if (!upDone || !it.idea) return '';
        const done = it.idea.publicationCheck;
        return (done ? `<p class="small">올린 영상: ${doneLink(done)}</p>` : S.opened[it.key] ? urlFormHtml(it.key) : '') +
          `<p class="small"><button type="button" class="pl-link" data-ya-steps="upload" ${ep.running ? 'disabled' : ''}>최종 편집안 다시 만들기</button> (편집본을 다시 만들었으면 눌러 주세요)</p>`;
      },
      run: () => {
        if (!upDone || !it.idea) return;
        if (!S.opened[it.key]) { window.open(WRITE_URL.youtube, '_blank', 'noopener'); S.opened[it.key] = true; save(); repaint('youtube'); return; }
        recordUrl('youtube', it.key, it.idea, it.idea.title);
      },
    };
    return [e1, e3, e4];   // 자막 넣기(e2)는 뺐어요
  }
  // ===== 유튜브 "작업 중" 카드 띠 =====
  const ytThumb = idea => { const v = ytVidOf(ytFirstUrl(idea)); return v ? `https://i.ytimg.com/vi/${v}/mqdefault.jpg` : ''; };
  // 인스타·내 파일은 주소로 그림을 못 가져와서, 받아 둔 원본의 6초 장면을 보여줘요 (아직 안 받았거나 실행기가 꺼져 있으면 예전처럼 🎬)
  const ytCover = i => { const th = ytThumb(i); if (th) return th; const e = ytEp(i); return e && runnerApi >= 110 && (e.steps || []).some(x => x.id === 'download' && x.status === 'done') ? ceFrame(e.ep, 6) : ''; };
  document.addEventListener('error', e => { const t = e.target; if (t && t.matches && t.matches('.pl-wc-img img')) t.outerHTML = '<span class="pl-wc-ph" aria-hidden="true">🎬</span>'; }, true);
  const ytIsWip = i => !i.publicationCheck && !i.ytHidden && (!!i.ytStarted || !!ytEp(i));
  function ytWipList() { return db.ideas.filter(i => ideaPlatform(i) === 'YouTube' && ytCh(i) === ytTab() && ytIsWip(i)).sort((a, b) => (b.ytStarted || b.created || 0) - (a.ytStarted || a.created || 0)); }
  // 카드 상태 색: done 완료(초록) · wip 작업 중(주황, 한 단계라도 했거나·실패했거나·돌아가는 중. 12/29 Daniel) · idle 시작 안 함(회색, 아직 아무 단계도 안 함) · unknown 실행기가 꺼져 모름
  const WIP_ST = { wip: '작업 중', done: '완료', idle: '시작 안 함', unknown: '상태 모름' };
  const ytAiChip = ep => { const a = window.runnerAiText && runnerAiText(ep); return '<i class="b run">실행 중</i>' + (a && a.wait ? `<i class="b gate">${esc(a.wait)}</i>` : '') + (a && a.from ? `<i class="b gate">${esc(a.from)}</i>` : ''); };
  function ytWipStatus(i) {
    const ep = ytEp(i);
    if (ep) {
      const begun = ep.running || !!ep.look || (ep.round || 0) >= 1 || (ep.steps || []).some(x => x.status === 'done' || x.status === 'failed' || x.status === 'running');
      const ok = id => (ep.steps || []).some(x => x.id === id && x.status === 'done'), r = ep.round || 0, fb = (ep.feedbackAt || 0) > (ep.editAt || 0);
      if (AI_CH[ytCh(i)]) {   // AI 작업판 9칸
        const subOk = ok('aisubs') || !!(db.ytSubSkip || {})[ep.ep] || ok('aibrand');
        let an, ak; const af = [true, ok('aidraft') || ok('aicut'), ok('aicut'), ok('aicut') && aiLookOk(ep.look), ok('aistyle'), ok('aistyle'), subOk, subOk, subOk, ok('aibrand'), ok('aithumb'), ok('aibrand') && ok('aithumb')]; an = af.filter(Boolean).length; ak = af.findIndex(x => !x);
        const AN = ['원본 링크', '가안', '1차 컷', '스타일 선택', '스타일 입히기', '동그라미 고치기', '자막·대본·목소리', '사진·밈·효과음', '최종 효과', '인트로·아웃트로', '썸네일', '다운로드'], ab = [];
        if (ytIsTalk(ep)) { af[4] = af[4] && subOk; an = af.filter(Boolean).length; ak = af.findIndex(x => !x); }   // 수다 리액션: 자막은 스타일과 같이 들어가요
        if (ep.running) ab.push(ytAiChip(ep)); else if (ep.keep && ep.keep.hold) ab.push('<i class="b">한도 대기</i>');
        if ((ep.steps || []).some(x => ['research', 'download', 'aicut', 'aistyle', 'aibrand', 'aithumb', ...(ytIsTalk(ep) ? ['aisubs'] : [])].includes(x.id) && x.status === 'failed')) ab.push('<i class="b fail">실패</i>');
        return { st: ep.running ? 'wip' : ak < 0 ? 'done' : begun ? 'wip' : 'idle', html: `${an}/${af.length} 단계 · ${esc(ak < 0 ? '끝' : AN[ak])}${ab.length ? `<span class="pl-wbs">${ab.join('')}</span>` : ''}` };
      }
      const flags = [true, !!ep.look, !!(ep.fxPack || (ep.round || 0) >= 1 || (ok('research') && ok('download'))), ok('research') && ok('download'), r >= 1, fb || r >= 2, r >= 2 && !fb, ok('upload')], n = flags.filter(Boolean).length, k = flags.findIndex(x => !x);
      const nx = k < 0 ? null : { g: { name: YT_PLACEHOLDER[k] } };
      const b = [];
      if (ep.running) b.push(ytAiChip(ep));

      if ((ep.steps || []).some(x => x.status === 'failed')) b.push('<i class="b fail">실패</i>');
      if (ytEditVideo(ep)) b.push('<i class="b vid">▶ 편집본</i>');
      return { st: ep.running ? 'wip' : k < 0 ? 'done' : begun ? 'wip' : 'idle', html: `${n}/${flags.length} 단계 · ${esc(nx ? nx.g.name : '끝')}${b.length ? `<span class="pl-wbs">${b.join('')}</span>` : ''}` };
    }
    return !runnerData ? { st: 'unknown', html: runnerOnline === false ? '실행기 꺼짐 · 상태 모름' : '상태 확인 중' } : { st: 'idle', html: AI_CH[ytCh(i)] ? '1차 컷 전' : '편집 스타일 선택 전' };
  }
  // 유튜브 스튜디오 '조사' 화면에서 고른 영상인지 (목록: outputs/inbox/yt-studio.json, since 뒤에 시작한 작업만)
  function ytFromStudio(i) {
    const st = window.YT_STUDIO; if (!st || !st.ids || !(Number(i.ytStarted) >= st.since)) return false;
    return (String(i.sources || '').match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)[\w-]{11}/g) || []).some(m => st.ids.has(m.slice(-11)));
  }
  // ===== 지속 모드 (실행기 api 182): 고른 영상을 1차 컷까지 저절로 이어서. 순서는 실행기가 기억해요 =====
  const AU = { open: false, sel: null, busy: false };
  const auQ = () => (runnerData && runnerData.auto) || { on: false, items: [] };
  const auOf = i => { const ep = (ytEp(i) || {}).ep; return auQ().items.find(x => x.id === i.id || (ep && x.ep === ep)) || null; };
  const auLive = x => !!x && (x.state === 'wait' || x.state === 'run');
  // 넣을 수 있는 영상: 1차 컷이 아직 없는 쇼츠, 지금 안 도는 것
  function auCan(i) {
    const ep = ytEp(i); if (!AI_CH[ytCh(i)] || ytFormatOf(i) === 'long' || auLive(auOf(i))) return false;
    if (ep) return !ep.running && !(ep.steps || []).some(x => x.id === 'aicut' && x.status === 'done');
    return /^(https?:\/\/|\/|~\/)/m.test(String(i.sources || '').trim());
  }
  function auChip(i) {
    const x = auOf(i); if (!x) return '';
    if (x.state === 'run') return '<i class="b run">지속 모드</i>';
    if (x.state === 'wait') return `<i class="b">${auQ().on ? '지속 모드 대기 ' + (auQ().items.filter(y => y.state === 'wait').indexOf(x) + 1) + '번째' : '지속 모드 멈춤'}</i>`;
    return x.state === 'fail' ? '<i class="b fail">두 번 실패</i>' : '';
  }
  function auHtml(list) {
    if (!runnerData || runnerOnline === false || !list.length) return '';
    if (!(runnerApi >= 182)) return '<div class="pl-au"><b>지속 모드</b><span class="small">실행기를 업데이트하면 쓸 수 있어요. 위의 "실행기 업데이트"를 누르세요.</span></div>';
    const Q = auQ(), n = k => Q.items.filter(x => x.state === k).length, live = n('run') + n('wait'), can = list.filter(auCan), dis = AU.busy ? 'disabled' : '';
    const cnt = [['run', '하는 중'], ['wait', '대기'], ['done', '끝'], ['fail', '실패'], ['hold', '직접 하는 중']].filter(([k]) => n(k)).map(([k, l]) => `${l} ${n(k)}`).join(' · ');
    const line = Q.on && Q.until ? `${kpAi(Q.engine)} 한도에 걸려서 ${kpTime(Q.until)}에 저절로 이어서 해요.` : Q.on ? '1차 컷까지 저절로 이어서 만들어요.' : Q.why ? '' : live ? '멈춰 있어요. 다시 켜면 이어서 해요.' : Q.endedAt && Q.items.length ? '다 끝났어요.' : '고른 영상을 1차 컷까지 저절로 이어서 만들어요.';
    const sel = AU.sel || new Set(), picked = can.filter(i => sel.has(i.id));
    const row = i => `<label class="pl-au-row"><input type="checkbox" data-au-pick="${esc(i.id)}" ${sel.has(i.id) ? 'checked' : ''}><span>${esc(i.title)}</span><span class="small">${ytEp(i) ? '가안' + ((ytEp(i).steps || []).some(x => x.id === 'aidraft' && x.status === 'done') ? ' 끝남' : ' 전') : '시작 안 함'}</span></label>`;
    const begun = can.filter(i => ytEp(i)), fresh = can.filter(i => !ytEp(i));
    const waits = Q.items.filter(x => x.state === 'wait');
    return `<div class="pl-au ${Q.on ? 'on' : ''}"><div class="pl-au-h"><b>지속 모드 ${Q.on ? '켜짐' : '꺼짐'}</b><span class="small">${line}${cnt ? ` ${cnt}` : ''}</span><span class="pl-au-btns">${Q.on ? `<button type="button" class="btn small" data-au="off" ${dis}>멈추기</button>` : live ? `<button type="button" class="btn small primary" data-au="on" ${dis}>다시 켜기</button>` : ''}${can.length ? `<button type="button" class="btn small ${live || AU.open ? '' : 'primary'}" data-au="open" aria-expanded="${AU.open}">${AU.open ? '닫기' : '영상 고르기'}</button>` : ''}</span></div>
      ${!Q.on && Q.why ? `<p class="pl-error" role="alert">${esc(Q.why)} 해결한 뒤 "다시 켜기"를 누르면 이어서 해요.</p>` : ''}
      ${kpRows(list)}
      ${AU.open ? `<div class="pl-au-pick" id="plAuPick"><p class="small">${runnerApi >= 184 ? '가안은 AI가 비교해서 골라요. 한도에 걸리면 풀리는 시각에 이어서 해요.' : '가안은 1번으로 골라요.'} 동시에 2개까지 돌고, 실패하면 한 번 더 해 본 뒤 다음 영상으로 가요. 그동안 다른 영상은 직접 고쳐도 돼요.</p>
        ${begun.length ? `<b class="small">시작한 영상 ${begun.length}개</b>${begun.map(row).join('')}` : ''}${fresh.length ? `<b class="small">아직 시작 안 한 영상 ${fresh.length}개</b>${fresh.map(row).join('')}` : ''}
        </div><p><button type="button" class="btn primary" data-au="add" ${picked.length && !AU.busy ? '' : 'disabled'}>${picked.length ? `${picked.length}개 돌리기` : '영상을 골라 주세요'}</button></p>
        ${waits.length ? `<div class="pl-au-pick" id="plAuWait"><b class="small">기다리는 영상 ${waits.length}개</b>${waits.map(x => `<div class="pl-au-row"><span>${esc(x.title)}</span><button type="button" class="pl-link" data-au-out="${esc(x.id)}">빼기</button></div>`).join('')}</div>` : ''}` : ''}</div>`;
  }
  async function auDo(p, body, msg) {
    if (AU.busy) return; AU.busy = true; repaint('youtube', true);
    try { const r = await runnerFetch(p, body); if (runnerData) runnerData.auto = r.auto; if (msg) toast(msg(r)); await runnerRefresh(); }
    catch (e) { toast(e.message); }
    finally { AU.busy = false; repaint('youtube', true); }
  }
  document.addEventListener('change', e => {
    const c = e.target.closest && e.target.closest('[data-au-pick]'); if (!c) return;
    const s = AU.sel || (AU.sel = new Set()); if (c.checked) s.add(c.dataset.auPick); else s.delete(c.dataset.auPick);
    repaint('youtube', true);
  });
  document.addEventListener('click', e => {
    const out = e.target.closest && e.target.closest('[data-au-out]'); if (out) { auDo('/auto/remove', { ids: [out.dataset.auOut] }); return; }
    const b = e.target.closest && e.target.closest('[data-au]'); if (!b || b.disabled) return;
    const act = b.dataset.au, list = ytWipList();
    if (act === 'open') { AU.open = !AU.open; if (AU.open) AU.sel = new Set(list.filter(i => auCan(i) && ytEp(i)).map(i => i.id)); repaint('youtube', true); return; }   // 시작해 둔 영상은 미리 골라 둬요
    if (act === 'on' || act === 'off') { auDo('/auto', { on: act === 'on' }, () => act === 'on' ? '지속 모드를 다시 켰어요.' : '지금 하던 단계만 마치고 멈춰요.'); return; }
    if (act !== 'add') return;
    const items = list.filter(i => AU.sel && AU.sel.has(i.id) && auCan(i)).map(i => { const ep = ytEp(i) || {};
      return { id: i.id, ep: ep.ep || '', title: i.title, note: i.note || '', channel: ytCh(i), resub: !!i.ytResub, brief: i.ytBrief || '',
        urls: String(i.sources || '').split(/\n+/).map(x => x.trim()).filter(x => /^(https?:\/\/|\/|~\/)/.test(x)).slice(0, 5),
        vtype: (ytPipe.vtypeIdea === i.id && ytPipe.vtype) || ep.vtype || 'highlight', target: ytPipe.targetIdea === i.id && ytPipe.target != null ? ytPipe.target : ep.target || 0 }; });
    if (!items.length) return;
    AU.open = false; AU.sel = null; auDo('/auto/add', { items }, r => `${r.added}개를 1차 컷까지 이어서 만들어요.`);
  });
  // 도는 일·예약한 수정·한도 대기·막 끝난 1차 컷 (실행기 api 184, /status 의 keep)
  const kpTime = t => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return (today ? '' : `${d.getMonth() + 1}/${d.getDate()} `) + d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }); };
  const kpAi = k => ({ claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }[k] || 'AI');
  function kpRows(list) {
    if (!(runnerApi >= 184)) return '';
    const all = [...new Set(list.map(i => ytEp(i)).filter(e => e && e.keep))], nm = (e, id) => esc(((e.steps || []).find(x => x.id === id) || {}).name || id), rows = [];
    const b = (k, e, t, x = '') => `<button type="button" class="pl-link" data-kp="${k}" data-ep="${esc(e.ep)}" ${x}>${t}</button>`;
    for (const e of all) if (e.running) rows.push(['run', '도는 중', e, `${nm(e, e.running)}${e.progress != null ? ` ${e.progress}%` : ''}`, '']);
    for (const e of all) if (!e.running && e.keep.hold) rows.push(['hold', '한도 대기', e, `${kpTime(e.keep.hold.until)}에 ${nm(e, e.keep.hold.step)}부터 이어서`, b('unhold', e, '취소')]);
    for (const e of all) e.keep.pend.forEach((x, i) => rows.push([e.keep.pendPause ? 'err' : 'wait', e.keep.pendPause ? '쉬는 예약' : '예약한 수정', e, esc(x.name), (e.keep.pendPause && !i ? b('resume', e, '이어서') + ' ' : '') + b('drop', e, '빼기', `data-id="${esc(x.id)}"`)]));
    for (const e of all) if (e.keep.pendErr) rows.push(['err', '예약 실패', e, esc(e.keep.pendErr.slice(0, 140)), b('seen', e, '확인')]);
    for (const x of auQ().items) { const e = x.state === 'done' && all.find(q => q.ep === x.ep); if (!e || e.running || (e.steps || []).some(q => q.id === 'aistyle' && q.status !== 'todo')) continue;
      rows.push(['done', '1차 컷 완성', e, e.keep.pick ? `<span title="${esc(e.keep.pick.why)}">AI가 가안 ${e.keep.pick.i + 1}번을 골랐어요${e.keep.pick.why ? ': ' + esc(e.keep.pick.why) : ''}</span>` : '고른 가안대로 만들었어요.', '']); }
    return rows.length ? `<ul class="kp-l">${rows.map(([k, t, e, x, a]) => `<li class="k-${k}"><i>${t}</i><button type="button" class="kp-t" ${e.ideaId ? `data-pl-wip="${esc(e.ideaId)}"` : 'disabled'}>${esc(e.title)}</button><span class="small">${x}</span><span class="kp-a">${a}</span></li>`).join('')}</ul>` : '';
  }
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-kp]'); if (!t || t.disabled) return; const k = t.dataset.kp, ep = t.dataset.ep; t.disabled = true;
    runnerFetch('/keep', k === 'drop' ? { drop: { ep, id: t.dataset.id } } : { [k]: ep }).then(() => runnerRefresh()).catch(err => { t.disabled = false; toast(err.message); });
  });
  function ytWipHtml(curId) {
    const list = ytWipList(), studio = list.filter(ytFromStudio), rest = list.filter(i => !studio.includes(i));
    const stat = new Map(list.map(i => [i.id, ytWipStatus(i)])), cnt = k => [...stat.values()].filter(x => x.st === k).length;
    const legend = Object.keys(WIP_ST).filter(cnt).map(k => `<span class="pl-wst s-${k}">${WIP_ST[k]} ${cnt(k)}</span>`).join('');
    const card = i => { const th = ytCover(i), fromSt = studio.includes(i), { st, html } = stat.get(i.id);
      return `<div class="pl-wc s-${st} ${i.id === curId ? 'on' : ''}${fromSt ? ' st' : ''}"><button type="button" class="pl-wc-main" data-pl-wip="${esc(i.id)}" ${i.id === curId ? 'aria-current="true"' : ''}><span class="pl-wc-img">${th ? `<img src="${esc(th)}" alt="" loading="lazy" draggable="false">` : '<span class="pl-wc-ph" aria-hidden="true">🎬</span>'}<span class="pl-wst s-${st}">${WIP_ST[st]}</span></span>${fromSt ? '<span class="pl-wc-from">📈 스튜디오 리서치</span>' : ''}<span class="pl-wc-t">${esc(i.title)}</span><span class="pl-wc-s">${html}${auChip(i) ? `<span class="pl-wbs">${auChip(i)}</span>` : ''}</span></button><button type="button" class="pl-wc-x" data-pl-wiphide="${esc(i.id)}" aria-label="완전히 지우기" title="완전히 지우기">×</button>${st === 'wip' && window.runnerAiPick ? runnerAiPick(ytEp(i)) : ''}</div>`; };
    // 손댄 영상을 맨 위에 모아요: 작업 중(돌아가는 것 먼저) → 완료 → 스튜디오 리서치 → 시작 안 함. 스튜디오에서 온 카드는 어디 있든 배지가 붙어요
    const run = i => (ytEp(i) || {}).running ? 0 : 1, is = (l, ...k) => l.filter(i => k.includes(stat.get(i.id).st));
    const wip = is(list, 'wip').sort((a, b) => run(a) - run(b)), done = is(list, 'done'), stNew = is(studio, 'idle', 'unknown'), restNew = is(rest, 'idle', 'unknown');
    const group = (l, head, cls = '') => l.length ? `<div class="pl-wc-group ${cls}">${head}</div>${l.map(card).join('')}` : '';
    const groups = group(wip, `<b>작업 중 ${wip.length}개</b><span>한 단계라도 진행한 영상</span>`, 'wip') + group(done, `<b>완료 ${done.length}개</b>`, 'done') + (stNew.length ? group(stNew, `<b>📈 ${esc(window.YT_STUDIO.label)} ${stNew.length}개</b><span>${esc(window.YT_STUDIO.sub)}</span>`, 'st') : '') + (wip.length || done.length || stNew.length ? group(restNew, `<b>${restNew.some(i => stat.get(i.id).st === 'unknown') ? '그 밖의 작업' : '아직 시작 안 함'} ${restNew.length}개</b>`) : restNew.map(card).join(''));
    const pubs = db.ideas.filter(i => ideaPlatform(i) === 'YouTube' && ytCh(i) === ytTab() && i.publicationCheck);
    const pubHtml = pubs.length ? `<details class="pl-wpub"><summary>올린 영상 ${pubs.length}개</summary><ul>${pubs.map(i => { const u = typeof i.publicationCheck === 'string' ? i.publicationCheck : (i.publicationCheck && i.publicationCheck.url) || ''; return `<li>${/^https?:/.test(u) ? `<a class="pl-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(i.title)} ↗</a>` : esc(i.title)}</li>`; }).join('')}</ul></details>` : '';
    const gone = ytGoneList().filter(x => ytCh(x.idea) === ytTab());
    const goneHtml = gone.length ? `<details class="pl-wpub"><summary>🗑 지운 영상 ${gone.length}개</summary><ul class="pl-gone">${gone.map(x => `<li><span>${esc(x.idea.title || '제목 없음')}</span><button type="button" class="btn small" data-yt-restore="${esc(x.id)}">복구해</button></li>`).join('')}</ul></details>` : '';
    const stale = typeof runnerStale !== 'undefined' && runnerStale ? `<p class="pl-error" role="alert"><b>맥 실행기에 새 버전이 들어와 있어요.</b> 다시 켜야 새 기능(내 영상 올리기 등)이 돼요. ${runnerStale.api >= 15 ? '<button type="button" class="pl-link" data-pl-ytrestart>실행기 다시 켜기</button>' : '이번 한 번만 맥에서 <code>~/Desktop/유투브/실행기/자동실행 켜기.command</code> 를 더블클릭하세요. 다음부터는 여기 버튼으로 돼요.'}</p>` : '';
    return stale + `<div class="pl-wip" aria-label="작업 중인 영상"><div class="pl-wip-h"><b>작업 목록 ${list.length}개</b>${legend}${runnerApi >= 20 ? '<button type="button" class="pl-wip-reset" data-pl-ytupdate title="GitHub 의 최신 실행기 파일을 맥에 받고 다시 켜요">실행기 업데이트</button>' : ''}<button type="button" class="pl-wip-reset" data-pl-ytreset title="유튜브 작업 기록을 모두 지워요 (영상 파일은 휴지통으로)">유튜브 초기화</button>${list.length ? '' : '<span class="small">작업 중인 영상이 없어요. 링크를 넣어 시작하세요.</span>'}</div>${auHtml(list)}<div class="pl-wip-row" id="plWipRow" data-ch="${ytTab()}"><button type="button" class="pl-wc pl-wc-new" data-pl-ytchange>＋ 새 링크로 시작</button>${groups}</div>${pubHtml}${goneHtml}</div>`;
  }
  // 이 브라우저의 기록 지우기 (× 와 '유튜브 초기화'가 같이 써요): 주제 + 그 주제의 YouTube 글·초안 + 선택·열림·단계 기록
  function ytCleanLocal(ids) {
    const idset = new Set(ids), keys = new Set(ids.map(id => 'y:' + id));
    ytGoneAdd(db.ideas.filter(x => idset.has(x.id)));   // 지운 기록: '복구해'를 누를 때까지 안 돌아와요
    const gone = new Set(db.posts.filter(p => idset.has(p.ideaId) && p.channel === 'youtube').map(p => p.id));
    gone.forEach(pid => { try { clearTimeout(draftTimer); draftDel(pid); } catch (_) {} delete S.opened[pid]; });
    db.posts = db.posts.filter(p => !gone.has(p.id));
    db.ideas = db.ideas.filter(x => !idset.has(x.id));
    const sel = S.sel.youtube;
    if (sel && (idset.has(sel.ideaId) || gone.has(sel.postId))) S.sel.youtube = { empty: true };
    keys.forEach(k => { delete S.opened[k]; });
    for (const m of Object.values(T)) if (m && typeof m === 'object' && !Array.isArray(m)) keys.forEach(k => { if (k in m) delete m[k]; });
    if (idset.has(ytPipe.ideaId)) ytPipe.ideaId = '';
    if (idset.has(ytPipe.lookIdea)) { ytPipe.look = ''; ytPipe.lookIdea = ''; }
    if (idset.has(ytPipe.fxIdea)) { ytPipe.fxPack = ''; ytPipe.fxIdea = ''; ytPipe.fxTimes = null; ytPipe.fxLabels = null; }
    if (idset.has(T.ytPick)) T.ytPick = '';
    T.ytSkipAdopt = false;
  }
  // 작업 중 카드의 ×: 실행기의 영상 폴더(휴지통으로) + 이 브라우저의 소재·선택·초안 기록을 모두 지운다
  let ytPurging = false;
  async function ytWipPurge(id) {
    const idea = db.ideas.find(x => x.id === id); if (!idea || ytPurging) return;
    ytPurging = true;
    try {
      let msg = '지웠어요. 영상 파일은 휴지통에 있어요.';
      let eps = null, api = 0;
      if (auQ().items.some(x => x.id === id)) { try { await runnerFetch('/auto/remove', { ids: [id] }); } catch (_) {} }   // 지속 모드에서 기다리던 것도 빼요
      try { const h = await runnerFetch('/health'); api = Number.isInteger(h.api) ? h.api : 0; } catch (_) { api = -1; }   // -1 = 실행기 꺼짐
      if (api >= 7) {
        try { eps = ((await runnerFetch('/status')).episodes || []).filter(e => e.ideaId === id); }
        catch (e) { toast('지우지 못했어요: ' + e.message + ' (다시 눌러 보세요)'); return; }
        for (const e of eps) {
          try { await runnerFetch('/episode/delete', { ep: e.ep }); }
          catch (er) { toast('지우지 못했어요: ' + er.message + ' (다시 눌러 보세요)'); return; }
        }
        if (runnerData && runnerData.episodes) runnerData.episodes = runnerData.episodes.filter(e => e.ideaId !== id);
      } else {
        msg = '지웠어요. 다시 안 나와요. 실행기가 꺼져 있어서 맥의 영상 파일만 바탕화면 유투브/에피소드 에 남아 있어요.';
      }
      ytCleanLocal([id]);
      save(); persist(); render(); toast(msg);
    } finally { ytPurging = false; }
  }
  // '유튜브 초기화': 유튜브 작업 기록 전부(세 채널) — 실행기의 영상·하이라이트 폴더는 휴지통 한 폴더로, 이 브라우저의 기록은 지움. 블로그·인스타 등은 그대로
  async function ytResetAll() {
    if (ytPurging) return;
    const nWip = db.ideas.filter(i => ideaPlatform(i) === 'YouTube' && ytIsWip(i)).length;
    if (!confirm(`유튜브 작업 기록을 모두 지울까요?\n작업 중 영상 ${nWip}개와 하이라이트 찾기 기록이 지워져요. 맥의 영상 파일은 휴지통으로 가요.\n블로그·인스타 등 다른 기록은 그대로예요.`)) return;
    ytPurging = true;
    try {
      const ids = db.ideas.filter(i => ideaPlatform(i) === 'YouTube' && (i.ytStarted || i.ytHidden || i.publicationCheck || ytEp(i)
        || db.posts.some(p => p.ideaId === i.id && p.channel === 'youtube'))).map(i => i.id);
      let msg, api = 0, res = null;
      try { const h = await runnerFetch('/health'); api = Number.isInteger(h.api) ? h.api : 0; } catch (_) { api = -1; }
      if (api >= 9) {
        try { res = await runnerFetch('/reset', { scope: 'youtube' }); }
        catch (e) { toast('초기화하지 못했어요: ' + e.message); return; }   // 409·오류면 여기 기록은 하나도 안 바꿔요
        runnerData = Object.assign({}, runnerData || {}, { episodes: [] });
        msg = res && res.trashed ? `초기화했어요. 영상 파일은 휴지통 '${res.trashed.split('/').pop()}' 폴더에 있어요.` : '초기화했어요. 옮길 영상 파일은 없었어요.';
      } else {
        msg = api === -1 ? '이 화면의 기록만 지웠어요. 실행기가 꺼져 있어서 맥의 영상 파일은 그대로예요. 지운 카드는 다시 안 나와요.'
          : '이 화면의 기록만 지웠어요. 실행기가 옛 버전이라 맥의 영상 파일은 그대로예요. 실행기를 새로 켠 뒤 다시 초기화를 눌러 주세요.';
      }
      ytCleanLocal(ids);
      S.sel.youtube = { empty: true }; ytPipe.ideaId = ''; T.view.youtube = null; T.err.youtube = '';
      try { if (typeof window.ytHighlightReset === 'function') window.ytHighlightReset(); } catch (_) {}
      save(); persist(); render(); toast(msg);
    } finally { ytPurging = false; }
  }
  function selectYt(id) { const idea = db.ideas.find(i => i.id === id); if (!idea) return; ytPick(id); S.sel.youtube = { ideaId: id }; T.ytPick = id; save(); }

  // ===== Instagram: 싱부부 인스타툰 단계 =====

  // ===== 인스타 그림 (ChatGPT Codex) — 세 계정 공통 단계 =====
  const CXI = () => window.CodexImg;
  function postOpts(c, it) {
    const p = it.post; if (!p || p.status !== 'approved') return null;
    const a = igOf(p), lang = (IG_BY_ID[a] || {}).lang, pc = CXI().postCards(a, lang, p.title, igName(a), p.body);
    if (!pc.cards.length) return null;
    return { c, account: a, projectId: p.id, lang, title: p.title, item: p, save: () => persist(), cards: pc.cards };
  }
  function toonOpts(pr) {
    if (!pr || !pr.cards || !pr.cards.length) return null;
    return { c: 'insta', account: 'insta-sing', projectId: pr.id, lang: 'ko', title: pr.title || '싱부부', item: pr, save: () => window.InstaToon.flush(),
      cards: pr.cards.map(cd => ({
        label: cd.top || String(cd.scene || '').slice(0, 24),
        scene: [cd.scene || cd.top, cd.artNote ? 'Expression / props / composition: ' + cd.artNote : '', 'Draw this card as ONE full-image scene (a single panel, not a multi-panel page).'].filter(Boolean).join('. '),
        text: [{ role: 'top caption', text: cd.top }, { role: 'speech bubble', text: cd.dialogue }, { role: 'bottom caption', text: cd.bottom }].filter(t => String(t.text || '').trim()),
      })) };
  }
  function codexArtStep(c, getOpts, extra, alsoDone) {
    return {
      id: 'art', name: '그림', title: '그림 만들기 (Codex)',
      desc: 'ChatGPT Codex가 카드마다 그림을 그려요 (말풍선·글자까지). 그림체를 고르고 큰 버튼을 누르세요. 마음에 안 드는 카드만 다시 그릴 수 있어요.',
      btn: it => CXI().btnLabel(getOpts(it)), disabled: it => CXI().btnDisabled(getOpts(it)),
      isDone: it => { const o = getOpts(it); return !!o && o.cards.length > 0 && (CXI().doneCount(o) >= o.cards.length || !!(alsoDone && alsoDone(it, o))); },
      result: it => { const o = getOpts(it); if (!o) return ''; const n = CXI().doneCount(o); return n ? `<b>${n}/${o.cards.length}장</b> 그림 준비됨` : ''; },
      body: it => { const o = getOpts(it); return (o ? CXI().panel(o) : '<p class="pl-note">먼저 앞 단계를 끝내 주세요. (승인된 원고가 있어야 카드가 나뉘어요)</p>') + (extra ? extra(it) : ''); },
      run: it => CXI().drawAll(getOpts(it)),
    };
  }
  window.addEventListener('cx-change', () => repaint());

  function toonItem() {
    const IT = window.InstaToon, pr = IT && IT.current();
    return { c: 'insta', toon: pr, key: pr ? 't:' + pr.id : '', title: pr ? (pr.title || pr.raw.slice(0, 24) || '제목 없는 이야기') : '' };
  }
  const toonCount = p => (p && p.cards ? p.cards.length : 0);
  function toonCaption(p) {
    if (p.caption != null) return p.caption;
    return `${p.title || '이번 편'}\n\n#싱부부의외노자일기 #인스타툰 #싱가포르 #외노자`;
  }
  const pngMode = it => (it.toon && it.toon.pngMode) || 'codex';
  function toonSteps() {
    const IT = window.InstaToon;
    const need = (it, fn) => it.toon ? fn(it.toon) : '';
    return [
      { id: 'story', name: '기획', title: '기획 · 중심단어', desc: '중심단어 하나를 적으면 그림툰 기획안 4개가 나와요. 하나 고르고 승인하면 컷 대본 1차 가안이 바로 만들어져요.',
        noBtn: true,
        isDone: it => !!(it.toon && toonCount(it.toon)),
        result: it => need(it, p => toonCount(p) ? `<b>${esc(p.title || '')}</b> · 컷 ${toonCount(p)}장${p.generation ? ' · ' + esc(p.generation) : ''}` : ''),
        body: it => (window.FNPlan ? FNPlan.body('toon') : '') + `<details class="pl-peek"><summary>또는 겪은 일을 직접 적어서 컷 대본 만들기</summary><div class="it pl-it"><label class="it-field"><span>제목</span><input id="itTitle" data-it-field="title" maxlength="120" placeholder="예: 퇴근길에 쇼피를 켰다가" value="${IT.safe(it.toon?.title || '')}"></label>
          <label class="it-field"><span>겪은 일을 순서대로 적어주세요</span><textarea id="itStory" data-it-field="raw" maxlength="12000" placeholder="오늘 무슨 일이 있었는지, 누가 무슨 말을 했는지, 마지막에 어떤 기분이 들었는지 편하게 적어주세요.">${IT.safe(it.toon?.raw || '')}</textarea></label></div>
          <button type="button" class="pl-primary again" data-pl-storygen ${IT.state.busy ? 'disabled' : ''}>${IT.state.busy ? '컷 대본 만드는 중…' : it.toon && toonCount(it.toon) ? '컷 대본 다시 만들기' : '컷 대본 만들기'}</button></details>`,
        run: () => {} },
      { id: 'cards', name: '컷 대본', title: '컷 대본 다듬기', desc: '컷마다 위 문장·장면·대사·아래 문장을 고치세요. 다 괜찮으면 그림 단계로 가요.',
        btn: '다 오케이, 그림 작업으로', disabled: it => !it.toon || !toonCount(it.toon),
        isDone: it => !!(it.toon && it.toon.approvedAt && it.toon.stage === 'art'),
        result: it => need(it, p => p.approvedAt && p.stage === 'art' ? `<b>✓ 컷 ${toonCount(p)}장 확정</b>` : toonCount(p) ? `컷 ${toonCount(p)}장 · 확정 전` : ''),
        body: it => it.toon && toonCount(it.toon) ? `<div class="it pl-it"><div class="it-board"><div class="it-grid">${it.toon.cards.map(IT.cardMarkup).join('')}</div></div><div class="it-actions"><button type="button" class="it-button it-button-quiet" data-it="add-card">＋ 컷 추가</button></div></div>` : '<p class="pl-note">먼저 이야기 단계에서 컷 대본을 만들어 주세요.</p>',
        run: () => IT.approve() },
      Object.assign(codexArtStep('insta', it => it.toon && it.toon.stage === 'art' ? toonOpts(it.toon) : null,
        it => it.toon && it.toon.stage === 'art' ? `<details class="pl-peek"><summary>예전 방식 · 구글 Flow로 직접 만들 때</summary><p class="small">Flow에서 컷마다 그림을 만들고, 다음 단계의 "말풍선 직접 넣기"에서 카드 칸에 끌어다 놓으면 대사·문장이 글자로 얹혀요.</p><p><a class="it-link" href="./assets/singbubu-logo.png" download="싱부부-기준이미지.png">기준 이미지 저장</a> · <a class="it-link" href="https://labs.google/fx/tools/flow" target="_blank" rel="noopener noreferrer">구글 Flow 열기 ↗</a> · <button type="button" class="pl-link" data-pl-copybrief>그림 요청서 전체 복사</button></p></details>` : '',
        (it, o) => (it.toon.imgDone || 0) >= o.cards.length), { desc: 'ChatGPT Codex가 컷마다 그림을 그려요 — 말풍선과 한국어 대사까지 그림 안에 그려 줘요. 그림체를 고르고 큰 버튼을 누르세요.' }),
      { id: 'png', name: 'PNG 저장', title: it => pngMode(it) === 'bubble' ? 'PNG로 합성해 저장 (말풍선 직접 넣기)' : 'PNG로 모아 저장',
        desc: it => pngMode(it) === 'bubble' ? '그림을 직접 넣으면 대사와 문장이 위에 얹혀요. 버튼을 누르면 컷마다 PNG 파일이 저장돼요.' : 'Codex가 글자까지 그렸어요. 고른 그림을 컷 순서대로 파일로 저장해요.',
        btn: it => pngMode(it) === 'bubble' ? '전체 PNG 저장' : '고른 그림 전체 저장',
        disabled: it => !it.toon || (pngMode(it) === 'bubble' ? !(it.toon.imgDone > 0) : !(toonOpts(it.toon) && CXI().doneCount(toonOpts(it.toon)) > 0)),
        isDone: it => !!(it.toon && it.toon.pngAt),
        result: it => need(it, p => p.pngAt ? `<b>✓ PNG ${p.pngCount || ''}장 저장</b> · ${relative(p.pngAt)}` : ''),
        body: it => {
          if (!it.toon || it.toon.stage !== 'art') return '';
          const m = pngMode(it), chips = `<div class="pl-chips" role="group" aria-label="저장 방식"><button type="button" class="pl-chip ${m === 'codex' ? 'on' : ''}" data-pl-pngmode="codex">Codex 그림 그대로</button><button type="button" class="pl-chip ${m === 'bubble' ? 'on' : ''}" data-pl-pngmode="bubble">말풍선 직접 넣기</button></div>`;
          if (m === 'bubble') return chips + `<p><button type="button" class="pl-nav-btn" data-pl-cx2old>Codex 그림을 아래 칸으로 가져오기</button></p><div class="it pl-it">${IT.artGrid(it.toon)}</div>`;
          const o = toonOpts(it.toon); return chips + (o ? `<p class="pl-note"><b>${CXI().doneCount(o)}/${o.cards.length}장</b> 고름 · 그림 단계에서 카드별로 다른 버전을 고를 수 있어요.</p>${CXI().gallery(o)}` : '');
        },
        run: it => {
          if (pngMode(it) === 'bubble') return IT.saveAll();
          const p = it.toon;
          return CXI().downloadAll(toonOpts(p)).then(n => { if (n) { p.pngAt = Date.now(); p.pngCount = n; IT.flush(); } });
        } },
      { id: 'upload', name: '캡션·업로드', title: '캡션 쓰고 인스타에 올리기', desc: '캡션을 복사하고 인스타를 열어요. 저장한 PNG를 순서대로 올리고, \'AI 정보\' 표시를 켜세요.',
        btn: it => it.toon && uploaded(it.key, null) ? '주소 남기기' : '캡션 복사 · 인스타 열기', disabled: it => !it.toon,
        hideBtn: it => !!(it.toon && it.toon.publicationCheck),
        isDone: it => !!(it.toon && it.toon.publicationCheck),
        result: it => need(it, p => p.publicationCheck ? `<b>${doneLink(p.publicationCheck)}</b>` : uploaded(it.key, null) ? '올리는 중 · 올린 뒤 아래에 주소를 남겨 주세요' : ''),
        body: it => !it.toon ? '' : `<label class="pl-own"><span>캡션</span><textarea class="pl-answer" data-pl-caption rows="5">${esc(toonCaption(it.toon))}</textarea></label>${uploaded(it.key, null) && !it.toon.publicationCheck ? urlFormHtml(it.key) : ''}`,
        run: it => {
          const p = it.toon;
          if (p.publicationCheck) return;
          if (!uploaded(it.key, null)) {
            const pending = copyText(toonCaption(p)); window.open(WRITE_URL.insta, '_blank', 'noopener');
            pending.then(ok => { S.opened[it.key] = true; save(); toast(ok ? '캡션을 복사했고 인스타를 열었어요.' : '복사가 안 됐어요. 캡션 칸을 직접 복사해 주세요.'); repaint('insta'); });
            return;
          }
          try { p.publicationCheck = readUrl(it.key); T.err.insta = ''; log('인스타툰 게시 확인: ' + it.title); IT.flush(); toast('주소를 남겼어요. 한 편 끝!'); } catch (e) { T.err.insta = e.message; }
          repaint('insta');
        } },
    ];
  }

  // ===== 인스타 영상(릴스): 기획 → 1차 가안 → 영상 만들기 → 업로드 (데이터·기획 화면은 fieldnote-plan.js) =====
  const FLOW_URL = 'https://labs.google/fx/tools/flow';
  // 컷마다 첫 장면 그림 (ChatGPT Codex) → Flow '프레임으로 영상 만들기'의 첫 장면으로 쓴다. 글자는 넣지 않는다 (자막은 편집 때 얹음)
  function reelOpts(r) {
    if (!r || !r.approvedAt || !r.shots.length) return null;
    return { c: 'insta', account: 'insta-sing', projectId: r.id, lang: 'ko', title: r.title, item: r, save: () => persist(), aspect: '9:16',
      cards: r.shots.map((x, i) => ({ label: `컷 ${i + 1} · ${String(x.see || '').slice(0, 24)}`,
        scene: [x.prompt, x.see ? 'Scene (Korean note): ' + x.see : '', 'This image is the FIRST FRAME of a short vertical video clip: one still moment, photorealistic, NO text, NO captions, NO speech bubbles.'].filter(Boolean).join(' '), text: [] })) };
  }
  function reelItem() { const r = window.FNPlan && FNPlan.current(); return { c: 'insta', reel: r, key: r ? 'r:' + r.id : '', title: r ? r.title : '' }; }
  function reelSteps() {
    const need = (it, fn) => it.reel ? fn(it.reel) : '';
    const fld = (r, f, label, rows) => `<label class="pl-own"><span>${label}</span>${rows ? `<textarea class="pl-answer" rows="${rows}" data-fp-reel="${f}">${esc(r[f] || '')}</textarea>` : `<input class="pl-input" data-fp-reel="${f}" value="${esc(r[f] || '')}">`}</label>`;
    const sfld = (i, x, f, label, rows) => `<label class="pl-own"><span>${label}</span>${rows ? `<textarea class="pl-answer" rows="${rows}" data-fp-shot="${i}:${f}">${esc(x[f] || '')}</textarea>` : `<input class="pl-input" data-fp-shot="${i}:${f}" value="${esc(x[f] || '')}">`}</label>`;
    return [
      { id: 'plan', name: '기획', title: '기획 · 중심단어', desc: '중심단어 하나를 적으면 영상 기획안 4개가 나와요. 하나 고르고 승인하면 컷 대본과 AI 영상 프롬프트(1차 가안)가 바로 만들어져요.',
        noBtn: true, isDone: it => !!it.reel, result: it => need(it, r => `<b>“${esc(r.hook)}”</b> · ${r.shots.length}컷`),
        body: () => window.FNPlan ? FNPlan.body('reel') : '', run: () => {} },
      { id: 'draft', name: '1차 가안', title: '1차 가안 다듬기', desc: '위 고정 자막, 컷마다 장면·화면 속 자막·소리·영상 프롬프트를 고치세요. 다 괜찮으면 확정해요.',
        btn: '가안 확정, 영상 만들기로', disabled: it => !it.reel, hideBtn: it => !!(it.reel && it.reel.approvedAt),
        isDone: it => !!(it.reel && it.reel.approvedAt),
        result: it => need(it, r => r.approvedAt ? `<b>✓ 가안 확정</b> · ${r.shots.length}컷` : `${r.shots.length}컷 · 확정 전`),
        body: it => { const r = it.reel; if (!r) return '<p class="pl-note">먼저 기획 단계에서 기획안을 승인해 주세요.</p>';
          return `<div class="fp-reel">${fld(r, 'hook', '화면 위 고정 자막')}${fld(r, 'hookEn', '그 아래 작은 영어 한 줄')}${r.shots.map((x, i) => `<fieldset class="fp-shot"><legend>컷 ${i + 1}${x.sec ? ' · ' + esc(x.sec) : ''}</legend>${sfld(i, x, 'see', '화면에 보이는 것', 2)}${sfld(i, x, 'sub', '화면 속 자막')}${sfld(i, x, 'sound', '소리')}${sfld(i, x, 'prompt', 'AI 영상 프롬프트 (영어)', 4)}</fieldset>`).join('')}${fld(r, 'caption', '캡션', 4)}</div>`
            + (r.approvedAt ? '<p class="small"><button type="button" class="pl-link" data-pl-reelunapprove>확정 취소하고 다시 고치기</button></p>' : ''); },
        run: it => { it.reel.approvedAt = Date.now(); it.reel.updated = Date.now(); persist(); toast('가안을 확정했어요. 이제 영상을 만들어요.'); } },
      Object.assign(codexArtStep('insta', it => reelOpts(it.reel),
        it => it.reel && it.reel.approvedAt ? `<p class="small"><button type="button" class="pl-link" data-pl-reelskipart>${it.reel.artSkip ? '✓ 그림 없이 넘어가기로 했어요' : '그림 없이 Flow 에서 바로 영상 만들기 (건너뛰기)'}</button></p>` : '',
        it => !!(it.reel && it.reel.artSkip)), { name: '첫 장면', title: '첫 장면 그림 (ChatGPT)', desc: 'ChatGPT Codex 가 컷마다 세로 9:16 첫 장면을 그려요 (글자 없이). 이 그림을 다음 단계에서 Flow 영상의 첫 장면으로 넣으면 그림 퀄리티 그대로 움직여요.' }),
      { id: 'make', name: '영상', title: '영상 만들기 (구글 Flow · 무료)', desc: '구글 Flow 의 "프레임으로 영상 만들기"에 앞 단계 그림을 첫 장면으로 넣고, 그 컷의 영어 프롬프트를 붙여 넣어 세로(9:16) 영상을 만드세요. 위 고정 자막은 인스타·캡컷 편집기에서 글자로 얹어요.',
        btn: it => it.reel && it.reel.madeAt ? '영상 다 만들었어요 (다시 표시)' : '영상 다 만들었어요', disabled: it => !(it.reel && it.reel.approvedAt),
        isDone: it => !!(it.reel && it.reel.madeAt),
        result: it => need(it, r => r.madeAt ? `<b>✓ 영상 준비됨</b> · ${relative(r.madeAt)}` : ''),
        body: it => { const r = it.reel; if (!r || !r.approvedAt) return '<p class="pl-note">먼저 1차 가안을 확정해 주세요.</p>';
          const subs = r.shots.map(x => x.sub).filter(Boolean);
          const o = reelOpts(r), n = o ? CXI().doneCount(o) : 0;
          return `<p><a class="pl-link" href="${FLOW_URL}" target="_blank" rel="noopener noreferrer">구글 Flow 열기 ↗</a> <span class="small">· Veo 무료 크레딧으로 만들 수 있어요</span>${n ? ` · <button type="button" class="pl-link" data-pl-cxdl>첫 장면 그림 ${n}장 저장</button>` : ''}</p>
            <ol class="fp-make">${r.shots.map((x, i) => `<li><b>컷 ${i + 1}</b>${x.sec ? ' · ' + esc(x.sec) : ''} — ${esc(x.see)}<pre>${esc(x.prompt)}</pre><button type="button" class="pl-nav-btn" data-pl-reelcopy="${i}">컷 ${i + 1} 프롬프트 복사</button></li>`).join('')}</ol>
            <p class="small">편집 때 얹을 글자 · 위: <b>“${esc(r.hook)}”</b>${r.hookEn ? ' / ' + esc(r.hookEn) : ''}${subs.length ? ' · 화면 속: ' + subs.map(x => '“' + esc(x) + '”').join(', ') : ''}</p>`; },
        run: it => { it.reel.madeAt = Date.now(); it.reel.updated = Date.now(); persist(); } },
      { id: 'upload', name: '캡션·업로드', title: '캡션 쓰고 인스타에 올리기', desc: "캡션을 복사하고 인스타를 열어요. 만든 영상을 릴스로 올리고, 'AI 정보' 표시를 켜세요.",
        btn: it => it.reel && uploaded(it.key, null) ? '주소 남기기' : '캡션 복사 · 인스타 열기', disabled: it => !(it.reel && it.reel.madeAt),
        hideBtn: it => !!(it.reel && it.reel.publicationCheck), isDone: it => !!(it.reel && it.reel.publicationCheck),
        result: it => need(it, r => r.publicationCheck ? `<b>${doneLink(r.publicationCheck)}</b>` : uploaded(it.key, null) ? '올리는 중 · 올린 뒤 아래에 주소를 남겨 주세요' : ''),
        body: it => !it.reel ? '' : fld(it.reel, 'caption', '캡션', 5) + (uploaded(it.key, null) && !it.reel.publicationCheck ? urlFormHtml(it.key) : ''),
        run: it => {
          const r = it.reel; if (r.publicationCheck) return;
          if (!uploaded(it.key, null)) {
            const pending = copyText(r.caption || r.hook); window.open(WRITE_URL.insta, '_blank', 'noopener');
            pending.then(ok => { S.opened[it.key] = true; save(); toast(ok ? '캡션을 복사했고 인스타를 열었어요.' : '복사가 안 됐어요. 캡션 칸을 직접 복사해 주세요.'); repaint('insta'); });
            return;
          }
          try { r.publicationCheck = readUrl(it.key); T.err.insta = ''; log('인스타 영상 게시 확인: ' + it.title); persist(); toast('주소를 남겼어요. 한 편 끝!'); } catch (e) { T.err.insta = e.message; }
          repaint('insta');
        } },
    ];
  }
  if (window.FNPlan) FNPlan.onDone = k => { S.instaMode = k; S.sel.insta = { kind: k }; save(); T.view.insta = 1; T.err.insta = ''; repaint('insta', true); };
  window.addEventListener('fp-change', () => repaint('insta', true));

  // ===== 어댑터: 플랫폼마다 "지금 작업", "작업 목록", "단계" =====
  const GENERIC = ['blog', 'x', 'telegram', 'threads'];
  function adapter(c) {
    if (c === 'youtube') return {
      item: ytItem, steps: ytStepsFor,
      list: it => {
        const out = [], seen = new Set();
        const add = i => { if (!i || seen.has(i.id) || i.publicationCheck && !(it.idea && it.idea.id === i.id)) return; seen.add(i.id); out.push({ key: 'y:' + i.id, label: i.title, id: i.id }); };
        (runnerData?.episodes || []).forEach(e => { const i = db.ideas.find(x => x.id === e.ideaId); if (i && ytCh(i) === ytTab()) add(i); });
        add(it.idea); return out;
      },
      select: key => selectYt(key.slice(2)),
      fresh: () => { S.sel.youtube = { empty: true }; ytPipe.ideaId = ''; T.ytSkipAdopt = false; T.ytPick = ''; save(); },
    };
    if (c === 'insta') {
      igSync();
      const toonOn = () => igCur() === 'insta-sing' && S.instaMode !== 'post';
      return {
        item: () => {
          const s = S.sel.insta = S.sel.insta || {};
          if (!toonOn() || s.kind === 'post' || (!s.kind && S.instaMode === 'post')) { const g = gItem('insta'); g.kind = 'post'; return g; }
          if (s.kind === 'reel' || (!s.kind && S.instaMode === 'reel')) { const r = reelItem(); r.kind = 'reel'; return r; }
          const t = toonItem(); t.kind = 'toon'; return t;
        },
        steps: it => it.kind === 'post' ? genericSteps('insta') : it.kind === 'reel' ? reelSteps() : toonSteps(),
        list: it => {
          const out = [], IT = window.InstaToon;
          if (igCur() === 'insta-sing') IT.list().filter(p => (p.raw.trim() || toonCount(p)) && (!p.publicationCheck || (it.toon && it.toon.id === p.id))).forEach(p => out.push({ key: 't:' + p.id, label: '🎨 ' + (p.title || p.raw.slice(0, 24) || '제목 없는 이야기') }));
          if (igCur() === 'insta-sing' && window.FNPlan) FNPlan.reels().filter(r => !r.publicationCheck || (it.reel && it.reel.id === r.id)).forEach(r => out.push({ key: 'r:' + r.id, label: '🎬 ' + r.title }));
          unfinished('insta').forEach(p => out.push({ key: 'p:' + p.id, label: '🖼 ' + p.title }));
          if (it.kind === 'post' && it.idea && !it.post) out.push({ key: 'i:' + it.idea.id, label: '🖼 ' + it.idea.title });
          return out;
        },
        select: key => {
          const IT = window.InstaToon;
          if (key.startsWith('t:')) { S.sel.insta = { kind: 'toon' }; IT.remember(key.slice(2)); }
          else if (key.startsWith('r:')) { S.sel.insta = { kind: 'reel' }; FNPlan.setCur(key.slice(2)); }
          else { S.sel.insta = { kind: 'post', ...(key.startsWith('p:') ? { postId: key.slice(2) } : { ideaId: key.slice(2) }) }; }
          save();
        },
        fresh: () => { window.InstaToon.remember(''); if (window.FNPlan) FNPlan.setCur(''); S.sel.insta = { kind: !toonOn() ? 'post' : S.instaMode === 'reel' ? 'reel' : 'toon', empty: true }; save(); },
      };
    }
    return {
      item: () => gItem(c), steps: () => genericSteps(c),
      list: it => {
        const out = unfinished(c).map(p => ({ key: 'p:' + p.id, label: p.title + (p.sample ? ' (예시)' : '') }));
        if (it.post && it.post.publicationCheck) out.unshift({ key: 'p:' + it.post.id, label: '✓ ' + it.post.title });
        if (it.idea && !it.post) out.unshift({ key: 'i:' + it.idea.id, label: it.idea.title });
        return out;
      },
      select: key => { S.sel[c] = key.startsWith('p:') ? { postId: key.slice(2) } : { ideaId: key.slice(2) }; save(); },
      fresh: () => { S.sel[c] = { empty: true }; T.pick[c] = ''; save(); },
    };
  }

  // ===== 그리기 =====
  // Stable checklist IDs belong to the video idea, including before the runner creates an episode.
  function evalSteps(c) {
    const A = adapter(c), it = A.item(), steps = A.steps(it), done = steps.map(s => !!s.isDone(it));
    const now = done.indexOf(false), lastIdx = steps.length - 1;
    return { A, it, steps, done, now: now < 0 ? steps.length : now, lastIdx };
  }
  const val = (x, it) => typeof x === 'function' ? x(it) : x;
  // 잠긴 단계 → 먼저 끝내야 하는 단계 번호 (그 단계도 잠겼으면 더 앞으로). 안 잠겼으면 -1. need = 필요한 단계 id, '*' = 첫 단계
  function needStep(steps, v, it) {
    let k = v;
    for (let i = 0; i < steps.length; i++) { const id = steps[k].need ? steps[k].need(it) : ''; if (!id) break; const t = id === '*' ? 0 : steps.findIndex(x => x.id === id); if (t < 0 || t >= k) break; k = t; }
    return k === v ? -1 : k;
  }
  function frame(c) {
    const { A, it, steps, done, now, lastIdx } = evalSteps(c);
    const allDone = now >= steps.length;
    let v = T.view[c]; const maxV = Math.min(now, lastIdx);
    if (v == null || v > lastIdx || v < 0) v = maxV;   // 단계는 순서 상관없이 아무 데나 볼 수 있어요 (안 끝난 단계는 그 단계 버튼만 잠겨요)
    const s = steps[v], N = steps.length;
    const pc = platformColor(PF_NAME[c]);
    const list = A.list(it), cur = it.key;
    const bar = `<ol class="pl-bar" aria-label="작업 단계">${steps.map((st, k) => {
      const st8 = done[k] ? 'done' : k === now ? 'now' : 'todo', can = true;
      return `<li class="${st8} ${k === v ? 'view' : ''}"><button type="button" ${can ? `data-pl-go="${k}"` : 'disabled'} ${k === v ? 'aria-current="step"' : ''}><span class="pl-n" aria-hidden="true">${done[k] ? '✓' : k + 1}</span><span class="pl-nm">${esc(st.name)}</span></button></li>`;
    }).join('')}</ol>`;
    const items = c === 'youtube' ? ytWipHtml(it.idea ? it.idea.id : '') : `<div class="pl-items"><label><span>작업 중</span><select data-pl-item aria-label="작업 중인 글">${list.length ? '' : '<option value="">작업 없음</option>'}${list.map(o => `<option value="${esc(o.key)}" ${o.key === cur ? 'selected' : ''}>${esc(o.label.length > 36 ? o.label.slice(0, 36) + '…' : o.label)}</option>`).join('')}</select></label><button type="button" class="pl-newbtn" data-pl-new>＋ 새 작업</button></div>`;
    const insta = c === 'insta' && igCur() === 'insta-sing' ? `<div class="pl-chips pl-instamode" role="group" aria-label="만들 것"><button type="button" class="pl-chip ${(it.kind || 'toon') === 'toon' ? 'on' : ''}" data-pl-instamode="toon">🎨 그림툰</button><button type="button" class="pl-chip ${it.kind === 'reel' ? 'on' : ''}" data-pl-instamode="reel">🎬 영상(릴스)</button><button type="button" class="pl-chip ${it.kind === 'post' ? 'on' : ''}" data-pl-instamode="post">🖼 카드뉴스·릴스</button></div>` : '';
    const dis = !!(s.disabled && s.disabled(it)), hide = !!(s.noBtn || (s.hideBtn && s.hideBtn(it) && done[v]));
    const attrs = s.attrs ? s.attrs(it) : 'data-pl-run';
    const label = val(s.btn, it), need = needStep(steps, v, it);
    // 잠긴 단계는 못 누르는 버튼 대신 먼저 할 단계로 가는 버튼을, 버튼 글자가 없는 단계는 아무 버튼도 안 그려요
    const btn = need >= 0 ? `<button type="button" class="pl-primary" data-pl-deskgo="${need}">먼저 할 일: ${need + 1}단계 ${esc(steps[need].name)} 하러 가기 →</button>` : hide || !label ? '' : `<button type="button" class="pl-primary ${done[v] ? 'again' : ''} ${s.cls || ''}" ${attrs} ${dis ? 'disabled' : ''}>${esc(label)}</button>`;
    const res = s.result ? s.result(it) : '';
    const err = T.err[c] ? `<p class="pl-error" role="alert">${esc(T.err[c])}</p>` : '';
    const statusLine = s.statusLine ? s.statusLine() : '';
    const next = v < lastIdx ? `<button type="button" class="pl-nav-btn ${done[v] ? 'go' : ''}" data-pl-next>${done[v] ? '다음 단계 →' : '건너뛰고 다음 →'}</button>` : '';
    const finish = allDone ? `<div class="pl-finish"><b>🎉 이 작업이 끝났어요.</b> ${esc(PLATFORM_PLAYBOOK[PF_NAME[c]]?.metric ? '올린 뒤 볼 숫자: ' + PLATFORM_PLAYBOOK[PF_NAME[c]].metric : '')}<button type="button" class="pl-primary again" data-pl-new>＋ 새 작업 시작</button></div>` : '';
    const lastLabel = v === lastIdx ? '<span class="pl-tag">마지막 · 업로드</span>' : '';
    const yt = c === 'youtube', doneN = done.filter(Boolean).length;
    const prog = yt && it.idea ? `<div class="pl-prog"><span><b>${doneN}/${N}</b> 단계 끝 · 지금 <b>${esc(steps[Math.min(now, lastIdx)].name)}</b></span><i><i style="width:${Math.round(doneN / N * 100)}%"></i></i></div>` : '';
    const runBox = statusLine ? (yt ? `<div class="pl-run" role="status">${statusLine}</div>` : `<p class="small pl-status">${statusLine}</p>`) : '';
    return `<section class="pl ${c === 'youtube' ? 'pl-yt' : ''}" id="plRoot" data-c="${c}" data-v="${v}" style="--pc:${pc}">${c === 'youtube' ? '<i id="ytAuto" hidden></i>' : ''}
      <div class="pl-top">${items}${insta}</div>${c === 'insta' && window.CodexImg ? CodexImg.refsHtml(igCur()) : ''}${c === 'youtube' ? ytPlayerHtml(it) : ''}${c === 'youtube' && window.runnerEnginePanel ? runnerEnginePanel() : ''}${prog}${bar}
      <article class="pl-card" aria-live="polite"><div class="pl-steplabel">${v + 1} / ${N} 단계 ${lastLabel}</div>
        <h2>${esc(val(s.title, it))}</h2>${val(s.desc, it) ? `<p class="pl-desc">${esc(val(s.desc, it))}</p>` : ''}${yt ? runBox : ''}${yt && it.ep && AI_CH[it.ep.channel] && it.ep.channel!=='yt-asia' && steps.some(x=>x.id==='ai0') && s.id!=='aicheck' && ytSubDraft(it.ep).techLang==='ko' ? `<p class="small">${runnerApi>=140?'한국어 쇼츠 자동 구성 · 첫 1초에 핵심 장면 → 구체적인 질문 → 근거를 짚는 해설. 직접 입력한 내용과 음성·색상은 유지합니다.':'한국어 쇼츠 자동 구성은 실행기 140 이상에서 적용됩니다.'}</p>`:''}
        ${c === 'youtube' && !AI_CH[it.idea ? ytCh(it.idea) : ytTab()] ? ytOutHtml(it) : ''}${val(s.body || '', it) || ''}${err}
        ${btn}${yt ? '' : runBox}
        ${yt && !res ? '' : `<div class="pl-result" aria-label="이 단계의 결과"><div class="pl-result-h">결과</div>${res || '<span class="small">아직 없어요. 위 버튼을 누르면 여기에 나와요.</span>'}</div>`}
        ${finish}
        <div class="pl-nav"><button type="button" class="pl-nav-btn" data-pl-prev ${v > 0 ? '' : 'disabled'}>← 이전</button>${next}</div>
      </article></section>`;
  }
  // 우측 제작 도우미: 현재 에피소드의 실제 단계 상태로만 진행률·바로가기를 보여 줘요.
  function ytDeskHtml() {
    const { it, steps, done, now } = evalSteps('youtube'), n = steps.length, count = done.filter(Boolean).length, complete = now >= n;
    const current = Math.min(now, n - 1), thumb = steps.findIndex(st => /썸네일/.test(st.name)), ep = it.ep;
    const can = k => k >= 0 && k < steps.length;
    const viewed = Number(document.getElementById('plRoot')?.dataset.v ?? current);
    const title = it.title || it.idea?.title || '아직 선택한 영상이 없어요';
    const running = ep?.running, active = running ? (ep.steps || []).find(st => st.id === running) : null;
    const state = !runnerOnline ? '실행기 연결 안 됨' : running ? '영상 작업 중' : '실행기 연결됨';
    return `<aside class="pl-desk" id="plYtDesk" aria-label="영상 제작 도우미">
      <div class="pl-desk-heading"><span class="eyebrow">WORKSPACE</span><span class="pl-desk-state ${runnerOnline ? 'online' : ''}"><i aria-hidden="true"></i>${state}</span></div>
      <h2>제작 도우미</h2><p class="pl-desk-title">${esc(title)}</p>
      <div class="pl-desk-count"><span>완료한 단계</span><strong>${count}<small> / ${n}</small></strong></div>
      <div class="pl-desk-progress" role="progressbar" aria-label="영상 제작 진행률" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${count}"><i style="width:${n ? Math.round(count / n * 100) : 0}%"></i></div>
      <div class="pl-desk-next"><span>${complete ? '제작 완료' : running ? '진행 중' : '다음 할 일'}</span><b>${esc(complete ? '완성 파일 확인하기' : active?.name || steps[current].name)}</b><button type="button" data-pl-deskgo="${complete ? n - 1 : current}">${complete ? '마지막 단계 보기' : '이어서 작업하기'} <span aria-hidden="true">↗</span></button></div>
      ${thumb >= 0 ? `<div class="pl-desk-thumb"><span class="pl-desk-priority">PRIORITY 01</span><h3>클릭을 만드는 한 장</h3><p>가장 강렬한 순간을 비교하고,<br>작은 화면에서도 읽히는지 확인하세요.</p><button type="button" data-pl-deskgo="${thumb}" ${can(thumb) ? '' : 'disabled'}>썸네일 제작 바로가기 <span aria-hidden="true">→</span></button>${can(thumb) ? '' : '<small>앞선 제작 단계를 마치면 열려요.</small>'}</div>` : ''}
      <nav class="pl-desk-steps" aria-label="제작 단계 바로가기">${steps.map((st, k) => `<button type="button" data-pl-deskgo="${k}" ${can(k) ? '' : 'disabled'} ${k === viewed ? 'aria-current="step"' : ''}><span class="pl-desk-dot ${done[k] ? 'done' : k === now ? 'now' : ''}">${done[k] ? '✓' : String(k + 1).padStart(2, '0')}</span><span>${esc(st.name)}</span><span class="pl-desk-stepstate">${done[k] ? '완료' : k === now ? '진행' : '대기'}</span></button>`).join('')}</nav>
    </aside>`;
  }
  function ytDeskRefresh() {
    const old = document.getElementById('plYtDesk'); if (!old) return;
    const holder = document.createElement('div'); holder.innerHTML = ytDeskHtml();
    if (old.outerHTML !== holder.firstElementChild.outerHTML) old.replaceWith(holder.firstElementChild);
  }
  function pageFor(c) {
    const pf = PF_NAME[c], book = PLATFORM_PLAYBOOK[pf], ig = c === 'insta' ? IG_BY_ID[igCur()] : null, yh = c === 'youtube' ? ytHeader() : null;
    return `<div class="pl-head" style="--pc:${platformColor(pf)}"><div class="eyebrow">${esc(pf)}</div><h1>${esc(yh ? yh.title : ig ? igName(ig.id) : platformLabel(pf))}</h1><p ${yh ? `data-yt-desc="${esc(yh.auto)}"` : ''}>${esc(yh ? yh.desc : ig ? ig.role : book.role)}</p>${yh && yh.ch && typeof ytTargetForm === 'function' ? ytTargetForm(yh.ch, yh.auto) : ''}</div>${frame(c)}`;
  }

  // 다시 그리기 (타이핑 중이면 건드리지 않음)
  // 작업 중 카드 목록: 다시 그려도 보던 자리를 지켜요 (맨 위로 튀면 누르려던 카드가 바뀌어요)
  const wipTop = {};
  document.addEventListener('scroll', e => { if (e.target.id === 'plWipRow') wipSave(); }, true);
  function wipSave() { const r = document.getElementById('plWipRow'); if (r) wipTop[r.dataset.ch] = r.scrollTop; }
  function wipKeep() { const r = document.getElementById('plWipRow'), y = r ? wipTop[r.dataset.ch] || 0 : 0; if (r && y && r.scrollTop !== y) r.scrollTop = y; }
  // 누르고 있는 동안 배경 갱신이 버튼을 갈아 끼우면 클릭이 사라져요 → 손을 뗀 뒤에 갱신
  let pressAt = 0, pressWait = false;
  document.addEventListener('pointerdown', e => { if (e.target.closest?.('#plRoot')) pressAt = Date.now(); }, true);
  const pressEnd = () => { if (!pressAt) return; pressAt = 0; if (pressWait) { pressWait = false; setTimeout(() => repaint('youtube'), 50); } };
  ['pointerup', 'pointercancel', 'dragend'].forEach(n => document.addEventListener(n, pressEnd, true));
  window.addEventListener('blur', pressEnd);
  function repaint(c, force) {
    if (!force && pressAt && Date.now() - pressAt < 5000) { pressWait = true; return; }
    const root = document.getElementById('plRoot');
    if (!root || (c && root.dataset.c !== c)) return;
    const a = document.activeElement;
    if (!force && a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if (typeof recState === 'object' && recState.rec) return;
    const html = frame(root.dataset.c);
    if (!force && root.dataset.sig === html) return;
    const open = [...root.querySelectorAll('details')].map(d => d.open);
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const next = tmp.firstElementChild; next.dataset.sig = html;
    [...next.querySelectorAll('details')].forEach((d, k) => { if (open[k]) d.open = true; });
    const rowOld = root.querySelector('#plWipRow'), rowNew = next.querySelector('#plWipRow'), rowTop = rowOld ? rowOld.scrollTop : 0;
    // (옮기기 전에 재야 해요: 옮기는 순간 0 이 돼요)
    const scr = [...root.querySelectorAll('*')].filter(e => e.scrollTop > 0 || e.scrollLeft > 0).map(e => [e, e.scrollTop, e.scrollLeft, e.id]);
    for (const nk of next.querySelectorAll('[data-keep-id]')) { const ok = root.querySelector('[data-keep-id="' + nk.dataset.keepId + '"]'); if (ok && ok.childElementCount) nk.replaceWith(ok); }   // 자막 편집기처럼 손으로 만지는 부분은 그대로 둔다
    for (const nv of next.querySelectorAll('video[id]')) { const ov = root.querySelector('video[id="' + nv.id + '"]'); if (ov && ov.getAttribute('src') === nv.getAttribute('src')) nv.replaceWith(ov); }   // 보고 있던 영상은 끊지 않는다
    // 자막 목록처럼 안에서 스크롤하는 칸은 옮겨 붙이면 맨 위로 돌아가요 → 위치를 기억했다가 되돌려요 (자막 칠 때 목록이 위로 튀던 것)
    if (rowOld && rowNew && rowOld.innerHTML === rowNew.innerHTML) rowNew.replaceWith(rowOld);   // 카드가 그대로면 썸네일을 다시 그리지 않아요
    root.replaceWith(next);
    { const r = document.getElementById('plWipRow'); if (r && rowTop) r.scrollTop = rowTop; }
    for (const [e, t, l, id] of scr) { const g = e.isConnected ? e : id && document.getElementById(id); if (g) { g.scrollTop = t; g.scrollLeft = l; } }
    afterPaint(root.dataset.c);
  }
  // 대본 단계로 돌아가기 (빈 대본 오류가 났을 때)
  window.ytGoScript = function () { const { steps } = evalSteps('youtube'), k = steps.findIndex(x => x.id === 'g-voice'); if (k >= 0) { T.view.youtube = k; repaint('youtube', true); } };
  window.ytRepaint = function () { repaint('youtube'); };
  function afterPaint(c) {
    if (c === 'youtube') wipKeep();
    if (c === 'youtube') { ytDeskRefresh(); setTimeout(ytPrevSync, 0); setTimeout(ytUpTextHydrate, 0); setTimeout(ytSubEdMount, 0); setTimeout(ytThPrevMount, 0); setTimeout(ytBrPrevMount, 0); setTimeout(ytDraftMount, 0); setTimeout(() => window.FNVoice && FNVoice.hydrate(), 0); setTimeout(() => window.FNMots && FNMots.hydrate(), 0); setTimeout(ytCutEdMount, 0); setTimeout(ytSfxMount, 0); setTimeout(ytMvMount, 0); setTimeout(ytStPrevMount, 0); setTimeout(ytMkMount, 0); }
    if (window.CodexImg) setTimeout(() => CodexImg.hydrate(), 0);
    if (c === 'insta') setTimeout(() => window.InstaToon && window.InstaToon.hydrateArt(), 0);
    if (c === 'youtube' && T.logOpen) { const el = document.getElementById('plLog'), ep = ytItem().ep; if (el && ep) runnerFetch(`/log?ep=${encodeURIComponent(ep.ep)}&step=${T.logOpen}&tail=6000`).then(t => { el.textContent = t || '(로그 없음)'; el.scrollTop = el.scrollHeight; }).catch(e => { el.textContent = '로그를 못 읽었어요: ' + e.message; }); }
  }
  const origRecPaint = recPaint;
  recPaint = function () { if (document.getElementById('yaRec')) origRecPaint(); else repaint('youtube', true); };
  window.addEventListener('it-art', () => repaint('insta'));
  // 유튜브 실행기 상태가 바뀔 때마다 같이 다시 그린다
  const origRefresh = runnerRefresh;
  runnerRefresh = async function () { await origRefresh(); repaint('youtube'); ytDeskRefresh(); const h = document.getElementById('plHome'); if (h) h.replaceWith(homeEl()); };

  // ===== 플랫폼 화면 / 오늘 할 일 =====
  const basePlatformPage = platformPage;
  platformPage = function (c) {
    wipSave();   // 화면을 갈아 끼우기 직전에 카드 목록 위치를 기억
    ensurePlatformStarters();
    let base;
    if (c === 'youtube') { const keep = window.ytAutoPanel; window.ytAutoPanel = () => ''; try { base = basePlatformPage(c); } finally { window.ytAutoPanel = keep; } } else base = basePlatformPage(c);
    if (c === 'youtube') setTimeout(runnerRefresh, 0);
    setTimeout(() => afterPaint(c), 0);
    const ref = base;
    const main = pageFor(c) + `<details class="pl-ref"><summary>참고 · 제작 방법·잘 만드는 법·주제 관리·원고 목록</summary>${ref}</details>`;
    return c === 'youtube' ? `<div class="pl-workspace"><div class="pl-workspace-main">${main}</div>${ytDeskHtml()}</div>` : main;
  };

  function summary(c) {
    try {
      const { it, steps, done, now } = evalSteps(c), N = steps.length, k = Math.min(now, N - 1);
      return { c, title: it.title || '', has: !!(it.key), done: now >= N, idx: k, N, name: steps[k].name, stepTitle: val(steps[k].title, it) };
    } catch (_) { return { c, title: '', has: false, idx: 0, N: 0, name: '' }; }
  }
  function homeEl() { const d = document.createElement('div'); d.innerHTML = homeHtml(); return d.firstElementChild; }
  function homeHtml() {
    const ents = [];
    for (const pf of IDEA_PLATFORMS) {
      const c = PF_KEY[pf];
      if (c === 'youtube') { ents.push({ pf, c, route: 'youtube', label: platformLabel(pf) }); Object.keys(YT_LOCKS).forEach(id => ents.push({ pf, c, route: id, label: YT_LOCKS[id] })); }
      else if (c === 'insta') IG_ACCOUNTS.forEach(a => ents.push({ pf, c, route: a.id, label: 'Insta - ' + (a.id === 'insta-krsg' ? 'KR Content for SG' : igName(a.id)), role: a.role }));
      else ents.push({ pf, c, route: c, label: platformLabel(pf) });
    }
    const rows = ents.map(e => {
      const { pf, c } = e, s = withRoute(e.route, () => summary(c)), pb = db.posts.filter(p => p.channel === c && p.status === 'review').length;
      const prog = s.has ? `<span class="pl-home-step"><b>${s.idx + 1}/${s.N}</b> ${esc(s.name)}</span>` : '<span class="pl-home-step none">진행 중인 작업 없음</span>';
      const lbl = s.has ? (s.done ? '새 작업 시작' : '이어서 하기 →') : '새 작업 시작 →';
      return `<article class="pl-home-row" style="--pc:${platformColor(pf)}"><div class="pl-home-main"><span class="pl-home-pf">${esc(e.label)}</span><span class="pl-home-title">${esc(s.has ? s.title : (e.role || book(pf)))}</span>${prog}</div>
        <div class="pl-home-bar" aria-hidden="true"><i style="width:${s.has && s.N ? Math.round((s.done ? s.N : s.idx) / s.N * 100) : 0}%"></i></div>
        <button type="button" class="pl-primary ${s.has ? '' : 'again'}" data-pl-goto="${c}" data-pl-route="${e.route}">${lbl}</button></article>`;
    }).join('');
    return `<section class="pl-home" id="plHome">${rows}</section>`;
  }
  const book = pf => (PLATFORM_PLAYBOOK[pf] || {}).role || '';
  const baseCommonPage = commonPage;
  commonPage = function () {
    const html = baseCommonPage(), at = html.indexOf('<div class="cp-pfs">');
    const ref = at < 0 ? html : html.slice(at);
    return head('오늘 할 일', '플랫폼마다 하던 작업이 어디까지 왔는지 보고, 버튼 하나로 그 단계로 가세요.', false)
      + homeHtml() + `<details class="pl-ref"><summary>참고 · 공통 원리·작업 순서·검수 기준·공통 프로그램</summary>${ref}</details>`;
  };

  // ===== 이벤트 =====
  function go(c, v) { T.view[c] = v; repaint(c, true); }
  // 단계 내용은 작업 카드·AI 엔진 칸 아래에 있어요. 맨 위(plRoot)로 옮기면 바뀐 내용이 화면 밖이라 안 눌린 것처럼 보여요 → 단계 줄부터 보이게
  function showStep() { (document.querySelector('#plRoot .pl-prog') || document.querySelector('#plRoot .pl-bar') || document.getElementById('plRoot'))?.scrollIntoView({ block: 'start' }); }
  document.addEventListener('click', e => {
    const home = e.target.closest('[data-pl-goto]');
    if (home) {
      const c = home.dataset.plGoto, route = home.dataset.plRoute || c;
      withRoute(route, () => { const { it, now, steps } = evalSteps(c); if (it.key && now >= steps.length) adapter(c).fresh(); });
      igLock = IG_BY_ID[route] ? route : igLock; T.view[c] = null; navigate(route); return;
    }
    const desk = e.target.closest('#plYtDesk [data-pl-deskgo], #plRoot [data-pl-deskgo]');
    if (desk && !desk.disabled) {
      const k = Number(desk.dataset.plDeskgo), { steps, now } = evalSteps('youtube');
      if (Number.isInteger(k) && k >= 0 && k < steps.length && true) { go('youtube', k); showStep(); }
      return;
    }
    const bank = e.target.closest('[data-pl-bankvid]');   // 아이디어 카드 안의 영상 → 그 영상 작업으로
    if (bank) { selectYt(bank.dataset.plBankvid); T.view.youtube = null; T.err.youtube = ''; render(); wipKeep(); showStep(); return; }
    const wv = e.target.closest('[data-wib-vid]');   // 아이디어 카드의 찾아 둔 영상 → 작업으로 (이미 있으면 그 작업을 열어요)
    if (wv) {
      const vid = wv.dataset.wibVid, card = wrestlingBank().find(i => i.id === wv.dataset.wibCard), x = (WRESTLING_BANK_VIDS[wv.dataset.wibCard] || []).find(q => q[0] === vid); if (!card || !x) return;
      const ch = ytLock || ytTab(), same = db.ideas.filter(i => ytCh(i) === ch && String(i.sources || '').includes(vid));   // 지금 채널의 작업만
      let idea = same.find(i => i.ytStarted && !i.ytHidden) || same.find(i => i.preferredChannel === 'youtube');
      if (!idea) { idea = { id: 'bank-' + vid + '-' + ch, title: `[${card.title}] ${x[1]}`, note: `원본 · ${x[4]} (${x[2]}) · ${x[3]}`, sources: 'https://www.youtube.com/watch?v=' + vid, preferredChannel: 'youtube', ytChannel: ch, ytFormat: (card.group || (card.id === 'mix-hour' ? 'long' : '')) === 'long' ? 'long' : 'shorts', sample: false, created: Date.now(), fromLinks: true }; db.ideas.unshift(idea); }
      if (!idea.ytStarted) idea.ytStarted = Date.now(); delete idea.ytHidden; persist();
      selectYt(idea.id); T.view.youtube = null; T.err.youtube = ''; render(); wipKeep(); showStep(); return;
    }
    const root = e.target.closest('#plRoot'); if (!root) return;
    const c = root.dataset.c, v = +root.dataset.v, t = e.target.closest('button, a'); if (!t) return;
    const ctx = () => evalSteps(c);
    if (t.hasAttribute('data-pl-lkread')) { linkRead(c, false); return; }
    if (t.hasAttribute('data-pl-lkpaste')) { linkRead(c, true); return; }
    if (t.hasAttribute('data-pl-lkcopy')) { linkCopy(c); return; }
    if (t.hasAttribute('data-pl-lkparse')) { linkParse(c); return; }
    if (t.dataset.plLkpick !== undefined) { linkPick(c, +t.dataset.plLkpick); return; }
    if (t.hasAttribute('data-pl-lkcommit')) { if (commitTopic(c)) { T.view[c] = 1; repaint(c, true); } return; }
    if (t.dataset.plPngmode) { const pr = window.InstaToon.current(); if (pr) { pr.pngMode = t.dataset.plPngmode; window.InstaToon.flush(); } repaint(c, true); return; }
    if (t.hasAttribute('data-pl-copybrief')) { window.InstaToon.copyBrief(); return; }
    if (t.hasAttribute('data-pl-storygen')) { window.InstaToon.generateCards(); return; }
    if (t.dataset.plReelcopy !== undefined) { const { it } = ctx(), x = it.reel && it.reel.shots[+t.dataset.plReelcopy]; if (x) copyText(x.prompt).then(ok => toast(ok ? `컷 ${+t.dataset.plReelcopy + 1} 프롬프트를 복사했어요. Flow 에 붙여 넣으세요.` : '복사하지 못했어요. 칸을 직접 복사해 주세요.')); return; }
    if (t.hasAttribute('data-pl-reelunapprove')) { const { it } = ctx(); if (it.reel) { it.reel.approvedAt = 0; it.reel.madeAt = 0; persist(); T.view.insta = 1; repaint('insta', true); } return; }
    if (t.hasAttribute('data-pl-reelskipart')) { const { it } = ctx(); if (it.reel) { it.reel.artSkip = !it.reel.artSkip; persist(); repaint('insta', true); } return; }
    if (t.hasAttribute('data-pl-cxdl')) { const { it } = ctx(), o = it.toon ? toonOpts(it.toon) : it.reel ? reelOpts(it.reel) : postOpts(c, it); if (o) CXI().downloadAll(o); return; }
    if (t.hasAttribute('data-pl-cx2old')) {
      const { it } = ctx(), o = toonOpts(it.toon); if (!o) return;
      CXI().chosenBlobs(o).then(async list => { for (const x of list) await window.InstaToon.setCardImage(it.toon.cards[x.index].id, x.blob); toast(list.length ? `그림 ${list.length}장을 가져왔어요.` : '가져올 그림이 없어요.'); }).catch(() => toast('그림을 가져오지 못했어요. 실행기가 켜져 있나요?'));
      return;
    }
    if (t.hasAttribute('data-pl-redo1')) { const { it, steps } = ctx(), k = steps.findIndex(x => x.id === 'e1'); if (k >= 0) { T.redo1[it.key] = true; go(c, k); } return; }
    if (t.hasAttribute('data-pl-golook')) { const k = evalSteps('youtube').steps.findIndex(x => x.name === '스타일 선택'); if (k >= 0) { go('youtube', k); (document.querySelector('#plRoot [aria-current="step"]') || document.getElementById('plRoot'))?.scrollIntoView({ block: 'start' }); } return; }
    if (t.hasAttribute('data-pl-go')) { go(c, +t.dataset.plGo); return; }
    if (t.hasAttribute('data-pl-prev')) { go(c, Math.max(0, v - 1)); return; }
    if (t.hasAttribute('data-pl-next')) { go(c, v + 1); return; }
    if (t.hasAttribute('data-pl-new')) { adapter(c).fresh(); T.link[c] = null; T.view[c] = 0; T.err[c] = ''; T.manual[c] = false; T.askCopied[c] = false; repaint(c, true); return; }
    if (t.dataset.plPick) { T.pick[c] = t.dataset.plPick; T.custom[c] = ''; repaint(c, true); return; }
    if (t.hasAttribute('data-pl-more')) { T.page[c] = (T.page[c] || 0) + 1; repaint(c, true); return; }
    if (t.dataset.plWip) { selectYt(t.dataset.plWip); T.view.youtube = null; T.err.youtube = ''; render(); wipKeep(); showStep(); return; }
    if (t.hasAttribute('data-pl-ytupdate')) {
      if (!confirm('맥 실행기를 GitHub 최신 버전으로 업데이트하고 다시 켤까요? (30초쯤 걸려요)')) return;
      t.disabled = true; t.textContent = '업데이트 중…';
      runnerFetch('/update', {}).then(d => {
        if (d.same) { toast('이미 최신이에요 (' + d.version + ')'); t.disabled = false; t.textContent = '실행기 업데이트'; return; }
        toast(d.restarting ? `업데이트했어요 (${d.from} → ${d.to}). 다시 켜는 중이에요…` : `파일을 받았어요 (${d.to}). 자동실행이 꺼져 있어서 맥에서 실행기를 직접 다시 켜야 해요.`);
        setTimeout(() => runnerRefresh().then(() => { repaint('youtube', true); if (typeof render === 'function') render(); }), 6000);
      }).catch(e => { t.disabled = false; t.textContent = '실행기 업데이트'; toast('업데이트 실패: ' + e.message); });
      return;
    }
    if (t.hasAttribute('data-pl-retop')) { const { it } = evalSteps('youtube'); if (!it.ep) return; const d = ytTopDraft(it.ep); t.disabled = true;
      runnerFetch('/run', { ep: it.ep.ep, steps: ['aistyle'], top: { font: d.font, ranks: d.ranks.map(r => r.slice()), only: true } }).then(() => { toast('순위 글자·글꼴만 바꿔 다시 그려요.'); runnerRefresh(); }).catch(err => { toast(err.message); t.disabled = false; }); return; }
    if (t.hasAttribute('data-pl-retitle')) { const { it } = evalSteps('youtube'); if (!it.ep) return; const d = ytTitleDraft(it.ep); if (!d.l1.trim() && !d.l2.trim()) { toast('제목을 한 줄 이상 써 주세요.'); return; } t.disabled = true;
      runnerFetch('/run', { ep: it.ep.ep, steps: ['aistyle'], title: { ...d, only: true } }).then(() => { toast('제목만 바꿔 다시 그려요.'); runnerRefresh(); }).catch(err => { toast(err.message); t.disabled = false; }); return; }
    if (t.hasAttribute('data-pl-thscenes')) { const ep = evalSteps('youtube').it.ep; if (!ep) return;
      TSC.busy[ep.ep] = true; TSC.err[ep.ep] = ''; repaint('youtube', true);
      runnerFetch('/thumbscenes', { ep: ep.ep }).then(r => { ep.thumbScenes = r; }).catch(e => { TSC.err[ep.ep] = e.message; }).finally(() => { TSC.busy[ep.ep] = false; runnerRefresh().finally(() => repaint('youtube', true)); }); return; }
    if (t.dataset.plThscene != null) { const ep = evalSteps('youtube').it.ep, f = ep?.thumbScenes?.scenes[+t.dataset.plThscene]; if (!f) return;
      const d = ytThumbDraft(ep), side = (ep.brandLook || {}).thumb === 'poster' ? 'left' : TSC.side[ep.ep] || 'left'; d[side] = { ...f }; if (side === 'left') d.img = false;
      repaint('youtube', true); ytThPrevMount(); return; }
    if (t.hasAttribute('data-pl-thcapture') || t.hasAttribute('data-pl-thtime')) { const ep = evalSteps('youtube').it.ep; if (!ep) return;
      const time = t.hasAttribute('data-pl-thcapture') ? document.getElementById('plThSource')?.currentTime : Number(document.getElementById('plThTime')?.value), x = Number(document.getElementById('plThX')?.value ?? .5);
      const side = (ep.brandLook || {}).thumb === 'poster' ? 'left' : TSC.side[ep.ep] || 'left';
      if (!Number.isFinite(time) || time < 0) { toast('0 이상의 원본 시각을 입력해 주세요.'); return; }
      TSC.busy[ep.ep] = true; TSC.err[ep.ep] = ''; repaint('youtube', true);
      runnerFetch('/thumbframe', { ep: ep.ep, scene: { t: time, x, why: '직접 고른 장면', ...(thfOk() ? { fr: { cx: 0.5, cy: 0.5, z: 1, r: 0 } } : {}) } }).then(f => { const d = ytThumbDraft(ep); d[side] = f; if (side === 'left') d.img = false; }).catch(e => { TSC.err[ep.ep] = e.message; }).finally(() => { TSC.busy[ep.ep] = false; repaint('youtube', true); ytThPrevMount(); if (thfOk() && !TSC.err[ep.ep]) document.getElementById('plThPrev')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }); return; }
    if (t.hasAttribute('data-pl-thidea')) { const { it } = evalSteps('youtube'); const ep = it.ep; if (!ep) return; const lang = (typeof ytChTarget === 'function' && ytChTarget(ep.channel).lang) || 'both';
      TCI.busy[ep.ep] = true; TCI.err[ep.ep] = ''; repaint('youtube', true);
      runnerFetch('/thumbcopy', { ep: ep.ep, lang, note: TCI.note[ep.ep] || '' }).then(r => { ep.thumbIdeas = r; }).catch(e => { TCI.err[ep.ep] = '추천 실패: ' + (e.message || e); }).finally(() => { TCI.busy[ep.ep] = false; runnerRefresh().finally(() => repaint('youtube', true)); }); return; }
    if (t.dataset.plThuse != null) { const { it } = evalSteps('youtube'); const ep = it.ep, x = ep && ep.thumbIdeas && ep.thumbIdeas.ideas[+t.dataset.plThuse]; if (!x) return; const d = ytThumbDraft(ep), en = t.dataset.l === 'en';
      d.top = en ? x.en_top : x.top; d.bot = en ? x.en_bot : x.bot; const a = document.getElementById('plThTop'), b = document.getElementById('plThBot'); if (a) a.value = d.top; if (b) b.value = d.bot; ytThPrevMount(); thmAuto(ep); (document.getElementById('plThPrev') || document.querySelector('[data-thm-tx]'))?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (t.hasAttribute('data-pl-subskip')) { const { it } = evalSteps('youtube'); if (it.ep) { db.ytSubSkip = db.ytSubSkip || {}; db.ytSubSkip[it.ep.ep] = true; persist(); repaint('youtube', true); } return; }
    if (t.hasAttribute('data-pl-ytrestart')) { t.disabled = true; runnerFetch('/restart', {}).then(() => { toast('실행기를 다시 켜는 중이에요…'); setTimeout(() => runnerRefresh().then(() => repaint('youtube', true)), 4000); }).catch(e => { t.disabled = false; toast(e.message); }); return; }
    if (t.hasAttribute('data-pl-ytreset')) { ytResetAll(); return; }
    if (t.dataset.plWiphide) { ytWipPurge(t.dataset.plWiphide); return; }
    if (t.dataset.plYtpick) { selectYt(t.dataset.plYtpick); T.view.youtube = null; repaint('youtube', true); return; }
    if (t.dataset.plYlchip) { if (YL.url.trim() && (YL.more || []).length < 4 && YL.url.trim() !== t.dataset.plYlchip) { const k = YL.more.findIndex(x => !x.trim()); if (k >= 0) YL.more[k] = t.dataset.plYlchip; else YL.more.push(t.dataset.plYlchip); repaint('youtube', true); toast('링크를 하나 더 넣었어요.'); return; } ylSetUrl(t.dataset.plYlchip, true); return; }
    if (t.hasAttribute('data-yl-more-add')) { YL.more = YL.more || []; if (YL.more.length < 4) YL.more.push(''); repaint('youtube', true); setTimeout(() => { const i = document.querySelector(`[data-yl-more="${YL.more.length - 1}"]`); if (i) i.focus(); }, 30); return; }
    if (t.dataset.ylMoreDel != null) { YL.more.splice(+t.dataset.ylMoreDel, 1); repaint('youtube', true); return; }
    if (t.hasAttribute('data-pl-outtoggle')) { T.outOpen = !ytOutOpen(); ytOutRefresh(); return; }
    if (t.dataset.plOutmode) { YP.mode = t.dataset.plOutmode === 'mock' ? 'mock' : 'real'; ytOutRefresh(); return; }
    if (t.dataset.yaFxpick) { const { it } = ctx(); ytPipe.fxPack = t.dataset.yaFxpick; ytPipe.fxIdea = it.idea ? it.idea.id : ''; repaint('youtube', true); return; }
    if (t.dataset.yaVtype) { const { it } = ctx(); ytPipe.vtype = t.dataset.yaVtype; ytPipe.vtypeIdea = it.idea ? it.idea.id : ''; repaint('youtube', true); return; }
    if (t.dataset.yaTarget != null) { const { it } = ctx(); ytPipe.target = +t.dataset.yaTarget || 0; ytPipe.targetIdea = it.idea ? it.idea.id : ''; repaint('youtube', true); return; }
    if (t.dataset.plHlurl != null) { if (typeof window.ytHighlightSetUrl === 'function') window.ytHighlightSetUrl(t.dataset.plHlurl); return; }
    if (t.dataset.yaAsiapart) { const ep = ctx().it.ep; if (!ep) return; const k = t.dataset.yaAsiapart, off = new Set(ep.asiaOff || []); off.has(k) ? off.delete(k) : off.add(k); t.disabled = true;
      runnerFetch('/asiaparts', { ep: ep.ep, off: [...off] }).then(r => { toast((off.has(k) ? '뺐어요.' : '넣었어요.') + (r.restyle ? ' Claude 없이 바로 다시 그려요 (1~2분).' : ' 스타일을 입힐 때 반영돼요.'));
        return (r.restyle ? runnerFetch('/run', { ep: ep.ep, steps: ['aistyle'], marks: { edits: [] } }) : Promise.resolve()).then(() => runnerRefresh()); }).catch(err => { t.disabled = false; toast(err.message); }); return; }
    if (t.dataset.yaBand) { const ep = ctx().it.ep; if (!ep) return; t.disabled = true;
      runnerFetch('/band', { ep: ep.ep, band: t.dataset.yaBand === '1' }).then(r => { toast((r.band ? '제목 띠 + 꽉 찬 영상으로 바꿔요.' : '가운데 칸 틀로 바꿔요.') + (r.restyle ? ' Claude 없이 바로 다시 그려요 (1~2분).' : ' 스타일을 입힐 때 이 틀로 그려요.'));
        return (r.restyle ? runnerFetch('/run', { ep: ep.ep, steps: ['aistyle'], marks: { edits: [] } }) : Promise.resolve()).then(() => runnerRefresh()); }).catch(err => { t.disabled = false; toast(err.message); }); return; }
    if (t.dataset.plIntrologo != null) { const { it } = evalSteps('youtube'); ytBrandDraft(it.ep).logo = t.dataset.plIntrologo === '1'; return repaint('youtube', true); }
    if (t.dataset.yaSlow) { const ep = ctx().it.ep; if (!ep) return; t.disabled = true; runnerFetch('/slow', { ep: ep.ep, slow: t.dataset.yaSlow }).then(r => { const now = r.reset && runnerApi >= 81; toast(!r.reset ? '그대로예요.' : (r.slow === 'off' ? '슬로우를 빼요.' : r.slow === 'on' ? '슬로우를 넣어요.' : '1차 컷 그대로 돌려요.') + (now ? ' 1차 컷을 바로 다시 그려요 (Claude 없이, 1~2분).' : ' 스타일 입히기를 다시 하면 반영돼요.')); return (now ? runnerFetch('/run', { ep: ep.ep, steps: ['aicut'], slowOnly: true }) : Promise.resolve()).then(() => runnerRefresh()); }).catch(err => { t.disabled = false; toast(err.message); }); return; }
    if (t.dataset.yaLookpick) { const { it } = ctx(); ytPipe.look = t.dataset.yaLookpick; ytPipe.lookIdea = it.idea ? it.idea.id : ''; if (isRef(ytPipe.look) && (RA.st[ytPipe.look.slice(4)] || {}).status === 'done') RA.open = ytPipe.look.slice(4); repaint('youtube', true); return; }
    if (t.dataset.yaRefopen) { RA.open = RA.open === t.dataset.yaRefopen ? '' : t.dataset.yaRefopen; repaint('youtube', true); return; }
    if (t.dataset.yaRefan) { if (t.dataset.yaConfirm && !confirm(t.dataset.yaConfirm)) return; const { it } = ctx(), id = t.dataset.yaRefan; t.disabled = true;
      refStart(id, it.idea ? ytCh(it.idea) : ytTab(), t).then(() => toast('레퍼런스를 분석해요. 하나에 2~5분 걸려요.'), () => {});
      return; }
    if (t.hasAttribute('data-pl-ytchange')) { ytLinkReset(); adapter('youtube').fresh(); T.view.youtube = 0; repaint('youtube', true); return; }
    if (t.dataset.plYsrc) { const u = t.dataset.plYsrc, i = document.querySelector('#plRoot [data-ya-new="url"]'); ytPipe.url = u; if (i) i.value = u; return; }
    if (t.dataset.plInstamode) { S.instaMode = t.dataset.plInstamode; save(); adapter('insta').fresh(); T.view.insta = 0; repaint('insta', true); return; }
    if (t.hasAttribute('data-pl-manualmode')) { T.manual[c] = true; T.err[c] = ''; repaint(c, true); return; }
    if (t.hasAttribute('data-pl-retryauto')) { T.manual[c] = false; T.err[c] = ''; T.askCopied[c] = false; repaint(c, true); return; }
    if (t.hasAttribute('data-pl-recopy')) { const { it } = ctx(); manualCopy(c, it); return; }
    if (t.hasAttribute('data-pl-unapprove')) { const { it } = ctx(); if (it.post) { it.post.status = 'review'; it.post.updated = Date.now(); log('승인 취소: ' + it.post.title); persist(); T.view[c] = v; repaint(c, true); } return; }
    if (t.hasAttribute('data-pl-tgagain')) { const { it } = ctx(); tgConfirm(it.post, true); return; }
    if (t.hasAttribute('data-pl-tgauto')) { const { it } = ctx(); tgConfirm(it.post, false); return; }
    if (t.hasAttribute('data-pl-copyopen')) { const { it } = ctx(); if (it.post) copyOpen(c, it.post); return; }
    if (t.dataset.plLog) { T.logOpen = T.logOpen === t.dataset.plLog ? null : t.dataset.plLog; repaint(c, true); return; }
    if (t.hasAttribute('data-pl-run')) {
      const { it, steps } = ctx(); T.view[c] = v;
      const s = steps[v]; if (!s || (s.disabled && s.disabled(it))) return;
      T.err[c] = ''; const r = s.run(it);
      Promise.resolve(r).then(() => { if (!T.busy[c]) repaint(c, true); });
    }
  });
  document.addEventListener('click', e => {
    const y = e.target.closest('button[data-pl-tgyes]'); if (!y) return;
    closeModal(); tgSend(y.dataset.plTgyes, !!y.dataset.again);
  });
  document.addEventListener('click', e => {   // 시리즈 인트로 해제 → 일반 인트로(기존 테이프형)
    if (!e.target.closest('button[data-pl-brstyle-clear]')) return;
    const { it } = evalSteps('youtube'); const d = ytBrandDraft(it.ep); d.styles.intro = 'legacy'; d.sno = ''; repaint('youtube', true); ytBrPrevMount();
  });
  // 유튜브 실행기 버튼(data-ya-*)은 fieldnote-runner.js 가 처리한다. 누르는 순간 보고 있던 단계를 붙잡아 두고, 끝나면 다시 그린다.
  document.addEventListener('click', e => {
    if (e.target.closest('#plRoot [data-yp-format]')) { S.sel.youtube = { empty: true }; save(); return; }
    const b = e.target.closest('#plRoot [data-ya-run], #plRoot [data-ya-steps], #plRoot [data-ya-act], #plRoot [data-ya-recopen]'); if (!b) return;
    const root = b.closest('#plRoot'); T.view.youtube = +root.dataset.v;
    if (b.dataset.yaAct === 'edit') T.redo1 = {};
    setTimeout(() => repaint('youtube', true), 700);
  }, true);
  document.addEventListener('change', e => {
    const fr = e.target.closest('input[data-fx-ref]');
    if (fr) { const id = fr.dataset.fxRef, v = fr.value.trim(); if (v && !/^https?:\/\//i.test(v)) { toast('https:// 로 시작하는 링크를 넣어 주세요.'); return; } if (v) S.fxRefs[id] = v; else delete S.fxRefs[id]; save(); repaint('youtube', true); return; }
    const sel = e.target.closest('select[data-pl-item]');
    if (sel) { const root = sel.closest('#plRoot'), c = root.dataset.c; if (!sel.value) return; adapter(c).select(sel.value); T.view[c] = null; T.err[c] = ''; T.manual[c] = false; T.askCopied[c] = false; if (c === 'youtube' || c === 'insta') render(); else repaint(c, true); return; }
    const ck = e.target.closest('input[data-pl-check]');
    if (ck) { const c = ck.closest('#plRoot').dataset.c, { it } = evalSteps(c); if (it.post) { it.post.checks[+ck.dataset.plCheck] = ck.checked; it.post.updated = Date.now(); persist(); T.err[c] = ''; repaint(c, true); } return; }
    const seen = e.target.closest('input[data-pl-seen]'); if (seen) T.seen[seen.dataset.plSeen] = seen.checked;
  });
  document.addEventListener('input', e => {
    const t = e.target, c = t.closest && t.closest('#plRoot') && t.closest('#plRoot').dataset.c;
    if (!c) return;
    if (t.id === 'plLinkUrl') LK(c).url = t.value;
    else if (t.id === 'plLinkPaste') LK(c).paste = t.value;
    else if (t.id === 'plLinkAnswer') LK(c).answer = t.value;
    else if (t.id === 'plCustom') T.custom[c] = t.value;
    else if (t.id === 'plAnswer') T.answer[c] = t.value;
    else if (t.dataset.plUrlinput) T.url[t.dataset.plUrlinput] = t.value;
    else if (t.dataset.fpReel || t.dataset.fpShot) { const r = window.FNPlan && FNPlan.current(); if (!r) return; if (t.dataset.fpReel) r[t.dataset.fpReel] = t.value; else { const [i, f] = t.dataset.fpShot.split(':'); if (r.shots[+i]) r.shots[+i][f] = t.value; } FNPlan.touch(r); }
    else if (t.hasAttribute('data-pl-caption')) { const p = c === 'insta' && window.InstaToon.current(); if (p) { p.caption = t.value; persist(); } }
    else if (t.id === 'plYlFile') ylUpload(t.files && t.files[0]);
    else if (t.dataset.plSub) { const { it } = evalSteps('youtube'), d = ytSubDraft(it.ep); d[t.dataset.plSub] = t.type === 'checkbox' ? t.checked : t.value; if (it.ep?.channel === 'yt-asia' && ['capFont','capStyle'].includes(t.dataset.plSub)) {
        const editor = SED[it.ep.ep];
        if (editor?.rows?.length) { editor.edited = true; editor.renderedSig = ''; editor.drawCaption?.(); editor.keep?.(); }
      }
      if (t.dataset.plSub === 'kimLook' && it.ep && runnerApi >= 166 && (KLSENT[it.ep.ep] || t.value !== (it.ep.subsOpt?.kimLook || 'tape')) && (it.ep.steps || []).some(x => x.id === 'aistyle' && (x.status === 'done' || KLSENT[it.ep.ep]))) {
        // 디자인을 바꾸면 영상 위 칸을 바로 다시 그려요 (Claude 없이). 그리는 중에 또 고르면 실행기가 마지막에 고른 것으로 다시 시작해요 (api 168).
        // 실행기가 못 받으면 표시도 저장된 디자인으로 되돌려요: 고른 표시와 영상이 다르게 남지 않게.
        const e0 = it.ep, n = KLSENT[e0.ep] = (KLSENT[e0.ep] || 0) + 1; persist();
        runnerFetch('/run', { ep: e0.ep, step: 'aistyle', kimLook: t.value })
          .then(() => { if (n === KLSENT[e0.ep]) toast(runnerApi >= 168 ? '고른 제목판으로 다시 그려요. 자막은 그대로예요.' : '위 제목판을 새 디자인으로 다시 그려요. 자막은 그다음 다시 돌려 주세요.'); runnerRefresh(); })
          .catch(async err => { await runnerRefresh(); if (n !== KLSENT[e0.ep]) return; const now = runnerData.episodes?.find(x => x.ep === e0.ep) || e0; ytSubDraft(now).kimLook = now.subsOpt?.kimLook || 'tape'; repaint('youtube', true); toast('제목판을 못 바꿨어요. 끝난 뒤 다시 골라 주세요. ' + err.message); });
      }
      if (t.dataset.plSub === 'kimHeader') {
        if (t.checked) d.techLang = d.speechLang = 'ko';
        persist(); repaint('youtube', true); return;
      }
      if (['speechLang','techLang'].includes(t.dataset.plSub)) d.langSet = true;
      if (['speechLang','techLang'].includes(t.dataset.plSub) && ['yt-wrestling','yt-wrestling-kr'].includes(it.ep?.channel)) {
        d.kimHeader = d.techLang==='ko' && d.speechLang==='ko'; persist(); repaint('youtube', true); return;
      }
      if (t.dataset.plSub === 'nobottom') { persist(); repaint('youtube', true); return; } if (t.type === 'radio') t.closest('[role=radiogroup]')?.querySelectorAll('label').forEach(l => { l.classList.toggle('on', l.contains(t)); if (l.hasAttribute('data-cap-card')) l.style.borderColor = l.contains(t) ? 'var(--accent,#3b82f6)' : 'var(--line)'; }); }
    else if (t.hasAttribute('data-pl-thside')) { const ep = evalSteps('youtube').it.ep; if (ep) { TSC.side[ep.ep] = t.value; repaint('youtube', true); } }
    else if (t.id === 'plThNote') { const { it } = evalSteps('youtube'); if (it.ep) TCI.note[it.ep.ep] = t.value; }
    else if (t.dataset.plTh === 'accent' || t.dataset.plTh === 'mark') { const { it } = evalSteps('youtube'), k = t.dataset.plTh, v = k === 'accent' ? thHex(t.value) : t.value; if (!v) return;
      ytThumbDraft(it.ep)[k] = v; db[k === 'accent' ? 'ytThumbAccent' : 'ytThumbMark'] = v; persist();
      const g = t.closest('[data-th-group]'); if (g) { g.querySelectorAll('.pl-chip').forEach(c => c.classList.toggle('on', k === 'accent' && t.type === 'color' ? c.dataset.v === 'custom' : c.dataset.v === v)); if (k === 'accent') { const m = document.querySelector('[data-th-group="mark"]'); if (m) m.querySelectorAll('.pl-chip').forEach(c => { const sp = c.querySelector('span > span'); if (sp) sp.style.cssText = thEmCss(v, c.dataset.v); }); } }
      ytThPrevMount(); thmAuto(it.ep); }
    else if (t.dataset.plTh) { const { it } = evalSteps('youtube'); ytThumbDraft(it.ep)[t.dataset.plTh] = t.value; if (t.dataset.plTh === 'font' || t.dataset.plTh === 'fontEn') { db[t.dataset.plTh === 'font' ? 'ytThumbFont' : 'ytThumbFontEn'] = t.value; persist(); t.closest('[role=radiogroup]').querySelectorAll('.pl-chip').forEach(c => c.classList.toggle('on', c.contains(t))); } ytThPrevMount(); if (!['top', 'bot'].includes(t.dataset.plTh)) thmAuto(it.ep); }
    else if (t.dataset.plBrlook) { const { it } = evalSteps('youtube'), k = t.dataset.plBrlook; ytBrandDraft(it.ep).look[k] = k === 'font' ? t.value : String(t.value).replace('#', '').toUpperCase(); repaint('youtube', true); ytBrPrevMount(); }
    else if (t.dataset.plIntrostyle != null) { const { it } = evalSteps('youtube'); const d = ytBrandDraft(it.ep); const keep = d.istKeep = d.istKeep || {}; keep[d.ist.id] = { ist: d.ist, i1: d.i1, i2: d.i2 }; Object.assign(d, keep[t.value] || { ist: { id: t.value, scenes: [] }, i1: '', i2: '' });   /* 스타일마다 쓴 글·장면을 따로 기억 */ repaint('youtube', true); ytBrPrevMount(); }
    else if (t.dataset.plOutrostyle != null) { const { it } = evalSteps('youtube'); const d = ytBrandDraft(it.ep), keep = d.ostKeep = d.ostKeep || {}; keep[d.ost] = { o1: d.o1, o2: d.o2, cta: d.cta }; Object.assign(d, keep[t.value] || { o1: '', o2: '', cta: '' }, { ost: t.value }); repaint('youtube', true); ytBrPrevMount(); }
    else if (t.dataset.plBrstyle) { const { it } = evalSteps('youtube'); ytBrandDraft(it.ep).styles[t.dataset.plBrstyle] = t.value; repaint('youtube', true); ytBrPrevMount(); }
    else if (t.dataset.plBr) { const { it } = evalSteps('youtube'); ytBrandDraft(it.ep)[t.dataset.plBr] = t.value; ytBrPrevMount(); }
    else if (t.dataset.plTop) { const { it } = evalSteps('youtube'), [k, i] = t.dataset.plTop.split(':').map(Number), d = ytTopDraft(it.ep); if (d.ranks[k]) d.ranks[k][i] = t.value; }
    else if (t.dataset.plTopfont != null) { const { it } = evalSteps('youtube'); ytTopDraft(it.ep).font = t.value; t.closest('[role=radiogroup]')?.querySelectorAll('label').forEach(l => l.classList.toggle('on', l.contains(t))); }
    else if (t.dataset.plTi) { const { it } = evalSteps('youtube'); ytTitleDraft(it.ep)[t.dataset.plTi] = t.value; ytStPrevMount(); }
    else if (t.dataset.yaKeymemo != null) { const { it } = evalSteps('youtube'); if (it.idea) { it.idea.ytKeyMemo = t.value.slice(0, 800); document.querySelectorAll('[data-ya-keymemo]').forEach(o => { if (o !== t) o.value = t.value; }); clearTimeout(ytBriefSave); ytBriefSave = setTimeout(() => persist(), 700); } }
    else if (t.dataset.yaBrief != null) { const { it } = evalSteps('youtube'); if (it.idea) { it.idea.ytBrief = t.value.slice(0, 1500); clearTimeout(ytBriefSave); ytBriefSave = setTimeout(() => persist(), 700); } }
    else if (t.dataset.ylMore != null) { YL.more[+t.dataset.ylMore] = t.value; }
    else if (t.dataset.yl) { if (t.dataset.yl === 'url') ylSetUrl(t.value); else if (t.dataset.yl === 'title') { YL.title = t.value; YL.edited = true; } else YL.view = t.value; }
    else if (t.dataset.yaNew === 'fxtimes') { const { it } = evalSteps('youtube'); ytPipe.fxTimes = t.value; ytPipe.fxIdea = it.idea ? it.idea.id : ''; if (!ytPipe.fxPack) ytPipe.fxPack = ytFxPick(it, it.ep); document.querySelector('#plRoot [data-ya-act="fxpack"]')?.removeAttribute('disabled'); ytOutRefresh(); ytPrevSync(); }
    else if (t.dataset.yaNew === 'fxlabels') { const { it } = evalSteps('youtube'); ytPipe.fxLabels = t.value; ytPipe.fxIdea = it.idea ? it.idea.id : ''; if (!ytPipe.fxPack) ytPipe.fxPack = ytFxPick(it, it.ep); document.querySelector('#plRoot [data-ya-act="fxpack"]')?.removeAttribute('disabled'); ytOutRefresh(); ytPrevSync(); }
    else if (t.dataset.yaNew) { if (t.dataset.yaNew === 'url') ytPipe.url = t.value; else { ytPipe.ranges = t.value; ytOutRefresh(); } }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target.id === 'plLinkUrl') { e.preventDefault(); const c = e.target.closest('#plRoot').dataset.c; linkRead(c, false); } });
  document.addEventListener('submit', e => { const f = e.target.closest('[data-pl-urlform]'); if (f) { e.preventDefault(); f.closest('#plRoot').querySelector('.pl-primary')?.click(); } });

  // ===== 스타일 =====
  const css = document.createElement('style');
  css.textContent = `
.fp-reel{display:grid;gap:10px}.fp-shot{border:1px solid var(--line);border-radius:12px;padding:10px 14px 14px;display:grid;gap:8px;margin:0}.fp-shot legend{font-weight:700;padding:0 6px;color:var(--pc)}
.fp-make{display:grid;gap:12px;padding-left:20px}.fp-make pre{white-space:pre-wrap;font-size:13px;background:#0f1216;border:1px solid var(--line);border-radius:8px;padding:10px;margin:6px 0}
.pl-workspace{display:grid;grid-template-columns:minmax(0,1fr) 292px;gap:28px;align-items:start}
.pl-workspace-main{min-width:0}
.pl-desk{position:sticky;top:24px;align-self:start;min-width:0;padding:21px;background:linear-gradient(145deg,#171b21,#111419);border:1px solid var(--line);border-radius:14px;margin:0 0 20px}
.pl-desk-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.pl-desk-heading .eyebrow{font-size:10px;letter-spacing:1.7px;color:var(--muted)}
.pl-desk-state{display:flex;align-items:center;gap:5px;font-size:10px;color:var(--muted);white-space:nowrap}.pl-desk-state i{width:5px;height:5px;border-radius:50%;background:var(--muted)}.pl-desk-state.online i{background:var(--green)}
.pl-desk h2{font-size:21px;margin:15px 0 7px;letter-spacing:-.6px}.pl-desk-title{font-size:13px;color:var(--muted);margin:0 0 24px;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pl-desk-count{display:flex;align-items:baseline;justify-content:space-between;gap:8px;color:var(--muted);font-size:12px}.pl-desk-count strong{font-size:24px;color:var(--text);font-variant-numeric:tabular-nums}.pl-desk-count small{font-size:13px;font-weight:400;color:var(--muted)}
.pl-desk-progress{height:4px;background:#2a2f37;border-radius:4px;overflow:hidden;margin:8px 0 20px}.pl-desk-progress i{display:block;height:100%;background:#ff6b75;border-radius:4px;transition:width .2s}
.pl-desk-next{display:grid;gap:5px}.pl-desk-next>span{font-size:11px;color:var(--muted)}.pl-desk-next>b{font-size:16px}.pl-desk-next button,.pl-desk-thumb button{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;border:1px solid #39414c;background:#242a33;color:var(--text);border-radius:8px;padding:9px 11px;font-size:12px;font-weight:650;margin-top:6px;min-height:40px}
.pl-desk-thumb{border:1px solid #5b343c;background:linear-gradient(125deg,#2a191f,#1a171c);border-radius:10px;padding:15px;margin:22px 0 18px}.pl-desk-priority{font-size:9px;letter-spacing:1.5px;font-weight:700;color:#ff919b}.pl-desk-thumb h3{font-size:16px;margin:7px 0}.pl-desk-thumb p{font-size:12px;color:#c4aeb4;line-height:1.7;margin:0 0 13px}.pl-desk-thumb button{background:#e44e60;border-color:#e44e60;color:#fff;font-size:11px}.pl-desk-thumb small{display:block;font-size:10px;color:var(--muted);margin-top:8px}
.pl-desk-steps{display:grid;gap:3px;border-top:1px solid var(--line);padding-top:14px}.pl-desk-steps button{display:flex;align-items:center;gap:9px;text-align:left;background:transparent;border:1px solid transparent;border-radius:7px;padding:7px 5px;min-height:36px;font-size:12px;color:var(--text)}.pl-desk-steps button[aria-current]{background:#222831;border-color:#343e4c}.pl-desk-stepstate{margin-left:auto;font-size:10px;color:var(--muted)}.pl-desk-dot{font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums;min-width:21px}.pl-desk-dot.done{color:var(--green)}.pl-desk-dot.now{color:#ff919b}.pl-desk button:focus-visible{outline:2px solid #ff919b;outline-offset:3px}
@media(min-width:1101px) and (max-height:850px){.pl-desk{max-height:calc(100dvh - 48px);overflow-y:auto;scrollbar-width:thin}}
@media(max-width:1100px){.pl-workspace{grid-template-columns:minmax(0,1fr)}.pl-desk{position:static;max-width:none;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 24px}.pl-desk-heading,.pl-desk h2,.pl-desk-title{grid-column:1/-1}.pl-desk-thumb{grid-column:2;grid-row:4/7;margin:0}.pl-desk-steps{grid-column:1/-1;margin-top:18px}}
@media(max-width:600px){.pl-desk{display:block;padding:18px}.pl-desk-thumb{margin:20px 0}.pl-desk-steps{margin-top:0}}
.pl-head{margin:0 0 14px;--pc:var(--lime)}
.pl-head .eyebrow{color:var(--pc)}
.pl-head h1{font-size:28px;margin:2px 0 4px}
.pl-head p{margin:0;color:var(--muted);font-size:15px}
.pl{--pc:var(--lime);border:1px solid var(--line);border-top:4px solid var(--pc);background:var(--panel);border-radius:14px;padding:18px 20px 22px;margin:0 0 20px}
.pl-top{display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:space-between;margin-bottom:14px}
.pl-items{display:flex;gap:10px;align-items:center;flex-wrap:wrap;min-width:0;flex:1}
.pl-items label{display:flex;gap:8px;align-items:center;min-width:0;flex:1 1 260px;max-width:520px}
.pl-items label span{font-size:13px;color:var(--muted);flex:none}
.pl-items select{min-width:0;width:100%;min-height:42px;background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:9px;padding:0 10px;font-size:15px}
.pl-newbtn{min-height:42px;padding:0 14px;border-radius:9px;border:1px dashed var(--pc);background:transparent;color:var(--pc);font-weight:700;font-size:15px;cursor:pointer;white-space:nowrap}
.pl-wip{flex:1 1 100%;min-width:0}.pl-wip-h{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;margin-bottom:8px}.pl-wip-h b{font-size:16px}.pl-wip-reset{margin-left:auto;font:inherit;font-size:12px;padding:3px 10px;border-radius:999px;border:1px solid #c0392b;background:transparent;color:#c0392b;cursor:pointer}.pl-wip-reset:hover{background:#c0392b;color:#fff}.pl-wip-reset:focus-visible{outline:2px solid #c0392b;outline-offset:2px}
.kp-l{list-style:none;margin:0;padding:0;max-height:260px;overflow-y:auto}.kp-l li{display:grid;grid-template-columns:88px minmax(0,1fr) minmax(0,1.2fr) 104px;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--line)}.kp-l i{font-style:normal;font-size:12px;font-weight:700;color:var(--muted)}.kp-l .k-run i,.kp-l .k-hold i{color:#f2a33c}.kp-l .k-err i{color:#e0584a}.kp-l .k-done i{color:#3fae6a}
.kp-l li>.small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.kp-t{font:inherit;color:inherit;background:none;border:0;padding:0;text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kp-t:hover:not(:disabled){text-decoration:underline}.kp-a{white-space:nowrap;text-align:right}@media(max-width:700px){.kp-l li{grid-template-columns:80px 1fr auto}.kp-l li>.small{grid-column:1/-1;grid-row:2}}
.pl-wip-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;align-items:start;max-height:min(620px,70vh);overflow-y:auto;padding:2px 4px 6px 2px}
.pl-wc{position:relative;min-width:0;border:2px solid var(--line);border-radius:12px;background:var(--panel2);overflow:hidden}
.pl-wc-main{touch-action:manipulation;-webkit-user-select:none;user-select:none}.pl-wc:hover{border-color:#4a5563}.pl-wc:has(.pl-wc-main:active){border-color:var(--pc);opacity:.75}
.pl-wc.on{border-color:var(--pc);box-shadow:0 0 0 1px var(--pc)}
.pl-wc-main{display:flex;flex-direction:column;gap:4px;width:100%;text-align:left;padding:0 0 8px;border:0;background:transparent;color:var(--text);cursor:pointer;font:inherit}
.pl-wc-main img,.pl-wc-ph{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;object-position:50% 30%;background:#1b2027}.pl-wc-ph{display:grid;place-items:center;font-size:26px}
.pl-wc.s-wip,.pl-wst.s-wip{--ws:#ff9f1c}.pl-wc.s-done,.pl-wst.s-done{--ws:#2fd06f}.pl-wc.s-idle,.pl-wst.s-idle,.pl-wc.s-unknown,.pl-wst.s-unknown{--ws:#8b95a3}
.pl-wst{display:inline-block;padding:3px 10px;border-radius:999px;background:var(--ws);color:#0b0d10;font-size:13px;font-weight:800;line-height:1.35;white-space:nowrap}
.pl-wc-img{position:relative;display:block}.pl-wc-img::after{content:'';position:absolute;inset:0;border:5px solid var(--ws);pointer-events:none}.pl-wc-img .pl-wst{position:absolute;top:0;left:0;z-index:1;border-radius:0 0 10px 0;padding:5px 12px 5px 10px;font-size:14px}
.pl-wc.s-idle .pl-wc-img img{filter:grayscale(1) brightness(.5)}.pl-wc.s-idle .pl-wc-img::after,.pl-wc.s-unknown .pl-wc-img::after{border-width:2px}
.pl-wc-t{padding:0 10px;font-size:14px;font-weight:700;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
.pl-wc-s{padding:0 10px;font-size:12px;color:var(--muted);line-height:1.4}
.pl-wc-group{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;margin-top:6px;padding:8px 2px 4px;border-top:1px solid var(--line);font-size:14px}.pl-wc-group span{font-size:12px;color:var(--muted)}.pl-wc-group.st b{color:#5cc8ff}.pl-au{border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 10px;display:grid;gap:8px}.pl-au.on{border-color:#ff9f1c}.pl-au.on .pl-au-h>b{color:#ff9f1c}.pl-au p{margin:0}.pl-au-h{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}.pl-au-btns{display:flex;gap:8px;margin-left:auto}.pl-au-pick{max-height:300px;overflow:auto;display:grid;gap:2px}.pl-au-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:5px 0;font-size:14px;cursor:pointer}.pl-au-row input{width:18px;height:18px}div.pl-au-row{grid-template-columns:minmax(0,1fr) auto;cursor:default}.pl-wc-group.wip b{color:#ff9f1c}.pl-wc-group.done b{color:#2fd06f}
.pl-wc.st{border-color:#2b6f96}.pl-wc.st.on{border-color:var(--pc)}.pl-wc-from{align-self:flex-start;margin:4px 10px 0;padding:2px 8px;border-radius:999px;background:#12394f;color:#9bdcff;font-size:12px;font-weight:700}
.pl-wbs{display:flex;gap:4px;flex-wrap:wrap;margin-top:3px}.pl-wbs .b{font-style:normal;font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid var(--line);color:var(--text)}
.pl-wbs .run{border-color:#3ddc84;color:#3ddc84}.pl-wbs .gate{border-color:#f2c94c;color:#f2c94c}.pl-wbs .fail{border-color:#ff6b6b;color:#ff6b6b}.pl-wbs .vid{border-color:var(--pc,#9ad);color:var(--text);background:#1d2630}
.pl-wc-ai{margin:0 10px 10px;display:flex}.pl-wc-ai select{appearance:none;-webkit-appearance:none;field-sizing:content;width:auto;max-width:100%;min-height:0;height:26px;border:0;border-radius:999px;padding:0 24px 0 11px;font-family:inherit;font-size:12px;font-weight:700;line-height:26px;color:#111;cursor:pointer;background:var(--ai)}.pl-wc-ai{position:relative;width:fit-content}.pl-wc-ai::after{content:'▾';position:absolute;right:9px;top:50%;transform:translateY(-50%);font-size:11px;color:#111;pointer-events:none}.pl-wc-ai select:focus-visible{outline:2px solid #fff;outline-offset:2px}.pl-wc-ai option{color:#111;background:#fff}.pl-wc-ai.claude{--ai:#f08a4b}.pl-wc-ai.codex{--ai:#b4bac3}.pl-wc-ai.gemini{--ai:linear-gradient(90deg,#ff8f8f,#ffc46b,#f3ec78,#86e29b,#7cc4ff,#c79bff)}.pl-wc-ai.off{opacity:.6}.pl-wc-ai.off:hover,.pl-wc-ai.off:focus-within{opacity:1}
.pl-wc-x{position:absolute;top:4px;right:4px;width:28px;height:28px;border-radius:50%;border:0;background:rgba(0,0,0,.65);color:#fff;font-size:16px;line-height:1;cursor:pointer}
.pl-wc-new{display:grid;place-items:center;min-height:120px;border-style:dashed;border-color:var(--pc);background:transparent;color:var(--pc);font-weight:700;font-size:15px;cursor:pointer;padding:0 10px}
.pl-wpub{margin-top:6px;font-size:13px;color:var(--muted)}.pl-wpub ul{margin:6px 0 0;padding-left:18px}.pl-wpub ul.pl-gone{padding:0;list-style:none;max-height:300px;overflow:auto}.pl-gone li{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)}.pl-gone li span{min-width:0;overflow-wrap:anywhere}.pl-gone .btn{flex:none}
@media(max-width:760px){.pl-wip-row{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}}
.pl-newbtn:hover{background:color-mix(in srgb,var(--pc) 12%,transparent)}
.pl-chips{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}
.pl-chip{min-height:38px;padding:0 14px;border-radius:99px;border:1px solid var(--line);background:transparent;color:var(--text);font-size:14px;cursor:pointer}
.pl-chip.on{border-color:var(--pc);background:color-mix(in srgb,var(--pc) 16%,transparent);font-weight:700}
.pl-instamode{margin:0}
.pl-bar{list-style:none;margin:0 0 16px;padding:0;display:flex;gap:6px;flex-wrap:wrap}
.pl-bar li{flex:1 1 0;min-width:96px}
.pl-bar button{width:100%;min-height:46px;display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--panel2);color:var(--muted);font-size:14px;text-align:left;cursor:pointer}
.pl-bar button:disabled{cursor:default;opacity:.7}
.pl-n{flex:none;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:13px;border:2px solid var(--line);background:transparent}
.pl-nm{min-width:0;font-size:13px;line-height:1.25;font-weight:600;overflow-wrap:anywhere}
.pl-bar .done button{color:var(--text)}
.pl-bar .done .pl-n{background:var(--green);border-color:var(--green);color:#0b1f15}
.pl-bar .now button{border-color:var(--pc);color:var(--text)}
.pl-bar .now .pl-n{background:var(--pc);border-color:var(--pc);color:#111}
.pl-bar .view button{box-shadow:0 0 0 2px color-mix(in srgb,var(--pc) 55%,transparent)}
.pl-card{border:1px solid var(--line);background:#12151a;border-radius:12px;padding:20px}
.pl-steplabel{font-size:13px;color:var(--pc);font-weight:800;letter-spacing:.02em}
.pl-tag{margin-left:8px;color:var(--orange);font-weight:700}
.pl-card h2{font-size:24px;margin:4px 0 6px}
.pl-desc{margin:0 0 16px;font-size:16px;color:#d5d9df}
.pl-note{font-size:15px;color:#c3c8cf;margin:0 0 12px}
.pl-link-in{display:grid;gap:10px;margin:0 0 14px}
.pl-link-label{font-size:16px;font-weight:700;color:var(--text)}
.pl-biginput{min-height:58px;font-size:18px}
.pl-bigbtn{min-height:58px;font-size:19px;width:100%}
.pl-link-read{display:flex;gap:14px;align-items:flex-start;border:1px solid var(--line);background:var(--panel2);border-radius:12px;padding:12px;margin:0 0 10px}
.pl-link-thumb{width:112px;height:76px;object-fit:cover;border-radius:8px;flex:none;background:#0f1216}
.pl-link-meta{display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
.pl-warn{display:block;color:#ffd58a;background:#33291a;border:1px solid #5c4a24;border-radius:10px;padding:8px 12px;margin:8px 0;font-size:14px}
.pl-link-opts{display:grid;gap:10px;margin:12px 0}
.pl-link-opt{display:grid;gap:6px;text-align:left;padding:14px 16px;border-radius:12px;border:2px solid var(--line);background:var(--panel2);color:var(--text);font-size:16px;line-height:1.45;cursor:pointer}
.pl-link-opt:hover,.pl-link-opt:focus-visible{border-color:var(--pc);outline:none}
.pl-link-angle{font-size:14px;color:#c3c8cf}
.pl-link-cards{margin:0;padding-left:20px;font-size:13px;color:var(--muted)}
.pl-paste,.pl-list{margin-top:12px}
.pl-paste textarea{margin:8px 0}
@media(max-width:560px){.pl-link-read{flex-direction:column}.pl-link-thumb{width:100%;height:150px}}
.pl-primary{display:flex;width:100%;align-items:center;justify-content:center;min-height:64px;padding:0 24px;margin:6px 0 4px;border-radius:14px;border:2px solid var(--lime);background:var(--lime);color:#14200e;font-size:20px;font-weight:800;cursor:pointer;text-align:center;line-height:1.3}
.pl-primary:hover:not(:disabled){filter:brightness(1.07)}
.pl-primary:disabled{opacity:.4;cursor:not-allowed}
.pl-primary.again{background:transparent;color:var(--text);border-color:var(--line)}
.pl-primary.danger{background:#3a1f22;border-color:#6b3237;color:#ffb4b4}
.pl-primary:focus-visible,.pl-nav-btn:focus-visible,.pl-bar button:focus-visible,.pl-topic:focus-visible{outline:3px solid var(--pc);outline-offset:2px}
.pl-status{margin:4px 2px 0}
.pl-result{margin-top:14px;border:1px solid var(--line);border-left:4px solid var(--green);border-radius:10px;background:var(--panel2);padding:12px 14px;font-size:15px;overflow-wrap:anywhere}
.pl-result-h{font-size:12px;color:var(--muted);font-weight:700;margin-bottom:4px}
.pl-result video{width:100%;max-height:420px;border-radius:8px;background:#000;margin-bottom:8px}
.pl-player{margin:0 0 14px;border:1px solid var(--line);border-left:4px solid var(--pc);border-radius:12px;background:var(--panel2);padding:12px 14px}
.pl-player-h{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;margin-bottom:10px}.pl-player-h b{font-size:17px}.pl-player-v{font-size:13px;color:var(--muted);flex:1}
.pl-player video{display:block;margin:0 auto;max-width:100%;max-height:70vh;width:auto;height:auto;background:#000;border-radius:8px}
.pl-subs{margin:0 0 4px}.pl-logs{display:flex;gap:12px;flex-wrap:wrap;margin-top:4px}
.pl-files{list-style:none;margin:6px 0 0;padding:0;display:flex;gap:8px;flex-wrap:wrap}
.pl-nav{display:flex;justify-content:space-between;gap:10px;margin-top:16px}
.pl-nav-btn{min-height:46px;padding:0 20px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--text);font-size:16px;font-weight:700;cursor:pointer}
.pl-nav-btn:disabled{opacity:.35;cursor:not-allowed}
.pl-nav-btn.go{border-color:var(--lime);color:var(--lime)}
.pl-nav .pl-nav-btn:last-child{margin-left:auto}
.pl-finish{margin-top:14px;border:2px solid var(--pc);border-radius:12px;padding:14px;background:#171b21;font-size:15px}
.pl-picker{margin-bottom:6px}
.pl-empty{padding:4px 0 10px}.pl-topics{display:grid;gap:8px;margin-bottom:8px}
.pl-topic{display:flex;gap:10px;align-items:center;justify-content:space-between;text-align:left;min-height:52px;padding:10px 14px;border-radius:12px;border:2px solid var(--line);background:var(--panel2);color:var(--text);font-size:16px;line-height:1.4;cursor:pointer}
.pl-looks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:8px}
.pl-looks .pl-topic{justify-content:flex-start;align-items:flex-start;gap:12px}
.pl-lk-txt{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}
@media (max-width:640px){.pl-looks{grid-template-columns:1fr}}
.pl-out{margin:10px 0 14px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}
.pl-out-h{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:8px 14px;background:none;border:0;color:var(--text);font-size:15px;text-align:left;cursor:default}
.pl-out-h b{color:var(--pc)}
.pl-out-mini{color:var(--muted);font-size:13px;display:none;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pl-out-car{display:none;margin-left:auto;font-style:normal;color:var(--muted)}
.pl-out-b{display:flex;gap:16px;align-items:flex-start;padding:0 14px 12px}
.pl-out-pv{flex:none;width:120px;height:213px;border-radius:10px;overflow:hidden;background:#000;border:1px solid rgba(255,255,255,.18);position:relative}
.pl-out-mock{display:block;width:120px;height:213px;overflow:hidden}.pl-out-mock.dim{opacity:.45}
.pl-out-mock .lm{transform:scale(1.4286);transform-origin:0 0;border:0;border-radius:0}
.pl-out-vid{display:block;width:120px;height:213px;object-fit:cover;background:#000}
.pl-out-tx{flex:1;min-width:0;display:grid;gap:8px;align-content:start}
.pl-out-line{margin:0;display:flex;flex-wrap:wrap;gap:4px 14px;font-size:14px;line-height:1.5}
.pl-out-line span{white-space:nowrap}.pl-out-line i{font-style:normal;color:var(--muted);font-size:12px;margin-right:2px}.pl-out-line small{color:var(--muted)}
.pl-out-seg{display:inline-flex;border:1px solid var(--line);border-radius:10px;overflow:hidden;justify-self:start}
.pl-out-seg button{min-height:40px;padding:0 14px;background:none;border:0;color:var(--text);font-size:14px;cursor:pointer}
.pl-out-seg button[aria-pressed="true"]{background:var(--pc);color:#000;font-weight:700}
.pl-out-st{margin:0;color:var(--muted)}.pl-out-st.err{color:#ff8a80}
.pl-vid{margin:0 0 10px}.pl-vid video{display:block;width:100%;max-width:300px;max-height:420px;aspect-ratio:9/16;border-radius:8px;background:#000;margin-bottom:4px}
.pl-fin{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start}
.pl-th{margin:0 0 10px}.pl-th img{display:block;max-width:240px;max-height:240px;width:auto;height:auto;border-radius:8px;border:1px solid var(--line)}
.pl-up{margin:4px 0 0;padding:10px 12px;max-height:220px;overflow:auto;white-space:pre-wrap;background:#0f1216;border:1px solid var(--line);border-radius:8px;font-size:13px;line-height:1.5}
.lm .lm-vw{position:absolute;inset:0;overflow:hidden}
.lm .lm-mk{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.lm-mk .mk-o{fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:lm-mk-draw 3s ease-out infinite}
.lm-mk.glow .mk-o{filter:drop-shadow(0 0 1.5px #fff)}
.lm-mk .mk-l{opacity:0;animation:lm-mk-lab 3s linear infinite}.lm-mk text{font-size:6.5px;font-weight:900;paint-order:stroke;stroke:#000;stroke-width:1.3px;stroke-linejoin:round}
@keyframes lm-mk-draw{0%{stroke-dashoffset:1;opacity:1}20%{stroke-dashoffset:0}86%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes lm-mk-lab{0%,22%{opacity:0}30%,86%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.lm-mk .mk-o{animation:none;stroke-dashoffset:0}.lm-mk .mk-l{animation:none;opacity:1}}
.pl-lk-g{margin:16px 0 8px;font-size:15px}.pl-lk-g:first-child{margin-top:4px}.pl-lk-b{display:flex;flex-wrap:wrap;gap:4px;margin:3px 0}.pl-lk-b i{font-style:normal;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;border:1px solid var(--line);white-space:nowrap}.pl-brief{display:grid;gap:6px;margin:0 0 14px}.pl-brief textarea{width:100%;min-height:96px;resize:vertical;font:inherit;line-height:1.5}
.pl-yl-more{display:flex;gap:6px;align-items:center;margin-top:6px}.pl-yl-more .pl-input{flex:1}
.dr-list{display:grid;gap:12px}.dr{border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--panel2)}.dr.on{border-color:var(--pc,#c4f27b);box-shadow:0 0 0 1px var(--pc,#c4f27b) inset}
.dr-h{display:flex;gap:8px;align-items:center;cursor:pointer;font-size:16px}.dr-q{margin:4px 0 10px}
.dr-scenes{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px}.dr-sc{margin:0;display:grid;gap:6px;border:1px solid var(--line);border-radius:10px;padding:6px;background:var(--panel)}.dr-sc.off{opacity:.35}
.dr-img{position:relative;padding:0;border:0;background:#000;border-radius:8px;overflow:hidden;height:180px;cursor:pointer}.dr-img img{width:100%;height:100%;object-fit:contain;display:block}.dr-img span{position:absolute;inset:auto 6px 6px auto;background:rgba(0,0,0,.6);color:#fff;border-radius:6px;padding:0 6px;font-size:13px}
.dr-sc figcaption{font-size:13px;line-height:1.4}.dr-x{justify-self:start;padding:4px 10px}
.dr-vid{width:100%;max-width:520px;max-height:520px;border-radius:10px;background:#000;margin:12px 0 4px;display:block}
.mk-box{border:1px solid var(--line);border-radius:12px;padding:14px;margin:12px 0;background:var(--panel2)}
.mk-h{display:flex;flex-direction:column;gap:4px;margin-bottom:12px}.mk-h b{font-size:16px}
.mk-row{display:flex;gap:16px;align-items:flex-start}
.mk-stage{position:relative;flex:none;width:270px;aspect-ratio:9/16;border-radius:10px;overflow:hidden;background:#000;cursor:crosshair;touch-action:none;user-select:none}
.mk-stage:focus-visible{outline:3px solid var(--pc);outline-offset:2px}
.mk-stage img,.mk-stage video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
.mk-col{flex:none;width:270px;display:flex;flex-direction:column;gap:8px}.mk-col .mk-stage{width:100%}
.mv-go{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.mv-vid{position:relative;aspect-ratio:9/16;background:#000;border-radius:10px;overflow:hidden}.mv-vid video{position:absolute;inset:0;width:100%;height:100%}[data-mv-seek]{width:100%;min-height:32px;accent-color:var(--pc)}
.mv-edit{display:flex;gap:16px;flex-wrap:wrap}.mv-ctl{flex:1;min-width:220px;display:grid;gap:12px;align-content:start}.mv-ctl label.small{display:grid;gap:4px}.mv-ctl input[type=range]{width:100%;accent-color:var(--pc)}.mv-seg{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.mv-who{border:1px solid var(--line);border-left:4px solid var(--mv);border-radius:8px;padding:8px 12px;margin:0;display:grid;gap:6px}.mv-who legend{font-weight:700;padding:0 6px}
.mk-ctl{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.mk-ctl .pl-input{width:auto;padding:6px 8px}
.mk-tl{position:relative;height:30px;border-radius:8px;background:var(--panel);border:1px solid var(--line);cursor:pointer;overflow:hidden}
.mk-seg{position:absolute;top:5px;height:18px;border-radius:5px;border:0;padding:0;background:color-mix(in srgb,var(--pc,#c4f27b) 45%,transparent);cursor:pointer}.mk-seg.on{background:var(--pc,#c4f27b);box-shadow:0 0 0 2px #fff inset}.mk-seg.del{opacity:.25}
.mk-ph{position:absolute;top:0;bottom:0;width:2px;background:#fff;pointer-events:none;box-shadow:0 0 4px #000}
.mk-stage svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.mk-stage text{font:900 66px 'Apple SD Gothic Neo','Noto Sans KR',sans-serif;paint-order:stroke;stroke:#000;stroke-width:12px;stroke-linejoin:round}
.mk-ld{position:absolute;left:0;right:0;top:46%;text-align:center;color:#ccc}
.mk-side{flex:1;min-width:0;display:flex;flex-direction:column;gap:12px}
.mk-list{display:flex;flex-wrap:wrap;gap:6px}
.mk-chip{min-height:40px;padding:6px 12px;border-radius:99px;border:2px solid var(--line);background:none;color:var(--text);font-size:14px;cursor:pointer}
.mk-chip.on{border-color:var(--pc);background:color-mix(in srgb,var(--pc) 14%,transparent)}.mk-chip.del{text-decoration:line-through;opacity:.6}.mk-chip.add{border-style:dashed;color:var(--muted)}
.mk-f{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.mk-f label{display:grid;gap:6px;font-size:14px;color:#c3c8cf}.mk-f .wide{grid-column:1/-1;margin:0}
.mk-f input[type=range]{width:100%;min-height:40px;accent-color:var(--pc)}
.mk-time{display:grid;gap:8px;padding:12px;border:1px solid var(--pc);border-radius:10px;background:color-mix(in srgb,var(--pc) 7%,transparent)}.mk-time>b{font-size:14px}
.mk-go{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.mk-go .mk-msg{color:var(--muted)}
.mk.off .mk-stage{cursor:not-allowed;opacity:.75}
.mk-tabs{display:flex;gap:6px;margin:0 0 12px;border-bottom:1px solid var(--line)}.mk-tab{border:0;background:none;color:var(--muted);font:inherit;font-size:15px;font-weight:700;padding:8px 14px;border-bottom:3px solid transparent;cursor:pointer;margin-bottom:-1px}.mk-tab.on{color:var(--text);border-bottom-color:var(--pc)}.mk-n{display:inline-block;min-width:20px;padding:0 6px;border-radius:99px;background:var(--pc);color:#000;font-size:12px}
.pic-chip{display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 4px;position:relative}.pic-chip>i{position:absolute;left:4px;top:4px;width:36px;height:36px;display:grid;place-items:center;font-style:normal;font-size:12px;color:#fff;text-shadow:0 0 3px #000}.pic-chip img{width:36px;height:36px;object-fit:cover;border-radius:99px;display:block}.pic-add{cursor:pointer;display:inline-flex;align-items:center}
.pic-drawer{margin-top:12px;border:1px solid var(--line);border-radius:12px;padding:10px 12px}.pic-drawer summary{cursor:pointer;list-style:none;display:flex;gap:8px;align-items:baseline}.pic-drawer summary::-webkit-details-marker{display:none}
.meme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));grid-auto-rows:max-content;gap:8px;margin-top:10px;max-height:300px;overflow:auto}.meme.on{border:2px solid var(--pc)}.meme{position:relative;border:1px solid var(--line);border-radius:8px;background:#000;padding:0;overflow:hidden;cursor:pointer;aspect-ratio:1;color:#fff;font:inherit}.meme:hover,.meme:focus-visible{border-color:var(--pc);outline:none}.meme img,.meme video{width:100%;height:100%;object-fit:cover;display:block}.meme i{position:absolute;top:4px;left:4px;font-style:normal;font-size:10px;font-weight:700;background:rgba(0,0,0,.7);border-radius:4px;padding:1px 5px}.meme span{position:absolute;left:0;right:0;bottom:0;font-size:11px;padding:10px 5px 4px;background:linear-gradient(transparent,rgba(0,0,0,.85));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left}
.pic-drop{border:2px dashed var(--line);border-radius:12px;padding:28px 16px;text-align:center;line-height:1.7;color:#c3c8cf}
.br-el{cursor:move;touch-action:none;user-select:none;-webkit-user-select:none}.br-el:hover{outline:1px dashed #fff}.br-el.on,.br-el:focus-visible{outline:2px solid #4da3ff;outline-offset:2px}.br-el [data-br-size]{position:absolute;right:-9px;bottom:-9px;width:16px;height:16px;border-radius:50%;background:#4da3ff;border:2px solid #fff;cursor:nwse-resize;-webkit-text-stroke:0}.br-mid::after{content:'';position:absolute;left:50%;top:0;bottom:0;width:1px;background:#4da3ff}.br-tools{display:grid;gap:10px;max-width:614px;margin-top:14px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}.br-tools input[type=range]{width:100%;accent-color:var(--pc)}
.pic-cap.now{box-shadow:inset 4px 0 0 #ffd840;background:color-mix(in srgb,#ffd840 14%,transparent)}.pic-caps.cap-all{max-height:560px}.pic-capr{display:flex;gap:6px;align-items:stretch}.pic-capr .pic-cap{flex:1;min-width:0}.pic-ce{flex:none;min-width:64px;padding:0 10px;font-size:13px}.pic-cf{display:grid;gap:8px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel2)}.pic-cf label{display:grid;gap:4px;font-size:13px}.pic-cf textarea{resize:vertical;min-height:58px}.pic-caps{display:grid;grid-auto-rows:max-content;gap:4px;max-height:260px;overflow:auto;padding-right:2px}.pic-cap{display:flex;gap:10px;align-items:baseline;text-align:left;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--text);font:inherit;font-size:14px;padding:8px 10px;cursor:pointer;min-height:40px}.pic-cap b{flex:none;font-variant-numeric:tabular-nums;color:var(--muted);font-weight:600;font-size:12px;width:34px}.pic-cap.on{border-color:var(--pc);background:color-mix(in srgb,var(--pc) 16%,transparent)}.pic-cap.on b{color:var(--pc)}
.mk-tl.pic{cursor:col-resize}.mk-drag{position:absolute;top:3px;bottom:3px;display:none;border-radius:5px;background:color-mix(in srgb,#fff 35%,transparent);border:2px solid #fff;pointer-events:none}
.mk[data-mode=hl] .mk-col{width:360px}.mk[data-mode=hl] .mk-stage{cursor:pointer}.mk[data-mode=hl] details summary{cursor:pointer}
@media (max-width:640px){.mk-row{flex-direction:column;align-items:center}.mk-side{width:100%}.mk-f{grid-template-columns:1fr}}
.ya-mkpv{display:flex;gap:16px;align-items:flex-start;margin:4px 0 12px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}
.ya-mkpv-s{flex:none;width:168px;height:300px;border-radius:12px;overflow:hidden;background:#000}
.ya-mkpv-s .lm{transform:scale(2);transform-origin:0 0;border:0;border-radius:0}
.ya-mkpv-t{display:flex;flex-direction:column;gap:6px;min-width:0;line-height:1.5}.ya-mkpv-t b{font-size:16px}
@media (max-width:640px){.ya-mkpv{flex-direction:column;align-items:center}.ya-mkpv-t{width:100%}}
@media (max-width:640px){.pl-out-h{cursor:pointer}.pl-out-mini,.pl-out-car{display:block}.pl-out:not(.open) .pl-out-b{display:none}.pl-out.open .pl-out-car{transform:rotate(180deg)}.pl-out-b{flex-direction:column;align-items:center}.pl-out-tx{width:100%}.pl-out-line span{white-space:normal}}
.lm{position:relative;display:block;flex:none;width:84px;height:150px;border-radius:10px;overflow:hidden;background:#000;border:1px solid rgba(255,255,255,.18);pointer-events:none;font-style:normal;color:#fff;font-family:inherit}
.lm i,.lm u{font-style:normal;display:block}.lm u{display:inline;text-decoration:none;color:#3DE0C0}
.lm .lm-a{position:absolute;text-align:center;white-space:nowrap;line-height:1.2}
.lm .lm-v{position:absolute;inset:0;background:radial-gradient(ellipse 22% 30% at 50% 55%,rgba(150,165,190,.45),transparent 70%),linear-gradient(170deg,#6f7f96,#3b4658 55%,#262d3a)}
.lm .lm-w1{font-size:8px;font-weight:800;color:#fff;text-shadow:0 1px 2px #000}
.lm .lm-sub{font-size:6px;font-weight:800;color:#fff;text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000}
.lm .lm-s{font-size:4.5px;color:#fff}.lm .lm-b{font-weight:800;color:#fff}
.lm .lm-y{font-size:8px;font-weight:900;color:#FFD400;text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000}
.lm .lm-p{font-size:9px;font-weight:900;color:#FFD400;text-shadow:0 1px 2px #000}
.lm .lm-t1{font-weight:900;text-shadow:0 1px 2px #000}
.lm .lm-stamp{font-size:15px;font-weight:900;color:#FF2B2B;border:2px solid #FF2B2B;border-radius:4px;padding:0 3px;transform:translate(-50%,-50%) rotate(-10deg);background:rgba(0,0,0,.25)}
.pl-fxs{align-items:start}
.pl-fxc{border:2px solid var(--line);background:var(--panel2);border-radius:12px;display:flex;flex-direction:column;min-width:0}
.pl-fxc.on{border-color:var(--pc);background:color-mix(in srgb,var(--pc) 12%,var(--panel2))}
.pl-fxb{display:flex;gap:12px;align-items:flex-start;text-align:left;background:none;border:0;color:var(--text);font-size:16px;line-height:1.4;padding:10px 14px 4px;cursor:pointer;border-radius:12px;min-height:52px}
.pl-fxb:focus-visible{outline:3px solid var(--pc);outline-offset:2px}
.pl-fxl{margin:2px 0 0;padding-left:16px;font-size:13px;color:var(--muted);line-height:1.5}
.pl-fxlink{margin:0 14px 10px 110px;font-size:14px;color:var(--pc);align-self:flex-start;min-height:32px;display:inline-flex;align-items:center}
span.pl-fxlink{color:var(--muted)}
.pl-fxsel{margin:6px 0 10px;display:grid;gap:8px}
.pl-fxvidw{width:100%;max-width:260px;aspect-ratio:9/16;border-radius:12px;overflow:hidden;background:#000;border:1px solid var(--line)}
.pl-fxvid{width:100%;height:100%;border:0;display:block}
.pl-fxown{display:grid;gap:6px;font-size:14px;color:#c3c8cf;max-width:520px}
.fxm .fxm-v{transform-origin:50% 50%}
.fxm .fxm-flash{position:absolute;inset:0;background:#fff;opacity:0}
.fxm .fxm-dip{position:absolute;inset:0;background:#000;opacity:0}
.fxm .fxm-t{font-size:14px;font-weight:900;color:#fff;text-shadow:0 1px 3px #000,0 0 6px rgba(0,0,0,.6)}
.fxm .fxm-pop{color:#FFD400;font-size:17px;transform:rotate(-6deg)}
.fxm .fxm-word{color:#FFD400;display:inline-block}
.fxm .fxm-slow{padding:1px 3px;border-radius:3px;background:#FFE100;color:#000;font-size:5px;font-weight:900}
.fxm-calm .fxm-kb{animation:fxm-kb 2.4s linear infinite}
.fxm-calm .fxm-dip{animation:fxm-dip 2.4s linear infinite}
.fxm-calm .fxm-ding{animation:fxm-ding 2.4s linear infinite}
.fxm-punch .fxm-pz{animation:fxm-pz 2.4s linear infinite}
.fxm-punch .fxm-fl-p{animation:fxm-flp 2.4s linear infinite}
.fxm-punch .fxm-pop{animation:fxm-pop 2.4s linear infinite}
.fxm-punch .fxm-word{animation:fxm-word 2.4s linear infinite}
.fxm-match .fxm-mz{animation:fxm-mz 2.4s linear infinite}
.fxm-match .fxm-fl-m{animation:fxm-flm 2.4s linear infinite}
.fxm-match .fxm-slow{animation:fxm-slow 2.4s linear infinite}
.fxm-match .fxm-swish{animation:fxm-swish 2.4s linear infinite}
@keyframes fxm-kb{0%{transform:scale(1)}90%,100%{transform:scale(1.07)}}
@keyframes fxm-dip{0%{opacity:.55}7%{opacity:0}93%{opacity:0}100%{opacity:.55}}
@keyframes fxm-ding{0%,12%{opacity:0;transform:scale(.6)}18%{opacity:1;transform:scale(1.15)}30%{opacity:1;transform:scale(1)}55%,100%{opacity:0}}
@keyframes fxm-pz{0%{transform:scale(1)}7%{transform:scale(1.13)}14%,48%{transform:scale(1)}50%{transform:scale(1.04) translate(-3px,2px)}53%{transform:scale(1.04) translate(3px,-2px)}56%{transform:scale(1.04) translate(-2px,-1px)}59%{transform:scale(1.04) translate(2px,1px)}62%,100%{transform:scale(1)}}
@keyframes fxm-flp{0%,49%{opacity:0}50%{opacity:.85}53%,100%{opacity:0}}
@keyframes fxm-pop{0%,49%{opacity:0;transform:rotate(-6deg) scale(.4)}52%{opacity:1;transform:rotate(-6deg) scale(1.4)}58%,80%{opacity:1;transform:rotate(-6deg) scale(1)}90%,100%{opacity:0;transform:rotate(-6deg) scale(1)}}
@keyframes fxm-word{0%,49%{transform:scale(1)}53%{transform:scale(1.5)}60%,100%{transform:scale(1)}}
@keyframes fxm-mz{0%{transform:scale(1)}5%,60%{transform:scale(1.1)}64%{transform:scale(1.14) translate(-3px,2px)}67%{transform:scale(1.14) translate(3px,-2px)}70%{transform:scale(1.14) translate(-2px,-1px)}73%{transform:scale(1.14) translate(2px,1px)}76%,92%{transform:scale(1.1)}100%{transform:scale(1)}}
@keyframes fxm-flm{0%{opacity:.85}5%,100%{opacity:0}}
@keyframes fxm-slow{0%{opacity:0}4%,92%{opacity:1}100%{opacity:0}}
@keyframes fxm-swish{0%{opacity:0;transform:translateX(-14px)}6%,28%{opacity:1;transform:translateX(0)}40%,100%{opacity:0}}
.lm .lm-wd{font-size:7px;font-weight:900;font-style:italic;color:#fff;text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000}
.fxm .fxm-rep{padding:1px 3px;border-radius:2px;background:#E02020;color:#fff;font-size:4.5px;font-weight:900;opacity:0;animation:fxm-rep 2.4s linear infinite}
.fxm .fxm-box{padding:2px 0;background:#000;color:#fff;font-size:5px;font-weight:800;opacity:0}
.fxm .fxm-st0{animation:fxm-st0 2.4s linear infinite}.fxm .fxm-st1{animation:fxm-st1 2.4s linear infinite}.fxm .fxm-st2{animation:fxm-st2 2.4s linear infinite}
.fxm .fxm-ghost{position:absolute;top:34%;left:30%;width:34%;height:34%;border-radius:40%;background:rgba(255,255,255,.55);filter:blur(4px);opacity:0;animation:fxm-ghost 2.4s linear infinite}
.fxm .fxm-w1,.fxm .fxm-w2{opacity:0}.fxm .fxm-w1{animation:fxm-w1 2.4s linear infinite}.fxm .fxm-w2{animation:fxm-w2 2.4s linear infinite}
.fxm .fxm-wz{animation:fxm-wz 2.4s linear infinite}
.fxm .fxm-x{font-size:20px;font-weight:900;color:#FF2B2B;text-shadow:0 0 2px #000,0 1px 3px #000;transform:translate(-50%,0) scale(0);animation:fxm-x 2.4s linear infinite}
.fxm .fxm-pill{padding:3px 0;border-radius:99px;background:#1E88FF;color:#fff;font-size:5.5px;font-weight:800;opacity:0;animation:fxm-pill 2.4s linear infinite}
@keyframes fxm-rep{0%,68%{opacity:0}72%,80%{opacity:1}84%,92%{opacity:.2}96%,100%{opacity:1}}
@keyframes fxm-st0{0%,2%{opacity:0}4%,24%{opacity:1}28%,100%{opacity:0}}
@keyframes fxm-st1{0%,28%{opacity:0}32%,58%{opacity:1}62%,100%{opacity:0}}
@keyframes fxm-st2{0%,62%{opacity:0}66%,98%{opacity:1}100%{opacity:0}}
@keyframes fxm-ghost{0%,70%{opacity:0;transform:translateX(0)}76%{opacity:.8;transform:translateX(-6px)}90%{opacity:.5;transform:translateX(8px)}100%{opacity:0}}
@keyframes fxm-w1{0%,6%{opacity:0}9%,30%{opacity:1}33%,100%{opacity:0}}
@keyframes fxm-w2{0%,33%{opacity:0}36%,58%{opacity:1}61%,100%{opacity:0}}
@keyframes fxm-wz{0%{transform:scale(1)}4%{transform:scale(1.13)}10%,33%{transform:scale(1)}35%{transform:scale(1.13)}41%,100%{transform:scale(1)}}
@keyframes fxm-x{0%,64%{transform:translate(-50%,0) scale(0)}70%{transform:translate(-50%,0) scale(1.3)}76%,90%{transform:translate(-50%,0) scale(1)}96%,100%{transform:translate(-50%,0) scale(0)}}
@keyframes fxm-pill{0%,20%{opacity:0;transform:scale(.5)}26%{opacity:1;transform:scale(1.12)}32%,62%{opacity:1;transform:scale(1)}70%,100%{opacity:0;transform:scale(1)}}
.pl-pair{color:var(--pc)}.pl-lesson{margin:0 0 8px;color:var(--muted)}.pl-views{color:var(--muted);margin:0 0 0 0}
@media (prefers-reduced-motion:reduce){.fxm *{animation:none!important}}
.pl-topic.on{border-color:var(--pc);background:color-mix(in srgb,var(--pc) 12%,var(--panel2))}
.pl-prog{display:flex;align-items:center;gap:12px;margin:0 0 10px;font-size:13px;color:var(--muted)}.pl-prog b{color:var(--text)}
.pl-prog>i{flex:1;height:6px;border-radius:99px;background:var(--line);overflow:hidden}.pl-prog>i>i{display:block;height:100%;background:var(--pc);border-radius:99px;transition:width .4s}
.pl-yt .pl-bar{flex-wrap:nowrap;gap:0;overflow-x:auto;padding:4px 0 2px;margin-bottom:14px}
.pl-yt .pl-bar li{flex:1 1 0;min-width:72px;position:relative}
.pl-yt .pl-bar li+li::before{content:"";position:absolute;top:19px;left:calc(-50% + 16px);right:calc(50% + 16px);height:2px;background:var(--line)}
.pl-yt .pl-bar li.done+li::before{background:var(--green)}
.pl-yt .pl-bar button{flex-direction:column;justify-content:flex-start;gap:6px;min-height:0;padding:4px 2px;border:0;background:transparent;text-align:center;font-size:12px;border-radius:8px}
.pl-yt .pl-bar .pl-n{width:30px;height:30px;font-size:13px;background:var(--panel2);position:relative;z-index:1}
.pl-yt .pl-bar .done .pl-n{background:var(--green);border-color:var(--green);color:#0b1f15}.pl-yt .pl-bar .now .pl-n{background:var(--pc);border-color:var(--pc);color:#111}
.pl-yt .pl-nm{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.3}
.pl-yt .pl-bar .view button{box-shadow:none;color:var(--text);font-weight:800}.pl-yt .pl-bar .view .pl-n{box-shadow:0 0 0 4px color-mix(in srgb,var(--pc) 35%,transparent)}
.pl-yt .pl-bar .now button{border:0}
.pl-run{margin:0 0 16px;padding:14px 16px;border-radius:12px;border:1px solid color-mix(in srgb,var(--pc) 55%,var(--line));background:color-mix(in srgb,var(--pc) 9%,var(--panel2));font-size:14px;line-height:1.5}
.pl-run b:first-child{font-size:26px;font-weight:900;color:var(--text);margin-right:4px;vertical-align:-2px}
.pl-run>div{height:10px!important;margin-top:10px!important}
.pl-yt .pl-primary{min-height:56px;font-size:18px}
.pl-yt .pl-looks .pl-topic{position:relative}.pl-yt .pl-looks .pl-topic.on::after{content:"✓";position:absolute;top:8px;right:10px;width:22px;height:22px;border-radius:50%;background:var(--pc);color:#111;font-size:13px;font-weight:900;display:grid;place-items:center}
.pl-yt .pl-looks .pl-lk-txt .small{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.pl-yt .pl-looks .pl-lk-txt b{padding-right:26px}
.pl-topic em{font-style:normal;font-size:12px;color:var(--muted);border:1px solid var(--line);border-radius:6px;padding:1px 6px;flex:none}
.pl-help{margin:10px 0;font-size:14px}.pl-help summary{cursor:pointer;color:var(--pc);min-height:36px;display:flex;align-items:center}.pl-help ol{margin:6px 0 0;padding-left:20px;line-height:1.7}.pl-help code{background:var(--panel2);padding:1px 5px;border-radius:4px}
.pl-link{background:none;border:0;color:var(--pc);text-decoration:underline;cursor:pointer;font-size:14px;padding:6px 0;min-height:36px}
.pl-own{display:grid;gap:6px;margin:10px 0 6px;font-size:14px;color:#c3c8cf}
.pl-input{width:100%;min-height:48px;padding:0 14px;font-size:16px;border-radius:10px;border:2px solid var(--line);background:#0f1216;color:var(--text)}
.pl-input:focus,.pl-answer:focus{outline:none;border-color:var(--pc)}
.pl-answer{width:100%;min-height:180px;padding:12px 14px;font-size:15px;line-height:1.6;border-radius:12px;border:2px solid var(--line);background:#0f1216;color:var(--text);resize:vertical;font-family:inherit}
.pl-error{color:#ffb4b4;background:#3a1f22;border:1px solid #6b3237;border-radius:10px;padding:10px 14px;margin:10px 0;font-size:15px}
.pl-scr{margin:10px 0;display:grid;gap:8px}.pl-scr-l{display:grid;gap:6px;font-weight:600}.pl-scr textarea{width:100%;box-sizing:border-box;font:inherit;line-height:1.5}
.pl-error code{background:#241416;border-radius:4px;padding:1px 5px;overflow-wrap:anywhere}
.pl-checks{display:grid;gap:8px;margin:0 0 10px}
.pl-check{display:flex;gap:12px;align-items:center;min-height:52px;padding:8px 14px;border-radius:12px;border:2px solid var(--line);background:var(--panel2);font-size:15px;cursor:pointer}
.pl-check input{width:24px;height:24px;flex:none;accent-color:var(--pc)}
.pl-check:has(input:checked){border-color:var(--pc)}
.pl-url{display:grid;gap:8px;margin:6px 0 10px}
.pl-url>label:first-child{font-weight:700;font-size:15px}
.pl-peek summary{cursor:pointer;color:#c3c8cf;min-height:38px;display:flex;align-items:center;font-size:14px}
.pl-peek pre{white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.6;background:#0f1216;border:1px solid var(--line);border-radius:10px;padding:12px;max-height:260px;overflow:auto;margin:6px 0 0}
.pl-log{white-space:pre-wrap;font-size:12px;background:#0f1216;border:1px solid var(--line);border-radius:8px;padding:10px;max-height:220px;overflow:auto;margin:6px 0 0}
.pl-yl{display:grid;gap:8px;margin:12px 0}
.pl-yl label{display:grid;gap:4px;font-size:13px;color:#c3c8cf}
.pl-yl-url{font-size:16px;padding:12px}
.pl-yl-orig:empty{display:none}
.pl-ya-form{display:grid;gap:10px;grid-template-columns:1fr 1fr;margin:10px 0}
.pl-ck-2{display:grid;grid-template-columns:240px minmax(0,1fr);gap:20px;align-items:start;margin:4px 0 14px}.pl-ck-vid{max-width:250px;position:sticky;top:12px}.pl-ck-vid .pl-vid{margin:0}@media (max-width:760px){.pl-ck-2{grid-template-columns:1fr}.pl-ck-vid{position:static;max-width:200px}}
.pl-ck-vid video{width:100%;border-radius:10px;background:#000}
.pl-sc{margin:18px 0 0}.pl-sc h4{margin:0 0 6px;font-size:17px}.pl-sc table{width:100%;border-collapse:collapse}.pl-sc th,.pl-sc td{padding:11px 0;border-bottom:1px solid var(--line);text-align:left;font-weight:600;font-size:15px;vertical-align:top}.pl-sc thead th{font-size:13px;color:var(--muted)}.pl-sc th small{display:block;margin-top:2px;font-weight:400;font-size:13px;line-height:1.5;color:var(--muted)}.pl-sc tr>:last-child{width:84px;text-align:right;white-space:nowrap}.pl-sc td b{font-size:18px}.pl-sc .avg th,.pl-sc .avg td{border-bottom:0}.pl-sc p{margin:8px 0 0;font-size:14px;line-height:1.6}
.pl-looks-rec{grid-template-columns:1fr}
.pl-ck-sum{font-size:17px;margin:6px 0 10px}.pl-ck-sum.ok b{color:#2fcf8f}
.pl-ck{display:grid;gap:12px;margin:0 0 14px}.pl-ck-item{border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:grid;gap:10px}
.pl-ck-item p{margin:0}.pl-ck-h,.pl-ck-f{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.pl-ck-h b{font-size:16px}.pl-ck-ed{display:grid;gap:6px}
.pl-ck-ok{margin:6px 0 0;padding:0;list-style:none;display:grid;gap:6px;font-size:14px;line-height:1.5}
.pl-ya-form label{display:grid;gap:4px;font-size:13px;color:#c3c8cf}
.pl-ytabs{margin:0 0 8px}
.pl-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-bottom:10px}
.pl-gallery figure{margin:0}.pl-gallery canvas{width:100%;height:auto;border-radius:8px;border:1px solid var(--line);background:#fff}.pl-gallery figcaption{font-size:12px;color:var(--muted);text-align:center}
.pl-it{margin-bottom:12px}
.pl-it .it-actions{margin-top:8px}
.pl-ref{margin:0 0 20px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}
.pl-ref>summary{cursor:pointer;padding:14px 18px;font-weight:700;color:var(--muted);min-height:48px;display:flex;align-items:center}
.pl-ref[open]>summary{border-bottom:1px solid var(--line);color:var(--text)}
.pl-ref>:not(summary){padding:0 14px}
.pl-home{display:grid;gap:12px;margin:0 0 20px}
.pl-home-row{display:grid;grid-template-columns:1fr minmax(180px,260px);grid-template-areas:'main btn' 'bar btn';gap:6px 18px;align-items:center;border:1px solid var(--line);border-left:5px solid var(--pc);background:var(--panel);border-radius:12px;padding:14px 16px}
.pl-home-main{grid-area:main;display:flex;flex-direction:column;gap:2px;min-width:0}
.pl-home-pf{font-size:13px;font-weight:800;color:var(--pc)}
.pl-home-title{font-size:17px;font-weight:700;overflow-wrap:anywhere}
.pl-home-step{font-size:14px;color:var(--text)}.pl-home-step b{color:var(--pc);margin-right:6px}.pl-home-step.none{color:var(--muted)}
.pl-home-bar{grid-area:bar;height:6px;border-radius:99px;background:var(--panel2);overflow:hidden}
.pl-home-bar i{display:block;height:100%;background:var(--pc)}
.pl-home-row .pl-primary{grid-area:btn;min-height:52px;font-size:17px;margin:0}
@media (max-width:760px){
.pl{padding:14px 12px 18px}.pl-card{padding:14px}.pl-card h2{font-size:21px}
.pl-bar li{flex:0 0 auto;min-width:0}.pl-bar button{padding:6px}.pl-nm{display:none}.pl-bar .view .pl-nm{display:inline;max-width:40vw}
.pl-primary{font-size:18px;min-height:60px}
.pl-ya-form{grid-template-columns:1fr}
.pl-home-row{grid-template-columns:1fr;grid-template-areas:'main' 'bar' 'btn'}
.pl-items label{flex-basis:100%}
}`;
  document.head.append(css);
})();

// 업로드 글 칸 복사 (⑦ 업로드)
document.addEventListener('click', async e => { const b = e.target.closest('button[data-up-copy]'); if (!b) return; const el = document.getElementById(b.dataset.upCopy); if (!el) return; const ok = await copyText(el.value); toast(ok ? '복사했어요. YouTube Studio 에 붙여 넣으세요.' : '복사하지 못했어요. 칸을 눌러 직접 복사하세요.'); });

// ===== YouTube '🎵 플레이리스트' 작업 방식 (2026-12-01, 레슬링 대화에서 정한 것) =====
// 목적: 사람 모으기(모객). 음악 여러 곡 + 경기·훈련 영상을 이어 붙인 20~45분 영상.
// 정한 원칙
//  · 남이 올린 플레이리스트 영상의 소리를 통째로 뜯지 않는다 → 같은 곡을 아티스트 공식 경로에서 받아 같은 순서로 붙인다.
//  · 영상은 출처를 고른다: 내 촬영·허락·CC·스톡 = 안전 / 대학·NCAA 공식 = 클레임·차단 가능 / 유료 중계·프로 단체·재업로드 = 빼기.
//  · 수익보다 '차단'과 '저작권 경고(3번이면 채널 삭제)'가 진짜 위험. 올리기 전 YouTube Studio 저작권 검사.
// 데이터: db.ytPlaylists[채널id] (이 브라우저 localStorage, 다른 데이터와 같이 백업됨)
(function () {
  const st = document.createElement('style');
  st.textContent = `.ypl{display:flex;flex-direction:column;gap:8px}.ypl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}.ypl-grid label{font-size:11px;color:var(--muted);display:flex;flex-direction:column;gap:4px}
.ypl-h{margin:14px 0 2px;font-size:14px}.ypl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.ypl-tr{display:grid;grid-template-columns:26px minmax(0,2fr) minmax(0,1fr) 70px 22px;gap:6px;align-items:center}.ypl-n{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.ypl-cl{display:grid;grid-template-columns:22px minmax(0,2fr) minmax(0,1.3fr) 96px minmax(0,1.5fr) 22px;gap:6px;align-items:center;padding:6px 0 6px 8px}.ypl-why{grid-column:2/-1;margin-top:-2px}
.ypl-risk{font-size:14px}.ypl-checks{list-style:none;margin:0;padding:0}.ypl-checks .checkrow{margin:6px 0}
@media(max-width:720px){.ypl-tr{grid-template-columns:24px 1fr 70px 22px}.ypl-tr .ypl-art{display:none}.ypl-cl{grid-template-columns:22px 1fr 22px}.ypl-cl .ypl-kind,.ypl-cl .ypl-rg,.ypl-cl input[data-k=note]{grid-column:2/3}}`;
  document.head.appendChild(st);
  const REF_URL = 'https://www.youtube.com/watch?v=rNH2tyarXoM';
  const SEED_TRACKS = [
    ['Never Give Up', '4:11'], ['Haunt', '3:31'], ['Legendary', '3:14'], ['Greatest', '2:56'], ['Deep in the Game', '2:28'],
    ['Coming For You', '3:15'], ['Fever Dream', '2:48'], ['One Shot', '2:56'], ['Take Me Back Again', '2:02'], ['R.I.P', '3:02'],
    ['Pull Me Apart', '2:26'], ['Lit', '3:27'], ['Purpose', '3:46'], ['Summertime', '2:53'],
  ].map(([title, dur]) => ({ title, artist: 'NEFFEX', dur }));
  const KINDS = [
    { id: 'own', label: '내가 찍은 영상', risk: 'ok', why: '100% 내 것. 가장 좋아요.' },
    { id: 'permission', label: '허락받은 영상', risk: 'ok', why: '허락 답장을 캡처해서 보관하세요.' },
    { id: 'cc', label: 'CC 라이선스 영상', risk: 'ok', why: '설명란에 원본 채널을 꼭 적어요.' },
    { id: 'stock', label: '유료 스톡 영상', risk: 'ok', why: '라이선스 범위 안에서 써요.' },
    { id: 'college', label: '대학팀·NCAA 공식', risk: 'warn', why: '클레임·차단이 올 수 있어요. 허락받으면 ✅로 바꾸세요.' },
    { id: 'flo', label: 'FloWrestling 등 유료 중계', risk: 'bad', why: '돈 버는 중계라 삭제 요청이 적극적이에요. 빼세요.' },
    { id: 'pro', label: 'WWE·UFC 프로 단체', risk: 'bad', why: '저작권 경고 위험이 커요. 빼세요.' },
    { id: 'reupload', label: '재업로드 채널', risk: 'bad', why: '원본 채널을 찾아서 그쪽 기준으로 판단하세요.' },
  ];
  const KIND = Object.fromEntries(KINDS.map(k => [k.id, k]));
  const RISK = { ok: ['✅', 'var(--green)'], warn: ['⚠️', 'var(--orange)'], bad: ['❌', 'var(--red)'] };
  const CHECKS = [
    ['music', '곡 사용 조건을 아티스트 공식 사이트에서 확인했어요 (크레딧 문구 포함)'],
    ['noRip', '남의 플레이리스트 영상 소리를 뜯지 않고, 곡을 직접 받았어요'],
    ['noBad', '❌ 영상(유료 중계·프로 단체·재업로드)이 하나도 없어요'],
    ['studio', 'YouTube Studio에 비공개로 올려 저작권 검사를 돌렸어요 (차단 곡이 있으면 빼기)'],
    ['credit', '설명란에 곡 크레딧과 영상 출처를 넣었어요'],
    ['funnel', '설명란·고정 댓글에 메인 채널(또는 쇼츠)로 가는 링크를 넣었어요'],
  ];
  const CC_SEARCH = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&sp=EgIwAQ%253D%253D';

  const secs = d => { const p = String(d || '').trim().split(':').map(Number); if (p.some(isNaN) || !p.length) return 0; return p.reduce((a, n) => a * 60 + n, 0); };
  const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

  function chId() { return (typeof ytTab === 'function' && ytTab()) || 'yt-wrestling'; }
  function pl() {
    if (!db.ytPlaylists || typeof db.ytPlaylists !== 'object') db.ytPlaylists = {};
    const id = chId();
    if (!db.ytPlaylists[id]) db.ytPlaylists[id] = id === 'yt-wrestling'
      ? { title: '레슬링 운동할 때 듣는 노래 🔥 NEFFEX 43분', mood: '연습 끝나고 / 감량 중 새벽 러닝', ref: REF_URL, tracks: SEED_TRACKS.map(t => ({ ...t })), clips: [], checks: {} }
      : { title: '', mood: '', ref: '', tracks: [], clips: [], checks: {} };
    return db.ytPlaylists[id];
  }
  function timeline(p) { let t = 0; return p.tracks.map(tr => { const at = t; t += secs(tr.dur); return { ...tr, at }; }); }
  function total(p) { return p.tracks.reduce((a, t) => a + secs(t.dur), 0); }
  function description(p) {
    const lines = [p.title || '플레이리스트', '', '🎧 Playlist'];
    timeline(p).forEach(t => lines.push(`${clock(t.at)} ${t.artist ? t.artist + ' - ' : ''}${t.title}`));
    const artists = [...new Set(p.tracks.map(t => t.artist).filter(Boolean))];
    if (artists.length) { lines.push('', '🎵 Music'); p.tracks.forEach(t => lines.push(`${t.artist ? t.artist + ' - ' : ''}${t.title}`)); }
    const used = p.clips.filter(c => c.url && KIND[c.kind] && KIND[c.kind].risk !== 'bad');
    if (used.length) { lines.push('', '🎬 영상 출처'); used.forEach(c => lines.push(`${c.note || KIND[c.kind].label} · ${c.url}`)); }
    lines.push('', '#wrestling #workoutmusic #playlist #레슬링');
    return lines.join('\n');
  }
  function editCommand(p) {
    const folder = '~/Movies/FIELDNOTE/플레이리스트/' + (p.title || '플레이리스트').replace(/[\\/:*?"<>|]/g, '').slice(0, 40).trim();
    const okClips = p.clips.filter(c => c.url && KIND[c.kind] && KIND[c.kind].risk !== 'bad');
    return [
      `FIELDNOTE 플레이리스트 영상을 ffmpeg로 만들어줘. 폴더: ${folder}`,
      '',
      `1) 음악: 폴더의 음악/ 안에 곡 파일이 01_, 02_ … 순서로 있어. 이 순서대로 이어 붙이고 곡 사이는 2초 크로스페이드. 전체 약 ${clock(total(p))}.`,
      ...p.tracks.map((t, i) => `   ${String(i + 1).padStart(2, '0')} ${t.artist ? t.artist + ' - ' : ''}${t.title} (${t.dur})`),
      '',
      `2) 영상: 아래 클립을 받아서 (yt-dlp, 한 클립 15초 안팎 구간) 1920x1080 가로로 맞추고, 원본 소리는 끄고, 음악 길이만큼 순서대로 돌려 가며 이어 붙여. 같은 클립이 바로 연달아 나오지 않게 섞어.`,
      ...(okClips.length ? okClips.map((c, i) => `   클립${i + 1}: ${c.url}${c.range ? ' 구간 ' + c.range : ''}${c.note ? ' (' + c.note + ')' : ''}`) : ['   (아직 클립이 없어요. 영상/ 폴더에 내가 넣은 파일을 쓰세요)']),
      '',
      '3) 곡이 바뀔 때마다 처음 5초 동안 왼쪽 아래에 "♪ 아티스트 - 곡명" 자막.',
      '4) 결과: 결과/플레이리스트.mp4 + 결과/설명란.txt (아래 설명란 그대로).',
      '',
      '--- 설명란 ---',
      description(p),
    ].join('\n');
  }

  function trackRow(t, i) {
    return `<li class="ypl-tr"><span class="ypl-n">${String(i + 1).padStart(2, '0')}</span>
      <input class="pl-input" data-ypl-t="${i}" data-k="title" value="${esc(t.title)}" placeholder="곡 제목" aria-label="${i + 1}번 곡 제목">
      <input class="pl-input ypl-art" data-ypl-t="${i}" data-k="artist" value="${esc(t.artist)}" placeholder="아티스트" aria-label="${i + 1}번 아티스트">
      <input class="pl-input ypl-dur" data-ypl-t="${i}" data-k="dur" value="${esc(t.dur)}" placeholder="3:20" aria-label="${i + 1}번 길이">
      <button type="button" class="linkbtn" data-ypl-tdel="${i}" aria-label="${i + 1}번 곡 삭제">✕</button></li>`;
  }
  function clipRow(c, i) {
    const k = KIND[c.kind] || KIND.own, [ic, col] = RISK[k.risk];
    return `<li class="ypl-cl" style="border-left:3px solid ${col}"><span class="ypl-risk" title="${esc(k.why)}">${ic}</span>
      <input class="pl-input" data-ypl-c="${i}" data-k="url" value="${esc(c.url || '')}" placeholder="영상 링크 (유튜브·인스타) 또는 파일 이름" aria-label="${i + 1}번 클립 링크">
      <select class="pl-input ypl-kind" data-ypl-c="${i}" data-k="kind" aria-label="${i + 1}번 클립 출처">${KINDS.map(x => `<option value="${x.id}" ${x.id === k.id ? 'selected' : ''}>${RISK[x.risk][0]} ${esc(x.label)}</option>`).join('')}</select>
      <input class="pl-input ypl-rg" data-ypl-c="${i}" data-k="range" value="${esc(c.range || '')}" placeholder="0:30-0:45" aria-label="${i + 1}번 구간">
      <input class="pl-input" data-ypl-c="${i}" data-k="note" value="${esc(c.note || '')}" placeholder="출처 표기 (예: 아이오와 레슬링 훈련, 허락받음)" aria-label="${i + 1}번 메모">
      <button type="button" class="linkbtn" data-ypl-cdel="${i}" aria-label="${i + 1}번 클립 삭제">✕</button>
      <span class="small ypl-why">${esc(k.why)}</span></li>`;
  }

  window.ytPlaylistEmbed = function () {
    const p = pl(), tot = total(p), bad = p.clips.filter(c => KIND[c.kind] && KIND[c.kind].risk === 'bad').length;
    const warn = p.clips.filter(c => KIND[c.kind] && KIND[c.kind].risk === 'warn').length;
    const done = CHECKS.filter(([id]) => p.checks[id]).length;
    return `<section class="ypl" aria-label="플레이리스트 만들기">
      <p class="small">사람 모으는 용도의 긴 영상이에요. <b>곡 목록 → 영상 클립 → 점검</b> 순서로 채우면 설명란과 편집 명령이 만들어져요. 수익보다 <b>차단·저작권 경고</b>가 진짜 위험이라, 영상 출처를 꼭 골라요.</p>
      <div class="ypl-grid">
        <label>영상 제목<input class="pl-input" data-ypl="title" value="${esc(p.title)}" placeholder="레슬링 연습 끝나고 듣는 노래"></label>
        <label>분위기 (제목·썸네일 아이디어)<input class="pl-input" data-ypl="mood" value="${esc(p.mood)}" placeholder="감량 중 새벽 러닝"></label>
        <label>참고한 플레이리스트 (선택)<input class="pl-input" data-ypl="ref" value="${esc(p.ref)}" placeholder="https://www.youtube.com/watch?v=…"></label>
      </div>
      ${p.ref ? `<p class="small">참고 영상은 <b>곡 순서만</b> 따와요. 소리를 그대로 뜯으면 남의 업로드 재사용이 돼요. <a class="pl-link" href="${esc(p.ref)}" target="_blank" rel="noopener noreferrer">참고 영상 열기 ↗</a></p>` : ''}

      <h3 class="ypl-h">① 곡 목록 <span class="small">${p.tracks.length}곡 · 전체 ${clock(tot)}</span></h3>
      <p class="small">길이는 참고 영상 타임라인 기준이에요. 곡 파일을 받으면 실제 길이로 고쳐 주세요. 곡은 아티스트 공식 경로나 음원 라이브러리에서 <b>내 라이선스로</b> 받아요.</p>
      <ol class="ypl-list">${p.tracks.map(trackRow).join('')}</ol>
      <button type="button" class="btn" data-ypl-tadd>＋ 곡 추가</button>

      <h3 class="ypl-h">② 영상 클립 <span class="small">${p.clips.length}개${bad ? ` · <span style="color:var(--red)">❌ ${bad}개는 빼야 해요</span>` : ''}${warn ? ` · ⚠️ ${warn}개` : ''}</span></h3>
      <p class="small">출처를 고르면 위험도가 붙어요. ✅ 내 촬영·허락·CC·스톡 / ⚠️ 대학·NCAA 공식 / ❌ 유료 중계·프로 단체·재업로드. ❌는 편집 명령과 설명란에서 자동으로 빠져요.</p>
      <p class="small">CC 영상 찾기: <a class="pl-link" href="${CC_SEARCH('wrestling training')}" target="_blank" rel="noopener noreferrer">wrestling training ↗</a> · <a class="pl-link" href="${CC_SEARCH('college wrestling')}" target="_blank" rel="noopener noreferrer">college wrestling ↗</a> · <a class="pl-link" href="${CC_SEARCH('wrestling drills')}" target="_blank" rel="noopener noreferrer">wrestling drills ↗</a> <span class="muted">(크리에이티브 커먼즈 필터가 걸린 검색)</span></p>
      <ul class="ypl-list">${p.clips.map(clipRow).join('') || '<li class="small muted">아직 클립이 없어요. 체육관 촬영본이나 CC 영상부터 넣어 보세요.</li>'}</ul>
      <button type="button" class="btn" data-ypl-cadd>＋ 클립 추가</button>

      <h3 class="ypl-h">③ 올리기 전 점검 <span class="small">${done} / ${CHECKS.length}</span></h3>
      <ul class="ypl-checks">${CHECKS.map(([id, t]) => `<li><label class="checkrow"><input type="checkbox" data-ypl-chk="${id}" ${p.checks[id] ? 'checked' : ''}> <span>${esc(t)}</span></label></li>`).join('')}</ul>

      <h3 class="ypl-h">④ 결과물</h3>
      <div class="actions">
        <button type="button" class="btn primary" data-ypl-copy="cmd">편집 명령 복사</button>
        <button type="button" class="btn" data-ypl-copy="desc">설명란 복사</button>
      </div>
      <p class="small">'편집 명령 복사' → 맥의 Claude Code 새 대화에 붙여 넣으면 곡 이어 붙이기 + 클립 배치 + 곡 제목 자막까지 ffmpeg로 만들어요. 곡 파일은 폴더의 <code>음악/</code>에 01_, 02_ 순서로 넣어 두세요.</p>
      <details class="pl-peek"><summary>설명란 미리보기</summary><textarea readonly rows="12" style="width:100%">${esc(description(p))}</textarea></details>
    </section>`;
  };

  const save = () => { persist(); };
  document.addEventListener('click', async e => {
    const on = e.target.closest('button[data-pl-playlist]');
    if (on) { ytPipe.playlist = true; ytPipe.ideaId = ''; render(); return; }
    if (e.target.closest('button[data-yp-format]')) { ytPipe.playlist = false; return; }
    if (!e.target.closest('.ypl')) return;
    const p = pl();
    if (e.target.closest('[data-ypl-tadd]')) { p.tracks.push({ title: '', artist: p.tracks.at(-1)?.artist || '', dur: '' }); save(); render(); return; }
    if (e.target.closest('[data-ypl-cadd]')) { p.clips.push({ url: '', kind: 'own', range: '', note: '' }); save(); render(); return; }
    const td = e.target.closest('[data-ypl-tdel]'); if (td) { p.tracks.splice(+td.dataset.yplTdel, 1); save(); render(); return; }
    const cd = e.target.closest('[data-ypl-cdel]'); if (cd) { p.clips.splice(+cd.dataset.yplCdel, 1); save(); render(); return; }
    const cp = e.target.closest('[data-ypl-copy]');
    if (cp) { const ok = await copyText(cp.dataset.yplCopy === 'cmd' ? editCommand(p) : description(p)); toast(ok ? (cp.dataset.yplCopy === 'cmd' ? 'Claude Code 새 대화에 붙여 넣으세요.' : '설명란을 복사했어요.') : '복사에 실패했어요.'); }
  });
  document.addEventListener('change', e => {
    const el = e.target; if (!el.closest || !el.closest('.ypl')) return;
    const p = pl();
    if (el.dataset.ypl) p[el.dataset.ypl] = el.value.trim();
    else if (el.dataset.yplT !== undefined) { const t = p.tracks[+el.dataset.yplT]; if (t) t[el.dataset.k] = el.value.trim(); }
    else if (el.dataset.yplC !== undefined) { const c = p.clips[+el.dataset.yplC]; if (c) c[el.dataset.k] = el.value.trim(); }
    else if (el.dataset.yplChk) p.checks[el.dataset.yplChk] = el.checked;
    else return;
    save(); render();
  });

  // 아이디어 뱅크 '심판의 관점' 메모에 1인칭 시점 구현 방법을 한 번만 덧붙임
  window.ytPlaylistMigrate = function () {
    if (!Array.isArray(db.wrestlingIdeaBank) || db.wrestlingBankPovNote) return;
    const it = db.wrestlingIdeaBank.find(i => i.id === 'referee-view');
    if (it) it.note = (it.note || '') + '\n\n[1인칭 심판 시점 구현] 참고 릴은 심판이 몸에 단 카메라 원본(부랴트 대회 준결승, 38초, 점수 자막만 얹음). 방송 영상으로는 못 만듦. ① 체육관 스파링에서 내가 심판 보고 가슴·머리에 액션캠 (참가자 동의) ② 심판 POV 촬영자에게 허락·협업 요청. 롱폼 = POV 경기 1개 통째 + "지금 심판인 나는 뭘 보나" 실시간 해설, 판정 순간 규칙 자막, 끝에 "이 판정 맞았을까?"';
    db.wrestlingBankPovNote = true; persist();
  };
})();

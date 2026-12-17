/* FIELDNOTE - YouTube "영어 채널" 탭 (route: ytEnglish).
   한국어 채널용으로 만든 영상(작업판 에피소드)을 같은 순서 그대로 두고, 영어 채널에 올릴
   영어 자막(SRT) · 영어 인트로·훅 · 영어 효과 글자 · 영어 썸네일 문구 · 영어 업로드 문구를 만들어요.
   한국어 자막은 작업판 자막 편집기가 저장한 db.ytSubEdits 를 읽기만 해요 (한국어 쪽은 안 바꿔요).
   영어 작업은 db.ytEnglish[ep] 에 저장 → 클라우드 동기화로 다른 컴퓨터에서도 이어서.
   AI 키 없이: 요청문 복사 → Claude 채팅 → 받은 JSON 붙여 넣기 (실행기 AI 를 안 써요).
   Loaded before the inline app script; globals (db, persist, esc, toast, head, runnerFetch, ytChName) are read at call time. */
(function () {
if (window.__ytEnglish) return; window.__ytEnglish = 1;

const css = `.en-wrap{display:grid;grid-template-columns:minmax(220px,300px) minmax(0,1fr);gap:16px;align-items:start}
@media(max-width:900px){.en-wrap{grid-template-columns:1fr}}
.en-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.en-card h2{margin:0 0 4px;font-size:17px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.en-card h2 .en-done{margin-left:auto;font-size:12px;font-weight:600;color:var(--muted)}
.en-card h2 .en-done.ok{color:var(--green)}
.en-sub{color:var(--muted);font-size:13px;margin:0 0 12px}
.en-num{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#4f8cff;color:#fff;font-size:12px;font-weight:800;flex:none}
.en-list{display:grid;gap:8px;position:sticky;top:12px}
.en-ep{display:grid;gap:4px;text-align:left;font:inherit;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:10px;padding:10px 12px;cursor:pointer}
.en-ep.on{border-color:#4f8cff;box-shadow:0 0 0 1px #4f8cff inset}
.en-ep b{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.en-ep small{color:var(--muted);font-size:12px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.en-dots{display:flex;gap:3px}.en-dots i{width:8px;height:8px;border-radius:50%;background:#30363f}.en-dots i.ok{background:#4f8cff}
.en-main{display:grid;gap:14px;min-width:0}
.en-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 10px}
.en-tools .sp{flex:1}
.en-btn{font:inherit;font-size:13px;font-weight:700;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:7px 12px;cursor:pointer;text-decoration:none}
.en-btn:hover{border-color:#4f8cff}.en-btn.pri{background:#4f8cff;border-color:#4f8cff;color:#fff}.en-btn:disabled{opacity:.5;cursor:default}
.en-in{font:inherit;font-size:14px;color:var(--text);background:#0f1217;border:1px solid var(--line);border-radius:7px;padding:7px 9px;width:100%;min-width:0;box-sizing:border-box}
textarea.en-in{resize:vertical;min-height:70px}
.en-in.ko{color:var(--muted);background:transparent}
.en-in.long{border-color:var(--orange)}
.en-subs{display:grid;gap:6px;max-height:560px;overflow:auto;padding-right:4px}
.en-row{display:grid;grid-template-columns:92px minmax(0,1fr) minmax(0,1fr) 26px;gap:6px;align-items:center}
.en-row .t{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.en-row .x{background:none;border:0;color:var(--muted);cursor:pointer;font-size:15px}
.en-head{font-size:12px;color:var(--muted);font-weight:700}
@media(max-width:640px){.en-row{grid-template-columns:1fr 26px}.en-row .t{grid-column:1/-1}.en-head{display:none}}
.en-pair{display:grid;grid-template-columns:150px minmax(0,1fr) minmax(0,1fr);gap:6px 8px;align-items:center;margin-bottom:6px}
.en-pair>span{font-size:13px;color:var(--muted)}
@media(max-width:640px){.en-pair{grid-template-columns:1fr}}
.en-f{display:grid;gap:4px;font-size:12.5px;color:var(--muted);margin-bottom:10px}
.en-meta{font-size:12px;color:var(--muted)}.en-meta.bad{color:var(--orange)}
.en-err{color:var(--red);font-size:13px}
.en-empty{color:var(--muted);font-size:14px;padding:10px 0}`;
if (!document.getElementById('enCss')) { const s = document.createElement('style'); s.id = 'enCss'; s.textContent = css; document.head.appendChild(s); }

// ---------- 상태 ----------
const TRIED = new Set();
const S = { eps: null, online: null, cur: '', err: '', paste: '', busy: false };
const STORE = () => (db.ytEnglish = db.ytEnglish && typeof db.ytEnglish === 'object' ? db.ytEnglish : {});
const blank = () => ({ subs: [], ko: {}, en: {}, fx: [], pack: { title: '', desc: '', tags: '' }, at: 0 });
const W = ep => { const s = STORE(); if (!s[ep]) s[ep] = blank(); const w = s[ep]; w.subs = w.subs || []; w.ko = w.ko || {}; w.en = w.en || {}; w.fx = w.fx || []; w.pack = w.pack || { title: '', desc: '', tags: '' }; return w; };
let saveT = 0;
const save = ep => { const w = W(ep); w.at = Date.now(); clearTimeout(saveT); saveT = setTimeout(() => { try { persist(); } catch (_) {} }, 700); };

// 인트로·훅·썸네일처럼 한국어(참고) ↔ 영어 한 쌍인 글자
const PAIRS = [
  ['hook', '첫 1~3초 훅', '영상이 시작되자마자 뜨는 한 줄'],
  ['intro', '인트로 제목 카드', '첫 1.5초 제목·배너 글자'],
  ['outro', '아웃트로 멘트', '마지막 구독·다음 영상 안내'],
  ['thumbTop', '썸네일 위 문구', '노란 후킹 한 줄 (영어 4단어 안팎)'],
  ['thumbBot', '썸네일 아래 문구', '반전·궁금증 한 줄'],
];
const STEPS = [['subs', '영어 자막'], ['intro', '인트로·훅'], ['fx', '효과 글자'], ['pack', '업로드 문구']];
function doneOf(w) {
  const subs = w.subs.length > 0 && w.subs.every(r => String(r.en || '').trim());
  const intro = !!String(w.en.hook || '').trim() && !!String(w.en.intro || '').trim();
  const fx = w.fx.length ? w.fx.every(r => String(r.en || '').trim()) : !!String(w.en.thumbTop || '').trim();
  const pack = !!String(w.pack.title || '').trim() && !!String(w.pack.desc || '').trim();
  return { subs, intro, fx, pack };
}

// ---------- 에피소드 목록: 실행기(맥) → 없으면 저장된 영어 작업 ----------
async function loadEps() {
  try {
    const d = await runnerFetch('/status');
    S.eps = (d.episodes || []).map(e => ({ ep: e.ep, title: e.title || e.ep, channel: e.channel || '', fxLabels: e.fxLabels || [], format: e.format || '' }));
    S.online = true;
  } catch (_) {
    S.online = false;
    const s = STORE(), sub = db.ytSubEdits || {};
    const ids = [...new Set([...Object.keys(s), ...Object.keys(sub)])];
    S.eps = ids.map(ep => ({ ep, title: (s[ep] && s[ep].title) || ep, channel: (s[ep] && s[ep].channel) || '', fxLabels: [], format: '' }))
      .sort((a, b) => ((STORE()[b.ep] || {}).at || 0) - ((STORE()[a.ep] || {}).at || 0));
  }
  if (!S.cur || !S.eps.some(e => e.ep === S.cur)) S.cur = (S.eps[0] || {}).ep || '';
}
const curEp = () => (S.eps || []).find(e => e.ep === S.cur) || null;

// ---------- 불러오기 ----------
const r1 = n => Math.round((+n || 0) * 10) / 10;
function importKo(ep, quiet) {
  const w = W(ep.ep), src = (db.ytSubEdits || {})[ep.ep];
  const rows = (src && src.rows || []).filter(r => String(r.ko || r.en || '').trim());
  if (!rows.length) { if (!quiet) toast('작업판 자막 편집기에 저장된 한국어 자막이 없어요. 작업판에서 자막 단계를 먼저 저장하세요.'); return false; }
  const old = new Map(w.subs.map(r => [r1(r.s) + '|' + r1(r.e), r.en]));
  // 원문·번역 줄(sp)은 원래 영어 말이 있으면 그걸 먼저 넣어요
  w.subs = rows.map(r => ({ s: r1(r.s), e: r1(r.e), ko: String(r.ko || '').replace(/\[\[|\]\]/g, ''), en: old.get(r1(r.s) + '|' + r1(r.e)) || (r.kind === 'sp' ? String(r.en || '') : '') }));
  save(ep.ep); if (!quiet) toast(`한국어 자막 ${w.subs.length}줄을 불러왔어요. 이미 쓴 영어는 그대로 둬요.`);
  return true;
}
function importFx(ep) {
  const w = W(ep.ep), labels = (ep.fxLabels || []).map(x => String(x || '').trim()).filter(Boolean);
  if (!labels.length) { toast('이 영상의 이펙트 글자(라벨)가 없어요. 아래 "＋ 효과 글자"로 직접 넣어도 돼요.'); return; }
  const old = new Map(w.fx.map(r => [r.ko, r.en]));
  w.fx = labels.map(ko => ({ ko, en: old.get(ko) || '' }));
  save(ep.ep); toast(`효과 글자 ${w.fx.length}개를 불러왔어요.`);
}
async function importSegs(ep) {
  try {
    const d = await runnerFetch('/segs?ep=' + encodeURIComponent(ep.ep));
    const segs = d.segs || []; if (!segs.length) { toast('원본 말소리 자막이 없어요.'); return; }
    const w = W(ep.ep);
    w.subs = segs.map(g => ({ s: r1(g.s), e: r1(g.e), ko: '', en: String(g.t || '') }));
    save(ep.ep); toast(`원본 말소리 ${w.subs.length}줄을 영어 칸에 넣었어요.`);
  } catch (e) { toast('원본 말소리를 못 불러왔어요: ' + e.message); }
}

// ---------- SRT · 내보내기 ----------
const srtT = t => { t = Math.max(0, +t || 0); const ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, f = ms % 1000, p = (n, k = 2) => String(n).padStart(k, '0'); return `${p(h)}:${p(m)}:${p(s)},${p(f, 3)}`; };
const fileName = ep => String(ep.title || ep.ep).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'video';
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function srt(w) { return w.subs.filter(r => String(r.en || '').trim()).map((r, i) => `${i + 1}\n${srtT(r.s)} --> ${srtT(r.e)}\n${String(r.en).trim().replace(/\s*\/\s*/g, '\n')}\n`).join('\n'); }
function pack(ep, w) {
  const L = [];
  L.push(`# ${w.pack.title || '(영어 제목 없음)'}`, '', `원본(한국어) 에피소드: ${ep.title || ep.ep}`, '');
  L.push('## Intro / effects');
  PAIRS.forEach(([k, n]) => { if (w.en[k] || w.ko[k]) L.push(`- ${n}: ${w.en[k] || ''}${w.ko[k] ? `   (KO: ${w.ko[k]})` : ''}`); });
  w.fx.forEach(r => L.push(`- 효과 글자: ${r.en || ''}   (KO: ${r.ko})`));
  L.push('', '## Description', w.pack.desc || '', '', '## Tags', w.pack.tags || '', '', '## Subtitles (SRT)', srt(w));
  return L.join('\n');
}

// ---------- AI 요청문 (Claude 채팅에 붙여 넣기) ----------
function prompt(ep, w) {
  const ch = ep.channel && typeof ytChName === 'function' ? ytChName(ep.channel) : '';
  const subs = w.subs.map((r, i) => `${i + 1}. [${r.s}-${r.e}s] ${r.ko || r.en}`).join('\n');
  const pairs = PAIRS.map(([k, n]) => `- ${k} (${n}): ${w.ko[k] || '(없음 — 영상 내용에 맞게 새로 써 줘)'}`).join('\n');
  const fx = w.fx.map((r, i) => `${i + 1}. ${r.ko}`).join('\n');
  return `너는 미국·영어권 레슬링/MMA 쇼츠 채널의 편집자야. 아래는 한국어 채널${ch ? `(${ch})` : ''}에 올린 영상 "${ep.title || ep.ep}" 의 글자들이야.
같은 영상을 영어 채널에 올릴 거야. 직역하지 말고, 영어권 레슬링 팬이 실제로 쓰는 말로 짧고 세게 바꿔 줘.

규칙
- 자막: 줄 수와 순서를 그대로 유지 (${w.subs.length}줄). 한 줄 42자 이내, 두 줄이 필요하면 " / " 로 나눠.
- 선수 이름은 영어 표기(공식 표기), 기술 이름은 영어권 표준 용어 (double leg, single leg, body lock, snap-down 등).
- hook: 첫 1~3초 한 줄, 7단어 이내. 결론·숫자·반전을 앞에. 인사말 금지.
- thumbTop/thumbBot: 각각 4~5단어 이내, 대문자 위주 OK.
- title: 60자 이내, 클릭하고 싶지만 영상 내용과 어긋나지 않게. desc: 첫 두 줄에 핵심 + 아래 짧은 설명 + 해시태그 3개. tags: 쉼표로 15개 안팎.
- 아래 JSON 하나만 답해 (설명·코드블록 표시 없이).

{"subs":["..."],"hook":"","intro":"","outro":"","thumbTop":"","thumbBot":"","fx":["..."],"title":"","desc":"","tags":""}

[자막 ${w.subs.length}줄]
${subs || '(없음)'}

[인트로·효과·썸네일]
${pairs}

[효과 글자 ${w.fx.length}개]
${fx || '(없음)'}`;
}
function applyJson(ep, text) {
  const m = String(text || '').match(/\{[\s\S]*\}/); if (!m) throw Error('JSON({ ... })을 찾지 못했어요. Claude 답을 통째로 붙여 넣어 주세요.');
  let o; try { o = JSON.parse(m[0]); } catch (e) { throw Error('JSON 모양이 깨졌어요: ' + e.message); }
  const w = W(ep.ep); let n = 0;
  if (Array.isArray(o.subs)) {
    if (w.subs.length && o.subs.length !== w.subs.length) toast(`자막 줄 수가 달라요 (한국어 ${w.subs.length}줄, 받은 영어 ${o.subs.length}줄). 앞에서부터 맞춰 넣었어요. 확인해 주세요.`);
    o.subs.forEach((t, i) => { if (w.subs[i]) { w.subs[i].en = String(t || ''); n++; } });
  }
  PAIRS.forEach(([k]) => { if (typeof o[k] === 'string' && o[k].trim()) { w.en[k] = o[k].trim(); n++; } });
  if (Array.isArray(o.fx)) o.fx.forEach((t, i) => { if (w.fx[i]) { w.fx[i].en = String(t || ''); n++; } });
  ['title', 'desc', 'tags'].forEach(k => { if (typeof o[k] === 'string' && o[k].trim()) { w.pack[k] = o[k].trim(); n++; } });
  save(ep.ep); return n;
}

// ---------- 그리기 ----------
const done = ok => `<span class="en-done ${ok ? 'ok' : ''}">${ok ? '✓ 다 됨' : '진행 중'}</span>`;
function listHtml() {
  if (!S.eps) return '<p class="en-empty">불러오는 중…</p>';
  if (!S.eps.length) return `<p class="en-empty">${S.online ? '작업판에 만든 영상이 아직 없어요.' : '맥 실행기가 꺼져 있고, 저장된 영어 작업도 없어요. 실행기를 켜면 작업판 영상이 여기 같은 순서로 떠요.'}</p>`;
  return S.eps.map((e, i) => {
    const w = (STORE()[e.ep]) || blank(), d = doneOf({ ...blank(), ...w, en: w.en || {}, ko: w.ko || {}, pack: w.pack || blank().pack, fx: w.fx || [], subs: w.subs || [] });
    const ch = e.channel && typeof ytChName === 'function' ? ytChName(e.channel) : '';
    return `<button type="button" class="en-ep ${e.ep === S.cur ? 'on' : ''}" data-en-ep="${esc(e.ep)}"><b>${i + 1}. ${esc(e.title)}</b><small><span class="en-dots">${STEPS.map(([k, n]) => `<i class="${d[k] ? 'ok' : ''}" title="${n}"></i>`).join('')}</span>${ch ? esc(ch) : ''}${e.format ? ' · ' + esc(e.format) : ''}</small></button>`;
  }).join('');
}
function mainHtml() {
  const ep = curEp();
  if (!ep) return `<div class="en-card"><p class="en-empty">왼쪽에서 영상을 고르세요.</p></div>`;
  const w = W(ep.ep), d = doneOf(w);
  if (!w.subs.length && !TRIED.has(ep.ep)) { TRIED.add(ep.ep); importKo(ep, true); }
  if (!w.ko.intro && ep.title) w.ko.intro = ep.title;
  if (!w.fx.length && (ep.fxLabels || []).length) w.fx = ep.fxLabels.filter(Boolean).map(ko => ({ ko: String(ko), en: '' }));
  w.title = ep.title; w.channel = ep.channel;
  const subRows = w.subs.map((r, i) => `<div class="en-row" data-i="${i}">
      <span class="t">${r.s}~${r.e}초</span>
      <input class="en-in ko" data-en-sub="ko" data-i="${i}" value="${esc(r.ko)}" placeholder="한국어" aria-label="${i + 1}번 한국어">
      <input class="en-in ${String(r.en || '').length > 42 && !/\//.test(r.en) ? 'long' : ''}" data-en-sub="en" data-i="${i}" value="${esc(r.en || '')}" placeholder="English" aria-label="${i + 1}번 영어">
      <button type="button" class="x" data-en-act="delsub" data-i="${i}" title="이 줄 빼기">×</button></div>`).join('');
  const pairRows = PAIRS.map(([k, n, h]) => `<div class="en-pair"><span title="${esc(h)}">${n}</span>
      <input class="en-in ko" data-en-ko="${k}" value="${esc(w.ko[k] || '')}" placeholder="한국어 (참고)">
      <input class="en-in" data-en-en="${k}" value="${esc(w.en[k] || '')}" placeholder="English"></div>`).join('');
  const fxRows = w.fx.map((r, i) => `<div class="en-row" data-i="${i}"><span class="t">효과 ${i + 1}</span>
      <input class="en-in ko" data-en-fx="ko" data-i="${i}" value="${esc(r.ko)}" placeholder="한국어">
      <input class="en-in" data-en-fx="en" data-i="${i}" value="${esc(r.en || '')}" placeholder="English">
      <button type="button" class="x" data-en-act="delfx" data-i="${i}" title="빼기">×</button></div>`).join('');
  const tl = String(w.pack.title || '').length;
  return `
  <section class="en-card">
    <h2><span class="en-num">AI</span>한 번에 영어로 채우기</h2>
    <p class="en-sub">아래 한국어 글자를 모두 담은 요청문을 Claude 채팅에 붙여 넣고, 받은 답(JSON)을 그대로 붙여 넣으면 ①~④ 영어 칸이 한 번에 채워져요. 채운 뒤에는 칸마다 직접 고칠 수 있어요.</p>
    <div class="en-tools"><button type="button" class="en-btn pri" data-en-act="copy">① 요청문 복사</button><a class="en-btn" href="https://claude.ai/new" target="_blank" rel="noopener">② Claude 열기</a></div>
    <textarea class="en-in" data-en-paste rows="4" placeholder='③ Claude 답 붙여 넣기 — {"subs":[...], "hook":"...", ...}'>${esc(S.paste)}</textarea>
    <div class="en-tools" style="margin-top:8px"><button type="button" class="en-btn pri" data-en-act="apply">④ 영어 칸 채우기</button>${S.err ? `<span class="en-err">${esc(S.err)}</span>` : ''}</div>
  </section>

  <section class="en-card">
    <h2><span class="en-num">1</span>영어 자막 ${done(d.subs)}</h2>
    <p class="en-sub">작업판 자막 편집기의 한국어 자막을 같은 시각 그대로 가져와요. 영어 칸만 채우면 YouTube에 올릴 영어 자막(.srt)이 나와요. 두 줄은 " / " 로 나눠요.</p>
    <div class="en-tools">
      <button type="button" class="en-btn" data-en-act="importko">한국어 자막 다시 불러오기</button>
      ${S.online ? '<button type="button" class="en-btn" data-en-act="segs" title="원본 영상에서 알아들은 영어 말을 영어 칸에 넣어요 (한국어 칸은 비워요)">원본 말소리(영어) 불러오기</button>' : ''}
      <button type="button" class="en-btn" data-en-act="addsub">＋ 줄</button><span class="sp"></span>
      <button type="button" class="en-btn pri" data-en-act="srt" ${w.subs.some(r => String(r.en || '').trim()) ? '' : 'disabled'}>영어 자막 .srt 내려받기</button>
    </div>
    ${w.subs.length ? `<div class="en-row en-head"><span>시각</span><span>한국어</span><span>English</span><span></span></div><div class="en-subs">${subRows}</div>` : '<p class="en-empty">자막이 없어요. 작업판에서 자막을 저장한 뒤 "한국어 자막 다시 불러오기"를 누르거나, "＋ 줄"로 직접 넣으세요.</p>'}
  </section>

  <section class="en-card">
    <h2><span class="en-num">2</span>영어 인트로·훅·썸네일 ${done(d.intro)}</h2>
    <p class="en-sub">한국어판과 같은 자리에 들어갈 영어 글자예요. 영어 채널은 첫 1~3초 훅이 가장 중요해요. 직역보다 짧고 세게.</p>
    ${pairRows}
  </section>

  <section class="en-card">
    <h2><span class="en-num">3</span>영어 효과 글자 ${done(d.fx)}</h2>
    <p class="en-sub">이펙트 단계에서 넣은 라벨·도장·강조 글자(예: "더블렉", "역전!")의 영어판이에요.</p>
    <div class="en-tools"><button type="button" class="en-btn" data-en-act="importfx" ${S.online ? '' : 'disabled title="맥 실행기가 켜져 있어야 불러와요"'}>이펙트 글자 불러오기</button><button type="button" class="en-btn" data-en-act="addfx">＋ 효과 글자</button></div>
    ${fxRows || '<p class="en-empty">효과 글자가 없어요.</p>'}
  </section>

  <section class="en-card">
    <h2><span class="en-num">4</span>영어 업로드 문구 ${done(d.pack)}</h2>
    <label class="en-f">제목 <span class="en-meta ${tl > 60 ? 'bad' : ''}" data-en-tl>${tl}/60자</span><input class="en-in" data-en-pack="title" value="${esc(w.pack.title)}" placeholder="English title"></label>
    <label class="en-f">설명란 (첫 두 줄이 검색·미리보기에 보여요)<textarea class="en-in" data-en-pack="desc" rows="5">${esc(w.pack.desc)}</textarea></label>
    <label class="en-f">태그 (쉼표로)<input class="en-in" data-en-pack="tags" value="${esc(w.pack.tags)}" placeholder="wrestling, takedown, double leg, ..."></label>
    <div class="en-tools"><button type="button" class="en-btn pri" data-en-act="pack">영어판 전체 .txt 내려받기</button><a class="en-btn" href="https://studio.youtube.com/" target="_blank" rel="noopener">YouTube Studio 열기</a></div>
    <p class="en-meta">올리는 법: 한국어판과 같은 영상 파일(글자 없는 버전이면 더 좋아요)을 영어 채널에 올리고 → 자막 → 파일 업로드 → 위 .srt 를 넣으면 돼요.</p>
  </section>`;
}
function html() {
  return `<div class="en-wrap"><aside class="en-card en-list"><div class="en-meta">${S.online === false ? '맥 실행기 꺼짐 · 저장된 영어 작업만 보여요' : '작업판과 같은 순서 (최신이 위)'}</div><div data-en-list style="display:grid;gap:8px">${listHtml()}</div></aside><div class="en-main" data-en-main>${mainHtml()}</div></div>`;
}
function paint() { const r = document.getElementById('enRoot'); if (r) r.innerHTML = html(); }
function paintList() { const l = document.querySelector('[data-en-list]'); if (l) l.innerHTML = listHtml(); }
function paintDone() { const ep = curEp(); if (!ep) return; const d = doneOf(W(ep.ep)); document.querySelectorAll('[data-en-main] .en-card h2 .en-done').forEach((el, i) => { const k = STEPS[i] && STEPS[i][0]; if (!k) return; el.className = 'en-done ' + (d[k] ? 'ok' : ''); el.textContent = d[k] ? '✓ 다 됨' : '진행 중'; }); paintList(); }

window.ytEnglishPage = function () {
  setTimeout(() => { if (document.getElementById('enRoot')) loadEps().then(paint); }, 0);
  return head('영어 채널', '한국어 채널에 올린 영상을 같은 순서 그대로 두고, 영어 자막·영어 인트로·영어 효과 글자·영어 업로드 문구를 만들어요. 한국어 작업은 건드리지 않아요.', false)
    + `<div id="enRoot">${html()}</div>`;
};

// ---------- 입력 ----------
document.addEventListener('input', e => {
  const t = e.target; if (!t.closest || !t.closest('#enRoot')) return;
  if (t.matches('[data-en-paste]')) { S.paste = t.value; return; }
  const ep = curEp(); if (!ep) return; const w = W(ep.ep), i = +t.dataset.i;
  if (t.dataset.enSub && w.subs[i]) { w.subs[i][t.dataset.enSub] = t.value; if (t.dataset.enSub === 'en') t.classList.toggle('long', t.value.length > 42 && !/\//.test(t.value)); }
  else if (t.dataset.enFx && w.fx[i]) w.fx[i][t.dataset.enFx] = t.value;
  else if (t.dataset.enKo) w.ko[t.dataset.enKo] = t.value;
  else if (t.dataset.enEn) w.en[t.dataset.enEn] = t.value;
  else if (t.dataset.enPack) { w.pack[t.dataset.enPack] = t.value; if (t.dataset.enPack === 'title') { const m = document.querySelector('[data-en-tl]'); if (m) { m.textContent = t.value.length + '/60자'; m.classList.toggle('bad', t.value.length > 60); } } }
  else return;
  save(ep.ep); paintDone();
});
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('#enRoot [data-en-ep], #enRoot [data-en-act]'); if (!b || b.disabled) return;
  if (b.dataset.enEp) { S.cur = b.dataset.enEp; S.err = ''; S.paste = ''; paint(); return; }
  const ep = curEp(); if (!ep) return; const w = W(ep.ep), i = +b.dataset.i, act = b.dataset.enAct;
  if (act === 'importko') { if (importKo(ep)) paint(); return; }
  if (act === 'segs') { await importSegs(ep); paint(); return; }
  if (act === 'importfx') { importFx(ep); paint(); return; }
  if (act === 'addsub') { const last = w.subs[w.subs.length - 1]; const s = last ? r1(last.e) : 0; w.subs.push({ s, e: r1(s + 2), ko: '', en: '' }); save(ep.ep); paint(); return; }
  if (act === 'delsub') { w.subs.splice(i, 1); save(ep.ep); paint(); return; }
  if (act === 'addfx') { w.fx.push({ ko: '', en: '' }); save(ep.ep); paint(); return; }
  if (act === 'delfx') { w.fx.splice(i, 1); save(ep.ep); paint(); return; }
  if (act === 'srt') { download(fileName(ep) + '.en.srt', srt(w)); toast('영어 자막 .srt 를 내려받았어요. YouTube Studio → 자막 → 파일 업로드에 넣으세요.'); return; }
  if (act === 'pack') { download(fileName(ep) + '.EN.txt', pack(ep, w)); return; }
  if (act === 'copy') {
    const p = prompt(ep, w);
    try { await navigator.clipboard.writeText(p); toast('요청문을 복사했어요. Claude 채팅에 붙여 넣으세요.'); }
    catch (_) { S.paste = ''; const ta = document.querySelector('[data-en-paste]'); if (ta) { ta.value = p; ta.select(); } toast('자동 복사가 막혀서 아래 칸에 요청문을 넣었어요. 직접 복사(⌘C)한 뒤 지우고 답을 붙여 넣으세요.'); }
    return;
  }
  if (act === 'apply') {
    try { const n = applyJson(ep, S.paste); S.err = ''; S.paste = ''; paint(); toast(`영어 칸 ${n}개를 채웠어요. 한 번씩 읽어 보고 고치세요.`); }
    catch (er) { S.err = er.message; paint(); }
  }
});
})();

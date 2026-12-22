/* FIELDNOTE - YouTube "AI 편집" 7번 자막·대본·목소리 칸의 '🎙 대본 → 내 목소리' (실행기 /vo/*, api 143 이상). ① 내 목소리 녹음(한국어·English) → 실행기가 맥에서 복제해요.
   녹음 칸은 자막·영상이 없어도 늘 보이고, 나머지는 자막을 만든 뒤에 보여요.
   작업판(fieldnote-pipeline.js)이 html(ep) 로 빈 칸을 놓고, 그린 뒤 hydrate() 로 채워요. 입력은 여기 기억해서 다시 그려도 남아요.
   globals (RUNNER, runnerFetch, runnerApi, esc, toast, runnerRefresh) are read at call time. */
(function () {
if (window.FNVoice) return;
const NEED_API = 143;
const SCRIPTS = {
  ko: '오늘도 퇴근하고 바로 체육관에 왔어요. 몸은 좀 무거운데, 매트에만 올라가면 이상하게 힘이 나요. 지난주엔 더블렉이 계속 막혀서 솔직히 답답했거든요. 그래서 오늘은 자세를 낮추고, 머리 위치부터 다시 잡아 볼게요. 3분 라운드 다섯 번, 할 수 있겠죠? 자, 같이 가 봅시다!',
  en: "Hey, it's me again, straight from the office to the wrestling room. Honestly, my legs feel heavy tonight, but the moment I step on the mat, everything changes. Last week my double leg kept getting stuffed, so today we're fixing it: lower stance, head up, hands inside. Five rounds, three minutes each. Ready? Let's go!",
};
const LANG = { ko: '한국어 녹음', en: 'English 녹음' };
const NO_CLONE = '이 맥(인텔)에서는 내 목소리 복제가 안 돼요. edge-tts·맥 기본 목소리를 써 주세요.';
const MAX_SEC = 30;
const css = `.fnv{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:14px 16px;margin:14px 0;display:grid;gap:10px}
.fnv h4{margin:0;font-size:15px}.fnv p{margin:0}
.fnv-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.fnv label{font-size:13px;display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap}
.fnv-list{display:grid;gap:6px;max-height:360px;overflow:auto}
.fnv-line{display:grid;grid-template-columns:52px 86px minmax(0,1fr);gap:4px 10px;align-items:center;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:13px}
.fnv-line .fnv-au{grid-column:1/-1;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.fnv-line audio{height:32px;max-width:100%}
.fnv-warn{color:#ffcc66;font-size:12.5px}
.fnv details ul{margin:6px 0;padding-left:18px;font-size:13px;display:grid;gap:4px}
.fnv-rec{border:1px solid var(--line);border-radius:10px;padding:12px;display:grid;gap:8px}
.fnv-rec h5{margin:0;font-size:14px}.fnv-rec textarea{width:100%;box-sizing:border-box;line-height:1.7;resize:vertical}
.fnv-rec audio{height:32px;max-width:100%}
.fnv-recs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:10px;align-items:start}
.fnv-rec{min-width:0}.fnv-rec input[type=file]{max-width:100%}
.fnv-tips{margin:0;padding-left:18px;font-size:12.5px;color:var(--muted)}`;
const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

const S = {};           // 에피소드별 { d, form, dirty, loading, rev, err, busy }
let ENG = null, engAt = 0, engLoading = false, engTimer = 0;
const newRec = () => ({ text: null, state: 'idle', blob: null, url: '', sec: 0, err: '' });
const REC = { ko: newRec(), en: newRec() };   // 녹음은 에피소드와 상관없이 언어마다 하나
let MR = null, recTimer = 0;                  // 마이크는 한 번에 하나
const base = () => (typeof RUNNER === 'string' ? RUNNER : 'http://127.0.0.1:4777');
const e_ = v => (typeof esc === 'function' ? esc(v) : String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const note = m => { try { toast(m); } catch (_) {} };
const api = (p, body) => runnerFetch(p, body);
const of = ep => S[ep] || (S[ep] = { d: null, form: null, dirty: false, rev: 0, err: '' });
const boxes = () => [...document.querySelectorAll('.fnv[data-fnv]')];
const full = box => box.dataset.full === '1';   // 자막이 있어 목소리를 만들 수 있는 칸 (아니면 녹음만)
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const KIND = { ai: 'AI 해설', my: '내 자막', sp: '원문 번역' };

// ep 가 없거나 자막 전이면 녹음 칸만 (ready = false)
function html(ep, api_, ready) {
  if (!(api_ >= NEED_API)) return '<p class="small">🎙 내 목소리 녹음: 실행기 업데이트 필요 (위 "실행기 업데이트" 버튼).</p>';
  const name = ep?.ep || '', on = !!(ep && ready);
  if (ep) of(name).busy = !!ep.running;
  const sub = ((ep?.steps?.find(s => s.id === 'aisubs') || {}).outputs || []).find(o => o.path === '편집/AI자막.json');
  return `<div class="fnv" data-keep-id="vo-${e_(name)}-${on ? sub?.mtime || 0 : 'rec'}" data-fnv="${e_(name)}" data-full="${on ? 1 : 0}"></div>`;
}

function formOf(d) {
  const v = d.settings;
  return { engine: v.engine, model: v.model, edgeVoice: v.engine === 'edge' ? v.voice : 'ko-KR-InJoonNeural', sayVoice: v.engine === 'say' ? v.voice : 'Eddy',
    spVoice: v.spVoice, seed: v.seed, kinds: { ...v.kinds }, duck: v.duck };
}
// 화면 입력 → 실행기에 보낼 값
const payload = f => ({ engine: f.engine, model: f.model, voice: f.engine === 'say' ? f.sayVoice : f.edgeVoice, spVoice: f.spVoice, seed: f.seed === '' ? 1234 : +f.seed, kinds: f.kinds });
function isDirty(X) {
  const a = payload(X.form), b = payload(formOf(X.d));
  return JSON.stringify(a) !== JSON.stringify(b);
}

function recCard(lang) {
  const sm = ENG?.samples?.[lang], r = REC[lang], recording = r.state === 'rec', busy = recording || r.state === 'saving', other = !recording && Object.values(REC).some(x => x.state === 'rec');
  const text = r.text ?? sm?.text ?? SCRIPTS[lang];
  return `<div class="fnv-rec"><h5>${LANG[lang]}</h5>
    ${sm ? `<div class="fnv-row"><span class="small">✓ 저장됨 · ${Math.round(sm.dur)}초</span><audio controls preload="none" src="${e_(`${base()}/vo/samplefile?lang=${lang}&t=${sm.at}`)}"></audio></div>` : '<p class="small">아직 저장한 녹음이 없어요.</p>'}
    <textarea class="pl-input" rows="6" maxlength="600" data-fnv-text="${lang}" lang="${lang}" aria-label="${LANG[lang]} 할 때 읽는 글" ${busy ? 'disabled' : ''}>${e_(text)}</textarea>
    <div class="fnv-row">${recording ? `<button type="button" class="btn primary" data-fnv-rec="stop" data-lang="${lang}">■ 멈추기</button><span class="small" role="status"><span data-fnv-sec>${r.sec}</span>초 / ${MAX_SEC}초</span>`
      : `<button type="button" class="btn" data-fnv-rec="start" data-lang="${lang}" ${busy || other ? 'disabled' : ''}>● ${sm ? '다시 녹음' : '녹음 시작'}</button><label class="small">또는 파일 올리기 <input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm" data-fnv-file="${lang}" ${busy ? 'disabled' : ''}></label>`}</div>
    ${r.blob && !recording ? `<div class="fnv-row"><audio controls src="${e_(r.url)}"></audio><button type="button" class="btn primary" data-fnv-rec="save" data-lang="${lang}" ${busy ? 'disabled' : ''}>${r.state === 'saving' ? '저장 중…' : '이걸로 저장'}</button><button type="button" class="btn" data-fnv-rec="drop" data-lang="${lang}" ${busy ? 'disabled' : ''}>지우기</button></div>` : ''}
    ${r.err ? `<p class="pl-error">${e_(r.err)}</p>` : ''}</div>`;
}
function recPanel() {
  if (ENG && !ENG.clone.ok) return `<p class="fnv-warn">${NO_CLONE}</p>`;
  return `<h5 style="margin:0;font-size:14px">① 내 목소리 녹음</h5>
    <p class="small">한 번만 녹음하면 맥이 그 목소리로 대본을 읽어요. 줄에 한글이 있으면 한국어 녹음, 영어면 English 녹음을 써요. 하나만 있으면 그걸로 다 읽어요.</p>
    <div class="fnv-recs">${recCard('ko')}${recCard('en')}</div>
    <ul class="fnv-tips"><li>같은 자리·같은 거리에서 둘 다 녹음</li><li>글자 그대로 읽기 (다르게 읽었으면 글을 고쳐 주세요)</li><li>20~25초</li></ul>`;
}
function cloneBox(f, lock) {
  const c = ENG?.clone, size = f.model === 'fast' ? '약 2GB' : '약 4GB';
  const state = !c ? '<p class="small">확인 중…</p>'
    : !c.ok ? `<p class="fnv-warn">${NO_CLONE}</p>`
    : c.preparing ? `<p class="small" role="status">준비 중… ${e_(c.msg || '')}</p>`
    : c.ready[f.model] ? '<p class="small">준비됐어요.</p>'
    : `<div class="fnv-row"><button type="button" class="btn" data-fnv-prep>처음 한 번 준비 (${size} 받기)</button></div>`;
  return `<div class="fnv-row"><label>품질 <select class="pl-input" style="width:auto" data-fnv-f="model" ${lock}>${opts([['hq', '고품질 (1.7B)'], ['fast', '빠름 (0.6B)']], f.model)}</select></label>
      <label>시드 <input class="pl-input" type="number" min="0" style="width:110px" data-fnv-f="seed" value="${e_(f.seed)}" ${lock}></label></div>
    <p class="small">앞의 빈 소리를 자르고 시드를 고정해서, 첫 음절부터 바로 일정한 톤으로 나와요.</p>
    ${state}${c?.error ? `<p class="pl-error">${e_(c.error)}</p>` : ''}${ENG && c?.ok && !ENG.sample ? '<p class="fnv-warn">①에서 내 목소리를 먼저 저장해 주세요.</p>' : ''}`;
}
const opts = (list, cur) => list.map(([v, l]) => `<option value="${e_(v)}" ${v === cur ? 'selected' : ''}>${e_(l)}</option>`).join('');

function paint(box) {
  const ep = box.dataset.fnv, X = of(ep), d = X.d;
  const ta = document.activeElement, caret = ta?.dataset?.fnvText && box.contains(ta) ? [ta.dataset.fnvText, ta.selectionStart, ta.selectionEnd] : null;
  const refocus = () => { const x = caret && box.querySelector(`[data-fnv-text="${caret[0]}"]`); if (x) { x.focus(); x.setSelectionRange(caret[1], caret[2]); } };
  const playing = [...box.querySelectorAll('audio')];
  const keepPlaying = () => { for (const a of box.querySelectorAll('audio')) { const old = playing.find(o => !o.paused && o.getAttribute('src') === a.getAttribute('src')); if (old) { a.replaceWith(old); old.play().catch(() => {}); } } };   // 듣던 소리는 끊지 않아요
  if (!full(box)) { box.innerHTML = `<h4>🎙 대본 → 내 목소리</h4>${recPanel()}<p class="small">자막(대본)을 만들면 여기에서 내 목소리를 넣을 수 있어요.</p>`; keepPlaying(); refocus(); return; }
  if (!d) { box.innerHTML = `<h4>🎙 대본 → 내 목소리</h4>${recPanel()}<p class="small">${X.err ? e_(X.err) : '불러오는 중…'}</p>${X.err ? '<div><button type="button" class="btn" data-fnv-reload>다시 불러오기</button></div>' : ''}`; keepPlaying(); refocus(); return; }
  const f = X.form, J = d.job, run = J.running, lock = run ? 'disabled' : '';
  const radio = (v, l) => `<label><input type="radio" name="fnvEng-${e_(ep)}" data-fnv-f="engine" value="${v}" ${f.engine === v ? 'checked' : ''} ${v === 'clone' && ENG && !ENG.clone.ok ? 'disabled' : lock}>${l}</label>`;
  const edgeList = (ENG?.edge.voices || [f.edgeVoice]).map(v => [v, v]);
  const voiceSel = f.engine === 'clone' ? cloneBox(f, lock)
    : f.engine === 'edge' ? `<div class="fnv-row"><label>목소리 <select class="pl-input" style="width:auto" data-fnv-f="edgeVoice" ${lock}>${opts(edgeList, f.edgeVoice)}</select></label>${ENG && !ENG.edge.ok ? '<span class="fnv-warn">이 맥에 edge-tts 가 없어요</span>' : ''}</div>`
    : `<div class="fnv-row"><label>목소리 <select class="pl-input" style="width:auto" data-fnv-f="sayVoice" ${lock}>${opts((ENG?.say.voices || [f.sayVoice]).map(v => [v, v]), f.sayVoice)}</select></label></div>`;
  const chk = (k, l) => `<label><input type="checkbox" data-fnv-kind="${k}" ${f.kinds[k] ? 'checked' : ''} ${lock}>${l}</label>`;
  const missing = d.lines.filter(l => !l.ok).length, dirty = d.lines.some(l => l.f) && isDirty(X);
  const canPut = !run && !X.busy && !dirty && d.ready && d.lines.length && !missing;
  const lines = d.lines.map(l => `<div class="fnv-line"><span>${mmss(l.s)}</span><span class="small">${KIND[l.kind] || ''}${f.engine === 'clone' && l.use ? ` · <b title="이 줄을 읽는 내 녹음">${l.use === 'en' ? '영' : '한'}</b>` : ''}</span><span>${e_(l.text)}</span>
    <div class="fnv-au">${l.f ? `<audio controls preload="none" src="${e_(`${base()}/file?ep=${encodeURIComponent(ep)}&path=${encodeURIComponent(l.f)}&t=${l.dur}-${X.rev}`)}"></audio>` : '<span class="small">아직 안 만들었어요</span>'}
    ${l.f && f.engine === 'clone' && l.kind !== 'sp' ? `<button type="button" class="pl-link" data-fnv-redo="${e_(l.k)}" ${lock}>다시</button>` : ''}
    ${l.f && !l.ok ? '<span class="fnv-warn">글이나 설정이 바뀌었어요</span>' : ''}${l.long ? `<span class="fnv-warn">자막보다 ${(l.dur - (l.e - l.s)).toFixed(1)}초 길어요</span>` : ''}</div></div>`).join('');
  const open = !!box.querySelector('details')?.open;
  const scroll = box.querySelector('.fnv-list')?.scrollTop || 0;
  box.innerHTML = `<h4>🎙 대본 → 내 목소리</h4>${recPanel()}
    <div class="fnv-row" role="radiogroup" aria-label="목소리 엔진">${radio('clone', '내 목소리 (맥에서 복제)')}${radio('edge', 'edge-tts 무료 목소리')}${radio('say', '맥 기본 목소리')}</div>
    ${voiceSel}
    <div class="fnv-row"><span class="small">읽을 줄</span>${chk('ai', 'AI 해설')}${chk('my', '내 자막')}${chk('sp', '영상 원문 번역 (다른 목소리로)')}
      ${f.kinds.sp ? `<select class="pl-input" style="width:auto" data-fnv-f="spVoice" aria-label="원문 번역 목소리" ${lock}>${opts(edgeList, f.spVoice)}</select>` : ''}</div>
    <div class="fnv-row"><button type="button" class="btn primary" data-fnv-make ${run || !d.ready ? 'disabled' : ''}>목소리 만들기</button>
      <span class="small" role="status" data-fnv-prog>${run ? `${J.done} / ${J.total}${J.msg ? ' · ' + e_(J.msg) : ''}` : d.lines.length ? `${d.lines.length - missing} / ${d.lines.length}줄 준비됨` : d.ready ? '읽을 줄이 없어요' : '자막을 먼저 넣어 주세요'}</span></div>
    ${J.error ? `<p class="pl-error">${e_(J.error)}</p>` : ''}${dirty ? '<p class="fnv-warn">바꾼 설정은 "목소리 만들기"를 눌러야 적용돼요.</p>' : ''}
    ${lines ? `<div class="fnv-list">${lines}</div>` : ''}
    ${d.humanized.length ? `<details><summary>AI 티 뺀 줄 ${d.humanized.length}개</summary><ul>${d.humanized.map(h => `<li>${e_(String(h.before).replace(/\[\[|\]\]/g, '').replace(/\\n|\n/g, ' '))} → <b>${e_(String(h.after).replace(/\[\[|\]\]/g, '').replace(/\\n|\n/g, ' '))}</b></li>`).join('')}</ul></details>` : ''}
    <p class="small">AI 티 빼기는 거들 뿐이에요. 자막 편집기에서 한 줄씩 직접 다듬고, 다듬은 뒤 '목소리 만들기'를 다시 누르면 바뀐 줄만 새로 만들어요.</p>
    <div class="fnv-row"><label>원래 소리 크기 <input type="range" min="0" max="100" step="5" value="${Math.round(f.duck * 100)}" data-fnv-duck><span data-fnv-duckv>${Math.round(f.duck * 100)}%</span></label>
      <button type="button" class="btn" data-fnv-put ${canPut ? '' : 'disabled'}>${d.on ? '다시 영상에 넣기' : '영상에 넣기'}</button>
      ${d.on ? `<button type="button" class="btn" data-fnv-off ${run || X.busy ? 'disabled' : ''}>목소리 빼기</button><span class="small">지금 영상에 목소리가 들어가 있어요</span>` : ''}</div>`;
  if (open) { const x = box.querySelector('details'); if (x) x.open = true; }
  keepPlaying();
  const list = box.querySelector('.fnv-list'); if (list) list.scrollTop = scroll;
  refocus();
  box.dataset.busy = String(!!X.busy);
}
const paintAll = () => boxes().forEach(paint);
const paintEp = ep => boxes().filter(b => b.dataset.fnv === ep).forEach(paint);

async function load(ep) {
  const X = of(ep); if (X.loading) return; X.loading = true; clearTimeout(X.timer);
  try {
    const was = X.d, dirty = was && X.form && isDirty(X);
    const d = await api(`/vo/ep?ep=${encodeURIComponent(ep)}`);
    X.d = d; X.err = ''; if (!dirty || X.fresh) X.form = formOf(d); X.fresh = false;
    if (was?.job.running && !d.job.running) X.rev++;
  } catch (e) { X.err = '못 불러왔어요: ' + e.message; }
  X.loading = false; paintEp(ep);
  if ((X.d?.job.running || (X.err && X.d)) && boxes().some(b => b.dataset.fnv === ep)) X.timer = setTimeout(() => load(ep), 1500);   // 만드는 동안만 확인
}
async function loadEngines(force) {
  if (engLoading || (!force && ENG && Date.now() - engAt < 15000)) return;
  engLoading = true; clearTimeout(engTimer);
  try { ENG = await api('/vo/status'); engAt = Date.now(); paintAll(); } catch (_) {}
  engLoading = false;
  if (ENG?.clone.preparing && boxes().length) engTimer = setTimeout(() => loadEngines(true), 2000);   // 모델 받는 동안만 확인
}
// ---------- ① 녹음 ----------
function take(lang, blob) {
  const r = REC[lang];
  if (r.url) URL.revokeObjectURL(r.url);
  Object.assign(r, { blob, url: blob ? URL.createObjectURL(blob) : '', state: 'idle', err: '' });
}
const stopRec = () => { clearInterval(recTimer); if (MR && MR.state !== 'inactive') MR.stop(); };
async function startRec(lang) {
  if (Object.values(REC).some(x => x.state === 'rec')) return;
  take(lang, null);
  const r = REC[lang];
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream), chunks = [];
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => { clearInterval(recTimer); stream.getTracks().forEach(t => t.stop()); take(lang, new Blob(chunks, { type: mr.mimeType || 'audio/webm' })); paintAll(); };
    mr.start();
    MR = mr;
    const t0 = Date.now();
    Object.assign(r, { state: 'rec', sec: 0 });
    recTimer = setInterval(() => { r.sec = Math.floor((Date.now() - t0) / 1000); document.querySelectorAll('[data-fnv-sec]').forEach(x => x.textContent = r.sec);
      if (r.sec >= MAX_SEC || !boxes().length) stopRec(); }, 250);
  } catch (e) {
    stream?.getTracks().forEach(t => t.stop());
    r.err = e.name === 'NotAllowedError' || e.name === 'SecurityError' ? '마이크가 막혀 있어요. 주소창 옆 설정에서 마이크를 허용하고 다시 눌러 주세요.'
      : e.name === 'NotFoundError' ? '마이크를 못 찾았어요. 마이크를 연결하거나 녹음 파일을 올려 주세요.' : '녹음을 시작하지 못했어요. 녹음 파일을 올려 주세요.';
  }
  paintAll();
}
async function saveRec(lang) {
  const r = REC[lang], text = (r.text ?? ENG?.samples?.[lang]?.text ?? SCRIPTS[lang]).trim();
  r.state = 'saving'; r.err = ''; paintAll();
  try {
    const res = await fetch(`${base()}/vo/sample?lang=${lang}&text=${encodeURIComponent(text)}`, { method: 'POST', headers: { 'Content-Type': r.blob.type || 'application/octet-stream' }, body: r.blob });
    const j = await res.json(); if (!res.ok) throw new Error(j.error || res.status);
    take(lang, null); r.text = null;
    note(j.cut ? '30초까지만 저장했어요. 글도 거기까지만 남겨 주세요.' : `${LANG[lang]}을 저장했어요.`);
    for (const X of Object.values(S)) if (X.form) X.form.engine = 'clone';
    await loadEngines(true);
    for (const ep of new Set(boxes().filter(full).map(b => b.dataset.fnv))) await load(ep);
  } catch (e) { r.state = 'idle'; r.err = '저장하지 못했어요: ' + e.message; }
  paintAll();
}
function hydrate() {
  const list = boxes(); if (!list.length) return;
  loadEngines();
  for (const box of list) {
    const ep = box.dataset.fnv, X = of(ep);
    if (!box.childElementCount) { paint(box); if (full(box)) load(ep); }
    else if (full(box) && box.dataset.busy !== String(!!X.busy)) paint(box);
  }
}

document.addEventListener('input', e => {
  const box = e.target.closest && e.target.closest('.fnv[data-fnv]'); if (!box) return;
  const X = of(box.dataset.fnv), t = e.target;
  if (t.dataset.fnvText) { REC[t.dataset.fnvText].text = t.value; return; }
  if (!X.form) return;
  if (t.dataset.fnvDuck !== undefined) { X.form.duck = +t.value / 100; box.querySelector('[data-fnv-duckv]').textContent = t.value + '%'; }
  else if (t.dataset.fnvF === 'seed') X.form.seed = t.value;
});
document.addEventListener('change', e => {
  const box = e.target.closest && e.target.closest('.fnv[data-fnv]'); if (!box) return;
  const X = of(box.dataset.fnv), t = e.target, k = t.dataset.fnvF;
  if (t.dataset.fnvFile) { const file = t.files?.[0]; if (file) { take(t.dataset.fnvFile, file); paintAll(); } return; }
  if (!X.form) return;
  if (t.dataset.fnvKind) X.form.kinds[t.dataset.fnvKind] = t.checked;
  else if (k) X.form[k] = t.value;
  else return;
  paint(box);
});
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('.fnv[data-fnv] button'); if (!b) return;
  const box = b.closest('.fnv'), ep = box.dataset.fnv, X = of(ep);
  if (b.hasAttribute('data-fnv-reload')) { X.err = ''; paint(box); load(ep); return; }
  const rec = b.dataset.fnvRec, lang = b.dataset.lang;
  if (rec === 'start') { b.disabled = true; startRec(lang); return; }
  if (rec === 'stop') { stopRec(); return; }
  if (rec === 'drop') { take(lang, null); paintAll(); return; }
  if (rec === 'save') { saveRec(lang); return; }
  if (b.hasAttribute('data-fnv-prep')) {
    b.disabled = true;
    try { await api('/vo/prepare', { model: X.form?.model || 'hq' }); await loadEngines(true); } catch (err) { note(err.message); paintAll(); }
    return;
  }
  if (!X.d || !X.form) return;
  b.disabled = true;
  try {
    if (b.hasAttribute('data-fnv-make') || b.dataset.fnvRedo) {
      const redo = b.dataset.fnvRedo;
      const r = await api('/vo/make', { ep, ...payload(X.form), ...(redo ? { only: [redo], reseed: true } : {}) });
      X.d.job = { running: true, done: 0, total: r.total, error: '', cur: '', msg: '' }; X.fresh = true;
      await load(ep); loadEngines(true);
    } else if (b.hasAttribute('data-fnv-put') || b.hasAttribute('data-fnv-off')) {
      const on = b.hasAttribute('data-fnv-put');
      await api('/vo/apply', { ep, on, duck: X.form.duck });
      X.d.on = on; X.d.settings.duck = X.form.duck; X.busy = true;
      note(on ? '목소리를 넣어 다시 그려요.' : '목소리를 빼고 다시 그려요.');
      paint(box); if (typeof runnerRefresh === 'function') runnerRefresh();
    }
  } catch (err) { note(err.message); paintEp(ep); }
});

window.FNVoice = { html, hydrate };
})();

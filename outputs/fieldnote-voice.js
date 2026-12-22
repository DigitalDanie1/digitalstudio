/* FIELDNOTE - YouTube "AI 편집" 7번 자막 칸의 '🎙 대본 → 내 목소리' (실행기 /vo/*, api 141 이상).
   작업판(fieldnote-pipeline.js)이 html(ep) 로 빈 칸을 놓고, 그린 뒤 hydrate() 로 채워요. 입력은 여기 기억해서 다시 그려도 남아요.
   globals (RUNNER, runnerFetch, runnerApi, esc, toast, runnerRefresh) are read at call time. */
(function () {
if (window.FNVoice) return;
const NEED_API = 141;
const INSTRUCT = '숨소리 없이 첫 음절부터 바로, 또박또박 자연스럽게';
const css = `.fnv{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:14px 16px;margin:14px 0;display:grid;gap:10px}
.fnv h4{margin:0;font-size:15px}.fnv p{margin:0}
.fnv-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.fnv label{font-size:13px;display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap}
.fnv-list{display:grid;gap:6px;max-height:360px;overflow:auto}
.fnv-line{display:grid;grid-template-columns:52px 62px minmax(0,1fr);gap:4px 10px;align-items:center;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:13px}
.fnv-line .fnv-au{grid-column:1/-1;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.fnv-line audio{height:32px;max-width:100%}
.fnv-warn{color:#ffcc66;font-size:12.5px}
.fnv details ul{margin:6px 0;padding-left:18px;font-size:13px;display:grid;gap:4px}`;
const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

const S = {};           // 에피소드별 { d, form, dirty, loading, rev, err, busy }
let ENG = null, engAt = 0, engLoading = false;
const base = () => (typeof RUNNER === 'string' ? RUNNER : 'http://127.0.0.1:4777');
const e_ = v => (typeof esc === 'function' ? esc(v) : String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const note = m => { try { toast(m); } catch (_) {} };
const api = (p, body) => runnerFetch(p, body);
const of = ep => S[ep] || (S[ep] = { d: null, form: null, dirty: false, rev: 0, err: '' });
const boxes = () => [...document.querySelectorAll('.fnv[data-fnv]')];
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const KIND = { ai: 'AI 해설', my: '내 자막', sp: '원문 번역' };

function html(ep, api_) {
  if (!ep) return '';
  if (!(api_ >= NEED_API)) return '<p class="small">🎙 대본 → 내 목소리: 맥 실행기 업데이트 필요 (실행기 업데이트 버튼).</p>';
  const S_ = of(ep.ep); S_.busy = !!ep.running;
  const sub = ((ep.steps.find(s => s.id === 'aisubs') || {}).outputs || []).find(o => o.path === '편집/AI자막.json');
  return `<div class="fnv" data-keep-id="vo-${e_(ep.ep)}-${sub?.mtime || 0}" data-fnv="${e_(ep.ep)}"></div>`;
}

function formOf(d) {
  const v = d.settings;
  return { engine: v.engine, profile: v.profile, profileName: v.profileName, edgeVoice: v.engine === 'edge' ? v.voice : 'ko-KR-InJoonNeural', sayVoice: v.engine === 'say' ? v.voice : 'Eddy',
    spVoice: v.spVoice, seed: v.seed, instruct: v.instruct ?? INSTRUCT, kinds: { ...v.kinds }, duck: v.duck };
}
// 화면 입력 → 실행기에 보낼 값
const payload = f => ({ engine: f.engine, profile: f.profile, profileName: f.profileName, voice: f.engine === 'say' ? f.sayVoice : f.edgeVoice, spVoice: f.spVoice, seed: f.seed === '' ? 1234 : +f.seed, instruct: f.instruct, kinds: f.kinds });
function isDirty(X) {
  const a = payload(X.form), b = payload(formOf(X.d));
  return JSON.stringify(a) !== JSON.stringify(b);
}

function engineLine() {
  if (!ENG) return '<p class="small">엔진 확인 중…</p>';
  const vb = ENG.voicebox, n = vb.profiles.length;
  return `<p class="small">${vb.ok ? `Voicebox 켜짐 · 내 목소리 ${n}개${n ? '' : ' — Voicebox 에서 내 목소리를 몇 문장 녹음해 프로필을 만들어 주세요.'}` : 'Voicebox 꺼짐 — 앱을 켜 주세요. 처음이면 voicebox.sh 에서 받아 설치하고, 내 목소리를 몇 문장 녹음해 프로필을 만들어요.'}<br>edge-tts ${ENG.edge.ok ? '있음' : '없음'}</p>`;
}
const opts = (list, cur) => list.map(([v, l]) => `<option value="${e_(v)}" ${v === cur ? 'selected' : ''}>${e_(l)}</option>`).join('');

function paint(box) {
  const ep = box.dataset.fnv, X = of(ep), d = X.d;
  if (!d) { box.innerHTML = `<h4>🎙 대본 → 내 목소리</h4><p class="small">${X.err ? e_(X.err) : '불러오는 중…'}</p>${X.err ? '<div><button type="button" class="btn" data-fnv-reload>다시 불러오기</button></div>' : ''}`; return; }
  const f = X.form, J = d.job, run = J.running, lock = run ? 'disabled' : '';
  const radio = (v, l) => `<label><input type="radio" name="fnvEng-${e_(ep)}" data-fnv-f="engine" value="${v}" ${f.engine === v ? 'checked' : ''} ${lock}>${l}</label>`;
  const edgeList = (ENG?.edge.voices || [f.edgeVoice]).map(v => [v, v]), profs = (ENG?.voicebox.profiles || []).map(p => [p.id, p.name]);
  if (f.profile && !profs.some(p => p[0] === f.profile)) profs.push([f.profile, f.profileName || f.profile]);
  if (!f.profile && profs.length) { f.profile = profs[0][0]; f.profileName = profs[0][1]; }   // 처음엔 첫 프로필
  const voiceSel = f.engine === 'voicebox' ? `<label>프로필 <select class="pl-input" style="width:auto" data-fnv-f="profile" ${lock}><option value="">고르기</option>${opts(profs, f.profile)}</select></label>`
    : f.engine === 'edge' ? `<label>목소리 <select class="pl-input" style="width:auto" data-fnv-f="edgeVoice" ${lock}>${opts(edgeList, f.edgeVoice)}</select></label>`
    : `<label>목소리 <select class="pl-input" style="width:auto" data-fnv-f="sayVoice" ${lock}>${opts((ENG?.say.voices || [f.sayVoice]).map(v => [v, v]), f.sayVoice)}</select></label>`;
  const chk = (k, l) => `<label><input type="checkbox" data-fnv-kind="${k}" ${f.kinds[k] ? 'checked' : ''} ${lock}>${l}</label>`;
  const missing = d.lines.filter(l => !l.ok).length, dirty = d.lines.some(l => l.f) && isDirty(X);
  const canPut = !run && !X.busy && !dirty && d.ready && d.lines.length && !missing;
  const lines = d.lines.map(l => `<div class="fnv-line"><span>${mmss(l.s)}</span><span class="small">${KIND[l.kind] || ''}</span><span>${e_(l.text)}</span>
    <div class="fnv-au">${l.f ? `<audio controls preload="none" src="${e_(`${base()}/file?ep=${encodeURIComponent(ep)}&path=${encodeURIComponent(l.f)}&t=${l.dur}-${X.rev}`)}"></audio>` : '<span class="small">아직 안 만들었어요</span>'}
    ${l.f && f.engine === 'voicebox' && l.kind !== 'sp' ? `<button type="button" class="pl-link" data-fnv-redo="${e_(l.k)}" ${lock}>다시</button>` : ''}
    ${l.f && !l.ok ? '<span class="fnv-warn">글이나 설정이 바뀌었어요</span>' : ''}${l.long ? `<span class="fnv-warn">자막보다 ${(l.dur - (l.e - l.s)).toFixed(1)}초 길어요</span>` : ''}</div></div>`).join('');
  const open = !!box.querySelector('details')?.open;
  const playing = [...box.querySelectorAll('audio')], scroll = box.querySelector('.fnv-list')?.scrollTop || 0;
  box.innerHTML = `<h4>🎙 대본 → 내 목소리</h4>${engineLine()}
    <div class="fnv-row" role="radiogroup" aria-label="목소리 엔진">${radio('voicebox', 'Voicebox 내 목소리')}${radio('edge', 'edge-tts 무료 목소리')}${radio('say', '맥 기본 목소리')}</div>
    <div class="fnv-row">${voiceSel}
      ${f.engine === 'voicebox' ? `<label>시드 <input class="pl-input" type="number" min="0" style="width:110px" data-fnv-f="seed" value="${e_(f.seed)}" ${lock}><span class="small">고정하면 톤이 일정해요</span></label>` : ''}</div>
    ${f.engine === 'voicebox' ? `<label style="display:grid">말투 지시<input class="pl-input" maxlength="200" data-fnv-f="instruct" value="${e_(f.instruct)}" ${lock}></label>` : ''}
    <div class="fnv-row"><span class="small">읽을 줄</span>${chk('ai', 'AI 해설')}${chk('my', '내 자막')}${chk('sp', '영상 원문 번역 (다른 목소리로)')}
      ${f.kinds.sp ? `<select class="pl-input" style="width:auto" data-fnv-f="spVoice" aria-label="원문 번역 목소리" ${lock}>${opts(edgeList, f.spVoice)}</select>` : ''}</div>
    <div class="fnv-row"><button type="button" class="btn primary" data-fnv-make ${run || !d.ready ? 'disabled' : ''}>목소리 만들기</button>
      <span class="small" role="status" data-fnv-prog>${run ? `${J.done} / ${J.total}` : d.lines.length ? `${d.lines.length - missing} / ${d.lines.length}줄 준비됨` : d.ready ? '읽을 줄이 없어요' : '자막을 먼저 넣어 주세요'}</span></div>
    ${J.error ? `<p class="pl-error">${e_(J.error)}</p>` : ''}${dirty ? '<p class="fnv-warn">바꾼 설정은 "목소리 만들기"를 눌러야 적용돼요.</p>' : ''}
    ${lines ? `<div class="fnv-list">${lines}</div>` : ''}
    ${d.humanized.length ? `<details><summary>AI 티 뺀 줄 ${d.humanized.length}개</summary><ul>${d.humanized.map(h => `<li>${e_(String(h.before).replace(/\[\[|\]\]/g, '').replace(/\\n|\n/g, ' '))} → <b>${e_(String(h.after).replace(/\[\[|\]\]/g, '').replace(/\\n|\n/g, ' '))}</b></li>`).join('')}</ul></details>` : ''}
    <p class="small">AI 티 빼기는 거들 뿐이에요. 자막 편집기에서 한 줄씩 직접 다듬고, 다듬은 뒤 '목소리 만들기'를 다시 누르면 바뀐 줄만 새로 만들어요.</p>
    <div class="fnv-row"><label>원래 소리 크기 <input type="range" min="0" max="100" step="5" value="${Math.round(f.duck * 100)}" data-fnv-duck><span data-fnv-duckv>${Math.round(f.duck * 100)}%</span></label>
      <button type="button" class="btn" data-fnv-put ${canPut ? '' : 'disabled'}>${d.on ? '다시 영상에 넣기' : '영상에 넣기'}</button>
      ${d.on ? `<button type="button" class="btn" data-fnv-off ${run || X.busy ? 'disabled' : ''}>목소리 빼기</button><span class="small">지금 영상에 목소리가 들어가 있어요</span>` : ''}</div>`;
  if (open) { const x = box.querySelector('details'); if (x) x.open = true; }
  for (const a of box.querySelectorAll('audio')) { const old = playing.find(o => !o.paused && o.getAttribute('src') === a.getAttribute('src')); if (old) { a.replaceWith(old); old.play().catch(() => {}); } }   // 듣던 소리는 끊지 않아요
  const list = box.querySelector('.fnv-list'); if (list) list.scrollTop = scroll;
  box.dataset.busy = String(!!X.busy);
}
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
async function loadEngines() {
  if (engLoading || (ENG && Date.now() - engAt < 15000)) return;
  engLoading = true;
  try { ENG = await api('/vo/status'); engAt = Date.now(); boxes().forEach(paint); } catch (_) {}
  engLoading = false;
}
function hydrate() {
  const list = boxes(); if (!list.length) return;
  loadEngines();
  for (const box of list) {
    const ep = box.dataset.fnv, X = of(ep);
    if (!box.childElementCount) { paint(box); load(ep); }
    else if (box.dataset.busy !== String(!!X.busy)) paint(box);
  }
}

document.addEventListener('input', e => {
  const box = e.target.closest && e.target.closest('.fnv[data-fnv]'); if (!box) return;
  const X = of(box.dataset.fnv), t = e.target; if (!X.form) return;
  if (t.dataset.fnvDuck !== undefined) { X.form.duck = +t.value / 100; box.querySelector('[data-fnv-duckv]').textContent = t.value + '%'; }
  else if (t.dataset.fnvF === 'seed' || t.dataset.fnvF === 'instruct') X.form[t.dataset.fnvF] = t.value;
});
document.addEventListener('change', e => {
  const box = e.target.closest && e.target.closest('.fnv[data-fnv]'); if (!box) return;
  const X = of(box.dataset.fnv), t = e.target, k = t.dataset.fnvF; if (!X.form) return;
  if (t.dataset.fnvKind) X.form.kinds[t.dataset.fnvKind] = t.checked;
  else if (k) { X.form[k] = t.value; if (k === 'profile') X.form.profileName = t.value ? t.options[t.selectedIndex].text : ''; }
  else return;
  paint(box);
});
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('.fnv[data-fnv] button'); if (!b) return;
  const box = b.closest('.fnv'), ep = box.dataset.fnv, X = of(ep);
  if (b.hasAttribute('data-fnv-reload')) { X.err = ''; paint(box); load(ep); return; }
  if (!X.d || !X.form) return;
  b.disabled = true;
  try {
    if (b.hasAttribute('data-fnv-make') || b.dataset.fnvRedo) {
      const redo = b.dataset.fnvRedo;
      const r = await api('/vo/make', { ep, ...payload(X.form), ...(redo ? { only: [redo], reseed: true } : {}) });
      X.d.job = { running: true, done: 0, total: r.total, error: '', cur: '' }; X.fresh = true;
      await load(ep);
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

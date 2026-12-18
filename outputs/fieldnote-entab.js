/* FIELDNOTE - 사이드바 "YouTube - English" 탭 (route: ytEnglish).
   영어 채널(TAPE STUDY)에 올릴 영어판 모아 보기. 작업판에서 만든 영상마다 한국어 최종본 옆에
   실행기가 만든 영어판(영어판/AI최종_EN.mp4 · 업로드_EN.txt, 실행기 api 123 aien 단계)을 같은 순서로 보여 줘요.
   여기서: 영어판 보기 · 내려받기 · 영어 제목·설명 복사 · 영어판 만들기/다시 만들기.
   Loaded before the inline app script; globals (esc, toast, head, runnerFetch, RUNNER, ytChName) are read at call time. */
(function () {
if (window.__ytEnTab) return; window.__ytEnTab = 1;
const NEED = 123;
const EN_MP4 = '영어판/AI최종_EN.mp4', EN_TXT = '영어판/업로드_EN.txt';
const css = `.ent{display:grid;gap:16px}
.ent-ch{display:flex;gap:14px;align-items:center;flex-wrap:wrap;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 18px}
.ent-ch b{font-size:18px;letter-spacing:.5px}.ent-ch .sp{flex:1}
.ent-badge{font-size:12px;font-weight:800;padding:3px 9px;border-radius:99px;background:#4f8cff;color:#fff}
.ent-sum{color:var(--muted);font-size:13px}
.ent-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.ent-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px;display:grid;gap:10px;align-content:start}
.ent-card.done{border-color:#4f8cff}
.ent-card h3{margin:0;font-size:15px;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.ent-meta{font-size:12px;color:var(--muted);display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.ent-st{font-size:12px;border:1px solid var(--line);border-radius:99px;padding:1px 8px;white-space:nowrap}
.ent-st.ok{color:var(--green);border-color:#2f6b52}.ent-st.run{color:var(--orange);border-color:#6b5230}.ent-st.bad{color:var(--red);border-color:#6b3237}
.ent-vids{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.ent-vids figure{margin:0;display:grid;gap:4px}.ent-vids figcaption{font-size:12px;color:var(--muted);text-align:center}
.ent-vids video,.ent-ph{width:100%;aspect-ratio:9/16;background:#0b0d10;border-radius:8px;border:1px solid var(--line);object-fit:contain}
.ent-ph{display:grid;place-items:center;color:var(--muted);font-size:12px;text-align:center;padding:8px;box-sizing:border-box}
.ent-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.ent-btn{font:inherit;font-size:13px;font-weight:700;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:7px 11px;cursor:pointer;text-decoration:none}
.ent-btn:hover{border-color:#4f8cff}.ent-btn.pri{background:#4f8cff;border-color:#4f8cff;color:#fff}.ent-btn:disabled{opacity:.45;cursor:default}
.ent-up{font:inherit;font-size:13px;color:var(--text);background:#0f1217;border:1px solid var(--line);border-radius:8px;padding:8px 10px;width:100%;box-sizing:border-box;min-height:110px;resize:vertical}
.ent-err{color:var(--red);font-size:13px;margin:0}
.ent-empty{color:var(--muted);font-size:14px;background:var(--panel);border:1px dashed var(--line);border-radius:12px;padding:18px}`;
if (!document.getElementById('entCss')) { const s = document.createElement('style'); s.id = 'entCss'; s.textContent = css; document.head.appendChild(s); }

const S = { eps: null, api: null, online: null, err: '', txt: {}, timer: 0, busy: {} };
const stOf = (e, id) => (e.steps || []).find(x => x.id === id) || { status: 'todo', outputs: [] };
const outOf = (e, id, p) => (stOf(e, id).outputs || []).find(o => o.path === p && o.exists);
const fileUrl = (e, o, dl) => `${RUNNER}/file?ep=${encodeURIComponent(e.ep)}&path=${encodeURIComponent(o.path)}${dl ? '&dl=1' : '&t=' + (o.mtime || '')}`;

async function load() {
  try { const h = await runnerFetch('/health'); S.api = Number.isInteger(h.api) ? h.api : 0; const d = await runnerFetch('/status'); S.eps = d.episodes || []; S.online = true; S.err = ''; }
  catch (_) { S.online = false; S.eps = S.eps || []; }
  for (const e of S.eps) { const o = outOf(e, 'aien', EN_TXT); const k = e.ep + '|' + (o ? o.mtime : ''); if (o && !S.txt[k]) { S.txt[k] = '…'; fetch(fileUrl(e, o)).then(r => r.ok ? r.text() : '').then(t => { S.txt[k] = t; paint(); }).catch(() => { S.txt[k] = ''; }); } }
}
function schedule() {
  clearTimeout(S.timer);
  if (!document.getElementById('entRoot')) return;
  const busy = (S.eps || []).some(e => e.running);
  S.timer = setTimeout(async () => { if (!document.getElementById('entRoot')) return; await load(); paint(); schedule(); }, busy ? 3000 : 12000);
}

function card(e) {
  const ko = outOf(e, 'aibrand', '편집/AI최종.mp4'), en = outOf(e, 'aien', EN_MP4), et = outOf(e, 'aien', EN_TXT);
  const s = stOf(e, 'aien'), run = e.running === 'aien', other = e.running && e.running !== 'aien';
  const ch = e.channel && typeof ytChName === 'function' ? ytChName(e.channel) : '';
  const badge = run ? '<span class="ent-st run">영어판 만드는 중…</span>' : en ? '<span class="ent-st ok">✓ 영어판 완성</span>' : s.status === 'failed' ? '<span class="ent-st bad">영어판 실패</span>' : ko ? '<span class="ent-st">영어판 아직</span>' : '<span class="ent-st">한국어판 만드는 중</span>';
  const v = (o, lab) => o ? `<figure><video controls playsinline preload="metadata" src="${fileUrl(e, o)}"></video><figcaption>${lab}</figcaption></figure>` : '';
  const ph = (t, lab) => `<figure><div class="ent-ph">${t}</div><figcaption>${lab}</figcaption></figure>`;
  const vids = `<div class="ent-vids">${v(ko, '🇰🇷 한국어판') || ph('작업판에서 인트로·아웃트로까지 만들면 여기 떠요', '🇰🇷 한국어판')}${v(en, '🇺🇸 영어판') || ph(run ? '만드는 중… (3~5분)' : ko ? '아래 "영어판 만들기"를 누르세요' : '한국어판이 끝나면 자동으로 만들어져요', '🇺🇸 영어판')}</div>`;
  const k = e.ep + '|' + (et ? et.mtime : ''), up = et ? S.txt[k] : '';
  const can = S.api >= NEED && ko && !e.running && !S.busy[e.ep];
  const btn = run ? '' : `<button type="button" class="ent-btn ${en ? '' : 'pri'}" data-ent-make="${esc(e.ep)}" ${can ? '' : 'disabled'} title="${!ko ? '한국어 최종본(인트로·아웃트로)이 먼저 있어야 해요' : other ? '다른 단계가 돌고 있어요' : ''}">${en ? '영어판 다시 만들기' : '영어판 만들기'}</button>`;
  return `<article class="ent-card ${en ? 'done' : ''}">
    <h3>${esc(e.title || e.ep)}</h3>
    <div class="ent-meta">${badge}${ch ? `<span>${esc(ch)}</span>` : ''}${e.format ? `<span>· ${esc(e.format)}</span>` : ''}</div>
    ${vids}
    ${s.status === 'failed' && s.error ? `<p class="ent-err">${esc(s.error)}</p>` : ''}
    <div class="ent-row">${btn}${en ? `<a class="ent-btn" href="${fileUrl(e, en, true)}">⬇ 영어판 영상</a>` : ''}${et ? `<a class="ent-btn" href="${fileUrl(e, et, true)}">⬇ 제목·설명</a>` : ''}</div>
    ${et ? `<label class="ent-meta" style="display:grid;gap:4px">영어 제목 · 설명 · 태그 (YouTube Studio 에 붙여 넣기)<textarea class="ent-up" readonly data-ent-up="${esc(e.ep)}">${esc(up || '')}</textarea></label><div class="ent-row"><button type="button" class="ent-btn" data-ent-copy="${esc(e.ep)}">복사</button></div>` : ''}
  </article>`;
}
function html() {
  const eps = S.eps;
  let body;
  if (eps === null) body = '<p class="ent-empty">맥 실행기에서 영상 목록을 불러오는 중…</p>';
  else if (S.online === false) body = '<p class="ent-empty">맥 실행기가 꺼져 있어요. 맥에서 실행기를 켜면 영상마다 한국어판·영어판이 여기 떠요.</p>';
  else if (!eps.length) body = '<p class="ent-empty">아직 만든 영상이 없어요. 유튜브 작업판에서 영상을 만들면 여기 같은 순서로 떠요.</p>';
  else body = (S.api < NEED ? '<p class="ent-empty">맥 실행기를 업데이트해야 영어판을 만들 수 있어요. 사이트의 "실행기 업데이트" 버튼을 눌러 주세요.</p>' : '') + `<div class="ent-grid">${eps.map(card).join('')}</div>`;
  const n = (eps || []).filter(e => outOf(e, 'aien', EN_MP4)).length;
  return `<div class="ent">
    <div class="ent-ch"><span class="ent-badge">EN</span><div><b>TAPE STUDY</b><div class="ent-sum">@tapestudyfilm · 영어 채널 · 한국어 채널과 같은 영상, 화면 글자만 영어</div></div><span class="sp"></span>
      <span class="ent-sum">${eps && eps.length ? `영상 ${eps.length}개 · 영어판 ${n}개 완성` : ''}</span>
      <a class="ent-btn" href="https://studio.youtube.com/" target="_blank" rel="noopener">YouTube Studio ↗</a></div>
    <p class="ent-sum" style="margin:0">작업판에서 한국어 영상을 인트로·아웃트로까지 만들면, 실행기가 바로 이어서 같은 영상의 영어판을 만들어요. 여기서 보고 내려받아 영어 채널에 올리세요.</p>
    ${body}</div>`;
}
function paint() {
  const r = document.getElementById('entRoot'); if (!r) return;
  const playing = [...r.querySelectorAll('video')].some(v => !v.paused);   // 보는 중이면 다시 그리지 않아요
  if (playing) return;
  r.innerHTML = html();
}
window.ytEnglishPage = function () {
  setTimeout(() => { if (document.getElementById('entRoot')) load().then(() => { paint(); schedule(); }); }, 0);
  return head('YouTube - English', '영어 채널에 올릴 영어판을 영상마다 모아 봐요.', false) + `<div id="entRoot">${html()}</div>`;
};
document.addEventListener('click', async ev => {
  const mk = ev.target.closest && ev.target.closest('#entRoot [data-ent-make]');
  if (mk && !mk.disabled) {
    const ep = mk.dataset.entMake; S.busy[ep] = true; paint();
    try { await runnerFetch('/run', { ep, steps: ['aien'] }); toast('영어판을 만들어요 (3~5분). 이 화면에서 기다리면 끝나는 대로 떠요.'); }
    catch (e) { toast('영어판을 시작하지 못했어요: ' + e.message); }
    S.busy[ep] = false; await load(); paint(); schedule(); return;
  }
  const cp = ev.target.closest && ev.target.closest('#entRoot [data-ent-copy]');
  if (cp) { const ta = [...document.querySelectorAll('#entRoot [data-ent-up]')].find(t => t.dataset.entUp === cp.dataset.entCopy); if (!ta) return;
    try { await navigator.clipboard.writeText(ta.value); toast('복사했어요. YouTube Studio 에 붙여 넣으세요.'); } catch (_) { ta.select(); toast('⌘C 로 복사하세요.'); } }
});
})();

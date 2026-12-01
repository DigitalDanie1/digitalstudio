/* FIELDNOTE - 유튜브 쇼츠 미리보기 (drop-in). 마무리 단계(썸네일 · 인트로·아웃트로 · 다운로드 칸)의 내려받기 줄 옆에
   "📱 쇼츠에서 미리보기" 버튼을 붙이고, 누르면 올렸을 때 어떻게 보이는지 바로 보여 줘요.
   ① 썸네일: 홈 쇼츠 선반(위아래가 잘린 카드) · 채널 Shorts 탭(3칸) · 원본 크기  ② 재생 화면: 폰 위 쇼츠 플레이어 + 앱 UI가 가리는 자리.
   데이터는 실행기(runnerData · RUNNER, fieldnote-runner.js)에서 읽기만 해요. pipeline.js 는 건드리지 않아요 (#plRoot 를 지켜보다 버튼을 넣음). */
(function () {
  'use strict';
  const FINAL = ['편집/AI최종.mp4', '편집/AI완성.mp4', '편집/AI스타일본.mp4'], THUMB = '편집/AI썸네일.jpg';
  const SP = { ep: '', tab: 'thumb', guide: false, muted: true };
  const h = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const data = () => { try { return runnerData; } catch (_) { return null; } };   // fieldnote-runner.js 의 전역 let
  const base = () => { try { return RUNNER; } catch (_) { return 'http://127.0.0.1:4777'; } };
  const epOf = id => ((data() && data().episodes) || []).find(e => e.ep === id) || null;
  const outOf = (ep, p) => { for (const s of ep.steps || []) { const o = (s.outputs || []).find(o => o.path === p && o.exists); if (o) return o; } return null; };
  const fileUrl = (ep, o) => `${base()}/file?ep=${encodeURIComponent(ep.ep)}&path=${encodeURIComponent(o.path)}&t=${o.mtime || ''}`;
  const store = { get(k) { try { return JSON.parse(localStorage.getItem('fnShortsPv') || '{}')[k]; } catch (_) { return undefined; } },
    set(k, v) { try { const o = JSON.parse(localStorage.getItem('fnShortsPv') || '{}'); o[k] = v; localStorage.setItem('fnShortsPv', JSON.stringify(o)); } catch (_) {} } };
  const titleOf = ep => (store.get('t:' + ep.ep) || ep.title || '').trim();

  // ---------- 아이콘 (단순한 선 그림) ----------
  const I = {
    like: '<path d="M7 10v10H4V10h3Zm2 10V10l4-7c1.4 0 2.3 1.2 2 2.6L14.3 9H19c1.2 0 2.1 1.1 1.9 2.3l-1.3 7.2A2 2 0 0 1 17.6 20H9Z"/>',
    dis: '<path d="M7 14V4H4v10h3Zm2-10v10l4 7c1.4 0 2.3-1.2 2-2.6L14.3 15H19c1.2 0 2.1-1.1 1.9-2.3l-1.3-7.2A2 2 0 0 0 17.6 4H9Z"/>',
    cmt: '<path d="M4 5h16v11H9l-5 4V5Z"/>',
    share: '<path d="M14 5l7 7-7 7v-4c-5 0-8 1.5-10 5 .7-6 3.5-10 10-11V5Z"/>',
    remix: '<path d="M4 12a8 8 0 0 1 13.7-5.6M20 12a8 8 0 0 1-13.7 5.6M17 3v4h-4M7 21v-4h4"/>',
    home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4v-9Z"/>', shorts: '<path d="M15 3 7 7.5a3 3 0 0 0 0 5.2l1 .6-1 .6a3 3 0 0 0 0 5.2L9 21l8-4.5a3 3 0 0 0 0-5.2l-1-.6 1-.6a3 3 0 0 0 0-5.2L15 3Z"/><path d="m10.5 9.5 4 2.5-4 2.5v-5Z" fill="#000" stroke="none"/>',
    plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>', subs: '<path d="M4 7h16v12H4zM7 4h10"/><path d="m10 10 5 3-5 3v-6Z"/>', search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  };
  const ic = (k, fill) => `<svg viewBox="0 0 24 24" aria-hidden="true" class="sp-ic" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${fill ? 0 : 1.8}" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;

  // ---------- ① 썸네일 ----------
  function thumbTab(ep) {
    const th = outOf(ep, THUMB), L = ep.brandLook || {}, title = titleOf(ep) || '제목을 적어 보세요';
    if (!th) return '<p class="small">썸네일을 아직 안 만들었어요. 썸네일 칸에서 만들면 여기서 쇼츠 목록에 어떻게 보이는지 바로 봐요.</p>';
    const me = fileUrl(ep, th), others = ((data() && data().episodes) || []).filter(e => e.ep !== ep.ep).map(e => ({ e, o: outOf(e, THUMB) })).filter(x => x.o).slice(0, 5);
    const ghost = (k, img, t) => `<figure class="sp-card${k ? '' : ' me'}"><div class="sp-cimg">${img ? `<img src="${h(img)}" alt="">` : '<span class="sp-ph">다른 쇼츠</span>'}</div><figcaption><b>${h(t)}</b><span>조회수 ${k ? (k * 3.7).toFixed(1) + '만회' : '0회'}</span></figcaption></figure>`;
    const n = i => others[i] ? fileUrl(others[i].e, others[i].o) : '';
    const shelf = `<div class="sp-shelf"><div class="sp-shh">${ic('shorts', true)}<b>Shorts</b></div><div class="sp-row">${ghost(0, me, title)}${ghost(1, n(0), others[0] ? others[0].e.title : '다른 채널 쇼츠')}</div></div>`;
    const cell = (img, v, mine) => `<div class="sp-gc${mine ? ' me' : ''}">${img ? `<img src="${h(img)}" alt="">` : '<span class="sp-ph">다른 쇼츠</span>'}<span class="sp-v">▶ ${h(v)}</span></div>`;
    const grid = `<div class="sp-chan"><div class="sp-chh">${L.logo ? `<img class="sp-av" alt="" src="${base()}/brand?ep=${encodeURIComponent(ep.ep)}&k=logo">` : '<span class="sp-av"></span>'}<div><b>${h(L.name || '내 채널')}</b><span>${h(L.handle || '')}</span></div></div>
      <div class="sp-tabs"><span>홈</span><span>동영상</span><span class="on">Shorts</span><span>게시물</span></div><div class="sp-grid">${cell(me, '0', true)}${[0, 1, 2, 3, 4].map(i => cell(n(i), ['1.2만', '8.4천', '3.1만', '920', '2.6만'][i])).join('')}</div></div>`;
    return `<p class="small">내 썸네일(노란 테두리)이 옆 쇼츠들 사이에서 눈에 띄는지 보세요. 홈 선반은 위아래가 잘리고, 글자는 폰에서 이 정도 크기로 보여요.</p>
      <div class="sp-th3"><section><h4>홈 피드 · Shorts 선반</h4>${shelf}</section><section><h4>채널 · Shorts 탭</h4>${grid}</section>
      <section><h4>원본 (세로 1080×1920)</h4><div class="sp-full"><img src="${h(me)}" alt="썸네일 원본"><i class="sp-cut t"></i><i class="sp-cut b"></i></div><p class="small">점선 밖은 홈 선반에서 잘려요.</p></section></div>`;
  }

  // ---------- ② 재생 화면 ----------
  function playTab(ep) {
    const v = FINAL.map(p => outOf(ep, p)).find(Boolean), L = ep.brandLook || {}, title = titleOf(ep) || '제목을 적어 보세요', th = outOf(ep, THUMB);
    if (!v) return '<p class="small">아직 완성 영상이 없어요. 스타일 입히기부터 하면 여기서 쇼츠 화면으로 바로 봐요.</p>';
    const which = v.path.replace('편집/AI', '').replace('.mp4', '');
    return `<div class="sp-play"><div class="sp-phone"><div class="sp-scr">
        <video id="spVid" src="${h(fileUrl(ep, v))}" ${th ? `poster="${h(fileUrl(ep, th))}"` : ''} playsinline loop autoplay ${SP.muted ? 'muted' : ''} preload="auto"></video>
        <div class="sp-top">${ic('search')}<span class="sp-dots">⋮</span></div>
        <div class="sp-rail"><span>${ic('like', true)}<i>좋아요</i></span><span>${ic('dis', true)}<i>싫어요</i></span><span>${ic('cmt', true)}<i>0</i></span><span>${ic('share', true)}<i>공유</i></span><span>${ic('remix')}<i>리믹스</i></span>
          ${L.logo ? `<img class="sp-disc" alt="" src="${base()}/brand?ep=${encodeURIComponent(ep.ep)}&k=logo">` : '<span class="sp-disc"></span>'}</div>
        <div class="sp-btm"><div class="sp-who">${L.logo ? `<img class="sp-av" alt="" src="${base()}/brand?ep=${encodeURIComponent(ep.ep)}&k=logo">` : '<span class="sp-av"></span>'}<b>${h(L.handle || '@내채널')}</b><span class="sp-sub">구독</span></div>
          <p class="sp-ttl">${h(title)}</p></div>
        <div class="sp-prog"><i id="spProg"></i></div>
        ${SP.guide ? '<div class="sp-g sp-g-r" title="오른쪽 버튼들이 가리는 자리"></div><div class="sp-g sp-g-b" title="채널·제목이 가리는 자리"></div><div class="sp-g sp-g-t" title="위 검색줄이 가리는 자리"></div>' : ''}
      </div><nav class="sp-nav"><span>${ic('home', true)}<i>홈</i></span><span>${ic('shorts', true)}<i>Shorts</i></span><span class="sp-plus">${ic('plus')}</span><span>${ic('subs')}<i>구독</i></span><span><span class="sp-av s"></span><i>나</i></span></nav></div>
      <div class="sp-side"><p class="small">실제 폰 쇼츠 화면 크기예요. 영상: <b>${h(which)}</b></p>
        <label class="sp-chk"><input type="checkbox" data-sp="guide" ${SP.guide ? 'checked' : ''}> 앱 화면이 가리는 자리 보기 <span class="small">(빨강 = 자막·제목을 두면 가려져요)</span></label>
        <button type="button" class="btn" data-sp="sound">${SP.muted ? '🔊 소리 켜기' : '🔇 소리 끄기'}</button>
        <button type="button" class="btn" data-sp="restart">⏮ 처음부터</button>
        <p class="small">첫 1초에 눈이 멈추는지, 위 제목·아래 자막이 버튼에 안 가리는지 확인하세요.</p></div></div>`;
  }

  // ---------- 창 ----------
  function paint() {
    const box = document.getElementById('spBox'), ep = epOf(SP.ep); if (!box) return;
    if (!ep) { box.querySelector('.sp-body').innerHTML = '<p class="small">실행기에서 이 에피소드를 못 찾았어요. 실행기가 켜져 있는지 확인하세요.</p>'; return; }
    box.querySelector('.sp-ti').value = titleOf(ep);
    box.querySelectorAll('[data-sp-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.spTab === SP.tab)));
    box.querySelector('.sp-body').innerHTML = SP.tab === 'thumb' ? thumbTab(ep) : playTab(ep);
    const vid = document.getElementById('spVid'), pg = document.getElementById('spProg');
    if (vid && pg) vid.addEventListener('timeupdate', () => { pg.style.width = (vid.duration ? vid.currentTime / vid.duration * 100 : 0) + '%'; });
  }
  function open(epId) {
    SP.ep = epId; SP.tab = 'thumb';
    let box = document.getElementById('spBox');
    if (!box) {
      box = document.createElement('div'); box.id = 'spBox'; box.className = 'sp-ov'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '유튜브 쇼츠 미리보기');
      box.innerHTML = `<div class="sp-pan"><div class="sp-hd"><b>📱 유튜브 쇼츠에서 이렇게 보여요</b><button type="button" class="sp-x" data-sp="close" aria-label="닫기">✕</button></div>
        <div class="sp-bar"><div role="tablist" class="sp-tb"><button type="button" role="tab" data-sp-tab="thumb">① 썸네일 (목록에서)</button><button type="button" role="tab" data-sp-tab="play">② 재생 화면</button></div>
        <label class="sp-tl">올릴 제목 <input class="pl-input sp-ti" maxlength="100" placeholder="유튜브에 올릴 제목"></label></div><div class="sp-body"></div></div>`;
      document.body.appendChild(box);
      box.addEventListener('click', e => {
        if (e.target === box) return close();
        const t = e.target.closest('[data-sp],[data-sp-tab]'); if (!t) return;
        if (t.dataset.spTab) { SP.tab = t.dataset.spTab; paint(); return; }
        const a = t.dataset.sp, v = document.getElementById('spVid');
        if (a === 'close') close();
        else if (a === 'sound') { SP.muted = !SP.muted; if (v) { v.muted = SP.muted; if (!SP.muted) v.play().catch(() => {}); } t.textContent = SP.muted ? '🔊 소리 켜기' : '🔇 소리 끄기'; }
        else if (a === 'restart' && v) { v.currentTime = 0; v.play().catch(() => {}); }
      });
      box.addEventListener('change', e => { if (e.target.dataset.sp === 'guide') { SP.guide = e.target.checked; const v = document.getElementById('spVid'), t0 = v ? v.currentTime : 0; paint(); const v2 = document.getElementById('spVid'); if (v2) v2.currentTime = t0; } });
      box.addEventListener('input', e => { if (e.target.classList.contains('sp-ti')) { store.set('t:' + SP.ep, e.target.value); box.querySelectorAll('.sp-ttl,.sp-card.me b').forEach(el => { el.textContent = e.target.value || '제목을 적어 보세요'; }); } });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('spBox')?.classList.contains('on')) close(); });
    }
    box.classList.add('on'); document.documentElement.style.overflow = 'hidden'; paint();
    setTimeout(() => box.querySelector('[data-sp-tab="thumb"]').focus(), 0);
  }
  function close() { const box = document.getElementById('spBox'); if (!box) return; box.classList.remove('on'); box.querySelector('.sp-body').innerHTML = ''; document.documentElement.style.overflow = ''; }

  // ---------- 마무리 칸에 버튼 붙이기 ----------
  function inject() {
    const root = document.getElementById('plRoot'); if (!root) return;
    for (const p of root.querySelectorAll('.pl-files')) {
      if (p.nextElementSibling && p.nextElementSibling.classList.contains('sp-open')) continue;
      let epId = '';
      for (const a of p.querySelectorAll('a[href*="/file?"]')) { try { const u = new URL(a.href), path = u.searchParams.get('path') || ''; if (path === THUMB || FINAL.includes(path)) { epId = u.searchParams.get('ep') || ''; break; } } catch (_) {} }
      if (!epId) continue;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn primary sp-open'; b.dataset.spEp = epId; b.textContent = '📱 유튜브 쇼츠에서 미리보기 (썸네일 · 재생 화면)';
      p.insertAdjacentElement('afterend', b);
    }
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.sp-open'); if (b) { e.preventDefault(); open(b.dataset.spEp); } });
  let q = 0; new MutationObserver(() => { if (!q) q = setTimeout(() => { q = 0; inject(); }, 60); }).observe(document.documentElement, { childList: true, subtree: true });

  const css = document.createElement('style');
  css.textContent = `
.sp-open{display:block;margin:6px 0 10px;min-height:44px}
.sp-ov{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.72);display:none;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 16px}
.sp-ov.on{display:flex}
.sp-pan{width:min(1100px,100%);background:var(--panel,#16191e);border:1px solid var(--line,#2a2f36);border-radius:16px;padding:16px 18px 20px;color:var(--text,#e8eaed)}
.sp-hd{display:flex;justify-content:space-between;align-items:center;gap:12px}.sp-hd b{font-size:18px}
.sp-x{min-width:44px;min-height:44px;border:0;border-radius:10px;background:none;color:inherit;font-size:20px;cursor:pointer}
.sp-x:focus-visible,.sp-tb button:focus-visible{outline:3px solid var(--pc,#ff6b6b);outline-offset:2px}
.sp-bar{display:flex;gap:12px;align-items:end;justify-content:space-between;flex-wrap:wrap;margin:10px 0 14px}
.sp-tb{display:flex;gap:6px;flex-wrap:wrap}.sp-tb button{min-height:44px;padding:0 16px;border-radius:99px;border:2px solid var(--line,#2a2f36);background:none;color:inherit;font-size:15px;cursor:pointer}
.sp-tb button[aria-selected="true"]{border-color:var(--pc,#ff6b6b);background:color-mix(in srgb,var(--pc,#ff6b6b) 14%,transparent)}
.sp-tl{display:grid;gap:4px;font-size:13px;color:var(--muted,#9aa0a6);flex:1;min-width:240px;max-width:480px}
.sp-body h4{margin:0 0 8px;font-size:14px}.sp-body img{display:block}
.sp-th3{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,.75fr);gap:18px;align-items:start;margin-top:10px}
.sp-shelf,.sp-chan{background:#0f0f0f;border-radius:14px;padding:12px;color:#f1f1f1;font-family:Roboto,'Apple SD Gothic Neo',sans-serif}
.sp-shh{display:flex;align-items:center;gap:6px;margin-bottom:10px;font-size:16px}.sp-shh .sp-ic{width:22px;height:22px;color:#f00}
.sp-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.sp-card{margin:0}.sp-cimg{aspect-ratio:1080/1680;border-radius:8px;overflow:hidden;background:#272727;display:grid;place-items:center}
.sp-cimg img{width:100%;height:100%;object-fit:cover}
.sp-card.me .sp-cimg{box-shadow:0 0 0 3px #FFD600}
.sp-card figcaption{display:grid;gap:2px;margin-top:6px}.sp-card b{font-size:13px;font-weight:500;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sp-card span{font-size:11px;color:#aaa}
.sp-ph{font-size:11px;color:#777}
.sp-chh{display:flex;gap:10px;align-items:center}.sp-chh div{display:grid}.sp-chh b{font-size:15px}.sp-chh span{font-size:11px;color:#aaa}
.sp-av{width:34px;height:34px;border-radius:50%;background:#555;object-fit:cover;flex:none;display:inline-block}.sp-av.s{width:22px;height:22px}
.sp-tabs{display:flex;gap:16px;font-size:13px;color:#aaa;margin:12px 0 8px;border-bottom:1px solid #303030}.sp-tabs span{padding:6px 0}.sp-tabs .on{color:#fff;border-bottom:2px solid #fff}
.sp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}
.sp-gc{position:relative;aspect-ratio:9/16;background:#272727;display:grid;place-items:center;overflow:hidden}.sp-gc img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.sp-gc.me{outline:3px solid #FFD600;outline-offset:-3px;z-index:1}
.sp-v{position:absolute;left:5px;bottom:4px;font-size:11px;font-weight:600;color:#fff;text-shadow:0 1px 2px #000}
.sp-full{position:relative;border-radius:10px;overflow:hidden;border:1px solid var(--line,#2a2f36)}.sp-full img{width:100%}
.sp-cut{position:absolute;left:0;right:0;border-top:1px dashed rgba(255,255,255,.7)}.sp-cut.t{top:6.25%}.sp-cut.b{top:93.75%}
.sp-play{display:flex;gap:22px;align-items:flex-start;flex-wrap:wrap}
.sp-phone{width:min(340px,86vw);aspect-ratio:9/19.5;background:#000;border-radius:34px;border:10px solid #1c1c1e;box-shadow:0 0 0 2px #333;overflow:hidden;display:flex;flex-direction:column;flex:none;font-family:Roboto,'Apple SD Gothic Neo',sans-serif;color:#fff;container-type:inline-size}
.sp-scr{position:relative;flex:1;overflow:hidden;background:#000}
.sp-scr video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.sp-top{position:absolute;top:3%;right:4%;display:flex;gap:14px;align-items:center}.sp-top .sp-ic{width:7cqw;height:7cqw}.sp-dots{font-size:6cqw}
.sp-rail{position:absolute;right:2.5%;bottom:5%;display:flex;flex-direction:column;align-items:center;gap:4.2cqw}
.sp-rail>span{display:flex;flex-direction:column;align-items:center;gap:1px}.sp-rail .sp-ic{width:8.5cqw;height:8.5cqw;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}.sp-rail i{font-style:normal;font-size:3.3cqw;text-shadow:0 1px 2px #000}
.sp-disc{width:9cqw;height:9cqw;border-radius:6px;background:#444;border:2px solid #fff;object-fit:cover;display:block}
.sp-btm{position:absolute;left:3.5%;right:18%;bottom:4%;text-shadow:0 1px 2px rgba(0,0,0,.7)}
.sp-who{display:flex;align-items:center;gap:2.4cqw;font-size:4.1cqw}.sp-who .sp-av{width:8.5cqw;height:8.5cqw}
.sp-sub{background:#fff;color:#0f0f0f;border-radius:99px;padding:1.4cqw 3.4cqw;font-size:3.7cqw;font-weight:600;text-shadow:none}
.sp-ttl{margin:2.4cqw 0 0;font-size:4.1cqw;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-prog{position:absolute;left:0;right:0;bottom:0;height:2px;background:rgba(255,255,255,.3)}.sp-prog i{display:block;height:100%;width:0;background:#f00}
.sp-nav{display:flex;justify-content:space-around;align-items:center;padding:1.6cqw 0 3.4cqw;background:#0f0f0f}
.sp-nav>span{display:flex;flex-direction:column;align-items:center;gap:1px;font-size:2.9cqw}.sp-nav i{font-style:normal}.sp-nav .sp-ic{width:6.6cqw;height:6.6cqw}.sp-plus .sp-ic{width:10cqw;height:10cqw}
.sp-g{position:absolute;background:rgba(255,40,40,.32);outline:1px dashed rgba(255,90,90,.9);pointer-events:none}
.sp-g-r{right:0;width:16%;bottom:3%;height:53%}.sp-g-b{left:0;right:16%;bottom:0;height:17%}.sp-g-t{left:0;right:0;top:0;height:8%}
.sp-side{flex:1;min-width:220px;display:grid;gap:10px;align-content:start;max-width:360px}
.sp-chk{display:flex;gap:8px;align-items:flex-start;font-size:15px;line-height:1.4;cursor:pointer}.sp-chk input{width:20px;height:20px;margin-top:1px}
.sp-ic{display:block}
@media (max-width:860px){.sp-th3{grid-template-columns:1fr}.sp-full{max-width:260px}}
@media (prefers-reduced-motion:reduce){.sp-scr video{animation:none}}`;
  document.head.appendChild(css);
  window.ShortsPv = { open, close };
})();

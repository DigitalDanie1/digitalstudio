/* HyperFrames 452 모션그래픽 · Motion Labs 선택기 (9단계 최종 효과)
   fieldnote-pipeline.js 가 FNHyperFrames.html(ep) 로 빈 칸을 놓고, 그린 뒤 FNHyperFrames.hydrate() 로 채워요. */
(() => {
  const WRESTLING_PICKS = [
    'segmentation-flood',
    'cursor-annotate',
    'chart-story',
    'count-up',
    'motion-blur',
    'slit-scan-reveal',
    'modal-morph',
    'beat-accent',
    'char-slam-explode',
    'lt-stack-bars',
  ];
  const TABS = [
    { id: 'labs', label: '🧪 Motion Labs (10)' },
    { id: 'wrestling', label: '🥊 레슬링 추천 (10)' },
    { id: 'charts', label: '📊 차트·카운터' },
    { id: 'captions', label: '🎬 자막·로워서드' },
    { id: 'transitions', label: '🔥 전환·스캔' },
    { id: 'all', label: '전체 452개' },
  ];

  let catalog = null;
  let loading = false;
  let activeTab = 'labs';
  let query = '';

  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const keyOf = (epId) => `fn_hf_blocks_${epId || 'default'}`;

  function loadSel(epId) {
    try {
      const raw = localStorage.getItem(keyOf(epId));
      if (raw) return JSON.parse(raw);
    } catch {}
    return ['segmentation-flood', 'cursor-annotate', 'chart-story', 'count-up', 'beat-accent'];
  }

  function saveSel(epId, list) {
    try { localStorage.setItem(keyOf(epId), JSON.stringify(list)); } catch {}
    if (epId && epId !== 'default' && typeof window.runnerFetch === 'function') {
      window.runnerFetch('/hfblocks', { method: 'POST', body: JSON.stringify({ ep: epId, blocks: list }) }).catch(() => {});
    }
  }

  async function ensureCatalog(cb) {
    if (catalog) return cb();
    if (loading) return;
    loading = true;
    try {
      const r = await fetch('./hyperframes-catalog.json');
      catalog = r.ok ? await r.json() : [];
    } catch {
      catalog = [];
    } finally {
      loading = false;
      cb();
    }
  }

  function filterItems(items) {
    const q = query.trim().toLowerCase();
    let list = items;
    if (activeTab === 'labs') {
      list = items.filter((x) => (x.g || []).includes('experiment'));
    } else if (activeTab === 'wrestling') {
      list = WRESTLING_PICKS.map((n) => items.find((x) => x.n === n)).filter(Boolean);
    } else if (activeTab === 'charts') {
      list = items.filter((x) => /chart|count|data|stat|race|bar|graph|metric/i.test(`${x.n} ${x.t} ${(x.g || []).join(' ')}`));
    } else if (activeTab === 'captions') {
      list = items.filter((x) => /lower-third|caption|subtitle|^lt-|title|text|headline/i.test(`${x.n} ${x.t} ${(x.g || []).join(' ')}`));
    } else if (activeTab === 'transitions') {
      list = items.filter((x) => /transition|wipe|zoom|camera|freeze|blur|cut|scan|morph/i.test(`${x.n} ${x.t} ${(x.g || []).join(' ')}`));
    }
    if (q) {
      list = (activeTab === 'wrestling' || activeTab === 'labs' ? items : list).filter((x) =>
        `${x.n} ${x.t} ${x.d} ${(x.g || []).join(' ')}`.toLowerCase().includes(q)
      );
    }
    return list.slice(0, 60);
  }

  function toast(msg) {
    const root = document.getElementById('toasts');
    if (!root) return;
    const d = document.createElement('div');
    d.className = 'toast';
    d.textContent = msg;
    root.appendChild(d);
    setTimeout(() => d.remove(), 2200);
  }

  async function copy(txt, label) {
    try {
      await navigator.clipboard.writeText(txt);
      toast(`${label} 복사됨`);
    } catch {
      toast('복사 실패 — 수동 복사해 주세요');
    }
  }

  function renderInto(el) {
    const epId = el.dataset.ep || 'default';
    const epTitle = el.dataset.title || epId;
    if (!catalog) {
      el.innerHTML = `<div style="margin-top:14px;padding:14px;border:1px solid rgba(168,85,247,.35);border-radius:12px;background:rgba(168,85,247,.06)"><b style="color:#e9d5ff">✨ HyperFrames 452 모션그래픽 · Motion Labs</b><p class="small" style="margin:6px 0 0">카탈로그 452개 불러오는 중…</p></div>`;
      ensureCatalog(() => renderInto(el));
      return;
    }

    const sel = loadSel(epId);
    const selSet = new Set(sel);
    const filtered = filterItems(catalog);

    el.innerHTML = `
      <div style="margin-top:14px;padding:16px;border:1px solid rgba(168,85,247,.38);border-radius:12px;background:rgba(18,14,28,.75)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <div>
            <b style="font-size:15px;color:#e9d5ff">✨ HyperFrames ${catalog.length} 모션그래픽 · Motion Labs 선택기</b>
            <div class="small" style="margin-top:2px">원하는 Motion Labs·차트·자막·전환 블록을 고르면 이 에피소드에 바로 적용할 수 있어요.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn ghost" data-hf-act="copy-prompt" style="padding:6px 10px;font-size:12px">⚡ 이 영상 적용 지시서 복사 (${sel.length})</button>
            <button type="button" class="btn ghost" data-hf-act="copy-cmd" style="padding:6px 10px;font-size:12px;color:#86efac">add 명령 복사</button>
            <button type="button" class="btn ghost" data-hf-act="clear" style="padding:6px 10px;font-size:12px;color:#fca5a5">초기화</button>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
          ${sel.length ? sel.map((n) => `<button type="button" data-hf-toggle="${esc(n)}" style="cursor:pointer;padding:4px 9px;border-radius:99px;border:1px solid rgba(46,212,122,.5);background:rgba(46,212,122,.16);color:#86efac;font-size:12px;font-weight:700">✓ ${esc(n)} ×</button>`).join('') : '<span class="small">선택된 블록 없음 — 아래에서 클릭하세요.</span>'}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
          ${TABS.map((tb) => `<button type="button" data-hf-tab="${tb.id}" style="cursor:pointer;padding:5px 10px;border-radius:8px;border:1px solid ${activeTab === tb.id ? '#a855f7' : 'rgba(255,255,255,.12)'};background:${activeTab === tb.id ? 'rgba(168,85,247,.28)' : 'rgba(255,255,255,.04)'};color:${activeTab === tb.id ? '#fff' : '#cbd5e1'};font-size:12px;font-weight:${activeTab === tb.id ? 800 : 600}">${tb.label}</button>`).join('')}
        </div>
        <input class="pl-input" data-hf-q value="${esc(query)}" placeholder="452개 블록 검색 (예: segmentation, chart, count, blur, lower-third, wipe…)" style="width:100%;margin-bottom:10px;padding:8px 12px;font-size:13px">
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;max-height:240px;overflow-y:auto;padding-right:4px">
          ${filtered.map((item) => {
            const on = selSet.has(item.n);
            const isLab = (item.g || []).includes('experiment');
            return `<button type="button" data-hf-toggle="${esc(item.n)}" style="text-align:left;cursor:pointer;padding:10px;border-radius:10px;border:1px solid ${on ? '#2ed47a' : 'rgba(255,255,255,.1)'};background:${on ? 'rgba(46,212,122,.14)' : 'rgba(255,255,255,.03)'};color:#f1f5f9">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:4px">
                <span style="font-size:12px;font-weight:800;color:${on ? '#86efac' : '#fff'}">${on ? '✓ ' : ''}${esc(item.n)}</span>
                <span style="font-size:10px;padding:1px 6px;border-radius:99px;background:${isLab ? 'rgba(245,158,11,.25);color:#fcd34d' : 'rgba(255,255,255,.1);color:#94a3b8'}">${isLab ? 'LABS' : esc(item.y)}</span>
              </div>
              <div style="font-size:11px;line-height:1.4;color:#94a3b8;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(item.d)}</div>
            </button>`;
          }).join('')}
        </div>
      </div>`;

    el.querySelectorAll('[data-hf-tab]').forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.hfTab; renderInto(el); };
    });
    const qIn = el.querySelector('[data-hf-q]');
    if (qIn) {
      qIn.oninput = () => {
        query = qIn.value;
        renderInto(el);
        const q2 = el.querySelector('[data-hf-q]');
        if (q2) { q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); }
      };
    }
    el.querySelectorAll('[data-hf-toggle]').forEach((b) => {
      b.onclick = () => {
        const cur = new Set(loadSel(epId));
        const n = b.dataset.hfToggle;
        if (cur.has(n)) cur.delete(n); else cur.add(n);
        saveSel(epId, [...cur]);
        renderInto(el);
      };
    });
    el.querySelector('[data-hf-act="clear"]').onclick = () => {
      saveSel(epId, []);
      renderInto(el);
      toast('선택 블록 초기화');
    };
    el.querySelector('[data-hf-act="copy-cmd"]').onclick = () => {
      const cur = loadSel(epId);
      if (!cur.length) return toast('먼저 블록을 1개 이상 골라 주세요');
      copy(`npx hyperframes add ${cur.join(' ')}`, 'HyperFrames add 명령');
    };
    el.querySelector('[data-hf-act="copy-prompt"]').onclick = () => {
      const cur = loadSel(epId);
      if (!cur.length) return toast('먼저 블록을 1개 이상 골라 주세요');
      const prompt = [
        `[HyperFrames Motion Labs 적용 요청]`,
        `- 에피소드: ${epTitle} (${epId})`,
        `- 선택된 블록 (${cur.length}개): ${cur.join(', ')}`,
        `- 설치 명령: npx hyperframes add ${cur.join(' ')}`,
        `- 요청: 위 HyperFrames 블록을 AI 이미지 없이 실제 경기/자료 영상 위에 적용해 최종 효과(9단계)를 렌더링해 줘.`
      ].join('\n');
      copy(prompt, 'HyperFrames 적용 지시서');
    };
  }

  window.FNHyperFrames = {
    html(ep) {
      const id = ep?.ep || 'default';
      const title = ep?.title || ep?.name || id;
      return `<div class="fn-hf-mount" data-keep-id="hf-${esc(id)}" data-ep="${esc(id)}" data-title="${esc(title)}"></div>`;
    },
    hydrate() {
      document.querySelectorAll('.fn-hf-mount').forEach((el) => renderInto(el));
    },
  };
})();

/**
 * OBSIDIAN TACTICAL HUD & MOTION ENGINE 120FPS — js/ui/obsidian-hud-fx.js (v1.1.0)
 * Zero Build Step | Alta Densidade (~310 linhas) | Safari iOS & Desktop | Zero Risco de Quebra
 *
 * O que este micro-módulo entrega nas 3 telas (index.html, chart.html e backtest.html):
 * 1. Acabamento Obsidian Glass + Rim-Light especular 1px (Preto Carbono + Escala Semântica 5 Níveis).
 * 2. Spotlight metálico interativo seguindo o mouse nos cards Desktop (requestAnimationFrame, 0 reflow).
 * 3. Micro-Flash ao vivo (#00ff88 alta / #ff1e42 baixa) em preços e PnL via WebSocket (sem forced reflow).
 * 4. Medidores visuais automáticos de barra nos 4 Pilares (OI, LSR, TPS, BTC) + entrada coreografada.
 * 5. Animação Spring estilo iOS/Linear em modais, Bottom-Sheet mobile, feixe de progresso e atalhos (/ e Esc).
 */
(function (root) {
  'use strict';

  const STYLE_ID = 'eq-obsidian-hud-fx-v1';
  const LIVE_VALUE_IDS = [
    'hdr-price', 'btcLivePriceHeader', 'liveSymPrice',
    'liveSymCvd', 'btc-price-pill', 'riskEquityDisplay', 'riskDailyPnlDisplay'
  ];
  const CARD_CONTAINERS = [
    'top10CardsContainer', 'hfTableContainer',
    'scannerMobileCards', 'results-mobile-cards'
  ];
  const MODAL_IDS = [
    'pasteModal', 'cacheModal', 'paste-modal', 'trades-modal', 'vault-modal',
    'eassets-paste-modal', 'idx-fallback-cloud-modal', 'chart-fallback-cloud-modal', 'bt-fallback-cloud-modal'
  ];

  function injectObsidianStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
      /* Substitui o fallback branco (#e5e7eb) do Tailwind Preflight por Grafite Carbono (#232329) */
      html :where(*, ::before, ::after) {
        border-color: #232329;
      }
      body {
        background-image: radial-gradient(ellipse 80% 45% at 50% -15%, rgba(255,255,255,0.038), transparent 70%);
      }
      .hud-surface {
        position: relative;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.075), 0 10px 28px -8px rgba(0,0,0,0.72);
        transition: border-color 180ms ease, box-shadow 220ms ease, transform 180ms cubic-bezier(0.22,1,0.36,1);
      }
      @media (hover: hover) and (pointer: fine) {
        .hud-surface::before {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: inherit;
          pointer-events: none;
          opacity: var(--eq-spot-op, 0);
          transition: opacity 220ms ease;
          background: radial-gradient(300px circle at var(--eq-mx, -999px) var(--eq-my, -999px), rgba(255,255,255,0.055), transparent 68%);
        }
        .hud-surface:hover {
          border-color: #34343e;
        }
      }
      button:not(:disabled), a[href] {
        touch-action: manipulation;
        transition: transform 140ms cubic-bezier(0.22,1,0.36,1), background-color 160ms ease, border-color 160ms ease, opacity 160ms ease;
      }
      button:not(:disabled):active, a[href]:active {
        transform: scale(0.965);
      }

      /* Micro-Flash Zero-Reflow para ticks de Preço e PnL ao vivo */
      @keyframes eqTickUpA { 0% { color: #00ff88; text-shadow: 0 0 14px rgba(0,255,136,0.65); } 100% { text-shadow: none; } }
      @keyframes eqTickUpB { 0% { color: #00ff88; text-shadow: 0 0 14px rgba(0,255,136,0.65); } 100% { text-shadow: none; } }
      @keyframes eqTickDnA { 0% { color: #ff1e42; text-shadow: 0 0 14px rgba(255,30,66,0.65); } 100% { text-shadow: none; } }
      @keyframes eqTickDnB { 0% { color: #ff1e42; text-shadow: 0 0 14px rgba(255,30,66,0.65); } 100% { text-shadow: none; } }
      [data-eq-tick="upA"] { animation: eqTickUpA 420ms cubic-bezier(0.22,1,0.36,1); }
      [data-eq-tick="upB"] { animation: eqTickUpB 420ms cubic-bezier(0.22,1,0.36,1); }
      [data-eq-tick="dnA"] { animation: eqTickDnA 420ms cubic-bezier(0.22,1,0.36,1); }
      [data-eq-tick="dnB"] { animation: eqTickDnB 420ms cubic-bezier(0.22,1,0.36,1); }

      /* Entrada coreografada dos cards e modais (Spring Physics) */
      @keyframes eqCardIn {
        from { opacity: 0; transform: translate3d(0, 7px, 0); }
        to   { opacity: 1; transform: translate3d(0, 0, 0); }
      }
      .eq-card-reveal {
        animation: eqCardIn 240ms cubic-bezier(0.22,1,0.36,1) both;
        animation-delay: var(--eq-delay, 0ms);
      }
      @keyframes eqModalPop {
        from { opacity: 0; transform: scale(0.965) translate3d(0, 10px, 0); }
        to   { opacity: 1; transform: scale(1) translate3d(0, 0, 0); }
      }
      #pasteModal:not(.hidden) > div, #cacheModal:not(.hidden) > div,
      #paste-modal:not(.hidden) > div, #trades-modal:not(.hidden) > div,
      #vault-modal:not(.hidden) > div, #eassets-paste-modal:not(.hidden) > div,
      #idx-fallback-cloud-modal:not(.hidden) > div, #chart-fallback-cloud-modal:not(.hidden) > div,
      #bt-fallback-cloud-modal:not(.hidden) > div {
        animation: eqModalPop 220ms cubic-bezier(0.22,1,0.36,1) both;
      }
      @media (max-width: 1023px) {
        @keyframes eqSheetSlideUp {
          from { transform: translate3d(0, 26px, 0); opacity: 0.4; }
          to   { transform: translate3d(0, 0, 0); opacity: 1; }
        }
        #right-sidebar.flex {
          animation: eqSheetSlideUp 230ms cubic-bezier(0.22,1,0.36,1) both;
        }
      }

      /* Mini-medidores visuais automáticos dos 4 Pilares */
      .eq-pillar-bar {
        width: 100%;
        height: 2.5px;
        margin-top: 3px;
        border-radius: 99px;
        background: rgba(255,255,255,0.07);
        overflow: hidden;
      }
      .eq-pillar-fill {
        display: block;
        height: 100%;
        border-radius: 99px;
        transition: width 320ms cubic-bezier(0.22,1,0.36,1);
      }

      /* Feixe luminoso nas barras de progresso */
      @keyframes eqProgressBeam {
        0%   { background-position: 200% 0; }
        100% { background-position: -100% 0; }
      }
      #parseProgressBar, #batch-progress-bar {
        background-image: linear-gradient(90deg, #00ff88 0%, #86efac 50%, #00ff88 100%);
        background-size: 200% 100%;
        animation: eqProgressBeam 1.6s linear infinite;
      }

      /* Blindagem CSS Nativa do Cabeçalho (evita botão "Colar JSON" quadrado de 3 linhas e padroniza ML) */
      header:not(#app-header) button[onclick*="handleOneTapClipboard"],
      header:not(#app-header) #btn-cloud-sync,
      header:not(#app-header) #btn-real-ml-audit,
      header:not(#app-header) #btn-supabase-trainer,
      header:not(#app-header) #btn-context-ml-router,
      header:not(#app-header) label[for="universalFileInput"],
      header:not(#app-header) #hdrChartProLink,
      header:not(#app-header) a[href*="backtest.html"] {
        flex: 0 0 auto !important;
        white-space: nowrap !important;
        height: 34px !important;
        padding-top: 0 !important;
        padding-bottom: 0 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      #btn-real-ml-audit, #btn-supabase-trainer {
        background: #141418 !important;
        border: 1px solid #32323b !important;
        color: #e4e4e7 !important;
      }

      /* Blindagem CSS Nativa dos Cards Top 10 & Scanner (imune ao drop dinâmico do Tailwind CDN no iOS) */
      @media (max-width: 1023px) {
        #top10CardsContainer {
          display: flex !important;
          flex-wrap: nowrap !important;
          overflow-x: auto !important;
          gap: 10px !important;
          padding-bottom: 8px !important;
          scroll-snap-type: x mandatory;
          -webkit-overflow-scrolling: touch;
        }
        #top10CardsContainer > div {
          flex: 0 0 278px !important;
          width: 278px !important;
          min-width: 278px !important;
          max-width: 84vw !important;
          scroll-snap-align: start;
        }
      }
      #top10CardsContainer > div {
        background-color: #050506;
        border-radius: 16px !important;
        padding: 12px !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        gap: 10px !important;
        box-sizing: border-box !important;
      }
      #top10CardsContainer > div > .grid-cols-4 {
        display: grid !important;
        grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
        gap: 4px !important;
      }
      #top10CardsContainer > div > .grid-cols-4 > div {
        background-color: #0c0c0e !important;
        border: 1px solid #232329 !important;
        border-radius: 8px !important;
        padding: 5px 4px !important;
        text-align: center !important;
      }
      #top10CardsContainer > div > div:nth-child(3) {
        background-color: rgba(12, 12, 14, 0.9) !important;
        border: 1px solid #232329 !important;
        border-radius: 12px !important;
        padding: 8px 10px !important;
        font-size: 10.5px !important;
        line-height: 1.4 !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 4px !important;
      }
      #top10CardsContainer > div > div:nth-child(3) > div {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 6px !important;
        white-space: nowrap !important;
      }
      #top10CardsContainer > div > div:nth-child(3) > div:last-child {
        border-top: 1px solid #232329 !important;
        padding-top: 5px !important;
        margin-top: 2px !important;
      }
      #top10CardsContainer > div > div:nth-child(4) {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        gap: 6px !important;
      }
      #top10CardsContainer > div > div:nth-child(4) > button,
      #top10CardsContainer > div > div:nth-child(4) > a {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        height: 34px !important;
        padding: 0 10px !important;
        border-radius: 11px !important;
        font-size: 11px !important;
        white-space: nowrap !important;
      }
      #scannerMobileCards > div, #results-mobile-cards > div {
        padding: 12px !important;
        border-radius: 16px !important;
      }
      #scannerMobileCards > div .grid-cols-3 {
        padding: 8px 10px !important;
        background-color: #050506 !important;
        border: 1px solid #232329 !important;
        border-radius: 12px !important;
      }

      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after { animation-duration: 1ms !important; transition-duration: 1ms !important; }
      }
    `;
    document.head.appendChild(st);
  }

  function initMouseSpotlight() {
    if (typeof window === 'undefined' || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let rafId = 0, activeCard = null, lastX = 0, lastY = 0;

    document.addEventListener('pointermove', (ev) => {
      if (ev.pointerType !== 'mouse') return;
      const card = ev.target?.closest?.('.hud-surface');
      if (activeCard && activeCard !== card) activeCard.style.setProperty('--eq-spot-op', '0');
      activeCard = card || null;
      if (!activeCard) return;
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (!activeCard) return;
          const r = activeCard.getBoundingClientRect();
          activeCard.style.setProperty('--eq-mx', `${Math.round(lastX - r.left)}px`);
          activeCard.style.setProperty('--eq-my', `${Math.round(lastY - r.top)}px`);
          activeCard.style.setProperty('--eq-spot-op', '1');
        });
      }
    }, { passive: true });
  }

  function extractFirstNumber(str) {
    if (!str) return NaN;
    const clean = String(str).replace(/,/g, '');
    const m = clean.match(/([+-])\s*\$?\s*(\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)/);
    if (!m) return NaN;
    return m[2] !== undefined ? (m[1] === '-' ? -1 : 1) * parseFloat(m[2]) : parseFloat(m[3]);
  }

  function initLiveTickFlashes() {
    if (typeof MutationObserver === 'undefined') return;
    LIVE_VALUE_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el || el.__eqTickObserved) return;
      el.__eqTickObserved = true;
      el.__eqPrevVal = extractFirstNumber(el.textContent);

      new MutationObserver(() => {
        const nextVal = extractFirstNumber(el.textContent);
        if (!Number.isFinite(nextVal)) return;
        const prevVal = el.__eqPrevVal;
        el.__eqPrevVal = nextVal;
        if (!Number.isFinite(prevVal) || nextVal === prevVal) return;

        const curAttr = el.getAttribute('data-eq-tick') || '';
        const nextAttr = nextVal > prevVal
          ? (curAttr === 'upA' ? 'upB' : 'upA')
          : (curAttr === 'dnA' ? 'dnB' : 'dnA');
        el.setAttribute('data-eq-tick', nextAttr);
      }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  function pillarColor(pts) {
    if (pts >= 21) return '#00ff88';
    if (pts >= 15) return '#22c55e';
    if (pts >= 9) return '#9ca3af';
    if (pts >= 5) return '#f97316';
    return '#ff1e42';
  }

  function enhanceContainerCards(container) {
    if (!container) return;
    const children = container.children;
    for (let i = 0; i < children.length; i++) {
      const card = children[i];
      if (!card || card.nodeType !== 1) continue;
      if (!card.classList.contains('eq-card-reveal')) {
        card.style.setProperty('--eq-delay', `${Math.min(180, i * 24)}ms`);
        card.classList.add('eq-card-reveal');
      }
      if (container.id === 'top10CardsContainer') {
        const boxes = card.querySelectorAll('.grid-cols-4 > div');
        for (let b = 0; b < boxes.length; b++) {
          const box = boxes[b];
          if (box.querySelector('.eq-pillar-bar')) continue;
          const num = parseFloat(box.querySelector('strong')?.textContent || '');
          if (!Number.isFinite(num)) continue;
          const pct = Math.max(8, Math.min(100, Math.round((num / 25) * 100)));
          const bar = document.createElement('div');
          bar.className = 'eq-pillar-bar';
          bar.innerHTML = `<i class="eq-pillar-fill" style="width:${pct}%;background:${pillarColor(num)}"></i>`;
          box.appendChild(bar);
        }
      }
    }
  }

  function initCardObservers() {
    if (typeof MutationObserver === 'undefined') return;
    CARD_CONTAINERS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el || el.__eqCardObserved) return;
      el.__eqCardObserved = true;
      enhanceContainerCards(el);
      new MutationObserver(() => enhanceContainerCards(el)).observe(el, { childList: true });
    });
  }

  function initProShortcuts() {
    document.addEventListener('keydown', (ev) => {
      const tag = (ev.target?.tagName || '').toUpperCase();
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (ev.key === '/' && !typing && !ev.ctrlKey && !ev.metaKey) {
        const candidates = ['scannerSearchInput', 'result-search-input', 'sym-input'];
        for (let i = 0; i < candidates.length; i++) {
          const inp = document.getElementById(candidates[i]);
          if (inp && inp.offsetParent !== null) {
            ev.preventDefault();
            inp.focus();
            inp.select?.();
            return;
          }
        }
      } else if (ev.key === 'Escape') {
        for (let i = 0; i < MODAL_IDS.length; i++) {
          const m = document.getElementById(MODAL_IDS[i]);
          if (m && !m.classList.contains('hidden')) {
            m.classList.add('hidden');
            return;
          }
        }
      }
    });
  }

  function boot() {
    try {
      injectObsidianStyles();
      initMouseSpotlight();
      initLiveTickFlashes();
      initCardObservers();
      initProShortcuts();
    } catch (_) {}
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  root.EncryptosObsidianHUD = {
    VERSION: '1.1.0',
    refresh: () => CARD_CONTAINERS.forEach((id) => enhanceContainerCards(document.getElementById(id)))
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
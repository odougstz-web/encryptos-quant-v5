/**
 * ENCRYPTOS QUANT v5 — MINIMALIST HIGH-TICKET WORKSPACE & PROGRESSIVE DISCLOSURE ENGINE
 * Arquivo Oficial: js/ui/unified-header.js (v2.0.0)
 * Global:          window.EncryptosUnifiedHeader
 * Padrão IIFE Zero-Build • 100% Safari iOS & Desktop Safe • Preserva 100% dos IDs e Event Listeners
 *
 * O que este módulo faz automaticamente em chart.html, index.html e backtest.html:
 *  1. COCKPIT DE BARRA ÚNICA (44px) NO CHART.HTML:
 *     Reagrupa mais de 30 botões espalhados em 3 popovers institucionais (Camadas, ✎ Desenho e ⋯ Studio),
 *     liberando ~88% da tela para os candles sem remover nem clonar nenhum nó do DOM.
 *  2. RECOLHIMENTO AUTOMÁTICO DE PÍLULAS FLUTUANTES SOBRE AS VELAS:
 *     Mantém ferramentas de traçado (mover/linha/régua/LTA/LTB/Força MTF) ocultas por padrão e as revela
 *     sob demanda ao tocar no botão ✎, eliminando poluição em cima do gráfico.
 *  3. RESUMO EXECUTIVO AUTOMÁTICO PARA A PILHA A1–A12:
 *     Quando a gaveta lateral renderiza os 12 blocos técnicos (A1..A12), injeta um cabeçalho executivo
 *     limpo com barra de progresso e recolhe os 12 cartões em um acordeão de 1 toque.
 *  4. ÍCONES VETORIAIS SVG 1.5px MONOCROMÁTICOS & DETECÇÃO DE MOLDURA MOBILE.HTML:
 *     Substitui emojis coloridos de navegação por ícones lineares estilo Linear/Hyperliquid e elimina
 *     cabeçalhos duplicados quando aberto dentro do mobile.html.
 */
(function () {
  'use strict';

  var VERSION = '2.0.0';
  var HEADER_ID = 'eq-unified-header-v1';
  var DRAWER_ID = 'eq-unified-options-drawer-v1';
  var STYLE_ID = 'eq-minimal-highticket-style-v2';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  var IN_IFRAME = false;
  try {
    IN_IFRAME = window.self !== window.top;
  } catch (_) {
    IN_IFRAME = true;
  }

  var SVG = {
    layers: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 12 12 17 22 12"></polyline><polyline points="2 17 12 22 22 17"></polyline></svg>',
    pen: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>',
    spark: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3z"></path></svg>',
    panel: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"></rect><line x1="15" y1="3" x2="15" y2="21"></line></svg>',
    dots: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"></circle><circle cx="12" cy="12" r="1.7"></circle><circle cx="19" cy="12" r="1.7"></circle></svg>',
    chat: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>',
    book: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>',
    shield: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>',
    zen: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>',
    chev: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>'
  };

  function getPageInfo() {
    var path = '';
    try { path = String(window.location.pathname || '').toLowerCase(); } catch (_) {}
    if (path.indexOf('signals-db') !== -1 || path.indexOf('desk') !== -1) {
      return { key: 'skip', skip: true };
    }
    if (path.indexOf('chart') !== -1 || document.getElementById('tv-chart-mount')) {
      return { key: 'chart', title: 'Gráfico', skip: false };
    }
    if (path.indexOf('backtest') !== -1) {
      return { key: 'backtest', title: 'Lab IA', skip: false };
    }
    return { key: 'index', title: 'Radar', skip: false };
  }

  var PAGE = getPageInfo();
  if (PAGE.skip) return;

  var uiState = {
    openPopover: null,
    drawToolsVisible: false,
    a12Expanded: false,
    mutatingA12: false
  };

  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  /* =========================================================================
   * 1. DESIGN SYSTEM MINIMALISTA HIGH-TICKET (LINEAR / HYPERLIQUID / APPLE)
   * ========================================================================= */
  function injectHighTicketStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      ':root {',
      '  --ht-bg: #050506;',
      '  --ht-surface: rgba(12, 12, 15, 0.94);',
      '  --ht-elevated: #141418;',
      '  --ht-line: rgba(255, 255, 255, 0.08);',
      '  --ht-line-strong: rgba(255, 255, 255, 0.15);',
      '  --ht-txt: #f4f4f5;',
      '  --ht-muted: #8e8e95;',
      '  --ht-accent: #00ff88;',
      '}',

      /* Top Navigation Bar Unificada (Desktop & Standalone) */
      '#' + HEADER_ID + ' {',
      '  position: sticky; top: 0; z-index: 46;',
      '  background: rgba(5, 5, 6, 0.92);',
      '  backdrop-filter: saturate(180%) blur(20px); -webkit-backdrop-filter: saturate(180%) blur(20px);',
      '  border-bottom: 1px solid var(--ht-line);',
      '  padding-top: env(safe-area-inset-top, 0px);',
      '  font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;',
      '}',
      'body.eq-in-iframe #' + HEADER_ID + '.eq-hide-in-iframe { display: none !important; }',
      '#' + HEADER_ID + ' .eq-ht-bar {',
      '  max-width: 1440px; margin: 0 auto; height: 46px; padding: 0 12px;',
      '  display: flex; align-items: center; justify-content: space-between; gap: 10px;',
      '}',
      '.eq-ht-brand {',
      '  display: inline-flex; align-items: center; gap: 8px; text-decoration: none; color: #fff;',
      '  font-size: 13px; font-weight: 700; letter-spacing: -0.02em; white-space: nowrap;',
      '}',
      '.eq-ht-mark {',
      '  width: 22px; height: 22px; border-radius: 6px; background: #141418;',
      '  border: 1px solid var(--ht-line-strong); display: inline-flex; align-items: center; justify-content: center;',
      '}',
      '.eq-ht-mark-dot { width: 6px; height: 6px; border-radius: 99px; background: #00ff88; box-shadow: 0 0 8px rgba(0,255,136,.6); }',
      '.eq-ht-nav {',
      '  display: inline-flex; align-items: center; gap: 2px; padding: 3px;',
      '  background: #0b0b0e; border: 1px solid var(--ht-line); border-radius: 10px;',
      '}',
      '.eq-ht-nav a, .eq-ht-nav span.is-active {',
      '  height: 28px; padding: 0 12px; border-radius: 7px; font-size: 12px; font-weight: 500;',
      '  color: var(--ht-muted); text-decoration: none; display: inline-flex; align-items: center; gap: 6px;',
      '  transition: color .15s ease, background .15s ease; white-space: nowrap;',
      '}',
      '.eq-ht-nav a:hover { color: #fff; background: rgba(255,255,255,0.04); }',
      '.eq-ht-nav .is-active { background: #ffffff; color: #050506 !important; font-weight: 700 !important; }',
      '.eq-ht-live-cnt {',
      '  display: none; padding: 0 5px; height: 15px; line-height: 15px; border-radius: 99px;',
      '  background: rgba(0,255,136,0.16); color: #00ff88; font: 700 9.5px "JetBrains Mono", monospace;',
      '}',

      /* Botões Pílula Minimalistas */
      '.eq-ht-btn {',
      '  height: 30px; padding: 0 10px; border-radius: 8px;',
      '  background: rgba(255,255,255,0.04); border: 1px solid var(--ht-line);',
      '  color: #e4e4e7; font-size: 11.5px; font-weight: 600; font-family: "Inter", system-ui, sans-serif;',
      '  display: inline-flex; align-items: center; justify-content: center; gap: 5px;',
      '  cursor: pointer; white-space: nowrap; transition: all .15s ease;',
      '}',
      '.eq-ht-btn:hover { background: rgba(255,255,255,0.08); border-color: var(--ht-line-strong); color: #fff; }',
      '.eq-ht-btn.is-active { background: rgba(0,255,136,0.12); border-color: rgba(0,255,136,0.45); color: #00ff88; }',
      '.eq-ht-btn-icon { width: 30px; padding: 0; }',
      '.eq-ht-cta {',
      '  height: 30px; padding: 0 12px !important; border-radius: 8px !important;',
      '  background: #ffffff !important; color: #050506 !important; border: 0 !important;',
      '  font-size: 11.5px !important; font-weight: 700 !important; letter-spacing: -0.01em;',
      '  display: inline-flex !important; align-items: center !important; gap: 5px !important; cursor: pointer;',
      '}',
      '.eq-ht-dot-count {',
      '  min-width: 16px; height: 16px; padding: 0 4px; border-radius: 99px;',
      '  background: rgba(255,255,255,0.1); color: #fff; font: 700 9.5px/16px "JetBrains Mono", monospace; text-align: center;',
      '}',

      /* Popovers Flutuantes Glassmorphic (Camadas, Timeframes, Studio) */
      '.eq-ht-popover {',
      '  position: fixed; top: 50px; right: 10px; z-index: 90;',
      '  width: min(336px, calc(100vw - 20px)); max-height: calc(100dvh - 110px); overflow-y: auto;',
      '  background: rgba(12, 12, 15, 0.96); backdrop-filter: saturate(180%) blur(24px); -webkit-backdrop-filter: saturate(180%) blur(24px);',
      '  border: 1px solid var(--ht-line-strong); border-radius: 16px; padding: 12px;',
      '  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255,255,255,0.06);',
      '  display: none; flex-direction: column; gap: 10px;',
      '}',
      '.eq-ht-popover.is-open { display: flex; }',
      '.eq-ht-pop-sec { display: flex; flex-direction: column; gap: 6px; }',
      '.eq-ht-pop-lbl {',
      '  font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;',
      '  color: var(--ht-muted); padding: 0 2px;',
      '}',
      '.eq-ht-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }',
      '.eq-ht-grid-2 > button, .eq-ht-grid-2 > a, .eq-ht-grid-2 > label, .eq-ht-grid-2 > select {',
      '  width: 100% !important; height: 33px !important; margin: 0 !important; padding: 0 9px !important;',
      '  border-radius: 9px !important; font-size: 11px !important; font-family: "Inter", sans-serif !important;',
      '  display: inline-flex !important; align-items: center !important; justify-content: flex-start !important;',
      '  gap: 6px !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;',
      '  box-sizing: border-box !important;',
      '}',

      /* Barra Única 44px do Chart.html */
      '#eq-chart-cockpit-v2 {',
      '  height: 44px; padding: 0 10px; display: flex; align-items: center; justify-content: space-between; gap: 6px;',
      '  background: rgba(5, 5, 6, 0.95); border-bottom: 1px solid var(--ht-line);',
      '}',
      'body:not(.eq-in-iframe) #eq-chart-cockpit-v2 { padding-top: env(safe-area-inset-top, 0px); height: calc(44px + env(safe-area-inset-top, 0px)); }',
      '#eq-chart-cockpit-v2 #sym-form {',
      '  height: 30px !important; background: rgba(255,255,255,0.04) !important;',
      '  border: 1px solid var(--ht-line) !important; border-radius: 8px !important; padding: 0 4px 0 8px !important;',
      '}',
      '#eq-chart-cockpit-v2 #sym-input {',
      '  font-size: 16px !important; width: 82px !important; letter-spacing: -0.03em; font-weight: 700 !important;',
      '}',
      '@media (max-width: 639px) {',
      '  #eq-chart-cockpit-v2 #sym-input { width: 70px !important; }',
      '  #eq-chart-cockpit-v2 #sym-form button[type="submit"] { display: none !important; }',
      '}',

      /* Esconde pílulas flutuantes de desenho/LTB em cima dos candles até ativar o botão ✎ */
      '#chart-stage .eq-floating-tool-docked {',
      '  opacity: 0 !important; pointer-events: none !important; transform: translateY(-6px);',
      '  transition: opacity .16s ease, transform .16s ease;',
      '}',
      'body.eq-draw-tools-on #chart-stage .eq-floating-tool-docked {',
      '  opacity: 1 !important; pointer-events: auto !important; transform: translateY(0);',
      '}',

      /* Legenda OHLC ultra-discreta sem caixa pesada */
      '#tv-ohlc-legend {',
      '  background: rgba(5, 5, 6, 0.55) !important; border-color: transparent !important;',
      '  padding: 2px 6px !important; font-size: 10px !important;',
      '}',

      /* Resumo Executivo da Auditoria A1–A12 na Gaveta Lateral */
      '.eq-exec-a12-card {',
      '  background: #09090c; border: 1px solid var(--ht-line-strong); border-radius: 14px;',
      '  padding: 11px 12px; margin-bottom: 8px; font-family: "Inter", sans-serif;',
      '}',
      '.eq-exec-bars { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin: 8px 0; }',
      '.eq-exec-bar-seg { height: 4px; border-radius: 99px; background: rgba(255,255,255,0.08); }',
      '.eq-exec-bar-seg.is-ok { background: #00ff88; }',
      '.eq-exec-bar-seg.is-warn { background: #f59e0b; }',
      '.eq-exec-bar-seg.is-bad { background: #ff1e42; }',
      '.eq-a12-item-hidden { display: none !important; }',

      /* Refinamento High-Ticket dos Cards do Radar (index.html) */
      '#top10CardsContainer > div {',
      '  background: #09090b !important; border-width: 1px !important; border-radius: 16px !important;',
      '  box-shadow: 0 8px 24px rgba(0,0,0,0.45) !important;',
      '}',
      '#view-top10 > div:nth-child(2) { display: none !important; }', /* Oculta faixa redundante "Escala HUD: ● Muito Bom..." */

      /* Gaveta Studio para index.html & backtest.html */
      '#' + DRAWER_ID + ' {',
      '  background: #09090c; border-bottom: 1px solid var(--ht-line);',
      '  overflow: hidden; transition: max-height .22s ease, opacity .18s ease;',
      '}',
      '#' + DRAWER_ID + '.is-collapsed { max-height: 0 !important; opacity: 0; pointer-events: none; border-bottom-color: transparent; }',
      '#' + DRAWER_ID + '.is-expanded { max-height: 440px; opacity: 1; overflow-y: auto; }',

      '@media (max-width: 767px) {',
      '  body:not(.eq-draw-tools-on) #eq-ltb-top-toolbar, body:not(.eq-draw-tools-on) #eq-ltb-legend-bar, body:not(.eq-draw-tools-on) #eq-ltb-bottom-logstrip { display:none !important; }',
      '  body.eq-draw-tools-on #eq-ltb-top-toolbar { display:flex !important; }',
      '  body.eq-draw-tools-on #eq-ltb-legend-bar { display:flex !important; }',
      '  body.eq-draw-tools-on #eq-ltb-bottom-logstrip { display:flex !important; }',
      '}',
      '@media (max-width: 1023px) {',
      '  #' + HEADER_ID + ' .eq-ht-nav { display: none; }',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* =========================================================================
   * 2. GERENCIADOR DE POPOVERS (FECHAMENTO AUTOMÁTICO AO TOCAR FORA / ESC)
   * ========================================================================= */
  var POPOVER_IDS = ['eq-pop-layers', 'eq-pop-draw', 'eq-pop-studio', 'eq-pop-tf'];

  function closeAllPopovers() {
    uiState.openPopover = null;
    for (var i = 0; i < POPOVER_IDS.length; i++) {
      var el = document.getElementById(POPOVER_IDS[i]);
      if (el) el.classList.remove('is-open');
    }
    ['eq-btn-layers', 'eq-btn-studio', 'eq-btn-tf-mobile'].forEach(function (bid) {
      var b = document.getElementById(bid);
      if (b) b.classList.remove('is-active');
    });
  }

  function togglePopover(popId, triggerBtn) {
    var pop = document.getElementById(popId);
    if (!pop) return;
    var wasOpen = pop.classList.contains('is-open');
    closeAllPopovers();
    if (!wasOpen) {
      if (triggerBtn && triggerBtn.getBoundingClientRect) {
        var r = triggerBtn.getBoundingClientRect();
        pop.style.top = Math.max(46, Math.round(r.bottom + 6)) + 'px';
        var rightDist = Math.max(8, Math.round(window.innerWidth - r.right));
        if (rightDist + 320 > window.innerWidth) rightDist = 10;
        pop.style.right = rightDist + 'px';
      }
      pop.classList.add('is-open');
      if (triggerBtn) triggerBtn.classList.add('is-active');
      uiState.openPopover = popId;
    }
  }

  function bindGlobalDismiss() {
    document.addEventListener('pointerdown', function (ev) {
      if (!uiState.openPopover) return;
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest('.eq-ht-popover') || t.closest('[data-eq-pop-btn]')) return;
      closeAllPopovers();
    }, { passive: true });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeAllPopovers();
    });
  }

  /* =========================================================================
   * 3. REORGANIZAÇÃO MINIMALISTA DO SUPERGRÁFICO (chart.html — 1 BARRA 44px)
   * ========================================================================= */
  function cleanButtonText(id, cleanLabel) {
    var el = document.getElementById(id);
    if (!el) return null;
    if (cleanLabel) el.textContent = cleanLabel;
    return el;
  }

  function countActiveChartLayers() {
    var ids = ['btn-ind-liq', 'btn-ind-pools-lev', 'btn-ind-bubbles', 'btn-ind-ema', 'btn-ind-flow', 'btn-ind-wyckoff', 'btn-ind-flip', 'btn-ind-ai'];
    var cnt = 0;
    for (var i = 0; i < ids.length; i++) {
      var b = document.getElementById(ids[i]);
      if (!b) continue;
      var cls = b.className || '';
      var txt = b.textContent || '';
      if (cls.indexOf('bg-terminal-850') !== -1 || cls.indexOf('bg-white') !== -1 || txt.indexOf(': ON') !== -1) {
        cnt++;
      }
    }
    var badge = document.getElementById('eq-layers-cnt');
    if (badge) badge.textContent = String(cnt);
  }

  function adoptDynamicChartButtons() {
    var liqGrid = document.getElementById('eq-grid-layers-liq');
    var structGrid = document.getElementById('eq-grid-layers-struct');
    var studioGrid = document.getElementById('eq-grid-studio-tools');

    // Botões injetados assincronamente pelos outros módulos (Pools, Bolhas, Clonar, ML 16D, Supabase, Atlas, Prova, Paper)
    var poolBtn = document.getElementById('btn-ind-pools-lev');
    if (poolBtn && liqGrid && poolBtn.parentElement !== liqGrid) {
      poolBtn.textContent = 'Pools 10x–50x';
      liqGrid.appendChild(poolBtn);
    }
    var bubBtn = document.getElementById('btn-ind-bubbles');
    if (bubBtn && liqGrid && bubBtn.parentElement !== liqGrid) {
      bubBtn.textContent = 'Bolhas Live';
      liqGrid.appendChild(bubBtn);
    }

    var asyncStudioIds = [
      ['btn-clone-champion', 'Clonar Campeã'],
      ['btn-best-tf-finder', 'Melhor Timeframe'],
      ['btn-real-ml-audit', 'Cérebro ML 16D'],
      ['btn-supabase-trainer', 'Supabase ML'],
      ['btn-context-ml-router', 'Atlas Estratégias'],
      ['btn-quant-reality-check', 'Prova Real Quant'],
      ['eq-ptg-header-btn', 'Paper Bot Live']
    ];
    for (var i = 0; i < asyncStudioIds.length; i++) {
      var item = asyncStudioIds[i];
      var b = document.getElementById(item[0]);
      if (b && studioGrid && b.parentElement !== studioGrid) {
        studioGrid.appendChild(b);
      }
    }

    // Detecta barras flutuantes sobre o #chart-stage (ex: mover / linha / régua / Auto LTA/LTB / Força MTF)
    var stage = document.getElementById('chart-stage');
    if (stage) {
      var children = stage.children;
      for (var c = 0; c < children.length; c++) {
        var node = children[c];
        if (!node || node.nodeType !== 1) continue;
        var nid = node.id || '';
        if (nid === 'tv-chart-mount' || nid === 'heatmap-overlay-canvas' || nid === 'eq-liq-bubbles-canvas' ||
            nid === 'tv-ohlc-legend' || nid === 'chart-loading-pill' || nid === 'ai-verdict-pill' || nid === 'eassets-chart-hud') {
          continue;
        }
        var txt = (node.textContent || '').toLowerCase();
        if (txt.indexOf('mover') !== -1 || txt.indexOf('régua') !== -1 || txt.indexOf('regua') !== -1 ||
            txt.indexOf('lta/ltb') !== -1 || txt.indexOf('força mtf') !== -1) {
          node.classList.add('eq-floating-tool-docked');
        }
      }
    }

    countActiveChartLayers();
    if (structGrid) void structGrid;
  }

  function polishChartSidebarAndMobileDock() {
    // 1. Remove emojis das abas da gaveta lateral mantendo data-side-tab intacto
    var tabNames = { ai: 'Análise', chat: 'Copiloto', ml: 'Auditoria', walls: 'Liquidez', signals: 'Sinais', watchlist: 'Ativos' };
    var tabs = document.querySelectorAll('.side-tab-btn');
    for (var i = 0; i < tabs.length; i++) {
      var key = tabs[i].getAttribute('data-side-tab');
      if (key && tabNames[key]) tabs[i].textContent = tabNames[key];
    }

    // 2. Substitui emojis do dock inferior mobile por ícones SVG 1.5px monocromáticos
    var dockIcons = {
      ai: [SVG.spark, 'Análise'],
      chat: [SVG.chat, 'Copiloto'],
      walls: [SVG.book, 'Liquidez'],
      ml: [SVG.shield, 'Auditoria'],
      zen: [SVG.zen, 'Foco']
    };
    var dockBtns = document.querySelectorAll('#mobile-bottom-dock [data-mob-dock]');
    for (var j = 0; j < dockBtns.length; j++) {
      var dKey = dockBtns[j].getAttribute('data-mob-dock');
      if (dKey && dockIcons[dKey]) {
        dockBtns[j].innerHTML =
          '<span style="display:flex;align-items:center;justify-content:center;height:16px;">' + dockIcons[dKey][0] + '</span>' +
          '<span class="mt-0.5">' + dockIcons[dKey][1] + '</span>';
      }
    }

    // 3. Resumo Executivo Automático para a pilha de 12 análises (A1..A12) na gaveta
    var sidebar = document.getElementById('right-sidebar');
    if (sidebar && typeof MutationObserver !== 'undefined') {
      var compressA12IfPresent = function () {
        if (uiState.mutatingA12) return;
        ['side-panel-ml', 'side-panel-ai'].forEach(function (pid) {
          var panel = document.getElementById(pid);
          if (!panel || panel.querySelector('.eq-exec-a12-card')) return;

          var allBlocks = Array.from(panel.children);
          var a12Nodes = allBlocks.filter(function (el) {
            var t = (el.textContent || '').trim();
            return /^A([1-9]|1[0-2])\s*[·•\-]/.test(t);
          });
          if (a12Nodes.length < 6) return;

          uiState.mutatingA12 = true;
          try {
            var okCount = 0;
            a12Nodes.forEach(function (el) {
              var t = (el.textContent || '').toUpperCase();
              if (t.indexOf('OK') !== -1 && t.indexOf('VETO') === -1) okCount++;
              if (!uiState.a12Expanded) el.classList.add('eq-a12-item-hidden');
            });

            var ratio = okCount / a12Nodes.length;
            var segHtml = '';
            for (var s = 0; s < 5; s++) {
              var cls = ratio >= ((s + 1) / 5) ? 'is-ok' : (ratio >= 0.5 ? 'is-warn' : 'is-bad');
              segHtml += '<div class="eq-exec-bar-seg ' + cls + '"></div>';
            }

            var card = document.createElement('div');
            card.className = 'eq-exec-a12-card';
            card.innerHTML =
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
                '<span style="font-size:11px;font-weight:700;color:#fff;">Veredito Institucional</span>' +
                '<span style="font:700 11px \'JetBrains Mono\',monospace;color:' + (okCount === a12Nodes.length ? '#00ff88' : '#f59e0b') + ';">' + okCount + '/' + a12Nodes.length + ' Aprovados</span>' +
              '</div>' +
              '<div class="eq-exec-bars">' + segHtml + '</div>' +
              '<button type="button" class="eq-a12-toggle-btn" style="width:100%;height:28px;border-radius:8px;background:#141418;border:1px solid rgba(255,255,255,0.1);color:#d4d4d8;font-size:10.5px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;">' +
                '<span>' + (uiState.a12Expanded ? 'Recolher auditoria técnica' : 'Ver auditoria técnica (' + a12Nodes.length + ' itens)') + '</span>' + SVG.chev +
              '</button>';

            panel.insertBefore(card, a12Nodes[0]);
            var tBtn = card.querySelector('.eq-a12-toggle-btn');
            if (tBtn) {
              tBtn.onclick = function () {
                uiState.a12Expanded = !uiState.a12Expanded;
                a12Nodes.forEach(function (n) { n.classList.toggle('eq-a12-item-hidden', !uiState.a12Expanded); });
                tBtn.querySelector('span').textContent = uiState.a12Expanded
                  ? 'Recolher auditoria técnica'
                  : ('Ver auditoria técnica (' + a12Nodes.length + ' itens)');
              };
            }
          } finally {
            uiState.mutatingA12 = false;
          }
        });
      };

      new MutationObserver(compressA12IfPresent).observe(sidebar, { childList: true, subtree: true });
      compressA12IfPresent();
    }
  }

  function mountChartMinimalCockpit() {
    var appHeader = document.getElementById('app-header');
    if (!appHeader || document.getElementById('eq-chart-cockpit-v2')) return;

    var symForm = document.getElementById('sym-form');
    var hdrPrice = document.getElementById('hdr-price');
    var priceWrap = hdrPrice ? hdrPrice.parentElement : null;
    var btcBadge = document.getElementById('hdr-btc-badge');
    var tfBar = document.getElementById('tf-bar');
    var btnRunAi = document.getElementById('btn-run-ai');
    var btnToggleSidebar = document.getElementById('btn-toggle-sidebar');

    // Cria a barra única de 44px
    var cockpit = document.createElement('div');
    cockpit.id = 'eq-chart-cockpit-v2';

    var left = document.createElement('div');
    left.className="cx-instrument";
    left.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0;flex-shrink:0;';

    if (!IN_IFRAME) {
      var backLink = document.createElement('a');
      backLink.href = './index.html';
      backLink.className = 'eq-ht-btn eq-ht-btn-icon';
      backLink.title = 'Voltar ao Radar';
      backLink.textContent = '←';
      left.appendChild(backLink);
    }
    if (symForm) left.appendChild(symForm);
    if (priceWrap) {
      priceWrap.style.cssText = 'display:inline-flex;align-items:baseline;gap:5px;padding:0 6px;background:transparent;border:0;';
      left.appendChild(priceWrap);
    }
    if (btcBadge) left.appendChild(btcBadge);

    var center = document.createElement('div');
    center.style.cssText = 'display:flex;align-items:center;gap:6px;';

    // Seletor compacto de Timeframe no mobile + barra inline no desktop
    var isMobileViewport = window.innerWidth < 820;
    var btnTfMob = document.createElement('button');
    btnTfMob.id = 'eq-btn-tf-mobile';
    btnTfMob.type = 'button';
    btnTfMob.setAttribute('data-eq-pop-btn', '1');
    btnTfMob.className = 'eq-ht-btn';
    btnTfMob.style.display = isMobileViewport ? 'inline-flex' : 'none';
    btnTfMob.innerHTML = '<span id="eq-active-tf-lbl">15m</span>' + SVG.chev;
    var initialTf=new URLSearchParams(location.search).get('tf');
    var selectedTf=Array.from(tfBar?.querySelectorAll('[data-tf]')||[]).find(function(btn){
      return btn.dataset.tf===initialTf;
    });
    if(selectedTf)btnTfMob.querySelector('span').textContent=selectedTf.textContent;
    center.appendChild(btnTfMob);

    var popTf = document.createElement('div');
    popTf.id = 'eq-pop-tf';
    popTf.className = 'eq-ht-popover';
    popTf.style.width = 'auto';
    popTf.style.padding = '8px';
    document.body.appendChild(popTf);

    var placeTfBarByWidth = function () {
      if (!tfBar) return;
      if (window.innerWidth < 820) {
        btnTfMob.style.display = 'inline-flex';
        if (tfBar.parentElement !== popTf) popTf.appendChild(tfBar);
      } else {
        btnTfMob.style.display = 'none';
        if (tfBar.parentElement !== center) center.appendChild(tfBar);
      }
    };
    placeTfBarByWidth();
    window.addEventListener('resize', placeTfBarByWidth);

    btnTfMob.onclick = function () { togglePopover('eq-pop-tf', btnTfMob); };
    if (tfBar) {
      tfBar.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('button[data-tf]') : null;
        if (b) {
          var lbl = document.getElementById('eq-active-tf-lbl');
          if (lbl) lbl.textContent = b.textContent.trim();
          closeAllPopovers();
        }
      });
    }

    // Cluster Direito Minimalista: [Camadas] [✎] [Analisar] [◫] [⋯]
    var right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:5px;flex-shrink:0;';

    var btnLayers = document.createElement('button');
    btnLayers.id = 'eq-btn-layers';
    btnLayers.type = 'button';
    btnLayers.setAttribute('data-eq-pop-btn', '1');
    btnLayers.className = 'eq-ht-btn';
    btnLayers.title = 'Camadas de Liquidez, Piscinas 10x–50x, Bolhas & Estrutura';
    btnLayers.innerHTML = SVG.layers + '<span class="hidden sm:inline">Camadas</span><span id="eq-layers-cnt" class="eq-ht-dot-count">4</span>';
    right.appendChild(btnLayers);

    var btnDraw = document.createElement('button');
    btnDraw.id = 'eq-btn-draw';
    btnDraw.type = 'button';
    btnDraw.setAttribute('data-eq-pop-btn', '1');
    btnDraw.className = 'eq-ht-btn eq-ht-btn-icon';
    btnDraw.title = 'Ferramentas de Traçado, LTA/LTB, Régua & Zoom';
    btnDraw.innerHTML = SVG.pen;
    right.appendChild(btnDraw);

    if (btnRunAi) {
      btnRunAi.className = 'eq-ht-cta';
      btnRunAi.innerHTML = SVG.spark + '<span>IA</span>';
      right.appendChild(btnRunAi);
    }

    if (btnToggleSidebar) {
      btnToggleSidebar.className = 'eq-ht-btn eq-ht-btn-icon hidden lg:inline-flex';
      btnToggleSidebar.innerHTML = SVG.panel;
      right.appendChild(btnToggleSidebar);
    }

    var btnStudio = document.createElement('button');
    btnStudio.id = 'eq-btn-studio';
    btnStudio.type = 'button';
    btnStudio.setAttribute('data-eq-pop-btn', '1');
    btnStudio.className = 'eq-ht-btn eq-ht-btn-icon';
    btnStudio.title = 'Conexões Nuvem SSE, Caixa-Preta, Clonar Campeã & ML';
    btnStudio.innerHTML = SVG.dots;
    right.appendChild(btnStudio);

    cockpit.appendChild(left);
    cockpit.appendChild(center);
    cockpit.appendChild(right);

    // Constrói Popover 1: CAMADAS
    var popLayers = document.createElement('div');
    popLayers.id = 'eq-pop-layers';
    popLayers.className = 'eq-ht-popover';
    popLayers.innerHTML =
      '<div class="eq-ht-pop-sec">' +
        '<div class="eq-ht-pop-lbl">Liquidez &amp; Microestrutura</div>' +
        '<div id="eq-grid-layers-liq" class="eq-ht-grid-2"></div>' +
      '</div>' +
      '<div class="eq-ht-pop-sec">' +
        '<div class="eq-ht-pop-lbl">Estrutura &amp; Sinais</div>' +
        '<div id="eq-grid-layers-struct" class="eq-ht-grid-2"></div>' +
      '</div>' +
      '<details style="border-top:1px solid rgba(255,255,255,0.08);padding-top:8px;">' +
        '<summary style="font-size:11px;font-weight:600;color:#d4d4d8;cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;">' +
          '<span>Séries HFT por Vela (11 indicadores)</span>' + SVG.chev +
        '</summary>' +
        '<div id="eq-hft-drawer-slot" style="padding-top:8px;"></div>' +
      '</details>';
    document.body.appendChild(popLayers);

    var liqGrid = document.getElementById('eq-grid-layers-liq');
    var structGrid = document.getElementById('eq-grid-layers-struct');
    var hftSlot = document.getElementById('eq-hft-drawer-slot');

    [['btn-ind-liq', 'Heatmap Book'], ['btn-ind-flow', 'Fluxo OI × LSR'], ['sel-min-wall', null]].forEach(function (pair) {
      var el = cleanButtonText(pair[0], pair[1]);
      if (el && liqGrid) liqGrid.appendChild(el);
    });

    [['btn-ind-ema', 'EMAs 9 / 21'], ['btn-ind-wyckoff', 'Caixa Wyckoff'], ['btn-ind-flip', 'Ignição 1m'], ['btn-ind-ai', null], ['btn-auto-snap', 'Auto-Escala']].forEach(function (pair) {
      var el = cleanButtonText(pair[0], pair[1]);
      if (el && structGrid) structGrid.appendChild(el);
    });

    var easDrawer = document.getElementById('eassets-drawer');
    if (easDrawer && hftSlot) {
      easDrawer.classList.remove('hidden');
      easDrawer.style.borderTop = '0';
      hftSlot.appendChild(easDrawer);
    }

    popLayers.addEventListener('click', function () {
      setTimeout(countActiveChartLayers, 40);
    });

    // Constrói Popover 2: FERRAMENTAS DE DESENHO & ESCALA
    var popDraw = document.createElement('div');
    popDraw.id = 'eq-pop-draw';
    popDraw.className = 'eq-ht-popover';
    popDraw.style.width = '240px';
    popDraw.innerHTML =
      '<div class="eq-ht-pop-sec">' +
        '<div class="eq-ht-pop-lbl">Traçado &amp; LTA/LTB no Gráfico</div>' +
        '<button id="eq-toggle-float-tools" type="button" class="eq-ht-btn" style="width:100%;justify-content:space-between;">' +
          '<span>Mostrar Barra de Traçado</span><strong id="eq-float-state">OFF</strong>' +
        '</button>' +
      '</div>' +
      '<div class="eq-ht-pop-sec">' +
        '<div class="eq-ht-pop-lbl">Escala &amp; Zoom</div>' +
        '<div id="eq-draw-zoom-slot" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;"></div>' +
      '</div>';
    document.body.appendChild(popDraw);

    var zoomSlot = document.getElementById('eq-draw-zoom-slot');
    ['btn-zoom-in', 'btn-zoom-out', 'btn-zoom-reset'].forEach(function (zid) {
      var zb = document.getElementById(zid);
      if (zb && zoomSlot) {
        zb.className = 'eq-ht-btn';
        zoomSlot.appendChild(zb);
      }
    });

    document.getElementById('eq-toggle-float-tools').onclick = function () {
      uiState.drawToolsVisible = !uiState.drawToolsVisible;
      document.body.classList.toggle('eq-draw-tools-on', uiState.drawToolsVisible);
      btnDraw.classList.toggle('is-active', uiState.drawToolsVisible);
      var stLbl = document.getElementById('eq-float-state');
      if (stLbl) stLbl.textContent = uiState.drawToolsVisible ? 'ON' : 'OFF';
      closeAllPopovers();
    };

    // Constrói Popover 3: STUDIO & CONEXÕES
    var popStudio = document.createElement('div');
    popStudio.id = 'eq-pop-studio';
    popStudio.className = 'eq-ht-popover';
    popStudio.innerHTML =
      '<div class="eq-ht-pop-sec">' +
        '<div class="eq-ht-pop-lbl">Sincronia &amp; Dados</div>' +
        '<div id="eq-grid-studio-data" class="eq-ht-grid-2"></div>' +
      '</div>' +
      '<div class="eq-ht-pop-sec">' +
        '<div class="eq-ht-pop-lbl">Laboratório IA &amp; Execução</div>' +
        '<div id="eq-grid-studio-tools" class="eq-ht-grid-2"></div>' +
      '</div>';
    document.body.appendChild(popStudio);

    var dataGrid = document.getElementById('eq-grid-studio-data');
    var toolsGrid = document.getElementById('eq-grid-studio-tools');

    ['btn-cloud-sync', 'btn-auto-pull-tl', 'btn-open-eassets-paste', 'btn-refresh'].forEach(function (did) {
      var el = document.getElementById(did);
      if (el && dataGrid) {
        if (did === 'btn-refresh') el.textContent = 'Atualizar Gráfico';
        dataGrid.appendChild(el);
      }
    });

    ['btn-open-ai-chat', 'btn-open-ml-tab', 'btn-zen-mode'].forEach(function (tid) {
      var el = document.getElementById(tid);
      if (el && toolsGrid) {
        el.classList.remove('hidden', 'sm:inline-flex');
        if (tid === 'btn-open-ai-chat') el.textContent = 'Copiloto IA';
        if (tid === 'btn-open-ml-tab') el.textContent = 'Inspetor ML Vela';
        if (tid === 'btn-zen-mode') el.textContent = 'Tela Cheia (Zen)';
        toolsGrid.appendChild(el);
      }
    });

    btnLayers.onclick = function () { adoptDynamicChartButtons(); togglePopover('eq-pop-layers', btnLayers); };
    btnDraw.onclick = function () { adoptDynamicChartButtons(); togglePopover('eq-pop-draw', btnDraw); };
    btnStudio.onclick = function () { adoptDynamicChartButtons(); togglePopover('eq-pop-studio', btnStudio); };

    // Oculta as sobras vazias do <header id="app-header"> original e insere a barra única 44px no lugar
    Array.from(appHeader.children).forEach(function (ch) {
      ch.style.display = 'none';
    });
    appHeader.style.padding = '0';
    appHeader.style.border = '0';
    if(document.body.dataset.cx==="chart"){
      var heading=document.createElement("div");
      heading.className="cx-chart-heading";
      heading.innerHTML="<span>Workspace</span> / <strong>Gráfico e estrutura</strong>";
      var connection=document.getElementById("chart-connection-status");
      if(connection)heading.appendChild(connection);
      appHeader.appendChild(heading);
    }
    appHeader.appendChild(cockpit);

    polishChartSidebarAndMobileDock();
    adoptDynamicChartButtons();
    setTimeout(adoptDynamicChartButtons, 650);
    setTimeout(adoptDynamicChartButtons, 1800);
    setTimeout(function () {
      try { window.dispatchEvent(new Event('resize')); } catch (_) {}
    }, 120);
  }

  /* =========================================================================
   * 4. SHELL HIGH-TICKET PARA RADAR (index.html) & LAB IA (backtest.html)
   * ========================================================================= */
  function polishIndexTabsAndCards() {
    var cleanTabs = {
      top10: 'Radar Principal',
      scanner: 'Scanner 500+',
      report: 'Dossiê 12 Pts',
      risk: 'Risco & Bot'
    };
    var navBtns = document.querySelectorAll('button.nav-tab-btn[data-tab]');
    for (var i = 0; i < navBtns.length; i++) {
      var b = navBtns[i];
      var k = b.getAttribute('data-tab');
      if (k === 'top10') b.textContent = cleanTabs.top10;
      else if (k === 'scanner') {
        var cntSpan = document.getElementById('navCountBadge');
        b.innerHTML = 'Scanner <span style="opacity:.65">(' + (cntSpan ? cntSpan.outerHTML : '0') + ')</span>';
      } else if (k === 'report') {
        var symSpan = document.getElementById('navSelectedSym');
        b.innerHTML = 'Dossiê <span style="opacity:.65">(' + (symSpan ? symSpan.outerHTML : '--') + ')</span>';
      } else if (k === 'risk') {
        var posSpan = document.getElementById('navOpenPosCount');
        b.innerHTML = 'Risco &amp; Bot <span style="opacity:.65">(' + (posSpan ? posSpan.outerHTML : '0') + ')</span>';
      }
    }
  }

  function mountStandardPageShell() {
    if (document.getElementById(HEADER_ID)) return;

    var origHeader = null;
    var headers = document.querySelectorAll('header');
    for (var i = 0; i < headers.length; i++) {
      if (headers[i].id !== HEADER_ID) { origHeader = headers[i]; break; }
    }

    var navItems = [
      { key: 'index', label: 'Radar', href: './index.html' },
      { key: 'chart', label: 'Gráfico', href: './chart.html' },
      { key: 'desk', label: 'Desk 24/7', href: './desk.html', badge: true },
      { key: 'backtest', label: 'Lab IA', href: './backtest.html' }
    ];

    var navHtml = navItems.map(function (it) {
      var bHtml = it.badge ? '<span id="eq-uh-db-badge" class="eq-ht-live-cnt">0</span>' : '';
      if (it.key === PAGE.key) return '<span class="is-active">' + it.label + bHtml + '</span>';
      return '<a href="' + it.href + '">' + it.label + bHtml + '</a>';
    }).join('');

    var topBar = document.createElement('header');
    topBar.id = HEADER_ID;
    topBar.innerHTML =
      '<div class="eq-ht-bar">' +
        '<div style="display:flex;align-items:center;gap:14px;min-width:0;">' +
          (IN_IFRAME ? '' : '<a href="./index.html" class="eq-ht-brand"><span class="eq-ht-mark"><span class="eq-ht-mark-dot"></span></span><span>ENCRYPTOS</span></a>') +
          '<nav class="eq-ht-nav" aria-label="Ambientes">' + navHtml + '</nav>' +
          '<span id="eq-uh-subtitle" style="font:600 11px \'JetBrains Mono\',monospace;color:#8e8e95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
          '<a href="./signals-db.html" class="eq-ht-btn" style="text-decoration:none;">Histórico DB</a>' +
          (origHeader ? '<button id="eq-uh-toggle-btn" type="button" class="eq-ht-btn" aria-expanded="false">' + SVG.dots + '<span>Studio</span></button>' : '') +
        '</div>' +
      '</div>';

    document.body.insertBefore(topBar, document.body.firstChild);

    if (origHeader) {
      var drawer = document.createElement('div');
      drawer.id = DRAWER_ID;
      drawer.className = 'is-collapsed';
      origHeader.style.position = 'static';
      origHeader.style.background = 'transparent';
      origHeader.style.borderBottom = '0';
      drawer.appendChild(origHeader);
      topBar.insertAdjacentElement('afterend', drawer);

      var savedOpen = Boolean(lsGet('eq_uh_drawer_open_v2_' + PAGE.key, false));
      setDrawerOpen(savedOpen, false);

      var tBtn = document.getElementById('eq-uh-toggle-btn');
      if (tBtn) {
        tBtn.onclick = function () {
          setDrawerOpen(!drawer.classList.contains('is-expanded'), true);
        };
      }
    }

    if (PAGE.key === 'index') polishIndexTabsAndCards();
  }

  function setDrawerOpen(isOpen, persist) {
    if (PAGE.key === 'chart') {
      var studioBtn = document.getElementById('eq-btn-studio');
      if (isOpen) togglePopover('eq-pop-studio', studioBtn);
      else closeAllPopovers();
      return;
    }
    var drawer = document.getElementById(DRAWER_ID);
    var btn = document.getElementById('eq-uh-toggle-btn');
    if (!drawer || !btn) return;
    drawer.classList.toggle('is-expanded', Boolean(isOpen));
    drawer.classList.toggle('is-collapsed', !isOpen);
    btn.classList.toggle('is-active', Boolean(isOpen));
    btn.setAttribute('aria-expanded', String(Boolean(isOpen)));
    if (persist) lsSet('eq_uh_drawer_open_v2_' + PAGE.key, Boolean(isOpen));
  }

  async function refreshLiveBadgesAndBtc() {
    var subEl = document.getElementById('eq-uh-subtitle');
    var btcPxEl = document.getElementById('btcLivePriceHeader') || document.getElementById('btc-price-pill');
    var btcRegEl = document.getElementById('btcRegimeBadge') || document.getElementById('btc-regime-pill');
    if (subEl && btcPxEl && btcPxEl.textContent && btcPxEl.textContent.trim() !== '$--') {
      var reg = btcRegEl ? btcRegEl.textContent.trim() : '';
      subEl.textContent = 'BTC ' + btcPxEl.textContent.trim() + (reg && reg !== '--' ? (' · ' + reg) : '');
    }

    var badge = document.getElementById('eq-uh-db-badge');
    if (!badge) return;
    try {
      var fb = lsGet('eq_cloud_sync_cfg_v1', {}) || {};
      var url = String(fb.dbUrl || fb.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
      var sec = String(fb.authSecret || fb.secret || '').trim();
      var authQ = sec ? ('?auth=' + encodeURIComponent(sec)) : '';
      var res = await fetch(url + '/encryptos_v5/telegram_cloud_state/watching.json' + authQ, { cache: 'no-store' });
      if (!res.ok) return;
      var w = await res.json();
      var count = (w && typeof w === 'object') ? Object.keys(w).length : 0;
      badge.textContent = String(count);
      badge.style.display = count > 0 ? 'inline-block' : 'none';
    } catch (_) {}
  }

  function boot() {
    if (IN_IFRAME) document.body.classList.add('eq-in-iframe');
    injectHighTicketStyles();
    bindGlobalDismiss();

    if (PAGE.key === 'chart') {
      mountChartMinimalCockpit();
    } else {
      mountStandardPageShell();
    }

    var dup = document.getElementById('eq-btn-signals-db-shortcut');
    if (dup) dup.remove();

    refreshLiveBadgesAndBtc();
    setInterval(refreshLiveBadgesAndBtc, 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.EncryptosUnifiedHeader = {
    VERSION: VERSION,
    openOptions: function () { setDrawerOpen(true, true); },
    closeOptions: function () { setDrawerOpen(false, true); },
    toggleOptions: function () {
      if (PAGE.key === 'chart') {
        togglePopover('eq-pop-studio', document.getElementById('eq-btn-studio'));
      } else {
        var d = document.getElementById(DRAWER_ID);
        if (d) setDrawerOpen(!d.classList.contains('is-expanded'), true);
      }
    },
    openLayers: function () { togglePopover('eq-pop-layers', document.getElementById('eq-btn-layers')); },
    openStudio: function () { togglePopover('eq-pop-studio', document.getElementById('eq-btn-studio')); }
  };
})();

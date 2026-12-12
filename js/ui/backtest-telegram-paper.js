/**
 * ENCRYPTOS QUANT v5 — PONTE UNIFICADA PAPER BOT & BOT TELEGRAM NUVEM (ESCADA 0–4)
 * Arquivo Oficial: js/ui/backtest-telegram-paper.js (v2.2.0)
 * Padrão UMD / IIFE Zero-Build • 100% Compatível com Safari iOS (iPhone), Desktop & Node.js 20 VM
 *
 * O que este módulo conecta sem quebrar nenhum HTML:
 *  1. Elimina o erro 404 no rodapé do index.html e do backtest.html;
 *  2. Expõe o gatilho oficial #eq-tgp-tab-paper acionado pelo Action Sheet (•••) do mobile.html;
 *  3. Sincroniza em tempo real o Bot Telegram Nuvem 24/7 (/encryptos_v5/telegram_cloud_state,
 *     telegram_cloud_config e desk_live_radar) com controle direto BOT TG: TRUE / PAUSED,
 *     fechamento remoto de posições e Ping de teste no Telegram;
 *  4. Exibe a Escada de Surf 0–4 pós-0,15% de custos reais roundtrip:
 *     [0] Raiz / Entrada -> [1] 0x0 Pós-Custos -> [2] Parcial 25% -> [3] Surf 15m/1h -> [4] Vácuo/Topo;
 *  5. Integra-se automaticamente ao js/core/paperbot-telegram-live.js e à ponte eq5_pending_4d_order
 *     para simular ordens enviadas do Backtest em Lote, Supergráfico Pro ou Terminal.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosTelegramPaper = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
  'use strict';

  var VERSION = '2.2.0';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var LOCAL_POS_KEY = 'eq5_paperbot_live_positions_v1';
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';
  var PANEL_PREF_KEY = 'eq5_tgp_panel_pref_v22';
  var STYLE_ID = 'eq-tgp-stealth-style-v22';
  var ROUNDTRIP_COST_PCT = 0.15; // 0,10% Taker ida/volta + 0,05% slippage

  var LADDER_STEPS = [
    { step: 0, short: 'E0 · Raiz', label: 'Entrada na Raiz (Stop Estrutural)' },
    { step: 1, short: 'E1 · 0x0', label: 'Break-Even Real Travado (+0,15%)' },
    { step: 2, short: 'E2 · Parcial', label: 'Parcial 25% Realizada + Lote Livre' },
    { step: 3, short: 'E3 · Surf', label: 'Surf Institucional 15m/1h em Onda' },
    { step: 4, short: 'E4 · Vácuo', label: 'Vácuo de Liquidez / Stop Apertado' }
  ];

  var state = {
    open: false,
    activeSubTab: 'cloud', // 'cloud' | 'local' | 'history'
    pageType: 'other',
    tgConfig: null,
    tgState: null,
    radar: null,
    livePrices: {},
    busy: false,
    lastSyncTs: 0
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE • ZERO ALERT/CONFIRM)
   * ========================================================================= */
  function lsGet(key, fb) {
    try {
      if (!root || !root.localStorage) return fb;
      var raw = root.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function lsSet(key, val) {
    try {
      if (root && root.localStorage) {
        root.localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function num(v, fb) {
    var fallback = fb === undefined ? 0 : fb;
    if (Array.isArray(v)) {
      if (!v.length) return fallback;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : fallback;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : fallback;
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, d, suf) {
    var dec = d === undefined ? 1 : d;
    var suffix = suf === undefined ? '%' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(dec) + suffix;
  }

  function roeClass(roe) {
    var r = Number(roe) || 0;
    if (r >= 20) return 'sem-great';
    if (r >= 2) return 'sem-good';
    if (r > -2) return 'sem-neutral';
    if (r > -8) return 'sem-warn';
    return 'sem-bad';
  }

  function notifyToast(msg, tone) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('eq-tgp-toast');
    if (!el && document.body) {
      el = document.createElement('div');
      el.id = 'eq-tgp-toast';
      el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:9999;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.82);pointer-events:none;transition:opacity .2s;max-width:90vw;';
      document.body.appendChild(el);
    }
    if (!el) return;
    el.style.borderColor = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.style.color = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el.__tm);
    el.__tm = setTimeout(function () { el.style.opacity = '0'; }, 3000);
  }

  /* =========================================================================
   * 2. CÁLCULO DETERMINÍSTICO DA ESCADA DE SURF 0–4 (PÓS-0,15% CUSTOS)
   * ========================================================================= */
  function computeLadderStage(pos, curPrice, leverage) {
    var entry = num(pos && pos.entry, 0);
    var px = num(curPrice, entry);
    var lev = Math.max(1, num((pos && pos.leverage) || leverage, 10));
    var side = String((pos && pos.side) || 'LONG').toUpperCase();
    var rawPct = entry > 0
      ? (side === 'SHORT' ? ((entry - px) / entry) * 100 : ((px - entry) / entry) * 100)
      : 0;
    var remWeight = Number.isFinite(Number(pos && pos.remWeight)) ? Number(pos.remWeight) : (pos && pos.partialDone ? 0.75 : 1.0);
    var realizedRoe = num(pos && pos.realizedRoePct, 0);
    var netRoePct = Number((realizedRoe + remWeight * ((rawPct - ROUNDTRIP_COST_PCT) * lev)).toFixed(1));

    var stage = 0;
    if (pos && (pos.vacWarned || pos.vacuumTightened)) {
      stage = 4;
    } else if (pos && (pos.partialTaken || pos.partialDone) && (rawPct >= 4.0 || netRoePct >= 35)) {
      stage = 3;
    } else if (pos && (pos.partialTaken || pos.partialDone)) {
      stage = 2;
    } else if (pos && pos.beLocked) {
      stage = 1;
    }

    var meta = LADDER_STEPS[stage] || LADDER_STEPS[0];
    return {
      stage: stage,
      shortLabel: meta.short,
      fullLabel: meta.label,
      rawMovePct: Number(rawPct.toFixed(2)),
      netRoePct: netRoePct,
      curPrice: px,
      leverage: lev,
      remPct: Math.round(remWeight * 100)
    };
  }

  /* =========================================================================
   * 3. CLIENTE FIREBASE RTDB (LEITURA E COMANDOS REMOTOS DA NUVEM)
   * ========================================================================= */
  function getFbConn() {
    var c = lsGet(CLOUD_CFG_KEY, {}) || {};
    var url = String(c.dbUrl || c.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) {
      url = DEFAULT_FB_URL;
    }
    var sec = String(c.authSecret || c.secret || c.auth || '').trim();
    return { url: url, sec: sec };
  }

  async function fbRequest(node, method, body) {
    if (typeof fetch !== 'function') return null;
    var conn = getFbConn();
    var authQ = conn.sec ? ('?auth=' + encodeURIComponent(conn.sec)) : '';
    var clean = String(node || '').replace(/^\/+/, '');
    try {
      var opts = {
        method: method || 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      };
      if (body !== undefined && body !== null && opts.method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      var res = await fetch(conn.url + '/encryptos_v5/' + clean + '.json' + authQ, opts);
      if (!res.ok) return { __httpError: res.status };
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  function isCloudBotPaused() {
    if (state.tgConfig && typeof state.tgConfig.paused === 'boolean') return state.tgConfig.paused;
    if (state.tgConfig && typeof state.tgConfig.botActive === 'boolean') return !state.tgConfig.botActive;
    if (state.radar && typeof state.radar.paused === 'boolean') return state.radar.paused;
    return false;
  }

  function extractPricesFromBatch(std) {
    if (!std || typeof std !== 'object') return;
    var coins = std.coins || std.data || {};
    Object.keys(coins).forEach(function (k) {
      var p = num(coins[k] && (coins[k].price || coins[k]['price:1m']), 0);
      if (p > 0) state.livePrices[k.toUpperCase()] = p;
    });
    var mat = std.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows) {
      var pIdx = mat.cols.indexOf('p');
      if (pIdx >= 0) {
        Object.keys(mat.rows).forEach(function (k) {
          var r = mat.rows[k];
          if (Array.isArray(r) && num(r[pIdx], 0) > 0) {
            var sy = k.toUpperCase().endsWith('USDT') ? k.toUpperCase() : (k.toUpperCase() + 'USDT');
            state.livePrices[sy] = num(r[pIdx], 0);
          }
        });
      }
    }
  }

  async function syncCloudPaperState(manual) {
    if (state.busy) return;
    state.busy = true;
    try {
      var latestMem = root.__ENCRYPTOS_CLOUD_LATEST__ || (root.EncryptosCloudSync && root.EncryptosCloudSync.getLatestBatch && root.EncryptosCloudSync.getLatestBatch());
      if (latestMem) extractPricesFromBatch(latestMem);

      var res = await Promise.all([
        fbRequest('telegram_cloud_state', 'GET'),
        fbRequest('telegram_cloud_config', 'GET'),
        fbRequest('desk_live_radar', 'GET'),
        Object.keys(state.livePrices).length ? Promise.resolve(null) : fbRequest('standardized_latest', 'GET')
      ]);

      if (res[0] && !res[0].__httpError) state.tgState = res[0];
      if (res[1] && !res[1].__httpError) state.tgConfig = res[1];
      if (res[2] && !res[2].__httpError) state.radar = res[2];
      if (res[3] && !res[3].__httpError) extractPricesFromBatch(res[3]);

      state.lastSyncTs = Date.now();
      updateShortcutBadges();
      renderPanelDom();
      if (manual) notifyToast('☁️ Paper Bot & Bot Telegram Nuvem sincronizados!', 'ok');
    } finally {
      state.busy = false;
    }
  }

  async function toggleCloudBotStatus() {
    var nextPaused = !isCloudBotPaused();
    var patch = {
      paused: nextPaused,
      enabled: !nextPaused,
      botActive: !nextPaused,
      updatedFromPaperBridgeAt: Date.now()
    };
    var r = await fbRequest('telegram_cloud_config', 'PATCH', patch);
    if (!r || r.__httpError) {
      notifyToast('❌ Permissão negada no Firebase (configure o Secret no botão ☁️ Nuvem).', 'err');
      return;
    }
    state.tgConfig = Object.assign({}, state.tgConfig || {}, patch);
    updateShortcutBadges();
    renderPanelDom();
    notifyToast(nextPaused ? '🟠 Bot Telegram PAUSADO na nuvem.' : '🟢 Bot Telegram ATIVADO (STATUS: TRUE em até 20s)!', nextPaused ? 'warn' : 'ok');
  }

  async function sendRemoteBotCommand(action, symbol) {
    var cmd = {
      id: 'tgp_' + Date.now(),
      action: action,
      symbol: symbol || '',
      ts: Date.now()
    };
    var r = await fbRequest('telegram_cloud_config', 'PATCH', { manualCommand: cmd });
    if (!r || r.__httpError) {
      notifyToast('❌ Falha ao enviar comando ao Firebase (verifique Auth Secret).', 'err');
      return;
    }
    notifyToast('📡 Comando ' + action + (symbol ? ' (' + symbol + ')' : '') + ' enviado ao Bot na nuvem!', 'ok');
    setTimeout(function () { syncCloudPaperState(false); }, 4000);
  }

  /* =========================================================================
   * 4. ESTILOS STEALTH CARBONO & MONTAGEM NÃO-DESTRUTIVA NO DOM
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.eq-tgp-wrap{background:linear-gradient(180deg,rgba(16,16,20,.97) 0%,rgba(10,10,12,.99) 100%);border:1px solid #232329;border-radius:16px;padding:14px;font-family:"JetBrains Mono",monospace;font-variant-numeric:tabular-nums;box-shadow:0 10px 28px rgba(0,0,0,.5)}',
      '.eq-tgp-ladder{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin-top:6px}',
      '.eq-tgp-step{height:6px;border-radius:99px;background:#1c1c22;transition:background .2s}',
      '.eq-tgp-step.is-on{background:#00ff88;box-shadow:0 0 8px rgba(0,255,136,.4)}',
      '.eq-tgp-step.is-vac{background:#f97316;box-shadow:0 0 8px rgba(249,115,22,.45)}',
      '.eq-tgp-btn{height:30px;padding:0 10px;border-radius:9px;border:1px solid #32323b;background:#141418;color:#e4e4e7;font:700 11px "JetBrains Mono",monospace;display:inline-flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap}',
      '.eq-tgp-btn:hover{background:#232329;color:#fff}',
      '.eq-tgp-btn.is-active{background:#ffffff;color:#050506;border-color:#ffffff;font-weight:800}',
      '.eq-tgp-btn.is-green{background:rgba(0,255,136,.14);color:#00ff88;border-color:rgba(0,255,136,.45)}',
      '.eq-tgp-btn.is-warn{background:rgba(249,115,22,.15);color:#f97316;border-color:rgba(249,115,22,.45)}',
      '.eq-tgp-btn.is-bad{background:rgba(255,30,66,.14);color:#ff1e42;border-color:rgba(255,30,66,.42)}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureLocalPaperEngineLoaded() {
    if (typeof document === 'undefined') return;
    if (root.EncryptosPaperTelegram || document.querySelector('script[src*="paperbot-telegram-live.js"]')) return;
    var sc = document.createElement('script');
    sc.src = './js/core/paperbot-telegram-live.js?v=1.0.0';
    sc.async = true;
    (document.head || document.documentElement).appendChild(sc);
  }

  function getOpenCounts() {
    var cloudOpen = state.tgState && state.tgState.watching ? Object.keys(state.tgState.watching).length : 0;
    var locData = (root.EncryptosPaperTelegram && root.EncryptosPaperTelegram.getState && root.EncryptosPaperTelegram.getState()) || lsGet(LOCAL_POS_KEY, null);
    var localOpen = locData && Array.isArray(locData.openPositions) ? locData.openPositions.length : 0;
    return { cloud: cloudOpen, local: localOpen, total: cloudOpen + localOpen };
  }

  function updateShortcutBadges() {
    if (typeof document === 'undefined') return;
    var cnts = getOpenCounts();
    var paused = isCloudBotPaused();
    var btn = document.getElementById('eq-tgp-tab-paper');
    if (btn) {
      btn.innerHTML = '<span>' + (paused ? '🟠' : '🤖') + ' Paper &amp; Bot TG</span>' +
        '<span style="padding:0 6px;border-radius:99px;background:' + (cnts.total > 0 ? 'rgba(0,255,136,.18)' : '#232329') + ';color:' + (cnts.total > 0 ? '#00ff88' : '#a1a1aa') + ';font-size:10px;">' + cnts.total + '</span>';
    }
    var navCnt = document.getElementById('navOpenPosCount');
    if (navCnt && cnts.total > 0 && Number(navCnt.textContent) === 0) {
      navCnt.textContent = String(cnts.total);
    }
  }

  function openAndFocusPanel() {
    if (typeof document === 'undefined') return;
    state.open = true;
    lsSet(PANEL_PREF_KEY, { open: true, subTab: state.activeSubTab });

    if (state.pageType === 'index' && typeof root.switchMainTab === 'function') {
      root.switchMainTab('risk');
    }

    renderPanelDom();
    var host = document.getElementById('eq-tgp-host-section');
    if (host && typeof host.scrollIntoView === 'function') {
      setTimeout(function () {
        host.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 90);
    }
    syncCloudPaperState(false);
  }

  function mountDomHosts() {
    if (typeof document === 'undefined') return;
    injectStyles();
    ensureLocalPaperEngineLoaded();

    var path = '';
    try { path = String((root.location && root.location.pathname) || '').toLowerCase(); } catch (_) {}
    var isBacktest = path.indexOf('backtest') !== -1 || Boolean(document.getElementById('btn-start-batch'));
    var isIndex = !isBacktest && Boolean(document.getElementById('view-risk'));
    state.pageType = isBacktest ? 'backtest' : (isIndex ? 'index' : 'other');

    var savedPref = lsGet(PANEL_PREF_KEY, null);
    if (savedPref && typeof savedPref.open === 'boolean') state.open = savedPref.open;
    else state.open = isIndex; // Na aba Guardião do index.html já abre visível; no backtest abre sob demanda
    if (savedPref && savedPref.subTab) state.activeSubTab = savedPref.subTab;

    // 1. Injeta o botão oficial #eq-tgp-tab-paper (usado também pelo mobile.html!)
    if (!document.getElementById('eq-tgp-tab-paper')) {
      var tBtn = document.createElement('button');
      tBtn.id = 'eq-tgp-tab-paper';
      tBtn.type = 'button';
      tBtn.className = 'eq-tgp-btn is-green shrink-0';
      tBtn.title = 'Abrir Painel Paper Bot & Bot Telegram Nuvem (Escada 0–4)';
      tBtn.onclick = function () {
        if (state.pageType === 'backtest' && state.open) {
          var h = document.getElementById('eq-tgp-host-section');
          var rect = h ? h.getBoundingClientRect() : null;
          if (rect && rect.top >= 0 && rect.top <= 260) {
            state.open = false;
            lsSet(PANEL_PREF_KEY, { open: false, subTab: state.activeSubTab });
            renderPanelDom();
            return;
          }
        }
        openAndFocusPanel();
      };

      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions');
      var vaultBtn = document.getElementById('btn-open-vault');
      var cloudBtn = document.getElementById('btn-cloud-sync');

      if (uhActions) {
        uhActions.insertBefore(tBtn, uhActions.firstChild);
      } else if (vaultBtn && vaultBtn.parentElement) {
        vaultBtn.parentElement.insertBefore(tBtn, vaultBtn);
      } else if (cloudBtn && cloudBtn.parentElement) {
        cloudBtn.insertAdjacentElement('afterend', tBtn);
      }
    }

    // 2. Cria o container do painel Stealth Carbono na posição ideal de cada tela
    if (!document.getElementById('eq-tgp-host-section')) {
      var sec = document.createElement('section');
      sec.id = 'eq-tgp-host-section';
      if (isIndex) {
        var viewRisk = document.getElementById('view-risk');
        var openPosWrap = document.getElementById('openPositionsContainer');
        var openPosCard = openPosWrap ? openPosWrap.closest('.hud-surface') : null;
        if (viewRisk && openPosCard) {
          viewRisk.insertBefore(sec, openPosCard);
        } else if (viewRisk) {
          viewRisk.appendChild(sec);
        }
      } else {
        var mainEl = document.querySelector('main');
        if (mainEl) {
          var secondChild = mainEl.children[1] || mainEl.firstChild;
          mainEl.insertBefore(sec, secondChild);
        }
      }
    }

    updateShortcutBadges();
    renderPanelDom();
  }

  /* =========================================================================
   * 5. RENDERIZAÇÃO COMPLETA (NUVEM + ESCADA 0–4 + PAPER LOCAL + HISTÓRICO)
   * ========================================================================= */
  function renderLadderBar(stage) {
    var html = '<div class="eq-tgp-ladder">';
    for (var i = 0; i <= 4; i++) {
      var cls = i <= stage ? (stage === 4 && i === 4 ? ' is-vac' : ' is-on') : '';
      html += '<div class="eq-tgp-step' + cls + '" title="' + esc(LADDER_STEPS[i].label) + '"></div>';
    }
    html += '</div>';
    return html;
  }

  function renderCloudPositionsHtml() {
    var watching = (state.tgState && state.tgState.watching) || {};
    var syms = Object.keys(watching);
    var cfgLev = num(state.tgConfig && state.tgConfig.leverage, 10);

    if (!syms.length) {
      var q = (state.radar && Array.isArray(state.radar.scannedQueue)) ? state.radar.scannedQueue.slice(0, 4) : [];
      var qTxt = q.length
        ? 'Vigiando na Raiz agora: ' + q.map(function (x) { return x.symbol + ' (' + (x.phase || 'F2') + ' · ' + (x.score || 0) + 'pt)'; }).join(' · ')
        : 'Bot em vigília 24/7 aguardando gatilho limpo na Raiz (F3/F4 + 12 Agentes).';
      return '<div style="padding:14px;border-radius:12px;background:#050506;border:1px solid #232329;color:#8a8a95;font-size:11px;line-height:1.5;">' +
        '<strong style="color:#f4f4f5;display:block;margin-bottom:3px;">🌊 Nenhuma posição aberta na nuvem neste instante</strong>' +
        esc(qTxt) + '</div>';
    }

    return '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:10px;">' +
      syms.map(function (sym) {
        var w = watching[sym] || {};
        var curPx = state.livePrices[sym] || num(w.lastPrice, w.entry);
        var lad = computeLadderStage(w, curPx, cfgLev);
        var sideBadge = w.side === 'SHORT' ? 'badge-bad' : 'badge-great';

        return '<div style="background:#050506;border:1px solid #232329;border-radius:13px;padding:11px;display:flex;flex-direction:column;gap:7px;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
            '<div style="display:flex;align-items:center;gap:6px;min-width:0;">' +
              '<strong style="color:#fff;font-size:13px;">' + esc(sym) + '</strong>' +
              '<span class="' + sideBadge + '" style="padding:1px 6px;border-radius:6px;font-size:9.5px;font-weight:800;">' + esc(w.side || 'LONG') + ' ' + lad.leverage + 'x</span>' +
              '<span style="padding:1px 6px;border-radius:6px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-size:9.5px;font-weight:700;">' + esc(w.subBotId || 'G1') + '</span>' +
            '</div>' +
            '<strong class="' + roeClass(lad.netRoePct) + '" style="font-size:13.5px;font-weight:800;">' + fmtSigned(lad.netRoePct, 1, '% ROE') + '</strong>' +
          '</div>' +

          '<div style="display:flex;justify-content:space-between;font-size:10.5px;color:#a1a1aa;">' +
            '<span>Ent <strong style="color:#fff;">$' + fmtPx(w.entry) + '</strong> ➔ <strong style="color:#fff;">$' + fmtPx(lad.curPrice) + '</strong></span>' +
            '<span>Stop <strong class="sem-bad">$' + fmtPx(w.stop) + '</strong></span>' +
          '</div>' +

          '<div>' +
            '<div style="display:flex;justify-content:space-between;font-size:9.8px;color:#8a8a95;">' +
              '<strong style="color:#00ff88;">🪜 ' + esc(lad.shortLabel) + ' — ' + esc(lad.fullLabel) + '</strong>' +
              '<span>Lote ' + lad.remPct + '%</span>' +
            '</div>' +
            renderLadderBar(lad.stage) +
          '</div>' +

          '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding-top:4px;border-top:1px solid #18181d;font-size:10px;">' +
            '<div style="display:flex;gap:5px;">' +
              '<a href="./desk.html?symbol=' + encodeURIComponent(sym) + '&tf=' + encodeURIComponent(w.tf || '15m') + '" class="eq-tgp-btn" style="height:25px;font-size:10px;text-decoration:none;color:#00ff88;">⚡ Desk</a>' +
              '<a href="./chart.html?symbol=' + encodeURIComponent(sym) + '&tf=' + encodeURIComponent(w.tf || '15m') + '" class="eq-tgp-btn" style="height:25px;font-size:10px;text-decoration:none;">📈 Chart</a>' +
            '</div>' +
            '<button type="button" data-tgp-close-cloud="' + esc(sym) + '" class="eq-tgp-btn is-bad" style="height:25px;font-size:10px;">✕ Fechar Nuvem</button>' +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  function renderLocalPaperHtml() {
    var pb = root.EncryptosPaperTelegram;
    var locState = (pb && pb.getState && pb.getState()) || lsGet(LOCAL_POS_KEY, { equity: 1000, openPositions: [] }) || {};
    var openList = Array.isArray(locState.openPositions) ? locState.openPositions : [];

    var topBar = '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;padding:9px 11px;border-radius:11px;background:#050506;border:1px solid #232329;font-size:11px;">' +
      '<div><span style="color:#8a8a95;">Banca Simulador Local:</span> <strong style="color:#fff;">$' + Number(locState.equity || 1000).toFixed(2) + '</strong> <span style="color:#71717a;">(Ponte 4D ativa c/ Chart &amp; Backtest)</span></div>' +
      '<div style="display:flex;gap:6px;">' +
        (pb && pb.openModal ? '<button type="button" id="eq-tgp-open-local-cfg" class="eq-tgp-btn" style="height:26px;font-size:10px;">⚙️ Config Paper Local</button>' : '') +
        (pb && pb.exportJournalCsv ? '<button type="button" id="eq-tgp-exp-local-csv" class="eq-tgp-btn" style="height:26px;font-size:10px;">⬇️ CSV Local</button>' : '') +
      '</div>' +
    '</div>';

    if (!openList.length) {
      return topBar + '<div style="padding:12px;border-radius:11px;background:#050506;border:1px solid #232329;color:#8a8a95;font-size:11px;">' +
        'Nenhuma ordem aberta no Paper Bot Local do navegador. Clique em <strong style="color:#fff;">🚀 Ordem</strong> em qualquer resultado do Backtest ou do Supergráfico para simular com WebSocket ao vivo.</div>';
    }

    return topBar + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:10px;">' +
      openList.map(function (p) {
        var curPx = state.livePrices[p.symbol] || num(p.lastPrice, p.entry);
        var lad = computeLadderStage(p, curPx, p.leverage || 10);
        return '<div style="background:#050506;border:1px solid #232329;border-radius:13px;padding:11px;display:flex;flex-direction:column;gap:6px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<div><strong style="color:#fff;font-size:13px;">' + esc(p.symbol) + '</strong> <span class="' + (p.side === 'SHORT' ? 'sem-bad' : 'sem-great') + '" style="font-size:10px;font-weight:800;">' + esc(p.side) + ' ' + lad.leverage + 'x</span></div>' +
            '<strong class="' + roeClass(lad.netRoePct) + '" style="font-size:13px;">' + fmtSigned(lad.netRoePct, 1, '% ROE') + '</strong>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;font-size:10px;color:#a1a1aa;">' +
            '<span>Ent $' + fmtPx(p.entry) + ' ➔ $' + fmtPx(lad.curPrice) + '</span>' +
            '<span>Stop <strong class="sem-bad">$' + fmtPx(p.stop) + '</strong></span>' +
          '</div>' +
          renderLadderBar(lad.stage) +
          '<div style="display:flex;justify-content:space-between;align-items:center;padding-top:4px;">' +
            '<span style="font-size:9.5px;color:#8a8a95;">' + esc(lad.shortLabel) + '</span>' +
            '<button type="button" data-tgp-close-local="' + esc(p.id || p.symbol) + '" class="eq-tgp-btn is-bad" style="height:24px;font-size:10px;">✕ Encerrar</button>' +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  function renderHistoryHtml() {
    var hist = (state.tgState && Array.isArray(state.tgState.history)) ? state.tgState.history.slice(0, 12) : [];
    if (!hist.length) {
      return '<div style="padding:12px;border-radius:11px;background:#050506;border:1px solid #232329;color:#8a8a95;font-size:11px;">' +
        'Nenhum trade encerrado recente em <code>telegram_cloud_state/history</code>. Veja o histórico completo em <a href="./signals-db.html" style="color:#00ff88;">🗄️ Banco de Sinais</a>.</div>';
    }
    return '<div style="display:flex;flex-direction:column;gap:6px;max-height:250px;overflow-y:auto;" class="clean-scroll">' +
      hist.map(function (h) {
        var roe = num(h.roePct, 0);
        return '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;border-radius:10px;background:#050506;border:1px solid #232329;font-size:11px;">' +
          '<div style="display:flex;align-items:center;gap:7px;">' +
            '<strong style="color:#fff;">' + esc(h.symbol) + '</strong>' +
            '<span style="color:#8a8a95;font-size:10px;">' + esc(h.side || 'LONG') + ' · ' + esc(h.subBotId || 'G1') + '</span>' +
            '<span style="color:#a1a1aa;font-size:10px;">' + esc(h.reason || '') + '</span>' +
          '</div>' +
          '<div><span style="color:#71717a;font-size:10px;margin-right:8px;">MFE +' + num(h.mfePct, 0).toFixed(1) + '%</span><strong class="' + roeClass(roe) + '">' + fmtSigned(roe, 1, '% ROE') + '</strong></div>' +
        '</div>';
      }).join('') +
    '</div>';
  }

  function renderPanelDom() {
    if (typeof document === 'undefined') return;
    var host = document.getElementById('eq-tgp-host-section');
    if (!host) return;

    if (!state.open) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    var paused = isCloudBotPaused();
    var cnts = getOpenCounts();
    var rgLabel = (state.radar && state.radar.btcRegime && state.radar.btcRegime.label) ||
      (state.tgState && state.tgState.btcRegime && state.tgState.btcRegime.label) || 'Sincronizando...';
    var activeTf = (state.tgConfig && state.tgConfig.engineTf) || (state.radar && state.radar.activeConfig && state.radar.activeConfig.engineTf) || '15m';
    var minPhase = (state.tgConfig && state.tgConfig.minPhase) || 'F3';

    var bodyHtml = state.activeSubTab === 'local'
      ? renderLocalPaperHtml()
      : (state.activeSubTab === 'history' ? renderHistoryHtml() : renderCloudPositionsHtml());

    host.innerHTML =
      '<div class="eq-tgp-wrap">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;margin-bottom:10px;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13px;color:#fff;">🤖 Paper Bot &amp; Bot Telegram 24/7 (Escada 0–4)</strong>' +
              '<span class="' + (paused ? 'badge-warn' : 'badge-great') + '" style="padding:2px 8px;border-radius:99px;font-size:10px;font-weight:800;">' + (paused ? '🟠 BOT TG: PAUSED' : '🟢 BOT TG: TRUE') + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">BTC Mestre: <strong style="color:#e4e4e7;">' + esc(rgLabel) + '</strong> · Filtro Raiz: <strong style="color:#e4e4e7;">TF ' + esc(activeTf) + ' / ≥ ' + esc(minPhase) + '</strong> · Custos 0,15% incluídos</div>' +
          '</div>' +

          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">' +
            '<button type="button" id="eq-tgp-btn-toggle-bot" class="eq-tgp-btn ' + (paused ? 'is-green' : 'is-warn') + '">' + (paused ? '▶️ Ativar TRUE' : '⏸ Pausar Bot') + '</button>' +
            '<button type="button" id="eq-tgp-btn-ping" class="eq-tgp-btn" title="Disparar mensagem de teste no seu Telegram">📡 Ping TG</button>' +
            '<button type="button" id="eq-tgp-btn-sync" class="eq-tgp-btn">↻ Sync</button>' +
            '<a href="./desk.html" class="eq-tgp-btn" style="text-decoration:none;color:#00ff88;">🎛️ Desk</a>' +
            '<a href="./signals-db.html" class="eq-tgp-btn" style="text-decoration:none;">🗄️ Sinais DB</a>' +
            (state.pageType === 'backtest' ? '<button type="button" id="eq-tgp-btn-hide" class="eq-tgp-btn">✕</button>' : '') +
          '</div>' +
        '</div>' +

        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">' +
          '<div style="display:flex;gap:6px;overflow-x:auto;" class="clean-scroll">' +
            '<button type="button" data-tgp-sub="cloud" class="eq-tgp-btn ' + (state.activeSubTab === 'cloud' ? 'is-active' : '') + '">☁️ Nuvem 24/7 (' + cnts.cloud + ')</button>' +
            '<button type="button" data-tgp-sub="local" class="eq-tgp-btn ' + (state.activeSubTab === 'local' ? 'is-active' : '') + '">🛡️ Simulador Local (' + cnts.local + ')</button>' +
            '<button type="button" data-tgp-sub="history" class="eq-tgp-btn ' + (state.activeSubTab === 'history' ? 'is-active' : '') + '">📊 Últimos Fechados</button>' +
          '</div>' +
          (cnts.cloud > 0 ? '<button type="button" id="eq-tgp-close-all-cloud" class="eq-tgp-btn is-bad" style="height:27px;font-size:10px;">✕ Zerar Nuvem</button>' : '') +
        '</div>' +

        bodyHtml +
      '</div>';

    // Bindings internos do painel
    var btnTog = document.getElementById('eq-tgp-btn-toggle-bot');
    if (btnTog) btnTog.onclick = toggleCloudBotStatus;

    var btnPing = document.getElementById('eq-tgp-btn-ping');
    if (btnPing) btnPing.onclick = function () { sendRemoteBotCommand('PING_TG', ''); };

    var btnSync = document.getElementById('eq-tgp-btn-sync');
    if (btnSync) btnSync.onclick = function () { syncCloudPaperState(true); };

    var btnHide = document.getElementById('eq-tgp-btn-hide');
    if (btnHide) {
      btnHide.onclick = function () {
        state.open = false;
        lsSet(PANEL_PREF_KEY, { open: false, subTab: state.activeSubTab });
        renderPanelDom();
      };
    }

    var btnCloseAll = document.getElementById('eq-tgp-close-all-cloud');
    if (btnCloseAll) btnCloseAll.onclick = function () { sendRemoteBotCommand('CLOSE_ALL', ''); };

    Array.prototype.forEach.call(host.querySelectorAll('[data-tgp-sub]'), function (b) {
      b.onclick = function () {
        state.activeSubTab = b.getAttribute('data-tgp-sub');
        lsSet(PANEL_PREF_KEY, { open: state.open, subTab: state.activeSubTab });
        renderPanelDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-tgp-close-cloud]'), function (b) {
      b.onclick = function () { sendRemoteBotCommand('CLOSE_SYM', b.getAttribute('data-tgp-close-cloud')); };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-tgp-close-local]'), function (b) {
      b.onclick = function () {
        var idOrSym = b.getAttribute('data-tgp-close-local');
        if (root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.closePaperPosition === 'function') {
          root.EncryptosPaperTelegram.closePaperPosition(idOrSym, '🎛️ Fechado Manual');
          setTimeout(function () { updateShortcutBadges(); renderPanelDom(); }, 120);
        }
      };
    });

    var btnLocCfg = document.getElementById('eq-tgp-open-local-cfg');
    if (btnLocCfg && root.EncryptosPaperTelegram && root.EncryptosPaperTelegram.openModal) {
      btnLocCfg.onclick = function () { root.EncryptosPaperTelegram.openModal(); };
    }

    var btnLocCsv = document.getElementById('eq-tgp-exp-local-csv');
    if (btnLocCsv && root.EncryptosPaperTelegram && root.EncryptosPaperTelegram.exportJournalCsv) {
      btnLocCsv.onclick = function () { root.EncryptosPaperTelegram.exportJournalCsv(); };
    }
  }

  /* =========================================================================
   * 6. BOOT E HOOKS DE EVENTOS (100% SEGURO EM BROWSER E NODE VM)
   * ========================================================================= */
  function boot() {
    if (typeof document === 'undefined') return;
    mountDomHosts();
    syncCloudPaperState(false);

    // Re-verifica após o unified-header.js montar sua barra Stealth Carbono
    setTimeout(mountDomHosts, 550);

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq94:eassets-data', function (ev) {
        if (ev && ev.detail) extractPricesFromBatch(ev.detail);
        if (state.open) renderPanelDom();
      });

      root.addEventListener('storage', function (ev) {
        if (ev && (ev.key === PENDING_ORDER_KEY || ev.key === LOCAL_POS_KEY)) {
          updateShortcutBadges();
          if (state.open) renderPanelDom();
        }
      });
    }

    // No backtest.html, quando o usuário clicar em "🚀 Ordem", foca automaticamente a aba Local
    var sendModalBtn = document.getElementById('btn-modal-send-order');
    if (sendModalBtn) {
      sendModalBtn.addEventListener('click', function () {
        setTimeout(function () {
          state.open = true;
          state.activeSubTab = 'local';
          updateShortcutBadges();
          renderPanelDom();
        }, 350);
      });
    }

    setInterval(function () {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncCloudPaperState(false);
      }
    }, 20000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  return {
    VERSION: VERSION,
    LADDER_STEPS: LADDER_STEPS,
    computeLadderStage: computeLadderStage,
    openPanel: openAndFocusPanel,
    syncNow: function () { return syncCloudPaperState(true); },
    toggleCloudBot: toggleCloudBotStatus,
    sendRemoteCommand: sendRemoteBotCommand
  };
});
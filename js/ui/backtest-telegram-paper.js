/**
 * ENCRYPTOS QUANT v5 — PAINEL PAPER TRADE 24/7 (ESPELHO NUVEM + ESCADA 4 DEGRAUS)
 * Arquivo Oficial: js/ui/backtest-telegram-paper.js (v3.1.0 — Passo 4 do Protocolo 24/7)
 * Global / Node:   window.EncryptosBacktestTelegramPaper
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS & Desktop • Stealth Carbono
 *
 * O que o Passo 4 fecha neste módulo:
 *  1. SINCRONIA 0ms COM O BOT 24/7 DA NUVEM (`telegram-top3-notifier.js` v5.0.0):
 *     - Conecta-se via Firebase Push SSE (`telegram_cloud_state` + `telegram_cloud_config`) e
 *       stream global `!miniTicker@arr` da Binance USD-M, atualizando preços e ROE líquido
 *       (pós-0,15% de custos) em tempo real sem depender de manter o Safari aberto para operar.
 *  2. ESCADA VISUAL DE 4 DEGRAUS (0..4) + ATALHO OFICIAL `#eq-tgp-tab-paper`:
 *     - Preserva 100% da compatibilidade com `mobile.html` e `unified-header.js` (`#eq-tgp-tab-paper`),
 *       exibindo em cada operação ativa o progresso exato nos 4 degraus (`0x0` -> `+1,6%` -> `+3,0%` -> `Surf 60%`).
 *  3. CONTROLE REMOTO BIDIRECIONAL (HOT-RELOAD EM ATÉ 20s NA NUVEM):
 *     - Liga/pausa o Bot 24/7, alterna `BOTH / SÓ LONG / SÓ SHORT`, ativa filtro `Só Binance Alpha`,
 *       ajusta Timeframe (`5m / 15m / 1h`) e Teto de Alavancagem (`2x–20x`), além de encerrar
 *       qualquer moeda (`CLOSE_SYM`) ou zerar tudo (`CLOSE_ALL`) com 1 toque.
 *  4. CAIXA-PRETA DE VELA FECHADA + EXPORTAÇÃO .CSV COMPLETA (ABERTAS + FECHADAS):
 *     - Mostra o log real de aprovações e vetos da última vela fechada (`candles[length - 2]`) e
 *       exporta planilha `.CSV` auditável com todas as posições abertas e encerradas.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosBacktestTelegramPaper = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosBacktestTelegramPaper = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '3.1.0';
  var DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var STYLE_ID = 'eq-tgp-style-v31';
  var TAB_BTN_ID = 'eq-tgp-tab-paper';
  var PANEL_ID = 'eq-tgp-panel-v31';
  var ROUNDTRIP_COST_PCT = 0.15;

  var state = {
    booted: false,
    panelOpen: false,
    subTab: 'open', // 'open' | 'history' | 'blackbox'
    livePrices: {},
    wsOwn: null,
    wsConnected: false,
    sseState: null,
    sseConnected: false,
    pollTimer: null,
    watching: {},
    history: [],
    decisionLog: [],
    lastCycleDiag: null,
    notifierVersion: '--',
    superMotorVersion: '--',
    btcInReset: false,
    cfg: {
      paused: false,
      onlyBinanceAlpha: false,
      sideMode: 'BOTH',
      engineTf: '15m',
      leverage: 12,
      riskBudgetRoePct: 10.5,
      maxOpenPositions: 6
    }
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE, ZERO ALERT/CONFIRM/PROMPT)
   * ========================================================================= */
  function safeLsGet(key, fallback) {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      }
    } catch (_) {}
    return fallback;
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toFixed(1);
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSign(v, dec, suf) {
    var n = num(v, 0);
    return (n >= 0 ? '+' : '') + n.toFixed(dec === undefined ? 1 : dec) + (suf || '');
  }

  function buildFbUrl(nodePath) {
    var c = safeLsGet(CLOUD_CFG_KEY, {}) || {};
    var url = String(c.dbUrl || c.url || DEFAULT_DB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) {
      url = DEFAULT_DB_URL;
    }
    var sec = String(c.authSecret || c.secret || '').trim();
    return url + '/encryptos_v5/' + String(nodePath || '').replace(/^\/+/, '') + '.json' + (sec ? ('?auth=' + encodeURIComponent(sec)) : '');
  }

  async function fbReq(nodePath, method, body) {
    try {
      var opts = { method: method || 'GET', cache: 'no-store', headers: { Accept: 'application/json' } };
      if (body !== undefined && opts.method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      var res = await fetch(buildFbUrl(nodePath), opts);
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  function showToast(msg, isWarn) {
    if (typeof document === 'undefined') return;
    var id = 'eq-tgp-toast-v31';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed;top:max(14px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:140;padding:8px 15px;border-radius:999px;background:#0c0c0e;border:1px solid #32323b;color:#f4f4f5;font:600 12px "Inter",system-ui,sans-serif;box-shadow:0 14px 36px rgba(0,0,0,0.88);display:none;align-items:center;gap:8px;max-width:92vw;white-space:nowrap;';
      document.body.appendChild(el);
    }
    var col = isWarn ? '#f97316' : '#00ff88';
    el.innerHTML = '<span style="width:7px;height:7px;border-radius:99px;background:' + col + ';flex-shrink:0;"></span><span>' + esc(msg) + '</span>';
    el.style.display = 'inline-flex';
    clearTimeout(el.__tm);
    el.__tm = setTimeout(function () { el.style.display = 'none'; }, 2800);
  }

  /* =========================================================================
   * 2. CÁLCULO DA ESCADA DE 4 DEGRAUS (0ms PÓS-0,15% DE CUSTOS)
   * ========================================================================= */
  function computePositionMetrics(rawPos) {
    var sym = normSym(rawPos.symbol);
    var entry = Math.max(1e-12, num(rawPos.entry, 1));
    var curPx = state.livePrices[sym] ||
      (root.EncryptosCloudSync && root.EncryptosCloudSync.getLivePrice ? root.EncryptosCloudSync.getLivePrice(sym) : 0) ||
      num(rawPos.lastPrice, entry);

    var lev = Math.max(1, num(rawPos.leverage, state.cfg.leverage || 8));
    var side = String(rawPos.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var dir = side === 'SHORT' ? -1 : 1;

    var curSpotPct = (((curPx - entry) * dir) / entry) * 100;
    var remFrac = rawPos.remQtyFrac != null ? num(rawPos.remQtyFrac, 1) : (rawPos.partialDone ? 0.75 : 1);
    var realizedSpot = num(rawPos.realizedSpotPct, 0);
    var netSpotPct = Number((realizedSpot + curSpotPct * remFrac - ROUNDTRIP_COST_PCT).toFixed(2));
    var roePct = Number((netSpotPct * lev).toFixed(1));
    var mfePct = Math.max(num(rawPos.mfePct, 0), curSpotPct);

    var step = num(rawPos.stepLevel, 0);
    if (step === 0) {
      if (mfePct >= 14.0) step = 4;
      else if (mfePct >= 6.5) step = 3;
      else if (mfePct >= 4.5) step = 2;
      else if (rawPos.beLocked || mfePct >= 1.5) step = 1;
    }
    step = clamp(step, 0, 4);

    var stepLabels = [
      'D0 • Stop Anti-Violino Ativo',
      'D1 • 25% Bolso + 0x0 Real (+0,18%)',
      'D2 • Stop Subiu p/ +1,60% Spot',
      'D3 • 40% Bolso + Piso +3,00% Spot',
      'D4 • Mega-Onda (60% Surf Trailing ATR)'
    ];

    return {
      symbol: sym,
      tf: rawPos.tf || state.cfg.engineTf || '15m',
      side: side,
      subBotId: rawPos.subBotId || 'G7',
      immuneG5: Boolean(rawPos.immuneToBtcReset || rawPos.subBotId === 'G5'),
      setupTag: rawPos.setupTag || 'Vela Fechada',
      leverage: lev,
      entry: entry,
      curPx: curPx,
      stop: num(rawPos.stop, 0),
      target: num(rawPos.target, 0),
      netSpotPct: netSpotPct,
      roePct: roePct,
      mfePct: Number(mfePct.toFixed(2)),
      step: step,
      stepLabel: stepLabels[step],
      openedAt: rawPos.openedAt || (num(rawPos.openedSec, 0) * 1000)
    };
  }

  function getOpenPositionsMetrics() {
    var keys = Object.keys(state.watching || {});
    return keys.map(function (k) {
      return computePositionMetrics(Object.assign({ symbol: k }, state.watching[k]));
    });
  }

  /* =========================================================================
   * 3. CONEXÃO TEMPO REAL (SSE + BINANCE 0ms + HOT-RELOAD CONFIG)
   * ========================================================================= */
  function applyCloudStatePayload(st) {
    if (!st || typeof st !== 'object') return;
    state.watching = (st.watching && typeof st.watching === 'object') ? st.watching : {};
    if (Array.isArray(st.history)) state.history = st.history;
    if (Array.isArray(st.decisionLog)) state.decisionLog = st.decisionLog;
    if (st.lastCycleDiag) state.lastCycleDiag = st.lastCycleDiag;
    if (st.notifierVersion) state.notifierVersion = st.notifierVersion;
    if (st.superMotorVersion) state.superMotorVersion = st.superMotorVersion;
    state.btcInReset = Boolean(st.btcInReset);
    if (st.activeConfig && typeof st.activeConfig === 'object') {
      state.cfg = Object.assign({}, state.cfg, st.activeConfig);
    }
    updateTabCounterBadge();
    if (state.panelOpen) renderPanelContent();
  }

  async function pullAllOnce() {
    var pair = await Promise.all([
      fbReq('telegram_cloud_state'),
      fbReq('telegram_cloud_config')
    ]);
    if (pair[1] && typeof pair[1] === 'object') {
      state.cfg = Object.assign({}, state.cfg, {
        paused: pair[1].paused === true || pair[1].botActive === false || pair[1].enabled === false,
        onlyBinanceAlpha: Boolean(pair[1].onlyBinanceAlpha),
        sideMode: pair[1].sideMode || pair[1].direction || state.cfg.sideMode,
        engineTf: pair[1].engineTf || state.cfg.engineTf,
        leverage: clamp(num(pair[1].leverage, 12), 2, 20),
        maxOpenPositions: clamp(num(pair[1].maxOpenPositions, 6), 1, 12)
      });
    }
    if (pair[0]) applyCloudStatePayload(pair[0]);
  }

  function connectRealtimeStreams() {
    /* Se o CloudSync v3.1 já estiver carregado na página, aproveita os streams dele; senão abre próprio */
    var hasCloudSync = Boolean(root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getRealtimeStatus === 'function');

    if (!hasCloudSync && typeof EventSource === 'function' && !state.sseState && (typeof document === 'undefined' || !document.hidden)) {
      try {
        var es = new EventSource(buildFbUrl('telegram_cloud_state'));
        state.sseState = es;
        es.onopen = function () { state.sseConnected = true; };
        es.addEventListener('put', function (ev) {
          try {
            var pkt = JSON.parse(ev.data);
            if (pkt && pkt.path === '/' && pkt.data) applyCloudStatePayload(pkt.data);
            else pullAllOnce();
          } catch (_) {}
        });
        es.onerror = function () {
          state.sseConnected = false;
          try { es.close(); } catch (_) {}
          state.sseState = null;
        };
      } catch (_) {}
    }

    if (!hasCloudSync && typeof WebSocket === 'function' && (!state.wsOwn || state.wsOwn.readyState > 1) && (typeof document === 'undefined' || !document.hidden)) {
      try {
        var ws = new WebSocket('wss://fstream.binance.com/ws/!miniTicker@arr');
        state.wsOwn = ws;
        ws.onopen = function () { state.wsConnected = true; };
        ws.onmessage = function (ev) {
          try {
            var arr = JSON.parse(ev.data);
            if (!Array.isArray(arr)) return;
            for (var i = 0; i < arr.length; i++) {
              var t = arr[i];
              var px = parseFloat(t && t.c);
              if (t && t.s && px > 0) state.livePrices[t.s] = px;
            }
            if (state.panelOpen && state.subTab === 'open') updateLiveDomPricesOnly();
          } catch (_) {}
        };
        ws.onclose = function () { state.wsConnected = false; state.wsOwn = null; };
      } catch (_) {}
    }
  }

  async function saveRemoteBotPatch(patch, label) {
    state.cfg = Object.assign({}, state.cfg, patch);
    if (state.panelOpen) renderPanelContent();
    var ok = await fbReq('telegram_cloud_config', 'PATCH', Object.assign({}, patch, { updatedAt: Date.now() }));
    showToast(ok ? ('Aplicado na nuvem 24/7: ' + label) : 'Falha de rede ao salvar no Firebase', !ok);
  }

  async function sendRemoteCloseCommand(action, symbol) {
    var cmd = { id: 'BTP_' + Date.now(), action: action, symbol: symbol || null, ts: Date.now() };
    var ok = await fbReq('telegram_cloud_config', 'PATCH', { manualCommand: cmd, updatedAt: Date.now() });
    showToast(ok ? ('Comando enviado ao Bot 24/7: ' + (symbol || 'FECHAR TODAS')) : 'Erro ao enviar comando', !ok);
  }

  function exportCsv() {
    var openList = getOpenPositionsMetrics();
    var closedList = Array.isArray(state.history) ? state.history : [];
    var rows = [['Status', 'DataHora_ISO', 'Ativo', 'TF', 'Direcao', 'SubBot', 'Alavancagem', 'Entrada', 'Atual_ou_Saida', 'Stop', 'Onda_MFE_Spot_Pct', 'Degrau_Escada', 'ROE_Liquido_Pct', 'Motivo']];

    openList.forEach(function (o) {
      rows.push([
        'ABERTA_24X7', o.openedAt ? new Date(o.openedAt).toISOString() : new Date().toISOString(),
        o.symbol, o.tf, o.side, o.subBotId, o.leverage + 'x', o.entry, o.curPx, o.stop,
        o.mfePct.toFixed(2), 'D' + o.step, o.roePct.toFixed(2), o.stepLabel
      ]);
    });

    closedList.forEach(function (h) {
      rows.push([
        'ENCERRADA', h.closedAt ? new Date(h.closedAt).toISOString() : '',
        h.symbol || '', h.tf || '15m', h.side || 'LONG', h.subBotId || 'G7', (h.leverage || 8) + 'x',
        h.entry || '', h.exit || '', h.stop || '', num(h.mfePct, 0).toFixed(2),
        'D' + num(h.stepLevel, h.beLocked ? 1 : 0), num(h.roePct, 0).toFixed(2),
        String(h.reason || '').replace(/[,;\n]/g, ' ')
      ]);
    });

    if (rows.length <= 1) {
      showToast('Nenhuma operação registrada ainda para exportar', true);
      return;
    }

    var blob = new Blob(['\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'encryptos_bot24x7_escada4d_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    showToast('Planilha .CSV exportada (' + (rows.length - 1) + ' registros)', false);
  }

  /* =========================================================================
   * 4. UI STEALTH CARBONO & ALTERNÂNCIA LIMPA NO BACKTEST.HTML
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + TAB_BTN_ID + ' {',
      '  height:32px; padding:0 12px; border-radius:10px; border:1px solid #32323b;',
      '  background:#141418; color:#f4f4f5; font:700 11.5px "Inter",system-ui,sans-serif;',
      '  display:inline-flex; align-items:center; gap:7px; cursor:pointer; white-space:nowrap; transition:all 0.15s ease;',
      '}',
      '#' + TAB_BTN_ID + '.is-active { background:#ffffff; color:#050506; border-color:#ffffff; }',
      '.eq-tgp-cnt { padding:1px 6px; border-radius:999px; background:rgba(0,255,136,0.16); color:#00ff88; font:800 10px "JetBrains Mono",monospace; }',
      '#' + TAB_BTN_ID + '.is-active .eq-tgp-cnt { background:#050506; color:#00ff88; }',
      '#' + PANEL_ID + ' {',
      '  display:none; max-width:1360px; margin:12px auto 28px auto; padding:0 12px;',
      '  font-family:"Inter",-apple-system,BlinkMacSystemFont,sans-serif; color:#f4f4f5;',
      '}',
      '#' + PANEL_ID + '.is-open { display:block; }',
      '.eq-tgp-shell { background:#0c0c0e; border:1px solid #232329; border-radius:18px; padding:14px; display:flex; flex-direction:column; gap:12px; }',
      '.eq-tgp-mono { font-family:"JetBrains Mono",monospace; font-variant-numeric:tabular-nums; }',
      '.eq-tgp-ctrlbar { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; border-radius:13px; background:#050506; border:1px solid #232329; }',
      '.eq-tgp-chip { height:32px; padding:0 11px; border-radius:9px; border:1px solid #232329; background:#141418; color:#d4d4d8; font:700 11px "JetBrains Mono",monospace; cursor:pointer; display:inline-flex; align-items:center; gap:5px; }',
      '.eq-tgp-chip.on-great { background:rgba(0,255,136,0.14); border-color:rgba(0,255,136,0.45); color:#00ff88; }',
      '.eq-tgp-chip.on-warn { background:rgba(249,115,22,0.15); border-color:rgba(249,115,22,0.48); color:#f97316; }',
      '.eq-tgp-chip.on-white { background:#ffffff; border-color:#ffffff; color:#050506; }',
      '.eq-tgp-sel { height:32px; padding:0 9px; border-radius:9px; border:1px solid #232329; background:#141418; color:#fff; font:700 16px "JetBrains Mono",monospace; outline:none; }',
      '@media (min-width:640px) { .eq-tgp-sel { font-size:11px; } }',
      '.eq-tgp-kpis { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }',
      '@media (min-width:768px) { .eq-tgp-kpis { grid-template-columns:repeat(5,minmax(0,1fr)); } }',
      '.eq-tgp-kpi { background:#050506; border:1px solid #232329; border-radius:12px; padding:10px 12px; }',
      '.eq-tgp-kpi span { display:block; font-size:9.5px; color:#8a8a95; text-transform:uppercase; }',
      '.eq-tgp-kpi strong { display:block; font-size:15px; margin-top:3px; }',
      '.eq-tgp-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:10px; }',
      '.eq-tgp-pos { background:#050506; border:1px solid #232329; border-radius:14px; padding:12px; display:flex; flex-direction:column; gap:8px; }',
      '.eq-tgp-bars { display:grid; grid-template-columns:repeat(4,1fr); gap:4px; }',
      '.eq-tgp-bar { height:6px; border-radius:99px; background:#232329; }',
      '.eq-tgp-bar.lv1 { background:#f97316; }',
      '.eq-tgp-bar.lv2, .eq-tgp-bar.lv3 { background:#22c55e; }',
      '.eq-tgp-bar.lv4 { background:#00ff88; box-shadow:0 0 8px rgba(0,255,136,0.45); }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function updateTabCounterBadge() {
    if (typeof document === 'undefined') return;
    var cntEl = document.getElementById('eq-tgp-open-cnt');
    if (cntEl) {
      var n = Object.keys(state.watching || {}).length;
      cntEl.textContent = String(n);
    }
  }

  function updateLiveDomPricesOnly() {
    if (typeof document === 'undefined' || !state.panelOpen || state.subTab !== 'open') return;
    var list = getOpenPositionsMetrics();
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var rEl = document.querySelector('[data-tgp-roe="' + m.symbol + '"]');
      var pEl = document.querySelector('[data-tgp-px="' + m.symbol + '"]');
      if (rEl) {
        rEl.textContent = fmtSign(m.roePct, 1, '% ROE');
        rEl.style.color = m.roePct >= 0.5 ? '#00ff88' : (m.roePct <= -0.5 ? '#ff1e42' : '#9ca3af');
      }
      if (pEl) pEl.textContent = '$' + fmtPx(m.curPx);
    }
  }

  function togglePaperTab(forceOpen) {
    if (typeof document === 'undefined') return;
    state.panelOpen = forceOpen !== undefined ? Boolean(forceOpen) : !state.panelOpen;

    var btn = document.getElementById(TAB_BTN_ID);
    if (btn) btn.classList.toggle('is-active', state.panelOpen);

    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.classList.toggle('is-open', state.panelOpen);

    /* Oculta/restaura de forma reversível o palco principal de simulação do backtest.html */
    var btMain = panel.__btSiblingTarget;
    if (btMain) {
      btMain.style.display = state.panelOpen ? 'none' : '';
    }

    if (state.panelOpen) {
      renderPanelContent();
      pullAllOnce();
    }
  }

  function renderPanelContent() {
    if (typeof document === 'undefined') return;
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;

    var openList = getOpenPositionsMetrics();
    var hist = Array.isArray(state.history) ? state.history : [];
    var wins = 0, losses = 0, savedLadder = 0, net24hRoe = 0;
    var cutoff24h = Date.now() - 86400000;

    hist.forEach(function (h) {
      var r = num(h.roePct, 0);
      if (!h.closedAt || h.closedAt >= cutoff24h) net24hRoe += r;
      if (r >= 2.0) wins++;
      else if (r <= -2.5) losses++;
      if (h.beLocked || num(h.stepLevel, 0) >= 1) savedLadder++;
    });
    openList.forEach(function (o) { net24hRoe += o.roePct; });

    var wrTxt = (wins + losses) > 0 ? (Math.round((wins / (wins + losses)) * 100) + '%') : '--%';
    var diagTxt = state.lastCycleDiag
      ? ('Ciclo #' + state.lastCycleDiag.cycle + ' • ' + state.lastCycleDiag.universeCount + ' pares • ' + state.lastCycleDiag.auditedCount + ' velas fechadas auditadas')
      : 'Sincronizando telemetria 24/7 do Firebase...';

    var bodyHtml = '';
    if (state.subTab === 'open') {
      bodyHtml = openList.length
        ? '<div class="eq-tgp-grid">' + openList.map(function (m) {
            var roeCol = m.roePct >= 0.5 ? '#00ff88' : (m.roePct <= -0.5 ? '#ff1e42' : '#9ca3af');
            var sideCol = m.side === 'SHORT' ? '#ff1e42' : '#00ff88';
            var segs = [1, 2, 3, 4].map(function (lv) {
              return '<div class="eq-tgp-bar ' + (m.step >= lv ? ('lv' + lv) : '') + '"></div>';
            }).join('');

            return '<article class="eq-tgp-pos eq-tgp-mono">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                  '<strong style="font-size:13.5px;color:#fff;">' + esc(m.symbol) + '</strong>' +
                  '<span style="padding:1px 6px;border-radius:6px;font-size:10px;font-weight:800;border:1px solid ' + sideCol + ';color:' + sideCol + ';">' + m.side + ' ' + m.leverage + 'x</span>' +
                  '<span style="font-size:10px;color:#8a8a95;">' + esc(m.subBotId) + (m.immuneG5 ? '·G5' : '') + '</span>' +
                '</div>' +
                '<strong data-tgp-roe="' + esc(m.symbol) + '" style="font-size:14px;color:' + roeCol + ';">' + fmtSign(m.roePct, 1, '% ROE') + '</strong>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:11px;color:#a1a1aa;">' +
                '<span>Ent $' + fmtPx(m.entry) + ' ➔ <strong data-tgp-px="' + esc(m.symbol) + '" style="color:#fff;">$' + fmtPx(m.curPx) + '</strong></span>' +
                '<span>MFE +' + m.mfePct.toFixed(2) + '%</span>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:10.5px;color:#8a8a95;">' +
                '<span>Stop $' + fmtPx(m.stop) + '</span>' +
                '<span>Surf $' + fmtPx(m.target) + '</span>' +
              '</div>' +
              '<div class="eq-tgp-bars">' + segs + '</div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:2px;">' +
                '<span style="font-size:10px;color:' + (m.step >= 1 ? '#22c55e' : '#8a8a95') + ';font-weight:700;">' + esc(m.stepLabel) + '</span>' +
                '<div style="display:inline-flex;align-items:center;gap:8px;">' +
                  '<a href="./chart.html?symbol=' + encodeURIComponent(m.symbol) + '&tf=' + encodeURIComponent(m.tf) + '" style="font-size:10.5px;color:#e4e4e7;text-decoration:none;font-weight:700;">Chart ↗</a>' +
                  '<button type="button" data-tgp-close="' + esc(m.symbol) + '" style="background:transparent;border:0;color:#ff1e42;font:800 10.5px \'JetBrains Mono\',monospace;cursor:pointer;">Fechar</button>' +
                '</div>' +
              '</div>' +
            '</article>';
          }).join('') + '</div>'
        : '<div class="eq-tgp-mono" style="padding:28px 14px;text-align:center;color:#8a8a95;font-size:12px;background:#050506;border:1px solid #232329;border-radius:14px;">Nenhuma posição aberta na nuvem neste instante.<br/>O Bot 24/7 (`Super Motor v2.1`) está auditando cada fechamento de vela (`length - 2`).</div>';
    } else if (state.subTab === 'history') {
      bodyHtml = hist.length
        ? '<div style="display:flex;flex-direction:column;gap:6px;max-height:430px;overflow-y:auto;">' + hist.slice(0, 60).map(function (h) {
            var r = num(h.roePct, 0);
            var col = r >= 1.5 ? '#00ff88' : (r <= -1.5 ? '#ff1e42' : '#f97316');
            var dt = h.closedAt ? new Date(h.closedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--';
            return '<div class="eq-tgp-mono" style="padding:9px 12px;border-radius:11px;background:#050506;border:1px solid #232329;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:11px;">' +
              '<div><strong style="color:#fff;">' + esc(h.symbol) + '</strong> <span style="color:#8a8a95;">' + esc(h.side || 'LONG') + ' ' + (h.leverage || 8) + 'x · D' + num(h.stepLevel, h.beLocked ? 1 : 0) + ' · ' + dt + '</span></div>' +
              '<div style="color:#a1a1aa;">$' + fmtPx(h.entry) + ' ➔ $' + fmtPx(h.exit) + ' (MFE +' + num(h.mfePct, 0).toFixed(1) + '%) · <span style="color:#8a8a95;">' + esc(h.reason || '') + '</span></div>' +
              '<strong style="color:' + col + ';font-size:12.5px;">' + fmtSign(r, 1, '% ROE') + '</strong>' +
            '</div>';
          }).join('') + '</div>'
        : '<div class="eq-tgp-mono" style="padding:24px;text-align:center;color:#8a8a95;font-size:11.5px;">Sem histórico encerrado ainda.</div>';
    } else {
      var logs = Array.isArray(state.decisionLog) ? state.decisionLog : [];
      bodyHtml = logs.length
        ? '<div style="display:flex;flex-direction:column;gap:6px;max-height:430px;overflow-y:auto;">' + logs.slice(0, 50).map(function (lg) {
            var ok = lg.verdict === 'APPROVED_OPENED';
            var col = ok ? '#00ff88' : '#ff1e42';
            var hr = lg.ts ? new Date(lg.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--';
            return '<div class="eq-tgp-mono" style="padding:8px 11px;border-radius:10px;background:#050506;border:1px solid #232329;font-size:10.8px;display:flex;flex-direction:column;gap:3px;">' +
              '<div style="display:flex;justify-content:space-between;gap:8px;"><strong style="color:#fff;">' + esc(lg.symbol) + ' ' + esc(lg.side || '') + (lg.leverage ? (' · ' + lg.leverage + 'x') : '') + '</strong><strong style="color:' + col + ';">' + (ok ? 'APROVADA VELA FECHADA' : 'VETADA') + ' · ' + hr + '</strong></div>' +
              '<div style="color:#8a8a95;">' + esc(lg.reason || '') + '</div>' +
            '</div>';
          }).join('') + '</div>'
        : '<div class="eq-tgp-mono" style="padding:24px;text-align:center;color:#8a8a95;font-size:11.5px;">Aguardando próximo ciclo de auditoria da nuvem (20s)...</div>';
    }

    panel.innerHTML =
      '<div class="eq-tgp-shell">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:15px;color:#fff;">Bot Telegram &amp; Paper Trade 24/7 • Cérebro Unificado</strong>' +
              '<span class="eq-tgp-mono" style="padding:2px 8px;border-radius:6px;background:rgba(0,255,136,0.12);border:1px solid rgba(0,255,136,0.4);color:#00ff88;font-size:10px;font-weight:800;">Bot v' + esc(state.notifierVersion) + ' · Motor v' + esc(state.superMotorVersion) + '</span>' +
              (state.btcInReset ? '<span class="eq-tgp-mono" style="padding:2px 8px;border-radius:6px;background:rgba(255,30,66,0.15);border:1px solid rgba(255,30,66,0.45);color:#ff1e42;font-size:10px;font-weight:800;">BTC RESET · ESCUDO G5</span>' : '') +
            '</div>' +
            '<div class="eq-tgp-mono" style="font-size:10.5px;color:#8a8a95;margin-top:3px;">' + esc(diagTxt) + '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:7px;">' +
            '<button type="button" id="btnTgpExportCsv" class="eq-tgp-chip">⬇️ Exportar .CSV</button>' +
            '<button type="button" id="btnTgpBackBt" class="eq-tgp-chip on-white">← Voltar à Simulação</button>' +
          '</div>' +
        '</div>' +

        '<div class="eq-tgp-ctrlbar">' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">' +
            '<button type="button" id="btnTgpBotToggle" class="eq-tgp-chip ' + (!state.cfg.paused ? 'on-great' : 'on-warn') + '">' + (!state.cfg.paused ? '● BOT 24/7 ATIVO' : '⏸ BOT PAUSADO') + '</button>' +
            '<button type="button" id="btnTgpAlphaToggle" class="eq-tgp-chip ' + (state.cfg.onlyBinanceAlpha ? 'on-warn' : '') + '">' + (state.cfg.onlyBinanceAlpha ? '🟡 Só Alpha: ON' : 'Alpha: Geral') + '</button>' +
            '<select id="selTgpSide" class="eq-tgp-sel" title="Direção do Bot">' +
              '<option value="BOTH"' + (state.cfg.sideMode === 'BOTH' ? ' selected' : '') + '>⚡ Long + Short</option>' +
              '<option value="LONG_ONLY"' + (state.cfg.sideMode === 'LONG_ONLY' ? ' selected' : '') + '>🚀 Só LONG</option>' +
              '<option value="SHORT_ONLY"' + (state.cfg.sideMode === 'SHORT_ONLY' ? ' selected' : '') + '>🔻 Só SHORT</option>' +
            '</select>' +
            '<select id="selTgpTf" class="eq-tgp-sel" title="Timeframe da Vela Fechada">' +
              '<option value="5m"' + (state.cfg.engineTf === '5m' ? ' selected' : '') + '>TF 5m</option>' +
              '<option value="15m"' + (state.cfg.engineTf === '15m' ? ' selected' : '') + '>TF 15m</option>' +
              '<option value="1h"' + (state.cfg.engineTf === '1h' ? ' selected' : '') + '>TF 1h</option>' +
            '</select>' +
            '<select id="selTgpLev" class="eq-tgp-sel" title="Teto de Alavancagem Adaptativa">' +
              [3, 5, 8, 10, 12, 15, 20].map(function (lv) {
                return '<option value="' + lv + '"' + (Number(state.cfg.leverage) === lv ? ' selected' : '') + '>Teto ' + lv + 'x</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<button type="button" id="btnTgpCloseAll" class="eq-tgp-chip" style="border-color:rgba(255,30,66,0.45);color:#ff1e42;">✕ Fechar Todas</button>' +
        '</div>' +

        '<div class="eq-tgp-kpis eq-tgp-mono">' +
          '<div class="eq-tgp-kpi"><span>Abertas Agora</span><strong style="color:#fff;">' + openList.length + ' / ' + (state.cfg.maxOpenPositions || 6) + '</strong></div>' +
          '<div class="eq-tgp-kpi"><span>ROE 24H (Pós-0,15%)</span><strong style="color:' + (net24hRoe >= 0 ? '#00ff88' : '#ff1e42') + ';">' + fmtSign(net24hRoe, 1, '%') + '</strong></div>' +
          '<div class="eq-tgp-kpi"><span>Win Rate Limpo</span><strong style="color:#00ff88;">' + wrTxt + '</strong></div>' +
          '<div class="eq-tgp-kpi"><span>Salvos pela Escada</span><strong style="color:#f97316;">' + savedLadder + ' trades</strong></div>' +
          '<div class="eq-tgp-kpi"><span>Encerrados Total</span><strong style="color:#e4e4e7;">' + hist.length + '</strong></div>' +
        '</div>' +

        '<div style="display:flex;flex-wrap:wrap;gap:6px;border-bottom:1px solid #232329;padding-bottom:8px;">' +
          '<button type="button" data-tgp-sub="open" class="eq-tgp-chip ' + (state.subTab === 'open' ? 'on-white' : '') + '">Posições Abertas (' + openList.length + ')</button>' +
          '<button type="button" data-tgp-sub="history" class="eq-tgp-chip ' + (state.subTab === 'history' ? 'on-white' : '') + '">Histórico Encerrado (' + hist.length + ')</button>' +
          '<button type="button" data-tgp-sub="blackbox" class="eq-tgp-chip ' + (state.subTab === 'blackbox' ? 'on-white' : '') + '">Caixa-Preta Vela Fechada</button>' +
        '</div>' +

        bodyHtml +
      '</div>';

    /* Bindings internos do painel */
    document.getElementById('btnTgpExportCsv').onclick = exportCsv;
    document.getElementById('btnTgpBackBt').onclick = function () { togglePaperTab(false); };
    document.getElementById('btnTgpBotToggle').onclick = function () {
      var nextPaused = !state.cfg.paused;
      saveRemoteBotPatch({ paused: nextPaused, botActive: !nextPaused, enabled: !nextPaused }, nextPaused ? 'Bot Pausado' : 'Bot Ativado');
    };
    document.getElementById('btnTgpAlphaToggle').onclick = function () {
      var nextAlpha = !state.cfg.onlyBinanceAlpha;
      saveRemoteBotPatch({ onlyBinanceAlpha: nextAlpha }, nextAlpha ? 'Só Binance Alpha' : 'Todas as Altcoins');
    };
    document.getElementById('selTgpSide').onchange = function (e) {
      var v = e.target.value;
      saveRemoteBotPatch({ sideMode: v, direction: v }, 'Direção ' + v);
    };
    document.getElementById('selTgpTf').onchange = function (e) {
      saveRemoteBotPatch({ engineTf: e.target.value }, 'Timeframe ' + e.target.value);
    };
    document.getElementById('selTgpLev').onchange = function (e) {
      saveRemoteBotPatch({ leverage: clamp(num(e.target.value, 12), 2, 20) }, 'Teto ' + e.target.value + 'x');
    };
    document.getElementById('btnTgpCloseAll').onclick = function () {
      sendRemoteCloseCommand('CLOSE_ALL', null);
    };

    panel.querySelectorAll('[data-tgp-sub]').forEach(function (b) {
      b.onclick = function () {
        state.subTab = b.getAttribute('data-tgp-sub');
        renderPanelContent();
      };
    });

    panel.querySelectorAll('[data-tgp-close]').forEach(function (b) {
      b.onclick = function () {
        sendRemoteCloseCommand('CLOSE_SYM', b.getAttribute('data-tgp-close'));
      };
    });
  }

  function mountTabAndPanelInBacktest() {
    if (typeof document === 'undefined') return;
    injectStyles();

    /* 1. Insere botão oficial `#eq-tgp-tab-paper` no cabeçalho do backtest.html */
    var tabBtn = document.getElementById(TAB_BTN_ID);
    if (!tabBtn) {
      tabBtn = document.createElement('button');
      tabBtn.id = TAB_BTN_ID;
      tabBtn.type = 'button';
      tabBtn.innerHTML = '<span>Paper Trade 24/7</span><span id="eq-tgp-open-cnt" class="eq-tgp-cnt">0</span>';
      tabBtn.onclick = function (e) {
        e.preventDefault();
        togglePaperTab();
      };

      var anchor = document.getElementById('btn-open-vault') ||
        document.getElementById('btn-run-batch') ||
        document.querySelector('header nav') ||
        document.querySelector('header > div:last-child') ||
        document.querySelector('header');

      if (anchor && anchor.tagName === 'BUTTON' && anchor.parentElement) {
        anchor.insertAdjacentElement('beforebegin', tabBtn);
      } else if (anchor) {
        anchor.appendChild(tabBtn);
      }
    }

    /* 2. Cria contêiner do painel logo antes do `<main>` do backtest.html */
    if (!document.getElementById(PANEL_ID)) {
      var panel = document.createElement('section');
      panel.id = PANEL_ID;
      var btMain = document.querySelector('main') || document.getElementById('backtest-root') || document.querySelector('.container');
      if (btMain && btMain.parentElement) {
        panel.__btSiblingTarget = btMain;
        btMain.parentElement.insertBefore(panel, btMain);
      } else {
        document.body.appendChild(panel);
      }
    }

    /* Abre direto se a URL vier com `#eq-tgp-tab-paper` ou `?tab=paper` (atalho do mobile.html!) */
    try {
      var hash = String(window.location.hash || '');
      var qTab = new URLSearchParams(window.location.search).get('tab');
      if (hash.indexOf('eq-tgp-tab-paper') !== -1 || hash === '#paper' || qTab === 'paper') {
        togglePaperTab(true);
      }
    } catch (_) {}
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      mountTabAndPanelInBacktest();
      pullAllOnce();
      connectRealtimeStreams();

      window.addEventListener('eq:cloud-bot-state', function (ev) {
        if (ev && ev.detail && ev.detail.state) {
          applyCloudStatePayload(ev.detail.state);
        }
      });

      window.addEventListener('eq:live-tickers-0ms', function (ev) {
        if (ev && ev.detail && ev.detail.prices) {
          Object.assign(state.livePrices, ev.detail.prices);
          updateLiveDomPricesOnly();
        }
      });

      window.addEventListener('hashchange', function () {
        if (String(window.location.hash || '').indexOf('eq-tgp-tab-paper') !== -1) {
          togglePaperTab(true);
        }
      });

      state.pollTimer = setInterval(function () {
        if (document.hidden) return;
        if (!state.sseConnected) pullAllOnce();
        connectRealtimeStreams();
      }, 16000);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    boot: boot,
    openTab: function () { togglePaperTab(true); },
    closeTab: function () { togglePaperTab(false); },
    pullNow: pullAllOnce,
    exportCsv: exportCsv
  };
});
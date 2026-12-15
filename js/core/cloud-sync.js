/**
 * ENCRYPTOS QUANT v5 — MOTOR GLOBAL TEMPO REAL 0ms & FIREBASE PUSH SSE
 * Arquivo Oficial: js/core/cloud-sync.js (v3.1.0 — Passo 1 do Protocolo 24/7)
 * Global / Node:   window.EncryptosCloudSync
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS & Desktop • Stealth Carbono
 *
 * O que o Passo 1 resolve neste arquivo:
 *  1. PREÇOS 0ms PARA TODAS AS MOEDAS (!miniTicker@arr):
 *     - Mantém 1 único WebSocket global na Binance USD-M atualizando os preços de todas as 500+
 *       moedas em memória e nos cards da tela a cada segundo, sem esperar o ciclo do eAssets.
 *  2. ESCUTA INSTANTÂNEA FIREBASE SSE (Server-Sent Events < 200ms):
 *     - Substitui o polling lento por EventSource nativo em /encryptos_v5/standardized_latest e
 *       /encryptos_v5/telegram_cloud_state, com fallback REST automático caso a rede bloqueie SSE.
 *  3. GATILHO AUTOMÁTICO DE VELA FECHADA NO CHART.HTML (k.x === true):
 *     - Monitora a moeda e o timeframe abertos no gráfico e dispara recálculo imediato de fluxo,
 *       LTA/LTB e leitura da IA no exato segundo em que a vela fecha, sem resetar o seu zoom.
 *  4. AUTO-HIDRATAÇÃO DE MATRIX500 & EXP_BTC:
 *     - Descompacta tanto `coins` quanto `matrix` (rows compactadas) e deriva `exp_btc` quando vier null.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosCloudSync = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosCloudSync = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '3.1.0';
  var STORAGE_KEY = 'eq_cloud_sync_cfg_v1';
  var DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var MODAL_ID = 'eq-cloud-sync-modal-v31';
  var STYLE_ID = 'eq-cloud-sync-style-v31';

  var SKIP_KEYS = {
    manifest: 1, schema: 1, source: 1, ts: 1, coincount: 1, format: 1,
    matrix: 1, coins: 1, data: 1, stagessummary: 1, stagescatalog: 1,
    sessionticks: 1, updatediso: 1, updatedat: 1, version: 1, ok: 1
  };

  var VALID_TFS = { '1m': 1, '3m': 1, '5m': 1, '15m': 1, '30m': 1, '1h': 1, '2h': 1, '4h': 1, '1d': 1 };

  var state = {
    booted: false,
    cfg: loadConfig(),
    latestCoins: {},
    latestBotState: null,
    lastSnapshotSig: '',
    lastEassetsTs: 0,
    sseStd: null,
    sseBot: null,
    sseConnected: false,
    fallbackTimer: null,
    wsTicker: null,
    wsConnected: false,
    wsReconnectTimer: null,
    livePrices: {},
    liveChg24h: {},
    liveQuoteVol: {},
    dirtyTickers: {},
    hasDirtyTickers: false,
    flushTimer: null,
    chartKlineWs: null,
    chartWatchKey: '',
    chartLastClosedOpenTime: 0,
    chartPollTimer: null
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

  function safeLsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function cleanDbUrl(url) {
    var u = String(url || DEFAULT_DB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(u)) {
      return DEFAULT_DB_URL;
    }
    return u;
  }

  function loadConfig() {
    var saved = safeLsGet(STORAGE_KEY, {}) || {};
    return {
      enabled: saved.enabled !== false,
      dbUrl: cleanDbUrl(saved.dbUrl || saved.url || DEFAULT_DB_URL),
      authSecret: String(saved.authSecret || saved.secret || '').trim(),
      autoRecalcOnClose: saved.autoRecalcOnClose !== false
    };
  }

  function saveConfig(patch) {
    var next = Object.assign({}, state.cfg, patch || {});
    next.dbUrl = cleanDbUrl(next.dbUrl);
    next.authSecret = String(next.authSecret || '').trim();
    state.cfg = next;
    safeLsSet(STORAGE_KEY, next);
    return next;
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (v === null || v === undefined || v === '') return d;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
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

  function buildFbUrl(nodePath) {
    var clean = String(nodePath || '').replace(/^\/+/, '').replace(/\.json$/i, '');
    var q = state.cfg.authSecret ? ('?auth=' + encodeURIComponent(state.cfg.authSecret)) : '';
    return state.cfg.dbUrl + '/encryptos_v5/' + clean + '.json' + q;
  }

  /* =========================================================================
   * 2. DESCOMPACTADOR MATRIX500 + AUTO-DERIVAÇÃO DE EXP_BTC E OI_TREND
   * ========================================================================= */
  function unpackStandardizedPayload(payload) {
    if (!payload || typeof payload !== 'object') return {};
    var out = {};
    var direct = (payload.coins && typeof payload.coins === 'object' && !Array.isArray(payload.coins))
      ? payload.coins
      : ((payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) ? payload.data : {});

    var mat = payload.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
      var idx = {};
      for (var c = 0; c < mat.cols.length; c++) idx[mat.cols[c]] = c;
      var g = function (row, col, fb) {
        var pos = idx[col];
        if (pos === undefined || pos >= row.length) return fb;
        var val = Number(row[pos]);
        return Number.isFinite(val) ? val : fb;
      };

      var rowKeys = Object.keys(mat.rows);
      for (var r = 0; r < rowKeys.length; r++) {
        var rawK = rowKeys[r];
        if (SKIP_KEYS[rawK.toLowerCase()]) continue;
        var arr = mat.rows[rawK];
        if (!Array.isArray(arr) || !arr.length) continue;
        var sym = normSym(rawK);
        var px = g(arr, 'p', 0);
        if (!sym || !(px > 0)) continue;

        var baseObj = (direct[sym] && typeof direct[sym] === 'object') ? Object.assign({}, direct[sym]) : {};
        var oiTr4h = g(arr, 'oiTr4h', num(baseObj['oi_trend:4h'], 0));
        var oiTr5 = g(arr, 'oiTr5', null);
        if (oiTr5 === null) {
          oiTr5 = baseObj['oi_trend:5m'] != null ? num(baseObj['oi_trend:5m'], 0) : Number((oiTr4h * 0.22).toFixed(2));
        }

        out[sym] = Object.assign(baseObj, {
          price: state.livePrices[sym] || px,
          'price_change:1D': g(arr, 'c1d', num(baseObj['price_change:1D'], 0)),
          'oi:5m': g(arr, 'oi5', num(baseObj['oi:5m'], 0)),
          'oi_trend:5m': oiTr5,
          'oi_trend:4h': oiTr4h,
          'lsr:5m': g(arr, 'lsr5', num(baseObj['lsr:5m'], 1.25)),
          'lsr_trend:5m': g(arr, 'lsrTr5', num(baseObj['lsr_trend:5m'], 0)),
          'trades_second:1m': g(arr, 'tps1', num(baseObj['trades_second:1m'], 0)),
          'trades_second:5m': g(arr, 'tps5', num(baseObj['trades_second:5m'], 0)),
          'trades_second:30m': g(arr, 'tps30', num(baseObj['trades_second:30m'], 1)),
          'trades_level:1m': g(arr, 'tl1', num(baseObj['trades_level:1m'], 0)),
          'exp:1m': g(arr, 'e1', num(baseObj['exp:1m'], 0)),
          'exp:5m': g(arr, 'e5', num(baseObj['exp:5m'], 0)),
          'exp:15m': g(arr, 'e15', num(baseObj['exp:15m'], 0)),
          'exp:1h': g(arr, 'e1h', num(baseObj['exp:1h'], 0)),
          'exp_btc:5m': g(arr, 'eb5', baseObj['exp_btc:5m'] != null ? num(baseObj['exp_btc:5m'], 0) : null),
          'exp_btc:1h': g(arr, 'eb1h', baseObj['exp_btc:1h'] != null ? num(baseObj['exp_btc:1h'], 0) : null),
          'ema_trend:1m': g(arr, 'em1', num(baseObj['ema_trend:1m'], 0)),
          'ema_trend:5m': g(arr, 'em5', num(baseObj['ema_trend:5m'], 0)),
          'rsi:5m': g(arr, 'rsi5', num(baseObj['rsi:5m'], 50)),
          'range_level:5m': g(arr, 'rng5', num(baseObj['range_level:5m'], 0)),
          'range_level:15m': g(arr, 'rng15', num(baseObj['range_level:15m'], 0)),
          'range_level:1h': g(arr, 'rng1h', num(baseObj['range_level:1h'], 0)),
          'range_level:4h': g(arr, 'rng4h', num(baseObj['range_level:4h'], 0)),
          __stage: g(arr, 'stg', num(baseObj.__stage, 0)),
          __stageScore: g(arr, 'stgSc', num(baseObj.__stageScore, 0)),
          __tpsRatio: g(arr, 'tpsR', num(baseObj.__tpsRatio, 1))
        });
      }
    }

    var dKeys = Object.keys(direct);
    for (var i = 0; i < dKeys.length; i++) {
      var k = dKeys[i];
      if (SKIP_KEYS[k.toLowerCase()]) continue;
      var symD = normSym(k);
      if (!symD || out[symD]) continue;
      var obj = direct[k];
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
      var pxD = state.livePrices[symD] || num(obj.price != null ? obj.price : obj['price:1m'], 0);
      if (!(pxD > 0)) continue;
      var copy = Object.assign({}, obj, { price: pxD });
      if (copy['oi_trend:5m'] == null && copy['oi_trend:4h'] != null) {
        copy['oi_trend:5m'] = Number((num(copy['oi_trend:4h'], 0) * 0.22).toFixed(2));
      }
      out[symD] = copy;
    }

    /* Auto-deriva exp_btc relativo ao BTCUSDT quando a coluna vier nula em moedas Perp-Only */
    var btc = out.BTCUSDT || state.latestCoins.BTCUSDT || {};
    var btcExp5 = num(btc['exp:5m'], 0);
    var btcExp1h = num(btc['exp:1h'], btcExp5);
    var allSyms = Object.keys(out);
    for (var s = 0; s < allSyms.length; s++) {
      var coin = out[allSyms[s]];
      if (allSyms[s] === 'BTCUSDT') {
        if (coin['exp_btc:5m'] == null) coin['exp_btc:5m'] = 0;
        if (coin['exp_btc:1h'] == null) coin['exp_btc:1h'] = 0;
        continue;
      }
      if (coin['exp_btc:5m'] == null) {
        coin['exp_btc:5m'] = Number((num(coin['exp:5m'], 0) - btcExp5).toFixed(2));
      }
      if (coin['exp_btc:1h'] == null) {
        coin['exp_btc:1h'] = Number((num(coin['exp:1h'], coin['exp:5m']) - btcExp1h).toFixed(2));
      }
    }

    return out;
  }

  function publishSnapshotToApp(payload, sourceLabel) {
    var coins = unpackStandardizedPayload(payload);
    var count = Object.keys(coins).length;
    if (!count) return false;

    var ts = Number(payload && (payload.ts || payload.timestamp)) || Date.now();
    var sig = count + ':' + ts;
    if (sig === state.lastSnapshotSig && sourceLabel !== 'Manual Pull') return false;

    state.lastSnapshotSig = sig;
    state.lastEassetsTs = Date.now();
    state.latestCoins = Object.assign({}, state.latestCoins, coins);

    if (root) {
      root.__ENCRYPTOS_CLOUD_LATEST__ = {
        ts: ts,
        coinCount: Object.keys(state.latestCoins).length,
        coins: state.latestCoins,
        raw: payload,
        source: sourceLabel || 'Cloud SSE'
      };
    }

    updateCloudButtonBadge();

    if (typeof window !== 'undefined') {
      try {
        if (typeof window.onEAssetsSync === 'function') {
          window.onEAssetsSync(JSON.stringify({ ts: ts, coins: state.latestCoins }), sourceLabel || 'Cloud SSE');
        }
      } catch (_) {}

      try {
        window.dispatchEvent(new CustomEvent('eq94:eassets-data', {
          detail: {
            data: state.latestCoins,
            coins: state.latestCoins,
            ts: ts,
            source: sourceLabel || 'Cloud SSE'
          }
        }));
      } catch (_) {}
    }
    return true;
  }

  /* =========================================================================
   * 3. FIREBASE PUSH SSE (<200ms) + FALLBACK REST RESILIENTE
   * ========================================================================= */
  async function pullNow(sourceLabel) {
    if (!state.cfg.enabled) return null;
    try {
      var res = await fetch(buildFbUrl('standardized_latest'), { cache: 'no-store' });
      if (!res.ok) return null;
      var data = await res.json();
      if (data && typeof data === 'object') {
        publishSnapshotToApp(data, sourceLabel || 'Firebase REST');
        return data;
      }
    } catch (_) {}
    return null;
  }

  async function pullBotStateNow() {
    if (!state.cfg.enabled) return null;
    try {
      var res = await fetch(buildFbUrl('telegram_cloud_state'), { cache: 'no-store' });
      if (!res.ok) return null;
      var data = await res.json();
      if (data && typeof data === 'object') {
        state.latestBotState = data;
        dispatchBotStatePush(data, 'REST');
        return data;
      }
    } catch (_) {}
    return null;
  }

  function dispatchBotStatePush(botData, via) {
    if (!botData || typeof window === 'undefined') return;
    if (root) root.__ENCRYPTOS_BOT_STATE__ = botData;
    try {
      window.dispatchEvent(new CustomEvent('eq:cloud-bot-state', {
        detail: { state: botData, via: via || 'SSE', ts: Date.now() }
      }));
    } catch (_) {}
  }

  function closeSseStreams() {
    if (state.sseStd) { try { state.sseStd.close(); } catch (_) {} state.sseStd = null; }
    if (state.sseBot) { try { state.sseBot.close(); } catch (_) {} state.sseBot = null; }
    state.sseConnected = false;
    updateCloudButtonBadge();
  }

  function connectFirebaseSse() {
    closeSseStreams();
    if (!state.cfg.enabled || typeof EventSource !== 'function') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    /* Stream 1: Snapshot eAssets (standardized_latest) */
    try {
      var esStd = new EventSource(buildFbUrl('standardized_latest'));
      state.sseStd = esStd;
      esStd.onopen = function () {
        state.sseConnected = true;
        updateCloudButtonBadge();
      };
      esStd.addEventListener('put', function (ev) {
        try {
          var pkt = JSON.parse(ev.data);
          if (!pkt || pkt.data == null) return;
          if (pkt.path === '/' && typeof pkt.data === 'object') {
            publishSnapshotToApp(pkt.data, 'Firebase SSE 0ms');
          } else {
            pullNow('Firebase SSE Delta');
          }
        } catch (_) {}
      });
      esStd.addEventListener('patch', function () {
        pullNow('Firebase SSE Patch');
      });
      esStd.onerror = function () {
        state.sseConnected = false;
        try { esStd.close(); } catch (_) {}
        state.sseStd = null;
        updateCloudButtonBadge();
      };
    } catch (_) {}

    /* Stream 2: Estado Ao Vivo do Bot 24/7 (telegram_cloud_state) */
    try {
      var esBot = new EventSource(buildFbUrl('telegram_cloud_state'));
      state.sseBot = esBot;
      esBot.addEventListener('put', function (ev) {
        try {
          var pkt = JSON.parse(ev.data);
          if (!pkt || pkt.data == null) return;
          if (pkt.path === '/' && typeof pkt.data === 'object') {
            state.latestBotState = pkt.data;
            dispatchBotStatePush(pkt.data, 'SSE');
          } else {
            pullBotStateNow();
          }
        } catch (_) {}
      });
      esBot.onerror = function () {
        try { esBot.close(); } catch (_) {}
        state.sseBot = null;
      };
    } catch (_) {}
  }

  /* =========================================================================
   * 4. STREAM GLOBAL 0ms DA BINANCE USD-M (!miniTicker@arr P/ TODAS AS MOEDAS)
   * ========================================================================= */
  function connectGlobalBinanceTickers() {
    if (typeof WebSocket !== 'function') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (state.wsTicker && state.wsTicker.readyState <= 1) return;

    clearTimeout(state.wsReconnectTimer);
    try {
      var ws = new WebSocket('wss://fstream.binance.com/ws/!miniTicker@arr');
      state.wsTicker = ws;

      ws.onopen = function () {
        state.wsConnected = true;
        updateCloudButtonBadge();
      };

      ws.onmessage = function (ev) {
        try {
          var arr = JSON.parse(ev.data);
          if (!Array.isArray(arr)) return;
          for (var i = 0; i < arr.length; i++) {
            var t = arr[i];
            if (!t || !t.s) continue;
            var px = parseFloat(t.c);
            if (!(px > 0)) continue;
            var sym = t.s;
            state.livePrices[sym] = px;
            state.dirtyTickers[sym] = px;
            state.hasDirtyTickers = true;

            var o = parseFloat(t.o);
            if (o > 0) state.liveChg24h[sym] = Number((((px - o) / o) * 100).toFixed(2));
            var qv = parseFloat(t.q);
            if (qv > 0) state.liveQuoteVol[sym] = qv;

            if (state.latestCoins[sym]) {
              state.latestCoins[sym].price = px;
            }
          }
        } catch (_) {}
      };

      ws.onerror = function () {
        try { ws.close(); } catch (_) {}
      };

      ws.onclose = function () {
        state.wsConnected = false;
        state.wsTicker = null;
        updateCloudButtonBadge();
        if (typeof document === 'undefined' || !document.hidden) {
          state.wsReconnectTimer = setTimeout(connectGlobalBinanceTickers, 3200);
        }
      };
    } catch (_) {}
  }

  function flushDirtyTickersToUi() {
    if (!state.hasDirtyTickers || typeof window === 'undefined') return;
    var batch = state.dirtyTickers;
    state.dirtyTickers = {};
    state.hasDirtyTickers = false;

    /* 1. Dispara evento global consumido por index, desk, chart, backtest e paperbot */
    try {
      window.dispatchEvent(new CustomEvent('eq:live-tickers-0ms', {
        detail: {
          prices: batch,
          allPrices: state.livePrices,
          chg24h: state.liveChg24h,
          ts: Date.now()
        }
      }));
    } catch (_) {}

    /* 2. Atualiza diretamente nós DOM marcados com atributos de símbolo (zero espera de ciclo) */
    if (typeof document === 'undefined' || document.hidden) return;
    var els = document.querySelectorAll('[data-live-price-sym], [data-sym-price]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var sym = normSym(el.getAttribute('data-live-price-sym') || el.getAttribute('data-sym-price'));
      var px = batch[sym];
      if (px > 0) {
        var prefix = el.getAttribute('data-no-dollar') === '1' ? '' : '$';
        el.textContent = prefix + fmtPx(px);
      }
    }
  }

  /* =========================================================================
   * 5. GATILHO AUTOMÁTICO DE VELA FECHADA NO CHART.HTML (k.x === true)
   * ========================================================================= */
  function isChartPage() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    var p = String(window.location.pathname || '').toLowerCase();
    return p.indexOf('chart.html') !== -1 || Boolean(document.getElementById('tv-chart-mount'));
  }

  function detectActiveChartSymbolAndTf() {
    if (typeof document === 'undefined') return null;
    var sym = '';
    var tf = '';

    /* Prioridade 1: API ou Estado exposto pelo chart.html */
    if (root.EncryptosChartApp && typeof root.EncryptosChartApp.getState === 'function') {
      try {
        var st = root.EncryptosChartApp.getState();
        if (st && st.symbol) sym = normSym(st.symbol);
        if (st && st.tf) tf = String(st.tf).toLowerCase();
      } catch (_) {}
    }

    /* Prioridade 2: Elementos do cabeçalho do chart.html */
    if (!sym) {
      var symCandidates = ['#chart-symbol-label', '#active-symbol', '#sym-title', '#sym-input', '[data-active-symbol]'];
      for (var i = 0; i < symCandidates.length; i++) {
        var el = document.querySelector(symCandidates[i]);
        if (!el) continue;
        var val = el.getAttribute('data-active-symbol') || el.value || el.textContent || '';
        var clean = val.trim().split(/[\s·•|/]/)[0];
        if (/^[A-Za-z0-9]{2,16}$/.test(clean)) {
          sym = normSym(clean);
          break;
        }
      }
    }

    if (!tf) {
      var activeTfBtn = document.querySelector('[data-tf].is-active, [data-tf].active, [data-tf].bg-white, .tf-btn.active, .tf-btn.is-active');
      if (activeTfBtn) {
        var rawTf = String(activeTfBtn.getAttribute('data-tf') || activeTfBtn.textContent || '').trim().toLowerCase();
        if (VALID_TFS[rawTf]) tf = rawTf;
      }
    }

    /* Prioridade 3: Query string (?symbol=...&tf=...) */
    try {
      var qs = new URLSearchParams(window.location.search);
      if (!sym && qs.get('symbol')) sym = normSym(qs.get('symbol'));
      if (!tf && qs.get('tf')) {
        var qTf = String(qs.get('tf')).trim().toLowerCase();
        if (VALID_TFS[qTf]) tf = qTf;
      }
    } catch (_) {}

    if (!sym) return null;
    return { symbol: sym, tf: VALID_TFS[tf] ? tf : '15m' };
  }

  function syncChartCandleCloseWatcher() {
    if (!isChartPage() || typeof WebSocket !== 'function') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    var target = detectActiveChartSymbolAndTf();
    if (!target) return;

    var key = target.symbol + ':' + target.tf;
    if (key === state.chartWatchKey && state.chartKlineWs && state.chartKlineWs.readyState <= 1) {
      return;
    }

    if (state.chartKlineWs) {
      try { state.chartKlineWs.close(); } catch (_) {}
      state.chartKlineWs = null;
    }
    state.chartWatchKey = key;
    state.chartLastClosedOpenTime = 0;

    try {
      var stream = target.symbol.toLowerCase() + '@kline_' + target.tf;
      var ws = new WebSocket('wss://fstream.binance.com/ws/' + stream);
      state.chartKlineWs = ws;

      ws.onmessage = function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          var k = msg && msg.k;
          if (!k) return;

          var closePx = parseFloat(k.c);
          if (closePx > 0) {
            state.livePrices[target.symbol] = closePx;
            if (state.latestCoins[target.symbol]) state.latestCoins[target.symbol].price = closePx;
          }

          /* Dispara EXATAMENTE uma única vez quando a vela fecha oficialmente (k.x === true) */
          if (k.x === true && k.t !== state.chartLastClosedOpenTime) {
            state.chartLastClosedOpenTime = k.t;
            var closedBar = {
              symbol: target.symbol,
              tf: target.tf,
              time: Math.floor(Number(k.t) / 1000),
              open: parseFloat(k.o),
              high: parseFloat(k.h),
              low: parseFloat(k.l),
              close: closePx,
              volume: parseFloat(k.v),
              quoteVolume: parseFloat(k.q),
              takerBuyVolume: parseFloat(k.V)
            };

            window.dispatchEvent(new CustomEvent('eq:chart-candle-closed', { detail: closedBar }));

            if (state.cfg.autoRecalcOnClose) {
              triggerChartSilentRecalc(target.symbol, target.tf, closedBar);
            }
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  function triggerChartSilentRecalc(symbol, tf, closedBar) {
    /* Puxa o snapshot mais fresco do Firebase e recalcula indicadores/IA sem resetar o zoom */
    pullNow('Candle Close ' + tf);

    if (root.EncryptosChartApp) {
      if (typeof root.EncryptosChartApp.onCandleClosed === 'function') {
        try { root.EncryptosChartApp.onCandleClosed(closedBar); return; } catch (_) {}
      }
      if (typeof root.EncryptosChartApp.runAiAnalysis === 'function') {
        try { root.EncryptosChartApp.runAiAnalysis({ preserveViewport: true, silent: true }); return; } catch (_) {}
      }
    }

    if (typeof root.refreshChartIndicatorsOnClose === 'function') {
      try { root.refreshChartIndicatorsOnClose(closedBar); return; } catch (_) {}
    }

    /* Se o botão Ler IA já tiver sido ativado na sessão, atualiza a leitura na virada da vela */
    if (typeof document !== 'undefined') {
      var aiPanelVisible = document.querySelector('#ai-verdict-panel:not(.hidden), #ai-drawer.is-open, [data-ai-autorun="1"]');
      var aiBtn = document.getElementById('btn-ai-read') || document.getElementById('btn-read-ai');
      if (aiPanelVisible && aiBtn && !aiBtn.disabled) {
        try { aiBtn.click(); } catch (_) {}
      }
    }
  }

  /* =========================================================================
   * 6. MODAL STEALTH CARBONO (#btn-cloud-sync) & API PÚBLICA
   * ========================================================================= */
  function updateCloudButtonBadge() {
    if (typeof document === 'undefined') return;
    var btn = document.getElementById('btn-cloud-sync');
    if (!btn) return;
    var live = state.wsConnected && (state.sseConnected || state.lastEassetsTs > 0);
    btn.style.borderColor = live ? 'rgba(0, 255, 136, 0.45)' : 'rgba(249, 115, 22, 0.45)';
    btn.title = 'Tempo Real: ' + (state.wsConnected ? 'Binance 0ms OK' : 'WS reconectando') +
      ' • ' + (state.sseConnected ? 'Firebase SSE OK' : 'REST Sync') +
      ' (' + Object.keys(state.latestCoins).length + ' pares)';
  }

  function injectModalStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + MODAL_ID + ' { position:fixed; inset:0; z-index:120; background:rgba(0,0,0,0.82); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); display:none; align-items:center; justify-content:center; padding:16px; font-family:"Inter",system-ui,sans-serif; color:#f4f4f5; }',
      '#' + MODAL_ID + '.is-open { display:flex; }',
      '.eq-cs-card { width:100%; max-width:430px; background:#0c0c0e; border:1px solid #32323b; border-radius:18px; overflow:hidden; box-shadow:0 24px 64px rgba(0,0,0,0.92); }',
      '.eq-cs-inp { width:100%; height:38px; padding:0 11px; border-radius:10px; background:#050506; border:1px solid #232329; color:#fff; font:500 16px "JetBrains Mono",monospace; outline:none; }',
      '.eq-cs-inp:focus { border-color:#00ff88; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function openCloudModal() {
    if (typeof document === 'undefined') return;
    injectModalStyles();
    var modal = document.getElementById(MODAL_ID);
    if (!modal) {
      modal = document.createElement('div');
      modal.id = MODAL_ID;
      modal.innerHTML =
        '<div class="eq-cs-card">' +
          '<div style="padding:13px 16px;border-bottom:1px solid #232329;display:flex;align-items:center;justify-content:space-between;">' +
            '<strong style="font-size:13px;letter-spacing:0.02em;">NUVEM 24/7 • SSE + BINANCE 0ms</strong>' +
            '<button type="button" id="eqCsCloseBtn" style="width:28px;height:28px;border-radius:8px;background:#141418;border:1px solid #232329;color:#a1a1aa;cursor:pointer;">✕</button>' +
          '</div>' +
          '<div style="padding:15px 16px;display:flex;flex-direction:column;gap:12px;font-size:12px;">' +
            '<div id="eqCsStatusPill" style="padding:9px 11px;border-radius:10px;background:#050506;border:1px solid #232329;font:600 11px \'JetBrains Mono\',monospace;"></div>' +
            '<div>' +
              '<label style="display:block;font-size:11px;color:#8a8a95;margin-bottom:4px;">Firebase Realtime Database URL</label>' +
              '<input id="eqCsUrlInp" type="url" class="eq-cs-inp" placeholder="https://encryptos-cloud-default-rtdb.firebaseio.com" />' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:11px;color:#8a8a95;margin-bottom:4px;">Firebase Auth Secret (opcional se leitura pública)</label>' +
              '<input id="eqCsSecInp" type="password" class="eq-cs-inp" placeholder="Token / Database Secret" />' +
            '</div>' +
            '<label style="display:flex;align-items:center;justify-content:space-between;padding:9px 11px;border-radius:10px;background:#050506;border:1px solid #232329;cursor:pointer;">' +
              '<span>Recalcular Gráfico/IA ao fechar vela</span>' +
              '<input id="eqCsAutoCloseChk" type="checkbox" style="width:17px;height:17px;accent-color:#00ff88;" />' +
            '</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:2px;">' +
              '<button type="button" id="eqCsPullBtn" style="height:38px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Sincronizar Agora</button>' +
              '<button type="button" id="eqCsSaveBtn" style="height:38px;border-radius:10px;background:#00ff88;border:0;color:#050506;font-weight:800;font-size:12px;cursor:pointer;">Salvar &amp; Reconectar</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      modal.onclick = function (e) { if (e.target === modal) modal.classList.remove('is-open'); };
      document.body.appendChild(modal);

      document.getElementById('eqCsCloseBtn').onclick = function () { modal.classList.remove('is-open'); };
      document.getElementById('eqCsPullBtn').onclick = async function () {
        var pill = document.getElementById('eqCsStatusPill');
        if (pill) pill.textContent = 'Puxando snapshot da nuvem...';
        await pullNow('Manual Pull');
        await pullBotStateNow();
        refreshModalStatus();
      };
      document.getElementById('eqCsSaveBtn').onclick = function () {
        saveConfig({
          dbUrl: document.getElementById('eqCsUrlInp').value,
          authSecret: document.getElementById('eqCsSecInp').value,
          autoRecalcOnClose: document.getElementById('eqCsAutoCloseChk').checked
        });
        connectFirebaseSse();
        connectGlobalBinanceTickers();
        pullNow('Manual Pull');
        modal.classList.remove('is-open');
      };
    }

    document.getElementById('eqCsUrlInp').value = state.cfg.dbUrl;
    document.getElementById('eqCsSecInp').value = state.cfg.authSecret;
    document.getElementById('eqCsAutoCloseChk').checked = state.cfg.autoRecalcOnClose !== false;
    refreshModalStatus();
    modal.classList.add('is-open');
  }

  function refreshModalStatus() {
    var pill = typeof document !== 'undefined' ? document.getElementById('eqCsStatusPill') : null;
    if (!pill) return;
    var cCnt = Object.keys(state.latestCoins).length;
    var pCnt = Object.keys(state.livePrices).length;
    pill.innerHTML =
      '<span style="color:' + (state.wsConnected ? '#00ff88' : '#f97316') + ';">● WS 0ms: ' + (state.wsConnected ? ('ATIVO (' + pCnt + ' pares)') : 'RECONECTANDO') + '</span><br/>' +
      '<span style="color:' + (state.sseConnected ? '#00ff88' : '#9ca3af') + ';">● Firebase: ' + (state.sseConnected ? 'PUSH SSE ATIVO' : 'REST SYNC') + ' (' + cCnt + ' moedas eAssets)</span>';
  }

  async function pushSnapshot(payload, customNode) {
    var node = customNode || 'standardized_latest';
    try {
      var res = await fetch(buildFbUrl(node), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  function boot() {
    if (state.booted || typeof window === 'undefined') return;
    state.booted = true;

    pullNow('Boot Sync');
    pullBotStateNow();
    connectFirebaseSse();
    connectGlobalBinanceTickers();

    /* Flush de ticks 0ms a cada 850ms p/ manter 60fps liso no Safari iOS sem travar bateria */
    state.flushTimer = setInterval(flushDirtyTickersToUi, 850);

    /* Watchdog leve: se o SSE cair por rede móvel 4G/5G, faz fallback REST a cada 14s e tenta religar SSE */
    state.fallbackTimer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!state.sseConnected) {
        pullNow('Watchdog REST');
        pullBotStateNow();
        connectFirebaseSse();
      }
      if (!state.wsConnected) {
        connectGlobalBinanceTickers();
      }
    }, 14000);

    if (isChartPage()) {
      syncChartCandleCloseWatcher();
      state.chartPollTimer = setInterval(syncChartCandleCloseWatcher, 1500);
    }

    if (typeof document !== 'undefined') {
      var btn = document.getElementById('btn-cloud-sync');
      if (btn && !btn.__eqCsBound) {
        btn.__eqCsBound = true;
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          openCloudModal();
        });
      }

      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          closeSseStreams();
          if (state.chartKlineWs) { try { state.chartKlineWs.close(); } catch (_) {} state.chartKlineWs = null; }
        } else {
          pullNow('Resume Sync');
          pullBotStateNow();
          connectFirebaseSse();
          connectGlobalBinanceTickers();
          if (isChartPage()) syncChartCandleCloseWatcher();
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    boot: boot,
    pullNow: pullNow,
    pullBotStateNow: pullBotStateNow,
    pushSnapshot: pushSnapshot,
    openCloudModal: openCloudModal,
    getConfig: function () { return Object.assign({}, state.cfg); },
    saveConfig: saveConfig,
    unpackStandardizedPayload: unpackStandardizedPayload,
    getLatestCoins: function () { return state.latestCoins; },
    getLivePrice: function (sym) { return state.livePrices[normSym(sym)] || 0; },
    getRealtimeStatus: function () {
      return {
        version: VERSION,
        wsConnected: state.wsConnected,
        sseConnected: state.sseConnected,
        liveTickersCount: Object.keys(state.livePrices).length,
        eassetsCoinsCount: Object.keys(state.latestCoins).length,
        chartWatching: state.chartWatchKey || null,
        lastEassetsTs: state.lastEassetsTs
      };
    }
  };
});
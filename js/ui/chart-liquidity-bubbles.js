/**
 * ENCRYPTOS QUANT v5 — HEATMAP AO VIVO DE ALAVANCAGENS (10x–50x) & BOLHAS DE FLUXO / LIQUIDAÇÃO (60FPS)
 * Arquivo Oficial: js/ui/chart-liquidity-bubbles.js (v1.0.0)
 * Global / Node:   window.EncryptosChartBubbles
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS Safe • Plug-and-Play no chart.html
 *
 * O que este módulo faz sem precisar reescrever o chart.html:
 *  1. PISCINAS MAGNÉTICAS DE ALAVANCAGEM (10x, 20x, 25x, 50x, 100x) NO GRÁFICO:
 *     - Sincroniza 24/7 com /encryptos_v5/liquidity_24x7 (gerado pelo Passo 4) e calcula localmente em tempo
 *       real caso o ativo não esteja no Top 18 da nuvem;
 *     - Desenha faixas térmicas contínuas nos níveis virgens de liquidação de Shorts acima (🧲 roxo/âmbar) e
 *       Longs abaixo (🩸 ciano/rosa) + histograma lateral colado à escala de preços.
 *  2. BOLHAS AO VIVO DE AGRESSÃO DE BALEIAS & LIQUIDAÇÕES FORÇADAS (0ms VIA WEBSOCKET):
 *     - Abre stream combinado Binance Futures (@aggTrade + !forceOrder@arr) + Bybit (allLiquidation) e
 *       carrega os últimos eventos da nuvem (executedLiquidations.recentEvents) ao abrir a moeda;
 *     - Agrupa rajadas de ordens a mercado em janelas de 250ms, filtra pelo giro do ativo e plota bolhas
 *       translúcidas direto no candle (Verde Neon #00ff88 compra Taker / Vermelho #ff1e42 venda Taker) e
 *       anéis duplos pulsantes nos pontos exatos de liquidação forçada (⚡ Squeeze / 💀 Long Flush).
 *  3. SINCRONIA 60FPS COM ZOOM/ARRASTE & CONTROLES TÁTEIS NO TOPO DO CHART:
 *     - Sobrepõe um <canvas> dedicado acima do #heatmap-overlay-canvas acompanhando timeToCoordinate e
 *       priceToCoordinate do Lightweight Charts em tempo real, com botões rápidos: 🫧 Bolhas e 🎚️ Pools.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosChartBubbles = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosChartBubbles = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var PREFS_KEY = 'eq5_chart_liq_bubbles_prefs_v1';
  var MOBILE_PRESET_KEY = 'eq5_chart_liq_bubbles_mobile_clean_v1';
  var IS_COMPACT_MOBILE = !!(root && typeof root.matchMedia === 'function' && root.matchMedia('(max-width: 767px)').matches);
  var DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var ROUNDTRIP_COST = 0.0015;

  var MAJOR_LEV_BASES = { BTC: 100, ETH: 100, SOL: 50, BNB: 50, XRP: 50, DOGE: 50, ADA: 50, AVAX: 50, LINK: 50, SUI: 50 };

  var state = {
    prefs: loadPrefs(),
    symbol: '',
    tf: '15m',
    cloudSnap: null,
    localPools: null,
    bubbles: [],
    aggBuckets: new Map(),
    wsBin: null,
    wsBybit: null,
    wsSym: '',
    reconnectTimer: null,
    bybitReconnectTimer: null,
    bybitPingTimer: null,
    cloudTimer: null,
    rafId: 0,
    hooked: false,
    canvas: null,
    ctx: null,
    lastW: 0,
    lastH: 0
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS & PREFERÊNCIAS
   * ========================================================================= */
  function loadPrefs() {
    var base = { showBubbles: !IS_COMPACT_MOBILE, showPools: !IS_COMPACT_MOBILE, minBubbleUsd: 0 };
    try {
      if (typeof localStorage !== 'undefined') {
        var s = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        var presetApplied = localStorage.getItem(MOBILE_PRESET_KEY) === '1';
        if (IS_COMPACT_MOBILE && !presetApplied) {
          s = Object.assign(base, s && typeof s === 'object' ? s : {});
          s.showBubbles = false;
          s.showPools = false;
          localStorage.setItem(PREFS_KEY, JSON.stringify(s));
          localStorage.setItem(MOBILE_PRESET_KEY, '1');
          return s;
        }
        if (s && typeof s === 'object') return Object.assign(base, s);
        if (IS_COMPACT_MOBILE && !presetApplied) localStorage.setItem(MOBILE_PRESET_KEY, '1');
      }
    } catch (_) {}
    return base;
  }

  function savePrefs() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
      }
    } catch (_) {}
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return 'BTCUSDT';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function cleanBase(sym) {
    return String(sym || '')
      .replace(/(USDT|USDC|BUSD|FDUSD)$/, '')
      .replace(/^(1000000|100000|10000|1000|100)/, '');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function fmtUsdShort(v) {
    var abs = Math.abs(num(v, 0));
    if (abs >= 1e6) return '$' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + (abs / 1e3).toFixed(abs >= 10000 ? 0 : 1) + 'K';
    return '$' + Math.round(abs);
  }

  function getTfSeconds(tf) {
    var map = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };
    return map[String(tf || '15m').toLowerCase()] || 900;
  }

  function alignToCandleTime(tsSec, tfSec) {
    var t = Math.floor(num(tsSec, Date.now() / 1000));
    return Math.floor(t / tfSec) * tfSec;
  }

  function getBridgeState() {
    try {
      if (root.__EQ_CHART_BRIDGE__ && typeof root.__EQ_CHART_BRIDGE__.getState === 'function') {
        return root.__EQ_CHART_BRIDGE__.getState() || {};
      }
    } catch (_) {}
    return {};
  }

  function findCandleSeriesAndChart() {
    var st = getBridgeState();
    if (st.candleSeries && st.chart) return { chart: st.chart, series: st.candleSeries };
    var mount = typeof document !== 'undefined' ? document.getElementById('tv-chart-mount') : null;
    if (mount && mount.__eqChartRef && mount.__eqSeriesRef) {
      return { chart: mount.__eqChartRef, series: mount.__eqSeriesRef };
    }
    return { chart: null, series: null };
  }

  /* =========================================================================
   * 2. CÁLCULO LOCAL INSTANTÂNEO DE PISCINAS DE ALAVANCAGEM (FALLBACK 0ms)
   * ========================================================================= */
  function computeLocalPoolsFromCandles(sym, candles, easCoin, fundingRate) {
    if (!Array.isArray(candles) || candles.length < 24) return null;
    var refPrice = num(candles[candles.length - 1].close, 0);
    if (refPrice <= 0) return null;

    var base = cleanBase(sym);
    var oiUsd = Math.max(800000, num(easCoin && (easCoin['oi:5m'] || easCoin.oi), MAJOR_LEV_BASES[base] ? 180e6 : 12e6));
    var lsrVal = clamp(num(easCoin && (easCoin['lsr:5m'] || easCoin.lsr), 1.25), 0.2, 5.5);
    var maxLev = MAJOR_LEV_BASES[base] || (oiUsd > 35e6 ? 50 : 25);
    var mmr = maxLev >= 100 ? 0.004 : (maxLev >= 50 ? 0.0065 : (maxLev >= 25 ? 0.010 : 0.015));

    var tiers = [
      { lev: 100, w: 0.11 },
      { lev: 50, w: 0.23 },
      { lev: 25, w: 0.28 },
      { lev: 20, w: 0.22 },
      { lev: 10, w: 0.16 }
    ].filter(function (t) { return t.lev <= maxLev; });
    var wSum = tiers.reduce(function (s, t) { return s + t.w; }, 0) || 1;

    var frBias = num(fundingRate, 0) >= 0.00025 ? 0.05 : (num(fundingRate, 0) <= -0.00015 ? -0.05 : 0);
    var longShare = clamp((lsrVal / (1 + lsrVal)) + frBias, 0.20, 0.80);

    var slice = candles.slice(-96);
    var n = slice.length;
    var futMaxH = new Array(n).fill(0);
    var futMinL = new Array(n).fill(Infinity);
    var rH = refPrice, rL = refPrice;
    for (var i = n - 1; i >= 0; i--) {
      futMaxH[i] = rH;
      futMinL[i] = rL;
      if (slice[i].high > rH) rH = slice[i].high;
      if (slice[i].low > 0 && slice[i].low < rL) rL = slice[i].low;
    }

    var totVol = slice.reduce(function (s, b) { return s + Math.max(1, num(b.volume, 1)); }, 0) || 1;
    var activePoolUsd = oiUsd * 0.26;
    var sBins = new Map();
    var lBins = new Map();

    var addBin = function (map, px, usd, band) {
      if (usd < 1200 || px <= 0) return;
      var pct = ((px - refPrice) / refPrice) * 100;
      if (Math.abs(pct) < 0.25 || Math.abs(pct) > 22) return;
      var key = Math.round(pct / 0.35);
      var b = map.get(key) || { wp: 0, usd: 0, bands: {} };
      b.wp += px * usd;
      b.usd += usd;
      b.bands[band] = (b.bands[band] || 0) + usd;
      map.set(key, b);
    };

    for (var idx = 0; idx < n; idx++) {
      var bar = slice[idx];
      var vwap = (bar.high + bar.low + 2 * bar.close) * 0.25;
      var bOi = activePoolUsd * (Math.max(1, num(bar.volume, 1)) / totVol);
      for (var t = 0; t < tiers.length; t++) {
        var lev = tiers[t].lev;
        var nw = tiers[t].w / wSum;
        var sPx = vwap * (1 + (1 / lev) - mmr - ROUNDTRIP_COST);
        if (sPx > refPrice * 1.002 && futMaxH[idx] < sPx * 0.9995) {
          addBin(sBins, sPx, bOi * (1 - longShare) * nw, lev + 'x');
        }
        var lPx = vwap * (1 - (1 / lev) + mmr + ROUNDTRIP_COST);
        if (lPx > 0 && lPx < refPrice * 0.998 && futMinL[idx] > lPx * 1.0005) {
          addBin(lBins, lPx, bOi * longShare * nw, lev + 'x');
        }
      }
    }

    var toList = function (map, side) {
      var out = [];
      map.forEach(function (b) {
        if (b.usd < 3000) return;
        var px = b.wp / b.usd;
        var distPct = Math.abs(((px - refPrice) / refPrice) * 100);
        var topBand = Object.entries(b.bands).sort(function (a, c) { return c[1] - a[1]; })[0][0];
        out.push({
          side: side,
          price: Number(px.toPrecision(8)),
          distPct: Number(distPct.toFixed(2)),
          usd: Math.round(b.usd),
          leverageBand: topBand,
          label: (side === 'SHORT_LIQ' ? '🧲 ' : '🩸 ') + topBand + (side === 'SHORT_LIQ' ? ' SHORTS' : ' LONGS')
        });
      });
      return out.sort(function (a, c) { return c.usd - a.usd; }).slice(0, 6).sort(function (a, c) { return a.distPct - c.distPct; });
    };

    return {
      model: 'local_approximation',
      isEstimated: true,
      maxContractLeverage: maxLev,
      contractLeverageSource: 'HEURISTIC_FALLBACK',
      mmrSource: 'OHLCV_LEVERAGE_TIER_ESTIMATE',
      shortPoolsAbove: toList(sBins, 'SHORT_LIQ'),
      longPoolsBelow: toList(lBins, 'LONG_LIQ')
    };
  }

  /* =========================================================================
   * 3. SINCRONIA COM /encryptos_v5/liquidity_24x7 (NUVEM PASSO 4)
   * ========================================================================= */
  async function syncCloudLiquidityForSymbol(rawSym) {
    var sym = normSym(rawSym);
    state.symbol = sym;

    var dbUrl = DEFAULT_DB_URL;
    var secret = '';
    try {
      if (typeof localStorage !== 'undefined') {
        var cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg && cfg.enabled === false) return null;
        if (cfg && cfg.dbUrl && cfg.dbUrl.indexOf('https://') === 0) dbUrl = cfg.dbUrl.replace(/\/+$/, '');
        if (cfg && cfg.authSecret) secret = String(cfg.authSecret).trim();
      }
    } catch (_) {}

    try {
      var authQ = secret ? ('?auth=' + encodeURIComponent(secret)) : '';
      var res = await fetch(dbUrl + '/encryptos_v5/liquidity_24x7/coins/' + encodeURIComponent(sym) + '.json' + authQ, {
        cache: 'no-store'
      });
      if (!res.ok) return null;
      var snap = await res.json();
      if (snap && typeof snap === 'object' && sym === state.symbol) {
        state.cloudSnap = snap;
        var evs = snap.executedLiquidations && Array.isArray(snap.executedLiquidations.recentEvents)
          ? snap.executedLiquidations.recentEvents
          : [];
        var tfSec = getTfSeconds(state.tf);
        for (var i = 0; i < evs.length; i++) {
          var ev = evs[i];
          if (!ev || !(ev.px > 0) || !(ev.usd > 0)) continue;
          pushBubbleEvent({
            id: 'CLD_' + ev.ts + '_' + ev.side + '_' + Math.round(ev.px * 1000),
            time: alignToCandleTime(Math.floor(ev.ts / 1000), tfSec),
            tsMs: ev.ts,
            price: ev.px,
            usd: ev.usd,
            isBuy: ev.side === 'SHORT_LIQ',
            isLiq: true,
            isEstimated: ev.src === 'OI_FLUSH' || Boolean(ev.estimated),
            source: ev.src || 'CLOUD',
            priceType: ev.priceType || (ev.src === 'OI_FLUSH' ? 'OBSERVATION_PRICE_ESTIMATE' : 'BANKRUPTCY_PRICE'),
            label: ev.src === 'OI_FLUSH'
              ? 'OI FLUSH ESTIMADO ' + fmtUsdShort(ev.usd)
              : (ev.side === 'SHORT_LIQ' ? 'LIQ SHORT ' : 'LIQ LONG ') + fmtUsdShort(ev.usd)
          });
        }
        scheduleOverlayRender();
        return snap;
      }
    } catch (_) {}
    return null;
  }

  /* =========================================================================
   * 4. WEBSOCKETS AO VIVO (0ms): BALEIAS @aggTrade + LIQUIDAÇÕES !forceOrder
   * ========================================================================= */
  function getDynamicMinBubbleUsd(sym, candles) {
    if (state.prefs.minBubbleUsd > 0) return state.prefs.minBubbleUsd;
    var base = cleanBase(sym);
    if (base === 'BTC') return 85000;
    if (base === 'ETH') return 45000;
    if (MAJOR_LEV_BASES[base]) return 18000;

    if (Array.isArray(candles) && candles.length >= 10) {
      var recent = candles.slice(-20);
      var avgBarVol = recent.reduce(function (s, b) { return s + num(b.volume, 0); }, 0) / recent.length;
      if (avgBarVol > 0) return clamp(Math.round(avgBarVol * 0.055), 3500, 35000);
    }
    return 6500;
  }

  function pushBubbleEvent(b) {
    if (!b || !(b.price > 0) || !(b.usd > 0)) return;
    for (var i = 0; i < state.bubbles.length; i++) {
      if (state.bubbles[i].id === b.id) {
        state.bubbles[i].usd = Math.max(state.bubbles[i].usd, b.usd);
        state.bubbles[i].price = b.price;
        return;
      }
    }
    state.bubbles.push(b);
    if (state.bubbles.length > 140) {
      state.bubbles.splice(0, state.bubbles.length - 140);
    }
  }

  function flushAggregatedTradesToBubbles() {
    if (!state.aggBuckets.size) return;
    var st = getBridgeState();
    var minUsd = getDynamicMinBubbleUsd(state.symbol, st.candles);
    var tfSec = getTfSeconds(st.tf || state.tf);
    var now = Date.now();
    var changed = false;

    state.aggBuckets.forEach(function (agg, key) {
      if (now - agg.startTs < 240) return;
      state.aggBuckets.delete(key);
      if (agg.usd >= minUsd) {
        var avgPx = agg.weightedPx / agg.usd;
        var cTime = alignToCandleTime(Math.floor(agg.startTs / 1000), tfSec);
        pushBubbleEvent({
          id: 'AGG_' + cTime + '_' + (agg.isBuy ? 'B' : 'S') + '_' + Math.floor(agg.startTs / 1500),
          time: cTime,
          tsMs: agg.startTs,
          price: avgPx,
          usd: Math.round(agg.usd),
          isBuy: agg.isBuy,
          isLiq: false,
          label: fmtUsdShort(agg.usd),
          source: 'BINANCE_AGG_TRADE',
          isEstimated: false
        });
        changed = true;
      }
    });

    if (changed) scheduleOverlayRender();
  }

  function connectLiveBubblesWebSockets(rawSym) {
    var sym = normSym(rawSym);
    if (state.wsSym === sym && state.wsBin && state.wsBin.readyState <= 1 && state.wsBybit && state.wsBybit.readyState <= 1) return;

    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    if (state.bybitReconnectTimer) { clearTimeout(state.bybitReconnectTimer); state.bybitReconnectTimer = null; }
    if (state.bybitPingTimer) { clearInterval(state.bybitPingTimer); state.bybitPingTimer = null; }
    if (state.wsBin) { try { state.wsBin.close(); } catch (_) {} state.wsBin = null; }
    if (state.wsBybit) { try { state.wsBybit.close(); } catch (_) {} state.wsBybit = null; }

    state.wsSym = sym;
    state.aggBuckets.clear();
    var low = sym.toLowerCase();

    // 1. Binance Futures Combined Stream: @aggTrade + @forceOrder (0ms no navegador!)
    try {
      var ws = new WebSocket('wss://fstream.binance.com/market/stream?streams=' + low + '@aggTrade/' + low + '@forceOrder');
      state.wsBin = ws;

      ws.onmessage = function (ev) {
        try {
          var pkt = JSON.parse(ev.data);
          var d = pkt && pkt.data;
          if (!d) return;

          if (d.e === 'aggTrade') {
            var px = parseFloat(d.p);
            var qty = parseFloat(d.q);
            var usd = px * qty;
            if (!Number.isFinite(usd) || usd <= 0) return;
            var isBuy = !Boolean(d.m);
            var tradeTs = Number(d.T || d.E) || Date.now();
            var bucketSlot = Math.floor(tradeTs / 250);
            var bKey = (isBuy ? 'B_' : 'S_') + bucketSlot;
            var cur = state.aggBuckets.get(bKey) || { startTs: tradeTs, weightedPx: 0, usd: 0, isBuy: isBuy };
            cur.weightedPx += px * usd;
            cur.usd += usd;
            state.aggBuckets.set(bKey, cur);
            flushAggregatedTradesToBubbles();
          } else if (d.e === 'forceOrder' && d.o) {
            var o = d.o;
            var executionStatus = String(o.X || '').toUpperCase();
            if (executionStatus && executionStatus !== 'FILLED') return;
            var lPx = parseFloat(o.ap) || parseFloat(o.p);
            // z is the accumulated filled quantity; l is only the last individual fill.
            var lQty = parseFloat(o.z) || parseFloat(o.l) || parseFloat(o.q);
            var lUsd = lPx * lQty;
            if (!Number.isFinite(lPx) || lPx <= 0 || !Number.isFinite(lUsd) || lUsd < 500) return;
            var shortLiq = String(o.S || '').toUpperCase() === 'BUY';
            var tfSec = getTfSeconds(getBridgeState().tf || state.tf);
            var tsMs = Number(o.T) || Date.now();
            pushBubbleEvent({
              id: 'BIN_LIQ_' + tsMs + '_' + (shortLiq ? 'S' : 'L'),
              time: alignToCandleTime(Math.floor(tsMs / 1000), tfSec),
              tsMs: tsMs,
              price: lPx,
              usd: Math.round(lUsd),
              isBuy: shortLiq,
              isLiq: true,
              isEstimated: false,
              source: 'BINANCE_FORCE_ORDER',
              priceType: 'AVERAGE_EXECUTION_PRICE',
              label: (shortLiq ? 'LIQ SHORT ' : 'LIQ LONG ') + fmtUsdShort(lUsd)
            });
            scheduleOverlayRender();
          }
        } catch (_) {}
      };

      ws.onclose = function () {
        if (state.wsBin !== ws) return;
        if (state.wsSym === sym && typeof document !== 'undefined' && !document.hidden) {
          state.reconnectTimer = setTimeout(function () {
            connectLiveBubblesWebSockets(sym);
          }, 2500);
        }
      };
    } catch (_) {}

    // 2. Bybit V5 Public Linear Stream: allLiquidation.{SYM}
    connectBybitLiquidationSocket(sym);
  }

  function connectBybitLiquidationSocket(sym) {
    if (state.wsBybit && state.wsBybit.readyState <= 1) return;
    try {
      var wsBy = new WebSocket('wss://stream.bybit.com/v5/public/linear');
      state.wsBybit = wsBy;
      wsBy.onopen = function () {
        if (state.wsBybit !== wsBy || state.wsSym !== sym) return;
        try {
          wsBy.send(JSON.stringify({ op: 'subscribe', args: ['allLiquidation.' + sym] }));
          if (state.bybitPingTimer) clearInterval(state.bybitPingTimer);
          state.bybitPingTimer = setInterval(function () {
            if (state.wsBybit === wsBy && wsBy.readyState === 1) {
              try { wsBy.send(JSON.stringify({ op: 'ping' })); } catch (_) {}
            }
          }, 20000);
        } catch (_) {}
      };
      wsBy.onmessage = function (ev) {
        if (state.wsBybit !== wsBy || state.wsSym !== sym) return;
        try {
          var msg = JSON.parse(ev.data);
          var rows = Array.isArray(msg && msg.data) ? msg.data : (msg && msg.data ? [msg.data] : []);
          var tfSec = getTfSeconds(getBridgeState().tf || state.tf);
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            var p = parseFloat(r.p);
            var v = parseFloat(r.v);
            var usd = p * v;
            if (!Number.isFinite(usd) || usd < 800) continue;
            var isShortLiq = String(r.S || '').toLowerCase() === 'sell';
            var ts = Number(r.T) || Date.now();
            pushBubbleEvent({
              id: 'BYB_LIQ_' + ts + '_' + (isShortLiq ? 'S' : 'L') + '_' + Math.round(p * 1000),
              time: alignToCandleTime(Math.floor(ts / 1000), tfSec),
              tsMs: ts,
              price: p,
              usd: Math.round(usd),
              isBuy: isShortLiq,
              isLiq: true,
              isEstimated: false,
              source: 'BYBIT_ALL_LIQ',
              priceType: 'BANKRUPTCY_PRICE',
              label: (isShortLiq ? 'BYBIT LIQ SHORT ' : 'BYBIT LIQ LONG ') + fmtUsdShort(usd)
            });
          }
          if (rows.length) scheduleOverlayRender();
        } catch (_) {}
      };
      wsBy.onclose = function () {
        if (state.wsBybit !== wsBy) return;
        if (state.bybitPingTimer) { clearInterval(state.bybitPingTimer); state.bybitPingTimer = null; }
        if (state.wsSym === sym && !document.hidden) {
          state.bybitReconnectTimer = setTimeout(function () {
            state.bybitReconnectTimer = null;
            if (state.wsSym === sym) connectBybitLiquidationSocket(sym);
          }, 3000);
        }
      };
    } catch (_) {}
  }

  /* =========================================================================
   * 5. CANVAS OVERLAY 60FPS: PISCINAS DE ALAVANCAGEM + HISTOGRAMA + BOLHAS
   * ========================================================================= */
  function ensureOverlayCanvas() {
    if (typeof document === 'undefined') return null;
    var stage = document.getElementById('chart-stage');
    if (!stage) return null;

    if (!state.canvas || !document.body.contains(state.canvas)) {
      var cv = document.getElementById('eq-liq-bubbles-canvas');
      if (!cv) {
        cv = document.createElement('canvas');
        cv.id = 'eq-liq-bubbles-canvas';
        cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:11;will-change:contents;transform:translateZ(0);';
        stage.appendChild(cv);
      }
      state.canvas = cv;
      state.ctx = cv.getContext('2d');
    }
    return state.canvas;
  }

  function scheduleOverlayRender() {
    if (state.rafId) return;
    if (typeof requestAnimationFrame === 'function') {
      state.rafId = requestAnimationFrame(function () {
        state.rafId = 0;
        drawLiquidityPoolsAndBubbles();
      });
    }
  }

  function drawLiquidityPoolsAndBubbles() {
    var cv = ensureOverlayCanvas();
    if (!cv || !state.ctx) return;

    var stage = cv.parentElement;
    var w = stage ? stage.clientWidth : 320;
    var h = stage ? stage.clientHeight : 300;
    var dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 2);
    var tw = Math.round(w * dpr);
    var th = Math.round(h * dpr);
    if (cv.width !== tw || cv.height !== th) {
      cv.width = tw;
      cv.height = th;
      state.lastW = w;
      state.lastH = h;
    }

    var ctx = state.ctx;
    var activePoolPack = state.prefs.showPools && state.cloudSnap && state.cloudSnap.leveragePools ? state.cloudSnap.leveragePools : state.localPools;
    if (activePoolPack && Number(activePoolPack.maxContractLeverage) > 0) {
      cv.title = 'Pools ESTIMADOS por OHLCV, OI, LSR e funding · alavancagem de referência (' + String(activePoolPack.contractLeverageScope || 'CROSS_EXCHANGE_REFERENCE') + '): ' + Number(activePoolPack.maxContractLeverage) + 'x (' + String(activePoolPack.contractLeverageSource || 'HEURISTIC_FALLBACK') + ') · MMR estimado: ' + String(activePoolPack.mmrSource || 'ESTIMATED') + ' · Livro Binance: top 100 níveis, diff sequence 100ms; RPI não visível.';
    } else {
      cv.title = 'Pools de liquidação ESTIMADOS; não representam posições privadas reais.';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var bridge = getBridgeState();
    var candles = Array.isArray(bridge.candles) ? bridge.candles : [];
    if (!candles.length) return;

    var ref = findCandleSeriesAndChart();
    var priceToY = null;
    var timeToX = null;

    if (ref.series && ref.chart) {
      priceToY = function (p) { return ref.series.priceToCoordinate(p); };
      timeToX = function (t) { return ref.chart.timeScale().timeToCoordinate(t); };
    } else {
      var vis = candles.slice(-90);
      var minP = Math.min.apply(null, vis.map(function (b) { return b.low; })) * 0.994;
      var maxP = Math.max.apply(null, vis.map(function (b) { return b.high; })) * 1.006;
      var spanP = Math.max(1e-12, maxP - minP);
      var plotW0 = Math.max(80, w - 66);
      priceToY = function (p) {
        if (p < minP * 0.95 || p > maxP * 1.05) return null;
        return h * 0.10 + ((maxP - p) / spanP) * (h * 0.72);
      };
      timeToX = function (t) {
        var idx = vis.findIndex(function (b) { return b.time >= t; });
        if (idx < 0) return null;
        return ((idx + 0.5) / vis.length) * (plotW0 * 0.92);
      };
    }

    var axisReserve = 64;
    var plotW = Math.max(80, w - axisReserve);
    var profileMaxW = Math.min(96, plotW * 0.20);

    // 1. DESENHA AS PISCINAS DE ALAVANCAGEM VIRGENS (10x / 20x / 25x / 50x / 100x)
    if (state.prefs.showPools) {
      var poolPack = (state.cloudSnap && state.cloudSnap.leveragePools)
        ? state.cloudSnap.leveragePools
        : (state.localPools || (state.localPools = computeLocalPoolsFromCandles(state.symbol, candles, bridge.eassetsCoin, bridge.fundingRate)));

      if (poolPack) {
        var allPools = []
          .concat(poolPack.shortPoolsAbove || [])
          .concat(poolPack.longPoolsBelow || []);

        var maxPoolUsd = allPools.reduce(function (m, p) { return Math.max(m, num(p.usd, 0)); }, 1);
        var usedYs = [];
        ctx.font = '700 9.5px "JetBrains Mono", monospace';

        for (var i = 0; i < allPools.length; i++) {
          var pool = allPools[i];
          var y = priceToY(pool.price);
          if (y === null || y < 10 || y > h - 24) continue;

          var ratio = Math.min(1, Math.pow(num(pool.usd, 0) / maxPoolUsd, 0.62));
          var isShortPool = pool.side === 'SHORT_LIQ';
          var bandH = Math.max(4, Math.min(14, 4 + ratio * 10));

          var grad = ctx.createLinearGradient(0, 0, plotW, 0);
          if (isShortPool) {
            grad.addColorStop(0, 'rgba(168, 85, 247, 0.03)');
            grad.addColorStop(0.65, 'rgba(245, 158, 11, ' + (0.12 + ratio * 0.16).toFixed(2) + ')');
            grad.addColorStop(1, 'rgba(245, 158, 11, ' + (0.28 + ratio * 0.22).toFixed(2) + ')');
          } else {
            grad.addColorStop(0, 'rgba(56, 189, 248, 0.03)');
            grad.addColorStop(0.65, 'rgba(56, 189, 248, ' + (0.12 + ratio * 0.16).toFixed(2) + ')');
            grad.addColorStop(1, 'rgba(56, 189, 248, ' + (0.28 + ratio * 0.22).toFixed(2) + ')');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(0, y - bandH / 2, plotW, bandH);

          var barW = Math.max(10, ratio * profileMaxW);
          ctx.fillStyle = isShortPool ? 'rgba(245, 158, 11, 0.85)' : 'rgba(56, 189, 248, 0.85)';
          ctx.fillRect(plotW - barW, y - 2, barW, 4);

          if (ratio >= 0.42 && !usedYs.some(function (uy) { return Math.abs(uy - y) < 17; })) {
            usedYs.push(y);
            var leverageSource = String(poolPack.contractLeverageSource || 'HEURISTIC_FALLBACK');
            var leverageSourceTag = leverageSource.indexOf('BITGET') >= 0 ? 'BG' : (leverageSource.indexOf('HYPERLIQUID') >= 0 ? 'HL' : 'EST');
            var maxContractTxt = Number(poolPack.maxContractLeverage) > 0
              ? ' · REF ' + Number(poolPack.maxContractLeverage) + 'x/' + leverageSourceTag
              : '';
            var tagTxt = (pool.label || (isShortPool ? '🧲 25x SHORTS' : '🩸 25x LONGS')) + ' · EST. MMR' + maxContractTxt + ' · ' + fmtUsdShort(pool.usd);
            var twTag = ctx.measureText(tagTxt).width + 10;
            var tx = Math.max(8, plotW - barW - twTag - 6);

            ctx.fillStyle = 'rgba(10, 10, 14, 0.92)';
            ctx.strokeStyle = isShortPool ? 'rgba(245, 158, 11, 0.72)' : 'rgba(56, 189, 248, 0.72)';
            ctx.lineWidth = 1;
            ctx.fillRect(tx, y - 7.5, twTag, 15);
            ctx.strokeRect(tx, y - 7.5, twTag, 15);
            ctx.fillStyle = isShortPool ? '#fbbf24' : '#38bdf8';
            ctx.fillText(tagTxt, tx + 5, y + 3);
          }
        }
      }
    }

    // 2. DESENHA AS BOLHAS AO VIVO DE BALEIAS & LIQUIDAÇÕES NOS CANDLES
    if (state.prefs.showBubbles && state.bubbles.length) {
      var minB = getDynamicMinBubbleUsd(state.symbol, candles);
      var maxB = state.bubbles.reduce(function (m, b) { return Math.max(m, b.usd); }, Math.max(minB * 2, 10000));
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';

      for (var k = 0; k < state.bubbles.length; k++) {
        var bub = state.bubbles[k];
        if (!bub.isLiq && bub.usd < minB) continue;

        var x = timeToX(bub.time);
        var yb = priceToY(bub.price);
        if (x === null || yb === null || x < 4 || x > plotW - 4 || yb < 8 || yb > h - 18) continue;

        var mag = Math.min(1, Math.pow(bub.usd / maxB, 0.52));
        var radius = bub.isLiq
          ? Math.max(9, Math.min(24, 9 + mag * 15))
          : Math.max(6, Math.min(20, 6 + mag * 14));

        ctx.beginPath();
        ctx.arc(x, yb, radius, 0, Math.PI * 2);
        if (bub.isLiq) {
          ctx.fillStyle = bub.isBuy ? 'rgba(245, 158, 11, 0.26)' : 'rgba(168, 85, 247, 0.26)';
          ctx.strokeStyle = bub.isBuy ? '#fbbf24' : '#c084fc';
          ctx.lineWidth = 1.8;
        } else {
          ctx.fillStyle = bub.isBuy ? 'rgba(0, 255, 136, 0.22)' : 'rgba(255, 30, 66, 0.22)';
          ctx.strokeStyle = bub.isBuy ? '#00ff88' : '#ff1e42';
          ctx.lineWidth = 1.4;
        }
        ctx.fill();
        ctx.stroke();

        if (bub.isLiq) {
          ctx.beginPath();
          ctx.arc(x, yb, radius + 3.5, 0, Math.PI * 2);
          ctx.strokeStyle = bub.isEstimated ? 'rgba(249, 115, 22, 0.9)' : (bub.isBuy ? 'rgba(251, 191, 36, 0.72)' : 'rgba(192, 132, 252, 0.72)');
          ctx.lineWidth = bub.isEstimated ? 1.6 : 1;
          if (bub.isEstimated && typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 2]);
          ctx.stroke();
          if (bub.isEstimated && typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        }

        if (radius >= 11) {
          ctx.fillStyle = '#ffffff';
          ctx.fillText(fmtUsdShort(bub.usd), x, yb + 3);
        }
        if (bub.isLiq && (bub.isEstimated || bub.priceType === 'BANKRUPTCY_PRICE')) {
          ctx.font = '700 7px "JetBrains Mono", monospace';
          ctx.fillStyle = bub.isEstimated ? '#fb923c' : '#c4b5fd';
          ctx.fillText(bub.isEstimated ? 'EST' : 'BK', x, yb - radius - 3);
          ctx.font = '700 9px "JetBrains Mono", monospace';
        }
      }
      ctx.textAlign = 'left';
    }
  }

  /* =========================================================================
   * 6. INJEÇÃO DOS BOTÕES TÁTEIS NO TOPO DO CHART & HOOKS DE EVENTOS
   * ========================================================================= */
  function injectToolbarButtons() {
    if (typeof document === 'undefined') return;
    var anchorBtn = document.getElementById('btn-ind-liq');
    if (!anchorBtn || !anchorBtn.parentElement) return;

    var makeStyle = function (on) {
      return on
        ? 'px-2 border bg-terminal-850 text-white border-terminal-700 font-bold transition'
        : 'px-2 border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
    };

    if (!document.getElementById('btn-ind-pools-lev')) {
      var btnPools = document.createElement('button');
      btnPools.id = 'btn-ind-pools-lev';
      btnPools.type = 'button';
      btnPools.title = 'Pools ESTIMADOS de liquidação por alavancagem (MMR, OI, LSR e funding); não são posições reais de clientes.';
      btnPools.textContent = '🎚️ Pools';
      btnPools.className = makeStyle(state.prefs.showPools);
      btnPools.onclick = function () {
        state.prefs.showPools = !state.prefs.showPools;
        btnPools.className = makeStyle(state.prefs.showPools);
        savePrefs();
        scheduleOverlayRender();
      };
      anchorBtn.insertAdjacentElement('afterend', btnPools);
    }

    if (!document.getElementById('btn-ind-bubbles')) {
      var btnBub = document.createElement('button');
      btnBub.id = 'btn-ind-bubbles';
      btnBub.type = 'button';
      btnBub.title = 'Bolhas Ao Vivo de Baleias (@aggTrade) & Liquidações';
      btnBub.textContent = '🫧 Bolhas';
      btnBub.className = makeStyle(state.prefs.showBubbles);
      btnBub.onclick = function () {
        state.prefs.showBubbles = !state.prefs.showBubbles;
        btnBub.className = makeStyle(state.prefs.showBubbles);
        savePrefs();
        scheduleOverlayRender();
      };
      var refEl = document.getElementById('btn-ind-pools-lev') || anchorBtn;
      refEl.insertAdjacentElement('afterend', btnBub);
    }
  }

  function handleContextChange(forceReset) {
    var st = getBridgeState();
    var nextSym = normSym(st.symbol || (typeof document !== 'undefined' && document.getElementById('sym-input')?.value) || 'BTCUSDT');
    var nextTf = String(st.tf || '15m').toLowerCase();

    if (forceReset || nextSym !== state.symbol || nextTf !== state.tf) {
      state.symbol = nextSym;
      state.tf = nextTf;
      state.bubbles = [];
      state.localPools = null;
      state.cloudSnap = null;
      syncCloudLiquidityForSymbol(nextSym);
      connectLiveBubblesWebSockets(nextSym);
    }

    if (Array.isArray(st.candles) && st.candles.length >= 24) {
      state.localPools = computeLocalPoolsFromCandles(nextSym, st.candles, st.eassetsCoin, st.fundingRate);
    }
    scheduleOverlayRender();
  }

  function boot() {
    if (state.hooked || typeof document === 'undefined') return;
    state.hooked = true;

    injectToolbarButtons();
    ensureOverlayCanvas();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('eq:main-candles-updated', function () { handleContextChange(false); });
      window.addEventListener('eq:chart-context-updated', function () { handleContextChange(false); });
      window.addEventListener('eq:main-chart-range-changed', scheduleOverlayRender);
      window.addEventListener('eq:main-kline-updated', scheduleOverlayRender);
      window.addEventListener('resize', scheduleOverlayRender);
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && state.wsSym && (!state.wsBin || state.wsBin.readyState >= 2)) connectLiveBubblesWebSockets(state.wsSym);
        if (!document.hidden && state.wsSym && (!state.wsBybit || state.wsBybit.readyState >= 2)) connectBybitLiquidationSocket(state.wsSym);
      });
    }

    var mount = document.getElementById('tv-chart-mount');
    if (mount) {
      mount.addEventListener('wheel', scheduleOverlayRender, { passive: true });
      mount.addEventListener('pointermove', function (ev) { if (ev.buttons > 0) scheduleOverlayRender(); }, { passive: true });
      mount.addEventListener('touchmove', scheduleOverlayRender, { passive: true });
    }

    setTimeout(function () { handleContextChange(true); }, 350);

    state.cloudTimer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      var cutoff = Date.now() - 2700000;
      state.bubbles = state.bubbles.filter(function (b) { return (b.tsMs || Date.now()) >= cutoff; });
      if (state.symbol) syncCloudLiquidityForSymbol(state.symbol);
      scheduleOverlayRender();
    }, 22000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    getState: function () {
      return {
        symbol: state.symbol,
        tf: state.tf,
        prefs: Object.assign({}, state.prefs),
        bubblesCount: state.bubbles.length,
        hasCloudSnap: Boolean(state.cloudSnap),
        localPools: state.localPools
      };
    },
    computeLocalPoolsFromCandles: computeLocalPoolsFromCandles,
    syncCloudLiquidityForSymbol: syncCloudLiquidityForSymbol,
    connectLiveBubblesWebSockets: connectLiveBubblesWebSockets,
    drawLiquidityPoolsAndBubbles: drawLiquidityPoolsAndBubbles,
    boot: boot
  };
});

/**
 * ENCRYPTOS QUANT v5 — MÓDULO 2/5: LTA/LTB AUTOMÁTICAS (PIVÔS 3 VELAS), EMAs 29/46/99,
 * FERRAMENTAS INTERATIVAS (MOVER / LINHA / RÉGUA) & FORÇA DE ALINHAMENTO MULTI-TIMEFRAME
 * Arquivo Oficial: js/market/trendlines-ltb.js
 * Global / Node:   window.EncryptosTrendlinesLtb (v1.0.2)
 *
 * Regras Invioláveis & Garantias Técnicas (Zero-Build • UMD/IIFE • Safari iOS & Node.js 20 VM):
 *  1. Pivôs Causais de 3 Velas (gráfico ao vivo, exigindo fechamento da vela à direita) e
 *     Modo Estrito de 2 Velas à Direita p/ Backtest/ML (Zero Look-Ahead Bias);
 *  2. Auto-detecção de LTB (topos descendentes) e LTA (fundos ascendentes) com contagem de toques,
 *     auditoria multi-TF (TF atual + 1h + 4h) e registro exato:
 *     "ROMPEU dd/MM, HH:mm · fechou X (linha Y)" + marcador visual "↑ rompeu" / "↓ perdeu";
 *  3. EMAs Institucionais 29 / 46 / 99 + Suporte/Resistência de 24 velas no Lightweight Charts;
 *  4. Barra Interativa Touch/Mouse [ mover | linha | régua ] com bolinhas das pontas arrastáveis
 *     no iPhone e PC sem bloquear o pinch-zoom nativo no modo mover, + medição de ROE 10x pós-0,15%;
 *  5. Painel "Força de Alinhamento Multi-Timeframe — EXP (Força Relativa vs BTC)" (1D, 4H, 1H + 15m/5m)
 *     com fallback automático via Klines contra o BTCUSDT quando o ativo não estiver no lote eAssets.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosTrendlinesLtb = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {

  var VERSION = '1.0.2';
  var ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-trendlines-ltb-style-v1';
  var LS_PREFS_KEY = 'eq5_ltb_prefs_v1';
  var MOBILE_PRESET_KEY = 'eq5_ltb_mobile_clean_v1';
  var IS_COMPACT_MOBILE = !!(root && typeof root.matchMedia === 'function' && root.matchMedia('(max-width: 767px)').matches);
  var LS_LINES_KEY = 'eq5_custom_trendlines_v1';
  var KLINE_TTL_MS = 30000;

  var TF_SECONDS = {
    '1m': 60, '3m': 180, '5m': 300, '15m': 900,
    '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400
  };

  // Noise filters scale with candle duration; the right-side pivot confirmation remains causal.
  var TF_TREND_PROFILES = {
    '1m':  { pivotWing: 2, minSpanBars: 6, minSwingAtr: 0.55, touchAtr: 0.22, touchPct: 0.0012, minTouchGap: 2, breakBufferAtr: 0.16, maxDistanceAtr: 7.0 },
    '3m':  { pivotWing: 2, minSpanBars: 5, minSwingAtr: 0.52, touchAtr: 0.23, touchPct: 0.0013, minTouchGap: 2, breakBufferAtr: 0.16, maxDistanceAtr: 7.5 },
    '5m':  { pivotWing: 2, minSpanBars: 5, minSwingAtr: 0.50, touchAtr: 0.24, touchPct: 0.0014, minTouchGap: 2, breakBufferAtr: 0.17, maxDistanceAtr: 7.5 },
    '15m': { pivotWing: 2, minSpanBars: 4, minSwingAtr: 0.48, touchAtr: 0.25, touchPct: 0.0015, minTouchGap: 2, breakBufferAtr: 0.18, maxDistanceAtr: 8.0 },
    '30m': { pivotWing: 2, minSpanBars: 4, minSwingAtr: 0.52, touchAtr: 0.26, touchPct: 0.0016, minTouchGap: 2, breakBufferAtr: 0.18, maxDistanceAtr: 8.0 },
    '1h':  { pivotWing: 2, minSpanBars: 4, minSwingAtr: 0.58, touchAtr: 0.28, touchPct: 0.0017, minTouchGap: 2, breakBufferAtr: 0.20, maxDistanceAtr: 8.5 },
    '4h':  { pivotWing: 3, minSpanBars: 4, minSwingAtr: 0.70, touchAtr: 0.30, touchPct: 0.0019, minTouchGap: 2, breakBufferAtr: 0.22, maxDistanceAtr: 9.0 },
    '1d':  { pivotWing: 3, minSpanBars: 3, minSwingAtr: 0.82, touchAtr: 0.32, touchPct: 0.0022, minTouchGap: 1, breakBufferAtr: 0.24, maxDistanceAtr: 10.0 }
  };

  function getTrendlineProfile(tf) {
    var key = normTf(tf);
    var profile = TF_TREND_PROFILES[key] || TF_TREND_PROFILES['15m'];
    return Object.assign({ timeframe: key }, profile);
  }

  var klineCache = new Map();
  var capturedDeps = null;

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS, FORMATAÇÃO PT-BR & ARMAZENAMENTO SEGURO (iOS SAFARI)
   * ========================================================================= */
  function num(v, fb) {
    var fallback = fb === undefined ? null : fb;
    if (v === null || v === undefined || v === '') return fallback;
    var n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return 'BTCUSDT';
    return s.endsWith('USDT') ? s : s + 'USDT';
  }

  function shortSym(sym) {
    return normSym(sym).replace(/USDT$/, '');
  }

  function normTf(tf) {
    var t = String(tf || '5m').trim();
    if (t === '1D' || t === '1d') return '1d';
    if (t === '1H' || t === '1h') return '1h';
    if (t === '4H' || t === '4h') return '4h';
    return t.toLowerCase();
  }

  function dispTf(tf) {
    var t = normTf(tf);
    if (t === '1d') return '1D';
    return t;
  }

  function escHtml(str) {
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function fmtPrice(p, extraPrecision) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    var add = extraPrecision ? 2 : 0;
    if (n >= 10000) return n.toFixed(1 + Math.min(1, add));
    if (n >= 100) return n.toFixed(2 + Math.min(1, add));
    if (n >= 1) return n.toFixed(4 + Math.min(2, add));
    if (n >= 0.01) return n.toFixed(5 + add);
    return n.toFixed(6 + Math.min(2, add));
  }

  function fmtSigned(v, dec, suf) {
    var d = dec === undefined ? 2 : dec;
    var s = suf === undefined ? '' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(d) + s;
  }

  function fmtDateShortPt(timeSec) {
    var sec = Number(timeSec);
    if (!Number.isFinite(sec) || sec <= 0) return '--/-- --:--';
    var d = new Date(sec > 1e11 ? sec : sec * 1000);
    var pad = function (x) { return String(x).padStart(2, '0'); };
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ', ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fmtTimeOnlyPt(timeSec) {
    var sec = Number(timeSec);
    if (!Number.isFinite(sec) || sec <= 0) return '--:--';
    var d = new Date(sec > 1e11 ? sec : sec * 1000);
    var pad = function (x) { return String(x).padStart(2, '0'); };
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function safeLsGet(key, fb) {
    try {
      if (typeof localStorage === 'undefined') return fb;
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) { return fb; }
  }

  function safeLsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function drawRoundRect(ctx, x, y, w, h, r) {
    var rad = Math.min(r || 6, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, rad);
      return;
    }
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function calcEmaSeries(values, period) {
    var n = Array.isArray(values) ? values.length : 0;
    var out = new Array(n).fill(0);
    if (!n) return out;
    var k = 2 / (period + 1);
    var prev = Number(values[0]) || 0;
    out[0] = prev;
    for (var i = 1; i < n; i++) {
      var v = Number(values[i]);
      prev = Number.isFinite(v) ? (v * k + prev * (1 - k)) : prev;
      out[i] = prev;
    }
    return out;
  }

  function calcAtrSeries(candles, period) {
    var p = period || 14;
    var n = Array.isArray(candles) ? candles.length : 0;
    var out = new Array(n).fill(0);
    if (!n) return out;
    var prevAtr = Math.max(1e-9, candles[0].high - candles[0].low);
    out[0] = prevAtr;
    for (var i = 1; i < n; i++) {
      var c = candles[i], pc = candles[i - 1].close;
      var tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
      prevAtr = (prevAtr * (p - 1) + tr) / p;
      out[i] = prevAtr;
    }
    return out;
  }

  function readEasScalar(coinObj, key) {
    if (!coinObj || typeof coinObj !== 'object') return null;
    var raw = coinObj[key];
    if (raw === null || raw === undefined) return null;
    if (Array.isArray(raw)) {
      if (!raw.length) return null;
      var last = raw[raw.length - 1];
      return num(Array.isArray(last) ? last[last.length - 1] : last, null);
    }
    return num(raw, null);
  }

  function getLiveEassetsMap() {
    if (!root) return {};
    try {
      var c = root.__ENCRYPTOS_CLOUD_LATEST__ && (root.__ENCRYPTOS_CLOUD_LATEST__.coins || root.__ENCRYPTOS_CLOUD_LATEST__.data);
      if (c && typeof c === 'object' && Object.keys(c).length) return c;
    } catch (_) {}
    var ls = safeLsGet('eq_cloud_standardized_latest_v1', null);
    return (ls && (ls.coins || ls.data)) ? (ls.coins || ls.data) : {};
  }

  function unpackMatrix500Coin(batchObj, sym) {
    if (!batchObj || !batchObj.matrix || !Array.isArray(batchObj.matrix.cols) || !batchObj.matrix.rows) return null;
    if (root && root.EncryptosMarketFeeds && typeof root.EncryptosMarketFeeds.unpackSingleCoinFromMatrix500 === 'function') {
      try { return root.EncryptosMarketFeeds.unpackSingleCoinFromMatrix500(batchObj, sym); } catch (_) {}
    }
    var cols = batchObj.matrix.cols;
    var row = batchObj.matrix.rows[sym] || batchObj.matrix.rows[shortSym(sym)];
    if (!Array.isArray(row) || !row.length) return null;
    var idx = {};
    for (var i = 0; i < cols.length; i++) idx[cols[i]] = i;
    var g = function (k) {
      var p = idx[k];
      return (p !== undefined && p < row.length && Number.isFinite(Number(row[p]))) ? Number(row[p]) : null;
    };
    return {
      price: g('p'),
      'exp:1m': g('e1'), 'exp:5m': g('e5'), 'exp:15m': g('e15'), 'exp:1h': g('e1h'), 'exp:4h': g('e4h'),
      'exp_btc:1m': g('eb1'), 'exp_btc:5m': g('eb5'), 'exp_btc:15m': g('eb15'), 'exp_btc:1h': g('eb1h'), 'exp_btc:4h': g('eb4h')
    };
  }

  function getLiveCoinEas(symbol) {
    var sym = normSym(symbol);
    try {
      var d = root.EncryptosCloudSync && root.EncryptosCloudSync.getCoinSnapshot && root.EncryptosCloudSync.getCoinSnapshot(sym);
      if (d && typeof d === 'object') return d;
    } catch (_) {}
    var map = getLiveEassetsMap();
    if (map[sym]) return map[sym];
    var cloudBatch = (root && root.__ENCRYPTOS_CLOUD_LATEST__) || safeLsGet('eq_cloud_standardized_latest_v1', null);
    return unpackMatrix500Coin(cloudBatch, sym);
  }

  /* =========================================================================
   * 2. FETCH RESILIENTE DE KLINES (SUPORTE 1000PEPE / FUTUROS + SPOT VISION)
   * ========================================================================= */
  function mapRawKline(k, mult) {
    var sc = mult || 1;
    var tRaw = Number(k[0]);
    var o = parseFloat(k[1]) * sc, h = parseFloat(k[2]) * sc, l = parseFloat(k[3]) * sc, c = parseFloat(k[4]) * sc;
    var vCoin = (parseFloat(k[5]) || 0) / sc;
    var qVol = parseFloat(k[7]) || (vCoin * c);
    return {
      time: tRaw > 1e11 ? Math.floor(tRaw / 1000) : Math.floor(tRaw),
      open: o, high: h, low: l, close: c,
      volume: qVol > 0 ? qVol : vCoin * c
    };
  }

  async function fetchCandlesSafe(symbol, tf, limit) {
    var sym = normSym(symbol);
    var iv = normTf(tf) === '1d' ? '1d' : normTf(tf);
    var lim = Math.max(30, Math.min(320, Number(limit) || 140));
    var key = sym + ':' + iv + ':' + lim;
    var hit = klineCache.get(key);
    if (hit && (Date.now() - hit.ts) < KLINE_TTL_MS) return hit.rows;
    if (typeof fetch !== 'function') return [];

    var urls = [
      { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + sym + '&interval=' + iv + '&limit=' + lim, m: 1 },
      { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + sym + '&interval=' + iv + '&limit=' + lim, m: 1 }
    ];
    if (/^1000000[A-Z0-9]+USDT$/.test(sym)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + sym.slice(7) + '&interval=' + iv + '&limit=' + lim, m: 1000000 });
    } else if (/^1000[A-Z0-9]+USDT$/.test(sym)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + sym.slice(4) + '&interval=' + iv + '&limit=' + lim, m: 1000 });
    }

    for (var i = 0; i < urls.length; i++) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, 4500) : null;
      try {
        var r = await fetch(urls[i].u, ctrl ? { signal: ctrl.signal } : undefined);
        if (tm) clearTimeout(tm);
        if (!r || !r.ok) continue;
        var arr = await r.json();
        if (Array.isArray(arr) && arr.length >= 16) {
          var mult = urls[i].m;
          var rows = arr.map(function (row) { return mapRawKline(row, mult); });
          klineCache.set(key, { ts: Date.now(), rows: rows });
          if (klineCache.size > 160) klineCache.delete(klineCache.keys().next().value);
          return rows;
        }
      } catch (_) { if (tm) clearTimeout(tm); }
    }
    return [];
  }

  /* =========================================================================
   * 3. MOTOR MATEMÁTICO DE PIVÔS CAUSAIS (3 VELAS) & AUTO LTB / LTA
   * ========================================================================= */
  function resolveLastClosedIndex(candles, tf, nowSec) {
    if (!Array.isArray(candles) || !candles.length) return -1;
    if (candles.length < 2) return 0;
    var tfSec = TF_SECONDS[normTf(tf)] || 300;
    var lastIdx = candles.length - 1;
    var tBar = candles[lastIdx].time > 1e11 ? Math.floor(candles[lastIdx].time / 1000) : candles[lastIdx].time;
    var now = Number.isFinite(Number(nowSec)) ? Number(nowSec) : Math.floor(Date.now() / 1000);
    return now >= (tBar + tfSec) ? lastIdx : (lastIdx - 1);
  }

  /**
   * Detecta pivôs causais sem olhar velas não-fechadas:
   * - Gráfico ao vivo (default): pivôs de 3 velas (left=1, right=1 confirmado);
   * - Backtest / ML (strictBacktest=true): fractal de 5 velas (left=2, right=2 confirmados).
   */
  function detectCausalPivots(candles, tf, opts) {
    var cfg = opts || {};
    var profile = getTrendlineProfile(tf);
    var wing = Number.isFinite(Number(cfg.wing)) ? Math.max(1, Math.floor(Number(cfg.wing))) : (cfg.strictBacktest ? Math.max(2, profile.pivotWing) : profile.pivotWing);
    var closedIdx = cfg.maxEvalIdx !== undefined ? cfg.maxEvalIdx : resolveLastClosedIndex(candles, tf, cfg.nowSec);
    var highs = [], lows = [];
    if (!Array.isArray(candles) || closedIdx < wing * 2 + 1) return { highs: highs, lows: lows, closedIdx: closedIdx };

    var startIdx = Math.max(wing, closedIdx - (cfg.lookback || 160));
    var endPivotIdx = closedIdx - wing;

    for (var p = startIdx; p <= endPivotIdx; p++) {
      var ch = candles[p].high, cl = candles[p].low;
      var isHigh = true, isLow = true;
      for (var w = 1; w <= wing; w++) {
        if (ch < candles[p - w].high || ch < candles[p + w].high) isHigh = false;
        if (w === 1 && ch === candles[p - 1].high && ch === candles[p + 1].high) isHigh = false;
        if (cl > candles[p - w].low || cl > candles[p + w].low) isLow = false;
        if (w === 1 && cl === candles[p - 1].low && cl === candles[p + 1].low) isLow = false;
      }
      var tSec = candles[p].time > 1e11 ? Math.floor(candles[p].time / 1000) : candles[p].time;
      if (isHigh) highs.push({ idx: p, time: tSec, price: ch });
      if (isLow) lows.push({ idx: p, time: tSec, price: cl });
    }
    return { highs: highs, lows: lows, closedIdx: closedIdx };
  }

  function projectLinePriceByTime(t1, p1, t2, p2, targetTime) {
    if (t2 === t1) return p2;
    return p1 + ((p2 - p1) / (t2 - t1)) * (targetTime - t1);
  }

  /**
   * Avalia uma linha manual ou automática sobre o array de candles para detectar toques e ROMPIMENTO exato.
   */
  function auditLineBreakout(candles, lineObj, tf, nowSec) {
    if (!Array.isArray(candles) || candles.length < 5 || !lineObj) return lineObj;
    var closedIdx = resolveLastClosedIndex(candles, tf, nowSec);
    var atrArr = calcAtrSeries(candles, 14);
    var t1 = Number(lineObj.t1), p1 = Number(lineObj.p1), t2 = Number(lineObj.t2), p2 = Number(lineObj.p2);
    if (t2 < t1) {
      var tmpT = t1; t1 = t2; t2 = tmpT;
      var tmpP = p1; p1 = p2; p2 = tmpP;
    }
    var kind = lineObj.kind || (p2 <= p1 ? 'LTB' : 'LTA');

    var touches = 0;
    var broken = false, breakIdx = -1, breakTime = 0, breakClose = 0, breakLinePrice = 0;

    for (var i = 0; i <= closedIdx; i++) {
      var bar = candles[i];
      var bt = bar.time > 1e11 ? Math.floor(bar.time / 1000) : bar.time;
      if (bt < t1) continue;
      var lPx = projectLinePriceByTime(t1, p1, t2, p2, bt);
      if (lPx <= 0) continue;
      var atr = Math.max(atrArr[i] || 0, bar.close * 0.002);
      var touchTol = Math.max(atr * 0.28, lPx * 0.0018);

      if (!broken) {
        if (kind === 'LTB') {
          if (Math.abs(bar.high - lPx) <= touchTol && bar.close <= lPx * 1.0005) touches++;
          if (bt > t2 && bar.close > lPx * 1.0003 && bar.close > bar.open) {
            broken = true; breakIdx = i; breakTime = bt; breakClose = bar.close; breakLinePrice = lPx;
          }
        } else {
          if (Math.abs(bar.low - lPx) <= touchTol && bar.close >= lPx * 0.9995) touches++;
          if (bt > t2 && bar.close < lPx * 0.9997 && bar.close < bar.open) {
            broken = true; breakIdx = i; breakTime = bt; breakClose = bar.close; breakLinePrice = lPx;
          }
        }
      }
    }

    var lastBar = candles[candles.length - 1];
    var lastTime = lastBar.time > 1e11 ? Math.floor(lastBar.time / 1000) : lastBar.time;
    var currentLinePrice = projectLinePriceByTime(t1, p1, t2, p2, lastTime);

    return Object.assign({}, lineObj, {
      t1: t1, p1: p1, t2: t2, p2: p2,
      kind: kind,
      tf: normTf(lineObj.tf || tf),
      touches: Math.max(2, touches),
      broken: broken,
      breakIdx: breakIdx,
      breakTime: breakTime,
      breakClose: breakClose,
      breakLinePrice: breakLinePrice,
      currentLinePrice: currentLinePrice,
      drawnTime: lineObj.drawnTime || t2
    });
  }

  /**
   * Encontra automaticamente a melhor LTB (topos descendentes) e LTA (fundos ascendentes)
   * usando pivôs de 3 velas (ou 5 no modo backtest).
   */
  function computeAutoTrendlines(candles, tf, opts) {
    var cfg = opts || {};
    var normInterval = normTf(tf);
    var profile = cfg.legacyV14 === true
      ? { minSpanBars:3,minSwingAtr:0,touchAtr:0.28,touchPct:0.0018,minTouchGap:0,breakBufferAtr:0.16,maxDistanceAtr:8.5 }
      : getTrendlineProfile(normInterval);
    // Restore v1.4 geometry, not its 96%-elapsed heuristic for calling a candle closed.
    if (cfg.legacyV14 === true) cfg = Object.assign({}, cfg, { strictBacktest:true,wing:2 });
    if (!Array.isArray(candles) || candles.length < 18) {
      return { tf: normInterval, ltb: null, lta: null, activeLtb: null, brokenLtb: null, res24: 0, sup24: 0, ema29: [], ema46: [], ema99: [] };
    }

    var piv = detectCausalPivots(candles, normInterval, cfg);
    var closedIdx = piv.closedIdx;
    var atrArr = calcAtrSeries(candles, 14);
    var closes = candles.map(function (c) { return c.close; });
    var ema29 = calcEmaSeries(closes, 29);
    var ema46 = calcEmaSeries(closes, 46);
    var ema99 = calcEmaSeries(closes, 99);

    var win24 = candles.slice(Math.max(0, closedIdx - 23), closedIdx + 1);
    var res24 = win24.length ? Math.max.apply(null, win24.map(function (b) { return b.high; })) : candles[closedIdx].high;
    var sup24 = win24.length ? Math.min.apply(null, win24.map(function (b) { return b.low; })) : candles[closedIdx].low;

    function selectBestCandidates(pivots, isLtb) {
      if (pivots.length < 2) return { bestPrimary: null, bestActive: null, bestBroken: null };
      // Prioriza os pivôs mais expressivos + recentes (máx 18 âncoras p/ performance < 1ms)
      var sortedAnchor1 = pivots.slice().sort(function (a, b) {
        return isLtb ? (b.price - a.price) : (a.price - b.price);
      }).slice(0, 14);
      var recentPivots = pivots.slice(-16);
      var poolMap = new Map();
      sortedAnchor1.concat(recentPivots).forEach(function (p) { poolMap.set(p.idx, p); });
      var pool = Array.from(poolMap.values()).sort(function (a, b) { return a.idx - b.idx; });

      var bestActive = null, bestActiveScore = -1e9;
      var bestBroken = null, bestBrokenScore = -1e9;

      for (var a = 0; a < pool.length - 1; a++) {
        var p1 = pool[a];
        for (var b = a + 1; b < pool.length; b++) {
          var p2 = pool[b];
          var spanBars = p2.idx - p1.idx;
          if (spanBars < profile.minSpanBars) continue;
          if (isLtb && p2.price >= p1.price * 0.9992) continue;
          if (!isLtb && p2.price <= p1.price * 1.0008) continue;

          var slopePerBar = (p2.price - p1.price) / spanBars;
          var refAtr = Math.max(atrArr[p2.idx] || 0, p2.price * 0.0025);
          if (Math.abs(p2.price - p1.price) < refAtr * profile.minSwingAtr) continue;
          if (Math.abs(slopePerBar) > refAtr * 1.45) continue; // Evita linhas quase verticais

          var violatedBetween = false;
          var touches = 0;
          var lastTouchIdx = -9999;
          var broken = false, breakIdx = -1, breakTime = 0, breakClose = 0, breakLinePrice = 0;

          for (var k = p1.idx; k <= closedIdx; k++) {
            var bar = candles[k];
            var lPx = p1.price + slopePerBar * (k - p1.idx);
            if (lPx <= 0) { violatedBetween = true; break; }
            var atrK = Math.max(atrArr[k] || refAtr, bar.close * 0.002);
            var bodyBreakTol = atrK * profile.breakBufferAtr;
            var touchTol = Math.max(atrK * profile.touchAtr, lPx * profile.touchPct);

            if (k <= p2.idx) {
              if (isLtb && bar.close > lPx + bodyBreakTol) { violatedBetween = true; break; }
              if (!isLtb && bar.close < lPx - bodyBreakTol) { violatedBetween = true; break; }
              var anchorTouch = isLtb ? Math.abs(bar.high - lPx) <= touchTol : Math.abs(bar.low - lPx) <= touchTol;
              if (anchorTouch && k - lastTouchIdx >= profile.minTouchGap) { touches++; lastTouchIdx = k; }
            } else if (!broken) {
              if (isLtb) {
                if (Math.abs(bar.high - lPx) <= touchTol && bar.close <= lPx * 1.0004 && k - lastTouchIdx >= profile.minTouchGap) { touches++; lastTouchIdx = k; }
                if (bar.close > lPx * 1.0003 && (bar.close > bar.open || bar.close > lPx + bodyBreakTol)) {
                  broken = true;
                  breakIdx = k;
                  breakTime = bar.time > 1e11 ? Math.floor(bar.time / 1000) : bar.time;
                  breakClose = bar.close;
                  breakLinePrice = lPx;
                }
              } else {
                if (Math.abs(bar.low - lPx) <= touchTol && bar.close >= lPx * 0.9996 && k - lastTouchIdx >= profile.minTouchGap) { touches++; lastTouchIdx = k; }
                if (bar.close < lPx * 0.9997 && (bar.close < bar.open || bar.close < lPx - bodyBreakTol)) {
                  broken = true;
                  breakIdx = k;
                  breakTime = bar.time > 1e11 ? Math.floor(bar.time / 1000) : bar.time;
                  breakClose = bar.close;
                  breakLinePrice = lPx;
                }
              }
            }
          }

          if (violatedBetween) continue;
          touches = Math.max(2, touches);

          var curClose = candles[closedIdx].close;
          var curLinePx = p1.price + slopePerBar * (closedIdx - p1.idx);
          if (curLinePx <= 0) continue;

          var cand = {
            id: 'auto_' + (isLtb ? 'ltb' : 'lta') + '_' + normInterval + '_' + p1.time,
            auto: true,
            kind: isLtb ? 'LTB' : 'LTA',
            tf: normInterval,
            idx1: p1.idx, t1: p1.time, p1: p1.price,
            idx2: p2.idx, t2: p2.time, p2: p2.price,
            drawnTime: p1.time,
            confirmedTime: p2.time,
            touches: touches,
            broken: broken,
            breakIdx: breakIdx,
            breakTime: breakTime,
            breakClose: breakClose,
            breakLinePrice: breakLinePrice,
            currentLinePrice: curLinePx
          };

          if (broken) {
            var barsSinceBreak = closedIdx - breakIdx;
            // Mantém rompimentos recentes (até 32 velas) onde o preço sustentou o rompimento!
            var sustained = isLtb ? (curClose >= breakLinePrice * 0.994) : (curClose <= breakLinePrice * 1.006);
            if (barsSinceBreak <= 32 && sustained) {
              var bScore = touches * 22 + Math.min(35, spanBars * 0.9) - barsSinceBreak * 1.8;
              if (bScore > bestBrokenScore) {
                bestBrokenScore = bScore;
                bestBroken = cand;
              }
            }
          } else {
            var distAtr = Math.abs(curLinePx - curClose) / Math.max(refAtr, 1e-9);
            if (distAtr <= profile.maxDistanceAtr) {
              var aScore = touches * 24 + Math.min(35, spanBars * 0.85) - distAtr * 4.2;
              if (aScore > bestActiveScore) {
                bestActiveScore = aScore;
                bestActive = cand;
              }
            }
          }
        }
      }

      // Se houve rompimento recente sustentado (ex: WAL/USDT rompeu há poucas velas), destaca-o; senão exibe a linha ativa mais próxima
      var bestPrimary = (bestBroken && (closedIdx - bestBroken.breakIdx <= 18 || !bestActive))
        ? bestBroken
        : (bestActive || bestBroken);

      return { bestPrimary: bestPrimary, bestActive: bestActive, bestBroken: bestBroken };
    }

    var ltbPack = selectBestCandidates(piv.highs, true);
    var ltaPack = selectBestCandidates(piv.lows, false);

    return {
      tf: normInterval,
      ltb: ltbPack.bestPrimary,
      activeLtb: ltbPack.bestActive,
      brokenLtb: ltbPack.bestBroken,
      lta: ltaPack.bestPrimary,
      activeLta: ltaPack.bestActive,
      brokenLta: ltaPack.bestBroken,
      res24: res24,
      sup24: sup24,
      ema29: ema29,
      ema46: ema46,
      ema99: ema99,
      pivotsCount: piv.highs.length + piv.lows.length
    };
  }

  /* =========================================================================
   * 4. FORÇA DE ALINHAMENTO MULTI-TIMEFRAME — EXP (FORÇA RELATIVA vs BTC)
   * ========================================================================= */
  function calcSyntheticExpFromCandles(candles) {
    if (!Array.isArray(candles) || candles.length < 18) return null;
    var closes = candles.map(function (c) { return c.close; });
    var e9 = calcEmaSeries(closes, 9);
    var e21 = calcEmaSeries(closes, 21);
    var last = closes.length - 1;
    if (e21[last] <= 0) return null;
    return Number((((e9[last] - e21[last]) / e21[last]) * 1000).toFixed(2));
  }

  async function computeMtfAlignment(symbol, coinEasOverride) {
    var sym = normSym(symbol);
    var isBtc = sym === 'BTCUSDT';
    var map = getLiveEassetsMap();
    var coinEas = coinEasOverride || getLiveCoinEas(sym);
    var btcEas = map.BTCUSDT || getLiveCoinEas('BTCUSDT');

    var tfs = [
      { key: '1D', klineTf: '1d', label: 'EXP 1D (Diário)' },
      { key: '4h', klineTf: '4h', label: 'EXP 4H (4 Horas)' },
      { key: '1h', klineTf: '1h', label: 'EXP 1H (1 Hora)' },
      { key: '15m', klineTf: '15m', label: 'EXP 15m (15 Min)' },
      { key: '5m', klineTf: '5m', label: 'EXP 5m (5 Min)' }
    ];

    var rows = [];
    var missingTfs = [];

    for (var i = 0; i < tfs.length; i++) {
      var item = tfs[i];
      var eb = isBtc ? readEasScalar(coinEas, 'exp:' + item.key) : readEasScalar(coinEas, 'exp_btc:' + item.key);
      var eu = readEasScalar(coinEas, 'exp:' + item.key);
      if (!isBtc && (eb === null || eb === 0) && eu !== null && btcEas) {
        var beu = readEasScalar(btcEas, 'exp:' + item.key);
        if (beu !== null && (eu !== 0 || beu !== 0)) eb = Number((eu - beu).toFixed(2));
      }
      rows.push({
        key: item.key,
        klineTf: item.klineTf,
        label: item.label,
        expBtc: eb,
        expUsd: eu
      });
      if (eb === null && (item.key === '1D' || item.key === '4h' || item.key === '1h')) {
        missingTfs.push(item);
      }
    }

    // Fallback gratuito via Klines Binance caso o ativo não tenha 1D/4h/1h no lote eAssets
    if (missingTfs.length > 0 && typeof fetch === 'function') {
      await Promise.all(missingTfs.map(async function (mItem) {
        var pair = await Promise.all([
          fetchCandlesSafe(sym, mItem.klineTf, 45),
          isBtc ? Promise.resolve([]) : fetchCandlesSafe('BTCUSDT', mItem.klineTf, 45)
        ]);
        var cExp = calcSyntheticExpFromCandles(pair[0]);
        var bExp = isBtc ? 0 : (calcSyntheticExpFromCandles(pair[1]) || 0);
        for (var r = 0; r < rows.length; r++) {
          if (rows[r].key === mItem.key && cExp !== null) {
            rows[r].expUsd = cExp;
            rows[r].expBtc = isBtc ? cExp : Number((cExp - bExp).toFixed(2));
          }
        }
      }));
    }

    var d1 = rows[0].expBtc || 0;
    var h4 = rows[1].expBtc || 0;
    var h1 = rows[2].expBtc || 0;
    var m5 = rows[4].expBtc || 0;

    var diagTitle = 'Consolidação Estrutural';
    var diagText = 'A força relativa está mista entre os períodos diários e de curto prazo.';
    var diagTone = 'sem-neutral';

    if (d1 > 0 && h4 > 0 && h1 > 0) {
      diagTitle = 'Alinhamento Institucional Pleno';
      diagText = 'Força relativa positiva contra o BTC sincronizada no Diário, 4H e 1H.';
      diagTone = 'sem-great';
    } else if (d1 < 0 && h4 > 0 && h1 > 0) {
      diagTitle = 'Consolidação Estrutural / Virada Swing';
      diagText = 'A força relativa está mista entre o diário negativo e a recuperação forte no 4H e 1H.';
      diagTone = 'sem-good';
    } else if (h4 <= 0 && h1 <= 0 && m5 > 1.5) {
      diagTitle = 'Ignição Intraday de Raiz';
      diagText = 'Curto prazo (5m) despertando contra o BTC antes da virada estrutural do 1H/4H.';
      diagTone = 'sem-warn';
    } else if (d1 < 0 && h4 < 0 && h1 < 0) {
      diagTitle = 'Pressão Macro Vendedora';
      diagText = 'Ativo perdendo força relativa contra o BTC em todos os tempos maiores (1D, 4H e 1H).';
      diagTone = 'sem-bad';
    }

    return {
      symbol: sym,
      isBtc: isBtc,
      rows: rows,
      diagnosisTitle: diagTitle,
      diagnosisText: diagText,
      diagnosisTone: diagTone,
      allMacroBull: d1 > 0 && h4 > 0 && h1 > 0,
      swingBull: h4 > 0 && h1 > 0
    };
  }

  /* =========================================================================
   * 5. CAPTURA LAZY ZERO-TDZ DE __chartDeps (NUNCA LÊ deps.STATE NO BOOT!)
   * ========================================================================= */
  function wrapPartFactorySafe(fn) {
    if (typeof fn !== 'function' || fn.__eqLtbSafeWrapped) return fn;
    var wrapped = function (deps) {
      try {
        // IMPORTANTE: hasOwnProperty NUNCA dispara o getter get STATE() antes de const STATE ser inicializada (Zero TDZ)!
        if (!capturedDeps && deps && typeof deps === 'object' && Object.prototype.hasOwnProperty.call(deps, 'STATE')) {
          capturedDeps = deps;
          setTimeout(function () { attachToLiveChartIfReady(); }, 250);
        }
      } catch (_) {}
      return fn.apply(this, arguments);
    };
    wrapped.__eqLtbSafeWrapped = true;
    return wrapped;
  }

  function installEncryptosPartsInterceptor() {
    if (!root) return;
    try {
      var existing = root.EncryptosParts || {};
      Object.keys(existing).forEach(function (k) {
        if (typeof existing[k] === 'function') {
          existing[k] = wrapPartFactorySafe(existing[k]);
        }
      });
      if (typeof Proxy === 'function' && !existing.__isLtbSafeProxy) {
        root.EncryptosParts = new Proxy(existing, {
          get: function (target, prop) {
            if (prop === '__isLtbSafeProxy') return true;
            return target[prop];
          },
          set: function (target, prop, value) {
            target[prop] = (typeof value === 'function') ? wrapPartFactorySafe(value) : value;
            return true;
          }
        });
      } else {
        root.EncryptosParts = existing;
      }
    } catch (_) {}
  }
  installEncryptosPartsInterceptor();

  /* =========================================================================
   * 6. INTERFACE VISUAL & OVERLAY INTERATIVO NO chart.html (60FPS CANVAS + HANDLES)
   * ========================================================================= */
  var ui = {
    mounted: false,
    tool: 'move', // 'move' | 'line' | 'ruler'
    showEmas294699: !IS_COMPACT_MOBILE,
    showAutoLines: !IS_COMPACT_MOBILE,
    showResSup24: false,
    showAll5MtfBars: false,
    expMode: 'BTC', // 'BTC' | 'USD'
    drawerOpen: false,

    symbol: 'BTCUSDT',
    tf: '5m',

    chart: null,
    candleSeries: null,
    chartHostEl: null,
    canvas: null,
    handlesLayer: null,
    rulerHudEl: null,

    ema29Series: null,
    ema46Series: null,
    ema99Series: null,
    resSupPriceLines: [],

    autoPackCurrent: null,
    autoPack1h: null,
    autoPack4h: null,
    mtfAlign: null,

    hiddenAutoIds: {},
    customLines: {}, // key: SYM -> [ { id, kind, tf, t1, p1, t2, p2, drawnTime } ]
    selectedLineId: null,

    drawingDraft: null, // { t1, p1, t2, p2 }
    rulerState: null,   // { t1, p1, t2, p2, active }
    draggingHandle: null, // { lineId, end: 1|2 }

    rafPending: false,
    lastCandleHash: '',
    fallbackCandles: []
  };

  function loadUiPrefs() {
    var p = safeLsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {
      if (typeof p.showEmas294699 === 'boolean') ui.showEmas294699 = p.showEmas294699;
      if (typeof p.showAutoLines === 'boolean') ui.showAutoLines = p.showAutoLines;
      if (typeof p.showResSup24 === 'boolean') ui.showResSup24 = p.showResSup24;
      if (typeof p.showAll5MtfBars === 'boolean') ui.showAll5MtfBars = p.showAll5MtfBars;
    }
    if (IS_COMPACT_MOBILE && safeLsGet(MOBILE_PRESET_KEY, false) !== true) {
      ui.showEmas294699 = false;
      ui.showAutoLines = false;
      saveUiPrefs();
      safeLsSet(MOBILE_PRESET_KEY, true);
    }
    var savedLines = safeLsGet(LS_LINES_KEY, null);
    if (savedLines && typeof savedLines === 'object') ui.customLines = savedLines;
  }

  function saveUiPrefs() {
    safeLsSet(LS_PREFS_KEY, {
      showEmas294699: ui.showEmas294699,
      showAutoLines: ui.showAutoLines,
      showResSup24: ui.showResSup24,
      showAll5MtfBars: ui.showAll5MtfBars
    });
  }

  function saveCustomLines() {
    safeLsSet(LS_LINES_KEY, ui.customLines);
  }

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.eq-ltb-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding:5px 10px;background:#0c0c0e;border-bottom:1px solid #232329;font-family:"Inter",-apple-system,sans-serif;font-size:11px;color:#d4d4d8;z-index:22;}' +
      '.eq-ltb-tool-group{display:flex;align-items:center;gap:4px;flex-wrap:wrap;}' +
      '.eq-ltb-btn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;border-radius:8px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;transition:all .14s ease;}' +
      '.eq-ltb-btn:hover{background:#1c1c22;color:#ffffff;border-color:#32323b;}' +
      '.eq-ltb-btn.is-on{background:rgba(0,255,136,0.13);border-color:rgba(0,255,136,0.45);color:#00ff88;font-weight:700;}' +
      '.eq-ltb-btn.is-amber{background:rgba(245,158,11,0.15);border-color:rgba(245,158,11,0.5);color:#fbbf24;font-weight:700;}' +
      '.eq-ltb-hint{font-size:10.5px;color:#6b6b76;display:none;}' +
      '@media(min-width:900px){.eq-ltb-hint{display:inline;}}' +
      '.eq-ltb-legend{display:flex;align-items:center;gap:10px;overflow-x:auto;padding:3px 10px;background:#050506;border-bottom:1px solid #19191f;font-family:"JetBrains Mono",monospace;font-size:10px;color:#8a8a95;white-space:nowrap;scrollbar-width:none;}' +
      '.eq-ltb-legend::-webkit-scrollbar{display:none;}' +
      '.eq-ltb-dot-handle{position:absolute;width:26px;height:26px;margin-left:-13px;margin-top:-13px;border-radius:999px;display:flex;align-items:center;justify-content:center;pointer-events:auto;touch-action:none;cursor:grab;z-index:18;}' +
      '.eq-ltb-dot-handle:active{cursor:grabbing;transform:scale(1.15);}' +
      '.eq-ltb-dot-core{width:10px;height:10px;border-radius:999px;background:#00ff88;border:2px solid #050506;box-shadow:0 0 10px rgba(0,255,136,0.85);}' +
      '.eq-ltb-dot-core.is-lta{background:#38bdf8;box-shadow:0 0 10px rgba(56,189,248,0.85);}' +
      '.eq-ltb-logstrip{background:#08080a;border-top:1px solid #232329;padding:5px 10px;font-family:"JetBrains Mono",monospace;font-size:10.5px;color:#d4d4d8;display:flex;flex-direction:column;gap:3px;max-height:84px;overflow-y:auto;}' +
      '.eq-ltb-logrow{display:flex;align-items:center;justify-content:space-between;gap:8px;line-height:1.35;}' +
      '.eq-ltb-delbtn{background:transparent;border:0;color:#6b6b76;cursor:pointer;padding:2px 5px;border-radius:5px;font-size:11px;}' +
      '.eq-ltb-delbtn:hover{background:#1c1c22;color:#ff1e42;}' +
      '.eq-mtf-card{background:#0c0c0e;border:1px solid #232329;border-radius:14px;padding:12px;color:#f4f4f5;font-family:"Inter",-apple-system,sans-serif;}' +
      '.eq-mtf-track{width:100%;height:9px;border-radius:999px;background:#16161c;border:1px solid #232329;overflow:hidden;position:relative;}' +
      '.eq-mtf-fill-pos{height:100%;border-radius:999px;background:linear-gradient(90deg,#10b981,#00ff88);transition:width .3s ease;}' +
      '.eq-mtf-fill-neg{height:100%;border-radius:999px;background:linear-gradient(90deg,#e11d48,#ff1e42);transition:width .3s ease;}' +
      '.eq-ltb-drawer{position:fixed;right:12px;bottom:calc(68px + env(safe-area-inset-bottom,0px));width:min(430px,calc(100vw - 24px));max-height:74dvh;overflow-y:auto;z-index:48;background:#0c0c0e;border:1px solid #32323b;border-radius:16px;padding:14px;box-shadow:0 18px 48px rgba(0,0,0,0.82);display:none;}' +
      '.eq-ltb-drawer.is-open{display:block;}';
    document.head.appendChild(st);
  }

  function getChartStateObj() {
    try {
      if (capturedDeps && capturedDeps.STATE) return capturedDeps.STATE;
    } catch (_) {}
    try {
      var br = root && root.__EQ_CHART_BRIDGE__;
      if (br) {
        if (typeof br.getState === 'function') {
          var s = br.getState();
          if (s) return s;
        }
        if (br.STATE) return br.STATE;
      }
    } catch (_) {}
    try {
      if (root && root.STATE) return root.STATE;
    } catch (_) {}
    return null;
  }

  function getActiveCandles() {
    var st = getChartStateObj();
    if (st && Array.isArray(st.candles) && st.candles.length) return st.candles;
    var br = root && root.__EQ_CHART_BRIDGE__;
    if (br && Array.isArray(br.candles) && br.candles.length) return br.candles;
    return Array.isArray(ui.fallbackCandles) ? ui.fallbackCandles : [];
  }

  function findChartDomHost() {
    if (typeof document === 'undefined') return null;
    var st = getChartStateObj();
    var mountEl = document.getElementById('tv-chart-mount');
    if (mountEl) return mountEl;
    if (capturedDeps && capturedDeps.DOM && capturedDeps.DOM.chartContainer) {
      return capturedDeps.DOM.chartContainer;
    }
    var tvEl = document.querySelector('.tv-lightweight-charts');
    if (tvEl && tvEl.parentElement) return tvEl.parentElement;
    return document.getElementById('main-chart') || document.getElementById('chart-container') || (st && st.chartContainer) || null;
  }

  function findChartStageWrapper(host) {
    if (!host) return null;
    // No chart.html, #tv-chart-mount fica com position:absolute dentro do wrapper flex-1 de <main>.
    // Inserir a toolbar/legenda/logstrip como irmãos desse wrapper preserva 100% do layout flex.
    if (host.id === 'tv-chart-mount' && host.parentElement && host.parentElement.parentElement) {
      return host.parentElement;
    }
    return host;
  }

  /* ---- Conversão Sub-Pixel Tempo <-> X (Funciona até para projeção no futuro!) ---- */
  function timeToX(timeSec) {
    var candles = getActiveCandles();
    if (!ui.chart || !candles.length) return null;
    var ts = ui.chart.timeScale();
    if (!ts) return null;

    // 1. Tentativa direta se bater com candle exato
    try {
      var direct = ts.timeToCoordinate(timeSec);
      if (direct !== null && direct !== undefined && Number.isFinite(Number(direct))) return Number(direct);
    } catch (_) {}

    // 2. Interpolação por índice lógico (suporta timestamps intermediários, 1h/4h e projeção futura)
    var tfSec = TF_SECONDS[normTf(ui.tf)] || 300;
    var n = candles.length;
    var t0 = candles[0].time, tLast = candles[n - 1].time;
    var logical;

    if (timeSec <= t0) {
      logical = (timeSec - t0) / tfSec;
    } else if (timeSec >= tLast) {
      logical = (n - 1) + (timeSec - tLast) / tfSec;
    } else {
      var lo = 0, hi = n - 1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (candles[mid].time <= timeSec) lo = mid + 1;
        else hi = mid - 1;
      }
      var idxA = Math.max(0, hi);
      var idxB = Math.min(n - 1, idxA + 1);
      var ta = candles[idxA].time, tb = candles[idxB].time;
      var frac = tb > ta ? (timeSec - ta) / (tb - ta) : 0;
      logical = idxA + frac;
    }

    if (typeof ts.logicalToCoordinate === 'function') {
      var lx = ts.logicalToCoordinate(logical);
      if (lx !== null && lx !== undefined && Number.isFinite(Number(lx))) return Number(lx);
    }
    return null;
  }

  function xToTimeAndCandle(xPx) {
    var candles = getActiveCandles();
    if (!ui.chart || !candles.length) return null;
    var ts = ui.chart.timeScale();
    if (!ts) return null;

    var tfSec = TF_SECONDS[normTf(ui.tf)] || 300;
    var n = candles.length;

    if (typeof ts.coordinateToLogical === 'function') {
      var logical = ts.coordinateToLogical(xPx);
      if (logical !== null && logical !== undefined && Number.isFinite(Number(logical))) {
        var rounded = Math.round(logical);
        if (rounded >= 0 && rounded < n) {
          return { time: candles[rounded].time, idx: rounded, candle: candles[rounded] };
        }
        if (rounded < 0) {
          return { time: Math.round(candles[0].time + rounded * tfSec), idx: 0, candle: candles[0] };
        }
        return { time: Math.round(candles[n - 1].time + (rounded - (n - 1)) * tfSec), idx: n - 1, candle: candles[n - 1] };
      }
    }

    try {
      var tDirect = ts.coordinateToTime(xPx);
      if (typeof tDirect === 'number') {
        var foundIdx = candles.findIndex(function (c) { return c.time >= tDirect; });
        var useIdx = foundIdx >= 0 ? foundIdx : n - 1;
        return { time: tDirect, idx: useIdx, candle: candles[useIdx] };
      }
    } catch (_) {}
    return null;
  }

  function priceToY(price) {
    if (!ui.candleSeries || typeof ui.candleSeries.priceToCoordinate !== 'function') return null;
    try {
      var y = ui.candleSeries.priceToCoordinate(price);
      return (y !== null && y !== undefined && Number.isFinite(Number(y))) ? Number(y) : null;
    } catch (_) { return null; }
  }

  function yToPrice(yPx) {
    if (!ui.candleSeries || typeof ui.candleSeries.coordinateToPrice !== 'function') return null;
    try {
      var p = ui.candleSeries.coordinateToPrice(yPx);
      return (p !== null && p !== undefined && Number.isFinite(Number(p))) ? Number(p) : null;
    } catch (_) { return null; }
  }

  /**
   * Ímã inteligente: ao desenhar ou arrastar a bolinha da ponta perto da máxima/mínima de uma vela,
   * encaixa suavemente no pavio exato se estiver a <= 14px de distância!
   */
  function resolvePointerPoint(clientX, clientY, applyMagnet) {
    if (!ui.canvas) return null;
    var rect = ui.canvas.getBoundingClientRect();
    var x = clamp(clientX - rect.left, 0, rect.width);
    var y = clamp(clientY - rect.top, 0, rect.height);
    var tc = xToTimeAndCandle(x);
    var rawPrice = yToPrice(y);
    if (!tc || rawPrice === null || rawPrice <= 0) return null;

    var finalPrice = rawPrice;
    if (applyMagnet && tc.candle) {
      var yHigh = priceToY(tc.candle.high);
      var yLow = priceToY(tc.candle.low);
      if (yHigh !== null && Math.abs(y - yHigh) <= 14) finalPrice = tc.candle.high;
      else if (yLow !== null && Math.abs(y - yLow) <= 14) finalPrice = tc.candle.low;
    }
    return { x: x, y: y, time: tc.time, price: finalPrice, idx: tc.idx, candle: tc.candle };
  }

  /* ---- EMAs 29 / 46 / 99 + Suporte/Resistência 24v no Lightweight Charts ---- */
  function ensureEmaSeriesCreated() {
    if (!ui.chart || typeof ui.chart.addLineSeries !== 'function') return;
    if (!ui.ema29Series) {
      try {
        ui.ema29Series = ui.chart.addLineSeries({ color: '#eab308', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        ui.ema46Series = ui.chart.addLineSeries({ color: '#22d3ee', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        ui.ema99Series = ui.chart.addLineSeries({ color: '#a855f7', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      } catch (_) {}
    }
  }

  function syncEmaAnd24vOnChart() {
    var candles = getActiveCandles();
    var pack = ui.autoPackCurrent;
    if (!ui.chart || !candles.length || !pack) return;

    ensureEmaSeriesCreated();
    if (ui.ema29Series && ui.ema46Series && ui.ema99Series) {
      if (!ui.showEmas294699) {
        try {
          ui.ema29Series.setData([]);
          ui.ema46Series.setData([]);
          ui.ema99Series.setData([]);
        } catch (_) {}
      } else {
        var d29 = [], d46 = [], d99 = [];
        for (var i = 0; i < candles.length; i++) {
          var t = candles[i].time;
          if (pack.ema29[i] > 0) d29.push({ time: t, value: pack.ema29[i] });
          if (pack.ema46[i] > 0) d46.push({ time: t, value: pack.ema46[i] });
          if (pack.ema99[i] > 0) d99.push({ time: t, value: pack.ema99[i] });
        }
        try {
          ui.ema29Series.setData(d29);
          ui.ema46Series.setData(d46);
          ui.ema99Series.setData(d99);
        } catch (_) {}
      }
    }

    // Limpa e recria linhas horizontais 24v se ativadas
    if (ui.candleSeries && typeof ui.candleSeries.removePriceLine === 'function') {
      ui.resSupPriceLines.forEach(function (pl) { try { ui.candleSeries.removePriceLine(pl); } catch (_) {} });
    }
    ui.resSupPriceLines = [];
    if (ui.showResSup24 && ui.candleSeries && typeof ui.candleSeries.createPriceLine === 'function') {
      [
        { price: pack.res24, title: 'Resistência 24v', color: '#a855f7' },
        { price: pack.sup24, title: 'Suporte 24v', color: '#6366f1' }
      ].forEach(function (sp) {
        if (sp.price > 0) {
          try {
            var pl = ui.candleSeries.createPriceLine({ price: sp.price, color: sp.color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: sp.title });
            if (pl) ui.resSupPriceLines.push(pl);
          } catch (_) {}
        }
      });
    }
  }

  /* ---- Coleta todas as linhas visíveis no TF atual (Auto + Manuais) ---- */
  function getVisibleLinesForCurrentTf() {
    var candles = getActiveCandles();
    var out = [];
    var curTf = normTf(ui.tf);

    if (ui.showAutoLines && ui.autoPackCurrent) {
      var ltb = ui.autoPackCurrent.ltb;
      var lta = ui.autoPackCurrent.lta;
      if (ltb && !ui.hiddenAutoIds[ltb.id]) out.push(ltb);
      if (lta && !ui.hiddenAutoIds[lta.id]) out.push(lta);
    }

    var symCustom = ui.customLines[ui.symbol] || [];
    for (var i = 0; i < symCustom.length; i++) {
      var cl = symCustom[i];
      if (!cl.tf || normTf(cl.tf) === curTf) {
        out.push(auditLineBreakout(candles, cl, curTf));
      }
    }
    return out;
  }

  /* ---- Renderização 60fps do Canvas Overlay (LTB/LTA + "↑ rompeu" + Régua) ---- */
  function scheduleOverlayRedraw() {
    if (ui.rafPending) return;
    ui.rafPending = true;
    var raf = (root && root.requestAnimationFrame) ? root.requestAnimationFrame : function (cb) { return setTimeout(cb, 16); };
    raf(function () {
      ui.rafPending = false;
      drawOverlayNow();
    });
  }

  function drawSingleTrendline(ctx, W, H, candles, line, isDraft) {
    if (!line || !candles.length) return null;
    var x1 = timeToX(line.t1), y1 = priceToY(line.p1);
    var x2 = timeToX(line.t2), y2 = priceToY(line.p2);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;

    var isLtb = (line.kind || (line.p2 <= line.p1 ? 'LTB' : 'LTA')) === 'LTB';
    var mainColor = isLtb
      ? (line.broken ? '#00ff88' : '#10b981')
      : (line.broken ? '#ff1e42' : '#38bdf8');

    // Projeta o raio até a vela do rompimento + 6 velas (ou até a vela atual + 5 velas se ativa)
    var tfSec = TF_SECONDS[normTf(ui.tf)] || 300;
    var lastTime = candles[candles.length - 1].time;
    var endProjTime = line.broken && line.breakTime > 0
      ? Math.min(lastTime + tfSec * 3, line.breakTime + tfSec * 6)
      : (lastTime + tfSec * 5);
    if (endProjTime < line.t2 || isDraft) endProjTime = line.t2;

    var pEnd = projectLinePriceByTime(line.t1, line.p1, line.t2, line.p2, endProjTime);
    var xEnd = timeToX(endProjTime);
    var yEnd = priceToY(pEnd);
    if (xEnd === null || yEnd === null) { xEnd = x2; yEnd = y2; }

    ctx.save();
    // Halo luminoso suave
    ctx.strokeStyle = isLtb ? 'rgba(0, 255, 136, 0.18)' : 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(xEnd, yEnd);
    ctx.stroke();

    // Linha principal nítida
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = line.auto ? 2.0 : 2.2;
    if (isDraft) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(xEnd, yEnd);
    ctx.stroke();
    ctx.setLineDash([]);

    // Bolinhas de âncora nos pivôs (t1,p1), (t2,p2) e ponta projetada
    [
      { x: x1, y: y1, r: 4.2 },
      { x: x2, y: y2, r: 3.8 },
      { x: xEnd, y: yEnd, r: 3.4 }
    ].forEach(function (pt) {
      ctx.fillStyle = mainColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#050506';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    });

    // Marcador visual "↑ rompeu" / "↓ perdeu" exatamente na vela do rompimento (estilo Screenshot 8!)
    if (!isDraft && line.broken && line.breakTime > 0) {
      var bx = timeToX(line.breakTime);
      var by = priceToY(line.breakLinePrice);
      if (bx !== null && by !== null && bx >= -40 && bx <= W + 40) {
        var label = isLtb ? '↑ rompeu' : '↓ perdeu';
        var offsetY = isLtb ? 18 : -16;
        ctx.font = '700 11px "Inter", -apple-system, sans-serif';
        var tw = ctx.measureText(label).width + 12;
        var pillX = clamp(bx - tw / 2, 4, W - tw - 60);
        var pillY = clamp(by + offsetY - 9, 6, H - 26);

        ctx.fillStyle = 'rgba(5, 5, 6, 0.88)';
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = 1;
        drawRoundRect(ctx, pillX, pillY, tw, 18, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = mainColor;
        ctx.textAlign = 'center';
        ctx.fillText(label, pillX + tw / 2, pillY + 12.5);
      }
    }

    ctx.restore();
    return { x1: x1, y1: y1, x2: x2, y2: y2, isLtb: isLtb };
  }

  function drawRulerOverlay(ctx, W, H, candles) {
    var r = ui.rulerState;
    if (!r) return;
    var x1 = timeToX(r.t1), y1 = priceToY(r.p1);
    var x2 = timeToX(r.t2), y2 = priceToY(r.p2);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return;

    var isUp = r.p2 >= r.p1;
    var fillCol = isUp ? 'rgba(0, 255, 136, 0.11)' : 'rgba(255, 30, 66, 0.12)';
    var borderCol = isUp ? '#00ff88' : '#ff1e42';

    var left = Math.min(x1, x2), top = Math.min(y1, y2);
    var rw = Math.max(2, Math.abs(x2 - x1)), rh = Math.max(2, Math.abs(y2 - y1));

    ctx.save();
    ctx.fillStyle = fillCol;
    ctx.fillRect(left, top, rw, rh);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(left, top, rw, rh);
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    var pctMove = ((r.p2 - r.p1) / Math.max(1e-9, r.p1)) * 100;
    var netRoe10x = (Math.abs(pctMove) - (ROUNDTRIP_COST * 100)) * 10;
    var tfSec = TF_SECONDS[normTf(ui.tf)] || 300;
    var barsCount = Math.round(Math.abs(r.t2 - r.t1) / tfSec);
    var minsTotal = Math.round(Math.abs(r.t2 - r.t1) / 60);
    var durTxt = minsTotal >= 1440
      ? (minsTotal / 1440).toFixed(1) + 'd'
      : (minsTotal >= 60 ? (minsTotal / 60).toFixed(1) + 'h' : minsTotal + 'm');

    var line1 = fmtSigned(pctMove, 2, '%') + '  (' + (r.p2 >= r.p1 ? '+' : '-') + '$' + fmtPrice(Math.abs(r.p2 - r.p1)) + ')';
    var line2 = barsCount + ' velas (' + durTxt + ') · 10x pós-0,15%: ' + fmtSigned(netRoe10x, 1, '% ROE');

    ctx.font = '700 11px "JetBrains Mono", monospace';
    var w1 = ctx.measureText(line1).width;
    ctx.font = '500 10px "JetBrains Mono", monospace';
    var w2 = ctx.measureText(line2).width;
    var boxW = Math.max(w1, w2) + 20;
    var boxH = 38;
    var bx = clamp((x1 + x2) / 2 - boxW / 2, 6, Math.max(8, W - boxW - 64));
    var by = top > boxH + 10 ? (top - boxH - 6) : Math.min(H - boxH - 26, top + rh + 6);

    ctx.fillStyle = 'rgba(12, 12, 14, 0.95)';
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.2;
    drawRoundRect(ctx, bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = borderCol;
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(line1, bx + boxW / 2, by + 15);
    ctx.fillStyle = '#d4d4d8';
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.fillText(line2, bx + boxW / 2, by + 30);
    ctx.restore();
  }

  function drawOverlayNow() {
    if (!ui.canvas || !ui.chartHostEl) return;
    var rect = ui.chartHostEl.getBoundingClientRect();
    if (rect.width < 30 || rect.height < 30) return;

    var dpr = Math.min(2, (root && root.devicePixelRatio) || 1);
    var W = Math.floor(rect.width), H = Math.floor(rect.height);
    if (ui.canvas.width !== Math.floor(W * dpr) || ui.canvas.height !== Math.floor(H * dpr)) {
      ui.canvas.width = Math.floor(W * dpr);
      ui.canvas.height = Math.floor(H * dpr);
      ui.canvas.style.width = W + 'px';
      ui.canvas.style.height = H + 'px';
    }

    var ctx = ui.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var candles = getActiveCandles();
    if (!candles.length) return;

    var lines = getVisibleLinesForCurrentTf();
    var handleSpecs = [];

    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var coords = drawSingleTrendline(ctx, W, H, candles, ln, false);
      if (coords && !ln.auto) {
        handleSpecs.push({ id: ln.id, x1: coords.x1, y1: coords.y1, x2: coords.x2, y2: coords.y2, isLtb: coords.isLtb });
      }
    }

    if (ui.drawingDraft) {
      drawSingleTrendline(ctx, W, H, candles, ui.drawingDraft, true);
    }
    if (ui.rulerState) {
      drawRulerOverlay(ctx, W, H, candles);
    }

    syncEndpointHandlesDom(handleSpecs, W, H);
  }

  /* ---- Bolinhas das Pontas Arrastáveis (Funciona mesmo no modo "mover"!) ---- */
  function syncEndpointHandlesDom(specs, W, H) {
    if (!ui.handlesLayer) return;
    if (!specs.length || ui.tool === 'ruler') {
      if (ui.handlesLayer.innerHTML !== '') ui.handlesLayer.innerHTML = '';
      return;
    }

    var html = '';
    for (var i = 0; i < specs.length; i++) {
      var s = specs[i];
      var coreCls = 'eq-ltb-dot-core' + (s.isLtb ? '' : ' is-lta');
      if (s.x1 >= 0 && s.x1 <= W - 48 && s.y1 >= 0 && s.y1 <= H - 22) {
        html += '<div class="eq-ltb-dot-handle" data-line-id="' + escHtml(s.id) + '" data-end="1" style="left:' + s.x1.toFixed(1) + 'px;top:' + s.y1.toFixed(1) + 'px;" title="Arraste para ajustar a ponta"><span class="' + coreCls + '"></span></div>';
      }
      if (s.x2 >= 0 && s.x2 <= W - 48 && s.y2 >= 0 && s.y2 <= H - 22) {
        html += '<div class="eq-ltb-dot-handle" data-line-id="' + escHtml(s.id) + '" data-end="2" style="left:' + s.x2.toFixed(1) + 'px;top:' + s.y2.toFixed(1) + 'px;" title="Arraste para ajustar a ponta"><span class="' + coreCls + '"></span></div>';
      }
    }
    ui.handlesLayer.innerHTML = html;
  }

  function setActiveTool(mode) {
    ui.tool = mode;
    if (mode !== 'ruler') ui.rulerState = null;
    if (ui.canvas) {
      var captureCanvas = (mode === 'line' || mode === 'ruler');
      ui.canvas.style.pointerEvents = captureCanvas ? 'auto' : 'none';
      ui.canvas.style.touchAction = captureCanvas ? 'none' : 'auto';
      ui.canvas.style.cursor = captureCanvas ? 'crosshair' : 'default';
    }
    updateToolbarButtonsState();
    scheduleOverlayRedraw();
  }

  function bindCanvasAndHandleInteractions() {
    if (!ui.canvas || !ui.handlesLayer || ui.canvas.__eqBound) return;
    ui.canvas.__eqBound = true;

    // 1. Arrastar a bolinha da ponta de qualquer linha desenhada
    ui.handlesLayer.addEventListener('pointerdown', function (ev) {
      var h = ev.target.closest('.eq-ltb-dot-handle');
      if (!h) return;
      ev.preventDefault();
      ev.stopPropagation();
      ui.draggingHandle = {
        lineId: h.getAttribute('data-line-id'),
        end: Number(h.getAttribute('data-end')) || 1
      };
      try { h.setPointerCapture(ev.pointerId); } catch (_) {}
    });

    root.addEventListener('pointermove', function (ev) {
      if (ui.draggingHandle) {
        ev.preventDefault();
        var pt = resolvePointerPoint(ev.clientX, ev.clientY, true);
        if (!pt) return;
        var list = ui.customLines[ui.symbol] || [];
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === ui.draggingHandle.lineId) {
            if (ui.draggingHandle.end === 1) {
              list[i].t1 = pt.time; list[i].p1 = pt.price;
            } else {
              list[i].t2 = pt.time; list[i].p2 = pt.price;
            }
            list[i].kind = list[i].p2 <= list[i].p1 ? 'LTB' : 'LTA';
            break;
          }
        }
        scheduleOverlayRedraw();
        return;
      }

      if (ui.drawingDraft) {
        ev.preventDefault();
        var ptLine = resolvePointerPoint(ev.clientX, ev.clientY, true);
        if (ptLine) {
          ui.drawingDraft.t2 = ptLine.time;
          ui.drawingDraft.p2 = ptLine.price;
          ui.drawingDraft.kind = ptLine.price <= ui.drawingDraft.p1 ? 'LTB' : 'LTA';
          scheduleOverlayRedraw();
        }
        return;
      }

      if (ui.rulerState && ui.rulerState.dragging) {
        ev.preventDefault();
        var ptRuler = resolvePointerPoint(ev.clientX, ev.clientY, false);
        if (ptRuler) {
          ui.rulerState.t2 = ptRuler.time;
          ui.rulerState.p2 = ptRuler.price;
          scheduleOverlayRedraw();
        }
      }
    }, { passive: false });

    root.addEventListener('pointerup', function () {
      if (ui.draggingHandle) {
        ui.draggingHandle = null;
        saveCustomLines();
        renderBreakoutStripAndCards();
        scheduleOverlayRedraw();
      }
      if (ui.drawingDraft) {
        var d = ui.drawingDraft;
        ui.drawingDraft = null;
        if (d.t1 !== d.t2 && Math.abs(d.p2 - d.p1) > 0) {
          var tA = Math.min(d.t1, d.t2), tB = Math.max(d.t1, d.t2);
          var pA = d.t1 <= d.t2 ? d.p1 : d.p2;
          var pB = d.t1 <= d.t2 ? d.p2 : d.p1;
          if (!ui.customLines[ui.symbol]) ui.customLines[ui.symbol] = [];
          ui.customLines[ui.symbol].push({
            id: 'usr_' + Date.now(),
            auto: false,
            kind: pB <= pA ? 'LTB' : 'LTA',
            tf: normTf(ui.tf),
            t1: tA, p1: pA,
            t2: tB, p2: pB,
            drawnTime: Math.floor(Date.now() / 1000)
          });
          saveCustomLines();
          setActiveTool('move'); // Volta para mover automaticamente p/ permitir arrastar a bolinha!
          renderBreakoutStripAndCards();
        }
        scheduleOverlayRedraw();
      }
      if (ui.rulerState && ui.rulerState.dragging) {
        ui.rulerState.dragging = false;
        scheduleOverlayRedraw();
      }
    });

    // 2. Desenhar nova Linha ou Régua diretamente no Canvas
    ui.canvas.addEventListener('pointerdown', function (ev) {
      if (ui.tool === 'line') {
        ev.preventDefault();
        var pt = resolvePointerPoint(ev.clientX, ev.clientY, true);
        if (!pt) return;
        ui.drawingDraft = { t1: pt.time, p1: pt.price, t2: pt.time, p2: pt.price, kind: 'LTB' };
        scheduleOverlayRedraw();
      } else if (ui.tool === 'ruler') {
        ev.preventDefault();
        var pr = resolvePointerPoint(ev.clientX, ev.clientY, false);
        if (!pr) return;
        ui.rulerState = { t1: pr.time, p1: pr.price, t2: pr.time, p2: pr.price, dragging: true };
        scheduleOverlayRedraw();
      }
    });
  }

  /* =========================================================================
   * 7. RENDERIZAÇÃO DA BARRA DE FERRAMENTAS, LOG DE ROMPIMENTOS & CARD MTF
   * ========================================================================= */
  function formatTrendlineLogRowHtml(line, currentTf) {
    if (!line) return '';
    var lineTf = normTf(line.tf);
    var isOtherTf = lineTf !== normTf(currentTf);
    var isLtb = line.kind === 'LTB';
    var dotCol = isLtb ? (line.broken ? '#00ff88' : '#10b981') : (line.broken ? '#ff1e42' : '#38bdf8');
    var drawnTxt = 'desenhada ' + fmtDateShortPt(line.drawnTime || line.t1);

    var statusHtml;
    if (line.broken) {
      var verb = isLtb ? 'ROMPEU' : 'PERDEU';
      var toneCls = isLtb ? 'sem-great' : 'sem-bad';
      statusHtml = '<strong class="' + toneCls + '">' + verb + ' ' + fmtDateShortPt(line.breakTime) +
        ' · fechou ' + fmtPrice(line.breakClose) + ' (linha ' + fmtPrice(line.breakLinePrice, true) + ')</strong>';
    } else {
      statusHtml = '<span class="text-[#a1a1aa]">ativa (' + (line.touches || 2) + ' toques) · linha atual <strong class="text-white">$' +
        fmtPrice(line.currentLinePrice) + '</strong></span>';
    }

    var jumpTfHtml = isOtherTf
      ? ' <button type="button" data-jump-tf="' + escHtml(dispTf(lineTf)) + '" class="underline text-[#8a8a95] hover:text-white cursor-pointer bg-transparent border-0 p-0 font-mono text-[10px]">(aparece no gráfico de ' + escHtml(dispTf(lineTf)) + ')</button>'
      : '';

    return '<div class="eq-ltb-logrow">' +
      '<div class="min-w-0 truncate">' +
        '<span style="color:' + dotCol + ';">●</span> ' +
        '<strong class="text-white">' + escHtml(line.kind) + ' · ' + escHtml(dispTf(lineTf)) + '</strong> ' +
        '<span class="text-[#6b6b76]">' + escHtml(drawnTxt) + '</span>  ' +
        statusHtml + jumpTfHtml +
      '</div>' +
      '<button type="button" class="eq-ltb-delbtn" data-del-line="' + escHtml(line.id) + '" data-is-auto="' + (line.auto ? '1' : '0') + '" title="Remover linha">🗑</button>' +
    '</div>';
  }

  function buildAllActiveAndCrossTfLines() {
    var list = [];
    var seenKeys = new Set();
    var curTf = normTf(ui.tf);

    var pushUnique = function (ln) {
      if (!ln || ui.hiddenAutoIds[ln.id]) return;
      var k = ln.kind + ':' + normTf(ln.tf) + ':' + ln.t1;
      if (seenKeys.has(k)) return;
      seenKeys.add(k);
      list.push(ln);
    };

    var curVis = getVisibleLinesForCurrentTf();
    curVis.forEach(pushUnique);

    if (ui.showAutoLines) {
      if (curTf !== '1h' && ui.autoPack1h && ui.autoPack1h.ltb) pushUnique(ui.autoPack1h.ltb);
      if (curTf !== '4h' && ui.autoPack4h && ui.autoPack4h.ltb) pushUnique(ui.autoPack4h.ltb);
    }
    return list;
  }

  function buildMtfAlignmentCardHtml() {
    var align = ui.mtfAlign;
    if (!align) {
      return '<div class="eq-mtf-card text-xs text-[#8a8a95]">Calculando Força de Alinhamento Multi-Timeframe...</div>';
    }

    var useBtc = ui.expMode === 'BTC' && !align.isBtc;
    var rowsToShow = ui.showAll5MtfBars ? align.rows : align.rows.slice(0, 3);

    var barsHtml = rowsToShow.map(function (r) {
      var val = useBtc ? r.expBtc : r.expUsd;
      var n = Number.isFinite(Number(val)) ? Number(val) : 0;
      var pctWidth = clamp(Math.abs(n) * 1.15, 4, 100).toFixed(1);
      var isPos = n >= 0;
      var valTone = isPos ? 'sem-great' : 'sem-bad';

      return '<div class="space-y-1">' +
        '<div class="flex items-center justify-between text-[11px] font-mono">' +
          '<span class="text-[#a1a1aa]">' + escHtml(r.label) + '</span>' +
          '<strong class="' + valTone + '">' + fmtSigned(n, 2, '%') + '</strong>' +
        '</div>' +
        '<div class="eq-mtf-track">' +
          '<div class="' + (isPos ? 'eq-mtf-fill-pos' : 'eq-mtf-fill-neg') + '" style="width:' + pctWidth + '%;"></div>' +
        '</div>' +
      '</div>';
    }).join('');

    return '<div class="eq-mtf-card space-y-3">' +
      '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<div class="flex items-center gap-1.5">' +
          '<span class="text-sm">🥞</span>' +
          '<strong class="text-xs font-extrabold text-white">Força de Alinhamento Multi-Timeframe</strong>' +
        '</div>' +
        '<div class="flex items-center gap-1">' +
          '<button type="button" data-mtf-toggle-mode="1" class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#141418] border border-[#32323b] text-[#00ff88] cursor-pointer">' +
            (useBtc ? 'EXP (Força Relativa vs BTC)' : 'EXP (Tendência USD)') +
          '</button>' +
          '<button type="button" data-mtf-toggle-5="1" class="px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-[#141418] border border-[#232329] text-[#8a8a95] cursor-pointer" title="Mostrar 5m e 15m">' +
            (ui.showAll5MtfBars ? '3 TFs' : '+5m/15m') +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="space-y-2.5">' + barsHtml + '</div>' +
      '<div class="bg-[#050506] border border-[#232329] rounded-xl px-3 py-2 text-[11px] leading-relaxed">' +
        '<strong class="' + align.diagnosisTone + '">' + escHtml(align.diagnosisTitle) + ':</strong> ' +
        '<span class="text-[#a1a1aa]">' + escHtml(align.diagnosisText) + '</span>' +
      '</div>' +
    '</div>';
  }

  function bindDynamicCardActions(container) {
    if (!container) return;
    Array.prototype.forEach.call(container.querySelectorAll('[data-del-line]'), function (btn) {
      btn.onclick = function (ev) {
        ev.stopPropagation();
        var id = btn.getAttribute('data-del-line');
        var isAuto = btn.getAttribute('data-is-auto') === '1';
        if (isAuto) {
          ui.hiddenAutoIds[id] = true;
        } else if (ui.customLines[ui.symbol]) {
          ui.customLines[ui.symbol] = ui.customLines[ui.symbol].filter(function (l) { return l.id !== id; });
          saveCustomLines();
        }
        renderBreakoutStripAndCards();
        scheduleOverlayRedraw();
      };
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-jump-tf]'), function (btn) {
      btn.onclick = function (ev) {
        ev.stopPropagation();
        var targetTf = btn.getAttribute('data-jump-tf');
        if (capturedDeps && typeof capturedDeps.changeTimeframe === 'function') {
          capturedDeps.changeTimeframe(targetTf);
        } else {
          var tfBtn = document.querySelector('#tf-bar button[data-tf="' + targetTf + '"], #tf-bar button[data-tf="' + targetTf.toUpperCase() + '"]');
          if (tfBtn) tfBtn.click();
        }
      };
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-mtf-toggle-mode]'), function (btn) {
      btn.onclick = function () {
        ui.expMode = ui.expMode === 'BTC' ? 'USD' : 'BTC';
        renderBreakoutStripAndCards();
      };
    });

    Array.prototype.forEach.call(container.querySelectorAll('[data-mtf-toggle-5]'), function (btn) {
      btn.onclick = function () {
        ui.showAll5MtfBars = !ui.showAll5MtfBars;
        saveUiPrefs();
        renderBreakoutStripAndCards();
      };
    });
  }

  function renderLegendBar() {
    var leg = document.getElementById('eq-ltb-legend-bar');
    if (!leg) return;
    var p = ui.autoPackCurrent;
    var lastIdx = p && p.ema29 ? p.ema29.length - 1 : -1;
    var e29Txt = lastIdx >= 0 ? '$' + fmtPrice(p.ema29[lastIdx]) : '--';
    var e46Txt = lastIdx >= 0 ? '$' + fmtPrice(p.ema46[lastIdx]) : '--';
    var e99Txt = lastIdx >= 0 ? '$' + fmtPrice(p.ema99[lastIdx]) : '--';

    var ltaTxt = 'LTA: aguardando pivôs';
    if (p && p.lta) {
      ltaTxt = 'LTA (fundos ascendentes) · ' + p.lta.touches + ' toques · ' +
        (p.lta.broken ? ('rompida ' + fmtTimeOnlyPt(p.lta.breakTime)) : ('$' + fmtPrice(p.lta.currentLinePrice)));
    }
    var ltbTxt = 'LTB: aguardando pivôs';
    if (p && p.ltb) {
      ltbTxt = 'LTB (topos descendentes) · ' + p.ltb.touches + ' toques · ' +
        (p.ltb.broken ? ('ROMPEU ' + fmtTimeOnlyPt(p.ltb.breakTime)) : ('$' + fmtPrice(p.ltb.currentLinePrice)));
    }

    leg.innerHTML =
      '<span><strong style="color:#eab308;">— EMA 29</strong> ' + e29Txt + '</span>' +
      '<span><strong style="color:#22d3ee;">— EMA 46</strong> ' + e46Txt + '</span>' +
      '<span><strong style="color:#a855f7;">— EMA 99</strong> ' + e99Txt + '</span>' +
      '<span style="color:#38bdf8;">— ' + escHtml(ltaTxt) + '</span>' +
      '<span style="color:#00ff88;">— ' + escHtml(ltbTxt) + '</span>' +
      (p ? ('<span>Res 24v <strong class="text-white">$' + fmtPrice(p.res24) + '</strong> · Sup 24v <strong class="text-white">$' + fmtPrice(p.sup24) + '</strong></span>') : '');
  }

  function renderBreakoutStripAndCards() {
    if (typeof document === 'undefined') return;
    renderLegendBar();

    var allLines = buildAllActiveAndCrossTfLines();
    var linesHtml = allLines.length
      ? allLines.map(function (ln) { return formatTrendlineLogRowHtml(ln, ui.tf); }).join('')
      : '<div class="text-[10.5px] text-[#6b6b76]">Nenhuma LTA/LTB ativa neste recorte — use <strong>╱ linha</strong> para traçar manualmente.</div>';

    // 1. Faixa compacta abaixo do gráfico
    var strip = document.getElementById('eq-ltb-bottom-logstrip');
    if (strip) {
      strip.innerHTML = linesHtml;
      bindDynamicCardActions(strip);
    }

    // 2. Gaveta flutuante (botão 📐 MTF & LTBs na toolbar — perfeita no iPhone e PC!)
    var drawer = document.getElementById('eq-ltb-floating-drawer');
    if (drawer) {
      drawer.classList.toggle('is-open', ui.drawerOpen);
      if (ui.drawerOpen) {
        drawer.innerHTML =
          '<div class="flex items-center justify-between border-b border-[#232329] pb-2 mb-3">' +
            '<strong class="text-xs font-extrabold text-white">📐 Linhas LTA/LTB &amp; Alinhamento MTF (' + escHtml(ui.symbol) + ')</strong>' +
            '<button id="eq-ltb-close-drawer" type="button" class="eq-ltb-btn">✕</button>' +
          '</div>' +
          '<div class="space-y-3">' +
            '<div class="bg-[#050506] border border-[#232329] rounded-xl p-2.5 space-y-1.5 font-mono text-[10.5px]">' + linesHtml + '</div>' +
            buildMtfAlignmentCardHtml() +
          '</div>';
        bindDynamicCardActions(drawer);
        var cBtn = document.getElementById('eq-ltb-close-drawer');
        if (cBtn) cBtn.onclick = function () { ui.drawerOpen = false; updateToolbarButtonsState(); renderBreakoutStripAndCards(); };
      }
    }

    // 3. Card fixo dentro da aba lateral (#side-panel-ai) logo abaixo do Módulo 1 (F1-F6)
    var aiPanel = document.getElementById('side-panel-ai');
    if (aiPanel) {
      var sideCard = document.getElementById('eq-sidebar-mtf-ltb-card');
      if (!sideCard) {
        sideCard = document.createElement('div');
        sideCard.id = 'eq-sidebar-mtf-ltb-card';
        sideCard.className = 'mb-2.5 space-y-2';
        var f1f6Card = document.getElementById('eq-chart-f1f6-card');
        if (f1f6Card && f1f6Card.nextSibling) {
          aiPanel.insertBefore(sideCard, f1f6Card.nextSibling);
        } else {
          aiPanel.insertBefore(sideCard, aiPanel.firstChild);
        }
      }
      sideCard.innerHTML = buildMtfAlignmentCardHtml();
      bindDynamicCardActions(sideCard);
    }
  }

  function updateToolbarButtonsState() {
    if (typeof document === 'undefined') return;
    var map = {
      'eq-tool-move': ui.tool === 'move',
      'eq-tool-line': ui.tool === 'line',
      'eq-tool-ruler': ui.tool === 'ruler'
    };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('is-amber', id === 'eq-tool-move' && map[id]);
      el.classList.toggle('is-on', id !== 'eq-tool-move' && map[id]);
    });

    var bEma = document.getElementById('eq-toggle-emas294699');
    if (bEma) bEma.classList.toggle('is-on', ui.showEmas294699);
    var bAuto = document.getElementById('eq-toggle-autoltb');
    if (bAuto) bAuto.classList.toggle('is-on', ui.showAutoLines);
    var b24 = document.getElementById('eq-toggle-24v');
    if (b24) b24.classList.toggle('is-on', ui.showResSup24);
    var bDrw = document.getElementById('eq-toggle-mtf-drawer');
    if (bDrw) bDrw.classList.toggle('is-on', ui.drawerOpen);
  }

  function mountChartUiOverlays() {
    if (typeof document === 'undefined') return;
    var host = findChartDomHost();
    if (!host) return;
    injectStyles();
    ui.chartHostEl = host;

    var computedPos = (root.getComputedStyle && root.getComputedStyle(host).position) || '';
    if (!computedPos || computedPos === 'static') host.style.position = 'relative';

    var stageWrap = findChartStageWrapper(host);
    // 1. Barra de ferramentas [ mover | linha | régua ] + EMAs 29/46/99 + Legenda acima do palco do gráfico
    if (!document.getElementById('eq-ltb-top-toolbar') && stageWrap && stageWrap.parentElement) {
      var bar = document.createElement('div');
      bar.id = 'eq-ltb-top-toolbar';
      bar.className = 'eq-ltb-toolbar shrink-0';
      bar.innerHTML =
        '<div class="eq-ltb-tool-group">' +
          '<button id="eq-tool-move" type="button" class="eq-ltb-btn is-amber">▽ mover</button>' +
          '<button id="eq-tool-line" type="button" class="eq-ltb-btn">╱ linha</button>' +
          '<button id="eq-tool-ruler" type="button" class="eq-ltb-btn">📏 régua</button>' +
          '<span class="eq-ltb-hint">para ajustar uma linha, arraste a bolinha da ponta</span>' +
        '</div>' +
        '<div class="eq-ltb-tool-group">' +
          '<button id="eq-toggle-autoltb" type="button" class="eq-ltb-btn is-on" title="LTA/LTB automáticas por pivôs de 3 velas">Auto LTA/LTB</button>' +
          '<button id="eq-toggle-emas294699" type="button" class="eq-ltb-btn is-on" title="EMAs 29, 46 e 99">EMAs 29/46/99</button>' +
          '<button id="eq-toggle-24v" type="button" class="eq-ltb-btn" title="Resistência e Suporte de 24 velas">24v</button>' +
          '<button id="eq-toggle-mtf-drawer" type="button" class="eq-ltb-btn" title="Força de Alinhamento Multi-Timeframe &amp; Rompimentos">🥞 Força MTF</button>' +
        '</div>';
      stageWrap.parentElement.insertBefore(bar, stageWrap);

      var leg = document.createElement('div');
      leg.id = 'eq-ltb-legend-bar';
      leg.className = 'eq-ltb-legend shrink-0';
      stageWrap.parentElement.insertBefore(leg, stageWrap);

      // Faixa enxuta de log LTB 1h / 4h logo abaixo do palco dos candles
      var strip = document.createElement('div');
      strip.id = 'eq-ltb-bottom-logstrip';
      strip.className = 'eq-ltb-logstrip shrink-0';
      stageWrap.insertAdjacentElement('afterend', strip);

      document.getElementById('eq-tool-move').onclick = function () { attachToLiveChartIfReady(); setActiveTool('move'); };
      document.getElementById('eq-tool-line').onclick = function () { attachToLiveChartIfReady(); setActiveTool(ui.tool === 'line' ? 'move' : 'line'); };
      document.getElementById('eq-tool-ruler').onclick = function () { attachToLiveChartIfReady(); setActiveTool(ui.tool === 'ruler' ? 'move' : 'ruler'); };
      document.getElementById('eq-toggle-emas294699').onclick = function () {
        attachToLiveChartIfReady();
        ui.showEmas294699 = !ui.showEmas294699;
        saveUiPrefs(); updateToolbarButtonsState(); syncEmaAnd24vOnChart();
      };
      document.getElementById('eq-toggle-autoltb').onclick = function () {
        attachToLiveChartIfReady();
        ui.showAutoLines = !ui.showAutoLines;
        ui.hiddenAutoIds = {};
        saveUiPrefs(); updateToolbarButtonsState(); renderBreakoutStripAndCards(); scheduleOverlayRedraw();
      };
      document.getElementById('eq-toggle-24v').onclick = function () {
        attachToLiveChartIfReady();
        ui.showResSup24 = !ui.showResSup24;
        saveUiPrefs(); updateToolbarButtonsState(); syncEmaAnd24vOnChart();
      };
      document.getElementById('eq-toggle-mtf-drawer').onclick = function () {
        ui.drawerOpen = !ui.drawerOpen;
        updateToolbarButtonsState(); renderBreakoutStripAndCards();
      };
    }

    // 2. Canvas HiDPI + Camada de Bolinhas das Pontas dentro do palco do gráfico
    if (!ui.canvas) {
      var cv = document.createElement('canvas');
      cv.id = 'eq-ltb-overlay-canvas';
      cv.style.cssText = 'position:absolute;inset:0;z-index:14;pointer-events:none;';
      host.appendChild(cv);
      ui.canvas = cv;

      var hl = document.createElement('div');
      hl.id = 'eq-ltb-handles-layer';
      hl.style.cssText = 'position:absolute;inset:0;z-index:15;pointer-events:none;overflow:hidden;';
      host.appendChild(hl);
      ui.handlesLayer = hl;

      bindCanvasAndHandleInteractions();

      if (typeof ResizeObserver === 'function') {
        var ro = new ResizeObserver(function () { scheduleOverlayRedraw(); });
        ro.observe(host);
      }
    }

    // 3. Gaveta flutuante p/ Força de Alinhamento MTF + Lista Completa de Linhas
    if (!document.getElementById('eq-ltb-floating-drawer')) {
      var drw = document.createElement('div');
      drw.id = 'eq-ltb-floating-drawer';
      drw.className = 'eq-ltb-drawer';
      document.body.appendChild(drw);
    }

    ui.mounted = true;
    updateToolbarButtonsState();
    if (capturedDeps && typeof capturedDeps.scheduleChartResize === 'function') {
      setTimeout(function () { try { capturedDeps.scheduleChartResize(); } catch (_) {} }, 90);
    }
  }

  /* ---- Conecta ao objeto STATE.chart & STATE.candleSeries do Supergráfico ---- */
  function attachToLiveChartIfReady() {
    if (typeof document === 'undefined') return;
    var st = getChartStateObj();
    var br = root && root.__EQ_CHART_BRIDGE__;

    var chartInst = (st && (st.chart || st.mainChart || st.tvChart)) ||
      (br && (br.chart || br.mainChart || (typeof br.getChart === 'function' && br.getChart()))) || null;
    var seriesInst = (st && (st.candleSeries || st.candlestickSeries || st.mainSeries)) ||
      (br && (br.candleSeries || br.candlestickSeries || (typeof br.getCandleSeries === 'function' && br.getCandleSeries()))) || null;

    if (chartInst && ui.chart !== chartInst) {
      ui.chart = chartInst;
      ui.ema29Series = null;
      ui.ema46Series = null;
      ui.ema99Series = null;
      try {
        chartInst.timeScale().subscribeVisibleLogicalRangeChange(function () { scheduleOverlayRedraw(); });
        if (typeof chartInst.timeScale().subscribeSizeChange === 'function') {
          chartInst.timeScale().subscribeSizeChange(function () { scheduleOverlayRedraw(); });
        }
        chartInst.subscribeCrosshairMove(function () { scheduleOverlayRedraw(); });
      } catch (_) {}
    }
    if (seriesInst) ui.candleSeries = seriesInst;

    if (findChartDomHost() && !ui.mounted) {
      mountChartUiOverlays();
    }
    if (ui.mounted) {
      refreshAllTrendlineAnalytics(false);
    }
  }

  var refreshBusy = false;
  // Desk-aligned chart DISPLAY only; exported strategy/ML/backtest function stays intact.
  function computeDisplayTrendlines(candles,tf) {
    var base=computeAutoTrendlines(candles,tf);
    var shared=root.EncryptosOperationalLines?.compute(candles,tf,Math.floor(Date.now()/1000));
    if(!shared)return Object.assign({},base,{ltb:null,lta:null,activeLtb:null,brokenLtb:null,activeLta:null,brokenLta:null});
    return Object.assign({},base,shared);
  }

  async function refreshAllTrendlineAnalytics(forceCrossTf) {
    if (typeof document === 'undefined') return;
    var st = getChartStateObj();
    var candles = getActiveCandles();
    var prevSym = ui.symbol;
    var prevTf = ui.tf;

    if (st && st.symbol) ui.symbol = normSym(st.symbol);
    else {
      var inp = document.getElementById('sym-input');
      if (inp && inp.value) ui.symbol = normSym(inp.value);
    }
    if (st && st.tf) ui.tf = normTf(st.tf);

    var symChanged = ui.symbol !== prevSym;
    if (symChanged) {
      ui.autoPack1h = null;
      ui.autoPack4h = null;
      ui.rulerState = null;
    }

    if (candles.length >= 16) {
      ui.autoPackCurrent = computeDisplayTrendlines(candles, ui.tf);
      syncEmaAnd24vOnChart();
      renderBreakoutStripAndCards();
      scheduleOverlayRedraw();
    } else if (!refreshBusy) {
      fetchCandlesSafe(ui.symbol, ui.tf, 140).then(function (fetched) {
        if (Array.isArray(fetched) && fetched.length >= 16) {
          ui.fallbackCandles = fetched;
          ui.autoPackCurrent = computeDisplayTrendlines(fetched, ui.tf);
          syncEmaAnd24vOnChart();
          renderBreakoutStripAndCards();
          scheduleOverlayRedraw();
        }
      }).catch(function () {});
    }

    if (refreshBusy && !forceCrossTf && !symChanged) return;
    refreshBusy = true;
    try {
      var targetSym = ui.symbol;
      var jobs = [
        computeMtfAlignment(targetSym),
        ui.tf === '1h' && candles.length >= 20 ? Promise.resolve(candles) : fetchCandlesSafe(targetSym, '1h', 140),
        ui.tf === '4h' && candles.length >= 20 ? Promise.resolve(candles) : fetchCandlesSafe(targetSym, '4h', 120)
      ];
      var res = await Promise.all(jobs);
      if (ui.symbol !== targetSym) return; // Evita condição de corrida se o usuário trocou de moeda rápido

      ui.mtfAlign = res[0];
      if (Array.isArray(res[1]) && res[1].length >= 18) ui.autoPack1h = computeDisplayTrendlines(res[1], '1h');
      if (Array.isArray(res[2]) && res[2].length >= 18) ui.autoPack4h = computeDisplayTrendlines(res[2], '4h');

      renderBreakoutStripAndCards();
      scheduleOverlayRedraw();
    } catch (_) {
    } finally {
      refreshBusy = false;
    }
  }

  /* =========================================================================
   * 8. HOOK ADITIVO NA ENGINE (window.EncryptosBacktestEngine) & SCANNER EM LOTE
   * ========================================================================= */
  function hookBacktestEngineSafely() {
    try {
      var eng = root && root.EncryptosBacktestEngine;
      if (!eng || eng.__eqTrendlinesLtbHooked || typeof eng.evaluateLiveStatus !== 'function') return;
      var orig = eng.evaluateLiveStatus.bind(eng);
      eng.evaluateLiveStatus = function (stratResult, features, ctx) {
        var live = orig(stratResult, features, ctx);
        try {
          if (live && Array.isArray(features) && features.length >= 20) {
            var tf = normTf((ctx && ctx.tf) || '15m');
            var bars = features.map(function (f) {
              return { time: f.time, open: f.open, high: f.high, low: f.low, close: f.close, volume: (f.volRatio || 1) * 1000 };
            });
            // No hook da Engine usa strictBacktest: true (2 velas à direita) para zero look-ahead!
            live.trendlinesLtb = computeAutoTrendlines(bars, tf, { strictBacktest: true });
          }
        } catch (_) {}
        return live;
      };
      eng.__eqTrendlinesLtbHooked = true;
    } catch (_) {}
  }

  /**
   * API para o Módulo 4 (Lente "LTBs" do Scanner) e futuro Bot Telegram:
   * Audita rompimentos de LTB (1h / 4h / 15m) em lote para uma lista de símbolos.
   */
  async function scanSymbolsForLtbBreakouts(symbols, tf) {
    var list = Array.isArray(symbols) ? symbols.slice(0, 30) : [];
    var targetTf = normTf(tf || '1h');
    var out = [];
    for (var i = 0; i < list.length; i += 4) {
      var batch = list.slice(i, i + 4);
      var chunk = await Promise.all(batch.map(async function (s) {
        var sym = normSym(s);
        var c = await fetchCandlesSafe(sym, targetTf, 130);
        if (c.length < 20) return null;
        var pack = computeAutoTrendlines(c, targetTf);
        return { symbol: sym, tf: targetTf, ltb: pack.ltb, brokenLtb: pack.brokenLtb, activeLtb: pack.activeLtb };
      }));
      chunk.forEach(function (r) { if (r && (r.brokenLtb || r.activeLtb)) out.push(r); });
    }
    return out;
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadUiPrefs();
    installEncryptosPartsInterceptor();
    hookBacktestEngineSafely();
    attachToLiveChartIfReady();

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq:main-candles-updated', function () {
        attachToLiveChartIfReady();
        refreshAllTrendlineAnalytics(false);
      });
      root.addEventListener('eq:chart-context-updated', function () {
        attachToLiveChartIfReady();
        renderBreakoutStripAndCards();
        scheduleOverlayRedraw();
      });
      root.addEventListener('eq94:eassets-data', function () {
        if (ui.mounted) computeMtfAlignment(ui.symbol).then(function (a) { ui.mtfAlign = a; renderBreakoutStripAndCards(); }).catch(function () {});
      });
      root.addEventListener('resize', function () { scheduleOverlayRedraw(); });
    }

    // Observador leve (1.5s) p/ acompanhar ticks WebSocket em tempo real e montagem tardia do gráfico
    setInterval(function () {
      hookBacktestEngineSafely();
      if (!ui.chart || !ui.candleSeries || !ui.mounted) {
        attachToLiveChartIfReady();
        if (!ui.chart || !ui.candleSeries) return;
      }
      var candles = getActiveCandles();
      if (!candles.length) return;
      var last = candles[candles.length - 1];
      var st = getChartStateObj();
      // Trendline analysis only changes when a candle closes/rolls; avoid recomputing on every intrabar tick.
      var hash = (st ? st.symbol + ':' + st.tf : '') + ':' + candles.length + ':' + last.time;
      if (hash !== ui.lastCandleHash) {
        var needFull = !ui.lastCandleHash || (st && (normSym(st.symbol) !== ui.symbol || normTf(st.tf) !== ui.tf));
        ui.lastCandleHash = hash;
        if (needFull) {
          refreshAllTrendlineAnalytics(true);
        } else {
          ui.autoPackCurrent = computeDisplayTrendlines(candles, ui.tf);
          syncEmaAnd24vOnChart();
          renderLegendBar();
          scheduleOverlayRedraw();
        }
      }
    }, 1500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    ROUNDTRIP_COST: ROUNDTRIP_COST,
    resolveLastClosedIndex: resolveLastClosedIndex,
    detectCausalPivots: detectCausalPivots,
    getTrendlineProfile: getTrendlineProfile,
    computeAutoTrendlines: computeAutoTrendlines,
    auditLineBreakout: auditLineBreakout,
    computeMtfAlignment: computeMtfAlignment,
    scanSymbolsForLtbBreakouts: scanSymbolsForLtbBreakouts,
    fetchCandlesSafe: fetchCandlesSafe,
    setTool: setActiveTool,
    refresh: function () { return refreshAllTrendlineAnalytics(true); }
  };
});

/**
 * ENCRYPTOS QUANT v5 — MÓDULO 1/5: MOTOR DE CONDIÇÕES & ESCADA DE FASES (F1 -> F6)
 * Arquivo Oficial: js/strategy/phases-f1-f6.js
 * Global / Node:   window.EncryptosPhasesF1F6 (v1.0.0)
 *
 * Regras Determinísticas (Zero-Build • UMD/IIFE • Safari iOS & Node.js 20 VM):
 *  - Mediana Móvel de 20 velas (Trades e Volume), imune a picos isolados de Flush/Crash;
 *  - Razão Agressora Taker (Taker Comprador = V_buy / V_sell >= 1,15 e Simetria Vendedor);
 *  - Escada Multi-Timeframe F1 (4h/1h) -> F2 (15m) -> F3 (6 Condições 5m) -> F4 (Rompimento 6v)
 *    -> F5 (Sustentação / Pullback EMA29) -> F6 (avanço de preço, não confirma o stop 0x0);
 *  - Integração Plug-and-Play: Checklist Lateral + 4 Linhas de Preço F4/24v no chart.html
 *    e Matriz de Condições F1-F6 (Tabela Desktop + Cards Verticais Mobile) no index.html.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosPhasesF1F6 = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-phases-f1f6-style-v1';
  var KLINE_TTL_MS = 22000;
  var TF_SECONDS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };

  var klineCache = new Map();
  var evalCache = new Map();
  var capturedChartDeps = null;

  /* =========================================================================
   * 1. MATEMÁTICA PURA & ESTATÍSTICA ROBUSTA (MEDIANA 20, EMAs 29/46/99, RSI)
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

  function escHtml(str) {
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function fmtPrice(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toFixed(1);
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, dec, suf) {
    var d = dec === undefined ? 2 : dec;
    var s = suf === undefined ? '' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(d) + s;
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
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function calcMedian(values) {
    if (!Array.isArray(values) || !values.length) return 0;
    var clean = [];
    for (var i = 0; i < values.length; i++) {
      var n = Number(values[i]);
      if (Number.isFinite(n)) clean.push(n);
    }
    if (!clean.length) return 0;
    clean.sort(function (a, b) { return a - b; });
    var mid = Math.floor(clean.length / 2);
    return (clean.length % 2 === 1) ? clean[mid] : ((clean[mid - 1] + clean[mid]) / 2);
  }

  function calcEmaSeries(arr, period) {
    var out = new Array(arr.length).fill(0);
    if (!arr.length) return out;
    var k = 2 / (period + 1);
    var prev = Number(arr[0]) || 0;
    out[0] = prev;
    for (var i = 1; i < arr.length; i++) {
      var val = Number(arr[i]);
      prev = Number.isFinite(val) ? (val * k + prev * (1 - k)) : prev;
      out[i] = prev;
    }
    return out;
  }

  function calcRsiSeries(closes, period) {
    var p = period || 14;
    var n = closes.length;
    var out = new Array(n).fill(50);
    if (n < 3) return out;
    var avgGain = 0, avgLoss = 0, seed = Math.min(p, n - 1);
    for (var i = 1; i <= seed; i++) {
      var diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgGain += diff; else avgLoss -= diff;
    }
    avgGain /= seed; avgLoss /= seed;
    out[seed] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
    for (var j = seed + 1; j < n; j++) {
      var d = closes[j] - closes[j - 1];
      avgGain = (avgGain * (p - 1) + (d > 0 ? d : 0)) / p;
      avgLoss = (avgLoss * (p - 1) + (d < 0 ? -d : 0)) / p;
      out[j] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
    }
    return out;
  }

  function readEasSeries(coinObj, key) {
    if (!coinObj || typeof coinObj !== 'object') return [];
    var raw = coinObj[key];
    if (Array.isArray(raw)) {
      var arr = [];
      for (var i = 0; i < raw.length; i++) {
        var it = raw[i];
        var v = Array.isArray(it) ? num(it[it.length - 1], null) : num(it, null);
        if (v !== null) arr.push(v);
      }
      return arr;
    }
    var sc = num(raw, null);
    return sc !== null ? [sc] : [];
  }

  function readEasLast(coinObj, keys, fb) {
    var fallback = fb === undefined ? null : fb;
    if (!coinObj || typeof coinObj !== 'object') return fallback;
    var list = Array.isArray(keys) ? keys : [keys];
    for (var i = 0; i < list.length; i++) {
      var ser = readEasSeries(coinObj, list[i]);
      if (ser.length) return ser[ser.length - 1];
    }
    return fallback;
  }

  function readEasTail(coinObj, key) {
    var s = readEasSeries(coinObj, key);
    var n = s.length;
    if (n >= 2) return { cur: s[n - 1], prev: s[n - 2], prev2: n >= 3 ? s[n - 3] : s[n - 2], count: n };
    if (n === 1) return { cur: s[0], prev: s[0], prev2: s[0], count: 1 };
    return { cur: null, prev: null, prev2: null, count: 0 };
  }

  /* =========================================================================
   * 2. BUSCA DE KLINES RESILIENTE (SUPORTA 1000PEPE / FUTUROS + SPOT VISION)
   * ========================================================================= */
  function mapRawKlineRow(k, mult) {
    var sc = mult || 1;
    var tRaw = Number(k[0]);
    var open = parseFloat(k[1]) * sc, high = parseFloat(k[2]) * sc, low = parseFloat(k[3]) * sc, close = parseFloat(k[4]) * sc;
    var volCoin = (parseFloat(k[5]) || 0) / sc;
    var quoteVol = parseFloat(k[7]) || (volCoin * close);
    var trades = Number(k[8]) || 0;
    var tbCoin = k[9] !== undefined ? (parseFloat(k[9]) / sc) : (volCoin * (close >= open ? 0.54 : 0.46));
    var tbQuote = (k[10] !== undefined && parseFloat(k[10]) > 0) ? parseFloat(k[10]) : (tbCoin * close);
    return {
      time: tRaw > 1e11 ? Math.floor(tRaw / 1000) : Math.floor(tRaw),
      open: open, high: high, low: low, close: close,
      volume: quoteVol > 0 ? quoteVol : volCoin * close,
      trades: trades,
      takerBuyVol: quoteVol > 0 ? tbQuote : tbCoin * close
    };
  }

  async function fetchCandlesSafe(symbol, tf, limit) {
    var sym = normSym(symbol), iv = String(tf || '5m'), lim = Math.max(30, Math.min(300, Number(limit) || 64));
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
        if (Array.isArray(arr) && arr.length >= 15) {
          var mult = urls[i].m;
          var rows = arr.map(function (row) { return mapRawKlineRow(row, mult); });
          klineCache.set(key, { ts: Date.now(), rows: rows });
          if (klineCache.size > 160) klineCache.delete(klineCache.keys().next().value);
          return rows;
        }
      } catch (_) { if (tm) clearTimeout(tm); }
    }
    return [];
  }

  /* =========================================================================
   * 3. CÁLCULO CAUSAL POR TIMEFRAME & ESCADA COMPLETA F1 -> F6
   * ========================================================================= */
  function resolveEvalBarIndex(candles, tf, nowSec) {
    if (!Array.isArray(candles) || !candles.length) return -1;
    if (candles.length === 1) return 0;
    var tfSec = TF_SECONDS[String(tf || '5m').toLowerCase()] || 300;
    var lastIdx = candles.length - 1;
    var lastBar = candles[lastIdx];
    var now = nowSec || Math.floor(Date.now() / 1000);
    var bTime = lastBar.time > 1e11 ? Math.floor(lastBar.time / 1000) : lastBar.time;
    var elapsed = now - bTime;
    if (elapsed >= tfSec * 0.98 || elapsed < 0) return lastIdx;

    var prev20 = candles.slice(Math.max(0, lastIdx - 20), lastIdx);
    var medVol = calcMedian(prev20.map(function (b) { return b.volume; }));
    var prev6H = Math.max.apply(null, candles.slice(Math.max(0, lastIdx - 6), lastIdx).map(function (b) { return b.high; }));
    if (medVol > 0 && lastBar.volume >= medVol * 1.45 && lastBar.close > prev6H) return lastIdx;
    return elapsed >= tfSec * 0.65 ? lastIdx : (lastIdx - 1);
  }

  function analyzeTfCandles(candles, tf, nowSec) {
    if (!Array.isArray(candles) || candles.length < 8) return null;
    var idx = resolveEvalBarIndex(candles, tf, nowSec);
    if (idx < 2) idx = candles.length - 1;

    var sub = candles.slice(0, idx + 1);
    var closes = sub.map(function (c) { return c.close; });
    var ema9 = calcEmaSeries(closes, 9), ema21 = calcEmaSeries(closes, 21);
    var ema29 = calcEmaSeries(closes, 29), ema46 = calcEmaSeries(closes, 46), ema99 = calcEmaSeries(closes, 99);
    var rsiArr = calcRsiSeries(closes, 14);
    var cur = sub[idx], prev = sub[Math.max(0, idx - 1)];

    var look20 = sub.slice(Math.max(0, idx - 20), idx);
    var hasTrd = look20.some(function (b) { return b.trades > 0; });
    var curTrd = hasTrd ? (cur.trades || 0) : (cur.volume || 0);
    var trdMed20 = calcMedian(look20.map(function (b) { return hasTrd ? b.trades : b.volume; }));
    var trdRatio = trdMed20 > 0 ? (curTrd / trdMed20) : 1;

    var volMed20 = calcMedian(look20.map(function (b) { return b.volume || 0; }));
    var volRatio = volMed20 > 0 ? ((cur.volume || 0) / volMed20) : 1;

    var totV = Math.max(cur.volume || 0, 1e-9);
    var buyV = Number.isFinite(cur.takerBuyVol) && cur.takerBuyVol >= 0
      ? Math.min(totV, cur.takerBuyVol)
      : totV * (cur.close >= cur.open ? 0.54 : 0.46);
    var sellV = Math.max(totV - buyV, totV * 0.02, 1e-9);
    var takerBuyRatio = buyV / sellV;
    var takerSellRatio = sellV / Math.max(buyV, totV * 0.02, 1e-9);

    var prev6 = sub.slice(Math.max(0, idx - 6), idx);
    var high6 = prev6.length ? Math.max.apply(null, prev6.map(function (b) { return b.high; })) : prev.high;
    var low6 = prev6.length ? Math.min.apply(null, prev6.map(function (b) { return b.low; })) : prev.low;
    var win24 = sub.slice(Math.max(0, idx - 23), idx + 1);
    var res24 = Math.max.apply(null, win24.map(function (b) { return b.high; }));
    var sup24 = Math.min.apply(null, win24.map(function (b) { return b.low; }));

    var expAt = function (k) { return ((ema9[k] - ema21[k]) / Math.max(1e-9, ema21[k])) * 1000; };
    var expNow = expAt(idx), expPrev = expAt(Math.max(0, idx - 1)), expPrev2 = expAt(Math.max(0, idx - 2));

    var recentLow6 = Math.min.apply(null, sub.slice(Math.max(0, idx - 5), idx + 1).map(function (b) { return b.low; }));
    var priorSlice = sub.slice(Math.max(0, idx - 18), Math.max(1, idx - 5));
    var priorLow = priorSlice.length ? Math.min.apply(null, priorSlice.map(function (b) { return b.low; })) : recentLow6;

    var span = Math.max(cur.high - cur.low, cur.close * 0.0002);
    var upperWickPct = ((cur.high - Math.max(cur.open, cur.close)) / span) * 100;
    var refBack = tf === '5m' ? Math.max(0, idx - 12) : (tf === '15m' ? Math.max(0, idx - 4) : Math.max(0, idx - 1));
    var chgRefPct = sub[refBack].close > 0 ? ((cur.close - sub[refBack].close) / sub[refBack].close) * 100 : 0;

    return {
      tf: tf, evalIdx: idx, time: cur.time, price: cur.close, open: cur.open, high: cur.high, low: cur.low,
      closedAbovePrev: cur.close > prev.close,
      rsi: Number(rsiArr[idx].toFixed(1)),
      rsiRising: rsiArr[idx] > rsiArr[Math.max(0, idx - 1)] - 0.15 && rsiArr[idx] >= rsiArr[Math.max(0, idx - 2)],
      expCalc: Number(expNow.toFixed(2)), expPrevCalc: Number(expPrev.toFixed(2)),
      expRising2: expNow > expPrev && expPrev >= expPrev2 - 0.05,
      ema29: ema29[idx], ema46: ema46[idx], ema99: ema99[idx],
      emaExitedBear: cur.close >= ema29[idx] * 0.9995 && (ema29[idx] >= ema46[idx] * 0.9985 || ema29[idx] > ema29[Math.max(0, idx - 2)]),
      emaNeutralOrBull: cur.close >= ema46[idx] * 0.9985 || ema29[idx] >= ema46[idx] * 0.999,
      floorPreserved: recentLow6 >= priorLow * 0.9985,
      tradesMedian20: Number(trdMed20.toFixed(1)),
      tradesMedianRatio: Number(trdRatio.toFixed(2)),
      tradesAboveMedian20: trdMed20 > 0 && curTrd > trdMed20,
      volMedianRatio: Number(volRatio.toFixed(2)),
      volAbove15xMedian: volMed20 > 0 && cur.volume >= volMed20 * 1.5,
      takerBuyRatio: Number(takerBuyRatio.toFixed(2)),
      takerSellRatio: Number(takerSellRatio.toFixed(2)),
      takerBuyPct: Number(((buyV / totV) * 100).toFixed(1)),
      takerBuyerStrong: takerBuyRatio >= 1.15,
      takerSellerStrong: takerSellRatio >= 1.15,
      high6: high6, low6: low6,
      brokeHigh6: cur.close > high6, brokeLow6: cur.close < low6,
      res24: res24, sup24: sup24,
      upperWickPct: Number(upperWickPct.toFixed(1)),
      chgRefPct: Number(chgRefPct.toFixed(2))
    };
  }

  function evaluateCoinPhases(input) {
    var opts = input || {};
    var symbol = normSym(opts.symbol || 'BTCUSDT');
    var isBtc = symbol === 'BTCUSDT';
    var coinEas = opts.coinEas || null;
    var nowSec = opts.nowSec || Math.floor(Date.now() / 1000);

    var m5 = analyzeTfCandles(opts.candles5m, '5m', nowSec);
    var m15 = analyzeTfCandles(opts.candles15m, '15m', nowSec);
    var m1h = analyzeTfCandles(opts.candles1h, '1h', nowSec);
    var m4h = analyzeTfCandles(opts.candles4h, '4h', nowSec);

    var easRsi5 = readEasTail(coinEas, 'rsi:5m'), easRsi30 = readEasTail(coinEas, 'rsi:30m');
    var easExp5 = readEasTail(coinEas, 'exp:5m'), easExp15 = readEasTail(coinEas, 'exp:15m');
    var easExp1h = readEasTail(coinEas, 'exp:1h'), easExp4h = readEasTail(coinEas, 'exp:4h');
    var easEb5 = readEasTail(coinEas, 'exp_btc:5m'), easEb15 = readEasTail(coinEas, 'exp_btc:15m');
    var easEb1h = readEasTail(coinEas, 'exp_btc:1h'), easEb4h = readEasTail(coinEas, 'exp_btc:4h');

    var easOi5 = readEasSeries(coinEas, 'oi:5m');
    var easOiTr5 = readEasTail(coinEas, 'oi_trend:5m'), easOiTr4h = readEasTail(coinEas, 'oi_trend:4h');
    var easLsr5 = readEasLast(coinEas, ['lsr:5m', 'lsr'], null);
    var easLsrTr5 = readEasTail(coinEas, 'lsr_trend:5m');
    var easEma1m = readEasTail(coinEas, 'ema_trend:1m');
    var easTrdMin5 = readEasSeries(coinEas, 'trades_minute:5m'), easTrdMin30 = readEasSeries(coinEas, 'trades_minute:30m');
    var easTrdSec1 = readEasLast(coinEas, 'trades_second:1m', null), easTrdSec5 = readEasLast(coinEas, 'trades_second:5m', null);
    var easTrdLvl5 = readEasLast(coinEas, ['trades_level:5m', 'trades_level:1m'], 0);
    var easRngMax = Math.max(
      readEasLast(coinEas, 'range_level:5m', 0) || 0,
      readEasLast(coinEas, 'range_level:15m', 0) || 0,
      readEasLast(coinEas, 'range_level:1h', 0) || 0
    );

    var price = (m5 && m5.price) || readEasLast(coinEas, 'price', 0) || (m15 && m15.price) || (m1h && m1h.price) || 0;
    var chg24h = readEasLast(coinEas, 'price_change:1D', null);
    var chg1h = m1h ? m1h.chgRefPct : (m5 ? m5.chgRefPct : (easExp1h.cur !== null ? Number((easExp1h.cur * 0.18).toFixed(2)) : 0));
    var chg4h = m4h ? m4h.chgRefPct : (easExp4h.cur !== null ? Number((easExp4h.cur * 0.35).toFixed(2)) : 0);

    var rsi5Calc = m5 ? m5.rsi : null;
    var rsi5Eas = easRsi5.cur !== null ? Number(easRsi5.cur.toFixed(1)) : null;
    var rsi5Eff = rsi5Calc !== null ? rsi5Calc : (rsi5Eas !== null ? rsi5Eas : 50);
    var rsi5Rising = m5 ? m5.rsiRising : (easRsi5.count >= 2 ? easRsi5.cur >= easRsi5.prev : ((easExp5.cur || 0) > 0));

    var exp5Val = easExp5.cur !== null ? easExp5.cur : (m5 ? m5.expCalc : 0);
    var exp5Rising = easExp5.count >= 2
      ? (easExp5.cur > 0 && easExp5.cur >= easExp5.prev - 0.05)
      : (m5 ? (m5.expCalc > 0 && m5.expCalc > m5.expPrevCalc) : exp5Val > 0);

    var expBtc5Val = isBtc ? exp5Val : (easEb5.cur !== null ? easEb5.cur : (opts.expBtcFallback !== undefined ? opts.expBtcFallback : exp5Val * 0.75));
    var expBtc5Rising = isBtc ? exp5Rising : (easEb5.count >= 2 ? (easEb5.cur > 0 && easEb5.cur >= easEb5.prev - 0.05) : expBtc5Val > 0);

    var tradesAboveMed20 = false, tradesMedRatio = 1.0;
    if (m5) {
      tradesAboveMed20 = m5.tradesAboveMedian20;
      tradesMedRatio = m5.tradesMedianRatio;
    } else if (easTrdMin5.length >= 3) {
      var curTm5 = easTrdMin5[easTrdMin5.length - 1];
      var medTm = calcMedian(easTrdMin5.slice(0, -1).concat(easTrdMin30));
      tradesMedRatio = medTm > 0 ? Number((curTm5 / medTm).toFixed(2)) : 1.0;
      tradesAboveMed20 = medTm > 0 && curTm5 > medTm;
    } else if (easTrdSec1 !== null && easTrdSec5 !== null && easTrdSec5 > 0) {
      tradesMedRatio = Number((easTrdSec1 / easTrdSec5).toFixed(2));
      tradesAboveMed20 = tradesMedRatio > 1.05 || easTrdLvl5 >= 1;
    }

    var emaExitedBear = m5 ? m5.emaExitedBear : ((easEma1m.cur !== null && easEma1m.cur >= 0) || (exp5Val > 0.6 && rsi5Eff >= 52));
    var closedAbovePrev = m5 ? m5.closedAbovePrev : (exp5Val > 0 && (easExp5.count < 2 || easExp5.cur > easExp5.prev));

    // F1: Recuperação estrutural (4h / 1h)
    var rsi1hVal = m1h ? m1h.rsi : (easRsi30.cur !== null ? easRsi30.cur : rsi5Eff);
    var rsi1hUp = m1h ? m1h.rsiRising : (easExp1h.count >= 2 ? easExp1h.cur >= easExp1h.prev : rsi1hVal > 50);
    var rsi4hUp = m4h ? m4h.rsiRising : (easExp4h.count >= 2 ? easExp4h.cur >= easExp4h.prev : (easOiTr4h.cur || 0) > 0);
    var exp4hUp = easExp4h.count >= 2 ? easExp4h.cur > easExp4h.prev : (m4h ? m4h.expCalc > m4h.expPrevCalc : (easExp4h.cur || 0) > -2);
    var eb4hUp = isBtc ? exp4hUp : (easEb4h.count >= 2 ? easEb4h.cur > easEb4h.prev : (easEb4h.cur || 0) > 0);
    var floor1hOk = m1h ? m1h.floorPreserved : ((easExp1h.cur ?? 0) > -4 && (easEb1h.cur ?? 0) >= -1.5);
    var ema1hOk = m1h ? m1h.emaNeutralOrBull : ((easExp1h.cur ?? 0) >= -0.5);

    var f1Checks = [
      { id: 'rsi4h_up', label: 'RSI 4H subindo', ok: Boolean(rsi4hUp) },
      { id: 'rsi1h_50', label: 'RSI 1H > 50 e subindo', ok: Boolean(rsi1hVal > 50 && rsi1hUp) },
      { id: 'exp4h_up', label: 'EXP 4H subindo', ok: Boolean(exp4hUp) },
      { id: 'eb4h_up',  label: 'EXP BTC 4H subindo', ok: Boolean(eb4hUp) },
      { id: 'floor1h',  label: 'Fundo 1H preservado', ok: Boolean(floor1hOk) },
      { id: 'ema1h_ok', label: 'EMA 1H neutra ou alta', ok: Boolean(ema1hOk) }
    ];
    var f1Count = f1Checks.filter(function (c) { return c.ok; }).length;
    var f1Active = f1Count >= 3 && floor1hOk;

    // F2: Acumulação de força (15m)
    var rsi15Val = m15 ? m15.rsi : (easRsi30.cur !== null ? (easRsi30.cur * 0.5 + rsi5Eff * 0.5) : rsi5Eff);
    var rsi15Up = m15 ? (m15.rsi > 50 && m15.rsiRising) : (rsi15Val > 50 && (easExp15.cur ?? 0) >= (easExp15.prev ?? 0));
    var exp15Up2 = easExp15.count >= 3 ? (easExp15.cur > easExp15.prev && easExp15.prev >= easExp15.prev2 - 0.05) : (m15 ? m15.expRising2 : (easExp15.cur ?? 0) > 0);
    var eb15Up2 = isBtc ? exp15Up2 : (easEb15.count >= 3 ? (easEb15.cur > easEb15.prev && easEb15.prev >= easEb15.prev2 - 0.05) : ((easEb15.cur ?? 0) > 0));
    var trd15Med = m15 ? m15.tradesAboveMedian20 : tradesAboveMed20;
    var cls15Up = m15 ? m15.closedAbovePrev : ((easExp15.cur ?? 0) > 0);

    var f2Checks = [
      { id: 'rsi15_50',  label: 'RSI 15m > 50 e subindo', ok: Boolean(rsi15Up) },
      { id: 'exp15_2x',  label: 'EXP 15m sobe 2 leituras', ok: Boolean(exp15Up2) },
      { id: 'eb15_2x',   label: 'EXP BTC 15m sobe 2 leituras', ok: Boolean(eb15Up2) },
      { id: 'trd15_med', label: 'Trades 15m > mediana 20', ok: Boolean(trd15Med) },
      { id: 'cls15_up',  label: 'Fechou > anterior', ok: Boolean(cls15Up) }
    ];
    var f2Count = f2Checks.filter(function (c) { return c.ok; }).length;
    var f2Active = f2Count >= 3;

    // F3: Ignição antecipada (6 Condições 5m)
    var condRsi5 = rsi5Eff >= 52 && rsi5Eff <= 70 && rsi5Rising;
    var condExp5 = exp5Val > 0 && exp5Rising;
    var condEb5 = expBtc5Val > 0 && expBtc5Rising;
    var f3Checks = [
      { id: 'rsi5_band', label: 'RSI 5m 52–70 subindo', ok: Boolean(condRsi5) },
      { id: 'exp5_pos',  label: 'EXP 5m > 0 e subindo', ok: Boolean(condExp5) },
      { id: 'eb5_pos',   label: 'EXP BTC 5m > 0 e subindo', ok: Boolean(condEb5) },
      { id: 'ema_exit',  label: 'EMA saiu de baixa', ok: Boolean(emaExitedBear) },
      { id: 'trd5_med',  label: 'Trades 5m > mediana 20', ok: Boolean(tradesAboveMed20) },
      { id: 'cls5_up',   label: 'Fechou acima do anterior', ok: Boolean(closedAbovePrev) }
    ];
    var f3Count = f3Checks.filter(function (c) { return c.ok; }).length;
    var f3Active = f3Count >= 4 && condExp5 && tradesAboveMed20;

    // F4: Rompimento confirmado (máxima de 6v + Vol >= 1,5x mediana + Taker >= 1,15 + OI)
    var oiRising3 = easOi5.length >= 3
      ? (easOi5[easOi5.length - 1] > easOi5[easOi5.length - 2] && easOi5[easOi5.length - 2] >= easOi5[easOi5.length - 3] * 0.9995)
      : (easOiTr5.cur !== null ? easOiTr5.cur > 0.15 : ((easOiTr4h.cur || 0) > 2.0));

    var brokeHigh6 = m5 ? m5.brokeHigh6 : (f3Count >= 5 && easTrdLvl5 >= 2 && exp5Val >= 1.5);
    var vol15xOk = m5 ? m5.volAbove15xMedian : (tradesMedRatio >= 1.5 || easTrdLvl5 >= 2);
    var taker115Ok = m5 ? m5.takerBuyerStrong : (exp5Val > 1.2 && (easLsrTr5.cur === null || easLsrTr5.cur <= 0));
    var rsi5Above55 = rsi5Eff > 55 && rsi5Eff <= 74 && rsi5Rising;
    var expBothUp = condExp5 && condEb5;
    var m15Healthy = (easExp15.cur === null || easExp15.cur >= -0.8) && (!m5 || m5.upperWickPct <= 42);

    var f4Checks = [
      { id: 'brk_6v',    label: 'Fechou acima da máxima de 6 velas', ok: Boolean(brokeHigh6) },
      { id: 'vol_15x',   label: 'Volume ≥ 1,5x mediana', ok: Boolean(vol15xOk) },
      { id: 'taker_115', label: 'Taker comprador ≥ 1,15', ok: Boolean(taker115Ok) },
      { id: 'oi_3v',     label: 'OI subindo (3 velas)', ok: Boolean(oiRising3) },
      { id: 'rsi_55',    label: 'RSI 5m > 55 subindo', ok: Boolean(rsi5Above55) },
      { id: 'exp_both',  label: 'EXP e EXP BTC subindo', ok: Boolean(expBothUp) },
      { id: 'm15_clean', label: '15m sem deterioração', ok: Boolean(m15Healthy) }
    ];
    var f4Count = f4Checks.filter(function (c) { return c.ok; }).length;
    var f4Active = brokeHigh6 && f4Count >= 5 && (vol15xOk || taker115Ok);

    var f4BreakLevel = m5 ? m5.high6 : (price > 0 ? price * 0.996 : 0);
    var f4Invalidation = m5 ? m5.low6 : (price > 0 ? price * 0.982 : 0);
    if (f4Invalidation >= f4BreakLevel && f4BreakLevel > 0) f4Invalidation = f4BreakLevel * 0.985;
    var res24 = m5 ? m5.res24 : (price > 0 ? price * 1.035 : 0);
    var sup24 = m5 ? m5.sup24 : (price > 0 ? price * 0.968 : 0);

    var f5Active = Boolean(
      (f4Active || (f3Active && f2Active && m5 && price > m5.ema29 && m5.ema29 > m5.ema46)) &&
      price >= f4BreakLevel * 0.9995 && expBtc5Val > 0 && m15Healthy
    );
    var gainAboveF4Pct = f4BreakLevel > 0 ? ((price - f4BreakLevel) / f4BreakLevel) * 100 : 0;
    var f6Active = Boolean(f5Active && gainAboveF4Pct >= 0.50);
    var shortBreakActive = Boolean(m5 && m5.brokeLow6 && m5.volAbove15xMedian && m5.takerSellerStrong && exp5Val < 0 && expBtc5Val < 0 && rsi5Eff >= 27 && rsi5Eff <= 52);

    var score = Math.round(clamp(
      (f1Count / 6) * 16 + (f2Count / 5) * 18 + (f3Count / 6) * 34 + (f4Count / 7) * 32 + (easRngMax >= 4 ? 5 : 0) - (rsi5Eff > 74 ? 14 : 0),
      4, 99
    ));
    var highestPhase = f6Active ? 6 : f5Active ? 5 : f4Active ? 4 : f3Active ? 3 : f2Active ? 2 : f1Active ? 1 : 0;
    var verdictLabel = 'Aguardando', semClass = 'badge-neutral', semTextClass = 'sem-neutral';

    if (rsi5Eff > 75 && !f6Active) {
      verdictLabel = 'RSI Esticado'; semClass = 'badge-warn'; semTextClass = 'sem-warn';
    } else if (f4Active || f5Active || f6Active || score >= 76) {
      verdictLabel = f4Active ? 'Rompimento F4' : 'Confluência elevada'; semClass = 'badge-great'; semTextClass = 'sem-great';
    } else if (f3Active || score >= 62) {
      verdictLabel = f3Active ? 'Ignição F3 ativa' : 'Confluência elevada'; semClass = 'badge-good'; semTextClass = 'sem-good';
    } else if (shortBreakActive) {
      verdictLabel = 'Flush / Short F4'; semClass = 'badge-bad'; semTextClass = 'sem-bad';
    } else if (f2Active || f1Active) {
      verdictLabel = 'Acumulando F1/F2'; semClass = 'badge-warn'; semTextClass = 'sem-warn';
    }

    var out = {
      symbol: symbol, shortSymbol: shortSym(symbol),
      hasKlines5m: Boolean(m5), hasKlinesMtf: Boolean(m5 && m15 && m1h),
      price: price, chg1h: chg1h, chg4h: chg4h, chg24h: chg24h,
      score: score, highestPhase: highestPhase,
      verdictLabel: verdictLabel, semClass: semClass, semTextClass: semTextClass,
      phases: { F1: f1Active, F2: f2Active, F3: f3Active, F4: f4Active, F5: f5Active, F6: f6Active },
      checklists: { F1: f1Checks, F2: f2Checks, F3: f3Checks, F4: f4Checks },
      conditions6: f3Checks,
      metrics: {
        rsi5Calc: rsi5Calc, rsi5Eas: rsi5Eas, rsi5Eff: Number(rsi5Eff.toFixed(1)),
        rsi15: Number(rsi15Val.toFixed(1)), rsi1h: Number(rsi1hVal.toFixed(1)),
        exp5: Number(exp5Val.toFixed(2)), exp15: Number((easExp15.cur ?? (m15 ? m15.expCalc : 0)).toFixed(2)),
        exp4h: Number((easExp4h.cur ?? (m4h ? m4h.expCalc : 0)).toFixed(2)),
        expBtc5: Number(expBtc5Val.toFixed(2)), expBtc15: Number((easEb15.cur ?? 0).toFixed(2)), expBtc4h: Number((easEb4h.cur ?? 0).toFixed(2)),
        tradesMedian20: m5 ? m5.tradesMedian20 : null, tradesMedianRatio: tradesMedRatio,
        volMedianRatio: m5 ? m5.volMedianRatio : tradesMedRatio,
        takerBuyRatio: m5 ? m5.takerBuyRatio : null, takerBuyPct: m5 ? m5.takerBuyPct : null,
        oiTrend5: easOiTr5.cur, oiTrend4h: easOiTr4h.cur, lsr5: easLsr5, rangeMax: easRngMax
      },
      levels: {
        res24: res24, sup24: sup24, f4Breakout: f4BreakLevel, f4Invalidation: f4Invalidation,
        bePriceAfterFees: f4BreakLevel > 0 ? Number((f4BreakLevel * (1 + ROUNDTRIP_COST)).toFixed(8)) : 0,
        ema29: m5 ? m5.ema29 : null, ema46: m5 ? m5.ema46 : null, ema99: m5 ? m5.ema99 : null
      },
      shortBreakActive: shortBreakActive,
      ts: Date.now()
    };
    evalCache.set(symbol, out);
    return out;
  }

  // Separate, read-only evidence contract. Do not use the legacy live-bar picker.
  function normalizePhase(value) {
    var match = /^(?:F)?([0-6])$/i.exec(String(value == null ? '' : value).trim());
    return match ? 'F' + match[1] : 'F0';
  }

  function evidenceBarFromBinance(raw, observedAtMs) {
    const num = x => (typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) ? Number(x) : NaN;
    const q = num(raw?.[7]), buy = num(raw?.[10]), closeMs = num(raw?.[6]);
    if (!(closeMs > 0 && closeMs < observedAtMs && q > 0 && buy >= 0 && buy <= q)) return null;
    return buy;
  }

  function evidenceTradesFromBinance(raw, observedAtMs) {
    const count = Number(raw?.[8]), closeMs = Number(raw?.[6]);
    return raw?.[8] != null && String(raw[8]).trim() !== '' &&
      Number.isSafeInteger(count) && count >= 0 && closeMs > 0 && closeMs < observedAtMs ? count : null;
  }

  function evidenceSeries(series, tf, asOfSec) {
    const step = TF_SECONDS[tf], rows = series?.[tf];
    if (!step || !Array.isArray(rows)) return [];
    const end = Math.floor(asOfSec / step) * step;
    const closed = rows.filter(row => {
      const t = Number(row?.time);
      const sec = t > 1e11 ? Math.floor(t / 1000) : t;
      return Number.isSafeInteger(sec) && sec + step <= asOfSec;
    }).map(row => ({
      ...row, time: Number(row.time) > 1e11 ? Math.floor(Number(row.time)/1000) : Number(row.time)
    })).slice(-720);
    if (closed.length < 21 || closed.at(-1).time !== end-step) return [];
    let first=closed.length;
    for (let i=closed.length-1; i>=0; i--) {
      const b=closed[i];
      if (b.time !== end-(closed.length-i)*step ||
          ![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite) ||
          !(b.low > 0 && b.low <= Math.min(b.open,b.close) && b.high >= Math.max(b.open,b.close) && b.volume >= 0)) break;
      first=i;
    }
    return closed.length-first >= 21 ? closed.slice(first) : [];
  }

  function aggregateClosed(rows, sourceStep, targetStep, asOfSec) {
    const ratio=targetStep/sourceStep, end=Math.floor(asOfSec/targetStep)*targetStep;
    const map=new Map(rows.map(row=>[row.time,row]));
    const result=[];
    for(let start=end-targetStep; result.length<90; start-=targetStep) {
      const chunk=Array.from({length:ratio},(_,i)=>map.get(start+i*sourceStep));
      if (chunk.some(b=>!b)) break;
      const sum=field=>chunk.reduce((acc,b)=>acc+b[field],0);
      const observed=chunk.every(b=>Number.isFinite(b.observedBuyQuote) &&
        b.observedBuyQuote>=0 && b.observedBuyQuote<=b.volume);
      result.unshift({time:start,open:chunk[0].open,close:chunk.at(-1).close,
        high:Math.max(...chunk.map(b=>b.high)),low:Math.min(...chunk.map(b=>b.low)),volume:sum('volume'),
        observedTrades:chunk.every(b=>Number.isSafeInteger(b.observedTrades)&&b.observedTrades>=0)?sum('observedTrades'):null,
        observedBuyQuote:observed?sum('observedBuyQuote'):null});
    }
    return result.length>=21?result:[];
  }

  function evaluateClosedPhaseEvidence({series = {}, side, asOfSec = Math.floor(Date.now()/1000)} = {}) {
    const validSide = side === 'LONG' || side === 'SHORT';
    if (!validSide || !Number.isFinite(asOfSec)) return { version:1, status:'UNAVAILABLE', phase:'F0', side:null };
    const dir = side === 'SHORT' ? -1 : 1;
    const tfs = ['5m','15m','1h','4h'];
    const closed = Object.fromEntries(tfs.map(tf => [tf,evidenceSeries(series,tf,asOfSec)]));
    const derivedTf = [];
    if (!closed['5m'].length) {
      closed['5m'] = aggregateClosed(evidenceSeries(series,'1m',asOfSec),60,300,asOfSec);
      if (closed['5m'].length) derivedTf.push('5m');
    }
    if (!closed['15m'].length) {
      closed['15m'] = aggregateClosed(closed['5m'],300,900,asOfSec);
      if (closed['15m'].length) derivedTf.push('15m');
    }
    const m = Object.fromEntries(tfs.map(tf => [tf,analyzeTfCandles(closed[tf],tf,asOfSec)]));
    const bars5 = closed['5m'], bars15 = closed['15m'], bar = bars5.at(-1), five = m['5m'];
    const support = (rows,n) => {
      if (rows.length < n*2) return false;
      const recent=rows.slice(-n), prev=rows.slice(-n*2,-n);
      const bound = (seq) => dir > 0 ? Math.min(...seq.map(b=>b.low)) : Math.max(...seq.map(b=>b.high));
      return dir*(bound(recent)-bound(prev)) >= -bound(prev)*0.0015;
    };
    const healthy = (tf) => {
      const x = m[tf];
      return Boolean(x && dir*(x.rsi-50) >= 0 && dir*x.expCalc >= 0);
    };
    const active = (x,tf) => Boolean(x && dir*(x.price-closed[tf].at(-2).close) > 0);
    const realTrades = bars5.length > 20 && [bar,...bars5.slice(-21,-1)].every(b => Number.isSafeInteger(b.observedTrades) && b.observedTrades >= 0);
    const tradeMedian = realTrades ? calcMedian(bars5.slice(-21,-1).map(x=>x.observedTrades)) : 0;
    const aboveMedian = realTrades && tradeMedian > 0 && bar.observedTrades > tradeMedian;
    const flowObserved = Boolean(bar && bar.volume > 0 && Number.isFinite(bar.observedBuyQuote) &&
      bar.observedBuyQuote >= 0 && bar.observedBuyQuote <= bar.volume);
    const share = flowObserved ? (dir > 0 ? bar.observedBuyQuote : bar.volume-bar.observedBuyQuote)/bar.volume : null;
    const f1 = healthy('1h') && healthy('4h') && support(closed['1h'],6);
    const f2 = healthy('15m') && support(bars15,6);
    const f3 = healthy('5m') && dir*(five.expCalc-five.expPrevCalc) > 0 &&
      aboveMedian && active(five,'5m') && dir*(five.price-five.ema29) >= 0;
    const f4 = Boolean(five && (dir > 0 ? five.brokeHigh6 : five.brokeLow6) &&
      five.volAbove15xMedian && flowObserved && share >= 1.15/2.15 && healthy('5m'));
    const f5 = Boolean(five && (f4 || f3 && f2) && dir*(five.price-five.ema29) > 0 &&
      dir*(five.ema29-five.ema46) >= 0);
    const breakRef = five && (dir > 0 ? five.high6 : five.low6);
    const f6 = Boolean(f5 && breakRef > 0 && dir*(five.price/breakRef-1) >= 0.005);
    const phases = {F1:f1,F2:f2,F3:f3,F4:f4,F5:f5,F6:f6};
    const phase = Object.keys(phases).reverse().find(key=>phases[key]) || 'F0';
    const missing = tfs.filter(tf=>!m[tf]);
    const prior = bars15.slice(-21,-4);
    const priorImpulse = prior.some((b,i)=>i>=3 && dir*(b.close/prior[i-3].close-1)>=0.015);
    return {version:1, phase, side, status: missing.length===tfs.length ? 'UNAVAILABLE' : missing.length ? 'PARTIAL' : 'CLOSED',
      missingTf:missing, derivedTf, close5mSec:bar ? bar.time+300 : null, phases, priorImpulse,
      takerSource:flowObserved ? 'OBSERVED_USD_M' : 'UNAVAILABLE',
      tradesSource:realTrades ? 'OBSERVED_COUNT' : 'UNAVAILABLE'};
  }

  function compareSetupPhase({ evidence, strategy, routeApproved, reloadConfirmed, flowApproved, legacyApproved } = {}) {
    const base = { mode:'SHADOW_ONLY', legacyApproved:legacyApproved===true };
    const requiredTf = {E1:['5m'], E2:['15m'], E3:['5m','15m']}[strategy];
    if (!requiredTf) return {...base,result:'WAIT',reason:'ESTRATEGIA_NAO_CLASSIFICADA'};
    const p = evidence?.phases;
    const missing = new Set(evidence?.missingTf || []);
    const missingTf = requiredTf.filter(tf => missing.has(tf));
    if (!p || evidence.status === 'UNAVAILABLE' || missingTf.length) {
      return {...base,result:'INSUFFICIENT_DATA',reason:'SEM_DADOS_DE_FASE',missingTf:(!p || evidence.status==='UNAVAILABLE') ? requiredTf : missingTf};
    }
    if (!routeApproved || !flowApproved) return {...base,result:'WAIT',reason:'FALTA_GATILHO_OU_FLUXO'};
    if (strategy==='E2') return {...base,result:p.F2&&reloadConfirmed?'PASS':'WAIT',reason:'E2_BASE_E_RETOMADA_FECHADA'};
    const ignition = p.F3 || p.F4;
    const baseReady = strategy==='E1' || (p.F2 && evidence.priorImpulse);
    if (baseReady && !ignition && (evidence.tradesSource==='UNAVAILABLE' || evidence.takerSource==='UNAVAILABLE')) {
      return {...base,result:'INSUFFICIENT_DATA',reason:'SEM_ORIGEM_DO_FLUXO',
        missingSources:[...(evidence.tradesSource==='UNAVAILABLE'?['TRADES']:[]),...(evidence.takerSource==='UNAVAILABLE'?['TAKER']:[])]};
    }
    return {...base,result:baseReady&&ignition?'PASS':'WAIT',reason:strategy==='E1'?'E1_IGNICAO_OU_ROMPIMENTO_FECHADO':'E3_PRIMEIRA_PERNA_BASE_E_RETOMADA'};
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

  function getLiveCoinEas(symbol) {
    var sym = normSym(symbol);
    try {
      var d = root.EncryptosCloudSync && root.EncryptosCloudSync.getCoinSnapshot && root.EncryptosCloudSync.getCoinSnapshot(sym);
      if (d && typeof d === 'object') return d;
    } catch (_) {}
    return getLiveEassetsMap()[sym] || null;
  }

  async function fetchAndEvaluateSymbol(symbol, coinEasOverride, currentCandlesMap) {
    var sym = normSym(symbol);
    var coinEas = coinEasOverride || getLiveCoinEas(sym);
    var map = currentCandlesMap || {};
    var settled = await Promise.all([
      Array.isArray(map['5m']) && map['5m'].length >= 22 ? Promise.resolve(map['5m']) : fetchCandlesSafe(sym, '5m', 64),
      Array.isArray(map['15m']) && map['15m'].length >= 22 ? Promise.resolve(map['15m']) : fetchCandlesSafe(sym, '15m', 48),
      Array.isArray(map['1h']) && map['1h'].length >= 22 ? Promise.resolve(map['1h']) : fetchCandlesSafe(sym, '1h', 48),
      Array.isArray(map['4h']) && map['4h'].length >= 16 ? Promise.resolve(map['4h']) : fetchCandlesSafe(sym, '4h', 36)
    ]);
    return evaluateCoinPhases({
      symbol: sym, coinEas: coinEas,
      candles5m: settled[0], candles15m: settled[1], candles1h: settled[2], candles4h: settled[3]
    });
  }

  /* =========================================================================
   * 4. UI STEALTH CARBONO: ESTILOS + COMPONENTES (chart.html & index.html)
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.eq-f1f6-card{background:#0c0c0e;border:1px solid #232329;border-radius:14px;color:#f4f4f5;font-family:"Inter",-apple-system,sans-serif;}' +
      '.eq-f1f6-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-variant-numeric:tabular-nums;}' +
      '.eq-cond-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:6px;font-size:10px;font-weight:600;line-height:1.35;white-space:nowrap;border:1px solid #232329;background:#141418;color:#6b6b76;}' +
      '.eq-cond-pill.is-ok{background:rgba(0,255,136,0.10);border-color:rgba(0,255,136,0.34);color:#00ff88;}' +
      '.eq-phase-tag{display:inline-flex;align-items:center;justify-content:center;min-width:23px;height:19px;padding:0 5px;border-radius:5px;font-family:"JetBrains Mono",monospace;font-size:10px;font-weight:800;background:#141418;border:1px solid #232329;color:#5a5a66;}' +
      '.eq-phase-tag.p-f1.is-on{background:rgba(168,85,247,0.22);border-color:#a855f7;color:#e9d5ff;}' +
      '.eq-phase-tag.p-f2.is-on{background:rgba(56,189,248,0.20);border-color:#38bdf8;color:#bae6fd;}' +
      '.eq-phase-tag.p-f3.is-on{background:rgba(249,115,22,0.22);border-color:#f97316;color:#fed7aa;}' +
      '.eq-phase-tag.p-f4.is-on{background:#00ff88;border-color:#00ff88;color:#050506;}' +
      '.eq-phase-tag.p-f5.is-on{background:rgba(34,197,94,0.24);border-color:#22c55e;color:#86efac;}' +
      '.eq-phase-tag.p-f6.is-on{background:#ffffff;border-color:#ffffff;color:#050506;}' +
      '.eq-f1f6-btn{padding:5px 10px;border-radius:9px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-size:11px;font-weight:700;cursor:pointer;transition:background .15s,border-color .15s;}' +
      '.eq-f1f6-btn:hover{background:#232329;}' +
      '.eq-f1f6-btn.is-active{background:#00ff88;border-color:#00ff88;color:#050506;}' +
      '.eq-f1f6-progress{height:5px;border-radius:999px;background:#141418;overflow:hidden;}' +
      '.eq-f1f6-progress>span{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#22c55e,#00ff88);transition:width .25s;}' +
      '.eq-f1f6-table th{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#8a8a95;padding:9px 8px;border-bottom:1px solid #232329;text-align:left;}' +
      '.eq-f1f6-table td{padding:8px;border-bottom:1px solid rgba(35,35,41,.65);vertical-align:middle;}' +
      '.eq-f1f6-table tr:hover td{background:rgba(20,20,24,.85);}';
    document.head.appendChild(st);
  }

  function renderPhaseBadgesHtml(phases) {
    return ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'].map(function (k) {
      return '<span class="eq-phase-tag p-' + k.toLowerCase() + (phases && phases[k] ? ' is-on' : '') + '">' + k + '</span>';
    }).join('');
  }

  function renderChecklistPillsHtml(items) {
    return (items || []).map(function (it) {
      return '<span class="eq-cond-pill' + (it.ok ? ' is-ok' : '') + '">' + (it.ok ? '✓ ' : '○ ') + escHtml(it.label) + '</span>';
    }).join('');
  }

  function showMiniToast(text) {
    if (typeof document === 'undefined') return;
    var old = document.getElementById('eq-f1f6-toast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'eq-f1f6-toast';
    el.style.cssText = 'position:fixed;top:calc(14px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:9999;background:#141418;border:1px solid #00ff88;color:#f4f4f5;padding:8px 14px;border-radius:999px;font-size:11.5px;font-weight:700;box-shadow:0 10px 28px rgba(0,0,0,.65);';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(function () { try { el.remove(); } catch (_) {} }, 2500);
  }

  function hookEncryptosPartsSafely() {
    try {
      if (!root || !root.EncryptosParts) return;
      ['chartAnalysis2', 'chartIndicators', 'chartSetup'].forEach(function (partName) {
        var fn = root.EncryptosParts[partName];
        if (typeof fn === 'function' && !fn.__eqF1F6Wrapped) {
          var wrapped = function (deps) {
            if (deps && deps.STATE) capturedChartDeps = deps;
            return fn.apply(this, arguments);
          };
          wrapped.__eqF1F6Wrapped = true;
          root.EncryptosParts[partName] = wrapped;
        }
      });
    } catch (_) {}
  }
  hookEncryptosPartsSafely();

  var chartState = { symbol: null, lastEval: null, linesActive: false, priceLines: [], collapsed: false, busy: false };

  function detectChartMainSeries() {
    try {
      var st = (capturedChartDeps && capturedChartDeps.STATE) || root.STATE;
      if (st && (st.candleSeries || st.mainSeries)) return st.candleSeries || st.mainSeries;
      var br = root.__EQ_CHART_BRIDGE__;
      if (br) {
        if (br.candleSeries || br.mainSeries) return br.candleSeries || br.mainSeries;
        if (typeof br.getCandleSeries === 'function') return br.getCandleSeries();
      }
    } catch (_) {}
    return null;
  }

  function detectChartSymbolAndTf() {
    var sym = '', tf = '5m';
    try {
      var st = (capturedChartDeps && capturedChartDeps.STATE) || root.STATE;
      if (st && st.symbol) sym = st.symbol;
      if (st && st.tf) tf = st.tf;
      var inp = document.getElementById('sym-input');
      if (!sym && inp && inp.value) sym = inp.value;
      if (!sym && root.location) {
        var qp = new URLSearchParams(root.location.search || '');
        sym = qp.get('symbol') || 'BTCUSDT';
        tf = qp.get('tf') || tf;
      }
    } catch (_) {}
    return { symbol: normSym(sym || 'BTCUSDT'), tf: String(tf || '5m').toLowerCase() };
  }

  function clearChartF4Lines() {
    var series = detectChartMainSeries();
    if (series && typeof series.removePriceLine === 'function') {
      chartState.priceLines.forEach(function (pl) { try { series.removePriceLine(pl); } catch (_) {} });
    }
    chartState.priceLines = [];
  }

  function applyChartF4Lines(ev) {
    clearChartF4Lines();
    if (!chartState.linesActive || !ev || !ev.levels) return;
    var series = detectChartMainSeries();
    if (!series || typeof series.createPriceLine !== 'function') {
      showMiniToast('Níveis F4: Rompimento $' + fmtPrice(ev.levels.f4Breakout) + ' | Inval. $' + fmtPrice(ev.levels.f4Invalidation));
      return;
    }
    [
      { price: ev.levels.res24, title: 'Resistência 24v', color: '#a855f7', lineStyle: 2 },
      { price: ev.levels.f4Breakout, title: 'F4 nível rompido', color: '#00ff88', lineStyle: 0 },
      { price: ev.levels.f4Invalidation, title: 'F4 invalidação', color: '#f97316', lineStyle: 2 },
      { price: ev.levels.sup24, title: 'Suporte 24v', color: '#8a8a95', lineStyle: 2 }
    ].forEach(function (sp) {
      if (!sp.price || sp.price <= 0) return;
      try {
        var pl = series.createPriceLine({ price: sp.price, color: sp.color, lineWidth: 1, lineStyle: sp.lineStyle, axisLabelVisible: true, title: sp.title });
        if (pl) chartState.priceLines.push(pl);
      } catch (_) {}
    });
  }

  function sendF4OrderToPaperBot(ev) {
    if (!ev || !ev.levels || !ev.levels.f4Breakout) return;
    var entry = ev.price > ev.levels.f4Breakout ? ev.price : ev.levels.f4Breakout;
    var stop = ev.levels.f4Invalidation;
    var risk = Math.max(entry * 0.004, Math.abs(entry - stop));
    var paper = safeLsGet('eq5_risk_paperbot_state_v1', null);
    var capital = (paper && Number(paper.equity) > 0) ? Number(paper.equity) : 1000;
    var qty = (capital * 0.005) / (Math.abs(entry - stop) + entry * ROUNDTRIP_COST);

    safeLsSet('eq5_pending_4d_order', {
      symbol: ev.symbol, tf: '5m', side: 'LONG',
      setupTag: 'F4 Rompimento Confirmado (Mediana20 + Taker>=1.15)',
      entry: entry, stop: stop,
      liq1: Number((entry * (1 + ROUNDTRIP_COST + 0.0035)).toFixed(6)),
      liq2: Number((Math.max(ev.levels.res24, entry + risk * 2.2)).toFixed(6)),
      target: Number((entry + risk * 4.5).toFixed(6)),
      leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 5,
      qty: Number(qty.toFixed(4)), ts: Date.now()
    });
    showMiniToast('Ordem F4 de ' + ev.shortSymbol + ' enviada ao Paper Bot (pós-0,15%)!');
  }

  function renderChartSidebarCard() {
    if (typeof document === 'undefined') return;
    var aiPanel = document.getElementById('side-panel-ai');
    if (!aiPanel) return;
    injectStyles();

    var host = document.getElementById('eq-chart-f1f6-card');
    if (!host) {
      host = document.createElement('div');
      host.id = 'eq-chart-f1f6-card';
      host.className = 'eq-f1f6-card p-3 mb-2.5 space-y-2.5';
      aiPanel.insertBefore(host, aiPanel.firstChild);
    }

    var ev = chartState.lastEval;
    if (!ev) {
      host.innerHTML = '<div class="flex items-center justify-between text-xs"><strong class="text-white">📊 Escada F1 ➔ F6 • Mediana 20</strong><span class="text-[10px] text-[#8a8a95]">Calculando...</span></div>';
      return;
    }

    var m = ev.metrics;
    var takerTxt = m.takerBuyRatio !== null ? (m.takerBuyRatio.toFixed(2) + 'x (' + m.takerBuyPct.toFixed(0) + '%)') : '--';
    var medTxt = m.tradesMedianRatio ? (m.tradesMedianRatio.toFixed(2) + 'x med20') : '--';
    var rsiTxt = (m.rsi5Calc !== null ? m.rsi5Calc.toFixed(1) : '--') + (m.rsi5Eas !== null ? (' · eAs ' + m.rsi5Eas.toFixed(1)) : '');

    host.innerHTML =
      '<div class="flex items-start justify-between gap-2">' +
        '<div>' +
          '<div class="flex items-center gap-1.5">' +
            '<span class="eq-f1f6-mono text-[11px] font-bold text-[#8a8a95]">' + escHtml(ev.symbol) + '</span>' +
            '<span class="px-2 py-0.5 rounded-md text-[9.5px] font-extrabold ' + ev.semClass + '">' + escHtml(ev.verdictLabel) + '</span>' +
          '</div>' +
          '<div class="eq-f1f6-mono text-base font-extrabold text-white mt-0.5">$' + fmtPrice(ev.price) + '</div>' +
          '<div class="eq-f1f6-mono text-[10px] text-[#8a8a95]">' +
            '1h <span class="' + (ev.chg1h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(ev.chg1h, 2, '%') + '</span> · ' +
            '4h <span class="' + (ev.chg4h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(ev.chg4h, 2, '%') + '</span>' +
            (ev.chg24h !== null ? (' · 24h <span class="' + (ev.chg24h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(ev.chg24h, 2, '%') + '</span>') : '') +
          '</div>' +
        '</div>' +
        '<button id="eq-f1f6-collapse-btn" type="button" class="eq-f1f6-btn text-[10px]">' + (chartState.collapsed ? '▾ F1–F6' : '▴') + '</button>' +
      '</div>' +
      '<div class="flex items-center gap-2">' +
        '<strong class="eq-f1f6-mono text-xs ' + ev.semTextClass + '">' + ev.score + '</strong>' +
        '<div class="eq-f1f6-progress flex-1"><span style="width:' + ev.score + '%"></span></div>' +
        '<div class="flex items-center gap-1">' + renderPhaseBadgesHtml(ev.phases) + '</div>' +
      '</div>' +
      (chartState.collapsed ? '' : (
        '<div class="space-y-2 pt-1 border-t border-[#232329] text-[10.5px]">' +
          '<div><div class="font-bold text-[#d4d4d8] mb-1">F1 · Recuperação estrutural (4h/1h)</div><div class="flex flex-wrap gap-1">' + renderChecklistPillsHtml(ev.checklists.F1) + '</div></div>' +
          '<div><div class="font-bold text-[#d4d4d8] mb-1">F2 · Acumulação de força (15m)</div><div class="flex flex-wrap gap-1">' + renderChecklistPillsHtml(ev.checklists.F2) + '</div></div>' +
          '<div><div class="font-bold text-[#d4d4d8] mb-1">F3 · Ignição antecipada (5m)</div><div class="flex flex-wrap gap-1">' + renderChecklistPillsHtml(ev.checklists.F3) + '</div></div>' +
          '<div><div class="font-bold text-[#d4d4d8] mb-1">F4 · Rompimento indicativo</div><div class="flex flex-wrap gap-1">' + renderChecklistPillsHtml(ev.checklists.F4) + '</div></div>' +
          '<div class="eq-f1f6-mono bg-[#050506] border border-[#232329] rounded-xl p-2 space-y-1 text-[10px]">' +
            '<div class="flex justify-between"><span class="text-[#8a8a95]">F5 / F6:</span><strong class="' + (ev.phases.F6 ? 'sem-great' : ev.phases.F5 ? 'sem-good' : 'text-[#8a8a95]') + '">' + (ev.phases.F5 ? 'F5 ativa' : 'F5 pendente') + ' · ' + (ev.phases.F6 ? 'F6 avanço · não confirma 0x0' : 'F6 aguardando') + '</strong></div>' +
            '<div class="flex justify-between"><span class="text-[#8a8a95]">Trades vs Mediana 20:</span><strong class="' + (m.tradesMedianRatio > 1 ? 'sem-great' : 'text-white') + '">' + escHtml(medTxt) + '</strong></div>' +
            '<div class="flex justify-between"><span class="text-[#8a8a95]">Taker Comprador:</span><strong class="' + ((m.takerBuyRatio || 0) >= 1.15 ? 'sem-great' : 'text-white') + '">' + escHtml(takerTxt) + '</strong></div>' +
            '<div class="flex justify-between"><span class="text-[#8a8a95]">RSI 5m (Calc / eAs):</span><strong class="text-white">' + escHtml(rsiTxt) + '</strong></div>' +
            '<div class="flex justify-between"><span class="text-[#8a8a95]">F4 Rompido / Inval.:</span><span><strong class="sem-great">$' + fmtPrice(ev.levels.f4Breakout) + '</strong> / <strong class="sem-warn">$' + fmtPrice(ev.levels.f4Invalidation) + '</strong></span></div>' +
            '<div class="pt-1 border-t border-[#232329] text-[#8a8a95]">' +
              '<div class="text-[9px] uppercase font-bold text-[#6b6b76]">eAssets ao vivo (5m / 15m / 4h)</div>' +
              '<div>EXP: <strong class="text-white">' + fmtSigned(m.exp5, 1) + ' / ' + fmtSigned(m.exp15, 1) + ' / ' + fmtSigned(m.exp4h, 1) + '</strong></div>' +
              '<div>EXP BTC: <strong class="' + (m.expBtc5 > 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(m.expBtc5, 1) + ' / ' + fmtSigned(m.expBtc15, 1) + ' / ' + fmtSigned(m.expBtc4h, 1) + '</strong></div>' +
            '</div>' +
          '</div>' +
          '<div class="flex items-center gap-1.5 pt-0.5">' +
            '<button id="eq-f1f6-plot-btn" type="button" class="eq-f1f6-btn flex-1 text-center' + (chartState.linesActive ? ' is-active' : '') + '">🎯 Níveis F4 / 24v</button>' +
            '<button id="eq-f1f6-order-btn" type="button" class="eq-f1f6-btn flex-1 text-center">🚀 Ordem F4 Bot</button>' +
            '<button id="eq-f1f6-refresh-btn" type="button" class="eq-f1f6-btn">↻</button>' +
          '</div>' +
        '</div>'
      ));

    var colBtn = document.getElementById('eq-f1f6-collapse-btn');
    if (colBtn) colBtn.onclick = function () { chartState.collapsed = !chartState.collapsed; renderChartSidebarCard(); };
    var plotBtn = document.getElementById('eq-f1f6-plot-btn');
    if (plotBtn) plotBtn.onclick = function () { chartState.linesActive = !chartState.linesActive; applyChartF4Lines(chartState.lastEval); renderChartSidebarCard(); };
    var ordBtn = document.getElementById('eq-f1f6-order-btn');
    if (ordBtn) ordBtn.onclick = function () { sendF4OrderToPaperBot(chartState.lastEval); };
    var refBtn = document.getElementById('eq-f1f6-refresh-btn');
    if (refBtn) refBtn.onclick = function () { refreshChartPhases(true); };
  }

  async function refreshChartPhases(forceFetch) {
    if (typeof document === 'undefined' || !document.getElementById('side-panel-ai')) return;
    if (chartState.busy && !forceFetch) return;
    chartState.busy = true;
    try {
      var info = detectChartSymbolAndTf();
      if (chartState.symbol && chartState.symbol !== info.symbol) clearChartF4Lines();
      chartState.symbol = info.symbol;
      renderChartSidebarCard();

      var localMap = {};
      var st = (capturedChartDeps && capturedChartDeps.STATE) || root.STATE;
      if (st && Array.isArray(st.candles) && st.candles.length >= 20 && info.tf) localMap[info.tf] = st.candles;
      var ev = await fetchAndEvaluateSymbol(info.symbol, null, forceFetch ? {} : localMap);
      chartState.lastEval = ev;
      if (chartState.linesActive) applyChartF4Lines(ev);
      renderChartSidebarCard();
    } catch (_) {
    } finally { chartState.busy = false; }
  }

  /* =========================================================================
   * 5. MATRIZ DE CONDIÇÕES F1-F6 NO TERMINAL (index.html — DESKTOP & iPHONE)
   * ========================================================================= */
  var terminalState = { open: false, filter: 'ALL', search: '', auditing: false, auditedCount: 0, rows: [] };

  function buildTerminalRowsFromSnapshot() {
    var coinsMap = getLiveEassetsMap();
    var syms = Object.keys(coinsMap).filter(function (s) { return s.endsWith('USDT') && coinsMap[s] && typeof coinsMap[s] === 'object'; });
    var list = syms.map(function (sym) {
      var hit = evalCache.get(sym);
      return (hit && hit.hasKlines5m && (Date.now() - hit.ts) < 45000) ? hit : evaluateCoinPhases({ symbol: sym, coinEas: coinsMap[sym] });
    });
    list.sort(function (a, b) { return b.highestPhase !== a.highestPhase ? (b.highestPhase - a.highestPhase) : (b.score - a.score); });
    terminalState.rows = list;
    return list;
  }

  async function auditTopCoinsWithKlines(limitCount) {
    if (terminalState.auditing) return;
    var rows = terminalState.rows.length ? terminalState.rows : buildTerminalRowsFromSnapshot();
    var targets = rows.slice(0, Math.min(limitCount || 20, rows.length));
    if (!targets.length) { showMiniToast('Sincronize a ☁️ Nuvem ou cole o JSON primeiro!'); return; }

    terminalState.auditing = true; terminalState.auditedCount = 0; renderTerminalPanel();
    for (var i = 0; i < targets.length; i += 3) {
      var slice = targets.slice(i, i + 3);
      await Promise.all(slice.map(function (it) { return fetchAndEvaluateSymbol(it.symbol).catch(function () { return null; }); }));
      terminalState.auditedCount = Math.min(targets.length, i + slice.length);
      buildTerminalRowsFromSnapshot(); renderTerminalPanel();
    }
    terminalState.auditing = false; buildTerminalRowsFromSnapshot(); renderTerminalPanel();
    showMiniToast('Auditoria MTF F1–F6 concluída em ' + targets.length + ' moedas!');
  }

  function renderTerminalPanel() {
    if (typeof document === 'undefined') return;
    var panel = document.getElementById('eq-terminal-f1f6-section');
    if (!panel) return;
    var tBtn = document.getElementById('eq-btn-toggle-f1f6-matrix');
    if (tBtn) tBtn.classList.toggle('is-active', terminalState.open);
    if (!terminalState.open) { panel.style.display = 'none'; return; }
    panel.style.display = 'block';

    var allRows = terminalState.rows.length ? terminalState.rows : buildTerminalRowsFromSnapshot();
    var filtered = allRows.filter(function (r) {
      if (terminalState.search && r.symbol.indexOf(terminalState.search) === -1) return false;
      if (terminalState.filter === 'F3_PLUS') return r.phases.F3 || r.phases.F4 || r.phases.F5;
      if (terminalState.filter === 'F4_ONLY') return r.phases.F4 || r.phases.F5 || r.phases.F6;
      if (terminalState.filter === 'MED20') return r.metrics.tradesMedianRatio > 1.0 && r.metrics.exp5 > 0;
      if (terminalState.filter === 'EXPBTC') return r.metrics.expBtc5 > 0 && r.metrics.exp5 > 0;
      return true;
    }).slice(0, 40);

    var cntF4 = allRows.filter(function (r) { return r.phases.F4 || r.phases.F5; }).length;
    var cntF3 = allRows.filter(function (r) { return r.phases.F3; }).length;
    var cntMed = allRows.filter(function (r) { return r.metrics.tradesMedianRatio > 1 && r.metrics.exp5 > 0; }).length;

    var trHtml = filtered.map(function (r) {
      var m = r.metrics;
      var rsiCol = (m.rsi5Calc !== null ? m.rsi5Calc.toFixed(1) : (m.rsi5Eas !== null ? m.rsi5Eas.toFixed(1) : '--')) +
        (m.rsi5Calc !== null && m.rsi5Eas !== null ? (' <span class="text-[#6b6b76]">calc ' + m.rsi5Eas.toFixed(1) + '</span>') : '');
      var expCol = '<span class="' + (m.exp5 > 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(m.exp5, 2) + '</span> / <span class="' + (m.expBtc5 > 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(m.expBtc5, 2) + '</span>';
      var flwCol = (m.tradesMedianRatio ? m.tradesMedianRatio.toFixed(2) + 'x' : '--') +
        (m.takerBuyRatio !== null ? (' · Tk <strong class="' + (m.takerBuyRatio >= 1.15 ? 'sem-great' : 'text-white') + '">' + m.takerBuyRatio.toFixed(2) + '</strong>') : '');
      return '<tr class="cursor-pointer" data-open-chart="' + escHtml(r.symbol) + '">' +
        '<td class="eq-f1f6-mono whitespace-nowrap"><strong class="text-white text-xs">' + escHtml(r.shortSymbol) + '</strong> <span class="px-1.5 py-0.5 rounded text-[9px] bg-[#141418] border border-[#232329] text-[#8a8a95]">PERP</span></td>' +
        '<td><div class="flex flex-wrap gap-1">' + renderChecklistPillsHtml(r.conditions6) + '</div></td>' +
        '<td class="whitespace-nowrap"><div class="inline-flex items-center gap-1">' + renderPhaseBadgesHtml(r.phases) + '</div></td>' +
        '<td class="eq-f1f6-mono text-xs text-white whitespace-nowrap">$' + fmtPrice(r.price) + '</td>' +
        '<td class="eq-f1f6-mono text-xs whitespace-nowrap ' + (r.chg1h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(r.chg1h, 2, '%') + '</td>' +
        '<td class="eq-f1f6-mono text-xs text-white whitespace-nowrap">' + rsiCol + '</td>' +
        '<td class="eq-f1f6-mono text-xs whitespace-nowrap">' + expCol + '</td>' +
        '<td class="eq-f1f6-mono text-[11px] text-[#d4d4d8] whitespace-nowrap">' + flwCol + '</td>' +
      '</tr>';
    }).join('');

    var mobHtml = filtered.slice(0, 25).map(function (r) {
      var m = r.metrics;
      return '<div class="bg-[#050506] border border-[#232329] rounded-xl p-3 space-y-2" data-open-chart="' + escHtml(r.symbol) + '">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<div class="flex items-center gap-2"><strong class="eq-f1f6-mono text-sm text-white">' + escHtml(r.shortSymbol) + '</strong><span class="eq-f1f6-mono text-xs text-[#d4d4d8]">$' + fmtPrice(r.price) + '</span><span class="eq-f1f6-mono text-[11px] ' + (r.chg1h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(r.chg1h, 2, '%') + '</span></div>' +
          '<div class="flex items-center gap-1">' + renderPhaseBadgesHtml(r.phases) + '</div>' +
        '</div>' +
        '<div class="flex flex-wrap gap-1">' + renderChecklistPillsHtml(r.conditions6) + '</div>' +
        '<div class="eq-f1f6-mono flex items-center justify-between text-[10.5px] text-[#8a8a95] pt-1 border-t border-[#232329]">' +
          '<span>RSI 5m: <strong class="text-white">' + m.rsi5Eff.toFixed(1) + '</strong>' + (m.rsi5Eas !== null && m.rsi5Calc !== null ? (' (eAs ' + m.rsi5Eas.toFixed(1) + ')') : '') + '</span>' +
          '<span>Med20: <strong class="' + (m.tradesMedianRatio > 1 ? 'sem-great' : 'text-white') + '">' + m.tradesMedianRatio.toFixed(2) + 'x</strong>' + (m.takerBuyRatio !== null ? (' · Tk <strong class="' + (m.takerBuyRatio >= 1.15 ? 'sem-great' : 'text-white') + '">' + m.takerBuyRatio.toFixed(2) + '</strong>') : '') + '</span>' +
          '<span>EXP BTC: <strong class="' + (m.expBtc5 > 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(m.expBtc5, 1) + '</strong></span>' +
        '</div>' +
      '</div>';
    }).join('');

    panel.innerHTML =
      '<div class="eq-f1f6-card p-3.5 sm:p-4 space-y-3 my-3">' +
        '<div class="flex flex-wrap items-center justify-between gap-2">' +
          '<div>' +
            '<h3 class="text-sm font-extrabold text-white">📊 Matriz de Condições &amp; Escada F1 ➔ F6 (Mediana 20 + Taker ≥ 1,15)</h3>' +
            '<p class="eq-f1f6-mono text-[11px] text-[#8a8a95]">' + allRows.length + ' ativos · <strong class="sem-great">' + cntF4 + ' em F4/F5</strong> · <strong class="sem-warn">' + cntF3 + ' em F3</strong> · Toque p/ abrir no Gráfico 5m</p>' +
          '</div>' +
          '<div class="flex items-center gap-1.5">' +
            '<button id="eq-f1f6-audit-top20" type="button" class="eq-f1f6-btn' + (terminalState.auditing ? ' is-active' : '') + '">' + (terminalState.auditing ? ('⏳ Auditando ' + terminalState.auditedCount + '/20...') : '⚡ Auditar Klines + Taker (Top 20)') + '</button>' +
            '<button id="eq-f1f6-close-panel" type="button" class="eq-f1f6-btn">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">' +
          '<div class="flex items-center gap-1.5 overflow-x-auto pb-1">' +
            '<button type="button" data-f1f6-flt="ALL" class="eq-f1f6-btn ' + (terminalState.filter === 'ALL' ? 'is-active' : '') + '">Todas (' + allRows.length + ')</button>' +
            '<button type="button" data-f1f6-flt="F3_PLUS" class="eq-f1f6-btn ' + (terminalState.filter === 'F3_PLUS' ? 'is-active' : '') + '">🔥 Ignição F3+ (' + (cntF3 + cntF4) + ')</button>' +
            '<button type="button" data-f1f6-flt="F4_ONLY" class="eq-f1f6-btn ' + (terminalState.filter === 'F4_ONLY' ? 'is-active' : '') + '">🚀 Rompimento F4 (' + cntF4 + ')</button>' +
            '<button type="button" data-f1f6-flt="MED20" class="eq-f1f6-btn ' + (terminalState.filter === 'MED20' ? 'is-active' : '') + '">⚡ Trades &gt; Mediana 20 (' + cntMed + ')</button>' +
            '<button type="button" data-f1f6-flt="EXPBTC" class="eq-f1f6-btn ' + (terminalState.filter === 'EXPBTC' ? 'is-active' : '') + '">💪 EXP BTC &gt; 0</button>' +
          '</div>' +
          '<input id="eq-f1f6-search" type="text" value="' + escHtml(terminalState.search) + '" placeholder="Filtrar moeda (ex: SOL, RIVER)..." style="font-size:16px;" class="bg-[#050506] border border-[#232329] rounded-xl px-3 py-1.5 text-white uppercase outline-none sm:w-56" />' +
        '</div>' +
        (filtered.length === 0
          ? '<div class="text-center py-6 text-xs text-[#8a8a95] bg-[#050506] rounded-xl border border-[#232329]">Nenhuma moeda neste filtro agora. Sincronize a ☁️ Nuvem ou toque em Todas.</div>'
          : ('<div class="lg:hidden space-y-2">' + mobHtml + '</div><div class="hidden lg:block overflow-x-auto"><table class="w-full border-collapse eq-f1f6-table"><thead><tr><th>Moeda</th><th>Condições (5m)</th><th>Fases</th><th>Preço</th><th>1H</th><th>RSI 5m / eAssets</th><th>EXP / EXP BTC</th><th>Med20 / Taker</th></tr></thead><tbody>' + trHtml + '</tbody></table></div>')) +
      '</div>';

    var bAud = document.getElementById('eq-f1f6-audit-top20');
    if (bAud) bAud.onclick = function () { auditTopCoinsWithKlines(20); };
    var bCls = document.getElementById('eq-f1f6-close-panel');
    if (bCls) bCls.onclick = function () { terminalState.open = false; renderTerminalPanel(); };
    var sInp = document.getElementById('eq-f1f6-search');
    if (sInp) {
      sInp.oninput = function (e) {
        terminalState.search = String(e.target.value || '').trim().toUpperCase();
        renderTerminalPanel();
        var el = document.getElementById('eq-f1f6-search');
        if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {} }
      };
    }
    Array.prototype.forEach.call(panel.querySelectorAll('[data-f1f6-flt]'), function (btn) {
      btn.onclick = function (ev) { terminalState.filter = ev.currentTarget.getAttribute('data-f1f6-flt') || 'ALL'; renderTerminalPanel(); };
    });
    Array.prototype.forEach.call(panel.querySelectorAll('[data-open-chart]'), function (row) {
      row.onclick = function (ev) {
        var s = ev.currentTarget.getAttribute('data-open-chart');
        if (s && root.location) root.location.href = './chart.html?symbol=' + encodeURIComponent(s) + '&tf=5m';
      };
    });
  }

  function mountTerminalIntegration() {
    if (typeof document === 'undefined') return;
    var path = '';
    try { path = String((root.location && root.location.pathname) || '').toLowerCase(); } catch (_) {}
    if (path.indexOf('chart') !== -1 || document.getElementById('side-panel-ai')) return;
    var mainEl = document.querySelector('main') || document.getElementById('app-main');
    if (!mainEl) return;
    injectStyles();

    if (!document.getElementById('eq-terminal-f1f6-section')) {
      var sec = document.createElement('section');
      sec.id = 'eq-terminal-f1f6-section';
      sec.style.display = 'none';
      mainEl.insertBefore(sec, mainEl.firstChild);
    }
    if (!document.getElementById('eq-btn-toggle-f1f6-matrix')) {
      var btn = document.createElement('button');
      btn.id = 'eq-btn-toggle-f1f6-matrix';
      btn.type = 'button';
      btn.className = 'eq-f1f6-btn shrink-0';
      btn.innerHTML = '📊 Fases F1–F6';
      btn.onclick = function () {
        terminalState.open = !terminalState.open;
        if (terminalState.open) buildTerminalRowsFromSnapshot();
        renderTerminalPanel();
      };
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions');
      var cloudBtn = document.getElementById('btn-cloud-sync');
      if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
      else if (cloudBtn && cloudBtn.parentElement) cloudBtn.insertAdjacentElement('afterend', btn);
      else mainEl.insertBefore(btn, mainEl.firstChild);
    }
  }

  function hookBacktestEngineSafely() {
    try {
      var eng = root && root.EncryptosBacktestEngine;
      if (!eng || eng.__eqPhasesF1F6Hooked || typeof eng.evaluateLiveStatus !== 'function') return;
      var orig = eng.evaluateLiveStatus.bind(eng);
      eng.evaluateLiveStatus = function (stratResult, features, ctx) {
        var live = orig(stratResult, features, ctx);
        try {
          if (live && Array.isArray(features) && features.length >= 10) {
            var sym = normSym((ctx && ctx.symbol) || (features[0] && features[0].symbol) || 'BTCUSDT');
            var tf = String((ctx && ctx.tf) || '5m').toLowerCase();
            var synth = features.map(function (f) {
              var v = (f.volRatio || 1) * 1000;
              return { time: f.time, open: f.open, high: f.high, low: f.low, close: f.close, volume: v, trades: (f.tpsNow || 1) * 300, takerBuyVol: ((f.takerBuyPct || 50) / 100) * v };
            });
            live.phasesF1F6 = evaluateCoinPhases({
              symbol: sym, coinEas: (ctx && ctx.eassetsSnapshot) || getLiveCoinEas(sym),
              candles5m: tf === '5m' ? synth : null, candles15m: tf === '15m' ? synth : null,
              candles1h: tf === '1h' ? synth : null, candles4h: tf === '4h' ? synth : null
            });
          }
        } catch (_) {}
        return live;
      };
      eng.__eqPhasesF1F6Hooked = true;
    } catch (_) {}
  }

  function bootDomIntegrations() {
    if (typeof document === 'undefined') return;
    hookEncryptosPartsSafely();
    hookBacktestEngineSafely();
    mountTerminalIntegration();
    if (document.getElementById('side-panel-ai')) refreshChartPhases(false);

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq:main-candles-updated', function () { setTimeout(function () { refreshChartPhases(false); }, 180); });
      root.addEventListener('eq:chart-context-updated', function () { setTimeout(function () { refreshChartPhases(false); }, 180); });
      root.addEventListener('eq94:eassets-data', function () {
        if (terminalState.open) { buildTerminalRowsFromSnapshot(); renderTerminalPanel(); }
        if (document.getElementById('side-panel-ai')) refreshChartPhases(false);
      });
    }
    setTimeout(function () { hookEncryptosPartsSafely(); hookBacktestEngineSafely(); mountTerminalIntegration(); }, 650);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootDomIntegrations);
    else bootDomIntegrations();
  }

  return {
    VERSION: VERSION,
    ROUNDTRIP_COST: ROUNDTRIP_COST,
    calcMedian: calcMedian,
    analyzeTfCandles: analyzeTfCandles,
    evaluateCoinPhases: evaluateCoinPhases,
    normalizePhase, evidenceBarFromBinance, evidenceTradesFromBinance, evaluateClosedPhaseEvidence, compareSetupPhase,
    fetchCandlesSafe: fetchCandlesSafe,
    fetchAndEvaluateSymbol: fetchAndEvaluateSymbol,
    refreshChartPhases: refreshChartPhases,
    openTerminalMatrix: function () { terminalState.open = true; buildTerminalRowsFromSnapshot(); renderTerminalPanel(); }
  };
});
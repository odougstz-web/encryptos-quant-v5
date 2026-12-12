/**
 * ENCRYPTOS QUANT v5 — MÓDULO 2/5: LTA/LTB AUTOMÁTICAS (PIVÔS 3 VELAS), EMAs 29/46/99,
 * FERRAMENTAS INTERATIVAS (MOVER / LINHA / RÉGUA) & FORÇA DE ALINHAMENTO MULTI-TIMEFRAME
 * Arquivo Oficial: js/market/trendlines-ltb.js
 * Global / Node:   window.EncryptosTrendlinesLtb (v1.0.0)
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

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-trendlines-ltb-style-v1';
  var LS_PREFS_KEY = 'eq5_ltb_prefs_v1';
  var LS_LINES_KEY = 'eq5_custom_trendlines_v1';
  var KLINE_TTL_MS = 30000;

  var TF_SECONDS = {
    '1m': 60, '3m': 180, '5m': 300, '15m': 900,
    '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400
  };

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

  function getLiveCoinEas(symbol) {
    var sym = normSym(symbol);
    try {
      var d = root.EncryptosCloudSync && root.EncryptosCloudSync.getCoinSnapshot && root.EncryptosCloudSync.getCoinSnapshot(sym);
      if (d && typeof d === 'object') return d;
    } catch (_) {}
    return getLiveEassetsMap()[sym] || null;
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
    var now = nowSec || Math.floor(Date.now() / 1000);
    return (now - tBar) >= tfSec * 0.96 || (now - tBar) < 0 ? lastIdx : (lastIdx - 1);
  }

  /**
   * Detecta pivôs causais sem olhar velas não-fechadas:
   * - Gráfico ao vivo (default): pivôs de 3 velas (left=1, right=1 confirmado);
   * - Backtest / ML (strictBacktest=true): fractal de 5 velas (left=2, right=2 confirmados).
   */
  function detectCausalPivots(candles, tf, opts) {
    var cfg = opts || {};
    var wing = cfg.strictBacktest ? 2 : 1;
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

  function computeAutoTrendlines(candles, tf, opts) {
    var cfg = opts || {};
    var normInterval = normTf(tf);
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
          if (spanBars < 3) continue;
          if (isLtb && p2.price >= p1.price * 0.9992) continue;
          if (!isLtb && p2.price <= p1.price * 1.0008) continue;

          var slopePerBar = (p2.price - p1.price) / spanBars;
          var refAtr = Math.max(atrArr[p2.idx] || 0, p2.price * 0.0025);
          if (Math.abs(slopePerBar) > refAtr * 1.45) continue;

          var violatedBetween = false;
          var touches = 0;
          var broken = false, breakIdx = -1, breakTime = 0, breakClose = 0, breakLinePrice = 0;

          for (var k = p1.idx; k <= closedIdx; k++) {
            var bar = candles[k];
            var lPx = p1.price + slopePerBar * (k - p1.idx);
            if (lPx <= 0) { violatedBetween = true; break; }
            var atrK = Math.max(atrArr[k] || refAtr, bar.close * 0.002);
            var bodyBreakTol = atrK * 0.16;
            var touchTol = Math.max(atrK * 0.28, lPx * 0.0018);

            if (k <= p2.idx) {
              if (isLtb && bar.close > lPx + bodyBreakTol) { violatedBetween = true; break; }
              if (!isLtb && bar.close < lPx - bodyBreakTol) { violatedBetween = true; break; }
              if (isLtb && Math.abs(bar.high - lPx) <= touchTol) touches++;
              if (!isLtb && Math.abs(bar.low - lPx) <= touchTol) touches++;
            } else if (!broken) {
              if (isLtb) {
                if (Math.abs(bar.high - lPx) <= touchTol && bar.close <= lPx * 1.0004) touches++;
                if (bar.close > lPx * 1.0003 && (bar.close > bar.open || bar.close > lPx + bodyBreakTol)) {
                  broken = true;
                  breakIdx = k;
                  breakTime = bar.time > 1e11 ? Math.floor(bar.time / 1000) : bar.time;
                  breakClose = bar.close;
                  breakLinePrice = lPx;
                }
              } else {
                if (Math.abs(bar.low - lPx) <= touchTol && bar.close >= lPx * 0.9996) touches++;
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
            if (distAtr <= 8.5) {
              var aScore = touches * 24 + Math.min(35, spanBars * 0.85) - distAtr * 4.2;
              if (aScore > bestActiveScore) {
                bestActiveScore = aScore;
                bestActive = cand;
              }
            }
          }
        }
      }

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
   * 5. CAPTURA TRANSPARENTE DE __eqDeps NO chart.html (SEM TOCAR EM LIBS CDN)
   * ========================================================================= */
  function wrapPartFactory(fn) {
    if (typeof fn !== 'function' || fn.__eqLtbWrapped) return fn;
    var wrapped = function (deps) {
      if (deps && deps.STATE) {
        capturedDeps = deps;
        setTimeout(function () { attachToLiveChartIfReady(); }, 120);
      }
      return fn.apply(this, arguments);
    };
    wrapped.__eqLtbWrapped = true;
    return wrapped;
  }

  function installEncryptosPartsInterceptor() {
    if (!root) return;
    try {
      var existing = root.EncryptosParts || {};
      Object.keys(existing).forEach(function (k) {
        existing[k] = wrapPartFactory(existing[k]);
      });
      if (typeof Proxy === 'function' && !existing.__isLtbProxy) {
        root.EncryptosParts = new Proxy(existing, {
          get: function (target, prop) {
            if (prop === '__isLtbProxy') return true;
            return target[prop];
          },
          set: function (target, prop, value) {
            target[prop] = wrapPartFactory(value);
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
    showEmas294699: true,
    showAutoLines: true,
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

    ema29Series: null,
    ema46Series: null,
    ema99Series: null,
    resSupPriceLines: [],

    autoPackCurrent: null,
    autoPack1h: null,
    autoPack4h: null,
    mtfAlign: null,

    hiddenAutoIds: {},
    customLines: {},
    drawingDraft: null,
    rulerState: null,
    draggingHandle: null,

    rafPending: false,
    lastCandleHash: ''
  };

  function loadUiPrefs() {
    var p = safeLsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {
      if (typeof p.showEmas294699 === 'boolean') ui.showEmas294699 = p.showEmas294699;
      if (typeof p.showAutoLines === 'boolean') ui.showAutoLines = p.showAutoLines;
      if (typeof p.showResSup24 === 'boolean') ui.showResSup24 = p.showResSup24;
      if (typeof p.showAll5MtfBars === 'boolean') ui.showAll5MtfBars = p.showAll5MtfBars;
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
    return (capturedDeps && capturedDeps.STATE) || (root && root.STATE) || null;
  }

  function getActiveCandles() {
    var st = getChartStateObj();
    return (st && Array.isArray(st.candles)) ? st.candles : [];
  }

  function findChartDomHost() {
    if (typeof document === 'undefined') return null;
    var st = getChartStateObj();
    if (capturedDeps && capturedDeps.DOM && capturedDeps.DOM.chartContainer) {
      return capturedDeps.DOM.chartContainer;
    }
    var tvEl = document.querySelector('.tv-lightweight-charts');
    if (tvEl && tvEl.parentElement) return tvEl.parentElement;
    return document.getElementById('main-chart') || document.getElementById('chart-container') || (st && st.chartContainer) || null;
  }

  function timeToX(timeSec) {
    var candles = getActiveCandles();
    if (!ui.chart || !candles.length) return null;
    var ts = ui.chart.timeScale();
    if (!ts) return null;

    try {
      var direct = ts.timeToCoordinate(timeSec);
      if (direct !== null && direct !== undefined && Number.isFinite(Number(direct))) return Number(direct);
    } catch (_) {}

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

  function scheduleOverlayRedraw() {
    if (ui.rafPending) return;
    ui.rafPending = true;
    var raf = (root && root.requestAnimationFrame) ? root.requestAnimationFrame : function (cb) { return setTimeout(cb,
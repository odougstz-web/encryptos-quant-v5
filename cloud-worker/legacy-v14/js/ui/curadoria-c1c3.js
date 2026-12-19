/**
 * ENCRYPTOS QUANT v5 — MÓDULO 5/5: CURADORIA C1 / C2 / C3 + FILA "PRECISA DO SEU GO" +
 * IDADE DO CONTRATO BINANCE + FILME 9 FOTOS + PLANO ESCRITO NA EMA 46 DO 4H
 * Arquivo Oficial: js/ui/curadoria-c1c3.js
 * Global / Node:   window.EncryptosCuradoriaC1C3 (v1.0.0)
 *
 * Responsabilidades (Zero-Build • UMD/IIFE • Safari iOS & Node.js 20 VM):
 *  1. Listas C1 (Universo Descoberta), C2 (Núcleo OI $2M–$15M / Curados) e C3 (Aprovadas por você);
 *  2. Fila Superior "Precisa do seu GO": detecta injeção rápida de OI (>= +10%) ou formação de novo
 *     fundo mais alto no 4h para incluir na C3 ou reescrever o plano com 1 toque;
 *  3. Idade real do contrato via fapi.binance.com/fapi/v1/exchangeInfo (onboardDate, cache 24h)
 *     com filtros rápidos (< 90 dias, < 6 meses, < 1 ano);
 *  4. "Filme · 9 Fotos": grava até 9 snapshots cronológicos por moeda (localStorage seguro + fallback
 *     instantâneo pelas séries do eAssets) exibindo evolução de RSI, EMA, EXP BTC, robôs/s e OI;
 *  5. Matriz "Tendência por Intervalo" (15m / 30m / 1h / 4h / 1D / 1W) + Plano Escrito Determinístico
 *     baseado na EMA 46 do 4h, último fundo estrutural confirmado (2 velas à direita) e risco pós-0,15%.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosCuradoriaC1C3 = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-curadoria-c1c3-style-v1';

  var LS_PREFS_KEY = 'eq5_curadoria_prefs_v1';
  var LS_C3_KEY = 'eq5_curadoria_c3_list_v1';
  var LS_DISMISSED_GO_KEY = 'eq5_curadoria_go_dismissed_v1';
  var LS_ONBOARD_KEY = 'eq5_binance_onboard_dates_v1';
  var LS_FILM9_KEY = 'eq5_curadoria_film9_v1';
  var ONBOARD_TTL_MS = 24 * 60 * 60 * 1000;
  var KLINE4H_TTL_MS = 60 * 1000;

  var kline4hCache = new Map();
  var plan4hCache = new Map();

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS & STORAGE SEGURO (iOS SAFARI)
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

  function fmtUsdCompact(v) {
    var n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n.toFixed(0);
  }

  function fmtDateShort(tsMs) {
    if (!tsMs || !Number.isFinite(Number(tsMs))) return '--/-- --:--';
    var d = new Date(Number(tsMs));
    var pad = function (x) { return String(x).padStart(2, '0'); };
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function fmtAgeFromOnboard(onboardMs) {
    if (!onboardMs || !Number.isFinite(Number(onboardMs))) return { label: 'idade --', days: null };
    var days = Math.max(1, Math.floor((Date.now() - Number(onboardMs)) / 86400000));
    if (days >= 365) {
      return { label: 'lançado há ' + (days / 365).toFixed(1).replace('.', ',') + ' anos', days: days };
    }
    if (days >= 30) {
      return { label: 'lançado há ' + Math.round(days / 30) + ' meses', days: days };
    }
    return { label: 'lançado há ' + days + ' dias', days: days };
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

  function calcEmaSeries(arr, period) {
    var n = Array.isArray(arr) ? arr.length : 0;
    var out = new Array(n).fill(0);
    if (!n) return out;
    var k = 2 / (period + 1);
    var prev = Number(arr[0]) || 0;
    out[0] = prev;
    for (var i = 1; i < n; i++) {
      var v = Number(arr[i]);
      prev = Number.isFinite(v) ? (v * k + prev * (1 - k)) : prev;
      out[i] = prev;
    }
    return out;
  }

  function readEasSeries(coinObj, key) {
    if (!coinObj || typeof coinObj !== 'object') return [];
    var raw = coinObj[key];
    if (Array.isArray(raw)) {
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var it = raw[i];
        var v = Array.isArray(it) ? num(it[it.length - 1], null) : num(it, null);
        if (v !== null) out.push(v);
      }
      return out;
    }
    var sc = num(raw, null);
    return sc !== null ? [sc] : [];
  }

  function readEasLast(coinObj, key, fb) {
    var s = readEasSeries(coinObj, key);
    if (s.length) return s[s.length - 1];
    return fb === undefined ? null : fb;
  }

  function getCloudBatchRaw() {
    if (root && root.__ENCRYPTOS_CLOUD_LATEST__ && typeof root.__ENCRYPTOS_CLOUD_LATEST__ === 'object') {
      return root.__ENCRYPTOS_CLOUD_LATEST__;
    }
    return safeLsGet('eq_cloud_standardized_latest_v1', null) || {};
  }

  /* =========================================================================
   * 2. FEEDS GRATUITOS: IDADE DO CONTRATO (exchangeInfo) & KLINES 4H (EMA 46)
   * ========================================================================= */
  async function fetchJsonSafe(url, timeoutMs) {
    if (typeof fetch !== 'function') return null;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 5000) : null;
    try {
      var r = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (tm) clearTimeout(tm);
      if (!r || !r.ok) return null;
      return await r.json();
    } catch (_) {
      if (tm) clearTimeout(tm);
      return null;
    }
  }

  async function ensureOnboardDatesLoaded() {
    var cached = safeLsGet(LS_ONBOARD_KEY, null);
    if (cached && cached.ts && (Date.now() - cached.ts) < ONBOARD_TTL_MS && cached.map) {
      state.onboardMap = cached.map;
      return cached.map;
    }
    var info = await fetchJsonSafe('https://fapi.binance.com/fapi/v1/exchangeInfo', 6000);
    if (info && Array.isArray(info.symbols)) {
      var map = {};
      for (var i = 0; i < info.symbols.length; i++) {
        var s = info.symbols[i];
        if (s && s.symbol && Number(s.onboardDate) > 0) {
          map[String(s.symbol).toUpperCase()] = Number(s.onboardDate);
        }
      }
      state.onboardMap = map;
      safeLsSet(LS_ONBOARD_KEY, { ts: Date.now(), map: map });
      return map;
    }
    return state.onboardMap || {};
  }

  async function fetch4hCandlesResilient(symbol) {
    var sym = normSym(symbol);
    var hit = kline4hCache.get(sym);
    if (hit && (Date.now() - hit.ts) < KLINE4H_TTL_MS) return hit.rows;

    var urls = [
      { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + sym + '&interval=4h&limit=190', m: 1 },
      { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + sym + '&interval=4h&limit=190', m: 1 }
    ];
    if (/^1000[A-Z0-9]+USDT$/.test(sym)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + sym.slice(4) + '&interval=4h&limit=190', m: 1000 });
    }

    for (var i = 0; i < urls.length; i++) {
      var arr = await fetchJsonSafe(urls[i].u, 4500);
      if (Array.isArray(arr) && arr.length >= 25) {
        var sc = urls[i].m;
        var rows = arr.map(function (k) {
          return {
            time: Math.floor(Number(k[0]) / 1000),
            open: parseFloat(k[1]) * sc,
            high: parseFloat(k[2]) * sc,
            low: parseFloat(k[3]) * sc,
            close: parseFloat(k[4]) * sc,
            volume: parseFloat(k[7]) || (parseFloat(k[5]) * parseFloat(k[4]))
          };
        });
        kline4hCache.set(sym, { ts: Date.now(), rows: rows });
        return rows;
      }
    }
    return [];
  }

  /**
   * Calcula o Plano Escrito Determinístico na EMA 46 do 4h:
   * - Pivôs de fundo estritamente causais (2 velas confirmadas à direita);
   * - Compara último fundo vs fundo anterior (Fundo Mais Alto = HL);
   * - Calcula EMA 46 do 4h, risco % até o último fundo (+0,15% RT) e distância do fundo de 30 dias.
   */
  function computePlan4hFromCandles(symbol, candles4h) {
    if (!Array.isArray(candles4h) || candles4h.length < 24) return null;
    var closedIdx = candles4h.length - 2; // Última vela 4h fechada (zero look-ahead)
    var curPrice = candles4h[candles4h.length - 1].close;
    var closes = candles4h.map(function (c) { return c.close; });
    var ema29 = calcEmaSeries(closes, 29);
    var ema46 = calcEmaSeries(closes, 46);
    var ema99 = calcEmaSeries(closes, 99);

    var curEma46 = ema46[closedIdx] || ema46[ema46.length - 1];
    var curEma29 = ema29[closedIdx] || ema29[ema29.length - 1];
    var curEma99 = ema99[closedIdx] || ema99[ema99.length - 1];

    // Pivôs de fundo confirmados com 2 velas à direita (zero look-ahead)
    var pivotLows = [];
    for (var p = Math.max(2, closedIdx - 70); p <= closedIdx - 2; p++) {
      var l = candles4h[p].low;
      if (l <= candles4h[p - 1].low && l <= candles4h[p - 2].low && l <= candles4h[p + 1].low && l <= candles4h[p + 2].low) {
        pivotLows.push({ idx: p, time: candles4h[p].time, price: l });
      }
    }

    var lastLow = pivotLows.length ? pivotLows[pivotLows.length - 1] : { time: candles4h[Math.max(0, closedIdx - 5)].time, price: Math.min.apply(null, candles4h.slice(-8).map(function (b) { return b.low; })) };
    var prevLow = pivotLows.length >= 2 ? pivotLows[pivotLows.length - 2] : null;
    var hasHigherLow = Boolean(prevLow && lastLow.price > prevLow.price * 1.001);

    // Fundo de 30 dias (~180 velas de 4h)
    var low30d = Math.min.apply(null, candles4h.map(function (b) { return b.low; }));
    var distLow30dPct = curPrice > 0 ? Number((((curPrice - low30d) / curPrice) * 100).toFixed(1)) : 0;

    // Dias consecutivos com EMA 29 acima da EMA 46 no 4h
    var barsEmaBull = 0;
    for (var k = closedIdx; k >= 0; k--) {
      if (ema29[k] >= ema46[k]) barsEmaBull++;
      else break;
    }
    var emaBullDays = Math.round((barsEmaBull * 4) / 24);

    var stopPx = lastLow.price;
    var entryPx = curEma46;
    var riskFromEma46Pct = entryPx > 0 ? Number((((entryPx - stopPx) / entryPx + ROUNDTRIP_COST) * 100).toFixed(1)) : 0;
    var aboveEma46 = curPrice >= curEma46 * 0.996;
    var distToEma46Pct = curEma46 > 0 ? Number((((curPrice - curEma46) / curEma46) * 100).toFixed(1)) : 0;

    var statusCode = 'WAIT_HL';
    var statusLabel = 'aguardando fundo mais alto no 4h';
    var statusTone = 'sem-neutral';
    var triggerText = '';
    var stopText = '';

    if (!hasHigherLow) {
      statusCode = 'WAIT_HL';
      statusLabel = 'aguardando fundo mais alto no 4h';
      statusTone = 'sem-warn';
      triggerText = 'esperar um novo fundo mais alto confirmado no 4h; quando ele se formar, escrever o gatilho e o stop com os números dele';
      stopText = 'a definir quando a estrutura se formar (último fundo $' + fmtPrice(stopPx) + '; EMA 46 em $' + fmtPrice(curEma46) + ')';
    } else if (!aboveEma46) {
      statusCode = 'BELOW_EMA46';
      statusLabel = 'abaixo da EMA 46 (não é pullback)';
      statusTone = 'sem-bad';
      triggerText = 'pullback até a EMA 46 do 4h ($' + fmtPrice(curEma46) + ') somente após retomar acima';
      stopText = 'fechamento de vela de 4h abaixo do último fundo ($' + fmtPrice(stopPx) + '); risco base ' + Math.max(0.5, riskFromEma46Pct).toFixed(1) + '% pós-0,15%';
    } else if (distToEma46Pct <= 2.2) {
      statusCode = 'IN_ZONE';
      statusLabel = 'NA ZONA DA EMA 46 DO 4H (' + fmtSigned(distToEma46Pct, 1, '%') + ')';
      statusTone = 'sem-great';
      triggerText = 'pullback na EMA 46 do 4h ($' + fmtPrice(curEma46) + ') com fundo mais alto confirmado ($' + fmtPrice(stopPx) + ')';
      stopText = 'fechamento de vela de 4h abaixo do último fundo ($' + fmtPrice(stopPx) + '); risco de ' + Math.max(0.5, riskFromEma46Pct).toFixed(1) + '% a partir da EMA 46 (pós-0,15%)';
    } else {
      statusCode = 'WAIT_PULLBACK';
      statusLabel = 'aguardando o preço chegar à EMA 46 (' + fmtSigned(distToEma46Pct, 1, '%') + ')';
      statusTone = 'sem-good';
      triggerText = 'pullback até a EMA 46 do 4h ($' + fmtPrice(curEma46) + ')';
      stopText = 'fechamento de vela de 4h abaixo do último fundo ($' + fmtPrice(stopPx) + '); risco de ' + Math.max(0.5, riskFromEma46Pct).toFixed(1) + '% a partir da EMA 46 (pós-0,15%)';
    }

    var plan = {
      symbol: normSym(symbol),
      curPrice: curPrice,
      ema29: curEma29,
      ema46: curEma46,
      ema99: curEma99,
      emaBullDays: emaBullDays,
      hasHigherLow: hasHigherLow,
      lastLow: lastLow,
      prevLow: prevLow,
      low30d: low30d,
      distLow30dPct: distLow30dPct,
      entryEma46: entryPx,
      stopPx: stopPx,
      riskPct: Math.max(0.5, riskFromEma46Pct),
      aboveEma46: aboveEma46,
      distToEma46Pct: distToEma46Pct,
      statusCode: statusCode,
      statusLabel: statusLabel,
      statusTone: statusTone,
      triggerText: triggerText,
      stopText: stopText,
      ts: Date.now()
    };
    plan4hCache.set(plan.symbol, plan);
    return plan;
  }

  /* =========================================================================
   * 3. ESTADO, "FILME · 9 FOTOS" E FILA "PRECISA DO SEU GO"
   * ========================================================================= */
  var state = {
    open: true,
    listTab: 'C2', // 'C1' | 'C2' | 'C3'
    layout: 'cards', // 'cards' | 'table'
    ageFilter: 'ALL', // 'ALL' | '90D' | '6M' | '1Y'
    search: '',
    c3Map: {}, // sym -> { addedAt, note, customPlan }
    dismissedGo: {}, // id -> ts
    onboardMap: {},
    film9Map: {}, // sym -> [ { ts, rsi, ema, eb, rob, oi } ] (máx 9 fotos)
    auditing4h: false,
    cards: [],
    goQueue: []
  };

  function loadPrefs() {
    var p = safeLsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {
      if (typeof p.open === 'boolean') state.open = p.open;
      if (p.listTab) state.listTab = p.listTab;
      if (p.layout) state.layout = p.layout;
    }
    var c3 = safeLsGet(LS_C3_KEY, null);
    if (c3 && typeof c3 === 'object') state.c3Map = c3;
    var dis = safeLsGet(LS_DISMISSED_GO_KEY, null);
    if (dis && typeof dis === 'object') state.dismissedGo = dis;
    var f9 = safeLsGet(LS_FILM9_KEY, null);
    if (f9 && typeof f9 === 'object') state.film9Map = f9;
    var ob = safeLsGet(LS_ONBOARD_KEY, null);
    if (ob && ob.map) state.onboardMap = ob.map;
  }

  function savePrefs() {
    safeLsSet(LS_PREFS_KEY, { open: state.open, listTab: state.listTab, layout: state.layout });
  }

  function saveC3() {
    safeLsSet(LS_C3_KEY, state.c3Map);
  }

  function saveFilm9() {
    // Limita a 60 moedas recentes no localStorage para manter leve no iPhone
    var keys = Object.keys(state.film9Map);
    if (keys.length > 60) {
      var trimmed = {};
      keys.slice(-60).forEach(function (k) { trimmed[k] = state.film9Map[k]; });
      state.film9Map = trimmed;
    }
    safeLsSet(LS_FILM9_KEY, state.film9Map);
  }

  function recordFilm9Snapshot(sym, coinObj) {
    if (!coinObj || typeof coinObj !== 'object') return [];
    var now = Date.now();
    var arr = Array.isArray(state.film9Map[sym]) ? state.film9Map[sym] : [];
    var lastTs = arr.length ? Number(arr[arr.length - 1].ts || 0) : 0;

    // Grava nova foto a cada >= 4 minutos (ou se estiver vazio, semeia a partir das séries 8-pontos do eAssets!)
    if (!arr.length) {
      var sRsi = readEasSeries(coinObj, 'rsi:5m');
      var sEma = readEasSeries(coinObj, 'ema_trend:1m');
      var sEb = readEasSeries(coinObj, 'exp_btc:5m');
      var sRob = readEasSeries(coinObj, 'trades_second:5m');
      var sOi = readEasSeries(coinObj, 'oi:5m');
      var len = Math.min(9, Math.max(sRsi.length, sEb.length, sOi.length, 1));
      var pick = function (ser, idx, fb) {
        if (!ser.length) return fb;
        var pos = Math.max(0, ser.length - len + idx);
        return ser[Math.min(ser.length - 1, pos)];
      };
      for (var i = 0; i < len; i++) {
        arr.push({
          ts: now - (len - 1 - i) * 300000,
          rsi: Number((pick(sRsi, i, 50) || 50).toFixed(1)),
          ema: Math.round(pick(sEma, i, 0) || 0),
          eb: Number((pick(sEb, i, 0) || 0).toFixed(1)),
          rob: Math.round(pick(sRob, i, 0) || 0),
          oi: Number((pick(sOi, i, 0) || 0))
        });
      }
      state.film9Map[sym] = arr.slice(-9);
    } else if (now - lastTs >= 240000) {
      arr.push({
        ts: now,
        rsi: Number((readEasLast(coinObj, 'rsi:5m', 50) || 50).toFixed(1)),
        ema: Math.round(readEasLast(coinObj, 'ema_trend:1m', 0) || 0),
        eb: Number((readEasLast(coinObj, 'exp_btc:5m', 0) || 0).toFixed(1)),
        rob: Math.round(readEasLast(coinObj, 'trades_second:1m', 0) || 0),
        oi: Number((readEasLast(coinObj, 'oi:5m', 0) || 0))
      });
      if (arr.length > 9) arr = arr.slice(-9);
      state.film9Map[sym] = arr;
    }
    return state.film9Map[sym];
  }

  function buildCuradoriaData() {
    var batch = getCloudBatchRaw();
    var coins = (batch && (batch.coins || batch.data)) || {};
    var syms = Object.keys(coins).filter(function (s) {
      return s.endsWith('USDT') && s !== 'BTCUSDT' && coins[s] && typeof coins[s] === 'object';
    });

    // Inclui também moedas da C3 mesmo que tenham saído momentaneamente do Top 50
    Object.keys(state.c3Map).forEach(function (s) {
      if (syms.indexOf(s) === -1) syms.push(s);
    });

    var cards = [];
    var goQueue = [];
    var now = Date.now();

    for (var i = 0; i < syms.length; i++) {
      var sym = syms[i];
      var c = coins[sym] || {};
      var price = readEasLast(c, 'price', 0);
      if (!price && plan4hCache.has(sym)) price = plan4hCache.get(sym).curPrice;
      if (!price) continue;

      var oiUsd = readEasLast(c, 'oi:5m', 0) || 0;
      var oiTr5 = readEasLast(c, 'oi_trend:5m', null);
      var oiTr4h = readEasLast(c, 'oi_trend:4h', 0) || 0;
      var lsr5 = readEasLast(c, 'lsr:5m', null);
      var lsrTr4h = readEasLast(c, 'lsr_trend:4h', 0) || 0;
      var rob1m = Math.round(readEasLast(c, 'trades_second:1m', 0) || 0);
      var trdLvl1d = Math.round(readEasLast(c, 'trades_level:1D', 0) || 0);
      var chg1d = readEasLast(c, 'price_change:1D', 0) || 0;
      var exp4h = readEasLast(c, 'exp:4h', 0) || 0;
      var exp1d = readEasLast(c, 'exp:1D', 0) || 0;
      var eb1d = readEasLast(c, 'exp_btc:1D', 0) || 0;
      var eb1h = readEasLast(c, 'exp_btc:1h', 0) || 0;
      var eb5m = readEasLast(c, 'exp_btc:5m', 0) || 0;

      // Estima vol 24h aproximado se não vier direto
      var trades1d = readEasLast(c, 'trades:1D', 0) || 0;
      var vol24Est = oiUsd > 0 ? oiUsd * 1.45 : (trades1d * price * 4);

      var film9 = recordFilm9Snapshot(sym, c);
      var oiSeries = readEasSeries(c, 'oi:5m');
      var oiJump10mPct = 0;
      if (oiSeries.length >= 3 && oiSeries[oiSeries.length - 3] > 0) {
        oiJump10mPct = Number((((oiSeries[oiSeries.length - 1] - oiSeries[oiSeries.length - 3]) / oiSeries[oiSeries.length - 3]) * 100).toFixed(1));
      }

      var ageInfo = fmtAgeFromOnboard(state.onboardMap[sym]);
      var inC3 = Boolean(state.c3Map[sym]);
      var inC2 = inC3 || (oiUsd >= 1.5e6 && oiUsd <= 35e6) || (oiUsd === 0 && (eb1h > 1 || oiTr4h > 4));
      var plan4h = plan4hCache.get(sym) || null;

      // Matriz Tendência por Intervalo (15m, 30m, 1h, 4h, 1D, 1W)
      var intervals = ['15m', '30m', '1h', '4h', '1D', '1W'].map(function (iv) {
        var expIv = readEasLast(c, 'exp:' + iv, null);
        var emaIv = readEasLast(c, 'ema_trend:' + iv, null);
        var rngIv = readEasLast(c, 'range_level:' + iv, 0) || 0;
        var rsiIv = readEasLast(c, 'rsi:' + iv, null);
        var emaDir = emaIv !== null ? emaIv : (expIv !== null ? (expIv > 1 ? 6 : (expIv < -1 ? -6 : 0)) : 0);
        return { iv: iv, emaDir: Math.round(emaDir), rng: Math.round(rngIv), rsi: rsiIv !== null ? Math.round(rsiIv) : null };
      });

      var card = {
        symbol: sym,
        shortSym: shortSym(sym),
        price: price,
        chg1d: Number(chg1d.toFixed(1)),
        oiUsd: oiUsd,
        oiTr5: oiTr5,
        oiTr4h: Number(oiTr4h.toFixed(1)),
        oiJump10mPct: oiJump10mPct,
        lsr5: lsr5 !== null ? Number(lsr5.toFixed(2)) : null,
        lsrTr4h: Number(lsrTr4h.toFixed(1)),
        rob1m: rob1m,
        trdLvl1d: trdLvl1d,
        vol24Est: vol24Est,
        exp4h: Number(exp4h.toFixed(2)),
        exp1d: Number(exp1d.toFixed(2)),
        eb1d: Number(eb1d.toFixed(2)),
        eb1h: Number(eb1h.toFixed(2)),
        eb5m: Number(eb5m.toFixed(2)),
        ageLabel: ageInfo.label,
        ageDays: ageInfo.days,
        intervals: intervals,
        film9: film9,
        inC1: true,
        inC2: inC2,
        inC3: inC3,
        plan4h: plan4h
      };
      cards.push(card);

      // Fila "Precisa do seu GO":
      // 1) Injeção de >= +8% de OI em 10 min (ou oi_trend:4h >= +25% + robôs ligados) fora da C3
      var goOiId = 'go_oi_' + sym;
      if (!inC3 && !state.dismissedGo[goOiId] && (oiJump10mPct >= 8 || (oiTr4h >= 25 && rob1m >= 20 && eb5m > 0))) {
        goQueue.push({
          id: goOiId,
          type: 'INCLUDE_C3',
          symbol: sym,
          shortSym: card.shortSym,
          badge: 'Incluir na C3',
          reason: oiJump10mPct >= 8
            ? ('injeção de +' + oiJump10mPct + '% de OI em 10 min, robôs ' + rob1m + '/s, LSR 4h ' + fmtSigned(lsrTr4h, 1, '%'))
            : ('OI 4h ' + fmtSigned(oiTr4h, 1, '%') + ' com robôs ' + rob1m + '/s e força vs BTC positiva'),
          price: price,
          stopHint: price * 0.94
        });
      }

      // 2) Moeda na C3 (ou C2) com novo Fundo Mais Alto formado no 4h -> propor reescrever plano na EMA 46
      var goPlanId = 'go_plan_' + sym;
      if (inC3 && plan4h && plan4h.hasHigherLow && plan4h.aboveEma46 && !state.dismissedGo[goPlanId]) {
        goQueue.push({
          id: goPlanId,
          type: 'REWRITE_PLAN',
          symbol: sym,
          shortSym: card.shortSym,
          badge: 'Reescrever plano',
          reason: 'fundo mais alto $' + fmtPrice(plan4h.stopPx) + ' formado; proposta: pullback até a EMA 46 do 4h ($' + fmtPrice(plan4h.ema46) + '), risco ' + plan4h.riskPct.toFixed(1) + '% pós-0,15%',
          price: price,
          stopHint: plan4h.stopPx
        });
      }
    }

    saveFilm9();
    cards.sort(function (a, b) {
      if (a.inC3 !== b.inC3) return a.inC3 ? -1 : 1;
      return (b.eb1h + b.oiTr4h * 0.25) - (a.eb1h + a.oiTr4h * 0.25);
    });

    state.cards = cards;
    state.goQueue = goQueue.slice(0, 5);
    return { cards: cards, goQueue: state.goQueue, ts: now };
  }

  async function audit4hPlansForVisible(limit) {
    if (state.auditing4h) return;
    var targets = getFilteredCards().slice(0, limit || 12);
    if (!targets.length) return;
    state.auditing4h = true;
    renderHostDom();

    for (var i = 0; i < targets.length; i += 3) {
      var batch = targets.slice(i, i + 3);
      await Promise.all(batch.map(async function (card) {
        var c4 = await fetch4hCandlesResilient(card.symbol);
        if (c4.length >= 24) computePlan4hFromCandles(card.symbol, c4);
      }));
    }

    state.auditing4h = false;
    buildCuradoriaData();
    renderHostDom();
  }

  function getFilteredCards() {
    return state.cards.filter(function (c) {
      if (state.listTab === 'C2' && !c.inC2) return false;
      if (state.listTab === 'C3' && !c.inC3) return false;
      if (state.search && c.symbol.indexOf(state.search) === -1) return false;
      if (state.ageFilter === '90D' && (c.ageDays === null || c.ageDays > 90)) return false;
      if (state.ageFilter === '6M' && (c.ageDays === null || c.ageDays > 180)) return false;
      if (state.ageFilter === '1Y' && (c.ageDays === null || c.ageDays > 365)) return false;
      return true;
    });
  }

  function sendEma46PlanToPaperBot(card) {
    if (!card) return;
    var p = card.plan4h;
    var entry = p ? p.entryEma46 : card.price;
    var stop = p ? p.stopPx : (card.price * 0.94);
    var risk = Math.max(entry * 0.01, Math.abs(entry - stop));
    var paper = safeLsGet('eq5_risk_paperbot_state_v1', null);
    var cap = (paper && Number(paper.equity) > 0) ? Number(paper.equity) : 1000;
    var qty = (cap * 0.005) / (Math.abs(entry - stop) + entry * ROUNDTRIP_COST);

    safeLsSet('eq5_pending_4d_order', {
      symbol: card.symbol,
      tf: '4h',
      side: 'LONG',
      setupTag: 'Curadoria C3 • Pullback EMA 46 4h (Pós-0,15%)',
      entry: entry,
      stop: stop,
      liq1: Number((entry * (1 + ROUNDTRIP_COST + 0.015)).toFixed(6)),
      liq2: Number((entry + risk * 2.5).toFixed(6)),
      target: Number((entry + risk * 4.5).toFixed(6)),
      leverage: 5,
      stopMode: 'STRUCTURAL',
      beTriggerPct: 5,
      qty: Number(qty.toFixed(4)),
      ts: Date.now()
    });
    showMiniToast('Plano EMA 46 4h de ' + card.shortSym + ' enviado ao Paper Bot!');
  }

  function showMiniToast(msg) {
    if (typeof document === 'undefined') return;
    var old = document.getElementById('eq-m5-toast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.id = 'eq-m5-toast';
    el.style.cssText = 'position:fixed;top:calc(14px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:9999;background:#141418;border:1px solid #00ff88;color:#f4f4f5;padding:8px 14px;border-radius:999px;font-size:11.5px;font-weight:700;box-shadow:0 10px 28px rgba(0,0,0,.68);';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { try { el.remove(); } catch (_) {} }, 2500);
  }

  /* =========================================================================
   * 4. RENDERIZAÇÃO STEALTH CARBONO (CURADORIA C1/C2/C3 + FILME 9 FOTOS)
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.eq-m5-shell{background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:12px 14px;margin:10px 0 18px 0;color:#f4f4f5;font-family:"Inter",-apple-system,sans-serif;}' +
      '.eq-m5-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-variant-numeric:tabular-nums;}' +
      '.eq-m5-go-box{background:#08080b;border:1px solid rgba(245,158,11,0.42);border-radius:12px;padding:10px 12px;margin-bottom:12px;}' +
      '.eq-m5-go-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid #1a1a22;font-size:11px;}' +
      '.eq-m5-go-row:first-of-type{border-top:0;padding-top:4px;}' +
      '.eq-m5-btn{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;}' +
      '.eq-m5-btn:hover{background:#232329;}' +
      '.eq-m5-btn.is-on{background:#00ff88;border-color:#00ff88;color:#050506;}' +
      '.eq-m5-btn.is-purple{background:rgba(168,85,247,0.18);border-color:#a855f7;color:#e9d5ff;}' +
      '.eq-m5-grid{display:grid;grid-template-columns:1fr;gap:10px;margin-top:12px;}' +
      '@media(min-width:768px){.eq-m5-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}' +
      '@media(min-width:1280px){.eq-m5-grid{grid-template-columns:repeat(3,minmax(0,1fr));}}' +
      '.eq-m5-card{background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:9px;}' +
      '.eq-m5-card.is-c3{border-color:rgba(0,255,136,0.42);}' +
      '.eq-m5-iv-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;text-align:center;}' +
      '.eq-m5-iv-cell{padding:3px 2px;border-radius:5px;font-size:9.5px;font-weight:700;border:1px solid #1e1e26;background:#0c0c0e;color:#8a8a95;}' +
      '.eq-m5-iv-cell.is-bull{background:rgba(0,255,136,0.13);border-color:rgba(0,255,136,0.38);color:#00ff88;}' +
      '.eq-m5-iv-cell.is-bear{background:rgba(255,30,66,0.13);border-color:rgba(255,30,66,0.38);color:#ff5c7c;}' +
      '.eq-m5-iv-cell.is-rng{background:rgba(249,115,22,0.14);border-color:rgba(249,115,22,0.42);color:#fb923c;}' +
      '.eq-m5-film-dots{display:inline-flex;align-items:center;gap:3px;}' +
      '.eq-m5-fdot{width:7px;height:7px;border-radius:2px;background:#232329;}' +
      '.eq-m5-fdot.is-up{background:#00ff88;}' +
      '.eq-m5-fdot.is-dn{background:#ff1e42;}' +
      '.eq-m5-fdot.is-mid{background:#f59e0b;}' +
      '.eq-m5-plan-box{background:#0c0c0e;border:1px solid #1e1e26;border-radius:10px;padding:8px 10px;font-size:10.5px;line-height:1.45;space-y:3px;}';
    document.head.appendChild(st);
  }

  function renderFilm9RowHtml(label, values, isPositiveFn, fmtFn) {
    var arr = Array.isArray(values) ? values : [];
    var first = arr.length ? arr[0] : null;
    var last = arr.length ? arr[arr.length - 1] : null;
    var dotsHtml = arr.map(function (v) {
      var st = isPositiveFn(v);
      var cls = st > 0 ? 'is-up' : (st < 0 ? 'is-dn' : 'is-mid');
      return '<span class="eq-m5-fdot ' + cls + '"></span>';
    }).join('');
    return '<div class="flex items-center justify-between gap-2 text-[10px] eq-m5-mono">' +
      '<span class="text-[#8a8a95] w-14">' + escHtml(label) + '</span>' +
      '<div class="eq-m5-film-dots">' + dotsHtml + '</div>' +
      '<strong class="text-white">' + (first !== null ? escHtml(fmtFn(first)) + ' ➔ ' + escHtml(fmtFn(last)) : '--') + '</strong>' +
    '</div>';
  }

  function renderCuradoriaCardHtml(c) {
    var ivHeader = c.intervals.map(function (x) {
      return '<div class="text-[8.5px] text-[#6b6b76] eq-m5-mono">' + x.iv + '</div>';
    }).join('');

    var ivEmaRow = c.intervals.map(function (x) {
      var cls = x.emaDir >= 2 ? 'is-bull' : (x.emaDir <= -2 ? 'is-bear' : '');
      var txt = x.emaDir >= 2 ? ('+' + x.emaDir) : (x.emaDir <= -2 ? String(x.emaDir) : '0');
      return '<div class="eq-m5-iv-cell eq-m5-mono ' + cls + '">' + txt + '</div>';
    }).join('');

    var ivRngRow = c.intervals.map(function (x) {
      var cls = x.rng >= 3 ? 'is-rng' : '';
      return '<div class="eq-m5-iv-cell eq-m5-mono ' + cls + '">R' + x.rng + '</div>';
    }).join('');

    var f9 = c.film9 || [];
    var filmHtml =
      '<div class="space-y-1 pt-1.5 border-t border-[#18181f]">' +
        '<div class="flex items-center justify-between text-[9.5px] eq-m5-mono text-[#6b6b76]">' +
          '<strong class="text-[#a1a1aa]">FILME · ' + f9.length + ' FOTOS</strong>' +
          '<span>' + (f9.length ? (fmtDateShort(f9[0].ts) + ' – ' + fmtDateShort(f9[f9.length - 1].ts)) : 'coletando') + '</span>' +
        '</div>' +
        renderFilm9RowHtml('RSI 5m', f9.map(function (x) { return x.rsi; }), function (v) { return v >= 52 && v <= 72 ? 1 : (v < 40 || v > 75 ? -1 : 0); }, function (v) { return v.toFixed(0); }) +
        renderFilm9RowHtml('EMA 1m', f9.map(function (x) { return x.ema; }), function (v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }, function (v) { return (v > 0 ? '+' : '') + v; }) +
        renderFilm9RowHtml('exp BTC', f9.map(function (x) { return x.eb; }), function (v) { return v > 0 ? 1 : (v < 0 ? -1 : 0); }, function (v) { return fmtSigned(v, 1); }) +
        renderFilm9RowHtml('robôs/s', f9.map(function (x) { return x.rob; }), function (v) { return v >= 15 ? 1 : 0; }, function (v) { return v + '/s'; }) +
      '</div>';

    var planHtml = '';
    if (c.plan4h) {
      var p = c.plan4h;
      planHtml =
        '<div class="eq-m5-plan-box">' +
          '<div><strong class="text-[#38bdf8]">gatilho</strong> <span class="text-[#e4e4e7]">' + escHtml(p.triggerText) + '</span></div>' +
          '<div class="mt-1"><strong class="sem-warn">stop</strong> <span class="text-[#d4d4d8]">' + escHtml(p.stopText) + '</span></div>' +
          '<div class="eq-m5-mono text-[9.5px] text-[#8a8a95] mt-1">fundo de 30 dias a ' + p.distLow30dPct.toFixed(1) + '% do preço · EMA alta há ' + p.emaBullDays + 'd</div>' +
          '<div class="eq-m5-mono text-[10px] font-bold mt-1 ' + p.statusTone + '">● ' + escHtml(p.statusLabel) + '</div>' +
        '</div>';
    } else {
      planHtml =
        '<div class="eq-m5-plan-box flex items-center justify-between gap-2">' +
          '<span class="text-[#8a8a95]">Plano EMA 46 do 4h pronto sob demanda</span>' +
          '<button type="button" class="eq-m5-btn" data-m5-calc4h="' + escHtml(c.symbol) + '">📐 Calcular 4h</button>' +
        '</div>';
    }

    return '<div class="eq-m5-card' + (c.inC3 ? ' is-c3' : '') + '">' +
      '<div class="flex items-start justify-between gap-2">' +
        '<div>' +
          '<div class="flex items-center gap-1.5">' +
            '<strong class="eq-m5-mono text-sm font-black text-white">' + escHtml(c.shortSym) + '</strong>' +
            (c.inC3 ? '<span class="px-1.5 py-0.5 rounded text-[8.5px] font-extrabold badge-great">C3 APROVADA</span>' : '<span class="px-1.5 py-0.5 rounded text-[8.5px] bg-[#141418] border border-[#232329] text-[#8a8a95]">USD-M</span>') +
          '</div>' +
          '<div class="eq-m5-mono text-[9.5px] text-[#6b6b76] mt-0.5">' + escHtml(c.ageLabel) + '</div>' +
        '</div>' +
        '<div class="text-right eq-m5-mono">' +
          '<div class="text-sm font-extrabold text-white">$' + fmtPrice(c.price) + '</div>' +
          '<div class="text-[10px] ' + (c.chg1d >= 0 ? 'sem-good' : 'sem-bad') + '">1D ' + fmtSigned(c.chg1d, 1, '%') + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid grid-cols-4 gap-1.5 eq-m5-mono text-[10px] bg-[#0c0c0e] border border-[#18181f] rounded-xl p-2">' +
        '<div><span class="text-[8.5px] text-[#6b6b76] block">OI</span><strong class="text-white">' + fmtUsdCompact(c.oiUsd) + '</strong></div>' +
        '<div><span class="text-[8.5px] text-[#6b6b76] block">L/S</span><strong class="text-white">' + (c.lsr5 !== null ? c.lsr5.toFixed(2) : '--') + '</strong></div>' +
        '<div><span class="text-[8.5px] text-[#6b6b76] block">ROBÔS/S</span><strong class="' + (c.rob1m >= 18 ? 'sem-great' : 'text-white') + '">' + c.rob1m + '/s</strong></div>' +
        '<div><span class="text-[8.5px] text-[#6b6b76] block">OI 4H</span><strong class="' + (c.oiTr4h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(c.oiTr4h, 1, '%') + '</strong></div>' +
      '</div>' +

      '<div class="space-y-1">' +
        '<div class="text-[9px] font-bold uppercase tracking-wider text-[#6b6b76]">Tendência por Intervalo (EMA / Range)</div>' +
        '<div class="eq-m5-iv-grid">' + ivHeader + '</div>' +
        '<div class="eq-m5-iv-grid">' + ivEmaRow + '</div>' +
        '<div class="eq-m5-iv-grid">' + ivRngRow + '</div>' +
      '</div>' +

      filmHtml +
      planHtml +

      '<div class="flex items-center gap-1.5 pt-1">' +
        '<button type="button" class="eq-m5-btn flex-1 justify-center' + (c.inC3 ? ' is-on' : '') + '" data-m5-toggle-c3="' + escHtml(c.symbol) + '">' + (c.inC3 ? '✓ Na C3' : '+ Incluir C3') + '</button>' +
        '<button type="button" class="eq-m5-btn flex-1 justify-center" data-m5-chart4h="' + escHtml(c.symbol) + '">📈 Gráfico 4h</button>' +
        '<button type="button" class="eq-m5-btn" data-m5-order="' + escHtml(c.symbol) + '" title="Enviar plano EMA 46 ao Paper Bot">🚀</button>' +
      '</div>' +
    '</div>';
  }

  function renderHostDom() {
    if (typeof document === 'undefined') return;
    var host = document.getElementById('eq-m5-curadoria-host');
    if (!host) return;

    var tBtn = document.getElementById('eq-btn-toggle-m5-curadoria');
    if (tBtn) tBtn.classList.toggle('is-on', state.open);

    if (!state.open) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    var filtered = getFilteredCards();
    var c1Cnt = state.cards.length;
    var c2Cnt = state.cards.filter(function (x) { return x.inC2; }).length;
    var c3Cnt = state.cards.filter(function (x) { return x.inC3; }).length;

    // Bloco "Precisa do seu GO"
    var goHtml = '';
    if (state.goQueue.length > 0) {
      goHtml =
        '<div class="eq-m5-go-box">' +
          '<div class="flex items-center justify-between gap-2 mb-1">' +
            '<strong class="eq-m5-mono text-xs sem-warn">⚡ Precisa do seu GO · ' + state.goQueue.length + ' alerta(s)</strong>' +
            '<span class="eq-m5-mono text-[10px] text-[#8a8a95]">C3 só entra pela sua aprovação</span>' +
          '</div>' +
          state.goQueue.map(function (g) {
            return '<div class="eq-m5-go-row">' +
              '<div class="min-w-0 flex-1">' +
                '<strong class="eq-m5-mono text-white">' + escHtml(g.shortSym) + '</strong> ' +
                '<span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#141418] border border-[#32323b] text-[#00ff88]">' + escHtml(g.badge) + '</span> ' +
                '<span class="text-[#d4d4d8]">' + escHtml(g.reason) + '</span>' +
              '</div>' +
              '<div class="flex items-center gap-1.5 shrink-0">' +
                '<button type="button" class="eq-m5-btn is-on" data-m5-go-approve="' + escHtml(g.symbol) + '" data-m5-go-id="' + escHtml(g.id) + '">✓ GO C3</button>' +
                '<button type="button" class="eq-m5-btn" data-m5-go-dismiss="' + escHtml(g.id) + '">✕</button>' +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>';
    }

    var bodyHtml = '';
    if (!filtered.length) {
      bodyHtml = '<div class="text-center py-7 text-xs text-[#8a8a95] bg-[#050506] rounded-xl border border-[#232329] mt-3">' +
        (state.listTab === 'C3'
          ? 'Sua lista C3 ainda está vazia. Aprove moedas na fila <strong>Precisa do seu GO</strong> ou clique em <strong>+ Incluir C3</strong> na C1/C2.'
          : 'Nenhum ativo encontrado neste filtro. Sincronize a ☁️ Nuvem ou limpe o filtro de idade.') +
      '</div>';
    } else if (state.layout === 'table') {
      bodyHtml =
        '<div class="overflow-x-auto mt-3"><table class="w-full text-left border-collapse eq-m5-mono text-[11px]">' +
          '<thead><tr class="text-[10px] text-[#8a8a95] border-b border-[#232329]">' +
            '<th class="py-2 px-2">Moeda</th><th class="py-2 px-2">Idade</th><th class="py-2 px-2">Preço</th>' +
            '<th class="py-2 px-2">OI</th><th class="py-2 px-2">L/S</th><th class="py-2 px-2">Robôs</th>' +
            '<th class="py-2 px-2">Plano EMA 46 (4h)</th><th class="py-2 px-2">Ação</th>' +
          '</tr></thead><tbody>' +
          filtered.slice(0, 30).map(function (c) {
            var pTxt = c.plan4h ? ('EMA46 $' + fmtPrice(c.plan4h.ema46) + ' · ' + c.plan4h.statusLabel) : 'Clique em Auditar 4h';
            return '<tr class="border-b border-[#18181f] hover:bg-[#141418]">' +
              '<td class="py-2 px-2 font-bold text-white">' + escHtml(c.shortSym) + (c.inC3 ? ' <span class="sem-great">★</span>' : '') + '</td>' +
              '<td class="py-2 px-2 text-[#8a8a95]">' + escHtml(c.ageLabel.replace('lançado há ', '')) + '</td>' +
              '<td class="py-2 px-2 text-white">$' + fmtPrice(c.price) + '</td>' +
              '<td class="py-2 px-2">' + fmtUsdCompact(c.oiUsd) + '</td>' +
              '<td class="py-2 px-2">' + (c.lsr5 !== null ? c.lsr5.toFixed(2) : '--') + '</td>' +
              '<td class="py-2 px-2">' + c.rob1m + '/s</td>' +
              '<td class="py-2 px-2 text-[10px] ' + (c.plan4h ? c.plan4h.statusTone : 'text-[#6b6b76]') + '">' + escHtml(pTxt) + '</td>' +
              '<td class="py-2 px-2"><button type="button" class="eq-m5-btn" data-m5-toggle-c3="' + escHtml(c.symbol) + '">' + (c.inC3 ? 'C3 ✓' : '+ C3') + '</button></td>' +
            '</tr>';
          }).join('') +
        '</tbody></table></div>';
    } else {
      bodyHtml = '<div class="eq-m5-grid">' + filtered.slice(0, 18).map(renderCuradoriaCardHtml).join('') + '</div>';
    }

    host.innerHTML =
      '<div class="eq-m5-shell">' +
        goHtml +
        '<div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#232329]">' +
          '<div class="flex flex-wrap items-center gap-2">' +
            '<h3 class="text-sm font-extrabold text-white">🗂️ Curadoria • C1 / C2 / C3 + Filme 9 Fotos</h3>' +
            '<button type="button" data-m5-tab="C1" class="eq-m5-btn' + (state.listTab === 'C1' ? ' is-purple' : '') + '">C1 (' + c1Cnt + ')</button>' +
            '<button type="button" data-m5-tab="C2" class="eq-m5-btn' + (state.listTab === 'C2' ? ' is-purple' : '') + '">C2 Núcleo (' + c2Cnt + ')</button>' +
            '<button type="button" data-m5-tab="C3" class="eq-m5-btn' + (state.listTab === 'C3' ? ' is-on' : '') + '">C3 Aprovadas (' + c3Cnt + ')</button>' +
          '</div>' +
          '<div class="flex items-center gap-1.5">' +
            '<button id="eq-m5-audit4h-btn" type="button" class="eq-m5-btn' + (state.auditing4h ? ' is-on' : '') + '">' + (state.auditing4h ? '⏳ Calculando EMA 46 4h...' : '⚡ Auditar EMA 46 (4h)') + '</button>' +
            '<button id="eq-m5-close-btn" type="button" class="eq-m5-btn">✕</button>' +
          '</div>' +
        '</div>' +

        '<div class="flex flex-wrap items-center justify-between gap-2 pt-2.5">' +
          '<div class="flex flex-wrap items-center gap-1.5">' +
            '<button type="button" data-m5-layout="cards" class="eq-m5-btn' + (state.layout === 'cards' ? ' is-on' : '') + '">Cartões completos</button>' +
            '<button type="button" data-m5-layout="table" class="eq-m5-btn' + (state.layout === 'table' ? ' is-on' : '') + '">Tabela</button>' +
            '<span class="text-[10px] text-[#6b6b76] ml-1">Lançado há:</span>' +
            '<button type="button" data-m5-age="ALL" class="eq-m5-btn' + (state.ageFilter === 'ALL' ? ' is-purple' : '') + '">Todos</button>' +
            '<button type="button" data-m5-age="90D" class="eq-m5-btn' + (state.ageFilter === '90D' ? ' is-purple' : '') + '">&lt; 90d</button>' +
            '<button type="button" data-m5-age="6M" class="eq-m5-btn' + (state.ageFilter === '6M' ? ' is-purple' : '') + '">&lt; 6m</button>' +
            '<button type="button" data-m5-age="1Y" class="eq-m5-btn' + (state.ageFilter === '1Y' ? ' is-purple' : '') + '">&lt; 1 ano</button>' +
          '</div>' +
          '<input id="eq-m5-search" type="text" value="' + escHtml(state.search) + '" placeholder="buscar ativo..." style="font-size:16px;" class="bg-[#050506] border border-[#232329] rounded-xl px-3 py-1 text-white uppercase outline-none w-full sm:w-44" />' +
        '</div>' +

        bodyHtml +
      '</div>';

    // Bindings
    var bCls = document.getElementById('eq-m5-close-btn');
    if (bCls) bCls.onclick = function () { state.open = false; savePrefs(); renderHostDom(); };

    var bAud = document.getElementById('eq-m5-audit4h-btn');
    if (bAud) bAud.onclick = function () { audit4hPlansForVisible(12); };

    var sInp = document.getElementById('eq-m5-search');
    if (sInp) {
      sInp.oninput = function (e) {
        state.search = String(e.target.value || '').trim().toUpperCase();
        renderHostDom();
        var el = document.getElementById('eq-m5-search');
        if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {} }
      };
    }

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-tab]'), function (btn) {
      btn.onclick = function () { state.listTab = btn.getAttribute('data-m5-tab') || 'C2'; savePrefs(); renderHostDom(); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-layout]'), function (btn) {
      btn.onclick = function () { state.layout = btn.getAttribute('data-m5-layout') || 'cards'; savePrefs(); renderHostDom(); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-age]'), function (btn) {
      btn.onclick = function () { state.ageFilter = btn.getAttribute('data-m5-age') || 'ALL'; renderHostDom(); };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-go-approve]'), function (btn) {
      btn.onclick = function () {
        var sym = btn.getAttribute('data-m5-go-approve');
        var gid = btn.getAttribute('data-m5-go-id');
        if (sym) {
          state.c3Map[sym] = { addedAt: Date.now(), approvedByGo: true };
          saveC3();
        }
        if (gid) {
          state.dismissedGo[gid] = Date.now();
          safeLsSet(LS_DISMISSED_GO_KEY, state.dismissedGo);
        }
        buildCuradoriaData();
        renderHostDom();
        showMiniToast(shortSym(sym) + ' incluída na sua lista C3!');
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-go-dismiss]'), function (btn) {
      btn.onclick = function () {
        var gid = btn.getAttribute('data-m5-go-dismiss');
        if (gid) {
          state.dismissedGo[gid] = Date.now();
          safeLsSet(LS_DISMISSED_GO_KEY, state.dismissedGo);
          buildCuradoriaData();
          renderHostDom();
        }
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-toggle-c3]'), function (btn) {
      btn.onclick = function () {
        var sym = btn.getAttribute('data-m5-toggle-c3');
        if (!sym) return;
        if (state.c3Map[sym]) {
          delete state.c3Map[sym];
          showMiniToast(shortSym(sym) + ' removida da C3');
        } else {
          state.c3Map[sym] = { addedAt: Date.now() };
          showMiniToast(shortSym(sym) + ' aprovada na C3!');
        }
        saveC3();
        buildCuradoriaData();
        renderHostDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-calc4h]'), function (btn) {
      btn.onclick = async function () {
        var sym = btn.getAttribute('data-m5-calc4h');
        btn.textContent = '⏳...';
        var c4 = await fetch4hCandlesResilient(sym);
        if (c4.length >= 24) computePlan4hFromCandles(sym, c4);
        buildCuradoriaData();
        renderHostDom();
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-chart4h]'), function (btn) {
      btn.onclick = function () {
        var sym = btn.getAttribute('data-m5-chart4h');
        if (sym && root && root.location) {
          root.location.href = './chart.html?symbol=' + encodeURIComponent(sym) + '&tf=4h';
        }
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-m5-order]'), function (btn) {
      btn.onclick = function () {
        var sym = btn.getAttribute('data-m5-order');
        var card = state.cards.find(function (x) { return x.symbol === sym; });
        if (card) sendEma46PlanToPaperBot(card);
      };
    });
  }

  function mountDomIntegration() {
    if (typeof document === 'undefined') return;
    var path = '';
    try { path = String((root.location && root.location.pathname) || '').toLowerCase(); } catch (_) {}
    if (path.indexOf('chart') !== -1 || document.getElementById('tv-chart-mount')) return;

    var mainEl = document.querySelector('main') || document.getElementById('app-main');
    if (!mainEl) return;
    injectStyles();

    if (!document.getElementById('eq-m5-curadoria-host')) {
      var sec = document.createElement('section');
      sec.id = 'eq-m5-curadoria-host';
      var m4Host = document.getElementById('eq-m4-forca-btc-host');
      if (m4Host && m4Host.nextSibling) mainEl.insertBefore(sec, m4Host.nextSibling);
      else mainEl.appendChild(sec);
    }

    if (!document.getElementById('eq-btn-toggle-m5-curadoria')) {
      var btn = document.createElement('button');
      btn.id = 'eq-btn-toggle-m5-curadoria';
      btn.type = 'button';
      btn.className = 'eq-m5-btn shrink-0';
      btn.innerHTML = '🗂️ Curadoria C1–C3';
      btn.onclick = function () {
        state.open = !state.open;
        savePrefs();
        if (state.open) buildCuradoriaData();
        renderHostDom();
      };

      var m4Btn = document.getElementById('eq-btn-toggle-m4-lenses');
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions');
      if (m4Btn && m4Btn.parentElement) m4Btn.insertAdjacentElement('afterend', btn);
      else if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
      else mainEl.insertBefore(btn, mainEl.firstChild);
    }

    buildCuradoriaData();
    renderHostDom();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs();
    mountDomIntegration();
    ensureOnboardDatesLoaded().then(function () {
      buildCuradoriaData();
      renderHostDom();
    }).catch(function () {});

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq94:eassets-data', function () {
        buildCuradoriaData();
        renderHostDom();
      });
    }

    setTimeout(mountDomIntegration, 850);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    ROUNDTRIP_COST: ROUNDTRIP_COST,
    ensureOnboardDatesLoaded: ensureOnboardDatesLoaded,
    computePlan4hFromCandles: computePlan4hFromCandles,
    buildCuradoriaData: buildCuradoriaData,
    audit4hPlansForVisible: audit4hPlansForVisible,
    getC3Symbols: function () { return Object.keys(state.c3Map); },
    openTab: function (tab) {
      state.open = true;
      if (tab) state.listTab = tab;
      savePrefs();
      buildCuradoriaData();
      renderHostDom();
    }
  };
});

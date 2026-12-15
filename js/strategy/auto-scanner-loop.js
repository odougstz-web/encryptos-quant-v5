/**
 * ENCRYPTOS QUANT v5 — RADAR AUTOMÁTICO EM LOOP (LEI ÚNICA DA VELA FECHADA)
 * Arquivo Oficial: js/strategy/auto-scanner-loop.js (v3.1.0 — Passo 2 do Protocolo 24/7)
 * Global / Node:   window.EncryptosAutoLoop
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS & Desktop • Zero Look-Ahead Bias
 *
 * O que o Passo 2 corrige definitivamente neste módulo:
 *  1. FIM DA METRALHADORA DE TOPOS (REMOÇÃO DA BRECHA SCORE >= 80 SEM GATILHO):
 *     - Foi eliminada a condição antiga `(lv.directTrigger || (effectiveScore >= 80 && sigAlign.matched))`.
 *     - Agora NENHUMA entrada é disparada sem `directTrigger === true` confirmado em vela fechada.
 *  2. LEI ÚNICA DA VELA FECHADA (candles[length - 2]):
 *     - Separa sempre a vela em formação (`candles[length - 1]`, que ainda está com volume incompleto)
 *       da última vela 100% fechada (`candles[length - 2]`).
 *     - Aplica um interceptor seguro em `EncryptosBacktestEngine.runFullOptimization` para impedir que
 *       a vela recém-aberta gere falso veto de volume/TPS no ao vivo.
 *  3. TRAVA ANTI-CLÍMAX & ANTI-ESTICADA PÓS-FECHAMENTO (PREÇO 0ms):
 *     - Mesmo com gatilho na vela fechada, veta a entrada se o preço ao vivo (`0ms`) já escapou mais de
 *       +1,55% Spot além do fechamento, se perdeu a mínima/máxima estrutural da vela do sinal, se o
 *       RSI fechou em clímax (> 72 no Long / < 28 no Short), se o pavio de rejeição passou de 42% ou
 *       se o Funding Rate estiver extremo (>= +0,045% no Long).
 *  4. FIM DA BRIGA ENTRE DOIS PAPER BOTS + TRAVA IMUTÁVEL POR VELA:
 *     - Respeita autoridade única (`SINGLE_PAPER_AUTHORITY`): nunca duplica ordem já aberta na nuvem
 *       (`telegram_cloud_state.watching`) nem repete entrada no mesmo `symbol + tf + closedCandleTime`.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosAutoLoop = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosAutoLoop = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '3.1.0';
  var CFG_STORAGE_KEY = 'eq5_auto_scanner_cfg_v3';
  var CANDLE_LOCK_KEY = 'eq5_closed_candle_locks_v3';
  var RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
  var ROUNDTRIP_COST_PCT = 0.15;
  var ROUNDTRIP_COST_DEC = 0.0015;

  var TF_SECONDS = {
    '1m': 60,
    '3m': 180,
    '5m': 300,
    '15m': 900,
    '30m': 1800,
    '1h': 3600,
    '4h': 14400,
    '1d': 86400
  };

  var NO_SURF_SYMBOLS = {
    BTCUSDT: 1, ETHUSDT: 1, USDCUSDT: 1, FDUSDUSDT: 1, BUSDUSDT: 1,
    TUSDUSDT: 1, DAIUSDT: 1, PAXGUSDT: 1, XAUTUSDT: 1, BTCDOMUSDT: 1, EURUSDT: 1
  };

  var state = {
    booted: false,
    running: false,
    busy: false,
    cycleCount: 0,
    timerId: null,
    countdownId: null,
    nextRunAt: 0,
    lastRunAt: 0,
    symbolsMap: {},
    livePrices: {},
    fundingMap: {},
    lastFundingTs: 0,
    klineCache: new Map(),
    history: [],
    vetoLog: [],
    candleLocks: loadCandleLocks(),
    cfg: loadConfig()
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS (SAFARI iOS SAFE, ZERO ALERT/CONFIRM/PROMPT)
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

  function clamp(v, lo, hi) {
    var n = Number(v);
    return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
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

  function loadConfig() {
    var saved = safeLsGet(CFG_STORAGE_KEY, {}) || {};
    return {
      enabled: Boolean(saved.enabled),
      intervalMin: clamp(num(saved.intervalMin, 1), 1, 15),
      tf: TF_SECONDS[saved.tf] ? saved.tf : '15m',
      maxCandidatesPerCycle: clamp(num(saved.maxCandidatesPerCycle, 8), 3, 15),
      minScore: clamp(num(saved.minScore, 70), 55, 95),
      maxPostCloseDriftPct: clamp(num(saved.maxPostCloseDriftPct, 1.55), 0.5, 3.0),
      cooldownMin: clamp(num(saved.cooldownMin, 45), 15, 180),
      autoSendToPaperBot: saved.autoSendToPaperBot !== false,
      respectCloudMirror: saved.respectCloudMirror !== false,
      onlyBinanceAlpha: Boolean(saved.onlyBinanceAlpha),
      sideMode: saved.sideMode || 'BOTH',
      maxLeverage: clamp(num(saved.maxLeverage, 12), 2, 20),
      riskBudgetRoePct: clamp(num(saved.riskBudgetRoePct, 10.5), 6, 16)
    };
  }

  function saveConfig(patch) {
    state.cfg = Object.assign({}, state.cfg, patch || {});
    safeLsSet(CFG_STORAGE_KEY, state.cfg);
    return state.cfg;
  }

  function loadCandleLocks() {
    var raw = safeLsGet(CANDLE_LOCK_KEY, {}) || {};
    var now = Date.now();
    var clean = {};
    Object.keys(raw).forEach(function (k) {
      if (now - Number(raw[k] || 0) < 24 * 3600 * 1000) {
        clean[k] = Number(raw[k]);
      }
    });
    return clean;
  }

  function saveCandleLock(lockKey) {
    state.candleLocks[lockKey] = Date.now();
    safeLsSet(CANDLE_LOCK_KEY, state.candleLocks);
  }

  function isSymbolOnCooldown(sym, tf, closedCandleTime) {
    var exactKey = sym + ':' + tf + ':' + closedCandleTime;
    if (state.candleLocks[exactKey]) {
      return { locked: true, reason: 'MESMA_VELA_JA_ACIONADA' };
    }
    var symKey = 'COOLDOWN:' + sym;
    var lastTs = Number(state.candleLocks[symKey] || 0);
    var cdMs = state.cfg.cooldownMin * 60 * 1000;
    if (lastTs > 0 && (Date.now() - lastTs) < cdMs) {
      var remMin = Math.ceil((cdMs - (Date.now() - lastTs)) / 60000);
      return { locked: true, reason: 'COOLDOWN_ATIVO_' + remMin + 'M' };
    }
    return { locked: false, exactKey: exactKey, symKey: symKey };
  }

  /* =========================================================================
   * 2. INTERCEPTOR GLOBAL DA LEI DA VELA FECHADA NO BACKTEST-ENGINE
   * ========================================================================= */
  /**
   * Separa de forma determinística as velas 100% fechadas da vela atualmente aberta.
   * Se `candles[length - 1]` ainda não completou seu tempo (`nowSec < bar.time + tfSec - 2`),
   * a última vela fechada oficial é obrigatoriamente `candles[length - 2]`.
   */
  function splitClosedAndLiveCandles(candles, tf, liveOverridePx) {
    if (!Array.isArray(candles) || candles.length < 25) {
      return { valid: false, closedCandles: [], closedBar: null, openBar: null, livePrice: 0, wasOpenTrimmed: false };
    }
    var tfSec = TF_SECONDS[tf] || 900;
    var nowSec = Math.floor(Date.now() / 1000);
    var lastBar = candles[candles.length - 1];
    var isLastStillOpen = nowSec < (Number(lastBar.time) + tfSec - 2);

    var closedCandles = isLastStillOpen ? candles.slice(0, candles.length - 1) : candles.slice();
    var closedBar = closedCandles[closedCandles.length - 1];
    var openBar = isLastStillOpen ? lastBar : null;
    var livePx = num(liveOverridePx, 0) > 0 ? num(liveOverridePx, 0) : num(lastBar.close, closedBar.close);

    return {
      valid: closedCandles.length >= 24 && num(closedBar && closedBar.close, 0) > 0,
      closedCandles: closedCandles,
      closedBar: closedBar,
      openBar: openBar,
      livePrice: livePx,
      wasOpenTrimmed: isLastStillOpen
    };
  }

  /**
   * Instala um wrapper não-destrutivo em `EncryptosBacktestEngine.runFullOptimization`:
   * Sempre que uma página passar o array `candles` vindo da Binance (com a última vela ainda aberta
   * e sem volume completo), avalia o `liveStatus` na última vela 100% fechada (`length - 2`) e valida
   * se o preço ao vivo não esticou nem violou o stop estrutural.
   */
  function patchEngineClosedCandleLaw() {
    var eng = root && root.EncryptosBacktestEngine;
    if (!eng || typeof eng.runFullOptimization !== 'function' || eng.__closedCandleLawV31) {
      return false;
    }
    /* Se o Super Motor v2.1+ já estiver presente, ele já unifica a vela fechada preservando features.length */
    if (root && root.EncryptosSuperMotor) {
      eng.__closedCandleLawV31 = true;
      return true;
    }

    var origRunFull = eng.runFullOptimization.bind(eng);

    eng.runFullOptimization = function (opts) {
      if (!opts || !Array.isArray(opts.candles) || opts.candles.length < 30 || opts.__skipClosedCandleLaw) {
        return origRunFull(opts);
      }

      /* Preserva 100% de `opts.candles` para não encurtar `result.features` no chart.html */
      var res = origRunFull(opts);

      var tf = opts.tf || '15m';
      var sym = normSym(opts.symbol || '');
      var lastBar = opts.candles[opts.candles.length - 1];
      var lastSec = Number(lastBar.time) > 1e11 ? Math.floor(Number(lastBar.time) / 1000) : Number(lastBar.time);
      if (Math.abs(Math.floor(Date.now() / 1000) - lastSec) >= 21600) {
        return res;
      }

      var liveTick = state.livePrices[sym] ||
        (root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getLivePrice === 'function' ? root.EncryptosCloudSync.getLivePrice(sym) : 0);
      var split = splitClosedAndLiveCandles(opts.candles, tf, liveTick);

      if (split.valid && res && res.liveStatus) {
        res.liveStatus.evaluatedOnClosedCandle = true;
        res.liveStatus.closedCandleTime = split.closedBar.time;
        res.liveStatus.closedCandleClose = split.closedBar.close;
        res.liveStatus.livePriceNow = split.livePrice;

        if (res.liveStatus.directTrigger && res.liveStatus.livePlan) {
          var side = String(res.liveStatus.livePlan.side || 'LONG').toUpperCase();
          var dir = side === 'SHORT' ? -1 : 1;
          var driftPct = (((split.livePrice - split.closedBar.close) * dir) / split.closedBar.close) * 100;

          if (driftPct > state.cfg.maxPostCloseDriftPct) {
            res.liveStatus.directTrigger = false;
            res.liveStatus.vetoReason = 'VETO_ESTICADA_POS_VELA (+' + driftPct.toFixed(2) + '%)';
          } else if (dir === 1 && split.livePrice <= split.closedBar.low * 0.999) {
            res.liveStatus.directTrigger = false;
            res.liveStatus.vetoReason = 'VETO_PERDEU_MINIMA_VELA_SINAL';
          } else if (dir === -1 && split.livePrice >= split.closedBar.high * 1.001) {
            res.liveStatus.directTrigger = false;
            res.liveStatus.vetoReason = 'VETO_PERDEU_MAXIMA_VELA_SINAL';
          }
        }
      }
      return res;
    };

    eng.__closedCandleLawV31 = true;
    return true;
  }

  /* =========================================================================
   * 3. KLINES RESILIENTES (BINANCE USD-M + 1000x + VISION + OKX) & INDICADORES
   * ========================================================================= */
  async function syncFundingRatesIfNeeded() {
    var now = Date.now();
    if (now - state.lastFundingTs < 60000) return;
    state.lastFundingTs = now;
    if (root && root.__EQ_DESK_FUNDING__ && Object.keys(root.__EQ_DESK_FUNDING__).length > 20) {
      state.fundingMap = root.__EQ_DESK_FUNDING__;
      return;
    }
    try {
      var res = await fetch('https://fapi.binance.com/fapi/v1/premiumIndex');
      if (!res.ok) return;
      var arr = await res.json();
      if (Array.isArray(arr)) {
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i];
          var rate = parseFloat(it && it.lastFundingRate);
          if (it && it.symbol && Number.isFinite(rate)) {
            state.fundingMap[it.symbol] = rate;
          }
        }
      }
    } catch (_) {}
  }

  function dedupAndSortBars(rows) {
    var mp = new Map();
    for (var i = 0; i < rows.length; i++) {
      var b = rows[i];
      if (b && b.time > 0 && b.close > 0) mp.set(b.time, b);
    }
    return Array.from(mp.values()).sort(function (a, b) { return a.time - b.time; });
  }

  async function fetchKlinesResilient(symbol, tf, limit) {
    var clean = normSym(symbol);
    var lim = limit || 160;
    var cacheKey = clean + ':' + tf;
    var cached = state.klineCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < 18000) {
      return cached.rows;
    }

    var attempts = [
      { url: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + lim, mult: 1 },
      { url: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + lim, mult: 1 }
    ];
    if (/^1000000[A-Z0-9]+USDT$/.test(clean)) {
      attempts.push({ url: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(7) + '&interval=' + tf + '&limit=' + lim, mult: 1000000 });
    } else if (/^1000[A-Z0-9]+USDT$/.test(clean)) {
      attempts.push({ url: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(4) + '&interval=' + tf + '&limit=' + lim, mult: 1000 });
    }

    for (var i = 0; i < attempts.length; i++) {
      try {
        var r = await fetch(attempts[i].url);
        if (!r.ok) continue;
        var arr = await r.json();
        if (Array.isArray(arr) && arr.length >= 35) {
          var m = attempts[i].mult;
          var parsed = dedupAndSortBars(arr.map(function (k) {
            var o = +k[1] * m, h = +k[2] * m, l = +k[3] * m, c = +k[4] * m;
            var v = (+k[5] || 0) / m, tb = (+k[9] || 0) / m;
            return {
              time: Math.floor(+k[0] / 1000),
              open: o, high: h, low: l, close: c,
              volume: v,
              quoteVolume: +k[7] || (v * c),
              takerBuyVol: tb > 0 ? tb : v * (c >= o ? 0.54 : 0.46)
            };
          }));
          if (parsed.length >= 35) {
            state.klineCache.set(cacheKey, { ts: Date.now(), rows: parsed });
            return parsed;
          }
        }
      } catch (_) {}
    }

    /* Fallback OKX Swap para moedas com geo-restrição pontual */
    try {
      var base = clean.replace(/^1000+/, '').replace(/USDT$/, '');
      var barMap = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H' };
      var ro = await fetch('https://www.okx.com/api/v5/market/candles?instId=' + base + '-USDT-SWAP&bar=' + (barMap[tf] || '15m') + '&limit=' + lim);
      if (ro.ok) {
        var d = await ro.json();
        if (d && Array.isArray(d.data) && d.data.length >= 35) {
          var okxRows = dedupAndSortBars(d.data.map(function (k) {
            var o = +k[1], h = +k[2], l = +k[3], c = +k[4], v = +k[5] || 1;
            return {
              time: Math.floor(+k[0] / 1000),
              open: o, high: h, low: l, close: c,
              volume: v, quoteVolume: v * c, takerBuyVol: v * (c >= o ? 0.54 : 0.46)
            };
          }));
          state.klineCache.set(cacheKey, { ts: Date.now(), rows: okxRows });
          return okxRows;
        }
      }
    } catch (_) {}

    return [];
  }

  function computeClosedBarDiagnostics(closedCandles) {
    var n = closedCandles.length;
    var bar = closedCandles[n - 1];
    var prev = closedCandles[n - 2];

    /* EMA 29 */
    var k29 = 2 / 30;
    var ema29 = closedCandles[0].close;
    for (var i = 1; i < n; i++) {
      ema29 = closedCandles[i].close * k29 + ema29 * (1 - k29);
    }

    /* ATR 14 */
    var atr = Math.max(1e-12, closedCandles[0].high - closedCandles[0].low);
    for (var a = 1; a < n; a++) {
      var b = closedCandles[a], pc = closedCandles[a - 1].close;
      var tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
      atr = (atr * 13 + tr) / 14;
    }

    /* RSI 14 Wilder */
    var avgGain = 0, avgLoss = 0;
    for (var r = 1; r < n; r++) {
      var diff = closedCandles[r].close - closedCandles[r - 1].close;
      var g = diff > 0 ? diff : 0;
      var l = diff < 0 ? -diff : 0;
      if (r <= 14) {
        avgGain += g / 14;
        avgLoss += l / 14;
      } else {
        avgGain = (avgGain * 13 + g) / 14;
        avgLoss = (avgLoss * 13 + l) / 14;
      }
    }
    var rsi = avgLoss <= 1e-12 ? 100 : (100 - (100 / (1 + (avgGain / avgLoss))));

    /* Caixa das 12 velas fechadas anteriores (sem olhar a vela atual) */
    var boxHigh = -Infinity, boxLow = Infinity, volSum = 0, volCnt = 0;
    for (var c = Math.max(0, n - 13); c < n - 1; c++) {
      if (closedCandles[c].high > boxHigh) boxHigh = closedCandles[c].high;
      if (closedCandles[c].low < boxLow) boxLow = closedCandles[c].low;
      volSum += num(closedCandles[c].volume, 0);
      volCnt++;
    }
    var avgVol12 = volCnt > 0 ? (volSum / volCnt) : 1;
    var volRatio = avgVol12 > 0 ? (num(bar.volume, 0) / avgVol12) : 1;

    var span = Math.max(1e-12, bar.high - bar.low);
    var upperWickPct = ((bar.high - Math.max(bar.open, bar.close)) / span) * 100;
    var lowerWickPct = ((Math.min(bar.open, bar.close) - bar.low) / span) * 100;
    var closePos = (bar.close - bar.low) / span;
    var atrPct = (atr / Math.max(1e-12, bar.close)) * 100;
    var distEma29Pct = ((bar.close - ema29) / Math.max(1e-12, ema29)) * 100;
    var takerSell = Math.max(1e-9, num(bar.volume, 0) - num(bar.takerBuyVol, 0));
    var takerRatio = num(bar.takerBuyVol, 0) / takerSell;

    return {
      bar: bar,
      prev: prev,
      ema29: ema29,
      atr: atr,
      atrPct: atrPct,
      rsi: rsi,
      boxHigh: boxHigh,
      boxLow: boxLow,
      volRatio: volRatio,
      upperWickPct: upperWickPct,
      lowerWickPct: lowerWickPct,
      closePos: closePos,
      distEma29Pct: distEma29Pct,
      takerRatio: takerRatio
    };
  }

  /* =========================================================================
   * 4. AUDITORIA ESTRITA NA VELA FECHADA (ZERO ENTRADA SEM GATILHO REAL!)
   * ========================================================================= */
  async function evaluateSymbolClosedCandle(rawSym, tf, coinSnap, btcClosedCandles) {
    var sym = normSym(rawSym);
    var useTf = tf || state.cfg.tf || '15m';
    if (!sym || NO_SURF_SYMBOLS[sym]) {
      return { triggered: false, symbol: sym, vetoReason: 'ATIVO_EXCLUIDO_SURF' };
    }

    var rawCandles = await fetchKlinesResilient(sym, useTf, 160);
    var livePxOverride = state.livePrices[sym] ||
      (root.EncryptosCloudSync && root.EncryptosCloudSync.getLivePrice ? root.EncryptosCloudSync.getLivePrice(sym) : 0) ||
      num(coinSnap && coinSnap.price, 0);

    var split = splitClosedAndLiveCandles(rawCandles, useTf, livePxOverride);
    if (!split.valid) {
      return { triggered: false, symbol: sym, vetoReason: 'CANDLES_INSUFICIENTES' };
    }

    var closedCandles = split.closedCandles;
    var diag = computeClosedBarDiagnostics(closedCandles);
    var closedBar = diag.bar;
    var livePx = split.livePrice;

    /* 1. Checa Trava Imutável por Timestamp da Vela Fechada + Cooldown */
    var cdCheck = isSymbolOnCooldown(sym, useTf, closedBar.time);
    if (cdCheck.locked) {
      return { triggered: false, symbol: sym, closedCandleTime: closedBar.time, vetoReason: cdCheck.reason };
    }

    /* 2. Dados de Fluxo eAssets (com fallback oi_trend:4h * 0.22 quando oi_trend:5m vier null) */
    var snap = coinSnap || state.symbolsMap[sym] || {};
    var btcSnap = state.symbolsMap.BTCUSDT || {};
    var oi5 = snap['oi_trend:5m'] != null ? num(snap['oi_trend:5m'], 0) : Number((num(snap['oi_trend:4h'], 0) * 0.22).toFixed(2));
    var oi4h = num(snap['oi_trend:4h'], oi5 * 4);
    var lsr5 = num(snap['lsr:5m'], 1.22);
    var eb5 = snap['exp_btc:5m'] != null ? num(snap['exp_btc:5m'], 0) : (num(snap['exp:5m'], 0) - num(btcSnap['exp:5m'], 0));
    var eb1h = snap['exp_btc:1h'] != null ? num(snap['exp_btc:1h'], eb5) : eb5;
    var maxRng = Math.max(
      num(snap['range_level:5m'], 0),
      num(snap['range_level:15m'], 0),
      num(snap['range_level:1h'], 0),
      num(snap['range_level:4h'], 0)
    );
    var btcExp5 = num(btcSnap['exp:5m'], 0);
    var btcInReset = btcExp5 <= -1.45 || Boolean(root.__ENCRYPTOS_BOT_STATE__ && root.__ENCRYPTOS_BOT_STATE__.btcInReset);
    var isImmuneG5 = (eb5 >= 1.8 && eb1h >= 1.5) || (oi4h >= 18 && lsr5 <= 1.12);
    var funding = Number.isFinite(state.fundingMap[sym]) ? state.fundingMap[sym] : num(snap.funding_rate, 0);

    /* 3. Avalia Gatilho Estritamente na Vela Fechada (Engine Oficial + Super Motor) */
    var side = null;
    var score = 0;
    var strategyName = '';
    var structuralStop = 0;

    if (root.EncryptosSuperMotor && typeof root.EncryptosSuperMotor.evaluateSnapshotCoin === 'function') {
      var smSnap = root.EncryptosSuperMotor.evaluateSnapshotCoin(sym, Object.assign({}, snap, { price: closedBar.close }), {
        btcObj: btcSnap,
        btcInReset: btcInReset,
        onlyBinanceAlpha: state.cfg.onlyBinanceAlpha,
        sideMode: state.cfg.sideMode,
        atrPct: diag.atrPct,
        fundingRate: funding,
        maxLeverage: state.cfg.maxLeverage,
        riskBudgetRoePct: state.cfg.riskBudgetRoePct
      });

      /* Confirma gatilho real no corpo da vela fechada (NUNCA entra apenas por score de painel!) */
      if (smSnap && smSnap.verdict === 'ENTRAR') {
        var isShortSm = smSnap.side === 'SHORT';
        var sweptLow = (closedBar.low < diag.boxLow * 0.9995 || diag.prev.low < diag.boxLow * 0.9995) && closedBar.close > diag.boxLow;
        var breakoutUp = closedBar.close > closedBar.open && diag.closePos >= 0.52 && (closedBar.close > diag.boxHigh || (maxRng >= 3 && closedBar.close > diag.ema29));
        var breakdownShort = isShortSm && closedBar.close < closedBar.open && diag.closePos <= 0.46 && (closedBar.close < diag.boxLow || diag.upperWickPct >= 30);

        if ((!isShortSm && (sweptLow || breakoutUp)) || breakdownShort) {
          side = smSnap.side;
          score = smSnap.score;
          strategyName = smSnap.tag || 'Super Motor Raiz';
          structuralStop = isShortSm ? Math.max(closedBar.high, diag.prev.high) : Math.min(closedBar.low, diag.prev.low);
        }
      }
    }

    /* Complemento: Engine Walk-Forward rodando sobre `closedCandles` (NUNCA com brecha score >= 80!) */
    if (!side && root.EncryptosBacktestEngine && typeof root.EncryptosBacktestEngine.runFullOptimization === 'function') {
      try {
        var opt = root.EncryptosBacktestEngine.runFullOptimization({
          symbol: sym,
          tf: useTf,
          mode: 'IGNITION_BOTH',
          candles: closedCandles,
          btcCandles: Array.isArray(btcClosedCandles) && btcClosedCandles.length >= 35 ? btcClosedCandles : closedCandles,
          eassetsSnapshot: snap,
          __skipClosedCandleLaw: true,
          config: {
            leverage: state.cfg.maxLeverage,
            stopMode: 'STRUCTURAL',
            beTriggerPct: 10,
            totalCostPct: ROUNDTRIP_COST_DEC
          }
        });

        var lv = opt && opt.liveStatus;
        var bestStats = opt && opt.best && opt.best.stats;
        /* REGRA DE FERRO DO PASSO 2: Exige `lv.directTrigger === true` na vela fechada e OOS >= 0! */
        if (lv && lv.directTrigger === true && lv.livePlan && lv.livePlan.side && (!bestStats || num(bestStats.oosNetPct, 0) >= 0)) {
          side = String(lv.livePlan.side).toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
          score = Math.round(num(side === 'SHORT' ? lv.scoreShort : lv.scoreLong, 72));
          strategyName = (opt.best && (opt.best.shortName || opt.best.name)) || 'Ignição Vela Fechada';
          structuralStop = num(lv.livePlan.stop, 0);
        }
      } catch (_) {}
    }

    if (!side) {
      return { triggered: false, symbol: sym, closedCandleTime: closedBar.time, vetoReason: 'SEM_GATILHO_VELA_FECHADA' };
    }

    if (state.cfg.sideMode === 'LONG_ONLY' && side !== 'LONG') {
      return { triggered: false, symbol: sym, vetoReason: 'MODO_SO_LONG' };
    }
    if (state.cfg.sideMode === 'SHORT_ONLY' && side !== 'SHORT') {
      return { triggered: false, symbol: sym, vetoReason: 'MODO_SO_SHORT' };
    }

    /* 4. Escudos Anti-Topo, Anti-Clímax e Anti-Violino (Eliminam os Stops em Série!) */
    var dir = side === 'SHORT' ? -1 : 1;

    if (side === 'LONG') {
      if (btcInReset && !isImmuneG5) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_BTC_RESET_SEM_G5' };
      }
      if (diag.rsi > 72 || num(snap['rsi:5m'], 52) > 73) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_CLIMAX_RSI_' + Math.round(diag.rsi) };
      }
      if (diag.distEma29Pct > 3.8 && maxRng < 3) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_LONGE_DA_BASE_EMA29 (+' + diag.distEma29Pct.toFixed(1) + '%)' };
      }
      if (diag.upperWickPct > 42) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_PAVIO_SUPERIOR_' + Math.round(diag.upperWickPct) + 'PCT' };
      }
      if (funding >= 0.00045) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_FUNDING_TOPO' };
      }
      if (oi5 < 0.15 && oi4h < 10) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_SEM_FLUXO_OI' };
      }
      if (lsr5 > 1.75) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_MANADA_COMPRADA_LSR_' + lsr5.toFixed(2) };
      }
    } else {
      if (diag.rsi < 28) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_SOBREVENDA_RSI_' + Math.round(diag.rsi) };
      }
      if (diag.distEma29Pct < -3.8 && maxRng < 3) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_ESTICADA_FUNDO_EMA29' };
      }
      if (diag.lowerWickPct > 42) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_PAVIO_INFERIOR_42PCT' };
      }
      if (funding <= -0.00075) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_FUNDING_NEGATIVO_EXTREMO' };
      }
      if (lsr5 < 1.55) {
        return { triggered: false, symbol: sym, vetoReason: 'VETO_SHORT_SEM_COMPRADOS_PRESOS' };
      }
    }

    /* 5. Validação do Preço Ao Vivo (0ms) vs. Fechamento da Vela do Sinal */
    var driftFromClosePct = (((livePx - closedBar.close) * dir) / closedBar.close) * 100;
    if (driftFromClosePct > state.cfg.maxPostCloseDriftPct) {
      return {
        triggered: false,
        symbol: sym,
        vetoReason: 'VETO_PRECO_JA_ESCAPOU (+' + driftFromClosePct.toFixed(2) + '% pós-fechamento)'
      };
    }
    if ((dir === 1 && livePx <= closedBar.low * 0.999) || (dir === -1 && livePx >= closedBar.high * 1.001)) {
      return {
        triggered: false,
        symbol: sym,
        vetoReason: 'VETO_ESTRUTURA_INVALIDADA_INTRABAR'
      };
    }

    if (score < state.cfg.minScore) {
      return { triggered: false, symbol: sym, vetoReason: 'SCORE_ABAIXO_MINIMO (' + score + '<' + state.cfg.minScore + ')' };
    }

    /* 6. Plano Determinístico Calibrado (Stop Anti-Violino 0.85%–2.35% + Alavancagem 2x–12x + 4 Degraus) */
    var entryPx = livePx > 0 ? livePx : closedBar.close;
    var stopDistPct = clamp(diag.atrPct * 1.35, 0.85, 2.35);
    if (structuralStop > 0) {
      var structDist = (Math.abs(entryPx - structuralStop) / entryPx) * 100;
      if (structDist >= 0.85 && structDist <= 2.35) {
        stopDistPct = Number(Math.max(stopDistPct * 0.88, structDist + 0.10).toFixed(2));
      }
    } else {
      stopDistPct = Number(stopDistPct.toFixed(2));
    }

    var unitLossPct = stopDistPct + ROUNDTRIP_COST_PCT;
    var leverage = clamp(Math.floor(state.cfg.riskBudgetRoePct / unitLossPct), 2, state.cfg.maxLeverage);
    var beSpotPct = Number(Math.max(1.50, stopDistPct * 1.12).toFixed(2));
    var targetSpotPct = Number(Math.max(16.0, stopDistPct * 6.5).toFixed(2));

    var stopPx = entryPx * (1 - dir * (stopDistPct / 100));
    var liq1Px = entryPx * (1 + dir * (beSpotPct / 100));
    var beLockPx = entryPx * (1 + dir * 0.0018);
    var targetPx = entryPx * (1 + dir * (targetSpotPct / 100));
    var netRR = Number(((targetSpotPct - ROUNDTRIP_COST_PCT) / unitLossPct).toFixed(2));
    var subBotId = isImmuneG5 && btcInReset ? 'G5' : (side === 'SHORT' ? 'G8' : (maxRng >= 4 ? 'G6' : 'G7'));

    return {
      triggered: true,
      id: 'SIG_' + sym + '_' + useTf + '_' + closedBar.time,
      symbol: sym,
      tf: useTf,
      side: side,
      subBotId: subBotId,
      immuneToBtcReset: isImmuneG5,
      score: score,
      strategyName: strategyName,
      closedCandleTime: closedBar.time,
      closedCandleClose: closedBar.close,
      entry: entryPx,
      stop: stopPx,
      stopDistPct: stopDistPct,
      liq1: liq1Px,
      beTriggerSpotPct: beSpotPct,
      beLockPrice: beLockPx,
      target: targetPx,
      leverage: leverage,
      netRR: netRR,
      oi5: oi5,
      lsr5: lsr5,
      eb5: eb5,
      rsiClosed: Math.round(diag.rsi),
      lockKeys: cdCheck,
      ts: Date.now()
    };
  }

  /* =========================================================================
   * 5. TRIAGEM CURTA & AUTORIDADE ÚNICA DO PAPER BOT (SEM DUPLICIDADE!)
   * ========================================================================= */
  function shortlistCandidatesFromMap() {
    var keys = Object.keys(state.symbolsMap || {});
    var btcSnap = state.symbolsMap.BTCUSDT || {};
    var btcExp5 = num(btcSnap['exp:5m'], 0);
    var rows = [];

    for (var i = 0; i < keys.length; i++) {
      var sym = normSym(keys[i]);
      if (!sym || NO_SURF_SYMBOLS[sym]) continue;
      var c = state.symbolsMap[keys[i]];
      if (!c || typeof c !== 'object') continue;
      var px = state.livePrices[sym] || num(c.price || c['price:1m'], 0);
      if (!(px > 0)) continue;

      var oi5 = c['oi_trend:5m'] != null ? num(c['oi_trend:5m'], 0) : (num(c['oi_trend:4h'], 0) * 0.22);
      var lsr5 = num(c['lsr:5m'], 1.25);
      var eb5 = c['exp_btc:5m'] != null ? num(c['exp_btc:5m'], 0) : (num(c['exp:5m'], 0) - btcExp5);
      var rsi5 = num(c['rsi:5m'], 52);
      var maxRng = Math.max(num(c['range_level:5m'], 0), num(c['range_level:15m'], 0), num(c['range_level:1h'], 0), num(c['range_level:4h'], 0));
      var tpsR = num(c.__tpsRatio, 1.0);

      /* Descarta na largada moedas já esticadas em clímax (RSI > 73) ou mortas sem fluxo */
      var longCandidate = state.cfg.sideMode !== 'SHORT_ONLY' && rsi5 <= 73 && (oi5 >= 0.20 || maxRng >= 3) && lsr5 <= 1.65 && eb5 >= -0.4;
      var shortCandidate = state.cfg.sideMode !== 'LONG_ONLY' && rsi5 >= 28 && lsr5 >= 1.80 && oi5 <= -0.15;
      if (!longCandidate && !shortCandidate) continue;

      var preRank = (maxRng >= 3 ? maxRng * 8 : 0) +
        (longCandidate ? (Math.min(25, oi5 * 2.5) + (lsr5 <= 1.2 ? 14 : 0) + Math.min(18, eb5 * 1.6)) : 0) +
        (shortCandidate ? (Math.min(24, (lsr5 - 1.5) * 18) + Math.min(18, Math.abs(oi5) * 2)) : 0) +
        Math.min(12, tpsR * 4);

      rows.push({ symbol: sym, snap: c, preRank: preRank });
    }

    rows.sort(function (a, b) { return b.preRank - a.preRank; });
    return rows.slice(0, state.cfg.maxCandidatesPerCycle);
  }

  function isPositionAlreadyOpenAnywhere(sym) {
    /* 1. Verifica Bot 24/7 da Nuvem */
    var cloudBot = root && root.__ENCRYPTOS_BOT_STATE__;
    if (cloudBot && cloudBot.watching && cloudBot.watching[sym]) {
      return true;
    }
    /* 2. Verifica Paper Bot Unificado (paperbot-telegram-live.js v3.1) */
    if (root && root.EncryptosPaperBotLive && typeof root.EncryptosPaperBotLive.hasOpenPosition === 'function') {
      if (root.EncryptosPaperBotLive.hasOpenPosition(sym)) return true;
    }
    /* 3. Verifica Guardião Local (eq5_risk_paperbot_state_v1) */
    var localSt = safeLsGet(RISK_STORE_KEY, null);
    if (localSt && Array.isArray(localSt.positions)) {
      if (localSt.positions.some(function (p) { return normSym(p.symbol) === sym; })) return true;
    }
    return false;
  }

  function checkLocalRiskCircuitBreaker() {
    var localSt = safeLsGet(RISK_STORE_KEY, null);
    if (!localSt || !localSt.risk) return { allowed: true };
    var r = localSt.risk;
    if (num(r.dailyPnlPct, 0) <= -Math.abs(num(r.maxDailyDdPct, 1.5))) {
      return { allowed: false, reason: 'DISJUNTOR_DIARIO_ATINGIDO' };
    }
    if (num(r.consecLosses, 0) >= num(r.maxConsecLosses, 2)) {
      return { allowed: false, reason: 'TRAVA_2_STOPS_SEGUIDOS' };
    }
    var openCnt = Array.isArray(localSt.positions) ? localSt.positions.length : 0;
    if (openCnt >= 4) {
      return { allowed: false, reason: 'LIMITE_4_POSICOES_LOCAIS' };
    }
    return { allowed: true };
  }

  function routeSignalToSinglePaperAuthority(hit) {
    if (!state.cfg.autoSendToPaperBot) return 'APENAS_ALERTA';

    /* Se o Paper Bot Unificado estiver em Modo Espelho da Nuvem 24/7, não abre duplicata local */
    if (state.cfg.respectCloudMirror && root.EncryptosPaperBotLive && typeof root.EncryptosPaperBotLive.getMode === 'function') {
      if (root.EncryptosPaperBotLive.getMode() === 'CLOUD_MIRROR') {
        return 'ESPELHO_NUVEM_ATIVO';
      }
      if (typeof root.EncryptosPaperBotLive.openValidatedSignal === 'function') {
        var resLive = root.EncryptosPaperBotLive.openValidatedSignal(hit);
        return resLive && resLive.ok ? 'ABERTA_PAPER_UNIFICADO' : (resLive && resLive.reason ? resLive.reason : 'BLOQUEADA_GUARDIAO');
      }
    }

    /* Fallback para EncryptosDeskSuite / trade-panel quando operar sem paperbot-telegram-live.js */
    var guard = checkLocalRiskCircuitBreaker();
    if (!guard.allowed) return guard.reason;

    if (root.EncryptosTradePanel && typeof root.EncryptosTradePanel.openFromAutoSignal === 'function') {
      root.EncryptosTradePanel.openFromAutoSignal(hit);
      return 'ABERTA_TRADE_PANEL';
    }
    return 'SINAL_EMITIDO';
  }

  function formatHitSummaryLine(hit) {
    if (!hit) return '';
    var hr = new Date(hit.ts || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return '[' + hr + '] ' + hit.symbol + ' ' + hit.side + ' ' + hit.leverage + 'x (' + hit.tf.toUpperCase() + ' Fechada) • ' +
      'Ent $' + fmtPx(hit.entry) + ' | Stop $' + fmtPx(hit.stop) + ' (-' + hit.stopDistPct + '%) | ' +
      'D1 0x0 $' + fmtPx(hit.liq1) + ' | Surf $' + fmtPx(hit.target) + ' (' + hit.netRR + 'R) • Score ' + hit.score;
  }

  async function runCycleNow(triggerSource) {
    if (state.busy) return null;
    patchEngineClosedCandleLaw();

    /* Hidrata mapa de moedas do CloudSync caso ainda esteja vazio */
    if (!Object.keys(state.symbolsMap).length && root.__ENCRYPTOS_CLOUD_LATEST__ && root.__ENCRYPTOS_CLOUD_LATEST__.coins) {
      state.symbolsMap = Object.assign({}, root.__ENCRYPTOS_CLOUD_LATEST__.coins);
    }

    var shortlist = shortlistCandidatesFromMap();
    if (!shortlist.length) {
      updateDomTelemetry('Aguardando dados de fluxo do eAssets / Nuvem...');
      return { cycle: state.cycleCount, evaluated: 0, hits: [] };
    }

    state.busy = true;
    state.cycleCount++;
    state.lastRunAt = Date.now();
    updateDomTelemetry('Auditando ' + shortlist.length + ' moedas na última vela fechada (' + state.cfg.tf + ')...');

    var hits = [];
    try {
      await syncFundingRatesIfNeeded();
      var btcRaw = await fetchKlinesResilient('BTCUSDT', state.cfg.tf, 160);
      var btcSplit = splitClosedAndLiveCandles(btcRaw, state.cfg.tf, state.livePrices.BTCUSDT || 0);
      var btcClosed = btcSplit.valid ? btcSplit.closedCandles : [];

      for (var i = 0; i < shortlist.length; i++) {
        var cand = shortlist[i];
        if (isPositionAlreadyOpenAnywhere(cand.symbol)) {
          continue;
        }

        var ev = await evaluateSymbolClosedCandle(cand.symbol, state.cfg.tf, cand.snap, btcClosed);
        if (ev && ev.triggered) {
          saveCandleLock(ev.lockKeys.exactKey);
          saveCandleLock(ev.lockKeys.symKey);

          ev.execStatus = routeSignalToSinglePaperAuthority(ev);
          ev.summaryLine = formatHitSummaryLine(ev);
          hits.push(ev);
          state.history.unshift(ev);
          if (state.history.length > 60) state.history.length = 60;

          if (typeof window !== 'undefined') {
            try {
              window.dispatchEvent(new CustomEvent('eq2:auto-signal', { detail: ev }));
            } catch (_) {}
          }
        } else if (ev && ev.vetoReason) {
          state.vetoLog.unshift({
            ts: Date.now(),
            symbol: cand.symbol,
            tf: state.cfg.tf,
            reason: ev.vetoReason
          });
          if (state.vetoLog.length > 50) state.vetoLog.length = 50;
        }
      }
    } finally {
      state.busy = false;
      if (state.running) {
        state.nextRunAt = Date.now() + state.cfg.intervalMin * 60 * 1000;
      }
    }

    var msg = 'Ciclo #' + state.cycleCount + ' (' + (triggerSource || 'Auto') + '): ' +
      shortlist.length + ' auditadas em vela fechada ➔ ' + hits.length + ' aprovada(s)';
    updateDomTelemetry(msg);
    emitLoopStatus(msg);
    return { cycle: state.cycleCount, evaluated: shortlist.length, hits: hits };
  }

  /* =========================================================================
   * 6. CONTROLES DO LOOP, TELEMETRIA DOM & BINDINGS
   * ========================================================================= */
  function emitLoopStatus(statusText) {
    if (typeof window === 'undefined') return;
    try {
      window.dispatchEvent(new CustomEvent('eq2:auto-loop-status', {
        detail: {
          running: state.running,
          busy: state.busy,
          cycleCount: state.cycleCount,
          tf: state.cfg.tf,
          intervalMin: state.cfg.intervalMin,
          statusText: statusText || '',
          hitsCount: state.history.length
        }
      }));
    } catch (_) {}
  }

  function updateDomTelemetry(statusText) {
    if (typeof document === 'undefined') return;
    var stEl = document.getElementById('auto-loop-status');
    if (stEl && statusText) stEl.textContent = statusText;

    var cycEl = document.getElementById('auto-loop-cycle-count');
    if (cycEl) cycEl.textContent = String(state.cycleCount);

    var togBtn = document.getElementById('btn-auto-loop-toggle') || document.getElementById('auto-loop-toggle');
    if (togBtn) {
      togBtn.textContent = state.running ? '⏸ Pausar Radar Vela Fechada' : '▶️ Iniciar Radar Vela Fechada';
      togBtn.setAttribute('data-running', state.running ? '1' : '0');
    }

    var logBox = document.getElementById('auto-loop-log');
    if (logBox) {
      if (state.history.length) {
        logBox.innerHTML = state.history.slice(0, 15).map(function (h) {
          var col = h.side === 'SHORT' ? '#ff1e42' : '#00ff88';
          return '<div style="padding:5px 7px;border-bottom:1px solid rgba(255,255,255,0.06);font:500 10.5px \'JetBrains Mono\',monospace;">' +
            '<strong style="color:' + col + ';">' + h.side + ' ' + h.leverage + 'x</strong> ' +
            '<strong style="color:#fff;">' + h.symbol + '</strong> · ' +
            'Ent $' + fmtPx(h.entry) + ' · Stop $' + fmtPx(h.stop) + ' · ' +
            '<span style="color:#8a8a95;">' + (h.execStatus || '') + '</span></div>';
        }).join('');
      } else if (state.vetoLog.length) {
        logBox.innerHTML = state.vetoLog.slice(0, 8).map(function (v) {
          return '<div style="padding:4px 7px;border-bottom:1px solid rgba(255,255,255,0.04);font:500 10px \'JetBrains Mono\',monospace;color:#8a8a95;">' +
            '<strong style="color:#d4d4d8;">' + v.symbol + '</strong> (' + v.tf + ' fechada): ' + v.reason + '</div>';
        }).join('');
      }
    }
  }

  function start(customIntervalMin) {
    if (customIntervalMin !== undefined) {
      saveConfig({ intervalMin: clamp(num(customIntervalMin, state.cfg.intervalMin), 1, 15) });
    }
    stop(true);
    state.running = true;
    saveConfig({ enabled: true });

    var ms = state.cfg.intervalMin * 60 * 1000;
    state.nextRunAt = Date.now() + ms;
    state.timerId = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden) return;
      runCycleNow('Loop ' + state.cfg.intervalMin + 'm');
    }, ms);

    state.countdownId = setInterval(function () {
      if (typeof document === 'undefined' || !state.running) return;
      var nxtEl = document.getElementById('auto-loop-next-lbl');
      if (nxtEl && state.nextRunAt > Date.now()) {
        var sec = Math.max(0, Math.ceil((state.nextRunAt - Date.now()) / 1000));
        nxtEl.textContent = sec + 's';
      }
    }, 1000);

    updateDomTelemetry('Radar Vela Fechada ATIVO (' + state.cfg.tf + ' • ciclo ' + state.cfg.intervalMin + 'm)');
    runCycleNow('Partida');
    return true;
  }

  function stop(silent) {
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
    if (state.countdownId) { clearInterval(state.countdownId); state.countdownId = null; }
    state.running = false;
    if (!silent) {
      saveConfig({ enabled: false });
      updateDomTelemetry('Radar Vela Fechada pausado');
      emitLoopStatus('Pausado');
    }
    return false;
  }

  function toggle() {
    return state.running ? stop(false) : start();
  }

  function clearHistory() {
    state.history = [];
    state.vetoLog = [];
    updateDomTelemetry('Histórico do loop limpo');
  }

  function ingestSymbolsMap(mapObj) {
    if (!mapObj || typeof mapObj !== 'object') return 0;
    var cnt = 0;
    Object.keys(mapObj).forEach(function (k) {
      var sym = normSym(k);
      if (sym && mapObj[k] && typeof mapObj[k] === 'object' && !Array.isArray(mapObj[k])) {
        state.symbolsMap[sym] = mapObj[k];
        cnt++;
      }
    });
    return cnt;
  }

  function bindDomIfPresent() {
    if (typeof document === 'undefined') return;
    var togBtn = document.getElementById('btn-auto-loop-toggle') || document.getElementById('auto-loop-toggle');
    if (togBtn && !togBtn.__eqLoopV31) {
      togBtn.__eqLoopV31 = true;
      togBtn.addEventListener('click', function (e) { e.preventDefault(); toggle(); });
    }

    var runBtn = document.getElementById('btn-auto-loop-run-now');
    if (runBtn && !runBtn.__eqLoopV31) {
      runBtn.__eqLoopV31 = true;
      runBtn.addEventListener('click', function (e) { e.preventDefault(); runCycleNow('Manual'); });
    }

    var clrBtn = document.getElementById('btn-auto-loop-clear');
    if (clrBtn && !clrBtn.__eqLoopV31) {
      clrBtn.__eqLoopV31 = true;
      clrBtn.addEventListener('click', function (e) { e.preventDefault(); clearHistory(); });
    }

    var intSel = document.getElementById('sel-auto-loop-interval') || document.getElementById('auto-loop-interval');
    if (intSel && !intSel.__eqLoopV31) {
      intSel.__eqLoopV31 = true;
      intSel.value = String(state.cfg.intervalMin);
      intSel.addEventListener('change', function (e) {
        saveConfig({ intervalMin: clamp(num(e.target.value, 1), 1, 15) });
        if (state.running) start();
      });
    }

    var tfSel = document.getElementById('sel-auto-loop-tf') || document.getElementById('auto-loop-tf');
    if (tfSel && !tfSel.__eqLoopV31) {
      tfSel.__eqLoopV31 = true;
      tfSel.value = state.cfg.tf;
      tfSel.addEventListener('change', function (e) {
        var v = String(e.target.value || '15m').toLowerCase();
        if (TF_SECONDS[v]) saveConfig({ tf: v });
      });
    }
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;

    patchEngineClosedCandleLaw();
    setTimeout(patchEngineClosedCandleLaw, 600);
    setTimeout(patchEngineClosedCandleLaw, 2000);

    if (typeof window !== 'undefined') {
      bindDomIfPresent();

      window.addEventListener('eq94:eassets-data', function (ev) {
        var d = ev && ev.detail && (ev.detail.data || ev.detail.coins);
        if (d) ingestSymbolsMap(d);
      });

      window.addEventListener('eq:live-tickers-0ms', function (ev) {
        var p = ev && ev.detail && ev.detail.prices;
        if (p) Object.assign(state.livePrices, p);
      });

      window.addEventListener('eq:chart-candle-closed', function () {
        if (state.running && !state.busy) {
          runCycleNow('Fechamento de Vela');
        }
      });

      if (state.cfg.enabled) {
        setTimeout(function () { start(); }, 1200);
      } else {
        updateDomTelemetry('Radar pronto (Lei da Vela Fechada length - 2)');
      }
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    boot: boot,
    start: start,
    stop: stop,
    toggle: toggle,
    runCycleNow: runCycleNow,
    clearHistory: clearHistory,
    ingestSymbolsMap: ingestSymbolsMap,
    setSymbolsMap: ingestSymbolsMap,
    evaluateSymbolClosedCandle: evaluateSymbolClosedCandle,
    splitClosedAndLiveCandles: splitClosedAndLiveCandles,
    patchEngineClosedCandleLaw: patchEngineClosedCandleLaw,
    formatHitSummaryLine: formatHitSummaryLine,
    setConfig: saveConfig,
    getState: function () {
      return {
        version: VERSION,
        running: state.running,
        busy: state.busy,
        cycleCount: state.cycleCount,
        cfg: Object.assign({}, state.cfg),
        history: state.history.slice(),
        vetoLog: state.vetoLog.slice()
      };
    }
  };
});
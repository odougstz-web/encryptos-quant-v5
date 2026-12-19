/**
 * ENCRYPTOS QUANT v5 — MÓDULO 3/5: PAINEL MACRO (6 CARDS), REGIME BTC RESET & MATRIZ 8 SUB-BOTS (G1 -> G8)
 * Arquivo Oficial: js/strategy/btc-regime-bots.js
 * Global / Node:   window.EncryptosBtcRegimeBots (v1.0.0)
 *
 * Responsabilidades Determinísticas (Zero-Build • UMD/IIFE • Safari iOS & Node.js 20 VM):
 *  1. Faixa Macro Superior (6 Cards):
 *     - Card 1 (BTC) e Card 2 (ETH): Preço, 1h / 4h / 24h, RSI 1h / 4h, EMA 4h, EXP 4h e Sparkline SVG;
 *     - Card 3 (Regime do Mercado): Estado, BTC 4h, Força Alts vs BTC, Long/Short BTC (% long) e Funding BTC;
 *     - Card 4 (Fear & Greed): Índice 0-100 + classificação + ontem (API pública alternative.me c/ cache 15m);
 *     - Card 5 (Amplitude do Mercado): % Subindo 1h, % Subindo 24h e % EMA 1h (alta vs baixa);
 *     - Card 6 (Resumo Alpha): Funding médio, % F1 ativo e Top 3 Altas / Top 3 Quedas clicáveis.
 *  2. Detector Determinístico de BTC em Reset (RSI <= 35 do 15m ao 4h, queda 30m <= -1% ou 1h <= -1,2%);
 *  3. Matriz Viva dos 8 Sub-Bots (G1 a G8) com regras individuais de bloqueio/liberação e regra de
 *     defesa (-15% da margem nas posições negativas em todos os bots, exceto G5);
 *  4. Hook aditivo em window.EncryptosBacktestEngine e API pública para o Scanner (Módulo 4) e Bot Nuvem.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosBtcRegimeBots = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST = 0.0015; // 0,10% taxas Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-btc-regime-bots-style-v1';
  var LS_PREFS_KEY = 'eq5_btc_regime_prefs_v1';
  var LS_FNG_KEY = 'eq5_fng_cache_v1';
  var FNG_TTL_MS = 15 * 60 * 1000;
  var KLINE_TTL_MS = 30000;

  var klineCache = new Map();

  /* =========================================================================
   * 1. CATÁLOGO DOS 8 SUB-BOTS (G1 -> G8) E REGRAS POR REGIME DO BTC
   * ========================================================================= */
  var BOT_DEFS = Object.freeze([
    {
      id: 'G1',
      name: 'Flush na Acumulação',
      color: '#3b82f6',
      ruleText: 'sem entrada nova com o BTC em reset (RSI <= 35 do 15m ao 4h)',
      exemptFromResetStop: false
    },
    {
      id: 'G2',
      name: 'Compressão nas Médias',
      color: '#f59e0b',
      ruleText: 'sem entrada nova com o BTC em reset (RSI <= 35 do 15m ao 4h)',
      exemptFromResetStop: false
    },
    {
      id: 'G3',
      name: 'Top 20 que Segurou o Reset',
      color: '#ec4899',
      ruleText: 'sem entrada nova com o BTC em reset (RSI <= 35 do 15m ao 4h); a caça do Top 20 é depois do fim',
      exemptFromResetStop: false
    },
    {
      id: 'G4',
      name: 'Correção no Top 10',
      color: '#22c55e',
      ruleText: 'regra própria: trava no RESET confirmado ou com o BTC <= -1% em 30 min',
      exemptFromResetStop: false
    },
    {
      id: 'G5',
      name: 'Fundo Alpha Pós-Reset',
      color: '#38bdf8',
      ruleText: 'procura Alpha que não acompanhou a queda do BTC e entra na recuperação',
      exemptFromResetStop: true
    },
    {
      id: 'G6',
      name: 'Flush no Fundo Comprimido',
      color: '#a855f7',
      ruleText: 'regra própria: não olha o reset',
      exemptFromResetStop: false
    },
    {
      id: 'G7',
      name: 'LONG HUNTER',
      color: '#f97316',
      ruleText: 'regra própria: recusa se o BTC cair na última hora',
      exemptFromResetStop: false
    },
    {
      id: 'G8',
      name: 'Virada de Movimento',
      color: '#6366f1',
      ruleText: 'regra própria: trava só no RESET confirmado',
      exemptFromResetStop: false
    }
  ]);

  /* =========================================================================
   * 2. UTILITÁRIOS SEGUROS (SAFARI iOS & NODE.JS 20)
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

  function escHtml(str) {
    return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function shortSym(sym) {
    return String(sym || '').trim().toUpperCase().replace(/USDT$/, '');
  }

  function fmtPriceBr(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    var dec = n >= 1000 ? 1 : (n >= 10 ? 2 : (n >= 1 ? 3 : 5));
    try {
      return n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    } catch (_) {
      return n.toFixed(dec);
    }
  }

  function fmtSigned(v, dec, suf) {
    var d = dec === undefined ? 2 : dec;
    var s = suf === undefined ? '' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(d) + s;
  }

  function fmtDateShort(tsMs) {
    var d = new Date(tsMs || Date.now());
    var pad = function (x) { return String(x).padStart(2, '0'); };
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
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

  function calcRsiLast(closes, period) {
    var p = period || 14;
    var n = Array.isArray(closes) ? closes.length : 0;
    if (n < 4) return 50;
    var avgG = 0, avgL = 0, seed = Math.min(p, n - 1);
    for (var i = 1; i <= seed; i++) {
      var diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgG += diff; else avgL -= diff;
    }
    avgG /= seed;
    avgL /= seed;
    for (var j = seed + 1; j < n; j++) {
      var d = closes[j] - closes[j - 1];
      avgG = (avgG * (p - 1) + (d > 0 ? d : 0)) / p;
      avgL = (avgL * (p - 1) + (d < 0 ? -d : 0)) / p;
    }
    if (avgL === 0) return avgG === 0 ? 50 : 95;
    return Number((100 - (100 / (1 + avgG / avgL))).toFixed(1));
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

  function getLiveEassetsCoins() {
    if (!root) return {};
    try {
      var c = root.__ENCRYPTOS_CLOUD_LATEST__ && (root.__ENCRYPTOS_CLOUD_LATEST__.coins || root.__ENCRYPTOS_CLOUD_LATEST__.data);
      if (c && typeof c === 'object' && Object.keys(c).length) return c;
    } catch (_) {}
    var ls = safeLsGet('eq_cloud_standardized_latest_v1', null);
    return (ls && (ls.coins || ls.data)) ? (ls.coins || ls.data) : {};
  }

  /* =========================================================================
   * 3. FEEDS GRATUITOS (BINANCE KLINES / FUNDING + FEAR & GREED ALTERNATIVE.ME)
   * ========================================================================= */
  async function fetchJsonSafe(url, timeoutMs) {
    if (typeof fetch !== 'function') return null;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 4500) : null;
    try {
      var r = await fetch(url, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' });
      if (tm) clearTimeout(tm);
      if (!r || !r.ok) return null;
      return await r.json();
    } catch (_) {
      if (tm) clearTimeout(tm);
      return null;
    }
  }

  async function fetchKlinesResilient(symbol, interval, limit) {
    var key = symbol + ':' + interval + ':' + limit;
    var hit = klineCache.get(key);
    if (hit && (Date.now() - hit.ts) < KLINE_TTL_MS) return hit.rows;

    var urls = [
      'https://fapi.binance.com/fapi/v1/klines?symbol=' + symbol + '&interval=' + interval + '&limit=' + limit,
      'https://data-api.binance.vision/api/v3/klines?symbol=' + symbol + '&interval=' + interval + '&limit=' + limit
    ];
    for (var i = 0; i < urls.length; i++) {
      var arr = await fetchJsonSafe(urls[i], 4200);
      if (Array.isArray(arr) && arr.length >= 10) {
        var rows = arr.map(function (k) {
          return {
            time: Math.floor(Number(k[0]) / 1000),
            open: parseFloat(k[1]),
            high: parseFloat(k[2]),
            low: parseFloat(k[3]),
            close: parseFloat(k[4])
          };
        });
        klineCache.set(key, { ts: Date.now(), rows: rows });
        return rows;
      }
    }
    return [];
  }

  async function fetchFearAndGreed() {
    var cached = safeLsGet(LS_FNG_KEY, null);
    if (cached && cached.ts && (Date.now() - cached.ts) < FNG_TTL_MS) {
      return cached;
    }
    var json = await fetchJsonSafe('https://api.alternative.me/fng/?limit=2', 4500);
    if (json && Array.isArray(json.data) && json.data.length) {
      var cur = json.data[0];
      var prev = json.data[1] || cur;
      var pack = {
        value: clamp(num(cur.value, 50), 0, 100),
        classification: String(cur.value_classification || 'Neutral'),
        yesterday: clamp(num(prev.value, 50), 0, 100),
        ts: Date.now()
      };
      safeLsSet(LS_FNG_KEY, pack);
      return pack;
    }
    return cached || { value: 50, classification: 'Neutral', yesterday: 50, ts: 0 };
  }

  async function fetchFundingOverview() {
    var raw = await fetchJsonSafe('https://fapi.binance.com/fapi/v1/premiumIndex', 4500);
    if (!Array.isArray(raw) || !raw.length) {
      var btcSingle = await fetchJsonSafe('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT', 3500);
      var fBtc = btcSingle ? num(btcSingle.lastFundingRate, 0.0001) : 0.0001;
      return { btcFunding: fBtc, avgFunding: fBtc, count: 1 };
    }
    var btcFunding = 0.0001;
    var sum = 0, cnt = 0;
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i];
      if (!it || !it.symbol || !String(it.symbol).endsWith('USDT')) continue;
      var fr = num(it.lastFundingRate, null);
      if (fr === null) continue;
      if (it.symbol === 'BTCUSDT') btcFunding = fr;
      sum += fr;
      cnt++;
    }
    return {
      btcFunding: btcFunding,
      avgFunding: cnt > 0 ? (sum / cnt) : btcFunding,
      count: cnt
    };
  }

  /* =========================================================================
   * 4. CÁLCULO DETERMINÍSTICO: CARD ASSET (BTC/ETH), AMPLITUDE, RESET & G1-G8
   * ========================================================================= */
  function buildMajorAssetSummary(symbol, coinEas, k15m, k1h, k4h) {
    var c15 = Array.isArray(k15m) ? k15m : [];
    var c1h = Array.isArray(k1h) ? k1h : [];
    var c4h = Array.isArray(k4h) ? k4h : [];

    var price = (c15.length && c15[c15.length - 1].close) ||
      (c1h.length && c1h[c1h.length - 1].close) ||
      readEasScalar(coinEas, 'price') || 0;

    var pctBetween = function (arr, back) {
      if (!arr.length) return null;
      var last = arr[arr.length - 1].close;
      var ref = arr[Math.max(0, arr.length - 1 - back)].close;
      return ref > 0 ? Number((((last - ref) / ref) * 100).toFixed(2)) : 0;
    };

    var chg30m = pctBetween(c15, 2);
    var chg1h = c1h.length >= 2 ? pctBetween(c1h, 1) : (c15.length >= 5 ? pctBetween(c15, 4) : num(readEasScalar(coinEas, 'exp:1h'), 0) * 0.15);
    var chg4h = c4h.length >= 2 ? pctBetween(c4h, 1) : (c1h.length >= 5 ? pctBetween(c1h, 4) : num(readEasScalar(coinEas, 'exp:4h'), 0) * 0.25);
    var chg24h = readEasScalar(coinEas, 'price_change:1D');
    if (chg24h === null && c1h.length >= 25) chg24h = pctBetween(c1h, 24);
    if (chg24h === null) chg24h = 0;

    var rsi15m = c15.length >= 16 ? calcRsiLast(c15.map(function (b) { return b.close; }), 14) : (readEasScalar(coinEas, 'rsi:5m') || 50);
    var rsi1h = c1h.length >= 16 ? calcRsiLast(c1h.map(function (b) { return b.close; }), 14) : (readEasScalar(coinEas, 'rsi:30m') || rsi15m);
    var rsi4h = c4h.length >= 16 ? calcRsiLast(c4h.map(function (b) { return b.close; }), 14) : rsi1h;

    var ema4hDir = 'neutra';
    var exp4hVal = readEasScalar(coinEas, 'exp:4h');
    if (c4h.length >= 25) {
      var cls4 = c4h.map(function (b) { return b.close; });
      var e9 = calcEmaSeries(cls4, 9);
      var e21 = calcEmaSeries(cls4, 21);
      var li = cls4.length - 1;
      if (cls4[li] > e21[li] && e9[li] > e21[li]) ema4hDir = 'alta';
      else if (cls4[li] < e21[li] && e9[li] < e21[li]) ema4hDir = 'baixa';
      if (exp4hVal === null && e21[li] > 0) {
        exp4hVal = Number((((e9[li] - e21[li]) / e21[li]) * 1000).toFixed(1));
      }
    } else if (exp4hVal !== null) {
      ema4hDir = exp4hVal > 1.5 ? 'alta' : (exp4hVal < -1.5 ? 'baixa' : 'neutra');
    }

    var spark = (c1h.length >= 8 ? c1h.slice(-24) : c15.slice(-24)).map(function (b) { return b.close; });
    var lsr5m = readEasScalar(coinEas, 'lsr:5m');

    return {
      symbol: symbol,
      price: price,
      chg30m: chg30m !== null ? chg30m : 0,
      chg1h: Number((chg1h || 0).toFixed(2)),
      chg4h: Number((chg4h || 0).toFixed(2)),
      chg24h: Number((chg24h || 0).toFixed(2)),
      rsi15m: Number(rsi15m.toFixed(1)),
      rsi1h: Number(rsi1h.toFixed(1)),
      rsi4h: Number(rsi4h.toFixed(1)),
      ema4hDir: ema4hDir,
      exp4h: exp4hVal !== null ? Number(exp4hVal.toFixed(1)) : 0,
      lsr5m: lsr5m,
      spark: spark
    };
  }

  function computeMarketBreadth(coinsMap) {
    var map = coinsMap || getLiveEassetsCoins();
    var syms = Object.keys(map).filter(function (s) {
      return s.endsWith('USDT') && s !== 'BTCUSDT' && map[s] && typeof map[s] === 'object';
    });

    var total = syms.length;
    var up1h = 0, up24h = 0, ema1hBull = 0, ema1hBear = 0, f1Count = 0;
    var movers = [];

    for (var i = 0; i < total; i++) {
      var sym = syms[i];
      var c = map[sym];
      var exp1h = readEasScalar(c, 'exp:1h');
      var exp4h = readEasScalar(c, 'exp:4h');
      var chg24 = readEasScalar(c, 'price_change:1D');
      var ema1m = readEasScalar(c, 'ema_trend:1m');
      var eb1h = readEasScalar(c, 'exp_btc:1h');

      if ((exp1h !== null && exp1h > 0) || (exp1h === null && (ema1m || 0) > 0)) up1h++;
      if (chg24 !== null && chg24 > 0) up24h++;

      if (exp1h !== null) {
        if (exp1h >= 0.5) ema1hBull++;
        else if (exp1h <= -0.5) ema1hBear++;
      } else if (ema1m !== null) {
        if (ema1m >= 2) ema1hBull++;
        else if (ema1m <= -2) ema1hBear++;
      }

      // Contagem F1 ativa (usa Módulo 1 se carregado, ou proxy estrutural 1h/4h)
      var isF1 = (exp4h !== null && exp4h > -1 && exp1h !== null && exp1h > 0 && (eb1h === null || eb1h >= 0));
      if (isF1) f1Count++;

      if (chg24 !== null) {
        movers.push({ symbol: sym, shortSym: shortSym(sym), chg24h: Number(chg24.toFixed(1)) });
      }
    }

    movers.sort(function (a, b) { return b.chg24h - a.chg24h; });
    var topGainers = movers.slice(0, 3);
    var topLosers = movers.slice(-3).reverse();

    return {
      totalCoins: total,
      up1hPct: total > 0 ? Math.round((up1h / total) * 100) : 0,
      up24hPct: total > 0 ? Math.round((up24h / total) * 100) : 0,
      ema1hBullPct: total > 0 ? Math.round((ema1hBull / total) * 100) : 0,
      ema1hBearPct: total > 0 ? Math.round((ema1hBear / total) * 100) : 0,
      f1ActivePct: total > 0 ? Math.round((f1Count / total) * 100) : 0,
      topGainers: topGainers,
      topLosers: topLosers
    };
  }

  /**
   * Avalia o Regime do BTC e determina exatamente quais dos 8 Sub-Bots (G1 -> G8)
   * estão ATIVOS, ATIVOS COM FILTRO ou BLOQUEADOS PELO REGIME BTC.
   */
  function evaluateBtcRegime(btcSummary, breadth, fundingPack, prevState) {
    var b = btcSummary || { price: 0, chg30m: 0, chg1h: 0, chg4h: 0, chg24h: 0, rsi15m: 50, rsi1h: 50, rsi4h: 50, ema4hDir: 'neutra', exp4h: 0, lsr5m: 1.4 };
    var br = breadth || { up1hPct: 50, up24hPct: 50 };
    var fnd = fundingPack || { btcFunding: 0.0001, avgFunding: 0.0001 };

    var rsiMin = Math.min(b.rsi15m, b.rsi1h, b.rsi4h);
    var resetConfirmed = b.rsi1h <= 35 || b.rsi4h <= 35 || (b.rsi15m <= 30 && b.chg1h <= -1.0);
    var resetEntering = !resetConfirmed && (b.rsi15m <= 35 || (b.rsi15m <= 37 && b.chg30m <= -0.8));
    var inAnyReset = resetConfirmed || resetEntering;
    var btcDump30m = b.chg30m <= -1.0;
    var btcFalling1h = b.chg1h <= -0.6;

    var regimeCode = 'LATERAL';
    var regimeLabel = 'Mercado lateral';
    var regimeTone = 'sem-neutral';

    if (resetConfirmed) {
      regimeCode = 'RESET_CONFIRMED';
      regimeLabel = 'BTC EM RESET CONFIRMADO';
      regimeTone = 'sem-bad';
    } else if (resetEntering) {
      regimeCode = 'RESET_ENTERING';
      regimeLabel = 'BTC ENTRANDO EM RESET';
      regimeTone = 'sem-warn';
    } else if (b.ema4hDir === 'alta' && b.chg4h >= 0.45 && br.up1hPct >= 55) {
      regimeCode = 'BULL_TREND';
      regimeLabel = 'Tendência de alta';
      regimeTone = 'sem-great';
    } else if (b.ema4hDir === 'baixa' && b.chg4h <= -0.65) {
      regimeCode = 'BEAR_PRESSURE';
      regimeLabel = 'Pressão vendedora';
      regimeTone = 'sem-bad';
    }

    var sinceTs = (prevState && prevState.inAnyReset && inAnyReset && prevState.sinceTs)
      ? prevState.sinceTs
      : Date.now();

    var lsrVal = b.lsr5m !== null ? b.lsr5m : 1.5;
    var longPct = Number(((lsrVal / (1 + lsrVal)) * 100).toFixed(1));
    // Proxy de variação relativa de dominância (BTC 4h vs amplitude de altcoins)
    var domDelta4h = Number(((b.chg4h || 0) - ((br.up1hPct - 50) * 0.02)).toFixed(2));

    var regimeObj = {
      code: regimeCode,
      label: regimeLabel,
      tone: regimeTone,
      inAnyReset: inAnyReset,
      resetEntering: resetEntering,
      resetConfirmed: resetConfirmed,
      btcDump30m: btcDump30m,
      btcFalling1h: btcFalling1h,
      triggerTf: b.rsi15m <= 35 ? ('15m ' + b.rsi15m.toFixed(1)) : (b.rsi1h <= 35 ? ('1h ' + b.rsi1h.toFixed(1)) : ('4h ' + b.rsi4h.toFixed(1))),
      rsi15m: b.rsi15m,
      rsi1h: b.rsi1h,
      rsi4h: b.rsi4h,
      rsiMin: rsiMin,
      chg30m: b.chg30m,
      chg1h: b.chg1h,
      chg4h: b.chg4h,
      domDelta4h: domDelta4h,
      lsr: Number(lsrVal.toFixed(2)),
      longPct: longPct,
      btcFundingPct: Number((fnd.btcFunding * 100).toFixed(4)),
      avgFundingPct: Number((fnd.avgFunding * 100).toFixed(4)),
      sinceTs: sinceTs,
      negativePositionsMaxMarginLossPct: inAnyReset ? -15 : null,
      ts: Date.now()
    };

    var bots = evaluateSubBots(regimeObj);
    var blockedCount = bots.filter(function (x) { return !x.allowed; }).length;
    regimeObj.blockedBotsCount = blockedCount;
    regimeObj.totalBotsCount = bots.length;
    regimeObj.bots = bots;

    return regimeObj;
  }

  function evaluateSubBots(regime) {
    var r = regime || { inAnyReset: false, resetConfirmed: false, btcDump30m: false, btcFalling1h: false };
    return BOT_DEFS.map(function (def) {
      var allowed = true;
      var statusLabel = 'ATIVO';
      var statusTone = 'ok'; // 'ok' | 'warn' | 'blocked'

      if (def.id === 'G1' || def.id === 'G2' || def.id === 'G3') {
        if (r.inAnyReset) {
          allowed = false;
          statusLabel = 'BLOQUEADO PELO REGIME BTC';
          statusTone = 'blocked';
        } else if (def.id === 'G3') {
          statusLabel = 'ATIVO — CAÇA PÓS-RESET';
          statusTone = 'ok';
        }
      } else if (def.id === 'G4') {
        if (r.resetConfirmed || r.btcDump30m) {
          allowed = false;
          statusLabel = 'BLOQUEADO PELO REGIME BTC';
          statusTone = 'blocked';
        } else {
          statusLabel = 'ATIVO — REGRA PRÓPRIA';
          statusTone = 'ok';
        }
      } else if (def.id === 'G5') {
        allowed = true;
        statusLabel = r.inAnyReset ? 'ATIVO DURANTE RESET' : 'ATIVO — ALPHA';
        statusTone = 'ok';
      } else if (def.id === 'G6') {
        allowed = true;
        statusLabel = 'ATIVO — REGRA PRÓPRIA';
        statusTone = 'ok';
      } else if (def.id === 'G7') {
        if (r.btcFalling1h) {
          allowed = false;
          statusLabel = 'RECUSADO (BTC CAINDO 1H)';
          statusTone = 'blocked';
        } else {
          statusLabel = 'ATIVO COM FILTRO';
          statusTone = 'warn';
        }
      } else if (def.id === 'G8') {
        if (r.resetConfirmed) {
          allowed = false;
          statusLabel = 'BLOQUEADO PELO REGIME BTC';
          statusTone = 'blocked';
        } else if (r.resetEntering) {
          allowed = false;
          statusLabel = 'BLOQUEADO PELO REGIME BTC';
          statusTone = 'blocked';
        } else {
          statusLabel = 'ATIVO — VIRADA';
          statusTone = 'ok';
        }
      }

      return {
        id: def.id,
        name: def.name,
        color: def.color,
        ruleText: def.ruleText,
        exemptFromResetStop: def.exemptFromResetStop,
        allowed: allowed,
        statusLabel: statusLabel,
        statusTone: statusTone
      };
    });
  }

  function isBotAllowed(botId, regimeOverride) {
    var reg = regimeOverride || state.regime;
    if (!reg || !Array.isArray(reg.bots)) return true;
    var target = String(botId || '').toUpperCase();
    for (var i = 0; i < reg.bots.length; i++) {
      if (reg.bots[i].id === target) return reg.bots[i].allowed;
    }
    return true;
  }

  /* =========================================================================
   * 5. RENDERIZAÇÃO STEALTH CARBONO (FAIXA 6 CARDS + BANNER RESET + G1 -> G8)
   * ========================================================================= */
  var state = {
    mounted: false,
    busy: false,
    macroOpen: true,
    botsOpen: true,
    btc: null,
    eth: null,
    breadth: null,
    fng: { value: 50, classification: 'Neutral', yesterday: 50 },
    funding: { btcFunding: 0.0001, avgFunding: 0.0001 },
    regime: null
  };

  function loadPrefs() {
    var p = safeLsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {
      if (typeof p.macroOpen === 'boolean') state.macroOpen = p.macroOpen;
      if (typeof p.botsOpen === 'boolean') state.botsOpen = p.botsOpen;
    }
  }

  function savePrefs() {
    safeLsSet(LS_PREFS_KEY, { macroOpen: state.macroOpen, botsOpen: state.botsOpen });
  }

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.eq-m3-wrap{margin:10px 0 12px 0;font-family:"Inter",-apple-system,sans-serif;color:#f4f4f5;}' +
      '.eq-m3-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-variant-numeric:tabular-nums;}' +
      '.eq-m3-grid6{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}' +
      '@media(min-width:768px){.eq-m3-grid6{grid-template-columns:repeat(3,minmax(0,1fr));}}' +
      '@media(min-width:1200px){.eq-m3-grid6{grid-template-columns:repeat(6,minmax(0,1fr));}}' +
      '.eq-m3-card{background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:10px 11px;display:flex;flex-direction:column;justify-content:space-between;gap:5px;min-width:0;}' +
      '.eq-m3-fng-bar{position:relative;height:7px;border-radius:999px;background:linear-gradient(90deg,#ff1e42 0%,#f97316 38%,#eab308 56%,#22c55e 78%,#00ff88 100%);margin:6px 0;}' +
      '.eq-m3-fng-pin{position:absolute;top:-3px;width:4px;height:13px;border-radius:2px;background:#ffffff;box-shadow:0 0 8px #ffffff;transform:translateX(-50%);}' +
      '.eq-m3-breadth-track{height:6px;border-radius:999px;background:#141418;overflow:hidden;border:1px solid #232329;}' +
      '.eq-m3-breadth-fill{height:100%;border-radius:999px;transition:width .3s ease;}' +
      '.eq-m3-banner{margin-top:8px;border-radius:14px;padding:12px 14px;border:1px solid #232329;background:#0c0c0e;position:relative;overflow:hidden;}' +
      '.eq-m3-banner.is-reset{border-color:rgba(249,115,22,0.55);background:repeating-linear-gradient(-45deg,rgba(249,115,22,0.08) 0px,rgba(249,115,22,0.08) 12px,rgba(12,12,14,0.96) 12px,rgba(12,12,14,0.96) 24px);}' +
      '.eq-m3-banner.is-confirmed{border-color:rgba(255,30,66,0.6);background:repeating-linear-gradient(-45deg,rgba(255,30,66,0.09) 0px,rgba(255,30,66,0.09) 12px,rgba(12,12,14,0.96) 12px,rgba(12,12,14,0.96) 24px);}' +
      '.eq-m3-bots-grid{display:grid;grid-template-columns:1fr;gap:8px;margin-top:10px;}' +
      '@media(min-width:640px){.eq-m3-bots-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}' +
      '@media(min-width:1100px){.eq-m3-bots-grid{grid-template-columns:repeat(4,minmax(0,1fr));}}' +
      '.eq-m3-botcard{background:rgba(5,5,6,0.88);border:1px solid #232329;border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:5px;min-width:0;}' +
      '.eq-m3-botcard.is-blocked{border-color:rgba(255,30,66,0.34);}' +
      '.eq-m3-botcard.is-ok{border-color:rgba(0,255,136,0.28);}' +
      '.eq-m3-botcard.is-warn{border-color:rgba(249,115,22,0.35);}' +
      '.eq-m3-gid{display:inline-flex;align-items:center;justify-content:center;padding:1px 6px;border-radius:5px;font-size:10px;font-weight:800;color:#050506;flex-shrink:0;}' +
      '.eq-m3-btn{padding:4px 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;}' +
      '.eq-m3-btn:hover{background:#232329;}' +
      '.eq-m3-btn.is-on{background:#00ff88;border-color:#00ff88;color:#050506;}';
    document.head.appendChild(st);
  }

  function buildSparklineSvg(values, strokeColor) {
    if (!Array.isArray(values) || values.length < 2) {
      return '<svg width="100%" height="26" viewBox="0 0 120 26"><line x1="0" y1="13" x2="120" y2="13" stroke="#232329" stroke-width="1.2"/></svg>';
    }
    var minV = Math.min.apply(null, values);
    var maxV = Math.max.apply(null, values);
    var span = Math.max(maxV - minV, minV * 0.001 || 1);
    var pts = values.map(function (v, idx) {
      var x = ((idx / (values.length - 1)) * 120).toFixed(1);
      var y = (23 - ((v - minV) / span) * 20).toFixed(1);
      return x + ',' + y;
    }).join(' ');
    return '<svg width="100%" height="26" viewBox="0 0 120 26" preserveAspectRatio="none" fill="none">' +
      '<polyline points="' + pts + '" stroke="' + strokeColor + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';
  }

  function renderMajorCardHtml(asset, titleTag) {
    if (!asset || !asset.price) {
      return '<div class="eq-m3-card"><div class="text-xs text-[#8a8a95]">' + escHtml(titleTag) + ' sincronizando...</div></div>';
    }
    var up = asset.chg24h >= 0;
    var emaCol = asset.ema4hDir === 'alta' ? 'sem-good' : (asset.ema4hDir === 'baixa' ? 'sem-bad' : 'sem-neutral');
    return '<div class="eq-m3-card cursor-pointer" data-m3-chart="' + escHtml(asset.symbol) + '">' +
      '<div class="flex items-baseline justify-between gap-1">' +
        '<strong class="eq-m3-mono text-[15px] font-extrabold text-white">' + fmtPriceBr(asset.price) + '</strong>' +
        '<span class="eq-m3-mono text-[9.5px] font-bold text-[#6b6b76]">' + escHtml(titleTag) + '</span>' +
      '</div>' +
      '<div class="eq-m3-mono text-[10px] text-[#8a8a95] leading-tight">' +
        '1h <span class="' + (asset.chg1h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(asset.chg1h, 2, '%') + '</span> · ' +
        '4h <span class="' + (asset.chg4h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(asset.chg4h, 2, '%') + '</span> · ' +
        '24h <span class="' + (asset.chg24h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(asset.chg24h, 2, '%') + '</span>' +
      '</div>' +
      '<div class="eq-m3-mono text-[9.5px] text-[#8a8a95] leading-tight">' +
        'RSI 1h <strong class="text-white">' + asset.rsi1h.toFixed(1) + '</strong> · ' +
        '4h <strong class="text-white">' + asset.rsi4h.toFixed(1) + '</strong> · ' +
        'EMA 4h <strong class="' + emaCol + '">' + escHtml(asset.ema4hDir) + '</strong> · ' +
        'EXP 4h <strong class="' + (asset.exp4h >= 0 ? 'sem-good' : 'sem-bad') + '">' + fmtSigned(asset.exp4h, 1) + '</strong>' +
      '</div>' +
      buildSparklineSvg(asset.spark, up ? '#00ff88' : '#ff1e42') +
    '</div>';
  }

  function renderPanelDom() {
    if (typeof document === 'undefined') return;
    var host = document.getElementById('eq-m3-macro-bots-host');
    if (!host) return;

    var toggleBtn = document.getElementById('eq-btn-toggle-m3-macro');
    if (toggleBtn) toggleBtn.classList.toggle('is-on', state.macroOpen || state.botsOpen);

    if (!state.macroOpen && !state.botsOpen) {
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    var reg = state.regime;
    var br = state.breadth || { totalCoins: 0, up1hPct: 0, up24hPct: 0, ema1hBullPct: 0, ema1hBearPct: 0, f1ActivePct: 0, topGainers: [], topLosers: [] };
    var fng = state.fng || { value: 50, classification: 'Neutral', yesterday: 50 };

    var macroHtml = '';
    if (state.macroOpen) {
      var gainersHtml = br.topGainers.length
        ? br.topGainers.map(function (g) {
            return '<span class="cursor-pointer hover:underline" data-m3-chart="' + escHtml(g.symbol) + '"><strong class="text-white">' + escHtml(g.shortSym) + '</strong> <span class="sem-great">' + fmtSigned(g.chg24h, 1, '%') + '</span></span>';
          }).join(' · ')
        : '<span class="text-[#6b6b76]">--</span>';

      var losersHtml = br.topLosers.length
        ? br.topLosers.map(function (l) {
            return '<span class="cursor-pointer hover:underline" data-m3-chart="' + escHtml(l.symbol) + '"><strong class="text-white">' + escHtml(l.shortSym) + '</strong> <span class="sem-bad">' + fmtSigned(l.chg24h, 1, '%') + '</span></span>';
          }).join(' · ')
        : '<span class="text-[#6b6b76]">--</span>';

      var fngTone = fng.value >= 60 ? 'sem-great' : (fng.value <= 30 ? 'sem-bad' : 'sem-warn');

      macroHtml =
        '<div class="eq-m3-grid6">' +
          renderMajorCardHtml(state.btc, 'BTC') +
          renderMajorCardHtml(state.eth, 'ETH') +

          '<div class="eq-m3-card">' +
            '<div class="text-xs font-extrabold ' + (reg ? reg.tone : 'text-white') + '">' + escHtml(reg ? reg.label : 'Analisando regime...') + '</div>' +
            '<div class="eq-m3-mono text-[10px] text-[#8a8a95] leading-relaxed">' +
              'BTC 4h <strong class="' + ((reg && reg.chg4h >= 0) ? 'sem-good' : 'sem-bad') + '">' + (reg ? fmtSigned(reg.chg4h, 2, '%') : '--') + '</strong> · ' +
              'DOM 4h <strong class="' + ((reg && reg.domDelta4h >= 0) ? 'sem-good' : 'sem-bad') + '">' + (reg ? fmtSigned(reg.domDelta4h, 2, '%') : '--') + '</strong><br/>' +
              'Long/short BTC <strong class="text-white">' + (reg ? reg.lsr.toFixed(2) : '--') + '</strong> (' + (reg ? reg.longPct.toFixed(1) : '--') + '% long)<br/>' +
              'Funding BTC <strong class="text-white">' + (reg ? fmtSigned(reg.btcFundingPct, 4, '%') : '--') + '</strong>' +
            '</div>' +
          '</div>' +

          '<div class="eq-m3-card">' +
            '<div class="flex items-baseline gap-1.5">' +
              '<strong class="eq-m3-mono text-base font-extrabold text-white">' + fng.value + '</strong>' +
              '<span class="text-xs font-bold ' + fngTone + '">' + escHtml(fng.classification) + '</span>' +
            '</div>' +
            '<div class="eq-m3-fng-bar"><span class="eq-m3-fng-pin" style="left:' + fng.value + '%;"></span></div>' +
            '<div class="eq-m3-mono text-[10px] text-[#8a8a95]">ontem <strong class="text-white">' + fng.yesterday + '</strong></div>' +
          '</div>' +

          '<div class="eq-m3-card">' +
            '<div class="space-y-1.5">' +
              '<div>' +
                '<div class="eq-m3-mono flex justify-between text-[10px]"><span>Subindo 1h</span><strong class="sem-good">' + br.up1hPct + '%</strong></div>' +
                '<div class="eq-m3-breadth-track"><div class="eq-m3-breadth-fill" style="width:' + br.up1hPct + '%;background:#22c55e;"></div></div>' +
              '</div>' +
              '<div>' +
                '<div class="eq-m3-mono flex justify-between text-[10px]"><span>Subindo 24h</span><strong class="sem-great">' + br.up24hPct + '%</strong></div>' +
                '<div class="eq-m3-breadth-track"><div class="eq-m3-breadth-fill" style="width:' + br.up24hPct + '%;background:#38bdf8;"></div></div>' +
              '</div>' +
              '<div class="eq-m3-mono text-[9.5px] text-[#8a8a95]">EMA 1h alta <strong class="sem-good">' + br.ema1hBullPct + '%</strong> · baixa <strong class="sem-bad">' + br.ema1hBearPct + '%</strong></div>' +
            '</div>' +
          '</div>' +

          '<div class="eq-m3-card">' +
            '<div class="eq-m3-mono text-[10px] text-[#8a8a95]">' +
              'Funding médio <strong class="text-white">' + (reg ? fmtSigned(reg.avgFundingPct, 4, '%') : '--') + '</strong><br/>' +
              'F1 ativo <strong class="sem-good">' + br.f1ActivePct + '%</strong> (' + br.totalCoins + ' alts)' +
            '</div>' +
            '<div class="eq-m3-mono text-[9.5px] leading-relaxed">' +
              '<div class="truncate"><span class="sem-great">▲</span> ' + gainersHtml + '</div>' +
              '<div class="truncate"><span class="sem-bad">▼</span> ' + losersHtml + '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    var botsHtml = '';
    if (state.botsOpen && reg) {
      var bannerCls = 'eq-m3-banner' + (reg.resetConfirmed ? ' is-confirmed' : (reg.resetEntering ? ' is-reset' : ''));
      var dotCol = reg.resetConfirmed ? '#ff1e42' : (reg.resetEntering ? '#f97316' : '#00ff88');
      var titleColor = reg.resetConfirmed ? '#ff1e42' : (reg.resetEntering ? '#fb923c' : '#00ff88');

      var cardsHtml = reg.bots.map(function (b) {
        var stCol = b.statusTone === 'blocked' ? '#ff1e42' : (b.statusTone === 'warn' ? '#fbbf24' : '#00ff88');
        var stDot = b.statusTone === 'blocked' ? '🔴' : (b.statusTone === 'warn' ? '🟡' : '🟢');
        return '<div class="eq-m3-botcard is-' + b.statusTone + '">' +
          '<div class="flex items-center justify-between gap-1.5">' +
            '<div class="flex items-center gap-1.5 min-w-0">' +
              '<span class="eq-m3-gid eq-m3-mono" style="background:' + b.color + ';">' + escHtml(b.id) + '</span>' +
              '<strong class="text-[11px] font-bold text-white truncate">' + escHtml(b.name) + '</strong>' +
            '</div>' +
          '</div>' +
          '<div class="eq-m3-mono text-[9.5px] font-extrabold" style="color:' + stCol + ';">' + stDot + ' ' + escHtml(b.statusLabel) + '</div>' +
          '<div class="text-[10px] text-[#8a8a95] leading-snug">' + escHtml(b.ruleText) + '</div>' +
        '</div>';
      }).join('');

      botsHtml =
        '<div class="' + bannerCls + '">' +
          '<div class="flex flex-wrap items-start justify-between gap-2">' +
            '<div class="flex items-start gap-2.5">' +
              '<span style="width:14px;height:14px;border-radius:999px;background:' + dotCol + ';box-shadow:0 0 12px ' + dotCol + ';margin-top:3px;flex-shrink:0;"></span>' +
              '<div>' +
                '<div class="text-sm font-black tracking-tight" style="color:' + titleColor + ';">' + escHtml(reg.label) + '</div>' +
                '<div class="eq-m3-mono text-[10.5px] text-[#a1a1aa]">' +
                  'regime do BTC desde ' + fmtDateShort(reg.sinceTs) + ' · ' + escHtml(reg.triggerTf) +
                  ' · <strong class="text-white">' + reg.blockedBotsCount + ' de ' + reg.totalBotsCount + ' bots bloqueados para entrada nova</strong>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="flex items-center gap-1.5">' +
              '<button id="eq-m3-refresh-btn" type="button" class="eq-m3-btn" title="Atualizar Macro &amp; G1-G8">↻</button>' +
              '<button id="eq-m3-toggle-macro-btn" type="button" class="eq-m3-btn">' + (state.macroOpen ? '▴ Macro' : '▾ Macro') + '</button>' +
              '<button id="eq-m3-hide-all-btn" type="button" class="eq-m3-btn">✕</button>' +
            '</div>' +
          '</div>' +
          '<p class="text-[11px] text-[#d4d4d8] mt-2 leading-relaxed">' +
            (reg.inAnyReset
              ? 'O reset não desliga os bots: cada um segue a regra dele para este regime. No começo do episódio, o stop das posições NEGATIVAS sobe para <strong class="text-white">-15% da margem</strong> em todos os bots, menos o <strong style="color:#38bdf8;">G5</strong>.'
              : 'Regime normal do BTC (RSI 15m ' + reg.rsi15m.toFixed(1) + ' · 1h ' + reg.rsi1h.toFixed(1) + ' · 4h ' + reg.rsi4h.toFixed(1) + '). Todos os sub-bots seguem suas regras individuais pós-0,15% de custo.') +
          '</p>' +
          '<div class="eq-m3-bots-grid">' + cardsHtml + '</div>' +
        '</div>';
    }

    host.innerHTML = '<div class="eq-m3-wrap">' + macroHtml + botsHtml + '</div>';

    var bRef = document.getElementById('eq-m3-refresh-btn');
    if (bRef) bRef.onclick = function () { refreshAllMacroAndBots(true); };
    var bMac = document.getElementById('eq-m3-toggle-macro-btn');
    if (bMac) bMac.onclick = function () { state.macroOpen = !state.macroOpen; savePrefs(); renderPanelDom(); };
    var bHid = document.getElementById('eq-m3-hide-all-btn');
    if (bHid) bHid.onclick = function () { state.macroOpen = false; state.botsOpen = false; savePrefs(); renderPanelDom(); };

    Array.prototype.forEach.call(host.querySelectorAll('[data-m3-chart]'), function (el) {
      el.onclick = function () {
        var s = el.getAttribute('data-m3-chart');
        if (s && root && root.location) {
          root.location.href = './chart.html?symbol=' + encodeURIComponent(s) + '&tf=5m';
        }
      };
    });
  }

  function mountDomIntegration() {
    if (typeof document === 'undefined') return;
    var path = '';
    try { path = String((root.location && root.location.pathname) || '').toLowerCase(); } catch (_) {}
    var isChart = path.indexOf('chart') !== -1 || Boolean(document.getElementById('tv-chart-mount'));
    if (isChart) return; // Mantém o chart.html 100% focado em candles; o painel macro entra no index.html (Terminal)!

    var mainEl = document.querySelector('main') || document.getElementById('app-main');
    if (!mainEl) return;
    injectStyles();

    if (!document.getElementById('eq-m3-macro-bots-host')) {
      var sec = document.createElement('section');
      sec.id = 'eq-m3-macro-bots-host';
      mainEl.insertBefore(sec, mainEl.firstChild);
    }

    if (!document.getElementById('eq-btn-toggle-m3-macro')) {
      var btn = document.createElement('button');
      btn.id = 'eq-btn-toggle-m3-macro';
      btn.type = 'button';
      btn.className = 'eq-m3-btn shrink-0';
      btn.innerHTML = '🧭 Macro &amp; G1–G8';
      btn.onclick = function () {
        var anyOpen = state.macroOpen || state.botsOpen;
        state.macroOpen = !anyOpen;
        state.botsOpen = !anyOpen;
        savePrefs();
        renderPanelDom();
        if (!anyOpen && !state.regime) refreshAllMacroAndBots(false);
      };

      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions');
      var f1Btn = document.getElementById('eq-btn-toggle-f1f6-matrix');
      if (f1Btn && f1Btn.parentElement) f1Btn.insertAdjacentElement('afterend', btn);
      else if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
      else mainEl.insertBefore(btn, mainEl.firstChild);
    }

    state.mounted = true;
    renderPanelDom();
  }

  async function refreshAllMacroAndBots(force) {
    if (state.busy && !force) return state.regime;
    state.busy = true;
    try {
      var coinsMap = getLiveEassetsCoins();
      var btcEas = coinsMap.BTCUSDT || null;
      var ethEas = coinsMap.ETHUSDT || null;

      var settled = await Promise.all([
        fetchKlinesResilient('BTCUSDT', '15m', 40),
        fetchKlinesResilient('BTCUSDT', '1h', 40),
        fetchKlinesResilient('BTCUSDT', '4h', 36),
        fetchKlinesResilient('ETHUSDT', '15m', 32),
        fetchKlinesResilient('ETHUSDT', '1h', 36),
        fetchKlinesResilient('ETHUSDT', '4h', 36),
        fetchFearAndGreed(),
        fetchFundingOverview()
      ]);

      state.btc = buildMajorAssetSummary('BTCUSDT', btcEas, settled[0], settled[1], settled[2]);
      state.eth = buildMajorAssetSummary('ETHUSDT', ethEas, settled[3], settled[4], settled[5]);
      state.fng = settled[6];
      state.funding = settled[7];
      state.breadth = computeMarketBreadth(coinsMap);
      state.regime = evaluateBtcRegime(state.btc, state.breadth, state.funding, state.regime);

      renderPanelDom();
      if (root && typeof root.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        root.dispatchEvent(new CustomEvent('eq5:btc-regime-updated', { detail: { regime: state.regime, btc: state.btc, eth: state.eth, breadth: state.breadth, fng: state.fng } }));
      }
      return state.regime;
    } catch (_) {
      return state.regime;
    } finally {
      state.busy = false;
    }
  }

  function hookBacktestEngineSafely() {
    try {
      var eng = root && root.EncryptosBacktestEngine;
      if (!eng || eng.__eqBtcRegimeBotsHooked || typeof eng.evaluateLiveStatus !== 'function') return;
      var orig = eng.evaluateLiveStatus.bind(eng);
      eng.evaluateLiveStatus = function (stratResult, features, ctx) {
        var live = orig(stratResult, features, ctx);
        try {
          if (live && state.regime) {
            live.btcRegimeBots = {
              code: state.regime.code,
              label: state.regime.label,
              inAnyReset: state.regime.inAnyReset,
              blockedBotsCount: state.regime.blockedBotsCount,
              bots: state.regime.bots
            };
          }
        } catch (_) {}
        return live;
      };
      eng.__eqBtcRegimeBotsHooked = true;
    } catch (_) {}
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs();
    hookBacktestEngineSafely();
    mountDomIntegration();
    refreshAllMacroAndBots(false);

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq94:eassets-data', function () {
        state.breadth = computeMarketBreadth(getLiveEassetsCoins());
        if (state.btc) {
          state.regime = evaluateBtcRegime(state.btc, state.breadth, state.funding, state.regime);
          renderPanelDom();
        }
      });
    }

    setTimeout(function () {
      hookBacktestEngineSafely();
      mountDomIntegration();
    }, 700);

    setInterval(function () {
      refreshAllMacroAndBots(false);
    }, 45000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    ROUNDTRIP_COST: ROUNDTRIP_COST,
    BOT_DEFS: BOT_DEFS,
    buildMajorAssetSummary: buildMajorAssetSummary,
    computeMarketBreadth: computeMarketBreadth,
    evaluateBtcRegime: evaluateBtcRegime,
    evaluateSubBots: evaluateSubBots,
    isBotAllowed: isBotAllowed,
    refresh: function () { return refreshAllMacroAndBots(true); },
    getSnapshot: function () {
      return {
        btc: state.btc,
        eth: state.eth,
        breadth: state.breadth,
        fng: state.fng,
        funding: state.funding,
        regime: state.regime
      };
    }
  };
});

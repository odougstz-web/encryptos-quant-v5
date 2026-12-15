/**
 * ENCRYPTOS QUANT v5 — SUPER MOTOR ÚNICO SILENCIOSO (UNIFICADO v2.1.0 — PASSO 3)
 * Arquivo Oficial: js/strategy/super-motor-engine.js (v2.1.0)
 * Global / Node:   window.EncryptosSuperMotor / module.exports
 * Padrão IIFE / UMD Zero-Build • Browser (Safari iOS/PC) & Node.js 20 • Zero Look-Ahead Bias
 *
 * O que a v2.1.0 (Passo 3 do Protocolo 24/7) unifica em TODO o ecossistema:
 *  1. FUNÇÃO CANÔNICA ÚNICA (`evaluateClosedCandleUnified`):
 *     - Usada simultaneamente pelo Bot 24/7 do Telegram (`telegram-top3-notifier.js`), pelo
 *       Gráfico (`chart.html`), pelo `backtest.html` e pelo Paper Bot.
 *     - Aplica sempre a Lei da Vela Fechada (`candles[length - 2]` quando a última vela ainda está
 *       em formação), eliminando 100% da divergência entre "olhar o passado" e "operar ao vivo".
 *  2. PONTE REAL COM `backtest-engine.js` v5.0.0 (`getBaseRulesCatalog` + `runFullOptimization`):
 *     - Registra `SUPER_MOTOR_BLACKBOX_V2` nativamente no catálogo dinâmico de regras da Engine;
 *     - Elimina no Gráfico os 2 falsos vetos exclusivos do ao vivo:
 *       • Isenta a raiz da caixa comprimida (`R3–R5`) do falso bloqueio `< 1.25R` contra o próprio teto da caixa;
 *       • Impede que `CTX_NOISE_VACUUM` apague entradas legítimas de Mola/Sweep na borda da base;
 *     - Bloqueia falsos `99%` retroativos quando a vela real está em Clímax (`RSI > 72` ou esticada `> 3.8%` da EMA29).
 *  3. ESCADA DE 4 DEGRAUS PÓS-0,15% DE CUSTOS (`stepOpenPosition`):
 *     - D1 (+1.50% Spot): realiza 25% + trava 0x0 real (+0.18% Spot);
 *     - D2 (+4.50% Spot): sobe stop para +1.60% Spot;
 *     - D3 (+6.50% Spot): realiza +15% + trava piso em +3.00% Spot;
 *     - D4 (>= +14.0% Spot): 60% livre sem teto com Trailing 2.1x ATR + aperto por Vácuo/UTAD.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosSuperMotor = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosSuperMotor = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '2.1.0';
  var ROUNDTRIP_COST_PCT = 0.15;    // 0.10% Taker ida/volta + 0.05% slippage
  var BE_LOCK_OFFSET_PCT = 0.18;    // +0.18% Spot cobre integralmente 0.15%

  var TF_SECONDS = {
    '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '1d': 86400
  };

  /* Física Empírica Calibrada dos 376 Sinais / 30 Ondas Distintas */
  var BENCHMARK = Object.freeze({
    calibratedFromCount: 376,
    distinctWaves: 30,
    medianMaeSpotPct: 0.54,
    p80MaeSpotPct: 1.45,
    p90MaeSpotPct: 2.28,
    stopAtrMult: 1.35,
    stopMinSpotPct: 0.85,
    stopMaxSpotPct: 2.35,
    defaultRiskBudgetRoePct: 10.5,
    maxPostCloseDriftPct: 1.55,
    minLev: 2,
    maxLev: 12,
    ladder: Object.freeze({
      step1MfeSpotPct: 1.50,    // Degrau 1: realiza 25% + trava 0x0 real (+0.18%)
      step1PartialFrac: 0.25,
      step1LockSpotPct: 0.18,
      step2MfeSpotPct: 4.50,    // Degrau 2: sobe stop p/ +1.60% Spot
      step2LockSpotPct: 1.60,
      step3MfeSpotPct: 6.50,    // Degrau 3: realiza +15% + piso +3.00% Spot
      step3PartialFrac: 0.15,
      step3LockSpotPct: 3.00,
      step4MegaMfeSpotPct: 14.0, // Degrau 4: 60% livre sem teto em Trailing 2.1x ATR + Vácuo/UTAD
      step4TrailAtrMult: 2.10,
      vacuumTightAtrMult: 0.85
    })
  });

  /* Pesos Canônicos vec16 (Índices 0..15) Extraídos Diretamente das Mega-Ondas vs. Scratches */
  var VEC16_WEIGHTS = Object.freeze([
    1.10, // 0: OI_Fluxo
    1.05, // 1: LSR_Squeeze
    1.15, // 2: Compressao_R3_R5
    0.20, // 3: Salto_TPS_HFT (leve: não veta mola silenciosa pré-spike)
    0.45, // 4: CVD_Agressor_4v (moderado: aceita absorção passiva em sweeps)
    0.95, // 5: Forca_vs_BTC
    0.45, // 6: Sweep_Reload_LPS
    0.15, // 7: Saida_Caixa_SOS (mínimo: melhor entrada nasce na borda da caixa)
    0.90, // 8: Fechamento_AntiTrap
    1.05, // 9: Proximidade_Base_ATR (crítico contra esticadas)
    0.35, // 10: Aceleracao_EXP_USD
    1.10, // 11: RSI_Saudavel (crítico contra clímax)
    1.20, // 12: Regime_BTC_Seguro + Funding
    0.10, // 13: Ima_vs_Vacuo_Liquidez (isenta teto interno da caixa R3-R5)
    0.20, // 14: Expansao_Volume
    0.15  // 15: Alinhamento_EMAs
  ]);

  var NO_SURF_MAJORS = {
    BTCUSDT: 1, ETHUSDT: 1, USDCUSDT: 1, FDUSDUSDT: 1, BUSDUSDT: 1,
    TUSDUSDT: 1, DAIUSDT: 1, PAXGUSDT: 1, XAUTUSDT: 1, BTCDOMUSDT: 1, EURUSDT: 1
  };

  var LEGACY_SPOT_MAJORS = {
    BTC: 1, ETH: 1, BNB: 1, SOL: 1, XRP: 1, ADA: 1, DOGE: 1, TRX: 1, AVAX: 1, LINK: 1,
    DOT: 1, POL: 1, LTC: 1, BCH: 1, UNI: 1, ATOM: 1, NEAR: 1, AAVE: 1, INJ: 1, SUI: 1, APT: 1, ARB: 1, OP: 1
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS
   * ========================================================================= */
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

  function r2(v) {
    var n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
  }

  function r4(v) {
    var n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(4)) : 0;
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-clamp(z, -12, 12)));
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function isAlphaPerpCoin(sym, oiUsd, customPerpOnlyMap) {
    var clean = normSym(sym);
    if (!clean || NO_SURF_MAJORS[clean]) return false;
    if (customPerpOnlyMap && customPerpOnlyMap[clean]) return true;
    var base = clean.replace(/(USDT|USDC|BUSD|FDUSD)$/, '').replace(/^(1000000|1000)/, '');
    if (LEGACY_SPOT_MAJORS[base]) return false;
    try {
      if (typeof localStorage !== 'undefined') {
        var man = JSON.parse(localStorage.getItem('eq5_binance_alpha_manual_v1') || 'null');
        if (man && man[clean] === true) return true;
        if (man && man[clean] === false) return false;
        var reg = JSON.parse(localStorage.getItem('eq5_binance_alpha_registry_v1') || 'null');
        if (reg && Array.isArray(reg.perpOnlySyms) && reg.perpOnlySyms.indexOf(clean) !== -1) return true;
      }
    } catch (_) {}
    if (Number.isFinite(oiUsd) && oiUsd > 0 && oiUsd <= 42e6) return true;
    return true;
  }

  /* =========================================================================
   * 2. LEI ÚNICA DA VELA FECHADA (candles[length - 2]) & DIAGNÓSTICO CAUSAL
   * ========================================================================= */
  function splitClosedCandles(candles, tf, nowMsOverride) {
    if (!Array.isArray(candles) || candles.length < 25) {
      return { valid: false, closedCandles: [], closedBar: null, openBar: null, wasTrimmed: false };
    }
    var tfSec = TF_SECONDS[String(tf || '15m').toLowerCase()] || 900;
    var nowSec = Math.floor((Number(nowMsOverride) > 0 ? Number(nowMsOverride) : Date.now()) / 1000);
    var last = candles[candles.length - 1];
    var lastTimeSec = Number(last.time) > 1e11 ? Math.floor(Number(last.time) / 1000) : Number(last.time);
    var isOpen = nowSec < (lastTimeSec + tfSec - 2);

    var closedCandles = isOpen ? candles.slice(0, candles.length - 1) : candles.slice();
    var closedBar = closedCandles[closedCandles.length - 1];
    return {
      valid: closedCandles.length >= 24 && num(closedBar && closedBar.close, 0) > 0,
      closedCandles: closedCandles,
      closedBar: closedBar,
      openBar: isOpen ? last : null,
      wasTrimmed: isOpen
    };
  }

  function computeCausalBarMetrics(closedCandles) {
    var n = closedCandles.length;
    var bar = closedCandles[n - 1];
    var prev = closedCandles[n - 2];

    var k29 = 2 / 30, k46 = 2 / 47;
    var ema29 = num(closedCandles[0].close, 0);
    var ema46 = ema29;
    var atr = Math.max(1e-12, num(closedCandles[0].high, 0) - num(closedCandles[0].low, 0));
    var avgGain = 0, avgLoss = 0;

    for (var i = 1; i < n; i++) {
      var c = num(closedCandles[i].close, 0);
      var h = num(closedCandles[i].high, c);
      var l = num(closedCandles[i].low, c);
      var pc = num(closedCandles[i - 1].close, c);

      ema29 = c * k29 + ema29 * (1 - k29);
      ema46 = c * k46 + ema46 * (1 - k46);

      var tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      atr = (atr * 13 + tr) / 14;

      var diff = c - pc;
      var g = diff > 0 ? diff : 0;
      var ls = diff < 0 ? -diff : 0;
      if (i <= 14) {
        avgGain += g / 14;
        avgLoss += ls / 14;
      } else {
        avgGain = (avgGain * 13 + g) / 14;
        avgLoss = (avgLoss * 13 + ls) / 14;
      }
    }

    var rsi = avgLoss <= 1e-12 ? 100 : (100 - (100 / (1 + (avgGain / avgLoss))));

    /* Caixa estritamente causal das 12 velas fechadas anteriores à vela do sinal */
    var boxHigh = -Infinity, boxLow = Infinity, volSum = 0, volCnt = 0;
    for (var b = Math.max(0, n - 13); b < n - 1; b++) {
      var bh = num(closedCandles[b].high, 0);
      var bl = num(closedCandles[b].low, Infinity);
      if (bh > boxHigh) boxHigh = bh;
      if (bl < boxLow) boxLow = bl;
      volSum += num(closedCandles[b].volume, 0);
      volCnt++;
    }

    /* CVD e Taker Ratio das últimas 3 velas fechadas */
    var buy3 = 0, sell3 = 0, cvd4Num = 0, cvd4Den = 0;
    for (var t = Math.max(0, n - 4); t < n; t++) {
      var cb = closedCandles[t];
      var v = Math.max(0, num(cb.volume, 0));
      var tb = cb.takerBuyVol != null ? num(cb.takerBuyVol, v * 0.5) : (cb.takerBuyVolume != null ? num(cb.takerBuyVolume, v * 0.5) : v * (cb.close >= cb.open ? 0.56 : 0.44));
      var ts = Math.max(0, v - tb);
      if (t >= n - 3) { buy3 += tb; sell3 += ts; }
      cvd4Num += (tb - ts);
      cvd4Den += v;
    }

    var close = num(bar.close, 0);
    var open = num(bar.open, close);
    var high = num(bar.high, close);
    var low = num(bar.low, close);
    var span = Math.max(1e-12, high - low);
    var atrSafe = Math.max(atr, close * 0.0025);
    var boxSpanAtr = (boxHigh > boxLow) ? ((boxHigh - boxLow) / atrSafe) : 4.0;
    var derivedRng = boxSpanAtr <= 2.5 ? 5 : (boxSpanAtr <= 3.5 ? 4 : (boxSpanAtr <= 4.6 ? 3 : 1));

    return {
      bar: bar,
      prev: prev,
      timeSec: Number(bar.time) > 1e11 ? Math.floor(Number(bar.time) / 1000) : Number(bar.time),
      close: close,
      open: open,
      high: high,
      low: low,
      ema29: ema29,
      ema46: ema46,
      atr: atrSafe,
      atrPct: (atrSafe / Math.max(1e-12, close)) * 100,
      rsi: rsi,
      boxHigh: boxHigh,
      boxLow: boxLow,
      boxSpanAtr: boxSpanAtr,
      derivedRng: derivedRng,
      volRatio: (volCnt > 0 && volSum > 0) ? (num(bar.volume, 0) / (volSum / volCnt)) : 1,
      takerRatio3: sell3 > 0 ? (buy3 / sell3) : 1.15,
      cvd4Pct: cvd4Den > 0 ? ((cvd4Num / cvd4Den) * 100) : 0,
      upperWickPct: ((high - Math.max(open, close)) / span) * 100,
      lowerWickPct: ((Math.min(open, close) - low) / span) * 100,
      closePos: (close - low) / span,
      distEma29Pct: ((close - ema29) / Math.max(1e-12, ema29)) * 100,
      distBaseAtr: boxLow < Infinity ? Math.max(0, (close - boxLow) / atrSafe) : 1.0,
      distTopAtr: boxHigh > -Infinity ? Math.max(0, (boxHigh - close) / atrSafe) : 1.0
    };
  }

  /* =========================================================================
   * 3. SCORE CANÔNICO vec16 & DETECTOR DOS ARQUÉTIPOS DE SUPER-ONDA
   * ========================================================================= */
  function scoreVec16(vec16) {
    if (!Array.isArray(vec16) || vec16.length !== 16) {
      return { prob: 0.55, score: 55, climaxVeto: false, archetype: null };
    }
    var v = vec16.map(function (x) { return clamp(num(x, 0), -1, 1); });

    /* Trava Absoluta Anti-Clímax provada nos 376 sinais */
    var climaxVeto = (v[9] <= -0.35 && v[11] <= -0.50) || (v[11] <= -0.82 && v[2] < 0.25);

    var z = -1.65;
    for (var i = 0; i < 16; i++) {
      z += v[i] * VEC16_WEIGHTS[i];
    }

    var isArqA = v[12] >= 0.55 && v[2] >= 0.50 && v[1] >= 0.50 && v[8] >= 0.40 && v[9] >= 0.05 && !climaxVeto;
    var isArqB = v[12] >= 0.55 && v[0] >= 0.65 && v[4] >= 0.40 && v[5] >= 0.20 && v[8] >= 0.40 && v[11] >= 0.15 && !climaxVeto;

    if (isArqA) z += 0.55;
    if (isArqB) z += 0.65;
    if (climaxVeto) z -= 2.20;
    if (v[12] < 0) z -= 1.35;

    var prob = r4(sigmoid(z * 0.48));
    var score = clamp(Math.round(prob * 100), 5, 99);
    var archetype = isArqB ? 'ARQ_B_IGNICAO' : (isArqA ? 'ARQ_A_MOLA' : null);

    return { prob: prob, score: score, climaxVeto: climaxVeto, archetype: archetype };
  }

  function buildLiveVec16FromSnapshot(coinObj, btcObj, fundingRate, side) {
    var c = coinObj || {};
    var b = btcObj || {};
    var isShort = side === 'SHORT';
    var dir = isShort ? -1 : 1;

    var oi5 = c['oi_trend:5m'] != null ? num(c['oi_trend:5m'], 0) : (num(c['oi_trend:4h'], 0) * 0.22);
    var oi4h = num(c['oi_trend:4h'], oi5 * 4);
    var lsr5 = num(c['lsr:5m'], 1.25);
    var lsrTr5 = num(c['lsr_trend:5m'], 0);
    var rngMax = Math.max(
      num(c['range_level:5m'], 0),
      num(c['range_level:15m'], 0),
      num(c['range_level:1h'], 0),
      num(c['range_level:4h'], 0)
    );
    var tps1 = num(c['trades_second:1m'], num(c['trades_minute:1m'], 0) / 60);
    var tpsBase = Math.max(0.3, num(c['trades_second:30m'], num(c['trades_second:5m'], tps1 || 1)));
    var tpsR = num(c.__tpsRatio, tps1 / tpsBase);
    var exp5 = num(c['exp:5m'], num(c['exp:1m'], 0));
    var eb5 = c['exp_btc:5m'] != null ? num(c['exp_btc:5m'], 0) : (exp5 - num(b['exp:5m'], 0));
    var eb1h = c['exp_btc:1h'] != null ? num(c['exp_btc:1h'], eb5) : eb5;
    var rsi5 = num(c['rsi:5m'], 54);
    var ema5 = num(c['ema_trend:5m'], num(c['ema_trend:1m'], 0));
    var btcExp5 = num(b['exp:5m'], 0);
    var chg1d = num(c['price_change:1D'], 0);

    var frSafe = isShort ? (fundingRate == null || fundingRate > -0.00075) : (fundingRate == null || fundingRate < 0.00045);
    var btcOk = isShort ? (btcExp5 <= 1.2) : (btcExp5 >= -1.8 || eb5 >= 2.2 || eb1h >= 2.5);

    var x0 = clamp(isShort ? (oi5 <= -0.25 ? 0.85 : -0.35) : (oi5 >= 0.35 ? 0.90 : (oi4h >= 15 ? 0.65 : -0.45)), -1, 1);
    var x1 = clamp(isShort ? (lsr5 >= 1.85 ? 0.90 : -0.45) : ((lsr5 <= 1.28 || lsrTr5 < -0.3) ? 0.72 : (lsr5 >= 1.85 ? -0.45 : 0.15)), -1, 1);
    var x2 = clamp(((rngMax - 2) / 3) * 0.95, -0.3, 1);
    var x3 = clamp(Math.tanh((tpsR - 1.15) / 0.95), -1, 1);
    var x4 = clamp(Math.tanh((exp5 * dir) / 4.5) * 0.65 + (oi5 * dir > 0 ? 0.30 : -0.15), -1, 1);
    var x5 = clamp(Math.tanh((eb5 * dir) / 4.5) + (!isShort && eb1h >= 2.0 ? 0.20 : 0), -1, 1);
    var x6 = clamp(rngMax >= 4 && x1 > 0.4 ? 0.65 : 0.05, -1, 1);
    var x7 = clamp(num(c.__stage, 0) === 3 ? 0.75 : (rngMax >= 3 ? -0.10 : 0.15), -1, 1);
    var x8 = clamp((isShort ? rsi5 >= 30 : rsi5 <= 71) ? 0.55 : -0.65, -1, 1);
    var x9 = clamp(isShort
      ? (rsi5 >= 45 ? 0.55 : -0.65)
      : (rsi5 > 73 ? -0.95 : (chg1d > 38 && rngMax < 3 ? -0.60 : (rngMax >= 3 ? 0.65 : 0.35))), -1, 1);
    var x10 = clamp(Math.tanh((exp5 * dir) / 5.0), -1, 1);
    var x11 = clamp(isShort
      ? (rsi5 <= 55 && rsi5 >= 30 ? 0.85 : (rsi5 < 25 ? -0.90 : 0.35))
      : (rsi5 >= 44 && rsi5 <= 68 ? 0.85 : (rsi5 > 73 ? -0.90 : (rsi5 >= 34 ? 0.35 : -0.35))), -1, 1);
    var x12 = clamp((btcOk && frSafe) ? 0.85 : -0.65, -1, 1);
    var x13 = 0.45;
    var x14 = clamp(Math.tanh((tpsR - 1.0) / 1.1), -1, 1);
    var x15 = clamp((ema5 * dir) / 6, -1, 1);

    return [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15].map(r4);
  }

  /* =========================================================================
   * 4. PLANO DETERMINÍSTICO ANTI-VIOLINO + ALAVANCAGEM ADAPTATIVA (2x–12x)
   * ========================================================================= */
  function computeAdaptivePlan(params) {
    var p = params || {};
    var sym = normSym(p.symbol || 'ALTUSDT');
    var side = String(p.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var entry = Math.max(1e-12, num(p.entryPrice || p.entry, 0));
    var atrPct = clamp(num(p.atrPct, 1.15), 0.35, 4.5);
    var dir = side === 'SHORT' ? -1 : 1;

    var maxLev = clamp(num(p.maxLeverage, BENCHMARK.maxLev), 2, 20);
    var budgetRoe = clamp(num(p.riskBudgetRoePct, BENCHMARK.defaultRiskBudgetRoePct), 6.0, 16.0);
    var isAlpha = p.isAlpha !== undefined ? Boolean(p.isAlpha) : isAlphaPerpCoin(sym, num(p.oiUsd, 0));

    var rawStopPct = atrPct * BENCHMARK.stopAtrMult;
    if (Number.isFinite(Number(p.structuralStopPrice)) && Number(p.structuralStopPrice) > 0) {
      var structDist = Math.abs((entry - Number(p.structuralStopPrice)) / entry) * 100;
      if (structDist >= BENCHMARK.stopMinSpotPct && structDist <= BENCHMARK.stopMaxSpotPct) {
        rawStopPct = Math.max(rawStopPct * 0.85, structDist + 0.12);
      }
    }
    var stopDistPct = r2(clamp(rawStopPct, BENCHMARK.stopMinSpotPct, BENCHMARK.stopMaxSpotPct));
    var unitLossPct = stopDistPct + ROUNDTRIP_COST_PCT;

    var lev = clamp(Math.floor(budgetRoe / unitLossPct), BENCHMARK.minLev, maxLev);
    var expectedStopRoePct = -r2(unitLossPct * lev);

    var lad = BENCHMARK.ladder;
    var step1SpotPct = r2(Math.max(lad.step1MfeSpotPct, stopDistPct * 1.12));
    var targetSpotPct = r2(Math.max(isAlpha ? 20.0 : 14.0, stopDistPct * (isAlpha ? 8.0 : 5.5)));

    return {
      symbol: sym,
      side: side,
      isAlpha: isAlpha,
      entry: entry,
      atrPct: r2(atrPct),
      stop: entry * (1 - dir * (stopDistPct / 100)),
      stopDistPct: stopDistPct,
      leverage: lev,
      expectedStopRoePct: expectedStopRoePct,
      beTriggerSpotPct: step1SpotPct,
      beTriggerPrice: entry * (1 + dir * (step1SpotPct / 100)),
      beLockPrice: entry * (1 + dir * (BE_LOCK_OFFSET_PCT / 100)),
      step2TriggerPrice: entry * (1 + dir * (lad.step2MfeSpotPct / 100)),
      step2LockPrice: entry * (1 + dir * (lad.step2LockSpotPct / 100)),
      step3TriggerPrice: entry * (1 + dir * (lad.step3MfeSpotPct / 100)),
      step3LockPrice: entry * (1 + dir * (lad.step3LockSpotPct / 100)),
      target: entry * (1 + dir * (targetSpotPct / 100)),
      targetSpotPct: targetSpotPct,
      netRR: r2((targetSpotPct - ROUNDTRIP_COST_PCT) / unitLossPct)
    };
  }

  /* =========================================================================
   * 5. CÉREBRO ÚNICO EM VELA FECHADA (TELEGRAM = GRÁFICO = PAPER BOT)
   * ========================================================================= */
  /**
   * Função Canônica Unificada do Passo 3:
   * Recebe os candles reais e o snapshot eAssets e devolve EXATAMENTE o mesmo veredito
   * no Gráfico, no Paper Bot e no Bot 24/7 do Telegram na Nuvem.
   */
  function evaluateClosedCandleUnified(params) {
    var p = params || {};
    var sym = normSym(p.symbol);
    var tf = String(p.tf || '15m').toLowerCase();
    var cfg = p.cfg || {};
    var empty = { approved: false, verdict: 'IGNORAR', symbol: sym, tf: tf, score: 0, side: 'LONG', vetoReason: 'Dados insuficientes' };

    if (!sym || NO_SURF_MAJORS[sym]) {
      return Object.assign({}, empty, { vetoReason: 'Ativo excluído de Surf' });
    }

    var split = splitClosedCandles(p.candles, tf, p.nowMs);
    if (!split.valid) {
      return Object.assign({}, empty, { vetoReason: 'Candles fechados insuficientes (<24)' });
    }

    var m = computeCausalBarMetrics(split.closedCandles);
    var snap = p.coinSnapshot || {};
    var btcSnap = p.btcSnapshot || {};
    var hasEassetsFlow = (snap['oi_trend:5m'] != null || snap['oi_trend:4h'] != null || snap['lsr:5m'] != null);
    var oiUsd = num(snap['oi:5m'] != null ? snap['oi:5m'] : snap.oi, 0);
    var isAlpha = isAlphaPerpCoin(sym, oiUsd, p.perpOnlyMap);

    if (cfg.onlyBinanceAlpha && !isAlpha) {
      return Object.assign({}, empty, { closedCandleTime: m.timeSec, vetoReason: 'Filtro Só Binance Alpha ativo' });
    }

    var oi5 = snap['oi_trend:5m'] != null ? num(snap['oi_trend:5m'], 0) : Number((num(snap['oi_trend:4h'], 0) * 0.22).toFixed(2));
    var oi4h = num(snap['oi_trend:4h'], oi5 * 4);
    var lsr5 = num(snap['lsr:5m'], 1.22);
    var lsrTr5 = num(snap['lsr_trend:5m'], 0);
    var eb5 = snap['exp_btc:5m'] != null ? num(snap['exp_btc:5m'], 0) : (num(snap['exp:5m'], 0) - num(btcSnap['exp:5m'], 0));
    var eb1h = snap['exp_btc:1h'] != null ? num(snap['exp_btc:1h'], eb5) : eb5;
    var tpsR = num(snap.__tpsRatio, m.volRatio);
    var maxRng = Math.max(
      m.derivedRng,
      num(snap['range_level:5m'], 0),
      num(snap['range_level:15m'], 0),
      num(snap['range_level:1h'], 0),
      num(snap['range_level:4h'], 0)
    );

    var funding = p.fundingRate !== undefined && p.fundingRate !== null ? Number(p.fundingRate) : num(snap.funding_rate, 0);
    var btcExp5 = num(btcSnap['exp:5m'], 0);
    var btcInReset = Boolean(p.btcInReset || btcExp5 <= -1.55);
    var isImmuneG5 = (eb5 >= 1.8 && eb1h >= 1.5) || (oi4h >= 18 && lsr5 <= 1.12);
    var sideMode = String(cfg.sideMode || 'BOTH').toUpperCase();

    /* Detecta gatilho real no corpo da última vela 100% fechada */
    var bullClose = m.close > m.open && m.closePos >= 0.48;
    var bearClose = m.close < m.open && m.closePos <= 0.48;
    var sweptLow = (m.low < m.boxLow * 0.9995 || num(m.prev.low, m.low) < m.boxLow * 0.9995) && m.close > m.boxLow;
    var sweptHigh = (m.high > m.boxHigh * 1.0005 || num(m.prev.high, m.high) > m.boxHigh * 1.0005) && m.close < m.boxHigh;
    var molaReadyUp = maxRng >= 3 && bullClose && (m.close >= m.boxLow + (m.boxHigh - m.boxLow) * 0.56 || m.close > m.ema29);
    var breakoutUp = bullClose && m.close > m.boxHigh && m.volRatio >= 1.05;
    var breakdownShort = bearClose && (sweptHigh || m.close < m.boxLow || m.upperWickPct >= 30);

    var wantShort = sideMode !== 'LONG_ONLY' && breakdownShort && lsr5 >= 1.78 && (oi5 <= -0.15 || eb5 <= -0.8);
    var side = wantShort ? 'SHORT' : 'LONG';

    if (sideMode === 'SHORT_ONLY' && side !== 'SHORT') {
      return Object.assign({}, empty, { closedCandleTime: m.timeSec, vetoReason: 'Modo Só SHORT ativo' });
    }
    if (sideMode === 'LONG_ONLY' && side !== 'LONG') {
      return Object.assign({}, empty, { closedCandleTime: m.timeSec, vetoReason: 'Modo Só LONG ativo' });
    }

    /* Monta vec16 Combinando Vela Fechada Real + Fluxo Derivativos */
    var vec16 = buildLiveVec16FromSnapshot(snap, btcSnap, funding, side);
    vec16[2] = r4(clamp(((maxRng - 2) / 3) * 0.95, -0.3, 1));
    vec16[4] = r4(clamp(Math.tanh(((m.cvd4Pct * (side === 'SHORT' ? -1 : 1)) / 8.0)), -1, 1));
    vec16[6] = r4((side === 'LONG' ? sweptLow : sweptHigh) ? 0.85 : vec16[6]);
    vec16[7] = r4((side === 'LONG' ? breakoutUp : (m.close < m.boxLow)) ? 0.80 : -0.05);
    vec16[8] = r4((side === 'LONG' ? (m.upperWickPct <= 42 && bullClose) : (m.lowerWickPct <= 42 && bearClose)) ? 0.65 : -0.70);
    vec16[9] = r4(side === 'LONG'
      ? (m.distBaseAtr <= 2.65 && m.distEma29Pct <= 3.8 ? 0.65 : -0.85)
      : (m.distTopAtr <= 2.65 && m.distEma29Pct >= -3.8 ? 0.65 : -0.85));
    vec16[11] = r4(side === 'LONG'
      ? (m.rsi <= 72 && m.rsi >= 42 ? 0.80 : (m.rsi > 72 ? -0.92 : 0.20))
      : (m.rsi >= 28 && m.rsi <= 58 ? 0.80 : (m.rsi < 28 ? -0.92 : 0.20)));

    var vScored = scoreVec16(vec16);
    var rawScore = clamp(vScored.score + (isAlpha ? 5 : 0) + (isImmuneG5 ? 4 : 0) + ((sweptLow || sweptHigh) ? 4 : 0), 10, 99);

    /* Validação de Corredor Book 6-Ex (ISENTANDO o teto interno da caixa R3-R5!) */
    var liq = p.liquidityInfo || null;
    var hardBookWallBlock = false;
    if (liq && maxRng < 3) {
      var wallArr = side === 'LONG' ? liq.topAskWalls : liq.topBidWalls;
      if (Array.isArray(wallArr) && wallArr.length) {
        var nearFirmWall = wallArr.find(function (w) {
          if (!w || !(num(w.usd, 0) >= 180000) || w.isFirm === false) return false;
          var distPct = Math.abs((num(w.price, 0) - m.close) / m.close) * 100;
          return distPct > 0.15 && distPct < Math.max(0.85, m.atrPct * 1.10);
        });
        if (nearFirmWall) hardBookWallBlock = true;
      }
    }

    /* Regras Estritas de Veto (Idênticas em Passado e Ao Vivo!) */
    var vetoReason = null;
    var hasCandleTrigger = side === 'LONG' ? (molaReadyUp || sweptLow || breakoutUp) : wantShort;
    var minOiReq = clamp(num(cfg.minOiTrend, 0.25), 0.05, 5.0);
    var minScoreReq = side === 'SHORT' ? clamp(num(cfg.minScoreShort, 70), 50, 95) : clamp(num(cfg.minScoreLong, 68), 50, 95);

    if (!hasCandleTrigger) {
      vetoReason = 'Sem gatilho confirmado na vela fechada';
    } else if (vScored.climaxVeto) {
      vetoReason = 'Trava Anti-Clímax (vela esticada / RSI alto)';
    } else if (side === 'LONG' && btcInReset && !isImmuneG5) {
      vetoReason = 'BTC em Reset Intraday (ativo sem Escudo G5)';
    } else if (side === 'LONG' && (m.rsi > 72 || num(snap['rsi:5m'], 52) > 74)) {
      vetoReason = 'Veto Clímax RSI (' + Math.round(m.rsi) + ' > 72)';
    } else if (side === 'LONG' && m.distEma29Pct > 3.8 && maxRng < 3) {
      vetoReason = 'Veto Esticada longe da EMA29 (+' + m.distEma29Pct.toFixed(1) + '%)';
    } else if (side === 'LONG' && m.upperWickPct > 42) {
      vetoReason = 'Veto Pavio Superior de rejeição (' + Math.round(m.upperWickPct) + '%)';
    } else if (side === 'LONG' && funding >= 0.00045) {
      vetoReason = 'Veto Funding Extremo no Topo (' + (funding * 100).toFixed(3) + '%)';
    } else if (side === 'LONG' && hasEassetsFlow && oi5 < minOiReq && oi4h < 12) {
      vetoReason = 'Fluxo OI insuficiente (' + oi5.toFixed(2) + ' < ' + minOiReq + ')';
    } else if (side === 'LONG' && !hasEassetsFlow && m.volRatio < 1.02 && m.takerRatio3 < 1.03) {
      vetoReason = 'Volume/Taker da vela fechada sem pressão compradora';
    } else if (side === 'LONG' && hasEassetsFlow && lsr5 > 1.78 && lsrTr5 >= 0) {
      vetoReason = 'Varejo entupido em Long (LSR ' + lsr5.toFixed(2) + ')';
    } else if (side === 'LONG' && m.cvd4Pct < -6.5 && !sweptLow) {
      vetoReason = 'Agressão vendedora dominante (CVD ' + m.cvd4Pct.toFixed(1) + '%)';
    } else if (side === 'SHORT' && m.rsi < 28) {
      vetoReason = 'Veto Sobrevenda RSI (' + Math.round(m.rsi) + ')';
    } else if (side === 'SHORT' && m.lowerWickPct > 42) {
      vetoReason = 'Veto Pavio Inferior de absorção (' + Math.round(m.lowerWickPct) + '%)';
    } else if (side === 'SHORT' && funding <= -0.00075) {
      vetoReason = 'Veto Funding Negativo Extremo (' + (funding * 100).toFixed(3) + '%)';
    } else if (hardBookWallBlock) {
      vetoReason = 'Parede institucional firme >$180K bloqueando corredor (<1.1R fora de caixa)';
    } else if (rawScore < minScoreReq) {
      vetoReason = 'Score ' + rawScore + ' abaixo do mínimo (' + minScoreReq + ')';
    }

    /* Checagem do Preço Ao Vivo (0ms) pós-fechamento da vela */
    var livePx = num(p.livePrice, 0) > 0 ? num(p.livePrice, 0) : m.close;
    var dir = side === 'SHORT' ? -1 : 1;
    var driftPct = (((livePx - m.close) * dir) / m.close) * 100;
    var maxDrift = clamp(num(cfg.maxPostCloseDriftPct, BENCHMARK.maxPostCloseDriftPct), 0.5, 3.0);

    if (!vetoReason) {
      if (driftPct > maxDrift) {
        vetoReason = 'Preço 0ms já escapou +' + driftPct.toFixed(2) + '% após o fechamento';
      } else if ((dir === 1 && livePx <= m.low * 0.999) || (dir === -1 && livePx >= m.high * 1.001)) {
        vetoReason = 'Estrutura da vela fechada invalidada no intrabar';
      }
    }

    var subBotId = (side === 'LONG' && isImmuneG5 && btcInReset) ? 'G5'
      : (side === 'SHORT' ? 'G8'
        : (sweptLow ? 'G1'
          : (maxRng >= 4 ? 'G6' : (breakoutUp ? 'G7' : 'G2'))));

    if (!vetoReason && cfg.enabledBots && cfg.enabledBots[subBotId] === false) {
      vetoReason = 'Sub-Bot ' + subBotId + ' desativado na configuração da Desk';
    }

    var structStop = side === 'SHORT' ? Math.max(m.high, num(m.prev.high, m.high)) : Math.min(m.low, num(m.prev.low, m.low));
    var entryRef = (!vetoReason && livePx > 0) ? livePx : m.close;
    var plan = computeAdaptivePlan({
      symbol: sym,
      side: side,
      entryPrice: entryRef,
      atrPct: m.atrPct,
      structuralStopPrice: structStop,
      isAlpha: isAlpha,
      oiUsd: oiUsd,
      maxLeverage: cfg.leverage || cfg.maxLeverage,
      riskBudgetRoePct: cfg.riskBudgetRoePct
    });

    var setupId = side === 'SHORT' ? 'ARQ_C_SHORT_TRAP' : (sweptLow || breakoutUp ? 'ARQ_B_IGNICAO' : 'ARQ_A_MOLA');
    var tag = side === 'SHORT'
      ? 'Long Trap · Short'
      : (sweptLow ? ('Sweep Spring' + (isAlpha ? ' Alpha' : ''))
        : (maxRng >= 3 ? ('Mola R' + maxRng + (isAlpha ? ' Alpha' : '')) : 'Ignição Vela Fechada'));

    var approved = vetoReason === null;
    var verdict = approved ? 'ENTRAR' : (rawScore >= 64 && !vScored.climaxVeto ? 'ARMANDO' : 'IGNORAR');

    /* Telemetria padronizada dos 12 Agentes para a Desk e Caixa-Preta 24h */
    var agents12 = [
      { id: 'A1', name: 'BTC REGIME', vote: (side === 'LONG' && btcInReset && !isImmuneG5) ? 'VETO' : 'OK', detail: (isImmuneG5 ? 'G5 Imune · ' : '') + subBotId },
      { id: 'A2', name: 'VELA FECHADA', vote: hasCandleTrigger ? 'OK' : 'WAIT', detail: tf.toUpperCase() + ' · $' + r4(m.close) },
      { id: 'A3', name: 'CAIXA / MOLA', vote: maxRng >= 3 ? 'OK' : 'WAIT', detail: 'R' + maxRng + ' (' + r2(m.boxSpanAtr) + ' ATR)' },
      { id: 'A4', name: 'ANTI-CLÍMAX', vote: (vScored.climaxVeto || (side === 'LONG' && m.rsi > 72)) ? 'VETO' : 'OK', detail: 'RSI ' + Math.round(m.rsi) + ' · EMA ' + r2(m.distEma29Pct) + '%' },
      { id: 'A5', name: 'HFT / RAIZ', vote: (tpsR >= 1.12 || maxRng >= 3) ? 'OK' : 'WAIT', detail: r2(tpsR) + 'x' },
      { id: 'A6', name: 'OI FLUXO', vote: (side === 'SHORT' ? oi5 <= -0.15 : (oi5 >= minOiReq || oi4h >= 12)) ? 'OK' : 'VETO', detail: (oi5 >= 0 ? '+' : '') + r2(oi5) },
      { id: 'A7', name: 'CVD / SWEEP', vote: (m.cvd4Pct >= -6.5 || sweptLow) ? 'OK' : 'VETO', detail: 'Taker ' + r2(m.takerRatio3) },
      { id: 'A8', name: 'LSR SQUEEZE', vote: (side === 'SHORT' ? lsr5 >= 1.78 : lsr5 <= 1.78) ? 'OK' : 'VETO', detail: 'LSR ' + r2(lsr5) },
      { id: 'A9', name: 'FUNDING', vote: (side === 'LONG' ? funding < 0.00045 : funding > -0.00075) ? 'OK' : 'VETO', detail: (funding * 100).toFixed(3) + '%' },
      { id: 'A10', name: 'CORREDOR', vote: hardBookWallBlock ? 'VETO' : 'OK', detail: maxRng >= 3 ? ('Caixa R' + maxRng + ' Isenta') : 'Livre' },
      { id: 'A11', name: 'VEC16 SUPER', vote: rawScore >= minScoreReq ? 'OK' : 'WAIT', detail: rawScore + '/100 (' + plan.leverage + 'x)' },
      { id: 'A12', name: 'ESCADA 4D', vote: 'OK', detail: '0x0➔1.6%➔3%➔Surf' }
    ];

    return {
      approved: approved,
      verdict: verdict,
      symbol: sym,
      shortSym: sym.replace(/USDT$/, ''),
      tf: tf,
      side: side,
      subBotId: subBotId,
      isAlpha: isAlpha,
      isImmuneG5: isImmuneG5,
      score: rawScore,
      setupId: setupId,
      tag: tag,
      closedCandleTime: m.timeSec,
      closedCandleClose: m.close,
      livePrice: livePx,
      postCloseDriftPct: r2(driftPct),
      oi5: r2(oi5),
      lsr5: r2(lsr5),
      eb5: r2(eb5),
      tpsR: r2(tpsR),
      rsiClosed: Math.round(m.rsi),
      atrPct: r2(m.atrPct),
      leverage: plan.leverage,
      plan: plan,
      vec16: vec16,
      agents12: agents12,
      vetoReason: approved ? ('APROVADA (' + tag + ' · ' + plan.leverage + 'x)') : vetoReason
    };
  }

  /* =========================================================================
   * 6. RADAR SNAPSHOT 0ms & ESCADA DE 4 DEGRAUS (ZERO DEVOLUÇÃO DE LUCRO)
   * ========================================================================= */
  function evaluateSnapshotCoin(sym, coinObj, ctx) {
    var clean = normSym(sym);
    var empty = { symbol: clean, verdict: 'IGNORAR', score: 0, side: 'LONG' };
    if (!clean || NO_SURF_MAJORS[clean] || !coinObj) return empty;

    var px = num(coinObj.price || coinObj['price:1m'], 0);
    if (!(px > 0)) return empty;

    var c = ctx || {};
    var oiUsd = num(coinObj['oi:5m'] != null ? coinObj['oi:5m'] : coinObj.oi, 0);
    var isAlpha = isAlphaPerpCoin(clean, oiUsd, c.perpOnlyMap);
    if (c.onlyBinanceAlpha && !isAlpha) return empty;

    var oi5 = coinObj['oi_trend:5m'] != null ? num(coinObj['oi_trend:5m'], 0) : (num(coinObj['oi_trend:4h'], 0) * 0.22);
    var oi4h = num(coinObj['oi_trend:4h'], oi5 * 4);
    var lsr5 = num(coinObj['lsr:5m'], 1.25);
    var eb5 = coinObj['exp_btc:5m'] != null ? num(coinObj['exp_btc:5m'], 0) : (num(coinObj['exp:5m'], 0) - num(c.btcObj && c.btcObj['exp:5m'], 0));
    var eb1h = coinObj['exp_btc:1h'] != null ? num(coinObj['exp_btc:1h'], eb5) : eb5;
    var rsi5 = num(coinObj['rsi:5m'], 54);
    var rngMax = Math.max(
      num(coinObj['range_level:5m'], 0),
      num(coinObj['range_level:15m'], 0),
      num(coinObj['range_level:1h'], 0),
      num(coinObj['range_level:4h'], 0)
    );
    var tpsR = num(coinObj.__tpsRatio, 1.0);
    var funding = c.fundingRate !== undefined ? c.fundingRate : num(coinObj.funding_rate, null);
    var sideMode = String(c.sideMode || 'BOTH').toUpperCase();

    var isShortSetup = sideMode !== 'LONG_ONLY' && lsr5 >= 1.85 && (oi5 <= -0.20 || eb5 < -1.0);
    if (sideMode === 'SHORT_ONLY' && !isShortSetup) return empty;
    var side = isShortSetup ? 'SHORT' : 'LONG';

    var vec16 = buildLiveVec16FromSnapshot(coinObj, c.btcObj || {}, funding, side);
    var scored = scoreVec16(vec16);

    var isImmuneG5 = side === 'LONG' && ((eb5 >= 1.8 && eb1h >= 1.5) || (oi4h >= 18 && lsr5 <= 1.12));
    var btcResetBlocked = Boolean(c.btcInReset && side === 'LONG' && !isImmuneG5);

    var finalScore = clamp(scored.score + (isAlpha ? 5 : 0) + (isImmuneG5 ? 4 : 0), 5, 99);
    var verdict = 'IGNORAR';
    if (!scored.climaxVeto && !btcResetBlocked && vec16[12] >= 0.50) {
      if (finalScore >= 76 && (scored.archetype !== null || isShortSetup)) {
        verdict = 'ENTRAR';
      } else if (finalScore >= 64) {
        verdict = 'ARMANDO';
      }
    }

    var tag = isShortSetup
      ? 'Long Trap · Short'
      : (scored.archetype === 'ARQ_B_IGNICAO'
          ? (isAlpha ? 'Ignição Alpha' : 'Ignição BTC')
          : (rngMax >= 3 ? ('Mola R' + rngMax + (isAlpha ? ' Alpha' : '')) : 'Reload Base'));

    var plan = computeAdaptivePlan({
      symbol: clean,
      side: side,
      entryPrice: px,
      atrPct: num(c.atrPct, isAlpha ? 1.55 : 1.15),
      isAlpha: isAlpha,
      oiUsd: oiUsd,
      maxLeverage: c.maxLeverage,
      riskBudgetRoePct: c.riskBudgetRoePct
    });

    return {
      symbol: clean,
      shortSym: clean.replace(/USDT$/, ''),
      verdict: verdict,
      score: finalScore,
      side: side,
      tag: tag,
      archetype: isShortSetup ? 'ARQ_C_SHORT_TRAP' : (scored.archetype || 'ARMING'),
      isAlpha: isAlpha,
      isImmuneG5: isImmuneG5,
      price: px,
      chg1d: r2(num(coinObj['price_change:1D'], 0)),
      oi5: r2(oi5),
      lsr5: r2(lsr5),
      eb5: r2(eb5),
      tpsR: r2(tpsR),
      rsi5: Math.round(rsi5),
      rngMax: rngMax,
      leverage: plan.leverage,
      plan: plan,
      vec16: vec16
    };
  }

  function rankSuperWaves(coinsMap, ctx) {
    if (!coinsMap || typeof coinsMap !== 'object') return { enterNow: [], arming: [], topList: [] };
    var c = Object.assign({}, ctx || {}, { btcObj: coinsMap.BTCUSDT || {} });
    var fundingMap = c.fundingMap || (root && root.__EQ_DESK_FUNDING__) || {};
    var enterNow = [], arming = [];

    Object.keys(coinsMap).forEach(function (sym) {
      var res = evaluateSnapshotCoin(sym, coinsMap[sym], Object.assign({}, c, { fundingRate: fundingMap[sym] }));
      if (res.verdict === 'ENTRAR') enterNow.push(res);
      else if (res.verdict === 'ARMANDO') arming.push(res);
    });

    var cmp = function (a, b) {
      return (b.score - a.score) || ((b.isAlpha ? 1 : 0) - (a.isAlpha ? 1 : 0)) || (b.oi5 - a.oi5);
    };
    enterNow.sort(cmp);
    arming.sort(cmp);

    var limit = Math.max(4, num(c.limit, 10));
    return {
      enterNow: enterNow.slice(0, limit),
      arming: arming.slice(0, limit),
      topList: enterNow.concat(arming).slice(0, limit)
    };
  }

  function detectVacuumExhaustion(bar, prevBar, side) {
    if (!bar) return { isVacuum: false, signals: [] };
    var isShort = side === 'SHORT';
    var o = num(bar.open, 0), h = num(bar.high, 0), l = num(bar.low, 0), c = num(bar.close, 0);
    var span = Math.max(1e-12, h - l);
    var rsi = num(bar.rsi, 52);
    var oiTr = num(bar.oiTrend, num(bar.oi_trend, 0));
    var lsrTr = num(bar.lsrTrend, num(bar.lsr_trend, 0));
    var volR = num(bar.volRatio, 1);
    var sigs = [];

    if (!isShort) {
      if (((h - Math.max(o, c)) / span) * 100 >= 44 && volR >= 1.25) sigs.push('Pavio Absorção Topo');
      if (rsi >= 76) sigs.push('RSI Clímax');
      if (oiTr <= -0.15) sigs.push('OI Caindo no Topo');
      if (lsrTr >= 0.45 && rsi >= 68) sigs.push('Varejo no Topo');
      if (prevBar && h > num(prevBar.high, 0) && c < num(prevBar.high, 0) && c < o) sigs.push('UTAD');
    } else {
      if (((Math.min(o, c) - l) / span) * 100 >= 44 && volR >= 1.25) sigs.push('Pavio Absorção Fundo');
      if (rsi <= 24) sigs.push('RSI Sobrevenda');
      if (oiTr >= 0.25 && c > o) sigs.push('OI Retomando');
      if (lsrTr <= -0.45 && rsi <= 32) sigs.push('Shorts Atrasados');
    }
    return { isVacuum: sigs.length >= 2, signals: sigs };
  }

  function stepOpenPosition(pos, bar, prevBar) {
    if (!pos || !bar) return { closed: false, event: null };
    var dir = pos.side === 'SHORT' ? -1 : 1;
    var entry = num(pos.entry, 1);
    var favPx = dir === 1 ? num(bar.high, bar.close) : num(bar.low, bar.close);
    var advPx = dir === 1 ? num(bar.low, bar.close) : num(bar.high, bar.close);
    var atr = Math.max(num(bar.atr, entry * 0.012), entry * 0.003);
    var lad = BENCHMARK.ladder;

    if (pos.remQtyFrac === undefined) pos.remQtyFrac = pos.partialDone ? 0.75 : 1.0;
    if (pos.realizedSpotPct === undefined) pos.realizedSpotPct = 0;
    if (pos.stepLevel === undefined) pos.stepLevel = pos.beLocked ? 1 : 0;
    if (pos.mfePct === undefined) pos.mfePct = 0;
    if (pos.maePct === undefined) pos.maePct = 0;
    if (!pos.peakPrice) pos.peakPrice = entry;

    if (dir === 1 ? (advPx <= pos.stop) : (advPx >= pos.stop)) {
      var exitSpotPct = (((pos.stop - entry) * dir) / entry) * 100;
      var totalSpotNetPct = r2(pos.realizedSpotPct + exitSpotPct * pos.remQtyFrac - ROUNDTRIP_COST_PCT);
      return {
        closed: true,
        exitPrice: pos.stop,
        netSpotPct: totalSpotNetPct,
        roePct: r2(totalSpotNetPct * Math.max(1, num(pos.leverage, 8))),
        reason: pos.stepLevel >= 3 ? 'Escada D3 (+3.0% Spot Travado)'
          : (pos.stepLevel === 2 ? 'Escada D2 (+1.6% Spot Travado)'
            : (pos.stepLevel === 1 ? '0x0 Pós-Parcial 25%' : 'Stop Anti-Violino'))
      };
    }

    var favSpotPct = (((favPx - entry) * dir) / entry) * 100;
    var advSpotPct = (((entry - advPx) * dir) / entry) * 100;
    if (favSpotPct > pos.mfePct) { pos.mfePct = r2(favSpotPct); pos.peakPrice = favPx; }
    if (pos.stepLevel === 0 && advSpotPct > pos.maePct) pos.maePct = r2(advSpotPct);

    var evt = null;
    if (pos.stepLevel < 1 && favSpotPct >= Math.max(lad.step1MfeSpotPct, num(pos.beTriggerSpotPct, 1.50))) {
      pos.realizedSpotPct = r4(pos.realizedSpotPct + favSpotPct * lad.step1PartialFrac);
      pos.remQtyFrac = r4(Math.max(0, pos.remQtyFrac - lad.step1PartialFrac));
      var lock1 = entry * (1 + dir * (lad.step1LockSpotPct / 100));
      pos.stop = dir === 1 ? Math.max(pos.stop, lock1) : Math.min(pos.stop, lock1);
      pos.stepLevel = 1;
      pos.beLocked = true;
      pos.partialDone = true;
      evt = 'DEGRAU_1_0X0';
    }
    if (pos.stepLevel < 2 && favSpotPct >= lad.step2MfeSpotPct) {
      var lock2 = entry * (1 + dir * (lad.step2LockSpotPct / 100));
      pos.stop = dir === 1 ? Math.max(pos.stop, lock2) : Math.min(pos.stop, lock2);
      pos.stepLevel = 2;
      evt = 'DEGRAU_2_PLUS160';
    }
    if (pos.stepLevel < 3 && favSpotPct >= lad.step3MfeSpotPct) {
      var p3 = Math.min(lad.step3PartialFrac, pos.remQtyFrac * 0.5);
      pos.realizedSpotPct = r4(pos.realizedSpotPct + favSpotPct * p3);
      pos.remQtyFrac = r4(Math.max(0, pos.remQtyFrac - p3));
      var lock3 = entry * (1 + dir * (lad.step3LockSpotPct / 100));
      pos.stop = dir === 1 ? Math.max(pos.stop, lock3) : Math.min(pos.stop, lock3);
      pos.stepLevel = 3;
      evt = 'DEGRAU_3_PLUS300';
    }
    if (pos.mfePct >= lad.step4MegaMfeSpotPct) {
      var prevStep = pos.stepLevel;
      pos.stepLevel = 4;
      var vac = detectVacuumExhaustion(bar, prevBar, pos.side);
      var trailPx = pos.peakPrice - dir * (atr * (vac.isVacuum ? lad.vacuumTightAtrMult : lad.step4TrailAtrMult));
      pos.stop = dir === 1 ? Math.max(pos.stop, trailPx) : Math.min(pos.stop, trailPx);
      if (vac.isVacuum) evt = 'VACUO_UTAD_APERTO';
      else if (prevStep < 4) evt = 'DEGRAU_4_MEGA_SURF';
    }

    if (num(pos.target, 0) > 0 && (dir === 1 ? (favPx >= pos.target) : (favPx <= pos.target))) {
      var trgSpotPct = (((pos.target - entry) * dir) / entry) * 100;
      var trgNetSpot = r2(pos.realizedSpotPct + trgSpotPct * pos.remQtyFrac - ROUNDTRIP_COST_PCT);
      return {
        closed: true,
        exitPrice: pos.target,
        netSpotPct: trgNetSpot,
        roePct: r2(trgNetSpot * Math.max(1, num(pos.leverage, 8))),
        reason: 'Alvo Surf Atingido'
      };
    }

    return { closed: false, event: evt };
  }

  /* =========================================================================
   * 7. MOTOR WALK-FORWARD & PONTE REAL COM `backtest-engine.js` v5.0.0
   * ========================================================================= */
  function evaluateSignal(features, idx, ctx) {
    var empty = { triggered: false, score: 0, side: null, setupId: null, vetoReason: 'Sem gatilho' };
    if (!Array.isArray(features) || idx < 22 || idx >= features.length) return empty;
    var f = features[idx], prev = features[idx - 1];
    if (!f || !(num(f.close, 0) > 0)) return empty;

    var c = ctx || {};
    var sym = normSym(c.symbol || f.symbol || 'ALTUSDT');
    if (NO_SURF_MAJORS[sym]) return empty;

    var close = num(f.close, 0), open = num(f.open, close), high = num(f.high, close), low = num(f.low, close);
    var span = Math.max(1e-12, high - low);
    var upperWickPct = ((high - Math.max(open, close)) / span) * 100;
    var lowerWickPct = ((Math.min(open, close) - low) / span) * 100;
    var closePos = (close - low) / span;
    var atr = Math.max(num(f.atr, close * 0.011), close * 0.003);
    var atrPct = (atr / close) * 100;
    var rsi = num(f.rsi, 52);

    var boxH = -Infinity, boxL = Infinity;
    for (var b = Math.max(0, idx - 12); b < idx; b++) {
      if (num(features[b].high, 0) > boxH) boxH = num(features[b].high, 0);
      if (num(features[b].low, Infinity) < boxL) boxL = num(features[b].low, Infinity);
    }
    var rngLvl = Math.max(num(f.rangeLevel, 0), num(f.range_level, 0), num(f.maxRange, 0));
    if (rngLvl === 0 && boxH > boxL) rngLvl = ((boxH - boxL) / atr) <= 2.6 ? 5 : (((boxH - boxL) / atr) <= 3.6 ? 4 : 3);

    var oiTrend = num(f.oiTrend, num(f.oi_trend, 0));
    var lsr = num(f.lsr, 1.18);
    var cvd4Pct = num(f.cvd4Pct, num(f.cvdPct, close >= open ? 1.5 : -1.5));
    var expBtc = num(f.expBtc, num(f.exp_btc, 0));
    var funding = num(c.fundingRate !== undefined ? c.fundingRate : f.fundingRate, 0);
    var isAlpha = isAlphaPerpCoin(sym, num(c.oiUsd || f.oiUsd, 0));
    var modeDir = String(c.sideMode || 'BOTH').toUpperCase();

    var v16 = Array.isArray(f.vec16) && f.vec16.length === 16 ? f.vec16 : null;
    var vScore = v16 ? scoreVec16(v16) : { prob: 0.65, score: 68, climaxVeto: false, archetype: null };
    if (vScore.climaxVeto || rsi >= 73) return Object.assign({}, empty, { vetoReason: 'Trava Anti-Clímax (Esticada/RSI)' });

    var chosen = null;
    if (modeDir !== 'SHORT_ONLY' && funding < 0.00045 && upperWickPct <= 42) {
      var bull = close > open && closePos >= 0.48;
      var distBaseAtr = Math.max(0, (close - boxL) / atr);
      var sweptLow = (low < boxL * 0.9995 || num(prev.low, low) < boxL * 0.9995) && close > boxL;

      if (bull && distBaseAtr <= 2.75 && rngLvl >= 3 && (close >= boxL + (boxH - boxL) * 0.58) && (oiTrend >= 0 || lsr <= 1.30)) {
        chosen = { side: 'LONG', setupId: 'ARQ_A_MOLA', setupName: 'Mola R' + rngLvl + (isAlpha ? ' Alpha' : ''), structStop: Math.min(low, boxL) };
      } else if (bull && distBaseAtr <= 2.65 && (sweptLow || lowerWickPct >= 26 || (oiTrend > 0.25 && expBtc > 0)) && cvd4Pct >= -6.0 && lsr <= 1.55) {
        chosen = { side: 'LONG', setupId: 'ARQ_B_IGNICAO', setupName: 'Ignição / Sweep' + (isAlpha ? ' Alpha' : ''), structStop: Math.min(low, num(prev.low, low)) };
      }
    }

    if (!chosen && modeDir !== 'LONG_ONLY' && funding > -0.00075 && lowerWickPct <= 42) {
      var bear = close < open && closePos <= 0.48;
      var sweptHigh = (high > boxH * 1.0005 || num(prev.high, high) > boxH * 1.0005) && close < boxH;
      if (bear && (sweptHigh || upperWickPct >= 28 || close < boxL) && lsr >= 1.80 && oiTrend <= -0.15 && rsi >= 28) {
        chosen = { side: 'SHORT', setupId: 'ARQ_C_SHORT_TRAP', setupName: 'Long Trap Short', structStop: Math.max(high, num(prev.high, high)) };
      }
    }

    if (!chosen) return empty;
    var finalScore = clamp(Math.round(vScore.score + (isAlpha ? 5 : 0)), 40, 99);
    if (finalScore < num(c.minScore, 66)) return Object.assign({}, empty, { score: finalScore });

    var plan = computeAdaptivePlan({
      symbol: sym, side: chosen.side, entryPrice: close, atrPct: atrPct,
      structuralStopPrice: chosen.structStop, isAlpha: isAlpha,
      maxLeverage: c.maxLeverage, riskBudgetRoePct: c.riskBudgetRoePct
    });

    return {
      triggered: true, symbol: sym, side: chosen.side, setupId: chosen.setupId, setupName: chosen.setupName,
      isAlpha: isAlpha, score: finalScore, entry: close, stop: plan.stop, leverage: plan.leverage,
      beTriggerPrice: plan.beTriggerPrice, target: plan.target, netRR: plan.netRR, plan: plan
    };
  }

  function simulateOnFeatures(features, customCfg) {
    var cfg = customCfg || {};
    var n = Array.isArray(features) ? features.length : 0;
    if (n < 40) return { ok: false, trades: [], netReturnPct: 0, oosNetPct: 0, winRate: 0, profitFactor: 0, maxWavePct: 0 };

    var splitIdx = Math.floor(n * 0.70), trades = [], pos = null, cooldownUntil = 22;
    for (var i = 22; i < n; i++) {
      var bar = features[i];
      if (pos) {
        var st = stepOpenPosition(pos, bar, features[i - 1]);
        if (st.closed) {
          trades.push({
            symbol: pos.symbol, side: pos.side, setupId: pos.setupId,
            entryTime: pos.entryTime, exitTime: bar.time, entry: pos.entry, exit: st.exitPrice,
            leverage: pos.leverage, mfePct: pos.mfePct, maePct: pos.maePct,
            netSpotPct: st.netSpotPct, roePct: st.roePct, stepLevel: pos.stepLevel,
            isOos: pos.entryIdx >= splitIdx, reason: st.reason
          });
          pos = null;
          cooldownUntil = i + 3;
        }
        continue;
      }
      if (i < cooldownUntil || i >= n - 2) continue;
      var sig = evaluateSignal(features, i, cfg);
      if (sig.triggered) {
        pos = {
          symbol: sig.symbol, side: sig.side, setupId: sig.setupId, entryIdx: i, entryTime: bar.time,
          entry: sig.entry, stop: sig.stop, peakPrice: sig.entry, leverage: sig.leverage,
          beTriggerSpotPct: sig.plan.beTriggerSpotPct, remQtyFrac: 1.0, realizedSpotPct: 0,
          mfePct: 0, maePct: 0, stepLevel: 0, beLocked: false
        };
      }
    }

    var netSum = 0, oosSum = 0, gWin = 0, gLoss = 0, wins = 0, losses = 0, bes = 0, maxW = 0;
    trades.forEach(function (t) {
      var ret = cfg.useSpotReturn ? t.netSpotPct : t.roePct;
      netSum += ret;
      if (t.isOos) oosSum += ret;
      if (t.mfePct > maxW) maxW = t.mfePct;
      if (ret >= 1.5) { wins++; gWin += ret; }
      else if (ret <= -1.5) { losses++; gLoss += Math.abs(ret); }
      else bes++;
    });

    return {
      ok: true, version: VERSION, strategyId: 'SUPER_MOTOR_BLACKBOX_V2',
      strategyName: '⚡ Super Motor Black-Box v2.1 (Unificado Vela Fechada + 4 Degraus)',
      tradesCount: trades.length, wins: wins, losses: losses, breakEvens: bes,
      winRate: (wins + losses) > 0 ? Math.round((wins / (wins + losses)) * 100) : 0,
      netReturnPct: r2(netSum), oosNetPct: r2(oosSum),
      profitFactor: gLoss > 0 ? r2(gWin / gLoss) : (gWin > 0 ? 9.9 : 0),
      maxWavePct: r2(maxW), trades: trades
    };
  }

  /**
   * Conecta o Cérebro Único diretamente ao `EncryptosBacktestEngine` v5.0.0:
   *  1. Registra a regra base `SUPER_MOTOR_BLACKBOX_V2` em `getBaseRulesCatalog(symbol)`;
   *  2. Unifica `runFullOptimization` no `chart.html` e no `backtest.html` com `evaluateClosedCandleUnified`,
   *     acabando com o bug da vela recém-aberta e com os falsos vetos `<1.25R` na raiz da caixa `R3-R5`.
   */
  function attachToBacktestEngine() {
    try {
      var eng = root && root.EncryptosBacktestEngine;
      if (eng) {
        /* 1. Hook no catálogo real v5.0.0 (`getBaseRulesCatalog` retorna { longRules, shortRules, all } ou Array) */
        if (typeof eng.getBaseRulesCatalog === 'function' && !eng.__superMotorCatalogHookedV21) {
          var origGetCatalog = eng.getBaseRulesCatalog.bind(eng);
          eng.getBaseRulesCatalog = function (symbol) {
            var catalog = origGetCatalog(symbol);
            if (!catalog) return catalog;

            var buildRule = function (forcedSide) {
              return {
                id: forcedSide === 'SHORT' ? 'SUPER_MOTOR_SHORT_V2' : 'SUPER_MOTOR_BLACKBOX_V2',
                name: forcedSide === 'SHORT'
                  ? '⚡ Super Motor Short Trap v2.1 (Vela Fechada)'
                  : '⚡ Super Motor Unificado v2.1 (Vela Fechada + 4 Degraus)',
                shortName: forcedSide === 'SHORT' ? 'Super Short v2.1' : 'Super Motor v2.1',
                side: forcedSide || 'BOTH',
                isLongOnly: forcedSide === 'LONG',
                tags: ['SUPER_MOTOR', 'CLOSED_CANDLE', '4_STEPS'],
                check: function (f, idx, allFeatures) {
                  if (Array.isArray(allFeatures) && typeof idx === 'number') {
                    var res = evaluateSignal(allFeatures, idx, { symbol: symbol, sideMode: forcedSide ? (forcedSide + '_ONLY') : 'BOTH' });
                    if (!res.triggered) return forcedSide ? false : null;
                    return forcedSide ? (res.side === forcedSide) : res.side;
                  }
                  if (!f) return forcedSide ? false : null;
                  var rsi = num(f.rsi, 52);
                  var bull = num(f.close, 0) > num(f.open, 0);
                  var rng = Math.max(num(f.rangeLevel, 0), num(f.range_level, 0), num(f.maxRange, 0));
                  var oiOk = Boolean(f.newMoneyOiBull || num(f.oiTrend, num(f.oi_trend, 0)) >= 0.25 || f.oiTrend == null);
                  var lsrOk = Boolean(f.strictLsrDrop || f.lsrSafeMinutoZero || num(f.lsr, 1.2) <= 1.35);
                  if (forcedSide !== 'SHORT' && rsi <= 72 && bull && oiOk && lsrOk && (rng >= 3 || f.sweptLiquidityLow)) {
                    return forcedSide === 'LONG' ? true : 'LONG';
                  }
                  if (forcedSide !== 'LONG' && !bull && rsi >= 28 && num(f.lsr, 1.2) >= 1.82 && num(f.oiTrend, 0) <= -0.15) {
                    return forcedSide === 'SHORT' ? true : 'SHORT';
                  }
                  return forcedSide ? false : null;
                }
              };
            };

            if (Array.isArray(catalog)) {
              if (!catalog.some(function (r) { return r && r.id === 'SUPER_MOTOR_BLACKBOX_V2'; })) {
                catalog.push(buildRule(null));
              }
              return catalog;
            }

            if (Array.isArray(catalog.longRules) && !catalog.longRules.some(function (r) { return r && r.id === 'SUPER_MOTOR_BLACKBOX_V2'; })) {
              var lRule = buildRule('LONG');
              catalog.longRules.push(lRule);
              if (Array.isArray(catalog.all)) catalog.all.push(lRule);
            }
            if (Array.isArray(catalog.shortRules) && !catalog.shortRules.some(function (r) { return r && r.id === 'SUPER_MOTOR_SHORT_V2'; })) {
              var sRule = buildRule('SHORT');
              catalog.shortRules.push(sRule);
              if (Array.isArray(catalog.all)) catalog.all.push(sRule);
            }
            return catalog;
          };
          eng.__superMotorCatalogHookedV21 = true;
        }

        /* 2. Hook unificador em `runFullOptimization` (Preserva `features.length === candles.length` no Gráfico!) */
        if (typeof eng.runFullOptimization === 'function' && !eng.__superMotorUnifiedHookedV21) {
          var origOpt = eng.runFullOptimization.bind(eng);
          eng.runFullOptimization = function (opts) {
            if (!opts || !Array.isArray(opts.candles) || opts.candles.length < 30) {
              return origOpt(opts);
            }

            /* Roda `origOpt` com TODOS os candles intactos para nunca desalinhar marcadores/crosshair no chart.html */
            var result = origOpt(opts);

            var lastBar = opts.candles[opts.candles.length - 1];
            var lastSec = Number(lastBar.time) > 1e11 ? Math.floor(Number(lastBar.time) / 1000) : Number(lastBar.time);
            var isRealtimeSeries = Math.abs(Math.floor(Date.now() / 1000) - lastSec) < 21600;
            if (!isRealtimeSeries) return result;

            var sym = normSym(opts.symbol || '');
            var tf = opts.tf || '15m';
            var livePx = (root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getLivePrice === 'function'
              ? root.EncryptosCloudSync.getLivePrice(sym) : 0) || num(lastBar.close, 0);

            var snap = opts.eassetsSnapshot ||
              (root.__ENCRYPTOS_CLOUD_LATEST__ && root.__ENCRYPTOS_CLOUD_LATEST__.coins && root.__ENCRYPTOS_CLOUD_LATEST__.coins[sym]) || {};
            var btcSnap = (root.__ENCRYPTOS_CLOUD_LATEST__ && root.__ENCRYPTOS_CLOUD_LATEST__.coins && root.__ENCRYPTOS_CLOUD_LATEST__.coins.BTCUSDT) || {};
            var funding = (root.__EQ_DESK_FUNDING__ && root.__EQ_DESK_FUNDING__[sym]);

            var unified = evaluateClosedCandleUnified({
              symbol: sym,
              tf: tf,
              candles: opts.candles,
              livePrice: livePx,
              coinSnapshot: snap,
              btcSnapshot: btcSnap,
              fundingRate: funding,
              cfg: opts.config || {}
            });

            if (result && result.liveStatus && unified) {
              result.liveStatus.unifiedBrainV21 = unified;
              result.liveStatus.evaluatedOnClosedCandle = true;
              result.liveStatus.closedCandleTime = unified.closedCandleTime;

              if (unified.approved) {
                result.liveStatus.directTrigger = true;
                result.liveStatus.corridorFree = true;
                result.liveStatus.vetoReason = null;
                if (unified.side === 'SHORT') result.liveStatus.scoreShort = Math.max(num(result.liveStatus.scoreShort, 0), unified.score);
                else result.liveStatus.scoreLong = Math.max(num(result.liveStatus.scoreLong, 0), unified.score);

                result.liveStatus.livePlan = Object.assign({}, result.liveStatus.livePlan || {}, {
                  symbol: sym,
                  tf: tf,
                  side: unified.side,
                  entry: unified.plan.entry,
                  stop: unified.plan.stop,
                  liq1: unified.plan.beTriggerPrice,
                  beLockPrice: unified.plan.beLockPrice,
                  step2Price: unified.plan.step2TriggerPrice,
                  step3Price: unified.plan.step3TriggerPrice,
                  target: unified.plan.target,
                  leverage: unified.plan.leverage,
                  netRR: unified.plan.netRR,
                  subBotId: unified.subBotId,
                  tag: unified.tag
                });
              } else if (result.liveStatus.directTrigger && /Clímax|Esticada|Pavio|Funding|escapou|invalidada|Reset/i.test(String(unified.vetoReason || ''))) {
                result.liveStatus.directTrigger = false;
                result.liveStatus.vetoReason = unified.vetoReason;
              }
            }
            return result;
          };
          eng.__superMotorUnifiedHookedV21 = true;
        }
      }

      if (typeof document !== 'undefined') {
        var sel = document.getElementById('sel-rule-lock');
        if (sel && !sel.querySelector('option[value="SUPER_MOTOR_BLACKBOX_V2"]')) {
          var opt = document.createElement('option');
          opt.value = 'SUPER_MOTOR_BLACKBOX_V2';
          opt.textContent = '⚡ Super Motor Unificado v2.1 (Vela Fechada + 4 Degraus)';
          sel.insertBefore(opt, sel.children[2] || null);
        }
      }
    } catch (_) {}
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attachToBacktestEngine);
    else attachToBacktestEngine();
    setTimeout(attachToBacktestEngine, 900);
  }

  return {
    VERSION: VERSION,
    BENCHMARK: BENCHMARK,
    VEC16_WEIGHTS: VEC16_WEIGHTS,
    isAlphaPerpCoin: isAlphaPerpCoin,
    splitClosedCandles: splitClosedCandles,
    computeCausalBarMetrics: computeCausalBarMetrics,
    evaluateClosedCandleUnified: evaluateClosedCandleUnified,
    scoreVec16: scoreVec16,
    buildLiveVec16FromSnapshot: buildLiveVec16FromSnapshot,
    computeAdaptivePlan: computeAdaptivePlan,
    evaluateSnapshotCoin: evaluateSnapshotCoin,
    rankSuperWaves: rankSuperWaves,
    detectVacuumExhaustion: detectVacuumExhaustion,
    stepOpenPosition: stepOpenPosition,
    evaluateSignal: evaluateSignal,
    simulateOnFeatures: simulateOnFeatures,
    attachToBacktestEngine: attachToBacktestEngine
  };
});
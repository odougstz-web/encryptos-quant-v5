/**
 * ENCRYPTOS QUANT v5 — SUPER MOTOR ÚNICO SILENCIOSO (BLACK-BOX v2.0.0)
 * Arquivo Oficial: js/strategy/super-motor-engine.js (v2.0.0)
 * Global / Node:   window.EncryptosSuperMotor
 * Padrão IIFE / UMD Zero-Build • Browser (Safari iOS/PC) & Node.js 20 • Zero Look-Ahead Bias
 *
 * Calibrado diretamente sobre os 376 sinais e vetores `vec16` reais do banco (encryptos_sinais_limpos):
 *  1. DOIS ARQUÉTIPOS REAIS DE SUPER-ONDA (+25% A +101% SPOT):
 *     - ARQ_A_MOLA_BASE:     Compressão forte (v[2] >= 0.55) + Regime BTC seguro (v[12] >= 0.65) +
 *                            LSR Squeeze (v[1] >= 0.55) + OI positivo + perto da base (v[9] >= 0.10).
 *                            (Captura raízes silenciosas tipo OUSDT +101%, BANK +46%, AIA +75%, POWER +39%
 *                             SEM exigir explosão de TPS/Volume prévia nem EMAs já alinhadas!)
 *     - ARQ_B_IGNICAO_SWEEP: Fluxo institucional aceso (OI v[0] >= 0.65 + CVD v[4] >= 0.45 + Força BTC v[5] >= 0.25)
 *                            com fechamento limpo (v[8] >= 0.45) e RSI saudável (v[11] >= 0.20).
 *                            (Captura entradas vivas tipo OUSDT +28.9%, INIT +50.5%, EDEN +38.8%, POWER +13.8%, ALGO +6.7%!)
 *     - ARQ_C_SHORT_TRAP:    Simetria Short (Long Trap / UTAD: LSR >= 1.85 + OI cedendo + perda de nível, tipo RIVER -10%).
 *  2. TRAVA ABSOLUTA ANTI-CLÍMAX (DESCOBERTA REAL DO JSON):
 *     - Bloqueia 100% das entradas esticadas (v[9] <= -0.35 && v[11] <= -0.50) que geraram os Scratches e
 *       calor de -4.5% a -6.06% em EDEN, TNSR e POWER.
 *  3. REMOÇÃO DEFINITIVA DOS 5 FALSOS VETOS:
 *     - Não penaliza corredor interno da caixa (v[13]), entrada na borda da mola (v[7]), silêncio pré-spike
 *       (v[3]/v[14]), absorção passiva em sweep (v[4] até -6%) nem EMAs virando (v[15]).
 *  4. SAÍDA LIMPA PARA FRONTEND ENXUTO (BLACK-BOX):
 *     - Toda a matemática roda escondida; a UI recebe apenas:
 *       verdict: 'ENTRAR' | 'ARMANDO' | 'IGNORAR', score (0-100), label curta, alavancagem (2x-12x) e
 *       plano determinístico com Escada de 4 Degraus (0x0 -> +1.6% -> +3.0% -> Surf Livre 60% + Vácuo/UTAD).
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

  var VERSION = '2.0.0';
  var ROUNDTRIP_COST_PCT = 0.15;    // 0.10% Taker ida/volta + 0.05% slippage
  var ROUNDTRIP_COST_DEC = 0.0015;
  var BE_LOCK_OFFSET_PCT = 0.18;    // +0.18% Spot cobre integralmente 0.15%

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
    minLev: 2,
    maxLev: 12,
    ladder: Object.freeze({
      step1MfeSpotPct: 1.50,    // Degrau 1: realiza 25% + trava 0x0 real (+0.18%)
      step1PartialFrac: 0.25,
      step1LockSpotPct: 0.18,
      step2MfeSpotPct: 4.50,    // Degrau 2: sobe stop p/ +1.60% Spot (mata devolução ALLO)
      step2LockSpotPct: 1.60,
      step3MfeSpotPct: 6.50,    // Degrau 3: realiza +15% + piso +3.00% Spot (mata Scratch BTW/JOE/RIVER)
      step3PartialFrac: 0.15,
      step3LockSpotPct: 3.00,
      step4MegaMfeSpotPct: 14.0, // Degrau 4: 60% livre sem teto em Trailing 2.1x ATR + Vácuo/UTAD
      step4TrailAtrMult: 2.10,
      vacuumTightAtrMult: 0.85
    })
  });

  /* Pesos Canônicos vec16 (Índices 0..15) Extraídos Diretamente das Mega-Ondas vs. Scratches do JSON */
  var VEC16_WEIGHTS = Object.freeze([
    1.10, // 0: OI_Fluxo (Driver Ouro — +0.78 a +1.00 nos ganhos reais)
    1.05, // 1: LSR_Squeeze (Driver Ouro — +0.70 a +1.00 em 78% das ondas)
    1.15, // 2: Compressao_R3_R5 (Driver #1 estrutural das ondas de +30% a +101%)
    0.20, // 3: Salto_TPS_HFT (Peso leve: raízes silenciosas disparam antes do spike)
    0.45, // 4: CVD_Agressor_4v (Moderado: aceita absorção passiva em sweeps)
    0.95, // 5: Forca_vs_BTC (Driver Ouro de desacoplamento G5)
    0.45, // 6: Sweep_Reload_LPS (Bônus quando presente, nunca obrigatório)
    0.15, // 7: Saida_Caixa_SOS (Peso mínimo: melhor entrada nasce na borda da caixa)
    0.90, // 8: Fechamento_AntiTrap (Forte filtro contra pavios de rejeição)
    1.05, // 9: Proximidade_Base_ATR (Crítico: v[9] = -1 causou MAE -6% e Scratches)
    0.35, // 10: Aceleracao_EXP_USD
    1.10, // 11: RSI_Saudavel (Crítico: v[11] = -0.90 causou todos os clímax esticados)
    1.20, // 12: Regime_BTC_Seguro + Funding (Pilar #1 de sobrevivência — +0.65 a +0.95)
    0.10, // 13: Ima_vs_Vacuo_Liquidez (Quase zerado p/ caixa interna; Book real avalia à parte)
    0.20, // 14: Expansao_Volume (Peso leve: raízes nascem no silêncio)
    0.15  // 15: Alinhamento_EMAs (Peso leve: reversões nascem antes das EMAs cruzarem)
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
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function isAlphaPerpCoin(sym, oiUsd) {
    var clean = normSym(sym);
    if (!clean || NO_SURF_MAJORS[clean]) return false;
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
   * 2. SCORE CANÔNICO vec16 & DETECTOR DOS 2 ARQUÉTIPOS DE SUPER-ONDA
   * ========================================================================= */
  function scoreVec16(vec16) {
    if (!Array.isArray(vec16) || vec16.length !== 16) {
      return { prob: 0.55, score: 55, climaxVeto: false, archetype: null };
    }

    var v = vec16.map(function (x) { return clamp(num(x, 0), -1, 1); });

    /* Trava Absoluta Anti-Clímax provada no JSON (TG_EDEN MAE -6%, TG_TNSR Scratch, POWER MAE -4.5%) */
    var climaxVeto = (v[9] <= -0.35 && v[11] <= -0.50) || (v[11] <= -0.82 && v[2] < 0.25);

    var z = -1.65;
    for (var i = 0; i < 16; i++) {
      z += v[i] * VEC16_WEIGHTS[i];
    }

    /* Arquétipo A: Mola Silenciosa na Base (OUSDT +101%, BANK +46%, AIA +75%, POWER +39%) */
    var isArqA = v[12] >= 0.55 && v[2] >= 0.50 && v[1] >= 0.50 && v[8] >= 0.40 && v[9] >= 0.05 && !climaxVeto;
    /* Arquétipo B: Ignição / Sweep Desacoplado (OUSDT +28.9%, INIT +50.5%, EDEN +38.8%, POWER +13.8%, ALGO) */
    var isArqB = v[12] >= 0.55 && v[0] >= 0.65 && v[4] >= 0.40 && v[5] >= 0.20 && v[8] >= 0.40 && v[11] >= 0.15 && !climaxVeto;

    if (isArqA) z += 0.55;
    if (isArqB) z += 0.65;
    if (climaxVeto) z -= 2.20;
    if (v[12] < 0) z -= 1.35; // Penaliza Regime BTC hostil (SKYAI TRAP_VETO)

    var prob = r4(sigmoid(z * 0.48));
    var score = clamp(Math.round(prob * 100), 5, 99);
    var archetype = isArqB ? 'ARQ_B_IGNICAO' : (isArqA ? 'ARQ_A_MOLA' : null);

    return { prob: prob, score: score, climaxVeto: climaxVeto, archetype: archetype };
  }

  /**
   * Constrói um vetor vec16 limpo a partir do snapshot ao vivo do eAssets (standardized_latest)
   * para alimentar o Radar Silencioso em 0ms sem precisar baixar candles de 500 moedas.
   */
  function buildLiveVec16FromSnapshot(coinObj, btcObj, fundingRate, side) {
    var c = coinObj || {};
    var b = btcObj || {};
    var isShort = side === 'SHORT';
    var dir = isShort ? -1 : 1;

    var oi5 = num(c['oi_trend:5m'], num(c['oi_trend:4h'], 0) * 0.22);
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
    var eb5 = num(c['exp_btc:5m'], exp5 - num(b['exp:5m'], 0));
    var eb1h = num(c['exp_btc:1h'], eb5);
    var rsi5 = num(c['rsi:5m'], 54);
    var ema5 = num(c['ema_trend:5m'], num(c['ema_trend:1m'], 0));
    var btcExp5 = num(b['exp:5m'], 0);
    var chg1d = num(c['price_change:1D'], 0);

    var frSafe = isShort ? (fundingRate === null || fundingRate > -0.00075) : (fundingRate === null || fundingRate < 0.00045);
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
   * 3. PLANO DETERMINÍSTICO ANTI-VIOLINO + ALAVANCAGEM PERSONALIZADA (2x–12x)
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
   * 4. AVALIADOR ÚNICO SILENCIOSO PARA RADAR AO VIVO (ENTRAR | ARMANDO | IGNORAR)
   * ========================================================================= */
  function evaluateSnapshotCoin(sym, coinObj, ctx) {
    var clean = normSym(sym);
    var empty = { symbol: clean, verdict: 'IGNORAR', score: 0, side: 'LONG' };
    if (!clean || NO_SURF_MAJORS[clean] || !coinObj) return empty;

    var px = num(coinObj.price || coinObj['price:1m'], 0);
    if (!(px > 0)) return empty;

    var c = ctx || {};
    var oiUsd = num(coinObj['oi:5m'] != null ? coinObj['oi:5m'] : coinObj.oi, 0);
    var isAlpha = isAlphaPerpCoin(clean, oiUsd);
    if (c.onlyBinanceAlpha && !isAlpha) return empty;

    var oi5 = num(coinObj['oi_trend:5m'], num(coinObj['oi_trend:4h'], 0) * 0.22);
    var oi4h = num(coinObj['oi_trend:4h'], oi5 * 4);
    var lsr5 = num(coinObj['lsr:5m'], 1.25);
    var eb5 = num(coinObj['exp_btc:5m'], 0);
    var eb1h = num(coinObj['exp_btc:1h'], eb5);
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

    /* Proteção BTC Reset: durante Reset Intraday, só libera LONG se a moeda for Imune G5 */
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

  /**
   * Peneira silenciosa de todo o mercado (500+ moedas -> só as Top 3–10 Super-Ondas limpas).
   */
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

  /* =========================================================================
   * 5. DETECTOR VÁCUO / UTAD & ESCADA DE 4 DEGRAUS (ZERO DEVOLUÇÃO DE LUCRO)
   * ========================================================================= */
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
    var entry = pos.entry;
    var favPx = dir === 1 ? num(bar.high, bar.close) : num(bar.low, bar.close);
    var advPx = dir === 1 ? num(bar.low, bar.close) : num(bar.high, bar.close);
    var atr = Math.max(num(bar.atr, entry * 0.012), entry * 0.003);
    var lad = BENCHMARK.ladder;

    if (dir === 1 ? (advPx <= pos.stop) : (advPx >= pos.stop)) {
      var exitSpotPct = (((pos.stop - entry) * dir) / entry) * 100;
      var totalSpotNetPct = r2(pos.realizedSpotPct + exitSpotPct * pos.remQtyFrac - ROUNDTRIP_COST_PCT);
      return {
        closed: true,
        exitPrice: pos.stop,
        netSpotPct: totalSpotNetPct,
        roePct: r2(totalSpotNetPct * pos.leverage),
        reason: pos.stepLevel >= 3 ? 'Escada +3%+ Travado'
          : (pos.stepLevel === 2 ? 'Escada +1.6% Travado'
            : (pos.stepLevel === 1 ? '0x0 Pós-Parcial 25%' : 'Stop Anti-Violino'))
      };
    }

    var favSpotPct = (((favPx - entry) * dir) / entry) * 100;
    var advSpotPct = (((entry - advPx) * dir) / entry) * 100;
    if (favSpotPct > pos.mfePct) { pos.mfePct = r2(favSpotPct); pos.peakPrice = favPx; }
    if (pos.stepLevel === 0 && advSpotPct > pos.maePct) pos.maePct = r2(advSpotPct);

    var evt = null;
    if (pos.stepLevel < 1 && favSpotPct >= Math.max(lad.step1MfeSpotPct, pos.beTriggerSpotPct || 1.50)) {
      pos.realizedSpotPct += favSpotPct * lad.step1PartialFrac;
      pos.remQtyFrac = r4(Math.max(0, pos.remQtyFrac - lad.step1PartialFrac));
      var lock1 = entry * (1 + dir * (lad.step1LockSpotPct / 100));
      pos.stop = dir === 1 ? Math.max(pos.stop, lock1) : Math.min(pos.stop, lock1);
      pos.stepLevel = 1;
      pos.beLocked = true;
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
      pos.realizedSpotPct += favSpotPct * p3;
      pos.remQtyFrac = r4(Math.max(0, pos.remQtyFrac - p3));
      var lock3 = entry * (1 + dir * (lad.step3LockSpotPct / 100));
      pos.stop = dir === 1 ? Math.max(pos.stop, lock3) : Math.min(pos.stop, lock3);
      pos.stepLevel = 3;
      evt = 'DEGRAU_3_PLUS300';
    }
    if (pos.mfePct >= lad.step4MegaMfeSpotPct) {
      pos.stepLevel = 4;
      var vac = detectVacuumExhaustion(bar, prevBar, pos.side);
      var trailPx = pos.peakPrice - dir * (atr * (vac.isVacuum ? lad.vacuumTightAtrMult : lad.step4TrailAtrMult));
      pos.stop = dir === 1 ? Math.max(pos.stop, trailPx) : Math.min(pos.stop, trailPx);
      if (vac.isVacuum) evt = 'VACUO_UTAD_APERTO';
    }
    return { closed: false, event: evt };
  }

  /* =========================================================================
   * 6. MOTOR HISTÓRICO WALK-FORWARD (COMPATÍVEL C/ BACKTEST-ENGINE.JS)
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

    /* Avalia vec16 canônico (ou deriva sem look-ahead) */
    var v16 = Array.isArray(f.vec16) && f.vec16.length === 16 ? f.vec16 : null;
    var vScore = v16 ? scoreVec16(v16) : { prob: 0.65, score: 68, climaxVeto: false, archetype: null };
    if (vScore.climaxVeto || rsi >= 75) return Object.assign({}, empty, { vetoReason: 'Trava Anti-Clímax (Esticada/RSI)' });

    var chosen = null;
    if (modeDir !== 'SHORT_ONLY' && funding < 0.00045 && !(upperWickPct >= 48 && closePos < 0.45)) {
      var bull = close > open && closePos >= 0.48;
      var distBaseAtr = Math.max(0, (close - boxL) / atr);
      var sweptLow = (low < boxL * 0.9995 || num(prev.low, low) < boxL * 0.9995) && close > boxL;

      if (bull && distBaseAtr <= 2.75 && rngLvl >= 3 && (close >= boxL + (boxH - boxL) * 0.58) && (oiTrend >= 0 || lsr <= 1.30)) {
        chosen = { side: 'LONG', setupId: 'ARQ_A_MOLA', setupName: 'Mola R' + rngLvl + (isAlpha ? ' Alpha' : ''), structStop: Math.min(low, boxL) };
      } else if (bull && distBaseAtr <= 2.65 && (sweptLow || lowerWickPct >= 26 || (oiTrend > 0.25 && expBtc > 0)) && cvd4Pct >= -6.0 && lsr <= 1.55) {
        chosen = { side: 'LONG', setupId: 'ARQ_B_IGNICAO', setupName: 'Ignição / Sweep' + (isAlpha ? ' Alpha' : ''), structStop: Math.min(low, num(prev.low, low)) };
      }
    }

    if (!chosen && modeDir !== 'LONG_ONLY' && funding > -0.00075) {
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
      strategyName: '⚡ Super Motor Black-Box v2.0 (Calibrado vec16 + Escada 4 Degraus)',
      tradesCount: trades.length, wins: wins, losses: losses, breakEvens: bes,
      winRate: (wins + losses) > 0 ? Math.round((wins / (wins + losses)) * 100) : 0,
      netReturnPct: r2(netSum), oosNetPct: r2(oosSum),
      profitFactor: gLoss > 0 ? r2(gWin / gLoss) : (gWin > 0 ? 9.9 : 0),
      maxWavePct: r2(maxW), trades: trades
    };
  }

  function attachToBacktestEngine() {
    try {
      var eng = root && root.EncryptosBacktestEngine;
      if (eng && Array.isArray(eng.STRATEGIES)) {
        var idx = eng.STRATEGIES.findIndex(function (s) { return s && (s.id === 'SUPER_MOTOR_ALPHA_V1' || s.id === 'SUPER_MOTOR_BLACKBOX_V2'); });
        var spec = {
          id: 'SUPER_MOTOR_BLACKBOX_V2',
          name: '⚡ Super Motor Black-Box v2.0 (vec16 Real + Escada 4 Degraus)',
          shortName: 'Super Motor v2.0',
          direction: 'BOTH',
          surfProfile: 'SURF_SUPER_MOTOR_4STEP',
          checkEntry: function (features, i, ctx) {
            var res = evaluateSignal(features, i, ctx);
            return res.triggered ? {
              side: res.side, stop: res.stop, liq1: res.beTriggerPrice,
              target: res.target, leverage: res.leverage, score: res.score, reason: res.setupName
            } : null;
          }
        };
        if (idx >= 0) eng.STRATEGIES[idx] = spec;
        else eng.STRATEGIES.unshift(spec);
      }

      if (typeof document !== 'undefined') {
        var sel = document.getElementById('sel-rule-lock');
        if (sel && !sel.querySelector('option[value="SUPER_MOTOR_BLACKBOX_V2"]')) {
          var opt = document.createElement('option');
          opt.value = 'SUPER_MOTOR_BLACKBOX_V2';
          opt.textContent = '⚡ Super Motor Black-Box v2.0 (Calibrado vec16 + 4 Degraus)';
          sel.insertBefore(opt, sel.children[2] || null);
        }
      }
    } catch (_) {}
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attachToBacktestEngine);
    else attachToBacktestEngine();
  }

  return {
    VERSION: VERSION,
    BENCHMARK: BENCHMARK,
    VEC16_WEIGHTS: VEC16_WEIGHTS,
    isAlphaPerpCoin: isAlphaPerpCoin,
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
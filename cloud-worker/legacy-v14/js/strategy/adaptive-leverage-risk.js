/**
 * ENCRYPTOS QUANT v5 — MOTOR UNIFICADO DE ALAVANCAGEM PERSONALIZADA, RISCO ANTI-VIOLINO & ESCUDO DINÂMICO G5
 * Arquivo Oficial: js/strategy/adaptive-leverage-risk.js (v1.0.0)
 * Global / Node:   window.EncryptosAdaptiveRisk | require('../js/strategy/adaptive-leverage-risk.js')
 * Padrão UMD / IIFE Zero-Build • 100% Safari iOS Safe • Compatível c/ Browser, Node.js 20 & VM Sandbox
 *
 * O que este módulo resolve e unifica em todo o ecossistema (Backtest, Bot 24/7, Chart IA, Desk e Terminal):
 *  1. ALAVANCAGEM PERSONALIZADA POR MOEDA, STOP E SITUAÇÃO (2x a 12x — Long & Short Anti-Trap):
 *     O tamanho real do Stop Estrutural + volatilidade ATR + tipo de ativo (Binance Alpha / Perp-Only vs
 *     Mid-Cap vs Mola R4/R5) definem a alavancagem exata para manter a perda máxima na margem controlada
 *     (~10% a 12% ROE por stop), acabando com stops de -28% a -35% ROE do antigo 10x fixo.
 *  2. STOP ANTI-VIOLINO + ANTI-PISCINA DE LIQUIDAÇÃO (SIMÉTRICO LONG & SHORT):
 *     Ancora o stop atrás da agulhada real (Spring/Sweep no Long ou UTAD/Failed Breakout no Short) com
 *     buffer de ATR e desvia de piscinas próximas de liquidação / paredes do Order Book, garantindo
 *     folga segura (>= 45%) antes do preço de liquidação isolada da corretora.
 *  3. UNIFICAÇÃO TOTAL DO GATILHO 0x0 (FIM DO BUG SPOT % vs. ROE %):
 *     Converte e entrega explicitamente beTriggerSpotPct (para surf-exit.js), beTriggerRoePct (para Bot/HUD),
 *     beTriggerPrice (lido pela máxima/mínima de 1m) e beLockStopPrice (+0,18% cobrindo 0,15% de custos),
 *     impedindo devolver lucros de +2,6% a +3,6% Spot pro stop (casos GMT, XPL e BTW).
 *  4. IMUNIDADE DINÂMICA AO VIVO CONTRA BTC RESET (CASO EDENUSDT — G5 EM TEMPO DE EXECUÇÃO):
 *     Avalia o desacoplamento real a cada ciclo (EXP_BTC MTF + OI 4h + LSR Squeeze + HL vs BTC). Moedas
 *     fortes desacopladas são promovidas automaticamente a G5 em tempo real (e Shorts ficam imunes à queda
 *     do BTC), nunca mais sofrendo a guilhotina cega de -1,5% no preço durante BTC Reset.
 *  5. QUARENTENA ESTRUTURAL ANTI-METRALHADORA:
 *     Limita a 1 Stop Loss real por estrutura na mesma direção, exigindo nova caixa R3–R5 fresca ou
 *     reversão completa de Trap para reentrar (liberando Second-Chance rápida apenas após saída no 0x0).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosAdaptiveRisk = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosAdaptiveRisk = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST_PCT = 0.15;   // 0,10% Taker ida/volta + 0,05% slippage
  var ROUNDTRIP_COST_FRAC = 0.0015;
  var BE_LOCK_OFFSET_PCT = 0.18;   // +0,18% cobre os 0,15% de custos + 0,03% líquido no 0x0
  var BE_LOCK_OFFSET_FRAC = 0.0018;

  var NO_SURF_SYMBOLS = {
    BTCUSDT: 1, ETHUSDT: 1, XAUTUSDT: 1, PAXGUSDT: 1, USDCUSDT: 1,
    FDUSDUSDT: 1, BUSDUSDT: 1, TUSDUSDT: 1, USDPUSDT: 1, DAIUSDT: 1,
    EURUSDT: 1, BTCDOMUSDT: 1, DEFIUSDT: 1, ALLUSDT: 1, BTCDOM: 1
  };

  var LEGACY_MAJOR_BASES = {
    BTC: 1, ETH: 1, BNB: 1, SOL: 1, XRP: 1, ADA: 1, DOGE: 1, TRX: 1, AVAX: 1, LINK: 1,
    DOT: 1, MATIC: 1, POL: 1, LTC: 1, BCH: 1, SHIB: 1, UNI: 1, ATOM: 1, XLM: 1, ETC: 1,
    FIL: 1, HBAR: 1, ICP: 1, APT: 1, ARB: 1, OP: 1, NEAR: 1, VET: 1, MKR: 1, AAVE: 1,
    GRT: 1, ALGO: 1, SAND: 1, MANA: 1, AXS: 1, EOS: 1, THETA: 1, XTZ: 1, EGLD: 1,
    CRV: 1, SNX: 1, COMP: 1, ZEC: 1, RUNE: 1, INJ: 1, SUI: 1, SEI: 1, TIA: 1, FET: 1,
    RENDER: 1, WLD: 1, PEPE: 1, BONK: 1, FLOKI: 1, WIF: 1, ORDI: 1, STX: 1, IMX: 1,
    GALA: 1, LDO: 1, DYDX: 1, PENDLE: 1, ENA: 1, JUP: 1, PYTH: 1, JTO: 1, STRK: 1, TON: 1
  };

  /* =========================================================================
   * 1. PERFIS DE ORÇAMENTO DE MARGEM E TETO POR CONTEXTO / ARMADILHA (TRAP)
   * ========================================================================= */
  var CONTEXT_PROFILES = {
    SHORT_TRAP_LONG: {
      id: 'SHORT_TRAP_LONG',
      label: '🧲 Short Trap ➔ LONG (Spring / Squeeze)',
      baseBudgetRoePct: 11.5,
      maxLeverageCap: 12,
      partial1RMult: 1.45,
      partial2RMult: 2.85,
      surfRMult: 5.40
    },
    LONG_TRAP_SHORT: {
      id: 'LONG_TRAP_SHORT',
      label: '🩸 Long Trap ➔ SHORT (UTAD / Flush)',
      baseBudgetRoePct: 11.0,
      maxLeverageCap: 10,
      partial1RMult: 1.40,
      partial2RMult: 2.70,
      surfRMult: 4.80
    },
    E1_WAVE_START: {
      id: 'E1_WAVE_START',
      label: '🚀 E1 · Começo da Onda (Saída Mola R3–R5)',
      baseBudgetRoePct: 12.0,
      maxLeverageCap: 12,
      partial1RMult: 1.50,
      partial2RMult: 2.90,
      surfRMult: 5.20
    },
    E2_PULLBACK: {
      id: 'E2_PULLBACK',
      label: '🔄 E2 · Pullback / Reload na Média',
      baseBudgetRoePct: 10.5,
      maxLeverageCap: 7,
      partial1RMult: 1.45,
      partial2RMult: 2.75,
      surfRMult: 4.60
    },
    E3_NEW_OPPORTUNITY: {
      id: 'E3_NEW_OPPORTUNITY',
      label: '🎯 E3 · Nova Oportunidade (2ª Onda)',
      baseBudgetRoePct: 10.0,
      maxLeverageCap: 5,
      partial1RMult: 1.40,
      partial2RMult: 2.80,
      surfRMult: 5.00
    },
    DEFAULT: {
      id: 'DEFAULT',
      label: '⚡ Estrutura Institucional Padrão',
      baseBudgetRoePct: 10.0,
      maxLeverageCap: 8,
      partial1RMult: 1.50,
      partial2RMult: 2.80,
      surfRMult: 4.50
    }
  };

  /* =========================================================================
   * 2. UTILITÁRIOS PUROS (SAFARI iOS & NODE.JS 20 VM SAFE)
   * ========================================================================= */
  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function cleanBaseToken(sym) {
    return String(sym || '')
      .replace(/(USDT|USDC|BUSD|FDUSD)$/, '')
      .replace(/^(1000000|100000|10000|1000|100)/, '');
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
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function roundPx(px) {
    var n = Number(px);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Number(n.toPrecision(8));
  }

  function calcCausalAtr14(candles, refPrice) {
    if (!Array.isArray(candles) || candles.length < 4) {
      return refPrice > 0 ? refPrice * 0.012 : 0;
    }
    // Usa até a penúltima vela (última fechada) se houver >= 5 velas para evitar ruído de abertura
    var lastIdx = candles.length >= 5 ? candles.length - 2 : candles.length - 1;
    var atr = Math.max(1e-12, num(candles[0].high, 0) - num(candles[0].low, 0));
    for (var i = 1; i <= lastIdx; i++) {
      var c = candles[i], pc = num(candles[i - 1].close, c.open);
      var tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
      atr = i < 14 ? ((atr * i + tr) / (i + 1)) : ((atr * 13 + tr) / 14);
    }
    return atr > 0 ? atr : (refPrice > 0 ? refPrice * 0.012 : 0);
  }

  function readEffectiveOiTrend(coinEas) {
    if (!coinEas || typeof coinEas !== 'object') return 0;
    var oi5 = coinEas['oi_trend:5m'] !== undefined && coinEas['oi_trend:5m'] !== null
      ? num(coinEas['oi_trend:5m'], null)
      : num(coinEas.oi_trend, null);
    if (oi5 !== null && oi5 !== 0) return oi5;
    var oi15 = coinEas['oi_trend:15m'] !== undefined ? num(coinEas['oi_trend:15m'], null) : null;
    if (oi15 !== null && oi15 !== 0) return oi15;
    return Number((num(coinEas['oi_trend:4h'], 0) * 0.22).toFixed(2));
  }

  /* =========================================================================
   * 3. DETECTOR DE CONTEXTO DE ARMADILHA (SHORT TRAP -> LONG / LONG TRAP -> SHORT)
   * ========================================================================= */
  function resolveTrapAndBucketContext(opts) {
    var o = opts || {};
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var explicitTrap = String(o.trapType || '').toUpperCase();
    var explicitBucket = String(o.setupBucket || o.bucket || '').toUpperCase();
    var c = o.coinEas || {};
    var f = o.feature || {};

    var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : (c.lsr != null ? c.lsr : f.lsrNow), 1.35);
    var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);
    var lsrTr4h = num(c['lsr_trend:4h'], 0);
    var oiEff = readEffectiveOiTrend(c);
    var oiTr4h = num(c['oi_trend:4h'], 0);

    if (side === 'SHORT') {
      var isLongTrap = Boolean(
        explicitTrap === 'LONG_TRAP' ||
        explicitBucket === 'LONG_TRAP_SHORT' ||
        f.wyckoffUtadBear ||
        f.boxSweepRejectDown ||
        (lsr5 >= 1.80 && (oiEff <= 0 || oiTr4h <= -5))
      );
      return isLongTrap ? CONTEXT_PROFILES.LONG_TRAP_SHORT : CONTEXT_PROFILES.DEFAULT;
    }

    var isShortTrap = Boolean(
      explicitTrap === 'SHORT_TRAP' ||
      explicitBucket === 'SHORT_TRAP_LONG' ||
      f.wyckoffSpringBull ||
      f.boxSweepReclaimUp ||
      ((lsr5 <= 1.05 || lsrTr5 <= -1.2 || lsrTr4h <= -25) && (oiEff >= 0.30 || oiTr4h >= 12))
    );

    if (isShortTrap && (!explicitBucket || explicitBucket === 'E1_WAVE_START' || explicitBucket === 'SHORT_TRAP_LONG')) {
      return CONTEXT_PROFILES.SHORT_TRAP_LONG;
    }
    if (CONTEXT_PROFILES[explicitBucket]) {
      return CONTEXT_PROFILES[explicitBucket];
    }
    return CONTEXT_PROFILES.DEFAULT;
  }

  /* =========================================================================
   * 4. CLASSIFICADOR DE TIER DE VOLATILIDADE, LIQUIDEZ & TETO POR ATIVO
   * ========================================================================= */
  function classifyAssetRiskTier(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    var base = cleanBaseToken(sym);
    var c = o.coinEas || {};
    var atrPct = num(o.atrPct, 1.15);
    var oiUsd = num(o.oiUsd != null ? o.oiUsd : (c['oi:5m'] != null ? c['oi:5m'] : c.oi), 0);
    var chg1d = Math.abs(num(c['price_change:1D'] != null ? c['price_change:1D'] : c.price_change_24h, 0));
    var hasNullSpotExp = (c['exp:5m'] === null || c['exp:5m'] === undefined) && (c['exp:1m'] === null || c['exp:1m'] === undefined) && Object.keys(c).length > 4;

    var isAlpha = Boolean(
      o.isBinanceAlpha ||
      o.isPerpOnly ||
      (!LEGACY_MAJOR_BASES[base] && ((oiUsd > 0 && oiUsd <= 22e6) || hasNullSpotExp))
    );

    var nearBookUsd = 0;
    if (o.liqSnap && o.liqSnap.ok) {
      nearBookUsd = num(o.liqSnap.askNearUsd, 0) + num(o.liqSnap.bidNearUsd, 0);
    }
    var isThinBook = Boolean(o.liqSnap && o.liqSnap.ok && nearBookUsd > 0 && nearBookUsd < 45000);

    var exMax = num(o.exchangeMaxLev, 0);
    var exchangeSafeCap = exMax > 0 ? Math.max(2, Math.floor(exMax * 0.50)) : 20;

    var r5 = num(c['range_level:5m'], 0);
    var r15 = num(c['range_level:15m'], 0);
    var r1h = num(c['range_level:1h'], 0);
    var r4h = num(c['range_level:4h'], 0);
    var maxRng = Math.max(r5, r15, r1h, r4h, num(o.maxRangeLvl, 0));

    if (NO_SURF_SYMBOLS[sym]) {
      return {
        tier: 'MAJOR_BENCHMARK',
        isAlpha: false,
        isThinBook: false,
        tierMaxLev: 5,
        exchangeSafeCap: exchangeSafeCap,
        minStopPct: 0.60,
        maxStopPct: 3.00,
        atrBufferMult: 0.20,
        mmrFrac: 0.005
      };
    }

    if (isAlpha || isThinBook || atrPct >= 1.85 || chg1d >= 18.0) {
      var tightAlphaBonus = (atrPct <= 1.35 && maxRng >= 4 && !isThinBook) ? 5 : 4;
      return {
        tier: 'ALPHA_VOLATILE',
        isAlpha: isAlpha,
        isThinBook: isThinBook,
        tierMaxLev: Math.min(tightAlphaBonus, exchangeSafeCap),
        exchangeSafeCap: exchangeSafeCap,
        minStopPct: 1.20,
        maxStopPct: 5.50,
        atrBufferMult: 0.30,
        mmrFrac: 0.015
      };
    }

    if (atrPct > 1.05 || chg1d >= 9.5) {
      return {
        tier: 'MIDCAP_MOMENTUM',
        isAlpha: false,
        isThinBook: false,
        tierMaxLev: Math.min(8, exchangeSafeCap),
        exchangeSafeCap: exchangeSafeCap,
        minStopPct: 0.85,
        maxStopPct: 4.20,
        atrBufferMult: 0.24,
        mmrFrac: 0.010
      };
    }

    return {
      tier: 'TIGHT_COIL_LIQUID',
      isAlpha: false,
      isThinBook: false,
      tierMaxLev: Math.min(12, exchangeSafeCap),
      exchangeSafeCap: exchangeSafeCap,
      minStopPct: 0.65,
      maxStopPct: 3.50,
      atrBufferMult: 0.20,
      mmrFrac: 0.006
    };
  }

  /* =========================================================================
   * 5. STOP ESTRUTURAL ANTI-VIOLINO + DESVIO DE PISCINAS DE LIQUIDAÇÃO
   * ========================================================================= */
  function computeAntiViolinStop(opts) {
    var o = opts || {};
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var entry = num(o.entryPrice, 0);
    if (entry <= 0) {
      return { feasible: false, stopPrice: 0, stopDistPct: 0, vetoReason: 'preco_entrada_invalido' };
    }

    var atrAbs = num(o.atr, 0);
    if (atrAbs <= 0 && Array.isArray(o.candles) && o.candles.length >= 4) {
      atrAbs = calcCausalAtr14(o.candles, entry);
    }
    if (atrAbs <= 0) {
      var hintPct = num(o.atrPct, 1.2);
      atrAbs = entry * (clamp(hintPct, 0.25, 8.0) / 100);
    }
    var atrPct = Number(((atrAbs / entry) * 100).toFixed(3));
    var tier = o.tierInfo || classifyAssetRiskTier({
      symbol: o.symbol, coinEas: o.coinEas, atrPct: atrPct,
      isBinanceAlpha: o.isBinanceAlpha, isPerpOnly: o.isPerpOnly,
      liqSnap: o.liqSnap, exchangeMaxLev: o.exchangeMaxLev
    });

    var candles = Array.isArray(o.candles) ? o.candles : [];
    var closedEnd = candles.length >= 3 ? candles.length - 1 : candles.length;
    var win6 = closedEnd >= 2 ? candles.slice(Math.max(0, closedEnd - 6), closedEnd) : candles;
    var f = o.feature || {};
    var rawStop = num(o.rawStopPrice, 0);
    var bufferAbs = atrAbs * tier.atrBufferMult;
    var anchorPx = 0;
    var poolAdjusted = false;

    if (side === 'LONG') {
      var shelfLow6 = win6.length ? Math.min.apply(null, win6.map(function (b) { return num(b.low, entry); })) : 0;
      var boxLow = num(f.decisionBoxLow, 0);
      var sweepLow = (f.wyckoffSpringBull || f.boxSweepReclaimUp) ? num(f.low, shelfLow6) : 0;

      if (rawStop > 0 && rawStop < entry * 0.998) {
        anchorPx = rawStop;
      } else if (sweepLow > 0 && sweepLow < entry) {
        anchorPx = sweepLow - bufferAbs;
      } else if (shelfLow6 > 0 && shelfLow6 < entry) {
        var structRefL = (boxLow > 0 && boxLow < entry && boxLow > shelfLow6 * 0.985) ? Math.min(shelfLow6, boxLow) : shelfLow6;
        anchorPx = structRefL - bufferAbs;
      } else {
        anchorPx = entry - Math.max(atrAbs * 1.35, entry * (tier.minStopPct / 100));
      }

      // Se houver piscina de liquidação de Longs ou parede BID logo abaixo do stop bruto, escora atrás dela!
      if (o.liqSnap && o.liqSnap.ok) {
        var poolBelowPx = num(
          (o.liqSnap.longLiqPoolBelow && o.liqSnap.longLiqPoolBelow.price) ||
          (o.liqSnap.nearestBidWall && o.liqSnap.nearestBidWall.price),
          0
        );
        if (poolBelowPx > 0 && poolBelowPx < entry && poolBelowPx <= anchorPx && (anchorPx - poolBelowPx) <= atrAbs * 0.60) {
          var behindPoolL = poolBelowPx * 0.9985;
          var candDistL = ((entry - behindPoolL) / entry) * 100;
          if (candDistL <= tier.maxStopPct) {
            anchorPx = behindPoolL;
            poolAdjusted = true;
          }
        }
      }
    } else {
      var shelfHigh6 = win6.length ? Math.max.apply(null, win6.map(function (b) { return num(b.high, entry); })) : 0;
      var boxHigh = num(f.decisionBoxHigh, 0);
      var utadHigh = (f.wyckoffUtadBear || f.boxSweepRejectDown) ? num(f.high, shelfHigh6) : 0;

      if (rawStop > entry * 1.002) {
        anchorPx = rawStop;
      } else if (utadHigh > entry) {
        anchorPx = utadHigh + bufferAbs;
      } else if (shelfHigh6 > entry) {
        var structRefS = (boxHigh > entry && boxHigh < shelfHigh6 * 1.015) ? Math.max(shelfHigh6, boxHigh) : shelfHigh6;
        anchorPx = structRefS + bufferAbs;
      } else {
        anchorPx = entry + Math.max(atrAbs * 1.35, entry * (tier.minStopPct / 100));
      }

      // Escora acima de piscina curta de liquidação de Shorts ou parede ASK próxima no Short
      if (o.liqSnap && o.liqSnap.ok) {
        var poolAbovePx = num(
          (o.liqSnap.shortLiqPoolAbove && o.liqSnap.shortLiqPoolAbove.price) ||
          (o.liqSnap.nearestAskWall && o.liqSnap.nearestAskWall.price),
          0
        );
        if (poolAbovePx > entry && poolAbovePx >= anchorPx && (poolAbovePx - anchorPx) <= atrAbs * 0.60) {
          var behindPoolS = poolAbovePx * 1.0015;
          var candDistS = ((behindPoolS - entry) / entry) * 100;
          if (candDistS <= tier.maxStopPct) {
            anchorPx = behindPoolS;
            poolAdjusted = true;
          }
        }
      }
    }

    var rawDistPct = (Math.abs(entry - anchorPx) / entry) * 100;
    if (rawDistPct > tier.maxStopPct * 1.28) {
      return {
        feasible: false,
        stopPrice: roundPx(anchorPx),
        stopDistPct: Number(rawDistPct.toFixed(2)),
        atrAbs: atrAbs,
        atrPct: atrPct,
        tier: tier.tier,
        poolAdjusted: poolAdjusted,
        vetoReason: 'stop_estrutural_esticado(' + rawDistPct.toFixed(2) + '%>' + tier.maxStopPct.toFixed(1) + '%)'
      };
    }

    var minAntiNoisePct = Math.max(tier.minStopPct, Math.min(2.40, atrPct * 0.78));
    var finalDistPct = Number(clamp(rawDistPct, minAntiNoisePct, tier.maxStopPct).toFixed(3));
    var finalStopPx = side === 'SHORT'
      ? roundPx(entry * (1 + finalDistPct / 100))
      : roundPx(entry * (1 - finalDistPct / 100));

    return {
      feasible: true,
      stopPrice: finalStopPx,
      stopDistPct: Number(finalDistPct.toFixed(2)),
      atrAbs: atrAbs,
      atrPct: atrPct,
      tier: tier.tier,
      poolAdjusted: poolAdjusted,
      vetoReason: null
    };
  }

  /* =========================================================================
   * 6. IMUNIDADE DINÂMICA AO VIVO CONTRA BTC RESET (CASO EDENUSDT / G5 LIVE)
   * ========================================================================= */
  function evaluateLiveBtcDecoupling(opts) {
    var o = opts || {};
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var c = o.coinEas || {};
    var btc = o.btcEas || {};
    var f = o.feature || {};

    var eb5 = c['exp_btc:5m'] != null ? num(c['exp_btc:5m'], 0) : num(f.expBtc, 0);
    var eb15 = c['exp_btc:15m'] != null ? num(c['exp_btc:15m'], eb5) : eb5;
    var eb1h = c['exp_btc:1h'] != null ? num(c['exp_btc:1h'], eb15) : eb15;
    var eb4h = c['exp_btc:4h'] != null ? num(c['exp_btc:4h'], eb1h) : eb1h;
    var oiEff = readEffectiveOiTrend(c);
    var oiTr4h = num(c['oi_trend:4h'], 0);
    var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : c.lsr, 1.35);
    var lsrTr4h = num(c['lsr_trend:4h'], 0);
    var heldHl = Boolean(o.heldHigherLow || f.heldHigherLowVsBtc);

    if (side === 'SHORT') {
      var btcE5 = num(btc['exp:5m'], 0);
      var btcOi5 = readEffectiveOiTrend(btc);
      var btcViolentPump = btcE5 >= 3.2 && btcOi5 >= 1.5;
      if (!btcViolentPump) {
        return {
          isDecoupled: true,
          immuneToBtcReset: true,
          effectiveSubBot: null,
          reason: 'short_a_favor_ou_neutro_no_btc',
          metrics: { eb5: eb5, eb1h: eb1h, oiEff: oiEff, oiTr4h: oiTr4h, lsr5: lsr5 }
        };
      }
      var shortStrongVsPump = eb5 <= -2.0 && (lsr5 >= 1.85 || oiEff < -0.5);
      return {
        isDecoupled: shortStrongVsPump,
        immuneToBtcReset: true,
        effectiveSubBot: null,
        reason: shortStrongVsPump ? 'short_desacoplado_contra_alta_btc' : 'btc_em_alta_forte_contra_short',
        metrics: { eb5: eb5, eb1h: eb1h, oiEff: oiEff, oiTr4h: oiTr4h, lsr5: lsr5 }
      };
    }

    // Provas institucionais ao vivo de que uma compra (LONG) está desgrudada do BTC (Imunidade G5!):
    var directMtfStrength = eb5 >= 1.8 && (eb15 >= 1.5 || eb1h >= 2.0) && oiEff >= -0.25;
    var macroShortSqueeze = (eb1h >= 4.0 || eb4h >= 12.0) && oiTr4h >= 18.0 && (lsr5 <= 1.15 || lsrTr4h <= -20.0);
    var structuralHigherLow = heldHl && (oiEff >= 0.20 || oiTr4h >= 8.0);

    var isDec = Boolean(directMtfStrength || macroShortSqueeze || structuralHigherLow);
    var why = directMtfStrength
      ? 'exp_btc_mtf_forte(' + eb5.toFixed(1) + '/' + eb1h.toFixed(1) + ')'
      : (macroShortSqueeze
        ? 'squeeze_macro_vendidos_presos(LSR_' + lsr5.toFixed(2) + '_OI4h_+' + oiTr4h.toFixed(0) + ')'
        : (structuralHigherLow ? 'fundo_ascendente_hl_vs_btc' : 'correlacionada_ao_btc'));

    return {
      isDecoupled: isDec,
      immuneToBtcReset: isDec,
      effectiveSubBot: isDec ? 'G5' : null,
      reason: why,
      metrics: { eb5: eb5, eb1h: eb1h, oiEff: oiEff, oiTr4h: oiTr4h, lsr5: lsr5 }
    };
  }

  /**
   * Decide se uma posição aberta deve ter o stop apertado durante BTC Reset ou se recebe promoção G5.
   */
  function evaluateBtcResetDefense(opts) {
    var o = opts || {};
    var pos = o.position || {};
    var btcRegime = o.btcRegime || {};
    var entry = num(pos.entry, 0);
    var curStop = num(pos.stop, 0);
    var curPx = num(o.currentPrice != null ? o.currentPrice : pos.lastPrice, entry);
    var side = String(pos.side || 'LONG').toUpperCase();

    if (!btcRegime.inAnyReset || entry <= 0) {
      return { shouldTighten: false, promoteToG5: false, newStopPrice: curStop, reason: 'btc_sem_reset' };
    }
    if (side === 'SHORT') {
      return { shouldTighten: false, promoteToG5: false, newStopPrice: curStop, reason: 'short_favorecido_pelo_reset' };
    }

    var dec = evaluateLiveBtcDecoupling({
      symbol: pos.symbol,
      side: 'LONG',
      coinEas: o.coinEas,
      btcEas: o.btcEas,
      heldHigherLow: o.heldHigherLow
    });

    if (dec.isDecoupled || pos.subBotId === 'G5' || pos.immuneToBtcReset) {
      return {
        shouldTighten: false,
        promoteToG5: true,
        newStopPrice: curStop,
        reason: 'imunidade_dinamica_G5:' + dec.reason
      };
    }

    var rawMovePct = ((curPx - entry) / entry) * 100;
    if (rawMovePct >= 0 || pos.beLocked || pos.resetTightened) {
      return { shouldTighten: false, promoteToG5: false, newStopPrice: curStop, reason: 'posicao_positiva_ou_ja_protegida' };
    }

    // Para moedas comuns realmente fracas e correlacionadas ao BTC: limita dano respeitando 1.15x ATR mínimo
    var lev = Math.max(1, num(pos.leverage, 5));
    var atrPct = clamp(num(o.atrPct != null ? o.atrPct : pos.atrPctAtEntry, 1.1), 0.5, 4.0);
    var budgetCapSpotPct = Math.max(12.0 / lev, atrPct * 1.10);
    var candidateStop = roundPx(entry * (1 - budgetCapSpotPct / 100));

    if (candidateStop > curStop && candidateStop < curPx * 0.996) {
      return {
        shouldTighten: true,
        promoteToG5: false,
        newStopPrice: candidateStop,
        reason: 'defesa_btc_reset_proporcional(-' + budgetCapSpotPct.toFixed(2) + '%_spot)'
      };
    }
    return { shouldTighten: false, promoteToG5: false, newStopPrice: curStop, reason: 'stop_original_ja_mais_proximo' };
  }

  /* =========================================================================
   * 7. UNIFICAÇÃO DO 0x0 (BREAK-EVEN) EM SPOT %, ROE % & CHECAGEM INTRABAR 1M
   * ========================================================================= */
  function normalizeBeInputToSpotPct(rawBeInput, leverage, atrPct, stopDistPct) {
    var lev = Math.max(1, num(leverage, 5));
    var atrP = clamp(num(atrPct, 1.0), 0.35, 5.0);
    var stP = clamp(num(stopDistPct, 1.5), 0.50, 6.0);
    var raw = num(rawBeInput, 0);

    // Piso anti-ruído por ATR (respira 1 vela) e teto <= 2,25% Spot (nunca devolve ondas como +2,6% a +3,6%!)
    var adaptiveSpotFloor = Math.max(0.85, Math.min(2.25, atrP * 0.92 + BE_LOCK_OFFSET_PCT, stP * 0.72 + ROUNDTRIP_COST_PCT));

    if (raw < 0) return -1; // Break-Even explicitamente desligado
    if (raw === 0) return Number(adaptiveSpotFloor.toFixed(3));

    // Auto-detecção inteligente da Inconsistência #1:
    // Valores > 4.5 quando alavancado (ex: beTriggerPct = 12 ou 20 a 10x) eram passados em % ROE!
    var interpretedSpot = (lev >= 3 && raw >= 4.5)
      ? ((raw / lev) + ROUNDTRIP_COST_PCT)
      : raw;

    return Number(clamp(Math.max(interpretedSpot, adaptiveSpotFloor * 0.85), 0.65, 2.45).toFixed(3));
  }

  function computeUnifiedBreakEvenAndPartials(opts) {
    var o = opts || {};
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var dir = side === 'LONG' ? 1 : -1;
    var entry = num(o.entryPrice, 0);
    var stopDistPct = clamp(num(o.stopDistPct, 1.5), 0.45, 6.5);
    var lev = Math.max(1, num(o.leverage, 5));
    var atrPct = clamp(num(o.atrPct, 1.0), 0.35, 5.0);
    var profile = o.profile || CONTEXT_PROFILES.DEFAULT;

    var beSpotPct = o.beSpotPct !== undefined
      ? clamp(num(o.beSpotPct, 1.2), 0.60, 3.0)
      : normalizeBeInputToSpotPct(o.beTriggerInput !== undefined ? o.beTriggerInput : o.beRoePct, lev, atrPct, stopDistPct);

    var beEnabled = beSpotPct > 0;
    var beRoePct = beEnabled ? Number((Math.max(0.2, beSpotPct - ROUNDTRIP_COST_PCT) * lev).toFixed(1)) : 0;
    var beTriggerPrice = beEnabled ? roundPx(entry * (1 + dir * (beSpotPct / 100))) : 0;
    var beLockStopPrice = roundPx(entry * (1 + dir * BE_LOCK_OFFSET_FRAC));

    // Parcial 1 (25%), Parcial 2 (25%) e Alvo Surf (50%) ancorados no risco líquido + Front-Run de Paredes / Piscinas
    var p1SpotPct = Math.max(beEnabled ? beSpotPct * 1.12 : 1.2, stopDistPct * profile.partial1RMult + ROUNDTRIP_COST_PCT);
    if (o.partialTriggerRoePct !== undefined && num(o.partialTriggerRoePct, 0) > 0) {
      var userP1Spot = (num(o.partialTriggerRoePct, 18) / lev) + ROUNDTRIP_COST_PCT;
      p1SpotPct = clamp(userP1Spot, Math.max(0.95, beSpotPct), stopDistPct * 2.4);
    }
    var p2SpotPct = Math.max(p1SpotPct * 1.75, stopDistPct * profile.partial2RMult + ROUNDTRIP_COST_PCT);
    var surfSpotPct = Math.max(p2SpotPct * 1.55, stopDistPct * profile.surfRMult + ROUNDTRIP_COST_PCT);

    var liq1Price = roundPx(entry * (1 + dir * (p1SpotPct / 100)));
    var liq2Price = roundPx(entry * (1 + dir * (p2SpotPct / 100)));
    var targetPrice = roundPx(entry * (1 + dir * (surfSpotPct / 100)));
    var frontRunApplied = false;

    if (o.liqSnap && o.liqSnap.ok && entry > 0) {
      var oppWalls = dir === 1 ? (o.liqSnap.topAskWalls || []) : (o.liqSnap.topBidWalls || []);
      for (var i = 0; i < oppWalls.length; i++) {
        var w = oppWalls[i];
        if (!w || !(w.price > 0)) continue;
        var wMovePct = Math.abs(((w.price - entry) / entry) * 100);
        if (wMovePct >= p1SpotPct * 0.82 && wMovePct <= p1SpotPct * 1.03) {
          liq1Price = roundPx(w.price * (1 - dir * 0.0015));
          frontRunApplied = true;
          break;
        }
      }
      var magPool = dir === 1 ? o.liqSnap.shortLiqPoolAbove : o.liqSnap.longLiqPoolBelow;
      if (magPool && magPool.price > 0) {
        var poolMovePct = Math.abs(((magPool.price - entry) / entry) * 100);
        if (poolMovePct >= p2SpotPct * 1.15 && poolMovePct <= surfSpotPct * 1.45) {
          targetPrice = roundPx(magPool.price * (1 - dir * 0.0012));
        }
      }
    }

    return {
      beEnabled: beEnabled,
      beTriggerSpotPct: Number(beSpotPct.toFixed(2)),
      beTriggerRoePct: beRoePct,
      beTriggerPrice: beTriggerPrice,
      beLockStopPrice: beLockStopPrice,
      partial1SpotPct: Number(p1SpotPct.toFixed(2)),
      partial1RoePct: Number(((p1SpotPct - ROUNDTRIP_COST_PCT) * lev).toFixed(1)),
      liq1Price: liq1Price,
      liq2Price: liq2Price,
      targetPrice: targetPrice,
      frontRunApplied: frontRunApplied
    };
  }

  /**
   * Avalia intrabar (usando High/Low de 1m quando disponível) se o preço já tocou Stop, 0x0 ou Parcial 1.
   */
  function checkIntrabarBreakEvenAndStop(opts) {
    var o = opts || {};
    var pos = o.position || {};
    var side = String(pos.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var entry = num(pos.entry, 0);
    var curPx = num(o.currentPrice, entry);
    if (entry <= 0 || curPx <= 0) return { hitStop: false, lockBeNow: false, takePartial1Now: false };

    var favExtreme = side === 'LONG'
      ? Math.max(curPx, num(o.bar1mHigh, curPx))
      : Math.min(curPx, num(o.bar1mLow, curPx) > 0 ? num(o.bar1mLow, curPx) : curPx);
    var advExtreme = side === 'LONG'
      ? Math.min(curPx, num(o.bar1mLow, curPx) > 0 ? num(o.bar1mLow, curPx) : curPx)
      : Math.max(curPx, num(o.bar1mHigh, curPx));

    var stopPx = num(pos.stop, 0);
    var hitStop = stopPx > 0 && (side === 'LONG' ? advExtreme <= stopPx : advExtreme >= stopPx);

    var lev = Math.max(1, num(pos.leverage, 5));
    var stDistPct = stopPx > 0 ? ((Math.abs(entry - stopPx) / entry) * 100) : 1.5;
    var beSpot = pos.beTriggerSpotPct > 0
      ? num(pos.beTriggerSpotPct, 1.2)
      : normalizeBeInputToSpotPct(pos.beTriggerRoePct != null ? pos.beTriggerRoePct : 10, lev, num(pos.atrPctAtEntry, 1.0), stDistPct);

    var beTriggerPx = num(pos.beTriggerPrice, 0) || (side === 'LONG' ? entry * (1 + beSpot / 100) : entry * (1 - beSpot / 100));
    var beLockPx = roundPx(side === 'LONG' ? entry * (1 + BE_LOCK_OFFSET_FRAC) : entry * (1 - BE_LOCK_OFFSET_FRAC));
    var liq1Px = num(pos.liq1, 0);

    var favMovePct = side === 'LONG' ? (((favExtreme - entry) / entry) * 100) : (((entry - favExtreme) / entry) * 100);
    var lockBeNow = !hitStop && !pos.beLocked && beSpot > 0 && (side === 'LONG' ? favExtreme >= beTriggerPx : favExtreme <= beTriggerPx);
    var takePartial1Now = !hitStop && !pos.partialTaken && liq1Px > 0 && (side === 'LONG' ? favExtreme >= liq1Px : favExtreme <= liq1Px);

    return {
      hitStop: hitStop,
      exitStopPrice: hitStop ? stopPx : null,
      lockBeNow: Boolean(lockBeNow || takePartial1Now),
      newBeStopPrice: beLockPx,
      takePartial1Now: takePartial1Now,
      favorableExtremePx: favExtreme,
      mfeSpotPct: Number(Math.max(num(pos.mfePct, 0), favMovePct).toFixed(2))
    };
  }

  /* =========================================================================
   * 8. QUARENTENA ESTRUTURAL ANTI-METRALHADORA (MÁX 1 STOP POR ESTRUTURA)
   * ========================================================================= */
  function evaluateStructuralReentryGate(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var nowSec = Math.floor(num(o.nowMs, Date.now()) / 1000);
    var lastRec = o.lastTradeBySym && o.lastTradeBySym[sym];
    if (!lastRec) return { allowed: true, mode: 'FRESH_COIN', reason: 'ok' };

    var elapsedMin = Math.max(0, (nowSec - num(lastRec.closedSec || lastRec.exitedAtSec, 0)) / 60);
    var wasRealLoss = num(lastRec.roePct, 0) <= -3.5 || /STOP LOSS/i.test(String(lastRec.reason || ''));
    var wasBeScratch = Boolean(lastRec.beLocked) && Math.abs(num(lastRec.roePct, 0)) < 3.5;

    // 1. Reversão de lado por Trap oposta (ex: stopou Long porque virou Long Trap -> permite virar a mão p/ Short!)
    if (lastRec.side && String(lastRec.side).toUpperCase() !== side && o.isConfirmedOppositeTrap) {
      return { allowed: true, mode: 'TRAP_FLIP_REVERSAL', reason: 'reversao_confirmada_de_trap' };
    }

    // 2. Saída anterior no 0x0 (Break-Even): permite Second-Chance rápida após 5 minutos se fluxo segue vivo
    if (wasBeScratch) {
      var minBeWait = num(o.beReentryCooldownMin, 5);
      if (elapsedMin < minBeWait) {
        return { allowed: false, mode: 'BE_COOLDOWN', reason: 'aguardando_respiro_pos_0x0(' + Math.ceil(minBeWait - elapsedMin) + 'm)' };
      }
      return { allowed: true, mode: 'SECOND_CHANCE_0X0', reason: 'reentrada_limpa_pos_0x0' };
    }

    // 3. Tomou 1 Stop Loss real na mesma direção: exige nova estrutura R3-R5 em 15m/1h e quarentena mínima de 75 min!
    if (wasRealLoss && String(lastRec.side || 'LONG').toUpperCase() === side) {
      var c = o.coinEas || {};
      var hasFreshHtfBox = Math.max(num(c['range_level:15m'], 0), num(c['range_level:1h'], 0), num(c['range_level:4h'], 0)) >= 3;
      var minLossQuarantineMin = hasFreshHtfBox ? 60 : 120;
      if (elapsedMin < minLossQuarantineMin) {
        return {
          allowed: false,
          mode: 'STRUCTURAL_QUARANTINE',
          reason: 'quarentena_pos_stop_mesma_onda(' + Math.ceil(minLossQuarantineMin - elapsedMin) + 'm_restantes)'
        };
      }
    }

    return { allowed: true, mode: 'COOLDOWN_CLEARED', reason: 'ok' };
  }

  /* =========================================================================
   * 9. ORQUESTRADOR MESTRE: PLANO COMPLETO COM ALAVANCAGEM PERSONALIZADA
   * ========================================================================= */
  function computePersonalizedTradePlan(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var entry = num(o.entryPrice, 0);

    var profile = resolveTrapAndBucketContext(o);
    var dec = evaluateLiveBtcDecoupling({
      symbol: sym, side: side, coinEas: o.coinEas, btcEas: o.btcEas,
      feature: o.feature, heldHigherLow: o.heldHigherLow
    });

    var prelimAtrAbs = num(o.atr, 0) || calcCausalAtr14(o.candles, entry);
    var prelimAtrPct = entry > 0 ? ((prelimAtrAbs / entry) * 100) : num(o.atrPct, 1.2);
    var tier = classifyAssetRiskTier({
      symbol: sym, coinEas: o.coinEas, atrPct: prelimAtrPct,
      isBinanceAlpha: o.isBinanceAlpha, isPerpOnly: o.isPerpOnly,
      liqSnap: o.liqSnap, exchangeMaxLev: o.exchangeMaxLev
    });

    var stopPlan = computeAntiViolinStop({
      symbol: sym, side: side, entryPrice: entry, rawStopPrice: o.rawStopPrice,
      atr: prelimAtrAbs, atrPct: prelimAtrPct, candles: o.candles,
      feature: o.feature, coinEas: o.coinEas, liqSnap: o.liqSnap, tierInfo: tier
    });

    if (!stopPlan.feasible) {
      return {
        ok: false,
        feasible: false,
        symbol: sym,
        side: side,
        vetoReason: stopPlan.vetoReason,
        tier: tier.tier,
        profileId: profile.id
      };
    }

    var stopDistPct = stopPlan.stopDistPct;
    var unitLossWithCostPct = stopDistPct + ROUNDTRIP_COST_PCT;

    // Ajuste do orçamento de margem e teto conforme convicção + regime macro do BTC
    var btcReg = o.btcRegime || {};
    var btcEas = o.btcEas || {};
    var btcLsr5 = num(btcEas['lsr:5m'], 1.4);
    var btcOi4h = num(btcEas['oi_trend:4h'], 0);
    var btcExp5 = num(btcEas['exp:5m'], 0);

    var macroCapMult = 1.0;
    var budgetMult = 1.0;

    if (side === 'LONG' && !dec.isDecoupled) {
      if (btcReg.inAnyReset || (btcLsr5 >= 2.05 && btcOi4h <= -5.0)) {
        macroCapMult = 0.50;
        budgetMult = 0.78;
      }
    } else if (side === 'SHORT' && !dec.isDecoupled) {
      if (btcExp5 >= 2.5 && readEffectiveOiTrend(btcEas) >= 1.0) {
        macroCapMult = 0.50;
        budgetMult = 0.78;
      }
    }

    var score = num(o.score, 72);
    var mlProb = o.mlProb !== undefined && o.mlProb !== null ? num(o.mlProb, 55) : null;
    if (score >= 82 && (mlProb === null || mlProb >= 56)) budgetMult *= 1.10;
    else if (score < 68 || (mlProb !== null && mlProb < 45)) budgetMult *= 0.86;

    var baseBudget = num(o.userBudgetRoePct, 0) > 0 ? num(o.userBudgetRoePct, 11) : profile.baseBudgetRoePct;
    var effectiveBudgetRoePct = Number(clamp(baseBudget * budgetMult, 6.5, 16.0).toFixed(2));

    var userMaxLev = num(o.userMaxLev, 0) > 0 ? num(o.userMaxLev, 12) : 20;
    var hardLevCap = Math.min(profile.maxLeverageCap, tier.tierMaxLev, userMaxLev, tier.exchangeSafeCap);
    var macroAdjustedCap = userMaxLev === 1 ? 1 : Math.max(2, Math.round(hardLevCap * macroCapMult));

    // Distância mínima segura para a liquidação isolada ficar >= 45% além do Stop Estrutural
    var minSafeLiqDistPct = stopDistPct * 1.45 + 0.75 + (tier.mmrFrac * 100);
    var maxSafeLiqLev = Math.max(1, Math.floor(100 / Math.max(2.0, minSafeLiqDistPct)));

    var rawLev = Math.floor(effectiveBudgetRoePct / Math.max(0.35, unitLossWithCostPct));
    var minAllowedLev = userMaxLev === 1 ? 1 : 2;
    var finalLeverage = clamp(rawLev, minAllowedLev, Math.min(macroAdjustedCap, maxSafeLiqLev));

    var approxLiqDistPct = Number(Math.max(1.0, (100 / finalLeverage) - (tier.mmrFrac * 100) - ROUNDTRIP_COST_PCT).toFixed(2));
    var approxLiqPrice = side === 'SHORT'
      ? roundPx(entry * (1 + approxLiqDistPct / 100))
      : roundPx(entry * (1 - approxLiqDistPct / 100));

    var expectedStopRoePct = -Number((unitLossWithCostPct * finalLeverage).toFixed(2));

    var beAndTargets = computeUnifiedBreakEvenAndPartials({
      side: side,
      entryPrice: entry,
      stopDistPct: stopDistPct,
      leverage: finalLeverage,
      atrPct: stopPlan.atrPct,
      profile: profile,
      beTriggerInput: o.beTriggerInput,
      beSpotPct: o.beSpotPct,
      partialTriggerRoePct: o.partialTriggerRoePct,
      liqSnap: o.liqSnap
    });

    // Dimensionamento determinístico em USD (suporta Risco % da Banca OU Margem Isolada)
    var capitalUsd = Math.max(50, num(o.capitalUsd, 1000));
    var riskPct = clamp(num(o.riskPerTradePct, 0.5), 0.1, 5.0);
    var sizingMode = String(o.sizingMode || 'RISK_PCT').toUpperCase();
    var unitRiskAbs = Math.abs(entry - stopPlan.stopPrice) + entry * ROUNDTRIP_COST_FRAC;

    var qty = 0, notionalUsd = 0, marginUsd = 0, maxLossUsd = 0;
    if (sizingMode === 'FIXED_MARGIN' && num(o.marginUsd, 0) > 0) {
      marginUsd = Math.min(capitalUsd * 0.5, Math.max(5, num(o.marginUsd, 50)));
      notionalUsd = marginUsd * finalLeverage;
      qty = notionalUsd / entry;
      maxLossUsd = qty * unitRiskAbs;
    } else {
      var targetRiskUsd = capitalUsd * (riskPct / 100);
      var rawQty = unitRiskAbs > 0 ? (targetRiskUsd / unitRiskAbs) : 0;
      var maxNotionalCap = capitalUsd * Math.min(finalLeverage, 4.0);
      qty = Math.min(rawQty, maxNotionalCap / entry);
      notionalUsd = qty * entry;
      marginUsd = notionalUsd / finalLeverage;
      maxLossUsd = qty * unitRiskAbs;
    }

    var qtyFmt = entry >= 100 ? Number(qty.toFixed(3)) : (entry >= 1 ? Number(qty.toFixed(2)) : Math.round(qty));
    var surfNetSpotPct = (Math.abs(beAndTargets.targetPrice - entry) / entry) * 100 - ROUNDTRIP_COST_PCT;
    var netRR = Number((Math.max(0, surfNetSpotPct) / Math.max(0.2, unitLossWithCostPct)).toFixed(2));

    return {
      ok: true,
      feasible: true,
      symbol: sym,
      side: side,
      tf: String(o.tf || '15m').toLowerCase(),
      profileId: profile.id,
      profileLabel: profile.label,
      tier: tier.tier,
      isBinanceAlpha: tier.isAlpha,
      effectiveSubBot: dec.effectiveSubBot || o.subBotId || null,
      immuneToBtcReset: dec.immuneToBtcReset,
      decouplingReason: dec.reason,
      entry: roundPx(entry),
      stop: stopPlan.stopPrice,
      stopDistPct: stopDistPct,
      poolAdjustedStop: stopPlan.poolAdjusted,
      atrAbs: stopPlan.atrAbs,
      atrPct: stopPlan.atrPct,
      leverage: finalLeverage,
      leverageReason: finalLeverage + 'x (' + tier.tier + ' · Stop -' + stopDistPct.toFixed(2) + '% ➔ ' + expectedStopRoePct.toFixed(1) + '% ROE · Liq a ' + approxLiqDistPct.toFixed(1) + '%)',
      expectedStopRoePct: expectedStopRoePct,
      approxLiqPrice: approxLiqPrice,
      approxLiqDistPct: approxLiqDistPct,
      beEnabled: beAndTargets.beEnabled,
      beTriggerSpotPct: beAndTargets.beTriggerSpotPct,
      beTriggerRoePct: beAndTargets.beTriggerRoePct,
      beTriggerPrice: beAndTargets.beTriggerPrice,
      beLockStopPrice: beAndTargets.beLockStopPrice,
      liq1: beAndTargets.liq1Price,
      liq2: beAndTargets.liq2Price,
      target: beAndTargets.targetPrice,
      partial1RoePct: beAndTargets.partial1RoePct,
      frontRunApplied: beAndTargets.frontRunApplied,
      netRR: netRR,
      sizing: {
        qty: qtyFmt,
        notionalUsd: Number(notionalUsd.toFixed(2)),
        marginUsd: Number(marginUsd.toFixed(2)),
        maxLossUsd: Number(maxLossUsd.toFixed(2))
      },
      // Objeto normalizado 100% compatível com js/strategy/surf-exit.js (sempre em % Spot!)
      surfExitConfig: {
        leverage: finalLeverage,
        stopMode: 'STRUCTURAL',
        beTriggerPct: beAndTargets.beTriggerSpotPct,
        totalCostPct: ROUNDTRIP_COST_PCT
      }
    };
  }

  /* =========================================================================
   * 10. ACOPLAMENTO ADITIVO NÃO-DESTRUTIVO EM window.EncryptosBacktestEngine
   * ========================================================================= */
  function hookIntoEngine(engTarget) {
    var eng = engTarget || (root && root.EncryptosBacktestEngine);
    if (!eng || eng.__adaptiveRiskHooked) return Boolean(eng && eng.__adaptiveRiskHooked);
    eng.__adaptiveRiskHooked = true;
    eng.computePersonalizedTradePlan = computePersonalizedTradePlan;
    eng.normalizeBeInputToSpotPct = normalizeBeInputToSpotPct;
    eng.evaluateLiveBtcDecoupling = evaluateLiveBtcDecoupling;
    eng.evaluateBtcResetDefense = evaluateBtcResetDefense;
    return true;
  }

  if (root && root.EncryptosBacktestEngine) {
    try { hookIntoEngine(root.EncryptosBacktestEngine); } catch (_) {}
  } else if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', function () {
      try { hookIntoEngine(root && root.EncryptosBacktestEngine); } catch (_) {}
    });
  }

  return {
    VERSION: VERSION,
    ROUNDTRIP_COST_PCT: ROUNDTRIP_COST_PCT,
    ROUNDTRIP_COST_FRAC: ROUNDTRIP_COST_FRAC,
    BE_LOCK_OFFSET_PCT: BE_LOCK_OFFSET_PCT,
    CONTEXT_PROFILES: CONTEXT_PROFILES,
    NO_SURF_SYMBOLS: NO_SURF_SYMBOLS,
    normSym: normSym,
    resolveTrapAndBucketContext: resolveTrapAndBucketContext,
    classifyAssetRiskTier: classifyAssetRiskTier,
    computeAntiViolinStop: computeAntiViolinStop,
    evaluateLiveBtcDecoupling: evaluateLiveBtcDecoupling,
    evaluateBtcResetDefense: evaluateBtcResetDefense,
    normalizeBeInputToSpotPct: normalizeBeInputToSpotPct,
    computeUnifiedBreakEvenAndPartials: computeUnifiedBreakEvenAndPartials,
    checkIntrabarBreakEvenAndStop: checkIntrabarBreakEvenAndStop,
    evaluateStructuralReentryGate: evaluateStructuralReentryGate,
    computePersonalizedTradePlan: computePersonalizedTradePlan,
    hookIntoEngine: hookIntoEngine
  };
});

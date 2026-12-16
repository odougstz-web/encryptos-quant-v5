/**
 * ENCRYPTOS QUANT v5 — MOTOR FRACTAL MTF + ROTEADOR FORENSE 16D + BÚSSOLA DE LIQUIDEZ
 * Arquivo: js/fractal-mtf-engine.js
 * Global:  window.EncryptosFractalEngine (v1.0.0)
 *
 * Arquitetura Determinística de 4 Camadas + Roteador Forense (Zero Build / Vanilla JS / Safari iOS):
 *  - Camada 0 (ROUTING_MOLD):     Triagem Top 10 -> Top 3 + Similaridade Ponderada vec16 (3 Moldes Canônicos)
 *  - Camada 1 (MACRO_CAUSE_ARMED): Causa & Permissão em 4h/1h (+1D/BTC), Caixa R3-R5 e Veto de Meio de Caixa
 *  - Camada 2 (ENTRY_TRIGGERED):   Gatilho Sniper 1m/5m + Timeline + OI Novo + TPS/CVD + Regra Anti-Trap LSR/Funding
 *  - Camada 3 (SURFING_15M_1H):    Manutenção 15m/1h (proíbe ruído 1m/5m), Parcial 25% no 0x0 pós-0,15% e Escada BOS 15m
 *  - Camada 4 (KILLZONE_EXIT):     Reativa saída rápida 5m/1m ao varrer piscina de liquidez ou virar Vácuo (2 de 4 sinais)
 *
 * Inclui o "Viajante Fractal de Timeframes" (AUTO_TRAVEL, CANONICAL_WYCKOFF, FAST_HFT_SCALP, SWING_MEGA_RUNNER, CUSTOM_MATRIX)
 * permitindo viajar livremente entre 1m, 5m, 15m, 1h e 4h em testes tanto no chart.html quanto no backtest.html e index.html.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosFractalEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  var VERSION = '1.0.0';
  var STORAGE_CFG_KEY = 'eq5_fractal_mtf_cfg_v1';
  var STORAGE_MOLDS_KEY = 'eq5_fractal_learned_molds_v1';
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';
  var ROUNDTRIP_COST = 0.0015; // 0,10% taxas Taker ida/volta + 0,05% slippage

  /* =========================================================================
   * 1. CONSTANTES DE ESTADOS, MOLDES CANÔNICOS, PESOS vec16 E PERFIS DE VIAGEM
   * ========================================================================= */
  var STATES = Object.freeze({
    IDLE: 'IDLE',
    ROUTING_MOLD: 'ROUTING_MOLD',
    MACRO_CAUSE_ARMED: 'MACRO_CAUSE_ARMED',
    ENTRY_TRIGGERED: 'ENTRY_TRIGGERED',
    SURFING_15M_1H: 'SURFING_15M_1H',
    KILLZONE_EXIT: 'KILLZONE_EXIT'
  });

  var MOLDS = Object.freeze({
    MOLDE_A_SPRING_SWEEP: {
      id: 'MOLDE_A_SPRING_SWEEP',
      shortName: 'Molde A • Spring/Sweep',
      label: 'Molde A: Captura de Liquidez (Spring / UTAD Reclaim)',
      badge: '🌱 MOLDE A'
    },
    MOLDE_B_IGNICAO_CAIXA: {
      id: 'MOLDE_B_IGNICAO_CAIXA',
      shortName: 'Molde B • Ignição Caixa',
      label: 'Molde B: Ignição Limpa da Região de Decisão R3-R5',
      badge: '🚀 MOLDE B'
    },
    MOLDE_C_RELOAD_LPS: {
      id: 'MOLDE_C_RELOAD_LPS',
      shortName: 'Molde C • Reload LPS',
      label: 'Molde C: Reload Estrutural 15m/1h + Combustível LSR',
      badge: '🔄 MOLDE C'
    }
  });

  // Pesos canônicos dos 16 índices vec16 (peso 2.0 nos 5 pilares causais principais)
  var VEC16_WEIGHTS = Object.freeze([
    2.0, // 0: OI_Fluxo
    1.3, // 1: LSR_Squeeze
    2.0, // 2: Compressao_R3_R5
    2.0, // 3: Salto_TPS_HFT
    1.4, // 4: CVD_Agressor_4v
    2.0, // 5: Forca_vs_BTC
    1.5, // 6: Sweep_Reload_LPS
    1.5, // 7: Saida_Caixa_SOS
    1.4, // 8: Fechamento_AntiTrap
    1.2, // 9: Proximidade_Base_ATR
    1.2, // 10: Aceleracao_EXP_USD
    1.1, // 11: RSI_Saudavel
    1.4, // 12: Regime_BTC_Seguro
    2.0, // 13: Ima_vs_Vacuo_Liquidez
    1.1, // 14: Expansao_Volume
    1.0  // 15: Alinhamento_EMAs
  ]);

  var VEC16_NAMES = Object.freeze([
    'OI_Fluxo',
    'LSR_Squeeze',
    'Compressao_R3_R5',
    'Salto_TPS_HFT',
    'CVD_Agressor_4v',
    'Forca_vs_BTC',
    'Sweep_Reload_LPS',
    'Saida_Caixa_SOS',
    'Fechamento_AntiTrap',
    'Proximidade_Base_ATR',
    'Aceleracao_EXP_USD',
    'RSI_Saudavel',
    'Regime_BTC_Seguro',
    'Ima_vs_Vacuo_Liquidez',
    'Expansao_Volume',
    'Alinhamento_EMAs'
  ]);

  // Arquétipos base 16D normalizados [-1, +1] para cold-start antes/além da mineração histórica
  var ARCHETYPE_MOLDS_16D = Object.freeze([
    {
      moldId: 'MOLDE_A_SPRING_SWEEP',
      side: 'LONG',
      isTrap: false,
      vec: [0.65, 0.70, 0.80, 0.75, 0.60, 0.55, 0.95, 0.25, 0.75, 0.90, 0.35, 0.65, 0.65, 0.85, 0.70, 0.20]
    },
    {
      moldId: 'MOLDE_B_IGNICAO_CAIXA',
      side: 'LONG',
      isTrap: false,
      vec: [0.85, 0.35, 0.92, 0.90, 0.80, 0.85, 0.25, 0.95, 0.85, 0.65, 0.80, 0.70, 0.75, 0.85, 0.85, 0.75]
    },
    {
      moldId: 'MOLDE_C_RELOAD_LPS',
      side: 'LONG',
      isTrap: false,
      vec: [0.70, 0.88, 0.55, 0.60, 0.65, 0.80, 0.85, 0.50, 0.75, 0.75, 0.65, 0.75, 0.80, 0.80, 0.55, 0.85]
    },
    {
      moldId: 'MOLDE_A_SPRING_SWEEP',
      side: 'SHORT',
      isTrap: false,
      vec: [0.55, -0.75, 0.80, 0.75, -0.65, -0.60, -0.92, -0.25, -0.75, -0.85, -0.40, -0.60, -0.60, -0.85, 0.70, -0.25]
    },
    {
      moldId: 'MOLDE_B_IGNICAO_CAIXA',
      side: 'SHORT',
      isTrap: false,
      vec: [0.75, -0.55, 0.90, 0.88, -0.80, -0.85, -0.25, -0.92, -0.80, -0.65, -0.80, -0.65, -0.70, -0.85, 0.85, -0.75]
    },
    {
      moldId: 'MOLDE_C_RELOAD_LPS',
      side: 'SHORT',
      isTrap: false,
      vec: [0.60, -0.82, 0.55, 0.60, -0.65, -0.80, -0.85, -0.50, -0.70, -0.72, -0.65, -0.70, -0.75, -0.80, 0.55, -0.85]
    },
    {
      moldId: 'TRAP_LONG_TOPO_EXAUSTO',
      side: 'LONG',
      isTrap: true,
      vec: [-0.55, -0.80, -0.35, 0.70, -0.25, 0.15, -0.40, -0.30, -0.85, -0.85, 0.45, -0.90, -0.75, -0.85, 0.75, 0.60]
    },
    {
      moldId: 'TRAP_SHORT_FUNDO_ABSORVIDO',
      side: 'SHORT',
      isTrap: true,
      vec: [-0.45, 0.85, -0.30, 0.75, 0.35, 0.25, 0.50, 0.20, 0.70, 0.80, -0.40, 0.85, 0.60, 0.85, 0.75, -0.55]
    }
  ]);

  // Perfis do Viajante Fractal de Timeframes
  var TRAVEL_PROFILES = Object.freeze({
    AUTO_TRAVEL: {
      id: 'AUTO_TRAVEL',
      label: 'Auto-Escala ao Viajar de TF (Inteligente)',
      desc: 'Adapta automaticamente as 4 camadas conforme o TF aberto no gráfico ou backtest.'
    },
    CANONICAL_WYCKOFF: {
      id: 'CANONICAL_WYCKOFF',
      label: 'Canônico Wyckoff (4h/1h ➔ 1m/5m ➔ 15m/1h ➔ 5m/1m)',
      desc: 'Mantém a hierarquia institucional fixa mesmo ao viajar entre TFs para inspeção.'
    },
    FAST_HFT_SCALP: {
      id: 'FAST_HFT_SCALP',
      label: 'Scalp HFT Rápido (1h/15m ➔ 1m ➔ 5m/15m ➔ 1m)',
      desc: 'Ciclo intradiário curto com entrada 1m, surf 5m/15m e saída rápida 1m na liquidez.'
    },
    SWING_MEGA_RUNNER: {
      id: 'SWING_MEGA_RUNNER',
      label: 'Swing Mega-Onda +40% (1D/4h ➔ 15m/5m ➔ 1h/4h ➔ 15m/5m)',
      desc: 'Acumulação macro 4h/1D com surf longo em 1h/4h para capturar ondas de +40% a +100%.'
    },
    CUSTOM_MATRIX: {
      id: 'CUSTOM_MATRIX',
      label: 'Matriz Manual Livre (Escolher cada camada)',
      desc: 'Controle manual completo sobre Causa, Entrada, Manutenção/Surf e Saída na Liquidez.'
    }
  });

  var TF_MINUTES = Object.freeze({
    '1m': 1,
    '3m': 3,
    '5m': 5,
    '15m': 15,
    '30m': 30,
    '1h': 60,
    '2h': 120,
    '4h': 240,
    '1d': 1440,
    '1D': 1440
  });

  var DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    promoteAsBestWhenViable: true,
    allowShorts: true,
    travelMode: 'AUTO_TRAVEL',
    customLayers: {
      causeTfPrimary: '1h',
      causeTfSecondary: '4h',
      entryTf: '5m',
      surfTfPrimary: '15m',
      surfTfSecondary: '1h',
      exitTf: '5m'
    },
    minSimilarity: 0.62,
    partialAtBePct: 0.25,       // 25% parcial no 0x0 real
    beTriggerR: 1.15,           // trava 0x0 pós-custos ao atingir Liq 1 ou +1.15R (ou beTriggerPct do motor)
    liqMagnetHoldRatio: 1.10,   // mantém surf enquanto F_liq >= 1.10
    liqVacuumExitRatio: 0.75,   // ativa KILLZONE_EXIT quando F_liq < 0.75 (vácuo acima)
    exitSignalsRequired: 2,     // exige 2 de 4 sinais de exaustão na KILLZONE_EXIT
    minNetCorridorR: 1.25,      // corredor livre mínimo líquido pós-0,15%
    deadBoxLowPct: 0.35,        // zona morta central inferior (35%)
    deadBoxHighPct: 0.65,       // zona morta central superior (65%)
    stairAtrBuffer: 0.15        // folga abaixo do Reload LPS 15m em múltiplos de ATR(15m)
  });

  /* =========================================================================
   * 2. ESTADO INTERNO E CACHE MULTI-TIMEFRAME (ZERO OVERHEAD)
   * ========================================================================= */
  var STATE = {
    cfg: loadConfig(),
    htfKlinesCache: {},      // { SYMBOL: { '15m': { ts, candles }, '1h': ..., '4h': ..., '1d': ... } }
    eassetsCoins: {},        // último snapshot standardized_latest.coins
    timelineMap: {},         // { SYMBOL: [rows...] }
    liquidityMap: {},        // { SYMBOL: pack }
    learnedMolds: loadLearnedMolds(),
    lastLiveReport: null,
    lastTravelComparison: null,
    hookedEngine: false,
    uiMounted: false
  };

  /* =========================================================================
   * 3. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE STORAGE & MATEMÁTICA CAUSAL)
   * ========================================================================= */
  function safeGetStorage(key, fallback) {
    try {
      if (typeof localStorage === 'undefined') return fallback;
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function safeSetStorage(key, val) {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  function loadConfig() {
    var saved = safeGetStorage(STORAGE_CFG_KEY, null);
    var merged = {};
    var k;
    for (k in DEFAULT_CONFIG) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, k)) {
        merged[k] = DEFAULT_CONFIG[k];
      }
    }
    if (saved && typeof saved === 'object') {
      for (k in saved) {
        if (Object.prototype.hasOwnProperty.call(saved, k) && k !== 'customLayers') {
          merged[k] = saved[k];
        }
      }
      if (saved.customLayers && typeof saved.customLayers === 'object') {
        merged.customLayers = {
          causeTfPrimary: saved.customLayers.causeTfPrimary || DEFAULT_CONFIG.customLayers.causeTfPrimary,
          causeTfSecondary: saved.customLayers.causeTfSecondary || DEFAULT_CONFIG.customLayers.causeTfSecondary,
          entryTf: saved.customLayers.entryTf || DEFAULT_CONFIG.customLayers.entryTf,
          surfTfPrimary: saved.customLayers.surfTfPrimary || DEFAULT_CONFIG.customLayers.surfTfPrimary,
          surfTfSecondary: saved.customLayers.surfTfSecondary || DEFAULT_CONFIG.customLayers.surfTfSecondary,
          exitTf: saved.customLayers.exitTf || DEFAULT_CONFIG.customLayers.exitTf
        };
      } else {
        merged.customLayers = {
          causeTfPrimary: DEFAULT_CONFIG.customLayers.causeTfPrimary,
          causeTfSecondary: DEFAULT_CONFIG.customLayers.causeTfSecondary,
          entryTf: DEFAULT_CONFIG.customLayers.entryTf,
          surfTfPrimary: DEFAULT_CONFIG.customLayers.surfTfPrimary,
          surfTfSecondary: DEFAULT_CONFIG.customLayers.surfTfSecondary,
          exitTf: DEFAULT_CONFIG.customLayers.exitTf
        };
      }
    }
    return merged;
  }

  function saveConfig(patch) {
    if (patch && typeof patch === 'object') {
      for (var k in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, k)) {
          if (k === 'customLayers' && patch.customLayers && typeof patch.customLayers === 'object') {
            for (var lk in patch.customLayers) {
              if (Object.prototype.hasOwnProperty.call(patch.customLayers, lk)) {
                STATE.cfg.customLayers[lk] = patch.customLayers[lk];
              }
            }
          } else {
            STATE.cfg[k] = patch[k];
          }
        }
      }
    }
    safeSetStorage(STORAGE_CFG_KEY, STATE.cfg);
    dispatchCustom('eq5:fractal-config-changed', { config: STATE.cfg });
    return STATE.cfg;
  }

  function loadLearnedMolds() {
    var arr = safeGetStorage(STORAGE_MOLDS_KEY, []);
    return Array.isArray(arr) ? arr.slice(-400) : [];
  }

  function saveLearnedMolds() {
    if (STATE.learnedMolds.length > 400) {
      STATE.learnedMolds = STATE.learnedMolds.slice(-400);
    }
    safeSetStorage(STORAGE_MOLDS_KEY, STATE.learnedMolds);
  }

  function dispatchCustom(name, detail) {
    try {
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent(name, { detail: detail }));
      }
    } catch (_) {}
  }

  function normalizeSymbol(raw) {
    if (!raw || typeof raw !== 'string') return '';
    var s = raw.toUpperCase().trim()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|USD|BUSD|FDUSD)$/.test(s)) {
      s += 'USDT';
    }
    return s;
  }

  function normalizeTf(tf) {
    if (!tf) return '5m';
    var s = String(tf).trim();
    if (s === '1D' || s === '1d' || s === 'D') return '1D';
    if (s === '4H' || s === '4h') return '4h';
    if (s === '1H' || s === '1h' || s === '60m') return '1h';
    if (s === '30M' || s === '30m') return '30m';
    if (s === '15M' || s === '15m') return '15m';
    if (s === '5M' || s === '5m') return '5m';
    if (s === '1M' || s === '1m') return '1m';
    return '5m';
  }

  function tfToMinutes(tf) {
    var clean = normalizeTf(tf);
    return TF_MINUTES[clean] || 5;
  }

  function clamp(v, minV, maxV) {
    if (!Number.isFinite(v)) return minV;
    return v < minV ? minV : (v > maxV ? maxV : v);
  }

  function num(v, fallback) {
    if (Array.isArray(v)) {
      for (var i = v.length - 1; i >= 0; i--) {
        var x = parseFloat(v[i]);
        if (Number.isFinite(x)) return x;
      }
      return fallback;
    }
    var n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function fmtPrice(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    if (p >= 10000) return p.toFixed(1);
    if (p >= 100) return p.toFixed(2);
    if (p >= 1) return p.toFixed(4);
    if (p >= 0.01) return p.toFixed(5);
    return p.toFixed(6);
  }

  function candleTsMs(c) {
    if (!c) return 0;
    var raw = c.openTime || c.time || c.ts || c.t || 0;
    if (typeof raw === 'string') {
      var parsed = Date.parse(raw);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return raw > 0 && raw < 1e11 ? raw * 1000 : raw;
  }

  function candleCloseTsMs(c, tfMin) {
    if (!c) return 0;
    if (c.closeTime && c.closeTime > 1e11) return c.closeTime;
    var openMs = candleTsMs(c);
    return openMs + (tfMin * 60000);
  }

  /* =========================================================================
   * 4. RESOLUÇÃO DO VIAJANTE FRACTAL DE TIMEFRAMES (MATRIZ 4 CAMADAS)
   * ========================================================================= */
  function resolveFractalLayers(baseTfInput, customCfg) {
    var cfg = customCfg || STATE.cfg;
    var baseTf = normalizeTf(baseTfInput || '5m');
    var mode = cfg.travelMode || 'AUTO_TRAVEL';

    if (mode === 'CUSTOM_MATRIX' && cfg.customLayers) {
      return {
        mode: mode,
        baseTf: baseTf,
        causePrimary: normalizeTf(cfg.customLayers.causeTfPrimary || '1h'),
        causeSecondary: normalizeTf(cfg.customLayers.causeTfSecondary || '4h'),
        entryTf: normalizeTf(cfg.customLayers.entryTf || baseTf),
        surfPrimary: normalizeTf(cfg.customLayers.surfTfPrimary || '15m'),
        surfSecondary: normalizeTf(cfg.customLayers.surfTfSecondary || '1h'),
        exitTf: normalizeTf(cfg.customLayers.exitTf || '5m')
      };
    }

    if (mode === 'CANONICAL_WYCKOFF') {
      return {
        mode: mode,
        baseTf: baseTf,
        causePrimary: '1h',
        causeSecondary: '4h',
        entryTf: baseTf === '1m' ? '1m' : '5m',
        surfPrimary: '15m',
        surfSecondary: '1h',
        exitTf: baseTf === '1m' ? '1m' : '5m'
      };
    }

    if (mode === 'FAST_HFT_SCALP') {
      return {
        mode: mode,
        baseTf: baseTf,
        causePrimary: '15m',
        causeSecondary: '1h',
        entryTf: '1m',
        surfPrimary: '5m',
        surfSecondary: '15m',
        exitTf: '1m'
      };
    }

    if (mode === 'SWING_MEGA_RUNNER') {
      return {
        mode: mode,
        baseTf: baseTf,
        causePrimary: '4h',
        causeSecondary: '1D',
        entryTf: baseTf === '1m' || baseTf === '5m' ? '5m' : '15m',
        surfPrimary: '1h',
        surfSecondary: '4h',
        exitTf: baseTf === '1m' ? '5m' : '15m'
      };
    }

    // AUTO_TRAVEL: Escala inteligente conforme o timeframe que o usuário está visitando
    if (baseTf === '1m') {
      return {
        mode: 'AUTO_TRAVEL',
        baseTf: '1m',
        causePrimary: '1h',
        causeSecondary: '4h',
        entryTf: '1m',
        surfPrimary: '15m',
        surfSecondary: '1h',
        exitTf: '1m'
      };
    }
    if (baseTf === '5m') {
      return {
        mode: 'AUTO_TRAVEL',
        baseTf: '5m',
        causePrimary: '1h',
        causeSecondary: '4h',
        entryTf: '5m',
        surfPrimary: '15m',
        surfSecondary: '1h',
        exitTf: '5m'
      };
    }
    if (baseTf === '15m') {
      return {
        mode: 'AUTO_TRAVEL',
        baseTf: '15m',
        causePrimary: '4h',
        causeSecondary: '1D',
        entryTf: '15m',
        surfPrimary: '1h',
        surfSecondary: '4h',
        exitTf: '15m'
      };
    }
    if (baseTf === '1h') {
      return {
        mode: 'AUTO_TRAVEL',
        baseTf: '1h',
        causePrimary: '4h',
        causeSecondary: '1D',
        entryTf: '1h',
        surfPrimary: '4h',
        surfSecondary: '1D',
        exitTf: '1h'
      };
    }
    return {
      mode: 'AUTO_TRAVEL',
      baseTf: baseTf,
      causePrimary: '1D',
      causeSecondary: '1D',
      entryTf: baseTf,
      surfPrimary: '1D',
      surfSecondary: '1D',
      exitTf: baseTf
    };
  }

  /* =========================================================================
   * 5. AGREGAÇÃO MULTI-TIMEFRAME CAUSAL (ZERO LOOK-AHEAD BIAS)
   * ========================================================================= */
  function standardizeCandles(rawCandles, tfMin) {
    if (!Array.isArray(rawCandles) || !rawCandles.length) return [];
    var out = [];
    for (var i = 0; i < rawCandles.length; i++) {
      var c = rawCandles[i];
      if (!c) continue;
      var openMs, openP, highP, lowP, closeP, vol, quoteVol, tradesCount, takerBuyQuote;
      if (Array.isArray(c)) {
        openMs = Number(c[0]);
        openP = parseFloat(c[1]);
        highP = parseFloat(c[2]);
        lowP = parseFloat(c[3]);
        closeP = parseFloat(c[4]);
        vol = parseFloat(c[5] || 0);
        quoteVol = parseFloat(c[7] || (vol * closeP) || 0);
        tradesCount = parseFloat(c[8] || 0);
        takerBuyQuote = parseFloat(c[10] || (quoteVol * 0.5));
      } else {
        openMs = candleTsMs(c);
        openP = num(c.open !== undefined ? c.open : c.o, 0);
        highP = num(c.high !== undefined ? c.high : c.h, openP);
        lowP = num(c.low !== undefined ? c.low : c.l, openP);
        closeP = num(c.close !== undefined ? c.close : c.c, openP);
        vol = num(c.volume !== undefined ? c.volume : c.v, 0);
        quoteVol = num(c.quoteVolume !== undefined ? c.quoteVolume : c.qv, vol * closeP);
        tradesCount = num(c.trades !== undefined ? c.trades : c.n, 0);
        takerBuyQuote = num(c.takerBuyQuote !== undefined ? c.takerBuyQuote : c.tbq,
          c.takerBuyVol !== undefined ? num(c.takerBuyVol, 0) * closeP : quoteVol * 0.5);
      }
      if (!Number.isFinite(closeP) || closeP <= 0) continue;
      var closeMs = openMs + (tfMin * 60000);
      out.push({
        openTime: openMs,
        closeTime: closeMs,
        time: Math.floor(openMs / 1000),
        open: openP,
        high: highP,
        low: lowP,
        close: closeP,
        volume: vol,
        quoteVolume: quoteVol,
        trades: tradesCount,
        takerBuyQuote: takerBuyQuote,
        cvdDelta: (2 * takerBuyQuote) - quoteVol
      });
    }
    return out;
  }

  function resampleCandlesCausal(baseCandles, targetTfMin, baseTfMin) {
    if (!baseCandles || !baseCandles.length) return [];
    if (targetTfMin <= baseTfMin) return baseCandles.slice();

    var bucketMs = targetTfMin * 60000;
    var buckets = [];
    var cur = null;

    for (var i = 0; i < baseCandles.length; i++) {
      var b = baseCandles[i];
      var bStart = Math.floor(b.openTime / bucketMs) * bucketMs;
      if (!cur || cur.openTime !== bStart) {
        if (cur) buckets.push(cur);
        cur = {
          openTime: bStart,
          closeTime: bStart + bucketMs,
          time: Math.floor(bStart / 1000),
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
          quoteVolume: b.quoteVolume,
          trades: b.trades,
          takerBuyQuote: b.takerBuyQuote,
          cvdDelta: b.cvdDelta,
          subCount: 1
        };
      } else {
        if (b.high > cur.high) cur.high = b.high;
        if (b.low < cur.low) cur.low = b.low;
        cur.close = b.close;
        cur.volume += b.volume;
        cur.quoteVolume += b.quoteVolume;
        cur.trades += b.trades;
        cur.takerBuyQuote += b.takerBuyQuote;
        cur.cvdDelta += b.cvdDelta;
        cur.subCount += 1;
      }
    }
    if (cur) buckets.push(cur);
    return buckets;
  }

  function computeSeriesIndicators(candles) {
    var n = candles.length;
    if (!n) return [];
    var ema9 = candles[0].close;
    var ema21 = candles[0].close;
    var ema50 = candles[0].close;
    var k9 = 2 / 10;
    var k21 = 2 / 22;
    var k50 = 2 / 51;
    var avgGain = 0;
    var avgLoss = 0;
    var atr = Math.max(candles[0].close * 0.004, candles[0].high - candles[0].low);

    var enriched = new Array(n);
    var confirmedSwingHigh = candles[0].high;
    var confirmedSwingLow = candles[0].low;
    var prevConfirmedSwingLow = candles[0].low;
    var prevConfirmedSwingHigh = candles[0].high;
    var eqhPool = null;
    var eqlPool = null;

    for (var i = 0; i < n; i++) {
      var c = candles[i];
      ema9 = i === 0 ? c.close : (c.close * k9) + (ema9 * (1 - k9));
      ema21 = i === 0 ? c.close : (c.close * k21) + (ema21 * (1 - k21));
      ema50 = i === 0 ? c.close : (c.close * k50) + (ema50 * (1 - k50));

      var prevClose = i > 0 ? candles[i - 1].close : c.close;
      var tr = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
      atr = i === 0 ? tr : ((atr * 13) + tr) / 14;

      var diff = c.close - prevClose;
      var gain = diff > 0 ? diff : 0;
      var loss = diff < 0 ? -diff : 0;
      if (i <= 14) {
        avgGain = ((avgGain * i) + gain) / (i + 1);
        avgLoss = ((avgLoss * i) + loss) / (i + 1);
      } else {
        avgGain = ((avgGain * 13) + gain) / 14;
        avgLoss = ((avgLoss * 13) + loss) / 14;
      }
      var rsi = avgLoss === 0 ? (avgGain === 0 ? 50 : 85) : (100 - (100 / (1 + (avgGain / avgLoss))));

      // Pivôs fractais estritamente causais: exigem 2 velas confirmadas à direita (pivô em p = i - 2)
      var newPivotHigh = false;
      var newPivotLow = false;
      if (i >= 4) {
        var p = i - 2;
        var cp = candles[p];
        if (cp.high >= candles[p - 1].high && cp.high >= candles[p - 2].high &&
            cp.high > candles[p + 1].high && cp.high > candles[p + 2].high) {
          if (Math.abs(cp.high - confirmedSwingHigh) / Math.max(1e-9, confirmedSwingHigh) <= 0.0022) {
            eqhPool = Math.max(cp.high, confirmedSwingHigh);
          }
          prevConfirmedSwingHigh = confirmedSwingHigh;
          confirmedSwingHigh = cp.high;
          newPivotHigh = true;
        }
        if (cp.low <= candles[p - 1].low && cp.low <= candles[p - 2].low &&
            cp.low < candles[p + 1].low && cp.low < candles[p + 2].low) {
          if (Math.abs(cp.low - confirmedSwingLow) / Math.max(1e-9, confirmedSwingLow) <= 0.0022) {
            eqlPool = Math.min(cp.low, confirmedSwingLow);
          }
          prevConfirmedSwingLow = confirmedSwingLow;
          confirmedSwingLow = cp.low;
          newPivotLow = true;
        }
      }

      // Compressão Range Level sintética (0 a 5) e Caixa de Causa (últimas 16 velas fechadas)
      var lbStart = Math.max(0, i - 15);
      var boxHigh = c.high;
      var boxLow = c.low;
      var sumTr = 0;
      var volSum = 0;
      var countLb = 0;
      for (var j = lbStart; j <= i; j++) {
        if (candles[j].high > boxHigh) boxHigh = candles[j].high;
        if (candles[j].low < boxLow) boxLow = candles[j].low;
        sumTr += (candles[j].high - candles[j].low);
        volSum += candles[j].quoteVolume;
        countLb++;
      }
      var boxWidth = Math.max(1e-9, boxHigh - boxLow);
      var avgBarRange = countLb > 0 ? (sumTr / countLb) : atr;
      // Quanto menor a largura da caixa de 16 velas frente à soma/média de ATR, maior a compressão Wyckoff (R3-R5)
      var overlapRatio = boxWidth > 0 ? ((avgBarRange * Math.sqrt(countLb)) / boxWidth) : 1;
      var synthRangeLevel = 1;
      if (overlapRatio >= 1.55) synthRangeLevel = 5;
      else if (overlapRatio >= 1.28) synthRangeLevel = 4;
      else if (overlapRatio >= 1.05) synthRangeLevel = 3;
      else if (overlapRatio >= 0.85) synthRangeLevel = 2;

      var emaTrendScore = 0;
      if (c.close > ema9) emaTrendScore += 2; else emaTrendScore -= 2;
      if (ema9 > ema21) emaTrendScore += 2; else emaTrendScore -= 2;
      if (ema21 > ema50) emaTrendScore += 2; else emaTrendScore -= 2;

      var expSlope = ema21 > 0 ? (((ema9 - ema21) / ema21) * 100) : 0;
      var bosBull = i > 3 && c.close > confirmedSwingHigh && prevClose <= confirmedSwingHigh;
      var bosBear = i > 3 && c.close < confirmedSwingLow && prevClose >= confirmedSwingLow;
      var higherLow = confirmedSwingLow > prevConfirmedSwingLow * 0.9992;
      var lowerHigh = confirmedSwingHigh < prevConfirmedSwingHigh * 1.0008;

      enriched[i] = {
        candle: c,
        openTime: c.openTime,
        closeTime: c.closeTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        atr: Math.max(atr, c.close * 0.0012),
        rsi: rsi,
        ema9: ema9,
        ema21: ema21,
        ema50: ema50,
        emaTrend: emaTrendScore,
        exp: expSlope,
        boxHigh: boxHigh,
        boxLow: boxLow,
        boxWidthPct: boxLow > 0 ? ((boxHigh - boxLow) / boxLow) * 100 : 0,
        rangeLevel: synthRangeLevel,
        swingHigh: confirmedSwingHigh,
        swingLow: confirmedSwingLow,
        prevSwingHigh: prevConfirmedSwingHigh,
        prevSwingLow: prevConfirmedSwingLow,
        higherLow: higherLow,
        lowerHigh: lowerHigh,
        newPivotHigh: newPivotHigh,
        newPivotLow: newPivotLow,
        bosBull: bosBull,
        bosBear: bosBear,
        eqhPool: eqhPool,
        eqlPool: eqlPool,
        avgQuoteVol: countLb > 0 ? (volSum / countLb) : c.quoteVolume
      };
    }
    return enriched;
  }

  // Busca binária estritamente causal: retorna o último candle HTF cujo closeTime <= currentCloseMs
  function findClosedHtfAt(htfEnriched, currentCloseMs) {
    if (!htfEnriched || !htfEnriched.length) return null;
    var lo = 0;
    var hi = htfEnriched.length - 1;
    var bestIdx = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (htfEnriched[mid].closeTime <= currentCloseMs) {
        bestIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return bestIdx >= 0 ? htfEnriched[bestIdx] : null;
  }

  function alignPointSeriesCausal(points, currentCloseMs, valueField) {
    if (!Array.isArray(points) || !points.length) return null;
    var lo = 0;
    var hi = points.length - 1;
    var bestIdx = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var pt = points[mid];
      var ts = pt ? (pt.timestamp || pt.time || pt.ts || 0) : 0;
      if (ts > 0 && ts < 1e11) ts *= 1000;
      if (ts <= currentCloseMs) {
        bestIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (bestIdx < 0) return null;
    var cur = points[bestIdx];
    var prev = bestIdx >= 3 ? points[bestIdx - 3] : (bestIdx > 0 ? points[0] : cur);
    var curVal = num(cur[valueField] !== undefined ? cur[valueField] : cur.value, null);
    var prevVal = num(prev[valueField] !== undefined ? prev[valueField] : prev.value, curVal);
    var trendPct = (curVal !== null && prevVal && prevVal !== 0)
      ? (((curVal - prevVal) / Math.abs(prevVal)) * 100)
      : 0;
    return { value: curVal, trendPct: trendPct };
  }

  /* =========================================================================
   * 6. BÚSSOLA DE FAVORABILIDADE DE LIQUIDEZ EM TEMPO REAL (F_liq)
   * ========================================================================= */
  function computeLiquidityCompass(price, atr, htfCause, htfSurf, walls, eqhEql, lsrVal, lsrTrend5m, oiTrend5m) {
    var aboveUsd = 0;
    var belowUsd = 0;
    var nearestAbovePrice = htfCause ? htfCause.boxHigh : (price + 2.5 * atr);
    var nearestBelowPrice = htfCause ? htfCause.boxLow : (price - 2.5 * atr);
    var macroHighPool = nearestAbovePrice;
    var macroLowPool = nearestBelowPrice;

    // 1. Paredes reais Multi-Corretoras / CoinGlass (quando acopladas)
    var wallList = [];
    if (Array.isArray(walls)) {
      wallList = walls;
    } else if (walls && Array.isArray(walls.walls)) {
      wallList = walls.walls;
    }
    if (wallList.length > 0) {
      var bestAskP = Infinity;
      var bestBidP = 0;
      var maxAskUsd = 0;
      var maxBidUsd = 0;
      for (var w = 0; w < wallList.length; w++) {
        var wl = wallList[w];
        var wp = num(wl.price, 0);
        var wUsd = num(wl.usd !== undefined ? wl.usd : wl.notional, 0);
        if (wp <= 0 || wUsd <= 0) continue;
        var distFrac = Math.abs(wp - price) / price;
        if (distFrac > 0.45) continue;
        var proxWeight = 1 / (1 + (distFrac * 18));
        if (wp > price * 1.0004) {
          aboveUsd += wUsd * proxWeight;
          if (wp < bestAskP) bestAskP = wp;
          if (wUsd > maxAskUsd) { maxAskUsd = wUsd; macroHighPool = wp; }
        } else if (wp < price * 0.9996) {
          belowUsd += wUsd * proxWeight;
          if (wp > bestBidP) bestBidP = wp;
          if (wUsd > maxBidUsd) { maxBidUsd = wUsd; macroLowPool = wp; }
        }
      }
      if (bestAskP < Infinity) nearestAbovePrice = bestAskP;
      if (bestBidP > 0) nearestBelowPrice = bestBidP;
    }

    // 2. Piscinas técnicas EQH / EQL e Extremos Estruturais Macro
    var syntheticUnit = Math.max(100000, price * 1000);
    var hasEqh = Boolean((htfSurf && htfSurf.eqhPool && htfSurf.eqhPool > price) ||
                         (htfCause && htfCause.eqhPool && htfCause.eqhPool > price) ||
                         (eqhEql && eqhEql.eqh && eqhEql.eqh > price));
    var hasEql = Boolean((htfSurf && htfSurf.eqlPool && htfSurf.eqlPool < price) ||
                         (htfCause && htfCause.eqlPool && htfCause.eqlPool < price) ||
                         (eqhEql && eqhEql.eql && eqhEql.eql < price));

    if (htfCause) {
      if (htfCause.boxHigh > price * 1.0008) {
        aboveUsd += syntheticUnit * (1.0 + (htfCause.rangeLevel >= 4 ? 0.55 : 0.2));
        if (htfCause.boxHigh > macroHighPool) macroHighPool = htfCause.boxHigh;
      }
      if (htfCause.boxLow < price * 0.9992) {
        belowUsd += syntheticUnit * 1.0;
        if (htfCause.boxLow < macroLowPool || macroLowPool <= 0) macroLowPool = htfCause.boxLow;
      }
    }
    if (hasEqh) {
      aboveUsd += syntheticUnit * 0.85;
      var eqhP = (htfCause && htfCause.eqhPool) || (htfSurf && htfSurf.eqhPool) || nearestAbovePrice;
      if (eqhP > price) nearestAbovePrice = Math.min(nearestAbovePrice, eqhP);
    }
    if (hasEql) {
      belowUsd += syntheticUnit * 0.85;
      var eqlP = (htfCause && htfCause.eqlPool) || (htfSurf && htfSurf.eqlPool) || nearestBelowPrice;
      if (eqlP < price && eqlP > 0) nearestBelowPrice = Math.max(nearestBelowPrice, eqlP);
    }

    // Garante alvos estruturais coerentes caso o preço já tenha rompido a caixa imediata
    if (nearestAbovePrice <= price * 1.001) {
      nearestAbovePrice = Math.max(macroHighPool, price + (2.6 * atr));
    }
    if (nearestBelowPrice >= price * 0.999 || nearestBelowPrice <= 0) {
      nearestBelowPrice = Math.min(macroLowPool > 0 ? macroLowPool : price * 0.98, price - (2.6 * atr));
    }

    var distPctAbove = Math.max(0.08, ((nearestAbovePrice - price) / price) * 100);
    var distPctBelow = Math.max(0.08, ((price - nearestBelowPrice) / price) * 100);

    var kappaSqueeze = lsrTrend5m < -0.5 ? 0.35 : (lsrTrend5m < -0.2 ? 0.15 : 0);
    var kappaFlush = (lsrVal >= 1.85 && oiTrend5m < 0) ? 0.35 : 0;

    var rawRatioLong = ((aboveUsd * (1 + kappaSqueeze)) / Math.max(1, belowUsd * (1 + kappaFlush))) *
                       (distPctBelow / Math.max(0.15, distPctAbove));
    var fLiqLong = clamp(rawRatioLong, 0.15, 4.5);
    var fLiqShort = clamp(1 / Math.max(0.22, fLiqLong), 0.15, 4.5);

    return {
      fLiqLong: Number(fLiqLong.toFixed(3)),
      fLiqShort: Number(fLiqShort.toFixed(3)),
      highPool: nearestAbovePrice,
      lowPool: nearestBelowPrice,
      macroHighPool: Math.max(macroHighPool, nearestAbovePrice),
      macroLowPool: Math.min(macroLowPool > 0 ? macroLowPool : nearestBelowPrice, nearestBelowPrice),
      distPctAbove: Number(distPctAbove.toFixed(3)),
      distPctBelow: Number(distPctBelow.toFixed(3)),
      hasEqh: hasEqh,
      hasEql: hasEql,
      dominantSide: fLiqLong >= 1.15 ? 'ACIMA' : (fLiqLong <= 0.85 ? 'ABAIXO' : 'EQUILIBRIO')
    };
  }

  /* =========================================================================
   * 7. CONSTRUÇÃO DO VETOR CANÔNICO vec16 E ROTEADOR FORENSE POR SIMILARIDADE
   * ========================================================================= */
  function buildCanonicalVec16(row) {
    // Respeita rigorosamente os 16 índices canônicos da Seção 6.1 em [-1, +1]
    var oiFluxo = clamp(
      (row.oiTrend5m > 0 ? Math.min(1, row.oiTrend5m / 1.8) : Math.max(-1, row.oiTrend5m / 1.8)) * 0.7 +
      (row.cvdNorm * 0.3) -
      (row.priceChange4v > 0.25 && row.oiTrend5m < -0.2 ? 0.45 : 0),
      -1, 1
    );

    var lsrSqueeze = clamp(
      (-row.lsrTrend5m / 2.0) +
      (row.fundingRate < -0.00005 ? 0.25 : (row.fundingRate >= 0.00045 ? -0.65 : 0)),
      -1, 1
    );

    var compressao = clamp(((row.macroRangeLevel - 1.5) / 3.2), -1, 1);
    var saltoTps = clamp(((row.tpsRatio - 1.0) / 1.2) * 0.7 + ((row.tradesLevel1m - 0.5) / 3.0) * 0.3, -1, 1);
    var cvd4v = clamp(row.cvd4vNorm, -1, 1);
    var forcaBtc = clamp((row.expBtcFast / 2.5) * 0.65 + (row.expBtcMacro / 3.0) * 0.35 + (row.hlVsBtc ? 0.25 : 0), -1, 1);

    var sweepReload = 0;
    if (row.springSweepLong || row.reloadLpsLong) sweepReload = row.springSweepLong ? 0.95 : 0.82;
    else if (row.utadSweepShort || row.reloadLpsyShort) sweepReload = row.utadSweepShort ? -0.95 : -0.82;

    var saidaCaixa = 0;
    if (row.inDeadMidBox) saidaCaixa = -0.55;
    else if (row.boxReleaseLong) saidaCaixa = 0.95;
    else if (row.boxReleaseShort) saidaCaixa = -0.95;
    else saidaCaixa = clamp((row.boxPosPct - 0.5) * 0.8, -0.6, 0.6);

    var antiTrapWick = clamp(1.0 - (row.upperWickRatio * 2.2), -1, 1);
    if (row.lowerWickRatio > 0.42 && row.closeInTopThird) antiTrapWick = Math.max(antiTrapWick, 0.65);
    if (row.upperWickRatio > 0.42 && row.closeInBotThird) antiTrapWick = -0.85;

    var distBaseAtr = Math.abs(row.close - row.macroBoxLow) / Math.max(1e-9, row.atr);
    var proxBase = clamp(1.0 - (distBaseAtr / 4.5), -1, 1);

    var acelExpUsd = clamp(row.expFast / 2.5, -1, 1);

    var rsiSaudavel = 0;
    if (row.rsi >= 48 && row.rsi <= 68) rsiSaudavel = 0.85;
    else if (row.rsi > 73) rsiSaudavel = -0.90;
    else if (row.rsi < 27) rsiSaudavel = -0.75;
    else rsiSaudavel = clamp((row.rsi - 50) / 30, -0.6, 0.6);

    var regimeBtc = clamp(
      (row.btcFavorsLong ? 0.55 : -0.45) +
      (row.fundingRate < 0.00045 ? 0.35 : -0.80),
      -1, 1
    );

    var imaVsVacuo = clamp((row.liqCompass.fLiqLong - 1.0) / 1.25, -1, 1);
    var expVol = clamp((row.volRatio - 1.0) / 1.5, -1, 1);
    var alinhamentoEmas = clamp(row.emaTrendFast / 6.0, -1, 1);

    return [
      Number(oiFluxo.toFixed(4)),
      Number(lsrSqueeze.toFixed(4)),
      Number(compressao.toFixed(4)),
      Number(saltoTps.toFixed(4)),
      Number(cvd4v.toFixed(4)),
      Number(forcaBtc.toFixed(4)),
      Number(sweepReload.toFixed(4)),
      Number(saidaCaixa.toFixed(4)),
      Number(antiTrapWick.toFixed(4)),
      Number(proxBase.toFixed(4)),
      Number(acelExpUsd.toFixed(4)),
      Number(rsiSaudavel.toFixed(4)),
      Number(regimeBtc.toFixed(4)),
      Number(imaVsVacuo.toFixed(4)),
      Number(expVol.toFixed(4)),
      Number(alinhamentoEmas.toFixed(4))
    ];
  }

  function weightedCosineSimilarity(vecA, vecB) {
    if (!vecA || !vecB || vecA.length < 16 || vecB.length < 16) return 0;
    var dot = 0;
    var normA = 0;
    var normB = 0;
    for (var i = 0; i < 16; i++) {
      var w = VEC16_WEIGHTS[i] || 1.0;
      var a = num(vecA[i], 0);
      var b = num(vecB[i], 0);
      dot += w * a * b;
      normA += w * a * a;
      normB += w * b * b;
    }
    if (normA <= 1e-12 || normB <= 1e-12) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  // Minera raízes vencedoras estritamente dentro da janela In-Sample (70% iniciais) para evitar vazamento no OOS
  function mineInSampleWinningRoots(rows, splitIdx) {
    var mined = [];
    var maxLook = Math.min(rows.length, splitIdx);
    if (maxLook < 25) return mined;

    for (var i = 16; i < maxLook - 12; i++) {
      var r = rows[i];
      if (!r.springSweepLong && !r.boxReleaseLong && !r.reloadLpsLong &&
          !r.utadSweepShort && !r.boxReleaseShort && !r.reloadLpsyShort) {
        continue;
      }
      var endLook = Math.min(maxLook - 1, i + 24);
      var maxUp = 0;
      var maxDn = 0;
      for (var k = i + 1; k <= endLook; k++) {
        var upPct = ((rows[k].high - r.close) / r.close) * 100;
        var dnPct = ((r.close - rows[k].low) / r.close) * 100;
        if (upPct > maxUp) maxUp = upPct;
        if (dnPct > maxDn) maxDn = dnPct;
      }
      var atrPct = (r.atr / r.close) * 100;
      var winThreshold = Math.max(0.85, atrPct * 3.2);

      if ((r.springSweepLong || r.boxReleaseLong || r.reloadLpsLong) && maxUp >= winThreshold && maxUp > maxDn * 1.8) {
        var mIdL = r.springSweepLong ? 'MOLDE_A_SPRING_SWEEP'
          : (r.boxReleaseLong ? 'MOLDE_B_IGNICAO_CAIXA' : 'MOLDE_C_RELOAD_LPS');
        mined.push({ moldId: mIdL, side: 'LONG', isTrap: false, ts: r.closeTime, vec: r.vec16, mfePct: maxUp });
      } else if ((r.utadSweepShort || r.boxReleaseShort || r.reloadLpsyShort) && maxDn >= winThreshold && maxDn > maxUp * 1.8) {
        var mIdS = r.utadSweepShort ? 'MOLDE_A_SPRING_SWEEP'
          : (r.boxReleaseShort ? 'MOLDE_B_IGNICAO_CAIXA' : 'MOLDE_C_RELOAD_LPS');
        mined.push({ moldId: mIdS, side: 'SHORT', isTrap: false, ts: r.closeTime, vec: r.vec16, mfePct: maxDn });
      }
    }
    return mined;
  }

  function routeSignalByForensicVault(row, candidateSide, historicalPool, minSim) {
    var bestWinSim = -1;
    var bestWinMold = null;
    var bestTrapSim = -1;

    var pools = [ARCHETYPE_MOLDS_16D, historicalPool || [], STATE.learnedMolds || []];

    // Se NeuralVault estiver disponível na página e expuser amostras em memória, consulta respeitando causalidade temporal
    try {
      if (typeof window !== 'undefined' && window.EncryptosNeuralVault &&
          Array.isArray(window.EncryptosNeuralVault.cachedPatterns)) {
        pools.push(window.EncryptosNeuralVault.cachedPatterns);
      }
    } catch (_) {}

    for (var p = 0; p < pools.length; p++) {
      var list = pools[p];
      for (var i = 0; i < list.length; i++) {
        var sample = list[i];
        if (!sample) continue;
        var sVec = sample.vec || sample.vec16;
        if (!sVec || sVec.length < 16) continue;
        // Trava cronológica: nunca consulta padrão futuro
        if (sample.ts && row.closeTime && sample.ts >= row.closeTime) continue;

        var sim = weightedCosineSimilarity(row.vec16, sVec);
        if (sample.isTrap || sample.label === 'TRAP') {
          if ((!sample.side || sample.side === candidateSide) && sim > bestTrapSim) {
            bestTrapSim = sim;
          }
        } else if (!sample.side || sample.side === candidateSide) {
          if (sim > bestWinSim) {
            bestWinSim = sim;
            bestWinMold = sample.moldId || 'MOLDE_B_IGNICAO_CAIXA';
          }
        }
      }
    }

    // Integração opcional com pesos SGD 16D (window.EncryptosRealML)
    var mlProb = null;
    try {
      if (typeof window !== 'undefined' && window.EncryptosRealML &&
          typeof window.EncryptosRealML.predictVec16 === 'function') {
        var pred = window.EncryptosRealML.predictVec16(row.vec16, candidateSide);
        if (pred && Number.isFinite(pred.winProb)) mlProb = pred.winProb;
      }
    } catch (_) {}

    // Normaliza similaridade de [-1, 1] para escala prática [0, 1] mantendo rigor no corte 0.62
    var normWinSim = clamp((bestWinSim + 1) / 2, 0, 1);
    var effectiveSim = Math.max(bestWinSim, normWinSim * 0.92);
    if (mlProb !== null) {
      effectiveSim = (effectiveSim * 0.78) + (mlProb * 0.22);
    }

    var trapVeto = (bestTrapSim > bestWinSim + 0.06 && bestTrapSim > 0.58) || (mlProb !== null && mlProb <= 0.42);
    var approved = !trapVeto && effectiveSim >= minSim && Boolean(bestWinMold);

    return {
      approved: approved,
      trapVeto: trapVeto,
      moldId: bestWinMold || 'MOLDE_B_IGNICAO_CAIXA',
      similarity: Number(effectiveSim.toFixed(3)),
      rawCosine: Number(bestWinSim.toFixed(3)),
      trapCosine: Number(bestTrapSim.toFixed(3)),
      mlProb: mlProb
    };
  }

  /* =========================================================================
   * 8. MATRIZ FRACTAL VELA A VELA (4 CAMADAS ESTRITAMENTE CAUSAIS)
   * ========================================================================= */
  function buildFractalMatrix(ctx, customCfg) {
    var cfg = customCfg || STATE.cfg;
    var symbol = normalizeSymbol((ctx && ctx.symbol) || 'BTCUSDT');
    var layers = resolveFractalLayers(ctx && ctx.tf, cfg);
    var baseTfMin = tfToMinutes(layers.baseTf);

    var baseCandles = standardizeCandles((ctx && ctx.candles) || [], baseTfMin);
    if (baseCandles.length < 20) {
      return { ok: false, symbol: symbol, layers: layers, rows: [] };
    }

    var btcCandles = standardizeCandles((ctx && ctx.btcCandles) || [], baseTfMin);
    var baseInd = computeSeriesIndicators(baseCandles);
    var btcInd = btcCandles.length >= 10 ? computeSeriesIndicators(btcCandles) : [];

    // Constrói ou recupera séries HTF (Causa Macro e Manutenção/Surf) sem olhar o futuro
    var symCache = STATE.htfKlinesCache[symbol] || {};
    var causeMin1 = tfToMinutes(layers.causePrimary);
    var causeMin2 = tfToMinutes(layers.causeSecondary);
    var surfMin1 = tfToMinutes(layers.surfPrimary);

    var htfCause1Raw = (symCache[layers.causePrimary] && symCache[layers.causePrimary].candles &&
                        symCache[layers.causePrimary].candles.length >= 16)
      ? symCache[layers.causePrimary].candles
      : resampleCandlesCausal(baseCandles, causeMin1, baseTfMin);

    var htfCause2Raw = (symCache[layers.causeSecondary] && symCache[layers.causeSecondary].candles &&
                        symCache[layers.causeSecondary].candles.length >= 10)
      ? symCache[layers.causeSecondary].candles
      : resampleCandlesCausal(baseCandles, causeMin2, baseTfMin);

    var htfSurf1Raw = (symCache[layers.surfPrimary] && symCache[layers.surfPrimary].candles &&
                       symCache[layers.surfPrimary].candles.length >= 16)
      ? symCache[layers.surfPrimary].candles
      : resampleCandlesCausal(baseCandles, surfMin1, baseTfMin);

    var htfCause1Ind = computeSeriesIndicators(htfCause1Raw);
    var htfCause2Ind = computeSeriesIndicators(htfCause2Raw);
    var htfSurf1Ind = computeSeriesIndicators(htfSurf1Raw);

    var eas = (ctx && ctx.eassetsSnapshot) || STATE.eassetsCoins[symbol] || null;
    if (eas && eas.coins && eas.coins[symbol]) eas = eas.coins[symbol];
    else if (eas && eas.data && eas.data[symbol]) eas = eas.data[symbol];

    var timelineRows = (ctx && ctx.timelineRows) || STATE.timelineMap[symbol] || [];
    var walls = (ctx && ctx.walls) || STATE.liquidityMap[symbol] || null;
    var eqhEql = (ctx && ctx.eqhEql) || null;
    var fundingRate = num(ctx && ctx.fundingRate, eas ? num(eas.fundingRate !== undefined ? eas.fundingRate : eas.funding_rate, 0) : 0);

    // Indexa minutos do Timeline por timestamp para fusão O(1)/binária
    var tlIndexed = [];
    if (Array.isArray(timelineRows) && timelineRows.length) {
      for (var t = 0; t < timelineRows.length; t++) {
        var tr = timelineRows[t];
        var tts = candleTsMs(tr);
        if (tts > 0) tlIndexed.push({ ts: tts, row: tr });
      }
      tlIndexed.sort(function (a, b) { return a.ts - b.ts; });
    }

    var rows = new Array(baseInd.length);

    for (var i = 0; i < baseInd.length; i++) {
      var cur = baseInd[i];
      var c = cur.candle;
      var closeMs = cur.closeTime;
      var isLiveTail = (i >= baseInd.length - 3);

      // Alinhamento estritamente causal das camadas maiores (somente candles HTF já fechados até closeMs)
      var cause1 = findClosedHtfAt(htfCause1Ind, closeMs) || cur;
      var cause2 = findClosedHtfAt(htfCause2Ind, closeMs) || cause1;
      var surf1 = findClosedHtfAt(htfSurf1Ind, closeMs) || cur;
      var btcCur = btcInd.length ? (findClosedHtfAt(btcInd, closeMs) || btcInd[Math.min(i, btcInd.length - 1)]) : null;

      // OI e LSR históricos alinhados até o fechamento da vela
      var oiAligned = alignPointSeriesCausal(ctx && ctx.oiPoints, closeMs, 'sumOpenInterestValue');
      var lsrAligned = alignPointSeriesCausal(ctx && ctx.lsrPoints, closeMs, 'longShortRatio');

      // Proxy causal de OI/LSR caso a Binance não tenha retornado série longa para aquele par/período
      var cvd4Sum = 0;
      var vol20Sum = 0;
      var trades20Sum = 0;
      var cnt20 = 0;
      for (var k = Math.max(0, i - 19); k <= i; k++) {
        vol20Sum += baseCandles[k].quoteVolume;
        trades20Sum += baseCandles[k].trades;
        cnt20++;
        if (k >= i - 3) cvd4Sum += baseCandles[k].cvdDelta;
      }
      var avgVol20 = cnt20 > 0 ? Math.max(1, vol20Sum / cnt20) : Math.max(1, c.quoteVolume);
      var avgTrades20 = cnt20 > 0 ? Math.max(1, trades20Sum / cnt20) : Math.max(1, c.trades);
      var volRatio = c.quoteVolume / avgVol20;
      var cvdNorm = c.quoteVolume > 0 ? (c.cvdDelta / c.quoteVolume) : 0;
      var cvd4vNorm = (avgVol20 * 4) > 0 ? (cvd4Sum / (avgVol20 * 4)) : cvdNorm;

      var oiTrend5m = oiAligned ? oiAligned.trendPct : ((volRatio > 1.18 && Math.abs(cvd4vNorm) > 0.08) ? (volRatio - 1) * 0.9 : 0);
      var lsrVal = lsrAligned && lsrAligned.value !== null ? lsrAligned.value : 1.15;
      var lsrTrend5m = lsrAligned ? lsrAligned.trendPct : (-cvd4vNorm * 1.4);

      if (isLiveTail && eas) {
        oiTrend5m = num(eas['oi_trend:5m'] !== undefined ? eas['oi_trend:5m'] : eas.oiTrend5m, oiTrend5m);
        lsrVal = num(eas['lsr:5m'] !== undefined ? eas['lsr:5m'] : eas.lsr5m, lsrVal);
        lsrTrend5m = num(eas['lsr_trend:5m'] !== undefined ? eas['lsr_trend:5m'] : eas.lsrTrend5m, lsrTrend5m);
      }

      // TPS / HFT e Timeline 1m intra-vela
      var barSec = Math.max(60, baseTfMin * 60);
      var tpsNow = c.trades > 0 ? (c.trades / barSec) : volRatio;
      var tpsBaseline = Math.max(0.2, (avgTrades20 / barSec));
      var tpsRatio = tpsNow / tpsBaseline;
      var tradesLevel1m = tpsRatio >= 2.3 ? 3 : (tpsRatio >= 1.75 ? 2 : (tpsRatio >= 1.35 ? 1 : 0));
      var tlFlipBull = false;
      var tlFlipBear = false;

      if (tlIndexed.length) {
        var prevEmaDir = null;
        for (var ti = 0; ti < tlIndexed.length; ti++) {
          var item = tlIndexed[ti];
          if (item.ts < c.openTime - 60000) {
            prevEmaDir = num(item.row.emaDir !== undefined ? item.row.emaDir : item.row['ema_trend:1m'], prevEmaDir);
            continue;
          }
          if (item.ts > closeMs) break;
          var rEma = num(item.row.emaDir !== undefined ? item.row.emaDir : item.row['ema_trend:1m'], 0);
          var rTps = num(item.row.tps !== undefined ? item.row.tps : item.row['trades_second:1m'], 0);
          var rLvl = num(item.row.trdLvl !== undefined ? item.row.trdLvl : item.row['trades_level:1m'], 0);
          if (rLvl > tradesLevel1m) tradesLevel1m = rLvl;
          if (rTps > 0 && tpsBaseline > 0 && (rTps / tpsBaseline) > tpsRatio) tpsRatio = rTps / tpsBaseline;
          if (prevEmaDir !== null && prevEmaDir <= 0 && rEma >= 2) tlFlipBull = true;
          if (prevEmaDir !== null && prevEmaDir >= 0 && rEma <= -2) tlFlipBear = true;
          prevEmaDir = rEma;
        }
      }

      if (isLiveTail && eas) {
        var easTps = num(eas['trades_second:1m'] !== undefined ? eas['trades_second:1m'] : eas.tps1m, 0);
        var easTps5 = num(eas['trades_second:5m'] !== undefined ? eas['trades_second:5m'] : eas.tpsBaseline, tpsBaseline);
        if (easTps > 0 && easTps5 > 0) tpsRatio = Math.max(tpsRatio, easTps / Math.max(0.3, easTps5));
        tradesLevel1m = Math.max(tradesLevel1m, num(eas['trades_level:1m'] !== undefined ? eas['trades_level:1m'] : eas.tradesLevel1m, 0));
      }

      // Força Relativa contra o BTC (exp_btc) e Filtro Mestre BTC
      var altRet4 = i >= 4 ? (((c.close - baseCandles[i - 4].close) / baseCandles[i - 4].close) * 100) : 0;
      var btcRet4 = (btcCur && i >= 4 && btcInd[Math.max(0, Math.min(i - 4, btcInd.length - 1))])
        ? (((btcCur.close - btcInd[Math.max(0, Math.min(i - 4, btcInd.length - 1))].close) /
            btcInd[Math.max(0, Math.min(i - 4, btcInd.length - 1))].close) * 100)
        : 0;
      var expBtcFast = symbol === 'BTCUSDT' ? cur.exp : ((altRet4 - btcRet4) + (cur.exp * 0.35));
      var expBtcMacro = symbol === 'BTCUSDT' ? cause1.exp : (cause1.exp - (btcCur ? btcCur.exp * 0.7 : 0));

      if (isLiveTail && eas) {
        expBtcFast = num(eas['exp_btc:' + layers.entryTf] !== undefined ? eas['exp_btc:' + layers.entryTf] : eas['exp_btc:5m'], expBtcFast);
        expBtcMacro = num(eas['exp_btc:' + layers.causePrimary] !== undefined ? eas['exp_btc:' + layers.causePrimary] : eas['exp_btc:1h'], expBtcMacro);
      }

      var hlVsBtc = Boolean(btcCur && cur.higherLow && !btcCur.higherLow);
      var btcFavorsLong = !btcCur || btcCur.emaTrend >= -2 || (expBtcFast > 0.15 && expBtcMacro > 0);
      var btcFavorsShort = !btcCur || btcCur.emaTrend <= 2 || (expBtcFast < -0.15 && expBtcMacro < 0);

      // --- CAMADA 1: CAUSA & PERMISSÃO MACRO (4h / 1h + 1D) ---
      var macroRangeLevel = Math.max(cause1.rangeLevel, cause2.rangeLevel);
      if (isLiveTail && eas) {
        var easR1 = num(eas['range_level:' + layers.causePrimary] !== undefined ? eas['range_level:' + layers.causePrimary] : eas['range_level:1h'], 0);
        var easR2 = num(eas['range_level:' + layers.causeSecondary] !== undefined ? eas['range_level:' + layers.causeSecondary] : eas['range_level:4h'], 0);
        macroRangeLevel = Math.max(macroRangeLevel, easR1, easR2);
      }

      var macroBoxHigh = cause1.boxHigh;
      var macroBoxLow = cause1.boxLow;
      var macroBoxSpan = Math.max(1e-9, macroBoxHigh - macroBoxLow);
      var boxPosPct = (c.close - macroBoxLow) / macroBoxSpan;
      var inDeadMidBox = boxPosPct > cfg.deadBoxLowPct && boxPosPct < cfg.deadBoxHighPct;

      var causeArmedLong = (macroRangeLevel >= 3 || cause1.higherLow) &&
                           (expBtcMacro >= -0.10 || hlVsBtc) &&
                           cause1.rsi <= 72 &&
                           cause2.rsi <= 75 &&
                           btcFavorsLong;

      var causeArmedShort = cfg.allowShorts &&
                            (macroRangeLevel >= 3 || cause1.lowerHigh) &&
                            (expBtcMacro <= 0.10) &&
                            cause1.rsi >= 28 &&
                            cause2.rsi >= 25 &&
                            btcFavorsShort;

      // Anatomia da Vela e Eventos Wyckoff de Gatilho (Camada 2)
      var fullRange = Math.max(1e-9, c.high - c.low);
      var bodySize = Math.abs(c.close - c.open);
      var bodyRatio = bodySize / fullRange;
      var upperWickRatio = (c.high - Math.max(c.open, c.close)) / fullRange;
      var lowerWickRatio = (Math.min(c.open, c.close) - c.low) / fullRange;
      var closeInTopThird = c.close >= (c.low + fullRange * 0.64);
      var closeInBotThird = c.close <= (c.low + fullRange * 0.36);

      var prevLocalLow = i >= 1 ? Math.min(cur.swingLow, macroBoxLow) : macroBoxLow;
      var prevLocalHigh = i >= 1 ? Math.max(cur.swingHigh, macroBoxHigh) : macroBoxHigh;

      // Molde A: Spring / Box Sweep & Reclaim
      var springSweepLong = (c.low <= prevLocalLow * 1.0012 || (i >= 1 && baseCandles[i - 1].low <= prevLocalLow * 1.0008)) &&
                            c.close > prevLocalLow &&
                            c.close > c.open &&
                            (lowerWickRatio >= 0.30 || closeInTopThird);

      var utadSweepShort = (c.high >= prevLocalHigh * 0.9988 || (i >= 1 && baseCandles[i - 1].high >= prevLocalHigh * 0.9992)) &&
                           c.close < prevLocalHigh &&
                           c.close < c.open &&
                           (upperWickRatio >= 0.30 || closeInBotThird);

      // Molde B: Ignição Limpa da Região de Decisão R3-R5
      var prevBoxHigh = i >= 1 ? baseInd[i - 1].boxHigh : cur.boxHigh;
      var prevBoxLow = i >= 1 ? baseInd[i - 1].boxLow : cur.boxLow;
      var boxReleaseLong = !inDeadMidBox &&
                           (c.close > prevBoxHigh || (boxPosPct >= 0.78 && cur.bosBull)) &&
                           bodyRatio >= 0.45 &&
                           closeInTopThird &&
                           upperWickRatio <= 0.42;

      var boxReleaseShort = !inDeadMidBox &&
                            (c.close < prevBoxLow || (boxPosPct <= 0.22 && cur.bosBear)) &&
                            bodyRatio >= 0.45 &&
                            closeInBotThird &&
                            lowerWickRatio <= 0.42;

      // Molde C: Reload LPS (recuo estrutural acima do suporte 15m/1h retomando ignição com LSR favorável)
      var reloadLpsLong = !inDeadMidBox &&
                          surf1.emaTrend >= 2 &&
                          surf1.higherLow &&
                          c.low <= cur.ema21 * 1.003 &&
                          c.close > cur.ema9 &&
                          c.close > c.open &&
                          upperWickRatio <= 0.42;

      var reloadLpsyShort = !inDeadMidBox &&
                            surf1.emaTrend <= -2 &&
                            surf1.lowerHigh &&
                            c.high >= cur.ema21 * 0.997 &&
                            c.close < cur.ema9 &&
                            c.close < c.open &&
                            lowerWickRatio <= 0.42;

      // Bússola de Liquidez em Tempo Real
      var liqCompass = computeLiquidityCompass(
        c.close, cur.atr, cause1, surf1, walls, eqhEql, lsrVal, lsrTrend5m, oiTrend5m
      );

      // --- CAMADA 2: GATILHO SNIPER DE LARGADA (1m / 5m + Timeline) ---
      var hftIgnitionLong = (tpsRatio >= 1.38 || tradesLevel1m >= 1 || tlFlipBull) &&
                            (cvdNorm > -0.02 || closeInTopThird) &&
                            upperWickRatio <= 0.42;

      var hftIgnitionShort = (tpsRatio >= 1.38 || tradesLevel1m >= 1 || tlFlipBear) &&
                             (cvdNorm < 0.02 || closeInBotThird) &&
                             lowerWickRatio <= 0.42;

      // Dinheiro novo (OI) + Regra inteligente do LSR na largada (não exige LSR negativo no minuto zero, mas veta Trap)
      var oiNewMoneyLong = oiTrend5m > 0.15 || (oiAligned === null && volRatio >= 1.25 && cvdNorm > 0.08);
      var oiShortFuel = oiTrend5m > 0.15 || (lsrVal >= 1.80 && oiTrend5m < -0.25) || (oiAligned === null && volRatio >= 1.25 && cvdNorm < -0.08);

      var antiTrapLongOk = fundingRate < 0.00045 && lsrVal < 2.15 && cur.rsi <= 73;
      var antiTrapShortOk = fundingRate > -0.00065 && cur.rsi >= 27;
      var squeezeBoostLong = lsrTrend5m < -0.40;

      var expTurnLong = (expBtcFast > 0 || symbol === 'BTCUSDT') && (cur.exp > -0.05 || tlFlipBull) && (cur.emaTrend >= 0 || springSweepLong);
      var expTurnShort = (expBtcFast < 0 || symbol === 'BTCUSDT') && (cur.exp < 0.05 || tlFlipBear) && (cur.emaTrend <= 0 || utadSweepShort);

      // Stop estrutural candidato e validação do Corredor Livre >= 1.25R líquido pós-0,15%
      var rawStopLong = springSweepLong
        ? Math.min(c.low, prevLocalLow) - (0.20 * cur.atr)
        : Math.min(c.low - (0.25 * cur.atr), cur.swingLow - (0.15 * cur.atr));
      if (c.close - rawStopLong < cur.atr * 0.45) rawStopLong = c.close - (cur.atr * 0.85);
      if ((c.close - rawStopLong) / c.close > 0.085) rawStopLong = c.close * 0.925;

      var rawStopShort = utadSweepShort
        ? Math.max(c.high, prevLocalHigh) + (0.20 * cur.atr)
        : Math.max(c.high + (0.25 * cur.atr), cur.swingHigh + (0.15 * cur.atr));
      if (rawStopShort - c.close < cur.atr * 0.45) rawStopShort = c.close + (cur.atr * 0.85);
      if ((rawStopShort - c.close) / c.close > 0.085) rawStopShort = c.close * 1.075;

      var unitCost = c.close * ROUNDTRIP_COST;
      var netCorridorLongR = (Math.max(0, (liqCompass.highPool - c.close) - unitCost)) /
                             Math.max(1e-9, (c.close - rawStopLong) + unitCost);
      var netCorridorShortR = (Math.max(0, (c.close - liqCompass.lowPool) - unitCost)) /
                              Math.max(1e-9, (rawStopShort - c.close) + unitCost);

      var corridorOkLong = netCorridorLongR >= cfg.minNetCorridorR;
      var corridorOkShort = netCorridorShortR >= cfg.minNetCorridorR;

      var sniperCandidateLong = causeArmedLong &&
                                (springSweepLong || boxReleaseLong || reloadLpsLong) &&
                                expTurnLong &&
                                hftIgnitionLong &&
                                oiNewMoneyLong &&
                                antiTrapLongOk &&
                                corridorOkLong;

      var sniperCandidateShort = causeArmedShort &&
                                 (utadSweepShort || boxReleaseShort || reloadLpsyShort) &&
                                 expTurnShort &&
                                 hftIgnitionShort &&
                                 oiShortFuel &&
                                 antiTrapShortOk &&
                                 corridorOkShort;

      // --- CAMADA 4: SINAIS DE EXAUSTÃO RÁPIDA (ATIVADOS SOMENTE NA KILLZONE DE LIQUIDEZ) ---
      var exh1_absorptionLong = (tradesLevel1m >= 2 || tpsRatio >= 1.55) && (upperWickRatio > 0.42 || bodyRatio <= 0.22);
      var exh2_oiDropLong = oiTrend5m <= 0;
      var exh3_retailEuphoriaLong = (lsrTrend5m > 0.45 || lsrVal >= 2.05) && cur.rsi >= 73;
      var exh4_microBreakLong = (cur.emaTrend <= -2 || tlFlipBear) && cvdNorm < 0;
      var exhaustionSignalsLong = (exh1_absorptionLong ? 1 : 0) + (exh2_oiDropLong ? 1 : 0) +
                                  (exh3_retailEuphoriaLong ? 1 : 0) + (exh4_microBreakLong ? 1 : 0);

      var exh1_absorptionShort = (tradesLevel1m >= 2 || tpsRatio >= 1.55) && (lowerWickRatio > 0.42 || bodyRatio <= 0.22);
      var exh2_oiDropShort = oiTrend5m <= 0 && lsrTrend5m < -0.3;
      var exh3_retailPanicShort = lsrTrend5m < -0.55 && cur.rsi <= 27;
      var exh4_microBreakShort = (cur.emaTrend >= 2 || tlFlipBull) && cvdNorm > 0;
      var exhaustionSignalsShort = (exh1_absorptionShort ? 1 : 0) + (exh2_oiDropShort ? 1 : 0) +
                                   (exh3_retailPanicShort ? 1 : 0) + (exh4_microBreakShort ? 1 : 0);

      var rowObj = {
        idx: i,
        time: c.time,
        openTime: c.openTime,
        closeTime: closeMs,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        atr: cur.atr,
        rsi: cur.rsi,
        ema9: cur.ema9,
        ema21: cur.ema21,
        emaTrendFast: cur.emaTrend,
        expFast: cur.exp,
        expBtcFast: expBtcFast,
        expBtcMacro: expBtcMacro,
        hlVsBtc: hlVsBtc,
        btcFavorsLong: btcFavorsLong,
        btcFavorsShort: btcFavorsShort,
        oiTrend5m: oiTrend5m,
        lsrVal: lsrVal,
        lsrTrend5m: lsrTrend5m,
        fundingRate: fundingRate,
        tpsRatio: tpsRatio,
        tradesLevel1m: tradesLevel1m,
        tlFlipBull: tlFlipBull,
        tlFlipBear: tlFlipBear,
        volRatio: volRatio,
        cvdNorm: cvdNorm,
        cvd4vNorm: cvd4vNorm,
        priceChange4v: altRet4,
        upperWickRatio: upperWickRatio,
        lowerWickRatio: lowerWickRatio,
        closeInTopThird: closeInTopThird,
        closeInBotThird: closeInBotThird,
        macroRangeLevel: macroRangeLevel,
        macroBoxHigh: macroBoxHigh,
        macroBoxLow: macroBoxLow,
        boxPosPct: boxPosPct,
        inDeadMidBox: inDeadMidBox,
        causeArmedLong: causeArmedLong,
        causeArmedShort: causeArmedShort,
        springSweepLong: springSweepLong,
        utadSweepShort: utadSweepShort,
        boxReleaseLong: boxReleaseLong,
        boxReleaseShort: boxReleaseShort,
        reloadLpsLong: reloadLpsLong,
        reloadLpsyShort: reloadLpsyShort,
        sniperCandidateLong: sniperCandidateLong,
        sniperCandidateShort: sniperCandidateShort,
        squeezeBoostLong: squeezeBoostLong,
        rawStopLong: rawStopLong,
        rawStopShort: rawStopShort,
        netCorridorLongR: Number(netCorridorLongR.toFixed(2)),
        netCorridorShortR: Number(netCorridorShortR.toFixed(2)),
        liqCompass: liqCompass,
        surfHtf: {
          closeTime: surf1.closeTime,
          swingLow: surf1.swingLow,
          swingHigh: surf1.swingHigh,
          higherLow: surf1.higherLow,
          lowerHigh: surf1.lowerHigh,
          bosBull: surf1.bosBull,
          bosBear: surf1.bosBear,
          emaTrend: surf1.emaTrend,
          atr: surf1.atr
        },
        exhaustionSignalsLong: exhaustionSignalsLong,
        exhaustionSignalsShort: exhaustionSignalsShort,
        vec16: null,
        routeLong: null,
        routeShort: null
      };

      rowObj.vec16 = buildCanonicalVec16(rowObj);
      rows[i] = rowObj;
    }

    // Split cronológico 70% In-Sample / 30% Out-of-Sample para o Roteador Forense
    var splitIdx = Math.max(20, Math.floor(rows.length * 0.70));
    var minedIsRoots = mineInSampleWinningRoots(rows, splitIdx);

    for (var m = 0; m < rows.length; m++) {
      var rw = rows[m];
      if (rw.sniperCandidateLong || m === rows.length - 1) {
        rw.routeLong = routeSignalByForensicVault(rw, 'LONG', minedIsRoots, cfg.minSimilarity);
      }
      if (rw.sniperCandidateShort || m === rows.length - 1) {
        rw.routeShort = routeSignalByForensicVault(rw, 'SHORT', minedIsRoots, cfg.minSimilarity);
      }
    }

    return {
      ok: true,
      symbol: symbol,
      layers: layers,
      splitIdx: splitIdx,
      minedRootsCount: minedIsRoots.length,
      rows: rows
    };
  }

  /* =========================================================================
   * 9. SIMULADOR DA MÁQUINA DE ESTADOS FRACTAL (ENTRADA CURTA / SURF LONGO / SAÍDA LIQ)
   * ========================================================================= */
  function matchesForcedMold(row, side, forceMoldId, routedMoldId) {
    if (!forceMoldId || forceMoldId === 'FRACTAL_MTF_ROUTER_AUTO') return true;
    if (forceMoldId === 'FRACTAL_MOLDE_A_SPRING') {
      return side === 'LONG' ? row.springSweepLong : row.utadSweepShort;
    }
    if (forceMoldId === 'FRACTAL_MOLDE_B_IGNICAO') {
      return side === 'LONG' ? row.boxReleaseLong : row.boxReleaseShort;
    }
    if (forceMoldId === 'FRACTAL_MOLDE_C_RELOAD') {
      return side === 'LONG' ? row.reloadLpsLong : row.reloadLpsyShort;
    }
    return routedMoldId === forceMoldId;
  }

  function simulateFractalStateMachine(matrix, runCfg, forceStrategyId) {
    var cfg = STATE.cfg;
    var rows = (matrix && matrix.rows) || [];
    var splitIdx = matrix ? matrix.splitIdx : Math.floor(rows.length * 0.70);

    var leverage = clamp(num(runCfg && runCfg.leverage, 10), 1, 50);
    var stopMode = (runCfg && runCfg.stopMode) || 'STRUCTURAL'; // STRUCTURAL | MARGIN_100 | FIXED_PCT
    var stopFixedPct = clamp(num(runCfg && runCfg.stopFixedPct, 2.5), 0.25, 50) / 100;
    var beTriggerPct = num(runCfg && runCfg.beTriggerPct, 0); // ex: 5 = +5% ROE ou preço conforme motor
    var costRate = clamp(num(runCfg && runCfg.totalCostPct, 0.15) / 100, 0.0005, 0.01);
    var partialWeight = clamp(num(cfg.partialAtBePct, 0.25), 0, 0.75);

    var trades = [];
    var equityCurve = [];
    var cumNetRoe = 0;
    var peakRoe = 0;
    var maxDdPct = 0;
    var pos = null;

    for (var i = 16; i < rows.length; i++) {
      var r = rows[i];

      // 1. GESTÃO DE POSIÇÃO ABERTA (CAMADAS 3 E 4)
      if (pos !== null) {
        var isLong = pos.side === 'LONG';
        var hitStop = isLong ? (r.low <= pos.activeStop) : (r.high >= pos.activeStop);

        if (hitStop) {
          var stopExitPrice = pos.activeStop;
          var remLegGross = isLong
            ? ((stopExitPrice - pos.entry) / pos.entry)
            : ((pos.entry - stopExitPrice) / pos.entry);
          var remLegNet = remLegGross - costRate;
          var totalUnlevNet = (pos.realizedNetFrac) + (pos.remWeight * remLegNet);
          var tradeRoePct = clamp(totalUnlevNet * 100 * leverage, -100, 2000);

          pos.exitIdx = i;
          pos.exitTime = r.time;
          pos.exit = stopExitPrice;
          pos.exitPrice = stopExitPrice;
          pos.finalStop = pos.activeStop;
          pos.exitReason = pos.beLocked
            ? (pos.stairSteps > 0 ? 'ESCADA_15M_LUCRO' : 'BREAK_EVEN_0X0')
            : (stopMode === 'MARGIN_100' ? 'STOP_100_MARGEM' : 'STOP_TECNICO');
          pos.netPct = Number((totalUnlevNet * 100).toFixed(3));
          pos.roePct = Number(tradeRoePct.toFixed(2));
          pos.pnlPct = pos.roePct;
          pos.win = totalUnlevNet > 0;
          pos.liqFavorabilityExit = isLong ? r.liqCompass.fLiqLong : r.liqCompass.fLiqShort;
          trades.push(pos);
          cumNetRoe += pos.roePct;
          if (cumNetRoe > peakRoe) peakRoe = cumNetRoe;
          if (peakRoe - cumNetRoe > maxDdPct) maxDdPct = peakRoe - cumNetRoe;
          pos = null;
        } else {
          // Atualiza MFE / MAE
          var favMove = isLong ? ((r.high - pos.entry) / pos.entry) : ((pos.entry - r.low) / pos.entry);
          var advMove = isLong ? ((pos.entry - r.low) / pos.entry) : ((r.high - pos.entry) / pos.entry);
          if (favMove * 100 > pos.mfePct) pos.mfePct = Number((favMove * 100).toFixed(2));
          if (advMove * 100 > pos.maePct) pos.maePct = Number((advMove * 100).toFixed(2));

          // Checa Defesa Inicial (0x0 Real Pós-Custos + Parcial 25%)
          var beReached = false;
          if (!pos.beLocked) {
            var hitLiq1 = isLong ? (r.high >= pos.liq1) : (r.low <= pos.liq1);
            var hitCustomBe = false;
            if (beTriggerPct > 0) {
              // Compatível tanto com gatilho ROE% (ex: +5% ROE em 10x = +0,5% preço) quanto movimento direto
              var reqMove = beTriggerPct >= 3 && leverage >= 5 ? ((beTriggerPct / leverage) / 100) : (beTriggerPct / 100);
              hitCustomBe = favMove >= Math.max(costRate * 1.4, reqMove);
            }
            if (hitLiq1 || hitCustomBe) beReached = true;
          }

          if (beReached && !pos.beLocked) {
            var partialFill = isLong
              ? Math.min(r.high, Math.max(pos.liq1, pos.entry * (1 + costRate * 1.5)))
              : Math.max(r.low, Math.min(pos.liq1, pos.entry * (1 - costRate * 1.5)));
            var partGross = isLong ? ((partialFill - pos.entry) / pos.entry) : ((pos.entry - partialFill) / pos.entry);
            var partNet = Math.max(0, partGross - costRate);
            pos.realizedNetFrac += partialWeight * partNet;
            pos.remWeight = 1 - partialWeight;
            pos.partialDone = partialWeight > 0;
            pos.beLocked = true;
            pos.activeStop = isLong
              ? Math.max(pos.activeStop, pos.entry * (1 + costRate + 0.0001))
              : Math.min(pos.activeStop, pos.entry * (1 - costRate - 0.0001));
          }

          // CAMADA 3: Escada Estrutural pelo 15m/HTF (NUNCA sobe no ruído de 1m/5m)
          if (pos.beLocked && r.surfHtf.closeTime > pos.lastHtfCloseSeen) {
            pos.lastHtfCloseSeen = r.surfHtf.closeTime;
            if (isLong && r.surfHtf.bosBull && r.surfHtf.higherLow) {
              var candidateStepL = r.surfHtf.swingLow - (cfg.stairAtrBuffer * r.surfHtf.atr);
              if (candidateStepL > pos.activeStop && candidateStepL < r.close * 0.9985) {
                pos.activeStop = candidateStepL;
                pos.stairSteps += 1;
              }
            } else if (!isLong && r.surfHtf.bosBear && r.surfHtf.lowerHigh) {
              var candidateStepS = r.surfHtf.swingHigh + (cfg.stairAtrBuffer * r.surfHtf.atr);
              if (candidateStepS < pos.activeStop && candidateStepS > r.close * 1.0015) {
                pos.activeStop = candidateStepS;
                pos.stairSteps += 1;
              }
            }
          }

          // Checagem de Transição para CAMADA 4 (KILLZONE_EXIT na Liquidez ou Vácuo)
          var fLiqSide = isLong ? r.liqCompass.fLiqLong : r.liqCompass.fLiqShort;
          var sweptPool = isLong
            ? (r.high >= pos.targetPool * 0.999)
            : (r.low <= pos.targetPool * 1.001);
          if (sweptPool) pos.poolSweptOnce = true;

          var inKillzone = pos.poolSweptOnce || (pos.beLocked && fLiqSide < cfg.liqVacuumExitRatio);
          pos.state = inKillzone ? STATES.KILLZONE_EXIT : STATES.SURFING_15M_1H;

          var shouldCloseNow = false;
          var closeReason = '';

          if (inKillzone) {
            // Na Killzone de Liquidez, o gráfico rápido (5m/1m) recupera autoridade imediata!
            var exhCount = isLong ? r.exhaustionSignalsLong : r.exhaustionSignalsShort;
            if (exhCount >= cfg.exitSignalsRequired) {
              shouldCloseNow = true;
              closeReason = 'KILLZONE_LIQ_EXAUSTAO_' + exhCount + 'DE4';
            }
          } else {
            // Fora da Killzone, 1m/5m é PROIBIDO de fechar: só encerra em CHoCH estrutural confirmado do 15m + queda de OI
            var htfChochAgainst = isLong
              ? (r.close < r.surfHtf.swingLow && r.surfHtf.emaTrend < 0 && r.oiTrend5m <= 0)
              : (r.close > r.surfHtf.swingHigh && r.surfHtf.emaTrend > 0 && r.oiTrend5m <= 0);
            if (htfChochAgainst && i > pos.entryIdx + 3) {
              shouldCloseNow = true;
              closeReason = 'CHOCH_ESTRUTURAL_HTF';
            }
          }

          if (shouldCloseNow) {
            var clPrice = r.close;
            var remG = isLong ? ((clPrice - pos.entry) / pos.entry) : ((pos.entry - clPrice) / pos.entry);
            var remN = remG - costRate;
            var totNet = pos.realizedNetFrac + (pos.remWeight * remN);
            var finRoe = clamp(totNet * 100 * leverage, -100, 2000);

            pos.exitIdx = i;
            pos.exitTime = r.time;
            pos.exit = clPrice;
            pos.exitPrice = clPrice;
            pos.finalStop = pos.activeStop;
            pos.exitReason = closeReason;
            pos.netPct = Number((totNet * 100).toFixed(3));
            pos.roePct = Number(finRoe.toFixed(2));
            pos.pnlPct = pos.roePct;
            pos.win = totNet > 0;
            pos.liqFavorabilityExit = fLiqSide;
            trades.push(pos);
            cumNetRoe += pos.roePct;
            if (cumNetRoe > peakRoe) peakRoe = cumNetRoe;
            if (peakRoe - cumNetRoe > maxDdPct) maxDdPct = peakRoe - cumNetRoe;
            pos = null;
          }
        }
      }

      // 2. BUSCA DE NOVA ENTRADA SNIPER (CAMADAS 0, 1 E 2) QUANDO SEM POSIÇÃO
      if (pos === null && i < rows.length - 1) {
        var pickSide = null;
        var pickRoute = null;

        var longOk = r.sniperCandidateLong && r.routeLong && r.routeLong.approved &&
                     matchesForcedMold(r, 'LONG', forceStrategyId, r.routeLong.moldId);
        var shortOk = r.sniperCandidateShort && r.routeShort && r.routeShort.approved &&
                      matchesForcedMold(r, 'SHORT', forceStrategyId, r.routeShort.moldId);

        if (longOk && shortOk) {
          pickSide = r.routeLong.similarity >= r.routeShort.similarity ? 'LONG' : 'SHORT';
          pickRoute = pickSide === 'LONG' ? r.routeLong : r.routeShort;
        } else if (longOk) {
          pickSide = 'LONG';
          pickRoute = r.routeLong;
        } else if (shortOk) {
          pickSide = 'SHORT';
          pickRoute = r.routeShort;
        }

        if (pickSide !== null) {
          var entryP = r.close;
          var initStop;
          if (stopMode === 'MARGIN_100') {
            var liqDist = Math.max(0.004, (0.985 / leverage));
            initStop = pickSide === 'LONG' ? entryP * (1 - liqDist) : entryP * (1 + liqDist);
          } else if (stopMode === 'FIXED_PCT') {
            initStop = pickSide === 'LONG' ? entryP * (1 - stopFixedPct) : entryP * (1 + stopFixedPct);
          } else {
            initStop = pickSide === 'LONG' ? r.rawStopLong : r.rawStopShort;
          }

          var techRisk = Math.abs(entryP - initStop);
          var liq1P = pickSide === 'LONG'
            ? entryP + Math.max(techRisk * cfg.beTriggerR, entryP * (costRate * 2.2))
            : entryP - Math.max(techRisk * cfg.beTriggerR, entryP * (costRate * 2.2));
          var poolTarget = pickSide === 'LONG'
            ? Math.max(r.liqCompass.highPool, liq1P + techRisk * 0.8)
            : Math.min(r.liqCompass.lowPool, liq1P - techRisk * 0.8);

          var moldMeta = MOLDS[pickRoute.moldId] || MOLDS.MOLDE_B_IGNICAO_CAIXA;

          pos = {
            idx: i,
            entryIdx: i,
            exitIdx: null,
            time: r.time,
            entryTime: r.time,
            exitTime: null,
            side: pickSide,
            dir: pickSide === 'LONG' ? 1 : -1,
            state: STATES.SURFING_15M_1H,
            moldId: moldMeta.id,
            moldLabel: moldMeta.shortName,
            similarity: pickRoute.similarity,
            entry: entryP,
            entryPrice: entryP,
            initialStop: initStop,
            stop: initStop,
            activeStop: initStop,
            finalStop: initStop,
            liq1: liq1P,
            liq2: poolTarget,
            target: poolTarget,
            targetPool: poolTarget,
            beLocked: false,
            partialDone: false,
            poolSweptOnce: false,
            realizedNetFrac: 0,
            remWeight: 1.0,
            stairSteps: 0,
            lastHtfCloseSeen: r.surfHtf.closeTime,
            liqFavorabilityEntry: pickSide === 'LONG' ? r.liqCompass.fLiqLong : r.liqCompass.fLiqShort,
            liqFavorabilityExit: null,
            mfePct: 0,
            maePct: 0,
            inOos: i >= splitIdx,
            vec16: r.vec16
          };
        }
      }

      equityCurve.push({
        idx: i,
        time: r.time,
        equityPct: Number(cumNetRoe.toFixed(2)),
        inOos: i >= splitIdx
      });
    }

    // Estatísticas completas In-Sample (70%) e Out-of-Sample (30% Cego)
    var wins = 0;
    var grossWinSum = 0;
    var grossLossSum = 0;
    var isTrades = 0, isWins = 0, isReturn = 0;
    var oosTrades = 0, oosWins = 0, oosReturn = 0;

    for (var ti = 0; ti < trades.length; ti++) {
      var trd = trades[ti];
      if (trd.win) {
        wins++;
        grossWinSum += Math.max(0, trd.roePct);
      } else {
        grossLossSum += Math.abs(Math.min(0, trd.roePct));
      }
      if (trd.inOos) {
        oosTrades++;
        if (trd.win) oosWins++;
        oosReturn += trd.roePct;
      } else {
        isTrades++;
        if (trd.win) isWins++;
        isReturn += trd.roePct;
      }
    }

    var totalCount = trades.length;
    var winRate = totalCount > 0 ? Number(((wins / totalCount) * 100).toFixed(1)) : 0;
    var isWinRate = isTrades > 0 ? Number(((isWins / isTrades) * 100).toFixed(1)) : 0;
    var oosWinRate = oosTrades > 0 ? Number(((oosWins / oosTrades) * 100).toFixed(1)) : (totalCount > 0 ? winRate : 0);
    var profitFactor = grossLossSum > 0 ? Number((grossWinSum / grossLossSum).toFixed(2)) : (grossWinSum > 0 ? 9.99 : 0);
    var expectancyPct = totalCount > 0 ? Number((cumNetRoe / totalCount).toFixed(2)) : 0;

    // Score anti-overfitting (penaliza amostra de 1 único trade e premia consistência no Teste Cego OOS)
    var samplePenalty = totalCount === 0 ? -60 : (totalCount === 1 ? -22 : (totalCount === 2 ? -8 : Math.min(14, totalCount * 1.4)));
    var score = totalCount === 0 ? 0 : clamp(
      (winRate * 0.36) +
      (oosWinRate * 0.34) +
      (Math.min(4.0, profitFactor) * 7.5) +
      samplePenalty -
      (maxDdPct * 0.18),
      0, 99
    );

    var stratMeta = getStrategyMeta(forceStrategyId);

    return {
      id: stratMeta.id,
      strategyId: stratMeta.id,
      name: stratMeta.name,
      label: stratMeta.name,
      surfId: 'SURF_FRACTAL_LIQ_COMPASS',
      surfName: '🧭 Surf Fractal 15m/1h + Bússola Liquidez 5m/1m',
      category: 'FRACTAL_MTF',
      layers: matrix.layers,
      splitIdx: splitIdx,
      trades: trades,
      totalTrades: totalCount,
      tradesCount: totalCount,
      wins: wins,
      losses: totalCount - wins,
      winRate: winRate,
      isWinRate: isWinRate,
      oosWinRate: oosWinRate,
      profitFactor: profitFactor,
      netReturnPct: Number(cumNetRoe.toFixed(2)),
      totalRoePct: Number(cumNetRoe.toFixed(2)),
      expectancyPct: expectancyPct,
      maxDrawdownPct: Number(maxDdPct.toFixed(2)),
      score: Number(score.toFixed(1)),
      openPosition: pos,
      equityCurve: equityCurve,
      inSample: {
        trades: isTrades,
        wins: isWins,
        winRate: isWinRate,
        netReturnPct: Number(isReturn.toFixed(2))
      },
      outOfSample: {
        trades: oosTrades,
        wins: oosWins,
        winRate: oosWinRate,
        netReturnPct: Number(oosReturn.toFixed(2))
      }
    };
  }

  function getStrategyMeta(strategyId) {
    if (strategyId === 'FRACTAL_MOLDE_A_SPRING') {
      return { id: 'FRACTAL_MOLDE_A_SPRING', name: '🧭 Fractal Molde A: Spring / Sweep Liquidez' };
    }
    if (strategyId === 'FRACTAL_MOLDE_B_IGNICAO') {
      return { id: 'FRACTAL_MOLDE_B_IGNICAO', name: '🧭 Fractal Molde B: Ignição Caixa R3-R5' };
    }
    if (strategyId === 'FRACTAL_MOLDE_C_RELOAD') {
      return { id: 'FRACTAL_MOLDE_C_RELOAD', name: '🧭 Fractal Molde C: Reload LPS 15m/1h' };
    }
    return { id: 'FRACTAL_MTF_ROUTER_AUTO', name: '🧭 Fractal MTF + Roteador Forense 16D (3 Moldes)' };
  }

  /* =========================================================================
   * 10. DIAGNÓSTICO AO VIVO DA ÚLTIMA VELA & PLANO DETERMINÍSTICO PÓS-0,15%
   * ========================================================================= */
  function buildLiveFractalStatus(matrix, simResult, runCfg) {
    var rows = (matrix && matrix.rows) || [];
    if (!rows.length) return null;
    var last = rows[rows.length - 1];
    var layers = matrix.layers;
    var leverage = clamp(num(runCfg && runCfg.leverage, 10), 1, 50);

    var preferLong = true;
    if (last.sniperCandidateShort && !last.sniperCandidateLong) preferLong = false;
    else if (!last.causeArmedLong && last.causeArmedShort) preferLong = false;
    else if (last.liqCompass.fLiqLong < 0.85 && last.expBtcFast < 0) preferLong = false;

    var side = preferLong ? 'LONG' : 'SHORT';
    var route = preferLong
      ? (last.routeLong || routeSignalByForensicVault(last, 'LONG', [], STATE.cfg.minSimilarity))
      : (last.routeShort || routeSignalByForensicVault(last, 'SHORT', [], STATE.cfg.minSimilarity));

    var entry = last.close;
    var stop = preferLong ? last.rawStopLong : last.rawStopShort;
    var techRisk = Math.abs(entry - stop);
    var costUnit = entry * ROUNDTRIP_COST;
    var liq1 = preferLong
      ? entry + Math.max(techRisk * STATE.cfg.beTriggerR, costUnit * 2.2)
      : entry - Math.max(techRisk * STATE.cfg.beTriggerR, costUnit * 2.2);
    var targetPool = preferLong ? last.liqCompass.highPool : last.liqCompass.lowPool;
    var targetMacro = preferLong ? last.liqCompass.macroHighPool : last.liqCompass.macroLowPool;
    var finalTarget = preferLong
      ? Math.max(targetPool, targetMacro, liq1 + techRisk)
      : Math.min(targetPool, targetMacro, liq1 - techRisk);

    var netRR = (Math.max(0, Math.abs(finalTarget - entry) - costUnit)) / Math.max(1e-9, techRisk + costUnit);

    var stateNow = STATES.IDLE;
    var actionVerdict = 'AGUARDAR CAUSA MACRO';
    var semanticLevel = 'neutral'; // great | good | neutral | warn | bad

    if (simResult && simResult.openPosition) {
      stateNow = simResult.openPosition.state;
      if (stateNow === STATES.KILLZONE_EXIT) {
        actionVerdict = '🎯 KILLZONE LIQUIDEZ ATIVA (' + layers.exitTf + ' Pronto p/ Realizar)';
        semanticLevel = 'warn';
      } else {
        actionVerdict = '🏄 SURFANDO ' + layers.surfPrimary + '/' + layers.surfSecondary + ' (Ruído Curto Bloqueado)';
        semanticLevel = 'great';
      }
    } else if (route && route.trapVeto) {
      stateNow = STATES.IDLE;
      actionVerdict = '⛔ VETO ANTI-TRAP 16D (Armadilha Detectada)';
      semanticLevel = 'bad';
    } else if ((preferLong && last.sniperCandidateLong && route.approved) ||
               (!preferLong && last.sniperCandidateShort && route.approved)) {
      stateNow = STATES.ENTRY_TRIGGERED;
      var mMeta = MOLDS[route.moldId] || MOLDS.MOLDE_B_IGNICAO_CAIXA;
      actionVerdict = '🚀 GATILHO SNIPER ' + side + ' • ' + mMeta.shortName + ' (Sim ' + Math.round(route.similarity * 100) + '%)';
      semanticLevel = 'great';
    } else if ((preferLong && last.causeArmedLong) || (!preferLong && last.causeArmedShort)) {
      stateNow = STATES.MACRO_CAUSE_ARMED;
      actionVerdict = last.inDeadMidBox
        ? '📦 CAUSA ' + layers.causePrimary + '/' + layers.causeSecondary + ' ARMADA (Aguardar Saída do Meio da Caixa)'
        : '⚡ BORDA DA CAIXA ' + layers.causePrimary + ' (Aguardando Virada ' + layers.entryTf + ' + OI/TPS)';
      semanticLevel = last.inDeadMidBox ? 'warn' : 'good';
    }

    var report = {
      symbol: matrix.symbol,
      layers: layers,
      state: stateNow,
      semanticLevel: semanticLevel,
      verdict: actionVerdict,
      side: side,
      moldId: route ? route.moldId : 'MOLDE_B_IGNICAO_CAIXA',
      moldLabel: (MOLDS[route ? route.moldId : 'MOLDE_B_IGNICAO_CAIXA'] || MOLDS.MOLDE_B_IGNICAO_CAIXA).shortName,
      similarity: route ? route.similarity : 0,
      trapVeto: route ? route.trapVeto : false,
      macroRangeLevel: last.macroRangeLevel,
      macroBoxHigh: last.macroBoxHigh,
      macroBoxLow: last.macroBoxLow,
      inDeadMidBox: last.inDeadMidBox,
      liqCompass: last.liqCompass,
      plan: {
        symbol: matrix.symbol,
        tf: layers.baseTf,
        side: side,
        entry: Number(fmtPrice(entry)),
        stop: Number(fmtPrice(stop)),
        liq1: Number(fmtPrice(liq1)),
        liq2: Number(fmtPrice(targetPool)),
        target: Number(fmtPrice(finalTarget)),
        netRR: Number(netRR.toFixed(2)),
        leverage: leverage,
        beTriggerPct: num(runCfg && runCfg.beTriggerPct, 5),
        partialPct: Math.round(STATE.cfg.partialAtBePct * 100)
      }
    };

    STATE.lastLiveReport = report;
    return report;
  }

  // Equação determinística inviolável: Q = (Capital * Risco%) / (|Pe - Ps| + Pe * 0.0015)
  function stageFractalOrderToPaperBot(planInput, symbolInput, tfInput, capitalUsd, riskPct) {
    var plan = planInput || (STATE.lastLiveReport && STATE.lastLiveReport.plan);
    if (!plan || !plan.entry || !plan.stop) return null;

    var cap = Math.max(10, num(capitalUsd, 1000));
    var rFrac = clamp(num(riskPct, 0.005), 0.001, 0.05); // padrão 0,5% da banca
    var unitRisk = Math.abs(plan.entry - plan.stop) + (plan.entry * ROUNDTRIP_COST);
    if (unitRisk <= 0) return null;

    var rawQty = (cap * rFrac) / unitRisk;
    var maxCapQty = (cap * 3.0) / plan.entry; // teto nocional 3.0x do Guardião de Risco
    var finalQty = Number(Math.min(rawQty, maxCapQty).toFixed(4));

    var orderPayload = {
      symbol: normalizeSymbol(symbolInput || plan.symbol),
      tf: normalizeTf(tfInput || plan.tf || '5m'),
      side: plan.side || 'LONG',
      entry: plan.entry,
      stop: plan.stop,
      liq1: plan.liq1,
      liq2: plan.liq2 || plan.target,
      target: plan.target,
      leverage: clamp(num(plan.leverage, 10), 1, 20),
      stopMode: plan.stopMode || 'STRUCTURAL',
      beTriggerPct: num(plan.beTriggerPct, 5),
      partialAtBePct: STATE.cfg.partialAtBePct,
      engine: 'FRACTAL_MTF_V1',
      qty: finalQty,
      ts: Date.now()
    };

    safeSetStorage(PENDING_ORDER_KEY, orderPayload);
    dispatchCustom('eq5:fractal-order-staged', orderPayload);
    return orderPayload;
  }

  /* =========================================================================
   * 11. TRIAGEM TOP 10 -> TOP 3 PARA O SCANNER E ROBÔ EM TEMPO REAL
   * ========================================================================= */
  function rankTop10ToTop3(coinsInput) {
    var map = coinsInput || STATE.eassetsCoins || {};
    if (map.coins && typeof map.coins === 'object') map = map.coins;
    else if (map.data && typeof map.data === 'object') map = map.data;

    var scored = [];
    for (var rawSym in map) {
      if (!Object.prototype.hasOwnProperty.call(map, rawSym)) continue;
      var sym = normalizeSymbol(rawSym);
      if (!sym || sym === 'BTCUSDT') continue;
      var d = map[rawSym];
      if (!d || typeof d !== 'object') continue;

      var price = num(d.price !== undefined ? d.price : d['price:1m'], 0);
      if (price <= 0) continue;

      var r1h = num(d['range_level:1h'], 0);
      var r4h = num(d['range_level:4h'], 0);
      var r15m = num(d['range_level:15m'], 0);
      var macroRange = Math.max(r1h, r4h, r15m);

      var expBtc1m = num(d['exp_btc:1m'], 0);
      var expBtc5m = num(d['exp_btc:5m'], 0);
      var expBtc1h = num(d['exp_btc:1h'], 0);
      var oi5m = num(d['oi_trend:5m'], 0);
      var lsr = num(d['lsr:5m'], 1.2);
      var lsrTrend = num(d['lsr_trend:5m'], 0);
      var tps1m = num(d['trades_second:1m'], 0);
      var tps5m = Math.max(0.3, num(d['trades_second:5m'], 1));
      var tpsAccel = tps1m / tps5m;
      var trdLvl = num(d['trades_level:1m'], 0);
      var rsi5m = num(d['rsi:5m'], 50);

      // Score de Causa Macro + Despertar HFT + Dinheiro Novo (OI) + Anti-Trap
      var preScore =
        (macroRange * 13) +
        (expBtc5m > 0 && expBtc1h >= 0 ? 18 : 0) +
        (expBtc1m > expBtc5m && expBtc1m > 0 ? 10 : 0) +
        (oi5m > 0.25 ? 18 : (oi5m < -0.5 ? -10 : 0)) +
        (lsrTrend < -0.35 ? 14 : 0) +
        (lsr >= 2.15 ? -22 : 0) +
        (Math.min(3.0, tpsAccel) * 9) +
        (trdLvl * 7) +
        (rsi5m > 74 ? -25 : (rsi5m >= 48 && rsi5m <= 68 ? 10 : 0));

      scored.push({
        symbol: sym,
        price: price,
        macroRange: macroRange,
        expBtc5m: expBtc5m,
        expBtc1h: expBtc1h,
        oiTrend5m: oi5m,
        lsr5m: lsr,
        lsrTrend5m: lsrTrend,
        tpsAccel: Number(tpsAccel.toFixed(2)),
        tradesLevel1m: trdLvl,
        rsi5m: rsi5m,
        preScore: Number(preScore.toFixed(1))
      });
    }

    scored.sort(function (a, b) { return b.preScore - a.preScore; });
    var top10 = scored.slice(0, 10);
    var top3 = top10.slice(0, 3);
    return { top10: top10, top3: top3, ts: Date.now() };
  }

  /* =========================================================================
   * 12. INTEGRAÇÃO COM SUPERGRÁFICO (chart.html) & MOTOR CENTRAL (backtest-engine.js)
   * ========================================================================= */
  function publishChartMarkers(simResult, matrix) {
    if (typeof window === 'undefined') return;
    if (!simResult || !Array.isArray(simResult.trades) || !matrix || !matrix.rows) return;

    var markers = [];
    var maxTradesPlot = simResult.trades.slice(-35);
    for (var i = 0; i < maxTradesPlot.length; i++) {
      var tr = maxTradesPlot[i];
      var shortBadge = tr.moldId === 'MOLDE_A_SPRING_SWEEP' ? '🌱A'
        : (tr.moldId === 'MOLDE_B_IGNICAO_CAIXA' ? '🚀B' : '🔄C');

      markers.push({
        time: tr.entryTime,
        position: tr.side === 'LONG' ? 'belowBar' : 'aboveBar',
        color: tr.side === 'LONG' ? '#00ff88' : '#ff1e42',
        shape: tr.side === 'LONG' ? 'arrowUp' : 'arrowDown',
        text: shortBadge + ' ' + tr.side + ' (' + Math.round(tr.similarity * 100) + '%)'
      });

      if (tr.exitTime) {
        markers.push({
          time: tr.exitTime,
          position: tr.side === 'LONG' ? 'aboveBar' : 'belowBar',
          color: tr.win ? '#22c55e' : '#f97316',
          shape: 'circle',
          text: (tr.exitReason && tr.exitReason.indexOf('KILLZONE') === 0 ? '🎯LIQ ' : '🪜 ') +
                (tr.roePct >= 0 ? '+' : '') + tr.roePct + '%'
        });
      }
    }

    markers.sort(function (a, b) { return a.time - b.time; });
    try {
      window.__EQ_WYCKOFF_LIQ_MARKERS__ = markers;
      if (typeof window.__EQ_REFRESH_MERGED_MARKERS__ === 'function') {
        window.__EQ_REFRESH_MERGED_MARKERS__();
      }
    } catch (_) {}
  }

  function augmentOptimizationResult(origRes, ctx) {
    if (!STATE.cfg.enabled || !ctx || !Array.isArray(ctx.candles) || ctx.candles.length < 25) {
      return origRes;
    }
    try {
      var matrix = buildFractalMatrix(ctx, STATE.cfg);
      if (!matrix.ok) return origRes;

      var runCfg = (ctx && ctx.config) || {};
      var autoSim = simulateFractalStateMachine(matrix, runCfg, 'FRACTAL_MTF_ROUTER_AUTO');
      var moldASim = simulateFractalStateMachine(matrix, runCfg, 'FRACTAL_MOLDE_A_SPRING');
      var moldBSim = simulateFractalStateMachine(matrix, runCfg, 'FRACTAL_MOLDE_B_IGNICAO');
      var moldCSim = simulateFractalStateMachine(matrix, runCfg, 'FRACTAL_MOLDE_C_RELOAD');

      var fractalVariants = [autoSim, moldASim, moldBSim, moldCSim];
      var liveFractal = buildLiveFractalStatus(matrix, autoSim, runCfg);

      if (!origRes || typeof origRes !== 'object') {
        origRes = {
          ok: true,
          symbol: matrix.symbol,
          tf: matrix.layers.baseTf,
          features: matrix.rows,
          strategies: fractalVariants,
          best: autoSim,
          liveStatus: liveFractal
        };
      } else {
        if (!Array.isArray(origRes.strategies)) origRes.strategies = [];
        // Remove duplicatas anteriores se reexecutado
        origRes.strategies = origRes.strategies.filter(function (s) {
          return !s || s.category !== 'FRACTAL_MTF';
        });
        for (var v = 0; v < fractalVariants.length; v++) {
          origRes.strategies.unshift(fractalVariants[v]);
        }

        var forcedId = ctx.forceStrategyId || '';
        if (forcedId && forcedId.indexOf('FRACTAL_') === 0) {
          for (var f = 0; f < fractalVariants.length; f++) {
            if (fractalVariants[f].id === forcedId) {
              origRes.best = fractalVariants[f];
              break;
            }
          }
        } else if (STATE.cfg.promoteAsBestWhenViable && autoSim.totalTrades >= 2) {
          var prevBest = origRes.best;
          // Substitui campeões ilusórios (ex: 1 único trade com 0% OOS) ou quando o score OOS fractal supera
          var prevIsIllusion = !prevBest || (num(prevBest.totalTrades !== undefined ? prevBest.totalTrades : (prevBest.trades && prevBest.trades.length), 0) <= 1);
          if (prevIsIllusion || autoSim.score >= num(prevBest.score, 0) * 0.96) {
            origRes.best = autoSim;
          }
        }

        origRes.fractalMtf = {
          version: VERSION,
          layers: matrix.layers,
          live: liveFractal,
          routerResult: autoSim
        };
        if (origRes.liveStatus && typeof origRes.liveStatus === 'object') {
          origRes.liveStatus.fractalMtf = liveFractal;
        } else {
          origRes.liveStatus = liveFractal;
        }
      }

      publishChartMarkers(autoSim, matrix);
      updateHudBadgeIfMounted(liveFractal, autoSim);
      return origRes;
    } catch (_) {
      return origRes;
    }
  }

  function installEngineHooks() {
    if (STATE.hookedEngine) return true;
    if (typeof window === 'undefined' || !window.EncryptosBacktestEngine) return false;

    var eng = window.EncryptosBacktestEngine;
    if (eng.__fractalMtfHooked) {
      STATE.hookedEngine = true;
      return true;
    }

    try {
      if (typeof eng.runFullOptimization === 'function') {
        var origRun = eng.runFullOptimization.bind(eng);
        eng.runFullOptimization = function (ctx) {
          var res = origRun(ctx);
          if (res && typeof res.then === 'function') {
            return res.then(function (resolved) {
              return augmentOptimizationResult(resolved, ctx);
            });
          }
          return augmentOptimizationResult(res, ctx);
        };
      }

      if (typeof eng.buildFeatureMatrix === 'function') {
        var origBuild = eng.buildFeatureMatrix.bind(eng);
        eng.buildFeatureMatrix = function (ctx) {
          var feats = origBuild(ctx);
          try {
            if (Array.isArray(feats) && feats.length >= 20 && ctx && Array.isArray(ctx.candles)) {
              var mat = buildFractalMatrix(ctx, STATE.cfg);
              if (mat.ok && mat.rows.length === feats.length) {
                for (var i = 0; i < feats.length; i++) {
                  if (feats[i] && typeof feats[i] === 'object') {
                    feats[i].fractalMtf = mat.rows[i];
                    if (!feats[i].vec16) feats[i].vec16 = mat.rows[i].vec16;
                  }
                }
              }
            }
          } catch (_) {}
          return feats;
        };
      }

      eng.__fractalMtfHooked = true;
      STATE.hookedEngine = true;
      injectFractalOptionsIntoSelects();
      return true;
    } catch (_) {
      return false;
    }
  }

  /* =========================================================================
   * 13. FETCH MULTI-TF BINANCE (CACHE HTF & VIAJANTE DE TESTES 1m -> 4h)
   * ========================================================================= */
  function fetchBinanceKlines(symbol, interval, limit) {
    var sym = normalizeSymbol(symbol || 'BTCUSDT');
    var tfApi = interval === '1D' ? '1d' : interval;
    var lim = limit || 320;
    var urls = [
      'https://fapi.binance.com/fapi/v1/klines?symbol=' + sym + '&interval=' + tfApi + '&limit=' + lim,
      'https://data-api.binance.vision/api/v3/klines?symbol=' + sym + '&interval=' + tfApi + '&limit=' + lim
    ];

    function tryIdx(idx) {
      if (idx >= urls.length || typeof fetch !== 'function') return Promise.resolve([]);
      return fetch(urls[idx]).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (arr) {
        return standardizeCandles(arr, tfToMinutes(interval));
      }).catch(function () {
        return tryIdx(idx + 1);
      });
    }

    return tryIdx(0);
  }

  function prefetchHtfContext(symbol, requestedTimeframes) {
    var sym = normalizeSymbol(symbol);
    if (!sym) return Promise.resolve(false);
    var now = Date.now();
    if (!STATE.htfKlinesCache[sym]) STATE.htfKlinesCache[sym] = {};
    var tfs = Array.isArray(requestedTimeframes) && requestedTimeframes.length
      ? requestedTimeframes.map(function (tf) { return String(tf).toLowerCase(); }).filter(function (tf) { return ['5m', '15m', '1h', '4h', '1d'].includes(tf); })
      : ['15m', '1h', '4h', '1d'];
    var jobs = [];

    for (var i = 0; i < tfs.length; i++) {
      (function (tf) {
        var cached = STATE.htfKlinesCache[sym][tf];
        var ttl = tfToMinutes(tf) * 30000;
        if (cached && (now - cached.ts) < ttl && cached.candles && cached.candles.length >= 20) {
          return;
        }
        jobs.push(
          fetchBinanceKlines(sym, tf, 240).then(function (candles) {
            if (candles && candles.length >= 16) {
              STATE.htfKlinesCache[sym][tf] = { ts: Date.now(), candles: candles };
            }
          })
        );
      })(tfs[i]);
    }
    return Promise.all(jobs).then(function () { return true; }).catch(function () { return false; });
  }

  // Roda a bateria comparativa "Viajar entre Timeframes" (1m, 5m, 15m, 1h, 4h) para uma moeda
  function runTimeframeTravelComparison(symbolInput, runCfgInput) {
    var sym = normalizeSymbol(symbolInput || detectCurrentPageSymbol() || 'BTCUSDT');
    var testTfs = ['1m', '5m', '15m', '1h', '4h'];
    var runCfg = runCfgInput || { leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 5 };

    return prefetchHtfContext(sym).then(function () {
      return Promise.all([
        fetchBinanceKlines('BTCUSDT', '15m', 260),
        Promise.all(testTfs.map(function (tf) {
          return fetchBinanceKlines(sym, tf, 360).then(function (candles) {
            return { tf: tf, candles: candles };
          });
        }))
      ]);
    }).then(function (bundle) {
      var btc15 = bundle[0] || [];
      var tfPacks = bundle[1] || [];
      var results = [];

      for (var i = 0; i < tfPacks.length; i++) {
        var pk = tfPacks[i];
        if (!pk.candles || pk.candles.length < 30) continue;
        var mat = buildFractalMatrix({
          symbol: sym,
          tf: pk.tf,
          candles: pk.candles,
          btcCandles: sym === 'BTCUSDT' ? pk.candles : btc15,
          eassetsSnapshot: STATE.eassetsCoins[sym] || null,
          timelineRows: STATE.timelineMap[sym] || [],
          walls: STATE.liquidityMap[sym] || null
        }, STATE.cfg);

        if (!mat.ok) continue;
        var sim = simulateFractalStateMachine(mat, runCfg, 'FRACTAL_MTF_ROUTER_AUTO');
        var live = buildLiveFractalStatus(mat, sim, runCfg);
        var bestMfe = 0;
        for (var t = 0; t < sim.trades.length; t++) {
          if (sim.trades[t].mfePct > bestMfe) bestMfe = sim.trades[t].mfePct;
        }
        results.push({
          symbol: sym,
          tf: pk.tf,
          layers: mat.layers,
          tradesCount: sim.totalTrades,
          winRate: sim.winRate,
          oosWinRate: sim.oosWinRate,
          profitFactor: sim.profitFactor,
          totalRoePct: sim.totalRoePct,
          maxWavePct: Number(bestMfe.toFixed(2)),
          score: sim.score,
          liveVerdict: live ? live.verdict : '--',
          liveSemantic: live ? live.semanticLevel : 'neutral'
        });
      }

      results.sort(function (a, b) { return b.score - a.score; });
      STATE.lastTravelComparison = { symbol: sym, results: results, ts: Date.now() };
      return STATE.lastTravelComparison;
    });
  }

  /* =========================================================================
   * 14. INTERFACE STEALTH CARBONO (MODAL VIAJANTE DE TFs + SELETORES NATIVOS)
   * ========================================================================= */
  function detectCurrentPageSymbol() {
    try {
      if (typeof window === 'undefined') return 'BTCUSDT';
      var params = new URLSearchParams(window.location.search || '');
      var pSym = params.get('symbol') || params.get('sym');
      if (pSym) return normalizeSymbol(pSym);
      var el = document.querySelector('[data-active-symbol], #symbolInput, #chartSymbolInput, #btSymbolSearch');
      if (el && (el.value || el.getAttribute('data-active-symbol'))) {
        return normalizeSymbol(el.value || el.getAttribute('data-active-symbol'));
      }
      if (STATE.lastLiveReport && STATE.lastLiveReport.symbol) return STATE.lastLiveReport.symbol;
    } catch (_) {}
    return 'BTCUSDT';
  }

  function applyTimeframeOnHostPage(targetTf) {
    if (typeof document === 'undefined') return false;
    var clean = normalizeTf(targetTf);
    var variants = [clean, clean.toUpperCase(), clean.toLowerCase()];
    var applied = false;

    // 1. Procura botões de TF (padrão chart.html / index.html)
    var btns = document.querySelectorAll('button[data-tf], [data-interval], .tf-btn');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var val = (b.getAttribute('data-tf') || b.getAttribute('data-interval') || b.textContent || '').trim();
      if (variants.indexOf(val) !== -1) {
        b.click();
        applied = true;
        break;
      }
    }

    // 2. Procura <select> de Timeframe (padrão backtest.html / scanner)
    var selects = document.querySelectorAll('select');
    for (var s = 0; s < selects.length; s++) {
      var sel = selects[s];
      if (sel.id && sel.id.indexOf('eq5Fractal') === 0) continue;
      for (var o = 0; o < sel.options.length; o++) {
        var optVal = sel.options[o].value;
        if (variants.indexOf(optVal) !== -1 && sel.options.length <= 12) {
          var has5m = false;
          for (var c = 0; c < sel.options.length; c++) {
            if (sel.options[c].value === '5m' || sel.options[c].value === '15m') has5m = true;
          }
          if (has5m) {
            sel.value = optVal;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            applied = true;
          }
        }
      }
    }

    showStealthToast('🧭 Viajante Fractal aplicado no TF ' + clean);
    return applied;
  }

  function injectFractalOptionsIntoSelects() {
    if (typeof document === 'undefined') return;
    var selects = document.querySelectorAll('select');
    var stratItems = [
      { value: 'FRACTAL_MTF_ROUTER_AUTO', text: '🧭 Fractal MTF + Roteador Forense 16D (3 Moldes)' },
      { value: 'FRACTAL_MOLDE_A_SPRING', text: '🧭 Fractal Molde A: Spring / Sweep Liquidez' },
      { value: 'FRACTAL_MOLDE_B_IGNICAO', text: '🧭 Fractal Molde B: Ignição Caixa R3-R5' },
      { value: 'FRACTAL_MOLDE_C_RELOAD', text: '🧭 Fractal Molde C: Reload LPS 15m/1h' }
    ];

    for (var i = 0; i < selects.length; i++) {
      var sel = selects[i];
      var htmlTxt = sel.innerHTML || '';
      if (htmlTxt.indexOf('IGN_') !== -1 || htmlTxt.indexOf('WYCKOFF_') !== -1) {
        if (htmlTxt.indexOf('FRACTAL_MTF_ROUTER_AUTO') === -1) {
          for (var k = stratItems.length - 1; k >= 0; k--) {
            var opt = document.createElement('option');
            opt.value = stratItems[k].value;
            opt.textContent = stratItems[k].text;
            sel.insertBefore(opt, sel.firstChild);
          }
        }
      }
    }
  }

  function showStealthToast(msg) {
    if (typeof document === 'undefined') return;
    var existing = document.getElementById('eq5FractalToast');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var t = document.createElement('div');
    t.id = 'eq5FractalToast';
    t.style.cssText = 'position:fixed;top:calc(14px + env(safe-area-inset-top, 0px));right:14px;z-index:99999;' +
      'background:#0c0c0e;color:#f4f4f5;border:1px solid #32323b;border-left:3px solid #00ff88;' +
      'padding:10px 14px;border-radius:8px;font-family:Inter,system-ui,sans-serif;font-size:12px;' +
      'box-shadow:0 10px 28px rgba(0,0,0,0.75);max-width:88vw;';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () {
      if (t && t.parentNode) t.parentNode.removeChild(t);
    }, 3200);
  }

  function semColor(level) {
    if (level === 'great') return '#00ff88';
    if (level === 'good') return '#22c55e';
    if (level === 'warn') return '#f97316';
    if (level === 'bad') return '#ff1e42';
    return '#9ca3af';
  }

  function updateHudBadgeIfMounted(liveReport, simRes) {
    if (typeof document === 'undefined') return;
    var dot = document.getElementById('eq5FractalBtnDot');
    var sub = document.getElementById('eq5FractalBtnSub');
    if (dot && liveReport) {
      dot.style.background = semColor(liveReport.semanticLevel);
    }
    if (sub && simRes) {
      sub.textContent = simRes.oosWinRate + '% OOS';
      sub.style.color = simRes.oosWinRate >= 72 ? '#00ff88' : (simRes.oosWinRate >= 58 ? '#22c55e' : '#9ca3af');
    }
  }

  function mountStealthUi() {
    if (STATE.uiMounted || typeof document === 'undefined' || !document.body) return;
    STATE.uiMounted = true;

    var style = document.createElement('style');
    style.id = 'eq5FractalStealthStyles';
    style.textContent =
      '#eq5FractalLauncher{position:fixed;right:12px;bottom:calc(74px + env(safe-area-inset-bottom, 0px));z-index:9940;' +
      'display:inline-flex;align-items:center;gap:7px;background:#0c0c0e;color:#f4f4f5;border:1px solid #32323b;' +
      'border-radius:999px;padding:7px 12px;font-family:Inter,system-ui,sans-serif;font-size:12px;font-weight:600;' +
      'cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,0.7);user-select:none;}' +
      '#eq5FractalLauncher:hover{background:#141418;border-color:#52525b;}' +
      '@media(min-width:1024px){#eq5FractalLauncher{bottom:18px;right:18px;}}' +
      '#eq5FractalBackdrop{position:fixed;inset:0;z-index:9980;background:rgba(5,5,6,0.76);backdrop-filter:blur(4px);display:none;' +
      'align-items:flex-end;justify-content:center;}' +
      '@media(min-width:1024px){#eq5FractalBackdrop{align-items:center;}}' +
      '#eq5FractalModal{width:100%;max-width:660px;max-height:88dvh;overflow-y:auto;background:#0c0c0e;color:#f4f4f5;' +
      'border:1px solid #232329;border-radius:16px 16px 0 0;padding:16px 16px calc(20px + env(safe-area-inset-bottom, 0px));' +
      'font-family:Inter,system-ui,sans-serif;box-shadow:0 -12px 40px rgba(0,0,0,0.85);}' +
      '@media(min-width:1024px){#eq5FractalModal{border-radius:14px;padding:20px;max-height:84vh;}}' +
      '.eq5-f-mono{font-family:"JetBrains Mono",monospace;font-variant-numeric:tabular-nums;}' +
      '.eq5-f-card{background:#141418;border:1px solid #232329;border-radius:10px;padding:11px;margin-top:10px;}' +
      '.eq5-f-label{display:block;font-size:11px;color:#8a8a95;margin-bottom:4px;text-transform:uppercase;letter-spacing:0.04em;}' +
      '.eq5-f-input{width:100%;background:#050506;color:#f4f4f5;border:1px solid #32323b;border-radius:8px;padding:8px 10px;' +
      'font-size:16px;outline:none;}' +
      '@media(min-width:1024px){.eq5-f-input{font-size:13px;}}' +
      '.eq5-f-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;}' +
      '.eq5-f-grid4{display:grid;grid-template-columns:1fr 1fr;gap:8px;}' +
      '@media(min-width:1024px){.eq5-f-grid4{grid-template-columns:repeat(4,1fr);}}' +
      '.eq5-f-btn{background:#141418;color:#f4f4f5;border:1px solid #32323b;border-radius:8px;padding:9px 12px;' +
      'font-size:12px;font-weight:600;cursor:pointer;}' +
      '.eq5-f-btn-cta{background:#00ff88;color:#050506;border:none;border-radius:8px;padding:10px 14px;' +
      'font-size:12px;font-weight:700;cursor:pointer;}';
    document.head.appendChild(style);

    var btn = document.createElement('button');
    btn.id = 'eq5FractalLauncher';
    btn.type = 'button';
    btn.title = 'Abrir Matriz Fractal MTF e Viajante de Timeframes';
    btn.innerHTML =
      '<span id="eq5FractalBtnDot" style="width:8px;height:8px;border-radius:50%;background:#00ff88;display:inline-block;"></span>' +
      '<span>🧭 Fractal MTF</span>' +
      '<span id="eq5FractalBtnSub" class="eq5-f-mono" style="font-size:11px;color:#8a8a95;">' +
      (STATE.cfg.travelMode === 'AUTO_TRAVEL' ? 'AUTO' : 'FIXO') + '</span>';

    var backdrop = document.createElement('div');
    backdrop.id = 'eq5FractalBackdrop';
    backdrop.innerHTML =
      '<div id="eq5FractalModal" role="dialog" aria-label="Matriz Fractal MTF">' +
        '<div style="width:38px;height:4px;background:#32323b;border-radius:99px;margin:0 auto 12px;"></div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
          '<div>' +
            '<div style="font-size:15px;font-weight:700;color:#f4f4f5;">🧭 Motor Fractal Wyckoff + Viajante MTF</div>' +
            '<div style="font-size:11px;color:#8a8a95;">Roteador Forense vec16 (3 Moldes) • Surf 15m/1h • Saída por Liquidez</div>' +
          '</div>' +
          '<button type="button" id="eq5FractalCloseBtn" class="eq5-f-btn">✕</button>' +
        '</div>' +

        '<div class="eq5-f-card">' +
          '<label class="eq5-f-label" for="eq5FractalTravelMode">Modo de Viagem entre Timeframes (Testes & Ao Vivo)</label>' +
          '<select id="eq5FractalTravelMode" class="eq5-f-input">' +
            '<option value="AUTO_TRAVEL">Auto-Escala ao Viajar de TF (1m / 5m / 15m / 1h / 4h)</option>' +
            '<option value="CANONICAL_WYCKOFF">Canônico Fixo (4h/1h Causa ➔ 1m/5m Entrada ➔ 15m/1h Surf ➔ 5m/1m Saída)</option>' +
            '<option value="FAST_HFT_SCALP">Scalp HFT Rápido (1h/15m ➔ 1m ➔ 5m/15m ➔ 1m)</option>' +
            '<option value="SWING_MEGA_RUNNER">Swing Mega-Onda +40% (1D/4h ➔ 15m/5m ➔ 1h/4h ➔ 15m/5m)</option>' +
            '<option value="CUSTOM_MATRIX">Matriz Manual Livre (Escolher cada camada abaixo)</option>' +
          '</select>' +
          '<div id="eq5FractalCustomBox" class="eq5-f-grid4" style="margin-top:10px;display:none;">' +
            '<div><span class="eq5-f-label">1. Causa Macro</span>' +
              '<select id="eq5FcCause" class="eq5-f-input"><option value="15m">15m</option><option value="1h">1h</option><option value="4h">4h</option><option value="1D">1D</option></select></div>' +
            '<div><span class="eq5-f-label">2. Entrada Sniper</span>' +
              '<select id="eq5FcEntry" class="eq5-f-input"><option value="1m">1m</option><option value="5m">5m</option><option value="15m">15m</option><option value="1h">1h</option></select></div>' +
            '<div><span class="eq5-f-label">3. Trava de Surf</span>' +
              '<select id="eq5FcSurf" class="eq5-f-input"><option value="5m">5m</option><option value="15m">15m</option><option value="1h">1h</option><option value="4h">4h</option></select></div>' +
            '<div><span class="eq5-f-label">4. Saída Liquidez</span>' +
              '<select id="eq5FcExit" class="eq5-f-input"><option value="1m">1m</option><option value="5m">5m</option><option value="15m">15m</option><option value="1h">1h</option></select></div>' +
          '</div>' +
        '</div>' +

        '<div class="eq5-f-card eq5-f-grid4">' +
          '<div><label class="eq5-f-label" for="eq5FractalPartial">Parcial no 0x0</label>' +
            '<select id="eq5FractalPartial" class="eq5-f-input eq5-f-mono">' +
              '<option value="0">0% (Só BE)</option><option value="0.25">25% Lote</option><option value="0.35">35% Lote</option><option value="0.5">50% Lote</option>' +
            '</select></div>' +
          '<div><label class="eq5-f-label" for="eq5FractalSim">Corte vec16</label>' +
            '<select id="eq5FractalSim" class="eq5-f-input eq5-f-mono">' +
              '<option value="0.55">0.55 (Flex)</option><option value="0.62">0.62 (Padrão)</option><option value="0.68">0.68 (Rígido)</option><option value="0.74">0.74 (Sniper A+)</option>' +
            '</select></div>' +
          '<div><label class="eq5-f-label" for="eq5FractalExh">Saída Killzone</label>' +
            '<select id="eq5FractalExh" class="eq5-f-input eq5-f-mono">' +
              '<option value="1">1 de 4 sinais</option><option value="2">2 de 4 sinais</option><option value="3">3 de 4 sinais</option>' +
            '</select></div>' +
          '<div><label class="eq5-f-label" for="eq5FractalPromote">Prioridade IA</label>' +
            '<select id="eq5FractalPromote" class="eq5-f-input">' +
              '<option value="1">Auto-Ativo</option><option value="0">Apenas Catálogo</option>' +
            '</select></div>' +
        '</div>' +

        '<div class="eq5-f-card">' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
            '<div style="font-size:12px;font-weight:700;color:#f4f4f5;">⚡ Testar Viagem Multi-TF (70% Treino / 30% Cego OOS)</div>' +
            '<div style="display:flex;gap:6px;align-items:center;">' +
              '<input id="eq5FractalSymInput" type="text" class="eq5-f-input eq5-f-mono" style="width:118px;padding:6px 9px;" placeholder="SOLUSDT" />' +
              '<button type="button" id="eq5FractalRunTravelBtn" class="eq5-f-btn-cta">Testar 1m➔4h</button>' +
            '</div>' +
          '</div>' +
          '<div id="eq5FractalTravelResults" style="margin-top:10px;font-size:12px;color:#8a8a95;">' +
            'Toque em "Testar 1m➔4h" para simular a moeda nos 5 tempos gráficos sem vazar futuro e saltar direto para o melhor TF.' +
          '</div>' +
        '</div>' +

        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">' +
          '<button type="button" id="eq5FractalSaveBtn" class="eq5-f-btn-cta">Salvar Matriz Fractal</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(btn);
    document.body.appendChild(backdrop);

    function syncFormFromState() {
      var mSel = document.getElementById('eq5FractalTravelMode');
      var cBox = document.getElementById('eq5FractalCustomBox');
      mSel.value = STATE.cfg.travelMode || 'AUTO_TRAVEL';
      cBox.style.display = mSel.value === 'CUSTOM_MATRIX' ? 'grid' : 'none';
      document.getElementById('eq5FcCause').value = STATE.cfg.customLayers.causeTfPrimary || '1h';
      document.getElementById('eq5FcEntry').value = STATE.cfg.customLayers.entryTf || '5m';
      document.getElementById('eq5FcSurf').value = STATE.cfg.customLayers.surfTfPrimary || '15m';
      document.getElementById('eq5FcExit').value = STATE.cfg.customLayers.exitTf || '5m';
      document.getElementById('eq5FractalPartial').value = String(STATE.cfg.partialAtBePct);
      document.getElementById('eq5FractalSim').value = String(STATE.cfg.minSimilarity);
      document.getElementById('eq5FractalExh').value = String(STATE.cfg.exitSignalsRequired);
      document.getElementById('eq5FractalPromote').value = STATE.cfg.promoteAsBestWhenViable ? '1' : '0';
      document.getElementById('eq5FractalSymInput').value = detectCurrentPageSymbol();
    }

    btn.addEventListener('click', function () {
      syncFormFromState();
      backdrop.style.display = 'flex';
    });

    document.getElementById('eq5FractalCloseBtn').addEventListener('click', function () {
      backdrop.style.display = 'none';
    });

    backdrop.addEventListener('click', function (ev) {
      if (ev.target === backdrop) backdrop.style.display = 'none';
    });

    document.getElementById('eq5FractalTravelMode').addEventListener('change', function (ev) {
      document.getElementById('eq5FractalCustomBox').style.display =
        ev.target.value === 'CUSTOM_MATRIX' ? 'grid' : 'none';
    });

    document.getElementById('eq5FractalSaveBtn').addEventListener('click', function () {
      var modeVal = document.getElementById('eq5FractalTravelMode').value;
      var causeP = document.getElementById('eq5FcCause').value;
      var causeS = causeP === '15m' ? '1h' : (causeP === '1h' ? '4h' : '1D');
      var surfP = document.getElementById('eq5FcSurf').value;
      var surfS = surfP === '5m' ? '15m' : (surfP === '15m' ? '1h' : '4h');

      saveConfig({
        travelMode: modeVal,
        partialAtBePct: parseFloat(document.getElementById('eq5FractalPartial').value),
        minSimilarity: parseFloat(document.getElementById('eq5FractalSim').value),
        exitSignalsRequired: parseInt(document.getElementById('eq5FractalExh').value, 10),
        promoteAsBestWhenViable: document.getElementById('eq5FractalPromote').value === '1',
        customLayers: {
          causeTfPrimary: causeP,
          causeTfSecondary: causeS,
          entryTf: document.getElementById('eq5FcEntry').value,
          surfTfPrimary: surfP,
          surfTfSecondary: surfS,
          exitTf: document.getElementById('eq5FcExit').value
        }
      });

      var sub = document.getElementById('eq5FractalBtnSub');
      if (sub) sub.textContent = modeVal === 'AUTO_TRAVEL' ? 'AUTO' : 'CUSTOM';
      backdrop.style.display = 'none';
      showStealthToast('🧭 Matriz Fractal salva! Próximo Ler c/ IA ou Backtest já usará o novo perfil.');
    });

    document.getElementById('eq5FractalRunTravelBtn').addEventListener('click', function () {
      var symIn = normalizeSymbol(document.getElementById('eq5FractalSymInput').value || detectCurrentPageSymbol());
      var box = document.getElementById('eq5FractalTravelResults');
      box.innerHTML = '<span class="eq5-f-mono" style="color:#f97316;">⏳ Baixando klines 1m • 5m • 15m • 1h • 4h de ' + symIn + ' e auditando OOS...</span>';

      runTimeframeTravelComparison(symIn).then(function (pack) {
        if (!pack || !pack.results || !pack.results.length) {
          box.innerHTML = '<span style="color:#ff1e42;">Sem dados suficientes na Binance para ' + symIn + '.</span>';
          return;
        }
        var html = '';
        for (var i = 0; i < pack.results.length; i++) {
          var r = pack.results[i];
          var oosCol = r.oosWinRate >= 72 ? '#00ff88' : (r.oosWinRate >= 58 ? '#22c55e' : (r.oosWinRate >= 45 ? '#9ca3af' : '#ff1e42'));
          var roeCol = r.totalRoePct > 0 ? '#00ff88' : (r.totalRoePct < 0 ? '#ff1e42' : '#9ca3af');
          html +=
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;' +
            'margin-top:6px;background:#050506;border:1px solid #232329;border-radius:8px;">' +
              '<div>' +
                '<div class="eq5-f-mono" style="font-weight:700;color:#f4f4f5;">' +
                  (i === 0 ? '🏆 ' : '') + r.tf +
                  ' <span style="font-size:11px;font-weight:400;color:#8a8a95;">(Causa ' + r.layers.causePrimary + ' ➔ Surf ' + r.layers.surfPrimary + ')</span>' +
                '</div>' +
                '<div class="eq5-f-mono" style="font-size:11px;margin-top:2px;">' +
                  'OOS: <span style="color:' + oosCol + ';font-weight:700;">' + r.oosWinRate + '%</span> • ' +
                  'Trades: ' + r.tradesCount + ' • ' +
                  'ROE 10x: <span style="color:' + roeCol + ';">' + (r.totalRoePct >= 0 ? '+' : '') + r.totalRoePct + '%</span> • ' +
                  'Onda Máx: +' + r.maxWavePct + '%' +
                '</div>' +
              '</div>' +
              '<button type="button" class="eq5-f-btn eq5-travel-jump-btn" data-jump-tf="' + r.tf + '">Viajar ➔ ' + r.tf + '</button>' +
            '</div>';
        }
        box.innerHTML = html;

        var jumpBtns = box.querySelectorAll('.eq5-travel-jump-btn');
        for (var j = 0; j < jumpBtns.length; j++) {
          jumpBtns[j].addEventListener('click', function (e) {
            var targetTf = e.currentTarget.getAttribute('data-jump-tf');
            applyTimeframeOnHostPage(targetTf);
          });
        }
      });
    });
  }

  /* =========================================================================
   * 15. ESCUTA DE EVENTOS DO ECOSSISTEMA ENCRYPTOS (NUVEM 15s, TIMELINE, BOOK)
   * ========================================================================= */
  function bindEcosystemEvents() {
    if (typeof window === 'undefined') return;

    // Hidrata cache inicial do Firebase salvo no localStorage
    var cachedCloud = safeGetStorage('eq_cloud_standardized_latest_v1', null);
    if (cachedCloud) {
      STATE.eassetsCoins = cachedCloud.coins || cachedCloud.data || cachedCloud;
    }

    window.addEventListener('eq94:eassets-data', function (ev) {
      var payload = ev && ev.detail;
      if (payload && typeof payload === 'object') {
        STATE.eassetsCoins = payload.coins || payload.data || payload;
      }
    });

    window.addEventListener('eq94:timeline-data', function (ev) {
      var d = ev && ev.detail;
      if (d && d.symbol && Array.isArray(d.rows)) {
        STATE.timelineMap[normalizeSymbol(d.symbol)] = d.rows;
      }
    });

    window.addEventListener('eq93:liquidity-pack', function (ev) {
      var d = ev && ev.detail;
      if (d && d.symbol) {
        STATE.liquidityMap[normalizeSymbol(d.symbol)] = d;
      }
    });

    window.addEventListener('eq:main-candles-updated', function (ev) {
      var sym = (ev && ev.detail && ev.detail.symbol) || detectCurrentPageSymbol();
      if (sym) prefetchHtfContext(sym);
    });
  }

  function bootstrap() {
    bindEcosystemEvents();
    installEngineHooks();

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
          installEngineHooks();
          mountStealthUi();
          injectFractalOptionsIntoSelects();
        });
      } else {
        mountStealthUi();
        injectFractalOptionsIntoSelects();
      }
    }

    // Retry leve caso backtest-engine.js seja carregado de forma assíncrona após este script
    var attempts = 0;
    var timer = setInterval(function () {
      attempts++;
      installEngineHooks();
      injectFractalOptionsIntoSelects();
      if (STATE.hookedEngine || attempts >= 20) {
        clearInterval(timer);
      }
    }, 600);
  }

  bootstrap();

  /* =========================================================================
   * 16. API PÚBLICA GLOBAL (window.EncryptosFractalEngine)
   * ========================================================================= */
  return {
    version: VERSION,
    STATES: STATES,
    MOLDS: MOLDS,
    TRAVEL_PROFILES: TRAVEL_PROFILES,
    VEC16_NAMES: VEC16_NAMES,
    VEC16_WEIGHTS: VEC16_WEIGHTS,
    getConfig: function () { return STATE.cfg; },
    saveConfig: saveConfig,
    resolveFractalLayers: resolveFractalLayers,
    buildFractalMatrix: buildFractalMatrix,
    simulateFractalStateMachine: simulateFractalStateMachine,
    buildLiveFractalStatus: buildLiveFractalStatus,
    computeLiquidityCompass: computeLiquidityCompass,
    weightedCosineSimilarity: weightedCosineSimilarity,
    rankTop10ToTop3: rankTop10ToTop3,
    prefetchHtfContext: prefetchHtfContext,
    getCachedHtfCandles: function (symbol, timeframe) {
      var sym = normalizeSymbol(symbol);
      var tf = String(timeframe || '').toLowerCase();
      var cached = STATE.htfKlinesCache[sym] && STATE.htfKlinesCache[sym][tf];
      return cached && Array.isArray(cached.candles) ? cached.candles.slice() : [];
    },
    runTimeframeTravelComparison: runTimeframeTravelComparison,
    stageFractalOrderToPaperBot: stageFractalOrderToPaperBot,
    installEngineHooks: installEngineHooks,
    openModal: function () {
      if (!STATE.uiMounted) mountStealthUi();
      var btn = typeof document !== 'undefined' && document.getElementById('eq5FractalLauncher');
      if (btn) btn.click();
    }
  };
});

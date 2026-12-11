/**
 * PARTE 4/5 DO MOTOR — CATÁLOGO DE REGRAS VARIADAS POR MOEDA, 6 PILARES & 19 GATES DNA
 * Arquivo Oficial: js/strategy/wyckoff-catalog.js
 * Global / Node:   window.EncryptosWyckoffCatalog (v5.0.0 Modular)
 *
 * Responsabilidades isoladas deste módulo:
 *  1. Preservar 100% dos IDs de estratégias, perfis de surf e 19 ATOMIC_GATES (compatibilidade total
 *     com Cofre Global, Estratégia Mestre, Roteador Contextual ML, Backtest em Lote e Chart IA);
 *  2. Integrar nativamente os 6 Pilares da Sincronia Encryptos (Long & Short simétricos), vetando
 *     altas falsas por simples Short Covering, Vácuo de Liquidez no topo/fundo e meio morto da caixa (30%-70%);
 *  3. Disponibilizar o novo perfil SURF_FRACTAL_MTF_LIQ (entrada rápida + manutenção 15m/1h + saída na Liquidez)
 *     ao lado dos 6 perfis clássicos para cada moeda eleger sua combinação campeã no Teste Cego (30% OOS).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.EncryptosWyckoffCatalog = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function ({ normSym }) {
  'use strict';

  const ATOMIC_GATES = [
    {
      id: 'G_DECISION_RELEASE',
      label: 'Saída Confirmada da Região de Decisão',
      test: (f, s) => s === 'LONG' ? Boolean(f.rangeReleaseUp && !f.inDeadMidBox) : Boolean(f.rangeReleaseDown && !f.inDeadMidBox)
    },
    {
      id: 'G_BOX_ACCUM',
      label: 'Acumulação R4/R5 Sustentada (≥3v)',
      test: (f) => Boolean(f.intenseAccumulation || (f.macroRangeLvl || 0) >= 4)
    },
    {
      id: 'G_OI_GREEN',
      label: 'OI Novo Entrando (Veta Short Cover)',
      test: (f, s) => s === 'LONG' ? Boolean((f.newMoneyOiBull ?? f.oiGreenBull) && !f.shortCoveringOnly) : Boolean(f.oiGreenBear)
    },
    {
      id: 'G_LSR_GREEN',
      label: 'LSR Caindo / Squeeze Confirmado',
      test: (f, s) => s === 'LONG' ? Boolean(f.strictLsrDrop ?? f.lsrGreenBull) : Boolean(f.lsrGreenBear)
    },
    {
      id: 'G_TL_IGNITION',
      label: 'Virada Confirmada Timeline / HFT',
      test: (f, s) => s === 'LONG'
        ? Boolean(f.tlFlipBull || (f.freshBullStart && f.tpsJumpRatio >= 1.6))
        : Boolean(f.tlFlipBear || (f.freshBearStart && f.tpsJumpRatio >= 1.6))
    },
    {
      id: 'G_EAS_MTF',
      label: 'Força MTF eAssets / HTF Alinhado',
      test: (f, s) => s === 'LONG'
        ? Boolean(f.easMtfBull || ((f.htfTrendBull !== false) && f.expRising && f.expBtcRising))
        : Boolean(f.easMtfBear || ((f.htfTrendBear !== false) && f.expFalling && f.expBtcFalling))
    },
    {
      id: 'G_COIL_FUEL',
      label: 'Combustível Compressão (R3–R5)',
      test: (f) => Boolean(f.coiledFuel || (f.macroRangeLvl || 0) >= 3)
    },
    {
      id: 'G_CVD_FLOW',
      label: 'CVD 4v Agressor Confirmado',
      test: (f, s) => s === 'LONG' ? Boolean(f.cvdBullConfirmed) : Boolean(f.cvdBearConfirmed)
    },
    {
      id: 'G_NO_WICK_TRAP',
      label: 'Fechamento Cheio (Sem Pavio Trap)',
      test: (f, s) => s === 'LONG' ? Boolean(f.noBullRejectWick) : Boolean(f.noBearRejectWick)
    },
    {
      id: 'G_BTC_SAFE',
      label: 'Filtro Mestre BTC / Desacoplada',
      test: (f, s) => s === 'LONG' ? Boolean(f.btcRegimeOkBull) : Boolean(f.btcRegimeOkBear)
    },
    {
      id: 'G_TPS_16X',
      label: 'TPS ≥ 1.6x Basal',
      test: (f) => Boolean(f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2)
    },
    {
      id: 'G_TPS_20X',
      label: 'Explosão TPS ≥ 2.0x',
      test: (f) => Boolean(f.tpsJumpRatio >= 2.0 || f.trdLvl >= 3)
    },
    {
      id: 'G_TRD_LVL_2',
      label: 'Trades Level ≥ 2',
      test: (f) => Boolean(f.trdLvl >= 2)
    },
    {
      id: 'G_EXP_ACCEL',
      label: 'EXP & EXP_BTC Acelerando',
      test: (f, s) => s === 'LONG' ? Boolean(f.expRising && f.expBtcRising) : Boolean(f.expFalling && f.expBtcFalling)
    },
    {
      id: 'G_EARLY_ENTRY',
      label: 'Base Curta (Dist ≤ 2.1 ATR)',
      test: (f, s) => s === 'LONG' ? Boolean(f.distFromBaseAtr <= 2.1 && f.rsi <= 67) : Boolean(f.distFromTopAtr <= 2.1 && f.rsi >= 33)
    },
    {
      id: 'G_TAKER_54',
      label: 'Agressão Taker ≥ 54%',
      test: (f, s) => s === 'LONG' ? Boolean(f.takerBuyPct >= 54) : Boolean(f.takerBuyPct <= 46)
    },
    {
      id: 'G_EMA_ALIGN',
      label: 'EMA Virando a Favor',
      test: (f, s) => s === 'LONG' ? Boolean(f.ema >= 0) : Boolean(f.ema <= 0)
    },
    {
      id: 'G_CLEAR_ROOM',
      label: 'Espaço Livre ≥ 1.6R',
      test: (f, s) => ((s === 'LONG' ? f.roomToResAtr : f.roomToSupAtr) || 0) >= 1.6
    },
    {
      id: 'G_SCORE_74',
      label: 'Score Institucional ≥ 74',
      test: (f, s) => ((s === 'LONG' ? f.ignitionScoreLong : f.ignitionScoreShort) || 0) >= 74
    }
  ];

  const GATE_MAP = new Map(ATOMIC_GATES.map((g) => [g.id, g]));

  function getBaseRulesCatalog(symbol = 'BTCUSDT') {
    const isBtc = normSym(symbol) === 'BTCUSDT';

    // Travas institucionais comuns: anti-pavio (>42%), regime BTC, Funding seguro, veta Short Covering puro e Vácuo
    const bullOk = (f) => Boolean(
      f.noBullRejectWick &&
      f.btcRegimeOkBull &&
      f.fundingSafeBull &&
      !f.shortCoveringOnly &&
      !f.liquidityVacuumTop
    );
    const bearOk = (f) => Boolean(
      f.noBearRejectWick &&
      f.btcRegimeOkBear &&
      f.fundingSafeBear &&
      !f.liquidityVacuumBottom
    );
    const relBull = (f) => f.exp > 0 && (isBtc || f.expBtc > 0);
    const relBear = (f) => f.exp < 0 && (isBtc || f.expBtc < 0);
    const oiBull = (f) => Boolean(f.newMoneyOiBull ?? f.oiGreenBull);
    const lsrSqueeze = (f) => Boolean(f.strictLsrDrop ?? f.lsrGreenBull);

    const sync6LongCheck = (f) => {
      if (!bullOk(f) || (f.roomToResAtr ?? 2) < 1.25) return null;
      if (Array.isArray(f.pillars6Long) && !f.pillars6Long[5]) return null;
      const pCount = Number.isFinite(f.pillars6CountLong)
        ? f.pillars6CountLong
        : [relBull(f), oiBull(f), Boolean(f.lsrGreenBull), Boolean(f.hftIgnited && f.cvdBullConfirmed), Boolean(f.coiledFuel), Boolean(f.rsi <= 73)].filter(Boolean).length;
      const cycleTrigger = f.wyckoffSpringBull || f.boxSweepReclaimUp || (f.rangeReleaseUp && !f.inDecisionZone && f.trueDisplacementUp) || f.wyckoffReaccumSweepLps;
      return (cycleTrigger && pCount >= 5) ? 'LONG' : null;
    };

    const longRules = [
      {
        id: 'ENCRYPTOS_6PILLARS_SYNC_V4',
        name: '🏛️ Sincronia 6 Pilares + Ciclo Liquidez 50% (OI Novo + Spring/SOS/Reload)',
        isLongOnly: true,
        tags: ['6 Pilares (≥5/6)', 'OI Novo (Veta Short Cover)', 'Spring/SOS/Reload LPS', 'Corredor ≥1.25R'],
        check: sync6LongCheck
      },
      {
        id: 'IGN_LIQUIDITY_SWEEP_SNIPER',
        name: '🧲 Sniper Sweep de Liquidez (Agulhada no Fundo + Absorção + Reclaim)',
        isLongOnly: true,
        tags: ['Sweep Mínima/Caixa', 'Pavio Absorção ≥28%', 'OI↑/LSR↓ ou CVD+', 'Stop Atrás do Pavio'],
        check: (f) => (bullOk(f) && (f.boxSweepReclaimUp || (f.low < f.low10 * 0.9995 && f.close > f.low10 && f.lowerWickPct >= 0.28 && f.close > f.open)) &&
          ((oiBull(f) && f.lsrGreenBull) || (f.cvdBullConfirmed && f.hftIgnited)) && f.rsi >= 40 && f.rsi <= 68 && f.distFromBaseAtr <= 2.1) ? 'LONG' : null
      },
      {
        id: 'WYCKOFF_LIQ_RELOAD_50',
        name: '🔄 Ciclo Liquidez & Wyckoff 50% (Spring Estrito + Reload LPS Confirmado)',
        isLongOnly: true,
        tags: ['Spring ou Reload LPS', 'OI↑ + LSR↓ + CVD 3v', 'Veto Vácuo Topo', 'Surf Escada 50%'],
        check: (f) => (bullOk(f) && (f.roomToResAtr ?? 2) >= 1.25 && oiBull(f) && f.lsrGreenBull &&
          (f.cvdBullConfirmed || f.flowPersistenceBull) && relBull(f) && f.hftIgnited &&
          ((f.wyckoffSpringBull && f.rsi >= 44 && f.rsi <= 68) || (f.wyckoffReaccumSweepLps && f.hasLiquidityAbove))) ? 'LONG' : null
      },
      {
        id: 'IGN_SNIPER_COMPLETE_V35',
        name: '🎯 Mestre v3.5 (Limpeza na Base ou Saída Limpa da Decisão + Persistência)',
        isLongOnly: true,
        tags: ['Sweep+Reclaim ou Breakout Cheio', 'Persistência CVD 3v', 'OI↑ + LSR↓ + TPS↑', 'Espaço Livre ≥1.25R'],
        check: (f) => (bullOk(f) && (f.roomToResAtr ?? 2) >= 1.25 && oiBull(f) && f.lsrGreenBull && relBull(f) && f.flowPersistenceBull && f.hftIgnited &&
          ((f.boxSweepReclaimUp && f.rsi >= 45 && f.rsi <= 69) ||
           (f.rangeReleaseUp && !f.inDecisionZone && !f.inDeadMidBox && f.trueDisplacementUp && (f.cvdBullConfirmed || f.tpsJumpRatio >= 1.5) && f.rsi >= 49 && f.rsi <= 73 && f.distFromBaseAtr <= 2.4))) ? 'LONG' : null
      },
      {
        id: 'IGN_SUPER_WAVE_RUNNER',
        name: '🏄 Super Onda Explosiva (Saída de Caixa ou 1º Pullback Raso + Fluxo Total)',
        isLongOnly: true,
        tags: ['Saída R3-R5 ou 1º LPS', 'OI Novo↑ + LSR↓ + CVD', 'TPS Ativo', 'Forte vs BTC'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && oiBull(f) && f.lsrGreenBull && relBull(f) &&
          (((f.rangeReleaseUp || (f.coiledFuel && f.freshBullStart)) && f.hftIgnited && (f.cvdBullConfirmed || f.tpsJumpRatio >= 1.55) && f.rsi >= 49 && f.rsi <= 73 && f.distFromBaseAtr <= 2.55) ||
           ((f.htfTrendBull !== false) && f.ema >= 4 && f.close > f.open && f.close > f.ema9 && f.low <= f.ema9 * 1.006 && f.low > f.ema21 * 0.996 && f.cvdBullConfirmed && f.expRising && (isBtc || (f.expBtc >= 1.8 && f.expBtcRising)) && f.rsi >= 50 && f.rsi <= 71 && f.distFromBaseAtr <= 2.85))) ? 'LONG' : null
      },
      {
        id: 'IGN_DECISION_ZONE_RELEASE',
        name: '📦➔🚀 Saída da Região de Decisão (Acumulação R4/R5 + Confluência Total)',
        isLongOnly: true,
        tags: ['Acumulação R4/R5', 'Rompeu Região Decisão', 'OI↑ + LSR↓/Min0 + TPS↑', 'Virada EXP & BTC > 0'],
        check: (f) => (f.rangeReleaseUp && !f.inDecisionZone && !f.inDeadMidBox && bullOk(f) && oiBull(f) && f.lsrGreenBull && f.hftIgnited &&
          (f.cvdBullConfirmed || f.tlFlipBull || f.tpsJumpRatio >= 1.6) && relBull(f) && (f.ema >= 0 || (f.expRising && f.expBtcRising)) &&
          f.rsi >= 49 && f.rsi <= 73 && f.distFromBaseAtr <= 2.45) ? 'LONG' : null
      },
      {
        id: 'IGN_INTENSE_BOX_BREAKOUT',
        name: '🔥 Estouro de Caixa R4/R5 Longa (≥3v Comprimido + Virada Timeline)',
        isLongOnly: true,
        tags: ['Caixa R4/R5 ≥3v', 'Breakout Teto Decisão', 'TPS ≥1.4x + CVD', 'Forte vs BTC'],
        check: (f) => ((f.intenseAccumulation || (f.macroRangeLvl || 0) >= 4) && f.boxBreakoutUp && !f.inDeadMidBox && bullOk(f) &&
          (oiBull(f) || lsrSqueeze(f)) && f.cvdBullConfirmed && f.hftIgnited && relBull(f) && f.rsi >= 50 && f.rsi <= 73) ? 'LONG' : null
      },
      {
        id: 'IGN_EASSETS_TIMELINE_FUSION',
        name: '⚡ Fusão eAssets + Virada Timeline (OI↑ + LSR↓ + TPS/TL + BTC/USD)',
        isLongOnly: true,
        tags: ['Timeline/eAssets Sync', 'OI Novo↑ + LSR', 'Salto TPS/Lvl', 'EXP & BTC > 0'],
        check: (f) => (!f.inDeadMidBox && (f.tlFlipBull || (f.freshBullStart && (f.hasEassetsBar || f.easMtfBull || f.coiledFuel))) &&
          bullOk(f) && oiBull(f) && f.lsrGreenBull && f.hftIgnited && relBull(f) && f.distFromBaseAtr <= 2.45) ? 'LONG' : null
      },
      {
        id: 'IGN_A_PLUS_COIL_SQUEEZE',
        name: '💎 A+ Explosão Pós-Compressão (Coil + OI↑ + LSR↓ + CVD + TPS↑)',
        isLongOnly: true,
        tags: ['Compressão Prévia', 'OI↑ + LSR↓', 'CVD Comprador', 'Sem Pavio Trap'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && f.freshBullStart && f.coiledFuel && oiBull(f) && lsrSqueeze(f) &&
          f.cvdBullConfirmed && f.hftIgnited && f.expRising && f.expBtcRising && f.distFromBaseAtr <= 2.2) ? 'LONG' : null
      },
      {
        id: 'IGN_PURE_TRANSITION',
        name: '🚀 Ignição Pura (OI↑ + LSR↓ + TPS↑ + Forte vs BTC/USD)',
        isLongOnly: true,
        tags: ['OI Trend Verde', 'LSR Caindo', 'TPS + Trd Lvl', 'EXP & EXP_BTC > 0'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && f.freshBullStart && oiBull(f) && f.lsrGreenBull &&
          f.hftIgnited && f.expRising && f.expBtcRising && f.takerBuyPct >= 52.2) ? 'LONG' : null
      },
      {
        id: 'IGN_EARLY_EXPLOSION',
        name: '💥 Explosão na Base (Salto TPS ≥1.6x + CVD + Virada EXP/BTC)',
        isLongOnly: true,
        tags: ['TPS ≥1.6x Basal', 'CVD Positivo', 'Base ≤2.2 ATR', 'Forte vs BTC'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && f.freshBullStart && (f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2) &&
          f.cvdBullConfirmed && relBull(f) && (oiBull(f) || lsrSqueeze(f)) && f.distFromBaseAtr <= 2.25) ? 'LONG' : null
      },
      {
        id: 'IGN_BTC_DECOUPLED_LEADER',
        name: '🛡️ Líder Desacoplada vs BTC (HL ou EXP_BTC Forte + Fluxo Verde)',
        isLongOnly: true,
        tags: ['Forte na Queda BTC', 'OI↑ + LSR↓', 'CVD + HFT'],
        check: (f) => (!f.inDeadMidBox && f.close > f.open && bullOk(f) &&
          (f.heldHigherLowVsBtc || (!isBtc && f.expBtc >= 2.8 && f.expBtcRising)) &&
          oiBull(f) && f.lsrGreenBull && f.hftIgnited && f.rsi >= 47 && f.rsi <= 70 && f.distFromBaseAtr <= 2.4) ? 'LONG' : null
      },
      {
        id: 'IGN_SHORT_SQUEEZE_WAVE',
        name: '🧲 Ignição Short Squeeze (OI Entrando + Queda LSR + Agressão)',
        isLongOnly: true,
        tags: ['OI Novo↑ + LSR↓', 'CVD ≥ +2.2%', 'EXP & BTC Positivos'],
        check: (f) => (!f.inDeadMidBox && f.close > f.open && bullOk(f) && oiBull(f) && lsrSqueeze(f) &&
          f.cvdBullConfirmed && f.hftIgnited && relBull(f) && f.rsi >= 49 && f.rsi <= 70 && f.distFromBaseAtr <= 2.5) ? 'LONG' : null
      },
      {
        id: 'IGN_SCORE_SNIPER_74',
        name: '🎯 Sincronia Institucional A+ (4 Pilares ≥ 74 pts na Base)',
        isLongOnly: true,
        tags: ['Score Ignição ≥74', 'Base Curta', 'Acima EMA9'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && f.freshBullStart && f.ignitionScoreLong >= 74 && f.ema >= -2 && f.close > f.ema9) ? 'LONG' : null
      }
    ];

    const bothRules = [
      {
        id: 'ENCRYPTOS_6PILLARS_WYCKOFF_DUAL',
        name: '⚖️ 6 Pilares & Wyckoff Simétrico (Spring/Reload Long & UTAD/Flush Short)',
        isLongOnly: false,
        tags: ['6 Pilares Long & Short', 'Spring/LPS vs UTAD/LPSY', 'Anti-Trap 42%', 'Corredor ≥1.25R'],
        check: (f) => {
          if (sync6LongCheck(f) === 'LONG') return 'LONG';
          if (!bearOk(f) || (f.roomToSupAtr ?? 2) < 1.25) return null;
          if (Array.isArray(f.pillars6Short) && !f.pillars6Short[5]) return null;
          const pShort = Number.isFinite(f.pillars6CountShort)
            ? f.pillars6CountShort
            : [relBear(f), Boolean(f.longFlushOiBear ?? f.oiGreenBear), Boolean(f.lsrGreenBear), Boolean(f.hftIgnited && f.cvdBearConfirmed), Boolean(f.coiledFuel), Boolean(f.rsi >= 27)].filter(Boolean).length;
          const bearTrigger = f.wyckoffUtadBear || f.boxSweepRejectDown || (f.rangeReleaseDown && !f.inDecisionZone && f.trueDisplacementDown) || f.wyckoffRedistSweepLpsy;
          return (bearTrigger && pShort >= 5) ? 'SHORT' : null;
        }
      },
      {
        id: 'IGN_DECISION_RELEASE_BOTH',
        name: '📦➔⚡ Saída da Região de Decisão Dupla (Breakout Long & Breakdown Short)',
        isLongOnly: false,
        tags: ['Caixa Decisão R4/R5', 'Saída Confirmada', 'OI + LSR + TPS + CVD'],
        check: (f) => (f.rangeReleaseUp && !f.inDecisionZone && !f.inDeadMidBox && bullOk(f) && oiBull(f) && f.lsrGreenBull && f.hftIgnited && relBull(f) && f.rsi >= 49 && f.rsi <= 73) ? 'LONG'
          : (f.rangeReleaseDown && !f.inDecisionZone && !f.inDeadMidBox && bearOk(f) && f.oiGreenBear && f.lsrGreenBear && f.hftIgnited && relBear(f) && f.rsi <= 51 && f.rsi >= 27) ? 'SHORT' : null
      },
      {
        id: 'IGN_SUPER_RUNNER_BOTH',
        name: '🏄 Super Onda Dupla (Ignição + 1º Pullback Long & Short)',
        isLongOnly: false,
        tags: ['Ignição + Continuação', 'OI + LSR + CVD', 'Forte vs BTC'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && oiBull(f) && f.lsrGreenBull && f.cvdBullConfirmed && f.hftIgnited && relBull(f) && f.rsi >= 49 && f.rsi <= 72 && f.distFromBaseAtr <= 2.7) ? 'LONG'
          : (!f.inDeadMidBox && bearOk(f) && f.oiGreenBear && f.lsrGreenBear && f.cvdBearConfirmed && f.hftIgnited && relBear(f) && f.rsi <= 51 && f.rsi >= 28 && f.distFromTopAtr <= 2.7) ? 'SHORT' : null
      },
      {
        id: 'IGN_BIDIRECTIONAL_CORE',
        name: '⚡ Transição Explosiva Dupla A+ (Ignição Long & Flush Short)',
        isLongOnly: false,
        tags: ['OI + LSR Sync', 'CVD Confirmado', 'EXP & BTC Alinhados'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && f.freshBullStart && oiBull(f) && f.lsrGreenBull && f.cvdBullConfirmed && f.hftIgnited && f.expRising && f.expBtcRising) ? 'LONG'
          : (!f.inDeadMidBox && bearOk(f) && f.freshBearStart && f.oiGreenBear && f.lsrGreenBear && f.cvdBearConfirmed && f.hftIgnited && f.expFalling && f.expBtcFalling) ? 'SHORT' : null
      },
      {
        id: 'IGN_BIDIRECTIONAL_74',
        name: '🔥 Sincronia 74+ Long & Short (Início da Onda + Anti-Trap)',
        isLongOnly: false,
        tags: ['Score ≥74', 'TPS Ativo', 'Sem Pavio Trap'],
        check: (f) => (!f.inDeadMidBox && bullOk(f) && f.freshBullStart && f.ignitionScoreLong >= 74 && f.hftIgnited) ? 'LONG'
          : (!f.inDeadMidBox && bearOk(f) && f.freshBearStart && f.ignitionScoreShort >= 74 && f.hftIgnited) ? 'SHORT' : null
      }
    ];

    return { longRules, bothRules, all: [...longRules, ...bothRules] };
  }

  function getRiskProfilesCatalog() {
    return [
      {
        pid: 'SURF_FRACTAL_MTF_LIQ',
        mode: 'FRACTAL_MTF_LIQ',
        label: '🧭 Surf Fractal MTF + Bússola Liquidez (Mantém 15m/1h e Sai Rápido no Topo Liq)',
        stopLabel: 'Fractal 15m+Liq',
        rrLabel: 'Onda Fractal'
      },
      {
        pid: 'SURF_LIQ_WYCKOFF_STEP',
        mode: 'LIQ_WYCKOFF_STEP',
        label: '🪜 Surf Escada de Liquidez & Wyckoff (Sobe Stop Pós-Limpeza + Trava no Vácuo)',
        stopLabel: 'Escada Liq+Wyckoff',
        rrLabel: 'Onda Máx 50%'
      },
      {
        pid: 'SURF_MEGA_RUNNER',
        mode: 'MEGA_WAVE_RUNNER',
        label: '🏄 Super Surf Runner (Sem Teto nos 40% Finais + 3 Parciais + Trail HTF)',
        stopLabel: 'Runner Livre',
        rrLabel: 'Super Surf'
      },
      {
        pid: 'SURF_CHANDELIER_CLIMAX',
        mode: 'CHANDELIER_CLIMAX',
        label: '💎 Surf Chandelier ATR + Dupla Parcial + Saída Clímax',
        stopLabel: 'Chandelier+HL',
        rrLabel: 'Surf Elite'
      },
      {
        pid: 'SURF_HL_STRUCT',
        mode: 'HL_TRAIL',
        label: '🌊 Surf por Pivôs Estruturais HTF (HL) + Liquidez',
        stopLabel: 'Trail HL',
        rrLabel: 'Surf Onda'
      },
      {
        pid: 'SURF_EMA21_WAVE',
        mode: 'EMA21_TRAIL',
        label: '🚀 Surf Tendência HTF (EMA21 Lock + BE em Liq 1)',
        stopLabel: 'EMA21 Surf',
        rrLabel: 'Onda Completa'
      },
      {
        pid: 'LIQ_POOLS_SPLIT',
        mode: 'LIQ_TARGETS',
        label: '🧲 Saída Direta nas Piscinas (Liq 1 & Liq 2)',
        stopLabel: 'Base+BE',
        rrLabel: 'Pools Liq.'
      }
    ];
  }

  return { ATOMIC_GATES, GATE_MAP, getBaseRulesCatalog, getRiskProfilesCatalog };
});

/**
 * MÓDULO 3 — js/strategy/wyckoff-scanner.js
 * Depende exclusivamente de: ./1-ingest-bridge.js e ./2-btc-liquidity.js
 * Responsabilidades:
 * 1. Juiz Institucional Wyckoff (As 3 Leis: Causa & Efeito, Esforço vs. Resultado, Oferta & Demanda).
 * 2. Funil Top-Down: Macro (1D/4h) -> Ponte (1h) -> Gatilho & Agulhadas (15m/5m/1m).
 * 3. Sincronia Encryptos (6 Pilares) + Layout HF (TPS 1m + Range R4 Laranja / R5 Vermelho).
 * 4. Caça a Reversões de Exaustão (Short -> Long / Long -> Short, Spring e UTAD) e Fases 1–8.
 * 5. Classificação determinística nas 6 Gavetas de Ação Wyckoff + Rankings do Scanner.
 * 6. Supergráfico Interativo estilo TradingView (Lightweight Charts) auto-montado na página,
 *    com zoom detalhado, liquidez multi-corretoras (±45%) e plotagem ON/OFF de estratégias Wyckoff.
 */

import { INGEST_STATE } from '../core/ingest-bridge.js';
import { BTC_LIQ_STATE, runBtcAndLiquidityPass } from '../market/btc-liquidity.js';

export const WYCKOFF_DRAWERS = Object.freeze({
  BUY_NOW: 'BUY_NOW',                     // 1. Comprar Agora (Spring / SOS + LPS 15m-5m)
  SELL_NOW: 'SELL_NOW',                   // 2. Vender Agora (UTAD / SOW + LPSY 15m-5m)
  BORDER_ALARM: 'BORDER_ALARM',           // 3. Alarme na Borda (Fase B / Causa intensa R4-R5)
  HFT_IGNITION: 'HFT_IGNITION',           // 4. Ignição HFT (Anomalia TPS 1m + OI + Range)
  EXHAUSTION_PROFIT: 'EXHAUSTION_PROFIT', // 5. Exaustão / Realizar Lucro (Clímax S->L / L->S)
  FORBIDDEN_NOISE: 'FORBIDDEN_NOISE'      // 6. Proibido / Ruído HFT / Dados Truncados
});

export const DRAWER_META = Object.freeze({
  [WYCKOFF_DRAWERS.BUY_NOW]: {
    id: WYCKOFF_DRAWERS.BUY_NOW,
    title: 'Comprar Agora',
    shortTitle: '1. Comprar Agora',
    subtitle: 'Spring / SOS + LPS (15m–5m)',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    accentText: 'text-emerald-400',
    icon: '🟢'
  },
  [WYCKOFF_DRAWERS.SELL_NOW]: {
    id: WYCKOFF_DRAWERS.SELL_NOW,
    title: 'Vender Agora',
    shortTitle: '2. Vender Agora',
    subtitle: 'UTAD / SOW + LPSY (15m–5m)',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    accentText: 'text-rose-400',
    icon: '🔴'
  },
  [WYCKOFF_DRAWERS.BORDER_ALARM]: {
    id: WYCKOFF_DRAWERS.BORDER_ALARM,
    title: 'Alarme na Borda',
    shortTitle: '3. Alarme Borda',
    subtitle: 'Fase B • Causa R4/R5',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    accentText: 'text-amber-400',
    icon: '🔔'
  },
  [WYCKOFF_DRAWERS.HFT_IGNITION]: {
    id: WYCKOFF_DRAWERS.HFT_IGNITION,
    title: 'Ignição HFT',
    shortTitle: '4. Ignição HFT',
    subtitle: 'TPS 1m Acelerando + OI',
    badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    accentText: 'text-cyan-300',
    icon: '⚡'
  },
  [WYCKOFF_DRAWERS.EXHAUSTION_PROFIT]: {
    id: WYCKOFF_DRAWERS.EXHAUSTION_PROFIT,
    title: 'Exaustão / Reversão',
    shortTitle: '5. Exaustão/Rev',
    subtitle: 'Clímax S➔L / L➔S',
    badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    accentText: 'text-purple-300',
    icon: '🔄'
  },
  [WYCKOFF_DRAWERS.FORBIDDEN_NOISE]: {
    id: WYCKOFF_DRAWERS.FORBIDDEN_NOISE,
    title: 'Proibido / Ruído',
    shortTitle: '6. Proibido/Ruído',
    subtitle: 'Micro-canal / Truncado',
    badgeClass: 'bg-slate-800 text-slate-400 border-slate-700',
    accentText: 'text-slate-400',
    icon: '⛔'
  }
});

export const WYCKOFF_STATE = {
  evaluations: new Map(),
  drawers: {
    [WYCKOFF_DRAWERS.BUY_NOW]: [],
    [WYCKOFF_DRAWERS.SELL_NOW]: [],
    [WYCKOFF_DRAWERS.BORDER_ALARM]: [],
    [WYCKOFF_DRAWERS.HFT_IGNITION]: [],
    [WYCKOFF_DRAWERS.EXHAUSTION_PROFIT]: [],
    [WYCKOFF_DRAWERS.FORBIDDEN_NOISE]: []
  },
  lastScanTs: 0
};

/* =========================================================================
 * 1. MOTOR DE JULGAMENTO WYCKOFF + SINCRONIA ENCRYPTOS + REVERSÕES
 * ========================================================================= */
export class WyckoffFlowJudge {
  static evaluateAsset(asset, btcContext) {
    if (!asset || !asset.valid || asset.truncated) {
      const blocked = {
        symbol: asset?.symbol || 'UNKNOWN',
        drawer: WYCKOFF_DRAWERS.FORBIDDEN_NOISE,
        drawerMeta: DRAWER_META[WYCKOFF_DRAWERS.FORBIDDEN_NOISE],
        wyckoffSetup: 'DADOS_INSUFICIENTES',
        setupLabel: 'Dados Incompletos / Truncados',
        expansionPhase: 0,
        phaseLabel: 'Descartado (Sem Séries Completas)',
        bias: 'WAIT',
        conclusionLabel: 'Descartado (Truncado)',
        scoreLong: 0,
        scoreShort: 0,
        compositeScore: -99,
        preExplosionScore: 0,
        hfScore: 0,
        pillars: { p1: false, p2: false, p3: false, p4: false, p5: false, p6: false, count: 0 },
        laws: {
          causeStrength: 0,
          maxRangeLevel: 0,
          rangeColorLabel: 'NORMAL (R0)',
          effortAbsorption: false,
          cleanDisplacementUp: false,
          cleanDisplacementDown: false,
          rsAllPositive: false,
          rsAllNegative: false,
          smartMoneyBuyingDivergence: false,
          retailTrappedLongs: false
        },
        traps: { longTrapRisk: false, shortTrapSignal: false, wickNeedleReclaim: false, spoofingWarning: false },
        topDown: {
          macroBias: 'INDEFINIDO',
          bridgeBias: 'INDEFINIDO',
          triggerBias: 'INDEFINIDO',
          macroScore: 0,
          triggerScore: 0,
          magnetBias: 'N/D'
        }
      };
      if (asset) asset.evaluation = blocked;
      return blocked;
    }

    const isBtc = asset.isBtc;
    const liq = asset.liquidity;

    // -----------------------------------------------------------------------
    // A. AS 3 LEIS DE WYCKOFF EM MICROESTRUTURA
    // -----------------------------------------------------------------------
    const maxIntradayRange = asset.maxIntradayRange;
    const maxRange = asset.maxRangeAny;
    const causeStrength = Math.round(
      maxRange * 14 +
      (asset.oiTrend['4h'] > 0 ? Math.min(20, asset.oiTrend['4h'] * 1.5) : 0) +
      (asset.oiTrend['5m'] > 0 ? Math.min(20, asset.oiTrend['5m'] * 4) : 0)
    );

    const rangeColorLabel = maxRange >= 5
      ? 'VERMELHO (R5 Máximo)'
      : maxRange === 4
        ? 'LARANJA (R4 Intenso)'
        : maxRange === 3
          ? 'AMARELO (R3 Moderado)'
          : `NORMAL (R${Math.round(maxRange)})`;

    const highEffort = asset.tradesLevel['1m'] >= 2 || asset.tpsAccelRatio >= 1.65;
    const smallMove = Math.abs(asset.priceDelta5BarsPct) <= 0.18;
    const effortAbsorption = highEffort && smallMove;
    const cleanDisplacementUp = highEffort && asset.priceDelta5BarsPct > 0.22;
    const cleanDisplacementDown = highEffort && asset.priceDelta5BarsPct < -0.22;

    const rsAllPositive = !isBtc &&
      asset.expBtc['5m'] > 0 && asset.expBtc['15m'] > 0 && asset.expBtc['1h'] > 0 && asset.expBtc['4h'] > 0;
    const rsAllNegative = !isBtc &&
      asset.expBtc['5m'] < 0 && asset.expBtc['15m'] < 0 && asset.expBtc['1h'] < 0 && asset.expBtc['4h'] < 0;

    const smartMoneyBuyingDivergence = asset.oiTrend['5m'] > 0.4 && asset.lsrTrend['5m'] < -0.4;
    const retailTrappedLongs = asset.oiTrend['5m'] < -1.0 && (asset.lsr || 0) > 1.95 && asset.lsrTrend['5m'] >= -1.2;

    // -----------------------------------------------------------------------
    // B. FUNIL TOP-DOWN: MACRO (1D/4H) -> PONTE (1H) -> GATILHO (15M/5M/1M)
    // -----------------------------------------------------------------------
    const macroScore = Number((
      (asset.emaTrend['1D'] >= 2 ? 1.5 : asset.emaTrend['1D'] <= -2 ? -1.5 : 0) +
      (asset.emaTrend['4h'] >= 2 || asset.exp['4h'] > 1 ? 2.5 : asset.emaTrend['4h'] <= -2 || asset.exp['4h'] < -1 ? -2.5 : 0) +
      (asset.emaTrend['1h'] >= 2 || asset.exp['1h'] > 1 ? 2.0 : asset.emaTrend['1h'] <= -2 || asset.exp['1h'] < -1 ? -2.0 : 0) +
      (rsAllPositive ? 2.0 : rsAllNegative ? -2.0 : 0)
    ).toFixed(1));

    const triggerScore = Number((
      (asset.emaTrend['15m'] >= 2 ? 2.0 : asset.emaTrend['15m'] <= -2 ? -2.0 : 0) +
      (asset.emaTrend['5m'] >= 2 ? 2.0 : asset.emaTrend['5m'] <= -2 ? -2.0 : 0) +
      (asset.emaTrend['1m'] >= 4 ? 1.0 : asset.emaTrend['1m'] <= -4 ? -1.0 : 0) +
      ((asset.liveWs?.cvdUsd || 0) > 0 ? 1.2 : (asset.liveWs?.cvdUsd || 0) < 0 ? -1.2 : 0)
    ).toFixed(1));

    const macroBias = macroScore >= 2.0 ? 'ALTA (Demanda Macro)' : macroScore <= -2.0 ? 'BAIXA (Oferta Macro)' : 'LATERAL / CAUSA';
    const bridgeBias = (asset.exp['1h'] > 0.5 && (isBtc || asset.expBtc['1h'] > 0))
      ? 'PONTE COMPRADORA (1h)'
      : (asset.exp['1h'] < -0.5 && (isBtc || asset.expBtc['1h'] < 0))
        ? 'PONTE VENDEDORA (1h)'
        : 'TRANSIÇÃO (1h)';
    const triggerBias = triggerScore >= 2.0
      ? 'GATILHO LONG (15m/5m)'
      : triggerScore <= -2.0
        ? 'GATILHO SHORT (15m/5m)'
        : 'AGUARDANDO DISPARO';

    // -----------------------------------------------------------------------
    // C. DETECÇÃO DE AGULHADAS, ARMADILHAS & REVERSÕES DE EXAUSTÃO
    // -----------------------------------------------------------------------
    const nearTop = asset.price >= liq.highPool * 0.9982;
    const nearBottom = asset.price <= liq.lowPool * 1.0018;

    const recentSlice = asset.priceSeries.slice(-10);
    const minRecent = recentSlice.length ? Math.min(...recentSlice) : asset.price;
    const maxRecent = recentSlice.length ? Math.max(...recentSlice) : asset.price;
    const wickSweepLowReclaim = recentSlice.length >= 4 &&
      minRecent <= liq.lowPool * 1.0005 &&
      asset.price > minRecent * 1.0018 &&
      asset.emaTrend['1m'] > 0;
    const wickSweepHighReject = recentSlice.length >= 4 &&
      maxRecent >= liq.highPool * 0.9995 &&
      asset.price < maxRecent * 0.9982 &&
      asset.emaTrend['1m'] < 0;

    const shortTrapSignal =
      wickSweepLowReclaim ||
      (nearBottom && (effortAbsorption || asset.emaTrend['1m'] > 0) && asset.lsrTrend['5m'] < -1.0 && asset.oiTrend['5m'] >= 0) ||
      ((asset.fundingRate || 0) < -0.0001 && smartMoneyBuyingDivergence && asset.exp['5m'] > 0);

    const longTrapRisk =
      wickSweepHighReject ||
      (nearTop && effortAbsorption && (asset.lsr || 0) >= 2.15 && (asset.fundingRate || 0) >= 0.0002) ||
      (asset.priceDelta5BarsPct < -0.15 && asset.oiTrend['4h'] > 8 && (asset.lsr || 0) > 2.2 && asset.oiTrend['5m'] < -1.8);

    const sellingClimaxReversal =
      (asset.rsi['1D'] <= 30 || asset.rsi['1h'] <= 30) &&
      asset.oiTrend['5m'] < -0.5 &&
      (asset.emaTrend['1m'] >= 2 || asset.lsrTrend['5m'] < -1.5);

    const buyingClimaxReversal =
      (asset.rsi['15m'] >= 78 || asset.rsi['1h'] >= 78) &&
      asset.oiTrend['5m'] < -0.5 &&
      (asset.emaTrend['1m'] <= -2 || effortAbsorption);

    // -----------------------------------------------------------------------
    // D. SINCRONIA ENCRYPTOS (6 PILARES) & SCORES DE RANQUEAMENTO
    // -----------------------------------------------------------------------
    const p1 = isBtc ? (asset.exp['1h'] > 0 && asset.exp['5m'] >= -0.3) : (asset.expBtc['5m'] > 0.25 && asset.expBtc['1h'] > 0.25);
    const p2 = asset.oiTrend['5m'] > 0.4 || (asset.oiTrend['5m'] > 0 && asset.oiTrend['4h'] > 2.5);
    const p3 = asset.lsrTrend['5m'] < -0.5 || ((asset.lsr || 9) < 1.3 && asset.lsrTrend['4h'] < -3.0);
    const p4 = asset.tradesLevel['1m'] >= 1 || asset.tpsAccelRatio >= 1.3 || asset.tps1m >= 12;
    const p5 = maxIntradayRange >= 3 || asset.rangeLevel['4h'] >= 4;
    const p6 = (asset.rsi['5m'] >= 48 && asset.rsi['5m'] <= 74) && (asset.fundingRate === null || asset.fundingRate < 0.00035);
    const pillarCount = [p1, p2, p3, p4, p5, p6].filter(Boolean).length;

    let scoreLong = 15;
    if (!isBtc) {
      scoreLong += Math.max(-12, Math.min(20, asset.expBtc['5m'] * 1.8 + asset.expBtc['1h'] * 1.4 + asset.expBtc['4h'] * 0.5));
    } else {
      scoreLong += Math.max(-10, Math.min(14, asset.exp['1h'] * 1.5 + asset.oiTrend['4h'] * 0.5));
    }
    scoreLong += Math.max(-10, Math.min(18, asset.oiTrend['5m'] * 2.8 + asset.oiTrend['4h'] * 0.5));
    scoreLong += Math.max(-10, Math.min(16, -asset.lsrTrend['5m'] * 1.9 - asset.lsrTrend['4h'] * 0.15));
    scoreLong += Math.min(15, asset.tradesLevel['1m'] * 3.2 + Math.max(0, (asset.tpsAccelRatio - 1) * 8));
    scoreLong += maxIntradayRange >= 4 ? 12 : (maxIntradayRange === 3 ? 7 : (asset.rangeLevel['4h'] >= 4 ? 6 : 0));
    if (shortTrapSignal) scoreLong += 8;
    if ((asset.fundingRate || 0) < 0 && p2) scoreLong += 5;
    if (asset.rsi['5m'] > 78) scoreLong -= 9;
    scoreLong = Math.round(Math.max(4, Math.min(99, scoreLong)));

    let scoreShort = 15;
    if (!isBtc) {
      scoreShort += Math.max(-10, Math.min(22, -asset.expBtc['5m'] * 2.2 - asset.expBtc['1h'] * 1.8 - asset.expBtc['4h'] * 0.6));
    }
    if (retailTrappedLongs) {
      scoreShort += Math.min(22, Math.abs(asset.oiTrend['5m']) * 3.2 + ((asset.lsr || 2) - 1.7) * 8);
    } else if (asset.oiTrend['5m'] > 1.0 && asset.exp['5m'] < -0.5 && asset.emaTrend['1m'] <= -4) {
      scoreShort += Math.min(20, asset.oiTrend['5m'] * 2.5);
    }
    if (longTrapRisk) scoreShort += 10;
    if (asset.lsrTrend['5m'] > 0.5 && asset.exp['5m'] < 0) scoreShort += 9;
    if (asset.emaTrend['1m'] <= -4) scoreShort += 7;
    if (asset.tradesLevel['1m'] >= 1 && asset.exp['5m'] < 0) scoreShort += 7;
    scoreShort = Math.round(Math.max(4, Math.min(98, scoreShort)));

    const hfScore = Number((
      asset.tps1m * 0.45 +
      asset.tpsAccelRatio * 18 +
      asset.tradesLevel['1m'] * 12 +
      maxRange * 8 +
      (smartMoneyBuyingDivergence ? 18 : 0)
    ).toFixed(1));

    const preExplosionScore = Math.round(Math.min(99, Math.max(5,
      (maxRange >= 4 ? 28 : maxRange === 3 ? 16 : 4) +
      Math.max(0, Math.min(24, asset.oiTrend['5m'] * 4 + asset.oiTrend['4h'] * 1.2)) +
      Math.max(0, Math.min(20, -asset.lsrTrend['5m'] * 2.2)) +
      Math.min(18, (asset.tpsAccelRatio - 1) * 12 + asset.tradesLevel['1m'] * 4) +
      (rsAllPositive ? 12 : 0) -
      (asset.rsi['5m'] > 74 ? 15 : 0)
    )));

    // -----------------------------------------------------------------------
    // E. CLASSIFICAÇÃO NAS 8 FASES DE EXPANSÃO
    // -----------------------------------------------------------------------
    let expansionPhase = 3;
    let phaseLabel = 'Fase 3 • Transição / Ajuste';
    if (buyingClimaxReversal || sellingClimaxReversal) {
      expansionPhase = 8;
      phaseLabel = 'Fase 8 • Exaustão / Reversão de Clímax';
    } else if (cleanDisplacementUp && smartMoneyBuyingDivergence && asset.price >= liq.highPool * 0.999) {
      expansionPhase = 7;
      phaseLabel = 'Fase 7 • Expansão Confirmada (SOS)';
    } else if (pillarCount >= 4 && maxIntradayRange >= 3) {
      expansionPhase = 6;
      phaseLabel = 'Fase 6 • Pré-Rompimento / Squeeze';
    } else if (maxRange >= 4 && (asset.oiTrend['5m'] > 0 || asset.oiTrend['4h'] > 2)) {
      expansionPhase = 4;
      phaseLabel = 'Fase 4 • Compressão Intensa (R4/R5)';
    } else if (asset.tpsAccelRatio >= 1.45 || asset.tradesLevel['1m'] >= 2) {
      expansionPhase = 2;
      phaseLabel = 'Fase 2 • Ignição Algorítmica (HFT)';
    }

    // -----------------------------------------------------------------------
    // F. JUIZ DAS 6 GAVETAS DE AÇÃO WYCKOFF
    // -----------------------------------------------------------------------
    let drawer = WYCKOFF_DRAWERS.BORDER_ALARM;
    let wyckoffSetup = 'FASE_B_CONSTRUCAO_DE_CAUSA';
    let setupLabel = 'Fase B • Construção de Causa';
    let bias = 'OBSERVE';
    let conclusionLabel = 'Observar Borda';

    const btcAllowsLong = !btcContext || !btcContext.available || btcContext.favorsLong || rsAllPositive;

    if (liq.channelTooTight && asset.oiTrend['5m'] <= 0.2) {
      drawer = WYCKOFF_DRAWERS.FORBIDDEN_NOISE;
      wyckoffSetup = 'RUIDO_HFT_MICRO_CANAL';
      setupLabel = 'Ruído HFT (Canal < 0,35%)';
      bias = 'WAIT';
      conclusionLabel = 'Proibido (Micro-Canal)';
    } else if (isBtc) {
      drawer = WYCKOFF_DRAWERS.BORDER_ALARM;
      wyckoffSetup = 'FILTRO_MESTRE_BTC';
      setupLabel = btcContext?.label || 'Filtro Mestre BTC';
      bias = 'OBSERVE';
      conclusionLabel = 'Observar Bordas BTC';
    } else if (buyingClimaxReversal || sellingClimaxReversal) {
      drawer = WYCKOFF_DRAWERS.EXHAUSTION_PROFIT;
      wyckoffSetup = buyingClimaxReversal ? 'BUYING_CLIMAX_L_PARA_S' : 'SELLING_CLIMAX_S_PARA_L';
      setupLabel = buyingClimaxReversal ? 'Exaustão Topo (Long ➔ Short)' : 'Exaustão Fundo (Short ➔ Long)';
      bias = 'OBSERVE';
      conclusionLabel = buyingClimaxReversal ? 'Realizar Long / Vigiar UTAD' : 'Exaustão Fundo / Vigiar Spring';
    } else if (
      (shortTrapSignal && macroScore >= 0 && btcAllowsLong && scoreLong >= 62) ||
      (pillarCount >= 4 && scoreLong >= 68 && macroScore >= 1.5 && triggerScore >= 1.5 && btcAllowsLong)
    ) {
      drawer = WYCKOFF_DRAWERS.BUY_NOW;
      wyckoffSetup = shortTrapSignal ? 'WYCKOFF_SPRING_RECLAIM_15M_5M' : 'WYCKOFF_SOS_LPS_15M_5M';
      setupLabel = shortTrapSignal ? 'Spring & Reclaim (15m/5m)' : 'SOS + LPS Expansão (15m/5m)';
      bias = 'LONG';
      conclusionLabel = 'Possível Long';
    } else if (
      (longTrapRisk && triggerScore <= -1.5 && scoreShort >= 62) ||
      (scoreShort >= 66 && scoreShort > scoreLong + 8 && macroScore <= -1.0 && triggerScore <= -2.0)
    ) {
      drawer = WYCKOFF_DRAWERS.SELL_NOW;
      wyckoffSetup = longTrapRisk ? 'WYCKOFF_UTAD_LONG_TRAP_15M_5M' : 'WYCKOFF_SOW_LPSY_15M_5M';
      setupLabel = longTrapRisk ? 'UTAD / Long Trap (15m/5m)' : 'SOW + LPSY Queda (15m/5m)';
      bias = 'SHORT';
      conclusionLabel = 'Possível Short';
    } else if (
      (asset.tpsAccelRatio >= 1.55 || asset.tradesLevel['1m'] >= 2) &&
      maxRange >= 3 &&
      Math.abs(asset.oiTrend['5m']) >= 0.6
    ) {
      drawer = WYCKOFF_DRAWERS.HFT_IGNITION;
      wyckoffSetup = 'IGNICAO_HFT_TPS_SPIKE';
      setupLabel = 'Ignição HFT (Robôs Ativos)';
      bias = 'OBSERVE';
      conclusionLabel = 'Observar Ignição HFT';
    } else if (maxRange >= 3 || Math.abs(macroScore) >= 2.0 || scoreLong >= 56 || scoreShort >= 56) {
      drawer = WYCKOFF_DRAWERS.BORDER_ALARM;
      wyckoffSetup = 'FASE_B_AGUARDANDO_GATILHO';
      setupLabel = 'Fase B • Alarme na Borda';
      bias = 'OBSERVE';
      conclusionLabel = 'Alarme na Borda';
    } else {
      drawer = WYCKOFF_DRAWERS.FORBIDDEN_NOISE;
      wyckoffSetup = 'SEM_ASSIMETRIA_CLARA';
      setupLabel = 'Sem Assimetria / Lateral';
      bias = 'WAIT';
      conclusionLabel = 'Aguardar (Sem Fluxo)';
    }

    const compositeScore = Number((
      pillarCount * 11 +
      Math.max(scoreLong, scoreShort) * 0.45 +
      (drawer === WYCKOFF_DRAWERS.BUY_NOW || drawer === WYCKOFF_DRAWERS.SELL_NOW ? 18 : 0) +
      (drawer === WYCKOFF_DRAWERS.HFT_IGNITION ? 10 : 0) -
      (drawer === WYCKOFF_DRAWERS.FORBIDDEN_NOISE ? 40 : 0)
    ).toFixed(1));

    const evaluation = {
      symbol: asset.symbol,
      drawer,
      drawerMeta: DRAWER_META[drawer],
      wyckoffSetup,
      setupLabel,
      expansionPhase,
      phaseLabel,
      bias,
      conclusionLabel,
      scoreLong,
      scoreShort,
      compositeScore,
      preExplosionScore,
      hfScore,
      pillars: { p1, p2, p3, p4, p5, p6, count: pillarCount },
      laws: {
        causeStrength,
        maxRangeLevel: maxRange,
        rangeColorLabel,
        effortAbsorption,
        cleanDisplacementUp,
        cleanDisplacementDown,
        rsAllPositive,
        rsAllNegative,
        smartMoneyBuyingDivergence,
        retailTrappedLongs
      },
      traps: {
        longTrapRisk,
        shortTrapSignal,
        wickNeedleReclaim: wickSweepLowReclaim || wickSweepHighReject,
        spoofingWarning: liq.spoofingWarning
      },
      topDown: {
        macroBias,
        bridgeBias,
        triggerBias,
        macroScore,
        triggerScore,
        magnetBias: liq.magnetBias
      }
    };

    asset.evaluation = evaluation;
    return evaluation;
  }
}

/* =========================================================================
 * 2. VARREDURA COMPLETA DO MERCADO & RANKINGS ESPECIALIZADOS
 * ========================================================================= */
export function runWyckoffMarketScan() {
  const { btcContext } = runBtcAndLiquidityPass();

  const grouped = {
    [WYCKOFF_DRAWERS.BUY_NOW]: [],
    [WYCKOFF_DRAWERS.SELL_NOW]: [],
    [WYCKOFF_DRAWERS.BORDER_ALARM]: [],
    [WYCKOFF_DRAWERS.HFT_IGNITION]: [],
    [WYCKOFF_DRAWERS.EXHAUSTION_PROFIT]: [],
    [WYCKOFF_DRAWERS.FORBIDDEN_NOISE]: []
  };

  WYCKOFF_STATE.evaluations.clear();

  for (const asset of INGEST_STATE.assets) {
    const ev = WyckoffFlowJudge.evaluateAsset(asset, btcContext);
    WYCKOFF_STATE.evaluations.set(asset.symbol, ev);
    grouped[ev.drawer].push(asset);
  }

  for (const key of Object.keys(grouped)) {
    grouped[key].sort((a, b) => (b.evaluation?.compositeScore || 0) - (a.evaluation?.compositeScore || 0));
  }

  WYCKOFF_STATE.drawers = grouped;
  WYCKOFF_STATE.lastScanTs = Date.now();

  // Atualiza o badge de veredito Wyckoff no Supergráfico caso já esteja montado
  WyckoffTradingViewChart.updateVerdictBadge();

  return {
    btcContext,
    drawers: grouped,
    top10PreExplosion: getRankedOpportunities('pre_explosion', 10),
    top10Hf: getRankedOpportunities('hf', 10),
    top10Reversals: getRankedOpportunities('reversals', 10)
  };
}

export function getRankedOpportunities(mode = 'pre_explosion', limit = 10) {
  const validTradable = INGEST_STATE.assets.filter(
    (a) => a.valid && !a.isBtc && a.evaluation?.drawer !== WYCKOFF_DRAWERS.FORBIDDEN_NOISE
  );

  if (mode === 'hf') {
    return [...INGEST_STATE.assets]
      .filter((a) => a.valid && a.evaluation?.drawer !== WYCKOFF_DRAWERS.FORBIDDEN_NOISE)
      .sort((a, b) => (b.tps1m - a.tps1m) || ((b.evaluation?.hfScore || 0) - (a.evaluation?.hfScore || 0)))
      .slice(0, limit);
  }

  if (mode === 'reversals') {
    return [...validTradable]
      .sort((a, b) => {
        const aScore = (a.evaluation?.drawer === WYCKOFF_DRAWERS.EXHAUSTION_PROFIT ? 40 : 0) +
          (a.evaluation?.traps?.shortTrapSignal || a.evaluation?.traps?.longTrapRisk ? 25 : 0) +
          (a.evaluation?.compositeScore || 0);
        const bScore = (b.evaluation?.drawer === WYCKOFF_DRAWERS.EXHAUSTION_PROFIT ? 40 : 0) +
          (b.evaluation?.traps?.shortTrapSignal || b.evaluation?.traps?.longTrapRisk ? 25 : 0) +
          (b.evaluation?.compositeScore || 0);
        return bScore - aScore;
      })
      .slice(0, limit);
  }

  return [...validTradable]
    .sort((a, b) => {
      const aBoost = (a.evaluation?.drawer === WYCKOFF_DRAWERS.BUY_NOW || a.evaluation?.drawer === WYCKOFF_DRAWERS.SELL_NOW) ? 18 : 0;
      const bBoost = (b.evaluation?.drawer === WYCKOFF_DRAWERS.BUY_NOW || b.evaluation?.drawer === WYCKOFF_DRAWERS.SELL_NOW) ? 18 : 0;
      return ((b.evaluation?.preExplosionScore || 0) + bBoost) - ((a.evaluation?.preExplosionScore || 0) + aBoost);
    })
    .slice(0, limit);
}

/* =========================================================================
 * 3. SUPERGRÁFICO INTERATIVO ESTILO TRADINGVIEW + PLOTAGEM WYCKOFF & LIQUIDEZ
 * ========================================================================= */
export const WyckoffTradingViewChart = (() => {
  const state = {
    mounted: false,
    collapsed: false,
    symbol: '',
    tf: '15m',
    minWallUsd: 0,
    showLiquidity: true,
    showWyckoff: true,
    chart: null,
    candleSeries: null,
    volumeSeries: null,
    liqLines: [],
    wyckoffLines: [],
    candles: [],
    walls: [],
    ws: null
  };

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
    return `$${v.toFixed(0)}`;
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function getTerminalActiveSymbol() {
    const picker = document.getElementById('analysis-symbol-picker') || document.getElementById('reportSymbolSelect');
    const badge = document.getElementById('nav-active-symbol') || document.getElementById('navSelectedSym');
    return normSym(picker?.value || badge?.textContent || 'BTCUSDT');
  }

  async function fetchJsonSafe(url) {
    try {
      const res = await fetch(url);
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  function loadLightweightChartsLib() {
    return new Promise((resolve) => {
      if (window.LightweightCharts) return resolve(true);
      const existing = document.querySelector('script[data-lwc-lib]');
      if (existing) {
        existing.addEventListener('load', () => resolve(Boolean(window.LightweightCharts)));
        return;
      }
      const sc = document.createElement('script');
      sc.setAttribute('data-lwc-lib', '1');
      sc.src = 'https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js';
      sc.onload = () => resolve(true);
      sc.onerror = () => resolve(false);
      document.head.appendChild(sc);
    });
  }

  function updateVerdictBadge() {
    const badgeEl = document.getElementById('wyckoff-tv-verdict');
    if (!badgeEl) return;
    const ev = WYCKOFF_STATE.evaluations.get(state.symbol);
    if (!ev) {
      badgeEl.className = 'px-2 py-0.5 rounded-lg border text-[11px] font-mono bg-slate-900 text-slate-300 border-slate-700';
      badgeEl.textContent = `Análise Gráfica Direta • ${state.symbol}`;
      return;
    }
    badgeEl.className = `px-2 py-0.5 rounded-lg border text-[11px] font-mono font-bold ${ev.drawerMeta.badgeClass}`;
    badgeEl.textContent = `${ev.drawerMeta.icon} ${ev.setupLabel} • L:${ev.scoreLong} S:${ev.scoreShort}`;
  }

  function mountUI() {
    if (state.mounted || document.getElementById('wyckoff-tv-container')) return;
    const host = document.querySelector('main') || document.body;

    const section = document.createElement('section');
    section.id = 'wyckoff-tv-container';
    section.className = 'mb-4 bg-[#0b1222] border border-cyan-500/40 rounded-2xl p-3 sm:p-4 space-y-2.5 shadow-2xl';
    section.innerHTML = `
      <!-- Cabeçalho com Busca Dinâmica, Veredito Wyckoff e Recolher -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-mono text-[10px] font-extrabold">WYCKOFF TRADINGVIEW</span>
          <form id="wyckoff-tv-form" class="flex items-center gap-1">
            <input id="wyckoff-tv-input" type="text" value="${state.symbol}" placeholder="Ex: BTC, SOL" class="w-28 px-2.5 py-1 rounded-lg bg-[#060b14] border border-slate-700 text-xs font-mono font-bold text-white uppercase focus:outline-none focus:border-cyan-400" />
            <button type="submit" class="px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs">Abrir</button>
          </form>
          <span id="wyckoff-tv-verdict" class="px-2 py-0.5 rounded-lg border text-[11px] font-mono bg-slate-900 text-slate-300 border-slate-700">
            Carregando...
          </span>
        </div>

        <button id="wyckoff-tv-collapse" type="button" class="px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700">
          ▾ Ocultar Gráfico
        </button>
      </div>

      <!-- Corpo do Gráfico -->
      <div id="wyckoff-tv-body" class="space-y-2.5">
        <!-- Controles: Timeframes + Indicadores ON/OFF + Filtro de Ordens + Zoom -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1 bg-[#060b14] p-1 rounded-lg border border-slate-800 text-[11px] font-mono">
            ${['1m', '5m', '15m', '1h', '4h', '1d'].map((t) => `
              <button type="button" data-wtv-tf="${t}" class="px-2 py-0.5 rounded font-bold transition ${
                t === state.tf ? 'bg-cyan-400 text-slate-950' : 'text-slate-400 hover:text-white'
              }">${t.toUpperCase()}</button>
            `).join('')}
          </div>

          <div class="flex flex-wrap items-center gap-1.5 text-xs">
            <button id="wtv-toggle-wyckoff" type="button" class="px-2.5 py-1 rounded-lg font-bold border bg-emerald-500/20 text-emerald-300 border-emerald-400/60 transition">
              📐 Wyckoff: ON
            </button>
            <button id="wtv-toggle-liq" type="button" class="px-2.5 py-1 rounded-lg font-bold border bg-amber-500/20 text-amber-300 border-amber-400/60 transition">
              💧 Liquidez: ON
            </button>
            <select id="wtv-min-wall" class="px-2 py-1 rounded-lg bg-[#060b14] border border-slate-700 text-[11px] font-mono text-amber-300">
              <option value="0">Ordens: Todas</option>
              <option value="50000">Ordens &gt; $50K</option>
              <option value="250000">Ordens &gt; $250K</option>
              <option value="1000000">Baleias &gt; $1M</option>
            </select>
            <div class="flex items-center gap-1 bg-[#060b14] p-0.5 rounded-lg border border-slate-800">
              <button id="wtv-zoom-in" type="button" title="Zoom +" class="px-2 py-0.5 rounded hover:bg-slate-800 text-white font-mono font-bold">+</button>
              <button id="wtv-zoom-out" type="button" title="Zoom -" class="px-2 py-0.5 rounded hover:bg-slate-800 text-white font-mono font-bold">−</button>
              <button id="wtv-zoom-reset" type="button" title="Ajustar Tela" class="px-2 py-0.5 rounded hover:bg-slate-800 text-cyan-300 font-mono font-bold text-[11px]">⤢</button>
            </div>
          </div>
        </div>

        <!-- Barra de Status e Dica de Zoom Vertical -->
        <div id="wyckoff-tv-status" class="text-[11px] font-mono text-slate-400 flex flex-wrap justify-between gap-2 px-1">
          <span>Iniciando motor gráfico...</span>
          <span class="text-slate-500">Pinça p/ zoom • Arraste o eixo de preço à direita p/ ver paredes distantes</span>
        </div>

        <!-- Canvas Lightweight Charts (Zoom e Pan Horizontal/Vertical 100% livres) -->
        <div id="wyckoff-tv-mount" class="w-full h-[440px] sm:h-[540px] rounded-xl overflow-hidden border border-slate-800 bg-[#050914]"></div>
      </div>
    `;

    host.prepend(section);
    state.mounted = true;

    const mountEl = document.getElementById('wyckoff-tv-mount');
    state.chart = window.LightweightCharts.createChart(mountEl, {
      layout: {
        background: { color: '#050914' },
        textColor: '#94a3b8',
        fontFamily: '"JetBrains Mono", monospace'
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.35)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.35)' }
      },
      crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
      rightPriceScale: {
        borderColor: '#1e293b',
        autoScale: true,
        scaleMargins: { top: 0.12, bottom: 0.22 }
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true
      }
    });

    state.candleSeries = state.chart.addCandlestickSeries({
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444'
    });

    state.volumeSeries = state.chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: ''
    });
    state.volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 }
    });

    // Eventos da barra superior
    document.getElementById('wyckoff-tv-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      loadSymbol(document.getElementById('wyckoff-tv-input').value);
    });

    document.getElementById('wyckoff-tv-collapse').addEventListener('click', (ev) => {
      state.collapsed = !state.collapsed;
      const body = document.getElementById('wyckoff-tv-body');
      if (body) body.style.display = state.collapsed ? 'none' : '';
      ev.currentTarget.textContent = state.collapsed ? '▸ Mostrar Gráfico' : '▾ Ocultar Gráfico';
    });

    section.addEventListener('click', (ev) => {
      const tfBtn = ev.target.closest('[data-wtv-tf]');
      if (!tfBtn) return;
      state.tf = tfBtn.getAttribute('data-wtv-tf');
      section.querySelectorAll('[data-wtv-tf]').forEach((b) => {
        b.className = b === tfBtn
          ? 'px-2 py-0.5 rounded font-bold transition bg-cyan-400 text-slate-950'
          : 'px-2 py-0.5 rounded font-bold transition text-slate-400 hover:text-white';
      });
      loadAllData();
    });

    document.getElementById('wtv-toggle-wyckoff').addEventListener('click', (ev) => {
      state.showWyckoff = !state.showWyckoff;
      ev.currentTarget.textContent = state.showWyckoff ? '📐 Wyckoff: ON' : '📐 Wyckoff: OFF';
      ev.currentTarget.className = state.showWyckoff
        ? 'px-2.5 py-1 rounded-lg font-bold border bg-emerald-500/20 text-emerald-300 border-emerald-400/60 transition'
        : 'px-2.5 py-1 rounded-lg font-bold border bg-slate-900 text-slate-500 border-slate-800 transition';
      renderWyckoffOverlay();
    });

    document.getElementById('wtv-toggle-liq').addEventListener('click', (ev) => {
      state.showLiquidity = !state.showLiquidity;
      ev.currentTarget.textContent = state.showLiquidity ? '💧 Liquidez: ON' : '💧 Liquidez: OFF';
      ev.currentTarget.className = state.showLiquidity
        ? 'px-2.5 py-1 rounded-lg font-bold border bg-amber-500/20 text-amber-300 border-amber-400/60 transition'
        : 'px-2.5 py-1 rounded-lg font-bold border bg-slate-900 text-slate-500 border-slate-800 transition';
      renderLiquidityOverlay();
    });

    document.getElementById('wtv-min-wall').addEventListener('change', (ev) => {
      state.minWallUsd = Number(ev.target.value || 0);
      renderLiquidityOverlay();
    });

    // Zoom detalhado por botões (útil no celular)
    const adjustZoom = (factor) => {
      if (!state.chart) return;
      const ts = state.chart.timeScale();
      const range = ts.getVisibleLogicalRange();
      if (!range) return;
      const center = (range.from + range.to) / 2;
      const halfSpan = ((range.to - range.from) / 2) * factor;
      ts.setVisibleLogicalRange({ from: center - halfSpan, to: center + halfSpan });
    };

    document.getElementById('wtv-zoom-in').addEventListener('click', () => adjustZoom(0.65));
    document.getElementById('wtv-zoom-out').addEventListener('click', () => adjustZoom(1.45));
    document.getElementById('wtv-zoom-reset').addEventListener('click', () => {
      state.chart.timeScale().fitContent();
      state.chart.priceScale('right').applyOptions({ autoScale: true });
    });

    new ResizeObserver(() => {
      if (state.chart && mountEl.clientWidth > 0 && mountEl.clientHeight > 0) {
        state.chart.applyOptions({ width: mountEl.clientWidth, height: mountEl.clientHeight });
      }
    }).observe(mountEl);
  }

  // Agregador Multi-Corretoras: Binance Futures (1000) + Binance Spot (5000) + Bybit Linear + OKX Swap (±45%)
  async function fetchMultiExchangeLiquidity(sym, refPrice) {
    const base = sym.replace(/(USDT|USDC)$/, '');
    const [binPerp, binSpot, bybit, okx] = await Promise.all([
      fetchJsonSafe(`https://fapi.binance.com/fapi/v1/depth?symbol=${sym}&limit=1000`),
      fetchJsonSafe(`https://api.binance.com/api/v3/depth?symbol=${sym}&limit=5000`),
      fetchJsonSafe(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${sym}&limit=200`),
      fetchJsonSafe(`https://www.okx.com/api/v5/market/books?instId=${base}-USDT-SWAP&sz=400`)
    ]);

    const step = refPrice * 0.004;
    const buckets = new Map();
    const minP = refPrice * 0.55;
    const maxP = refPrice * 1.45;

    const ingest = (levels, side, tag) => {
      if (!Array.isArray(levels)) return;
      for (const lv of levels) {
        const p = parseFloat(lv[0]);
        const q = parseFloat(lv[1]);
        if (!Number.isFinite(p) || !Number.isFinite(q) || p < minP || p > maxP) continue;
        const usd = p * q;
        if (usd < 2500) continue;
        const key = `${side}|${Math.round(p / step)}`;
        const cur = buckets.get(key) || { wp: 0, usd: 0, side, tags: new Set() };
        cur.wp += p * usd;
        cur.usd += usd;
        cur.tags.add(tag);
        buckets.set(key, cur);
      }
    };

    if (binPerp) { ingest(binPerp.asks, 'ASK', 'PERP'); ingest(binPerp.bids, 'BID', 'PERP'); }
    if (binSpot) { ingest(binSpot.asks, 'ASK', 'SPOT'); ingest(binSpot.bids, 'BID', 'SPOT'); }
    if (bybit?.result) { ingest(bybit.result.a, 'ASK', 'PERP'); ingest(bybit.result.b, 'BID', 'PERP'); }
    if (okx?.data?.[0]) { ingest(okx.data[0].asks, 'ASK', 'PERP'); ingest(okx.data[0].bids, 'BID', 'PERP'); }

    const all = [];
    buckets.forEach((b) => {
      if (b.usd <= 0) return;
      const price = b.wp / b.usd;
      const distPct = ((price - refPrice) / refPrice) * 100;
      const mkt = b.tags.size > 1 ? 'P+S' : Array.from(b.tags)[0];
      all.push({ price, usd: b.usd, side: b.side, distPct, mkt });
    });

    const topAsks = all.filter((x) => x.side === 'ASK').sort((a, b) => b.usd - a.usd).slice(0, 12);
    const topBids = all.filter((x) => x.side === 'BID').sort((a, b) => b.usd - a.usd).slice(0, 12);
    return [...topAsks, ...topBids];
  }

  function renderLiquidityOverlay() {
    if (!state.candleSeries) return;
    state.liqLines.forEach((l) => state.candleSeries.removePriceLine(l));
    state.liqLines = [];
    if (!state.showLiquidity) return;

    const filtered = state.walls.filter((w) => w.usd >= state.minWallUsd);
    const maxUsd = Math.max(...filtered.map((w) => w.usd), 1);

    for (const w of filtered) {
      const isMega = w.usd >= maxUsd * 0.55;
      const isAsk = w.side === 'ASK';
      const line = state.candleSeries.createPriceLine({
        price: w.price,
        color: isMega ? '#facc15' : (isAsk ? 'rgba(244, 63, 94, 0.85)' : 'rgba(16, 185, 129, 0.85)'),
        lineWidth: isMega ? 2 : 1,
        lineStyle: isMega ? window.LightweightCharts.LineStyle.Solid : window.LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: true,
        title: `${isMega ? '🔥' : isAsk ? 'ASK' : 'BID'} ${fmtUsd(w.usd)} [${w.mkt}] (${w.distPct > 0 ? '+' : ''}${w.distPct.toFixed(1)}%)`
      });
      state.liqLines.push(line);
    }
  }

  // Plota as Estratégias Wyckoff diretamente nos candles (Spring, UTAD, SOS, SOW, Pavios e Caixa AR/SC)
  function renderWyckoffOverlay() {
    if (!state.candleSeries) return;
    state.wyckoffLines.forEach((l) => state.candleSeries.removePriceLine(l));
    state.wyckoffLines = [];

    if (!state.showWyckoff || state.candles.length < 25) {
      state.candleSeries.setMarkers([]);
      return;
    }

    const c = state.candles;
    const markers = [];

    for (let i = 18; i < c.length; i++) {
      const cur = c[i];
      const prev = c.slice(i - 18, i);
      const localHigh = Math.max(...prev.map((x) => x.high));
      const localLow = Math.min(...prev.map((x) => x.low));
      const avgVol = prev.reduce((acc, x) => acc + x.volume, 0) / prev.length;

      const body = Math.abs(cur.close - cur.open) || (cur.high - cur.low) * 0.1;
      const lowerWick = Math.min(cur.open, cur.close) - cur.low;
      const upperWick = cur.high - Math.max(cur.open, cur.close);

      // Confluência com parede de liquidez próxima (<= 0.6%)
      const nearWall = state.walls.some((w) => Math.abs(w.price - cur.close) / cur.close <= 0.006);

      // 1. SPRING (Varredura abaixo da mínima + pavio + reclaim)
      if (cur.low < localLow && cur.close > localLow && lowerWick > body * 0.75) {
        markers.push({
          time: cur.time,
          position: 'belowBar',
          color: '#10b981',
          shape: 'arrowUp',
          text: nearWall ? 'SPRING ★LIQ' : 'SPRING'
        });
      }
      // 2. UTAD (Varredura acima da máxima + pavio + rejeição)
      else if (cur.high > localHigh && cur.close < localHigh && upperWick > body * 0.75) {
        markers.push({
          time: cur.time,
          position: 'aboveBar',
          color: '#f43f5e',
          shape: 'arrowDown',
          text: nearWall ? 'UTAD ★LIQ' : 'UTAD'
        });
      }
      // 3. SOS (Rompimento de força com volume acima de 1.6x a média)
      else if (cur.close > localHigh && cur.close > cur.open && cur.volume > avgVol * 1.6) {
        markers.push({
          time: cur.time,
          position: 'belowBar',
          color: '#34d399',
          shape: 'arrowUp',
          text: 'SOS'
        });
      }
      // 4. SOW (Quebra de fraqueza com volume acima de 1.6x a média)
      else if (cur.close < localLow && cur.close < cur.open && cur.volume > avgVol * 1.6) {
        markers.push({
          time: cur.time,
          position: 'aboveBar',
          color: '#fb7185',
          shape: 'arrowDown',
          text: 'SOW'
        });
      }
      // 5. Agulhadas / Pavios de Absorção Extrema
      else if (lowerWick > body * 2.2 && cur.close >= cur.open) {
        markers.push({
          time: cur.time,
          position: 'belowBar',
          color: '#38bdf8',
          shape: 'circle',
          text: 'Pavio Compra'
        });
      } else if (upperWick > body * 2.2 && cur.close <= cur.open) {
        markers.push({
          time: cur.time,
          position: 'aboveBar',
          color: '#f59e0b',
          shape: 'circle',
          text: 'Pavio Venda'
        });
      }
    }

    state.candleSeries.setMarkers(markers.slice(-22));

    // Caixa de Causa Wyckoff (AR/UT Topo e SC/ST Fundo das últimas 45 velas)
    const boxSlice = c.slice(-48, -3);
    const boxHigh = Math.max(...boxSlice.map((x) => x.high));
    const boxLow = Math.min(...boxSlice.map((x) => x.low));

    state.wyckoffLines.push(
      state.candleSeries.createPriceLine({
        price: boxHigh,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: window.LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Wyckoff Topo (AR/UT)'
      }),
      state.candleSeries.createPriceLine({
        price: boxLow,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: window.LightweightCharts.LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Wyckoff Fundo (SC/ST)'
      })
    );
  }

  function connectLiveWs(sym, tf) {
    if (state.ws) {
      try { state.ws.close(); } catch (_) {}
      state.ws = null;
    }
    try {
      const ws = new WebSocket(`wss://fstream.binance.com/market/ws/${sym.toLowerCase()}@kline_${tf}`);
      state.ws = ws;
      ws.onmessage = (ev) => {
        try {
          const k = JSON.parse(ev.data)?.k;
          if (!k || !state.candleSeries) return;
          const bar = {
            time: Math.floor(k.t / 1000),
            open: parseFloat(k.o),
            high: parseFloat(k.h),
            low: parseFloat(k.l),
            close: parseFloat(k.c)
          };
          state.candleSeries.update(bar);
          if (state.volumeSeries) {
            state.volumeSeries.update({
              time: bar.time,
              value: parseFloat(k.q) || parseFloat(k.v) * bar.close,
              color: bar.close >= bar.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'
            });
          }
        } catch (_) {}
      };
    } catch (_) {}
  }

  async function loadAllData() {
    const status = document.getElementById('wyckoff-tv-status');
    if (status) status.firstElementChild.textContent = `⏳ Carregando ${state.symbol} (${state.tf.toUpperCase()}) + Book 4 Corretoras...`;
    updateVerdictBadge();

    let raw = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=${state.symbol}&interval=${state.tf}&limit=240`);
    let isSpotOnly = false;
    if (!Array.isArray(raw) || raw.length < 10) {
      raw = await fetchJsonSafe(`https://api.binance.com/api/v3/klines?symbol=${state.symbol}&interval=${state.tf}&limit=240`);
      isSpotOnly = true;
    }
    if (!Array.isArray(raw) || raw.length < 10) {
      if (status) status.firstElementChild.textContent = `⚠️ Par ${state.symbol} não encontrado na Binance.`;
      return;
    }

    state.candles = raw.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4])
    }));

    state.candleSeries.setData(state.candles);
    state.volumeSeries.setData(
      state.candles.map((x) => ({
        time: x.time,
        value: x.volume,
        color: x.close >= x.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'
      }))
    );
    state.chart.timeScale().fitContent();

    const lastPrice = state.candles[state.candles.length - 1].close;
    state.walls = await fetchMultiExchangeLiquidity(state.symbol, lastPrice);

    renderLiquidityOverlay();
    renderWyckoffOverlay();
    if (!isSpotOnly) connectLiveWs(state.symbol, state.tf);

    if (status) {
      status.firstElementChild.textContent = `✅ ${state.symbol} (${state.tf.toUpperCase()}) • ${state.walls.length} paredes (Binance Perp+Spot + Bybit + OKX)`;
    }
  }

  function loadSymbol(rawSym) {
    const target = normSym(rawSym || getTerminalActiveSymbol());
    if (!target) return;
    state.symbol = target;
    const inp = document.getElementById('wyckoff-tv-input');
    if (inp) inp.value = target;
    loadAllData();
  }

  async function boot() {
    const ok = await loadLightweightChartsLib();
    if (!ok) return;
    state.symbol = getTerminalActiveSymbol();
    mountUI();
    loadAllData();

    // Sincroniza automaticamente com qualquer clique/troca de moeda no restante do site
    document.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-open-symbol]');
      if (el) {
        setTimeout(() => loadSymbol(el.getAttribute('data-open-symbol')), 90);
      } else if (ev.target.closest('#btc-banner-select')) {
        setTimeout(() => loadSymbol('BTCUSDT'), 90);
      }
    });

    document.addEventListener('change', (ev) => {
      if (ev.target && (ev.target.id === 'analysis-symbol-picker' || ev.target.id === 'reportSymbolSelect')) {
        loadSymbol(ev.target.value);
      }
    });

    window.addEventListener('eassets:data', () => {
      setTimeout(() => {
        updateVerdictBadge();
        loadSymbol(getTerminalActiveSymbol());
      }, 150);
    });
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 300));
    } else {
      setTimeout(boot, 300);
    }
  }

  return { loadSymbol, updateVerdictBadge, reload: loadAllData };
})();

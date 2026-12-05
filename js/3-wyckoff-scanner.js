/**
 * MÓDULO 3 — js/3-wyckoff-scanner.js
 * Depende exclusivamente de: ./1-ingest-bridge.js e ./2-btc-liquidity.js
 * Responsabilidades:
 * 1. Juiz Gráfico e de Fluxo Wyckoff (Causa & Efeito, Esforço vs. Resultado, Oferta & Demanda).
 * 2. Detecção de Spring (Short -> Long), UTAD / Long Trap (Long -> Short) e Reversões de Exaustão.
 * 3. Integração com Zonas de Liquidez / Paredes (CoinGlass / Legend / Large Orders) e filtro de ruído.
 * 4. Funil Top-Down (Macro 1D/4h -> Ponte 1h -> Gatilho 15m/5m/1m), 6 Gavetas e Rankings.
 */

import { INGEST_STATE } from './1-ingest-bridge.js';
import { runBtcAndLiquidityPass } from './2-btc-liquidity.js';

export const WYCKOFF_DRAWERS = Object.freeze({
  BUY_NOW: 'BUY_NOW',
  SELL_NOW: 'SELL_NOW',
  BORDER_ALARM: 'BORDER_ALARM',
  HFT_IGNITION: 'HFT_IGNITION',
  EXHAUSTION_PROFIT: 'EXHAUSTION_PROFIT',
  FORBIDDEN_NOISE: 'FORBIDDEN_NOISE'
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
 * 1. MOTOR GRÁFICO E DE FLUXO WYCKOFF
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
        patterns: {
          springConfirmed: false,
          utadConfirmed: false,
          shortToLongExhaustion: false,
          longToShortExhaustion: false,
          liquidityTargetBias: 'NEUTRO'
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
    // C. SPRING, UTAD / LONG TRAP, EXAUSTÃO & ZONAS DE LIQUIDEZ
    // -----------------------------------------------------------------------
    const nearTop = asset.price >= liq.highPool * 0.9982;
    const nearBottom = asset.price <= liq.lowPool * 1.0018;

    const recentSlice = asset.priceSeries.slice(-10);
    const minRecent = recentSlice.length ? Math.min(...recentSlice) : asset.price;
    const maxRecent = recentSlice.length ? Math.max(...recentSlice) : asset.price;

    // Varredura inferior com retorno rápido para dentro da faixa (reclaim)
    const wickSweepLowReclaim = recentSlice.length >= 4 &&
      minRecent <= liq.lowPool * 1.0005 &&
      asset.price > minRecent * 1.0018 &&
      asset.price >= liq.lowPool * 0.9995 &&
      asset.emaTrend['1m'] >= 0;

    // Varredura superior com rejeição de volta para baixo da estrutura
    const wickSweepHighReject = recentSlice.length >= 4 &&
      maxRecent >= liq.highPool * 0.9995 &&
      asset.price < maxRecent * 0.9982 &&
      asset.price <= liq.highPool * 1.0005 &&
      asset.emaTrend['1m'] <= 0;

    const flowSupportsLongReversal =
      asset.lsrTrend['5m'] < -0.5 &&
      asset.oiTrend['5m'] >= -0.5 &&
      (asset.tpsAccelRatio >= 1.2 || asset.tradesLevel['1m'] >= 1) &&
      (isBtc || asset.expBtc['5m'] >= -0.4);

    const flowSupportsShortReversal =
      ((asset.lsr || 0) >= 1.9 || asset.lsrTrend['5m'] > 0.3 || retailTrappedLongs) &&
      (effortAbsorption || asset.oiTrend['5m'] < -0.5 || asset.emaTrend['1m'] <= -2) &&
      (isBtc || asset.expBtc['5m'] <= 0.4);

    // SPRING: varredura da mínima/liquidez inferior + reclaim + fluxo comprador/saída de varejo
    const springConfirmed = !liq.channelTooTight && (
      wickSweepLowReclaim ||
      (nearBottom && flowSupportsLongReversal && asset.emaTrend['1m'] > 0)
    );

    // UTAD: varredura da máxima/liquidez superior + rejeição + fluxo vendedor/absorção
    const utadConfirmed = !liq.channelTooTight && (
      wickSweepHighReject ||
      (nearTop && flowSupportsShortReversal && asset.emaTrend['1m'] < 0)
    );

    const shortTrapSignal = springConfirmed ||
      ((asset.fundingRate || 0) < -0.0001 && smartMoneyBuyingDivergence && asset.exp['5m'] > 0);

    const longTrapRisk = utadConfirmed ||
      (nearTop && effortAbsorption && (asset.lsr || 0) >= 2.15 && (asset.fundingRate || 0) >= 0.0002) ||
      (asset.priceDelta5BarsPct < -0.15 && asset.oiTrend['4h'] > 8 && (asset.lsr || 0) > 2.2 && asset.oiTrend['5m'] < -1.8);

    // Exaustão direcional (Short -> Long e Long -> Short)
    const shortToLongExhaustion =
      springConfirmed ||
      ((asset.rsi['1D'] <= 30 || asset.rsi['1h'] <= 30) &&
        asset.oiTrend['5m'] < -0.5 &&
        (asset.emaTrend['1m'] >= 2 || asset.lsrTrend['5m'] < -1.5));

    const longToShortExhaustion =
      utadConfirmed ||
      ((asset.rsi['15m'] >= 78 || asset.rsi['1h'] >= 78) &&
        asset.oiTrend['5m'] < -0.5 &&
        (asset.emaTrend['1m'] <= -2 || effortAbsorption));

    const liquidityTargetBias = liq.totalAboveUsd > liq.totalBelowUsd * 1.25
      ? `Alvos superiores / Buy-Stops (+${liq.distHighPct}%)`
      : liq.totalBelowUsd > liq.totalAboveUsd * 1.25
        ? `Alvos inferiores / Sell-Stops (-${liq.distLowPct}%)`
        : `Zonas bilaterais (+${liq.distHighPct}% / -${liq.distLowPct}%)`;

    // -----------------------------------------------------------------------
    // D. SINCRONIA ENCRYPTOS (6 PILARES) & SCORES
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
    if (springConfirmed) scoreLong += 11;
    else if (shortTrapSignal) scoreLong += 8;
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
    if (utadConfirmed) scoreShort += 11;
    else if (longTrapRisk) scoreShort += 10;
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
      (rsAllPositive ? 12 : 0) +
      (springConfirmed ? 8 : 0) -
      (asset.rsi['5m'] > 74 ? 15 : 0)
    )));

    // -----------------------------------------------------------------------
    // E. FASES DE EXPANSÃO (1 A 8) & CLASSIFICAÇÃO NAS 6 GAVETAS
    // -----------------------------------------------------------------------
    let expansionPhase = 3;
    let phaseLabel = 'Fase 3 • Transição / Ajuste';
    if (longToShortExhaustion || shortToLongExhaustion) {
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
    } else if (
      (springConfirmed && macroScore >= -0.5 && btcAllowsLong && scoreLong >= 60) ||
      (pillarCount >= 4 && scoreLong >= 68 && macroScore >= 1.5 && triggerScore >= 1.5 && btcAllowsLong)
    ) {
      drawer = WYCKOFF_DRAWERS.BUY_NOW;
      wyckoffSetup = springConfirmed ? 'WYCKOFF_SPRING_RECLAIM_15M_5M' : 'WYCKOFF_SOS_LPS_15M_5M';
      setupLabel = springConfirmed ? 'Spring & Reclaim (Short ➔ Long)' : 'SOS + LPS Expansão (15m/5m)';
      bias = 'LONG';
      conclusionLabel = 'Possível Long';
    } else if (
      (utadConfirmed && triggerScore <= -1.0 && scoreShort >= 60) ||
      (scoreShort >= 66 && scoreShort > scoreLong + 8 && macroScore <= -1.0 && triggerScore <= -2.0)
    ) {
      drawer = WYCKOFF_DRAWERS.SELL_NOW;
      wyckoffSetup = utadConfirmed ? 'WYCKOFF_UTAD_LONG_TRAP_15M_5M' : 'WYCKOFF_SOW_LPSY_15M_5M';
      setupLabel = utadConfirmed ? 'UTAD / Long Trap (Long ➔ Short)' : 'SOW + LPSY Queda (15m/5m)';
      bias = 'SHORT';
      conclusionLabel = 'Possível Short';
    } else if (longToShortExhaustion || shortToLongExhaustion) {
      drawer = WYCKOFF_DRAWERS.EXHAUSTION_PROFIT;
      wyckoffSetup = longToShortExhaustion ? 'EXAUSTAO_TOPO_LONG_PARA_SHORT' : 'EXAUSTAO_FUNDO_SHORT_PARA_LONG';
      setupLabel = longToShortExhaustion ? 'Exaustão Topo (Long ➔ Short)' : 'Exaustão Fundo (Short ➔ Long)';
      bias = 'OBSERVE';
      conclusionLabel = longToShortExhaustion ? 'Realizar Long / Vigiar Reversão Short' : 'Exaustão Queda / Vigiar Reversão Long';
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
      (drawer === WYCKOFF_DRAWERS.HFT_IGNITION ? 10 : 0) +
      (springConfirmed || utadConfirmed ? 8 : 0) -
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
      patterns: {
        springConfirmed,
        utadConfirmed,
        shortToLongExhaustion,
        longToShortExhaustion,
        liquidityTargetBias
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
        const aRev = (a.evaluation?.drawer === WYCKOFF_DRAWERS.EXHAUSTION_PROFIT ? 40 : 0) +
          (a.evaluation?.patterns?.springConfirmed || a.evaluation?.patterns?.utadConfirmed ? 30 : 0) +
          (a.evaluation?.compositeScore || 0);
        const bRev = (b.evaluation?.drawer === WYCKOFF_DRAWERS.EXHAUSTION_PROFIT ? 40 : 0) +
          (b.evaluation?.patterns?.springConfirmed || b.evaluation?.patterns?.utadConfirmed ? 30 : 0) +
          (b.evaluation?.compositeScore || 0);
        return bRev - aRev;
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

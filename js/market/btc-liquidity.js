/**
 * MÓDULO 2 — js/market/btc-liquidity.js
 * Depende exclusivamente de: ./1-ingest-bridge.js
 * Responsabilidades:
 * 1. BitcoinRegimeAnalyzer: Filtro Mestre de Regime do BTCUSDT (conflito Macro 4h R4/R5 vs Choque HFT 5m/1m).
 * 2. LiquidityMapper: Mapeamento granular de piscinas de liquidez (Buy-Stops acima / Sell-Stops abaixo),
 *    detecção de Topos/Fundos Iguais (Equal Highs/Lows), fusão com paredes táticas (5m/15m) e macro
 *    (CoinGlass Legend / Large Orderbook / Binance L2) e alerta de Spoofing.
 */

import {
  INGEST_STATE,
  fmtPrice,
  fmtSigned,
  fmtCompactUsd
} from '../core/ingest-bridge.js';

export const BTC_LIQ_STATE = {
  btcContext: null,
  lastComputedTs: 0
};

/* =========================================================================
 * 1. FILTRO MESTRE DE CONTEXTO: REGIME DO BITCOIN (BTCUSDT)
 * ========================================================================= */
export class BitcoinRegimeAnalyzer {
  static evaluate(btcAsset) {
    if (!btcAsset || !btcAsset.valid) {
      return {
        available: false,
        regime: 'UNKNOWN',
        label: 'BTC Sem Dados no Snapshot',
        tone: 'neutral',
        favorsLong: true,
        favorsShort: true,
        macroInstitutionalAccum: false,
        intradayFlush: false,
        upperTrigger: null,
        lowerTrigger: null,
        summary: 'BTCUSDT ausente no recorte enviado; valide suporte/resistência do BTC antes de abrir exposição.'
      };
    }

    const r4h = btcAsset.rangeLevel['4h'] || 0;
    const oi4h = btcAsset.oiTrend['4h'] || 0;
    const lsr4h = btcAsset.lsrTrend['4h'] || 0;
    const oi5m = btcAsset.oiTrend['5m'] || 0;
    const lsr5m = btcAsset.lsrTrend['5m'] || 0;
    const ema1m = btcAsset.emaTrend['1m'] || 0;
    const ema5m = btcAsset.emaTrend['5m'] || 0;
    const exp5m = btcAsset.exp['5m'] || 0;
    const exp15m = btcAsset.exp['15m'] || 0;
    const exp1h = btcAsset.exp['1h'] || 0;

    // Acumulação institucional no 4h (Range Laranja/Vermelho R4-R5 + OI subindo + Varejo saindo)
    const macroInstitutionalAccum = r4h >= 4 && oi4h > 2.0 && lsr4h < -5.0;

    // Choque/Flush de HFT no 5m/1m (limpeza de alavancados)
    const intradayFlush =
      ((btcAsset.tradesLevel['5m'] >= 3 || btcAsset.tradesLevel['1m'] >= 2) && oi5m < -1.5) ||
      (exp5m < -1.2 && ema1m <= -4 && oi5m < -2.0);

    const shortTermBull = ema5m >= 2 || (exp1h > 1.0 && (btcAsset.emaTrend['15m'] || 0) >= 0);
    const shortTermBear = ema5m <= -2 && exp15m < 0;

    const liq = btcAsset.liquidity || LiquidityMapper.mapAsset(btcAsset);

    let regime = 'NEUTRAL_RANGE';
    let label = '🔵 Transição / Teste de Liquidez';
    let tone = 'neutral';
    let summary = `BTC em equilíbrio entre $${fmtPrice(liq.lowPool)} e $${fmtPrice(liq.highPool)}. Exija gatilho sem antecipar rompimentos.`;

    if (macroInstitutionalAccum && intradayFlush) {
      regime = 'POST_SHOCK_MACRO_ACCUMULATION';
      label = `🟠 Mega-Compressão 4h (R${Math.round(r4h)}) + Flush 5m`;
      tone = 'bull';
      summary = `BTC limpa alavancagem no 5m (OI ${fmtSigned(oi5m, 1)}) dentro de forte acumulação institucional no 4h (OI 4h ${fmtSigned(oi4h, 1)} | LSR 4h ${fmtSigned(lsr4h, 1)}). Priorize altcoins com força relativa positiva contra o BTC.`;
    } else if (intradayFlush) {
      regime = 'INTRADAY_LONG_FLUSH';
      label = '⚠️ Alerta Flush / Desalavancagem 5m';
      tone = 'warn';
      summary = `BTC em limpeza rápida no 5m (OI ${fmtSigned(oi5m, 1)} | EMA 1m ${ema1m}). Evite compras sem defesa; priorize apenas altcoins desacopladas (exp_btc > 0) ou ponta Short nas mais fracas.`;
    } else if (macroInstitutionalAccum) {
      regime = 'MACRO_4H_CAUSE_BUILDING';
      label = `🟠 Compressão Institucional 4h (R${Math.round(r4h)})`;
      tone = 'bull';
      summary = `BTC constrói causa intensa no 4h (OI ${fmtSigned(oi4h, 1)} | LSR ${fmtSigned(lsr4h, 1)}). Janela favorável para altcoins líderes em Sincronia Encryptos.`;
    } else if (shortTermBull && oi5m >= 0) {
      regime = 'BULLISH_EXPANSION';
      label = '🟢 Fluxo Favorável (Tendência Intraday Alta)';
      tone = 'bull';
      summary = `BTC sustenta estrutura compradora (exp 1h ${fmtSigned(exp1h, 1)}), favorecendo rompimentos e capturas de liquidez nas líderes.`;
    } else if (shortTermBear && oi5m > 0) {
      regime = 'BEARISH_EXPANSION';
      label = '🔴 Pressão Vendedora Intraday';
      tone = 'warn';
      summary = `BTC com inclinação negativa no 5m/15m e entrada de OI vendedor; redobre rigor nos stops comprados e favoreça setups Short/UTAD.`;
    }

    return {
      available: true,
      price: btcAsset.price,
      regime,
      label,
      tone,
      macroInstitutionalAccum,
      intradayFlush,
      favorsLong: !shortTermBear || macroInstitutionalAccum,
      favorsShort: !shortTermBull || intradayFlush,
      upperTrigger: liq.highPool,
      lowerTrigger: liq.lowPool,
      lsr5m,
      oi5m,
      summary
    };
  }
}

/* =========================================================================
 * 2. MAPEADOR GRANULAR DE LIQUIDEZ & PAREDES (SERIES + LEGEND + LARGE ORDERS)
 * ========================================================================= */
export class LiquidityMapper {
  static mapAsset(asset) {
    const p = asset.price;
    const series = Array.isArray(asset.priceSeries) ? asset.priceSeries : [p];
    const pack = asset.rawLiquidityPack || null;

    // 1. Mapeamento estrutural sobre a série observada (topos/fundos iguais e swing)
    let structuralHigh = p * 1.0075;
    let structuralLow = p * 0.9925;
    let equalHighTouches = 1;
    let equalLowTouches = 1;

    if (series.length >= 4) {
      const recent = series.slice(-36);
      const maxP = Math.max(...recent);
      const minP = Math.min(...recent);
      structuralHigh = maxP > p * 1.0003 ? maxP : p * 1.0045;
      structuralLow = minP < p * 0.9997 ? minP : p * 0.9955;

      const tolHi = structuralHigh * 0.0008;
      const tolLo = structuralLow * 0.0008;
      equalHighTouches = Math.max(1, recent.filter((x) => Math.abs(x - maxP) <= tolHi).length);
      equalLowTouches = Math.max(1, recent.filter((x) => Math.abs(x - minP) <= tolLo).length);
    }

    // 2. Fusão com paredes reais (CoinGlass Legend / Large Orderbook / Binance L2) quando disponíveis
    const tacUp = pack?.tacticalWallsAbove?.[0] || pack?.poolsAbove?.[0] || null;
    const tacDn = pack?.tacticalWallsBelow?.[0] || pack?.poolsBelow?.[0] || null;
    const macroUp = pack?.macroWallsAbove?.[0] || pack?.poolsAbove?.[1] || null;
    const macroDn = pack?.macroWallsBelow?.[0] || pack?.poolsBelow?.[1] || null;

    const highPool = (tacUp && tacUp.price > p) ? tacUp.price : structuralHigh;
    const lowPool = (tacDn && tacDn.price < p) ? tacDn.price : structuralLow;

    const macroHighPool = (macroUp && macroUp.price > highPool)
      ? macroUp.price
      : Math.max(highPool * 1.016, p * 1.02);
    const macroLowPool = (macroDn && macroDn.price < lowPool)
      ? macroDn.price
      : Math.min(lowPool * 0.984, p * 0.98);

    const distHighPct = Number((((highPool - p) / p) * 100).toFixed(2));
    const distLowPct = Number((((p - lowPool) / p) * 100).toFixed(2));
    const channelWidthPct = lowPool > 0 ? Number((((highPool - lowPool) / lowPool) * 100).toFixed(2)) : 0;

    // 3. Invalidação estrutural logo além da piscina de liquidez
    const bufferPct = Math.max(0.0022, Math.min(0.0065, (channelWidthPct / 100) * 0.35));
    const invalidationLow = Number((lowPool * (1 - bufferPct)).toPrecision(7));
    const invalidationHigh = Number((highPool * (1 + bufferPct)).toPrecision(7));

    // 4. Detecção de Ímã Dominante & Alerta de Spoofing
    const totalAboveUsd = pack?.totalAboveUsd || 0;
    const totalBelowUsd = pack?.totalBelowUsd || 0;
    let magnetBias = 'NEUTRO (Equilíbrio Bilateral)';

    if (totalAboveUsd > 0 || totalBelowUsd > 0) {
      if (totalAboveUsd > totalBelowUsd * 1.35) {
        magnetBias = `ACIMA (${fmtCompactUsd(totalAboveUsd)} vs ${fmtCompactUsd(totalBelowUsd)})`;
      } else if (totalBelowUsd > totalAboveUsd * 1.35) {
        magnetBias = `ABAIXO (${fmtCompactUsd(totalBelowUsd)} vs ${fmtCompactUsd(totalAboveUsd)})`;
      } else {
        magnetBias = `BILATERAL (${fmtCompactUsd(totalAboveUsd)} / ${fmtCompactUsd(totalBelowUsd)})`;
      }
    } else if (equalHighTouches >= 2 && equalHighTouches > equalLowTouches) {
      magnetBias = `ACIMA (Topos Iguais • ${equalHighTouches} toques)`;
    } else if (equalLowTouches >= 2 && equalLowTouches > equalHighTouches) {
      magnetBias = `ABAIXO (Fundos Iguais • ${equalLowTouches} toques)`;
    } else if (distHighPct < distLowPct * 0.75) {
      magnetBias = `ACIMA (Piscina a +${distHighPct}%)`;
    } else if (distLowPct < distHighPct * 0.75) {
      magnetBias = `ABAIXO (Piscina a -${distLowPct}%)`;
    }

    const cancelled1h = pack?.summary?.cancelled1h || 0;
    const placed1h = pack?.summary?.placed1h || 0;
    const spoofingWarning = placed1h > 0 && cancelled1h > placed1h * 1.5;

    const mapped = {
      hasOrderbook: Boolean(pack && (pack.poolsAbove?.length || pack.poolsBelow?.length)),
      source: pack?.source || 'Microestrutura Série 1m (Snapshot)',
      structuralHigh,
      structuralLow,
      highPool,
      lowPool,
      macroHighPool,
      macroLowPool,
      invalidationLow,
      invalidationHigh,
      equalHighTouches,
      equalLowTouches,
      equalHighs: equalHighTouches >= 2,
      equalLows: equalLowTouches >= 2,
      distHighPct,
      distLowPct,
      channelWidthPct,
      channelTooTight: channelWidthPct > 0 && channelWidthPct < 0.35,
      magnetBias,
      spoofingWarning,
      totalAboveUsd,
      totalBelowUsd,
      poolsAbove: pack?.poolsAbove || [{ price: highPool, usd: null, distPct: distHighPct }],
      poolsBelow: pack?.poolsBelow || [{ price: lowPool, usd: null, distPct: -distLowPct }],
      tacticalWallsAbove: pack?.tacticalWallsAbove || [],
      tacticalWallsBelow: pack?.tacticalWallsBelow || [],
      macroWallsAbove: pack?.macroWallsAbove || [],
      macroWallsBelow: pack?.macroWallsBelow || []
    };

    asset.liquidity = mapped;
    return mapped;
  }
}

/* =========================================================================
 * 3. ENRIQUECIMENTO EM LOTE SOBRE O ESTADO DO MÓDULO 1
 * ========================================================================= */
export function runBtcAndLiquidityPass() {
  for (const asset of INGEST_STATE.assets) {
    LiquidityMapper.mapAsset(asset);
  }
  const btc = INGEST_STATE.assetMap.get('BTCUSDT') || INGEST_STATE.assetMap.get('BTCUSDC') || null;
  BTC_LIQ_STATE.btcContext = BitcoinRegimeAnalyzer.evaluate(btc);
  BTC_LIQ_STATE.lastComputedTs = Date.now();
  return BTC_LIQ_STATE;
}

/**
 * PARTE 2/5 DO MOTOR — MATRIZ CAUSAL VELA A VELA, BASE DINÂMICA MTF, TRIDENTE PRÉ-LTB & 6 PILARES
 * Arquivo Oficial: js/market/feature-matrix.js
 * Global / Node:   window.EncryptosFeatureMatrix (v5.2.0 Modular — Base Dinâmica EMA21/Caixa + Anti-Falso-Vácuo + TPS 1D)
 *
 * O que mudou na v5.2.0:
 *  1. BASE DINÂMICA EM ESTRUTURA ASCENDENTE / ACUMULAÇÃO MTF (Cura do "Base: 4.3 ATR"):
 *     Quando a moeda constrói fundos ascendentes sobre a EMA 21 / prateleira curta ou acumulação MTF (15m/1h/4h R3-R5),
 *     ancora distFromBaseAtr no degrau estrutural real (Caixa / Prateleira 5v / EMA 21) em vez do fundo antigo de 10 velas,
 *     destravando rompimentos de LTB/Caixa (caso POWERUSDT/EDENUSDT) enquanto continua vetando velas soltas esticadas.
 *  2. FIM DO FALSO "VÁCUO/UTAD" EM SQUEEZE / TRIDENTE REAL:
 *     Impede que liquidityVacuumTop dispare falsamente durante rompimentos sustentados pelo Tridente
 *     (Dinheiro Novo OI↑ + Robôs HFT + Força vs BTC > 0) antes de o LSR começar a cair, mantendo o alerta
 *     100% ativo para exaustões reais (OI caindo / Short Covering + pavio de rejeição >= 38% em topo).
 *  3. BASE FIEL DE HFT (TPS) SEM 30M NO eASSETS:
 *     Calcula a aceleração real usando trades_minute:1m/5m contra a média diária real (trades:1D / 86400) e a mediana
 *     da compressão quando a coluna 30m está desligada no painel (evitando o falso 0.98x em 121/s vs 124/s).
 *  4. FASE 1 PRÉ-LTB DO LSR + INJEÇÃO MTF 15M/1H/4H:
 *     Reconhece dominância estrutural vendida (LSR <= 1.05 c/ OI↑) e ignição Pré-Break LTB com Tridente completo,
 *     preservando 100% os 16 índices canônicos de vec16 e zero look-ahead bias.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.EncryptosFeatureMatrix = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (deps) {
  const {
    DEFAULT_CONFIG,
    TF_SEC,
    calcEmaValues,
    calcRsiValues,
    calcAtrValues,
    normSym,
    readEassetsScalar,
    readEassetsSeries,
    resolveCoinExternalFeeds,
    aggregateTimelineWindow
  } = deps || {};

  // Escala fractal causal: quantas barras do TF atual equivalem ao TF de Manutenção (Surf) e ao TF de Causa Macro
  const FRACTAL_SCALE = Object.freeze({
    '1m':  { surfBars: 15, macroBars: 60 },
    '3m':  { surfBars: 5,  macroBars: 20 },
    '5m':  { surfBars: 3,  macroBars: 12 },
    '15m': { surfBars: 4,  macroBars: 16 },
    '30m': { surfBars: 2,  macroBars: 8 },
    '1h':  { surfBars: 4,  macroBars: 16 },
    '4h':  { surfBars: 3,  macroBars: 6 },
    '1d':  { surfBars: 2,  macroBars: 5 }
  });

  function clamp16(v, lo = -1, hi = 1) {
    if (!Number.isFinite(v)) return 0;
    return v < lo ? lo : (v > hi ? hi : Number(v.toFixed(4)));
  }

  function calcMedianPositive(arr, fallbackVal = 1) {
    if (!Array.isArray(arr) || !arr.length) return Math.max(0.15, fallbackVal || 1);
    const valid = [];
    for (let i = 0; i < arr.length; i++) {
      const n = Number(arr[i]);
      if (Number.isFinite(n) && n > 0) valid.push(n);
    }
    if (!valid.length) return Math.max(0.15, fallbackVal || 1);
    valid.sort((a, b) => a - b);
    const mid = valid.length >> 1;
    const med = (valid.length & 1) === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) * 0.5;
    return Math.max(0.15, med);
  }

  function encodeBarVec16(f) {
    const gRoot = typeof globalThis !== 'undefined' ? globalThis : null;
    if (gRoot?.EncryptosFeature16?.createCanonicalEncoder) {
      try {
        if (!encodeBarVec16._enc) {
          encodeBarVec16._enc = gRoot.EncryptosFeature16.createCanonicalEncoder({ clamp: clamp16 });
        }
        return encodeBarVec16._enc(f);
      } catch (_) {}
    }

    const rng = Math.max(f.macroRangeLvl || 0, f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const isBtc = f.symbol === 'BTCUSDT';
    const expBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const rsi = Number(f.rsi) || 50;
    const oiScore = f.shortCoveringOnly
      ? -0.30
      : ((f.newMoneyOiBull ?? f.oiGreenBull) ? 0.72 : -0.45) + (f.cvdBullConfirmed ? 0.22 : 0);
    const sweepReload = f.wyckoffReaccumSweepLps
      ? 0.92
      : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.86 : -0.15) + ((f.lowerWickPct || 0) >= 0.26 ? 0.14 : 0);
    const liqCorridor = f.liquidityVacuumTop
      ? -0.90
      : (f.hasLiquidityAbove ? 0.82 : Math.tanh(((Number(f.roomToResAtr) || 2) - 1.25) / 1.8));

    return [
      clamp16(oiScore),
      clamp16((f.strictLsrDrop ? 0.72 : (f.lsrSafeMinutoZero ? 0.20 : -0.45)) + (f.negativeFundingSqueeze ? 0.22 : 0)),
      clamp16(((rng - 2) / 3) * 0.85),
      clamp16(Math.tanh(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
      clamp16(Math.tanh((Number(f.cvdImb4Pct) || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp16(Math.tanh(expBtc / 4.5) + (f.heldHigherLowVsBtc ? 0.25 : 0)),
      clamp16(sweepReload),
      clamp16((f.rangeReleaseUp && !f.inDecisionZone ? 0.78 : (f.inDeadMidBox ? -0.60 : (f.inDecisionZone ? -0.35 : 0))) + ((f.closePos || 0.5) >= 0.62 ? 0.22 : -0.20)),
      clamp16(f.noBullRejectWick ? 0.60 : -0.65),
      clamp16(f.wyckoffReaccumSweepLps ? 0.75 : (1.0 - (Number(f.distFromBaseAtr) || 1.5) / 2.3)),
      clamp16(Math.tanh((Number(f.exp) || 0) / 5.0)),
      clamp16(rsi >= 48 && rsi <= 68 ? 0.85 : rsi > 75 ? -0.90 : 0.20),
      clamp16(f.btcRegimeOkBull && f.fundingSafeBull ? 0.75 : -0.65),
      clamp16(liqCorridor),
      clamp16(Math.tanh(((Number(f.volRatio) || 1) - 1.0) / 1.1)),
      clamp16((Number(f.ema) || 0) / 6)
    ];
  }

  function buildFeatureMatrix(ctx = {}) {
    const symbol = normSym(ctx.symbol || 'BTCUSDT');
    const isBtc = symbol === 'BTCUSDT';
    const tf = String(ctx.tf || '15m').toLowerCase();
    const tfSec = (TF_SEC && TF_SEC[tf]) || 900;
    const fScale = FRACTAL_SCALE[tf] || FRACTAL_SCALE['15m'];
    const maxCrowdedFunding = Number(DEFAULT_CONFIG?.maxCrowdedFunding ?? 0.00045);

    const c = Array.isArray(ctx.candles) ? ctx.candles : [];
    if (c.length < 35) return [];

    const feeds = resolveCoinExternalFeeds(symbol, ctx);
    const { coinEas, btcEas = null, timelineRows, cloudHistory, mtf } = feeds;

    const closes = c.map((x) => x.close);
    const e9 = calcEmaValues(closes, 9);
    const e21 = calcEmaValues(closes, 21);
    const e50 = calcEmaValues(closes, 50);
    const e100 = calcEmaValues(closes, 100);
    const rsiArr = calcRsiValues(closes, 14);
    const atrArr = calcAtrValues(c, 14);

    // EMAs fractais equivalentes ao Tempo Gráfico de Manutenção/Surf (15m/1h)
    const htfEmaFast = calcEmaValues(closes, Math.min(180, 9 * fScale.surfBars));
    const htfEmaSlow = calcEmaValues(closes, Math.min(300, 21 * fScale.surfBars));

    const btcList = Array.isArray(ctx.btcCandles) ? ctx.btcCandles : [];
    const btcCloses = btcList.map((b) => b.close);
    const btcE9 = calcEmaValues(btcCloses, 9);
    const btcE21 = calcEmaValues(btcCloses, 21);
    const btcInfoByTime = new Map();
    for (let bi = 0; bi < btcList.length; bi++) {
      const b = btcList[bi];
      if (!b || !Number.isFinite(b.time) || !Number.isFinite(b.close)) continue;
      const bPrev4 = btcList[Math.max(0, bi - 4)]?.close || b.close;
      const bLowPrev8 = bi >= 16 ? Math.min(...btcList.slice(bi - 16, bi - 8).map((x) => x.low)) : b.low;
      const bLowLast8 = bi >= 8 ? Math.min(...btcList.slice(bi - 8, bi + 1).map((x) => x.low)) : b.low;
      btcInfoByTime.set(b.time, {
        close: b.close,
        ret4Pct: ((b.close - bPrev4) / Math.max(1e-9, bPrev4)) * 100,
        bullTrend: btcE9[bi] >= btcE21[bi] * 0.999,
        madeLowerLow: bLowLast8 < bLowPrev8 * 0.9995
      });
    }

    let lastBtcInfo = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const ratioCloses = c.map((bar) => {
      if (btcInfoByTime.has(bar.time)) lastBtcInfo = btcInfoByTime.get(bar.time);
      return isBtc ? bar.close : bar.close / Math.max(1e-9, lastBtcInfo.close);
    });
    const rFast = calcEmaValues(ratioCloses, 6);
    const rSlow = calcEmaValues(ratioCloses, 18);

    const easFrScalar = readEassetsScalar(coinEas, 'fr', null);
    const liveFunding = Number.isFinite(ctx.fundingRate)
      ? ctx.fundingRate
      : (easFrScalar !== null ? easFrScalar : readEassetsScalar(coinEas, 'funding_rate', null));

    // Telemetria HFT robusta do eAssets (funciona mesmo com o intervalo 30m desligado!)
    let easTrueBurstTps = 0;
    let easTrueDailyAvgTps = 0;
    let easTrue30mTps = 0;
    let easTrue5mTps = 0;
    let easTrueMaxTrdLvl = 0;
    let easPreRatio = 0;
    let easHtfAccumMax = 0;

    if (coinEas) {
      const trMin1 = readEassetsScalar(coinEas, 'trades_minute:1m', null);
      const trMin5 = readEassetsScalar(coinEas, 'trades_minute:5m', null);
      const trMin30 = readEassetsScalar(coinEas, 'trades_minute:30m', null);
      const trades1D = readEassetsScalar(coinEas, 'trades:1D', null);
      const tps1Raw = readEassetsScalar(coinEas, 'trades_second:1m', null);
      const tps5Raw = readEassetsScalar(coinEas, 'trades_second:5m', null);
      const tps30Raw = readEassetsScalar(coinEas, 'trades_second:30m', null);

      const tps1Eff = (tps1Raw !== null && tps1Raw > 0) ? tps1Raw : (trMin1 !== null && trMin1 > 0 ? trMin1 / 60 : 0);
      easTrue5mTps = (tps5Raw !== null && tps5Raw > 0) ? tps5Raw : (trMin5 !== null && trMin5 > 0 ? trMin5 / 60 : tps1Eff);
      easTrue30mTps = (tps30Raw !== null && tps30Raw > 0) ? tps30Raw : (trMin30 !== null && trMin30 > 0 ? trMin30 / 60 : 0);
      easTrueDailyAvgTps = (trades1D !== null && trades1D > 0) ? (trades1D / 86400) : 0;
      easTrueBurstTps = Math.max(tps1Eff, easTrue5mTps * 0.92);

      const tl1 = readEassetsScalar(coinEas, 'trades_level:1m', null) || 0;
      const tl5 = readEassetsScalar(coinEas, 'trades_level:5m', null) || 0;
      const tl15 = readEassetsScalar(coinEas, 'trades_level:15m', null) || 0;
      const tl1h = readEassetsScalar(coinEas, 'trades_level:1h', null) || 0;
      easTrueMaxTrdLvl = Math.max(tl1, tl5, tl15, tl1h, (trMin1 || 0) >= 1200 ? 2 : ((trMin1 || 0) >= 750 ? 1 : 0));

      if (Number.isFinite(Number(coinEas.__tpsRatio)) && Number(coinEas.__tpsRatio) > 0) {
        easPreRatio = Number(coinEas.__tpsRatio);
      }

      const r15 = readEassetsScalar(coinEas, 'range_level:15m', null) || readEassetsScalar(coinEas, 'range_level:30m', null) || 0;
      const r1h = readEassetsScalar(coinEas, 'range_level:1h', null) || 0;
      const r4h = readEassetsScalar(coinEas, 'range_level:4h', null) || 0;
      easHtfAccumMax = Math.max(r15, r1h, r4h);
    }

    const hydrateDerivPts = (directPts, histField, easKey) => {
      if (Array.isArray(directPts) && directPts.length) return [...directPts];
      if (cloudHistory.length >= 2) {
        const pts = cloudHistory
          .filter((h) => Number.isFinite(h[histField]) && h[histField] > 0 && Number.isFinite(h.ts))
          .map((h) => ({ time: Math.floor(h.ts / 1000), value: h[histField] }));
        if (pts.length) return pts;
      }
      if (coinEas) {
        const ser = readEassetsSeries(coinEas, easKey, '5m');
        if (ser.length >= 3) {
          const lastT = c[c.length - 1].time;
          return ser
            .map((v, idx) => ({ time: lastT - (ser.length - 1 - idx) * 300, value: v }))
            .filter((p) => Number.isFinite(p.value) && p.value > 0);
        }
      }
      return [];
    };
    const oiPts = hydrateDerivPts(ctx.oiPoints, 'oi', 'oi');
    const lsrPts = hydrateDerivPts(ctx.lsrPoints, 'lsr', 'lsr');

    const tpsSeries = new Array(c.length).fill(0);
    const trdLvlSeries = new Array(c.length).fill(0);
    const expSeries = new Array(c.length).fill(0);
    const expBtcSeries = new Array(c.length).fill(0);
    const emaScoreSeries = new Array(c.length).fill(0);
    const rangeLvlSeries = new Array(c.length).fill(0);
    const macroRangeSeries = new Array(c.length).fill(1);
    const barDeltaUsdSeries = new Array(c.length).fill(0);
    const easTailFlags = new Array(c.length).fill(false);

    const macroWinShort = Math.max(12, Math.min(90, fScale.macroBars * 2));
    const macroWinLong = Math.max(38, Math.min(220, fScale.macroBars * 6));

    for (let i = 0; i < c.length; i++) {
      const bar = c[i];
      const rawTrades = bar.trades > 0 ? bar.trades : Math.round((bar.volume / Math.max(1e-9, bar.close)) * 0.25);
      tpsSeries[i] = Number((rawTrades / tfSec).toFixed(2));

      // Mediana causal das últimas 16 velas (imune a picos únicos de Flush/Pânico)
      const baseWindow = i >= 2 ? tpsSeries.slice(Math.max(0, i - 16), i) : [];
      const baseMed = calcMedianPositive(baseWindow, tpsSeries[i]);
      const ratio = tpsSeries[i] / Math.max(0.2, baseMed);
      trdLvlSeries[i] = ratio >= 3.2 ? 5 : ratio >= 2.4 ? 4 : ratio >= 1.8 ? 3 : ratio >= 1.45 ? 2 : ratio >= 1.2 ? 1 : 0;

      expSeries[i] = Number((((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000).toFixed(2));
      expBtcSeries[i] = isBtc ? 0 : Number((((rFast[i] - rSlow[i]) / Math.max(1e-9, rSlow[i])) * 1000).toFixed(2));
      emaScoreSeries[i] = (bar.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 1 : -1) + (e50[i] > e100[i] ? 1 : -1);

      if (i >= 20) {
        const w10 = c.slice(i - 10, i + 1);
        const w38 = c.slice(Math.max(0, i - 38), i + 1);
        const span10 = Math.max(...w10.map((x) => x.high)) - Math.min(...w10.map((x) => x.low));
        const span38 = Math.max(1e-9, Math.max(...w38.map((x) => x.high)) - Math.min(...w38.map((x) => x.low)));
        const cr = span10 / span38;
        rangeLvlSeries[i] = cr <= 0.25 ? 5 : cr <= 0.35 ? 4 : cr <= 0.46 ? 3 : cr <= 0.60 ? 2 : 1;

        // Causa Fractal equivalente ao 1h/4h (impede falsas caixas de 10 minutos no 1m/5m)
        const wMacS = c.slice(Math.max(0, i - macroWinShort), i + 1);
        const wMacL = c.slice(Math.max(0, i - macroWinLong), i + 1);
        const spMacS = Math.max(...wMacS.map((x) => x.high)) - Math.min(...wMacS.map((x) => x.low));
        const spMacL = Math.max(1e-9, Math.max(...wMacL.map((x) => x.high)) - Math.min(...wMacL.map((x) => x.low)));
        const crMac = spMacS / spMacL;
        macroRangeSeries[i] = crMac <= 0.28 ? 5 : crMac <= 0.39 ? 4 : crMac <= 0.52 ? 3 : crMac <= 0.66 ? 2 : 1;
      }

      const totV = Math.max(bar.volume, 1e-9);
      const buyV = Number.isFinite(bar.takerBuyVol) && bar.takerBuyVol > 0 ? bar.takerBuyVol : totV * (bar.close >= bar.open ? 0.54 : 0.46);
      barDeltaUsdSeries[i] = 2 * buyV - totV;
    }

    const easOiTrendTail = new Array(c.length).fill(null);
    const easLsrTrendTail = new Array(c.length).fill(null);
    let eassetsInjectedBars = 0;

    if (coinEas && c.length > 0) {
      const injectTail = (baseKey, targetArr, allowScalar = true) => {
        const ser = readEassetsSeries(coinEas, baseKey, tf);
        if (ser.length > 1) {
          const offset = c.length - ser.length;
          for (let s = 0; s < ser.length; s++) {
            const idx = offset + s;
            if (idx >= 0 && idx < c.length && ser[s] !== null) {
              targetArr[idx] = ser[s];
              easTailFlags[idx] = true;
            }
          }
          if (ser.length > eassetsInjectedBars) eassetsInjectedBars = Math.min(c.length, ser.length);
        } else if (allowScalar) {
          const val = readEassetsScalar(coinEas, baseKey, tf);
          if (val !== null) {
            targetArr[c.length - 1] = val;
            easTailFlags[c.length - 1] = true;
            if (!eassetsInjectedBars) eassetsInjectedBars = 1;
          }
        }
      };
      injectTail('trades_second', tpsSeries, tf === '1m');
      injectTail('trades_level', trdLvlSeries);
      injectTail('exp', expSeries);
      if (!isBtc) injectTail('exp_btc', expBtcSeries);
      injectTail('range_level', rangeLvlSeries);
      injectTail('ema_trend', emaScoreSeries);
      injectTail('rsi', rsiArr);

      const derivCandidates = tf === '15m'
        ? ['15m', '5m', '30m', '4h']
        : ((tf === '1m' || tf === '3m' || tf === '5m') ? ['5m', '15m'] : [tf, '1h', '4h', '5m']);
      for (let dc = 0; dc < derivCandidates.length; dc++) {
        const sfx = derivCandidates[dc];
        if (coinEas[`oi_trend:${sfx}`] != null) { injectTail(`oi_trend:${sfx}`, easOiTrendTail); break; }
      }
      for (let dc = 0; dc < derivCandidates.length; dc++) {
        const sfx = derivCandidates[dc];
        if (coinEas[`lsr_trend:${sfx}`] != null) { injectTail(`lsr_trend:${sfx}`, easLsrTrendTail); break; }
      }
    }

    const tlWindowByBar = new Array(c.length).fill(null);
    let tlPtr = 0, timelineBarsMatched = 0;
    for (let i = 0; i < c.length && timelineRows.length > 0; i++) {
      const res = aggregateTimelineWindow(timelineRows, tlPtr, c[i].time, c[i].time + tfSec, isBtc);
      tlPtr = res.nextPtr;
      if (res.matched) {
        tlWindowByBar[i] = res.matched;
        timelineBarsMatched++;
        if (res.matched.tps > 0) tpsSeries[i] = res.matched.tps;
        if (res.matched.trdLvl > trdLvlSeries[i]) trdLvlSeries[i] = res.matched.trdLvl;
        if (res.matched.exp !== null) expSeries[i] = res.matched.exp;
        if (!isBtc && res.matched.expBtc !== null) expBtcSeries[i] = res.matched.expBtc;
        if (res.matched.rangeLvl > rangeLvlSeries[i]) rangeLvlSeries[i] = res.matched.rangeLvl;
      }
    }

    let oiPtr = 0, lsrPtr = 0, oiFast = 0, oiSlow = 0, lsrFast = 0, lsrSlow = 0;
    const kFast = 2 / 5, kSlow = 2 / 13;
    const confirmedSwingHighs = [], confirmedSwingLows = [];
    let lastSwingHigh = c[0].high, lastSwingLow = c[0].low;
    let lastHtfSwingLow = c[0].low, lastHtfSwingHigh = c[0].high;
    let lastSweptLiquidityLow = c[0].low, lastSweptLiquidityHigh = c[0].high;
    let runningBtc = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const oiAligned = new Array(c.length).fill(null);
    const lsrAligned = new Array(c.length).fill(null);
    const features = new Array(c.length);
    const htfWing = Math.max(3, Math.min(12, fScale.surfBars * 2));

    for (let i = 0; i < c.length; i++) {
      // Pivôs locais causais (2 velas confirmadas à direita: p = i - 2)
      let newPivotLow = null, newPivotHigh = null;
      if (i >= 4) {
        const p = i - 2, cp = c[p];
        if (cp.high >= c[p - 1].high && cp.high >= c[p - 2].high && cp.high >= c[p + 1].high && cp.high >= c[p + 2].high) {
          lastSwingHigh = cp.high;
          newPivotHigh = cp.high;
          confirmedSwingHighs.push({ idx: p, price: cp.high });
          if (confirmedSwingHighs.length > 36) confirmedSwingHighs.shift();
        }
        if (cp.low <= c[p - 1].low && cp.low <= c[p - 2].low && cp.low <= c[p + 1].low && cp.low <= c[p + 2].low) {
          lastSwingLow = cp.low;
          newPivotLow = cp.low;
          confirmedSwingLows.push({ idx: p, price: cp.low });
          if (confirmedSwingLows.length > 36) confirmedSwingLows.shift();
        }
      }

      // Pivô Fractal de Tempo Gráfico Superior (15m/1h) estritamente causal (htfWing barras à direita)
      let htfNewPivotLow = null, htfNewPivotHigh = null;
      if (i >= htfWing * 2) {
        const hp = i - htfWing;
        let isHtfLow = true, isHtfHigh = true;
        for (let w = 1; w <= htfWing; w++) {
          if (c[hp].low > c[hp - w].low || c[hp].low > c[hp + w].low) isHtfLow = false;
          if (c[hp].high < c[hp - w].high || c[hp].high < c[hp + w].high) isHtfHigh = false;
          if (!isHtfLow && !isHtfHigh) break;
        }
        if (isHtfLow) { lastHtfSwingLow = c[hp].low; htfNewPivotLow = c[hp].low; }
        if (isHtfHigh) { lastHtfSwingHigh = c[hp].high; htfNewPivotHigh = c[hp].high; }
      }

      const cur = c[i], t = cur.time;
      if (btcInfoByTime.has(t)) runningBtc = btcInfoByTime.get(t);
      const atr = Math.max(atrArr[i], cur.close * 0.0025);
      const span = Math.max(cur.high - cur.low, cur.close * 0.0002);
      const closePos = (cur.close - cur.low) / span;
      const upperWickPct = (cur.high - Math.max(cur.open, cur.close)) / span;
      const lowerWickPct = (Math.min(cur.open, cur.close) - cur.low) / span;
      const noBullRejectWick = upperWickPct <= 0.42 && closePos >= 0.54;
      const noBearRejectWick = lowerWickPct <= 0.42 && closePos <= 0.46;

      const totVol = Math.max(cur.volume, 1e-9);
      const takerBuyUsd = Number.isFinite(cur.takerBuyVol) && cur.takerBuyVol > 0 ? cur.takerBuyVol : totVol * (cur.close >= cur.open ? 0.54 : 0.46);
      const takerBuyPct = (takerBuyUsd / totVol) * 100;

      let sumDelta4 = 0, sumVol4 = 0;
      for (let k = Math.max(0, i - 3); k <= i; k++) {
        sumDelta4 += barDeltaUsdSeries[k];
        sumVol4 += Math.max(c[k].volume, 1e-9);
      }
      const cvdImb4Pct = (sumDelta4 / Math.max(1e-9, sumVol4)) * 100;

      const prev5 = i >= 5 ? c.slice(i - 5, i) : c.slice(0, Math.max(1, i));
      const prev10 = i >= 10 ? c.slice(i - 10, i) : c.slice(0, Math.max(1, i));
      const prev20 = i >= 20 ? c.slice(i - 20, i) : prev10;
      const low4 = i >= 4 ? Math.min(cur.low, c[i - 1].low, c[i - 2].low, c[i - 3].low) : cur.low;
      const high4 = i >= 4 ? Math.max(cur.high, c[i - 1].high, c[i - 2].high, c[i - 3].high) : cur.high;
      const shelfLow5 = prev5.length ? Math.min(...prev5.map((x) => x.low)) : cur.low;
      const shelfHigh5 = prev5.length ? Math.max(...prev5.map((x) => x.high)) : cur.high;
      const low10 = prev10.length ? Math.min(...prev10.map((x) => x.low)) : cur.low;
      const high10 = prev10.length ? Math.max(...prev10.map((x) => x.high)) : cur.high;
      const avgVol = prev20.length ? prev20.reduce((s, x) => s + x.volume, 0) / prev20.length : cur.volume;
      const avgAtr20 = i >= 20 ? atrArr.slice(i - 20, i).reduce((s, x) => s + x, 0) / 20 : atr;
      const volRatio = cur.volume / Math.max(1e-9, avgVol);

      const tlCur = tlWindowByBar[i];
      let trdLvl = tlCur ? Math.max(tlCur.trdLvl, trdLvlSeries[i]) : trdLvlSeries[i];
      if (i >= c.length - 2 && easTrueMaxTrdLvl > trdLvl) trdLvl = easTrueMaxTrdLvl;

      const tpsNow = tlCur?.tps || tpsSeries[i];
      const ema = tlCur && tlCur.emaDir !== 0 ? tlCur.emaDir * 4 : emaScoreSeries[i];
      const rsi = (tlCur && tlCur.rsi !== null) ? tlCur.rsi : rsiArr[i];
      const exp = (tlCur && tlCur.exp !== null) ? tlCur.exp : expSeries[i];
      const expBtc = (tlCur && tlCur.expBtc !== null && !isBtc) ? tlCur.expBtc : expBtcSeries[i];
      const rangeLvl = tlCur ? Math.max(tlCur.rangeLvl, rangeLvlSeries[i]) : rangeLvlSeries[i];
      let macroRangeLvl = Math.max(rangeLvl, macroRangeSeries[i]);
      const tlFlipBull = Boolean(tlCur?.tlFlipBull);
      const tlFlipBear = Boolean(tlCur?.tlFlipBear);

      /* ---------------------------------------------------------------------
       * FIX 1: ANCORAGEM CONTÍNUA DA CAIXA R3–R5 PÓS-FLUSH + BASE DINÂMICA LTA/EMA21
       * --------------------------------------------------------------------- */
      const boxLookback = Math.max(14, Math.min(36, fScale.surfBars * 5));
      const maxCoherentBoxSpan = Math.max(atr * 3.6, cur.close * 0.062);
      let coilDurationBars = 0, preMaxRangeLvl = 0, boxHigh = -Infinity, boxLow = Infinity;
      let gapAllowance = 1;
      const coilTpsSamples = [];

      for (let k = i - 1; k >= Math.max(0, i - boxLookback); k--) {
        const localRk = tlWindowByBar[k] ? Math.max(tlWindowByBar[k].rangeLvl, rangeLvlSeries[k]) : rangeLvlSeries[k];
        const rk = Math.max(localRk, macroRangeSeries[k]);
        if (rk > preMaxRangeLvl) preMaxRangeLvl = rk;

        const barSpanK = c[k].high - c[k].low;
        const barBodyK = Math.abs(c[k].close - c[k].open);
        const isViolentFlushOrImpulse = barSpanK > atr * 2.15 && barBodyK > atr * 1.32;
        const isCalmBar = !isViolentFlushOrImpulse && (
          localRk >= 3 ||
          barSpanK <= atr * 1.55 ||
          (k >= 6 && atrArr[k] <= avgAtr20 * 0.94)
        );

        if (isCalmBar) {
          const candHigh = Math.max(boxHigh, c[k].high);
          const candLow = Math.min(boxLow, c[k].low);
          if (coilDurationBars >= 3 && (candHigh - candLow) > maxCoherentBoxSpan) {
            break;
          }
          boxHigh = candHigh;
          boxLow = candLow;
          coilDurationBars++;
          coilTpsSamples.push(tpsSeries[k]);
        } else if (coilDurationBars >= 3) {
          if (!isViolentFlushOrImpulse && gapAllowance > 0) {
            const candHigh = Math.max(boxHigh, c[k].high);
            const candLow = Math.min(boxLow, c[k].low);
            if ((candHigh - candLow) <= maxCoherentBoxSpan) {
              gapAllowance--;
              boxHigh = candHigh;
              boxLow = candLow;
              continue;
            }
          }
          break;
        } else if (isViolentFlushOrImpulse && (i - 1 - k) <= 1) {
          break;
        }
      }

      if (i >= c.length - 20 && coinEas) {
        const mtfRng = Math.max(easHtfAccumMax, mtf.range5m || 0, mtf.range15m || 0, mtf.range1h || 0, mtf.range4h || 0);
        if (mtfRng > preMaxRangeLvl) preMaxRangeLvl = mtfRng;
        if (mtfRng > macroRangeLvl) macroRangeLvl = mtfRng;
        if ((mtfRng >= 3 || mtf.stage === 1 || mtf.stage === 2 || mtf.stage === 3) && coilDurationBars < 4) {
          coilDurationBars = 4;
        }
      }

      if (!Number.isFinite(boxHigh) || !Number.isFinite(boxLow) || boxHigh <= boxLow) {
        const fb = i >= 8 ? c.slice(i - 8, i) : prev10;
        boxHigh = fb.length ? Math.max(...fb.map((x) => x.high)) : high10;
        boxLow = fb.length ? Math.min(...fb.map((x) => x.low)) : low10;
      }

      const htfTrendBull = htfEmaFast[i] >= htfEmaSlow[i] * 0.9985;
      const htfTrendBear = htfEmaFast[i] <= htfEmaSlow[i] * 1.0015;

      // BASE DINÂMICA EM LTA / PRATELEIRA / EMA 21:
      // Quando a moeda sobe em estrutura ascendente limpa (fundos ascendentes sobre EMA 21 + causa MTF/fractal)
      // sem dar vela única de exaustão (> 2.85 ATR), o suporte real do rompimento é o degrau atual (shelfLow5 / EMA 21)
      // e não a mínima antiga de 10 velas atrás (cura o falso "Base: 4.3 ATR" da POWERUSDT!).
      const coilBaseLow = (coilDurationBars >= 3 && Number.isFinite(boxLow) && boxLow > low10 && cur.close >= boxLow)
        ? boxLow
        : low10;
      const singleBarBlowoffUp = (cur.close - cur.open) > atr * 2.85;
      const ascendingTrendShelf = Boolean(
        !singleBarBlowoffUp &&
        e9[i] >= e21[i] * 0.998 &&
        cur.close >= e21[i] * 0.996 &&
        shelfLow5 > low10 * 1.003 &&
        (macroRangeLvl >= 3 || preMaxRangeLvl >= 3 || (htfTrendBull && e21[i] >= e50[i] * 0.998))
      );
      const dynamicBullBase = ascendingTrendShelf
        ? Math.min(cur.open, Math.max(coilBaseLow, Math.min(shelfLow5, e21[i])))
        : coilBaseLow;

      const coilTopHigh = (coilDurationBars >= 3 && Number.isFinite(boxHigh) && boxHigh < high10 && cur.close <= boxHigh)
        ? boxHigh
        : high10;
      const singleBarBlowoffDown = (cur.open - cur.close) > atr * 2.85;
      const descendingTrendShelf = Boolean(
        !singleBarBlowoffDown &&
        e9[i] <= e21[i] * 1.002 &&
        cur.close <= e21[i] * 1.004 &&
        shelfHigh5 < high10 * 0.997 &&
        (macroRangeLvl >= 3 || preMaxRangeLvl >= 3 || (htfTrendBear && e21[i] <= e50[i] * 1.002))
      );
      const dynamicBearTop = descendingTrendShelf
        ? Math.max(cur.open, Math.min(coilTopHigh, Math.max(shelfHigh5, e21[i])))
        : coilTopHigh;

      const distFromBaseAtr = Math.max(0, (cur.close - dynamicBullBase) / atr);
      const distFromTopAtr = Math.max(0, (dynamicBearTop - cur.close) / atr);

      const decisionBoxMid = (boxHigh + boxLow) / 2;
      const decisionBoxWidthPct = boxLow > 0 ? ((boxHigh - boxLow) / boxLow) * 100 : 0;
      const boxPosFrac = (cur.close - boxLow) / Math.max(1e-9, boxHigh - boxLow);
      const coiledFuel = (preMaxRangeLvl >= 3 && coilDurationBars >= 3) || (i >= 6 && atrArr[i - 1] <= avgAtr20 * 0.88);
      const intenseAccumulation = (preMaxRangeLvl >= 4 && coilDurationBars >= 3) || coilDurationBars >= 5;
      const inDecisionZone = coiledFuel && cur.close <= boxHigh * 1.0005 && cur.close >= boxLow * 0.9995;
      const inDeadMidBox = inDecisionZone && boxPosFrac > 0.30 && boxPosFrac < 0.70;

      const bodyRatio = Math.abs(cur.close - cur.open) / span;
      const trueDisplacementUp = cur.close > cur.open && bodyRatio >= 0.46 && closePos >= 0.60;
      const trueDisplacementDown = cur.close < cur.open && bodyRatio >= 0.46 && closePos <= 0.40;

      const boxBreakoutUp = coiledFuel && cur.close > boxHigh && cur.open <= boxHigh * 1.0065 && (cur.close - boxHigh) <= atr * 2.85;
      const boxBreakoutDown = coiledFuel && cur.close < boxLow && cur.open >= boxLow * 0.9935 && (boxLow - cur.close) <= atr * 2.85;
      const prevLow2 = i >= 1 ? Math.min(cur.low, c[i - 1].low) : cur.low;
      const prevHigh2 = i >= 1 ? Math.max(cur.high, c[i - 1].high) : cur.high;

      const boxSweepReclaimUp = coiledFuel && prevLow2 < boxLow * 0.9994 && cur.close > boxLow * 1.0002 && cur.close > cur.open &&
        (lowerWickPct >= 0.25 || (i >= 1 && c[i - 1].low < boxLow && bodyRatio >= 0.48)) && (cur.close - boxLow) <= atr * 1.75;
      const boxSweepRejectDown = coiledFuel && prevHigh2 > boxHigh * 1.0006 && cur.close < boxHigh * 0.9998 && cur.close < cur.open &&
        (upperWickPct >= 0.25 || (i >= 1 && c[i - 1].high > boxHigh && bodyRatio >= 0.48)) && (boxHigh - cur.close) <= atr * 1.75;

      const rangeDrop = preMaxRangeLvl >= 4 && rangeLvl < preMaxRangeLvl;
      const rangeReleaseUp = boxBreakoutUp || (intenseAccumulation && rangeDrop && !inDeadMidBox && cur.close > decisionBoxMid && cur.close > cur.open);
      const rangeReleaseDown = boxBreakoutDown || (intenseAccumulation && rangeDrop && !inDeadMidBox && cur.close < decisionBoxMid && cur.close < cur.open);

      /* ---------------------------------------------------------------------
       * FIX 2: SALTO HFT (TPS) PELA MEDIANA DA COMPRESSÃO + MÉDIA 1D QUANDO SEM 30M
       * --------------------------------------------------------------------- */
      let wasQuietFlow = false, wasBullFlow = false;
      for (let k = Math.max(0, i - 7); k < i; k++) {
        if (expSeries[k] <= 1.8 || (!isBtc && expBtcSeries[k] <= 1.8) || emaScoreSeries[k] <= 0) wasQuietFlow = true;
        if (expSeries[k] >= -1.8 || (!isBtc && expBtcSeries[k] >= -1.8) || emaScoreSeries[k] >= 0) wasBullFlow = true;
      }
      const recentTpsSlice = i >= 2 ? tpsSeries.slice(Math.max(0, i - 13), Math.max(1, i - 1)) : [];
      const medRecentTps = calcMedianPositive(recentTpsSlice, tpsNow);
      const medCoilTps = coilTpsSamples.length >= 3 ? calcMedianPositive(coilTpsSamples, medRecentTps) : medRecentTps;
      const calmBaseTps = Math.max(0.15, Math.min(medRecentTps, medCoilTps));

      const rawTpsJump = tpsNow / calmBaseTps;
      let liveEasJump = Number.isFinite(mtf.easTpsAccelRatio) ? mtf.easTpsAccelRatio : 0;
      if (i >= c.length - 2 && coinEas) {
        const refPool = [easTrue30mTps, easTrueDailyAvgTps, medCoilTps, easTrue5mTps].filter((x) => Number.isFinite(x) && x > 0);
        const trueCalmBase = Math.max(0.25, refPool.length ? Math.min(...refPool) : calmBaseTps);
        const burstRef = Math.max(easTrueBurstTps, tpsNow);
        liveEasJump = Math.max(liveEasJump, easPreRatio, Number((burstRef / trueCalmBase).toFixed(2)));
      }

      const tpsJumpRatio = (i >= c.length - 2 && liveEasJump > rawTpsJump)
        ? Number(liveEasJump.toFixed(2))
        : Number(rawTpsJump.toFixed(2));
      const medianLvl = tpsJumpRatio >= 3.2 ? 5 : tpsJumpRatio >= 2.4 ? 4 : tpsJumpRatio >= 1.8 ? 3 : tpsJumpRatio >= 1.45 ? 2 : tpsJumpRatio >= 1.22 ? 1 : 0;
      if (medianLvl > trdLvl) trdLvl = medianLvl;

      const effectiveTpsDisplay = (i === c.length - 1 && (Number.isFinite(mtf.tps1m) && mtf.tps1m > 0 || easTrueBurstTps > 0))
        ? Number((mtf.tps1m > 0 ? mtf.tps1m : easTrueBurstTps).toFixed(2))
        : tpsNow;
      const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.28;

      const expPrev3 = i >= 3 ? expSeries[i - 3] : 0;
      const expBtcPrev3 = i >= 3 ? expBtcSeries[i - 3] : 0;
      const expRising = exp > 0 && exp > expPrev3;
      const expFalling = exp < 0 && exp < expPrev3;
      const expBtcRising = isBtc ? expRising : (expBtc > 0 && expBtc > expBtcPrev3);
      const expBtcFalling = isBtc ? expFalling : (expBtc < 0 && expBtc < expBtcPrev3);

      let heldHigherLowVsBtc = false;
      if (!isBtc && i >= 16 && runningBtc.madeLowerLow) {
        const altLowPrev8 = Math.min(...c.slice(i - 16, i - 8).map((x) => x.low));
        const altLowLast8 = Math.min(...c.slice(i - 8, i + 1).map((x) => x.low));
        if (altLowLast8 > altLowPrev8 * 1.0005) heldHigherLowVsBtc = true;
      }
      const btcRegimeOkBull = isBtc || runningBtc.ret4Pct > -0.85 || expBtc >= 2.2 || heldHigherLowVsBtc;
      const btcRegimeOkBear = isBtc || runningBtc.ret4Pct < 0.85 || expBtc <= -2.2;

      const isRecent = i >= c.length - 24;
      const fundingSafeBull = !isRecent || liveFunding === null || liveFunding < maxCrowdedFunding;
      const fundingSafeBear = !isRecent || liveFunding === null || liveFunding > -maxCrowdedFunding;
      const negativeFundingSqueeze = isRecent && liveFunding !== null && liveFunding < -0.00008;

      // Alinhamento estrito OI & LSR até o fechamento da vela com trava anti-dado velho (> 8 barras)
      while (oiPtr + 1 < oiPts.length && oiPts[oiPtr + 1].time <= t + tfSec) oiPtr++;
      const oiNow = (oiPts.length && oiPts[oiPtr].time <= t + tfSec && Math.abs(t + tfSec - oiPts[oiPtr].time) <= tfSec * 8)
        ? oiPts[oiPtr].value
        : null;
      oiAligned[i] = oiNow;
      const oiPrev = i >= 3 ? oiAligned[i - 3] : null;
      let oiTrend = 0, oiDeltaPct = 0;
      const hasRealOi = Number.isFinite(oiNow) && oiNow > 0;
      if (hasRealOi) {
        oiFast = oiFast === 0 ? oiNow : oiNow * kFast + oiFast * (1 - kFast);
        oiSlow = oiSlow === 0 ? oiNow : oiNow * kSlow + oiSlow * (1 - kSlow);
        oiTrend = ((oiFast - oiSlow) / Math.max(1e-9, oiSlow)) * 1000;
        if (oiPrev && oiPrev > 0) oiDeltaPct = ((oiNow - oiPrev) / oiPrev) * 100;
      }

      while (lsrPtr + 1 < lsrPts.length && lsrPts[lsrPtr + 1].time <= t + tfSec) lsrPtr++;
      let lsrNow = (lsrPts.length && lsrPts[lsrPtr].time <= t + tfSec && Math.abs(t + tfSec - lsrPts[lsrPtr].time) <= tfSec * 8)
        ? lsrPts[lsrPtr].value
        : null;
      if (lsrNow === null && i >= c.length - 2 && Number.isFinite(mtf.lsr5m) && mtf.lsr5m > 0) {
        lsrNow = mtf.lsr5m;
      }
      lsrAligned[i] = lsrNow;
      const lsrPrev = i >= 3 ? lsrAligned[i - 3] : null;
      let lsrTrend = 0, lsrDeltaPct = 0;
      const hasRealLsr = Number.isFinite(lsrNow) && lsrNow > 0;
      if (hasRealLsr) {
        lsrFast = lsrFast === 0 ? lsrNow : lsrNow * kFast + lsrFast * (1 - kFast);
        lsrSlow = lsrSlow === 0 ? lsrNow : lsrSlow * kSlow + lsrSlow * (1 - kSlow);
        lsrTrend = ((lsrFast - lsrSlow) / Math.max(1e-9, lsrSlow)) * 1000;
        if (lsrPrev && lsrPrev > 0) lsrDeltaPct = ((lsrNow - lsrPrev) / lsrPrev) * 100;
      }

      const easOiTr = easOiTrendTail[i];
      const easLsrTr = easLsrTrendTail[i];
      if (easOiTr !== null) oiTrend = easOiTr;
      if (easLsrTr !== null) lsrTrend = easLsrTr;

      /* ---------------------------------------------------------------------
       * FIX 3: CONFIRMAÇÃO CVD 4V + IGNIÇÃO PÓS-ABSORÇÃO WYCKOFF NA BASE
       * --------------------------------------------------------------------- */
      const derivBullSupport = (hasRealOi && (oiDeltaPct > 0.04 || oiTrend > 0.08)) ||
        (easOiTr !== null && easOiTr > 0.08) ||
        (hasRealLsr && (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || lsrNow <= 1.05)) ||
        (easLsrTr !== null && easLsrTr < -0.05);

      const derivBearSupport = (hasRealOi && (oiDeltaPct < -0.06 || oiDeltaPct > 0.08)) ||
        (easOiTr !== null && Math.abs(easOiTr) > 0.25) ||
        (hasRealLsr && (lsrNow >= 1.80 || lsrDeltaPct > 0.04 || lsrTrend > 0.05)) ||
        (easLsrTr !== null && easLsrTr > 0.05);

      const absorptionBreakoutBull = Boolean(
        trueDisplacementUp &&
        noBullRejectWick &&
        (takerBuyPct >= 53.2 || (takerBuyPct >= 52.0 && (rangeReleaseUp || boxSweepReclaimUp) && derivBullSupport)) &&
        (volRatio >= 1.08 || tpsJumpRatio >= 1.35 || derivBullSupport)
      );

      const absorptionBreakoutBear = Boolean(
        trueDisplacementDown &&
        noBearRejectWick &&
        (takerBuyPct <= 46.8 || (takerBuyPct <= 48.0 && (rangeReleaseDown || boxSweepRejectDown) && derivBearSupport)) &&
        (volRatio >= 1.08 || tpsJumpRatio >= 1.35 || derivBearSupport)
      );

      const cvdBullConfirmed = Boolean((takerBuyPct >= 52.2 && cvdImb4Pct >= 1.8) || absorptionBreakoutBull);
      const cvdBearConfirmed = Boolean((takerBuyPct <= 47.8 && cvdImb4Pct <= -1.8) || absorptionBreakoutBear);

      let posDelta3 = 0, negDelta3 = 0;
      for (let k = Math.max(0, i - 2); k <= i; k++) {
        if (barDeltaUsdSeries[k] > 0) posDelta3++;
        else if (barDeltaUsdSeries[k] < 0) negDelta3++;
      }
      const flowPersistenceBull = (posDelta3 >= 2 || (absorptionBreakoutBull && derivBullSupport)) &&
        exp > (i >= 1 ? expSeries[i - 1] - 0.2 : -99);
      const flowPersistenceBear = (negDelta3 >= 2 || (absorptionBreakoutBear && derivBearSupport)) &&
        exp < (i >= 1 ? expSeries[i - 1] + 0.2 : 99);

      // Pilar 2: Dinheiro Novo Real vs Mero Short Covering
      const rawOiBull = (hasRealOi || easOiTr !== null)
        ? (oiDeltaPct > 0.05 || oiTrend > 0.10 || (i >= c.length - 3 && (mtf.oiTrend4h ?? 0) > 1.5 && oiTrend >= 0))
        : (volRatio >= 1.20 && cvdBullConfirmed);

      const shortCoveringOnly = Boolean(
        cur.close > cur.open &&
        ((hasRealOi && oiPrev && oiDeltaPct < -0.10) || (easOiTr !== null && easOiTr < -0.35))
      );
      const newMoneyOiBull = Boolean(rawOiBull && !shortCoveringOnly);
      const oiGreenBull = newMoneyOiBull;

      // Pilar 3: Duas Fases do LSR — Fase 2 (Queda ativa / Dominância Short <= 1.05) & Fase 1 (Pré-LTB com Tridente HFT+OI+BTC)
      const structuralShortDominance = Boolean(hasRealLsr && lsrNow <= 1.05 && newMoneyOiBull);
      const strictLsrDrop = (hasRealLsr || easLsrTr !== null)
        ? (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || (hasRealLsr && lsrNow <= 1.18) || structuralShortDominance)
        : (cvdBullConfirmed && rsi <= 70);

      const triadPreBreakAlive = Boolean(
        newMoneyOiBull &&
        hftIgnited &&
        exp > 0 &&
        (isBtc || expBtc > 0) &&
        fundingSafeBull &&
        (!hasRealLsr || lsrNow < 1.92)
      );

      const lsrSafeMinutoZero = Boolean(
        (!hasRealLsr || lsrNow < 1.95) &&
        fundingSafeBull &&
        newMoneyOiBull &&
        (
          ((easLsrTr === null || easLsrTr <= 0.65) && (rangeReleaseUp || boxSweepReclaimUp || tlFlipBull) && tpsJumpRatio >= 1.32) ||
          (triadPreBreakAlive && (coiledFuel || macroRangeLvl >= 3 || rangeReleaseUp || boxSweepReclaimUp || ascendingTrendShelf))
        )
      );
      const lsrGreenBull = Boolean(strictLsrDrop || lsrSafeMinutoZero);

      const oiGreenBear = (hasRealOi || easOiTr !== null)
        ? ((oiDeltaPct < -0.08 || oiDeltaPct > 0.10 || (easOiTr !== null && Math.abs(easOiTr) > 0.35)) && cur.close < cur.open)
        : (volRatio >= 1.20 && cvdBearConfirmed);
      const lsrGreenBear = (hasRealLsr || easLsrTr !== null)
        ? ((hasRealLsr && lsrNow >= 1.80) || lsrDeltaPct > 0.04 || lsrTrend > 0.05)
        : (cvdBearConfirmed && rsi >= 30);
      const longFlushOiBear = Boolean(lsrGreenBear && (oiGreenBear || cvdBearConfirmed) && cur.close < cur.open);

      const isMtfWindow = i >= c.length - 30;
      const easMtfBull = isMtfWindow && (mtf.mtfBullAligned || mtf.stage === 3 || mtf.stage === 2);
      const easMtfBear = isMtfWindow && mtf.mtfBearAligned;

      const poolsAbove = confirmedSwingHighs.filter((h) => h.price > cur.close * 1.002).map((h) => h.price).sort((a, b) => a - b);
      const poolsBelow = confirmedSwingLows.filter((l) => l.price < cur.close * 0.998).map((l) => l.price).sort((a, b) => b - a);
      const roomToResAtr = ((poolsAbove[0] || cur.close + atr * 3.5) - cur.close) / atr;
      const roomToSupAtr = (cur.close - (poolsBelow[0] || cur.close - atr * 3.5)) / atr;

      const maxBullRsi = (triadPreBreakAlive && (coiledFuel || macroRangeLvl >= 3)) ? 76 : 73;

      const freshBullStart = i >= 10 && !inDeadMidBox && (wasQuietFlow || tlFlipBull || ascendingTrendShelf) && cur.close > cur.open &&
        noBullRejectWick && btcRegimeOkBull && fundingSafeBull && exp > 0 && (isBtc || expBtc > 0) &&
        distFromBaseAtr <= 2.55 && rsi >= 46 && rsi <= maxBullRsi;

      const freshBearStart = i >= 10 && !inDeadMidBox && (wasBullFlow || tlFlipBear || descendingTrendShelf) && cur.close < cur.open &&
        noBearRejectWick && btcRegimeOkBear && fundingSafeBear && exp < 0 && (isBtc || expBtc < 0) &&
        distFromTopAtr <= 2.55 && rsi <= 54 && rsi >= 28;

      const p1L = Math.min(25, (newMoneyOiBull ? 16 : 2) + (oiDeltaPct > 0.25 || (easOiTr !== null && easOiTr > 0.8) ? 5 : 0) + (cvdBullConfirmed ? 4 : 0));
      const p2L = Math.min(25, (strictLsrDrop ? 16 : (lsrSafeMinutoZero ? 12 : 3)) + (lsrDeltaPct < -0.25 || (easLsrTr !== null && easLsrTr < -0.8) || (hasRealLsr && lsrNow < 1.15) ? 5 : 0) + (negativeFundingSqueeze ? 4 : 0));
      const p3L = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseUp ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBull ? 3 : 0));
      let p4L = (exp > 0 ? (expRising ? 9 : 5) : 0) + ((isBtc ? exp > 2 : expBtc > 0) ? (expBtcRising ? 9 : 5) : 0) + (heldHigherLowVsBtc ? 4 : 0) + (easMtfBull ? 4 : 0) + (freshBullStart ? 3 : 0);
      if (rsi > maxBullRsi || distFromBaseAtr > 3.15 || !noBullRejectWick || !fundingSafeBull || inDeadMidBox) p4L = Math.max(0, p4L - 16);
      p4L = Math.min(25, p4L);

      const p1S = Math.min(25, (oiGreenBear ? 15 : 3) + (cvdBearConfirmed ? 10 : 0));
      const p2S = Math.min(25, (lsrGreenBear ? 16 : 3) + (hasRealLsr && lsrNow >= 2.05 ? 9 : 0));
      const p3S = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseDown ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBear ? 3 : 0));
      let p4S = (exp < 0 ? (expFalling ? 10 : 6) : 0) + ((isBtc ? exp < -2 : expBtc < 0) ? (expBtcFalling ? 10 : 6) : 0) + (easMtfBear ? 4 : 0) + (freshBearStart ? 3 : 0);
      if (rsi < 27 || distFromTopAtr > 3.15 || !noBearRejectWick || !fundingSafeBear || inDeadMidBox) p4S = Math.max(0, p4S - 16);
      p4S = Math.min(25, p4S);

      const accumFlowBull = inDecisionZone && (newMoneyOiBull || strictLsrDrop) && (isBtc || expBtc >= -1.2);
      const institutionalExhaustionTop = (rsi >= 77 && (cur.close < cur.open || upperWickPct >= 0.40) && (!newMoneyOiBull || !strictLsrDrop)) ||
        (tpsJumpRatio >= 1.65 && upperWickPct >= 0.44 && bodyRatio <= 0.25 && rsi >= 72);
      const institutionalExhaustionBot = (rsi <= 23 && (cur.close > cur.open || lowerWickPct >= 0.40) && (!oiGreenBear || !lsrGreenBear)) ||
        (tpsJumpRatio >= 1.65 && lowerWickPct >= 0.44 && bodyRatio <= 0.25 && rsi <= 28);

      // Ciclo Completo Wyckoff & Liquidez 50% (Simétrico Long & Short)
      const eqhCnt = confirmedSwingHighs.filter((h) => h.price > cur.close && Math.abs(h.price - (poolsAbove[0] || h.price)) / cur.close <= 0.004).length;
      const eqlCnt = confirmedSwingLows.filter((l) => l.price < cur.close && Math.abs(l.price - (poolsBelow[0] || l.price)) / cur.close <= 0.004).length;
      const hasLiquidityAbove = (poolsAbove.length > 0 && roomToResAtr >= 1.15) || eqhCnt >= 2 || (strictLsrDrop && newMoneyOiBull) || triadPreBreakAlive;
      const hasLiquidityBelow = (poolsBelow.length > 0 && roomToSupAtr >= 1.15) || eqlCnt >= 2 || (lsrGreenBear && oiGreenBear);

      const wyckoffSpringBull = Boolean(
        (boxSweepReclaimUp || (i >= 6 && cur.low < low10 * 0.9994 && cur.close > low10 && lowerWickPct >= 0.26 && cur.close > cur.open)) &&
        (newMoneyOiBull || strictLsrDrop || (cvdBullConfirmed && tpsJumpRatio >= 1.30))
      );
      const wyckoffUtadBear = Boolean(
        (boxSweepRejectDown || (i >= 6 && cur.high > high10 * 1.0006 && cur.close < high10 && upperWickPct >= 0.26 && cur.close < cur.open)) &&
        (oiGreenBear || lsrGreenBear || (cvdBearConfirmed && tpsJumpRatio >= 1.30))
      );

      const macroFloor32 = i >= 24 ? Math.min(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.low)) : low10;
      const sweptMinorLow = cur.low < (i >= 6 ? Math.min(...c.slice(i - 6, i).map((x) => x.low)) : low4) ||
        (cur.low <= e21[i] * 1.004 && cur.close > e21[i]);

      const wyckoffReaccumSweepLps = Boolean(
        i >= 24 && htfTrendBull && e21[i] >= e50[i] * 0.998 && cur.low > macroFloor32 * 1.010 && sweptMinorLow &&
        cur.close > cur.open && closePos >= 0.56 && cur.close >= e21[i] * 0.999 &&
        (strictLsrDrop || newMoneyOiBull || (isMtfWindow && mtf.sessionCooled)) &&
        (cvdBullConfirmed || barDeltaUsdSeries[i] > 0) && rsi >= 43 && rsi <= 72 && hasLiquidityAbove
      );

      const macroCeil32 = i >= 24 ? Math.max(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.high)) : high10;
      const sweptMinorHigh = cur.high > (i >= 6 ? Math.max(...c.slice(i - 6, i).map((x) => x.high)) : high4) ||
        (cur.high >= e21[i] * 0.996 && cur.close < e21[i]);

      const wyckoffRedistSweepLpsy = Boolean(
        i >= 24 && htfTrendBear && e21[i] <= e50[i] * 1.002 && cur.high < macroCeil32 * 0.990 && sweptMinorHigh &&
        cur.close < cur.open && closePos <= 0.44 && cur.close <= e21[i] * 1.001 &&
        (lsrGreenBear || oiGreenBear) && (cvdBearConfirmed || barDeltaUsdSeries[i] < 0) &&
        rsi >= 28 && rsi <= 57 && hasLiquidityBelow
      );

      if (wyckoffSpringBull || wyckoffReaccumSweepLps) lastSweptLiquidityLow = Math.min(cur.low, i >= 1 ? c[i - 1].low : cur.low);
      if (wyckoffUtadBear || wyckoffRedistSweepLpsy) lastSweptLiquidityHigh = Math.max(cur.high, i >= 1 ? c[i - 1].high : cur.high);

      const recentPeak20 = i >= 12 ? Math.max(...c.slice(Math.max(0, i - 20), i).map((x) => x.high)) : high10;
      const recentLow20 = i >= 12 ? Math.min(...c.slice(Math.max(0, i - 20), i).map((x) => x.low)) : low10;

      /* ---------------------------------------------------------------------
       * FIX 4: FIM DO FALSO "VÁCUO/UTAD" EM SQUEEZE / TRIDENTE REAL
       * Só sinaliza Vácuo no topo se houver rejeição/exaustão real SEM Tridente
       * limpo na base (protege rompimentos de LTB como POWERUSDT e EDENUSDT!).
       * --------------------------------------------------------------------- */
      const triadProtectedBreakout = Boolean(
        triadPreBreakAlive &&
        noBullRejectWick &&
        distFromBaseAtr <= 2.45 &&
        rsi <= 76
      );

      const liquidityVacuumTop = Boolean(
        i >= 15 &&
        !triadProtectedBreakout &&
        cur.high >= recentPeak20 * 0.999 &&
        (roomToResAtr < 0.75 || rsi >= 76 || distFromBaseAtr >= 3.25) &&
        (upperWickPct >= 0.38 || (cur.close < cur.open && (!newMoneyOiBull || shortCoveringOnly || rsi >= 75))) &&
        (!newMoneyOiBull || !strictLsrDrop)
      );

      const liquidityVacuumBottom = Boolean(
        i >= 15 &&
        cur.low <= recentLow20 * 1.001 &&
        (roomToSupAtr < 0.75 || rsi <= 24 || distFromTopAtr >= 3.25) &&
        (lowerWickPct >= 0.38 || (cur.close > cur.open && (!oiGreenBear || rsi <= 25))) &&
        (!oiGreenBear || !lsrGreenBear)
      );

      // Os 6 Pilares da Sincronia Encryptos Nativos (Long & Short)
      const pil1L = Boolean(exp > 0 && (isBtc || (expBtc > 0 && (expBtcRising || expBtc >= 0.6)) || heldHigherLowVsBtc));
      const pil2L = newMoneyOiBull;
      const pil3L = lsrGreenBull;
      const pil4L = Boolean(hftIgnited && (cvdBullConfirmed || takerBuyPct >= 52.2));
      const pil5L = Boolean((coiledFuel || macroRangeLvl >= 3 || wyckoffReaccumSweepLps) && (!inDeadMidBox || boxSweepReclaimUp));
      const pil6L = Boolean(rsi <= maxBullRsi && rsi >= 42 && (distFromBaseAtr <= 2.50 || wyckoffReaccumSweepLps) && fundingSafeBull && noBullRejectWick);
      const pillars6Long = [pil1L, pil2L, pil3L, pil4L, pil5L, pil6L];
      const pillars6CountLong = pillars6Long.filter(Boolean).length;

      const pil1S = Boolean(exp < 0 && (isBtc || expBtc < 0));
      const pil2S = longFlushOiBear;
      const pil3S = Boolean((hasRealLsr && lsrNow >= 1.85) || lsrGreenBear);
      const pil4S = Boolean(hftIgnited && (cvdBearConfirmed || takerBuyPct <= 47.8));
      const pil5S = Boolean((coiledFuel || macroRangeLvl >= 3 || wyckoffRedistSweepLpsy) && (!inDeadMidBox || boxSweepRejectDown));
      const pil6S = Boolean(rsi >= 25 && rsi <= 58 && (distFromTopAtr <= 2.50 || wyckoffRedistSweepLpsy) && fundingSafeBear && noBearRejectWick);
      const pillars6Short = [pil1S, pil2S, pil3S, pil4S, pil5S, pil6S];
      const pillars6CountShort = pillars6Short.filter(Boolean).length;

      const rowObj = {
        symbol, i, time: t, open: cur.open, high: cur.high, low: cur.low, close: cur.close, atr,
        ema9: e9[i], ema21: e21[i], ema50: e50[i],
        htfEmaFast: htfEmaFast[i], htfEmaSlow: htfEmaSlow[i], htfTrendBull, htfTrendBear,
        htfSwingLow: lastHtfSwingLow, htfSwingHigh: lastHtfSwingHigh,
        htfNewPivotLow, htfNewPivotHigh,
        volRatio, takerBuyPct, cvdImb4Pct, cvdBullConfirmed, cvdBearConfirmed,
        bodyRatio, trueDisplacementUp, trueDisplacementDown, flowPersistenceBull, flowPersistenceBear,
        boxSweepReclaimUp, boxSweepRejectDown, wyckoffSpringBull, wyckoffReaccumSweepLps, hasLiquidityAbove,
        wyckoffUtadBear, wyckoffRedistSweepLpsy, hasLiquidityBelow, liquidityVacuumTop, liquidityVacuumBottom,
        postSweepAnchorLow: lastSweptLiquidityLow, postSweepAnchorHigh: lastSweptLiquidityHigh,
        institutionalExhaustionTop, institutionalExhaustionBot, closePos, upperWickPct, lowerWickPct,
        noBullRejectWick, noBearRejectWick, coiledFuel, intenseAccumulation, coilDurationBars,
        preMaxRangeLvl, rangeLvl, macroRangeLvl,
        decisionBoxHigh: boxHigh, decisionBoxLow: boxLow, decisionBoxMid, decisionBoxWidthPct,
        inDecisionZone, inDeadMidBox, accumFlowBull, boxBreakoutUp, boxBreakoutDown, rangeReleaseUp, rangeReleaseDown,
        heldHigherLowVsBtc, btcRegimeOkBull, btcRegimeOkBear, fundingSafeBull, fundingSafeBear, negativeFundingSqueeze,
        hasTimelineBar: Boolean(tlCur), hasEassetsBar: Boolean(easTailFlags[i]), tlFlipBull, tlFlipBear, easMtfBull, easMtfBear,
        low4, high4, low10, high10, lastSwingLow, lastSwingHigh, newPivotLow, newPivotHigh,
        poolsAbove: poolsAbove.slice(0, 6), poolsBelow: poolsBelow.slice(0, 6),
        roomToResAtr, roomToSupAtr, distFromBaseAtr, distFromTopAtr,
        trdLvl, tpsNow: effectiveTpsDisplay, tpsJumpRatio, hftIgnited, ema, rsi, exp, expBtc,
        expRising, expFalling, expBtcRising, expBtcFalling, oiNow, lsrNow, oiTrend, lsrTrend,
        shortCoveringOnly, newMoneyOiBull, longFlushOiBear, strictLsrDrop, lsrSafeMinutoZero,
        oiGreenBull, lsrGreenBull, oiGreenBear, lsrGreenBear, freshBullStart, freshBearStart,
        pillars6Long, pillars6CountLong, pillars6Short, pillars6CountShort,
        p1L, p2L, p3L, p4L, p1S, p2S, p3S, p4S,
        ignitionScoreLong: p1L + p2L + p3L + p4L,
        ignitionScoreShort: p1S + p2S + p3S + p4S,
        vec16: null
      };
      rowObj.vec16 = encodeBarVec16(rowObj);
      features[i] = rowObj;
    }

    features.dataFeedMeta = {
      symbol,
      tf,
      btcEas,
      hasEassets: mtf.hasEassets,
      eassetsBars: eassetsInjectedBars,
      hasTimeline: mtf.hasTimeline,
      timelineMinutes: timelineRows.length,
      timelineBarsMatched,
      mtf
    };
    return features;
  }

  return buildFeatureMatrix;
});

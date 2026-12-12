/**
 * PARTE 2/5 DO MOTOR — MATRIZ CAUSAL VELA A VELA, 6 PILARES NATIVOS & ESTRUTURA FRACTAL MTF
 * Arquivo Oficial: js/market/feature-matrix.js
 * Global / Node:   window.EncryptosFeatureMatrix (v5.0.2 Modular — Raiz Anti-Caixa-Fantasma)
 *
 * Responsabilidades isoladas deste módulo:
 *  1. Fundir candles, BTC Mestre, OI/LSR alinhados sem olhar o futuro, Funding, eAssets 500+ (Sessions) e Timeline 1m;
 *  2. Ancorar a Região de Decisão (Caixa R3–R5) estritamente no bloco contínuo de compressão pós-deslocamento/Flush,
 *     impedindo que topos antigos de crash rotulem rompimentos limpos de raiz como "📦 MEIO DA CAIXA";
 *  3. Calcular o Salto HFT (tpsJumpRatio e trdLvl) contra a MEDIANA das velas calmas da base (imune a distorção
 *     da média simples por velas anteriores de pânico/Flush);
 *  4. Reconhecer tanto fluxo sustentado de 4 velas quanto Ignição Pós-Absorção Wyckoff (cvdBullConfirmed / cvdBearConfirmed
 *     quando a vela de saída desloca com agressão própria + OI/LSR após absorção passiva no suporte);
 *  5. Anexar o vetor canônico vec16 (16 índices oficiais) em cada vela para o ML Real 16D e Roteador Contextual.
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
      clamp16(rsi >= 48 && rsi <= 68 ? 0.85 : rsi > 73 ? -0.90 : 0.20),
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
    const liveFunding = Number.isFinite(ctx.fundingRate) ? ctx.fundingRate : readEassetsScalar(coinEas, 'funding_rate', null);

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
      const derivSuffix = (tf === '1m' || tf === '5m' || tf === '15m') ? '5m' : '4h';
      injectTail(`oi_trend:${derivSuffix}`, easOiTrendTail);
      injectTail(`lsr_trend:${derivSuffix}`, easLsrTrendTail);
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

      const prev10 = i >= 10 ? c.slice(i - 10, i) : c.slice(0, Math.max(1, i));
      const prev20 = i >= 20 ? c.slice(i - 20, i) : prev10;
      const low4 = i >= 4 ? Math.min(cur.low, c[i - 1].low, c[i - 2].low, c[i - 3].low) : cur.low;
      const high4 = i >= 4 ? Math.max(cur.high, c[i - 1].high, c[i - 2].high, c[i - 3].high) : cur.high;
      const low10 = prev10.length ? Math.min(...prev10.map((x) => x.low)) : cur.low;
      const high10 = prev10.length ? Math.max(...prev10.map((x) => x.high)) : cur.high;
      const avgVol = prev20.length ? prev20.reduce((s, x) => s + x.volume, 0) / prev20.length : cur.volume;
      const avgAtr20 = i >= 20 ? atrArr.slice(i - 20, i).reduce((s, x) => s + x, 0) / 20 : atr;
      const volRatio = cur.volume / Math.max(1e-9, avgVol);

      const tlCur = tlWindowByBar[i];
      let trdLvl = tlCur ? Math.max(tlCur.trdLvl, trdLvlSeries[i]) : trdLvlSeries[i];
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
       * FIX 1: ANCORAGEM CONTÍNUA DA CAIXA R3–R5 PÓS-FLUSH (ZERO CAIXA FANTASMA)
       * Varre de trás para frente (i - 1 -> i - boxLookback) parando assim que
       * encontra uma pernada/Flush violento anterior à base comprimida atual.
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
          // Se já formamos uma prateleira de >= 3 velas e incluir uma vela mais antiga estouraria a altura da caixa, encerra no bloco atual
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
          // O Flush acabou de acontecer na vela imediatamente anterior: ainda não há caixa formada
          break;
        }
      }

      if (i >= c.length - 20 && coinEas) {
        const mtfRng = Math.max(mtf.range5m || 0, mtf.range15m || 0, mtf.range1h || 0, mtf.range4h || 0);
        if (mtfRng > preMaxRangeLvl) preMaxRangeLvl = mtfRng;
        if (mtfRng > macroRangeLvl) macroRangeLvl = mtfRng;
        if ((mtfRng >= 4 || mtf.stage === 1 || mtf.stage === 2 || mtf.stage === 3) && coilDurationBars < 4) {
          coilDurationBars = 4;
        }
      }

      if (!Number.isFinite(boxHigh) || !Number.isFinite(boxLow) || boxHigh <= boxLow) {
        const fb = i >= 8 ? c.slice(i - 8, i) : prev10;
        boxHigh = fb.length ? Math.max(...fb.map((x) => x.high)) : high10;
        boxLow = fb.length ? Math.min(...fb.map((x) => x.low)) : low10;
      }

      // Ancora a distância da base na prateleira real quando houver compressão pós-agulhada
      const effectiveBaseLow = (coilDurationBars >= 3 && Number.isFinite(boxLow) && boxLow > low10 && cur.close >= boxLow)
        ? boxLow
        : low10;
      const effectiveTopHigh = (coilDurationBars >= 3 && Number.isFinite(boxHigh) && boxHigh < high10 && cur.close <= boxHigh)
        ? boxHigh
        : high10;
      const distFromBaseAtr = Math.max(0, (cur.close - effectiveBaseLow) / atr);
      const distFromTopAtr = Math.max(0, (effectiveTopHigh - cur.close) / atr);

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

      const boxBreakoutUp = coiledFuel && cur.close > boxHigh && cur.open <= boxHigh * 1.0065 && (cur.close - boxHigh) <= atr * 2.65;
      const boxBreakoutDown = coiledFuel && cur.close < boxLow && cur.open >= boxLow * 0.9935 && (boxLow - cur.close) <= atr * 2.65;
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
       * FIX 2: SALTO HFT (TPS) PELA MEDIANA DA COMPRESSÃO (IMUNE A FLUSH 30M)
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
      const tpsJumpRatio = (i >= c.length - 2 && Number.isFinite(mtf.easTpsAccelRatio) && mtf.easTpsAccelRatio > rawTpsJump)
        ? mtf.easTpsAccelRatio
        : Number(rawTpsJump.toFixed(2));
      const medianLvl = tpsJumpRatio >= 3.2 ? 5 : tpsJumpRatio >= 2.4 ? 4 : tpsJumpRatio >= 1.8 ? 3 : tpsJumpRatio >= 1.45 ? 2 : tpsJumpRatio >= 1.22 ? 1 : 0;
      if (medianLvl > trdLvl) trdLvl = medianLvl;

      const effectiveTpsDisplay = (i === c.length - 1 && Number.isFinite(mtf.tps1m) && mtf.tps1m > 0) ? mtf.tps1m : tpsNow;
      const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.32;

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
      const lsrNow = (lsrPts.length && lsrPts[lsrPtr].time <= t + tfSec && Math.abs(t + tfSec - lsrPts[lsrPtr].time) <= tfSec * 8)
        ? lsrPts[lsrPtr].value
        : null;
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
       * Reconhece a vela de ignição/rompimento mesmo quando as 2–3 velas finais
       * da caixa tiveram venda absorvida passivamente no suporte (OI↑ + LSR↓).
       * --------------------------------------------------------------------- */
      const derivBullSupport = (hasRealOi && (oiDeltaPct > 0.04 || oiTrend > 0.08)) ||
        (easOiTr !== null && easOiTr > 0.08) ||
        (hasRealLsr && (lsrDeltaPct < -0.03 || lsrTrend < -0.05)) ||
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

      // Pilar 3: Queda real do LSR (Squeeze) + Permissão de Largada no Minuto Zero (sem Long Trap)
      const strictLsrDrop = (hasRealLsr || easLsrTr !== null)
        ? (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || (hasRealLsr && lsrNow <= 1.22))
        : (cvdBullConfirmed && rsi <= 69);

      const lsrSafeMinutoZero = Boolean(
        (!hasRealLsr || lsrNow < 1.98) &&
        (easLsrTr === null || easLsrTr <= 0.45) &&
        fundingSafeBull &&
        (rangeReleaseUp || boxSweepReclaimUp || tlFlipBull) &&
        newMoneyOiBull &&
        tpsJumpRatio >= 1.38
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
      const htfTrendBull = htfEmaFast[i] >= htfEmaSlow[i] * 0.9985;
      const htfTrendBear = htfEmaFast[i] <= htfEmaSlow[i] * 1.0015;

      const poolsAbove = confirmedSwingHighs.filter((h) => h.price > cur.close * 1.002).map((h) => h.price).sort((a, b) => a - b);
      const poolsBelow = confirmedSwingLows.filter((l) => l.price < cur.close * 0.998).map((l) => l.price).sort((a, b) => b - a);
      const roomToResAtr = ((poolsAbove[0] || cur.close + atr * 3.5) - cur.close) / atr;
      const roomToSupAtr = (cur.close - (poolsBelow[0] || cur.close - atr * 3.5)) / atr;

      const freshBullStart = i >= 10 && !inDeadMidBox && (wasQuietFlow || tlFlipBull) && cur.close > cur.open &&
        noBullRejectWick && btcRegimeOkBull && fundingSafeBull && exp > 0 && (isBtc || expBtc > 0) &&
        distFromBaseAtr <= 2.55 && rsi >= 46 && rsi <= 72;

      const freshBearStart = i >= 10 && !inDeadMidBox && (wasBullFlow || tlFlipBear) && cur.close < cur.open &&
        noBearRejectWick && btcRegimeOkBear && fundingSafeBear && exp < 0 && (isBtc || expBtc < 0) &&
        distFromTopAtr <= 2.55 && rsi <= 54 && rsi >= 28;

      const p1L = Math.min(25, (newMoneyOiBull ? 16 : 2) + (oiDeltaPct > 0.25 || (easOiTr !== null && easOiTr > 0.8) ? 5 : 0) + (cvdBullConfirmed ? 4 : 0));
      const p2L = Math.min(25, (strictLsrDrop ? 16 : (lsrSafeMinutoZero ? 11 : 3)) + (lsrDeltaPct < -0.25 || (easLsrTr !== null && easLsrTr < -0.8) || (hasRealLsr && lsrNow < 1.15) ? 5 : 0) + (negativeFundingSqueeze ? 4 : 0));
      const p3L = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseUp ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBull ? 3 : 0));
      let p4L = (exp > 0 ? (expRising ? 9 : 5) : 0) + ((isBtc ? exp > 2 : expBtc > 0) ? (expBtcRising ? 9 : 5) : 0) + (heldHigherLowVsBtc ? 4 : 0) + (easMtfBull ? 4 : 0) + (freshBullStart ? 3 : 0);
      if (rsi > 73 || distFromBaseAtr > 3.1 || !noBullRejectWick || !fundingSafeBull || inDeadMidBox) p4L = Math.max(0, p4L - 16);
      p4L = Math.min(25, p4L);

      const p1S = Math.min(25, (oiGreenBear ? 15 : 3) + (cvdBearConfirmed ? 10 : 0));
      const p2S = Math.min(25, (lsrGreenBear ? 16 : 3) + (hasRealLsr && lsrNow >= 2.05 ? 9 : 0));
      const p3S = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseDown ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBear ? 3 : 0));
      let p4S = (exp < 0 ? (expFalling ? 10 : 6) : 0) + ((isBtc ? exp < -2 : expBtc < 0) ? (expBtcFalling ? 10 : 6) : 0) + (easMtfBear ? 4 : 0) + (freshBearStart ? 3 : 0);
      if (rsi < 27 || distFromTopAtr > 3.1 || !noBearRejectWick || !fundingSafeBear || inDeadMidBox) p4S = Math.max(0, p4S - 16);
      p4S = Math.min(25, p4S);

      const accumFlowBull = inDecisionZone && (newMoneyOiBull || strictLsrDrop) && (isBtc || expBtc >= -1.2);
      const institutionalExhaustionTop = (rsi >= 77 && (cur.close < cur.open || upperWickPct >= 0.40) && (!newMoneyOiBull || !strictLsrDrop)) ||
        (tpsJumpRatio >= 1.65 && upperWickPct >= 0.44 && bodyRatio <= 0.25 && rsi >= 71);
      const institutionalExhaustionBot = (rsi <= 23 && (cur.close > cur.open || lowerWickPct >= 0.40) && (!oiGreenBear || !lsrGreenBear)) ||
        (tpsJumpRatio >= 1.65 && lowerWickPct >= 0.44 && bodyRatio <= 0.25 && rsi <= 29);

      // Ciclo Completo Wyckoff & Liquidez 50% (Simétrico Long & Short)
      const eqhCnt = confirmedSwingHighs.filter((h) => h.price > cur.close && Math.abs(h.price - (poolsAbove[0] || h.price)) / cur.close <= 0.004).length;
      const eqlCnt = confirmedSwingLows.filter((l) => l.price < cur.close && Math.abs(l.price - (poolsBelow[0] || l.price)) / cur.close <= 0.004).length;
      const hasLiquidityAbove = (poolsAbove.length > 0 && roomToResAtr >= 1.15) || eqhCnt >= 2 || (strictLsrDrop && newMoneyOiBull);
      const hasLiquidityBelow = (poolsBelow.length > 0 && roomToSupAtr >= 1.15) || eqlCnt >= 2 || (lsrGreenBear && oiGreenBear);

      const wyckoffSpringBull = Boolean(
        (boxSweepReclaimUp || (i >= 6 && cur.low < low10 * 0.9994 && cur.close > low10 && lowerWickPct >= 0.26 && cur.close > cur.open)) &&
        (newMoneyOiBull || strictLsrDrop || (cvdBullConfirmed && tpsJumpRatio >= 1.32))
      );
      const wyckoffUtadBear = Boolean(
        (boxSweepRejectDown || (i >= 6 && cur.high > high10 * 1.0006 && cur.close < high10 && upperWickPct >= 0.26 && cur.close < cur.open)) &&
        (longFlushOiBear || lsrGreenBear || (cvdBearConfirmed && tpsJumpRatio >= 1.32))
      );

      const macroFloor32 = i >= 24 ? Math.min(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.low)) : low10;
      const sweptMinorLow = cur.low < (i >= 6 ? Math.min(...c.slice(i - 6, i).map((x) => x.low)) : low4) ||
        (i >= 2 && c[i - 1].low < Math.min(...c.slice(Math.max(0, i - 7), i - 1).map((x) => x.low))) ||
        (cur.low <= e21[i] * 1.003 && cur.close > e21[i]);

      const wyckoffReaccumSweepLps = Boolean(
        i >= 24 && htfTrendBull && e21[i] >= e50[i] * 0.998 && cur.low > macroFloor32 * 1.010 && sweptMinorLow &&
        cur.close > cur.open && closePos >= 0.56 && cur.close >= e21[i] * 0.999 &&
        (strictLsrDrop || newMoneyOiBull || (isMtfWindow && mtf.sessionCooled)) &&
        (cvdBullConfirmed || barDeltaUsdSeries[i] > 0) && rsi >= 43 && rsi <= 70 && hasLiquidityAbove
      );

      const macroCeil32 = i >= 24 ? Math.max(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.high)) : high10;
      const sweptMinorHigh = cur.high > (i >= 6 ? Math.max(...c.slice(i - 6, i).map((x) => x.high)) : high4) ||
        (cur.high >= e21[i] * 0.997 && cur.close < e21[i]);

      const wyckoffRedistSweepLpsy = Boolean(
        i >= 24 && htfTrendBear && e21[i] <= e50[i] * 1.002 && cur.high < macroCeil32 * 0.990 && sweptMinorHigh &&
        cur.close < cur.open && closePos <= 0.44 && cur.close <= e21[i] * 1.001 &&
        (lsrGreenBear || oiGreenBear) && (cvdBearConfirmed || barDeltaUsdSeries[i] < 0) &&
        rsi >= 30 && rsi <= 57 && hasLiquidityBelow
      );

      if (wyckoffSpringBull || wyckoffReaccumSweepLps) lastSweptLiquidityLow = Math.min(cur.low, i >= 1 ? c[i - 1].low : cur.low);
      if (wyckoffUtadBear || wyckoffRedistSweepLpsy) lastSweptLiquidityHigh = Math.max(cur.high, i >= 1 ? c[i - 1].high : cur.high);

      const recentPeak20 = i >= 12 ? Math.max(...c.slice(Math.max(0, i - 20), i).map((x) => x.high)) : high10;
      const recentLow20 = i >= 12 ? Math.min(...c.slice(Math.max(0, i - 20), i).map((x) => x.low)) : low10;

      const liquidityVacuumTop = Boolean(
        i >= 15 && cur.high >= recentPeak20 * 0.999 &&
        (roomToResAtr < 0.80 || rsi >= 74 || distFromBaseAtr >= 3.15) &&
        (upperWickPct >= 0.36 || cur.close < cur.open) &&
        (!newMoneyOiBull || !strictLsrDrop)
      );
      const liquidityVacuumBottom = Boolean(
        i >= 15 && cur.low <= recentLow20 * 1.001 &&
        (roomToSupAtr < 0.80 || rsi <= 26 || distFromTopAtr >= 3.15) &&
        (lowerWickPct >= 0.36 || cur.close > cur.open) &&
        (!oiGreenBear || !lsrGreenBear)
      );

      // Os 6 Pilares da Sincronia Encryptos Nativos (Long & Short)
      const pil1L = Boolean(exp > 0 && (isBtc || (expBtc > 0 && (expBtcRising || expBtc >= 0.6)) || heldHigherLowVsBtc));
      const pil2L = newMoneyOiBull;
      const pil3L = lsrGreenBull;
      const pil4L = Boolean(hftIgnited && (cvdBullConfirmed || takerBuyPct >= 52.2));
      const pil5L = Boolean((coiledFuel || macroRangeLvl >= 3 || wyckoffReaccumSweepLps) && (!inDeadMidBox || boxSweepReclaimUp));
      const pil6L = Boolean(rsi <= 73 && rsi >= 42 && (distFromBaseAtr <= 2.45 || wyckoffReaccumSweepLps) && fundingSafeBull && noBullRejectWick);
      const pillars6Long = [pil1L, pil2L, pil3L, pil4L, pil5L, pil6L];
      const pillars6CountLong = pillars6Long.filter(Boolean).length;

      const pil1S = Boolean(exp < 0 && (isBtc || expBtc < 0));
      const pil2S = longFlushOiBear;
      const pil3S = Boolean((hasRealLsr && lsrNow >= 1.85) || lsrGreenBear);
      const pil4S = Boolean(hftIgnited && (cvdBearConfirmed || takerBuyPct <= 47.8));
      const pil5S = Boolean((coiledFuel || macroRangeLvl >= 3 || wyckoffRedistSweepLpsy) && (!inDeadMidBox || boxSweepRejectDown));
      const pil6S = Boolean(rsi >= 27 && rsi <= 58 && (distFromTopAtr <= 2.45 || wyckoffRedistSweepLpsy) && fundingSafeBear && noBearRejectWick);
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
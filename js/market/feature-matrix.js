(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.EncryptosFeatureMatrix = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function ({ DEFAULT_CONFIG, TF_SEC, calcEmaValues, calcRsiValues, calcAtrValues, normSym, readEassetsScalar, readEassetsSeries, resolveCoinExternalFeeds, aggregateTimelineWindow }) {
  'use strict';

function buildFeatureMatrix(ctx = {}) {
    const symbol = normSym(ctx.symbol || 'BTCUSDT'), isBtc = symbol === 'BTCUSDT';
    const tf = String(ctx.tf || '15m').toLowerCase(), tfSec = TF_SEC[tf] || 900;
    const c = Array.isArray(ctx.candles) ? ctx.candles : [];
    if (c.length < 35) return [];

    const { coinEas, timelineRows, cloudHistory, mtf } = resolveCoinExternalFeeds(symbol, ctx);
    const closes = c.map((x) => x.close);
    const e9 = calcEmaValues(closes, 9), e21 = calcEmaValues(closes, 21), e50 = calcEmaValues(closes, 50), e100 = calcEmaValues(closes, 100);
    const rsiArr = calcRsiValues(closes, 14), atrArr = calcAtrValues(c, 14);

    const btcList = Array.isArray(ctx.btcCandles) ? ctx.btcCandles : [];
    const btcCloses = btcList.map((b) => b.close), btcE9 = calcEmaValues(btcCloses, 9), btcE21 = calcEmaValues(btcCloses, 21);
    const btcInfoByTime = new Map();
    for (let bi = 0; bi < btcList.length; bi++) {
      const b = btcList[bi];
      if (!b || !Number.isFinite(b.time) || !Number.isFinite(b.close)) continue;
      const bPrev4 = btcList[Math.max(0, bi - 4)]?.close || b.close;
      const bLowPrev8 = bi >= 16 ? Math.min(...btcList.slice(bi - 16, bi - 8).map((x) => x.low)) : b.low;
      const bLowLast8 = bi >= 8 ? Math.min(...btcList.slice(bi - 8, bi + 1).map((x) => x.low)) : b.low;
      btcInfoByTime.set(b.time, {
        close: b.close, ret4Pct: ((b.close - bPrev4) / Math.max(1e-9, bPrev4)) * 100,
        bullTrend: btcE9[bi] >= btcE21[bi] * 0.999, madeLowerLow: bLowLast8 < bLowPrev8 * 0.9995
      });
    }

    let lastBtcInfo = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const ratioCloses = c.map((bar) => {
      if (btcInfoByTime.has(bar.time)) lastBtcInfo = btcInfoByTime.get(bar.time);
      return isBtc ? bar.close : bar.close / Math.max(1e-9, lastBtcInfo.close);
    });
    const rFast = calcEmaValues(ratioCloses, 6), rSlow = calcEmaValues(ratioCloses, 18);
    const liveFunding = Number.isFinite(ctx.fundingRate) ? ctx.fundingRate : readEassetsScalar(coinEas, 'funding_rate', null);

    const hydrateDerivPts = (directPts, histField, easKey) => {
      if (Array.isArray(directPts) && directPts.length) return [...directPts];
      if (cloudHistory.length >= 2) {
        const pts = cloudHistory.filter((h) => Number.isFinite(h[histField]) && h[histField] > 0 && Number.isFinite(h.ts))
          .map((h) => ({ time: Math.floor(h.ts / 1000), value: h[histField] }));
        if (pts.length) return pts;
      }
      if (coinEas) {
        const ser = readEassetsSeries(coinEas, easKey, '5m');
        if (ser.length >= 3) {
          const lastT = c[c.length - 1].time;
          return ser.map((v, idx) => ({ time: lastT - (ser.length - 1 - idx) * 300, value: v }))
            .filter((p) => Number.isFinite(p.value) && p.value > 0);
        }
      }
      return [];
    };
    const oiPts = hydrateDerivPts(ctx.oiPoints, 'oi', 'oi');
    const lsrPts = hydrateDerivPts(ctx.lsrPoints, 'lsr', 'lsr');

    const tpsSeries = new Array(c.length).fill(0), trdLvlSeries = new Array(c.length).fill(0);
    const expSeries = new Array(c.length).fill(0), expBtcSeries = new Array(c.length).fill(0);
    const emaScoreSeries = new Array(c.length).fill(0), rangeLvlSeries = new Array(c.length).fill(0);
    const barDeltaUsdSeries = new Array(c.length).fill(0), easTailFlags = new Array(c.length).fill(false);

    for (let i = 0; i < c.length; i++) {
      const bar = c[i];
      const rawTrades = bar.trades > 0 ? bar.trades : Math.round((bar.volume / Math.max(1e-9, bar.close)) * 0.25);
      tpsSeries[i] = Number((rawTrades / tfSec).toFixed(2));
      let baseSum = 0, cnt = 0;
      for (let k = Math.max(0, i - 20); k < i; k++) { baseSum += tpsSeries[k]; cnt++; }
      const ratio = tpsSeries[i] / (cnt > 0 ? Math.max(0.2, baseSum / cnt) : Math.max(0.2, tpsSeries[i]));
      trdLvlSeries[i] = ratio >= 3.2 ? 5 : ratio >= 2.4 ? 4 : ratio >= 1.8 ? 3 : ratio >= 1.45 ? 2 : ratio >= 1.2 ? 1 : 0;
      expSeries[i] = Number((((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000).toFixed(2));
      expBtcSeries[i] = isBtc ? 0 : Number((((rFast[i] - rSlow[i]) / Math.max(1e-9, rSlow[i])) * 1000).toFixed(2));
      emaScoreSeries[i] = (bar.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 1 : -1) + (e50[i] > e100[i] ? 1 : -1);

      if (i >= 20) {
        const w10 = c.slice(i - 10, i + 1), w38 = c.slice(Math.max(0, i - 38), i + 1);
        const span10 = Math.max(...w10.map((x) => x.high)) - Math.min(...w10.map((x) => x.low));
        const span38 = Math.max(1e-9, Math.max(...w38.map((x) => x.high)) - Math.min(...w38.map((x) => x.low)));
        const cr = span10 / span38;
        rangeLvlSeries[i] = cr <= 0.25 ? 5 : cr <= 0.35 ? 4 : cr <= 0.46 ? 3 : cr <= 0.60 ? 2 : 1;
      }
      const totV = Math.max(bar.volume, 1e-9);
      const buyV = Number.isFinite(bar.takerBuyVol) && bar.takerBuyVol > 0 ? bar.takerBuyVol : totV * (bar.close >= bar.open ? 0.54 : 0.46);
      barDeltaUsdSeries[i] = 2 * buyV - totV;
    }

    const easOiTrendTail = new Array(c.length).fill(null), easLsrTrendTail = new Array(c.length).fill(null);
    let eassetsInjectedBars = 0;
    if (coinEas && c.length > 0) {
      const injectTail = (baseKey, targetArr, allowScalar = true) => {
        const ser = readEassetsSeries(coinEas, baseKey, tf);
        if (ser.length > 1) {
          const offset = c.length - ser.length;
          for (let s = 0; s < ser.length; s++) {
            const idx = offset + s;
            if (idx >= 0 && idx < c.length && ser[s] !== null) { targetArr[idx] = ser[s]; easTailFlags[idx] = true; }
          }
          if (ser.length > eassetsInjectedBars) eassetsInjectedBars = Math.min(c.length, ser.length);
        } else if (allowScalar) {
          const val = readEassetsScalar(coinEas, baseKey, tf);
          if (val !== null) { targetArr[c.length - 1] = val; easTailFlags[c.length - 1] = true; if (!eassetsInjectedBars) eassetsInjectedBars = 1; }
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
        tlWindowByBar[i] = res.matched; timelineBarsMatched++;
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
    let lastSweptLiquidityLow = c[0].low, lastSweptLiquidityHigh = c[0].high;
    let runningBtc = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const oiAligned = new Array(c.length).fill(null), lsrAligned = new Array(c.length).fill(null);
    const features = new Array(c.length);

    for (let i = 0; i < c.length; i++) {
      let newPivotLow = null, newPivotHigh = null;
      if (i >= 4) {
        const p = i - 2, cp = c[p];
        if (cp.high >= c[p - 1].high && cp.high >= c[p - 2].high && cp.high >= c[p + 1].high && cp.high >= c[p + 2].high) {
          lastSwingHigh = cp.high; newPivotHigh = cp.high;
          confirmedSwingHighs.push({ idx: p, price: cp.high });
          if (confirmedSwingHighs.length > 30) confirmedSwingHighs.shift();
        }
        if (cp.low <= c[p - 1].low && cp.low <= c[p - 2].low && cp.low <= c[p + 1].low && cp.low <= c[p + 2].low) {
          lastSwingLow = cp.low; newPivotLow = cp.low;
          confirmedSwingLows.push({ idx: p, price: cp.low });
          if (confirmedSwingLows.length > 30) confirmedSwingLows.shift();
        }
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
      for (let k = Math.max(0, i - 3); k <= i; k++) { sumDelta4 += barDeltaUsdSeries[k]; sumVol4 += Math.max(c[k].volume, 1e-9); }
      const cvdImb4Pct = (sumDelta4 / Math.max(1e-9, sumVol4)) * 100;
      const cvdBullConfirmed = takerBuyPct >= 52.5 && cvdImb4Pct >= 2.2;
      const cvdBearConfirmed = takerBuyPct <= 47.5 && cvdImb4Pct <= -2.2;

      const prev10 = i >= 10 ? c.slice(i - 10, i) : c.slice(0, Math.max(1, i));
      const prev20 = i >= 20 ? c.slice(i - 20, i) : prev10;
      const low4 = i >= 4 ? Math.min(cur.low, c[i - 1].low, c[i - 2].low, c[i - 3].low) : cur.low;
      const high4 = i >= 4 ? Math.max(cur.high, c[i - 1].high, c[i - 2].high, c[i - 3].high) : cur.high;
      const low10 = prev10.length ? Math.min(...prev10.map((x) => x.low)) : cur.low;
      const high10 = prev10.length ? Math.max(...prev10.map((x) => x.high)) : cur.high;
      const avgVol = prev20.length ? prev20.reduce((s, x) => s + x.volume, 0) / prev20.length : cur.volume;
      const avgAtr20 = i >= 20 ? atrArr.slice(i - 20, i).reduce((s, x) => s + x, 0) / 20 : atr;
      const volRatio = cur.volume / Math.max(1e-9, avgVol);
      const distFromBaseAtr = (cur.close - low10) / atr, distFromTopAtr = (high10 - cur.close) / atr;

      const tlCur = tlWindowByBar[i];
      const trdLvl = tlCur ? Math.max(tlCur.trdLvl, trdLvlSeries[i]) : trdLvlSeries[i];
      const tpsNow = tlCur?.tps || tpsSeries[i];
      const ema = tlCur && tlCur.emaDir !== 0 ? tlCur.emaDir * 4 : emaScoreSeries[i];
      const rsi = (tlCur && tlCur.rsi !== null) ? tlCur.rsi : rsiArr[i];
      const exp = (tlCur && tlCur.exp !== null) ? tlCur.exp : expSeries[i];
      const expBtc = (tlCur && tlCur.expBtc !== null && !isBtc) ? tlCur.expBtc : expBtcSeries[i];
      const rangeLvl = tlCur ? Math.max(tlCur.rangeLvl, rangeLvlSeries[i]) : rangeLvlSeries[i];
      const tlFlipBull = Boolean(tlCur?.tlFlipBull), tlFlipBear = Boolean(tlCur?.tlFlipBear);

      let coilDurationBars = 0, preMaxRangeLvl = 0, boxHigh = -Infinity, boxLow = Infinity;
      for (let k = Math.max(0, i - 14); k < i; k++) {
        const rk = tlWindowByBar[k] ? Math.max(tlWindowByBar[k].rangeLvl, rangeLvlSeries[k]) : rangeLvlSeries[k];
        if (rk > preMaxRangeLvl) preMaxRangeLvl = rk;
        if (rk >= 3 || (k >= 6 && atrArr[k] <= avgAtr20 * 0.88)) {
          coilDurationBars++;
          if (c[k].high > boxHigh) boxHigh = c[k].high;
          if (c[k].low < boxLow) boxLow = c[k].low;
        }
      }
      if (i >= c.length - 16 && coinEas) {
        const mtfRng = Math.max(mtf.range15m || 0, mtf.range1h || 0, mtf.range4h || 0);
        if (mtfRng > preMaxRangeLvl) preMaxRangeLvl = mtfRng;
        if (mtfRng >= 4 && coilDurationBars < 4) coilDurationBars = 4;
      }
      if (!Number.isFinite(boxHigh) || !Number.isFinite(boxLow) || boxHigh <= boxLow) {
        const fb = i >= 8 ? c.slice(i - 8, i) : prev10;
        boxHigh = fb.length ? Math.max(...fb.map((x) => x.high)) : high10;
        boxLow = fb.length ? Math.min(...fb.map((x) => x.low)) : low10;
      }

      const decisionBoxMid = (boxHigh + boxLow) / 2;
      const decisionBoxWidthPct = boxLow > 0 ? ((boxHigh - boxLow) / boxLow) * 100 : 0;
      const coiledFuel = (preMaxRangeLvl >= 3 && coilDurationBars >= 3) || (i >= 6 && atrArr[i - 1] <= avgAtr20 * 0.85);
      const intenseAccumulation = (preMaxRangeLvl >= 4 && coilDurationBars >= 3) || coilDurationBars >= 5;
      const inDecisionZone = coiledFuel && cur.close <= boxHigh * 1.0005 && cur.close >= boxLow * 0.9995;
      const bodyRatio = Math.abs(cur.close - cur.open) / span;
      const trueDisplacementUp = cur.close > cur.open && bodyRatio >= 0.48 && closePos >= 0.62;
      const trueDisplacementDown = cur.close < cur.open && bodyRatio >= 0.48 && closePos <= 0.38;

      const boxBreakoutUp = coiledFuel && cur.close > boxHigh && cur.open <= boxHigh * 1.004 && (cur.close - boxHigh) <= atr * 1.85;
      const boxBreakoutDown = coiledFuel && cur.close < boxLow && cur.open >= boxLow * 0.996 && (boxLow - cur.close) <= atr * 1.85;
      const prevLow2 = i >= 1 ? Math.min(cur.low, c[i - 1].low) : cur.low;
      const prevHigh2 = i >= 1 ? Math.max(cur.high, c[i - 1].high) : cur.high;
      const boxSweepReclaimUp = coiledFuel && prevLow2 < boxLow * 0.9992 && cur.close > boxLow * 1.0004 && cur.close > cur.open &&
        (lowerWickPct >= 0.28 || (i >= 1 && c[i - 1].low < boxLow && bodyRatio >= 0.50)) && (cur.close - boxLow) <= atr * 1.4;
      const boxSweepRejectDown = coiledFuel && prevHigh2 > boxHigh * 1.0008 && cur.close < boxHigh * 0.9996 && cur.close < cur.open &&
        (upperWickPct >= 0.28 || (i >= 1 && c[i - 1].high > boxHigh && bodyRatio >= 0.50)) && (boxHigh - cur.close) <= atr * 1.4;

      let posDelta3 = 0, negDelta3 = 0;
      for (let k = Math.max(0, i - 2); k <= i; k++) {
        if (barDeltaUsdSeries[k] > 0) posDelta3++; else if (barDeltaUsdSeries[k] < 0) negDelta3++;
      }
      const flowPersistenceBull = posDelta3 >= 2 && exp > (i >= 1 ? expSeries[i - 1] - 0.2 : -99);
      const flowPersistenceBear = negDelta3 >= 2 && exp < (i >= 1 ? expSeries[i - 1] + 0.2 : 99);
      const rangeDrop = preMaxRangeLvl >= 4 && rangeLvl < preMaxRangeLvl;
      const rangeReleaseUp = boxBreakoutUp || (intenseAccumulation && rangeDrop && cur.close > decisionBoxMid && cur.close > cur.open);
      const rangeReleaseDown = boxBreakoutDown || (intenseAccumulation && rangeDrop && cur.close < decisionBoxMid && cur.close < cur.open);

      const expPrev3 = i >= 3 ? expSeries[i - 3] : 0, expBtcPrev3 = i >= 3 ? expBtcSeries[i - 3] : 0;
      const expRising = exp > 0 && exp > expPrev3, expFalling = exp < 0 && exp < expPrev3;
      const expBtcRising = isBtc ? expRising : (expBtc > 0 && expBtc > expBtcPrev3);
      const expBtcFalling = isBtc ? expFalling : (expBtc < 0 && expBtc < expBtcPrev3);

      let heldHigherLowVsBtc = false;
      if (!isBtc && i >= 16 && runningBtc.madeLowerLow) {
        const altLowPrev8 = Math.min(...c.slice(i - 16, i - 8).map((x) => x.low));
        const altLowLast8 = Math.min(...c.slice(i - 8, i + 1).map((x) => x.low));
        if (altLowLast8 > altLowPrev8 * 1.0005) heldHigherLowVsBtc = true;
      }
      const btcRegimeOkBull = isBtc || runningBtc.ret4Pct > -0.85 || expBtc >= 2.5 || heldHigherLowVsBtc;
      const btcRegimeOkBear = isBtc || runningBtc.ret4Pct < 0.85 || expBtc <= -2.5;

      const isRecent = i >= c.length - 24;
      const fundingSafeBull = !isRecent || liveFunding === null || liveFunding < DEFAULT_CONFIG.maxCrowdedFunding;
      const fundingSafeBear = !isRecent || liveFunding === null || liveFunding > -DEFAULT_CONFIG.maxCrowdedFunding;
      const negativeFundingSqueeze = isRecent && liveFunding !== null && liveFunding < -0.00008;

      let baseTpsSum = 0, baseTpsCnt = 0, wasQuietFlow = false, wasBullFlow = false;
      for (let k = Math.max(0, i - 11); k < Math.max(0, i - 1); k++) { baseTpsSum += tpsSeries[k]; baseTpsCnt++; }
      for (let k = Math.max(0, i - 7); k < i; k++) {
        if (expSeries[k] <= 1.8 || (!isBtc && expBtcSeries[k] <= 1.8) || emaScoreSeries[k] <= 0) wasQuietFlow = true;
        if (expSeries[k] >= -1.8 || (!isBtc && expBtcSeries[k] >= -1.8) || emaScoreSeries[k] >= 0) wasBullFlow = true;
      }
      const rawTpsJump = tpsNow / Math.max(0.15, baseTpsCnt > 0 ? baseTpsSum / baseTpsCnt : tpsNow);
      const tpsJumpRatio = (i >= c.length - 2 && Number.isFinite(mtf.easTpsAccelRatio) && mtf.easTpsAccelRatio > rawTpsJump) ? mtf.easTpsAccelRatio : rawTpsJump;
      const effectiveTpsDisplay = (i === c.length - 1 && Number.isFinite(mtf.tps1m) && mtf.tps1m > 0) ? mtf.tps1m : tpsNow;
      const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.35;

      // Alinhamento estrito até o fechamento da vela t + tfSec (Zero Look-Ahead Bias!)
      while (oiPtr + 1 < oiPts.length && oiPts[oiPtr + 1].time <= t + tfSec) oiPtr++;
      const oiNow = (oiPts.length && oiPts[oiPtr].time <= t + tfSec) ? oiPts[oiPtr].value : null;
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
      const lsrNow = (lsrPts.length && lsrPts[lsrPtr].time <= t + tfSec) ? lsrPts[lsrPtr].value : null;
      lsrAligned[i] = lsrNow;
      const lsrPrev = i >= 3 ? lsrAligned[i - 3] : null;
      let lsrTrend = 0, lsrDeltaPct = 0;
      const hasRealLsr = Number.isFinite(lsrNow) && lsrNow > 0;
      if (hasRealLsr) {
        lsrFast = lsrFast === 0 ? lsrNow : lsrNow * kFast + lsrFast * (1 - kFast);
        lsrSlow = lsrSlow === 0 ? lsrNow : lsrNow * kSlow + lsrSlow * (1 - kSlow);
        lsrTrend = ((lsrFast - lsrSlow) / Math.max(1e-9, lsrSlow)) * 1000;
        if (lsrPrev && lsrPrev > 0) lsrDeltaPct = ((lsrNow - lsrPrev) / lsrPrev) * 100;
      }

      const easOiTr = easOiTrendTail[i], easLsrTr = easLsrTrendTail[i];
      if (easOiTr !== null) oiTrend = easOiTr;
      if (easLsrTr !== null) lsrTrend = easLsrTr;

      const oiGreenBull = (hasRealOi || easOiTr !== null) ? (oiDeltaPct > 0.04 || oiTrend > 0.08) : (volRatio >= 1.25 && cvdBullConfirmed);
      const lsrGreenBull = (hasRealLsr || easLsrTr !== null) ? (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || (hasRealLsr && lsrNow <= 1.20)) : (cvdBullConfirmed && rsi <= 70);
      const oiGreenBear = (hasRealOi || easOiTr !== null) ? ((Math.abs(oiDeltaPct) > 0.05 || (easOiTr !== null && easOiTr < -0.4)) && cur.close < cur.open) : (volRatio >= 1.25 && cvdBearConfirmed);
      const lsrGreenBear = (hasRealLsr || easLsrTr !== null) ? ((hasRealLsr && lsrNow >= 1.75) || lsrDeltaPct > 0.04 || lsrTrend > 0.05) : (cvdBearConfirmed && rsi >= 30);

      const isMtfWindow = i >= c.length - 30;
      const easMtfBull = isMtfWindow && mtf.mtfBullAligned, easMtfBear = isMtfWindow && mtf.mtfBearAligned;
      const poolsAbove = confirmedSwingHighs.filter((h) => h.price > cur.close * 1.002).map((h) => h.price).sort((a, b) => a - b);
      const poolsBelow = confirmedSwingLows.filter((l) => l.price < cur.close * 0.998).map((l) => l.price).sort((a, b) => b - a);
      const roomToResAtr = ((poolsAbove[0] || cur.close + atr * 3.5) - cur.close) / atr;
      const roomToSupAtr = (cur.close - (poolsBelow[0] || cur.close - atr * 3.5)) / atr;

      const freshBullStart = i >= 10 && (wasQuietFlow || tlFlipBull) && cur.close > cur.open && noBullRejectWick && btcRegimeOkBull &&
        fundingSafeBull && exp > 0 && (isBtc || expBtc > 0) && distFromBaseAtr <= 2.6 && rsi >= 48 && rsi <= 73;
      const freshBearStart = i >= 10 && (wasBullFlow || tlFlipBear) && cur.close < cur.open && noBearRejectWick && btcRegimeOkBear &&
        fundingSafeBear && exp < 0 && (isBtc || expBtc < 0) && distFromTopAtr <= 2.6 && rsi <= 52 && rsi >= 27;

      const p1L = Math.min(25, (oiGreenBull ? 15 : 3) + (oiDeltaPct > 0.25 || (easOiTr !== null && easOiTr > 0.8) ? 5 : 0) + (cvdBullConfirmed ? 5 : 0));
      const p2L = Math.min(25, (lsrGreenBull ? 15 : 3) + (lsrDeltaPct < -0.25 || (easLsrTr !== null && easLsrTr < -0.8) || (hasRealLsr && lsrNow < 1.15) ? 6 : 0) + (negativeFundingSqueeze ? 4 : 0));
      const p3L = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseUp ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBull ? 3 : 0));
      let p4L = (exp > 0 ? (expRising ? 9 : 5) : 0) + ((isBtc ? exp > 2 : expBtc > 0) ? (expBtcRising ? 9 : 5) : 0) + (heldHigherLowVsBtc ? 4 : 0) + (easMtfBull ? 4 : 0) + (freshBullStart ? 4 : 0);
      if (rsi > 74 || distFromBaseAtr > 3.2 || !noBullRejectWick || !fundingSafeBull) p4L = Math.max(0, p4L - 16);
      p4L = Math.min(25, p4L);

      const p1S = Math.min(25, (oiGreenBear ? 15 : 3) + (cvdBearConfirmed ? 10 : 0));
      const p2S = Math.min(25, (lsrGreenBear ? 16 : 3) + (hasRealLsr && lsrNow >= 2.05 ? 9 : 0));
      const p3S = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseDown ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBear ? 3 : 0));
      let p4S = (exp < 0 ? (expFalling ? 10 : 6) : 0) + ((isBtc ? exp < -2 : expBtc < 0) ? (expBtcFalling ? 10 : 6) : 0) + (easMtfBear ? 4 : 0) + (freshBearStart ? 4 : 0);
      if (rsi < 26 || distFromTopAtr > 3.2 || !noBearRejectWick || !fundingSafeBear) p4S = Math.max(0, p4S - 16);
      p4S = Math.min(25, p4S);

      const accumFlowBull = inDecisionZone && (oiGreenBull || lsrGreenBull) && (isBtc || expBtc >= -1.5);
      const institutionalExhaustionTop = rsi >= 79 && (cur.close < cur.open || upperWickPct >= 0.42) && (!oiGreenBull || !lsrGreenBull);
      const institutionalExhaustionBot = rsi <= 21 && (cur.close > cur.open || lowerWickPct >= 0.42) && (!oiGreenBear || !lsrGreenBear);

      // Ciclo Completo Wyckoff & Liquidez 50% (Simétrico Long & Short!)
      const eqhCnt = confirmedSwingHighs.filter((h) => h.price > cur.close && Math.abs(h.price - (poolsAbove[0] || h.price)) / cur.close <= 0.004).length;
      const eqlCnt = confirmedSwingLows.filter((l) => l.price < cur.close && Math.abs(l.price - (poolsBelow[0] || l.price)) / cur.close <= 0.004).length;
      const hasLiquidityAbove = (poolsAbove.length > 0 && roomToResAtr >= 1.10) || eqhCnt >= 2 || (lsrGreenBull && oiGreenBull);
      const hasLiquidityBelow = (poolsBelow.length > 0 && roomToSupAtr >= 1.10) || eqlCnt >= 2 || (lsrGreenBear && oiGreenBear);

      const wyckoffSpringBull = Boolean((boxSweepReclaimUp || (i >= 6 && cur.low < low10 * 0.9994 && cur.close > low10 && lowerWickPct >= 0.25 && cur.close > cur.open)) && (oiGreenBull || lsrGreenBull || tpsJumpRatio >= 1.35));
      const wyckoffUtadBear = Boolean((boxSweepRejectDown || (i >= 6 && cur.high > high10 * 1.0006 && cur.close < high10 && upperWickPct >= 0.25 && cur.close < cur.open)) && (oiGreenBear || lsrGreenBear || tpsJumpRatio >= 1.35));

      const macroFloor32 = i >= 24 ? Math.min(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.low)) : low10;
      const sweptMinorLow = cur.low < (i >= 6 ? Math.min(...c.slice(i - 6, i).map((x) => x.low)) : low4) ||
        (i >= 2 && c[i - 1].low < Math.min(...c.slice(Math.max(0, i - 7), i - 1).map((x) => x.low))) || (cur.low <= e21[i] * 1.003 && cur.close > e21[i]);
      const wyckoffReaccumSweepLps = Boolean(i >= 24 && e21[i] >= e50[i] * 0.998 && cur.low > macroFloor32 * 1.012 && sweptMinorLow &&
        cur.close > cur.open && closePos >= 0.56 && cur.close >= e21[i] * 0.999 && (lsrGreenBull || oiGreenBull) &&
        (cvdBullConfirmed || barDeltaUsdSeries[i] > 0) && rsi >= 44 && rsi <= 71 && hasLiquidityAbove);

      const macroCeil32 = i >= 24 ? Math.max(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.high)) : high10;
      const sweptMinorHigh = cur.high > (i >= 6 ? Math.max(...c.slice(i - 6, i).map((x) => x.high)) : high4) || (cur.high >= e21[i] * 0.997 && cur.close < e21[i]);
      const wyckoffRedistSweepLpsy = Boolean(i >= 24 && e21[i] <= e50[i] * 1.002 && cur.high < macroCeil32 * 0.988 && sweptMinorHigh &&
        cur.close < cur.open && closePos <= 0.44 && cur.close <= e21[i] * 1.001 && (lsrGreenBear || oiGreenBear) &&
        (cvdBearConfirmed || barDeltaUsdSeries[i] < 0) && rsi >= 29 && rsi <= 56 && hasLiquidityBelow);

      if (wyckoffSpringBull || wyckoffReaccumSweepLps) lastSweptLiquidityLow = Math.min(cur.low, i >= 1 ? c[i - 1].low : cur.low);
      if (wyckoffUtadBear || wyckoffRedistSweepLpsy) lastSweptLiquidityHigh = Math.max(cur.high, i >= 1 ? c[i - 1].high : cur.high);

      const recentPeak20 = i >= 12 ? Math.max(...c.slice(Math.max(0, i - 20), i).map((x) => x.high)) : high10;
      const recentLow20 = i >= 12 ? Math.min(...c.slice(Math.max(0, i - 20), i).map((x) => x.low)) : low10;
      const liquidityVacuumTop = Boolean(i >= 15 && cur.high >= recentPeak20 * 0.999 && (roomToResAtr < 0.80 || rsi >= 75 || distFromBaseAtr >= 3.15) && (upperWickPct >= 0.36 || cur.close < cur.open) && (!oiGreenBull || !lsrGreenBull));
      const liquidityVacuumBottom = Boolean(i >= 15 && cur.low <= recentLow20 * 1.001 && (roomToSupAtr < 0.80 || rsi <= 25 || distFromTopAtr >= 3.15) && (lowerWickPct >= 0.36 || cur.close > cur.open) && (!oiGreenBear || !lsrGreenBear));

      features[i] = {
        symbol, i, time: t, open: cur.open, high: cur.high, low: cur.low, close: cur.close, atr,
        ema9: e9[i], ema21: e21[i], ema50: e50[i], volRatio, takerBuyPct, cvdImb4Pct, cvdBullConfirmed, cvdBearConfirmed,
        bodyRatio, trueDisplacementUp, trueDisplacementDown, flowPersistenceBull, flowPersistenceBear,
        boxSweepReclaimUp, boxSweepRejectDown, wyckoffSpringBull, wyckoffReaccumSweepLps, hasLiquidityAbove,
        wyckoffUtadBear, wyckoffRedistSweepLpsy, hasLiquidityBelow, liquidityVacuumTop, liquidityVacuumBottom,
        postSweepAnchorLow: lastSweptLiquidityLow, postSweepAnchorHigh: lastSweptLiquidityHigh,
        institutionalExhaustionTop, institutionalExhaustionBot, closePos, upperWickPct, lowerWickPct,
        noBullRejectWick, noBearRejectWick, coiledFuel, intenseAccumulation, coilDurationBars, preMaxRangeLvl, rangeLvl,
        decisionBoxHigh: boxHigh, decisionBoxLow: boxLow, decisionBoxMid, decisionBoxWidthPct,
        inDecisionZone, accumFlowBull, boxBreakoutUp, boxBreakoutDown, rangeReleaseUp, rangeReleaseDown,
        heldHigherLowVsBtc, btcRegimeOkBull, btcRegimeOkBear, fundingSafeBull, fundingSafeBear, negativeFundingSqueeze,
        hasTimelineBar: Boolean(tlCur), hasEassetsBar: Boolean(easTailFlags[i]), tlFlipBull, tlFlipBear, easMtfBull, easMtfBear,
        low4, high4, low10, high10, lastSwingLow, lastSwingHigh, newPivotLow, newPivotHigh,
        poolsAbove: poolsAbove.slice(0, 6), poolsBelow: poolsBelow.slice(0, 6),
        roomToResAtr, roomToSupAtr, distFromBaseAtr, distFromTopAtr,
        trdLvl, tpsNow: effectiveTpsDisplay, tpsJumpRatio, hftIgnited, ema, rsi, exp, expBtc,
        expRising, expFalling, expBtcRising, expBtcFalling, oiNow, lsrNow, oiTrend, lsrTrend,
        oiGreenBull, lsrGreenBull, oiGreenBear, lsrGreenBear, freshBullStart, freshBearStart,
        p1L, p2L, p3L, p4L, p1S, p2S, p3S, p4S,
        ignitionScoreLong: p1L + p2L + p3L + p4L, ignitionScoreShort: p1S + p2S + p3S + p4S
      };
    }

    features.dataFeedMeta = {
      symbol, tf, hasEassets: mtf.hasEassets, eassetsBars: eassetsInjectedBars,
      hasTimeline: mtf.hasTimeline, timelineMinutes: timelineRows.length,
      timelineBarsMatched: timelineBarsMatched, mtf
    };
    return features;
  }

  return buildFeatureMatrix;
});

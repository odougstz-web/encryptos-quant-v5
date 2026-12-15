/**
 * PARTE 2/5 DO MOTOR — MATRIZ CAUSAL DE FEATURES VELA A VELA, 6 PILARES & CICLO WYCKOFF
 * Arquivo Oficial: js/market/feature-matrix.js
 * Global / Node:   window.EncryptosFeatureMatrix (v5.0.1 Modular)
 * Padrão UMD / IIFE Zero-Build • 100% Safari iOS & Node.js 20 Safe • Zero Look-Ahead Bias
 *
 * Responsabilidades isoladas deste módulo:
 *  1. Construir a matriz causal vela a vela (features.length === candles.length) sem vazar dados futuros;
 *  2. Confirmar pivôs fractais (micro e HTF) exigindo estritamente 2 velas fechadas à direita (i - 2);
 *  3. Alinhar Open Interest (oiPoints), Long/Short Ratio (lsrPoints), séries do eAssets e minutos
 *     do Timeline 1m respeitando rigorosamente o fechamento de cada candle;
 *  4. Calcular nativamente os 6 Pilares da Sincronia Encryptos, diferenciando entrada real de OI Novo
 *     de simples Short Covering, além de mapear Região de Decisão (R3–R5), Meio Morto da Caixa (30%–70%),
 *     Spring, UTAD, SOS, Reload LPS/LPSY e Vácuo de Liquidez (Topo/Fundo).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory;
  }
  if (root) {
    root.EncryptosFeatureMatrix = factory;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosFeatureMatrix = factory;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (deps) {
  'use strict';

  var DEFAULT_CONFIG = (deps && deps.DEFAULT_CONFIG) || { maxCrowdedFunding: 0.00045 };
  var TF_SEC = (deps && deps.TF_SEC) || {
    '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1D': 86400
  };
  var calcEmaValues = deps.calcEmaValues;
  var calcRsiValues = deps.calcRsiValues;
  var calcAtrValues = deps.calcAtrValues;
  var normSym = deps.normSym;
  var readEassetsSeries = deps.readEassetsSeries;
  var resolveCoinExternalFeeds = deps.resolveCoinExternalFeeds;
  var aggregateTimelineWindow = deps.aggregateTimelineWindow;

  function toSec(t) {
    var n = Number(t) || 0;
    return n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
  }

  function sanitizePointSeries(rawArr) {
    if (!Array.isArray(rawArr) || !rawArr.length) return [];
    var out = [];
    for (var i = 0; i < rawArr.length; i++) {
      var pt = rawArr[i];
      if (!pt) continue;
      var t = toSec(pt.time !== undefined ? pt.time : pt.timestamp);
      var v = Number(pt.value !== undefined ? pt.value : (pt.sumOpenInterestValue || pt.sumOpenInterest || pt.longShortRatio));
      if (t > 0 && Number.isFinite(v)) {
        out.push({ time: t, value: v });
      }
    }
    out.sort(function (a, b) { return a.time - b.time; });
    return out;
  }

  /**
   * Constrói o array completo de features causais vela a vela para backtest, ML 16D e leitura ao vivo.
   */
  return function buildFeatureMatrix(ctx) {
    var context = ctx || {};
    var rawCandles = Array.isArray(context.candles) ? context.candles : [];
    var n = rawCandles.length;
    if (!n) return [];

    var symbol = normSym(context.symbol || 'BTCUSDT');
    var isBtc = symbol === 'BTCUSDT';
    var tf = String(context.tf || '15m');
    var tfKey = tf.toLowerCase();
    var tfSec = TF_SEC[tf] || TF_SEC[tfKey] || 900;

    // 1. Normalização causal dos candles (preservando n exato)
    var candles = new Array(n);
    var closes = new Array(n);
    for (var cIdx = 0; cIdx < n; cIdx++) {
      var rc = rawCandles[cIdx] || {};
      var cl = Number(rc.close) || 0;
      var op = Number(rc.open) || cl;
      var hi = Math.max(cl, op, Number(rc.high) || cl);
      var loPos = Number(rc.low);
      var lo = (Number.isFinite(loPos) && loPos > 0) ? Math.min(cl, op, loPos) : Math.min(cl, op);
      var vol = Number(rc.volume !== undefined ? rc.volume : rc.quoteVolume) || 0;
      var trds = Number(rc.trades) || 0;
      var tbv = Number(rc.takerBuyVol !== undefined ? rc.takerBuyVol : rc.takerBuyVolume);
      if (!Number.isFinite(tbv) || tbv < 0) {
        tbv = vol * (cl >= op ? 0.53 : 0.47);
      } else if (vol > 0 && tbv > vol) {
        // Caso takerBuyVol tenha vindo em moeda base e volume em quote USD, converte proporcionalmente
        tbv = (tbv * cl <= vol * 1.05) ? (tbv * cl) : (vol * 0.52);
      }
      candles[cIdx] = {
        time: toSec(rc.time),
        open: op,
        high: hi,
        low: lo,
        close: cl,
        volume: vol,
        trades: trds,
        takerBuyVol: tbv
      };
      closes[cIdx] = cl;
    }

    // 2. Médias, RSI e ATR estritamente causais
    var ema9Arr = calcEmaValues(closes, 9);
    var ema21Arr = calcEmaValues(closes, 21);
    var ema50Arr = calcEmaValues(closes, 50);
    var htfEmaSlowArr = calcEmaValues(closes, 63);
    var rsiArr = calcRsiValues(closes, 14);
    var atrArr = calcAtrValues(candles, 14);

    // 3. Alinhamento causal com BTCUSDT (zero vazamento de velas futuras)
    var rawBtc = Array.isArray(context.btcCandles) ? context.btcCandles : [];
    var hasBtcSeries = !isBtc && rawBtc.length >= 10;
    var btcByTime = new Map();
    var btcSorted = [];
    if (hasBtcSeries) {
      for (var bIdx = 0; bIdx < rawBtc.length; bIdx++) {
        var bc = rawBtc[bIdx];
        if (!bc || !(Number(bc.close) > 0)) continue;
        var bt = toSec(bc.time);
        var bBar = {
          time: bt,
          open: Number(bc.open) || Number(bc.close),
          high: Number(bc.high) || Number(bc.close),
          low: Number(bc.low) || Number(bc.close),
          close: Number(bc.close)
        };
        btcByTime.set(bt, bBar);
        btcSorted.push(bBar);
      }
      btcSorted.sort(function (a, b) { return a.time - b.time; });
      hasBtcSeries = btcSorted.length >= 10;
    }

    var ratioSeries = new Array(n);
    var btcAligned = new Array(n);
    var btcPtr = 0;
    var lastKnownBtc = hasBtcSeries ? btcSorted[0] : null;

    for (var rIdx = 0; rIdx < n; rIdx++) {
      var curT = candles[rIdx].time;
      if (hasBtcSeries) {
        if (btcByTime.has(curT)) {
          lastKnownBtc = btcByTime.get(curT);
        } else {
          while (btcPtr + 1 < btcSorted.length && btcSorted[btcPtr + 1].time <= curT) {
            btcPtr++;
          }
          if (btcSorted[btcPtr].time <= curT) {
            lastKnownBtc = btcSorted[btcPtr];
          }
        }
        btcAligned[rIdx] = lastKnownBtc;
        ratioSeries[rIdx] = closes[rIdx] / Math.max(1e-9, lastKnownBtc ? lastKnownBtc.close : 1);
      } else {
        btcAligned[rIdx] = isBtc ? candles[rIdx] : null;
        ratioSeries[rIdx] = closes[rIdx];
      }
    }

    var ratioFast = calcEmaValues(ratioSeries, 6);
    var ratioSlow = calcEmaValues(ratioSeries, 18);

    // 4. Feeds externos da moeda (eAssets 500+, Sessions & Timeline 1m)
    var feeds = typeof resolveCoinExternalFeeds === 'function'
      ? resolveCoinExternalFeeds(symbol, context)
      : { coinEas: null, btcEas: null, timelineRows: [], cloudHistory: [], mtf: {} };
    var coinEas = feeds.coinEas;
    var mtf = feeds.mtf || {};
    var tlRows = Array.isArray(feeds.timelineRows) ? feeds.timelineRows : [];

    var easSeries = {
      tps: coinEas ? readEassetsSeries(coinEas, 'trades_second', tfKey) : [],
      trdLvl: coinEas ? readEassetsSeries(coinEas, 'trades_level', tfKey) : [],
      rsi: coinEas ? readEassetsSeries(coinEas, 'rsi', tfKey) : [],
      exp: coinEas ? readEassetsSeries(coinEas, 'exp', tfKey) : [],
      expBtc: coinEas ? readEassetsSeries(coinEas, 'exp_btc', tfKey) : [],
      rangeLvl: coinEas ? readEassetsSeries(coinEas, 'range_level', tfKey) : [],
      oi: coinEas ? readEassetsSeries(coinEas, 'oi', '5m') : [],
      oiTrend: coinEas ? readEassetsSeries(coinEas, 'oi_trend', '5m') : [],
      lsr: coinEas ? readEassetsSeries(coinEas, 'lsr', '5m') : [],
      lsrTrend: coinEas ? readEassetsSeries(coinEas, 'lsr_trend', '5m') : []
    };

    var maxEasSeriesLen = Math.max(
      easSeries.tps.length,
      easSeries.exp.length,
      easSeries.rangeLvl.length,
      easSeries.oiTrend.length
    );

    function pickEasAtBar(arr, barIndex) {
      if (!Array.isArray(arr) || !arr.length) return null;
      // Série histórica de múltiplos pontos alinha de trás para frente; escalar único vale só nas 2 velas finais
      if (arr.length === 1) {
        return barIndex >= n - 2 ? arr[0] : null;
      }
      var idx = arr.length - (n - barIndex);
      return (idx >= 0 && idx < arr.length && Number.isFinite(arr[idx])) ? arr[idx] : null;
    }

    // 5. Séries históricas de Derivativos (OI e LSR alinhados apenas até o fechamento da vela!)
    var oiPts = sanitizePointSeries(context.oiPoints);
    var lsrPts = sanitizePointSeries(context.lsrPoints);
    var oiPtr = 0;
    var lsrPtr = 0;

    var rawFunding = context.fundingRate !== undefined && context.fundingRate !== null
      ? Number(context.fundingRate)
      : (coinEas && coinEas.funding_rate !== undefined ? Number(coinEas.funding_rate) : null);
    var liveFunding = Number.isFinite(rawFunding) ? rawFunding : null;
    var crowdedLim = Number(DEFAULT_CONFIG.maxCrowdedFunding) || 0.00045;

    // 6. Estado acumulado estritamente causal durante a varredura i = 0..n-1
    var features = new Array(n);
    var tpsHistory = new Array(n).fill(0);
    var confirmedPivotLows = [];
    var confirmedPivotHighs = [];
    var lastHtfSwingLow = candles[0].low;
    var lastHtfSwingHigh = candles[0].high;
    var lastPostSweepLow = candles[0].low;
    var lastPostSweepHigh = candles[0].high;
    var coilStreak = 0;
    var intenseStreak = 0;
    var tlPtr = 0;
    var easBarsAligned = 0;

    for (var i = 0; i < n; i++) {
      var cur = candles[i];
      var prev = i > 0 ? candles[i - 1] : cur;
      var barStart = cur.time;
      var barEnd = cur.time + tfSec;

      var atr = Math.max(Number(atrArr[i]) || 0, cur.close * 0.0022, 1e-9);
      var span = Math.max(cur.high - cur.low, cur.close * 0.0002, 1e-9);
      var body = Math.abs(cur.close - cur.open);
      var bodyRatio = body / span;
      var closePos = (cur.close - cur.low) / span;
      var upperWickPct = (cur.high - Math.max(cur.open, cur.close)) / span;
      var lowerWickPct = (Math.min(cur.open, cur.close) - cur.low) / span;

      // Pivôs Fractais Causais: confirmados somente com 2 velas fechadas à direita (candidato p = i - 2)
      var newPivotLow = null;
      var newPivotHigh = null;
      var htfNewPivotLow = null;
      var htfNewPivotHigh = null;

      if (i >= 4) {
        var pIdx = i - 2;
        var pBar = candles[pIdx];
        if (
          pBar.low <= candles[pIdx - 1].low &&
          pBar.low <= candles[pIdx - 2].low &&
          pBar.low < candles[pIdx + 1].low &&
          pBar.low < cur.low
        ) {
          newPivotLow = pBar.low;
          confirmedPivotLows.push(pBar.low);
          if (confirmedPivotLows.length > 24) confirmedPivotLows.shift();

          if (pIdx >= 4 && pBar.low <= candles[pIdx - 3].low && pBar.low <= candles[pIdx - 4].low) {
            htfNewPivotLow = pBar.low;
            lastHtfSwingLow = pBar.low;
          }
        }
        if (
          pBar.high >= candles[pIdx - 1].high &&
          pBar.high >= candles[pIdx - 2].high &&
          pBar.high > candles[pIdx + 1].high &&
          pBar.high > cur.high
        ) {
          newPivotHigh = pBar.high;
          confirmedPivotHighs.push(pBar.high);
          if (confirmedPivotHighs.length > 24) confirmedPivotHighs.shift();

          if (pIdx >= 4 && pBar.high >= candles[pIdx - 3].high && pBar.high >= candles[pIdx - 4].high) {
            htfNewPivotHigh = pBar.high;
            lastHtfSwingHigh = pBar.high;
          }
        }
      }

      // Janelas anteriores estritamente < i para referência de rompimento e varredura (sweep)
      var low4 = cur.low;
      var high4 = cur.high;
      for (var k4 = Math.max(0, i - 3); k4 <= i; k4++) {
        if (candles[k4].low < low4) low4 = candles[k4].low;
        if (candles[k4].high > high4) high4 = candles[k4].high;
      }

      var boxStart = Math.max(0, i - 12);
      var boxEnd = Math.max(1, i);
      var boxHigh = -Infinity;
      var boxLow = Infinity;
      var volSum = 0;
      var volCnt = 0;
      for (var kb = boxStart; kb < boxEnd; kb++) {
        if (candles[kb].high > boxHigh) boxHigh = candles[kb].high;
        if (candles[kb].low < boxLow) boxLow = candles[kb].low;
        volSum += candles[kb].volume;
        volCnt++;
      }
      if (!Number.isFinite(boxHigh) || boxHigh <= 0) boxHigh = cur.high;
      if (!Number.isFinite(boxLow) || boxLow <= 0) boxLow = cur.low;

      var low10 = Infinity;
      var high10 = -Infinity;
      for (var k10 = Math.max(0, i - 10); k10 < boxEnd; k10++) {
        if (candles[k10].low < low10) low10 = candles[k10].low;
        if (candles[k10].high > high10) high10 = candles[k10].high;
      }
      if (!Number.isFinite(low10)) low10 = boxLow;
      if (!Number.isFinite(high10)) high10 = boxHigh;

      var w34Start = Math.max(0, i - 34);
      var max34 = cur.high;
      var min34 = cur.low;
      for (var k34 = w34Start; k34 <= i; k34++) {
        if (candles[k34].high > max34) max34 = candles[k34].high;
        if (candles[k34].low < min34) min34 = candles[k34].low;
      }
      var span34 = Math.max(max34 - min34, atr * 1.5, 1e-9);

      // Compressão de Causa / Região de Decisão (R1 a R5)
      var boxSpan = Math.max(0, boxHigh - boxLow);
      var compRatio = boxSpan / span34;
      var calcRng = i < 10 ? 1 : (compRatio <= 0.25 ? 5 : compRatio <= 0.35 ? 4 : compRatio <= 0.47 ? 3 : compRatio <= 0.62 ? 2 : 1);
      var easRngBar = pickEasAtBar(easSeries.rangeLvl, i);
      var rangeLvl = easRngBar !== null ? Math.max(calcRng, Math.round(easRngBar)) : calcRng;
      var macroRangeLvl = (i >= n - 3 && coinEas)
        ? Math.max(rangeLvl, Number(mtf.range15m) || 0, Number(mtf.range1h) || 0, Number(mtf.range4h) || 0)
        : rangeLvl;
      var prevFeature = i > 0 ? features[i - 1] : null;
      var preMaxRangeLvl = prevFeature ? Math.max(prevFeature.rangeLvl || 0, prevFeature.preMaxRangeLvl ? Math.min(4, prevFeature.preMaxRangeLvl) : 0) : rangeLvl;

      if (rangeLvl >= 3) coilStreak++;
      else if (cur.close <= boxHigh && cur.close >= boxLow && coilStreak > 0) coilStreak = Math.max(1, coilStreak - 1);
      else coilStreak = 0;

      if (rangeLvl >= 4 || macroRangeLvl >= 4) intenseStreak++;
      else intenseStreak = 0;

      var coilDurationBars = coilStreak > 0 ? coilStreak : (prevFeature ? prevFeature.coilDurationBars || 0 : 0);
      var coiledFuel = Boolean(rangeLvl >= 3 || preMaxRangeLvl >= 3 || coilDurationBars >= 3 || macroRangeLvl >= 4);
      var intenseAccumulation = Boolean(intenseStreak >= 3 || (coilDurationBars >= 4 && Math.max(rangeLvl, preMaxRangeLvl) >= 4));

      var decisionBoxHigh = boxHigh;
      var decisionBoxLow = boxLow;
      var decisionBoxMid = (decisionBoxHigh + decisionBoxLow) * 0.5;
      var decisionBoxWidthPct = decisionBoxLow > 0 ? ((decisionBoxHigh - decisionBoxLow) / decisionBoxLow) * 100 : 0;

      var insideBox = coiledFuel && cur.close <= decisionBoxHigh && cur.close >= decisionBoxLow;
      var boxPos = boxSpan > 1e-9 ? ((cur.close - decisionBoxLow) / boxSpan) : 0.5;
      var inDeadMidBox = Boolean(insideBox && boxPos >= 0.30 && boxPos <= 0.70 && decisionBoxWidthPct >= 0.45);

      var trueDisplacementUp = Boolean(cur.close > cur.open && bodyRatio >= 0.46 && closePos >= 0.60 && body >= atr * 0.38);
      var trueDisplacementDown = Boolean(cur.close < cur.open && bodyRatio >= 0.46 && closePos <= 0.40 && body >= atr * 0.38);

      var boxBreakoutUp = Boolean(i >= 8 && cur.close > decisionBoxHigh && cur.open <= decisionBoxHigh * 1.006 && cur.close > cur.open);
      var boxBreakoutDown = Boolean(i >= 8 && cur.close < decisionBoxLow && cur.open >= decisionBoxLow * 0.994 && cur.close < cur.open);
      var rangeReleaseUp = Boolean(coiledFuel && boxBreakoutUp);
      var rangeReleaseDown = Boolean(coiledFuel && boxBreakoutDown);
      var inDecisionZone = Boolean(insideBox && !rangeReleaseUp && !rangeReleaseDown);

      // Sweeps / Agulhadas de Limpeza nas Bordas
      var minRecent2Low = Math.min(cur.low, prev.low);
      var maxRecent2High = Math.max(cur.high, prev.high);
      var boxSweepReclaimUp = Boolean(
        i >= 6 &&
        minRecent2Low < decisionBoxLow * 0.9995 &&
        cur.close > decisionBoxLow &&
        cur.close > cur.open &&
        (lowerWickPct >= 0.24 || closePos >= 0.58)
      );
      var boxSweepRejectDown = Boolean(
        i >= 6 &&
        maxRecent2High > decisionBoxHigh * 1.0005 &&
        cur.close < decisionBoxHigh &&
        cur.close < cur.open &&
        (upperWickPct >= 0.24 || closePos <= 0.42)
      );

      // Agregação Timeline 1m intra-vela (quando disponível)
      var tlMatched = null;
      if (tlRows.length && typeof aggregateTimelineWindow === 'function') {
        var tlAgg = aggregateTimelineWindow(tlRows, tlPtr, barStart, barEnd, isBtc);
        tlPtr = tlAgg.nextPtr;
        tlMatched = tlAgg.matched;
      }

      // Volume, Agressão Taker & CVD acumulado de 4 velas
      var avgVol = volCnt > 0 ? Math.max(1e-9, volSum / volCnt) : Math.max(1e-9, cur.volume);
      var volRatio = cur.volume > 0 ? Number((cur.volume / avgVol).toFixed(2)) : 1;
      var takerBuyPct = cur.volume > 0 ? Number(((cur.takerBuyVol / cur.volume) * 100).toFixed(2)) : 50;

      var delta4Sum = 0;
      var vol4Sum = 0;
      var bullDeltaBars = 0;
      var bearDeltaBars = 0;
      for (var kd = Math.max(0, i - 3); kd <= i; kd++) {
        var bBar = candles[kd];
        var dBar = 2 * bBar.takerBuyVol - bBar.volume;
        delta4Sum += dBar;
        vol4Sum += Math.max(1e-9, bBar.volume);
        if (dBar > 0) bullDeltaBars++;
        else if (dBar < 0) bearDeltaBars++;
      }
      var cvdImb4Pct = Number(((delta4Sum / Math.max(1e-9, vol4Sum)) * 100).toFixed(2));
      var cvdBullConfirmed = Boolean(cvdImb4Pct >= 1.6 || takerBuyPct >= 52.4);
      var cvdBearConfirmed = Boolean(cvdImb4Pct <= -1.6 || takerBuyPct <= 47.6);
      var flowPersistenceBull = Boolean(bullDeltaBars >= 3 && cvdImb4Pct > 0.8);
      var flowPersistenceBear = Boolean(bearDeltaBars >= 3 && cvdImb4Pct < -0.8);

      // Frequência Algorítmica HFT (TPS + Trades Level)
      var rawTpsCandle = cur.trades > 0 ? (cur.trades / tfSec) : Math.max(0.5, volRatio * 2.5);
      var easTpsBar = pickEasAtBar(easSeries.tps, i);
      if (easTpsBar !== null) easBarsAligned++;
      var tpsNow = Number((tlMatched ? tlMatched.tps : (easTpsBar !== null ? easTpsBar : rawTpsCandle)).toFixed(2));
      tpsHistory[i] = tpsNow;

      var tpsSum = 0;
      var tpsCnt = 0;
      for (var kt = Math.max(0, i - 16); kt < i; kt++) {
        if (tpsHistory[kt] > 0) {
          tpsSum += tpsHistory[kt];
          tpsCnt++;
        }
      }
      var tpsBase = tpsCnt > 0 ? Math.max(0.25, tpsSum / tpsCnt) : Math.max(0.25, tpsNow);
      var tpsJumpRatio = Number((tpsNow / tpsBase).toFixed(2));
      if (i >= n - 2 && Number.isFinite(mtf.easTpsAccelRatio) && mtf.easTpsAccelRatio > tpsJumpRatio) {
        tpsJumpRatio = Number(mtf.easTpsAccelRatio.toFixed(2));
      }

      var calcTrdLvl = tpsJumpRatio >= 2.8 ? 5 : tpsJumpRatio >= 2.2 ? 4 : tpsJumpRatio >= 1.7 ? 3 : tpsJumpRatio >= 1.38 ? 2 : tpsJumpRatio >= 1.18 ? 1 : 0;
      var easLvlBar = pickEasAtBar(easSeries.trdLvl, i);
      var trdLvl = Math.max(
        calcTrdLvl,
        tlMatched ? (tlMatched.trdLvl || 0) : 0,
        easLvlBar !== null ? Math.round(easLvlBar) : 0,
        (i >= n - 2 && Number.isFinite(mtf.trdLvl1m)) ? Math.round(mtf.trdLvl1m) : 0
      );
      var hftIgnited = Boolean(trdLvl >= 1 || tpsJumpRatio >= 1.25 || (volRatio >= 1.28 && Math.abs(cvdImb4Pct) >= 1.8));

      // Alinhamento EMAs, EXP USD, EXP BTC & RSI
      var e9 = ema9Arr[i];
      var e21 = ema21Arr[i];
      var e50 = ema50Arr[i];
      var htfSlow = htfEmaSlowArr[i];
      var emaScore = (cur.close > e9 ? 2 : -2) + (e9 > e21 ? 2 : -2) + (e21 > e50 ? 2 : -2);
      var htfTrendBull = Boolean(cur.close >= htfSlow * 0.997 && e21 >= e50 * 0.998);
      var htfTrendBear = Boolean(cur.close <= htfSlow * 1.003 && e21 <= e50 * 1.002);

      var calcExp = Number((((e9 - e21) / Math.max(1e-9, e21)) * 1000).toFixed(2));
      var easExpBar = pickEasAtBar(easSeries.exp, i);
      var exp = tlMatched && tlMatched.exp !== null
        ? Number(tlMatched.exp)
        : (easExpBar !== null ? Number(easExpBar) : calcExp);

      var calcExpBtc = isBtc
        ? exp
        : (hasBtcSeries ? Number((((ratioFast[i] - ratioSlow[i]) / Math.max(1e-9, ratioSlow[i])) * 1000).toFixed(2)) : exp);
      var easExpBtcBar = pickEasAtBar(easSeries.expBtc, i);
      var expBtc = isBtc
        ? exp
        : (tlMatched && tlMatched.expBtc !== null
          ? Number(tlMatched.expBtc)
          : (easExpBtcBar !== null && easExpBtcBar !== 0 ? Number(easExpBtcBar) : calcExpBtc));

      var prevExp = prevFeature ? prevFeature.exp : exp;
      var prevExpBtc = prevFeature ? prevFeature.expBtc : expBtc;
      var expRising = Boolean(exp > 0 && exp >= prevExp - 0.15);
      var expFalling = Boolean(exp < 0 && exp <= prevExp + 0.15);
      var expBtcRising = Boolean(isBtc ? expRising : (expBtc > 0 && expBtc >= prevExpBtc - 0.15));
      var expBtcFalling = Boolean(isBtc ? expFalling : (expBtc < 0 && expBtc <= prevExpBtc + 0.15));

      var easRsiBar = pickEasAtBar(easSeries.rsi, i);
      var rsi = Number((tlMatched && tlMatched.rsi !== null ? tlMatched.rsi : (easRsiBar !== null ? easRsiBar : rsiArr[i])).toFixed(2));

      // Força Relativa Estrutural (HL vs BTC) e Regime BTC Causal
      var heldHigherLowVsBtc = false;
      var btcRegimeOkBull = true;
      var btcRegimeOkBear = true;

      if (hasBtcSeries && i >= 12) {
        var btcNow = btcAligned[i];
        var btcPrev4 = btcAligned[i - 4];
        if (btcNow && btcPrev4 && btcPrev4.close > 0) {
          var btcRet4 = ((btcNow.close - btcPrev4.close) / btcPrev4.close) * 100;
          var btcMinRecent = Infinity;
          var btcMinOld = Infinity;
          var altMinRecent = Infinity;
          var altMinOld = Infinity;
          for (var kh = i - 5; kh <= i; kh++) {
            if (btcAligned[kh] && btcAligned[kh].low < btcMinRecent) btcMinRecent = btcAligned[kh].low;
            if (candles[kh].low < altMinRecent) altMinRecent = candles[kh].low;
          }
          for (var ko = i - 12; ko < i - 5; ko++) {
            if (btcAligned[ko] && btcAligned[ko].low < btcMinOld) btcMinOld = btcAligned[ko].low;
            if (candles[ko].low < altMinOld) altMinOld = candles[ko].low;
          }
          heldHigherLowVsBtc = Boolean(btcMinRecent < btcMinOld * 0.9995 && altMinRecent > altMinOld * 1.0005);
          if (btcRet4 <= -0.95 && !heldHigherLowVsBtc && expBtc < 1.6) {
            btcRegimeOkBull = false;
          }
          if (btcRet4 >= 1.15 && expBtc > -1.4) {
            btcRegimeOkBear = false;
          }
        }
      }

      // Open Interest & Long/Short Ratio (Histórico causal até barEnd -> eAssets -> Proxy Taker/Volume)
      while (oiPtr + 1 < oiPts.length && oiPts[oiPtr + 1].time <= barEnd) oiPtr++;
      var hasRealOiAtBar = oiPts.length > 0 && oiPts[oiPtr].time <= barEnd && (barEnd - oiPts[oiPtr].time) <= tfSec * 8;
      var oiNow = hasRealOiAtBar ? oiPts[oiPtr].value : pickEasAtBar(easSeries.oi, i);

      var oiPrevRef = (i >= 3 && features[i - 3] && Number.isFinite(features[i - 3].oiNow)) ? features[i - 3].oiNow : null;
      var oiDelta3Pct = (Number.isFinite(oiNow) && oiNow > 0 && Number.isFinite(oiPrevRef) && oiPrevRef > 0)
        ? (((oiNow - oiPrevRef) / oiPrevRef) * 100)
        : null;

      var easOiTrBar = pickEasAtBar(easSeries.oiTrend, i);
      if (easOiTrBar === null && i >= n - 2 && Number.isFinite(mtf.oiTrend5m)) {
        easOiTrBar = mtf.oiTrend5m;
      } else if (easOiTrBar === null && i >= n - 2 && Number.isFinite(mtf.oiTrend4h)) {
        easOiTrBar = Number((mtf.oiTrend4h * 0.22).toFixed(2));
      }

      var oiTrend = easOiTrBar !== null
        ? Number(easOiTrBar)
        : (oiDelta3Pct !== null ? Number((oiDelta3Pct * 2.5).toFixed(2)) : Number(((volRatio - 1) * 2.2 + cvdImb4Pct * 0.35).toFixed(2)));

      while (lsrPtr + 1 < lsrPts.length && lsrPts[lsrPtr + 1].time <= barEnd) lsrPtr++;
      var hasRealLsrAtBar = lsrPts.length > 0 && lsrPts[lsrPtr].time <= barEnd && (barEnd - lsrPts[lsrPtr].time) <= tfSec * 8;
      var lsrNow = hasRealLsrAtBar ? lsrPts[lsrPtr].value : pickEasAtBar(easSeries.lsr, i);
      if (lsrNow === null && i >= n - 2 && Number.isFinite(mtf.lsr5m)) lsrNow = mtf.lsr5m;

      var lsrPrevRef = (i >= 3 && features[i - 3] && Number.isFinite(features[i - 3].lsrNow)) ? features[i - 3].lsrNow : null;
      var lsrDelta3 = (Number.isFinite(lsrNow) && Number.isFinite(lsrPrevRef)) ? (lsrNow - lsrPrevRef) : null;

      var easLsrTrBar = pickEasAtBar(easSeries.lsrTrend, i);
      if (easLsrTrBar === null && i >= n - 2 && Number.isFinite(mtf.lsrTrend5m)) easLsrTrBar = mtf.lsrTrend5m;

      var lsrTrend = easLsrTrBar !== null
        ? Number(easLsrTrBar)
        : (lsrDelta3 !== null ? Number((lsrDelta3 * 25).toFixed(2)) : (cvdBullConfirmed && rsi <= 68 ? -0.6 : (cvdBearConfirmed ? 0.6 : 0)));

      var shortCoveringOnly = Boolean(
        cur.close > cur.open &&
        ((oiDelta3Pct !== null && oiDelta3Pct < -0.10) || (easOiTrBar !== null && easOiTrBar < -0.40)) &&
        lsrTrend < 0
      );

      var oiGreenBull = Boolean(
        easOiTrBar !== null
          ? (easOiTrBar > 0.05 || (i >= n - 2 && (mtf.oiTrend4h || 0) >= 8 && easOiTrBar >= -0.1))
          : (oiDelta3Pct !== null ? oiDelta3Pct > 0.02 : (volRatio >= 1.12 && cvdBullConfirmed))
      );
      var newMoneyOiBull = Boolean(oiGreenBull && !shortCoveringOnly);

      var oiGreenBear = Boolean(
        easOiTrBar !== null
          ? (easOiTrBar < -0.20 || (easOiTrBar > 0.3 && cur.close < cur.open && cvdBearConfirmed))
          : (oiDelta3Pct !== null ? (oiDelta3Pct < -0.04 || (oiDelta3Pct > 0.04 && cvdBearConfirmed)) : (volRatio >= 1.12 && cvdBearConfirmed))
      );

      var strictLsrDrop = Boolean(lsrTrend < -0.05 || (Number.isFinite(lsrNow) && lsrNow <= 1.12));
      var lsrSafeMinutoZero = Boolean(
        newMoneyOiBull &&
        hftIgnited &&
        (isBtc || expBtc > 0) &&
        (!Number.isFinite(lsrNow) || lsrNow < 1.68) &&
        lsrTrend <= 0.35
      );
      var lsrGreenBull = Boolean(strictLsrDrop || lsrSafeMinutoZero);
      var lsrGreenBear = Boolean((Number.isFinite(lsrNow) && lsrNow >= 1.80) || lsrTrend > 0.15 || (cvdBearConfirmed && rsi >= 32));
      var longFlushOiBear = Boolean(lsrGreenBear && (oiGreenBear || cvdBearConfirmed) && cur.close < cur.open);

      var barFunding = (i >= n - 3) ? liveFunding : null;
      var fundingSafeBull = barFunding === null || barFunding < crowdedLim;
      var fundingSafeBear = barFunding === null || barFunding > -0.00075;
      var negativeFundingSqueeze = Boolean(barFunding !== null && barFunding <= -0.00008 && newMoneyOiBull);

      // Piscinas Técnicas de Liquidez (Pivôs confirmados acima e abaixo + Corredor em ATR)
      var poolsAbove = [];
      var poolsBelow = [];
      for (var kpH = 0; kpH < confirmedPivotHighs.length; kpH++) {
        var ph = confirmedPivotHighs[kpH];
        if (ph > cur.close * 1.0015) poolsAbove.push(ph);
      }
      if (max34 > cur.close * 1.0025) poolsAbove.push(max34);
      poolsAbove.sort(function (a, b) { return a - b; });

      for (var kpL = 0; kpL < confirmedPivotLows.length; kpL++) {
        var pl = confirmedPivotLows[kpL];
        if (pl < cur.close * 0.9985) poolsBelow.push(pl);
      }
      if (min34 < cur.close * 0.9975) poolsBelow.push(min34);
      poolsBelow.sort(function (a, b) { return b - a; });

      var nearestRes = poolsAbove.length ? poolsAbove[0] : (cur.close + atr * 3.5);
      var nearestSup = poolsBelow.length ? poolsBelow[0] : Math.max(1e-9, cur.close - atr * 3.5);
      var roomToResAtr = Number(Math.max(0.2, (nearestRes - cur.close) / atr).toFixed(2));
      var roomToSupAtr = Number(Math.max(0.2, (cur.close - nearestSup) / atr).toFixed(2));

      var distFromBaseAtr = Number(Math.max(0, (cur.close - Math.min(decisionBoxLow, e21)) / atr).toFixed(2));
      var distFromTopAtr = Number(Math.max(0, (Math.max(decisionBoxHigh, e21) - cur.close) / atr).toFixed(2));

      var noBullRejectWick = Boolean(upperWickPct <= 0.42 && closePos >= 0.48);
      var noBearRejectWick = Boolean(lowerWickPct <= 0.42 && closePos <= 0.52);

      var prevWasQuietBull = !prevFeature || prevFeature.exp <= 1.2 || prevFeature.inDecisionZone || prevFeature.close <= prevFeature.open;
      var prevWasQuietBear = !prevFeature || prevFeature.exp >= -1.2 || prevFeature.inDecisionZone || prevFeature.close >= prevFeature.open;
      var freshBullStart = Boolean(cur.close > cur.open && exp > 0 && (prevWasQuietBull || rangeReleaseUp || boxSweepReclaimUp) && distFromBaseAtr <= 2.5);
      var freshBearStart = Boolean(cur.close < cur.open && exp < 0 && (prevWasQuietBear || rangeReleaseDown || boxSweepRejectDown) && distFromTopAtr <= 2.5);

      // Ciclo Completo de Liquidez & Wyckoff (Spring, Reload LPS, UTAD, Reload LPSY e Vácuo)
      var wyckoffSpringBull = Boolean(
        (boxSweepReclaimUp || (i >= 6 && cur.low < low10 * 0.9996 && cur.close > low10 && lowerWickPct >= 0.26 && cur.close > cur.open)) &&
        (lsrGreenBull || cvdBullConfirmed || hftIgnited) &&
        noBullRejectWick
      );

      var wyckoffUtadBear = Boolean(
        (boxSweepRejectDown || (i >= 6 && cur.high > high10 * 1.0004 && cur.close < high10 && upperWickPct >= 0.26 && cur.close < cur.open)) &&
        (longFlushOiBear || lsrGreenBear || hftIgnited) &&
        noBearRejectWick
      );

      var sweptShortTermLowInUptrend = Boolean(
        i >= 18 &&
        htfTrendBull &&
        (cur.low <= e21 * 1.005 || cur.low < prev.low) &&
        cur.close > e21 &&
        cur.close > cur.open &&
        closePos >= 0.54 &&
        rsi >= 42 &&
        rsi <= 69
      );
      var wyckoffReaccumSweepLps = Boolean(
        sweptShortTermLowInUptrend &&
        (newMoneyOiBull || lsrGreenBull || cvdBullConfirmed) &&
        noBullRejectWick &&
        roomToResAtr >= 1.15
      );

      var sweptShortTermHighInDowntrend = Boolean(
        i >= 18 &&
        htfTrendBear &&
        (cur.high >= e21 * 0.995 || cur.high > prev.high) &&
        cur.close < e21 &&
        cur.close < cur.open &&
        closePos <= 0.46 &&
        rsi >= 31 &&
        rsi <= 58
      );
      var wyckoffRedistSweepLpsy = Boolean(
        sweptShortTermHighInDowntrend &&
        (longFlushOiBear || lsrGreenBear || cvdBearConfirmed) &&
        noBearRejectWick &&
        roomToSupAtr >= 1.15
      );

      if (wyckoffSpringBull || wyckoffReaccumSweepLps) {
        lastPostSweepLow = Math.min(cur.low, prev.low);
      }
      if (wyckoffUtadBear || wyckoffRedistSweepLpsy) {
        lastPostSweepHigh = Math.max(cur.high, prev.high);
      }

      var liquidityVacuumTop = Boolean(
        i >= 15 &&
        cur.high >= high10 * 0.999 &&
        (rsi >= 74 || (distFromBaseAtr >= 3.2 && roomToResAtr < 0.80)) &&
        (upperWickPct >= 0.36 || cur.close < cur.open) &&
        (!newMoneyOiBull || !strictLsrDrop)
      );

      var liquidityVacuumBottom = Boolean(
        i >= 15 &&
        cur.low <= low10 * 1.001 &&
        (rsi <= 26 || (distFromTopAtr >= 3.2 && roomToSupAtr < 0.80)) &&
        (lowerWickPct >= 0.36 || cur.close > cur.open) &&
        (!oiGreenBear || !lsrGreenBear)
      );

      var institutionalExhaustionTop = Boolean(liquidityVacuumTop && (hftIgnited || volRatio >= 1.6));
      var institutionalExhaustionBot = Boolean(liquidityVacuumBottom && (hftIgnited || volRatio >= 1.6));
      var hasLiquidityAbove = Boolean(!liquidityVacuumTop && (poolsAbove.length > 0 || roomToResAtr >= 1.25 || strictLsrDrop));
      var hasLiquidityBelow = Boolean(!liquidityVacuumBottom && (poolsBelow.length > 0 || roomToSupAtr >= 1.25 || lsrGreenBear));

      // Pontuação dos 4 Blocos Base (0–100) + Os 6 Pilares da Sincronia Encryptos
      var p1L = Math.min(25, (newMoneyOiBull ? 17 : (oiGreenBull ? 10 : 3)) + (oiTrend > 2.0 ? 5 : 0) + (negativeFundingSqueeze ? 3 : 0));
      var p2L = Math.min(25, (strictLsrDrop ? 18 : (lsrGreenBull ? 13 : 3)) + (lsrTrend < -2.0 ? 4 : 0) + (Number.isFinite(lsrNow) && lsrNow < 1.25 ? 3 : 0));
      var p3L = Math.min(25, (trdLvl >= 2 ? 12 : trdLvl >= 1 ? 8 : 2) + (tpsJumpRatio >= 1.6 ? 7 : tpsJumpRatio >= 1.25 ? 4 : 0) + (cvdBullConfirmed ? 6 : 0));
      var p4L = Math.min(25, (exp > 0 ? 9 : 0) + ((isBtc ? expRising : expBtc > 0) ? 10 : 0) + (heldHigherLowVsBtc || expBtcRising ? 6 : 0));
      if (rsi > 74 || !fundingSafeBull || liquidityVacuumTop) p4L = Math.max(0, p4L - 16);
      var ignitionScoreLong = Math.min(100, Math.round(p1L + p2L + p3L + p4L));

      var p1S = Math.min(25, (longFlushOiBear ? 19 : (oiGreenBear ? 13 : 3)) + (oiTrend < -1.5 ? 6 : 0));
      var p2S = Math.min(25, (Number.isFinite(lsrNow) && lsrNow >= 1.85 ? 18 : (lsrGreenBear ? 12 : 3)) + (lsrTrend > 0.5 ? 7 : 0));
      var p3S = Math.min(25, (trdLvl >= 2 ? 12 : trdLvl >= 1 ? 8 : 2) + (tpsJumpRatio >= 1.5 ? 7 : 0) + (cvdBearConfirmed ? 6 : 0));
      var p4S = Math.min(25, (exp < 0 ? 11 : 0) + ((isBtc ? expFalling : expBtc < 0) ? 10 : 0) + (expBtcFalling ? 4 : 0));
      if (rsi < 26 || !fundingSafeBear || liquidityVacuumBottom) p4S = Math.max(0, p4S - 16);
      var ignitionScoreShort = Math.min(100, Math.round(p1S + p2S + p3S + p4S));

      var pil1L = Boolean(exp > 0 && (isBtc || expBtc > 0 || heldHigherLowVsBtc));
      var pil2L = newMoneyOiBull;
      var pil3L = lsrGreenBull;
      var pil4L = Boolean(hftIgnited && (cvdBullConfirmed || takerBuyPct >= 52.2));
      var pil5L = Boolean((coiledFuel || wyckoffReaccumSweepLps) && !inDeadMidBox && (!inDecisionZone || wyckoffSpringBull));
      var pil6L = Boolean(rsi >= 40 && rsi <= 73 && (distFromBaseAtr <= 2.45 || wyckoffReaccumSweepLps) && fundingSafeBull && noBullRejectWick && !liquidityVacuumTop);
      var pillars6Long = [pil1L, pil2L, pil3L, pil4L, pil5L, pil6L];
      var pillars6CountLong = (pil1L ? 1 : 0) + (pil2L ? 1 : 0) + (pil3L ? 1 : 0) + (pil4L ? 1 : 0) + (pil5L ? 1 : 0) + (pil6L ? 1 : 0);

      var pil1S = Boolean(exp < 0 && (isBtc || expBtc < 0));
      var pil2S = longFlushOiBear;
      var pil3S = lsrGreenBear;
      var pil4S = Boolean(hftIgnited && (cvdBearConfirmed || takerBuyPct <= 47.8));
      var pil5S = Boolean((coiledFuel || wyckoffRedistSweepLpsy) && !inDeadMidBox && (!inDecisionZone || wyckoffUtadBear));
      var pil6S = Boolean(rsi >= 27 && rsi <= 60 && (distFromTopAtr <= 2.45 || wyckoffRedistSweepLpsy) && fundingSafeBear && noBearRejectWick && !liquidityVacuumBottom);
      var pillars6Short = [pil1S, pil2S, pil3S, pil4S, pil5S, pil6S];
      var pillars6CountShort = (pil1S ? 1 : 0) + (pil2S ? 1 : 0) + (pil3S ? 1 : 0) + (pil4S ? 1 : 0) + (pil5S ? 1 : 0) + (pil6S ? 1 : 0);

      features[i] = {
        symbol: symbol,
        tf: tf,
        i: i,
        time: cur.time,
        open: cur.open,
        high: cur.high,
        low: cur.low,
        close: cur.close,
        volume: cur.volume,
        trades: cur.trades,
        takerBuyVol: cur.takerBuyVol,
        atr: atr,
        rsi: rsi,
        ema9: e9,
        ema21: e21,
        ema50: e50,
        ema: emaScore,
        htfEmaSlow: htfSlow,
        htfTrendBull: htfTrendBull,
        htfTrendBear: htfTrendBear,
        bodyRatio: Number(bodyRatio.toFixed(3)),
        closePos: Number(closePos.toFixed(3)),
        upperWickPct: Number(upperWickPct.toFixed(3)),
        lowerWickPct: Number(lowerWickPct.toFixed(3)),
        noBullRejectWick: noBullRejectWick,
        noBearRejectWick: noBearRejectWick,
        trueDisplacementUp: trueDisplacementUp,
        trueDisplacementDown: trueDisplacementDown,
        freshBullStart: freshBullStart,
        freshBearStart: freshBearStart,
        low4: low4,
        high4: high4,
        low10: low10,
        high10: high10,
        newPivotLow: newPivotLow,
        newPivotHigh: newPivotHigh,
        htfNewPivotLow: htfNewPivotLow,
        htfNewPivotHigh: htfNewPivotHigh,
        htfSwingLow: lastHtfSwingLow,
        htfSwingHigh: lastHtfSwingHigh,
        poolsAbove: poolsAbove.slice(0, 5),
        poolsBelow: poolsBelow.slice(0, 5),
        hasLiquidityAbove: hasLiquidityAbove,
        hasLiquidityBelow: hasLiquidityBelow,
        roomToResAtr: roomToResAtr,
        roomToSupAtr: roomToSupAtr,
        distFromBaseAtr: distFromBaseAtr,
        distFromTopAtr: distFromTopAtr,
        rangeLvl: rangeLvl,
        preMaxRangeLvl: preMaxRangeLvl,
        macroRangeLvl: macroRangeLvl,
        coiledFuel: coiledFuel,
        coilDurationBars: coilDurationBars,
        intenseAccumulation: intenseAccumulation,
        decisionBoxHigh: decisionBoxHigh,
        decisionBoxLow: decisionBoxLow,
        decisionBoxMid: decisionBoxMid,
        decisionBoxWidthPct: Number(decisionBoxWidthPct.toFixed(3)),
        inDecisionZone: inDecisionZone,
        inDeadMidBox: inDeadMidBox,
        boxBreakoutUp: boxBreakoutUp,
        boxBreakoutDown: boxBreakoutDown,
        rangeReleaseUp: rangeReleaseUp,
        rangeReleaseDown: rangeReleaseDown,
        boxSweepReclaimUp: boxSweepReclaimUp,
        boxSweepRejectDown: boxSweepRejectDown,
        wyckoffSpringBull: wyckoffSpringBull,
        wyckoffUtadBear: wyckoffUtadBear,
        wyckoffReaccumSweepLps: wyckoffReaccumSweepLps,
        wyckoffRedistSweepLpsy: wyckoffRedistSweepLpsy,
        postSweepAnchorLow: lastPostSweepLow,
        postSweepAnchorHigh: lastPostSweepHigh,
        liquidityVacuumTop: liquidityVacuumTop,
        liquidityVacuumBottom: liquidityVacuumBottom,
        institutionalExhaustionTop: institutionalExhaustionTop,
        institutionalExhaustionBot: institutionalExhaustionBot,
        volRatio: volRatio,
        takerBuyPct: takerBuyPct,
        cvdImb4Pct: cvdImb4Pct,
        cvdBullConfirmed: cvdBullConfirmed,
        cvdBearConfirmed: cvdBearConfirmed,
        flowPersistenceBull: flowPersistenceBull,
        flowPersistenceBear: flowPersistenceBear,
        tpsNow: tpsNow,
        tpsBase: Number(tpsBase.toFixed(2)),
        tpsJumpRatio: tpsJumpRatio,
        trdLvl: trdLvl,
        hftIgnited: hftIgnited,
        oiNow: oiNow,
        oiTrend: oiTrend,
        oiGreenBull: oiGreenBull,
        oiGreenBear: oiGreenBear,
        shortCoveringOnly: shortCoveringOnly,
        newMoneyOiBull: newMoneyOiBull,
        longFlushOiBear: longFlushOiBear,
        lsrNow: lsrNow,
        lsrTrend: lsrTrend,
        strictLsrDrop: strictLsrDrop,
        lsrSafeMinutoZero: lsrSafeMinutoZero,
        lsrGreenBull: lsrGreenBull,
        lsrGreenBear: lsrGreenBear,
        fundingRate: barFunding,
        fundingSafeBull: fundingSafeBull,
        fundingSafeBear: fundingSafeBear,
        negativeFundingSqueeze: negativeFundingSqueeze,
        exp: exp,
        expRising: expRising,
        expFalling: expFalling,
        expBtc: expBtc,
        expBtcRising: expBtcRising,
        expBtcFalling: expBtcFalling,
        heldHigherLowVsBtc: heldHigherLowVsBtc,
        btcRegimeOkBull: btcRegimeOkBull,
        btcRegimeOkBear: btcRegimeOkBear,
        hasEassetsBar: Boolean(easTpsBar !== null || easExpBar !== null || (i >= n - 2 && coinEas)),
        easMtfBull: Boolean(i >= n - 3 && mtf.mtfBullAligned),
        easMtfBear: Boolean(i >= n - 3 && mtf.mtfBearAligned),
        tlFlipBull: Boolean(tlMatched && tlMatched.tlFlipBull),
        tlFlipBear: Boolean(tlMatched && tlMatched.tlFlipBear),
        tlMinutes: tlMatched ? tlMatched.minutesCount : 0,
        p1L: p1L,
        p2L: p2L,
        p3L: p3L,
        p4L: p4L,
        ignitionScoreLong: ignitionScoreLong,
        ignitionScoreShort: ignitionScoreShort,
        pillars6Long: pillars6Long,
        pillars6CountLong: pillars6CountLong,
        pillars6Short: pillars6Short,
        pillars6CountShort: pillars6CountShort
      };
    }

    features.dataFeedMeta = {
      symbol: symbol,
      tf: tf,
      coinEas: coinEas,
      btcEas: feeds.btcEas || null,
      mtf: mtf,
      hasEassets: Boolean(coinEas),
      eassetsBars: maxEasSeriesLen || (coinEas ? 1 : 0) || easBarsAligned,
      hasTimeline: tlRows.length > 0,
      timelineMinutes: tlRows.length
    };

    return features;
  };
});

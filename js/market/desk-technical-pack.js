/**
 * ENCRYPTOS DESK TECHNICAL PACK — Shared browser/Cloud calculations.
 * Keeps the Desk chart, local 12-agent audit and Telegram Cloud on one LTB/median implementation.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EncryptosDeskTechnicalPack = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function ema(values, period) {
    var out = new Array(values.length).fill(0);
    var k = 2 / (period + 1), previous = values[0] || 0;
    out[0] = previous;
    for (var i = 1; i < values.length; i++) {
      previous = values[i] * k + previous * (1 - k);
      out[i] = previous;
    }
    return out;
  }

  function median20(values) {
    var out = new Array(values.length).fill(0);
    for (var i = 0; i < values.length; i++) {
      var sample = values.slice(Math.max(0, i - 19), i + 1).sort(function (a, b) { return a - b; });
      var middle = sample.length >> 1;
      out[i] = sample.length % 2 ? sample[middle] : (sample[middle - 1] + sample[middle]) * 0.5;
    }
    return out;
  }

  function atr14(candles) {
    var out = new Array(candles.length).fill(0);
    var previous = Math.max(1e-9, candles[0].high - candles[0].low);
    out[0] = previous;
    for (var i = 1; i < candles.length; i++) {
      var bar = candles[i], previousClose = candles[i - 1].close;
      previous = (previous * 13 + Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - previousClose),
        Math.abs(bar.low - previousClose)
      )) / 14;
      out[i] = previous;
    }
    return out;
  }

  function calcTechPack(candles, tf) {
    if (!Array.isArray(candles) || candles.length < 20) return null;
    var closes = candles.map(function (c) { return c.close; });
    var ema29 = ema(closes, 29), ema46 = ema(closes, 46), ema99 = ema(closes, 99);
    var med20 = median20(closes), atr = atr14(candles);
    var ci = Math.max(2, candles.length - 2), buySum = 0, sellSum = 0;

    for (var t = Math.max(0, ci - 2); t <= ci; t++) {
      var bar = candles[t];
      var takerBuy = Math.min(bar.volume, bar.takerBuyVol || bar.volume * 0.5);
      buySum += takerBuy;
      sellSum += Math.max(0, bar.volume - takerBuy);
    }
    var takerRatio = sellSum > 0 ? Number((buySum / sellSum).toFixed(2)) : 1.25;
    var highs = [], lows = [];
    var window24 = candles.slice(Math.max(0, ci - 23), ci + 1);
    var res24 = Math.max.apply(null, window24.map(function (b) { return b.high; }));
    var sup24 = Math.min.apply(null, window24.map(function (b) { return b.low; }));

    for (var p = Math.max(1, ci - 135); p <= ci - 1; p++) {
      if (candles[p].high >= candles[p - 1].high && candles[p].high >= candles[p + 1].high &&
          !(candles[p].high === candles[p - 1].high && candles[p].high === candles[p + 1].high)) {
        highs.push({ idx: p, time: candles[p].time, price: candles[p].high });
      }
      if (candles[p].low <= candles[p - 1].low && candles[p].low <= candles[p + 1].low &&
          !(candles[p].low === candles[p - 1].low && candles[p].low === candles[p + 1].low)) {
        lows.push({ idx: p, time: candles[p].time, price: candles[p].low });
      }
    }

    function fitLine(pivots, isLtb) {
      if (pivots.length < 2) return null;
      var top = pivots.slice().sort(function (a, b) {
        return isLtb ? (b.price - a.price) : (a.price - b.price);
      }).slice(0, 14);
      var poolMap = new Map();
      top.concat(pivots.slice(-16)).forEach(function (point) { poolMap.set(point.idx, point); });
      var pool = Array.from(poolMap.values()).sort(function (a, b) { return a.idx - b.idx; });
      var bestActive = null, activeScoreBest = -1e9, bestBroken = null, bestBrokenScore = -1e9;

      for (var a = 0; a < pool.length - 1; a++) {
        for (var b = a + 1; b < pool.length; b++) {
          var p1 = pool[a], p2 = pool[b], span = p2.idx - p1.idx;
          if (span < 3 || (isLtb && p2.price >= p1.price * 0.9992) ||
              (!isLtb && p2.price <= p1.price * 1.0008)) continue;
          var slope = (p2.price - p1.price) / span;
          var rangeAtP2 = Math.max(atr[p2.idx] || 0, p2.price * 0.0025);
          if (Math.abs(slope) > rangeAtP2 * 1.45) continue;

          var invalid = false, touches = 0, broken = false, breakIdx = -1;
          var breakTime = 0, breakClose = 0, breakLinePrice = 0;
          for (var k = p1.idx; k <= ci; k++) {
            var candle = candles[k], linePrice = p1.price + slope * (k - p1.idx);
            if (linePrice <= 0) { invalid = true; break; }
            var atrAtK = Math.max(atr[k] || rangeAtP2, candle.close * 0.002);
            var breakTolerance = atrAtK * 0.16;
            var touchTolerance = Math.max(atrAtK * 0.28, linePrice * 0.0018);
            if (k <= p2.idx) {
              if ((isLtb && candle.close > linePrice + breakTolerance) ||
                  (!isLtb && candle.close < linePrice - breakTolerance)) {
                invalid = true;
                break;
              }
              if ((isLtb && Math.abs(candle.high - linePrice) <= touchTolerance) ||
                  (!isLtb && Math.abs(candle.low - linePrice) <= touchTolerance)) touches++;
            } else if (!broken) {
              if (isLtb) {
                if (Math.abs(candle.high - linePrice) <= touchTolerance && candle.close <= linePrice * 1.0004) touches++;
                if (candle.close > linePrice * 1.0003 && (candle.close > candle.open || candle.close > linePrice + breakTolerance)) {
                  broken = true; breakIdx = k; breakTime = candle.time; breakClose = candle.close; breakLinePrice = linePrice;
                }
              } else {
                if (Math.abs(candle.low - linePrice) <= touchTolerance && candle.close >= linePrice * 0.9996) touches++;
                if (candle.close < linePrice * 0.9997 && (candle.close < candle.open || candle.close < linePrice - breakTolerance)) {
                  broken = true; breakIdx = k; breakTime = candle.time; breakClose = candle.close; breakLinePrice = linePrice;
                }
              }
            }
          }
          if (invalid) continue;
          touches = Math.max(2, touches);
          var currentLinePrice = p1.price + slope * (ci - p1.idx), currentClose = candles[ci].close;
          if (currentLinePrice <= 0) continue;
          var candidate = {
            kind: isLtb ? 'LTB' : 'LTA', tf: tf,
            t1: p1.time, p1: p1.price, t2: p2.time, p2: p2.price,
            touches: touches, broken: broken, breakIdx: breakIdx, breakTime: breakTime,
            breakClose: breakClose, breakLinePrice: breakLinePrice, currentLinePrice: currentLinePrice
          };
          if (broken) {
            var barsSinceBreak = ci - breakIdx;
            if (barsSinceBreak <= 24 && (isLtb ? currentClose >= breakLinePrice * 0.994 : currentClose <= breakLinePrice * 1.006)) {
              var brokenScore = touches * 22 + Math.min(35, span * 0.9) - barsSinceBreak * 1.8;
              if (brokenScore > bestBrokenScore) { bestBrokenScore = brokenScore; bestBroken = candidate; }
            }
          } else {
            var distanceAtr = Math.abs(currentLinePrice - currentClose) / Math.max(rangeAtP2, 1e-9);
            if (distanceAtr <= 8.5) {
              var activeScore = touches * 24 + Math.min(35, span * 0.85) - distanceAtr * 4.2;
              if (activeScore > activeScoreBest) { activeScoreBest = activeScore; bestActive = candidate; }
            }
          }
        }
      }
      return (bestBroken && (ci - bestBroken.breakIdx <= 16 || !bestActive)) ? bestBroken : (bestActive || bestBroken);
    }

    return {
      tf: tf,
      ltb: fitLine(highs, true),
      lta: fitLine(lows, false),
      ema29: ema29,
      ema46: ema46,
      ema99: ema99,
      med20: med20,
      takerRatio: takerRatio,
      res24: res24,
      sup24: sup24
    };
  }

  return { VERSION: '1.0.0', calcTechPack: calcTechPack, ema: ema, median20: median20, atr14: atr14 };
});

(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosIndicators = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

function calcEmaValues(values, period) {
    if (!Array.isArray(values) || !values.length) return [];
    const k = 2 / (period + 1), out = new Array(values.length);
    let ema = values[0];
    for (let i = 0; i < values.length; i++) {
      ema = i === 0 ? values[i] : values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

function calcRsiValues(closes, period = 14) {
    const out = new Array(closes.length).fill(50);
    if (!closes || closes.length < 2) return out;
    let avgGain = 0, avgLoss = 0;
    for (let i = 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0, loss = diff < 0 ? -diff : 0;
      if (i <= period) {
        avgGain = (avgGain * (i - 1) + gain) / i;
        avgLoss = (avgLoss * (i - 1) + loss) / i;
      } else {
        avgGain = (avgGain * (period - 1) + gain) / period;
        avgLoss = (avgLoss * (period - 1) + loss) / period;
      }
      out[i] = Number((100 - 100 / (1 + (avgLoss === 0 ? 100 : avgGain / avgLoss))).toFixed(2));
    }
    return out;
  }

function calcAtrValues(candles, period = 14) {
    const out = new Array(candles.length).fill(0);
    if (!candles || !candles.length) return out;
    out[0] = Math.max(candles[0].high - candles[0].low, candles[0].close * 0.002);
    for (let i = 1; i < candles.length; i++) {
      const tr = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      );
      out[i] = i < period ? ((out[i - 1] * (i - 1) + tr) / i) : ((out[i - 1] * (period - 1) + tr) / period);
    }
    return out;
  }

  return { calcEmaValues, calcRsiValues, calcAtrValues };
});

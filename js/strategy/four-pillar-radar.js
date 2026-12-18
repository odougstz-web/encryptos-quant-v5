(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosFourPillarRadar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function cleanSeries(value) {
    if (Array.isArray(value)) {
      const out = [];
      for (const item of value) {
        const n = parseFloat(Array.isArray(item) ? item[item.length - 1] : item);
        if (Number.isFinite(n)) out.push(n);
      }
      return out;
    }
    const n = parseFloat(value);
    return Number.isFinite(n) ? [n] : [];
  }

  function lastVal(value, fallback = null) {
    const values = cleanSeries(value);
    return values.length ? values[values.length - 1] : fallback;
  }

  function scoreAssetFourPillars(symbol, raw, previousSummary, context = {}) {
    const sym = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!sym || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    const pSeries = cleanSeries(raw['price:1m'] ?? raw.price ?? raw['price:5m']);
    const price = pSeries.length
      ? pSeries[pSeries.length - 1]
      : Number(context.livePrice || 0);
    if (!Number.isFinite(price) || price <= 0) return null;

    const isBtc = sym === 'BTCUSDT';
    const chg1D = lastVal(raw['price_change:1D'] ?? raw.price_change_24h, 0);
    const tpsSeries = cleanSeries(raw['trades_second:1m'] ?? raw.trades_second);
    const tps1m = tpsSeries.length ? tpsSeries[tpsSeries.length - 1] : 0;
    const baseSlice = tpsSeries.length > 4 ? tpsSeries.slice(0, -2) : tpsSeries;
    const tpsBase = Math.max(0.4, baseSlice.length
      ? baseSlice.reduce((a, b) => a + b, 0) / baseSlice.length
      : lastVal(raw['trades_second:5m'], 1));
    const tpsRatio = Number((tps1m / tpsBase).toFixed(2));
    const maxTrdLvl = Math.max(lastVal(raw['trades_level:1m'], 0), lastVal(raw['trades_level:5m'], 0));

    const oiCurr = lastVal(raw['oi:5m'] ?? raw.oi, null);
    const oiTrend5m = lastVal(raw['oi_trend:5m'] ?? raw.oi_trend, 0);
    const oiTrend4h = lastVal(raw['oi_trend:4h'], 0);
    const lsrCurr = lastVal(raw['lsr:5m'] ?? raw.lsr, null);
    const lsrTrend5m = lastVal(raw['lsr_trend:5m'] ?? raw.lsr_trend, 0);
    const lsrTrend4h = lastVal(raw['lsr_trend:4h'], 0);

    const exp5m = lastVal(raw['exp:5m'] ?? raw['exp:1m'], 0);
    const exp15m = lastVal(raw['exp:15m'], exp5m);
    const expBtc5m = lastVal(raw['exp_btc:5m'] ?? raw['exp_btc:1m'], 0);
    const expBtc1h = lastVal(raw['exp_btc:1h'], expBtc5m);
    const rsi5m = lastVal(raw['rsi:5m'] ?? raw['rsi:1m'], 50);
    const rsi15m = lastVal(raw['rsi:15m'], rsi5m);
    const maxRange = Math.max(lastVal(raw['range_level:5m'], 0),
      lastVal(raw['range_level:15m'], 0),
      lastVal(raw['range_level:1h'], 0));

    const prevOi = Number(previousSummary?.oiCurr);
    const prevLsr = Number(previousSummary?.lsrCurr);
    const deltaOiPct = previousSummary && Number.isFinite(prevOi) && prevOi !== 0 &&
      oiCurr !== null && oiCurr !== undefined
      ? Number((((oiCurr - prevOi) / Math.abs(prevOi)) * 100).toFixed(2))
      : null;
    const deltaLsr = previousSummary && Number.isFinite(prevLsr) && prevLsr !== 0 &&
      lsrCurr !== null && lsrCurr !== undefined
      ? Number((lsrCurr - prevLsr).toFixed(3))
      : null;

    const effOiTrend = oiTrend5m + (deltaOiPct ? deltaOiPct * 1.5 : 0);
    const effLsrTrend = lsrTrend5m + (deltaLsr ? deltaLsr * 15 : 0);
    const fundingRaw = context.fundingRate ?? raw.funding_rate;
    const funding = fundingRaw === null || fundingRaw === undefined || fundingRaw === ''
      ? null : Number(fundingRaw);
    const isExhausted = rsi5m > 74 || rsi15m > 76 ||
      (funding !== null && Number.isFinite(funding) && funding >= 0.00045);

    const p1 = Math.min(25, (effOiTrend > 0.3 ? 16 : effOiTrend > 0 ? 10 : 3) +
      (effOiTrend > 2.0 ? 6 : 0) + (oiTrend4h > 2 ? 3 : 0));
    const p2 = Math.min(25, (effLsrTrend < -0.3 ? 16 : effLsrTrend < 0 ? 10 : 3) +
      (effLsrTrend < -2.5 ? 6 : 0) + (lsrCurr !== null && lsrCurr < 1.35 ? 3 : 0));
    const p3 = Math.min(25, (maxTrdLvl >= 2 ? 12 : maxTrdLvl >= 1 ? 7 : 0) +
      (tpsRatio >= 1.8 ? 10 : tpsRatio >= 1.35 ? 6 : 2) + (maxRange >= 4 ? 3 : 0));
    let p4 = (exp5m > 0 ? 10 : 0) +
      ((isBtc ? exp15m > 0 : expBtc5m > 0) ? 10 : 0) +
      ((isBtc ? exp5m > 2 : expBtc1h > 0) ? 5 : 0);
    if (isExhausted) p4 = Math.max(0, p4 - 16);
    p4 = Math.min(25, p4);
    const ignitionLong = Math.round(p1 + p2 + p3 + p4);

    let flushShort = 15;
    if (exp5m < 0 && (isBtc || expBtc5m < 0)) flushShort += 24;
    if (effOiTrend < -0.8 && (lsrCurr || 0) >= 1.85) flushShort += 25;
    if (effLsrTrend > 0.4 && exp5m < 0) flushShort += 14;
    if (tpsRatio >= 1.4 || maxTrdLvl >= 1) flushShort += 14;
    if (rsi5m < 26) flushShort -= 18;
    flushShort = Math.round(Math.max(5, Math.min(98, flushShort)));
    const dominantBias = (flushShort > ignitionLong + 10 && flushShort >= 64) ? 'SHORT' : 'LONG';

    const recent = pSeries.slice(-24);
    const localLow = recent.length >= 4 ? Math.min(...recent) : price * 0.988;
    const localHigh = recent.length >= 4 ? Math.max(...recent) : price * 1.012;
    const atrEst = Math.max(price * 0.0055, (localHigh - localLow) * 0.35);
    const side = dominantBias;
    const riskUnit = Math.max(price * 0.006, Math.min(price * 0.025,
      side === 'LONG'
        ? Math.max(price - localLow * 0.9985, atrEst)
        : Math.max(localHigh * 1.0015 - price, atrEst)));
    const stop = side === 'LONG' ? price - riskUnit : price + riskUnit;
    const liq1 = side === 'LONG' ? price + riskUnit * 1.55 : price - riskUnit * 1.55;
    const target = side === 'LONG' ? price + riskUnit * 4.6 : price - riskUnit * 4.6;
    const costUnit = price * 0.0015;
    const rrNet1 = Number(((Math.abs(liq1 - price) - costUnit) / (riskUnit + costUnit)).toFixed(2));
    const rrNetSurf = Number(((Math.abs(target - price) - costUnit) / (riskUnit + costUnit)).toFixed(2));

    let conclusion = '⏳ Monitorar Base';
    if (isExhausted) conclusion = '⚠️ Exaustão (Não Perseguir)';
    else if (side === 'LONG' && ignitionLong >= 72) conclusion = '🚀 IGNIÇÃO LONG A+';
    else if (side === 'LONG' && ignitionLong >= 62) conclusion = '🟢 Pré-Ignição Long';
    else if (side === 'SHORT' && flushShort >= 68) conclusion = '🩸 RISCO LONG FLUSH';

    return {
      symbol: sym, isBtc, price, chg1D, tps1m, tpsBase: Number(tpsBase.toFixed(1)),
      tpsRatio, maxTrdLvl, oiCurr, oiTrend5m, oiTrend4h,
      effOiTrend: Number(effOiTrend.toFixed(2)), deltaOiPct, lsrCurr, lsrTrend5m, lsrTrend4h,
      effLsrTrend: Number(effLsrTrend.toFixed(2)), deltaLsr, exp5m, exp15m, expBtc5m, expBtc1h,
      rsi5m, rsi15m, maxRange, funding, isExhausted,
      pillars: { p1, p2, p3, p4 }, ignitionLong, flushShort,
      bestScore: Math.max(ignitionLong, flushShort), dominantBias, conclusion,
      surfPlan: { side, entry: price, stop, liq1, target, rrNet1, rrNetSurf, localLow, localHigh }
    };
  }

  return { VERSION: '1.0.0', cleanSeries, lastVal, scoreAssetFourPillars };
});

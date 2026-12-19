(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosPaperRunnerShadow = api;
})(globalThis, function () {
  'use strict';
  const STEP_SEC = 900;
  const positive = value => Number.isFinite(value) && value > 0;

  // Only normalized USD-M candles and confirmed fills from the supplied snapshot.
  // Target touches, phase, and aggregate partial counts are not fill receipts.
  function assessRunnerTrail({position, candles, asOfSec} = {}) {
    const result = (status, reason, extra = {}) => ({
      mode:'SHADOW_ONLY', status, reason, candidateStop:null, effectiveFromSec:null, ...extra
    });
    const hold = (reason, extra) => result('HOLD', reason, extra);
    const missing = reason => result('INSUFFICIENT_DATA', reason);
    if (!Number.isSafeInteger(asOfSec) || asOfSec < 2 * STEP_SEC) return missing('INVALID_AS_OF');
    const p = position;
    if (!p || typeof p.symbol !== 'string' || !/^[A-Z0-9]{1,24}USDT$/.test(p.symbol) ||
        !['LONG','SHORT'].includes(p.side)) return missing('INVALID_POSITION');
    if (p.status !== 'OPEN' || p.partialStage !== 2 || p.beLocked !== true) return hold('RUNNER_NOT_ELIGIBLE');
    const sign = p.side === 'LONG' ? 1 : -1;
    if (![p.entry,p.stop,p.qtyInitial,p.qtyOpen].every(positive) || p.qtyOpen >= p.qtyInitial ||
        sign * (p.stop - p.entry) < 0) return hold('RUNNER_NOT_ELIGIBLE');
    const fills = p.partials;
    if (!Array.isArray(fills) || fills.length !== 2 ||
        fills[0]?.type !== 'LIQ1' || fills[1]?.type !== 'LIQ2' ||
        !fills.every(f => positive(f.qty) && Number.isSafeInteger(f.confirmedAtSec) &&
          f.confirmedAtSec > 0 && f.confirmedAtSec <= asOfSec) ||
        fills[1].confirmedAtSec < fills[0].confirmedAtSec ||
        Math.abs(fills[0].qty + fills[1].qty + p.qtyOpen - p.qtyInitial) > Math.max(1e-12, p.qtyInitial * 1e-8)) {
      return hold('LIQ2_RECEIPTS_NOT_VERIFIED');
    }
    const end = Math.floor(asOfSec / STEP_SEC) * STEP_SEC;
    const liq2Sec = fills[1].confirmedAtSec;
    if (end <= liq2Sec) return hold('WAIT_CLOSED_BAR_AFTER_LIQ2');
    if (!Array.isArray(candles)) return missing('MISSING_CLOSED_PAIR');
    const expected = [end - 2 * STEP_SEC, end - STEP_SEC];
    const matches = expected.map(time => candles.filter(b => b?.time === time));
    if (matches.some(rows => rows.length !== 1)) return missing('MISSING_OR_DUPLICATE_CLOSED_PAIR');
    const [a,b] = matches.map(rows => rows[0]);
    const valid = c => c.symbol === p.symbol && c.tf === '15m' && c.marketSource === 'BINANCE_USDM' &&
      c.closed === true && c.closeTimeMs === (c.time + STEP_SEC) * 1000 - 1 &&
      [c.open,c.high,c.low,c.close].every(positive) && c.low <= Math.min(c.open,c.close) &&
      c.high >= Math.max(c.open,c.close);
    if (!valid(a) || !valid(b)) return missing('INVALID_CLOSED_PAIR');
    const extra = {currentStop:p.stop, confirmedCloseSec:end, supportingOpenSec:a.time, confirmingOpenSec:b.time};
    const improvesStructure = sign > 0 ? b.low >= a.low && b.close > a.close
      : b.high <= a.high && b.close < a.close;
    if (!improvesStructure) return hold('NO_DIRECTIONAL_STRUCTURE', extra);
    const level = sign > 0 ? Math.min(a.low,b.low) : Math.max(a.high,b.high);
    if (sign * (level - p.stop) <= 0 || sign * (b.close - level) <= 0) return hold('NO_STOP_IMPROVEMENT', extra);
    return result('PROPOSED','CONFIRMED_15M_STRUCTURE',{
      ...extra, candidateStop:level, runnerQty:p.qtyOpen, liq2ConfirmedAtSec:liq2Sec,
      // A late scan never applies a hypothetical stop to a candle already in progress.
      effectiveFromSec:Math.ceil(asOfSec / STEP_SEC) * STEP_SEC
    });
  }
  return Object.freeze({assessRunnerTrail});
});

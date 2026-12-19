'use strict';

function readEntryTrends(row, asOfMs) {
  // Read before compact matrix aliases can substitute a different period.
  if (!Number.isSafeInteger(asOfMs) || asOfMs < 1e12) return null;
  const n = key => {
    const v = row?.[key];
    if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null;
    const num = Number(v);
    return Number.isFinite(num) ? num : null;
  };
  return { asOfMs, ema5: n('ema_trend:5m'), ema15: n('ema_trend:15m'), oi5: n('oi_trend:5m') };
}

function evaluateReloadPhase({
  phase, strategy, side, tf, nowMs, trends, proof, validStructure,
  effectiveTriggerApproved, reloadConfirmed, flowApproved, oiApproved, btcSupportsSide, riskApproved
} = {}) {
  const age = nowMs - trends?.asOfMs;
  const fresh = Number.isFinite(age) && age >= 0 && age <= 120000;
  const ema = fresh ? (tf === '5m' ? trends.ema5 : tf === '15m' ? trends.ema15 : null) : null;
  const oi5 = fresh ? trends.oi5 : null;
  const base = { approved: phase?.approved === true, override: false, tf, emaTrend: ema, oiTrend5m: oi5 };
  if (base.approved || strategy !== 'E2' || side !== 'LONG' || phase?.actual !== 'F2' || phase?.required !== 'F3') return base;
  if (!Number.isFinite(ema) || ema < 2 || !Number.isFinite(oi5) || oi5 <= 0) return base;
  if (!validStructure || proof?.status !== 'PASS' || proof.setup !== 'E2' || proof.side !== side ||
      proof.tf !== tf || proof.triggerKind !== 'DEFENDED_RETEST' || !Number.isSafeInteger(proof.triggerCloseSec) ||
      trends.asOfMs < proof.triggerCloseSec * 1000 || !effectiveTriggerApproved || !reloadConfirmed ||
      !flowApproved || !oiApproved || !btcSupportsSide || !riskApproved) return base;
  return { ...base, approved: true, override: true, reason: 'E2_RETESTE_FECHADO_EMA_OI_SEM_NOVA_IGNICAO' };
}

module.exports = { readEntryTrends, evaluateReloadPhase };

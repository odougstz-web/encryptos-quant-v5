'use strict';

// Final qualification for the original PAPER long route only.
// Re-evaluate on each scan. No timer, reservation or modification to an open lot.
function baseWindowReason(row, context) {
  const {strategyKey, distBaseAtr, distEma29Pct, ts} = row;
  if (!Number.isFinite(distBaseAtr) || !Number.isFinite(distEma29Pct))
    return 'PAPER_WAIT_BASE_DATA';
  if (distBaseAtr > (strategyKey === 'E3' ? 1 : 2) || distEma29Pct > 3.8)
    return 'PAPER_WAIT_PULLBACK_TO_BASE';
  if (strategyKey !== 'E3') return null;
  const last = Math.floor(ts / 60000) * 60000;
  if (!context || context.symbol !== row.symbol || context.asOfMs !== ts ||
      context.setup !== 'E3' || context.tf !== row.tf ||
      context.eventId !== row.structureAudit?.legacyReceipt?.eventId ||
      !context.eventId || context.close1mMs !== last || context.microAcceptance?.closeAt !== last)
    return 'PAPER_E3_WAIT_CURRENT_1M';
  return ['ACIMA_TETO_1M', 'ACIMA_NIVEL_RECUPERADO'].includes(context.microAcceptance.state)
    ? null : 'PAPER_E3_WAIT_CONFIRMED_1M';
}

function applyBaseWindow(result, enabled) {
  const row = result.radarEntry;
  if (!enabled || !result.signal || result.veto || row?.tier !== 'LEGACY_V14' ||
      row.side !== 'LONG' || !['E1','E2','E3'].includes(row.strategyKey)) return result;
  const reason = baseWindowReason(row, result.signal.paperEntryContext);
  const audit = row.structureAudit;
  audit.baseWindow = {version:1, reason, state:reason ? 'ARMING' : 'ACCEPTED'};
  if (!reason) return result;
  audit.entryDecision.executionVeto = reason;
  audit.firstEffectiveVeto = reason;
  row.verdict = 'VETOED';
  row.monitoringState = 'ARMING';
  row.vetoReason = 'Execução PAPER: ' + reason;
  row.plan = {...row.plan, valid:false};
  return {...result, signal:null, veto:reason};
}
module.exports = {applyBaseWindow, baseWindowReason};

/**
 * Pure audit helpers for the Paper Bot journal and excursion tracking.
 * These helpers observe market ranges; they never trigger entries or exits.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EncryptosPaperBotAudit = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function finitePositive(value) {
    var n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function updateExtrema(position, highRaw, lowRaw, candleAtRaw, source) {
    if (!position || typeof position !== 'object') return false;
    var entry = finitePositive(position.entry);
    var high = finitePositive(highRaw);
    var low = finitePositive(lowRaw);
    var candleAt = Number(candleAtRaw);
    var openedAt = Number(position.openedAt) || 0;
    var side = String(position.side || 'LONG').toUpperCase();
    if (!entry || !high || !low || high < low || !Number.isFinite(candleAt) || candleAt <= 0) return false;
    if (openedAt > 0 && candleAt < openedAt) return false;
    if (side !== 'LONG' && side !== 'SHORT') return false;

    var favorablePrice = side === 'LONG' ? high : low;
    var adversePrice = side === 'LONG' ? low : high;
    var favorablePct = Math.max(0, ((side === 'LONG' ? favorablePrice - entry : entry - favorablePrice) / entry) * 100);
    var adversePct = Math.max(0, ((side === 'LONG' ? entry - adversePrice : adversePrice - entry) / entry) * 100);
    var changed = false;

    if (favorablePct > (Number(position.maxFavorablePct) || 0)) {
      position.maxFavorablePct = Number(favorablePct.toFixed(4));
      position.maxFavorableAt = candleAt;
      position.maxFavorableSource = String(source || 'RANGE');
      changed = true;
    }
    if (adversePct > (Number(position.maxAdversePct) || 0)) {
      position.maxAdversePct = Number(adversePct.toFixed(4));
      position.maxAdverseAt = candleAt;
      position.maxAdverseSource = String(source || 'RANGE');
      changed = true;
    }
    if (candleAt > (Number(position.lastRangeCandleAt) || 0)) {
      position.lastRangeCandleAt = candleAt;
      changed = true;
    }
    if (String(position.extremaSource || '') !== String(source || 'RANGE')) {
      position.extremaSource = String(source || 'RANGE');
      changed = true;
    }
    return changed;
  }

  function calculatePartialQuantity(initialQtyRaw, openQtyRaw, percentRaw) {
    var initialQty = Number(initialQtyRaw);
    var openQty = Number(openQtyRaw);
    var percent = Number(percentRaw);
    if (!Number.isFinite(initialQty) || initialQty <= 0 ||
        !Number.isFinite(openQty) || openQty <= 0 ||
        !Number.isFinite(percent) || percent <= 0) return 0;
    var boundedPct = Math.max(0, Math.min(75, percent));
    if (boundedPct <= 0) return 0;
    return Math.min(openQty, initialQty * boundedPct / 100);
  }

  function auditClosedTrade(record, toleranceUsd) {
    var trade = record && typeof record === 'object' ? record : {};
    var net = Number(trade.netUsd);
    var gross = Number(trade.grossUsd);
    var fees = Number(trade.feesUsd);
    var tolerance = Number.isFinite(Number(toleranceUsd)) ? Math.max(0, Number(toleranceUsd)) : 0.03;
    var hasValue = function (value) { return value !== null && value !== undefined && value !== ''; };
    var complete = hasValue(trade.netUsd) && hasValue(trade.grossUsd) && hasValue(trade.feesUsd) &&
      Number.isFinite(net) && Number.isFinite(gross) && Number.isFinite(fees);
    if (!complete) {
      return {
        status: 'INCOMPLETE',
        differenceUsd: null,
        toleranceUsd: tolerance,
        formula: 'grossUsd - feesUsd = netUsd',
        reason: 'Gross, fees ou net ausente/inválido; não reconciliar registro legado.'
      };
    }
    var difference = Number((net - (gross - fees)).toFixed(4));
    return {
      status: Math.abs(difference) <= tolerance ? 'OK' : 'REVIEW',
      differenceUsd: difference,
      toleranceUsd: tolerance,
      formula: 'grossUsd - feesUsd = netUsd',
      reason: Math.abs(difference) <= tolerance
        ? 'Contabilidade reconciliada dentro da tolerância.'
        : 'Net não corresponde a gross menos fees; revisar parciais e preenchimentos.'
    };
  }

  return {
    updateExtrema: updateExtrema,
    calculatePartialQuantity: calculatePartialQuantity,
    auditClosedTrade: auditClosedTrade
  };
});

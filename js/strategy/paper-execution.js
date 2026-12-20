(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EncryptosPaperExecution = api;
})(globalThis, function () {
  'use strict';
  const cost = 0.0015;

  function leg(side, entry, price, qty) {
    const grossUsd = (side === 'SHORT' ? -1 : 1) * (price - entry) * qty;
    const feesUsd = (entry + price) * 0.5 * qty * cost;
    return { grossUsd, feesUsd, netUsd: grossUsd - feesUsd };
  }

  function size(entry, stop, equity, riskPct, leverage) {
    if (![entry, stop, equity, riskPct, leverage].every(x => Number.isFinite(x) && x > 0) || entry === stop) return null;
    const unitRisk = Math.abs(entry - stop) + Math.max(entry, (entry + stop) / 2) * cost;
    const riskUsd = equity * Math.min(3, riskPct) / 100;
    const rawQty = riskUsd / unitRisk;
    const qty = Math.min(rawQty, equity * Math.min(leverage, 4) / entry);
    const notional = qty * entry;
    return { qty, notional, marginUsd: notional / leverage, leverage, riskUsd: qty * unitRisk };
  }

  function partialPercent(value) {
    return value == null || !Number.isFinite(Number(value)) ? 25 : Math.max(0, Math.min(100, Number(value)));
  }

  function structuralSurfEnabled(p) {
    return p?.paperStructuralSurfVersion===1&&p.source==='PAPER_CLOUD'&&p.side==='LONG'&&
      p.surfPresetVersion===2&&p.legacyPaperReceipt?.kind==='PAPER_LEGACY_V14_INTRABAR'&&
      p.legacyPaperReceipt.symbol===p.symbol;
  }

  // One step per observed price. Quantities are fractions of the original position.
  function step(pos, price, coin, cfg) {
    const { entry, side, leverage } = pos;
    const dir = side === 'SHORT' ? -1 : 1;
    const move = dir * (price - entry) / entry * 100;
    const reached = level => level > 0 && dir * (price - level) >= 0;
    const structural = structuralSurfEnabled(pos);
    const result = {
      stop: pos.stop, beLocked: !!pos.beLocked, vacuumWarned: !!pos.vacuumWarned,
      stage: pos.stage || 0, remaining: pos.remaining, events: [], close: null, move
    };
    if (dir * (price - pos.stop) <= 0) {
      result.close = structural && pos.stage >= 2 ? 'STOP ESTRUTURAL SURF' : (pos.beLocked ? 'STOP 0x0 / ESCADA' : 'STOP LOSS');
      return result;
    }
    function lock(level) {
      if (dir * (level - result.stop) > 0) result.stop = level;
      result.beLocked = true;
    }
    // Solve net = 0 using the same average entry/exit fee as the ledger.
    const be = entry * (1 + dir * cost / 2) / (1 - dir * cost / 2);
    if (!pos.beLocked && pos.beTriggerRoePct > 0 && move * leverage >= pos.beTriggerRoePct && reached(be)) {
      lock(be);
      result.events.push({ type: 'BE' });
    }
    for (const stage of [1, 2]) {
      const level = stage === 1 ? pos.liq1 : pos.liq2;
      if (result.stage >= stage || !reached(level) || !reached(be) || result.remaining <= 0) continue;
      const fraction = Math.min(result.remaining, partialPercent(pos.partialTakePct ?? cfg.partialTakePct) / 100);
      result.stage = stage;
      lock(stage === 1 ? be : pos.liq1);
      if (fraction > 0) {
        result.remaining -= fraction;
        result.events.push({ type: 'LIQ' + stage, fraction });
      }
    }
    if(structural && reached(pos.target) && !pos.targetTouched) result.events.push({type:'SURF_REF'});
    if (result.remaining <= 0 || (!structural && reached(pos.target))) {
      result.close = result.remaining <= 0 ? 'REALIZAÇÃO TOTAL' : 'ALVO SURF MÁXIMO';
      return result;
    }
    if (coin && !result.vacuumWarned && move >= 1.2) {
      const rsi = Number(coin['rsi:5m'] ?? coin.rsi);
      const oi = Number(coin['oi_trend:5m'] ?? coin.oi_trend);
      const lsr = Number(coin['lsr_trend:5m'] ?? coin.lsr_trend);
      if (oi <= 0 && dir * lsr > 0 && (dir > 0 ? rsi >= 74 : rsi <= 26)) {
        result.vacuumWarned = true;
        if (cfg.autoTightenVacuum !== false && !(structural&&result.stage>=2)) lock(entry + (price - entry) * 0.68);
        result.events.push({ type: 'VÁCUO' });
      }
    }
    return result;
  }
  return { leg, size, step, partialPercent, structuralSurfEnabled };
});

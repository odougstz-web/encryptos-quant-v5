(function (root, factory) {
  'use strict';
  const execution = root && root.EncryptosPaperExecution
    ? root.EncryptosPaperExecution
    : (typeof require === 'function' ? require('./paper-execution.js') : null);
  const api = factory(execution);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosUnifiedPaperEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PaperExecution) {
  'use strict';

  if (!PaperExecution || typeof PaperExecution.step !== 'function' ||
      typeof PaperExecution.leg !== 'function') {
    throw new Error('EncryptosPaperExecution precisa ser carregado antes do motor Paper unificado.');
  }

  function finite(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, finite(value, 0)));
  }

  function normalizePosition(position) {
    const p = position && typeof position === 'object' ? position : {};
    const sizing = p.sizingSnapshot && typeof p.sizingSnapshot === 'object' ? p.sizingSnapshot : {};
    const qtyInitial = Math.max(0, finite(
      p.qtyInitial ?? p.initialQty ?? p.quantity ?? sizing.plannedQty ?? p.qty, 0
    ));
    const explicitRemaining = p.remWeight ?? p.remainingFraction;
    const rawQtyOpen = p.qtyOpen ?? p.remainingQty ?? p.remQty;
    const inferredRemaining = qtyInitial > 0 && rawQtyOpen !== null && rawQtyOpen !== undefined
      ? finite(rawQtyOpen, qtyInitial) / qtyInitial
      : 1;
    const remWeight = clamp01(explicitRemaining === null || explicitRemaining === undefined
      ? inferredRemaining
      : explicitRemaining);
    const qtyOpen = qtyInitial > 0
      ? Math.max(0, Math.min(qtyInitial, finite(rawQtyOpen, qtyInitial * remWeight)))
      : 0;
    const marginUsd = Math.max(0, finite(
      sizing.plannedMarginUsd ?? p.marginUsd ?? p.margin, 0
    ));
    const notionalUsd = Math.max(0, finite(
      sizing.plannedNotionalUsd ?? p.notionalInitial ?? p.notional, 0
    ));
    const partials = Array.isArray(p.partials) ? p.partials.slice() : [];
    const partialNetUsd = partials.reduce((sum, part) => sum + finite(part && (part.netUsd ?? part.realizedUsd), 0), 0);
    const partialGrossUsd = partials.reduce((sum, part) => sum + finite(part && part.grossUsd, 0), 0);
    const partialFeesUsd = partials.reduce((sum, part) => sum + finite(part && part.feesUsd, 0), 0);
    const explicitRealizedUsd = p.realizedUsd ?? p.realizedPnlUsd;
    const realizedUsd = explicitRealizedUsd !== null && explicitRealizedUsd !== undefined
      ? finite(explicitRealizedUsd, 0)
      : (partials.length ? partialNetUsd : finite(p.realizedRoePct, 0) * marginUsd / 100);
    const explicitGrossUsd = p.realizedGrossUsd;
    const explicitFeesUsd = p.feesUsd;
    const partialStage = Math.max(0, Math.min(2, Math.floor(finite(
      p.partialStage ?? p.stage ?? (p.hitLiq2 ? 2 : (p.hitLiq1 ? 1 : 0)), 0
    ))));

    return Object.assign({}, p, {
      qtyInitial,
      qtyOpen,
      remWeight,
      remainingQty: qtyOpen,
      remainingFraction: remWeight,
      partialStage,
      partials,
      realizedUsd,
      realizedGrossUsd: explicitGrossUsd !== null && explicitGrossUsd !== undefined ? finite(explicitGrossUsd, 0) : partialGrossUsd,
      feesUsd: explicitFeesUsd !== null && explicitFeesUsd !== undefined ? finite(explicitFeesUsd, 0) : partialFeesUsd,
      realizedRoePct: finite(p.realizedRoePct, marginUsd > 0 ? realizedUsd / marginUsd * 100 : 0),
      marginUsd,
      sizingSnapshot: Object.assign({}, sizing, {
        plannedQty: finite(sizing.plannedQty, qtyInitial),
        plannedMarginUsd: finite(sizing.plannedMarginUsd, marginUsd),
        plannedNotionalUsd: finite(sizing.plannedNotionalUsd, notionalUsd)
      }),
      vacuumWarned: Boolean(p.vacuumWarned || p.vacWarned)
    });
  }

  function transition(position, price, coin, cfg) {
    const current = normalizePosition(position);
    const entry = finite(current.entry ?? current.entryPrice, 0);
    const px = finite(price, 0);
    const side = String(current.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    if (!(entry > 0) || !(px > 0) || !Number.isFinite(px)) {
      return { ok: false, reason: 'Preço/entrada inválidos para a transição Paper.', position: current, events: [], close: null, changed: false };
    }

    const next = PaperExecution.step(Object.assign({}, current, {
      side,
      stage: current.partialStage,
      remaining: current.remWeight,
      vacuumWarned: current.vacuumWarned
    }), px, coin || null, cfg || {});

    const updated = Object.assign({}, current, {
      lastPrice: px,
      stop: next.stop,
      beLocked: Boolean(next.beLocked),
      vacuumWarned: Boolean(next.vacuumWarned),
      vacWarned: Boolean(next.vacuumWarned),
      partialStage: next.stage,
      surfStage: next.stage ? next.stage + 1 : Number(Boolean(next.beLocked)),
      remWeight: clamp01(next.remaining),
      remainingFraction: clamp01(next.remaining),
      maxFavorablePct: Math.max(finite(current.maxFavorablePct, 0), Math.max(0, next.move)),
      maxAdversePct: Math.max(finite(current.maxAdversePct, 0), Math.max(0, -next.move)),
      mfePct: Math.max(finite(current.mfePct, 0), Math.max(0, next.move)),
      maePct: Math.max(finite(current.maePct, 0), Math.max(0, -next.move)),
      hitLiq1: next.stage >= 1,
      hitLiq2: next.stage >= 2,
      partialTaken: Boolean(current.partialTaken || next.stage > 0),
      targetTouched: Boolean(current.targetTouched || next.close === 'ALVO SURF MÁXIMO' || next.events.some(e=>e.type==='SURF_REF'))
    });

    const enrichedEvents = [];
    let realizedDeltaUsd = 0;
    for (const event of next.events) {
      let enriched = Object.assign({}, event);
      if (event.fraction > 0 && current.qtyInitial > 0) {
        const qty = Math.min(current.qtyInitial * event.fraction, updated.qtyOpen);
        const leg = PaperExecution.leg(side, entry, px, qty);
        enriched = Object.assign(enriched, leg, {
          qty,
          fillPrice: px,
          at: Date.now()
        });
        updated.qtyOpen = Math.max(0, updated.qtyOpen - qty);
        updated.remainingQty = updated.qtyOpen;
        updated.realizedUsd = Number((updated.realizedUsd + leg.netUsd).toFixed(8));
        updated.realizedGrossUsd = Number((updated.realizedGrossUsd + leg.grossUsd).toFixed(8));
        updated.feesUsd = Number((updated.feesUsd + leg.feesUsd).toFixed(8));
        // Preserve each executed leg in the position snapshot so close history,
        // recovery after restart and account reconciliation retain exact quantities.
        updated.partials.push(enriched);
        realizedDeltaUsd += leg.netUsd;
        if (updated.marginUsd > 0) {
          updated.realizedRoePct = Number((updated.realizedRoePct + (leg.netUsd / updated.marginUsd * 100)).toFixed(8));
        }
      }
      enrichedEvents.push(enriched);
    }

    if (current.qtyInitial > 0) {
      updated.qtyOpen = Math.max(0, Math.min(current.qtyInitial, current.qtyInitial * updated.remWeight));
      updated.remainingQty = updated.qtyOpen;
    }
    // Version 2: allow the remaining lot to breathe after a verified partial
    // while preserving modeled break-even on the complete Paper position.
    // Only rebase the exact mechanical BE at the first fill; never loosen
    // an independently tightened or confirmed structural stop.
    if (PaperExecution.structuralSurfEnabled(current) && current.paperStructuralSurfVersion===2 &&
        updated.partialStage===1 && current.partialStage===0 && updated.qtyOpen>0 &&
        enrichedEvents.some(e=>e.type==='LIQ1' && e.qty>0 && e.netUsd>0) &&
        updated.partials.length===1 && Math.abs(updated.partials[0].qty+updated.qtyOpen-updated.qtyInitial)<Math.max(1e-10,updated.qtyInitial*1e-8) &&
        Math.abs(updated.realizedUsd-updated.partials[0].netUsd)<=1e-7 && !current.structuralSurf) {
      const be=entry*(1+0.0015/2)/(1-0.0015/2);
      const floor=PaperExecution.netProtectedStop(entry,current.initialStop,updated.qtyOpen,updated.realizedUsd);
      if (floor!==null && floor<px && updated.stop<=be+entry*1e-10 && current.stop<=be+entry*1e-10) {
        // A new v3 Surf plan distinguishes the standalone mechanical price
        // BE from real structural protection. A positive, ledger-accounted
        // first partial can fund the remaining lot's net-zero floor; never
        // lower a tightened, vacuum/reset, pivot, or unknown stop.
        const mechanicalOnly=current.paperSurfTrailVersion===3&&current.beLocked===true&&
          Math.abs(current.stop-be)<=entry*1e-10&&!current.resetTightened&&!current.vacuumWarned&&!current.vacWarned&&
          !current.paperNetProtection;
        updated.stop=mechanicalOnly?floor:Math.max(current.stop,floor);
        updated.paperNetProtection={version:1,price:updated.stop,realizedUsd:updated.realizedUsd,remainingQty:updated.qtyOpen,
          source:'LIQ1_LEDGER_NET',...(mechanicalOnly?{rebasedMechanicalBe:true}:{})};
      }
    }
    // A catch-up quote may execute LIQ1 and LIQ2 in one transition. A
    // recovered snapshot may also already contain both real ledger legs.
    // Reconstruct only from reconciled positive fills; never move an existing
    // stop down, fabricate a receipt, replay the money, or resurrect a trade.
    // A sequential LIQ2 used to leave the receipt describing only LIQ1.
    // Refresh that exact prefix only. A divergent or unknown receipt is
    // never a license to lower the binding stop or to credit a second time.
    const priorNet=updated.paperNetProtection, firstPaid=updated.partials[0];
    const paidPrefix=updated.partialStage===2 && priorNet?.version===1 &&
      priorNet.source==='LIQ1_LEDGER_NET' && priorNet.price>0 && priorNet.price<=updated.stop &&
      updated.realizedUsd>priorNet.realizedUsd && priorNet.realizedUsd>0 &&
      Math.abs(priorNet.realizedUsd-firstPaid?.netUsd)<=1e-7 &&
      Math.abs(priorNet.remainingQty+firstPaid?.qty-updated.qtyInitial)<=Math.max(1e-10,updated.qtyInitial*1e-8) &&
      Math.abs(current.qtyOpen-current.remWeight*current.qtyInitial)<=Math.max(1e-10,current.qtyInitial*1e-8);
    let recoveredProtection = false;
    if (!next.close && PaperExecution.structuralSurfEnabled(current) &&
        current.paperStructuralSurfVersion===2 && (!priorNet || paidPrefix) &&
        [1,2].includes(updated.partialStage) && updated.beLocked===true &&
        updated.qtyOpen>0 && updated.partials.length===updated.partialStage &&
        updated.partials.every((f,i)=>f.type==='LIQ'+(i+1) &&
          Number.isFinite(f.qty)&&f.qty>0&&Number.isFinite(f.netUsd)&&f.netUsd>0&&
          Number.isFinite(f.grossUsd)&&Number.isFinite(f.feesUsd)&&f.feesUsd>=0&&
          Math.abs(f.grossUsd-f.feesUsd-f.netUsd)<=1e-7&&
          Number.isSafeInteger(f.at)&&f.at>=(current.openedSec||0)*1000&&f.at<=Date.now()&&
          (!i||f.at>=updated.partials[i-1].at)) &&
        Math.abs(updated.partials.reduce((n,f)=>n+f.qty,0)+updated.qtyOpen-updated.qtyInitial)<=Math.max(1e-10,updated.qtyInitial*1e-8) &&
        Math.abs(updated.partials.reduce((n,f)=>n+f.netUsd,0)-updated.realizedUsd)<=1e-7) {
      const floor=PaperExecution.netProtectedStop(entry,current.initialStop,updated.qtyOpen,updated.realizedUsd);
      if(floor!==null&&updated.stop>=floor&&updated.stop<px&&
          Number.isFinite(current.stop)&&updated.stop>=current.stop) {
        updated.paperNetProtection=paidPrefix?
          {...priorNet,realizedUsd:updated.realizedUsd,remainingQty:updated.qtyOpen,paidStage:2}:
          {version:1,price:updated.stop,realizedUsd:updated.realizedUsd,
           remainingQty:updated.qtyOpen,source:'LIQ1_LEDGER_NET',recoveredFromPaidLegs:true};
        recoveredProtection=true;
      }
    }
    const remainingQty = updated.qtyOpen;
    if (updated.marginUsd > 0 && current.qtyInitial > 0) {
      const unrealized = PaperExecution.leg(side, entry, px, remainingQty).netUsd;
      updated.lastRoePct = Number(((updated.realizedUsd + unrealized) / updated.marginUsd * 100).toFixed(8));
      updated.netUsd = Number((updated.realizedUsd + unrealized).toFixed(8));
    }

    const changed = recoveredProtection || enrichedEvents.length > 0 ||
      Number(updated.stop) !== Number(current.stop) ||
      Number(next.stage) !== Number(current.partialStage) ||
      Boolean(next.beLocked) !== Boolean(current.beLocked) ||
      Boolean(next.vacuumWarned) !== Boolean(current.vacuumWarned) ||
      Boolean(next.close);

    return {
      ok: true,
      position: updated,
      events: enrichedEvents,
      close: next.close || null,
      move: next.move,
      realizedDeltaUsd: Number(realizedDeltaUsd.toFixed(8)),
      changed
    };
  }

  async function reserveOpen(ledger, request) {
    if (!ledger || typeof ledger.reserveOpen !== 'function') {
      return { ok: false, reason: 'Ledger Paper indisponível; abertura bloqueada.' };
    }
    let result;
    try {
      result = await ledger.reserveOpen(request || {});
    } catch (error) {
      return { ok: false, reason: error && error.message ? error.message : String(error) };
    }
    if (!result || !result.ok) {
      return { ok: false, reason: result && result.reason ? result.reason : 'Reserva Paper recusada.', raw: result || null };
    }
    const status = String(result.status || result.reservation && result.reservation.status || '').toUpperCase();
    if (status === 'CLOSED') {
      return { ok: false, closed: true, reason: 'Este sinal já foi encerrado no ledger; duplicata bloqueada.', raw: result };
    }
    if (status === 'OPEN' || status === 'CLOSING') {
      const position = result.position || null;
      return { ok: true, idempotent: true, recovered: true, status, position, reservation: result.reservation || null, raw: result };
    }
    const reservation = result.reservation || null;
    if (!reservation || !reservation.reservationId || !reservation.positionId) {
      return { ok: false, reason: 'Resposta de reserva Paper incompleta.', raw: result };
    }
    return { ok: true, idempotent: Boolean(result.idempotent), recovered: false, reservation, raw: result };
  }

  async function commitOpen(ledger, reservation, position) {
    if (!ledger || typeof ledger.commitOpen !== 'function' || !reservation || !reservation.reservationId || !position) {
      return { ok: false, reason: 'Reserva/posição ausente para confirmar abertura Paper.' };
    }
    let result;
    try {
      result = await ledger.commitOpen(reservation.reservationId, position);
    } catch (error) {
      result = { ok: false, reason: error && error.message ? error.message : String(error) };
    }
    if (!result || !result.ok) {
      const reason = result && result.reason ? result.reason : 'Commit Paper recusado.';
      if (typeof ledger.releaseReservation === 'function') {
        try { await ledger.releaseReservation(reservation.reservationId, reason); } catch (_) {}
      }
      return { ok: false, reason, raw: result || null };
    }
    return {
      ok: true,
      idempotent: Boolean(result.idempotent),
      position: result.position || position,
      raw: result
    };
  }

  return {
    VERSION: '1.0.0',
    normalizePosition,
    transition,
    reserveOpen,
    commitOpen
  };
});

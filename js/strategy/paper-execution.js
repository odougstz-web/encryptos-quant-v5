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

  // Round DOWN to the exchange lot; never enlarge a position to reach a minimum.
  function roundQtyDown(qty, step) {
    if (!(Number.isFinite(qty) && Number.isFinite(step) && qty >= 0 && step > 0)) return 0;
    return Number((Math.floor(qty / step + 1e-10) * step).toPrecision(14));
  }

  function sizeWithMarketRules(entry, stop, equity, riskPct, leverage, rules, marginPolicy=null) {
    const raw = size(entry, stop, equity, riskPct, leverage);
    if (!raw) return {ok:false,reason:'PAPER_BANCA_OU_RISCO_INVALIDO'};
    const {minQty, maxQty, stepSize, minNotional} = rules || {};
    if (![minQty,maxQty,stepSize,minNotional].every(x=>Number.isFinite(x)&&x>0))
      return {ok:false,reason:'PAPER_REGRA_LOTE_USDM_INDISPONIVEL'};
    const marginPct=marginPolicy?.marginPct, lossRoePct=marginPolicy?.lossRoePct;
    const unitRisk=Math.abs(entry-stop)+Math.max(entry,(entry+stop)/2)*cost;
    if(marginPolicy&&(!(marginPct>0&&marginPct<=100&&lossRoePct>0&&lossRoePct<=50)||unitRisk/entry*leverage*100>lossRoePct+1e-9))
      return {ok:false,reason:'PAPER_ORCAMENTO_ROE_INVIAVEL'};
    const marginLimit=marginPolicy?equity*marginPct/100:Infinity;
    const qty=roundQtyDown(Math.min(raw.qty,maxQty,marginLimit*leverage/entry),stepSize), notional=qty*entry;
    if(qty<minQty||notional<minNotional)
      return {ok:false,reason:'PAPER_LOTE_ABAIXO_MINIMO_USDM',notional,minNotional,qty,minQty};
    const riskUsd=qty*(Math.abs(entry-stop)+Math.max(entry,(entry+stop)/2)*cost);
    return {ok:true,size:{qty,notional,marginUsd:notional/leverage,riskUsd},rules};
  }

  function partialPercent(value) {
    return value == null || !Number.isFinite(Number(value)) ? 25 : Math.max(0, Math.min(100, Number(value)));
  }

  function structuralSurfEnabled(p) {
    return [1,2].includes(p?.paperStructuralSurfVersion)&&p.source==='PAPER_CLOUD'&&p.side==='LONG'&&
      p.surfPresetVersion===2&&p.legacyPaperReceipt?.kind==='PAPER_LEGACY_V14_INTRABAR'&&
      p.legacyPaperReceipt.symbol===p.symbol;
  }

  // Net break-even for the whole trade, including already filled partials
  // and the same round-trip cost used by the ledger.
  function netProtectedStop(entry, initialStop, qty, net) {
    if (![entry,initialStop,qty,net].every(Number.isFinite) || entry<=0 || initialStop<=0 ||
        initialStop>=entry || qty<=0 || net<=0) return null;
    const floor=(entry*(1+cost/2)-net/qty)/(1-cost/2);
    return Math.max(initialStop,Math.ceil(floor*1e12)/1e12);
  }

  // A configured partial need not be an integer exchange lot. Use the
  // adjacent legal lot only when rounding down would put the whole-trade
  // net-zero stop above a verified, already defended micro support. The
  // extra reduction is at most one lot and five percentage points.
  function fundedFirstLot(pos,price,cfg,raw,down,rules){
    const d=cfg?.paperFundedLotSupport, support=d?.support;
    if(!structuralSurfEnabled(pos)||pos.paperFundedLotVersion!==1||pos.paperFundedLotPaper!==true||
       pos.stage!==0||pos.remaining!==1||price<pos.liq1||price>=pos.liq2||
       pos.structuralSurf||pos.vacuumWarned||pos.vacWarned||pos.resetTightened||
       d?.version!==1||d.symbol!==pos.symbol||d.price!==price||d.source!=='BINANCE_USDM_CLOSED_1M'||
       !Number.isSafeInteger(d.asOfMs)||!Number.isSafeInteger(support?.confirmedAt)||
       support.confirmedAt<(pos.openedSec||0)*1000||support.confirmedAt>d.asOfMs||
       !Number.isFinite(pos.entry)||!Number.isFinite(pos.initialStop)||!Number.isFinite(support.value)||
       !(support.value>pos.initialStop&&support.value<pos.entry)||
       !(down>=rules.minQty&&down<raw-1e-10))return null;
    const up=Number((down+rules.stepSize).toPrecision(14)), target=raw/pos.qtyInitial;
    if(!(up>raw&&up<=rules.maxQty&&up/pos.qtyInitial<=target+.05&&
       roundQtyDown(pos.qtyInitial-up,rules.stepSize)>=rules.minQty))return null;
    const gain=leg('LONG',pos.entry,price,1).netUsd,level=support.value*.9995;
    if(!(gain>0))return null;
    const before=netProtectedStop(pos.entry,pos.initialStop,pos.qtyInitial-down,gain*down);
    const after=netProtectedStop(pos.entry,pos.initialStop,pos.qtyInitial-up,gain*up);
    const be=pos.entry*(1+cost/2)/(1-cost/2);
    const mechanical=pos.paperSurfTrailVersion===3&&pos.beLocked===true&&
      Math.abs(pos.stop-be)<=pos.entry*1e-10&&!pos.paperNetProtection;
    // If a different binding stop would still prevent the planned breath,
    // the extra lot cannot solve the problem. Preserve ordinary sizing.
    if(!(before>support.value&&after!==null&&after<=level&&
         (pos.stop<=level||mechanical)))return null;
    return {version:1,source:d.source,asOfMs:d.asOfMs,support:support.value,supportConfirmedAt:support.confirmedAt,
      qty:up,roundedDownQty:down,configuredQty:raw,netFloorDown:before,netFloorUp:after};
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
    // New PAPER positions may use the exact contemporaneous structural
    // decision supplied by the Cloud. Existing plans and browser/legacy
    // positions keep the original behavior; no stop is ever moved down.
    const decision=cfg?.paperAdaptiveBeDecision;
    const adaptive=structural&&pos.paperAdaptiveBeVersion===1&&pos.paperAdaptiveBePaper===true&&
      side==='LONG'&&result.stage===0&&!result.beLocked&&decision?.version===1&&decision.entry===entry&&decision.price===price&&
      Number.isSafeInteger(decision.at)&&['DEFER','PROTECT'].includes(decision.mode);
    const previouslyArmed=adaptive&&Number.isSafeInteger(decision.armedAt)&&decision.armedAt<=decision.at;
    if (!pos.beLocked && pos.beTriggerRoePct > 0 && (reached(entry * (1 + dir * (pos.beTriggerRoePct / leverage) / 100))||previouslyArmed) && reached(be)) {
      if(adaptive&&decision.mode==='DEFER'&&Number.isFinite(decision.stop)&&decision.stop>=result.stop&&decision.stop>=pos.initialStop&&decision.stop<be&&decision.stop<price){
        if(decision.stop>result.stop){result.stop=decision.stop;result.events.push({type:'BE_ADAPTIVE_DEFENDED'});}
      }else {
        lock(be);
        result.events.push({ type: 'BE' });
      }
    }
    for (const stage of [1, 2]) {
      const level = stage === 1 ? pos.liq1 : pos.liq2;
      if (result.stage >= stage || !reached(level) || !reached(be) || result.remaining <= 0) continue;
      let fraction = Math.min(result.remaining, partialPercent(pos.partialTakePct ?? cfg.partialTakePct) / 100);
      // Reduce-only partials still need legal exchange lot quantities. No fictitious fill.
      const rules=pos.sizingSnapshot?.orderRules;
      let financedLot=null;
      if(rules && fraction>0){
        const raw=pos.qtyInitial*fraction,down=roundQtyDown(raw,rules.stepSize);
        if(stage===1)financedLot=fundedFirstLot(pos,price,cfg,raw,down,rules);
        const qty=financedLot?.qty??down;
        const rem=roundQtyDown(pos.qtyInitial*result.remaining-qty,rules.stepSize);
        if(qty<rules.minQty || (rem>0&&rem<rules.minQty))continue;
        fraction=qty/pos.qtyInitial;
      }
      result.stage = stage;
      if (pos.paperStructuralSurfVersion===2 && structural && fraction>0) {
        // After a real partial, the unified engine calculates the net floor
        // from actual filled quantity and fees. Do not force Liq1 as a stop.
        if(stage===1) lock(be);
      } else lock(stage === 1 ? be : pos.liq1);
      if (fraction > 0) {
        result.remaining -= fraction;
        result.events.push({ type: 'LIQ' + stage, fraction,...(financedLot?{fundedLot:financedLot}:{}) });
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
        if (cfg.autoTightenVacuum !== false && !(structural&&result.stage>=(pos.paperStructuralSurfVersion===2?1:2))) lock(entry + (price - entry) * 0.68);
        result.events.push({ type: 'VÁCUO' });
      }
    }
    return result;
  }
  return { leg, size, sizeWithMarketRules, roundQtyDown, step, partialPercent, structuralSurfEnabled, netProtectedStop };
});

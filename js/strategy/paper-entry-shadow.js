/* Isolated Paper counterfactual. Never route this result to an executor. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (root) root.EncryptosPaperEntryShadow = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const VERSION = 'entry-shadow-1';
  const STEP = Object.freeze({'5m':300,'15m':900});
  const W = Object.freeze({box:8, context:24, pivotArm:2, macroBars:36, maxRetestBars:8});
  const SOURCE = 'BINANCE_USDM';
  const finitePrice = n => Number.isFinite(n) && n > 0;

  // Normalize server metadata at ingestion, not here. Times are integer UTC seconds;
  // closeSec denotes the exclusive interval boundary (not Binance's final millisecond).
  function closedWindow(snapshot, identity, asOfSec, count) {
    const {symbol, tf} = identity, step = STEP[tf];
    if (!snapshot || snapshot.source !== SOURCE || snapshot.symbol !== symbol || snapshot.tf !== tf ||
        !Array.isArray(snapshot.candles) || !Number.isSafeInteger(snapshot.observedAtSec) ||
        snapshot.observedAtSec > asOfSec || snapshot.observedAtSec <= 0 ||
        !Number.isSafeInteger(snapshot.completeThroughSec) ||
        snapshot.completeThroughSec > snapshot.observedAtSec) {
      return {reason:'USD_M_SNAPSHOT_IDENTITY_OR_TIME_MISSING'};
    }
    const end = Math.floor(asOfSec / step) * step;
    if (snapshot.completeThroughSec !== end) return {reason:'CURRENT_CLOSED_WINDOW_UNAVAILABLE'};
    const start = end - count * step;
    const rows = snapshot.candles.filter(b => Number.isSafeInteger(b?.time) && b.time >= start && b.time < end);
    if (rows.length !== count) return {reason:'CLOSED_WINDOW_GAP_OR_DUPLICATE'};
    for (let i=0; i<rows.length; i++) {
      const b = rows[i];
      if (b.time !== start+i*step || b.closeSec !== b.time+step ||
          b.closeSec > snapshot.observedAtSec ||
          (b.symbol !== undefined && b.symbol !== symbol) ||
          (b.tf !== undefined && b.tf !== tf) ||
          (b.marketSource !== undefined && b.marketSource !== SOURCE) ||
          ![b.open,b.high,b.low,b.close].every(finitePrice) ||
          b.low > Math.min(b.open,b.close) || b.high < Math.max(b.open,b.close)) {
        return {reason:'CLOSED_WINDOW_INVALID_BAR_OR_PROVENANCE'};
      }
    }
    return {rows,end};
  }

  // Work in direction-signed price space; all formulas mirror exactly on SHORT.
  const signed = (raw, sign) => raw.map(b => sign === 1 ? b
    : {...b,open:-b.open,close:-b.close,high:-b.low,low:-b.high});
  const high = a => Math.max(...a.map(b=>b.high));
  const low = a => Math.min(...a.map(b=>b.low));
  const pct = (n,den) => den > 0 ? n/den : Infinity;
  function causalAtr(rows) {
    const pre=rows.slice(0,-1).slice(-15);
    let sum=0;
    for(let i=1;i<pre.length;i++) {
      const b=pre[i], pc=pre[i-1].close;
      sum+=Math.max(b.high-b.low,Math.abs(b.high-pc),Math.abs(b.low-pc));
    }
    return sum/(pre.length-1);
  }
  const id = (...items) => items.join('|');
  const waiting = reason => ({state:'PENDING',reason});
  const rejected = reason => ({state:'REJECT',reason});
  const shape = proof => ({state:'PROVEN',reason:'CLOSED_STRUCTURE_PROVEN',proof});

  // Relative structure only; never optimized against the saved winning trades.
  function findRetest(rows, {symbol,entryTf,side}, atr, step, sign) {
    const t=rows.at(-1);
    for(let i=rows.length-2; i>=rows.length-1-W.maxRetestBars; i--) {
      const prior=rows.slice(i-12,i), b=rows[i], level=high(prior);
      const before=rows[i-1], after=rows.slice(i+1,-1);
      if (!(b.close>level && b.close>b.open && before.close<=level)) continue;
      const touch=t.low<=level+0.15*atr && t.low>=level-0.35*atr;
      const defended=after.every(v=>v.close>=level && v.low>=level-0.35*atr);
      if (!defended || t.low<level-0.35*atr || t.close<level) return rejected('E2_DEFENDED_LEVEL_LOST');
      if (!touch || t.close<=level || t.close<=t.open || t.close-level>atr ||
          !(b.close-t.low>=0.20*atr)) return waiting('E2_WAIT_FOR_RETEST_AND_RECLAIM');
      const boxId=id(SOURCE,symbol,entryTf,side,'E2',prior[0].time,prior.at(-1).time,b.time);
      return shape({
        kind:'DEFENDED_LEVEL_RETEST',boxId,triggerCloseSec:t.time+step,
        anchorStartSec:prior[0].time,anchorEndSec:prior.at(-1).time+step,
        takeoverCloseSec:b.time+step,defendedLevel:sign*level,
        invalidation:sign*Math.min(level,t.low),source:SOURCE
      });
    }
    return waiting('E2_WAIT_FOR_PRIOR_TAKEOVER');
  }

  // Completed 2-left/2-right pivots, with an actual 15m close beyond the prior
  // opposing swing. Nothing after the new box's start can create the first leg.
  function confirmedImpulse(rows, cutoff, atr, symbol, side, sign) {
    const a = rows.filter(b=>b.time+STEP['15m']<=cutoff);
    const tops=[], bottoms=[];
    for(let i=W.pivotArm;i<a.length-W.pivotArm;i++) {
      const b=a[i], n=[...a.slice(i-W.pivotArm,i),...a.slice(i+1,i+W.pivotArm+1)];
      if(n.every(v=>b.high>v.high)) tops.push(i);
      if(n.every(v=>b.low<v.low)) bottoms.push(i);
    }
    for(let j=bottoms.length-1;j>=0;j--) {
      const i=bottoms[j], oi=tops.filter(k=>k+W.pivotArm<i).at(-1);
      if(oi===undefined) continue;
      const anchor=a[i], prior=a[oi], confirmed= a[i+W.pivotArm].time+STEP['15m'];
      for(let k=i+W.pivotArm;k<a.length;k++) {
        const b=a[k];
        if (a.slice(i+1,k+1).some(v=>v.low<anchor.low)) break;
        if (b.close<=prior.high || b.close<=b.open || b.close-anchor.low<atr ||
            a[k-1].close>prior.high) continue;
        const takeoverCloseSec=b.time+STEP['15m'];
        return {
          impulseId:id(SOURCE,symbol,'15m',side,'SWING',anchor.time,prior.time,takeoverCloseSec),
          impulseAnchorSec:anchor.time,pivotConfirmedSec:confirmed,takeoverCloseSec,
          protectedLevel:sign*prior.high, impulseOrigin:sign*anchor.low
        };
      }
    }
    return null;
  }

  function findSecondWave(rows, macro, identity, atr, step, sign) {
    const {symbol,entryTf,side}=identity, t=rows.at(-1), box=rows.slice(-W.box-1,-1);
    const cap=high(box), floor=low(box);
    const context=rows.slice(-W.context-1,-1);
    const macroAtr=causalAtr(macro.filter(b=>b.time+STEP['15m']<=box[0].time));
    if (!finitePrice(macroAtr)) return waiting('E3_WAIT_FOR_OLDER_15M_CONTEXT');
    const prior=confirmedImpulse(macro,box[0].time,macroAtr,symbol,side,sign);
    if (!prior) return waiting('E3_WAIT_FOR_CONFIRMED_15M_SWING');
    if (floor<sign*prior.protectedLevel) return rejected('E3_PRIOR_TAKEOVER_LEVEL_LOST');
    if (pct(cap-floor,high(context)-low(context))>0.50 || cap-floor>2*atr) {
      return waiting('E3_WAIT_FOR_DISTINCT_COMPACT_BOX');
    }
    if (t.low<floor) return rejected('E3_NEW_BOX_INVALIDATED');
    if (t.close<=cap || t.close<=t.open) return waiting('E3_WAIT_FOR_CLOSED_BOX_BREAK');
    if (t.close-cap>atr) return rejected('E3_CLOSED_BREAK_TOO_EXTENDED');
    return shape({
      ...prior,kind:'DISTINCT_BOX_BREAK',source:SOURCE,
      boxId:id(SOURCE,symbol,entryTf,side,'E3',prior.impulseId,box[0].time,box.at(-1).time),
      anchorStartSec:box[0].time,anchorEndSec:box.at(-1).time+step,triggerCloseSec:t.time+step,
      boxLow:sign*(sign>0?floor:cap),boxHigh:sign*(sign>0?cap:floor),invalidation:sign*floor
    });
  }

  /**
   * Each input snapshot is {source:'BINANCE_USDM',symbol,tf,observedAtSec,completeThroughSec,candles}.
   * For E1 keep only explicitly matching baseline evidence. For E2/E3 the shadow
   * result is informational. Guards have true/false/undefined for phase, flow,
   * risk, corridor and eligibility, scoped to the same triggerCloseSec.
   * This return type intentionally contains no execution or approval property.
   */
  function evaluateEntryShadow(input={}) {
    const {symbol, side, strategy, entryTf, asOfSec, entryCandles, macro15m, baseline, guards}=input;
    const valid = typeof symbol==='string' && /^[A-Z0-9]{1,24}USDT$/.test(symbol) &&
      ['LONG','SHORT'].includes(side) && ['E1','E2','E3'].includes(strategy) &&
      STEP[entryTf] && Number.isSafeInteger(asOfSec) && asOfSec>0;
    const base={mode:'SHADOW_ONLY',version:VERSION,status:'PENDING',symbol,side,strategy,entryTf,asOfSec};
    if (!valid) return {...base,reason:'ENTRY_IDENTITY_OR_CLOCK_INVALID'};
    const step=STEP[entryTf];
    const end=Math.floor(asOfSec/step)*step;
    const matches = x => x?.symbol===symbol && x?.side===side && x?.strategy===strategy &&
      x?.entryTf===entryTf && x?.triggerCloseSec===end &&
      Number.isSafeInteger(x.observedAtSec) && x.observedAtSec>=end && x.observedAtSec<=asOfSec;
    const reference=matches(baseline)&&['APPROVED','VETOED','PENDING'].includes(baseline.verdict)
      ? {status:'MATCHED',verdict:baseline.verdict,reason:baseline.reason??null}
      : {status:'UNMATCHED'};
    if (strategy==='E1') return {...base,baseline:reference,reason:'E1_BASELINE_ONLY',status:
      reference.status==='MATCHED'?'OBSERVE':'PENDING'};
    const identity={symbol,side,entryTf}, sign=side==='LONG'?1:-1;
    const inputRows=closedWindow(entryCandles,{symbol,tf:entryTf},asOfSec,32);
    if (!inputRows.rows) return {...base,baseline:reference,reason:inputRows.reason};
    const rows=signed(inputRows.rows,sign), atr=causalAtr(rows);
    if (!finitePrice(atr)) return {...base,baseline:reference,reason:'CAUSAL_ATR_UNAVAILABLE'};
    let structure;
    if (strategy==='E2') structure=findRetest(rows,identity,atr,step,sign);
    else {
      const macro=closedWindow(macro15m,{symbol,tf:'15m'},asOfSec,W.macroBars);
      if(!macro.rows) return {...base,baseline:reference,reason:'E3_15M_'+macro.reason};
      structure=findSecondWave(rows,signed(macro.rows,sign),identity,atr,step,sign);
    }
    const named=['phase','flow','risk','corridor','eligibility'];
    const guardStates=Object.fromEntries(named.map(name => [
      name,!matches(guards)||guards[name]===undefined?'UNKNOWN':guards[name]===true?'PASS':
        guards[name]===false?'REJECT':'UNKNOWN'
    ]));
    const veto=named.find(n=>guardStates[n]==='REJECT');
    const unknown=named.find(n=>guardStates[n]==='UNKNOWN');
    const status=veto || structure.state==='REJECT' ? 'REJECT' :
      unknown || structure.state!=='PROVEN' ? 'PENDING' : 'OBSERVE';
    const reason=veto ? 'BASELINE_GUARD_REJECT_'+veto.toUpperCase() : structure.state!=='PROVEN'
      ? structure.reason : unknown ? 'BASELINE_GUARD_UNAVAILABLE_'+unknown.toUpperCase()
      : 'COUNTERFACTUAL_ONLY';
    return {...base,status,reason,baseline:reference,structure,guardStates,triggerCloseSec:end};
  }

  return Object.freeze({VERSION,evaluateEntryShadow});
});


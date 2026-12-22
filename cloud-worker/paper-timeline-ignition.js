'use strict';
// Optional 1m timing evidence for already selected PAPER candidates only.
// Native observations are not candle closes. Independent USD-M candles prove
// the break/reclaim, then the unchanged v1.4 engine and risk approve the entry.
const {confirmed}=require('./paper-agent-context');
const {measuredTaker}=require('../js/strategy/shared-e123-decision.js');
const MIN=60000, MAX_AGE=120000, WINDOW=45000;
const macroTfs=['15m','1h','4h'];
const time=Number.isSafeInteger;
const fresh=(f,now)=>f&&time(f.sourceBatchMs)&&time(f.observedAt)&&
  f.sourceBatchMs<=f.observedAt&&f.observedAt<=now&&now-f.sourceBatchMs<=MAX_AGE;
const positive=n=>Number.isFinite(n)&&n>0;
const setupFor=b=>b==='E1_WAVE_START'?'E1':b==='E3_NEW_OPPORTUNITY'?'E3':null;
function nativeProof(context,now){
  if(context?.mode!=='OBSERVED_NATIVE_CONTEXT'||!fresh(context,now))return null;
  const m=context.frames?.['1m'], f=context.frames?.['5m'];
  if(!fresh(m,now)||m.sourceBatchMs!==context.sourceBatchMs||m.ema!=='POSITIVE'||!positive(m.expBtc))return null;
  const t=(Array.isArray(m.recentEmaTransitions)?m.recentEmaTransitions:[]).at(-1);
  if(!t||!['NEGATIVE','NEUTRAL'].includes(t.from)||t.to!=='POSITIVE'||!time(t.at)||!time(t.previousAt)||
    t.previousAt>=t.at||t.at-t.previousAt>MAX_AGE||t.at>m.sourceBatchMs||now-t.at>MAX_AGE)return null;
  const expDelta=positive(m.expBtcDelta)?m.expBtcDelta:t.expBtcDelta;
  if(!positive(expDelta))return null;
  const oi=positive(m.oiTrend)?m.oiTrend:fresh(f,now)&&f.sourceBatchMs===context.sourceBatchMs?f.oiTrend:null;
  if(!positive(oi))return null;
  const macro=macroTfs.filter(tf=>fresh(context.frames?.[tf],now)&&context.frames[tf].sourceBatchMs===context.sourceBatchMs&&
    (Number.isFinite(context.frames[tf].range)||['POSITIVE','NEGATIVE','NEUTRAL'].includes(context.frames[tf].ema)));
  if(!macro.length)return null;
  return {from:t.from,to:t.to,transitionAt:t.at,previousAt:t.previousAt,sourceBatchMs:m.sourceBatchMs,
    observedAt:m.observedAt,expBtc:m.expBtc,expDelta,oiTrend:oi,macro};
}
// Freeze the prior 5m box before any candidate 1m candle. At the common
// boundary allow 5s finalization latency, never price from the crossing bar.
function priorBox(five,start,n){
  const expected=Math.floor(start/(5*MIN))*5*MIN;
  const freezeMs=start+(start===expected?5000:0);
  const rows=five.filter(b=>b.marketCloseTimeMs<start&&b.marketObservedAtMs<=freezeMs).slice(-n);
  if(rows.length!==n||rows.at(-1).marketCloseTimeMs+1!==expected||
     rows.some((b,i)=>i&&b.marketOpenTimeMs!==rows[i-1].marketCloseTimeMs+1))return null;
  return {ceiling:Math.max(...rows.map(b=>b.high)),floor:Math.min(...rows.map(b=>b.low)),
    freezeMs,levelObservedMs:Math.max(...rows.map(b=>b.marketObservedAtMs))};
}
function checkTimelineIgnition({symbol,tf,candidate,stream,context,now,livePrice,quoteAt}){
  const wait=state=>({state,event:null});
  const setup=setupFor(candidate?.bucket);
  if(!['5m','15m'].includes(tf)||!setup||candidate.symbol!==symbol||candidate.bucketState!=='ARMING'||!time(now)||
     !positive(livePrice)||!time(quoteAt)||quoteAt>now)return wait('NOT_ARMING');
  if(!(candidate.accum?.maxRng>=3||candidate.accum?.hasHtfAccum||candidate.hasSolidCause))return wait('NO_MACRO_CAUSE');
  const native=nativeProof(context,now);
  if(!native)return wait('TIMELINE_NOT_FRESH_IGNITION');
  const one=confirmed(stream?.closedWindow?.(symbol,'1m',6,now)||[],symbol,'1m',now);
  const five=confirmed(stream?.closedWindow?.(symbol,'5m',64,now)||[],symbol,'5m',now);
  if(one.length<2||five.length<12)return wait('USD_M_HISTORY_UNAVAILABLE');
  const last=one.at(-1), prev=one.at(-2), crossMs=last.marketCloseTimeMs+1;
  if(now>=crossMs+WINDOW||quoteAt<crossMs||native.transitionAt<crossMs-MAX_AGE||native.transitionAt>crossMs+WINDOW||
     !measuredTaker(last)||last.observedBuyQuote<=last.volume/2)return wait('NO_FRESH_BUY_CONFIRMATION');
  let evidence=null;
  const box=priorBox(five,last.marketOpenTimeMs,12);
  if(box&&prev.close<=box.ceiling&&last.open<=box.ceiling&&last.close>box.ceiling&&livePrice>box.ceiling)
    evidence={kind:'BOX_BREAK',level:box.ceiling,freezeMs:box.freezeMs,levelObservedMs:box.levelObservedMs,structureStart:last.marketOpenTimeMs};
  // For E3 a lower sweep and return can be a new timing proof, without
  // waiting for a second extension to the old high. Keep the original E3 test.
  if(!evidence&&setup==='E3'){
    for(let i=one.length-1;i>=1;i--){
      const b=one[i], before=one[i-1], base=priorBox(five,b.marketOpenTimeMs,6);
      if(!base||before.close<base.floor||b.open<base.floor||b.low>=base.floor)continue;
      const floor=base.floor;
      if(last.close<=floor||livePrice<=floor||last.close<=last.open||
         one.slice(i,-1).some(c=>c.close>floor)||last.low<b.low||one.slice(i+1).some(c=>c.low<b.low))continue;
      evidence={kind:'SWEEP_RECLAIM',level:floor,defendedLow:b.low,freezeMs:base.freezeMs,
        levelObservedMs:base.levelObservedMs,structureStart:b.marketOpenTimeMs};
      break;
    }
  }
  if(!evidence)return wait('NO_CAUSAL_BREAK_OR_RECLAIM');
  const expiresMs=Math.min(crossMs+WINDOW,native.sourceBatchMs+MAX_AGE,native.transitionAt+MAX_AGE);
  if(now>=expiresMs)return wait('IGNITION_EXPIRED');
  return {state:'CONFIRMED',event:{version:1,symbol,tf,setup,...native,...evidence,crossMs,observedCloseMs:last.marketObservedAtMs,
    close1m:last.close,buyShare:last.observedBuyQuote/last.volume,expiresMs}};
}
function validateTimelineIgnition(e,{symbol,tf,setup,entry,decidedMs,quoteAt}){
  const reject=()=>false;
  if(e?.version!==1||e.symbol!==symbol||e.tf!==tf||e.setup!==setup||!['5m','15m'].includes(tf)||
    !['E1','E3'].includes(setup)||!['BOX_BREAK','SWEEP_RECLAIM'].includes(e.kind)||
    (e.kind==='SWEEP_RECLAIM'&&setup!=='E3')||!['NEGATIVE','NEUTRAL'].includes(e.from)||e.to!=='POSITIVE'||
    ![e.previousAt,e.transitionAt,e.sourceBatchMs,e.observedAt,e.crossMs,e.observedCloseMs,e.structureStart,e.freezeMs,e.levelObservedMs,e.expiresMs,decidedMs,quoteAt].every(time)||
    !(e.previousAt<e.transitionAt&&e.transitionAt<=e.sourceBatchMs&&e.sourceBatchMs<=e.observedAt&&e.observedAt<=decidedMs)||
    e.transitionAt-e.previousAt>MAX_AGE||e.transitionAt<e.crossMs-MAX_AGE||e.transitionAt>e.crossMs+WINDOW||
    e.crossMs%MIN!==0||e.structureStart%MIN!==0||e.structureStart>e.crossMs-MIN||e.crossMs-e.structureStart>6*MIN||
    e.freezeMs!==e.structureStart+(e.structureStart%(5*MIN)===0?5000:0)||e.levelObservedMs>e.freezeMs||
    e.levelObservedMs>=e.crossMs||e.observedCloseMs<e.crossMs||e.observedCloseMs>decidedMs||quoteAt<e.crossMs||quoteAt>decidedMs||
    e.expiresMs!==Math.min(e.crossMs+WINDOW,e.sourceBatchMs+MAX_AGE,e.transitionAt+MAX_AGE)||decidedMs>=e.expiresMs||
    !positive(e.expBtc)||!positive(e.expDelta)||!positive(e.oiTrend)||!Array.isArray(e.macro)||!e.macro.length||
    e.macro.some(t=>!macroTfs.includes(t))||!positive(e.level)||!positive(e.close1m)||!(e.close1m>e.level&&entry>e.level)||
    !(Number.isFinite(e.buyShare)&&e.buyShare>.5&&e.buyShare<=1))return reject();
  if(e.kind==='BOX_BREAK'&&e.structureStart!==e.crossMs-MIN)return reject();
  if(e.kind==='SWEEP_RECLAIM'&&!(positive(e.defendedLow)&&e.defendedLow<e.level))return reject();
  return true;
}
module.exports={nativeProof,checkTimelineIgnition,validateTimelineIgnition};

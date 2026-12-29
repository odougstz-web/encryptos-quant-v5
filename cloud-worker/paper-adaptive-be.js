'use strict';
// PAPER-only, first protective decision. Keep the original stop and
// original exit engine authoritative; this module does not decide an entry.
const {closed,describe}=require('./paper-fractal');
const {structuralSurfEnabled}=require('../js/strategy/paper-execution');
const M=60000;
const positive=x=>Number.isFinite(x)&&x>0;
const failed=f=>!f||['FALSE_BREAK','INVALIDATION'].includes(f.event);
const higherLow=f=>Array.isArray(f?.lows)&&f.lows.length===2&&f.lows[1]>f.lows[0];
const freshness=(e,now,max)=>Number.isSafeInteger(e)&&e<=now&&now-e<=max;
function decideAdaptiveBe({w,price,now,five,quarter,positioning,liquidation,hour=null,hasGap=false}){
 if(!structuralSurfEnabled(w)||w.paperStructuralSurfVersion!==2||w.partialStage!==0||w.beLocked||!positive(price)||!positive(w.entry)||!positive(w.stop)||!positive(w.initialStop)||!positive(w.beTriggerPrice)||!Number.isSafeInteger(now))return null;
 const be=w.entry*(1+.0015/2)/(1-.0015/2);
 const prior=w.paperAdaptiveBe&&freshness(w.paperAdaptiveBe.at,now,Infinity)&&Number.isSafeInteger(w.paperAdaptiveBe.armedAt)&&w.paperAdaptiveBe.armedAt<=now?w.paperAdaptiveBe:null;
 if(price<w.beTriggerPrice&&!prior?.armedAt)return null;
 // A deferral is never authorization to widen a stop. If the original
 // protective level has already been tightened, retain the existing plan.
 if(w.stop>=be||price<=w.stop||w.vacuumWarned||w.resetTightened)return null;
 const native=positioning?.native;
 const nativeFuel=['BINANCE_USDM_OI_CONTRACTS','BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR'].includes(native?.source)&&freshness(native.end,now,20*M)&&Number.isFinite(native.oiDeltaUnits)&&native.oiDeltaUnits>0;
 const event=liquidation?.stage==='UPPER_SWEEP_OBSERVED_ACCEPTED'&&liquidation.symbol===w.symbol&&freshness(liquidation.asOfMs,now,M)&&liquidation.accepted===true&&positive(liquidation.nearShortUsd);
 const fuel=nativeFuel?'OI_CONTRACTS_EXPANDING':event?'OBSERVED_SHORT_SWEEP_ACCEPTED':null;
 const strong=!hasGap&&!failed(five)&&!failed(quarter)&&five.expanding===true&&quarter.expanding===true&&higherLow(quarter)&&Boolean(fuel);
 const acceptedAt=prior?.armedAt||now;
 const pivot=five?.support,anchor=pivot&&positive(pivot.value)&&freshness(pivot.confirmedAt,now,60*M)&&pivot.value<price?pivot.value:null;
 const observedFloor=anchor?Number((anchor*.9995).toPrecision(12)):null;
 const protective=Math.max(w.stop,w.initialStop,observedFloor||0);
 const retained=prior?.mode==='DEFER'&&!hasGap&&!!five&&!!quarter&&quarter.event!=='INVALIDATION'&&
   !(quarter.event==='FALSE_BREAK'&&five.event==='INVALIDATION')&&
   (!positive(prior.anchor)||five.close>=prior.anchor)&&price>w.stop;
 // Do not grant permission to hold merely because historical OI could
 // be missing. Preserve the causal higher-frame support/fuel receipt
 // at the first protection decision so the next audit can compare
 // stopped trades with genuine continuation, without changing fills.
 const reviewFrame=f=>f?{event:f.event,expanding:f.expanding===true,higherLow:higherLow(f),
  at:f.at??null,support:f.support&&positive(f.support.value)?{value:f.support.value,confirmedAt:f.support.confirmedAt}:null}:null;
 const review={mode:'SHADOW_ONLY',asOfMs:now,hour:reviewFrame(hour),quarter:reviewFrame(quarter),five:reviewFrame(five),
  nativeFuelStatus:!native?'NATIVE_OI_UNAVAILABLE':!freshness(native.end,now,20*M)?'NATIVE_OI_STALE':!Number.isFinite(native.oiDeltaUnits)?'NATIVE_OI_DELTA_UNAVAILABLE':native.oiDeltaUnits>0?'NATIVE_OI_UP':'NATIVE_OI_NON_POSITIVE',
  ...(native&&Number.isSafeInteger(native.end)?{nativeEnd:native.end}:{}),
  ...(native&&Number.isFinite(native.oiDeltaUnits)?{nativeOiDeltaUnits:native.oiDeltaUnits}:{}),shortSweepAccepted:Boolean(event),hasGap:Boolean(hasGap)};
 const base={version:1,at:now,armedAt:acceptedAt,entry:w.entry,be,price,stop:protective,review,
  fuel,oiDeltaPct:nativeFuel?native.oiDeltaPct??null:null,lsrDeltaPct:nativeFuel?native.lsrDeltaPct??null:null,
  five:five?.event??'UNAVAILABLE',quarter:quarter?.event??'UNAVAILABLE',quarterHigherLow:higherLow(quarter),anchor};
 if((strong||retained)&&protective<be&&protective<price&&(!prior?.armedAt||prior.mode==='DEFER')){
  return {...base,anchor:Math.max(prior?.anchor||0,anchor||0)||null,mode:'DEFER',reason:strong?'CONFIRMED_FRACTAL_WAVE':'DEFENDED_WAVE_CONTINUES'};
 }
 // When continuation is unproven, preserve the original mechanical BE.
 // After a deferred threshold, the next safely executable price above
 // BE can protect it even if it is back below the original ROE trigger.
 return {...base,mode:'PROTECT',reason:hasGap?'HISTORY_GAP':!fuel?'FUEL_UNVERIFIED':failed(five)||failed(quarter)?'STRUCTURE_REJECTED':'CONTINUATION_NOT_CONFIRMED'};
}
function readAdaptiveBe({w,stream,price,now,positioning,liquidation,hasGap}){
 return decideAdaptiveBe({w,price,now,five:describe(closed(stream,w.symbol,'5m',now)),quarter:describe(closed(stream,w.symbol,'15m',now)),hour:describe(closed(stream,w.symbol,'1h',now)),positioning,liquidation,hasGap});
}
function readFundedLotSupport({w,stream,price,now,hasGap=false}){
 if(hasGap||w?.paperFundedLotVersion!==1||w.paperFundedLotPaper!==true||w.partialStage!==0||
   !positive(price)||price<w.liq1||price>=w.liq2||!Number.isSafeInteger(now))return null;
 const frame=describe(closed(stream,w.symbol,'1m',now));
 const p=frame?.support;
 if(!p||!positive(p.value)||!Number.isSafeInteger(p.confirmedAt)||p.confirmedAt>now||
    p.confirmedAt<(w.openedSec||0)*1000)return null;
 return {version:1,symbol:w.symbol,price,asOfMs:now,source:'BINANCE_USDM_CLOSED_1M',support:p};
}
module.exports={decideAdaptiveBe,readAdaptiveBe,readFundedLotSupport};

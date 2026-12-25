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
function decideAdaptiveBe({w,price,now,five,quarter,positioning,liquidation,hasGap=false}){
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
 const base={version:1,at:now,armedAt:acceptedAt,entry:w.entry,be,price,stop:protective,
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
 return decideAdaptiveBe({w,price,now,five:describe(closed(stream,w.symbol,'5m',now)),quarter:describe(closed(stream,w.symbol,'15m',now)),positioning,liquidation,hasGap});
}
module.exports={decideAdaptiveBe,readAdaptiveBe};

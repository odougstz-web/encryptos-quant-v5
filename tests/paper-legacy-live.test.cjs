'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {observeLegacyPaper,validateLegacyPaper}=require('../cloud-worker/paper-legacy-live.js');
const {calcClosedBarAnalytics,loadRealEngineInVm}=require('../cloud-worker/telegram-top3-notifier.js');
const openMs=1800000000000, atMs=openMs+20000, tf='5m', step=300000, symbol='SAMPLEUSDT';
const config=(setup='E1')=>{
 const rows=Array.from({length:60},(_,i)=>{
   const t=openMs-(59-i)*step;
   return {time:t/1000,marketOpenTimeMs:t,marketCloseTimeMs:t+step-1,
     marketObservedAtMs:i===59?atMs-100:t+step+90,
     marketSource:'BINANCE_USDM',marketTf:tf,marketSymbol:symbol,
     open:100,close:i===59?101:100,high:102,low:99,
     volume:1000,quoteVolume:1000,takerBuyVol:490,observedBuyQuote:i===59?null:490,
     observedTrades:i===59?null:200,trades:200};
 });
 const features=rows.map(b=>({time:b.time}));
 features.at(-1)[{E1:'rangeReleaseUp',E2:'wyckoffReaccumSweepLps',E3:'wyckoffSpringBull'}[setup]]=true;
 return {rows,barInfo:calcClosedBarAnalytics(rows),features,atMs,symbol,tf,
   source:'DIRECT_USD_M_WEBSOCKET',nativeInputs:{asOfMs:atMs-200,frames:{'5m':{range:4,ema:1}}},
   candidate:{symbol,bucket:{E1:'E1_WAVE_START',E2:'E2_PULLBACK',E3:'E3_NEW_OPPORTUNITY'}[setup],
    bucketState:'TRIGGERED',accum:{maxRng:4},oiEff:2,eb5:1,tpsRatio:1.3,maxTl:1,trMin1:850}};
};
const verify=(r,extra)=>validateLegacyPaper(r,{symbol,tf,side:'LONG',setup:r.setup,entry:r.price,stop:98,nowMs:atMs,...extra});
test('all original setups produce separate live receipts, not closed proofs',()=>{
 for(const setup of ['E1','E2','E3']){
   const out=observeLegacyPaper(config(setup));
   assert.equal(out.status,'OBSERVED');
   assert.equal(out.setup,setup);
   assert.equal(out.receipt.closed,false);
   assert.equal(out.receipt.observedMs,atMs-100);
   assert.equal(verify(out.receipt).key,'PAPER_SETUP:SAMPLEUSDT:LONG:5m:1800000000');
 }
});
test('late commit, wrong side, forged ID and invalid stop fail closed',()=>{
 const r=observeLegacyPaper(config()).receipt;
 const until=verify(r).validBeforeMs;
 assert.equal(until,r.observedMs+38001);
 assert.equal(verify(r,{nowMs:until-1}).ok,true);
 assert.equal(verify(r,{nowMs:until}).reason,'LEGADO_V14_INTRABAR_EXPIRADO');
 for(const p of [{nowMs:openMs+step},{nowMs:atMs+38000},{side:'SHORT'},{stop:101},{entry:102},{symbol:'WRONGUSDT'}]){
   assert.equal(verify(r,p).ok,false);
 }
 assert.equal(verify({...r,closed:true}).ok,false);
 assert.equal(verify({...r,observedMs:r.observedMs+1}).ok,false);
});
test('stale eAssets, Spot, stale marks, bar gaps and wrong feature indexes do not signal',()=>{
 for(const tweak of [
   x=>x.nativeInputs.asOfMs=openMs-1,
   x=>x.rows.at(-1).marketSource='BINANCE_SPOT',
   x=>x.rows.at(-1).marketObservedAtMs=openMs-1,
   x=>x.failure='USD_M_HTTP_451',
   x=>x.rows[0].marketOpenTimeMs+=step,
   x=>x.features.at(-1).time-=300,
   x=>x.barInfo.closedBar.observedBuyQuote=null,
 ]){
   const x=config();tweak(x);
   assert.equal(observeLegacyPaper(x).status,'DATA_UNAVAILABLE');
 }
 const x=config();x.candidate.bucketState='ARMING';
 assert.equal(observeLegacyPaper(x).status,'ANALYSIS_VETO');
});
test('the actual worker optimizer yields candle-aligned feature timestamps',()=>{
 const x=config();
 const engine=loadRealEngineInVm();
 const o=engine.runFullOptimization({symbol,tf,mode:'IGNITION_LONG',candles:x.rows,autoRefinePerCoin:false});
 assert.equal(o.features.at(-1).time,x.rows.at(-1).time);
 assert.equal(o.features.at(-2).time,x.rows.at(-2).time);
 const y=observeLegacyPaper({...x,features:o.features});
 assert.notEqual(y.status,'DATA_UNAVAILABLE');
});
test('v1.4 mede LTB pela geometria histórica com a hora do dado, sem chamar a vela atual de fechada',()=>{
 const x=config('E3'),calls=[];
 x.trendlines=(tape,period,opts)=>{calls.push([tape,period,opts]);return {brokenLtb:true}};
 const out=observeLegacyPaper(x);
 assert.equal(out.setup,'E3');
 assert.equal(out.receipt.closed,false);
 assert.deepEqual(calls.map(([,p,opts])=>[p,opts]),[['5m',{strictBacktest:true,legacyV14:true,nowSec:Math.floor(atMs/1000)}]]);
});

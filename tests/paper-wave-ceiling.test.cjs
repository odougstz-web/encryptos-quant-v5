'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {observeWaveCeiling,applyWaveCeiling,captureClosedPeak,WAIT}=require('../cloud-worker/paper-wave-ceiling');
const min=60000,now=1800000000000,symbol='TESTUSDT';
function row(t,low=101,high=109,close=106){return {marketSymbol:symbol,marketTf:'1m',marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_RECORDER_WS',marketOpenTimeMs:t,marketCloseTimeMs:t+min-1,marketObservedAtMs:t+min,low,high,open:106,close};}
const prior={symbol,positionId:'P1',openedMs:now-10*min,closedMs:now-4*min+1000,entry:100,exit:105,initialStop:95,reason:'STOP ESTRUTURAL SURF'};
const bars=Array.from({length:10},(_,i)=>row(now-(10-i)*min,101,i===3?110:109));
const stream={closedWindow:()=>bars};
const opts={symbol,setup:'E3',now,price:109,stop:107,prior,stream,micro:{at:now,setup:'E3',independent:false,micro:{state:'ACIMA_TETO_1M',closeAt:now}}};
test('same wave below prior high with less than one R waits across E1 E2 E3',()=>{
 for(const setup of ['E1','E2','E3']){const r=observeWaveCeiling({...opts,setup,micro:{...opts.micro,setup}});a.equal(r.reason,WAIT);a.equal(r.roomR,.5);a.equal(r.priorPeak,110);}
});
test('native final bars only: old floor broken, missing candles, future receipts and wrong lineage never veto',()=>{
 for(const f of [b=>b.filter((_,i)=>i!==7),b=>b.map((x,i)=>i===7?{...x,low:94}:x),b=>b.map((x,i)=>i===7?{...x,marketObservedAtMs:now+1}:x),b=>b.map((x,i)=>i===7?{...x,marketSymbol:'OTHERUSDT'}:x)])a.equal(observeWaveCeiling({...opts,stream:{closedWindow:()=>f(bars)}}).defer,false);
 a.equal(observeWaveCeiling({...opts,micro:{...opts.micro,micro:{...opts.micro.micro,closeAt:now-min}}}).state,'MICRO_CLOCK_MISMATCH');
});
test('new defended base, real accepted shorts, adequate room, and fresh ceiling release',()=>{
 for(const change of [{micro:{...opts.micro,independent:true}},{liquidation:{symbol,asOfMs:now,accepted:true,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:500}},{price:107,stop:106},{price:111},{prior:{...prior,reason:'STOP LOSS'}}])
  a.equal(observeWaveCeiling({...opts,...change}).defer,false);
 a.equal(observeWaveCeiling({...opts,liquidation:{symbol,asOfMs:now,accepted:true,stage:'MONITORING',nearShortUsd:0}}).defer,true);
});
test('prior peak persisted at close, bounded, identity-matched; gaps cannot invent a peak',()=>{
 const peak=captureClosedPeak(prior,stream,prior.closedMs);a.equal(peak.price,110);a.equal(peak.through,now-4*min);
 const later={closedWindow:()=>bars.slice(-4)};
 a.equal(observeWaveCeiling({...opts,prior:{...prior,nativePeak:peak},stream:later}).defer,true);
 a.equal(observeWaveCeiling({...opts,prior:{...prior,nativePeak:{...peak,positionId:'WRONG'}},stream:later}).state,'PRIOR_PEAK_UNAVAILABLE');
});
test('selective wait never overrides an existing veto nor modifies original sizing and exits',()=>{
 const make=()=>({signal:{entry:109,stop:107},radarEntry:{plan:{valid:true,leverage:3},structureAudit:{entryDecision:{}}}});
 const result=applyWaveCeiling(make(),observeWaveCeiling(opts));a.equal(result.signal,null);a.equal(result.veto,WAIT);a.equal(result.radarEntry.plan.leverage,3);
 const other=make();other.signal=null;other.veto='EXISTING';a.equal(applyWaveCeiling(other,observeWaveCeiling(opts)).veto,'EXISTING');
 const shadow=make();a.equal(applyWaveCeiling(shadow,observeWaveCeiling({...opts,enabled:false})).signal,shadow.signal);
});
test('live worker uses the existing qualified signal and same session canonical prior, and stores state in diary',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
 const worker=read('cloud-worker/telegram-top3-notifier.js');
 a.match(worker,/if\(result\.signal\)result=applyEntryProof/);a.match(worker,/if\(result\.signal\)result=applyWaveCeiling/);
 a.match(worker,/price:result\.signal\.entry,stop:result\.signal\.stop,prior/);
 a.match(worker,/episodeSessionId===cfg\.paperSessionId/);a.match(worker,/captureClosedPeak\(episode,paperUsdmStream,rec\.closedAt\)/);
 a.match(read('cloud-worker/paper-decision-diary.js'),/waveCeilingState/);a.match(read('cloud-worker/paper-decision-diary.js'),/entryProofState/);
});

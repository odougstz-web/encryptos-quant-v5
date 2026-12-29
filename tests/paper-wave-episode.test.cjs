'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {compactClose,indexRecentEpisodes,appendRecentEpisode,observeEpisode}=require('../cloud-worker/paper-wave-episode');
const step=300000,now=1800000000000,sym='TESTUSDT',session='PAPER_TEST';
function position(id,closedAt,reason='STOP 0x0 / ESCADA',netUsd=0){
 return {id,symbol:sym,side:'LONG',source:'PAPER_CLOUD',status:'CLOSED',paperSessionId:session,closedAt,
  closeRecord:{exit:105,netUsd,reason,snapshot:{id,symbol:sym,entry:100,initialStop:95,partialStage:1}}};
}
function stream(low=97,gap=false){
 return {closedWindow:(s,tf)=>Array.from({length:10},(_,i)=>{
  const t=now-(10-i)*step;return {time:t/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_RECORDER_WS',marketSymbol:s,marketTf:tf,
   marketOpenTimeMs:t,marketCloseTimeMs:t+step-1,marketObservedAtMs:t+step,open:103,close:106,high:108,low};
 }).filter((_,i)=>!gap||i!==7)};
}
test('canonical protected close and actual retained floor connect a later repeated entry without turning it into a veto',()=>{
 const p=position('P1',now-6*step),prior=indexRecentEpisodes({P1:p},session,now)[sym];
 const x=observeEpisode({symbol:sym,now,price:107,previous:prior,stream:stream(),context:{asOfMs:now,structure:{'1m':'INVALIDATION','4h':'FALSE_BREAK'}},micro:{independent:false}});
 a.equal(x.mode,'SHADOW_ONLY');a.equal(x.state,'REPEAT_MACRO_MICRO_REJECTION');a.equal(x.floor.state,'ORIGINAL_FLOOR_HELD_CLOSED');
 a.equal(x.priorPositionId,'P1');a.equal(x.floor.peak,108);a.equal(x.anchorInitialStop,95);a.equal(x.allowed,undefined);
 const good=observeEpisode({symbol:sym,now,price:107,previous:prior,stream:stream(),context:{asOfMs:now,structure:{'1m':'RANGE','4h':'BREAK_PENDING'}},micro:{independent:false}});
 a.equal(good.state,'PRIOR_FLOOR_HELD_REVIEW_RUNNER');
});
test('new independently defended base after hard stop stays eligible and prior floor/gaps are never invented',()=>{
 const p=position('P1',now-6*step,'STOP LOSS',-.2);p.closeRecord.exit=94;
 const prior=indexRecentEpisodes({P1:p},session,now)[sym];
 const common={symbol:sym,now,price:107,previous:prior,context:{asOfMs:now,structure:{'1m':'RANGE','4h':'RANGE'}},micro:{independent:false}};
 a.equal(observeEpisode({...common,stream:stream(94)}).floor.state,'ORIGINAL_FLOOR_LOST');
 a.equal(observeEpisode({...common,stream:stream(97,true)}).floor.state,'HISTORY_GAP');
 const good=observeEpisode({...common,stream:stream(94),reentry:{sourcePositionId:'P1',status:'READY',route:'STOP_NEW_DEFENDED_BASE',newWave:true,confirmedMs:now-step}});
 a.equal(good.state,'FRESH_BASE_PROVEN');
 a.equal(observeEpisode({...common,stream:stream(94),reentry:{sourcePositionId:'OLD',status:'READY',route:'STOP_NEW_DEFENDED_BASE',newWave:true,confirmedMs:now-step}}).state,'PRIOR_FLOOR_LOST_AWAIT_PROOF');
});
test('episode index stays within session and six hours, same-cycle canonical close merges exactly once',()=>{
 const p=position('P1',now-step),other={...position('P2',now-2*step),paperSessionId:'OLD'};
 a.equal(compactClose(other,session,now),null);
 a.equal(compactClose(position('P3',now-6*3600000),session,now),null);
 const idx=indexRecentEpisodes({P1:p,P2:other},session,now)[sym];a.equal(idx.length,1);
 const next=compactClose(position('P4',now-1),session,now);a.deepEqual(appendRecentEpisode(idx,next).map(x=>x.positionId),['P4','P1']);
 a.deepEqual(appendRecentEpisode(appendRecentEpisode(idx,next),next).map(x=>x.positionId),['P4','P1']);
});
test('only repeated E3 with simultaneous rejection and actual micro LTB waits; protected winners and new bases stay eligible',()=>{
 const {episodeDeferral}=require('../cloud-worker/paper-wave-episode');
 const episode={asOfMs:now,state:'REPEAT_MACRO_MICRO_REJECTION',priorReason:'STOP ESTRUTURAL SURF',priorNetUsd:.25};
 const micro={at:now,independent:false,box:{state:'NO_CROSS'},micro:{state:'SEM_CONFIRMACAO_1M'},resistance:{tf:'1m',projected:108}};
 const opts={episode,micro,setup:'E3',price:107,enabled:true};
 a.equal(episodeDeferral(opts),'PAPER_E3_REENTRY_WAIT_NEW_STRUCTURE');
 for(const x of [{setup:'E1'},{setup:'E2'},{enabled:false},{price:109},{episode:{...episode,state:'FRESH_BASE_PROVEN'}},{episode:{...episode,state:'REPEAT_CONTEXT_UNAVAILABLE'}},{episode:{...episode,priorReason:'STOP LOSS'}},{micro:{...micro,at:now-1}},{micro:{...micro,independent:true}},{micro:{...micro,resistance:null}},{micro:{...micro,box:{state:'ABOVE'}}}])
  a.equal(episodeDeferral({...opts,...x}),null);
});

test('recording E1/E2 audit observations does not change the admission episode box',()=>{
 for(const setup of ['E1','E2','E3']){
  const p=position('P1',now-step);
  const s=p.closeRecord.snapshot;
  s.strategyKey=setup;s.decisionContract={structureAudit:{microGate:{box:{floor:96,ceiling:110}}}};
  s.paperEntryContext={setup,mode:'OBSERVATION_ONLY',box:{floor:97,ceiling:112}};
  a.deepEqual(compactClose(p,session,now).entryBox,setup==='E3'?{floor:97,ceiling:112}:{floor:96,ceiling:110});
 }
});

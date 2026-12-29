'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {observeWaveRenewal:observe,applyWaveRenewal:apply,WAIT}=require('../cloud-worker/paper-wave-renewal');
const now=1798252698971,symbol='SKYAIUSDT',closed=1798252591317,close1=1798252680000;
function input(){
 const bar={marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'1m',marketTransport:'BINANCE_USDM_PUBLIC_WS',
  marketOpenTimeMs:close1-60000,marketCloseTimeMs:close1-1,marketObservedAtMs:close1,
  open:.0865,high:.0868,low:.08613,close:.08668,volume:1000,observedBuyQuote:412};
 return {symbol,setup:'E3',now,price:.08683,episode:{symbol,asOfMs:now,priorClosedMs:closed,
  priorPositionId:'PAPER_PRIOR',priorReason:'STOP 0x0 / ESCADA',priorNetUsd:0,priorEntry:.08629,priorExit:.0864195},
  micro:{at:now,setup:'E3',independent:true,box:{state:'NO_CROSS'},micro:{state:'SEM_CONFIRMACAO_1M',closeAt:close1}},
  reentry:{symbol,status:'READY',newWave:false,route:'RELOAD_FUNDO_DEFENDIDO',closedMs:closed,sourcePositionId:'PAPER_PRIOR',confirmedMs:close1},
  legacyReceipt:{symbol,decidedMs:now,ltbContextProof:{breakMs:1798243200000}},
  liquidation:{symbol,asOfMs:now,accepted:false,positioning:{eassets:{source:'EASSETS_OBSERVED_NOT_CONTRACT_UNITS',tf:'5m',oiChange:'DOWN',lsrTrend:'UP',oiWindow:{kind:'NATIVE_PANEL_OI_OBSERVATION_WINDOW',direction:'DOWN',changePct:-.63,sourceBatchMs:1798252677226,previousBatchMs:1798252383757,gapMs:293469}}}},
  stream:{closedWindow:()=>[bar]}};
}
test('actual SKYAI type reload has thin buyer demand, old macro proof and adverse positioning despite ready local spring',()=>{
 const r=observe(input());a.equal(r.reason,WAIT);a.equal(r.defer,true);
 a.equal(r.route,'RELOAD_FUNDO_DEFENDIDO');a.equal(r.buyShare,.412);
});
test('BIRB style fresh spring is not blocked; FRAX new E1, independent break, fresh box and liquidation acceptance remain eligible',()=>{
 let x=input();x.reentry.route='WYCKOFF_SPRING_18';x.liquidation.positioning.eassets.lsrTrend='DOWN';a.equal(observe(x).defer,false);
 x=input();x.setup='E1';x.micro.setup='E1';delete x.legacyReceipt.ltbContextProof;a.equal(observe(x).defer,false);
 x=input();x.episode.state='FRESH_BASE_PROVEN';a.equal(observe(x).defer,false);
 x=input();x.micro.box.state='ABOVE';a.equal(observe(x).defer,false);
 x=input();x.liquidation.accepted=true;x.liquidation.stage='UPPER_SWEEP_OBSERVED_ACCEPTED';x.liquidation.nearShortUsd=50;a.equal(observe(x).defer,false);
 x=input();x.liquidation.accepted=true;x.liquidation.stage='MONITORING';a.equal(observe(x).defer,true);
 x=input();x.legacyReceipt.ltbContextProof.breakMs=close1;a.equal(observe(x).defer,false);
 x=input();x.reentry.newWave=true;a.equal(observe(x).defer,false);
});
test('data gaps, positive native positioning, new 1m demand and unrelated position never veto',()=>{
 for(const modify of [
  x=>x.stream.closedWindow=()=>[],x=>x.micro.micro.closeAt-=60000,
  x=>x.reentry.sourcePositionId='OTHER',x=>x.liquidation.positioning.native={oiDeltaUnits:1},
  x=>x.liquidation.positioning.eassets.oiWindow.sourceBatchMs-=60000,
  x=>x.price=x.episode.priorExit,x=>x.episode.priorReason='STOP LOSS',
  x=>{const bars=x.stream.closedWindow();bars[0].observedBuyQuote=501;x.stream.closedWindow=()=>bars},
  x=>x.enabled=false
 ]){const x=input();modify(x);a.equal(observe(x).defer,false);}
});
test('all strategies get continuity receipt; no rewriting strategies, existing veto, sizing or stop',()=>{
 for(const setup of ['E1','E2','E3']){
  const x=input();x.setup=setup;x.micro.setup=setup;
  const r=observe(x),res={radarEntry:{structureAudit:{entryDecision:{}},plan:{valid:true,entry:1,stop:.9}},signal:{setup}};
  a.equal(r.setup,setup);const out=apply(res,r);a.equal(out.veto,WAIT);a.equal(out.signal,null);
  a.equal(res.radarEntry.plan.stop,.9);a.equal(res.radarEntry.monitoringState,'ARMING');
  const old={radarEntry:{structureAudit:{entryDecision:{executionVeto:'ORIGINAL'}}},signal:null,veto:'ORIGINAL'};
  a.equal(apply(old,r).veto,'ORIGINAL');
 }
});

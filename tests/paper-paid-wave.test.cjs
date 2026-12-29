'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {indexPaidWaves,observePaidWave}=require('../cloud-worker/paper-paid-wave');
const {indexRecentEpisodes}=require('../cloud-worker/paper-wave-episode');
const {project}=require('../cloud-worker/paper-decision-diary');
const {runnerDiagnostics,selectMacroRunner}=require('../cloud-worker/paper-structural-surf');
const E=require('../js/strategy/unified-paper-engine');
const H=3600000,F=300000,now=Math.floor(Date.now()/H)*H,symbol='TESTUSDT',session='trial';
const w={id:'paid',symbol,source:'PAPER_CLOUD',side:'LONG',entry:100,initialStop:95,stop:95,qtyInitial:40,qtyOpen:40,
 remWeight:1,openedSec:(now-30*H)/1000,leverage:8,liq1:103,liq2:107,target:112,partialTakePct:25,
 paperStructuralSurfVersion:2,paperSurfTrailVersion:3,surfPresetVersion:2,legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol}};
const first=E.transition(w,104,null,{}).position;
const second=E.transition(first,108,null,{}).position;
function closed(id,reason,closedAt,netUsd=0){
 const snap={...second,id,strategyKey:'E3',partials:second.partials.map((p,i)=>({...p,at:closedAt-F+i}))};
 return {id,symbol,closedAt,source:'PAPER_CLOUD',side:'LONG',paperSessionId:session,status:'CLOSED',
  openedAt:closedAt-1000,closeRecord:{snapshot:snap,exit:109,reason,netUsd}};
}
const original=closed('paid','STOP ESTRUTURAL SURF',now-27*H,10);
const rows=[original,...Array.from({length:8},(_,i)=>closed('reload'+i,i%2?'STOP LOSS':'STOP 0x0 / ESCADA',now-(9-i)*F,-.01))];
function stream(changes=()=>{}){
 return {closedWindow(sym,tf,n,at){
  const step=tf==='1h'?H:F;
  const bars=Array.from({length:n},(_,i)=>{
   const t=at-(n-i)*step;
   return {marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,marketTransport:'BINANCE_USDM_PUBLIC_WS',
    marketOpenTimeMs:t,marketCloseTimeMs:t+step-1,marketObservedAtMs:t+step,
    open:110,close:111,high:t<original.closedAt?125:114,low:99,volume:100,observedBuyQuote:60};
  });changes(bars,tf);return bars;
 }};
}
const query={symbol,now,setup:'E1',price:112,stream:stream(),anchors:indexPaidWaves(rows,session,now)[symbol]};
test('four recent closes evict the old episode but an audited paid anchor survives BE, hard stops on higher floors, route changes and restart',()=>{
 a.equal(indexRecentEpisodes(rows,session,now)[symbol].length,4);
 a.equal(query.anchors[0].openedMs,now-30*H);
 for(const setup of ['E1','E2','E3']){
  const r=observePaidWave({...query,setup,micro:{at:now,setup,independent:true}});
  a.equal(r.anchorPositionId,'paid');a.equal(r.state,'PAID_WAVE_BELOW_LEADER');a.equal(r.leader,125);
  a.equal(r.mode,'SHADOW_ONLY');a.equal(r.defer,undefined);
  const d=project({symbol,structureAudit:{paidWaveShadow:r}},now);
  a.equal(d.paidWaveAnchor,'paid');a.equal(d.ledgerConfirmed,false);
 }
});
test('incomplete tape never asserts continuity, and an actual loss invalidates the anchor',()=>{
 for(const change of [b=>b.splice(-8,1),b=>{b.at(-1).marketObservedAtMs=now+1;},b=>{b.at(-1).marketSymbol='OTHERUSDT';}]){
  a.equal(observePaidWave({...query,stream:stream(change)}).state,'ANCHOR_COVERAGE_UNCERTAIN');
 }
 a.equal(observePaidWave({...query,price:94}).state,'ANCHOR_INVALIDATED');
 a.equal(observePaidWave({...query,stream:stream(b=>{b.at(-2).low=95;})}).state,'ANCHOR_INVALIDATED');
});
test('micro label alone cannot certify a new leg. A post-exit base, accepted leader and measured demand can',()=>{
 const args={...query,price:128,prior:{symbol,closedMs:now-3*F},micro:{at:now,setup:'E1',independent:true}};
 const accepted=buy=>stream((b,tf)=>{if(tf==='5m')for(const [i,r] of b.slice(-2).entries())Object.assign(r,{low:121+i,high:130,open:125,close:128,observedBuyQuote:buy});});
 a.equal(observePaidWave({...args,stream:accepted(60)}).state,'NEW_LEG_EVIDENCE');
 a.equal(observePaidWave({...args,stream:accepted(null)}).state,'PAID_WAVE_TRACKING');
 a.equal(observePaidWave({...args,price:120,stream:accepted(70)}).state,'PAID_WAVE_TRACKING');
});
test('no mixed session, pending trade, migration date, future close or virtual payment can create an anchor',()=>{
 for(const patch of [{paperSessionId:'other'},{status:'OPEN'},{closedAt:now+1},{side:'SHORT'}])
  a.equal(indexPaidWaves([{...original,...patch}],session,now)[symbol],undefined);
 for(const patch of [{qtyOpen:10},{realizedUsd:0},{partials:[]},{openedSec:now/1000}]){
  const copy=structuredClone(original);Object.assign(copy.closeRecord.snapshot,patch);
  a.equal(indexPaidWaves([copy],session,now)[symbol],undefined);
 }
});
test('sequential LIQ2 and restart reconcile the receipt exactly once without altering the stop',()=>{
 const n=second.paperNetProtection;
 a.equal(n.remainingQty,20);a.equal(n.realizedUsd,second.realizedUsd);a.equal(n.price,first.paperNetProtection.price);
 a.equal(second.stop,first.stop);a.equal(second.partials[1].fillPrice,108);
 const old={...second,paperNetProtection:first.paperNetProtection};
 const refreshed=E.transition(old,108,null,{});
 a.equal(refreshed.changed,true);a.deepEqual(refreshed.position.paperNetProtection,n);
 a.equal(refreshed.realizedDeltaUsd,0);a.equal(E.transition(refreshed.position,108,null,{}).changed,false);
 for(const bad of [{realizedUsd:5},{qtyOpen:18},{paperNetProtection:{...old.paperNetProtection,remainingQty:28}}]){
  const damaged={...old,...bad};a.equal(E.transition(damaged,108,null,{}).changed,false);
 }
 a.ok(E.transition(old,old.stop-.1,null,{}).close);
});
test('runner audit separates a gap, stale quantity, missing receipt and no paid stage. HOLD never overrides a hard stop',()=>{
 const t=Date.now();
 a.deepEqual(runnerDiagnostics({...second,paperNetProtection:null},108,t,true),['HISTORY_GAP','NO_NET_RECEIPT']);
 a.deepEqual(runnerDiagnostics({...second,paperNetProtection:first.paperNetProtection},108,t),['RECEIPT_QTY','RECEIPT_NET']);
 a.deepEqual(runnerDiagnostics(w,108,t),['NO_PAID_STAGE']);
 const pos={...first,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true};
 const frame={at:Math.floor(t/H)*H,close:110,count:20,expanding:true};
 const wave={symbol,now:t,tf:'4h',state:'SUSTAINED',frames:{'1h':frame,'4h':{...frame,at:Math.floor(t/(4*H))*4*H}}};
 const hold=selectMacroRunner(pos,null,null,wave,108,t);
 a.equal(hold.runner.mode,'HOLD_MACRO_RUNNER');a.equal(hold.trail,null);
 a.equal(E.transition({...pos,paperMacroRunner:hold.runner},pos.stop,null,{}).close,'STOP 0x0 / ESCADA');
});

test('worker evaluates trail on reconciled current snapshot, retaining paid runner without relaxing the binding stop',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'../cloud-worker/telegram-top3-notifier.js'),'utf8');
 a.match(source,/proposeTrailDecision\(next,structure,currentBook,live\.close,asOf,hour\|\|\[\],\{wave:surfWave,hasGap\}\)/);
 const t=Date.now(),old={...second,paperNetProtection:null,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true};
 const refreshed=E.transition(old,108,null,{});
 a.equal(refreshed.changed,true);a.equal(refreshed.realizedDeltaUsd,0);
 a.equal(refreshed.position.stop,old.stop);
 const frame={at:Math.floor(t/H)*H,close:110,count:20,expanding:true};
 const wave={symbol,now:t,tf:'4h',state:'SUSTAINED',frames:{'1h':frame,'4h':{...frame,at:Math.floor(t/(4*H))*4*H}}};
 a.equal(selectMacroRunner(old,null,null,wave,108,t).runner.reason,'NET_OR_DATA_NOT_VERIFIED');
 a.equal(selectMacroRunner(refreshed.position,null,null,wave,108,t).runner.mode,'HOLD_MACRO_RUNNER');
 a.ok(E.transition(refreshed.position,old.stop,null,{}).close);
});

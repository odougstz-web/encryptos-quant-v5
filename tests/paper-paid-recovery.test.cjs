'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const E=require('../js/strategy/unified-paper-engine'),P=require('../js/strategy/paper-execution');
const S=require('../cloud-worker/paper-structural-surf'),M=require('../cloud-worker/paper-mature-clock');
const symbol='TESTUSDT';
const base={source:'PAPER_CLOUD',side:'LONG',symbol,surfPresetVersion:2,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,
 legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol},paperMacroRunnerVersion:1,paperMacroRunnerPaper:true,
 entry:100,initialStop:97,stop:97,qtyInitial:58,qtyOpen:58,remWeight:1,leverage:15,marginUsd:386.67,
 openedSec:Math.floor(Date.now()/1000)-600,liq1:103,liq2:105,target:109,partialTakePct:25,beTriggerRoePct:35,
 sizingSnapshot:{orderRules:{minQty:1,stepSize:1}}};
test('both partials at one verified quote create protection receipt; qty and money unchanged',()=>{
 const step=E.transition(base,106,null,{}),w=step.position;
 a.equal(w.partialStage,2);a.ok(Math.abs(w.qtyOpen-30)<1e-8);
 a.deepEqual(w.partials.map(p=>p.qty),[14,14]);
 a.equal(w.paperNetProtection.source,'LIQ1_LEDGER_NET');a.ok(Math.abs(w.paperNetProtection.remainingQty-30)<1e-8);
 a.equal(w.paperNetProtection.recoveredFromPaidLegs,true);
 a.ok(w.stop>=base.stop);a.ok(w.realizedUsd+P.leg('LONG',w.entry,w.stop,w.qtyOpen).netUsd>=0);
 const retry=E.transition(w,106,null,{});
 a.equal(retry.realizedDeltaUsd,0);a.equal(retry.events.length,0);
 a.deepEqual(retry.position.paperNetProtection,w.paperNetProtection);
});
test('recovery of both paid legs never loosens stop, changes ledger quantities, invents payments or overrides stop',()=>{
 const w=E.transition(base,106,null,{}).position;
 const old={...w,paperNetProtection:null,stop:104};
 const repaired=E.transition(old,110,null,{});
 a.equal(repaired.position.stop,104);a.equal(repaired.position.paperNetProtection.price,104);a.equal(repaired.realizedDeltaUsd,0);
 a.equal(repaired.changed,true);a.deepEqual(repaired.position.partials,old.partials);
 for(const bad of [{...old,realizedUsd:old.realizedUsd+1},{...old,qtyOpen:31,remWeight:31/58},
  {...old,partials:old.partials.map((p,i)=>i?{...p,netUsd:999}:p)},{...old,partials:old.partials.map((p,i)=>i?{...p,type:'LIQ1'}:p)},
  {...old,partials:old.partials.map(p=>({...p,at:Date.now()+60000}))}]){
  a.equal(E.transition(bad,110,null,{}).position.paperNetProtection,null);
 }
 const closed=E.transition(old,103,null,{});
 a.ok(closed.close);a.equal(closed.position.paperNetProtection,null);
});
test('old gap cannot tighten fresh independently sustained paid 4h runner to a local shelf',()=>{
 const now=Math.floor(Date.now()/3600000)*3600000+10000;
 const w=E.transition(base,106,null,{}).position;
 const before=now-36*3600000;w.openedSec=before/1000;w.partials=w.partials.map(p=>({...p,at:before+60000}));
 const h={count:24,at:Math.floor(now/3600000)*3600000,close:110,event:'RANGE',expanding:false};
 const f={...h,at:Math.floor(now/14400000)*14400000,event:'ACCEPTED',expanding:true};
 const wave={symbol,now,state:'SUSTAINED',tf:'4h',frames:{'1h':h,'4h':f}};
 const end=Math.floor(now/900000)*900000;
 const q=[106,105,103,105,107].map((low,i)=>{
  const o=end-(5-i)*900000;
  return {time:o/1000,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',
    marketSymbol:symbol,marketTf:'15m',marketOpenTimeMs:o,marketCloseTimeMs:o+899999,marketObservedAtMs:o+900000,
    open:low+1,high:low+3,low,close:low+2};
 });
 const normal=S.proposeTrailDecision(w,q,null,110,now,[],{wave:{...wave,state:'UNAVAILABLE'},hasGap:true});
 a.ok(normal.trail?.stop>w.stop);
 const r=S.proposeTrailDecision(w,q,null,110,now,[],{wave,hasGap:true});
 a.equal(r.runner.reason,'PAID_FRESH_MACRO_OLD_TAPE_GAP');a.equal(r.trail,null);
 for(const bad of [{...wave,now:now-1},{...wave,state:'UNAVAILABLE'},{...wave,frames:{'1h':h,'4h':{...f,event:'INVALIDATION'}}},{...wave,frames:{'1h':{...h,at:h.at-3600000},'4h':f}}]){
  a.equal(S.proposeTrailDecision(w,[],null,110,now,[],{wave:bad,hasGap:true}).runner.reason,'NET_OR_DATA_NOT_VERIFIED');
 }
 a.ok(E.transition(w,w.stop,null,{}).close,'hard stop remains binding even during outage');
});
test('closed native leg recognition needs two final acceptances; invalidation erases proof',()=>{
 const seq=[[101,104,100,103],[103,108,102,107],[107,107.5,104,105],[105,106,103,104],[104,109,104,108.5],[108.5,111,107,110],[110,112,102,102.5]];
 const step=900000,begin=1800000000000;
 const rows=seq.map(([open,high,low,close],i)=>({open,high,low,close,marketSymbol:symbol,marketTf:'15m',marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:begin+i*step,marketCloseTimeMs:begin+(i+1)*step-1,marketObservedAtMs:begin+(i+1)*step}));
 a.equal(M.acceptedLegs(rows.slice(0,5),begin),null);
 a.equal(M.acceptedLegs(rows.slice(0,6),begin).floor,103);
 a.equal(M.acceptedLegs(rows,begin),null);
 a.equal(M.closedTail(rows,symbol,'15m',begin+6*step).length,6);
 a.equal(M.closedTail(rows.filter((_,i)=>i!==4),symbol,'15m',begin+6*step).length,1);
});

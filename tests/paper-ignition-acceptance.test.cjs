'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {observeIgnitionAcceptance,applyIgnitionAcceptance,WAIT,WAIT_RETURN}=require('../cloud-worker/paper-ignition-acceptance');
const symbol='TESTUSDT',now=1800000000000,step=300000;
function bars({rising=false,returned=false,defended=false,buy=.45}={}){
 return Array.from({length:12},(_,i)=>{
  const t=now-(12-i)*step,prior=i<9;
  let o=prior?100:99,h=prior?105:102,l=prior?97:98,c=prior?101:100;
  if(returned&&i===9){o=104;h=107;l=101;c=106;}
  if(returned&&i===10){o=105;h=105;l=100;c=100.5;}
  if(returned&&i===11){o=100.5;h=102;l=defended?101:99;c=defended?102:100;}
  if(rising&&i===11){o=103;h=108;l=103;c=107;}
  const q=prior?100:65;
  return {marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'5m',marketTransport:'BINANCE_USDM_PUBLIC_WS',
    marketOpenTimeMs:t,marketCloseTimeMs:t+step-1,marketObservedAtMs:t+step,
    open:o,high:h,low:Math.min(o,l,c),close:c,quoteVolume:q,observedBuyQuote:q*buy};
 });
}
const micro={at:now,independent:false,box:{state:'NO_CROSS'},micro:{state:'SEM_CONFIRMACAO_1M'}};
const context={asOfMs:now,state:'IGNITION',structure:{'1m':'FALSE_BREAK','1h':'RANGE','4h':'RANGE'}};
const config={symbol,now,price:100,setup:'E2',rows:bars(),micro,context,enabled:true};
test('E2 weak untested range plus actual micro rejection is temporarily armed, never a generic taker veto',()=>{
 const r=observeIgnitionAcceptance(config);a.equal(r.defer,true);a.equal(r.reason,WAIT);a.equal(r.demand.samples,12);
 a.equal(observeIgnitionAcceptance({...config,setup:'E1'}),null);
 a.equal(observeIgnitionAcceptance({...config,enabled:false}).defer,false);
 a.equal(observeIgnitionAcceptance({...config,context:{...context,structure:{'1m':'RANGE'}}}).defer,false);
 a.equal(observeIgnitionAcceptance({...config,context:{...context,structure:{'1m':'UNAVAILABLE'}}}).defer,false);
 a.equal(observeIgnitionAcceptance({...config,rows:bars({rising:true}),price:107}).defer,false);
 a.equal(observeIgnitionAcceptance({...config,rows:bars({buy:.55})}).defer,false);
 a.equal(observeIgnitionAcceptance({...config,micro:{...micro,box:{state:'ABOVE'}}}).defer,false);
});
test('recovered independent base stays eligible except a repeated actual hard stop plus fresh rejection and weak five-minute demand',()=>{
 const independent={...micro,independent:true};
 const p={...config,setup:'E3',micro:independent};
 a.equal(observeIgnitionAcceptance(p).defer,false);
 const episode={symbol,asOfMs:now,priorPositionId:'P1',priorReason:'STOP LOSS',priorClosedMs:now-2*step,priorNetUsd:-.1};
 const reentry={kind:'HARD_STOP',status:'READY',route:'STOP_NEW_DEFENDED_BASE',sourcePositionId:'P1',confirmedMs:now-60000};
 a.equal(observeIgnitionAcceptance({...p,episode,reentry}).defer,true);
 a.equal(observeIgnitionAcceptance({...p,episode,reentry:{...reentry,sourcePositionId:'different'}}).defer,false);
 a.equal(observeIgnitionAcceptance({...p,episode,reentry:{...reentry,confirmedMs:now+1}}).defer,false);
});
test('E3 returned 5m test requires actual loss of its low and missing micro reacceptance; an independent recovery is not vetoed',()=>{
 const p={...config,setup:'E3',rows:bars({returned:true}),context:{...context,structure:{'1m':'RANGE'}}};
 const r=observeIgnitionAcceptance(p);a.equal(r.reason,WAIT_RETURN);a.equal(r.demand.testLost,true);a.equal(r.defer,true);
 a.equal(observeIgnitionAcceptance({...p,setup:'E2'}).defer,false);
 a.equal(observeIgnitionAcceptance({...p,micro:{...micro,independent:true}}).defer,false);
 a.equal(observeIgnitionAcceptance({...p,micro:{...micro,micro:{state:'ACIMA_TETO_1M'}}}).defer,false);
 a.equal(observeIgnitionAcceptance({...p,rows:bars({returned:true,defended:true}),price:104}).defer,false);
});
test('native tape requires exact contiguous observed final bars and the same symbol; no local gaps or future evidence can defer',()=>{
 for(const q of [bars().slice(1),bars().filter((_,i)=>i!==7),[...bars().slice(0,-1),{...bars().at(-1),marketObservedAtMs:now+1}],
 [...bars().slice(0,-1),{...bars().at(-1),marketSymbol:'OTHERUSDT'}],[...bars().slice(0,-1),{...bars().at(-1),observedBuyQuote:undefined}]])
  a.equal(observeIgnitionAcceptance({...config,rows:q}).state,'DATA_UNAVAILABLE');
 a.equal(observeIgnitionAcceptance({...config,micro:{...micro,at:now-1}}).defer,false);
});
test('paid wave with intact original structure and accepted observed liquidation context stay exempt',()=>{
 const episode={symbol,asOfMs:now,priorNetUsd:.5,floor:{state:'ORIGINAL_FLOOR_HELD_CLOSED'}};
 a.equal(observeIgnitionAcceptance({...config,episode,context:{...context,state:'SUSTAINED'}}).state,'EXEMPT_MATURE_WAVE');
 a.equal(observeIgnitionAcceptance({...config,context:{...context,liquidationWave:{symbol,asOfMs:now,accepted:true}}}).defer,false);
});
test('original selection and receipt are preserved; only a qualified PAPER order waits before the ledger',()=>{
 const receipt=observeIgnitionAcceptance(config);
 const original={signal:{entry:100},veto:null,radarEntry:{verdict:'APPROVED',plan:{valid:true,entry:100},structureAudit:{entryDecision:{approved:true,reason:'ORIGINAL'}}}};
 const r=applyIgnitionAcceptance(original,receipt);
 a.equal(r.signal,null);a.equal(r.veto,WAIT);a.equal(r.radarEntry.monitoringState,'ARMING');a.equal(r.radarEntry.structureAudit.entryDecision.approved,true);
 a.equal(r.radarEntry.structureAudit.entryDecision.reason,'ORIGINAL');a.equal(r.radarEntry.plan.valid,false);
 const other={signal:null,veto:'ORIGINAL_GATE',radarEntry:{structureAudit:{entryDecision:{executionVeto:'ORIGINAL_GATE'}}}};
 a.equal(applyIgnitionAcceptance(other,receipt).veto,'ORIGINAL_GATE');a.equal(other.radarEntry.structureAudit.entryDecision.executionVeto,'ORIGINAL_GATE');
});

'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {decideAdaptiveBe}=require('../cloud-worker/paper-adaptive-be');
const {reconcileExitCoverage}=require('../cloud-worker/paper-surf-gap');
const E=require('../js/strategy/paper-execution');
const t=Date.UTC(2026,11,24,12),M=60000,sym='TESTUSDT';
const w={source:'PAPER_CLOUD',symbol:sym,side:'LONG',entry:100,stop:95,initialStop:95,leverage:10,
  paperStructuralSurfVersion:2,surfPresetVersion:2,legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol:sym},
  paperAdaptiveBeVersion:1,paperAdaptiveBePaper:true,partialStage:0,stage:0,remaining:1,beLocked:false,
  beTriggerPrice:103.5,beTriggerRoePct:35,liq1:108,liq2:113,target:120,qtyInitial:10,partialTakePct:25};
const five={event:'ACCEPTED',expanding:true,close:103,lows:[96,98],support:{value:98,confirmedAt:t-M,at:t-3*M}};
const quarter={event:'RANGE',expanding:true,close:102,lows:[94,96]};
const positioning={native:{source:'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR',end:t-2*M,oiDeltaUnits:100,oiDeltaPct:1,lsrDeltaPct:0.5}};
const read=(changes={})=>decideAdaptiveBe({w,price:103.5,now:t,five,quarter,positioning,...changes});
test('only confirmed causal structural wave and actual fuel defer standalone BE, never widen risk or infer mandatory LSR direction',()=>{
 const d=read();a.equal(d.mode,'DEFER');a.ok(d.stop>w.stop&&d.stop<100.15);
 const r=E.step(w,103.5,null,{paperAdaptiveBeDecision:d});
 a.equal(r.beLocked,false);a.equal(r.stop,d.stop);a.equal(r.events[0].type,'BE_ADAPTIVE_DEFENDED');
 a.equal(read({quarter:{...quarter,lows:[96,94]}}).mode,'PROTECT');
 a.equal(read({five:{...five,event:'FALSE_BREAK'}}).mode,'PROTECT');
 a.equal(read({hasGap:true}).mode,'PROTECT');
 a.equal(read({positioning:{native:{...positioning.native,end:t+1}}}).mode,'PROTECT');
 a.equal(read({positioning:{native:{...positioning.native,end:t-21*M}}}).mode,'PROTECT');
 a.equal(read({positioning:{native:{...positioning.native,oiDeltaUnits:-1}}}).mode,'PROTECT');
 const sweep={symbol:sym,asOfMs:t,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:500,accepted:true};
 a.equal(read({positioning:null,liquidation:sweep}).mode,'DEFER');
});
test('latched deferral survives defended pullback, but actual structural failure and missing tape restore protection forward only',()=>{
 const d=read(),after={...w,stop:d.stop,paperAdaptiveBe:d};
 const weak={...five,expanding:false,event:'RANGE',close:100.8};
 const keep=read({w:after,price:101,now:t+M,five:weak,quarter:{...quarter,expanding:false},positioning:null});
 a.equal(keep.mode,'DEFER');
 const fail=read({w:after,price:101,now:t+M,five:{...weak,close:97},positioning:null});
 a.equal(fail.mode,'PROTECT');
 const result=E.step(after,101,null,{paperAdaptiveBeDecision:fail});a.equal(result.beLocked,true);a.ok(result.stop>100);
 const gap=read({w:after,price:101,now:t+M,hasGap:true,positioning:null});
 a.equal(gap.mode,'PROTECT');a.equal(E.step(after,101,null,{paperAdaptiveBeDecision:gap}).beLocked,true);
 // Cannot claim an exit at break-even if price is already below it.
 const below=read({w:after,price:99,now:t+M,hasGap:true,positioning:null});
 const r=E.step(after,99,null,{paperAdaptiveBeDecision:below});a.equal(r.beLocked,false);a.equal(r.stop,after.stop);
 a.equal(E.step(after,after.stop,null,{paperAdaptiveBeDecision:keep}).close,'STOP LOSS');
});
test('existing plans, disabled adaptive policy, invalid decision and first real partial keep original execution',()=>{
 const d=read();
 for(const x of [{...w,paperAdaptiveBeVersion:undefined},{...w,paperAdaptiveBePaper:false}]){
  const r=E.step(x,103.5,null,{paperAdaptiveBeDecision:d});a.equal(r.beLocked,true);
 }
 const bad={...d,stop:94};
 a.equal(E.step(w,103.5,null,{paperAdaptiveBeDecision:bad}).beLocked,true);
 const partial=E.step({...w,stop:d.stop,paperAdaptiveBe:d},108,null,{paperAdaptiveBeDecision:{...d,price:108}});
 a.equal(partial.stage,1);a.equal(partial.beLocked,true);a.ok(partial.events.some(x=>x.type==='LIQ1'));
});
function final(open,s=sym,received=open+M+100){return {marketSource:'BINANCE_USDM',marketSymbol:s,marketTf:'1m',marketOpenTimeMs:open,marketCloseTimeMs:open+M-1,marketObservedAtMs:received,open:100,high:105,low:99,close:101};}
test('missing historical minute remains recorded after execution cursor advances; recovery verifies data only',()=>{
 const p={symbol:sym,openedSec:t/1000-61,paperSurfOpenedAt:t-M,paperSurfClosedThrough:t};
 const at=t+3*M+500;
 const one=final(t),three=final(t+2*M);
 // One internal hole even with a fresh final bar and current quote.
 const gap=reconcileExitCoverage(p,{closed:[three]},[one,three],at);
 a.equal(gap.state,'HISTORY_GAP');a.equal(gap.unresolvedFromMs,t+M);
 const progressed={...p,paperSurfClosedThrough:t+3*M,paperSurfCoverage:gap};
 const next=reconcileExitCoverage(progressed,{closed:[three]},[one,three],at+100);
 a.equal(next.state,'HISTORY_GAP');a.equal(next.unresolvedFromMs,t+M);
 const wrong=final(t+M,'OTHERUSDT');const future=final(t+M,sym,at+2000);
 a.equal(reconcileExitCoverage(progressed,{closed:[]},[one,three,wrong,future],at).state,'HISTORY_GAP');
 const recovered=reconcileExitCoverage(progressed,{closed:[three]},[one,three,final(t+M)],at+300);
 a.equal(recovered.state,'RECOVERED_OBSERVATION_ONLY');a.equal(recovered.observedRecoveryCount,1);
 a.equal(recovered.unresolvedFromMs,undefined);a.equal(progressed.paperSurfClosedThrough,t+3*M);
});
test('observed bars bypassed by the execution cursor are not falsely identified as fills, and RTDB-normalized receipt is stable',()=>{
 const p={symbol:sym,openedSec:t/1000-61,paperSurfOpenedAt:t-M,paperSurfClosedThrough:t};
 const at=t+3*M+500,rows=[final(t),final(t+M),final(t+2*M)];
 const r=reconcileExitCoverage(p,{closed:[rows[2]]},rows,at);
 a.equal(r.state,'RECOVERED_OBSERVATION_ONLY');a.deepEqual(r.bypassed,{from:t,through:t+M});
 const later={...p,paperSurfClosedThrough:t+3*M,paperSurfCoverage:r};
 a.strictEqual(reconcileExitCoverage(later,{closed:[rows[2]]},rows,at+100),r);
});

test('official net contract units may confirm fuel independently of unavailable LSR, but raw eAssets OI never can',()=>{
 a.equal(read({positioning:{native:{...positioning.native,source:'BINANCE_USDM_OI_CONTRACTS',lsrDeltaPct:null}}}).mode,'DEFER');
 a.equal(read({positioning:{eassets:{source:'EASSETS_OBSERVED_NOT_CONTRACT_UNITS',oiChange:'UP',oiWindow:{changePct:20},lsrTrend:'DOWN'}}}).mode,'PROTECT');
});
test('higher frame and native fuel review is observational, not a new authorization to delay BE',()=>{
 const hour={event:'ACCEPTED',expanding:true,lows:[88,90],support:{value:90,confirmedAt:t-M},at:t-M};
 const d=read({hour,positioning:null});a.equal(d.mode,'PROTECT');a.equal(d.review.mode,'SHADOW_ONLY');
 a.equal(d.review.hour.support.value,90);a.equal(d.review.nativeFuelStatus,'NATIVE_OI_UNAVAILABLE');
 a.equal(E.step(w,103.5,null,{paperAdaptiveBeDecision:d}).beLocked,true);
 const down=read({hour,positioning:{native:{...positioning.native,oiDeltaUnits:-1}}});
 a.equal(down.review.nativeFuelStatus,'NATIVE_OI_NON_POSITIVE');a.equal(down.mode,'PROTECT');
});

test('funded partial support uses only a confirmed native minute pivot visible at the fill',()=>{
 const {readFundedLotSupport}=require('../cloud-worker/paper-adaptive-be');
 const pos={...w,paperFundedLotVersion:1,paperFundedLotPaper:true,openedSec:t/1000-20*60};
 const lows=[97,96,95,94,95,96,97,98];
 const rows=lows.map((low,i)=>{const at=t-(lows.length-i)*M;return {marketSource:'BINANCE_USDM',marketSymbol:sym,
  marketTf:'1m',marketOpenTimeMs:at,marketCloseTimeMs:at+M-1,marketObservedAtMs:at+M,
  open:low+1,high:low+3,low,close:low+2}});
 const stream={closedWindow:()=>rows};
 const d=readFundedLotSupport({w:pos,stream,price:108,now:t});
 a.equal(d.support.value,94);a.equal(d.support.confirmedAt,t-2*M);
 a.equal(readFundedLotSupport({w:pos,stream,price:108,now:t,hasGap:true}),null);
 a.equal(readFundedLotSupport({w:pos,stream,price:113,now:t}),null);
 a.equal(readFundedLotSupport({w:pos,stream,price:108,now:t-1}),null);
 a.equal(readFundedLotSupport({w:{...pos,openedSec:t/1000-100},stream,price:108,now:t}),null);
 a.equal(readFundedLotSupport({w:pos,stream:{closedWindow:()=>rows.slice(1)},price:108,now:t}),null);
 a.equal(readFundedLotSupport({w:pos,stream:{closedWindow:()=>rows.map(b=>({...b,marketSymbol:'OTHERUSDT'}))},price:108,now:t}),null);
});

'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {confirmHardStop5m,gateAfterBe}=require('../cloud-worker/paper-reentry-watch');
const W=300000,T=Date.UTC(2026,0,1,12,0),symbol='TESTUSDT';
const obs={kind:'HARD_STOP',status:'READY',symbol,closedMs:T-2*W-1000,floor:100,level:110,
  defendedLow:98,structuralStop:97,price:102,confirmedMs:T-60000};
function row(t,o,h,l,c){return {time:t/1000,marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:'5m',
  marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:t,marketCloseTimeMs:t+W-1,marketObservedAtMs:t+W,
  open:o,high:h,low:l,close:c};}
const now=T+1000;
test('hard-stop waits for a final 5m close to reclaim invalidation, preserving rapid 1m trigger after it',()=>{
 const good=row(T-W,99,105,98,101);
 const out=confirmHardStop5m(obs,symbol,[good],now);
 assert.equal(out.status,'READY');assert.equal(out.reentryStructure.state,'OLD_FLOOR_RECLAIMED');
 const below=row(T-W,98,101,97,99);
 assert.equal(confirmHardStop5m(obs,symbol,[below],now).status,'WAIT_5M_STRUCTURE');
 assert.equal(gateAfterBe({allowed:true},confirmHardStop5m(obs,symbol,[below],now)).allowed,false);
});
test('a real new lower base can qualify if 5m structure and its actual stop are defended',()=>{
 const a=row(T-3*W,98,99,96,98),b=row(T-2*W,98,99,94,96),c=row(T-W,96,99.8,95,99.5);
 const lower={...obs,price:99.6,defendedLow:94,structuralStop:93.8,closedMs:T-3*W+1000};
 assert.equal(confirmHardStop5m(lower,symbol,[a,b,c],now).reentryStructure.state,'NEW_5M_DEFENDED_BASE');
 assert.equal(confirmHardStop5m({...lower,structuralStop:95},symbol,[a,b,c],now).status,'WAIT_5M_STRUCTURE');
});
test('no stale, wrong-contract, forming or future candle can confirm; 0x0 and other watches unchanged',()=>{
 const good=row(T-W,99,105,98,101);
 assert.equal(confirmHardStop5m(obs,symbol,[{...good,marketSymbol:'OTHERUSDT'}],now).status,'WAIT_USDM_5M');
 assert.equal(confirmHardStop5m(obs,symbol,[{...good,marketObservedAtMs:now+1}],now).status,'WAIT_USDM_5M');
 assert.equal(confirmHardStop5m({...obs,closedMs:T},symbol,[good],now).status,'WAIT_5M_STRUCTURE');
 const be={...obs,kind:'BE'};assert.equal(confirmHardStop5m(be,symbol,[],now),be);
 const waiting={...obs,status:'WAIT_FRESH_BREAK'};assert.equal(confirmHardStop5m(waiting,symbol,[],now),waiting);
 assert.equal(confirmHardStop5m(null,symbol,[],now),null);
});

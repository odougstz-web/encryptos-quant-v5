'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {assessRunnerTrail}=require('../js/strategy/paper-runner-shadow.js');

const END=18000;
const bar=(time,open,high,low,close)=>Object.freeze({
  symbol:'TESTUSDT',tf:'15m',marketSource:'BINANCE_USDM',time,
  closeTimeMs:(time+900)*1000-1,closed:true,open,high,low,close
});
function fixture(side='LONG'){
  const reflect=x=>side==='LONG'?x:200-x;
  const make=(t,o,h,l,c)=>bar(t,reflect(o),reflect(side==='LONG'?h:l),reflect(side==='LONG'?l:h),reflect(c));
  return {
    asOfSec:END,
    position:{symbol:'TESTUSDT',side,status:'OPEN',partialStage:2,beLocked:true,entry:100,stop:reflect(105),
      qtyInitial:100,qtyOpen:50,partials:[
        {type:'LIQ1',qty:25,confirmedAtSec:END-2000},
        {type:'LIQ2',qty:25,confirmedAtSec:END-1000}
      ]},
    candles:[make(END-1800,109,112,107,111),make(END-900,111,115,109,114)]
  };
}
for(const [side,stop] of [['LONG',107],['SHORT',93]])test(side+' tightens only surviving runner, no mutation',()=>{
  const args=fixture(side),before=JSON.stringify(args);
  args.position.partials.forEach(Object.freeze);
  Object.freeze(args.position.partials);Object.freeze(args.position);Object.freeze(args.candles);
  const out=assessRunnerTrail(args);
  assert.equal(out.mode,'SHADOW_ONLY');assert.equal(out.status,'PROPOSED');
  assert.equal(out.candidateStop,stop);assert.equal(out.effectiveFromSec,END);assert.equal(out.runnerQty,50);
  assert.equal(JSON.stringify(args),before);
});
test('LiQ stage flags, then actual legs and residual must reconcile',()=>{
  const x=fixture();
  for(const y of [{partialStage:1},{status:'CLOSED'},{qtyOpen:0},{beLocked:false}])
    assert.equal(assessRunnerTrail({...x,position:{...x.position,...y}}).status,'HOLD');
  x.position.partials[1].qty=0;
  assert.equal(assessRunnerTrail(x).reason,'LIQ2_RECEIPTS_NOT_VERIFIED');
  x.position.partials[1].qty=24;
  assert.equal(assessRunnerTrail(x).reason,'LIQ2_RECEIPTS_NOT_VERIFIED');
  x.position.partials[1].qty=25;
  x.position.partials[1].confirmedAtSec=END+1;
  assert.equal(assessRunnerTrail(x).reason,'LIQ2_RECEIPTS_NOT_VERIFIED');
  x.position.partials[1].confirmedAtSec=END;
  assert.equal(assessRunnerTrail(x).reason,'WAIT_CLOSED_BAR_AFTER_LIQ2');
});
test('future wick cannot affect the proposal; late observation waits for next untouched candle',()=>{
  const x=fixture();x.candles.push(bar(END,108,500,1,498));x.asOfSec=END+1;
  const out=assessRunnerTrail(x);
  assert.equal(out.confirmedCloseSec,END);assert.equal(out.candidateStop,107);assert.equal(out.effectiveFromSec,END+900);
  x.asOfSec=END+900;
  assert.equal(assessRunnerTrail(x).reason,'NO_DIRECTIONAL_STRUCTURE');
});
test('unavailable, stale, duplicate, wrong source/contract or open 15m pair stays unverified',()=>{
  const x=fixture(),[a,b]=x.candles;
  for(const candles of [[a],[a,b,b],[a,{...b,closed:false}],[a,{...b,closeTimeMs:b.closeTimeMs+1}],
    [a,{...b,symbol:'OTHERUSDT'}],[a,{...b,tf:'5m'}],[a,{...b,marketSource:'BINANCE_SPOT'}]])
    assert.equal(assessRunnerTrail({...x,candles}).status,'INSUFFICIENT_DATA');
});
test('never loosens stop or tightens without directional confirmation',()=>{
  for(const side of ['LONG','SHORT']){
    const x=fixture(side);x.position.stop=side==='LONG'?107:93;
    assert.equal(assessRunnerTrail(x).reason,'NO_STOP_IMPROVEMENT');
    x.position.stop=side==='LONG'?109:91;
    assert.equal(assessRunnerTrail(x).reason,'NO_STOP_IMPROVEMENT');
  }
  const x=fixture();x.candles[1]=bar(END-900,111,115,106,114);
  assert.equal(assessRunnerTrail(x).reason,'NO_DIRECTIONAL_STRUCTURE');
});

'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {evaluateEntryShadow:run}=require('../js/strategy/paper-entry-shadow');
const end=1800000, asOfSec=end+20, symbol='SAMPLEUSDT';
const bar=(c,time,step)=>({time,closeSec:time+step,open:c-.05,close:c,high:c+.12,low:c-.12});
const mapRows=(centers,step)=>centers.map((c,i)=>bar(c,end-(centers.length-i)*step,step));
const mirror=rows=>rows.map(b=>({...b,open:220-b.open,close:220-b.close,high:220-b.low,low:220-b.high}));
const snap=(candles,tf)=>({candles,tf,symbol,source:'BINANCE_USDM',observedAtSec:end+5,completeThroughSec:end});
const rails=(side,strategy,entryTf)=>({
  symbol,side,strategy,entryTf,triggerCloseSec:end,observedAtSec:end+8,
  phase:true,flow:true,risk:true,corridor:true,eligibility:true
});
function e2(side) {
  let rows=mapRows([...Array(28).fill(104.80),105.5,105.42,105.35,105.20],300);
  Object.assign(rows.at(-1),{open:104.98,low:104.90,close:105.10,high:105.22});
  return {symbol,side,strategy:'E2',entryTf:'5m',asOfSec,entryCandles:snap(side==='SHORT'?mirror(rows):rows,'5m'),
    guards:rails(side,'E2','5m')};
}
function e3(side,entryTf) {
  let centers=Array(36).fill(102);
  [100.9,101.6,102.2,104,103,102.1,100.5,99,100.9,102.9,106].forEach((n,i)=>centers[16+i]=n);
  for(let k=27;k<35;k++) centers[k]=106.65+.12*(k%2);
  centers[35]=107;
  let macro=mapRows(centers,900);
  Object.assign(macro.at(-1),{open:106.70,low:106.65,close:107,high:107.08});
  let rows=entryTf==='15m'?macro.slice(-32):mapRows([...Array(23).fill(105.4),...Array.from({length:8},(_,i)=>106.65+.12*(i%2)),107],300);
  Object.assign(rows.at(-1),{open:106.70,low:106.65,close:107,high:107.08});
  if(side==='SHORT') {rows=mirror(rows);macro=mirror(macro);}
  return {symbol,side,strategy:'E3',entryTf,asOfSec,entryCandles:snap(rows,entryTf),
    macro15m:snap(macro,'15m'),guards:rails(side,'E3',entryTf)};
}
const clone=x=>JSON.parse(JSON.stringify(x));
for(const side of ['LONG','SHORT']) {
  test('E2 '+side+' proves prior breakout and bounded level defense',()=>{
    const x=e2(side), y=run(x);
    assert.equal(y.status,'OBSERVE',JSON.stringify(y));
    assert.ok(y.structure.proof.takeoverCloseSec<y.structure.proof.triggerCloseSec);
    assert.ok(y.structure.proof.boxId.includes(symbol));
    const bad=clone(x), b=bad.entryCandles.candles.at(-1);
    if(side==='LONG')b.low=98;else b.high=122;
    assert.equal(run(bad).reason,'E2_DEFENDED_LEVEL_LOST');
  });
  for(const tf of ['5m','15m']) test('E3 '+side+' '+tf+' needs ordered 15m pivot and distinct compact box',()=>{
    const x=e3(side,tf), y=run(x);
    assert.equal(y.status,'OBSERVE',JSON.stringify(y));
    assert.ok(y.structure.proof.takeoverCloseSec<=y.structure.proof.anchorStartSec);
    assert.ok(y.structure.proof.anchorEndSec<y.structure.proof.triggerCloseSec);
    assert.notEqual(y.structure.proof.impulseId,y.structure.proof.boxId);
    const flat=clone(x);
    flat.macro15m.candles=flat.macro15m.candles.map(b=>bar(106.7,b.time,900));
    if(tf==='15m')flat.entryCandles.candles=flat.macro15m.candles.slice(-32);
    assert.notEqual(run(flat).status,'OBSERVE');
  });
}
test('closed windows fail closed on gaps, foreign symbol, spot, stale, and future provenance',()=>{
  const cases=[
    x=>x.entryCandles.candles.splice(12,1),
    x=>{x.entryCandles.candles[12].symbol='OTHERUSDT';},
    x=>{x.entryCandles.source='BINANCE_SPOT';},
    x=>{x.entryCandles.observedAtSec=asOfSec+1;},
    x=>{x.entryCandles.completeThroughSec=end-300;},
    x=>{x.entryCandles.candles[0].closeSec+=1;},
    x=>{x.macro15m.tf='5m';}
  ];
  for(const mutate of cases){const x=e3('LONG','5m');mutate(x);assert.equal(run(x).status,'PENDING');}
});
test('open/future entry or macro bars do not change decision; does not mutate snapshots',()=>{
  const x=e3('SHORT','5m'), original=clone(x), y=run(x);
  assert.deepEqual(x,original);
  const future=clone(x);
  future.entryCandles.candles.push(bar(155,end,300));
  future.macro15m.candles.push(bar(155,end,900));
  assert.deepEqual(run(future),y);
});
test('phase/flow/risk/corridor/eligibility remain separate and mandatory for observation',()=>{
  const x=e2('LONG');
  for(const guard of ['phase','flow','risk','corridor','eligibility']) {
    const y=run({...x,guards:{...x.guards,[guard]:false}});
    assert.equal(y.status,'REJECT');assert.equal(y.structure.state,'PROVEN');
    assert.equal(y.reason,'BASELINE_GUARD_REJECT_'+guard.toUpperCase());
  }
  assert.equal(run({...x,guards:{...x.guards,triggerCloseSec:end-300}}).status,'PENDING');
  const z=run({...x,guards:{...x.guards,flow:undefined}});
  assert.equal(z.status,'PENDING');assert.equal(z.guardStates.flow,'UNKNOWN');
  assert.equal(Object.hasOwn(z,'approved'),false);
});
test('E1 forwards only correctly scoped baseline; never supplies a new entry',()=>{
  const x={...e2('SHORT'),strategy:'E1'};
  const y=run({...x,baseline:{...rails('SHORT','E1','5m'),verdict:'VETOED',reason:'PHASE'}});
  assert.equal(y.status,'OBSERVE');assert.equal(y.baseline.verdict,'VETOED');
  assert.equal(y.structure,undefined);
  assert.equal(run({...x,baseline:{...rails('SHORT','E1','15m'),verdict:'VETOED'}}).status,'PENDING');
});


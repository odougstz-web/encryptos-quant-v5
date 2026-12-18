'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {observedBuy,inspect,closedQuarters} = require('../js/strategy/liquidity-watch.js');

function sequence(last={}) {
  const rows=Array.from({length:20},(_,i)=>({
    time:(i+1)*900,open:101,high:102,low:100,close:101,observedBuyQuote:50,volume:100
  }));
  Object.assign(rows[18],{low:99,high:101,close:100.4,observedBuyQuote:30});
  Object.assign(rows[19],{open:100.5,close:101.5,observedBuyQuote:65},last);
  return rows;
}
function run(bars,options={}) {
  return inspect(bars,{tf:'15m',side:'LONG',asOfSec:bars.at(-1).time+900,minTakerRatio:1.15,...options});
}

test('sweep, pressure and recovery are observations, not approval',()=>{
  const bars=sequence();
  assert.equal(run(bars.slice(0,-1)).state,'WATCH_SWEEP');
  assert.equal(run(sequence({observedBuyQuote:51})).state,'WAIT_FLOW');
  const result=run(bars);
  assert.equal(result.state,'RECLAIM');
  assert.equal(result.swept,true);
  assert.equal(result.approved,undefined);
  assert.equal(run(bars,{side:'SHORT'}),null);
  bars.push({...bars.at(-1),time:18900});
  assert.equal(run(bars).state,'IDLE');
});

test('breakdown invalidates, excessive distance requests pullback',()=>{
  assert.equal(run(sequence({low:97,close:98,observedBuyQuote:50})).state,'INVALIDATED');
  assert.equal(run(sequence({high:112,close:111})).state,'WAIT_PULLBACK');
});

test('no flow proxy, no spot data, no stale, open or missing candle',()=>{
  const k=Array(11); k[7]='100'; k[10]='0';
  assert.equal(observedBuy(k,true),0);
  assert.equal(observedBuy(k,false),null);
  for(const raw of [null,undefined,'',' ',101,-1]) {
    k[10]=raw;
    assert.equal(observedBuy(k,true),null);
  }
  assert.equal(run(sequence({observedBuyQuote:null,takerBuyVol:70})).state,'NO_DATA');
  assert.equal(run(sequence(),{asOfSec:18001}).state,'NO_DATA');
  assert.equal(run(sequence(),{asOfSec:19800}).state,'NO_DATA');
  const gap=sequence();gap.splice(15,1);
  assert.equal(run(gap).state,'NO_DATA');
});

test('5m aggregation reproduces 15m evidence and ignores future candles',()=>{
  const quarters=sequence();
  const pieces=quarters.flatMap(b=>[0,300,600].map(offset=>({...b,time:b.time+offset,
    volume:b.volume/3,observedBuyQuote:b.observedBuyQuote/3})));
  pieces.push({...pieces.at(-1),high:9999,time:18900});
  assert.deepEqual(run(closedQuarters(pieces,'5m',18900)),run(quarters));
  pieces.splice(53,1);
  assert.deepEqual(closedQuarters(pieces,'5m',18900),[]);
});

test('a recuperação não supera veto, OI ausente, falta de corredor ou mediana fraca',()=>{
  const {confluence} = require('../js/strategy/liquidity-watch.js');
  const watch=run(sequence());
  const agents=Array.from({length:12},(_,i)=>({id:'A'+(i+1),vote:'OK'}));
  const base={verdict:'APPROVED',trigger:true,agents,oiTrend5m:1,lsr5m:0.8,tradesRatio:1.4};
  assert.equal(confluence(watch,base),true);
  for(const diff of [{verdict:'VETOED'},{oiTrend5m:null},{lsr5m:null},{tradesRatio:1},{trigger:false}]){
    assert.equal(confluence(watch,{...base,...diff}),false);
  }
  agents[5].vote='WAIT';
  assert.equal(confluence(watch,base),false);
  agents[5].vote='OK';
  agents[11].vote='VETO';
  assert.equal(confluence(watch,base),false);
});

test('real 5m tape survives an available but unusable 15m snapshot', () => {
  const {selectFlowContext} = require('../js/strategy/liquidity-watch.js');
  const base = sequence();
  const five = base.flatMap(b => [0,300,600].map(offset => ({...b,time:b.time+offset,
    volume:b.volume/3,observedBuyQuote:b.observedBuyQuote/3})));
  const proxy = base.map(b => ({...b,observedBuyQuote:null,takerBuyVol:70}));
  const selected = selectFlowContext([{tf:'15m',bars:proxy},{tf:'5m',bars:five}],18900);
  assert.equal(selected.tf, '5m');
  assert.equal(run(selected.bars).state, 'RECLAIM');
  assert.equal(selectFlowContext([{tf:'15m',bars:proxy}],18900).reason,'MISSING_OBSERVED_FLOW');
  assert.equal(selectFlowContext([{tf:'5m',bars:five.slice(0,-1)}],18900).reason,'MISSING_CLOSED_BARS');
  assert.equal(selectFlowContext([{tf:'1h',bars:base}],18900).reason,'NO_COMPATIBLE_SERIES');
});

test('raw perp quote flow cannot be attached to a still-open or previously cached live candle', () => {
  const {observedPerpBar} = require('../js/strategy/liquidity-watch.js');
  const k = [900000,'100','102','99','101','1',1799999,'100','20','0.8','80'];
  assert.equal(observedPerpBar(k,1799999),null);
  assert.equal(observedPerpBar(k,1800000).observedBuyQuote,80);
  k[10]=''; assert.equal(observedPerpBar(k,1800000),null);
});

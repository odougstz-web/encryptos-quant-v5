const { test } = require('node:test');
const assert = require('node:assert/strict');
const { markersFor, eventsForSymbol } = require('../js/ui/chart-paper-entries.js');

const time = 1797742500;
const options = { symbol:'APRUSDT', tf:'5m', market:'BINANCE_USDM',
  candles:[{time:time-300},{time},{time:time+300}], now:(time+600)*1000 };
const sample = (id, overrides={}) => ({id, row:{
  id, symbol:options.symbol, side:'LONG', source:'PAPER_CLOUD', status:'OPEN',
  entry:0.02208, openedAt:(time+59)*1000, ...overrides
}});

test('Paper entries use the confirmed fill and correct candle for both sides', () => {
  const marks = markersFor([sample('b'), sample('s',{status:'CLOSED',side:'SHORT',
    source:'PAPER_TERMINAL',openedAt:null,openedSec:time+301,entry:0.024}), sample('b')],options);
  assert.deepEqual(marks.map(({time,shape,text})=>[time,shape,text]), [
    [time,'arrowUp','B Paper · $0.02208'], [time+300,'arrowDown','S Paper · $0.024']
  ]);
  const start15 = Math.floor(time/900)*900;
  assert.equal(markersFor([sample('b')],{...options,tf:'15m',candles:[{time:start15}]}).at(0).time,start15);
});

test('Paper never plots signals, legacy/synthetic, future or missing candles, spot or unrelated coins', () => {
  const variants = [
    {status:'RESERVED'}, {source:'TOP_3_CLOUD'}, {symbol:'BTCUSDT'}, {legacy:true},
    {openedAt:(time+601)*1000}, {openedAt:(time-301)*1000}, {entry:0}, {id:'unmatched'}
  ];
  assert.deepEqual(markersFor(variants.map((x,i)=>sample('p'+i,x)), options),[]);
  assert.deepEqual(markersFor([sample('p')],{...options,candles:[{time:time-300},{time:time+300}]}),[]);
  assert.deepEqual(markersFor([sample('p')],{...options,market:'BINANCE_SPOT'}),[]);
});

test('use bounded unique canonical ids from selected coin, including recent closed rows', () => {
  const ev = (positionId, other={})=>({positionId,type:'OPENED',symbol:'APRUSDT',source:'PAPER_RADAR',at:2,...other});
  assert.deepEqual(eventsForSymbol({
    1:ev('first'), 2:ev('first',{type:'CLOSED',at:4}), 3:ev('second',{at:1}),
    4:ev('pre',{type:'RESERVED'}), 5:ev('wrong',{symbol:'BTCUSDT'}), 6:ev('../invalid')
  },'APRUSDT'), ['first','second']);
  assert.equal(eventsForSymbol(Array.from({length:50},(_,i)=>ev('id'+i)), 'APRUSDT').length,24);
});

test('An open or closing entry line is exact and independent of visible candle; closed leaves only its arrow', () => {
  const { activeLinesFor } = require('../js/ui/chart-paper-entries.js');
  const entries = [sample('live'),sample('exit-in-flight',{status:'CLOSING',side:'SHORT',entry:0.02209}),
    sample('closed',{status:'CLOSED'}),sample('unconfirmed',{status:'RESERVED'})];
  const lines = activeLinesFor(entries,{...options,candles:[]});
  assert.deepEqual(lines,[
    {id:'live',price:0.02208,color:'#00ff88',title:'LONG PAPER'},
    {id:'exit-in-flight',price:0.02209,color:'#ff4769',title:'SHORT PAPER'}
  ]);
  assert.deepEqual(activeLinesFor(entries,{...options, market:'BINANCE_SPOT'}),[]);
  assert.deepEqual(markersFor([entries[2]],options).map(m=>m.id), ['paper-entry:closed']);
});

test('line renderer preserves unchanged lines and drops them on close, symbol switch, or hide', () => {
  const { createLineRenderer, activeLinesFor } = require('../js/ui/chart-paper-entries.js');
  const calls = [];
  const series = {
    createPriceLine: opts => (calls.push(['add',opts]),opts),
    removePriceLine: opts => calls.push(['remove',opts])
  };
  const line = activeLinesFor([sample('p')],options);
  const render = createLineRenderer();
  render(series,line);
  render(series,line);
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].price, 0.02208);
  assert.equal(calls[0][1].axisLabelVisible,true);
  assert.equal(calls[0][1].title,'LONG PAPER');
  render(series,activeLinesFor([sample('p',{status:'CLOSED'})],options));
  assert.equal(calls[1][0],'remove');
  render(series,line);
  render(null,[]);
  assert.deepEqual(calls.map(c=>c[0]), ['add','remove','add','remove']);
});

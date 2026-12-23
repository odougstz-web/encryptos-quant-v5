'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {diagonal,validDiagonal}=require('../cloud-worker/paper-diagonal');
const symbol='SKYAIUSDT';
// Real 5m prefix, synthetic 1m paths for controlled counterfactuals.
const history=require('./fixtures/skyai-fast-ltb-20261221.json')['5m'].slice(0,58)
  .map(([t,open,high,low,close,end])=>({marketOpenTimeMs:t,marketCloseTimeMs:end,
    marketObservedAtMs:end+2,open,high,low,close}));
const bar=history.at(-1).marketCloseTimeMs+1;
function check(closes,price=.0455,delay=2000,source='BINANCE_USDM'){
  const now=bar+60000*closes.length+delay;
  const stream={closedWindow:()=>closes.map((close,i)=>({
    marketSymbol:symbol,marketSource:source,marketTf:'1m',marketTransport:'BINANCE_USDM_PUBLIC_WS',
    marketOpenTimeMs:bar+i*60000,marketCloseTimeMs:bar+(i+1)*60000-1,
    marketObservedAtMs:bar+(i+1)*60000+5,open:.04472,high:.046,low:.044,close}))};
  return diagonal({rows:[...history,{marketObservedAtMs:now,close:price}],now,symbol,stream});
}
test('first 1m close above the chart diagonal below 12-bar resistance',()=>{
  const {event}=check([.0454]);
  assert.ok(event.ceiling<.0454&&.0454<Math.max(...history.slice(-12).map(b=>b.high)));
  for(const setup of ['E1','E3']){
    const r={tf:'5m',setup,price:.0455,observedMs:bar+62000};
    assert.ok(validDiagonal(event,r));
    assert.ok(!validDiagonal({...event,p2:event.p2*1.01},r));
  }
});
test('wick, chase, reversal, expiry and foreign data',()=>{
  assert.equal(check([.045]).state,'LTB_APENAS_PAVIO');
  assert.equal(check([.0454,.0455]).state,'LTB_JA_ROMPIDA');
  assert.equal(check([.0454],.045).state,'LTB_DEVOLVIDA');
  assert.equal(check([.0454],.0455,45000).state,'LTB_EXPIRADA');
  assert.equal(check([.0454],.0455,100,'SPOT').state,'LTB_FALTA_1M');
  assert.ok(check([.045,.0454]).event);
});

test('historical POWER diagonal anticipates horizontal ceiling, SKYAI demonstrates false breakout risk',()=>{
  const {checkFastLtb}=require('../cloud-worker/paper-fast-ltb');
  const fixtures=require('./fixtures/paper-diagonal-20261222-usdm.json');
  for(const [symbol,f] of Object.entries(fixtures)){
    const row=(tf,[start,open,high,low,close,end])=>({
      time:start/1000,marketSymbol:symbol,marketSource:'BINANCE_USDM',marketTf:tf,
      marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:start,marketCloseTimeMs:end,
      marketObservedAtMs:end+3,open,high,low,close});
    const five=f['5m'].map(x=>row('5m',x)),one=f['1m'].map(x=>row('1m',x));
    const closed=one.filter(x=>x.marketCloseTimeMs<f.crossMs),price=closed.at(-1).close;
    // The last completed 1m close is a quote proxy, not an observed fill.
    // The historical publication delay is modeled, not known WS latency.
    const now=f.crossMs+2000,stream={closedWindow:(_,tf,n)=>(tf==='1m'?closed:five).slice(-n)};
    const actual=diagonal({rows:[...five,{marketObservedAtMs:now-100,close:price}],
      symbol,stream,now});
    assert.equal(actual.state,'LTB_CONFIRMADA');
    assert.equal(checkFastLtb({symbol,tf:'5m',stream,now,livePrice:price}).event,null);
    assert.ok(price<Math.max(...five.slice(-12).map(x=>x.high)));
    const future=one.filter(x=>x.marketOpenTimeMs>=f.crossMs);
    if(symbol==='POWERUSDT'){
      assert.equal(price,.15249);
      assert.ok(Math.max(...future.map(x=>x.high))/price>1.019);
    }else{
      assert.equal(price,.11321);
      assert.ok(Math.min(...future.map(x=>x.low))/price<.972);
    }
  }
});

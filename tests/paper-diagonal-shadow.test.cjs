'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {observeDiagonal,recordDiagonalQuarters}=require('../cloud-worker/paper-diagonal-shadow');
const symbol='SKYAIUSDT';
const history=require('./fixtures/skyai-fast-ltb-20261221.json')['5m'].slice(0,58)
 .map(([t,open,high,low,close,end])=>({marketSymbol:symbol,marketSource:'BINANCE_USDM',marketTf:'5m',
 marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:t,marketCloseTimeMs:end,marketObservedAtMs:end+2,open,high,low,close}));
const bar=history.at(-1).marketCloseTimeMs+1;
function check(closes,price=.0455,delay=2000,source='BINANCE_USDM',rows=history){
 const now=bar+60000*closes.length+delay;
 const stream={closedWindow:()=>closes.map((close,i)=>({marketSymbol:symbol,marketSource:source,marketTf:'1m',marketTransport:'BINANCE_USDM_PUBLIC_WS',
 marketOpenTimeMs:bar+i*60000,marketCloseTimeMs:bar+(i+1)*60000-1,marketObservedAtMs:bar+(i+1)*60000+5,open:.04472,high:.046,low:.044,close}))};
 return observeDiagonal({rows:[...rows,{marketObservedAtMs:now,close:price}],stream,symbol,now});
}
test('diagonal is measured with final native closes and never an entry approval',()=>{
 const x=check([.0454]);assert.equal(x.state,'LTB_CONFIRMADA');assert.equal(x.mode,'SHADOW_ONLY');assert.ok(x.eventKey);
 assert.ok(x.event.ceiling<.0454&&.0454<Math.max(...history.slice(-12).map(b=>b.high)));
 assert.equal(check([.045]).state,'LTB_APENAS_PAVIO');
 assert.equal(check([.0454,.0455]).state,'LTB_JA_ROMPIDA');
 assert.equal(check([.0454],.045).state,'LTB_DEVOLVIDA');
 assert.equal(check([.0454],.0455,45000).state,'LTB_EXPIRADA');
 assert.equal(check([.0454],.0455,100,'SPOT').state,'LTB_FALTA_1M');
 assert.equal(check([.0454],.0455,2000,'BINANCE_USDM',history.slice(0,-1)).available,false);
});
test('later 15m close records observed follow-through but never manufactures a fill',()=>{
 const shadow=check([.0454]),e=shadow.event;
 const closeMs=Math.ceil(e.crossMs/900000)*900000;
 const q={marketSymbol:symbol,marketSource:'BINANCE_USDM',marketTf:'15m',marketTransport:'BINANCE_USDM_PUBLIC_WS',
 marketOpenTimeMs:closeMs-900000,marketCloseTimeMs:closeMs-1,marketObservedAtMs:closeMs+5,open:.045,high:.046,low:.044,close:.045};
 const state={signalDiagnostics:{recent:[{symbol,entryJournal:{ledgerConfirmed:false,diagonalShadow:shadow}}]}};
 const stream={closedWindow:()=>[q]};
 assert.equal(recordDiagonalQuarters(state,stream,closeMs-1),false);
 assert.equal(recordDiagonalQuarters(state,stream,closeMs+10),true);
 assert.equal(state.signalDiagnostics.recent[0].entryJournal.diagonalShadow.quarter.ledgerConfirmed,false);
 assert.equal(recordDiagonalQuarters(state,stream,closeMs+20),false);
});
test('historical diagonal contrast: POWER/TOWNS continuation versus SKYAI/HOME false-break risk',()=>{
 const fixtures={...require('./fixtures/paper-diagonal-20261222-usdm.json'),...require('./fixtures/paper-diagonal-20261223-usdm.json')};
 const {checkFastLtb}=require('../cloud-worker/paper-fast-ltb');
 for(const [symbol,f] of Object.entries(fixtures)){
  const row=(tf,[start,open,high,low,close,end])=>({time:start/1000,marketSymbol:symbol,marketSource:'BINANCE_USDM',marketTf:tf,marketTransport:'BINANCE_USDM_PUBLIC_REST',marketOpenTimeMs:start,marketCloseTimeMs:end,marketObservedAtMs:end+3,open,high,low,close});
  const five=f['5m'].map(x=>row('5m',x)),one=f['1m'].map(x=>row('1m',x)),closed=one.filter(x=>x.marketCloseTimeMs<f.crossMs);
  // Candle receipt is modeled, not a measured historical WebSocket fill.
  const now=f.crossMs+2000,price=closed.at(-1).close,stream={closedWindow:(_,tf,n)=>(tf==='1m'?closed:five).slice(-n)};
  const x=observeDiagonal({rows:[...five,{marketObservedAtMs:now-100,close:price}],symbol,stream,now});
  assert.equal(x.state,'LTB_CONFIRMADA',symbol);assert.equal(x.mode,'SHADOW_ONLY');
  assert.equal(checkFastLtb({symbol,tf:'5m',stream,now,livePrice:price}).event,null);
  const next=one.filter(b=>b.marketOpenTimeMs>=f.crossMs);
  if(symbol==='TOWNSUSDT')assert.ok(Math.max(...next.map(b=>b.high))/price>1.139);
  if(symbol==='POWERUSDT')assert.ok(Math.max(...next.map(b=>b.high))/price>1.019);
  if(symbol==='HOMEUSDT')assert.ok(Math.min(...next.map(b=>b.low))/price<.961);
  if(symbol==='SKYAIUSDT')assert.ok(Math.min(...next.map(b=>b.low))/price<.972);
 }
});

'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {aggregateTicker,classifyPulse,historyWindow,createMarketPulse}=require('../cloud-worker/paper-market-pulse');
const H=3600000,T=1800000000000;
const roster=['BTCUSDT',...Array.from({length:120},(_,i)=>'C'+i+'USDT')];
function tape(at,{leaders=[],positive=80,mega=false}={}){
 return roster.map((symbol,i)=>{
  const close=i===0?100:leaders.includes(i)?125:i<=positive?102:98;
  return {symbol,openTime:at-24*H,closeTime:at,openPrice:'100',highPrice:String(mega&&i===1?300:Math.max(102,close)),lowPrice:'95',lastPrice:String(close),quoteVolume:'1000000',count:123};});
}
const agg=(at,cfg)=>aggregateTicker(tape(at,cfg),roster,at).summary;
test('native rolling ticker accepts complete active roster only; bad clocks, duplicates and low coverage never become quiet',()=>{
 const raw=tape(T,{leaders:[1,2,3],mega:true}),valid=aggregateTicker(raw,roster,T);
 a.equal(valid.summary.close20,3);a.equal(valid.summary.openHigh150,1);a.equal(valid.summary.observed,121);
 a.equal(aggregateTicker(raw.slice(0,80),roster,T),null);
 a.equal(aggregateTicker(raw.map(x=>({...x,closeTime:T-6*60000})),roster,T),null);
 a.equal(aggregateTicker(raw.filter(x=>x.symbol!=='BTCUSDT'),roster,T),null);
 const dup=aggregateTicker([...raw,raw[1]],roster,T);a.equal(dup.summary.observed,120);a.equal(dup.summary.close20,2);
 a.equal(classifyPulse(null,[]).state,'UNAVAILABLE');
});
test('classifies breadth decay and rotation only with same-roster prior clock; mega observation is not a cooldown',()=>{
 const prev=agg(T-6*H,{leaders:Array.from({length:12},(_,i)=>i+1),positive:95,mega:true});
 const current=agg(T,{leaders:[14,15,16,17,18],positive:55});
 const p=classifyPulse(current,[prev]);a.equal(p.state,'COOLING_AFTER_BREADTH');a.equal(p.lastMega150ObservedAt,prev.observedAt);
 a.equal(classifyPulse(current,[{...prev,cohort:'12345678901234567890'}]).state,'SELECTIVE_EXPANSION');
 const r1=agg(T-6*H,{leaders:[1,2,3],positive:65});
 const r2=agg(T,{leaders:[3,4,5],positive:65});
 a.equal(classifyPulse(r2,[r1]).state,'ROTATION');
 a.equal(classifyPulse(agg(T,{leaders:[],mega:true}),[]).state,'SELECTIVE_SPIKE');
 a.equal(classifyPulse(agg(T,{leaders:[]}),[]).state,'QUIET');
 a.equal(classifyPulse(agg(T,{leaders:Array.from({length:10},(_,i)=>i+1)}),[]).state,'BROAD_EXPANSION');
});
test('history bounded, stale/future excluded, extra payload discarded',()=>{
 const h=Array.from({length:60},(_,i)=>({...agg(T-(59-i)*H,{leaders:[1]}),secretField:'not retained'}));h.push(agg(T+H,{}));
 const r=historyWindow(h,T);a.equal(r.length,49);a.equal(r[0].observedAt,T-48*H);a.equal(r[0].secretField,undefined);
});
test('observer refresh is asynchronous, throttled, restart-safe; receipts never use future samples',async()=>{
 let clock=T,calls=0,writes=0;const prior=agg(T-6*H,{leaders:[1,2,3]});
 const c=createMarketPulse({universe:()=>({symbols:roster}),clock:()=>clock,read:async()=>[prior],
   write:async h=>{writes++;a.ok(h.length<=49);},fetchImpl:async()=>{calls++;return {ok:true,json:async()=>tape(clock,{leaders:[3,4,5]})}}});
 a.equal(c.snapshot().status,'WARMING');await c.refresh();a.equal(c.snapshot().state,'ROTATION');a.equal(c.candidate('C3USDT').candidateRet,25);
 a.equal(c.candidate('C3USDT',clock-1).status,'STALE_OR_FUTURE');
 await c.refresh();a.equal(calls,1);a.equal(writes,1);
 clock+=9*60000;a.equal(c.snapshot().status,'STALE_OR_FUTURE');
 await c.refresh();a.equal(calls,2);a.equal(writes,1);
 clock+=H;await c.refresh();a.equal(writes,2);
});
test('absent roster and HTTP denial are diagnostic only',async()=>{
 let clock=T,calls=0;
 const c=createMarketPulse({universe:()=>null,clock:()=>clock,fetchImpl:async()=>{calls++;}});await c.refresh();a.equal(calls,0);
 const bad=createMarketPulse({universe:()=>({symbols:roster}),clock:()=>clock,fetchImpl:async()=>({ok:false,status:451})});
 await bad.refresh();a.equal(bad.snapshot().status,'TICKER_HTTP_451');a.equal(bad.snapshot().state,'UNAVAILABLE');
});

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
test('fusion uses BTC, relative native closes, structure, real positioning and liquidation on exact decision clock; never vetoes',()=>{
 const {combineMarketContext}=require('../cloud-worker/paper-market-pulse');const sym='AAAUSDT',now=T;
 const stream={closedWindow:(s,tf,count,at)=>{const step=tf==='15m'?15*60000:H;const end=Math.floor(at/step)*step;
  return Array.from({length:count},(_,i)=>{const start=end-(count-i)*step,price=100+i*(s===sym?2:.1);return {marketSymbol:s,marketTf:tf,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketOpenTimeMs:start,marketCloseTimeMs:start+step-1,marketObservedAtMs:start+step,open:price,close:price+1,high:price+2,low:price-1};});}};
 const pulse={state:'ROTATION',status:'OBSERVED',observedAt:now-500,btcRet:-.2,candidateRet:7};
 const row={symbol:sym,ts:now,learningContext:{symbol:sym,asOfMs:now,close1mMs:Math.floor(now/60000)*60000,buyShare:.62,phase:'F2'},
  structureAudit:{microGate:{at:now,box:{state:'ABOVE'},micro:{state:'ACIMA_TETO_1M'},independent:true},
   liquidationWave:{symbol:sym,asOfMs:now,source:'USD_M_FORCE_ORDER_SAMPLE',stage:'NEW_FUEL_COMPATIBLE',accepted:true,nearShortUsd:0,
    positioning:{native:{end:now-1000,source:'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR',oiDeltaUnits:10,lsrDeltaPct:-1}}}}};
 const f=()=>combineMarketContext({pulse,symbol:sym,now,stream,radar:row,btcRegime:{code:'NORMAL'}});
 let x=f();a.equal(x.watch,'RELATIVE_DEMAND_ACCEPTED');a.equal(x.proof.demand.oi,'UP');a.equal(x.proof.demand.lsr,'DOWN');a.ok(x.proof.relative.return1h>0);a.equal(x.proof.btc.regimeReported,'NORMAL');a.equal(x.defer,undefined);
 row.structureAudit.contextV1={asOfMs:now,structure:{'4h':'INVALIDATION'}};a.equal(f().watch,'REVIEW_MICRO_AGAINST_MACRO');
 row.structureAudit.liquidationWave.positioning.native.oiDeltaUnits=-10;
 row.structureAudit.liquidationWave.stage='UPPER_SWEEP_OBSERVED_ACCEPTED';row.structureAudit.liquidationWave.nearShortUsd=123;
 a.equal(f().watch,'RELATIVE_SHORT_LIQUIDATION_ACCEPTED');
 row.structureAudit.liquidationWave.asOfMs=now-1000;x=f();a.equal(x.proof.demand.oi,null);a.equal(x.proof.demand.observedAcceptedShort,false);
 pulse.observedAt=now+1;x=f();a.equal(x.watch,'CONTEXT_UNAVAILABLE');
});
test('cached catalogue and public WS burst can warm the observer when REST is unavailable; provenance and coverage explicit',async()=>{
 let clock=T,calls=0;
 const c=createMarketPulse({universe:()=>null,clock:()=>clock,
  fallbackRoster:{source:'BINANCE_USDM_EXCHANGE_INFO',observedAt:clock-3*H,symbols:roster},
  fetchImpl:async()=>({ok:false,status:451}),wsSampler:{sample:async symbols=>{calls++;a.equal(symbols.length,roster.length);return tape(clock,{leaders:[1,2,3]})},close:()=>{}}});
 await c.refresh();a.equal(calls,1);a.equal(c.snapshot().status,'OBSERVED');a.equal(c.snapshot().transport,'PUBLIC_WS');a.equal(c.snapshot().rosterFreshness,'CACHED');a.equal(c.candidate('C0USDT').hourBrt,new Date(clock-3*H).getUTCHours());c.close();clock+=H;await c.refresh();a.equal(calls,1);
});
test('ticker burst uses official UM fields, rejects CM and stale data, keeps only last native ticker and closes socket',async()=>{
 const {createTickerSampler,decodeTickerFrame}=require('../cloud-worker/paper-market-ticker-ws');const at=T;
 const row=(s,st=1)=>({e:'24hrTicker',s,st,E:at,C:at-1,O:at-24*H,o:'100',h:'110',l:'90',c:'105',q:'1000',n:100});
 const frame=x=>JSON.stringify({stream:'!ticker@arr',data:x});
 const wanted=new Set(roster);a.equal(decodeTickerFrame(frame([row('BTCUSDT',2)]),wanted,at).length,0);
 a.equal(decodeTickerFrame(frame([{...row('BTCUSDT'),E:at-60000}]),wanted,at).length,0);
 let listeners={},closed=0;const socket={addEventListener:(k,fn)=>listeners[k]=fn,close:()=>{closed++;listeners.close?.();}};
 const w=createTickerSampler({makeSocket:()=>socket,clock:()=>at,timeoutMs:1000});
 const p=w.sample(roster);listeners.message({data:frame(roster.map(s=>row(s)))});const result=await p;
 a.equal(result.length,roster.length);a.equal(closed,1);a.equal(result[0].symbol,'BTCUSDT');
});
test('partial coverage qualifies only conservative rotation bounds, never falsely labels a quiet market',()=>{
 const prev=agg(T-6*H,{leaders:[1,2,3],positive:60});
 const raw=tape(T,{leaders:[3,4,5],positive:60}).filter(x=>x.symbol!=='C119USDT');
 const current=aggregateTicker(raw,roster,T).summary;
 a.equal(classifyPulse(current,[prev]).reference6h.comparisonMode,'BOUNDED_MISSING_1PCT');a.equal(classifyPulse(current,[prev]).state,'ROTATION');
 const q=aggregateTicker(tape(T,{leaders:[]}).filter(x=>x.symbol!=='C119USDT'),roster,T).summary;
 a.equal(classifyPulse(q,[]).state,'COVERAGE_LIMITED_SELECTIVE');
});

'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const {bookContext,liquidationWindows,cohortContext,createRestBookReader}=require('../js/market/liquidity-context');
const {createSurfMarketFeed}=require('../cloud-worker/paper-surf-market-feed');
const UI=require('../js/ui/desk-positions');
const T=1800000000000,S='BTWUSDT';
const rest=(at=T)=>({T:at,bids:Array.from({length:500},(_,i)=>[(100-i*.01).toFixed(2),'10']),asks:Array.from({length:500},(_,i)=>[(100.01+i*.01).toFixed(2),'20'])});
test('500 visible levels produce bounded disjoint price ranges in USD without creating a liquidation estimate',()=>{
 const b=bookContext(S,rest(),T);
 a.equal(b.bidLevels,500);a.equal(b.askLevels,500);a.equal(b.low,95.01);a.equal(b.high,105);
 a.equal(b.bids.length,5);a.equal(b.asks.length,5);a.ok(b.asks[0].usd>0);
 a.equal(b.source,'USD_M_DEPTH500_REST');a.equal(b.liquidation,undefined);
 a.equal(bookContext(S,rest(),T+15001),null);
 a.equal(bookContext(S,{...rest(),asks:[['99','1']]},T),null);
 a.equal(bookContext(S,rest(),T,'USD_M_DEPTH20_WS'),null);
 a.equal(bookContext(S,{...rest(),bids:[['100','10'],['100','10']]},T),null);
});
test('sample windows report real observed seconds and never invent preconnection events',()=>{
 const events=[{ts:T-400000,side:'LONG_LIQ',usd:1000},{ts:T-120000,side:'LONG_LIQ',usd:500},{ts:T-10000,side:'SHORT_LIQ',usd:200}];
 const l=liquidationWindows(events,T-300000,T);
 a.deepEqual(l.windows.map(w=>[w.coverageSec,w.longsUsd,w.shortsUsd,w.count]),[[60,0,200,1],[300,500,200,2],[300,500,200,2]]);
 a.equal(liquidationWindows(events,0,T),null);
});
test('worker maintains 15m context but preserves original five minute execution sample and resets coverage on reconnect',()=>{
 let now=T;const sockets=[];
 const feed=createSurfMarketFeed({now:()=>now,makeSocket:()=>{
  const h={};const ws={addEventListener:(k,f)=>h[k]=f,close(){},emit:(k,d)=>h[k]?.(d)};sockets.push(ws);return ws;
 }});
 feed.update([S]);const [,f]=sockets;f.emit('open');
 const emit=(at,side)=>f.emit('message',{data:JSON.stringify({stream:'btwusdt@forceOrder',data:{e:'forceOrder',E:at,o:{s:S,S:side,X:'FILLED',ap:'100',z:'2',T:at}}})});
 now+=2000;emit(now,'SELL');emit(now,'SELL');
 now+=400000;emit(now,'BUY');
 a.equal(feed.snapshot(S).liq.count,1);
 a.deepEqual(feed.context(S).liquidations.windows.map(x=>x.count),[1,1,2]);
 f.emit('close');a.equal(feed.context(S).liquidations,null);
});
test('cohort regions require fresh exact source and remain estimates of OI, not liquidation amounts',()=>{
 const z={state:'UNVISITED',side:'upper',price:105,tf:'1h',end:T-60000,deltaUnits:50,deltaValue:5000};
 const p={symbol:S,source:'BINANCE_USDM',model:'USDM_COHORT_V2',status:'ESTIMATED',isEstimated:true,generatedAt:T,latest:{end:T-60000},upper:[z,{...z,price:90}],lower:[{...z,side:'lower',price:98}]};
 const c=cohortContext(S,p,100,T);
 a.equal(c.upper.length,1);a.equal(c.lower[0].price,98);a.equal(c.upper[0].usd,undefined);
 a.equal(cohortContext('POWERUSDT',p,100,T),null);a.equal(cohortContext(S,p,100,T+900001),null);
});
test('REST reader deduplicates, bounds refreshes and pauses after 451 without substituting stale depth',async()=>{
 let now=T,calls=0,http=200;
 const r=createRestBookReader({now:()=>now,fetcher:async(url,opts)=>{calls++;a.match(url,/symbol=BTWUSDT&limit=500$/);a.equal(opts.credentials,'omit');return {ok:http===200,status:http,json:async()=>rest(now)};}});
 const [a1,b1]=await Promise.all([r.read(S),r.read(S)]);
 a.equal(a1,b1);a.equal(calls,1);
 now+=16000;a.equal(r.peek(S),null);http=451;await r.read(S);a.equal(calls,2);
 now+=30000;await r.read(S);a.equal(calls,2);a.equal(r.peek(S),null);
});
test('Desk renders fresh book and real sample separately, with partial coverage and unavailable estimate',()=>{
 const ctx={mode:'CONTEXT_ONLY',asOf:T,book:bookContext(S,rest(),T),liquidations:liquidationWindows([],T-20000,T)};
 const html=UI.liquidityHtml({cloud:true,symbol:S,marketContext:ctx},String,T);
 a.match(html,/500 níveis/);a.match(html,/20\/900s observados · parcial/);
 a.match(html,/Sem bolsão de liquidação estimado recente/);a.match(html,/Não são liquidações/);
 a.doesNotMatch(UI.marketBookHtml(ctx.book,String,T+15001),/500 níveis/);
 a.match(UI.liquidityHtml({cloud:true,symbol:S},String,T),/sem dados ≠ zero/);
 a.equal(UI.liquidityHtml({cloud:true,closed:true,symbol:S},String,T),'');
});

'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {cohorts}=require('../cloud-worker/usdm-cohorts');
const {MS,readWave,describe,shadowPlan}=require('../cloud-worker/paper-fractal');
const {walkForward}=require('../cloud-worker/ml-paper-cohort');
const {simulate}=require('../tools/replay-fractal.cjs');
const symbol='SKYAIUSDT',Q=MS['15m'],t=Date.UTC(2026,11,21);
const k=(start,h=103,c=101)=>[start,100,h,98,c,100,start+Q-1,10000,10,60,6000];
const interest=(i,n)=>({symbol,timestamp:t+i*Q,sumOpenInterest:n,sumOpenInterestValue:n*100});
test('historical net OI by period, optional account ratio and funding do not fabricate direction or size',()=>{
 const raw={symbol,source:'BINANCE_USDM',now:t+Q,bars:[k(t,140),k(t+Q,145,141)],
   oi:[interest(0,10),interest(1,13),interest(2,11)],lsr:[{symbol,timestamp:t+2*Q,longShortRatio:3}]};
 const x=cohorts(raw);
 a.equal(x.upper[0].price,140);a.equal(x.upper[0].usd,undefined);
 a.equal(x.latest.lsr,null);a.equal(x.latest.funding,null);a.equal(x.latest.deltaUnits,3);
 a.equal(x.latest.deltaValue,300);a.equal(x.latest.takerShare,.6);
 const y=cohorts({...raw,now:t+2*Q});
 a.equal(y.upper.length,0);a.equal(y.recent.find(z=>z.side==='upper').state,'INVALIDATED');
 a.equal(y.latest.deltaUnits,-2);
 for(const patch of [{oi:[]},{source:'SPOT'},{oi:raw.oi.map(x=>({...x,symbol:'BTCUSDT'}))},{bars:raw.bars.slice(1)}])
   a.equal(cohorts({...raw,...patch}).status,'UNAVAILABLE');
});
test('four scales are separate, no extrapolation across gaps or incomplete days',()=>{
 const input={symbol,source:'BINANCE_USDM',now:t+96*Q,bars:Array.from({length:96},(_,i)=>k(t+i*Q)),
 oi:Array.from({length:97},(_,i)=>interest(i,i+1))};
 a.deepEqual(cohorts(input).upper.map(x=>x.tf),['15m','1h','4h','1d']);
 input.bars.splice(50,1);a.ok(!cohorts(input).upper.some(x=>x.tf==='1d'));
});
test('confirmed macro supports never fall back to a small clock on a single correction',()=>{
 const stream={closedWindow(sym,tf,n,now){
   const f=MS[tf],end=Math.floor(now/f)*f;
   return Array.from({length:10},(_,i)=>({marketSource:'BINANCE_USDM',marketSymbol:sym,marketTf:tf,
     marketOpenTimeMs:end-(10-i)*f,marketCloseTimeMs:end-(9-i)*f-1,marketObservedAtMs:end-(9-i)*f,
     open:100,high:105,low:i===7?95:98,close:101,volume:10}));
 }};
 const wave=readWave(stream,symbol,t,{symbol,now:t-1,state:'SUSTAINED',tf:'4h'});
 a.equal(wave.tf,'4h');a.equal(wave.frames['4h'].support.confirmedAt,t);
 const w={symbol,partialStage:1,paperStructuralSurfVersion:2,stop:90,beLocked:true,qtyInitial:100,
   qtyOpen:75,liq1:93,liq2:102,partials:[{type:'LIQ1',qty:25,at:t-4*MS['4h']}]};
 a.equal(shadowPlan(w,wave,null,101).stop,95*.9995);
 a.equal(shadowPlan({...w,stop:96},wave,null,101).stop,96);
 a.equal(shadowPlan(w,{...wave,now:t-1},null,101).stop,90);
 a.equal(shadowPlan({...w,partials:[]},wave,null,101).stop,90);
 const future={closedWindow:(...args)=>stream.closedWindow(...args).map(r=>({...r,marketObservedAtMs:t+1}))};
 a.equal(readWave(future,symbol,t).state,'UNAVAILABLE');
});
test('break, acceptance, failed breakout, sweep, defended pullback, invalidation',()=>{
 const bar={open:100,close:100,high:102,low:98},box=Array(8).fill(bar);
 const out={open:101,close:104,high:105,low:100};
 for(const [prev,b,event] of [[bar,out,'BREAK_PENDING'],[out,{...out,open:103,low:103},'ACCEPTED'],
 [out,bar,'FALSE_BREAK'],[bar,{...bar,low:95},'SWEEP'],[out,out,'DEFENDED_RETEST'],
 [bar,{...bar,low:93,close:94},'INVALIDATION']])a.equal(describe([...box,prev,b]).event,event);
});
test('walk-forward embargo excludes all trades not yet closed, including overlap at boundary',()=>{
 const rows=Array.from({length:36},(_,i)=>({entryMs:i,closeMs:i===1?100:i+1,y_win:i%2,netUsd:i%2?1:-1,vec16:[0]}));
 const r=walkForward(rows,(train,test)=>{a.equal(test.length,0);a.ok(!train.includes(rows[1]));return {bias:0,weights:[0]};});
 a.equal(r.folds[0].train,16);a.equal(r.all.n,18);a.equal(r.all.drawdown,1);a.equal(r.selected.n,0);
});
test('SKYAI and controls reject missing minutes and observe hard stops before an ambiguous high',()=>{
 for(const sym of [symbol,'BMTUSDT','POWERUSDT','FIGHTUSDT','INITUSDT','RIVERUSDT','USELESSUSDT']){
   const v={symbol:sym,entry:100,openedAt:t+5,leverage:10,qty:1,side:'LONG',snapshot:{initialStop:97,
     legacyPaperReceipt:{kind:'PAPER_LEGACY_V14_INTRABAR',symbol:sym},liq1:102,liq2:106,target:110}};
   const minute=[[t,100,101,99,100,0,t+59999],[t+60000,96,120,94,110,0,t+119999]];
   const out=simulate(v,{minute},null,35);
   a.equal(out.exit,96);a.equal(out.events.length,0);a.ok(out.net<0);
   minute[1][0]+=60000;a.equal(simulate(v,{minute},null,35).status,'GAP');
 }
});

test('snapshot with a real book and absent derivatives reports absence and never requests other contracts',async()=>{
 const api=require('../cloud-worker/liquidity-24x7');
 const saved=global.fetch,urls=[];
 try{
   global.fetch=async url=>{
     urls.push(String(url));
     return new Response(JSON.stringify(String(url).includes('/depth?')?
       {bids:[['99.9','500']],asks:[['100.1','400']]}:[]));
   };
   const snap=await api.getLiquiditySnapshot('TESTUSDT',100);
   a.deepEqual(snap.sources,['BINANCE_PERP']);a.equal(snap.leveragePools.status,'UNAVAILABLE');
   a.equal(snap.fundingRate,null);a.equal(snap.shortLiqPoolAbove,null);a.equal(snap.executedLiquidations.status,'UNAVAILABLE');
   a.equal(urls.length,5);
   a.ok(urls.every(u=>new URL(u).origin==='https://fapi.binance.com'&&new URL(u).searchParams.get('symbol')==='TESTUSDT'));
   await api.getLiquiditySnapshot('TESTUSDT',101,{forceFresh:true});
   a.equal(urls.length,6);
 }finally{global.fetch=saved;}
});

test('SKYAI closed 22:46 bar confirms fast LTB while the normal E3 invalidation exceeds the Desk cap',()=>{
 const tape=require('./fixtures/skyai-fast-ltb-20261221.json');
 const {inspect}=require('../tools/audit-paper-root.cjs');
 const now=Date.parse('2026-12-21T22:47:00-03:00');
 const feed={minute:tape['1m'].map(x=>[...x.slice(0,5),null,x[5]]),
   stream:{closedWindow:(s,tf,n)=>tape[tf].slice(-n).map(([start,open,high,low,close,end])=>({
     time:start/1000,marketOpenTimeMs:start,marketCloseTimeMs:end,marketObservedAtMs:end+1,
     marketTransport:'BINANCE_USDM_PUBLIC_REST',marketSource:'BINANCE_USDM',marketSymbol:s,
     marketTf:tf,open,high,low,close}))}};
 const signal=inspect(feed,symbol,now,.05422);
 a.equal(signal.state,'FECHAMENTO_1M_CONFIRMADO');
 a.equal(signal.ceiling,.0535);
 a.equal(signal.risk,'PAPER_STOP_ESTRUTURAL_ACIMA_TETO');
 a.ok(signal.dist>20);
 a.equal(inspect({...feed,minute:feed.minute.slice(0,-1)},symbol,now,.05422).status,'GAP');
});

test('25 Dec macro data replay: AT/PLAY/USELESS retain the paid runner only with actual closed HTF context; RECALL/GWEI controls',()=>{
 const {selectMacroRunner}=require('../cloud-worker/paper-structural-surf');
 const fx=require('./fixtures/paper-macro-surf-20261225.json');
 for(const c of fx.cases){
  const {symbol,asOfMs:now,frames}=c;
  const stream={closedWindow(s,tf,n,at){
   if(s!==symbol)return [];
   return (frames[tf]||[]).filter(x=>x[5]<at).slice(-n).map(([open,o,h,l,close,end,vol])=>({
    marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:tf,marketOpenTimeMs:open,marketCloseTimeMs:end,
    marketObservedAtMs:end+1,open:+o,high:+h,low:+l,close:+close,volume:+vol}));
  }};
  const wave=readWave(stream,symbol,now);
  a.equal(wave.state,c.expected,symbol);
  // Synthetic paid position verifies only the unchanged selection policy;
  // retrieved exchange history does not establish worker receipt or fill.
  const w={symbol,paperMacroRunnerVersion:1,paperMacroRunnerPaper:true,paperStructuralSurfVersion:2,
   paperSurfTrailVersion:3,partialStage:1,beLocked:true,qtyInitial:100,qtyOpen:75,liq1:105,liq2:110,
   stop:100,initialStop:95,realizedUsd:5,paperNetProtection:{source:'LIQ1_LEDGER_NET',price:100,realizedUsd:5},
   partials:[{type:'LIQ1',qty:25,at:now-3600000}],openedSec:Math.floor((now-7200000)/1000)};
  const local={stop:104,tf:'15m'},macro={stop:102,tf:'1h'};
  const result=selectMacroRunner(w,local,macro,wave,112,now);
  a.equal(result.trail,['ATUSDT','PLAYUSDT','USELESSUSDT'].includes(symbol)?macro:local,symbol);
  // A missing 4h row must never manufacture a bullish macro permission.
  const gapped={closedWindow(s,tf,n,at){return tf==='4h'?stream.closedWindow(s,tf,n,at).slice(-2):stream.closedWindow(s,tf,n,at)}};
  a.equal(selectMacroRunner(w,local,macro,readWave(gapped,symbol,now),112,now).trail,local,symbol);
 }
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRuntime}=require('../cloud-worker/legacy-v14-runtime');
const {evaluateOriginal}=require('../cloud-worker/legacy-v14-entry');
const {validateLegacyPaper}=require('../cloud-worker/paper-legacy-live');
const {checkTimelineIgnition,nativeProof}=require('../cloud-worker/paper-timeline-ignition');
const fixture=require('./fixtures/skyai-fast-ltb-20261221.json');
const symbol='SKYAIUSDT',cross=1797904020000,at=cross+2000,clock=()=>at;
const row=(tf,[start,open,high,low,close,end])=>({time:start/1000,marketOpenTimeMs:start,marketCloseTimeMs:end,
 marketObservedAtMs:end+2,marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:tf,
 open,high,low,close,volume:10000,quoteVolume:10000,observedBuyQuote:6000,takerBuyVol:6000,rawVolCoin:100,trades:1000});
function setup(){
 const windows=Object.fromEntries(Object.entries(fixture).map(([tf,bars])=>[tf,bars.map(b=>row(tf,b))]));
 const stream={closedWindow:(_,tf,limit)=>windows[tf]?.slice(-limit)||[]};
 // Native EMA samples below are deliberately synthetic, paired with historical
 // USD-M bars to test the execution path; no reconstructed historical signal.
 const coin={price:.05424,__panelRank:1,'oi:5m':2500000,'oi_trend:5m':5,'oi_trend:4h':30,
 'lsr:5m':1.05,'lsr_trend:5m':-1,'exp_btc:5m':4,'exp_btc:1h':2,'exp:5m':3,'exp:1m':1,'rsi:5m':50,
 'range_level:5m':4,'range_level:15m':4,'range_level:1h':4,'trades_minute:1m':2000,'trades:1D':1000000};
 const base=createRuntime({clock}).panel.evaluateSuperFunnel({[symbol]:coin}).top5Seed[0];
 const candidate={...base,bucket:'E1_WAVE_START',bucketState:'ARMING'};
 const live=row('5m',[cross-120000,.05336,.05454,.05229,.05422,cross+180000-1]);
 live.marketObservedAtMs=at-100;
 const rows=[...windows['5m'],live];
 const cfg={leverage:10,capitalUsd:10000,riskPerTradePct:0.5,maxStopPct:3.5,partialTakePct:25};
 const fr={sourceBatchMs:at-500,observedAt:at-400,ema:'POSITIVE',expBtc:11,expBtcDelta:1,oiTrend:5,range:4,
 recentEmaTransitions:[{from:'NEUTRAL',to:'POSITIVE',at:at-500,previousAt:at-60000,expBtcDelta:1}]};
 const timelineContext={mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:fr.sourceBatchMs,observedAt:fr.observedAt,
 frames:{'1m':fr,'15m':{...fr,ema:'NEGATIVE'}}};
 return {windows,args:{candidate,sym:symbol,tf:'5m',rows,source:'DIRECT_USD_M_WEBSOCKET',
 nativeInputs:{asOfMs:at-500},cfg,clock,fastStream:stream,timelineContext}};
}
test('fresh native 1m reversal plus causal box and original E1 recheck promotes arming even with red 15m EMA',async()=>{
 const {args}=setup();
 assert.equal((await evaluateOriginal({...args,timelineContext:null})).signal,null);
 const result=await evaluateOriginal(args);
 assert.equal(result.signal?.strategyKey,'E1',result.veto);
 const {legacyReceipt,entryDecision,timelineEntryCheck}=result.radarEntry.structureAudit;
 assert.equal(entryDecision.reason,'PAPER_TIMELINE_IGNITION_1M');
 assert.equal(timelineEntryCheck.promoted,true);
 assert.equal(legacyReceipt.timelineEntryAssist.kind,'BOX_BREAK');
 const p={symbol,side:'LONG',tf:'5m',setup:'E1',entry:result.signal.entry,stop:result.signal.stop,nowMs:at};
 assert.equal(validateLegacyPaper(legacyReceipt,p).ok,true);
 for(const bad of [{level:legacyReceipt.price},{transitionAt:at+1},{buyShare:.4},{expiresMs:at+999999},{setup:'E3'}])
  assert.equal(validateLegacyPaper({...legacyReceipt,timelineEntryAssist:{...legacyReceipt.timelineEntryAssist,...bad}},p).ok,false);
 assert.equal(validateLegacyPaper(legacyReceipt,{...p,nowMs:legacyReceipt.timelineEntryAssist.expiresMs}).ok,false);
 assert.equal((await evaluateOriginal({...args,cooldown:{allowed:false,reason:'cooldown'}})).veto,'cooldown');
 assert.equal((await evaluateOriginal({...args,candidate:{...args.candidate,oiEff:0}})).signal,null);
 assert.equal((await evaluateOriginal({...args,cfg:{...args.cfg,maxStopPct:.001}})).signal,null);
});
test('native context must be observed and fresh, no synthetic or future proof, no extra veto to original',async()=>{
 const {args,windows}=setup(), c=args.timelineContext;
 for(const change of [
 {mode:'HISTORY_ONLY'}, {sourceBatchMs:at+1}, {frames:{'1m':c.frames['1m']}},
 {frames:{...c.frames,'1m':{...c.frames['1m'],ema:'NEGATIVE'}}},
 {frames:{...c.frames,'1m':{...c.frames['1m'],oiTrend:0}}},
 {frames:{...c.frames,'1m':{...c.frames['1m'],expBtcDelta:0,recentEmaTransitions:[]}}}
 ]){assert.equal(nativeProof({...c,...change},at),null);assert.equal((await evaluateOriginal({...args,timelineContext:{...c,...change}})).signal,null);}
 const noProof=await evaluateOriginal({...args,fastStream:{closedWindow:(_,tf,limit)=>tf==='1m'?windows[tf].slice(-limit).map(x=>({...x,observedBuyQuote:4000})):windows[tf]?.slice(-limit)||[]}});
 assert.equal(noProof.signal,null);
 const original={...args,candidate:{...args.candidate,bucketState:'TRIGGERED'}};
 const a=await evaluateOriginal(original),b=await evaluateOriginal({...original,timelineContext:null});
 assert.ok(a.signal);assert.deepEqual(a.signal,b.signal);
 const e3=await evaluateOriginal({...args,candidate:{...args.candidate,bucket:'E3_NEW_OPPORTUNITY'}});
 assert.equal(e3.signal?.strategyKey,'E3');assert.equal(e3.radarEntry.structureAudit.entryDecision.reason,'PAPER_E3_LTB5M_FECHAMENTO1M');
 assert.equal(e3.radarEntry.structureAudit.legacyReceipt.timelineEntryAssist,undefined);
});
test('E3 requires closed lower sweep/reclaim; wick or failed live reclaim never promotes',()=>{
 const {args}=setup();const start=cross-60000,baseStart=Math.floor(start/300000)*300000;
 const five=Array.from({length:12},(_,i)=>{const o=baseStart-(12-i)*300000;return row('5m',[o,100,105,95,100,o+300000-1]);});
 const one=[row('1m',[start-60000,99,100,96,98,start-1]),row('1m',[start,98,100,93,99,cross-1])];
 const opts={symbol,tf:'5m',candidate:{...args.candidate,bucket:'E3_NEW_OPPORTUNITY'},context:args.timelineContext,now:at,
   livePrice:99,quoteAt:at-100,stream:{closedWindow:(_,tf)=>tf==='1m'?one:five}};
 const result=checkTimelineIgnition(opts);
 assert.equal(result.event?.kind,'SWEEP_RECLAIM',result.state);
 assert.equal(result.event.defendedLow,93);
 assert.equal(checkTimelineIgnition({...opts,livePrice:94}).event,null);
 const wick=one.map((x,i)=>i?{...x,close:94}:x);
 assert.equal(checkTimelineIgnition({...opts,stream:{closedWindow:(_,tf)=>tf==='1m'?wick:five}}).event,null);
 assert.equal(checkTimelineIgnition({...opts,stream:{closedWindow:(_,tf)=>tf==='1m'?one:five.slice(0,-1)}}).event,null);
});
test('experimental micro timing postpones an otherwise approved Paper entry but clear or unavailable retains original route',async()=>{
 const {args}=setup();const orig={...args,candidate:{...args.candidate,bucketState:'TRIGGERED'}};
 const base=await evaluateOriginal(orig);assert.ok(base.signal);
 const waiting=await evaluateOriginal({...orig,microTiming:{inspect:()=>({state:'ARMED_DOWNSIDE',defer:true})}});
 assert.equal(waiting.signal,null);assert.equal(waiting.veto,'PAPER_ARMADA_AGUARDA_RECUPERACAO_1M');
 assert.equal(waiting.radarEntry.monitoringState,'ARMING');
 for(const state of ['CLEAR','UNAVAILABLE']){
  const r=await evaluateOriginal({...orig,microTiming:{inspect:()=>({state,defer:false})}});
  assert.equal(r.signal?.entry,base.signal.entry);assert.equal(r.signal?.stop,base.signal.stop);
  assert.equal(r.radarEntry.structureAudit.entryDecision.reason,base.radarEntry.structureAudit.entryDecision.reason);
 }
});
test('observed red to neutral to green still needs the fresh USD-M close at 45 seconds',()=>{
 const {args}=setup(),context=args.timelineContext;
 const f=context.frames['1m'];
 f.recentEmaTransitions.unshift({from:'NEGATIVE',to:'NEUTRAL',at:at-60000,previousAt:at-90000});
 const check=delay=>checkTimelineIgnition({symbol,tf:'5m',candidate:args.candidate,stream:args.fastStream,
   context,now:cross+delay,quoteAt:cross+delay-1,livePrice:.05422});
 assert.equal(check(44999).state,'CONFIRMED');
 assert.equal(check(45000).event,null);
 assert.equal(check(59000).event,null);
});
test('old local LTB is diagnostic only, never vetoes original TRIGGERED E1/E3',async()=>{
 for(const bucket of ['E1_WAVE_START','E3_NEW_OPPORTUNITY']){
  const {args,windows}=setup();
  const candidate={...args.candidate,bucket,bucketState:'TRIGGERED'};
  const input={...args,candidate,timelineContext:null};
  const original=await evaluateOriginal({...input,fastStream:null});
  assert.ok(original.signal);
  windows['1m'].at(-1).close=.05349;
  const current=await evaluateOriginal(input);
  assert.ok(current.signal,current.veto);
  assert.equal(current.radarEntry.structureAudit.localLtb.state,'LTB_JA_ROMPIDA');
  assert.equal(current.radarEntry.structureAudit.localLtb.promotedFromArming,false);
  assert.deepEqual(current.radarEntry.structureAudit.legacyReceipt,original.radarEntry.structureAudit.legacyReceipt);
  assert.equal(current.signal.entry,original.signal.entry);
  assert.equal(current.signal.stop,original.signal.stop);
 }
});
test('diagonal can advance an armed setup below the box and binds the receipt',async()=>{
 const {args,windows}=setup();
 const prefix=windows['5m'].slice(0,58);
 const start=prefix.at(-1).marketCloseTimeMs+1,now=start+62000;
 const live=row('5m',[start,.04472,.0456,.0445,.0455,start+299999]);
 live.marketObservedAtMs=now-50;
 windows['5m']=prefix;
 windows['1m']=[row('1m',[start,.04472,.0456,.0445,.0454,start+59999])];
 const result=await evaluateOriginal({...args,rows:[...prefix,live],clock:()=>now,
   nativeInputs:{asOfMs:now-500},timelineContext:null});
 assert.ok(result.signal,result.veto);
 const receipt=result.radarEntry.structureAudit.legacyReceipt;
 assert.equal(receipt.diagonal.crossMs,start+60000);
 assert.equal(result.radarEntry.structureAudit.entryDecision.reason,'PAPER_LTB_DIAGONAL_1M');
 assert.equal(result.radarEntry.structureAudit.localLtb.promotedFromArming,true);
 const params={symbol,side:'LONG',setup:receipt.setup,tf:'5m',entry:result.signal.entry,stop:result.signal.stop,nowMs:now};
 assert.ok(validateLegacyPaper(receipt,params).ok);
 assert.equal(validateLegacyPaper({...receipt,diagonal:{...receipt.diagonal,ceiling:1}},params).ok,false);
});

test('a concurrent diagonal does not replace a qualified original receipt or its expiry',async()=>{
 const {args,windows}=setup();
 const prefix=windows['5m'].slice(0,58);
 const start=prefix.at(-1).marketCloseTimeMs+1,now=start+62000;
 const live=row('5m',[start,.04472,.0456,.0445,.0455,start+299999]);
 live.marketObservedAtMs=now-50;
 windows['5m']=prefix;
 windows['1m']=[row('1m',[start,.04472,.0456,.0445,.0454,start+59999])];
 const input={...args,candidate:{...args.candidate,bucketState:'TRIGGERED'},rows:[...prefix,live],
   clock:()=>now,nativeInputs:{asOfMs:now-500},timelineContext:null};
 const base=await evaluateOriginal({...input,fastStream:null});
 const actual=await evaluateOriginal(input);
 assert.ok(base.signal,base.veto);assert.ok(actual.signal,actual.veto);
 const audit=actual.radarEntry.structureAudit;
 assert.equal(audit.localLtb.state,'LTB_CONFIRMADA');
 assert.equal(audit.localLtb.promotedFromArming,false);
 assert.equal(audit.legacyReceipt.diagonal,undefined);
 assert.deepEqual(audit.legacyReceipt,base.radarEntry.structureAudit.legacyReceipt);
 // A wick or absence of micro history is never a general veto.
 for(const bars of [[],[{...windows['1m'][0],close:.045}]]){
   windows['1m']=bars;
   const r=await evaluateOriginal(input);
   assert.ok(r.signal,r.veto);
   assert.deepEqual(r.radarEntry.structureAudit.legacyReceipt,audit.legacyReceipt);
 }
});

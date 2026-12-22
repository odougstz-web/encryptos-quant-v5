'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {observeFastLtb,laterQuarter,recordFastQuarters}=require('../cloud-worker/paper-fast-ltb');
const fixture=require('./fixtures/skyai-fast-ltb-20261221.json');
const symbol='SKYAIUSDT', cross=1797904020000, quarter=1797904800000;
const row=(tf,[start,open,high,low,close,end])=>({time:start/1000,marketOpenTimeMs:start,marketCloseTimeMs:end,
  marketObservedAtMs:end+2,marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSource:'BINANCE_USDM',marketSymbol:symbol,
  marketTf:tf,open,high,low,close});
const windows=Object.fromEntries(Object.entries(fixture).map(([tf,bars])=>[tf,bars.map(b=>row(tf,b))]));
const stream={closedWindow:(_,tf,limit)=>windows[tf].slice(-limit)};
const opts={symbol,tf:'5m',stream,now:cross+2000,livePrice:.05422};
test('SKYAI: wick alone does not trigger; first official 1m close triggers at the frozen 5m ceiling',()=>{
 assert.equal(observeFastLtb({...opts,now:cross-1}),null);
 const r=observeFastLtb(opts);
 assert.equal(r?.ceiling,.05350);
 assert.equal(r.crossMs,cross);
 assert.equal(r.close1m,.05421);
 assert.equal(r.quarterCloseMs,quarter);
 assert.ok(r.ltbBreakMs<cross);
 assert.equal(observeFastLtb({...opts,now:cross+45000}),null);
 assert.equal(observeFastLtb({...opts,livePrice:.05340}),null);
 assert.equal(observeFastLtb({...opts,tf:'15m'}),null);
});
test('rejects incompatible market, history gaps and levels not observed before the cross',()=>{
 for(const mode of ['spot','gap','late']){
   const s={closedWindow:(...args)=>{
     const rows=stream.closedWindow(...args);
     if(args[1]!=='5m')return rows;
     const last=rows.at(-1);
     if(mode==='gap')return rows.slice(0,-1);
     return [...rows.slice(0,-1),{...last,...(mode==='spot'?{marketSource:'BINANCE_SPOT'}:{marketObservedAtMs:cross})}];
   }};
   assert.equal(observeFastLtb({...opts,stream:s}),null,mode);
 }
});
test('15m confirmation keeps the frozen ceiling and is persisted after the close, never an entry gate',()=>{
 const r=observeFastLtb(opts);
 assert.equal(laterQuarter(stream,symbol,r,quarter-1),null);
 assert.equal(laterQuarter(stream,symbol,r,quarter),null);
 const q=laterQuarter(stream,symbol,r,quarter+1000);
 assert.equal(q.close,.06137);
 assert.equal(q.state,'FECHOU_ACIMA');
 const event={symbol,structureAudit:{fastLtb:r},entryJournal:{ledgerConfirmed:true}};
 const state={signalDiagnostics:{recent:[event]}};
 assert.equal(recordFastQuarters(state,stream,quarter+1000),true);
 assert.deepEqual(event.entryJournal.fastLtb15m,q);
 assert.equal(recordFastQuarters(state,stream,quarter+1001),false);
 assert.equal(laterQuarter({closedWindow:(...a)=>stream.closedWindow(...a).map(x=>({...x,close:.0534}))},symbol,r,quarter+1000).state,'DEVOLVEU');
});

test('a selected arming candidate can open via E3, still subject to original power and risk gates',async()=>{
 const {createRuntime}=require('../cloud-worker/legacy-v14-runtime');
 const {evaluateOriginal}=require('../cloud-worker/legacy-v14-entry');
 const {validateLegacyPaper}=require('../cloud-worker/paper-legacy-live');
 const at=cross+2000, clock=()=>at;
 // Synthetic panel context on real SKYAI price bars. Not a reconstructed live fill.
 const coin={price:.05424,__panelRank:1,'oi:5m':2500000,'oi_trend:5m':5,'oi_trend:4h':30,
 'lsr:5m':1.05,'lsr_trend:5m':-1,'exp_btc:5m':4,'exp_btc:1h':2,'exp:5m':3,'exp:1m':1,'rsi:5m':50,
 'range_level:5m':4,'range_level:15m':4,'range_level:1h':4,'trades_minute:1m':2000,'trades:1D':1000000};
 const base=createRuntime({clock}).panel.evaluateSuperFunnel({[symbol]:coin}).top5Seed[0];
 assert.ok(base);
 const candidate={...base,bucket:'E3_NEW_OPPORTUNITY',bucketState:'ARMING'};
 const live=row('5m',[cross-2*60000,.05336,.05454,.05229,.05422,cross+3*60000-1]);
 live.marketObservedAtMs=at-100;
 const bars=[...windows['5m'],live].map(x=>({...x,volume:10000,quoteVolume:10000,observedBuyQuote:6000,takerBuyVol:6000,rawVolCoin:100,trades:1000}));
 const cfg={leverage:10,capitalUsd:10000,riskPerTradePct:0.5,maxStopPct:3.5,partialTakePct:25};
 const args={candidate,sym:symbol,tf:'5m',rows:bars,source:'DIRECT_USD_M_WEBSOCKET',nativeInputs:{asOfMs:at-500},cfg,clock};
 assert.equal((await evaluateOriginal(args)).signal,null);
 const out=await evaluateOriginal({...args,fastStream:stream});
 assert.equal(out.signal?.strategyKey,'E3',out.veto);
 assert.equal(out.radarEntry.structureAudit.entryDecision.reason,'PAPER_E3_LTB5M_FECHAMENTO1M');
 const {legacyReceipt}=out.radarEntry.structureAudit;
 const params={symbol,side:'LONG',tf:'5m',setup:'E3',entry:out.signal.entry,stop:out.signal.stop,nowMs:at};
 assert.equal(validateLegacyPaper(legacyReceipt,params).ok,true);
 assert.equal(validateLegacyPaper({...legacyReceipt,fastLtb:{...legacyReceipt.fastLtb,ceiling:1}},params).ok,false);
 assert.equal((await evaluateOriginal({...args,fastStream:stream,candidate:{...candidate,oiEff:0}})).signal,null);
 assert.equal((await evaluateOriginal({...args,fastStream:stream,cooldown:{allowed:false,reason:'cooldown'}})).veto,'cooldown');
 // Same real price fixture, with the original route already qualified.
 // Simulate a fresh tick near the 45s fast expiry and the canonical ledger
 // committing just after it: a regular legacy receipt remains valid.
 const lateAt=cross+40000;
 const armed={...args,candidate:{...candidate,bucketState:'TRIGGERED'},
   rows:[...bars.slice(0,-1),{...bars.at(-1),marketObservedAtMs:lateAt-100}],
   nativeInputs:{asOfMs:lateAt-500},clock:()=>lateAt};
 const original=await evaluateOriginal(armed);
 const coincident=await evaluateOriginal({...armed,fastStream:stream});
 assert.ok(original.signal,original.veto);assert.ok(coincident.signal,coincident.veto);
 const audit=coincident.radarEntry.structureAudit;
 assert.equal(audit.entryDecision.reason,'LEGADO_V14_ORIGINAL');
 assert.equal(audit.fastLtb,undefined);
 assert.equal(audit.fastLtbCheck.originalAlreadyQualified,true);
 assert.equal(audit.fastLtbCheck.evidence.crossMs,cross);
 assert.equal(audit.legacyReceipt.fastLtb,undefined);
 assert.equal(validateLegacyPaper(audit.legacyReceipt,{...params,entry:coincident.signal.entry,stop:coincident.signal.stop,nowMs:cross+46000}).ok,true);
 assert.equal(coincident.signal.entry,original.signal.entry);
 assert.equal(coincident.signal.stop,original.signal.stop);
});

test('the first minute of a new 5m candle accepts normal final-candle publication latency, never future bars',()=>{
 const {checkFastLtb}=require('../cloud-worker/paper-fast-ltb');
 const at=1797903960000+2000; // 22:46:02, first hypothetical minute after 22:45
 const five=windows['5m'];
 const b5=five.at(-1);
 assert.equal(b5.marketCloseTimeMs+1,at-62000);
 const start=at-62000;
 const prev={...windows['1m'][0],marketOpenTimeMs:start-60000,marketCloseTimeMs:start-1,marketObservedAtMs:start+1,close:.05335,open:.05254,high:.0535,low:.05213};
 const micro={...prev,marketOpenTimeMs:start,marketCloseTimeMs:start+59999,marketObservedAtMs:start+60001,
   open:.05336,high:.0541,low:.05229,close:.0538};
 const input={...opts,now:at,livePrice:.0539};
 const makeStream=(delay,bar=micro)=>({closedWindow:(_,tf,limit)=>tf==='1m'?[prev,bar]:
   tf==='5m'?[...five.slice(0,-1),{...b5,marketObservedAtMs:start+delay}].slice(-limit):[]});
 const good=checkFastLtb({...input,stream:makeStream(1200)});
 assert.equal(good.event.ceiling,.0535);
 assert.equal(good.event.freezeMs,start+5000);
 assert.equal(good.event.ceilingObservedMs,start+1200);
 assert.equal(checkFastLtb({...input,stream:makeStream(6000)}).state,'HISTORICO_5M_SEM_TETO_CAUSAL');
 assert.equal(checkFastLtb({...input,stream:makeStream(1200,{...micro,close:.0534})}).state,'PAVIO_SEM_FECHAMENTO');
 assert.equal(checkFastLtb({...input,livePrice:.0534,stream:makeStream(1200)}).state,'DEVOLVEU_TETO_ANTES_ABERTURA');
});

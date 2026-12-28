'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const {createRuntime,REFERENCE_COMMIT}=require('../cloud-worker/legacy-v14-runtime.js');
const {evaluateOriginal}=require('../cloud-worker/legacy-v14-entry.js');
const {validateLegacyPaper}=require('../cloud-worker/paper-legacy-live.js');
const sym='SAMPLEUSDT', tf='5m', step=300000, open=1800000000000, at=open+20000;
const clock=()=>at;
const cfg={leverage:20,capitalUsd:10000,riskPerTradePct:0.5,partialTakePct:20,maxStopPct:3.5};
function tape(symbol=sym,period=tf,width=step,len=240){
 const anchor=Math.floor(at/width)*width;
 return Array.from({length:len},(_,i)=>{
   const start=anchor-(len-1-i)*width, price=100+(i%5)*0.01;
   return {time:start/1000,marketOpenTimeMs:start,marketCloseTimeMs:start+width-1,
     marketObservedAtMs:i===len-1?at-100:start+width+20,marketSource:'BINANCE_USDM',marketSymbol:symbol,marketTf:period,
     open:price,close:price+0.12,high:price+0.15,low:price-0.05,volume:10000,quoteVolume:10000,
     rawVolCoin:100,takerBuyVol:6000,observedBuyQuote:i===len-1?null:6000,trades:1000};
 });
}
function fixture(){
 const runtime=createRuntime({clock});
 const coin={price:100,__panelRank:1,'oi:5m':2500000,'oi_trend:5m':5,'oi_trend:4h':30,
 'lsr:5m':1.05,'lsr_trend:5m':-1,'exp_btc:5m':4,'exp_btc:1h':2,'exp:5m':3,'exp:1m':1,'rsi:5m':50,
 'range_level:5m':4,'range_level:15m':4,'range_level:1h':4,'trades_minute:1m':1000,'trades:1D':1000000};
 const candidate=runtime.panel.evaluateSuperFunnel({[sym]:coin}).top5Seed[0];
 assert.ok(candidate);assert.equal(candidate.bucketState,'TRIGGERED');
 return {runtime,candidate,sym,tf,rows:tape(),c1h:tape(sym,'1h',3600000,96),c4h:tape(sym,'4h',14400000,72),
   btcRows:tape('BTCUSDT'),source:'DIRECT_USD_M',nativeInputs:{asOfMs:at-500},cfg,clock};
}
test('immutable historical source blobs match the reference revision',()=>{
 const dir=path.resolve(__dirname,'../cloud-worker/legacy-v14');
 const manifest=require(path.join(dir,'manifest.json'));
 assert.equal(manifest.commit,REFERENCE_COMMIT);
 assert.equal(manifest.commit,'448302c6cf8d691b8fd4f3d8ec3a1fc784b1ac20');
 for(const [file,sha] of Object.entries(manifest.files)){
   const b=fs.readFileSync(path.join(dir,file));
   assert.equal(crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),sha,file);
 }
});
test('original optimizer is actually invoked, and published strategy/stop/targets match original evaluation',async()=>{
 const x=fixture();let called=0;
 const engine=x.runtime.engine, original=engine.runFullOptimization;
 engine.runFullOptimization=(params)=>{const out=original(params);assert.ok(out.features.length>=45);called++;return out;};
 const expected=await x.runtime.audit(x.candidate,tf,{[sym+':'+tf]:x.rows,[sym+':1h']:x.c1h,[sym+':4h']:x.c4h,['BTCUSDT:'+tf]:x.btcRows});
 assert.equal(called,1);
 assert.equal(expected.readyToEnter,true);
 const out=await evaluateOriginal({...x,cfg:{...x.cfg,minOiTrend:1000}});
 assert.ok(out.signal,out.veto);
 assert.deepEqual(out.radarEntry.structureAudit.legacyOriginal,expected);
 assert.equal(out.signal.stop,expected.plan.stop);
 assert.equal(out.signal.liq1,expected.plan.liq1);
 assert.equal(out.signal.target,expected.plan.target);
 assert.equal(out.signal.beTriggerRoePct,8);
 assert.equal(out.signal.beTriggerPrice,expected.plan.entry*1.008);
 assert.equal(out.signal.mlProb,null);
 assert.equal(out.signal.mlEntryV3?.asOfMs,at);
 assert.equal(out.signal.mlEntryV3?.eventId,out.radarEntry.structureAudit.legacyReceipt.eventId);
 assert.equal(out.signal.mlEntryV3?.vec16.length,16);
 assert.equal(out.signal.vec16,null,'collection must not re-enable the legacy online learner');
 assert.equal(validateLegacyPaper(out.radarEntry.structureAudit.legacyReceipt,{symbol:sym,side:'LONG',tf,setup:out.signal.strategyKey,entry:out.signal.entry,stop:out.signal.stop,nowMs:at}).ok,true);
});
test('arming, invalid tape and HTTP 451 cannot open, and risk refusal does not change the old verdict',async()=>{
 const a=fixture();a.candidate.bucketState='ARMING';
 assert.equal((await evaluateOriginal(a)).signal,null);
 const b=fixture();b.rows.at(-1).marketSource='BINANCE_SPOT';
 assert.equal((await evaluateOriginal(b)).coverageStatus,'DATA_UNAVAILABLE');
 const c=fixture();c.failure='USD_M_HTTP_451';
 assert.equal((await evaluateOriginal(c)).veto,'USD_M_HTTP_451');
 const d=fixture();d.cooldown={allowed:false,reason:'cooldown_ativo'};
 const out=await evaluateOriginal(d);assert.equal(out.signal,null);assert.equal(out.radarEntry.audit.routeApproved,true);assert.equal(out.veto,'cooldown_ativo');
});
test('new operational structural settings use the un-clamped anchor and adapt leverage without altering the original audit',async()=>{
 const x=fixture();
 const old=await evaluateOriginal(x);
 assert.ok(old.signal);
 const live=await evaluateOriginal({...x,cfg:{...x.cfg,stopMode:'STRUCTURAL',adaptiveLeverageEnabled:true,leverage:15,riskBudgetRoePct:11}});
 assert.ok(live.signal,live.veto);
 const risk=live.radarEntry.structureAudit.structuralRisk;
 assert.equal(risk.ok,true);
 assert.equal(live.signal.stop,risk.stop);
 assert.equal(live.signal.leverage,risk.leverage);
 assert.ok(-risk.estimatedStopRoePct<=11);
 assert.equal(live.signal.target,old.signal.target);
 assert.deepEqual(live.radarEntry.structureAudit.legacyOriginal,old.radarEntry.structureAudit.legacyOriginal);
 const denied=await evaluateOriginal({...x,cfg:{...x.cfg,stopMode:'STRUCTURAL',adaptiveLeverageEnabled:true,maxStopPct:0.01}});
 assert.equal(denied.signal,null);
 assert.equal(denied.veto,'PAPER_STOP_ESTRUTURAL_ACIMA_TETO');
});

test('Desk ROE goes through original signal with explicit zero and spot conversion',async()=>{
 for(const roe of [0,4,12,27]){
   const x=fixture();
   const {signal}=await evaluateOriginal({...x,cfg:{...x.cfg,beTriggerRoePct:roe}});
   assert.equal(signal.beTriggerRoePct,roe);
   assert.equal(signal.beTriggerSpotPct,roe/signal.leverage);
   assert.equal(signal.beTriggerPrice,roe?signal.entry*(1+roe/signal.leverage/100):null);
   assert.ok(signal.stop<signal.entry);
 }
});

test('native boundary retry re-evaluates the same original candidate only after authentic fresh export',async()=>{
 const {createPaperBoundarySync}=require('../cloud-worker/paper-boundary-sync');
 const x=fixture(),old=open-200,fresh=open+19200;
 const prior=await evaluateOriginal({...x,nativeInputs:{asOfMs:old}});
 assert.equal(prior.signal,null);assert.equal(prior.veto,'LEGADO_V14_SNAPSHOT_EASSETS_FORA_DA_VELA');
 let time=at,reads=0,lookups=0;
 const paper={rows:x.rows,audit:{source:x.source,failure:null}};
 const call={symbol:sym,tf,paper,coin:{__paperInputs:{asOfMs:old}},candidate:x.candidate};
 const align=createPaperBoundarySync({
   now:()=>time,readSnapshot:()=>({ts:++reads===1?old:fresh}),sleep:async ms=>{time+=ms},
   lookup:snapshot=>{lookups++;return new Map([[sym,{candidate:x.candidate,coin:{__paperInputs:{asOfMs:snapshot.ts}}}]]);},
   readTape:()=>paper
 });
 const y=await align(call);
 assert.equal(y.receipt.previousSnapshotMs,old);assert.equal(y.receipt.snapshotMs,fresh);assert.equal(lookups,1);
 const res=await evaluateOriginal({...x,nativeInputs:y.coin.__paperInputs,rows:y.paper.rows,candidate:y.candidate,clock:()=>time});
 assert.ok(res.signal,res.veto);assert.equal(res.radarEntry.structureAudit.entryDecision.data.asOfMs,fresh);
 const mismatch=createPaperBoundarySync({now:()=>at,readSnapshot:()=>({ts:fresh}),readTape:()=>assert.fail('different mold never reads tape'),
  sleep:async()=>assert.fail('fresh snapshot found'),lookup:()=>new Map([[sym,{candidate:{...x.candidate,bucket:'DIFFERENT'},coin:{__paperInputs:{asOfMs:fresh}}}]])});
 assert.equal(await mismatch(call),null);
 let timed=at,polls=0;
 const waiting=createPaperBoundarySync({now:()=>timed,readSnapshot:()=>{polls++;return {ts:old}},readTape:()=>assert.fail('no genuine receipt'),
  sleep:async ms=>{timed+=ms},lookup:()=>assert.fail('no fresh snapshot')});
 assert.equal(await waiting(call),null);assert.equal(timed,at+3500);assert.equal(await waiting(call),null);assert.equal(timed,at+3500);
 assert.ok(polls<=12);
});

test('minimum lot remains non-executable; causal SHADOW receipt records planned vs exchange minimum',async()=>{
 const x=fixture(),rules={minQty:.001,maxQty:100000,stepSize:.001,minNotional:5};
 const config={...x.cfg,leverage:10,capitalUsd:44.19459765,paperSessionId:'PAPER_TEST',paperOrderRules:()=>rules,
   paperMarginRiskV2:true,paperMarginPct:1,paperLossRoePct:50,riskPerTradePct:.5,stopMode:'STRUCTURAL',adaptiveLeverageEnabled:true};
 const out=await evaluateOriginal({...x,cfg:config});
 assert.equal(out.veto,'PAPER_LOTE_ABAIXO_MINIMO_USDM');assert.equal(out.signal,null);
 const shadow=out.radarEntry.structureAudit.lotMinimumShadow;
 assert.equal(shadow.mode,'SHADOW_ONLY');assert.equal(shadow.executable,false);assert.equal(shadow.ledgerConfirmed,false);
 assert.equal(shadow.eventId,out.radarEntry.structureAudit.legacyReceipt.eventId);
 assert.equal(shadow.marginLimitUsd,config.capitalUsd*.01);
 assert.equal(shadow.lossLimitUsd,shadow.marginLimitUsd*.5);
 assert.ok(shadow.planned.notionalUsd<rules.minNotional);
 assert.ok(shadow.minimum.notionalUsd>=rules.minNotional);
 assert.ok(shadow.planned.marginUsd<=shadow.marginLimitUsd);
 assert.ok(shadow.planned.estimatedLossUsd<=shadow.lossLimitUsd);
 assert.equal(out.radarEntry.plan.valid,false);
 const feasible=await evaluateOriginal({...fixture(),cfg:{...config,capitalUsd:10000}});
 assert.ok(feasible.signal,feasible.veto);
 assert.equal(feasible.radarEntry.structureAudit.lotMinimumShadow,undefined);
 const earlierVeto=await evaluateOriginal({...fixture(),cfg:config,cooldown:{allowed:false,reason:'cooldown_ativo'}});
 assert.equal(earlierVeto.veto,'cooldown_ativo');assert.equal(earlierVeto.radarEntry.structureAudit.lotMinimumShadow,undefined);
});

test('boundary alignment recovers a delayed native snapshot beyond first 45s, without changing setup or accepting old candle',async()=>{
 const {createPaperBoundarySync}=require('../cloud-worker/paper-boundary-sync');
 const x=fixture(),old=open-60000,fresh=open+60000,atLate=open+90000;
 const paper={rows:x.rows,audit:{source:x.source,failure:null}};
 const call={symbol:sym,tf,paper,coin:{__paperInputs:{asOfMs:old}},candidate:x.candidate};
 const align=createPaperBoundarySync({now:()=>atLate,readSnapshot:()=>({ts:fresh}),
   sleep:async()=>assert.fail('fresh data already available'),readTape:()=>paper,
   lookup:()=>new Map([[sym,{candidate:x.candidate,coin:{__paperInputs:{asOfMs:fresh}}}]])});
 assert.equal((await align(call)).receipt.snapshotMs,fresh);
});

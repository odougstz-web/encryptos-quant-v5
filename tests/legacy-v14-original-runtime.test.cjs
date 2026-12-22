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

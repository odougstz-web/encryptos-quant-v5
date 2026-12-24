'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRuntime}=require('../cloud-worker/legacy-v14-runtime');
const {evaluateOriginal}=require('../cloud-worker/legacy-v14-entry');
const {readLocalInvalidation,refineTrendlinePack,WAIT}=require('../cloud-worker/paper-ltb-validity');
const {evaluateLegacyLongEntry}=require('../js/strategy/legacy-paper-long-v14.cjs');
const {computeAutoTrendlines}=require('../cloud-worker/legacy-v14/js/market/trendlines-ltb');
const sym='SAMPLEUSDT';
const step={'1m':60000,'5m':300000};
function bar(tf,t,o,h,l,c,symbol=sym){
 const w=step[tf];return {time:t/1000,marketOpenTimeMs:t,marketCloseTimeMs:t+w-1,marketObservedAtMs:t+w,
  marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketSymbol:symbol,marketTf:tf,
  open:o,high:h,low:l,close:c,volume:10000,quoteVolume:10000,rawVolCoin:100,
  observedBuyQuote:6000,takerBuyVol:6000,trades:1000};
}
function fixture(){
 let state=4,p=100;const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
 let five=[],one=[];const start=1798041600000;
 for(let i=0;i<49;i++){
  const c=p+(rand()-.5)*4+(i<20?-.24:i<45?.48:-.03),h=Math.max(p,c)+rand(),l=Math.min(p,c)-rand(),t=start+i*300000;
  five.push(bar('5m',t,p,h,l,c));
  for(let j=0;j<5;j++){
   const o=p+(c-p)*j/5,k=p+(c-p)*(j+1)/5;
   one.push(bar('1m',t+j*60000,o,j===2?h:Math.max(o,k),j===2?l:Math.min(o,k),k));
  }p=c;
 }
 const now=start+49*300000+1000,clock=()=>now,price=p;
 const live=bar('5m',now-1000,p+.01,p+.015,p-.01,p);
 live.marketObservedAtMs=now-10;live.observedBuyQuote=null;
 const rows=[...five,live], runtime=createRuntime({clock});
 const coin={price:p,__panelRank:1,'oi:5m':2500000,'oi_trend:5m':5,'oi_trend:4h':30,'lsr:5m':1.05,
  'lsr_trend:5m':-1,'exp_btc:5m':4,'exp_btc:1h':2,'exp:5m':3,'exp:1m':1,'rsi:5m':50,
  'range_level:5m':4,'range_level:15m':4,'range_level:1h':4,'trades_minute:1m':1000,'trades:1D':1000000};
 const candidate=runtime.panel.evaluateSuperFunnel({[sym]:coin}).top5Seed[0];
 Object.assign(candidate,{bucket:'E3_NEW_OPPORTUNITY',bucketState:'TRIGGERED',preEngine:'E3_SWEEP_LTB'});
 const cfg={leverage:3,capitalUsd:10000,riskPerTradePct:.5,partialTakePct:25,maxStopPct:3.5};
 const stream={closedWindow:(s,tf,n)=>tf==='1m'?one.slice(-n):tf==='5m'?five.slice(-n):[]};
 return {sym,tf:'5m',now,price,clock,rows,one,five,candidate,cfg,source:'DIRECT_USD_M',nativeInputs:{asOfMs:now-500},microStream:stream,runtime};
}
test('executed historical authority loses both stale breakout trigger and score after actual local LTA failure',async()=>{
 const f=fixture();
 const original=await f.runtime.audit(f.candidate,'5m',{[sym+':5m']:f.rows},null);
 assert.equal(original.readyToEnter,true);assert.equal(original.chosenEngine.id,'E3_SWEEP_LTB');assert.equal(original.scores.E3,99);
 const out=await evaluateOriginal(f);
 assert.equal(out.veto,WAIT);assert.equal(out.signal,null);
 const a=out.radarEntry.structureAudit;assert.equal(a.legacyOriginal.scores.E3,99);assert.equal(a.refinedOriginal.scores.E3,66);
 assert.equal(a.refinedOriginal.ltbBroken,false);assert.equal(a.ltbValidity.removed.length,1);
 assert.equal(a.ltbValidity.removed[0].tf,'5m');assert.ok(a.ltbValidity.removed[0].breakMs<a.ltbValidity.failedAt);
 assert.equal(out.radarEntry.audit.effectiveTriggerApproved,false);
 assert.equal(out.radarEntry.monitoringState,'ARMING');
});
test('hard-stop watcher cannot resurrect an old invalidated E3 proof',async()=>{
 const f=fixture();
 const res=await evaluateOriginal({...f,reentry:{kind:'HARD_STOP',status:'READY',newWave:true,route:'STOP_SWEEP_RECLAIM'}});
 assert.equal(res.signal,null);
 assert.equal(res.veto,WAIT);
 assert.equal(res.radarEntry.structureAudit.hardStopRecovery.route,'STOP_SWEEP_RECLAIM');
});
test('missing, future, or wrong-contract micro history never fabricates a trendline veto',async()=>{
 const f=fixture(),wrong={closedWindow:(s,tf,n)=>f.microStream.closedWindow(s,tf,n).map(b=>({...b,marketSymbol:'OTHERUSDT'}))};
 for(const stream of [null,wrong,{closedWindow:(s,tf,n)=>f.microStream.closedWindow(s,tf,n).map(b=>({...b,marketObservedAtMs:f.now+1}))}]){
  const res=await evaluateOriginal({...f,microStream:stream});
  assert.equal(res.radarEntry.structureAudit.ltbValidity.state,'UNAVAILABLE');
  assert.notEqual(res.veto,WAIT);assert.equal(res.radarEntry.structureAudit.legacyOriginal.scores.E3,99);
 }
});
test('fresh breakout after local failure remains valid, old proof and future proof do not',()=>{
 const f=fixture();
 const local=readLocalInvalidation({symbol:sym,now:f.now,price:f.price,stream:f.microStream,entryRows:f.rows,entryTf:'5m'});
 const pack=computeAutoTrendlines(f.five,'5m',{strictBacktest:true,maxEvalIdx:f.five.length-1});
 const removed=refineTrendlinePack(pack,'5m',local,f.now);
 assert.equal(removed.pack.brokenLtb,null);assert.ok(removed.removed);
 const newer={...pack.brokenLtb,breakTime:(local.failedAt-300000)/1000};
 const fresh=refineTrendlinePack({...pack,ltb:newer,brokenLtb:newer},'5m',local,f.now);
 assert.equal(fresh.removed,null);
 const future={...newer,breakTime:f.now/1000};
 assert.ok(refineTrendlinePack({...pack,ltb:future,brokenLtb:future},'5m',local,f.now).removed);
 assert.equal(refineTrendlinePack(pack,'5m',{state:'STRUCTURE_NOT_INVALIDATED'},f.now).pack,pack);
});
test('independent historical spring and reload are still eligible without any LTB proof',()=>{
 const base={side:'LONG',candidate:{bucket:'E3_NEW_OPPORTUNITY',bucketState:'TRIGGERED',oiEff:2,maxTl:1,trMin1:900,hasSolidCause:false,accum:{maxRng:3},lsrSqueezeActive:false},
  curPx:100,boxHigh:101,effDistBaseAtr:1,closedTaker:1.01,ema21:100,distEma29Pct:0,anyLtbBroken:false,
  lowerWickPct:0,derivedEb:1,hftJump:1.22,closedBar:{open:100,close:99},liveBar:{open:101,close:100},candleShieldVeto:null};
 assert.equal(evaluateLegacyLongEntry({...base,fLive:{wyckoffSpringBull:true}}).winner.key,'E3_SWEEP_LTB');
 assert.equal(evaluateLegacyLongEntry({...base,candidate:{...base.candidate,bucket:'E2_PULLBACK'},fClosed:{wyckoffReaccumSweepLps:true},distEma29Pct:4}).winner.key,'E2_RELOAD_INCUBATOR');
});
test('anonymized, normalized native candle geometry controls: mixed intact waves and local failures',()=>{
 const cases=require('./fixtures/paper-ltb-local-geometry.json');assert.ok(cases.length>=10);
 for(const c of cases){
  const now=1800000000000+c.offset, frames={};
  for(const tf of ['1m','5m']){
   const end=Math.floor(now/step[tf])*step[tf],r=c.frames[tf];
   frames[tf]=r.map((a,i)=>bar(tf,end-(r.length-i)*step[tf],...a));
  }
  for(const cap of [80,144]){
   const local=readLocalInvalidation({symbol:sym,now,price:100,stream:{closedWindow:(s,tf,n)=>frames[tf].slice(-Math.min(n,cap))},entryRows:frames['5m'],entryTf:'5m'});
   assert.equal(local.state,c.expected,c.case+' '+cap);
  }
 }
});

'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {structuralRisk}=require('../cloud-worker/paper-structural-risk');
const {size}=require('../js/strategy/paper-execution');
function tape(low){
  return Array.from({length:65},()=>({open:99.7,high:100.1,low,close:99.9}));
}
const cfg={maxStopPct:5,adaptiveLeverageEnabled:true,leverage:15,riskBudgetRoePct:11};
test('structural stop is below the observed bottom, capped at 3.5% without clipping',()=>{
 const result=structuralRisk({rows:tape(97),entry:100,setup:'E3',cfg});
 assert.equal(result.maxStopPct,3.5);
 assert.equal(result.ok,false);
 assert.equal(result.reason,'PAPER_STOP_ESTRUTURAL_ACIMA_TETO');
 assert.ok(result.stop<97);
 assert.equal(result.leverage,undefined);
 const valid=structuralRisk({rows:tape(97.4),entry:100,setup:'E3',cfg});
 assert.equal(valid.ok,true);assert.ok(valid.stop<97.4);assert.ok(valid.stopDistPct<=3.5);
 assert.equal(valid.leverage,3);
 assert.ok(-valid.estimatedStopRoePct<=11);
});
test('stop distance defines leverage under the Desk cap and actual margin budget',()=>{
 const wide=structuralRisk({rows:tape(98),entry:100,setup:'E3',cfg});
 const tight=structuralRisk({rows:tape(99.5),entry:100,setup:'E3',cfg});
 assert.ok(wide.ok&&tight.ok);assert.ok(wide.leverage<tight.leverage);
 for(const r of [wide,tight]){
   assert.ok(r.leverage<=15);assert.ok(-r.estimatedStopRoePct<=11);
   const p=size(100,r.stop,10000,0.5,r.leverage);
   assert.ok(p.riskUsd<=50+1e-9);
 }
 assert.equal(structuralRisk({rows:tape(98),entry:100,setup:'E3',cfg:{...cfg,maxStopPct:2}}).ok,false);
 assert.equal(structuralRisk({rows:tape(99.5),entry:100,setup:'E3',cfg:{...cfg,leverage:4}}).leverage,4);
});
test('invalid structure or missing tape fails closed; fixed sizing still obeys structural cap',()=>{
 assert.equal(structuralRisk({rows:[],entry:100,setup:'E3',cfg}).ok,false);
 const c={...cfg,adaptiveLeverageEnabled:false,leverage:7};
 assert.equal(structuralRisk({rows:tape(98),entry:100,setup:'E3',cfg:c}).leverage,7);
 assert.equal(structuralRisk({rows:tape(95),entry:100,setup:'E3',cfg:c}).ok,false);
});
test('3x wide stop observation cannot approve a rejected plan or expand dollar risk',()=>{
 const {observeWideStop}=require('../cloud-worker/paper-structural-risk');
 const plan=Object.freeze({reason:'PAPER_STOP_ESTRUTURAL_ACIMA_TETO',ok:false,stop:84.71,stopDistPct:15.29});
 const preview=observeWideStop(plan,100,{...cfg,capitalUsd:10000,riskPerTradePct:0.5});
 assert.equal(preview.mode,'SHADOW_ONLY');
 assert.equal(preview.leverage,3);
 assert.ok(preview.riskUsd<=50.0000001);
 assert.equal(plan.ok,false);
 assert.equal(observeWideStop({ok:true},100,cfg),null);
});
test('new session derives leverage from loss on margin, not price cap; native lot never inflates',()=>{
 const modern={...cfg,paperMarginRiskV2:true,paperMarginPct:1,paperLossRoePct:50};
 const plan=structuralRisk({rows:tape(85),entry:100,setup:'E3',cfg:modern});
 assert.equal(plan.ok,true);assert.equal(plan.maxStopPct,null);assert.equal(plan.leverage,2);assert.ok(plan.stop<85);
 assert.ok(-plan.estimatedStopRoePct<=50);
 const {sizeWithMarketRules}=require('../js/strategy/paper-execution');
 const rules={minQty:.001,maxQty:1000,stepSize:.001,minNotional:5};
 const policy={marginPct:1,lossRoePct:50};
 const small=sizeWithMarketRules(.10476,.0887959069981,44.19459765,.5,3,rules,policy);
 assert.equal(small.reason,'PAPER_LOTE_ABAIXO_MINIMO_USDM');
 const large=sizeWithMarketRules(.10476,.0887959069981,1000,.5,3,rules,policy);
 assert.ok(large.ok);assert.ok(large.size.marginUsd<=10);assert.ok(large.size.riskUsd<=5);assert.ok(large.size.riskUsd/large.size.marginUsd<=.5);
 assert.equal(sizeWithMarketRules(.10476,.0887959069981,1000,.5,4,rules,policy).ok,false);
 assert.equal(structuralRisk({rows:tape(85),entry:100,setup:'E3',cfg:{...modern,adaptiveLeverageEnabled:false}}).ok,false);
});
test('settled funding is diary only, signed and idempotent with observed remaining qty',()=>{
 const {observeSettledFunding}=require('../cloud-worker/paper-funding-observation');
 const now=1800000000000,opened=now-8*3600000,pool={symbol:'TESTUSDT',source:'BINANCE_USDM',generatedAt:now,fundingSettlements:[
  {fundingTime:opened-3600000,rate:.001,markPrice:100},{fundingTime:now-3600000,rate:-.001,markPrice:100}]};
 const w={symbol:'TESTUSDT',side:'LONG',qtyInitial:10,partials:[{at:now-2*3600000,qty:3}]};
 const f=observeSettledFunding(w,pool,now,opened);
 assert.equal(f.observedNetUsd,.7);assert.equal(f.events.length,1);assert.equal(f.mode,'DIARY_ONLY');
 assert.deepEqual(observeSettledFunding({...w,paperFundingDiary:f},pool,now,opened),f);
 assert.equal(observeSettledFunding(w,null,now,opened).status,'UNAVAILABLE');
 assert.equal(observeSettledFunding({...w,partials:[{at:now-3600000,qty:3}]},pool,now,opened).events[0].status,'QUANTITY_UNCERTAIN');
});
test('E1 post-stop recovery stop respects a defended earlier native root without increasing planned loss',()=>{
 const now=1800000000010,unit=60000,symbol='TESTUSDT',end=Math.floor(now/unit)*unit;
 const closes=[97,97.4,97.2,96,97.1,97.6,98,98.5,98.3,98.8,99,98.9];
 const bars=closes.map((low,i)=>({marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketSymbol:symbol,marketTf:'1m',marketOpenTimeMs:end-(12-i)*unit,marketCloseTimeMs:end-(11-i)*unit-1,marketObservedAtMs:end-(11-i)*unit,low,high:100,open:99,close:99}));
 const stream={closedWindow:()=>bars}, rows=tape(98);rows.at(-1).marketSymbol=symbol;
 const cfg2={...cfg,paperMarginRiskV2:true,paperMarginPct:5,paperLossRoePct:50};
 const reentry={kind:'HARD_STOP',route:'STOP_NEW_DEFENDED_BASE',symbol,status:'READY',watchVersion:2,newWave:true,closedMs:end-13*unit,confirmedMs:end-unit,structuralStop:98,defendedLow:98.5,reclaimHigh:99.5,floor:97};
 const params={rows,entry:100,setup:'E1',cfg:cfg2,reentry,symbol,now};
 const old=structuralRisk(params),fresh=structuralRisk({...params,stream});
 assert.equal(fresh.rootFloor.low,96);assert.ok(fresh.stop<96);assert.ok(fresh.leverage<old.leverage);
 assert.ok(-fresh.estimatedStopRoePct<=-old.estimatedStopRoePct+1e-9);
 assert.equal(structuralRisk({...params,stream,setup:'E3'}).rootFloor,undefined);
 assert.equal(structuralRisk({...params,stream:{closedWindow:()=>bars.slice(1)}}).rootFloor,undefined);
 assert.equal(structuralRisk({...params,stream,reentry:{...reentry,closedMs:end-7*unit}}).rootFloor,undefined);
});

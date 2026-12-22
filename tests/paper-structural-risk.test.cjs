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

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {observeE3Refinement}=require('../cloud-worker/paper-e3-refinement-shadow');
const at=600001;
const receipt={ltbProof:{tf:'1h',breakMs:120001}};
function args(box='NO_CROSS',micro='SEM_CONFIRMACAO_1M'){
  return {setup:'E3',at,legacyReceipt:receipt,microGate:{setup:'E3',at,independent:false,defer:false,box:{state:box,crossMs:480000},micro:{state:micro,testAt:540000,closeAt:600000,decisionPx:100},resistance:{tf:'1m',projected:101}}};
}
test('returned actual 5m crossing and lost micro test are observations, never vetoes',()=>{
 const x=args('RETURNED','DEVOLVEU_TESTE_1M'),before=JSON.stringify(x),r=observeE3Refinement(x);
 assert.equal(r.mode,'SHADOW_ONLY');assert.equal(r.state,'REVIEW_LOCAL_TRAP');
 assert.deepEqual(r.reasons,['BOX_CROSS_RETURNED_AND_MICRO_TEST_LOST']);
 assert.equal(r.ltbReference.ageSec,480);
 assert.equal(JSON.stringify(x),before);
 for(const k of ['defer','approved','signal','veto'])assert.ok(!(k in r));
});
test('active local LTB with incomplete micro acceptance is distinguished from mere no-cross',()=>{
 const x=args();
 assert.deepEqual(observeE3Refinement(x).reasons,['LOCAL_LTB_ABOVE_PRICE_AND_NO_MICRO_ACCEPTANCE']);
 x.microGate.resistance=null;
 assert.equal(observeE3Refinement(x).state,'NO_SPECIFIC_TRAP_EVIDENCE');
 x.microGate.resistance={tf:'1m',projected:99};
 assert.equal(observeE3Refinement(x).state,'NO_SPECIFIC_TRAP_EVIDENCE');
});
test('independent Spring/new-base evidence prevails over identical micro failures',()=>{
 const x=args('RETURNED','DEVOLVEU_TESTE_1M');
 x.microGate.independent=true;
 assert.equal(observeE3Refinement(x).state,'INDEPENDENT_ACCEPTANCE_PRESERVED');
 x.microGate.independent=false;x.microGate.defer=true;
 assert.equal(observeE3Refinement(x).state,'BASELINE_WAIT');
});
test('E1 and E2 never acquire E3 observations; missing or future receipts remain insufficient',()=>{
 const x=args();assert.equal(observeE3Refinement({...x,setup:'E1'}),null);
 assert.equal(observeE3Refinement({...x,setup:'E2'}),null);
 assert.equal(observeE3Refinement({...x,microGate:null}).state,'INSUFFICIENT_RECEIPT');
 x.microGate.micro.closeAt=at+1;
 assert.equal(observeE3Refinement(x).state,'INSUFFICIENT_RECEIPT');
});
test('an accepted close and no obstruction does not flag a winner-like baseline',()=>{
 const x=args('ABOVE','ACIMA_NIVEL_RECUPERADO');
 assert.equal(observeE3Refinement(x).state,'NO_SPECIFIC_TRAP_EVIDENCE');
 x.microGate.box.state='WARMUP';
 assert.equal(observeE3Refinement(x).state,'INSUFFICIENT_RECEIPT');
});

'use strict';

// Observation only. The legacy E3 decision, execution, rank, risk and exits
// remain unchanged. This describes actual decision-time evidence, rather
// than interpreting an old macro LTB as a current micro entry confirmation.
function observeE3Refinement({setup,at,microGate,ltbValidity,legacyReceipt}={}){
  if(setup!=='E3')return null;
  const observed={version:1,mode:'SHADOW_ONLY',asOfMs:at,
    state:'INSUFFICIENT_RECEIPT',reasons:[]};
  if(!Number.isSafeInteger(at)||!microGate||microGate.at!==at||microGate.setup!=='E3')return observed;
  const {box,micro,resistance,independent}=microGate;
  const proof=legacyReceipt?.ltbProof||legacyReceipt?.ltbContextProof;
  if(Number.isSafeInteger(proof?.breakMs)&&proof.breakMs<=at){
    observed.ltbReference={tf:proof.tf,breakMs:proof.breakMs,ageSec:Math.floor((at-proof.breakMs)/1000)};
  }
  observed.localValidity=ltbValidity?.state??null;
  observed.box=box?.state??null;
  observed.micro=micro?.state??null;
  if(independent===true){
    observed.state='INDEPENDENT_ACCEPTANCE_PRESERVED';
    return observed;
  }
  if(microGate.defer===true){
    observed.state='BASELINE_WAIT';
    return observed;
  }
  if(independent!==false||!box||!micro||
    box.state==='WARMUP'||micro.state==='WARMUP'||
    !Number.isSafeInteger(micro.testAt)||!Number.isSafeInteger(micro.closeAt)||
    !(micro.testAt<micro.closeAt&&micro.closeAt<=at)||
    at-micro.closeAt>=60000)return observed;
  if(box.state==='RETURNED'&&Number.isSafeInteger(box.crossMs)&&
    box.crossMs<=micro.closeAt&&at-box.crossMs<300000&&
    micro.state==='DEVOLVEU_TESTE_1M')observed.reasons.push('BOX_CROSS_RETURNED_AND_MICRO_TEST_LOST');
  if(box.state==='NO_CROSS'&&resistance?.tf==='1m'&&
    Number.isFinite(resistance.projected)&&Number.isFinite(micro.decisionPx)&&
    resistance.projected>micro.decisionPx&&
    ['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.state))
    observed.reasons.push('LOCAL_LTB_ABOVE_PRICE_AND_NO_MICRO_ACCEPTANCE');
  observed.state=observed.reasons.length?'REVIEW_LOCAL_TRAP':'NO_SPECIFIC_TRAP_EVIDENCE';
  return observed;
}
module.exports={observeE3Refinement};

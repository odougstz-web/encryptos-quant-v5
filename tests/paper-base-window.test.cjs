'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {applyBaseWindow: apply} = require('../cloud-worker/paper-base-window');

function input(strategyKey='E3') {
  const meta = {symbol:'XUSDT', tf:'5m'};
  const radarEntry = {...meta, tier:'LEGACY_V14', side:'LONG', strategyKey,
    distBaseAtr:1, distEma29Pct:3.8, ts:125000, plan:{valid:true, stop:98},
    structureAudit:{entryDecision:{},legacyReceipt:{eventId:'original'}}};
  const paperEntryContext = {...meta, asOfMs:125000, setup:'E3', eventId:'original',
    close1mMs:120000, microAcceptance:{state:'ACIMA_TETO_1M', closeAt:120000}};
  return {radarEntry, signal:{paperEntryContext}};
}
for (const key of ['E1','E2','E3']) test(key+' waits for a pullback without changing the stop',()=>{
  const r=input(key);
  if(key!=='E3') { delete r.signal.paperEntryContext; r.radarEntry.distBaseAtr=2; }
  assert.equal(apply(r,true).signal,r.signal);
  for(const field of ['distBaseAtr','distEma29Pct']){
    const copy=structuredClone(r);
    copy.radarEntry[field]+=0.01;
    const blocked=apply(copy,true);
    assert.equal(blocked.signal,null);
    assert.equal(blocked.veto,'PAPER_WAIT_PULLBACK_TO_BASE');
    assert.equal(blocked.radarEntry.monitoringState,'ARMING');
    assert.deepEqual(blocked.radarEntry.plan,{valid:false,stop:98});
    assert.equal(blocked.radarEntry.structureAudit.entryDecision.executionVeto,blocked.veto);
  }
});
test('E3 requires the same event and latest completed minute',()=>{
  for(const change of [c=>c.symbol='OTHER',c=>c.eventId='old',c=>c.close1mMs=60000,
    c=>c.microAcceptance.closeAt=180000,c=>c.microAcceptance.state='DEVOLVEU_TESTE_1M',
    c=>c.microAcceptance.state='WARMUP',c=>c.microAcceptance.state='SEM_CONFIRMACAO_1M']){
    const r=input(); change(r.signal.paperEntryContext);
    assert.equal(apply(r,true).signal,null);
  }
  const r=input(); r.signal.paperEntryContext.microAcceptance.state='ACIMA_NIVEL_RECUPERADO';
  assert.ok(apply(r,true).signal);
});
test('disabled and unrelated paths plus earlier veto remain intact',()=>{
  const r=input(); r.radarEntry.distBaseAtr=null;
  assert.ok(apply(r,false).signal);
  assert.equal(apply(structuredClone(r),true).veto,'PAPER_WAIT_BASE_DATA');
  r.radarEntry.side='SHORT';
  assert.ok(apply(r,true).signal);
  const old={...input(),signal:null,veto:'EARLIER'};
  assert.equal(apply(old,true).veto,'EARLIER');
});

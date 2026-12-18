const test=require('node:test');
const assert=require('node:assert/strict');
const {recordSignalCandidate}=require('../cloud-worker/telegram-top3-notifier.js');

test('worker keeps contextual veto details as values and Firebase-compatible counter keys',()=>{
  const state={};
  const event={verdict:'VETOED',strategyKey:'E1',reason:'taker_contexto(0.84; minimo=1.15; WAIT_FLOW)'};
  recordSignalCandidate(state,event);
  recordSignalCandidate(state,event);
  recordSignalCandidate(state,{...event,reason:'a.b#$[]/c',strategyKey:'E2/3'});
  const d=state.signalDiagnostics;
  assert.equal(d.recent[1].reason,event.reason);
  assert.equal(d.totals.vetoed,3);
  assert.deepEqual(Object.values(d.byVeto),[2,1]);
  for(const key of [...Object.keys(d.byVeto),...Object.keys(d.byStrategy)]){
    assert.doesNotMatch(key,/[.#$\[\]\/]/);
  }
});

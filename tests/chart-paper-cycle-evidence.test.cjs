'use strict';
const test=require('node:test'), a=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const window={};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/ml/chart-analysis-2.js'),'utf8'),{window});
const {paperCycleEvidence}=window.EncryptosParts.chartAnalysis2({});
const symbol='TRUSTUSDT',at=1797893424027;
test('TRUST Top 1 with 5/44 official closes is unavailable, not vetoed or absent from ranking',()=>{
 const r=paperCycleEvidence({ts:at,sweepContext:{bySymbol:{[symbol]:{rank10:1,rank5:1}}},scanCoverage:{bySymbol:{[symbol]:{
   status:'DATA_UNAVAILABLE',reason:'USD_M_CONTIGUOUS_CLOSES_MISSING',paperKlines:{closedCandles:5,requiredClosedCandles:44}
 }}},scannedQueue:[]},symbol,at);
 a.deepEqual([r.status,r.rank5,r.closedCandles,r.requiredClosedCandles,r.positionId],['DATA_UNAVAILABLE',1,5,44,null]);
});
test('stale queue, approved analysis, execution block and confirmed opening stay distinct',()=>{
 const rad={ts:at,scannedQueue:[{symbol,verdict:'APPROVED'}]};
 a.equal(paperCycleEvidence(rad,symbol,at+120001).status,'CYCLE_UNAVAILABLE');
 a.equal(paperCycleEvidence(rad,symbol,at).status,'APPROVED');
 rad.entryJournal=[{symbol,stage:'EXECUTION_BLOCKED',reason:'limite'}];
 a.equal(paperCycleEvidence(rad,symbol,at).status,'EXECUTION_BLOCKED');
 rad.entryJournal=[{symbol,stage:'PAPER_OPEN_CONFIRMED',ledgerConfirmed:true,positionId:'paper_1'}];
 a.equal(paperCycleEvidence(rad,symbol,at).positionId,'paper_1');
});

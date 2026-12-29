'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createDecisionDiary,project,PATH,CAPACITY}=require('../cloud-worker/paper-decision-diary');
const {recordSignalCandidate,updateSignalCandidate}=require('../cloud-worker/telegram-top3-notifier');
function fake(){
  let checkpoint=null,rows={},writes=[],reads=[],failure=null,t=Date.now();
  const observe={read:async p=>{reads.push(p);if(failure==='read')throw Error('offline');return structuredClone(checkpoint);},write:async(p,patch)=>{
    assert.equal(p,PATH);writes.push(structuredClone(patch));if(failure==='before')throw Error('offline');
    for(const [path,value] of Object.entries(patch)){if(path==='checkpoint')checkpoint=structuredClone(value);else rows[path]=structuredClone(value);}
    if(failure==='after')throw Error('unconfirmed');return true;
  },now:()=>t};
  return {observe,get rows(){return Object.values(rows).sort((a,b)=>a.seq-b.seq)},get writes(){return writes},get reads(){return reads},get checkpoint(){return checkpoint},
    fail:x=>failure=x,tick:()=>++t};
}
const event=(ts,reason='PAPER_WAIT',extra={})=>({symbol:'SKYAIUSDT',side:'LONG',tf:'5m',strategyKey:'E3',cycle:1,signalId:'TG_SIG_1_SKYAIUSDT_LONG_1',ts,verdict:'VETOED',reason,entryJournal:{stage:'ANALYSIS_VETO',triggered:false,workerVersion:'5.6.51'},...extra});
test('same repeated veto is not repeated across cycles or worker rotations; changed veto and resumed veto survive',async()=>{
  const f=fake();let d=createDecisionDiary(f.observe);
  d.observeCycle([event(f.tick())]);await d.flush();
  d.observeCycle([event(f.tick(),'PAPER_WAIT',{signalId:'different',cycle:2})]);await d.flush();
  assert.equal(f.rows.length,1);assert.equal(f.writes.length,1);
  d=createDecisionDiary(f.observe);d.observeCycle([event(f.tick())]);await d.flush();assert.equal(f.writes.length,1);
  d.observeCycle([event(f.tick(),'PAPER_NEW_VETO')]);await d.flush();
  d.observeCycle([event(f.tick())]);await d.flush();assert.deepEqual(f.rows.map(x=>x.reason),['PAPER_WAIT','PAPER_NEW_VETO','PAPER_WAIT']);
  assert.deepEqual(f.reads,[PATH+'/checkpoint',PATH+'/checkpoint']);
});
test('final worker candidate preserves ledger-confirmed execution and veto; intake does not duplicate a selected symbol',async()=>{
  const f=fake(),d=createDecisionDiary(f.observe),state={};
  const sample=recordSignalCandidate(state,{...event(f.tick(),'vetado_auditoria'),verdict:'QUALIFIED',structureAudit:{entryDecision:{triggered:true,reason:'LEGADO_V14_ORIGINAL'}}});
  const coverage={bySymbol:{SKYAIUSDT:{status:'QUEUED_NO_REPORT',reason:'queued'},POWERUSDT:{status:'NOT_QUEUED',reason:'top10_fora_top5'}}};
  updateSignalCandidate(state,sample.signalId,{verdict:'SKIPPED',reason:'ledger_paper_erro: https://example.test?auth=SECRET'});
  d.observeCycle([sample],coverage,1);await d.flush();
  assert.equal(f.rows.length,2);assert.equal(f.rows[0].reason,'ledger_paper_erro');assert.equal(f.rows[0].ledgerConfirmed,false);
  assert.equal(f.rows[1].source,'WORKER_INTAKE');assert.equal(f.rows[1].reason,'top10_fora_top5');
  updateSignalCandidate(state,sample.signalId,{verdict:'OPENED',positionId:'PB_SKYAI_123',reason:'reserva_atomica_confirmada'});
  d.observeCycle([sample],coverage,2);await d.flush();
  assert.equal(f.rows.length,3);assert.equal(f.rows[2].positionId,'PB_SKYAI_123');assert.equal(f.rows[2].ledgerConfirmed,true);assert.equal(f.rows[2].stage,'PAPER_OPEN_CONFIRMED');
  assert.equal(state.signalDiagnostics.recent.length,1);assert.equal(state.signalDiagnostics.totals.opened,1);
});
test('uncertain write retries same atomic payload, no duplicate or lost state change, and read failure is fail-closed for diary only',async()=>{
  const f=fake(),d=createDecisionDiary(f.observe);f.fail('read');
  d.observeCycle([event(f.tick())]);await d.flush();assert.equal(f.writes.length,0);assert.equal(d.status().pending,1);
  f.fail('after');await d.flush();assert.equal(d.status().lastError,'IO_UNCONFIRMED');assert.equal(f.rows.length,1);
  d.observeCycle([event(f.tick(),'NEXT')]);f.fail(null);await d.flush();assert.deepEqual(f.writes[0],f.writes[1]);await d.flush();assert.deepEqual(f.rows.map(r=>r.seq),[1,2]);
  assert.equal(d.status().pending,0);assert.equal(d.status().lastError,null);
});
test('bounded ring rotates without clearing old account history; limited pending is explicit',async()=>{
  const f=fake(),d=createDecisionDiary({...f.observe,capacity:3,maxPending:2});
  for(let i=0;i<7;i++){d.observeCycle([event(f.tick(),'VETO_'+i)]);await d.flush();}
  assert.deepEqual(f.rows.map(x=>x.seq),[5,6,7]);assert.equal(d.status().firstSeq,5);assert.equal(d.status().lastSeq,7);
  f.fail('before');d.observeCycle([event(f.tick(),'VETO_7')]);await d.flush();d.observeCycle([event(f.tick(),'VETO_8')]);d.observeCycle([event(f.tick(),'VETO_9')]);assert.equal(d.status().dropped,1);
  f.fail(null);await d.handoff();assert.equal(d.status().pending,0);assert.equal(f.checkpoint.dropped,1);assert.equal(f.rows.length,3);assert.ok(f.writes.every(x=>Object.keys(x).every(k=>k==='checkpoint'||k.startsWith('rows/'))));
});
test('projection allowlists fields and codes; bounds row footprint; never trusts mock candidate as opening',()=>{
  const row=project(event(3,'🛡️ Escudo: Parede ASK (0.8R < 1.25R)',{structureAudit:{history:Array(600).fill({secret:'NO'})},verdict:'OPENED',positionId:'PB_fake',reasonExtra:'SECRET'}),4);
  assert.equal(row.reason,'LEGACY_ASK_WALL');assert.equal(row.ledgerConfirmed,false);assert.equal(row.positionId,null);assert.ok(JSON.stringify(row).length<576);assert.doesNotMatch(JSON.stringify(row),/SECRET|history|NO/);
  assert.equal(CAPACITY,4096);
});
test('real entry path collects final samples in finally and publishes only status through existing radar',()=>{
  const src=fs.readFileSync(require.resolve('../cloud-worker/telegram-top3-notifier'),'utf8');
  const start=src.indexOf('async function runCloudAlertCycle()');const call=src.indexOf('paperDecisionDiary.observeCycle(cycleSamples,scanCoverage,cycle)',start);
  assert.ok(call>src.indexOf('const ledgerCommit = await UnifiedPaperEngine.commitOpen',start));
  assert.ok(call>src.indexOf('await drainPaperEntryNotices(paperEntryNotices',start));
  assert.match(src.slice(call,call+130),/void paperDecisionDiary\.flush\(\)/);
  assert.match(src,/paperDecisionDiary:paperDecisionDiary\?\.status\(\)\|\|null/);
  assert.match(src,/write:\(path,changes\)=>fbReq\(path,'PATCH',changes,true,ACK_ONLY\)/);
});

test('shadow context changes are recorded without storing raw receipts',async()=>{
  const f=fake(),d=createDecisionDiary(f.observe);
  d.observeCycle([event(f.tick())]);await d.flush();
  d.observeCycle([event(f.tick(),'PAPER_WAIT',{structureAudit:{e3RefinementShadow:{state:'OBSERVED',raw:'SECRET'},lotMinimumShadow:{reason:'PAPER_LOTE_ABAIXO_MINIMO_USDM',raw:'SECRET'}}})]);await d.flush();
  assert.equal(f.rows.length,2);assert.equal(f.rows[1].e3ShadowState,'OBSERVED');assert.equal(f.rows[1].lotShadowState,'PAPER_LOTE_ABAIXO_MINIMO_USDM');assert.doesNotMatch(JSON.stringify(f.rows),/SECRET/);
});

test('entry timing receipt is compact and state changes are durable',async()=>{
 const f=fake(),d=createDecisionDiary(f.observe);
 d.observeCycle([event(f.tick(),'PAPER_E3_WAIT_DAMAGED_RANGE_ACCEPTANCE',{structureAudit:{entryWindow:{state:'WAIT_DAMAGED_RANGE_ACCEPTANCE',raw:'SECRET'}}})]);await d.flush();
 d.observeCycle([event(f.tick(),'PAPER_E3_WAIT_DAMAGED_RANGE_ACCEPTANCE',{structureAudit:{entryWindow:{state:'ACCEPTANCE_PRESERVED',raw:'SECRET'}}})]);await d.flush();
 assert.equal(f.rows.length,2);assert.equal(f.rows[0].entryWindowState,"WAIT_DAMAGED_RANGE_ACCEPTANCE");assert.equal(f.rows[1].entryWindowState,"ACCEPTANCE_PRESERVED");assert.doesNotMatch(JSON.stringify(f.rows),/SECRET/);
});

test('same wave first clock persists through intake/rotation, a different native proof gets its own clock',async()=>{
 const f=fake();let d=createDecisionDiary(f.observe); const at=f.tick();
 const identity=(key,scope='STRUCTURAL_ACCEPTANCE_ONLY')=>({mode:'SHADOW_ONLY',symbol:'SKYAIUSDT',state:'REUSED_EXECUTED_PROOF',proofKey:key,originPositionId:'PAPER_ROOT',liquidityScope:scope});
 d.observeCycle([event(at,'WAIT',{structureAudit:{waveIdentityShadow:identity('4h:1:2:3')}})]);await d.flush();
 const intake={bySymbol:{SKYAIUSDT:{status:'NOT_QUEUED',reason:'top10_fora_top5',ts:f.tick()}}};
 d.observeCycle([],intake);await d.flush();d=createDecisionDiary(f.observe);
 d.observeCycle([event(f.tick(),'WAIT',{structureAudit:{waveIdentityShadow:identity('4h:1:2:3','LOCAL_SWEEP_HELD')}})]);await d.flush();
 assert.equal(f.rows.at(-1).firstSelectedAt,at);assert.equal(f.rows.at(-1).proofFirstSeenAt,at);
 const next=f.tick();d.observeCycle([event(next,'WAIT',{structureAudit:{waveIdentityShadow:identity('4h:4:5:6')}})]);await d.flush();
 assert.equal(f.rows.at(-1).firstSelectedAt,at);assert.equal(f.rows.at(-1).proofFirstSeenAt,next);
});
test('wave identity remains rooted in the same canonical session across close and setup change, no local liquidity masquerading as parent',()=>{
 const {indexWaveOrigins,observeWaveIdentity}=require('../cloud-worker/paper-wave-memory');
 const symbol='SKYAIUSDT',session='session',p={tf:'4h',pivots:[{at:1},{at:2}],breakMs:3};
 const row=(id,at,status,entry,setup='E3',ses=session)=>({id,symbol,paperSessionId:ses,side:'LONG',source:'PAPER_CLOUD',status,entry,
  snapshot:{legacyPaperReceipt:{symbol,decidedMs:at,setup,ltbProof:p}}});
 const origins=indexWaveOrigins({a:row('A',10,'CLOSED',100),b:row('B',20,'OPEN',120,'E2'),c:row('OTHER',5,'CLOSED',50,'E1','different')},session,30);
 const receipt={symbol,decidedMs:30,ltbProof:p};
 const paidWave={symbol,asOfMs:30,state:'PAID_WAVE_BELOW_LEADER',leader:150,rootPositionId:'A'};
 const liquidation={symbol,asOfMs:30,stage:'UPPER_SWEEP_OBSERVED_ACCEPTED',nearShortUsd:10,regions:[{side:'SHORT_LIQ',held:true,level:110,lastAt:29,knownAt:15}]};
 const r=observeWaveIdentity({symbol,setup:'E1',now:30,price:120,receipt,origins:origins[symbol],paidWave,liquidation});
 assert.equal(r.state,'SAME_PAID_PARENT');assert.equal(r.originPositionId,'A');assert.equal(r.previousUses,2);
 assert.equal(r.liquidityScope,'LOCAL_SWEEP_HELD');assert.equal(r.parentLeader,150);
 const s=observeWaveIdentity({symbol,setup:'E2',now:30,price:120,receipt,origins:origins[symbol],liquidation:{...liquidation,stage:'MONITORING',accepted:true,nearShortUsd:0,regions:[]}});
 assert.equal(s.state,'REUSED_EXECUTED_PROOF');assert.equal(s.liquidityScope,'STRUCTURAL_ACCEPTANCE_ONLY');
 assert.equal(s.mode,'SHADOW_ONLY');assert.ok(!('defer' in s));
});

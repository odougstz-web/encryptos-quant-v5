const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const control = require('../js/core/engine-control-config.js');
const ledgerApi = require('../js/core/paper-account-ledger.js');
const panel = fs.readFileSync('js/ui/backtest-telegram-paper.js','utf8');

test('veto retains source detail or explicitly identifies a missing producer field', () => {
  const event = control.createDecisionEvent({symbol:'POWERUSDT',stage:'RISK',verdict:'VETO',vetoReason:'stop_excedido'});
  assert.equal(event.reasonCode,'stop_excedido');
  assert.equal(event.reason,'stop_excedido');
  assert.equal(control.createDecisionEvent({stage:'RISK',verdict:'VETO'}).reasonCode,'RISK_VETO_MISSING_DETAIL');
});

test('ledger rejects lookalike hosts before transmitting credentials', async () => {
  let calls=0;
  const ledger=ledgerApi.createFirebaseLedger({dbUrl:'https://x.firebaseio.com.invalid',fetchImpl:async()=>calls++});
  await assert.rejects(ledger.read(),/URL/);
  assert.equal(calls,0);
});

test('Radar checks worker identity, avoids repeated migration and never confirms a failed read', async () => {
  const messages=[];
  let reads=0, key='a', offline=false;
  const snapshot={positions:{}, account:{equityUsd:50}, migrations:{browser_v1:{completedAt:1},cloud_v1:{completedAt:1}}};
  const ledger={getDatabaseKey:()=> 'a',read:async()=>{
    reads++;
    if(offline) throw Error('Load failed');
    return snapshot;
  },reconcile:async()=>({}),saveReconciliation:async()=>{}};
  const env={root:{},STATE:{curation:{}},renderWidget(){},getPaperLedger:()=>ledger,paperLedgerLastReconcileAt:0,
    toast:(text,type)=>messages.push(type),fbReq:async path=>path==='telegram_cloud_state'?{updatedAt:Date.now(),paperLedgerDatabaseKey:key}:
    path==='ml_curation_vault'?null:{}};
  vm.createContext(env);
  vm.runInContext(panel.slice(panel.indexOf('  async function reconcilePaperLedger'),panel.indexOf('  // Every dashboard read'))+
    panel.slice(panel.indexOf('  async function syncAllCloudAndLocal'),panel.indexOf('  async function togglePauseCloudBot')),env);
  await env.syncAllCloudAndLocal(true);
  assert.equal(reads,2);
  assert.equal(env.STATE.cloudState.paperLedgerDatabaseKey,'a');
  key='b';
  await env.syncAllCloudAndLocal(true);
  assert.equal(reads,2);
  assert.equal(env.STATE.paperLedgerHealth.mode,'CONFIG_MISMATCH');
  key='a'; offline=true;
  await env.syncAllCloudAndLocal(true);
  assert.deepEqual(messages,['ok','warn','warn']);
  assert.equal(env.STATE.lastLedgerError.code,'LEDGER_SYNC_FAILED');
});

test('requested switch is not a heartbeat or proof of readiness', () => {
  const cfg={paused:true,operational:{paused:false},configRevision:'r1'};
  const radar={ts:500,activeConfig:{unifiedPaper:true,operationalStateKnown:true,paused:false,configRevision:'r1'},paperLedger:{ready:true,migrationsReady:true}};
  assert.equal(control.paperStatus(cfg,radar,501).active,true);
  assert.equal(control.paperStatus(cfg,radar,499).confirmed,false);
  assert.equal(control.paperStatus(cfg,radar,120501).confirmed,false);
  assert.equal(control.paperStatus({...cfg,configRevision:'r2'},radar,501).confirmed,false);
  radar.paperLedger.migrationsReady=false;
  assert.equal(control.paperStatus(cfg,radar,501).label,'Migração pendente');
});

test('worker projects committed P&L and remaining exposure only once after partials', () => {
  const state={account:{initialEquityUsd:100,equityUsd:102,realizedNetUsd:2},positions:{
    a:{status:'OPEN',marginUsd:10,notionalUsd:100,remainingFraction:.6},
    b:{status:'CLOSED',marginUsd:40,notionalUsd:400,remainingFraction:1}}};
  const summary=ledgerApi.accountSummary(state);
  assert.equal(summary.marginUsd,6);
  assert.equal(summary.notionalUsd,60);
  assert.equal(summary.openCount,1);
  assert.equal(summary.equityUsd,102);
  delete state.positions.a.marginUsd;
  assert.equal(ledgerApi.accountSummary(state).marginUsd,null);
  assert.equal(ledgerApi.accountSummary(null),null);
});

test('chart separates adjacent micro prices and never formats missing prices as zero', () => {
  const window={};
  vm.runInNewContext(fs.readFileSync('js/ui/chart-format.js','utf8'),{window});
  const {fmtPrice}=window.EncryptosParts.chartFormat({});
  assert.notEqual(fmtPrice(0.00000021),fmtPrice(0.00000022));
  assert.equal(fmtPrice(null),'--');
  assert.equal(fmtPrice(110000),'110000.0');
});

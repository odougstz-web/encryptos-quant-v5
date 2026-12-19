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
  let reads=0, key='a', offline=false, lag=0;
  const snapshot={positions:{}, account:{equityUsd:50}, migrations:{browser_v1:{completedAt:1},cloud_v1:{completedAt:1}}};
  const ledger={getDatabaseKey:()=> 'a',read:async()=>{
    reads++;
    if(offline) throw Error('Load failed');
    return snapshot;
  },reconcile:async()=>({}),saveReconciliation:async()=>{}};
  const env={root:{},STATE:{curation:{}},renderWidget(){},getPaperLedger:()=>ledger,paperLedgerLastReconcileAt:0,
    toast:(text,type)=>messages.push(type),fbReq:async path=>path==='telegram_cloud_state'?{updatedAt:Date.now(),paperLedgerDatabaseKey:key}:
    path==='ml_curation_vault'?null:path==='desk_live_radar'?{ts:Date.now()-lag}:{}};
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
  assert.equal(env.STATE.lastLedgerError.code,'LEDGER_SYNC_FAILED');
  offline=false;lag=60*60*1000;
  await env.syncAllCloudAndLocal(true);
  assert.deepEqual(messages,['ok','warn','warn','warn']);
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

test('legacy worker, stale cycle, revision mismatch and paused command are distinct',()=>{
  const radar={ts:100,version:'5.1.0',activeConfig:{unifiedPaper:true,paused:false}};
  const cfg={paused:false,configRevision:'r2'};
  const status=()=>control.paperStatus(cfg,radar,110);
  assert.match(status().label,/5.1.0/);
  assert.equal(status().confirmed,false);
  assert.match(control.paperStatus(cfg,radar,130000).label,/desatualizado/);
  radar.version='5.4.0';
  radar.activeConfig.operationalStateKnown=true;
  assert.equal(status().label,'Revisão pendente');
  radar.activeConfig.paused=true;
  assert.equal(status().label,'Comando ainda não aplicado');
});

test('EDEN shows only the current Cloud timeframe and veto even with a different Radar signal',()=>{
  const radar={ts:100,scannedQueue:[{symbol:'EDENUSDT',tf:'1h',side:'LONG',verdict:'VETOED',vetoReason:'trades_abaixo_mediana20(0.93x)'}]};
  assert.match(control.workerVerdict(radar,'EDENUSDT',110),/1h.*Vetada.*0.93×.*mediana/);
  assert.match(control.workerVerdict(radar,'EDENUSDT',130000),/sem análise recente/);
  assert.match(control.workerVerdict(radar,'FRAXUSDT',110),/fora do último lote/);
});

test('an approved scan reports a refused reservation only on an exact signal match',()=>{
  const radar={ts:100,scannedQueue:[{symbol:'EDENUSDT',signalId:'new',verdict:'APPROVED'}],
    paperShadow:{rows:[{symbol:'EDENUSDT',comparisonId:'old',decisions:[
      {engine:'CANONICAL_EXECUTION_GATE',verdict:'SKIPPED',reason:'limite de margem'}]}]}};
  assert.doesNotMatch(control.workerVerdict(radar,'EDENUSDT',110),/margem/);
  radar.paperShadow.rows[0].comparisonId='new';
  assert.match(control.workerVerdict(radar,'EDENUSDT',110),/recusada.*margem/);
});

test('manual audit rejects missing prices and awaits exactly one Paper decision',async()=>{
  const btn={},notices=[];
  let finish,calls=0;
  const modal={analysis:{symbol:'EDENUSDT',telemetry:{}}};
  const sandbox={box:{querySelector:()=>btn},STATE:{modal},toast:(text,type)=>notices.push([text,type]),
    renderWidget(){},root:{EncryptosPaperTelegram:{openPaperPosition(){
      calls++;
      return new Promise(resolve=>{finish=resolve;});
    }}}};
  const start=panel.indexOf("    var btnOrder = box.querySelector('#eq-tgp-btn-order');");
  assert.ok(start>=0);
  vm.runInNewContext(panel.slice(start,panel.indexOf('\n  }',start)),sandbox);
  await btn.onclick();
  assert.equal(calls,0);
  modal.analysis.telemetry.livePrice=0.09;
  const pending=btn.onclick();
  await btn.onclick();
  assert.equal(calls,1);
  assert.equal(notices.length,1);
  finish({ok:false,reason:'Margem insuficiente'});
  await pending;
  assert.match(notices[1][0],/Margem insuficiente/);
  assert.equal(notices[1][1],'warn');
  assert.equal(btn.disabled,false);
});

test('Cloud card distinguishes missing snapshot, not queued, skipped, and audited with sparse Firebase arrays', () => {
  const radar = { ts: 100, scanCoverage: { schemaVersion: 1, snapshotCount: 3, bySymbol: {
    VVVUSDT: { status: 'NOT_QUEUED', reason: 'fora_da_fila_de_processamento_14(rank_88)' },
    RIVERUSDT: { status: 'SKIPPED', tf: '5m', side: 'LONG', reason: 'sem_candles_suficientes' }
  } } };
  assert.match(control.workerVerdict(radar, 'VVVUSDT', 110), /Limite da fila.*14 vagas/);
  assert.match(control.workerVerdict(radar, 'RIVERUSDT', 110), /5m.*Análise não concluída.*Velas insuficientes/);
  assert.match(control.workerVerdict(radar, 'EDENUSDT', 110), /fora do snapshot/);
  radar.scannedQueue = [{ symbol: 'VVVUSDT', tf: '1m', side: 'LONG', verdict: 'VETOED', vetoReason: 'fase_F2_abaixo_minimo_F3' }];
  assert.match(control.workerVerdict(radar, 'VVVUSDT', 110), /1m.*Vetada na Cloud.*Fase F2 abaixo do mínimo F3/);
  assert.match(control.workerVerdict(radar, 'VVVUSDT', 130000), /sem análise recente/);
});

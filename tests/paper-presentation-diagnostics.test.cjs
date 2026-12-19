'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname,'..',name), 'utf8');
const shared = 'js/strategy/shared-e123-decision.js';
const panel = 'js/ui/super-ensemble-panel.js';
const cloud = 'js/ui/backtest-telegram-paper.js';
const control = 'js/core/engine-control-config.js';

function harness() {
  const context = vm.createContext({});
  for (const name of [shared,control]) vm.runInContext(read(name),context);
  return context;
}

test('Super Painel renders the selected setup and labels a non-contract corridor honestly', () => {
  const ctx = harness();
  const api = ctx.EncryptosE123Decision;
  const end=90000, sym='RIVERUSDT';
  const candles=Array.from({length:25}, (_,i)=>({time:end-(25-i)*300,marketSource:'BINANCE_USDM',
    marketSymbol:sym,marketTf:'5m',open:10,close:10,high:11,low:9}));
  const evidence=api.buildPaperTriggerEvidence({candles,symbol:sym,tf:'5m',side:'LONG',asOfSec:end,triggerOpenSec:end-300});
  assert.equal(evidence.status,'WAIT');
  const before=evidence.reason;
  const host={style:{},querySelectorAll:()=>[]};
  // Load actual renderer without auto-boot; only the test exposes its private render function.
  vm.runInContext(read(panel).replace('getState: function () { return state; }',
    'getState: function () { return state; }, renderForTest: renderSuperPanelDom'),ctx);
  ctx.document={getElementById:id=>id==='eq-super-ensemble-host'?host:null,
    querySelectorAll:()=>[]};
  const ui=ctx.EncryptosSuperEnsemble;
  ui.getState().open=true;
  const rows=[
    ['E1_WAVE_START','E1_BOX_IGNITION','AGUARDAR FECHAMENTO','caixa inicial'],
    ['E2_PULLBACK','E2_RELOAD_INCUBATOR','AGUARDAR RETESTE','reteste defendido'],
    ['E3_NEW_OPPORTUNITY','E3_SWEEP_LTB','AGUARDAR NOVA CAIXA','nova caixa']
  ];
  for (const [bucket,engine,badge,label] of rows) {
    const locked=api.lockPaperTrigger(evidence,bucket);
    const display=api.describePaperTrigger(locked,locked.reason);
    ui.getState().top5Audited=[{symbol:sym,tf:'5m',price:10,chosenEngine:ui.ENGINE_CATALOG[engine],readyToEnter:false,
      shieldVeto:locked.reason,monitoringState:display.state,reason:display.label,
      structureAudit:{structure:{status:'OBSERVED',rangeLevel:3},corridor:{status:'OBSERVED',sameContract:false,roomRR:0}}}];
    ui.renderForTest();
    assert.ok(host.innerHTML?.includes(badge),host.innerHTML);
    assert.ok(host.innerHTML?.includes(label));
    assert.ok(host.innerHTML?.includes('não confirmado no contrato Binance Perp'));
    assert.doesNotMatch(host.innerHTML,/PULLBACK EM FORMAÇÃO|0R medido|E1_SEM_SAIDA/);
    assert.equal(locked.reason,before);
  }
  assert.equal(api.describePaperCorridor({status:'OBSERVED',sameContract:true,roomRR:0}),'0R líquido até a parede (após custos)');
  assert.match(api.describePaperCorridor({status:'UNKNOWN',reason:'BOOK_INDISPONIVEL_OU_ANTIGO'}),/não medido/);
});

test('public Cloud verdict keeps primary phase veto and explains incomplete structural data', () => {
  const ctx=harness();
  const raw=read(cloud).replace('root.EncryptosBacktestTelegramPaper = api;',
    'root.EncryptosBacktestTelegramPaper = api; root.testRadar = radar => { STATE.cloudRadar = radar; };');
  vm.runInContext(raw,ctx);
  const now=Date.now();
  const row={symbol:'RIVERUSDT',tf:'5m',side:'LONG',verdict:'VETOED',vetoReason:'fase_F2_abaixo_minimo_F3',
    structureAudit:{paperTrigger:{status:'INSUFFICIENT_DATA',reason:'VELAS_PERP_FECHADAS_INCOMPLETAS'}}};
  ctx.testRadar({cycle:'test',publishedAt:now,generatedAt:now,ts:now,updatedAt:now,scannedQueue:[row]});
  const output=ctx.EncryptosBacktestTelegramPaper.workerTriggerVerdict({symbol:'RIVERUSDT',tf:'5m',side:'LONG',paperTrigger:{status:'WAIT'}});
  assert.match(output,/fase_F2_abaixo_minimo_F3/);
  assert.match(output,/Velas fechadas do perpétuo incompletas/);
  assert.doesNotMatch(output,/mesma vela\/caixa\/molde/);
  const mmt={...row,symbol:'MMTUSDT',vetoReason:'gaveta_E1_WAVE_START_ARMING',structureAudit:{}};
  ctx.testRadar({cycle:'arming',ts:now,scannedQueue:[mmt]});
  const getMmt=()=>ctx.EncryptosBacktestTelegramPaper.workerTriggerVerdict({symbol:'MMTUSDT',tf:'5m',side:'LONG',paperTrigger:{status:'WAIT'}});
  assert.match(getMmt(),/E1 em preparação: aguardar fechamento/);
  ctx.testRadar({cycle:'not-queued',ts:now,scannedQueue:[],scanCoverage:{schemaVersion:1,bySymbol:{MMTUSDT:{status:'NOT_QUEUED',reason:'radar_so_observacao',tf:'5m',side:'LONG'}}}});
  assert.match(getMmt(),/Não entrou na fila.*Radar apenas observando/);
  assert.doesNotMatch(getMmt(),/Vetada/);
});

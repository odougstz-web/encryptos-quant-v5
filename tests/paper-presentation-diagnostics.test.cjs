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
    structureAudit:{paperTrigger:{status:'INSUFFICIENT_DATA',reason:'VELAS_PERP_FECHADAS_INCOMPLETAS'},paperKlines:{failure:'USD_M_HTTP_451'}}};
  ctx.testRadar({cycle:'test',publishedAt:now,generatedAt:now,ts:now,updatedAt:now,scannedQueue:[row]});
  const output=ctx.EncryptosBacktestTelegramPaper.workerTriggerVerdict({symbol:'RIVERUSDT',tf:'5m',side:'LONG',paperTrigger:{status:'WAIT'}});
  assert.match(output,/Vetada na Cloud.*Fase F2 abaixo do mínimo F3/);
  assert.match(output,/Binance USD-M: HTTP 451/);
  assert.match(output,/Velas fechadas do perpétuo incompletas/);
  assert.doesNotMatch(output,/mesma vela\/caixa\/molde/);
  const mmt={...row,symbol:'MMTUSDT',vetoReason:'gaveta_E1_WAVE_START_ARMING',structureAudit:{}};
  ctx.testRadar({cycle:'arming',ts:now,scannedQueue:[mmt]});
  const getMmt=()=>ctx.EncryptosBacktestTelegramPaper.workerTriggerVerdict({symbol:'MMTUSDT',tf:'5m',side:'LONG',paperTrigger:{status:'WAIT'}});
  assert.match(getMmt(),/Aguardando gatilho.*E1 em preparação: aguardar fechamento/);
  ctx.testRadar({cycle:'not-queued',ts:now,scannedQueue:[],scanCoverage:{schemaVersion:1,bySymbol:{MMTUSDT:{status:'NOT_QUEUED',reason:'radar_so_observacao',tf:'5m',side:'LONG'}}}});
  assert.match(getMmt(),/Só observação.*Sem indicação da Cloud ou do Super Painel/);
  assert.doesNotMatch(getMmt(),/Vetada/);
});

test('published queue states are distinct and the browser never rewrites the worker evidence', () => {
  const {EncryptosEngineControl: control}=harness();
  const symbol='HFTUSDT', now=Date.now();
  const cases=[
    ['NOT_QUEUED','radar_so_observacao','Só observação','Sem indicação da Cloud ou do Super Painel'],
    ['NOT_QUEUED','E1_sem_causa_solida_com_exaustao','Bloqueado na triagem','E1: exaustão sem base de acumulação reconhecida'],
    ['NOT_QUEUED','fora_Paper_Top35_ou_753_trades_min(rank_34,701/m)','Bloqueado na triagem','rank 34, 701/min'],
    ['NOT_QUEUED','fora_da_fila_de_processamento_14(rank_16)','Limite da fila','Fora das 14 vagas da fila'],
    ['NOT_QUEUED','nenhuma_origem_enfileirou','Sem indicação','Nenhuma origem incluiu'],
    ['NOT_QUEUED','ja_em_gestao_paper','Já em gestão','Já em gestão Paper'],
    ['NOT_QUEUED','','Fora da fila','Motivo não publicado'],
    ['QUEUED_NO_REPORT','sem_parecer_no_ciclo','Na fila','Sem parecer publicado'],
    ['SKIPPED','sem_candles_suficientes','Análise não concluída','Velas insuficientes'],
    ['UNKNOWN','', 'Sem estado confirmado','Motivo não publicado']
  ];
  for (const [status,reason,label,detail] of cases) {
    const trace=Object.freeze({tf:'5m',side:'LONG',status,reason});
    const radar={ts:now,scannedQueue:[],scanCoverage:{schemaVersion:1,bySymbol:{[symbol]:trace}}};
    const before=JSON.stringify(radar);
    const line=control.workerVerdict(radar,symbol,now);
    assert.equal(line.split(' · ')[3],label);
    assert.ok(line.includes(detail),line);
    assert.doesNotMatch(line,/Vetada na Cloud|Não entrou na fila/);
    assert.equal(control.workerChartAudit(radar,{symbol,tf:'5m',side:'LONG'},now).analysis,line);
    assert.doesNotMatch(control.workerChartAudit(radar,{symbol,tf:'5m',side:'SHORT'},now).analysis,new RegExp(label,'i'));
    assert.equal(JSON.stringify(radar),before);
  }
});

test('Super Painel cards render the screenshot states from the published Cloud cycle', () => {
  const ctx=harness();
  vm.runInContext(read(cloud).replace('root.EncryptosBacktestTelegramPaper = api;',
    'root.EncryptosBacktestTelegramPaper = api; root.testRadar = radar => { STATE.cloudRadar = radar; };'),ctx);
  vm.runInContext(read(panel).replace('getState: function () { return state; }',
    'getState: function () { return state; }, refreshCloudLabels: renderPaperSwitch'),ctx);
  const rows=['AAAUSDT','BBBUSDT','CCCUSDT','DDDUSDT'];
  const lines=rows.map(symbol=>({dataset:{workerSymbol:symbol},textContent:''}));
  ctx.document={getElementById:()=>null,querySelectorAll:query=>query==='[data-worker-symbol]'?lines:[]};
  ctx.EncryptosSuperEnsemble.getState().top5Audited=rows.map(symbol=>({symbol,tf:'5m',paperTrigger:{status:'WAIT'}}));
  const observation={status:'NOT_QUEUED',side:'LONG',reason:'radar_so_observacao'};
  ctx.testRadar({ts:Date.now(),cycle:'screenshot',scanCoverage:{schemaVersion:1,bySymbol:{
    AAAUSDT:observation,
    CCCUSDT:{status:'NOT_QUEUED',reason:'E1_sem_causa_solida_com_exaustao'},
    DDDUSDT:observation
  }},scannedQueue:[{symbol:'BBBUSDT',tf:'5m',side:'LONG',verdict:'VETOED',vetoReason:'fase_F2_abaixo_minimo_F3',
    structureAudit:{paperTrigger:{status:'INSUFFICIENT_DATA',reason:'VELAS_PERP_FECHADAS_INCOMPLETAS'},
      paperKlines:{failure:'USD_M_HTTP_451'}}}]});
  ctx.EncryptosSuperEnsemble.refreshCloudLabels();
  assert.match(lines[0].textContent,/Só observação/);
  assert.match(lines[1].textContent,/Vetada na Cloud.*Fase F2 abaixo do mínimo F3.*HTTP 451/);
  assert.match(lines[2].textContent,/Bloqueado na triagem.*E1: exaustão/);
  assert.match(lines[3].textContent,/Só observação/);
});

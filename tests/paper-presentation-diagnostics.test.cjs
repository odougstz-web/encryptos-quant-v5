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

test('Super Painel does not display stale local setup, veto or corridor as a Paper decision', () => {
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
    assert.match(host.innerHTML,/TOP 5 · PAPER v1\.4/);
    assert.match(host.innerHTML,/data-worker-symbol=/);
    assert.ok(!host.innerHTML.includes(badge));
    assert.ok(!host.innerHTML.includes(label));
    assert.doesNotMatch(host.innerHTML,/corredor|data-se-exec|GATILHO LOCAL/);
    assert.doesNotMatch(host.innerHTML,/PULLBACK EM FORMAÇÃO|0R medido|E1_SEM_SAIDA/);
    assert.equal(locked.reason,before);
  }
  assert.equal(api.describePaperCorridor({status:'OBSERVED',sameContract:true,roomRR:0}),'0R líquido até a parede (após custos)');
  assert.match(api.describePaperCorridor({status:'UNKNOWN',reason:'BOOK_INDISPONIVEL_OU_ANTIGO'}),/não medido/);
});

test('public Cloud verdict distinguishes a refused data feed from a strategy veto', () => {
  const ctx=harness();
  const raw=read(cloud).replace('root.EncryptosBacktestTelegramPaper = api;',
    'root.EncryptosBacktestTelegramPaper = api; root.testRadar = radar => { STATE.cloudRadar = radar; };');
  vm.runInContext(raw,ctx);
  const now=Date.now();
  const row={symbol:'RIVERUSDT',tf:'5m',side:'LONG',verdict:'VETOED',vetoReason:'fase_F2_abaixo_minimo_F3',
    structureAudit:{paperTrigger:{status:'INSUFFICIENT_DATA',reason:'VELAS_PERP_FECHADAS_INCOMPLETAS'},paperKlines:{failure:'USD_M_HTTP_451'}}};
  ctx.testRadar({cycle:'test',publishedAt:now,generatedAt:now,ts:now,updatedAt:now,scannedQueue:[row]});
  const output=ctx.EncryptosBacktestTelegramPaper.workerTriggerVerdict({symbol:'RIVERUSDT',tf:'5m',side:'LONG',paperTrigger:{status:'WAIT'}});
  assert.match(output,/Dados indisponíveis.*Binance USD-M.*HTTP 451.*setup não avaliado/);
  assert.doesNotMatch(output,/Vetada na Cloud|Fase F2/);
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
    ['DATA_UNAVAILABLE','USD_M_HTTP_451','Dados indisponíveis','setup não avaliado'],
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
  assert.match(lines[1].textContent,/Dados indisponíveis.*HTTP 451/);
  assert.doesNotMatch(lines[1].textContent,/Fase F2/);
  assert.match(lines[2].textContent,/Bloqueado na triagem.*E1: exaustão/);
  assert.match(lines[3].textContent,/Só observação/);
});

test('eAssets Range Level uses the exact period and preserves zero and missing separately', () => {
  const api=harness().EncryptosE123Decision;
  const native={'range_level:5m':4,'range_level:1m':0,'range_level:1D':1,'range_level:1h':null};
  const raw=api.readEassetsRangeLevels(native,['rng5','rng15','rng1','rng1h','rng4h'],[2,'2',5,'',true]);
  assert.deepEqual(JSON.parse(JSON.stringify(raw)),{'1m':0,'5m':4,'15m':2,'1d':1});
  assert.equal(api.describeEassetsRange(raw,'5m'),'Range eAssets 5m · R4');
  assert.equal(api.describeEassetsRange(raw,'15M'),'Range eAssets 15m · R2');
  assert.equal(api.describeEassetsRange(raw,'1m'),'Range eAssets 1m · R0');
  assert.equal(api.describeEassetsRange(raw,'1h'),'Range eAssets 1h · não informado');
  assert.equal(api.describeEassetsRange(api.readEassetsRangeLevels({'range_level:4h':5}), '5m'),'Range eAssets 5m · não informado');
  assert.equal(api.describeUsdMTrigger({status:'WAIT',rangeLevel:5}),'Gatilho USD-M · não confirmado');
  assert.match(api.describeUsdMTrigger({status:'INSUFFICIENT_DATA'}),/dados insuficientes/);
});

test('Radar preserves published Range Level against matrix defaults and local diagnostic R2', () => {
  const ctx=harness();
  vm.runInContext(read(panel).replace('getState: function () { return state; }',
    'getState: function () { return state; }, renderForTest: renderSuperPanelDom'),ctx);
  const radar=ctx.EncryptosSuperEnsemble;
  const map=radar.collectUnified500Map({
    coins:{MMTUSDT:{price:1,'range_level:5m':4}},
    matrix:{cols:['p','rng5','rng15'],rows:{MMTUSDT:[1,1,2],INITUSDT:[2]}}
  });
  assert.equal(map.MMTUSDT.__eassetsRangeLevels['5m'],4);
  assert.equal(map.MMTUSDT.__eassetsRangeLevels['15m'],2);
  assert.equal(map.INITUSDT['range_level:5m'],0,'existing normalized fallback is unchanged');
  assert.equal(map.INITUSDT.__eassetsRangeLevels['5m'],undefined,'fallback is not reported as a published R0');
  const host={style:{},querySelectorAll:()=>[]};
  ctx.document={getElementById:id=>id==='eq-super-ensemble-host'?host:null,querySelectorAll:()=>[]};
  radar.getState().open=true;
  radar.getState().top5Audited=[{
    symbol:'MMTUSDT',tf:'5m',price:1,chosenEngine:radar.ENGINE_CATALOG.E1_BOX_IGNITION,
    eassetsRangeLevels:map.MMTUSDT.__eassetsRangeLevels,readyToEnter:false,reason:'Aguardar fechamento',
    structureAudit:{paperTrigger:{status:'WAIT'},structure:{status:'OBSERVED',rangeLevel:2},
      corridor:{status:'OBSERVED',sameContract:false,roomRR:0}}
  },{
    symbol:'INITUSDT',tf:'5m',price:1,chosenEngine:radar.ENGINE_CATALOG.E1_BOX_IGNITION,
    eassetsRangeLevels:map.INITUSDT.__eassetsRangeLevels,readyToEnter:false,reason:'Aguardando candles'
  }];
  radar.renderForTest();
  assert.match(host.innerHTML,/Range eAssets 5m · R4/);
  assert.match(host.innerHTML,/Range eAssets 5m · não informado/);
  assert.doesNotMatch(host.innerHTML,/Gatilho USD-M|corredor não confirmado/);
  assert.doesNotMatch(host.innerHTML,/Caixa fechada R2|Range eAssets 5m · R0|corredor 0R/);
  assert.equal(radar.getState().top5Audited[0].readyToEnter,false);
});

test('Desk HUD shows exact eAssets input separately from the worker proof, even without worker data', () => {
  const ctx=harness();
  const elements = {};
  const blank = () => ({style:{setProperty(){}},classList:{toggle(){}},setAttribute(){},append(){},replaceChildren(){}});
  ctx.window=ctx;
  ctx.document={createElement:blank};
  ctx.addEventListener=()=>{};
  ctx.SuperSnapshot={read:()=>[]};
  vm.runInContext(read('js/ui/desk-hud.js'),ctx);
  const context={symbol:'MMTUSDT',tf:'5m',demo:false,eassetsRanges:{'5m':4}};
  const host={querySelector:s=>elements[s]??=blank()};
  const render=ctx.DeskHud.mount(host,()=>context,()=>{});
  render();
  assert.equal(elements['.jh-structure'].textContent,'Range eAssets 5m · R4');
  context.radar={ts:Date.now(),scannedQueue:[{symbol:'MMTUSDT',tf:'5m',side:'LONG',verdict:'VETOED',
    structureAudit:{paperTrigger:{status:'INSUFFICIENT_DATA'},structure:{status:'OBSERVED',rangeLevel:2},
      corridor:{status:'OBSERVED',sameContract:false,roomRR:0}}}]};
  render();
  assert.match(elements['.jh-structure'].textContent,/R4.*dados insuficientes.*Corredor não confirmado no contrato Binance Perp/);
  context.eassetsRanges={'5m':1};
  render();
  assert.match(elements['.jh-structure'].textContent,/5m · R1/);
  assert.doesNotMatch(elements['.jh-structure'].textContent,/R2|0R/);
});

test('eAssets snapshot wait is not displayed as a strategy veto, and REST 451 does not imply an active WebSocket is down', () => {
  const ctx=harness();
  const local=ctx.EncryptosE123Decision.describePaperTrigger({status:'PASS'},'SNAPSHOT_EASSETS_FORA_DA_VELA','E3');
  assert.equal(local.state,'WAIT_EASSETS');
  assert.match(local.label,/após o fechamento/);
  const host={style:{},querySelectorAll:()=>[]};
  vm.runInContext(read(panel).replace('getState: function () { return state; }',
    'getState: function () { return state; }, renderForTest: renderSuperPanelDom'),ctx);
  ctx.document={getElementById:id=>id==='eq-super-ensemble-host'?host:null,querySelectorAll:()=>[]};
  const ui=ctx.EncryptosSuperEnsemble;
  ui.getState().open=true;
  ui.getState().top5Audited=[{symbol:'AKEUSDT',tf:'5m',price:1,reason:local.label,monitoringState:local.state,shieldVeto:'SNAPSHOT_EASSETS_FORA_DA_VELA'}];
  ui.renderForTest();
  assert.match(host.innerHTML,/TOP 5 · PAPER v1\.4/);
  assert.doesNotMatch(host.innerHTML,/AGUARDANDO EASSETS|VETO ESCUDO/);
  assert.doesNotMatch(host.innerHTML,/VETO ESCUDO/);
  const now=Date.now();
  const radar={ts:now,scanCoverage:{schemaVersion:1,bySymbol:{AKEUSDT:{tf:'5m',side:'LONG',status:'DATA_UNAVAILABLE',reason:'USD_M_HTTP_451'}}},
    paperUsdmStream:{state:'RECEIVING',lastEventAt:now-150,observedWindows:10,readyWindows:0}};
  const status=()=>ctx.EncryptosEngineControl.workerVerdict(radar,'AKEUSDT',now);
  assert.match(status(),/Aguardando velas contínuas.*WebSocket recebendo.*REST HTTP 451.*setup não avaliado/);
  radar.paperUsdmStream.lastEventAt=now-46000;
  assert.match(status(),/Dados indisponíveis.*HTTP 451/);
  assert.doesNotMatch(status(),/WebSocket recebendo/);
});

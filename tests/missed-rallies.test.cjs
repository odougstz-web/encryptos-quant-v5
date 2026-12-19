const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../js/ui/master-audit-hub.js'), 'utf8');
const ctx = {};
vm.runInNewContext(source.replace('root.EncryptosMasterAuditHub = {',
  'root.helpers = {rankRootFilters,firstTriggerBeforePeak,buildDossierJson,closedAuditBars,compareCloudAudit,paperRallyReplay,paperAuditAt,liveCloudAuditRows,cloudAuditLabel,STATE}; root.EncryptosMasterAuditHub = {'),ctx);
const {rankRootFilters, firstTriggerBeforePeak, buildDossierJson, STATE} = ctx.helpers;

test('A10 e A12 não contam como A1 e a mesma raiz conta uma vez por filtro', () => {
  const result = rankRootFilters([
    {symbol:'LISTAUSDT',whyNotReasons:['A1 Base ATR','A4 Dist. EMA29','A12 Força BTC & ML']},
    {symbol:'EDENUSDT',whyNotReasons:['A3 Gatilho Gráfico','A10 Taker / CVD']},
    {symbol:'ICNTUSDT',whyNotReasons:['A3 Gatilho Gráfico','A10 Taker / CVD','A12 Força BTC & ML']}
  ]);
  assert.deepEqual(Object.fromEntries(result.map(x=>[x.filter,x.count])), {
    esticada_longe_base:1, sem_gatilho_grafico:2, taker_ou_cvd_fraco:2, ml_ou_btc_veto:2
  });
});

test('replay procura o primeiro gatilho sem converter veto em aprovação ou usar o pico', () => {
  const none = {triggerType:'SEM_GATILHO'};
  const hit = {idx:24,audit:none,fut:{barsToPeak:3}};
  const trigger = {triggerType:'E3_ROMPIMENTO_LTB',metrics:{timeSec:100},verdict:'VETADO',hardVetos:['A1']};
  const first = firstTriggerBeforePeak(hit, i=>i===26 ? trigger : none);
  assert.equal(first.barsAfterRoot,2);
  assert.equal(first.verdict,'VETADO');
  assert.equal(firstTriggerBeforePeak(hit,i=>i===27 ? trigger : none),null);
  assert.equal(firstTriggerBeforePeak({...hit,audit:trigger},()=>assert.fail()).barsAfterRoot,0);
});

test('exportação distingue ausência de comparação, Top 35 atual e decisão histórica', () => {
  STATE.auditData = {tf:'15m',wins:[],losses:[],vetoedSync:[{botTf:'5m',divergence:null}],
    missedRallies:[{timeSec:100,top35Now:true,firstTrigger:null}]};
  const d = JSON.parse(buildDossierJson());
  assert.equal(d.counts.divergences,null);
  assert.equal(d.counts.notComparable,1);
  assert.equal(d.vetoedSync[0].botTf,'5m');
  assert.equal(d.missedRalliesOfDay[0].cloudDecisionAtRoot,null);
  assert.equal(d.missedRalliesOfDay[0].top35,null);
  assert.equal(d.missedRalliesOfDay[0].top35AtAudit,true);
});

test('um veto inicial não encerra a busca por E2 e faltas de confirmação são explícitas',()=>{
  const audit = {triggerType:'E3_SWEEP_RECLAIM',okCount:5,verdict:'VETADO',hardVetos:[],metrics:{timeSec:100}};
  const hit = {idx:24,fut:{barsToPeak:3},audit};
  const evaluate = i=>i===25 ? {...audit,triggerType:'SEM_GATILHO'} :
    {...audit,triggerType:'E2_PULLBACK_RELOAD',okCount:8,verdict:'ENTRARIA'};
  assert.equal(firstTriggerBeforePeak(hit,evaluate).missingConfirmations,2);
  assert.equal(firstTriggerBeforePeak(hit,evaluate,true).barsAfterRoot,2);
  assert.equal(firstTriggerBeforePeak(hit,evaluate,true).trigger,'E2_PULLBACK_RELOAD');
});

test('5m candle closure stays pinned, including on a venue response without an open tail', () => {
  const {closedAuditBars}=ctx.helpers;
  const raw=[{time:900,closeSec:1200},{time:1200,closeSec:1500},{time:1500,closeSec:1799},{time:1800}];
  assert.deepEqual(Array.from(closedAuditBars(raw,'5m',1200),c=>c.time),[900]);
  assert.deepEqual(Array.from(closedAuditBars(raw,'5m',1500),c=>c.time),[900,1200]);
  assert.equal(closedAuditBars(raw,'5m',1800).length,2);
});

test('Cloud comparison does not mark a false divergence on EDEN when candles are unavailable',()=>{
  const {compareCloudAudit}=ctx.helpers;
  ctx.EncryptosE123Decision=require('../js/strategy/shared-e123-decision');
  const shared={status:'PASS',eventId:'test',symbol:'EDENUSDT',tf:'5m',side:'LONG',setup:'E1',triggerCloseSec:1500};
  const row={source:'Radar Ao Vivo',botTf:'5m',botSide:'LONG',botStatus:'VETOED',cloudTrigger:shared,botKlineFailure:'USD_M_HTTP_451'};
  assert.equal(compareCloudAudit(row,1500000,1501000,'5m',shared,{verdict:'ENTRARIA'}).divergence,null);
  assert.match(compareCloudAudit(row,1500000,1501000,'5m',shared,{verdict:'ENTRARIA'}).reason,/451/);
  const good={...row,botKlineFailure:null};
  assert.equal(compareCloudAudit({...good,botSide:'SHORT'},1500000,1501000,'5m',shared,{verdict:'ENTRARIA'}).divergence,null);
  assert.equal(compareCloudAudit(good,1500000,1501000,'5m',{...shared,triggerCloseSec:1800},{verdict:'ENTRARIA'}).divergence,null);
  assert.equal(compareCloudAudit(good,1500000,1501000,'5m',{...shared,eventId:'another-box'},{verdict:'ENTRARIA'}).divergence,null);
  assert.equal(compareCloudAudit(good,1500000,1501000,'5m',shared,{verdict:'ENTRARIA'}).divergence,true);
  assert.equal(compareCloudAudit(good,1500000,1651000,'5m',shared,{verdict:'ENTRARIA'}).divergence,null);
});

test('research replay shows a later Paper proof and remaining upside, never includes the peak bar as an entry',()=>{
  const {paperRallyReplay}=ctx.helpers;
  let times=[];
  ctx.EncryptosE123Decision={buildPaperTriggerEvidence(input){
    times.push(input.triggerOpenSec);
    if(input.triggerOpenSec===1200||input.triggerOpenSec===1500)return {status:'PASS',setup:'E2',entryAnchor:101};
    return {status:'WAIT',reason:'SEM_RETESTE'};
  }};
  const rows=[{time:900,closeSec:1200,low:95,high:102,close:100},
    {time:1200,closeSec:1500,low:98,high:106,close:105},
    {time:1500,closeSec:1800,low:103,high:115,close:112}]
    .map(x=>({...x,marketSource:'BINANCE_USDM',marketSymbol:'RIVERUSDT',marketTf:'5m'}));
  const r=paperRallyReplay(rows,{idx:0,fut:{barsToPeak:2}},'RIVERUSDT','5m');
  assert.deepEqual(times,[900,1200]);
  assert.equal(r.firstOperationalStructure.candleCloseSec,1500);
  assert.equal(r.firstOperationalStructure.remainingMfePct,9.52);
  assert.equal(r.firstOperationalStructure.adverseThroughPeakPct,1.9);
  assert.equal(r.firstOperationalStructure.verdict,undefined);
  times=[];
  const spot=rows.map(x=>({...x,marketSource:'BINANCE_SPOT'}));
  assert.equal(paperRallyReplay(spot,{idx:0,fut:{barsToPeak:2}},'RIVERUSDT','5m').firstOperationalStructure,null);
  assert.deepEqual(times,[]);
});

test('Central mantém recusa de dados fora do primeiro veto e separa aprovação de abertura',()=>{
  const {liveCloudAuditRows,cloudAuditLabel}=ctx.helpers;
  const radar={ts:2000,scannedQueue:[
    {symbol:'RIVERUSDT',verdict:'VETOED',vetoReason:'fase_F2_abaixo_minimo_F3',score:94,
      structureAudit:{paperKlines:{failure:'USD_M_HTTP_451'}}},
    {symbol:'XMRUSDT',verdict:'VETOED',vetoReason:'fallback',structureAudit:{firstEffectiveVeto:'corredor_curto'}},
    {symbol:'FRAXUSDT',verdict:'APPROVED'}],
    scanCoverage:{schemaVersion:1,bySymbol:{SKYAIUSDT:{status:'DATA_UNAVAILABLE',reason:'USD_M_HTTP_451'},
      INITUSDT:{status:'NOT_QUEUED',reason:'radar_so_observacao'}}}};
  const rows=liveCloudAuditRows(radar,2100);
  assert.equal(rows.length,4);
  assert.match(cloudAuditLabel(rows[0]),/Dados indisponíveis.*451/);
  assert.equal(rows[0].botVeto,null);
  assert.equal(rows[0].botScore,null);
  assert.match(cloudAuditLabel(rows[1]),/Primeiro veto publicado.*corredor_curto/);
  assert.match(cloudAuditLabel(rows[2]),/abertura não confirmada/);
  assert.match(cloudAuditLabel(rows[3]),/Dados indisponíveis.*451/);
  assert.equal(liveCloudAuditRows(radar,130000).length,0);
});

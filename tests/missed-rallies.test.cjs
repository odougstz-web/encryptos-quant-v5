const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../js/ui/master-audit-hub.js'), 'utf8');
const ctx = {};
vm.runInNewContext(source.replace('root.EncryptosMasterAuditHub = {',
  'root.helpers = {rankRootFilters,firstTriggerBeforePeak,buildDossierJson,STATE}; root.EncryptosMasterAuditHub = {'),ctx);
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

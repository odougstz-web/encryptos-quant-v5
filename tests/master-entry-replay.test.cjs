const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(require.resolve('../js/ui/master-audit-hub.js'),'utf8');
const start = 1800000000;
const trade = {symbol:'TESTUSDT',tf:'5m',timeSec:start+280,side:'LONG'};
function harness(edit=()=>{}) {
  const requests=[];
  const ctx={fetch:async url=>{
    requests.push(url);
    const query=new URL(url).searchParams;
    const symbol=query.get('symbol'), step=parseInt(query.get('interval'))*60;
    const end=(Number(query.get('endTime'))+1)/1000;
    const rows=Array.from({length:65},(_,i)=>{
      const t=end-(65-i)*step;
      const close=t>=start ? 500 : 10+i/100;
      return [t*1000,10,close+1,9,close,10,(t+step)*1000-1,110,100,6,70];
    });
    edit(rows,symbol);
    return {ok:true,json:async()=>rows};
  }};
  vm.runInNewContext(src.replace('root.EncryptosMasterAuditHub = {',
    'root.api={auditTf,replayEntry,agentSnapshot,countEntry,STATE,buildDossierJson};root.EncryptosMasterAuditHub = {'),ctx);
  return {...ctx.api,requests};
}

test('Central segue período do bot e mantém a escolha manual',()=>{
  const {auditTf}=harness();
  assert.equal(auditTf('5M','15m',true),'5m');
  assert.equal(auditTf('5m','15m',false),'15m');
  assert.equal(auditTf(null,'5m',true),'15m');
});

test('replay fixa ativo e BTC no fechamento anterior, inclusive no limite exato',async()=>{
  const {replayEntry,requests}=harness();
  const a=await replayEntry(trade,start+1000,{});
  assert.equal(a.entryAudit.closeSec,start);
  assert.equal(a.audit12.metrics.timeSec,start-300);
  assert.equal(a.audit12.mlProbWin,null);
  assert.equal(requests.length,2);
  for(const url of requests)assert.ok(url.endsWith('endTime='+(start*1000-1)));
  const b=await replayEntry({...trade,timeSec:start},start+1000,{});
  assert.equal(b.entryAudit.closeSec,start);
  assert.equal(requests.length,2);
  const c=await replayEntry({...trade,timeSec:start+300},start+1000,{});
  assert.equal(c.entryAudit.closeSec,start+300);
  assert.equal(requests.length,4);
});

test('as velas de seguimento do estudo de liquidez não chegam à decisão de 15m',async()=>{
  const {replayEntry}=harness();
  const r=await replayEntry({...trade,tf:'15m'},start+6000,{});
  assert.equal(r.audit12.metrics.timeSec,start-900);
  assert.ok(r.audit12.metrics.entryPrice<11);
});

test('ausência de fechamento, BTC, taker ou histórico USD-M impede o replay',async()=>{
  for(const [edit,status] of [
    [(a,s)=>s==='TESTUSDT'&&a.pop(),'USDM_HISTORY_MISSING'],
    [(a,s)=>s==='BTCUSDT'&&a.splice(44,1),'BTC_HISTORY_MISSING'],
    [a=>a.at(-4)[10]=null,'TAKER_MISSING'],
    [a=>a.splice(0),'USDM_HISTORY_MISSING']
  ]) {
    const {replayEntry,requests}=harness(edit);
    const r=await replayEntry(trade,start+1000,{});
    assert.equal(r.audit12,null);
    assert.equal(r.entryAudit.status,status);
    assert.ok(requests.every(url=>url.startsWith('https://fapi.binance.com/')));
  }
});

test('o período da caixa e o filtro do gráfico não alteram a estatística de execução',()=>{
  const {countEntry,STATE,buildDossierJson}=harness();
  const byEntryTf={};
  countEntry(byEntryTf,{tf:'5m',setupTag:'📦 15M·R3',reason:'ALVO SURF MÁXIMO'},12);
  countEntry(byEntryTf,{tf:'15m',reason:'STOP'},-3);
  countEntry(byEntryTf,{tf:'5m',reason:'ESCADA',targetTouched:true},0);
  STATE.auditData={tf:'15m',paperStats:{byEntryTf},wins:[{tf:'5m',entryAudit:{closeSec:start}}],
    losses:[],tracker:[],vetoedSync:[],missedRallies:[]};
  const d=JSON.parse(buildDossierJson());
  assert.equal(d.horizonMinutes,660);
  assert.equal(d.wins[0].entryAudit.closeSec,start);
  assert.deepEqual(d.paperStats.byEntryTf['5m'],{closed:2,wins:1,losses:0,scratch:1,netUsd:12,surfExits:1});
  assert.equal(d.paperStats.byEntryTf['15m'].surfExits,0);
});

test('contagem do Cloud exige relatório recente dos agentes, independente do treino periódico',()=>{
  const {agentSnapshot}=harness();
  const radar={ts:start*1000,agentLearning:{mode:'SHADOW_ONLY',schema:'paper.agents.v1',
    roles:Array(12).fill({}),samples:20,closed:60}};
  assert.equal(agentSnapshot(radar,radar.ts).samples,20);
  assert.equal(agentSnapshot(radar,radar.ts-1),null);
  assert.equal(agentSnapshot(radar,radar.ts+120001),null);
  radar.agentLearning.samples=61;
  assert.equal(agentSnapshot(radar,radar.ts),null);
});

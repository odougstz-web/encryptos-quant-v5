'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const api=require('../js/core/paper-journal-view');
test('canonical journal uses actual side, fees, zero net, time and one record per ID',()=>{
 const t=1800000000;
 const row={id:'id',status:'CLOSED',source:'PAPER_CLOUD',side:'SHORT',symbol:'SIMUSDT',entry:100,openedAt:t*1000,closedAt:(t+60)*1000,
    snapshot:{tf:'5m'},closeRecord:{reason:'STOP 0x0',netUsd:0,netPct:0,roePct:0,history:{netUsd:99,vec16:Array(16).fill(null)}}};
 const rows=api.rows({positions:{id:row,open:{...row,id:'open',status:'OPEN'},unknown:{...row,id:'unknown',side:null}}});
 assert.equal(rows.length,1);
 assert.deepEqual([rows[0].id,rows[0].side,rows[0].timeSec,rows[0].netUsd,rows[0].netPct,rows[0].outcomeCat,rows[0].vec16],['id','SHORT',t,0,0,'SCRATCH',null]);
 const unknown={...row,closeRecord:{reason:'Importada'}};
 assert.equal(api.rows({positions:{id:unknown}})[0].netUsd,null);
});
test('no browser trainer writes live model/cache/dataset; selected export and ledger protected from purge',()=>{
 for(const f of ['signals-db.html','js/ui/backtest-telegram-paper.js','js/ui/backtest-audit.js','js/ml/supabase-wyckoff-trainer.js']){
  const code=read(f);
  assert.doesNotMatch(code,/(?:ml_brain_live[^\n]*PUT|ml_dataset_compact[^\n]*PUT|\.setLiveBrain\s*\(|lsSet\(['"]eq_real_ml_brain_live_v1)/,f);
  assert.match(code,/LOCAL_CANDIDATE/,f);
 }
 const signals=read('signals-db.html');
 assert.match(signals,/const list = visibleSignals\(\)\.filter/);
 assert.match(signals,/idSet = new Set\(ids\.filter\(id=>byId\.get\(id\)\?\.source!=='PAPER_LEDGER'\)\)/);
 assert.match(signals,/client\.getDatabaseKey\(\)!==workerKey/);
});
test('BACKTEST requires both active locks and does not fall back to unrestricted picks',()=>{
 const code=read('js/strategy/backtest-runner.js');
 const picked=vm.runInNewContext(code.slice(code.indexOf('function pickBestMatchingStrategy'),code.indexOf('async function fetchKlinesWithFallback'))+';pickBestMatchingStrategy',
   {window:{EncryptosBacktestEngine:{evaluateLiveStatus:()=>({ready:true})}},__eqDeps:{STATE:{ruleLock:'VAULT:abc',surfLock:'SURF_B'}}});
 const a={id:'abc',strategy:{riskPid:'SURF_A'}}, b={id:'other',strategy:{riskPid:'SURF_B'}};
 assert.equal(picked({best:b,strategies:[a,b]}).lockMismatch,true);
 assert.equal(picked({best:b,strategies:[a,b]}).best,null);
 a.strategy.riskPid='SURF_B';
 assert.equal(picked({best:b,strategies:[a,b]}).best,a);
});
test('Mobile ledger is independent of other endpoints and ignores older responses',async()=>{
 const code=read('mobile.html');
 const source=code.slice(code.indexOf('      let telemetryGeneration=0;'),code.indexOf('      /* =========================================================================\n       * 4. GAVETA NATIVA'));
 const req=[], messages={navSub:{},badgeDesk:{classList:{toggle(){}}},sheetStatus:{}};
 const c={state:{decisions:[],playbooks:[],openBotPublishedAt:0},getFirebaseCredentials:()=>({url:'https://example.firebaseio.com',authQ:''}),document:{getElementById:n=>messages[n]},
   fetch:url=>new Promise(resolve=>req.push({url,resolve})),AbortController,setTimeout:()=>1,clearTimeout(){}};
 const refresh=vm.runInNewContext(source+';refreshCloudTelemetry',c);
 const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
 const reply=(i,body)=>req[i].resolve({ok:true,json:async()=>body});
 const old=refresh(), latest=refresh();
 reply(3,{ready:true,migrationsReady:true,publishedAt:Date.now(),summary:{openCount:0}});
 await flush();assert.equal(messages.sheetStatus.textContent,'Sem posições abertas');
 reply(0,{ready:true,migrationsReady:true,publishedAt:Date.now(),summary:{openCount:7}});
 for(const i of [1,2,4,5])reply(i,{items:[]});
 await Promise.all([old,latest]);assert.equal(messages.sheetStatus.textContent,'Sem posições abertas');
 const stale=refresh();reply(6,{ready:true,migrationsReady:true,publishedAt:Date.now()-130000,summary:{openCount:7}});reply(7,{});reply(8,{});
 await stale;assert.equal(messages.sheetStatus.textContent,'Ledger sem confirmação');
});
test('Desk round-trip compares nested numeric value, accepts zero, and rejects missing property',()=>{
 const code=read('desk.html');
 const compare=vm.runInNewContext(code.slice(code.indexOf('  function configFieldsMatch'),code.indexOf('  async function saveCfg'))+';configFieldsMatch');
 assert.equal(compare({risk:{partialTakePct:0},flag:false},{risk:{partialTakePct:0,max:3},flag:false}),true);
 assert.equal(compare({risk:{partialTakePct:0}},{risk:{partialTakePct:25}}),false);
 assert.equal(compare({risk:{partialTakePct:0}},{risk:{}}),false);
 assert.match(code,/confirmed:revisionConfirmed&&valuesConfirmed/);
 assert.doesNotMatch(code,/\+\$id\('cPrtP'\)\.value\|\|25/);
});

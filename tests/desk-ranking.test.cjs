const test=require('node:test');
const assert=require('node:assert/strict');
globalThis.EncryptosForcaBtcLenses=require('../js/ui/forca-btc-lenses.js');
require('../js/ui/desk-ranking.js');
const batch={coins:Object.fromEntries(['AAA','BBB','CCC','DDD'].map((x,i)=>[x+'USDT',{price:2,'exp_btc:5m':i}]))};
const radar={ts:1000,paperLedger:{ready:true,migrationsReady:true,summary:{open:[{symbol:'AAAUSDT'}]}},
  scannedQueue:[{symbol:'DDDUSDT',score:84,tf:'5m',verdict:'VETOED',vetoReason:'risco',privateKey:'private'}],
  recentDecisions:[{symbol:'DDDUSDT',reasonCode:'RISK'},{symbol:'AAAUSDT',reasonCode:'OTHER'}]};
test('all sixteen lenses are bounded, and sparse lists do not get substitute symbols',()=>{
  const g=DeskRanking.groups(batch,radar,1001);
  assert.equal(g.length,18);
  assert.ok(g.every(x=>x.rows.length<=3));
  assert.equal(g.find(x=>x.id==='dinheiro_grande').rows.length,0);
  assert.deepEqual(g.find(x=>x.id==='forca_btc').rows.map(x=>x.symbol),['DDDUSDT','CCCUSDT','BBBUSDT']);
  assert.equal(g.find(x=>x.id==='paper').rows[0].symbol,'AAAUSDT');
  assert.equal(g.find(x=>x.id==='worker').rows.length,1);
});
test('audit includes only relevant events and no unlisted private fields',()=>{
  const group=DeskRanking.groups(batch,radar,1001).find(x=>x.id==='forca_btc');
  const report=DeskRanking.report(group,radar);
  assert.match(report,/RISK/);
  assert.match(report,/risco/);
  assert.doesNotMatch(report,/private|OTHER/);
});
test('expired worker never implies active positions or approvals',()=>{
  const g=DeskRanking.groups(batch,radar,121001);
  assert.ok(g.slice(0,2).every(x=>!x.rows.length));
  assert.ok(g.every(x=>x.rows.every(r=>!r.inPaper&&!r.decision)));
});
test('flag a veto after trigger for human review without changing the verdict',()=>{
  const row={symbol:'DDDUSDT',verdict:'VETOED',vetoReason:'limite de margem',audit:{effectiveTriggerApproved:true}};
  const group={label:'Teste',rows:[{symbol:row.symbol,decision:row}]};
  const report=JSON.parse(DeskRanking.report(group,radar));
  assert.match(report.ranking[0].revisar,/GATILHO_COM_VETO/);
  assert.equal(report.ranking[0].verdict,'VETOED');
});

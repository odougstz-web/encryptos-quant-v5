'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../js/core/paper-account-ledger');
const long='X'.repeat(3000), id='PAPER_X', openId='PAPER_Y';
const snapshot={id,symbol:'HOMEUSDT',source:'PAPER_CLOUD',entry:1,decisionContract:{score:95,structureAudit:{microGate:{box:{floor:1,ceiling:2}},long},extras:long},paperLiquidationCheckpoints:[{long},{at:2}],agents12:[{long}],mlEntryV3:{long},paperEntryContext:{box:{floor:1,ceiling:2}},legacyPaperReceipt:{eventId:'RECEIPT'},plan:{long}};
const state=()=>({revision:1,updatedAt:100,account:{initialEquityUsd:100,equityUsd:103,realizedNetUsd:3},positions:{
 [id]:{id,symbol:'HOMEUSDT',source:'PAPER_CLOUD',status:'CLOSED',snapshot:structuredClone(snapshot),closeRecord:{netUsd:3,history:{id,symbol:'HOMEUSDT',netUsd:3,closedAt:100},snapshot:structuredClone(snapshot)}},
 [openId]:{id:openId,symbol:'AIOTUSDT',source:'PAPER_CLOUD',status:'OPEN',snapshot:{...snapshot,id:openId,symbol:'AIOTUSDT'}},
 orphan:{id:'orphan',status:'CLOSED',snapshot:structuredClone(snapshot),closeRecord:{netUsd:0}}
},events:[{eventId:'EV',positionId:id,type:'CLOSED',closeRecord:{netUsd:3,snapshot:structuredClone(snapshot)}}],reservations:{r:{status:'CLOSED'}},migrations:{browser_v1:{completedAt:1}},daily:{tradesOpened:1}});
function mock({conflict=false,deny=false,corrupt=false,rootError=false}={}){
 let live=state(),rev=1;const archive=new Map(),calls=[];
 const resp=(status,data,etag)=>({ok:status>=200&&status<300,status,headers:{get:()=>etag},json:async()=>structuredClone(data)});
 const root='/encryptos_v5/paper_execution_ledger.json';
 async function fetch(url,opts={}){
  const parsed=new URL(url),path=parsed.pathname;calls.push([opts.method,path]);
  if(opts.headers?.['If-Match'])assert.equal(parsed.searchParams.has('print'),false,'Firebase rejects conditional writes with print=silent');
  if(path.startsWith('/encryptos_v5/paper_execution_ledger_archive_v1/')){
   if(opts.method==='PUT'){
    assert.equal(opts.headers['If-Match'],'null_etag');
    if(deny)return resp(400,{error:'The specified payload is too large.'});
    if(archive.has(path))return resp(412,archive.get(path));
    archive.set(path,JSON.parse(opts.body));return resp(204,null);
   }
   return resp(200,corrupt?'CORRUPTED':archive.get(path));
  }
  if(path===root)return opts.method==='PUT'?put(opts):resp(200,live,'etag'+rev);
  if(path.endsWith('/positions/'+id+'.json'))return resp(200,live.positions[id]);
  throw Error('Unexpected '+path);
 }
 function put(opts){
  assert.equal(opts.headers['If-Match'],'etag'+rev);
  if(conflict)return resp(412,null);
  if(rootError)return resp(400,{error:'The specified payload is too large.'});
  live=JSON.parse(opts.body);rev++;return resp(204,null);
 }
 return {fetch,archive,calls,get state(){return live}};
}
const create=m=>api.createFirebaseLedger({dbUrl:'https://test.firebaseio.com',fetchImpl:m.fetch,now:()=>1800000000000,archiveThresholdChars:1});
test('archive is verified before conditional compaction; full receipts, active positions, PnL, financial history preserved',async()=>{
 const m=mock(),ledger=create(m),before=structuredClone(m.state);
 const out=await ledger.compactHistory();assert.equal(out.status,'COMPACTED');assert.ok(out.after<out.before);
 assert.deepEqual(m.state.positions[openId],before.positions[openId]);assert.deepEqual(m.state.positions.orphan,before.positions.orphan);
 assert.deepEqual(m.state.account,before.account);assert.deepEqual(m.state.reservations,before.reservations);
 assert.deepEqual(api.readClosedPaperHistory(m.state.positions),api.readClosedPaperHistory(before.positions));
 assert.deepEqual(m.state.positions[id].snapshot.mlEntryV3,snapshot.mlEntryV3);
 assert.deepEqual(m.state.positions[id].snapshot.decisionContract.structureAudit.microGate.box,snapshot.decisionContract.structureAudit.microGate.box);
 const full=await ledger.readFullPosition(id);
 delete full.historyDiagnosticsArchive;
 assert.deepEqual(full,before.positions[id]);
 const ev=m.state.events[0],original=await ledger.readArchivedDiagnostics(ev.historyDiagnosticsArchive);
 assert.deepEqual({...ev.closeRecord.snapshot,...original.exitSnapshot},before.events[0].closeRecord.snapshot);
 assert.ok(m.calls.findIndex(([method,path])=>method==='GET'&&path.includes('_archive_v1'))<m.calls.findIndex(([method,path])=>method==='PUT'&&path.endsWith('paper_execution_ledger.json')));
 assert.equal((await ledger.compactHistory()).revision,out.revision);
});
test('archive denial, corrupt receipt, failed root write or concurrent ETag never removes a single live field',async()=>{
 for(const cfg of [{deny:true},{corrupt:true},{rootError:true},{conflict:true}]){
  const m=mock(cfg),before=structuredClone(m.state),r=await create(m).compactHistory();
  assert.equal(r.status,cfg.conflict?'CONCURRENT_RETRY':'FAILED');assert.deepEqual(m.state,before);
  if(cfg.deny)assert.match(r.reason,/HTTP 400 PAYLOAD_SIZE/);
  if(cfg.corrupt)assert.match(r.reason,/ARCHIVE_VERIFY_FAILED/);
 }
});
test('error details classify the provider response without leaking arbitrary body',async()=>{
 const m=mock({rootError:true});const l=create(m);
 await assert.rejects(l.reserveOpen({symbol:'BTCUSDT',idempotencyKey:'TEST',source:'PAPER_CLOUD',marginUsd:1}),/Firebase ledger PUT HTTP 400 PAYLOAD_SIZE/);
});

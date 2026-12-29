'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {createFirebaseLedger}=require('../js/core/paper-account-ledger');
const {canBatchObservation,createObservationBatch}=require('../cloud-worker/paper-observation-batch');
const snapshot=(id,symbol)=>({id,symbol,source:'PAPER_CLOUD',side:'LONG',entry:10,stop:9,initialStop:9,qtyInitial:10,qtyOpen:10,remainingQty:10,remWeight:1,remainingFraction:1,partialStage:0,realizedUsd:0,marginUsd:10,leverage:10,partials:[],lastTickSec:100,openedSec:90,beLocked:false,targetTouched:false});
const pos=(id,symbol)=>({id,symbol,source:'PAPER_CLOUD',side:'LONG',status:'OPEN',entry:10,stop:9,qty:10,remainingQty:10,marginUsd:10,notionalUsd:100,remainingFraction:1,leverage:10,realizedNetUsd:0,snapshotRevision:4,snapshot:snapshot(id,symbol)});
function fixture(){
 let state={schemaVersion:1,revision:5,account:{equityUsd:250,realizedNetUsd:0},positions:{a:pos('a','AAAUSDT'),b:pos('b','BBBUSDT')},reservations:{},events:[],shadowComparisons:[],migrations:{}};
 let rev=1, get=0,put=0,conflicts=0,change;
 function mutate(fn){fn(state);rev++;}
 const ledger=createFirebaseLedger({dbUrl:'https://sample.firebaseio.com',now:()=>200000,maxAttempts:3,fetchImpl:async(_url,req)=>{
  if(req.method==='GET'){get++;return {ok:true,headers:{get:()=>String(rev)},json:async()=>structuredClone(state)};}
  put++;if(change){const f=change;change=null;mutate(f);}
  if(req.headers['If-Match']!==String(rev)){conflicts++;return {ok:false,status:412};}
  state=JSON.parse(req.body);rev++;return {ok:true,status:200,body:{cancel:async()=>{}}};
 }});
 return {ledger,mutate,get state(){return state;},get calls(){return {get,put,conflicts};},onNextPut(fn){change=fn;}};
}
const opts={paperExit:{expectedSnapshotRevision:4}};
const row=(id,symbol,patch={})=>({id,options:opts,position:{...snapshot(id,symbol),lastTickSec:101,lastPrice:10.5,paperMacroRunner:{mode:'HOLD'},...patch}});
test('two final pure observations use one root GET/PUT and preserve account plus receipts',async()=>{
 const f=fixture(); const before=structuredClone(f.state.account);
 const r=await f.ledger.updatePaperObservations([row('a','AAAUSDT'),row('b','BBBUSDT')]);
 assert.equal(r.written,2); assert.deepEqual(f.calls,{get:1,put:1,conflicts:0});
 assert.deepEqual(f.state.account,before); assert.equal(f.state.positions.a.snapshotRevision,5);assert.equal(f.state.positions.b.snapshot.lastTickSec,101);
 assert.equal(f.state.positions.a.stop,9);assert.equal(f.state.positions.b.remainingQty,10);
});
test('batch cannot conceal a financial change or a stale position',async()=>{
 const f=fixture();
 let r=await f.ledger.updatePaperObservations([row('a','AAAUSDT',{stop:9.5}),row('b','BBBUSDT',{realizedUsd:1})]);
 assert.equal(r.written,0); assert.equal(f.calls.put,0);assert.equal(f.state.account.equityUsd,250);
 f.onNextPut(s=>{s.positions.a.status='CLOSED';s.positions.a.snapshotRevision=5;});
 r=await f.ledger.updatePaperObservations([row('a','AAAUSDT'),row('b','BBBUSDT')]);
 assert.equal(f.calls.conflicts,1);assert.equal(r.written,1);assert.equal(r.results[0].ok,false);assert.equal(f.state.positions.a.status,'CLOSED');assert.equal(f.state.positions.b.snapshotRevision,5);
});
test('batch respects stale revision, duplicated ids and cursor regression',async()=>{
 const f=fixture();const stale=row('a','AAAUSDT');stale.options={paperExit:{expectedSnapshotRevision:3}};
 const r=await f.ledger.updatePaperObservations([stale,row('b','BBBUSDT',{lastTickSec:100})]);
 assert.equal(r.written,0);assert.equal(f.calls.put,0);assert.ok(r.results.every(a=>!a.ok));
 await assert.rejects(f.ledger.updatePaperObservations([row('a','AAAUSDT'),row('a','AAAUSDT')]),/inválido/);
});
test('queue does not mutate frame before ACK or on rejected transport; events and stops remain immediate',async()=>{
 const f=fixture(),a=snapshot('a','AAAUSDT'),b=row('a','AAAUSDT').position;
 const tick={ok:true,events:[],changed:true};
 assert.equal(canBatchObservation(a,b,[tick]),true);
 for(const patch of [{stop:9.5},{qtyOpen:8},{realizedUsd:1},{paperAdaptiveBe:{armedAt:100}}])assert.equal(canBatchObservation(a,{...b,...patch},[tick]),false);
 for(const patch of [{close:'STOP LOSS'},{events:[{type:'TRAIL_SURF'}]},{realizedDeltaUsd:1}])assert.equal(canBatchObservation(a,b,[{...tick,...patch}]),false);
 const q=createObservationBatch(f.ledger);assert.equal(q.enqueue('a',a,b,opts),true);
 assert.equal(a.lastTickSec,100);const stats=await q.flush();assert.equal(stats.written,1);assert.equal(a.lastTickSec,101);assert.equal(a.__paperExitSnapshotRevision,5);
 const q2=createObservationBatch({updatePaperObservations:async()=>{throw Error('timeout');}});
 q2.enqueue('a',a,{...a,lastTickSec:102},opts);assert.equal((await q2.flush()).rejected,1);assert.equal(a.lastTickSec,101);
});

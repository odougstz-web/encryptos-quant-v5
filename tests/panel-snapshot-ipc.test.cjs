'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createSnapshotWriter,readSnapshot}=require('../cloud-worker/panel-snapshot-ipc');
const {createSessionTracker}=require('../cloud-worker/session-tracker');
const {createPanelExporter}=require('../cloud-worker/panel-exporter');
const {unpackStandardizedCoins}=require('../cloud-worker/telegram-top3-notifier');
const {createPaperBoundarySync}=require('../cloud-worker/paper-boundary-sync');
const noop=()=>{};
function fixture(ts,trades=1000){return {schema:'encryptos.eassets.v2.matrix500',ts,coinCount:1,coins:{BASEDUSDT:{price:.06233,__panelRank:31,'trades_minute:1m':trades}},matrix:{cols:[],rows:{}}};}
test('atomic handoff preserves exact batch and rejects stale, future and non-monotone data',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panel-ipc-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'snapshot.json');let now=1798570800000;
 const write=createSnapshotWriter(file,()=>now),first=fixture(now-1000,769);
 assert.equal(write(first),true);assert.deepEqual(readSnapshot(file,now),first);
 assert.equal(write(fixture(now-2000)),false);assert.equal(write(fixture(now+1)),false);
 assert.equal(write(fixture(now-30000)),false);assert.equal(readSnapshot(file,now+30000),null);
 assert.equal(fs.statSync(file).mode&0o777,0o600);assert.deepEqual(fs.readdirSync(dir),['snapshot.json']);
 const next=fixture(now,900);assert.equal(write(next),true);assert.deepEqual(readSnapshot(file,now),next);
 assert.deepEqual(unpackStandardizedCoins(readSnapshot(file,now),false),unpackStandardizedCoins(next,false));
});
test('collector passes unchanged payload to local consumer before blocked remote write',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panel-ipc-tracker-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'snapshot.json');const write=createSnapshotWriter(file);
 let entered=false;let exported;const tracker=createSessionTracker({
  fbRequest:async (p,m,b)=>{if(p==='standardized_latest'){entered=true;exported=b;assert.deepEqual(readSnapshot(file),b);return false;}return true;},
  log:noop,r2:n=>Number.isFinite(n)?Number(n.toFixed(2)):0,normSym:s=>s,
  numScalar:(v,f=null)=>Number.isFinite(parseFloat(v))?parseFloat(v):f,clamp1:v=>Math.max(-1,Math.min(1,v)),
  SKIP_META_KEYS:new Set(),MATRIX_COLS:[],LEGACY_COINS_CAP:35,updateTop3TrackerAndMl:async()=>{},publishLocalSnapshot:write
 });
 const raw={BASEDUSDT:{price:.06233,'trades_minute:1m':769,'trades_second:1m':12.8},BTCUSDT:{price:48285.9}};
 const result=await tracker.processAllCoinsSessionsAndPublish(JSON.stringify(raw),'TEST',{startedAt:Date.now(),ticks:0,lastSaveTs:0,bySym:{}},{});
 assert.equal(result,null);assert.equal(entered,true);assert.equal(exported.coins.BASEDUSDT['trades_minute:1m'],769);
 assert.equal(exported.coins.BASEDUSDT.__panelRank,1);
});
test('same-cycle boundary repair obtains the genuinely newer batch through local handoff',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panel-ipc-boundary-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'snapshot.json');const open=1798570800000;let now=open+500;
 const old=open-200,newTs=open+800;const write=createSnapshotWriter(file,()=>now);
 const candidate={bucket:'E2_PULLBACK',subBotId:'G5'},paper={rows:[{marketOpenTimeMs:open}],audit:{}};
 const align=createPaperBoundarySync({now:()=>now,readSnapshot:()=>readSnapshot(file,now),readTape:()=>paper,
  lookup:s=>new Map([['BASEDUSDT',{candidate,coin:{__paperInputs:{asOfMs:s.ts}}}]]),
  sleep:async ms=>{now+=ms;write(fixture(newTs,769));}});
 const r=await align({symbol:'BASEDUSDT',tf:'5m',paper,coin:{__paperInputs:{asOfMs:old}},candidate});
 assert.equal(r.receipt.status,'REALIGNED');assert.equal(r.receipt.snapshotMs,newTs);
});
test('failed capture does not re-stamp a previous clipboard or network response',async()=>{
 const stale=JSON.stringify({BASEDUSDT:{price:.06233,description:'x'.repeat(120)}});
 global.window={__cloudLatestApiJson:stale,__cloudCapturedJson:stale,__cloudCaptureVia:'CLIPBOARD_API'};
 try{
  const page={url:()=> 'https://example.test/panel',evaluate:async fn=>{
   const source=String(fn);if(source.includes("window.__cloudCapturedJson = ''"))return fn();
   if(source.includes("window.__cloudLatestApiJson || ''"))return fn();
   if(source.includes("raw: window.__cloudCapturedJson"))return fn();
   return false;
  }};
  const exporter=createPanelExporter({EASSETS_PANEL_URL:'https://example.test/panel',sleep:async()=>{},log:noop});
  assert.deepEqual(await exporter.triggerPanelJsonModalAndCapture(page,{latestNetworkJson:stale,latestNetworkObservedAt:Date.now()-3000}),{raw:'',via:''});
 }finally{delete global.window;}
});

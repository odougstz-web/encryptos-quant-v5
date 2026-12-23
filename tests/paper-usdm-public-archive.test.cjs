'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {deflateRawSync}=require('node:zlib');
const {parseZip,parseDay,aggregate,createPublicArchiveReader}=require('../cloud-worker/paper-usdm-public-archive');
const {createPaperUsdmStream}=require('../cloud-worker/paper-usdm-stream');
const H=3600000,D=H*24,midnight=Date.UTC(2026,11,22),sym='SKYAIUSDT';
const hourly=t=>[t,1,1.2,.9,1.1,50,t+H-1,100,5,25,55,0];
const daily=t=>Array.from({length:24},(_,i)=>hourly(t+i*H));
const fakeSocket=()=>({readyState:1,addEventListener(){},send(){},close(){}});
const immediate=()=>new Promise(r=>setImmediate(r));
function makeZip(name,csv){
 const n=Buffer.from(name),raw=Buffer.from(csv),data=deflateRawSync(raw);
 const a=Buffer.alloc(30);a.writeUInt32LE(0x04034b50);a.writeUInt16LE(8,8);a.writeUInt16LE(n.length,26);
 const b=Buffer.alloc(46);b.writeUInt32LE(0x02014b50);b.writeUInt16LE(8,10);b.writeUInt32LE(data.length,20);b.writeUInt32LE(raw.length,24);b.writeUInt16LE(n.length,28);
 const e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);e.writeUInt32LE(b.length+n.length,12);e.writeUInt32LE(a.length+n.length+data.length,16);
 return Buffer.concat([a,n,data,b,n,e]);
}
test('published USD-M archive authenticates the named CSV, rejects invalid and gap-filled candles',()=>{
 const start=midnight-D,arr=daily(start),name='SKYAIUSDT-1h-2026-12-21.csv';
 const zip=makeZip(name,arr.map(r=>r.join(',')).join('\n'));
 assert.deepEqual(parseDay(parseZip(zip,name),start),arr);
 assert.throws(()=>parseZip(zip,'OTHER.csv'));
 assert.throws(()=>parseDay([...arr,arr[0]].map(r=>r.join(',')).join('\n'),start));
 const missing=arr.filter((_,i)=>i!==3);
 assert.equal(aggregate(missing,4*H).length,5);
 assert.equal(aggregate(missing,D).length,0);
 assert.deepEqual(aggregate(arr,D)[0],[start,1,1.2,.9,1.1,1200,midnight-1,2400,120,600,1320,0]);
});
test('reader validates SHA256 and only downloads days before current UTC date',async()=>{
 const urls=[];
 const read=createPublicArchiveReader({now:()=>midnight+H,fetcher:async url=>{
   urls.push(url);
   if(!url.includes('2026-12-21'))return {ok:false,status:404};
   const name='SKYAIUSDT-1h-2026-12-21';
   const zip=makeZip(name+'.csv',daily(midnight-D).map(r=>r.join(',')).join('\n'));
   if(url.endsWith('.CHECKSUM'))return {ok:true,text:async()=>createHash('sha256').update(zip).digest('hex')+'  '+name+'.zip'};
   return {ok:true,arrayBuffer:async()=>zip};
 }});
 const rows=await read(sym);
 assert.equal(rows['1h'].length,24);assert.equal(rows['4h'].length,6);assert.equal(rows['1d'].length,1);
 assert.ok(urls.every(url=>url.startsWith('https://data.binance.vision/data/futures/um/daily/klines/SKYAIUSDT/1h/')&&!url.includes('2026-12-22')));
 const bad=createPublicArchiveReader({now:()=>midnight+H,fetcher:async url=>{
   if(!url.includes('2026-12-21'))return {ok:false,status:404};
   return url.endsWith('.CHECKSUM')?{ok:true,text:async()=> '0'.repeat(64)+'  SKYAIUSDT-1h-2026-12-21.zip'}:
     {ok:true,arrayBuffer:async()=>makeZip('SKYAIUSDT-1h-2026-12-21.csv','bad')};
 }});
 assert.equal((await bad(sym))['1h'].length,0);
});
test('archive can warm daily context independently of REST, cannot create an intraday quote or bridge missing hours',async()=>{
 const rows=Array.from({length:13},(_,i)=>daily(midnight-(i+1)*D)).flat().sort((a,b)=>a[0]-b[0]);
 const at=midnight+2*H+500;
 const tape=createPaperUsdmStream({recordedTfs:['1m','5m','15m','1h','4h','1d'],warmTfs:['1m','5m','15m','1h','4h','1d'],
   now:()=>at,makeSocket:fakeSocket,historyFetch:async()=>({ok:false,status:451}),
   archiveFetch:async()=>({'1h':rows,'4h':aggregate(rows,4*H),'1d':aggregate(rows,D)})});
 tape.updateSymbols([sym]);await immediate();await tape.prewarm();await immediate();
 assert.equal(tape.status().history5m.rest,'HTTP_451');
 assert.equal(tape.status().historyByTf['1d'].ready,1);
 assert.equal(tape.status().historyByTf['4h'].ready,1);
 assert.equal(tape.status().historyByTf['1h'].ready,0,'two unobserved intraday hours remain unavailable');
 const day=tape.closedWindow(sym,'1d',12,at);
 assert.equal(day.length,12);assert.equal(day.at(-1).marketTransport,'BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE');
 assert.equal(day.at(-1).marketObservedAtMs,at);
 assert.deepEqual(tape.closedWindow(sym,'1d',12,at-1),[]);
 assert.deepEqual(tape.window(sym,'1d',12,at),[]);
 assert.deepEqual(tape.window(sym,'5m',45,at),[]);
});
test('multi-TF recorder recovers exact final rows, not fresh prices, and preserves receipt time',async()=>{
 const at=midnight+2*H+500,start=midnight+H,raw=[start,start+H-1,start+H+1,start+H+2,1,1.2,.9,1.1,50,100,55,5];
 const tape=createPaperUsdmStream({recordedTfs:['1h','4h'],warmTfs:['1h','4h'],backupFrames:['1h'],now:()=>at,makeSocket:fakeSocket,
   backupRead:async(s,tf)=>{assert.equal(s,sym);assert.equal(tf,'1h');return [{a:raw},{}];}});
 tape.updateSymbols([sym]);await immediate();await tape.recoverFrameBackup([sym]);
 const r=tape.closedWindow(sym,'1h',2,at);
 assert.equal(r.length,1);assert.equal(r[0].marketTransport,'BINANCE_USDM_RECORDER_WS');assert.equal(r[0].marketObservedAtMs,at);
 assert.deepEqual(tape.window(sym,'1h',2,at),[]);
 assert.equal(tape.status().multiFrameBackup.restored,1);
});

test('macro repairs survive child ring eviction and restart, never create a live quote or fill a missing child',async()=>{
 const Q=900000,at=midnight+12*H+6000,target=midnight+5*H,other=midnight+4*H;
 const pack=(t,step,p=1)=>[t,t+step-1,t+step,t+step+2,p,p+.2,p-.1,p+.1,50,100,55,5];
 const h={};
 for(let i=1;i<=96;i++){
   const t=midnight+12*H-i*H;
   if(t!==target&&t!==other)h[t]=pack(t,H);
 }
 const quarters={};
 for(const t of [target,other])for(let i=0;i<4;i++){
   if(t===other&&i===2)continue;
   quarters[t+i*Q]=pack(t+i*Q,Q);
 }
 const written={};
 const tape=createPaperUsdmStream({recordedTfs:['15m','1h'],warmTfs:['15m','1h'],now:()=>at,makeSocket:fakeSocket,
   read:async()=>({'15m':quarters,'1h':h}),write:async(_,batch)=>Object.assign(written,batch)});
 tape.updateSymbols([sym]);await immediate();
 assert.equal(tape.closedWindow(sym,'1h',95,at).length,7,'only the provable hour is repaired, the incomplete older hour stops continuity');
 await tape.flush(true);
 const persisted=Object.values(written).filter(p=>p[12]==='BINANCE_USDM_FINAL_ALIGNED_AGGREGATE');
 assert.equal(persisted.length,1);assert.equal(persisted[0][0],target);
 assert.equal(persisted[0][3],target+H+2);
 assert.equal(tape.status().multiFrameBackup.macroRepairs,1);
 const restarted=createPaperUsdmStream({recordedTfs:['15m','1h'],warmTfs:['15m','1h'],now:()=>at,makeSocket:fakeSocket,
   read:async()=>({'1h':{...h,[target]:persisted[0]}})});
 restarted.updateSymbols([sym]);await immediate();
 assert.equal(restarted.closedWindow(sym,'1h',95,at).length,7);
 assert.equal(restarted.closedWindow(sym,'1h',95,at)[0].marketTransport,'BINANCE_USDM_FINAL_ALIGNED_AGGREGATE');
 assert.deepEqual(restarted.window(sym,'1h',48,at),[]);
});
test('full macro target is backfilled even after recent 24h are ready and a genuine recorder close upgrades an aggregate',async()=>{
 const at=midnight+12*H+6000,start=midnight+12*H,pack=(t)=>[t,t+H-1,t+H,t+H+2,1,1.2,.9,1.1,50,100,55,5];
 const initial=Object.fromEntries(Array.from({length:26},(_,i)=>[i,pack(start-(i+1)*H)]));
 initial[0]=[...initial[0],'BINANCE_USDM_FINAL_ALIGNED_AGGREGATE'];
 delete initial[25];
 let calls=0;
 const recorder=Object.fromEntries(Array.from({length:95},(_,i)=>[i,pack(start-(i+1)*H)]));
 const tape=createPaperUsdmStream({recordedTfs:['1h','4h'],warmTfs:['1h','4h'],backupFrames:['1h'],now:()=>at,makeSocket:fakeSocket,
   read:async()=>({'1h':initial}),backupRead:async()=>{calls++;return [recorder];}});
 tape.updateSymbols([sym]);await immediate();
 assert.equal(tape.closedWindow(sym,'1h',95,at).length,25);
 await tape.recoverFrameBackup([sym]);await tape.recoverFrameBackup([sym]);
 assert.equal(calls,1);assert.equal(tape.closedWindow(sym,'1h',95,at).length,95);
 assert.equal(tape.closedWindow(sym,'1h',1,at)[0].marketTransport,'BINANCE_USDM_RECORDER_WS');
});

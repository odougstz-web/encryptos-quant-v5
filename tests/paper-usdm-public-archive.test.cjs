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
test('long-cycle archive can request only bounded missing older dates without reading present days',async()=>{
 const urls=[];
 const read=createPublicArchiveReader({now:()=>midnight+H,fetcher:async url=>{urls.push(url);return {ok:false,status:404}}});
 await read(sym,midnight+H,{days:[midnight-D*35,midnight-D*35,midnight-D*15,midnight,midnight-D*60]});
 assert.equal(urls.length,2);
 assert.ok(urls.some(url=>url.includes(new Date(midnight-35*D).toISOString().slice(0,10))));
 assert.ok(urls.some(url=>url.includes(new Date(midnight-15*D).toISOString().slice(0,10))));
});
test('extended history coverage is distinct from basic readiness and survives persisted old/new slots',async()=>{
 const slots={},at=midnight+500;
 for(const [tf,width,count] of [['4h',4*H,168],['1d',D,48]]){
  slots[tf]={};
  for(let i=1;i<=count;i++){const open=midnight-i*width;slots[tf][(i<10?'old_':'cycle_')+i]=[open,open+width-1,open+width+5,open+width+5,1,1.2,.9,1.1,50,100,55,5];}
 }
 const tape=createPaperUsdmStream({recordedTfs:['1h','4h','1d'],warmTfs:['1h','4h','1d'],now:()=>at,read:async()=>slots,makeSocket:fakeSocket});
 tape.updateSymbols([sym]);await immediate();
 assert.equal(tape.closedWindow(sym,'4h',168,at).length,168);
 assert.equal(tape.closedWindow(sym,'1d',48,at).length,48);
 assert.equal(tape.status().historyByTf['1d'].requiredClosed,12);
 assert.equal(tape.status().cycleHistoryByTf['4h'].ready,1);
 assert.equal(tape.status().cycleHistoryByTf['1d'].ready,1);
});

'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {createReservoir,catalogSymbols,ROOT,RING,STEP,MAX_SYMBOLS,SHARD_SIZE}=require('../cloud-worker/paper-usdm-reservoir');
const {createRecorderBackupReader,prepareSeed,recentCount,SEED_ROOT,REST}=require('../cloud-worker/paper-usdm-backup-reader');
const {createPaperUsdmStream,decode}=require('../cloud-worker/paper-usdm-stream');
const {readOriginalPaperStream}=require('../cloud-worker/telegram-top3-notifier');
const {collectSeed}=require('../tools/seed-usdm-history.cjs');
const t=1797703200000,sym='QUSDT';
const catalog=(xs,at=t)=>JSON.stringify({stream:'!markPrice@arr@1s',data:xs.map(s=>({e:'markPriceUpdate',s,E:at,st:1}))});
function final(start,s=sym,closed=true){const T=start+STEP-1,E=closed?T+2:start+10;return {stream:s.toLowerCase()+'@kline_5m',data:{e:'kline',s,E,k:{s,i:'5m',t:start,T,x:closed,o:'1',h:'1.2',l:'.9',c:'1.1',q:'300',Q:'150',n:43,v:'250'}}};}
const pack=(start,s=sym)=>decode(JSON.stringify(final(start,s)),start+STEP+20).packed;
function restRow(open){return [open,'1','1.2','.9','1.1','250',open+STEP-1,'300',43,'125','150','0'];}
function fixture(write=async()=>{},warmMinute=false,warmMacro=false){
 let at=t+500;const sockets=[];
 const r=createReservoir({lane:'a',warmMinute,warmMacro,now:()=>at,write,makeSocket:url=>{
  const hooks={},sent=[];const sock={url,hooks,sent,readyState:1,addEventListener(e,f){hooks[e]=f;},send(raw){sent.push(JSON.parse(raw));},close(){this.readyState=3;}};
  sockets.push(sock);return sock;
 }});
 return {r,sockets,time(v){at=v;},msg(s,data){s.hooks.message({data:typeof data==='string'?data:JSON.stringify(data)});}};
}
test('catalog discovers full public USDT universe without eAssets, rejecting stale/CM/foreign data',()=>{
 const xs=catalog(['QUSDT','BTCUSDT','ETHUSD'],t);a.deepEqual(catalogSymbols(xs,t+1000),['QUSDT','BTCUSDT']);
 const j=JSON.parse(xs);j.data[0].st=2;a.deepEqual(catalogSymbols(JSON.stringify(j),t+1000),['BTCUSDT']);
 a.deepEqual(catalogSymbols(xs,t+16000),[]);a.deepEqual(catalogSymbols('invalid',t),[]);
 const f=fixture();f.r.tick();f.msg(f.sockets[0],catalog(Array.from({length:1300},(_,i)=>'Y'+i+'USDT'),t));f.r.tick();
 a.equal(f.r.status().trackedSymbols,MAX_SYMBOLS);a.equal(f.r.status().shards,Math.ceil(MAX_SYMBOLS/SHARD_SIZE));
 a.ok(f.sockets.slice(1).every(s=>new URL(s.url).searchParams.get('streams').split('/').length<=SHARD_SIZE));
});
test('Q prewarms before Top35, only exact final candles persist under isolated bounded lane; no price or rank writes',async()=>{
 const writes=[],f=fixture(async(path,changes)=>writes.push({path,changes}));
 f.r.updateRoster(['BTCUSDT']);f.r.tick();f.msg(f.sockets[0],catalog([sym,'BTCUSDT']));f.r.tick();
 const sock=f.sockets[1];a.equal(sock.sent.length,1);a.ok(sock.sent[0].params.includes('qusdt@kline_5m'));
 f.msg(sock,{id:sock.sent[0].id,result:null});
 f.msg(sock,final(t,sym,false));await f.r.flush(true);a.equal(writes.length,0);
 f.time(t+STEP+20);f.msg(sock,final(t,sym));f.msg(sock,final(t,sym));
 const wrong=final(t,'FOREIGNUSDT');f.msg(sock,wrong);
 await f.r.flush(true);a.equal(writes.length,1);a.equal(writes[0].path,ROOT+'/a');
 const keys=Object.keys(writes[0].changes);a.equal(keys.length,1);a.equal(keys[0],sym+'/5m/r'+(t/STEP%RING));
 a.equal(Object.values(writes[0].changes)[0].length,12);a.equal(f.r.status().saved,1);
});
test('sampler reconnects a failed shard with all assigned contracts and retains pending data on write failure',async()=>{
 let fail=true;const f=fixture(async()=>{if(fail)throw Error('busy');});
 f.r.updateRoster([sym]);f.r.tick();const first=f.sockets[1];f.time(t+STEP+20);f.msg(first,final(t,sym));
 await f.r.flush(true);a.equal(f.r.status().pending,1);first.hooks.close();f.time(t+STEP+6000);f.r.tick();
 a.ok(f.sockets.at(-1).url.includes('qusdt@kline_5m'));fail=false;await f.r.flush(true);a.equal(f.r.status().pending,0);
});
test('native ring merges two lanes for missing intervals, reads only exact symbols and avoids repeat read during cooldown',async()=>{
 const calls=[],now=t+500;
 const l1=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*STEP)]).filter(([i])=>i%2===0));
 const l2=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*STEP)]).filter(([i])=>i%2===1));
 const read=createRecorderBackupReader({now:()=>now,read:async path=>{calls.push(path);if(path.startsWith(ROOT))return path.includes('/a/')?l1:l2;return null;}});
 const result=await read(sym,'5m',44);a.equal(recentCount(result,sym,'5m',now),44);a.equal(calls.length,4);
 await read(sym,'5m',44);a.equal(calls.length,4);
 a.ok(calls.every(p=>p.endsWith('/QUSDT/5m')));
 a.deepEqual(await read('../bad','5m'),[]);
});
test('Q joining fresh worker after 44 native closes is immediately ready only with native mark',async()=>{
 const now=t+500,ring=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*STEP)]));
 const backupRead=createRecorderBackupReader({now:()=>now,read:async p=>p===ROOT+'/a/QUSDT/5m'?ring:null});
 const hooks={};const stream=createPaperUsdmStream({now:()=>now,read:async()=>null,backupRead,makeSocket:()=>({readyState:1,addEventListener(e,f){hooks[e]=f;},send(){},close(){}})});
 stream.updateSymbols([sym]);await new Promise(r=>setImmediate(r));await stream.recoverBackup([sym]);
 a.equal(readOriginalPaperStream(stream,sym,'5m',now).audit.failure,'USD_M_MARK_NOT_CURRENT');
 hooks.message({data:JSON.stringify(final(t,sym,false))});
 const ready=readOriginalPaperStream(stream,sym,'5m',now);a.equal(ready.audit.failure,null);a.equal(ready.audit.closedCandles,44);a.equal(ready.audit.historicalRecorder,44);
 a.deepEqual(stream.window('OTHERUSDT','5m',44,now),[]);
});
test('explicit verified REST seed handles the cold start immediately; no fake or future rows',async()=>{
 const now=t+500,seed={schema:1,symbol:sym,tf:'5m',source:REST,capturedAt:now,rows:Array.from({length:44},(_,i)=>restRow(t-(i+1)*STEP))};
 a.ok(prepareSeed(seed,sym,'5m',now));a.equal(prepareSeed({...seed,symbol:'OTHERUSDT'},sym,'5m',now),null);
 a.equal(prepareSeed({...seed,capturedAt:now+1},sym,'5m',now),null);
 a.equal(prepareSeed({...seed,rows:[...seed.rows,restRow(t)]},sym,'5m',now),null);
 const read=createRecorderBackupReader({now:()=>now,read:async p=>p===SEED_ROOT+'/QUSDT/5m'?seed:null});
 const hooks={},stream=createPaperUsdmStream({now:()=>now,read:async()=>null,backupRead:read,makeSocket:()=>({readyState:1,addEventListener(e,f){hooks[e]=f;},send(){},close(){}})});
 stream.updateSymbols([sym]);await new Promise(r=>setImmediate(r));await stream.recoverBackup([sym]);
 hooks.message({data:JSON.stringify(final(t,sym,false))});
 const ready=readOriginalPaperStream(stream,sym,'5m',now);a.equal(ready.audit.failure,null);a.equal(ready.audit.historicalRest,44);a.equal(ready.audit.historicalRecorder,0);a.equal(ready.rows.at(-1).marketTransport,'BINANCE_USDM_PUBLIC_WS');
});
test('seed capture uses official endpoint, closed cutoff and refuses 451 with no fallback',async()=>{
 const now=t+500,rows=Array.from({length:44},(_,i)=>restRow(t-(i+1)*STEP));
 const seed=await collectSeed(sym,async u=>{a.equal(u.hostname,'fapi.binance.com');a.equal(u.searchParams.get('endTime'),String(t-1));return {ok:true,json:async()=>rows};},()=>now);
 a.equal(seed.rows.length,44);
 await a.rejects(()=>collectSeed(sym,async()=>({ok:false,status:451}),()=>now),/451/);
});

function packMinute(start,s=sym){
 const T=start+60000-1,E=T+2;
 return decode(JSON.stringify({stream:s.toLowerCase()+'@kline_1m',data:{e:'kline',s,E,k:{s,i:'1m',t:start,T,x:true,o:'1',h:'1.2',l:'.9',c:'1.1',q:'300',Q:'150',n:43,v:'250'}}}),start+60000+20).packed;
}
test('USD-M minute backup falls back to lane B if lane A is down, and never uses forming/future rows',async()=>{
 const calls=[],now=t+500,ring=Object.fromEntries(Array.from({length:80},(_,i)=>[i,packMinute(t-(i+1)*60000)]));
 const reader=createRecorderBackupReader({now:()=>now,read:async path=>{
  calls.push(path);if(path.includes('/a/'))throw Error('lane A unavailable');
  return path.endsWith('/QUSDT/1m')?{...ring,future:packMinute(t)}:null;
 }});
 const result=await reader(sym,'1m',80);
 a.equal(recentCount(result,sym,'1m',now),80);
 a.deepEqual(calls,['paper_usdm_recorder_v1/a/QUSDT/1m','paper_usdm_recorder_v1/b/QUSDT/1m']);
 const hooks={};const stream=createPaperUsdmStream({now:()=>now,read:async()=>null,backupRead:reader,
  recordedTfs:['1m'],warmTfs:['1m'],backupFrames:['1m'],makeSocket:()=>({readyState:1,addEventListener(e,f){hooks[e]=f;},send(){},close(){}})});
 stream.updateSymbols([sym]);await new Promise(r=>setImmediate(r));await stream.recoverFrameBackup([sym]);
 a.equal(stream.closedWindow(sym,'1m',80,now).length,80);
 a.equal(stream.window(sym,'1m',81,now).length,0); // no live quote fabricated
 a.equal(stream.closedWindow(sym,'1m',100,now).length,80);
});
test('USD-M minute backup reads B only for an actual gap and invalidates cache at next candle',async()=>{
 let now=t+500;const calls=[];
 const full=Object.fromEntries(Array.from({length:44},(_,i)=>[i,packMinute(t-(i+1)*60000)]));
 const reader=createRecorderBackupReader({now:()=>now,read:async path=>{calls.push(path);return path.includes('/a/')?full:{last:packMinute(t)};}});
 a.equal(recentCount(await reader(sym,'1m',44),sym,'1m',now),44);
 a.equal(calls.length,1);
 await reader(sym,'1m',44);a.equal(calls.length,1);
 now=t+60000+500;
 a.equal(recentCount(await reader(sym,'1m',44),sym,'1m',now),45);
 a.deepEqual(calls,['paper_usdm_recorder_v1/a/QUSDT/1m','paper_usdm_recorder_v1/a/QUSDT/1m','paper_usdm_recorder_v1/b/QUSDT/1m']);
});

test('4USDT 16:17 BRT historical fixture: exact minute gap recovered without a live quote or future data',async()=>{
 // Real public USD-M closed candles, mocked recorder arrival times. This
 // validates data-layer recovery only, not an historical decision or fill.
 const fixture=require('./fixtures/paper-4usdt-20261224-1917-1m.json');
 const at=fixture.decisionBoundaryMs+500,sym=fixture.symbol;
 const ring=Object.fromEntries(fixture.rows.map((k,i)=>{
   const [open,o,h,l,c,v,close,q,n,,buy]=k;
   return [i,[open,close,close+1,close+100,...[o,h,l,c,v,q,buy].map(Number),n]];
 }));
 // Remove an exact historical minute from the primary lane.
 const hole=77,primary={...ring};delete primary[hole];
 a.equal(recentCount([primary],sym,'1m',at),2);
 const reads=[];
 const backupRead=createRecorderBackupReader({now:()=>at,read:async path=>{
   reads.push(path);return path.includes('/a/')?primary:{restored:ring[hole]};
 }});
 const s=createPaperUsdmStream({now:()=>at,read:async()=>null,backupRead,
   recordedTfs:['1m','5m'],warmTfs:['1m','5m'],backupFrames:['1m'],
   makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}})});
 s.updateSymbols([sym],[sym],[sym]);await new Promise(r=>setImmediate(r));await s.recoverFrameBackup([sym]);
 const closed=s.closedWindow(sym,'1m',80,at);
 a.equal(closed.length,80);
 a.equal(closed[hole].marketOpenTimeMs,ring[hole][0]);
 a.equal(closed[hole].close,Number(fixture.rows[hole][4]));
 a.equal(closed[hole].marketObservedAtMs,at);
 a.equal(s.window(sym,'1m',81,at).length,0);
 a.equal(s.status().multiFrameBackup.microPriority[0].contiguousClosed,80);
 a.equal(s.status().multiFrameBackup.microPriority[0].firstMissingOpenMs,null);
 a.equal(reads.length,2);
});

test('volatile minute warmup promotes exact closed bars only when contract joins native roster',async()=>{
 const writes=[],f=fixture(async(path,changes)=>writes.push({path,changes}),true);
 f.r.updateRoster(['BTCUSDT']);f.r.tick();
 f.msg(f.sockets[0],catalog([sym,'BTCUSDT']));
 f.r.tick();const sock=f.sockets[1];
 a.ok(sock.sent[0].params.includes('qusdt@kline_1m'));
 a.ok(sock.sent[0].params.includes('qusdt@kline_5m'));
 f.msg(sock,{id:sock.sent[0].id,result:null});
 const minute=(start,s=sym,closed=true)=>{const j=final(start,s,closed);j.stream=s.toLowerCase()+'@kline_1m';j.data.k.i='1m';j.data.k.T=start+59999;j.data.E=closed?start+60001:start+10;return j;};
 for(let i=0;i<44;i++){const start=t+i*60000;f.time(start+60020);f.msg(sock,minute(start));}
 const end=t+44*60000,at=end+20;
 f.msg(sock,minute(end,sym,false));f.msg(sock,minute(end-60000,'FOREIGNUSDT'));
 a.equal(f.r.status().minuteWarm.ready,1);
 a.equal(f.r.minuteHistory(sym).length,44);
 a.equal(f.r.minuteHistory('FOREIGNUSDT').length,0);
 const copy=f.r.minuteHistory(sym);copy[0][4]=999;a.notEqual(f.r.minuteHistory(sym)[0][4],999);
 await f.r.flush(true);a.equal(writes.length,0);
 const tapeWrites=[],hooks={};
 const tape=createPaperUsdmStream({now:()=>at,read:async()=>null,write:async(path,changes)=>tapeWrites.push({path,changes}),
   storageKey:'paper_usdm_recorder_v1/a',recordedTfs:['1m','5m'],warmTfs:['1m','5m'],
   makeSocket:()=>({readyState:1,addEventListener(e,h){hooks[e]=h;},send(){},close(){}})});
 tape.updateSymbols(['BTCUSDT']);await new Promise(r=>setImmediate(r));
 a.equal(tape.promoteNativeMinuteHistory(sym,f.r.minuteHistory(sym)),0);
 tape.updateSymbols([sym]);await new Promise(r=>setImmediate(r));
 a.equal(tape.promoteNativeMinuteHistory(sym,f.r.minuteHistory(sym)),44);
 a.equal(tape.promoteNativeMinuteHistory(sym,f.r.minuteHistory(sym)),0);
 a.equal(tape.closedWindow(sym,'1m',44,at).length,44);
 a.equal(tape.window(sym,'1m',45,at).length,0);
 await tape.flush(true);
 a.equal(tapeWrites.length,1);a.ok(Object.keys(tapeWrites[0].changes).every(k=>k.startsWith(sym+'/1m/')));
 const reader=createRecorderBackupReader({now:()=>at,read:async path=>path.endsWith('/'+sym+'/1m')?Object.fromEntries(Object.entries(tapeWrites[0].changes).map(([k,v])=>[k.split('/').at(-1),v])):null});
 a.equal(recentCount(await reader(sym,'1m',44),sym,'1m',at),44);
});
test('volatile minute warmup bounded to 80 native closes and preserves missing minutes',async()=>{
 const f=fixture(async()=>{},true);f.r.updateRoster([sym]);f.r.tick();const sock=f.sockets[1];
 for(let i=0;i<100;i++){
  const start=t+i*60000;f.time(start+60020);
  if(i===97)continue;
  const p=final(start,sym,true);p.stream=sym.toLowerCase()+'@kline_1m';p.data.k.i='1m';p.data.k.T=start+59999;p.data.E=start+60001;
  f.msg(sock,p);
 }
 a.equal(f.r.minuteHistory(sym).length,79);a.equal(f.r.status().minuteWarm.ready,0);
 a.equal(f.r.status().minuteWarm.slots,79);a.equal(f.r.status().pending,0);
 f.time(t+181*60000);a.equal(f.r.minuteHistory(sym).length,0);a.equal(f.r.status().minuteWarm.slots,0);
});


test('wide macro prewarms a non-native contract, only exact closed 1h native bars, separate bounded ring',async()=>{
 const writes=[],f=fixture(async(path,changes)=>writes.push({path,changes}),true,true);
 f.r.updateRoster(['BTCUSDT']);f.r.tick();f.msg(f.sockets[0],catalog([sym,'BTCUSDT']));f.r.tick();
 const sock=f.sockets[1];a.ok(sock.sent[0].params.includes('qusdt@kline_1h'));a.ok(!sock.sent[0].params.includes('qusdt@kline_4h'));
 f.msg(sock,{id:sock.sent[0].id,result:null});
 const start=Math.floor(t/3600000)*3600000;
 const macro=(tf,start,closed=true,s=sym)=>{
  const width=tf==='1h'?3600000:14400000;
  const j=final(start,s,closed);j.stream=s.toLowerCase()+'@kline_'+tf;j.data.k.i=tf;j.data.k.T=start+width-1;j.data.E=closed?start+width+1:start+1;return j;
 };
 f.time(start+3600000+20);f.msg(sock,macro('1h',start));f.msg(sock,macro('1h',start));f.msg(sock,macro('1h',start+3600000,false));
 f.msg(sock,macro('1h',start,true,'FOREIGNUSDT'));
 await f.r.flush(true);
 const changes=writes.flatMap(x=>Object.entries(x.changes));
 a.deepEqual(changes.map(([k])=>k),[sym+'/1h/r'+(start/3600000%24)]);
 a.ok(changes.every(([,p])=>p.length===12));a.equal(f.r.status().macroWarm.final1h,1);a.equal(f.r.status().finalSymbols,0);
});
test('PLAY missing 4h candle restored via four native hourly receipts from wide lane, no future receipt or mark',async()=>{
 const width=3600000, four=4*width,now=Date.UTC(2026,11,25,22,5,47),end=Math.floor(now/four)*four;
 const symbol='PLAYUSDT',start=end-3*four;
 // Real market geometry is covered separately by the five-case fixture.
 const row=(start,width,delta=100)=>[start,start+width-1,start+width+1,start+width+delta,1,1.2,.9,1.1,250,300,150,43];
 const hours=Array.from({length:4},(_,i)=>row(start+i*width,width));
 // Last two 4h closes exist; the third is absent on BOTH narrow lanes.
 const narrow4={last:row(end-four,four),prev:row(end-2*four,four)};
 const calls=[];
 const read=createRecorderBackupReader({now:()=>now,read:async p=>{
   calls.push(p);
   return p==='paper_usdm_recorder_v1/a/'+symbol+'/4h'?narrow4:
    p===ROOT+'/b/'+symbol+'/1h'?Object.fromEntries(hours.map((r,i)=>[i,r])):null;
 }});
 const stream=createPaperUsdmStream({now:()=>now,read:async()=>null,backupRead:read,recordedTfs:['1h','4h'],warmTfs:['1h','4h'],backupFrames:['1h','4h'],
  makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}})});
 stream.updateSymbols([symbol],[symbol]);await new Promise(r=>setImmediate(r));await stream.recoverFrameBackup([symbol]);
 const rows=stream.closedWindow(symbol,'4h',8,now);a.equal(rows.length,3);a.equal(rows[0].marketOpenTimeMs,start);
 a.equal(rows[0].marketTransport,'BINANCE_USDM_FINAL_ALIGNED_AGGREGATE');a.equal(rows[0].marketObservedAtMs,now);
 a.equal(stream.closedWindow(symbol,'4h',8,now-1).length,0);a.equal(stream.window(symbol,'4h',8,now).length,0);
 a.ok(calls.includes(ROOT+'/b/'+symbol+'/1h'));a.ok(!calls.some(p=>p.startsWith(ROOT)&&p.endsWith('/4h')));
});

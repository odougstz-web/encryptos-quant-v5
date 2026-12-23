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
function fixture(write=async()=>{}){
 let at=t+500;const sockets=[];
 const r=createReservoir({lane:'a',now:()=>at,write,makeSocket:url=>{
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

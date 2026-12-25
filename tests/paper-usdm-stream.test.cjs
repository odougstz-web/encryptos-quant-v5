'use strict';
const { test }=require('node:test'); const assert=require('node:assert/strict');
const { decode,createPaperUsdmStream }=require('../cloud-worker/paper-usdm-stream');
const tf='5m', sym='MMTUSDT', step=300000, t=1797703200000;
function packet(start,closed,{s=sym,q='300',Q='150',n=43}={}){
 const T=start+step-1,E=closed?T+2:start+10;
 return {stream:s.toLowerCase()+'@kline_'+tf, data:{ e:'kline',s,E,k:{s,i:tf,t:start,T,x:closed,o:'1',h:'1.2',l:'.9',c:'1.1',q,Q,n,v:'250'}}};
}
const pack=(open)=>decode(JSON.stringify(packet(open,true)),open+step+20).packed;
function fixture(read=async()=>null,write=async()=>{}){
 let time=t+500; const hooks={}; const socket={readyState:1,addEventListener:(e,f)=>hooks[e]=f,close(){},send(){}};
 const s=createPaperUsdmStream({now:()=>time,makeSocket:()=>socket,read,write});
 s.updateSymbols([sym]);
 return {s,time(x){time=x;},messages(x){hooks.message({data:JSON.stringify(x)})},hooks};
}
test('native close has measured trade count and taker; open candle never supplies observed flow',()=>{
 assert.equal(decode(JSON.stringify(packet(t,true)),t+500),null);
 assert.equal(decode(JSON.stringify(packet(t,false,{Q:'301'})),t+500),null);
 const wrong=packet(t,false);wrong.stream='btcusdt@kline_5m';
 assert.equal(decode(JSON.stringify(wrong),t+500),null);
 const {s,messages}=fixture();
 messages(packet(t,false,{Q:0}));
 const row=s.window(sym,tf,40).at(-1);
 assert.equal(row.marketSource,'BINANCE_USDM');
 assert.equal(row.observedBuyQuote,null);
 assert.equal(row.observedTrades,null);
});
test('fresh windows require continuity, never splice through the gap, omit expired marks',async()=>{
 const load=Object.fromEntries(Array.from({length:42},(_,i)=>[i,pack(t-(i+1)*step)]));
 const a=fixture(async()=>({[tf]:load}));
 await new Promise(resolve=>setImmediate(resolve));
 a.messages(packet(t,false));
 const all=a.s.window(sym,tf,45);
 assert.equal(all.length,43);
 assert.equal(all.at(-2).observedBuyQuote,150);
 assert.equal(all.at(-2).observedTrades,43);
 assert.equal(a.s.status().readyWindows,1);
 a.time(t+40000);
 assert.deepEqual(a.s.window(sym,tf,45),[]);
 delete load[10];
 const b=fixture(async()=>({[tf]:load}));
 await new Promise(resolve=>setImmediate(resolve));
 b.messages(packet(t,false));
 assert.equal(b.s.window(sym,tf,45).length,11);
 assert.equal(b.s.status().readyWindows,0);
});
test('only final candles persist, duplicate final ignored, persisted row survives new turn',async()=>{
 let emitted;
 const a=fixture(async()=>null, async(path,updates)=>{assert.equal(path,'paper_usdm_stream_v1');emitted=updates;});
 a.messages(packet(t,false));
 await a.s.flush(true);assert.equal(emitted,undefined);
 a.time(t+step+20);
 a.messages(packet(t,true,{Q:'0'}));
 a.messages(packet(t,true,{Q:'20'}));
 a.messages(packet(t+step,false));
 await a.s.flush(true);
 const last=Object.values(emitted)[0];
 assert.equal(last[10],0);
 assert.equal(a.s.window(sym,tf,40).at(-2).observedBuyQuote,0);
 const b=fixture(async()=>({[tf]:{last}}));b.time(t+step+20);
 await new Promise(resolve=>setImmediate(resolve));
 b.messages(packet(t+step,false));
 assert.equal(b.s.window(sym,tf,40).at(-2).observedBuyQuote,0);
});
test('temporarily leaving the native Top35 keeps a warm subscription, not entry eligibility',()=>{
 let time=t+500; const hooks={};const sent=[];
 const socket={readyState:1,addEventListener:(e,f)=>hooks[e]=f,close(){},send(msg){sent.push(JSON.parse(msg));}};
 const s=createPaperUsdmStream({now:()=>time,makeSocket:()=>socket});
 s.updateSymbols([sym,'VVVUSDT']);
 s.updateSymbols([sym]);
 assert.equal(s.status().nativeSymbols,1);
 assert.equal(s.status().retainedSymbols,1);
 assert.equal(sent.length,0);
 hooks.message({data:JSON.stringify(packet(t,false,{s:'VVVUSDT'}))});
 assert.equal(s.window('VVVUSDT',tf,45).length,1);
 time+=4*60*60*1000+10;
 s.updateSymbols([sym]);
 assert.equal(s.status().retainedSymbols,0);
 assert.ok(sent.some(m=>m.method==='UNSUBSCRIBE'&&m.params.includes('vvvusdt@kline_5m')));
});
test('live original Paper reports actual WebSocket warmup without invoking REST',async()=>{
 const {readOriginalPaperStream}=require('../cloud-worker/telegram-top3-notifier.js');
 const load=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*step)]));
 const a=fixture(async()=>({[tf]:load}));
 assert.equal(readOriginalPaperStream(a.s,sym,tf,t+500).audit.failure,'USD_M_MARK_NOT_CURRENT');
 await new Promise(resolve=>setImmediate(resolve));
 a.messages(packet(t,false));
 const good=readOriginalPaperStream(a.s,sym,tf,t+500);
 assert.equal(good.audit.failure,null);
 assert.equal(good.audit.closedCandles,44);
 delete load[41];
 const b=fixture(async()=>({[tf]:load}));
 await new Promise(resolve=>setImmediate(resolve)); b.messages(packet(t,false));
 const wait=readOriginalPaperStream(b.s,sym,tf,t+500);
 assert.equal(wait.audit.failure,'USD_M_WARMUP_INCOMPLETE');
 assert.equal(wait.audit.closedCandles,41);
 assert.equal(wait.audit.mode,'WEBSOCKET_ONLY');
});

const immediate=()=>new Promise(resolve=>setImmediate(resolve));
function restRow(open,{buy='150',high='1.2'}={}){
 return [open,'1',high,'.9','1.1','250',open+step-1,'300',43,'125',buy,'0'];
}
function fullRest(before){return Array.from({length:44},(_,i)=>restRow(before-(44-i)*step));}

test('prewarms the complete eAssets universe, skips reusable history and still requires a fresh WS mark', async()=>{
 let at=t+500; const calls=[],hooks={}, writes=[];
 const load=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*step)]));
 const opts={now:()=>at,makeSocket:()=>({readyState:1,addEventListener:(name,f)=>hooks[name]=f,send(){},close(){}}),
   read:async key=>key.endsWith('/'+sym)?{[tf]:load}:null,
   write:async (key,rows)=>writes.push([key,rows]),
   historyFetch:async(s,period,end,limit)=>{
    calls.push([s,period,end,limit]); return {ok:true,json:async()=>[...fullRest(end+1),restRow(end+1)]};
   }};
 const roster=[sym,...Array.from({length:33},(_,i)=>'S'+i+'USDT')];
 const stream=createPaperUsdmStream(opts); stream.updateSymbols(roster);
 await stream.prewarm(); assert.equal(calls.length,0,'wait for Firebase cache check');
 await immediate(); await stream.prewarm();
 assert.deepEqual(calls.map(call=>call[0]),roster.slice(1));
 assert.ok(calls.every(call=>call.slice(1).join(',')===[tf,t-1,64].join(',')));
 assert.equal(stream.status().history5m.ready,34);
 const target=roster[1];
 assert.deepEqual(stream.window(target,tf,45),[],'REST cannot create current price');
 hooks.message({data:JSON.stringify(packet(t,false,{s:target}))});
 const {readOriginalPaperStream}=require('../cloud-worker/telegram-top3-notifier.js');
 const ready=readOriginalPaperStream(stream,target,tf,at);
 assert.equal(ready.audit.failure,null);
 assert.equal(ready.audit.source,'RECOVERED_USD_M_CLOSED_WINDOW');
 assert.equal(ready.audit.historicalRest,44);
 assert.equal(ready.rows.at(-1).marketTransport,'BINANCE_USDM_PUBLIC_WS');
 assert.equal(ready.rows.at(-2).observedTrades,43);
 assert.equal(ready.rows.at(-2).observedBuyQuote,150);
 await stream.flush(true);
 assert.ok(Object.values(writes[0][1]).every(p=>p[0]<t),'never persist the REST current candle');
 const saved=Object.fromEntries(Object.entries(writes[0][1]).filter(([k])=>k.startsWith(target+'/')).map(([k,p])=>[k.split('/').at(-1),p]));
 const migrated=createPaperUsdmStream({...opts, read:async()=>({[tf]:saved})});
 migrated.updateSymbols([target]); await immediate(); await migrated.prewarm();
 assert.equal(calls.length,33,'no repeat REST when transitioning to a new turn');
 hooks.message({data:JSON.stringify(packet(t,false,{s:target}))});
 assert.equal(readOriginalPaperStream(migrated,target,tf,at).audit.failure,null);
});

test('REST keeps true gaps and official WS closes, and one 451 disables REST for all symbols', async()=>{
 let at=t+500, calls=0, denied=false; const hooks={};
 const s=createPaperUsdmStream({now:()=>at,makeSocket:()=>({readyState:1,addEventListener:(e,f)=>hooks[e]=f,send(){},close(){}}),
   historyFetch:async()=>{
    calls++; if(denied)return {ok:false,status:451};
    return {ok:true,json:async()=>fullRest(t).filter(r=>r[0]!==t-8*step)};
   }});
 s.updateSymbols([sym]); await immediate();
 hooks.message({data:JSON.stringify(packet(t-step,true,{Q:'0'}))});
 await s.prewarm();
 hooks.message({data:JSON.stringify(packet(t,false))});
 assert.equal(s.window(sym,tf,45).length,8);
 assert.equal(s.window(sym,tf,45).at(-2).observedBuyQuote,0);
 assert.equal(s.status().history5m.ready,0);
 denied=true; s.updateSymbols([sym,'APRUSDT','RIVERUSDT']); await immediate(); await s.prewarm();
 assert.equal(calls,2);
 assert.equal(s.status().history5m.rest,'HTTP_451');
 at+=3600000; await s.prewarm(); assert.equal(calls,2);
});

test('malformed and duplicate REST candles cannot seed the live window',async()=>{
 for(const broken of [rows=>rows.push(rows[0]),rows=>rows.at(-1)[2]='0.8']){
  const hooks={}, rows=fullRest(t); broken(rows);
  const s=createPaperUsdmStream({now:()=>t+500,makeSocket:()=>({readyState:1,addEventListener:(e,f)=>hooks[e]=f}),
    historyFetch:async()=>({ok:true,json:async()=>rows})});
  s.updateSymbols([sym]); await immediate(); await s.prewarm();
  hooks.message({data:JSON.stringify(packet(t,false))});
  assert.equal(s.window(sym,tf,45).length,1);
  assert.equal(s.status().history5m.rest,'NO_VALID_HISTORY');
 }
});

test('observation reads final bars between WS marks, never borrows a future received close',async()=>{
 const a=fixture();
 a.messages(packet(t,false));
 a.time(t+step+20);
 a.messages(packet(t,true));
 assert.deepEqual(a.s.window(sym,tf,64),[],'execution still needs a mark from the current candle');
 const closed=a.s.closedWindow(sym,tf,64);
 assert.equal(closed.length,1);
 assert.equal(closed[0].marketOpenTimeMs,t);
 assert.deepEqual(a.s.closedWindow(sym,tf,64,t+step+19),[]);
});

test('repairs the missing 5m bar from exactly five final native one-minute bars',async()=>{
 const liveT=t+500, hist=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*step)]));
 const gap=t-6*step;
 delete hist[5];
 function minute(start,i){
   const close=start+59999;
   const p=packet(start,true);
   p.stream=sym.toLowerCase()+'@kline_1m';
   Object.assign(p.data.k,{i:'1m',T:close,o:String(1+i/100),h:String(1.2+i/100),l:'.9',
     c:String(1.1+i/100),n:i+1,q:'300',Q:'200'});
   p.data.E=close+2;
   return decode(JSON.stringify(p),close+3).packed;
 }
 const m=Array.from({length:5},(_,i)=>minute(gap+i*60000,i));
 for(const parts of [m.filter((_,i)=>i!==2),m]){
   const a=fixture(async()=>({[tf]:hist,'1m':parts}));
   await immediate();
   const {readOriginalPaperStream}=require('../cloud-worker/telegram-top3-notifier');
   assert.equal(readOriginalPaperStream(a.s,sym,tf,liveT).audit.failure,'USD_M_MARK_NOT_CURRENT');
   a.messages(packet(t,false));
   const r=readOriginalPaperStream(a.s,sym,tf,liveT);
   if(parts.length<5){assert.equal(r.audit.failure,'USD_M_CONTIGUOUS_CLOSES_MISSING');continue;}
   assert.equal(r.audit.failure,null);
   assert.equal(r.audit.closedCandles,44);
   assert.equal(r.audit.reconstructed,1);
   assert.equal(r.audit.source,'RECOVERED_USD_M_CLOSED_WINDOW');
   const fixed=r.rows.find(b=>b.marketOpenTimeMs===gap);
   assert.deepEqual([fixed.open,fixed.high,fixed.low,fixed.close,fixed.volume,fixed.observedBuyQuote,fixed.observedTrades],[1,1.24,.9,1.1400000000000001,1500,1000,15]);
   assert.equal(fixed.marketObservedAtMs,m.at(-1)[3]);
 }
});

test('isolated 451 leaves recorder recovery available; only received history enters the tape',async()=>{
 let at=t+500;
 const hooks={},writes=[];
 const initial=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*step)]));
 const missing=initial[5]; delete initial[5];
 const stream=createPaperUsdmStream({now:()=>at,
   makeSocket:()=>({readyState:1,addEventListener:(n,f)=>hooks[n]=f,close(){},send(){}}),
   read:async()=>({[tf]:initial}),write:async(...args)=>writes.push(args),
   historyFetch:async()=>({ok:false,status:451}),
   backupRead:async(s,p)=>{assert.equal(s,sym);assert.equal(p,tf);return [
     {missing,future:pack(t),markedRest:[...pack(t-7*step),'BINANCE_USDM_PUBLIC_REST']},
     {copy:missing}
   ];}
 });
 stream.updateSymbols([sym]); await immediate();
 await stream.prewarm(); assert.equal(stream.status().history5m.rest,'HTTP_451');
 await stream.recoverBackup();
 assert.equal(stream.status().history5m.backupRestored,1);
 assert.equal(stream.status().history5m.ready,1);
 assert.deepEqual(stream.window(sym,tf,45),[]);
 hooks.message({data:JSON.stringify(packet(t,false))});
 const {readOriginalPaperStream}=require('../cloud-worker/telegram-top3-notifier');
 const r=readOriginalPaperStream(stream,sym,tf,at);
 assert.equal(r.audit.failure,null);
 assert.equal(r.audit.historicalRecorder,1);
 assert.equal(r.rows.find(b=>b.marketOpenTimeMs===missing[0]).marketObservedAtMs,at);
 assert.equal(stream.closedWindow(sym,tf,44,at-1).length,5);
 await stream.flush(true);assert.equal(writes[0][0],'paper_usdm_stream_v1');
 assert.ok(Object.values(writes[0][1]).every(p=>p[0]<t));
});

test('backup recorder tracks only the fresh native roster, ordered and bounded',()=>{
 const {roster}=require('../cloud-worker/paper-usdm-recorder');
 assert.equal(roster({ts:t-120000,coins:{}},t),null);
 assert.deepEqual(roster({ts:t,coins:{BXYUSDT:{__panelRank:20},CRYPTOUSDT:{__panelRank:36},AXYUSDT:{__panelRank:1},BTCUSD:{__panelRank:2}}},t),
 ['AXYUSDT','BXYUSDT']);
});

test('a moving roster during the WS handshake neither disconnects the tape nor subscribes removed pins',async()=>{
 let at=t+500, connections=0, closed=0;const sent=[], hooks={};
 const ws={readyState:0,send(msg){sent.push(JSON.parse(msg));},close(){closed++;},
   addEventListener(n,f){hooks[n]=f;}};
 const s=createPaperUsdmStream({now:()=>at,makeSocket:url=>{
   connections++;
   assert.match(url,/mmtusdt@kline_5m/);
   assert.match(url,/riverusdt@kline_5m/);
   return ws;
 }});
 s.updateSymbols([sym],['RIVERUSDT']);
 s.updateSymbols([sym],['KATUSDT']);
 s.updateSymbols([sym],['TRUSTUSDT']);
 assert.equal(connections,1);
 assert.equal(closed,0);
 assert.deepEqual(sent,[]);
 ws.readyState=1;hooks.open();
 assert.equal(s.status().state,'OPEN');
 assert.deepEqual(sent.map(x=>[x.method,x.params.filter(p=>p.endsWith('_5m'))]),[
   ['UNSUBSCRIBE',['riverusdt@kline_5m']],['SUBSCRIBE',['trustusdt@kline_5m']]
 ]);
 const mark=packet(t,false,{s:'TRUSTUSDT'});
 hooks.message({data:JSON.stringify(mark)});
 assert.equal(s.window('TRUSTUSDT',tf,45).length,1);
 hooks.message({data:JSON.stringify(packet(t,false,{s:'RIVERUSDT'}))});
 assert.deepEqual(s.window('RIVERUSDT',tf,45),[]);
 s.updateSymbols([sym],['TRUSTUSDT']);
 assert.equal(sent.length,2);
 s.close();
});

test('Paper 15m recovers a missing close only from three aligned final 5m bars, with a fresh native mark',async()=>{
 const f=step*3, current=Math.floor(t/f)*f, now=current+500, gap=current-f*3;
 const p15=(open,closed)=>{
   const p=packet(open,closed);
   p.stream=sym.toLowerCase()+'@kline_15m';p.data.k.i='15m';p.data.k.T=open+f-1;
   if(closed)p.data.E=open+f;
   return p;
 };
 const record15=open=>decode(JSON.stringify(p15(open,true)),open+f+20).packed;
 const older=Object.fromEntries(Array.from({length:44},(_,i)=>[i,record15(current-(i+1)*f)]));
 const original=older[2];delete older[2];
 const five=[0,1,2].map(i=>pack(gap+i*step));
 const {readOriginalPaperStream}=require('../cloud-worker/telegram-top3-notifier');
 for(const parts of [five.slice(0,2),five]){
   const a=fixture(async()=>({'15m':older,'5m':parts}));a.time(now);
   await immediate();
   assert.equal(readOriginalPaperStream(a.s,sym,'15m',now).audit.failure,'USD_M_MARK_NOT_CURRENT');
   a.messages(p15(current,false));
   const r=readOriginalPaperStream(a.s,sym,'15m',now);
   if(parts.length<3){
     assert.equal(r.audit.failure,'USD_M_CONTIGUOUS_CLOSES_MISSING');
     continue;
   }
   assert.equal(r.audit.failure,null);
   assert.equal(r.audit.closedCandles,44);
   assert.equal(r.audit.reconstructed,1);
   assert.equal(r.audit.source,'RECOVERED_USD_M_CLOSED_WINDOW');
   const fixed=r.rows.find(b=>b.marketOpenTimeMs===gap);
   assert.deepEqual([fixed.marketTransport,fixed.observedTrades,fixed.observedBuyQuote,fixed.volume],
     ['BINANCE_USDM_FINAL_5M_AGGREGATE',129,450,900]);
   assert.equal(fixed.marketObservedAtMs,five[2][3]);
   assert.equal(a.s.availableClosedBars(sym,'15m',48,now).some(b=>b.marketOpenTimeMs===gap),false);
 }
 const native=fixture(async()=>({'15m':{...older,2:original},'5m':five}));native.time(now);
 await immediate();native.messages(p15(current,false));
 assert.equal(readOriginalPaperStream(native.s,sym,'15m',now).audit.reconstructed,0);
});

test('Paper reads the fresh exact quote after macro I/O crosses the entry candle boundary',async()=>{
 const {readOriginalPaperStream,readOriginalPaperInputs}=require('../cloud-worker/telegram-top3-notifier');
 const history=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*step)]));
 for(const nextMark of [true,false]){
   const a=fixture(async()=>({[tf]:history}));await immediate();
   let now=t+step-500;
   a.time(now);
   const pre=packet(t,false);pre.data.E=now-5;a.messages(pre);
   const previous=readOriginalPaperStream(a.s,sym,tf,now);
   assert.equal(previous.audit.failure,null);
   const macro=['1h','4h','BTC'];
   const r=await readOriginalPaperInputs(sym,tf,{stream:a.s,now:()=>now,
     readFallback:()=>assert.fail('no REST fallback for a missing live quote'),
     loadMacro:async()=>{
       await immediate();
       now=t+step+500;a.time(now);
       a.messages(packet(t,true));
       if(nextMark)a.messages(packet(t+step,false));
       assert.equal(previous.rows.at(-1).marketOpenTimeMs,t);
       return macro;
     }});
   assert.equal(r.macro,macro);
   if(nextMark){
     assert.equal(r.paper.audit.failure,null);
     assert.equal(r.paper.rows.at(-1).marketOpenTimeMs,t+step);
     assert.ok(r.paper.audit.closedCandles>=44);
     assert.equal(r.paper.rows.at(-2).marketOpenTimeMs,t);
   }else{
     assert.equal(r.paper.audit.failure,'USD_M_MARK_NOT_CURRENT');
     assert.deepEqual(r.paper.rows,[]);
   }
 }
 const a=fixture();await immediate();
 const empty=await readOriginalPaperInputs(sym,tf,{stream:a.s,now:()=>t+500,loadMacro:()=>assert.fail('do not fetch macro without tape')});
 assert.equal(empty.paper.audit.failure,'USD_M_MARK_NOT_CURRENT');
 assert.equal(empty.macro,null);
});

test('backup serves the selected native candidates first and reprioritizes the next bounded batch',async()=>{
 const native=['AAAUSDT','BBBUSDT','CCCUSDT','DDDUSDT','EEEUSDT','FFFUSDT','GGGUSDT','HHHUSDT','IIIUSDT','JJJUSDT','KATUSDT','TRUSTUSDT'];
 const calls=[];let release;
 const waiting=new Promise(resolve=>{release=resolve;});
 let inFlight=0,maxInFlight=0;
 const readySymbol='CCCUSDT';
 const ready=Object.fromEntries(Array.from({length:44},(_,i)=>[i,pack(t-(i+1)*step)]));
 const s=createPaperUsdmStream({now:()=>t+500,
   makeSocket:()=>({readyState:1,addEventListener(){},close(){},send(){}}),
   read:async path=>path.endsWith('/'+readySymbol)?{[tf]:ready}:null,
   backupRead:async (symbol,frame)=>{
     assert.equal(frame,tf);
     calls.push(symbol); maxInFlight=Math.max(maxInFlight,++inFlight);
     if(calls.length<=5)await waiting;
     inFlight--; return [{last:pack(t-step)}];
   }});
 s.updateSymbols(native,['PINNEDUSDT']);await immediate();
 const run=s.recoverBackup(['TRUSTUSDT','PINNEDUSDT','TRUSTUSDT',readySymbol]);
 assert.deepEqual(calls,['TRUSTUSDT','AAAUSDT','BBBUSDT','DDDUSDT','EEEUSDT']);
 await s.recoverBackup(['KATUSDT']);
 release();await run;
 assert.equal(calls[5],'KATUSDT');
 assert.equal(maxInFlight,5);
 assert.deepEqual(new Set(calls),new Set(native.filter(x=>x!==readySymbol)));
 assert.equal(s.status().history5m.backupPriorityRestored,2);
 assert.equal(s.status().history5m.backupRestored,native.length-1);
 await s.recoverBackup(['TRUSTUSDT']);
 assert.equal(calls.length,native.length-1,'do not bypass the original retry interval');
});

test('an unexpired 0x0 watch keeps its exact 1m feed across a new turn without joining the native roster',async()=>{
 const {activeReentrySymbols,inspectWatch}=require('../cloud-worker/paper-reentry-watch');
 const at=t+4*60000+500;
 const watched='TRUSTUSDT';
 const makeWatch=(symbol,closedMs)=>({watch:{version:1,symbol,side:'LONG',id:'PAPER_'+symbol,closedMs,floor:90,level:100}});
 const state=Object.fromEntries(Array.from({length:70},(_,i)=>['EX'+i+'USDT',makeWatch('EX'+i+'USDT',at-1800000)]));
 state[watched]=makeWatch(watched,t+60000);
 state.LATEUSDT=makeWatch('LATEUSDT',at+1);
 state.WRONGUSDT=makeWatch('OTHERUSDT',t);
 const pins=activeReentrySymbols(state,at);
 assert.deepEqual(pins,[watched]);
 assert.equal(activeReentrySymbols(state,t+60000+1800000).includes(watched),false);
 const msg=(o,closed,v)=>{
   const T=o+59999,E=closed?T+2:o+10;
   const [open,high,low,close]=v;
   return {stream:'trustusdt@kline_1m',data:{e:'kline',s:watched,E,
     k:{s:watched,i:'1m',t:o,T,x:closed,o:open,h:high,l:low,c:close,q:30,Q:15,n:10,v:20}}};
 };
 const stops=[[100,102,98,101],[101,105,100,104],[104,106,103,105]];
 const tape=stops.map((v,i)=>{
   const o=t+(i+1)*60000;
   return decode(JSON.stringify(msg(o,true,v)),o+60000+20).packed;
 });
 let receive, subscribed;
 const stream=createPaperUsdmStream({now:()=>at,read:async path=>path.endsWith('/'+watched)?{'1m':tape}:null,
   makeSocket:url=>{subscribed=url;return {readyState:1,addEventListener(k,fn){if(k==='message')receive=fn;},send(){},close(){}};}});
 const withoutPins=createPaperUsdmStream({now:()=>at,
   makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}})});
 withoutPins.updateSymbols([sym]);
 assert.equal(inspectWatch(state[watched].watch,watched,withoutPins.window(watched,'1m',65,at),at).status,'WAIT_USDM_1M');
 stream.updateSymbols([sym],pins);await immediate();
 assert.match(subscribed,/trustusdt@kline_1m/);
 assert.equal(stream.status().nativeSymbols,1);
 const live=msg(t+4*60000,false,[105,106,104,105]);
 receive({data:JSON.stringify(live)});
 assert.equal(inspectWatch(state[watched].watch,watched,stream.window(watched,'1m',65,at),at).status,'READY');
});

test('ledger recovers a missing 0x0 watch after history was saved, only from the original recent close',()=>{
 const {recoverClosedWatches,activeReentrySymbols}=require('../cloud-worker/paper-reentry-watch');
 const end=t+900000, closedAt=end-60000;
 const id='PAPER_ORIGINAL', sym='TRUSTUSDT';
 const snap={id,symbol:sym,source:'PAPER_CLOUD',side:'LONG',surfPresetVersion:2,legacyPaperReceipt:{},
   beLocked:true,entry:100,initialStop:95,stop:101};
 const row={id,symbol:sym,source:'PAPER_CLOUD',side:'LONG',status:'CLOSED',closedAt,
   closeRecord:{reason:'STOP 0x0 / ESCADA',exit:100.5,snapshot:snap,history:{id}}};
 const rows={[id]:row};
 const watches=recoverClosedWatches(rows,{},end);
 assert.deepEqual(activeReentrySymbols(watches,end),[sym]);
 assert.deepEqual(watches[sym].watch,{version:1,id,symbol:sym,side:'LONG',closedMs:closedAt,floor:95,level:101});
 assert.deepEqual(recoverClosedWatches(rows,watches,end),{});
 assert.deepEqual(recoverClosedWatches(rows,{},closedAt+1800000),{});
 for(const extra of [
   {id:'PAPER_LATER',symbol:sym,status:'OPEN',source:'PAPER_RADAR'},
   {id:'PAPER_NEW_STOP',symbol:sym,status:'CLOSED',closedAt:closedAt+1},
 ])assert.deepEqual(recoverClosedWatches({...rows,[extra.id]:extra},{},end),{});
 for(const altered of [
   {...row,legacy:true},
   {...row,closeRecord:{...row.closeRecord,exit:null}},
   {...row,closeRecord:{...row.closeRecord,snapshot:{...snap,paperReentryFrom:'PAPER_PREVIOUS'}}},
 ])assert.deepEqual(recoverClosedWatches({[id]:altered},{},end),{});
});

test('preloads every requested timeframe for the native roster and reuses exact macro depth before a signal',async()=>{
 const {readWarmPaperContext}=require('../cloud-worker/telegram-top3-notifier');
 const now=t+500, calls=[], frames=['5m','15m','1m','1h','4h'], hooks={};
 const ms={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
 const stream=createPaperUsdmStream({recordedTfs:frames,warmTfs:frames,now:()=>now,
   makeSocket:()=>({readyState:1,addEventListener:(e,f)=>hooks[e]=f,close(){},send(){}}),
   historyFetch:async (symbol,tf,end,limit)=>{
     calls.push([symbol,tf,limit]);
     const before=end+1;
     const rows=Array.from({length:limit},(_,i)=>{
       const open=before-(limit-i)*ms[tf];
       return [open,'1','1.2','.9','1.1','250',open+ms[tf]-1,'300',43,'125','150','0'];
     });
     return {ok:true,json:async()=>rows};
   }});
 stream.updateSymbols(['BTCUSDT','MMTUSDT'],['PINNEDUSDT']); await immediate();await stream.prewarm();
 assert.equal(calls.length,10);
 assert.ok(calls.every(([sym])=>sym!=='PINNEDUSDT'));
 assert.deepEqual(calls.filter(([sym])=>sym==='MMTUSDT').map(x=>x[1]),frames);
 assert.equal(stream.status().historyByTf['1h'].ready,2);
 assert.equal(stream.status().historyByTf['4h'].ready,2);
 assert.equal(stream.status().historyByTf['15m'].btcRequiredClosed,239);
 const send=(symbol,tf)=>{
   const open=Math.floor(now/ms[tf])*ms[tf];
   const p=packet(open,false,{s:symbol});
   p.stream=symbol.toLowerCase()+'@kline_'+tf;
   Object.assign(p.data.k,{i:tf,T:open+ms[tf]-1});
   p.data.E=now-1;
   hooks.message({data:JSON.stringify(p)});
 };
 let fallback=0;
 const read=async()=>{fallback++;return ['fallback'];};
 assert.deepEqual(await readWarmPaperContext('MMTUSDT','1h',96,null,{},stream,read,()=>now),['fallback']);
 for(const [symbol,tf,limit] of [['MMTUSDT','1h',96],['MMTUSDT','4h',72],['BTCUSDT','5m',240]]){
   send(symbol,tf);
   const out=await readWarmPaperContext(symbol,tf,limit,null,{},stream,read,()=>now);
   assert.equal(out.length,limit);
   assert.equal(out[0].marketTransport,'BINANCE_USDM_PUBLIC_REST');
   assert.equal(out.at(-1).marketTransport,'BINANCE_USDM_PUBLIC_WS');
 }
 assert.equal(fallback,1);
 const total=calls.length; await stream.prewarm();assert.equal(calls.length,total);
});

test('reentry watches outside the native roster can recover official closed 1m bars without changing entry universe',async()=>{
 const calls=[],at=t+500;
 const stream=createPaperUsdmStream({recordedTfs:['5m','1m'],warmTfs:['5m','1m'],now:()=>at,
   makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}}),
   historyFetch:async (symbol,tf,end,limit)=>{
    calls.push([symbol,tf]);
    const step=tf==='1m'?60000:300000;
    const data=Array.from({length:limit},(_,i)=>{
      const o=end+1-(limit-i)*step;
      return [o,'1','1.2','.9','1.1','250',o+step-1,'300',43,'125','150','0'];
    });
    return {ok:true,json:async()=>data};
   }});
 stream.updateSymbols([sym],['WATCHUSDT','SURFUSDT'],['WATCHUSDT','UNPINNEDUSDT']);
 await immediate();await stream.prewarm();
 assert.deepEqual(calls,[[sym,'5m'],[sym,'1m'],['WATCHUSDT','1m']]);
 assert.equal(stream.status().nativeSymbols,1);
 assert.equal(stream.status().historyByTf['1m'].target,1);
 assert.equal(stream.status().reentryWarmSymbols,1);
 assert.equal(stream.closedWindow('WATCHUSDT','1m',3,at).at(-1).marketTransport,'BINANCE_USDM_PUBLIC_REST');
 assert.equal(stream.window('WATCHUSDT','1m',3,at).length,0); // execution still waits for live WS
 stream.updateSymbols([sym],['WATCHUSDT'],[]);
 assert.equal(stream.status().reentryWarmSymbols,0);
});
test('prioritizes 1m/5m/15m of original shortlist without starving macro or expanding native universe',async()=>{
 const at=t+500,calls=[],frames=['1m','5m','15m','1h','4h'];
 const roster=Array.from({length:35},(_,i)=>'M'+i+'USDT');
 const s=createPaperUsdmStream({recordedTfs:frames,warmTfs:frames,now:()=>at,
   makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}}),
   historyFetch:async(symbol,tf)=>{calls.push([symbol,tf]);return {ok:true,json:async()=>[]};}});
 s.updateSymbols(roster,['PINUSDT'],['PINUSDT']);await immediate();
 await s.prewarm([roster[34],roster[33],roster[32],roster[31],roster[30],'OUTSIDEUSDT']);
 assert.deepEqual(calls.slice(0,4),[['PINUSDT','1m'],[roster[34],'1m'],[roster[34],'5m'],[roster[34],'15m']]);
 assert.equal(calls.length,35);assert.equal(s.status().historyPriority.maxPriorityRequests,15);
 assert.ok(!calls.some(([symbol])=>symbol==='OUTSIDEUSDT'));assert.equal(s.status().nativeSymbols,35);
 const before=calls.length;await s.prewarm([roster[34],roster[33],roster[32],roster[31],roster[30]]);
 assert.ok(calls.length>before);assert.ok(calls.slice(before).some(([s,tf])=>tf==='5m'||tf==='15m'));
 assert.ok(new Set(calls.map(x=>x.join('|'))).size===calls.length,'no duplicate history requests inside retry TTL');
});

test('shutdown waits for active ACK and persists a new close received while active',async()=>{
 let release;const writes=[];
 const a=fixture(async()=>null,async(path,updates)=>{
  writes.push(updates);
  if(writes.length===1)await new Promise(resolve=>{release=resolve;});
 });
 a.time(t+step+20);a.messages(packet(t,true));
 const first=a.s.flush();
 a.time(t+2*step+20);a.messages(packet(t+step,true));
 a.s.close();
 let done=false;
 const handoff=a.s.flush(true).then(result=>{done=true;return result;});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(done,false);assert.equal(writes.length,1);
 release();await first;const result=await handoff;
 assert.equal(writes.length,2);assert.equal(result.pending,0);
 assert.equal(a.s.status().persistence.pending,0);
 assert.equal(Object.values(writes[1])[0][0],t+step);
});
test('shutdown leaves rejected closes pending and reports safe failure class',async()=>{
 const logs=[];let a;let attempt=0;
 a=fixture(async()=>null,async()=>{attempt++;throw Error('Firebase unavailable HTTP 503 private value');});
 a.time(t+step+20);a.messages(packet(t,true));
 const result=await a.s.flush(true);
 assert.equal(attempt,1);assert.equal(result.pending,1);assert.equal(result.lastError,'HTTP_503');
 assert.equal(a.s.status().persistence.failures,1);assert.equal(a.s.status().persistence.dropped,0);
});

test('bounded shutdown patches drain more than one batch, without dropping valid ring slots',async()=>{
 let at=t+500;const hooks={},writes=[];
 const stream=createPaperUsdmStream({recordedTfs:['1m'],now:()=>at,read:async()=>null,
  write:async(path,updates)=>writes.push(updates),makeSocket:()=>({readyState:1,addEventListener(e,f){hooks[e]=f;},send(){},close(){}})});
 stream.updateSymbols([sym]);await immediate();
 for(let i=0;i<300;i++){
  const start=t+i*60000,T=start+59999;at=T+100;
  hooks.message({data:JSON.stringify({stream:sym.toLowerCase()+'@kline_1m',data:{e:'kline',s:sym,E:T+2,k:{s:sym,i:'1m',t:start,T,x:true,o:'1',h:'1.2',l:'.9',c:'1.1',q:'300',Q:'150',n:43,v:'250'}}})});
 }
 stream.close();const report=await stream.flush(true);
 assert.deepEqual(writes.map(x=>Object.keys(x).length),[128,128,44]);
 assert.equal(report.pending,0);assert.equal(report.dropped,0);
 assert.equal(new Set(writes.flatMap(x=>Object.keys(x))).size,300);
});
test('frame repair reserves four minute slots and two macro slots without exceeding existing budget',async()=>{
 const calls=[],at=t+500;
 const stream=createPaperUsdmStream({recordedTfs:['1m','5m','15m','1h','4h','1d'],warmTfs:['1m','5m','15m','1h','4h','1d'],
  backupFrames:['1m','5m','15m','1h','4h','1d'],now:()=>at,read:async()=>null,
  backupRead:async(sym,tf)=>{calls.push([sym,tf]);return [];},
  makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}})});
 stream.updateSymbols(['AUSDT','BUSDT','CUSDT','DUSDT','EUSDT'],['PINUSDT']);await immediate();
 await stream.recoverFrameBackup(['BUSDT']);
 assert.equal(calls.length,6);
 assert.deepEqual(calls.slice(0,4),[['PINUSDT','1m'],['BUSDT','1m'],['AUSDT','1m'],['CUSDT','1m']]);
 assert.ok(calls.slice(4).every(x=>x[1]!=='1m'));
});

test('writer adapts to repeated root TIMEOUT, uses same scoped ring and ACKs every slot',async()=>{
 let at=t+500,failures=0;const hooks={},written=new Map(),calls=[];
 const s=createPaperUsdmStream({recordedTfs:['1m'],now:()=>at,read:async()=>null,
  write:async(path,updates)=>{
   calls.push([path,Object.keys(updates).length]);
   if(path==='paper_usdm_stream_v1'&&Object.keys(updates).length>32){failures++;throw Error('Firebase (TIMEOUT)');}
   for(const [k,v] of Object.entries(updates))written.set(path+'/'+k,v);
  },makeSocket:()=>({readyState:1,addEventListener(e,f){hooks[e]=f;},send(){},close(){}})});
 s.updateSymbols([sym]);await immediate();
 for(let i=0;i<100;i++){
  const start=t+i*60000,T=start+59999;at=T+100;
  hooks.message({data:JSON.stringify({stream:sym.toLowerCase()+'@kline_1m',data:{e:'kline',s:sym,E:T+2,k:{s:sym,i:'1m',t:start,T,x:true,o:'1',h:'1.2',l:'.9',c:'1.1',q:'300',Q:'150',n:43,v:'250'}}})});
 }
 await s.flush();assert.equal(s.status().persistence.pending,100);assert.equal(s.status().persistence.adaptiveBatchLimit,64);
 await s.flush();assert.equal(calls.length,1);
 at+=10000;await s.flush();assert.equal(s.status().persistence.pending,100);assert.equal(s.status().persistence.adaptiveBatchLimit,32);
 at+=10000;await s.flush();assert.equal(calls[2][0],'paper_usdm_stream_v1/'+sym+'/1m');
 s.close();const result=await s.flush(true);
 assert.equal(result.pending,0);assert.equal(result.dropped,0);assert.equal(failures,2);
 assert.equal(written.size,100);assert.equal(s.status().persistence.acknowledgedSlots,100);
 assert.ok([...written.keys()].every(k=>k.startsWith('paper_usdm_stream_v1/'+sym+'/1m/')));

});

test('hydration concurrency is global across roster changes; open positions and reentry watches run before background',async()=>{
 const reads=[],releases=[],at=t+500;let active=0,max=0;
 const s=createPaperUsdmStream({now:()=>at,read:path=>new Promise(resolve=>{
   reads.push(path.split('/').at(-1));active++;max=Math.max(max,active);
   releases.push(()=>{active--;resolve(null);});
 }),makeSocket:()=>({readyState:1,addEventListener(){},send(){},close(){}})});
 s.updateSymbols(['AUSDT','BUSDT','CUSDT','DUSDT','EUSDT','FUSDT'],['PUSDT','WUSDT'],['WUSDT']);
 assert.deepEqual(reads,['PUSDT','WUSDT','AUSDT','BUSDT','CUSDT']);
 s.updateSymbols(['AUSDT','BUSDT','CUSDT','DUSDT','EUSDT','FUSDT','NEWUSDT'],['PUSDT','QUSDT','WUSDT'],['WUSDT']);
 assert.equal(reads.length,5);assert.equal(s.status().history5m.hydrationInFlight,5);
 releases.shift()();await immediate();
 assert.equal(reads[5],'QUSDT');assert.equal(max,5);
 while(releases.length){releases.shift()();await immediate();}
 assert.equal(s.status().history5m.hydrationQueued,0);assert.equal(s.status().history5m.hydrationInFlight,0);
 assert.equal(new Set(reads).size,reads.length);assert.equal(s.status().nativeSymbols,7);
});

test('backup management pins survive a native roster exit without granting entry membership',()=>{
 const {managementPins}=require('../cloud-worker/paper-usdm-recorder');
 const ledger={ready:true,migrationsReady:true,publishedAt:t,summary:{openCount:1,open:[{symbol:'CAPUSDT',status:'OPEN'}]}};
 const watches={XMRUSDT:{symbol:'XMRUSDT',watchVersion:2,closedMs:t-60000},OLDUSDT:{symbol:'OLDUSDT',watchVersion:1,closedMs:t-1800000}};
 assert.deepEqual(managementPins(ledger,watches,t),{positions:['CAPUSDT'],reentries:['XMRUSDT']});
 assert.equal(managementPins(ledger,watches,t+180001),null);
 assert.equal(managementPins({...ledger,summary:{openCount:2,open:ledger.summary.open}},watches,t),null);
 assert.deepEqual(managementPins({...ledger,summary:{openCount:0}},null,t),{positions:[],reentries:[]});
 const socket={readyState:1,addEventListener(){},send(){},close(){}};
 const tape=createPaperUsdmStream({now:()=>t,makeSocket:()=>socket,recordedTfs:['1m','5m'],warmTfs:['1m','5m']});
 tape.updateSymbols([sym],['CAPUSDT','XMRUSDT'],['XMRUSDT']);
 const status=tape.status();
 assert.equal(status.nativeSymbols,1);
 assert.equal(status.trackedSymbols,3);
 assert.deepEqual(status.multiFrameBackup.microPriority.map(p=>p.symbol),['CAPUSDT','XMRUSDT']);
 assert.equal(status.observedAt,t);
 tape.close();
});

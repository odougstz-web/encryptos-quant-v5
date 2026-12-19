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

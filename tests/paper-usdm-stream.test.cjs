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

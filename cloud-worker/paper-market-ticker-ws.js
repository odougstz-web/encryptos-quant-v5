'use strict';
// Public rolling ticker stream. Only changed symbols arrive; collect a
// bounded burst off the trading path and discard raw rows after sampling.
// Docs: Binance USD-M market stream !ticker@arr (st=1 for UM).
const URL='wss://fstream.binance.com/market/stream?streams=!ticker@arr';
const MAX_ROSTER=1200,MAX_AGE=180000;
function decodeTickerFrame(message,wanted,at){
 let j;try{j=JSON.parse(message);}catch{return [];}
 if(j?.stream!=='!ticker@arr'||!Array.isArray(j.data)||j.data.length>5000)return [];
 return j.data.filter(x=>x?.e==='24hrTicker'&&wanted.has(x.s)&&(x.st===undefined||x.st===1)&&
   Number.isSafeInteger(x.E)&&x.E<=at+1000&&at-x.E<=15000&&Number.isSafeInteger(x.C)&&x.C<=x.E+1000&&at-x.C<=MAX_AGE)
  .map(x=>({symbol:x.s,openTime:x.O,closeTime:x.C,openPrice:x.o,highPrice:x.h,lowPrice:x.l,lastPrice:x.c,quoteVolume:x.q,count:x.n}));
}
function createTickerSampler({makeSocket=url=>new WebSocket(url),clock=Date.now,timeoutMs=90000}={}){
 let busy=null,cancel=null;
 function sample(symbols){
  if(busy)return busy;
  const wanted=new Set(Array.isArray(symbols)?symbols:[]);
  if(wanted.size<100||wanted.size>MAX_ROSTER||!wanted.has('BTCUSDT'))return Promise.resolve([]);
  let sock=null,done=false,timer,resolve;const seen=new Map();
  const finish=()=>{
   if(done)return;done=true;clearTimeout(timer);
   const at=clock(),rows=[...seen.values()].filter(x=>at-x.closeTime<=MAX_AGE);
   try{sock?.close();}catch{}cancel=null;busy=null;resolve(rows);
  };
  busy=new Promise(r=>{resolve=r;});const pending=busy;cancel=finish;timer=setTimeout(finish,timeoutMs);
  try{
   sock=makeSocket(URL);
   sock.addEventListener('message',ev=>{if(done)return;
    for(const x of decodeTickerFrame(ev.data,wanted,clock())){
     if( !seen.has(x.symbol)||seen.get(x.symbol).closeTime<x.closeTime)seen.set(x.symbol,x);
    }
    const at=clock(),fresh=[...seen.values()].filter(x=>at-x.closeTime<=MAX_AGE);
    // Allow full coverage to arrive quickly; high-quality partial coverage
    // only triggers at deadline rather than stopping on the first 95%.
    if(fresh.length===wanted.size&&seen.has('BTCUSDT'))finish();
   });
   sock.addEventListener('error',finish);sock.addEventListener('close',finish);
  }catch{finish();}
  return pending;
 }
 return {sample,close:()=>cancel?.()};
}
module.exports={URL,decodeTickerFrame,createTickerSampler};

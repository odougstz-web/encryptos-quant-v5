'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{describe}=require('../cloud-worker/paper-fractal'),{decideAdaptiveBe}=require('../cloud-worker/paper-adaptive-be'),E=require('../js/strategy/paper-execution');
// Offline only. Provide a locally authorized Ledger export and public exact
// historical candle/positioning JSON files; never fetch or write account data.
const [ledgerFile,marketDir,flowDir,session,until,output]=process.argv.slice(2);
const now=Date.parse(until),M=60000;
if(!ledgerFile||!marketDir||!flowDir||!session||!Number.isFinite(now))throw Error('Usage: node tools/replay-paper-adaptive-be.cjs LEDGER MARKET_DIR FLOW_DIR SESSION UNTIL_ISO [OUTPUT]');
const all=Object.values(JSON.parse(fs.readFileSync(ledgerFile))).filter(x=>x.paperSessionId===session&&x.status==='CLOSED');
const market=new Map();
const fmt=t=>new Date(t).toISOString().slice(11,16);
function load(sym){
 if(market.has(sym))return market.get(sym);
 const raw=JSON.parse(fs.readFileSync(path.join(marketDir,sym+'_1m.json'))).map(x=>({marketOpenTimeMs:x[0],marketCloseTimeMs:x[6],marketObservedAtMs:x[6]+1,open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[7]}));
 function agg(n){const map=new Map();for(const x of raw){const key=Math.floor(x.marketOpenTimeMs/(n*M))*n*M;if(!map.has(key))map.set(key,[]);map.get(key).push(x);}
 return [...map].filter(([,a])=>a.length===n).map(([t,a])=>({marketOpenTimeMs:t,marketCloseTimeMs:t+n*M-1,marketObservedAtMs:t+n*M,open:a[0].open,high:Math.max(...a.map(x=>x.high)),low:Math.min(...a.map(x=>x.low)),close:a.at(-1).close,volume:a.reduce((s,x)=>s+x.volume,0)}));}
 const q={raw,five:agg(5),quarter:agg(15),oi:JSON.parse(fs.readFileSync(path.join(flowDir,sym+'_openInterestHist.json'))),lsr:JSON.parse(fs.readFileSync(path.join(flowDir,sym+'_globalLongShortAccountRatio.json')))};
 market.set(sym,q);return q;
}
function context(q,at){
 const past=(a,n)=>a.filter(x=>x.marketCloseTimeMs<at).slice(-48);
 const prev=(a,t)=>a.findLast(x=>x.timestamp<=t-M);
 const o=prev(q.oi,at),o0=prev(q.oi,at-15*M),l=prev(q.lsr,at),l0=prev(q.lsr,at-15*M);
 const native=o&&o0&&l&&l0?{source:'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR',end:o.timestamp,oiDeltaUnits:+o.sumOpenInterest-+o0.sumOpenInterest,oiDeltaPct:(+o.sumOpenInterest/+o0.sumOpenInterest-1)*100,lsrDeltaPct:(+l.longShortRatio/+l0.longShortRatio-1)*100}:null;
 return {five:describe(past(q.five,5)),quarter:describe(past(q.quarter,15)),positioning:{native}};
}
function run(x,adaptive){
 const s=x.snapshot,q=load(x.symbol),w={...s,stop:s.initialStop,beLocked:false,vacuumWarned:false,resetTightened:false,partialStage:0,stage:0,remaining:1,paperAdaptiveBeVersion:1,paperAdaptiveBePaper:adaptive,paperAdaptiveBe:undefined};
 delete w.paperNetProtection;delete w.structuralSurf;
 let deferred=false,first=null;
 function tick(price,at){
  const decision=adaptive?decideAdaptiveBe({w,price,now:at,...context(q,at)}):null;
  if(decision){w.paperAdaptiveBe=decision;deferred ||= decision.mode==='DEFER';}
  const a=E.step(w,price,null,{partialTakePct:w.partialTakePct,paperAdaptiveBeDecision:decision});
  assert.ok(a.stop>=w.stop-1e-12&&a.stop>=w.initialStop-1e-12,'long stop cannot be loosened');
  w.stop=a.stop;w.beLocked=a.beLocked;w.stage=a.stage;w.partialStage=a.stage;w.remaining=a.remaining;
  if(a.events.some(x=>x.type==='BE'||x.type==='BE_ADAPTIVE_DEFENDED')&&!first)first={at,mode:decision?.mode||'LEGACY',stop:w.stop};
  if(a.close)return {result:'STOP',price,at,net:E.leg('LONG',w.entry,price,w.qtyInitial).netUsd,deferred,first};
  if(a.events.some(e=>e.type==='LIQ1'))return {result:'LIQ1',price,at,partial:E.leg('LONG',w.entry,price,w.qtyInitial*a.events.find(e=>e.type==='LIQ1').fraction).netUsd,deferred,first};
 }
 for(const b of q.raw){
  const at=b.marketOpenTimeMs;if(at<Math.ceil(s.openedSec*1000/M)*M||at>=now)continue;
  if(b.low<=w.stop){const out=tick(Math.min(w.stop,b.open),at);if(out)return out;}
  else{
   for(const level of [...new Set([w.beTriggerPrice,w.liq1])].filter(v=>v>b.low&&v<=b.high).sort((a,b)=>a-b)){const out=tick(level,at);if(out)return out;}
   if(b.close>w.stop){const out=tick(b.close,at+M);if(out)return out;}
  }
 }
 return {result:'UNRESOLVED',deferred,first};
}
const results=[];
for(const x of all.sort((a,b)=>a.snapshot.openedSec-b.snapshot.openedSec)){
 if(!fs.existsSync(path.join(marketDir,x.symbol+'_1m.json')))continue;
 const a=run(x,false),b=run(x,true);
 const pre=x.closeRecord.reason==='STOP 0x0 / ESCADA'&&(x.closeRecord.snapshot||x.snapshot).partialStage===0;
 results.push({symbol:x.symbol,openedAt:x.snapshot.openedSec*1000,setup:x.snapshot.strategyKey,pre,legacy:a,adaptive:b});
 if(pre||a.result!==b.result) console.log(x.symbol,fmt(x.snapshot.openedSec*1000),pre?'pre':'',a.result,(a.net||0).toFixed(3),b.result,(b.net||0).toFixed(3),b.deferred?'DEFER':'',b.first);
}
for(const [key,rows] of [['all',results],['pre',results.filter(x=>x.pre)]]){
 const count=(field)=>Object.fromEntries(['STOP','LIQ1','UNRESOLVED'].map(k=>[k,rows.filter(x=>x[field].result===k).length]));
 console.log(key,rows.length,count('legacy'),count('adaptive'),'deferred',rows.filter(x=>x.adaptive.deferred).length);
}
if(output)fs.writeFileSync(output,JSON.stringify(results,null,2));

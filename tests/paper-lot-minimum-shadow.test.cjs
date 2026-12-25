'use strict';
const {test}=require('node:test');
const A=require('node:assert/strict');
const {rememberLotMinimum,observePath}=require('../cloud-worker/paper-lot-minimum-shadow');
const decision=1800000020000,open=Math.ceil(decision/60000)*60000;
const receipt={paperSessionId:'s',symbol:'SKYAIUSDT',setup:'E3',eventId:'first',decidedMs:decision,entry:100,stop:97,reference:105};
function bar(t,high=104,low=98){return {marketOpenTimeMs:t,marketCloseTimeMs:t+59999,marketObservedAtMs:t+60000,
 marketSymbol:receipt.symbol,marketTf:'1m',marketSource:'BINANCE_USDM',open:100,close:101,high,low};}
test('SHADOW record is causal, deduped and uses only future complete native bars',()=>{
 const [r]=rememberLotMinimum([],receipt,decision);
 const duplicate=rememberLotMinimum([r],{...receipt,eventId:'next',decidedMs:decision+1000},decision+1000);
 A.equal(duplicate.length,1);A.equal(duplicate[0].receipt.eventId,'first');
 const bars=[bar(open-60000,120,80),bar(open),bar(open+60000,109,96)];
 const result=observePath(r,{availableClosedBars:()=>bars},open+120000);
 A.equal(result.path.bars,2);A.ok(Math.abs(result.path.mfePct-9)<1e-9);A.ok(Math.abs(result.path.maePct+4)<1e-9);
 A.equal(result.path.firstTouch.kind,'AMBIGUOUS');
 A.equal(r.path.bars,0);A.equal(result.receipt.eventId,'first');
 A.equal(result.path.netUsd,undefined);
});
test('missing or cross-source minute cannot be jumped; observation ends explicitly incomplete',()=>{
 const [r]=rememberLotMinimum([],receipt,decision);
 const stream={availableClosedBars:()=>[{...bar(open),marketSource:'BINANCE_SPOT'},bar(open+60000)]};
 const wait=observePath(r,stream,open+120000);
 A.equal(wait.path.bars,0);
 A.equal(observePath(wait,stream,open+31*60000).path.status,'INCOMPLETE');
});
test('state bounded and expires without changing any receipt',()=>{
 let rows=[];
 for(let i=0;i<80;i++)rows=rememberLotMinimum(rows,{...receipt,symbol:'X'+i+'USDT'},decision);
 A.equal(rows.length,64);
 A.equal(rememberLotMinimum(rows,null,decision+25*3600000).length,0);
});

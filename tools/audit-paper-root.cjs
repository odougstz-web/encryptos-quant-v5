'use strict';
// Conditional E3 diagnostics. No fabricated native observations, no orders.
const {market}=require('./replay-fractal.cjs');
const {checkFastLtb}=require('../cloud-worker/paper-fast-ltb');
const {structuralRisk}=require('../cloud-worker/paper-structural-risk');
const {confirmed}=require('../cloud-worker/paper-agent-context');
const minute=60000;
function inspect(feed,symbol,now,price){
  if(!Number.isSafeInteger(now)||!Number.isFinite(price)||price<=0)throw Error('Invalid quote');
  const {stream}=feed;
  const five=confirmed(stream.closedWindow(symbol,'5m',64,now),symbol,'5m',now);
  const start=Math.floor(now/300000)*300000;
  const intra=feed.minute.filter(b=>b[0]>=start&&b[6]<now);
  if(five.length<44||intra.length!==Math.floor((now-start)/minute)||
    intra.some((b,i)=>b[0]!==start+i*minute||b[6]!==b[0]+minute-1))return {status:'GAP'};
  // Use only lows already known. A lower intraminute low could increase risk.
  const low=Math.min(price,...intra.map(r=>+r[3]));
  const risk=structuralRisk({rows:[...five,{low,marketSymbol:symbol}],entry:price,
    setup:'E3',cfg:{maxStopPct:3.5,leverage:10}});
  const fast=checkFastLtb({symbol,tf:'5m',stream,now,livePrice:price});
  return {at:new Date(now).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),price,
    state:fast.state,ceiling:fast.ceiling??fast.event?.ceiling??null,stop:risk.stop,dist:risk.stopDistPct,
    risk:risk.reason??'WITHIN_CAP',mode:'OBSERVATION_ONLY'};
}
if(require.main===module){
  const [dir,file]=process.argv.slice(2),symbol='SKYAIUSDT',feed=market(dir,symbol);
  const p=JSON.parse(require('node:fs').readFileSync(file)).PAPER_751df9bf2c1a8a75;
  const receipt=p.snapshot.legacyPaperReceipt;
  if(receipt.symbol!==symbol||receipt.setup!=='E3'||receipt.price!==p.entry)throw Error('Ledger mismatch');
  const start=Date.parse('2026-12-21T22:28:00-03:00');
  const observations=feed.minute.filter(b=>b[0]>=start&&b[0]<receipt.decidedMs)
    .map(b=>inspect(feed,symbol,b[0],+b[1]));
  console.table([...observations,inspect(feed,symbol,receipt.decidedMs,receipt.price)]);
}
module.exports={inspect};

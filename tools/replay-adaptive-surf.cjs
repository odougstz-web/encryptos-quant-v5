'use strict';
// Offline matched-entry replay: exported private CLOSED ledger events plus
// native Binance USD-M klines. No network, no Firebase writes, no live orders.
// Usage: node tools/replay-adaptive-surf.cjs events.json market-dir cutoffISO
const fs=require('node:fs'),path=require('node:path');
const engine=require('../js/strategy/unified-paper-engine'), execution=require('../js/strategy/paper-execution');
const {proposeTrail}=require('../cloud-worker/paper-structural-surf');
const M=60000,H=3600000;
function marketRow(symbol,tf,a){
 return {marketSymbol:symbol,marketTf:tf,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',
  time:a[0]/1000,marketOpenTimeMs:a[0],marketCloseTimeMs:a[6],marketObservedAtMs:a[6]+1,
  open:+a[1],high:+a[2],low:+a[3],close:+a[4],volume:+a[7]};
}
function quarters(five){
 const out=[];
 for(let i=0;i+2<five.length;i++){
  const b=five.slice(i,i+3),start=b[0].marketOpenTimeMs;
  if(start%(15*M)||b.some((x,j)=>x.marketOpenTimeMs!==start+j*5*M||x.marketCloseTimeMs!==start+(j+1)*5*M-1))continue;
  out.push({...b[0],marketTf:'15m',marketTransport:'BINANCE_USDM_FINAL_5M_AGGREGATE',
   marketCloseTimeMs:b[2].marketCloseTimeMs,marketObservedAtMs:b[2].marketObservedAtMs,
   high:Math.max(...b.map(x=>x.high)),low:Math.min(...b.map(x=>x.low)),close:b[2].close,volume:b.reduce((v,x)=>v+x.volume,0)});
 }
 return out;
}
function tape(dir,symbol){
 const read=tf=>JSON.parse(fs.readFileSync(path.join(dir,symbol+'-'+tf+'.json'))).map(a=>marketRow(symbol,tf,a));
 return {one:read('1m'),quarter:quarters(read('5m')),hour:read('1h')};
}
function closed(a,t,n){
 let l=0,r=a.length;while(l<r){let m=(l+r)>>1;if(a[m].marketObservedAtMs<=t)l=m+1;else r=m;}
 return a.slice(Math.max(0,l-n),l);
}
const net=(w,px)=>w.realizedUsd+execution.leg('LONG',w.entry,px,w.qtyOpen).netUsd;
function simulate(event,feed,cut,adaptive=false){
 const s=event.closeRecord?.snapshot,open=s?.openedSec*1000, first=Math.floor(open/M)*M;
 const horizon=Math.min(cut,open+24*H),start=feed.one.findIndex(r=>r.marketOpenTimeMs===first);
 if(!s?.legacyPaperReceipt||start<0||!(s.qtyInitial>0&&s.initialStop<s.entry&&s.liq1>s.entry&&s.liq2>s.liq1)||s.side!=='LONG')return {status:'UNAVAILABLE'};
 const entryBar=feed.one[start];
 if(s.entry<entryBar.low||s.entry>entryBar.high)return {status:'ENTRY_PRICE_MISMATCH'};
 let w={source:'PAPER_CLOUD',symbol:event.symbol,side:'LONG',entry:s.entry,stop:s.initialStop,initialStop:s.initialStop,
  leverage:s.leverage,marginUsd:s.marginUsd,qtyInitial:s.qtyInitial,qtyOpen:s.qtyInitial,remWeight:1,partialStage:0,partials:[],realizedUsd:0,
  liq1:s.liq1,liq2:s.liq2,target:s.target,partialTakePct:s.partialTakePct,openedSec:s.openedSec,legacyPaperReceipt:s.legacyPaperReceipt,
  surfPresetVersion:2,paperStructuralSurfVersion:2,paperSurfTrailVersion:3,...(adaptive?{paperSurfAdaptiveVersion:1}:{}),
  beTriggerRoePct:s.beTriggerRoePct,beTriggerPrice:s.beTriggerPrice};
 let reason=null,px=s.entry,last=first,peak=0,events=[];
 function tick(price,t){
  const r=engine.transition(w,price,null,{partialTakePct:s.partialTakePct});
  if(!r.ok)throw Error(r.reason);
  w=r.position;px=price;
  for(const x of r.events){
   if(x.qty)w.partials.findLast(p=>p.type===x.type).at=t;
   events.push({at:t,type:x.type,price,stop:w.stop});
  }
  if(r.close)reason=r.close;
 }
 for(let i=start+1;i<feed.one.length;i++){
  const b=feed.one[i],t=b.marketOpenTimeMs,now=b.marketCloseTimeMs+1;
  if(now>horizon)break;
  if(t!==last+M||now!==t+M)return {status:'GAP',at:t};
  last=t;const before=w.stop;
  // Market open gaps fill at the worse price; unknown intraminute order is
  // adverse-first. The entry minute itself is excluded from both variants.
  if(b.low<=before){tick(Math.min(before,b.open),now);break;}
  const levels=[w.beTriggerPrice,w.liq1,w.liq2,w.target].filter(x=>x>0&&x>=b.low&&x<=b.high).sort((a,b)=>a-b);
  for(const price of [...new Set(levels)]){if(price>w.stop)tick(price,now);if(reason)break;}
  if(reason)break;
  peak=Math.max(peak,net(w,b.high));w.mfePct=Math.max(w.mfePct||0,(b.high/w.entry-1)*100);
  if(w.stop===before||b.close>w.stop){tick(b.close,now);if(reason)break;}
  // Actual production trail, no invented order book or eAssets observations.
  const trail=proposeTrail(w,closed(feed.quarter,now,48),null,b.close,now,closed(feed.hour,now,48));
  if(trail&&trail.stop>w.stop){
   w.stop=trail.stop;w.structuralSurf=trail;events.push({at:now,type:trail.mode,stop:trail.stop,tf:trail.tf});
  }
 }
 if(last===first)return {status:'NO_FOLLOWUP'};
 if(!reason&&last+M<Math.floor(horizon/M)*M)return {status:'GAP_END',at:last};
 if(!reason)px=feed.one.find(b=>b.marketOpenTimeMs===last).close;
 const pnl=net(w,px);
 return {status:reason||'OPEN_MARK',pnl:+pnl.toFixed(4),mfe:+(w.mfePct||0).toFixed(2),price:px,through:last+M,
  returned:+Math.max(0,peak-pnl).toFixed(4),stage:w.partialStage,events};
}
function compare(events,dir,cut){
 const all=Array.isArray(events)?events:Object.values(events), cache={}, rows=[];
 for(const e of all.filter(e=>e?.type==='CLOSED'&&e.at<=cut&&e.closeRecord?.snapshot?.legacyPaperReceipt)){
  let feed=cache[e.symbol];
  try{feed ||=cache[e.symbol]=tape(dir,e.symbol);}catch{rows.push({symbol:e.symbol,status:'MARKET_UNAVAILABLE'});continue;}
  rows.push({symbol:e.symbol,openedAt:e.closeRecord.snapshot.openedSec*1000,originalNet:e.closeRecord.netUsd,
   base:simulate(e,feed,cut),adaptive:simulate(e,feed,cut,true)});
 }
 const paired=rows.filter(r=>Number.isFinite(r.base?.pnl)&&Number.isFinite(r.adaptive?.pnl)),sum=k=>paired.reduce((p,r)=>p+r[k].pnl,0);
 return {summary:{rows:rows.length,paired:paired.length,excluded:rows.length-paired.length,baseNet:sum('base'),adaptiveNet:sum('adaptive'),
  better:paired.filter(r=>r.adaptive.pnl>r.base.pnl+.01).length,worse:paired.filter(r=>r.adaptive.pnl<r.base.pnl-.01).length,
  openMarksBase:paired.filter(r=>r.base.status==='OPEN_MARK').length,openMarksAdaptive:paired.filter(r=>r.adaptive.status==='OPEN_MARK').length,
  caveat:'Conditional matched entries (may overlap), 24h max; no tick ordering, book, eAssets or account-level replay.'},rows};
}
if(require.main===module){
 const [input,dir,cutoff]=process.argv.slice(2),cut=Date.parse(cutoff);
 if(!input||!dir||!Number.isFinite(cut))throw Error('Usage: node tools/replay-adaptive-surf.cjs events.json market-dir cutoffISO');
 console.log(JSON.stringify(compare(JSON.parse(fs.readFileSync(input)),dir,cut),null,2));
}
module.exports={compare,simulate,tape};

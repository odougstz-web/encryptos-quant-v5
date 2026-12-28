'use strict';
// Native aligned closes only; no prediction, no past fills. A confirmed
// higher-timeframe floor is held through local pullbacks, not through its
// own invalidation. Independent of the ranking and entry risk.
const MS={'15m':900000,'1h':3600000,'4h':14400000};
const allowed=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS','BINANCE_USDM_PUBLIC_ARCHIVE_1H','BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE','BINANCE_USDM_FINAL_ALIGNED_AGGREGATE','BINANCE_USDM_FINAL_15M_AGGREGATE','BINANCE_USDM_FINAL_5M_AGGREGATE']);
const pos=n=>Number.isFinite(n)&&n>0;
function closedTail(rows,symbol,tf,now){
 const step=MS[tf],end=Math.floor(now/step)*step;
 const map=new Map((Array.isArray(rows)?rows:[]).filter(b=>b.marketSource==='BINANCE_USDM'&&b.marketSymbol===symbol&&b.marketTf===tf&&allowed.has(b.marketTransport)&&
   Number.isSafeInteger(b.marketOpenTimeMs)&&b.marketOpenTimeMs%step===0&&b.marketCloseTimeMs===b.marketOpenTimeMs+step-1&&
   Number.isSafeInteger(b.marketObservedAtMs)&&b.marketObservedAtMs>b.marketCloseTimeMs&&b.marketObservedAtMs<=now&&
   [b.open,b.high,b.low,b.close].every(pos)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close)).map(b=>[b.marketOpenTimeMs,b]));
 const out=[];for(let t=end-step;out.length<48&&map.has(t);t-=step)out.push(map.get(t));
 return out.reverse();
}
function acceptedLegs(rows,opened){
 let peak=null,floor=null,previous=null,high=null,low=null,pending=null,n=0;
 for(let i=2;i<rows.length;i++){
   const a=rows[i-2],p=rows[i-1],b=rows[i];
   if(p.high>a.high&&p.high>b.high)high={i:i-1,v:p.high};
   if(p.low<a.low&&p.low<b.low)low={i:i-1,v:p.low,at:p.marketOpenTimeMs};
   if(floor&&b.close<floor.v){floor=null;peak=null;pending=null;n=0;}
   if(pending&&b.close<pending.high.v)pending=null;
   if(pending&&i>pending.i&&b.close>=pending.high.v){
     if(!peak||pending.high.v>peak.v){
       peak=pending.high;floor=pending.low;
       previous={floor:floor.v,baseAt:floor.at,level:peak.v,confirmedAt:b.marketCloseTimeMs+1};
       if(previous.confirmedAt>=opened)n++;
     }
     pending=null;
   }
   if(!pending&&high&&low&&low.i>high.i&&(!peak||high.v>peak.v)&&(!floor||low.v>=floor.v)&&
     p.close<=high.v&&b.close>high.v&&low.v<high.v&&rows.slice(low.i+1,i+1).every(x=>x.close>=low.v))
       pending={high,low,i};
 }
 return floor&&n>0?{...previous,n}:null;
}
function matureClock(w,quarter,hour,wave,now,px){
 if(w.partialStage!==2||!w.paperNetProtection||!pos(px)||wave?.symbol!==w.symbol||wave.now!==now)return null;
 const q=closedTail(quarter,w.symbol,'15m',now),h=closedTail(hour,w.symbol,'1h',now);
 const f=wave.frames?.['4h'];
 if(q.length<8||h.length<8||!f||f.count<8||f.at!==Math.floor(now/MS['4h'])*MS['4h']||f.event==='INVALIDATION')return null;
 const opened=w.openedSec*1000, prior=w.paperMacroRunner?.matureClock;
 const held=p=>p&&pos(p.floor)&&Number.isSafeInteger(p.confirmedAt)&&p.confirmedAt>=opened&&p.confirmedAt<=now&&
   h[0].marketOpenTimeMs<=p.confirmedAt&&h.filter(x=>x.marketCloseTimeMs+1>p.confirmedAt).every(x=>x.close>=p.floor)&&px>p.floor;
 let hLeg=acceptedLegs(h,opened);
 const qLeg=acceptedLegs(q,opened);
 if(held(prior?.hour)&&(!hLeg||prior.hour.floor>hLeg.floor))hLeg=prior.hour;
 if(!held(hLeg)||(!held(prior?.hour)&&!qLeg))return null;
 return {tf:'1h',hour:hLeg};
}
module.exports={closedTail,acceptedLegs,matureClock};

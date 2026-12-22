'use strict';
const {confirmed}=require('./paper-agent-context');
const {computeAutoTrendlines}=require('./legacy-v14/js/market/trendlines-ltb');
const MIN=60_000, QUARTER=15*MIN, WINDOW=45_000;
const final=(stream,symbol,tf,limit,now)=>
  confirmed(stream?.closedWindow?.(symbol,tf,limit,now)??[],symbol,tf,now);

function observeFastLtb({symbol,tf,stream,now,livePrice}){
  if(tf!=='5m'||!Number.isSafeInteger(now)||!Number.isFinite(livePrice))return null;
  const one=final(stream,symbol,'1m',2,now);
  if(one.length!==2)return null;
  const b=one[1], crossMs=b.marketCloseTimeMs+1, expiresMs=crossMs+WINDOW;
  if(now>=expiresMs)return null;
  const five=final(stream,symbol,'5m',64,now).filter(x=>
    x.marketCloseTimeMs<b.marketOpenTimeMs&&x.marketObservedAtMs<=b.marketOpenTimeMs);
  if(five.length<20||five.at(-1).marketCloseTimeMs+1!==Math.floor(b.marketOpenTimeMs/(5*MIN))*5*MIN)return null;
  const ceiling=Math.max(...five.slice(-12).map(x=>x.high));
  if(one[0].close>ceiling||b.open>ceiling||b.close<=ceiling||livePrice<=ceiling)return null;
  const lines=computeAutoTrendlines(five,'5m',{strictBacktest:true,maxEvalIdx:five.length-1});
  const ltb=lines?.brokenLtb;
  if(!ltb||!Number.isFinite(ltb.breakTime)||!(ltb.breakTime>0))return null;
  return {kind:'LTB_5M_TETO_1M',ceiling,crossMs,expiresMs,close1m:b.close,ltbBreakMs:ltb.breakTime*1000+5*MIN,
    quarterCloseMs:Math.floor(b.marketOpenTimeMs/QUARTER)*QUARTER+QUARTER};
}

function laterQuarter(stream,symbol,event,now){
  if(event?.kind!=='LTB_5M_TETO_1M'||!Number.isSafeInteger(event.quarterCloseMs)||
      !Number.isFinite(event.ceiling)||now<event.quarterCloseMs)return null;
  const q=final(stream,symbol,'15m',12,now).find(b=>b.marketCloseTimeMs+1===event.quarterCloseMs);
  if(!q)return null;
  return {state:q.close>event.ceiling?'FECHOU_ACIMA':'DEVOLVEU',close:q.close,closeMs:event.quarterCloseMs,
    observedAtMs:q.marketObservedAtMs};
}

function recordFastQuarters(state,stream,now){
  let changed=false;
  const recent=state?.signalDiagnostics?.recent;
  for(const row of Array.isArray(recent)?recent:[]){
    if(!row)continue;
    const fast=row.structureAudit?.fastLtb;
    if(!row.entryJournal?.ledgerConfirmed||!fast||row.fastLtb15m)continue;
    const q=laterQuarter(stream,row.symbol,fast,now);
    if(q){row.fastLtb15m=q; row.entryJournal.fastLtb15m=q;changed=true;}
  }
  return changed;
}

module.exports={observeFastLtb,laterQuarter,recordFastQuarters};

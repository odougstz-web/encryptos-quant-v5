'use strict';
const {confirmed}=require('./paper-agent-context');
const {computeAutoTrendlines}=require('./legacy-v14/js/market/trendlines-ltb');
const MIN=60_000, QUARTER=15*MIN, WINDOW=45_000;
const final=(stream,symbol,tf,limit,now)=>
  confirmed(stream?.closedWindow?.(symbol,tf,limit,now)??[],symbol,tf,now);

function checkFastLtb({symbol,tf,stream,now,livePrice}){
  const wait=(reason,details={})=>({state:reason,event:null,...details});
  if(tf!=='5m'||!Number.isSafeInteger(now)||!Number.isFinite(livePrice))return wait('INVALID_INPUT');
  const one=final(stream,symbol,'1m',2,now);
  if(one.length!==2)return wait('SEM_DOIS_FECHAMENTOS_1M');
  const b=one[1], crossMs=b.marketCloseTimeMs+1, expiresMs=crossMs+WINDOW;
  if(now>=expiresMs)return wait('MICRO_GATILHO_EXPIRADO',{crossMs});
  const expected=Math.floor(b.marketOpenTimeMs/(5*MIN))*5*MIN;
  // At a shared 1m/5m boundary, a finalized 5m candle necessarily arrives
  // just AFTER the new minute opens. Allow this publication latency, but
  // never include any price from that new 5m bar or from the crossing minute.
  const freezeMs=b.marketOpenTimeMs+(b.marketOpenTimeMs===expected?5000:0);
  const five=final(stream,symbol,'5m',64,now).filter(x=>
    x.marketCloseTimeMs<b.marketOpenTimeMs&&x.marketObservedAtMs<=freezeMs);
  if(five.length<20||five.at(-1).marketCloseTimeMs+1!==expected||
      five.some((r,i)=>i>0&&r.marketOpenTimeMs!==five[i-1].marketCloseTimeMs+1))
    return wait('HISTORICO_5M_SEM_TETO_CAUSAL',{crossMs,freezeMs,history5m:five.length});
  const ceiling=Math.max(...five.slice(-12).map(x=>x.high));
  if(one[0].close>ceiling||b.open>ceiling)return wait('JA_ACIMA_DO_TETO',{ceiling,crossMs});
  if(b.close<=ceiling)return wait(b.high>ceiling?'PAVIO_SEM_FECHAMENTO':'SEM_ROMPIMENTO_1M',{ceiling,crossMs});
  if(livePrice<=ceiling)return wait('DEVOLVEU_TETO_ANTES_ABERTURA',{ceiling,crossMs});
  const lines=computeAutoTrendlines(five,'5m',{strictBacktest:true,maxEvalIdx:five.length-1});
  const ltb=lines?.brokenLtb;
  if(!ltb||!Number.isFinite(ltb.breakTime)||!(ltb.breakTime>0))return wait('SEM_LTB_5M_ROMPIDA',{ceiling,crossMs});
  return {state:'FECHAMENTO_1M_CONFIRMADO',event:{kind:'LTB_5M_TETO_1M',ceiling,crossMs,expiresMs,close1m:b.close,ltbBreakMs:ltb.breakTime*1000+5*MIN,
    freezeMs,ceilingObservedMs:Math.max(...five.slice(-12).map(x=>x.marketObservedAtMs)),
    quarterCloseMs:Math.floor(b.marketOpenTimeMs/QUARTER)*QUARTER+QUARTER}};
}
function observeFastLtb(input){return checkFastLtb(input).event;}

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

module.exports={observeFastLtb,checkFastLtb,laterQuarter,recordFastQuarters};

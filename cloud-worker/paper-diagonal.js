'use strict';
const {confirmed}=require('./paper-agent-context');
const {computeAutoTrendlines}=require('../js/market/trendlines-ltb');
const M=60000,F=5*M;
function level({t1,t2,p1,p2},bar){
  return p1+(p2-p1)*((bar-t1)/(t2-t1));
}
// Project on the chart's discrete 5m axis. Freeze before the crossing
// minute, including when that minute also ended a 5m candle.
function diagonal({rows,stream,symbol,now}){
  if(!Array.isArray(rows)||rows.length<2||!stream?.closedWindow||!Number.isSafeInteger(now))return {state:'LTB_DADOS_INSUFICIENTES',available:false};
  const live=rows.at(-1), crossMs=Math.floor(now/M)*M;
  const bar=Math.floor((crossMs-M)/F)*F;
  const history=rows.filter(b=>b.marketCloseTimeMs<bar)
    .map(b=>({...b,time:b.marketOpenTimeMs/1000}));
  if(history.length<20)return {state:'LTB_DADOS_INSUFICIENTES',available:false};
  const {ltb}=computeAutoTrendlines(history,'5m',{maxEvalIdx:history.length-1});
  if(!ltb)return {state:'SEM_LTB_LOCAL',available:false};
  const line={t1:ltb.t1*1000,t2:ltb.t2*1000,p1:ltb.p1,p2:ltb.p2};
  const ceiling=level(line,bar), previous=level(line,bar-F);
  const info={available:true,...line,bar,crossMs,ceiling};
  const wait=state=>({...info,state});
  if(ltb.broken||history.at(-1).close>previous)return wait('LTB_JA_ROMPIDA');
  const freeze=crossMs-M+(bar===crossMs-M?5000:0);
  if(history.some(b=>b.marketObservedAtMs>freeze))return wait('LTB_HISTORICO_TARDIO');
  const count=(crossMs-bar)/M;
  const one=confirmed(stream.closedWindow(symbol,'1m',count,now),symbol,'1m',now);
  if(one.length!==count)return wait('LTB_FALTA_1M');
  if(one.slice(0,-1).some(b=>b.close>ceiling))return wait('LTB_JA_ROMPIDA');
  const last=one.at(-1);
  if(last.close<=ceiling)return wait(last.high>ceiling?'LTB_APENAS_PAVIO':'LTB_AGUARDA_FECHAMENTO');
  if(last.close<=history.at(-1).close&&count===1)return wait('LTB_SEM_AVANCO');
  if(now>=crossMs+45000)return wait('LTB_EXPIRADA');
  if(live.marketObservedAtMs<last.marketObservedAtMs)return wait('LTB_AGUARDA_COTACAO');
  if(live.close<=ceiling)return wait('LTB_DEVOLVIDA');
  return {...info,state:'LTB_CONFIRMADA',event:{...line,bar,crossMs,ceiling,
    expiresMs:crossMs+45000,close1m:last.close,observed:last.marketObservedAtMs}};
}
function validDiagonal(e,r){
  return !!e&&!!r&&!r.fastLtb&&!r.timelineEntryAssist&&r.tf==='5m'&&['E1','E3'].includes(r.setup)&&
    [e.t1,e.t2,e.bar].every(t=>Number.isSafeInteger(t)&&t>0&&t%F===0)&&
    e.t1<e.t2&&e.t2<e.bar&&e.p1>e.p2&&e.p2>0&&
    [e.p1,e.p2,e.close1m].every(Number.isFinite)&&
    Number.isSafeInteger(e.crossMs)&&e.crossMs%M===0&&e.crossMs>e.bar&&e.crossMs<=e.bar+F&&
    e.expiresMs===e.crossMs+45000&&Number.isSafeInteger(e.observed)&&
    e.crossMs<=e.observed&&e.observed<=r.observedMs&&
    e.ceiling===level(e,e.bar)&&e.ceiling>0&&e.close1m>e.ceiling&&r.price>e.ceiling;
}
// For actual ledger-confirmed diagonal entries only. This later 15m result
// never influences the earlier 1m decision or rewrites its receipt.
function recordDiagonalQuarters(state,stream,now){
  let changed=false;
  const rows=state?.signalDiagnostics?.recent;
  for(const row of Array.isArray(rows)?rows:[]){
    const journal=row?.entryJournal,timing=journal?.diagonalTiming,e=timing?.receipt;
    if(journal?.ledgerConfirmed!==true||timing?.promoted!==true||timing.quarter||!e||
       !Number.isSafeInteger(e.crossMs)||e.crossMs%M||!Number.isFinite(e.ceiling)||e.ceiling<=0)continue;
    const closeMs=Math.ceil(e.crossMs/(15*M))*15*M;
    if(now<closeMs)continue;
    const q=confirmed(stream?.closedWindow?.(row.symbol,'15m',12,now)||[],row.symbol,'15m',now)
      .find(b=>b.marketCloseTimeMs+1===closeMs);
    if(!q)continue;
    timing.quarter={state:q.close>e.ceiling?'FECHOU_ACIMA':'DEVOLVEU',close:q.close,closeMs,observedAtMs:q.marketObservedAtMs};
    changed=true;
  }
  return changed;
}
module.exports={diagonal,validDiagonal,recordDiagonalQuarters};

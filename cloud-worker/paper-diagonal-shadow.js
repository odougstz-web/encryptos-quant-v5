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
  const freeze=crossMs-M+(bar===crossMs-M?5000:0);
  const history=confirmed(rows.filter(b=>b.marketCloseTimeMs<bar),symbol,'5m',freeze)
    .map(b=>({...b,time:b.marketOpenTimeMs/1000}));
  if(history.length<20)return {state:'LTB_DADOS_INSUFICIENTES',available:false};
  const {ltb}=computeAutoTrendlines(history,'5m',{maxEvalIdx:history.length-1});
  if(!ltb)return {state:'SEM_LTB_LOCAL',available:false};
  const line={t1:ltb.t1*1000,t2:ltb.t2*1000,p1:ltb.p1,p2:ltb.p2};
  const ceiling=level(line,bar), previous=level(line,bar-F);
  const info={available:true,...line,bar,crossMs,ceiling};
  const wait=state=>({...info,state});
  if(ltb.broken||history.at(-1).close>previous)return wait('LTB_JA_ROMPIDA');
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
// This is deliberately explanatory timing only. It is never added to the
// original decision receipt or evaluated as an independent entry permission.
function observeDiagonal(input){
  const result=diagonal(input);
  return {...result,mode:'SHADOW_ONLY',asOfMs:input.now,...(result.event?{eventKey:[input.symbol,result.event.crossMs,result.event.t1,result.event.t2,result.event.ceiling].join(':')}:{} )};
}
// Measure a later close without pretending a candidate was filled. Each
// observed event has a stable eventKey; repeated cycle rows are not new waves.
function recordDiagonalQuarters(state,stream,now){
  let changed=false;
  for(const row of Array.isArray(state?.signalDiagnostics?.recent)?state.signalDiagnostics.recent:[]){
    const journal=row?.entryJournal,timing=journal?.diagonalShadow,e=timing?.event;
    if(timing?.mode!=='SHADOW_ONLY'||timing.quarter||!e||!Number.isSafeInteger(e.crossMs)||e.crossMs%M||
       !Number.isFinite(e.ceiling)||e.ceiling<=0)continue;
    const closeMs=Math.ceil(e.crossMs/(15*M))*15*M;
    if(now<closeMs)continue;
    const q=confirmed(stream?.closedWindow?.(row.symbol,'15m',12,now)||[],row.symbol,'15m',now).find(b=>b.marketCloseTimeMs+1===closeMs);
    if(!q)continue;
    journal.diagonalShadow={...timing,quarter:{state:q.close>e.ceiling?'FECHOU_ACIMA':'DEVOLVEU',close:q.close,closeMs,
      observedAtMs:q.marketObservedAtMs,ledgerConfirmed:journal.ledgerConfirmed===true}};
    changed=true;
  }
  return changed;
}
module.exports={observeDiagonal,recordDiagonalQuarters};

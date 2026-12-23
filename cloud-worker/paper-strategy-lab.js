'use strict';
// This is a downstream diagnostic, not an executor, ML vote or veto.
// Read only already received, exact closed USD-M windows; never fetch or widen a live stop.
const Lab=require('../js/core/paper-strategy-lab-config');
const {closed}=require('./paper-fractal');
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
function higher(rows,openMs,n){
  const tail=rows.slice(-(n+1));
  return tail.length===n+1&&tail.slice(1).every(b=>b.marketOpenTimeMs>=openMs)&&
    tail.slice(1).every((b,i)=>b.close>tail[i].close&&b.low>tail[i].low);
}
function defended5(rows,entry,openMs,until){
  let prev=null,best=null;
  // Two bars on left plus first completed right bar; later reclaim must be known before the evaluated 15m candle.
  for(let i=2;i+1<rows.length;i++){
    const b=rows[i],right=rows[i+1];
    if(b.marketOpenTimeMs<openMs||right.marketCloseTimeMs+1>until||
      !(b.low<rows[i-1].low&&b.low<rows[i-2].low&&b.low<right.low&&right.close>b.close))continue;
    const later=rows.slice(i+1).filter(c=>c.marketCloseTimeMs+1<=until);
    const reclaim=later.find(c=>c.close>b.high);
    if(!reclaim)continue;
    if(prev!==null&&b.low>prev&&b.low>entry)best={price:b.low,at:b.marketOpenTimeMs,confirmedAt:reclaim.marketCloseTimeMs+1};
    prev=b.low;
  }
  return best;
}
function observePosition(w,p,stream,settings,at){
  if(!w||!p||p.status!=='OPEN'||p.source!=='PAPER_CLOUD'||p.id!==w.id||p.side!=='LONG'||p.symbol!==w.symbol||p.entry!==w.entry||
    !finite(w.entry)||w.entry<=0||!finite(w.stop)||w.stop<=0)return null;
  const openMs=Math.max(Number(w.openedSec||0)*1000,Number(w.paperSurfOpenedAt||0));
  if(!Number.isSafeInteger(openMs)||openMs<=0||openMs>at)return null;
  const pos={symbol:w.symbol,positionId:w.id,partialStage:w.partialStage||0,actualStop:w.stop,
    actualTf:w.structuralSurf?.tf||'15m',actualMfePct:finite(w.mfePct)?w.mfePct:null};
  const rows5=closed(stream,w.symbol,'5m',at),q=closed(stream,w.symbol,'15m',at),hour=closed(stream,w.symbol,'1h',at),four=closed(stream,w.symbol,'4h',at);
  const coverage={'5m':rows5.length,'15m':q.length,'1h':hour.length,'4h':four.length};
  const rem=finite(w.qtyOpen)&&finite(w.qtyInitial)&&w.qtyInitial>0?clamp(100*w.qtyOpen/w.qtyInitial,0,100):null;
  const split=pos.partialStage>=2&&rem!==null?{runnerPct:Math.min(settings.runnerPct,rem),tacticalPct:Math.max(0,rem-settings.runnerPct)}:null;
  const tf=pos.partialStage>=2&&higher(hour,openMs,settings.min1h)
    ?higher(four,openMs,settings.min4h)?'4h':'1h':'15m';
  const missing=Object.keys(coverage).filter(k=>coverage[k]<({'5m':4,'15m':settings.reclaimCloses+1,'1h':settings.min1h+1,'4h':settings.min4h+1})[k]);
  const recent=q.slice(-settings.reclaimCloses);
  const support=recent.length===settings.reclaimCloses?defended5(rows5,w.entry,openMs,recent[0].marketOpenTimeMs):null;
  const failed=support&&recent.every(b=>b.close<support.price);
  const weak=hour.length>=2&&hour.at(-1).close<hour.at(-2).close;
  const actualSpot=finite(w.lastPrice)&&w.lastPrice>0&&finite(w.lastTickSec)&&at-w.lastTickSec*1000>=0&&at-w.lastTickSec*1000<=120000?(w.lastPrice/w.entry-1)*100:null;
  let status=pos.partialStage<2?'AWAIT_PARTIALS':failed&&(tf==='15m'||weak)?'FAILED_RECLAIM':failed?'WATCH_RECLAIM':'TRACKING';
  if(missing.length)status='DATA_PARTIAL';
  return {...pos,observedAt:at,coverage,missing,split,candidateTf:tf,status,defended:support,
    weak1h:hour.length>=2?weak:null,givebackSpotPct:actualSpot!==null&&pos.actualMfePct!==null?Math.max(0,pos.actualMfePct-actualSpot):null};
}
function entryObservations(samples,s){
  const rows=[];
  for(const x of Array.isArray(samples)?samples.slice(0,100):[]){
    const j=x?.entryJournal||{}, ctx=j.paperEntryContext||x?.paperEntryContext||{}, flags=[];
    if(s.entryObserve&&j.ledgerConfirmed===true){
      if(ctx.microAcceptance?.state==='SEM_CONFIRMACAO_1M')flags.push('ENTRY_MICRO_UNCONFIRMED');
      if(ctx.microAcceptance?.state==='DEVOLVEU_TESTE_1M'||ctx.box?.state==='RETURNED')flags.push('ENTRY_RETURNED');
      if(!ctx.microAcceptance?.state||ctx.microAcceptance.state==='WARMUP')flags.push('ENTRY_CONTEXT_MISSING');
    }
    const hard=x?.structureAudit?.hardStopRecovery;
    if(s.reentryObserve&&j.ledgerConfirmed===true&&hard?.kind==='HARD_STOP'){
      flags.push('REENTRY_AFTER_STOP');
      if(ctx.microAcceptance?.state==='SEM_CONFIRMACAO_1M'||ctx.box?.state==='NO_CROSS'||ctx.box?.state==='RETURNED')flags.push('REENTRY_STRUCTURE_UNCONFIRMED');
    }
    if(flags.length)rows.push({symbol:String(x.symbol||''),signalId:String(x.signalId||''),at:finite(x.ts)?x.ts:null,flags,route:hard?.route||null});
  }
  return rows.slice(0,25);
}
function projectLab(raw,watching,positions,samples,stream,at){
  const cfg=Lab.normalize(raw),settings=cfg.settings;
  const base={schema:1,revision:cfg.revision,observedAt:at,mode:settings.mode,settings,authority:'SHADOW_ONLY'};
  if(settings.mode!=='SHADOW')return {...base,status:'ORIGINAL',positions:[],entries:[]};
  const eligible=Object.values(watching||{}).filter(w=>positions?.[w?.id]?.status==='OPEN'&&w.side==='LONG');
  const observations=eligible.slice(0,35).flatMap(w=>{const r=observePosition(w,positions?.[w.id],stream,settings,at);return r?[r]:[];});
  return {...base,status:'OBSERVING',eligible:eligible.length,observed:observations.length,positions:observations,entries:entryObservations(samples,settings)};
}
module.exports={projectLab,observePosition,entryObservations,higher,defended5};

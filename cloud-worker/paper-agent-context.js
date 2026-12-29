'use strict';

const {observeSweep}=require('./paper-sweep-context');
const {evaluateClosedPhaseEvidence}=require('../js/strategy/phases-f1-f6');
const MIN=60000;
const steps={'1m':MIN,'5m':5*MIN,'15m':15*MIN,'1h':60*MIN,'4h':240*MIN};
const transports=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_FINAL_1M_AGGREGATE','BINANCE_USDM_FINAL_5M_AGGREGATE','BINANCE_USDM_RECORDER_WS']);
const high=rows=>Math.max(...rows.map(b=>b.high));
const low=rows=>Math.min(...rows.map(b=>b.low));

// A late observation, a missing minute or a spot row breaks the usable tail.
function confirmed(rows,symbol,tf,now,allowedTransports=transports){
  const step=steps[tf], end=Math.floor(now/step)*step;
  if(!step||!Array.isArray(rows))return [];
  const bars=rows.filter(b=>b?.marketOpenTimeMs<end).slice(-240);
  let i=bars.length;
  while(i){
    const b=bars[i-1], start=end-(bars.length-i+1)*step;
    if(b.marketSymbol!==symbol || b.marketTf!==tf || b.marketSource!=='BINANCE_USDM' ||
       !allowedTransports.has(b.marketTransport) || b.marketOpenTimeMs!==start || b.marketCloseTimeMs!==start+step-1 ||
       !Number.isSafeInteger(b.marketObservedAtMs) || b.marketObservedAtMs<start+step || b.marketObservedAtMs>now ||
       ![b.open,b.high,b.low,b.close].every(Number.isFinite) || !(b.low>0 && b.low<=Math.min(b.open,b.close) &&
       b.high>=Math.max(b.open,b.close))) break;
    i--;
  }
  return bars.slice(i);
}

// Freeze the ceiling BEFORE each possible crossing. Never move the goalpost
// after the close of a 5m candle containing that crossing.
function breakout(one,five){
  const minutes=one.slice(-5);
  if(minutes.length<5 || five.length<13)return {state:'WARMUP'};
  let touched=false, rejected=null;
  for(let i=minutes.length-1;i>=0;i--){
    const b=minutes[i];
    const box=five.filter(f=>f.marketCloseTimeMs<b.marketOpenTimeMs).slice(-12);
    if(box.length<12)return {state:'WARMUP'};
    const ceiling=high(box), floor=low(box);
    if(b.high>=ceiling)touched=true;
    if(b.open>ceiling || b.close<=ceiling)continue;
    const levels={ceiling,floor,crossMs:b.marketCloseTimeMs+1};
    if(minutes.slice(i).every(m=>m.close>ceiling)){
      return {...levels,state:'ABOVE',count:minutes.length-i};
    }
    rejected ||= levels;
  }
  if(rejected)return {...rejected,state:'RETURNED',count:0};
  const current=five.slice(-12);
  return {state:touched?'TOUCHED':'NO_CROSS',ceiling:high(current),floor:low(current),count:0};
}

// Tactical 1m evidence is independent of the phase score. A retracement
// below the test bar is worth logging, not a blanket veto on all E3s.
function microAcceptance(one,decisionPx,heldLevel=null){
  if(one.length<6||!(decisionPx>0))return {state:'WARMUP'};
  const last=one.at(-1), prev=one.at(-2);
  const tests=one.slice(-6,-1);
  const test=tests.reduce((top,b)=>b.high>=top.high?b:top);
  const state=heldLevel>0 && last.close>heldLevel && decisionPx>=heldLevel?'ACIMA_NIVEL_RECUPERADO':
    last.close>test.high && decisionPx>=test.high?'ACIMA_TETO_1M':
    Math.max(last.close,decisionPx)<test.low&&last.close<prev.close?'DEVOLVEU_TESTE_1M':'SEM_CONFIRMACAO_1M';
  return {state,high:test.high,low:test.low,testAt:test.marketCloseTimeMs+1,heldLevel,close:last.close,
    closeAt:last.marketCloseTimeMs+1,decisionPx};
}
function capture({symbol,now,stream,decision}){
  const get=tf=>confirmed(stream?.closedWindow?.(symbol,tf,240,now) ?? stream?.window?.(symbol,tf,241,now) ?? [],symbol,tf,now);
  const one=get('1m'), five=get('5m'), quarter=get('15m');
  const box=breakout(one,five);
  const sweep=observeSweep({symbol,one,five,quarter,now});
  // Observation only. The official recorder preserves an actual final
  // bar; the checksum-verified archive/fully aligned closed aggregates are
  // legitimate macro context, but never mislabeled as native exchange bars.
  // Keep the strict micro timing allowlist and original entry authority.
  const macro=tf=>{
    const allowed=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS',
      'BINANCE_USDM_FINAL_ALIGNED_AGGREGATE',tf==='1h'?'BINANCE_USDM_PUBLIC_ARCHIVE_1H':'BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE']);
    const input=stream?.closedWindow?.(symbol,tf,96,now)||[];
    return confirmed((Array.isArray(input)?input:[]).map(b=>b?.time===b?.marketOpenTimeMs/1000?b:{...b,marketTransport:null}),symbol,tf,now,allowed);
  };
  const hour=macro('1h'),four=macro('4h');
  const evidence=evaluateClosedPhaseEvidence({series:{'5m':five,'15m':quarter,'1h':hour,'4h':four},side:'LONG',asOfSec:Math.floor(now/1000)});
  const phaseMacroSources=Object.fromEntries([['1h',hour],['4h',four]].map(([tf,bars])=>{
    const sources={};for(const b of bars)sources[b.marketTransport]=(sources[b.marketTransport]||0)+1;
    return [tf,{closed:bars.length,sources,qualifies:!evidence.missingTf.includes(tf)}];
  }));
  const phase=evidence.phase==='F0'?null:evidence.phase;
  const route=sweep.stage==='RESUMED' && sweep.macroAccepted?'RECLAIM':
    box.state==='WARMUP'?'WARMUP':box.state==='ABOVE'?(sweep.stage==='WARMUP'?'BREAK_ONLY':'DIRECT'):'UNCONFIRMED';
  const last=one.at(-1), last5=five.at(-1);
  const buyShare=last?.volume>0 && Number.isFinite(last.observedBuyQuote) &&
    last.observedBuyQuote>=0 && last.observedBuyQuote<=last.volume ? last.observedBuyQuote/last.volume:null;
  return {version:1,asOfMs:now,symbol,phase,route,box,sweep,close:last?.close??null,buyShare,
    source:'BINANCE_USDM_CLOSED',phaseClose5mMs:evidence.close5mSec===null?null:1000*evidence.close5mSec,close5mMs:last5?last5.marketCloseTimeMs+1:null,
    microAcceptance:microAcceptance(one,decision.price,route==='RECLAIM'?sweep.hi:box.state==='ABOVE'?box.ceiling:null),phaseMissingTf:evidence.missingTf,phaseMacroSources,close1mMs:last?last.marketCloseTimeMs+1:null,
    level:route==='RECLAIM'?sweep.hi:['DIRECT','BREAK_ONLY','UNCONFIRMED'].includes(route)?box.ceiling??null:null,
    ltb:typeof decision.ltbBroken==='boolean'?decision.ltbBroken:null,
    stopPct:decision.plan?.stopDistPct??null,bePct:decision.beTriggerSpotPct??null,
    tps:decision.tpsRatio??null,leverage:decision.leverage??null};
}
function observeDecision(result,stream){
  const row=result?.radarEntry, signal=result?.signal;
  if(!row)return null;
  const observed=capture({symbol:row.symbol,now:row.ts,stream,decision:row});
  const liquidationWave=row.structureAudit?.liquidationWave;
  if(liquidationWave?.mode==='CONTEXT_ONLY'&&liquidationWave.symbol===row.symbol&&liquidationWave.asOfMs===row.ts)observed.liquidationWave=liquidationWave;
  row.learningContext=observed;
  const r=signal?.signalAudit?.structureAudit?.legacyReceipt;
  if(['E1','E2','E3'].includes(signal?.strategyKey) && signal.strategyKey===row.strategyKey && signal.side==='LONG' && r?.kind==='PAPER_LEGACY_V14_INTRABAR' &&
      r.decidedMs===row.ts && r.symbol===row.symbol && r.tf===row.tf && r.setup===signal.strategyKey &&
      typeof r.eventId==='string' && r.eventId){
    signal.paperEntryContext={...observed,eventId:r.eventId,tf:r.tf,setup:r.setup,mode:'OBSERVATION_ONLY'};
  }
  return observed;
}
module.exports={capture,breakout,confirmed,observeDecision,microAcceptance};

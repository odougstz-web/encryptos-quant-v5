'use strict';
// Observations only. No scoring, shortlist mutation, veto, or execution API.
const {FRAMES}=require('./timeline-native-archive');
const TFS=Object.keys(FRAMES), MACRO=['15m','1h','4h'];
const CORE=['1m','5m','15m','1h','4h'],OPTIONAL=['1D','30m','1W'];
const MAX_AGE=120000, TRANSITION_AGE=300000;
const direction=n=>Number.isFinite(n)?n>0?'UP':n<0?'DOWN':'FLAT':null;
const ema=v=>['POSITIVE','NEGATIVE','NEUTRAL'].includes(v)?v:null;
const finite=n=>Number.isFinite(n)?n:null;
function fresh(native,asOf){
 return Number.isSafeInteger(asOf)&&native?.mode==='OBSERVED_NATIVE_CONTEXT'&&
   Number.isSafeInteger(native.sourceBatchMs)&&Number.isSafeInteger(native.observedAt)&&
   native.sourceBatchMs<=native.observedAt&&native.observedAt<=asOf&&
   asOf-native.sourceBatchMs<=MAX_AGE;
}
function observedOiWindow(last){
 const w=last?.oiWindow;
 if(w?.kind!=='NATIVE_PANEL_OI_OBSERVATION_WINDOW'||w.sourceBatchMs!==last?.sourceBatchMs||
    !Number.isSafeInteger(w.previousBatchMs)||!Number.isSafeInteger(w.sourceBatchMs)||
    w.gapMs!==w.sourceBatchMs-w.previousBatchMs||w.gapMs<240000||w.gapMs>360000||
    !['UP','DOWN','FLAT'].includes(w.direction)||!Number.isFinite(w.changePct)||w.direction!==direction(w.changePct))return null;
 return {kind:w.kind,previousBatchMs:w.previousBatchMs,sourceBatchMs:w.sourceBatchMs,gapMs:w.gapMs,
    direction:w.direction,changePct:w.changePct};
}
function summarizeFrame(tf,live,historical,asOf){
 const last=live&&Number.isSafeInteger(live.sourceBatchMs)&&Number.isSafeInteger(live.observedAt)&&
   live.sourceBatchMs<=live.observedAt&&live.observedAt<=asOf&&
   asOf-live.sourceBatchMs<=MAX_AGE?live:null;
 const hist=historical&&Number.isSafeInteger(historical.lastObservedAt)&&historical.lastObservedAt<=asOf?historical:null;
 const current=ema(last?.ema);
 const change=current&&Array.isArray(last?.recentEmaTransitions)?
   last.recentEmaTransitions.filter(e=>ema(e.from)&&ema(e.to)&&e.from!==e.to&&
   Number.isSafeInteger(e.at)&&Number.isSafeInteger(e.previousAt)&&e.previousAt<e.at&&
   e.at-e.previousAt<=MAX_AGE&&e.at<=last.sourceBatchMs&&asOf-e.at<=TRANSITION_AGE).sort((a,b)=>a.at-b.at).at(-1):null;
 const range=finite(last?.range), before=finite(last?.rangePrevious);
 return {liveStatus:last?'OBSERVED':'UNAVAILABLE',historicalStatus:hist?.status||'MISSING',
   historicalSamples:hist?.samples??0, historicalObservedAt:hist?.lastObservedAt??null,
   historicalEma:ema(hist?.ema),liveEma:current,
   emaTransition:change?.to===current?{from:change.from,to:change.to,at:change.at,previousAt:change.previousAt}:null,
   relativeBtc:direction(last?.expBtc),relativeBtcChange:direction(last?.expBtcDelta),
   oiChange:direction(last?.oiDelta),...(tf==='5m'?{oiWindow:observedOiWindow(last)}:{}),oiTrend:direction(last?.oiTrend),lsrTrend:direction(last?.lsrTrend),
   activity:direction(last?.tradesChange),rangeLevel:range,rangeTransition:range!==null&&before!==null&&range!==before?
     {from:before,to:range}:null};
}
function projectTimelineContext(native,history,asOf){
 const live=fresh(native,asOf)?native.frames:null;
 const frames=Object.fromEntries(TFS.map(tf=>[tf,summarizeFrame(tf,live?.[tf],history?.frames?.[tf],asOf)]));
 const micro=frames['1m'], continuation=frames['5m'];
 const confirmed=!!micro.emaTransition&&micro.liveEma==='POSITIVE'&&micro.emaTransition.to==='POSITIVE';
 const weakening=!!micro.emaTransition&&micro.liveEma==='NEGATIVE'&&micro.emaTransition.to==='NEGATIVE';
 const phase=micro.liveStatus!=='OBSERVED'?'UNAVAILABLE':
   confirmed&&micro.relativeBtc==='UP'?'REVERSAL_CONTEXT_UP':
   weakening&&micro.relativeBtc==='DOWN'?'REVERSAL_CONTEXT_DOWN':
   confirmed||weakening?'EMA_TRANSITION_ONLY':'MONITORING';
 return {mode:'CONTEXT_ONLY',phase,asOf,observedAt:live?native.observedAt:null,
   priority:{core:CORE,optional:OPTIONAL,observedCore:CORE.filter(tf=>frames[tf].liveStatus==='OBSERVED'),
     policy:'MACRO_CACHE_MICRO_REALTIME'},
   macro:{liveFrames:MACRO.filter(tf=>frames[tf].liveStatus==='OBSERVED'),
     historicalFrames:MACRO.filter(tf=>frames[tf].historicalSamples>0)},
   historicalCacheStatus:history?.cacheStatus??'UNAVAILABLE',
   microLead:'1m',continuationFrame:'5m',continuationEma:continuation.liveEma,frames};
}
function projectTimelineTop5(rows,coins,queue,asOf){
 return (rows||[]).slice(0,5).map(r=>{
   const symbol=typeof r==='string'?r:r?.symbol;
   return {symbol,...projectTimelineContext(coins?.[symbol]?.__timelineContext,queue.context(symbol,asOf),asOf)};
 });
}
function projectTimelineOpen(positions,coins,queue,asOf){
 const symbols=[...new Set(Object.values(positions||{}).filter(p=>['OPEN','CLOSING'].includes(p?.status)&&
   typeof p.symbol==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(p.symbol)).map(p=>p.symbol))];
 return symbols.map(symbol=>({symbol,...projectTimelineContext(coins?.[symbol]?.__timelineContext,queue.context(symbol,asOf),asOf)}));
}
function projectTimelinePanel(coins,queue,asOf){
 // Only the already-observed native export; no expanded discovery universe.
 return Object.keys(coins||{}).filter(symbol=>/^[A-Z0-9]{1,25}USDT$/.test(symbol)).slice(0,36)
   .map(symbol=>({symbol,...projectTimelineContext(coins[symbol]?.__timelineContext,queue.context(symbol,asOf),asOf)}));
}
module.exports={projectTimelineContext,projectTimelineTop5,projectTimelineOpen,projectTimelinePanel};

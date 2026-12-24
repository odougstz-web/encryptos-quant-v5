'use strict';
// Observational receipt derived from existing, native timeline snapshots only.
// No ranking/scoring/routing, clock reads, network, or execution API.
const {observePaperCorridor}=require('../js/strategy/shared-e123-decision');
const MAX_CONTEXT_AGE=120000,MAX_BOOK_AGE=75000;
const TFS=new Set(['1m','5m','15m']);
const ENTRY_SOURCES=new Set(['DIRECT_USD_M_WEBSOCKET','DIRECT_USD_M','RECOVERED_USD_M_CLOSED_WINDOW']);
const number=v=>Number.isFinite(v)?v:null;
const range=v=>Number.isInteger(v)&&v>=0&&v<=5?v:null;
const time=v=>Number.isSafeInteger(v)&&v>=0;
const knownSymbol=s=>typeof s==='string'&&/^[A-Z0-9]{1,25}USDT$/.test(s);
function freshFrame(context,tf,at,sourceScope){
  if(context?.mode!=='OBSERVED_NATIVE_CONTEXT'||!time(context.sourceBatchMs)||!time(context.observedAt) ||
     context.sourceBatchMs>sourceScope||context.sourceBatchMs>context.observedAt||
     context.observedAt>at||at-context.sourceBatchMs>MAX_CONTEXT_AGE)return null;
  const f=context.frames?.[tf];
  // Never combine different sample receipts, timeframes or future observations.
  return f&&f.sourceBatchMs===context.sourceBatchMs&&f.observedAt===context.observedAt?f:null;
}
function describeCorridor(symbol,side,entry,stop,liq,at){
  const unavailable=reason=>({status:'UNAVAILABLE',reason});
  if(!Number.isFinite(entry)||!Number.isFinite(stop)||entry<=0||stop<=0||((side==='LONG'?1:-1)*(entry-stop)<=0))
    return unavailable('PLANO_SEM_STOP_VALIDO');
  if(liq?.symbol!==symbol)return unavailable('BOOK_MESMO_SIMBOLO_INDISPONIVEL');
  if(!time(liq.bookAt)||liq.bookAt>at||at-liq.bookAt>MAX_BOOK_AGE)
    return unavailable('BOOK_INDISPONIVEL_OU_ANTIGO');
  if(liq.sources?.length!==1||liq.sources[0]!=='BINANCE_PERP')
    return unavailable('BOOK_CONTRATO_BINANCE_USDM_NAO_CONFIRMADO');
  // Use the actual receipt of the book, not the later analysis timestamp.
  // Reuse the existing firm/non-spoof wall evaluator, never its trading gate.
  const observed=observePaperCorridor({liq:{...liq,ts:liq.bookAt},side,entry,stop,nowMs:at});
  if(observed.status!=='OBSERVED')return unavailable(observed.reason);
  if(!observed.sameContract)return unavailable('PAREDE_MESMO_CONTRATO_NAO_CONFIRMADA');
  return {status:'OBSERVED',source:'BINANCE_USDM_FIRM_BOOK_WALL',bookAt:observed.bookAt,
    wallPrice:observed.wallPrice,roomPct:observed.roomPct,roomRR:observed.roomRR,
    sameContract:true,reference:'PLAN_BEFORE_EXECUTION'};
}
function entryProof(receipt,decision,symbol,side,tf,at,nativeInputs){
  // These fields attest only to the already-selected original route, not a
  // candle-close breakout, execution, profitability or a new entry permission.
  const valid=receipt?.kind==='PAPER_LEGACY_V14_INTRABAR'&&receipt.symbol===symbol&&receipt.side===side&&receipt.tf===tf&&
    ENTRY_SOURCES.has(receipt.source)&&['E1','E2','E3'].includes(receipt.setup)&&
    typeof receipt.eventId==='string'&&receipt.eventId.length>0&&receipt.eventId.length<=240&&
    receipt.decidedMs===at&&receipt.contextMs===nativeInputs?.asOfMs&&
    time(receipt.openMs)&&time(receipt.observedMs)&&time(receipt.scheduledCloseMs)&&
    receipt.openMs<=receipt.observedMs&&receipt.observedMs<=at&&at<receipt.scheduledCloseMs&&
    decision?.approved===true&&decision?.eventId===receipt.eventId&&decision.setup===receipt.setup;
  return valid?{status:'ORIGINAL_ROUTE_QUALIFIED',setup:receipt.setup,eventId:receipt.eventId,observedAt:receipt.observedMs}:
    {status:'NO_MATCHING_ORIGINAL_RECEIPT'};
}
function describeRangeLiquidityContext({symbol,side='LONG',tf,now,nativeInputs,timelineContext,entry,stop,liquidity,receipt,decision}={}){
  if(!knownSymbol(symbol)||!['LONG','SHORT'].includes(side)||!TFS.has(tf)||!time(now))return null;
  const sourceScope=time(nativeInputs?.asOfMs)&&nativeInputs.asOfMs<=now?nativeInputs.asOfMs:now;
  const chosen=freshFrame(timelineContext,tf,now,sourceScope),micro=freshFrame(timelineContext,'1m',now,sourceScope);
  const current=range(chosen?.range),priorTime=chosen?.previousBatchMs;
  const causalPrior=!!chosen&&time(priorTime)&&priorTime<chosen.sourceBatchMs&&
    chosen.gapMs===chosen.sourceBatchMs-priorTime&&chosen.gapMs<=MAX_CONTEXT_AGE;
  const previous=causalPrior?range(chosen.rangePrevious):null;
  const release=previous!==null&&current!==null?previous>=4&&current<=2:null;
  const flow={oiTrend:number(chosen?.oiTrend),lsrTrend:number(chosen?.lsrTrend),expBtc:number(chosen?.expBtc),
    tradesPerMinute1m:number(micro?.trades),supports:null};
  const sign=side==='LONG'?1:-1;
  if(flow.oiTrend!==null&&flow.lsrTrend!==null&&flow.expBtc!==null&&flow.tradesPerMinute1m!==null)
    flow.supports=flow.oiTrend>0&&sign*flow.lsrTrend<0&&sign*flow.expBtc>0&&flow.tradesPerMinute1m>=753;
  // A drop from 4/5 to 0–2 is merely a transition between observations.
  // Even a supported release does NOT assert an accepted breakout.
  const state=current===null?'UNAVAILABLE':release===true?'RANGE_RELEASE_OBSERVED':
    current>=4?'COMPRESSED_OBSERVED':'RANGE_OBSERVED';
  return {version:1,mode:'OBSERVATION_ONLY',source:'NATIVE_EASSETS_TIMELINE_AND_BINANCE_USDM_BOOK',
    symbol,side,tf,asOfMs:now,state,range:{current,previous,release,
      sourceBatchMs:chosen?.sourceBatchMs??null,previousBatchMs:causalPrior?priorTime:null},
    flow,activityTf:'1m',timing:entryProof(receipt,decision,symbol,side,tf,now,nativeInputs),
    corridor:describeCorridor(symbol,side,entry,stop,liquidity,now)};
}
module.exports={describeRangeLiquidityContext};

'use strict';
const {evaluateLegacyLongEntry,REFERENCE_COMMIT}=require('../js/strategy/legacy-paper-long-v14.cjs');
const {measuredTaker}=require('../js/strategy/shared-e123-decision.js');
const {validateTimelineIgnition}=require('./paper-timeline-ignition');
const KIND='PAPER_LEGACY_V14_INTRABAR';
const TYPES={E1_BOX_IGNITION:'E1',E2_RELOAD_INCUBATOR:'E2',E3_SWEEP_LTB:'E3'};
const BUCKET={E1:'E1_WAVE_START',E2:'E2_PULLBACK',E3:'E3_NEW_OPPORTUNITY'};
const PERIOD={'1m':60_000,'5m':300_000,'15m':900_000};
const SOURCES=new Set(['DIRECT_USD_M_WEBSOCKET','DIRECT_USD_M','RECOVERED_USD_M_CLOSED_WINDOW']);
const eventKey=(symbol,tf,openMs)=>['PAPER_SETUP',symbol,'LONG',tf,openMs/1000].join(':');
const maxAge=tf=>tf==='1m'?14000:38000;
const isTime=Number.isSafeInteger;

function observeLegacyPaper({candidate,symbol,tf,barInfo,features,rows,nativeInputs,source,failure,atMs,
    trendlines,c1h=[],c4h=[],higherLow4h=false,btcRows=[]}) {
  const result=(status,reason)=>({status,reason});
  const step=PERIOD[tf], live=barInfo?.liveBar, closed=barInfo?.closedBar;
  const fLive=features?.at(-1), fClosed=features?.at(-2);
  if (!step || failure || !SOURCES.has(source) || !isTime(atMs) || !live || !closed ||
      !Array.isArray(rows) || rows.length<45 || rows.at(-1)!==live || rows.at(-2)!==closed ||
      live.marketSource!=='BINANCE_USDM' || closed.marketSource!=='BINANCE_USDM' ||
      live.marketSymbol!==symbol || closed.marketSymbol!==symbol || live.marketTf!==tf || closed.marketTf!==tf ||
      live.marketOpenTimeMs!==Math.floor(atMs/step)*step ||
      live.marketCloseTimeMs!==live.marketOpenTimeMs+step-1 ||
      !isTime(live.marketObservedAtMs) || live.marketObservedAtMs<live.marketOpenTimeMs ||
      live.marketObservedAtMs>=live.marketCloseTimeMs || live.marketObservedAtMs>atMs ||
      atMs-live.marketObservedAtMs>maxAge(tf) || closed.marketCloseTimeMs!==live.marketOpenTimeMs-1 ||
      !measuredTaker(closed) || !fLive || !fClosed || fLive.time!==live.time || fClosed.time!==closed.time) {
    return result('DATA_UNAVAILABLE',failure||'LEGADO_V14_SEM_VELA_INTRABAR_E_FEATURES_USD_M');
  }
  // The current worker already checks the last 25 closes. All bars used by the
  // feature engine must also be the right contract, period and ordered.
  if (!rows.every((b,i)=>b.marketSource==='BINANCE_USDM' && b.marketSymbol===symbol && b.marketTf===tf &&
      b.marketOpenTimeMs===live.marketOpenTimeMs-(rows.length-1-i)*step &&
      b.marketCloseTimeMs===b.marketOpenTimeMs+step-1 &&
      isTime(b.marketObservedAtMs) && b.marketObservedAtMs<=atMs &&
      (i===rows.length-1 || b.marketObservedAtMs>b.marketCloseTimeMs))) {
    return result('DATA_UNAVAILABLE','LEGADO_V14_SEM_HISTORICO_PERPETUO_CONTINUO');
  }
  const ts=nativeInputs?.asOfMs;
  if (!candidate || candidate.symbol!==symbol || !isTime(ts) || ts<live.marketOpenTimeMs || ts>atMs || atMs-ts>120000)
    return result('DATA_UNAVAILABLE','LEGADO_V14_SNAPSHOT_EASSETS_FORA_DA_VELA');

  const ema21=barInfo.ema21;
  const boxHigh=Number(fClosed.decisionBoxHigh || barInfo.boxHigh12);
  const shelf=barInfo.shelfLow6;
  const low16=Math.min(...rows.slice(-17,-1).map(b=>b.low));
  const boxLow=(candidate.hasSolidCause || candidate.bucket==='E2_PULLBACK') && barInfo.ema9>=ema21*0.996
    ? Math.max(shelf,Math.min(ema21,Number(fClosed.decisionBoxLow||shelf)))
    : Number(fClosed.decisionBoxLow||low16);
  const atr=barInfo.atr14 || live.close*0.012;
  const dist=Number((Math.max(0,live.close-Math.max(boxLow,ema21))/Math.max(1e-9,atr)).toFixed(2));
  const maxDist=(candidate.accum?.hasHtfAccum?6.2:4.4)+(candidate.isBinanceAlpha?0.8:0);
  const shield=(barInfo.distEma29Pct>maxDist && dist>3.1) ? 'LEGADO_V14_ESTICADA_SEM_RETESTE' :
    barInfo.upperWickPct>44 && live.close<closed.close ? 'LEGADO_V14_PAVIO_DE_REJEICAO' : null;
  const ltb=(tape,period)=>{
    if (typeof trendlines!=='function' || tape.length<20 ||
        !tape.every(b=>b.marketSource==='BINANCE_USDM' && b.marketSymbol===symbol && b.marketTf===period)) return false;
    const r=trendlines(tape,period,{strictBacktest:true,legacyV14:true,nowSec:Math.floor(atMs/1000)});
    return Boolean(r?.brokenLtb||r?.ltb?.broken);
  };
  let eb=candidate.eb5;
  if(candidate.hasNullExp && btcRows.length>=20 &&
      btcRows.every(b=>b.marketSource==='BINANCE_USDM' && b.marketSymbol==='BTCUSDT' && b.marketTf===tf) &&
      btcRows.at(-1).time===live.time && isTime(btcRows.at(-1).marketObservedAtMs) &&
      atMs-btcRows.at(-1).marketObservedAtMs>=0 && atMs-btcRows.at(-1).marketObservedAtMs<=maxAge(tf)){
    const prev=rows.at(-5).close, btcPrev=btcRows.at(-5).close;
    eb=Number((((live.close-prev)/prev-(btcRows.at(-1).close-btcPrev)/btcPrev)*450).toFixed(1));
  }
  const buy=closed.observedBuyQuote || closed.volume*0.5; // v1.4 treated zero as neutral.
  const evaluated=evaluateLegacyLongEntry({
    side:'LONG',candidate,fClosed,fLive,closedBar:closed,liveBar:live,curPx:live.close,boxHigh,
    effDistBaseAtr:dist,closedTaker:Number((buy/Math.max(1e-9,closed.volume-buy)).toFixed(2)),
    ema21,distEma29Pct:barInfo.distEma29Pct,
    anyLtbBroken:ltb(rows,tf)||ltb(c1h,'1h')||ltb(c4h,'4h'),lowerWickPct:barInfo.lowerWickPct,
    plan4h:{hasHigherLow:higherLow4h},derivedEb:eb,
    hftJump:Math.max(candidate.tpsRatio,Number(fClosed.tpsJumpRatio||1),Number(fLive.tpsJumpRatio||1)),
    candleShieldVeto:shield
  });
  const setup=TYPES[evaluated.winner?.key];
  const data={asOfMs:ts, rangeLevel:nativeInputs?.frames?.[tf]?.range??null,
    emaTrend:nativeInputs?.frames?.[tf]?.ema??null, relativeBtc:eb,oiTrend:candidate.oiEff,
    taker:Number((buy/Math.max(1e-9,closed.volume-buy)).toFixed(2))};
  const base={...evaluated,symbol,tf,side:'LONG',setup,bucket:BUCKET[setup],data,dist};
  if (!evaluated.readyToEnter || !setup) return {...base,...result(
    evaluated.status==='NOT_COMPARABLE'?'DATA_UNAVAILABLE':'ANALYSIS_VETO',
    evaluated.reason||shield||'LEGADO_V14_GATILHO_NAO_CONFIRMADO')};
  return {...base,status:'OBSERVED',receipt:{
    kind:KIND,version:1,referenceCommit:REFERENCE_COMMIT,symbol,side:'LONG',tf,setup,source,
    openMs:live.marketOpenTimeMs,scheduledCloseMs:live.marketCloseTimeMs,
    observedMs:live.marketObservedAtMs,decidedMs:atMs,contextMs:ts,price:live.close,closed:false,
    eventId:[KIND,symbol,tf,setup,live.marketOpenTimeMs,live.marketObservedAtMs,live.close].join(':')
  }};
}

function validateLegacyPaper(receipt,{symbol,side,tf,setup,entry,stop,nowMs}={}){
  const reject=reason=>({ok:false,reason});
  const step=PERIOD[tf];
  if (!step || receipt?.kind!==KIND || receipt.version!==1 || receipt.referenceCommit!==REFERENCE_COMMIT ||
      receipt.closed!==false || receipt.symbol!==symbol || receipt.side!==side || side!=='LONG' ||
      receipt.tf!==tf || receipt.setup!==setup || !BUCKET[setup] || !SOURCES.has(receipt.source) ||
      !/^[A-Z0-9]{1,24}USDT$/.test(symbol||'') ||
      ![nowMs,receipt.openMs,receipt.observedMs,receipt.decidedMs,receipt.contextMs].every(isTime) ||
      receipt.openMs%step!==0 || receipt.scheduledCloseMs!==receipt.openMs+step-1 ||
      receipt.observedMs<receipt.openMs || receipt.decidedMs<receipt.observedMs ||
      receipt.contextMs<receipt.openMs || receipt.contextMs>receipt.decidedMs ||
      receipt.eventId!==[KIND,symbol,tf,setup,receipt.openMs,receipt.observedMs,receipt.price].join(':'))
    return reject('LEGADO_V14_RECIBO_DIVERGENTE');
  const fast=receipt.fastLtb;
  if(fast&&(tf!=='5m'||setup!=='E3'||fast.kind!=='LTB_5M_TETO_1M'||
      !isTime(fast.crossMs)||fast.crossMs%60000!==0||fast.expiresMs!==fast.crossMs+45000||
      fast.crossMs>receipt.decidedMs||!isTime(fast.ltbBreakMs)||fast.ltbBreakMs>=fast.crossMs||
      !Number.isFinite(fast.ceiling)||!(fast.ceiling>0&&fast.close1m>fast.ceiling&&entry>fast.ceiling)))
    return reject('PAPER_E3_TETO_1M_DIVERGENTE');
  if(fast&&Object.hasOwn(fast,'freezeMs')){
    const minuteOpen=fast.crossMs-60000;
    const maxFreeze=minuteOpen+(minuteOpen%300000===0?5000:0);
    if(!isTime(fast.freezeMs)||fast.freezeMs!==maxFreeze||!isTime(fast.ceilingObservedMs)||
      fast.ceilingObservedMs>maxFreeze||fast.ceilingObservedMs>=fast.crossMs)
      return reject('PAPER_E3_TETO_1M_SEM_PROVA_CAUSAL');
  }
  const ignition=receipt.timelineEntryAssist;
  if(ignition&&(fast||!validateTimelineIgnition(ignition,{symbol,tf,setup,entry,decidedMs:receipt.decidedMs,quoteAt:receipt.observedMs})))
    return reject('PAPER_TIMELINE_IGNITION_DIVERGENTE');
  const base=receipt.baseRecovery;
  if(base&&(base.kind!=='NEW_DEFENDED_BASE_1M'||![base.failedAt,base.baseAt,base.confirmedAt].every(isTime)||
      base.failedAt>base.baseAt||base.confirmedAt-base.baseAt<240000||base.confirmedAt>receipt.decidedMs||
      base.confirmedAt%60000!==0||!(base.defendedLow>0&&base.level>base.defendedLow&&entry>=base.level)))
    return reject('PAPER_RELOAD_BASE_1M_DIVERGENTE');
  const validBeforeMs=Math.min(receipt.scheduledCloseMs,receipt.observedMs+maxAge(tf)+1,receipt.contextMs+120001,fast?.expiresMs??Infinity,ignition?.expiresMs??Infinity,base?base.confirmedAt+60000:Infinity);
  if (nowMs<receipt.decidedMs || nowMs>=validBeforeMs) return reject('LEGADO_V14_INTRABAR_EXPIRADO');
  if (!Number.isFinite(entry)||entry<=0||entry!==receipt.price||!Number.isFinite(stop)||stop<=0||stop>=entry)
    return reject('LEGADO_V14_PLANO_DE_RISCO_INVALIDO');
  // Same canonical candle key as the closed route at the same instant,
  // regardless of which setup won or how often the live quote changed.
  return {ok:true,key:eventKey(symbol,tf,receipt.openMs),validBeforeMs};
}
module.exports={observeLegacyPaper,validateLegacyPaper};

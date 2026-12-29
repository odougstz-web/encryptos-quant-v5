'use strict';
// Observational lifecycle only. Force orders are sampled executed events;
// OI is net contracts, LSR is accounts ratio, neither proves causation.
const {confirmed}=require('./paper-agent-context');
const {projectTimelineContext}=require('./timeline-context-fusion');
const FRAME={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const positive=n=>Number.isFinite(n)&&n>0;
const sign=x=>Number.isFinite(x)?x>0?'UP':x<0?'DOWN':'FLAT':null;
function nativePositioning(pool,symbol,now,timeline){
 const separate=pool?.positioningLatest;
 const validSeparate=pool?.positioningStatus==='OBSERVED_NATIVE_POSITIONING'&&
  ['BINANCE_USDM_OI_CONTRACTS','BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR'].includes(separate?.source)&&
  separate?.tf==='15m'&&Number.isSafeInteger(separate?.start)&&separate.end-separate.start===900000&&separate.end%900000===0&&
  Number.isFinite(separate.deltaUnits)&&Number.isFinite(separate.oiDeltaPct);
 const current=validSeparate?separate:pool?.latest;
 const verified=pool?.symbol===symbol&&pool.source==='BINANCE_USDM'&&pool.model==='USDM_COHORT_V2'&&
  (validSeparate||pool.status==='ESTIMATED')&&Number.isSafeInteger(pool.generatedAt)&&pool.generatedAt<=now&&now-pool.generatedAt<=900000&&
  Number.isSafeInteger(current?.end)&&current.end<=pool.generatedAt&&now-current.end<1800000;
 // Complete positioning path from the existing liquidity collector, even
 // when visible depth/estimated zones are unavailable. Never guess missing
 // snapshots or read the just-started hour.
 const H=3600000,anchor=Math.floor((now-H)/H)*H;
 const path=pool?.positioningPath?.find?.(r=>r.end===anchor);
 const validPath=pool?.symbol===symbol&&pool.source==='BINANCE_USDM'&&pool.model==='USDM_COHORT_V2'&&
   pool.positioningPathStatus==='OBSERVED_NATIVE_HOURLY_PATH'&&Number.isSafeInteger(pool.generatedAt)&&
   pool.generatedAt<=now&&now-pool.generatedAt<=900000&&path?.points?.length===4&&
   path.points.every((p,i)=>p.at===anchor-[0,1,4,24][i]*H&&positive(p.oi)&&positive(p.lsr));
 const hourly=validPath?{source:'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR',symbol,asOfMs:now,
   end:anchor,points:path.points}:null;
 const frame=projectTimelineContext(timeline,null,now).frames['5m'];
 const previous=timeline?.frames?.['5m'];
 const validDelta=frame.liveStatus==='OBSERVED'&&Number.isFinite(previous?.gapMs)&&previous.gapMs>0&&previous.gapMs<=120000;
 return {...(hourly?{hourly}:{}),native:verified?{source:validSeparate?separate.source:'BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR',tf:'15m',end:current.end,
  oiDeltaUnits:Number.isFinite(current.deltaUnits)?current.deltaUnits:null,oiDeltaPct:Number.isFinite(current.oiDeltaPct)?current.oiDeltaPct:null,
  lsrDeltaPct:Number.isFinite(current.lsrDeltaPct)?current.lsrDeltaPct:null,lsr:Number.isFinite(current.lsr)?current.lsr:null}:null,
  eassets:{source:'EASSETS_OBSERVED_NOT_CONTRACT_UNITS',tf:'5m',oiChange:frame.oiWindow?.direction??null,
    oiWindow:frame.oiWindow??null,instantOiChange:validDelta?frame.oiChange:null,lsrTrend:frame.liveStatus==='OBSERVED'?frame.lsrTrend:null}};
}
function describeLiquidationWave({symbol,now,price,stream,observation,pool,timelineContext,wave}={}){
 const positioning=nativePositioning(pool,symbol,now,timelineContext);
 const native=positioning.native,oi=sign(native?.oiDeltaUnits)??positioning.eassets.oiChange;
 const lsr=sign(native?.lsrDeltaPct)??positioning.eassets.lsrTrend;
 const valid=observation?.source==='USD_M_FORCE_ORDER_SAMPLE'&&observation.symbol===symbol&&
  Number.isSafeInteger(observation.asOfMs)&&observation.asOfMs<=now&&now-observation.asOfMs<=15000&&
  Number.isSafeInteger(observation.connectedAt)&&observation.connectedAt<=observation.asOfMs;
 const at=valid?observation.asOfMs:now,start=at-300000;
 const get=(tf,t,n)=>confirmed(stream?.closedWindow?.(symbol,tf,n,t)||[],symbol,tf,t);
 // Freeze the structural references at the beginning of the event window:
 // no post-liquidation high is allowed to become its own "prior resistance".
 const five=get('5m',start,18),one=get('1m',now,3),last=one.at(-1),prev=one.at(-2);
 const typical=five.length>=5?five.map(b=>b.high-b.low).sort((a,b)=>a-b)[Math.floor(five.length/2)]:null;
 const regions=[];
 for(const tf of ['15m','1h','4h','5m']){
  const rows=tf==='5m'?five:get(tf,start,18);
  if(rows.length<8||!positive(typical))continue;
  for(const [side,name] of [['SHORT_LIQ','high'],['LONG_LIQ','low']]){
   const level=(name==='high'?Math.max:Math.min)(...rows.map(b=>b[name]));
   regions.push({tf,side,level,knownAt:rows.at(-1).marketCloseTimeMs+1,band:Math.max(typical*.25,level*.0005)});
  }
 }
 const events=valid?(observation.samples||[]).filter(e=>e.receivedAt<=at&&e.ts>=start&&e.ts>=observation.connectedAt&&e.ts<=at&&positive(e.price)&&positive(e.usd)):[];
 const hits=regions.flatMap(region=>{
  const matches=events.filter(e=>e.side===region.side&&e.ts>=region.knownAt&&Math.abs(e.price-region.level)<=region.band);
  if(!matches.length)return [];
  const usd=matches.reduce((n,e)=>n+e.usd,0);
  return [{...region,count:matches.length,sampledUsd:Math.round(usd),lastAt:Math.max(...matches.map(e=>e.ts)),held:region.side==='SHORT_LIQ'&&last?.close>=region.level&&price>=region.level}];
 }).sort((a,b)=>b.sampledUsd-a.sampledUsd);
 // Overlapping TF references must not double count the same force-order sample.
 const near=events.filter(e=>regions.some(r=>r.side===e.side&&e.ts>=r.knownAt&&Math.abs(r.level-e.price)<=r.band));
 const nearUsd=side=>Math.round(near.filter(e=>e.side===side).reduce((n,e)=>n+e.usd,0));
 const shortNear=nearUsd('SHORT_LIQ'),longNear=nearUsd('LONG_LIQ');
 const up=positive(price)&&last&&prev&&last.close>prev.close&&price>=prev.close;
 const m=wave?.frames||{},shortHeld=hits.some(h=>h.side==='SHORT_LIQ'&&h.held===true),
   accepted=Boolean(shortHeld||['ACCEPTED','DEFENDED_RETEST'].includes(m['5m']?.event));
 const structureFailed=Boolean(last&&hits.some(h=>h.side==='SHORT_LIQ'&&last.close<h.level&&price<h.level)&&
  m['1m']?.event==='INVALIDATION'&&['FALSE_BREAK','INVALIDATION'].includes(m['5m']?.event));
 let stage='MONITORING';
 if(!valid)stage='LIQUIDATIONS_UNAVAILABLE';
 else if(structureFailed&&shortNear>0)stage='REJECTION_AFTER_OBSERVED_SWEEP';
 else if(shortNear>0&&up&&shortHeld)stage='UPPER_SWEEP_OBSERVED_ACCEPTED';
 else if(shortNear>0&&!shortHeld)stage='SHORT_SWEEP_UNCONFIRMED';
 else if(up&&accepted&&oi==='UP'&&lsr==='DOWN')stage='NEW_FUEL_COMPATIBLE';
 else if(up&&oi==='DOWN')stage='PRICE_UP_OI_DOWN_CAUSE_UNVERIFIED';
 return {version:1,mode:'CONTEXT_ONLY',symbol,asOfMs:now,source:valid?observation.source:null,observedAt:valid?at:null,
  coverage:valid?observation.windows||[]:[],stage,priceUp:Boolean(up),accepted,positioning,
  nearShortUsd:valid&&regions.length?shortNear:null,nearLongUsd:valid&&regions.length?longNear:null,
  regionCount:regions.length,regions:hits.slice(0,4),notionalScale:five.length&&valid?{reference:'PRIOR_CLOSED_5M_QUOTE_VOLUME',value:five.at(-1).volume}:null};
}
function appendWaveCheckpoint(previous,context,openedAt){
 if(context?.mode!=='CONTEXT_ONLY'||!Number.isSafeInteger(openedAt)||context.asOfMs<openedAt)return null;
 const rows=Array.isArray(previous)?previous:[],elapsed=context.asOfMs-openedAt;
 const checkpoint=[5,15,30].find(n=>elapsed>=n*60000&&elapsed<(n+5)*60000);
 if(checkpoint&&rows.some(r=>r.checkpoint===checkpoint))return null;
 if(!checkpoint&&(elapsed<35*60000||rows.at(-1)?.stage===context.stage||context.asOfMs-(rows.at(-1)?.asOfMs||openedAt)<15*60000))return null;
 const row={...context,checkpoint:checkpoint||'REGIME_CHANGE'};
 return [...rows.filter(r=>typeof r.checkpoint==='number'),...rows.filter(r=>typeof r.checkpoint!=='number').slice(-4),row].slice(-8);
}
module.exports={describeLiquidationWave,nativePositioning,appendWaveCheckpoint};

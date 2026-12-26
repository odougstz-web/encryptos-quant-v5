'use strict';
// Temporal price-structure context only. Never declare hidden accumulation,
// liquidation or future direction from candles. No gate, score or sizing.
const {closed}=require('./paper-fractal');
const FRAMES=['15m','1h','4h','1d'];
const DOMINANT_DEPTH=Object.freeze({'1h':48,'4h':168,'1d':48});
const ALLOWED=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS',
 'BINANCE_USDM_PUBLIC_ARCHIVE_1H','BINANCE_USDM_PUBLIC_ARCHIVE_1H_AGGREGATE','BINANCE_USDM_FINAL_ALIGNED_AGGREGATE',
 'BINANCE_USDM_FINAL_5M_AGGREGATE','BINANCE_USDM_FINAL_15M_AGGREGATE']);
const pivots=(rows,key)=>{
 const sign=key==='low'?1:-1,found=[];
 for(let i=2;i<rows.length-2;i++){
  const value=rows[i][key];
  if([-2,-1,1,2].every(d=>sign*(rows[i+d][key]-value)>0))
   found.push({i,price:value,at:rows[i].marketOpenTimeMs,confirmedAt:rows[i+2].marketCloseTimeMs+1});
 }
 return found;
};
const receipt=p=>p?{price:p.price,at:p.at,confirmedAt:p.confirmedAt}:null;
const high=a=>Math.max(...a.map(b=>b.high)),low=a=>Math.min(...a.map(b=>b.low));
function describeCycle(rows){
 if(!Array.isArray(rows)||rows.length<12)return {state:'UNAVAILABLE',samples:rows?.length??0};
 const hs=pivots(rows,'high'),ls=pivots(rows,'low'),last=rows.at(-1);
 // A completed structural rising leg needs sequential higher highs AND
 // higher lows. Select the last such leg, not the largest hindsight move.
 let leg=null;
 for(let i=hs.length-1;i>=1;i--){
  const peak=hs[i],earlierPeak=hs[i-1],base=ls.filter(p=>p.i>earlierPeak.i&&p.i<peak.i).at(-1);
  const origin=ls.filter(p=>p.i<earlierPeak.i).at(-1);
  if(base&&origin&&peak.price>earlierPeak.price&&base.price>origin.price){leg={origin,earlierPeak,base,peak};break;}
 }
 const recent=rows.slice(-6),prior=rows.slice(-12,-6),ceiling=high(recent),floor=low(recent),width=ceiling-floor;
 const oldWidth=high(prior)-low(prior),compression=oldWidth>0?width/oldWidth:null;
 // Boundary visits are observations, not proof that traders are accumulating.
 const tolerance=width*.15;
 const visits=(k,level)=>recent.filter((b,i)=>Math.abs(b[k]-level)<=tolerance&&(i===0||Math.abs(recent[i-1][k]-level)>tolerance)).length;
 const upperVisits=visits('high',ceiling),lowerVisits=visits('low',floor);
 const compressed=compression!==null&&compression<1&&upperVisits>=2&&lowerVisits>=2;
 const range={floor,ceiling,widthPct:width/floor*100,compressionRatio:compression,upperVisits,lowerVisits,compressed};
 const result={state:'STRUCTURE_UNRESOLVED',samples:rows.length,lastClose:last.close,lastClosedAt:last.marketCloseTimeMs+1,range,
  latestHigh:receipt(hs.at(-1)),latestLow:receipt(ls.at(-1)),leg:null};
 if(!leg){
  // Initial movement may be real before any pivot can be confirmed. Keep
  // this separate from a claim of mature cycle/accumulation.
  const old=rows.slice(-7,-1),top=high(old),bottom=low(old);
  if(last.close>top)result.state='RANGE_UPPER_ACCEPTED';
  else if(last.close<bottom)result.state='RANGE_LOWER_LOST';
  else if(compressed)result.state='COMPRESSION_WATCH';
  return result;
 }
 const {origin,earlierPeak,base,peak}=leg;
 const after=rows.slice(peak.i+1),failed=after.find(b=>b.close<base.price);
 const postHigh=high(rows.slice(peak.i)),postLow=low(rows.slice(peak.i));
 result.leg={origin:receipt(origin),earlierPeak:receipt(earlierPeak),defendedFloor:receipt(base),peak:receipt(peak),
  movePct:(peak.price/origin.price-1)*100,highestSincePeak:Math.max(peak.price,postHigh),drawdownFromPeakPct:(last.close/Math.max(peak.price,postHigh)-1)*100,
  excursionLowAfterPeak:postLow,failedAt:failed?failed.marketCloseTimeMs+1:null};
 if(!failed){
  result.state=last.close>peak.price?'RENEWED_EXPANSION':
   after.some(b=>b.low<base.price)?'MATURE_SWEEP_FLOOR_HELD':compressed?'MATURE_COMPRESSION_FLOOR_HELD':'MATURE_PULLBACK_FLOOR_HELD';
  return result;
 }
 const afterFailure=rows.filter(b=>b.marketOpenTimeMs>failed.marketOpenTimeMs),lowAfter=low([failed,...afterFailure]);
 const lastBase=ls.filter(p=>p.at>=failed.marketOpenTimeMs).at(-1);
 const recovered=last.close>=base.price;
 const sustained=afterFailure.length>=2&&afterFailure.slice(-2).every(b=>b.close>=base.price);
 const newDefended=lastBase&&lastBase.price>lowAfter&&lastBase.price<last.close&&
  rows.slice(lastBase.i+1).every(b=>b.low>lastBase.price);
 const nadir=Math.min(failed.close,...afterFailure.map(b=>b.close));
 result.leg.lowAfterFailure=lowAfter;result.leg.recoveredFloor=recovered;
 result.leg.newDefendedLow=newDefended?receipt(lastBase):null;
 result.state=recovered?(sustained&&newDefended?(last.close>peak.price?'RENEWED_EXPANSION':'NEW_BASE_AFTER_FAILURE'):'RECLAIM_PENDING'):
  compressed?'POST_WAVE_COMPRESSION_WATCH':last.close>nadir?'POST_WAVE_REBOUND_UNRECLAIMED':'POST_WAVE_DECLINE';
 return result;
}
// Keep the existing 48-bar view intact for existing strategies. A separate
// longer, receipt-stamped view prevents the dominant cycle from disappearing
// when the recent pivot window rolls. Missing long history is not a veto.
function dominantImpulse(rows){
 // Earlier closed low must precede the peak candle. Never treat the high
 // and low of the same bar as an ordered move. This is a price receipt,
 // not a claim of actual liquidity remaining or future direction.
 if(rows.length<12)return null;
 let base=rows[0],best=null;
 for(const peak of rows.slice(1)){
  const gain=peak.high/base.low-1;
  if(gain>0&&(!best||gain>best.gain))best={base,peak,gain};
  if(peak.low<base.low)base=peak;
 }
 if(!best)return null;
 const post=rows.filter(b=>b.marketOpenTimeMs>best.peak.marketOpenTimeMs),last=rows.at(-1);
 const trough=post.length?Math.min(...post.map(b=>b.low)):null;
 return {base:best.base.low,baseAt:best.base.marketOpenTimeMs,peak:best.peak.high,peakAt:best.peak.marketOpenTimeMs,
  movePct:best.gain*100,lastClose:last.close,drawdownPct:(last.close/best.peak.high-1)*100,
  postPeakLow:trough,retracedPct:trough===null?null:(best.peak.high-trough)/(best.peak.high-best.base.low)*100};
}
function readDominantCycle(stream,symbol,now){
 const frames={};
 for(const [tf,required] of Object.entries(DOMINANT_DEPTH)){
  const rows=closed(stream,symbol,tf,now,required);
  const valid=rows.every(r=>ALLOWED.has(r.marketTransport))?rows:[];
  const frame=describeCycle(valid);
  frames[tf]={...frame,required,complete:valid.length===required,...(tf==='1d'?{dominantImpulse:dominantImpulse(valid)}:{})};
 }
 const ready=Object.values(frames).every(f=>f.complete);
 const post=new Set(['POST_WAVE_REBOUND_UNRECLAIMED','POST_WAVE_COMPRESSION_WATCH','POST_WAVE_DECLINE']);
 const both=post.has(frames['4h'].state)&&post.has(frames['1d'].state);
 return {version:1,symbol,asOfMs:now,ready,state:!ready?'DOMINANT_HISTORY_WARMING':both?'DOMINANT_CYCLE_DAMAGED':'DOMINANT_CONTEXT_READY',frames};
}
function readMacroCycle({stream,symbol,now,context,liquidationWave}={}){
 if(!Number.isSafeInteger(now)||typeof symbol!=='string')return null;
 const frames={};
 for(const tf of FRAMES){
  const data=closed(stream,symbol,tf,now);
  // Restrict to known native lineage; do not invent transport if a source is missing.
  const valid=data.every(r=>ALLOWED.has(r.marketTransport))?data:[];
  frames[tf]=describeCycle(valid);
 }
 const post=new Set(['POST_WAVE_REBOUND_UNRECLAIMED','POST_WAVE_COMPRESSION_WATCH','POST_WAVE_DECLINE']);
 const mature=new Set(['MATURE_SWEEP_FLOOR_HELD','MATURE_COMPRESSION_FLOOR_HELD','MATURE_PULLBACK_FLOOR_HELD','RENEWED_EXPANSION']);
 const macro=['1d','4h','1h'];
 const states=macro.map(tf=>frames[tf].state);
 const failureFrames=macro.filter(tf=>post.has(frames[tf].state));
 const matureFrames=macro.filter(tf=>mature.has(frames[tf].state));
 const baseFrames=macro.filter(tf=>['COMPRESSION_WATCH','POST_WAVE_COMPRESSION_WATCH','RECLAIM_PENDING','NEW_BASE_AFTER_FAILURE','MATURE_COMPRESSION_FLOOR_HELD'].includes(frames[tf].state));
 const localExpansion=['RENEWED_EXPANSION','RANGE_UPPER_ACCEPTED','NEW_BASE_AFTER_FAILURE'].includes(frames['15m'].state);
 const hourlyPartial=frames['1h'].state==='UNAVAILABLE'&&frames['4h'].state==='UNAVAILABLE';
 const state=states.every(x=>x==='UNAVAILABLE')?'MACRO_UNAVAILABLE':
  failureFrames.length&&matureFrames.length?'TIMEFRAME_CONFLICT':
  failureFrames.length&&localExpansion?'LOCAL_EXPANSION_IN_DAMAGED_MACRO':
  failureFrames.length?'PRIOR_WAVE_DAMAGE':matureFrames.length?'MATURE_WAVE_INTACT':
  baseFrames.length?'BASE_FORMATION_WATCH':hourlyPartial?'MACRO_HOURLY_UNAVAILABLE':
  states.includes('RANGE_UPPER_ACCEPTED')?'RANGE_ACCEPTANCE_WATCH':'NO_CONFIRMED_PRIOR_CYCLE';
 const aligned=context?.asOfMs===now?context:null;
 const liq=liquidationWave?.symbol===symbol&&liquidationWave?.asOfMs===now?liquidationWave:null;
 return {version:1,mode:'SHADOW_ONLY',symbol,asOfMs:now,state,frames,failureFrames,matureFrames,baseFrames,
  missingFrames:FRAMES.filter(tf=>frames[tf].state==='UNAVAILABLE'),localExpansion,dominant:readDominantCycle(stream,symbol,now),microState:aligned?.structure?.['1m']??null,
  positioning:liq?.positioning??null,liquidationAccepted:liq?.accepted??null,liquidationStage:liq?.stage??null};
}
module.exports={describeCycle,readMacroCycle,readDominantCycle,DOMINANT_DEPTH};

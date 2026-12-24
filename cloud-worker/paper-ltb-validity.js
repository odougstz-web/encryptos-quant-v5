'use strict';
// PAPER only: a macro breakout is context, not indefinite proof of a NEW wave.
// Evaluate final native 1m/5m bars using the same causal pivot geometry as the chart.
const {confirmed}=require('./paper-agent-context');
const {computeAutoTrendlines}=require('../js/market/trendlines-ltb');
const {eventAt}=require('../js/strategy/wyckoff-candle-events');
const {invalidationFor}=require('./paper-wave-memory');
const STEP={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const WAIT='PAPER_E3_AGUARDA_NOVA_BASE_ESTRUTURAL';
const WAIT_PULLBACK='PAPER_E2_AGUARDA_RELOAD_OU_NOVA_ONDA';
const WAIT_SWEEP='PAPER_STOP_SWEEP_AGUARDA_RESISTENCIA_1M';
function lineEvidence(line,tf,now){
 if(!STEP[tf]||!line||!(line.t2>line.t1)||!Number.isFinite(line.p1)||!Number.isFinite(line.p2))return null;
 const projected=line.p1+(line.p2-line.p1)/(line.t2-line.t1)*(Math.floor(now/STEP[tf])*STEP[tf]/1000-line.t1);
 if(!(projected>0))return null;
 const breakMs=line.broken&&line.breakTime>0?line.breakTime*1000+STEP[tf]:null;
 return {id:line.id,tf,pivots:[{at:line.t1*1000,price:line.p1},{at:line.t2*1000,price:line.p2}],touches:line.touches,
  projected,breakMs,breakPrice:line.breakLinePrice||null};
}
function frameEvidence(rows,tf,now){
 if(rows.length<30)return null;
 const pack=computeAutoTrendlines(rows,tf,{strictBacktest:false,maxEvalIdx:rows.length-1});
 return {count:rows.length,lastClose:rows.at(-1).close,lastCloseMs:rows.at(-1).marketCloseTimeMs+1,
   activeLtb:lineEvidence(pack.activeLtb,tf,now),activeLta:lineEvidence(pack.activeLta,tf,now),lostLta:lineEvidence(pack.brokenLta,tf,now)};
}
function readLocalInvalidation({symbol,now,price,stream,entryRows,entryTf}){
 const get=tf=>confirmed(tf==='5m'&&entryTf==='5m'?entryRows:stream?.closedWindow?.(symbol,tf,144,now)||[],symbol,tf,now).slice(-144);
 const one=frameEvidence(get('1m'),'1m',now),five=frameEvidence(get('5m'),'5m',now);
 const outcome={version:1,asOfMs:now,price,one,five,state:'UNAVAILABLE'};
 const below=(f,l)=>Boolean(f&&l&&price<l.projected&&f.lastClose<l.projected);
 const obstruction=[one,five].filter(f=>below(f,f?.activeLtb)).map(f=>f.activeLtb);
 outcome.obstruction=obstruction;
 if(!one||!five||!(price>0))return outcome;
 const lost=(f,maxAge)=>below(f,f.lostLta)&&f.lostLta.breakMs<=now&&now-f.lostLta.breakMs<=(maxAge+1)*STEP[f.lostLta.tf];
 // A genuine loss on 5m, or a fresh 1m loss within damaged 5m structure.
 // A lonely 1m LTA break during a healthy 5m wave is NOT a failure.
 const fiveLost=lost(five,3);
 const microLost=lost(one,6);
 const fiveResistance=below(five,five.activeLtb);
 const newFiveBase=five.activeLta&&five.activeLta.pivots[1].at>=five.lostLta?.breakMs&&
   price>=five.activeLta.projected&&five.lastClose>=five.activeLta.projected;
 const olderFiveLoss=below(five,five.lostLta)&&!newFiveBase;
 // A supported 5m pullback is not a loss of the whole root. A fresh
 // confirmed 5m break itself still takes precedence over this observation.
 const fiveBaseIntact=Boolean(five.activeLta&&price>=five.activeLta.projected&&
   five.lastClose>=five.activeLta.projected&&(!five.lostLta||newFiveBase));
 outcome.fiveLossRecent=Boolean(fiveLost);
 outcome.fiveBaseIntact=fiveBaseIntact;
 const localResistance=below(one,one.activeLtb);
 // Restoration of the actual current resistance on a final 1m close
 // (and current quote above it) immediately releases the condition.
 if(!localResistance||!(fiveLost||microLost&&(fiveResistance||olderFiveLoss)))return {...outcome,state:'STRUCTURE_NOT_INVALIDATED'};
 const failedAt=Math.max(fiveLost?five.lostLta.breakMs:0,microLost?one.lostLta.breakMs:0);
 return {...outcome,state:'LOCAL_STRUCTURE_INVALIDATED',failedAt};
}
function refineTrendlinePack(pack,tf,local,now,{pullbackTransition=false,invalidatedProofs=null}={}){
 const localFailed=local?.state==='LOCAL_STRUCTURE_INVALIDATED'&&!(local.fiveBaseIntact===true&&local.fiveLossRecent!==true);
 const pullbackObstructed=pullbackTransition&&local?.one&&local?.five&&local.obstruction?.length>0;
 if(!pack||(!localFailed&&!pullbackObstructed&&!invalidatedProofs))return {pack,removed:null};
 const old=pack.brokenLtb||(pack.ltb?.broken?pack.ltb:null);
 const proof=lineEvidence(old,tf,now);
 // A fresh break after the local failure is different evidence. An old
 // breakout on another TF cannot authorize a long against the local failure.
 if(!proof?.breakMs)return {pack,removed:null};
 const age=Math.floor(now/STEP[tf])-Math.floor(proof.breakMs/STEP[tf]);
 const invalidated=localFailed&&(proof.breakMs<local.failedAt||proof.breakMs>now);
 const stalePullback=pullbackObstructed&&(age>1||proof.breakMs>now);
 const dead=invalidationFor(proof,invalidatedProofs,now);
 if(!invalidated&&!stalePullback&&!dead)return {pack,removed:null};
 return {pack:{...pack,brokenLtb:null,ltb:pack.ltb?.broken?(pack.activeLtb||null):pack.ltb},
   removed:{...proof,age,reason:dead?'STOP_LOSS_INVALIDATED_PROOF':invalidated?'LOCAL_STRUCTURE_INVALIDATED':'PULLBACK_OBSTRUCTED_OLD_PROOF',...(dead?{priorStopClosedAt:dead.closedAt,priorStopPositionId:dead.positionId}:{})}};
}
function confirmedIndependentSpring({symbol,now,price,stream,entryRows,entryTf}){
 for(const tf of ['1m','5m']){
   const bars=confirmed(tf==='5m'&&entryTf==='5m'?entryRows:stream?.closedWindow?.(symbol,tf,30,now)||[],symbol,tf,now);
   for(let i=bars.length-2;i>=Math.max(18,bars.length-8);i--){
     const e=eventAt(bars,i,18);
     if(e?.type!=='SPRING')continue;
     const later=bars.slice(i+1);
     if(later.some(b=>b.low<=e.low)||price<=e.high||bars.at(-1).close<=e.high)continue;
     const accepted=later.find(b=>b.close>e.high&&b.close>b.open);
     if(accepted)return {tf,level:e.high,defendedLow:e.low,springAt:bars[i].marketCloseTimeMs+1,confirmedAt:accepted.marketCloseTimeMs+1};
   }
 }
 return null;
}
function confirmedDefendedNewBase(reentry,symbol,now,price){
 return Boolean(reentry?.kind==='HARD_STOP'&&reentry.status==='READY'&&reentry.route==='STOP_NEW_DEFENDED_BASE'&&
   reentry.newWave===true&&reentry.symbol===symbol&&typeof reentry.sourcePositionId==='string'&&reentry.sourcePositionId.length>0&&
   Number.isSafeInteger(reentry.confirmedMs)&&Number.isSafeInteger(reentry.closedMs)&&
   reentry.closedMs<reentry.confirmedMs&&reentry.confirmedMs<=now&&now-reentry.confirmedMs<=180000&&
   reentry.structuralStop>0&&reentry.structuralStop<reentry.defendedLow&&reentry.defendedLow<reentry.reclaimHigh&&price>=reentry.reclaimHigh);
}
module.exports={confirmedDefendedNewBase,readLocalInvalidation,refineTrendlinePack,frameEvidence,lineEvidence,confirmedIndependentSpring,WAIT,WAIT_PULLBACK,WAIT_SWEEP};

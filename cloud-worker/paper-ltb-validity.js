'use strict';
// PAPER only: a macro breakout is context, not indefinite proof of a NEW wave.
// Evaluate final native 1m/5m bars using the same causal pivot geometry as the chart.
const {confirmed}=require('./paper-agent-context');
const {computeAutoTrendlines}=require('../js/market/trendlines-ltb');
const STEP={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const WAIT='PAPER_E3_AGUARDA_NOVA_BASE_ESTRUTURAL';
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
 if(!one||!five||!(price>0))return outcome;
 const below=(f,l)=>l&&price<l.projected&&f.lastClose<l.projected;
 const lost=(f,maxAge)=>below(f,f.lostLta)&&f.lostLta.breakMs<=now&&now-f.lostLta.breakMs<=(maxAge+1)*STEP[f.lostLta.tf];
 // A genuine loss on 5m, or a fresh 1m loss within damaged 5m structure.
 // A lonely 1m LTA break during a healthy 5m wave is NOT a failure.
 const fiveLost=lost(five,3);
 const microLost=lost(one,6);
 const fiveResistance=below(five,five.activeLtb);
 const newFiveBase=five.activeLta&&five.activeLta.pivots[1].at>=five.lostLta?.breakMs&&
   price>=five.activeLta.projected&&five.lastClose>=five.activeLta.projected;
 const olderFiveLoss=below(five,five.lostLta)&&!newFiveBase;
 const localResistance=below(one,one.activeLtb);
 // Restoration of the actual current resistance on a final 1m close
 // (and current quote above it) immediately releases the condition.
 if(!localResistance||!(fiveLost||microLost&&(fiveResistance||olderFiveLoss)))return {...outcome,state:'STRUCTURE_NOT_INVALIDATED'};
 const failedAt=Math.max(fiveLost?five.lostLta.breakMs:0,microLost?one.lostLta.breakMs:0);
 return {...outcome,state:'LOCAL_STRUCTURE_INVALIDATED',failedAt};
}
function refineTrendlinePack(pack,tf,local,now){
 if(!pack||local?.state!=='LOCAL_STRUCTURE_INVALIDATED')return {pack,removed:null};
 const old=pack.brokenLtb||(pack.ltb?.broken?pack.ltb:null);
 const proof=lineEvidence(old,tf,now);
 // A fresh break after the local failure is different evidence. An old
 // breakout on another TF cannot authorize a long against the local failure.
 if(!proof?.breakMs||(proof.breakMs>=local.failedAt&&proof.breakMs<=now))return {pack,removed:null};
 return {pack:{...pack,brokenLtb:null,ltb:pack.ltb?.broken?(pack.activeLtb||null):pack.ltb},removed:proof};
}
module.exports={readLocalInvalidation,refineTrendlinePack,frameEvidence,lineEvidence,WAIT};

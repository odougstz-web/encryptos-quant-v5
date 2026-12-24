'use strict';
// The canonical close journal is the durable memory; no separate DB write.
// Only a known, actually used LTB proof followed by a real hard PAPER stop
// can invalidate that proof. Symbol, age or a 0x0 alone are never vetoes.
const STEP={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const MAX_AGE=6*86400000;
function proofKey(p){
 if(!STEP[p?.tf]||!Number.isSafeInteger(p.breakMs)||!Array.isArray(p.pivots)||p.pivots.length!==2)return null;
 const a=p.pivots[0]?.at,b=p.pivots[1]?.at;
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a>=b||b>=p.breakMs)return null;
 return [p.tf,a,b,p.breakMs].join(':');
}
function claimedProof(proofs,tf){
 return ['4h','1h',tf].map(t=>proofs?.[t]).find(p=>proofKey(p))||null;
}
function ageOf(p,now){
 return proofKey(p)?Math.floor(now/STEP[p.tf])-Math.floor(p.breakMs/STEP[p.tf]):null;
}
function indexInvalidatedWaves(positions,now){
 const result={};
 for(const pos of Object.values(positions||{})){
  const receipt=pos?.closeRecord?.snapshot?.legacyPaperReceipt;
  const proof=receipt?.ltbProof;
  const key=proofKey(proof);
  if(pos?.status!=='CLOSED'||pos.source!=='PAPER_CLOUD'||pos.side!=='LONG'||pos.closeRecord?.reason!=='STOP LOSS'||
     receipt?.kind!=='PAPER_LEGACY_V14_INTRABAR'||receipt?.setup!=='E3'||receipt.symbol!==pos.symbol||
     !key||!Number.isSafeInteger(pos.closedAt)||!(proof.breakMs<=receipt.decidedMs&&receipt.decidedMs<=pos.closedAt&&pos.closedAt<=now)||
     now-pos.closedAt>MAX_AGE||now-proof.breakMs>MAX_AGE)continue;
  const by=result[pos.symbol]||=(Object.create(null));
  if(!by[key]||by[key].closedAt<pos.closedAt)by[key]={proof,closedAt:pos.closedAt,positionId:pos.id};
 }
 return result;
}
function invalidationFor(proof,dead,now){
 const key=proofKey(proof),hit=key&&dead?.[key],age=ageOf(proof,now);
 return hit&&hit.closedAt<=now&&age>1?{...hit,age}:null;
}
module.exports={proofKey,claimedProof,ageOf,indexInvalidatedWaves,invalidationFor};

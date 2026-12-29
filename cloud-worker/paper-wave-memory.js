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
// Track the first *executed* use of a resolved native LTB in the canonical
// session, even after a hard stop, 0x0, new setup label or worker rotation.
// This is identity, not an admission rule. A different proof is not by
// itself a different market wave. The paid parent is tracked separately.
function indexWaveOrigins(positions,session,now){
 const out=Object.create(null);
 if(typeof session!=='string'||!Number.isSafeInteger(now))return out;
 for(const p of Object.values(positions||{})){
  const s=p?.closeRecord?.snapshot||p?.snapshot,r=s?.legacyPaperReceipt;
  if(p?.paperSessionId!==session||p.source!=='PAPER_CLOUD'||p.side!=='LONG'||!['OPEN','CLOSED'].includes(p.status)||
     r?.symbol!==p.symbol||!Number.isSafeInteger(r.decidedMs)||r.decidedMs>now||!Number.isFinite(p.entry)||p.entry<=0)continue;
  const proof=r.ltbProof||r.ltbContextProof,key=proofKey(proof);
  if(!key||proof.breakMs>r.decidedMs)continue;
  const by=out[p.symbol]??=Object.create(null),a=by[key];
  const row={positionId:p.id,at:r.decidedMs,entry:p.entry,setup:r.setup};
  if(!a)by[key]={first:row,last:row,count:1};
  else {a.count++;if(row.at<a.first.at)a.first=row;if(row.at>a.last.at)a.last=row;}
 }
 return out;
}
function observeWaveIdentity({symbol,setup,now,price,receipt,origins,paidWave,liquidation}={}){
 if(!['E1','E2','E3'].includes(setup)||!Number.isSafeInteger(now)||!Number.isFinite(price)||price<=0)return null;
 const proof=receipt?.symbol===symbol&&receipt.decidedMs===now?(receipt.ltbProof||receipt.ltbContextProof):null;
 const key=proofKey(proof),known=key?origins?.[key]:null;
 const root=known?.first?.at<now?known.first:null;
 const parent=paidWave?.symbol===symbol&&paidWave.asOfMs===now&&['PAID_WAVE_BELOW_LEADER','PAID_WAVE_TRACKING','NEW_LEG_EVIDENCE'].includes(paidWave.state)&&Number.isFinite(paidWave.leader)?paidWave:null;
 const paid=parent?.state==='PAID_WAVE_BELOW_LEADER'&&parent.leader>price?parent:null;
 const liq=liquidation?.symbol===symbol&&liquidation.asOfMs===now?liquidation:null;
 const held=(liq?.regions||[]).filter(r=>r.side==='SHORT_LIQ'&&r.held===true&&Number.isFinite(r.level)&&r.level>0&&
    Number.isSafeInteger(r.knownAt)&&Number.isSafeInteger(r.lastAt)&&r.knownAt<=r.lastAt&&r.lastAt<=now&&price>=r.level);
 const observed=liq?.stage==='UPPER_SWEEP_OBSERVED_ACCEPTED'&&liq.nearShortUsd>0&&held.length>0;
 const coverage=liq?.coverage?.find(r=>r.minutes===15)?.coverageSec;
 const scope=observed?(parent?(held.some(r=>r.level>=parent.leader)?'PARENT_SWEEP_HELD':'LOCAL_SWEEP_HELD'):'SWEEP_HELD_PARENT_UNKNOWN'):
   liq?.nearShortUsd>0?'SAMPLED_SHORT_NOT_HELD':liq?.stage==='NEW_FUEL_COMPATIBLE'?'NEW_FUEL_COMPATIBLE':
   liq?.accepted===true?'STRUCTURAL_ACCEPTANCE_ONLY':
   liq?.source==='USD_M_FORCE_ORDER_SAMPLE'?'NO_MATCHED_SWEEP':'LIQUIDITY_UNAVAILABLE';
 return {version:1,mode:'SHADOW_ONLY',symbol,setup,asOfMs:now,
  state:paid?'SAME_PAID_PARENT':root?'REUSED_EXECUTED_PROOF':key?'PROOF_NOT_EXECUTED_IN_SESSION':'NO_NATIVE_LTB_IDENTITY',
  ...(key?{proofKey:key,breakMs:proof.breakMs}:{}),
  ...(root?{originPositionId:root.positionId,originAt:root.at,originEntry:root.entry,previousUses:known.count}:{}),
  ...(parent?{parentPositionId:parent.rootPositionId||parent.anchorPositionId,parentLeader:parent.leader}:{}),
  liquidityScope:scope,...(Number.isFinite(coverage)?{liquidationCoverageSec:coverage}:{}),
  ...(Number.isFinite(liq?.nearShortUsd)?{nearShortUsd:liq.nearShortUsd}:{}),
  ...(held.length?{heldShortLevel:Math.max(...held.map(r=>r.level))}:{})};
}
module.exports={proofKey,claimedProof,ageOf,indexInvalidatedWaves,invalidationFor,indexWaveOrigins,observeWaveIdentity};

'use strict';
// Observational continuity, never a second strategy or a cooldown. Build
// from the canonical close records already read by the worker.
const {confirmed}=require('./paper-agent-context');
const TTL=6*3600000,STEP=300000,MAX=4;
const positive=n=>Number.isFinite(n)&&n>0;
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_:-]{1,100}$/.test(s);
function compactClose(row,session,now,ttl=TTL){
 const c=row?.closeRecord,s=c?.snapshot,at=row?.closedAt;
 if(row?.status!=='CLOSED'||row.source!=='PAPER_CLOUD'||row.side!=='LONG'||row.paperSessionId!==session||
   !validId(row.id)||!(/^[A-Z0-9]{1,25}USDT$/.test(row.symbol))||s?.id!==row.id||s.symbol!==row.symbol||
   !Number.isSafeInteger(at)||at>now||now-at>=ttl||![s.entry,s.initialStop,c.exit].every(positive)||
   s.initialStop>=s.entry||!Number.isFinite(c.netUsd))return null;
 const t=s.structuralSurf;
 const exitFloor=['15m','1h'].includes(t?.tf)&&positive(t.pivot)&&Number.isSafeInteger(t.confirmedAt)&&t.confirmedAt<=at?t.pivot:null;
 const openedMs=Number.isSafeInteger(row.openedAt)&&row.openedAt>1000000000000&&row.openedAt<=at?row.openedAt:Number.isSafeInteger(s.openedSec)&&s.openedSec>0?s.openedSec*1000:null;
 // The new E1/E2 observation is for audits only. Preserve the precise
 // original decision box used by admission before this instrumentation.
 const box=(s.strategyKey==='E1'||s.strategyKey==='E2'?null:s.paperEntryContext?.box)||s.decisionContract?.structureAudit?.microGate?.box;
 const mfe=s.maxFavorablePct??s.mfePct;
 return {positionId:row.id,symbol:row.symbol,closedMs:at,openedMs,entry:s.entry,initialStop:s.initialStop,exit:c.exit,
  ...(Number.isFinite(mfe)&&mfe>=0?{mfeReceiptPct:mfe}:{}),...(positive(box?.floor)&&positive(box?.ceiling)&&box.floor<box.ceiling?{entryBox:{floor:box.floor,ceiling:box.ceiling}}:{}),
  reason:c.reason,netUsd:c.netUsd,setup:['E1','E2','E3'].includes(s.strategyKey)?s.strategyKey:null,exitFloor,exitTf:exitFloor?t.tf:null,partialStage:Number(s.partialStage)||0};
}
function indexRecentEpisodes(positions,session,now,ttl=TTL){
 const by={};if(typeof session!=='string'||!Number.isSafeInteger(now))return by;
 for(const p of Object.values(positions||{})){
  const r=compactClose(p,session,now,ttl);if(!r)continue;
  const a=by[r.symbol]??=[];a.push(r);a.sort((x,y)=>y.closedMs-x.closedMs);if(a.length>MAX)a.length=MAX;
 }
 return by;
}
function appendRecentEpisode(previous,next){
 const rows=(Array.isArray(previous)?previous:[]).filter(x=>!next||x.positionId!==next.positionId);
 if(next)rows.push(next);
 return rows.sort((a,b)=>b.closedMs-a.closedMs).slice(0,MAX);
}
function inspectFloor(stream,symbol,prior,now){
 const end=Math.floor(now/STEP)*STEP,first=Math.ceil(prior.closedMs/STEP)*STEP;
 if(first>=end)return {state:'WAIT_POST_EXIT_CLOSED_5M',first,through:end};
 const rows=confirmed(stream?.closedWindow?.(symbol,'5m',80,now)||[],symbol,'5m',now);
 const map=new Map(rows.map(b=>[b.marketOpenTimeMs,b]));
 let peak=prior.exit,min=null,touchedExit=false;
 if(prior.closedMs%STEP){
  const exitBar=map.get(first-STEP);
  if(!exitBar||exitBar.low<=prior.initialStop)touchedExit=true;
 }
 for(let t=first;t<end;t+=STEP){
  const b=map.get(t);
  if(!b)return {state:'HISTORY_GAP',first,through:t};
  if(b.low<=prior.initialStop)return {state:'ORIGINAL_FLOOR_LOST',first,through:t+STEP,touchedAt:t+STEP};
  peak=Math.max(peak,b.high);min=Math.min(min??Infinity,b.low);
 }
 return {state:touchedExit?'EXIT_BAR_UNCERTAIN':'ORIGINAL_FLOOR_HELD_CLOSED',first,through:end,peak,min};
}
function observeEpisode({symbol,now,price,previous,stream,context,micro,reentry,ltbValidity}={}){
 if(!Number.isSafeInteger(now)||!positive(price))return null;
 const recent=(Array.isArray(previous)?previous:[]).filter(x=>x.symbol===symbol&&x.closedMs<=now&&now-x.closedMs<TTL);
 const prior=recent[0];if(!prior)return null;
 // Earliest protected/paid exit since the most recent actual initial stop.
 // Do not assume continuity through an intervening hard stop.
 const candidates=[];
 for(const r of recent){if(r.reason==='STOP LOSS')break;if(r.netUsd>=-.005)candidates.push(r);}
 const anchor=candidates.at(-1)||prior;
 const floor=inspectFloor(stream,symbol,anchor,now);
 const fresh=reentry?.sourcePositionId===prior.positionId&&reentry.status==='READY'&&
  reentry.route==='STOP_NEW_DEFENDED_BASE'&&reentry.newWave===true&&Number.isSafeInteger(reentry.confirmedMs)&&
  reentry.confirmedMs>prior.closedMs&&reentry.confirmedMs<=now;
 const independent=ltbValidity?.state==='VERIFIED_INDEPENDENT_RECOVERY'&&ltbValidity?.independentRecovery?.confirmedAt>prior.closedMs&&ltbValidity.independentRecovery.confirmedAt<=now;
 const st=context?.symbol&&context.symbol!==symbol?null:context?.asOfMs===now?context.structure:null;
 const contradiction=st?.['1m']==='INVALIDATION'&&st?.['4h']==='FALSE_BREAK'&&micro?.independent!==true;
 const microRejection=st?.['1m']==='FALSE_BREAK'&&micro?.independent!==true;
 const missing=!st||st['1m']==='UNAVAILABLE'||st['4h']==='UNAVAILABLE';
 const label=fresh||independent?'FRESH_BASE_PROVEN':contradiction?'REPEAT_MACRO_MICRO_REJECTION':
   microRejection?'REPEAT_MICRO_REJECTION':missing?'REPEAT_CONTEXT_UNAVAILABLE':
   floor.state==='ORIGINAL_FLOOR_LOST'?'PRIOR_FLOOR_LOST_AWAIT_PROOF':
   floor.state==='ORIGINAL_FLOOR_HELD_CLOSED'?'PRIOR_FLOOR_HELD_REVIEW_RUNNER':'CONTINUITY_UNPROVEN';
 return {version:1,mode:'SHADOW_ONLY',symbol,asOfMs:now,state:label,priorPositionId:prior.positionId,anchorPositionId:anchor.positionId,
  priorClosedMs:prior.closedMs,priorReason:prior.reason,priorNetUsd:prior.netUsd,priorEntry:prior.entry,priorExit:prior.exit,priorSetup:prior.setup??null,priorPartialStage:prior.partialStage,anchorSetup:anchor.setup??null,
  anchorEntry:anchor.entry,anchorInitialStop:anchor.initialStop,priorExitFloor:prior.exitFloor,priorExitTf:prior.exitTf,
  priorCloseCount:recent.length,priceFromPriorExitPct:(price/prior.exit-1)*100,floor,
  evidence:{micro:st?.['1m']??null,macro:st?.['4h']??null,route:reentry?.route??null}};
}
// PAPER-only temporary deferral. A previous protected outcome alone is
// not evidence against re-entry. Require both observed rejection clocks,
// local resistance, no box cross and no independently accepted new base.
function episodeDeferral({episode,micro,setup,price,enabled=true}={}){
 if(!enabled||setup!=='E3'||episode?.state!=='REPEAT_MACRO_MICRO_REJECTION'||
   !['STOP 0x0 / ESCADA','STOP ESTRUTURAL SURF'].includes(episode.priorReason)||
   !Number.isFinite(episode.priorNetUsd)||episode.priorNetUsd<-.005||
   micro?.at!==episode.asOfMs||micro.independent!==false||micro.box?.state!=='NO_CROSS'||
   !['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.micro?.state)||
   micro.resistance?.tf!=='1m'||!positive(micro.resistance.projected)||!positive(price)||
   price>=micro.resistance.projected)return null;
 return 'PAPER_E3_REENTRY_WAIT_NEW_STRUCTURE';
}
module.exports={episodeDeferral,compactClose,indexRecentEpisodes,appendRecentEpisode,observeEpisode};

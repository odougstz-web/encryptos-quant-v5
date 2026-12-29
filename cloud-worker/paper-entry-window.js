'use strict';
// A candidate is already approved by the existing E3 route. This timing
// check only arms it when there is affirmative, contemporaneous evidence
// that price has not reclaimed the damaged range or that a paid wave is
// being chased below two dominant diagonals. Never changes sizing or exits.
const {confirmed}=require('./paper-agent-context');
const WAIT_DAMAGE='PAPER_E3_WAIT_DAMAGED_RANGE_ACCEPTANCE';
const WAIT_PAID='PAPER_E3_WAIT_PAID_WAVE_RELOAD';
const pos=x=>Number.isFinite(x)&&x>0;
const step={'5m':300000,'15m':900000};
const below=(frame,tf,now,price)=>frame?.state==='BELOW_ACTIVE_LINE'&&
 frame.closedAt===Math.floor(now/step[tf])*step[tf]&&
 Number.isInteger(frame.active?.touches)&&frame.active.touches>=3&&
 pos(frame.active.projected)&&price<frame.active.projected;
function observeEntryWindow({symbol,setup,now,price,micro,macro,operational,episode,legacyReceipt,liquidation,stream,enabled=true}={}){
 if(setup!=='E3'||typeof symbol!=='string'||!Number.isSafeInteger(now)||!pos(price))return null;
 const rec=(state,reason=null,extra={})=>({version:1,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',
   symbol,setup,asOfMs:now,state,reason,defer:enabled&&Boolean(reason),...extra});
 if(micro?.at!==now||micro.setup!==setup||
   !['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M','ACIMA_TETO_1M','ACIMA_NIVEL_RECUPERADO'].includes(micro.micro?.state)||
   !['NO_CROSS','RETURNED','TOUCHED','ABOVE'].includes(micro.box?.state))
   return rec('CONTEXT_UNAVAILABLE');
 if(episode?.symbol===symbol&&episode.asOfMs===now&&episode.state==='FRESH_BASE_PROVEN')
   return rec('FRESH_BASE_PRESERVED');
 if(liquidation?.symbol===symbol&&liquidation.asOfMs===now&&liquidation.accepted===true)
   return rec('ACCEPTED_LIQUIDATION_PRESERVED');
 // A tactical 1m ceiling is not the 5m box ceiling. Only defer a
 // documented old LTB continuation when both independent macro clocks
 // contradict it, not a fresh spring, real liquidation or defended 4h retest.
 if(micro.independent===false&&micro.box.state!=='ABOVE'&&pos(micro.box.ceiling)&&
    pos(micro.micro.close)&&
    micro.micro.close<micro.box.ceiling){
   const proof=legacyReceipt?.ltbProof;
   const {closed,describe}=require('./paper-fractal');
   const minute=confirmed(stream?.closedWindow?.(symbol,'1m',1,now)||[],symbol,'1m',now).at(-1);
   const h=describe(closed(stream,symbol,'1h',now)),four=describe(closed(stream,symbol,'4h',now));
   if(legacyReceipt?.symbol===symbol&&legacyReceipt.decidedMs===now&&['1h','4h'].includes(proof?.tf)&&
      Number.isSafeInteger(proof.breakMs)&&proof.breakMs<Math.floor(now/3600000)*3600000&&
      minute?.close===micro.micro.close&&minute.marketCloseTimeMs+1===micro.micro.closeAt&&
      h?.event==='FALSE_BREAK'&&four&&['RANGE','BREAK_PENDING','FALSE_BREAK','SWEEP','INVALIDATION'].includes(four.event))
     return rec('WAIT_DAMAGED_RANGE_ACCEPTANCE',WAIT_DAMAGE,{route:'MICRO_CEILING_IS_NOT_BOX_ACCEPTANCE',
      microCeiling:micro.micro.high,boxCeiling:micro.box.ceiling,lastClose:minute.close,hour:h.event,fourHour:four.event,priorBreakMs:proof.breakMs});
 }
 if(micro.box.state==='ABOVE'||['ACIMA_TETO_1M','ACIMA_NIVEL_RECUPERADO'].includes(micro.micro.state))
   return rec('ACCEPTANCE_PRESERVED');
 const one=confirmed(stream?.closedWindow?.(symbol,'1m',1,now)||[],symbol,'1m',now).at(-1);
 if(!one||micro.micro.closeAt!==one.marketCloseTimeMs+1||!(one.volume>0)||
    !Number.isFinite(one.observedBuyQuote)||one.observedBuyQuote<0||one.observedBuyQuote>one.volume)
   return rec('MICRO_FLOW_UNAVAILABLE');
 const buyShare=one.observedBuyQuote/one.volume;
 const matched=episode?.asOfMs===now&&episode.symbol===symbol&&Number.isSafeInteger(episode.priorClosedMs)&&episode.priorClosedMs<now;
 const proof=legacyReceipt?.ltbProof||legacyReceipt?.ltbContextProof;
 const oldProof=legacyReceipt?.symbol===symbol&&legacyReceipt.decidedMs===now&&
    Number.isSafeInteger(proof?.breakMs)&&proof.breakMs<=episode?.priorClosedMs;
 // A paid exit is not a new cycle. A stale LTB proof cannot replace fresh
 // acceptance below two genuine local lines, even with a single green minute.
 if(matched&&episode.priorReason==='STOP ESTRUTURAL SURF'&&episode.priorNetUsd>0&&episode.priorPartialStage>=1&&
   episode.floor?.state==='ORIGINAL_FLOOR_HELD_CLOSED'&&price>episode.priorExit&&oldProof&&
   micro.independent===false&&operational?.symbol===symbol&&operational.asOfMs===now&&operational.setup===setup&&
   below(operational.frames?.['5m'],'5m',now,price)&&below(operational.frames?.['15m'],'15m',now,price))
   return rec('WAIT_PAID_WAVE_RELOAD',WAIT_PAID,{buyShare,priorPositionId:episode.priorPositionId,
     ceiling5:operational.frames['5m'].active.projected,ceiling15:operational.frames['15m'].active.projected});
 const q=macro?.symbol===symbol&&macro.asOfMs===now?macro.frames?.['15m']:null;
 const damaged=q&&q.lastClosedAt===Math.floor(now/900000)*900000&&
   ['POST_WAVE_REBOUND_UNRECLAIMED','POST_WAVE_COMPRESSION_WATCH','POST_WAVE_DECLINE','RECLAIM_PENDING'].includes(q.state)&&
   Number.isSafeInteger(q.leg?.failedAt)&&q.leg.failedAt<=q.lastClosedAt&&
   pos(q.leg?.defendedFloor?.price)&&q.leg.defendedFloor.confirmedAt<=q.leg.failedAt;
 if(!damaged||buyShare>=.5)return rec('NO_PROVEN_TIMING_CONTRADICTION',null,{buyShare});
 // A local spring by itself is not enough after an actual stop, a damaged
 // 15m leg and a returned range. A genuinely new base or accepted close
 // always releases (above); do not veto independent healthy pullbacks.
 const stillBelowBoth=operational?.symbol===symbol&&operational.asOfMs===now&&operational.setup===setup&&
   below(operational.frames?.['5m'],'5m',now,price)&&below(operational.frames?.['15m'],'15m',now,price);
 const failedLocal=micro.independent===false&&
   (micro.box.state==='RETURNED'||micro.micro.state==='DEVOLVEU_TESTE_1M'&&stillBelowBoth);
 const trappedRepeat=matched&&episode.priorReason==='STOP LOSS'&&
   episode.floor?.state==='ORIGINAL_FLOOR_LOST'&&micro.box.state==='RETURNED'&&
   micro.micro.state==='DEVOLVEU_TESTE_1M';
 if(failedLocal||trappedRepeat)
   return rec('WAIT_DAMAGED_RANGE_ACCEPTANCE',WAIT_DAMAGE,{buyShare,cycle15:q.state,
      failedAt:q.leg.failedAt,priorPositionId:matched?episode.priorPositionId:null});
 return rec('LOCAL_RECOVERY_PRESERVED',null,{buyShare,cycle15:q.state});
}
function applyEntryWindow(result,receipt){
 const radar=result?.radarEntry,a=radar?.structureAudit;
 if(!a||!receipt)return result;
 a.entryWindow=receipt;
 if(!result.signal||!receipt.defer||![WAIT_DAMAGE,WAIT_PAID].includes(receipt.reason)||!a.entryDecision)return result;
 a.entryDecision.executionVeto=receipt.reason;a.firstEffectiveVeto=receipt.reason;
 radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+receipt.reason;
 radar.plan={...radar.plan,valid:false};
 return {...result,signal:null,veto:receipt.reason};
}
module.exports={observeEntryWindow,applyEntryWindow,WAIT_DAMAGE,WAIT_PAID};

'use strict';
// PAPER E3 continuation only. A stopped episode can be armed again when
// either larger diagonal or the actual micro range is accepted. A single
// trendline, a lone EMA, LSR direction or missing data never blocks.
const WAIT='PAPER_E3_REENTRY_WAIT_DUAL_STRUCTURE';
const WAIT_MACRO='PAPER_E3_REENTRY_WAIT_MACRO_RECLAIM';
const TTL=6*3600000,STEP={'5m':300000,'15m':900000};
const positive=x=>Number.isFinite(x)&&x>0;
function obstructed(frame,tf,now,price){
 const l=frame?.active;
 return frame?.state==='BELOW_ACTIVE_LINE'&&frame.closedAt===Math.floor(now/STEP[tf])*STEP[tf]&&
  Number.isInteger(l?.touches)&&l.touches>=3&&positive(l.projected)&&price<l.projected;
}
function observeOperationalReentry({symbol,setup,now,price,operational,micro,episode,context,liquidation,enabled=true}={}){
 if(typeof symbol!=='string'||!Number.isSafeInteger(now)||!positive(price)||setup!=='E3')return null;
 const receipt=(state,reason=null)=>({version:1,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',symbol,setup,asOfMs:now,state,reason,defer:enabled&&Boolean(reason)});
 if(episode?.symbol!==symbol||episode.asOfMs!==now||episode.priorReason!=='STOP LOSS'||
  !Number.isSafeInteger(episode.priorClosedMs)||episode.priorClosedMs>now||now-episode.priorClosedMs>=TTL)
  return receipt('NO_RECENT_HARD_STOP');
 if(operational?.symbol!==symbol||operational.asOfMs!==now||operational.setup!==setup||micro?.at!==now)
  return receipt('CONTEXT_UNAVAILABLE');
 // Genuine accepted short-liquidation evidence is an independent route;
 // never use an absence of liquidation events as proof against an entry.
 if(liquidation?.symbol===symbol&&liquidation.asOfMs===now&&liquidation.accepted===true)return receipt('ACCEPTED_LIQUIDATION');
 const five=operational.frames?.['5m'],quarter=operational.frames?.['15m'];
 if(five?.state==='UNAVAILABLE'||quarter?.state==='UNAVAILABLE'||!five||!quarter||micro.micro?.state==='WARMUP'||micro.box?.state==='WARMUP')
  return receipt('STRUCTURE_UNAVAILABLE');
 if(!obstructed(five,'5m',now,price)||!obstructed(quarter,'15m',now,price))return receipt('DUAL_RESISTANCE_NOT_PROVEN');
 if(!['NO_CROSS','TOUCHED','RETURNED'].includes(micro.box?.state))return receipt('RANGE_ACCEPTED_OR_UNPROVEN');
 const info={priorClosedMs:episode.priorClosedMs,priorPositionId:episode.priorPositionId??null,
  five:five.active,quarter:quarter.active,micro:micro.micro?.state??null,box:micro.box.state};
 // An independent 1m spring alone cannot remove two causal overhead
 // diagonals after a stop. Re-evaluate on every new native candle; no timer.
 if(['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.micro?.state))
  return {...receipt('WAIT_DUAL_STRUCTURE',WAIT),...info};
 // Even if a tiny 1m ceiling was accepted, distinguish a macro failed
 // breakout from a healthy reload. Require the actual 4h false break and
 // last closed 15m UTAD in addition to both active local resistances.
 if(micro.micro?.state==='ACIMA_TETO_1M'&&micro.box.state==='NO_CROSS'&&
  context?.asOfMs===now&&context.structure?.['4h']==='FALSE_BREAK'&&operational.observedWyckoff?.['15m']==='UTAD')
  return {...receipt('WAIT_MACRO_RECLAIM',WAIT_MACRO),...info};
 return {...receipt('MICRO_ACCEPTED'),...info};
}
function applyOperationalReentry(result,guard){
 const radar=result?.radarEntry,a=radar?.structureAudit;if(!a||!guard)return result;
 a.operationalReentry=guard;
 // Preserve earlier effective reasons and all non-entry pathways.
 if(!result.signal||!guard.defer||![WAIT,WAIT_MACRO].includes(guard.reason)||!a.entryDecision)return result;
 a.entryDecision.executionVeto=guard.reason;a.firstEffectiveVeto=guard.reason;
 radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+guard.reason;
 radar.plan={...radar.plan,valid:false};
 return {...result,signal:null,veto:guard.reason};
}
module.exports={observeOperationalReentry,applyOperationalReentry,WAIT,WAIT_MACRO};

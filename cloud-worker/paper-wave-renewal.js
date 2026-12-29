'use strict';
// A close terminates exposure, not necessarily the market wave. Observe all
// three existing routes; only defer a proven weak same-wave reload. No
// timer/cooldown, no change to selection, risk, exits or the legacy decision.
const {confirmed}=require('./paper-agent-context');
const {observedLiquidation}=require('./paper-wave-ceiling');
const WAIT='PAPER_RELOAD_WAIT_FRESH_DEMAND';
const pos=x=>Number.isFinite(x)&&x>0;
function observeWaveRenewal({symbol,setup,now,price,episode,micro,reentry,liquidation,legacyReceipt,stream,enabled=true}={}){
 if(!['E1','E2','E3'].includes(setup)||!Number.isSafeInteger(now)||!pos(price)||
    episode?.symbol!==symbol||episode.asOfMs!==now||!Number.isSafeInteger(episode.priorClosedMs)||
    episode.priorClosedMs>=now||!pos(episode.priorExit)||!pos(episode.priorEntry))return null;
 const receipt=(state,reason=null,extra={})=>({version:1,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',
   symbol,setup,asOfMs:now,state,reason,defer:enabled&&reason===WAIT,
   priorPositionId:episode.priorPositionId,priorClosedMs:episode.priorClosedMs,
   anchorPositionId:episode.anchorPositionId??null,priorSetup:episode.priorSetup??null,
   priorFloorState:episode.floor?.state??null,priceFromPriorExitPct:(price/episode.priorExit-1)*100,...extra});
 if(!['STOP 0x0 / ESCADA','STOP ESTRUTURAL SURF'].includes(episode.priorReason)||
    !Number.isFinite(episode.priorNetUsd)||episode.priorNetUsd<-.005)return receipt('PRIOR_INVALIDATION_OR_OTHER_EXIT');
 if(micro?.at!==now||micro.setup!==setup||!micro.box||!micro.micro)return receipt('CONTEXT_UNAVAILABLE');
 if(episode.state==='FRESH_BASE_PROVEN'||micro.box.state==='ABOVE'||
    ['ACIMA_TETO_1M','ACIMA_NIVEL_RECUPERADO'].includes(micro.micro.state))
   return receipt('FRESH_ACCEPTANCE_PRESERVED');
 if(observedLiquidation(liquidation,symbol,now))
   return receipt('ACCEPTED_LIQUIDATION_PRESERVED');
 if(price<=episode.priorExit||!['NO_CROSS','RETURNED','TOUCHED'].includes(micro.box.state)||
    !['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.micro.state))
   return receipt('SAME_WAVE_OBSERVE');
 // A ready local spring can still be real. A rejected or absent larger
 // breakout plus an unfavorable, contemporaneous positioning window and
 // sell-dominant final minute identify the specific weak reload instead.
 const matched=reentry?.symbol===symbol&&reentry.status==='READY'&&reentry.newWave===false&&
   reentry.sourcePositionId===episode.priorPositionId&&reentry.closedMs===episode.priorClosedMs&&
   reentry.route==='RELOAD_FUNDO_DEFENDIDO'&&Number.isSafeInteger(reentry.confirmedMs)&&
   reentry.confirmedMs>episode.priorClosedMs&&reentry.confirmedMs<=now;
 const proof=legacyReceipt?.ltbProof||legacyReceipt?.ltbContextProof;
 const oldProof=legacyReceipt?.symbol===symbol&&legacyReceipt.decidedMs===now&&
   Number.isSafeInteger(proof?.breakMs)&&proof.breakMs<=episode.priorClosedMs;
 const e=liquidation?.positioning?.eassets,window=e?.oiWindow;
 const native=liquidation?.positioning?.native;
 const contradictingNative=Number.isFinite(native?.oiDeltaUnits)&&native.oiDeltaUnits>0||
   Number.isFinite(native?.lsrDeltaPct)&&native.lsrDeltaPct<0;
 const observed=liquidation?.symbol===symbol&&liquidation.asOfMs===now&&
   e?.source==='EASSETS_OBSERVED_NOT_CONTRACT_UNITS'&&e.tf==='5m'&&
   e.oiChange==='DOWN'&&e.lsrTrend==='UP'&&window?.kind==='NATIVE_PANEL_OI_OBSERVATION_WINDOW'&&
   window.direction==='DOWN'&&Number.isFinite(window.changePct)&&window.changePct<0&&
   Number.isSafeInteger(window.sourceBatchMs)&&window.sourceBatchMs<=now&&now-window.sourceBatchMs<=30000&&
   Number.isSafeInteger(window.previousBatchMs)&&window.sourceBatchMs-window.previousBatchMs===window.gapMs&&
   window.gapMs>0&&window.gapMs<=360000&&!contradictingNative;
 const bars=confirmed(stream?.closedWindow?.(symbol,'1m',1,now)||[],symbol,'1m',now);
 const last=bars.at(-1), buyShare=last?.volume>0&&Number.isFinite(last.observedBuyQuote)&&
   last.observedBuyQuote>=0&&last.observedBuyQuote<=last.volume?last.observedBuyQuote/last.volume:null;
 const freshMinute=last&&last.marketCloseTimeMs+1===Math.floor(now/60000)*60000&&
   last.marketCloseTimeMs+1>episode.priorClosedMs;
 const info={oldProof:oldProof===true,route:reentry?.route??null,buyShare,positioningContradiction:observed===true};
 if(matched&&oldProof&&observed&&freshMinute&&buyShare!==null&&buyShare<.5&&
    micro.micro.closeAt===last.marketCloseTimeMs+1&&typeof liquidation.accepted==='boolean'&&!observedLiquidation(liquidation,symbol,now))
   return receipt('WAIT_FRESH_DEMAND',WAIT,info);
 const state=setup==='E1'?'MATURE_WAVE_E1_REVIEW':setup==='E2'?'MATURE_WAVE_E2_REVIEW':'MATURE_WAVE_REVIEW';
 return receipt(state,null,info);
}
function applyWaveRenewal(result,receipt){
 const radar=result?.radarEntry,a=radar?.structureAudit;
 if(!a||!receipt)return result;
 a.waveRenewal=receipt;
 if(!result.signal||!receipt.defer||receipt.reason!==WAIT||!a.entryDecision)return result;
 a.entryDecision.executionVeto=WAIT;a.firstEffectiveVeto=WAIT;
 radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+WAIT;
 radar.plan={...radar.plan,valid:false};
 return {...result,signal:null,veto:WAIT};
}
module.exports={observeWaveRenewal,applyWaveRenewal,WAIT};

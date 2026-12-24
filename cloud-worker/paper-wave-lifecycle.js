'use strict';
// One descriptive receipt, not another entry engine. Preserve distinct
// observed native price structure, eAssets indicators and unavailable data.
const {projectTimelineContext}=require('./timeline-context-fusion');
const TFS=['1m','5m','15m','1h','4h','1d'];
const accepted=e=>['DEFENDED_RETEST','ACCEPTED'].includes(e);
function describeWaveLifecycle({wave,nativeInputs,timelineContext,now,bucket,selectedSetup,approved,veto,localValidity,reentry}){
 const timeline=projectTimelineContext(timelineContext,null,now);
 const observed=Number.isSafeInteger(nativeInputs?.asOfMs)&&nativeInputs.asOfMs<=now&&now-nativeInputs.asOfMs<=120000;
 const f=wave?.frames||{}, micro=f['1m'],five=f['5m'];
 const actualOi=observed&&Number.isFinite(nativeInputs.oi)?nativeInputs.oi:null;
 const hft=observed&&Number.isFinite(nativeInputs.hft?.tpsRatio)?nativeInputs.hft.tpsRatio:null;
 const lsrDirection=timeline.frames['5m']?.lsrTrend??null;
 const emaTransition=timeline.frames['1m']?.emaTransition??null;
 const expandingFrames=['15m','1h','4h'].filter(tf=>f[tf]?.expanding);
 const compatibleFuel=actualOi===null||lsrDirection===null?null:actualOi>0&&lsrDirection==='DOWN';
 const ignition=actualOi!==null&&hft!==null&&actualOi>0&&hft>=1.22&&emaTransition?.to==='POSITIVE';
 const wait=typeof veto==='string'&&(/PAPER_E[123]_AGUARDA_|PAPER_E3_ROMPIMENTO_INVALIDADO_|PAPER_STOP_SWEEP_|retomada_1m_aguarda_/).test(veto);
 let stage='SEM_DADOS';
 if(reentry?.kind==='HARD_STOP'&&reentry.status!=='READY')stage='RETOMADA_ARMADA';
 else if(veto&&wait)stage=typeof veto==='string'&&veto.startsWith('PAPER_E2')?'PULLBACK_ARMADO':'RETOMADA_ARMADA';
 else if(localValidity?.state==='WAIT_FRESH_STRUCTURE'||wave?.state==='INVALIDATION'||micro?.event==='INVALIDATION'&&five?.event==='INVALIDATION')stage='FALHA_ESTRUTURAL';
 else if(expandingFrames.length&&[micro?.event,five?.event].some(e=>['SWEEP','DEFENDED_RETEST','FALSE_BREAK'].includes(e)))stage='PULLBACK_EM_EXPANSAO';
 else if(expandingFrames.length&&five?.expanding)stage='EXPANSAO';
 else if(accepted(micro?.event)||accepted(five?.event))stage='ACEITACAO';
 else if(ignition||micro?.event==='BREAK_PENDING')stage='IGNICAO_EM_OBSERVACAO';
 else if(micro&&five&&[micro.event,five.event].every(e=>e==='RANGE'))stage='RANGE_EM_OBSERVACAO';
 else if(micro||five)stage='MONITORAMENTO';
 return {version:1,mode:'CONTEXT_ONLY',asOfMs:now,stage,bucket:bucket??null,selectedSetup:selectedSetup??null,approved:approved===true,
  source:'NATIVE_CLOSED_USDM_AND_EASSETS_OBSERVATION',observedFrames:TFS.filter(tf=>f[tf]),missingFrames:TFS.filter(tf=>!f[tf]),
  structure:Object.fromEntries(TFS.map(tf=>[tf,f[tf]?.event??null])),expandingFrames,emaTransition,
  nativeOiTrend5m:actualOi,hft,lsrTrend5m:lsrDirection,ignitionContext:ignition===true,
  squeezeCompatible:compatibleFuel,watchState:reentry?.status??null};
}
module.exports={describeWaveLifecycle};

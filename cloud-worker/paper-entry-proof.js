'use strict';
// Fresh execution evidence is distinct from historical strength / score.
// Two hard contradictions defer; two less-established patterns are recorded
// prospectively in the existing diary without a new blanket E3 filter.
const {confirmed}=require('./paper-agent-context');
const {observedLiquidation}=require('./paper-wave-ceiling');
const pos=x=>Number.isFinite(x)&&x>0;
const tfMs={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const WAIT_HOUR='PAPER_WAIT_CROSS_SETUP_CEILING_ACCEPTANCE';
const WAIT_RELOAD='PAPER_WAIT_HIGHER_RELOAD_ACCEPTANCE';
const WAIT_BOX='PAPER_WAIT_RETURNED_BOX_NEW_ACCEPTANCE';
const liveFrame=(f,tf,now)=>f?.closedAt===Math.floor(now/tfMs[tf])*tfMs[tf];
const below=(f,tf,now,price)=>liveFrame(f,tf,now)&&f.state==='BELOW_ACTIVE_LINE'&&Number.isInteger(f.active?.touches)&&f.active.touches>=3&&pos(f.active.projected)&&price<f.active.projected;
// Shadow: an expensive reload after a realized loss is not a new wave
// without fresh acceptance. Strong relative expansion (e.g. AT) is
// explicitly preserved. Missing data never creates a negative receipt.
function observeHigherReload({symbol,now,price,stream,prior,micro,independent,liquidation}={}){
 if(!pos(price)||!Number.isSafeInteger(now)||prior?.symbol!==symbol||
  !Number.isSafeInteger(prior.closedMs)||prior.closedMs>=now||now-prior.closedMs>12*3600000||
  !Number.isFinite(prior.netUsd)||prior.netUsd>=-.001||!pos(prior.entry)||price<=prior.entry||
  micro?.at!==now||micro.independent!==false||independent||observedLiquidation(liquidation,symbol,now))return null;
 const read=(sym,tf,n)=>confirmed(stream?.closedWindow?.(sym,tf,n,now)||[],sym,tf,now);
 const one=read(symbol,'1m',5),five=read(symbol,'5m',3),own=read(symbol,'1h',2),btc=read('BTCUSDT','1h',2);
 if(one.length!==5||five.length!==3||own.length!==2||btc.length!==2||own[1].marketCloseTimeMs!==btc[1].marketCloseTimeMs)return null;
 if(five.some(b=>!pos(b.volume)||!Number.isFinite(b.observedBuyQuote)||b.observedBuyQuote<0||b.observedBuyQuote>b.volume))return null;
 const buyShare=five.reduce((sum,b)=>sum+b.observedBuyQuote,0)/five.reduce((sum,b)=>sum+b.volume,0);
 const ceiling=Math.max(...one.slice(0,-1).map(b=>b.high));
 const relativePct=100*(own[1].close/own[0].close-btc[1].close/btc[0].close);
 if(!Number.isFinite(relativePct)||buyShare>=.5||one[4].close>ceiling)return null;
 return {version:1,mode:'SHADOW_ONLY',symbol,asOfMs:now,priorPositionId:prior.positionId,priorClosedMs:prior.closedMs,
  priorEntry:prior.entry,price,priceAbovePriorPct:100*(price/prior.entry-1),buyShare,ceiling,lastClose:one[4].close,relativePct,
  state:relativePct>=5?'SHADOW_RELOAD_RELATIVE_PRESERVED':'SHADOW_RELOAD_HIGHER_PRICE_WEAK',defer:false};
}
function observeEntryProof({symbol,setup,now,price,stream,prior,micro,macro,operational,episode,reentry,legacyReceipt,liquidation,ignition,enabled=true}={}){
 if(!['E1','E2','E3'].includes(setup)||!Number.isSafeInteger(now)||!pos(price))return null;
 const rec=(state,watches=[],reason=null,extra={})=>({version:1,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',symbol,setup,asOfMs:now,state,watches,reason,defer:enabled&&!!reason,...extra});
 if(micro?.at!==now||micro.setup!==setup||typeof micro.independent!=='boolean'||micro.micro?.state==='WARMUP'||
  macro?.symbol!==symbol||macro.asOfMs!==now||operational?.symbol!==symbol||operational.asOfMs!==now||operational.setup!==setup)
  return rec('CONTEXT_UNAVAILABLE');
 const independent=micro.independent===true||episode?.symbol===symbol&&episode.asOfMs===now&&episode.state==='FRESH_BASE_PROVEN'||
  prior&&reentry?.sourcePositionId===prior.positionId&&reentry.status==='READY'&&reentry.newWave===true&&Number.isSafeInteger(reentry.confirmedMs)&&reentry.confirmedMs>prior.closedMs&&reentry.confirmedMs<=now;
 if(observedLiquidation(liquidation,symbol,now))return rec('OBSERVED_LIQUIDATION_PRESERVED');
 const one=confirmed(stream?.closedWindow?.(symbol,'1m',1,now)||[],symbol,'1m',now).at(-1);
 if(!one||micro.micro?.closeAt!==one.marketCloseTimeMs+1)return rec('MICRO_CLOCK_UNAVAILABLE');
 const buy=pos(one.volume)&&Number.isFinite(one.observedBuyQuote)&&one.observedBuyQuote>=0&&one.observedBuyQuote<=one.volume?one.observedBuyQuote/one.volume:null;
 const frames=operational.frames||{},m=macro.frames||{};
 const matches=prior?.symbol===symbol&&Number.isSafeInteger(prior.closedMs)&&prior.closedMs<now&&now-prior.closedMs<24*3600000;
 const proof=legacyReceipt?.ltbProof||legacyReceipt?.ltbContextProof;
 const old=matches&&legacyReceipt?.symbol===symbol&&legacyReceipt.decidedMs===now&&Number.isSafeInteger(proof?.breakMs)&&proof.breakMs<=prior.closedMs;
 const flags=[];
 const higherReload=observeHigherReload({symbol,now,price,stream,prior,micro,independent,liquidation});
 if(higherReload)flags.push(higherReload.state);
 const hour=m['1h'];
 const hourLevel=hour?.lastClosedAt===Math.floor(now/3600000)*3600000?hour.range?.ceiling:null;
 if(!independent&&setup==='E1'&&matches&&prior.reason==='STOP LOSS'&&['E2','E3'].includes(prior.setup)&&
  episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&episode.floor?.state==='ORIGINAL_FLOOR_LOST'&&
  macro.state==='MATURE_WAVE_INTACT'&&pos(hourLevel)&&price>hourLevel&&one.close<=hourLevel&&
  liveFrame(frames['15m'],'15m',now)&&pos(frames['15m'].lastClose)&&frames['15m'].lastClose<hourLevel)
  return rec('WAIT_CROSS_SETUP_CEILING_ACCEPTANCE',flags,WAIT_HOUR,{priorPositionId:prior.positionId,level:hourLevel,lastClose:one.close});
 if(!independent&&setup==='E3'&&matches&&prior.reason==='STOP LOSS'&&old&&micro.box?.state==='ABOVE'&&pos(micro.box.ceiling)&&price<micro.box.ceiling&&
  one.close>micro.box.ceiling&&below(frames['5m'],'5m',now,price)&&below(frames['15m'],'15m',now,price))
  return rec('WAIT_RETURNED_BOX_NEW_ACCEPTANCE',flags,WAIT_BOX,{priorPositionId:prior.positionId,level:micro.box.ceiling,lastClose:one.close});
 // Promote the previously recorded contradiction in the existing proof
 // route, not a separate selector. An independently proven base, accepted
 // short liquidations, and aligned relative expansion already release it.
 if(higherReload?.state==='SHADOW_RELOAD_HIGHER_PRICE_WEAK'){
   // A fresh 4h retest of an accepted range represents a defended base,
   // not merely a weak 1m reload (PLAY). Verify both macro clock and bars.
   const f=m['4h'];
   const {closed,describe}=require('./paper-fractal');
   const retest=f?.lastClosedAt===Math.floor(now/tfMs['4h'])*tfMs['4h']&&
     f.state==='RENEWED_EXPANSION'&&describe(closed(stream,symbol,'4h',now))?.event==='DEFENDED_RETEST';
   if(!retest)return rec('WAIT_HIGHER_RELOAD_ACCEPTANCE',flags,WAIT_RELOAD,{higherReload});
   flags.push('DEFENDED_4H_RETEST_PRESERVED');
 }
 const vol=ignition?.symbol===symbol&&ignition.asOfMs===now?ignition.demand?.volumeRatio:null;
 if(setup==='E2'&&m['4h']?.lastClosedAt===Math.floor(now/14400000)*14400000&&
  ['RANGE_LOWER_LOST','POST_WAVE_REBOUND_UNRECLAIMED','POST_WAVE_DECLINE'].includes(m['4h'].state)&&below(frames['15m'],'15m',now,price)&&below(frames['4h'],'4h',now,price)&&
  Number.isFinite(vol)&&vol<1&&Number.isFinite(buy)&&buy<.6)flags.push('MACRO_LOWER_RANGE_LOST_E2_REBOUND');
 if(setup==='E3'&&matches&&prior.netUsd>0&&price>prior.exit&&macro.state==='MATURE_WAVE_INTACT'&&below(frames['15m'],'15m',now,price)&&below(frames['1h'],'1h',now,price)&&Number.isFinite(buy)&&buy<.5&&old)
  flags.push('PAID_WAVE_OLD_PROOF_DUAL_HTF_RESISTANCE');
 return rec(flags.length===1&&higherReload?.state==='SHADOW_RELOAD_RELATIVE_PRESERVED'?'SHADOW_RELOAD_RELATIVE_PRESERVED':flags.length?'SHADOW_FRESH_PROOF_CONFLICT':independent?'INDEPENDENT_BASE_PRESERVED':'NO_PROVEN_TIMING_CONTRADICTION',flags,null,{proofAgeMs:Number.isSafeInteger(proof?.breakMs)&&proof.breakMs<=now?now-proof.breakMs:null,
  ...(higherReload?{higherReload}:{}),structuralAcceptanceNotLiquidation:liquidation?.accepted===true&&!observedLiquidation(liquidation,symbol,now)});
}
function applyEntryProof(result,receipt){
 const radar=result?.radarEntry,a=radar?.structureAudit;if(!a||!receipt)return result;
 a.entryProof=receipt;
 if(!result.signal||!receipt.defer||![WAIT_HOUR,WAIT_BOX,WAIT_RELOAD].includes(receipt.reason)||!a.entryDecision)return result;
 a.entryDecision.executionVeto=receipt.reason;a.firstEffectiveVeto=receipt.reason;radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+receipt.reason;radar.plan={...radar.plan,valid:false};
 return {...result,signal:null,veto:receipt.reason};
}
module.exports={observeHigherReload,observeEntryProof,applyEntryProof,WAIT_HOUR,WAIT_BOX,WAIT_RELOAD};

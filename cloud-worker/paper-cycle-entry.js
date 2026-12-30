'use strict';
// Selective PAPER timing. Missing market data never becomes a negative signal.
// A dominant-cycle condition is distinct from a price-percent veto;
// Shared lifecycle: a local setup cannot erase a proven dominant decline.
const {confirmed}=require('./paper-agent-context');
const {observedLiquidation}=require('./paper-wave-ceiling');
const {closed:closedFractal,describe:describeFractal}=require('./paper-fractal');
const TFS={'1h':3600000,'4h':14400000,'1d':86400000};
const DEPTH={'1h':48,'4h':168,'1d':48};
const POST=new Set(['POST_WAVE_REBOUND_UNRECLAIMED','POST_WAVE_COMPRESSION_WATCH','POST_WAVE_DECLINE']);
const HOUR_RECOVERY=new Set(['NEW_BASE_AFTER_FAILURE','RENEWED_EXPANSION','RANGE_UPPER_ACCEPTED','MATURE_PULLBACK_FLOOR_HELD','MATURE_SWEEP_FLOOR_HELD','MATURE_COMPRESSION_FLOOR_HELD']);
const BOX=new Set(['NO_CROSS','RETURNED','TOUCHED']);
const MICRO=new Set(['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M','ACIMA_TETO_1M','ACIMA_NIVEL_RECUPERADO']);
const UNCONFIRMED=new Set(['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M']);
const WAIT_MACRO='PAPER_WAIT_DOMINANT_CYCLE_RECOVERY',WAIT_RETURN='PAPER_WAIT_STOP_RETURNED_BOX_RECLAIM',WAIT_DECLINE='PAPER_WAIT_MAJOR_DECLINE_LTB',WAIT_REPEAT='PAPER_WAIT_REPEATED_BOX_LTB',WAIT_PAID='PAPER_WAIT_PAID_WAVE_RELOAD',WAIT_E1_PAID='PAPER_WAIT_E1_PRIOR_WAVE_ACCEPTANCE',WAIT_E1_STOP='PAPER_WAIT_E1_FAILED_BOX_RECLAIM',WAIT_E3_RECOVERY='PAPER_WAIT_E3_RECOVERY_REJECTED',WAIT_E2_UNPAID='PAPER_WAIT_E2_UNPAID_WAVE_ACCEPTANCE',WAIT_CONTEXT='PAPER_WAIT_EXPANSION_CONTEXT_RECLAIM';
const pos=x=>Number.isFinite(x)&&x>0;
const full=(f,tf,now)=>f?.complete===true&&f.samples===DEPTH[tf]&&f.required===DEPTH[tf]&&f.lastClosedAt===Math.floor(now/TFS[tf])*TFS[tf]&&f.state!=='UNAVAILABLE';
function observeCycleEntry({symbol,setup,phase,now,price,stream,dominant,micro,operational,previous,episode,paidWave,ltbValidity,legacyOriginal,legacyReceipt,liquidation,enabled=true}={}){
 if(!['E1','E2','E3'].includes(setup)||!Number.isSafeInteger(now)||!pos(price))return null;
 const rec=(state,reason=null,watches=[],extra={})=>({version:1,symbol,setup,asOfMs:now,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',state,reason,defer:enabled&&!!reason,watches,...extra});
 if(micro?.at!==now||micro.setup!==setup||!MICRO.has(micro.micro?.state)||typeof micro.independent!=='boolean')return rec('MICRO_CONTEXT_UNAVAILABLE');
 const one=confirmed(stream?.closedWindow?.(symbol,'1m',1,now)||[],symbol,'1m',now).at(-1);
 if(!one||micro.micro.closeAt!==one.marketCloseTimeMs+1||!pos(micro.micro.close)||micro.micro.close!==one.close)return rec('MICRO_CLOCK_UNAVAILABLE');
 const box=micro.box;
 if(!box||!pos(box.floor)||!pos(box.ceiling)||box.floor>=box.ceiling)return rec('BOX_UNAVAILABLE');
 if(observedLiquidation(liquidation,symbol,now))return rec('OBSERVED_LIQUIDATION_PRESERVED');
 const recent=(Array.isArray(previous)?previous:[]).filter(x=>x?.symbol===symbol&&Number.isSafeInteger(x.closedMs)&&x.closedMs<now&&now-x.closedMs<=24*3600000).sort((a,b)=>b.closedMs-a.closedMs);
 const prior=recent[0],watches=[];
 // TRACKING can mean an old leader was exceeded without a new accepted
 // range. Preserve genuine 5m acceptance and a fresh buyer takeover.
 // An independent new base or an observed liquidation remains authoritative.
 if(paidWave?.symbol===symbol&&paidWave.asOfMs===now&&paidWave.state==='PAID_WAVE_TRACKING'&&
    paidWave.aboveExit===true&&pos(paidWave.leader)&&price>paidWave.leader&&one.close>paidWave.leader&&
    micro.independent===false&&episode?.state!=='FRESH_BASE_PROVEN'&&BOX.has(box.state)&&
    price<box.ceiling&&one.close<box.ceiling&&UNCONFIRMED.has(micro.micro.state)){
   const frames=['5m','15m','1h','4h'].map(tf=>describeFractal(closedFractal(stream,symbol,tf,now)));
   const rejected=frames.every(f=>f&&f.event!=='UNAVAILABLE'&&!['ACCEPTED','DEFENDED_RETEST'].includes(f.event));
   const five=confirmed(stream?.closedWindow?.(symbol,'5m',3,now)||[],symbol,'5m',now);
   const valid=b=>b&&pos(b.volume)&&Number.isFinite(b.observedBuyQuote)&&b.observedBuyQuote>=0&&b.observedBuyQuote<=b.volume;
   if(rejected&&valid(one)&&five.length===3&&five.every(valid)){
     const buy1=one.observedBuyQuote/one.volume;
     const buy15=five.reduce((a,b)=>a+b.observedBuyQuote,0)/five.reduce((a,b)=>a+b.volume,0);
     if(!(buy1>.5&&buy15<.5))
       return rec('WAIT_PAID_TRACKING_ACCEPTANCE',WAIT_PAID,watches,{route:'PAID_TRACKING_LOCAL_BOX_UNACCEPTED',
          anchorPositionId:paidWave.anchorPositionId,rootPositionId:paidWave.rootPositionId,
          priorLeader:paidWave.leader,lastClose:one.close,boxCeiling:box.ceiling,buy1,buy15});
   }
 }

 // Same existing paid-wave admission rule, but preserve the canonical
 // anchor through an intervening paid, net-flat exit. A local proof does
 // not erase the prior leader. Act only on an expensive repeat with a
 // confirmed lack of micro acceptance, not on the old profit sign alone.
 const verifiedPaid=paidWave?.symbol===symbol&&paidWave.asOfMs===now&&
   paidWave.state==='PAID_WAVE_BELOW_LEADER'&&paidWave.aboveExit===true&&
   pos(paidWave.leader)&&price<paidWave.leader&&one.close<paidWave.leader&&
   Number.isSafeInteger(paidWave.anchorClosedMs)&&paidWave.anchorClosedMs<prior?.closedMs;
 const flatPaid=prior?.reason==='STOP 0x0 / ESCADA'&&prior.partialStage>=1&&
   Number.isFinite(prior.netUsd)&&prior.netUsd<=0&&pos(prior.entry)&&price>prior.entry;
 const failedAfterFlat=prior?.reason==='STOP LOSS'&&prior.mfeReceiptPct<1&&
   recent.slice(1).some(x=>x.closedMs>paidWave?.anchorClosedMs&&x.reason==='STOP 0x0 / ESCADA'&&
      x.partialStage>=1&&Number.isFinite(x.netUsd)&&x.netUsd<=0);
 if(verifiedPaid&&(flatPaid||failedAfterFlat)){
   const read=(sym,tf,n)=>confirmed(stream?.closedWindow?.(sym,tf,n,now)||[],sym,tf,now);
   const m=read(symbol,'1m',5),five=read(symbol,'5m',3),own=read(symbol,'1h',2),btc=read('BTCUSDT','1h',2);
   const valid=five.length===3&&five.every(b=>pos(b.volume)&&Number.isFinite(b.observedBuyQuote)&&
     b.observedBuyQuote>=0&&b.observedBuyQuote<=b.volume);
   const share=valid?five.reduce((n,b)=>n+b.observedBuyQuote,0)/five.reduce((n,b)=>n+b.volume,0):null;
   const relative=own.length===2&&btc.length===2&&own[1].marketCloseTimeMs===btc[1].marketCloseTimeMs?
     100*(own[1].close/own[0].close-btc[1].close/btc[0].close):null;
   const noMicro=m.length===5&&m.at(-1).close<=Math.max(...m.slice(0,-1).map(b=>b.high));
   const localOnly=box.state==='NO_CROSS'&&price<box.ceiling&&one.close<box.ceiling;
   const staleRoot=flatPaid&&setup==='E1'&&micro.independent===false&&noMicro&&
     episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&episode.evidence?.micro==='FALSE_BREAK';
   const weakReload=flatPaid&&micro.independent===false&&noMicro&&localOnly&&share!==null&&share<.5;
   const failedLocal=failedAfterFlat&&setup==='E3'&&localOnly&&share!==null&&share<.5&&
      episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&
      episode.state==='FRESH_BASE_PROVEN'&&episode.evidence?.route==='STOP_NEW_DEFENDED_BASE';
   if(Number.isFinite(relative)&&relative<5&&(staleRoot||weakReload||failedLocal))
     return rec('WAIT_PAID_WAVE_RELOAD',WAIT_PAID,watches,{priorPositionId:paidWave.anchorPositionId,
       latestPositionId:prior.positionId,anchorExit:paidWave.anchorExit,knownPriorHigh:paidWave.leader,
       postExitMin:paidWave.postExitMin,lastClose:one.close,relativePct:relative,buyShare:share});
 }

 // A profitable 15m trail exit is not a new market wave. Retain its
 // defended original floor through a subsequent unsuccessful reload.
 // Use completed native time-contiguous minutes, not the former peak
 // (which may exceed the recorder horizon) or a fixed cooldown.
 const paid=recent.find(x=>x.reason==='STOP ESTRUTURAL SURF'&&x.exitTf==='15m'&&x.partialStage===2&&x.netUsd>0);
 if(paid&&pos(paid.initialStop)&&pos(paid.exit)&&price>paid.exit&&
    recent.slice(0,recent.indexOf(paid)).every(x=>x.reason==='STOP LOSS'&&x.mfeReceiptPct<2&&x.entry>=paid.exit)&&
    BOX.has(box.state)&&UNCONFIRMED.has(micro.micro.state)&&micro.independent===false&&
    episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior?.positionId&&episode.state!=='FRESH_BASE_PROVEN'&&price<box.ceiling&&one.close<box.ceiling&&
    one.volume>0&&Number.isFinite(one.observedBuyQuote)&&one.observedBuyQuote>=0&&one.observedBuyQuote/one.volume<.5){
   const first=Math.floor(paid.closedMs/60000)*60000,end=Math.floor(now/60000)*60000;
   if(first<end&&end-first<=240*60000){
     const tape=confirmed(stream?.closedWindow?.(symbol,'1m',240,now)||[],symbol,'1m',now).filter(b=>b.marketOpenTimeMs>=first);
     if(tape.length===(end-first)/60000&&tape.every((b,i)=>b.marketOpenTimeMs===first+i*60000&&b.low>paid.initialStop)){
       return rec('WAIT_PAID_WAVE_RELOAD',WAIT_PAID,watches,{priorPositionId:paid.positionId,lastClose:one.close,
          anchorExit:paid.exit,anchorInitialStop:paid.initialStop,postExitMin:Math.min(...tape.map(b=>b.low)),boxCeiling:box.ceiling,buyShare:one.observedBuyQuote/one.volume});
     }
   }
 }

 // E1 is the root route, not a second bet on an already paid
 // portion of the same wave. A native earlier high is a lower bound
 // on the former peak; no fabricated peak if the full history expired.
 if(setup==='E1'&&prior&&['STOP ESTRUTURAL SURF','STOP 0x0 / ESCADA'].includes(prior.reason)&&
    prior.partialStage>=1&&prior.netUsd>0&&pos(prior.exit)&&price>prior.exit&&pos(prior.initialStop)&&
    Number.isSafeInteger(prior.openedMs)&&prior.openedMs<prior.closedMs&&now-prior.closedMs<=6*3600000&&
    micro.independent===false&&!(episode?.symbol===symbol&&episode.asOfMs===now&&episode.state==='FRESH_BASE_PROVEN')){
   const step5=300000,end=Math.floor(now/step5)*step5,first=Math.floor(prior.closedMs/step5)*step5;
   const all5=confirmed(stream?.closedWindow?.(symbol,'5m',144,now)||[],symbol,'5m',now);
   const after=all5.filter(b=>b.marketOpenTimeMs>=first);
   const paidBars=all5.filter(b=>b.marketOpenTimeMs>=Math.ceil(prior.openedMs/step5)*step5&&b.marketCloseTimeMs<prior.closedMs);
   if(first<end&&after.length===(end-first)/step5&&after.every((b,i)=>b.marketOpenTimeMs===first+i*step5&&b.low>prior.initialStop)&&paidBars.length){
     const knownHigh=Math.max(...paidBars.map(b=>b.high));
     if(price<knownHigh&&one.close<knownHigh)
       return rec('WAIT_E1_PRIOR_WAVE_ACCEPTANCE',WAIT_E1_PAID,watches,{priorPositionId:prior.positionId,knownPriorHigh:knownHigh,lastClose:one.close,postExitMin:Math.min(...after.map(b=>b.low)),originalFloor:prior.initialStop});
   }
 }
 const op=operational?.symbol===symbol&&operational.asOfMs===now&&operational.setup===setup?operational.frames||{}:{};
 const step={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
 // The larger diagonal must be active on the same clock and price must
 // still be underneath it. A label from a previous cycle is not proof.
 const below=(tf,touches=3)=>{
  const f=op[tf],a=f?.active;
  return f?.state==='BELOW_ACTIVE_LINE'&&f.closedAt===Math.floor(now/step[tf])*step[tf]&&
   a?.breakMs==null&&a?.touches>=touches&&pos(a.projected)&&price<a.projected&&one.close<a.projected;
 };
 // A spring observed earlier is not a license to ignore a later
 // rejected test below BOTH current micro and operational 5m diagonals.
 // Do not penalize a genuine new defended-base route or a single line.
 const recovery=ltbValidity?.independentRecovery;
 const localBelow=tf=>{
  const f=ltbValidity?.[tf==='1m'?'one':'five'],a=f?.activeLtb,step=tf==='1m'?60000:300000;
  return f?.lastCloseMs===Math.floor(now/step)*step&&a?.tf===tf&&a.breakMs==null&&a.touches>=(tf==='1m'?2:3)&&
   pos(a.projected)&&price<a.projected&&one.close<a.projected&&f.lastClose<a.projected&&
   ltbValidity.obstruction?.some(x=>x.id===a.id&&x.tf===tf&&x.projected===a.projected);
 };
 if(setup==='E3'&&micro.independent===true&&ltbValidity?.asOfMs===now&&ltbValidity.state==='VERIFIED_INDEPENDENT_RECOVERY'&&
   Number.isSafeInteger(recovery?.confirmedAt)&&Number.isSafeInteger(micro.micro.testAt)&&
   recovery.confirmedAt<micro.micro.testAt&&micro.micro.testAt<=micro.micro.closeAt&&
   micro.micro.state==='DEVOLVEU_TESTE_1M'&&BOX.has(box.state)&&price<box.ceiling&&one.close<box.ceiling&&
   !(episode?.symbol===symbol&&episode.asOfMs===now&&episode.evidence?.route==='STOP_NEW_DEFENDED_BASE')&&
   localBelow('1m')&&localBelow('5m'))
  return rec('WAIT_E3_RECOVERY_REJECTED',WAIT_E3_RECOVERY,watches,{previousRecoveryAt:recovery.confirmedAt,rejectedTestAt:micro.micro.testAt,lastClose:one.close,boxCeiling:box.ceiling});
 // A previous "independent" micro trigger is not authorization to
 // ignore currently active diagonals after a failed local support.
 if(setup==='E3'&&prior&&BOX.has(box.state)&&price<box.ceiling&&one.close<box.ceiling&&below('5m')&&
    ltbValidity?.asOfMs===now&&localBelow('1m')){
   const h=describeFractal(closedFractal(stream,symbol,'1h',now));
   const failedRetry=prior.reason==='STOP LOSS'&&Number.isFinite(prior.mfeReceiptPct)&&prior.mfeReceiptPct<2&&
     h&&['FALSE_BREAK','INVALIDATION'].includes(h.event);
   const protectedRetry=micro.independent===true&&UNCONFIRMED.has(micro.micro.state)&&
     ['STOP 0x0 / ESCADA','STOP ESTRUTURAL SURF'].includes(prior.reason)&&prior.netUsd>=-.005&&
     ltbValidity.state==='LOCAL_STRUCTURE_INVALIDATED'&&ltbValidity.fiveLossRecent===true&&
     ltbValidity.fiveBaseIntact!==true&&price>prior.exit;
   if(failedRetry||protectedRetry)
     return rec('WAIT_RELOAD_ACTIVE_DIAGONALS',WAIT_E3_RECOVERY,watches,{priorPositionId:prior.positionId,
       lastClose:one.close,boxCeiling:box.ceiling,hour:h?.event??null,failedAt:ltbValidity.failedAt??null});
 }
 // A protected close did not invalidate its root. A new higher buy
 // while both larger and micro structures reject is not a renewed leg.
 if(prior&&['STOP 0x0 / ESCADA','STOP ESTRUTURAL SURF'].includes(prior.reason)&&prior.netUsd>=-.005&&
    episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&
    episode.state==='REPEAT_MACRO_MICRO_REJECTION'&&episode.floor?.state==='ORIGINAL_FLOOR_HELD_CLOSED'&&
    micro.independent===false&&box.state==='NO_CROSS'&&UNCONFIRMED.has(micro.micro.state)&&
    price>prior.exit&&price<box.ceiling&&one.close<box.ceiling){
   const h=describeFractal(closedFractal(stream,symbol,'1h',now));
   if(h&&['FALSE_BREAK','INVALIDATION'].includes(h.event))
     return rec('WAIT_INTACT_ROOT_REJECTION',WAIT_CONTEXT,watches,{priorPositionId:prior.positionId,
       anchorPositionId:episode.anchorPositionId,lastClose:one.close,hour:h.event});
 }
 // Paid-root identity is already proven by the canonical episode and
 // its contiguous tape. Fresh local acceptance can still be a reload
 // inside a rejected larger range, not a new independent trend.
 if(prior?.netUsd>0&&paidWave?.symbol===symbol&&paidWave.asOfMs===now&&
    paidWave.state==='PAID_WAVE_BELOW_LEADER'&&paidWave.anchorPositionId===prior.positionId&&
    paidWave.aboveExit===true&&pos(paidWave.leader)&&price<paidWave.leader&&one.close<paidWave.leader&&
    episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&
    episode.floor?.state==='ORIGINAL_FLOOR_HELD_CLOSED'&&episode.state!=='FRESH_BASE_PROVEN'&&
    micro.independent===false){
   const h=describeFractal(closedFractal(stream,symbol,'1h',now)),four=describeFractal(closedFractal(stream,symbol,'4h',now));
   const d=describeFractal(closedFractal(stream,symbol,'1d',now));
   if(h&&['RANGE','FALSE_BREAK','INVALIDATION'].includes(h.event)&&four?.event==='FALSE_BREAK'&&d?.event==='INVALIDATION')
     return rec('WAIT_PAID_WAVE_RELOAD',WAIT_PAID,watches,{route:'PAID_ROOT_INTACT_MACRO_REJECTED',
       priorPositionId:prior.positionId,leader:paidWave.leader,lastClose:one.close,hour:h.event,fourHour:four.event,daily:d.event});
 }
 // A one-minute spring is useful, but not a new paid-parent leg
 // while the operational diagonal and rejected hourly range are active.
 if(prior&&paidWave?.symbol===symbol&&paidWave.asOfMs===now&&paidWave.state==='PAID_WAVE_BELOW_LEADER'&&
    paidWave.anchorPositionId===prior.positionId&&paidWave.aboveExit===true&&prior.partialStage>=1&&prior.netUsd>0&&
    pos(paidWave.leader)&&price<paidWave.leader&&one.close<paidWave.leader&&
    BOX.has(box.state)&&price<box.ceiling&&one.close<box.ceiling&&below('5m')){
   const h=describeFractal(closedFractal(stream,symbol,'1h',now)),four=describeFractal(closedFractal(stream,symbol,'4h',now));
   const f=describeFractal(closedFractal(stream,symbol,'5m',now));
   const accepted=x=>['ACCEPTED','DEFENDED_RETEST'].includes(x?.event);
   if(h&&['FALSE_BREAK','INVALIDATION'].includes(h.event)&&four&&f&&!accepted(four)&&!accepted(f))
     return rec('WAIT_PAID_PARENT_HOUR_REJECTED',WAIT_PAID,watches,{priorPositionId:prior.positionId,
       leader:paidWave.leader,lastClose:one.close,hour:h.event});
 }
 // Protect the initial 0x0 policy, but do not buy the same unpaid wave
 // higher while the original floor held and two macro LTBs are unresolved.
 if(setup==='E2'&&prior?.reason==='STOP 0x0 / ESCADA'&&prior.partialStage===0&&prior.netUsd>=-.005&&price>prior.exit&&
   episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&
   episode.floor?.state==='ORIGINAL_FLOOR_HELD_CLOSED'&&episode.state!=='FRESH_BASE_PROVEN'&&
   micro.independent===false&&UNCONFIRMED.has(micro.micro.state)&&BOX.has(box.state)&&price<box.ceiling&&one.close<box.ceiling&&
   below('1h')&&below('4h'))
  return rec('WAIT_E2_UNPAID_WAVE_ACCEPTANCE',WAIT_E2_UNPAID,watches,{priorPositionId:prior.positionId,priorExit:prior.exit,lastClose:one.close,boxCeiling:box.ceiling});
 const frames=dominant?.frames||{},ready=dominant?.symbol===symbol&&dominant.asOfMs===now&&dominant.ready===true&&Object.keys(DEPTH).every(tf=>full(frames[tf],tf,now));
 const declined=ready&&frames['4h'].state==='POST_WAVE_DECLINE'&&frames['1d'].state==='POST_WAVE_DECLINE'&&frames['1h'].state==='STRUCTURE_UNRESOLVED';
 if(declined&&(below('1h')||(below('4h')&&below('15m'))))
  return rec('WAIT_MAJOR_DECLINE_LTB',WAIT_DECLINE,watches,{hour:frames['1h'].state,fourHour:frames['4h'].state,daily:frames['1d'].state,lines:['15m','1h','4h'].filter(tf=>below(tf))});
 // Do not restart the same failed thesis just because another engine
 // reports a fresh trigger. Require two actual hard stops, overlapping
 // entry boxes, and BOTH unresolved dominant diagonals.
 const stops=recent.filter(x=>now-x.closedMs<=6*3600000&&x.reason==='STOP LOSS').slice(0,2);
 if(stops.length===2&&['NO_CROSS','RETURNED'].includes(box.state)&&UNCONFIRMED.has(micro.micro.state)&&
  stops.every(x=>Number.isFinite(x.mfeReceiptPct)&&x.mfeReceiptPct>=0&&x.mfeReceiptPct<2&&pos(x.entryBox?.floor)&&pos(x.entryBox?.ceiling)&&x.entryBox.floor<x.entryBox.ceiling)&&below('15m')&&below('1h',2)){
  const lo=Math.max(box.floor,...stops.map(x=>x.entryBox.floor)),hi=Math.min(box.ceiling,...stops.map(x=>x.entryBox.ceiling));
  if(lo<=price&&price<hi&&one.close<hi)
   return rec('WAIT_REPEATED_BOX_LTB',WAIT_REPEAT,watches,{priorPositionIds:stops.map(x=>x.positionId),floor:lo,ceiling:hi,lastClose:one.close});
 }
 // A micro spring following a hard stop can be a legitimate E2/E3
 // recovery. It does not certify a ROOT E1 ignition if it remains
 // inside the same failed box. Release on actual acceptance, distinct
 // range or sampled accepted liquidation (checked above).
 if(setup==='E1'&&prior?.reason==='STOP LOSS'&&now-prior.closedMs<=6*3600000&&
    Number.isFinite(prior.mfeReceiptPct)&&prior.mfeReceiptPct>=0&&prior.mfeReceiptPct<1&&
    pos(prior.entryBox?.floor)&&pos(prior.entryBox?.ceiling)&&prior.entryBox.floor<prior.entryBox.ceiling&&
    BOX.has(box.state)&&UNCONFIRMED.has(micro.micro.state)){
   const lo=Math.max(box.floor,prior.entryBox.floor),hi=Math.min(box.ceiling,prior.entryBox.ceiling);
   if(lo<=price&&price<hi&&one.close<hi)
     return rec('WAIT_E1_FAILED_BOX_RECLAIM',WAIT_E1_STOP,watches,{priorPositionId:prior.positionId,commonFloor:lo,commonCeiling:hi,lastClose:one.close});
 }
 // A rejected 15m breakout and active 15m diagonal are the same
 // invalidated thesis even when the local panel grants an ignition.
 if(BOX.has(box.state)&&price<box.ceiling&&one.close<box.ceiling&&below('15m')){
   const q=describeFractal(closedFractal(stream,symbol,'15m',now));
   const f=confirmed(stream?.closedWindow?.(symbol,'5m',3,now)||[],symbol,'5m',now);
   const h=describeFractal(closedFractal(stream,symbol,'1h',now));
   const four=describeFractal(closedFractal(stream,symbol,'4h',now));
   const accepted=x=>['ACCEPTED','DEFENDED_RETEST'].includes(x?.event);
   if(q&&['FALSE_BREAK','INVALIDATION'].includes(q.event)&&h&&four&&!accepted(h)&&!accepted(four)&&f.length===3&&
      f.every(b=>pos(b.volume)&&Number.isFinite(b.observedBuyQuote)&&b.observedBuyQuote>=0&&b.observedBuyQuote<=b.volume)&&
      f.reduce((n,b)=>n+b.observedBuyQuote,0)<.5*f.reduce((n,b)=>n+b.volume,0))
       return rec('WAIT_FAILED_15M_RECLAIM',WAIT_CONTEXT,watches,{frame:q.event,priorCeiling:box.ceiling,lastClose:one.close});
 }
 // Two failed trade theses in the very same price box: collect prospective
 // evidence, do not blanket-veto fresh recovery or all repeats.
 if(['E2','E3'].includes(setup)&&['NO_CROSS','RETURNED'].includes(box.state)&&recent.length>=2&&
  recent.slice(0,2).every(x=>x.reason==='STOP LOSS'&&Number.isFinite(x.mfeReceiptPct)&&x.mfeReceiptPct>=0&&x.mfeReceiptPct<1&&pos(x.entryBox?.floor)&&pos(x.entryBox?.ceiling)&&x.entryBox.floor<x.entryBox.ceiling)){
  const lo=Math.max(box.floor,...recent.slice(0,2).map(x=>x.entryBox.floor)),hi=Math.min(box.ceiling,...recent.slice(0,2).map(x=>x.entryBox.ceiling));
  if(lo<=price&&price<hi&&one.close<hi)watches.push('REPEATED_FAILED_SAME_BOX');
 }
 const proof=legacyReceipt?.ltbProof||legacyReceipt?.ltbContextProof, ph=String(phase||'').replace(/^F/,'');
 if(setup==='E3'&&legacyOriginal?.bucket==='E2_PULLBACK'&&legacyOriginal?.chosenEngine?.bucket==='E3_NEW_OPPORTUNITY'&&['5','6'].includes(ph)&&
  legacyReceipt?.symbol===symbol&&legacyReceipt.decidedMs===now&&proof?.tf==='4h'&&Number.isSafeInteger(proof.breakMs)&&proof.breakMs<=Math.floor(now/TFS['4h'])*TFS['4h']-TFS['4h']&&
  box.state==='ABOVE'&&micro.independent===false)watches.push('MATURE_PULLBACK_PROMOTED_TO_OLD_E3');
 // A stopped wave, original floor known lost BEFORE this new decision,
 // and a returned box with no actual 1m acceptance. A micro spring label
 // alone cannot certify a new wave after this concrete contradiction.
 if(setup==='E3'&&prior?.reason==='STOP LOSS'&&episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorPositionId===prior.positionId&&
  episode.floor?.state==='ORIGINAL_FLOOR_LOST'&&box.state==='RETURNED'&&UNCONFIRMED.has(micro.micro.state)&&one.close<=box.ceiling)
  return rec('WAIT_STOP_RETURNED_BOX_RECLAIM',WAIT_RETURN,watches,{priorPositionId:prior.positionId,level:box.ceiling,lastClose:one.close});
 // The two independent macro clocks both show failed prior legs. A 1h
 // defended/accepted recovery, actual box acceptance or observed short
 // liquidation releases the route; newer E1/E2 remain untouched.
 if(setup==='E3'&&ready&&POST.has(frames['4h'].state)&&POST.has(frames['1d'].state)&&!HOUR_RECOVERY.has(frames['1h'].state)&&
  BOX.has(box.state)&&one.close<=box.ceiling&&price<=box.ceiling)
  return rec('WAIT_DOMINANT_CYCLE_RECOVERY',WAIT_MACRO,watches,{daily:frames['1d'].state,fourHour:frames['4h'].state,hour:frames['1h'].state,level:box.ceiling,lastClose:one.close});
 // A failed reload can be cheaper than the last entry and still be a
 // repeat of the same paid parent (MAGMA). A positive taker ratio alone
 // is not acceptance of a fresh range (VVV). Extend the existing paid
 // wave wait, after the other proven routes, only with an exact native
 // decision receipt and contiguous closed price evidence. Legacy imports
 // without a receipt are intentionally not actionable (FRAX control).
 if(paidWave?.symbol===symbol&&paidWave.asOfMs===now&&paidWave.state==='PAID_WAVE_BELOW_LEADER'&&
   typeof paidWave.anchorPositionId==='string'&&paidWave.anchorPositionId&&
   Number.isSafeInteger(paidWave.anchorClosedMs)&&paidWave.anchorClosedMs<prior?.closedMs&&
   pos(paidWave.leader)&&price<paidWave.leader&&one.close<paidWave.leader&&
   prior?.reason==='STOP LOSS'&&Number.isFinite(prior.netUsd)&&prior.netUsd<0&&
   Number.isFinite(prior.mfeReceiptPct)&&prior.mfeReceiptPct>=0&&prior.mfeReceiptPct<2&&
   legacyReceipt?.symbol===symbol&&legacyReceipt.setup===setup&&
   legacyReceipt.kind==='PAPER_LEGACY_V14_INTRABAR'&&legacyReceipt.decidedMs===now&&
   micro.independent===false&&BOX.has(box.state)&&UNCONFIRMED.has(micro.micro.state)&&one.close<box.ceiling){
   const read=(sym,tf,n)=>confirmed(stream?.closedWindow?.(sym,tf,n,now)||[],sym,tf,now);
   const m=read(symbol,'1m',5),own=read(symbol,'1h',2),btc=read('BTCUSDT','1h',2);
   const relative=own.length===2&&btc.length===2&&own[1].marketCloseTimeMs===btc[1].marketCloseTimeMs?
     100*(own[1].close/own[0].close-btc[1].close/btc[0].close):null;
   if(m.length===5&&m[4].close===one.close&&m[4].close<=Math.max(...m.slice(0,-1).map(b=>b.high))&&
     Number.isFinite(relative)&&relative<5)
     return rec('WAIT_PAID_WAVE_RELOAD',WAIT_PAID,watches,{route:'FAILED_RELOAD_WITHOUT_NEW_ACCEPTANCE',
       priorPositionId:paidWave.anchorPositionId,latestPositionId:prior.positionId,
       anchorClosedMs:paidWave.anchorClosedMs,knownPriorHigh:paidWave.leader,
       priorMfePct:prior.mfeReceiptPct,lastClose:one.close,boxCeiling:box.ceiling,
       relativePct:relative,receiptEventId:legacyReceipt.eventId??null});
 }
 // Existing cycle authority consumes the already collected positioning
 // path only when native receipts and the exact closed price clocks agree.
 // This is a contradiction of the late expansion, not an LSR cutoff,
 // and neither a new strategy nor a change to sizing/stop/partials.
 // Late price reclaim: use the existing 1m/1h structural authority
 // and BTC comparison, not a volume ranking or a percentage by itself.
 // Same route releases on a fresh accepted box or observed liquidation.
 if(micro.independent===false&&BOX.has(box.state)&&UNCONFIRMED.has(micro.micro.state)&&one.close<box.ceiling){
   const read=(sym,tf,n)=>confirmed(stream?.closedWindow?.(sym,tf,n,now)||[],sym,tf,now);
   const m=read(symbol,'1m',65),own=read(symbol,'1h',24),btc=read('BTCUSDT','1h',2);
   if(m.length===65&&m.at(-1).close===one.close&&own.length===24&&btc.length===2&&
      own.at(-1).marketCloseTimeMs===btc.at(-1).marketCloseTimeMs){
     const noFresh=one.close<=Math.max(...m.slice(-6,-1).map(b=>b.high));
     const priorRoof=Math.max(...m.slice(0,-5).map(b=>b.high));
     const expansion=100*(price/Math.min(...own.map(b=>b.low))-1);
     const relative=100*(own.at(-1).close/own.at(-2).close-btc[1].close/btc[0].close);
     const four=describeFractal(closedFractal(stream,symbol,'4h',now));
     // Accepted larger structure is a legitimate reload despite weak local candles.
     if(four&&!['ACCEPTED','DEFENDED_RETEST'].includes(four.event)&&noFresh&&price<priorRoof&&one.close<priorRoof&&expansion>=20&&relative<0)
       return rec('WAIT_EXPANSION_CONTEXT_RECLAIM',WAIT_CONTEXT,watches,{route:'LATE_EXPANSION_WITHOUT_FRESH_ACCEPTANCE',
         expansion24Pct:expansion,relativePct:relative,priorRoof,lastClose:one.close});
   }
 }
 const fuel=liquidation?.positioning?.hourly;
 const anchor=Math.floor((now-3600000)/3600000)*3600000;
 if(micro.independent===false&&BOX.has(box.state)&&UNCONFIRMED.has(micro.micro.state)&&one.close<box.ceiling&&fuel?.source==='BINANCE_USDM_OI_CONTRACTS_AND_GLOBAL_ACCOUNTS_LSR'&&
    fuel.symbol===symbol&&fuel.asOfMs===now&&fuel.end===anchor&&fuel.points?.length===4&&
    fuel.points.every((p,i)=>p.at===anchor-[0,1,4,24][i]*3600000&&pos(p.oi)&&pos(p.lsr))){
   const read=(sym,tf,n)=>confirmed(stream?.closedWindow?.(sym,tf,n,now)||[],sym,tf,now);
   const m=read(symbol,'1m',5),own=read(symbol,'1h',24),btc=read('BTCUSDT','1h',2);
   const [curr,,four]=fuel.points;
   if(m.length===5&&m.at(-1).close===one.close&&m.at(-1).close<=Math.max(...m.slice(0,-1).map(b=>b.high))&&
      own.length===24&&btc.length===2&&own.at(-1).marketCloseTimeMs===btc.at(-1).marketCloseTimeMs){
     const expansion=100*(Math.max(...own.map(b=>b.high))/own[0].open-1);
     const relative=100*(own.at(-1).close/own.at(-2).close-btc[1].close/btc[0].close);
     const oi4=100*(curr.oi/four.oi-1),lsr4=100*(curr.lsr/four.lsr-1);
     if(expansion>=10&&relative<0&&oi4<=0&&lsr4>0)
       return rec('WAIT_EXPANSION_CONTEXT_RECLAIM',WAIT_CONTEXT,watches,{expansion24Pct:expansion,relativePct:relative,
         oi4Pct:oi4,lsr4Pct:lsr4,positioningEnd:anchor,lastClose:one.close,route:'WEAK_POSITIONING_WITHOUT_FRESH_IGNITION'});
   }
 }
 return rec(watches.length?'SHADOW_CONTEXT_CONTRADICTION':ready?'CONTEXT_PROOF_NOT_CONTRADICTED':'DOMINANT_HISTORY_WARMING',null,watches);
}
function applyCycleEntry(result,receipt){
 const radar=result?.radarEntry,a=radar?.structureAudit;if(!a||!receipt)return result;
 a.cycleEntry=receipt;
 if(!result.signal||!receipt.defer||![WAIT_MACRO,WAIT_RETURN,WAIT_DECLINE,WAIT_REPEAT,WAIT_PAID,WAIT_E1_PAID,WAIT_E1_STOP,WAIT_E3_RECOVERY,WAIT_E2_UNPAID,WAIT_CONTEXT].includes(receipt.reason)||!a.entryDecision)return result;
 const reason=receipt.reason;a.entryDecision.executionVeto=reason;a.firstEffectiveVeto=reason;
 radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+reason;radar.plan={...radar.plan,valid:false};
 return {...result,signal:null,veto:reason};
}
module.exports={observeCycleEntry,applyCycleEntry,WAIT_MACRO,WAIT_RETURN,WAIT_DECLINE,WAIT_REPEAT,WAIT_PAID,WAIT_E1_PAID,WAIT_E1_STOP,WAIT_E3_RECOVERY,WAIT_E2_UNPAID,WAIT_CONTEXT};

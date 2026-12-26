'use strict';
// PAPER timing only. A new setup is not a new wave. Causal final 1m bars
// connect the last canonical closed position to a fresh candidate; the
// original risk/selection/exit logic remains authoritative.
const MIN=60000,CAP=320;
const WAIT='PAPER_WAIT_PRIOR_WAVE_CEILING_ACCEPTANCE';
const pos=x=>Number.isFinite(x)&&x>0;
const native=new Set(['BINANCE_USDM_PUBLIC_WS','BINANCE_USDM_PUBLIC_REST','BINANCE_USDM_RECORDER_WS']);
const valid=(b,s,t,now)=>b?.marketSymbol===s&&b.marketTf==='1m'&&b.marketSource==='BINANCE_USDM'&&native.has(b.marketTransport)&&
 b.marketOpenTimeMs===t&&b.marketCloseTimeMs===t+MIN-1&&Number.isSafeInteger(b.marketObservedAtMs)&&b.marketObservedAtMs>=t+MIN&&b.marketObservedAtMs<=now&&
 [b.open,b.high,b.low,b.close].every(pos)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
function window(stream,symbol,now){
 const rows=stream?.closedWindow?.(symbol,'1m',CAP,now)||[];
 return new Map(rows.filter(b=>b&&Number.isSafeInteger(b.marketOpenTimeMs)).map(b=>[b.marketOpenTimeMs,b]));
}
function exact(map,symbol,first,end,now){
 if(!Number.isSafeInteger(first)||!Number.isSafeInteger(end)||first>=end||end-first>CAP*MIN)return null;
 const rows=[];for(let t=first;t<end;t+=MIN){const b=map.get(t);if(!valid(b,symbol,t,now))return null;rows.push(b);}
 return rows;
}
function peakFrom(map,prior,now){
 if(!Number.isSafeInteger(prior?.openedMs)||!Number.isSafeInteger(prior.closedMs)||prior.openedMs>=prior.closedMs||prior.closedMs>now)return null;
 const first=Math.ceil(prior.openedMs/MIN)*MIN,end=Math.floor(prior.closedMs/MIN)*MIN;
 const rows=exact(map,prior.symbol,first,end,now);if(!rows)return null;
 return {positionId:prior.positionId,first,through:end,observedAt:now,samples:rows.length,price:Math.max(...rows.map(b=>b.high))};
}
function captureClosedPeak(prior,stream,now){
 return prior&&peakFrom(window(stream,prior.symbol,now),prior,now);
}
function matchedPeak(p,prior,now){
 const first=Math.ceil(prior.openedMs/MIN)*MIN,end=Math.floor(prior.closedMs/MIN)*MIN;
 return p?.positionId===prior.positionId&&p.first===first&&p.through===end&&p.samples===(end-first)/MIN&&p.samples>0&&p.samples<=CAP&&
 Number.isSafeInteger(p.observedAt)&&p.observedAt>=prior.closedMs&&p.observedAt<=now&&pos(p.price);
}
function observedLiquidation(liq,symbol,now){
 return liq?.symbol===symbol&&liq.asOfMs===now&&liq.accepted===true&&liq.stage==='UPPER_SWEEP_OBSERVED_ACCEPTED'&&pos(liq.nearShortUsd);
}
function observeWaveCeiling({symbol,setup,now,price,stop,prior,stream,micro,episode,reentry,liquidation,enabled=true}={}){
 if(!['E1','E2','E3'].includes(setup)||!Number.isSafeInteger(now)||!pos(price)||!pos(stop)||price<=stop)return null;
 const rec=(state,extra={})=>({version:1,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',symbol,setup,asOfMs:now,state,
 reason:state==='WAIT_PRIOR_WAVE_CEILING_ACCEPTANCE'?WAIT:null,defer:enabled&&state==='WAIT_PRIOR_WAVE_CEILING_ACCEPTANCE',...extra});
 if(prior?.symbol!==symbol||!['STOP 0x0 / ESCADA','STOP ESTRUTURAL SURF'].includes(prior.reason)||
  !Number.isSafeInteger(prior.closedMs)||prior.closedMs>=now||!pos(prior.exit)||!pos(prior.initialStop)||price<=prior.exit||price<=prior.initialStop)
  return rec('CONTEXT_UNAVAILABLE_OR_NEW_EPISODE');
 if(micro?.at!==now||micro.setup!==setup||typeof micro.independent!=='boolean'||!['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M','ACIMA_TETO_1M','ACIMA_NIVEL_RECUPERADO'].includes(micro.micro?.state))
  return rec('MICRO_EVIDENCE_UNAVAILABLE');
 if(micro.independent===true||episode?.symbol===symbol&&episode.asOfMs===now&&episode.state==='FRESH_BASE_PROVEN'||
  reentry?.sourcePositionId===prior.positionId&&reentry.status==='READY'&&reentry.newWave===true&&Number.isSafeInteger(reentry.confirmedMs)&&reentry.confirmedMs>prior.closedMs&&reentry.confirmedMs<=now)
  return rec('INDEPENDENT_BASE_PRESERVED');
 if(observedLiquidation(liquidation,symbol,now))return rec('OBSERVED_LIQUIDATION_PRESERVED');
 const map=window(stream,symbol,now),end=Math.floor(now/MIN)*MIN,first=Math.floor(prior.closedMs/MIN)*MIN;
 const since=exact(map,symbol,first,end,now);
 if(!since)return rec('CONTINUITY_UNAVAILABLE');
 if(since.some(b=>b.low<=prior.initialStop))return rec('PRIOR_FLOOR_LOST');
 const peak=matchedPeak(prior.nativePeak,prior,now)?prior.nativePeak:peakFrom(map,prior,now);
 if(!peak)return rec('PRIOR_PEAK_UNAVAILABLE');
 const last=since.at(-1);
 if(micro.micro.closeAt!==last.marketCloseTimeMs+1)return rec('MICRO_CLOCK_MISMATCH');
 const roomR=(peak.price-price)/(price-stop);
 const evidence={priorPositionId:prior.positionId,priorClosedMs:prior.closedMs,priorPeak:peak.price,priorPeakThrough:peak.through,priorInitialStop:prior.initialStop,postExitMin:Math.min(...since.map(b=>b.low)),barsBetween:since.length,lastClose:last.close,roomR};
 return rec(roomR>0&&roomR<1&&last.close<peak.price?'WAIT_PRIOR_WAVE_CEILING_ACCEPTANCE':'ROOM_OR_FRESH_CEILING_ACCEPTANCE',evidence);
}
function applyWaveCeiling(result,receipt){
 const radar=result?.radarEntry,a=radar?.structureAudit;if(!a||!receipt)return result;
 a.waveCeiling=receipt;
 if(!result.signal||!receipt.defer||receipt.reason!==WAIT||!a.entryDecision)return result;
 a.entryDecision.executionVeto=WAIT;a.firstEffectiveVeto=WAIT;
 radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+WAIT;radar.plan={...radar.plan,valid:false};
 return {...result,signal:null,veto:WAIT};
}
module.exports={observeWaveCeiling,applyWaveCeiling,captureClosedPeak,observedLiquidation,WAIT};

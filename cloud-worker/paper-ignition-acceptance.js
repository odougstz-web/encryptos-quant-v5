'use strict';
// PAPER only. The existing E1/E2/E3 strategy still chooses the candidate.
// An unchallenged range plus declining observed demand is context, not a
// global taker/EMA/OI threshold. Only an independently observed micro
// rejection can temporarily defer a qualified E2/E3 execution.
const {confirmed}=require('./paper-agent-context');
const WAIT='PAPER_WAIT_IGNITION_ACCEPTANCE';
const WAIT_RETURN='PAPER_WAIT_RETURNED_RANGE_RECLAIM';
const pos=x=>Number.isFinite(x)&&x>0;
const median=a=>{const t=[...a].sort((x,y)=>x-y),i=Math.floor(t.length/2);return t.length%2?t[i]:(t[i-1]+t[i])/2;};
function observedDemand(rows,symbol,now,price){
  const tape=confirmed(rows,symbol,'5m',now).slice(-12);
  if(tape.length!==12||!pos(price)||!tape.every(b=>pos(b.quoteVolume)&&Number.isFinite(b.observedBuyQuote)&&
    b.observedBuyQuote>=0&&b.observedBuyQuote<=b.quoteVolume))return null;
  const prior=tape.slice(0,9),recent=tape.slice(9);
  const ceiling=Math.max(...prior.map(b=>b.high)),floor=Math.min(...prior.map(b=>b.low));
  const buyShare=recent.reduce((a,b)=>a+b.observedBuyQuote,0)/recent.reduce((a,b)=>a+b.quoteVolume,0);
  const volumeRatio=recent.reduce((a,b)=>a+b.quoteVolume,0)/recent.length/median(prior.map(b=>b.quoteVolume));
  const rangeUntested=price<ceiling&&recent.every(b=>b.high<ceiling);
  const tested=recent.findLast(b=>b.high>ceiling);
  const returned=price<ceiling&&recent.at(-1).close<ceiling&&Boolean(tested);
  const testLost=returned&&tested.marketOpenTimeMs<recent.at(-1).marketOpenTimeMs&&
    recent.at(-1).close<tested.low&&price<Math.max(tested.open,tested.close);
  return {source:'BINANCE_USDM_CLOSED_5M',firstOpenMs:tape[0].marketOpenTimeMs,lastCloseMs:tape.at(-1).marketCloseTimeMs+1,
    samples:12,ceiling,floor,buyShare,volumeRatio,rangeUntested,returned,testLost,
    failedTest:returned?{at:tested.marketCloseTimeMs+1,low:tested.low,bodyHigh:Math.max(tested.open,tested.close)}:null,
    weak:rangeUntested&&buyShare<0.5&&volumeRatio<1};
}
function observeIgnitionAcceptance({symbol,now,price,setup,rows,stream,context,micro,episode,reentry,enabled=false}={}){
  if(!Number.isSafeInteger(now)||!pos(price)||!['E2','E3'].includes(setup))return null;
  const input=rows??stream?.closedWindow?.(symbol,'5m',12,now)??[];
  const demand=observedDemand(input,symbol,now,price);
  const result=(state,reason,wait=false)=>({version:1,mode:enabled?'PAPER_SELECTIVE':'SHADOW_ONLY',symbol,asOfMs:now,state,reason,
    defer:enabled&&wait,demand,setup});
  if(!demand)return result('DATA_UNAVAILABLE','CLOSED_5M_DEMAND_UNAVAILABLE');
  if(!demand.weak&&!demand.returned)return result('DEMAND_NOT_CONTRADICTED','NO_WEAK_UNTESTED_RANGE');
  // A completed range acceptance, a measured accepted short-liquidation
  // sequence, or a paid mature wave with its defended floor intact is not
  // a new ignition. Preserve all original strategy paths in these cases.
  const aligned=context?.asOfMs===now&&micro?.at===now;
  const rejection=aligned&&['INVALIDATION','FALSE_BREAK'].includes(context?.structure?.['1m']);
  const noCross=aligned&&micro?.box?.state==='NO_CROSS'&&micro?.micro?.state!=='WARMUP';
  const liquidation=context?.liquidationWave;
  if(aligned&&liquidation?.symbol===symbol&&liquidation?.asOfMs===now&&liquidation?.accepted===true)
    return result('EXEMPT_ACCEPTED_LIQUIDATION','OBSERVED_LIQUIDATION_ACCEPTANCE');
  const paid=episode?.symbol===symbol&&episode.asOfMs===now&&episode.priorNetUsd>0&&
    episode.floor?.state==='ORIGINAL_FLOOR_HELD_CLOSED'&&
    ['SUSTAINED','PULLBACK','RESUMPTION','EXPANSION'].includes(context?.state);
  if(paid)return result('EXEMPT_MATURE_WAVE','PAID_WAVE_FLOOR_HELD');
  // E3 following a real returned 5m test is still armed when its test
  // low has been lost and neither the micro box nor its own test has
  // accepted the price again. A wick alone, a defended retest or a
  // proven independent new base does not trigger the deferral.
  if(demand.returned){
    if(setup==='E3'&&demand.testLost&&noCross&&micro.independent===false&&
      ['SEM_CONFIRMACAO_1M','DEVOLVEU_TESTE_1M'].includes(micro.micro?.state))
      return result('WAIT_RETURNED_RANGE',WAIT_RETURN,true);
    return result('RETURNED_RANGE_OBSERVE','RANGE_TEST_RETURNED');
  }
  // Independent recovery is ordinarily preserved. Exception: an actual
  // prior hard stop, a new local recovery, and a freshly rejected 1m
  // structure with a still-unvisited 5m range / declining demand.
  const repeatHard=setup==='E3'&&episode?.symbol===symbol&&episode.asOfMs===now&&
    episode.priorReason==='STOP LOSS'&&reentry?.kind==='HARD_STOP'&&reentry?.status==='READY'&&
    reentry.route==='STOP_NEW_DEFENDED_BASE'&&reentry.sourcePositionId===episode.priorPositionId&&
    reentry.confirmedMs>episode.priorClosedMs&&reentry.confirmedMs<=now;
  if(rejection&&noCross&&(micro.independent===false||repeatHard))
    return result('WAIT_ACCEPTANCE',WAIT,true);
  return result('WEAK_FLOW_OBSERVE','UNTESTED_RANGE_WEAK_DEMAND');
}
function applyIgnitionAcceptance(result,receipt){
  if(!result?.radarEntry?.structureAudit||!receipt)return result;
  const radar=result.radarEntry,a=radar.structureAudit;
  a.ignitionAcceptance=receipt;
  if(!result.signal||!receipt.defer||!a.entryDecision||![WAIT,WAIT_RETURN].includes(receipt.reason))return result;
  const reason=receipt.reason;
  a.entryDecision.executionVeto=reason;a.firstEffectiveVeto=reason;
  radar.verdict='VETOED';radar.monitoringState='ARMING';radar.vetoReason='Execução PAPER: '+reason;
  radar.plan={...radar.plan,valid:false};
  return {...result,signal:null,veto:reason};
}
module.exports={observedDemand,observeIgnitionAcceptance,applyIgnitionAcceptance,WAIT,WAIT_RETURN};

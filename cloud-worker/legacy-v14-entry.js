'use strict';
const {describeLotMinimum}=require('./paper-lot-minimum-shadow');
const {createRuntime,REFERENCE_COMMIT}=require('./legacy-v14-runtime.js');
const {validateLegacyPaper}=require('./paper-legacy-live.js');
const {measuredTaker}=require('../js/strategy/shared-e123-decision.js');
const {checkFastLtb,laterQuarter}=require('./paper-fast-ltb');
const {checkTimelineIgnition}=require('./paper-timeline-ignition');
const {structuralRisk,observeWideStop}=require('./paper-structural-risk');
const {inspectEntryTrap}=require('./paper-entry-trap');
const {readLocalInvalidation,refineTrendlinePack,lineEvidence,confirmedIndependentSpring,confirmedDefendedNewBase,WAIT:WAIT_FRESH_STRUCTURE,WAIT_PULLBACK,WAIT_SWEEP}=require('./paper-ltb-validity');
const {describeWaveLifecycle}=require('./paper-wave-lifecycle');
const {describeLiquidationWave}=require('./paper-liquidation-wave');
const {claimedProof,invalidationFor,ageOf}=require('./paper-wave-memory');
const {readMicroGate}=require('./paper-micro-acceptance');
const {observeE3Refinement}=require('./paper-e3-refinement-shadow');
const PaperExecution=require('../js/strategy/paper-execution.js');
const PERIOD={'1m':60000,'5m':300000,'15m':900000};
const SOURCES=new Set(['DIRECT_USD_M_WEBSOCKET','DIRECT_USD_M','RECOVERED_USD_M_CLOSED_WINDOW']);
const TYPES={E1_BOX_IGNITION:'E1',E2_RELOAD_INCUBATOR:'E2',E3_SWEEP_LTB:'E3'};
const KIND='PAPER_LEGACY_V14_INTRABAR';
const round=(x,n=2)=>Number(x.toFixed(n));
const known=(b,sym,tf)=>b?.marketSource==='BINANCE_USDM'&&b.marketSymbol===sym&&b.marketTf===tf;
function validateTape(rows,sym,tf,at){
  const step=PERIOD[tf], live=rows?.at(-1);
  return step&&rows?.length>=45&&live.marketOpenTimeMs===Math.floor(at/step)*step&&
    live.marketCloseTimeMs===live.marketOpenTimeMs+step-1&&at<live.marketCloseTimeMs&&
    live.marketObservedAtMs>=live.marketOpenTimeMs&&live.marketObservedAtMs<live.marketCloseTimeMs&&
    at-live.marketObservedAtMs>=0&&at-live.marketObservedAtMs<=(tf==='1m'?14000:38000)&&
    measuredTaker(rows.at(-2))&&rows.every((b,i)=>known(b,sym,tf)&&
      b.marketOpenTimeMs===live.marketOpenTimeMs-(rows.length-1-i)*step&&
      b.marketCloseTimeMs===b.marketOpenTimeMs+step-1&&Number.isSafeInteger(b.marketObservedAtMs)&&
      b.marketObservedAtMs<=at&&(i===rows.length-1||b.marketObservedAtMs>b.marketCloseTimeMs)&&
      [b.open,b.high,b.low,b.close].every(x=>Number.isFinite(x)&&x>0)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close));
}
async function evaluateOriginal({candidate,sym,tf,rows,source,failure,nativeInputs,c1h,c4h,btcRows,liquidity,cfg,cooldown,fastStream=null,timelineContext=null,atrPct=null,reentry=null,microTiming=null,microStream=null,invalidatedProofs=null,liquidationObservation=null,liquidationPool=null,clock=()=>Date.now()}){
  const unavailable=reason=>({signal:null,veto:reason,coverageStatus:'DATA_UNAVAILABLE',auditTf:tf,radarEntry:null});
  const at=clock(), live=rows?.at(-1), ts=nativeInputs?.asOfMs;
  if(failure||!SOURCES.has(source)||!validateTape(rows,sym,tf,at)) return unavailable(failure||'LEGADO_V14_HISTORICO_USD_M_INDISPONIVEL');
  if(candidate?.symbol!==sym||!Number.isSafeInteger(ts)||ts<live.marketOpenTimeMs||ts>at||at-ts>120000)
    return unavailable('LEGADO_V14_SNAPSHOT_EASSETS_FORA_DA_VELA');
  const proofs={};
  const captureLtb=(pack,frame,into=proofs)=>{
    const proof=lineEvidence(pack?.brokenLtb||(pack?.ltb?.broken?pack.ltb:null),frame,at);
    if(proof?.breakMs&&proof.breakMs<=at)into[frame]=proof;
    else delete into[frame];
    return pack;
  };
  const runtime=createRuntime({clock:()=>at,ltbEvidenceFilter:captureLtb});
  const tape={};
  tape[sym+':'+tf]=rows;
  tape[sym+':1h']=(c1h||[]).filter(b=>known(b,sym,'1h'));
  tape[sym+':4h']=(c4h||[]).filter(b=>known(b,sym,'4h'));
  tape['BTCUSDT:'+tf]=(btcRows||[]).filter(b=>b.marketSymbol==='BTCUSDT'&&b.marketTf===tf);
  let result=await runtime.audit(candidate,tf,tape,liquidity,true);
  let fastLtb=null,fastLtbCheck=null;
  if(fastStream&&tf==='5m'&&['E2_PULLBACK','E3_NEW_OPPORTUNITY'].includes(candidate.bucket)){
    const check=checkFastLtb({symbol:sym,tf,stream:fastStream,now:at,livePrice:live.close});
    const {event,...diagnostic}=check;
    fastLtbCheck={...diagnostic,...(event?{evidence:event,promotedFromArming:false}:{} )};
    // A coincident 1m confirmation is evidence only when the original
    // engine already approved. Do not put its shorter expiry on a valid
    // legacy receipt, or claim its entry was advanced by the new route.
    if(event&&result.readyToEnter)fastLtbCheck.originalAlreadyQualified=true;
    // Only the E3 timing condition can be satisfied by the new close.
    // Keep the original triad, candle shield, liquidity, plan and ledger.
    if(event&&!result.readyToEnter&&candidate.bucketState==='ARMING'){
      const fast=await runtime.audit({...candidate,bucketState:'TRIGGERED'},tf,tape,liquidity,true);
      if(fast.readyToEnter&&fast.chosenEngine?.id==='E3_SWEEP_LTB'){
        result=fast;
        fastLtb=event;
        fastLtbCheck.promotedFromArming=true;
      } else { fastLtbCheck.legacyRejected=fast.reason||'E3_NAO_CONFIRMADO'; }
    }
  }
  let timelineEntryAssist=null,timelineEntryCheck=null;
  if(!result.readyToEnter&&!reentry&&fastStream&&candidate.bucketState==='ARMING'&&['E1_WAVE_START','E3_NEW_OPPORTUNITY'].includes(candidate.bucket)){
    const check=checkTimelineIgnition({symbol:sym,tf,candidate,stream:fastStream,context:timelineContext,
      now:at,livePrice:live.close,quoteAt:live.marketObservedAtMs});
    timelineEntryCheck={state:check.state};
    if(check.event){
      const accelerated=await runtime.audit({...candidate,bucketState:'TRIGGERED'},tf,tape,liquidity,true);
      if(accelerated.readyToEnter&&TYPES[accelerated.chosenEngine?.id]===check.event.setup){
        result=accelerated;timelineEntryAssist=check.event;timelineEntryCheck.promoted=true;
      }else timelineEntryCheck.legacyRejected=accelerated.reason||'LEGADO_NAO_CONFIRMADO_MESMO_MOLDE';
    }
  }
  const microCheck=!reentry&&microTiming?microTiming.inspect({symbol:sym,now:at,price:live.close,stream:microStream}):null;
  const microRecovery=microCheck?.state==='RECOVERED'?microCheck:null;
  // Recovery is a timing event, never an independent strategy. Recheck the
  // original selected bucket with the same inputs, and only accept that setup.
  const trapObservation=inspectEntryTrap({symbol:sym,now:at,price:live.close,stream:microStream,entryRows:rows,entryTf:tf});
  // If the old broken region has not been recovered, an independently
  // confirmed NEW base can serve as timing proof, but only the original
  // candidate's own strategy may authorize an entry.
  const baseRecovery=trapObservation.status==='NEW_DEFENDED_BASE'&&trapObservation.recovery?.kind==='NEW_DEFENDED_BASE_1M'?trapObservation.recovery:null;
  const recoveryProof=reentry?.kind==='HARD_STOP'&&reentry.status==='READY'?reentry:microRecovery||baseRecovery;
  if(recoveryProof&&!result.readyToEnter&&candidate.bucketState==='ARMING'){
    const expected={E1_WAVE_START:'E1',E2_PULLBACK:'E2',E3_NEW_OPPORTUNITY:'E3'}[candidate.bucket];
    if(expected){
      const retrigger=await runtime.audit({...candidate,bucketState:'TRIGGERED'},tf,tape,liquidity,true);
      if(retrigger.readyToEnter&&TYPES[retrigger.chosenEngine?.id]===expected)result=retrigger;
    }
  }
  let ltbValidity=null, invalidatedOriginal=null, structureWait=false, structureReason=WAIT_FRESH_STRUCTURE;
  const hardSweep=result.readyToEnter&&reentry?.kind==='HARD_STOP'&&reentry.status==='READY'&&reentry.route==='STOP_SWEEP_RECLAIM';
  const checkLtb=result.readyToEnter&&result.chosenEngine?.id==='E3_SWEEP_LTB'&&result.ltbBroken;
  const local=(hardSweep||checkLtb||result.readyToEnter&&result.chosenEngine?.id==='E1_BOX_IGNITION')?readLocalInvalidation({symbol:sym,now:at,price:live.close,stream:microStream,entryRows:rows,entryTf:tf}):null;
  const pullbackTransition=checkLtb&&candidate.bucket==='E2_PULLBACK';
  let effectiveProofs=proofs;
  const memoryBlocked=checkLtb?invalidationFor(claimedProof(proofs,tf),invalidatedProofs,at):null;
  if(checkLtb){
    ltbValidity={version:local.version,asOfMs:at,state:local.state,removed:[]};
    if(memoryBlocked||local.state==='LOCAL_STRUCTURE_INVALIDATED'||(pullbackTransition&&local.one&&local.five&&local.obstruction?.length)){
      Object.assign(ltbValidity,local,...(memoryBlocked?[{memoryBlocked}]:[]));
      const newBase=confirmedDefendedNewBase(reentry,sym,at,live.close);
      const spring=confirmedIndependentSpring({symbol:sym,now:at,price:live.close,stream:microStream,entryRows:rows,entryTf:tf});
      if(newBase||spring||baseRecovery&&!local.obstruction?.some(x=>x.tf==='1m')){
        // Independently proven recovery means this is not merely an old LTB
        // reused as a trigger. Keep the original qualified setup and record
        // the causal recovery instead of cutting a valid wave at a micro dip.
        ltbValidity.state='VERIFIED_INDEPENDENT_RECOVERY';
        ltbValidity.independentRecovery=newBase?{kind:'STOP_NEW_DEFENDED_BASE',confirmedAt:reentry.confirmedMs,
          level:reentry.reclaimHigh,defendedLow:reentry.defendedLow}:spring||baseRecovery;
      }else{
        const revisedProofs={};
        const filtered=createRuntime({clock:()=>at,ltbEvidenceFilter:(pack,frame)=>{
          const refined=refineTrendlinePack(pack,frame,local,at,{pullbackTransition,invalidatedProofs:memoryBlocked?invalidatedProofs:null});
          if(refined.removed)ltbValidity.removed.push(refined.removed);
          return captureLtb(refined.pack,frame,revisedProofs);
        }});
        // Use a new runtime to avoid the original 20s result cache; keep
        // identical candle, eAssets, liquidity, and promoted timing inputs.
        const effectiveCandidate={...candidate,bucketState:result.bucketState};
        const reconsidered=await filtered.audit(effectiveCandidate,tf,tape,liquidity,true);
        if(ltbValidity.removed.length){
          invalidatedOriginal={...result};delete invalidatedOriginal.mlFeature;
          const expected={E1_WAVE_START:'E1',E2_PULLBACK:'E2',E3_NEW_OPPORTUNITY:'E3'}[candidate.bucket];
          const revisedSetup=TYPES[reconsidered.chosenEngine?.id];
          // Do not silently turn a rejected E3 into a different entry from
          // the same candidate. Genuine original E1/E2 buckets may qualify via
          // their own route, or a separate original spring may still win E3.
          structureWait=!reconsidered.readyToEnter||(revisedSetup!=='E3'&&(revisedSetup!==expected||candidate.bucketState!=='TRIGGERED'));
          if(pullbackTransition&&!structureWait&&revisedSetup==='E3'&&!reconsidered.ltbBroken){
            // A separate legacy spring can still qualify, but when it replaces
            // the invalid old pullback proof it must have actually reclaimed
            // its own high on a final native candle. No mandatory 5m wait.
            ltbValidity.independentSpring=null;
            structureWait=true;
          }
          if(memoryBlocked&&revisedSetup==='E3'&&!Object.values(revisedProofs).some(proof=>ageOf(proof,at)<=1))structureWait=true;
          if(structureWait&&memoryBlocked)structureReason='PAPER_E3_ROMPIMENTO_INVALIDADO_AGUARDA_NOVA_BASE';
          else if(structureWait&&pullbackTransition)structureReason=WAIT_PULLBACK;
          effectiveProofs=revisedProofs;
          result=reconsidered;
          ltbValidity.state=structureWait?'WAIT_FRESH_STRUCTURE':'INDEPENDENT_OR_FRESH_PROOF';
          ltbValidity.originalScores=invalidatedOriginal.scores;
          ltbValidity.effectiveScores=result.scores;
        }else if(local.fiveBaseIntact&&local.fiveLossRecent!==true){ltbValidity.state='MICRO_PULLBACK_DEFENDED_5M';}
      }
    }
  }
  // Even a confirmed sweep-candle high is not the opposing trendline.
  // A genuinely independent new defended base follows its existing path.
  // Only the specific hard-stop sweep route waits on a proven intact 1m LTB.
  const sweepResistance=hardSweep&&local?.obstruction?.find(x=>x.tf==='1m');
  if(sweepResistance){
    structureWait=true;structureReason=WAIT_SWEEP;
    ltbValidity={...(ltbValidity||{version:1,asOfMs:at,removed:[]}),state:'WAIT_SWEEP_RESISTANCE',sweepResistance};
  }
  let microGate=null;
  if(result.readyToEnter&&!structureWait&&['E1_BOX_IGNITION','E2_RELOAD_INCUBATOR','E3_SWEEP_LTB'].includes(result.chosenEngine?.id)){
    const independent=Boolean(fastLtb||timelineEntryAssist||microRecovery||baseRecovery&&!local?.obstruction?.some(x=>x.tf==='1m')||confirmedDefendedNewBase(reentry,sym,at,live.close)||
      confirmedIndependentSpring({symbol:sym,now:at,price:live.close,stream:microStream,entryRows:rows,entryTf:tf}));
    microGate=readMicroGate({symbol:sym,now:at,price:live.close,setup:TYPES[result.chosenEngine.id],phase:result.phase,
      stream:microStream,entryRows:rows,entryTf:tf,timelineContext,independent,local});
    if(microGate.defer){structureWait=true;structureReason=microGate.reason;}
  }
  const feature=result.mlFeature;
  delete result.mlFeature;
  const p=result.plan, setup=TYPES[result.chosenEngine?.id], score=result.scores?.[setup]??result.ensembleScore??0;
  const approved=!structureWait&&result.readyToEnter===true&&!!setup&&!!p;
  const receipt=approved?{
    kind:KIND,version:1,referenceCommit:REFERENCE_COMMIT,symbol:sym,side:'LONG',tf,setup,source,
    openMs:live.marketOpenTimeMs,scheduledCloseMs:live.marketCloseTimeMs,observedMs:live.marketObservedAtMs,
    decidedMs:at,contextMs:ts,price:live.close,closed:false,
    ...(fastLtb?{fastLtb}:{}),...(timelineEntryAssist?{timelineEntryAssist}:{}),...(microRecovery?{microRecovery}:{}),...(baseRecovery?{baseRecovery}:{}),
    ...(setup==='E3'&&result.ltbBroken&&claimedProof(effectiveProofs,tf)?((microGate?.independent||baseRecovery)?{ltbContextProof:claimedProof(effectiveProofs,tf)}:{ltbProof:claimedProof(effectiveProofs,tf)}):{}),
    eventId:[KIND,sym,tf,setup,live.marketOpenTimeMs,live.marketObservedAtMs,live.close].join(':')
  }:null;
  const entry=p?.entry;
  // Explicit Desk structural/adaptive mode opts into the new risk planning.
  // Historical replay callers without operational configuration retain parity.
  const structural=approved&&(cfg.stopMode==='STRUCTURAL'||cfg.adaptiveLeverageEnabled===true)
    ? structuralRisk({rows,entry,setup,cfg,reentry:reentry||microRecovery,stream:microStream,symbol:sym,now:at}):null;
  const stop=structural?structural.ok?structural.stop:null:p?.stop;
  const leverage=structural?structural.ok?structural.leverage:null:Math.min(10,Number(cfg.leverage)||10);
  const orderRules=approved&&cfg.paperSessionId?cfg.paperOrderRules?.(sym):null;
  const sizeCheck=approved&&cfg.paperSessionId?PaperExecution.sizeWithMarketRules(entry,stop,Number(cfg.capitalUsd),Number(cfg.riskPerTradePct),leverage,orderRules,cfg.paperMarginRiskV2?{marginPct:cfg.paperMarginPct,lossRoePct:cfg.paperLossRoePct}:null):null;
  const size=approved?(sizeCheck?sizeCheck.size:PaperExecution.size(entry,stop,Number(cfg.capitalUsd),Number(cfg.riskPerTradePct),leverage)):null;
  // Preserve the original targets and strategy. Risk is applied only to the
  // new position, not to historical or active positions.
  const liq1=p?.liq1, target=p?.target, liq2=p?Number((entry+(target-entry)*0.62).toPrecision(8)):null;
  const stopDistPct=p&&stop>0?round((entry-stop)/entry*100):null;
  // Desk uses ROE points. Zero disables the standalone BE, never the hard stop.
  const beTriggerRoePct=p?Number(cfg.beTriggerRoePct??8):null;
  const beTriggerSpotPct=p&&leverage>0?beTriggerRoePct/leverage:null;
  const beTriggerPrice=p&&beTriggerSpotPct>0?entry*(1+beTriggerSpotPct/100):null;
  const sizingSnapshot=size?{plannedQty:size.qty,plannedNotionalUsd:size.notional,plannedMarginUsd:size.marginUsd,
    plannedMaxLossUsd:size.riskUsd,sizingEntryPrice:entry,sizingStopPrice:stop,sizingLeverage:leverage,
    sizingSource:'PAPER_EXECUTION',sizingBasis:'STRUCTURAL',sizingStatus:'SIMULATED',...(cfg.paperMarginRiskV2?{riskPolicy:'STRUCTURAL_MARGIN_V2',marginPct:cfg.paperMarginPct,lossRoePct:cfg.paperLossRoePct,accountRiskPct:cfg.riskPerTradePct}:{}),...(sizeCheck?.ok?{orderRules:sizeCheck.rules,paperSessionId:cfg.paperSessionId}:{} )}:null;
  const trap=approved?trapObservation:null;
  let veto=structureWait?structureReason:approved?null:result.reason||'LEGADO_V14_GATILHO_NAO_CONFIRMADO';
  if(!veto && cfg.enabledBots?.[candidate.subBotId]===false) veto='bot_'+candidate.subBotId+'_desligado_desk';
  if(!veto && cooldown?.allowed===false) veto=cooldown.reason;
  if(!veto&&trap?.defer)veto=trap.reason;
  if(!veto&&microCheck?.defer)veto='PAPER_ARMADA_AGUARDA_RECUPERACAO_1M';
  // Market qualification comes only from the original setup, not a global
  // Desk/Cloud OI floor layered on top of the original verdict.
  if(!veto&&structural&&!structural.ok)veto=structural.reason;
  if(!veto&&sizeCheck&&!sizeCheck.ok)veto=sizeCheck.reason;
  if(!veto && (!size||![entry,stop,liq1,liq2,target,beTriggerRoePct].every(Number.isFinite)||
      !(stop<entry&&entry<liq1&&liq1<liq2&&liq2<=target&&beTriggerRoePct<=500&&(beTriggerRoePct===0||beTriggerPrice>entry))||
      (!cfg.paperMarginRiskV2&&Number.isFinite(Number(cfg.maxStopPct))&&(entry-stop)/entry*100>Number(cfg.maxStopPct)+1e-9))) veto='plano_paper_invalido_ou_fora_do_limite';
  if(!veto){const fit=validateLegacyPaper(receipt,{symbol:sym,side:'LONG',tf,setup,entry,stop,nowMs:clock()});if(!fit.ok)veto=fit.reason;}
  const data={asOfMs:ts,relativeBtc:result.eb5,oiTrend:result.oiEff,taker:result.closedTaker};
  const entryDecision={version:'paper-v14-intrabar-1',symbol:sym,side:'LONG',tf,setup:setup||null,
    approved,selected:true,triggered:approved,status:approved?'QUALIFIED':'ANALYSIS_VETO',
    reason:approved?(fastLtb?'PAPER_E3_LTB5M_FECHAMENTO1M':timelineEntryAssist?'PAPER_TIMELINE_IGNITION_1M':recoveryProof?'PAPER_NEW_STRUCTURE_RECOVERY_1M':'LEGADO_V14_ORIGINAL'):veto,executionVeto:approved?veto:null,eventId:receipt?.eventId??null,triggerCloseSec:null,
    triggerKind:receipt?.kind??null,observedMs:receipt?.observedMs??null,data,changed:[]};
  const wave=require('./paper-fractal').readWave(microStream,sym,at);
  const pools=liquidity?.coins?.[sym]?.leveragePools;
  const available=pools?.symbol===sym&&pools.model==='USDM_COHORT_V2'&&pools.generatedAt<=at&&at-pools.generatedAt<900000;
  let liquidationWave=null;
  try{if(liquidationObservation||(liquidationPool||pools)?.positioningPathStatus==='OBSERVED_NATIVE_HOURLY_PATH')liquidationWave=describeLiquidationWave({symbol:sym,now:at,price:live.close,stream:microStream,
    observation:liquidationObservation,pool:liquidationPool||pools,timelineContext,wave});}catch(_){/* optional context never vetoes */}

  const contextV1={schema:'PAPER_CONTEXT_V1',asOfMs:at,tf:wave.tf,state:wave.state,
    structure:Object.fromEntries(Object.entries(wave.frames).map(([tf,f])=>[tf,f?.event??'UNAVAILABLE'])),
    defended:wave.frames[wave.tf]?.support?.value??null,
    deltaUnits:available?pools.latest?.deltaUnits??null:null,
    visited:available&&pools.latest?pools.recent.length:null,...(liquidationWave?{liquidationWave}:{} )};
  const waveLifecycle=describeWaveLifecycle({wave,nativeInputs,timelineContext,now:at,bucket:candidate.bucket,selectedSetup:setup,approved:approved&&!veto,veto,localValidity:ltbValidity,reentry});
  const e3RefinementShadow=observeE3Refinement({setup,at,microGate,ltbValidity,legacyReceipt:receipt});
  let lotMinimumShadow=null;
  if(veto==='PAPER_LOTE_ABAIXO_MINIMO_USDM'&&validateLegacyPaper(receipt,{symbol:sym,side:'LONG',tf,setup,entry,stop,nowMs:clock()}).ok){
    lotMinimumShadow=describeLotMinimum({veto,receipt,sizeCheck,rules:orderRules,entry,stop,liq1,leverage,cfg});
  }
  const structureAudit={contextV1,waveLifecycle,...(lotMinimumShadow?{lotMinimumShadow}:{}),...(e3RefinementShadow?{e3RefinementShadow}:{}),...(liquidationWave?{liquidationWave}:{}),wideStopShadow:observeWideStop(structural,entry,cfg),paperTrigger:null,legacyReceipt:receipt,legacyReference:REFERENCE_COMMIT,
    legacyOriginal:invalidatedOriginal||result,...(invalidatedOriginal?{refinedOriginal:result}:{}),...(ltbValidity?{ltbValidity}:{}),entryDecision,...(trap?{entryTrap:trap}:{}),...(microCheck?{microTiming:microCheck}:{}),...(reentry?.kind==='HARD_STOP'?{hardStopRecovery:reentry}:{}),...(fastLtbCheck?{fastLtbCheck}:{}),...(timelineEntryCheck?{timelineEntryCheck}:{}),...(timelineEntryAssist?{timelineEntryAssist}:{}),...(structural?{structuralRisk:structural}:{}),...(fastLtb?{fastLtb,fastLtb15m:laterQuarter(fastStream,sym,fastLtb,at)}:{}),...(microGate?{microGate}:{}),firstEffectiveVeto:veto,paperKlines:{source,failure:null,contextMarket:'BINANCE_USDM'}};
  const stats={totalExec:null,winRate:null,oosNetPct:null}; // No independent statistical gate.
  const strategyName=(result.chosenEngine?.shortName||'Super Painel v1.4')+' ('+(result.accumLabel||candidate.accum?.label||'')+')';
  const phase=typeof result.phase==='number'?'F'+result.phase:result.phase||'F0';
  const plan={valid:!veto,entry:entry??null,stop:stop??null,liq1:liq1??null,liq2,target:target??null,stopDistPct,
    stopMode:'STRUCTURAL',sizingSnapshot,...(structural?{structuralRisk:structural}:{}),originalPlan:p||null};
  const common={symbol:sym,side:'LONG',tf,strategyKey:setup||null,strategyBucket:result.chosenEngine?.bucket||candidate.bucket,
    phase,phaseScore:0,subBotId:candidate.subBotId,immuneToBtcReset:candidate.subBotId==='G5',trapType:result.bucket,
    tier:'LEGACY_V14',leverage,expectedStopRoePct:stopDistPct==null?null:round(-(stopDistPct+0.15)*leverage,1),
    beTriggerSpotPct,beTriggerRoePct,isBinanceAlpha:result.isBinanceAlpha,alphaBadge:result.alphaBadge,
    accumLabel:result.accumLabel,ltbBroken:result.ltbBroken,distBaseAtr:result.effDistBaseAtr,distEma29Pct:result.distEma29Pct,
    score,mlProb:null,oiEff:result.oiEff??candidate.oiEff,lsr5:candidate.lsr5??0,lsrVal:candidate.lsr5??0,
    tps1:candidate.tps1,trMin1:result.trMin1,tpsRatio:result.tpsRatio,eb5:result.eb5,atrPct,stats,strategyName,plan,
    agents12:[],partial1Pct:cfg.partialTakePct,partial2Pct:Math.min(cfg.partialTakePct,100-cfg.partialTakePct)};
  const radarEntry={...common,price:result.price,structureAudit,verdict:veto?'VETOED':'APPROVED',
    vetoReason:approved&&veto?'Execução PAPER: '+veto:veto||result.reason,monitoringState:(microGate?.defer||veto==='PAPER_E3_ROMPIMENTO_INVALIDADO_AGUARDA_NOVA_BASE'||[WAIT_FRESH_STRUCTURE,WAIT_PULLBACK,WAIT_SWEEP].includes(veto)||veto==='PAPER_ARMADA_AGUARDA_RECUPERACAO_1M'||(trap?.defer&&veto===trap.reason))?'ARMING':veto?'WAIT':'TRIGGERED',
    audit:{entryPolicy:KIND,referenceCommit:REFERENCE_COMMIT,routeApproved:approved,
      routeVeto:approved?null:veto,effectiveTriggerApproved:approved,scoreThreshold:null,
      oiTr4h:result.oiTr4h,rsi5:candidate.rsi5,rootFivePillars:[],trapPillars:[]},ts:at};
  if(veto)return {signal:null,veto,radarEntry,auditTf:tf};
  const signal={...common,entry,stop,stopDistPct,liq1,liq2,target,beTriggerPrice,
    beLockStopPrice:entry*(1+0.0015/2)/(1-0.0015/2),approxLiqPrice:null,
    oiTrend:common.oiEff,oiAvailable:true,takerRatio:result.closedTaker,paperTrigger:null,
    signalAudit:radarEntry,decisionContract:radarEntry,rootPillars:[],trapPillars:[],vec8:null,vec16:null,
    mlEntryV3:feature?.timeSec===live.marketOpenTimeMs/1000 ? {
      schema:'PAPER_V14_USDM_VEC16_V1',symbol:sym,tf,setup,asOfMs:at,eventId:receipt.eventId,
      vec16:feature.vec16,contextV1
    } : null,
    stopMode:'STRUCTURAL',surfPresetVersion:2};
  return {signal,veto:null,radarEntry,auditTf:tf};
}
module.exports={evaluateOriginal,validateTape};

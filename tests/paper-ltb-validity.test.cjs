'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRuntime}=require('../cloud-worker/legacy-v14-runtime');
const {evaluateOriginal}=require('../cloud-worker/legacy-v14-entry');
const {readLocalInvalidation,refineTrendlinePack,WAIT,WAIT_SWEEP,WAIT_PULLBACK}=require('../cloud-worker/paper-ltb-validity');
const {evaluateLegacyLongEntry}=require('../js/strategy/legacy-paper-long-v14.cjs');
const {computeAutoTrendlines}=require('../cloud-worker/legacy-v14/js/market/trendlines-ltb');
const sym='SAMPLEUSDT';
const step={'1m':60000,'5m':300000};
function bar(tf,t,o,h,l,c,symbol=sym){
 const w=step[tf];return {time:t/1000,marketOpenTimeMs:t,marketCloseTimeMs:t+w-1,marketObservedAtMs:t+w,
  marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',marketSymbol:symbol,marketTf:tf,
  open:o,high:h,low:l,close:c,volume:10000,quoteVolume:10000,rawVolCoin:100,
  observedBuyQuote:6000,takerBuyVol:6000,trades:1000};
}
function fixture(){
 let state=4,p=100;const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
 let five=[],one=[];const start=1798041600000;
 for(let i=0;i<49;i++){
  const c=p+(rand()-.5)*4+(i<20?-.24:i<45?.48:-.03),h=Math.max(p,c)+rand(),l=Math.min(p,c)-rand(),t=start+i*300000;
  five.push(bar('5m',t,p,h,l,c));
  for(let j=0;j<5;j++){
   const o=p+(c-p)*j/5,k=p+(c-p)*(j+1)/5;
   one.push(bar('1m',t+j*60000,o,j===2?h:Math.max(o,k),j===2?l:Math.min(o,k),k));
  }p=c;
 }
 const now=start+49*300000+1000,clock=()=>now,price=p;
 const live=bar('5m',now-1000,p+.01,p+.015,p-.01,p);
 live.marketObservedAtMs=now-10;live.observedBuyQuote=null;
 const rows=[...five,live], runtime=createRuntime({clock});
 const coin={price:p,__panelRank:1,'oi:5m':2500000,'oi_trend:5m':5,'oi_trend:4h':30,'lsr:5m':1.05,
  'lsr_trend:5m':-1,'exp_btc:5m':4,'exp_btc:1h':2,'exp:5m':3,'exp:1m':1,'rsi:5m':50,
  'range_level:5m':4,'range_level:15m':4,'range_level:1h':4,'trades_minute:1m':1000,'trades:1D':1000000};
 const candidate=runtime.panel.evaluateSuperFunnel({[sym]:coin}).top5Seed[0];
 Object.assign(candidate,{bucket:'E3_NEW_OPPORTUNITY',bucketState:'TRIGGERED',preEngine:'E3_SWEEP_LTB'});
 const cfg={leverage:3,capitalUsd:10000,riskPerTradePct:.5,partialTakePct:25,maxStopPct:3.5};
 const stream={closedWindow:(s,tf,n)=>tf==='1m'?one.slice(-n):tf==='5m'?five.slice(-n):[]};
 return {sym,tf:'5m',now,price,clock,rows,one,five,candidate,cfg,source:'DIRECT_USD_M',nativeInputs:{asOfMs:now-500},microStream:stream,runtime};
}
test('executed historical authority loses both stale breakout trigger and score after actual local LTA failure',async()=>{
 const f=fixture();
 const original=await f.runtime.audit(f.candidate,'5m',{[sym+':5m']:f.rows},null);
 assert.equal(original.readyToEnter,true);assert.equal(original.chosenEngine.id,'E3_SWEEP_LTB');assert.equal(original.scores.E3,99);
 const out=await evaluateOriginal(f);
 assert.equal(out.veto,WAIT);assert.equal(out.signal,null);
 const a=out.radarEntry.structureAudit;assert.equal(a.legacyOriginal.scores.E3,99);assert.equal(a.refinedOriginal.scores.E3,66);
 assert.equal(a.refinedOriginal.ltbBroken,false);assert.equal(a.ltbValidity.removed.length,1);
 assert.equal(a.ltbValidity.removed[0].tf,'5m');assert.ok(a.ltbValidity.removed[0].breakMs<a.ltbValidity.failedAt);
 assert.equal(out.radarEntry.audit.effectiveTriggerApproved,false);
 assert.equal(out.radarEntry.monitoringState,'ARMING');
});
test('hard-stop watcher cannot resurrect an old invalidated E3 proof',async()=>{
 const f=fixture();
 const res=await evaluateOriginal({...f,reentry:{kind:'HARD_STOP',status:'READY',newWave:true,route:'STOP_SWEEP_RECLAIM'}});
 assert.equal(res.signal,null);
 assert.equal(res.veto,WAIT_SWEEP);
 assert.equal(res.radarEntry.structureAudit.hardStopRecovery.route,'STOP_SWEEP_RECLAIM');
});
test('missing, future, or wrong-contract micro history never fabricates a trendline veto',async()=>{
 const f=fixture(),wrong={closedWindow:(s,tf,n)=>f.microStream.closedWindow(s,tf,n).map(b=>({...b,marketSymbol:'OTHERUSDT'}))};
 for(const stream of [null,wrong,{closedWindow:(s,tf,n)=>f.microStream.closedWindow(s,tf,n).map(b=>({...b,marketObservedAtMs:f.now+1}))}]){
  const res=await evaluateOriginal({...f,microStream:stream});
  assert.equal(res.radarEntry.structureAudit.ltbValidity.state,'UNAVAILABLE');
  assert.notEqual(res.veto,WAIT);assert.equal(res.radarEntry.structureAudit.legacyOriginal.scores.E3,99);
 }
});
test('fresh breakout after local failure remains valid, old proof and future proof do not',()=>{
 const f=fixture();
 const local=readLocalInvalidation({symbol:sym,now:f.now,price:f.price,stream:f.microStream,entryRows:f.rows,entryTf:'5m'});
 const pack=computeAutoTrendlines(f.five,'5m',{strictBacktest:true,maxEvalIdx:f.five.length-1});
 const removed=refineTrendlinePack(pack,'5m',local,f.now);
 assert.equal(removed.pack.brokenLtb,null);assert.ok(removed.removed);
 const newer={...pack.brokenLtb,breakTime:(local.failedAt-300000)/1000};
 const fresh=refineTrendlinePack({...pack,ltb:newer,brokenLtb:newer},'5m',local,f.now);
 assert.equal(fresh.removed,null);
 const future={...newer,breakTime:f.now/1000};
 assert.ok(refineTrendlinePack({...pack,ltb:future,brokenLtb:future},'5m',local,f.now).removed);
 assert.equal(refineTrendlinePack(pack,'5m',{state:'STRUCTURE_NOT_INVALIDATED'},f.now).pack,pack);
});
test('independent historical spring and reload are still eligible without any LTB proof',()=>{
 const base={side:'LONG',candidate:{bucket:'E3_NEW_OPPORTUNITY',bucketState:'TRIGGERED',oiEff:2,maxTl:1,trMin1:900,hasSolidCause:false,accum:{maxRng:3},lsrSqueezeActive:false},
  curPx:100,boxHigh:101,effDistBaseAtr:1,closedTaker:1.01,ema21:100,distEma29Pct:0,anyLtbBroken:false,
  lowerWickPct:0,derivedEb:1,hftJump:1.22,closedBar:{open:100,close:99},liveBar:{open:101,close:100},candleShieldVeto:null};
 assert.equal(evaluateLegacyLongEntry({...base,fLive:{wyckoffSpringBull:true}}).winner.key,'E3_SWEEP_LTB');
 assert.equal(evaluateLegacyLongEntry({...base,candidate:{...base.candidate,bucket:'E2_PULLBACK'},fClosed:{wyckoffReaccumSweepLps:true},distEma29Pct:4}).winner.key,'E2_RELOAD_INCUBATOR');
});
test('anonymized, normalized native candle geometry controls: mixed intact waves and local failures',()=>{
 const cases=require('./fixtures/paper-ltb-local-geometry.json');assert.ok(cases.length>=10);
 for(const c of cases){
  const now=1800000000000+c.offset, frames={};
  for(const tf of ['1m','5m']){
   const end=Math.floor(now/step[tf])*step[tf],r=c.frames[tf];
   frames[tf]=r.map((a,i)=>bar(tf,end-(r.length-i)*step[tf],...a));
  }
  for(const cap of [80,144]){
   const local=readLocalInvalidation({symbol:sym,now,price:100,stream:{closedWindow:(s,tf,n)=>frames[tf].slice(-Math.min(n,cap))},entryRows:frames['5m'],entryTf:'5m'});
   assert.equal(local.state,c.expected,c.case+' '+cap);
  }
 }
});

test('pullback bucket cannot borrow stale LTB score while current resistance remains intact',async()=>{
 const f=fixture();
 Object.assign(f.candidate,{bucket:'E2_PULLBACK',preEngine:'E2_RELOAD_INCUBATOR'});
 const original=await f.runtime.audit(f.candidate,'5m',{[sym+':5m']:f.rows},null);
 assert.equal(original.readyToEnter,true);assert.equal(original.chosenEngine.id,'E3_SWEEP_LTB');
 assert.equal(original.scores.E3,84);
 const res=await evaluateOriginal(f);
 assert.equal(res.signal,null);assert.equal(res.veto,WAIT_PULLBACK);
 assert.ok(res.radarEntry.structureAudit.refinedOriginal.scores.E3<84);
 assert.equal(res.radarEntry.structureAudit.waveLifecycle.stage,'PULLBACK_ARMADO');
});
test('pullback obstruction only removes old proof, not fresh break or an unobstructed pullback',()=>{
 const f=fixture(),pack=computeAutoTrendlines(f.five,'5m',{strictBacktest:true,maxEvalIdx:f.five.length-1});
 const local={state:'STRUCTURE_NOT_INVALIDATED',one:{},five:{},obstruction:[{tf:'1m',projected:115}]};
 assert.ok(refineTrendlinePack(pack,'5m',local,f.now,{pullbackTransition:true}).removed);
 assert.equal(refineTrendlinePack(pack,'5m',local,f.now).removed,null);
 const fresh={...pack.brokenLtb,breakTime:(Math.floor(f.now/300000)*300000-300000)/1000};
 assert.equal(refineTrendlinePack({...pack,ltb:fresh,brokenLtb:fresh},'5m',local,f.now,{pullbackTransition:true}).removed,null);
 assert.equal(refineTrendlinePack(pack,'5m',{...local,obstruction:[]},f.now,{pullbackTransition:true}).removed,null);
});

test('fresh supported 5m base protects a micro-only LTA loss, but not a fresh 5m failure',()=>{
 const f=fixture();
 const pack=computeAutoTrendlines(f.five,'5m',{strictBacktest:true,maxEvalIdx:f.five.length-1});
 const local={state:'LOCAL_STRUCTURE_INVALIDATED',failedAt:f.now-1000,fiveBaseIntact:true,fiveLossRecent:false};
 assert.equal(refineTrendlinePack(pack,'5m',local,f.now).removed,null);
 assert.ok(refineTrendlinePack(pack,'5m',{...local,fiveLossRecent:true},f.now).removed);
});
test('actual independent defended-base proof cannot be substituted with a mere sweep, stale or wrong-contract receipt',async()=>{
 const {confirmedDefendedNewBase}=require('../cloud-worker/paper-ltb-validity'), f=fixture(), base={kind:'HARD_STOP',status:'READY',route:'STOP_NEW_DEFENDED_BASE',symbol:sym,sourcePositionId:'prior',newWave:true,
  closedMs:f.now-180000,confirmedMs:f.now-60000,structuralStop:f.price*.98,defendedLow:f.price*.985,reclaimHigh:f.price*.995};
 assert.equal(confirmedDefendedNewBase(base,sym,f.now,f.price),true);
 for(const b of [{...base,route:'STOP_SWEEP_RECLAIM'},{...base,symbol:'OTHERUSDT'},{...base,confirmedMs:f.now+1000},{...base,closedMs:f.now-400000,confirmedMs:f.now-300000},{...base,reclaimHigh:f.price*1.01}])
  assert.equal(confirmedDefendedNewBase(b,sym,f.now,f.price),false);
 const out=await evaluateOriginal({...f,reentry:base});
 assert.equal(out.radarEntry.structureAudit.ltbValidity.state,'VERIFIED_INDEPENDENT_RECOVERY');
 assert.notEqual(out.veto,WAIT);
});
test('lifecycle records observed ignition and compatible fuel without making it an authority',()=>{
 const {describeWaveLifecycle}=require('../cloud-worker/paper-wave-lifecycle'); const now=1800000000000, frame={sourceBatchMs:now-1000,observedAt:now-500,ema:'POSITIVE',expBtc:5,oiTrend:4,lsrTrend:-2,
  recentEmaTransitions:[{at:now-1000,previousAt:now-60000,from:'NEGATIVE',to:'POSITIVE'}]};
 const wave={frames:{'1m':{event:'BREAK_PENDING'},'5m':{event:'RANGE'},'15m':null,'1h':null,'4h':null,'1d':null}};
 const x={wave,now,nativeInputs:{asOfMs:now-1000,oi:4,hft:{tpsRatio:3}},timelineContext:{mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:now-1000,observedAt:now-500,frames:{'1m':frame,'5m':frame}},approved:false,bucket:'E1_WAVE_START'};
 const a=describeWaveLifecycle(x);assert.equal(a.mode,'CONTEXT_ONLY');assert.equal(a.stage,'IGNICAO_EM_OBSERVACAO');assert.equal(a.approved,false);assert.equal(a.ignitionContext,true);assert.equal(a.squeezeCompatible,true);assert.ok(a.missingFrames.includes('4h'));
 const missing=describeWaveLifecycle({...x,nativeInputs:null,timelineContext:null,wave:{frames:{}}});
 assert.equal(missing.nativeOiTrend5m,null);assert.equal(missing.squeezeCompatible,null);assert.equal(missing.stage,'SEM_DADOS');
 const pull=describeWaveLifecycle({...x,bucket:'E2_PULLBACK',veto:WAIT_PULLBACK});
 assert.equal(pull.stage,'PULLBACK_ARMADO');
 const expanded=describeWaveLifecycle({...x,wave:{frames:{'1m':{event:'SWEEP'},'5m':{event:'RANGE'},'1h':{event:'ACCEPTED',expanding:true}}}});
 assert.equal(expanded.stage,'PULLBACK_EM_EXPANSAO');
});

test('native normalized control geometry retains defended macro bases, fresh breakout and independent spring',()=>{
 const {confirmedIndependentSpring}=require('../cloud-worker/paper-ltb-validity');
 const cases=require('./fixtures/paper-root-transition-geometry.json');assert.equal(cases.length,6);
 for(const c of cases){
  const now=1800000000000+c.offset,frames={};
  for(const tf of ['1m','5m']){
   const end=Math.floor(now/step[tf])*step[tf],r=c.frames[tf];
   frames[tf]=r.map((a,i)=>bar(tf,end-(r.length-i)*step[tf],...a));
  }
  const input={symbol:sym,now,price:100,stream:{closedWindow:(s,tf,n)=>frames[tf].slice(-n)},entryRows:frames['5m'],entryTf:'5m'};
  const local=readLocalInvalidation(input);
  if(c.expect==='SUPPORTED_5M'){
    assert.equal(local.fiveBaseIntact,true,c.case);assert.equal(local.fiveLossRecent,false,c.case);
    const p=computeAutoTrendlines(frames['5m'],'5m',{strictBacktest:true,maxEvalIdx:frames['5m'].length-1});
    assert.equal(refineTrendlinePack(p,'5m',local,now).removed,null,c.case);
  }else if(c.expect==='CONFIRMED_SPRING'){
    assert.ok(confirmedIndependentSpring(input),c.case);
  }else if(c.expect==='FRESH_5M_LTB'){
    const p=computeAutoTrendlines(frames['5m'],'5m',{strictBacktest:true,maxEvalIdx:frames['5m'].length-1});
    assert.ok(p.brokenLtb,c.case);
    assert.equal(refineTrendlinePack(p,'5m',local,now,{pullbackTransition:true}).removed,null,c.case);
  }else assert.ok(local.obstruction.some(x=>x.tf==='1m'),c.case);
 }
});

test('durable memory is exact claimed proof after hard stop only; unrelated or new proof remains live',()=>{
 const {proofKey,indexInvalidatedWaves,invalidationFor,claimedProof}=require('../cloud-worker/paper-wave-memory');
 const f=fixture(),pack=computeAutoTrendlines(f.five,'5m',{strictBacktest:true,maxEvalIdx:f.five.length-1});
 const proof=require('../cloud-worker/paper-ltb-validity').lineEvidence(pack.brokenLtb,'5m',f.now);
 assert.ok(proofKey(proof)); const receipt={kind:'PAPER_LEGACY_V14_INTRABAR',setup:'E3',symbol:sym,decidedMs:f.now-60000,ltbProof:proof};
 const stopped={id:'stop-one',status:'CLOSED',symbol:sym,source:'PAPER_CLOUD',side:'LONG',closedAt:f.now-1000,closeRecord:{reason:'STOP LOSS',snapshot:{legacyPaperReceipt:receipt}}};
 const dead=indexInvalidatedWaves({stopped},f.now);
 assert.ok(invalidationFor(proof,dead[sym],f.now));
 const local={state:'STRUCTURE_NOT_INVALIDATED'};
 assert.equal(refineTrendlinePack(pack,'5m',local,f.now,{invalidatedProofs:dead[sym]}).removed.reason,'STOP_LOSS_INVALIDATED_PROOF');
 const other={...proof,pivots:[proof.pivots[0],{...proof.pivots[1],at:proof.pivots[1].at-300000}]};
 assert.equal(invalidationFor(other,dead[sym],f.now),null);
 assert.equal(invalidationFor(proof,dead.OTHERUSDT,f.now),null);
 assert.equal(invalidationFor(proof,dead[sym],proof.breakMs+300000),null);
 assert.deepEqual(indexInvalidatedWaves({z:{...stopped,closeRecord:{...stopped.closeRecord,reason:'STOP 0x0 / ESCADA'}}},f.now),{});
 assert.deepEqual(indexInvalidatedWaves({z:{...stopped,closeRecord:{...stopped.closeRecord,snapshot:{legacyPaperReceipt:{...receipt,ltbProof:null}}}}},f.now),{});
 assert.equal(claimedProof({'5m':proof,'4h':{...proof,tf:'4h'}},'5m').tf,'4h');
});

test('micro gate arms only E1 with both real obstructions; neutral E3 requires the observed context',()=>{
 const {readMicroGate}=require('../cloud-worker/paper-micro-acceptance');
 const now=1800000001000,one=[],five=[];
 for(const [tf,a,n] of [['1m',one,30],['5m',five,30]]){
  const end=Math.floor(now/step[tf])*step[tf];
  for(let i=n;i>0;i--)a.push(bar(tf,end-i*step[tf],100,tf==='1m'?101:102,99,100));
 }
 const frame={sourceBatchMs:now-500,observedAt:now-250,ema:'NEUTRAL'};
 const input={symbol:sym,now,price:100,entryRows:five,entryTf:'5m',
  stream:{closedWindow:(s,tf,n)=>(tf==='1m'?one:five).slice(-n)},local:{obstruction:[{tf:'1m',projected:102}]},
  timelineContext:{mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:now-500,observedAt:now-250,frames:{'1m':frame}}};
 assert.equal(readMicroGate({...input,setup:'E1',phase:'F4'}).reason,'PAPER_E1_AGUARDA_ACEITACAO_1M');
 assert.equal(readMicroGate({...input,setup:'E1',phase:'F4',independent:true}).defer,false);
 assert.equal(readMicroGate({...input,setup:'E1',local:{obstruction:[]}}).defer,false);
 assert.equal(readMicroGate({...input,setup:'E3',phase:'F2'}).reason,'PAPER_E3_AGUARDA_ACEITACAO_1M');
 assert.equal(readMicroGate({...input,setup:'E3',phase:'F3'}).defer,false);
 assert.equal(readMicroGate({...input,setup:'E3',phase:'F2',timelineContext:null}).defer,false);
 assert.equal(readMicroGate({...input,setup:'E3',phase:'F2',timelineContext:{...input.timelineContext,frames:{'1m':{...frame,ema:'NEGATIVE'}}}}).defer,false);
 assert.equal(readMicroGate({...input,setup:'E2',phase:'F2'}).reason,'PAPER_E2_AGUARDA_ROMPIMENTO_LTB_1M');
 assert.equal(readMicroGate({...input,setup:'E2',phase:'F2',local:{obstruction:[]}}).defer,false);
});

test('early partial shadow requires observed firm wall before test, micro and 5m loss, no expanding macro and fresh negative OI',()=>{
 const {observePrePartial}=require('../cloud-worker/paper-prepartial-rejection');
 const now=1800000000000+20*60000+1000,end=now-1000;
 const sizes={'1m':60000,'5m':300000,'15m':900000,'1h':3600000};
 const rows=(tf,a)=>{const n=sizes[tf],e=Math.floor(now/n)*n;return a.map((v,i)=>({time:(e-(a.length-i)*n)/1000,marketOpenTimeMs:e-(a.length-i)*n,marketCloseTimeMs:e-(a.length-i-1)*n-1,marketObservedAtMs:e-(a.length-i-1)*n,marketSymbol:sym,marketTf:tf,marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_REST',open:v[0],high:v[1],low:v[2],close:v[3]}));};
 const w={symbol:sym,side:'LONG',entry:100,stop:97,liq1:106,partialStage:0,paperPrePartialRejectionVersion:1};
 const live={marketSymbol:sym,marketTf:'1m',marketSource:'BINANCE_USDM',marketTransport:'BINANCE_USDM_PUBLIC_WS',marketObservedAtMs:now-10,close:102};
 const wall={symbol:sym,ok:true,bookFeed:'USD_M_DEPTH20_WS',ts:now-100,refPrice:102,topAskWalls:[{side:'ASK',price:104,usd:7000,isFirm:true,isSpoofSuspect:false,exchanges:['BINANCE_PERP']}]};
 const x={w,book:wall,live,now};
 assert.equal(observePrePartial(x).state,'ARMED');
 assert.equal(observePrePartial({...x,book:{...wall,bookFeed:'ESTIMATED'}}),null);
 const arm={state:'ARMED',seenAt:end-4*60000,level:104,source:'BOOK_USDM_FIRM_ASK',wallUsd:7000};
 const input={...x,w:{...w,paperPrePartialRejection:arm},
 one:rows('1m',[[103,104.5,103,103.5],[103.5,104,102,102.5],[102.5,103,101,102]]),
 five:rows('5m',[[103,105,103,104],[104,105,103,104],[104,105,101,102]]),
 quarter:rows('15m',[[100,105,99,104],[104,105,99,104],[104,105,99,103]]),
 hour:rows('1h',[[100,105,99,104],[104,105,99,104],[104,105,99,103]]),native:{asOfMs:now-1000,oiTrend5:-2}};
 const proposal=observePrePartial(input);
 assert.equal(proposal?.state,'CONFIRMED');assert.equal(proposal.mode,'SHADOW_ONLY');
 assert.equal(observePrePartial({...input,native:{...input.native,oiTrend5:4}}),null);
 assert.equal(observePrePartial({...input,hour:[]}),null);
 assert.equal(observePrePartial({...input,hour:rows('1h',[[98,100,97,99],[99,103,98,102],[102,105,101,104]])}),null);
 assert.equal(observePrePartial({...input,w:{...input.w,paperPrePartialRejection:{...arm,seenAt:now-500}}}),null);
});
test('rejection projection sizes a real legal partial with shared execution and does not mutate original position',()=>{
 const {projectFirstPartial}=require('../cloud-worker/paper-prepartial-rejection');
 const w={side:'LONG',symbol:sym,entry:100,stop:97,initialStop:97,liq1:106,liq2:110,target:120,leverage:3,
  qtyInitial:20,qtyOpen:20,remWeight:1,partialStage:0,partialTakePct:25,marginUsd:2000/3,
  sizingSnapshot:{plannedQty:20,plannedMarginUsd:2000/3,plannedNotionalUsd:2000,orderRules:{minQty:1,stepSize:1}},
  beTriggerRoePct:35};
 const p={state:'CONFIRMED',price:102};const before=JSON.stringify(w);
 const proposal=projectFirstPartial(w,p,{partialTakePct:25});
 assert.equal(proposal.qty,5);assert.ok(proposal.netUsd>0);assert.equal(proposal.remainingQty,15);assert.equal(JSON.stringify(w),before);
 assert.equal(projectFirstPartial({...w,qtyInitial:3,qtyOpen:3},p,{}),null);
 assert.equal(projectFirstPartial(w,{...p,price:99},{}),null);
});
test('E2 upper sweep is blocked only after close below preceding 15m floor',()=>{
 const {readMicroGate}=require('../cloud-worker/paper-micro-acceptance');
 const now=1800000001000, W=900000, end=Math.floor(now/W)*W;
 const mk=(t,o,h,l,c)=>({...bar('5m',t,o,h,l,c),marketTf:'15m',marketCloseTimeMs:t+W-1,marketObservedAtMs:t+W});
 const history=Array.from({length:21},(_,i)=>mk(end-(22-i)*W,100,105,99,103));
 const bad=mk(end-W,104,108,96,98);
 const check=last=>readMicroGate({symbol:sym,now,price:98,setup:'E2',phase:'F3',local:{obstruction:[]},stream:{closedWindow:(_s,tf)=>tf==='15m'?[...history,last]:[]}});
 assert.equal(check(bad).reason,'PAPER_E2_AGUARDA_RETESTE_SWEEP_15M');
 assert.equal(check({...bad,close:101}).defer,false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyAndRouteStrategy, selectBidirectionalShortlistWithDiagnostics, resolvePillarAgentVote, resolveA12AgentState, resolveOosApproval, resolvePhaseGate, resolveMedian20Gate } = require('../cloud-worker/telegram-top3-notifier.js');

function baseInput(overrides = {}) {
  return {
    side: 'LONG',
    curPrice: 100,
    barInfo: {
      atr14: 2,
      boxLow12: 98,
      boxHigh12: 102,
      res24: 110,
      sup24: 90,
      shelfLow6: 92,
      shelfHigh6: 108,
      ema21: 100,
      ema50: 99,
      distEma29Pct: 0.5,
      closedBar: { low: 99, high: 101, close: 100.5, open: 100 },
      lowerWickPct: 10,
      upperWickPct: 10,
      closedBarBull: true,
      closedBarBear: false,
      closedBarTakerLong: 1.2,
      closedBarTakerShort: 1.2
    },
    accum: { maxRng: 3, macroRange: 2, r5: 4, r15: 2, r1h: 2, r4h: 2, r1d: 1, hasHtfAccum: false, label: 'fixture' },
    oiEff: 6,
    oi5m: 6,
    oiTr4h: 30,
    oiAvailable: true,
    lsr5: 1.05,
    lsrTr5: -0.6,
    lsrTr4h: -30,
    lsrAvailable: true,
    rsi5: 50,
    isFreshLtb: false,
    closedEngineConfirmed: false,
    trapAudit: null,
    forcedBucket: null,
    panelRank: 80,
    hft: { trMin1: 900, tpsRatio: 1.5, maxTl: 1, trades1D: 100000 },
    expBtc: 4,
    expBtc15: 3,
    expBtc1h: 2,
    expBtc4h: 4,
    expBtc1d: 1,
    exp5: 3,
    exp1: 1,
    chg1d: 1,
    trades1D: 100000,
    hasNullExp: false,
    fClosed: { rangeReleaseUp: true },
    fLive: null,
    liveContinuation: true,
    fundingRate: 0,
    macroPermission: true,
    minOiTrend: 2,
    minTakerRatio: 1.15,
    ...overrides
  };
}

test('Cloud E1 strategy selection is delegated to the shared Paper engine after the Paper universe gate', () => {
  const route = classifyAndRouteStrategy(baseInput({ panelRank: 80, hft: { trMin1: 600, tpsRatio: 1.3, maxTl: 1 } }));
  assert.equal(route.strategyKey, 'E1');
  assert.equal(route.approved, true);
  assert.equal(route.sharedPaperDecision, true);
});

test('Cloud uses the shared E2 reload signature', () => {
  const route = classifyAndRouteStrategy(baseInput({
    accum: { maxRng: 2, macroRange: 2, r5: 2, r15: 2, r1h: 2, r4h: 2, r1d: 1, hasHtfAccum: false, label: 'fixture' },
    barInfo: {
      ...baseInput().barInfo,
      ema21: 100, ema50: 99,
      closedBar: { open: 99.8, high: 101, low: 99.7, close: 100.5 },
      closedBarTakerLong: 1.2
    },
    curPrice: 100.5,
    chg1d: 1,
    expBtc4h: 4,
    expBtc1d: 1
  }));
  assert.equal(route.strategyKey, 'E2');
  assert.equal(route.approved, true);
});

test('Cloud uses the shared E3 second-wave signature', () => {
  const route = classifyAndRouteStrategy(baseInput({
    accum: { maxRng: 4, macroRange: 4, r5: 2, r15: 3, r1h: 4, r4h: 4, r1d: 2, hasHtfAccum: true, label: 'fixture' },
    chg1d: 14,
    expBtc4h: 30,
    expBtc1d: 80,
    isFreshLtb: true,
    curPrice: 103,
    barInfo: {
      ...baseInput().barInfo,
      closedBar: { open: 102, high: 104, low: 101, close: 103 },
      closedBarTakerLong: 1.2
    }
  }));
  assert.equal(route.strategyKey, 'E3');
  assert.equal(route.approved, true);
});

test('forcedBucket remains a test/diagnostic override without reinstating a separate Cloud rule tree', () => {
  const route = classifyAndRouteStrategy(baseInput({ forcedBucket: 'E2' }));
  assert.equal(route.strategyKey, 'E2');
  assert.equal(route.approved, true);
});

test('Cloud shortlist applies the same Top35 and 753 trades/minute gate as Paper/Super Panel', () => {
  const base = {
    price: 1,
    __tpsRatio: 1.3,
    'oi:5m': 2500000,
    'oi_trend:5m': 5,
    'oi_trend:4h': 30,
    'lsr:5m': 1.05,
    'lsr_trend:5m': -0.6,
    'lsr_trend:4h': -30,
    'exp_btc:5m': 4,
    'exp_btc:15m': 3,
    'exp_btc:1h': 2,
    'exp_btc:4h': 30,
    'exp_btc:1D': 80,
    'exp:1m': 1,
    'exp:5m': 3,
    'rsi:5m': 50,
    'price_change:1D': 1,
    'range_level:5m': 4,
    'range_level:15m': 2,
    'range_level:1h': 2,
    'range_level:4h': 2,
    'range_level:1D': 1,
    'trades_second:1m': 10,
    'trades_second:5m': 5,
    'trades_second:30m': 2,
    'trades:1D': 100000,
    'trades_level:1m': 1
  };
  const coins = {
    TESTUSDT: { ...base, __panelRank: 90, 'trades_minute:1m': 600 },
    GOODUSDT: { ...base, __panelRank: 20, 'trades_minute:1m': 800 }
  };
  const selected = selectBidirectionalShortlistWithDiagnostics(
    coins, [], {}, { onlyBinanceAlpha: false, sideMode: 'LONG_ONLY', engineMaxCandidates: 8 }, {}, new Set()
  );
  assert.deepEqual(selected.symbols, ['GOODUSDT']);
  assert.equal(selected.preferredSideBySym.GOODUSDT, 'LONG');
  assert.equal(selected.skippedDiagnostics.some((x) => x.symbol === 'TESTUSDT' && /Paper_Top35_ou_753/.test(x.reason)), true);
});

test('missing Cloud five-pillar evidence is WAIT, never a false green OK', () => {
  assert.equal(resolvePillarAgentVote(undefined), 'WAIT');
  assert.equal(resolvePillarAgentVote({}), 'WAIT');
  assert.equal(resolvePillarAgentVote({ ok: null }), 'WAIT');
  assert.equal(resolvePillarAgentVote({ ok: true }), 'OK');
  assert.equal(resolvePillarAgentVote({ ok: false }), 'VETO');
});

test('A12 vetoes the observed 67/70 score and 43/46 ML case even with positive OOS', () => {
  const state = resolveA12AgentState({
    score: 67,
    scoreThreshold: 70,
    oosApproved: true,
    oosNetPct: 389.4,
    backtestTrades: 5,
    mlProb: 43,
    mlMinProb: 46,
    mlApproved: false,
    isRootEntry: false
  });

  assert.equal(state.vote, 'VETO');
  assert.equal(state.scorePass, false);
  assert.equal(state.oosPass, true);
  assert.equal(state.mlPass, false);
  assert.match(state.detail, /Score 67\/70/);
  assert.match(state.detail, /OOS \+389\.4% \(5t\)/);
  assert.match(state.detail, /ML 43%\/46%/);
});

test('A12 passes only when score, OOS and ML gates pass (or root-entry exception applies)', () => {
  const approved = resolveA12AgentState({
    score: 78,
    scoreThreshold: 70,
    oosApproved: true,
    oosNetPct: 12.4,
    backtestTrades: 25,
    mlProb: 52,
    mlMinProb: 46,
    mlApproved: true,
    isRootEntry: false
  });
  assert.equal(approved.vote, 'OK');

  const root = resolveA12AgentState({
    score: 61,
    scoreThreshold: 70,
    oosApproved: true,
    mlApproved: true,
    isRootEntry: true
  });
  assert.equal(root.vote, 'OK');
});

test('Cloud strategy router applies the shared Desk minimum OI threshold to the root pillar', () => {
  const route = classifyAndRouteStrategy(baseInput({
    forcedBucket: 'E1',
    minOiTrend: 2,
    oiEff: 1,
    oi5m: 1,
    oiTr4h: 1
  }));

  assert.equal(route.rootPillars[0].ok, false);
  assert.match(route.rootPillars[0].detail, /OI direcional/);
});

test('Cloud E2 uses the shared Desk minimum taker ratio instead of a hardcoded threshold', () => {
  const route = classifyAndRouteStrategy(baseInput({
    forcedBucket: 'E2',
    minTakerRatio: 1.25,
    isFreshLtb: false,
    barInfo: {
      ...baseInput().barInfo,
      lowerWickPct: 5,
      closedBar: { open: 100, high: 101, low: 99, close: 100.5 },
      closedBarTakerLong: 1.2
    }
  }));

  assert.equal(route.strategyKey, 'E2');
  assert.equal(route.rootPillars[4].ok, false);
});

test('Cloud OOS gate honors Desk requireOosPositive while retaining minimum sample size', () => {
  assert.equal(resolveOosApproval({
    totalExec: 25,
    minBacktestTrades: 20,
    oosNetPct: -2,
    requireOosPositive: true,
    isRootEntry: false
  }), false);

  assert.equal(resolveOosApproval({
    totalExec: 25,
    minBacktestTrades: 20,
    oosNetPct: -2,
    requireOosPositive: false,
    isRootEntry: false
  }), true);

  assert.equal(resolveOosApproval({
    totalExec: 5,
    minBacktestTrades: 20,
    oosNetPct: 10,
    requireOosPositive: false,
    isRootEntry: false
  }), false);
});

test('Cloud applies Desk minimum phase using the shared F1-F6 phase engine result', () => {
  assert.equal(resolvePhaseGate({ highestPhase: 2, minPhase: 'F3' }).approved, false);
  assert.equal(resolvePhaseGate({ highestPhase: 3, minPhase: 'F3' }).approved, true);
  assert.equal(resolvePhaseGate({ highestPhase: 5, minPhase: 'F4' }).approved, true);
  assert.equal(resolvePhaseGate({ highestPhase: 0, minPhase: 'ANY' }).approved, true);
  assert.equal(resolvePhaseGate({ highestPhase: 0, minPhase: 'F3' }).approved, true);
  assert.equal(resolvePhaseGate({ highestPhase: 0, minPhase: 'F3' }).checked, false);
});

test('Cloud applies optional Trades Median20 confirmation only when enabled by Desk', () => {
  assert.equal(resolveMedian20Gate({ requireMedian20: false, tradesMedianRatio: null }).approved, true);
  assert.equal(resolveMedian20Gate({ requireMedian20: true, tradesMedianRatio: 1.12 }).approved, true);
  assert.equal(resolveMedian20Gate({ requireMedian20: true, tradesMedianRatio: 0.94 }).approved, false);
  assert.equal(resolveMedian20Gate({ requireMedian20: true, tradesMedianRatio: null }).approved, false);
});

test('closed phase cannot see an aggressive future/live candle or copy a 15m candle to 5m', () => {
  const phases = require('../js/strategy/phases-f1-f6.js');
  const now = 1800000;
  const bars = Array.from({length:25},(_,i)=>({time:now-(24-i)*300,open:100,high:100.4,low:99.6,
    close:100, volume:100, trades:100, observedTrades:100, observedBuyQuote:50}));
  const spike = {...bars.at(-1),close:102,high:102.1,volume:180,observedTrades:250,observedBuyQuote:130};
  bars[24]=spike;
  for (const offset of [-1,2,195,299]) {
    const evidence=phases.evaluateClosedPhaseEvidence({series:{'5m':bars},side:'LONG',asOfSec:now+offset});
    assert.equal(evidence.phases.F4,false);
    assert.ok(evidence.close5mSec<=now+offset);
  }
  const closed=phases.evaluateClosedPhaseEvidence({series:{'5m':bars},side:'LONG',asOfSec:now+300});
  assert.equal(closed.close5mSec,now+300);
  assert.equal(closed.phases.F4,true);
  const sell=phases.evaluateClosedPhaseEvidence({series:{'5m':bars},side:'SHORT',asOfSec:now+300});
  assert.equal(sell.phases.F4,false);
  bars[24]={...spike,observedBuyQuote:null,takerBuyVol:130,observedTrades:null,trades:250};
  const estimated=phases.evaluateClosedPhaseEvidence({series:{'5m':bars},side:'LONG',asOfSec:now+300});
  assert.equal(estimated.phases.F4,false);
  assert.equal(estimated.takerSource,'UNAVAILABLE');
  assert.equal(estimated.tradesSource,'UNAVAILABLE');
  const wrongTf=phases.evaluateClosedPhaseEvidence({series:{'15m':bars},side:'LONG',asOfSec:now+300});
  assert.equal(wrongTf.status,'UNAVAILABLE');
  assert.deepEqual(wrongTf.missingTf,['5m','15m','1h','4h']);
});

test('directional SHORT evidence uses seller aggressor in a closed candle', () => {
  const phases=require('../js/strategy/phases-f1-f6.js');
  const end=1800300;
  const bars=Array.from({length:25},(_,i)=>({time:end-(25-i)*300,open:100,high:100.4,low:99.6,
    close:100,volume:100,observedTrades:100,observedBuyQuote:50}));
  bars[24]={...bars[24],close:98,low:97.9,volume:200,observedTrades:250,observedBuyQuote:25};
  const yes=phases.evaluateClosedPhaseEvidence({series:{'5m':bars},side:'SHORT',asOfSec:end});
  assert.equal(yes.phases.F4,true);
  assert.equal(yes.takerSource,'OBSERVED_USD_M');
  assert.equal(phases.evaluateClosedPhaseEvidence({series:{'5m':bars},side:'LONG',asOfSec:end}).phases.F4,false);
});

test('counterfactual E2 can pass in F2 without modifying active Cloud F3 policy', () => {
  const { compareSetupPhase }=require('../js/strategy/phases-f1-f6.js');
  const gate=resolvePhaseGate({highestPhase:2,minPhase:'F3'});
  const base={evidence:{status:'PARTIAL',phases:{F2:true}},strategy:'E2',routeApproved:true,reloadConfirmed:true,flowApproved:true,legacyApproved:gate.approved};
  assert.equal(gate.approved,false);
  assert.equal(compareSetupPhase(base).result,'PASS');
  assert.equal(compareSetupPhase(base).legacyApproved,false);
  assert.equal(compareSetupPhase(base).mode,'SHADOW_ONLY');
  for(const change of [{reloadConfirmed:false},{flowApproved:false},{strategy:'E3'},{strategy:'E1'}]) {
    assert.equal(compareSetupPhase({...base,...change}).result,'WAIT');
  }
});


test('shadow separates unavailable closed bars and source provenance from a real wait', () => {
  const {compareSetupPhase}=require('../js/strategy/phases-f1-f6.js');
  const base={routeApproved:true,flowApproved:true,reloadConfirmed:true,legacyApproved:false};
  const partial={status:'PARTIAL',missingTf:['5m'],phases:{F2:true,F3:false,F4:false},priorImpulse:true};
  for(const strategy of ['E1','E3']){
    const x=compareSetupPhase({...base,strategy,evidence:partial});
    assert.equal(x.result,'INSUFFICIENT_DATA');
    assert.deepEqual(x.missingTf,['5m']);
    assert.equal(x.legacyApproved,false);
  }
  assert.equal(compareSetupPhase({...base,strategy:'E2',evidence:partial}).result,'PASS');
  assert.equal(compareSetupPhase({...base,strategy:'E2',evidence:{...partial,missingTf:['15m']}}).result,'INSUFFICIENT_DATA');
  const full={...partial,status:'CLOSED',missingTf:[],tradesSource:'OBSERVED_COUNT',takerSource:'OBSERVED_USD_M'};
  assert.equal(compareSetupPhase({...base,strategy:'E1',evidence:full}).result,'WAIT');
  assert.equal(compareSetupPhase({...base,strategy:'E1',evidence:{...full,takerSource:'UNAVAILABLE'}}).result,'INSUFFICIENT_DATA');
  assert.equal(compareSetupPhase({...base,strategy:'E1',evidence:{...full,tradesSource:'UNAVAILABLE',phases:{F4:true}}}).result,'PASS');
});

test('operating Cloud route will not promote open continuation, a forced bucket or old LTB without closed structure',()=>{
 const base=baseInput({requirePaperTrigger:true, forcedBucket:'E3',isFreshLtb:true,liveContinuation:true,paperClockSec:1800025,
   paperEvidence:{version:1,status:'INSUFFICIENT_DATA',reason:'VELAS_PERP_FECHADAS_INCOMPLETAS'}});
 const route=classifyAndRouteStrategy(base);
 assert.equal(route.approved,false);
 assert.equal(route.routeVeto,'VELAS_PERP_FECHADAS_INCOMPLETAS');
 assert.equal(route.isRootEntry,false);
});
for(const side of ['LONG','SHORT']) for(const setup of ['E1','E2','E3']) test('Cloud persists the same closed '+setup+' contract for '+side,()=>{
 const P=require('../js/strategy/shared-e123-decision');
 const {candles}=require('./fixtures/paper-trigger-fixture.cjs');
 const rows=candles({setup,side}), symbol='TESTUSDT',tf='5m',paperClockSec=1800025,trigger=rows.at(-1);
 const evidence=P.buildPaperTriggerEvidence({candles:rows,symbol,side,tf,asOfSec:paperClockSec,triggerOpenSec:trigger.time});
 const sign=side==='LONG'?1:-1;
 const base=baseInput({side,curPrice:trigger.close,requirePaperTrigger:true,paperClockSec,paperEvidence:evidence,
  accum:{maxRng:4,macroRange:4,hasHtfAccum:true,r5:4,r15:4,r1h:4,r4h:0,r1d:0},
  oiEff:sign*6,oiTr4h:sign*30,expBtc:sign*4,expBtc1h:sign*2,expBtc15:sign*3,exp5:sign*3,exp1:sign*1,
  lsr5:side==='LONG'?1.05:2.2,lsrTr5:sign*(-0.6),forcedBucket:setup==='E3'?'E1':'E3'});
 base.barInfo={...base.barInfo,closedBar:trigger,closedBarBull:side==='LONG',closedBarBear:side==='SHORT'};
 const route=classifyAndRouteStrategy(base);
 assert.equal(route.approved,true,route.routeVeto);
 assert.equal(route.strategyKey,setup);
 assert.equal(P.samePaperTrigger(route.paperTrigger,evidence),true);
 assert.equal(route.reloadConfirmed,setup==='E2');
 assert.equal(route.isRootEntry,setup==='E1');
});

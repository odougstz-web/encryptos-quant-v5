'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyAndRouteStrategy, resolvePillarAgentVote, resolveA12AgentState, resolveOosApproval, resolvePhaseGate, resolveMedian20Gate } = require('../cloud-worker/telegram-top3-notifier.js');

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
      closedBar: { low: 99, high: 101, close: 100.5, close: 100.5, open: 100, closedBarBull: true, closedBarBear: false, closedBarTakerLong: 1.2, closedBarTakerShort: 0.8 },
      lowerWickPct: 45,
      upperWickPct: 10,
      closedBarBull: true,
      closedBarBear: false,
      closedBarTakerLong: 1.2,
      closedBarTakerShort: 0.8
    },
    accum: { maxRng: 4, macroRange: 4, r15: 4, r1h: 4, r1d: 4, r4h: 4, label: 'fixture' },
    oiEff: 1,
    oi5m: 6,
    oiTr4h: 30,
    oiAvailable: true,
    lsr5: 1.2,
    lsrAvailable: true,
    rsi5: 50,
    isFreshLtb: true,
    closedEngineConfirmed: true,
    trapAudit: { pillars: [] },
    forcedBucket: null,
    panelRank: 10,
    hft: { trMin1: 800, tpsRatio: 1.3 },
    expBtc: 1,
    expBtc1h: 1,
    fundingRate: 0,
    macroPermission: true,
    ...overrides
  };
}

test('Cloud router falls back to E2 when the E3 trigger is absent but EMA21 pullback conditions remain active', () => {
  const input = baseInput({
    isFreshLtb: false,
    barInfo: {
      ...baseInput().barInfo,
      shelfLow6: 89,
      closedBar: { ...baseInput().barInfo.closedBar, low: 97, close: 100.5 }
    }
  });
  const route = classifyAndRouteStrategy(input);
  assert.equal(route.strategyKey, 'E2');
});

test('Cloud router selects E2 for an aligned EMA21 pullback when E3 structure is absent', () => {
  const input = baseInput({
    isFreshLtb: false,
    barInfo: {
      ...baseInput().barInfo,
      shelfLow6: 89,
      closedBar: { ...baseInput().barInfo.closedBar, low: 100.5, close: 100.2 }
    }
  });
  const route = classifyAndRouteStrategy(input);
  assert.equal(route.strategyKey, 'E2');
});

test('Cloud router gives E3 priority when higher-low structure and fresh breakout coexist', () => {
  const route = classifyAndRouteStrategy(baseInput());
  assert.equal(route.strategyKey, 'E3');
  assert.equal(route.f1CopyEligible, true);
});

test('Cloud router vetoes all strategies outside Top 35 or below 753 trades/min', () => {
  const route = classifyAndRouteStrategy(baseInput({
    panelRank: 36,
    hft: { trMin1: 752, tpsRatio: 1.3 }
  }));
  assert.equal(route.strategyKey, 'E1');
  assert.equal(route.f1CopyEligible, false);
  assert.match(route.routeVeto, /fora_F1_Copy/);
});

test('Cloud forcedBucket overrides automatic strategy classification', () => {
  const route = classifyAndRouteStrategy(baseInput({ forcedBucket: 'E2' }));
  assert.equal(route.strategyKey, 'E2');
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
  assert.match(route.rootPillars[0].detail, /OI 5m/);
});

test('Cloud E2 uses the shared Desk minimum taker ratio instead of a hardcoded threshold', () => {
  const route = classifyAndRouteStrategy(baseInput({
    forcedBucket: 'E2',
    minTakerRatio: 1.25
  }));

  assert.equal(route.strategyKey, 'E2');
  assert.match(route.routeVeto, /taker|fluxo/i);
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
  assert.equal(resolvePhaseGate({ highestPhase: 0, minPhase: 'F3' }).approved, false);
});

test('Cloud applies optional Trades Median20 confirmation only when enabled by Desk', () => {
  assert.equal(resolveMedian20Gate({ requireMedian20: false, tradesMedianRatio: null }).approved, true);
  assert.equal(resolveMedian20Gate({ requireMedian20: true, tradesMedianRatio: 1.12 }).approved, true);
  assert.equal(resolveMedian20Gate({ requireMedian20: true, tradesMedianRatio: 0.94 }).approved, false);
  assert.equal(resolveMedian20Gate({ requireMedian20: true, tradesMedianRatio: null }).approved, false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Decision = require('../js/strategy/shared-e123-decision.js');

test('shared classifier reproduces Paper/Super Panel E1 root bucket', () => {
  const result = Decision.classifyBucket({
    side: 'LONG',
    hasNullExp: false,
    oiEff: 5,
    oiTr4h: 12,
    lsr5: 1.1,
    lsrTr5: -0.3,
    eb5: 4,
    eb15: 2,
    eb1h: 1,
    eb4h: 4,
    exp5: 3,
    exp1: 1,
    rsi5: 54,
    chg1d: 0,
    accum: { r5: 4, r15: 2, r1h: 2, r4h: 2, r1d: 1, macroRange: 2, maxRng: 4, hasHtfAccum: false, label: '5m·R4' },
    hft: { trMin1: 900, tpsRatio: 1.5, maxTl: 1, trades1D: 100000 }
  });
  assert.equal(result.tridentTriggered, true);
  assert.equal(result.bucket, 'E1_WAVE_START');
  assert.equal(result.bucketState, 'TRIGGERED');
});

test('shared classifier reproduces Paper/Super Panel E2 reload bucket', () => {
  const result = Decision.classifyBucket({
    side: 'LONG',
    hasNullExp: false,
    oiEff: 5,
    oiTr4h: 20,
    lsr5: 1.1,
    lsrTr5: -0.4,
    eb5: 4,
    eb15: 3,
    eb1h: 2,
    eb4h: 4,
    exp5: 3,
    exp1: 1,
    rsi5: 52,
    chg1d: 2,
    accum: { r5: 2, r15: 2, r1h: 2, r4h: 2, r1d: 1, maxRng: 2, hasHtfAccum: false, label: '15m·R2' },
    hft: { trMin1: 900, tpsRatio: 1.5, maxTl: 1, trades1D: 100000 }
  });
  assert.equal(result.bucket, 'E2_PULLBACK');
  assert.equal(result.bucketState, 'TRIGGERED');
});

test('shared classifier reproduces Paper/Super Panel E3 second-wave bucket', () => {
  const result = Decision.classifyBucket({
    side: 'LONG',
    hasNullExp: false,
    oiEff: 5,
    oiTr4h: 30,
    lsr5: 1.1,
    lsrTr5: -0.4,
    eb5: 4,
    eb15: 3,
    eb1h: 2,
    eb4h: 28,
    eb1d: 90,
    exp5: 3,
    exp1: 1,
    rsi5: 52,
    chg1d: 14,
    accum: { r5: 2, r15: 3, r1h: 4, r4h: 4, r1d: 2, maxRng: 4, hasHtfAccum: true, label: '1h·R4' },
    hft: { trMin1: 900, tpsRatio: 1.5, maxTl: 1, trades1D: 100000 }
  });
  assert.equal(result.bucket, 'E3_NEW_OPPORTUNITY');
  assert.equal(result.bucketState, 'TRIGGERED');
});

test('shared engine triggers E1 at the start-of-wave signature and returns separate scores', () => {
  const result = Decision.evaluateEngines({
    side: 'LONG',
    bucket: 'E1_WAVE_START',
    bucketState: 'TRIGGERED',
    oiEff: 1,
    derivedEb: 2,
    hftJump: 1.4,
    maxTl: 1,
    trMin1: 800,
    hasSolidCause: true,
    releaseNow: true,
    closedTaker: 1.1,
    liveContinuation: false,
    reloadSignal: false,
    springOr2ndWave: false,
    accum: { maxRng: 3 },
    preferredEngineKey: 'E1_BOX_IGNITION'
  });
  assert.equal(result.winner.key, 'E1_BOX_IGNITION');
  assert.equal(result.winner.triggered, true);
  assert.equal(result.readyToEnter, true);
  assert.deepEqual(Object.keys(result.scores), ['E1', 'E2', 'E3']);
});

test('shared engine respects shield veto and does not convert ARMING into an entry', () => {
  const base = {
    side: 'LONG',
    bucket: 'E3_NEW_OPPORTUNITY',
    bucketState: 'TRIGGERED',
    oiEff: 2,
    derivedEb: 4,
    hftJump: 1.5,
    maxTl: 2,
    trMin1: 900,
    hasSolidCause: true,
    releaseNow: true,
    closedTaker: 1.2,
    springOr2ndWave: true,
    accum: { maxRng: 4 },
    preferredEngineKey: 'E3_SWEEP_LTB'
  };
  assert.equal(Decision.evaluateEngines({ ...base, candleShieldVeto: 'reject' }).readyToEnter, false);
  assert.equal(Decision.evaluateEngines({ ...base, bucketState: 'ARMING' }).readyToEnter, false);
});

test('shared classifier mirrors directional momentum inputs for SHORT setups', () => {
  const result = Decision.classifyBucket({
    side: 'SHORT',
    hasNullExp: false,
    oiEff: -5,
    oiTr4h: -30,
    lsr5: 2.0,
    lsrTr5: 0.6,
    eb5: -4,
    eb15: -3,
    eb1h: -2,
    eb4h: -28,
    eb1d: -90,
    exp5: -3,
    exp1: -1,
    rsi5: 48,
    chg1d: -14,
    accum: { r5: 2, r15: 3, r1h: 4, r4h: 4, r1d: 2, maxRng: 4, hasHtfAccum: true, label: '1h·R4' },
    hft: { trMin1: 900, tpsRatio: 1.5, maxTl: 1, trades1D: 100000 }
  });
  assert.equal(result.tridentTriggered, true);
  assert.equal(result.bucket, 'E3_NEW_OPPORTUNITY');
  assert.equal(result.bucketState, 'TRIGGERED');
});

test('shared HFT normalization uses the same trade-rate fallback and 0.30 TPS floor as Paper', () => {
  const hft = Decision.extractHftMetrics({
    'trades_minute:1m': 600,
    'trades_minute:5m': 700,
    'trades_minute:30m': 400,
    'trades:1D': 100000,
    'trades_second:1m': 10,
    'trades_second:5m': 11,
    'trades_second:30m': 6,
    '__tpsRatio': 1.3,
    'trades_level:1m': 1,
    'trades_level:5m': 2
  });
  assert.equal(hft.trMin1, 600);
  assert.equal(hft.tps1, 10);
  assert.equal(hft.maxTl, 2);
  assert.ok(hft.tpsRatio > 8.7 && hft.tpsRatio < 8.8);
});

test('shared MTF normalization matches Paper ranges, HTF accumulation and dominant label', () => {
  const accum = Decision.extractMtfAccumulation({
    'range_level:5m': 2,
    'range_level:1m': 3,
    'range_level:15m': 2,
    'range_level:30m': 4,
    'range_level:1h': 3,
    'range_level:4h': 2,
    'range_level:1D': 5
  });
  assert.equal(accum.r5, 3);
  assert.equal(accum.r15, 4);
  assert.equal(accum.r1h, 3);
  assert.equal(accum.r4h, 5);
  assert.equal(accum.maxRng, 5);
  assert.equal(accum.hasHtfAccum, true);
  assert.equal(accum.dominantTf, '4h');
  assert.equal(accum.label, '4H·R5+1H·R3+15M·R4');
});

test('shared OI trend normalization follows Paper 5m-first and 4h fallback semantics', () => {
  assert.equal(Decision.getEffectiveOiTrend({
    'oi_trend:5m': 3.2,
    'oi_trend:15m': 9.5,
    'oi_trend:4h': 40
  }), 3.2);
  assert.equal(Decision.getEffectiveOiTrend({
    'oi_trend:5m': 0,
    'oi_trend:15m': 9.5,
    'oi_trend:4h': 40
  }), 8.8);
});

test('shared G1-G8 assignment matches Paper priority order', () => {
  const base = { side: 'LONG', bucket: 'E1_WAVE_START', eb5: 0, eb1h: 0, maxRng: 2, rsi5: 55 };
  assert.equal(Decision.assignSubBot({ ...base, btcReset: true, eb5: 2, eb1h: 0 }), 'G5');
  assert.equal(Decision.assignSubBot({ ...base, bucket: 'E3_NEW_OPPORTUNITY' }), 'G8');
  assert.equal(Decision.assignSubBot({ ...base, hasHtfAccum: true, eb5: 2, eb1h: 1.3 }), 'G7');
  assert.equal(Decision.assignSubBot({ ...base, maxRng: 4 }), 'G6');
  assert.equal(Decision.assignSubBot({ ...base, bucket: 'E2_PULLBACK', inC2OrC3: true }), 'G4');
  assert.equal(Decision.assignSubBot({ ...base, bucket: 'E2_PULLBACK', inC2OrC3: false }), 'G2');
  assert.equal(Decision.assignSubBot(base), 'G1');
  assert.equal(Decision.assignSubBot({ ...base, side: 'SHORT', trapType: 'LONG_TRAP' }), 'G8');
  assert.equal(Decision.assignSubBot({ ...base, side: 'SHORT', trapType: 'SHORT_TRAP' }), 'G4');
});
  
test('shared normalizer aligns MTF, OI, HFT, EXP fallback and session context', () => {
  const context = Decision.normalizeCoinContext({
    __hasNullExp: false,
    'oi_trend:5m': 0, 'oi_trend:4h': 20, 'lsr:5m': 1.2,
    'exp:1m': 1, 'exp:5m': 3, 'exp_btc:5m': 0,
    'range_level:1m': 4, 'range_level:5m': 2,
    'range_level:30m': 3, 'range_level:15m': 1,
    'range_level:1h': 2, 'range_level:4h': 1, 'range_level:1D': 4,
    'trades_minute:1m': 300, 'trades_minute:5m': 240, 'trades_minute:30m': 120,
    'trades:1D': 2500000, 'trades_second:1m': 5, 'trades_second:5m': 4,
    'trades_second:30m': 2, '__tpsRatio': 1.1, 'trades_level:1h': 1,
    'rsi:1m': 50, 'price_change:1D': 2, '__session': { hEb: 3, pkEb: 4 }
  }, { 'exp:5m': 1 });
  assert.equal(context.oiEff, 4.4);
  assert.equal(context.accum.r5, 4);
  assert.equal(context.accum.r15, 3);
  assert.equal(context.accum.r4h, 4);
  assert.equal(context.accum.hasHtfAccum, true);
  assert.equal(context.hft.trades1D, 2500000);
  assert.equal(context.session.hEb, 3);
  assert.equal(context.eb5, 2);
  assert.equal(context.rsi5, 50);
});

test('shared E1 absorption-arm classification uses the normalized Paper context', () => {
  const context = Decision.normalizeCoinContext({
    'oi_trend:5m': 0.5, 'lsr:5m': 1.2,
    'exp:1m': 0, 'exp:5m': 0, 'exp_btc:5m': 0,
    'range_level:5m': 4, 'trades_minute:1m': 900,
    'trades_second:1m': 15, 'trades_second:5m': 15, 'trades_second:30m': 10,
    'rsi:1m': 50
  });
  const result = Decision.classifyBucket({ ...context, side: 'LONG' });
  assert.equal(result.bucket, 'E1_WAVE_START');
  assert.equal(result.bucketState, 'ARMING');
});

test('contextual paper taker only accepts corroborated fresh closed break', () => {
  const evidence = { ratio: 0.92, minimum: 1.15, wick: 16.1, realTaker: true, freshBreak: true, directionalClose: true, macroCause: true, flowConfirmed: true, nearBase: true, rejected: false };
  assert.equal(Decision.evaluateTakerContext(evidence).mode, 'BREAKOUT_CONTEXT');
  for (const key of ['realTaker','freshBreak','directionalClose','macroCause','flowConfirmed','nearBase']) {
    assert.equal(Decision.evaluateTakerContext({ ...evidence, [key]: false }).approved, false, key);
  }
  assert.equal(Decision.evaluateTakerContext({ ...evidence, ratio: 0.84 }).approved, false);
  assert.equal(Decision.evaluateTakerContext({ ...evidence, wick: 45 }).approved, false);
  assert.equal(Decision.evaluateTakerContext({ ...evidence, rejected: true }).approved, false);
  assert.equal(Decision.evaluateTakerContext({ ...evidence, ratio: 1.2, freshBreak: false }).mode, 'STANDARD');
  assert.equal(Decision.evaluateTakerContext({ ...evidence, ratio: null }).approved, false);
});
test('stretch is a monitoring state, not automatic E2 entry', () => {
  assert.equal(Decision.monitoringState('stop_estrutural_esticado(8.08%>5.5%)'), 'WAIT_PULLBACK');
  assert.equal(Decision.monitoringState('stop_estrutural_esticado(8.08%>5.5%)', true), 'PULLBACK_FORMING');
  assert.equal(Decision.monitoringState('taker_contexto(0.84)'), 'WAIT_FLOW');
});

test('E2 receives balanced-flow confirmation only after a valid closed retest', () => {
  const setup = { side: 'LONG', ema21: 100, price: 101, nearDynamicEmas: true,
    bar: { open: 99.5, low: 98, close: 101 } };
  const flow = { strategy: 'E2', ratio: 1.03, minimum: 1.15, wick: 16, realTaker: true,
    direction: 'LONG', directionalClose: true, macroCause: true, flowConfirmed: true,
    nearBase: true, freshBreak: false, rejected: false,
    reloadConfirmed: Decision.confirmedReload(setup) };
  assert.equal(flow.reloadConfirmed, true);
  assert.equal(Decision.evaluateTakerContext(flow).mode, 'RELOAD_CONTEXT');
  assert.equal(Decision.evaluateTakerContext({ ...flow, strategy: 'E1' }).approved, false);
  assert.equal(Decision.evaluateTakerContext({ ...flow, strategy: 'E3' }).approved, false);
  for (const key of ['realTaker', 'directionalClose', 'macroCause', 'flowConfirmed', 'nearBase', 'reloadConfirmed']) {
    assert.equal(Decision.evaluateTakerContext({ ...flow, [key]: false }).approved, false, key);
  }
  for (const contrary of [{ ratio: 0.99 }, { wick: 31 }, { rejected: true }, { ratio: null }]) {
    assert.equal(Decision.evaluateTakerContext({ ...flow, ...contrary }).approved, false);
  }
  assert.equal(Decision.evaluateTakerContext({ ...flow, ratio: 1.30, reloadConfirmed: false }).mode, 'WAIT_RELOAD');
  assert.equal(Decision.confirmedReload({ ...setup, price: 99.9 }), false);
  assert.equal(Decision.confirmedReload({ ...setup, bar: { open: 100.2, low: 100.1, close: 101 } }), false);
  assert.equal(Decision.confirmedReload({ ...setup, bar: { open: 102, low: 99, close: 100.5 } }), false);
  assert.equal(Decision.confirmedReload({ ...setup, side: 'SHORT', price: 99,
    bar: { open: 100.5, high: 102, close: 99 } }), true);
});

test('E3 requires first impulse, accumulated context and directional reclaim', () => {
  const e3 = { side: 'LONG', bucket: 'E3_NEW_OPPORTUNITY', bucketState: 'TRIGGERED',
    oiEff: 2, derivedEb: 4, hftJump: 1.5, accum: { hasHtfAccum: true },
    hadFirstShot: true, springOr2ndWave: true };
  assert.equal(Decision.evaluateEngines(e3).winner.bucket, 'E3');
  assert.equal(Decision.evaluateEngines(e3).readyToEnter, true);
  assert.equal(Decision.evaluateEngines({ ...e3, hadFirstShot: false }).readyToEnter, false);
  assert.equal(Decision.evaluateEngines({ ...e3, accum: {} }).readyToEnter, false);
  assert.equal(Decision.evaluateEngines({ ...e3, springOr2ndWave: false }).readyToEnter, false);
  const up = { boxBreakoutUp: true, wyckoffReaccumSweepLps: true, boxSweepReclaimUp: true };
  const down = { boxBreakoutDown: true, wyckoffRedistributionLps: true, boxSweepReclaimDown: true };
  for (const [features, side] of [[up, 'SHORT'], [down, 'LONG']]) {
    assert.deepEqual(Decision.directionalChartSignals(features, side),
      { release: false, reload: false, reclaim: false });
  }
});

test('armed E1 is watch-only, and confirmed E2 is not relabelled as E1', () => {
  const signals = { side: 'LONG', oiEff: 3, derivedEb: 4, trMin1: 850,
    hasSolidCause: true, releaseNow: true, closedTaker: 1.2, accum: { maxRng: 4 } };
  assert.equal(Decision.evaluateEngines({ ...signals, bucket: 'E1_WAVE_START', bucketState: 'ARMING' }).readyToEnter, false);
  const reload = Decision.evaluateEngines({ ...signals, bucket: 'E2_PULLBACK',
    bucketState: 'TRIGGERED', reloadSignal: true, preferredEngineKey: 'E1_BOX_IGNITION' });
  assert.ok(reload.candidates.filter(candidate => candidate.triggered).length > 1);
  assert.equal(reload.winner.bucket, 'E2');
});

test('the Cloud, Radar and Paper executor all keep the E2 flow context', () => {
  const source = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  const worker = source('cloud-worker/telegram-top3-notifier.js');
  const panel = source('js/ui/super-ensemble-panel.js');
  const paper = source('js/core/paperbot-telegram-live.js');
  assert.match(worker, /strategy: route\.strategyKey, reloadConfirmed: route\.reloadConfirmed/);
  assert.match(panel, /strategy: winner\.bucket, reloadConfirmed: reloadSignal/);
  assert.match(panel, /takerContext: auditedItem\.flowEvidence/);
  assert.match(paper, /evaluateTakerContext\?\.\(\{ \.\.\.meta\.takerContext, ratio: takerRatio, minimum: cfg\.minTakerRatio/);
  assert.ok(worker.indexOf('const macroVeto =') < worker.indexOf('const flowEvidence ='));
});

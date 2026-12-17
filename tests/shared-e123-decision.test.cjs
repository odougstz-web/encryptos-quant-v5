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

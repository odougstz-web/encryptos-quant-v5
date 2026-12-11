'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../js/strategy/backtest-engine.js');
const bridge = require('../js/ml/ml-brain-bridge.js');

test('vetor aplicado ao modelo prioriza Reload LPS e penaliza vácuo de liquidez', () => {
  const features = { wyckoffReaccumSweepLps: true, hasLiquidityAbove: true, liquidityVacuumTop: true };
  const vector = bridge.encodeEngineFeature16(features);
  assert.equal(vector.length, 16);
  assert.equal(vector[6], 0.92);
  assert.equal(vector[9], 0.75);
  assert.equal(vector[13], -0.90);
  assert.equal(bridge.encodeEngineFeature16({ hasLiquidityAbove: true })[13], 0.82);
  assert.equal(bridge.encodeEngineFeature16({ wyckoffSpringBull: true, lowerWickPct: 0.26 })[6], 1);
  assert.ok(vector.every(value => Number.isFinite(value) && Math.abs(value) <= 1));
});

test('troca os pesos no motor ativo sem recarregar nem reinstalar o hook', () => {
  global.EncryptosBacktestEngine = engine;
  const setBrain = (bias) => bridge.setLiveBrain({
    isRealTrainedModel: true, winModel: { weights: new Array(16).fill(0), bias }
  });
  try {
    assert.equal(setBrain(-3), true);
    const hooked = engine.evaluateLiveStatus;
    const candles = Array.from({ length: 80 }, (_, i) => ({
      time: 1700000000 + i * 900, open: 100 + i * .1, high: 101 + i * .1,
      low: 99 + i * .1, close: 100.5 + i * .1, volume: 1000
    }));
    const run = () => engine.runFullOptimization({ symbol: 'ETHUSDT', tf: '15m', candles });
    const before = run();
    assert.equal(before.ok, true);
    assert.equal(before.liveStatus.mlDecision, 'VETO_TRAP');
    for (const key of ['wyckoffReaccumSweepLps', 'hasLiquidityAbove', 'liquidityVacuumTop']) {
      assert.equal(typeof before.features.at(-1)[key], 'boolean');
    }
    assert.equal(setBrain(3), true);
    assert.equal(engine.evaluateLiveStatus, hooked);
    assert.equal(run().liveStatus.mlDecision, 'BOOST_MEGA');
    assert.equal(bridge.setLiveBrain(null), false);
    assert.equal(run().liveStatus.mlDecision, 'BOOST_MEGA');
  } finally {
    delete global.EncryptosBacktestEngine;
  }
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../js/backtest-engine.js');
const bridge = require('../js/ml-brain-bridge.js');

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
    isRealTrainedModel: true, vectorVersion: bridge.VECTOR_VERSION, winModel: { weights: new Array(16).fill(0), bias }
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
    assert.equal(run().liveStatus.mlDecision, 'BOOST_A_PLUS');
    assert.equal(bridge.setLiveBrain(null), false);
    assert.equal(run().liveStatus.mlDecision, 'BOOST_A_PLUS');
  } finally {
    delete global.EncryptosBacktestEngine;
  }
});

test('purga rótulos que cruzam a fronteira e rejeita dados de espaços legados', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: bridge.SAMPLE_PREFIX + i, candle_time: 100 + i, vec16: Array(16).fill(0)
  }));
  rows.push({ ...rows[0], id: 'LEGACY' });
  const { trainSet, testSet } = bridge.splitSamples(rows.reverse(), r => r.candle_time + 3);
  assert.equal(testSet[0].candle_time, 114);
  assert.equal(trainSet.at(-1).candle_time, 110);
  assert.equal(bridge.setLiveBrain({ isRealTrainedModel: true, winModel: { weights: Array(16).fill(0) } }), false);
});

test('observações ao vivo não alteram velas anteriores, nem OI/LSR ainda futuros', () => {
  const candles = Array.from({ length: 70 }, (_, i) => ({
    time: 1700000000 + i * 900, open: 100 + i * .1, high: 101 + i * .1,
    low: 99 + i * .1, close: 100.5 + i * .1, volume: 1000
  }));
  const ctx = { symbol: 'BTCUSDT', tf: '15m', candles };
  const base = engine.buildFeatureMatrix(ctx);
  const future = [{ time: candles.at(-1).time + 1800, value: 1e9 }];
  const withLive = engine.buildFeatureMatrix({
    ...ctx, fundingRate: 0.01, oiPoints: future, lsrPoints: future,
    eassetsSnapshot: { 'rsi:15m': [90, 90, 90], 'range_level:15m': [5, 5, 5] }
  });
  assert.deepEqual(withLive.slice(0, -1), base.slice(0, -1));
  assert.equal(withLive.at(-1).fundingSafeBull, false);
});

test('escada de liquidez conserva o mesmo lote restante nas duas direções', () => {
  function simulate(side) {
    const isLong = side === 'LONG', dir = isLong ? 1 : -1;
    const features = Array.from({length: 40}, (_, i) => {
      const move = i === 18 ? 4 : i === 19 ? 2 : 0;
      const price = 100 + dir * move;
      return { i, time: 1700000000 + i * 900, open: price, close: price, atr: 1,
        high: price + 0.1, low: price - 0.1, symbol: 'BTCUSDT' };
    });
    return engine.simulateStrategy({
      id: side, surfMode: 'LIQ_WYCKOFF_STEP',
      check: f => f.i === 17 ? side : null,
      calcLevels: () => ({entry: 100, risk: 1, stop: 100 - dir, liq1: 100 + 2 * dir,
        liq2: 100 + 3 * dir, target: 100 + 7 * dir})
    }, features, {oosSplitRatio: 0}).signals[0];
  }
  const long = simulate('LONG'), short = simulate('SHORT');
  assert.equal(long.resultPct, short.resultPct);
  assert.equal(long.resultPct, 1.93);
});

test('ordem valida o lado do stop e conserva teto de risco com preço de baixo valor', () => {
  const entry = 0.0001327, stop = 0.0001301, capital = 10000;
  const order = engine.calculateDeterministicOrder({side: 'LONG', entry, stop}, 'TESTUSDT', '15m', capital);
  assert.equal(order.payload.entry, entry);
  assert.equal(order.payload.stop, stop);
  assert.ok(order.payload.qty * (entry - stop + entry * 0.0015) <= capital * 0.005);
  assert.ok(order.payload.qty * entry <= capital * 3);
  assert.equal(engine.calculateDeterministicOrder({side: 'SHORT', entry, stop}, 'TESTUSDT'), null);
});

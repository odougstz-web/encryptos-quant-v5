'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EngineControl = require('../js/core/engine-control-config.js');

test('normalizes the shared risk, strategy and worker sections', () => {
  const config = EngineControl.normalize({
    risk: { riskPerTradePct: 0.8, maxLeverage: 7, cooldownMin: 30 },
    strategy: { minScoreLong: 76, minScoreShort: 79, requireOosPositive: true },
    worker: { engineCandlesLimit: 420, engineMaxCandidates: 16 }
  });

  assert.equal(config.risk.riskPerTradePct, 0.8);
  assert.equal(config.risk.maxLeverage, 7);
  assert.equal(config.risk.cooldownMin, 30);
  assert.equal(config.strategy.minScoreLong, 76);
  assert.equal(config.strategy.minScoreShort, 79);
  assert.equal(config.strategy.requireOosPositive, true);
  assert.equal(config.worker.engineCandlesLimit, 420);
  assert.equal(config.worker.engineMaxCandidates, 16);
});

test('resolves canonical multi-timeframe layers from one shared config', () => {
  const config = EngineControl.normalize({
    mtf: {
      travelMode: 'CANONICAL_WYCKOFF',
      useLearnedTimeframe: false
    }
  });
  const layers = EngineControl.resolveTimeframes('5m', null, config);

  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '5m');
  assert.equal(layers.surfPrimaryTf, '15m');
  assert.equal(layers.surfSecondaryTf, '1h');
  assert.equal(layers.exitTf, '5m');
});

test('allows a learned entry timeframe without changing macro and confirmation layers', () => {
  const config = EngineControl.normalize({
    mtf: {
      travelMode: 'CUSTOM_MATRIX',
      useLearnedTimeframe: true,
      macroPrimaryTf: '1d',
      macroSecondaryTf: '4h',
      confirmationTf: '1h',
      entryTf: '5m',
      surfPrimaryTf: '15m',
      surfSecondaryTf: '1h',
      exitTf: '5m'
    }
  });
  const layers = EngineControl.resolveTimeframes('5m', '15m', config);

  assert.equal(layers.entryTf, '15m');
  assert.equal(layers.learnedTimeframeUsed, true);
  assert.equal(layers.macroPrimaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
});

test('maps legacy Cloud fields into the shared contract', () => {
  const config = EngineControl.fromLegacy({
    engineTf: '15m',
    mtfEnabled: true,
    minScoreLong: 72,
    minScoreShort: 77,
    minOiTrend: 1.4,
    riskPerTradePct: 0.6,
    engineCandlesLimit: 400,
    engineMaxCandidates: 18,
    requireOosPositive: true
  });

  assert.equal(config.mtf.entryTf, '15m');
  assert.equal(config.mtf.enabled, true);
  assert.equal(config.strategy.minScoreLong, 72);
  assert.equal(config.strategy.minScoreShort, 77);
  assert.equal(config.strategy.minOiTrend, 1.4);
  assert.equal(config.risk.riskPerTradePct, 0.6);
  assert.equal(config.worker.engineCandlesLimit, 400);
  assert.equal(config.worker.engineMaxCandidates, 18);
  assert.equal(config.strategy.requireOosPositive, true);
});

test('creates a canonical decision event envelope shared by Paper and Cloud', () => {
  const event = EngineControl.createDecisionEvent({
    ts: 1734451200000,
    signalId: 'SIG-123',
    signalCycle: 9,
    symbol: 'akeusdt',
    side: 'sell',
    tf: '5m',
    strategyKey: 'E2',
    sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
    stage: 'execution',
    verdict: 'skipped',
    reason: 'limite_operacional',
    positionId: null,
    score: 88
  });

  assert.equal(event.schema, 'encryptos.decision-event.v1');
  assert.equal(event.ts, 1734451200000);
  assert.equal(event.iso, new Date(1734451200000).toISOString());
  assert.equal(event.signalId, 'SIG-123');
  assert.equal(event.cycle, 9);
  assert.equal(event.symbol, 'AKEUSDT');
  assert.equal(event.side, 'SHORT');
  assert.equal(event.strategyKey, 'E2');
  assert.equal(event.sourcePipeline, 'CLOUD_TELEGRAM_WORKER');
  assert.equal(event.stage, 'EXECUTION');
  assert.equal(event.verdict, 'SKIPPED');
  assert.equal(event.reason, 'limite_operacional');
  assert.equal(event.score, 88);
});

test('canonical decision events keep absent cycle IDs null instead of converting them to zero', () => {
  const event = EngineControl.createDecisionEvent({ symbol: 'BTCUSDT' });
  assert.equal(event.cycle, null);
  assert.equal(event.signalId, null);
  assert.equal(event.strategyKey, 'UNKNOWN');
  assert.equal(event.verdict, 'SKIPPED');
});

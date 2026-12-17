'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeRuntimeConfig, buildConfigSyncReceipt } = require('../cloud-worker/telegram-top3-notifier.js');

test('Cloud fails closed when Desk operational authorization is absent', () => {
  const cfg = mergeRuntimeConfig({
    engineControl: { risk: { maxLeverage: 8 } }
  });

  assert.equal(cfg.operationalStateKnown, false);
  assert.equal(cfg.paused, true);
  assert.equal(cfg.botActive, false);
});

test('explicit Desk paused state takes precedence over enabled flags', () => {
  const cfg = mergeRuntimeConfig({
    paused: false,
    enabled: true,
    botActive: true,
    operational: { paused: true, enabled: true, source: 'desk-test' }
  });

  assert.equal(cfg.operationalStateKnown, true);
  assert.equal(cfg.paused, true);
  assert.equal(cfg.botActive, false);
});

test('Cloud accepts an explicit active Desk operational state', () => {
  const cfg = mergeRuntimeConfig({
    operational: { paused: false, source: 'desk-test', updatedAt: 123456 }
  });

  assert.equal(cfg.operationalStateKnown, true);
  assert.equal(cfg.paused, false);
  assert.equal(cfg.botActive, true);
});

test('Cloud uses the shared Super Panel engine-control snapshot', () => {
  const cfg = mergeRuntimeConfig({
    operational: { paused: false, source: 'desk-test' },
    engineControl: {
      risk: { maxLeverage: 7, riskPerTradePct: 0.6, maxStopPct: 2.8 },
      strategy: { minScoreLong: 73, minScoreShort: 76, mlMinProb: 49 },
      mtf: { entryTf: '5m', macroPrimaryTf: '4h' }
    }
  });

  assert.equal(cfg.engineControl.risk.maxLeverage, 7);
  assert.equal(cfg.engineControl.risk.riskPerTradePct, 0.6);
  assert.equal(cfg.engineControl.strategy.minScoreLong, 73);
  assert.equal(cfg.engineControl.strategy.mlMinProb, 49);
  assert.equal(cfg.engineControl.mtf.entryTf, '5m');
  assert.equal(cfg.engineControl.mtf.macroPrimaryTf, '4h');
});


test('Cloud receipt records the exact source revision and only a safe effective-config summary', () => {
  const source = {
    configRevision: 'desk-67890',
    configRevisionAt: 67890,
    updatedAt: 67891,
    paused: false,
    telegramToken: 'must-not-be-copied',
    authSecret: 'must-not-be-copied'
  };
  const effective = mergeRuntimeConfig(source);
  const receipt = buildConfigSyncReceipt('telegramCloud', source, 70000, 'APPLIED', 12, effective);
  assert.equal(receipt.engine, 'telegramCloud');
  assert.equal(receipt.sourceRevision, 'desk-67890');
  assert.equal(receipt.status, 'APPLIED');
  assert.equal(receipt.operationalStateKnown, true);
  assert.equal(receipt.cycle, 12);
  assert.equal(JSON.stringify(receipt).includes('must-not-be-copied'), false);
  assert.equal(buildConfigSyncReceipt('unknown-consumer', source, 70000, 'APPLIED', 12, effective), null);
});

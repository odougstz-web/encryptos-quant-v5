'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EngineControl = require('../js/core/engine-control-config.js');


test('Paper Bot config receipt writes the exact received Desk revision to Firebase', async () => {
  const originalFetch = global.fetch;
  const originalCloudSync = global.EncryptosCloudSync;
  let request = null;
  global.EncryptosCloudSync = { getConfig: () => ({ dbUrl: 'https://encryptos-cloud-default-rtdb.firebaseio.com' }) };
  global.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200 };
  };
  try {
    const result = await EngineControl.publishSyncAck('paperBot', {
      configRevision: 'desk-12345',
      configRevisionAt: 12345,
      updatedAt: 12000,
      engineControl: { updatedAt: 12100, version: 1 }
    }, { operationalConfirmed: true, operationalEnabled: true });

    assert.equal(result.ok, true);
    assert.match(request.url, /engine_config_sync_status\/paperBot\.json$/);
    assert.equal(request.options.method, 'PATCH');
    const receipt = JSON.parse(request.options.body);
    assert.equal(receipt.sourceRevision, 'desk-12345');
    assert.equal(receipt.sourceRevisionAt, 12345);
    assert.equal(receipt.engineControlUpdatedAt, 12100);
    assert.equal(receipt.operationalConfirmed, true);
    assert.equal(receipt.operationalEnabled, true);
    assert.equal(receipt.sourceNode, 'telegram_cloud_config');
    assert.equal(receipt.configSnapshot.maxLeverage, 10);
    assert.equal(receipt.configSnapshot.entryTf, '5m');
    assert.equal(receipt.configSnapshot.sideMode, 'BOTH');
    assert.equal(receipt.configSnapshot.requireLtbBreak, false);
    assert.equal(receipt.configSnapshot.requireMedian20, true);
    assert.equal(receipt.updatedAt > 0, true);
    assert.equal(JSON.stringify(receipt).includes('botToken'), false);
  } finally {
    if (originalFetch === undefined) delete global.fetch;
    else global.fetch = originalFetch;
    if (originalCloudSync === undefined) delete global.EncryptosCloudSync;
    else global.EncryptosCloudSync = originalCloudSync;
  }
});

test('config receipt publisher rejects engines outside the browser shared-config contract', async () => {
  const result = await EngineControl.publishSyncAck('collector', { configRevision: 'desk-1' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'engine_not_supported');
});

test('default hierarchy checks 4H and 1D macro, 1H confirmation, then a smaller entry TF', () => {
  const cfg = EngineControl.normalize({});
  const layers = EngineControl.resolveTimeframes('15m', null, cfg);

  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '5m');
  assert.equal(layers.surfPrimaryTf, '15m');
  assert.equal(layers.surfSecondaryTf, '1h');
  assert.equal(layers.exitTf, '5m');
});

test('Desk position cap is preserved by the shared engine contract', () => {
  const defaults = EngineControl.normalize({});
  const deskCap = EngineControl.normalize({ risk: { maxOpenPositions: 6 } });
  const remoteCap = EngineControl.normalize({ risk: { maxOpenPositions: 3 } });
  const unlimited = EngineControl.normalize({ risk: { maxOpenPositions: 0 } });

  assert.equal(defaults.risk.maxOpenPositions, 6);
  assert.equal(deskCap.risk.maxOpenPositions, 6);
  assert.equal(remoteCap.risk.maxOpenPositions, 3);
  assert.equal(unlimited.risk.maxOpenPositions, 0);
});

test('legacy Desk cap 0 migrates to 6, while schema v2 preserves explicit unlimited', () => {
  const legacy = EngineControl.fromLegacy({ maxOpenPositions: 0 });
  const currentUnlimited = EngineControl.fromLegacy({ deskControlSchemaVersion: 2, maxOpenPositions: 0 });
  const currentCap = EngineControl.fromLegacy({ deskControlSchemaVersion: 2, maxOpenPositions: 4 });

  assert.equal(legacy.risk.maxOpenPositions, 6);
  assert.equal(currentUnlimited.risk.maxOpenPositions, 0);
  assert.equal(currentCap.risk.maxOpenPositions, 4);
});

test('LTB and Median20 Desk switches survive shared config normalization and legacy conversion', () => {
  const cfg = EngineControl.fromLegacy({
    deskControlSchemaVersion: 2,
    requireLtbBreak: true,
    requireMedian20: false
  });
  const legacy = EngineControl.toLegacy(cfg);

  assert.equal(cfg.strategy.requireLtbBreak, true);
  assert.equal(cfg.strategy.requireMedian20, false);
  assert.equal(legacy.requireLtbBreak, true);
  assert.equal(legacy.requireMedian20, false);
});

test('approved learned timeframe changes only the entry layer, not macro context', () => {
  const cfg = EngineControl.normalize({ mtf: { useLearnedTimeframe: true, entryTf: '15m' } });
  const layers = EngineControl.resolveTimeframes('15m', '5m', cfg);

  assert.equal(layers.entryTf, '5m');
  assert.equal(layers.learnedTimeframeUsed, true);
  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
});

test('disabling learned timeframe keeps the operator-selected entry timeframe', () => {
  const cfg = EngineControl.normalize({ mtf: { useLearnedTimeframe: false, entryTf: '15m' } });
  const layers = EngineControl.resolveTimeframes('15m', '5m', cfg);

  assert.equal(layers.entryTf, '15m');
  assert.equal(layers.learnedTimeframeUsed, false);
});

test('canonical Wyckoff profile uses the intended 4H/1D/1H macro hierarchy', () => {
  const cfg = EngineControl.normalize({ mtf: { travelMode: 'CANONICAL_WYCKOFF' } });
  const layers = EngineControl.resolveTimeframes('15m', null, cfg);

  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '5m');
});

test('custom matrix preserves operator-selected timeframes', () => {
  const cfg = EngineControl.normalize({
    mtf: {
      travelMode: 'CUSTOM_MATRIX',
      macroPrimaryTf: '1d',
      macroSecondaryTf: '4h',
      confirmationTf: '1h',
      entryTf: '3m',
      surfPrimaryTf: '15m',
      surfSecondaryTf: '1h',
      exitTf: '5m',
      useLearnedTimeframe: false
    }
  });
  const layers = EngineControl.resolveTimeframes('15m', '5m', cfg);

  assert.equal(layers.macroPrimaryTf, '1d');
  assert.equal(layers.macroSecondaryTf, '4h');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '3m');
  assert.equal(layers.surfPrimaryTf, '15m');
  assert.equal(layers.exitTf, '5m');
});

test('legacy Desk fields and nested engineControl round-trip without losing risk or MTF settings', () => {
  const raw = {
    leverage: 12,
    adaptiveLeverageEnabled: false,
    riskPerTradePct: 0.75,
    stopMode: 'ATR',
    stopAtrMult: 1.8,
    maxStopPct: 4,
    engineTf: '5m',
    travelMode: 'CUSTOM_MATRIX',
    macroPrimaryTf: '1d',
    macroSecondaryTf: '4h',
    confirmationTf: '1h',
    sideMode: 'BOTH',
    engineControl: {
      risk: { fixedStopPct: 2.2 },
      mtf: { useLearnedTimeframe: false },
      strategy: { minPhase: 'F4' }
    }
  };
  const cfg = EngineControl.fromLegacy(raw);
  const legacy = EngineControl.toLegacy(cfg);

  assert.equal(cfg.risk.leverageMode, 'FIXED');
  assert.equal(cfg.risk.maxLeverage, 12);
  assert.equal(cfg.risk.riskPerTradePct, 0.75);
  assert.equal(cfg.risk.stopMode, 'ATR');
  assert.equal(cfg.risk.atrStopMult, 1.8);
  assert.equal(cfg.risk.fixedStopPct, 2.2);
  assert.equal(cfg.mtf.entryTf, '5m');
  assert.equal(cfg.mtf.macroPrimaryTf, '1d');
  assert.equal(cfg.mtf.macroSecondaryTf, '4h');
  assert.equal(cfg.mtf.useLearnedTimeframe, false);
  assert.equal(cfg.strategy.minPhase, 'F4');
  assert.equal(legacy.leverage, 12);
  assert.equal(legacy.engineTf, '5m');
  assert.equal(legacy.stopMode, 'ATR');
});

test('invalid and unsafe numeric values are clamped into the supported risk envelope', () => {
  const cfg = EngineControl.normalize({
    risk: { leverage: 1000, maxLeverage: 1000, riskPerTradePct: 20, fixedStopPct: -3, maxStopPct: -4 },
    mtf: { travelMode: 'UNKNOWN', entryTf: '2w', macroPrimaryTf: '2w' },
    strategy: { sideMode: 'UPSIDE_DOWN', minScoreLong: 200 }
  });

  assert.equal(cfg.risk.maxLeverage, 50);
  assert.equal(cfg.risk.riskPerTradePct, 3);
  assert.equal(cfg.risk.fixedStopPct, 0.25);
  assert.equal(cfg.risk.maxStopPct, cfg.risk.minStopPct);
  assert.equal(cfg.mtf.travelMode, 'AUTO_TRAVEL');
  assert.equal(cfg.mtf.entryTf, '5m');
  assert.equal(cfg.mtf.macroPrimaryTf, '4h');
  assert.equal(cfg.strategy.sideMode, 'BOTH');
  assert.equal(cfg.strategy.minScoreLong, 100);
});


test('HFT and Swing presets select their own entry timeframe unless an approved learned TF exists', () => {
  const hft = EngineControl.normalize({ mtf: { travelMode: 'FAST_HFT_SCALP', entryTf: '5m', useLearnedTimeframe: false } });
  const swing = EngineControl.normalize({ mtf: { travelMode: 'SWING_MEGA_RUNNER', entryTf: '5m', useLearnedTimeframe: false } });
  assert.equal(EngineControl.resolveTimeframes('15m', null, hft).entryTf, '1m');
  assert.equal(EngineControl.resolveTimeframes('15m', null, swing).entryTf, '15m');
  const learnedHft = EngineControl.normalize({ mtf: { travelMode: 'FAST_HFT_SCALP', entryTf: '5m', useLearnedTimeframe: true } });
  assert.equal(EngineControl.resolveTimeframes('15m', '3m', learnedHft).entryTf, '3m');
});

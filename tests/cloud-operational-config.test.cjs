'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeRuntimeConfig, buildConfigSyncReceipt, evaluateSymbolCooldownGate, resolveCloudSizingSnapshot } = require('../cloud-worker/telegram-top3-notifier.js');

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

test('Cloud persists the adaptive structural sizing as an estimate without inventing realized USD PnL', () => {
  const riskPlan = {
    feasible: true,
    entry: 2,
    stop: 0.95,
    leverage: 5,
    sizing: { qty: 62.75, notionalUsd: 125.5, marginUsd: 25.1, maxLossUsd: 6.8 }
  };
  assert.deepEqual(resolveCloudSizingSnapshot(riskPlan, 'STRUCTURAL'), {
    plannedQty: 62.75,
    plannedNotionalUsd: 125.5,
    plannedMarginUsd: 25.1,
    plannedMaxLossUsd: 6.8,
    sizingEntryPrice: 2,
    sizingStopPrice: 0.95,
    sizingLeverage: 5,
    sizingSource: 'ADAPTIVE_RISK_PLAN',
    sizingBasis: 'STRUCTURAL_STOP',
    sizingStatus: 'SIMULATED_PLAN_ONLY'
  });
  assert.equal(resolveCloudSizingSnapshot(riskPlan, 'ATR'), null,
    'custom stop modes must not reuse sizing computed for the structural stop');
  assert.equal(resolveCloudSizingSnapshot({ ...riskPlan, sizing: { ...riskPlan.sizing, qty: 0 } }), null);
  assert.equal(resolveCloudSizingSnapshot({ ...riskPlan, sizing: { ...riskPlan.sizing, marginUsd: null } }), null);

  const source = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../cloud-worker/telegram-top3-notifier.js'),
    'utf8'
  );
  for (const field of ['plannedQty', 'plannedNotionalUsd', 'plannedMarginUsd', 'plannedMaxLossUsd', 'sizingStatus']) {
    assert.ok(source.includes(field), 'Cloud close history should preserve ' + field);
  }
  assert.match(source, /sizingStatus: w\.sizingSnapshot\?\.sizingStatus \|\| 'UNAVAILABLE'/);
  assert.ok(source.includes("sizingStatus: 'SIMULATED_PLAN_ONLY'"));
  assert.ok(source.includes('netPct: Number(res.totalNetPct.toFixed(2))'), 'Cloud continues to persist percentage return');
  assert.ok(source.includes('roePct: Number(res.totalRoePct.toFixed(2))'), 'Cloud continues to persist ROE');
  const sizingStart = source.indexOf('function resolveCloudSizingSnapshot(');
  const sizingEnd = source.indexOf('\nfunction calcCombinedRoe(', sizingStart);
  assert.ok(sizingStart >= 0 && sizingEnd > sizingStart, 'sizing helper must remain a distinct estimator');
  const sizingImplementation = source.slice(sizingStart, sizingEnd);
  assert.doesNotMatch(
    sizingImplementation,
    /(?:realizedUsd|realizedNetUsd|netUsd)\s*:/,
    'planned sizing must not create a realized USD PnL field'
  );
});

test('Cloud symbol cooldown blocks repeat entries for the configured 45 minutes', () => {
  const blocked = evaluateSymbolCooldownGate({
    side: 'LONG',
    cooldownAtSec: 100000,
    nowSec: 100001,
    cooldownSec: 2700,
    beReentrySec: 300
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.mode, 'SYMBOL_COOLDOWN');
  assert.equal(blocked.remainingSec, 2699);

  const expired = evaluateSymbolCooldownGate({
    side: 'LONG',
    cooldownAtSec: 100000,
    nowSec: 102700,
    cooldownSec: 2700,
    beReentrySec: 300
  });
  assert.equal(expired.allowed, true);
  assert.equal(expired.mode, 'COOLDOWN_CLEARED');
});

test('Cloud symbol cooldown preserves the intended five-minute BE second chance', () => {
  const lastTrade = {
    side: 'LONG',
    roePct: 0.4,
    beLocked: true,
    closedSec: 100000
  };
  const immediate = evaluateSymbolCooldownGate({
    side: 'LONG',
    lastTrade,
    nowSec: 100000,
    cooldownSec: 2700,
    beReentrySec: 300
  });
  assert.equal(immediate.allowed, false);
  assert.equal(immediate.remainingSec, 300);

  const afterFiveMinutes = evaluateSymbolCooldownGate({
    side: 'LONG',
    lastTrade,
    nowSec: 100300,
    cooldownSec: 2700,
    beReentrySec: 300
  });
  assert.equal(afterFiveMinutes.allowed, true);
  assert.equal(afterFiveMinutes.mode, 'COOLDOWN_CLEARED');
});

test('Cloud symbol cooldown permits only a confirmed opposite-trap reversal during quarantine', () => {
  const lastTrade = { side: 'LONG', roePct: -34.2, beLocked: false, closedSec: 100000 };
  const sameSide = evaluateSymbolCooldownGate({
    side: 'LONG', cooldownAtSec: 100000, lastTrade,
    nowSec: 100001, cooldownSec: 2700, beReentrySec: 300
  });
  assert.equal(sameSide.allowed, false);

  const unconfirmedFlip = evaluateSymbolCooldownGate({
    side: 'SHORT', cooldownAtSec: 100000, lastTrade,
    nowSec: 100001, cooldownSec: 2700, beReentrySec: 300,
    isConfirmedOppositeTrap: false
  });
  assert.equal(unconfirmedFlip.allowed, false);

  const confirmedFlip = evaluateSymbolCooldownGate({
    side: 'SHORT', cooldownAtSec: 100000, lastTrade,
    nowSec: 100001, cooldownSec: 2700, beReentrySec: 300,
    isConfirmedOppositeTrap: true
  });
  assert.equal(confirmedFlip.allowed, true);
  assert.equal(confirmedFlip.mode, 'TRAP_FLIP_REVERSAL');
});

test('Cloud audit consumes the persisted cooldown map before authorizing an E1/E2/E3 signal', () => {
  const source = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../cloud-worker/telegram-top3-notifier.js'),
    'utf8'
  );
  assert.match(source, /cooldownBySym: tgState\.cooldownBySym/);
  assert.match(source, /cooldownAtSec: extras\.cooldownBySym\?\.\[sym\]/);
  assert.match(source, /else if \(!reentryAllowed\) veto = reentryReason/);
  assert.match(source, /symbolCooldownRemainingSec/);
});


test('Cloud directional position caps are sourced from shared Desk config', () => {
  const bounded = mergeRuntimeConfig({
    paused: false, enabled: true, botActive: true,
    engineControl: { risk: { maxOpenPositions: 5, maxOpenLong: 2, maxOpenShort: 1 } }
  });
  assert.equal(bounded.maxOpenPositions, 5);
  assert.equal(bounded.maxOpenLong, 2);
  assert.equal(bounded.maxOpenShort, 1);
  const unlimited = mergeRuntimeConfig({
    paused: false, enabled: true, botActive: true,
    engineControl: { risk: { maxOpenPositions: 0, maxOpenLong: 0, maxOpenShort: 0, allowUnlimitedPaperEntries: true } }
  });
  assert.equal(unlimited.maxOpenLong, 0);
  assert.equal(unlimited.maxOpenShort, 0);
});

test('Desk daily cap and independent cooldowns reach worker policy and receipt', () => {
  const control = require('../js/core/engine-control-config.js');
  const {paperLimit} = require('../cloud-worker/telegram-top3-notifier.js');
  const config = control.toLegacy(control.normalize({
    risk: {maxTradesPerDay:17,maxOpenPositions:4,cooldownMin:2},
    worker: {beReentryCooldownMin:7}
  }));
  const cfg = mergeRuntimeConfig(config);
  assert.equal(cfg.maxTradesShift,17);
  assert.equal(cfg.maxTradesPerDay,17);
  assert.equal(cfg.maxOpenPositions,4);
  assert.equal(cfg.cooldownSec,120);
  assert.equal(cfg.beReentrySec,420);
  const snap = buildConfigSyncReceipt('telegramCloud',config,Date.now(),'APPLIED',1,cfg).configSnapshot;
  assert.equal(snap.cooldownMin,2);
  assert.equal(snap.beReentryCooldownMin,7);
  assert.equal(snap.maxTradesPerDay,17);
  const local = {date:new Date().toISOString().slice(0,10),count:16,maxTrades:3};
  assert.equal(paperLimit({}, local, cfg),null);
  local.count++;
  assert.equal(paperLimit({}, local, cfg),'limite_diario_paper');
});

test('Zero disables the ordinary timer only, unlimited entries require opt-in', () => {
  const cfg = mergeRuntimeConfig({cooldownMin:0,maxTradesPerDay:0});
  assert.equal(cfg.maxTradesPerDay,3);
  assert.equal(cfg.cooldownSec,0);
  assert.ok(cfg.beReentrySec>0);
  assert.ok(evaluateSymbolCooldownGate({nowSec:101,cooldownAtSec:100,cooldownSec:cfg.cooldownSec}).allowed);
  assert.equal(mergeRuntimeConfig({maxTradesShift:11}).maxTradesPerDay,11);
  const unbounded = mergeRuntimeConfig({allowUnlimitedPaperEntries:true,cooldownMin:21});
  assert.equal(unbounded.maxTradesPerDay,0);
  assert.equal(unbounded.maxOpenPositions,0);
  assert.equal(unbounded.cooldownSec,1260);
  assert.equal(mergeRuntimeConfig({}).cooldownSec,2700);
});

test('Desk risk, Cloud and sync receipt preserve zero and custom ROE points',()=>{
  const desk=require('../js/core/engine-control-config');
  for(const roe of [0,8,12,35]){
    const control=desk.normalizePaperRisk({risk:{beTriggerRoePct:roe}});
    const cfg={...desk.toLegacy(control),engineControl:control,paused:false};
    const effective=mergeRuntimeConfig(cfg);
    assert.equal(effective.beTriggerRoePct,roe);
    assert.equal(buildConfigSyncReceipt('telegramCloud',cfg,Date.now(),'APPLIED',1,effective).configSnapshot.beTriggerRoePct,roe);
  }
});

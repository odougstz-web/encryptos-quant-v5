'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const System1 = require('../js/ui/super-ensemble-panel.js');
const {
  mergeSystem1ReferenceCandidates,
  buildSystem1CloudComparison,
  buildConfigSyncReceipt
} = require('../cloud-worker/telegram-top3-notifier.js');

test('Cloud can call the exact System 1 funnel on the collector standardized snapshot', () => {
  const coins = {
    BTCUSDT: { price: 70000, 'exp:5m': 0, 'exp:1h': 0 },
    ALPHAZUSDT: {
      price: 1,
      'price_change:1D': 5,
      'oi:5m': 10000000,
      'oi_trend:5m': 6,
      'oi_trend:4h': 20,
      'lsr:5m': 1.1,
      'lsr_trend:5m': -0.5,
      'trades_minute:1m': 1500,
      'trades_minute:5m': 1500,
      'trades_minute:30m': 600,
      'trades:1D': 100000,
      'trades_level:1m': 1,
      'trades_level:5m': 1,
      'exp:1m': 2,
      'exp:5m': 5,
      'exp:15m': 5,
      'exp:1h': 5,
      'exp:4h': 10,
      'exp_btc:1m': 2,
      'exp_btc:5m': 3,
      'exp_btc:15m': 3,
      'exp_btc:1h': 2,
      'exp_btc:4h': 10,
      'rsi:1m': 52,
      'rsi:5m': 52,
      'rsi:15m': 52,
      'range_level:1m': 2,
      'range_level:5m': 2,
      'range_level:15m': 3,
      'range_level:1h': 4,
      'range_level:4h': 4,
      '__panelRank': 4
    }
  };

  assert.equal(typeof System1.evaluateSuperFunnel, 'function');
  const result = System1.evaluateSuperFunnel(coins, {
    enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
    onlyBinanceAlpha: false,
    c3Symbols: ['ALPHAZUSDT']
  });

  assert.ok(result.allQualified.some((x) => x.symbol === 'ALPHAZUSDT'));
  assert.ok(result.top5Seed.some((x) => x.symbol === 'ALPHAZUSDT'));
  const seed = result.top5Seed.find((x) => x.symbol === 'ALPHAZUSDT');
  assert.equal(seed.bucket, 'E1_WAVE_START');
  assert.equal(seed.bucketState, 'TRIGGERED');

  const resetContext = System1.evaluateSuperFunnel(coins, {
    enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
    onlyBinanceAlpha: false,
    c3Symbols: ['ALPHAZUSDT'],
    btcRegime: { code: 'RESET_ENTERING', label: 'BTC reset', inAnyReset: true, bots: [{ id: 'G5', allowed: true }] },
    alphaRegistry: { loaded: true, perpOnlySyms: { ALPHAZUSDT: true }, alphaSubTypeSyms: {}, onboardMap: {}, officialBases: {} }
  });
  assert.equal(resetContext.top5Seed.find((x) => x.symbol === 'ALPHAZUSDT')?.subBotId, 'G5');
});

test('System 1 seeds enter the Cloud audit queue first without overriding an existing Cloud side', () => {
  const cloud = {
    symbols: ['CLOUDONLYUSDT', 'SHAREDUSDT'],
    preferredSideBySym: { CLOUDONLYUSDT: 'SHORT', SHAREDUSDT: 'SHORT' },
    forcedBucketBySym: { SHAREDUSDT: 'E3' },
    syntheticCoinsBySym: {}
  };
  const system1 = {
    top5Seed: [
      { symbol: 'ROOTUSDT', bucket: 'E1_WAVE_START', bucketState: 'TRIGGERED', ensembleScore: 91, classic4P: 84, panelRank: 3, subBotId: 'G6' },
      { symbol: 'SHAREDUSDT', bucket: 'E2_PULLBACK', bucketState: 'TRIGGERED', ensembleScore: 88, classic4P: 80, panelRank: 5, subBotId: 'G4' },
      { symbol: 'RELOADUSDT', bucket: 'E2_PULLBACK', bucketState: 'ARMING', ensembleScore: 82, classic4P: 77, panelRank: 8, subBotId: 'G2' }
    ],
    allQualified: [
      { symbol: 'ROOTUSDT', bucket: 'E1_WAVE_START', bucketState: 'TRIGGERED', ensembleScore: 91, classic4P: 84, panelRank: 3, subBotId: 'G6' },
      { symbol: 'SHAREDUSDT', bucket: 'E2_PULLBACK', bucketState: 'TRIGGERED', ensembleScore: 88, classic4P: 80, panelRank: 5, subBotId: 'G4' },
      { symbol: 'RELOADUSDT', bucket: 'E2_PULLBACK', bucketState: 'ARMING', ensembleScore: 82, classic4P: 77, panelRank: 8, subBotId: 'G2' },
      { symbol: 'POOLONLYUSDT', bucket: 'E3_NEW_OPPORTUNITY', bucketState: 'TRIGGERED', ensembleScore: 79, classic4P: 74, panelRank: 12, subBotId: 'G8' }
    ]
  };

  const merged = mergeSystem1ReferenceCandidates(cloud, system1, {
    sideMode: 'BOTH',
    engineMaxCandidates: 4,
    onlyBinanceAlpha: false
  }, {});

  assert.deepEqual(merged.symbols, ['ROOTUSDT', 'SHAREDUSDT', 'RELOADUSDT', 'CLOUDONLYUSDT']);
  assert.equal(merged.preferredSideBySym.ROOTUSDT, 'LONG');
  assert.equal(merged.forcedBucketBySym.ROOTUSDT, 'E1');
  assert.equal(merged.preferredSideBySym.RELOADUSDT, 'LONG');
  assert.equal(merged.forcedBucketBySym.RELOADUSDT, 'E2');
  assert.equal(merged.preferredSideBySym.SHAREDUSDT, 'SHORT');
  assert.equal(merged.forcedBucketBySym.SHAREDUSDT, 'E3');
  assert.equal(merged.system1ReferenceBySym.SHAREDUSDT.strategyKey, 'E2');
  assert.equal(merged.system1ReferenceBySym.SHAREDUSDT.bucketState, 'TRIGGERED');
  assert.equal(merged.system1ReferenceBySym.POOLONLYUSDT.strategyKey, 'E3');
  assert.equal(merged.system1ReferenceBySym.POOLONLYUSDT.top5, false);
  assert.equal(merged.system1SeedCount, 3);
  assert.equal(merged.system1QualifiedCount, 4);
});

test('comparison labels System 1 trigger versus Cloud veto without treating absence as an explicit System 1 veto', () => {
  const triggeredVetoed = buildSystem1CloudComparison({
    strategyKey: 'E1', bucket: 'E1_WAVE_START', bucketState: 'TRIGGERED',
    score: 91, subBotId: 'G6', panelRank: 3, top5: true
  }, true, 'VETOED', 'veto_esticada_ema29(4.2%>3.5%)');
  assert.equal(triggeredVetoed.system1.status, 'TRIGGERED');
  assert.equal(triggeredVetoed.cloud.status, 'VETOED');
  assert.equal(triggeredVetoed.divergence, 'SYSTEM1_TRIGGERED_CLOUD_VETO');
  assert.match(triggeredVetoed.cloud.reason, /veto_esticada_ema29/);

  const armingQualified = buildSystem1CloudComparison({
    strategyKey: 'E2', bucket: 'E2_PULLBACK', bucketState: 'ARMING', score: 82
  }, true, 'QUALIFIED', null);
  assert.equal(armingQualified.divergence, 'CLOUD_QUALIFIED_BEFORE_SYSTEM1_TRIGGER');

  const cloudOnly = buildSystem1CloudComparison(null, true, 'OPENED', null);
  assert.equal(cloudOnly.system1.status, 'NOT_IN_QUALIFIED_POOL');
  assert.equal(cloudOnly.system1.qualified, false);
  assert.equal(cloudOnly.divergence, 'CLOUD_ONLY_CANDIDATE');
  assert.match(cloudOnly.system1.note, /não significa veto explícito/);

  const unavailable = buildSystem1CloudComparison(null, false, 'VETOED', 'sem_engine');
  assert.equal(unavailable.system1.status, 'UNAVAILABLE');
  assert.equal(unavailable.divergence, 'NO_DIRECT_COMPARISON');

  const sideConflict = buildSystem1CloudComparison({
    side: 'LONG', strategyKey: 'E1', bucket: 'E1_WAVE_START', bucketState: 'TRIGGERED', score: 90
  }, true, 'QUALIFIED', null, 'SHORT');
  assert.equal(sideConflict.system1.side, 'LONG');
  assert.equal(sideConflict.cloud.side, 'SHORT');
  assert.equal(sideConflict.divergence, 'SYSTEM1_CLOUD_SIDE_CONFLICT');
});

test('comparison is stored on each Cloud candidate and displayed in Signals DB', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const cloud = fs.readFileSync(path.join(root, 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'signals-db.html'), 'utf8');

  assert.match(cloud, /comparison: system1Comparison/);
  assert.match(cloud, /system1Comparisons: comparisonRows\.slice\(0, 20\)/);
  assert.match(cloud, /SYSTEM1_TRIGGERED_CLOUD_VETO/);
  assert.match(cloud, /sample\.comparison = buildSystem1CloudComparison/);
  assert.match(cloud, /updateCycleComparison\('SKIPPED', skippedReason\)/);
  assert.match(cloud, /updateCycleComparison\('SKIPPED', capBlockReason\)/);
  assert.match(cloud, /updateCycleComparison\('OPENED', null\)/);
  assert.match(ui, /const recent = allRecent\.slice\(0, 20\)/);
  assert.match(ui, /Comparativo Sistema 1 × Telegram Cloud/);
  assert.match(ui, /S1 gatilho · Cloud vetou/);
  assert.match(ui, /Telegram Cloud:/);
  assert.match(ui, /Divergência:/);
});

test('Cloud keeps its own direction and Alpha restrictions when importing System 1 candidates', () => {
  const system1 = {
    top5Seed: [
      { symbol: 'NOTALPHAUSDT', bucket: 'E1_WAVE_START', bucketState: 'TRIGGERED' },
      { symbol: 'ROOTUSDT', bucket: 'E3_NEW_OPPORTUNITY', bucketState: 'TRIGGERED' }
    ]
  };
  const alphaMap = {
    NOTALPHAUSDT: { price: 1, 'oi:5m': 0, 'exp:1m': 1, 'exp:5m': 1 },
    ROOTUSDT: { price: 1, 'oi:5m': 1000000, 'exp:1m': null, 'exp:5m': null, extra: 1 }
  };

  const alphaOnly = mergeSystem1ReferenceCandidates({ symbols: [], preferredSideBySym: {}, forcedBucketBySym: {} }, system1, {
    sideMode: 'BOTH', onlyBinanceAlpha: true, engineMaxCandidates: 10
  }, alphaMap);

  assert.deepEqual(alphaOnly.symbols, ['ROOTUSDT']);

  const shortOnly = mergeSystem1ReferenceCandidates({ symbols: [], preferredSideBySym: {}, forcedBucketBySym: {} }, system1, {
    sideMode: 'SHORT_ONLY', onlyBinanceAlpha: false, engineMaxCandidates: 10
  }, alphaMap);
  assert.deepEqual(shortOnly.symbols, []);
});


test('Desk comparison receives Cloud side, score, strategy and timeframe without changing decisions', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const cloud = fs.readFileSync(path.join(root, 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
  const desk = fs.readFileSync(path.join(root, 'desk.html'), 'utf8');

  assert.match(cloud, /cloudSide: system1Comparison\.cloud\.side/);
  assert.match(cloud, /cloudScore: candidate\.score/);
  assert.match(cloud, /cloudMlProb: candidate\.mlProb/);
  assert.match(cloud, /cloudStrategyKey: candidate\.strategyKey/);
  assert.match(cloud, /timeframe: candidate\.tf \|\| cfg\.engineTf/);
  assert.match(cloud, /cloudSide: updatedComparison\.cloud\.side/);
  assert.match(desk, /row\.cloudScore/);
  assert.match(desk, /row\.cloudSide/);
  assert.match(desk, /row\.cloudStrategyKey/);
  assert.match(desk, /row\.reason\|\|cloud\.reason\|\|s1\.note/);
  assert.match(desk, /Amostra limitada às moedas que passaram pela auditoria profunda do Telegram Cloud/);
});


test('Cloud worker publishes per-engine receipts for the exact Desk config revision', () => {
  const source = {
    configRevision: 'desk-98765',
    configRevisionAt: 98765,
    updatedAt: 98000,
    engineControl: { version: 1, updatedAt: 98600 }
  };
  const cloud = buildConfigSyncReceipt('telegramCloud', source, 99000, 'APPLIED', 12);
  const effectiveWorkerConfig = Object.assign({}, source, {
    enabledBots: { G1: true, G2: false, G3: true },
    onlyBinanceAlpha: true
  });
  const system1 = buildConfigSyncReceipt('system1', source, 99000, 'APPLIED', 12, effectiveWorkerConfig);

  assert.equal(cloud.engine, 'telegramCloud');
  assert.equal(cloud.sourceRevision, 'desk-98765');
  assert.equal(cloud.sourceRevisionAt, 98765);
  assert.equal(cloud.engineControlUpdatedAt, 98600);
  assert.equal(cloud.cycle, 12);
  assert.equal(cloud.status, 'APPLIED');
  assert.equal(cloud.configSnapshot.maxLeverage, 10);
  assert.equal(cloud.configSnapshot.entryTf, '5m');
  assert.equal(cloud.configSnapshot.sideMode, 'BOTH');
  assert.equal(system1.engine, 'system1');
  assert.match(system1.consumer, /System1Reference\.evaluateSuperFunnel/);
  assert.deepEqual(system1.configSnapshot.enabledBots, ['G1', 'G3']);
  assert.equal(system1.configSnapshot.onlyBinanceAlpha, true);
  assert.equal(buildConfigSyncReceipt('collector', source, 99000, 'APPLIED', 12), null);

  const legacy = buildConfigSyncReceipt('system1', { updatedAt: 400 }, 500, 'APPLIED_LEGACY', 13);
  assert.equal(legacy.sourceRevision, '');
  assert.equal(legacy.status, 'APPLIED_LEGACY');
});

test('System 1 candidate reference is additive and does not alter collector or session tracker code', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const cloud = fs.readFileSync(path.join(root, 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
  const collector = fs.readFileSync(path.join(root, 'cloud-worker/collector.js'), 'utf8');
  const sessions = fs.readFileSync(path.join(root, 'cloud-worker/session-tracker.js'), 'utf8');

  assert.match(cloud, /require\('\.\.\/js\/ui\/super-ensemble-panel\.js'\)/);
  assert.match(cloud, /System1Reference\.evaluateSuperFunnel\(stdCoins/);
  assert.match(cloud, /btcRegime,/);
  assert.match(cloud, /alphaRegistry: \{/);
  assert.match(cloud, /perpOnlySyms: setToFlags\(ALPHA_REGISTRY\.perpOnlySyms\)/);
  assert.match(cloud, /mergeSystem1ReferenceCandidates\(cloudShortlistPack, system1Pack, cfg, stdCoins\)/);
  assert.match(cloud, /system1ReferenceStatus/);
  assert.match(cloud, /system1ReferenceBySym/);
  assert.match(collector, /processAllCoinsSessionsAndPublish\(cap\.raw, cap\.via, sessionsState, mlState\)/);
  assert.match(sessions, /PASS-THROUGH FIEL E SEM RE-RANQUEAMENTO/);
  assert.doesNotMatch(collector, /System1Reference|mergeSystem1ReferenceCandidates/);
  assert.doesNotMatch(sessions, /System1Reference|mergeSystem1ReferenceCandidates/);
});

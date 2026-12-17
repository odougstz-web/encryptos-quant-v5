'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const trainer = require('../cloud-worker/ml-trainer.js');
const uiSource = fs.readFileSync(
  path.join(__dirname, '../js/ui/backtest-telegram-paper.js'),
  'utf8'
);

const validApproval = () => ({
  id: 'INITUSDT_15m_1000',
  symbol: 'INITUSDT',
  tf: '15m',
  timeSec: 1000,
  entryPrice: 0.15,
  mfePct: 12.5,
  maePct: 0.8,
  netPct: 8.2,
  status: 'GOLD',
  vec16: Array(16).fill(0.25)
});

function buildUiHarness() {
  const values = new Map();
  const toasts = [];
  const context = {
    localStorage: {
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) { values.set(String(key), String(value)); },
      removeItem(key) { values.delete(String(key)); }
    },
    showToast(message, tone) { toasts.push({ message, tone }); },
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout,
    clearTimeout,
    console
  };
  vm.runInNewContext(uiSource, context, { filename: 'js/ui/backtest-telegram-paper.js', timeout: 5000 });
  return { api: context.EncryptosBacktestTelegramPaper, values, toasts };
}

test('ML trainer accepts only complete, real-price manual curation records', () => {
  assert.equal(trainer.isValidCuratedApproval(validApproval()), true);

  const invalid = [
    { entryPrice: 0 },
    { entryPrice: -1 },
    { entryPrice: NaN },
    { timeSec: 0 },
    { timeSec: undefined, savedAt: undefined },
    { timeSec: undefined, savedAt: Date.now() },
    { mfePct: undefined },
    { maePct: -0.1 },
    { netPct: undefined },
    { tf: '2m' },
    { status: 'PENDING' },
    { vec16: Array(15).fill(0) },
    { vec16: Array(16).fill('not-a-number') },
    { vec16: [null, ...Array(15).fill(0.1)] },
    { vec16: ['', ...Array(15).fill(0.1)] },
    { tf: undefined },
    { mfePct: null },
    { maePct: null },
    { netPct: null }
  ];

  for (const patch of invalid) {
    assert.equal(
      trainer.isValidCuratedApproval(Object.assign(validApproval(), patch)),
      false,
      'invalid curation patch should be rejected: ' + Object.keys(patch).join(',')
    );
  }
});

test('persisted legacy Cloud trade IDs are not trusted without raw entry-time provenance', () => {
  assert.equal(trainer.isCloudWorkerHistoryId('TG_SOLUSDT_1797525585'), true);
  assert.equal(trainer.isCloudWorkerHistoryId('tg_BTCUSDT_1797525585'), true);
  assert.equal(trainer.isCloudWorkerHistoryId('TOP3_SOLUSDT_1797525585'), false);
  assert.equal(trainer.isCloudWorkerHistoryId('SOLUSDT_15m_1797525585'), false);
  assert.equal(trainer.isCloudWorkerHistoryId(''), false);
});

test('legacy Cloud manual approval cannot bypass current raw-sample quality gates', () => {
  const id = 'TG_SOLUSDT_1000';
  const approval = { ...validApproval(), id, symbol: 'SOLUSDT' };
  const curation = trainer.parseCurationConfig({
    approvedById: { [id]: approval },
    deletedIds: {}
  });
  const weakRawCloudRow = {
    id,
    symbol: 'SOLUSDT',
    tf: '15m',
    candle_time: 1000,
    entry_price: 10,
    mfe_pct: 0.8,
    mae_pct: 0.1,
    net_pct: 0.1,
    y_win: 1,
    label: 'WIN',
    vec16: Array(16).fill(0.25)
  };

  assert.equal(trainer.isValidCuratedApproval(approval), true);
  assert.equal(
    trainer.isCleanContrastiveSample(weakRawCloudRow, curation),
    false,
    'an old TG_* approval must not override the clean MFE/net thresholds of a rebuilt raw Cloud row'
  );
});

test('legacy invalid manual approval cannot bypass the clean-sample gates', () => {
  const legacy = validApproval();
  legacy.entryPrice = 0;
  const curation = trainer.parseCurationConfig({
    approvedById: { [legacy.id]: legacy },
    deletedIds: {}
  });
  const compactRow = {
    id: legacy.id,
    symbol: legacy.symbol,
    tf: legacy.tf,
    candle_time: legacy.timeSec,
    entry_price: 0.15,
    mfe_pct: 0.2,
    mae_pct: 0.1,
    net_pct: -0.2,
    y_win: 0,
    label: 'UNCLASSIFIED',
    vec16: legacy.vec16
  };

  assert.equal(trainer.isCleanContrastiveSample(compactRow, curation), false);
});

test('sample rows with zero/missing price or timestamp never enter contrastive training', () => {
  const curation = trainer.parseCurationConfig({});
  const base = {
    id: 'XRPUSDT_15m_1000',
    symbol: 'XRPUSDT',
    tf: '15m',
    candle_time: 1000,
    entry_price: 0.52,
    mfe_pct: 3,
    mae_pct: 0.5,
    net_pct: 1.2,
    y_win: 1,
    label: 'WIN',
    vec16: Array(16).fill(0.1)
  };

  assert.equal(trainer.isCleanContrastiveSample(base, curation), true);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, entry_price: 0 }, curation), false);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, entry_price: null }, curation), false);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, candle_time: 0 }, curation), false);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, mfe_pct: null }, curation), false);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, mae_pct: null }, curation), false);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, net_pct: null }, curation), false);
  assert.equal(trainer.isCleanContrastiveSample({ ...base, vec16: [null, ...Array(15).fill(0.1)] }, curation), false);
});

test('ML never derives pre-entry features from post-entry outcomes for legacy Cloud history', () => {
  const legacyClosedTrade = {
    vec8: [0.8, -0.2, 0.4, 0.7, 0.1, 0.5],
    roePct: 42,
    mfePct: 18,
    mlOutcome: 'MEGA_WIN',
    label: 'MEGA_40_50'
  };

  assert.equal(
    trainer.resolveEntryVec16(legacyClosedTrade),
    null,
    'missing entry-time Vec16 must be excluded, not rebuilt from its future outcome'
  );

  const capturedAtEntry = Array.from({ length: 16 }, (_, index) => (index - 8) / 8);
  assert.deepEqual(
    trainer.resolveEntryVec16({ ...legacyClosedTrade, vec16: capturedAtEntry }),
    capturedAtEntry,
    'a valid Vec16 captured before entry remains eligible'
  );
  assert.equal(
    trainer.resolveEntryVec16({ ...legacyClosedTrade, vec16: Array(15).fill(0.1) }),
    null,
    'invalid Vec16 must not fall back to outcome-derived synthetic features'
  );
});

test('Neural Vault training requires independently traceable realized ledger outcomes', () => {
  const base = {
    id: 'INITUSDT_15m_1000',
    symbol: 'INITUSDT',
    tf: '15m',
    time: 1000,
    entryPrice: 0.15,
    mfePct: 12.5,
    maePct: 0.8,
    // netPct is the legacy forensic estimate and must never be treated as realized net.
    netPct: 9.0,
    realizedNetPct: 8.2,
    resultProvenance: 'REALIZED_TRADE_LEDGER',
    realizedTradeId: 'PAPER-TRADE-42',
    outcome: 'WIN',
    kind: 'STRATEGY_TRADE',
    vec16: Array(16).fill(0.25)
  };

  const row = trainer.buildNeuralVaultTrainingRow(base, 'vault-key', {});
  assert.ok(row);
  assert.equal(row.net_pct, 8.2);
  assert.equal(row.candle_time, 1000);
  assert.equal(row.tf, '15m');
  assert.equal(row.y_win, 1);

  const losingRow = trainer.buildNeuralVaultTrainingRow({
    ...base,
    realizedNetPct: -2.1,
    mfePct: 22,
    type: 'LOSS',
    label: 'TRAP_LOSS'
  }, 'vault-loss', {});
  assert.ok(losingRow);
  assert.equal(losingRow.net_pct, -2.1);
  assert.equal(losingRow.y_win, 0);
  assert.equal(losingRow.y_mega, 0);
  assert.equal(losingRow.label, 'TRAP_LOSS');

  // Shape currently emitted by neural-pattern-vault.js: type/label plus an MFE-derived netPct.
  const legacyForensicPattern = {
    id: 'BARDUSDT_15m_1000',
    symbol: 'BARDUSDT',
    tf: '15m',
    time: 1000,
    entry: 0.15,
    mfePct: 22,
    maePct: 2.1,
    netPct: 15.84,
    type: 'LOSS',
    label: 'TRAP_LOSS',
    vec16: Array(16).fill(0.25)
  };
  assert.equal(
    trainer.buildNeuralVaultTrainingRow(legacyForensicPattern, 'legacy-vault', {}),
    null,
    'forensic netPct derived from MFE and lacking ledger provenance must be quarantined'
  );

  for (const patch of [
    { realizedNetPct: undefined },
    { realizedNetPct: null },
    { realizedNetPct: 'not-measured' },
    { resultProvenance: undefined },
    { resultProvenance: 'FORENSIC_MFE_ESTIMATE' },
    { realizedTradeId: undefined },
    { time: undefined, savedAt: Date.now() },
    { tf: undefined },
    { tf: '2m' },
    { entryPrice: 0 },
    { mfePct: undefined },
    { maePct: undefined }
  ]) {
    assert.equal(
      trainer.buildNeuralVaultTrainingRow({ ...base, ...patch }, 'vault-key', {}),
      null,
      'vault row with synthetic/missing provenance or metadata must be rejected: ' + Object.keys(patch).join(',')
    );
  }
});

test('persisted Neural Vault copies are quarantined when their raw record fails provenance gates', () => {
  const id = 'BARDUSDT_15m_1000';
  const rejectedLegacyRecord = {
    id,
    symbol: 'BARDUSDT',
    tf: '15m',
    time: 1000,
    entry: 0.15,
    mfePct: 22,
    maePct: 2.1,
    netPct: 15.84,
    type: 'LOSS',
    label: 'TRAP_LOSS',
    vec16: Array(16).fill(0.25)
  };
  const rejected = trainer.collectRejectedNeuralVaultIds({ [id]: rejectedLegacyRecord }, {});
  assert.equal(rejected.has(id), true);
  const persistedSyntheticCopy = {
    id,
    symbol: 'BARDUSDT',
    tf: '15m',
    candle_time: 1000,
    entry_price: 0.15,
    mfe_pct: 22,
    mae_pct: 2.1,
    net_pct: 15.84,
    y_win: 1,
    label: 'MEGA_40_50',
    vec16: Array(16).fill(0.25)
  };
  assert.equal(
    trainer.isRejectedPersistedNeuralVaultCopy(persistedSyntheticCopy, rejected),
    true,
    'a compact/Supabase copy of a rejected raw vault ID must be skipped'
  );

  const validatedLedgerRecord = {
    ...rejectedLegacyRecord,
    entryPrice: 0.15,
    realizedNetPct: -2.1,
    resultProvenance: 'REALIZED_TRADE_LEDGER',
    realizedTradeId: 'PAPER-TRADE-43'
  };
  const accepted = trainer.collectRejectedNeuralVaultIds({ [id]: validatedLedgerRecord }, {});
  assert.equal(accepted.has(id), false);
  assert.equal(
    trainer.isRejectedPersistedNeuralVaultCopy(persistedSyntheticCopy, accepted),
    false,
    'the quarantine predicate must not skip a matching row when raw provenance validates'
  );

  const source = fs.readFileSync(
    path.join(__dirname, '../cloud-worker/ml-trainer.js'),
    'utf8'
  );
  assert.ok(
    source.includes('isRejectedPersistedNeuralVaultCopy(row, rejectedNeuralVaultIds)'),
    'persisted compact/Supabase rows matching rejected raw vault IDs must be skipped'
  );
});

test('persisted copies of invalid manual approvals are quarantined after entry-time validation tightens', () => {
  const id = 'LEGACY_LOCAL_FORENSIC_INITUSDT_1000';
  const invalidSavedAtOnlyApproval = {
    id,
    symbol: 'INITUSDT',
    tf: '15m',
    timeSec: undefined,
    savedAt: Date.now(),
    entryPrice: 0.15,
    mfePct: 12.5,
    maePct: 0.8,
    netPct: 8.2,
    status: 'GOLD',
    vec16: Array(16).fill(0.25)
  };
  const rejected = trainer.collectRejectedCuratedApprovalIds({ [id]: invalidSavedAtOnlyApproval });
  assert.equal(rejected.has(id), true);

  const persistedCopy = {
    id,
    symbol: 'INITUSDT',
    tf: '15m',
    candle_time: Math.floor(invalidSavedAtOnlyApproval.savedAt / 1000),
    entry_price: 0.15,
    mfe_pct: 12.5,
    mae_pct: 0.8,
    net_pct: 8.2,
    y_win: 1,
    label: 'WIN',
    vec16: Array(16).fill(0.25)
  };
  assert.equal(
    trainer.isRejectedPersistedCuratedCopy(persistedCopy, rejected),
    true,
    'old compact/Supabase copy must not survive rejection of its source approval'
  );

  assert.equal(
    trainer.collectRejectedCuratedApprovalIds({ [id]: validApproval() }).has(id),
    false,
    'fully validated approval remains eligible'
  );

  const source = fs.readFileSync(
    path.join(__dirname, '../cloud-worker/ml-trainer.js'),
    'utf8'
  );
  assert.ok(source.includes('isRejectedPersistedCuratedCopy(row, rejectedCuratedApprovalIds)'));
});

test('Cloud history training requires real entry metadata and complete measured outcomes', () => {
  const base = {
    id: 'TG-SUIUSDT-1000',
    symbol: 'SUIUSDT',
    entry: 2.1,
    openedSec: 1000,
    tf: '5m',
    roePct: 42,
    mfePct: 5.8,
    maePct: 0.7,
    netPct: 4.2,
    vec16: Array.from({ length: 16 }, (_, index) => index / 16)
  };

  const resolved = trainer.resolveCloudHistoryTrainingInputs(base);
  assert.ok(resolved);
  assert.equal(resolved.entryPrice, 2.1);
  assert.equal(resolved.openedSec, 1000);
  assert.equal(resolved.timeframe, '5m');
  assert.equal(resolved.mfePct, 5.8);
  assert.equal(resolved.maePct, 0.7);
  assert.equal(resolved.netPct, 4.2);

  for (const patch of [
    { entry: 0 },
    { entry: undefined },
    { openedSec: 0 },
    { openedSec: undefined },
    { tf: undefined, profileTimeframe: undefined },
    { tf: '2m' },
    { mfePct: undefined },
    { maePct: undefined },
    { netPct: undefined },
    { netPct: null },
    { mfePct: null },
    { maePct: null },
    { roePct: undefined },
    { vec16: undefined }
  ]) {
    assert.equal(
      trainer.resolveCloudHistoryTrainingInputs({ ...base, ...patch }),
      null,
      'incomplete Cloud history must be rejected: ' + Object.keys(patch).join(',')
    );
  }
});

test('historical ML mining is independent of the present-day Firebase snapshot', () => {
  const candles = Array.from({ length: 300 }, (_, index) => {
    let open;
    let close;
    let high;
    let low;
    if (index < 238) {
      open = index % 2 ? 100.01 : 99.99;
      close = index % 2 ? 99.99 : 100.01;
      high = 101;
      low = 99;
    } else if (index < 250) {
      open = 100;
      close = index % 2 ? 100.01 : 99.99;
      high = 100.1;
      low = 99.9;
    } else if (index === 250) {
      open = 100;
      close = 100.2;
      high = 100.5;
      low = 99.95;
    } else {
      open = 100.2 + ((index - 251) / 48) * 3.8;
      close = 100.2 + ((index - 250) / 48) * 3.8;
      high = close * 1.002;
      low = open * 0.998;
    }
    const breakout = index === 250;
    return {
      time: index * 300000,
      open,
      high,
      low,
      close,
      vol: breakout ? 400 : 100,
      trades: breakout ? 50 : 10,
      buyVol: breakout ? 360 : 50
    };
  });
  const btcCandles = candles.map((bar) => ({
    time: bar.time,
    open: 60000,
    high: 60100,
    low: 59900,
    close: 60000,
    vol: 1000,
    trades: 100,
    buyVol: 500
  }));
  const curation = { minCleanMfePct: 2.5, deletedIds: {} };
  const currentBullishSnapshot = {
    'oi_trend:5m': 2.4,
    'lsr_trend:5m': -0.8,
    'lsr:5m': 1.05
  };
  const currentBearishSnapshot = {
    'oi_trend:5m': -2.4,
    'lsr_trend:5m': 0.9,
    'lsr:5m': 2.25
  };

  const fromBullishSnapshot = trainer.mineCausalSamplesForTf(
    'TESTUSDT', '5m', candles, btcCandles, currentBullishSnapshot, curation
  );
  const fromBearishSnapshot = trainer.mineCausalSamplesForTf(
    'TESTUSDT', '5m', candles, btcCandles, currentBearishSnapshot, curation
  );

  assert.ok(fromBullishSnapshot.length > 0, 'fixture must produce at least one labeled training sample');
  assert.deepEqual(
    fromBearishSnapshot,
    fromBullishSnapshot,
    'the current Firebase snapshot must not alter features or labels for historical candles'
  );
});

test('Cloud closed history persists the actual entry timeframe for ML provenance', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../cloud-worker/telegram-top3-notifier.js'),
    'utf8'
  );
  assert.ok(source.includes('tf: w.tf || w.profileTimeframe || null'));
});

test('Paper UI refuses to curate a zero-price forensic observation as GOLD', async () => {
  const { api, values, toasts } = buildUiHarness();
  assert.ok(api, 'Paper forensics API should boot without a DOM');
  assert.equal(api.isValidCuratedSamplePayload({
    id: 'INITUSDT_15m_1000',
    symbol: 'INITUSDT',
    tf: '15m',
    timeSec: 1000,
    price: 0.15,
    mfePct: 12.5,
    maePct: 0.8,
    netPct: 8.2,
    vec16: Array(16).fill(0.25)
  }), true);

  await api.curateForensicSample({
    id: 'LOCAL_FORENSIC_INITUSDT_1000',
    symbol: 'INITUSDT',
    tf: '15m',
    timeSec: 1000,
    price: 0,
    mfePct: 20,
    maePct: 0.5,
    netPct: 14,
    vec16: Array(16).fill(0.25)
  }, 'GOLD');

  assert.equal(values.has('eq5_ml_curation_vault_v2'), false);
  assert.ok(toasts.some((item) => /preço real de entrada/i.test(item.message)));
});

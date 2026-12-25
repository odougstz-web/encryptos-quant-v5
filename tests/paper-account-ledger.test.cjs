'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ledgerApi = require('../js/core/paper-account-ledger.js');

function firebaseMock(initial = null) {
  let state = initial;
  let revision = 0;
  let missingEtag = false;
  const calls = { get: 0, put: 0, conflicts: 0 };
  const fetchImpl = async (_url, options = {}) => {
    if (options.method === 'GET') {
      calls.get++;
      return {
        ok: true,
        status: 200,
        headers: { get: name => name.toLowerCase() === 'etag' && !missingEtag ? '"v' + revision + '"' : null },
        json: async () => state == null ? null : JSON.parse(JSON.stringify(state))
      };
    }
    assert.equal(options.method, 'PUT');
    calls.put++;
    const expected = options.headers && options.headers['If-Match'];
    if (expected !== '"v' + revision + '"') {
      calls.conflicts++;
      return { ok: false, status: 412, headers: { get: () => null }, json: async () => null };
    }
    state = JSON.parse(options.body);
    revision++;
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => state };
  };
  return {
    fetchImpl, calls,
    get state() { return state; },
    setMissingEtag(value) { missingEtag = value; }
  };
}

function create(mock, clock) {
  return ledgerApi.createFirebaseLedger({
    dbUrl: 'https://example-default-rtdb.firebaseio.com',
    fetchImpl: mock.fetchImpl,
    now: clock || (() => 1000000),
    reservationTtlMs: 30000,
    maxAttempts: 12
  });
}

const position = (reservation, source = 'PAPER_RADAR') => ({
  id: reservation.positionId, symbol: 'BTCUSDT', side: 'LONG',
  source, entry: 100, stop: 98, qtyInitial: 2, qtyOpen: 2,
  marginUsd: 50, notionalInitial: 200, leverage: 4, remWeight: 1
});

test('ledger retries a failed read once and keeps the ETag requirement', async () => {
  const mock = firebaseMock();
  let attempts = 0;
  const ledger = create({
    fetchImpl: async (url, options) => {
      assert.equal(options.method, 'GET');
      assert.equal(options.headers['X-Firebase-ETag'], 'true');
      if (++attempts === 1) throw new TypeError('Load failed');
      return mock.fetchImpl(url, options);
    }
  });
  await ledger.read();
  assert.equal(attempts, 2);
  assert.equal(mock.calls.put, 0);

  mock.setMissingEtag(true);
  await assert.rejects(ledger.read(), /não retornou ETag/);
  assert.equal(attempts, 3);
});

test('ledger reports persistent network failure without exposing the request URL', async () => {
  let attempts = 0;
  const ledger = create({
    fetchImpl: async () => {
      attempts++;
      throw new TypeError('Load failed');
    }
  });
  await assert.rejects(ledger.read(), /Falha de conexão ao ler o Ledger Paper no Firebase/);
  assert.equal(attempts, 2);
});

test('Firebase ledger reserves the same symbol atomically under concurrent writers', async () => {
  const mock = firebaseMock();
  const a = create(mock);
  const b = create(mock);
  const results = await Promise.all([
    a.reserveOpen({ idempotencyKey: 'radar:sig-1', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_RADAR', marginUsd: 50, policy: { maxOpenPositions: 6, equityUsd: 1000 } }),
    b.reserveOpen({ idempotencyKey: 'cloud:sig-2', symbol: 'BTCUSDT', side: 'SHORT', source: 'PAPER_CLOUD', marginUsd: 50, policy: { maxOpenPositions: 6, equityUsd: 1000 } })
  ]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.filter(result => !result.ok).length, 1);
  assert.ok(mock.calls.conflicts >= 1, 'a writer must retry after the stale ETag');
  const state = await a.read();
  assert.equal(Object.values(state.reservations).filter(row => row.status === 'RESERVED').length, 1);
});

test('idempotency returns the same reservation and position identity after retries', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const request = { idempotencyKey: 'CLOUD:TG_SIG_10_BTCUSDT_LONG', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_CLOUD', marginUsd: 30 };
  const first = await ledger.reserveOpen(request);
  const replay = await ledger.reserveOpen(request);
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.idempotent, true);
  assert.equal(replay.reservation.reservationId, first.reservation.reservationId);
  assert.equal(mock.calls.put, 1);
});

test('reservation is committed once and close is idempotent across restarts', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const reserved = await ledger.reserveOpen({
    idempotencyKey: 'terminal:order-1', symbol: 'ETHUSDT', side: 'SHORT',
    source: 'PAPER_TERMINAL', marginUsd: 50, notionalUsd: 200, policy: { maxOpenShort: 2, equityUsd: 1000 }
  });
  const opened = await ledger.commitOpen(reserved.reservation.reservationId, Object.assign(position(reserved.reservation, 'PAPER_TERMINAL'), {
    symbol: 'ETHUSDT', side: 'SHORT'
  }));
  const replayOpen = await ledger.commitOpen(reserved.reservation.reservationId, Object.assign(position(reserved.reservation, 'PAPER_TERMINAL'), {
    symbol: 'ETHUSDT', side: 'SHORT'
  }));
  assert.equal(opened.ok, true);
  assert.equal(replayOpen.ok, true);
  assert.equal(replayOpen.idempotent, true);
  const finalSnapshot = Object.assign(position(reserved.reservation, 'PAPER_TERMINAL'), { symbol: 'ETHUSDT', side: 'SHORT', remWeight: 0.5 });
  const closed = await ledger.closePosition(reserved.reservation.positionId, { exit: 95, netUsd: 8.5, snapshot: finalSnapshot });
  const replayClose = await ledger.closePosition(reserved.reservation.positionId, { exit: 95, netUsd: 8.5, snapshot: finalSnapshot });
  assert.equal(closed.ok, true);
  assert.equal(replayClose.idempotent, true);
  const state = await ledger.read();
  assert.equal(state.positions[reserved.reservation.positionId].status, 'CLOSED');
  assert.equal(state.positions[reserved.reservation.positionId].closeRecord.snapshot.remWeight, 0.5);
  assert.equal(state.reservations[reserved.reservation.reservationId].status, 'CLOSED');
});

test('limits include active reservations, directional capacity and available margin', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const first = await ledger.reserveOpen({
    idempotencyKey: 'one', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_RADAR',
    marginUsd: 70, policy: { maxOpenPositions: 1, equityUsd: 100 }
  });
  assert.equal(first.ok, true);
  const totalBlocked = await ledger.reserveOpen({
    idempotencyKey: 'two', symbol: 'ETHUSDT', side: 'LONG', source: 'PAPER_CLOUD',
    marginUsd: 10, policy: { maxOpenPositions: 1, equityUsd: 100 }
  });
  assert.equal(totalBlocked.ok, false);
  assert.match(totalBlocked.reason, /Limite global/);
  const marginBlocked = await ledger.reserveOpen({
    idempotencyKey: 'three', symbol: 'SOLUSDT', side: 'SHORT', source: 'PAPER_CLOUD',
    marginUsd: 40, policy: { maxOpenPositions: 0, equityUsd: 100 }
  });
  assert.equal(marginBlocked.ok, false);
  assert.match(marginBlocked.reason, /Margem Paper/);
});

test('expired reservation cannot be committed and a new signal can reserve the symbol', async () => {
  const mock = firebaseMock();
  let now = 1000000;
  const ledger = create(mock, () => now);
  const first = await ledger.reserveOpen({ idempotencyKey: 'expired-order', symbol: 'ADAUSDT', side: 'LONG', source: 'PAPER_RADAR' });
  now += 31000;
  const lateCommit = await ledger.commitOpen(first.reservation.reservationId, Object.assign(position(first.reservation), { symbol: 'ADAUSDT' }));
  assert.equal(lateCommit.ok, false);
  assert.match(lateCommit.reason, /expirou/);
  const next = await ledger.reserveOpen({ idempotencyKey: 'fresh-order', symbol: 'ADAUSDT', side: 'SHORT', source: 'PAPER_CLOUD' });
  assert.equal(next.ok, true);
});

test('legacy migration never resurrects a closed position and reconcile reports without closing anything', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const legacy = { id: 'PB-OLD-1', symbol: 'XRPUSDT', side: 'LONG', source: 'PAPER_TERMINAL', entry: 1, marginUsd: 20 };
  const imported = await ledger.importLegacyOpenPositions([legacy], 'TEST_MIGRATION');
  assert.equal(imported.imported, 1);
  await ledger.closePosition('PB-OLD-1', { exit: 1.1, netUsd: 1 });
  const again = await ledger.importLegacyOpenPositions([legacy], 'TEST_REPLAY');
  assert.equal(again.imported, 0);
  const report = await ledger.reconcile({
    terminal: [legacy],
    cloud: []
  });
  assert.equal(report.mode, 'OBSERVE_ONLY');
  assert.equal(report.discrepancies.some(row => row.type === 'CANONICAL_ONLY'), false);
  const state = await ledger.read();
  assert.equal(state.positions['PB-OLD-1'].status, 'CLOSED');
});

test('Firebase ledger fails closed when conditional transaction metadata is absent', async () => {
  const mock = firebaseMock();
  mock.setMissingEtag(true);
  const ledger = create(mock);
  await assert.rejects(
    ledger.reserveOpen({ idempotencyKey: 'missing-etag', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_RADAR' }),
    /ETag/
  );
});



test('reconciliation telemetry avoids a write when only the check timestamp changes', async () => {
  const mock = firebaseMock();
  let now = 1000000;
  const ledger = create(mock, () => now);
  const first = {
    mode: 'OBSERVE_ONLY', checkedAt: now, canonicalOpenCount: 1,
    observedOpenCount: 1, consistentCount: 1, discrepancyCount: 0, discrepancies: []
  };
  const saved = await ledger.saveReconciliation(first);
  const writesAfterFirst = mock.calls.put;
  now += 30000;
  const repeated = await ledger.saveReconciliation(Object.assign({}, first, { checkedAt: now }));
  assert.equal(saved.unchanged, false);
  assert.equal(repeated.unchanged, true);
  assert.equal(mock.calls.put, writesAfterFirst);
});

test('Cloud sizingSnapshot consumes canonical margin and cannot exceed its reservation', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const reserved = await ledger.reserveOpen({
    idempotencyKey: 'cloud-size-guard',
    symbol: 'BTCUSDT',
    side: 'LONG',
    source: 'PAPER_CLOUD',
    marginUsd: 40,
    notionalUsd: 400,
    policy: { maxOpenPositions: 0, equityUsd: 100 }
  });
  const oversized = await ledger.commitOpen(reserved.reservation.reservationId, {
    id: reserved.reservation.positionId,
    symbol: 'BTCUSDT',
    side: 'LONG',
    source: 'PAPER_CLOUD',
    entry: 100,
    stop: 98,
    leverage: 10,
    remWeight: 0.5,
    sizingSnapshot: { plannedQty: 6, plannedMarginUsd: 60, plannedNotionalUsd: 600 }
  });
  assert.equal(oversized.ok, false);
  assert.match(oversized.reason, /excede/);

  const committed = await ledger.commitOpen(reserved.reservation.reservationId, {
    id: reserved.reservation.positionId,
    symbol: 'BTCUSDT',
    side: 'LONG',
    source: 'PAPER_CLOUD',
    entry: 100,
    stop: 98,
    leverage: 10,
    remWeight: 0.5,
    sizingSnapshot: { plannedQty: 4, plannedMarginUsd: 40, plannedNotionalUsd: 400 }
  });
  assert.equal(committed.ok, true);
  const state = await ledger.read();
  const position = state.positions[reserved.reservation.positionId];
  assert.equal(position.marginUsd, 40);
  assert.equal(position.notionalUsd, 400);
  assert.equal(position.qty, 4);
  assert.equal(position.remainingQty, 2);
  assert.equal(position.remainingFraction, 0.5);

  const blocked = await ledger.reserveOpen({
    idempotencyKey: 'cloud-margin-after-commit',
    symbol: 'ETHUSDT',
    side: 'SHORT',
    source: 'PAPER_CLOUD',
    marginUsd: 90,
    notionalUsd: 900,
    policy: { maxOpenPositions: 0, equityUsd: 100 }
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /Margem Paper/);
});

test('legacy Terminal quantity fields derive remaining exposure without remWeight', () => {
  const summary = ledgerApi.summarizePosition({
    id: 'TERM-LEGACY-FRACTION',
    symbol: 'ETHUSDT',
    side: 'LONG',
    source: 'PAPER_TERMINAL',
    initialQty: 8,
    remQty: 3,
    marginUsd: 80
  });
  assert.equal(summary.qty, 8);
  assert.equal(summary.remainingQty, 3);
  assert.equal(summary.remainingFraction, 0.375);
});

test('volatile market price changes do not rewrite the canonical ledger every poll', async () => {
  const mock = firebaseMock();
  let now = 1000000;
  const ledger = create(mock, () => now);
  const base = {
    id: 'RADAR-MARK-1', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_RADAR',
    entry: 100, stop: 98, qtyInitial: 2, qtyOpen: 2,
    marginUsd: 50, notionalInitial: 200, leverage: 4,
    lastPrice: 100, updatedAt: now
  };
  await ledger.importLegacyOpenPositions([base], 'MARK_INITIAL');
  const initialWrites = mock.calls.put;

  now += 1000;
  const markOnly = Object.assign({}, base, { lastPrice: 101, updatedAt: now });
  const unchanged = await ledger.importLegacyOpenPositions([markOnly], 'MARK_ONLY');
  assert.equal(unchanged.updated, 0);
  assert.equal(mock.calls.put, initialWrites);

  now += 60000;
  const heartbeat = await ledger.importLegacyOpenPositions([markOnly], 'HEARTBEAT');
  assert.equal(heartbeat.updated, 1);
  assert.equal(mock.calls.put, initialWrites + 1);
  const state = await ledger.read();
  assert.equal(state.positions['RADAR-MARK-1'].snapshot.lastPrice, 101);
});

test('legacy reconciliation updates remaining quantity, fraction and margin after partials', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const initial = {
    id: 'TERM-PARTIAL-1', symbol: 'SOLUSDT', side: 'LONG', source: 'PAPER_TERMINAL',
    entry: 100, stop: 95, initialQty: 4, remQty: 4, marginUsd: 100, notionalInitial: 400,
    leverage: 4, remWeight: 1, partials: []
  };
  await ledger.importLegacyOpenPositions([initial], 'PARTIAL_BEFORE');
  const afterPartial = Object.assign({}, initial, {
    remQty: 2, marginUsd: 50, remWeight: 0.5,
    partials: [{ step: 'LIQ1', qty: 2, price: 105 }]
  });
  const updated = await ledger.importLegacyOpenPositions([afterPartial], 'PARTIAL_AFTER');
  assert.equal(updated.updated, 1);
  const state = await ledger.read();
  const row = state.positions['TERM-PARTIAL-1'];
  assert.equal(row.qty, 4);
  assert.equal(row.remainingQty, 2);
  assert.equal(row.remainingFraction, 0.5);
  assert.equal(row.marginUsd, 50);
  assert.equal(row.snapshot.partials.length, 1);
});

test('reconciliation reports browser-only and cloud-only positions without fabricating closures', () => {
  const state = ledgerApi.normalizeState({
    positions: {
      CANON: { id: 'CANON', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_CLOUD', status: 'OPEN' }
    }
  });
  const report = ledgerApi.reconcileBooks(state, {
    browser: [{ id: 'LOCAL', symbol: 'ETHUSDT', side: 'SHORT', source: 'PAPER_TERMINAL' }],
    cloud: []
  }, 2000);
  assert.equal(report.mode, 'OBSERVE_ONLY');
  assert.deepEqual(report.discrepancies.map(row => row.type).sort(), ['BOOK_ONLY', 'CANONICAL_ONLY']);
  assert.equal(state.positions.CANON.status, 'OPEN');
});


test('shadow comparison records three decision paths as observe-only and highlights divergence', () => {
  const report = ledgerApi.buildShadowComparison({
    comparisonId: 'SHADOW-1',
    symbol: 'BTCUSDT',
    side: 'LONG',
    timestamp: 1234,
    superPanelReference: { verdict: 'APPROVED', strategyKey: 'E1', side: 'LONG', score: 82 },
    currentCloudAudit: { verdict: 'VETOED', strategyKey: 'E2', side: 'LONG', reason: 'macro veto' },
    canonicalExecutionGate: { verdict: 'APPROVED', strategyKey: 'E1', side: 'LONG', score: 80 }
  });
  assert.equal(report.mode, 'SHADOW_ONLY');
  assert.equal(report.agreed, false);
  assert.deepEqual(report.divergences, ['verdict', 'strategyKey']);
  assert.equal(report.decisions.length, 3);
  assert.deepEqual(report.decisions.map(row => row.engine), ['SUPER_PANEL_REFERENCE', 'CURRENT_CLOUD_AUDIT', 'CANONICAL_EXECUTION_GATE']);
});

test('all Cloud automatic and Desk exits use the canonical close helper', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
  const closeHelper = source.match(/async function closeCanonicalCloudPosition\([\s\S]*?\n\}/);
  assert.ok(closeHelper, 'canonical Cloud close helper must exist');
  assert.match(closeHelper[0], /await ledger\.closePosition\(/);
  assert.match(closeHelper[0], /recordClosedAndLearn\(/);
  assert.match(source, /async function processManualCommandIfAny[\s\S]*closeCanonicalCloudPosition\(/);
  assert.equal([...source.matchAll(/recordClosedAndLearn\(/g)].length, 3,
    'Cloud trade history/ML may be recorded only by the canonical close helper or its guarded restart recovery');
  assert.equal([...source.matchAll(/delete tgState\.watching\[/g)].length, 2,
    'Cloud watcher removal is allowed only after canonical close or when the ledger already says CLOSED');
});


test('canonical ledger caches the last successful ETag snapshot for synchronous account projections', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  assert.equal(ledger.getCachedState(), null);
  const first = await ledger.read();
  assert.equal(ledger.getCachedState().revision, first.revision);
  const reserved = await ledger.reserveOpen({
    idempotencyKey: 'cache-check', symbol: 'BTCUSDT', side: 'LONG',
    source: 'PAPER_RADAR', marginUsd: 10
  });
  assert.equal(reserved.ok, true);
  assert.equal(ledger.getCachedState().revision, mock.calls.put);
  assert.ok(ledger.getCachedState().reservations[reserved.reservation.reservationId]);
});

test('legacy book bootstrap runs once, imports open and closed rows, and never resurrects a closed trade', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  const open = {
    id: 'LEGACY-OPEN-1', symbol: 'ETHUSDT', side: 'SHORT',
    source: 'PAPER_TERMINAL', entry: 2000, marginUsd: 40, notionalInitial: 200, leverage: 5
  };
  const closed = {
    id: 'LEGACY-CLOSED-1', symbol: 'BTCUSDT', side: 'LONG',
    source: 'PAPER_RADAR', entry: 100, exit: 105, netUsd: 4.5, closedAt: 900000
  };
  const first = await ledger.bootstrapLegacyBook('browser_v1', [open], [closed], 'BROWSER_BOOTSTRAP');
  assert.equal(first.skipped, false);
  assert.equal(first.importedOpen, 1);
  assert.equal(first.importedClosed, 1);
  const second = await ledger.bootstrapLegacyBook('browser_v1', [], [], 'REPLAY');
  assert.equal(second.skipped, true);
  const state = await ledger.read();
  assert.equal(state.positions['LEGACY-OPEN-1'].status, 'OPEN');
  assert.equal(state.positions['LEGACY-CLOSED-1'].status, 'CLOSED');
  assert.equal(state.positions['LEGACY-CLOSED-1'].closeRecord.netUsd, 4.5);
  assert.equal(state.migrations.browser_v1.completedAt > 0, true);
});


test('daily trade caps and drawdown breaker are shared and atomic across executors', async () => {
  const mock = firebaseMock();
  let now = Date.UTC(2026, 11, 17, 12, 0, 0);
  const ledger = create(mock, () => now);
  const policy = {
    maxOpenPositions: 0, maxOpenLong: 0, maxOpenShort: 0,
    maxTradesPerDay: 0, maxDailyDdPct: 1.5, maxConsecutiveLosses: 2,
    pauseMinutes: 60, equityUsd: 1000
  };
  const first = await ledger.reserveOpen({
    idempotencyKey: 'daily-radar-1', symbol: 'BTCUSDT', side: 'LONG',
    source: 'PAPER_RADAR', marginUsd: 50, notionalUsd: 200, policy
  });
  assert.equal(first.ok, true);
  await ledger.commitOpen(first.reservation.reservationId, Object.assign(position(first.reservation), {
    marginUsd: 50, notionalInitial: 200
  }));
  await ledger.closePosition(first.reservation.positionId, { netUsd: -15, reason: 'STOP' });

  const second = await ledger.reserveOpen({
    idempotencyKey: 'daily-cloud-2', symbol: 'ETHUSDT', side: 'SHORT',
    source: 'PAPER_CLOUD', marginUsd: 50, notionalUsd: 200, policy
  });
  assert.equal(second.ok, false);
  assert.match(second.reason, /Disjuntor diário global/);
  const state = await ledger.read();
  assert.equal(state.daily.date, '2026-12-17');
  assert.equal(state.daily.tradesOpened, 1);
  assert.equal(state.daily.netUsd, -15);
});

test('consecutive-loss pause is shared after canonical closes', async () => {
  const mock = firebaseMock();
  let now = Date.UTC(2026, 11, 17, 12, 0, 0);
  const ledger = create(mock, () => now);
  const policy = {
    maxOpenPositions: 0, maxOpenLong: 0, maxOpenShort: 0,
    maxTradesPerDay: 0, maxDailyDdPct: 0, maxConsecutiveLosses: 2,
    pauseMinutes: 60, equityUsd: 1000
  };
  for (const [symbol, key] of [['BTCUSDT', 'loss-1'], ['ETHUSDT', 'loss-2']]) {
    const reservation = await ledger.reserveOpen({
      idempotencyKey: key, symbol, side: 'LONG', source: 'PAPER_RADAR',
      marginUsd: 50, notionalUsd: 200, policy
    });
    assert.equal(reservation.ok, true);
    await ledger.commitOpen(reservation.reservation.reservationId, Object.assign(position(reservation.reservation), {
      symbol, marginUsd: 50, notionalInitial: 200
    }));
    await ledger.closePosition(reservation.reservation.positionId, { netUsd: -2, reason: 'LOSS' });
    now += 1000;
  }
  const blocked = await ledger.reserveOpen({
    idempotencyKey: 'after-loss-streak', symbol: 'SOLUSDT', side: 'LONG',
    source: 'PAPER_TERMINAL', marginUsd: 20, policy
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /Pausa disciplinar global/);
  assert.ok((await ledger.read()).daily.pauseUntilTs > now);
});


test('canonical account seeds once, credits partial PnL once, and close applies only the remaining PnL', async () => {
  const mock = firebaseMock();
  let now = Date.UTC(2026, 11, 17, 12, 0, 0);
  const ledger = create(mock, () => now);
  const seeded = await ledger.initializeAccount({
    equityUsd: 1000,
    source: 'LEGACY_ACCOUNT_MIGRATION',
    daily: { tradesOpened: 0, netUsd: 0, consecutiveLosses: 0, pauseUntilTs: 0 }
  });
  assert.equal(seeded.initialized, true);
  assert.equal((await ledger.initializeAccount({ equityUsd: 500 })).initialized, false);
  const reservation = await ledger.reserveOpen({
    idempotencyKey: 'partial-once', symbol: 'BTCUSDT', side: 'LONG',
    source: 'PAPER_RADAR', marginUsd: 50, notionalUsd: 200,
    policy: { maxOpenPositions: 6, equityUsd: 1000 }
  });
  assert.equal(reservation.ok, true);
  const openedPosition = Object.assign(position(reservation.reservation), { openedAt: now });
  await ledger.commitOpen(reservation.reservation.reservationId, openedPosition);

  const afterPartial = Object.assign({}, openedPosition, {
    qtyOpen: 1,
    remWeight: 0.5,
    realizedUsd: 5,
    partials: [{ step: 'TP1', qty: 1, netUsd: 5 }]
  });
  await ledger.updatePosition(reservation.reservation.positionId, afterPartial);
  let state = await ledger.read();
  assert.equal(state.account.equityUsd, 1005);
  assert.equal(state.daily.netUsd, 5);

  const closed = await ledger.closePosition(reservation.reservation.positionId, {
    netUsd: 7, exit: 110, reason: 'TARGET', snapshot: afterPartial
  });
  assert.equal(closed.ok, true);
  await ledger.attachCloseHistory(reservation.reservation.positionId, {
    id: reservation.reservation.positionId, symbol: 'BTCUSDT', netUsd: 7, reason: 'TARGET'
  });
  const replay = await ledger.closePosition(reservation.reservation.positionId, { netUsd: 7 });
  assert.equal(replay.idempotent, true);
  state = await ledger.read();
  assert.equal(state.account.equityUsd, 1007);
  assert.equal(state.account.realizedNetUsd, 7);
  assert.equal(state.daily.netUsd, 7);
  assert.equal(state.positions[reservation.reservation.positionId].closeRecord.history.netUsd, 7);
});

test('active reservations are included in the shared daily trade cap under concurrent writers', async () => {
  const mock = firebaseMock();
  const a = create(mock);
  const b = create(mock);
  const policy = {
    maxOpenPositions: 0,
    maxOpenLong: 0,
    maxOpenShort: 0,
    maxTradesPerDay: 1,
    maxDailyDdPct: 0,
    maxConsecutiveLosses: 0,
    equityUsd: 1000
  };
  const results = await Promise.all([
    a.reserveOpen({ idempotencyKey: 'daily-cap-one', symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_RADAR', marginUsd: 10, policy }),
    b.reserveOpen({ idempotencyKey: 'daily-cap-two', symbol: 'ETHUSDT', side: 'LONG', source: 'PAPER_CLOUD', marginUsd: 10, policy })
  ]);
  assert.equal(results.filter((row) => row.ok).length, 1);
  assert.equal(results.filter((row) => !row.ok).length, 1);
  const state = await a.read();
  assert.equal(Object.values(state.reservations).filter((row) => row.status === 'RESERVED').length, 1);
});

test('daily reset is committed to the canonical book without changing account equity', async () => {
  const mock = firebaseMock();
  const ledger = create(mock);
  await ledger.initializeAccount({
    equityUsd: 987.65,
    daily: { tradesOpened: 3, netUsd: -10, consecutiveLosses: 2, pauseUntilTs: 2000000 }
  });
  const result = await ledger.resetDailyCounters();
  assert.equal(result.ok, true);
  const state = await ledger.read();
  assert.equal(state.account.equityUsd, 987.65);
  assert.equal(state.daily.tradesOpened, 0);
  assert.equal(state.daily.netUsd, 0);
  assert.equal(state.daily.consecutiveLosses, 0);
  assert.equal(state.daily.pauseUntilTs, 0);
  assert.equal(state.daily.startingEquityUsd, 987.65);
});


test('reconciliation reports missing IDs duplicate IDs and management-state drift', () => {
  const state = ledgerApi.normalizeState({
    positions: {
      TERM1: {
        id: 'TERM1', symbol: 'ADAUSDT', side: 'LONG', source: 'PAPER_TERMINAL',
        status: 'OPEN', entry: 1, stop: 0.95, qty: 100, remainingQty: 50,
        marginUsd: 20, notionalUsd: 100, remainingFraction: 0.5
      },
      CLOUD1: {
        id: 'CLOUD1', symbol: 'BTCUSDT', side: 'SHORT', source: 'PAPER_CLOUD',
        status: 'OPEN', entry: 50000, stop: 51000, qty: 0.01, remainingQty: 0.01
      }
    }
  });
  const report = ledgerApi.reconcileBooks(state, {
    browser: [
      { id: 'TERM1', symbol: 'ADAUSDT', side: 'LONG', source: 'PAPER_TERMINAL', entry: 1, stop: 0.97, initialQty: 100, remQty: 60, marginUsd: 20, notional: 100 },
      { id: 'TERM1', symbol: 'ADAUSDT', side: 'LONG', source: 'PAPER_TERMINAL', entry: 1, stop: 0.97, initialQty: 100, remQty: 60, marginUsd: 20, notional: 100 },
      { symbol: 'ADAUSDT', side: 'LONG', source: 'PAPER_TERMINAL', entry: 1 }
    ]
  }, 3000);
  assert.equal(report.canonicalOpenCount, 1, 'browser reconciliation scopes only to Radar/Terminal');
  assert.ok(report.discrepancies.some(row => row.type === 'FIELD_MISMATCH' && row.id === 'TERM1' && row.fields.includes('stop')));
  assert.ok(report.discrepancies.some(row => row.type === 'FIELD_MISMATCH' && row.id === 'TERM1' && row.fields.includes('remainingQty')));
  assert.ok(report.discrepancies.some(row => row.type === 'DUPLICATE_ID' && row.id === 'TERM1'));
  assert.ok(report.discrepancies.some(row => row.type === 'MISSING_ID' && row.symbol === 'ADAUSDT'));
});

test('ledger database identity is stable per Firebase URL and path without exposing auth secrets', () => {
  const a = ledgerApi.createFirebaseLedger({
    dbUrl: 'https://one-default-rtdb.firebaseio.com',
    authSecret: 'secret-A',
    fetchImpl: async () => { throw new Error('not called'); }
  });
  const sameDatabase = ledgerApi.createFirebaseLedger({
    dbUrl: 'https://one-default-rtdb.firebaseio.com/',
    authSecret: 'secret-B',
    fetchImpl: async () => { throw new Error('not called'); }
  });
  const otherDatabase = ledgerApi.createFirebaseLedger({
    dbUrl: 'https://two-default-rtdb.firebaseio.com',
    authSecret: 'secret-A',
    fetchImpl: async () => { throw new Error('not called'); }
  });
  assert.equal(a.getDatabaseKey(), sameDatabase.getDatabaseKey());
  assert.notEqual(a.getDatabaseKey(), otherDatabase.getDatabaseKey());
  assert.equal(a.getDatabaseKey().includes('secret-A'), false);
});

test('Ledger summary confirms Paper break-even only with a committed fee-adjusted stop and lock', () => {
  const state = { revision:1, account:{equityUsd:1000,initialEquityUsd:1000}, positions:{
    a:{symbol:'TESTUSDT', side:'LONG', status:'OPEN', entry:100,stop:100, snapshot:{beLocked:true}},
    b:{symbol:'OTHERUSDT', side:'LONG', status:'OPEN',entry:100,stop:101, snapshot:{beLocked:false}},
    c:{symbol:'YESUSDT', side:'LONG', status:'OPEN',entry:100,stop:100.16,snapshot:{beLocked:true}},
    d:{symbol:'SHORTUSDT', side:'SHORT',status:'OPEN',entry:100,stop:99.84,snapshot:{beLocked:true}}
  }};
  assert.deepEqual(ledgerApi.accountSummary(state).open.map(p=>p.breakEvenProtected),[false,false,true,true]);
});

test('Telegram receipt follows exact Paper Cloud signal without modifying the exposure snapshot',async()=>{
 const mock=firebaseMock();const ledger=create(mock);
 await ledger.initializeAccount({equityUsd:1000});
 const r=await ledger.reserveOpen({symbol:'BTCUSDT',side:'LONG',source:'PAPER_CLOUD',marginUsd:50,notionalUsd:200,idempotencyKey:'telegram-fixture'});
 assert.equal(r.ok,true);
 const id=r.reservation.positionId;
 assert.equal((await ledger.commitOpen(r.reservation.reservationId,{...position(r.reservation,'PAPER_CLOUD'),signalId:'SIG',openedSec:90,lastTickSec:91})).ok,true);
 const expected=mock.state.positions[id].snapshot;
 const before=mock.calls.put;
 assert.equal((await ledger.recordTelegramDelivery(id,'OTHER',{status:'sent',messageId:123})).ok,false);
 assert.equal((await ledger.recordTelegramDelivery(id,'SIG',{status:'sent',messageId:null})).ok,false);
 assert.equal(mock.calls.put,before);
 assert.equal((await ledger.recordTelegramDelivery(id,'SIG',{status:'unknown'})).receipt.status,'unknown');
 assert.equal((await ledger.recordTelegramDelivery(id,'SIG',{status:'sent',messageId:123})).receipt.messageId,123);
 assert.equal((await ledger.recordTelegramDelivery(id,'SIG',{status:'failed'})).idempotent,true);
 assert.deepEqual(mock.state.positions[id].snapshot,expected);
 assert.equal(mock.state.positions[id].telegramDelivery.status,'sent');
 assert.equal(mock.state.positions[id].snapshotRevision,undefined);
});

test('one strategy entry per symbol/side/TF candle: another executor or pending retry cannot claim the same receipt',async()=>{
 const mock=firebaseMock(),ledger=create(mock);
 await ledger.initializeAccount({equityUsd:1000});
 const base={idempotencyKey:'PAPER_SETUP:BTCUSDT:LONG:5m:1800000',symbol:'BTCUSDT',side:'LONG',marginUsd:50,notionalUsd:200,owner:'cloud',source:'PAPER_CLOUD'};
 const first=await ledger.reserveOpen(base);assert.equal(first.ok,true);
 assert.equal((await ledger.reserveOpen({...base,owner:'browser',source:'PAPER_RADAR'})).ok,false);
 assert.match((await ledger.reserveOpen(base)).reason,/em confirmação/);
 const id=first.reservation.reservationId;
 assert.equal((await ledger.commitOpen(id,position(first.reservation,'PAPER_CLOUD'))).ok,true);
 assert.equal((await ledger.reserveOpen(base)).status,'OPEN');
 assert.equal((await ledger.reserveOpen({...base,owner:'browser',source:'PAPER_RADAR'})).ok,false);
 assert.equal((await ledger.closePosition(first.reservation.positionId,{netUsd:2})).ok,true);
 assert.equal((await ledger.reserveOpen(base)).status,'CLOSED');
 assert.equal(Object.keys(mock.state.positions).length,1);
});

test('Paper Cloud training can continue past the usual drawdown cap without clearing ledger history', async () => {
  const now = Date.UTC(2026, 11, 21, 20);
  const ledger = create(firebaseMock(), () => now);
  const oldPause = now + 30000;
  await ledger.initializeAccount({
    equityUsd: 1000,
    daily: { date: '2026-12-21', startingEquityUsd: 1000, netUsd: -4,
      consecutiveLosses: 2, pauseUntilTs: oldPause }
  });
  const policy = { maxDailyDdPct: 1.5, maxConsecutiveLosses: 0, equityUsd: 1000 };
  const reserve = (symbol, override = {}) => ledger.reserveOpen({
    idempotencyKey: 'training-' + symbol, symbol, side: 'LONG', source: 'PAPER_CLOUD',
    marginUsd: 50, notionalUsd: 200, policy: { ...policy, ...override }
  });
  const { ok, reservation } = await reserve('BTCUSDT');
  assert.equal(ok, true);
  const open = await ledger.commitOpen(reservation.reservationId, {
    ...position(reservation), source: 'PAPER_CLOUD', marginUsd: 50, notionalInitial: 200
  });
  assert.equal(open.ok, true);
  const close = await ledger.closePosition(reservation.positionId, { netUsd: -12, reason: 'STOP' });
  assert.equal(close.ok, true);
  const state = await ledger.read();
  assert.equal(state.daily.consecutiveLosses, 3);
  assert.equal(state.daily.pauseUntilTs, oldPause);
  assert.equal(state.daily.netUsd, -16);
  const blocked = await reserve('ETHUSDT');
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /Disjuntor diário global/);
  const training = await reserve('ETHUSDT', { maxDailyDdPct: 0 });
  assert.equal(training.ok, true);
  const committed = await ledger.commitOpen(training.reservation.reservationId, {
    ...position(training.reservation), symbol: 'ETHUSDT', source: 'PAPER_CLOUD',
    marginUsd: 50, notionalInitial: 200
  });
  assert.equal(committed.ok, true);
  assert.equal((await ledger.read()).daily.netUsd, -16);
});

test('a Paper Cloud entry expiring in ledger I/O cannot open on a compare-and-swap retry', async () => {
  const Engine = require('../js/strategy/unified-paper-engine.js');
  const mock = firebaseMock();
  let now = 1000000, expireDuringPut = false, putConflicts = 0;
  const deadline = now + 500;
  const ledger = create({ fetchImpl: async (url, options) => {
    if (expireDuringPut && options.method === 'PUT') {
      expireDuringPut = false;
      now = deadline;
      putConflicts++;
      return { ok: false, status: 412 };
    }
    return mock.fetchImpl(url, options);
  } }, () => now);
  const reserve = async key => {
    const result = await Engine.reserveOpen(ledger, {
      symbol: 'BTCUSDT', side: 'LONG', source: 'PAPER_CLOUD', idempotencyKey: key
    });
    assert.equal(result.ok, true);
    return result.reservation;
  };
  const r = await reserve('PAPER_SETUP:BTCUSDT:LONG:5m:first');
  expireDuringPut = true;
  const rejected = await Engine.commitOpen(ledger, r, {
    ...position(r, 'PAPER_CLOUD'), paperEntryValidBeforeMs: deadline
  });
  assert.equal(putConflicts, 1);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, 'LEGADO_V14_INTRABAR_EXPIRADO');
  let state = await ledger.read();
  assert.equal(state.positions[r.positionId], undefined);
  assert.equal(state.reservations[r.reservationId].status, 'RELEASED');
  assert.equal(state.daily.tradesOpened, 0);

  const next = await reserve('PAPER_SETUP:BTCUSDT:LONG:5m:second');
  const nextDeadline = now + 500;
  now = nextDeadline - 1;
  const snapshot = { ...position(next, 'PAPER_CLOUD'), paperEntryValidBeforeMs: nextDeadline };
  assert.equal((await Engine.commitOpen(ledger, next, snapshot)).ok, true);
  now = nextDeadline;
  assert.equal((await Engine.commitOpen(ledger, next, snapshot)).idempotent, true);
  state = await ledger.read();
  assert.equal(state.daily.tradesOpened, 1);
});

test('Paper BRL session is explicit, atomic, flat-book only; keeps history and never reseeds', async () => {
  const mock=firebaseMock(),ledger=create(mock);
  await ledger.initializeAccount({equityUsd:10000});
  const first=await ledger.reserveOpen({symbol:'BTCUSDT',idempotencyKey:'old-entry',source:'PAPER_RADAR',marginUsd:50,notionalUsd:200});
  await ledger.commitOpen(first.reservation.reservationId,position(first.reservation));
  const request={id:'PAPER_BRL_TEST',initialBrl:250,brlPerUsd:5.6568,fxDate:'2026-12-23',expectedInitialEquityUsd:10000};
  assert.equal((await ledger.beginPaperSession(request)).ok,false);
  await ledger.closePosition(first.reservation.positionId,{netUsd:-4,reason:'MANUAL RESET SESSÃO PAPER'});
  const prior=JSON.parse(JSON.stringify(mock.state.positions));
  const before=mock.state.account.equityUsd;
  const started=await ledger.beginPaperSession(request);
  assert.equal(started.ok,true);
  assert.equal(started.account.initialEquityUsd,44.19459765);
  assert.equal(started.account.realizedNetUsd,0);
  assert.equal(started.account.previousSessions[0].equityUsd,before);
  assert.deepEqual(mock.state.positions,prior);
  assert.equal(mock.state.daily.netUsd,0);
  assert.equal((await ledger.reserveOpen({symbol:'BTCUSDT',source:'PAPER_RADAR',idempotencyKey:'old-client',marginUsd:10,notionalUsd:10})).ok,false);
  const policy={paperSessionId:request.id,paperRiskUsd:.2,paperRiskPct:.5};
  const good=await ledger.reserveOpen({symbol:'BTCUSDT',source:'PAPER_RADAR',idempotencyKey:'new-client',marginUsd:5,notionalUsd:20,policy});
  assert.equal(good.ok,true);
  const newPosition={...position(good.reservation),qtyInitial:.2,qtyOpen:.2,marginUsd:5,notionalInitial:20,sizingSnapshot:{paperSessionId:request.id,plannedMaxLossUsd:.2}};
  assert.equal((await ledger.commitOpen(good.reservation.reservationId,newPosition)).ok,true);
  await ledger.closePosition(good.reservation.positionId,{netUsd:1,reason:'SURF'});
  assert.equal(mock.state.account.equityUsd,45.19459765);
  assert.equal((await ledger.beginPaperSession(request)).idempotent,true);
  assert.equal(mock.state.account.equityUsd,45.19459765);
  assert.deepEqual(mock.state.positions[first.reservation.positionId],prior[first.reservation.positionId]);
  assert.equal((await ledger.initializeAccount({equityUsd:10000})).initialized,false);
  assert.equal((await ledger.reserveOpen({symbol:'ETHUSDT',idempotencyKey:'too-much',marginUsd:5,notionalUsd:20,policy:{...policy,paperRiskUsd:.5}})).ok,false);
});
test('margin and ROE limits are checked atomically on a canonical PAPER session',async()=>{
 const mock=firebaseMock(),ledger=create(mock);
 await ledger.initializeAccount({equityUsd:10000});
 const request={id:'PAPER_BRL_MARGIN_TEST',initialBrl:250,brlPerUsd:5.6568,fxDate:'2026-12-23',expectedInitialEquityUsd:10000};
 assert.equal((await ledger.beginPaperSession(request)).ok,true);
 const policy={paperSessionId:request.id,paperRiskUsd:.15,paperRiskPct:.5,paperMarginPct:1,paperLossRoePct:50};
 const args={symbol:'BTCUSDT',source:'PAPER_CLOUD',idempotencyKey:'margin-limit',marginUsd:.4,notionalUsd:5,policy};
 assert.equal((await ledger.reserveOpen({...args,marginUsd:1})).reason,'PAPER_ORCAMENTO_MARGEM_DESATUALIZADO');
 assert.equal((await ledger.reserveOpen({...args,policy:{...policy,paperRiskUsd:.21}})).reason,'PAPER_ORCAMENTO_MARGEM_DESATUALIZADO');
 const good=await ledger.reserveOpen(args);assert.equal(good.ok,true);
 const invalid={...position(good.reservation),sizingSnapshot:{paperSessionId:request.id,plannedMaxLossUsd:.15,plannedMarginUsd:.2}};
 assert.equal((await ledger.commitOpen(good.reservation.reservationId,invalid)).reason,'PAPER_ORCAMENTO_MARGEM_DESATUALIZADO');
});

test('notification session projection is isolated, compact and uses no extra ledger fetch',async()=>{
 const session={id:'PAPER_BRL_1',initialBrl:250,brlPerUsd:5.6568};
 const mock=firebaseMock({account:{paperSession:session},positions:{sample:{id:'sample',history:{large:'x'.repeat(4096)}}}});
 const ledger=create(mock);
 assert.equal(ledger.getCachedPaperSession(),null);
 await ledger.read();
 const count=mock.calls.get;
 const got=ledger.getCachedPaperSession();
 assert.deepEqual(got,session);
 got.brlPerUsd=123;
 assert.equal(ledger.getCachedPaperSession().brlPerUsd,5.6568);
 assert.equal(mock.calls.get,count);
 assert.equal(mock.calls.put,0);
 assert.ok(ledger.getCachedState().positions.sample);
});
test('every historical management frame avoids full-book clones for Telegram FX and uses one publication state',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','cloud-worker/telegram-top3-notifier.js'),'utf8');
 const frame=source.match(/async function persistPaperStep\([\s\S]*?\n\}/)?.[0];
 assert.ok(frame);
 assert.match(frame,/getCachedPaperSession\(\)/);
 assert.doesNotMatch(frame,/getCachedState\(\)/);
 assert.match(frame,/last\.close && cfg\.notifyClose/);
 assert.match(frame,/steps\.some\(step=>step\.events\.some/);
 const publication=source.slice(source.indexOf('// Diagnostic stage is downstream'),source.indexOf('if (shadowComparisons.length)'));
 assert.equal((publication.match(/getCachedState\(\)/g)||[]).length,1);
 assert.match(publication,/PaperAccountLedger\.accountSummary\(publicationState\)/);
});

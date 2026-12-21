'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(rootDir, file), 'utf8');

function buildUnifiedAccount(options = {}) {
  const paperConfig = Object.assign({
    capital: 1000,
    maxTradesShift: 3,
    maxOpenPositions: 6,
    maxOpenLong: 4,
    maxOpenShort: 3,
    allowUnlimitedPaperEntries: false
  }, options.paperConfig || {});
  const closedByRadar = [];
  const cloudClosedTrades = [];
  const cloudOpenTrades = [];
  const eventHandlers = {};
  const paperRadar = {
    initialEquity: 1000,
    equity: 1008,
    dayStartEquity: 1000,
    tradesToday: 2,
    consecutiveLosses: 0,
    openPositions: [{
      id: 'RADAR-OPEN-1',
      symbol: 'BTCUSDT',
      tf: '15m',
      side: 'LONG',
      entry: 200,
      stop: 196,
      initialStop: 196,
      liq1: 204,
      liq2: 208,
      target: 212,
      initialLiq1: 204,
      initialLiq2: 208,
      initialTarget: 212,
      qtyInitial: 1,
      qtyOpen: 0.75,
      notionalInitial: 200,
      marginUsd: 20,
      leverage: 10,
      realizedUsd: 2,
      feesUsd: 0.2,
      lastPrice: 210,
      maxFavorablePct: 5,
      maxAdversePct: 1.2,
      beLocked: true,
      hitLiq1: true,
      hitLiq2: false,
      partials: [{ step: 'LIQ1', price: 204, qty: 0.25, grossUsd: 1, feesUsd: 0.1, netUsd: 0.9 }],
      strategyName: 'Radar A+ / Surf',
      telegramEntryStatus: 'sent',
      openedAt: Date.now() - 60000
    }],
    journal: [{
      id: 'RADAR-CLOSED-1',
      symbol: 'FRAXUSDT',
      tf: '5m',
      side: 'LONG',
      leverage: 10,
      strategyName: 'Radar A+ / Surf',
      entry: 0.22,
      exit: 0.25,
      initialStop: 0.215,
      finalStop: 0.22,
      liq1: 0.23,
      liq2: 0.24,
      target: 0.25,
      qtyInitial: 1000,
      qtyClosed: 1000,
      notionalInitial: 220,
      marginUsd: 22,
      grossUsd: 30,
      feesUsd: 0.57,
      netUsd: 29.43,
      netPct: 13.38,
      roePct: 133.77,
      maxWavePct: 14,
      maxAdversePct: 1,
      partials: [{ step: 'LIQ1', price: 0.23, qty: 250, grossUsd: 2.5, feesUsd: 0.08, netUsd: 2.42 }],
      partialCount: 1,
      telegramEntryStatus: 'sent',
      reason: 'ALVO SURF MÁXIMO',
      openedAt: Date.now() - 3600000,
      closedAt: Date.now() - 1200000
    }]
  };
  const ledgerClosures = [];
  const closedLedger = new Map();
  let state = null;
  let canonicalEquity = 10008;
  let canonicalRealizedNetUsd = 0;
  function buildCanonicalState() {
    const positions = {};
    const addOpen = (row, source) => {
      if (!row || !(row.id || row.uid) || !row.symbol) return;
      const id = String(row.id || row.uid || '');
      if (!id) return;
      const closeRecord = closedLedger.get(id);
      positions[id] = { id, symbol: row.symbol, side: row.side || 'LONG', source, status: closeRecord ? 'CLOSED' : 'OPEN', snapshot: row, closeRecord: closeRecord || null, reservationId: row.paperReservationId || null };
    };
    (state?.openPositions || []).forEach(row => addOpen(row, 'PAPER_TERMINAL'));
    (paperRadar.openPositions || []).forEach(row => addOpen(row, 'PAPER_RADAR'));
    (cloudOpenTrades || []).forEach(row => addOpen(row, 'PAPER_CLOUD'));
    const addClosed = (rows, source) => (rows || []).forEach(row => {
      if (!row || !row.id || !row.symbol || positions[String(row.id)]) return;
      positions[String(row.id)] = { id: String(row.id), symbol: row.symbol, side: row.side || 'LONG', source, status: 'CLOSED', snapshot: row, closeRecord: row, closedAt: row.closedAt || Date.now() };
    });
    addClosed(paperRadar.journal, 'PAPER_RADAR');
    addClosed(state?.journal, 'PAPER_TERMINAL');
    addClosed(cloudClosedTrades, 'PAPER_CLOUD');
    for (const [id, record] of closedLedger.entries()) {
      if (positions[id]) { positions[id].status = 'CLOSED'; positions[id].closeRecord = record; }
    }
    return { revision: 1, migrations: options.canonicalMigrationsReady === false ? {} : { browser_v1: { completedAt: 1 }, cloud_v1: { completedAt: 1 } }, account: { initialEquityUsd: 10008, equityUsd: canonicalEquity, realizedNetUsd: canonicalRealizedNetUsd }, positions, daily: { date: new Date().toISOString().slice(0, 10), tradesOpened: 3, netUsd: canonicalRealizedNetUsd, startingEquityUsd: 10008, consecutiveLosses: 0, pauseUntilTs: 0 } };
  }
  const paperLedger = {
    getCachedState: () => buildCanonicalState(),
    async read() { return buildCanonicalState(); },
    async closePosition(id, record) {
      if (closedLedger.has(String(id))) {
        return { ok: true, idempotent: true, position: { id, status: 'CLOSED', closeRecord: closedLedger.get(String(id)) } };
      }
      ledgerClosures.push({ id, record });
      closedLedger.set(String(id), record);
      return { ok: true, idempotent: false, position: { id, status: 'CLOSED', closeRecord: record } };
    }
  };
  const paperRadarApi = {
    getState: () => paperRadar,
    getConfig: () => paperConfig,
    closePaperPosition(id, price, reason) { closedByRadar.push({ id, price, reason }); return { id }; },
    resetDailyCounters() {}
  };
  const sandbox = {
    EncryptosParts: {},
    EncryptosPaperTelegram: paperRadarApi,
    EncryptosBacktestTelegramPaper: {
      getPaperLedger: () => paperLedger,
      getCloudClosedTrades: () => cloudClosedTrades.slice(),
      getCloudOpenTrades: () => cloudOpenTrades.slice(),
      getCloudSyncStatus: () => ({ available: true, syncedAt: Date.now() })
    },
    addEventListener(name, callback) { eventHandlers[name] = callback; },
    document: { getElementById() { return null; }, querySelectorAll() { return []; } },
    console
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('js/strategy/risk-guard.js'), sandbox, { filename: 'js/strategy/risk-guard.js' });

  state = {
    activeTab: 'risk',
    risk: {
      startingEquity: 10000,
      currentEquity: 10000,
      tradesToday: 1,
      consecutiveLosses: 1,
      maxDailyDrawdown: 0.015,
      maxTradesPerDay: options.maxTradesPerDay ?? 3,
      maxConsecutiveLosses: 2
    },
    livePrices: { ETHUSDT: 104 },
    openPositions: [{
      id: 'TERMINAL-OPEN-1',
      source: 'PAPER_TERMINAL',
      symbol: 'ETHUSDT',
      tf: '5m',
      side: 'LONG',
      viaLabel: 'Paper Terminal Manual',
      entry: 100,
      lastPrice: 104,
      initialStop: 95,
      activeStop: 101,
      target1: 103,
      target2: 110,
      initialQty: 2,
      remQty: 1.5,
      realizedUsd: 3,
      feeFrac: 0.0015,
      notional: 200,
      marginUsd: 100,
      leverage: 2,
      hitLiq1: true,
      maxFavorablePct: 4,
      maxAdversePct: 0.4,
      partials: [{ step: 'LIQ1', price: 103, qty: 0.5, grossUsd: 1.5, feesUsd: 0.076125, netUsd: 1.423875 }]
    }],
    journal: [
      {
        id: 'TERMINAL-CLOSED-1',
        symbol: 'SOLUSDT',
        side: 'LONG',
        entry: 20,
        exitPrice: 19,
        qty: 2,
        netUsd: -5,
        grossUsd: -4.8,
        feesUsd: 0.2,
        reason: 'STOP LOSS',
        openedAt: Date.now() - 7200000,
        closedAt: new Date(Date.now() - 600000).toISOString()
      },
      // This is a legacy mirrored entry: the canonical Radar ledger owns the same ID.
      { id: 'RADAR-CLOSED-1', symbol: 'FRAXUSDT', side: 'LONG', entry: 0.22, exit: 0.25, netUsd: 29.43, closedAt: Date.now() - 1200000 }
    ]
  };
  const deps = {
    state,
    normSym: (value) => String(value || '').toUpperCase(),
    fmtPrice: (value) => Number.isFinite(Number(value)) ? Number(value).toFixed(4) : '--',
    signedToneText: () => 'sem-good',
    showToast() {},
    saveRiskState() {},
    renderRiskAndPaperBot() {},
    checkRiskGuards: () => ({ ok: true, reason: 'LIBERADO' })
  };
  const api = sandbox.EncryptosParts.terminalRisk(deps);
  return {
    sandbox, api, deps, state, paperRadar, paperConfig,
    cloudClosedTrades, cloudOpenTrades, closedByRadar, ledgerClosures, eventHandlers,
    setCanonicalAccount(equityUsd, realizedNetUsd) {
      canonicalEquity = Number(equityUsd);
      canonicalRealizedNetUsd = Number(realizedNetUsd);
    }
  };
}

test('legacy Paper positions remain visible until both canonical migrations are committed', () => {
  const { api, cloudOpenTrades } = buildUnifiedAccount({ canonicalMigrationsReady: false });
  cloudOpenTrades.push({
    uid: 'TG_LEGACY_PREBOOT_SUI',
    symbol: 'SUIUSDT',
    side: 'SHORT',
    entry: 2.1,
    exit: 2.08,
    roePct: 8.4,
    isOpen: true
  });

  const account = api.getUnifiedPaperAccountSnapshot();
  assert.equal(account.canonicalLedgerReady, false);
  assert.equal(account.openPositions.length, 3);
  assert.ok(account.openPositions.some((row) => row.source === 'PAPER_TERMINAL'));
  assert.ok(account.openPositions.some((row) => row.source === 'PAPER_RADAR'));
  assert.ok(account.openPositions.some((row) => row.source === 'PAPER_CLOUD'));
  assert.ok(account.closedTrades.some((row) => row.id === 'RADAR-CLOSED-1'));
});

test('Radar and Terminal execution caches project one canonical Paper account', () => {
  const { api, state, paperRadar } = buildUnifiedAccount();
  const account = api.getUnifiedPaperAccountSnapshot();

  assert.equal(account.equity, 10008, 'the Radar ledger contributes only its realized delta to the main account');
  assert.equal(account.tradesToday, 3, 'daily trade count is shared');
  assert.equal(account.maxOpenPositions, 6, 'the shared Desk position cap applies to Terminal and Radar');
  assert.equal(account.allowUnlimitedPaperEntries, false);
  assert.equal(account.maxTradesPerDay, 3, 'the daily trade-count cap is finite by default');
  assert.equal(account.openPositions.length, 2, 'both engines appear in the same open-position view');
  assert.equal(account.openPositions[0].source, 'PAPER_TERMINAL');
  assert.equal(account.openPositions[1].source, 'PAPER_RADAR');
  assert.equal(state.openPositions.length, 1, 'Terminal retains only its executor cache');
  assert.equal(paperRadar.openPositions.length, 1, 'Radar retains only its executor cache');
  assert.ok(account.openPositions.every((position) => position.pnlReady), 'complete positions must have a valid live PnL');
  assert.ok(account.totalEquity > account.equity, 'open PnL is included in total account equity');
});

test('Terminal blocks entries when the shared Desk position cap is reached', () => {
  const { api } = buildUnifiedAccount({
    paperConfig: { maxOpenPositions: 2, maxTradesShift: 10 },
    maxTradesPerDay: 10
  });
  const account = api.getUnifiedPaperAccountSnapshot();
  const guard = api.checkRiskGuards();

  assert.equal(account.openPositions.length, 2);
  assert.equal(account.maxOpenPositions, 2);
  assert.equal(guard.ok, false);
  assert.equal(guard.reason, 'LIMITE DE POSIÇÕES DA CONTA ATINGIDO!');
});

test('unlimited Paper mode requires the explicit Desk flag and is shared by Terminal and Radar', () => {
  const { api } = buildUnifiedAccount({
    paperConfig: {
      maxOpenPositions: 0,
      maxTradesShift: 0,
      allowUnlimitedPaperEntries: true
    },
    maxTradesPerDay: 3
  });
  const account = api.getUnifiedPaperAccountSnapshot();
  const guard = api.checkRiskGuards();

  assert.equal(account.allowUnlimitedPaperEntries, true);
  assert.equal(account.maxOpenPositions, 0);
  assert.equal(account.maxTradesPerDay, 0);
  assert.equal(guard.ok, true);
});

test('partial profit already credited to Radar equity is not double-counted as unrealized PnL', () => {
  const { api } = buildUnifiedAccount();
  const account = api.getUnifiedPaperAccountSnapshot();
  const radarPosition = account.openPositions.find((position) => position.source === 'PAPER_RADAR');
  const remainingGross = (210 - 200) * 0.75;
  const remainingFees = ((200 + 210) * 0.75 * 0.0015) / 2;
  const expectedRemainingPnl = remainingGross - remainingFees;

  assert.ok(Math.abs(radarPosition.pnlUsd - (2 + expectedRemainingPnl)) < 0.000001,
    'the trade card includes realized partial plus remaining position');
  const terminalPosition = account.openPositions.find((p) => p.source === 'PAPER_TERMINAL');
  const terminalRemainingGross = (terminalPosition.mark - terminalPosition.entry) * terminalPosition.qtyRemaining;
  const terminalRemainingFees = ((terminalPosition.entry + terminalPosition.mark) * terminalPosition.qtyRemaining * 0.0015) / 2;
  const terminalRemainingPnl = terminalRemainingGross - terminalRemainingFees;
  assert.ok(Math.abs(account.unrealizedPnl - (expectedRemainingPnl + terminalRemainingPnl)) < 0.000001,
    'the account adds only remaining Radar and Terminal PnL because realized partials are already in canonical equity');
});

test('the consolidated journal includes Radar winners, Terminal trades, and deduplicates legacy mirrored IDs', () => {
  const { api } = buildUnifiedAccount();
  const account = api.getUnifiedPaperAccountSnapshot();
  const radarClosed = account.closedTrades.filter((trade) => trade.id === 'RADAR-CLOSED-1');

  assert.equal(account.closedCount, 2);
  assert.equal(radarClosed.length, 1, 'legacy Terminal mirror must not double count the Radar close');
  assert.equal(account.wins, 1);
  assert.equal(account.losses, 1);
  assert.equal(account.winRate, 50);
  assert.ok(Math.abs(account.netClosedUsd - 24.43) < 0.000001);
  assert.ok(Math.abs(account.profitFactor - (29.43 / 5)) < 0.000001);
  assert.equal(radarClosed[0].source, 'PAPER_RADAR');
  assert.equal(radarClosed[0].sourceLabel, 'Paper Bot Radar');
  assert.equal(radarClosed[0].target, 0.25);
  assert.equal(radarClosed[0].partialCount, 1);
});

test('a unified close dispatches Radar positions to Radar and Terminal positions to Terminal', async () => {
  const { sandbox, api, state, closedByRadar, ledgerClosures } = buildUnifiedAccount();
  await sandbox.closeUnifiedPaperPosition('RADAR-OPEN-1', 'PAPER_RADAR');
  assert.equal(closedByRadar.length, 1);
  assert.equal(closedByRadar[0].id, 'RADAR-OPEN-1');
  assert.equal(state.openPositions.length, 1, 'closing Radar must not modify Terminal positions');

  await sandbox.closeUnifiedPaperPosition('TERMINAL-OPEN-1', 'PAPER_TERMINAL');
  assert.equal(state.openPositions.length, 0, 'Terminal cache is updated after canonical close confirmation');
  assert.equal(state.journal.length, 3);
  assert.equal(ledgerClosures.length, 1, 'Terminal close is confirmed in the canonical Paper ledger first');
  assert.equal(ledgerClosures[0].id, 'TERMINAL-OPEN-1');
  assert.equal(typeof sandbox.getUnifiedPaperAccountSnapshot, 'function');
});

test('the detailed Radar account ledger retains risk, target, quantity, PnL, excursion and Telegram fields', () => {
  const paperSource = read('js/core/paperbot-telegram-live.js');
  const terminalSource = read('js/strategy/risk-guard.js');
  const journalSource = read('js/ui/trade-panel.js');
  const streamSource = read('js/market/live-stream.js');

  for (const field of [
    'initialStop', 'initialLiq1', 'initialLiq2', 'initialTarget',
    'qtyInitial', 'qtyClosed', 'qtyRemaining', 'notionalInitial', 'marginUsd',
    'grossUsd', 'feesUsd', 'maxWavePct', 'maxAdversePct',
    'partials', 'partialCount', 'telegramEntryStatus'
  ]) {
    assert.ok(paperSource.includes(field), 'Radar close record should keep ' + field);
  }
  assert.ok(terminalSource.includes('getUnifiedPaperAccountSnapshot'));
  assert.ok(terminalSource.includes('renderTradeDetails'));
  assert.ok(terminalSource.includes('eq-paper-journal-filter'));
  assert.ok(terminalSource.includes('exportUnifiedPaperAccountCsv'));
  assert.ok(journalSource.includes("source: 'PAPER_TERMINAL'"));
  assert.ok(journalSource.includes('resetDailyCounters'));
  assert.ok(streamSource.includes('pos.maxFavorablePct'));
  assert.ok(streamSource.includes('pos.maxAdversePct'));
  assert.ok(streamSource.includes("step: 'LIQ1'"));
});

test('the shared account risk and sizing use the same equity and trade limits', () => {
  const paperSource = read('js/core/paperbot-telegram-live.js');
  const terminalSource = read('js/strategy/risk-guard.js');
  const tradeSource = read('js/ui/trade-panel.js');

  assert.ok(paperSource.includes('getUnifiedAccountSnapshot()'));
  assert.ok(paperSource.includes('shared.maxTradesPerDay'));
  assert.ok(paperSource.includes('Number(shared && shared.equity)'));
  assert.ok(terminalSource.includes('account.maxTradesPerDay > 0 && account.tradesToday >= account.maxTradesPerDay'));
  assert.ok(paperSource.includes('maxTrades > 0 && tradesToday >= maxTrades'));
  assert.ok(tradeSource.includes('window.getUnifiedPaperAccountSnapshot()'));
});


test('Cloud open positions count toward the shared cap without fabricating USD PnL', () => {
  const { api, cloudOpenTrades } = buildUnifiedAccount();
  cloudOpenTrades.push({
    uid: 'TG_OPEN_SUIUSDT_1800000000',
    symbol: 'SUIUSDT',
    side: 'SHORT',
    tf: '5m',
    setupTag: 'E2 Pullback · Cloud',
    leverage: 10,
    entry: 2.1,
    exit: 2.08,
    stop: 2.14,
    liq1: 2.06,
    target: 1.95,
    roePct: 8.4,
    mfePct: 1.1,
    maePct: 0.2,
    openedSec: 1800000000,
    isOpen: true
  });

  const account = api.getUnifiedPaperAccountSnapshot();
  const cloud = account.openPositions.find((position) => position.source === 'PAPER_CLOUD');

  assert.equal(account.openPositions.length, 3, 'Cloud, Radar and Terminal positions share the same exposure count');
  assert.ok(cloud, 'Cloud open position must appear in the shared account snapshot');
  assert.equal(cloud.symbol, 'SUIUSDT');
  assert.equal(cloud.side, 'SHORT');
  assert.equal(cloud.pnlReady, false, 'ROE-only Cloud state is not a USD PnL ledger');
  assert.equal(cloud.pnlUsd, null);
  assert.equal(account.hasUnpricedCloudOpenPositions, true);
  assert.equal(account.cloudOpenPositionsCount, 1);
  assert.equal(account.unrealizedPnl, null, 'partial USD PnL must not be represented as complete account PnL');
  assert.equal(account.totalEquity, null, 'total equity is unknown while Cloud open exposure has no verifiable USD size');
  assert.equal(account.equity, 10008, 'Cloud percentage-only state does not alter realized USD equity');
});

test('Cloud sync age is exposed to the local execution guard', () => {
  const { sandbox, cloudOpenTrades } = buildUnifiedAccount();
  const status = sandbox.EncryptosBacktestTelegramPaper.getCloudSyncStatus();
  assert.equal(status.available, true);
  assert.ok(Number.isFinite(status.syncedAt));
  assert.deepEqual(cloudOpenTrades, []);
});

test('unified account preserves unavailable measurements and rolls stale Radar counters forward', () => {
  const source = read('js/strategy/risk-guard.js');
  assert.ok(source.includes("if (value === null || value === undefined || value === '') return '—';"));
  assert.ok(source.includes('const radarDayIsCurrent = !ptgState || !ptgState.dayKey || ptgState.dayKey === todayKey;'));
  assert.ok(source.includes('const dailyStartEquity = Math.max(1, canonicalDaily && Number(canonicalDaily.startingEquityUsd) > 0'));
  assert.ok(source.includes('Number(canonicalDaily.startingEquityUsd) : equity - dailyPnl'));
  assert.ok(source.includes('account.pauseUntilTs > Date.now()'));
  assert.ok(source.includes('data-paper-trade-id'));
  assert.ok(source.includes('expandedTradeIds.has(row.getAttribute'));
});

test('Radar full closes record all initial quantity and never invent legacy gross or fees', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.ok(source.includes('qtyClosed: initialQty'));
  assert.ok(source.includes('qtyRemaining: 0'));
  assert.ok(source.includes('const priorGross = Number.isFinite(Number(pos.realizedGrossUsd))'));
  assert.ok(source.includes('const priorFees = Number.isFinite(Number(pos.feesUsd))'));
});

test('Paper Terminal sizing returns finite effective leverage to its persisted position', () => {
  const source = read('js/ui/trade-panel.js');
  assert.ok(source.includes('rr1, rr2, effLev }'));
  assert.ok(source.includes('leverage: calc.effLev'));
  assert.ok(source.includes('marginUsd: calc.notional / Math.max(1, calc.effLev)'));
});


test('Cloud Worker history joins the consolidated journal with strategy and forensic fields without inventing USD PnL', () => {
  const { api, cloudClosedTrades } = buildUnifiedAccount();
  cloudClosedTrades.push({
    id: 'TG-SUIUSDT-1799999000',
    symbol: 'SUIUSDT',
    side: 'LONG',
    tf: '5m',
    strategyKey: 'E2_RELOAD',
    strategyBucket: 'E2_PULLBACK',
    subBotId: 'G4',
    trapType: 'NONE',
    sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
    signalId: 'TG_SIG_42_SUIUSDT',
    signalCycle: 42,
    signalScore: 91,
    signalScoreThreshold: 70,
    signalMlProb: 78,
    signalStats: { totalExec: 35, winRate: 64, oosNetPct: 3.2 },
    signalMetrics: { oiEff: 6.4, lsr5: 1.08, tpsRatio: 2.1, atrPct: 1.4, rsi5: 54 },
    signalAudit: { phase: 'F4', reason: 'Pullback confirmado' },
    entry: 2.1,
    exit: 2.2,
    initialStop: 2.04,
    finalStop: 2.12,
    liq1: 2.16,
    liq2: 2.24,
    target: 2.3,
    leverage: 10,
    roePct: 42,
    netPct: 4.2,
    mfePct: 5.8,
    maePct: 0.7,
    mlOutcome: 'WIN',
    reason: 'STOP ESTRUTURAL / LUCRO PROTEGIDO',
    openedSec: 1799998000,
    closedSec: 1799999000,
    closedAt: 1799999000000,
    vec8: [1, 2, 3, 4, 5, 6, 7, 8],
    vec16: Array.from({ length: 16 }, (_, i) => i / 16)
  });

  const account = api.getUnifiedPaperAccountSnapshot();
  const cloud = account.closedTrades.find((trade) => trade.id === 'TG-SUIUSDT-1799999000');

  assert.equal(account.closedCount, 3);
  assert.ok(cloud, 'Cloud Worker close must appear in the unified account');
  assert.equal(cloud.source, 'PAPER_CLOUD');
  assert.equal(cloud.sourceLabel, 'Nuvem 24/7 · Cloud Worker');
  assert.equal(cloud.sourcePipeline, 'CLOUD_TELEGRAM_WORKER');
  assert.equal(cloud.strategyKey, 'E2');
  assert.equal(cloud.strategyBucket, 'E2_PULLBACK');
  assert.equal(cloud.subBotId, 'G4');
  assert.equal(cloud.signalId, 'TG_SIG_42_SUIUSDT');
  assert.equal(cloud.signalScore, 91);
  assert.equal(cloud.signalMlProb, 78);
  assert.equal(cloud.initialStop, 2.04);
  assert.equal(cloud.finalStop, 2.12);
  assert.equal(cloud.mfePct, 5.8);
  assert.equal(cloud.maePct, 0.7);
  assert.equal(cloud.netUsd, null, 'Cloud ROE must not be converted into invented USD PnL');
  assert.equal(cloud.vec8.length, 8);
  assert.equal(cloud.vec16.length, 16);
  assert.ok(Math.abs(account.winRate - (2 / 3) * 100) < 0.001, 'win rate includes Cloud ROE-only outcomes');
  assert.ok(Math.abs(account.netClosedUsd - 24.43) < 0.000001, 'USD PnL remains limited to ledgers with recorded USD values');
  assert.ok(Math.abs(account.profitFactor - (29.43 / 5)) < 0.000001, 'USD profit factor is not mixed with ROE-only Cloud records');
});

test('journal UI offers source, E1/E2/E3, side, result and quantity filters', () => {
  const source = read('js/strategy/risk-guard.js');
  for (const id of [
    'eq-paper-journal-filter',
    'eq-paper-journal-strategy',
    'eq-paper-journal-side',
    'eq-paper-journal-outcome',
    'eq-paper-journal-size'
  ]) assert.ok(source.includes(id), 'Missing journal control ' + id);
  for (const value of ['PAPER_CLOUD', 'strategyKey', 'PAPER_RADAR', 'PAPER_TERMINAL']) {
    assert.ok(source.includes(value), 'Missing journal source/strategy support ' + value);
  }
  assert.ok(source.includes('Todas ('));
  assert.ok(source.includes('E1 · Começo da onda'));
  assert.ok(source.includes('E2 · Pullback'));
  assert.ok(source.includes('E3 · Segunda onda'));
  assert.ok(source.includes('Todas ('));
});

test('Cloud history sync wakes the account diary and exposes remote Worker health', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  assert.ok(source.includes('getCloudClosedTrades: function'));
  assert.ok(source.includes("fbReq('desk_live_radar', 'GET')"));
  assert.ok(source.includes('STATE.cloudRadar = res[5]'));
  assert.ok(source.includes('eq5:cloud-paper-history-updated'));
  assert.ok(source.includes('WORKER ONLINE'));
  assert.ok(source.includes('simulador desta sessão do navegador'));
});

test('server-side strategy loop remains independent of the browser and chained by Actions', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  const workflow = read('.github/workflows/cloud-collector.yml');
  const watchdog = read('.github/workflows/cloud-24x7-watchdog.yml');
  assert.ok(worker.includes('async function main()'));
  assert.ok(worker.includes('while (Date.now() < deadline)'));
  assert.ok(worker.includes('await runCloudAlertCycle()'));
  assert.ok(workflow.includes('Auto-chain next collector turn with repository token'));
  assert.ok(workflow.includes('/actions/workflows/cloud-collector.yml/dispatches'));
  assert.ok(watchdog.includes("cron: '2-59/5 * * * *'"));
  assert.ok(watchdog.includes('cloud-worker/actions-24x7-watchdog.js'));
});


test('normalized journal derives spot net return for Terminal USD trades and ROE-only Cloud trades', () => {
  const { api, state, cloudClosedTrades } = buildUnifiedAccount();
  state.journal.push({
    id: 'TERMINAL-NET-PCT-1',
    source: 'PAPER_TERMINAL',
    symbol: 'ADAUSDT',
    side: 'LONG',
    entry: 1,
    exitPrice: 1.01,
    qty: 200,
    notionalInitial: 200,
    leverage: 10,
    grossUsd: 2.5,
    feesUsd: 0.5,
    netUsd: 2,
    roePct: 40,
    reason: 'TAKE PROFIT',
    openedAt: Date.now() - 3600000,
    closedAt: new Date().toISOString()
  });
  cloudClosedTrades.push({
    id: 'CLOUD-ROE-ONLY-NET-PCT-1',
    symbol: 'LINKUSDT',
    side: 'SHORT',
    leverage: 10,
    roePct: 30,
    netUsd: null,
    netPct: null,
    mfePct: 4,
    closedAt: Date.now()
  });

  const rows = api.getUnifiedPaperAccountSnapshot().closedTrades;
  const terminal = rows.find((trade) => trade.id === 'TERMINAL-NET-PCT-1');
  const cloud = rows.find((trade) => trade.id === 'CLOUD-ROE-ONLY-NET-PCT-1');

  assert.equal(terminal.netPct, 1, 'recorded USD net / initial notional takes precedence over inconsistent ROE');
  assert.equal(cloud.netUsd, null, 'ROE-only Cloud history must remain USD-unknown');
  assert.equal(cloud.netPct, 3, 'ROE-only Cloud history may be normalized to spot return using leverage');
});


test('Terminal enforces shared LONG and SHORT caps over the combined Radar + Terminal book', () => {
  const { api } = buildUnifiedAccount({
    paperConfig: { maxOpenPositions: 6, maxOpenLong: 2, maxOpenShort: 1, maxTradesShift: 10 },
    maxTradesPerDay: 10
  });
  const account = api.getUnifiedPaperAccountSnapshot();
  assert.equal(account.maxOpenLong, 2);
  assert.equal(account.maxOpenShort, 1);
  const longGuard = api.checkRiskGuards('LONG');
  assert.equal(longGuard.ok, false);
  assert.equal(longGuard.reason, 'LIMITE DE POSIÇÕES LONG DA CONTA ATINGIDO!');
  assert.equal(api.checkRiskGuards('SHORT').ok, true);
});

test('Terminal unlimited Paper mode removes direction caps only with explicit Desk opt-in', () => {
  const { api } = buildUnifiedAccount({
    paperConfig: {
      maxOpenPositions: 0, maxOpenLong: 0, maxOpenShort: 0,
      maxTradesShift: 0, allowUnlimitedPaperEntries: true
    },
    maxTradesPerDay: 10
  });
  const account = api.getUnifiedPaperAccountSnapshot();
  assert.equal(account.maxOpenLong, 0);
  assert.equal(account.maxOpenShort, 0);
  assert.equal(account.allowUnlimitedPaperEntries, true);
  assert.equal(api.checkRiskGuards('LONG').ok, true);
});

test('Cloud, Radar and Terminal share one canonical position book without a browser mirror', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  const paper = read('js/core/paperbot-telegram-live.js');
  const account = read('js/strategy/risk-guard.js');
  const panel = read('js/ui/backtest-telegram-paper.js');
  const ledger = read('js/core/paper-account-ledger.js');
  const indexApp = read('js/ui/index-app.js');

  assert.ok(indexApp.includes('window.__EQ_TERMINAL_STATE__ = state'), 'Terminal exposes its existing state for the one-time browser migration');
  assert.ok(panel.includes('root.__EQ_TERMINAL_STATE__'), 'the one-time browser migration reads the actual Terminal state');
  assert.ok(account.includes('if (canonicalLedgerReady) {'), 'migrated closed history is sourced only from canonical CLOSED positions');
  assert.ok(panel.includes("bootstrapLegacyBook('browser_v1'"), 'browser legacy records are migrated once');
  assert.ok(panel.includes("bootstrapLegacyBook('cloud_v1'"), 'Cloud legacy records are migrated once');
  assert.ok(panel.indexOf("bootstrapLegacyBook('cloud_v1'") < panel.indexOf('ledger.initializeAccount('),
    'all legacy books are imported before the canonical account balance is seeded');
  assert.ok(paper.includes("Number(canonicalBeforeReserve.account?.equityUsd) > 0"),
    'Radar blocks entries until the one canonical equity exists');
  assert.ok(read('js/ui/trade-panel.js').includes("Number(canonicalState.account?.equityUsd) > 0"),
    'Terminal blocks entries until the one canonical equity exists');
  assert.ok(panel.includes("bootstrapLegacyBook('cloud_v1'"), 'Cloud legacy records are migrated once');
  assert.ok(panel.includes('ledger.getCachedState'), 'Cloud UI reads canonical cached positions');
  assert.ok(panel.includes('function getCanonicalPaperState()'), 'the Paper UI has one canonical readiness gate');
  assert.ok(panel.includes('var canonical = getCanonicalPaperState();'), 'open and closed Paper views prefer canonical rows');
  assert.ok(panel.includes("ledger.reconcile({ browser: browserRows })"), 'browser reconciliation observes only real browser executor caches');
  assert.ok(panel.includes('getPaperLedgerConfigStatus'), 'the UI exposes a safe Cloud/browser database identity comparison');
  assert.ok(worker.includes('paperLedgerDatabaseKey'), 'Cloud publishes a non-secret Firebase/path identity');
  assert.ok(!worker.includes('ledger.saveReconciliation(paperLedgerReport)'), 'Cloud must not overwrite the browser cache reconciliation with a self-comparison');
  assert.ok(worker.includes('CANONICAL_CACHE_REBUILT'), 'Cloud reports cache rebuild status separately from browser reconciliation');
  assert.ok(panel.includes('radar.getState()'), 'reconciliation compares the actual Radar execution cache');
  assert.ok(panel.includes('root.__EQ_TERMINAL_STATE__'), 'reconciliation compares the actual Terminal execution cache');
  assert.ok(!panel.includes("fbReq('paperbot_local_open_state', 'PUT'"), 'browser no longer publishes a second open-position book');
  assert.ok(!worker.includes("fbReq('paperbot_local_open_state', 'GET')"), 'Cloud no longer depends on a browser-maintained book');
  assert.ok(worker.includes('paperMigrationsReady'), 'Cloud blocks new entries until one-time browser migration is complete');
  assert.ok(worker.includes('delete stateToSave.watching'), 'Cloud does not persist its tick cache as a second book');
  assert.ok(worker.includes('tgState.watching = nextWatching'), 'Cloud reconstructs its tick cache from canonical rows');
  assert.ok(paper.includes('await root.EncryptosUnifiedPaperEngine.reserveOpen(ledger,'), 'Radar uses the shared atomic open flow');
  assert.ok(paper.includes('await root.EncryptosUnifiedPaperEngine.commitOpen(ledger,'), 'Radar uses the shared atomic commit flow');
  assert.ok(!paper.includes('Estado do Telegram Cloud indisponível/desatualizado'), 'Radar does not use Telegram freshness as a second-book admission gate');
  assert.ok(account.includes('canonicalLedgerReady'), 'the account projection exposes canonical-ledger readiness');
  assert.ok(ledger.includes('async function bootstrapLegacyBook'), 'legacy sources are imported through idempotent one-time migrations');
});

test('Cloud no longer requires a browser-maintained Paper book while the browser is offline', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  assert.ok(!worker.includes("fbReq('paperbot_local_open_state', 'GET')"));
  assert.ok(worker.includes('paperMigrationsReady'), 'Cloud waits for the one-time canonical browser migration before new entries');
  assert.ok(worker.includes('Cloud tick manager from canonical OPEN/CLOSING rows'));
  assert.ok(worker.includes('tgState.watching = nextWatching'), 'Cloud rebuilds its in-memory manager from the ledger on each cycle');
  assert.ok(!worker.includes('localPaperStateAgeMs'));
});


test('Radar, Terminal and Cloud use the canonical atomic Paper ledger before opening and closing', () => {
  const paper = read('js/core/paperbot-telegram-live.js');
  const terminal = read('js/ui/trade-panel.js');
  const risk = read('js/strategy/risk-guard.js');
  const panel = read('js/ui/backtest-telegram-paper.js');
  const index = read('index.html');
  const cloud = read('cloud-worker/telegram-top3-notifier.js');

  assert.match(index, /paper-account-ledger\.js[\s\S]*paperbot-telegram-live\.js/,
    'browser must load the shared ledger before Paper Radar');
  assert.match(panel, /function getPaperLedger\(\)/);
  assert.match(panel, /async function reconcilePaperLedger\(force\)/);
  assert.match(terminal, /await ledger\.reserveOpen\(/);
  assert.match(terminal, /await ledger\.commitOpen\(/);
  assert.match(terminal, /source: 'PAPER_TERMINAL'/);
  assert.match(paper, /EncryptosUnifiedPaperEngine\.reserveOpen\(ledger,/);
  assert.match(paper, /EncryptosUnifiedPaperEngine\.commitOpen\(ledger,/);
  assert.match(paper, /EncryptosUnifiedPaperEngine\.commitOpen\(ledger,/);
  assert.match(paper, /await ledger\.closePosition\(/);
  assert.match(risk, /async function closePaperPosition\(/);
  assert.match(risk, /await ledger\.closePosition\(pos\.id, closeRecord\)/);
  assert.match(risk, /root\.restoreTerminalPaperPositionsFromLedger = function/);
  assert.match(panel, /await radar\.restoreCanonicalPositions\(\)/);
  assert.match(panel, /root\.restoreTerminalPaperPositionsFromLedger\(terminalRows\)/);
  assert.match(paper, /async function restoreCanonicalPositions\(\)/);
  assert.match(cloud, /UnifiedPaperEngine\.reserveOpen\(getPaperLedger\(\),/);
  assert.match(cloud, /UnifiedPaperEngine\.commitOpen\(getPaperLedger\(\),/);
  assert.match(cloud, /async function closeCanonicalCloudPosition\([\s\S]*?await ledger\.closePosition\(/);
  assert.match(cloud, /mode: 'SHADOW_ONLY'/);
});


test('Terminal close retry reuses the canonical closeRecord without crediting PnL twice', async () => {
  const { api, state, ledgerClosures } = buildUnifiedAccount();
  const original = state.openPositions[0];
  const first = await api.closePaperPosition(original, 104, 'IDEMPOTENCY TEST');
  assert.ok(first && Number.isFinite(Number(first.netUsd)));
  assert.equal(ledgerClosures.length, 1);
  const equityAfterFirstClose = state.risk.currentEquity;

  // Simulate another stale browser tab restoring its pre-close local snapshot.
  state.openPositions.push(Object.assign({}, original, { closeInProgress: false }));
  const replay = await api.closePaperPosition(state.openPositions[0], 104, 'STALE TAB RETRY');
  assert.equal(replay.id, original.id);
  assert.equal(state.risk.currentEquity, equityAfterFirstClose);
  assert.equal(state.journal.filter(record => record.id === original.id).length, 1);
  assert.equal(ledgerClosures.length, 1, 'the canonical close is written only once');
  assert.equal(state.openPositions.some(position => position.id === original.id), false);
});

test('Terminal positions recover from the canonical ledger after restart and closed PnL is applied once', () => {
  const { sandbox, state, setCanonicalAccount } = buildUnifiedAccount();
  const snapshot = {
    id: 'TERMINAL-RECOVER-1',
    source: 'PAPER_TERMINAL',
    symbol: 'ADAUSDT',
    side: 'SHORT',
    entry: 1,
    activeStop: 1.05,
    initialQty: 100,
    remQty: 100,
    marginUsd: 100,
    notional: 100,
    leverage: 1,
    openedAt: new Date(Date.now() - 60000).toISOString()
  };
  const openRow = {
    id: snapshot.id,
    symbol: snapshot.symbol,
    side: snapshot.side,
    source: 'PAPER_TERMINAL',
    status: 'OPEN',
    reservationId: 'TERM-RES-1',
    snapshot
  };
  // A pre-migration Terminal cache can contain a source-less row without an ID.
  state.openPositions = [Object.assign({}, snapshot, { id: undefined, source: undefined })];

  const restored = sandbox.restoreTerminalPaperPositionsFromLedger([openRow]);
  assert.equal(restored.restored, 1);
  assert.equal(state.openPositions.length, 1);
  assert.equal(state.openPositions[0].id, snapshot.id);

  const closeRecord = {
    id: snapshot.id,
    source: 'PAPER_TERMINAL',
    symbol: snapshot.symbol,
    side: snapshot.side,
    entry: 1,
    exitPrice: 0.97,
    qtyInitial: 100,
    grossUsd: 3,
    feesUsd: 0.2,
    netUsd: 2.8,
    reason: 'RECOVERED CLOSE'
  };
  const closedRow = Object.assign({}, openRow, { status: 'CLOSED', closeRecord });
  const equityBefore = state.risk.currentEquity;
  // The RTDB close transaction has already credited this PnL before
  // the Terminal reloads its cache.
  setCanonicalAccount(
    Number((equityBefore + 2.8).toFixed(2)),
    2.8
  );
  const recoveredClose = sandbox.restoreTerminalPaperPositionsFromLedger([closedRow]);
  assert.equal(recoveredClose.closedRecovered, 1);
  assert.equal(state.openPositions.length, 0);
  assert.equal(state.risk.currentEquity, Number((equityBefore + 2.8).toFixed(2)));
  assert.equal(state.journal.filter(row => row.id === snapshot.id).length, 1);

  sandbox.restoreTerminalPaperPositionsFromLedger([closedRow]);
  assert.equal(state.risk.currentEquity, Number((equityBefore + 2.8).toFixed(2)),
    'replaying recovery must not realize the close twice');
  assert.equal(state.journal.filter(row => row.id === snapshot.id).length, 1);
});

test('journal exposes original Paper v3 vector only when its receipt matches',()=>{
  const {api,cloudClosedTrades}=buildUnifiedAccount();
  const feature={symbol:'SKYAIUSDT',setup:'E3',tf:'5m',asOfMs:1800000000000,eventId:'test',
    schema:'PAPER_V14_USDM_VEC16_V1',vec16:Array(16).fill(.5)};
  const row={id:'PAPER_sample',symbol:feature.symbol,side:'LONG',tf:'5m',strategyKey:'E3',
    legacyPaperReceipt:{eventId:'test',decidedMs:feature.asOfMs},mlEntryV3:feature,vec16:null};
  cloudClosedTrades.push(row);
  const readRow=()=>api.getUnifiedPaperAccountSnapshot().closedTrades.find(r=>r.id===row.id);
  assert.equal(readRow().vec16.length,16);
  assert.equal(readRow().mlEntryV3.schema,feature.schema);
  row.legacyPaperReceipt.eventId='other';
  assert.equal(readRow().vec16,null);
});

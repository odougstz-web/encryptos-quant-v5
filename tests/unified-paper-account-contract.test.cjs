'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(rootDir, file), 'utf8');

function buildUnifiedAccount(cloudRecords = []) {
  const closedByRadar = [];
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
  const paperRadarApi = {
    getState: () => paperRadar,
    getConfig: () => ({ capital: 1000, maxTradesShift: 3 }),
    closePaperPosition(id, price, reason) { closedByRadar.push({ id, price, reason }); return { id }; },
    resetDailyCounters() {}
  };
  const sandbox = {
    EncryptosParts: {},
    EncryptosPaperTelegram: paperRadarApi,
    EncryptosPaperCloudLedger: {
      getRecords: () => cloudRecords,
      getStatus: () => ({ enabled: true, connected: true, recordCount: cloudRecords.length }),
      deviceId: () => 'local-device'
    },
    addEventListener(name, callback) { eventHandlers[name] = callback; },
    document: { getElementById() { return null; }, querySelectorAll() { return []; } },
    console
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('js/strategy/risk-guard.js'), sandbox, { filename: 'js/strategy/risk-guard.js' });

  const state = {
    activeTab: 'risk',
    risk: {
      startingEquity: 10000,
      currentEquity: 10000,
      tradesToday: 1,
      consecutiveLosses: 1,
      maxDailyDrawdown: 0.015,
      maxTradesPerDay: 3,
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
  return { sandbox, api, deps, state, paperRadar, closedByRadar, eventHandlers };
}

test('Radar Paper Bot and Terminal share one account snapshot without copying positions across ledgers', () => {
  const { api, state, paperRadar } = buildUnifiedAccount();
  const account = api.getUnifiedPaperAccountSnapshot();

  assert.equal(account.equity, 10008, 'the Radar ledger contributes only its realized delta to the main account');
  assert.equal(account.tradesToday, 3, 'daily trade count is shared');
  assert.equal(account.maxTradesPerDay, 0, 'Paper testing has no daily trade-count cap');
  assert.equal(account.openPositions.length, 2, 'both engines appear in the same open-position view');
  assert.equal(account.openPositions[0].source, 'PAPER_TERMINAL');
  assert.equal(account.openPositions[1].source, 'PAPER_RADAR');
  assert.equal(state.openPositions.length, 1, 'Terminal keeps its own open ledger');
  assert.equal(paperRadar.openPositions.length, 1, 'Radar keeps its own open ledger');
  assert.ok(account.openPositions.every((position) => position.pnlReady), 'complete positions must have a valid live PnL');
  assert.ok(account.totalEquity > account.equity, 'open PnL is included in total account equity');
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
  assert.ok(Math.abs(account.unrealizedPnl - (expectedRemainingPnl + account.openPositions.find((p) => p.source === 'PAPER_TERMINAL').pnlUsd)) < 0.000001,
    'the account adds only remaining Radar PnL because partial PnL is already in Radar equity');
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

test('a unified close dispatches Radar positions to Radar and Terminal positions to Terminal', () => {
  const { sandbox, api, state, closedByRadar } = buildUnifiedAccount();
  sandbox.closeUnifiedPaperPosition('RADAR-OPEN-1', 'PAPER_RADAR');
  assert.equal(closedByRadar.length, 1);
  assert.equal(closedByRadar[0].id, 'RADAR-OPEN-1');
  assert.equal(state.openPositions.length, 1, 'closing Radar must not modify Terminal positions');

  sandbox.closeUnifiedPaperPosition('TERMINAL-OPEN-1', 'PAPER_TERMINAL');
  assert.equal(state.openPositions.length, 0, 'Terminal close is routed to its own state and ledger');
  assert.equal(state.journal.length, 3);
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
  assert.ok(paperSource.includes("realizePartial(pos, 'LIQ1'"));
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


test('cloud Paper ledger adds remote open/closed trades while deduplicating local mirrors', () => {
  const today = new Date().toISOString();
  const remoteRecords = [
    {
      schemaVersion: 1,
      id: 'REMOTE-OPEN-1',
      status: 'OPEN',
      source: 'PAPER_RADAR',
      ownerDeviceId: 'phone-device',
      payload: {
        id: 'REMOTE-OPEN-1',
        symbol: 'XRPUSDT',
        side: 'LONG',
        tf: '5m',
        entry: 0.5,
        lastPrice: 0.51,
        qtyInitial: 100,
        qtyOpen: 100,
        notionalInitial: 50,
        marginUsd: 5,
        leverage: 10,
        openedAt: Date.now()
      }
    },
    {
      schemaVersion: 1,
      id: 'REMOTE-CLOSED-1',
      status: 'CLOSED',
      source: 'PAPER_TERMINAL',
      ownerDeviceId: 'phone-device',
      payload: {
        id: 'REMOTE-CLOSED-1',
        symbol: 'ADAUSDT',
        side: 'LONG',
        entry: 0.4,
        exitPrice: 0.42,
        qty: 100,
        netUsd: 7,
        grossUsd: 7.2,
        feesUsd: 0.2,
        marginUsd: 4,
        leverage: 10,
        openedAt: today,
        closedAt: today,
        reason: 'Manual'
      }
    },
    {
      schemaVersion: 1,
      id: 'RADAR-CLOSED-1',
      status: 'CLOSED',
      source: 'PAPER_RADAR',
      ownerDeviceId: 'local-device',
      payload: {
        id: 'RADAR-CLOSED-1',
        symbol: 'FRAXUSDT',
        side: 'LONG',
        entry: 0.22,
        exit: 0.25,
        netUsd: 29.43,
        closedAt: Date.now()
      }
    }
  ];
  const { api } = buildUnifiedAccount(remoteRecords);
  const account = api.getUnifiedPaperAccountSnapshot();

  assert.equal(account.openPositions.length, 3);
  assert.equal(account.openPositions.filter(position => position.id === 'REMOTE-OPEN-1').length, 1);
  assert.equal(account.openPositions.find(position => position.id === 'REMOTE-OPEN-1').source, 'PAPER_CLOUD');
  assert.equal(account.closedTrades.filter(trade => trade.id === 'REMOTE-CLOSED-1').length, 1);
  assert.equal(account.closedTrades.filter(trade => trade.id === 'RADAR-CLOSED-1').length, 1);
  assert.equal(account.cloudRealizedDelta, 7);
  assert.equal(account.equity, 10015);
  assert.ok(account.totalEquity > account.equity);
  assert.equal(account.closedCount, 3);
});

test('unified account preserves unavailable measurements and rolls stale Radar counters forward', () => {
  const source = read('js/strategy/risk-guard.js');
  assert.ok(source.includes("if (value === null || value === undefined || value === '') return '—';"));
  assert.ok(source.includes('const radarDayIsCurrent = !ptgState || !ptgState.dayKey || ptgState.dayKey === todayKey;'));
  assert.ok(source.includes('const dailyStartEquity = Math.max(1, terminalStart + (telegramDayStart - telegramInitial));'));
  assert.ok(source.includes('account.pauseUntilTs > Date.now()'));
  assert.ok(source.includes('data-paper-trade-id'));
  assert.ok(source.includes('expandedTradeIds.has(row.getAttribute'));
});

test('Radar full closes record all initial quantity and never invent legacy gross or fees', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.ok(source.includes('qtyClosed: initialQty'));
  assert.ok(source.includes('qtyRemaining: 0'));
  assert.ok(source.includes('const hasPriorGross ='));
  assert.ok(source.includes('const hasPriorFees ='));
  assert.ok(source.includes('const hasPriorFees ='));
});

test('Paper Terminal sizing returns finite effective leverage to its persisted position', () => {
  const source = read('js/ui/trade-panel.js');
  assert.ok(source.includes('rr1, rr2, effLev }'));
  assert.ok(source.includes('leverage: calc.effLev'));
  assert.ok(source.includes('marginUsd: calc.notional / Math.max(1, calc.effLev)'));
});


test('Telegram Cloud watcher/history joins the operational account and preserves entry/exit evidence', () => {
  const riskSource = read('js/strategy/risk-guard.js');
  const paperUiSource = read('js/ui/backtest-telegram-paper.js');

  assert.ok(riskSource.includes('root.EncryptosBacktestTelegramPaper'));
  assert.ok(riskSource.includes('getCloudOpenTrades'));
  assert.ok(riskSource.includes('getCloudClosedTrades'));
  assert.ok(riskSource.includes("source: 'PAPER_TELEGRAM_CLOUD'"));
  assert.ok(riskSource.includes('requestCloudCloseById(id)'));
  assert.ok(riskSource.includes("filter === 'cloud'"));
  assert.ok(riskSource.includes("normalizeClosedTrade({"));
  assert.ok(paperUiSource.includes('unrealizedPnlUsd'));
  assert.ok(paperUiSource.includes('triggerEvidence'));
  assert.ok(paperUiSource.includes('agentAudit'));
  assert.ok(paperUiSource.includes('accountingAudit'));
  assert.ok(paperUiSource.includes('📥 Evidência completa da entrada'));
  assert.ok(paperUiSource.includes('🧠 Votos dos 12 agentes A1–A12'));
  assert.ok(paperUiSource.includes('📤 Evidência completa da saída'));
});

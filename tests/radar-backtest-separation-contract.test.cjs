'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const scriptRefs = (html) => [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1].split(/[?#]/, 1)[0]);

test('the operational Radar/Paper Bot widget is loaded only by the main dashboard', () => {
  const index = read('index.html'), backtest = read('backtest.html');
  const widgetPath = './js/ui/backtest-telegram-paper.js';
  assert.equal(scriptRefs(index).filter((src) => src === widgetPath).length, 1);
  assert.equal(scriptRefs(backtest).filter((src) => src === widgetPath).length, 0);
  assert.match(index, /id="view-risk"/);
  assert.doesNotMatch(backtest, /eq-tgp-widget-root|btn-modal-send-order/);
});

test('Backtest retains simulation modules but has no Paper Bot order-dispatch path', () => {
  const backtest = read('backtest.html'), app = read('js/ui/backtest-app.js');
  const audit = read('js/ui/backtest-audit.js'), events = read('js/ui/backtest-events.js');
  const results = read('js/ui/backtest-results-2.js');
  for (const module of ['./js/strategy/backtest-engine.js','./js/ui/backtest-results-1.js','./js/ui/backtest-results-2.js','./js/ui/backtest-audit.js','./js/ui/backtest-app.js']) {
    assert.ok(scriptRefs(backtest).includes(module), 'Missing Backtest module: ' + module);
  }
  for (const source of [app, audit, events, results]) assert.doesNotMatch(source, /sendOrderToPaperBotBridge|data-paper-sym|btn-modal-send-order|calculateDeterministicOrder/);
  assert.match(results, /data-audit-sym/);
  assert.match(results, /data-dna-sym/);
  assert.match(results, /data-pin-sym/);
});

test('the operational widget mounts only inside the Risk view and opens on current positions', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  assert.match(source, /document\.getElementById\('view-risk'\)/);
  assert.doesNotMatch(source, /scanner-basket-section|scanner-basket-pills|bt-telegram-paper-host.*main/i);
  assert.match(source, /activeTab: 'paper'/);
  assert.match(source, /eq-tgp-performance-dashboard/);
  assert.match(source, /eq5:paperbot-account-updated/);
});

test('P&L calculations use only known net closed trades and calculate drawdown chronologically', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  const sandbox = {
    getUnifiedPaperAccountSnapshot() { return {
      closedCount: 4,
      closedTrades: [
        { id: 'R-1', source: 'PAPER_RADAR', netUsd: 30, closedAtMs: 1000 },
        { id: 'T-1', source: 'PAPER_TERMINAL', netUsd: -10, closedAtMs: 2000 },
        { id: 'T-2', source: 'PAPER_TERMINAL', netUsd: 5, closedAtMs: 3000 },
        { id: 'LEGACY-UNKNOWN', source: 'PAPER_RADAR', netUsd: null, closedAtMs: 4000 }
      ],
      openPositions: [{ pnlReady: true }, { pnlReady: true }],
      unrealizedPnl: 4.5, totalEquity: 10029.5, dailyPnl: 5.25, dailyPnlPct: 0.0525
    }; }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'js/ui/backtest-telegram-paper.js' });
  const s = sandbox.EncryptosBacktestTelegramPaper.getAccountPerformanceStats();
  assert.equal(s.closedCount, 3);
  assert.equal(s.unknownClosedCount, 1);
  assert.equal(s.netClosedUsd, 25);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1);
  assert.ok(Math.abs(s.winRate - (2 / 3) * 100) < 1e-9);
  assert.equal(s.profitFactor, 3.5);
  assert.equal(s.avgWinUsd, 17.5);
  assert.equal(s.avgLossUsd, -10);
  assert.equal(s.maxDrawdownUsd, -10);
  assert.equal(s.unrealizedPnlUsd, 4.5);
  assert.equal(s.openCount, 2);
  assert.equal(s.radarNetClosedUsd, 30);
  assert.equal(s.terminalNetClosedUsd, -5);
});

test('open P&L stays unavailable when any live position lacks a valid mark', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  const sandbox = {
    getUnifiedPaperAccountSnapshot() { return {
      closedCount: 0, closedTrades: [], openPositions: [{ pnlReady: true }, { pnlReady: false }],
      unrealizedPnl: 0, totalEquity: 1000, dailyPnl: 0, dailyPnlPct: 0
    }; }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'js/ui/backtest-telegram-paper.js' });
  const s = sandbox.EncryptosBacktestTelegramPaper.getAccountPerformanceStats();
  assert.equal(s.unrealizedPnlUsd, null);
  assert.equal(s.netClosedUsd, null);
  assert.equal(s.winRate, null);
  assert.equal(s.profitFactor, null);
});


test('Paper Bot account events refresh the complete Radar/Paper widget, not only performance cards', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  assert.match(source, /accountViewRefreshTimer/);
  assert.match(source, /refreshPerformanceDashboard\(\);\s*if \(accountViewRefreshTimer !== null\) return;/);
  assert.match(source, /accountViewRefreshTimer = setTimeout\(function \(\) \{\s*accountViewRefreshTimer = null;[\s\S]{0,180}renderWidget\(\);/);
  assert.match(source, /eq5:paperbot-account-updated/);
  assert.match(source, /eq5:paperbot-opened/);
  assert.match(source, /eq5:paperbot-closed/);
});


test('Paper Terminal widget reads the current in-memory open and closed ledgers before localStorage fallbacks', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  const terminalState = {
    openPositions: [{
      id: 'TERMINAL-LIVE-1', symbol: 'ETHUSDT', side: 'LONG', tf: '5m',
      entry: 100, lastPrice: 104, activeStop: 101, target1: 103, target2: 110,
      initialQty: 2, remQty: 1.5, leverage: 2, openedAt: new Date().toISOString(),
      maxFavorablePct: 4, maxAdversePct: 0.2, partials: []
    }],
    journal: [{
      id: 'TERMINAL-CLOSED-LIVE-1', symbol: 'SOLUSDT', side: 'LONG', tf: '15m',
      entry: 20, exitPrice: 22, qty: 2, leverage: 2, netUsd: 3.5,
      roePct: 35, reason: 'TAKE PROFIT', closedAt: new Date().toISOString()
    }]
  };
  const sandbox = {
    __EQ_TERMINAL_STATE__: terminalState,
    localStorage: { getItem() { return null; }, setItem() {} }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'js/ui/backtest-telegram-paper.js' });
  const api = sandbox.EncryptosBacktestTelegramPaper;
  const opened = api.getLocalOpenTrades();
  const closed = api.getClosedTradesUnified();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].uid, 'TERMINAL-LIVE-1');
  assert.equal(opened[0].origin, 'LOCAL_OPEN');
  assert.equal(opened[0].exit, 104);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].uid, 'TERMINAL-CLOSED-LIVE-1');
  assert.equal(closed[0].origin, 'LOCAL_CLOSED');
});

test('Terminal lifecycle publishes the same account events consumed by the Paper Trade widget', () => {
  const openSource = read('js/ui/trade-panel.js');
  const closeSource = read('js/strategy/risk-guard.js');
  const liveSource = read('js/market/live-stream.js');
  assert.match(openSource, /eq5:paperbot-opened/);
  assert.match(openSource, /eq5:paperbot-account-updated/);
  assert.match(closeSource, /eq5:paperbot-closed/);
  assert.match(closeSource, /eq5:paperbot-account-updated/);
  assert.match(liveSource, /source: 'PAPER_TERMINAL', symbol: sym, price: price/);
});

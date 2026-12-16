'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Backtest retries candle history across futures, spot and Binance Vision sources', () => {
  const runner = read('js/strategy/backtest-runner.js');
  const format = read('js/ui/backtest-format.js');
  assert.match(runner, /fetchKlinesWithFallback/);
  assert.match(runner, /fapi\.binance\.com\/fapi\/v1\/klines/);
  assert.match(runner, /api\.binance\.com\/api\/v3\/klines/);
  assert.match(runner, /data-api\.binance\.vision\/api\/v3\/klines/);
  assert.match(runner, /marketDataSource:\s*marketData\.source/);
  assert.match(format, /AbortController/);
  assert.match(format, /abort\(\), 12000/);
});

test('Backtest reports failed symbols and preserves the reason instead of swallowing errors', () => {
  const runner = read('js/strategy/backtest-runner.js');
  const app = read('js/ui/backtest-app.js');
  const html = read('backtest.html');
  assert.match(app, /failedSymbols:\s*\[\]/);
  assert.match(runner, /failedSymbols\.push\(\{\s*symbol:\s*result\.symbol,\s*reason:\s*result\.error/);
  assert.match(runner, /batch-error-summary/);
  assert.match(runner, /Candles indisponíveis/);
  assert.doesNotMatch(runner, /\.catch\(\(\) => null\)/);
  assert.match(html, /id="batch-error-summary"/);
});

test('new Backtest runs clear stale KPI and result output before requesting new history', () => {
  const runner = read('js/strategy/backtest-runner.js');
  const kpis = read('js/ui/backtest-results-1.js');
  const resetAt = runner.indexOf('STATE.results = [];');
  const kpiRefreshAt = runner.indexOf('__eqDeps.renderBatchKpis)();', resetAt);
  const curveRefreshAt = runner.indexOf('__eqDeps.renderEquityCurveCanvas)();', kpiRefreshAt);
  const resultsRefreshAt = runner.indexOf('__eqDeps.renderResultsViews)();', curveRefreshAt);
  assert.ok(resetAt >= 0 && kpiRefreshAt > resetAt && curveRefreshAt > kpiRefreshAt && resultsRefreshAt > curveRefreshAt,
    'the new run must clear the account KPIs, curve and results list after resetting the result state');
  assert.match(kpis, /if \(!list\.length\) \{[\s\S]{0,1400}kpi-net-sum/);
  assert.match(kpis, /0 moedas analisadas/);
});

test('Backtest result cards identify the candle source used for each asset', () => {
  const source = read('js/ui/backtest-results-2.js');
  assert.equal((source.match(/Fonte: /g) || []).length, 2);
  assert.match(source, /r\.marketDataSource \|\| '—'/);
});

test('Signal Database merges Paper Radar and Paper Terminal journals and parses ISO timestamps', () => {
  const source = read('signals-db.html');
  assert.match(source, /for \(const ledgerKey of \[KEYS\.PAPER_LIVE, KEYS\.PAPER_LEG\]\)/);
  assert.match(source, /const toTimestampSec = \(value\) =>/);
  assert.match(source, /Date\.parse\(String\(value\)\)/);
  assert.match(source, /paperJournalById = new Map\(\)/);
  assert.match(source, /sourceLabel: isRadar \? '🛡️ Paper Bot Radar' : '🧪 Paper Terminal'/);
  assert.match(source, /localPaperTradeId\(j, ledgerKey\)/);
});

test('Signal Database purge removes local trade samples from both ledgers so they cannot reappear', () => {
  const source = read('signals-db.html');
  assert.match(source, /for \(const ledgerKey of \[KEYS\.PAPER_LIVE, KEYS\.PAPER_LEG\]\) \{[\s\S]{0,350}paperLedger\.journal = paperLedger\.journal\.filter/);
  assert.match(source, /lsSet\(ledgerKey, paperLedger\)/);
});

test('Mobile Lab IA keeps the selected Backtest or Signal Database subtab across shell reloads', () => {
  const mobile = read('mobile.html');
  assert.match(mobile, /LS_LAB_SUB_TAB_KEY = 'eq_mobile_lab_sub_tab_v1'/);
  assert.match(mobile, /lsSet\(LS_LAB_SUB_TAB_KEY, state\.labSubTab\)/);
  assert.match(mobile, /savedLabSubTab = lsGet\(LS_LAB_SUB_TAB_KEY, 'lab_bt'\)/);
  assert.match(mobile, /state\.labSubTab = savedLabSubTab/);
  assert.match(mobile, /lab_bt:\s*\{[\s\S]{0,250}src:\s*'\.\/backtest\.html'/);
  assert.match(mobile, /lab_db:\s*\{[\s\S]{0,250}src:\s*'\.\/signals-db\.html'/);
});

test('Legacy mobile links continue mapping Backtest and Signals to their Lab destinations', () => {
  const mobile = read('mobile.html');
  assert.match(mobile, /if \(t === 'signals'\) return \{ tab: 'lab', sub: 'lab_db' \}/);
  assert.match(mobile, /if \(t === 'backtest' \|\| t === 'lab'\) return \{ tab: 'lab', sub: 'lab_bt' \}/);
});

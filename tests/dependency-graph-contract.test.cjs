'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pages = ['index.html', 'desk.html', 'mobile.html', 'chart.html', 'backtest.html', 'signals-db.html'];
const legacyBacktestFiles = [
  'js/core/backtest-legacy-cloud.js',
  'js/core/backtest-legacy-data-1.js',
  'js/core/backtest-legacy-data-2.js',
  'js/market/backtest-legacy-market.js',
  'js/strategy/backtest-legacy-runner-1.js',
  'js/strategy/backtest-legacy-runner-2.js',
  'js/ui/backtest-legacy-app.js',
  'js/ui/backtest-legacy-audit.js',
  'js/ui/backtest-legacy-events.js',
  'js/ui/backtest-legacy-format.js',
  'js/ui/backtest-legacy-results-1.js',
  'js/ui/backtest-legacy-results-2.js',
  'js/ui/backtest-legacy-scanner.js'
];

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const scriptRefs = (html) => [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)]
  .map((match) => match[1].split(/[?#]/, 1)[0]);

const stylesheetRefs = (html) => [...html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+\.css(?:\?[^"']*)?)["']/gi)]
  .map((match) => match[1].split(/[?#]/, 1)[0]);

test('all local script references on the six main pages resolve and are unique', () => {
  for (const page of pages) {
    const refs = scriptRefs(read(page)).filter((src) => !/^(?:https?:)?\/\//i.test(src) && !/^(?:data:|blob:)/i.test(src));
    assert.equal(refs.length, new Set(refs).size, page + ' must not load a local script twice');
    for (const src of refs) {
      const resolved = path.resolve(root, src);
      assert.ok(resolved.startsWith(root + path.sep), page + ' script path must stay inside the repository');
      assert.ok(fs.existsSync(resolved), page + ' points to a missing local script: ' + src);
    }
  }
});

test('Backtest loads one complete modern module stack in dependency order', () => {
  const html = read('backtest.html');
  const refs = scriptRefs(html);
  const expected = [
    './js/strategy/backtest-engine.js',
    './js/ui/backtest-format.js',
    './js/core/backtest-data.js',
    './js/ui/backtest-scanner.js',
    './js/market/backtest-market.js',
    './js/strategy/backtest-runner.js',
    './js/ui/backtest-results-1.js',
    './js/ui/backtest-results-2.js',
    './js/ui/backtest-audit.js',
    './js/core/backtest-cloud.js',
    './js/ui/backtest-events.js',
    './js/ui/backtest-app.js',
    './js/strategy/backtest-reality-validator.js'
  ];
  let previous = -1;
  for (const required of expected) {
    const index = refs.indexOf(required);
    assert.ok(index > previous, 'Missing or reordered Backtest module: ' + required);
    previous = index;
  }
  assert.ok(!refs.some((src) => /backtest-legacy/i.test(src)), 'Backtest must not load the retired legacy stack');
  assert.ok(!html.includes('backtestLegacy'), 'Backtest page must not invoke the retired legacy module API');
});

test('retired Backtest modules have no remaining JavaScript entry or namespace references', () => {
  for (const file of legacyBacktestFiles) {
    assert.equal(fs.existsSync(path.join(root, file)), false, 'Retired module still exists: ' + file);
  }
  const jsRoot = path.join(root, 'js');
  const stack = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(?:js|mjs|cjs)$/i.test(entry.name)) stack.push(full);
    }
  }
  walk(jsRoot);
  for (const file of stack) {
    const source = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /backtestLegacy(?:Cloud|Data1|Data2|Market|Runner1|Runner2|App|Audit|Events|Format|Results1|Results2|Scanner)/,
      path.relative(root, file) + ' still references the retired module namespace');
  }
});

test('the current dynamic Supabase trainer path resolves and the dangerous one-shot sync script is gone', () => {
  const engine = read('js/strategy/backtest-engine.js');
  const dynamicPaths = [...engine.matchAll(/loadOnce\(\s*['"][^'"]+['"]\s*,\s*['"]([^'"]+)['"]\s*\)/g)]
    .map((match) => match[1].split(/[?#]/, 1)[0]);
  assert.ok(dynamicPaths.length >= 3, 'Expected the Backtest engine cloud/ML dynamic loaders');
  for (const src of dynamicPaths) {
    const resolved = path.resolve(root, src);
    assert.ok(fs.existsSync(resolved), 'Backtest engine dynamically loads a missing file: ' + src);
  }
  assert.ok(dynamicPaths.includes('./js/ml/supabase-wyckoff-trainer.js'));
  assert.equal(fs.existsSync(path.join(root, 'sync.js')), false, 'Unsafe self-deleting direct-to-main sync script must not return');
});

test('the separate ESM app entry remains intact and its module dependencies exist', () => {
  const app = read('app.js');
  assert.match(app, /import\s+['"]\.\/js\/ui\/modular-app\.js['"]/);
  for (const file of [
    'js/ui/modular-app.js',
    'js/core/ingest-bridge.js',
    'js/market/btc-liquidity.js',
    'js/strategy/wyckoff-scanner.js',
    'js/strategy/risk-journal.js'
  ]) {
    assert.ok(fs.existsSync(path.join(root, file)), 'Retained ESM graph dependency is missing: ' + file);
  }
});


test('all local stylesheet references resolve and are unique', () => {
  for (const page of pages) {
    const refs = stylesheetRefs(read(page)).filter((src) => !/^(?:https?:)?\/\//i.test(src) && !/^(?:data:|blob:)/i.test(src));
    assert.equal(refs.length, new Set(refs).size, page + ' must not load a local stylesheet twice');
    for (const src of refs) {
      const resolved = path.resolve(root, src);
      assert.ok(resolved.startsWith(root + path.sep), page + ' stylesheet path must stay inside the repository');
      assert.ok(fs.existsSync(resolved), page + ' points to a missing local stylesheet: ' + src);
    }
  }
  assert.equal(fs.existsSync(path.join(root, 'css/backtest.css')), false);
  assert.equal(fs.existsSync(path.join(root, 'css/backtest-legacy.css')), false);
});


test('Backtest loads the institutional Quant reality validator after the complete engine and UI', () => {
  const html = read('backtest.html');
  const refs = scriptRefs(html);
  const app = refs.indexOf('./js/ui/backtest-app.js');
  const validator = refs.indexOf('./js/strategy/backtest-reality-validator.js');
  assert.ok(validator > app, 'Quant reality validator must load after the Backtest app and engine stack');
  assert.equal(refs.filter((src) => src === './js/strategy/backtest-reality-validator.js').length, 1);
  assert.match(read('js/strategy/backtest-reality-validator.js'), /btn-quant-reality-check/);
  assert.match(read('js/strategy/backtest-reality-validator.js'), /runFiveInstitutionalTests/);
});


test('the canonical Paper ledger loads before browser Paper executors', () => {
  const html = read('index.html');
  const refs = scriptRefs(html);
  const execution = refs.indexOf('./js/strategy/paper-execution.js');
  const unified = refs.indexOf('./js/strategy/unified-paper-engine.js');
  const ledger = refs.indexOf('./js/core/paper-account-ledger.js');
  const radar = refs.indexOf('./js/core/paperbot-telegram-live.js');
  const panel = refs.indexOf('./js/ui/backtest-telegram-paper.js');
  assert.ok(execution >= 0, 'Index must load the base Paper execution transitions');
  assert.ok(unified > execution, 'Unified Paper engine must load after the base execution transitions');
  assert.ok(ledger > unified, 'Canonical ledger must load after the shared engine core');
  assert.ok(radar > ledger, 'Paper Radar must load after the canonical ledger');
  assert.ok(panel > ledger, 'Paper account panel must load after the canonical ledger');
  assert.equal(refs.filter((src) => src === './js/strategy/unified-paper-engine.js').length, 1,
    'Unified Paper engine must not be loaded twice');
  assert.equal(refs.filter((src) => src === './js/core/paper-account-ledger.js').length, 1,
    'Canonical ledger must not be loaded twice');
  assert.ok(fs.existsSync(path.join(root, 'js/core/paper-account-ledger.js')));
  const indexApp = read('js/ui/index-app.js');
  assert.ok(indexApp.includes('window.__EQ_TERMINAL_STATE__ = state'),
    'index app must expose the live Terminal state before the Paper panel migrates it');

  const chartHtml = read('chart.html');
  assert.match(chartHtml, /paper-account-ledger\.js\?v=5\.2\.0/,
    'Chart page must not keep an older cached Paper ledger implementation');
  const chartRefs = scriptRefs(chartHtml);
  const chartExecution = chartRefs.indexOf('./js/strategy/paper-execution.js');
  const chartUnified = chartRefs.indexOf('./js/strategy/unified-paper-engine.js');
  const chartLedger = chartRefs.indexOf('./js/core/paper-account-ledger.js');
  const chartRadar = chartRefs.indexOf('./js/core/paperbot-telegram-live.js');
  assert.ok(chartExecution >= 0 && chartUnified > chartExecution && chartLedger > chartUnified && chartRadar > chartLedger,
    'standalone Chart must load the Paper ledger before its Radar bot');
});

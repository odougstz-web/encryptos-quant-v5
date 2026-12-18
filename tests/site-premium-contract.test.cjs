const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pages = ['index.html', 'desk.html', 'mobile.html', 'chart.html', 'backtest.html', 'signals-db.html'];

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

test('all main routes load the shared premium design system', () => {
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /<body[^>]*class=["'][^"']*\beq-premium\b/i, page + ' must opt into the shared theme');
    assert.match(html, /css\/site-premium\.css(?:\?v=[^"']*)?["']/i, page + ' must load the shared theme');
  }
});

test('browser zoom remains available on every main route', () => {
  for (const page of pages) {
    const html = read(page);
    const viewport = html.match(/<meta\s+name=["']viewport["'][^>]*>/i);
    assert.ok(viewport, page + ' must declare viewport');
    assert.doesNotMatch(viewport[0], /maximum-scale\s*=\s*1|user-scalable\s*=\s*no/i, page + ' must not block pinch zoom');
  }
});

test('Backtest and Signals reuse the canonical semantic theme', () => {
  for (const page of ['backtest.html', 'signals-db.html']) {
    const html = read(page);
    assert.match(html, /css\/theme-carbon\.css/i, page + ' must use shared semantic styles');
    assert.match(html, /css\/layout-mobile-pc\.css/i, page + ' must use shared responsive helpers');
  }
  const backtest = read('backtest.html');
  assert.doesNotMatch(backtest, /css\/backtest(?:-legacy)?\.css/i);
  assert.equal(fs.existsSync(path.join(root, 'css/backtest.css')), false);
  assert.equal(fs.existsSync(path.join(root, 'css/backtest-legacy.css')), false);
  const signals = read('signals-db.html');
  assert.doesNotMatch(signals, /\.badge-great\s*\{|\.sem-great\s*\{|--sem-great\s*:/i);
});

test('Desk has one source of root color tokens and uses the Carbon/Cyan accent system', () => {
  const desk = read('desk.html');
  const rootBlocks = desk.match(/:root\s*\{/g) || [];
  assert.equal(rootBlocks.length, 1, 'Desk must not redefine root tokens in multiple visual refinement blocks');
  const css = read('css/site-premium.css');
  assert.match(css, /--eq-cyan:\s*#38bdf8/i);
  assert.match(css, /body\.eq-premium\.mode-cockpit \.top-header/i);
  assert.match(css, /body\.eq-premium\.mode-cockpit \.avatar/i);
});

test('main route IDs are unique and the core trading scripts remain loaded', () => {
  for (const page of pages) {
    const html = read(page);
    const ids = [...html.matchAll(/\bid=["']([^"']+)["']/gi)].map((m) => m[1]);
    assert.equal(ids.length, new Set(ids).size, page + ' must not contain duplicate DOM IDs');
  }
  for (const page of ['index.html', 'desk.html', 'chart.html', 'backtest.html']) {
    const html = read(page);
    assert.match(html, /js\/market\/market-feeds\.js/i, page + ' must retain market feeds');
    assert.match(html, /js\/strategy\/backtest-engine\.js/i, page + ' must retain the strategy/backtest engine');
  }
});


test('advanced controls use closed-by-default progressive disclosure', () => {
  const expectations = [
    ['index.html', /<details class="eq-disclosure">[\s\S]*?data-filter="hf"/, 'scanner quick filters'],
    ['desk.html', /<details class="eq-disclosure">[\s\S]*?id="cScL"/, 'advanced Desk scoring thresholds'],
    ['backtest.html', /<details class="eq-disclosure">[\s\S]*?id="sel-limit"/, 'advanced backtest settings'],
    ['signals-db.html', /<details class="eq-disclosure">[\s\S]*?id="sel-storage-policy"/, 'advanced curation policy'],
    ['signals-db.html', /<details class="eq-disclosure">[\s\S]*?id="flt-source"/, 'advanced signal filters']
  ];
  for (const [page, pattern, label] of expectations) {
    const html = read(page);
    assert.match(html, pattern, page + ' must expose ' + label + ' in a disclosure group');
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/i, page + ' disclosures must be collapsed by default');
  }
});

test('progressive disclosure preserves the original operational control IDs', () => {
  const expected = {
    'index.html': ['scannerSearchInput', 'scannerSortSelect'],
    'desk.html': ['cScL', 'cScS', 'cOi', 'cTak'],
    'backtest.html': ['sel-limit', 'sel-surf-lock', 'sel-concurrency'],
    'signals-db.html': ['sel-storage-policy', 'sel-min-mfe', 'btn-reset-tombstones', 'flt-source', 'flt-outcome', 'flt-vec16']
  };
  for (const [page, ids] of Object.entries(expected)) {
    const html = read(page);
    for (const id of ids) assert.match(html, new RegExp("\\bid=[\"']" + id + "[\"']"), page + ' must preserve #' + id);
  }
});

test('Chart sidebar keeps all six existing tabs and groups them by purpose', () => {
  const chart = read('chart.html');
  for (const tab of ['ai', 'chat', 'ml', 'walls', 'signals', 'watchlist']) {
    assert.match(chart, new RegExp("data-side-tab=[\"']" + tab + "[\"']"));
  }
  assert.match(chart, /eq-sidebar-group-label">INTEL/);
  assert.match(chart, /eq-sidebar-group-label">MERCADO/);
});

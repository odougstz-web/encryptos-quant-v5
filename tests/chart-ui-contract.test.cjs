'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const requiredIds = [
  "toast-wrap",
  "ml-workspace-modal",
  "ml-ws-title",
  "btn-ml-mine-chart",
  "btn-ml-train-now",
  "btn-ml-export-csv",
  "btn-ml-export-json",
  "btn-close-ml-ws",
  "ml-ws-body",
  "eassets-paste-modal",
  "btn-close-eassets-modal",
  "eassets-paste-input",
  "btn-apply-eassets-json",
  "sidebar-backdrop",
  "app-header",
  "sym-form",
  "sym-input",
  "hdr-price",
  "hdr-chg",
  "hdr-btc-badge",
  "hdr-cg-badge",
  "hdr-engine-badge",
  "btn-run-ai",
  "btn-open-ai-chat",
  "btn-open-ml-tab",
  "btn-cloud-sync",
  "btn-auto-pull-tl",
  "tl-count-badge",
  "btn-open-eassets-paste",
  "eassets-count-badge",
  "btn-toggle-ind-drawer",
  "btn-zen-mode",
  "btn-refresh",
  "btn-toggle-sidebar",
  "toolbar-row",
  "tf-bar",
  "btn-ind-ai",
  "btn-ind-flip",
  "btn-ind-wyckoff",
  "btn-ind-liq",
  "btn-ind-ema",
  "btn-ind-flow",
  "btn-auto-snap",
  "sel-min-wall",
  "btn-zoom-in",
  "btn-zoom-out",
  "btn-zoom-reset",
  "eassets-drawer",
  "btn-toggle-subpanes",
  "btn-toggle-glue",
  "btn-toggle-hud",
  "eassets-toggles-bar",
  "chart-stage",
  "tv-ohlc-legend",
  "leg-sym",
  "leg-ohlc",
  "leg-o",
  "leg-h",
  "leg-l",
  "leg-c",
  "leg-ema",
  "eassets-chart-hud",
  "chart-loading-pill",
  "ai-verdict-pill",
  "tv-chart-mount",
  "heatmap-overlay-canvas",
  "eassets-subpanes-wrap",
  "flow-panel-wrap",
  "btn-collapse-flow",
  "flow-collapse-icon",
  "flow-diagnosis",
  "flow-canvas-box",
  "flow-canvas",
  "right-sidebar",
  "btn-expand-sidebar-mobile",
  "btn-close-sidebar",
  "side-panel-ai",
  "side-panel-chat",
  "side-panel-ml",
  "side-panel-walls",
  "side-panel-signals",
  "side-panel-watchlist",
  "mobile-bottom-dock"
];

test('chart page preserves existing DOM IDs and exposes a connection status', () => {
  const html = read('chart.html');
  const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]));
  for (const id of requiredIds) assert.ok(ids.has(id), 'Missing existing chart DOM id: ' + id);
  assert.ok(ids.has('chart-connection-status'));
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/);
  assert.match(html, /aria-label="Símbolo do ativo"/);
});

test('chart script stack keeps Lightweight Charts and core data modules in order', () => {
  const html = read('chart.html');
  const ordered = [
    'lightweight-charts@4.2.0',
    './js/core/cloud-sync.js',
    './js/ui/chart-setup.js',
    './js/market/chart-data.js',
    './js/market/chart-live.js',
    './js/ui/chart-events-1.js',
    './js/ui/chart-events-2.js',
    './js/ui/chart-app.js'
  ];
  let lastIndex = -1;
  for (const token of ordered) {
    const index = html.indexOf(token);
    assert.ok(index > lastIndex, 'Missing or reordered chart script: ' + token);
    lastIndex = index;
  }
});

test('chart visual layer covers mobile, tablet, desktop and reduced motion', () => {
  const css = read('css/chart.css');
  assert.match(css, /@media \(max-width:639px\)/);
  assert.match(css, /@media \(max-width:380px\)/);
  assert.match(css, /@media \(min-width:640px\) and \(max-width:1023px\)/);
  assert.match(css, /@media \(min-width:1024px\)/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /#mobile-bottom-dock \.mob-dock-btn/);
  assert.match(css, /#chart-stage\.eq-chart-stage/);
  assert.doesNotMatch(css, /height:clamp\(82px,12vh,116px\)!important/);
});

test('WebSocket only reports LIVE after a real packet and marks stale data after silence', () => {
  const live = read('js/market/chart-live.js');
  assert.match(live, /ws\.onopen = \(\) =>/);
  assert.match(live, /'connected', 'CONECTADO'/);
  assert.match(live, /markKlinePacketReceived\(ws\)/);
  assert.match(live, /'live', 'LIVE'/);
  assert.match(live, /'stale', 'DADOS ANTIGOS'/);
  assert.match(live, /'offline', 'OFFLINE'/);
});


test('mobile chart defaults to a clean canvas while advanced layers remain opt-in', () => {
  const app = read('js/ui/chart-app.js');
  const events = read('js/ui/chart-events-2.js');
  const bubbles = read('js/ui/chart-liquidity-bubbles.js');
  const neural = read('js/ml/neural-pattern-vault.js');
  const trendlines = read('js/market/trendlines-ltb.js');
  const unified = read('js/ui/unified-header.js');
  const markers = read('js/ui/chart-markers.js');

  for (const key of ['showFlip1m', 'showLiquidity', 'showEma', 'showFlow', 'glueToCandles']) {
    assert.match(app, new RegExp("mobileVisualPref\\('" + key + "', false, true\\)"));
  }
  assert.match(events, /persistMobileChartPrefs/);
  assert.match(app, /function syncChartLayerButtons\(\)/);
  assert.match(events, /syncChartLayerButtons/);
  assert.match(bubbles, /showBubbles: !IS_COMPACT_MOBILE, showPools: !IS_COMPACT_MOBILE/);
  assert.match(bubbles, /MOBILE_PRESET_KEY/);
  assert.match(neural, /mode: IS_COMPACT_MOBILE \? 'OFF' : 'SIGNALS'/);
  assert.match(trendlines, /ui\.showEmas294699 = false/);
  assert.match(trendlines, /ui\.showAutoLines = false/);
  assert.match(unified, /#eq-ltb-top-toolbar/);
  assert.match(unified, /body\.eq-draw-tools-on #eq-ltb-top-toolbar/);
  assert.match(markers, /\(!isCompactMobile \|\| __eqDeps\.STATE\.showWyckoff\)/);
});


test('Safari mobile entry points share the native mobile shell without redirecting embedded app frames', () => {
  const vm = require('node:vm');
  const redirectSource = read('js/ui/mobile-shell-redirect.js');

  function runRedirect(pathname, search, options = {}) {
    const redirects = [];
    const location = {
      pathname,
      search: search || '',
      hash: options.hash || '',
      href: 'https://quant.example' + pathname + (search || '') + (options.hash || ''),
      replace: (url) => redirects.push(url)
    };
    const win = {
      location,
      matchMedia: () => ({ matches: options.mobile !== false })
    };
    win.self = win;
    win.top = options.embedded ? {} : win;
    vm.runInNewContext(redirectSource, { window: win, URL, URLSearchParams });
    return redirects;
  }

  const radar = runRedirect('/index.html', '');
  assert.equal(radar.length, 1);
  assert.equal(new URL(radar[0]).pathname, '/mobile.html');
  assert.equal(new URL(radar[0]).searchParams.get('tab'), 'radar');

  const chart = runRedirect('/chart.html', '?symbol=BTCUSDT&tf=15m');
  assert.equal(new URL(chart[0]).searchParams.get('tab'), 'chart');
  assert.equal(new URL(chart[0]).searchParams.get('symbol'), 'BTCUSDT');
  assert.equal(new URL(chart[0]).searchParams.get('tf'), '15m');

  const chartWithHash = runRedirect('/chart.html', '?symbol=ETHUSDT&tf=1h', { hash: '#eq94_tl=share' });
  assert.equal(new URL(chartWithHash[0]).hash, '#eq94_tl=share');

  for (const [path, tab] of [
    ['/desk.html', 'desk'],
    ['/backtest.html', 'backtest'],
    ['/signals-db.html', 'signals']
  ]) {
    const routed = runRedirect(path, '');
    assert.equal(new URL(routed[0]).searchParams.get('tab'), tab);
  }

  for (const page of ['index.html', 'chart.html', 'desk.html', 'backtest.html', 'signals-db.html']) {
    assert.ok(read(page).includes('mobile-shell-redirect.js'));
  }
  const shell = read('mobile.html');
  assert.match(shell, /urlParams\.has\('symbol'\) \|\| urlParams\.has\('tf'\)/);
  assert.match(shell, /initialFrameUrl \+= window\.location\.hash/);

  assert.equal(runRedirect('/index.html', '', { embedded: true }).length, 0);
  assert.equal(runRedirect('/index.html', '', { mobile: false }).length, 0);
});

test('Chart and Desk render UTC candle timestamps in Brasília without altering them', () => {
  const clock = require('../js/ui/chart-timezone.js');
  const epoch = Date.parse('2026-12-23T22:49:00Z') / 1000;
  assert.equal(clock.zone, 'America/Sao_Paulo');
  assert.equal(clock.tickMarkFormatter(epoch, 3), '19:49');
  assert.equal(clock.timeFormatter(epoch), '23/12/2026 19:49 BRT');
  const rollover = Date.parse('2026-12-24T01:15:00Z') / 1000;
  assert.equal(clock.timeFormatter(rollover), '23/12/2026 22:15 BRT');
  assert.equal(clock.tickMarkFormatter(rollover, 2), '23/12');
  assert.equal(clock.tickMarkFormatter(Date.parse('2026-12-24T03:00:00Z') / 1000, 3), '24/12');
  assert.equal(clock.timeFormatter({year:2026,month:12,day:24}), '24/12/2026');
  for (const page of ['chart.html','desk.html']) {
    const source = read(page);
    assert.ok(source.indexOf('chart-timezone.js') >= 0);
    assert.match(source, /Horário de Brasília/);
  }
  for (const file of ['js/ui/chart-setup.js','js/ui/indicator-view.js','desk.html']) {
    assert.match(read(file), /EncryptosChartTime\.tickMarkFormatter/);
    assert.match(read(file), /EncryptosChartTime\.timeFormatter/);
  }
});

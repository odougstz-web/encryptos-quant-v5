'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = relative => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');
const html = read('index.html');
const css = read('css/index-carbon.css');

test('the Carbon Radar uses scoped design tokens and unique mounting IDs', () => {
  assert.match(html, /<body class="[^"]*\bindex-carbon\b/);
  assert.ok(html.indexOf('./css/site-premium.css?') < html.indexOf('./css/index-carbon.css?'));
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  assert.match(css, /--eq-bg:#0a0b0c/);
  assert.match(css, /--eq-mint:#00ff88;--eq-amber:#ffab5c;--eq-red:#ff5d76/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});

test('the primary Super Painel and Paper account have stable hosts before complementary tools', () => {
  assert.match(html, /<section id="view-top10"[^>]*>[\s\S]*?<section id="eq-super-ensemble-host"[^>]*><\/section>[\s\S]*?id="top10CardsContainer"[\s\S]*?id="hfTableContainer"/);
  assert.match(html, /id="view-risk"[\s\S]*?id="riskEquityDisplay"[\s\S]*?id="eq-tgp-widget-root"[\s\S]*?id="openPositionsContainer"[\s\S]*?id="calcSymbol"[\s\S]*?id="journalTableWrap"/);
  assert.match(html, /data-index-super-tools/);
  const panel = read('js/ui/super-ensemble-panel.js');
  assert.match(panel, /querySelector\('\[data-index-super-tools\],/);
  assert.match(panel, /hdrBtn.setAttribute\('aria-expanded', String\(state.open\)\)/);
});

test('desktop, standalone dock and mobile shell retain the same four panels', () => {
  const tabs = ['top10', 'scanner', 'report', 'risk'];
  for (const tab of tabs) {
    assert.match(html, new RegExp('id="view-' + tab + '"'));
    assert.equal([...html.matchAll(new RegExp('data-tab="' + tab + '" aria-controls="view-' + tab + '"', 'g'))].length, 2);
  }
  assert.match(read('mobile.html'), /key: 'radar_main', master: 'radar', title: 'Radar', src: '\.\/index\.html'/);
  assert.match(css, /\.index-carbon\.eq-in-iframe \.ic-mobile-nav \{display:none/);
  assert.match(read('js/ui/terminal-events.js'), /setAttribute\('aria-pressed', String\(b.getAttribute\('data-tab'\) === tab\)\)/);
});

test('data intake, order bridge, Paper controls and journal retain their handler contracts', () => {
  for (const action of ['handleCloudSyncClick()', 'handleOneTapClipboard()', 'handleFileUpload(event)',
    'handleScannerSearch(this.value)', 'handleScannerSort(this.value)', 'acceptPendingOrder(false)',
    'acceptPendingOrder(true)', 'sendAssetToRisk(false)', 'sendAssetToRisk(true)', 'executePaperTrade()',
    'copyCalculatedOrder()', 'exportJournalCsv()', 'clearJournalHistory()']) {
    assert.ok(html.includes('window.' + action), 'missing ' + action);
  }
  for (const id of ['universalFileInput', 'calcSymbol', 'calcSide', 'calcCapital', 'calcRiskPct',
    'calcMaxLev', 'calcFeeSlipPct', 'calcEntry', 'calcStop', 'calcTarget1', 'calcTarget2', 'calcViaLabel']) {
    assert.ok(html.includes('for="' + id + '"') && html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /id="calcSide"[^>]+>\s*<option value="LONG"[^>]*>[^<]*<\/option><option value="SHORT"/);
});

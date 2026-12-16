'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const deskPath = path.join(__dirname, '..', 'desk.html');
const html = fs.readFileSync(deskPath, 'utf8');

function getBetween(source, start, end) {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, `Missing section start: ${start}`);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `Missing section end: ${end}`);
  return source.slice(a, b);
}

test('desk keeps unique DOM IDs and all literal $id references resolve', () => {
  const ids = [...html.matchAll(/\\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'Duplicate HTML IDs detected');

  const idSet = new Set(ids);
  const refs = [...html.matchAll(/\\$id\\(['"]([^'"]+)['"]\\)/g)].map(match => match[1]);
  const missing = [...new Set(refs.filter(id => !idSet.has(id)))];
  assert.deepEqual(missing, [], 'JavaScript references missing HTML IDs');
});

test('saving settings preserves the existing Telegram bot state', () => {
  const saveFn = getBetween(html, 'async function saveCfg(extra){', 'async function sendCmd');
  const saveHandler = getBetween(html, "$id('btnSaveCfg').onclick", "$id('symForm').onsubmit");

  assert.match(saveFn, /typeof extra\\.paused==='boolean'\\)\\?extra\\.paused:isBotPaused\\(S\\.cfg\\)/);
  assert.match(saveHandler, /saveCfg\\(\\)/);
  assert.doesNotMatch(saveHandler, /paused\\s*:\\s*false/);
  assert.match(html, /Salvar configurações \\(sem alterar o estado do Bot\\)/);
});

test('closing all positions requires an explicit confirmation first', () => {
  const handler = getBetween(html, "$id('btnCloseAll').onclick", "$id('symForm').onsubmit");
  assert.match(handler, /window\\.confirm\\(/);
  assert.match(handler, /sendCmd\\('CLOSE_ALL'\\)/);
  assert.ok(handler.indexOf('window.confirm') < handler.indexOf("sendCmd('CLOSE_ALL')"));
});

test('premium responsive breakpoints and live connection feedback remain present', () => {
  assert.match(html, /max-width:760px/);
  assert.match(html, /max-width:420px/);
  assert.match(html, /min-width:1100px/);
  assert.match(html, /id="marketConn"/);
  assert.match(html, /id="cloudConn"/);
  assert.match(html, /id="lqWsStatus"/);
  assert.match(html, /setCloudUiState\\('degraded'/);
});

test('existing market, strategy and ML modules remain loaded', () => {
  const dependencies = [
    './js/ml/feature-vec16.js',
    './js/ml/pattern-scorer.js',
    './js/market/indicators.js',
    './js/market/market-feeds.js',
    './js/market/feature-matrix.js',
    './js/strategy/surf-exit.js',
    './js/strategy/wyckoff-catalog.js',
    './js/strategy/adaptive-leverage-risk.js',
    './js/strategy/institutional-trap-engine.js',
    './js/strategy/backtest-engine.js',
    './js/strategy/phases-f1-f6.js',
    './js/strategy/btc-regime-bots.js',
    './js/ui/forca-btc-lenses.js',
    './js/ui/curadoria-c1c3.js'
  ];
  for (const dependency of dependencies) {
    assert.ok(html.includes(`src="${dependency}`), `Missing dependency: ${dependency}`);
  }
});

test('inline JavaScript parses without syntax errors', () => {
  let index = 0;
  let checked = 0;
  while ((index = html.indexOf('<script', index)) !== -1) {
    const openingEnd = html.indexOf('>', index);
    const closing = html.indexOf('</script>', openingEnd);
    assert.notEqual(openingEnd, -1);
    assert.notEqual(closing, -1);
    const openingTag = html.slice(index, openingEnd + 1);
    const body = html.slice(openingEnd + 1, closing);
    if (!/\\bsrc\\s*=/.test(openingTag) && body.trim()) {
      new vm.Script(body, { filename: 'desk.html:inline-script' });
      checked++;
    }
    index = closing + '</script>'.length;
  }
  assert.ok(checked > 0, 'No inline JavaScript was syntax-checked');
});

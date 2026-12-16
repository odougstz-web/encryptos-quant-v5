'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('collector targets 2s and does not add a fixed 2s sleep after each cycle', () => {
  const source = read('cloud-worker/collector.js');
  assert.match(source, /PANEL_LOOP_MS = Math\.max\(2000, Number\(process\.env\.PANEL_LOOP_SEC \|\| 2\) \* 1000\)/);
  assert.match(source, /REMOTE_QUEUE_POLL_MS = 2000/);
  assert.match(source, /LOOP_SCHEDULER_TICK_MS = 100/);
  assert.match(source, /queuePollBusy/);
  assert.match(source, /await sleep\(Math\.min\(LOOP_SCHEDULER_TICK_MS, untilNextPanelCycle\)\)/);
  assert.doesNotMatch(source, /await sleep\(2000\)/);
});

test('cloud workflow configures the eAssets collector for a 2s target', () => {
  const source = read('.github/workflows/cloud-collector.yml');
  assert.match(source, /PANEL_LOOP_SEC: '2'/);
});

test('panel exporter reuses its configured drawer on subsequent cycles', () => {
  const source = read('cloud-worker/panel-exporter.js');
  assert.match(source, /let exporterConfigured = false/);
  assert.match(source, /opened === 'already-open' && exporterConfigured/);
  assert.match(source, /if \(!exporterConfigured \|\| opened === 'opened'\)/);
});

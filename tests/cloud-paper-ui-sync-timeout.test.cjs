'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.join(__dirname, '../js/ui/backtest-telegram-paper.js'),
  'utf8'
);

test('Cloud dashboard Firebase requests have a bounded timeout and abort support', () => {
  assert.match(source, /CLOUD_SYNC_REQUEST_TIMEOUT_MS = 12000/);
  assert.match(source, /new AbortController\(\)/);
  assert.match(source, /Promise\.race\(\[request, timeout\]\)/);
  assert.match(source, /controller\.abort\(\)/);
  assert.match(source, /finally\s*\{\s*if \(timeoutId !== null\) clearTimeout\(timeoutId\);/);
});

test('Cloud dashboard always releases the sync lock and renders after the request batch settles', () => {
  const start = source.indexOf('  async function syncAllCloudAndLocal(');
  const end = source.indexOf('\n  async function togglePauseCloudBot', start);
  assert.ok(start >= 0 && end > start, 'syncAllCloudAndLocal function must exist');
  const sync = source.slice(start, end);
  assert.match(sync, /if \(STATE\.syncing\) return/);
  assert.match(sync, /finally\s*\{[\s\S]*STATE\.syncing = false;[\s\S]*renderWidget\(\)/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../js/ui/backtest-telegram-paper.js'),
  'utf8'
);

function extractFirebaseRequestFunction() {
  const timeoutStart = source.indexOf('var CLOUD_SYNC_REQUEST_TIMEOUT_MS = 12000;');
  const nextFunction = source.indexOf('\n  function sbHeaders', timeoutStart);
  assert.ok(timeoutStart >= 0 && nextFunction > timeoutStart, 'Firebase request function must exist');
  return source.slice(timeoutStart, nextFunction)
    .replace('var CLOUD_SYNC_REQUEST_TIMEOUT_MS = 12000;', 'var CLOUD_SYNC_REQUEST_TIMEOUT_MS = 20;');
}

function buildFirebaseRequestHarness(fetchImpl) {
  const context = {
    AbortController,
    clearTimeout,
    encodeURIComponent,
    fetch: fetchImpl,
    getConn: () => ({ fbUrl: 'https://firebase.test', fbSec: '' }),
    setTimeout
  };
  vm.runInNewContext(
    extractFirebaseRequestFunction() + '\nglobalThis.__fbReq = fbReq;',
    context,
    { timeout: 1000 }
  );
  return { fbReq: context.__fbReq };
}

test('Cloud dashboard Firebase requests have a bounded timeout and abort support', () => {
  assert.match(source, /CLOUD_SYNC_REQUEST_TIMEOUT_MS = 12000/);
  assert.match(source, /new AbortController\(\)/);
  assert.match(source, /Promise\.race\(\[request, timeout\]\)/);
  assert.match(source, /controller\.abort\(\)/);
  assert.match(source, /finally\s*\{\s*if \(timeoutId !== null\) clearTimeout\(timeoutId\);/);
});

test('a stalled Firebase request times out, aborts the fetch and returns null', async () => {
  let capturedSignal = null;
  const { fbReq } = buildFirebaseRequestHarness((_url, options) => {
    capturedSignal = options.signal;
    return new Promise(() => {});
  });

  const result = await fbReq('telegram_cloud_state');
  assert.equal(result, null);
  assert.ok(capturedSignal, 'AbortSignal should be passed to fetch');
  assert.equal(capturedSignal.aborted, true, 'timed-out request should be aborted');
});

test('successful and unsuccessful Firebase responses retain the existing contract', async () => {
  const success = buildFirebaseRequestHarness(async () => ({
    ok: true,
    json: async () => ({ watching: {}, history: [{ symbol: 'INITUSDT' }] })
  }));
  const successResult = await success.fbReq('telegram_cloud_state');
  assert.equal(JSON.stringify(successResult), JSON.stringify({
    watching: {}, history: [{ symbol: 'INITUSDT' }]
  }));

  const failure = buildFirebaseRequestHarness(async () => ({ ok: false, status: 503 }));
  assert.equal(await failure.fbReq('telegram_cloud_state'), null);
});

test('Cloud dashboard always releases the sync lock and renders after the request batch settles', () => {
  const start = source.indexOf('  async function syncAllCloudAndLocal(');
  const end = source.indexOf('\n  async function togglePauseCloudBot', start);
  assert.ok(start >= 0 && end > start, 'syncAllCloudAndLocal function must exist');
  const sync = source.slice(start, end);
  assert.match(sync, /if \(STATE\.syncing\) return/);
  assert.match(sync, /finally\s*\{[\s\S]*STATE\.syncing = false;[\s\S]*renderWidget\(\)/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
  const storage = new Map();
  const records = new Map();
  const calls = [];
  const events = [];
  let fail = false;

  const ctx = {
    URL, Map, Set, Symbol, Date, Promise, Math, JSON, Object, Array, Number, String, Boolean,
    localStorage: {
      getItem(key) { return storage.get(String(key)) ?? null; },
      setItem(key, value) { storage.set(String(key), String(value)); },
      removeItem(key) { storage.delete(String(key)); }
    },
    CustomEvent: class {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
    },
    dispatchEvent(event) { events.push(event); return true; },
    document: {
      readyState: 'loading',
      hidden: false,
      addEventListener() {},
      getElementById() { return null; },
      querySelector() { return null; }
    },
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout(fn) { queueMicrotask(fn); return 1; },
    clearTimeout() {},
    fetch: async (url, options = {}) => {
      const parsed = new URL(url);
      const key = parsed.pathname
        .replace('/encryptos_v5/', '')
        .replace(/\\.json$/, '');
      calls.push({ key, url: String(url), method: options.method || 'GET' });

      if (fail) {
        return { ok: false, status: 503, text: async () => '{"error":"offline"}' };
      }

      if (options.method === 'PUT') {
        const value = JSON.parse(options.body || 'null');
        records.set(key, value);
        return { ok: true, status: 200, text: async () => JSON.stringify(value) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(records.get(key) ?? null)
      };
    }
  };

  vm.runInNewContext(
    fs.readFileSync(require('node:path').join(__dirname, '../js/core/cloud-sync.js'), 'utf8'),
    ctx,
    { filename: 'js/core/cloud-sync.js', timeout: 5000 }
  );

  return {
    sync: ctx.EncryptosCloudSync,
    records,
    calls,
    events,
    storage,
    setFail(value) { fail = value; }
  };
}

test('Cloud Sync starts disabled when configured off and does not create remote work', async () => {
  const { sync, calls } = setup();
  sync.saveConfig({ enabled: false, dbUrl: 'https://mock.test' });

  assert.equal(sync.isConfigured(), false);
  const batch = await sync.pullStandardizedBatchFromCloud(true);
  const timeline = await sync.pullCoinFromCloud('BTC');
  const queued = await sync.requestRemoteTimelineHarvest('ETH', true);

  assert.equal(batch.ok, false);
  assert.equal(timeline.foundTimeline, false);
  assert.equal(queued, false);
  assert.equal(calls.length, 0);
});

test('Cloud connection sanitizes Firebase URL and ingests standardized coin data', async () => {
  const { sync, records, calls, events } = setup();
  records.set('standardized_latest', {
    ts: Date.now(),
    format: 'compacted',
    coins: { BTCUSDT: { price: 60000, 'rsi:5m': 55 } }
  });

  const result = await sync.testCloudConnection(
    'https://mock.test/encryptos_v5/standardized_latest.json',
    'a+b'
  );

  assert.equal(result.ok, true);
  assert.equal(result.url, 'https://mock.test');
  assert.equal(sync.getConfig().dbUrl, 'https://mock.test');
  assert.equal(sync.getConfig().authSecret, 'a+b');
  assert.equal(sync.isConfigured(), true);
  assert.ok(calls.some(call => call.key === 'standardized_latest' && call.url.includes('auth=a%2Bb')));

  const latest = sync.getLatestBatch();
  assert.equal(latest.coins.BTCUSDT.price, 60000);
  assert.ok(events.some(event =>
    event.type === 'eq94:eassets-data' &&
    event.detail?.fromCloud === true &&
    event.detail?.data?.BTCUSDT?.price === 60000
  ));
});

test('Cloud timeline pull returns the current remote record and emits a source-tagged event', async () => {
  const { sync, records, events } = setup();
  sync.saveConfig({ enabled: true, dbUrl: 'https://mock.test', autoRemoteRequest: false });
  const timeline = { ts: Date.now(), rows: [{ time: 60, price: 42 }] };
  records.set('timelines/ETHUSDT', timeline);

  const result = await sync.pullCoinFromCloud('ETH');

  assert.equal(result.foundTimeline, true);
  assert.equal(result.tlCloud.rows[0].price, 42);
  assert.deepEqual(sync.getCoinTimeline('ETH'), timeline.rows);
  assert.ok(events.some(event =>
    event.type === 'eq94:timeline-data' &&
    event.detail?.symbol === 'ETHUSDT' &&
    event.detail?.fromCloud === true &&
    event.detail?.rows?.[0]?.price === 42
  ));
});

test('Remote timeline harvest reports Firebase write success and failure accurately', async () => {
  const { sync, records, setFail } = setup();
  sync.saveConfig({ enabled: true, dbUrl: 'https://mock.test', autoRemoteRequest: false });

  assert.equal(await sync.requestRemoteTimelineHarvest('SOL', true), true);
  assert.equal(records.get('remote_queue').symbol, 'SOLUSDT');
  assert.equal(records.get('remote_queue').status, 'PENDING');

  setFail(true);
  assert.equal(await sync.requestRemoteTimelineHarvest('ADA', true), false);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup() {
  const storage = new Map();
  const records = new Map();
  const calls = [];
  const events = [];
  const documentHandlers = {};
  const windowHandlers = {};
  const rootHandlers = {};
  let fail = false;
  let hold;
  const ctx = {
    URL, Map, Symbol, Date, Promise,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value))
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    document: {
      readyState: 'loading', hidden: false,
      addEventListener: (name, fn) => { documentHandlers[name] = fn; },
      getElementById: () => null, querySelector: () => null
    },
    addEventListener: (name, fn) => { rootHandlers[name] = fn; },
    dispatchEvent: event => { events.push(event); rootHandlers[event.type]?.(event); return true; },
    setInterval: () => 1, clearInterval: () => {},
    setTimeout: fn => { queueMicrotask(fn); return 1; }, clearTimeout: () => {},
    fetch: async (url, opts = {}) => {
      const key = new URL(url).pathname.replace('/encryptos_v5/', '').replace(/\.json$/, '');
      calls.push({ key, url, method: opts.method });
      if (hold) await hold;
      if (fail) return { ok: false, status: 500, text: async () => '' };
      if (opts.method === 'PUT') {
        const value = JSON.parse(opts.body);
        records.set(key, value);
        if (key === 'remote_queue') records.set(`timelines/${value.symbol}`, { symbol: value.symbol, ts: value.ts, rows: [{ time: 60, price: 42 }] });
        return { ok: true, status: 200, text: async () => JSON.stringify(value) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(records.get(key) ?? null) };
    }
  };
  ctx.window = {
    __EQ_CHART_BRIDGE__: { toast: () => {} },
    addEventListener: (name, fn) => { windowHandlers[name] = fn; },
    dispatchEvent: event => { events.push(event); windowHandlers[event.type]?.(event); }
  };
  ctx.module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/core/cloud-sync.js'), 'utf8'), ctx);
  return {
    sync: ctx.EncryptosCloudSync, records, calls, events, storage,
    dispatchStorage: (key, value) => {
      const serialized = String(value);
      storage.set(key, serialized);
      rootHandlers.storage?.({ key, newValue: serialized });
    },
    setFail: value => { fail = value; },
    setHold: promise => { hold = promise; }
  };
}

test('testa configuração desativada, URL e gravação limitada a 240 minutos', async () => {
  const { sync, calls, records } = setup();
  sync.saveConfig({ enabled: false });
  const connected = await sync.testCloudConnection('mock.test/encryptos_v5/healthcheck.json', 'a+b');
  assert.equal(connected.ok, true);
  assert.equal(sync.getConfig().dbUrl, 'https://mock.test');
  assert.match(calls[0].url, /auth=a%2Bb/);
  const rows = Array.from({ length: 250 }, (_, time) => ({ time, price: time + 1 }));
  assert.equal(await sync.pushTimelineToCloud('eth', { rows }), true);
  const timeline = records.get('timelines/ETHUSDT');
  assert.equal(timeline.count, 240);
  assert.equal(timeline.rows[0].time, 10);
});

test('entrega os dados da nuvem com origem identificada e solicita coleta remota', async () => {
  const { sync, records, events } = setup();
  sync.saveConfig({ dbUrl: 'https://mock.test', autoRemoteRequest: false });
  records.set('timelines/BTCUSDT', { ts: Date.now(), rows: [{ time: 60, price: 10 }] });
  records.set('coins/BTCUSDT', { data: { rsi: 55 } });
  const result = await sync.pullCoinFromCloud('BTC', { force: true });
  assert.equal(result.timelineFresh, true);
  assert.equal(result.foundCoin, true);
  const timeline = events.find(e => e.type === 'eq94:timeline-data');
  const panel = events.find(e => e.type === 'eq94:eassets-data');
  assert.equal(timeline.detail.fromCloud, true);
  assert.equal(panel.detail.fromCloud, true);
  assert.equal(panel.detail.data.BTCUSDT.rsi, 55);
  assert.equal(await sync.requestRemoteTimelineHarvest('ETH', false), true);
  assert.equal(records.get('remote_queue').symbol, 'ETHUSDT');
  assert.equal(events.filter(e => e.type === 'eq94:timeline-data').at(-1).detail.autoRunAi, true);
});

test('falhas de leitura não criam pedidos remotos e falhas de gravação são informadas', async () => {
  const { sync, calls, setFail } = setup();
  sync.saveConfig({ dbUrl: 'https://mock.test' });
  setFail(true);
  const result = await sync.pullCoinFromCloud('BTC');
  assert.equal(result.error, true);
  assert.equal(calls.some(call => call.key === 'remote_queue'), false);
  assert.equal(await sync.pushCoinPanelToCloud('BTC', { rsi: 50 }), false);
  assert.equal(await sync.requestRemoteTimelineHarvest('BTC', true), false);
});

test('descarta respostas pendentes após trocar a configuração', async () => {
  const { sync, events, setHold } = setup();
  sync.saveConfig({ dbUrl: 'https://mock.test', autoRemoteRequest: false });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  setHold(held);
  const pending = sync.pullCoinFromCloud('BTC');
  sync.saveConfig({ enabled: false });
  release();
  const result = await pending;
  assert.equal(result.cancelled, true);
  assert.equal(events.some(e => e.type === 'eq94:timeline-data'), false);
});


test('uma leitura antiga não substitui uma timeline mais nova', async () => {
  const { sync, records, events } = setup();
  sync.saveConfig({ dbUrl: 'https://mock.test', autoRemoteRequest: false });
  records.set('timelines/BTCUSDT', { ts: 200, rows: [{ time: 60, price: 20 }] });
  await sync.pullCoinFromCloud('BTC', { force: true });
  const count = events.filter(e => e.type === 'eq94:timeline-data').length;
  records.set('timelines/BTCUSDT', { ts: 100, rows: [{ time: 60, price: 10 }] });
  await sync.pullCoinFromCloud('BTC', { force: true });
  const timelineEvents = events.filter(e => e.type === 'eq94:timeline-data');
  assert.equal(timelineEvents.length, count + 1); // cache com timestamp igual
  assert.equal(timelineEvents.at(-1).detail.rows[0].price, 20);
});


test('sibling iframe Firebase credential changes refresh the CloudSync in-memory config', () => {
  const { sync, dispatchStorage, events } = setup();
  assert.equal(sync.getConfig().authSecret, '');

  dispatchStorage('eq_cloud_sync_cfg_v1', JSON.stringify({
    enabled: true,
    dbUrl: 'https://new-project-default-rtdb.firebaseio.com',
    authSecret: 'new-secret'
  }));

  assert.equal(sync.getConfig().dbUrl, 'https://new-project-default-rtdb.firebaseio.com');
  assert.equal(sync.getConfig().authSecret, 'new-secret');
  const changed = events.find(event => event.type === 'eq:cloud-config-updated' && event.detail.source === 'storage');
  assert.ok(changed, 'CloudSync should notify consumers that sibling credentials changed');
});

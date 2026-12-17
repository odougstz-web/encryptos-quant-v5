'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/core/paper-cloud-ledger.js'), 'utf8');

function buildHarness(options = {}) {
  const storage = new Map(Object.entries(options.storage || {}));
  const records = new Map(Object.entries(options.records || {}));
  const requests = new Map();
  const listeners = {};
  const calls = [];
  const cfg = options.config || {
    enabled: true,
    dbUrl: 'https://encryptos-cloud-default-rtdb.firebaseio.com',
    authSecret: 'unit-test-secret'
  };

  function pathFor(url) {
    return new URL(url).pathname
      .replace('/encryptos_v5/', '')
      .replace(/\.json$/, '');
  }

  const context = {
    Date,
    Math,
    JSON,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Map,
    Set,
    Promise,
    RegExp,
    Error,
    URL,
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); }
    },
    fetch: async (url, options = {}) => {
      const key = pathFor(url);
      const method = String(options.method || 'GET').toUpperCase();
      calls.push({ key, method });
      let parsedBody;
      if (options.body) parsedBody = JSON.parse(options.body);
      let result = null;
      if (method === 'GET') {
        if (records.has(key)) {
          result = records.get(key);
        } else {
          const prefix = key ? key + '/' : '';
          const node = {};
          let found = false;
          for (const [storedPath, storedValue] of records.entries()) {
            if (!storedPath.startsWith(prefix)) continue;
            const parts = storedPath.slice(prefix.length).split('/');
            let cursor = node;
            for (let index = 0; index < parts.length - 1; index++) {
              cursor[parts[index]] = cursor[parts[index]] || {};
              cursor = cursor[parts[index]];
            }
            cursor[parts[parts.length - 1]] = storedValue;
            found = true;
          }
          result = found ? node : null;
        }
      } else if (method === 'PUT') {
        records.set(key, parsedBody);
        result = parsedBody;
      } else if (method === 'PATCH') {
        const existing = records.get(key) || {};
        result = Object.assign({}, existing, parsedBody);
        records.set(key, result);
      } else if (method === 'DELETE') {
        records.delete(key);
      }
      return {
        ok: true,
        status: 200,
        text: async () => result === null ? 'null' : JSON.stringify(result)
      };
    },
    addEventListener(name, callback) { listeners[name] = callback; },
    dispatchEvent() { return true; },
    CustomEvent: function (name, init) { this.type = name; this.detail = init && init.detail; },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 2,
    clearInterval() {},
    EncryptosCloudSync: { getConfig: () => cfg },
    __EQ_TERMINAL_STATE__: options.terminalState || { openPositions: [], journal: [] },
    EncryptosPaperTelegram: {
      getState: () => options.radarState || { openPositions: [], journal: [] }
    },
    document: {
      readyState: 'loading',
      addEventListener(name, callback) { listeners['document:' + name] = callback; }
    },
    console
  };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(source, context, { filename: 'js/core/paper-cloud-ledger.js' });
  return {
    api: context.EncryptosPaperCloudLedger,
    records,
    requests,
    calls,
    storage,
    listeners
  };
}

test('publishes Terminal and Radar open/closed trades to separate canonical Firebase records', async () => {
  const terminalState = {
    openPositions: [{
      id: 'PB_BTCUSDT_1797400000000',
      symbol: 'BTCUSDT',
      side: 'LONG',
      entry: 100,
      remQty: 2,
      initialQty: 2,
      lastPrice: 101,
      openedAt: 1797400000000
    }],
    journal: [{
      id: 'PB_ETHUSDT_1797390000000',
      symbol: 'ETHUSDT',
      side: 'LONG',
      entry: 10,
      exitPrice: 11,
      netUsd: 2,
      openedAt: 1797390000000,
      closedAt: 1797391000000
    }]
  };
  const radarState = {
    openPositions: [{
      id: 'PB_SOLUSDT_1797401000000',
      symbol: 'SOLUSDT',
      side: 'SHORT',
      entry: 150,
      qtyInitial: 1,
      qtyOpen: 1,
      lastPrice: 149,
      openedAt: 1797401000000
    }],
    journal: []
  };
  const h = buildHarness({ terminalState, radarState });
  const result = await h.api.syncNow();

  assert.equal(result.ok, true);
  assert.equal(h.records.size, 3);
  assert.equal(h.records.get('paper_trade_ledger_v1/trades/PB_BTCUSDT_1797400000000').source, 'PAPER_TERMINAL');
  assert.equal(h.records.get('paper_trade_ledger_v1/trades/PB_SOLUSDT_1797401000000').source, 'PAPER_RADAR');
  assert.equal(h.records.get('paper_trade_ledger_v1/trades/PB_ETHUSDT_1797390000000').status, 'CLOSED');
  assert.equal(h.api.getStatus().connected, true);
});

test('pulls remote records without copying remote positions into either local execution ledger', async () => {
  const remoteRecord = {
    schemaVersion: 1,
    id: 'PB_REMOTEUSDT_1797402000000',
    status: 'OPEN',
    source: 'PAPER_TERMINAL',
    ownerDeviceId: 'device_from_pc',
    symbol: 'REMOTEUSDT',
    openedAt: 1797402000000,
    updatedAt: 1797402001000,
    payload: {
      id: 'PB_REMOTEUSDT_1797402000000',
      symbol: 'REMOTEUSDT',
      side: 'LONG',
      entry: 5,
      initialQty: 10,
      remQty: 10,
      lastPrice: 5.1
    }
  };
  const key = 'paper_trade_ledger_v1/trades/PB_REMOTEUSDT_1797402000000';
  const h = buildHarness({ records: { [key]: remoteRecord } });
  const result = await h.api.syncNow();

  assert.equal(result.ok, true);
  assert.equal(h.api.getRecords().length, 1);
  assert.equal(h.api.getRecords()[0].ownerDeviceId, 'device_from_pc');
  assert.equal(h.records.get(key).ownerDeviceId, 'device_from_pc');
});

test('does not overwrite a trade ID owned by another device', async () => {
  const id = 'PB_COLLISIONUSDT_1797403000000';
  const key = 'paper_trade_ledger_v1/trades/' + id;
  const remote = {
    schemaVersion: 1,
    id,
    status: 'OPEN',
    source: 'PAPER_TERMINAL',
    ownerDeviceId: 'original_owner',
    symbol: 'COLLISIONUSDT',
    updatedAt: Date.now(),
    payload: { id, symbol: 'COLLISIONUSDT', entry: 1, lastPrice: 1.1, initialQty: 1, remQty: 1 }
  };
  const local = { id, symbol: 'COLLISIONUSDT', entry: 9, lastPrice: 9.1, initialQty: 1, remQty: 1 };
  const h = buildHarness({
    records: { [key]: remote },
    terminalState: { openPositions: [local], journal: [] }
  });
  await h.api.syncNow();

  assert.equal(h.records.get(key).ownerDeviceId, 'original_owner');
  assert.equal(h.records.get(key).payload.entry, 1);
  assert.equal(h.api.getStatus().conflicts, 1);
});

test('requests remote close against the owner device instead of locally duplicating the position', async () => {
  const id = 'PB_REMOTEUSDT_1797404000000';
  const key = 'paper_trade_ledger_v1/trades/' + id;
  const remote = {
    schemaVersion: 1,
    id,
    status: 'OPEN',
    source: 'PAPER_RADAR',
    ownerDeviceId: 'device_from_pc',
    symbol: 'REMOTEUSDT',
    updatedAt: Date.now(),
    payload: { id, symbol: 'REMOTEUSDT', entry: 5, lastPrice: 5.2, qtyInitial: 10, qtyOpen: 10 }
  };
  const h = buildHarness({ records: { [key]: remote } });
  await h.api.syncNow();
  const result = await h.api.requestClose(id);

  assert.equal(result.ok, true);
  const commandPath = 'paper_trade_ledger_v1/close_requests/' + id + '/' + result.commandId;
  const command = h.records.get(commandPath);
  assert.equal(command.status, 'REQUESTED');
  assert.equal(command.ownerDeviceId, 'device_from_pc');
  assert.equal(command.requestedByDeviceId, h.api.deviceId());
});

test('respects Firebase cloud sync being disabled', async () => {
  const h = buildHarness({ config: { enabled: false, dbUrl: 'https://encryptos-cloud-default-rtdb.firebaseio.com' } });
  const result = await h.api.syncNow();
  assert.equal(result.ok, false);
  assert.equal(h.calls.length, 0);
});

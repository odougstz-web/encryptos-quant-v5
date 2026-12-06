'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createCollector({ delayCountdown = false } = {}) {
  const gm = new Map();
  const requests = [];
  const intervals = new Map();
  const countdowns = [];
  const now = Date.now();
  let command = { id: 'job-1', symbol: 'BTCUSDT', ts: now, status: 'PENDING' };
  const rows = [{ nodeValue: '2026-12-06 12:00', parentElement: null }];
  const body = {};
  const row = {
    parentElement: body,
    innerText: '2026-12-06 12:00 100 24 3 10 5 50 1 2',
    textContent: '2026-12-06 12:00 100 24 3 10 5 50 1 2',
    tagName: 'DIV', offsetWidth: 0, offsetHeight: 0,
    closest: () => null, querySelectorAll: () => []
  };
  rows[0].parentElement = row;
  const trigger = {
    textContent: 'BTCUSDT',
    closest: () => null,
    getAttribute: key => key === 'data-state' ? 'open' : null,
    querySelector: () => null
  };
  const scroller = { scrollTop: 0, clientHeight: 500, dispatchEvent() {} };
  const document = {
    readyState: 'loading', body, documentElement: scroller, scrollingElement: scroller,
    head: { appendChild() {} },
    addEventListener() {}, getElementById() { return null; }, querySelector() { return null; },
    querySelectorAll(selector) {
      return selector.startsWith('button[data-slot="popover-trigger"]') ? [trigger] : [];
    },
    createElement() { return { remove() {}, style: {} }; },
    createTreeWalker() { let i = 0; return { nextNode: () => rows[i++] || null }; }
  };
  const win = {
    location: { hostname: 'eassets.ai', pathname: '/timeline', hash: '', href: 'https://eassets.ai/timeline' },
    addEventListener() {}, getComputedStyle: () => ({ backgroundColor: '', overflowY: '' })
  };
  const ctx = {
    window: win, document, navigator: { userAgent: 'PC', platform: 'Linux' }, URL, URLSearchParams,
    Date, Map, JSON, NodeFilter: { SHOW_TEXT: 4 },
    Event: class {},
    localStorage: { getItem: () => null, setItem() {} },
    setInterval: (fn, ms) => { intervals.set(ms, fn); return ms; }, clearInterval() {},
    setTimeout: (fn, ms) => { if (delayCountdown && ms === 1000) countdowns.push(fn); else queueMicrotask(fn); return 1; }, clearTimeout() {},
    GM_getValue: (key, fallback) => gm.get(key) ?? fallback,
    GM_setValue: (key, value) => gm.set(key, value),
    GM_xmlhttpRequest: ({ url, method, data, onload }) => {
      const resource = new URL(url).pathname.replace('/encryptos_v5/', '').replace(/\.json$/, '');
      requests.push({ resource, method, data });
      const result = resource === 'remote_queue' ? command : JSON.parse(data);
      queueMicrotask(() => onload({ status: 200, responseText: JSON.stringify(result) }));
    }
  };
  gm.set('eq_cloud_sync_cfg_v1', JSON.stringify({ enabled: true, dbUrl: 'https://mock.firebaseio.com', authSecret: '' }));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../userscripts/1-eassets-autobridge.user.js'), 'utf8'), ctx);
  return { poll: intervals.get(4000), requests, gm, countdowns, setCommand: value => { command = value; }, trigger };
}

test('coleta a moeda pedida, grava timeline na nuvem e ignora pedido repetido', async () => {
  const { poll, requests, gm } = createCollector();
  await poll();
  const writes = requests.filter(r => r.method === 'PUT');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].resource, 'timelines/BTCUSDT');
  const pack = JSON.parse(writes[0].data);
  assert.equal(pack.symbol, 'BTCUSDT');
  assert.equal(pack.rows[0].price, 100);
  assert.equal(gm.get('eq11_cloud_last_completed'), 'job-1');
  await poll();
  assert.equal(requests.filter(r => r.method === 'PUT').length, 1);
});

test('não grava a moeda errada quando a seleção falha', async () => {
  const { poll, requests, setCommand } = createCollector();
  setCommand({ id: 'job-2', symbol: 'ETHUSDT', ts: Date.now(), status: 'PENDING' });
  await poll();
  assert.equal(requests.filter(r => r.method === 'PUT').length, 0);
});

test('compartilha configuração do gráfico e entrega timeline por moeda ao trocar de símbolo', async () => {
  const gm = new Map();
  const listeners = {};
  const injected = [];
  const config = { enabled: true, dbUrl: 'https://mock.firebaseio.com', authSecret: '' };
  let rawConfig = JSON.stringify(config);
  gm.set('eq11_eas_tl_coin_ETHUSDT', JSON.stringify({ symbol: 'ETHUSDT', ts: Date.now(), rows: [{ time: 60, price: 7 }] }));
  const ctx = {
    navigator: { userAgent: 'PC', platform: 'Linux' }, URL, URLSearchParams, Date, Map, JSON,
    localStorage: { getItem: key => key === 'eq_cloud_sync_cfg_v1' ? rawConfig : null, setItem() {} },
    setTimeout: fn => { queueMicrotask(fn); return 1; }, clearTimeout() {},
    setInterval: () => 1, clearInterval() {},
    GM_getValue: (key, fallback) => gm.get(key) ?? fallback,
    GM_setValue: (key, value) => gm.set(key, value)
  };
  ctx.window = {
    location: { hostname: 'odougstz-web.github.io', pathname: '/encryptos-quant-v5/chart.html', origin: 'https://odougstz-web.github.io', search: '?symbol=BTCUSDT', href: 'https://odougstz-web.github.io/encryptos-quant-v5/chart.html?symbol=BTCUSDT' },
    addEventListener: (event, fn) => { listeners[event] = fn; }
  };
  ctx.document = {
    readyState: 'complete', hidden: false,
    getElementById: id => id === 'eq10SiteEasPill' ? {} : null,
    head: { appendChild: sc => injected.push(sc.textContent) },
    createElement: () => ({ textContent: '', remove() {} })
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../userscripts/1-eassets-autobridge.user.js'), 'utf8'), ctx);
  await new Promise(setImmediate);
  assert.deepEqual(JSON.parse(gm.get('eq_cloud_sync_cfg_v1')), config);
  await listeners['eq10:request-coin-timeline']({ detail: { symbol: 'ETHUSDT' } });
  await new Promise(setImmediate);
  assert.ok(injected.some(code => code.includes('eq94:timeline-data') && code.includes('ETHUSDT')));
  rawConfig = JSON.stringify({ ...config, enabled: false });
  await listeners['eq:cloud-config-updated']();
  assert.equal(JSON.parse(gm.get('eq_cloud_sync_cfg_v1')).enabled, false);
});


test('não publica dados parciais antes da leitura de 10 segundos', async () => {
  const { poll, requests, gm, countdowns } = createCollector({ delayCountdown: true });
  const pending = poll();
  for (let step = 0; step < 10; step++) {
    await new Promise(setImmediate);
    assert.equal(requests.filter(r => r.method === 'PUT').length, 0);
    assert.equal(gm.has('eq10_eas_timeline'), false);
    assert.ok(countdowns.length, `contagem ${step + 1}`);
    countdowns.shift()();
  }
  await pending;
  assert.equal(requests.filter(r => r.method === 'PUT').length, 1);
  assert.equal(gm.has('eq10_eas_timeline'), true);
});

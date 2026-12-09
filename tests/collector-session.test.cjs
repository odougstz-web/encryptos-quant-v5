'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(require.resolve('../cloud-worker/collector.js'), 'utf8');
const panelUrl = 'https://eassets.ai/panel';
const workspaceUrl = 'https://api.eassets.ai/v1/workspaces/example/filters';
const marketData = (...symbols) => JSON.stringify({
  data: Object.fromEntries(symbols.map((symbol) => [symbol, { price: 100, oi_trend: 2 }]))
});

function workerFixture() {
  const writes = [];
  const workerModule = { exports: {} };
  vm.runInNewContext(source, {
    URL,
    require,
    module: workerModule,
    process: { env: {
      EASSETS_EMAIL: 'test@example.test',
      EASSETS_PASSWORD: 'test-password',
      EASSETS_COOKIES_JSON: '[{"name":"expired","value":"test"}]',
      INITIAL_HYDRATION_SEC: '40',
      FIREBASE_DB_URL: 'https://firebase.example.test'
    } },
    console: { log() {} },
    setTimeout: (fn) => fn(),
    fetch: async (url, options) => {
      assert.equal(new URL(url).hostname, 'firebase.example.test');
      if (options.method === 'PUT' || options.method === 'PATCH') {
        writes.push({ path: new URL(url).pathname, body: JSON.parse(options.body) });
      }
      return { ok: true, json: async () => ({}) };
    }
  });
  const net = { latestNetworkJson: '', warnCount: 0 };
  const page = new EventEmitter();
  let currentUrl = panelUrl;
  let latestApiJson = '';
  const actions = [];
  let rejectOnRead = false;
  page.url = () => currentUrl;
  page.goto = async (url) => {
    actions.push(new URL(url).pathname);
    currentUrl = url;
  };
  page.bringToFront = async () => {};
  page.mouse = { move: async () => {}, wheel: async () => {} };
  page.locator = () => {
    let value = '';
    const loc = {
      first: () => loc,
      filter: () => loc,
      count: async () => Number(currentUrl.endsWith('/login')),
      waitFor: async () => {},
      click: async () => {},
      fill: async (v) => { value = v; },
      innerText: async () => 'Sign in',
      inputValue: async () => value
    };
    return loc;
  };
  page.locator = ((original) => (selector) => {
    const locator = original();
    if (selector === 'button') {
      locator.click = async () => { currentUrl = panelUrl; actions.push('login-submitted'); };
    }
    return locator;
  })(page.locator);
  const respond = (url, status) => page.emit('response', {
    status: () => status,
    request: () => ({ method: () => 'GET' }),
    url: () => url,
    text: async () => '{"error":"invalid token"}',
    headers: () => ({})
  });
  page.evaluate = async (fn) => {
    const code = String(fn);
    if (code.includes('localStorage.clear')) actions.push('clear-storage');
    if (code.includes('const uniqueCoins')) {
      return { url: '/panel', uniqueCoins: 50, rowCount: 10, majorsFound: 3, hasExport: true, visibleBtns: [] };
    }
    if (code.includes('const exportAiBtn')) return { opened: false };
    if (code.includes('const nodes') || code.includes('document.body?.innerText')) return '';
    if (code.includes('raw: window.__cloudCapturedJson')) return { raw: '', via: '' };
    if (code.includes('() => window.__cloudLatestApiJson')) {
      if (rejectOnRead) respond(workspaceUrl, 401);
      return latestApiJson;
    }
  };
  const context = {
    clearCookies: async () => { actions.push('clear-cookies'); },
    addCookies: async () => { actions.push('restore-cookies'); }
  };
  workerModule.exports.attachPageDiagnostics(page, net);
  return {
    ...workerModule.exports, net, page, writes, actions, context, respond,
    setCapture: (json, reject = false) => { latestApiJson = json; rejectOnRead = reject; }
  };
}

test('401 após o reload bloqueia a captura, renova sem restaurar cookies vencidos e volta a publicar', async () => {
  const f = workerFixture();
  const fresh = marketData('BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ADAUSDT');
  f.setCapture(fresh);
  f.respond('https://different.example/v1/workspaces/example/filters', 401);
  assert.equal(Object.keys((await f.captureLivePanel(f.page, f.net)).coins).length, 4);

  await f.page.goto(panelUrl);
  f.net.warnCount = 20; // O limite de logs não pode impedir que o 401 seja detectado.
  f.setCapture(fresh, true);
  assert.equal((await f.captureLivePanel(f.page, f.net)).coins, null);
  assert.equal(f.net.sessionRejected, true);
  assert.equal(f.writes.filter((w) => w.path.endsWith('standardized_latest.json')).length, 1);

  await f.loginAndHydratePanelOnce(f.context, f.page, f.net);
  assert.deepEqual(f.actions, ['/panel', 'clear-cookies', 'clear-storage', '/en/login', 'login-submitted']);
  f.setCapture(fresh);
  assert.equal(Object.keys((await f.captureLivePanel(f.page, f.net)).coins).length, 4);
  assert.equal(f.writes.filter((w) => w.path.endsWith('standardized_latest.json')).length, 2);
});

test('captura de duas moedas não sobrescreve standardized_latest mesmo sem 401', async () => {
  const f = workerFixture();
  f.setCapture(marketData('BTCUSDT', 'ETHUSDT'));
  assert.equal((await f.captureLivePanel(f.page, f.net)).coins, null);
  assert(!f.writes.some((w) => w.path.endsWith('standardized_latest.json')));
});

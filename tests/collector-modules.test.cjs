'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAuthSession } = require('../cloud-worker/auth-session.js');
const { createPanelExporter } = require('../cloud-worker/panel-exporter.js');
const { createMlTracker } = require('../cloud-worker/ml-tracker.js');
const { createSessionTracker } = require('../cloud-worker/session-tracker.js');

const noOp = () => {};
const sleep = async () => {};

test('restaura cookies e hidrata o painel pelo fluxo v4.9', async () => {
  const calls = [];
  let url = '';
  const session = createAuthSession({
    EASSETS_EMAIL: '', EASSETS_PASSWORD: '', EASSETS_COOKIES_JSON: '[{"name":"session","value":"example"}]',
    EASSETS_PANEL_URL: 'https://example.test/panel', EASSETS_LOGIN_URL: 'https://example.test/en/login',
    INITIAL_HYDRATION_SEC: 15, sleep, log: noOp
  });
  const page = {
    url: () => url,
    goto: async (next) => { url = next; calls.push(next); },
    locator: () => ({ count: async () => 0 }),
    evaluate: async (fn) => String(fn).includes('const rawText')
      ? { is404: false, uniqueCoins: 5, rowCount: 5, majorsFound: 5, hasExport: true, url: '/panel', visibleBtns: [] }
      : undefined,
    bringToFront: async () => {}, mouse: { move: async () => {}, wheel: async () => {} }
  };
  const context = { addCookies: async (cookies) => calls.push(cookies.length) };
  await session.loginAndHydratePanelOnce(context, page, { wsFrames: 0 });
  assert.deepEqual(calls, [1, 'https://example.test/panel']);
});

test('exportador seleciona o escopo e retorna a captura do painel', async () => {
  const raw = JSON.stringify({ BTCUSDT: { price: 100, description: 'x'.repeat(100) } });
  const settings = [];
  let evaluateCount = 0;
  const page = {
    url: () => 'https://example.test/panel',
    evaluate: async (_fn, args) => {
      evaluateCount++;
      if (evaluateCount === 2) return true;
      if (evaluateCount === 3) { settings.push(args); return { copied: true, limitVia: 'all' }; }
      if (evaluateCount === 4) return { raw, via: 'CLIPBOARD_API' };
      return undefined;
    }
  };
  const exporter = createPanelExporter({
    EASSETS_PANEL_URL: 'https://example.test/panel', EASSETS_JSON_FORMAT: 'compacted', EASSETS_CANDLES_LIMIT: 1,
    WANT_ALL_COINS: true, TARGET_COIN_LIMIT: 600, sleep, log: noOp
  });
  assert.deepEqual(await exporter.triggerPanelJsonModalAndCapture(page, {}), { raw, via: 'CLIPBOARD_API' });
  assert.deepEqual(settings, [{ wantAll: true, targetLimit: 600, jsonFormat: 'compacted', candlesLimit: 1 }]);
});

test('rastreador publica matriz e sessões para mais de 500 moedas', async (t) => {
  const snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), 'encryptos-rtdb-ipc-'));
  t.after(() => fs.rmSync(snapshotDir, { recursive: true, force: true }));
  const snapshotPath = path.join(snapshotDir, 'standardized_latest.json');
  const writes = [];
  const fbRequest = async (path, method, body) => { writes.push({ path, method, body }); return { ok: true }; };
  const common = {
    fbRequest, log: noOp, r2: (n) => Number.isFinite(n) ? Number(n.toFixed(2)) : 0,
    MAX_COMPACT_ML_HISTORY: 300, TOP3_LIMIT: 3, MAX_ACTIVE_TRACKERS: 9, SYMBOL_COOLDOWN_SEC: 3600
  };
  const ml = createMlTracker(common);
  const tracker = createSessionTracker({
    ...common, normSym: (s) => s.toUpperCase(),
    numScalar: (v, fallback = null) => Number.isFinite(parseFloat(v)) ? parseFloat(v) : fallback,
    clamp1: (v) => Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0,
    SKIP_META_KEYS: new Set(['schema']), MATRIX_COLS: Array.from({ length: 42 }, (_, i) => `c${i}`),
    LEGACY_COINS_CAP: 64, updateTop3TrackerAndMl: ml.updateTop3TrackerAndMl, snapshotPath
  });
  const raw = { BTCUSDT: { price: 100, 'exp:5m': 1 } };
  for (let i = 0; i < 510; i++) raw[`COIN${i}USDT`] = {
    price: i + 1, 'exp:1m': 2, 'exp:5m': 3, 'exp:1h': 4, 'oi_trend:5m': 2,
    'lsr_trend:5m': -2, 'trades_second:1m': 50, 'trades_second:30m': 20,
    'trades_level:1m': 2, 'range_level:5m': 4, 'rsi:5m': 55
  };
  const sessions = { startedAt: Date.now(), ticks: 0, lastSaveTs: 0, bySym: {} };
  const mlState = await ml.loadInitialMlTrackerState();
  const result = await tracker.processAllCoinsSessionsAndPublish(JSON.stringify(raw), 'TEST', sessions, mlState);
  assert.equal(result.totalMatrixCoins, 511);
  assert.equal(Object.keys(sessions.bySym).length, 510);
  const payload = writes.find((w) => w.path === 'standardized_latest').body;
  assert.equal(payload.schema, 'encryptos.eassets.v2.matrix500');
  assert.equal(Object.keys(payload.matrix.rows).length, 511);
  assert.equal(Object.keys(payload.coins).length, 64);
  assert.equal(mlState.top3Now.length, 3);

  assert.equal(fs.existsSync(snapshotPath), true, 'collector must publish a local snapshot for the notifier');
  const localSnapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  assert.equal(localSnapshot.ts, payload.ts);
  assert.equal(Object.keys(localSnapshot.matrix.rows).length, 511);
});

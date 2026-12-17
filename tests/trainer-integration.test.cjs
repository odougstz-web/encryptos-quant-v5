'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

process.env.FIREBASE_DB_URL = 'https://firebase.example.test';
process.env.SUPABASE_URL = 'https://supabase.example.test';
process.env.SUPABASE_KEY = 'sb_secret_example';
process.env.ML_MAX_COINS = '8';
const trainer = require('../cloud-worker/ml-trainer.js');

test('headers Supabase: chave moderna só em apikey e falhas REST são propagadas', async () => {
  assert.deepEqual(trainer.sbHeaders(), { apikey: 'sb_secret_example' });
  const legacy = JSON.parse(execFileSync(process.execPath, ['-e', "process.stdout.write(JSON.stringify(require('./cloud-worker/ml-trainer.js').sbHeaders()))"], {
    cwd: require('node:path').join(__dirname, '..'), env: { ...process.env, SUPABASE_KEY: 'eyJ-test' }, encoding: 'utf8'
  }));
  assert.equal(legacy.Authorization, 'Bearer eyJ-test');
  assert.equal(legacy.apikey, 'eyJ-test');
  const original = global.fetch;
  try {
    global.fetch = async () => ({ ok: false, status: 403, text: async () => 'denied' });
    const validSample = {
      id: 'x', symbol: 'BTCUSDT', tf: '15m', candle_time: 1700000000,
      entry_price: 1, mfe_pct: 0, mae_pct: 0, net_pct: 0,
      y_win: 1, y_mega: 0, label: 'WIN', vec16: new Array(16).fill(0)
    };
    await assert.rejects(trainer.sbInsert('ml_samples', [validSample], true), /403/);
    await assert.rejects(trainer.sbFetchRecentSamples(), /403/);
    await assert.rejects(trainer.fbReq('ml_brain_live', 'PUT', {}), /403/);
  } finally { global.fetch = original; }
});

test('treina, grava nas tabelas e publica no Firebase com dados sintéticos', async () => {
  const original = global.fetch;
  const writes = [];
  try {
    global.fetch = async (url, options = {}) => {
      const u = new URL(url);
      if (u.hostname === 'data-api.binance.vision') {
        const tf = u.searchParams.get('interval');
        const interval = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400 }[tf];
        const last = 1800000000;
        const candles = Array.from({ length: 320 }, (_, i) => {
          const time = last - (320 - i) * interval;
          const close = 100 + i * 0.1 + (i % 7 === 0 ? 1 : 0);
          return [time * 1000, close - .1, close + .4, close - .3, close, 100, 0, 10000, i % 7 === 0 ? 400 : 100, 0, 6000];
        });
        return { ok: true, json: async () => candles };
      }
      if (u.hostname === 'firebase.example.test') {
        if (options.method !== 'GET') writes.push({ path: u.pathname, body: JSON.parse(options.body) });
        return { ok: true, json: async () => null };
      }
      if (u.hostname === 'supabase.example.test') {
        assert.equal(options.headers.apikey, 'sb_secret_example');
        assert.equal(options.headers.Authorization, undefined);
        if (options.method === 'POST') writes.push({ path: u.pathname, body: JSON.parse(options.body) });
        return { ok: true, json: async () => [] };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };
    await trainer.main();
    assert(writes.some(x => x.path === '/rest/v1/ml_samples' && x.body.length));
    assert(writes.some(x => x.path === '/rest/v1/ml_models'));
    const brain = writes.find(x => x.path.endsWith('/ml_brain_live.json')).body;
    assert.equal(brain.isRealTrainedModel, true);
    assert.equal(brain.winModel.weights.length, 16);
    assert(brain.trainCount >= 10 && brain.oosTestCount >= 3);
    assert(brain.trainCount < Math.floor(brain.totalSamplesInDb * 0.7), 'OOS needs a temporal embargo');
    assert.equal(brain.megaBrainVersion, '1.0.0');
    assert(brain.agentAuditSamplesCount > 0, 'historical samples must carry the shared 12-agent audit');
    assert.equal(brain.agentConfluence.train.sampleCount + brain.agentConfluence.oos.sampleCount, brain.agentAuditSamplesCount);
    assert.deepEqual(Object.keys(brain.modelsByStrategy).sort(), ['E1', 'E2', 'E3']);
  } finally { global.fetch = original; }
});

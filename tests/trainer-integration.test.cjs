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
    await assert.rejects(trainer.sbInsert('ml_samples', [{ id: 'x' }], true), /403/);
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
  } finally { global.fetch = original; }
});

test('normaliza URLs de projeto Supabase e rejeita formatos inválidos antes do acesso', () => {
  const normalize = trainer.normalizeSupabaseUrl;
  assert.equal(normalize(' "example.supabase.co/rest/v1/ml_samples/" '), 'https://example.supabase.co');
  assert.equal(normalize('abcdefghijklmno12345'), 'https://abcdefghijklmno12345.supabase.co');
  for (const value of ['SUPABASE_URL=https://example.supabase.co', 'https://https://example.supabase.co',
    'https://user:password@example.supabase.co', 'http://example.supabase.co', 'https://example.supabase.co?key=secret']) {
    assert.equal(normalize(value), '');
  }
});

test('não gera rótulo quando há uma lacuna no horizonte futuro', () => {
  const candles = Array.from({ length: 320 }, (_, i) => {
    const time = 1700000000 + i * 300;
    const close = 100 + i * 0.1 + (i % 7 === 0 ? 1 : 0);
    return { time, open: close - .1, high: close + .4, low: close - .3, close,
      volume: 10000, trades: i % 7 === 0 ? 400 : 100, takerBuyVol: 6000 };
  });
  const missingTime = candles[150].time;
  const crossesGap = row => row.candle_time < missingTime && row.candle_time + 48 * 300 >= missingTime;
  assert(trainer.mineCausalSamplesForTf('SOLUSDT', '5m', candles, candles).some(crossesGap));
  const withGap = candles.filter(candle => candle.time !== missingTime);
  const samples = trainer.mineCausalSamplesForTf('SOLUSDT', '5m', withGap, candles);
  assert(samples.length > 0);
  assert.equal(samples.some(crossesGap), false);
});

test('indisponibilidade das velas preserva o modelo publicado', async () => {
  const original = global.fetch;
  const writes = [];
  try {
    global.fetch = async (url, options = {}) => {
      const u = new URL(url);
      if (u.hostname === 'firebase.example.test') {
        if (options.method !== 'GET') writes.push(u.pathname);
        return { ok: true, json: async () => null };
      }
      if (u.hostname === 'supabase.example.test' && options.method === 'POST') {
        writes.push(u.pathname);
      }
      return { ok: false, status: 503, text: async () => 'unavailable' };
    };
    await assert.rejects(trainer.main(), /Nenhuma série de velas disponível/);
    assert.deepEqual(writes, []);
  } finally { global.fetch = original; }
});

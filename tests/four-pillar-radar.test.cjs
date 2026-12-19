'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const Radar = require('../js/strategy/four-pillar-radar.js');
const Worker = require('../cloud-worker/telegram-top3-notifier.js');

function strongRaw(overrides = {}) {
  return {
    price: 100,
    'price:1m': [99, 99.2, 99.5, 99.7, 100],
    'price_change:1D': 2,
    'trades_second:1m': [4, 4, 4, 4, 9],
    'trades_level:1m': 2,
    'trades_level:5m': 2,
    'oi:5m': 2500000,
    'oi_trend:5m': 6,
    'oi_trend:4h': 3,
    'lsr:5m': 1.1,
    'lsr_trend:5m': -3,
    'lsr_trend:4h': -1,
    'exp:5m': 3,
    'exp:15m': 2,
    'exp_btc:5m': 3,
    'exp_btc:1h': 2,
    'rsi:5m': 55,
    'rsi:15m': 56,
    'range_level:5m': 4,
    'range_level:15m': 4,
    'range_level:1h': 4,
    funding_rate: 0.0001,
    ...overrides
  };
}

test('browser Wyckoff scanner delegates to the same pure four-pillar scorer used by Cloud', () => {
  const sandbox = { EncryptosFourPillarRadar: Radar, EncryptosParts: {} };
  vm.runInNewContext(read('js/strategy/wyckoff-rules.js'), sandbox, { filename: 'wyckoff-rules.js' });
  const browserApi = sandbox.EncryptosParts.terminalWyckoff({
    cleanSeries: Radar.cleanSeries,
    lastVal: Radar.lastVal,
    state: { livePrices: {}, liveFundingMap: {} }
  });
  const raw = strongRaw();
  const browser = browserApi.scoreAssetFourPillars('RADAR1USDT', raw, null);
  const cloud = Radar.scoreAssetFourPillars('RADAR1USDT', raw, null);
  assert.deepEqual(JSON.parse(JSON.stringify(browser)), JSON.parse(JSON.stringify(cloud)));
  assert.equal(cloud.ignitionLong >= 72, true);
  assert.equal(cloud.isExhausted, false);
});

test('Cloud candidate basket matches AutoLoop ranking, quarantine, exhaustion, learned profile fill and fallback', () => {
  const profiles = {
    RADAR1USDT: { symbol: 'RADAR1USDT', status: 'APPROVED_A_PLUS', confidence: 90, bestTf: '5m' },
    QUARUSDT: { symbol: 'QUARUSDT', status: 'QUARANTINE', confidence: 45, bestTf: '15m' },
    LEARNEDUSDT: { symbol: 'LEARNEDUSDT', status: 'APPROVED', confidence: 80, bestTf: '15m' }
  };
  const coins = {
    RADAR1USDT: strongRaw(),
    QUARUSDT: strongRaw(),
    EXHAUSTUSDT: strongRaw({ 'rsi:5m': 82 }),
    BTCUSDT: strongRaw()
  };
  const selected = Worker.pickAutoLoopCandidates(
    coins,
    profiles,
    { useLearnedProfiles: true, skipQuarantinedCoins: true, radarAutoLoopMaxCoinsPerCycle: 3, radarAutoLoopDedupeWindowMs: 2700000 },
    {}
  );
  assert.deepEqual(selected.map((row) => row.symbol), ['RADAR1USDT', 'LEARNEDUSDT', 'SOLUSDT']);
  assert.equal(selected.every((row) => row.side === 'LONG'), true);
  assert.equal(selected[0].learnedProfile.status, 'APPROVED_A_PLUS');
  assert.equal(selected.some((row) => row.symbol === 'QUARUSDT'), false);
  assert.equal(selected.some((row) => row.symbol === 'EXHAUSTUSDT'), false);
  assert.equal(selected.some((row) => row.symbol === 'BTCUSDT'), false);

  const cooldown = Worker.pickAutoLoopCandidates(
    coins,
    profiles,
    { useLearnedProfiles: true, skipQuarantinedCoins: true, radarAutoLoopMaxCoinsPerCycle: 2, radarAutoLoopDedupeWindowMs: 2700000 },
    { RADAR1USDT: Date.now() }
  );
  assert.equal(cooldown.some((row) => row.symbol === 'RADAR1USDT'), false);
});

test('Radar-only candidates carry their own qualification gate without overriding Cloud or SuperPanel sources', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(worker, /mergeOpportunities\(shortlistPack, paperRows, cfg, tgState\.watching, radarAutoLoopCandidates\)/);
  assert.match(worker, /sources\.includes\('RADAR_AUTO_LOOP'\) && !sources\.includes\('CLOUD'\) && !sources\.includes\('SUPER_PANEL'\)/);
  assert.match(worker, /extras\.radarAutoLoopOnly && prelimSide === 'LONG' && !adaptiveRadarQualified/);
  assert.match(worker, /sources\.includes\('RADAR_AUTO_LOOP'\)[\s\S]{0,220}radarAutoLoopLastTriggered\[sym\] = Date\.now\(\)/);
});

test('operational universe uses the native rank, verified HFT floor and does not open on Radar alone',()=>{
 const enforce=require('../cloud-worker/telegram-top3-notifier.js').enforceNativePaperUniverse;
 const fixture={
   A:{__panelRank:35,'trades_second:1m':12.55},
   B:{__panelRank:36,'trades_second:1m':20},
   C:{__panelRank:0,'trades_second:1m':20},
   D:{__panelRank:5,'trades_second:1m':12.5},
   E:{__panelRank:5,'trades_second:1m':20}
 };
 const q=Object.keys(fixture).concat('MISSING').map(symbol=>({symbol,side:'LONG',sources:symbol==='E'?['RADAR_AUTO_LOOP']:['CLOUD']}));
 assert.deepEqual(enforce(q,fixture).map(r=>r.symbol),['A']);
});

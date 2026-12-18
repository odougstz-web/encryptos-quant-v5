'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveOperationalEnabled,
  resolveDailyTradeCap,
  shouldSendPeriodicAnalysis,
  buildPeriodicMarketBrief
} = require('../cloud-worker/telegram-top3-notifier.js');

test('PAPER test mode removes only the daily entry-count cap', () => {
  assert.equal(resolveDailyTradeCap({ maxTradesPerDay: 3 }, true), 0);
  assert.equal(resolveDailyTradeCap({ maxTradesPerDay: 3 }, false), 3);
  assert.equal(resolveDailyTradeCap({ maxTradesPerDay: 9 }, false), 9);
  assert.equal(resolveDailyTradeCap({}, false), 3);
});

test('PAPER test mode activates only when the Desk operational flag is absent', () => {
  assert.equal(resolveOperationalEnabled(null, true), true);
  assert.equal(resolveOperationalEnabled({}, true), true);
  assert.equal(resolveOperationalEnabled({ operational: { paused: false } }, true), true);
  assert.equal(resolveOperationalEnabled({ operational: { paused: true } }, true), false);
  assert.equal(resolveOperationalEnabled({ operational: { enabled: false } }, true), false);
  assert.equal(resolveOperationalEnabled({}, false), false);
});

test('periodic analysis respects its interval and retries after the interval', () => {
  const interval = 30 * 60 * 1000;
  assert.equal(shouldSendPeriodicAnalysis(0, 100000, interval), true);
  assert.equal(shouldSendPeriodicAnalysis(100000, 100000 + interval - 1, interval), false);
  assert.equal(shouldSendPeriodicAnalysis(100000, 100000 + interval, interval), true);
});

test('periodic Telegram brief explains Paper test mode, safeguards and shortlisted coins', () => {
  const message = buildPeriodicMarketBrief({
    now: 1790000000000,
    cfg: {
      paperTestMode: true,
      botActive: true,
      maxOpenPositions: 6,
      maxDailyDdPct: 1.5,
      engineTf: '15m'
    },
    btcRegime: { label: 'Neutral' },
    opportunities: [{ symbol: 'SUIUSDT' }, { symbol: 'SOLUSDT' }],
    radarCandidates: [{ symbol: 'SUIUSDT', radarScore: 86, learnedProfile: { confidence: 78 } }],
    coins: { SUIUSDT: { price: 1.2345 } },
    watchingCount: 2,
    signalsSent: 1
  });

  assert.match(message, /PAPER TESTE/);
  assert.match(message, /SUIUSDT/);
  assert.match(message, /radar 86\/100/);
  assert.match(message, /perfil 78%/);
  assert.match(message, /sem teto de quantidade/);
  assert.match(message, /até 6 posições abertas/);
  assert.match(message, /disjuntor diário/);
  assert.match(message, /reserva atômica no ledger/);
});

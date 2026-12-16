'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const CloudWorker = require('../cloud-worker/telegram-top3-notifier.js');

test('Cloud worker defaults to the same LTB and Median20 switches as the Desk', () => {
  const cfg = CloudWorker.mergeRuntimeConfig({ operational: { paused: true } });
  assert.equal(cfg.requireLtbBreak, false);
  assert.equal(cfg.requireMedian20, true);
});

test('legacy unlimited cap created by the disabled Desk field migrates to six positions', () => {
  const cfg = CloudWorker.mergeRuntimeConfig({
    operational: { paused: true },
    maxOpenPositions: 0
  });
  assert.equal(cfg.maxOpenPositions, 6);
});

test('schema v2 keeps an explicitly selected unlimited position cap', () => {
  const cfg = CloudWorker.mergeRuntimeConfig({
    operational: { paused: true },
    deskControlSchemaVersion: 2,
    maxOpenPositions: 0
  });
  assert.equal(cfg.maxOpenPositions, 0);
});

test('Desk LTB requirement blocks a signal when none of the Desk timeframes is broken', () => {
  const blocked = CloudWorker.evaluateDeskSignalFilters({
    requireLtbBreak: true,
    ltbBreakAvailable: false,
    ltbBreakTimeframes: [],
    requireMedian20: false,
    aboveMedian20: true
  });
  const passed = CloudWorker.evaluateDeskSignalFilters({
    requireLtbBreak: true,
    ltbBreakAvailable: true,
    ltbBreakTimeframes: ['1h'],
    requireMedian20: false,
    aboveMedian20: false
  });

  assert.equal(blocked.ok, false);
  assert.equal(blocked.veto, 'ltb_break_required_not_fresh');
  assert.deepEqual(blocked.metrics.ltbBreakTimeframes, []);
  assert.deepEqual(passed.metrics.ltbBreakTimeframes, ['1h']);
  assert.equal(passed.ok, true);
});

test('Desk Median20 requires price above the median plus one of the configured flow confirmations', () => {
  const noActivity = CloudWorker.evaluateDeskSignalFilters({
    requireLtbBreak: false,
    requireMedian20: true,
    aboveMedian20: true,
    tradesMedianRatio: 1.09,
    volumeMedianRatio: 1.19,
    tps1: 11.9
  });
  const tradesPass = CloudWorker.evaluateDeskSignalFilters({
    requireMedian20: true,
    aboveMedian20: true,
    tradesMedianRatio: 1.1,
    volumeMedianRatio: 1,
    tps1: 1
  });
  const volumePass = CloudWorker.evaluateDeskSignalFilters({
    requireMedian20: true,
    aboveMedian20: true,
    tradesMedianRatio: 1,
    volumeMedianRatio: 1.2,
    tps1: 1
  });
  const tpsPass = CloudWorker.evaluateDeskSignalFilters({
    requireMedian20: true,
    aboveMedian20: true,
    tradesMedianRatio: 1,
    volumeMedianRatio: 1,
    tps1: 12
  });
  const belowMedian = CloudWorker.evaluateDeskSignalFilters({
    requireMedian20: true,
    aboveMedian20: false,
    tradesMedianRatio: 2,
    volumeMedianRatio: 2,
    tps1: 20
  });

  assert.equal(noActivity.ok, true);
  assert.equal(noActivity.median20Passed, true);
  assert.equal(noActivity.activityConfirmed, false);
  assert.equal(noActivity.veto, null);
  assert.equal(tradesPass.ok, true);
  assert.equal(volumePass.ok, true);
  assert.equal(tpsPass.ok, true);
  assert.equal(belowMedian.ok, false);
});


test('Desk sends both hard filters through the shared Engine Control contract and versions saved settings', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'desk.html'), 'utf8');
  const engine = fs.readFileSync(path.join(__dirname, '..', 'js/core/engine-control-config.js'), 'utf8');
  const paper = fs.readFileSync(path.join(__dirname, '..', 'js/core/paperbot-telegram-live.js'), 'utf8');

  assert.match(html, /deskControlSchemaVersion:2/);
  assert.match(html, /rawControl\.strategy\.requireLtbBreak=\$id\('cReqLtb'\)\.checked/);
  assert.match(html, /rawControl\.strategy\.requireMedian20=\$id\('cReqMed'\)\.checked/);
  assert.match(engine, /requireLtbBreak: c\.strategy\.requireLtbBreak/);
  assert.match(engine, /requireMedian20: c\.strategy\.requireMedian20/);
  assert.match(paper, /cfg\.requireLtbBreak = strategy\.requireLtbBreak === true/);
  assert.match(paper, /cfg\.requireMedian20 = strategy\.requireMedian20 !== false/);
});

test('Desk and Cloud load the same LTB/Median20 technical pack', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const desk = fs.readFileSync(path.join(__dirname, '..', 'desk.html'), 'utf8');
  const worker = fs.readFileSync(path.join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
  assert.ok(desk.includes('desk-technical-pack.js'));
  assert.ok(desk.includes('var api=window.EncryptosDeskTechnicalPack;'));
  assert.ok(desk.includes('api.calcTechPack(candles,tf)'));
  assert.ok(worker.includes("require('../js/market/desk-technical-pack.js')"));
  assert.ok(worker.includes('DeskTechnicalPack.calcTechPack(item.rows, item.timeframe)'));
  assert.ok(worker.includes('ltbBreakTimeframes'));
});

test('shared Desk technical pack executes on candle data and returns all audit series', () => {
  const technical = require('../js/market/desk-technical-pack.js');
  const candles = [];
  for (let i = 0; i < 220; i++) {
    const base = 100 + Math.sin(i / 7) * 2 + Math.sin(i / 19) * 4 + i * 0.025;
    const open = base - Math.sin(i / 3) * 0.25;
    const close = base + Math.cos(i / 5) * 0.3;
    candles.push({
      time: 1700000000 + i * 300,
      open,
      high: Math.max(open, close) + 0.7 + (i % 4) * 0.03,
      low: Math.min(open, close) - 0.7 - (i % 3) * 0.02,
      close,
      volume: 1000 + (i % 11) * 25,
      takerBuyVol: 530 + (i % 7) * 12
    });
  }
  const pack = technical.calcTechPack(candles, '5m');
  assert.equal(pack.tf, '5m');
  assert.equal(pack.ema29.length, candles.length);
  assert.equal(pack.ema46.length, candles.length);
  assert.equal(pack.med20.length, candles.length);
  assert.equal(Number.isFinite(pack.med20[0]), true);
  assert.equal(Number.isFinite(pack.takerRatio), true);
  assert.ok(Object.prototype.hasOwnProperty.call(pack, 'ltb'));
  assert.ok(Object.prototype.hasOwnProperty.call(pack, 'lta'));
});

test('Cloud audit runs the same F1-F6 5m metrics and records the two hard Desk filters', () => {
  const source = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'cloud-worker/telegram-top3-notifier.js'),
    'utf8'
  );
  assert.match(source, /phaseApi\.evaluateCoinPhases\(/);
  assert.match(source, /fetchKlinesResilient\(sym, '5m', cfg\.engineCandlesLimit\)/);
  assert.match(source, /deskFilters\.ltbPassed/);
  assert.match(source, /deskFilters\.median20Passed/);
  assert.match(source, /deskFilters: Object\.assign\(\{\}, deskFilters/);
});

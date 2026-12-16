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

test('Desk LTB requirement blocks a signal without a fresh directional break', () => {
  const blocked = CloudWorker.evaluateDeskSignalFilters({
    requireLtbBreak: true,
    freshLtbForSide: false,
    requireMedian20: false,
    aboveMedian20: true
  });
  const passed = CloudWorker.evaluateDeskSignalFilters({
    requireLtbBreak: true,
    freshLtbForSide: true,
    requireMedian20: false,
    aboveMedian20: false
  });

  assert.equal(blocked.ok, false);
  assert.equal(blocked.veto, 'ltb_break_required_not_fresh');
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

  assert.equal(noActivity.ok, false);
  assert.equal(noActivity.veto, 'median20_hft_confirmation_required');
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

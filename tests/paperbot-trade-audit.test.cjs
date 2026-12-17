'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const audit = require('../js/core/paperbot-trade-audit.js');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('range extrema use candle high/low with the correct LONG and SHORT direction', () => {
  const long = { entry: 100, side: 'LONG', maxFavorablePct: 0, maxAdversePct: 0 };
  const short = { entry: 100, side: 'SHORT', maxFavorablePct: 0, maxAdversePct: 0 };

  assert.equal(audit.updateExtrema(long, 110, 96, 1700000000000, 'BINANCE_1M_KLINE'), true);
  assert.equal(long.maxFavorablePct, 10);
  assert.equal(long.maxAdversePct, 4);
  assert.equal(long.extremaSource, 'BINANCE_1M_KLINE');

  assert.equal(audit.updateExtrema(short, 106, 90, 1700000060000, 'BINANCE_1M_KLINE'), true);
  assert.equal(short.maxFavorablePct, 10);
  assert.equal(short.maxAdversePct, 6);
});

test('range extrema are monotonic and reject invalid or pre-entry data', () => {
  const position = { entry: 100, side: 'LONG', openedAt: 1700000000000, maxFavorablePct: 5, maxAdversePct: 2 };
  assert.equal(audit.updateExtrema(position, 103, 99, 1700000060000, 'BINANCE_1M_KLINE'), true);
  assert.equal(position.maxFavorablePct, 5);
  assert.equal(position.maxAdversePct, 2);
  assert.equal(audit.updateExtrema(position, 103, 99, 1700000060000, 'BINANCE_1M_KLINE'), false);
  assert.equal(audit.updateExtrema(position, 0, 99, 1700000120000), false);
  assert.equal(audit.updateExtrema(position, 105, 95, 1699999940000), false);
});

test('partial quantity treats Desk percentages as percentages, not fractions', () => {
  assert.equal(audit.calculatePartialQuantity(100, 100, 25), 25);
  assert.equal(audit.calculatePartialQuantity(100, 40, 25), 25);
  assert.equal(audit.calculatePartialQuantity(100, 40, 75), 40);
  assert.equal(audit.calculatePartialQuantity(100, 100, 0), 0);
  assert.equal(audit.calculatePartialQuantity(100, 100, 100), 75);
});

test('closed-trade accounting audit distinguishes reconciled, inconsistent and legacy-incomplete records', () => {
  assert.equal(audit.auditClosedTrade({ grossUsd: 10, feesUsd: 0.15, netUsd: 9.85 }).status, 'OK');
  const mismatch = audit.auditClosedTrade({ grossUsd: 10, feesUsd: 0.15, netUsd: 8 });
  assert.equal(mismatch.status, 'REVIEW');
  assert.ok(Math.abs(mismatch.differenceUsd - (-1.85)) < 0.0001);
  assert.equal(audit.auditClosedTrade({ grossUsd: null, feesUsd: null, netUsd: 5 }).status, 'INCOMPLETE');
});

test('Paper Bot applies Desk partial trigger, persists full entry lineage, range extrema and accounting diagnostics', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.match(source, /partialTriggerRoePct/);
  assert.match(source, /realizePartial\(pos, 'ROE_PARTIAL'/);
  assert.match(source, /sourcePipeline: pos\.sourcePipeline/);
  assert.match(source, /deskFilterEvidence: pos\.deskFilterEvidence/);
  assert.match(source, /rec\.accountingAudit = TRADE_AUDIT\.auditClosedTrade\(rec\)/);
  assert.match(source, /pollRangeExtrema/);
  assert.match(source, /stopObservedPrice/);
  assert.match(source, /Partials_JSON/);
  assert.ok(source.includes('closeIfFullyReduced(pos, price)'));
});

test('Paper Bot loads audit helpers before the live manager without changing strategy or Collector scripts', () => {
  const html = read('index.html');
  assert.match(html, /paperbot-trade-audit\.js[^\n]*\n\s*<script src="\.\/js\/core\/paperbot-telegram-live\.js/);
  assert.match(html, /paperbot-telegram-live\.js\?v=1\.0\.4/);
  const source = read('js/core/paperbot-telegram-live.js');
  assert.match(source, /BINANCE_1M_KLINE/);
  assert.match(source, /maxFavorableSource/);
  assert.match(source, /maxAdverseSource/);
  assert.match(source, /Observed extrema do not trigger stops/);
});

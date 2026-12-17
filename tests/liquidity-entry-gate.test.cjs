'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const SuperPanel = require('../js/ui/super-ensemble-panel.js');

const now = 1_800_000_000_000;
const baseSnapshot = (overrides = {}) => ({
  ok: true,
  ts: now,
  sourceCount: 3,
  sources: ['BINANCE_PERP', 'OKX_PERP', 'BYBIT_PERP'],
  fundingRate: 0,
  executableDepth: { total2PctUsd: 30000, slippageRiskTag: 'NORMAL' },
  bidNearUsd: 90000,
  askNearUsd: 70000,
  topAskWalls: [],
  topBidWalls: [],
  pocketState: {},
  ...overrides
});

const evaluate = (snapshot, side = 'LONG', entry = 100, stop = 98) =>
  SuperPanel.evaluateLiquidityEntryGate(side, entry, stop, snapshot, now);

test('liquidity gate reports missing, stale and low-source snapshots without treating unknown as healthy or blocking entries', () => {
  const missing = evaluate(null);
  const stale = evaluate(baseSnapshot({ ts: now - 76000, executableDepth: { total2PctUsd: 1000 } }));
  const lowSources = evaluate(baseSnapshot({ sourceCount: 1, sources: ['BINANCE_PERP'], executableDepth: { total2PctUsd: 1000 } }));

  assert.equal(missing.allowed, true);
  assert.equal(missing.status, 'UNAVAILABLE');
  assert.equal(stale.allowed, true);
  assert.equal(stale.status, 'STALE');
  assert.equal(lowSources.allowed, true);
  assert.equal(lowSources.status, 'LOW_SOURCE_COVERAGE');
});

test('liquidity gate vetoes confirmed thin executable depth only with fresh multi-source evidence', () => {
  const result = evaluate(baseSnapshot({ executableDepth: { total2PctUsd: 8999 } }));
  assert.equal(result.allowed, false);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'executable_depth_below_9k');
});

test('liquidity gate vetoes extreme funding against the intended direction', () => {
  const long = evaluate(baseSnapshot({ fundingRate: 0.00045 }));
  const short = evaluate(baseSnapshot({ fundingRate: -0.00045 }), 'SHORT');
  assert.equal(long.allowed, false);
  assert.equal(short.allowed, false);
  assert.equal(long.reasonCode, 'funding_extreme_against_entry');
  assert.equal(short.reasonCode, 'funding_extreme_against_entry');
});

test('liquidity gate blocks a dominant firm opposing wall with less than 1.25R corridor', () => {
  const result = evaluate(baseSnapshot({
    topAskWalls: [{ price: 101, distPct: 1, usd: 200000, isFirm: true, isSpoofSuspect: false }]
  }));
  assert.equal(result.allowed, false);
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.reasonCode, 'firm_opposing_wall_blocks_corridor');
  assert.ok(result.corridorRR < 1.25);
});

test('liquidity gate ignores spoof-suspect and non-firm walls', () => {
  const result = evaluate(baseSnapshot({
    topAskWalls: [
      { price: 100.5, distPct: 0.5, usd: 300000, isFirm: false, isSpoofSuspect: true },
      { price: 101, distPct: 1, usd: 250000, isFirm: false, isSpoofSuspect: false }
    ]
  }));
  assert.equal(result.allowed, true);
  assert.equal(result.status, 'PASS');
  assert.equal(result.nearestFirmWall, null);
  assert.equal(result.skippedSpoofWalls, 1);
});

test('liquidity gate treats a long air pocket as favorable expansion fuel, not a thin-book veto', () => {
  const result = evaluate(baseSnapshot({
    pocketState: { airPocketAbove: true },
    executableDepth: { total2PctUsd: 30000 }
  }));
  assert.equal(result.allowed, true);
  assert.equal(result.status, 'AIR_POCKET_FAVORABLE');
  assert.equal(result.reasonCode, 'favorable_air_pocket');
  assert.equal(result.airPocket, true);
});

test('Paper Trade audit evidence carries liquidity diagnostics through local and Cloud payload builders', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const panel = read('js/ui/super-ensemble-panel.js');
  const cloud = read('cloud-worker/telegram-top3-notifier.js');
  const paperbot = read('js/core/paperbot-telegram-live.js');
  const index = read('index.html');

  assert.ok(panel.includes('evaluateLiquidityEntryGate(\'LONG\', entry, stop, liqSnap, Date.now())'));
  assert.ok(panel.includes('liquidityDecision: liquidityDecision'));
  assert.ok(panel.includes('liquidity: auditedItem.liquidityDecision || null'));
  assert.ok(cloud.includes('liquidity: audited.liquidityDecision || null'));
  assert.ok(paperbot.includes('audit.liquidity && typeof audit.liquidity === \'object\''));
  assert.ok(paperbot.includes('Liquidez na entrada'));
  assert.ok(paperbot.includes('liquidity.ageMs !== null && liquidity.ageMs !== undefined'));
  assert.ok(paperbot.includes('liquidity.reason || \'Liquidez não capturada nesta operação.\''));
  assert.ok(index.includes('paperbot-telegram-live.js?v=1.0.4'));
});

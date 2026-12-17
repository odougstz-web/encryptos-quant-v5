'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('adaptive timeframe learner requires meaningful IS/OOS samples', () => {
  const source = read('js/ml/adaptive-tf-learner.js');
  assert.match(source, /const minTrades = 20/);
  assert.match(source, /oosClosed < 5/);
  assert.match(source, /Number\(s\.totalExec \|\| 0\) >= 20/);
  assert.match(source, /oosTrades >= 5/);
  assert.match(source, /sampleReliability = Math\.min\(1,/);
  assert.match(source, /st\.totalExec >= 40/);
});

test('Cloud Telegram uses a fresh approved profile only to choose a 5m/15m trigger', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /fbReq\('learned_profiles', 'GET'\)/);
  assert.match(source, /learnedProfile: learnedProfilesNode\?\.\[sym\]/);
  assert.match(source, /learned\?\.status === 'APPROVED'/);
  assert.match(source, /Number\(learnedStats\.totalExec \|\| 0\) >= 20/);
  assert.match(source, /Number\(learnedStats\.oosNetPct \|\| 0\) > 0/);
  assert.match(source, /const profileTimeframe = learnedTf && learnedIsFresh && learnedIsReliable && learnedHasEvidence \? learnedTf : null/);
  assert.match(source, /EngineControlConfig\.resolveTimeframes\(cfg\.engineControl\?\.mtf\?\.entryTf \|\| cfg\.engineTf, profileTimeframe, cfg\.engineControl\)/);
  assert.match(source, /const tf = cfg\.mtfEnabled \? layers\.entryTf/);
  assert.match(source, /macroTfList = \[\.\.\.new Set\(\[layers\.macroPrimaryTf, layers\.macroSecondaryTf, layers\.confirmationTf\]\)\]/);
  assert.match(source, /macroVeto/);
  assert.match(source, /btcCandlesForTf/);
});

test('Cloud confirmation remains downstream of the shared Paper strategy engine', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /SharedE123Decision\.classifyBucket/);
  assert.match(source, /SharedE123Decision\.evaluateEngines/);
  assert.match(source, /oiAvailable/);
  assert.match(source, /id: 'LSR'/);
  assert.match(source, /fundingRate !== null/);
  assert.match(source, /const oosApproved = resolveOosApproval\(/);
  assert.match(source, /route\.isRootEntry && route\.rootFivePillarsApproved/);
  assert.match(source, /macroVeto/);
  const shared = read('js/strategy/shared-e123-decision.js');
  assert.match(shared, /oi >= 0\.35/);
  assert.match(shared, /hftAlive/);
  assert.match(shared, /E3_NEW_OPPORTUNITY/);
});

test('Cloud E1/E2/E3 router delegates strategy selection to the Paper shared engine', () => {
  const { classifyAndRouteStrategy } = require('../cloud-worker/telegram-top3-notifier.js');
  const makeBar = (overrides = {}) => ({
    atr14: 1, boxLow12: 100, boxHigh12: 110, sup24: 100, res24: 120,
    shelfLow6: 102, shelfHigh6: 115, ema21: 105, ema50: 102,
    distEma29Pct: 0.5, chartRangeLvl: 4,
    closedBar: { open: 100, high: 101, low: 99.9, close: 100.8 },
    lowerWickPct: 45, upperWickPct: 12,
    closedBarBull: true, closedBarBear: false,
    closedBarTakerLong: 1.15, closedBarTakerShort: 1.0,
    ...overrides
  });
  const makeBase = (overrides = {}) => ({
    side: 'LONG', curPrice: 100.8, barInfo: makeBar(),
    accum: { maxRng: 3, macroRange: 2, r1h: 2, r4h: 2, r1d: 1, r15: 2, r5: 4, hasHtfAccum: false, label: '15m·R3' },
    oiEff: 6, oi5m: 6, oiTr4h: 30, oiAvailable: true,
    lsr5: 1.05, lsrAvailable: true, lsrTr5: -0.6, lsrTr4h: -30, rsi5: 50,
    isFreshLtb: false, closedEngineConfirmed: false, trapAudit: null,
    forcedBucket: null, panelRank: 80,
    hft: { trMin1: 900, tpsRatio: 1.5, maxTl: 1, trades1D: 2300000 },
    expBtc: 4, expBtc15: 3, expBtc1h: 2, expBtc4h: 30, expBtc1d: 80,
    exp5: 3, exp1: 1, chg1d: 14, trades1D: 2300000, hasNullExp: false,
    fClosed: { rangeReleaseUp: true }, fLive: null, liveContinuation: true,
    fundingRate: 0.0001, macroPermission: true,
    minOiTrend: 2, minTakerRatio: 1.15,
    ...overrides
  });

  const root = classifyAndRouteStrategy(makeBase());
  assert.equal(root.strategyKey, 'E1');
  assert.equal(root.isRootEntry, true);
  assert.equal(root.approved, true);
  assert.equal(root.rootFivePillarsApproved, true);
  assert.equal(root.sharedPaperDecision, true);

  const reload = classifyAndRouteStrategy(makeBase({
    accum: { maxRng: 2, macroRange: 2, r1h: 2, r4h: 2, r1d: 1, r15: 2, r5: 2, hasHtfAccum: false, label: '15m·R2' },
    curPrice: 105,
    barInfo: makeBar({
      boxLow12: 100, boxHigh12: 110, ema21: 104.5, ema50: 103, distEma29Pct: 0.5,
      closedBar: { open: 104.8, high: 105.3, low: 104.5, close: 105 },
      lowerWickPct: 10, closedBarTakerLong: 1.2
    }),
    chg1d: 1,
    expBtc4h: 4,
    expBtc1d: 1,
    expBtc15: 3,
    isFreshLtb: false,
    liveContinuation: true
  }));
  assert.equal(reload.strategyKey, 'E2');
  assert.equal(reload.approved, true);

  const secondWave = classifyAndRouteStrategy(makeBase({
    accum: { maxRng: 4, macroRange: 4, r1h: 4, r4h: 4, r1d: 2, r15: 3, r5: 2, hasHtfAccum: true, label: '1h·R4' },
    forcedBucket: null,
    curPrice: 111,
    barInfo: makeBar({
      boxLow12: 100, boxHigh12: 110,
      closedBar: { open: 110.2, high: 111.5, low: 109.8, close: 111 },
      lowerWickPct: 8, closedBarTakerLong: 1.2
    }),
    chg1d: 14, expBtc4h: 30, expBtc1d: 80, isFreshLtb: true
  }));
  assert.equal(secondWave.strategyKey, 'E3');
  assert.equal(secondWave.approved, true);
});

test('shared Cloud strategy does not treat absent OI/LSR/funding as confirmation', () => {
  const { classifyAndRouteStrategy } = require('../cloud-worker/telegram-top3-notifier.js');
  const input = {
    side: 'LONG', curPrice: 100.8,
    barInfo: {
      atr14: 1, boxLow12: 100, boxHigh12: 110, sup24: 100, res24: 120,
      shelfLow6: 102, shelfHigh6: 115, ema21: 105, ema50: 102, distEma29Pct: 0.5,
      closedBar: { open: 100, high: 101, low: 99.8, close: 100.8 },
      lowerWickPct: 46, upperWickPct: 10, closedBarBull: true, closedBarTakerLong: 1.1
    },
    accum: { maxRng: 4, macroRange: 4, r1h: 4, r4h: 4, r1d: 4, r15: 4, r5: 4, hasHtfAccum: false },
    oiEff: 0, oi5m: null, oiTr4h: 0, oiAvailable: false,
    lsr5: 1.2, lsrAvailable: false, lsrTr5: 0, lsrTr4h: 0, rsi5: 50,
    isFreshLtb: false, closedEngineConfirmed: false, trapAudit: null,
    forcedBucket: 'E1', hft: { trMin1: 800, tpsRatio: 1.1, maxTl: 1 },
    expBtc: 0.8, expBtc15: 0.8, expBtc1h: 0.8, expBtc4h: 0.8,
    exp5: 1, exp1: 0.5, chg1d: 1, hasNullExp: false,
    fundingRate: null, macroPermission: true, minOiTrend: 2, minTakerRatio: 1.15
  };
  const result = classifyAndRouteStrategy(input);
  assert.equal(result.approved, false);
  assert.equal(result.rootFivePillarsApproved, false);
  assert.equal(result.rootPillars.find((p) => p.id === 'OI').ok, false);
  assert.equal(result.rootPillars.find((p) => p.id === 'LSR').ok, false);
  assert.equal(result.rootPillars.find((p) => p.id === 'LIQ_FUNDING').ok, false);
});

test('new Cloud Telegram positions run the 35/75/150 ladder and 72h fractal manager', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /surfPresetVersion: Number\(sig\.surfPresetVersion\) \|\| 1/);
  assert.match(source, /w\.stopUpdatedAtSec = nowSec/);
  assert.match(source, /if \(Number\(w\.surfPresetVersion\) === 1\)/);
  assert.equal((source.match(/async function manageFractalSurfPosition\(/g) || []).length, 1);
  assert.equal((source.match(/async function runCloudAlertCycle\(/g) || []).length, 1);
  assert.equal((source.match(/async function checkOpenVirtualSignals\(/g) || []).length, 1);
  assert.match(source, /favRoe >= 35/);
  assert.match(source, /favRoe >= 75/);
  assert.match(source, /favRoe >= 150/);
  assert.match(source, /exhaustionCount >= 2/);
  assert.match(source, /TG_MAX_HOLD_HOURS \|\| 72/);
  assert.match(source, /m\.maxHoldHours = clamp\(m\.maxHoldHours, 24, 168\)/);
  assert.match(source, /fetchKlinesResilient\(sym, '15m', 80\)/);
  assert.match(source, /fetchKlinesResilient\(sym, '1h', 80\)/);
  assert.match(source, /poolConsumed = Boolean\(dir === 1 \? liquidity\?\.vacuumAbove : liquidity\?\.vacuumBelow\)/);
  assert.match(source, /Escada: 25% em \+75% ROE/);
  assert.match(source, /25% em \+150% ROE/);
  assert.match(source, /if \(killzone && exhaustionCount >= 2 && Number\(w\.remWeight \?\? 1\) > 0\)/);
  assert.doesNotMatch(source, /Number\(w\.surfStage\) >= 4 && killzone/);
});

test('backtest follows the live 35/75/150 ladder, 72h horizon and 2-of-4 killzone without requiring +350%', () => {
  const engine = read('js/strategy/backtest-engine.js');
  const surf = read('js/strategy/surf-exit.js');
  assert.match(engine, /surfLadderEnabled: true/);
  assert.match(engine, /surfBeTriggerRoePct: 35/);
  assert.match(engine, /surfPartial1RoePct: 75/);
  assert.match(engine, /surfPartial2RoePct: 150/);
  assert.match(engine, /surfMaxHoldHours: 72/);
  assert.match(surf, /surfLadderEnabled = cfg\.surfLadderEnabled === true/);
  assert.match(surf, /const lock25 = entry \* \(1 \+ dir \* \(\(25 \/ leverage/);
  assert.match(surf, /const lock50 = entry \* \(1 \+ dir \* \(\(50 \/ leverage/);
  assert.match(surf, /KILLZONE_SURF_2_DE_4/);
  assert.match(surf, /exhaustionCount >= Number\(cfg\.surfKillzoneExhaustionCount \?\? 2\)/);
  assert.match(surf, /if \(surfLadderMode \? hitBe : hitLiq1\)/);
  assert.match(surf, /const inKillzone = poolConsumed \|\| fliVacuum \|\| \(favMoveR >= 2\.6 && isVacuum\)/);
  assert.ok(surf.includes('surfStage: surfLadderMode ? (hitLiq2 ? 3'));
  assert.doesNotMatch(surf, /enteredMegaSurf/);
  assert.doesNotMatch(surf, /enteredMegaSurf && inKillzone/);
  assert.match(surf, /Revalida o stop recém-armado na mesma vela/);
});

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

test('Telegram Cloud consumes the Super Panel timeframe and approved Paper Trade plan without re-auditing profiles', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /fbReq\('papertrade_decisions\/pending', 'GET'\)/);
  assert.match(source, /PaperTradeDecisionContract\.validateApproval/);
  assert.match(source, /tf: String\(p\.tf \|\| audit\.timeframe \|\| cfg\.engineTf\)/);
  assert.match(source, /const profileTimeframe = learnedTf && learnedIsFresh && learnedIsReliable && learnedHasEvidence \? learnedTf : null/);
  assert.match(source, /EngineControlConfig\.resolveTimeframes\(cfg\.engineControl\?\.mtf\?\.entryTf \|\| cfg\.engineTf, profileTimeframe, cfg\.engineControl\)/);
  assert.match(source, /const tf = cfg\.mtfEnabled \? layers\.entryTf/);
  assert.match(source, /macroTfList = \[\.\.\.new Set\(\[layers\.macroPrimaryTf, layers\.macroSecondaryTf, layers\.confirmationTf\]\)\]/);
  assert.doesNotMatch(source.slice(source.indexOf('async function runCloudAlertCycle'), source.indexOf('async function main')), /learnedProfile: learnedProfilesNode/);
  assert.doesNotMatch(source.slice(source.indexOf('async function runCloudAlertCycle'), source.indexOf('async function main')), /const res = await auditCandidateFull\(/);
});
test('root five-pillar availability is explicit and E1 may bypass trend OOS only as a valid root', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /oiAvailable,\s*lsr5,\s*lsrAvailable,\s*rsi5/);
  assert.match(source, /lsrOk = Boolean\(lsrAvailable\) && \(isLong \? Number\(lsr5\) <= 2\.15 : Number\(lsr5\) >= 1\.85\)/);
  assert.match(source, /fundingAvailable &&/);
  assert.match(source, /const oosApproved = route\.isRootEntry \|\|\s*\(stats\.totalExec >= Math\.max\(1, cfg\.minBacktestTrades\) && Number\(stats\.oosNetPct\) > 0\)/);
  assert.match(source, /minBacktestTrades: Math\.max\(20, Number\(process\.env\.TG_MIN_BT_TRADES \|\| 20\)\)/);
  assert.match(source, /route\.isRootEntry && route\.rootFivePillarsApproved/);
  assert.match(source, /Number\(oi5m\) >= 5\.5 && Number\(oiTr4h\) >= 25/);
  assert.match(source, /macroRange >= 3 && macroRange <= 5/);
});

test('E1 root, E2 reload and E3 second wave are routed by their distinct signatures', () => {
  const { classifyAndRouteStrategy } = require('../cloud-worker/telegram-top3-notifier.js');
  const makeBar = (overrides = {}) => ({
    atr14: 1, boxLow12: 100, boxHigh12: 110, sup24: 100, res24: 120,
    shelfLow6: 102, shelfHigh6: 115, ema21: 105, ema50: 102,
    distEma29Pct: 0.5, chartRangeLvl: 4,
    closedBar: { open: 100, high: 101, low: 99.9, close: 100.8 },
    lowerWickPct: 45, upperWickPct: 12,
    closedBarBull: true, closedBarBear: false,
    closedBarTakerLong: 1.1, closedBarTakerShort: 1.0,
    ...overrides
  });
  const makeBase = (overrides = {}) => ({
    side: 'LONG', curPrice: 100.8, barInfo: makeBar(),
    accum: { maxRng: 4, macroRange: 4, r1h: 4, r4h: 4, r1d: 4, r15: 4, r5: 3, label: '1H·R4' },
    oiEff: 0.25, oi5m: 6, oiTr4h: 16, oiAvailable: true,
    lsr5: 1.2, lsrAvailable: true, rsi5: 50,
    isFreshLtb: false, closedEngineConfirmed: false, trapAudit: null,
    forcedBucket: 'E1', panelRank: 55, hft: { trMin1: 500, tpsRatio: 1.1 },
    expBtc: 0.8, expBtc1h: 0.8, fundingRate: 0.0001,
    macroPermission: true, ...overrides
  });

  const root = classifyAndRouteStrategy(makeBase());
  assert.equal(root.strategyKey, 'E1');
  assert.equal(root.isRootEntry, true);
  assert.equal(root.approved, true);
  assert.equal(root.rootFivePillarsApproved, true);

  const reload = classifyAndRouteStrategy(makeBase({
    forcedBucket: 'E2', curPrice: 105,
    barInfo: makeBar({
      ema21: 104.5, ema50: 103,
      closedBar: { open: 104.8, high: 105.3, low: 104.5, close: 105 },
      lowerWickPct: 10, closedBarTakerLong: 1.12
    }),
    panelRank: 20, hft: { trMin1: 820, tpsRatio: 1.3 },
    oi5m: 6.2, oiTr4h: 18
  }));
  assert.equal(reload.strategyKey, 'E2');
  assert.equal(reload.approved, true);

  const secondWave = classifyAndRouteStrategy(makeBase({
    forcedBucket: 'E3', curPrice: 111,
    barInfo: makeBar({
      closedBar: { open: 110.2, high: 111.5, low: 109.8, close: 111 },
      lowerWickPct: 8, closedBarTakerLong: 1.14
    }),
    panelRank: 16, hft: { trMin1: 900, tpsRatio: 1.7 },
    oi5m: 6.4, oiTr4h: 28, isFreshLtb: true
  }));
  assert.equal(secondWave.strategyKey, 'E3');
  assert.equal(secondWave.approved, true);
});

test('E1 cannot treat absent OI, LSR or funding data as neutral confirmation', () => {
  const { classifyAndRouteStrategy } = require('../cloud-worker/telegram-top3-notifier.js');
  const input = {
    side: 'LONG', curPrice: 100.8,
    barInfo: {
      atr14: 1, boxLow12: 100, boxHigh12: 110, sup24: 100, res24: 120,
      shelfLow6: 102, shelfHigh6: 115, ema21: 105, ema50: 102, distEma29Pct: 0.5,
      closedBar: { open: 100, high: 101, low: 99.8, close: 100.8 },
      lowerWickPct: 46, upperWickPct: 10, closedBarBull: true, closedBarTakerLong: 1.1
    },
    accum: { maxRng: 4, macroRange: 4, r1h: 4, r4h: 4, r1d: 4, r15: 4 },
    oiEff: 0, oi5m: null, oiTr4h: 0, oiAvailable: false,
    lsr5: 1.2, lsrAvailable: false, rsi5: 50,
    isFreshLtb: false, closedEngineConfirmed: false, trapAudit: null,
    forcedBucket: 'E1', panelRank: 60, hft: { trMin1: 500, tpsRatio: 1.1 },
    expBtc: 0.8, expBtc1h: 0.8, fundingRate: null, macroPermission: true
  };
  const result = classifyAndRouteStrategy(input);
  assert.equal(result.approved, false);
  assert.match(result.routeVeto, /pilar_essencial/);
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

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('adaptive timeframe learner rejects statistically weak profiles', () => {
  const source = read('js/ml/adaptive-tf-learner.js');
  assert.match(source, /const minTrades = 20/);
  assert.match(source, /oosClosed < 5/);
  assert.match(source, /Number\(s\.totalExec \|\| 0\) >= 20/);
  assert.match(source, /oosTrades >= 5/);
  assert.match(source, /sampleReliability = Math\.min\(1,/);
  assert.match(source, /st\.totalExec >= 40/);
});

test('Cloud Telegram uses only fresh, approved per-coin timeframe profiles with evidence', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /fbReq\('learned_profiles', 'GET'\)/);
  assert.match(source, /learnedProfile: learnedProfilesNode\?\.\[sym\]/);
  assert.match(source, /learned\?\.status === 'APPROVED'/);
  assert.match(source, /Number\(learnedStats\.totalExec \|\| 0\) >= 20/);
  assert.match(source, /Number\(learnedStats\.oosNetPct \|\| 0\) > 0/);
  assert.match(source, /const tf = learnedTf === '5m' \? '5m' : \(learnedIsFresh && learnedIsReliable && learnedHasEvidence \? '15m'/);
  assert.match(source, /btcCandlesForTf/);
  assert.match(source, /profileTimeframe/);
});

test('E1 root may bypass an OOS trend sample only when macro R3-R5 and all five microstructure pillars pass', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /const oosApproved = route\.isRootEntry \|\| !cfg\.requireOosPositive/);
  assert.match(source, /route\.isRootEntry && route\.rootFivePillarsApproved/);
  assert.match(source, /Number\(stats\.totalExec \|\| 0\) >= 20/);
  assert.match(source, /f1CopyEligible = Number\(panelRank \|\| 99\) <= 35/);
  assert.match(source, /Number\(oi5m\) >= 5\.5 && Number\(oiTr4h\) >= 25/);
  assert.match(source, /macroRange >= 3 && macroRange <= 5/);
  assert.match(source, /minBacktestTrades: Math\.max\(12, Number\(process\.env\.TG_MIN_BT_TRADES \|\| 12\)\)/);
});

test('the five root pillars reject unavailable funding instead of treating null as zero', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /fundingRate !== null && fundingRate !== undefined && Number\.isFinite\(Number\(fundingRate\)\)/);
  assert.match(source, /const fundingRaw = liqSnap\?\.fundingRate !== null && liqSnap\?\.fundingRate !== undefined/);
});

test('new Telegram positions use exactly one coherent 35/75/150 surf manager', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /surfPresetVersion: Number\\(sig\\.surfPresetVersion\\) \\|\\| 1/);
  assert.match(source, /surfStage: 0/);
  assert.match(source, /partialStage: 0/);
  assert.equal((source.match(/if \\(Number\\(w\\.surfPresetVersion\\) === 1\\)/g) || []).length, 1);
  assert.equal((source.match(/async function manageFractalSurfPosition\\(/g) || []).length, 1);
  assert.match(source, /favRoe >= 35/);
  assert.match(source, /favRoe >= 75/);
  assert.match(source, /favRoe >= 150/);
  assert.match(source, /favRoe >= 350/);
  assert.match(source, /Number\\(w\\.surfStage\\) >= 4 && killzone && exhaustionCount >= 2/);
  assert.match(source, /postStopClosedBars/);
  assert.doesNotMatch(source, /w\\.targetTouched \\|\\| \\(dir === 1 \\? liquidity\\?\\.vacuumAbove/);
  assert.doesNotMatch(source, /\\+ fmtPrice\\(w\\.stop\\) \\+ '<\\/code>/);
});

test('fractal backtest matches the 35/75/150 ROE ladder, 72h horizon and mega-surf killzone', () => {
  const engine = read('js/strategy/backtest-engine.js');
  const surf = read('js/strategy/surf-exit.js');
  assert.match(engine, /surfBeTriggerRoePct: 35/);
  assert.match(engine, /surfPartial1RoePct: 75/);
  assert.match(engine, /surfPartial2RoePct: 150/);
  assert.match(engine, /surfMaxHoldHours: 72/);
  assert.match(engine, /surfMegaRoePct: 350/);
  assert.match(surf, /surfLadderEnabled = cfg\\.surfLadderEnabled === true/);
  assert.match(surf, /const lock25 = entry \\* \\(1 \\+ dir \\* \\(\\(25 \\/ leverage/);
  assert.match(surf, /const lock50 = entry \\* \\(1 \\+ dir \\* \\(\\(50 \\/ leverage/);
  assert.match(surf, /KILLZONE_SURF_2_DE_4/);
  assert.match(surf, /enteredMegaSurf && inKillzone && exhaustionCount >= Number\\(cfg\\.surfKillzoneExhaustionCount \\?\\? 2\\)/);
  assert.match(surf, /const surfBarsForTimeLimit = Math\\.max\\(1, Math\\.ceil/);
  assert.match(surf, /const poolLevels = dir === 1 \\? \\(fut\\.poolsAbove \\|\\| \\[\\]\\) : \\(fut\\.poolsBelow \\|\\| \\[\\]\\)/);
  assert.match(surf, /if \\(surfLadderMode \\? hitBe : hitLiq1\\)/);
});

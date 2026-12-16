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
  assert.match(source, /const tf = learnedTf && learnedIsFresh && learnedIsReliable && learnedHasEvidence \? learnedTf : cfg\.engineTf/);
  assert.match(source, /btcCandlesForTf/);
});

test('Cloud Telegram cannot bypass a failed OOS check with score, E1 or trap approval', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(source, /const oosApproved = !cfg\.requireOosPositive \|\|\s*\(stats\.totalExec >= cfg\.minBacktestTrades && Number\(stats\.oosNetPct\) > 0\)/);
  assert.doesNotMatch(source, /stats\.totalExec <= 1 && \(accum\.hasHtfAccum/);
  assert.doesNotMatch(source, /effectiveTriggerApproved && finalScore >= 80 && stats\.oosNetPct >= -0\.5/);
  assert.match(source, /minBacktestTrades: Math\.max\(12, Number\(process\.env\.TG_MIN_BT_TRADES \|\| 12\)\)/);
});

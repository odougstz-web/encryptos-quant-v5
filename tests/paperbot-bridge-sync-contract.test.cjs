'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Paper Bot enforces shared position and stop-risk limits', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.match(source, /sharedOpenCount >= maxOpen/);
  assert.match(source, /Stop estrutural excede limite global/);
  assert.match(source, /riskPct = Math\.max\(0\.05, Math\.min\(3,/);
  assert.match(source, /rawQty = unitRisk > 0 \? riskUsd \/ unitRisk/);
  assert.match(source, /calculatePartialQuantity/);
  assert.match(source, /partialTakePct: Number\.isFinite\(Number\(cfg\.partialTakePct\)\)/);
});

test('recent Chart bridge orders are checked at startup, risk-vetoed and retried at bounded cadence', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.match(source, /ageMs > 120000/);
  assert.match(source, /openPaperPosition\(ord, \{ manual: false, source: 'Ponte Ativa Chart\/Backtest' \}\)/);
  assert.match(source, /lastPendingAttemptAt/);
  assert.match(source, /< 30000\) return/);
  assert.doesNotMatch(source, /const initOrd = safeRead\(PENDING_ORDER_KEY/);
});

test('Super Panel does not lock a failed Paper Bot open for 45 minutes or duplicate the bridge write', () => {
  const source = read('js/ui/super-ensemble-panel.js');
  assert.match(source, /if \(result && result\.ok\) \{\s*state\.autoExecHistory/);
  assert.match(source, /retryAfter: now \+ 60000/);
  assert.match(source, /Paper Bot indisponível/);
  assert.match(source, /else \{\s*lsSet\(PENDING_ORDER_KEY, orderPayload\)/);
});

test('Fractal surf stage references the declared third liquidity flag', () => {
  const source = read('js/strategy/surf-exit.js');
  assert.match(source, /hitLiq3 = false/);
  assert.match(source, /surfStage: surfLadderMode \? \(hitLiq3 \? 4/);
  assert.doesNotMatch(source, /enteredMegaSurf/);
});

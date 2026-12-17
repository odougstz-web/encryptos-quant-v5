'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
const collector = fs.readFileSync(path.join(root, 'cloud-worker/collector.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/cloud-collector.yml'), 'utf8');

test('Cloud strategy universe is only the eAssets Top 35; external Binance root scan is disabled', () => {
  assert.match(collector, /const RAW_COIN_LIMIT = '35'/);
  assert.doesNotMatch(worker, /fetchExternalFuturesRootCandidates/);
  assert.doesNotMatch(worker, /externalRoots/);
  assert.match(worker, /m\.enableExternalRootScanner = false/);
});

test('Cloud applies the shared Top 35 plus 753 trades/min gate before routing strategies', () => {
  const rank = worker.indexOf('const panelRank = Number(c.__panelRank || 99);');
  const gate = worker.indexOf('if (panelRank > 35 || hft.trMin1 < 753)');
  const audit = worker.indexOf("stage: 'PAPER_UNIVERSE_GATE'");
  const sharedDecision = worker.indexOf('SharedE123Decision.classifyBucket');

  assert.ok(rank >= 0 && gate > rank, 'Cloud reads the native Desk rank before the universe gate');
  assert.ok(audit > gate, 'rejected symbols are recorded in the decision diagnostics');
  assert.ok(sharedDecision > gate, 'only eligible symbols proceed to the shared E1/E2/E3 decision engine');
  assert.match(worker, /reason: `fora_Paper_Top35_ou_753_trades_min/);
  assert.match(worker, /require\('\.\.\/js\/strategy\/shared-e123-decision\.js'\)/);
});

test('Cloud workflow keeps the Top 35 fixed and no longer exposes strategy parameters as workflow inputs', () => {
  assert.match(workflow, /EASSETS_COIN_LIMIT: '35'/);
  assert.doesNotMatch(workflow, /coin_limit:/);
  assert.doesNotMatch(workflow, /tg_(side_mode|max_stop_pct|partial_pct|partial_roe_pct|min_oi|min_score|ml_min_prob):/);
});


test('Super Panel applies the same universe gate before evaluating any strategy', () => {
  const panel = fs.readFileSync(path.join(root, 'js/ui/super-ensemble-panel.js'), 'utf8');
  assert.match(panel, /var panelRank = num\(c\.__panelRank, 99\)/);
  assert.match(panel, /if \(panelRank > 35 \|\| hft\.trMin1 < 753\)/);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'cloud-worker/telegram-top3-notifier.js'), 'utf8');
const collector = fs.readFileSync(path.join(root, 'cloud-worker/collector.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/cloud-collector.yml'), 'utf8');

test('Cloud strategy universe is only the eAssets Top 35; external Binance root scan is not invoked', () => {
  assert.match(collector, /const RAW_COIN_LIMIT = '35'/);
  assert.match(worker, /m\.enableExternalRootScanner = false/);
  assert.match(worker, /const externalRoots = \[\]/);
  assert.doesNotMatch(worker, /await fetchExternalFuturesRootCandidates\(/);
});

test('E1, E2 and E3 share the exact Top 35 plus 753 trades/min eligibility gate', () => {
  assert.match(worker, /const f1CopyEligible = Number\(panelRank \|\| 99\) <= 35 && Number\(hft\?\.trMin1 \|\| 0\) >= 753/);
  assert.match(worker, /E1_fora_F1_Copy_top35_ou_753_trades_min/);
  assert.match(worker, /E2_fora_F1_Copy_top35_ou_753_trades_min/);
  assert.match(worker, /E3_fora_F1_Copy_top35_ou_753_trades_min/);
  const e1 = worker.slice(worker.indexOf("if (strategyKey === 'E1')"), worker.indexOf("} else if (strategyKey === 'E2')"));
  assert.match(e1, /if \(!f1CopyEligible\)/);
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

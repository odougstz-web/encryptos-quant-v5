const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Cloud Worker is the sole automatic Paper executor; browser Auto-Loop is analysis-only', () => {
  const scanner = read('js/strategy/auto-scanner-loop.js');
  const paperBot = read('js/core/paperbot-telegram-live.js');
  const worker = read('cloud-worker/telegram-top3-notifier.js');

  assert.match(worker, /UnifiedPaperEngine\.reserveOpen\(getPaperLedger\(\),/);
  assert.match(worker, /async function checkOpenVirtualSignals/);
  assert.match(scanner, /Browser Auto-Loop is analysis\/visualization only/);
  assert.doesNotMatch(scanner, /dispatchEvent\(new CustomEvent\('eq2:auto-signal'/);
  assert.doesNotMatch(paperBot, /addEventListener\('eq2:auto-signal'/);
});

test('Legacy Radar helpers remain available for diagnostics, not Paper entries', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(worker, /adaptiveRadarQualified/);
  assert.match(worker, /radar_adaptive_a_plus_veto/);
  assert.match(worker, /profileTimeframe = profileCandidate\?\.bestTf \|\| null/);
});

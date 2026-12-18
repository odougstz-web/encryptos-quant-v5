'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Cloud Worker consumes the same persisted adaptive profiles used by the browser Radar', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(worker, /fbReq\('learned_profiles', 'GET'\)/);
  assert.match(worker, /getAdaptiveProfilesCached\(\)/);
  assert.match(worker, /learnedProfile/);
  assert.match(worker, /profileTimeframe = cfg\.useLearnedProfiles !== false \? \(learnedProfile\?\.bestTf \|\| null\) : null/);
  assert.match(worker, /forceStrategyId: \(!panelMaster && learnedProfile\) \? \(learnedProfile\.dnaSpec\?\.id \|\| learnedProfile\.rawStrategyId\)/);
  assert.match(worker, /const baseSavedDna = typeof eng\?\.loadSavedDnaSpecs === 'function' \? eng\.loadSavedDnaSpecs\(\) : \[\]/);
  assert.match(worker, /savedDnaSpecs: adaptiveDnaSpecs/);
  assert.match(worker, /usePanelMaster: Boolean\(panelMaster\)/);
  assert.match(worker, /FourPillarRadar\.scoreAssetFourPillars/);
  assert.match(worker, /pickAutoLoopCandidates\(stdCoins, adaptiveProfiles, cfg, tgState\.radarAutoLoopLastTriggered, tgState\.fourPillarPrevSummary\)/);
  assert.match(worker, /oiPoints: adaptiveDerivatives\.oiPoints/);
  assert.match(worker, /lsrPoints: adaptiveDerivatives\.lsrPoints/);
});

test('Cloud Worker preserves the Radar quarantine, winning-signature, exhaustion and A+ gates', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(worker, /rawAdaptiveProfile\?\.status === 'QUARANTINE'/);
  assert.match(worker, /RADAR_QUARANTINE/);
  assert.match(worker, /function evaluateAdaptiveWinningSignature/);
  assert.match(worker, /function isAdaptiveRadarExhaustion/);
  assert.match(worker, /adaptiveLiveStatus\.neural16D\?\.verdict !== 'TRAP_VETO'/);
  assert.match(worker, /adaptiveEffectiveScore >= Number\(cfg\.radarAdaptiveMinScoreAPlus \|\| 74\)/);
  assert.match(worker, /adaptiveLiveStatus\.directTrigger \|\| \(adaptiveEffectiveScore >= 80 && adaptiveSignature\.matched\)/);
  assert.match(worker, /radar_adaptive_a_plus_veto/);
  assert.match(worker, /adaptiveRadar: \{/);
});

test('AutoLoop browser execution and Cloud Worker both remain explicitly visible during the migration phase', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  const radar = read('js/core/paperbot-telegram-live.js');
  assert.match(worker, /async function runCloudAlertCycle/);
  assert.match(worker, /UnifiedPaperEngine\.reserveOpen\(getPaperLedger\(\),/);
  assert.match(radar, /root\.EncryptosUnifiedPaperEngine\.reserveOpen\(ledger,/);
  assert.match(radar, /eq2:auto-signal/);
  // The migration must not silently disable the browser executor before the
  // Worker has assumed the full scanner and the operations have been reconciled.
  assert.match(radar, /openPaperPosition/);
});

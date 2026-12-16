'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (relative) => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');

test('CloudSync interrompe leituras em iframes do mobile que não estão ativos', () => {
  const source = read('js/core/cloud-sync.js');
  assert.match(source, /function isCloudSyncPageActive\(\)/);
  assert.match(source, /frame\.classList\.contains\('is-active'\)/);
  assert.match(source, /if \(isCloudSyncPageActive\(\) && isConfigured\(\)\) pullStandardizedBatchFromCloud\(true\)/);
  assert.match(source, /if \(!isCloudSyncPageActive\(\)\) return;/);
});

test('Desk atualiza a matriz completa no máximo a cada 60 segundos e respeita iframe ativo', () => {
  const source = read('desk.html');
  assert.match(source, /stdLastAttemptAt:0/);
  assert.match(source, /Date\.now\(\)-S\.stdLastAttemptAt>=60000/);
  assert.match(source, /function isDeskFrameActive\(\)/);
  assert.match(source, /setInterval\(function\(\)\{if\(isDeskFrameActive\(\)\)syncCloud\(false\);\},14000\)/);
});

test('Mobile não baixa histórico grande no heartbeat; carrega cada painel sob demanda', () => {
  const source = read('mobile.html');
  assert.match(source, /async function refreshCloudTelemetry\(includeIntel\)/);
  assert.match(source, /if \(loadBlackbox\) requests\.push\(fetch\(cred\.url \+ '\/encryptos_v5\/bot_decision_log\.json'/);
  assert.match(source, /if \(loadPlaybooks\) requests\.push\(fetch\(cred\.url \+ '\/encryptos_v5\/champion_playbooks\.json'/);
  assert.match(source, /await refreshCloudTelemetry\(true\)/);
  assert.match(source, /setInterval\(refreshCloudTelemetry, 18000\)/);
});

test('Collector alimenta o IPC local que o notificador já consome', () => {
  const tracker = read('cloud-worker/session-tracker.js');
  const notifier = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(tracker, /ENCRYPTOS_LOCAL_SNAPSHOT \|\| '\/tmp\/eassets_standardized_latest\.json'/);
  assert.match(tracker, /publishLocalSnapshot\(payload\)/);
  assert.match(tracker, /if \(savedOk\)\s*\{[\s\S]{0,500}publishLocalSnapshot\(payload\)/);
  assert.match(notifier, /ENCRYPTOS_LOCAL_SNAPSHOT \|\| '\/tmp\/eassets_standardized_latest\.json'/);
  assert.match(notifier, /readLocalIpcSnapshotIfFresh\(\)/);
});

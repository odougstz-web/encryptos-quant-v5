'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('browser Radar auto-loop emits a stable signal ID and the quality snapshot used for qualification', () => {
  const source = read('js/strategy/auto-scanner-loop.js');
  for (const token of [
    "sourcePipeline: 'RADAR_AUTO_LOOP'",
    'signalId,',
    'scoreRaw:',
    'scoreThreshold:',
    'neuralVerdict:',
    'stats: signalStats',
    'signalMetrics',
    'oiTrend,'
  ]) assert.ok(source.includes(token), 'missing local signal provenance: ' + token);
});

test('local Paper Radar persists signal provenance and carries it into the closed ledger', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  for (const token of [
    'sourcePipeline:',
    'signalId: String(rawOrder?.signalId',
    'signalScoreThreshold:',
    'signalStats:',
    'signalMetrics:',
    'signalReasons:',
    'sourcePipeline: pos.sourcePipeline',
    'signalId: pos.signalId',
    'telegramEntryMessageId: pos.telegramEntryMessageId'
  ]) assert.ok(source.includes(token), 'missing local Paper provenance field: ' + token);
  assert.ok(source.includes('rawOrder?.signalId || rawOrder?.id'), 'order ID must reach the local Paper Bot');
  assert.ok(source.includes('Sinal ID:'), 'local Telegram notification should show its signal correlation ID');
});

test('Cloud Telegram worker records bounded candidate diagnostics and outcome correlations', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  for (const token of [
    'async function sendTelegramMessageDetailed',
    'messageId: ok ? (body.result?.message_id ?? null)',
    'function ensureSignalDiagnostics',
    'function recordSignalCandidate',
    'function updateSignalCandidate',
    'function recordSignalOutcome',
    'if (diag.recent.length > 300) diag.recent.length = 300',
    'sourcePipeline: \'CLOUD_TELEGRAM_WORKER\'',
    'telegramMessageId: w.telegramMessageId || null',
    'signalId,',
    'telegramStatus:status',
    'telegramReceiptPersisted:receiptPersisted',
    'recordSignalOutcome(tgState, rec)'
  ]) assert.ok(source.includes(token), 'missing Cloud Telegram diagnostics: ' + token);
});

test('E1 root, E2 reload and E3 continuation use the shared Paper decision engine while retaining Cloud confirmations', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  const shared = read('js/strategy/shared-e123-decision.js');
  assert.ok(source.includes('SharedE123Decision.classifyBucket'));
  assert.ok(source.includes('SharedE123Decision.evaluateEngines'));
  assert.ok(shared.includes("E1: 'E1_BOX_IGNITION'"));
  assert.ok(shared.includes("E2: 'E2_RELOAD_INCUBATOR'"));
  assert.ok(shared.includes("E3: 'E3_SWEEP_LTB'"));
  assert.ok(source.includes('trapPillars: pList.map'));
  assert.ok(source.includes('rootPillars'));
  assert.ok(!source.includes('const rootRsiOk = isLong ?'));
  assert.ok(!source.includes('E3_aguardando_LTB_ou_rompimento_da_nova_caixa'));
});

test('unified Paper export contains the signal-to-Telegram correlation and honest legacy timestamp fallback', () => {
  const source = read('js/strategy/risk-guard.js');
  for (const token of [
    'signalId: record.signalId ? String(record.signalId) : null',
    'sourcePipeline: String(record.sourcePipeline',
    'const idTimestamp = id.match(/^(?:PB|PTG|TG)_[A-Z0-9]+_(\\d{10,13})$/)',
    'telegramMessageId: record.telegramEntryMessageId || record.telegramMessageId || null',
    "'Signal ID'",
    "'Telegram Message ID'",
    't.signalStats?.oosNetPct'
  ]) assert.ok(source.includes(token), 'missing export correlation field: ' + token);
});

test('Signals DB exposes the Telegram decision funnel and explicitly labels diagnostics as non-retroactive', () => {
  const source = read('signals-db.html');
  assert.ok(source.includes('id="telegram-signal-diagnostics"'));
  assert.ok(source.includes('function renderTelegramSignalDiagnostics()'));
  assert.ok(source.includes('Últimas decisões · score, OOS, ML, fluxo e envio'));
  assert.ok(source.includes('Nada é contado retroativamente') || source.includes('não é retroativamente estimada'));
});

test('Cloud signal exports the complete decision and Paper Bot preserves it through execution', () => {
  const cloud = read('cloud-worker/telegram-top3-notifier.js');
  const paper = read('js/core/paperbot-telegram-live.js');
  for (const token of [
    'decisionContract: radarEntry',
    'agents12: Array.isArray(radarEntry.agents12)',
    'rootPillars: radarEntry.audit?.rootFivePillars',
    'plan: radarEntry.plan',
    'decisionContract: sig.decisionContract || sig.signalAudit || candidate || null'
  ]) assert.ok(cloud.includes(token), 'Cloud signal is missing contract field: ' + token);
  for (const token of [
    'decisionContract: (rawOrder?.decisionContract || rawOrder?.signalAudit || rawOrder?.audit) ? JSON.parse(JSON.stringify(rawOrder.decisionContract || rawOrder.signalAudit || rawOrder.audit)) : null',
    'const decisionContract = order.decisionContract || order.signalAudit || order.audit || null;',
    'agents12: agents12.slice(0, 12)',
    'decisionContract,',
    'signalPlan: rawOrder?.plan || rawOrder?.signalAudit?.plan || null'
  ]) assert.ok(paper.includes(token), 'Paper execution dropped contract field: ' + token);
});

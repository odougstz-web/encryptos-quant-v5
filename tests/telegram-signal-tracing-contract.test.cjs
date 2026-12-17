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
  assert.ok(source.includes('sig.signalId || sig.id'), 'auto-loop event ID must reach the local Paper Bot');
  assert.ok(source.includes('Sinal ID:'), 'local Telegram notification should show its signal correlation ID');
});

test('Super Panel Paper orders preserve their signal identity, ensemble score and audit metrics at the root', () => {
  const source = read('js/ui/super-ensemble-panel.js');
  for (const token of [
    "sourcePipeline: 'SUPER_PANEL_RADAR'",
    "signalId: 'SP_' + auditedItem.symbol",
    'signalScore:',
    'signalScoreThreshold:',
    'scoreRaw:',
    'signalMetrics:',
    "isRootEntry: String(auditedItem.chosenEngine?.shortName || '').toUpperCase() === 'E1'"
  ]) assert.ok(source.includes(token), 'missing root Paper signal field: ' + token);
});

test('closed Paper export can recover ensemble score and metrics from the nested audit', () => {
  const source = read('js/strategy/risk-guard.js');
  assert.ok(source.includes('record.signalAudit && record.signalAudit.ensembleScore'));
  assert.ok(source.includes('record.signalAudit.metrics'));
  assert.ok(source.includes('record.signalStats || record.stats'));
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
    'telegramStatus: entryDelivery.ok ? \'sent\' : \'failed\'',
    'recordSignalOutcome(tgState, rec)'
  ]) assert.ok(source.includes(token), 'missing Cloud Telegram diagnostics: ' + token);
});

test('E1 root, E2 reload and E3 continuation expose their phase-specific gates in the audit', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.ok(source.includes('const rootRsiOk = isLong ? (rsi5 >= 34 && rsi5 <= 58) : (rsi5 >= 42 && rsi5 <= 66);'));
  assert.ok(source.includes('const oiContinuation = isLong'));
  assert.ok(source.includes('Number(oi5m) >= 5.5 && Number(oiTr4h) >= 15'));
  assert.ok(source.includes('Number(oi5m) >= 5.5 && Number(oiTr4h) >= 25'));
  assert.ok(source.includes('E3_aguardando_LTB_ou_rompimento_da_nova_caixa'));
  assert.ok(source.includes('trapPillars: pList.map'));
  assert.ok(source.includes('rootPillars'));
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

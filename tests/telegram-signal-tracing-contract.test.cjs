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

test('E1/E2/E3 entry gates remain unchanged while the audit records their decisions', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  assert.ok(source.includes('const rsiOk = isLong ? (rsi5 >= 38 && rsi5 <= 68) : (rsi5 >= 32 && rsi5 <= 62);'));
  assert.ok(source.includes('const flowOk = isLong ? (oiEff >= 0.20 || oiTr4h >= 10) : (oiEff <= -0.20 || oiTr4h <= -8);'));
  assert.ok(source.includes('routeVeto = \'E3_aguardando_rompimento_nova_caixa\''));
  assert.ok(source.includes('routeVeto = \'E3_sem_oi_segunda_pernada('));
  assert.ok(source.includes('trapPillars: pList.map'));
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

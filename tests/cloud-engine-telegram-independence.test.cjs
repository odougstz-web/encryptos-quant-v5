'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Cloud Paper engine starts even when Telegram credentials are absent', () => {
  const workflow = read('.github/workflows/cloud-collector.yml');
  const worker = read('cloud-worker/telegram-top3-notifier.js');

  const supervisorStart = workflow.indexOf('PAPER_ENGINE_SUP_PID=""');
  const cleanupStart = workflow.indexOf('cleanup_bg() {', supervisorStart);
  assert.ok(supervisorStart >= 0 && cleanupStart > supervisorStart, 'Paper engine supervisor block must exist');
  const supervisor = workflow.slice(supervisorStart, cleanupStart);

  assert.match(supervisor, /node "\$ROOT_DIR\/cloud-worker\/telegram-top3-notifier\.js"/);
  assert.match(supervisor, /PAPER_ENGINE_SUP_PID="\$!"/);
  assert.doesNotMatch(supervisor, /if \[ -n "\$\{TELEGRAM_BOT_TOKEN:-\}" \]; then/,
    'Telegram credentials must not gate startup of the Cloud Paper engine');
  assert.match(supervisor, /if \[ -z "\$\{TELEGRAM_BOT_TOKEN:-\}" \]; then[\s\S]*notificacoes Telegram ficam desabilitadas/);

  assert.match(worker, /if \(!TELEGRAM_BOT_TOKEN\) return \{ ok: false, messageId: null, reason: 'missing_token' \};/,
    'missing Telegram credentials must be handled as a notification delivery failure');
});

test('Cloud decisions and Paper position creation precede best-effort Telegram delivery', () => {
  const worker = read('cloud-worker/telegram-top3-notifier.js');
  const cycleStart = worker.indexOf('async function runCloudAlertCycle()');
  const mainStart = worker.indexOf('async function main()', cycleStart);
  assert.ok(cycleStart >= 0 && mainStart > cycleStart, 'Cloud strategy cycle must exist');
  const cycle = worker.slice(cycleStart, mainStart);

  const positionCreate = cycle.indexOf('tgState.watching[sym] = {');
  const telegramSend = cycle.indexOf('sendTelegramMessageDetailed([', positionCreate);
  assert.ok(positionCreate >= 0, 'Paper position must be created by the Cloud engine');
  assert.ok(telegramSend > positionCreate, 'Telegram delivery must happen after the Paper position is created');
  assert.doesNotMatch(cycle, /TELEGRAM_BOT_TOKEN/,
    'Cloud strategy evaluation must not depend on Telegram credentials');
});

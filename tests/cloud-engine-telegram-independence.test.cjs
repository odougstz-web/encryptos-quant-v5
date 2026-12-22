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

  const positionCreate = cycle.indexOf('const cloudPosition = {');
  const canonicalCommit = cycle.indexOf('UnifiedPaperEngine.commitOpen(getPaperLedger(), ledgerReservation, cloudPosition)', positionCreate);
  const watcherPublish = cycle.indexOf('tgState.watching[sym] = ledgerCommit.position?.snapshot || cloudPosition', canonicalCommit);
  const telegramSend = cycle.indexOf('sendTelegramMessageDetailed([', watcherPublish);
  assert.ok(positionCreate >= 0, 'Cloud position must be prepared by the Paper engine');
  assert.ok(cycle.includes('UnifiedPaperEngine.reserveOpen(getPaperLedger(), {'), 'Cloud must use the shared atomic reservation adapter');
  assert.ok(canonicalCommit > positionCreate, 'Cloud position must be committed to the canonical ledger through the shared engine');
  assert.ok(watcherPublish > canonicalCommit, 'Cloud position must enter the watcher only after canonical commit');
  assert.ok(telegramSend > watcherPublish, 'Telegram delivery must happen after canonical Paper position creation');
  assert.doesNotMatch(cycle, /TELEGRAM_BOT_TOKEN/,
    'Cloud strategy evaluation must not depend on Telegram credentials');
  assert.ok(worker.includes('paperLedgerDatabaseKey'), 'Worker reports a safe database/path identity for cross-runtime checks');
  assert.doesNotMatch(worker, /ledger\.saveReconciliation\(paperLedgerReport\)/,
    'Worker cannot overwrite the browser reconciliation with a comparison against its own canonical rows');
});

test('the Paper candidate loop enqueues entry alerts and completes before the serial Telegram drain',()=>{
  const worker=read('cloud-worker/telegram-top3-notifier.js');
  const scan=worker.slice(worker.indexOf('const paperEntryNotices=[];'),worker.indexOf('// Diagnostic stage is downstream'));
  const commit=scan.indexOf('UnifiedPaperEngine.commitOpen(');
  const queued=scan.indexOf('paperEntryNotices.push({');
  const drain=scan.indexOf('await drainPaperEntryNotices(paperEntryNotices');
  assert.ok(scan.indexOf('of opportunities)')<commit&&commit>0&&queued>commit&&drain>queued);
  assert.match(scan,/paperEntryNotices\.push\(\{symbol:sym,signalId,send:async\(\)=>\{/);
  assert.match(scan,/\}\}\);\s*\}\s*\} finally \{\s*await drainPaperEntryNotices/);
});

test('deferred entry alerts send in order; one ambiguous failure cannot stop the rest',async()=>{
  const {drainPaperEntryNotices}=require('../cloud-worker/telegram-top3-notifier');
  const seen=[];let release;
  const paused=new Promise(resolve=>{release=resolve;});
  const notices=[
    {symbol:'AAA',signalId:'1',send:async()=>{seen.push('send-A');await paused;throw Error('connection lost');}},
    {symbol:'BBB',signalId:'2',send:async()=>{seen.push('send-B');}},
  ];
  seen.push('open-A','open-B');
  const done=drainPaperEntryNotices(notices,(symbol,signalId)=>seen.push('unknown-'+symbol+'-'+signalId));
  assert.deepEqual(seen,['open-A','open-B','send-A']);
  release();await done;
  assert.deepEqual(seen,['open-A','open-B','send-A','unknown-AAA-1','send-B']);
});

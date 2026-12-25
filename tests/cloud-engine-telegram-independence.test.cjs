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
  assert.ok(scan.indexOf('of opportunities.entries())')<commit&&commit>0&&queued>commit&&drain>queued);
  assert.match(scan,/paperEntryNotices\.push\(\{symbol:sym,signalId,send:async\(\)=>\{/);
  assert.match(scan,/\}\}\);\s*\}\s*\} finally \{[\s\S]*?await drainPaperEntryNotices/);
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

test('overlaps the next context request without exceeding one speculative slot or reloading it',async()=>{
  const {paperMacroLookahead}=require('../cloud-worker/telegram-top3-notifier');
  const calls=[], finish={};
  const q=paperMacroLookahead(s=>new Promise(resolve=>{calls.push(s);finish[s]=resolve;}),()=>1800000000010);
  const a=q.take('AAA','5m');
  q.prime('BBB','5m');
  q.prime('CCC','5m'); // only one lookahead
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['AAA','BBB']);
  finish.AAA('ctx-A');
  assert.equal(await a,'ctx-A');
  const b=q.take('BBB','5m');
  q.prime('CCC','5m');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['AAA','BBB','CCC']);
  finish.BBB('ctx-B');finish.CCC('ctx-C');
  assert.equal(await b,'ctx-B');
  assert.equal(await q.take('CCC','5m'),'ctx-C');
  assert.deepEqual(calls,['AAA','BBB','CCC']);
});

test('lookahead rechecks context across a candle boundary or an unsuccessful speculative read',async()=>{
  const {paperMacroLookahead}=require('../cloud-worker/telegram-top3-notifier');
  let calls=0, at=1800000300000-1;
  const q=paperMacroLookahead(async()=>++calls,()=>at);
  q.prime('AAA','5m');await new Promise(resolve=>setImmediate(resolve));
  at+=1;
  assert.equal(await q.take('AAA','5m'),2);
  const retry=paperMacroLookahead(async()=>{if(++calls===3)throw Error('temporary');return calls;},()=>at);
  retry.prime('AAA','5m');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(await retry.take('AAA','5m'),4);
});

test('overlapping Paper context loads share BTC only within the exact effective candle',async()=>{
 const {createPaperMacroLoader,samePaperMacroCandle}=require('../cloud-worker/telegram-top3-notifier');
 let at=1800000300000-1;const boundary=at+1;
 const finish=[], names=[];
 const grouped=createPaperMacroLoader((sym,tf,limit,entry,opts)=>{
   names.push([sym,tf,limit]);
   if(sym!=='BTCUSDT')return [sym,tf];
   assert.equal(opts.sameCandleCache,true);
   return new Promise(resolve=>finish.push(resolve));
 },()=>at);
 const aa=grouped.load('AAAUSDT','5m'), bb=grouped.load('BBBUSDT','5m');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(finish.length,1);
 assert.equal(names.filter(x=>x[0]!=='BTCUSDT').length,4);
 assert.deepEqual(grouped.status(),{btcLookups:1,btcShared:1});
 at=boundary;
 assert.equal(samePaperMacroCandle('5m',at-1,at),false);
 assert.equal(samePaperMacroCandle('5m',undefined,at),false);
 const cc=grouped.load('CCCUSDT','5m'), dd=grouped.load('DDDUSDT','15m');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(finish.length,3);
 finish[0](['BTC-previous']);finish[1](['BTC-next']);finish[2](['BTC-15m']);
 const out=await Promise.all([aa,bb,cc,dd]);
 assert.deepEqual(out.map(x=>x[2][0]),['BTC-previous','BTC-previous','BTC-next','BTC-15m']);
 assert.deepEqual(grouped.status(),{btcLookups:3,btcShared:1});
});

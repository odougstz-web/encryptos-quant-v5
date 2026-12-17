'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('PaperTelegram and Terminal do not write to the same position ledger', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  assert.ok(!source.includes('LEGACY_STATE_KEY'));
  assert.ok(!source.includes('eq5_risk_paperbot_state_v1'));
  const save = source.slice(source.indexOf('function saveAll()'), source.indexOf('function resetDayIfNeeded()'));
  assert.ok(save.includes('safeWrite(CFG_KEY, cfg)'));
  assert.ok(save.includes('safeWrite(STATE_KEY, runtime)'));
  assert.ok(!save.includes('openPositions ='));
});

test('Telegram notification delivery is recorded only after Bot API confirms success', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  const start = source.indexOf('async function sendTelegram(htmlText, dedupeKey)');
  const end = source.indexOf('async function discoverTelegramChatId', start);
  assert.ok(start >= 0 && end > start);
  const send = source.slice(start, end);
  assert.ok(send.includes('d1.ok === true'));
  assert.ok(send.includes('d2.ok === true'));
  assert.ok(send.includes('const markDelivered'));
  assert.ok(source.includes("].join('\\n');"), 'Telegram entry text must use real newlines');
  assert.ok(send.includes('runtime.sentAlerts[dedupeKey] = Date.now()'));
  assert.ok(source.includes('telegramEntryStatus: cfg.notifyEntry'));
  assert.ok(source.includes("telegramEntryStatus: pos.telegramEntryStatus || 'untracked'"));
});

test('legacy mirrored PaperTelegram positions are normalized and deduplicated when Terminal boots', () => {
  const storageSource = read('js/core/storage-bridge.js');
  const sandbox = {
    window: { EncryptosParts: {} },
    localStorage: {
      getItem(key) {
        if (key === 'terminal-state') return JSON.stringify({
          risk: { currentEquity: 10000 },
          openPositions: [
            { id: 'PTG-DUP', symbol: 'BTCUSDT', entry: 100, qtyInitial: 2, qtyOpen: 1.5, stop: 95, target: 120, side: 'LONG' },
            { id: 'PTG-CLOSED', symbol: 'XRPUSDT', entry: 1, qtyInitial: 10, qtyOpen: 7, stop: 0.9, target: 1.2, side: 'LONG' },
            { id: 'PTG-OLD', symbol: 'ETHUSDT', entry: 50, qtyInitial: 5, qtyOpen: 4, stop: 48, target: 62, side: 'LONG' },
            { id: 'TERM-1', symbol: 'SOLUSDT', entry: 20, initialQty: 3, remQty: 2, activeStop: 19, target2: 23, side: 'LONG' }
          ],
          journal: [
            { id: 'PTG-CLOSED', symbol: 'XRPUSDT' },
            { id: 'TERM-CLOSED', symbol: 'SOLUSDT' }
          ]
        });
        if (key === 'eq5_paperbot_live_positions_v1') return JSON.stringify({
          openPositions: [{ id: 'PTG-DUP', symbol: 'BTCUSDT' }],
          journal: [{ id: 'PTG-CLOSED', symbol: 'XRPUSDT' }]
        });
        return null;
      },
      setItem() {}
    }
  };
  vm.runInNewContext(storageSource, sandbox, { filename: 'js/core/storage-bridge.js' });
  const state = { risk: {}, openPositions: [], journal: [] };
  const api = sandbox.window.EncryptosParts.terminalStorage({ RISK_STORE_KEY: 'terminal-state', state });
  api.loadRiskState();

  assert.equal(state.openPositions.length, 2, 'open and journalled mirrored ids must be filtered');
  const oldPaperTelegramShape = state.openPositions.find((position) => position.id === 'PTG-OLD');
  assert.equal(oldPaperTelegramShape.initialQty, 5);
  assert.equal(oldPaperTelegramShape.remQty, 4);
  assert.equal(oldPaperTelegramShape.activeStop, 48);
  assert.equal(oldPaperTelegramShape.target2, 62);
  assert.equal(state.journal.length, 1);
  assert.equal(String(state.journal[0].id), 'TERM-CLOSED');
});

test('Terminal PnL renderer refuses invalid quantity instead of displaying NaN', () => {
  const source = read('js/strategy/risk-guard.js');
  assert.ok(source.includes('initialQty <= 0'));
  assert.ok(source.includes('PnL indisponível'));
  assert.ok(source.includes('Number.isFinite(entry)'));
  assert.ok(source.includes('stop: finitePaper([p.activeStop, p.stop, p.stopPrice])'));
  assert.ok(source.includes('target: finitePaper([p.target2, p.target, p.surfTarget, p.targetPrice])'));
});

test('local ledger reader consumes openPositions and labels Terminal separately from PaperTelegram', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  const start = source.indexOf('function getLocalOpenTrades()');
  const end = source.indexOf('function timestampSec(', start);
  assert.ok(start >= 0 && end > start);
  const localReader = source.slice(start, end);
  assert.ok(localReader.includes('runtime.openPositions'));
  assert.ok(localReader.includes('pLive.openPositions'));
  assert.ok(localReader.includes('pLeg.openPositions'));
  assert.ok(localReader.includes('paper-telegram'));
  assert.ok(localReader.includes('terminal-paper'));
  assert.ok(localReader.includes('telegramKnownIds'));
  assert.ok(localReader.includes('not_applicable'));
});

test('closed history is paginated and exposes origin and Telegram delivery status', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  assert.ok(!source.includes('closedAll.slice(0, 25)'));
  assert.ok(source.includes('historyFiltered.slice(STATE.closedPage * pageSize'));
  assert.ok(source.includes('eq-tgp-history-filter'));
  assert.ok(source.includes('eq-tgp-history-next'));
  assert.ok(source.includes('TG ENVIADO'));
  assert.ok(source.includes('TG FALHOU'));
  assert.ok(source.includes('TG NÃO RASTREADO'));
  assert.ok(source.includes('Paper Terminal · Local'));
  assert.ok(source.includes('Paper Local · TG'));
});

test('cloud entry notification is confirmed by Telegram API and its message ID is copied into closed history', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  const sendStart = source.indexOf('async function sendTelegramMessageDetailed(htmlText)');
  const sendEnd = source.indexOf('async function sendTelegramMessage(htmlText)', sendStart);
  const send = source.slice(sendStart, sendEnd);
  assert.ok(send.includes('const body = await r.json().catch(() => ({}))'));
  assert.ok(send.includes('body && body.ok === true'));
  assert.ok(send.includes('body.result?.message_id'));
  assert.ok(source.includes('async function sendTelegramMessage(htmlText)'));
  assert.ok(source.includes('const entryDelivery = await sendTelegramMessageDetailed'));
  assert.ok(source.includes("openedPosition.telegramEntryStatus = entryDelivery.ok ? 'sent' : 'failed'"));
  assert.ok(source.includes('openedPosition.telegramMessageId = entryDelivery.messageId || null'));
  assert.ok(source.includes("telegramEntryStatus: String(w.telegramEntryStatus || 'untracked')"));
  assert.ok(source.includes('telegramMessageId: w.telegramMessageId || null'));
});

\ntest('Paper CSV exports retain realized partial detail and expose reconciliation only when all legs are known', () => {
  const radar = read('js/core/paperbot-telegram-live.js');
  const unified = read('js/strategy/risk-guard.js');

  assert.match(radar, /'Realized_USD', 'Partials_JSON', 'Net_Reconciliation_Delta_USD'/);
  assert.match(radar, /j\.realizedUsd, Array\.isArray\(j\.partials\) \? JSON\.stringify\(j\.partials\) : ''/);
  assert.match(radar, /raw\.some\(\(value\) => value === null \|\| value === undefined \|\| value === ''\)/);
  assert.match(radar, /values\[2\] - \(values\[0\] - values\[1\]\)/);

  assert.match(unified, /'Realized USD', 'Parciais JSON', 'Conciliação Net-\(Gross-Taxas\) USD'/);
  assert.match(unified, /t\.realizedUsd, Array\.isArray\(t\.partials\) \? JSON\.stringify\(t\.partials\) : ''/);
  assert.match(unified, /raw\.some\(function \(value\) \{ return value === null \|\| value === undefined \|\| value === ''; \}\)/);
  assert.match(unified, /values\[2\] - \(values\[0\] - values\[1\]\)/);
});

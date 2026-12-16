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
  assert.doesNotMatch(source, /LEGACY_STATE_KEY|eq5_risk_paperbot_state_v1/);
  const save = source.slice(source.indexOf('function saveAll()'), source.indexOf('function resetDayIfNeeded()'));
  assert.match(save, /safeWrite\\(STATE_KEY, runtime\\)/);
  assert.doesNotMatch(save, /openPositions\\s*=|safeWrite\\([^)]*risk_paperbot/);
});

test('Telegram notification delivery is recorded only after Bot API confirms success', () => {
  const source = read('js/core/paperbot-telegram-live.js');
  const start = source.indexOf('async function sendTelegram(htmlText, dedupeKey)');
  const end = source.indexOf('async function discoverTelegramChatId', start);
  assert.ok(start >= 0 && end > start);
  const send = source.slice(start, end);
  assert.match(send, /d1\\.ok === true/);
  assert.match(send, /d2\\.ok === true/);
  assert.match(send, /const markDelivered/);
  assert.match(send, /if \\(dedupeKey\\) runtime\\.sentAlerts\\[dedupeKey\\] = Date\\.now\\(\\)/);
  assert.match(source, /telegramEntryStatus: cfg\\.notifyEntry/);
  assert.match(source, /telegramEntryStatus: pos\\.telegramEntryStatus \\|\\| 'untracked'/);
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
            { id: 'PTG-OLD', symbol: 'ETHUSDT', entry: 50, qtyInitial: 5, qtyOpen: 4, stop: 48, target: 62, side: 'LONG' },
            { id: 'TERM-1', symbol: 'SOLUSDT', entry: 20, initialQty: 3, remQty: 2, activeStop: 19, target2: 23, side: 'LONG' }
          ],
          journal: []
        });
        if (key === 'eq5_paperbot_live_positions_v1') return JSON.stringify({
          openPositions: [{ id: 'PTG-DUP', symbol: 'BTCUSDT' }]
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

  assert.equal(state.openPositions.length, 2, 'the mirrored id must be filtered but real local positions remain');
  const oldPaperTelegramShape = state.openPositions.find((position) => position.id === 'PTG-OLD');
  assert.equal(oldPaperTelegramShape.initialQty, 5);
  assert.equal(oldPaperTelegramShape.remQty, 4);
  assert.equal(oldPaperTelegramShape.activeStop, 48);
  assert.equal(oldPaperTelegramShape.target2, 62);
});

test('Terminal PnL renderer refuses invalid quantity instead of displaying NaN', () => {
  const source = read('js/strategy/risk-guard.js');
  assert.match(source, /initialQty <= 0/);
  assert.match(source, /PnL indisponível/);
  assert.match(source, /Number\\.isFinite\\(entry\\)/);
  assert.match(source, /p\\.activeStop \\?\\? p\\.stop \\?\\? p\\.stopPrice/);
  assert.match(source, /p\\.target2 \\?\\? p\\.target \\?\\? p\\.surfTarget/);
});

test('local ledger reader consumes openPositions and labels Terminal separately from PaperTelegram', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  const start = source.indexOf('function getLocalOpenTrades()');
  const end = source.indexOf('function timestampSec(', start);
  assert.ok(start >= 0 && end > start);
  const localReader = source.slice(start, end);
  assert.match(localReader, /runtime\\.openPositions/);
  assert.match(localReader, /pLive\\.openPositions/);
  assert.match(localReader, /pLeg\\.openPositions/);
  assert.match(localReader, /paper-telegram/);
  assert.match(localReader, /terminal-paper/);
  assert.match(localReader, /not_applicable/);
});

test('closed history is paginated and exposes origin and Telegram delivery status', () => {
  const source = read('js/ui/backtest-telegram-paper.js');
  assert.doesNotMatch(source, /closedAll\\.slice\\(0,\\s*25\\)/);
  assert.match(source, /historyFiltered\\.slice\\(STATE\\.closedPage \\* pageSize/);
  assert.match(source, /eq-tgp-history-filter/);
  assert.match(source, /eq-tgp-history-next/);
  assert.match(source, /TG ENVIADO/);
  assert.match(source, /TG FALHOU/);
  assert.match(source, /TG NÃO RASTREADO/);
  assert.match(source, /Paper Terminal · Local/);
  assert.match(source, /Paper Local · TG/);
});

test('cloud entry notification is confirmed by Telegram API and copied into its closed-history record', () => {
  const source = read('cloud-worker/telegram-top3-notifier.js');
  const sendStart = source.indexOf('async function sendTelegramMessage(htmlText)');
  const sendEnd = source.indexOf('function ', sendStart + 10);
  const send = source.slice(sendStart, sendEnd);
  assert.match(send, /const body = await r\\.json\\(\\)/);
  assert.match(send, /body\\.ok === true/);
  assert.match(source, /const entryDelivered = await sendTelegramMessage/);
  assert.match(source, /openedPosition\\.telegramEntryStatus = entryDelivered \\? 'sent' : 'failed'/);
  assert.match(source, /telegramEntryStatus: String\\(w\\.telegramEntryStatus \\|\\| 'untracked'\\)/);
});

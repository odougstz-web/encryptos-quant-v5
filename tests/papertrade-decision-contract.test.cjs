'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const Contract = require('../js/core/papertrade-decision-contract.js');

test('Paper Trade approval is created only for a valid symbol and side', () => {
  assert.equal(Contract.createApproval({ symbol: '', approved: true }), null);
  assert.equal(Contract.createApproval({ symbol: 'BTCUSDT', side: 'SIDEWAYS', approved: true }), null);
  const veto = Contract.createApproval({ symbol: 'ETHUSDT', side: 'LONG', approved: false, reason: 'filtro Desk' });
  assert.equal(veto.status, 'VETOED');
  assert.equal(Contract.validateApproval(veto, { symbol: 'ETHUSDT' }).ok, false);
});

test('Paper Bot accepts only a fresh Super Panel approval on automated Super Panel entries', () => {
  const now = Date.now();
  const approved = Contract.createApproval({
    symbol: 'BTCUSDT', side: 'LONG', approved: true, ts: now,
    configRevision: 'desk-123', configUpdatedAt: 123
  });
  assert.equal(Contract.validateApproval(approved, {
    symbol: 'BTCUSDT', configRevision: 'desk-123', configUpdatedAt: 123, now
  }).ok, true);
  assert.equal(Contract.validateApproval(approved, {
    symbol: 'ETHUSDT', configRevision: 'desk-123', configUpdatedAt: 123, now
  }).ok, false);
  assert.equal(Contract.validateApproval(approved, {
    symbol: 'BTCUSDT', configRevision: 'desk-old', configUpdatedAt: 123, now
  }).ok, false);
  assert.equal(Contract.validateApproval(approved, {
    symbol: 'BTCUSDT', configRevision: 'desk-123', configUpdatedAt: 124, now
  }).ok, false);
  assert.equal(Contract.validateApproval(approved, {
    symbol: 'BTCUSDT', configRevision: 'desk-123', configUpdatedAt: 123, now: now + 120001
  }).ok, false);
});

test('Super Panel stamps the decision contract and Paper Bot validates it before opening', () => {
  const panel = read('js/ui/super-ensemble-panel.js');
  const paper = read('js/core/paperbot-telegram-live.js');
  const html = read('index.html');
  assert.match(panel, /EncryptosPaperTradeDecision/);
  assert.match(panel, /decision: paperDecision/);
  assert.match(panel, /configRevision: configRevision/);
  assert.match(paper, /validateApproval\(meta\.decision/);
  assert.match(paper, /String\(meta\.sourcePipeline \|\| ''\) === 'SUPER_PANEL_RADAR'/);
  assert.ok(html.indexOf('papertrade-decision-contract.js') < html.indexOf('paperbot-telegram-live.js'));
});

test('Telegram Cloud consumes only fresh Super Panel Paper Trade decisions for new entries', () => {
  const cloud = read('cloud-worker/telegram-top3-notifier.js');
  assert.match(cloud, /PaperTradeDecisionContract\.validateApproval/);
  assert.match(cloud, /fbReq\('papertrade_decisions\/pending', 'GET'\)/);
  assert.match(cloud, /papertrade_decisions\/pending\/\$\{item\.key\}.*DELETE/s);
  assert.match(cloud, /sourcePipeline: 'SUPER_PANEL_PAPER_TRADE'/);
  assert.doesNotMatch(cloud, /const res = await auditCandidateFull\(/);
  assert.match(cloud, /processedPaperDecisionIds/);
});

test('Super Panel publishes the exact audited order and revision to the Cloud queue', () => {
  const panel = read('js/ui/super-ensemble-panel.js');
  assert.match(panel, /fbJson\('papertrade_decisions\/pending\/' \+ paperDecision\.decisionId, 'PUT'/);
  assert.match(panel, /orderPayload: orderPayload/);
  assert.match(panel, /status: 'PENDING'/);
});

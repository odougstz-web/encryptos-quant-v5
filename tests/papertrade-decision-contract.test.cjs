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


  assert.match(cloud, /telegram_cloud_config\/paperTradeDecisions\/\$\{item\.key\}.*DELETE/s);
  assert.doesNotMatch(cloud, /const res = await auditCandidateFull\(/);
  assert.match(cloud, /processedPaperDecisionIds/);
});

test('Cloud creates its 24x7 approvals from the same Super Panel audit and Desk risk configuration', () => {
  const cloud = require('../cloud-worker/telegram-top3-notifier.js');
  const now = Date.now();
  const audited = {
    symbol: 'SOLUSDT', tf: '5m', readyToEnter: true, reason: 'tridente confirmado',
    deskFilterEvidence: { ltbBroken: true, aboveMedian20: true },
    ltbBroken: true, ltbBreakTimeframes: ['5m', '1h'], aboveMedian20: true,
    chosenEngine: { id: 'E2_RELOAD_INCUBATOR', shortName: 'E2 Reload' },
    accumLabel: '1H R4', bucket: 'E2_PULLBACK', bucketState: 'TRIGGERED',
    isBinanceAlpha: false, phase: 'F3', scores: { E1: 70, E2: 84, E3: 66 },
    ensembleScore: 84, lenses: [], oiEff: 0.8, oiTr4h: 12, eb5: 0.6,
    lsrTr5: 1.2, trMin1: 800, tpsRatio: 1.4, atrPct: 2.1, closedTaker: 1.2,
    distEma29Pct: 1.1, effDistBaseAtr: 1.2, macro: {},
    plan: { entry: 150, stop: 146, liq1: 157, target: 172, bePx: 151, stopPct: 2.67, netRR: 4.8 }
  };
  const payload = cloud.buildPaperTradeOrderPayloadFromAudit(audited, {
    engineControl: { updatedAt: now, risk: { maxLeverage: 12, beTriggerRoePct: 8, partialTakePct: 25, partialTriggerRoePct: 75, riskPerTradePct: 0.5 } },
    leverage: 12
  });
  assert.equal(payload.symbol, 'SOLUSDT');
  assert.equal(payload.decision.approved, true);
  assert.equal(payload.decision.configRevision, String(now));
  assert.equal(payload.signalAudit.engineId, 'E2_RELOAD_INCUBATOR');
  assert.equal(payload.entry, 150);
  assert.equal(payload.stop, 146);
  assert.equal(payload.partialTakePct, 25);
  assert.equal(payload.sourcePipeline, 'SUPER_PANEL_RADAR');
  assert.equal(cloud.configureSuperPanelCloudRuntime instanceof Function, true);
});

test('Telegram Cloud maps a fresh Paper Trade decision into its existing position manager shape', () => {
  const cloud = require('../cloud-worker/telegram-top3-notifier.js');
  const now = Date.now();
  const decision = Contract.createApproval({
    symbol: 'BTCUSDT', side: 'LONG', approved: true, ts: now,
    configRevision: '123', configUpdatedAt: 123
  });
  const record = {
    decision,
    symbol: 'BTCUSDT',
    payload: {
      symbol: 'BTCUSDT', side: 'LONG', tf: '5m', entry: 100, stop: 97, liq1: 104,
      liq2: 106, target: 110, leverage: 10, beTriggerPct: 35,
      partialTakePct: 25, partialTriggerRoePct: 75,
      signalAudit: {
        engineId: 'E2', bucket: 'E2_PULLBACK', timeframe: '5m',
        ensembleScore: 82,
        metrics: { oiTrend: 0.8, lsrTrend5m: 1.2, hftRatio: 1.4, tradesPerMinute: 700, expBtc5m: 0.5, atrPct: 2 }
      }
    }
  };
  const queue = cloud.readAuthorizedPaperTradeDecisions({
    [decision.decisionId]: { status: 'PENDING', expiresAt: decision.expiresAt, decision, orderPayload: record.payload }
  }, { engineControl: { updatedAt: 123 } });
  assert.equal(queue.length, 1);
  const signal = cloud.buildPaperTradeCloudSignal(queue[0], { leverage: 10, beTriggerRoePct: 35, partialTriggerRoePct: 75, engineTf: '15m' });
  assert.equal(signal.symbol, 'BTCUSDT');
  assert.equal(signal.strategyKey, 'E2');
  assert.equal(signal.entry, 100);
  assert.equal(signal.stop, 97);
  assert.equal(signal.target, 110);
  assert.equal(signal.partialTakePct, 25);
  assert.equal(signal.partialTriggerRoePct, 75);
  assert.equal(signal.sourcePipeline, 'SUPER_PANEL_PAPER_TRADE');
});

test('Super Panel publishes the exact audited order and revision to the Cloud queue', () => {
  const panel = read('js/ui/super-ensemble-panel.js');

  assert.match(panel, /fbJson\('telegram_cloud_config\/paperTradeDecisions\/' \+ paperDecision\.decisionId, 'PUT'/);
  assert.match(panel, /status: 'PENDING'/);
});

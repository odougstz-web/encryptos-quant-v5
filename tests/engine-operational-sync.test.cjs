'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const EngineControl = require('../js/core/engine-control-config.js');
const E123 = require('../js/strategy/shared-e123-decision.js');
const {candles:triggerFixture}=require('./fixtures/paper-trigger-fixture.cjs');
const { mergeRuntimeConfig } = require('../cloud-worker/telegram-top3-notifier.js');

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    clear() { values.clear(); }
  };
}

function loadPaperBot() {
  const localStorage = memoryStorage();
  const listeners = {};
  const document = {
    readyState: 'loading',
    addEventListener() {},
    getElementById() { return null; },
    createElement() { return { style: {}, appendChild() {}, addEventListener() {} }; },
    body: { appendChild() {} }
  };
  let reservationSeq = 0;
  const reservations = new Map();
  const ledgerState = {
    schemaVersion: 1,
    revision: 0,
    account: { initialEquityUsd: 1000, equityUsd: 1000, realizedNetUsd: 0 },
    daily: { date: new Date().toISOString().slice(0, 10), tradesOpened: 0, netUsd: 0, startingEquityUsd: 1000, consecutiveLosses: 0, pauseUntilTs: 0 },
    migrations: { browser_v1: { completedAt: 1 }, cloud_v1: { completedAt: 1 } },
    positions: {},
    reservations: {}
  };
  const ledger = {
    async importLegacyOpenPositions() { return { ok: true, imported: 0, updated: 0 }; },
    async read() { return JSON.parse(JSON.stringify(ledgerState)); },
    async reserveOpen(input) {
      const reservation = {
        reservationId: 'TEST_RES_' + (++reservationSeq),
        positionId: 'TEST_PAPER_' + reservationSeq,
        idempotencyKey: input.idempotencyKey
      };
      reservations.set(reservation.reservationId, reservation);
      ledgerState.reservations[reservation.reservationId] = Object.assign({}, reservation, {
        symbol: input.symbol, side: input.side, source: input.source, status: 'RESERVED'
      });
      return { ok: true, reservation };
    },
    async commitOpen(reservationId, position) {
      const reservation = ledgerState.reservations[reservationId];
      if (reservation) reservation.status = 'OPEN';
      ledgerState.positions[position.id] = {
        id: position.id, symbol: position.symbol, side: position.side,
        source: position.source, status: 'OPEN', snapshot: JSON.parse(JSON.stringify(position)),
        reservationId, marginUsd: position.marginUsd
      };
      return { ok: true };
    },
    async releaseReservation() { return { ok: true }; },
    async closePosition(id, closeRecord) {
      if (ledgerState.positions[id]) {
        ledgerState.positions[id].status = 'CLOSED';
        ledgerState.positions[id].closeRecord = closeRecord;
      }
      return { ok: true };
    },
    async updatePosition(id, position) {
      if (!ledgerState.positions[id]) return { ok: false, reason: 'not found' };
      ledgerState.positions[id].snapshot = JSON.parse(JSON.stringify(position));
      return { ok: true };
    }
  };
  const window = {
    localStorage,
    document,
    navigator: {},
    EncryptosEngineControl: EngineControl,
    EncryptosE123Decision:E123,
    EncryptosBacktestTelegramPaper: { getPaperLedger: () => ledger },
    addEventListener(name, callback) { listeners[name] = callback; },
    removeEventListener() {},
    dispatchEvent() { return true; },
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
    setInterval() { return 0; },
    clearInterval() {},
    showToast() {}
  };
  const sandbox = {
    window,
    document,
    navigator: window.navigator,
    CustomEvent: window.CustomEvent,
    console,
    Date,
    Math,
    JSON,
    Array,
    Object,
    Number,
    String,
    Boolean,
    RegExp,
    Map,
    Set,
    Error,
    TypeError,
    RangeError,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout() { return 0; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ ok: true, result: {} }) })
  };
  const source = fs.readFileSync(path.join(root, 'js/core/paperbot-telegram-live.js'), 'utf8');
  sandbox.window.EncryptosPaperExecution = require('../js/strategy/paper-execution.js');
  sandbox.EncryptosUnifiedPaperEngine = require('../js/strategy/unified-paper-engine.js');
  sandbox.window.EncryptosUnifiedPaperEngine = sandbox.EncryptosUnifiedPaperEngine;
  vm.runInNewContext(source, sandbox, { filename: 'js/core/paperbot-telegram-live.js', timeout: 5000 });
  return { bot: window.EncryptosPaperTelegram, window, listeners, localStorage, ledger, reservations, ledgerState };
}

test('Desk shared contract round-trips ML and backtest thresholds for every motor', () => {
  const normalized = EngineControl.normalize({
    strategy: {
      minOiTrend: 3.25,
      minTakerRatio: 1.22,
      minBacktestTrades: 18,
      mlMinProb: 53
    }
  });
  const legacy = EngineControl.toLegacy(normalized);

  assert.equal(normalized.strategy.minBacktestTrades, 18);
  assert.equal(normalized.strategy.mlMinProb, 53);
  assert.equal(legacy.minBacktestTrades, 18);
  assert.equal(legacy.mlMinProb, 53);
  assert.equal(legacy.minOiTrend, 3.25);
});

test('shared risk contract defaults to a finite cap and allows unlimited Paper only by explicit opt-in', () => {
  const defaults = EngineControl.normalize({});
  assert.equal(defaults.risk.maxOpenPositions, 6);
  assert.equal(defaults.risk.allowUnlimitedPaperEntries, false);

  const bounded = EngineControl.normalize({ risk: { maxOpenPositions: 4, allowUnlimitedPaperEntries: false } });
  assert.equal(bounded.risk.maxOpenPositions, 4);
  assert.equal(bounded.risk.allowUnlimitedPaperEntries, false);

  const unlimited = EngineControl.normalize({ risk: { maxOpenPositions: 0, allowUnlimitedPaperEntries: true } });
  assert.equal(unlimited.risk.maxOpenPositions, 0);
  assert.equal(unlimited.risk.allowUnlimitedPaperEntries, true);
  assert.equal(EngineControl.toLegacy(unlimited).allowUnlimitedPaperEntries, true);
});

test('Telegram worker obeys Desk total and directional caps; unlimited requires explicit opt-in', () => {
  const defaults = mergeRuntimeConfig({ paused: false, enabled: true, botActive: true });
  assert.equal(defaults.maxOpenPositions, 6);
  assert.equal(defaults.maxOpenLong, 4);
  assert.equal(defaults.maxOpenShort, 3);
  assert.equal(defaults.allowUnlimitedPaperEntries, false);

  const boundedControl = EngineControl.normalize({ risk: { maxOpenPositions: 2, allowUnlimitedPaperEntries: false } });
  const bounded = mergeRuntimeConfig({ paused: false, enabled: true, botActive: true, engineControl: boundedControl });
  assert.equal(bounded.maxOpenPositions, 2);
  assert.equal(bounded.maxOpenLong, 4);
  assert.equal(bounded.maxOpenShort, 3);
  assert.equal(bounded.allowUnlimitedPaperEntries, false);

  const unlimitedControl = EngineControl.normalize({ risk: { maxOpenPositions: 0, allowUnlimitedPaperEntries: true } });
  const unlimited = mergeRuntimeConfig({ paused: false, enabled: true, botActive: true, engineControl: unlimitedControl });
  assert.equal(unlimited.maxOpenPositions, 0);
  assert.equal(unlimited.maxOpenLong, 0);
  assert.equal(unlimited.maxOpenShort, 0);
  assert.equal(unlimited.allowUnlimitedPaperEntries, true);
});

test('Paper Bot applies the Desk finite cap and only accepts explicit unlimited Paper mode', () => {
  const { bot } = loadPaperBot();
  const bounded = EngineControl.normalize({ risk: { maxOpenPositions: 3, allowUnlimitedPaperEntries: false } });
  bot.applyOperationalConfig({ engineControl: bounded, operational: { paused: false, enabled: true, botActive: true } });
  assert.equal(bot.getConfig().maxOpenPositions, 3);
  assert.equal(bot.getConfig().allowUnlimitedPaperEntries, false);

  const unlimited = EngineControl.normalize({ risk: { maxOpenPositions: 0, allowUnlimitedPaperEntries: true } });
  bot.applyOperationalConfig({ engineControl: unlimited, operational: { paused: false, enabled: true, botActive: true } });
  assert.equal(bot.getConfig().maxOpenPositions, 0);
  assert.equal(bot.getConfig().allowUnlimitedPaperEntries, true);

  const source = fs.readFileSync(path.join(root, 'js/core/paperbot-telegram-live.js'), 'utf8');
  assert.doesNotMatch(source, /PAPER_TEST_UNLIMITED_ENTRIES/);
  assert.match(source, /cfg\.allowUnlimitedPaperEntries === true \? 0/);
});

test('Desk exposes an explicit unlimited-test toggle and preserves finite position limits', () => {
  const source = fs.readFileSync(path.join(root, 'desk.html'), 'utf8');
  assert.match(source, /id="cUnlimitedPaperEntries"/);
  assert.match(source, /allowUnlimitedPaperEntries:\$id\('cUnlimitedPaperEntries'\)\.checked/);
  assert.match(source, /maxOpenPositions:\$id\('cUnlimitedPaperEntries'\)\.checked\?0:Math\.max\(1/);
  assert.doesNotMatch(source, /var c=S\.cfg; c\.maxOpenPositions=0/);
});

test('Telegram worker fails closed if Firebase config is absent or has no explicit Desk switch', () => {
  for (const cfg of [null, undefined, {}, { engineControl: EngineControl.DEFAULT_CONFIG }]) {
    const merged = mergeRuntimeConfig(cfg);
    assert.equal(merged.paused, true);
    assert.equal(merged.botActive, false);
    assert.equal(merged.enabled, false);
    assert.equal(merged.operationalStateKnown, false);
  }
});

test('Telegram worker gives Desk paused flag precedence over conflicting legacy booleans', () => {
  const paused = mergeRuntimeConfig({ paused: true, enabled: true, botActive: true });
  assert.equal(paused.paused, true);
  assert.equal(paused.botActive, false);
  assert.equal(paused.operationalStateKnown, true);

  const active = mergeRuntimeConfig({ paused: false, enabled: false, botActive: false });
  assert.equal(active.paused, false);
  assert.equal(active.botActive, true);
  assert.equal(active.operationalStateKnown, true);
});

test('Telegram worker consumes Desk risk, strategy and macro-to-entry timeframe settings', () => {
  const merged = mergeRuntimeConfig({
    paused: false,
    enabled: true,
    botActive: true,
    engineControl: {
      risk: {
        leverageMode: 'FIXED',
        leverage: 8,
        maxLeverage: 8,
        riskPerTradePct: 0.75,
        stopMode: 'ATR',
        atrStopMult: 1.8,
        fixedStopPct: 2.4,
        minStopPct: 0.8,
        maxStopPct: 3.2,
        beTriggerRoePct: 12,
        partialTriggerRoePct: 30,
        maxOpenPositions: 4,
        cooldownMin: 25,
        maxDailyDdPct: 2
      },
      mtf: {
        enabled: true,
        travelMode: 'CUSTOM_MATRIX',
        macroPrimaryTf: '1d',
        macroSecondaryTf: '4h',
        confirmationTf: '1h',
        entryTf: '5m',
        surfPrimaryTf: '15m',
        surfSecondaryTf: '1h',
        exitTf: '5m'
      },
      strategy: {
        sideMode: 'LONG_ONLY',
        minPhase: 'F3',
        maxDistEma29Pct: 2.8,
        minScoreLong: 82,
        minScoreShort: 84,
        minOiTrend: 3,
        minTakerRatio: 1.2,
        minBacktestTrades: 18,
        mlMinProb: 53,
        requireOosPositive: true
      }
    }
  });

  assert.equal(merged.paused, false);
  assert.equal(merged.leverage, 8);
  assert.equal(merged.adaptiveLeverageEnabled, false);
  assert.equal(merged.riskPerTradePct, 0.75);
  assert.equal(merged.stopMode, 'STRUCTURAL');
  assert.equal(merged.maxStopPct, 3.2);
  assert.equal(merged.stopAtrMult, 1.8);
  assert.equal(merged.sideMode, 'LONG_ONLY');
  assert.equal(merged.engineTf, '5m');
  assert.equal(merged.macroPrimaryTf, '1d');
  assert.equal(merged.macroSecondaryTf, '4h');
  assert.equal(merged.confirmationTf, '1h');
  assert.equal(merged.minScoreLong, 82);
  assert.equal(merged.minOiTrend, 3);
  assert.equal(merged.minTakerRatio, 1.2);
  assert.equal(merged.minBacktestTrades, 18);
  assert.equal(merged.mlMinProb, 53);
});

test('Paper Bot blocks auto entries until Desk state is confirmed and honors pause/resume', async () => {
  const { bot, reservations } = loadPaperBot();
  const order = {
    symbol: 'TESTUSDT',
    side: 'LONG',
    tf: '5m',
    entry: 100,
    stop: 98.5,
    leverage: 8,
    score: 60,
    oiTrend: 4,
    mlProb: 20,
    phase: 'F3',
    stats: { totalExec: 2, oosNetPct: -4 },
    signalMetrics: { takerRatio: 1.35, distEma29Pct: 5.0 }
  };

  const unknown = await bot.openPaperPosition(order, { manual: false, source: 'sync-test' });
  assert.equal(unknown.ok, false);
  assert.match(unknown.reason, /Desk ainda não confirmado/);
  assert.equal(bot.getState().decisionLog[0].stage, 'EXECUTION');
  assert.equal(bot.getState().decisionLog[0].verdict, 'SKIPPED');
  assert.match(bot.getState().decisionLog[0].reason, /Desk ainda não confirmado/);

  const control = EngineControl.normalize({
    risk: { leverageMode: 'FIXED', leverage: 8, maxLeverage: 8, stopMode: 'STRUCTURAL', maxStopPct: 3 },
    strategy: {
      sideMode: 'BOTH',
      minPhase: 'F3',
      minScoreLong: 80,
      minScoreShort: 84,
      minOiTrend: 3,
      minTakerRatio: 1.2,
      maxDistEma29Pct: 2.5,
      minBacktestTrades: 12,
      mlMinProb: 50,
      requireOosPositive: true
    }
  });

  bot.applyOperationalConfig({ engineControl: control, operational: { paused: true, enabled: false, botActive: false } });
  const paused = await bot.openPaperPosition(order, { manual: false, source: 'sync-test' });
  assert.equal(paused.ok, false);
  assert.match(paused.reason, /pausado pelo Desk/);
  assert.equal(bot.getState().decisionLog[0].verdict, 'SKIPPED');
  assert.match(bot.getState().decisionLog[0].reason, /pausado pelo Desk/);

  bot.applyOperationalConfig({ engineControl: control, operational: { paused: false, enabled: true, botActive: true } });
  const cfg = bot.getConfig();
  assert.equal(cfg.operationalConfirmed, true);
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.minOiTrend, 3);
  assert.equal(cfg.mlMinProb, 50);
  assert.equal(cfg.minBacktestTrades, 12);
  assert.equal(cfg.minScoreLong, 80);
  assert.equal(cfg.mtfConfig.entryTf, '5m');

  const e3 = Object.assign({}, order, {
    score: 90,
    strategyName: 'E3 · Nova Oportunidade',
    signalMetrics: { takerRatio: 1.35, distEma29Pct: 1.0 }
  });
  const e3Blocked = await bot.openPaperPosition(e3, { manual: false, source: 'sync-test' });
  assert.equal(e3Blocked.ok, false);
  assert.match(e3Blocked.reason, /Amostra de backtest insuficiente/);
  assert.equal(bot.getState().decisionLog[0].verdict, 'SKIPPED');
  assert.equal(bot.getState().decisionLog[0].strategyKey, 'E3');

  const e1Tag = Object.assign({}, order, { strategyName: 'E1 · Começo da Onda' });
  const e1TagOnly = await bot.openPaperPosition(e1Tag, { manual: false, source: 'sync-test' });
  assert.equal(e1TagOnly.ok,false);
  assert.match(e1TagOnly.reason,/Score/);
  const clockSec=Math.floor(Date.now()/1000), closeSec=Math.floor(clockSec/300)*300;
  const rawBars=triggerFixture({end:closeSec,symbol:'TESTUSDT',setup:'E1'});
  const shift=100-rawBars.at(-1).close;
  const bars=rawBars.map(x=>({...x,open:x.open+shift,close:x.close+shift,low:x.low+shift,high:x.high+shift}));
  const proof=E123.buildPaperTriggerEvidence({candles:bars,symbol:'TESTUSDT',side:'LONG',tf:'5m',asOfSec:clockSec,triggerOpenSec:closeSec-300});
  assert.equal(proof.status,'PASS',proof.reason);
  const noProof=await bot.openPaperPosition({...e1Tag, strategyKey:'E1', route:{isRootEntry:true,rootFivePillarsApproved:true}}, {manual:false});
  assert.equal(noProof.ok,false);
  assert.match(noProof.reason,/GATILHO_ESTRUTURAL/);
  const signalClick=await bot.openPaperPosition({...e1Tag,strategyKey:'E1',signalAudit:{source:'SUPER_PANEL_RADAR'}},{manual:true});
  assert.equal(signalClick.ok,false);
  assert.match(signalClick.reason,/GATILHO_ESTRUTURAL/);
  const e1Root = Object.assign({}, e1Tag, {strategyKey:'E1', paperTrigger:proof, route:{isRootEntry:true,rootFivePillarsApproved:true}});
  const opened = await bot.openPaperPosition(e1Root, { manual: false, source: 'sync-test' });
  assert.equal(opened.ok, true, opened.reason || 'E1 root entry should preserve the Telegram root-entry exception.');
  assert.equal(bot.getState().decisionLog[0].verdict, 'OPENED');
  assert.equal(bot.getState().decisionLog[0].positionId, opened.position.id);
  assert.equal(bot.getState().decisionLog[0].strategyKey, 'E1');
  assert.equal(bot.getState().decisionLog[0].schema, 'encryptos.decision-event.v1');
  assert.equal(bot.getState().decisionLog[0].sourcePipeline, 'LOCAL_PAPERBOT');
  assert.equal(bot.getState().openPositions[0].source, 'PAPER_RADAR');
  assert.match(bot.getState().openPositions[0].id, /^TEST_PAPER_/);
  assert.equal(reservations.size, 1, 'only the approved E1 signal may reserve a position');
  assert.equal(bot.getState().openPositions[0].paperReservationId, [...reservations.keys()][0]);
  assert.ok(bot.getState().decisionLog.length >= 4);
});

test('Desk UI writes the same configurable backtest sample threshold consumed by Telegram and Paper Bot', () => {
  const source = fs.readFileSync(path.join(root, 'desk.html'), 'utf8');
  assert.match(source, /id="cMinBtTrades"/);
  assert.match(source, /minBacktestTrades=Math\.max\(1,Math\.round\(\+S\.cfg\.minBacktestTrades\|\|20\)\)/);
  assert.match(source, /rawControl\.strategy\.minBacktestTrades=/);
  assert.match(source, /Consultar o worker/);
  assert.match(source, /currentPaused!==initial.paused/);
  assert.doesNotMatch(source, /st\.totalExec>=2/);
});

test('Engine Control emits and persists the Desk operational state alongside shared strategy config', () => {
  const values = new Map();
  const events = [];
  const listeners = {};
  const localStorage = {
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); }
  };
  const sandbox = {
    localStorage,
    console,
    Date,
    Math,
    JSON,
    Array,
    Object,
    Number,
    String,
    Boolean,
    RegExp,
    addEventListener(name, callback) { listeners[name] = callback; },
    dispatchEvent(event) { events.push(event); return true; },
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; }
  };
  sandbox.globalThis = sandbox;
  const source = fs.readFileSync(path.join(root, 'js/core/engine-control-config.js'), 'utf8');
  vm.runInNewContext(source, sandbox, { filename: 'js/core/engine-control-config.js', timeout: 5000 });

  const api = sandbox.EncryptosEngineControl;
  api.applyRemote({
    paused: true,
    enabled: true,
    botActive: true,
    engineControl: EngineControl.DEFAULT_CONFIG
  });

  assert.equal(api.getOperationalState().enabled, false);
  assert.equal(JSON.parse(values.get(api.OPERATIONAL_STORAGE_KEY)).enabled, false);
  const event = events.filter((item) => item.type === 'eq5:engine-control-changed').at(-1);
  assert.ok(event);
  assert.equal(event.detail.operational.enabled, false);

  const nextState = JSON.stringify({ enabled: true, paused: false, updatedAt: Date.now(), source: 'desk-storage-test' });
  values.set(api.OPERATIONAL_STORAGE_KEY, nextState);
  listeners.storage({ key: api.OPERATIONAL_STORAGE_KEY, newValue: nextState });
  assert.equal(api.getOperationalState().enabled, true);
});

test('Paper Bot settings modal cannot override the Desk master switch or shared risk filters', () => {
  const source = fs.readFileSync(path.join(root, 'js/core/paperbot-telegram-live.js'), 'utf8');
  assert.match(source, /id="eq-ptg-on"[^>]*disabled/);
  assert.match(source, /id="eq-ptg-mode" disabled/);
  assert.match(source, /id="eq-ptg-be" type="number" value="[^"]+" disabled/);
  assert.match(source, /id="eq-ptg-oi" type="number" step="0\.5" value="[^"]+" disabled/);
  assert.match(source, /id="eq-ptg-oos"[^>]*disabled/);
  assert.doesNotMatch(source, /cfg\.enabled = Boolean\(document\.getElementById\('eq-ptg-on'/);
  assert.doesNotMatch(source, /cfg\.minOiTrend = Number\(document\.getElementById\('eq-ptg-oi'/);
  assert.doesNotMatch(source, /function setEnabled\(/);
});


test('Paper Radar restores canonical positions and reconciles a close after a browser restart', async () => {
  const { bot, ledgerState } = loadPaperBot();
  const snapshot = {
    id: 'PAPER_RESTORE_1', source: 'PAPER_RADAR', symbol: 'SOLUSDT', side: 'LONG',
    entry: 100, stop: 95, initialStop: 95, qtyInitial: 2, qtyOpen: 2,
    notionalInitial: 200, marginUsd: 50, leverage: 4, lastPrice: 102,
    openedAt: Date.now() - 60000, partials: []
  };
  ledgerState.positions[snapshot.id] = {
    id: snapshot.id, symbol: snapshot.symbol, side: snapshot.side, source: 'PAPER_RADAR',
    status: 'OPEN', reservationId: 'RES_RESTORE_1', snapshot
  };

  const restored = await bot.restoreCanonicalPositions();
  assert.equal(restored.restored, 1);
  assert.equal(bot.getState().openPositions.length, 1);
  assert.equal(bot.getState().openPositions[0].id, snapshot.id);

  const closeRecord = { id: snapshot.id, source: 'PAPER_RADAR', netUsd: 12.5, reason: 'STOP / TARGET RECOVERY' };
  ledgerState.positions[snapshot.id].status = 'CLOSED';
  ledgerState.positions[snapshot.id].closeRecord = closeRecord;
  // Simulate the canonical RTDB transaction: close PnL is already credited
  // before the browser performs restart recovery.
  ledgerState.account.equityUsd = 1012.5;
  ledgerState.account.realizedNetUsd = 12.5;
  const reconciled = await bot.restoreCanonicalPositions();
  assert.equal(reconciled.closedRecovered, 1);
  assert.equal(bot.getState().openPositions.length, 0);
  assert.equal(bot.getState().journal.some(row => row.id === snapshot.id), true);
  assert.equal(bot.getState().equity, 1012.5);

  await bot.restoreCanonicalPositions();
  assert.equal(bot.getState().equity, 1012.5, 'restart reconciliation must not realize the same close twice');
  assert.equal(bot.getState().journal.filter(row => row.id === snapshot.id).length, 1);
});

test('Paper operational risk clamps structural stop and leverage while retaining the selected ROE budget',()=>{
 const config=mergeRuntimeConfig({paused:false,adaptiveLeverageEnabled:true,stopMode:'ATR',maxStopPct:5,leverage:45,riskBudgetRoePct:11});
 assert.equal(config.stopMode,'STRUCTURAL');
 assert.equal(config.maxStopPct,3.5);
 assert.equal(config.leverage,25);
 assert.equal(config.adaptiveLeverageEnabled,true);
 assert.equal(config.riskBudgetRoePct,11);
 assert.equal(config.engineControl.risk.maxStopPct,3.5);
});

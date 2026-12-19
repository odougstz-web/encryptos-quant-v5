'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EngineControl = require('../js/core/engine-control-config.js');

test('default hierarchy checks 4H and 1D macro, 1H confirmation, then a smaller entry TF', () => {
  const cfg = EngineControl.normalize({});
  const layers = EngineControl.resolveTimeframes('15m', null, cfg);

  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '5m');
  assert.equal(layers.surfPrimaryTf, '15m');
  assert.equal(layers.surfSecondaryTf, '1h');
  assert.equal(layers.exitTf, '5m');
});

test('Paper unlimited mode requires an explicit flag; finite Desk caps are preserved', () => {
  const defaults = EngineControl.normalize({});
  const legacyDeskCap = EngineControl.normalize({ risk: { maxOpenPositions: 6 } });
  const remoteCap = EngineControl.normalize({ risk: { maxOpenPositions: 3 } });
  const explicitUnlimited = EngineControl.normalize({
    risk: { maxOpenPositions: 0, allowUnlimitedPaperEntries: true }
  });

  assert.equal(defaults.risk.maxOpenPositions, 6);
  assert.equal(defaults.risk.allowUnlimitedPaperEntries, false);
  assert.equal(legacyDeskCap.risk.maxOpenPositions, 6);
  assert.equal(remoteCap.risk.maxOpenPositions, 3);
  assert.equal(explicitUnlimited.risk.maxOpenPositions, 0);
  assert.equal(explicitUnlimited.risk.allowUnlimitedPaperEntries, true);
});

test('approved learned timeframe changes only the entry layer, not macro context', () => {
  const cfg = EngineControl.normalize({ mtf: { useLearnedTimeframe: true, entryTf: '15m' } });
  const layers = EngineControl.resolveTimeframes('15m', '5m', cfg);

  assert.equal(layers.entryTf, '5m');
  assert.equal(layers.learnedTimeframeUsed, true);
  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
});

test('disabling learned timeframe keeps the operator-selected entry timeframe', () => {
  const cfg = EngineControl.normalize({ mtf: { useLearnedTimeframe: false, entryTf: '15m' } });
  const layers = EngineControl.resolveTimeframes('15m', '5m', cfg);

  assert.equal(layers.entryTf, '15m');
  assert.equal(layers.learnedTimeframeUsed, false);
});

test('canonical Wyckoff profile uses the intended 4H/1D/1H macro hierarchy', () => {
  const cfg = EngineControl.normalize({ mtf: { travelMode: 'CANONICAL_WYCKOFF' } });
  const layers = EngineControl.resolveTimeframes('15m', null, cfg);

  assert.equal(layers.macroPrimaryTf, '4h');
  assert.equal(layers.macroSecondaryTf, '1d');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '5m');
});

test('custom matrix preserves operator-selected timeframes', () => {
  const cfg = EngineControl.normalize({
    mtf: {
      travelMode: 'CUSTOM_MATRIX',
      macroPrimaryTf: '1d',
      macroSecondaryTf: '4h',
      confirmationTf: '1h',
      entryTf: '3m',
      surfPrimaryTf: '15m',
      surfSecondaryTf: '1h',
      exitTf: '5m',
      useLearnedTimeframe: false
    }
  });
  const layers = EngineControl.resolveTimeframes('15m', '5m', cfg);

  assert.equal(layers.macroPrimaryTf, '1d');
  assert.equal(layers.macroSecondaryTf, '4h');
  assert.equal(layers.confirmationTf, '1h');
  assert.equal(layers.entryTf, '3m');
  assert.equal(layers.surfPrimaryTf, '15m');
  assert.equal(layers.exitTf, '5m');
});

test('legacy Desk fields and nested engineControl round-trip without losing risk or MTF settings', () => {
  const raw = {
    leverage: 12,
    adaptiveLeverageEnabled: false,
    riskPerTradePct: 0.75,
    stopMode: 'ATR',
    stopAtrMult: 1.8,
    maxStopPct: 4,
    engineTf: '5m',
    travelMode: 'CUSTOM_MATRIX',
    macroPrimaryTf: '1d',
    macroSecondaryTf: '4h',
    confirmationTf: '1h',
    sideMode: 'BOTH',
    engineControl: {
      risk: { fixedStopPct: 2.2 },
      mtf: { useLearnedTimeframe: false },
      strategy: { minPhase: 'F4' }
    }
  };
  const cfg = EngineControl.fromLegacy(raw);
  const legacy = EngineControl.toLegacy(cfg);

  assert.equal(cfg.risk.leverageMode, 'FIXED');
  assert.equal(cfg.risk.maxLeverage, 12);
  assert.equal(cfg.risk.riskPerTradePct, 0.75);
  assert.equal(cfg.risk.stopMode, 'ATR');
  assert.equal(cfg.risk.atrStopMult, 1.8);
  assert.equal(cfg.risk.fixedStopPct, 2.2);
  assert.equal(cfg.mtf.entryTf, '5m');
  assert.equal(cfg.mtf.macroPrimaryTf, '1d');
  assert.equal(cfg.mtf.macroSecondaryTf, '4h');
  assert.equal(cfg.mtf.useLearnedTimeframe, false);
  assert.equal(cfg.strategy.minPhase, 'F4');
  assert.equal(legacy.leverage, 12);
  assert.equal(legacy.engineTf, '5m');
  assert.equal(legacy.stopMode, 'ATR');
});

test('invalid and unsafe numeric values are clamped into the supported risk envelope', () => {
  const cfg = EngineControl.normalize({
    risk: { leverage: 1000, maxLeverage: 1000, riskPerTradePct: 20, fixedStopPct: -3, maxStopPct: -4 },
    mtf: { travelMode: 'UNKNOWN', entryTf: '2w', macroPrimaryTf: '2w' },
    strategy: { sideMode: 'UPSIDE_DOWN', minScoreLong: 200 }
  });

  assert.equal(cfg.risk.maxLeverage, 50);
  assert.equal(cfg.risk.riskPerTradePct, 3);
  assert.equal(cfg.risk.fixedStopPct, 0.25);
  assert.equal(cfg.risk.maxStopPct, cfg.risk.minStopPct);
  assert.equal(cfg.mtf.travelMode, 'AUTO_TRAVEL');
  assert.equal(cfg.mtf.entryTf, '5m');
  assert.equal(cfg.mtf.macroPrimaryTf, '4h');
  assert.equal(cfg.strategy.sideMode, 'BOTH');
  assert.equal(cfg.strategy.minScoreLong, 100);
});


test('HFT and Swing presets select their own entry timeframe unless an approved learned TF exists', () => {
  const hft = EngineControl.normalize({ mtf: { travelMode: 'FAST_HFT_SCALP', entryTf: '5m', useLearnedTimeframe: false } });
  const swing = EngineControl.normalize({ mtf: { travelMode: 'SWING_MEGA_RUNNER', entryTf: '5m', useLearnedTimeframe: false } });
  assert.equal(EngineControl.resolveTimeframes('15m', null, hft).entryTf, '1m');
  assert.equal(EngineControl.resolveTimeframes('15m', null, swing).entryTf, '15m');
  const learnedHft = EngineControl.normalize({ mtf: { travelMode: 'FAST_HFT_SCALP', entryTf: '5m', useLearnedTimeframe: true } });
  assert.equal(EngineControl.resolveTimeframes('15m', '3m', learnedHft).entryTf, '3m');
});


test('Desk-owned Cloud Worker settings round-trip through the shared contract', () => {
  const cfg = EngineControl.fromLegacy({
    engineControl: {
      worker: {
        engineCandlesLimit: 420,
        engineMaxCandidates: 9,
        enableReversals: false,
        useLiquidityFilter: false,
        minCorridorRR: 1.8,
        beAtrMult: 1.2,
        maxHoldHours: 36,
        beReentryCooldownMin: 12,
        riskBudgetRoePct: 9,
        capitalUsd: 2500,
        enableMl: false,
        onlyBinanceAlpha: true,
        autoTightenVacuum: false
      }
    }
  });
  const legacy = EngineControl.toLegacy(cfg);
  assert.equal(legacy.engineCandlesLimit, 420);
  assert.equal(legacy.engineMaxCandidates, 9);
  assert.equal(legacy.enableReversals, false);
  assert.equal(legacy.useLiquidityFilter, false);
  assert.equal(legacy.minCorridorRR, 1.8);
  assert.equal(legacy.beAtrMult, 1.2);
  assert.equal(legacy.maxHoldHours, 36);
  assert.equal(legacy.beReentryCooldownMin, 12);
  assert.equal(legacy.riskBudgetRoePct, 9);
  assert.equal(legacy.capitalUsd, 2500);
  assert.equal(legacy.mlEnabled, false);
  assert.equal(legacy.onlyBinanceAlpha, true);
  assert.equal(legacy.autoTightenVacuum, false);
});

test('Cloud Worker controls are normalized into safe ranges', () => {
  const cfg = EngineControl.normalize({ worker: {
    engineCandlesLimit: 9999,
    engineMaxCandidates: 99,
    minCorridorRR: -5,
    beAtrMult: 9,
    maxHoldHours: 999
  }});
  assert.equal(cfg.worker.engineCandlesLimit, 500);
  assert.equal(cfg.worker.engineMaxCandidates, 20);
  assert.equal(cfg.worker.minCorridorRR, 0.5);
  assert.equal(cfg.worker.beAtrMult, 2);
  assert.equal(cfg.worker.maxHoldHours, 168);
});


test('Paper Bot sync receipt confirms the exact Desk revision and exposes no Firebase secret', async () => {
  const previousFetch = global.fetch;
  const previousCloudSync = global.EncryptosCloudSync;
  const requests = [];
  global.EncryptosCloudSync = { getConfig: () => ({
    dbUrl: 'https://encryptos-cloud-default-rtdb.firebaseio.com',
    authSecret: 'test-secret-must-not-enter-receipt'
  }) };
  global.fetch = async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return { ok: true, status: 200 };
  };
  try {
    const result = await EngineControl.publishSyncAck('paperBot', {
      configRevision: 'desk-12345',
      configRevisionAt: 12345,
      updatedAt: 12345,
      engineControl: { version: 1, updatedAt: 12345 }
    }, {
      consumer: 'test-paper-consumer',
      operationalConfirmed: true,
      operationalEnabled: true
    });
    assert.equal(result.ok, true);
    assert.equal(result.ack.sourceRevision, 'desk-12345');
    assert.equal(result.ack.status, 'APPLIED');
    assert.equal(result.ack.operationalConfirmed, true);
    assert.equal(requests.length, 1);
    assert.match(requests[0].url, /engine_config_sync_status\/paperBot\.json/);
    assert.equal(JSON.stringify(requests[0].body).includes('test-secret-must-not-enter-receipt'), false);
  } finally {
    global.fetch = previousFetch;
    if (previousCloudSync === undefined) delete global.EncryptosCloudSync;
    else global.EncryptosCloudSync = previousCloudSync;
  }
});


test('shared Desk contract exposes finite LONG and SHORT caps and unlimited only by explicit opt-in', () => {
  const defaults = EngineControl.normalize({});
  assert.equal(defaults.risk.maxOpenPositions, 6);
  assert.equal(defaults.risk.maxOpenLong, 4);
  assert.equal(defaults.risk.maxOpenShort, 3);
  assert.equal(defaults.risk.allowUnlimitedPaperEntries, false);
  const bounded = EngineControl.normalize({ risk: { maxOpenPositions: 5, maxOpenLong: 2, maxOpenShort: 1 } });
  const legacy = EngineControl.toLegacy(bounded);
  assert.equal(legacy.maxOpenPositions, 5);
  assert.equal(legacy.maxOpenLong, 2);
  assert.equal(legacy.maxOpenShort, 1);
  const unlimited = EngineControl.normalize({ risk: { maxOpenPositions: 0, maxOpenLong: 0, maxOpenShort: 0, allowUnlimitedPaperEntries: true } });
  assert.equal(unlimited.risk.maxOpenPositions, 0);
  assert.equal(unlimited.risk.maxOpenLong, 0);
  assert.equal(unlimited.risk.maxOpenShort, 0);
});

test('chart never infers a Top N cutoff from the number of published Cloud analyses', () => {
  const ctx = { symbol: 'BTWUSDT', tf: '15M', side: 'LONG' };
  const radar = { ts: 1000, scannedQueue: Array.from({ length: 11 }, (_, i) => ({
    symbol: 'OTHER' + i + 'USDT', tf: '15m', side: 'LONG', verdict: 'VETOED'
  })) };
  assert.deepEqual(EngineControl.workerChartAudit(radar, ctx, 1010), {
    analysis: 'Cloud · sem parecer para 15m · LONG no último ciclo; motivo não publicado', execution: null
  });
  radar.scanCoverage = { schemaVersion: 1, bySymbol: {
    BTWUSDT: { status: 'NOT_QUEUED', reason: 'fora_da_fila_de_processamento_14(rank_85)' }
  } };
  assert.match(EngineControl.workerChartAudit(radar, ctx, 1010).analysis, /Limite da fila.*14 vagas/);
  radar.scannedQueue = undefined;
  radar.scanCoverage.bySymbol.BTWUSDT = { status: 'SKIPPED', tf: '15m', side: 'LONG', reason: 'sem_candles_suficientes' };
  assert.match(EngineControl.workerChartAudit(radar, ctx, 1010).analysis, /15m.*LONG.*Análise não concluída.*Velas insuficientes/);
  assert.match(EngineControl.workerChartAudit(radar, ctx, 130000).analysis, /sem parecer recente/);
});

test('chart correlates the exact symbol/side/timeframe and separates the Ledger refusal', () => {
  const ctx = { symbol: 'BTWUSDT', tf: '15m', side: 'LONG' };
  const exact = { symbol: 'BTWUSDT', signalId: 'exact', tf: '15m', side: 'LONG', verdict: 'APPROVED' };
  const others = [
    { ...exact, signalId: 'wrong-tf', tf: '1m', verdict: 'VETOED', vetoReason: 'fase_F2_abaixo_minimo_F3' },
    { ...exact, signalId: 'wrong-side', side: 'SHORT', verdict: 'VETOED', vetoReason: 'fluxo_contra' },
    { ...exact, signalId: 'wrong-symbol', symbol: 'RIVERUSDT' }
  ];
  const daily = { engine: 'CANONICAL_EXECUTION_GATE', verdict: 'SKIPPED', reason: 'Limite diário global de operações (3/3, incluindo reservas).' };
  const otherLedger = { symbol: 'BTWUSDT', comparisonId: 'old', side: 'LONG', decisions: [daily] };
  const radar = { ts: 1000, scannedQueue: others, paperShadow: { rows: [otherLedger] } };
  assert.deepEqual(EngineControl.workerChartAudit(radar, ctx, 1010), {
    analysis: 'Cloud · sem parecer para 15m · LONG neste ciclo', execution: null
  });
  radar.scannedQueue.push(exact);
  assert.match(EngineControl.workerChartAudit(radar, ctx, 1010).execution, /Sem confirmação/);
  radar.paperShadow.rows.push({ ...otherLedger, comparisonId: 'exact' });
  assert.deepEqual(EngineControl.workerChartAudit(radar, ctx, 1010), {
    analysis: 'Cloud · 15m · LONG · Análise aprovada no ciclo',
    execution: 'Ledger · Execução recusada · ' + daily.reason
  });
  radar.paperShadow.rows[1].decisions = [{ ...daily, reason: 'bot_pausado_na_desk' }];
  assert.equal(EngineControl.workerChartAudit(radar, ctx, 1010).execution,
    'Execução Paper · Não iniciada · Bot pausado no Desk');
  assert.deepEqual(EngineControl.currentWorkerRows(radar, 130000), []);
});

test('standalone chart loads shared Cloud audit status, not legacy rank guesses', () => {
  const fs = require('node:fs');
  const p = name => require('node:path').join(__dirname, '..', name);
  const chart = fs.readFileSync(p('chart.html'), 'utf8');
  const view = fs.readFileSync(p('js/ui/ml-view.js'), 'utf8');
  assert.match(chart, /engine-control-config\.js\?v=[^"]+"[\s\S]+?ml-view\.js\?v=/);
  assert.match(view, /isTailWindow\s*\? \(root\.EncryptosEngineControl\?\.workerChartAudit\(inspectorState\.cloudRadar, \{ symbol: sym, tf, side \}\)/);
  assert.doesNotMatch(view, /fora das Top|cloudQueueHit|fetchFirebaseNode\('telegram_cloud_state'\)/);
});

/**
 * ENCRYPTOS QUANT v5 — Shared Engine Control Contract
 * One operational configuration for Desk, browser engines, Paper Bot and Cloud Worker.
 * CommonJS + browser UMD; no build step or external dependencies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.EncryptosEngineControl = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var STORAGE_KEY = 'eq5_engine_control_config_v1';
  var OPERATIONAL_STORAGE_KEY = 'eq5_engine_operational_state_v1';
  var VERSION = 1;
  var TF = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1d'];
  var DEFAULT_CONFIG = {
    version: VERSION,
    updatedAt: 0,
    risk: {
      leverageMode: 'ADAPTIVE',
      leverage: 10,
      maxLeverage: 10,
      riskPerTradePct: 0.5,
      paperMarginPct: 1,
      paperLossRoePct: 50,
      stopMode: 'STRUCTURAL',
      fixedStopPct: 3.0,
      atrStopMult: 1.5,
      minStopPct: 0.75,
      maxStopPct: 3.0,
      beTriggerRoePct: 8,
      partialTakePct: 25,
      partialTriggerRoePct: 20,
      allowUnlimitedPaperEntries: false,
      maxTradesPerDay: 3,
      maxOpenPositions: 6,
      maxOpenLong: 4,
      maxOpenShort: 3,
      cooldownMin: 45,
      maxDailyDdPct: 1.5
    },
    mtf: {
      enabled: true,
      travelMode: 'AUTO_TRAVEL',
      useLearnedTimeframe: true,
      macroFilterMode: 'BALANCED',
      macroPrimaryTf: '4h',
      macroSecondaryTf: '1d',
      confirmationTf: '1h',
      entryTf: '5m',
      surfPrimaryTf: '15m',
      surfSecondaryTf: '1h',
      exitTf: '5m'
    },
    strategy: {
      sideMode: 'BOTH',
      minPhase: 'F3',
      maxDistEma29Pct: 3.5,
      minScoreLong: 70,
      minScoreShort: 74,
      minOiTrend: 2.0,
      minTakerRatio: 1.15,
      minBacktestTrades: 20,
      mlMinProb: 46,
      requireOosPositive: true,
      requireLtbBreak: false,
      requireMedian20: false
    },
    worker: {
      engineCandlesLimit: 360,
      engineMaxCandidates: 14,
      enableReversals: true,
      useLiquidityFilter: true,
      minCorridorRR: 1.25,
      beAtrMult: 0.95,
      maxHoldHours: 72,
      beReentryCooldownMin: 5,
      riskBudgetRoePct: 11,
      capitalUsd: 1000,
      enableMl: true,
      onlyBinanceAlpha: false,
      autoTightenVacuum: true
    }
  };

  function copy(value) {
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (key) { out[key] = copy(value[key]); });
      return out;
    }
    return value;
  }

  function merge(base, patch) {
    var out = copy(base);
    if (!patch || typeof patch !== 'object') return out;
    Object.keys(patch).forEach(function (key) {
      if (patch[key] && typeof patch[key] === 'object' && !Array.isArray(patch[key]) &&
          out[key] && typeof out[key] === 'object' && !Array.isArray(out[key])) {
        out[key] = merge(out[key], patch[key]);
      } else if (patch[key] !== undefined) out[key] = copy(patch[key]);
    });
    return out;
  }

  function numberIn(value, fallback, min, max) {
    var n = Number(value);
    if (!Number.isFinite(n)) n = fallback;
    return Math.max(min, Math.min(max, n));
  }

  function validTf(value, fallback) {
    var v = String(value || '').toLowerCase();
    return TF.indexOf(v) >= 0 ? v : fallback;
  }

  function normalize(raw) {
    var c = merge(DEFAULT_CONFIG, raw || {});
    c.version = VERSION;
    c.risk.leverageMode = String(c.risk.leverageMode || 'ADAPTIVE').toUpperCase() === 'FIXED' ? 'FIXED' : 'ADAPTIVE';
    c.risk.leverage = numberIn(c.risk.leverage, 10, 1, 50);
    c.risk.maxLeverage = numberIn(c.risk.maxLeverage, c.risk.leverage, 1, 50);
    c.risk.leverage = Math.min(c.risk.leverage, c.risk.maxLeverage);
    c.risk.riskPerTradePct = numberIn(c.risk.riskPerTradePct, 0.5, 0.1, 3);
    c.risk.paperMarginPct = numberIn(c.risk.paperMarginPct, 1, 0.1, 100);
    c.risk.paperLossRoePct = numberIn(c.risk.paperLossRoePct, 50, 1, 50);
    c.risk.stopMode = ['STRUCTURAL', 'FIXED_PCT', 'ATR'].indexOf(String(c.risk.stopMode).toUpperCase()) >= 0
      ? String(c.risk.stopMode).toUpperCase() : 'STRUCTURAL';
    c.risk.fixedStopPct = numberIn(c.risk.fixedStopPct, 3, 0.25, 15);
    c.risk.atrStopMult = numberIn(c.risk.atrStopMult, 1.5, 0.5, 5);
    c.risk.minStopPct = numberIn(c.risk.minStopPct, 0.75, 0.25, 10);
    c.risk.maxStopPct = numberIn(c.risk.maxStopPct, 3, c.risk.minStopPct, 15);
    c.risk.beTriggerRoePct = numberIn(c.risk.beTriggerRoePct, 8, 0, 500);
    c.risk.partialTakePct = numberIn(c.risk.partialTakePct, 25, 0, 100);
    c.risk.partialTriggerRoePct = numberIn(c.risk.partialTriggerRoePct, 20, 0, 1000);
    c.risk.allowUnlimitedPaperEntries = c.risk.allowUnlimitedPaperEntries === true;
    var daily = Number(c.risk.maxTradesPerDay);
    c.risk.maxTradesPerDay = c.risk.allowUnlimitedPaperEntries ? 0
      : (Number.isInteger(daily) && daily >= 1 && daily <= 100 ? daily : 3);
    var requestedMaxOpen = Number(c.risk.maxOpenPositions);
    c.risk.maxOpenPositions = c.risk.allowUnlimitedPaperEntries ? 0
      : Math.round(numberIn(Number.isFinite(requestedMaxOpen) && requestedMaxOpen > 0 ? requestedMaxOpen : 6, 6, 1, 50));
    var requestedMaxLong = Number(c.risk.maxOpenLong);
    var requestedMaxShort = Number(c.risk.maxOpenShort);
    c.risk.maxOpenLong = c.risk.allowUnlimitedPaperEntries ? 0
      : Math.round(numberIn(Number.isFinite(requestedMaxLong) && requestedMaxLong > 0 ? requestedMaxLong : 4, 4, 1, 50));
    c.risk.maxOpenShort = c.risk.allowUnlimitedPaperEntries ? 0
      : Math.round(numberIn(Number.isFinite(requestedMaxShort) && requestedMaxShort > 0 ? requestedMaxShort : 3, 3, 1, 50));
    c.risk.cooldownMin = c.risk.cooldownMin === 0 || c.risk.cooldownMin === '0' ? 0
      : (Number(c.risk.cooldownMin) > 0 ? numberIn(c.risk.cooldownMin, 45, 0, 1440) : 45);
    c.risk.maxDailyDdPct = numberIn(c.risk.maxDailyDdPct, 1.5, 0.25, 50);

    c.mtf.enabled = c.mtf.enabled !== false;
    c.mtf.travelMode = ['AUTO_TRAVEL', 'CANONICAL_WYCKOFF', 'FAST_HFT_SCALP', 'SWING_MEGA_RUNNER', 'CUSTOM_MATRIX']
      .indexOf(String(c.mtf.travelMode).toUpperCase()) >= 0 ? String(c.mtf.travelMode).toUpperCase() : 'AUTO_TRAVEL';
    c.mtf.useLearnedTimeframe = c.mtf.useLearnedTimeframe !== false;
    c.mtf.macroFilterMode = ['OFF', 'BALANCED', 'STRICT'].indexOf(String(c.mtf.macroFilterMode).toUpperCase()) >= 0
      ? String(c.mtf.macroFilterMode).toUpperCase() : 'BALANCED';
    c.mtf.macroPrimaryTf = validTf(c.mtf.macroPrimaryTf, '4h');
    c.mtf.macroSecondaryTf = validTf(c.mtf.macroSecondaryTf, '1d');
    c.mtf.confirmationTf = validTf(c.mtf.confirmationTf, '1h');
    c.mtf.entryTf = validTf(c.mtf.entryTf, '5m');
    c.mtf.surfPrimaryTf = validTf(c.mtf.surfPrimaryTf, '15m');
    c.mtf.surfSecondaryTf = validTf(c.mtf.surfSecondaryTf, '1h');
    c.mtf.exitTf = validTf(c.mtf.exitTf, '5m');

    c.strategy.sideMode = ['BOTH', 'LONG_ONLY', 'SHORT_ONLY'].indexOf(String(c.strategy.sideMode).toUpperCase()) >= 0
      ? String(c.strategy.sideMode).toUpperCase() : 'BOTH';
    c.strategy.minPhase = ['ANY', 'F2', 'F3', 'F4'].indexOf(String(c.strategy.minPhase).toUpperCase()) >= 0
      ? String(c.strategy.minPhase).toUpperCase() : 'F3';
    c.strategy.maxDistEma29Pct = numberIn(c.strategy.maxDistEma29Pct, 3.5, 1, 14);
    c.strategy.minScoreLong = numberIn(c.strategy.minScoreLong, 70, 0, 100);
    c.strategy.minScoreShort = numberIn(c.strategy.minScoreShort, 74, 0, 100);
    c.strategy.minOiTrend = numberIn(c.strategy.minOiTrend, 2, 0, 20);
    c.strategy.minTakerRatio = numberIn(c.strategy.minTakerRatio, 1.15, 0.5, 5);
    c.strategy.minBacktestTrades = Math.round(numberIn(c.strategy.minBacktestTrades, 20, 1, 500));
    c.strategy.mlMinProb = numberIn(c.strategy.mlMinProb, 46, 0, 100);
    c.strategy.requireOosPositive = c.strategy.requireOosPositive !== false;
    c.strategy.requireLtbBreak = c.strategy.requireLtbBreak === true;
    c.strategy.requireMedian20 = c.strategy.requireMedian20 === true;
    c.worker.engineCandlesLimit = Math.round(numberIn(c.worker.engineCandlesLimit, 360, 120, 500));
    c.worker.engineMaxCandidates = Math.round(numberIn(c.worker.engineMaxCandidates, 14, 8, 20));
    c.worker.enableReversals = c.worker.enableReversals !== false;
    c.worker.useLiquidityFilter = c.worker.useLiquidityFilter !== false;
    c.worker.minCorridorRR = numberIn(c.worker.minCorridorRR, 1.25, 0.5, 10);
    c.worker.beAtrMult = numberIn(c.worker.beAtrMult, 0.95, 0.5, 2);
    c.worker.maxHoldHours = numberIn(c.worker.maxHoldHours, 72, 24, 168);
    c.worker.beReentryCooldownMin = numberIn(c.worker.beReentryCooldownMin, 5, 3, 240);
    c.worker.riskBudgetRoePct = numberIn(c.worker.riskBudgetRoePct, 11, 6.5, 16);
    c.worker.capitalUsd = numberIn(c.worker.capitalUsd, 1000, 10, 10000000);
    c.worker.enableMl = c.worker.enableMl !== false;
    c.worker.onlyBinanceAlpha = c.worker.onlyBinanceAlpha === true;
    c.worker.autoTightenVacuum = c.worker.autoTightenVacuum !== false;
    return c;
  }

  // Paper operational contract, separate from generic Backtest/Chart modes.
  function normalizePaperRisk(raw) {
    var c = normalize(raw);
    c.risk.stopMode = 'STRUCTURAL';
    c.risk.maxStopPct = numberIn(c.risk.maxStopPct, 3.5, 1, 3.5);
    c.risk.minStopPct = Math.min(c.risk.minStopPct, c.risk.maxStopPct);
    c.risk.maxLeverage = Math.floor(numberIn(c.risk.maxLeverage, 10, 1, 25));
    c.risk.leverage = Math.min(c.risk.leverage, c.risk.maxLeverage);
    return c;
  }

  function fromLegacy(raw) {
    var source = raw || {};
    var nested = source.engineControl || source;
    var patch = copy(nested);
    patch.risk = merge(patch.risk || {}, {
      leverageMode: source.adaptiveLeverageEnabled === false ? 'FIXED' : (source.adaptiveLeverageEnabled === true ? 'ADAPTIVE' : undefined),
      leverage: source.leverage,
      maxLeverage: source.leverage,
      riskPerTradePct: source.riskPerTradePct,
      paperMarginPct: source.paperMarginPct,
      paperLossRoePct: source.paperLossRoePct,
      stopMode: source.stopMode,
      fixedStopPct: source.stopFixedPct,
      atrStopMult: source.stopAtrMult,
      minStopPct: source.minStopPct,
      maxStopPct: source.maxStopPct,
      beTriggerRoePct: source.beTriggerRoePct,
      partialTakePct: source.partialTakePct,
      partialTriggerRoePct: source.partialTriggerRoePct,
      maxTradesPerDay: source.maxTradesPerDay ?? source.maxTradesShift,
      maxOpenPositions: source.maxOpenPositions,
      maxOpenLong: source.maxOpenLong,
      maxOpenShort: source.maxOpenShort,
      allowUnlimitedPaperEntries: source.allowUnlimitedPaperEntries,
      cooldownMin: source.cooldownMin,
      maxDailyDdPct: source.maxDailyDdPct
    });
    patch.mtf = merge(patch.mtf || {}, {
      enabled: source.mtfEnabled,
      travelMode: source.travelMode,
      entryTf: source.engineTf,
      macroPrimaryTf: source.macroPrimaryTf,
      macroSecondaryTf: source.macroSecondaryTf,
      confirmationTf: source.confirmationTf,
      surfPrimaryTf: source.surfPrimaryTf,
      surfSecondaryTf: source.surfSecondaryTf,
      exitTf: source.exitTf
    });
    patch.strategy = merge(patch.strategy || {}, {
      sideMode: source.sideMode,
      minPhase: source.minPhase,
      maxDistEma29Pct: source.maxDistEma29Pct,
      minScoreLong: source.minScoreLong,
      minScoreShort: source.minScoreShort,
      minOiTrend: source.minOiTrend,
      minTakerRatio: source.minTakerRatio,
      minBacktestTrades: source.minBacktestTrades,
      mlMinProb: source.mlMinProb,
      requireOosPositive: source.requireOosPositive,
      requireLtbBreak: source.requireLtbBreak,
      requireMedian20: source.requireMedian20
    });
    patch.worker = merge(patch.worker || {}, {
      engineCandlesLimit: source.engineCandlesLimit,
      engineMaxCandidates: source.engineMaxCandidates,
      enableReversals: source.enableReversals,
      useLiquidityFilter: source.useLiquidityFilter,
      minCorridorRR: source.minCorridorRR,
      beAtrMult: source.beAtrMult,
      maxHoldHours: source.maxHoldHours,
      beReentryCooldownMin: source.beReentryCooldownMin,
      riskBudgetRoePct: source.riskBudgetRoePct,
      capitalUsd: source.capitalUsd,
      enableMl: source.mlEnabled,
      onlyBinanceAlpha: source.onlyBinanceAlpha,
      autoTightenVacuum: source.autoTightenVacuum
    });
    return normalize(patch);
  }

  function createDecisionEvent(raw) {
    var source = raw && typeof raw === 'object' ? copy(raw) : {};
    var ts = Number(source.ts || source.timestamp || Date.now());
    if (!Number.isFinite(ts) || ts <= 0) ts = Date.now();
    var side = String(source.side || 'LONG').toUpperCase();
    var verdict = String(source.verdict || 'SKIPPED').toUpperCase();
    var stage = String(source.stage || 'EXECUTION').toUpperCase();
    var reason = [source.reason, source.vetoReason, source.message, source.reasonCode, source.code]
      .find(function (s) { return typeof s === 'string' && s.trim() && !/^motivo[ _]n[aã]o[ _]informado$/i.test(s.trim()); });
    return Object.assign({}, source, {
      schema: 'encryptos.decision-event.v1',
      ts: Math.floor(ts),
      iso: String(source.iso || new Date(ts).toISOString()),
      signalId: String(source.signalId || source.id || '').trim() || null,
      cycle: source.cycle !== null && source.cycle !== undefined && source.cycle !== '' && Number.isFinite(Number(source.cycle))
        ? Number(source.cycle)
        : (source.signalCycle !== null && source.signalCycle !== undefined && source.signalCycle !== '' && Number.isFinite(Number(source.signalCycle))
          ? Number(source.signalCycle) : null),
      symbol: String(source.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null,
      side: side === 'SHORT' || side === 'SELL' ? 'SHORT' : 'LONG',
      tf: String(source.tf || '—'),
      strategyKey: String(source.strategyKey || 'UNKNOWN'),
      sourcePipeline: String(source.sourcePipeline || 'UNKNOWN'),
      stage: stage,
      verdict: verdict,
      reasonCode: String(source.reasonCode || source.code || (reason && /^[a-z0-9_]+$/i.test(reason) ? reason : stage + '_' + verdict + (reason ? '' : '_MISSING_DETAIL'))),
      reason: reason || ('Evento ' + verdict + ' em ' + stage + ' sem detalhe do produtor. Consulte o sinal e o ciclo.')
    });
  }

  function toLegacy(raw) {
    var c = normalize(raw);
    return {
      engineControl: c,
      leverage: c.risk.maxLeverage,
      adaptiveLeverageEnabled: c.risk.leverageMode === 'ADAPTIVE',
      riskPerTradePct: c.risk.riskPerTradePct,
      paperMarginPct: c.risk.paperMarginPct,
      paperLossRoePct: c.risk.paperLossRoePct,
      stopMode: c.risk.stopMode,
      stopFixedPct: c.risk.fixedStopPct,
      stopAtrMult: c.risk.atrStopMult,
      minStopPct: c.risk.minStopPct,
      maxStopPct: c.risk.maxStopPct,
      beTriggerRoePct: c.risk.beTriggerRoePct,
      partialTakePct: c.risk.partialTakePct,
      partialTriggerRoePct: c.risk.partialTriggerRoePct,
      maxTradesPerDay: c.risk.maxTradesPerDay,
      maxTradesShift: c.risk.maxTradesPerDay,
      maxOpenPositions: c.risk.maxOpenPositions,
      maxOpenLong: c.risk.maxOpenLong,
      maxOpenShort: c.risk.maxOpenShort,
      allowUnlimitedPaperEntries: c.risk.allowUnlimitedPaperEntries,
      cooldownMin: c.risk.cooldownMin,
      maxDailyDdPct: c.risk.maxDailyDdPct,
      mtfEnabled: c.mtf.enabled,
      travelMode: c.mtf.travelMode,
      engineTf: c.mtf.entryTf,
      macroPrimaryTf: c.mtf.macroPrimaryTf,
      macroSecondaryTf: c.mtf.macroSecondaryTf,
      confirmationTf: c.mtf.confirmationTf,
      surfPrimaryTf: c.mtf.surfPrimaryTf,
      surfSecondaryTf: c.mtf.surfSecondaryTf,
      exitTf: c.mtf.exitTf,
      sideMode: c.strategy.sideMode,
      minPhase: c.strategy.minPhase,
      maxDistEma29Pct: c.strategy.maxDistEma29Pct,
      minScoreLong: c.strategy.minScoreLong,
      minScoreShort: c.strategy.minScoreShort,
      minOiTrend: c.strategy.minOiTrend,
      minTakerRatio: c.strategy.minTakerRatio,
      minBacktestTrades: c.strategy.minBacktestTrades,
      mlMinProb: c.strategy.mlMinProb,
      requireOosPositive: c.strategy.requireOosPositive,
      requireLtbBreak: c.strategy.requireLtbBreak,
      requireMedian20: c.strategy.requireMedian20,
      engineCandlesLimit: c.worker.engineCandlesLimit,
      engineMaxCandidates: c.worker.engineMaxCandidates,
      enableReversals: c.worker.enableReversals,
      useLiquidityFilter: c.worker.useLiquidityFilter,
      minCorridorRR: c.worker.minCorridorRR,
      beAtrMult: c.worker.beAtrMult,
      maxHoldHours: c.worker.maxHoldHours,
      beReentryCooldownMin: c.worker.beReentryCooldownMin,
      riskBudgetRoePct: c.worker.riskBudgetRoePct,
      capitalUsd: c.worker.capitalUsd,
      mlEnabled: c.worker.enableMl,
      onlyBinanceAlpha: c.worker.onlyBinanceAlpha,
      autoTightenVacuum: c.worker.autoTightenVacuum
    };
  }

  function resolveTimeframes(baseTf, learnedTf, rawConfig) {
    var c = normalize(rawConfig || getConfig());
    var m = c.mtf;
    var base = validTf(baseTf, m.entryTf);
    var useLearned = m.useLearnedTimeframe && learnedTf && TF.indexOf(String(learnedTf).toLowerCase()) >= 0;
    var entry = useLearned ? String(learnedTf).toLowerCase() : m.entryTf;
    var layers;
    if (m.travelMode === 'CUSTOM_MATRIX') {
      layers = {
        macroPrimaryTf: m.macroPrimaryTf, macroSecondaryTf: m.macroSecondaryTf,
        confirmationTf: m.confirmationTf, entryTf: entry,
        surfPrimaryTf: m.surfPrimaryTf, surfSecondaryTf: m.surfSecondaryTf, exitTf: m.exitTf
      };
    } else if (m.travelMode === 'FAST_HFT_SCALP') {
      layers = { macroPrimaryTf: '1h', macroSecondaryTf: '4h', confirmationTf: '15m', entryTf: useLearned ? entry : '1m', surfPrimaryTf: '5m', surfSecondaryTf: '15m', exitTf: '1m' };
    } else if (m.travelMode === 'SWING_MEGA_RUNNER') {
      layers = { macroPrimaryTf: '1d', macroSecondaryTf: '4h', confirmationTf: '1h', entryTf: useLearned ? entry : '15m', surfPrimaryTf: '1h', surfSecondaryTf: '4h', exitTf: '15m' };
    } else if (m.travelMode === 'CANONICAL_WYCKOFF') {
      layers = {
        macroPrimaryTf: '4h',
        macroSecondaryTf: '1d',
        confirmationTf: '1h',
        entryTf: useLearned ? entry : '5m',
        surfPrimaryTf: '15m',
        surfSecondaryTf: '1h',
        exitTf: '5m'
      };
    } else {
      var entryFallback = m.entryTf || base;
      layers = {
        macroPrimaryTf: m.macroPrimaryTf || '4h',
        macroSecondaryTf: m.macroSecondaryTf || '1d',
        confirmationTf: m.confirmationTf || '1h',
        entryTf: useLearned ? entry : entryFallback,
        surfPrimaryTf: m.surfPrimaryTf || '15m',
        surfSecondaryTf: m.surfSecondaryTf || '1h',
        exitTf: m.exitTf || '5m'
      };
    }
    layers.baseTf = base;
    layers.learnedTimeframeUsed = Boolean(useLearned);
    layers.mode = m.travelMode;
    return layers;
  }

  // Paper E1/E2/E3 execute on Desk's 5m/15m. A profile trained on another
  // timeframe is visible as context, not an entry override or score bonus.
  function resolvePaperEntryTimeframes(baseTf, learnedTf, rawConfig, opts) {
    var c=normalize(rawConfig || getConfig());
    var layers=resolveTimeframes(baseTf,null,c);
    // An explicit Paper clock wins over the preset's default entry clock.
    var explicit=String(baseTf||c.mtf.entryTf).toLowerCase();
    var requested=['5m','15m'].includes(explicit) || opts?.mtfEnabled===false ? explicit : layers.entryTf;
    var profileTf=validTf(learnedTf,null);
    var fastExplicit=c.mtf.travelMode==='FAST_HFT_SCALP'&&requested==='1m'&&
      String(baseTf||c.mtf.entryTf).toLowerCase()==='1m';
    var entryTf=(requested==='5m'||requested==='15m'||fastExplicit)?requested:
      (String(c.mtf.entryTf).toLowerCase()==='15m'?'15m':'5m');
    return Object.assign({},layers,{
      entryTf:entryTf,
      requestedEntryTf:requested,
      entryTfClamped:requested!==entryTf,
      learnedTimeframeUsed:false,
      profileTimeframe:profileTf,
      profileCompatible: Boolean(c.mtf.useLearnedTimeframe&&profileTf&&profileTf===entryTf)
    });
  }

  function readLocal() {
    try {
      if (typeof localStorage === 'undefined') return null;
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function writeLocal(value) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch (_) {}
  }

  function readOperationalLocal() {
    try {
      if (typeof localStorage === 'undefined') return null;
      var raw = localStorage.getItem(OPERATIONAL_STORAGE_KEY);
      var value = raw ? JSON.parse(raw) : null;
      return value && typeof value.enabled === 'boolean' ? copy(value) : null;
    } catch (_) { return null; }
  }

  function resolveOperationalState(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var source = raw.operational && typeof raw.operational === 'object' ? raw.operational : raw;
    var enabled = null;
    if (typeof source.paused === 'boolean') enabled = !source.paused;
    else if (typeof source.enabled === 'boolean') enabled = source.enabled;
    else if (typeof source.botActive === 'boolean') enabled = source.botActive;
    if (enabled === null) return null;
    return {
      enabled: enabled,
      paused: !enabled,
      updatedAt: Number(source.updatedAt || raw.updatedAt || Date.now()),
      source: 'firebase'
    };
  }

  // A saved switch is only an intent. The worker echoes the consumed revision each cycle.
  function paperStatus(config, radar, now = Date.now()) {
    const desired = resolveOperationalState(config);
    const actual = radar?.activeConfig;
    const age = now - Number(radar?.ts);
    const result = { label: 'Sem confirmação', confirmed: false, active: false, paused: null };
    if (!radar?.ts) return { ...result, label: 'Sem sinal do worker' };
    if (!(age >= 0 && age <= 120000)) return { ...result, label: 'Worker desatualizado' };
    if (radar.version === '5.1.0' && !radar.paperLedger?.summary) {
      return { ...result, label: 'Worker 5.1.0 · versão anterior' };
    }
    if (!desired) return { ...result, label: 'Configuração indisponível' };
    if (!actual?.unifiedPaper || actual.operationalStateKnown !== true) return result;
    if (actual.paused !== desired.paused) return { ...result, label: 'Comando ainda não aplicado' };
    if (String(actual.configRevision || '') !== String(config.configRevision || '')) {
      return { ...result, label: 'Revisão pendente' };
    }
    const ready = radar.paperLedger?.ready === true && radar.paperLedger?.migrationsReady === true;
    return { confirmed: true, paused: desired.paused, active: !desired.paused && ready,
      label: desired.paused ? 'Pausado' : !radar.paperLedger?.ready ? 'Ledger indisponível' :
        !ready ? 'Migração pendente' : 'Ativo' };
  }

  function coverageReason(reason) {
    const text = String(reason || '');
    const known = {
      ja_em_gestao_paper: 'Já em gestão Paper; sem nova entrada',
      preco_indisponivel: 'Preço indisponível',
      nao_e_binance_alpha: 'Fora do filtro Binance Alpha',
      sem_candles_suficientes: 'Velas insuficientes',
      radar_so_observacao: 'Sem indicação da Cloud ou do Super Painel neste ciclo',
      E1_sem_causa_solida_com_exaustao: 'E1: exaustão sem base de acumulação reconhecida',
      fora_top35_ou_753_trades_min: 'Não cumpriu Top 35 eAssets ou 753 negócios por minuto',
      nenhuma_origem_enfileirou: 'Nenhuma origem incluiu a moeda neste ciclo',
      sem_parecer_no_ciclo: 'Sem parecer publicado neste ciclo'
    };
    if (Object.prototype.hasOwnProperty.call(known, text)) return known[text];
    const cap = /^fora_da_fila_de_processamento_(\d+)\(/.exec(text);
    if (cap) return 'Fora das ' + cap[1] + ' vagas da fila';
    const universe = /^fora_Paper_Top35_ou_753_trades_min\(rank_(\d+),(\d+)\/m\)$/.exec(text);
    if (universe) return 'Filtro Top 35 / 753 negócios por minuto (rank ' + universe[1] + ', ' + universe[2] + '/min)';
    if (text.startsWith('sem_gaveta_E1_E2_E3')) return 'Sem setup E1/E2/E3 na triagem';
    if (text.startsWith('RADAR_QUARANTINE:')) return text.replace('RADAR_QUARANTINE:', 'Quarentena:');
    return text || 'Motivo não publicado';
  }

  // These are display labels only; neither the trace nor the decision is changed.
  function notQueuedLabel(reason) {
    const code = String(reason || '');
    if (code === 'radar_so_observacao') return 'Só observação';
    if (code === 'nenhuma_origem_enfileirou') return 'Sem indicação';
    if (code === 'ja_em_gestao_paper') return 'Já em gestão';
    if (/^fora_da_fila_de_processamento_\d+\(/.test(code)) return 'Limite da fila';
    return code ? 'Bloqueado na triagem' : 'Fora da fila';
  }

  function isWorkerScanFresh(radar, now) {
    const ts = Number(radar?.ts);
    const age = now - ts;
    return ts > 0 && age >= 0 && age <= 120000 &&
      (Array.isArray(radar?.scannedQueue) || radar?.scanCoverage?.schemaVersion === 1);
  }

  function currentWorkerRows(radar, now = Date.now()) {
    return isWorkerScanFresh(radar, now) && Array.isArray(radar.scannedQueue) ? radar.scannedQueue : [];
  }

  function executionGateForWorkerRow(radar, row) {
    const comparisons = radar?.paperShadow?.rows;
    const match = row?.signalId && Array.isArray(comparisons) &&
      comparisons.find(item => item?.comparisonId === row.signalId && item.symbol === row.symbol &&
        (!item.side || item.side === row.side));
    return Array.isArray(match?.decisions)
      ? match.decisions.find(d => d?.engine === 'CANONICAL_EXECUTION_GATE') : null;
  }

  function usdMRefusalLabel(radar, now) {
    const ws = radar?.paperUsdmStream;
    const age = now - ws?.lastEventAt;
    if (ws?.state === 'RECEIVING' && ws.observedWindows > 0 &&
        Number.isFinite(age) && age >= 0 && age <= 45000) {
      return 'Aguardando velas contínuas · WebSocket recebendo; REST HTTP 451; setup não avaliado';
    }
    return 'Dados indisponíveis · Binance USD-M recusou acesso (HTTP 451); setup não avaliado';
  }

  // Only show the worker's current scan. A qualified signal is not a filled position.
  function workerVerdict(radar, symbol, now = Date.now()) {
    const hasCoverage = radar?.scanCoverage?.schemaVersion === 1;
    if (!isWorkerScanFresh(radar, now)) return 'Cloud · sem análise recente';
    const row = currentWorkerRows(radar, now).find(item => item?.symbol === symbol);
    if (!row) {
      if (!hasCoverage) return 'Cloud · fora do último lote analisado';
      const trace = radar.scanCoverage.bySymbol?.[symbol];
      if (!trace) return 'Cloud · fora do snapshot deste ciclo';
      const prefix = ['Cloud', trace.tf, trace.side].filter(Boolean).join(' · ');
      const detail = coverageReason(trace.reason);
      if (trace.status === 'NOT_QUEUED') return prefix + ' · ' + notQueuedLabel(trace.reason) + ' · ' + detail;
      if (trace.status === 'DATA_UNAVAILABLE') {
        const tape=trace.paperKlines;
        if(tape?.mode==='WEBSOCKET_ONLY') {
          const n=Number(tape.closedCandles)||0, need=Number(tape.requiredClosedCandles)||44;
          return prefix + ' · ' + (trace.reason==='USD_M_MARK_NOT_CURRENT'
            ? 'Aguardando preço atual no WebSocket; setup não avaliado'
            : 'Aguardando velas contínuas no WebSocket ('+n+'/'+need+'); setup não avaliado');
        }
        return prefix + ' · ' +
          (trace.reason === 'USD_M_HTTP_451' ? usdMRefusalLabel(radar,now) : 'Dados indisponíveis · ' + detail);
      }
      if (trace.status === 'SKIPPED') return prefix + ' · Análise não concluída · ' + detail;
      if (trace.status === 'QUEUED_NO_REPORT') return prefix + ' · Na fila · ' + detail;
      return prefix + ' · Sem estado confirmado · ' + detail;
    }
    const prefix = ['Cloud', row.tf, row.side].filter(Boolean).join(' · ');
    const reason = String(row.vetoReason || '').trim();
    // Compatibility with old workers: contextual phase/volume is not a
    // trading verdict when the required market explicitly refused access.
    if (row.verdict === 'VETOED' && [row.structureAudit?.paperKlines?.failure,
      row.structureAudit?.paperKlines?.repair].includes('USD_M_HTTP_451')) {
      return prefix + ' · ' + usdMRefusalLabel(radar,now);
    }
    if (row.verdict==='DATA_UNAVAILABLE') return prefix+' · Dados indisponíveis · '+reason;
    const median = /^trades_abaixo_mediana20\(([0-9.]+)x\)/.exec(reason);
    if (row.verdict === 'VETOED') {
      const arming = {
        gaveta_E1_WAVE_START_ARMING: 'E1 em preparação: aguardar fechamento fora da caixa inicial',
        gaveta_E2_PULLBACK_ARMING: 'E2 em preparação: aguardar reteste defendido',
        gaveta_E3_NEW_OPPORTUNITY_ARMING: 'E3 em preparação: aguardar confirmação e rompimento da nova caixa'
      };
      if (Object.prototype.hasOwnProperty.call(arming, reason)) {
        return prefix + ' · Aguardando gatilho · ' + arming[reason];
      }
      const phase = /^fase_(F[0-6])_abaixo_minimo_(F[0-6])$/.exec(reason);
      const detail = median ? 'Negócios em ' + median[1] + '× a mediana de 20 períodos' :
        phase ? 'Fase ' + phase[1] + ' abaixo do mínimo ' + phase[2] : reason || 'Detalhe ausente no ciclo ' + radar.cycle;
      return prefix + ' · Vetada na Cloud · ' + detail;
    }
    if (row.verdict === 'APPROVED') {
      const gate = executionGateForWorkerRow(radar, row);
      if (gate?.verdict === 'SKIPPED') {
        return prefix + ' · Execução recusada · ' + (gate.reason || 'Sem detalhe para ' + row.signalId);
      }
      if (gate?.verdict === 'APPROVED' && gate.reason === 'reserva_atomica_confirmada') {
        return prefix + ' · Abertura confirmada neste ciclo';
      }
      return prefix + ' · Sinal aprovado · confira a execução no Ledger';
    }
    return prefix + ' · ' + (reason || 'Sem decisão');
  }

  // Chart audit must not attribute a different side, timeframe or prior signal
  // to the selected candle. The feed describes a cycle, not a candle ID.
  function workerChartAudit(radar, { symbol, tf, side } = {}, now = Date.now()) {
    const noExecution = { execution: null };
    if (!isWorkerScanFresh(radar, now)) return { analysis: 'Cloud · sem parecer recente', ...noExecution };
    const wantedTf = String(tf || '').toLowerCase();
    const wantedSide = String(side || '').toUpperCase();
    const symbolRows = currentWorkerRows(radar, now).filter(item => item?.symbol === symbol);
    const matchesContext = item => String(item?.tf || '').toLowerCase() === wantedTf &&
      String(item?.side || '').toUpperCase() === wantedSide;
    const row = wantedTf && wantedSide ? symbolRows.find(matchesContext) : null;
    if (!row) {
      const trace = radar.scanCoverage?.schemaVersion === 1 ? radar.scanCoverage.bySymbol?.[symbol] : null;
      const traceMatches = trace && (!trace.tf || String(trace.tf).toLowerCase() === wantedTf) &&
        (!trace.side || String(trace.side).toUpperCase() === wantedSide);
      const label = [wantedTf, wantedSide].filter(Boolean).join(' · ');
      if (traceMatches) {
        return { analysis: workerVerdict({ ...radar, scannedQueue: [] }, symbol, now), ...noExecution };
      }
      if (symbolRows.length || trace) {
        return { analysis: 'Cloud · sem parecer para ' + label + ' neste ciclo', ...noExecution };
      }
      return { analysis: radar.scanCoverage?.schemaVersion === 1
        ? workerVerdict(radar, symbol, now)
        : 'Cloud · sem parecer para ' + label + ' no último ciclo; motivo não publicado', ...noExecution };
    }

    if (row.verdict !== 'APPROVED') {
      return { analysis: workerVerdict({ ...radar, scannedQueue: [row] }, symbol, now), ...noExecution };
    }
    const gate = executionGateForWorkerRow(radar, row);
    const analysis = ['Cloud', row.tf, row.side, 'Análise aprovada no ciclo'].join(' · ');
    if (gate?.verdict === 'SKIPPED' || gate?.verdict === 'VETOED') {
      const reason = String(gate.reason || 'Motivo não publicado');
      const preflight = {
        bot_pausado_na_desk: 'Bot pausado no Desk',
        ativo_ja_em_monitoramento: 'Já em acompanhamento',
        ledger_paper_indisponivel: 'Ledger indisponível',
        'migração_inicial_dos_livros_paper_pendente': 'Migração inicial do Ledger pendente'
      };
      if (Object.prototype.hasOwnProperty.call(preflight, reason)) {
        return { analysis, execution: 'Execução Paper · Não iniciada · ' + preflight[reason] };
      }
      const ledgerLimit = /^(Limite (diário global|global de perdas)|Disjuntor diário global|Pausa disciplinar global)/i.test(reason);
      return { analysis, execution: (ledgerLimit ? 'Ledger' : 'Execução Paper') + ' · Execução recusada · ' + reason };
    }
    if (gate?.verdict === 'APPROVED' && gate.reason === 'reserva_atomica_confirmada') {
      return { analysis, execution: 'Ledger · Abertura confirmada neste ciclo' };
    }
    if (gate?.verdict === 'OPENED' && gate.reason === 'posição_canonica_existente') {
      return { analysis, execution: 'Ledger · Posição existente recuperada; não foi nova abertura' };
    }
    return { analysis, execution: 'Ledger · Sem confirmação de abertura para este sinal' };
  }

  function writeOperationalLocal(value) {
    try {
      if (typeof localStorage !== 'undefined' && value) {
        localStorage.setItem(OPERATIONAL_STORAGE_KEY, JSON.stringify(value));
      }
    } catch (_) {}
  }

  var operationalState = readOperationalLocal();
  var current = normalize(readLocal());
  function dispatchChanged(source) {
    try {
      if (typeof root !== 'undefined' && root && typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:engine-control-changed', {
          detail: { config: copy(current), operational: copy(operationalState), source: source || 'local' }
        }));
      }
      try {
        var fractal = root && root.EncryptosFractalEngine;
        if (fractal && typeof fractal.saveConfig === 'function') {
          fractal.saveConfig({
            enabled: current.mtf.enabled,
            travelMode: current.mtf.travelMode,
            customLayers: {
              causeTfPrimary: current.mtf.macroPrimaryTf,
              causeTfSecondary: current.mtf.macroSecondaryTf,
              entryTf: current.mtf.entryTf,
              surfTfPrimary: current.mtf.surfPrimaryTf,
              surfTfSecondary: current.mtf.surfSecondaryTf,
              exitTf: current.mtf.exitTf
            }
          });
        }
      } catch (_) {}
    } catch (_) {}
  }

  function getConfig() { return copy(current); }
  function setConfig(patch) {
    current = normalize(merge(current, patch || {}));
    current.updatedAt = Date.now();
    writeLocal(current);
    dispatchChanged('local');
    return getConfig();
  }
  function applyRemote(remote) {
    if (!remote || typeof remote !== 'object') return getConfig();
    current = fromLegacy(remote);
    current.updatedAt = Number(remote.updatedAt || remote.engineControl?.updatedAt || Date.now());
    var nextOperational = resolveOperationalState(remote);
    if (nextOperational) {
      operationalState = nextOperational;
      writeOperationalLocal(operationalState);
    }
    writeLocal(current);
    dispatchChanged('firebase');
    return getConfig();
  }
  if (root && typeof root.addEventListener === 'function') {
    root.addEventListener('storage', function (ev) {
      if (!ev || !ev.key) return;
      if (ev.key === STORAGE_KEY && ev.newValue) {
        try {
          current = normalize(JSON.parse(ev.newValue));
          dispatchChanged('storage');
        } catch (_) {}
      } else if (ev.key === OPERATIONAL_STORAGE_KEY && ev.newValue) {
        try {
          var next = JSON.parse(ev.newValue);
          if (next && typeof next.enabled === 'boolean') {
            operationalState = copy(next);
            dispatchChanged('storage');
          }
        } catch (_) {}
      }
    });
  }

  async function refreshRemote() {
    try {
      if (typeof root === 'undefined' || typeof root.fetch !== 'function') return { ok: false, reason: 'fetch_indisponivel' };
      var cloud = root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getConfig === 'function'
        ? root.EncryptosCloudSync.getConfig() : {};
      var url = String(cloud.dbUrl || cloud.url || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim().replace(/\/+$/, '');
      var secret = String(cloud.authSecret || cloud.secret || cloud.auth || '').trim();
      if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)$/i.test(url)) return { ok: false, reason: 'firebase_url_invalida' };
      var auth = secret ? '?auth=' + encodeURIComponent(secret) : '';
      var response = await root.fetch(url + '/encryptos_v5/telegram_cloud_config.json' + auth, { cache: 'no-store' });
      if (!response.ok) return { ok: false, reason: 'http_' + response.status };
      var data = await response.json();
      if (!data || typeof data !== 'object') return { ok: false, reason: 'config_ausente' };
      applyRemote(data);
      return { ok: true, config: getConfig(), remote: data };
    } catch (error) { return { ok: false, reason: String(error && error.message || error) }; }
  }

  async function publishSyncAck(engine, sourceConfig, details) {
    var name = String(engine || '').trim();
    if (name !== 'paperBot') return { ok: false, reason: 'engine_not_supported' };
    if (typeof root === 'undefined' || typeof root.fetch !== 'function') return { ok: false, reason: 'fetch_indisponivel' };

    var cloud = root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getConfig === 'function'
      ? root.EncryptosCloudSync.getConfig() : {};
    var url = String(cloud.dbUrl || cloud.url || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim().replace(/\/+$/, '');
    var secret = String(cloud.authSecret || cloud.secret || cloud.auth || '').trim();
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)$/i.test(url)) {
      return { ok: false, reason: 'firebase_url_invalida' };
    }

    var source = sourceConfig && typeof sourceConfig === 'object' ? sourceConfig : {};
    var info = details && typeof details === 'object' ? details : {};
    var risk = current.risk || {};
    var strategy = current.strategy || {};
    var mtf = current.mtf || {};
    var configSnapshot = {
      maxTradesPerDay: risk.maxTradesPerDay,
      maxOpenPositions: risk.maxOpenPositions,
      maxOpenLong: risk.maxOpenLong,
      maxOpenShort: risk.maxOpenShort,
      cooldownMin: risk.cooldownMin,
      leverageMode: String(risk.leverageMode || 'ADAPTIVE'),
      maxLeverage: Number(risk.maxLeverage || risk.leverage || 0),
      riskPerTradePct: Number(risk.riskPerTradePct || 0),
      stopMode: String(risk.stopMode || 'STRUCTURAL'),
      fixedStopPct: Number(risk.fixedStopPct || 0),
      atrStopMult: Number(risk.atrStopMult || 0),
      entryTf: String(mtf.entryTf || '5m'),
      sideMode: String(strategy.sideMode || 'BOTH'),
      minScoreLong: Number(strategy.minScoreLong || 0),
      minScoreShort: Number(strategy.minScoreShort || 0)
    };
    var now = Date.now();
    var ack = {
      engine: name,
      consumer: String(info.consumer || 'js/core/paperbot-telegram-live.js'),
      sourceNode: 'telegram_cloud_config',
      sourceRevision: String(source.configRevision || ''),
      sourceRevisionAt: Number(source.configRevisionAt || source.updatedFromDeskAt || source.updatedAt || 0),
      sourceUpdatedAt: Number(source.updatedAt || source.updatedFromDeskAt || 0),
      engineControlUpdatedAt: Number(source.engineControl && source.engineControl.updatedAt || current.updatedAt || 0),
      status: String(info.status || (source.configRevision ? 'APPLIED' : 'APPLIED_LEGACY')),
      configSnapshot: configSnapshot,
      operationalConfirmed: info.operationalConfirmed === true,
      operationalEnabled: typeof info.operationalEnabled === 'boolean' ? info.operationalEnabled : null,
      receivedAt: Number(info.receivedAt || now),
      appliedAt: now,
      updatedAt: now
    };

    var auth = secret ? '?auth=' + encodeURIComponent(secret) : '';
    try {
      var response = await root.fetch(url + '/encryptos_v5/engine_config_sync_status/' + name + '.json' + auth, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(ack)
      });
      if (!response.ok) return { ok: false, reason: 'http_' + response.status, status: response.status };
      return { ok: true, ack: ack };
    } catch (error) {
      return { ok: false, reason: String(error && error.message || error) };
    }
  }

  return {
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    OPERATIONAL_STORAGE_KEY: OPERATIONAL_STORAGE_KEY,
    DEFAULT_CONFIG: copy(DEFAULT_CONFIG),
    normalize: normalize,
    normalizePaperRisk: normalizePaperRisk,
    fromLegacy: fromLegacy,
    toLegacy: toLegacy,
    resolveTimeframes: resolveTimeframes,
    resolvePaperEntryTimeframes: resolvePaperEntryTimeframes,
    createDecisionEvent: createDecisionEvent,
    paperStatus, workerVerdict, workerChartAudit, currentWorkerRows, resolveOperationalState,
    getConfig: getConfig,
    getOperationalState: function () { return operationalState ? copy(operationalState) : null; },
    setConfig: setConfig,
    applyRemote: applyRemote,
    refreshRemote: refreshRemote,
    publishSyncAck: publishSyncAck
  };
});

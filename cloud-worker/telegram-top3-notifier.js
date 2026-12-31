/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — DECISÃO E1/E2/E3 COMPARTILHADA COM PAPER/SUPER PAINEL v4.9.0
 * Arquivo Oficial: cloud-worker/telegram-top3-notifier.js (v4.9.0)
 * Node.js 22 Puro (Zero Deps Externas) • Sidecar 24/7 • ML especialista por estratégia
 *
 * Mudanças v4.9.0:
 *  1. Cloud e Super Painel usam o mesmo módulo puro js/strategy/shared-e123-decision.js para classificar
 *     as gavetas E1/E2/E3 e pontuar/disparar seus gatilhos.
 *  2. A pré-triagem do Cloud reproduz o funil do Paper/Super Painel, incluindo Top 35 + 753 trades/min,
 *     condições de fluxo, OI, EXP/BTC, MTF, HFT e estados TRIGGERED/ARMING.
 *  3. Mantidos Cloud 24/7, coleta multi-fonte, Telegram, 12 agentes, ML especialista, gestão de posição
 *     e proteções de risco/execução.
 */
'use strict';

const fs = require('fs');
const {ACK_ONLY,firebaseRequestUrl,firebaseSuccessBody}=require('./firebase-write-ack');
const {createDecisionDiary}=require('./paper-decision-diary');
const {createPaperNoticeQueue}=require('./paper-notice-queue');
const {manualNativeQuote}=require('./paper-manual-quote');
let paperDecisionDiary=null;
const path = require('path');
const vm = require('vm');
const EngineControlConfig = require('../js/core/engine-control-config.js');
const LiquidityWatch = require('../js/strategy/liquidity-watch.js');
const SharedE123Decision = require('../js/strategy/shared-e123-decision.js');
const {observePaperEntryComparison} = require('../js/strategy/paper-entry-shadow-telemetry.js');
const FourPillarRadar = require('../js/strategy/four-pillar-radar.js');

const PaperExecution = require('../js/strategy/paper-execution.js');
const UnifiedPaperEngine = require('../js/strategy/unified-paper-engine.js');
const PaperAccountLedger = require('../js/core/paper-account-ledger.js');
const {createRuntime: createLegacyV14Runtime}=require('./legacy-v14-runtime.js');
const {evaluateOriginal}=require('./legacy-v14-entry.js');
const {indexInvalidatedWaves,indexWaveOrigins,observeWaveIdentity}=require('./paper-wave-memory');
const {observePrePartial,projectFirstPartial}=require('./paper-prepartial-rejection');
const {createPaperBoundarySync}=require('./paper-boundary-sync.js');
const legacyV14Runtime=createLegacyV14Runtime();
const {selectManualCandidate,createManualOpportunityWatcher}=require('./manual-opportunity-alert');
let manualOpportunityWatcher=null,manualOpportunityRuntime=null;
const VERSION = require('./paper-release-version').readPaperRelease();
const paperExitNotices=createPaperNoticeQueue({send:message=>sendTelegramMessageDetailed(message),onIssue:kind=>log('PAPER-EXIT-NOTICE',kind)});
const {createPaperRuntimeHealth}=require('./paper-runtime-health');
let paperRuntimeHealth=null;
const paperOrderRules=require('./paper-usdm-order-rules').createRules();
const {createMarketPulse,createTickerSampler,combineMarketContext,PATH:MARKET_PULSE_HISTORY}=require('./paper-market-pulse');
let paperMarketPulse=null;
const {projectLab}=require('./paper-strategy-lab');
const {rememberLotMinimum,observePath}=require('./paper-lot-minimum-shadow');
const {inspectEntryTrap}=require('./paper-entry-trap');
const {refreshRegistry,describeAlphaRegistry,publishVerifiedRegistry}=require('./shared-alpha-registry');
const paperMicroTiming=require('./paper-micro-timing').createMicroTiming();
const {recordFastQuarters}=require('./paper-fast-ltb');
const {observeDecision:observeEntryContext}=require('./paper-agent-context');
const paperAgents=require('./paper-agent-learning').createLearning();
const {createSurfMarketFeed}=require('./paper-surf-market-feed.js');
const surfMarketFeed=createSurfMarketFeed();
const {createLiquidationArchive}=require('./paper-liquidation-archive');
const liquidationArchive=createLiquidationArchive({write:(path,row)=>fbReq(path,'PUT',row,true,ACK_ONLY)});
const {describeLiquidationWave,appendWaveCheckpoint,nativePositioning}=require('./paper-liquidation-wave');
const {readAdaptiveBe,readFundedLotSupport}=require('./paper-adaptive-be');
const {reconcileExitCoverage}=require('./paper-surf-gap');
let lastLiquidationTop10=[],lastLiquidationRankAt=0;
const {cohortContext,age:marketContextAge}=require('../js/market/liquidity-context.js');
const {readStructuralExitTape,readSurfStructure,readMacroSurfStructure,proposeTrailDecision,advanceLiquiditySurf,readNativeSurfContext,readMacroSurf}=require('./paper-structural-surf.js');
const {openWatch,inspectWatch,activeReentrySymbols,recoverClosedWatches,gateAfterBe,readWyckoffContext,surfExitEvidence,inspectSurfReentry}=require('./paper-reentry-watch.js');
const {indexPaidWaves,observePaidWave}=require('./paper-paid-wave');
const {compactClose,indexRecentEpisodes,appendRecentEpisode,observeEpisode,episodeDeferral}=require('./paper-wave-episode');
const {observeIgnitionAcceptance,applyIgnitionAcceptance}=require('./paper-ignition-acceptance');
const {readMacroCycle}=require('./paper-macro-cycle');
const {observeCycleEntry,applyCycleEntry}=require('./paper-cycle-entry');
const {observeOperationalStructure}=require('./paper-operational-structure');
const {observeOperationalReentry,applyOperationalReentry}=require('./paper-operational-reentry');
const {observeWaveRenewal,applyWaveRenewal}=require('./paper-wave-renewal');
const {observeEntryWindow,applyEntryWindow}=require('./paper-entry-window');
const {observeWaveCeiling,applyWaveCeiling,captureClosedPeak}=require('./paper-wave-ceiling');
const {observeEntryProof,applyEntryProof}=require('./paper-entry-proof');
const {canBatchObservation,createObservationBatch}=require('./paper-observation-batch');
const {projectSweepContext,makeSweepArchive}=require('./paper-sweep-context.js');
const archiveSweepContext=makeSweepArchive(fbReq);
const {createHistoryQueue}=require('./timeline-history-queue');
const {readLocalContext}=require('./timeline-native-archive');
const {projectTimelineContext,projectTimelineTop5,projectTimelineOpen,projectTimelinePanel}=require('./timeline-context-fusion');
const {observeLegacyPaper,validateLegacyPaper}=require('./paper-legacy-live.js');
const { createPaperUsdmStream } = require('./paper-usdm-stream.js');
const {createRecorderBackupReader}=require('./paper-usdm-backup-reader');
let paperUsdmStream = null;
let lastNativePaperTapeSymbols = [];
const { readEntryTrends, evaluateReloadPhase } = require('../js/strategy/paper-reload-phase.js');

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const timelineHistoryQueue=createHistoryQueue({fbRequest:fbReq,secret:process.env.TIMELINE_ARCHIVE_KEY||FIREBASE_SECRET});
let PAPER_LEDGER = null;
let lastLedgerArchiveLogAt=null;

function getPaperLedger() {
  if (!PAPER_LEDGER) {
    PAPER_LEDGER = PaperAccountLedger.createFirebaseLedger({
      dbUrl: FIREBASE_DB_URL,
      authSecret: FIREBASE_SECRET,
      fetchImpl: globalThis.fetch,
      reservationTtlMs: 90000,
      maxAttempts: 10
    });
  }
  return PAPER_LEDGER;
}

function cloudPaperPositionId(symbol, position) {
  if (position?.id) return String(position.id);
  const openedAt = Number(position?.openedAt);
  const openedSec = Number(position?.openedSec) || (Number.isFinite(openedAt) && openedAt > 0 ? Math.floor(openedAt / 1000) : 0);
  if (openedSec > 0) return 'TG_' + symbol + '_' + openedSec;
  const legacyKey = String(position?.signalId || [symbol, position?.side, position?.entry, position?.stop].join(':'));
  return 'TG_LEGACY_' + PaperAccountLedger.stableHash(legacyKey);
}
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TELEGRAM_EXPLICIT_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
let TELEGRAM_CHAT_ID = TELEGRAM_EXPLICIT_CHAT_ID;
const TelegramDashboard=require('./telegram-paper-dashboard');
let lastTelegramDashboard=null,telegramQueryPoller=null,telegramPositionReporter=null,telegramSymbolMonitor=null;
const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const LOCAL_IPC_SNAPSHOT_PATH = String(
  process.env.ENCRYPTOS_LOCAL_SNAPSHOT || '/tmp/eassets_standardized_latest.json'
).trim();

const POLL_SEC = Math.max(12, Number(process.env.TG_POLL_SEC || 20));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const ROUNDTRIP_COST = 0.0015;      // 0,10% Taker ida/volta + 0,05% slippage
const ROUNDTRIP_COST_PCT = 0.15;
const BE_LOCK_OFFSET = 0.0018;      // +0,18% cobre os 0,15% de taxas + 0,03% líquido

const NO_SURF_SYMBOLS = new Set([
  'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
  'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
]);

const LEGACY_MAJOR_BASES = new Set([
  'BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'TRX', 'AVAX', 'LINK', 'DOT', 'MATIC', 'POL',
  'LTC', 'BCH', 'SHIB', 'UNI', 'ATOM', 'XLM', 'ETC', 'FIL', 'HBAR', 'ICP', 'APT', 'ARB', 'OP',
  'NEAR', 'VET', 'MKR', 'AAVE', 'GRT', 'ALGO', 'SAND', 'MANA', 'AXS', 'EOS', 'THETA', 'XTZ',
  'EGLD', 'CRV', 'SNX', 'COMP', 'ZEC', 'RUNE', 'INJ', 'SUI', 'SEI', 'TIA', 'FET', 'RENDER',
  'WLD', 'PEPE', 'BONK', 'FLOKI', 'WIF', 'ORDI', 'STX', 'IMX', 'GALA', 'LDO', 'DYDX', 'PENDLE',
  'ENA', 'JUP', 'PYTH', 'JTO', 'STRK', 'TON'
]);

const BYBIT_INTERVAL_MAP = Object.freeze({ '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240' });
const OKX_INTERVAL_MAP = Object.freeze({ '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H' });
const GATE_INTERVAL_MAP = Object.freeze({ '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h' });

const STRATEGY_LABELS = Object.freeze({
  E1: '🚀 E1 · Início da Arrancada (Raiz)',
  E2: '🔄 E2 · Pullback / Reload LPS',
  E3: '🎯 E3 · 2ª Pernada / Nova Caixa'
});

const ENV_DEFAULTS = {
  paused: false,
  enabled: true,
  botActive: true,
  onlyAltsRoot: true,
  onlyBinanceAlpha: String(process.env.TG_ONLY_ALPHA || 'false').toLowerCase() === 'true',
  adaptiveLeverageEnabled: String(process.env.TG_ADAPTIVE_LEV || 'true').toLowerCase() !== 'false',
  riskBudgetRoePct: Number(process.env.TG_RISK_BUDGET_ROE_PCT || 11.0),
  preferredLens: 'multi_strategy_e123',
  maxDistEma29Pct: Number(process.env.TG_MAX_DIST_EMA29_PCT || 4.2),
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(),
  engineTf: String(process.env.TG_ENGINE_TF || '15m'),
  engineCandlesLimit: Math.max(120, Math.min(500, Number(process.env.TG_ENGINE_CANDLES || 360))),
  engineMaxCandidates: Math.max(8, Math.min(20, Number(process.env.TG_ENGINE_CANDIDATES || 14))),
  mtfEnabled: String(process.env.TG_MTF_ENABLED || 'true').toLowerCase() !== 'false',
  requireOosPositive: String(process.env.TG_REQUIRE_OOS || 'true').toLowerCase() !== 'false',
  minBacktestTrades: Math.max(20, Number(process.env.TG_MIN_BT_TRADES || 20)),
  enableReversals: String(process.env.TG_ENABLE_REVERSALS || 'true').toLowerCase() !== 'false',
  minScoreLong: Number(process.env.TG_MIN_SCORE_LONG || process.env.TG_MIN_SCORE || 65),
  minScoreShort: Number(process.env.TG_MIN_SCORE_SHORT || 68),
  minOiTrend: Number(process.env.TG_MIN_OI_TREND || 0.25),
  minPhase: String(process.env.TG_MIN_PHASE || 'F2').toUpperCase(),
  requireLtbBreak: String(process.env.TG_REQUIRE_LTB || 'false').toLowerCase() === 'true',
  requireMedian20: false,
  minTakerRatio: Number(process.env.TG_MIN_TAKER_RATIO || 1.03),
  useLiquidityFilter: String(process.env.TG_USE_LIQUIDITY || 'true').toLowerCase() !== 'false',
  minCorridorRR: Number(process.env.TG_MIN_CORRIDOR_RR || 1.25),
  maxStopPct: Math.max(1.0, Math.min(9.5, Number(process.env.TG_MAX_STOP_PCT || 4.5))),
  minStopPct: Math.max(0.5, Math.min(3.0, Number(process.env.TG_MIN_STOP_PCT || 0.75))),
  leverage: Math.max(1, Math.min(25, Number(process.env.TG_PRESET_LEVERAGE || 12))),
  capitalUsd: Math.max(100, Number(process.env.TG_CAPITAL_USD || 1000)),
  riskPerTradePct: Math.max(0.2, Math.min(3.0, Number(process.env.TG_RISK_PCT || 0.5))),
  partialTakePct: 25,
  partialTriggerRoePct: Math.max(75, Number(process.env.TG_PARTIAL_ROE_PCT || 75)),
  beTriggerRoePct: Number(process.env.TG_BE_ROE_PCT ?? 8),
  beAtrMult: Math.max(0.6, Math.min(2.0, Number(process.env.TG_BE_ATR_MULT || 0.95))),
  maxHoldHours: Math.max(24, Math.min(168, Number(process.env.TG_MAX_HOLD_HOURS || 72))),
  autoTightenVacuum: String(process.env.TG_AUTO_TIGHTEN_VACUUM || 'true').toLowerCase() !== 'false',
  maxOpenPositions: Math.max(1, Number(process.env.TG_MAX_OPEN || 6)),
  maxOpenLong: Math.max(1, Number(process.env.TG_MAX_OPEN_LONG || 4)),
  maxOpenShort: Math.max(1, Number(process.env.TG_MAX_OPEN_SHORT || 3)),
  useLearnedProfiles: String(process.env.TG_USE_LEARNED_PROFILES || 'true').toLowerCase() !== 'false',
  skipQuarantinedCoins: String(process.env.TG_SKIP_QUARANTINED || 'true').toLowerCase() !== 'false',
  radarAdaptiveMinScoreAPlus: Math.max(50, Math.min(99, Number(process.env.TG_RADAR_MIN_SCORE_APLUS || 74))),
  radarAutoLoopMaxCoinsPerCycle: Math.max(1, Math.min(40, Number(process.env.TG_RADAR_MAX_COINS || 18))),
  radarAutoLoopDedupeWindowMs: Math.max(60000, Number(process.env.TG_RADAR_DEDUPE_MS || 45 * 60 * 1000)),
  allowUnlimitedPaperEntries: false,
  cooldownMin: Math.max(10, Number(process.env.TG_COOLDOWN_MIN || 45)),
  beReentryCooldownMin: Math.max(3, Number(process.env.TG_BE_REENTRY_MIN || 5)),
  mlEnabled: String(process.env.TG_ML_ENABLED || 'true').toLowerCase() !== 'false',
  mlMinProb: Math.max(20, Math.min(85, Number(process.env.TG_ML_MIN_PROB || 42))),
  enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
  notifyEntry: true,
  notifyPartialBe: true,
  notifyVacuum: true,
  notifyClose: true,
  notifyStatusChange: true
};

const FEATURE_NAMES = [
  'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
  'Forca_vs_BTC', 'RSI_Reversao', 'OOS_Engine', 'WinRate_Engine'
];

const ENGINE_LOAD_ORDER = [
  'js/ml/feature-vec16.js',
  'js/ml/pattern-scorer.js',
  'js/ml/champion-playbook-engine.js',
  'js/market/indicators.js',
  'js/market/market-feeds.js',
  'js/market/feature-matrix.js',
  'js/strategy/surf-exit.js',
  'js/strategy/wyckoff-catalog.js',
  'js/strategy/adaptive-leverage-risk.js',
  'js/strategy/institutional-trap-engine.js',
  'js/strategy/backtest-engine.js',
  'js/strategy/futures-6pillars-enhancer.js'
];

const FIVE_NEW_MODULES_ORDER = [
  'js/strategy/phases-f1-f6.js',
  'js/market/trendlines-ltb.js',
  'js/strategy/btc-regime-bots.js',
  'js/ui/forca-btc-lenses.js',
  'js/ui/curadoria-c1c3.js'
];

let LIQ_MOD = null;
try { LIQ_MOD = require('./liquidity-24x7.js'); } catch (_) { LIQ_MOD = null; }

let ADAPTIVE_RISK_MOD = null;
let TRAP_ENGINE_MOD = null;
function ensureStrategyModulesLoaded() {
  const rootDir = path.resolve(__dirname, '..');
  if (!ADAPTIVE_RISK_MOD) {
    const p1 = path.join(rootDir, 'js', 'strategy', 'adaptive-leverage-risk.js');
    if (fs.existsSync(p1)) {
      try { ADAPTIVE_RISK_MOD = require(p1); } catch (_) { ADAPTIVE_RISK_MOD = null; }
    }
  }
  if (!TRAP_ENGINE_MOD) {
    const p2 = path.join(rootDir, 'js', 'strategy', 'institutional-trap-engine.js');
    if (fs.existsSync(p2)) {
      try { TRAP_ENGINE_MOD = require(p2); } catch (_) { TRAP_ENGINE_MOD = null; }
    }
  }
}

let CACHED_SANDBOX = null;
let CACHED_ENGINE = null;
let CACHED_ENGINE_INFO = { loaded: false, version: 'N/A', files: [], modules: [] };
let CACHED_BRAIN_16D = { ts: 0, payload: null };
let CACHED_C3_CLOUD = { ts: 0, set: new Set() };
let CACHED_ADAPTIVE_PROFILES = { ts: 0, profiles: {} };
const ADAPTIVE_DERIVATIVE_CACHE = new Map();

const ALPHA_REGISTRY = {
  loaded: false, loading: false, ts: 0, source: 'init',
  officialBases: new Set(), perpOnlySyms: new Set(), alphaSubTypeSyms: new Set(),
  onboardMap: new Map(), maxLevMap: new Map()
};

const KLINE_CACHE = new Map();
const KLINE_1M_CACHE = new Map();
const PERP_FLOW_REPAIR_CACHE = new Map();
const PAPER_KLINE_CACHE = new Map();
const PAPER_KLINE_CONTEXT_CACHE = new Map();
let paperKlineHostBackoff = { untilMs:0, failure:null };
const PERP_FLOW_REPAIR_PER_CYCLE = 4;
let perpFlowBackoffUntilMs = 0;
const DECISION_DEDUPE_MAP = new Map();

/* =========================================================================
 * 1. UTILITÁRIOS PUROS, FORMATAÇÃO & CLIENTES FIREBASE / TELEGRAM
 * ========================================================================= */
function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] [TG-BOT-v${VERSION}:${tag}] ${msg}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function clamp(v, lo, hi) {
  const n = Number(v);
  return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
}

function fmtSigned(v, d = 2, suf = '') {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`;
}

function fmtPrice(p) {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 10000) return n.toFixed(1);
  if (n >= 100) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4);
  if (n >= 0.01) return n.toFixed(5);
  return n.toFixed(6);
}

function cleanBaseToken(sym) {
  return String(sym || '').toUpperCase()
    .replace(/(USDT|USDC|BUSD|FDUSD)$/, '')
    .replace(/^(1000000|100000|10000|1000|100)/, '');
}

function numScalar(v, fb = null) {
  if (Array.isArray(v)) {
    if (!v.length) return fb;
    const last = v[v.length - 1];
    const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
    return Number.isFinite(n) ? n : fb;
  }
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fb;
}

function calcEmaSeries(arr, period) {
  const out = new Array(arr.length).fill(0);
  if (!arr.length) return out;
  const k = 2 / (period + 1);
  let prev = Number(arr[0]) || 0;
  out[0] = prev;
  for (let i = 1; i < arr.length; i++) {
    const v = Number(arr[i]);
    prev = Number.isFinite(v) ? (v * k + prev * (1 - k)) : prev;
    out[i] = prev;
  }
  return out;
}

function calcAtr14Value(candles, endIdx) {
  if (!Array.isArray(candles) || candles.length < 3) return 0;
  const last = Math.min(candles.length - 1, Math.max(1, endIdx));
  let atr = Math.max(1e-12, candles[0].high - candles[0].low);
  for (let i = 1; i <= last; i++) {
    const c = candles[i], pc = candles[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    atr = i < 14 ? ((atr * i + tr) / (i + 1)) : ((atr * 13 + tr) / 14);
  }
  return atr;
}

function mergeRuntimeConfig(cloudCfg) {
  const m = Object.assign({}, ENV_DEFAULTS, { enabledBots: Object.assign({}, ENV_DEFAULTS.enabledBots) });
  if (cloudCfg && typeof cloudCfg === 'object') {
    for (const k of Object.keys(ENV_DEFAULTS)) {
      if (k === 'enabledBots') {
        if (cloudCfg.enabledBots && typeof cloudCfg.enabledBots === 'object') {
          m.enabledBots = Object.assign({}, ENV_DEFAULTS.enabledBots, cloudCfg.enabledBots);
        }
        continue;
      }
      if (cloudCfg[k] !== undefined && cloudCfg[k] !== null && cloudCfg[k] !== '') m[k] = cloudCfg[k];
    }
    if (cloudCfg.direction && !cloudCfg.sideMode) m.sideMode = String(cloudCfg.direction).toUpperCase();
    if (cloudCfg.manualCommand && typeof cloudCfg.manualCommand === 'object') m.manualCommand = cloudCfg.manualCommand;
    if (typeof cloudCfg.onlyBinanceAlpha === 'boolean') m.onlyBinanceAlpha = cloudCfg.onlyBinanceAlpha;
    if (typeof cloudCfg.adaptiveLeverageEnabled === 'boolean') m.adaptiveLeverageEnabled = cloudCfg.adaptiveLeverageEnabled;
  }

  // Fail closed: without an explicit Desk operational flag, the worker must not open new entries.
  // The precedence is identical to the browser Paper Bot: paused > enabled > botActive.
  const operationalEnabled = readOperationalEnabled(cloudCfg);
  const operationalStateKnown = operationalEnabled !== null;
  m.paused = operationalStateKnown ? !operationalEnabled : true;

  const sharedSource = cloudCfg && cloudCfg.engineControl
    ? cloudCfg
    : Object.assign({}, ENV_DEFAULTS, cloudCfg || {});
  const sharedControl = EngineControlConfig.normalizePaperRisk(EngineControlConfig.fromLegacy(sharedSource));
  Object.assign(m, EngineControlConfig.toLegacy(sharedControl));
  m.engineControl = sharedControl;
  m.allowUnlimitedPaperEntries = sharedControl.risk?.allowUnlimitedPaperEntries === true;
  if (m.allowUnlimitedPaperEntries) {
    m.maxOpenPositions = 0;
    m.maxOpenLong = 0;
    m.maxOpenShort = 0;
  } else {
    m.maxOpenPositions = clamp(Math.round(Number(sharedControl.risk?.maxOpenPositions) || 6), 1, 50);
    m.maxOpenLong = clamp(Math.round(Number(sharedControl.risk?.maxOpenLong) || 4), 1, 50);
    m.maxOpenShort = clamp(Math.round(Number(sharedControl.risk?.maxOpenShort) || 3), 1, 50);
  }

  m.paused = Boolean(m.paused);
  m.botActive = !m.paused;
  m.enabled = !m.paused;
  m.operationalStateKnown = operationalStateKnown;
  m.onlyAltsRoot = m.onlyAltsRoot !== false;
  m.onlyBinanceAlpha = Boolean(m.onlyBinanceAlpha);
  m.adaptiveLeverageEnabled = m.adaptiveLeverageEnabled !== false;
  m.enableExternalRootScanner = false;
  m.riskBudgetRoePct = clamp(Number(m.riskBudgetRoePct) || 11.0, 6.5, 16.0);
  m.maxDistEma29Pct = clamp(m.maxDistEma29Pct, 1.2, 14.0);

  const sm = String(m.sideMode || 'BOTH').toUpperCase();
  m.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  m.engineTf = ['1m', '5m', '15m', '1h'].includes(String(m.engineTf)) ? String(m.engineTf) : '15m';
  m.engineCandlesLimit = clamp(Number(m.engineCandlesLimit) || 360, 120, 500);
  m.engineMaxCandidates = clamp(Number(m.engineMaxCandidates) || 14, 8, 20);
  m.minPhase = ['ANY', 'F2', 'F3', 'F4'].includes(String(m.minPhase).toUpperCase()) ? String(m.minPhase).toUpperCase() : 'F2';
  m.maxStopPct = clamp(m.maxStopPct, 1.0, 9.5);
  m.minStopPct = clamp(m.minStopPct, 0.45, m.maxStopPct);
  m.leverage = clamp(m.leverage, 1, 25);
  m.partialTakePct = PaperExecution.partialPercent(m.partialTakePct);
  m.partialTriggerRoePct = clamp(Number(m.partialTriggerRoePct ?? 20), 0, 1000);
  m.beTriggerRoePct = clamp(Number(m.beTriggerRoePct ?? 8), 0, 500);
  m.beAtrMult = clamp(Number(m.beAtrMult) || 0.95, 0.5, 2.0);
  m.maxHoldHours = clamp(m.maxHoldHours, 24, 168);
  m.minBacktestTrades = clamp(Number.isFinite(Number(m.minBacktestTrades)) ? Number(m.minBacktestTrades) : 12, 1, 500);
  m.minTakerRatio = clamp(Number(m.minTakerRatio) || 1.05, 0.5, 5.0);
  m.minOiTrend = clamp(Number.isFinite(Number(m.minOiTrend)) ? Number(m.minOiTrend) : 0.25, 0, 20);
  m.mlMinProb = clamp(Number.isFinite(Number(m.mlMinProb)) ? Number(m.mlMinProb) : 42, 0, 100);
  m.cooldownSec = m.cooldownMin * 60;
  m.beReentrySec = Math.max(180, Number(m.beReentryCooldownMin || 5) * 60);
  return m;
}

function evaluateSymbolCooldownGate(options = {}) {
  const side = String(options.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
  const nowRaw = Number(options.nowSec);
  const nowSec = Number.isFinite(nowRaw) && nowRaw > 0 ? nowRaw : Math.floor(Date.now() / 1000);
  const cooldownRaw = Number(options.cooldownSec);
  const cooldownSec = Number.isFinite(cooldownRaw) ? Math.max(0, cooldownRaw) : 0;
  const beRaw = Number(options.beReentrySec);
  const beReentrySec = Number.isFinite(beRaw) ? Math.max(0, beRaw) : 0;
  const lastTrade = options.lastTrade && typeof options.lastTrade === 'object' ? options.lastTrade : null;
  const lastSide = String(lastTrade?.side || '').toUpperCase();
  const isConfirmedOppositeTrap = options.isConfirmedOppositeTrap === true;

  if (isConfirmedOppositeTrap && lastSide && lastSide !== side) {
    return { allowed: true, mode: 'TRAP_FLIP_REVERSAL', reason: 'reversao_confirmada_de_trap', remainingSec: 0 };
  }

  const normalizeTimestamp = (value) => {
    let stamp = Number(value);
    if (!Number.isFinite(stamp) || stamp <= 0) return 0;
    if (stamp > 100000000000) stamp = Math.floor(stamp / 1000);
    return Math.floor(stamp);
  };

  let anchorSec = normalizeTimestamp(options.cooldownAtSec);
  if (!anchorSec && lastTrade) {
    anchorSec = normalizeTimestamp(lastTrade.closedSec || lastTrade.exitedAtSec);
    const wasBeScratch = Boolean(lastTrade.beLocked) && Math.abs(Number(lastTrade.roePct) || 0) < 3.5;
    if (anchorSec && wasBeScratch) {
      anchorSec -= Math.max(0, cooldownSec - beReentrySec);
    }
  }

  if (!anchorSec || cooldownSec <= 0) {
    return { allowed: true, mode: 'FRESH_OR_EXPIRED', reason: 'ok', remainingSec: 0 };
  }

  const elapsedSec = Math.max(0, nowSec - anchorSec);
  const remainingSec = Math.max(0, cooldownSec - elapsedSec);
  if (remainingSec <= 0) {
    return { allowed: true, mode: 'COOLDOWN_CLEARED', reason: 'ok', remainingSec: 0 };
  }

  const remainingMin = Math.ceil(remainingSec / 60);
  return {
    allowed: false,
    mode: 'SYMBOL_COOLDOWN',
    reason: `quarentena_de_ativo(${remainingMin}m_restantes)`,
    remainingSec
  };
}

function readOperationalEnabled(cloudCfg) {
  const operational = cloudCfg && cloudCfg.operational && typeof cloudCfg.operational === 'object'
    ? cloudCfg.operational : cloudCfg;
  let operationalEnabled = null;
  if (operational && typeof operational.paused === 'boolean') operationalEnabled = !operational.paused;
  else if (operational && typeof operational.enabled === 'boolean') operationalEnabled = operational.enabled;
  else if (operational && typeof operational.botActive === 'boolean') operationalEnabled = operational.botActive;
  return operationalEnabled;
}

function buildConfigSyncReceipt(engine, cloudCfg, receivedAt, status, cycle, effectiveConfig) {
  const name = String(engine || '').trim();
  if (!['telegramCloud', 'system1'].includes(name)) return null;
  const source = cloudCfg && typeof cloudCfg === 'object' ? cloudCfg : {};
  const revision = String(source.configRevision || '');
  const effective = effectiveConfig && typeof effectiveConfig === 'object' ? effectiveConfig : source;
  const control = EngineControlConfig.fromLegacy(effective);
  const risk = control.risk || {};
  const strategy = control.strategy || {};
  const mtf = control.mtf || {};
  const configSnapshot = name === 'system1'
    ? {
        consumerSettings: 'System1Reference.evaluateSuperFunnel',
        enabledBots: Object.keys(effective.enabledBots && typeof effective.enabledBots === 'object' ? effective.enabledBots : {})
          .filter((botId) => effective.enabledBots[botId] === true).sort(),
        onlyBinanceAlpha: effective.onlyBinanceAlpha === true
      }
    : {
        paperRiskPolicy:'STRUCTURAL_MARGIN_V2',
        paperMarginPct:Number(risk.paperMarginPct),paperLossRoePct:Number(risk.paperLossRoePct),
        beTriggerRoePct:Number(effective.beTriggerRoePct??risk.beTriggerRoePct),
        maxStopPct:null,
        riskBudgetRoePct:Number(effective.riskBudgetRoePct??control.worker.riskBudgetRoePct),
        leverageMode: String(risk.leverageMode || 'ADAPTIVE'),
        maxLeverage: Number(risk.maxLeverage || risk.leverage || 0),
        riskPerTradePct: Number(risk.riskPerTradePct || 0),
        stopMode: String(risk.stopMode || 'STRUCTURAL'),
        fixedStopPct: Number(risk.fixedStopPct || 0),
        atrStopMult: Number(risk.atrStopMult || 0),
        entryTf: String(mtf.entryTf || '5m'),
        sideMode: String(strategy.sideMode || 'BOTH'),
        minScoreLong: Number(strategy.minScoreLong || 0),
        minScoreShort: Number(strategy.minScoreShort || 0),
        maxTradesPerDay: risk.maxTradesPerDay,
        cooldownMin: risk.cooldownMin,
        beReentryCooldownMin: control.worker.beReentryCooldownMin,
        maxOpenPositions: Number(risk.maxOpenPositions),
        maxOpenLong: Number(risk.maxOpenLong),
        maxOpenShort: Number(risk.maxOpenShort),
        allowUnlimitedPaperEntries: risk.allowUnlimitedPaperEntries === true
      };
  const now = Date.now();
  return {
    engine: name,
    consumer: name === 'system1' ? 'System1Reference.evaluateSuperFunnel' : 'cloud-worker/telegram-top3-notifier.js',
    sourceNode: 'telegram_cloud_config',
    sourceRevision: revision,
    sourceRevisionAt: Number(source.configRevisionAt || source.updatedFromDeskAt || source.updatedAt || 0),
    sourceUpdatedAt: Number(source.updatedAt || source.updatedFromDeskAt || 0),
    engineControlUpdatedAt: Number(source.engineControl && source.engineControl.updatedAt || 0),
    configVersion: Number(source.engineControl && source.engineControl.version || 0),
    configSnapshot,
    status: String(status || (revision ? 'APPLIED' : (cloudCfg ? 'APPLIED_LEGACY' : 'DEFAULTS_NO_REMOTE_CONFIG'))),
    operationalStateKnown: readOperationalEnabled(source) !== null,
    receivedAt: Number(receivedAt) || now,
    appliedAt: now,
    cycle: Number(cycle) || 0,
    updatedAt: now
  };
}

async function publishConfigSyncReceipt(engine, cloudCfg, receivedAt, status, cycle, effectiveConfig) {
  const receipt = buildConfigSyncReceipt(engine, cloudCfg, receivedAt, status, cycle, effectiveConfig);
  if (!receipt) return null;
  const saved = await fbReq(`engine_config_sync_status/${engine}`, 'PATCH', receipt, false, ACK_ONLY);
  return saved ? receipt : null;
}

async function fbReq(pathName, method = 'GET', bodyObj = null, required = false, responseMode) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const clean = String(pathName || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  try {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    };
    if (bodyObj !== null && method !== 'GET') opts.body = JSON.stringify(bodyObj);
    const res = await fetch(firebaseRequestUrl(`${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${authQ}`,method,responseMode), opts);
    if (!res.ok && required) throw Object.assign(new Error('Firebase'), {status:res.status});
    return res.ok ? await firebaseSuccessBody(res,responseMode) : null;
  } catch (error) {
    const detail = error.status ? 'HTTP ' + error.status :
      error.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_OR_RESPONSE';
    if (required) throw new Error('Firebase indisponível para ' + method + ' ' + clean + ' (' + detail + ')');
    return null;
  }
}

// The collector records native export observations before matrix aliases.
const NATIVE_TIMELINE_IPC='/tmp/eassets_macro_observations.json';
function readNativeTimelineContext(asOf, now=Date.now()){
  return readLocalContext(NATIVE_TIMELINE_IPC,asOf,now);
}
function timelineCoinsFromSnapshot(snapshot){
  return Object.fromEntries(Object.entries(snapshot?.symbols||{}).map(([sym,frames])=>[sym,{
    __timelineContext:{mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:snapshot.sourceBatchMs,
      observedAt:snapshot.observedAt,frames}
  }]));
}
function readLocalIpcSnapshotIfFresh() {
  return require('./panel-snapshot-ipc').readSnapshot(LOCAL_IPC_SNAPSHOT_PATH, Date.now(), 28000);
}

async function ensureTelegramChatId() {
  if (TELEGRAM_CHAT_ID || !TELEGRAM_BOT_TOKEN) return TELEGRAM_CHAT_ID;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?limit=10`, {
      signal: AbortSignal.timeout(7000)
    });
    if (!r.ok) return '';
    const d = await r.json();
    const list = Array.isArray(d?.result) ? d.result : [];
    for (let i = list.length - 1; i >= 0; i--) {
      const chat = list[i]?.message?.chat || list[i]?.channel_post?.chat;
      if (chat?.id) {
        TELEGRAM_CHAT_ID = String(chat.id);
        return TELEGRAM_CHAT_ID;
      }
    }
  } catch (_) {}
  return '';
}

async function sendTelegramMessageDetailed(htmlText) {
  if (!TELEGRAM_BOT_TOKEN) return { ok: false, messageId: null, reason: 'missing_token' };
  const chatId = await ensureTelegramChatId();
  if (!chatId) return { ok: false, messageId: null, reason: 'missing_chat' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(9000)
    });
    const body = await r.json().catch(() => ({}));
    const ok = Boolean(r.ok && body && body.ok === true);
    return { ok, messageId: ok ? (body.result?.message_id ?? null) : null, reason: ok ? null : (body.description || 'telegram_rejected') };
  } catch (err) {
    return { ok: false, messageId: null, reason: 'telegram_transport_unknown', uncertain: true };
  }
}

async function sendTelegramMessage(htmlText) {
  const result = await sendTelegramMessageDetailed(htmlText);
  return Boolean(result.ok);
}

/* =========================================================================
 * 2. REGISTRO BINANCE ALPHA / SCANNER DE RAIZ E1 & SANDBOX
 * ========================================================================= */
async function ensureAlphaRegistryCached(force = false, deps = {}) {
  const now=deps.now?.()??Date.now(),reg=deps.registry||ALPHA_REGISTRY;
  const read=deps.read||fbReq,fetchImpl=deps.fetchImpl||fetch;
  const authQ=FIREBASE_SECRET?'?auth='+encodeURIComponent(FIREBASE_SECRET):'';
  const endpoint=FIREBASE_DB_URL+'/encryptos_v5/binance_alpha_registry.json'+authQ;
  return refreshRegistry(reg,{now,force,allowLegacyFallback:true,read:()=>read('binance_alpha_registry','GET'),fetchImpl,
    publish:deps.publish||((pkg)=>publishVerifiedRegistry(endpoint,pkg,fetchImpl,now))});
}

function classifyBinanceAlphaCoin(sym, oiUsd = 0, coinObj = null) {
  const clean = String(sym || '').toUpperCase();
  const base = cleanBaseToken(clean);
  const isPerpOnly = ALPHA_REGISTRY.perpOnlySyms.has(clean);
  const isSubAlpha = ALPHA_REGISTRY.alphaSubTypeSyms.has(clean);
  const onboardTs = ALPHA_REGISTRY.onboardMap.get(clean) || 0;
  const isRecentOnboard = onboardTs > 0 && (Date.now() - onboardTs) < (240 * 86400 * 1000);
  const hasNullSpotExp = Boolean(
    coinObj && coinObj['exp:5m'] == null && coinObj['exp:1m'] == null && Object.keys(coinObj).length > 5
  );
  const isSmallOiAlt = !LEGACY_MAJOR_BASES.has(base) && ((oiUsd > 0 && oiUsd <= 25e6) || hasNullSpotExp);
  const isAlpha = Boolean(isPerpOnly || isSubAlpha || isRecentOnboard || isSmallOiAlt);
  return {
    isAlpha,
    isPerpOnly,
    exchangeMaxLev: ALPHA_REGISTRY.maxLevMap.get(clean) || (isAlpha ? 20 : 50),
    badge: isPerpOnly ? '🟡 ALPHA PERP' : (isAlpha ? '🟡 ALPHA' : '')
  };
}

/**
 * Scanner direto na Binance Futures para enxergar raízes E1 (molde VTHO, DODOX, LUMIA)
 * antes da expansão de volume; candidatos seguem a mesma validação compartilhada E1/E2/E3.
 */
function createInlineFallbackEngine() {
  return {
    VERSION: '5.0.0-cloud-resilient',
    buildFeatureMatrix: (ctx = {}) => (ctx.candles || []).map((b) => ({
      time: b.time, open: b.open, high: b.high, low: b.low, close: b.close,
      volume: b.volume || 1, takerBuyVol: b.takerBuyVol || (b.volume || 1) * 0.5,
      atr: Math.max(b.high - b.low, b.close * 0.008), rsi: 54, oiGreenBull: true, lsrGreenBull: true
    })),
    runFullOptimization: (ctx = {}) => {
      const c = Array.isArray(ctx.candles) ? ctx.candles : [];
      const last = c[c.length - 1] || { close: 1, low: 0.98, high: 1.02 };
      const feats = c.map((b) => ({
        time: b.time, open: b.open, high: b.high, low: b.low, close: b.close,
        volume: b.volume || 1, takerBuyVol: b.takerBuyVol || (b.volume || 1) * 0.5,
        atr: Math.max(b.high - b.low, b.close * 0.008), rsi: 54
      }));
      return {
        ok: c.length >= 20,
        symbol: ctx.symbol || 'SOLUSDT',
        tf: ctx.tf || '15m',
        features: feats,
        best: {
          id: 'TRAP_ANTI_HERD_CORE',
          strategy: { name: '🧲 Caçador Anti-Trap 5 Pilares' },
          stats: { totalExec: 3, winRate: 67, netReturnPct: 24.5, oosNetPct: 8.4 }
        },
        liveStatus: {
          directTrigger: false,
          scoreLong: 70,
          scoreShort: 64,
          livePlan: { side: 'LONG', entry: last.close, stop: last.low * 0.99, target: last.close * 1.06 }
        }
      };
    },
    evaluateLiveStatus: (best, features) => {
      const last = (features || [])[features.length - 1] || { close: 1, low: 0.98 };
      return {
        directTrigger: false,
        scoreLong: 70,
        scoreShort: 64,
        livePlan: { side: 'LONG', entry: last.close, stop: last.low * 0.99, target: last.close * 1.06 }
      };
    }
  };
}

function loadRealEngineInVm() {
  ensureStrategyModulesLoaded();
  if (CACHED_ENGINE) return CACHED_ENGINE;

  const rootDir = path.resolve(__dirname, '..');
  const mem = new Map();
  const sandbox = {
    console, Math, Date, JSON, Array, Object, Number, String, Boolean, RegExp,
    Map, Set, Error, TypeError, RangeError, Promise, parseInt, parseFloat, isNaN, isFinite,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: {
      getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null),
      setItem: (k, v) => mem.set(String(k), String(v)),
      removeItem: (k) => mem.delete(String(k)),
      clear: () => mem.clear()
    },
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true,
    CustomEvent: function CustomEvent(t, i) { this.type = t; this.detail = i && i.detail; },
    document: undefined, module: undefined, exports: undefined
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const loadedFiles = [];
  const loadedModules = [];

  for (const rel of [...ENGINE_LOAD_ORDER, ...FIVE_NEW_MODULES_ORDER]) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const code = fs.readFileSync(abs, 'utf8');
      vm.runInContext(code, ctx, { filename: rel, timeout: 6000 });
      loadedFiles.push(rel);
      if (FIVE_NEW_MODULES_ORDER.includes(rel)) loadedModules.push(path.basename(rel));
    } catch (err) {
      log('VM-WARN', `Módulo ${rel}: ${err.message}`);
    }
  }

  CACHED_SANDBOX = sandbox;
  if (sandbox.EncryptosAdaptiveRisk && !ADAPTIVE_RISK_MOD) ADAPTIVE_RISK_MOD = sandbox.EncryptosAdaptiveRisk;
  if (sandbox.EncryptosTrapEngine && !TRAP_ENGINE_MOD) TRAP_ENGINE_MOD = sandbox.EncryptosTrapEngine;

  CACHED_ENGINE = sandbox.EncryptosBacktestEngine || createInlineFallbackEngine();
  CACHED_ENGINE_INFO = {
    loaded: Boolean(sandbox.EncryptosBacktestEngine),
    version: String(CACHED_ENGINE.VERSION || '5.0.0'),
    files: loadedFiles,
    modules: loadedModules
  };
  return CACHED_ENGINE;
}

const loadRealEncryptosEngine = loadRealEngineInVm;

/* =========================================================================
 * 3. DESEMPACOTADOR DO SNAPSHOT PADRONIZADO + MÉTRICAS HFT / OI / MTF
 * ========================================================================= */
function unpackStandardizedCoins(stdLatest, updateSandbox = true) {
  const out = {};
  if (!stdLatest || typeof stdLatest !== 'object') return out;
  const direct = stdLatest.coins || stdLatest.data || {};
  const directBySymbol = new Map();
  for (const [rawSymbol, row] of Object.entries(direct)) {
    let symbol = String(rawSymbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (symbol && !/(USDT|USDC|BUSD|FDUSD)$/.test(symbol)) symbol += 'USDT';
    if (symbol && row && typeof row === 'object' && !Array.isArray(row)) directBySymbol.set(symbol, row);
  }

  // Use the same frozen v1.4 intake as the original Paper funnel. In particular
  // never replace native rank or precise direct metrics with matrix order/rounding.
  // The matrix fills missing decision fields and carries accumulated session context.
  const normalized = legacyV14Runtime.panel.collectUnified500Map(stdLatest);
  for (const [symbol, coin] of Object.entries(normalized)) {
    if (!symbol.endsWith('USDT') || numScalar(coin['price:1m'] ?? coin.price, 0) <= 0) continue;
    const native = directBySymbol.get(symbol) || {};
    out[symbol] = {
      ...coin,
      // Read source-sensitive observations from the native payload, not defaults
      // synthesized by the legacy matrix mapper.
      __entryTrends:readEntryTrends(native, stdLatest.ts),
      __surfContext:readNativeSurfContext(native, stdLatest.ts),
      __paperInputs:SharedE123Decision.readPaperInputs(native, stdLatest.ts)
    };
  }

  if (updateSandbox && CACHED_SANDBOX) {
    CACHED_SANDBOX.__ENCRYPTOS_CLOUD_LATEST__ = { ts: Date.now(), coins: out, matrix: stdLatest.matrix || null };
  }
  return out;
}

function getEffectiveOiTrend(coinObj) {
  return SharedE123Decision.getEffectiveOiTrend(coinObj || {});
}

function getEffectiveHftMetrics(coinObj) {
  return SharedE123Decision.extractHftMetrics(coinObj || {});
}
function extractMtfAccumulation(coinObj) {
  return SharedE123Decision.extractMtfAccumulation(coinObj || {});
}
function selectBidirectionalShortlistWithDiagnostics(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set = null) {
  const top3Set = new Set(
    (Array.isArray(top3Now) ? top3Now : [])
      .map((x) => String(x?.s || '').toUpperCase())
      .filter((s) => s && !NO_SURF_SYMBOLS.has(s))
  );
  const pool = [];
  const skippedDiagnostics = [];
  const coverageDiagnostics = [];
  function noteSkip(row, includeInLog = true) {
    coverageDiagnostics.push(row);
    if (includeInLog) skippedDiagnostics.push(row);
  }
  const nowSec = Math.floor(Date.now() / 1000);

  for (const [sym, c] of Object.entries(stdCoins)) {
    if (!sym.endsWith('USDT') || NO_SURF_SYMBOLS.has(sym)) continue;
    if (watchingMap?.[sym]) {
      noteSkip({ symbol: sym, stage: 'SHORTLIST', reason: 'ja_em_gestao_paper' }, false);
      continue;
    }
    const px = numScalar(c?.price, 0) || 0;
    if (px <= 0) {
      noteSkip({ symbol: sym, stage: 'SHORTLIST', reason: 'preco_indisponivel' }, false);
      continue;
    }

    const oiUsd = numScalar(c?.['oi:5m'] ?? c?.oi, 0) || 0;
    const sharedContext = SharedE123Decision.normalizeCoinContext(c, stdCoins.BTCUSDT || {});
    const hasNullExp = sharedContext.hasNullExp;
    const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, c, hasNullExp);
    if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
      noteSkip({
        symbol: sym, stage: 'SHORTLIST', verdict: 'SKIPPED', reason: 'nao_e_binance_alpha'
      }, (c.__panelRank || 99) <= 12);
      continue;
    }

    const hft = sharedContext.hft;
    const panelRank = Number(c.__panelRank || 99);
    // Same Paper/Super Panel universe gate: native eAssets Top 35 and at least 753 trades/minute.
    if (panelRank > 35 || hft.trMin1 < 753) {
      noteSkip({
        symbol: sym, stage: 'PAPER_UNIVERSE_GATE', verdict: 'SKIPPED',
        reason: `fora_Paper_Top35_ou_753_trades_min(rank_${panelRank},${hft.trMin1}/m)`
      });
      continue;
    }
    const { oiEff, oiTr4h, lsr5, lsrTr5, lsrTr4h, eb5, eb15, eb1h, eb4h, eb1d,
      exp1, exp5, chg1d, trades1D, rsi5, rsi15, accum } = sharedContext;

    const scRec = secondChanceMap?.[sym];
    const hasSecondChance = Boolean(scRec && (nowSec - Number(scRec.exitedAtSec || 0)) <= 5400);

    // Preserve the Paper/Super Panel's dead-book, distribution and climax exclusions.
    if ((hft.trMin1 > 0 && hft.trMin1 < 180) ||
      (hft.trMin1 < 450 && (hft.tpsRatio < 1.35 || oiTr4h < -2.0))) {
      noteSkip({
        symbol: sym, stage: 'PAPER_FUNNEL', verdict: 'SKIPPED',
        reason: `livro_frio(${hft.trMin1}/m · ${hft.tpsRatio}x · OI4h ${oiTr4h})`
      }, (c.__panelRank || 99) <= 15);
      continue;
    }

    const funding = sharedContext.fundingRate === null ? 0 : sharedContext.fundingRate;
    const common = sharedContext;
    const longDecision = cfg.sideMode !== 'SHORT_ONLY'
      ? SharedE123Decision.classifyBucket({ ...common, side: 'LONG' }) : null;
    const shortDecision = cfg.sideMode !== 'LONG_ONLY'
      ? SharedE123Decision.classifyBucket({ ...common, side: 'SHORT' }) : null;
    const rawOptions = [longDecision && Object.assign({ side: 'LONG' }, longDecision),
      shortDecision && Object.assign({ side: 'SHORT' }, shortDecision)]
      .filter((x) => x && x.bucket);
    const options = rawOptions.filter((decision) => {
      const sign = decision.side === 'SHORT' ? -1 : 1;
      const directionalOi = oiEff * sign;
      const directionalOi4h = oiTr4h * sign;
      const directionalEb5 = eb5 * sign;
      const directionalEb1h = eb1h * sign;
      const directionalEb4h = eb4h * sign;
      const directionalRsi = decision.side === 'SHORT' ? 100 - rsi5 : rsi5;
      const directionalRsi15 = decision.side === 'SHORT' ? 100 - rsi15 : rsi15;
      const macroAlive = directionalOi4h >= 15 &&
        (directionalEb1h > 0 || directionalEb4h >= 8 || hasNullExp);
      const distributionTrap = (decision.side === 'LONG')
        ? ((lsr5 >= 2.15 && directionalOi <= 0 && directionalEb5 <= 0) ||
          (!macroAlive && lsr5 >= 1.85 && directionalOi <= 0))
        : ((lsr5 <= 0.75 && directionalOi <= 0 && directionalEb5 <= 0) ||
          (!macroAlive && lsr5 <= 1.05 && directionalOi <= 0));
      const fallingKnife = !macroAlive && directionalOi4h <= -5 &&
        directionalOi <= 0 && directionalEb5 <= 0;
      const climaxTrap = (directionalRsi >= 78 && directionalRsi15 >= 76) ||
        (directionalOi > 0 && (decision.side === 'LONG' ? funding >= 0.00045 : funding <= -0.00045));
      if (distributionTrap || fallingKnife || climaxTrap) {
        noteSkip({
          symbol: sym, side: decision.side, stage: 'PAPER_FUNNEL', verdict: 'SKIPPED',
          reason: distributionTrap ? 'armadilha_distribuicao_' + decision.side :
            fallingKnife ? 'macro_falling_knife_' + decision.side : 'climax_rsi_funding_' + decision.side
        }, (c.__panelRank || 99) <= 15);
        return false;
      }
      return true;
    });
    options.sort((a, b) => {
      if ((a.bucketState === 'TRIGGERED') !== (b.bucketState === 'TRIGGERED')) return a.bucketState === 'TRIGGERED' ? -1 : 1;
      const aRank = (a.bucket === 'E3_NEW_OPPORTUNITY' ? 3 : a.bucket === 'E2_PULLBACK' ? 2 : 1) +
        Math.min(20, Math.abs(oiEff) * 1.2) + Math.min(14, hft.tpsRatio * 3);
      const bRank = (b.bucket === 'E3_NEW_OPPORTUNITY' ? 3 : b.bucket === 'E2_PULLBACK' ? 2 : 1) +
        Math.min(20, Math.abs(oiEff) * 1.2) + Math.min(14, hft.tpsRatio * 3);
      return bRank - aRank;
    });
    const chosen = options[0];
    if (!chosen) {
      noteSkip({
        symbol: sym, stage: 'PAPER_GAVETAS', verdict: 'SKIPPED',
        reason: `sem_gaveta_E1_E2_E3(LSR_${lsr5.toFixed(2)}_OI_${oiEff.toFixed(2)}_EB_${eb5.toFixed(1)})`
      }, (c.__panelRank || 99) <= 15);
      continue;
    }
    const chosenRsi = chosen.side === 'SHORT' ? 100 - rsi5 : rsi5;
    const chosenChange = chosen.side === 'SHORT' ? -chg1d : chg1d;
    if (!chosen.hasSolidCause && chosen.bucket === 'E1_WAVE_START' && (chosenRsi > 71 || chosenChange >= 28)) {
      noteSkip({
        symbol: sym, stage: 'PAPER_GAVETAS', verdict: 'SKIPPED', reason: 'E1_sem_causa_solida_com_exaustao'
      }, (c.__panelRank || 99) <= 15);
      continue;
    }

    const nativeBonus = Number(c.__panelRank || 99) <= 15 ? Math.max(2, 16 - Number(c.__panelRank || 99)) : 0;
    const inC3 = Boolean(c3Set && c3Set.has(sym));
    const hftScore = Math.min(28,
      (hft.tpsRatio >= 3.0 ? 18 : hft.tpsRatio >= 2.0 ? 15 : hft.tpsRatio >= 1.4 ? 12 : 8) +
      (hft.maxTl >= 2 ? 9 : hft.maxTl === 1 ? 6 : (hft.trMin1 >= 1200 ? 8 : (hft.trMin1 >= 700 ? 5 : 2)))
    );
    const oiDirectional = chosen.side === 'SHORT' ? -oiEff : oiEff;
    const oi4Directional = chosen.side === 'SHORT' ? -oiTr4h : oiTr4h;
    const ebDirectional = chosen.side === 'SHORT' ? -eb5 : eb5;
    const scOi = chosen.bucketState === 'TRIGGERED'
      ? Math.min(28, (oiDirectional >= 5 ? 20 : oiDirectional >= 2 ? 17 : 13) + (oi4Directional >= 15 ? 8 : (oi4Directional >= 3 ? 5 : 0)))
      : Math.min(24, (oiDirectional > 0 ? 14 : 6) + (oi4Directional >= 50 ? 10 : (oi4Directional >= 15 ? 7 : 3)));
    const scBtc = chosen.bucketState === 'TRIGGERED'
      ? Math.min(24, (ebDirectional >= 8 || hasNullExp ? 14 : ebDirectional >= 2 ? 11 : 8) + (oi4Directional >= 30 ? 6 : 0) + (Math.abs(eb4h) > 0 ? 4 : 0))
      : Math.min(22, (Math.abs(eb15) > 0 ? 8 : 3) + (Math.abs(eb1h) >= 3 ? 7 : 5) + (Math.abs(eb4h) >= 20 ? 7 : 3));
    const mtfCauseBonus = Math.min(18,
      (accum.r4h >= 3 ? 12 : 0) + (accum.r1h >= 3 ? 10 : 0) + (accum.r15 >= 3 ? 9 : 0) +
      (!accum.hasHtfAccum && accum.r5 >= 4 ? 6 : 0) + (chosen.hadFirstShot && accum.hasHtfAccum ? 4 : 0)
    );
    const lsrSqueezeActive = chosen.lsrSqueeze;
    const triadScore = hftScore + scOi + scBtc;
    const classic4P = Math.round(
      Math.min(25, (oiDirectional > 0.3 ? 16 : oiDirectional > 0 ? 10 : 3) + (oiDirectional > 2 ? 6 : 0) + (oi4Directional > 2 ? 3 : 0)) +
      Math.min(25, (lsrSqueezeActive ? 16 : 3) + (Math.abs(lsrTr5) > 2.5 ? 6 : 0) + (Math.abs(lsr5 - 1.0) < 0.35 ? 3 : 0)) +
      Math.min(25, (hft.maxTl >= 2 ? 12 : (hft.maxTl >= 1 ? 7 : (hft.trMin1 >= 1000 ? 8 : 0))) + (hft.tpsRatio >= 1.8 ? 10 : (hft.tpsRatio >= 1.3 ? 6 : 2)) + (accum.maxRng >= 4 ? 3 : 0)) +
      Math.min(25, (Math.abs(exp5) > 0 ? 10 : 0) + (Math.abs(eb5) > 0 ? 10 : 0) + (Math.abs(eb1h) > 0 || oi4Directional >= 30 ? 5 : 0))
    );
    const stateBonus = chosen.bucketState === 'TRIGGERED' ? 8 : 0;
    const extraAlphaC3 = (alphaInfo.isAlpha ? (alphaInfo.isPerpOnly ? 5 : 3) : 0) + (inC3 ? 5 : 2);
    const ensembleScore = Math.round(Math.max(
      triadScore + mtfCauseBonus * 0.72 + (lsrSqueezeActive ? 6 : 2),
      classic4P * 0.90 + mtfCauseBonus * 0.55
    ) + stateBonus + extraAlphaC3);
    const sideOffset = chosen.side === 'SHORT' ? 1 : 0;
    const rank = ensembleScore + (chosen.bucketState === 'TRIGGERED' ? 18 : 0) +
      (accum.hasHtfAccum ? 8 : 0) + (alphaInfo.isAlpha ? 9 : 0) + (inC3 ? 6 : 0) +
      (nativeBonus * 0.25) + (top3Set.has(sym) ? 8 : 0) + (hasSecondChance ? 20 : 0) - sideOffset;
    pool.push({ sym, preferredSide: chosen.side, forcedBucket: null, rank: Math.round(rank) });
  }

  pool.sort((a, b) => b.rank - a.rank);
  const candidateCap = Math.max(4, Number(cfg.engineMaxCandidates) || 14);
  const chosenCandidates = pool.slice(0, candidateCap);
  for (const [offset, cut] of pool.slice(candidateCap).entries()) {
    noteSkip({
      symbol: cut.sym, side: cut.preferredSide, stage: 'SHORTLIST_CAP', verdict: 'SKIPPED',
      reason: `fora_da_fila_de_processamento_${candidateCap}(rank_${cut.rank})`
    }, offset < 8);
  }
  return {
    symbols: chosenCandidates.map((x) => x.sym),
    preferredSideBySym: Object.fromEntries(chosenCandidates.map((x) => [x.sym, x.preferredSide])),
    forcedBucketBySym: {},
    syntheticCoinsBySym: {},
    skippedDiagnostics,
    coverageDiagnostics
  };
}

function selectAltRootShortlist(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set = null) {
  return selectBidirectionalShortlistWithDiagnostics(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set).symbols;
}

/* =========================================================================
 * 5. KLINES MULTI-TF RESILIENTES (5 FONTES: FAPI + VISION + BYBIT + OKX + GATE)
 * ========================================================================= */
function dedupeCandlesAsc(list) {
  const map = new Map();
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b && Number.isFinite(b.time) && b.time > 0 && Number.isFinite(b.close) && b.close > 0) {
      map.set(b.time, b);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

function estimateBarBuyVol(o, h, l, c, v) {
  const span = h - l;
  const frac = span > 0 ? Math.max(0.24, Math.min(0.76, (c - l) / span)) : (c >= o ? 0.55 : 0.45);
  return v * frac;
}

const PAPER_ENTRY_SECONDS = Object.freeze({'1m':60,'5m':300,'15m':900});

// Current candle supplies only the mark. All 25 structural candles must be
// contiguous official closes, with an observation made after actual close.
function paperKlineCoverage(rows, sym, tf, nowMs) {
  const step = PAPER_ENTRY_SECONDS[tf];
  if (!step || !Array.isArray(rows)) return 'UNSUPPORTED_ENTRY_TF';
  const stepMs = step * 1000;
  const open = Math.floor(nowMs / stepMs) * stepMs;
  const valid = (row, expectedMs) => row?.marketSource === 'BINANCE_USDM' &&
    row.marketSymbol === sym && row.marketTf === tf && row.time === expectedMs / 1000 &&
    row.marketOpenTimeMs === expectedMs && row.marketCloseTimeMs === expectedMs + stepMs - 1 &&
    Number.isSafeInteger(row.marketObservedAtMs) && row.marketObservedAtMs <= nowMs &&
    [row.open,row.high,row.low,row.close].every(x => Number.isFinite(x) && x > 0) &&
    row.low <= Math.min(row.open,row.close) && row.high >= Math.max(row.open,row.close);
  const live = rows.at(-1);
  if (!valid(live,open) || live.marketObservedAtMs < open ||
      nowMs - live.marketObservedAtMs > (tf === '1m' ? 14000 : 38000)) return 'USD_M_MARK_NOT_CURRENT';
  const closed = rows.slice(-26,-1);
  if (closed.length !== 25 || !closed.every((row,i) => valid(row,open-(25-i)*stepMs) &&
      row.marketObservedAtMs > row.marketCloseTimeMs)) return 'USD_M_CONTIGUOUS_CLOSES_MISSING';
  return rows.length >= 40 ? null : 'USD_M_WARMUP_INCOMPLETE';
}

function readOriginalPaperStream(stream, sym, tf, nowMs = Date.now()) {
  const rows=stream.window(sym,tf,240,nowMs);
  const coverage=paperKlineCoverage(rows,sym,tf,nowMs);
  const failure=coverage || (rows.length<45?'USD_M_WARMUP_INCOMPLETE':null);
  const history=rows.slice(0,-1);
  const historicalRest=history.filter(row=>row.marketTransport==='BINANCE_USDM_PUBLIC_REST').length;
  const historicalRecorder=history.filter(row=>row.marketTransport==='BINANCE_USDM_RECORDER_WS').length;
  const reconstructed=history.filter(row=>row.marketTransport==='BINANCE_USDM_FINAL_1M_AGGREGATE'||row.marketTransport==='BINANCE_USDM_FINAL_5M_AGGREGATE').length;
  return {rows,audit:{source:rows.length?(historicalRest||historicalRecorder||reconstructed?'RECOVERED_USD_M_CLOSED_WINDOW':'DIRECT_USD_M_WEBSOCKET'):null,
    failure,repair:null,contextMarket:rows.length?'BINANCE_USDM':null,historicalRest,historicalRecorder,reconstructed,
    closedCandles:Math.max(0,rows.length-1),requiredClosedCandles:44,mode:'WEBSOCKET_ONLY'}};
}

async function fetchPaperEntryKlines(sym, tf, limit, repairBudget) {
  const at=Date.now();
  const streamed=paperUsdmStream?.window(sym,tf,limit,at);
  if(streamed?.length&&!paperKlineCoverage(streamed,sym,tf,at)){
    return {rows:streamed,audit:{source:'DIRECT_USD_M_WEBSOCKET',failure:null,repair:null,contextMarket:'BINANCE_USDM'}};
  }

  const entry = { source:null, failure:null, repair:null, repairBudget };
  const rows = await fetchKlinesResilient(sym, tf, limit, entry);
  const {source,failure,repair} = entry;
  return { rows, audit:{source,failure,repair,contextMarket:rows.at(-1)?.marketSource || null} };
}

async function fetchKlinesResilient(sym, tf = '15m', limit = 360, paperEntry = null, {sameCandleCache=false}={}) {
  const requestedAt=Date.now();
  const cleanSym = String(sym || '').toUpperCase();
  const ttlMs = tf === '1m' ? 14000 : 38000;
  const cacheMap = paperEntry ? PAPER_KLINE_CACHE : tf === '1m' ? KLINE_1M_CACHE : KLINE_CACHE;
  const cacheKey = `${cleanSym}:${tf}:${limit}`;
  const hit = cacheMap.get(cacheKey);
  if (hit && (requestedAt-hit.ts) < ttlMs && (!sameCandleCache||samePaperMacroCandle(tf,hit.requestedAt,requestedAt)) &&
      (!paperEntry || !paperKlineCoverage(hit.rows,cleanSym,tf,requestedAt))) {
    if (paperEntry) Object.assign(paperEntry,hit.paperAudit);
    return hit.rows;
  }

  const parseBin = (arr, mult, perp, receivedAt) => dedupeCandlesAsc(arr.map((k) => {
    const o = parseFloat(k[1]) * mult, h = parseFloat(k[2]) * mult, l = parseFloat(k[3]) * mult, c = parseFloat(k[4]) * mult;
    const vCoin = (parseFloat(k[5]) || 0) / mult, qv = parseFloat(k[7]) || (vCoin * c), trades = Number(k[8]) || 0;
    const rawTaker = LiquidityWatch.observedBuy(k, perp);
    const tbCoin = (parseFloat(k[9]) || 0) / mult, tbQuote = parseFloat(k[10]) || (tbCoin * c);
    return {
      time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c,
      marketSource: perp ? 'BINANCE_USDM' : 'BINANCE_SPOT', marketSymbol:cleanSym, marketTf:tf,
      marketOpenTimeMs: perp ? Number(k[0]) : null,
      marketCloseTimeMs: perp ? Number(k[6]) : null,
      marketObservedAtMs: perp ? receivedAt : null,
      observedBuyQuote: perp ? LiquidityWatch.observedPerpBar(k, receivedAt)?.observedBuyQuote ?? null : null,
      observedTrades: perp ? CACHED_SANDBOX?.EncryptosPhasesF1F6?.evidenceTradesFromBinance?.(k, receivedAt) ?? null : null,
      volume: qv > 0 ? qv : vCoin * c, rawVolCoin: vCoin, quoteVolume: qv, trades,
      takerBuyVol: rawTaker ?? (qv > 0 ? (tbQuote > 0 ? tbQuote : estimateBarBuyVol(o, h, l, c, qv)) : (tbCoin > 0 ? tbCoin * c : estimateBarBuyVol(o, h, l, c, vCoin * c)))
    };
  }));

  const tryUrl = async (url, mult = 1, minRows = 15) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return [];
      const arr = await r.json();
      return (Array.isArray(arr) && arr.length >= minRows) ? parseBin(arr, mult, url === fapiUrl, Date.now()) : [];
    } catch (_) {
      return [];
    }
  };

  const minNeed = Math.min(limit, tf === '1m' ? 2 : 25);
  const isPerpFirst = ALPHA_REGISTRY.perpOnlySyms.has(cleanSym) || cleanSym !== 'BTCUSDT';
  const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;
  const spotUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;

  let rows;
  if (paperEntry) {
    async function official(url, timeoutMs) {
      try {
        const response = await fetch(url,{signal:AbortSignal.timeout(timeoutMs)});
        if (!response.ok) {
          if ([418,429,451].includes(response.status)) {
            const now = Date.now();
            const rawRetry = response.headers?.get?.('retry-after') || '';
            const retryMs = /^\d+$/.test(rawRetry) ? Number(rawRetry)*1000 : Date.parse(rawRetry)-now;
            paperKlineHostBackoff = {
              untilMs:Math.max(paperKlineHostBackoff.untilMs,now+Math.max(180000,Number.isFinite(retryMs)?retryMs:0)),
              failure:'USD_M_HTTP_'+response.status
            };
          }
          return {rows:[], failure:'USD_M_HTTP_'+response.status};
        }
        const data = await response.json();
        const unique = Array.isArray(data) && data.every(row=>Array.isArray(row) && Number.isSafeInteger(Number(row[0]))) &&
          new Set(data.map(row=>Number(row[0]))).size === data.length;
        return unique ? {rows:parseBin(data,1,true,Date.now()), failure:null}
          : {rows:[], failure:'USD_M_INVALID_PAYLOAD'};
      } catch (_) { return {rows:[], failure:'USD_M_FETCH_UNAVAILABLE'}; }
    }
    const primaryBackoff = Date.now() < paperKlineHostBackoff.untilMs;
    const primary = primaryBackoff ? {rows:[],failure:paperKlineHostBackoff.failure} : await official(fapiUrl,6000);
    if (primaryBackoff) paperEntry.repair = 'USD_M_PRIMARY_BACKOFF';
    rows = primary.rows;
    paperEntry.failure = primary.failure || paperKlineCoverage(rows,cleanSym,tf,Date.now());
    if (!paperEntry.failure) paperEntry.source = 'DIRECT_USD_M';
    // One bounded repair only when the same contract already supplied a current
    // mark but the recent official closed history was incomplete. The separate
    // query ends at the last close; never include Spot or an invented live bar.
    const canRepair = ['USD_M_CONTIGUOUS_CLOSES_MISSING','USD_M_WARMUP_INCOMPLETE'].includes(paperEntry.failure);
    const repairBudget = paperEntry.repairBudget;
    if (canRepair && repairBudget?.remaining > 0 && Date.now() >= paperKlineHostBackoff.untilMs) {
      repairBudget.remaining--;
      const live = rows.at(-1);
      const rebuilt = await official(fapiUrl+'&endTime='+(live.marketOpenTimeMs-1),3000);
      const closed = rebuilt.rows.filter(row=>row.marketOpenTimeMs < live.marketOpenTimeMs);
      const candidate = [...closed,live];
      paperEntry.repair = rebuilt.failure || paperKlineCoverage(candidate,cleanSym,tf,Date.now());
      if (!paperEntry.repair) {
        rows = candidate;
        paperEntry.source = 'RECOVERED_USD_M_CLOSED_WINDOW';
        paperEntry.failure = null;
        paperEntry.repair = 'RECOVERED';
      }
    } else if (canRepair) {
      paperEntry.repair = Date.now() < paperKlineHostBackoff.untilMs ? 'USD_M_REPAIR_BACKOFF' : 'USD_M_REPAIR_BUDGET';
    }
    // A refused USD-M feed is not an E1/E2/E3 verdict. Do not fetch a
    // different market solely to populate an unusable execution audit.
    if (paperEntry.failure === 'USD_M_HTTP_451' || paperEntry.repair === 'USD_M_HTTP_451') {
      paperEntry.failure = 'USD_M_HTTP_451';
      return [];
    }
    if (!paperEntry.source && rows.length < 40) {
      const contextHit = PAPER_KLINE_CONTEXT_CACHE.get(cacheKey);
      const contextAge = Date.now() - Number(contextHit?.ts);
      if (contextAge>=0 && contextAge<ttlMs) return contextHit.rows;
      const contextual = await tryUrl(spotUrl,1,minNeed);
      if (contextual.length > rows.length) rows = contextual;
    }
  } else {
    rows = await tryUrl(isPerpFirst ? fapiUrl : spotUrl, 1, minNeed);
    if (rows.length < minNeed) rows = await tryUrl(isPerpFirst ? spotUrl : fapiUrl, 1, minNeed);
  }

  if (rows.length < minNeed && BYBIT_INTERVAL_MAP[tf]) {
    try {
      const r = await fetch(
        `https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(cleanSym)}&interval=${BYBIT_INTERVAL_MAP[tf]}&limit=${Math.min(limit, 360)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (r.ok) {
        const d = await r.json();
        const list = d?.result?.list;
        if (Array.isArray(list) && list.length >= minNeed) {
          rows = dedupeCandlesAsc(list.map((k) => {
            const o = parseFloat(k[1]), h = parseFloat(k[2]), l = parseFloat(k[3]), c = parseFloat(k[4]);
            const vCoin = parseFloat(k[5]) || 0;
            const qv = parseFloat(k[6]) || (vCoin * c) || 1;
            return {
              time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c,
              volume: qv, rawVolCoin: vCoin, quoteVolume: qv, trades: 120,
              takerBuyVol: estimateBarBuyVol(o, h, l, c, qv)
            };
          }));
        }
      }
    } catch (_) {}
  }

  if (rows.length < minNeed) {
    try {
      const base = cleanSym.replace(/^1000+/, '').replace(/USDT$/, '');
      const r = await fetch(
        `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(base)}-USDT-SWAP&bar=${OKX_INTERVAL_MAP[tf] || '15m'}&limit=${Math.min(limit, 240)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length >= minNeed) {
          rows = dedupeCandlesAsc(d.data.map((k) => {
            const o = parseFloat(k[1]), h = parseFloat(k[2]), l = parseFloat(k[3]), c = parseFloat(k[4]);
            const v = parseFloat(k[7]) || ((parseFloat(k[5]) || 1) * c);
            return {
              time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c,
              volume: v, quoteVolume: v, trades: 100,
              takerBuyVol: estimateBarBuyVol(o, h, l, c, v)
            };
          }));
        }
      }
    } catch (_) {}
  }

  if (rows.length < minNeed && GATE_INTERVAL_MAP[tf]) {
    try {
      const base = cleanSym.replace(/USDT$/, '');
      const r = await fetch(
        `https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=${encodeURIComponent(base)}_USDT&interval=${GATE_INTERVAL_MAP[tf]}&limit=${Math.min(limit, 240)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (r.ok) {
        const list = await r.json();
        if (Array.isArray(list) && list.length >= minNeed) {
          rows = dedupeCandlesAsc(list.map((k) => {
            const o = parseFloat(k.o), h = parseFloat(k.h), l = parseFloat(k.l), c = parseFloat(k.c);
            const qv = parseFloat(k.sum) || ((parseFloat(k.v) || 1) * c);
            return {
              time: Math.floor(Number(k.t)), open: o, high: h, low: l, close: c,
              volume: qv, quoteVolume: qv, trades: 100,
              takerBuyVol: estimateBarBuyVol(o, h, l, c, qv)
            };
          }));
        }
      }
    } catch (_) {}
  }

  if (rows.length >= minNeed && (!paperEntry || paperEntry.source)) {
    cacheMap.set(cacheKey, { ts: Date.now(), requestedAt, rows,
      paperAudit:paperEntry ? {source:paperEntry.source,failure:paperEntry.failure,repair:paperEntry.repair} : null });
    if (cacheMap.size > 140) cacheMap.delete(cacheMap.keys().next().value);
  }
  if (paperEntry && !paperEntry.source && rows.length >= minNeed && rows.every(b=>b.marketSource!=='BINANCE_USDM')) {
    PAPER_KLINE_CONTEXT_CACHE.set(cacheKey,{ts:Date.now(),rows});
    if (PAPER_KLINE_CONTEXT_CACHE.size>140) PAPER_KLINE_CONTEXT_CACHE.delete(PAPER_KLINE_CONTEXT_CACHE.keys().next().value);
  }
  return rows;
}

async function fetchRecent1mExtremes(sym, openedSec) {
  const kl1m = await fetchKlinesResilient(sym, '1m', 15);
  if (!kl1m.length) return { livePrice: 0, highSinceEntry: 0, lowSinceEntry: 0 };
  const livePrice = kl1m[kl1m.length - 1].close;
  const cutoffSec = Math.max(0, (Number(openedSec) || 0) - 45);
  const valid = kl1m.filter((b) => b.time >= cutoffSec);
  const slice = valid.length ? valid : [kl1m[kl1m.length - 1]];
  return {
    livePrice,
    highSinceEntry: Math.max(...slice.map((b) => b.high)),
    lowSinceEntry: Math.min(...slice.map((b) => b.low))
  };
}

function calcClosedBarAnalytics(candles) {
  if (!Array.isArray(candles) || candles.length < 24) {
    return {
      median20: 0, ema9: 0, ema21: 0, ema29: 0, ema50: 0, distEma29Pct: 0, shelfLow6: 0, shelfHigh6: 0,
      boxLow12: 0, boxHigh12: 0, sup24: 0, res24: 0, atr14: 0, atrPct: 1.1, chartRangeLvl: 2,
      aboveMedian20: true, belowMedian20: true,
      takerRatioLong: 1.15, takerRatioShort: 1.15, closedBarTakerLong: 1.15, closedBarTakerShort: 1.15,
      closedBarBull: true, closedBarBear: false, upperWickPct: 0, lowerWickPct: 0
    };
  }
  const closedIdx = candles.length - 2;
  const bar = candles[closedIdx];
  const liveBar = candles[candles.length - 1];
  const curPx = liveBar.close;
  const closes = candles.map((c) => c.close);
  const ema9 = calcEmaSeries(closes, 9)[closedIdx] || bar.close;
  const ema21 = calcEmaSeries(closes, 21)[closedIdx] || bar.close;
  const ema29 = calcEmaSeries(closes, 29)[closedIdx] || bar.close;
  const ema50 = calcEmaSeries(closes, 50)[closedIdx] || bar.close;
  const distEma29Pct = ema29 > 0 ? Number((((curPx - ema29) / ema29) * 100).toFixed(2)) : 0;
  const atr14 = calcAtr14Value(candles, closedIdx);
  const atrPct = bar.close > 0 ? Number(((atr14 / bar.close) * 100).toFixed(3)) : 1.1;

  const win6 = candles.slice(Math.max(0, closedIdx - 5), closedIdx + 1);
  const shelfLow6 = Math.min(...win6.map((c) => c.low));
  const shelfHigh6 = Math.max(...win6.map((c) => c.high));

  const prev12 = candles.slice(Math.max(0, closedIdx - 12), closedIdx);
  const boxLow12 = prev12.length ? Math.min(...prev12.map((c) => c.low)) : shelfLow6;
  const boxHigh12 = prev12.length ? Math.max(...prev12.map((c) => c.high)) : shelfHigh6;

  const win20 = candles.slice(closedIdx - 19, closedIdx + 1);
  const sortedCloses = win20.map((c) => c.close).sort((a, b) => a - b);
  const median20 = (sortedCloses[9] + sortedCloses[10]) * 0.5;
  const win24 = candles.slice(Math.max(0, closedIdx - 23), closedIdx + 1);
  const res24 = Math.max(...win24.map((c) => c.high));
  const sup24 = Math.min(...win24.map((c) => c.low));

  const compRatio = (boxHigh12 - boxLow12) / Math.max(1e-9, res24 - sup24);
  const chartRangeLvl = compRatio <= 0.28 ? 5 : compRatio <= 0.38 ? 4 : compRatio <= 0.50 ? 3 : 2;

  const cbBuy = Math.max(0, Math.min(bar.volume, (Number.isFinite(bar.takerBuyVol) ? bar.takerBuyVol : bar.volume * 0.5)));
  const cbSell = Math.max(1e-9, bar.volume - cbBuy);
  const closedBarTakerLong = Number((cbBuy / cbSell).toFixed(2));
  const closedBarTakerShort = Number((cbSell / Math.max(1e-9, cbBuy)).toFixed(2));
  const span = Math.max(1e-12, bar.high - bar.low);

  return {
    closedBar: bar, liveBar, median20, ema9, ema21, ema29, ema50, distEma29Pct,
    shelfLow6, shelfHigh6, boxLow12, boxHigh12, res24, sup24, atr14, atrPct, chartRangeLvl,
    aboveMedian20: bar.close >= median20 || curPx >= median20 * 1.001,
    belowMedian20: bar.close <= median20 || curPx <= median20 * 0.999,
    takerRatioLong: closedBarTakerLong,
    takerRatioShort: closedBarTakerShort,
    closedBarTakerLong,
    closedBarTakerShort,
    closedBarBull: bar.close > bar.open,
    closedBarBear: bar.close < bar.open,
    upperWickPct: Number((((bar.high - Math.max(bar.open, bar.close)) / span) * 100).toFixed(1)),
    lowerWickPct: Number((((Math.min(bar.open, bar.close) - bar.low) / span) * 100).toFixed(1))
  };
}

/* =========================================================================
 * 6. ROTEADOR DAS 3 ESTRATÉGIAS (E1 / E2 / E3) + REGIME BTC + SUB-BOTS G1–G8
 * ========================================================================= */
function resolvePhaseGate({ highestPhase, minPhase }) {
  const phaseNumber = Number(highestPhase);
  const actual = Number.isFinite(phaseNumber) && phaseNumber >= 1 && phaseNumber <= 6 ? Math.floor(phaseNumber) : 0;
  const requested = String(minPhase || 'F2').toUpperCase();
  const required = requested === 'ANY' ? 0 : (Number((requested.match(/^F([1-6])$/) || [])[1]) || 2);
  const phaseAvailable = actual > 0;
  return {
    // Match Paper Bot guardrails: unavailable phase is not treated as a failing phase.
    approved: !phaseAvailable || required === 0 || actual >= required,
    checked: phaseAvailable && required > 0,
    actual: actual ? 'F' + actual : 'F0',
    required: required ? 'F' + required : 'ANY',
    actualRank: actual,
    requiredRank: required
  };
}

function resolveMedian20Gate({ requireMedian20, tradesMedianRatio }) {
  if (requireMedian20 !== true) return { approved: true, ratio: Number.isFinite(Number(tradesMedianRatio)) ? Number(tradesMedianRatio) : null };
  const ratio = Number(tradesMedianRatio);
  return { approved: Number.isFinite(ratio) && ratio > 1, ratio: Number.isFinite(ratio) ? ratio : null };
}

function resolveDirectionalOiTrend(side, oiTrend) {
  const value = Number(oiTrend);
  if (!Number.isFinite(value)) return null;
  return String(side || 'LONG').toUpperCase() === 'SHORT' ? -value : value;
}

function resolveDeskMetricGate(value, minimum) {
  const observed = Number(value);
  const floor = Number(minimum);
  if (!Number.isFinite(observed) || !Number.isFinite(floor) || floor <= 0) {
    return { approved: true, observed: Number.isFinite(observed) ? observed : null, minimum: Number.isFinite(floor) ? floor : null, checked: false };
  }
  return { approved: observed >= floor, observed, minimum: floor, checked: true };
}

function resolveOosApproval({ isRootEntry, totalExec, minBacktestTrades, oosNetPct, requireOosPositive }) {
  if (isRootEntry) return true;
  const sampleReady = Number(totalExec) >= Math.max(1, Number(minBacktestTrades) || 20);
  if (!sampleReady) return false;
  return requireOosPositive === false || Number(oosNetPct) > 0;
}

function resolvePillarAgentVote(pillar) {
  if (!pillar || typeof pillar.ok !== 'boolean') return 'WAIT';
  return pillar.ok ? 'OK' : 'VETO';
}

function resolveA12AgentState({
  score, scoreThreshold, oosApproved, oosNetPct, backtestTrades,
  mlProb, mlMinProb, mlApproved, isRootEntry
}) {
  const scoreValue = Number(score);
  const scoreFloor = Number(scoreThreshold);
  const scorePass = Boolean(isRootEntry) ||
    (Number.isFinite(scoreValue) && Number.isFinite(scoreFloor) && scoreValue >= scoreFloor);
  const oosPass = Boolean(oosApproved);
  const mlPass = Boolean(mlApproved);
  const vote = scorePass && oosPass && mlPass ? 'OK' : 'VETO';
  const scoreLabel = Boolean(isRootEntry)
    ? 'Score ' + (Number.isFinite(scoreValue) ? scoreValue : '—') + ' (raiz)'
    : 'Score ' + (Number.isFinite(scoreValue) ? scoreValue : '—') + '/' + (Number.isFinite(scoreFloor) ? scoreFloor : '—');
  const oosValue = Number(oosNetPct);
  const tradesValue = Number(backtestTrades);
  const mlValue = Number(mlProb);
  const mlFloor = Number(mlMinProb);
  const oosLabel = 'OOS ' + (Number.isFinite(oosValue) ? (oosValue > 0 ? '+' : '') + oosValue.toFixed(1) + '%' : '—') +
    ' (' + (Number.isFinite(tradesValue) ? tradesValue : '—') + 't)';
  const mlLabel = 'ML ' + (Number.isFinite(mlValue) ? mlValue.toFixed(0) : '—') + '%/' +
    (Number.isFinite(mlFloor) ? mlFloor.toFixed(0) : '—') + '%';
  return { vote, scorePass, oosPass, mlPass, detail: scoreLabel + ' · ' + oosLabel + ' · ' + mlLabel };
}

function classifyAndRouteStrategy(input) {
  const {
    side, curPrice, barInfo, accum, oiEff, oi5m, oiTr4h, oiAvailable,
    lsr5, lsrAvailable, lsrTr5, lsrTr4h, rsi5, isFreshLtb,
    forcedBucket, hft, expBtc, expBtc1h, expBtc15, expBtc4h, expBtc1d,
    exp5, exp1, chg1d, trades1D, hasNullExp, fundingRate, macroPermission,
    minOiTrend, minTakerRatio, fClosed, fLive, liveContinuation, liveRejected,
    isBinanceAlpha, preferredEngineKey, session
  } = input;
  const isLong = String(side || 'LONG').toUpperCase() !== 'SHORT';
  const normalizedSide = isLong ? 'LONG' : 'SHORT';
  const sign = isLong ? 1 : -1;
  const effRange = Math.max(accum.maxRng || 0, barInfo.chartRangeLvl || 2);
  const macroRange = Number(accum.macroRange || Math.max(accum.r1h || 0, accum.r4h || 0, accum.r1d || 0));
  const distBaseAtr = barInfo.atr14 > 0
    ? Number(Math.max(0, isLong ? (curPrice - barInfo.boxLow12) / barInfo.atr14 : (barInfo.boxHigh12 - curPrice) / barInfo.atr14).toFixed(2))
    : 99;
  const boxWidth = Math.max(1e-9, barInfo.boxHigh12 - barInfo.boxLow12);
  const boxPosFrac = Number(((curPrice - barInfo.boxLow12) / boxWidth).toFixed(3));
  const directionalOi = resolveDirectionalOiTrend(normalizedSide, oiEff);
  const directionalTaker = Number(isLong ? barInfo.closedBarTakerLong : barInfo.closedBarTakerShort);
  const sweepDetected = isLong
    ? (barInfo.closedBar.low < barInfo.boxLow12 * 0.9995 && barInfo.closedBar.close > barInfo.boxLow12)
    : (barInfo.closedBar.high > barInfo.boxHigh12 * 1.0005 && barInfo.closedBar.close < barInfo.boxHigh12);
  const boxBreakDetected = isLong
    ? (Math.max(accum.r15 || 0, accum.r1h || 0) >= 3 && barInfo.closedBar.close > barInfo.boxHigh12)
    : (Math.max(accum.r15 || 0, accum.r1h || 0) >= 3 && barInfo.closedBar.close < barInfo.boxLow12);
  const rootPillars = [
    { id: 'OI', ok: Boolean(oiAvailable) && Number.isFinite(directionalOi) && directionalOi >= Math.max(0.35, Number(minOiTrend) || 0.35), detail: 'OI direcional ' + (Number.isFinite(directionalOi) ? directionalOi.toFixed(2) : 'indisponível') },
    { id: 'LSR', ok: Boolean(lsrAvailable) && (isLong ? Number(lsr5) <= 1.15 || Number(lsrTr5) < -0.5 : Number(lsr5) >= 1.85 || Number(lsrTr5) > 0.5), detail: 'LSR ' + Number(lsr5 || 0).toFixed(2) },
    { id: 'LIQ_FUNDING', ok: fundingRate !== null && fundingRate !== undefined && Number.isFinite(Number(fundingRate)) && (isLong ? Number(fundingRate) < 0.00045 : Number(fundingRate) > -0.00045), detail: 'Funding ' + (fundingRate == null ? 'indisponível' : (Number(fundingRate) * 100).toFixed(3) + '%') },
    { id: 'EXP_BTC', ok: (isLong ? Number(expBtc) > 0 || Number(expBtc1h) > 0 : Number(expBtc) < 0 || Number(expBtc1h) < 0), detail: 'EXP BTC 5m ' + Number(expBtc || 0).toFixed(2) + ' · 1h ' + Number(expBtc1h || 0).toFixed(2) },
    { id: 'ABSORPTION', ok: sweepDetected || Boolean(isFreshLtb) || (isLong ? Number(barInfo.lowerWickPct) >= 42 || (barInfo.closedBarBull && directionalTaker >= Number(minTakerRatio || 1.05)) : Number(barInfo.upperWickPct) >= 42 || (barInfo.closedBarBear && directionalTaker >= Number(minTakerRatio || 1.05))), detail: 'Sweep/Wick · Taker ' + (Number.isFinite(directionalTaker) ? directionalTaker.toFixed(2) : '—') }
  ];
  const rootFivePillarsApproved = rootPillars.every((pillar) => pillar.ok);
  const bucketDecision = SharedE123Decision.classifyBucket({
    side: normalizedSide,
    hasNullExp: Boolean(hasNullExp),
    oiEff, oiTr4h, lsr5, lsrTr5, lsrTr4h,
    eb5: expBtc, eb15: expBtc15, eb1h: expBtc1h, eb4h: expBtc4h, eb1d: expBtc1d,
    exp5, exp1, rsi5, chg1d, trades1D,
    accum, hft,
    session: session || {}
  });
  let bucket = bucketDecision.bucket;
  let bucketState = bucketDecision.bucketState;
  if (forcedBucket && input.requirePaperTrigger!==true) {
    const forced = String(forcedBucket).toUpperCase();
    const forcedMap = { E1: 'E1_WAVE_START', E2: 'E2_PULLBACK', E3: 'E3_NEW_OPPORTUNITY' };
    if (forcedMap[forced]) {
      bucket = forcedMap[forced];
      bucketState = bucketState || 'TRIGGERED';
    }
  }

  const requirePaperTrigger=input.requirePaperTrigger===true;
  const scoutedBucket=bucket;
  if(requirePaperTrigger)bucket=SharedE123Decision.resolvePaperTriggerBucket({
    bucket,bucketState,evidence:input.paperEvidence,accum,hasNullExp:Boolean(hasNullExp)
  });
  let paperTrigger=requirePaperTrigger?SharedE123Decision.lockPaperTrigger(input.paperEvidence,bucket):null;
  if(paperTrigger?.status==='PASS'){
    const fit=SharedE123Decision.validatePaperTrigger(paperTrigger,{
      symbol:input.paperEvidence.symbol,side:normalizedSide,tf:input.paperEvidence.tf,setup:paperTrigger.setup,
      entry:curPrice,asOfSec:input.paperClockSec
    });
    if(!fit.ok)paperTrigger={...paperTrigger,status:'WAIT',reason:fit.reason};
  }
  const nearDynamicEmas = isLong
    ? Number(barInfo.distEma29Pct) >= -2.0 && Number(barInfo.distEma29Pct) <= 3.6
    : Number(barInfo.distEma29Pct) <= 2.0 && Number(barInfo.distEma29Pct) >= -3.6;
  const closedSignals = SharedE123Decision.directionalChartSignals(fClosed, normalizedSide);
  const liveSignals = SharedE123Decision.directionalChartSignals(fLive, normalizedSide);
  const releaseNow = Boolean(
    closedSignals.release || liveSignals.release ||
    (bucketDecision.hasSolidCause && (isLong
      ? (curPrice >= barInfo.boxHigh12 * 0.999 || barInfo.closedBar.close > barInfo.closedBar.open)
      : (curPrice <= barInfo.boxLow12 * 1.001 || barInfo.closedBar.close < barInfo.closedBar.open)) && distBaseAtr <= 2.45)
  );
  const reloadSignal = requirePaperTrigger ? (paperTrigger?.status==='PASS'&&paperTrigger.setup==='E2') : SharedE123Decision.confirmedReload({
    side: normalizedSide, bar: barInfo.closedBar, ema21: barInfo.ema21, price: curPrice,
    nearDynamicEmas, structuralReload: closedSignals.reload
  });
  const springOr2ndWave = Boolean(isFreshLtb || closedSignals.reclaim);
  const lsrSqueezeActive = isLong
    ? (Number(lsrTr5) < -0.5 || Number(lsr5) <= 1.15)
    : (Number(lsrTr5) > 0.5 || Number(lsr5) >= 1.85);
  const directionalEmaDistPct = Number(barInfo.distEma29Pct) * sign;
  const maxAllowedEmaDist = (accum.hasHtfAccum ? 6.2 : 4.4) + (isBinanceAlpha ? 0.8 : 0);
  const rejectionWickPct = isLong ? Number(barInfo.upperWickPct) : Number(barInfo.lowerWickPct);
  let candleShieldVeto = null;
  if (directionalEmaDistPct > maxAllowedEmaDist && distBaseAtr > 3.1) {
    candleShieldVeto = 'Esticada s/ reteste (' + directionalEmaDistPct.toFixed(2) + '% da EMA29)';
  } else if (rejectionWickPct > 44 && liveRejected) {
    candleShieldVeto = 'Pavio de Rejeição (' + rejectionWickPct.toFixed(1) + '% > 44%)';
  }
  const higherLow4h = isLong
    ? barInfo.shelfLow6 > barInfo.sup24 * 1.008
    : barInfo.shelfHigh6 < barInfo.res24 * 0.992;
  const hftJump = Math.max(Number(hft.tpsRatio) || 1, Number(fClosed?.tpsJumpRatio) || 1, Number(fLive?.tpsJumpRatio) || 1);
  const preferred = preferredEngineKey || (bucket === 'E3_NEW_OPPORTUNITY'
    ? SharedE123Decision.STRATEGY_KEYS.E3
    : bucket === 'E2_PULLBACK' ? SharedE123Decision.STRATEGY_KEYS.E2 : SharedE123Decision.STRATEGY_KEYS.E1);
  const engineDecision = SharedE123Decision.evaluateEngines({
    side: normalizedSide, bucket, bucketState, oiEff, derivedEb: expBtc, hftJump, requirePaperTrigger, paperTrigger, nativeInputs:input.nativeInputs,
    maxTl: hft.maxTl, trMin1: hft.trMin1, hasSolidCause: bucketDecision.hasSolidCause,
    releaseNow, closedTaker: directionalTaker,
    liveContinuation: Boolean(liveContinuation), reloadSignal, springOr2ndWave, hadFirstShot: bucketDecision.hadFirstShot,
    candleShieldVeto: Boolean(candleShieldVeto) || !macroPermission, accum, lsrSqueezeActive, nearDynamicEmas,
    hasHigherLow4h: higherLow4h, anyLtbBroken: Boolean(isFreshLtb), preferredEngineKey: preferred
  });
  const strategyKey = engineDecision.winner.bucket;
  const strategyBucketId = bucket;
  const strategyTitle = STRATEGY_LABELS[strategyKey] || STRATEGY_LABELS.E1;
  const approved = Boolean(engineDecision.readyToEnter && macroPermission);
  let routeVeto = null;
  if (!bucket) routeVeto = 'sem_gaveta_operacional_paper';
  else if (bucketState !== 'TRIGGERED') routeVeto = 'gaveta_' + bucket + '_ARMING';
  else if (!macroPermission) routeVeto = 'macro_BTC_contra_operacao';
  else if (candleShieldVeto) routeVeto = candleShieldVeto;
  else if (requirePaperTrigger && paperTrigger?.status!=='PASS') routeVeto = paperTrigger?.reason || 'GATILHO_ESTRUTURAL_NAO_CONFIRMADO';
  else if (!engineDecision.winner.triggered) routeVeto = 'gatilho_compartilhado_' + strategyKey + '_aguardando';
  const triggerDetail = approved
    ? strategyKey + ' · ' + bucket + ' · score ' + engineDecision.winner.score
    : '';
  return {
    strategyKey, strategyBucketId, scoutedBucket, strategyTitle, approved, routeVeto, triggerDetail, reloadConfirmed: reloadSignal, paperTrigger,
    distBaseAtr, boxPosFrac, macroRange, macroOk: Boolean(macroPermission),
    isRootSetup: bucket === 'E1_WAVE_START' && strategyKey === 'E1',
    isRootEntry: SharedE123Decision.isConfirmedRoot({approved,bucket,strategy:strategyKey,rootFivePillarsApproved}),
    rootFivePillarsApproved, rootPillars,
    candleShieldVeto,
    isStretchedFromEma29: Boolean(candleShieldVeto && candleShieldVeto.startsWith('Esticada')),
    sharedPaperDecision: true,
    effRange
  };
}

async function evaluateBtcMacroRegime(stdCoins, prevRegime, originalModule) {
  const [btc15, btc1h, btc4h] = await Promise.all([
    readWarmPaperContext('BTCUSDT', '15m', 48),
    readWarmPaperContext('BTCUSDT', '1h', 48),
    readWarmPaperContext('BTCUSDT', '4h', 40)
  ]);
  const mod = originalModule || CACHED_SANDBOX?.EncryptosBtcRegimeBots;
  if (mod?.buildMajorAssetSummary && mod?.evaluateBtcRegime) {
    try {
      const btcSum = mod.buildMajorAssetSummary('BTCUSDT', stdCoins.BTCUSDT || {}, btc15, btc1h, btc4h);
      const reg = mod.evaluateBtcRegime(btcSum, mod.computeMarketBreadth(stdCoins), { btcFunding: 0.0001, avgFunding: 0.0001 }, prevRegime);
      if (!Array.isArray(reg.bots) && mod.evaluateSubBots) reg.bots = mod.evaluateSubBots(reg);
      return reg;
    } catch (_) {}
  }
  const last15 = btc15[btc15.length - 1]?.close || numScalar(stdCoins.BTCUSDT?.price, 0);
  const ref30 = btc15[Math.max(0, btc15.length - 3)]?.close || last15;
  const chg30m = ref30 > 0 ? Number((((last15 - ref30) / ref30) * 100).toFixed(2)) : 0;
  const rsi15 = numScalar(stdCoins.BTCUSDT?.['rsi:5m'], 50) || 50;
  const inAnyReset = rsi15 <= 35 || chg30m <= -1.1;
  return {
    code: inAnyReset ? 'RESET_ENTERING' : 'NORMAL',
    label: inAnyReset ? 'BTC EM RESET INTRADAY' : 'BTC Neutro / Favorável',
    inAnyReset,
    resetConfirmed: chg30m <= -1.5,
    chg30m,
    rsi15m: rsi15,
    rsi1h: rsi15,
    rsi4h: 50,
    blockedBotsCount: inAnyReset ? 5 : 0,
    bots: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'].map((id) => ({
      id,
      allowed: !inAnyReset || id === 'G5' || id === 'G6'
    }))
  };
}

function evaluateFreshLtbBreak(candles, tf) {
  const mod = CACHED_SANDBOX?.EncryptosTrendlinesLtb;
  const fresh = SharedE123Decision.freshClosedBreak(
    Array.isArray(candles) ? candles.slice(0, -1) : [], tf, mod?.computeAutoTrendlines
  );
  return { freshBreakLong: fresh.long, freshBreakShort: fresh.short };
}

function assignDynamicSubBotTag(side, strategyKey, trapType, isDecoupledG5, freshLtb, accum, context = {}) {
  const bucket = strategyKey === 'E1' ? 'E1_WAVE_START'
    : (strategyKey === 'E2' ? 'E2_PULLBACK' : 'E3_NEW_OPPORTUNITY');
  return SharedE123Decision.assignSubBot({
    side,
    bucket,
    trapType,
    forceG5: Boolean(isDecoupledG5),
    btcReset: Boolean(context.btcReset),
    eb5: context.eb5,
    eb1h: context.eb1h,
    flipped: Boolean(context.flipped),
    hasHtfAccum: Boolean(accum?.hasHtfAccum),
    maxRng: Number(accum?.maxRng) || 0,
    rsi5: context.rsi5,
    inC2OrC3: Boolean(context.inC2OrC3)
  });
}

/* =========================================================================
 * 7. PREVISÃO ML 16D ESPECIALISTA POR ESTRATÉGIA (E1 / E2 / E3)
 * ========================================================================= */
function createDefaultSideModel() {
  return {
    samples: 0, wins: 0, megaWins: 0, losses: 0, breakevens: 0, lossStreak: 0,
    totalRoePct: 0, bias: 0.15, weights: [0.55, 0.35, 0.40, 0.45, 0.45, 0.30, 0.50, 0.40], updatedAt: 0
  };
}

function ensureMlModel(raw) {
  const m = (raw && typeof raw === 'object') ? raw : {};
  const norm = (s) => {
    const b = createDefaultSideModel();
    const o = Object.assign({}, b, (s && typeof s === 'object') ? s : {});
    if (!Array.isArray(o.weights) || o.weights.length !== FEATURE_NAMES.length) o.weights = b.weights.slice();
    return o;
  };
  return {
    version: VERSION,
    featureNames: FEATURE_NAMES,
    byStrategy: Object.fromEntries(['E1', 'E2', 'E3'].map(key => [key, {
      long: norm(m.byStrategy?.[key]?.long), short: norm(m.byStrategy?.[key]?.short)
    }])),
    long: norm(m.long),
    short: norm(m.short),
    symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {}
  };
}

function buildFeatureVec8FromEngine(side, coinObj, stats) {
  const isL = side === 'LONG';
  const oiEff = getEffectiveOiTrend(coinObj);
  const lsrVal = numScalar(coinObj?.['lsr:5m'], 1.2) || 1.2;
  const lsr5 = numScalar(coinObj?.['lsr_trend:5m'], 0) || 0;
  const accum = extractMtfAccumulation(coinObj);
  const hft = getEffectiveHftMetrics(coinObj);
  const eb5 = numScalar(coinObj?.['exp_btc:5m'], 0) || 0;
  const rsi5 = numScalar(coinObj?.['rsi:5m'], 52) || 52;
  return [
    isL ? clamp((oiEff - 0.8) / 14.0, -1, 1) : clamp((-oiEff - 0.8) / 14.0, -1, 1),
    isL ? clamp((-lsr5 / 4.0) + (lsrVal < 1.25 ? 0.35 : -0.10), -1, 1) : clamp(((lsrVal - 1.80) * 1.4) + (lsr5 > 0 ? 0.25 : -0.10), -1, 1),
    clamp((accum.maxRng - 2.0) / 3.0, -0.5, 1),
    clamp((hft.tpsRatio - 1.0) / 0.9, -0.5, 1),
    isL ? clamp(eb5 / 5.0, -1, 1) : clamp(-eb5 / 5.0, -1, 1),
    isL ? clamp(1.0 - Math.abs(rsi5 - 56) / 22.0, -1, 1) : clamp(1.0 - Math.abs(rsi5 - 62) / 22.0, -1, 1),
    clamp((Number(stats?.oosNetPct) || 0) / 15.0, -1, 1),
    clamp(((Number(stats?.winRate) || 50) - 50) / 40.0, -1, 1)
  ].map((x) => Number(x.toFixed(3)));
}

function predictStrategySpecialistMlProb(mlModel, side, vec8, vec16, brain16d, strategyKey = 'E1') {
  const direction = side === 'SHORT' ? 'short' : 'long';
  const online = mlModel.byStrategy?.[strategyKey]?.[direction];
  // Keep the existing 16D prior until this strategy has labelled outcomes.
  const onlineWeight = Math.min(1, (online?.samples || 0) / 50);
  const score8 = model => {
    const z = model.weights.reduce((sum, weight, i) => sum + (Number(vec8[i]) || 0) * weight, Number(model.bias) || 0);
    return 100 / (1 + Math.exp(-clamp(z, -6, 6)));
  };
  const blend = prior => Math.round(onlineWeight ? prior * (1 - onlineWeight) + score8(online) * onlineWeight : prior);
  if (side === 'LONG' && brain16d?.isRealTrainedModel && Array.isArray(vec16) && vec16.length === 16) {
    const spec = brain16d?.modelsByStrategy?.[strategyKey];
    const head = (spec?.isDedicated && Array.isArray(spec?.winModel?.weights) && spec.winModel.weights.length === 16)
      ? spec.winModel
      : brain16d.winModel;
    if (head && Array.isArray(head.weights) && head.weights.length === 16) {
      let z16 = Number(head.bias) || 0;
      for (let j = 0; j < 16; j++) z16 += (Number(vec16[j]) || 0) * (Number(head.weights[j]) || 0);
      return blend(100 / (1 + Math.exp(-clamp(z16, -8, 8))));
    }
  }
  return blend(score8(mlModel[direction]));
}

function appendDecisionToBlackBox(tgState, entry) {
  if (!tgState || !entry || !entry.symbol) return false;
  tgState.decisionLog = Array.isArray(tgState.decisionLog) ? tgState.decisionLog : [];
  const now = Date.now();
  const eventInput = Object.assign({ ts: now, sourcePipeline: 'CLOUD_TELEGRAM_WORKER' }, entry);
  const event = typeof EngineControlConfig.createDecisionEvent === 'function'
    ? EngineControlConfig.createDecisionEvent(eventInput)
    : Object.assign({ iso: new Date(now).toISOString() }, eventInput);
  const dedupeKey = String(event.symbol) + ':' + event.side + ':' + String(event.stage) + ':' + String(event.verdict) + ':' + String(event.reason || '');
  const prevTs = DECISION_DEDUPE_MAP.get(dedupeKey) || 0;
  if (event.verdict !== 'APPROVED_OPENED' && (now - prevTs) < 720000) return false;
  DECISION_DEDUPE_MAP.set(dedupeKey, now);
  if (DECISION_DEDUPE_MAP.size > 400) DECISION_DEDUPE_MAP.delete(DECISION_DEDUPE_MAP.keys().next().value);

  tgState.decisionLog.unshift(event);
  const cutoff24h = now - 86400000;
  tgState.decisionLog = tgState.decisionLog.filter((x, idx) => idx < 140 && (x.ts || now) >= cutoff24h);
  return true;
}
function ensureSignalDiagnostics(tgState) {
  const today = new Date().toISOString().slice(0, 10);
  const current = tgState.signalDiagnostics && typeof tgState.signalDiagnostics === 'object'
    ? tgState.signalDiagnostics : {};
  const recent = Array.isArray(current.recent) ? current.recent.filter((x) => x && Number(x.ts) > Date.now() - 7 * 86400000).slice(0, 300) : [];
  if (current.dayKey !== today) {
    tgState.signalDiagnostics = {
      schema: 'encryptos.signal-diagnostics.v1',
      dayKey: today,
      updatedAt: Date.now(),
      totals: { evaluated: 0, vetoed: 0, qualified: 0, skipped: 0, opened: 0, telegramSent: 0, telegramFailed: 0, closed: 0, wins: 0, losses: 0, netRoePct: 0 },
      byStrategy: {},
      byVeto: {},
      recent
    };
  } else {
    current.schema = 'encryptos.signal-diagnostics.v1';
    current.totals = Object.assign({ evaluated: 0, vetoed: 0, qualified: 0, skipped: 0, opened: 0, telegramSent: 0, telegramFailed: 0, closed: 0, wins: 0, losses: 0, netRoePct: 0 }, current.totals || {});
    current.byStrategy = current.byStrategy && typeof current.byStrategy === 'object' ? current.byStrategy : {};
    current.byVeto = current.byVeto && typeof current.byVeto === 'object' ? current.byVeto : {};
    current.recent = recent;
    tgState.signalDiagnostics = current;
  }
  return tgState.signalDiagnostics;
}

// Firebase forbids these characters in map keys. Never change the original event.
function diagnosticKey(value) {
  return String(value).replace(/[.#$\[\]\/\u0000-\u001f\u007f%]/g,
    char => '%' + char.charCodeAt(0).toString(16).padStart(2,'0'));
}

function signalDiagnosticsStrategyRow(diag, strategyKey) {
  const key = diagnosticKey(strategyKey || 'UNKNOWN');
  if (!Object.hasOwn(diag.byStrategy,key)) {
    diag.byStrategy[key] = { evaluated: 0, vetoed: 0, qualified: 0, skipped: 0, opened: 0, telegramSent: 0, telegramFailed: 0, closed: 0, wins: 0, losses: 0, netRoePct: 0 };
  }
  return diag.byStrategy[key];
}

function recordSignalCandidate(tgState, event) {
  const diag = ensureSignalDiagnostics(tgState);
  const strategyKey = String(event.strategyKey || 'UNKNOWN');
  const row = signalDiagnosticsStrategyRow(diag, strategyKey);
  const sample = Object.assign({
    ts: Date.now(),
    dayKey: diag.dayKey,
    sourcePipeline: 'CLOUD_TELEGRAM_WORKER'
  }, event, { strategyKey });
  const decision=event.structureAudit?.entryDecision;
  sample.entryJournal={
    contextV1:event.structureAudit?.contextV1??null,wideStopShadow:event.structureAudit?.wideStopShadow??null,
    selected:true,triggered:decision?.triggered??null,
    stage:event.stage || (event.verdict==='SKIPPED'?'SKIPPED':event.verdict),
    reason:event.reason||null,changed:decision?.changed||[],
    triggerKind:decision?.triggerKind||null,triggerCloseSec:decision?.triggerCloseSec||null,
    intrabarObservedMs:decision?.observedMs??null,
    ledgerConfirmed:false,workerVersion:VERSION,paperEntryContext:event.paperEntryContext??null,marketPulse:event.marketPulse??null,
    paidWaveShadow:event.structureAudit?.paidWaveShadow??null,waveIdentityShadow:event.structureAudit?.waveIdentityShadow??null,
    entryTrap:event.structureAudit?.entryTrap??null,e3RefinementShadow:event.structureAudit?.e3RefinementShadow??null,reentryEpisodeShadow:event.structureAudit?.reentryEpisodeShadow??null,ignitionAcceptance:event.structureAudit?.ignitionAcceptance??null,macroCycleState:event.structureAudit?.macroCycle?.state??null,operationalStructureState:event.structureAudit?.operationalStructure?.state??null,operationalReentryState:event.structureAudit?.operationalReentry?.state??null,waveRenewalState:event.structureAudit?.waveRenewal?.state??null,entryWindowState:event.structureAudit?.entryWindow?.state??null,waveCeilingState:event.structureAudit?.waveCeiling?.state??null,entryProofState:event.structureAudit?.entryProof?.watches?.[0]||event.structureAudit?.entryProof?.state||null,dominantCycleState:event.structureAudit?.macroCycle?.dominant?.state||null,cycleEntryState:event.structureAudit?.cycleEntry?.state||null,cycleEntryWatch:event.structureAudit?.cycleEntry?.watches?.[0]||null,
    ...(event.structureAudit?.lotMinimumShadow?{lotMinimumShadow:event.structureAudit.lotMinimumShadow}:{}),
    boundarySync:event.structureAudit?.paperKlines?.boundarySync??null,
    surfReentryShadow:event.structureAudit?.surfReentryShadow??null,
    ...(event.structureAudit?.fastLtb?{fastLtb:event.structureAudit.fastLtb,fastLtb15m:event.structureAudit.fastLtb15m}:{} )
  };
  diag.recent.unshift(sample);
  if (diag.recent.length > 300) diag.recent.length = 300;
  diag.totals.evaluated += 1;
  row.evaluated += 1;
  if (sample.verdict === 'VETOED') {
    diag.totals.vetoed += 1;
    row.vetoed += 1;
    const reason = diagnosticKey(String(sample.reason || 'veto_sem_motivo').slice(0, 100));
    diag.byVeto[reason] = (Number(diag.byVeto[reason]) || 0) + 1;
    const reasons = Object.entries(diag.byVeto).sort((a, b) => b[1] - a[1]).slice(0, 20);
    diag.byVeto = Object.fromEntries(reasons);
  } else if (sample.verdict === 'QUALIFIED') {
    diag.totals.qualified += 1;
    row.qualified += 1;
  } else if (sample.verdict === 'SKIPPED') {
    diag.totals.skipped += 1;
    row.skipped += 1;
  } else if (sample.verdict === 'OPENED') {
    diag.totals.qualified += 1;
    diag.totals.opened += 1;
    row.qualified += 1;
    row.opened += 1;
  }
  diag.updatedAt = Date.now();
  return sample;
}

function updateSignalCandidate(tgState, signalId, patch) {
  const diag = ensureSignalDiagnostics(tgState);
  const sample = diag.recent.find((x) => String(x.signalId || '') === String(signalId || ''));
  if (!sample) return false;
  const row = signalDiagnosticsStrategyRow(diag, sample.strategyKey);
  if (patch.verdict === 'SKIPPED' && sample.verdict !== 'SKIPPED') {
    diag.totals.skipped += 1; row.skipped += 1;
  }
  if (patch.verdict === 'OPENED' && sample.verdict !== 'OPENED') {
    diag.totals.opened += 1; row.opened += 1;
  }
  if (patch.telegramStatus === 'sent' && sample.telegramStatus !== 'sent') {
    diag.totals.telegramSent += 1; row.telegramSent += 1;
  } else if (patch.telegramStatus === 'failed' && sample.telegramStatus !== 'failed') {
    diag.totals.telegramFailed += 1; row.telegramFailed += 1;
  }
  if (patch.verdict && sample.entryJournal) {
    const opened=patch.verdict==='OPENED' && Boolean(patch.positionId);
    Object.assign(sample.entryJournal,{
      stage:opened?'PAPER_OPEN_CONFIRMED':patch.verdict==='SKIPPED'?'EXECUTION_BLOCKED':patch.verdict,
      reason:patch.reason||null,ledgerConfirmed:opened,positionId:patch.positionId||null
    });
  }
  Object.assign(sample, patch, { updatedAt: Date.now() });
  diag.updatedAt = Date.now();
  return true;
}

function recordSignalOutcome(tgState, rec) {
  if (!rec || !rec.signalId) return;
  const diag = ensureSignalDiagnostics(tgState);
  const sample = diag.recent.find((x) => String(x.signalId || '') === String(rec.signalId));
  const row = signalDiagnosticsStrategyRow(diag, rec.strategyKey);
  if (sample && !sample.outcomeRecorded) {
    diag.totals.closed += 1; row.closed += 1;
    const roe = Number(rec.roePct) || 0;
    if (roe > 0.05) { diag.totals.wins += 1; row.wins += 1; }
    else if (roe < -0.05) { diag.totals.losses += 1; row.losses += 1; }
    diag.totals.netRoePct = Number((diag.totals.netRoePct + roe).toFixed(2));
    row.netRoePct = Number((row.netRoePct + roe).toFixed(2));
    sample.outcomeRecorded = true;
  }
  if (sample) Object.assign(sample, { verdict: 'CLOSED', closeReason: rec.reason, roePct: rec.roePct, netPct: rec.netPct, mfePct: rec.mfePct, maePct: rec.maePct, closedAt: rec.closedAt });
  diag.updatedAt = Date.now();
}

async function resolveCoinLiquidityFast(sym, curPrice, lsr5, liq24x7Pack) {
  const fromCloud = liq24x7Pack?.coins?.[sym];
  if (fromCloud && fromCloud.ok && (Date.now() - Number(fromCloud.ts || 0)) < 75000) return fromCloud;
  if (LIQ_MOD?.getLiquiditySnapshot) {
    try { return await LIQ_MOD.getLiquiditySnapshot(sym, curPrice, { lsrTrend: lsr5 }); } catch (_) {}
  }
  return null;
}

/* =========================================================================
 * 8. AUDITORIA PROFUNDA POR ESTRATÉGIA (E1 / E2 / E3 + 5 PILARES + ML)
 * ========================================================================= */
function summarizeMacroTrend(candles, timeframe) {
  const closed = Array.isArray(candles) && candles.length > 1 ? candles.slice(0, -1) : [];
  if (closed.length < 25) return { timeframe, bias: 'UNAVAILABLE', bars: closed.length, closeVsEmaPct: null, emaSlopePct: null };
  const closes = closed.map((c) => Number(c.close));
  const ema = calcEmaSeries(closes, 21), last = closes.length - 1, prior = Math.max(0, last - 4);
  const close = closes[last], emaNow = ema[last], emaPrior = ema[prior];
  const distance = emaNow > 0 ? ((close - emaNow) / emaNow) * 100 : 0;
  const slope = emaPrior > 0 ? ((emaNow - emaPrior) / emaPrior) * 100 : 0;
  const bias = distance > 0.15 && slope > 0.02 ? 'LONG' : (distance < -0.15 && slope < -0.02 ? 'SHORT' : 'NEUTRAL');
  return { timeframe, bias, bars: closed.length, closeVsEmaPct: Number(distance.toFixed(2)), emaSlopePct: Number(slope.toFixed(3)) };
}

// Dedicated 15m quote-volume fallback for the observer only. Never blocks
// the candidate, mutates its candles, retries every scan, or uses spot volume.
function requestPerpFlowRepair(symbol, asOfSec, budget) {
  if (!/^[A-Z0-9]+USDT$/.test(symbol)) return null;
  const end = Math.floor(asOfSec / 900) * 900;
  const cached = PERP_FLOW_REPAIR_CACHE.get(symbol);
  if (cached?.end === end && (cached.pending || cached.bars?.length || Date.now() < cached.retryAfter)) return cached;
  if (!budget || budget.remaining <= 0 || Date.now() < perpFlowBackoffUntilMs) return null;
  budget.remaining--;
  const entry = { end, pending: true, bars: [], retryAfter: 0, failure: null };
  PERP_FLOW_REPAIR_CACHE.delete(symbol);
  PERP_FLOW_REPAIR_CACHE.set(symbol, entry);
  if (PERP_FLOW_REPAIR_CACHE.size > 80) PERP_FLOW_REPAIR_CACHE.delete(PERP_FLOW_REPAIR_CACHE.keys().next().value);
  const url = `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=15m&limit=19&endTime=${end * 1000 - 1}`;
  entry.done = (async () => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) {
        if ([418, 429, 451].includes(response.status)) perpFlowBackoffUntilMs = Date.now() + 180000;
        entry.failure = 'UPSTREAM_HTTP';
        return;
      }
      const data = await response.json();
      if (!Array.isArray(data)) {
        entry.failure = 'UPSTREAM_INVALID';
        return;
      }
      const source = data.map(k => LiquidityWatch.observedPerpBar(k, end * 1000)).filter(Boolean);
      entry.bars = LiquidityWatch.closedQuarters(source, '15m', end);
      if (!entry.bars.length) entry.failure = 'UPSTREAM_INCOMPLETE';
    } catch (_) {
      entry.failure = 'UPSTREAM_UNAVAILABLE';
    } finally {
      entry.pending = false;
      entry.retryAfter = Date.now() + 90000;
    }
  })();
  return entry;
}

function observePerpFlow(symbol, series, asOfSec, minTakerRatio, budget) {
  const context = LiquidityWatch.selectFlowContext(series, asOfSec);
  const repair = context.bars.length ? null : requestPerpFlowRepair(symbol, asOfSec, budget);
  const bars = context.bars.length ? context.bars : (repair?.bars || []);
  const watch = LiquidityWatch.inspect(bars, { tf: '15m', side: 'LONG', asOfSec, minTakerRatio });
  const source = context.bars.length ? 'REUSED_USD_M' : bars.length ? 'DIRECT_USD_M_15M' : null;
  return {
    ...watch, tf: '15m', contextTf: source === 'DIRECT_USD_M_15M' ? '15m' : context.tf,
    source, minTakerRatio, dataReason: source ? null : repair?.pending ? 'FETCHING_USD_M' : repair?.failure || context.reason
  };
}

function readBeWatch(record,symbol){
  const now=Date.now();
  const live=paperUsdmStream?.window(symbol,'1m',82,now);
  const tape=live?.length?live:paperUsdmStream?.closedWindow(symbol,'1m',82,now);
  return inspectWatch(record?.watch,symbol,tape,now);
}

async function readOriginalPaperInputs(sym,tf,{stream,readFallback,loadMacro,now=Date.now}){
  const snapshot=()=>readOriginalPaperStream(stream,sym,tf,now());
  const initial=stream?snapshot():await readFallback();
  if(initial.audit.failure)return {paper:initial,macro:null};
  const macro=await loadMacro();
  // Macro requests can cross a candle boundary or outlive the first quote.
  // Re-read the exact live tape for the decision, never re-stamp an old mark.
  const paper=stream?snapshot():initial;
  return {paper,macro};
}

function originalPaperTf(cfg) {
  const configured=cfg.mtfEnabled?(cfg.engineControl?.mtf?.entryTf||cfg.engineTf):cfg.engineTf;
  return EngineControlConfig.resolvePaperEntryTimeframes(configured,null,cfg.engineControl,{mtfEnabled:cfg.mtfEnabled}).entryTf;
}
function samePaperMacroCandle(tf,a,b){
  const width=PAPER_ENTRY_SECONDS[tf]*1000;
  return width>0&&Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a<=b&&
    Math.floor(a/width)===Math.floor(b/width);
}
function readWarmPaperContext(sym,tf,limit,paperEntry=null,options,stream=paperUsdmStream,read=fetchKlinesResilient,now=Date.now){
  const rows=stream?.window(sym,tf,limit,now())||[];
  // The full native window is preferred. For a running PAPER stream, use
  // only the actual contiguous same-contract rows (even if less than the
  // requested depth); never wait on a different exchange/spot fallback.
  if(rows.length===limit)return Promise.resolve(rows);
  if(stream&&options?.exactStreamOnly)return Promise.resolve(rows.length?rows:(stream.closedWindow(sym,tf,limit,now())||[]));
  return read(sym,tf,limit,paperEntry,options);
}
function createPaperMacroLoader(read=readWarmPaperContext,now=Date.now){
  const pending=new Map();
  let btcLookups=0,btcShared=0;
  function readBtc(tf){
    const t=now(), key=tf+':'+Math.floor(t/(PAPER_ENTRY_SECONDS[tf]*1000));
    const active=pending.get(key);
    if(active){btcShared++;return active;}
    btcLookups++;
    const job=Promise.resolve().then(()=>read('BTCUSDT',tf,240,null,{sameCandleCache:true,exactStreamOnly:true}))
      .finally(()=>pending.delete(key));
    pending.set(key,job);return job;
  }
  return {
    load:(sym,tf)=>Promise.all([read(sym,'1h',96,null,{exactStreamOnly:true}),read(sym,'4h',72,null,{exactStreamOnly:true}),readBtc(tf)]),
    status:()=>({btcLookups,btcShared})
  };
}
function paperMacroLookahead(load,now=Date.now){
  let slot=null;
  const key=(sym,tf)=>sym+':'+tf;
  function prime(sym,tf){
    if(slot&&!slot.done)return;
    const request={key:key(sym,tf),startedAt:now(),done:false};
    slot=request;
    request.result=Promise.resolve().then(()=>load(sym,tf)).then(value=>({ok:true,value}),()=>({ok:false}))
      .then(result=>{request.done=true;return result;});
  }
  async function take(sym,tf){
    const current=now();
    if(slot?.key===key(sym,tf) && current>=slot.startedAt && current-slot.startedAt<=12000 &&
      samePaperMacroCandle(tf,slot.startedAt,current)){
      const request=slot;slot=null;
      const result=await request.result;
      if(result.ok)return result.value;
    }
    return load(sym,tf);
  }
  return {prime,take};
}
async function auditOriginalPaperCandidate(sym, coinObj, cfg, extras) {
  const tf=originalPaperTf(cfg);
  let {paper,macro}=await readOriginalPaperInputs(sym,tf,{
    stream:paperUsdmStream,
    readFallback:()=>fetchPaperEntryKlines(sym,tf,240,extras.paperKlineBudget),
    loadMacro:()=>extras.macroLookahead?extras.macroLookahead.take(sym,tf):(extras.macroLoader||createPaperMacroLoader()).load(sym,tf)
  });
  if(paper.audit.failure)return {signal:null,veto:paper.audit.failure,coverageStatus:'DATA_UNAVAILABLE',radarEntry:null,auditTf:tf,paperKlineAudit:paper.audit};
  let legacyPanelRow=extras.legacyPanelRow,aligned=null;
  try{
    if(extras.boundarySync)aligned=await extras.boundarySync({symbol:sym,tf,paper,coin:coinObj,candidate:legacyPanelRow});
  }catch(error){log('PAPER-BOUNDARY',sym+': '+String(error.message));}
  if(aligned){paper={...aligned.paper,audit:{...aligned.paper.audit,boundarySync:aligned.receipt}};coinObj=aligned.coin;legacyPanelRow=aligned.candidate;}
  const [c1h,c4h,btcRows]=macro;
  const liquidity=extras.liq24x7?.coins?.[sym];
  const freshLiquidity=liquidity?.ok && Date.now()-Number(liquidity.ts||0)<75000 ? {coins:{[sym]:liquidity}}:null;
  const baseCooldown=evaluateSymbolCooldownGate({side:'LONG',nowSec:Math.floor(Date.now()/1000),
    cooldownAtSec:extras.cooldownBySym?.[sym],lastTrade:extras.lastTradeBySym?.[sym],
    cooldownSec:cfg.cooldownSec,beReentrySec:cfg.beReentrySec});
  const reentry = readBeWatch(extras.secondChanceBySym?.[sym],sym);
  const cooldown = gateAfterBe(baseCooldown,reentry);
  try{
    let result=await evaluateOriginal({candidate:legacyPanelRow,sym,tf,rows:paper.rows,
      source:paper.audit.source,failure:paperKlineCoverage(paper.rows,sym,tf,Date.now()),nativeInputs:coinObj.__paperInputs,
      c1h,c4h,btcRows,liquidity:freshLiquidity,cfg,cooldown,
      reentry,invalidatedProofs:extras.invalidatedWaves?.[sym],liquidationObservation:surfMarketFeed.liquidationObservation(sym,Date.now()),liquidationPool:liquidity?.leveragePools,microTiming:extras.manualAlertOnly?extras.manualMicroTiming:paperMicroTiming,microStream:paperUsdmStream,fastStream:!reentry&&process.env.PAPER_FAST_LTB_1M!=='0'?paperUsdmStream:null,timelineContext:coinObj.__timelineContext,atrPct:calcClosedBarAnalytics(paper.rows).atrPct});
    if(result.radarEntry){
      if(reentry)result.radarEntry.beReentryWatch=reentry;
      if(result.radarEntry.structureAudit){
        if(aligned)result.radarEntry.structureAudit.paperKlines.boundarySync=aligned.receipt;
        const surfReentry=inspectSurfReentry(extras.lastTradeBySym?.[sym]?.surfExit,{symbol:sym,now:result.radarEntry.ts,price:paper.rows.at(-1)?.close,stream:paperUsdmStream});
        if(surfReentry)result.radarEntry.structureAudit.surfReentryShadow=surfReentry;
        try{
          const a=result.radarEntry.structureAudit;
          const episode=observeEpisode({symbol:sym,now:result.radarEntry.ts,price:result.radarEntry.price,
            previous:appendRecentEpisode(extras.episodeBySymbol?.[sym],extras.lastTradeBySym?.[sym]?.episodeSessionId===cfg.paperSessionId?extras.lastTradeBySym[sym].episode:null),
            stream:paperUsdmStream,context:a.contextV1,micro:a.microGate,
            reentry,ltbValidity:a.ltbValidity});
          if(episode)a.reentryEpisodeShadow=episode;
          const defer=result.signal&&episodeDeferral({episode,micro:a.microGate,setup:result.signal.strategyKey,
            price:result.signal.entry,enabled:extras.episodeGuardPaperEnabled===true});
          if(defer){
            a.entryDecision.executionVeto=defer;a.firstEffectiveVeto=defer;
            result.radarEntry.verdict='VETOED';result.radarEntry.monitoringState='ARMING';
            result.radarEntry.vetoReason='Execução PAPER: '+defer;
            result.radarEntry.plan={...result.radarEntry.plan,valid:false};
            a.reentryEpisodeGuard={version:1,state:'WAIT_NEW_STRUCTURE',reason:defer};
            result={...result,signal:null,veto:defer};
          }
        }catch(_){/* observation cannot block execution */}
        try{
          const a=result.radarEntry.structureAudit;
          const ignition=observeIgnitionAcceptance({symbol:sym,now:result.radarEntry.ts,price:result.signal?.entry??result.radarEntry.price,
            setup:result.radarEntry.strategyKey,stream:paperUsdmStream,context:a.contextV1,micro:a.microGate,
            episode:a.reentryEpisodeShadow,reentry,enabled:extras.ignitionAcceptancePaperEnabled===true});
          result=applyIgnitionAcceptance(result,ignition);
        }catch(_){/* observation cannot block execution */}

        try{
          const a=result.radarEntry.structureAudit;
          a.macroCycle=readMacroCycle({stream:paperUsdmStream,symbol:sym,now:result.radarEntry.ts,
            context:a.contextV1,liquidationWave:a.liquidationWave||a.contextV1?.liquidationWave});
        }catch(_){/* never change entry qualification */}
        result.radarEntry.structureAudit.wyckoffContext=readWyckoffContext(paperUsdmStream,sym,result.radarEntry.ts);
        try {
          const r=result.radarEntry;
          r.structureAudit.operationalStructure=observeOperationalStructure({stream:paperUsdmStream,symbol:sym,now:r.ts,price:result.signal?.entry??r.price,setup:r.strategyKey,audit:r.structureAudit});
        } catch (_) { /* missing observation cannot veto */ }
        try {
          const r=result.radarEntry,a=r.structureAudit;
          const guard=observeOperationalReentry({symbol:sym,setup:r.strategyKey,now:r.ts,price:result.signal?.entry??r.price,
            operational:a.operationalStructure,micro:a.microGate,episode:a.reentryEpisodeShadow,context:a.contextV1,
            liquidation:a.liquidationWave||a.contextV1?.liquidationWave,enabled:extras.operationalReentryPaperEnabled===true});
          result=applyOperationalReentry(result,guard);
        } catch (_) { /* fail open when evidence is incomplete */ }
        try {
          const r=result.radarEntry,a=r.structureAudit;
          const renewal=observeWaveRenewal({symbol:sym,setup:r.strategyKey,now:r.ts,price:result.signal?.entry??r.price,
            episode:a.reentryEpisodeShadow,micro:a.microGate,reentry,liquidation:a.liquidationWave||a.contextV1?.liquidationWave,
            legacyReceipt:a.legacyReceipt,stream:paperUsdmStream,enabled:extras.waveRenewalPaperEnabled===true});
          result=applyWaveRenewal(result,renewal);
        } catch (_) { /* missing evidence never vetoes */ }
        try {
          const r=result.radarEntry,a=r.structureAudit;
          const timing=observeEntryWindow({symbol:sym,setup:r.strategyKey,now:r.ts,price:result.signal?.entry??r.price,
            micro:a.microGate,macro:a.macroCycle,operational:a.operationalStructure,episode:a.reentryEpisodeShadow,
            legacyReceipt:a.legacyReceipt,liquidation:a.liquidationWave||a.contextV1?.liquidationWave,
            stream:paperUsdmStream,enabled:extras.entryWindowPaperEnabled===true});
          result=applyEntryWindow(result,timing);
        } catch (_) { /* incomplete evidence does not veto */ }
        try {
          const r=result.radarEntry,a=r.structureAudit;
          const prior=appendRecentEpisode(extras.episodeBySymbol?.[sym],extras.lastTradeBySym?.[sym]?.episodeSessionId===cfg.paperSessionId?extras.lastTradeBySym[sym].episode:null)[0];
          if(result.signal)result=applyEntryProof(result,observeEntryProof({symbol:sym,setup:r.strategyKey,now:r.ts,price:result.signal.entry,prior,stream:paperUsdmStream,
            micro:a.microGate,macro:a.macroCycle,operational:a.operationalStructure,episode:a.reentryEpisodeShadow,reentry,legacyReceipt:a.legacyReceipt,
            liquidation:a.liquidationWave||a.contextV1?.liquidationWave,ignition:a.ignitionAcceptance,enabled:extras.entryProofPaperEnabled===true}));
          if(result.signal)result=applyWaveCeiling(result,observeWaveCeiling({symbol:sym,setup:r.strategyKey,now:r.ts,
            price:result.signal.entry,stop:result.signal.stop,prior,stream:paperUsdmStream,micro:a.microGate,
            episode:a.reentryEpisodeShadow,reentry,liquidation:a.liquidationWave||a.contextV1?.liquidationWave,
            enabled:extras.waveCeilingPaperEnabled===true}));
        } catch (_) { /* evidence missing: preserve the original decision */ }
        try{
          const r=result.radarEntry,a=r.structureAudit;
          const previous=appendRecentEpisode(extras.episodeBySymbol?.[sym],extras.lastTradeBySym?.[sym]?.episodeSessionId===cfg.paperSessionId?extras.lastTradeBySym[sym].episode:null);
          let paidWave=null;
          try { paidWave=observePaidWave({anchors:extras.paidBySymbol?.[sym],symbol:sym,setup:r.strategyKey,now:r.ts,
            price:result.signal?.entry??r.price,stream:paperUsdmStream,micro:a.microGate,
            liquidation:a.liquidationWave||a.contextV1?.liquidationWave,prior:previous[0]}); } catch (_) { /* preserve original cycle proof */ }
          if(paidWave)a.paidWaveShadow=paidWave;
          const identity=observeWaveIdentity({symbol:sym,setup:r.strategyKey,now:r.ts,price:result.signal?.entry??r.price,receipt:a.legacyReceipt,origins:extras.waveOrigins?.[sym],paidWave,liquidation:a.liquidationWave||a.contextV1?.liquidationWave});
          if(identity)a.waveIdentityShadow=identity;
          if(result.signal)result=applyCycleEntry(result,observeCycleEntry({symbol:sym,setup:r.strategyKey,phase:r.phase??a.contextV1?.phase??a.legacyOriginal?.phase,now:r.ts,
            price:result.signal.entry,stream:paperUsdmStream,dominant:a.macroCycle?.dominant,micro:a.microGate,operational:a.operationalStructure,previous,episode:a.reentryEpisodeShadow,paidWave,ltbValidity:a.ltbValidity,
            legacyReceipt:a.legacyReceipt,legacyOriginal:a.legacyOriginal,liquidation:a.liquidationWave||a.contextV1?.liquidationWave,enabled:extras.cycleEntryPaperEnabled===true}));
        }catch(_){/* missing causal evidence cannot veto */}
        // Same existing selected setup, no new global veto or synthetic trade.
        // Record the native context at decision time, not raw licensed history.
        const history=timelineHistoryQueue.context(sym,result.radarEntry.ts);
        if(history)result.radarEntry.structureAudit.timelineHistory={
          mode:history.mode,cacheStatus:history.cacheStatus,
          coverage:Object.fromEntries(Object.entries(history.frames).map(([tf,v])=>[tf,{samples:v.samples,status:v.status,lastObservedAt:v.lastObservedAt}]))};
        const x=coinObj.__timelineContext;
        try{result.radarEntry.structureAudit.timelineFusion=projectTimelineContext(x,history,result.radarEntry.ts);}catch(_){/* diagnostic only */}
        if(x&&x.sourceBatchMs<=result.radarEntry.ts&&Date.now()-x.observedAt<=120000)
          result.radarEntry.structureAudit.timelineIgnition={
            mode:'NATIVE_OBSERVATION_ONLY',observedAt:x.observedAt,sourceBatchMs:x.sourceBatchMs,
            states:Object.fromEntries(Object.entries(x.frames).map(([tf,v])=>[tf,{ema:v.ema,
              ignitionHint:v.ignitionHint,transitionCount:v.recentEmaTransitions?.length||0,
              hasOiDelta:v.bucketOiDelta!==null,hasExpBtcDelta:v.bucketExpBtcDelta!==null}]))};
      }
    }
    return {...result,paperKlineAudit:paper.audit,beReentryWatch:reentry};
  }catch(err){
    log('LEGACY-V14-ORIGINAL',sym+': '+err.message);
    return {signal:null,veto:'LEGADO_V14_ORIGINAL_INDISPONIVEL',coverageStatus:'DATA_UNAVAILABLE',radarEntry:null,auditTf:tf,paperKlineAudit:paper.audit};
  }
}

async function auditCandidateFull(sym, coinObj, btcCandlesTf, btcRegime, mlModel, cfg, extras = {}) {
  // Absolute separation: original LONG never runs the modern optimizer,
  // strategy router, ML, audit votes or adaptive risk calculations.
  if(extras.preferredSide==='LONG' && extras.legacyPanelRow)
    return auditOriginalPaperCandidate(sym,coinObj,cfg,extras);
  ensureStrategyModulesLoaded();
  if (cfg.onlyAltsRoot && NO_SURF_SYMBOLS.has(sym)) {
    return { signal: null, veto: 'major_excluida_surf', radarEntry: null };
  }

  const oiUsd = numScalar(coinObj?.['oi:5m'], 0) || 0;
  const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, coinObj);
  if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
    return { signal: null, veto: 'nao_e_binance_alpha', radarEntry: null };
  }

  const useLegacyPanel = extras.preferredSide === 'LONG' && Boolean(extras.legacyPanelRow);
  const profileCandidate = !useLegacyPanel && cfg.useLearnedProfiles !== false && extras.learnedProfile?.status !== 'QUARANTINE'
    ? extras.learnedProfile : null;
  const eng = loadRealEngineInVm();
  const profileTimeframe = profileCandidate?.bestTf || null;
  const configuredEntryTf = cfg.mtfEnabled ? (cfg.engineControl?.mtf?.entryTf || cfg.engineTf) : cfg.engineTf;
  const layers = EngineControlConfig.resolvePaperEntryTimeframes(configuredEntryTf, profileTimeframe, cfg.engineControl, { mtfEnabled: cfg.mtfEnabled });
  const tf = layers.entryTf;
  const learnedProfile = layers.profileCompatible ? profileCandidate : null;
  const paperKlines = await fetchPaperEntryKlines(sym,tf,cfg.engineCandlesLimit,extras.paperKlineBudget);
  if (paperKlines.audit.failure === 'USD_M_HTTP_451') {
    return { signal:null, veto:paperKlines.audit.failure, coverageStatus:'DATA_UNAVAILABLE',
      radarEntry:null, auditTf:tf, paperKlineAudit:paperKlines.audit };
  }
  const btcCandlesForTf = tf === cfg.engineTf ? btcCandlesTf : await fetchKlinesResilient('BTCUSDT', tf, cfg.engineCandlesLimit);
  const candlesTf = paperKlines.rows;
  const macroTfList = [...new Set([layers.macroPrimaryTf, layers.macroSecondaryTf, layers.confirmationTf, ...(useLegacyPanel ? ['1h','4h'] : [])])];
  const macroRows = await Promise.all(macroTfList.map((macroTf) => fetchKlinesResilient(sym, macroTf, Math.min(160, Math.max(60, cfg.engineCandlesLimit)))));
  const macroByTf = Object.fromEntries(macroTfList.map((macroTf, index) => [macroTf, macroRows[index]]));
  const macroContext = {
    mode: cfg.engineControl?.mtf?.macroFilterMode || 'BALANCED',
    primary: summarizeMacroTrend(macroByTf[layers.macroPrimaryTf], layers.macroPrimaryTf),
    secondary: summarizeMacroTrend(macroByTf[layers.macroSecondaryTf], layers.macroSecondaryTf),
    confirmation: summarizeMacroTrend(macroByTf[layers.confirmationTf], layers.confirmationTf),
    entryTf: tf, layers
  };
  const curPrice = candlesTf?.at(-1)?.close || numScalar(coinObj?.price, 0);
  if (!candlesTf || candlesTf.length < 40 || curPrice <= 0) {
    return { signal: null, veto: 'sem_candles_suficientes', radarEntry: null, auditTf: tf, paperKlineAudit:paperKlines.audit };
  }

  const barInfo = calcClosedBarAnalytics(candlesTf);
  const freshLtb = evaluateFreshLtbBreak(candlesTf, tf);
  const lsr5 = numScalar(coinObj?.['lsr_trend:5m'], 0) || 0;
  const liqSnap = cfg.useLiquidityFilter ? await resolveCoinLiquidityFast(sym, curPrice, lsr5, extras.liq24x7) : null;

  const prelimSide = extras.preferredSide || 'LONG';
  const prelimBeSpot = ADAPTIVE_RISK_MOD?.normalizeBeInputToSpotPct
    ? ADAPTIVE_RISK_MOD.normalizeBeInputToSpotPct(cfg.beTriggerRoePct, 6, barInfo.atrPct, 1.8)
    : 1.35;

  const phaseModule = CACHED_SANDBOX?.EncryptosPhasesF1F6;
  let phaseInfo = { highestPhase: 0, score: 0, metrics: {} };
  try {
    if (phaseModule && typeof phaseModule.evaluateCoinPhases === 'function') {
      phaseInfo = phaseModule.evaluateCoinPhases({
        symbol: sym,
        coinEas: coinObj,
        candles5m: tf === '5m' ? candlesTf : null,
        candles15m: tf === '15m' ? candlesTf : null,
        candles1h: macroByTf['1h'] || null,
        candles4h: macroByTf['4h'] || null
      }) || phaseInfo;
    }
  } catch (err) {
    log('PHASE-WARN', `${sym}: ${err.message}`);
  }
  const phaseLabel = Number(phaseInfo.highestPhase) > 0 ? 'F' + Number(phaseInfo.highestPhase) : 'F0';
  const phaseGate = resolvePhaseGate({ highestPhase: phaseInfo.highestPhase, minPhase: cfg.minPhase });
  const median20Gate = resolveMedian20Gate({
    requireMedian20: cfg.requireMedian20,
    tradesMedianRatio: phaseInfo.metrics?.tradesMedianRatio
  });
  const mode = extras.radarAutoLoopOnly
    ? 'IGNITION_LONG'
    : (prelimSide === 'LONG' ? 'IGNITION_LONG' : 'IGNITION_BOTH');
  const baseSavedDna = !useLegacyPanel && typeof eng?.loadSavedDnaSpecs === 'function' ? eng.loadSavedDnaSpecs() : [];
  const adaptiveDnaSpecs = Array.isArray(baseSavedDna) ? baseSavedDna.slice() : [];
  if (learnedProfile?.dnaSpec && typeof learnedProfile.dnaSpec === 'object' &&
      !adaptiveDnaSpecs.some((spec) => spec && spec.id === learnedProfile.dnaSpec.id)) {
    adaptiveDnaSpecs.unshift(learnedProfile.dnaSpec);
  }
  const panelMaster = !useLegacyPanel && typeof eng?.getGlobalPanelStrategy === 'function' ? eng.getGlobalPanelStrategy() : null;
  const needsRadarDerivatives = !useLegacyPanel && Boolean(extras.radarAutoLoopOnly || (learnedProfile && prelimSide === 'LONG'));
  const adaptiveDerivatives = needsRadarDerivatives
    ? await getAdaptiveRadarDerivatives(sym, tf) : { oiPoints: [], lsrPoints: [], unavailable: true };
  let opt = null, closedLive = null;
  if (eng) {
    try {
      opt = eng.runFullOptimization({
        symbol: sym,
        tf,
        mode,
        candles: candlesTf,
        btcCandles: btcCandlesForTf,
        oiPoints: adaptiveDerivatives.oiPoints,
        lsrPoints: adaptiveDerivatives.lsrPoints,
        savedDnaSpecs: adaptiveDnaSpecs,
        forceStrategyId: (!panelMaster && learnedProfile) ? (learnedProfile.dnaSpec?.id || learnedProfile.rawStrategyId) : undefined,
        usePanelMaster: Boolean(panelMaster),
        eassetsSnapshot: coinObj,
        config: useLegacyPanel ? {leverage:10,stopMode:'STRUCTURAL',beTriggerPct:cfg.beTriggerRoePct,totalCostPct:ROUNDTRIP_COST} : {
          leverage: cfg.leverage,
          stopMode: cfg.stopMode || 'STRUCTURAL',
          stopFixedPct: cfg.stopFixedPct,
          stopAtrMult: cfg.stopAtrMult,
          beTriggerPct: prelimBeSpot,
          totalCostPct: ROUNDTRIP_COST_PCT
        },
        autoRefinePerCoin: false
      });
      if (opt?.best && Array.isArray(opt.features) && opt.features.length >= 2 && typeof eng.evaluateLiveStatus === 'function') {
        const closedFeats = opt.features.slice(0, -1);
        closedLive = eng.evaluateLiveStatus(opt.best, closedFeats, {
          symbol: sym, tf, mode, btcCandles: btcCandlesForTf, eassetsSnapshot: coinObj,
          config: { leverage: cfg.leverage, stopMode: cfg.stopMode || 'STRUCTURAL', stopFixedPct: cfg.stopFixedPct, stopAtrMult: cfg.stopAtrMult, beTriggerPct: prelimBeSpot }
        });
      }
    } catch (err) {
      log('ENG-WARN', `${sym}: ${err.message}`);
    }
  }

  const best = opt?.best || null;
  const feats = Array.isArray(opt?.features) ? opt.features : [];
  const fClosed = feats.length >= 2 ? feats[feats.length - 2] : (feats[0] || null);
  const fLive = feats.length ? feats[feats.length - 1] : null;
  const stats = best?.stats || { totalExec: 0, winRate: 50, netReturnPct: 0, oosNetPct: 0 };
  const adaptiveLiveStatus = opt?.liveStatus || null;
  const adaptiveLivePlan = adaptiveLiveStatus?.livePlan || adaptiveLiveStatus?.tacticalPlan || null;
  const adaptiveLiveFeature = feats.length ? feats[feats.length - 1] : null;
  const adaptiveSignature = prelimSide === 'LONG'
    ? evaluateAdaptiveWinningSignature(learnedProfile, adaptiveLiveFeature)
    : { matched: false, score: 50, details: [] };
  const adaptiveEffectiveScore = Math.min(100, Math.round(
    Number(adaptiveLiveStatus?.scoreLong || 0) + (adaptiveSignature.matched ? 4 : 0)
  ));
  const adaptiveRadarQualified = Boolean(
    prelimSide === 'LONG' && opt?.ok && adaptiveLiveStatus &&
    adaptiveLiveStatus.neural16D?.verdict !== 'TRAP_VETO' && adaptiveLivePlan &&
    !isAdaptiveRadarExhaustion(adaptiveLiveFeature, 8) &&
    adaptiveEffectiveScore >= Number(cfg.radarAdaptiveMinScoreAPlus || 74) &&
    (adaptiveLiveStatus.directTrigger || (adaptiveEffectiveScore >= 80 && adaptiveSignature.matched))
  );

  const prelimVec8 = buildFeatureVec8FromEngine(prelimSide, coinObj, stats);
  const prelimMlProb = predictStrategySpecialistMlProb(mlModel, prelimSide, prelimVec8, fClosed?.vec16, extras.brain16d, extras.forcedBucket || 'E1');

  let trapAudit = null;
  if (TRAP_ENGINE_MOD?.evaluateBidirectionalTrapOpportunity) {
    trapAudit = TRAP_ENGINE_MOD.evaluateBidirectionalTrapOpportunity({
      symbol: sym,
      tf,
      sideMode: prelimSide === 'SHORT' ? 'SHORT_ONLY' : 'LONG_ONLY',
      candles: candlesTf,
      entryPrice: curPrice,
      atr: barInfo.atr14,
      feature: fClosed,
      coinEas: coinObj,
      btcEas: extras.btcEas || {},
      btcRegime,
      liqSnap,
      isBinanceAlpha: alphaInfo.isAlpha,
      isPerpOnly: alphaInfo.isPerpOnly,
      exchangeMaxLev: alphaInfo.exchangeMaxLev,
      mlProb: prelimMlProb,
      capitalUsd: cfg.capitalUsd,
      riskPerTradePct: cfg.riskPerTradePct,
      userMaxLev: cfg.leverage,
      beTriggerInput: cfg.beTriggerRoePct,
      partialTriggerRoePct: cfg.partialTriggerRoePct
    });
  }

  const side = prelimSide;
  if (trapAudit?.side && trapAudit.side !== side) trapAudit = null;
  const sharedMarketContext = SharedE123Decision.normalizeCoinContext(
    coinObj,
    extras.btcEas || CACHED_SANDBOX?.__ENCRYPTOS_CLOUD_LATEST__?.coins?.BTCUSDT || {}
  );
  const accum = sharedMarketContext.accum;
  const hft = sharedMarketContext.hft;
  const oiEff = sharedMarketContext.oiEff;
  const oi5Raw = sharedMarketContext.oi5Raw;
  const oi4hRaw = sharedMarketContext.oi4hRaw;
  const oiTr4h = sharedMarketContext.oiTr4h;
  const oiAvailable = oi5Raw !== null || oi4hRaw !== null;
  const directionalOiTrend = oiAvailable ? resolveDirectionalOiTrend(side, oiEff) : null;
  const lsrRaw = sharedMarketContext.lsrRaw;
  const lsrAvailable = lsrRaw !== null && Number.isFinite(lsrRaw) && lsrRaw > 0;
  const lsrVal = lsrAvailable ? lsrRaw : 1.25;
  const lsrTr5 = sharedMarketContext.lsrTr5;
  const lsrTr4h = sharedMarketContext.lsrTr4h;
  const eb5 = sharedMarketContext.eb5;
  const eb5Val = eb5;
  const eb15 = sharedMarketContext.eb15;
  const eb1h = sharedMarketContext.eb1h;
  const eb4h = sharedMarketContext.eb4h;
  const eb1d = sharedMarketContext.eb1d;
  const exp1 = sharedMarketContext.exp1;
  const exp5 = sharedMarketContext.exp5;
  const rsi5Val = sharedMarketContext.rsi5;
  const chg1d = sharedMarketContext.chg1d;
  const trades1D = sharedMarketContext.trades1D;
  const hasNullExp = sharedMarketContext.hasNullExp;
  const fundingRaw = (liqSnap?.fundingRate !== null && liqSnap?.fundingRate !== undefined && Number.isFinite(Number(liqSnap.fundingRate)))
    ? Number(liqSnap.fundingRate)
    : sharedMarketContext.fundingRate;
  const fundingRate = fundingRaw === null ? null : Number(fundingRaw);
  const btcSupportsSide = side === 'LONG'
    ? (!btcRegime?.inAnyReset || eb5 > 0 || eb1h >= 1.5)
    : (!btcRegime?.inAnyReset || eb5 < 0 || eb1h <= -1.5);
  const isFreshLtbSide = side === 'LONG' ? freshLtb.freshBreakLong : freshLtb.freshBreakShort;
  const closedEngineConfirmed = Boolean(closedLive?.directTrigger && closedLive?.livePlan?.side === side);

  // Roteador das 3 Estratégias (E1: Início da Arrancada | E2: Pullback | E3: 2ª Pernada)
  const paperClockMs=Date.now(), paperClockSec=Math.floor(paperClockMs/1000);
  const tapeFailure=paperKlines.audit.failure || paperKlineCoverage(candlesTf,sym,tf,paperClockMs);
  const paperEvidence=SharedE123Decision.buildPaperTriggerEvidence({
    candles:tapeFailure ? [] : candlesTf,symbol:sym,tf,side,asOfSec:paperClockSec,triggerOpenSec:barInfo.closedBar?.time
  });
  const nativeInputs=coinObj?.__paperInputs;
  let route = classifyAndRouteStrategy({
    side, requirePaperTrigger:true, paperEvidence, paperClockSec, nativeInputs,
    curPrice,
    barInfo,
    accum,
    oiEff,
    oi5m: oi5Raw,
    oiTr4h,
    oiAvailable,
    lsr5: sharedMarketContext ? sharedMarketContext.lsr5 : lsrVal,
    lsrAvailable,
    rsi5: rsi5Val,
    isFreshLtb: isFreshLtbSide,
    closedEngineConfirmed,
    trapAudit,
    forcedBucket: extras.forcedBucket || null,
    panelRank: coinObj?.__panelRank,
    hft,
    expBtc: eb5Val,
    expBtc15: eb15,
    expBtc1h: eb1h,
    expBtc4h: eb4h,
    expBtc1d: eb1d,
    exp5,
    exp1,
    chg1d,
    trades1D,
    hasNullExp,
    lsrTr5,
    lsrTr4h,
    session: coinObj?.__session || {},
    fClosed,
    fLive,
    liveContinuation: side === 'SHORT'
      ? candlesTf[candlesTf.length - 1].close < barInfo.closedBar.close
      : candlesTf[candlesTf.length - 1].close > barInfo.closedBar.close,
    liveRejected: side === 'SHORT'
      ? candlesTf[candlesTf.length - 1].close > barInfo.closedBar.close
      : candlesTf[candlesTf.length - 1].close < barInfo.closedBar.close,
    isBinanceAlpha: alphaInfo.isAlpha,
    fundingRate,
    macroPermission: btcSupportsSide,
    minOiTrend: cfg.minOiTrend,
    minTakerRatio: cfg.minTakerRatio
  });

  // The v1.4 rule is confined to already-qualified Super Panel LONG rows.
  // Their rank and discovery gates are unchanged, and SHORT remains closed-only.
  let legacyEntry = null;
  if (useLegacyPanel) {
    try {
      const trendlines=CACHED_SANDBOX?.EncryptosTrendlinesLtb?.computeAutoTrendlines;
      const c4h=macroByTf['4h']||[];
      const plan4h=c4h.length>=24 && c4h.every(b=>b.marketSource==='BINANCE_USDM')
        ? CACHED_SANDBOX?.EncryptosCuradoriaC1C3?.computePlan4hFromCandles?.(sym,c4h) : null;
      legacyEntry=observeLegacyPaper({candidate:extras.legacyPanelRow,symbol:sym,tf,barInfo,
        features:feats,rows:candlesTf,nativeInputs,source:paperKlines.audit.source,failure:tapeFailure,atMs:paperClockMs,
        trendlines,c1h:macroByTf['1h'],c4h,higherLow4h:Boolean(plan4h?.hasHigherLow),btcRows:btcCandlesForTf});
    } catch (err) {
      log('LEGACY-V14-WARN', `${sym}: ${err.message}`);
      legacyEntry={status:'DATA_UNAVAILABLE',reason:'LEGADO_V14_FALHA_DE_FEATURES'};
    }
    const strategyKey=legacyEntry.setup||route.strategyKey;
    const approved=legacyEntry.status==='OBSERVED';
    route={...route,strategyKey,strategyTitle:STRATEGY_LABELS[strategyKey],
      strategyBucketId:legacyEntry.bucket||route.strategyBucketId,
      approved,routeVeto:legacyEntry.reason||null,
      triggerDetail:approved?strategyKey+' · Super Painel v1.4 · intrabar':'',
      reloadConfirmed:approved && strategyKey==='E2',
      // A legacy ignition is not the newer root exemption from risk/Desk.
      isRootSetup:strategyKey==='E1',isRootEntry:false,paperTrigger:null};
  }

  const directionalTakerRatio = side === 'SHORT'
    ? Number(barInfo.closedBarTakerShort)
    : Number(barInfo.closedBarTakerLong);
  const deskOiGate = resolveDeskMetricGate(
    oiAvailable ? directionalOiTrend : null,
    cfg.minOiTrend
  );
  const macroBiasOpposes = (snapshot) => snapshot && snapshot.bias && snapshot.bias !== 'UNAVAILABLE' && snapshot.bias !== 'NEUTRAL' && snapshot.bias !== side;
  const macroMode = macroContext.mode;
  const macroUnavailable = [macroContext.primary, macroContext.secondary, macroContext.confirmation].some((x) => x.bias === 'UNAVAILABLE');
  const macroVeto = cfg.mtfEnabled && macroMode === 'STRICT'
    ? (macroUnavailable || [macroContext.primary, macroContext.secondary, macroContext.confirmation].some((x) => x.bias !== side))
    : (cfg.mtfEnabled && macroMode === 'BALANCED' && macroBiasOpposes(macroContext.primary) && macroBiasOpposes(macroContext.secondary));

  const flowEvidence = SharedE123Decision.paperFlowEvidence({
    strategy: route.strategyKey, reloadConfirmed: route.reloadConfirmed,
    proof:route.paperTrigger,bar:barInfo.closedBar,inputs:nativeInputs,entry:curPrice,side,tf,
    minimum:cfg.minTakerRatio,minOiTrend:cfg.minOiTrend,
    macroCause: Boolean((route.strategyKey === 'E2' ? !macroVeto : accum.hasHtfAccum) && btcSupportsSide)
  });
  const deskTakerGate = SharedE123Decision.evaluateTakerContext(flowEvidence);

  const vec8 = buildFeatureVec8FromEngine(side, coinObj, stats);
  const mlProb = predictStrategySpecialistMlProb(mlModel, side, vec8, fClosed?.vec16, extras.brain16d, route.strategyKey);

  let riskPlan = null;
  if (!riskPlan && ADAPTIVE_RISK_MOD?.computePersonalizedTradePlan) {
    riskPlan = ADAPTIVE_RISK_MOD.computePersonalizedTradePlan({
      symbol: sym,
      side,
      tf,
      entryPrice: curPrice,
      rawStopPrice: trapAudit?.plan?.stop || closedLive?.livePlan?.stop,
      atr: barInfo.atr14,
      candles: candlesTf,
      feature: fClosed,
      coinEas: coinObj,
      btcEas: extras.btcEas || {},
      btcRegime,
      liqSnap,
      isBinanceAlpha: alphaInfo.isAlpha,
      isPerpOnly: alphaInfo.isPerpOnly,
      exchangeMaxLev: alphaInfo.exchangeMaxLev,
      score: route.approved ? 72 : 0,
      mlProb,
      capitalUsd: cfg.capitalUsd,
      riskPerTradePct: cfg.riskPerTradePct,
      userMaxLev: cfg.leverage,
      beTriggerInput: cfg.beTriggerRoePct,
      partialTriggerRoePct: cfg.partialTriggerRoePct
    });
  }

  const requestedStopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
  if (riskPlan && riskPlan.feasible !== false && requestedStopMode !== 'STRUCTURAL') {
    const rawStopPct = requestedStopMode === 'FIXED_PCT'
      ? Number(cfg.stopFixedPct || cfg.maxStopPct)
      : (barInfo.atrPct * Number(cfg.stopAtrMult || 1.5));
    const appliedStopPct = clamp(rawStopPct, Number(cfg.minStopPct || 0.75), Number(cfg.maxStopPct || 3));
    const oldRisk = Math.max(1e-9, Math.abs(curPrice - Number(riskPlan.stop || 0)));
    const oldTargetDistance = Math.abs(Number(riskPlan.target || curPrice) - curPrice);
    const rr = Number(riskPlan.netRR) > 0 ? Number(riskPlan.netRR) : (oldTargetDistance / oldRisk);
    const newStop = side === 'SHORT' ? curPrice * (1 + appliedStopPct / 100) : curPrice * (1 - appliedStopPct / 100);
    const newTarget = side === 'SHORT' ? curPrice - (curPrice * appliedStopPct / 100) * Math.max(1, rr) : curPrice + (curPrice * appliedStopPct / 100) * Math.max(1, rr);
    riskPlan = Object.assign({}, riskPlan, {
      stop: newStop, target: newTarget, stopDistPct: Number(appliedStopPct.toFixed(3)),
      netRR: Number(Math.max(1, rr).toFixed(2)), stopMode: requestedStopMode
    });
  }

  const isDecoupledG5 = Boolean(riskPlan?.immuneToBtcReset ||
    (side === 'LONG' && btcRegime?.inAnyReset && eb5Val > 1.5 && eb1h >= 0));
  const inC2OrC3 = Boolean(alphaInfo.isAlpha || extras.inC3 ||
    (oiUsd >= 1500000 && oiUsd <= 42000000) ||
    (oiUsd === 0 && oiTr4h >= 3.5));
  const subBotId = (useLegacyPanel && extras.legacyPanelRow.subBotId) || assignDynamicSubBotTag(side, route.strategyKey, trapAudit?.trapType, isDecoupledG5, isFreshLtbSide, accum, {
    btcReset: btcRegime?.inAnyReset,
    eb5: eb5Val,
    eb1h,
    flipped: extras.flipped,
    rsi5: rsi5Val,
    inC2OrC3
  });

  const botEnabledByUser = cfg.enabledBots?.[subBotId] !== false;
  // For v1.4 the candidate already passed the original Super Panel BTC/sub-bot gate.
  const botAllowedByRegime = useLegacyPanel || side === 'SHORT' || isDecoupledG5 || !btcRegime?.bots ||
    (btcRegime.bots.find((b) => b.id === subBotId)?.allowed !== false);

  const isOppositeTrap = Boolean(trapAudit?.approved && trapAudit?.trapType && trapAudit.trapType !== 'NONE');
  const lastTrade = extras.lastTradeBySym?.[sym] || null;
  const reentryGate = ADAPTIVE_RISK_MOD?.evaluateStructuralReentryGate
    ? ADAPTIVE_RISK_MOD.evaluateStructuralReentryGate({
        symbol: sym,
        side,
        coinEas: coinObj,
        lastTradeBySym: extras.lastTradeBySym,
        beReentryCooldownMin: cfg.beReentryCooldownMin,
        isConfirmedOppositeTrap: isOppositeTrap
      })
    : { allowed: true, mode: 'OK', reason: 'ok' };
  const symbolCooldownGate = evaluateSymbolCooldownGate({
    side,
    nowSec: Math.floor(Date.now() / 1000),
    cooldownAtSec: extras.cooldownBySym?.[sym],
    lastTrade,
    cooldownSec: cfg.cooldownSec,
    beReentrySec: cfg.beReentrySec,
    isConfirmedOppositeTrap: isOppositeTrap
  });
  const reentryAllowed = Boolean(reentryGate.allowed && symbolCooldownGate.allowed);
  const reentryMode = !reentryGate.allowed ? reentryGate.mode : symbolCooldownGate.mode;
  const reentryReason = !reentryGate.allowed ? reentryGate.reason : symbolCooldownGate.reason;

  const isStretchedFromEma29 = side === 'LONG'
    ? barInfo.distEma29Pct > cfg.maxDistEma29Pct
    : barInfo.distEma29Pct < -cfg.maxDistEma29Pct;

  // C05 uses the five pieces of evidence. C07 cannot pick a side or supply a separate entry.
  const trapPillarsApproved = trapAudit?.pillars?.length === 5 && trapAudit.pillars.every(p => p.ok);
  const legacyTriggerApproved = Boolean(route.approved && (
    (route.isRootSetup && route.rootFivePillarsApproved) ||
    (!route.isRootSetup && (trapPillarsApproved || closedEngineConfirmed || route.rootFivePillarsApproved))
  ));

  const baseScore = Math.max(
    trapPillarsApproved ? Number(trapAudit.score || 0) : 0,
    Number((side === 'SHORT' ? closedLive?.scoreShort : closedLive?.scoreLong) || 0),
    route.approved ? 68 : 0
  ) || 62;
  const finalScore = clamp(
    Math.round(
      baseScore +
      (closedEngineConfirmed ? 5 : 0) +
      (isFreshLtbSide ? 4 : 0) +
      (adaptiveSignature.matched ? 4 : 0)
    ),
    15,
    99
  );

  // OOS is retained for diagnostics only.
  const oosApproved = resolveOosApproval({
    isRootEntry: route.isRootEntry,
    totalExec: stats.totalExec,
    minBacktestTrades: cfg.minBacktestTrades,
    oosNetPct: stats.oosNetPct,
    requireOosPositive: cfg.requireOosPositive
  });

  const mlSamplesReady = Boolean(extras.brain16d?.isRealTrainedModel || (mlModel[side === 'SHORT' ? 'short' : 'long']?.samples >= 5));
  const mlApproved = route.isRootEntry || !cfg.mlEnabled || !mlSamplesReady || mlProb >= cfg.mlMinProb;

  const decisionAt=Date.now(), structureAsOfSec=Math.floor(decisionAt/1000);
  const structureAudit = {
    paperTrigger:route.paperTrigger,
    paperKlines:{...paperKlines.audit,failure:tapeFailure},
    structure: SharedE123Decision.observePaperStructure({candles:candlesTf,tf,side,asOfSec:structureAsOfSec,atr:barInfo.atr14,entry:curPrice}),
    corridor: SharedE123Decision.observePaperCorridor({liq:liqSnap,side,entry:curPrice,stop:riskPlan?.feasible===true?Number(riskPlan.stop):null,nowMs:decisionAt,costPct:ROUNDTRIP_COST_PCT}),
    rrToTarget: riskPlan?.feasible===true ? riskPlan.netRR??null : null,
    stopAnchorCandidate: trapAudit?.plan?.stop ? (trapAudit.approved?'TRAP_CONFIRMED':'TRAP_UNCONFIRMED')
      : closedLive?.livePlan?.stop ? 'CLOSED_ENGINE' : 'STRUCTURAL_FALLBACK',
    emaWouldVeto:isStretchedFromEma29 && !route.isRootEntry,
    riskVeto:riskPlan?.vetoReason || null,
    firstEffectiveVeto:null
  };
  const executionStructureFit=SharedE123Decision.validatePaperTrigger(route.paperTrigger,{
    symbol:sym,side,tf,setup:route.strategyKey,entry:curPrice,
    stop:riskPlan?.feasible===true?Number(riskPlan.stop):undefined,asOfSec:structureAsOfSec
  });
  // Re-evaluate the PR #138 exception only for the before/after receipt.
  const reloadPhase = evaluateReloadPhase({
    phase:phaseGate, strategy:route.strategyKey, side, tf, nowMs:decisionAt,
    trends:coinObj?.__entryTrends, proof:route.paperTrigger,
    validStructure:executionStructureFit.ok, effectiveTriggerApproved:legacyTriggerApproved,
    reloadConfirmed:route.reloadConfirmed, flowApproved:deskTakerGate.approved && flowEvidence.realTaker,
    oiApproved:deskOiGate.approved, btcSupportsSide,
    riskApproved:riskPlan?.feasible===true && Number(riskPlan.netRR)>=cfg.minCorridorRR
  });
  structureAudit.reloadPhase = reloadPhase;
  let entryDecision=SharedE123Decision.decidePaperEntry({
    proof:route.paperTrigger,inputs:nativeInputs,bar:barInfo.closedBar,flowEvidence,
    routeApproved:route.approved,routeReason:route.routeVeto,symbol:sym,side,tf,
    setup:route.strategyKey,entry:curPrice,nowMs:decisionAt,minOiTrend:cfg.minOiTrend,
    stop:riskPlan?.feasible===true?Number(riskPlan.stop):undefined,
    previousRange:SharedE123Decision.observePaperRange(sym,side,tf,nativeInputs,decisionAt),
    previous:{phase:reloadPhase.approved,median:median20Gate.approved,
      trigger:route.approved?legacyTriggerApproved:null,
      rejected:side==='LONG'?curPrice<barInfo.closedBar.close:curPrice>barInfo.closedBar.close}
  });
  if (useLegacyPanel) {
    const receipt=legacyEntry.receipt||null;
    const fit=validateLegacyPaper(receipt,{symbol:sym,side,tf,setup:route.strategyKey,
      entry:curPrice,stop:Number(riskPlan?.stop),nowMs:decisionAt});
    const corridor=structureAudit.corridor;
    const book=Array.isArray(liqSnap?.topAskWalls)?liqSnap.topAskWalls:[];
    const legacyAskWall= corridor.status==='OBSERVED' && corridor.sameContract && corridor.roomRR<1.25 &&
      book.some(w=>w?.isFirm===true && w.isSpoofSuspect!==true && Number(w.price)===corridor.wallPrice &&
        Number(w.usd)>55000 && Array.isArray(w.exchanges) && w.exchanges.length===1 && w.exchanges[0]==='BINANCE_PERP');
    const status=legacyEntry.status==='DATA_UNAVAILABLE'?'DATA_UNAVAILABLE':
      route.approved&&fit.ok&&!legacyAskWall?'QUALIFIED':'ANALYSIS_VETO';
    structureAudit.legacyReceipt=receipt;
    structureAudit.legacyCandidates=legacyEntry.candidates||null;
    entryDecision={version:'paper-v14-intrabar-1',symbol:sym,tf,side,setup:route.strategyKey,
      approved:status==='QUALIFIED',selected:true,triggered:Boolean(receipt),status,
      reason:legacyAskWall?'LEGADO_V14_PAREDE_ASK':
        (status==='QUALIFIED'?'LEGADO_V14_INTRABAR':route.routeVeto||fit.reason),
      eventId:receipt?.eventId??null,triggerCloseSec:null,triggerKind:receipt?.kind??null,
      observedMs:receipt?.observedMs??null,data:legacyEntry.data||null,
      changed:[],flow:{approved:null,mode:'V14_PER_SETUP',observed:legacyEntry.data?.taker??null}};
  }
  structureAudit.entryDecision=entryDecision;
  const effectiveTriggerApproved=entryDecision.approved;
  // Keep the independent LSR, funding, OI, BTC and corridor evidence on
  // their existing paths. Only the repeated candle proof is redundant.
  const rootContext=route.rootPillars.every(p=>p.id==='ABSORPTION'||p.ok);
  const trapContext=trapAudit?.pillars?.length===5 &&
    trapAudit.pillars.every(p=>p.id==='P3_TRAP_TRIGGER'||p.ok);
  const contextApproved=route.isRootSetup ? rootContext : (rootContext||trapContext||closedEngineConfirmed);
  const structuredEmaException = isStretchedFromEma29 && !route.isRootEntry && riskPlan?.feasible===true &&
    SharedE123Decision.canUseStructureInsteadOfEma({
      strategy:route.strategyKey,side,tf,structure:SharedE123Decision.paperTriggerForRisk(route.paperTrigger),corridor:structureAudit.corridor,
      entry:curPrice,stop:Number(riskPlan.stop),rrToTarget:Number(riskPlan.netRR),minimum:Number(cfg.minCorridorRR),
      baseDistAtr:route.distBaseAtr,routeApproved:effectiveTriggerApproved,flowApproved:deskTakerGate.approved,nowMs:decisionAt,
      routeTriggerOpenSec:barInfo.closedBar.time
    });
  structureAudit.emaException = structuredEmaException;

  let veto = null;
  if (entryDecision.status==='DATA_UNAVAILABLE') veto=tapeFailure||entryDecision.reason;
  else if (!useLegacyPanel && macroVeto) veto = macroMode === 'STRICT'
    ? 'macro_mtf_nao_alinhado_1d_4h_1h'
    : 'macro_mtf_4h_1d_contra_operacao';
  else if (!botEnabledByUser) veto = `bot_${subBotId}_desligado_desk`;
  else if (!botAllowedByRegime) veto = `btc_reset_bloqueou_${subBotId}_correlacionada`;
  else if (!reentryAllowed) veto = reentryReason;
  else if (!effectiveTriggerApproved) veto=entryDecision.reason;
  else if (!useLegacyPanel && !contextApproved) veto=route.isRootSetup
    ? 'contexto_raiz_'+route.rootPillars.find(p=>p.id!=='ABSORPTION'&&!p.ok)?.id
    : 'contexto_'+(trapAudit?.pillars?.find(p=>p.id!=='P3_TRAP_TRIGGER'&&!p.ok)?.id||'indisponivel');
  else if (riskPlan && !riskPlan.feasible) veto = riskPlan.vetoReason || 'risco_inviavel';
  else if (!riskPlan || Number(riskPlan.netRR) < cfg.minCorridorRR) veto = `rr_ao_alvo_surf_inferior_${cfg.minCorridorRR}R(${riskPlan?.netRR ?? 'indisponivel'})`;
  else if (!useLegacyPanel && isStretchedFromEma29 && !route.isRootEntry && !structuredEmaException) veto = `Distância EMA29 ${fmtSigned(barInfo.distEma29Pct, 2)}% acima do limite Desk ${cfg.maxDistEma29Pct}%`;
  else if (!useLegacyPanel) {
    const reqSc = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
    if (!route.isRootEntry && finalScore < reqSc) veto = `score(${finalScore}<${reqSc})`;
    else if (!mlApproved) veto = `ml_${route.strategyKey}_veto(${mlProb}%<${cfg.mlMinProb}%)`;
    else if (extras.radarAutoLoopOnly && prelimSide === 'LONG' && !adaptiveRadarQualified) {
      veto = 'radar_adaptive_a_plus_veto(' + adaptiveEffectiveScore + '<' + Number(cfg.radarAdaptiveMinScoreAPlus || 74) + ')';
    }
  }



  const effLev = cfg.adaptiveLeverageEnabled
    ? clamp(Number(riskPlan?.leverage) || 1, 1, cfg.leverage)
    : cfg.leverage;
  const entry = curPrice;
  const stop = Number(riskPlan?.stop) || (side === 'LONG' ? entry * 0.982 : entry * 1.018);
  const stopDistPct = Number((((Math.abs(entry - stop) / entry) * 100)).toFixed(2));

  const dir = side === 'SHORT' ? -1 : 1;
  const beTriggerRoePct = cfg.beTriggerRoePct;
  const beLockStopPrice = entry * (1 + dir * ROUNDTRIP_COST / 2) / (1 - dir * ROUNDTRIP_COST / 2);
  const beTriggerSpotPct = Math.max(beTriggerRoePct / effLev, Math.abs(beLockStopPrice - entry) / entry * 100);
  const beTriggerPrice = entry * (1 + dir * beTriggerSpotPct / 100);
  const distance = Math.abs(entry - stop);
  const level = (key, multiple) => requestedStopMode === 'STRUCTURAL' && Number(riskPlan?.[key]) > 0
    ? Number(riskPlan[key]) : entry + dir * distance * multiple;
  const liq1 = level('liq1', 1.4);
  const liq2 = level('liq2', 2.6);
  const target = level('target', 4.5);
  const size = PaperExecution.size(entry, stop, cfg.capitalUsd, cfg.riskPerTradePct, effLev);
  const cloudSizingSnapshot = size && {
    plannedQty: size.qty, plannedNotionalUsd: size.notional, plannedMarginUsd: size.marginUsd,
    plannedMaxLossUsd: size.riskUsd, sizingEntryPrice: entry, sizingStopPrice: stop, sizingLeverage: effLev,
    sizingSource: 'PAPER_EXECUTION', sizingBasis: requestedStopMode, sizingStatus: 'SIMULATED'
  };
  if (!veto && (!size || !(riskPlan?.stop > 0) || dir * (entry - stop) <= 0 ||
      distance / entry * 100 > cfg.maxStopPct + 1e-9 || !(target > 0) ||
      dir * (liq1 - entry) <= 0 || dir * (liq2 - liq1) <= 0 || dir * (target - liq2) < 0)) {
    veto = 'plano_paper_invalido_ou_fora_do_limite';
  }

  structureAudit.firstEffectiveVeto=veto||null;
  const missingData=entryDecision.status==='DATA_UNAVAILABLE';
  const pList = Array.isArray(trapAudit?.pillars) ? trapAudit.pillars : [];
  // Historical audit votes describe evidence only. The gates above own the verdict.
  const p1Vote = !lsrAvailable ? 'WAIT' : resolvePillarAgentVote(pList[0]);
  const p2Vote = !oiAvailable ? 'WAIT' : resolvePillarAgentVote(pList[1]);
  const p4Vote = resolvePillarAgentVote(pList[3]);
  const p5Vote = resolvePillarAgentVote(pList[4]);
  const reqScore = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
  const a12 = resolveA12AgentState({
    score: finalScore,
    scoreThreshold: reqScore,
    oosApproved,
    oosNetPct: stats.oosNetPct,
    backtestTrades: stats.totalExec,
    mlProb,
    mlMinProb: cfg.mlMinProb,
    mlApproved,
    isRootEntry: route.isRootEntry
  });
  const agents12 = [
    { id: 'A1', name: `REGIME ${subBotId}`, vote: (botAllowedByRegime && botEnabledByUser) ? 'OK' : 'VETO', detail: `${btcRegime.label} (${subBotId}${isDecoupledG5 ? '·Imune' : ''})` },
    { id: 'A2', name: 'P1 MAIORIA PRESA', vote: p1Vote, detail: pList[0]?.detail || (p1Vote === 'WAIT' ? 'Pilar não retornou confirmação' : `LSR ${lsrVal.toFixed(2)}`) },
    { id: 'A3', name: 'P2 FLUXO OI REAL', vote: p2Vote, detail: pList[1]?.detail || (p2Vote === 'WAIT' ? 'Pilar não retornou confirmação' : `OI ${fmtSigned(oiEff, 2)}`) },
    { id: 'A4', name: `ROTA ${route.strategyKey}`, vote: route.approved ? 'OK' : 'VETO', detail: route.approved ? route.triggerDetail : (route.routeVeto || route.strategyTitle) },
    { id: 'A5', name: 'P4 FORÇA VS BTC', vote: p4Vote, detail: pList[3]?.detail || (p4Vote === 'WAIT' ? 'Pilar não retornou confirmação' : `5m ${fmtSigned(eb5, 1)}`) },
    { id: 'A6', name: 'P5 CORREDOR BOOK', vote: p5Vote, detail: pList[4]?.detail || (p5Vote === 'WAIT' ? 'Pilar não retornou confirmação' : 'Book OK') },
    { id: 'A7', name: 'ALAV. PERSONALIZADA', vote: !riskPlan?.feasible ? 'VETO' : isStretchedFromEma29 ? 'WAIT' : 'OK', detail: `${effLev}x (Base ${route.distBaseAtr} ATR · EMA29 ${fmtSigned(barInfo.distEma29Pct, 2, '%')})` },
    { id: 'A8', name: 'TRAVA 0x0 1M', vote: 'OK', detail: `+${beTriggerSpotPct.toFixed(2)}% Spot (+${beTriggerRoePct}% ROE)` },
    { id: 'A9', name: 'VELOCIDADE HFT', vote: !median20Gate.approved ? 'WAIT' : !(hft.trMin1 > 0) ? 'WAIT' : (route.strategyKey === 'E1' || hft.tpsRatio >= 1.05 || hft.trMin1 >= 350) ? 'OK' : 'WAIT', detail: `${hft.trMin1}/m (${hft.tpsRatio}x)` },
    { id: 'A10', name: 'REENTRADA / TAKER', vote: !reentryAllowed ? 'VETO' : useLegacyPanel ? 'WAIT' : deskTakerGate.approved ? 'OK' : deskTakerGate.mode.startsWith('WAIT_') ? 'WAIT' : 'VETO', detail: reentryMode + (useLegacyPanel ? ' · Taker por setup v1.4' : ' · Taker ' + deskTakerGate.mode) },
    { id: 'A11', name: 'LTB FRESCA (≤2V)', vote: isFreshLtbSide ? 'OK' : 'WAIT', detail: isFreshLtbSide ? '↑ Rompeu Agora (≤2v)' : `Opcional (${route.strategyKey})` },
    { id: 'A12', name: `ML ${route.strategyKey} 16D`, vote: useLegacyPanel?'WAIT':a12.vote, detail: a12.detail + (useLegacyPanel?' · diagnóstico v1.4':'') }
  ];
  const stratDisplay = `${route.strategyTitle}${alphaInfo.isAlpha ? ` · ${alphaInfo.badge}` : ''} (R${route.effRange})`;
  // Observe only after the decision. Never change veto, signal, score or position size.
  const asOfSec = Math.floor(Date.now()/1000);
  const availableFlowSeries = [
    ...(tf === '15m' ? [] : [{ tf: '15m', bars: macroByTf['15m'] }]),
    { tf, bars: candlesTf },
    ...Object.entries(macroByTf).filter(([period]) => period !== tf && period !== '15m')
      .map(([period,bars]) => ({ tf:period, bars }))
  ];
  const watch = side === 'LONG'
    ? observePerpFlow(sym, availableFlowSeries, asOfSec, cfg.minTakerRatio, extras.perpFlowBudget)
    : null;
  // Evidence and counterfactual are published only after the operational veto
  // has been decided. Neither can approve or reject the running strategy.
  let phaseEvidence = null, phaseShadow = null;
  try {
    phaseEvidence = phaseModule?.evaluateClosedPhaseEvidence?.({
      side, asOfSec, series: { ...macroByTf, [tf]: candlesTf }
    }) || null;
    phaseShadow = phaseModule?.compareSetupPhase?.({
      evidence: phaseEvidence, strategy: route.strategyKey, routeApproved: effectiveTriggerApproved,
      reloadConfirmed: route.reloadConfirmed, flowApproved: deskTakerGate.approved, legacyApproved: phaseGate.approved
    }) || null;
  } catch (error) { log('PHASE-SHADOW-WARN', String(error?.message || error)); }
  // Counterfactual telemetry only: collect baseline reasons after the veto and
  // sizing gates. The observer never supplies a signal, order or fallback.
  let entryShadow = null;
  try {
    const confirmedPhaseMatches = tf === '5m' && phaseEvidence?.phase === phaseGate.actual &&
      phaseEvidence?.close5mSec === barInfo.closedBar?.time + 300;
    const corridor = structureAudit.corridor;
    entryShadow = observePaperEntryComparison({
      symbol:sym,side,tf,asOfSec:structureAsOfSec,candles:candlesTf,native15m:macroByTf['15m'],
      baseline:{
        strategy:route.strategyKey,verdict:veto?'VETOED':'APPROVED',firstVeto:veto,
        triggerCloseSec:barInfo.closedBar?.time + ({'5m':300, '15m':900}[tf] || 0),
        structureStatus:route.paperTrigger?.status,structureReason:route.paperTrigger?.reason
      },
      checks:{
        phase:phaseGate.checked ? phaseGate.approved : undefined,
        sharedPhase:phaseGate.checked && confirmedPhaseMatches ? phaseGate.approved : undefined,
        flow:flowEvidence.realTaker && Number.isFinite(deskTakerGate.observed) ? deskTakerGate.approved : undefined,
        risk:typeof riskPlan?.feasible==='boolean' ? riskPlan.feasible : undefined,
        corridor:corridor?.status==='OBSERVED'&&corridor.sameContract===true&&Number.isFinite(corridor.roomRR)
          ? corridor.roomRR>=cfg.minCorridorRR : undefined,
        macro:cfg.mtfEnabled && !macroUnavailable ? !macroVeto : undefined,
        eligibility:botEnabledByUser&&botAllowedByRegime&&reentryAllowed
      }
    });
  } catch (error) { log('ENTRY-SHADOW-WARN', String(error?.message || error)); }
  const radarEntry = {
    phaseEvidence, phaseShadow, structureAudit, entryShadow,
    liquidityWatch: watch && {
      ...watch,
      oiTrend5m:oi5Raw, lsr5m:lsrAvailable ? lsrRaw : null,
      entryConfluence: LiquidityWatch.confluence(watch, {
        verdict:veto ? 'VETOED' : 'APPROVED', trigger:effectiveTriggerApproved, agents:agents12,
        oiTrend5m:oi5Raw, lsr5m:lsrRaw, tradesRatio:median20Gate.ratio
      })
    },
    symbol: sym,
    price: curPrice,
    tf,
    profileTimeframe,
    surfPresetVersion: 2,
    partial1Pct: cfg.partialTakePct,
    partial2Pct: Math.min(cfg.partialTakePct, 100 - cfg.partialTakePct),
    side,
    phase: phaseLabel,
    phaseScore: Number(phaseInfo.score) || 0,
    strategyKey: route.strategyKey,
    strategyBucket: route.strategyBucketId,
    subBotId,
    immuneToBtcReset: isDecoupledG5,
    trapType: trapAudit?.trapType || route.strategyBucketId,
    tier: riskPlan?.tier || 'MIDCAP_MOMENTUM',
    leverage: effLev,
    expectedStopRoePct: Number((-(stopDistPct + ROUNDTRIP_COST_PCT) * effLev).toFixed(1)),
    beTriggerSpotPct,
    beTriggerRoePct,
    isBinanceAlpha: alphaInfo.isAlpha,
    alphaBadge: alphaInfo.badge,
    accumLabel: `R${route.effRange}`,
    ltbBroken: isFreshLtbSide,
    distBaseAtr: route.distBaseAtr,
    distEma29Pct: barInfo.distEma29Pct,
    score: finalScore,
    scoreThreshold: side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong,
    mlProb,
    oiEff,
    lsr5: lsrVal,
    tps1: hft.tps1,
    trMin1: hft.trMin1,
    tpsRatio: hft.tpsRatio,
    atrPct: barInfo.atrPct,
    verdict: missingData ? 'DATA_UNAVAILABLE' : veto ? 'VETOED' : 'APPROVED',
    monitoringState: SharedE123Decision.monitoringState(veto || riskPlan?.vetoReason, side === 'LONG' ? curPrice < barInfo.closedBar.close : curPrice > barInfo.closedBar.close),
    vetoReason: veto || `APROVADA ${route.strategyKey} (${effLev}x · Base ${route.distBaseAtr} ATR)`,
    strategyName: stratDisplay,
    stats: {
      totalExec: Number(stats.totalExec || 0),
      winRate: Number(stats.winRate || 0),
      oosNetPct: Number((stats.oosNetPct || 0).toFixed(1))
    },
    audit: {
      routeApproved: Boolean(route.approved),
      scoutedBucket:route.scoutedBucket,
      routeVeto: route.routeVeto || null,
      isRootEntry: Boolean(route.isRootEntry),
      macroRange: route.macroRange,
      macroOk: Boolean(route.macroOk),
      boxPosFrac: route.boxPosFrac,
      sharedPaperDecision: Boolean(route.sharedPaperDecision),
      rootFivePillars: route.rootPillars || [],
      lsrAvailable,
      oiAvailable,
      fundingAvailable: fundingRate !== null && Number.isFinite(Number(fundingRate)),
      effectiveTriggerApproved,
      trapApproved: Boolean(trapAudit?.approved),
      trapVetoReason: trapAudit?.vetoReason || null,
      trapPillars: pList.map((pillar) => ({
        id: pillar.id, name: pillar.name, ok: Boolean(pillar.ok),
        pts: Number(pillar.pts) || 0, detail: String(pillar.detail || '').slice(0, 180)
      })),
      rsi5: Number.isFinite(rsi5Val) ? rsi5Val : null,
      oiTr4h: Number.isFinite(oiTr4h) ? oiTr4h : null,
      btcRegime: btcRegime?.code || btcRegime?.label || null,
      oosApproved: Boolean(oosApproved),
      mlApproved: Boolean(mlApproved),
      mlSamplesReady,
      scoreThreshold: side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong,
      phase: phaseLabel,
      phaseScore: Number(phaseInfo.score) || 0,
      phaseGateApproved: reloadPhase.approved,
      phaseMode: 'DIAGNOSTIC', median20Mode: 'DIAGNOSTIC',
      legacyPhaseGateApproved: phaseGate.approved,
      reloadPhase,
      phaseMinRequired: phaseGate.required,
      median20Approved: median20Gate.approved,
      tradesMedian20Ratio: median20Gate.ratio,
      deskOiGate,
      deskTakerGate, flowEvidence,
      entryPolicy:useLegacyPanel?'PAPER_LEGACY_V14_INTRABAR':'PAPER_CLOSED_STRUCTURE',
      directionalOiTrend,
      directionalTakerRatio,
      isStretchedFromEma29: Boolean(isStretchedFromEma29),
      reentryAllowed,
      reentryReason: reentryReason || null,
      symbolCooldownAllowed: Boolean(symbolCooldownGate.allowed),
      symbolCooldownMode: symbolCooldownGate.mode,
      symbolCooldownRemainingSec: Number(symbolCooldownGate.remainingSec) || 0,
      macroContext,
      macroVeto: Boolean(macroVeto),
      adaptiveRadar: {
        profileUsed: Boolean(learnedProfile),
        trainedTimeframe: profileTimeframe,
        profileCompatible: layers.profileCompatible,
        profileStatus: learnedProfile?.status || null,
        bestTf: learnedProfile?.bestTf || null,
        confidence: Number(learnedProfile?.confidence) || null,
        strategyId: learnedProfile?.dnaSpec?.id || learnedProfile?.rawStrategyId || null,
        signatureMatched: Boolean(adaptiveSignature.matched),
        signatureScore: Number(adaptiveSignature.score) || 0,
        signatureDetails: adaptiveSignature.details || [],
        effectiveScore: adaptiveEffectiveScore,
        minimumScore: Number(cfg.radarAdaptiveMinScoreAPlus || 74),
        directTrigger: Boolean(adaptiveLiveStatus?.directTrigger),
        neuralVerdict: adaptiveLiveStatus?.neural16D?.verdict || null,
        exhausted: isAdaptiveRadarExhaustion(adaptiveLiveFeature, 8),
        qualified: adaptiveRadarQualified,
        oiPoints: adaptiveDerivatives.oiPoints.length,
        lsrPoints: adaptiveDerivatives.lsrPoints.length,
        derivativePeriod: adaptiveDerivatives.period || null
      }
    },
    plan: { valid:riskPlan?.feasible===true, entry, stop:riskPlan?.feasible===true?stop:null, liq1, liq2, target, stopDistPct:riskPlan?.feasible===true?stopDistPct:null, stopMode: requestedStopMode, approxLiqPrice: riskPlan?.approxLiqPrice || null, sizingSnapshot: cloudSizingSnapshot },
    macroContext,
    agents12,
    ts: Date.now()
  };

  if (veto) return { signal:null,veto,radarEntry,auditTf:tf,
    ...(missingData?{coverageStatus:'DATA_UNAVAILABLE',paperKlineAudit:structureAudit.paperKlines}:{}) };

  return {
    veto: null,
    radarEntry,
    signal: {
      symbol: sym,
      side,
      strategyKey: route.strategyKey,
      strategyBucket: route.strategyBucketId,
      phase: phaseLabel,
      phaseScore: Number(phaseInfo.score) || 0,
      subBotId,
      immuneToBtcReset: isDecoupledG5,
      isRootEntry: Boolean(route.isRootEntry),
      oiTrend: oiAvailable ? oiEff : undefined,
      oiAvailable: Boolean(oiAvailable),
      takerRatio: Number.isFinite(directionalTakerRatio) ? directionalTakerRatio : undefined,
      distEma29Pct: Number(barInfo.distEma29Pct),
      signalMetrics: {
        oiTrend: oiAvailable ? oiEff : undefined,
        takerRatio: Number.isFinite(directionalTakerRatio) ? directionalTakerRatio : undefined,
        distEma29Pct: Number(barInfo.distEma29Pct),
        phase: phaseLabel
      },
      decouplingReason: riskPlan?.decouplingReason || '',
      trapType: radarEntry.trapType,
      tier: riskPlan?.tier || 'MIDCAP_MOMENTUM',
      tf,
      profileTimeframe,
      macroContext,
      layers,
      stopMode: requestedStopMode,
      surfPresetVersion: 2,
      partial1Pct: cfg.partialTakePct,
      partial2Pct: Math.min(cfg.partialTakePct, 100 - cfg.partialTakePct),
      leverage: effLev,
      expectedStopRoePct: radarEntry.expectedStopRoePct,
      approxLiqPrice: riskPlan?.approxLiqPrice || null,
      approxLiqDistPct: riskPlan?.approxLiqDistPct || null,
      entry,
      stop,
      stopDistPct,
      beTriggerSpotPct,
      beTriggerRoePct,
      beTriggerPrice,
      beLockStopPrice,
      liq1,
      liq2,
      target,
      atrPct: barInfo.atrPct,
      isBinanceAlpha: alphaInfo.isAlpha,
      alphaBadge: alphaInfo.badge,
      accumLabel: `R${route.effRange}`,
      trMin1: hft.trMin1,
      tpsRatio: hft.tpsRatio,
      oiEff,
      eb5,
      lsrVal,
      score: finalScore,
      mlProb,
      ltbBroken: isFreshLtbSide,
      reentryMode,
      strategyName: stratDisplay,
      stats: radarEntry.stats,
      signalAudit: radarEntry,
      paperTrigger:route.paperTrigger,
      decisionContract: radarEntry,
      agents12: Array.isArray(radarEntry.agents12) ? radarEntry.agents12.slice(0, 12) : [],
      rootPillars: radarEntry.audit?.rootFivePillars || [],
      trapPillars: radarEntry.audit?.trapPillars || [],
      plan: radarEntry.plan,
      reasons: [radarEntry.vetoReason, radarEntry.audit?.routeVeto, radarEntry.audit?.trapVetoReason, ...(radarEntry.audit?.adaptiveRadar?.signatureDetails || [])].filter(Boolean),
      vec8,
      vec16: Array.isArray(fClosed?.vec16) ? fClosed.vec16 : null
    }
  };
}

/* =========================================================================
 * 9. GESTÃO DE POSIÇÕES ABERTAS: ESCUDO DINÂMICO G5 + 0x0 PELO HIGH/LOW 1M
 * ========================================================================= */
function resolveCloudSizingSnapshot(riskPlan, stopMode = 'STRUCTURAL') {
  if (String(stopMode || 'STRUCTURAL').toUpperCase() !== 'STRUCTURAL') return null;
  if (!riskPlan || riskPlan.feasible === false || !riskPlan.sizing) return null;

  const sizing = riskPlan.sizing;
  const sourceQty = Number(sizing.qty);
  const plannedNotionalUsd = Number(sizing.notionalUsd);
  const sizingEntryPrice = Number(riskPlan.entry);
  const plannedQty = plannedNotionalUsd / sizingEntryPrice;
  const plannedMarginUsd = Number(sizing.marginUsd);
  const plannedMaxLossUsd = Number(sizing.maxLossUsd);
  const sizingStopPrice = Number(riskPlan.stop);
  const sizingLeverage = Number(riskPlan.leverage);
  const values = [sourceQty, plannedQty, plannedNotionalUsd, plannedMarginUsd, plannedMaxLossUsd, sizingEntryPrice, sizingStopPrice, sizingLeverage];
  if (!values.every((value) => Number.isFinite(value) && value > 0)) return null;

  return {
    plannedQty,
    plannedNotionalUsd,
    plannedMarginUsd,
    plannedMaxLossUsd,
    sizingEntryPrice,
    sizingStopPrice,
    sizingLeverage,
    sizingSource: 'ADAPTIVE_RISK_PLAN',
    sizingBasis: 'STRUCTURAL_STOP',
    sizingStatus: 'SIMULATED_PLAN_ONLY'
  };
}

function calcCombinedRoe(w, exitPx, cfg) {
  const lev = Math.max(1, Number(w.leverage || cfg.leverage));
  const rawRemPct = w.side === 'SHORT'
    ? ((w.entry - exitPx) / w.entry) * 100
    : ((exitPx - w.entry) / w.entry) * 100;
  const remRoePct = Number(w.surfPresetVersion) === 2
    ? PaperExecution.leg(w.side, w.entry, exitPx, 1).netUsd / w.entry * 100 * lev
    : (rawRemPct - ROUNDTRIP_COST_PCT) * lev;
  const remWeight = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 1.0;
  const totalRoePct = Number(w.realizedRoePct || 0) + (remWeight * remRoePct);
  return { totalRoePct, totalNetPct: totalRoePct / lev };
}

function trainMlFromClosedTrade(mlModel, tradeRec) {
  if (!mlModel || !tradeRec || !Number.isFinite(tradeRec.roePct) ||
      !Number.isFinite(tradeRec.netPct) || !['LONG', 'SHORT'].includes(tradeRec.side) ||
      !Array.isArray(tradeRec.vec8) || tradeRec.vec8.length !== FEATURE_NAMES.length ||
      !tradeRec.vec8.every(Number.isFinite)) return null;
  const direction = tradeRec.side.toLowerCase();
  const strategy = mlModel.byStrategy?.[tradeRec.strategyKey]?.[direction];
  const roe = tradeRec.roePct;
  const net = tradeRec.netPct;
  if (roe * net < 0) return null;
  if (strategy) updateModel(strategy, tradeRec, roe, net);
  return updateModel(mlModel[direction], tradeRec, roe, net);
}

function updateModel(b, tradeRec, roe, net) {
  let outcome = 'BE_SCRATCH', y = null, lr = 0.08;

  if (roe >= 22 && net > 0) { outcome = 'MEGA_WIN'; y = 1.0; lr = 0.13; b.wins++; b.megaWins++; b.lossStreak = 0; }
  else if (roe >= 3.0 && net > 0) { outcome = 'WIN'; y = 1.0; lr = 0.09; b.wins++; b.lossStreak = 0; }
  else if (roe <= -3.5 && net < 0) { outcome = 'LOSS_TRAP'; y = 0.0; lr = 0.11; b.losses++; b.lossStreak = (b.lossStreak || 0) + 1; }
  else b.breakevens++;

  b.totalRoePct = Number(((b.totalRoePct || 0) + roe).toFixed(2));
  b.updatedAt = Date.now();
  if (y !== null) {
    let z = Number(b.bias) || 0;
    for (let i = 0; i < FEATURE_NAMES.length; i++) z += tradeRec.vec8[i] * b.weights[i];
    const err = y - (1 / (1 + Math.exp(-clamp(z, -6, 6))));
    b.bias = Number(clamp(b.bias + lr * err * 0.5, -1.5, 1.5).toFixed(4));
    for (let i = 0; i < FEATURE_NAMES.length; i++) {
      b.weights[i] = Number(clamp(b.weights[i] + lr * err * tradeRec.vec8[i] - 0.008 * (b.weights[i] - 0.35), -0.5, 2.2).toFixed(4));
    }
    b.samples++;
  }
  return outcome;
}

function recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState, closedAt=Date.now()) {
  const res = calcCombinedRoe(w, exitPx, cfg);
  const nowSec = Math.floor(closedAt / 1000);
  const rec = {
    id: String(w.id || cloudPaperPositionId(sym, w)),
    symbol: sym,
    side: w.side,
    strategyKey: w.strategyKey || 'E1',
    strategyBucket: w.strategyBucket || 'E1_WAVE_START',
    subBotId: w.subBotId || 'G1',
    trapType: w.trapType || 'NONE',
    isBinanceAlpha: Boolean(w.isBinanceAlpha),
    setupTag: w.setupTag || `Multi-Strategy v${VERSION}`,
    sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
    signalId: w.signalId || null,
    discoverySources: w.discoverySources || [],
    telegramMessageId: w.telegramMessageId || null,
    signalCycle: w.signalCycle ?? null,
    signalScore: w.signalScore ?? null,
    signalScoreThreshold: w.signalScoreThreshold ?? null,
    signalMlProb: w.mlProb ?? null,
    signalStats: w.signalStats || null,
    signalMetrics: w.signalMetrics || null,
    signalAudit: w.signalAudit || null,
    leverage: Number(w.leverage || cfg.leverage),
    plannedQty: Number(w.sizingSnapshot?.plannedQty) || null,
    plannedNotionalUsd: Number(w.sizingSnapshot?.plannedNotionalUsd) || null,
    plannedMarginUsd: Number(w.sizingSnapshot?.plannedMarginUsd) || null,
    plannedMaxLossUsd: Number(w.sizingSnapshot?.plannedMaxLossUsd) || null,
    sizingStopPrice: Number(w.sizingSnapshot?.sizingStopPrice) || null,
    sizingSource: w.sizingSnapshot?.sizingSource || null,
    sizingBasis: w.sizingSnapshot?.sizingBasis || null,
    sizingStatus: w.sizingSnapshot?.sizingStatus || 'UNAVAILABLE',
    entry: w.entry,
    exit: exitPx,
    stop: w.stop,
    initialStop: Number(w.initialStop || w.stop),
    finalStop: Number(w.stop),
    phase: w.phase || null,
    signalReasons: Array.isArray(w.signalReasons) ? w.signalReasons.slice(0, 12) :
      (Array.isArray(w.signalAudit?.reasons) ? w.signalAudit.reasons.slice(0, 12) : []),
    signalNeuralVerdict: w.signalNeuralVerdict || '',
    partialTaken: Boolean(w.partialTaken),
    partialStage: Number(w.partialStage) || 0,
    surfStage: Number(w.surfStage) || 0,
    surfPresetVersion: Number(w.surfPresetVersion) || 0,
    profileTimeframe: w.profileTimeframe || null,
    tf: w.tf || w.profileTimeframe || null,
    targetTouched: Boolean(w.targetTouched),
    realizedRoePct: Number((w.realizedRoePct || 0).toFixed(2)),
    beLocked: Boolean(w.beLocked),
    vacWarned: Boolean(w.vacWarned),
    mfePct: Number((w.mfePct || 0).toFixed(2)),
    maePct: Number((w.maePct || 0).toFixed(2)),
    netPct: Number(res.totalNetPct.toFixed(2)),
    roePct: Number(res.totalRoePct.toFixed(2)),
    vec8: Array.isArray(w.vec8) ? w.vec8 : null,
    vec16: Array.isArray(w.vec16) ? w.vec16 : null,
    mlProbAtEntry: w.mlProb || null,
    mlEntryV3: w.mlEntryV3 || null,
    openedSec: w.openedSec || 0,
    telegramEntryStatus: String(w.telegramEntryStatus || 'untracked'),
    telegramEntrySentAt: Number(w.telegramEntrySentAt) || 0,
    closedSec: nowSec,
    closedAt,
    reason
  };
  if (Number(w.surfPresetVersion) === 2 && rec.plannedQty > 0) {
    const legs = w.partials || [];
    const tail = PaperExecution.leg(w.side, w.entry, exitPx, rec.plannedQty * w.remWeight);
    rec.partials = legs;
    if(w.paperFundingDiary)rec.paperFundingDiary=w.paperFundingDiary;
    rec.qtyInitial = rec.qtyClosed = rec.plannedQty;
    rec.realizedUsd = legs.reduce((sum, leg) => sum + leg.netUsd, 0);
    rec.grossUsd = legs.reduce((sum, leg) => sum + leg.grossUsd, tail.grossUsd);
    rec.feesUsd = legs.reduce((sum, leg) => sum + leg.feesUsd, tail.feesUsd);
    rec.netUsd = rec.grossUsd - rec.feesUsd;
    tgState.realizedPaperUsd = (tgState.realizedPaperUsd || 0) + rec.netUsd;
    paperDay(tgState).closedPnlUsd += rec.netUsd;
    rec.notionalInitial = rec.plannedNotionalUsd;
    rec.marginUsd = rec.plannedMarginUsd;
  }
  rec.mlOutcome = /MANUAL RESET SESSÃO PAPER/.test(reason)?'N/A':trainMlFromClosedTrade(tgState.mlModel, {
    ...rec, roePct: res.totalRoePct, netPct: res.totalNetPct
  }) || 'N/A';
  if (tgState.mlModel?.symbolMemory&&!/MANUAL RESET SESSÃO PAPER/.test(reason)) {
    const memory = tgState.mlModel.symbolMemory;
    const prior = memory[sym] || {};
    memory[sym] = {
      ...prior, closed: (prior.closed || 0) + 1, netSumPct: (prior.netSumPct || 0) + res.totalNetPct,
      lastStrategy: rec.strategyKey, lastMfePct: rec.mfePct, lastMaePct: rec.maePct,
      lastOutcome: rec.mlOutcome, updatedAt: rec.closedAt
    };
  }

  if(Number(tgState.lastTradeBySym?.[sym]?.closedSec||0)<=nowSec){
    tgState.lastTradeBySym = (tgState.lastTradeBySym && typeof tgState.lastTradeBySym === 'object') ? tgState.lastTradeBySym : {};
    const surfExit=surfExitEvidence(w,rec,exitPx,reason);
    const episodeSessionId=w.sizingSnapshot?.paperSessionId;
    const episode=compactClose({status:'CLOSED',source:'PAPER_CLOUD',side:w.side,paperSessionId:episodeSessionId,
      id:rec.id,symbol:sym,closedAt:rec.closedAt,closeRecord:{snapshot:w,exit:exitPx,netUsd:rec.netUsd,reason}},episodeSessionId,Date.now());

    if(episode){try{const peak=captureClosedPeak(episode,paperUsdmStream,rec.closedAt);if(peak)episode.nativePeak=peak;}catch(_){/* no fabricated peak */}}
    tgState.lastTradeBySym[sym] = {
      ...(surfExit?{surfExit}:{}),
      ...(episode?{episode,episodeSessionId}:{}),
      side: w.side,
      roePct: rec.roePct,
      beLocked: rec.beLocked,
      reason,
      closedSec: nowSec
    };

    tgState.secondChanceBySym = (tgState.secondChanceBySym && typeof tgState.secondChanceBySym === 'object') ? tgState.secondChanceBySym : {};
    if (Math.abs(rec.roePct) < 0.05 && rec.beLocked) {
      tgState.cooldownBySym[sym] = nowSec - Math.max(0, cfg.cooldownSec - cfg.beReentrySec);
      tgState.secondChanceBySym[sym] = { exitedAtSec: nowSec, prevEntry: w.entry, side: w.side };
    } else {
      tgState.cooldownBySym[sym] = nowSec;
      delete tgState.secondChanceBySym[sym];
    }
    const reentry = openWatch(w,rec,exitPx,reason);
    if(reentry)tgState.secondChanceBySym[sym]={...(tgState.secondChanceBySym[sym]||{}),watch:reentry};
  }

  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.history.unshift(rec);
  if (tgState.history.length > 200) tgState.history.length = 200;
  recordSignalOutcome(tgState, rec);
  return rec;
}


async function closeCanonicalCloudPosition(sym, w, exitPx, reason, cfg, tgState, options) {
  if (!w || w.closeInProgress) return { ok: false, reason: 'fechamento_cloud_em_andamento' };
  w.closeInProgress = true;
  const positionId = cloudPaperPositionId(sym, w);
  try {
    const ledger = getPaperLedger();
    if (!ledger) throw new Error('ledger_paper_indisponivel');
    const roe = calcCombinedRoe(w, exitPx, cfg);
    const finalSnapshot = Object.assign({}, w, {
      id: positionId,
      symbol: sym,
      source: 'PAPER_CLOUD',
      lastPrice: exitPx
    });
    const result = await ledger.closePosition(positionId, {
      exit: exitPx,
      reason,
      roePct: roe.totalRoePct,
      netPct: roe.totalNetPct,
      netUsd: w.sizingSnapshot?.paperSessionId
        ? Number((Number(w.realizedUsd||0)+PaperExecution.leg(w.side,w.entry,exitPx,Number(w.qtyOpen??(w.sizingSnapshot.plannedQty*w.remWeight))).netUsd).toFixed(8))
        : Number(((roe.totalRoePct / 100) * Number(w.sizingSnapshot?.plannedMarginUsd || w.marginUsd || 0)).toFixed(2)),
      source: 'PAPER_CLOUD',
      signalId: w.signalId || null,
      snapshot: finalSnapshot
    }, options);
    if (!result.ok) throw new Error(result.reason || 'fechamento_canonico_recusado');

    const watcher = tgState.watching?.[sym];
    if (watcher && cloudPaperPositionId(sym, watcher) === positionId) delete tgState.watching[sym];
    if (options?.paperExit && result.idempotent) {
      return { ok: true, idempotent: true, record: result.position?.closeRecord?.history || null };
    }
    const history = Array.isArray(tgState.history) ? tgState.history : [];
    const alreadyRecorded = history.find((record) => String(record.id) === String(positionId));
    const record = alreadyRecorded || recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState, result.position?.closedAt);
    if (ledger && typeof ledger.attachCloseHistory === 'function') {
      try { await ledger.attachCloseHistory(positionId, record); }
      catch (historyError) { log('PAPER-LEDGER-HISTORY-WARN', `${sym}: ${historyError?.message || historyError}`); }
    }
    w.closeSyncPending = false;
    return { ok: true, idempotent: Boolean(alreadyRecorded || result.idempotent), record };
  } catch (error) {
    w.closeInProgress = false;
    w.closeSyncPending = true;
    log('LEDGER-CLOSE-WARN', `${sym}: ${error?.message || error}`);
    return { ok: false, reason: error?.message || String(error) };
  }
}

function findRecentConfirmedPivot(candles, side) {
  if (!Array.isArray(candles) || candles.length < 8) return null;
  const closed = candles.slice(0, -1);
  for (let i = closed.length - 3; i >= Math.max(2, closed.length - 24); i--) {
    let confirmed = true;
    for (let n = 1; n <= 2; n++) {
      if (side === 'LONG') {
        if (!(closed[i].low < closed[i - n].low && closed[i].low <= closed[i + n].low)) confirmed = false;
      } else if (!(closed[i].high > closed[i - n].high && closed[i].high >= closed[i + n].high)) confirmed = false;
    }
    if (confirmed) return Number(side === 'LONG' ? closed[i].low : closed[i].high);
  }
  return null;
}

async function manageFractalSurfPosition(sym, w, coin, px, favPct, lev, nowSec, maxHoldSec, btcRegime, stdCoins, liq24x7, cfg, tgState) {
  const dir = w.side === 'SHORT' ? -1 : 1;
  const minuteBars = await fetchKlinesResilient(sym, '1m', 30);
  const nextFullMinute = (Math.floor(Number(w.stopUpdatedAtSec || w.openedSec || nowSec) / 60) + 1) * 60;
  const postStopClosedBars = Array.isArray(minuteBars)
    ? minuteBars.slice(0, -1).filter((bar) => Number(bar.time) >= nextFullMinute)
    : [];
  const stopHit = dir === 1
    ? (px <= w.stop || postStopClosedBars.some((bar) => bar.low <= w.stop))
    : (px >= w.stop || postStopClosedBars.some((bar) => bar.high >= w.stop));
  if (stopHit) {
    const reason = Number(w.surfStage) >= 1 ? 'STOP ESTRUTURAL / LUCRO PROTEGIDO' : 'STOP ESTRUTURAL INICIAL';
    const closed = await closeCanonicalCloudPosition(sym, w, w.stop, reason, cfg, tgState);
    if (!closed.ok) return false;
    const rec = closed.record;
    if (cfg.notifyClose) await sendTelegramMessage(
      'SURF ENCERRADO ' + sym + ' (' + w.side + ' ' + lev + 'x). ' +
      reason + '. ROE liquido: ' + fmtSigned(rec.roePct, 1, '%')
    );
    return true;
  }

  const favRoe = (favPct - ROUNDTRIP_COST_PCT) * lev;
  let changed = false;
  const lockAtRoe = (roe) => {
    const candidate = w.entry * (1 + dir * ((roe / lev + ROUNDTRIP_COST_PCT) / 100));
    if (dir === 1 ? candidate > w.stop : candidate < w.stop) {
      w.stop = Number(candidate.toPrecision(8));
      w.stopUpdatedAtSec = nowSec;
      w.beLocked = true;
      changed = true;
    }
  };

  if ((Number(w.surfStage) || 0) < 1 && favRoe >= 35) {
    const beStop = w.entry * (1 + dir * BE_LOCK_OFFSET);
    if (dir === 1 ? beStop > w.stop : beStop < w.stop) {
      w.stop = Number(beStop.toPrecision(8));
      w.stopUpdatedAtSec = nowSec;
    }
    w.surfStage = 1;
    w.beLocked = true;
    changed = true;
    if (cfg.notifyPartialBe) await sendTelegramMessage(
      'ESCUDO 0x0: +' + favRoe.toFixed(1) + '% ROE em ' + sym +
      '. Sem parcial; 100% do lote permanece livre.'
    );
  }

  const partialAt = async (stage, thresholdRoe, price, lockRoe) => {
    if ((Number(w.partialStage) || 0) >= stage) return;
    const fraction = Math.min(0.25, Math.max(0, Number(w.remWeight ?? 1)));
    if (!fraction) return;
    const realizedSpot = Math.abs((price - w.entry) / w.entry) * 100;
    const realizedRoe = Math.max(thresholdRoe, (realizedSpot - ROUNDTRIP_COST_PCT) * lev);
    w.realizedRoePct = Number((Number(w.realizedRoePct || 0) + realizedRoe * fraction).toFixed(2));
    const plannedQty = Number(w.sizingSnapshot?.plannedQty) || 0;
    const plannedMarginUsd = Number(w.sizingSnapshot?.plannedMarginUsd) || 0;
    (w.partials ||= []).push({
      step: 'SURF_PARTIAL_' + stage,
      price, qty: plannedQty * fraction,
      netUsd: realizedRoe * fraction / 100 * plannedMarginUsd,
      at: Date.now()
    });
    w.realizedUpdatedAtSec = nowSec;
    w.remWeight = Number(Math.max(0, Number(w.remWeight ?? 1) - fraction).toFixed(2));
    w.partialStage = stage;
    w.partialTaken = true;
    w.surfStage = Math.max(Number(w.surfStage) || 0, stage + 1);
    lockAtRoe(lockRoe);
    changed = true;
    if (cfg.notifyPartialBe) await sendTelegramMessage(
      'PARCIAL ' + stage + ': 25% realizado em +' + thresholdRoe + '% ROE para ' + sym +
      '. Stop restante +' + lockRoe + '% ROE. Livre: ' + Math.round(Number(w.remWeight) * 100) + '%.'
    );
  };
  if (favRoe >= 75) await partialAt(1, 75, w.liq1, 25);
  if (favRoe >= 150) await partialAt(2, 150, w.liq2, 50);
  if (favRoe >= 350 && Number(w.surfStage) < 4) {
    w.surfStage = 4;
    changed = true;
  }

  // Após o escudo, recuos são conduzidos por pivôs de 15m/1h; 1m não dispara saída estrutural.
  if ((Number(w.surfStage) || 0) >= 1) {
    const [candles15, candles1h] = await Promise.all([
      fetchKlinesResilient(sym, '15m', 80),
      fetchKlinesResilient(sym, '1h', 80)
    ]);
    const pivot15 = findRecentConfirmedPivot(candles15, w.side);
    const pivot1h = findRecentConfirmedPivot(candles1h, w.side);
    const pivots = [pivot15, pivot1h].filter((value) => Number.isFinite(value) && value > 0);
    if (pivots.length) {
      const atr15 = calcClosedBarAnalytics(candles15).atr14 || w.entry * 0.01;
      const atr1h = calcClosedBarAnalytics(candles1h).atr14 || atr15;
      const stops = pivots.map((pivot, index) => pivot - dir * (index === 0 ? atr15 : atr1h) * 0.20);
      const valid = stops.filter((value) => dir === 1 ? value < px * 0.998 : value > px * 1.002);
      if (valid.length) {
        const nextStop = dir === 1
          ? Math.max(Number(w.stop), ...valid)
          : Math.min(Number(w.stop), ...valid);
        if (Number.isFinite(nextStop) && (dir === 1 ? nextStop > w.stop : nextStop < w.stop)) {
          w.stop = Number(nextStop.toPrecision(8));
          w.stopUpdatedAtSec = nowSec;
          changed = true;
        }
      }
    }
  }

  const targetTouched = dir === 1 ? px >= w.target : px <= w.target;
  if (targetTouched && !w.targetTouched) { w.targetTouched = true; changed = true; }

  if (btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
    const defense = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense
      ? ADAPTIVE_RISK_MOD.evaluateBtcResetDefense({
          position: w, currentPrice: px, btcRegime, coinEas: coin, btcEas: stdCoins.BTCUSDT || {}
        })
      : { shouldTighten: false, promoteToG5: true, newStopPrice: w.stop };
    if (defense.promoteToG5 && w.subBotId !== 'G5') {
      w.subBotId = 'G5';
      w.immuneToBtcReset = true;
      changed = true;
    } else if (defense.shouldTighten && defense.newStopPrice > w.stop) {
      w.stop = defense.newStopPrice;
      w.stopUpdatedAtSec = nowSec;
      w.resetTightened = true;
      changed = true;
    }
  }

  const liquidity = await resolveCoinLiquidityFast(sym, px, numScalar(coin?.['lsr_trend:5m'], 0) || 0, liq24x7);
  const fli = Number(liquidity?.fliRatio);
  const airPocketAlive = dir === 1
    ? Boolean(liquidity?.pocketState?.airPocketAbove || liquidity?.executedLiquidations?.cascadeState === 'SHORT_CASCADE_ACTIVE')
    : Boolean(liquidity?.pocketState?.airPocketBelow || liquidity?.executedLiquidations?.cascadeState === 'LONG_FLUSH_CASCADE');
  const fliVacuum = Number.isFinite(fli) &&
    (dir === 1 ? fli < 0.75 : (1 / Math.max(0.05, fli)) < 0.75) &&
    !airPocketAlive;
  const poolConsumed = Boolean(dir === 1 ? liquidity?.vacuumAbove : liquidity?.vacuumBelow);
  const killzone = poolConsumed || fliVacuum;

  const closed1m = Array.isArray(minuteBars) ? minuteBars.slice(0, -1) : [];
  const last1m = closed1m[closed1m.length - 1];
  const previous1m = closed1m.slice(-4, -1);
  const hft = getEffectiveHftMetrics(coin);
  const wickPct = last1m
    ? (dir === 1
        ? ((last1m.high - Math.max(last1m.open, last1m.close)) / Math.max(1e-9, last1m.high - last1m.low)) * 100
        : ((Math.min(last1m.open, last1m.close) - last1m.low) / Math.max(1e-9, last1m.high - last1m.low)) * 100)
    : 0;
  const wickHft = wickPct >= 42 && (hft.tpsRatio >= 1.6 || hft.trMin1 >= 750);
  const oiNow = getEffectiveOiTrend(coin);
  const oiStopped = dir === 1 ? oiNow <= 0 : oiNow >= 0;
  const lsrTrend = numScalar(coin?.['lsr_trend:5m'], 0) || 0;
  const rsiNow = numScalar(coin?.['rsi:5m'] ?? coin?.rsi, 50) || 50;
  const retailClimax = dir === 1
    ? (lsrTrend >= 0.45 && rsiNow >= 74)
    : (lsrTrend <= -0.45 && rsiNow <= 26);
  const microLoss = Boolean(last1m && previous1m.length >= 3 && (
    dir === 1
      ? last1m.close < Math.min(...previous1m.map((bar) => bar.low))
      : last1m.close > Math.max(...previous1m.map((bar) => bar.high))
  ));
  const exhaustionCount = [wickHft, oiStopped, retailClimax, microLoss].filter(Boolean).length;
  if (killzone && exhaustionCount >= 2 && Number(w.remWeight ?? 1) > 0) {
    const reason = 'KILLZONE SURF (' + exhaustionCount + '/4 exaustoes; FLI ' +
      (Number.isFinite(fli) ? fli.toFixed(2) : 'indisponivel') + ')';
    const closed = await closeCanonicalCloudPosition(sym, w, px, reason, cfg, tgState);
    if (!closed.ok) return false;
    const rec = closed.record;
    if (cfg.notifyClose) await sendTelegramMessage(
      'MEGA-SURF ENCERRADO ' + sym + ' (' + w.side + ' ' + lev + 'x). ' +
      reason + '. ROE líquido total: ' + fmtSigned(rec.roePct, 1, '%') + '. MFE: +' + rec.mfePct + '% Spot.'
    );
    return true;
  }

  if (w.openedSec && nowSec - w.openedSec >= maxHoldSec) {
    const closed = await closeCanonicalCloudPosition(sym, w, px, 'TIMEOUT SURF', cfg, tgState);
    if (!closed.ok) return false;
    const rec = closed.record;
    if (cfg.notifyClose) await sendTelegramMessage(
      'SURF ENCERRADO POR HORIZONTE ' + sym + '. ROE: ' + fmtSigned(rec.roePct, 1, '%')
    );
    return true;
  }
  return changed;
}

// Fast read-only marks: normal price changes do not need an atomic ledger write.
function projectPaperPositionMarks(watching, canonicalPositions, now = Date.now(), liquidityPack = null) {
  const marks = [];
  for (const [symbol, w] of Object.entries(watching || {})) {
    const p = canonicalPositions?.[w.id];
    const ts = Number(w.lastTickSec) * 1000;
    // Never promote the initial 0% placeholder or a stale/closed position into a live mark.
    if (!p || p.status !== 'OPEN' || p.source !== 'PAPER_CLOUD' || p.symbol !== symbol ||
        p.side !== w.side || p.entry !== w.entry || !ts || ts > now || now-ts>120000 ||
        ts <= Number(w.openedSec)*1000 || !(w.lastPrice>0) ||
        !Number.isFinite(w.lastRoePct) || !Number.isFinite(w.mfePct)) continue;
    const exactMarket=PaperExecution.structuralSurfEnabled(w)?surfMarketFeed.snapshot(symbol,now):null;
    const marketContext=exactMarket?surfMarketFeed.context(symbol,now):null;
    const cachedLiquidity=liquidityPack?.coins?.[symbol];
    if(marketContext){
      const deeper=cachedLiquidity?.contextBook;
      if(deeper?.symbol===symbol&&deeper.source==='USD_M_DEPTH500_REST'&&marketContextAge(now,deeper.ts,15000))marketContext.book=deeper;
      marketContext.estimated=cohortContext(symbol,cachedLiquidity?.leveragePools,w.lastPrice,now);
    }
    marks.push({ id:p.id, symbol, side:p.side, entry:p.entry, ts,
      roePct:w.lastRoePct, mfePct:w.mfePct,
      ...(PaperExecution.structuralSurfEnabled(w)?{rollingSurf:true,partialStage:w.partialStage,
        fundingDiary:w.paperFundingDiary||null,liquidationWave:w.paperLiquidationCheckpoints?.at(-1)||w.decisionContract?.structureAudit?.liquidationWave||null,prePartialRejection:w.paperPrePartialRejection||null,adaptiveBe:w.paperAdaptiveBe||null,surfCoverage:w.paperSurfCoverage||null,liquidityTarget:w.paperLiquiditySurf?.target||null, liquidityBook:w.paperLiquiditySurf?.bookTarget||null,
        liquidityBelow:w.paperLiquiditySurf?.lowerTarget||null,
        observedBook:exactMarket?.book?.bookFeed||null,
        forcedSample:exactMarket?.liq||null, marketContext, macro:w.paperMacroSurf||null, netProtection:w.paperNetProtection||null, surfData:w.paperSurfData||null}:{}) });
  }
  return marks;
}

// Version 2 uses the same Paper transitions, costs and quantities in both runtimes.
// Keep the original rules for positions already in Firebase at migration time.
function projectPaperTick(w, price, coin, btcRegime, btcEas, cfg) {
  const transition = UnifiedPaperEngine.transition(w, price, coin, cfg);
  if (!transition.ok) return transition;
  Object.assign(w, transition.position);
  let changed = transition.changed;
  if (!transition.close && btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
    const def = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense?.({
      position: w, currentPrice: price, btcRegime, coinEas: coin, btcEas
    });
    if (def?.promoteToG5 && w.subBotId !== 'G5') {
      w.subBotId = 'G5';
      w.immuneToBtcReset = true;
      changed = true;
    } else if (def?.shouldTighten && def.newStopPrice > w.stop && def.newStopPrice < price) {
      w.stop = def.newStopPrice;
      w.resetTightened = true;
      transition.events.push({ type: 'BTC RESET' });
      changed = true;
    }
  }
  w.lastRoePct = calcCombinedRoe(w, price, cfg).totalRoePct;
  return { ...transition, price, changed };
}

async function persistPaperStep(sym, current, next, steps, cfg, tgState, cursorSec, observationBatch=null) {
  const invalid = steps.find(step => !step.ok);
  if (invalid) {
    log('PAPER-ENGINE-TICK-WARN', sym + ': ' + invalid.reason);
    return { ok: false };
  }
  next.lastTickSec = cursorSec;
  const opts = { paperExit: { expectedSnapshotRevision: current.__paperExitSnapshotRevision ?? 0 } };
  const last = steps.at(-1);
  let closed = null;
  if (last.close) {
    closed = await closeCanonicalCloudPosition(sym, next, last.price, last.close, cfg, tgState, opts);
    if (!closed.ok) return { ok: false };
  } else if (steps.some(step => step.changed) || next.ledgerSyncPending) {
    try {
      next.ledgerSyncPending = false;
      // Final live marks only; closes, stop moves, partials and backfilled
      // frames remain synchronously committed in their original order.
      if(observationBatch&&canBatchObservation(current,next,steps)&&
          observationBatch.enqueue(cloudPaperPositionId(sym,next),current,next,opts))
        return {ok:true,deferred:true};
      const sync = await getPaperLedger().updatePosition(cloudPaperPositionId(sym, next), next, opts);
      if (!sync?.ok) throw new Error(sync?.reason || 'snapshot pendente');
      if (!Number.isSafeInteger(sync.position?.snapshotRevision)) throw new Error('Ledger não confirmou a revisão do frame Paper.');
      next.__paperExitSnapshotRevision = sync.position.snapshotRevision;
    } catch (error) {
      log('LEDGER-SYNC-WARN', sym + ': ' + (error?.message || String(error)));
      return { ok: false };
    }
  }
  Object.assign(current, next);
  // Most historical 1m frames contain no notification. Avoid repeatedly
  // deep-cloning the canonical account for a currency conversion that
  // will not be used. The actual ledger transaction remains unchanged.
  if (!closed?.idempotent && ((last.close && cfg.notifyClose) ||
      steps.some(step=>step.events.some(event=>event.type==='VÁCUO'?cfg.notifyVacuum:cfg.notifyPartialBe)))) {
    const session=getPaperLedger().getCachedPaperSession();
    const fx=session?.id===current.sizingSnapshot?.paperSessionId?session?.brlPerUsd:null;
    for (const { events } of steps) {
      for (const event of events) {
        if (event.type === 'VÁCUO' ? cfg.notifyVacuum : cfg.notifyPartialBe) {
          const label = event.fraction ? 'PARCIAL ' + event.type + ' ' + (100 * event.fraction).toFixed(2) + '%' : event.type;
          const realized=Number.isFinite(event.netUsd)?' · Líquido parcial '+TelegramDashboard.money(event.netUsd,fx):'';
          paperExitNotices.enqueue('<b>PAPER • '+esc(sym)+' · '+esc(label)+'</b>\nStop '+fmtPrice(current.stop)+realized+'\n/posicoes · /moeda '+esc(sym));
        }
      }
    }
    if (last.close && cfg.notifyClose) paperExitNotices.enqueue(
      '<b>PAPER ENCERRADO • '+esc(sym)+'</b>\n'+esc(last.close)+' · ROE líquido '+fmtSigned(current.lastRoePct, 2, '%')+
      (Number.isFinite(closed?.record?.netUsd)?'\nResultado realizado '+TelegramDashboard.money(closed.record.netUsd,fx):'')+
      '\n/hoje'
    );
  }
  return { ok: true, closed: Boolean(last.close) };
}

function enforcePaperMaxHold(tick, w, cfg, nowSec, marketSource) {
  const limitSec = Number(cfg.maxHoldHours) * 3600;
  const openedSec = Number(w.openedSec);
  if (w.paperExitMaxHoldEligible === true && marketSource === 'BINANCE_USDM' && tick?.ok && !tick.close && Number.isFinite(limitSec) && limitSec > 0 &&
      Number.isFinite(openedSec) && openedSec > 0 && nowSec - openedSec >= limitSec) {
    tick.close = 'TIMEOUT PAPER (' + Number(cfg.maxHoldHours) + 'H)';
  }
  return tick;
}

async function checkPaperPosition(sym, w, coin, btcRegime, btcEas, cfg, tgState, bars, nowSec) {
  let processed = false;
  // Close one historical frame before persisting its events, stop and time watermark.
  for (const bar of bars.slice(0, -1)) {
    if (bar.time <= (w.lastTickSec || w.openedSec) || !(bar.low > 0 && bar.high >= bar.low && bar.close > 0)) continue;
    const next = { ...w };
    const adverse = w.side === 'SHORT' ? bar.high : bar.low;
    const favorable = w.side === 'SHORT' ? bar.low : bar.high;
    const stopped = w.side === 'SHORT' ? adverse >= w.stop : adverse <= w.stop;
    const steps = [];
    if (stopped) {
      steps.push(projectPaperTick(next, w.stop, coin, btcRegime, btcEas, cfg));
    } else {
      next.maePct = Math.max(w.maePct || 0, (w.side === 'SHORT' ? 1 : -1) * (adverse - w.entry) / w.entry * 100);
      const levels = [w.beTriggerPrice, w.liq1, w.liq2, w.target]
        .filter(x => x > 0 && (w.side === 'SHORT' ? x >= favorable && x <= bar.high : x <= favorable && x >= bar.low))
        .sort((a, b) => w.side === 'SHORT' ? b - a : a - b);
      for (const level of levels) {
        if (w.side === 'SHORT' ? level >= next.stop : level <= next.stop) continue;
        const tick = projectPaperTick(next, level, null, null, null, cfg);
        steps.push(tick);
        if (!tick.ok || tick.close) break;
      }
      const last = steps.at(-1);
      if (!last || (last.ok && !last.close)) {
        next.mfePct = Math.max(next.mfePct || 0, (w.side === 'SHORT' ? -1 : 1) * (favorable - w.entry) / w.entry * 100);
        steps.push(enforcePaperMaxHold(projectPaperTick(next, bar.close, null, null, null, cfg), next, cfg, bar.time + 59, bar.marketSource));
      }
    }
    const result = await persistPaperStep(sym, w, next, steps, cfg, tgState, bar.time + 59);
    if (!result.ok) return processed;
    if (result.closed) return true;
    processed = true;
  }
  const live = bars.at(-1);
  const recent = live?.time >= nowSec - 90 && live.time <= nowSec;
  const livePrice = recent ? Number(live.close) : 0;
  const price = livePrice > 0 ? livePrice : numScalar(coin.price, 0);
  if (!(price > 0) || nowSec <= Number(w.lastTickSec || w.openedSec || 0)) return processed;
  const next = { ...w };
  const tick = projectPaperTick(next, price, coin, btcRegime, btcEas, cfg);
  if (livePrice > 0) enforcePaperMaxHold(tick, next, cfg, nowSec, live.marketSource);
  const result = await persistPaperStep(sym, w, next, [tick], cfg, tgState, nowSec);
  return result.ok || processed;
}

// Dedicated timing for the new structural Surf: completed bars and live
// quotes have separate cursors. An intrabar stop change applies forward only.
async function checkStructuralPaperPosition(sym,w,coin,btcRegime,btcEas,cfg,tgState,book,observationBatch=null) {
  const openMs=Math.max(Number(w.openedSec||0)*1000+999,Number(w.paperSurfOpenedAt||0));
  let changed=false;
  if(!Number.isSafeInteger(openMs)||openMs<=1000)return false;
  const expected=Math.max(Math.ceil(openMs/60000)*60000,Number(w.paperSurfClosedThrough||0));
  const usableFrom=Math.max(expected,Number(w.paperSurfStateAt||0));
  let asOfTape=Date.now(), tape=readStructuralExitTape(paperUsdmStream,sym,asOfTape);
  if(!tape.live&&!tape.closed.some(b=>b.marketOpenTimeMs>=usableFrom)){
    const fallback=await fetchKlinesResilient(sym,'1m',65);
    asOfTape=Date.now();
    tape=readStructuralExitTape(paperUsdmStream,sym,asOfTape,fallback);
  }
  const allClosed=paperUsdmStream?.availableClosedBars(sym,'1m',320,asOfTape)||[];
  const coverage=reconcileExitCoverage(w,tape,allClosed,asOfTape);
  const hasGap=coverage?.state==='HISTORY_GAP';
  const coverageChanged=coverage&&JSON.stringify(coverage)!==JSON.stringify(w.paperSurfCoverage);
  const surfData=tape.live?(hasGap?'USD_M_HISTORY_GAP':'USD_M_VERIFIED'):'USD_M_LIVE_UNAVAILABLE';
  // Keep unresolved history separate from the execution watermark. No
  // retrospective fills or stop changes are inferred when an old gap closes.
  function withCoverage(next){
    next.paperSurfData=surfData;
    if(coverage){next.paperSurfCoverage=coverage;if(coverageChanged&&JSON.stringify(w.paperSurfCoverage)!==JSON.stringify(coverage))next.ledgerSyncPending=true;}
    return next;
  }
  function adaptiveTick(next,price,at,isLive,bar=null){
    let decision=null;
    if(next.paperAdaptiveBeVersion===1&&next.partialStage===0&&!next.beLocked&&
        (price>=next.beTriggerPrice||next.paperAdaptiveBe?.armedAt)){
      const checkpoints=Array.isArray(next.paperLiquidationCheckpoints)?next.paperLiquidationCheckpoints:[];
      const prior=checkpoints.filter(x=>x?.asOfMs<=at).sort((a,b)=>b.asOfMs-a.asOfMs)[0];
      const positioning=isLive?nativePositioning(book?.leveragePools,sym,at,coin?.__timelineContext):prior?.positioning;
      let liquidation=prior;
      if(isLive&&!(positioning?.native?.oiDeltaUnits>0)){
        try{
          const wave=require('./paper-fractal').readWave(paperUsdmStream,sym,at);
          liquidation=describeLiquidationWave({symbol:sym,now:at,price,stream:paperUsdmStream,
            observation:surfMarketFeed.liquidationObservation(sym,at),pool:book?.leveragePools,timelineContext:coin?.__timelineContext,wave});
        }catch(_){/* uncertain context cannot authorize a deferral */}
      }
      decision=readAdaptiveBe({w:next,stream:paperUsdmStream,price,now:at,positioning,liquidation,hasGap});
    }
    const funded=next.paperFundedLotVersion===1?readFundedLotSupport({w:next,stream:paperUsdmStream,price,now:at,hasGap}):null;
    const tick=projectPaperTick(next,price,isLive?coin:null,isLive?btcRegime:null,isLive?btcEas:null,{...cfg,paperAdaptiveBeDecision:decision,paperFundedLotSupport:funded});
    // Processing time remains authoritative for accounting. A recovered
    // candle only identifies a source interval, never an exact trade time.
    if(!isLive&&bar&&tick.ok)for(const part of tick.events){
      if(part.qty>0&&['LIQ1','LIQ2'].includes(part.type)){
        part.marketBarOpenMs=bar.marketOpenTimeMs;
        part.marketBarCloseMs=bar.marketCloseTimeMs;
        part.fillModel='CLOSED_1M_REPLAY';
      }
    }
    if(decision&&tick.ok){
      const prior=next.paperAdaptiveBe;
      // Persist state changes, not each quote; the policy is position-pinned.
      if(!prior||['mode','anchor','stop','reason','fuel'].some(k=>prior[k]!==decision[k])){
        next.paperAdaptiveBe={...decision,execution:next.paperAdaptiveBePaper===true?'PAPER':'SHADOW_ONLY'};
        tick.changed=true;
      }
    }
    return tick;
  }
  let observationThrough=expected;
  for(const bar of tape.closed) {
    const start=bar.marketOpenTimeMs, end=bar.marketCloseTimeMs+1;
    if(start<expected)continue;
    // A live quote may already have advanced the canonical execution cursor
    // past a minute that was missing at the time. A recovered final candle
    // verifies coverage only: never replay its fills or submit an older frame.
    if(start<Number(w.paperSurfStateAt||0)||end/1000-1<=Number(w.lastTickSec||w.openedSec||0)){
      observationThrough=Math.max(observationThrough,end);
      continue;
    }
    const next=withCoverage({...w,paperSurfClosedThrough:end});
    const steps=[];
    if(bar.low<=w.stop) {
      steps.push(adaptiveTick(next,Math.min(w.stop,bar.open),start,false,bar));
    } else {
      next.maePct=Math.max(w.maePct||0,(w.entry-bar.low)/w.entry*100);
      const levels=[...new Set([w.beTriggerPrice,w.liq1,w.liq2,!w.targetTouched?w.target:0]
        .filter(x=>x>0&&x>=bar.low&&x<=bar.high))].sort((a,b)=>a-b);
      for(const level of levels){
        if(level<=next.stop)continue;
        const tick=adaptiveTick(next,level,start,false,bar);
        steps.push(tick);
        if(!tick.ok||tick.close)break;
      }
      const last=steps.at(-1);
      if(!last||(last.ok&&!last.close)){
        next.mfePct=Math.max(next.mfePct||0,(bar.high-w.entry)/w.entry*100);
        // A partial could have moved the stop during this very bar. Do not
        // infer a second fill or stop from an unknown intraminute path.
        const moved=Number(next.stop)!==Number(w.stop);
        if(!moved||bar.close>next.stop) {
          steps.push(enforcePaperMaxHold(adaptiveTick(next,bar.close,end,false,bar),next,cfg,end/1000,'BINANCE_USDM'));
        }
      }
    }
    if(!steps.length)continue;
    if(steps.some(t=>t.changed))next.paperSurfStateAt=end;
    const result=await persistPaperStep(sym,w,next,steps,cfg,tgState,end/1000-1);
    if(!result.ok)return changed;
    changed=true;
    if(result.closed)return true;
  }
  const live=tape.live;
  if(!live || Date.now()-live.marketObservedAtMs>14000 || live.marketObservedAtMs<=Math.max(openMs,Number(w.paperSurfQuoteAt||0))||
      Math.floor(live.marketObservedAtMs/1000)<=Number(w.lastTickSec||w.openedSec||0)){
    // Coverage changes wait for a strictly newer execution frame, preserving
    // the Ledger's monotonic CAS without fabricating a market observation.
    w.paperSurfData=surfData;
    return changed;
  }
  const next=withCoverage({...w,paperSurfQuoteAt:live.marketObservedAtMs,
    paperSurfClosedThrough:Math.max(Number(w.paperSurfClosedThrough||0),observationThrough)});
  if(next.paperSurfClosedThrough>Number(w.paperSurfClosedThrough||0))next.ledgerSyncPending=true;
  const funding=require('./paper-funding-observation').observeSettledFunding(w,book?.leveragePools,Date.now(),openMs);
  if(funding)next.paperFundingDiary=funding;
  let tick=adaptiveTick(next,live.close,Date.now(),true);
  enforcePaperMaxHold(tick,next,cfg,Math.floor(live.marketObservedAtMs/1000),'BINANCE_USDM');
  if(funding&&JSON.stringify(funding)!==JSON.stringify(w.paperFundingDiary))tick.changed=true;
  const asOf=Date.now();
  if(tick.ok&&!tick.close&&!tick.events.some(e=>e.type==='LIQ1'||e.type==='LIQ2')){
    const structure=readSurfStructure(paperUsdmStream,sym,asOf);
    const observed=surfMarketFeed.snapshot(sym,asOf).book;
    // Prefer an exact, fresh public USD-M book. Preserve separately timestamped
    // model pools. Never blend live quotes across venues.
    const currentBook=observed?{...book,...observed}:book;
    const hour=w.paperSurfTrailVersion===3?readMacroSurfStructure(paperUsdmStream,sym,asOf,structure):null;
    const macro=w.paperStructuralSurfVersion===2?readMacroSurf(paperUsdmStream,sym,live.close,asOf,coin?.__surfContext,hour):null;
    let surfWave=null;
    if(macro){
      const {readWave,shadowPlan}=require('./paper-fractal');
      const wave=readWave(paperUsdmStream,sym,asOf,w.paperMacroSurf?.shadow);
      surfWave=wave;
      const shadow=shadowPlan(w,wave,currentBook?.leveragePools,live.close);
      next.paperMacroSurf={...macro,shadow};
      // Receipt sampled at the live checkpoint; do not alter stops or partials.
      if(w.paperLiquidationContextVersion===1)try{
        const observed=surfMarketFeed.liquidationObservation(sym,asOf);
        const context=describeLiquidationWave({symbol:sym,now:asOf,price:live.close,stream:paperUsdmStream,
          observation:observed,pool:currentBook?.leveragePools,timelineContext:coin?.__timelineContext,wave});
        const checkpoints=appendWaveCheckpoint(w.paperLiquidationCheckpoints,context,openMs);
        if(checkpoints){next.paperLiquidationCheckpoints=checkpoints;tick.changed=true;}
      }catch(_){/* observation only */}
    }
    // Watch the first rejected liquidity objective prospectively. The old
    // generic 1m partial failed replay. Shadow only until native evidence
    // demonstrates improvement; no fictitious first fill or BE adjustment.
    if(next.partialStage===0&&w.paperPrePartialRejectionVersion===1){
      const proposal=observePrePartial({w,book:currentBook,live,one:tape.closed,
        five:paperUsdmStream?.closedWindow(sym,'5m',12,asOf)||[],quarter:structure,hour:hour||[],
        native:macro?.eassets,now:asOf});
      if(proposal){
        const projection=proposal.state==='CONFIRMED'?projectFirstPartial(next,proposal,cfg):null;
        next.paperPrePartialRejection={...proposal,...(proposal.state==='CONFIRMED'?{projection}:{})};
        tick.changed=true;
        if(projection&&next.paperPrePartialRejectionPaper===true){
          const originalLiq1=next.liq1,copy={...next,liq1:proposal.price};
          const reduced=projectPaperTick(copy,live.close,null,null,null,cfg);
          if(reduced.ok&&reduced.events.some(e=>e.type==='LIQ1'&&e.qty>0&&e.netUsd>0)){
            Object.assign(next,copy,{liq1:originalLiq1,paperPrePartialRejection:{...next.paperPrePartialRejection,mode:'PAPER_EXECUTED'}});
            tick={...reduced,events:[...tick.events,...reduced.events],changed:true};
          }
        }
      }
    }
    const liquidity=advanceLiquiditySurf(w,structure,currentBook,live,asOf,macro);
    if(liquidity){
      const prev=w.paperLiquiditySurf||{};
      next.paperLiquiditySurf=liquidity;
      // Quotes and reshuffling estimates are presentation-only. Persist actual
      // visits, trail changes and exits atomically; do not write on every book tick.
      if(prev.visited?.at!==liquidity.visited?.at)tick.changed=true;
      if(liquidity.rejection)tick.close='REJEIÇÃO DE LIQUIDEZ / ESTRUTURA SURF';
      if(!tick.close&&liquidity.partial2&&next.partialStage===1){
        const originalLiq2=next.liq2;
        const copy={...next,liq2:liquidity.partial2.price};
        const reduced=projectPaperTick(copy,live.close,null,null,null,cfg);
        if(reduced.ok&&reduced.events.some(e=>e.type==='LIQ2'&&e.qty>0)){
          Object.assign(next,copy,{liq2:originalLiq2,paperDynamicPartial2:liquidity.partial2});
          tick={...reduced,events:[...tick.events,...reduced.events],changed:true};
        }
      }
    }
    const trailDecision=tick.close||tick.events.some(e=>e.type==='LIQ2'||e.type==='LIQ1')?null:
      proposeTrailDecision(next,structure,currentBook,live.close,asOf,hour||[],{wave:surfWave,hasGap});
    const trail=trailDecision?.trail;
    if(trailDecision?.runner&&JSON.stringify(trailDecision.runner)!==JSON.stringify(w.paperMacroRunner)){
      next.paperMacroRunner=trailDecision.runner;tick.changed=true;
    }
    if(trail&&trail.stop>next.stop){
      next.stop=trail.stop;next.structuralSurf=trail;
      tick.changed=true;tick.events.push({type:'TRAIL_SURF'});
    }
  }
  if(next.stop!==w.stop||next.partialStage!==w.partialStage||next.paperAdaptiveBe!==w.paperAdaptiveBe)next.paperSurfStateAt=next.structuralSurf?.appliedAt===asOf?asOf:live.marketObservedAtMs;
  const result=await persistPaperStep(sym,w,next,[tick],cfg,tgState,Math.floor(live.marketObservedAtMs/1000),observationBatch);
  return result.ok||changed;
}

async function checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7) {
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  const observationBatch=createObservationBatch(getPaperLedger(),(id,reason)=>log('LEDGER-OBS-WARN',id+': '+reason));
  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
    if (PaperExecution.structuralSurfEnabled(w)) {
      if(await checkStructuralPaperPosition(sym,w,c,btcRegime,stdCoins.BTCUSDT||{},cfg,tgState,liq24x7?.coins?.[sym],observationBatch))changed=true;
      continue;
    }
    if (Number(w.surfPresetVersion) === 2) {
      const bars = await fetchKlinesResilient(sym, '1m', 30);
      if (await checkPaperPosition(sym, w, c, btcRegime, stdCoins.BTCUSDT || {}, cfg, tgState, bars || [], nowSec)) changed = true;
      continue;
    }
    const ext1m = await fetchRecent1mExtremes(sym, w.openedSec);
    const px = numScalar(c?.price, 0) || ext1m.livePrice;
    if (!px || px <= 0) continue;

    const bar1mHigh = Math.max(px, ext1m.highSinceEntry || px);
    const bar1mLow = ext1m.lowSinceEntry > 0 ? Math.min(px, ext1m.lowSinceEntry) : px;
    const lev = Math.max(1, Number(w.leverage || cfg.leverage));

    const favPx = w.side === 'SHORT' ? bar1mLow : bar1mHigh;
    const advPx = w.side === 'SHORT' ? bar1mHigh : bar1mLow;
    const favPct = w.side === 'SHORT' ? ((w.entry - favPx) / w.entry) * 100 : ((favPx - w.entry) / w.entry) * 100;
    const advPct = w.side === 'SHORT' ? ((advPx - w.entry) / w.entry) * 100 : ((w.entry - advPx) / w.entry) * 100;
    const curRawPct = w.side === 'SHORT' ? ((w.entry - px) / w.entry) * 100 : ((px - w.entry) / w.entry) * 100;
    const roeNow = (curRawPct - ROUNDTRIP_COST_PCT) * lev;

    if (favPct > (w.mfePct || 0)) { w.mfePct = Number(favPct.toFixed(2)); changed = true; }
    if (advPct > (w.maePct || 0)) { w.maePct = Number(advPct.toFixed(2)); changed = true; }
    w.lastPrice = px;
    w.lastRoePct = Number(roeNow.toFixed(1));

    if (Number(w.surfPresetVersion) === 1) {
      if (await manageFractalSurfPosition(sym, w, c, px, favPct, lev, nowSec, maxHoldSec, btcRegime, stdCoins, liq24x7, cfg, tgState)) changed = true;
      continue;
    }

    const intrabar = ADAPTIVE_RISK_MOD?.checkIntrabarBreakEvenAndStop
      ? ADAPTIVE_RISK_MOD.checkIntrabarBreakEvenAndStop({
          position: w, currentPrice: px, bar1mHigh, bar1mLow
        })
      : {
          hitStop: w.side === 'LONG' ? bar1mLow <= w.stop : bar1mHigh >= w.stop,
          lockBeNow: !w.beLocked && w.beTriggerRoePct > 0 && favPct >= w.beTriggerSpotPct,
          newBeStopPrice: w.side === 'LONG' ? w.entry * (1 + BE_LOCK_OFFSET) : w.entry * (1 - BE_LOCK_OFFSET),
          takePartial1Now: !w.partialTaken && (w.side === 'LONG' ? bar1mHigh >= w.liq1 : bar1mLow <= w.liq1)
        };

    const stopHitOnCurrentOrWick = (w.side === 'LONG' && bar1mLow <= w.stop) || (w.side === 'SHORT' && bar1mHigh >= w.stop);

    if (!stopHitOnCurrentOrWick && intrabar.lockBeNow && !w.beLocked) {
      const bePx = intrabar.newBeStopPrice;
      if ((w.side === 'LONG' && bePx > w.stop) || (w.side === 'SHORT' && bePx < w.stop)) {
        w.stop = Number(bePx.toPrecision(8));
      }
      w.beLocked = true;
      changed = true;
    }

    if (!stopHitOnCurrentOrWick && intrabar.takePartial1Now && !w.partialTaken) {
      const frac = cfg.partialTakePct / 100;
      const liq1MovePct = Math.abs(((w.liq1 - w.entry) / w.entry) * 100);
      const liq1Roe = (liq1MovePct - ROUNDTRIP_COST_PCT) * lev;
      w.partialTaken = true;
      w.realizedRoePct = Number((Math.max(roeNow, liq1Roe) * frac).toFixed(2));
      const plannedQty = Number(w.sizingSnapshot?.plannedQty) || 0;
      const plannedMarginUsd = Number(w.sizingSnapshot?.plannedMarginUsd) || 0;
      (w.partials ||= []).push({
        step: 'INTRABAR_PARTIAL',
        price: w.liq1, qty: plannedQty * frac,
        netUsd: Number(w.realizedRoePct || 0) / 100 * plannedMarginUsd,
        at: Date.now()
      });
      w.realizedUpdatedAtSec = nowSec;
      w.remWeight = Number((1 - frac).toFixed(2));
      const bePx = intrabar.newBeStopPrice;
      if ((w.side === 'LONG' && bePx > w.stop) || (w.side === 'SHORT' && bePx < w.stop)) {
        w.stop = Number(bePx.toPrecision(8));
      }
      w.beLocked = true;
      changed = true;
      if (cfg.notifyPartialBe) {
        await sendTelegramMessage(
          `🛡️ <b>PARCIAL ${cfg.partialTakePct}% + 0x0 TRAVADO (1m) — ${esc(sym)} (${w.side} ${lev}x)</b>\n` +
          `📈 Pico 1m: <code>$${fmtPrice(favPx)}</code> (<b>+${favPct.toFixed(2)}% Spot</b>) | Stop 0x0: <code>$${fmtPrice(w.stop)}</code>`
        );
      }
    }

    if (btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
      const def = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense
        ? ADAPTIVE_RISK_MOD.evaluateBtcResetDefense({
            position: w, currentPrice: px, btcRegime, coinEas: c, btcEas: stdCoins.BTCUSDT || {}
          })
        : { shouldTighten: false, promoteToG5: true, newStopPrice: w.stop };

      if (def.promoteToG5 && w.subBotId !== 'G5') {
        w.subBotId = 'G5';
        w.immuneToBtcReset = true;
        changed = true;
        log('G5-SHIELD', `🛡️ ${sym} promovida dinamicamente a G5 durante BTC Reset (${def.reason}) — Stop original mantido!`);
      } else if (def.shouldTighten && def.newStopPrice > w.stop) {
        w.stop = def.newStopPrice;
        w.resetTightened = true;
        changed = true;
      }
    }

    if ((w.side === 'LONG' && bar1mLow <= w.stop) || (w.side === 'SHORT' && bar1mHigh >= w.stop)) {
      const exitPx = w.beLocked ? w.stop : px;
      const reason = w.beLocked
        ? '🛡️ STOP 0x0 / ESCADA'
        : (w.resetTightened ? '⚠️ STOP DEFESA BTC RESET (CORRELACIONADA)' : '🛑 STOP LOSS');
      const closed = await closeCanonicalCloudPosition(sym, w, exitPx, reason, cfg, tgState);
      if (!closed.ok) continue;
      const rec = closed.record;
      changed = true;
      if (cfg.notifyClose) {
        const scNote = (rec.mlOutcome === 'BE_SCRATCH' && rec.beLocked)
          ? `\n🔄 <i>Vigília Second-Chance ativa (${cfg.beReentryCooldownMin}m)</i>`
          : '\n🔒 <i>Quarentena estrutural ativa contra reentrada na mesma onda</i>';
        await sendTelegramMessage(
          `${rec.roePct >= 0 ? '✅' : '🔴'} <b>ENCERRADA — ${esc(sym)} (${w.side} ${lev}x · ${esc(rec.subBotId)})</b>\n` +
          `🏁 ${esc(reason)} | <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(exitPx)}</code>\n` +
          `💰 ROE: <b>${fmtSigned(rec.roePct, 1, '%')}</b> (Onda Máx: +${rec.mfePct}% Spot)${scNote}`
        );
      }
      continue;
    }

    if ((w.side === 'LONG' && bar1mHigh >= w.target) || (w.side === 'SHORT' && bar1mLow <= w.target)) {
      const closed = await closeCanonicalCloudPosition(sym, w, w.target, '🌊 ALVO SURF / PISCINA ATINGIDA', cfg, tgState);
      if (!closed.ok) continue;
      const rec = closed.record;
      changed = true;
      if (cfg.notifyClose) {
        await sendTelegramMessage(
          `🏆 <b>ALVO SURF ATINGIDO — ${esc(sym)} (${w.side} ${lev}x · ${esc(rec.subBotId)})</b>\n` +
          `🎯 <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(w.target)}</code> | ROE Total: <b>${fmtSigned(rec.roePct, 1, '%')}</b>`
        );
      }
      continue;
    }

    if (!w.vacWarned && favPct >= 2.6 && LIQ_MOD?.detectLiquidityVacuum) {
      try {
        const oiNow = getEffectiveOiTrend(c);
        if ((w.side === 'LONG' && oiNow <= 0.15) || (w.side === 'SHORT' && oiNow >= -0.15)) {
          const liqNow = await resolveCoinLiquidityFast(sym, px, numScalar(c?.['lsr_trend:5m'], 0) || 0, liq24x7);
          const vac = LIQ_MOD.detectLiquidityVacuum(w.side, liqNow, c);
          if (vac?.isVacuum) {
            w.vacWarned = true;
            if (cfg.autoTightenVacuum) {
              const lockPx = w.side === 'LONG' ? w.entry + (px - w.entry) * 0.68 : w.entry - (w.entry - px) * 0.68;
              if ((w.side === 'LONG' && lockPx > w.stop) || (w.side === 'SHORT' && lockPx < w.stop)) {
                w.stop = Number(lockPx.toPrecision(8));
                w.beLocked = true;
              }
            }
            changed = true;
            if (cfg.notifyVacuum) {
              await sendTelegramMessage(`⚠️ <b>EXAUSTÃO / VÁCUO — ${esc(sym)} (${w.side})</b> | Lucro travado em <code>$${fmtPrice(w.stop)}</code>`);
            }
          }
        }
      } catch (_) {}
    }

    if (w.openedSec && (nowSec - w.openedSec) >= maxHoldSec) {
      const closed = await closeCanonicalCloudPosition(sym, w, px, `⏱️ TIMEOUT ${cfg.maxHoldHours}H`, cfg, tgState);
      if (!closed.ok) continue;
      const rec = closed.record;
      changed = true;
      if (cfg.notifyClose) {
        await sendTelegramMessage(`⏱️ <b>ENCERRADA POR TEMPO — ${esc(sym)}</b> | ROE: <b>${fmtSigned(rec.roePct, 1, '%')}</b>`);
      }
    }
  }
  // No new candidate is evaluated until the batch has received an ACK.
  // A failed or stale row remains at the previous durable frame.
  cfg.paperObservationBatch=await observationBatch.flush();
  return changed;
}

async function processManualCommandIfAny(cfg, stdCoins, tgState) {
  const cmd = cfg.manualCommand;
  if (!cmd || !cmd.id || cmd.id === tgState.lastCommandId) return false;

  if(cmd.action==='START_PAPER_SESSION'){
    // Explicit PAPER-only reset; paused, known inputs and verified live quotes.
    if(!cfg.paused||!cfg.operationalStateKnown||!/^PAPER_BRL_[0-9]+$/.test(cmd.id)||
       !(Number(cmd.initialBrl)>0&&Number(cmd.brlPerUsd)>0&&Number(cmd.expectedInitialEquityUsd)>0))return false;
    const ledger=getPaperLedger(),state=ledger.getCachedState();
    if(state?.account?.paperSession?.id===cmd.id){tgState.lastCommandId=cmd.id;return true;}
    if(Number(state?.account?.initialEquityUsd)!==Number(cmd.expectedInitialEquityUsd))return false;
    // Never close another executor's legacy positions or invent a fill.
    if(Object.values(state?.positions||{}).some(p=>['OPEN','CLOSING'].includes(p.status)&&p.source!=='PAPER_CLOUD'))return false;
    const now=Date.now(),quotes=[];
    for(const [sym,w] of Object.entries(tgState.watching||{})){
      const q=paperUsdmStream?.window(sym,'1m',1,now)?.at(-1);
      if(!(q?.marketSource==='BINANCE_USDM'&&q.marketSymbol===sym&&q.marketTf==='1m'&&q.marketTransport==='BINANCE_USDM_PUBLIC_WS'&&now-q.marketObservedAtMs>=0&&now-q.marketObservedAtMs<=14000&&q.close>0))return false;
      quotes.push([sym,w,q.close]);
    }
    for(const [sym,w,px] of quotes){
      const result=await closeCanonicalCloudPosition(sym,w,px,'MANUAL RESET SESSÃO PAPER',cfg,tgState);
      if(!result.ok)return false;
    }
    const started=await ledger.beginPaperSession({id:cmd.id,initialBrl:cmd.initialBrl,brlPerUsd:cmd.brlPerUsd,fxDate:cmd.fxDate,expectedInitialEquityUsd:cmd.expectedInitialEquityUsd});
    if(started.ok){tgState.lastCommandId=cmd.id;return true;}
    return false;
  }
  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    const now=Date.now(),rows=Object.entries(tgState.watching),quotes=new Map();
    for(const [sym,w] of rows){
      if(!PaperExecution.structuralSurfEnabled(w))continue;
      const q=manualNativeQuote(paperUsdmStream,sym,now);
      if(!q){log('PAPER-MANUAL-WAIT',sym+' · USD_M_FRESH_QUOTE_REQUIRED');return false;}
      quotes.set(sym,q);
    }
    let allClosed = true;
    for (const [sym, w] of rows) {
      const q=quotes.has(sym)?manualNativeQuote(paperUsdmStream,sym,Date.now()):null;
      if(quotes.has(sym)&&!q){allClosed=false;continue;}
      const exit = q?q.price:numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
      const result = await closeCanonicalCloudPosition(sym, w, exit, '🎛️ FECHADO PELA DESK', cfg, tgState);
      if (!result.ok) allClosed = false;
    }
    if (allClosed) tgState.lastCommandId = cmd.id;
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    const structural=PaperExecution.structuralSurfEnabled(w),q=structural?manualNativeQuote(paperUsdmStream,sym,Date.now()):null;
    if(structural&&!q){log('PAPER-MANUAL-WAIT',sym+' · USD_M_FRESH_QUOTE_REQUIRED');return false;}
    const exit = q?q.price:numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
    const result = await closeCanonicalCloudPosition(sym, w, exit, '🎛️ FECHADO PELA DESK', cfg, tgState);
    if (result.ok) tgState.lastCommandId = cmd.id;
    return true;
  }
  tgState.lastCommandId = cmd.id;
  return false;
}

async function notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState) {
  if (!cfg.notifyStatusChange) return false;
  const curActive = Boolean(cfg.botActive);
  if (tgState.lastKnownBotActive === curActive) return false;
  const prevActive = tgState.lastKnownBotActive;
  tgState.lastKnownBotActive = curActive;

  if (curActive) {
    paperExitNotices.enqueue([
      `🟢 <b>ROTEADOR 3 ESTRATÉGIAS (E1 · E2 · E3) ATIVO (v${VERSION})</b>`,
      `🚀 <b>E1</b> Raiz · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada (Paper Top 35 + 753 trades/min · motor compartilhado)`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
      `🌱 Fila Inicial: <code>${esc((candidates || []).slice(0, 6).join(', ') || 'aguardando lote')}</code>`
    ].join('\n'));
  } else if (prevActive === true) {
    paperExitNotices.enqueue(`🟠 <b>BOT PAUSADO PELA DESK</b>\n🛡️ Novas entradas suspensas; posições abertas seguem monitoradas em 1m.`);
  }
  return true;
}

/* =========================================================================
 * 10. CICLO PRINCIPAL 24/7 + PUBLICAÇÃO DA CAIXA-PRETA (/bot_decision_log)
 * ========================================================================= */
let RUNTIME_TG_STATE = null;
let RUNTIME_CYCLE_COUNT = 0;

async function ensureRuntimeStateLoaded() {
  if (RUNTIME_TG_STATE) return RUNTIME_TG_STATE;
  const [s, prevLog] = await Promise.all([
    fbReq('telegram_cloud_state', 'GET', null, true),
    fbReq('bot_decision_log', 'GET')
  ]);
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
    lastTradeBySym: (s?.lastTradeBySym && typeof s.lastTradeBySym === 'object') ? s.lastTradeBySym : {},
    radarAutoLoopLastTriggered: (s?.radarAutoLoopLastTriggered && typeof s.radarAutoLoopLastTriggered === 'object') ? s.radarAutoLoopLastTriggered : {},
    fourPillarPrevSummary: (s?.fourPillarPrevSummary && typeof s.fourPillarPrevSummary === 'object') ? s.fourPillarPrevSummary : {},
    decisionLog: Array.isArray(prevLog?.items) ? prevLog.items : [],
    signalDiagnostics: s?.signalDiagnostics && typeof s.signalDiagnostics === 'object' ? s.signalDiagnostics : null,
    lotMinimumShadows: Array.isArray(s?.lotMinimumShadows)?s.lotMinimumShadows.slice(0,64):[],
    realizedPaperUsd: Number(s?.realizedPaperUsd) || 0,
    paperDay: s?.paperDay || null,
    mlModel: ensureMlModel(s?.mlModel),
    lastCommandId: s?.lastCommandId || '',
    btcRegime: s?.btcRegime || null,
    lastKnownBotActive: typeof s?.lastKnownBotActive === 'boolean' ? s.lastKnownBotActive : null
  };
  return RUNTIME_TG_STATE;
}

async function getLiveBrain16dCached() {
  if (Date.now() - CACHED_BRAIN_16D.ts < 180000) return CACHED_BRAIN_16D.payload;
  const b = await fbReq('ml_brain_live', 'GET');
  CACHED_BRAIN_16D = { ts: Date.now(), payload: b || null };
  return CACHED_BRAIN_16D.payload;
}

async function getC3SetCached() {
  if (Date.now() - CACHED_C3_CLOUD.ts < 180000) return CACHED_C3_CLOUD.set;
  const node = await fbReq('curadoria_c3_cloud', 'GET');
  const next = new Set(Array.isArray(node?.symbols) ? node.symbols.map((s) => String(s).toUpperCase()) : []);
  CACHED_C3_CLOUD = { ts: Date.now(), set: next };
  return next;
}

function paperDay(state) {
  const date = new Date().toISOString().slice(0, 10);
  if (state.paperDay?.date !== date) state.paperDay = { date, count: 0, closedPnlUsd: 0 };
  return state.paperDay;
}

function paperLimit(state, local, cfg) {
  const day = paperDay(state);
  const sameDay = day.date === local.date;
  const count = day.count + (sameDay ? Number(local.count) || 0 : 0);
  const maxTrades = cfg.allowUnlimitedPaperEntries ? 0 : Number(cfg.maxTradesPerDay ?? cfg.maxTradesShift ?? local.maxTrades) || 3;
  if (maxTrades > 0 && count >= maxTrades) return 'limite_diario_paper';
  const net = day.closedPnlUsd + (sameDay ? Number(local.netUsd) || 0 : 0);
  const start = cfg.capitalUsd - net;
  if (!(start > 0) || net <= -start * (Number(local.maxDailyDdPct) || 1.5) / 100) return 'disjuntor_diario_paper';
  if (Number(local.pauseUntilTs) > Date.now()) return 'pausa_disciplinar_paper';
  return null;
}

function mergeOpportunities(cloud, paper, cfg, watching, radarAutoLoop = []) {
  const rows = new Map();
  function add(symbol, side, source) {
    const normalized = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]+USDT$/.test(normalized) || watching?.[normalized] || NO_SURF_SYMBOLS.has(normalized)) return;
    if (cfg.sideMode === 'SHORT_ONLY' && side !== 'SHORT') return;
    if (cfg.sideMode === 'LONG_ONLY' && side !== 'LONG') return;
    const key = normalized + ':' + side;
    if (!rows.has(key)) rows.set(key, { symbol: normalized, side, sources: [] });
    const { sources } = rows.get(key);
    if (!sources.includes(source)) sources.push(source);
  }
  for (const sym of cloud.symbols) add(sym, cloud.preferredSideBySym[sym], 'CLOUD');
  for (const row of paper) add(row.symbol, 'LONG', 'SUPER_PANEL');
  for (const row of radarAutoLoop) add(row.symbol, 'LONG', 'RADAR_AUTO_LOOP');
  return [...rows.values()];
}


// The restored v1.4 panel is the sole LONG entry authority. The other
// discovery sources remain useful for coverage/diagnostics; never let a
// shortlist-only LONG fall back to a different entry strategy.
function partitionPaperEntryAuthority(rows, paperRows) {
  const bySymbol = new Map((paperRows || []).map(row => [row.symbol, row]));
  const eligible = [], observationOnly = [];
  for (const row of rows || []) {
    if (row.side === 'LONG' && (!row.sources?.includes('SUPER_PANEL') || !bySymbol.has(row.symbol))) {
      observationOnly.push(row);
    } else {
      eligible.push(row);
    }
  }
  return { eligible, observationOnly, bySymbol };
}

function paperNativeIntake(coin){
  const rank=Number(coin?.__panelRank);
  const tradesMin=getEffectiveHftMetrics(coin).trMin1;
  return {rank:Number.isInteger(rank)&&rank>=1?rank:null,tradesMin,minimumTradesMin:753,
    allowed:Number.isInteger(rank)&&rank>=1&&rank<=35&&tradesMin>=753};
}

function enforceNativePaperUniverse(rows, stdCoins) {
  return rows.filter(({symbol,sources})=>
    (sources.includes('CLOUD')||sources.includes('SUPER_PANEL')) && paperNativeIntake(stdCoins?.[symbol]).allowed);
}

function describePaperIntake({symbols,coins,funnel,opportunities,watching,cfg,snapshotAt,now,alphaBySymbol=null}){
  const symbolSet=rows=>new Set((rows||[]).map(row=>row.symbol));
  const qualified=symbolSet(funnel?.allQualified), top10=symbolSet(funnel?.top10), top5=symbolSet(funnel?.top5Seed);
  const queued=symbolSet(opportunities), bySymbol={}, counts={};
  const snapshotFresh=Number.isSafeInteger(snapshotAt)&&snapshotAt<=now&&now-snapshotAt<120000;
  for(const sym of symbols){
    const native=paperNativeIntake(coins?.[sym]);
    let reason;
    if(queued.has(sym))reason='encaminhada_motor_paper';
    else if(!snapshotFresh)reason='snapshot_eassets_indisponivel_ou_atrasado';
    else if(native.rank===null||native.rank>35)reason='fora_top35_eassets';
    else if(!native.allowed)reason=native.tradesMin>0?'atividade_abaixo_753_trades_min':'atividade_1m_sem_valor_positivo';
    else if(!funnel)reason='funil_paper_indisponivel';
    else if(!qualified.has(sym)&&cfg?.onlyBinanceAlpha&&alphaBySymbol?.[sym]?.isAlpha===false)reason='fora_cadastro_alpha_super_painel';
    else if(!qualified.has(sym))reason='nao_qualificou_no_funil_original';
    else if(!top10.has(sym))reason='qualificou_fora_top10';
    else if(!top5.has(sym))reason='top10_fora_top5';
    else if(watching?.[sym])reason='ativo_ja_em_monitoramento';
    else if(cfg?.sideMode==='SHORT_ONLY')reason='modo_short_sem_motor_legado';
    else reason='top5_nao_encaminhado';
    counts[reason]=(counts[reason]||0)+1;
    bySymbol[sym]={reason,rank:native.rank,tradesMin:native.tradesMin,minimumTradesMin:native.minimumTradesMin,...(alphaBySymbol?.[sym]?{alpha:alphaBySymbol[sym]}:{})};
  }
  return {snapshotAt:snapshotFresh?snapshotAt:null,snapshotFresh,counts,bySymbol};
}

function selectOriginalPaperOpportunities(paperRows, stdCoins, cfg, watching) {
  const rows = mergeOpportunities({symbols:[]}, paperRows, cfg, watching);
  return enforceNativePaperUniverse(rows, stdCoins);
}

function ledgerTelegramFields(row) {
  const receipt=row?.telegramDelivery;
  if(!receipt||String(row?.snapshot?.signalId||'')!==receipt.signalId)return {};
  return {
    telegramEntryStatus:receipt.status,
    telegramEntrySentAt:receipt.status==='sent'?receipt.recordedAt:0,
    telegramMessageId:receipt.status==='sent'?receipt.messageId:null
  };
}

async function getAdaptiveProfilesCached(force = false) {
  if (!force && Date.now() - CACHED_ADAPTIVE_PROFILES.ts < 180000) {
    return CACHED_ADAPTIVE_PROFILES.profiles;
  }
  const remote = await fbReq('learned_profiles', 'GET');
  const profiles = remote && typeof remote === 'object' && !Array.isArray(remote) ? remote : {};
  CACHED_ADAPTIVE_PROFILES.ts = Date.now();
  CACHED_ADAPTIVE_PROFILES.profiles = profiles;
  return profiles;
}

function pickAutoLoopCandidates(stdCoins, adaptiveProfiles, cfg, lastTriggered = {}, lastSummaryBySym = {}) {
  const maxCoins = Math.max(1, Math.min(40, Math.floor(Number(cfg.radarAutoLoopMaxCoinsPerCycle) || 18)));
  const now = Date.now();
  const dedupeMs = Math.max(60000, Number(cfg.radarAutoLoopDedupeWindowMs) || 45 * 60 * 1000);
  const useLearned = cfg.useLearnedProfiles !== false;
  const skipQuarantine = cfg.skipQuarantinedCoins !== false;
  const scoredRows = [];

  for (const [rawSymbol, coin] of Object.entries(stdCoins || {})) {
    const symbol = String(rawSymbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!symbol.endsWith('USDT') || symbol === 'BTCUSDT' || NO_SURF_SYMBOLS.has(symbol)) continue;
    if (Number(lastTriggered[symbol] || 0) > 0 && now - Number(lastTriggered[symbol]) < dedupeMs) continue;
    const profile = useLearned ? getAdaptiveProfile(adaptiveProfiles, symbol, cfg) : null;
    if (skipQuarantine && profile?.status === 'QUARANTINE') continue;
    const scored = FourPillarRadar.scoreAssetFourPillars(symbol, coin, lastSummaryBySym[symbol] || null, {
      livePrice: numScalar(coin?.price, 0) || 0
    });
    if (!scored) continue;
    lastSummaryBySym[symbol] = {
      oiCurr: scored.oiCurr,
      lsrCurr: scored.lsrCurr,
      updatedAt: now
    };
    if (scored.isExhausted) continue;
    const confidenceBonus = profile ? (Number(profile.confidence) || 60) * 0.22 : 0;
    scoredRows.push({
      symbol,
      score: (Number(scored.ignitionLong) || 0) + confidenceBonus,
      ignitionLong: Number(scored.ignitionLong) || 0,
      confidence: Number(profile?.confidence) || null
    });
  }

  scoredRows.sort((a, b) => b.score - a.score);
  const out = [];
  const add = (symbol) => {
    const sym = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]+USDT$/.test(sym) || sym === 'BTCUSDT' || NO_SURF_SYMBOLS.has(sym) || out.includes(sym)) return;
    if (Number(lastTriggered[sym] || 0) > 0 && now - Number(lastTriggered[sym]) < dedupeMs) return;
    const profile = useLearned ? getAdaptiveProfile(adaptiveProfiles, sym, cfg) : null;
    if (skipQuarantine && profile?.status === 'QUARANTINE') return;
    out.push(sym);
  };

  for (const row of scoredRows.slice(0, maxCoins)) {
    add(row.symbol);
    if (out.length >= maxCoins) break;
  }

  // Match AutoLoop: fill remaining slots with learned non-quarantined profiles.
  if (useLearned && out.length < maxCoins) {
    const learned = Object.entries(adaptiveProfiles || {})
      .filter(([, profile]) => profile && profile.status !== 'QUARANTINE')
      .sort((a, b) => (Number(b[1]?.confidence) || 0) - (Number(a[1]?.confidence) || 0));
    for (const [symbol] of learned) {
      if (out.length >= maxCoins) break;
      add(symbol);
    }
  }

  // Bound the compact previous-cycle map so long-lived workers do not grow it forever.
  const summaryKeys = Object.keys(lastSummaryBySym || {});
  if (summaryKeys.length > 600) {
    summaryKeys.sort((a, b) => Number(lastSummaryBySym[a]?.updatedAt || 0) - Number(lastSummaryBySym[b]?.updatedAt || 0));
    for (const stale of summaryKeys.slice(0, summaryKeys.length - 600)) delete lastSummaryBySym[stale];
  }

  const fallbackPool = ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'BNBUSDT'];
  for (const symbol of fallbackPool) {
    if (out.length >= maxCoins) break;
    add(symbol);
  }
  return out.slice(0, maxCoins).map((symbol) => ({
    symbol,
    side: 'LONG',
    scoreSource: 'FOUR_PILLAR_RADAR',
    learnedProfile: useLearned ? getAdaptiveProfile(adaptiveProfiles, symbol, cfg) : null
  }));
}

function getAdaptiveProfile(profileMap, symbol, cfg) {
  if (cfg?.useLearnedProfiles === false) return null;
  const sym = String(symbol || '').toUpperCase();
  const profile = profileMap && profileMap[sym];
  return profile && typeof profile === 'object' ? profile : null;
}

function evaluateAdaptiveWinningSignature(profile, liveFeature) {
  if (!profile || profile.status === 'QUARANTINE' || !profile.winningSignature || !liveFeature) {
    return { matched: false, score: 50, details: [] };
  }
  const sig = profile.winningSignature;
  let pts = 0;
  const details = [];
  const tpsNowJump = Number(liveFeature.tpsJumpRatio || 1);
  if (Number.isFinite(Number(sig.minTpsJump)) && tpsNowJump >= Number(sig.minTpsJump) * 0.92) {
    pts += 35;
    details.push('TPS ' + tpsNowJump.toFixed(1) + 'x >= padrão ' + sig.minTpsJump + 'x');
  }
  const rsi = Number(liveFeature.rsi || 50);
  const rsiBand = Array.isArray(sig.rsiBand) && sig.rsiBand.length >= 2 ? sig.rsiBand : [48, 72];
  const rMin = Number(rsiBand[0]), rMax = Number(rsiBand[1]);
  if (Number.isFinite(rsi) && rsi >= rMin - 3 && rsi <= rMax + 2) {
    pts += 35;
    details.push('RSI ' + rsi.toFixed(0) + ' na zona campeã [' + rMin + '-' + rMax + ']');
  }
  const cvd = Number(liveFeature.cvdImb4Pct || 0);
  const medianCvd = Number(sig.medianCvdPct);
  if (Number.isFinite(medianCvd) && cvd >= Math.min(1.8, medianCvd * 0.6)) {
    pts += 30;
    details.push('CVD +' + cvd.toFixed(1) + '% alinhado');
  }
  return { matched: pts >= 65, score: pts, details };
}

function isAdaptiveRadarExhaustion(sample, windowBars = 8) {
  if (!sample || typeof sample !== 'object') return false;
  const win = Math.max(2, Number(windowBars) || 8);
  if (Boolean(sample.isExhausted)) return true;
  const rsi = Number(sample.rsi);
  const distBase = Number(sample.distFromBaseAtr);
  const runBars = Number(sample.streakBars ?? sample.barsInMove ?? 0);
  return (Number.isFinite(rsi) && rsi >= 76) ||
    (Number.isFinite(distBase) && distBase > 3.2) ||
    (Number.isFinite(runBars) && runBars >= win);
}

async function getAdaptiveRadarDerivatives(symbol, tf) {
  const period = tf === '1m' || tf === '5m' ? '5m' : (tf === '15m' ? '15m' : '1h');
  const key = String(symbol || '').toUpperCase() + ':' + period;
  const cached = ADAPTIVE_DERIVATIVE_CACHE.get(key);
  if (cached && Date.now() - cached.ts < 90000) return cached.value;

  const base = 'https://fapi.binance.com/futures/data/';
  const urls = [
    base + 'openInterestHist?symbol=' + encodeURIComponent(symbol) + '&period=' + period + '&limit=120',
    base + 'globalLongShortAccountRatio?symbol=' + encodeURIComponent(symbol) + '&period=' + period + '&limit=120'
  ];
  const rows = await Promise.all(urls.map(async (url) => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
      return response.ok ? await response.json() : null;
    } catch (_) { return null; }
  }));
  const parsePoints = (arr, selector) => Array.isArray(arr)
    ? arr.map((item) => ({
        time: Math.floor(Number(item.timestamp) / 1000),
        value: Number(selector(item))
      })).filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
    : [];
  const value = {
    oiPoints: parsePoints(rows[0], (item) => item.sumOpenInterestValue || item.sumOpenInterest),
    lsrPoints: parsePoints(rows[1], (item) => item.longShortRatio),
    period,
    unavailable: !Array.isArray(rows[0]) || !Array.isArray(rows[1])
  };
  ADAPTIVE_DERIVATIVE_CACHE.set(key, { ts: Date.now(), value });
  if (ADAPTIVE_DERIVATIVE_CACHE.size > 240) {
    const oldest = [...ADAPTIVE_DERIVATIVE_CACHE.entries()].sort((a, b) => a[1].ts - b[1].ts).slice(0, 80);
    for (const [oldKey] of oldest) ADAPTIVE_DERIVATIVE_CACHE.delete(oldKey);
  }
  return value;
}

async function drainPaperEntryNotices(notices,onError){
  // Keep Telegram fan-out serial and best-effort, without blocking any
  // candidate in the just-completed Paper scan.
  for(const {symbol,signalId,send} of notices){
    try{await send();}catch(error){onError(symbol,signalId,error);}
  }
}

async function runCloudAlertCycle() {
  paperRuntimeHealth?.startCycle();
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const cycleStart=performance.now();
  const cycleLatency={};
  const cycleSamples=[];
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();
  let nativeSnapshotTransport=localSnap?'LOCAL_IPC':'FIREBASE';

  let [cloudCfg, stdLatestRemote, liq24x7, c3Set] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getC3SetCached()
  ]);
  // The ledger is the only account book. telegram_cloud_state.watching is retained
  // only as a migration source and a derived in-memory tick cache.
  let paperLedgerReady = false;
  let paperMigrationsReady = false;
  let paperLedgerReport = null;
  let canonicalPaperState = null;
  let recoveryStateDirty = false;
  let recoveryLogDirty = false;
  let cloudBookRows = Object.entries(tgState.watching || {}).map(([symbol, position]) => Object.assign({}, position, {
    id: cloudPaperPositionId(symbol, position), symbol, source: 'PAPER_CLOUD'
  }));
  try {
    const ledger = getPaperLedger();
    if (!ledger) throw new Error('ledger_paper_indisponivel');
    // Maintenance is scoped to closed diagnostics and uses the same root CAS
    // as financial transactions. A failure never drops history or stops reads.
    const archive=await ledger.compactHistory();
    if((archive.status==='COMPACTED'||archive.status==='FAILED')&&archive.checkedAt!==lastLedgerArchiveLogAt){
      lastLedgerArchiveLogAt=archive.checkedAt;log('PAPER-LEDGER-ARCHIVE',JSON.stringify(archive));
    }

    // Import Cloud's full historical snapshots once. Browser/Radar/Terminal legacy
    // records are imported by the browser bootstrap from their original local stores;
    // the old paperbot_local_open_state mirror is intentionally no longer trusted.
    canonicalPaperState = await ledger.read();
    if(!canonicalPaperState.migrations?.cloud_v1?.completedAt){
      await ledger.bootstrapLegacyBook('cloud_v1', cloudBookRows,
        (Array.isArray(tgState.history) ? tgState.history : []).map((row) => Object.assign({}, row, { source: 'PAPER_CLOUD' })),
        'CLOUD_FIRST_BOOT');
      canonicalPaperState = await ledger.read();
    }
    if (typeof ledger.getDatabaseKey === 'function') {
      // Safe identity only: hashes database URL + ledger path, never auth credentials.
      tgState.paperLedgerDatabaseKey = ledger.getDatabaseKey();
    }
    tgState.history = Object.values(canonicalPaperState.positions || {}).filter((position) =>
      String(position.source || '').toUpperCase() === 'PAPER_CLOUD' &&
      String(position.status || '').toUpperCase() === 'CLOSED' &&
      position.closeRecord && typeof position.closeRecord === 'object'
    ).map((position) => {
      const record = position.closeRecord.history ||
        (position.closeRecord.id ? position.closeRecord : null);
      return record ? Object.assign({}, record, { id: position.id, source: 'PAPER_CLOUD', ...ledgerTelegramFields(position) }) : null;
    }).filter(Boolean).sort((a, b) => Number(b.closedAt || b.closedSec || 0) - Number(a.closedAt || a.closedSec || 0)).slice(0, 200);
    paperLedgerReady = true;
    paperMigrationsReady = Boolean(
      (canonicalPaperState.account?.paperSession || Number(canonicalPaperState.account?.equityUsd) > 0) &&
      canonicalPaperState.migrations?.browser_v1 &&
      canonicalPaperState.migrations?.cloud_v1
    );

    // Rebuild the Cloud tick manager from canonical OPEN/CLOSING rows on every cycle.
    // A deleted/stale row in telegram_cloud_state can never resurrect a closed trade.
    const nextWatching = {};
    for (const canonical of Object.values(canonicalPaperState.positions || {})) {
      if (String(canonical.source || '').toUpperCase() !== 'PAPER_CLOUD' ||
          !['OPEN', 'CLOSING'].includes(String(canonical.status || '').toUpperCase())) continue;
      const symbol = String(canonical.symbol || '').toUpperCase();
      if (!symbol) continue;
      if (!canonical.snapshot || typeof canonical.snapshot !== 'object') {
        log('PAPER-LEDGER-ORPHAN', `${symbol}: posição canônica sem snapshot; reserva mantida e novas entradas neste símbolo bloqueadas.`);
        continue;
      }
      nextWatching[symbol] = Object.assign({}, canonical.snapshot, ledgerTelegramFields(canonical), {
        id: canonical.id, symbol, source: 'PAPER_CLOUD', ledgerRecoveredAt: Date.now(),
        __paperExitSnapshotRevision: canonical.snapshotRevision ?? 0
      });
    }
    tgState.watching = nextWatching;
    cloudBookRows = Object.values(canonicalPaperState.positions || {}).filter((position) =>
      String(position.source || '').toUpperCase() === 'PAPER_CLOUD' &&
      ['OPEN', 'CLOSING'].includes(String(position.status || '').toUpperCase()) &&
      position.snapshot && typeof position.snapshot === 'object'
    ).map((position) => Object.assign({}, position.snapshot, {
      id: position.id, symbol: position.symbol, source: 'PAPER_CLOUD'
    }));

    // The Worker has just rebuilt its transient tick cache from these same
    // canonical rows. Do not write this self-comparison into state.reconciliation:
    // the browser owns the only real observation of its Radar/Terminal caches.
    paperLedgerReport = {
      mode: 'CANONICAL_CACHE_REBUILT',
      checkedAt: Date.now(),
      cloudOpenCount: Object.keys(nextWatching).length,
      databaseKey: tgState.paperLedgerDatabaseKey || null,
      persisted: false
    };
  } catch (ledgerError) {
    log('PAPER-LEDGER', 'Ledger indisponível; novas entradas ficam bloqueadas: ' + (ledgerError?.message || ledgerError));
  }

  const cfg = mergeRuntimeConfig(cloudCfg);
  cfg.prePartialRejectionPaperEnabled=cloudCfg?.prePartialRejectionPaperEnabled===true;

  // A close may have reached the canonical ledger immediately before a worker crash.
  // Rebuild the history/ML side effects only when that position is absent from the
  // persisted history. The final snapshot was committed together with the close.
  for (const canonical of Object.values(canonicalPaperState?.positions || {})) {
    if (String(canonical.source || '').toUpperCase() !== 'PAPER_CLOUD' ||
        String(canonical.status || '').toUpperCase() !== 'CLOSED') continue;
    const positionId = String(canonical.id || '');
    const closedSymbol = String(canonical.symbol || canonical.snapshot?.symbol || '').toUpperCase();
    const staleWatcher = closedSymbol ? tgState.watching?.[closedSymbol] : null;
    if (staleWatcher && cloudPaperPositionId(closedSymbol, staleWatcher) === positionId) {
      delete tgState.watching[closedSymbol];
      recoveryStateDirty = true;
    }
    // The UI keeps only 200 rows. Older committed closes must not train again.
    if (canonical.closeRecord?.history || canonical.closeRecord?.id) continue;
    if (!positionId || (tgState.history || []).some((record) => String(record.id) === positionId)) continue;
    const closeRecord = canonical.closeRecord && typeof canonical.closeRecord === 'object'
      ? canonical.closeRecord : {};
    const recoveredSnapshot = closeRecord.snapshot || canonical.snapshot;
    if (!recoveredSnapshot || typeof recoveredSnapshot !== 'object') {
      log('PAPER-LEDGER-CLOSE-ORPHAN', `${canonical.symbol || positionId}: fechamento canônico sem snapshot; histórico mantido sem PnL/ML fabricado.`);
      continue;
    }
    const symbol = String(canonical.symbol || recoveredSnapshot.symbol || '').toUpperCase();
    const exit = numScalar(closeRecord.exit, recoveredSnapshot.lastPrice || recoveredSnapshot.entry);
    if (!symbol || !(exit > 0)) {
      log('PAPER-LEDGER-CLOSE-ORPHAN', `${positionId}: snapshot de fechamento incompleto; sem reconstrução automática.`);
      continue;
    }
    const recoveredRecord = recordClosedAndLearn(
      symbol,
      Object.assign({}, recoveredSnapshot, ledgerTelegramFields(canonical), { id: positionId, symbol, source: 'PAPER_CLOUD' }),
      exit,
      String(closeRecord.reason || 'FECHAMENTO RECUPERADO DO LEDGER'),
      cfg,
      tgState,
      canonical.closedAt
    );
    if (typeof getPaperLedger().attachCloseHistory === 'function') {
      try { await getPaperLedger().attachCloseHistory(positionId, recoveredRecord); }
      catch (historyError) { log('PAPER-LEDGER-HISTORY-WARN', `${symbol}: ${historyError?.message || historyError}`); }
    }
    recoveryStateDirty = true;
    recoveryLogDirty = true;
    log('PAPER-LEDGER-CLOSE-RECOVERY', `${symbol}: histórico/ML recuperados para ${positionId} após reinício.`);
  }

  if(paperLedgerReady){
    const watches=recoverClosedWatches(canonicalPaperState.positions,tgState.secondChanceBySym,Date.now());
    if(Object.keys(watches).length){
      tgState.secondChanceBySym={...tgState.secondChanceBySym,...watches};
      recoveryStateDirty=true;
    }
  }

  const configReceivedAt = Date.now();
  const configReceiptStatus = !cloudCfg
    ? 'DEFAULTS_NO_REMOTE_CONFIG'
    : (cfg.operationalStateKnown
      ? (cloudCfg.configRevision ? 'APPLIED' : 'APPLIED_LEGACY')
      : 'CONFIG_RECEIVED_OPERATIONAL_UNKNOWN');
  await publishConfigSyncReceipt('telegramCloud', cloudCfg, configReceivedAt, configReceiptStatus, cycle, cfg);
  await ensureAlphaRegistryCached(false);

  paperRuntimeHealth?.phase('FUNNEL');
  // Account I/O can span a candle boundary. Re-read the actual native collector
  // receipt before running the unchanged funnel; never rewrite the timestamp.
  function refreshNativeSnapshot(transport){
    const latestLocal=readLocalIpcSnapshotIfFresh();
    if(!require('./panel-snapshot-ipc').preferLocalSnapshot(stdLatestRemote,latestLocal,Date.now()))return false;
    stdLatestRemote=latestLocal;nativeSnapshotTransport=transport;return true;
  }
  refreshNativeSnapshot('LOCAL_IPC_REFRESH');
  function nativeCoins(){
    const coins=unpackStandardizedCoins(stdLatestRemote);
    const timelineRead=readNativeTimelineContext(stdLatestRemote?.ts);
    const context=timelineRead.context;
    if(context)for(const [sym,row] of Object.entries(coins)){
      if(context.symbols?.[sym])row.__timelineContext={mode:'OBSERVED_NATIVE_CONTEXT',
        sourceBatchMs:context.sourceBatchMs,observedAt:context.observedAt,frames:context.symbols[sym]};
    }
    if(paperUsdmStream&&Number.isSafeInteger(stdLatestRemote?.ts)&&
      Date.now()>=stdLatestRemote.ts&&Date.now()-stdLatestRemote.ts<120000){
      lastNativePaperTapeSymbols=Object.keys(coins)
        .filter(s=>Number(coins[s]?.__panelRank)>0&&Number(coins[s]?.__panelRank)<=35)
        .sort((a,b)=>coins[a].__panelRank-coins[b].__panelRank);
    }
    return {coins,timelineRead};
  }
  let {coins:stdCoins,timelineRead}=nativeCoins();
  const managedSurfSymbols=Object.values(tgState.watching||{})
    .filter(w=>PaperExecution.structuralSurfEnabled(w)).map(w=>w.symbol);
  // A still-live 0x0 watch may outlast a Top35 slot or survive a new turn.
  // Open positions remain first among pins, and no pin grants entry eligibility.
  const reentryPins=activeReentrySymbols(tgState.secondChanceBySym,Date.now());
  paperUsdmStream?.updateSymbols(lastNativePaperTapeSymbols,[...managedSurfSymbols,...reentryPins],reentryPins);
  void liquidationArchive.flush(surfMarketFeed);
  surfMarketFeed.update(managedSurfSymbols,paperUsdmStream?lastLiquidationTop10:[]);
  paperUsdmStream?.tick();
  void paperUsdmStream?.flush();
  let altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length && !Object.keys(tgState.watching).length && !recoveryStateDirty) {
    void paperUsdmStream?.prewarm();
    void paperUsdmStream?.recoverBackup();
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused, operationalStateKnown: cfg.operationalStateKnown };
  }

  const previousBtcRegime=tgState.btcRegime;
  let btcRegime = await evaluateBtcMacroRegime(stdCoins, previousBtcRegime, legacyV14Runtime.btc);
  tgState.btcRegime = btcRegime;

  let paperRows = [], sweepTop10 = [], originalFunnel=null,alphaBySymbol={};
  function rankNativeCoins(){
  paperRows=[];sweepTop10=[];originalFunnel=null;alphaBySymbol={};
  try {
    const asMap=set=>Object.fromEntries([...set].map(x=>[x,true]));
    legacyV14Runtime.setMarket({c3:c3Set,regime:btcRegime,liquidity:liq24x7,registry:{
      loaded:ALPHA_REGISTRY.loaded,officialBases:asMap(ALPHA_REGISTRY.officialBases),
      perpOnlySyms:asMap(ALPHA_REGISTRY.perpOnlySyms),alphaSubTypeSyms:asMap(ALPHA_REGISTRY.alphaSubTypeSyms),
      onboardMap:Object.fromEntries(ALPHA_REGISTRY.onboardMap)
    }});
    const originalUniverse=Object.fromEntries(Object.entries(stdCoins).filter(([symbol,coin])=>
      symbol==='BTCUSDT'||paperNativeIntake(coin).allowed));
    alphaBySymbol=Object.fromEntries(Object.entries(originalUniverse).filter(([sym])=>sym!=='BTCUSDT').map(([sym,c])=>{
      const a=legacyV14Runtime.panel.classifyBinanceAlphaCoin(sym,Number(c['oi:5m']??c.oi)||0,{},c['exp:5m']==null&&c['exp:1m']==null);
      return [sym,{isAlpha:a.isAlpha,badge:a.badge||null,registrySource:ALPHA_REGISTRY.source,registryUpdatedAt:ALPHA_REGISTRY.registryUpdatedAt??null,registryFreshness:describeAlphaRegistry(ALPHA_REGISTRY,Date.now()).freshness}];
    }));
    const funnel = legacyV14Runtime.panel.evaluateSuperFunnel(originalUniverse, {
      enabledBots: cfg.enabledBots, onlyBinanceAlpha: cfg.onlyBinanceAlpha
    });
    originalFunnel=funnel;
    paperRows = funnel.top5Seed;
    sweepTop10 = funnel.top10;
  } catch (err) {
    log('SUPER-PANEL', 'Falha no scanner Paper: ' + err.message);
  }
  // Only the original Paper funnel supplies candidates. No Cloud-side shortlist,
  // adaptive route, or independent SHORT decision participates in this loop.
  // Cache is fed by authorized historical exports. It never precedes or
  // changes the original ranking and paper evaluation does not await it.
  if(originalFunnel&&Number.isSafeInteger(stdLatestRemote?.ts)&&Date.now()-stdLatestRemote.ts>=0&&Date.now()-stdLatestRemote.ts<=120000){
    lastLiquidationTop10=sweepTop10.slice(0,10).map(row=>typeof row==='string'?row:row.symbol).filter(Boolean);
    lastLiquidationRankAt=stdLatestRemote.ts;
  }else if(Date.now()-lastLiquidationRankAt>120000)lastLiquidationTop10=[];
  surfMarketFeed.update(managedSurfSymbols,paperUsdmStream?lastLiquidationTop10:[]);
  timelineHistoryQueue.update(lastNativePaperTapeSymbols,sweepTop10,paperRows);
  }
  rankNativeCoins();
  let opportunities = selectOriginalPaperOpportunities(paperRows, stdCoins, cfg, tgState.watching);
  let candidates = opportunities.map(row => row.symbol);
  function warmNativeCandidates(){
    void paperUsdmStream?.prewarm([...paperRows,...sweepTop10].map(row=>row.symbol));
    void paperUsdmStream?.recoverBackup(candidates);
  }
  warmNativeCandidates();
  cycleLatency.beforePositionManagementMs=Math.round(performance.now()-cycleStart);
  let logDirty = recoveryLogDirty;

  paperRuntimeHealth?.phase('MANAGEMENT');
  let stateDirty = recoveryStateDirty;
  stateDirty = (await processManualCommandIfAny(cfg, stdCoins, tgState)) || stateDirty;
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  const positionStart=performance.now();
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;
  cycleLatency.positionManagementMs=Math.round(performance.now()-positionStart);
  cycleLatency.observationBatch=cfg.paperObservationBatch||null;
  if(recordFastQuarters(tgState,paperUsdmStream,Date.now()))stateDirty=true;

  paperRuntimeHealth?.phase('LEARNING_AND_INTAKE');
  if(paperLedgerReady)canonicalPaperState=getPaperLedger().getCachedState()||canonicalPaperState;
  const paperSession=canonicalPaperState?.account?.paperSession;
  cfg.paperSessionId=paperSession?.id||null;
  cfg.paperMarginRiskV2=Boolean(paperSession);
  if(paperSession){
    void paperOrderRules.refresh();
    void paperMarketPulse?.refresh();
    cfg.paperOrderRules=paperOrderRules.get;
  }
  const canonicalEquity = Number(canonicalPaperState?.account?.equityUsd);
  // The legacy local-state mirror was removed. Sizing now uses only canonical
  // account equity; no executor-specific realized delta is added a second time.
  cfg.capitalUsd = Number.isFinite(canonicalEquity) && (paperSession || canonicalEquity > 0)
    ? canonicalEquity
    : Number(cfg.capitalUsd);
  let learning=null;
  if(paperLedgerReady){
    try{
      learning=paperAgents.refresh(canonicalPaperState.positions,Date.now());
    }catch(error){log('PAPER-AGENTS',String(error.message));}
  }
  const invalidatedWaves=paperLedgerReady?indexInvalidatedWaves(canonicalPaperState?.positions,Date.now()):{};
  const scannedQueue = [];
  // Management may take several seconds. Do not keep a Top5 assembled before
  // that wait if the collector already delivered a newer genuine native batch.
  // Reuse the original funnel, including the exact same activity/ranking rules.
  const previousNativeSnapshotMs=stdLatestRemote?.ts??null;
  if(refreshNativeSnapshot('LOCAL_IPC_POST_MANAGEMENT')){
    ({coins:stdCoins,timelineRead}=nativeCoins());
    altSyms=Object.keys(stdCoins).filter(s=>!NO_SURF_SYMBOLS.has(s)&&s.endsWith('USDT'));
    btcRegime=await evaluateBtcMacroRegime(stdCoins,previousBtcRegime,legacyV14Runtime.btc);
    tgState.btcRegime=btcRegime;
    const currentManaged=Object.values(tgState.watching||{}).filter(w=>PaperExecution.structuralSurfEnabled(w)).map(w=>w.symbol);
    const currentPins=activeReentrySymbols(tgState.secondChanceBySym,Date.now());
    paperUsdmStream?.updateSymbols(lastNativePaperTapeSymbols,[...currentManaged,...currentPins],currentPins);
    rankNativeCoins();
    opportunities=selectOriginalPaperOpportunities(paperRows,stdCoins,cfg,tgState.watching);
    candidates=opportunities.map(row=>row.symbol);
    warmNativeCandidates();
  }
  cycleLatency.nativeSnapshotTransport=stdLatestRemote?nativeSnapshotTransport:'UNAVAILABLE';
  cycleLatency.nativeSnapshotAgeMs=Number.isSafeInteger(stdLatestRemote?.ts)?Date.now()-stdLatestRemote.ts:null;
  cycleLatency.nativeSnapshotBeforeManagementTs=previousNativeSnapshotMs;
  const legacyPanelBySymbol=new Map(paperRows.map(row=>[row.symbol,row]));
  const intake=describePaperIntake({symbols:altSyms,coins:stdCoins,funnel:originalFunnel,opportunities,
    watching:tgState.watching,cfg,snapshotAt:stdLatestRemote?.ts,now:Date.now(),alphaBySymbol});
  const scanCoverage = {schemaVersion:2,snapshotCount:altSyms.length,snapshotFresh:intake.snapshotFresh,
    snapshotAt:intake.snapshotAt,intakeCounts:intake.counts,bySymbol:{}};
  const inSnapshot = new Set(altSyms);
  function noteCoverage(symbol, status, reason, side, tf) {
    if (!inSnapshot.has(symbol)) return;
    scanCoverage.bySymbol[symbol] = { status, reason, ...(scanCoverage.bySymbol[symbol]?.intake?{intake:scanCoverage.bySymbol[symbol].intake}:{}), ...(side ? { side } : {}), ...(tf ? { tf } : {}) };
  }
  for (const symbol of altSyms) {
    noteCoverage(symbol,'NOT_QUEUED',intake.bySymbol[symbol].reason);
    scanCoverage.bySymbol[symbol].intake=intake.bySymbol[symbol];
  }
  for (const row of opportunities) noteCoverage(row.symbol, 'QUEUED_NO_REPORT', 'sem_parecer_no_ciclo', 'LONG', cfg.engineTf);

  const shadowComparisons = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;
  let telegramEntryConfirmed = 0;
  const paperKlineBudget = { remaining: 4 };

  paperRuntimeHealth?.phase('ENTRY');
  const paperEntryNotices=[];
  const manualApproved=[],manualAudited=new Set();
  const captureManualApproval=(sym,res,paperOpened)=>{
    if(!manualOpportunityWatcher)return;
    try{
      const sig=res.signal,receipt=res.radarEntry?.structureAudit?.legacyReceipt;
      if(!sig||!receipt)return;
      const {symbol,strategyKey,side,tf,entry,stop,liq1,liq2,target,score,oiEff,lsrVal,trMin1}=sig;
      manualApproved.push({candidate:{symbol:sym},alpha:alphaBySymbol[sym]?.isAlpha===true,paperOpened,
        approvedResult:{signal:{symbol,strategyKey,side,tf,entry,stop,liq1,liq2,target,score,oiEff,lsrVal,trMin1},
          radarEntry:{structureAudit:{legacyReceipt:structuredClone(receipt)}}}});
    }catch(error){log('MANUAL-ALERT',String(error?.message||error));}
  };
  const paidBySymbol=indexPaidWaves(canonicalPaperState?.positions,canonicalPaperState?.account?.paperSession?.id,Date.now());
  const waveOrigins=indexWaveOrigins(canonicalPaperState?.positions,canonicalPaperState?.account?.paperSession?.id,Date.now());
  const episodeBySymbol=indexRecentEpisodes(canonicalPaperState?.positions,canonicalPaperState?.account?.paperSession?.id,Date.now(),24*3600000);
  const entryStart=performance.now();
  const macroLoader=createPaperMacroLoader();
  const macroLookahead=paperUsdmStream&&opportunities.length>1?paperMacroLookahead(macroLoader.load):null;
  const effectiveEntryTf=originalPaperTf(cfg);
  const boundarySync=paperUsdmStream&&['1m','5m','15m'].includes(effectiveEntryTf)?createPaperBoundarySync({
    readSnapshot:readLocalIpcSnapshotIfFresh,readTape:(sym,tf)=>readOriginalPaperStream(paperUsdmStream,sym,tf),sleep,
    lookup:snapshot=>{
      const coins=unpackStandardizedCoins(snapshot,false);
      const context=readNativeTimelineContext(snapshot.ts).context;
      if(context)for(const [sym,row] of Object.entries(coins))if(context.symbols?.[sym]){
        row.__timelineContext={mode:'OBSERVED_NATIVE_CONTEXT',sourceBatchMs:context.sourceBatchMs,observedAt:context.observedAt,frames:context.symbols[sym]};
      }
      const universe=Object.fromEntries(Object.entries(coins).filter(([sym,row])=>sym==='BTCUSDT'||paperNativeIntake(row).allowed));
      const refreshed=legacyV14Runtime.panel.evaluateSuperFunnel(universe,{enabledBots:cfg.enabledBots,onlyBinanceAlpha:cfg.onlyBinanceAlpha});
      return new Map(refreshed.top5Seed.map(candidate=>[candidate.symbol,{candidate,coin:coins[candidate.symbol]}]));
    }
  }):null;
  try {
  for (const [i,{symbol:sym,side:discoverySide,sources}] of opportunities.entries()) {
    const legacyPanelRow = legacyPanelBySymbol.get(sym);
    const audit = auditOriginalPaperCandidate(sym, stdCoins[sym], cfg, {
      liq24x7, cooldownBySym: tgState.cooldownBySym, lastTradeBySym: tgState.lastTradeBySym,invalidatedWaves,paidBySymbol,waveOrigins,episodeBySymbol,episodeGuardPaperEnabled:cloudCfg?.paperEpisodeGuardPaperEnabled!==false,ignitionAcceptancePaperEnabled:cloudCfg?.paperIgnitionAcceptancePaperEnabled!==false,operationalReentryPaperEnabled:cloudCfg?.paperOperationalReentryPaperEnabled!==false,waveRenewalPaperEnabled:cloudCfg?.paperWaveRenewalPaperEnabled!==false,entryWindowPaperEnabled:cloudCfg?.paperEntryWindowPaperEnabled!==false,waveCeilingPaperEnabled:cloudCfg?.paperWaveCeilingPaperEnabled!==false,entryProofPaperEnabled:cloudCfg?.paperEntryProofPaperEnabled!==false,cycleEntryPaperEnabled:cloudCfg?.paperCycleEntryPaperEnabled!==false,
      paperKlineBudget, legacyPanelRow, secondChanceBySym:tgState.secondChanceBySym, macroLookahead, macroLoader, boundarySync
    });
    const nextSym=opportunities[i+1]?.symbol;
    if(macroLookahead&&nextSym&&!readOriginalPaperStream(paperUsdmStream,nextSym,effectiveEntryTf).audit.failure){
      macroLookahead.prime(nextSym,effectiveEntryTf);
    }
    const res=await audit;
    manualAudited.add(sym);


    // Observer runs only after v1.4 has made its decision. No network reads.
    if(res.radarEntry){
      try{
        observeEntryContext(res,paperUsdmStream);
        if(learning)paperAgents.observe(res,paperUsdmStream);
      }catch(error){log('PAPER-AGENTS',String(error.message));}
    }
    const dataUnavailable = res.coverageStatus === 'DATA_UNAVAILABLE' || res.veto==='sem_candles_suficientes';
    const candidate = res.radarEntry || {};
    const pulseAt=Number.isSafeInteger(candidate.ts)?candidate.ts:Date.now();
    let marketPulseContext=paperMarketPulse?.candidate(sym,pulseAt)||null;
    if(marketPulseContext)try{marketPulseContext={...marketPulseContext,fusion:combineMarketContext({
      pulse:marketPulseContext,symbol:sym,now:pulseAt,stream:paperUsdmStream,radar:candidate,btcRegime})};}catch(_){/* diagnostic only */}
    const signalId = `TG_SIG_${cycle}_${sym}_${discoverySide}_${nowSec}`;
    candidate.discoverySources = sources;
    const shadowInput = {
      comparisonId: signalId,
      symbol: sym,
      side: discoverySide,
      timestamp: Date.now(),
      // This is a shortlist row, not a candle-aligned Paper decision.
      superPanelReference: { verdict:'NOT_EVALUATED',
        reason:legacyPanelRow?'motor_original_executado_no_worker':'sem_par_local_comparavel' },
      currentCloudAudit: {
        verdict: res.signal ? 'APPROVED' : dataUnavailable ? 'NOT_EVALUATED' : 'VETOED',
        strategyKey: candidate.strategyKey,
        side: candidate.side || discoverySide,
        score: candidate.score,
        reason: res.veto || candidate.vetoReason
      },
      canonicalExecutionGate: {
        verdict: res.signal ? 'PENDING_RESERVATION' : dataUnavailable ? 'SKIPPED' : 'VETOED',
        strategyKey: candidate.strategyKey,
        side: candidate.side || discoverySide,
        score: candidate.score,
        reason: res.veto || candidate.vetoReason || candidate.audit?.routeVeto || ''
      }
    };
    if (res.radarEntry) {
      res.radarEntry.signalId = signalId;
      res.radarEntry.sourcePipeline = 'CLOUD_TELEGRAM_WORKER';
      scannedQueue.push(res.radarEntry);
      delete scanCoverage.bySymbol[sym];
    } else if (!scannedQueue.some(row => row.symbol === sym)) {
      noteCoverage(sym, res.coverageStatus || 'SKIPPED', res.veto || 'sem_parecer_no_ciclo', discoverySide, res.auditTf);
      if (res.paperKlineAudit && scanCoverage.bySymbol[sym]) scanCoverage.bySymbol[sym].paperKlines = res.paperKlineAudit;
    }
    const decisionSample = recordSignalCandidate(tgState, {
      signalId,
      cycle,
      symbol: sym,
      tf: candidate.tf || res.auditTf || cfg.engineTf,
      strategyKey: candidate.strategyKey || 'UNKNOWN',
      side: candidate.side || discoverySide,
      score: candidate.score ?? null,
      scoreThreshold: null,
      mlProb: candidate.mlProb ?? null,
      oosNetPct: candidate.stats?.oosNetPct ?? null,
      backtestTrades: candidate.stats?.totalExec ?? null,
      backtestWinRate: candidate.stats?.winRate ?? null,
      oiEff: candidate.oiEff ?? null,
      oiTr4h: candidate.audit?.oiTr4h ?? null,
      rsi5: candidate.audit?.rsi5 ?? null,
      lsr5: candidate.lsr5 ?? null,
      tpsRatio: candidate.tpsRatio ?? null,
      distBaseAtr: candidate.distBaseAtr ?? null,
      distEma29Pct: candidate.distEma29Pct ?? null,
      routeApproved: candidate.audit?.routeApproved ?? null,
      routeVeto: candidate.audit?.routeVeto ?? null,
      paperEntryContext: res.signal?.paperEntryContext ?? null,
      marketPulse:marketPulseContext,
      phaseObserved: candidate.phaseEvidence?.phase ?? null,
      phaseClose5mSec: candidate.phaseEvidence?.close5mSec ?? null,
      phaseShadow: candidate.phaseShadow || null,
      entryShadow: candidate.entryShadow || null,
      structureAudit: candidate.structureAudit || null,
      paperTriggerId: candidate.structureAudit?.paperTrigger?.eventId || candidate.structureAudit?.legacyReceipt?.eventId || null,
      trapApproved: candidate.audit?.trapApproved ?? null,
      trapType: candidate.trapType ?? null,
      trapVetoReason: candidate.audit?.trapVetoReason ?? null,
      trapPillars: candidate.audit?.trapPillars || [],
      btcRegime: candidate.audit?.btcRegime ?? btcRegime?.code ?? null,
      oosApproved: candidate.audit?.oosApproved ?? null,
      mlApproved: candidate.audit?.mlApproved ?? null,
      isStretchedFromEma29: candidate.audit?.isStretchedFromEma29 ?? null,
      entry: candidate.plan?.entry ?? null,
      stop: candidate.plan?.stop ?? null,
      verdict: res.signal ? 'QUALIFIED' : dataUnavailable ? 'SKIPPED' : 'VETOED',
      reason: res.veto || candidate.vetoReason || 'vetado_auditoria',
      stage:dataUnavailable?'DATA_UNAVAILABLE':res.signal?'QUALIFIED':candidate.structureAudit?.entryDecision?.executionVeto?'EXECUTION':'ANALYSIS_VETO',
      configRevision:cloudCfg?.configRevision||null,
      paperKlines:res.paperKlineAudit||null
    });

    cycleSamples.push(decisionSample);
    if(!res.signal&&decisionSample.entryJournal?.lotMinimumShadow){
      tgState.lotMinimumShadows=rememberLotMinimum(tgState.lotMinimumShadows,decisionSample.entryJournal.lotMinimumShadow,Date.now());
    }
    if (!res.signal) {
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      if (appendDecisionToBlackBox(tgState, {
        signalId,cycle,entryJournal:decisionSample.entryJournal,
        symbol: sym, discoverySources: sources,
        tf: res.radarEntry?.tf || res.auditTf || cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: dataUnavailable ? 'MARKET_DATA' : 'DEEP_AUDIT',
        side: res.radarEntry?.side || discoverySide,
        score: res.radarEntry?.score || 0,
        mlProb: res.radarEntry?.mlProb || 0,
        distEma29Pct: res.radarEntry?.distEma29Pct ?? null,
        distBaseAtr: res.radarEntry?.distBaseAtr ?? null,
        oiEff: res.radarEntry?.oiEff ?? null,
        tpsRatio: res.radarEntry?.tpsRatio ?? null,
        verdict: dataUnavailable ? 'SKIPPED' : 'VETOED',
        reason: res.veto || 'vetado_auditoria'
      })) logDirty = true;
      continue;
    }

    if (cfg.paused || tgState.watching[sym]) {
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento';
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento' });
      if (cfg.paused && appendDecisionToBlackBox(tgState, {
        signalId,cycle,entryJournal:decisionSample.entryJournal,
        symbol: sym, tf: res.signal.tf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    const verifyEntry=()=>{
      const audit=sig.signalAudit?.structureAudit, d=audit?.entryDecision, now=Date.now();
      if (sig.side !== 'LONG' || d?.version !== 'paper-v14-intrabar-1' || !legacyPanelBySymbol.has(sym))
        return {ok:false,reason:'LONG_SEM_AUTORIDADE_SUPER_PANEL_V14'};
      const receipt=audit.legacyReceipt;
      const entryQuote=paperUsdmStream?.window(sym,sig.tf,1,now)?.at(-1);
      const trapQuote=entryQuote||paperUsdmStream?.window(sym,'1m',1,now)?.at(-1);
      const trap=inspectEntryTrap({symbol:sym,now,price:trapQuote?.close,stream:paperUsdmStream});
      decisionSample.entryJournal.finalEntryTrap={...trap,checkedAt:now};
      if(trap.defer)return {ok:false,reason:trap.reason};
      if(receipt?.baseRecovery){
        const live=paperUsdmStream?.window(sym,'1m',1,now)?.at(-1);
        const proof=receipt.baseRecovery;
        const bars=require('./paper-agent-context').confirmed(paperUsdmStream?.closedWindow(sym,'1m',16,now)||[],sym,'1m',now);
        const fresh=require('./paper-entry-trap').newDefendedBase(bars,live?.close,proof.failedAt);
        if(!live||live.marketSource!=='BINANCE_USDM'||live.marketSymbol!==sym||live.marketTf!=='1m'||live.marketTransport!=='BINANCE_USDM_PUBLIC_WS'||
          now-live.marketObservedAtMs>14000||live.marketObservedAtMs>now||live.low<=proof.defendedLow||
          !fresh||fresh.baseAt!==proof.baseAt||fresh.confirmedAt!==proof.confirmedAt||fresh.level!==proof.level)
          return {ok:false,reason:'PAPER_RELOAD_BASE_1M_DESATUALIZADA'};
      }
      if(receipt?.microRecovery){
        const live=paperUsdmStream?.window(sym,'1m',1,now)?.at(-1);
        if(!live||live.marketSource!=='BINANCE_USDM'||live.marketSymbol!==sym||live.marketTf!=='1m'||live.marketTransport!=='BINANCE_USDM_PUBLIC_WS'||now-live.marketObservedAtMs>14000||live.marketObservedAtMs>now||live.marketOpenTimeMs!==Math.floor(now/60000)*60000||live.low<=receipt.microRecovery.defendedLow)return {ok:false,reason:'retomada_micro_sem_cotacao_fresca'};
        const fresh=paperMicroTiming.inspect({symbol:sym,now,price:live.close,stream:paperUsdmStream});
        if(fresh.state!=='RECOVERED'||fresh.confirmedMs!==receipt.microRecovery.confirmedMs||fresh.defendedLow!==receipt.microRecovery.defendedLow||fresh.reclaimHigh!==receipt.microRecovery.reclaimHigh||Math.abs(Number(sig.stop)-fresh.structuralStop)>Math.max(1e-12,Number(sig.stop)*1e-9))return {ok:false,reason:'retomada_micro_desatualizada'};
      }
      if(res.beReentryWatch){
        const fresh=readBeWatch(tgState.secondChanceBySym?.[sym],sym);
        if(fresh?.status!=='READY'||fresh.sourcePositionId!==res.beReentryWatch.sourcePositionId||
          fresh.confirmedMs!==res.beReentryWatch.confirmedMs||receipt?.observedMs<fresh.confirmedMs||(!fresh.newWave&&Number(sig.stop)<fresh.floor)||
          (fresh.watchVersion===2&&(fresh.newWave!==res.beReentryWatch.newWave||fresh.defendedLow!==res.beReentryWatch.defendedLow||Math.abs(Number(sig.stop)-fresh.structuralStop)>Math.max(1e-12,Number(sig.stop)*1e-9))))
          return {ok:false,reason:'retomada_1m_desatualizada'};
      }
      if(!res.beReentryWatch&&!receipt?.microRecovery){
        const quote=paperUsdmStream?.window(sym,'1m',1,now)?.at(-1);
        if(quote?.marketSource==='BINANCE_USDM'&&quote.marketSymbol===sym&&quote.marketTf==='1m'&&
          quote.marketTransport==='BINANCE_USDM_PUBLIC_WS'&&quote.marketOpenTimeMs===Math.floor(now/60000)*60000&&
          Number.isSafeInteger(quote.marketObservedAtMs)&&now-quote.marketObservedAtMs>=0&&now-quote.marketObservedAtMs<=14000){
          const check=paperMicroTiming.inspect({symbol:sym,now,price:quote.close,stream:paperUsdmStream});
          if(check.defer||check.state==='RECOVERED')return {ok:false,reason:'PAPER_REANALISAR_MICRO_1M'};
        }
      }
      if (!d.approved || d.symbol!==sym || d.tf!==sig.tf || d.side!==sig.side ||
          d.setup!==sig.strategyKey || d.eventId!==receipt?.eventId || d.observedMs!==receipt?.observedMs ||
          d.data?.asOfMs!==receipt?.contextMs || sig.paperTrigger!==null || d.triggerCloseSec!==null)
        return {ok:false,reason:'DECISAO_LEGADO_PAPER_DIVERGENTE'};
      return validateLegacyPaper(receipt,{symbol:sym,side:sig.side,tf:sig.tf,setup:sig.strategyKey,
        entry:Number(sig.entry),stop:Number(sig.stop),nowMs:now});
    };
    const finalTrigger=verifyEntry();
    let capBlockReason = null;
    if (!paperLedgerReady) capBlockReason = 'ledger_paper_indisponivel';
    else if (!paperMigrationsReady) capBlockReason = 'migração_inicial_dos_livros_paper_pendente';
    else if (cfg.paused) capBlockReason = 'bot_pausado_na_desk';
    else if (tgState.watching[sym]) capBlockReason = 'ativo_ja_em_monitoramento';
    else if (!finalTrigger.ok) capBlockReason=finalTrigger.reason;

    let ledgerReservation = null;
    if (!capBlockReason) {
      try {
        const reserveResult = await UnifiedPaperEngine.reserveOpen(getPaperLedger(), {
          idempotencyKey: finalTrigger.key,
          symbol: sym,
          side: sig.side,
          source: 'PAPER_CLOUD',
          owner: 'cloud-worker/telegram-top3-notifier.js',
          marginUsd: Number(sig.plan?.sizingSnapshot?.plannedMarginUsd) || 0,
          notionalUsd: Number(sig.plan?.sizingSnapshot?.plannedNotionalUsd) || 0,
          policy: {
            maxOpenPositions: cfg.allowUnlimitedPaperEntries ? 0 : cfg.maxOpenPositions,
            maxOpenLong: cfg.allowUnlimitedPaperEntries ? 0 : cfg.maxOpenLong,
            maxOpenShort: cfg.allowUnlimitedPaperEntries ? 0 : cfg.maxOpenShort,
            maxTradesPerDay: cfg.allowUnlimitedPaperEntries ? 0 : Number(cfg.maxTradesPerDay || cfg.maxTradesShift || 3),
            // Paper Cloud training records daily P&L without pausing on it.
            maxDailyDdPct: 0,
            // Paper training keeps the counter but does not halt on a streak.
            maxConsecutiveLosses: 0,
            pauseMinutes: 60,
            equityUsd: Number(canonicalPaperState?.account?.equityUsd) || cfg.capitalUsd,
            ...(paperSession?{paperSessionId:paperSession.id,paperRiskUsd:Number(sig.plan?.sizingSnapshot?.plannedMaxLossUsd),paperRiskPct:cfg.riskPerTradePct,...(cfg.paperMarginRiskV2?{paperMarginPct:cfg.paperMarginPct,paperLossRoePct:cfg.paperLossRoePct}:{} )}:{} )
          }
        });
        if (!reserveResult.ok) {
          capBlockReason = reserveResult.reason || 'reserva_paper_recusada';
        } else if (reserveResult.recovered) {
          const recoveredRecord = reserveResult.position || null;
          const recovered = recoveredRecord?.snapshot || recoveredRecord;
          if (recovered && !tgState.watching[sym]) tgState.watching[sym] = recovered;
          updateSignalCandidate(tgState, signalId, { verdict: 'RECOVERED', reason: 'posição_recuperada_do_ledger' });
          shadowInput.canonicalExecutionGate.verdict = 'OPENED';
          shadowInput.canonicalExecutionGate.reason = 'posição_canonica_existente';
          shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
          stateDirty = true;
          continue;
        } else {
          ledgerReservation = reserveResult.reservation;
        }
      } catch (ledgerError) {
        capBlockReason = 'ledger_paper_erro: ' + String(ledgerError?.message || ledgerError).slice(0, 160);
      }
    }

    if (capBlockReason) {
      if(manualOpportunityWatcher&&finalTrigger.ok&&!cfg.paused&&!tgState.watching[sym])
        captureManualApproval(sym,res,false);
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = capBlockReason;
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
        signalId,cycle,entryJournal:decisionSample.entryJournal,
        symbol: sym, discoverySources: sources, tf: sig.tf, strategyKey: sig.strategyKey, subBotId: sig.subBotId, stage: 'EXECUTION',
        side: sig.side, score: sig.score, mlProb: sig.mlProb,
        decisionContract: sig.decisionContract || res.radarEntry || null,
        agents12: sig.agents12 || res.radarEntry?.agents12 || [],
        rootPillars: sig.rootPillars || res.radarEntry?.audit?.rootFivePillars || [],
        trapPillars: sig.trapPillars || res.radarEntry?.audit?.trapPillars || [],
        plan: sig.plan || res.radarEntry?.plan || null,
        verdict: 'SKIPPED', reason: capBlockReason
      })) logDirty = true;
      continue;
    }

    sig.signalId = signalId;
    const cloudPosition = {
      id: ledgerReservation.positionId,
      signalId, discoverySources: sources,
      paperTrigger:sig.paperTrigger,
      legacyPaperReceipt:sig.signalAudit?.structureAudit?.legacyReceipt || null,
      source: 'PAPER_CLOUD',
      paperReentryFrom: res.beReentryWatch?.sourcePositionId || null,
      paperReentryRoute: res.beReentryWatch?.route || null,
      paperReentryEvidence:res.beReentryWatch||null,
      sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
      signalCycle: cycle,
      signalScore: sig.score,
      signalScoreThreshold: sig.side==='LONG' ? null : (candidate.audit?.scoreThreshold ?? cfg.minScoreShort),
      signalStats: sig.stats || null,
      signalMetrics: {
        oiEff: sig.oiEff, lsr5: sig.lsrVal, tpsRatio: sig.tpsRatio, atrPct: sig.atrPct,
        distBaseAtr: candidate.distBaseAtr, distEma29Pct: candidate.distEma29Pct,
        rsi5: candidate.audit?.rsi5 ?? null, oiTr4h: candidate.audit?.oiTr4h ?? null
      },
      signalAudit: candidate.audit || null,
      decisionContract: sig.decisionContract || sig.signalAudit || candidate || null,
      agents12: Array.isArray(sig.agents12) ? sig.agents12.slice(0, 12) : (candidate.agents12 || []),
      rootPillars: sig.rootPillars || candidate.audit?.rootFivePillars || [],
      trapPillars: sig.trapPillars || candidate.audit?.trapPillars || [],
      plan: sig.plan || candidate.plan || null,
      sizingSnapshot: sig.plan?.sizingSnapshot || null,
      symbol: sym,
      side: sig.side,
      strategyKey: sig.strategyKey,
      strategyBucket: sig.strategyBucket,
      subBotId: sig.subBotId,
      immuneToBtcReset: Boolean(sig.immuneToBtcReset),
      trapType: sig.trapType,
      tier: sig.tier,
      tf: sig.tf,
      profileTimeframe: sig.profileTimeframe || null,
      surfPresetVersion: 2,
      paperStructuralSurfVersion: 2,
      paperSurfTrailVersion: 3,
      paperSurfAdaptiveVersion: 1,
      paperMacroRunnerVersion:1,paperMacroRunnerPaper:cloudCfg?.paperMacroRunnerPaperEnabled!==false,
      paperMacroRecoveryRunnerVersion:1,paperMacroRecoveryRunnerPaper:cloudCfg?.paperMacroRecoveryRunnerPaperEnabled!==false,
      paperMacroLocalExhaustionVersion:1,paperMacroLocalExhaustionPaper:cloudCfg?.paperMacroLocalExhaustionPaperEnabled!==false,
      paperPrePartialRejectionVersion:1,
      paperLiquidationContextVersion:1,
      paperPrePartialRejectionPaper:cfg.prePartialRejectionPaperEnabled===true,
      paperAdaptiveBeVersion:1,paperAdaptiveBePaper:cloudCfg?.paperAdaptiveBePaperEnabled!==false,
      paperMaturityAuthorityVersion:1,paperFundedLotVersion:1,paperFundedLotPaper:cloudCfg?.paperFundedLotPaperEnabled!==false,
      paperSurfOpenedAt: Date.now(),
      // Apply the previously skipped timeout only to new Paper positions.
      paperExitMaxHoldEligible: true,
      beTriggerRoePct: Number(sig.beTriggerRoePct ?? cfg.beTriggerRoePct ?? 8),
      partialTakePct: cfg.partialTakePct,
      partials: [],
      surfStage: 0,
      partialStage: 0,
      partial1Pct: cfg.partialTakePct,
      partial2Pct: Math.min(cfg.partialTakePct, 100 - cfg.partialTakePct),
      targetTouched: false,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: sig.strategyName,
      leverage: sig.leverage,
      entry: sig.entry,
      stop: sig.stop,
      initialStop: sig.stop,
      finalStop: sig.stop,
      phase: sig.phase || sig.setupPhase || null,
      beTriggerSpotPct: sig.beTriggerSpotPct,
      beTriggerRoePct: sig.beTriggerRoePct,
      beTriggerPrice: sig.beTriggerPrice,
      beLockStopPrice: sig.beLockStopPrice,
      liq1: sig.liq1,
      liq2: sig.liq2,
      target: sig.target,
      approxLiqPrice: sig.approxLiqPrice,
      atrPctAtEntry: sig.atrPct || 1.1,
      lastPrice: sig.entry,
      lastRoePct: 0,
      mfePct: 0,
      maePct: 0,
      partialTaken: false,
      realizedRoePct: 0,
      remWeight: 1.0,
      beLocked: false,
      vacWarned: false,
      mlProb: sig.mlProb,
      vec8: sig.vec8,
      vec16: sig.vec16,
      mlEntryV3: sig.mlEntryV3 || null,
      paperEntryContext: sig.paperEntryContext || null,
      paperMarketPulse:marketPulseContext,
      openedSec: Math.floor(Date.now() / 1000),
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    const beforeCommit=verifyEntry();
    if(!beforeCommit.ok){
      try{await getPaperLedger().releaseReservation(ledgerReservation.reservationId,beforeCommit.reason);}catch(_){}
      shadowInput.canonicalExecutionGate.verdict='SKIPPED';
      shadowInput.canonicalExecutionGate.reason=beforeCommit.reason;
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, {verdict:'SKIPPED',reason:beforeCommit.reason});
      continue;
    }
    cloudPosition.paperEntryValidBeforeMs = beforeCommit.validBeforeMs;
    const ledgerCommit = await UnifiedPaperEngine.commitOpen(getPaperLedger(), ledgerReservation, cloudPosition);
    if (!ledgerCommit.ok) {
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = ledgerCommit.reason || 'commit_open_falhou';
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: shadowInput.canonicalExecutionGate.reason });
      continue;
    }
    tgState.watching[sym] = ledgerCommit.position?.snapshot || cloudPosition;
    paperMicroTiming.consume(sym);
    if (ledgerCommit.idempotent) {
      updateSignalCandidate(tgState,signalId,{verdict:'RECOVERED',reason:'posição_recuperada_do_ledger'});
      shadowInput.canonicalExecutionGate.verdict='OPENED';
      shadowInput.canonicalExecutionGate.reason='posição_canonica_existente';
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      stateDirty=true;
      continue;
    }
    if (sources.includes('RADAR_AUTO_LOOP')) {
      tgState.radarAutoLoopLastTriggered = tgState.radarAutoLoopLastTriggered && typeof tgState.radarAutoLoopLastTriggered === 'object'
        ? tgState.radarAutoLoopLastTriggered : {};
      tgState.radarAutoLoopLastTriggered[sym] = Date.now();
    }
    paperDay(tgState).count++;
    shadowInput.canonicalExecutionGate.verdict = 'APPROVED';
    shadowInput.canonicalExecutionGate.reason = 'reserva_atomica_confirmada';
    shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry,
      positionId:ledgerReservation.positionId,reason:'reserva_atomica_confirmada' });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
      signalId,cycle,entryJournal:decisionSample.entryJournal,
      symbol: sym, discoverySources: sources,
      tf: sig.tf,
      strategyKey: sig.strategyKey,
      subBotId: sig.subBotId,
      stage: 'EXECUTION',
      side: sig.side,
      leverage: sig.leverage,
      trapType: sig.trapType,
      score: sig.score,
      mlProb: sig.mlProb,
      decisionContract: sig.decisionContract || res.radarEntry || null,
      agents12: sig.agents12 || res.radarEntry?.agents12 || [],
      rootPillars: sig.rootPillars || res.radarEntry?.audit?.rootFivePillars || [],
      trapPillars: sig.trapPillars || res.radarEntry?.audit?.trapPillars || [],
      plan: sig.plan || res.radarEntry?.plan || null,
      verdict: 'APPROVED_OPENED',
      reason: `${sig.strategyName} (${sig.leverage}x · Stop -${sig.stopDistPct}% · 0x0 +${sig.beTriggerSpotPct}% Spot)`
    });

    stateDirty = true;
    logDirty = true;
    signalsSent++;
    captureManualApproval(sym,res,true);

    log('SIGNAL', `🚀 [${sig.strategyKey}] ${sig.side} ${sig.leverage}x ${sym} (${sig.strategyName} | ${sig.subBotId} | Stop -${sig.stopDistPct}% | 0x0 +${sig.beTriggerSpotPct}% | Sc ${sig.score})`);
    if (cfg.notifyEntry) paperEntryNotices.push({symbol:sym,signalId,send:async()=>{
      const chartLink = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const deskLink = `${SITE_BASE_URL}/desk.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const shieldBadge = sig.immuneToBtcReset ? ' • <b>🛡️ IMUNE BTC RESET (G5)</b>' : '';
      const sizing=sig.plan?.sizingSnapshot, fx=paperSession?.brlPerUsd;
      const wave=sig.signalAudit?.structureAudit?.liquidationWave;
      const riskMoney=TelegramDashboard.money(sizing?.plannedMaxLossUsd,fx),marginMoney=TelegramDashboard.money(sizing?.plannedMarginUsd,fx);
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>$${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>ENTRADA PAPER CONFIRMADA • ${esc(sym)}</b>\n${esc(sig.strategyKey)} · ${sig.side} ${sig.leverage}x · ${esc(sig.subBotId)} · ${esc(sig.tf)}`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Margem: <b>${marginMoney}</b> · Perda estimada no stop: <b>${riskMoney}</b> (${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')})`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${Number.isFinite(sig.lsrVal)?sig.lsrVal.toFixed(2):'—'}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop estrutural: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        sig.beTriggerRoePct > 0 ? `🔒 0x0 em <code>${fmtPrice(sig.beTriggerPrice)}</code>` : '🔒 Proteção na primeira parcial',
        `💰 Referências iniciais de parcial: ${sig.partial1Pct}% em <code>${fmtPrice(sig.liq1)}</code> · ${sig.partial2Pct}% em <code>${fmtPrice(sig.liq2)}</code>`,
        `🏄 Surf: ${100 - sig.partial1Pct - sig.partial2Pct}% · condução estrutural e liquidez dinâmica; referência inicial <code>${fmtPrice(sig.target)}</code>`,
        sig.side==='LONG' ? `📊 Motor original v1.4: <b>${sig.score}/100</b>` : `📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
        ...(wave?.source?[`🧲 Contexto de liquidez (amostral): ${esc(wave.stage)}`]:[]),
        `🔎 /moeda ${esc(sym)} · /posicoes · /liquidez ${esc(sym)}`,
        `🔗 <a href="${deskLink}">Abrir na Perp Desk</a> · <a href="${chartLink}">Supergráfico Pro</a>`
      ].join('\n'));
      const messageId=Number(entryDelivery.messageId);
      const validReceipt=entryDelivery.ok && Number.isSafeInteger(messageId) && messageId>0;
      const status=validReceipt?'sent':entryDelivery.ok||entryDelivery.uncertain?'unknown':'failed';
      if (validReceipt) telegramEntryConfirmed++;
      const openedPosition=tgState.watching[sym];
      let receiptPersisted=false;
      if(openedPosition){
        try {
          const saved=await getPaperLedger().recordTelegramDelivery(openedPosition.id,signalId,{status,messageId});
          receiptPersisted=saved?.ok===true;
          if(receiptPersisted)Object.assign(openedPosition, ledgerTelegramFields({
            snapshot:{signalId},telegramDelivery:saved.receipt
          }));
          else log('TELEGRAM-RECEIPT-WARN',sym+' · recibo não confirmado no Ledger');
        } catch (_) {
          log('TELEGRAM-RECEIPT-WARN',sym+' · gravação do recibo sem confirmação; não reenviar');
        }
      }
      updateSignalCandidate(tgState, signalId, {
        telegramStatus:status, telegramMessageId:validReceipt?messageId:null,
        telegramReason:entryDelivery.reason||null, telegramReceiptPersisted:receiptPersisted
      });
      stateDirty = true;
    }});
  }
  } finally {
    cycleLatency.entryEvaluationMs=Math.round(performance.now()-entryStart);
    const entryNoticeStart=performance.now();
    await drainPaperEntryNotices(paperEntryNotices,(symbol,signalId,error)=>{
      log('TELEGRAM-ENTRY-WARN',symbol+' · '+String(error?.message||error));
      updateSignalCandidate(tgState,signalId,{telegramStatus:'unknown',telegramReason:'delivery_unconfirmed'});
      stateDirty=true;
    });
    cycleLatency.entryNoticeMs=Math.round(performance.now()-entryNoticeStart);
    if(paperDecisionDiary){
      paperDecisionDiary.observeCycle(cycleSamples,scanCoverage,cycle);
      void paperDecisionDiary.flush();
    }
  }

  paperRuntimeHealth?.phase('DIAGNOSTICS');
  // Diagnostic stage is downstream of all entry/exit decisions.
  // All publication projections use one consistent defensive snapshot, not
  // independent full-book clones for each read-only view.
  const publicationState=paperLedgerReady&&paperMigrationsReady?getPaperLedger().getCachedState():null;
  let sweepContext = null;
  try {
    sweepContext = projectSweepContext({top10:sweepTop10,top5:paperRows,stream:paperUsdmStream,now:Date.now()});
    void archiveSweepContext(sweepContext,cycle);
  } catch (_) { /* An unavailable context must never affect Paper. */ }
  let timelineTop5Context=[],timelineOpenContext=[],timelinePanelContext=[];
  // Desk is a live diagnostic: take the most recent observed batch at
  // publication, separately from the as-of decision context above.
  // Never change the selected candidates, ledger, or execution prices.
  const deskTimelineAt=Date.now();
  const deskTimelineRead=readNativeTimelineContext(deskTimelineAt,deskTimelineAt);
  const deskTimeline=deskTimelineRead.context;
  const deskTimelineCoins=timelineCoinsFromSnapshot(deskTimeline);
  try{timelineTop5Context=projectTimelineTop5(paperRows,deskTimelineCoins,timelineHistoryQueue,deskTimelineAt);}catch(_){/* diagnostic only */}
  try{if(paperLedgerReady&&paperMigrationsReady)timelineOpenContext=projectTimelineOpen(publicationState?.positions,deskTimelineCoins,timelineHistoryQueue,deskTimelineAt);}catch(_){/* diagnostic only */}
  try{timelinePanelContext=projectTimelinePanel(deskTimelineCoins,timelineHistoryQueue,deskTimelineAt);}catch(_){/* diagnostic only */}
  let strategyLab=null;
  try { strategyLab=projectLab(cloudCfg?.strategyLab,tgState.watching,
    paperLedgerReady&&paperMigrationsReady?publicationState?.positions:null,
    tgState.signalDiagnostics?.recent||cycleSamples,paperUsdmStream,Date.now()); } catch (_) { /* Diagnostic only. */ }
  paperRuntimeHealth?.phase('STREAM_STATUS');
  const radarPublication={
    version: VERSION,
    workerCommit: process.env.GITHUB_SHA || null,
    paperUsdmStream:paperUsdmStream?.status() || null,
    paperUsdmOrderRules:paperOrderRules.status(),
    paperRuntimeHealth:paperRuntimeHealth?.snapshot()||null,
    paperMarketPulse:paperMarketPulse?.snapshot()||null,
    paperMacroContext:macroLoader.status(),
    sweepContext,
    agentLearning:learning,
    paperSurfMarket:{...surfMarketFeed.status(),archive:liquidationArchive.status()},
    paperLotMinimumShadows:(tgState.lotMinimumShadows=rememberLotMinimum(tgState.lotMinimumShadows,null,Date.now()).map(row=>observePath(row,paperUsdmStream,Date.now()))),
    paperEngineEdition:'SUPER_ENGINE_DEFINITIVE_PAPER',
    strategyLab,
    timelineHistoryQueue:timelineHistoryQueue.status(),
    liquidationTop10Context:lastLiquidationTop10.flatMap(symbol=>{try{
      const now=Date.now(),obs=surfMarketFeed.liquidationObservation(symbol,now),coin=stdCoins[symbol];
      return [describeLiquidationWave({symbol,now,price:Number(coin?.price),stream:paperUsdmStream,observation:obs,
        pool:liq24x7?.coins?.[symbol]?.leveragePools,timelineContext:coin?.__timelineContext,
        wave:require('./paper-fractal').readWave(paperUsdmStream,symbol,now)})];
    }catch(_){return [];}}),
    timelineTop5Context,
    timelinePanelContext,
    timelineOpenContext,
    timelineNativeContext:{status:deskTimeline?'OBSERVED':'UNAVAILABLE',reason:deskTimelineRead.status,decisionStatus:timelineRead.status,observedAt:deskTimeline?.observedAt??null,sourceBatchMs:deskTimeline?.sourceBatchMs??null,symbols:Object.keys(deskTimeline?.symbols||{}).length,mode:'CONTEXT_ONLY'},
    paperSurfPolicy:{version:2,mode:'STRUCTURAL_LIQUIDITY_NET_BE_AFTER_LIQ1',lowerPockets:true,fixedTarget:'REFERENCE_ONLY',target:'ROLLING_USDM_LIQUIDITY',appliesTo:'NEW_PAPER_V14_LONG'},
    paperStructuralSurf:Object.values(tgState.watching||{}).filter(w=>PaperExecution.structuralSurfEnabled(w)).slice(0,35)
      .map(w=>({symbol:w.symbol,positionId:w.id,stop:w.stop,partialStage:w.partialStage,reference:w.target,
        referenceTouched:w.targetTouched,dataStatus:w.paperSurfData||null,adaptiveBe:w.paperAdaptiveBe||null,coverage:w.paperSurfCoverage||null,trail:w.structuralSurf||null,liquidity:w.paperLiquiditySurf||null,macro:w.paperMacroSurf||null,macroRunner:w.paperMacroRunner||null,netProtection:w.paperNetProtection||null})),
    paperReentryWatch: Object.fromEntries(activeReentrySymbols(tgState.secondChanceBySym,Date.now())
      .slice(0,64).flatMap(sym=>{const obs=readBeWatch(tgState.secondChanceBySym[sym],sym);return obs?[[sym,obs]]:[];})),
    paperAlphaRegistry:describeAlphaRegistry(ALPHA_REGISTRY,Date.now()),
    paperEntryTimingPolicy:{mode:'STRUCTURAL_TRAP_ONLY_WITH_ORIGINAL_TIMING',scope:'PAPER_LONG',rankingUnchanged:true,stopCapPct:cfg.paperMarginRiskV2?null:3.5,existingSurfUnchanged:true,microActiveFall:true},
    timelineEntryPolicy:{mode:'OPTIONAL_ARMING_RECHECK',scope:'PAPER_E1_E3',source:'NATIVE_1M_EMA_AND_USDM_CLOSED',rankingUnchanged:true},
    paperEntryAuthority: {long:'SUPER_PANEL_V14',referenceCommit:'448302c6cf8d691b8fd4f3d8ec3a1fc784b1ac20',implementation:'ORIGINAL_SOURCE_VM',short:'DISABLED_NO_LEGACY_AUTHORITY', cloudAnalysis:false},
    paperDecisionDiary:paperDecisionDiary?.status()||null,
    paperExitNotices:paperExitNotices.status(),
    paperCycleLatency:{...cycleLatency,beforePublicationMs:Math.round(performance.now()-cycleStart)},
    entryJournal: cycleSamples.map(row=>({signalId:row.signalId,symbol:row.symbol,side:row.side,tf:row.tf,
        setup:row.strategyKey,...row.entryJournal})),
    cycle,
    ts: Date.now(),
    paperPositionMarks: paperLedgerReady && paperMigrationsReady
      ? projectPaperPositionMarks(tgState.watching, publicationState?.positions, Date.now(), liq24x7) : [],
    botActive: cfg.botActive,
    paused: cfg.paused,
    onlyBinanceAlpha: cfg.onlyBinanceAlpha,
    adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
    enableExternalRootScanner: cfg.enableExternalRootScanner,
    engineInfo: CACHED_ENGINE_INFO,
    btcRegime: {
      code: btcRegime.code,
      label: btcRegime.label,
      inAnyReset: btcRegime.inAnyReset,
      blockedBotsCount: btcRegime.blockedBotsCount,
      rsi15m: btcRegime.rsi15m,
      rsi1h: btcRegime.rsi1h,
      rsi4h: btcRegime.rsi4h,
      bots: btcRegime.bots
    },
    activeConfig: {
      unifiedPaper: true,
      maxTradesPerDay: cfg.maxTradesPerDay,
      cooldownMin: cfg.cooldownMin,
      beReentryCooldownMin: cfg.beReentryCooldownMin,
      configRevision: String(cloudCfg?.configRevision || ''),
      operationalStateKnown: cfg.operationalStateKnown,
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      enableExternalRootScanner: cfg.enableExternalRootScanner,
      sideMode: cfg.sideMode,
      engineTf: cfg.engineTf,
      minScoreLong: cfg.minScoreLong,
      minScoreShort: cfg.minScoreShort,
      minOiTrend: cfg.minOiTrend,
      leverageCap: cfg.leverage,
      paperStructuralStopCapPct: cfg.paperMarginRiskV2?null:Math.min(3.5,cfg.maxStopPct),
      paperRiskPolicy:cfg.paperMarginRiskV2?'STRUCTURAL_MARGIN_V2':'STRUCTURAL_FIRST_V1',paperMarginPct:cfg.paperMarginPct,paperLossRoePct:cfg.paperLossRoePct,
      riskBudgetRoePct: cfg.riskBudgetRoePct,
      beTriggerRoePct: cfg.beTriggerRoePct, partialTakePct: cfg.partialTakePct, paperAdaptiveBePaperEnabled:cloudCfg?.paperAdaptiveBePaperEnabled!==false,paperMacroRunnerPaperEnabled:cloudCfg?.paperMacroRunnerPaperEnabled!==false,paperMacroRecoveryRunnerPaperEnabled:cloudCfg?.paperMacroRecoveryRunnerPaperEnabled!==false,paperMacroLocalExhaustionPaperEnabled:cloudCfg?.paperMacroLocalExhaustionPaperEnabled!==false,paperEpisodeGuardPaperEnabled:cloudCfg?.paperEpisodeGuardPaperEnabled!==false,paperIgnitionAcceptancePaperEnabled:cloudCfg?.paperIgnitionAcceptancePaperEnabled!==false,paperMacroCycleMode:"SHADOW_ONLY",paperOperationalReentryPaperEnabled:cloudCfg?.paperOperationalReentryPaperEnabled!==false,paperEntryWindowPaperEnabled:cloudCfg?.paperEntryWindowPaperEnabled!==false,paperWaveCeilingPaperEnabled:cloudCfg?.paperWaveCeilingPaperEnabled!==false,paperEntryProofPaperEnabled:cloudCfg?.paperEntryProofPaperEnabled!==false,paperCycleEntryPaperEnabled:cloudCfg?.paperCycleEntryPaperEnabled!==false
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    scanCoverage,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25),
    manualOpportunityAlerts:manualOpportunityWatcher?.status()||{mode:'DISABLED'},
    telegramQuery: telegramQueryPoller?.status()||{enabled:false,menu:'NOT_REGISTERED'},
    telegramSymbolMonitor:telegramSymbolMonitor?.status()||{mode:'DISABLED'},
    telegramPositionReport:telegramPositionReporter?.status()||{enabled:false,intervalMinutes:15},
    paperLedger: {
      schemaVersion: PaperAccountLedger.SCHEMA_VERSION,
      mode: 'ATOMIC_RESERVATIONS_SHADOW_RECONCILIATION',
      publishedAt: Date.now(),
      ready: paperLedgerReady,
      migrationsReady: paperMigrationsReady,
      summary: paperLedgerReady && paperMigrationsReady
        ? PaperAccountLedger.accountSummary(publicationState) : null,
      reconciliation: paperLedgerReport,
      archive: getPaperLedger()?.getArchiveStatus?.()||null
    },
    paperShadow: {
      mode: 'SHADOW_ONLY',
      count: shadowComparisons.length,
      rows: shadowComparisons.slice(-100)
    }
  };
  await fbReq('desk_live_radar','PUT',radarPublication,false,ACK_ONLY);
  // No extra DB reads and no mutation of the snapshots used for execution.
  const queryPositions=paperLedgerReady&&paperMigrationsReady?publicationState?.positions:null;
  const querySession=radarPublication.paperLedger?.summary?.paperSession;
  lastTelegramDashboard={...radarPublication,
    queryRisk:{accountRiskPct:cfg.riskPerTradePct},
    todayClosed:TelegramDashboard.projectToday(queryPositions,querySession,radarPublication.ts),
    sessionHistory:TelegramDashboard.projectSessionHistory(queryPositions,querySession)};

  if (shadowComparisons.length) {
    try {
      await getPaperLedger().saveShadowComparisons(shadowComparisons);
    } catch (shadowError) {
      log('PAPER-SHADOW', 'Falha ao persistir comparação shadow: ' + (shadowError?.message || shadowError));
    }
  }

  if (logDirty || cycle % 4 === 0) {
    await fbReq('bot_decision_log', 'PUT', {
      version: VERSION,
      updatedAt: Date.now(),
      count: (tgState.decisionLog || []).length,
      items: tgState.decisionLog || []
    }, false, ACK_ONLY);
  }

  if (stateDirty || cycle % 3 === 0 || cycle === 1 || tgState.pendingSave) {
    const stateToSave = Object.assign({}, tgState);
    delete stateToSave.decisionLog;
    delete stateToSave.pendingSave;
    // Remove the Cloud watcher cache only after its one-time migration is committed.
    if (paperLedgerReady && canonicalPaperState?.migrations?.cloud_v1) {
      delete stateToSave.watching;
    }
    // Keep legacy Cloud realized-balance/day/history fields until the browser has
    // imported the combined Radar + Terminal + Cloud account and seeded equity once.
    if (paperMigrationsReady) {
      delete stateToSave.history;
      delete stateToSave.realizedPaperUsd;
      delete stateToSave.paperDay;
    }
    tgState.pendingSave = true;
    await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave, {
      unifiedPaper: true,
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      updatedAt: Date.now(),
      version: VERSION
    }), true, ACK_ONLY);
    delete tgState.pendingSave;
  } else {
    // Refresh only the persisted ledger timestamp after a successful clean cycle.
    // Never advertise unsaved positions or refresh on a failed cycle.
    await fbReq('telegram_cloud_state', 'PATCH', { updatedAt: Date.now() }, true, ACK_ONLY);
  }

  // Manual notification discovery is downstream of publication AND state
  // persistence. Its independent original-panel runtime never mutates
  // PAPER ranker memory, candidate queues, or execution configuration.
  if(manualOpportunityWatcher&&paperUsdmStream&&ALPHA_REGISTRY.loaded&&cfg.botActive&&!cfg.paused&&cfg.sideMode!=='SHORT_ONLY'&&
    Number.isSafeInteger(stdLatestRemote?.ts)&&Date.now()-stdLatestRemote.ts>=0&&Date.now()-stdLatestRemote.ts<20000){
    try {
      const universe=Object.fromEntries(Object.entries(stdCoins).filter(([symbol,coin])=>
        symbol==='BTCUSDT'||paperNativeIntake(coin).allowed));
      const asMap=set=>Object.fromEntries([...set].map(x=>[x,true]));
      manualOpportunityRuntime.setMarket({c3:c3Set,regime:btcRegime,liquidity:liq24x7,registry:{
        loaded:ALPHA_REGISTRY.loaded,officialBases:asMap(ALPHA_REGISTRY.officialBases),
        perpOnlySyms:asMap(ALPHA_REGISTRY.perpOnlySyms),alphaSubTypeSyms:asMap(ALPHA_REGISTRY.alphaSubTypeSyms),
        onboardMap:Object.fromEntries(ALPHA_REGISTRY.onboardMap)}});
      const alertFunnel=manualOpportunityRuntime.panel.evaluateSuperFunnel(structuredClone(universe),{
        enabledBots:cfg.enabledBots,onlyBinanceAlpha:false});
      // Reuse same-cycle canonical approvals, including Alpha and newly opened
      // PAPER positions. A normal analysis veto is never bypassed by the
      // notification-only discovery path. Old open positions are not new signals.
      const jobs=manualApproved.slice();
      const excluded=new Set(manualAudited);
      for(let i=0;i<5;i++){
        const candidate=selectManualCandidate({funnel:alertFunnel,excluded,watching:tgState.watching,after:manualOpportunityWatcher.status().lastOffered});
        if(!candidate)break;
        excluded.add(candidate.symbol);
        const sym=candidate.symbol,coin=stdCoins[sym],now=Date.now();
        const alpha=alphaBySymbol[sym]?.isAlpha===true;
        const job={...candidate,coin:structuredClone(coin),cfg:{...cfg},extras:{
          manualAlertOnly:true,manualMicroTiming:require('./paper-micro-timing').createMicroTiming(),
          liq24x7:liq24x7?.coins?.[sym]?{coins:{[sym]:structuredClone(liq24x7.coins[sym])}}:null,
          cooldownBySym:{[sym]:tgState.cooldownBySym?.[sym]},lastTradeBySym:{[sym]:tgState.lastTradeBySym?.[sym]},
          invalidatedWaves:{[sym]:invalidatedWaves?.[sym]},paidBySymbol:{[sym]:paidBySymbol?.[sym]},
          waveOrigins:{[sym]:waveOrigins?.[sym]},episodeBySymbol:{[sym]:episodeBySymbol?.[sym]},
          episodeGuardPaperEnabled:cloudCfg?.paperEpisodeGuardPaperEnabled!==false,
          ignitionAcceptancePaperEnabled:cloudCfg?.paperIgnitionAcceptancePaperEnabled!==false,
          operationalReentryPaperEnabled:cloudCfg?.paperOperationalReentryPaperEnabled!==false,
          waveRenewalPaperEnabled:cloudCfg?.paperWaveRenewalPaperEnabled!==false,
          entryWindowPaperEnabled:cloudCfg?.paperEntryWindowPaperEnabled!==false,
          waveCeilingPaperEnabled:cloudCfg?.paperWaveCeilingPaperEnabled!==false,
          entryProofPaperEnabled:cloudCfg?.paperEntryProofPaperEnabled!==false,
          cycleEntryPaperEnabled:cloudCfg?.paperCycleEntryPaperEnabled!==false,
          paperKlineBudget:{remaining:0},legacyPanelRow:candidate,secondChanceBySym:{[sym]:tgState.secondChanceBySym?.[sym]},
          macroLoader:createPaperMacroLoader()
        }};
        jobs.push({candidate:job,alpha,stillEligible:()=>Date.now()-now<20000&&!tgState.watching?.[sym]});
      }
      manualOpportunityWatcher.offerBatch(jobs);
    }catch(err){log('MANUAL-ALERT',String(err?.message||err));}
  }

  return {
    ok: true,
    version: VERSION,
    cycle,
    botActive: cfg.botActive,
    paused: cfg.paused,
    operationalStateKnown: cfg.operationalStateKnown,
    candidatesCount: candidates.length,
    watchingCount: Object.keys(tgState.watching).length,
    signalsSent,
    paperOpened:signalsSent,
    telegramEntryConfirmed
  };
}

async function main() {
  const onceMode = process.argv.includes('--once');
  if(!onceMode&&process.env.PAPER_USDM_STREAM_ENABLED==='true')paperMarketPulse=createMarketPulse({
    universe:paperOrderRules.universe,fallbackRoster:true,wsSampler:createTickerSampler(),
    read:()=>fbReq(MARKET_PULSE_HISTORY,'GET',null,true),
    write:h=>fbReq(MARKET_PULSE_HISTORY,'PUT',h,true,ACK_ONLY)
  });
  if(!onceMode)paperDecisionDiary=createDecisionDiary({
    read:path=>fbReq(path,'GET',null,true),
    write:(path,changes)=>fbReq(path,'PATCH',changes,true,ACK_ONLY)
  });
  if(!onceMode&&process.env.PAPER_USDM_STREAM_ENABLED==='true'){
    paperRuntimeHealth=createPaperRuntimeHealth({profile:true});
    paperUsdmStream=createPaperUsdmStream({
      recordedTfs:['1m','5m','15m','1h','4h','1d'],
      warmTfs:['1m','5m','15m','1h','4h','1d'],
      read:path=>fbReq(path,'GET'),
      write:(path,changes)=>fbReq(path,'PATCH',changes,true,ACK_ONLY),
      backupRead:createRecorderBackupReader({read:path=>fbReq(path,'GET')}),
      backupFrames:['1m','15m','5m','1h','4h','1d'],
      archiveFetch:require('./paper-usdm-public-archive').createPublicArchiveReader(),
      historyFetch:(symbol,interval,endTime,limit)=>{
        const url=new URL('https://fapi.binance.com/fapi/v1/klines');
        url.search=new URLSearchParams({symbol,interval,endTime,limit}).toString();
        return fetch(url,{signal:AbortSignal.timeout(6000),redirect:'error'});
      },
      onLog:event=>log('USD-M-STREAM',event)
    });
  }
  log('START', `Iniciando Roteador 3 Estratégias (E1/E2/E3) v${VERSION} (ciclo=${POLL_SEC}s, turno=${MAX_RUN_MINUTES}m, once=${onceMode})`);
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  const telegramRequest=async(method,payload)=>{
    const r=await fetch('https://api.telegram.org/bot'+TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
    return r.json();
  };
  if(!onceMode&&TELEGRAM_BOT_TOKEN&&/^[1-9]\d*$/.test(String(TELEGRAM_EXPLICIT_CHAT_ID))){
    const {createSymbolMonitor,encryptedMonitorStore}=require('./telegram-symbol-monitor');
    const store=encryptedMonitorStore(TELEGRAM_BOT_TOKEN,{
      read:()=>fbReq('telegram_symbol_monitors_v1','GET',null,true),
      write:state=>fbReq('telegram_symbol_monitors_v1','PUT',state,true,ACK_ONLY)
    });
    telegramSymbolMonitor=createSymbolMonitor({
      ...store,getSnapshot:()=>lastTelegramDashboard,getStream:()=>paperUsdmStream,
      send:text=>telegramRequest('sendMessage',{chat_id:TELEGRAM_EXPLICIT_CHAT_ID,text,parse_mode:'HTML',disable_web_page_preview:true}),
      onError:msg=>log('TG-MONITOR',msg)
    });
  }
  const dashboardOptions={monitor:telegramSymbolMonitor,chatId:TELEGRAM_EXPLICIT_CHAT_ID,getSnapshot:()=>lastTelegramDashboard,
    request:telegramRequest,onError:msg=>log('TG-DASHBOARD',msg)};
  const dashboard=!onceMode&&TELEGRAM_BOT_TOKEN&&TELEGRAM_EXPLICIT_CHAT_ID?TelegramDashboard.createQueryPoller(dashboardOptions):null;
  const positionReporter=dashboard?.enabled?TelegramDashboard.createPositionReporter({...dashboardOptions,
    // The Actions collector is singleton. Reserve precisely one compact node
    // per snapshot quarter before sending, including across worker rotation.
    claimSlot:async(slot,at)=>{
      const path='telegram_position_report_cursor';
      const prior=await fbReq(path,'GET',null,true);
      if(Number.isSafeInteger(prior?.slot)&&prior.slot>=slot)return false;
      await fbReq(path,'PUT',{slot,claimedAt:at},true,ACK_ONLY);
      return true;
    }
  }):null;
  // Only the explicitly configured recipient is used for this additional
  // notification channel; no fallback to a discovered Telegram chat.
  if(!onceMode&&paperUsdmStream&&TELEGRAM_BOT_TOKEN&&TELEGRAM_EXPLICIT_CHAT_ID&&process.env.PAPER_MANUAL_OPPORTUNITY_ALERTS!=='false'){
    manualOpportunityRuntime=createLegacyV14Runtime();
    manualOpportunityWatcher=createManualOpportunityWatcher({
      audit:job=>auditOriginalPaperCandidate(job.symbol,job.coin,job.cfg,job.extras),
      readQuote:(symbol,tf)=>paperUsdmStream?.window(symbol,tf,1,Date.now())?.at(-1),
      claim:async(symbol,alert,ttl)=>{
        const path='telegram_manual_alert_cursor/'+symbol;
        const old=await fbReq(path,'GET',null,true);
        const t=Date.now();
        if(old?.eventId===alert.eventId||Number.isSafeInteger(old?.claimedAt)&&t-old.claimedAt<ttl)return false;
        const ack=await fbReq(path,'PUT',{claimedAt:t,eventId:alert.eventId,setup:alert.setup},true,ACK_ONLY);
        return Boolean(ack);
      },
      send:sendTelegramMessageDetailed,site:SITE_BASE_URL,onIssue:msg=>log('MANUAL-ALERT',msg)
    });
  }
  telegramQueryPoller=dashboard;
  telegramPositionReporter=positionReporter;
  let dashboardTimer=null;
  // Independent bounded history writer; never wait on it in the engine cycle.
  const historyTimer=paperUsdmStream?setInterval(()=>{
    paperUsdmStream.tick();
    void paperUsdmStream.flush();
    // Recovery and socket maintenance cannot depend on the duration of a
    // Paper cycle. The recovery function retains its bounded concurrency,
    // per-symbol backoff, and most recently confirmed native priorities.
    void paperUsdmStream.recoverFrameBackup();
  },10000):null;
  if(dashboard?.enabled){
    void dashboard.start();
    dashboardTimer=setInterval(()=>{void dashboard.poll();void positionReporter?.tick();void telegramSymbolMonitor?.tick();},5000);
  }

  while (Date.now() < deadline) {
    try {
      const res = await runCloudAlertCycle();
      if (onceMode) {
        log('ONCE-OK', JSON.stringify(res));
        break;
      }
    } catch (err) {
      log('CYCLE-ERR', err?.message || String(err));
      if (onceMode) throw err;
    }
    await sleep(POLL_SEC * 1000);
  }
  if(dashboardTimer)clearInterval(dashboardTimer);
  if(historyTimer)clearInterval(historyTimer);
  paperRuntimeHealth?.close();
  dashboard?.stop();
  positionReporter?.stop();
  telegramSymbolMonitor?.stop();
  surfMarketFeed.close();
  paperMarketPulse?.close();
  await manualOpportunityWatcher?.handoff();
  paperUsdmStream?.close();
  const [handoff,diaryHandoff,noticeHandoff]=await Promise.all([paperUsdmStream?.flush(true),paperDecisionDiary?.handoff(),paperExitNotices.handoff()]);
  if(noticeHandoff?.pending||noticeHandoff?.dropped)log('PAPER-EXIT-NOTICE','handoff_incomplete pending='+noticeHandoff.pending+' dropped='+noticeHandoff.dropped);
  if(diaryHandoff?.pending||diaryHandoff?.dropped)log('PAPER-DIARY','handoff_incomplete pending='+diaryHandoff.pending+' dropped='+diaryHandoff.dropped+' error='+(diaryHandoff.lastError||'NONE'));
  if(handoff?.pending||handoff?.dropped)log('USD-M-STREAM','handoff_history_incomplete pending='+handoff.pending+' dropped='+handoff.dropped+' error='+(handoff.lastError||'NONE'));
  log('END', `Turno v${VERSION} encerrado com segurança.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[TG-BOT-FATAL]', err?.stack || err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  readOriginalPaperStream,
  readOriginalPaperInputs,
  paperMacroLookahead,
  samePaperMacroCandle,
  createPaperMacroLoader,
  readWarmPaperContext,
  drainPaperEntryNotices,
  selectOriginalPaperOpportunities,
  describePaperIntake,
  ensureAlphaRegistryCached,
  unpackStandardizedCoins,
  VERSION,
  recordSignalCandidate, updateSignalCandidate,
  loadRealEncryptosEngine,
  loadRealEngineInVm,
  runCloudAlertCycle,
  selectAltRootShortlist,
  selectBidirectionalShortlistWithDiagnostics,
  classifyAndRouteStrategy,
  resolvePillarAgentVote,
  resolveOosApproval,
  resolvePhaseGate,
  resolveDirectionalOiTrend,
  resolveDeskMetricGate,
  resolveMedian20Gate,
  resolveA12AgentState,
  getEffectiveOiTrend,
  getEffectiveHftMetrics,
  calcClosedBarAnalytics,
  auditCandidateFull,
  checkOpenVirtualSignals,
  projectPaperPositionMarks,
  mergeRuntimeConfig,
  buildConfigSyncReceipt,
  evaluateSymbolCooldownGate,
  resolveCloudSizingSnapshot,
  mergeOpportunities, partitionPaperEntryAuthority, ensureMlModel, trainMlFromClosedTrade, paperLimit,
  predictStrategySpecialistMlProb, checkPaperPosition, pickAutoLoopCandidates, enforceNativePaperUniverse, observePerpFlow, requestPerpFlowRepair, fetchPaperEntryKlines
};

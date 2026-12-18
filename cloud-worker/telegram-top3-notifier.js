/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — DECISÃO E1/E2/E3 COMPARTILHADA COM PAPER/SUPER PAINEL v4.9.0
 * Arquivo Oficial: cloud-worker/telegram-top3-notifier.js (v4.9.0)
 * Node.js 20 Puro (Zero Deps Externas) • Sidecar 24/7 • ML especialista por estratégia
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
const path = require('path');
const vm = require('vm');
const EngineControlConfig = require('../js/core/engine-control-config.js');
const SharedE123Decision = require('../js/strategy/shared-e123-decision.js');
const FourPillarRadar = require('../js/strategy/four-pillar-radar.js');

const PaperExecution = require('../js/strategy/paper-execution.js');
const UnifiedPaperEngine = require('../js/strategy/unified-paper-engine.js');
const PaperAccountLedger = require('../js/core/paper-account-ledger.js');
const SuperPanel = require('../js/ui/super-ensemble-panel.js');
const VERSION = '5.1.0';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
let PAPER_LEDGER = null;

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
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const LOCAL_IPC_SNAPSHOT_PATH = String(
  process.env.ENCRYPTOS_LOCAL_SNAPSHOT || '/tmp/eassets_standardized_latest.json'
).trim();

const POLL_SEC = Math.max(12, Number(process.env.TG_POLL_SEC || 20));
// Test mode applies only to simulated Paper execution; the Worker records virtual positions in the Paper ledger.
const PAPER_TEST_MODE = String(process.env.PAPER_TEST_MODE || 'false').trim().toLowerCase() === 'true';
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
  beTriggerRoePct: Math.max(35, Number(process.env.TG_BE_ROE_PCT || 35)),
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
  notifyStatusChange: true,
  notifyPeriodicAnalysis: String(process.env.TG_PERIODIC_ANALYSIS || 'true').toLowerCase() !== 'false',
  analysisIntervalMin: Math.max(15, Math.min(360, Number(process.env.TG_ANALYSIS_INTERVAL_MIN || 30)))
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
  const deskOperationalEnabled = readOperationalEnabled(cloudCfg);
  const operationalStateKnown = deskOperationalEnabled !== null;
  m.paperTestMode = PAPER_TEST_MODE;
  const operationalEnabled = resolveOperationalEnabled(cloudCfg, PAPER_TEST_MODE);
  m.paused = !operationalEnabled;
  m.maxTradesPerDay = resolveDailyTradeCap(m, PAPER_TEST_MODE);

  const sharedSource = cloudCfg && cloudCfg.engineControl
    ? cloudCfg
    : Object.assign({}, ENV_DEFAULTS, cloudCfg || {});
  const sharedControl = EngineControlConfig.fromLegacy(sharedSource);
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
  m.cooldownSec = Math.max(600, Number(m.cooldownMin || 45) * 60);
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

// Only an absent Desk flag defaults to active in explicit PAPER test mode; an explicit pause always wins.
function resolveOperationalEnabled(cloudCfg, paperTestMode = false) {
  const configured = readOperationalEnabled(cloudCfg);
  return configured === null ? Boolean(paperTestMode) : configured;
}

// A zero cap disables only the daily entry count; ledger exposure and loss policies remain active.
function resolveDailyTradeCap(cfg = {}, paperTestMode = false) {
  if (paperTestMode) return 0;
  const raw = cfg.maxTradesPerDay ?? cfg.maxTradesShift ?? 3;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 3;
}

function shouldSendPeriodicAnalysis(lastAttemptAt, now = Date.now(), intervalMs = 30 * 60 * 1000) {
  const last = Math.max(0, Number(lastAttemptAt) || 0);
  const current = Number(now);
  const interval = Math.max(1, Number(intervalMs) || 30 * 60 * 1000);
  return !last || (Number.isFinite(current) && current - last >= interval);
}

function buildPeriodicMarketBrief(input = {}) {
  const cfg = input.cfg && typeof input.cfg === 'object' ? input.cfg : {};
  const now = Number(input.now) || Date.now();
  const opportunities = Array.isArray(input.opportunities) ? input.opportunities : [];
  const radarCandidates = Array.isArray(input.radarCandidates) ? input.radarCandidates : [];
  const coins = input.coins && typeof input.coins === 'object' ? input.coins : {};
  const candidateLines = radarCandidates.slice(0, 5).map((row) => {
    const symbol = String(row?.symbol || '').toUpperCase();
    const price = numScalar(coins[symbol]?.price, 0);
    const score = Number(row?.radarScore);
    const confidence = Number(row?.learnedProfile?.confidence);
    const details = [];
    if (price > 0) details.push('(engine, cloudCfg, receivedAt, status, cycle, effectiveConfig) {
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
  const saved = await fbReq(`engine_config_sync_status/${engine}`, 'PATCH', receipt);
  return saved ? receipt : null;
}

async function fbReq(pathName, method = 'GET', bodyObj = null, required = false) {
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
    const res = await fetch(`${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${authQ}`, opts);
    if (!res.ok && required) throw new Error('Firebase ' + res.status);
    return res.ok ? await res.json() : null;
  } catch (_) {
    if (required) throw new Error('Firebase indisponível para ' + method + ' ' + clean);
    return null;
  }
}

function readLocalIpcSnapshotIfFresh() {
  try {
    if (!LOCAL_IPC_SNAPSHOT_PATH || !fs.existsSync(LOCAL_IPC_SNAPSHOT_PATH)) return null;
    const st = fs.statSync(LOCAL_IPC_SNAPSHOT_PATH);
    if (Date.now() - st.mtimeMs > 28000) return null;
    const raw = fs.readFileSync(LOCAL_IPC_SNAPSHOT_PATH, 'utf8');
    if (!raw || raw.length < 80) return null;
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) {
    return null;
  }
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
    return { ok: false, messageId: null, reason: err?.message || 'network' };
  }
}

async function sendTelegramMessage(htmlText) {
  const result = await sendTelegramMessageDetailed(htmlText);
  return Boolean(result.ok);
}

/* =========================================================================
 * 2. REGISTRO BINANCE ALPHA / SCANNER DE RAIZ E1 & SANDBOX
 * ========================================================================= */
async function ensureAlphaRegistryCached(force = false) {
  const now = Date.now();
  if (!force && ALPHA_REGISTRY.loaded && (now - ALPHA_REGISTRY.ts < 3600000)) return ALPHA_REGISTRY;
  if (ALPHA_REGISTRY.loading) return ALPHA_REGISTRY;
  ALPHA_REGISTRY.loading = true;
  try {
    const [fapiRes, spotRes] = await Promise.all([
      fetch('https://fapi.binance.com/fapi/v1/exchangeInfo', { signal: AbortSignal.timeout(7000) }).catch(() => null),
      fetch('https://data-api.binance.vision/api/v3/exchangeInfo', { signal: AbortSignal.timeout(7000) }).catch(() => null)
    ]);
    const spotBases = new Set();
    if (spotRes && spotRes.ok) {
      const sd = await spotRes.json().catch(() => null);
      for (const s of (sd?.symbols || [])) {
        if (s?.status === 'TRADING' && s.quoteAsset === 'USDT') spotBases.add(cleanBaseToken(s.symbol));
      }
    }
    if (fapiRes && fapiRes.ok) {
      const fd = await fapiRes.json().catch(() => null);
      for (const s of (fd?.symbols || [])) {
        if (s?.contractType !== 'PERPETUAL' || s?.status !== 'TRADING') continue;
        const sym = String(s.symbol || '').toUpperCase();
        const base = cleanBaseToken(sym);
        if (spotBases.size > 20 && !spotBases.has(base)) ALPHA_REGISTRY.perpOnlySyms.add(sym);
        if (Array.isArray(s.underlyingSubType) && s.underlyingSubType.some((t) => /ALPHA|MEME|SEED|NEW/i.test(String(t)))) {
          ALPHA_REGISTRY.alphaSubTypeSyms.add(sym);
        }
        if (Number(s.onboardDate) > 0) ALPHA_REGISTRY.onboardMap.set(sym, Number(s.onboardDate));
      }
      ALPHA_REGISTRY.loaded = true;
      ALPHA_REGISTRY.ts = now;
      ALPHA_REGISTRY.source = 'fapi+vision';
    }
  } catch (_) {
  } finally {
    ALPHA_REGISTRY.loading = false;
  }
  return ALPHA_REGISTRY;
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
function unpackStandardizedCoins(stdLatest) {
  const out = {};
  if (!stdLatest || typeof stdLatest !== 'object') return out;
  const direct = stdLatest.coins || stdLatest.data || {};

  const mat = stdLatest.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    mat.cols.forEach((c, i) => { idx[c] = i; });
    const g = (arr, k, fb = 0) => {
      const p = idx[k];
      if (p === undefined || p >= arr.length) return fb;
      const n = Number(arr[p]);
      return Number.isFinite(n) ? n : fb;
    };
    const gv = (arr, matrixKey, directCoin, directKey, fb = 0) => {
      if (idx[matrixKey] !== undefined) return g(arr, matrixKey, fb);
      const raw = directCoin && directCoin[directKey];
      if (raw === null || raw === undefined || raw === '') return fb;
      const value = Number(raw);
      return Number.isFinite(value) ? value : fb;
    };
    let rank = 0;
    for (const [rawSym, arr] of Object.entries(mat.rows)) {
      if (!Array.isArray(arr) || !arr.length) continue;
      const sym = String(rawSym).toUpperCase().endsWith('USDT') ? String(rawSym).toUpperCase() : `${String(rawSym).toUpperCase()}USDT`;
      const p = g(arr, 'p', 0);
      if (p <= 0) continue;
      rank++;
      const directCoin = direct[sym] && typeof direct[sym] === 'object' ? direct[sym] : {};
      const directHasNullExp =
        Object.prototype.hasOwnProperty.call(directCoin, 'exp:5m') && directCoin['exp:5m'] == null &&
        Object.prototype.hasOwnProperty.call(directCoin, 'exp:1m') && directCoin['exp:1m'] == null;
      const matrixHasSpotExp = idx.e5 !== undefined || idx.e1 !== undefined;
      out[sym] = Object.assign({}, directCoin, {
        __hasNullExp: Boolean(directHasNullExp || !matrixHasSpotExp),
        price: p,
        'price:1m': p,
        'price_change:1D': gv(arr, 'c1d', directCoin, 'price_change:1D', 0),
        'oi:5m': gv(arr, 'oi5', directCoin, 'oi:5m', 0),
        'oi_trend:5m': gv(arr, 'oiTr5', directCoin, 'oi_trend:5m', 0),
        'oi_trend:4h': gv(arr, 'oiTr4h', directCoin, 'oi_trend:4h', 0),
        'lsr:5m': gv(arr, 'lsr5', directCoin, 'lsr:5m', 1.40),
        'lsr_trend:5m': gv(arr, 'lsrTr5', directCoin, 'lsr_trend:5m', 0),
        'lsr_trend:4h': gv(arr, 'lsrTr4h', directCoin, 'lsr_trend:4h', 0),
        'trades_second:1m': gv(arr, 'tps1', directCoin, 'trades_second:1m', 0),
        'trades_second:5m': gv(arr, 'tps5', directCoin, 'trades_second:5m', 0),
        'trades_second:30m': gv(arr, 'tps30', directCoin, 'trades_second:30m', 0),
        'trades_level:1m': gv(arr, 'tl1', directCoin, 'trades_level:1m', 0),
        'trades_level:5m': gv(arr, 'tl5', directCoin, 'trades_level:5m', 0),
        'trades_level:15m': gv(arr, 'tl15', directCoin, 'trades_level:15m', 0),
        'trades_level:1h': gv(arr, 'tl1h', directCoin, 'trades_level:1h', 0),
        'trades_minute:1m': gv(arr, 'trm1', directCoin, 'trades_minute:1m', 0),
        'trades_minute:5m': gv(arr, 'trm5', directCoin, 'trades_minute:5m', 0),
        'trades_minute:30m': gv(arr, 'trm30', directCoin, 'trades_minute:30m', 0),
        'trades:1D': gv(arr, 'trd1d', directCoin, 'trades:1D', 0),
        'exp:1m': gv(arr, 'e1', directCoin, 'exp:1m', 0),
        'exp:5m': gv(arr, 'e5', directCoin, 'exp:5m', 0),
        'exp:15m': gv(arr, 'e15', directCoin, 'exp:15m', 0),
        'exp:1h': gv(arr, 'e1h', directCoin, 'exp:1h', 0),
        'exp:4h': gv(arr, 'e4h', directCoin, 'exp:4h', 0),
        'exp_btc:1m': gv(arr, 'eb1', directCoin, 'exp_btc:1m', 0),
        'exp_btc:5m': gv(arr, 'eb5', directCoin, 'exp_btc:5m', 0),
        'exp_btc:15m': gv(arr, 'eb15', directCoin, 'exp_btc:15m', 0),
        'exp_btc:1h': gv(arr, 'eb1h', directCoin, 'exp_btc:1h', 0),
        'exp_btc:4h': gv(arr, 'eb4h', directCoin, 'exp_btc:4h', 0),
        'rsi:1m': gv(arr, 'rsi1', directCoin, 'rsi:1m', 50),
        'rsi:5m': gv(arr, 'rsi5', directCoin, 'rsi:5m', 50),
        'rsi:15m': gv(arr, 'rsi15', directCoin, 'rsi:15m', 50),
        'range_level:1m': gv(arr, 'rng1', directCoin, 'range_level:1m', 0),
        'range_level:5m': gv(arr, 'rng5', directCoin, 'range_level:5m', 0),
        'range_level:15m': gv(arr, 'rng15', directCoin, 'range_level:15m', 0),
        'range_level:30m': gv(arr, 'rng30', directCoin, 'range_level:30m', 0),
        'range_level:1h': gv(arr, 'rng1h', directCoin, 'range_level:1h', 0),
        'range_level:4h': gv(arr, 'rng4h', directCoin, 'range_level:4h', 0),
        'range_level:1D': gv(arr, 'rng1d', directCoin, 'range_level:1D', 0),
        __panelRank: rank,
        __tpsRatio: gv(arr, 'tpsR', directCoin, '__tpsRatio', 1),
        __stage: g(arr, 'stg', 0),
        __stageScore: g(arr, 'stgSc', 0)
      });
    }
  }

  let fbRank = Object.keys(out).length;
  for (const [rawSym, v] of Object.entries(direct)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const sym = String(rawSym).toUpperCase();
    if (!sym.endsWith('USDT') || out[sym]) continue;
    const p = numScalar(v['price:1m'] ?? v.price ?? v['price:5m'], 0);
    if (p <= 0) continue;
    fbRank++;
    out[sym] = Object.assign({
      price: p,
      __panelRank: fbRank,
      __hasNullExp: Object.keys(v).length > 5 && v['exp:5m'] == null && v['exp:1m'] == null
    }, v);
  }

  if (CACHED_SANDBOX) {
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
  const nowSec = Math.floor(Date.now() / 1000);

  for (const [sym, c] of Object.entries(stdCoins)) {
    if (!sym.endsWith('USDT') || NO_SURF_SYMBOLS.has(sym) || watchingMap?.[sym]) continue;
    const px = numScalar(c?.price, 0) || 0;
    if (px <= 0) continue;

    const oiUsd = numScalar(c?.['oi:5m'] ?? c?.oi, 0) || 0;
    const sharedContext = SharedE123Decision.normalizeCoinContext(c, stdCoins.BTCUSDT || {});
    const hasNullExp = sharedContext.hasNullExp;
    const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, c, hasNullExp);
    if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
      if ((c.__panelRank || 99) <= 12) skippedDiagnostics.push({
        symbol: sym, stage: 'SHORTLIST', verdict: 'SKIPPED', reason: 'nao_e_binance_alpha'
      });
      continue;
    }

    const hft = sharedContext.hft;
    const panelRank = Number(c.__panelRank || 99);
    // Same Paper/Super Panel universe gate: native eAssets Top 35 and at least 753 trades/minute.
    if (panelRank > 35 || hft.trMin1 < 753) {
      skippedDiagnostics.push({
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
      if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
        symbol: sym, stage: 'PAPER_FUNNEL', verdict: 'SKIPPED',
        reason: `livro_frio(${hft.trMin1}/m · ${hft.tpsRatio}x · OI4h ${oiTr4h})`
      });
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
        if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
          symbol: sym, stage: 'PAPER_FUNNEL', verdict: 'SKIPPED',
          reason: distributionTrap ? 'armadilha_distribuicao_' + decision.side :
            fallingKnife ? 'macro_falling_knife_' + decision.side : 'climax_rsi_funding_' + decision.side
        });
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
      if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
        symbol: sym, stage: 'PAPER_GAVETAS', verdict: 'SKIPPED',
        reason: `sem_gaveta_E1_E2_E3(LSR_${lsr5.toFixed(2)}_OI_${oiEff.toFixed(2)}_EB_${eb5.toFixed(1)})`
      });
      continue;
    }
    const chosenRsi = chosen.side === 'SHORT' ? 100 - rsi5 : rsi5;
    const chosenChange = chosen.side === 'SHORT' ? -chg1d : chg1d;
    if (!chosen.hasSolidCause && chosen.bucket === 'E1_WAVE_START' && (chosenRsi > 71 || chosenChange >= 28)) {
      if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
        symbol: sym, stage: 'PAPER_GAVETAS', verdict: 'SKIPPED', reason: 'E1_sem_causa_solida_com_exaustao'
      });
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
  for (const cut of pool.slice(candidateCap, candidateCap + 8)) {
    skippedDiagnostics.push({
      symbol: cut.sym, stage: 'SHORTLIST_CAP', verdict: 'SKIPPED',
      reason: `fora_da_fila_de_processamento_${candidateCap}(rank_${cut.rank})`
    });
  }
  return {
    symbols: chosenCandidates.map((x) => x.sym),
    preferredSideBySym: Object.fromEntries(chosenCandidates.map((x) => [x.sym, x.preferredSide])),
    forcedBucketBySym: {},
    syntheticCoinsBySym: {},
    skippedDiagnostics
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

async function fetchKlinesResilient(sym, tf = '15m', limit = 360) {
  const cleanSym = String(sym || '').toUpperCase();
  const ttlMs = tf === '1m' ? 14000 : 38000;
  const cacheMap = tf === '1m' ? KLINE_1M_CACHE : KLINE_CACHE;
  const cacheKey = `${cleanSym}:${tf}:${limit}`;
  const hit = cacheMap.get(cacheKey);
  if (hit && (Date.now() - hit.ts) < ttlMs) return hit.rows;

  const parseBin = (arr, mult = 1) => dedupeCandlesAsc(arr.map((k) => {
    const o = parseFloat(k[1]) * mult, h = parseFloat(k[2]) * mult, l = parseFloat(k[3]) * mult, c = parseFloat(k[4]) * mult;
    const vCoin = (parseFloat(k[5]) || 0) / mult, qv = parseFloat(k[7]) || (vCoin * c), trades = Number(k[8]) || 0;
    const tbCoin = (parseFloat(k[9]) || 0) / mult, tbQuote = parseFloat(k[10]) || (tbCoin * c);
    return {
      time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c,
      volume: qv > 0 ? qv : vCoin * c, rawVolCoin: vCoin, quoteVolume: qv, trades,
      takerBuyVol: qv > 0 ? (tbQuote > 0 ? tbQuote : estimateBarBuyVol(o, h, l, c, qv)) : (tbCoin > 0 ? tbCoin * c : estimateBarBuyVol(o, h, l, c, vCoin * c))
    };
  }));

  const tryUrl = async (url, mult = 1, minRows = 15) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return [];
      const arr = await r.json();
      return (Array.isArray(arr) && arr.length >= minRows) ? parseBin(arr, mult) : [];
    } catch (_) {
      return [];
    }
  };

  const minNeed = Math.min(limit, tf === '1m' ? 2 : 25);
  const isPerpFirst = ALPHA_REGISTRY.perpOnlySyms.has(cleanSym) || cleanSym !== 'BTCUSDT';
  const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;
  const spotUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;

  let rows = await tryUrl(isPerpFirst ? fapiUrl : spotUrl, 1, minNeed);
  if (rows.length < minNeed) rows = await tryUrl(isPerpFirst ? spotUrl : fapiUrl, 1, minNeed);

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

  if (rows.length >= minNeed) {
    cacheMap.set(cacheKey, { ts: Date.now(), rows });
    if (cacheMap.size > 140) cacheMap.delete(cacheMap.keys().next().value);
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
  if (forcedBucket) {
    const forced = String(forcedBucket).toUpperCase();
    const forcedMap = { E1: 'E1_WAVE_START', E2: 'E2_PULLBACK', E3: 'E3_NEW_OPPORTUNITY' };
    if (forcedMap[forced]) {
      bucket = forcedMap[forced];
      bucketState = bucketState || 'TRIGGERED';
    }
  }

  const nearDynamicEmas = isLong
    ? Number(barInfo.distEma29Pct) >= -2.0 && Number(barInfo.distEma29Pct) <= 3.6
    : Number(barInfo.distEma29Pct) <= 2.0 && Number(barInfo.distEma29Pct) >= -3.6;
  const releaseNow = Boolean(
    (fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp || fClosed.rangeReleaseDown || fClosed.boxBreakoutDown)) ||
    (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp || fLive.rangeReleaseDown || fLive.boxBreakoutDown)) ||
    (bucketDecision.hasSolidCause && (isLong
      ? (curPrice >= barInfo.boxHigh12 * 0.999 || barInfo.closedBar.close > barInfo.closedBar.open)
      : (curPrice <= barInfo.boxLow12 * 1.001 || barInfo.closedBar.close < barInfo.closedBar.open)) && distBaseAtr <= 2.45)
  );
  const reloadSignal = Boolean(
    (fClosed && (fClosed.wyckoffReaccumSweepLps || fClosed.wyckoffRedistributionLps)) ||
    (fLive && (fLive.wyckoffReaccumSweepLps || fLive.wyckoffRedistributionLps)) ||
    (nearDynamicEmas && (isLong
      ? (barInfo.closedBar.low <= barInfo.ema21 * 1.008 && barInfo.closedBar.close > barInfo.closedBar.open && curPrice >= barInfo.ema21 * 0.997)
      : (barInfo.closedBar.high >= barInfo.ema21 * 0.992 && barInfo.closedBar.close < barInfo.closedBar.open && curPrice <= barInfo.ema21 * 1.003)))
  );
  const springOr2ndWave = Boolean(
    isFreshLtb ||
    (fClosed && (fClosed.wyckoffSpringBull || fClosed.wyckoffSpringBear || fClosed.boxSweepReclaimUp || fClosed.boxSweepReclaimDown)) ||
    (fLive && (fLive.wyckoffSpringBull || fLive.wyckoffSpringBear || fLive.boxSweepReclaimUp || fLive.boxSweepReclaimDown)) ||
    (bucket === 'E3_NEW_OPPORTUNITY' && releaseNow &&
      (isLong ? Number(barInfo.lowerWickPct) >= 24 && barInfo.closedBar.close > barInfo.closedBar.open
        : Number(barInfo.upperWickPct) >= 24 && barInfo.closedBar.close < barInfo.closedBar.open))
  );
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
    side: normalizedSide, bucket, bucketState, oiEff, derivedEb: expBtc, hftJump,
    maxTl: hft.maxTl, trMin1: hft.trMin1, hasSolidCause: bucketDecision.hasSolidCause,
    releaseNow, closedTaker: directionalTaker,
    liveContinuation: Boolean(liveContinuation), reloadSignal, springOr2ndWave,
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
  else if (!engineDecision.winner.triggered) routeVeto = 'gatilho_compartilhado_' + strategyKey + '_aguardando';
  const triggerDetail = approved
    ? strategyKey + ' · ' + bucket + ' · score ' + engineDecision.winner.score
    : '';
  return {
    strategyKey, strategyBucketId, strategyTitle, approved, routeVeto, triggerDetail,
    distBaseAtr, boxPosFrac, macroRange, macroOk: Boolean(macroPermission),
    isRootEntry: Boolean(approved && bucket === 'E1_WAVE_START'),
    rootFivePillarsApproved, rootPillars,
    candleShieldVeto,
    isStretchedFromEma29: Boolean(candleShieldVeto && candleShieldVeto.startsWith('Esticada')),
    sharedPaperDecision: true,
    effRange
  };
}

async function evaluateBtcMacroRegime(stdCoins, prevRegime) {
  const [btc15, btc1h, btc4h] = await Promise.all([
    fetchKlinesResilient('BTCUSDT', '15m', 48),
    fetchKlinesResilient('BTCUSDT', '1h', 48),
    fetchKlinesResilient('BTCUSDT', '4h', 40)
  ]);
  const mod = CACHED_SANDBOX?.EncryptosBtcRegimeBots;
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
  if (!mod?.computeAutoTrendlines || !Array.isArray(candles) || candles.length < 24) {
    return { freshBreakLong: false, freshBreakShort: false };
  }
  try {
    const nowClosed = candles.slice(0, -1);
    const prev2Closed = candles.slice(0, -3);
    const resNow = mod.computeAutoTrendlines(nowClosed, tf, { strictBacktest: true });
    const resOld = prev2Closed.length >= 20 ? mod.computeAutoTrendlines(prev2Closed, tf, { strictBacktest: true }) : null;

    const brokenLtbNow = Boolean(resNow?.brokenLtb || resNow?.ltb?.broken);
    const brokenLtbOld = Boolean(resOld?.brokenLtb || resOld?.ltb?.broken);
    const brokenLtaNow = Boolean(resNow?.brokenLta || resNow?.lta?.broken);
    const brokenLtaOld = Boolean(resOld?.brokenLta || resOld?.lta?.broken);

    return {
      freshBreakLong: Boolean(brokenLtbNow && !brokenLtbOld),
      freshBreakShort: Boolean(brokenLtaNow && !brokenLtaOld)
    };
  } catch (_) {
    return { freshBreakLong: false, freshBreakShort: false };
  }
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

function signalDiagnosticsStrategyRow(diag, strategyKey) {
  const key = String(strategyKey || 'UNKNOWN');
  if (!diag.byStrategy[key]) {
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
  diag.recent.unshift(sample);
  if (diag.recent.length > 300) diag.recent.length = 300;
  diag.totals.evaluated += 1;
  row.evaluated += 1;
  if (sample.verdict === 'VETOED') {
    diag.totals.vetoed += 1;
    row.vetoed += 1;
    const reason = String(sample.reason || 'veto_sem_motivo').slice(0, 100);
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

async function auditCandidateFull(sym, coinObj, btcCandlesTf, btcRegime, mlModel, cfg, extras = {}) {
  ensureStrategyModulesLoaded();
  if (cfg.onlyAltsRoot && NO_SURF_SYMBOLS.has(sym)) {
    return { signal: null, veto: 'major_excluida_surf', radarEntry: null };
  }

  const oiUsd = numScalar(coinObj?.['oi:5m'], 0) || 0;
  const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, coinObj);
  if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
    return { signal: null, veto: 'nao_e_binance_alpha', radarEntry: null };
  }

  // C10: respect the Desk timeframe and the learned champion timeframe for each coin.
  const learnedProfile = extras.learnedProfile && extras.learnedProfile.status !== 'QUARANTINE'
    ? extras.learnedProfile : null;
  const eng = loadRealEngineInVm();
  const profileTimeframe = cfg.useLearnedProfiles !== false ? (learnedProfile?.bestTf || null) : null;
  const layers = EngineControlConfig.resolveTimeframes(cfg.engineControl?.mtf?.entryTf || cfg.engineTf, profileTimeframe, cfg.engineControl);
  let tf = cfg.mtfEnabled ? layers.entryTf : (cfg.engineTf || '15m');
  // Match AutoLoop: 1m is used only when the learned profile explicitly approves 1m.
  if (tf === '1m' && (!learnedProfile || learnedProfile.bestTf !== '1m')) tf = '5m';
  const btcCandlesForTf = tf === cfg.engineTf ? btcCandlesTf : await fetchKlinesResilient('BTCUSDT', tf, cfg.engineCandlesLimit);
  const candlesTf = await fetchKlinesResilient(sym, tf, cfg.engineCandlesLimit);
  const macroTfList = [...new Set([layers.macroPrimaryTf, layers.macroSecondaryTf, layers.confirmationTf])];
  const macroRows = await Promise.all(macroTfList.map((macroTf) => fetchKlinesResilient(sym, macroTf, Math.min(160, Math.max(60, cfg.engineCandlesLimit)))));
  const macroByTf = Object.fromEntries(macroTfList.map((macroTf, index) => [macroTf, macroRows[index]]));
  const macroContext = {
    mode: cfg.engineControl?.mtf?.macroFilterMode || 'BALANCED',
    primary: summarizeMacroTrend(macroByTf[layers.macroPrimaryTf], layers.macroPrimaryTf),
    secondary: summarizeMacroTrend(macroByTf[layers.macroSecondaryTf], layers.macroSecondaryTf),
    confirmation: summarizeMacroTrend(macroByTf[layers.confirmationTf], layers.confirmationTf),
    entryTf: tf, layers
  };
  const curPrice = candlesTf[candlesTf.length - 1]?.close || numScalar(coinObj?.price, 0);
  if (!candlesTf || candlesTf.length < 40 || curPrice <= 0) {
    return { signal: null, veto: 'sem_candles_suficientes', radarEntry: null };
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
  const baseSavedDna = typeof eng?.loadSavedDnaSpecs === 'function' ? eng.loadSavedDnaSpecs() : [];
  const adaptiveDnaSpecs = Array.isArray(baseSavedDna) ? baseSavedDna.slice() : [];
  if (learnedProfile?.dnaSpec && typeof learnedProfile.dnaSpec === 'object' &&
      !adaptiveDnaSpecs.some((spec) => spec && spec.id === learnedProfile.dnaSpec.id)) {
    adaptiveDnaSpecs.unshift(learnedProfile.dnaSpec);
  }
  const panelMaster = typeof eng?.getGlobalPanelStrategy === 'function' ? eng.getGlobalPanelStrategy() : null;
  const needsRadarDerivatives = Boolean(extras.radarAutoLoopOnly || (learnedProfile && prelimSide === 'LONG'));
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
        config: {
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
  const route = classifyAndRouteStrategy({
    side,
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

  const directionalTakerRatio = side === 'SHORT'
    ? Number(barInfo.closedBarTakerShort)
    : Number(barInfo.closedBarTakerLong);
  const deskOiGate = resolveDeskMetricGate(
    oiAvailable ? directionalOiTrend : null,
    cfg.minOiTrend
  );
  const flowEvidence = {
    ratio: directionalTakerRatio, minimum: cfg.minTakerRatio,
    wick: side === 'LONG' ? barInfo.upperWickPct : barInfo.lowerWickPct,
    realTaker: Number.isFinite(barInfo.closedBar.takerBuyVol) && barInfo.closedBar.takerBuyVol >= 0 && barInfo.closedBar.volume > 0,
    freshBreak: side === 'LONG' ? SharedE123Decision.freshClosedBreak(candlesTf.slice(0, -1), tf, CACHED_SANDBOX?.EncryptosTrendlinesLtb?.computeAutoTrendlines).long : SharedE123Decision.freshClosedBreak(candlesTf.slice(0, -1), tf, CACHED_SANDBOX?.EncryptosTrendlinesLtb?.computeAutoTrendlines).short,
    directionalClose: side === 'LONG' ? barInfo.closedBarBull : barInfo.closedBarBear,
    macroCause: Boolean(accum.hasHtfAccum && btcSupportsSide),
    flowConfirmed: Boolean(oiAvailable && deskOiGate.approved && Number(hft.tpsRatio) >= 1.25),
    nearBase: route.distBaseAtr <= 3.1 && Math.abs(barInfo.distEma29Pct) <= cfg.maxDistEma29Pct,
    rejected: side === 'LONG' ? curPrice < barInfo.closedBar.close : curPrice > barInfo.closedBar.close
  };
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

  const macroBiasOpposes = (snapshot) => snapshot && snapshot.bias && snapshot.bias !== 'UNAVAILABLE' && snapshot.bias !== 'NEUTRAL' && snapshot.bias !== side;
  const macroMode = macroContext.mode;
  const macroUnavailable = [macroContext.primary, macroContext.secondary, macroContext.confirmation].some((x) => x.bias === 'UNAVAILABLE');
  const macroVeto = cfg.mtfEnabled && macroMode === 'STRICT'
    ? (macroUnavailable || [macroContext.primary, macroContext.secondary, macroContext.confirmation].some((x) => x.bias !== side))
    : (cfg.mtfEnabled && macroMode === 'BALANCED' && macroBiasOpposes(macroContext.primary) && macroBiasOpposes(macroContext.secondary));

  const isDecoupledG5 = Boolean(riskPlan?.immuneToBtcReset ||
    (side === 'LONG' && btcRegime?.inAnyReset && eb5Val > 1.5 && eb1h >= 0));
  const inC2OrC3 = Boolean(alphaInfo.isAlpha || extras.inC3 ||
    (oiUsd >= 1500000 && oiUsd <= 42000000) ||
    (oiUsd === 0 && oiTr4h >= 3.5));
  const subBotId = assignDynamicSubBotTag(side, route.strategyKey, trapAudit?.trapType, isDecoupledG5, isFreshLtbSide, accum, {
    btcReset: btcRegime?.inAnyReset,
    eb5: eb5Val,
    eb1h,
    flipped: extras.flipped,
    rsi5: rsi5Val,
    inC2OrC3
  });

  const botEnabledByUser = cfg.enabledBots?.[subBotId] !== false;
  const botAllowedByRegime = side === 'SHORT' || isDecoupledG5 || !btcRegime?.bots ||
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
  const effectiveTriggerApproved = Boolean(route.approved && (
    (route.isRootEntry && route.rootFivePillarsApproved) ||
    (!route.isRootEntry && (trapPillarsApproved || closedEngineConfirmed || route.rootFivePillarsApproved))
  ));

  const baseScore = Math.max(
    trapPillarsApproved ? Number(trapAudit.score || 0) : 0,
    Number(closedLive?.scoreLong || 0),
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

  let veto = null;
  if (macroVeto) veto = macroMode === 'STRICT'
    ? 'macro_mtf_nao_alinhado_1d_4h_1h'
    : 'macro_mtf_4h_1d_contra_operacao';
  else if (!phaseGate.approved) veto = `fase_${phaseGate.actual}_abaixo_minimo_${phaseGate.required}`;
  else if (!median20Gate.approved) veto = `trades_abaixo_mediana20(${median20Gate.ratio === null ? 'indisponivel' : median20Gate.ratio.toFixed(2) + 'x'})`;
  else if (!deskOiGate.approved) veto = `oi_trend_direcional(${Number(deskOiGate.observed).toFixed(2)}<${deskOiGate.minimum})`;
  else if (!deskTakerGate.approved) veto = `taker_contexto(${deskTakerGate.observed ?? 'indisponivel'}; minimo=${deskTakerGate.minimum}; ${deskTakerGate.mode})`;
  else if (!botEnabledByUser) veto = `bot_${subBotId}_desligado_desk`;
  else if (!botAllowedByRegime) veto = `btc_reset_bloqueou_${subBotId}_correlacionada`;
  else if (!reentryAllowed) veto = reentryReason;
  else if (isStretchedFromEma29 && !route.isRootEntry) veto = `Distância EMA29 ${fmtSigned(barInfo.distEma29Pct, 2)}% acima do limite Desk ${cfg.maxDistEma29Pct}%`;
  else if (!route.approved) veto = route.routeVeto || `veto_${route.strategyKey}`;
  else if (!effectiveTriggerApproved) veto = `veto_5pilares(${trapAudit?.vetoReason || 'sem_confirmacao_estrategia'})`;
  else if (riskPlan && !riskPlan.feasible) veto = riskPlan.vetoReason || 'risco_inviavel';
  else if (!riskPlan || Number(riskPlan.netRR) < cfg.minCorridorRR) veto = `corredor_livre_inferior_${cfg.minCorridorRR}R(${riskPlan?.netRR ?? 'indisponivel'})`;
  else {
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

  const pList = Array.isArray(trapAudit?.pillars) ? trapAudit.pillars : [];
  const agents12 = []; // Compatibilidade com históricos antigos.
  const stratDisplay = `${route.strategyTitle}${alphaInfo.isAlpha ? ` · ${alphaInfo.badge}` : ''} (R${route.effRange})`;
  const radarEntry = {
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
    verdict: veto ? 'VETOED' : 'APPROVED',
    monitoringState: SharedE123Decision.monitoringState(riskPlan?.vetoReason || veto, side === 'LONG' ? curPrice < barInfo.closedBar.close : curPrice > barInfo.closedBar.close),
    vetoReason: veto || `APROVADA ${route.strategyKey} (${effLev}x · Base ${route.distBaseAtr} ATR)`,
    strategyName: stratDisplay,
    stats: {
      totalExec: Number(stats.totalExec || 0),
      winRate: Number(stats.winRate || 0),
      oosNetPct: Number((stats.oosNetPct || 0).toFixed(1))
    },
    audit: {
      routeApproved: Boolean(route.approved),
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
      phaseGateApproved: phaseGate.approved,
      phaseMinRequired: phaseGate.required,
      median20Approved: median20Gate.approved,
      tradesMedian20Ratio: median20Gate.ratio,
      deskOiGate,
      deskTakerGate, flowEvidence,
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
    plan: { entry, stop, liq1, liq2, target, stopDistPct, stopMode: requestedStopMode, approxLiqPrice: riskPlan?.approxLiqPrice || null, sizingSnapshot: cloudSizingSnapshot },
    macroContext,
    agents12,
    ts: Date.now()
  };

  if (veto) return { signal: null, veto, radarEntry };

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

function recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState) {
  const res = calcCombinedRoe(w, exitPx, cfg);
  const nowSec = Math.floor(Date.now() / 1000);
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
    openedSec: w.openedSec || 0,
    telegramEntryStatus: String(w.telegramEntryStatus || 'untracked'),
    telegramEntrySentAt: Number(w.telegramEntrySentAt) || 0,
    closedSec: nowSec,
    closedAt: Date.now(),
    reason
  };
  if (Number(w.surfPresetVersion) === 2 && rec.plannedQty > 0) {
    const legs = w.partials || [];
    const tail = PaperExecution.leg(w.side, w.entry, exitPx, rec.plannedQty * w.remWeight);
    rec.partials = legs;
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
  rec.mlOutcome = trainMlFromClosedTrade(tgState.mlModel, {
    ...rec, roePct: res.totalRoePct, netPct: res.totalNetPct
  }) || 'N/A';
  if (tgState.mlModel?.symbolMemory) {
    const memory = tgState.mlModel.symbolMemory;
    const prior = memory[sym] || {};
    memory[sym] = {
      ...prior, closed: (prior.closed || 0) + 1, netSumPct: (prior.netSumPct || 0) + res.totalNetPct,
      lastStrategy: rec.strategyKey, lastMfePct: rec.mfePct, lastMaePct: rec.maePct,
      lastOutcome: rec.mlOutcome, updatedAt: rec.closedAt
    };
  }

  tgState.lastTradeBySym = (tgState.lastTradeBySym && typeof tgState.lastTradeBySym === 'object') ? tgState.lastTradeBySym : {};
  tgState.lastTradeBySym[sym] = {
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

  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.history.unshift(rec);
  if (tgState.history.length > 200) tgState.history.length = 200;
  recordSignalOutcome(tgState, rec);
  return rec;
}


async function closeCanonicalCloudPosition(sym, w, exitPx, reason, cfg, tgState) {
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
      netUsd: Number(((roe.totalRoePct / 100) * Number(w.sizingSnapshot?.plannedMarginUsd || w.marginUsd || 0)).toFixed(2)),
      source: 'PAPER_CLOUD',
      signalId: w.signalId || null,
      snapshot: finalSnapshot
    });
    if (!result.ok) throw new Error(result.reason || 'fechamento_canonico_recusado');

    const history = Array.isArray(tgState.history) ? tgState.history : [];
    const alreadyRecorded = history.find((record) => String(record.id) === String(positionId));
    const record = alreadyRecorded || recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState);
    if (ledger && typeof ledger.attachCloseHistory === 'function') {
      try { await ledger.attachCloseHistory(positionId, record); }
      catch (historyError) { log('PAPER-LEDGER-HISTORY-WARN', `${sym}: ${historyError?.message || historyError}`); }
    }
    w.closeSyncPending = false;
    if (tgState.watching?.[sym] === w) delete tgState.watching[sym];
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

// Version 2 uses the same Paper transitions, costs and quantities in both runtimes.
// Keep the original rules for positions already in Firebase at migration time.
async function managePaperTick(sym, w, price, coin, btcRegime, btcEas, cfg, tgState) {
  const transition = UnifiedPaperEngine.transition(w, price, coin, cfg);
  if (!transition.ok) {
    log('PAPER-ENGINE-TICK-WARN', sym + ': ' + transition.reason);
    return false;
  }
  Object.assign(w, transition.position);
  const next = {
    events: transition.events,
    close: transition.close,
    move: transition.move
  };
  let managementChanged = transition.changed;

  if (!next.close && btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
    const def = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense?.({
      position: w, currentPrice: price, btcRegime, coinEas: coin, btcEas
    });
    if (def?.promoteToG5 && w.subBotId !== 'G5') {
      w.subBotId = 'G5';
      w.immuneToBtcReset = true;
      managementChanged = true;
    } else if (def?.shouldTighten && def.newStopPrice > w.stop && def.newStopPrice < price) {
      w.stop = def.newStopPrice;
      w.resetTightened = true;
      next.events.push({ type: 'BTC RESET' });
      managementChanged = true;
    }
  }

  w.lastRoePct = calcCombinedRoe(w, price, cfg).totalRoePct;
  if (next.close) {
    const closed = await closeCanonicalCloudPosition(sym, w, price, next.close, cfg, tgState);
    if (!closed.ok) return false;
  } else if (managementChanged || w.ledgerSyncPending) {
    try {
      const syncResult = await getPaperLedger().updatePosition(cloudPaperPositionId(sym, w), w);
      w.ledgerSyncPending = !syncResult.ok;
      if (!syncResult.ok) log('LEDGER-SYNC-WARN', sym + ': ' + (syncResult.reason || 'snapshot pendente'));
    } catch (syncError) {
      w.ledgerSyncPending = true;
      log('LEDGER-SYNC-WARN', sym + ': ' + (syncError.message || syncError));
    }
  }
  for (const event of next.events) {
    if (event.type === 'VÁCUO' ? cfg.notifyVacuum : cfg.notifyPartialBe) {
      const label = event.fraction ? 'PARCIAL ' + event.type + ' ' + (100 * event.fraction).toFixed(2) + '%' : event.type;
      await sendTelegramMessage(label + ' ' + sym + ' · Stop ' + fmtPrice(w.stop));
    }
  }
  if (next.close && cfg.notifyClose) await sendTelegramMessage(
    sym + ' · ' + next.close + ' · ROE líquido ' + fmtSigned(w.lastRoePct, 2, '%')
  );
  return Boolean(next.close);
}

async function checkPaperPosition(sym, w, coin, btcRegime, btcEas, cfg, tgState, bars, nowSec) {
  const tick = price => managePaperTick(sym, w, price, coin, btcRegime, btcEas, cfg, tgState);
  // Recover complete missed minutes only. Never apply a pre-entry wick to a new stop.
  for (const bar of bars.slice(0, -1)) {
    if (bar.time <= (w.lastTickSec || w.openedSec) || !(bar.low > 0 && bar.high >= bar.low && bar.close > 0)) continue;
    const adverse = w.side === 'SHORT' ? bar.high : bar.low;
    const favorable = w.side === 'SHORT' ? bar.low : bar.high;
    const stopped = w.side === 'SHORT' ? adverse >= w.stop : adverse <= w.stop;
    if (stopped) return tick(w.stop);
    w.maePct = Math.max(w.maePct || 0, (w.side === 'SHORT' ? 1 : -1) * (adverse - w.entry) / w.entry * 100);
    const levels = [w.beTriggerPrice, w.liq1, w.liq2, w.target]
      .filter(x => x > 0 && (w.side === 'SHORT' ? x >= favorable && x <= bar.high : x <= favorable && x >= bar.low))
      .sort((a, b) => w.side === 'SHORT' ? b - a : a - b);
    for (const level of levels) {
      if (w.side === 'SHORT' ? level >= w.stop : level <= w.stop) continue;
      if (await managePaperTick(sym, w, level, null, null, null, cfg, tgState)) return true;
    }
    w.mfePct = Math.max(w.mfePct || 0, (w.side === 'SHORT' ? -1 : 1) * (favorable - w.entry) / w.entry * 100);
    if (await managePaperTick(sym, w, bar.close, null, null, null, cfg, tgState)) return true;
    w.lastTickSec = bar.time + 59;
  }
  const live = bars.at(-1);
  const recent = live?.time >= nowSec - 90 && live.time <= nowSec;
  const price = (recent && Number(live.close)) || numScalar(coin.price, 0);
  if (price > 0) {
    await tick(price);
    w.lastTickSec = nowSec;
    return true;
  }
  return false;
}

async function checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7) {
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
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
          lockBeNow: !w.beLocked && favPct >= (Number(w.beTriggerSpotPct) || 1.35),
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
  return changed;
}

async function processManualCommandIfAny(cfg, stdCoins, tgState) {
  const cmd = cfg.manualCommand;
  if (!cmd || !cmd.id || cmd.id === tgState.lastCommandId) return false;

  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    let allClosed = true;
    for (const [sym, w] of Object.entries(tgState.watching)) {
      const exit = numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
      const result = await closeCanonicalCloudPosition(sym, w, exit, '🎛️ FECHADO PELA DESK', cfg, tgState);
      if (!result.ok) allClosed = false;
    }
    if (allClosed) tgState.lastCommandId = cmd.id;
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    const exit = numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
    const result = await closeCanonicalCloudPosition(sym, w, exit, '🎛️ FECHADO PELA DESK', cfg, tgState);
    if (result.ok) tgState.lastCommandId = cmd.id;
    return true;
  }
  tgState.lastCommandId = cmd.id;
  return false;
}

async function notifyPeriodicMarketAnalysis(cfg, input, tgState, now = Date.now()) {
  if (cfg.notifyPeriodicAnalysis === false) return false;
  const intervalMs = Math.max(15, Number(cfg.analysisIntervalMin) || 30) * 60 * 1000;
  const lastAttemptAt = Math.max(Number(tgState.lastPeriodicAnalysisAttemptAt) || 0, Number(tgState.lastPeriodicAnalysisAt) || 0);
  if (!shouldSendPeriodicAnalysis(lastAttemptAt, now, intervalMs)) return false;
  tgState.lastPeriodicAnalysisAttemptAt = now;
  const message = buildPeriodicMarketBrief(Object.assign({}, input, { cfg, now }));
  const delivery = await sendTelegramMessageDetailed(message);
  if (delivery.ok) {
    tgState.lastPeriodicAnalysisAt = now;
    log('TELEGRAM-BRIEF', `Resumo periódico enviado; oportunidades=${Number(input.opportunities?.length) || 0}.`);
  } else {
    log('TELEGRAM-BRIEF-WARN', `Resumo periódico não enviado: ${delivery.reason || 'falha desconhecida'}.`);
  }
  return true;
}

async function notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState) {
  if (!cfg.notifyStatusChange) return false;
  const curActive = Boolean(cfg.botActive);
  if (tgState.lastKnownBotActive === curActive) return false;
  const prevActive = tgState.lastKnownBotActive;
  tgState.lastKnownBotActive = curActive;

  if (curActive) {
    await sendTelegramMessage([
      `🟢 <b>ROTEADOR 3 ESTRATÉGIAS (E1 · E2 · E3) ATIVO (v${VERSION})</b>`,
      `🚀 <b>E1</b> Raiz · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada (Paper Top 35 + 753 trades/min · motor compartilhado)`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
      ...(cfg.paperTestMode ? ['🧪 <b>PAPER TESTE:</b> limite diário de entradas desativado; limites de posições e proteções de risco continuam ativos.'] : []),
      `🌱 Fila Inicial: <code>${esc((candidates || []).slice(0, 6).join(', ') || 'aguardando lote')}</code>`
    ].join('\n'));
  } else if (prevActive === true) {
    await sendTelegramMessage(`🟠 <b>BOT PAUSADO PELA DESK</b>\n🛡️ Novas entradas suspensas; posições abertas seguem monitoradas em 1m.`);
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
    realizedPaperUsd: Number(s?.realizedPaperUsd) || 0,
    paperDay: s?.paperDay || null,
    mlModel: ensureMlModel(s?.mlModel),
    lastCommandId: s?.lastCommandId || '',
    btcRegime: s?.btcRegime || null,
    lastKnownBotActive: typeof s?.lastKnownBotActive === 'boolean' ? s.lastKnownBotActive : null,
    lastPeriodicAnalysisAt: Number(s?.lastPeriodicAnalysisAt) || 0,
    lastPeriodicAnalysisAttemptAt: Number(s?.lastPeriodicAnalysisAttemptAt) || 0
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
  const maxTrades = cfg.allowUnlimitedPaperEntries ? 0 : Number(local.maxTrades) || 3;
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
  const scoredBySymbol = new Map(scoredRows.map((row) => [row.symbol, row]));
  return out.slice(0, maxCoins).map((symbol) => {
    const scored = scoredBySymbol.get(symbol);
    return {
      symbol,
      side: 'LONG',
      scoreSource: 'FOUR_PILLAR_RADAR',
      radarScore: Number.isFinite(Number(scored?.ignitionLong)) ? Number(scored.ignitionLong) : null,
      learnedProfile: useLearned ? getAdaptiveProfile(adaptiveProfiles, symbol, cfg) : null
    };
  });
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, adaptiveProfiles] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    getAdaptiveProfilesCached()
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

    // Import Cloud's full historical snapshots once. Browser/Radar/Terminal legacy
    // records are imported by the browser bootstrap from their original local stores;
    // the old paperbot_local_open_state mirror is intentionally no longer trusted.
    await ledger.bootstrapLegacyBook('cloud_v1', cloudBookRows,
      (Array.isArray(tgState.history) ? tgState.history : []).map((row) => Object.assign({}, row, { source: 'PAPER_CLOUD' })),
      'CLOUD_FIRST_BOOT');

    canonicalPaperState = await ledger.read();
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
      return record ? Object.assign({}, record, { id: position.id, source: 'PAPER_CLOUD' }) : null;
    }).filter(Boolean).sort((a, b) => Number(b.closedAt || b.closedSec || 0) - Number(a.closedAt || a.closedSec || 0)).slice(0, 200);
    paperLedgerReady = true;
    paperMigrationsReady = Boolean(
      Number(canonicalPaperState.account?.equityUsd) > 0 &&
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
      nextWatching[symbol] = Object.assign({}, canonical.snapshot, {
        id: canonical.id, symbol, source: 'PAPER_CLOUD', ledgerRecoveredAt: Date.now()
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
      Object.assign({}, recoveredSnapshot, { id: positionId, symbol, source: 'PAPER_CLOUD' }),
      exit,
      String(closeRecord.reason || 'FECHAMENTO RECUPERADO DO LEDGER'),
      cfg,
      tgState
    );
    if (typeof getPaperLedger().attachCloseHistory === 'function') {
      try { await getPaperLedger().attachCloseHistory(positionId, recoveredRecord); }
      catch (historyError) { log('PAPER-LEDGER-HISTORY-WARN', `${symbol}: ${historyError?.message || historyError}`); }
    }
    recoveryStateDirty = true;
    recoveryLogDirty = true;
    log('PAPER-LEDGER-CLOSE-RECOVERY', `${symbol}: histórico/ML recuperados para ${positionId} após reinício.`);
  }

  const configReceivedAt = Date.now();
  const configReceiptStatus = !cloudCfg
    ? 'DEFAULTS_NO_REMOTE_CONFIG'
    : (cfg.operationalStateKnown
      ? (cloudCfg.configRevision ? 'APPLIED' : 'APPLIED_LEGACY')
      : 'CONFIG_RECEIVED_OPERATIONAL_UNKNOWN');
  await publishConfigSyncReceipt('telegramCloud', cloudCfg, configReceivedAt, configReceiptStatus, cycle, cfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length && !Object.keys(tgState.watching).length && !recoveryStateDirty) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused, operationalStateKnown: cfg.operationalStateKnown };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  // Strict universe: only the eAssets standardized Top 35.
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set
  );
  let paperRows = [];
  try {
    paperRows = SuperPanel.evaluateSuperFunnel(stdCoins, {
      enabledBots: cfg.enabledBots, onlyBinanceAlpha: cfg.onlyBinanceAlpha
    }).allQualified;
  } catch (err) {
    log('SUPER-PANEL', 'Falha no scanner Paper: ' + err.message);
  }
  const radarAutoLoopCandidates = pickAutoLoopCandidates(stdCoins, adaptiveProfiles, cfg, tgState.radarAutoLoopLastTriggered, tgState.fourPillarPrevSummary);
  const opportunities = mergeOpportunities(shortlistPack, paperRows, cfg, tgState.watching, radarAutoLoopCandidates);
  const candidates = opportunities.map(row => row.symbol);

  let logDirty = recoveryLogDirty;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = recoveryStateDirty;
  stateDirty = (await processManualCommandIfAny(cfg, stdCoins, tgState)) || stateDirty;
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const canonicalEquity = Number(canonicalPaperState?.account?.equityUsd);
  // The legacy local-state mirror was removed. Sizing now uses only canonical
  // account equity; no executor-specific realized delta is added a second time.
  cfg.capitalUsd = Number.isFinite(canonicalEquity) && canonicalEquity > 0
    ? canonicalEquity
    : Number(cfg.capitalUsd);
  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const shadowComparisons = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const { symbol: sym, side: discoverySide, sources } of opportunities) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const rawAdaptiveProfile = getAdaptiveProfile(adaptiveProfiles, sym, cfg);
    if (rawAdaptiveProfile?.status === 'QUARANTINE' && cfg.skipQuarantinedCoins !== false) {
      const quarantineId = `TG_SIG_${cycle}_${sym}_${discoverySide}_${nowSec}`;
      const reason = 'RADAR_QUARANTINE: ' + String(rawAdaptiveProfile.quarantineReason || 'moeda reprovada no teste cego OOS');
      recordSignalCandidate(tgState, {
        signalId: quarantineId, cycle, symbol: sym, tf: cfg.engineTf,
        strategyKey: rawAdaptiveProfile.strategyId || 'RADAR_QUARANTINE',
        side: discoverySide, verdict: 'SKIPPED', reason
      });
      appendDecisionToBlackBox(tgState, { symbol: sym, discoverySources: sources, tf: cfg.engineTf, side: discoverySide, stage: 'ADAPTIVE_RADAR', verdict: 'SKIPPED', reason });
      stateDirty = true;
      log('RADAR-QUARANTINE', `${sym}: ${reason}`);
      continue;
    }
    const learnedProfile = rawAdaptiveProfile && rawAdaptiveProfile.status !== 'QUARANTINE' ? rawAdaptiveProfile : null;
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      learnedProfile,
      radarAutoLoopOnly: sources.includes('RADAR_AUTO_LOOP') && !sources.includes('CLOUD') && !sources.includes('SUPER_PANEL'),
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: discoverySide,
      inC3: c3Set.has(sym),
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      cooldownBySym: tgState.cooldownBySym,
      sources
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${discoverySide}_${nowSec}`;
    candidate.discoverySources = sources;
    const legacyPanelRow = paperRows.find((row) =>
      String(row.symbol || '').toUpperCase() === sym &&
      (!row.side || String(row.side).toUpperCase() === String(discoverySide).toUpperCase())
    ) || null;
    const shadowInput = {
      comparisonId: signalId,
      symbol: sym,
      side: discoverySide,
      timestamp: Date.now(),
      superPanelReference: legacyPanelRow
        ? { verdict: 'APPROVED', strategyKey: legacyPanelRow.strategyKey || legacyPanelRow.strategy?.key, side: legacyPanelRow.side || discoverySide, score: legacyPanelRow.score }
        : { verdict: 'VETOED', reason: 'não_qualificado_no_super_panel' },
      currentCloudAudit: {
        verdict: res.signal ? 'APPROVED' : 'VETOED',
        strategyKey: candidate.strategyKey,
        side: candidate.side || discoverySide,
        score: candidate.score,
        reason: res.veto || candidate.vetoReason
      },
      canonicalExecutionGate: {
        verdict: res.signal ? 'PENDING_RESERVATION' : 'VETOED',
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
    }
    const decisionSample = recordSignalCandidate(tgState, {
      signalId,
      cycle,
      symbol: sym,
      tf: candidate.tf || cfg.engineTf,
      strategyKey: candidate.strategyKey || shortlistPack.forcedBucketBySym[sym] || 'UNKNOWN',
      side: candidate.side || discoverySide,
      score: candidate.score ?? null,
      scoreThreshold: candidate.audit?.scoreThreshold ?? (candidate.side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong),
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
      verdict: res.signal ? 'QUALIFIED' : 'VETOED',
      reason: res.veto || candidate.vetoReason || 'vetado_auditoria'
    });

    if (!res.signal) {
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, discoverySources: sources,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || discoverySide,
        score: res.radarEntry?.score || 0,
        mlProb: res.radarEntry?.mlProb || 0,
        distEma29Pct: res.radarEntry?.distEma29Pct ?? null,
        distBaseAtr: res.radarEntry?.distBaseAtr ?? null,
        oiEff: res.radarEntry?.oiEff ?? null,
        tpsRatio: res.radarEntry?.tpsRatio ?? null,
        verdict: 'VETOED',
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
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    let capBlockReason = null;
    if (!paperLedgerReady) capBlockReason = 'ledger_paper_indisponivel';
    else if (!paperMigrationsReady) capBlockReason = 'migração_inicial_dos_livros_paper_pendente';
    else if (cfg.paused) capBlockReason = 'bot_pausado_na_desk';
    else if (tgState.watching[sym]) capBlockReason = 'ativo_ja_em_monitoramento';

    let ledgerReservation = null;
    if (!capBlockReason && !paperLedgerReady) capBlockReason = 'ledger_paper_indisponivel';
    if (!capBlockReason) {
      try {
        const reserveResult = await UnifiedPaperEngine.reserveOpen(getPaperLedger(), {
          idempotencyKey: 'CLOUD:' + signalId,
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
            maxTradesPerDay: resolveDailyTradeCap(cfg, cfg.paperTestMode === true),
            maxDailyDdPct: Number(cfg.maxDailyDdPct) || 1.5,
            maxConsecutiveLosses: 2,
            pauseMinutes: 60,
            equityUsd: Number(canonicalPaperState?.account?.equityUsd) || cfg.capitalUsd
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
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = capBlockReason;
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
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
      source: 'PAPER_CLOUD',
      sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
      signalCycle: cycle,
      signalScore: sig.score,
      signalScoreThreshold: candidate.audit?.scoreThreshold ?? (sig.side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong),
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
      beTriggerRoePct: Number(sig.beTriggerRoePct) || Number(cfg.beTriggerRoePct) || 8,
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
      openedSec: Math.floor(Date.now() / 1000),
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    const ledgerCommit = await UnifiedPaperEngine.commitOpen(getPaperLedger(), ledgerReservation, cloudPosition);
    if (!ledgerCommit.ok) {
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = ledgerCommit.reason || 'commit_open_falhou';
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: shadowInput.canonicalExecutionGate.reason });
      continue;
    }
    tgState.watching[sym] = ledgerCommit.position?.snapshot || cloudPosition;
    if (sources.includes('RADAR_AUTO_LOOP')) {
      tgState.radarAutoLoopLastTriggered = tgState.radarAutoLoopLastTriggered && typeof tgState.radarAutoLoopLastTriggered === 'object'
        ? tgState.radarAutoLoopLastTriggered : {};
      tgState.radarAutoLoopLastTriggered[sym] = Date.now();
    }
    paperDay(tgState).count++;
    shadowInput.canonicalExecutionGate.verdict = 'APPROVED';
    shadowInput.canonicalExecutionGate.reason = 'reserva_atomica_confirmada';
    shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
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

    log('SIGNAL', `🚀 [${sig.strategyKey}] ${sig.side} ${sig.leverage}x ${sym} (${sig.strategyName} | ${sig.subBotId} | Stop -${sig.stopDistPct}% | 0x0 +${sig.beTriggerSpotPct}% | Sc ${sig.score})`);
    if (cfg.notifyEntry) {
      const chartLink = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const deskLink = `${SITE_BASE_URL}/desk.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const shieldBadge = sig.immuneToBtcReset ? ' • <b>🛡️ IMUNE BTC RESET (G5)</b>' : '';
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>$${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        sig.beTriggerRoePct > 0 ? `🔒 0x0 em <code>${fmtPrice(sig.beTriggerPrice)}</code>` : '🔒 Proteção na primeira parcial',
        `💰 Parciais: ${sig.partial1Pct}% em <code>${fmtPrice(sig.liq1)}</code> · ${sig.partial2Pct}% em <code>${fmtPrice(sig.liq2)}</code>`,
        `🏄 Surf: ${100 - sig.partial1Pct - sig.partial2Pct}% até <code>${fmtPrice(sig.target)}</code>`,
        `📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
        `🔗 <a href="${deskLink}">Abrir na Perp Desk</a> · <a href="${chartLink}">Supergráfico Pro</a>`
      ].join('\n'));
      const openedPosition = tgState.watching[sym];
      if (openedPosition) {
        openedPosition.telegramEntryStatus = entryDelivery.ok ? 'sent' : 'failed';
        openedPosition.telegramEntrySentAt = entryDelivery.ok ? Date.now() : 0;
        openedPosition.telegramMessageId = entryDelivery.messageId || null;
      }
      updateSignalCandidate(tgState, signalId, {
        telegramStatus: entryDelivery.ok ? 'sent' : 'failed',
        telegramMessageId: entryDelivery.messageId || null,
        telegramReason: entryDelivery.reason || null
      });
      stateDirty = true;
    }
  }

  stateDirty = (await notifyPeriodicMarketAnalysis(cfg, {
    btcRegime,
    opportunities,
    radarCandidates: radarAutoLoopCandidates,
    coins: stdCoins,
    watchingCount: Object.keys(tgState.watching).length,
    signalsSent
  }, tgState)) || stateDirty;

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
    botActive: cfg.botActive,
    paused: cfg.paused,
    onlyBinanceAlpha: cfg.onlyBinanceAlpha,
    adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
    enableExternalRootScanner: cfg.enableExternalRootScanner,
    paperTestMode: cfg.paperTestMode === true,
    maxTradesPerDay: resolveDailyTradeCap(cfg, cfg.paperTestMode === true),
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
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      enableExternalRootScanner: cfg.enableExternalRootScanner,
      paperTestMode: cfg.paperTestMode === true,
      maxTradesPerDay: resolveDailyTradeCap(cfg, cfg.paperTestMode === true),
      notifyPeriodicAnalysis: cfg.notifyPeriodicAnalysis !== false,
      analysisIntervalMin: Number(cfg.analysisIntervalMin) || 30,
      sideMode: cfg.sideMode,
      engineTf: cfg.engineTf,
      minScoreLong: cfg.minScoreLong,
      minScoreShort: cfg.minScoreShort,
      minOiTrend: cfg.minOiTrend,
      leverageCap: cfg.leverage,
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25),
    paperLedger: {
      schemaVersion: PaperAccountLedger.SCHEMA_VERSION,
      mode: 'ATOMIC_RESERVATIONS_SHADOW_RECONCILIATION',
      ready: paperLedgerReady,
      reconciliation: paperLedgerReport
    },
    paperShadow: {
      mode: 'SHADOW_ONLY',
      count: shadowComparisons.length,
      rows: shadowComparisons.slice(-100)
    }
  });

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
    });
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
    }), true);
    delete tgState.pendingSave;
  } else {
    // Refresh only the persisted ledger timestamp after a successful clean cycle.
    // Never advertise unsaved positions or refresh on a failed cycle.
    await fbReq('telegram_cloud_state', 'PATCH', { updatedAt: Date.now() }, true);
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
    signalsSent
  };
}

async function main() {
  const onceMode = process.argv.includes('--once');
  log('START', `Iniciando Roteador 3 Estratégias (E1/E2/E3) v${VERSION} (ciclo=${POLL_SEC}s, turno=${MAX_RUN_MINUTES}m, once=${onceMode})`);
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;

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
  log('END', `Turno v${VERSION} encerrado com segurança.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[TG-BOT-FATAL]', err?.stack || err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  VERSION,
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
  mergeRuntimeConfig,
  resolveOperationalEnabled,
  resolveDailyTradeCap,
  shouldSendPeriodicAnalysis,
  buildPeriodicMarketBrief,
  buildConfigSyncReceipt,
  evaluateSymbolCooldownGate,
  resolveCloudSizingSnapshot,
  mergeOpportunities, ensureMlModel, trainMlFromClosedTrade, paperLimit,
  predictStrategySpecialistMlProb, checkPaperPosition, pickAutoLoopCandidates
};
 + fmtPrice(price));
    if (Number.isFinite(score)) details.push('radar ' + score.toFixed(0) + '/100');
    if (Number.isFinite(confidence) && confidence > 0) details.push('perfil ' + confidence.toFixed(0) + '%');
    return `• <b>${esc(symbol)}</b>${details.length ? ' · ' + esc(details.join(' · ')) : ''}`;
  });
  const dailyCap = resolveDailyTradeCap(cfg, cfg.paperTestMode === true);
  const dailyCapLabel = dailyCap > 0 ? String(dailyCap) + ' entradas/dia' : 'sem teto de quantidade';
  const maxOpen = cfg.allowUnlimitedPaperEntries ? 'sem teto' : String(Math.max(0, Number(cfg.maxOpenPositions) || 6));
  const timestamp = new Date(now).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  return [
    `📡 <b>ANÁLISE PERIÓDICA DO MERCADO</b> · ${esc(timestamp)}`,
    `🧭 BTC: <b>${esc(input.btcRegime?.label || 'regime indisponível')}</b> · TF ${esc(cfg.engineTf || '15m')}`,
    `⚙️ Motor Paper: <b>${cfg.botActive ? 'ATIVO' : 'PAUSADO'}</b> · ${cfg.paperTestMode ? '<b>PAPER TESTE</b>' : 'PAPER padrão'}`,
    `📊 Fila: <b>${opportunities.length}</b> oportunidades · Monitoradas: <b>${Number(input.watchingCount) || 0}</b> · Novas entradas neste ciclo: <b>${Number(input.signalsSent) || 0}</b>`,
    '<b>Radar de candidatas:</b>',
    ...(candidateLines.length ? candidateLines : ['• Nenhuma candidata destacada neste ciclo.']),
    `🛡️ Controles: ${esc(dailyCapLabel)} · até ${esc(maxOpen)} posições abertas · disjuntor diário ${esc(String(Number(cfg.maxDailyDdPct) || 1.5))}% · perdas consecutivas e cooldown ativos.`,
    'ℹ️ Candidatas são análises, não ordens. Uma entrada só é aberta após aprovação dos filtros e reserva atômica no ledger.'
  ].join('\n');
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
    paperTestMode: effective.paperTestMode === true,
    maxTradesPerDay: resolveDailyTradeCap(effective, effective.paperTestMode === true),
    receivedAt: Number(receivedAt) || now,
    appliedAt: now,
    cycle: Number(cycle) || 0,
    updatedAt: now
  };
}

async function publishConfigSyncReceipt(engine, cloudCfg, receivedAt, status, cycle, effectiveConfig) {
  const receipt = buildConfigSyncReceipt(engine, cloudCfg, receivedAt, status, cycle, effectiveConfig);
  if (!receipt) return null;
  const saved = await fbReq(`engine_config_sync_status/${engine}`, 'PATCH', receipt);
  return saved ? receipt : null;
}

async function fbReq(pathName, method = 'GET', bodyObj = null, required = false) {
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
    const res = await fetch(`${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${authQ}`, opts);
    if (!res.ok && required) throw new Error('Firebase ' + res.status);
    return res.ok ? await res.json() : null;
  } catch (_) {
    if (required) throw new Error('Firebase indisponível para ' + method + ' ' + clean);
    return null;
  }
}

function readLocalIpcSnapshotIfFresh() {
  try {
    if (!LOCAL_IPC_SNAPSHOT_PATH || !fs.existsSync(LOCAL_IPC_SNAPSHOT_PATH)) return null;
    const st = fs.statSync(LOCAL_IPC_SNAPSHOT_PATH);
    if (Date.now() - st.mtimeMs > 28000) return null;
    const raw = fs.readFileSync(LOCAL_IPC_SNAPSHOT_PATH, 'utf8');
    if (!raw || raw.length < 80) return null;
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) {
    return null;
  }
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
    return { ok: false, messageId: null, reason: err?.message || 'network' };
  }
}

async function sendTelegramMessage(htmlText) {
  const result = await sendTelegramMessageDetailed(htmlText);
  return Boolean(result.ok);
}

/* =========================================================================
 * 2. REGISTRO BINANCE ALPHA / SCANNER DE RAIZ E1 & SANDBOX
 * ========================================================================= */
async function ensureAlphaRegistryCached(force = false) {
  const now = Date.now();
  if (!force && ALPHA_REGISTRY.loaded && (now - ALPHA_REGISTRY.ts < 3600000)) return ALPHA_REGISTRY;
  if (ALPHA_REGISTRY.loading) return ALPHA_REGISTRY;
  ALPHA_REGISTRY.loading = true;
  try {
    const [fapiRes, spotRes] = await Promise.all([
      fetch('https://fapi.binance.com/fapi/v1/exchangeInfo', { signal: AbortSignal.timeout(7000) }).catch(() => null),
      fetch('https://data-api.binance.vision/api/v3/exchangeInfo', { signal: AbortSignal.timeout(7000) }).catch(() => null)
    ]);
    const spotBases = new Set();
    if (spotRes && spotRes.ok) {
      const sd = await spotRes.json().catch(() => null);
      for (const s of (sd?.symbols || [])) {
        if (s?.status === 'TRADING' && s.quoteAsset === 'USDT') spotBases.add(cleanBaseToken(s.symbol));
      }
    }
    if (fapiRes && fapiRes.ok) {
      const fd = await fapiRes.json().catch(() => null);
      for (const s of (fd?.symbols || [])) {
        if (s?.contractType !== 'PERPETUAL' || s?.status !== 'TRADING') continue;
        const sym = String(s.symbol || '').toUpperCase();
        const base = cleanBaseToken(sym);
        if (spotBases.size > 20 && !spotBases.has(base)) ALPHA_REGISTRY.perpOnlySyms.add(sym);
        if (Array.isArray(s.underlyingSubType) && s.underlyingSubType.some((t) => /ALPHA|MEME|SEED|NEW/i.test(String(t)))) {
          ALPHA_REGISTRY.alphaSubTypeSyms.add(sym);
        }
        if (Number(s.onboardDate) > 0) ALPHA_REGISTRY.onboardMap.set(sym, Number(s.onboardDate));
      }
      ALPHA_REGISTRY.loaded = true;
      ALPHA_REGISTRY.ts = now;
      ALPHA_REGISTRY.source = 'fapi+vision';
    }
  } catch (_) {
  } finally {
    ALPHA_REGISTRY.loading = false;
  }
  return ALPHA_REGISTRY;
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
function unpackStandardizedCoins(stdLatest) {
  const out = {};
  if (!stdLatest || typeof stdLatest !== 'object') return out;
  const direct = stdLatest.coins || stdLatest.data || {};

  const mat = stdLatest.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    mat.cols.forEach((c, i) => { idx[c] = i; });
    const g = (arr, k, fb = 0) => {
      const p = idx[k];
      if (p === undefined || p >= arr.length) return fb;
      const n = Number(arr[p]);
      return Number.isFinite(n) ? n : fb;
    };
    const gv = (arr, matrixKey, directCoin, directKey, fb = 0) => {
      if (idx[matrixKey] !== undefined) return g(arr, matrixKey, fb);
      const raw = directCoin && directCoin[directKey];
      if (raw === null || raw === undefined || raw === '') return fb;
      const value = Number(raw);
      return Number.isFinite(value) ? value : fb;
    };
    let rank = 0;
    for (const [rawSym, arr] of Object.entries(mat.rows)) {
      if (!Array.isArray(arr) || !arr.length) continue;
      const sym = String(rawSym).toUpperCase().endsWith('USDT') ? String(rawSym).toUpperCase() : `${String(rawSym).toUpperCase()}USDT`;
      const p = g(arr, 'p', 0);
      if (p <= 0) continue;
      rank++;
      const directCoin = direct[sym] && typeof direct[sym] === 'object' ? direct[sym] : {};
      const directHasNullExp =
        Object.prototype.hasOwnProperty.call(directCoin, 'exp:5m') && directCoin['exp:5m'] == null &&
        Object.prototype.hasOwnProperty.call(directCoin, 'exp:1m') && directCoin['exp:1m'] == null;
      const matrixHasSpotExp = idx.e5 !== undefined || idx.e1 !== undefined;
      out[sym] = Object.assign({}, directCoin, {
        __hasNullExp: Boolean(directHasNullExp || !matrixHasSpotExp),
        price: p,
        'price:1m': p,
        'price_change:1D': gv(arr, 'c1d', directCoin, 'price_change:1D', 0),
        'oi:5m': gv(arr, 'oi5', directCoin, 'oi:5m', 0),
        'oi_trend:5m': gv(arr, 'oiTr5', directCoin, 'oi_trend:5m', 0),
        'oi_trend:4h': gv(arr, 'oiTr4h', directCoin, 'oi_trend:4h', 0),
        'lsr:5m': gv(arr, 'lsr5', directCoin, 'lsr:5m', 1.40),
        'lsr_trend:5m': gv(arr, 'lsrTr5', directCoin, 'lsr_trend:5m', 0),
        'lsr_trend:4h': gv(arr, 'lsrTr4h', directCoin, 'lsr_trend:4h', 0),
        'trades_second:1m': gv(arr, 'tps1', directCoin, 'trades_second:1m', 0),
        'trades_second:5m': gv(arr, 'tps5', directCoin, 'trades_second:5m', 0),
        'trades_second:30m': gv(arr, 'tps30', directCoin, 'trades_second:30m', 0),
        'trades_level:1m': gv(arr, 'tl1', directCoin, 'trades_level:1m', 0),
        'trades_level:5m': gv(arr, 'tl5', directCoin, 'trades_level:5m', 0),
        'trades_level:15m': gv(arr, 'tl15', directCoin, 'trades_level:15m', 0),
        'trades_level:1h': gv(arr, 'tl1h', directCoin, 'trades_level:1h', 0),
        'trades_minute:1m': gv(arr, 'trm1', directCoin, 'trades_minute:1m', 0),
        'trades_minute:5m': gv(arr, 'trm5', directCoin, 'trades_minute:5m', 0),
        'trades_minute:30m': gv(arr, 'trm30', directCoin, 'trades_minute:30m', 0),
        'trades:1D': gv(arr, 'trd1d', directCoin, 'trades:1D', 0),
        'exp:1m': gv(arr, 'e1', directCoin, 'exp:1m', 0),
        'exp:5m': gv(arr, 'e5', directCoin, 'exp:5m', 0),
        'exp:15m': gv(arr, 'e15', directCoin, 'exp:15m', 0),
        'exp:1h': gv(arr, 'e1h', directCoin, 'exp:1h', 0),
        'exp:4h': gv(arr, 'e4h', directCoin, 'exp:4h', 0),
        'exp_btc:1m': gv(arr, 'eb1', directCoin, 'exp_btc:1m', 0),
        'exp_btc:5m': gv(arr, 'eb5', directCoin, 'exp_btc:5m', 0),
        'exp_btc:15m': gv(arr, 'eb15', directCoin, 'exp_btc:15m', 0),
        'exp_btc:1h': gv(arr, 'eb1h', directCoin, 'exp_btc:1h', 0),
        'exp_btc:4h': gv(arr, 'eb4h', directCoin, 'exp_btc:4h', 0),
        'rsi:1m': gv(arr, 'rsi1', directCoin, 'rsi:1m', 50),
        'rsi:5m': gv(arr, 'rsi5', directCoin, 'rsi:5m', 50),
        'rsi:15m': gv(arr, 'rsi15', directCoin, 'rsi:15m', 50),
        'range_level:1m': gv(arr, 'rng1', directCoin, 'range_level:1m', 0),
        'range_level:5m': gv(arr, 'rng5', directCoin, 'range_level:5m', 0),
        'range_level:15m': gv(arr, 'rng15', directCoin, 'range_level:15m', 0),
        'range_level:30m': gv(arr, 'rng30', directCoin, 'range_level:30m', 0),
        'range_level:1h': gv(arr, 'rng1h', directCoin, 'range_level:1h', 0),
        'range_level:4h': gv(arr, 'rng4h', directCoin, 'range_level:4h', 0),
        'range_level:1D': gv(arr, 'rng1d', directCoin, 'range_level:1D', 0),
        __panelRank: rank,
        __tpsRatio: gv(arr, 'tpsR', directCoin, '__tpsRatio', 1),
        __stage: g(arr, 'stg', 0),
        __stageScore: g(arr, 'stgSc', 0)
      });
    }
  }

  let fbRank = Object.keys(out).length;
  for (const [rawSym, v] of Object.entries(direct)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const sym = String(rawSym).toUpperCase();
    if (!sym.endsWith('USDT') || out[sym]) continue;
    const p = numScalar(v['price:1m'] ?? v.price ?? v['price:5m'], 0);
    if (p <= 0) continue;
    fbRank++;
    out[sym] = Object.assign({
      price: p,
      __panelRank: fbRank,
      __hasNullExp: Object.keys(v).length > 5 && v['exp:5m'] == null && v['exp:1m'] == null
    }, v);
  }

  if (CACHED_SANDBOX) {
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
  const nowSec = Math.floor(Date.now() / 1000);

  for (const [sym, c] of Object.entries(stdCoins)) {
    if (!sym.endsWith('USDT') || NO_SURF_SYMBOLS.has(sym) || watchingMap?.[sym]) continue;
    const px = numScalar(c?.price, 0) || 0;
    if (px <= 0) continue;

    const oiUsd = numScalar(c?.['oi:5m'] ?? c?.oi, 0) || 0;
    const sharedContext = SharedE123Decision.normalizeCoinContext(c, stdCoins.BTCUSDT || {});
    const hasNullExp = sharedContext.hasNullExp;
    const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, c, hasNullExp);
    if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
      if ((c.__panelRank || 99) <= 12) skippedDiagnostics.push({
        symbol: sym, stage: 'SHORTLIST', verdict: 'SKIPPED', reason: 'nao_e_binance_alpha'
      });
      continue;
    }

    const hft = sharedContext.hft;
    const panelRank = Number(c.__panelRank || 99);
    // Same Paper/Super Panel universe gate: native eAssets Top 35 and at least 753 trades/minute.
    if (panelRank > 35 || hft.trMin1 < 753) {
      skippedDiagnostics.push({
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
      if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
        symbol: sym, stage: 'PAPER_FUNNEL', verdict: 'SKIPPED',
        reason: `livro_frio(${hft.trMin1}/m · ${hft.tpsRatio}x · OI4h ${oiTr4h})`
      });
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
        if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
          symbol: sym, stage: 'PAPER_FUNNEL', verdict: 'SKIPPED',
          reason: distributionTrap ? 'armadilha_distribuicao_' + decision.side :
            fallingKnife ? 'macro_falling_knife_' + decision.side : 'climax_rsi_funding_' + decision.side
        });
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
      if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
        symbol: sym, stage: 'PAPER_GAVETAS', verdict: 'SKIPPED',
        reason: `sem_gaveta_E1_E2_E3(LSR_${lsr5.toFixed(2)}_OI_${oiEff.toFixed(2)}_EB_${eb5.toFixed(1)})`
      });
      continue;
    }
    const chosenRsi = chosen.side === 'SHORT' ? 100 - rsi5 : rsi5;
    const chosenChange = chosen.side === 'SHORT' ? -chg1d : chg1d;
    if (!chosen.hasSolidCause && chosen.bucket === 'E1_WAVE_START' && (chosenRsi > 71 || chosenChange >= 28)) {
      if ((c.__panelRank || 99) <= 15) skippedDiagnostics.push({
        symbol: sym, stage: 'PAPER_GAVETAS', verdict: 'SKIPPED', reason: 'E1_sem_causa_solida_com_exaustao'
      });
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
  for (const cut of pool.slice(candidateCap, candidateCap + 8)) {
    skippedDiagnostics.push({
      symbol: cut.sym, stage: 'SHORTLIST_CAP', verdict: 'SKIPPED',
      reason: `fora_da_fila_de_processamento_${candidateCap}(rank_${cut.rank})`
    });
  }
  return {
    symbols: chosenCandidates.map((x) => x.sym),
    preferredSideBySym: Object.fromEntries(chosenCandidates.map((x) => [x.sym, x.preferredSide])),
    forcedBucketBySym: {},
    syntheticCoinsBySym: {},
    skippedDiagnostics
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

async function fetchKlinesResilient(sym, tf = '15m', limit = 360) {
  const cleanSym = String(sym || '').toUpperCase();
  const ttlMs = tf === '1m' ? 14000 : 38000;
  const cacheMap = tf === '1m' ? KLINE_1M_CACHE : KLINE_CACHE;
  const cacheKey = `${cleanSym}:${tf}:${limit}`;
  const hit = cacheMap.get(cacheKey);
  if (hit && (Date.now() - hit.ts) < ttlMs) return hit.rows;

  const parseBin = (arr, mult = 1) => dedupeCandlesAsc(arr.map((k) => {
    const o = parseFloat(k[1]) * mult, h = parseFloat(k[2]) * mult, l = parseFloat(k[3]) * mult, c = parseFloat(k[4]) * mult;
    const vCoin = (parseFloat(k[5]) || 0) / mult, qv = parseFloat(k[7]) || (vCoin * c), trades = Number(k[8]) || 0;
    const tbCoin = (parseFloat(k[9]) || 0) / mult, tbQuote = parseFloat(k[10]) || (tbCoin * c);
    return {
      time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c,
      volume: qv > 0 ? qv : vCoin * c, rawVolCoin: vCoin, quoteVolume: qv, trades,
      takerBuyVol: qv > 0 ? (tbQuote > 0 ? tbQuote : estimateBarBuyVol(o, h, l, c, qv)) : (tbCoin > 0 ? tbCoin * c : estimateBarBuyVol(o, h, l, c, vCoin * c))
    };
  }));

  const tryUrl = async (url, mult = 1, minRows = 15) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return [];
      const arr = await r.json();
      return (Array.isArray(arr) && arr.length >= minRows) ? parseBin(arr, mult) : [];
    } catch (_) {
      return [];
    }
  };

  const minNeed = Math.min(limit, tf === '1m' ? 2 : 25);
  const isPerpFirst = ALPHA_REGISTRY.perpOnlySyms.has(cleanSym) || cleanSym !== 'BTCUSDT';
  const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;
  const spotUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;

  let rows = await tryUrl(isPerpFirst ? fapiUrl : spotUrl, 1, minNeed);
  if (rows.length < minNeed) rows = await tryUrl(isPerpFirst ? spotUrl : fapiUrl, 1, minNeed);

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

  if (rows.length >= minNeed) {
    cacheMap.set(cacheKey, { ts: Date.now(), rows });
    if (cacheMap.size > 140) cacheMap.delete(cacheMap.keys().next().value);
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
  if (forcedBucket) {
    const forced = String(forcedBucket).toUpperCase();
    const forcedMap = { E1: 'E1_WAVE_START', E2: 'E2_PULLBACK', E3: 'E3_NEW_OPPORTUNITY' };
    if (forcedMap[forced]) {
      bucket = forcedMap[forced];
      bucketState = bucketState || 'TRIGGERED';
    }
  }

  const nearDynamicEmas = isLong
    ? Number(barInfo.distEma29Pct) >= -2.0 && Number(barInfo.distEma29Pct) <= 3.6
    : Number(barInfo.distEma29Pct) <= 2.0 && Number(barInfo.distEma29Pct) >= -3.6;
  const releaseNow = Boolean(
    (fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp || fClosed.rangeReleaseDown || fClosed.boxBreakoutDown)) ||
    (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp || fLive.rangeReleaseDown || fLive.boxBreakoutDown)) ||
    (bucketDecision.hasSolidCause && (isLong
      ? (curPrice >= barInfo.boxHigh12 * 0.999 || barInfo.closedBar.close > barInfo.closedBar.open)
      : (curPrice <= barInfo.boxLow12 * 1.001 || barInfo.closedBar.close < barInfo.closedBar.open)) && distBaseAtr <= 2.45)
  );
  const reloadSignal = Boolean(
    (fClosed && (fClosed.wyckoffReaccumSweepLps || fClosed.wyckoffRedistributionLps)) ||
    (fLive && (fLive.wyckoffReaccumSweepLps || fLive.wyckoffRedistributionLps)) ||
    (nearDynamicEmas && (isLong
      ? (barInfo.closedBar.low <= barInfo.ema21 * 1.008 && barInfo.closedBar.close > barInfo.closedBar.open && curPrice >= barInfo.ema21 * 0.997)
      : (barInfo.closedBar.high >= barInfo.ema21 * 0.992 && barInfo.closedBar.close < barInfo.closedBar.open && curPrice <= barInfo.ema21 * 1.003)))
  );
  const springOr2ndWave = Boolean(
    isFreshLtb ||
    (fClosed && (fClosed.wyckoffSpringBull || fClosed.wyckoffSpringBear || fClosed.boxSweepReclaimUp || fClosed.boxSweepReclaimDown)) ||
    (fLive && (fLive.wyckoffSpringBull || fLive.wyckoffSpringBear || fLive.boxSweepReclaimUp || fLive.boxSweepReclaimDown)) ||
    (bucket === 'E3_NEW_OPPORTUNITY' && releaseNow &&
      (isLong ? Number(barInfo.lowerWickPct) >= 24 && barInfo.closedBar.close > barInfo.closedBar.open
        : Number(barInfo.upperWickPct) >= 24 && barInfo.closedBar.close < barInfo.closedBar.open))
  );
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
    side: normalizedSide, bucket, bucketState, oiEff, derivedEb: expBtc, hftJump,
    maxTl: hft.maxTl, trMin1: hft.trMin1, hasSolidCause: bucketDecision.hasSolidCause,
    releaseNow, closedTaker: directionalTaker,
    liveContinuation: Boolean(liveContinuation), reloadSignal, springOr2ndWave,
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
  else if (!engineDecision.winner.triggered) routeVeto = 'gatilho_compartilhado_' + strategyKey + '_aguardando';
  const triggerDetail = approved
    ? strategyKey + ' · ' + bucket + ' · score ' + engineDecision.winner.score
    : '';
  return {
    strategyKey, strategyBucketId, strategyTitle, approved, routeVeto, triggerDetail,
    distBaseAtr, boxPosFrac, macroRange, macroOk: Boolean(macroPermission),
    isRootEntry: Boolean(approved && bucket === 'E1_WAVE_START'),
    rootFivePillarsApproved, rootPillars,
    candleShieldVeto,
    isStretchedFromEma29: Boolean(candleShieldVeto && candleShieldVeto.startsWith('Esticada')),
    sharedPaperDecision: true,
    effRange
  };
}

async function evaluateBtcMacroRegime(stdCoins, prevRegime) {
  const [btc15, btc1h, btc4h] = await Promise.all([
    fetchKlinesResilient('BTCUSDT', '15m', 48),
    fetchKlinesResilient('BTCUSDT', '1h', 48),
    fetchKlinesResilient('BTCUSDT', '4h', 40)
  ]);
  const mod = CACHED_SANDBOX?.EncryptosBtcRegimeBots;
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
  if (!mod?.computeAutoTrendlines || !Array.isArray(candles) || candles.length < 24) {
    return { freshBreakLong: false, freshBreakShort: false };
  }
  try {
    const nowClosed = candles.slice(0, -1);
    const prev2Closed = candles.slice(0, -3);
    const resNow = mod.computeAutoTrendlines(nowClosed, tf, { strictBacktest: true });
    const resOld = prev2Closed.length >= 20 ? mod.computeAutoTrendlines(prev2Closed, tf, { strictBacktest: true }) : null;

    const brokenLtbNow = Boolean(resNow?.brokenLtb || resNow?.ltb?.broken);
    const brokenLtbOld = Boolean(resOld?.brokenLtb || resOld?.ltb?.broken);
    const brokenLtaNow = Boolean(resNow?.brokenLta || resNow?.lta?.broken);
    const brokenLtaOld = Boolean(resOld?.brokenLta || resOld?.lta?.broken);

    return {
      freshBreakLong: Boolean(brokenLtbNow && !brokenLtbOld),
      freshBreakShort: Boolean(brokenLtaNow && !brokenLtaOld)
    };
  } catch (_) {
    return { freshBreakLong: false, freshBreakShort: false };
  }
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

function signalDiagnosticsStrategyRow(diag, strategyKey) {
  const key = String(strategyKey || 'UNKNOWN');
  if (!diag.byStrategy[key]) {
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
  diag.recent.unshift(sample);
  if (diag.recent.length > 300) diag.recent.length = 300;
  diag.totals.evaluated += 1;
  row.evaluated += 1;
  if (sample.verdict === 'VETOED') {
    diag.totals.vetoed += 1;
    row.vetoed += 1;
    const reason = String(sample.reason || 'veto_sem_motivo').slice(0, 100);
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

async function auditCandidateFull(sym, coinObj, btcCandlesTf, btcRegime, mlModel, cfg, extras = {}) {
  ensureStrategyModulesLoaded();
  if (cfg.onlyAltsRoot && NO_SURF_SYMBOLS.has(sym)) {
    return { signal: null, veto: 'major_excluida_surf', radarEntry: null };
  }

  const oiUsd = numScalar(coinObj?.['oi:5m'], 0) || 0;
  const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, coinObj);
  if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
    return { signal: null, veto: 'nao_e_binance_alpha', radarEntry: null };
  }

  // C10: respect the Desk timeframe and the learned champion timeframe for each coin.
  const learnedProfile = extras.learnedProfile && extras.learnedProfile.status !== 'QUARANTINE'
    ? extras.learnedProfile : null;
  const eng = loadRealEngineInVm();
  const profileTimeframe = cfg.useLearnedProfiles !== false ? (learnedProfile?.bestTf || null) : null;
  const layers = EngineControlConfig.resolveTimeframes(cfg.engineControl?.mtf?.entryTf || cfg.engineTf, profileTimeframe, cfg.engineControl);
  let tf = cfg.mtfEnabled ? layers.entryTf : (cfg.engineTf || '15m');
  // Match AutoLoop: 1m is used only when the learned profile explicitly approves 1m.
  if (tf === '1m' && (!learnedProfile || learnedProfile.bestTf !== '1m')) tf = '5m';
  const btcCandlesForTf = tf === cfg.engineTf ? btcCandlesTf : await fetchKlinesResilient('BTCUSDT', tf, cfg.engineCandlesLimit);
  const candlesTf = await fetchKlinesResilient(sym, tf, cfg.engineCandlesLimit);
  const macroTfList = [...new Set([layers.macroPrimaryTf, layers.macroSecondaryTf, layers.confirmationTf])];
  const macroRows = await Promise.all(macroTfList.map((macroTf) => fetchKlinesResilient(sym, macroTf, Math.min(160, Math.max(60, cfg.engineCandlesLimit)))));
  const macroByTf = Object.fromEntries(macroTfList.map((macroTf, index) => [macroTf, macroRows[index]]));
  const macroContext = {
    mode: cfg.engineControl?.mtf?.macroFilterMode || 'BALANCED',
    primary: summarizeMacroTrend(macroByTf[layers.macroPrimaryTf], layers.macroPrimaryTf),
    secondary: summarizeMacroTrend(macroByTf[layers.macroSecondaryTf], layers.macroSecondaryTf),
    confirmation: summarizeMacroTrend(macroByTf[layers.confirmationTf], layers.confirmationTf),
    entryTf: tf, layers
  };
  const curPrice = candlesTf[candlesTf.length - 1]?.close || numScalar(coinObj?.price, 0);
  if (!candlesTf || candlesTf.length < 40 || curPrice <= 0) {
    return { signal: null, veto: 'sem_candles_suficientes', radarEntry: null };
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
  const baseSavedDna = typeof eng?.loadSavedDnaSpecs === 'function' ? eng.loadSavedDnaSpecs() : [];
  const adaptiveDnaSpecs = Array.isArray(baseSavedDna) ? baseSavedDna.slice() : [];
  if (learnedProfile?.dnaSpec && typeof learnedProfile.dnaSpec === 'object' &&
      !adaptiveDnaSpecs.some((spec) => spec && spec.id === learnedProfile.dnaSpec.id)) {
    adaptiveDnaSpecs.unshift(learnedProfile.dnaSpec);
  }
  const panelMaster = typeof eng?.getGlobalPanelStrategy === 'function' ? eng.getGlobalPanelStrategy() : null;
  const needsRadarDerivatives = Boolean(extras.radarAutoLoopOnly || (learnedProfile && prelimSide === 'LONG'));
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
        config: {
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
  const route = classifyAndRouteStrategy({
    side,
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

  const directionalTakerRatio = side === 'SHORT'
    ? Number(barInfo.closedBarTakerShort)
    : Number(barInfo.closedBarTakerLong);
  const deskOiGate = resolveDeskMetricGate(
    oiAvailable ? directionalOiTrend : null,
    cfg.minOiTrend
  );
  const flowEvidence = {
    ratio: directionalTakerRatio, minimum: cfg.minTakerRatio,
    wick: side === 'LONG' ? barInfo.upperWickPct : barInfo.lowerWickPct,
    realTaker: Number.isFinite(barInfo.closedBar.takerBuyVol) && barInfo.closedBar.takerBuyVol >= 0 && barInfo.closedBar.volume > 0,
    freshBreak: side === 'LONG' ? SharedE123Decision.freshClosedBreak(candlesTf.slice(0, -1), tf, CACHED_SANDBOX?.EncryptosTrendlinesLtb?.computeAutoTrendlines).long : SharedE123Decision.freshClosedBreak(candlesTf.slice(0, -1), tf, CACHED_SANDBOX?.EncryptosTrendlinesLtb?.computeAutoTrendlines).short,
    directionalClose: side === 'LONG' ? barInfo.closedBarBull : barInfo.closedBarBear,
    macroCause: Boolean(accum.hasHtfAccum && btcSupportsSide),
    flowConfirmed: Boolean(oiAvailable && deskOiGate.approved && Number(hft.tpsRatio) >= 1.25),
    nearBase: route.distBaseAtr <= 3.1 && Math.abs(barInfo.distEma29Pct) <= cfg.maxDistEma29Pct,
    rejected: side === 'LONG' ? curPrice < barInfo.closedBar.close : curPrice > barInfo.closedBar.close
  };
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

  const macroBiasOpposes = (snapshot) => snapshot && snapshot.bias && snapshot.bias !== 'UNAVAILABLE' && snapshot.bias !== 'NEUTRAL' && snapshot.bias !== side;
  const macroMode = macroContext.mode;
  const macroUnavailable = [macroContext.primary, macroContext.secondary, macroContext.confirmation].some((x) => x.bias === 'UNAVAILABLE');
  const macroVeto = cfg.mtfEnabled && macroMode === 'STRICT'
    ? (macroUnavailable || [macroContext.primary, macroContext.secondary, macroContext.confirmation].some((x) => x.bias !== side))
    : (cfg.mtfEnabled && macroMode === 'BALANCED' && macroBiasOpposes(macroContext.primary) && macroBiasOpposes(macroContext.secondary));

  const isDecoupledG5 = Boolean(riskPlan?.immuneToBtcReset ||
    (side === 'LONG' && btcRegime?.inAnyReset && eb5Val > 1.5 && eb1h >= 0));
  const inC2OrC3 = Boolean(alphaInfo.isAlpha || extras.inC3 ||
    (oiUsd >= 1500000 && oiUsd <= 42000000) ||
    (oiUsd === 0 && oiTr4h >= 3.5));
  const subBotId = assignDynamicSubBotTag(side, route.strategyKey, trapAudit?.trapType, isDecoupledG5, isFreshLtbSide, accum, {
    btcReset: btcRegime?.inAnyReset,
    eb5: eb5Val,
    eb1h,
    flipped: extras.flipped,
    rsi5: rsi5Val,
    inC2OrC3
  });

  const botEnabledByUser = cfg.enabledBots?.[subBotId] !== false;
  const botAllowedByRegime = side === 'SHORT' || isDecoupledG5 || !btcRegime?.bots ||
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
  const effectiveTriggerApproved = Boolean(route.approved && (
    (route.isRootEntry && route.rootFivePillarsApproved) ||
    (!route.isRootEntry && (trapPillarsApproved || closedEngineConfirmed || route.rootFivePillarsApproved))
  ));

  const baseScore = Math.max(
    trapPillarsApproved ? Number(trapAudit.score || 0) : 0,
    Number(closedLive?.scoreLong || 0),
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

  let veto = null;
  if (macroVeto) veto = macroMode === 'STRICT'
    ? 'macro_mtf_nao_alinhado_1d_4h_1h'
    : 'macro_mtf_4h_1d_contra_operacao';
  else if (!phaseGate.approved) veto = `fase_${phaseGate.actual}_abaixo_minimo_${phaseGate.required}`;
  else if (!median20Gate.approved) veto = `trades_abaixo_mediana20(${median20Gate.ratio === null ? 'indisponivel' : median20Gate.ratio.toFixed(2) + 'x'})`;
  else if (!deskOiGate.approved) veto = `oi_trend_direcional(${Number(deskOiGate.observed).toFixed(2)}<${deskOiGate.minimum})`;
  else if (!deskTakerGate.approved) veto = `taker_contexto(${deskTakerGate.observed ?? 'indisponivel'}; minimo=${deskTakerGate.minimum}; ${deskTakerGate.mode})`;
  else if (!botEnabledByUser) veto = `bot_${subBotId}_desligado_desk`;
  else if (!botAllowedByRegime) veto = `btc_reset_bloqueou_${subBotId}_correlacionada`;
  else if (!reentryAllowed) veto = reentryReason;
  else if (isStretchedFromEma29 && !route.isRootEntry) veto = `Distância EMA29 ${fmtSigned(barInfo.distEma29Pct, 2)}% acima do limite Desk ${cfg.maxDistEma29Pct}%`;
  else if (!route.approved) veto = route.routeVeto || `veto_${route.strategyKey}`;
  else if (!effectiveTriggerApproved) veto = `veto_5pilares(${trapAudit?.vetoReason || 'sem_confirmacao_estrategia'})`;
  else if (riskPlan && !riskPlan.feasible) veto = riskPlan.vetoReason || 'risco_inviavel';
  else if (!riskPlan || Number(riskPlan.netRR) < cfg.minCorridorRR) veto = `corredor_livre_inferior_${cfg.minCorridorRR}R(${riskPlan?.netRR ?? 'indisponivel'})`;
  else {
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

  const pList = Array.isArray(trapAudit?.pillars) ? trapAudit.pillars : [];
  const agents12 = []; // Compatibilidade com históricos antigos.
  const stratDisplay = `${route.strategyTitle}${alphaInfo.isAlpha ? ` · ${alphaInfo.badge}` : ''} (R${route.effRange})`;
  const radarEntry = {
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
    verdict: veto ? 'VETOED' : 'APPROVED',
    monitoringState: SharedE123Decision.monitoringState(riskPlan?.vetoReason || veto, side === 'LONG' ? curPrice < barInfo.closedBar.close : curPrice > barInfo.closedBar.close),
    vetoReason: veto || `APROVADA ${route.strategyKey} (${effLev}x · Base ${route.distBaseAtr} ATR)`,
    strategyName: stratDisplay,
    stats: {
      totalExec: Number(stats.totalExec || 0),
      winRate: Number(stats.winRate || 0),
      oosNetPct: Number((stats.oosNetPct || 0).toFixed(1))
    },
    audit: {
      routeApproved: Boolean(route.approved),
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
      phaseGateApproved: phaseGate.approved,
      phaseMinRequired: phaseGate.required,
      median20Approved: median20Gate.approved,
      tradesMedian20Ratio: median20Gate.ratio,
      deskOiGate,
      deskTakerGate, flowEvidence,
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
    plan: { entry, stop, liq1, liq2, target, stopDistPct, stopMode: requestedStopMode, approxLiqPrice: riskPlan?.approxLiqPrice || null, sizingSnapshot: cloudSizingSnapshot },
    macroContext,
    agents12,
    ts: Date.now()
  };

  if (veto) return { signal: null, veto, radarEntry };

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

function recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState) {
  const res = calcCombinedRoe(w, exitPx, cfg);
  const nowSec = Math.floor(Date.now() / 1000);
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
    openedSec: w.openedSec || 0,
    telegramEntryStatus: String(w.telegramEntryStatus || 'untracked'),
    telegramEntrySentAt: Number(w.telegramEntrySentAt) || 0,
    closedSec: nowSec,
    closedAt: Date.now(),
    reason
  };
  if (Number(w.surfPresetVersion) === 2 && rec.plannedQty > 0) {
    const legs = w.partials || [];
    const tail = PaperExecution.leg(w.side, w.entry, exitPx, rec.plannedQty * w.remWeight);
    rec.partials = legs;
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
  rec.mlOutcome = trainMlFromClosedTrade(tgState.mlModel, {
    ...rec, roePct: res.totalRoePct, netPct: res.totalNetPct
  }) || 'N/A';
  if (tgState.mlModel?.symbolMemory) {
    const memory = tgState.mlModel.symbolMemory;
    const prior = memory[sym] || {};
    memory[sym] = {
      ...prior, closed: (prior.closed || 0) + 1, netSumPct: (prior.netSumPct || 0) + res.totalNetPct,
      lastStrategy: rec.strategyKey, lastMfePct: rec.mfePct, lastMaePct: rec.maePct,
      lastOutcome: rec.mlOutcome, updatedAt: rec.closedAt
    };
  }

  tgState.lastTradeBySym = (tgState.lastTradeBySym && typeof tgState.lastTradeBySym === 'object') ? tgState.lastTradeBySym : {};
  tgState.lastTradeBySym[sym] = {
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

  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.history.unshift(rec);
  if (tgState.history.length > 200) tgState.history.length = 200;
  recordSignalOutcome(tgState, rec);
  return rec;
}


async function closeCanonicalCloudPosition(sym, w, exitPx, reason, cfg, tgState) {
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
      netUsd: Number(((roe.totalRoePct / 100) * Number(w.sizingSnapshot?.plannedMarginUsd || w.marginUsd || 0)).toFixed(2)),
      source: 'PAPER_CLOUD',
      signalId: w.signalId || null,
      snapshot: finalSnapshot
    });
    if (!result.ok) throw new Error(result.reason || 'fechamento_canonico_recusado');

    const history = Array.isArray(tgState.history) ? tgState.history : [];
    const alreadyRecorded = history.find((record) => String(record.id) === String(positionId));
    const record = alreadyRecorded || recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState);
    if (ledger && typeof ledger.attachCloseHistory === 'function') {
      try { await ledger.attachCloseHistory(positionId, record); }
      catch (historyError) { log('PAPER-LEDGER-HISTORY-WARN', `${sym}: ${historyError?.message || historyError}`); }
    }
    w.closeSyncPending = false;
    if (tgState.watching?.[sym] === w) delete tgState.watching[sym];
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

// Version 2 uses the same Paper transitions, costs and quantities in both runtimes.
// Keep the original rules for positions already in Firebase at migration time.
async function managePaperTick(sym, w, price, coin, btcRegime, btcEas, cfg, tgState) {
  const transition = UnifiedPaperEngine.transition(w, price, coin, cfg);
  if (!transition.ok) {
    log('PAPER-ENGINE-TICK-WARN', sym + ': ' + transition.reason);
    return false;
  }
  Object.assign(w, transition.position);
  const next = {
    events: transition.events,
    close: transition.close,
    move: transition.move
  };
  let managementChanged = transition.changed;

  if (!next.close && btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
    const def = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense?.({
      position: w, currentPrice: price, btcRegime, coinEas: coin, btcEas
    });
    if (def?.promoteToG5 && w.subBotId !== 'G5') {
      w.subBotId = 'G5';
      w.immuneToBtcReset = true;
      managementChanged = true;
    } else if (def?.shouldTighten && def.newStopPrice > w.stop && def.newStopPrice < price) {
      w.stop = def.newStopPrice;
      w.resetTightened = true;
      next.events.push({ type: 'BTC RESET' });
      managementChanged = true;
    }
  }

  w.lastRoePct = calcCombinedRoe(w, price, cfg).totalRoePct;
  if (next.close) {
    const closed = await closeCanonicalCloudPosition(sym, w, price, next.close, cfg, tgState);
    if (!closed.ok) return false;
  } else if (managementChanged || w.ledgerSyncPending) {
    try {
      const syncResult = await getPaperLedger().updatePosition(cloudPaperPositionId(sym, w), w);
      w.ledgerSyncPending = !syncResult.ok;
      if (!syncResult.ok) log('LEDGER-SYNC-WARN', sym + ': ' + (syncResult.reason || 'snapshot pendente'));
    } catch (syncError) {
      w.ledgerSyncPending = true;
      log('LEDGER-SYNC-WARN', sym + ': ' + (syncError.message || syncError));
    }
  }
  for (const event of next.events) {
    if (event.type === 'VÁCUO' ? cfg.notifyVacuum : cfg.notifyPartialBe) {
      const label = event.fraction ? 'PARCIAL ' + event.type + ' ' + (100 * event.fraction).toFixed(2) + '%' : event.type;
      await sendTelegramMessage(label + ' ' + sym + ' · Stop ' + fmtPrice(w.stop));
    }
  }
  if (next.close && cfg.notifyClose) await sendTelegramMessage(
    sym + ' · ' + next.close + ' · ROE líquido ' + fmtSigned(w.lastRoePct, 2, '%')
  );
  return Boolean(next.close);
}

async function checkPaperPosition(sym, w, coin, btcRegime, btcEas, cfg, tgState, bars, nowSec) {
  const tick = price => managePaperTick(sym, w, price, coin, btcRegime, btcEas, cfg, tgState);
  // Recover complete missed minutes only. Never apply a pre-entry wick to a new stop.
  for (const bar of bars.slice(0, -1)) {
    if (bar.time <= (w.lastTickSec || w.openedSec) || !(bar.low > 0 && bar.high >= bar.low && bar.close > 0)) continue;
    const adverse = w.side === 'SHORT' ? bar.high : bar.low;
    const favorable = w.side === 'SHORT' ? bar.low : bar.high;
    const stopped = w.side === 'SHORT' ? adverse >= w.stop : adverse <= w.stop;
    if (stopped) return tick(w.stop);
    w.maePct = Math.max(w.maePct || 0, (w.side === 'SHORT' ? 1 : -1) * (adverse - w.entry) / w.entry * 100);
    const levels = [w.beTriggerPrice, w.liq1, w.liq2, w.target]
      .filter(x => x > 0 && (w.side === 'SHORT' ? x >= favorable && x <= bar.high : x <= favorable && x >= bar.low))
      .sort((a, b) => w.side === 'SHORT' ? b - a : a - b);
    for (const level of levels) {
      if (w.side === 'SHORT' ? level >= w.stop : level <= w.stop) continue;
      if (await managePaperTick(sym, w, level, null, null, null, cfg, tgState)) return true;
    }
    w.mfePct = Math.max(w.mfePct || 0, (w.side === 'SHORT' ? -1 : 1) * (favorable - w.entry) / w.entry * 100);
    if (await managePaperTick(sym, w, bar.close, null, null, null, cfg, tgState)) return true;
    w.lastTickSec = bar.time + 59;
  }
  const live = bars.at(-1);
  const recent = live?.time >= nowSec - 90 && live.time <= nowSec;
  const price = (recent && Number(live.close)) || numScalar(coin.price, 0);
  if (price > 0) {
    await tick(price);
    w.lastTickSec = nowSec;
    return true;
  }
  return false;
}

async function checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7) {
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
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
          lockBeNow: !w.beLocked && favPct >= (Number(w.beTriggerSpotPct) || 1.35),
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
  return changed;
}

async function processManualCommandIfAny(cfg, stdCoins, tgState) {
  const cmd = cfg.manualCommand;
  if (!cmd || !cmd.id || cmd.id === tgState.lastCommandId) return false;

  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    let allClosed = true;
    for (const [sym, w] of Object.entries(tgState.watching)) {
      const exit = numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
      const result = await closeCanonicalCloudPosition(sym, w, exit, '🎛️ FECHADO PELA DESK', cfg, tgState);
      if (!result.ok) allClosed = false;
    }
    if (allClosed) tgState.lastCommandId = cmd.id;
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    const exit = numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
    const result = await closeCanonicalCloudPosition(sym, w, exit, '🎛️ FECHADO PELA DESK', cfg, tgState);
    if (result.ok) tgState.lastCommandId = cmd.id;
    return true;
  }
  tgState.lastCommandId = cmd.id;
  return false;
}

async function notifyPeriodicMarketAnalysis(cfg, input, tgState, now = Date.now()) {
  if (cfg.notifyPeriodicAnalysis === false) return false;
  const intervalMs = Math.max(15, Number(cfg.analysisIntervalMin) || 30) * 60 * 1000;
  const lastAttemptAt = Math.max(Number(tgState.lastPeriodicAnalysisAttemptAt) || 0, Number(tgState.lastPeriodicAnalysisAt) || 0);
  if (!shouldSendPeriodicAnalysis(lastAttemptAt, now, intervalMs)) return false;
  tgState.lastPeriodicAnalysisAttemptAt = now;
  const message = buildPeriodicMarketBrief(Object.assign({}, input, { cfg, now }));
  const delivery = await sendTelegramMessageDetailed(message);
  if (delivery.ok) {
    tgState.lastPeriodicAnalysisAt = now;
    log('TELEGRAM-BRIEF', `Resumo periódico enviado; oportunidades=${Number(input.opportunities?.length) || 0}.`);
  } else {
    log('TELEGRAM-BRIEF-WARN', `Resumo periódico não enviado: ${delivery.reason || 'falha desconhecida'}.`);
  }
  return true;
}

async function notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState) {
  if (!cfg.notifyStatusChange) return false;
  const curActive = Boolean(cfg.botActive);
  if (tgState.lastKnownBotActive === curActive) return false;
  const prevActive = tgState.lastKnownBotActive;
  tgState.lastKnownBotActive = curActive;

  if (curActive) {
    await sendTelegramMessage([
      `🟢 <b>ROTEADOR 3 ESTRATÉGIAS (E1 · E2 · E3) ATIVO (v${VERSION})</b>`,
      `🚀 <b>E1</b> Raiz · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada (Paper Top 35 + 753 trades/min · motor compartilhado)`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
      ...(cfg.paperTestMode ? ['🧪 <b>PAPER TESTE:</b> limite diário de entradas desativado; limites de posições e proteções de risco continuam ativos.'] : []),
      `🌱 Fila Inicial: <code>${esc((candidates || []).slice(0, 6).join(', ') || 'aguardando lote')}</code>`
    ].join('\n'));
  } else if (prevActive === true) {
    await sendTelegramMessage(`🟠 <b>BOT PAUSADO PELA DESK</b>\n🛡️ Novas entradas suspensas; posições abertas seguem monitoradas em 1m.`);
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
    realizedPaperUsd: Number(s?.realizedPaperUsd) || 0,
    paperDay: s?.paperDay || null,
    mlModel: ensureMlModel(s?.mlModel),
    lastCommandId: s?.lastCommandId || '',
    btcRegime: s?.btcRegime || null,
    lastKnownBotActive: typeof s?.lastKnownBotActive === 'boolean' ? s.lastKnownBotActive : null,
    lastPeriodicAnalysisAt: Number(s?.lastPeriodicAnalysisAt) || 0,
    lastPeriodicAnalysisAttemptAt: Number(s?.lastPeriodicAnalysisAttemptAt) || 0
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
  const maxTrades = cfg.allowUnlimitedPaperEntries ? 0 : Number(local.maxTrades) || 3;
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
  const scoredBySymbol = new Map(scoredRows.map((row) => [row.symbol, row]));
  return out.slice(0, maxCoins).map((symbol) => {
    const scored = scoredBySymbol.get(symbol);
    return {
      symbol,
      side: 'LONG',
      scoreSource: 'FOUR_PILLAR_RADAR',
      radarScore: Number.isFinite(Number(scored?.ignitionLong)) ? Number(scored.ignitionLong) : null,
      learnedProfile: useLearned ? getAdaptiveProfile(adaptiveProfiles, symbol, cfg) : null
    };
  });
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, adaptiveProfiles] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    getAdaptiveProfilesCached()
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

    // Import Cloud's full historical snapshots once. Browser/Radar/Terminal legacy
    // records are imported by the browser bootstrap from their original local stores;
    // the old paperbot_local_open_state mirror is intentionally no longer trusted.
    await ledger.bootstrapLegacyBook('cloud_v1', cloudBookRows,
      (Array.isArray(tgState.history) ? tgState.history : []).map((row) => Object.assign({}, row, { source: 'PAPER_CLOUD' })),
      'CLOUD_FIRST_BOOT');

    canonicalPaperState = await ledger.read();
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
      return record ? Object.assign({}, record, { id: position.id, source: 'PAPER_CLOUD' }) : null;
    }).filter(Boolean).sort((a, b) => Number(b.closedAt || b.closedSec || 0) - Number(a.closedAt || a.closedSec || 0)).slice(0, 200);
    paperLedgerReady = true;
    paperMigrationsReady = Boolean(
      Number(canonicalPaperState.account?.equityUsd) > 0 &&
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
      nextWatching[symbol] = Object.assign({}, canonical.snapshot, {
        id: canonical.id, symbol, source: 'PAPER_CLOUD', ledgerRecoveredAt: Date.now()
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
      Object.assign({}, recoveredSnapshot, { id: positionId, symbol, source: 'PAPER_CLOUD' }),
      exit,
      String(closeRecord.reason || 'FECHAMENTO RECUPERADO DO LEDGER'),
      cfg,
      tgState
    );
    if (typeof getPaperLedger().attachCloseHistory === 'function') {
      try { await getPaperLedger().attachCloseHistory(positionId, recoveredRecord); }
      catch (historyError) { log('PAPER-LEDGER-HISTORY-WARN', `${symbol}: ${historyError?.message || historyError}`); }
    }
    recoveryStateDirty = true;
    recoveryLogDirty = true;
    log('PAPER-LEDGER-CLOSE-RECOVERY', `${symbol}: histórico/ML recuperados para ${positionId} após reinício.`);
  }

  const configReceivedAt = Date.now();
  const configReceiptStatus = !cloudCfg
    ? 'DEFAULTS_NO_REMOTE_CONFIG'
    : (cfg.operationalStateKnown
      ? (cloudCfg.configRevision ? 'APPLIED' : 'APPLIED_LEGACY')
      : 'CONFIG_RECEIVED_OPERATIONAL_UNKNOWN');
  await publishConfigSyncReceipt('telegramCloud', cloudCfg, configReceivedAt, configReceiptStatus, cycle, cfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length && !Object.keys(tgState.watching).length && !recoveryStateDirty) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused, operationalStateKnown: cfg.operationalStateKnown };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  // Strict universe: only the eAssets standardized Top 35.
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set
  );
  let paperRows = [];
  try {
    paperRows = SuperPanel.evaluateSuperFunnel(stdCoins, {
      enabledBots: cfg.enabledBots, onlyBinanceAlpha: cfg.onlyBinanceAlpha
    }).allQualified;
  } catch (err) {
    log('SUPER-PANEL', 'Falha no scanner Paper: ' + err.message);
  }
  const radarAutoLoopCandidates = pickAutoLoopCandidates(stdCoins, adaptiveProfiles, cfg, tgState.radarAutoLoopLastTriggered, tgState.fourPillarPrevSummary);
  const opportunities = mergeOpportunities(shortlistPack, paperRows, cfg, tgState.watching, radarAutoLoopCandidates);
  const candidates = opportunities.map(row => row.symbol);

  let logDirty = recoveryLogDirty;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = recoveryStateDirty;
  stateDirty = (await processManualCommandIfAny(cfg, stdCoins, tgState)) || stateDirty;
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const canonicalEquity = Number(canonicalPaperState?.account?.equityUsd);
  // The legacy local-state mirror was removed. Sizing now uses only canonical
  // account equity; no executor-specific realized delta is added a second time.
  cfg.capitalUsd = Number.isFinite(canonicalEquity) && canonicalEquity > 0
    ? canonicalEquity
    : Number(cfg.capitalUsd);
  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const shadowComparisons = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const { symbol: sym, side: discoverySide, sources } of opportunities) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const rawAdaptiveProfile = getAdaptiveProfile(adaptiveProfiles, sym, cfg);
    if (rawAdaptiveProfile?.status === 'QUARANTINE' && cfg.skipQuarantinedCoins !== false) {
      const quarantineId = `TG_SIG_${cycle}_${sym}_${discoverySide}_${nowSec}`;
      const reason = 'RADAR_QUARANTINE: ' + String(rawAdaptiveProfile.quarantineReason || 'moeda reprovada no teste cego OOS');
      recordSignalCandidate(tgState, {
        signalId: quarantineId, cycle, symbol: sym, tf: cfg.engineTf,
        strategyKey: rawAdaptiveProfile.strategyId || 'RADAR_QUARANTINE',
        side: discoverySide, verdict: 'SKIPPED', reason
      });
      appendDecisionToBlackBox(tgState, { symbol: sym, discoverySources: sources, tf: cfg.engineTf, side: discoverySide, stage: 'ADAPTIVE_RADAR', verdict: 'SKIPPED', reason });
      stateDirty = true;
      log('RADAR-QUARANTINE', `${sym}: ${reason}`);
      continue;
    }
    const learnedProfile = rawAdaptiveProfile && rawAdaptiveProfile.status !== 'QUARANTINE' ? rawAdaptiveProfile : null;
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      learnedProfile,
      radarAutoLoopOnly: sources.includes('RADAR_AUTO_LOOP') && !sources.includes('CLOUD') && !sources.includes('SUPER_PANEL'),
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: discoverySide,
      inC3: c3Set.has(sym),
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      cooldownBySym: tgState.cooldownBySym,
      sources
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${discoverySide}_${nowSec}`;
    candidate.discoverySources = sources;
    const legacyPanelRow = paperRows.find((row) =>
      String(row.symbol || '').toUpperCase() === sym &&
      (!row.side || String(row.side).toUpperCase() === String(discoverySide).toUpperCase())
    ) || null;
    const shadowInput = {
      comparisonId: signalId,
      symbol: sym,
      side: discoverySide,
      timestamp: Date.now(),
      superPanelReference: legacyPanelRow
        ? { verdict: 'APPROVED', strategyKey: legacyPanelRow.strategyKey || legacyPanelRow.strategy?.key, side: legacyPanelRow.side || discoverySide, score: legacyPanelRow.score }
        : { verdict: 'VETOED', reason: 'não_qualificado_no_super_panel' },
      currentCloudAudit: {
        verdict: res.signal ? 'APPROVED' : 'VETOED',
        strategyKey: candidate.strategyKey,
        side: candidate.side || discoverySide,
        score: candidate.score,
        reason: res.veto || candidate.vetoReason
      },
      canonicalExecutionGate: {
        verdict: res.signal ? 'PENDING_RESERVATION' : 'VETOED',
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
    }
    const decisionSample = recordSignalCandidate(tgState, {
      signalId,
      cycle,
      symbol: sym,
      tf: candidate.tf || cfg.engineTf,
      strategyKey: candidate.strategyKey || shortlistPack.forcedBucketBySym[sym] || 'UNKNOWN',
      side: candidate.side || discoverySide,
      score: candidate.score ?? null,
      scoreThreshold: candidate.audit?.scoreThreshold ?? (candidate.side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong),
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
      verdict: res.signal ? 'QUALIFIED' : 'VETOED',
      reason: res.veto || candidate.vetoReason || 'vetado_auditoria'
    });

    if (!res.signal) {
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, discoverySources: sources,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || discoverySide,
        score: res.radarEntry?.score || 0,
        mlProb: res.radarEntry?.mlProb || 0,
        distEma29Pct: res.radarEntry?.distEma29Pct ?? null,
        distBaseAtr: res.radarEntry?.distBaseAtr ?? null,
        oiEff: res.radarEntry?.oiEff ?? null,
        tpsRatio: res.radarEntry?.tpsRatio ?? null,
        verdict: 'VETOED',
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
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    let capBlockReason = null;
    if (!paperLedgerReady) capBlockReason = 'ledger_paper_indisponivel';
    else if (!paperMigrationsReady) capBlockReason = 'migração_inicial_dos_livros_paper_pendente';
    else if (cfg.paused) capBlockReason = 'bot_pausado_na_desk';
    else if (tgState.watching[sym]) capBlockReason = 'ativo_ja_em_monitoramento';

    let ledgerReservation = null;
    if (!capBlockReason && !paperLedgerReady) capBlockReason = 'ledger_paper_indisponivel';
    if (!capBlockReason) {
      try {
        const reserveResult = await UnifiedPaperEngine.reserveOpen(getPaperLedger(), {
          idempotencyKey: 'CLOUD:' + signalId,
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
            maxTradesPerDay: resolveDailyTradeCap(cfg, cfg.paperTestMode === true),
            maxDailyDdPct: Number(cfg.maxDailyDdPct) || 1.5,
            maxConsecutiveLosses: 2,
            pauseMinutes: 60,
            equityUsd: Number(canonicalPaperState?.account?.equityUsd) || cfg.capitalUsd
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
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = capBlockReason;
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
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
      source: 'PAPER_CLOUD',
      sourcePipeline: 'CLOUD_TELEGRAM_WORKER',
      signalCycle: cycle,
      signalScore: sig.score,
      signalScoreThreshold: candidate.audit?.scoreThreshold ?? (sig.side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong),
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
      beTriggerRoePct: Number(sig.beTriggerRoePct) || Number(cfg.beTriggerRoePct) || 8,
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
      openedSec: Math.floor(Date.now() / 1000),
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    const ledgerCommit = await UnifiedPaperEngine.commitOpen(getPaperLedger(), ledgerReservation, cloudPosition);
    if (!ledgerCommit.ok) {
      shadowInput.canonicalExecutionGate.verdict = 'SKIPPED';
      shadowInput.canonicalExecutionGate.reason = ledgerCommit.reason || 'commit_open_falhou';
      shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: shadowInput.canonicalExecutionGate.reason });
      continue;
    }
    tgState.watching[sym] = ledgerCommit.position?.snapshot || cloudPosition;
    if (sources.includes('RADAR_AUTO_LOOP')) {
      tgState.radarAutoLoopLastTriggered = tgState.radarAutoLoopLastTriggered && typeof tgState.radarAutoLoopLastTriggered === 'object'
        ? tgState.radarAutoLoopLastTriggered : {};
      tgState.radarAutoLoopLastTriggered[sym] = Date.now();
    }
    paperDay(tgState).count++;
    shadowInput.canonicalExecutionGate.verdict = 'APPROVED';
    shadowInput.canonicalExecutionGate.reason = 'reserva_atomica_confirmada';
    shadowComparisons.push(PaperAccountLedger.buildShadowComparison(shadowInput));
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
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

    log('SIGNAL', `🚀 [${sig.strategyKey}] ${sig.side} ${sig.leverage}x ${sym} (${sig.strategyName} | ${sig.subBotId} | Stop -${sig.stopDistPct}% | 0x0 +${sig.beTriggerSpotPct}% | Sc ${sig.score})`);
    if (cfg.notifyEntry) {
      const chartLink = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const deskLink = `${SITE_BASE_URL}/desk.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const shieldBadge = sig.immuneToBtcReset ? ' • <b>🛡️ IMUNE BTC RESET (G5)</b>' : '';
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>$${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        sig.beTriggerRoePct > 0 ? `🔒 0x0 em <code>${fmtPrice(sig.beTriggerPrice)}</code>` : '🔒 Proteção na primeira parcial',
        `💰 Parciais: ${sig.partial1Pct}% em <code>${fmtPrice(sig.liq1)}</code> · ${sig.partial2Pct}% em <code>${fmtPrice(sig.liq2)}</code>`,
        `🏄 Surf: ${100 - sig.partial1Pct - sig.partial2Pct}% até <code>${fmtPrice(sig.target)}</code>`,
        `📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
        `🔗 <a href="${deskLink}">Abrir na Perp Desk</a> · <a href="${chartLink}">Supergráfico Pro</a>`
      ].join('\n'));
      const openedPosition = tgState.watching[sym];
      if (openedPosition) {
        openedPosition.telegramEntryStatus = entryDelivery.ok ? 'sent' : 'failed';
        openedPosition.telegramEntrySentAt = entryDelivery.ok ? Date.now() : 0;
        openedPosition.telegramMessageId = entryDelivery.messageId || null;
      }
      updateSignalCandidate(tgState, signalId, {
        telegramStatus: entryDelivery.ok ? 'sent' : 'failed',
        telegramMessageId: entryDelivery.messageId || null,
        telegramReason: entryDelivery.reason || null
      });
      stateDirty = true;
    }
  }

  stateDirty = (await notifyPeriodicMarketAnalysis(cfg, {
    btcRegime,
    opportunities,
    radarCandidates: radarAutoLoopCandidates,
    coins: stdCoins,
    watchingCount: Object.keys(tgState.watching).length,
    signalsSent
  }, tgState)) || stateDirty;

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
    botActive: cfg.botActive,
    paused: cfg.paused,
    onlyBinanceAlpha: cfg.onlyBinanceAlpha,
    adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
    enableExternalRootScanner: cfg.enableExternalRootScanner,
    paperTestMode: cfg.paperTestMode === true,
    maxTradesPerDay: resolveDailyTradeCap(cfg, cfg.paperTestMode === true),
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
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      enableExternalRootScanner: cfg.enableExternalRootScanner,
      paperTestMode: cfg.paperTestMode === true,
      maxTradesPerDay: resolveDailyTradeCap(cfg, cfg.paperTestMode === true),
      notifyPeriodicAnalysis: cfg.notifyPeriodicAnalysis !== false,
      analysisIntervalMin: Number(cfg.analysisIntervalMin) || 30,
      sideMode: cfg.sideMode,
      engineTf: cfg.engineTf,
      minScoreLong: cfg.minScoreLong,
      minScoreShort: cfg.minScoreShort,
      minOiTrend: cfg.minOiTrend,
      leverageCap: cfg.leverage,
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25),
    paperLedger: {
      schemaVersion: PaperAccountLedger.SCHEMA_VERSION,
      mode: 'ATOMIC_RESERVATIONS_SHADOW_RECONCILIATION',
      ready: paperLedgerReady,
      reconciliation: paperLedgerReport
    },
    paperShadow: {
      mode: 'SHADOW_ONLY',
      count: shadowComparisons.length,
      rows: shadowComparisons.slice(-100)
    }
  });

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
    });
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
    }), true);
    delete tgState.pendingSave;
  } else {
    // Refresh only the persisted ledger timestamp after a successful clean cycle.
    // Never advertise unsaved positions or refresh on a failed cycle.
    await fbReq('telegram_cloud_state', 'PATCH', { updatedAt: Date.now() }, true);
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
    signalsSent
  };
}

async function main() {
  const onceMode = process.argv.includes('--once');
  log('START', `Iniciando Roteador 3 Estratégias (E1/E2/E3) v${VERSION} (ciclo=${POLL_SEC}s, turno=${MAX_RUN_MINUTES}m, once=${onceMode})`);
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;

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
  log('END', `Turno v${VERSION} encerrado com segurança.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[TG-BOT-FATAL]', err?.stack || err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  VERSION,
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
  mergeRuntimeConfig,
  resolveOperationalEnabled,
  resolveDailyTradeCap,
  shouldSendPeriodicAnalysis,
  buildPeriodicMarketBrief,
  buildConfigSyncReceipt,
  evaluateSymbolCooldownGate,
  resolveCloudSizingSnapshot,
  mergeOpportunities, ensureMlModel, trainMlFromClosedTrade, paperLimit,
  predictStrategySpecialistMlProb, checkPaperPosition, pickAutoLoopCandidates
};

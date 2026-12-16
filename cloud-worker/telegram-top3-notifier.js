/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — ROTEADOR DE 3 ESTRATÉGIAS (E1/E2/E3) & RADAR RAIZ v4.7.0
 * Arquivo Oficial: cloud-worker/telegram-top3-notifier.js (v4.7.0)
 * Node.js 20 Puro (Zero Deps Externas) • Sidecar 24/7 • Sincronizado c/ ML 16D Multi-Estratégia v2.2.0
 *
 * O que mudou na v4.7.0:
 *  1. ROTEADOR DE 3 ESTRATÉGIAS INDEPENDENTES (E1 · E2 · E3 — Sem uma vetar a outra):
 *     - E1 (Início da Arrancada / Raiz): caça bases silenciosas e Springs colados na base (<= 1.30 ATR,
 *       RSI 32–62), aceitando TPS calmo e EMAs virando (molde OUSDT, VTHO, DODOX);
 *     - E2 (Pullback / Reload LPS): caça moedas já em destaque recuando limpo na EMA21 c/ OI vivo
 *       (bloqueia pump & dump onde OI desaba no recuo);
 *     - E3 (2ª Pernada / Nova Caixa): caça líderes do dia pós-1º tiro que esfriaram RSI e montam
 *       nova caixa R3–R5 rompendo teto (molde INITUSDT).
 *  2. RADAR DIRETO BINANCE FUTURES FORA DO TOP 35 (Cura da cegueira de raiz):
 *     - Consulta fapi/v1/ticker/24hr a cada 90s buscando alts líquidas (>= $8M) ainda na base (-6% a +14% 24h)
 *       que não entraram no Top 35 de trades/min do eAssets, injetando até 6 raízes E1 por ciclo.
 *  3. CÉREBRO ML ESPECIALISTA POR ESTRATÉGIA (modelsByStrategy[E1 | E2 | E3]):
 *     - Usa os pesos próprios de E1, E2 ou E3 do ml-trainer.js v2.2.0 para não punir Springs de fundo.
 *  4. PRESERVA 100% DA v4.6.0: Sub-bots G1–G8, Escudo G5 contra BTC Reset, Trava 0x0 1m, Alavancagem
 *     Personalizada, 5 fontes de Klines (Binance/Bybit/OKX/Gate) e Caixa-Preta 24h.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const VERSION = '4.7.0';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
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
  enableExternalRootScanner: String(process.env.TG_EXT_ROOT_SCAN || 'true').toLowerCase() !== 'false',
  riskBudgetRoePct: Number(process.env.TG_RISK_BUDGET_ROE_PCT || 11.0),
  preferredLens: 'multi_strategy_e123',
  maxDistEma29Pct: Number(process.env.TG_MAX_DIST_EMA29_PCT || 4.2),
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(),
  engineTf: String(process.env.TG_ENGINE_TF || '15m'),
  engineCandlesLimit: Math.max(120, Math.min(500, Number(process.env.TG_ENGINE_CANDLES || 360))),
  engineMaxCandidates: Math.max(8, Math.min(20, Number(process.env.TG_ENGINE_CANDIDATES || 14))),
  mtfEnabled: String(process.env.TG_MTF_ENABLED || 'true').toLowerCase() !== 'false',
  requireOosPositive: String(process.env.TG_REQUIRE_OOS || 'true').toLowerCase() !== 'false',
  minBacktestTrades: Math.max(12, Number(process.env.TG_MIN_BT_TRADES || 12)),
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
  partialTakePct: Math.max(10, Math.min(50, Number(process.env.TG_PARTIAL_PCT || 25))),
  partialTriggerRoePct: Math.max(75, Number(process.env.TG_PARTIAL_ROE_PCT || 75)),
  beTriggerRoePct: Math.max(35, Number(process.env.TG_BE_ROE_PCT || 35)),
  beAtrMult: Math.max(0.6, Math.min(2.0, Number(process.env.TG_BE_ATR_MULT || 0.95))),
  maxHoldHours: Math.max(24, Math.min(168, Number(process.env.TG_MAX_HOLD_HOURS || 72))),
  autoTightenVacuum: String(process.env.TG_AUTO_TIGHTEN_VACUUM || 'true').toLowerCase() !== 'false',
  maxOpenPositions: Math.max(1, Number(process.env.TG_MAX_OPEN || 6)),
  maxOpenLong: Math.max(1, Number(process.env.TG_MAX_OPEN_LONG || 4)),
  maxOpenShort: Math.max(0, Number(process.env.TG_MAX_OPEN_SHORT || 3)),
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
let CACHED_FUTURES_TICKERS = { ts: 0, rows: [] };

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
    if (typeof cloudCfg.enableExternalRootScanner === 'boolean') m.enableExternalRootScanner = cloudCfg.enableExternalRootScanner;
    if (typeof cloudCfg.paused === 'boolean') m.paused = cloudCfg.paused;
    else if (typeof cloudCfg.botActive === 'boolean') m.paused = !cloudCfg.botActive;
    else if (typeof cloudCfg.enabled === 'boolean') m.paused = !cloudCfg.enabled;
  }

  m.paused = Boolean(m.paused);
  m.botActive = !m.paused;
  m.enabled = !m.paused;
  m.onlyAltsRoot = m.onlyAltsRoot !== false;
  m.onlyBinanceAlpha = Boolean(m.onlyBinanceAlpha);
  m.adaptiveLeverageEnabled = m.adaptiveLeverageEnabled !== false;
  m.enableExternalRootScanner = m.enableExternalRootScanner !== false;
  m.riskBudgetRoePct = clamp(Number(m.riskBudgetRoePct) || 11.0, 6.5, 16.0);
  m.maxDistEma29Pct = clamp(m.maxDistEma29Pct, 1.2, 14.0);

  const sm = String(m.sideMode || 'BOTH').toUpperCase();
  m.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  m.engineTf = ['5m', '15m', '1h'].includes(String(m.engineTf)) ? String(m.engineTf) : '15m';
  m.engineCandlesLimit = clamp(Number(m.engineCandlesLimit) || 360, 120, 500);
  m.engineMaxCandidates = clamp(Number(m.engineMaxCandidates) || 14, 8, 20);
  m.minPhase = ['ANY', 'F2', 'F3', 'F4'].includes(String(m.minPhase).toUpperCase()) ? String(m.minPhase).toUpperCase() : 'F2';
  m.maxStopPct = clamp(m.maxStopPct, 1.0, 9.5);
  m.minStopPct = clamp(m.minStopPct, 0.45, m.maxStopPct);
  m.leverage = clamp(m.leverage, 1, 25);
  m.partialTakePct = clamp(m.partialTakePct, 10, 50);
  m.partialTriggerRoePct = clamp(m.partialTriggerRoePct, 5, 150);
  m.beTriggerRoePct = clamp(m.beTriggerRoePct, 4, 60);
  m.beAtrMult = clamp(Number(m.beAtrMult) || 0.95, 0.5, 2.0);
  m.beTriggerRoePct = Math.max(35, Number(m.beTriggerRoePct) || 35);
  m.partialTriggerRoePct = Math.max(75, Number(m.partialTriggerRoePct) || 75);
  m.partialTakePct = 25;
  m.maxHoldHours = clamp(m.maxHoldHours, 24, 168);
  m.minBacktestTrades = Math.max(12, Number(m.minBacktestTrades) || 12);
  m.minTakerRatio = clamp(Math.min(Number(m.minTakerRatio) || 1.05, 1.10), 1.0, 1.35);
  m.minOiTrend = clamp(Math.min(Number(m.minOiTrend) || 0.25, 1.50), 0.05, 5.0);
  m.cooldownSec = Math.max(600, Number(m.cooldownMin || 45) * 60);
  m.beReentrySec = Math.max(180, Number(m.beReentryCooldownMin || 5) * 60);
  return m;
}

async function fbReq(pathName, method = 'GET', bodyObj = null) {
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
    return res.ok ? await res.json() : null;
  } catch (_) {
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
 * 2. REGISTRO BINANCE ALPHA / SCANNER DE RAIZ E1 FORA DO TOP 35 & SANDBOX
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
 * antes de terem giro suficiente para entrar no Top 35 de Trades/m do eAssets.
 */
async function fetchExternalFuturesRootCandidates(existingSymsSet, watchingMap, cfg) {
  if (!cfg.enableExternalRootScanner || typeof fetch !== 'function') return [];
  const now = Date.now();
  if (now - CACHED_FUTURES_TICKERS.ts >= 90000 || !CACHED_FUTURES_TICKERS.rows.length) {
    try {
      const r = await fetch('https://fapi.binance.com/fapi/v1/ticker/24hr', { signal: AbortSignal.timeout(5500) });
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr) && arr.length) {
          CACHED_FUTURES_TICKERS = { ts: now, rows: arr };
        }
      }
    } catch (_) {}
  }

  const rows = CACHED_FUTURES_TICKERS.rows || [];
  if (!rows.length) return [];

  const picked = [];
  for (const t of rows) {
    const sym = String(t?.symbol || '').toUpperCase();
    if (!sym.endsWith('USDT') || NO_SURF_SYMBOLS.has(sym) || existingSymsSet.has(sym) || watchingMap?.[sym]) continue;
    const base = cleanBaseToken(sym);
    if (LEGACY_MAJOR_BASES.has(base)) continue;

    const px = Number(t.lastPrice) || 0;
    const qVol = Number(t.quoteVolume) || 0;
    const chg24h = Number(t.priceChangePercent) || 0;
    const high24 = Number(t.highPrice) || px;
    const low24 = Number(t.lowPrice) || px;
    if (px <= 0 || qVol < 8e6 || qVol > 450e6) continue;

    // Queremos moedas AINDA NA BASE (-6% a +14% 24h) com espaço livre para o topo de 24h!
    if (chg24h < -6.0 || chg24h > 14.0) continue;
    const roomToHighPct = px > 0 ? ((high24 - px) / px) * 100 : 0;
    const distFromLowPct = low24 > 0 ? ((px - low24) / low24) * 100 : 0;
    if (roomToHighPct < 3.5 || distFromLowPct > 11.0) continue;

    const alphaInfo = classifyBinanceAlphaCoin(sym, 0, null);
    if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) continue;

    // Prioriza ativos comprimidos perto do fundo de 24h ou virando positivo (+1% a +9% 24h)
    const rootRadarScore = Math.round(
      54 +
      (chg24h >= 0.5 && chg24h <= 9.5 ? 14 : 6) +
      Math.min(12, roomToHighPct * 0.8) +
      (alphaInfo.isAlpha ? 8 : 0) +
      Math.min(8, qVol / 15e6)
    );

    picked.push({
      sym,
      preferredSide: 'LONG',
      forcedBucket: 'E1',
      rank: rootRadarScore,
      syntheticCoin: {
        price: px,
        'price:1m': px,
        'price_change:1D': chg24h,
        'trades_minute:1m': Math.round((Number(t.count) || 0) / 1440),
        __externalRootScanner: true,
        __panelRank: 55
      }
    });
  }

  picked.sort((a, b) => b.rank - a.rank);
  return picked.slice(0, 6);
}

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
    let rank = 0;
    for (const [rawSym, arr] of Object.entries(mat.rows)) {
      if (!Array.isArray(arr) || !arr.length) continue;
      const sym = String(rawSym).toUpperCase().endsWith('USDT') ? String(rawSym).toUpperCase() : `${String(rawSym).toUpperCase()}USDT`;
      const p = g(arr, 'p', 0);
      if (p <= 0) continue;
      rank++;
      out[sym] = Object.assign({}, (direct[sym] && typeof direct[sym] === 'object') ? direct[sym] : {}, {
        price: p,
        'price:1m': p,
        'price_change:1D': g(arr, 'c1d', 0),
        'oi:5m': g(arr, 'oi5', 0),
        'oi_trend:5m': g(arr, 'oiTr5', 0),
        'oi_trend:4h': g(arr, 'oiTr4h', 0),
        'lsr:5m': g(arr, 'lsr5', 1.40),
        'lsr_trend:5m': g(arr, 'lsrTr5', 0),
        'lsr_trend:4h': g(arr, 'lsrTr4h', 0),
        'trades_second:1m': g(arr, 'tps1', 0),
        'trades_second:5m': g(arr, 'tps5', 0),
        'trades_second:30m': g(arr, 'tps30', 0),
        'trades_level:1m': g(arr, 'tl1', 0),
        'trades_level:5m': g(arr, 'tl5', 0),
        'exp:1m': g(arr, 'e1', 0),
        'exp:5m': g(arr, 'e5', 0),
        'exp:15m': g(arr, 'e15', 0),
        'exp:1h': g(arr, 'e1h', 0),
        'exp:4h': g(arr, 'e4h', 0),
        'exp_btc:1m': g(arr, 'eb1', 0),
        'exp_btc:5m': g(arr, 'eb5', 0),
        'exp_btc:15m': g(arr, 'eb15', 0),
        'exp_btc:1h': g(arr, 'eb1h', 0),
        'exp_btc:4h': g(arr, 'eb4h', 0),
        'rsi:1m': g(arr, 'rsi1', 50),
        'rsi:5m': g(arr, 'rsi5', 50),
        'rsi:15m': g(arr, 'rsi15', 50),
        'range_level:5m': g(arr, 'rng5', 0),
        'range_level:15m': g(arr, 'rng15', 0),
        'range_level:1h': g(arr, 'rng1h', 0),
        'range_level:4h': g(arr, 'rng4h', 0),
        __panelRank: rank,
        __tpsRatio: g(arr, 'tpsR', 1),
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
    out[sym] = Object.assign({ price: p, __panelRank: fbRank }, v);
  }

  if (CACHED_SANDBOX) {
    CACHED_SANDBOX.__ENCRYPTOS_CLOUD_LATEST__ = { ts: Date.now(), coins: out, matrix: stdLatest.matrix || null };
  }
  return out;
}

function getEffectiveOiTrend(coinObj) {
  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, null);
  const oi15 = numScalar(coinObj?.['oi_trend:15m'], null);
  if (oi5 !== null && oi5 !== 0) return oi5;
  if (oi15 !== null && oi15 !== 0) return oi15;
  return Number(((numScalar(coinObj?.['oi_trend:4h'], 0) || 0) * 0.22).toFixed(2));
}

function getEffectiveHftMetrics(coinObj) {
  const trMin1Raw = numScalar(coinObj?.['trades_minute:1m'], null);
  const trMin5Raw = numScalar(coinObj?.['trades_minute:5m'], null);
  const trMin30Raw = numScalar(coinObj?.['trades_minute:30m'], null);
  const trades1D = numScalar(coinObj?.['trades:1D'], null);

  const tps1Raw = numScalar(coinObj?.['trades_second:1m'] ?? coinObj?.trades_second, null);
  const tps5Raw = numScalar(coinObj?.['trades_second:5m'], null);
  const tps30Raw = numScalar(coinObj?.['trades_second:30m'], null);

  const tps1 = tps1Raw !== null && tps1Raw > 0 ? tps1Raw : (trMin1Raw !== null ? trMin1Raw / 60 : 0);
  const tps5 = tps5Raw !== null && tps5Raw > 0 ? tps5Raw : (trMin5Raw !== null ? trMin5Raw / 60 : tps1);
  const tps30 = tps30Raw !== null && tps30Raw > 0 ? tps30Raw : (trMin30Raw !== null ? trMin30Raw / 60 : 0);
  const tps1d = trades1D !== null && trades1D > 0 ? trades1D / 86400 : 0;

  const refs = [tps30, tps1d, tps5].filter((x) => Number.isFinite(x) && x > 0);
  const calmBase = Math.max(0.25, refs.length ? Math.min(...refs) : (tps1 || 1));
  const preRatio = Number(coinObj?.__tpsRatio) || 0;
  const tpsRatio = Number(Math.max(preRatio, Math.max(tps1, tps5 * 0.92) / calmBase).toFixed(2));
  const maxTl = Math.max(
    numScalar(coinObj?.['trades_level:1m'], 0) || 0,
    numScalar(coinObj?.['trades_level:5m'], 0) || 0,
    numScalar(coinObj?.['trades_level:15m'], 0) || 0,
    numScalar(coinObj?.['trades_level:1h'], 0) || 0
  );

  return {
    tps1: Number(tps1.toFixed(1)),
    trMin1: Math.round(trMin1Raw !== null && trMin1Raw > 0 ? trMin1Raw : tps1 * 60),
    tpsRatio,
    maxTl
  };
}

function extractMtfAccumulation(coinObj) {
  const r5 = numScalar(coinObj?.['range_level:5m'], 0) || 0;
  const r15 = numScalar(coinObj?.['range_level:15m'], 0) || 0;
  const r1h = numScalar(coinObj?.['range_level:1h'], 0) || 0;
  const r4h = numScalar(coinObj?.['range_level:4h'], 0) || 0;
  const r1d = numScalar(coinObj?.['range_level:1D'] ?? coinObj?.['range_level:1d'], 0) || 0;
  const macroRange = Math.max(r1h, r4h, r1d);
  const triggerRange = Math.max(r5, r15);
  const maxRng = Math.max(triggerRange, macroRange);
  const hasHtfAccum = macroRange >= 3 && macroRange <= 5;
  const tags = [];
  if (r1d >= 3) tags.push(`1D·R${r1d}`);
  if (r4h >= 3) tags.push(`4H·R${r4h}`);
  if (r1h >= 3) tags.push(`1H·R${r1h}`);
  if (r15 >= 3) tags.push(`15M·R${r15}`);
  if (!tags.length && r5 >= 3) tags.push(`5M·R${r5}`);
  return { r5, r15, r1h, r4h, r1d, macroRange, triggerRange, maxRng, hasHtfAccum, label: tags.length ? tags.join('+') : `R${maxRng}` };
}

/* =========================================================================
 * 4. TRIAGEM & ROTEADOR INICIAL (TOP 35 eASSETS + RADAR RAIZ BINANCE FUTURES)
 * ========================================================================= */
function selectBidirectionalShortlistWithDiagnostics(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set = null, externalRoots = []) {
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

    const oiUsd = numScalar(c['oi:5m'], 0) || 0;
    const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, c);
    if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) {
      if ((c.__panelRank || 99) <= 12) {
        skippedDiagnostics.push({ symbol: sym, stage: 'SHORTLIST', verdict: 'SKIPPED', reason: 'nao_e_binance_alpha' });
      }
      continue;
    }

    const hft = getEffectiveHftMetrics(c);
    const oiEff = getEffectiveOiTrend(c);
    const oiTr4h = numScalar(c['oi_trend:4h'], 0) || 0;
    const lsr5 = numScalar(c['lsr:5m'], 1.35) || 1.35;
    const lsrTr5 = numScalar(c['lsr_trend:5m'], 0) || 0;
    const eb5 = numScalar(c['exp_btc:5m'], 0) || 0;
    const eb1h = numScalar(c['exp_btc:1h'], eb5) || 0;
    const e5 = numScalar(c['exp:5m'] ?? c['exp:1m'], 0) || 0;
    const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 50) || 50;
    const accum = extractMtfAccumulation(c);

    const scRec = secondChanceMap?.[sym];
    const hasSecondChance = Boolean(scRec && (nowSec - Number(scRec.exitedAtSec || 0)) <= 5400);

    // Raízes comprimidas em R3–R5 saem silenciosas antes do pico de TPS
    const quietRootCoil = accum.maxRng >= 3 && (
      (cfg.sideMode !== 'SHORT_ONLY' && (oiEff >= 0.15 || oiTr4h >= 8.0) && lsr5 <= 1.50 && rsi5 <= 68) ||
      (cfg.sideMode !== 'LONG_ONLY' && (oiEff <= -0.15 || oiTr4h <= -6.0) && lsr5 >= 1.65 && rsi5 >= 32)
    );
    const hftAlive =
      hft.maxTl >= 1 ||
      hft.tpsRatio >= 1.15 ||
      hft.trMin1 >= 550 ||
      (quietRootCoil && (hft.trMin1 >= 200 || hft.tpsRatio >= 0.92));

    if (!hasSecondChance && !hftAlive) {
      if ((c.__panelRank || 99) <= 12) {
        skippedDiagnostics.push({
          symbol: sym, stage: 'SHORTLIST', verdict: 'SKIPPED',
          reason: `fria_sem_hft(${hft.trMin1}/m_${hft.tpsRatio}x)`
        });
      }
      continue;
    }

    let bestSide = null;
    let rank = 0;

    // ROTA A — LONG (E1 Raiz / E2 Pullback / E3 2ª Pernada)
    if (cfg.sideMode !== 'SHORT_ONLY') {
      const shortTrapFuel = lsr5 <= 1.18 || lsrTr5 <= -0.20 || accum.maxRng >= 3;
      const longFlowAlive = (oiEff >= 0.15 || oiTr4h >= 8.0) && (eb5 > 0 || eb1h >= 0.8 || accum.hasHtfAccum);
      const notClimaxLong = rsi5 <= 74;

      if (hasSecondChance || (shortTrapFuel && longFlowAlive && notClimaxLong)) {
        bestSide = 'LONG';
        rank = 50 +
          (lsr5 <= 0.95 ? 16 : (lsrTr5 < -0.3 ? 12 : 6)) +
          Math.min(18, Math.max(0, oiEff * 1.4)) +
          (accum.hasHtfAccum ? 15 : (accum.r5 >= 3 ? 9 : 0)) +
          Math.min(14, hft.tpsRatio * 3.0) +
          (eb5 >= 3 ? 10 : (eb5 > 0 ? 6 : 2)) +
          (rsi5 >= 40 && rsi5 <= 60 ? 6 : 0);
      }
    }

    // ROTA B — SHORT (Long Trap / UTAD Topo / Pump & Dump devolvendo)
    if (cfg.sideMode !== 'LONG_ONLY') {
      const longTrapFuel = lsr5 >= 1.75 || (lsr5 >= 1.50 && lsrTr5 >= 0.35) || rsi5 >= 73;
      const shortFlowAlive = (oiEff <= -0.20 || oiTr4h <= -6.0 || (eb5 < 0 && e5 < 0));
      const notOversoldShort = rsi5 >= 25;

      if (longTrapFuel && shortFlowAlive && notOversoldShort) {
        const shortRank = 52 +
          (lsr5 >= 2.15 ? 18 : 11) +
          Math.min(18, Math.abs(Math.min(0, oiEff)) * 1.5) +
          (eb5 <= -2.0 ? 12 : (eb5 < 0 ? 7 : 0)) +
          Math.min(14, hft.tpsRatio * 3.0);
        if (!bestSide || shortRank > rank) {
          bestSide = 'SHORT';
          rank = shortRank;
        }
      }
    }

    if (!bestSide) {
      if ((c.__panelRank || 99) <= 14) {
        const why = rsi5 > 74
          ? `climax_esticada(RSI5m_${rsi5.toFixed(0)})`
          : `sem_armadilha_clara(LSR_${lsr5.toFixed(2)}_OI_${oiEff.toFixed(2)}_EB_${eb5.toFixed(1)})`;
        skippedDiagnostics.push({ symbol: sym, stage: 'SHORTLIST', verdict: 'SKIPPED', reason: why });
      }
      continue;
    }

    const panelRank = Number(c.__panelRank || 50);
    const nativeBonus = panelRank <= 15 ? Math.max(2, 16 - panelRank) : 0;
    const inC3 = Boolean(c3Set && c3Set.has(sym));
    rank += nativeBonus + (alphaInfo.isAlpha ? 9 : 0) + (inC3 ? 8 : 0) + (top3Set.has(sym) ? 8 : 0) + (hasSecondChance ? 20 : 0);

    pool.push({ sym, preferredSide: bestSide, forcedBucket: null, rank: Math.round(rank) });
  }

  pool.sort((a, b) => b.rank - a.rank);

  // Reserva até 4 vagas dedicadas para raízes E1 vindas do Scanner Binance Futures (fora do Top 35)
  const extPool = Array.isArray(externalRoots) && cfg.sideMode !== 'SHORT_ONLY' ? externalRoots.slice(0, 4) : [];
  const eassetsCap = Math.max(4, cfg.engineMaxCandidates - extPool.length);
  const chosenEassets = pool.slice(0, eassetsCap);
  const cutByCap = pool.slice(eassetsCap, eassetsCap + 8);
  for (const cut of cutByCap) {
    skippedDiagnostics.push({
      symbol: cut.sym,
      stage: 'SHORTLIST_CAP',
      verdict: 'SKIPPED',
      reason: `fora_do_top_${eassetsCap}_prioridade(rank_${cut.rank})`
    });
  }

  const combined = [...chosenEassets, ...extPool];
  return {
    symbols: combined.map((x) => x.sym),
    preferredSideBySym: Object.fromEntries(combined.map((x) => [x.sym, x.preferredSide])),
    forcedBucketBySym: Object.fromEntries(combined.filter((x) => x.forcedBucket).map((x) => [x.sym, x.forcedBucket])),
    syntheticCoinsBySym: Object.fromEntries(extPool.map((x) => [x.sym, x.syntheticCoin])),
    skippedDiagnostics
  };
}

function selectAltRootShortlist(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set = null) {
  return selectBidirectionalShortlistWithDiagnostics(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set, []).symbols;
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

  const cbBuy = Math.max(0, Math.min(bar.volume, bar.takerBuyVol || (bar.volume * 0.5)));
  const cbSell = Math.max(1e-9, bar.volume - cbBuy);
  const closedBarTakerLong = Number((cbBuy / cbSell).toFixed(2));
  const closedBarTakerShort = cbBuy > 0 ? Number((cbSell / cbBuy).toFixed(2)) : 1.4;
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
function classifyAndRouteStrategy({
  side, curPrice, barInfo, accum, oiEff, oi5m, oiTr4h, oiAvailable, lsr5, rsi5,
  isFreshLtb, closedEngineConfirmed, trapAudit, forcedBucket, panelRank, hft,
  expBtc, expBtc1h, fundingRate, macroPermission, liqSnap
}) {
  const isLong = side === 'LONG';
  const effRange = Math.max(accum.maxRng || 0, barInfo.chartRangeLvl || 2);
  const macroRange = Number(accum.macroRange || Math.max(accum.r1h || 0, accum.r4h || 0, accum.r1d || 0));
  const distBaseAtr = barInfo.atr14 > 0
    ? Number(Math.max(0, isLong ? (curPrice - barInfo.boxLow12) / barInfo.atr14 : (barInfo.boxHigh12 - curPrice) / barInfo.atr14).toFixed(2))
    : 99;
  const boxWidth = Math.max(1e-9, barInfo.boxHigh12 - barInfo.boxLow12);
  const boxPosFrac = Number(Math.max(0, Math.min(1, (curPrice - barInfo.boxLow12) / boxWidth)).toFixed(3));
  const span24Atr = barInfo.atr14 > 0 ? (barInfo.res24 - barInfo.sup24) / barInfo.atr14 : 0;
  const higherLowStruct = isLong
    ? (barInfo.shelfLow6 > barInfo.sup24 * 1.008 && span24Atr >= 4.5)
    : (barInfo.shelfHigh6 < barInfo.res24 * 0.992 && span24Atr >= 4.5);
  const trendAligned = isLong
    ? (barInfo.ema21 > barInfo.ema50 * 1.0005 && curPrice >= barInfo.ema21 * 0.996)
    : (barInfo.ema21 < barInfo.ema50 * 0.9995 && curPrice <= barInfo.ema21 * 1.004);
  const touchingEma21Pullback = isLong
    ? (barInfo.closedBar.low <= barInfo.ema21 * 1.011 && barInfo.closedBar.close >= barInfo.ema21 * 0.997)
    : (barInfo.closedBar.high >= barInfo.ema21 * 0.989 && barInfo.closedBar.close <= barInfo.ema21 * 1.003);
  const sweepDetected = isLong
    ? (barInfo.closedBar.low < barInfo.boxLow12 * 0.9995 && barInfo.closedBar.close > barInfo.boxLow12)
    : (barInfo.closedBar.high > barInfo.boxHigh12 * 1.0005 && barInfo.closedBar.close < barInfo.boxHigh12);
  const boxBreakDetected = isLong
    ? (Math.max(accum.r15 || 0, accum.r1h || 0) >= 3 && barInfo.closedBar.close > barInfo.boxHigh12)
    : (Math.max(accum.r15 || 0, accum.r1h || 0) >= 3 && barInfo.closedBar.close < barInfo.boxLow12);
  const candleDirOk = isLong
    ? Boolean(barInfo.closedBarBull || barInfo.lowerWickPct >= 28 || barInfo.closedBarTakerLong >= 1.02)
    : Boolean(barInfo.closedBarBear || barInfo.upperWickPct >= 28 || barInfo.closedBarTakerShort >= 1.02);
  const f1CopyEligible = Number(panelRank || 99) <= 35 && Number(hft?.trMin1 || 0) >= 750;
  const lsrOk = Boolean(lsrAvailable) && (isLong ? Number(lsr5) <= 2.15 : Number(lsr5) >= 0.55);
  const fundingAvailable = fundingRate !== null && fundingRate !== undefined && Number.isFinite(Number(fundingRate));
  const fundingOk = fundingAvailable && (isLong ? Number(fundingRate) < 0.00045 : Number(fundingRate) > -0.00045);
  const oiOk = Boolean(oiAvailable) && (isLong
    ? (Number(oiEff) >= 0.15 || Number(oiTr4h) >= 8)
    : (Number(oiEff) <= -0.15 || Number(oiTr4h) <= -6));
  const expBtcOk = isLong
    ? (Number(expBtc) > 0 || Number(expBtc1h) > 0)
    : (Number(expBtc) < 0 || Number(expBtc1h) < 0);
  const absorptionOk = isLong
    ? (sweepDetected || isFreshLtb || barInfo.lowerWickPct >= 42 || (barInfo.closedBarBull && barInfo.closedBarTakerLong >= 1.0))
    : (sweepDetected || isFreshLtb || barInfo.upperWickPct >= 42 || (barInfo.closedBarBear && barInfo.closedBarTakerShort >= 1.0));
  const macroOk = Boolean(macroPermission && macroRange >= 3 && macroRange <= 5);
  const rootPillars = [
    { id: 'OI', ok: oiOk, detail: 'OI 5m ' + Number(oiEff || 0).toFixed(2) + ' · 4h ' + Number(oiTr4h || 0).toFixed(1) },
    { id: 'LSR', ok: lsrOk, detail: 'LSR ' + Number(lsr5 || 0).toFixed(2) },
    { id: 'LIQ_FUNDING', ok: fundingOk, detail: 'Funding ' + (fundingAvailable ? (Number(fundingRate) * 100).toFixed(3) + '%' : 'indisponível') },
    { id: 'EXP_BTC', ok: expBtcOk, detail: 'EXP BTC 5m ' + Number(expBtc || 0).toFixed(2) + ' · 1h ' + Number(expBtc1h || 0).toFixed(2) },
    { id: 'ABSORPTION', ok: absorptionOk, detail: 'Sweep/Wick ' + (isLong ? barInfo.lowerWickPct : barInfo.upperWickPct) + '% · Taker ' + (isLong ? barInfo.closedBarTakerLong : barInfo.closedBarTakerShort).toFixed(2) }
  ];
  const rootFivePillarsApproved = rootPillars.every((p) => p.ok);
  let strategyKey = forcedBucket || 'E1';
  if (!forcedBucket) {
    if (f1CopyEligible && higherLowStruct && (boxBreakDetected || isFreshLtb)) strategyKey = 'E3';
    else if (f1CopyEligible && trendAligned && touchingEma21Pullback) strategyKey = 'E2';
    else strategyKey = 'E1';
  }

  let approved = false, routeVeto = null, triggerDetail = '';
  let isRootEntry = false;
  if (strategyKey === 'E1') {
    const nearBase = distBaseAtr <= 1.15 && (
      (isLong ? boxPosFrac <= 0.35 : boxPosFrac >= 0.65) ||
      (boxBreakDetected && boxPosFrac >= 0 && boxPosFrac <= 1.20)
    ) && Math.abs(Number(barInfo.distEma29Pct) || 0) <= 3.3;
    const rootRsiOk = isLong ? (rsi5 >= 34 && rsi5 <= 58) : (rsi5 >= 42 && rsi5 <= 66);
    const rootCause = sweepDetected || isFreshLtb || boxBreakDetected;
    isRootEntry = Boolean(macroOk && nearBase && rootRsiOk && rootCause && rootFivePillarsApproved);
    if (!macroOk) routeVeto = 'E1_sem_acumulacao_macro_R3_R5_1H_4H_1D';
    else if (!nearBase) routeVeto = 'E1_nao_esta_na_raiz(' + distBaseAtr + 'ATR_box_' + boxPosFrac + ')';
    else if (!rootRsiOk) routeVeto = 'E1_RSI_fora_da_zona_de_descanso(' + rsi5 + ')';
    else if (!rootCause) routeVeto = 'E1_sem_Spring_Sweep_Reclaim_ou_LTBBreak';
    else if (!rootFivePillarsApproved) routeVeto = 'E1_pilar_essencial_' + rootPillars.find((p) => !p.ok).id;
    else {
      approved = true;
      triggerDetail = 'E1 RAIZ · Macro ' + accum.label + ' · Base ' + distBaseAtr + ' ATR · 5 pilares';
    }
  } else if (strategyKey === 'E2') {
    const rsiOk = isLong ? (rsi5 >= 42 && rsi5 <= 62) : (rsi5 >= 38 && rsi5 <= 58);
    const oiContinuation = isLong ? (Number(oi5m) >= 5.5 && Number(oiTr4h) >= 15) : (Number(oi5m) <= -5.5 && Number(oiTr4h) <= -15);
    const takerResumed = isLong ? barInfo.closedBarTakerLong >= 1.05 : barInfo.closedBarTakerShort >= 1.05;
    if (!f1CopyEligible) routeVeto = 'E2_fora_F1_Copy_top35_ou_750_trades_min';
    else if (!macroOk) routeVeto = 'E2_sem_permissao_macro_1H_4H_1D';
    else if (!trendAligned || !touchingEma21Pullback) routeVeto = 'E2_sem_pullback_limpo_EMA21';
    else if (!rsiOk) routeVeto = 'E2_RSI_fora_42_62';
    else if (!oiContinuation) routeVeto = 'E2_OI_5m_ou_4h_sem_confirmacao';
    else if (!takerResumed || !expBtcOk || !lsrOk || !fundingOk) routeVeto = 'E2_fluxo_taker_EXP_BTC_LSR_ou_funding_fraco';
    else {
      approved = true;
      triggerDetail = 'E2 RELOAD EMA21 · OI5m ' + Number(oi5m).toFixed(1) + ' · OI4h ' + Number(oiTr4h).toFixed(1);
    }
  } else {
    const range15h = Math.max(Number(accum.r15 || 0), Number(accum.r1h || 0));
    const rsiOk = isLong ? (rsi5 >= 38 && rsi5 <= 62) : (rsi5 >= 38 && rsi5 <= 62);
    const oiContinuation = isLong ? (Number(oi5m) >= 5.5 && Number(oiTr4h) >= 25) : (Number(oi5m) <= -5.5 && Number(oiTr4h) <= -25);
    const freshBreak = boxBreakDetected || isFreshLtb;
    const hftConfirmed = Number(hft?.tpsRatio || 0) >= 1.20 || Number(hft?.trMin1 || 0) >= 750;
    if (!f1CopyEligible) routeVeto = 'E3_fora_F1_Copy_top35_ou_750_trades_min';
    else if (!macroOk || range15h < 3 || range15h > 5) routeVeto = 'E3_sem_nova_caixa_R3_R5_15m_1h';
    else if (!higherLowStruct) routeVeto = 'E3_sem_fundo_mais_alto_confirmado';
    else if (!freshBreak) routeVeto = 'E3_aguardando_LTB_ou_rompimento_da_nova_caixa';
    else if (!oiContinuation) routeVeto = 'E3_OI_5m_ou_4h_sem_confirmacao';
    else if (!hftConfirmed || !expBtcOk || !lsrOk || !fundingOk || !rsiOk) routeVeto = 'E3_HFT_EXP_BTC_LSR_funding_ou_RSI_sem_confirmacao';
    else {
      approved = true;
      triggerDetail = 'E3 SEGUNDA PERNADA · Nova caixa R' + range15h + ' · OI4h ' + Number(oiTr4h).toFixed(1) + ' · LTB/HFT';
    }
  }

  return {
    strategyKey,
    strategyBucketId: strategyKey === 'E1' ? 'E1_WAVE_START' : (strategyKey === 'E2' ? 'E2_PULLBACK' : 'E3_NEW_OPPORTUNITY'),
    strategyTitle: STRATEGY_LABELS[strategyKey],
    approved,
    routeVeto,
    triggerDetail,
    distBaseAtr,
    boxPosFrac,
    macroRange,
    macroOk,
    isRootEntry,
    rootFivePillarsApproved,
    rootPillars,
    f1CopyEligible,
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

function assignDynamicSubBotTag(side, strategyKey, trapType, isDecoupledG5, freshLtb, accum) {
  if (side === 'LONG' && isDecoupledG5) return 'G5';
  if (side === 'SHORT') return trapType === 'LONG_TRAP' ? 'G8' : 'G4';
  if (strategyKey === 'E2') return 'G2';
  if (strategyKey === 'E3') return freshLtb ? 'G8' : 'G7';
  if (trapType === 'SHORT_TRAP' || accum.maxRng >= 4) return 'G6';
  return 'G1';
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
    const o = Object.assign(b, (s && typeof s === 'object') ? s : {});
    if (!Array.isArray(o.weights) || o.weights.length !== FEATURE_NAMES.length) o.weights = b.weights.slice();
    return o;
  };
  return {
    version: VERSION,
    featureNames: FEATURE_NAMES,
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
  if (side === 'LONG' && brain16d?.isRealTrainedModel && Array.isArray(vec16) && vec16.length === 16) {
    const spec = brain16d?.modelsByStrategy?.[strategyKey];
    const head = (spec?.isDedicated && Array.isArray(spec?.winModel?.weights) && spec.winModel.weights.length === 16)
      ? spec.winModel
      : brain16d.winModel;
    if (head && Array.isArray(head.weights) && head.weights.length === 16) {
      let z16 = Number(head.bias) || 0;
      for (let j = 0; j < 16; j++) z16 += (Number(vec16[j]) || 0) * (Number(head.weights[j]) || 0);
      return Math.round((1 / (1 + Math.exp(-clamp(z16, -8, 8)))) * 100);
    }
  }
  const b = side === 'SHORT' ? mlModel.short : mlModel.long;
  let z = Number(b.bias) || 0;
  for (let i = 0; i < FEATURE_NAMES.length; i++) z += (Number(vec8[i]) || 0) * (Number(b.weights[i]) || 0);
  return Math.round((1 / (1 + Math.exp(-clamp(z, -6, 6)))) * 100);
}

function appendDecisionToBlackBox(tgState, entry) {
  if (!tgState || !entry || !entry.symbol) return false;
  tgState.decisionLog = Array.isArray(tgState.decisionLog) ? tgState.decisionLog : [];
  const dedupeKey = `${entry.symbol}:${entry.stage}:${entry.verdict}:${entry.reason || ''}`;
  const prevTs = DECISION_DEDUPE_MAP.get(dedupeKey) || 0;
  const now = Date.now();
  if (entry.verdict !== 'APPROVED_OPENED' && (now - prevTs) < 720000) return false;
  DECISION_DEDUPE_MAP.set(dedupeKey, now);
  if (DECISION_DEDUPE_MAP.size > 400) DECISION_DEDUPE_MAP.delete(DECISION_DEDUPE_MAP.keys().next().value);

  tgState.decisionLog.unshift(Object.assign({ ts: now, iso: new Date(now).toISOString() }, entry));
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

  const learned = extras.learnedProfile;
  const learnedStats = learned?.stats || {};
  const learnedTf = ['5m', '15m', '1h'].includes(String(learned?.bestTf || '')) ? String(learned.bestTf) : '';
  const learnedIsFresh = Number(learned?.expiresAt || 0) > Date.now() || (Number(learned?.learnedAt || 0) > 0 && Date.now() - Number(learned.learnedAt) < 18 * 60 * 60 * 1000);
  const learnedIsReliable = learned?.status === 'APPROVED' || learned?.status === 'APPROVED_A_PLUS';
  const learnedHasEvidence = Number(learnedStats.totalExec || 0) >= 20 &&
    Number(learnedStats.oosNetPct || 0) > 0 &&
    Number(learnedStats.profitFactor || 0) >= 1.30 &&
    Number(learnedStats.expectancyPct || 0) >= 0.28;
  // A estratégia usa 5m/15m apenas para o gatilho; 1h/4h/1D autorizam a onda e conduzem a posição.
  const profileTimeframe = learnedTf || null;
  const tf = learnedTf === '5m' ? '5m' : (learnedIsFresh && learnedIsReliable && learnedHasEvidence ? '15m' : (cfg.engineTf === '5m' ? '5m' : '15m'));
  const btcCandlesForTf = tf === cfg.engineTf ? btcCandlesTf : await fetchKlinesResilient('BTCUSDT', tf, cfg.engineCandlesLimit);
  const candlesTf = await fetchKlinesResilient(sym, tf, cfg.engineCandlesLimit);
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

  const eng = loadRealEngineInVm();
  const mode = cfg.sideMode === 'LONG_ONLY' ? 'IGNITION_LONG' : 'IGNITION_BOTH';
  let opt = null, closedLive = null;
  if (eng) {
    try {
      opt = eng.runFullOptimization({
        symbol: sym,
        tf,
        mode,
        candles: candlesTf,
        btcCandles: btcCandlesForTf,
        eassetsSnapshot: coinObj,
        config: {
          leverage: cfg.adaptiveLeverageEnabled ? 6 : cfg.leverage,
          stopMode: 'STRUCTURAL',
          beTriggerPct: prelimBeSpot,
          totalCostPct: ROUNDTRIP_COST_PCT
        },
        autoRefinePerCoin: false
      });
      if (opt?.best && Array.isArray(opt.features) && opt.features.length >= 2 && typeof eng.evaluateLiveStatus === 'function') {
        const closedFeats = opt.features.slice(0, -1);
        closedLive = eng.evaluateLiveStatus(opt.best, closedFeats, {
          symbol: sym, tf, mode, btcCandles: btcCandlesForTf, eassetsSnapshot: coinObj,
          config: { leverage: 6, stopMode: 'STRUCTURAL', beTriggerPct: prelimBeSpot }
        });
      }
    } catch (err) {
      log('ENG-WARN', `${sym}: ${err.message}`);
    }
  }

  const best = opt?.best || null;
  const feats = Array.isArray(opt?.features) ? opt.features : [];
  const fClosed = feats.length >= 2 ? feats[feats.length - 2] : (feats[0] || null);
  const stats = best?.stats || { totalExec: 0, winRate: 50, netReturnPct: 0, oosNetPct: 0 };

  const prelimVec8 = buildFeatureVec8FromEngine(prelimSide, coinObj, stats);
  const prelimMlProb = predictStrategySpecialistMlProb(mlModel, prelimSide, prelimVec8, fClosed?.vec16, extras.brain16d, extras.forcedBucket || 'E1');

  let trapAudit = null;
  if (TRAP_ENGINE_MOD?.evaluateBidirectionalTrapOpportunity) {
    trapAudit = TRAP_ENGINE_MOD.evaluateBidirectionalTrapOpportunity({
      symbol: sym,
      tf,
      sideMode: cfg.sideMode,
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

  const side = trapAudit?.side || (closedLive?.livePlan?.side === 'SHORT' ? 'SHORT' : prelimSide);
  const accum = extractMtfAccumulation(coinObj);
  const hft = getEffectiveHftMetrics(coinObj);
  const oiEff = getEffectiveOiTrend(coinObj);
  const oi5Raw = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, null);
  const oi4hRaw = numScalar(coinObj?.['oi_trend:4h'], null);
  const oiTr4h = oi4hRaw === null ? 0 : oi4hRaw;
  const oiAvailable = oi5Raw !== null || oi4hRaw !== null;
  const lsrRaw = numScalar(coinObj?.['lsr:5m'] ?? coinObj?.lsr, null);
  const lsrAvailable = lsrRaw !== null && Number.isFinite(lsrRaw) && lsrRaw > 0;
  const lsrVal = lsrAvailable ? lsrRaw : 1.25;
  const eb5 = numScalar(coinObj?.['exp_btc:5m'], 0) || 0;
  const eb1h = numScalar(coinObj?.['exp_btc:1h'], eb5) || 0;
  const expBtc1h = eb1h;
  const rsi5Val = numScalar(coinObj?.['rsi:5m'] ?? coinObj?.rsi, 50) || 50;
  const fundingRaw = liqSnap?.fundingRate !== null && liqSnap?.fundingRate !== undefined && Number.isFinite(Number(liqSnap.fundingRate))
    ? Number(liqSnap.fundingRate)
    : numScalar(coinObj?.funding_rate ?? coinObj?.fundingRate, null);
  const fundingRate = fundingRaw === null ? null : Number(fundingRaw);
  const isFreshLtbSide = side === 'LONG' ? freshLtb.freshBreakLong : freshLtb.freshBreakShort;
  const closedEngineConfirmed = Boolean(closedLive?.directTrigger && closedLive?.livePlan?.side === side);
  const btcSupportsSide = side === 'LONG'
    ? (!btcRegime?.inAnyReset || eb5 > 0 || eb1h >= 1.5)
    : (!btcRegime?.inAnyReset || eb5 < 0 || eb1h <= -1.5);
  const macroPermission = Boolean(btcSupportsSide);

  // Roteador oficial: macro autoriza; 5m/15m apenas disparam a entrada.
  const route = classifyAndRouteStrategy({
    side,
    curPrice,
    barInfo,
    accum,
    oiEff,
    oi5m: oi5Raw,
    oiTr4h,
    oiAvailable,
    lsr5: lsrVal,
    rsi5: rsi5Val,
    isFreshLtb: isFreshLtbSide,
    closedEngineConfirmed,
    trapAudit,
    forcedBucket: extras.forcedBucket || null,
    panelRank: coinObj?.__panelRank,
    hft,
    expBtc: eb5,
    expBtc1h,
    fundingRate,
    macroPermission,
    liqSnap
  });

  const vec8 = buildFeatureVec8FromEngine(side, coinObj, stats);
  const mlProb = predictStrategySpecialistMlProb(mlModel, side, vec8, fClosed?.vec16, extras.brain16d, route.strategyKey);

  let riskPlan = trapAudit?.plan || null;
  if (!riskPlan && ADAPTIVE_RISK_MOD?.computePersonalizedTradePlan) {
    riskPlan = ADAPTIVE_RISK_MOD.computePersonalizedTradePlan({
      symbol: sym,
      side,
      tf,
      entryPrice: curPrice,
      rawStopPrice: closedLive?.livePlan?.stop,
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
      score: trapAudit?.score || 72,
      mlProb,
      capitalUsd: cfg.capitalUsd,
      riskPerTradePct: cfg.riskPerTradePct,
      userMaxLev: cfg.leverage,
      beTriggerInput: cfg.beTriggerRoePct,
      partialTriggerRoePct: cfg.partialTriggerRoePct
    });
  }

  const isDecoupledG5 = Boolean(riskPlan?.immuneToBtcReset);
  const subBotId = assignDynamicSubBotTag(side, route.strategyKey, trapAudit?.trapType, isDecoupledG5, isFreshLtbSide, accum);

  const botEnabledByUser = cfg.enabledBots?.[subBotId] !== false;
  const botAllowedByRegime = side === 'SHORT' || isDecoupledG5 || !btcRegime?.bots ||
    (btcRegime.bots.find((b) => b.id === subBotId)?.allowed !== false);

  const isOppositeTrap = Boolean(trapAudit?.approved && trapAudit?.trapType && trapAudit.trapType !== 'NONE');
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

  const isStretchedFromEma29 = side === 'LONG'
    ? barInfo.distEma29Pct > cfg.maxDistEma29Pct
    : barInfo.distEma29Pct < -cfg.maxDistEma29Pct;

  const trapPillarsApproved = Boolean(trapAudit ? trapAudit.approved : closedEngineConfirmed);
  const effectiveTriggerApproved = Boolean(route.approved && (
    (route.isRootEntry && route.rootFivePillarsApproved) ||
    (!route.isRootEntry && (trapPillarsApproved || closedEngineConfirmed ||
      (stats.totalExec >= cfg.minBacktestTrades && stats.oosNetPct > 0)))
  ));

  const baseScore = Math.max(
    Number(trapAudit?.score || 0),
    Number(closedLive?.scoreLong || 0),
    route.approved ? 68 : 0
  ) || 62;
  const finalScore = clamp(
    Math.round(
      baseScore +
      (closedEngineConfirmed ? 5 : 0) +
      (isFreshLtbSide ? 4 : 0) +
      (route.approved && stats.oosNetPct >= 10 ? 5 : 0)
    ),
    15,
    99
  );

  // A raiz E1 não exige histórico de tendência OOS na própria moeda; a permissão vem da causa macro e dos cinco pilares.
  const oosApproved = route.isRootEntry || !cfg.requireOosPositive ||
    (stats.totalExec >= cfg.minBacktestTrades && Number(stats.oosNetPct) > 0);

  const mlSamplesReady = Boolean(extras.brain16d?.isRealTrainedModel || (mlModel[side === 'SHORT' ? 'short' : 'long']?.samples >= 5));
  const mlApproved = route.isRootEntry || !cfg.mlEnabled || !mlSamplesReady || mlProb >= cfg.mlMinProb;

  let veto = null;
  if (!botEnabledByUser) veto = `bot_${subBotId}_desligado_desk`;
  else if (!botAllowedByRegime) veto = `btc_reset_bloqueou_${subBotId}_correlacionada`;
  else if (!reentryGate.allowed) veto = reentryGate.reason;
  else if (isStretchedFromEma29 && !isOppositeTrap) veto = `veto_esticada_ema29(${fmtSigned(barInfo.distEma29Pct, 2)}%>${cfg.maxDistEma29Pct}%)`;
  else if (!route.approved) veto = route.routeVeto || `veto_${route.strategyKey}`;
  else if (!effectiveTriggerApproved) veto = `veto_5pilares(${trapAudit?.vetoReason || 'sem_confirmacao_estrategia'})`;
  else if (riskPlan && !riskPlan.feasible) veto = riskPlan.vetoReason || 'risco_inviavel';
  else if (!riskPlan || Number(riskPlan.netRR) < 1.25) veto = `corredor_livre_inferior_1_25R(${riskPlan?.netRR ?? 'indisponivel'})`;
  else if (!oosApproved) veto = `oos_negativo(${stats.oosNetPct.toFixed(1)}%/${stats.totalExec}t)`;
  else {
    const reqSc = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
    if (!route.isRootEntry && finalScore < reqSc) veto = `score(${finalScore}<${reqSc})`;
    else if (!mlApproved) veto = `ml_${route.strategyKey}_veto(${mlProb}%<${cfg.mlMinProb}%)`;
  }

  const effLev = cfg.adaptiveLeverageEnabled
    ? clamp(Number(riskPlan?.leverage) || 5, 2, cfg.leverage)
    : cfg.leverage;
  const entry = curPrice;
  const stop = Number(riskPlan?.stop) || (side === 'LONG' ? entry * 0.982 : entry * 1.018);
  const stopDistPct = Number((((Math.abs(entry - stop) / entry) * 100)).toFixed(2));

  // Escada Surf oficial: +35% ROE trava BE; +75% ROE realiza 25%; +150% ROE realiza mais 25%.
  // Os 50% finais permanecem livres para a condução fractal 15m/1h.
  const beTriggerSpotPct = Number((cfg.beTriggerRoePct / effLev + ROUNDTRIP_COST_PCT).toFixed(3));
  const beTriggerRoePct = Number(((beTriggerSpotPct - ROUNDTRIP_COST_PCT) * effLev).toFixed(1));
  const beTriggerPrice = side === 'LONG' ? entry * (1 + beTriggerSpotPct / 100) : entry * (1 - beTriggerSpotPct / 100);
  const beLockStopPrice = side === 'LONG' ? entry * (1 + BE_LOCK_OFFSET) : entry * (1 - BE_LOCK_OFFSET);
  const partial1SpotPct = Number((75 / effLev + ROUNDTRIP_COST_PCT).toFixed(3));
  const partial2SpotPct = Number((150 / effLev + ROUNDTRIP_COST_PCT).toFixed(3));
  const partial1Price = side === 'LONG' ? entry * (1 + partial1SpotPct / 100) : entry * (1 - partial1SpotPct / 100);
  const partial2Price = side === 'LONG' ? entry * (1 + partial2SpotPct / 100) : entry * (1 - partial2SpotPct / 100);
  const liq1 = partial1Price;
  const liq2 = partial2Price;
  const target = Number(riskPlan?.target) || (side === 'LONG' ? entry + Math.abs(entry - stop) * 8.0 : entry - Math.abs(entry - stop) * 8.0);

  const pList = Array.isArray(trapAudit?.pillars) ? trapAudit.pillars : [];
  const agents12 = [
    { id: 'A1', name: `REGIME ${subBotId}`, vote: (botAllowedByRegime && botEnabledByUser) ? 'OK' : 'VETO', detail: `${btcRegime.label} (${subBotId}${isDecoupledG5 ? '·Imune' : ''})` },
    { id: 'A2', name: 'P1 MAIORIA PRESA', vote: pList[0]?.ok !== false ? 'OK' : 'VETO', detail: pList[0]?.detail || `LSR ${lsrVal.toFixed(2)}` },
    { id: 'A3', name: 'P2 FLUXO OI REAL', vote: pList[1]?.ok !== false ? 'OK' : 'VETO', detail: pList[1]?.detail || `OI ${fmtSigned(oiEff, 2)}` },
    { id: 'A4', name: `ROTA ${route.strategyKey}`, vote: route.approved ? 'OK' : 'VETO', detail: route.approved ? route.triggerDetail : (route.routeVeto || route.strategyTitle) },
    { id: 'A5', name: 'P4 FORÇA VS BTC', vote: pList[3]?.ok !== false ? 'OK' : 'VETO', detail: pList[3]?.detail || `5m ${fmtSigned(eb5, 1)}` },
    { id: 'A6', name: 'P5 CORREDOR BOOK', vote: pList[4]?.ok !== false ? 'OK' : 'VETO', detail: pList[4]?.detail || 'Book OK' },
    { id: 'A7', name: 'ALAV. PERSONALIZADA', vote: isStretchedFromEma29 ? 'VETO' : 'OK', detail: `${effLev}x (Base ${route.distBaseAtr} ATR · EMA29 ${fmtSigned(barInfo.distEma29Pct, 2, '%')})` },
    { id: 'A8', name: 'TRAVA 0x0 1M', vote: 'OK', detail: `+${beTriggerSpotPct.toFixed(2)}% Spot (+${beTriggerRoePct}% ROE)` },
    { id: 'A9', name: 'VELOCIDADE HFT', vote: (route.strategyKey === 'E1' || hft.tpsRatio >= 1.05 || hft.trMin1 >= 350) ? 'OK' : 'WAIT', detail: `${hft.trMin1}/m (${hft.tpsRatio}x)` },
    { id: 'A10', name: 'QUARENTENA ONDA', vote: reentryGate.allowed ? 'OK' : 'VETO', detail: reentryGate.mode },
    { id: 'A11', name: 'LTB FRESCA (≤2V)', vote: 'OK', detail: isFreshLtbSide ? '↑ Rompeu Agora (≤2v)' : `Opcional (${route.strategyKey})` },
    { id: 'A12', name: `ML ${route.strategyKey} 16D`, vote: (!veto || !veto.startsWith('ml_')) && oosApproved ? 'OK' : 'VETO', detail: `Sc ${finalScore} · ML-${route.strategyKey} ${mlProb}%` }
  ];

  const stratDisplay = `${route.strategyTitle}${alphaInfo.isAlpha ? ` · ${alphaInfo.badge}` : ''} (R${route.effRange})`;
  const radarEntry = {
    symbol: sym,
    price: curPrice,
    tf,
    profileTimeframe,
    surfPresetVersion: 1,
    partial1Pct: 25,
    partial2Pct: 25,
    side,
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
      f1CopyEligible: Boolean(route.f1CopyEligible),
      rootFivePillars: route.rootPillars || [],
      lsrAvailable,
      oiAvailable,
      fundingAvailable,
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
      isStretchedFromEma29: Boolean(isStretchedFromEma29),
      reentryAllowed: Boolean(reentryGate.allowed),
      reentryReason: reentryGate.reason || null
    },
    plan: { entry, stop, liq1, liq2, target, stopDistPct, approxLiqPrice: riskPlan?.approxLiqPrice || null },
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
      subBotId,
      immuneToBtcReset: isDecoupledG5,
      decouplingReason: riskPlan?.decouplingReason || '',
      trapType: radarEntry.trapType,
      tier: riskPlan?.tier || 'MIDCAP_MOMENTUM',
      tf,
      profileTimeframe,
      surfPresetVersion: 1,
      partial1Pct: 25,
      partial2Pct: 25,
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
      reentryMode: reentryGate.mode,
      strategyName: stratDisplay,
      stats: radarEntry.stats,
      vec8,
      vec16: Array.isArray(fClosed?.vec16) ? fClosed.vec16 : null
    }
  };
}

/* =========================================================================
 * 9. GESTÃO DE POSIÇÕES ABERTAS: ESCUDO DINÂMICO G5 + 0x0 PELO HIGH/LOW 1M
 * ========================================================================= */
function calcCombinedRoe(w, exitPx, cfg) {
  const lev = Math.max(1, Number(w.leverage || cfg.leverage));
  const rawRemPct = w.side === 'SHORT'
    ? ((w.entry - exitPx) / w.entry) * 100
    : ((exitPx - w.entry) / w.entry) * 100;
  const remRoePct = (rawRemPct - ROUNDTRIP_COST_PCT) * lev;
  const remWeight = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 1.0;
  const totalRoePct = Number(w.realizedRoePct || 0) + (remWeight * remRoePct);
  return { totalRoePct, totalNetPct: totalRoePct / lev };
}

function trainMlFromClosedTrade(mlModel, tradeRec) {
  if (!mlModel || !tradeRec || !Array.isArray(tradeRec.vec8) || tradeRec.vec8.length !== FEATURE_NAMES.length) return null;
  const b = mlModel[tradeRec.side === 'SHORT' ? 'short' : 'long'];
  const roe = Number(tradeRec.roePct) || 0;
  const mfe = Number(tradeRec.mfePct) || 0;
  let outcome = 'BE_SCRATCH', y = null, lr = 0.08;

  if (roe >= 22 || mfe >= 5.0) { outcome = 'MEGA_WIN'; y = 1.0; lr = 0.13; b.wins++; b.megaWins++; b.lossStreak = 0; }
  else if (roe >= 3.0) { outcome = 'WIN'; y = 1.0; lr = 0.09; b.wins++; b.lossStreak = 0; }
  else if (roe <= -3.5) { outcome = 'LOSS_TRAP'; y = 0.0; lr = 0.11; b.losses++; b.lossStreak = (b.lossStreak || 0) + 1; }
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
    id: `TG_${sym}_${w.openedSec || nowSec}`,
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
    telegramMessageId: w.telegramMessageId || null,
    signalCycle: w.signalCycle ?? null,
    signalScore: w.signalScore ?? null,
    signalScoreThreshold: w.signalScoreThreshold ?? null,
    signalMlProb: w.mlProb ?? null,
    signalStats: w.signalStats || null,
    signalMetrics: w.signalMetrics || null,
    signalAudit: w.signalAudit || null,
    leverage: Number(w.leverage || cfg.leverage),
    entry: w.entry,
    exit: exitPx,
    stop: w.stop,
    partialTaken: Boolean(w.partialTaken),
    partialStage: Number(w.partialStage) || 0,
    surfStage: Number(w.surfStage) || 0,
    surfPresetVersion: Number(w.surfPresetVersion) || 0,
    profileTimeframe: w.profileTimeframe || null,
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
  rec.mlOutcome = trainMlFromClosedTrade(tgState.mlModel, rec) || 'N/A';

  tgState.lastTradeBySym = (tgState.lastTradeBySym && typeof tgState.lastTradeBySym === 'object') ? tgState.lastTradeBySym : {};
  tgState.lastTradeBySym[sym] = {
    side: w.side,
    roePct: rec.roePct,
    beLocked: rec.beLocked,
    reason,
    closedSec: nowSec
  };

  tgState.secondChanceBySym = (tgState.secondChanceBySym && typeof tgState.secondChanceBySym === 'object') ? tgState.secondChanceBySym : {};
  if (rec.mlOutcome === 'BE_SCRATCH' && rec.beLocked) {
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

async function processManualCommandIfAny(cfg, stdCoins, tgState) {
  const cmd = cfg.manualCommand;
  if (!cmd || !cmd.id || cmd.id === tgState.lastCommandId) return false;
  tgState.lastCommandId = cmd.id;
  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    for (const [sym, w] of Object.entries(tgState.watching)) {
      recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
      delete tgState.watching[sym];
    }
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    return true;
  }
  return false;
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
      `🚀 <b>E1</b> Raiz (Top 35 + Scanner Futures) · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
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
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('bot_decision_log', 'GET')
  ]);
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
    lastTradeBySym: (s?.lastTradeBySym && typeof s.lastTradeBySym === 'object') ? s.lastTradeBySym : {},
    decisionLog: Array.isArray(prevLog?.items) ? prevLog.items : [],
    signalDiagnostics: s?.signalDiagnostics && typeof s.signalDiagnostics === 'object' ? s.signalDiagnostics : null,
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, learnedProfilesNode] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    fbReq('learned_profiles', 'GET')
  ]);

  const cfg = mergeRuntimeConfig(cloudCfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  const externalRoots = await fetchExternalFuturesRootCandidates(new Set(Object.keys(stdCoins)), tgState.watching, cfg);
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set, externalRoots
  );
  const candidates = shortlistPack.symbols;

  let logDirty = false;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState);
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const sym of candidates) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: shortlistPack.preferredSideBySym[sym],
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      learnedProfile: learnedProfilesNode?.[sym] || learnedProfilesNode?.[String(sym).toUpperCase()] || null
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${nowSec}`;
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
      side: candidate.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento' });
      if (cfg.paused && appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    const openList = Object.values(tgState.watching);
    let capBlockReason = null;
    if (openList.length >= cfg.maxOpenPositions) capBlockReason = `limite_total_abertas(${openList.length}/${cfg.maxOpenPositions})`;
    else if (sig.side === 'LONG' && openList.filter((x) => x.side === 'LONG').length >= cfg.maxOpenLong) capBlockReason = `limite_vagas_long(${cfg.maxOpenLong})`;
    else if (sig.side === 'SHORT' && openList.filter((x) => x.side === 'SHORT').length >= cfg.maxOpenShort) capBlockReason = `limite_vagas_short(${cfg.maxOpenShort})`;

    if (capBlockReason) {
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: sig.tf, strategyKey: sig.strategyKey, subBotId: sig.subBotId, stage: 'EXECUTION',
        side: sig.side, score: sig.score, mlProb: sig.mlProb, verdict: 'SKIPPED', reason: capBlockReason
      })) logDirty = true;
      continue;
    }

    sig.signalId = signalId;
    tgState.watching[sym] = {
      signalId,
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
      surfPresetVersion: Number(sig.surfPresetVersion) || 1,
      surfStage: 0,
      partialStage: 0,
      partial1Pct: 25,
      partial2Pct: 25,
      targetTouched: false,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: sig.strategyName,
      leverage: sig.leverage,
      entry: sig.entry,
      stop: sig.stop,
      stopUpdatedAtSec: nowSec,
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
      openedSec: nowSec,
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
      symbol: sym,
      tf: sig.tf,
      strategyKey: sig.strategyKey,
      subBotId: sig.subBotId,
      stage: 'EXECUTION',
      side: sig.side,
      leverage: sig.leverage,
      trapType: sig.trapType,
      score: sig.score,
      mlProb: sig.mlProb,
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
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        `🔒 Escudo: +35% ROE · 0x0: <code>${fmtPrice(sig.beTriggerPrice)}</code> (+${sig.beTriggerSpotPct}% Spot) · sem parcial`,
        `💰 Escada: 25% em +75% ROE (<code>${fmtPrice(sig.liq1)}</code>) · 25% em +150% ROE (<code>${fmtPrice(sig.liq2)}</code>)`,
        `🏄 50% Surf livre · Killzone: vácuo/piscina + 2/4 exaustões · alvo visual: <code>${fmtPrice(sig.target)}</code>`,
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

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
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
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25)
  });

  if (logDirty || cycle % 4 === 0) {
    await fbReq('bot_decision_log', 'PUT', {
      version: VERSION,
      updatedAt: Date.now(),
      count: (tgState.decisionLog || []).length,
      items: tgState.decisionLog || []
    });
  }

  if (stateDirty || cycle % 3 === 0) {
    const stateToSave = Object.assign({}, tgState);
    delete stateToSave.decisionLog;
    await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave, {
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      updatedAt: Date.now(),
      version: VERSION
    }));
  }

  return {
    ok: true,
    version: VERSION,
    cycle,
    botActive: cfg.botActive,
    paused: cfg.paused,
    candidatesCount: candidates.length,
    externalRootsCount: externalRoots.length,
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
  fetchExternalFuturesRootCandidates,
  getEffectiveOiTrend,
  getEffectiveHftMetrics,
  calcClosedBarAnalytics,
  auditCandidateFull,
  checkOpenVirtualSignals,
  mergeRuntimeConfig
};
 + fmtPrice(w.entry) + '</code> ➔ <code>
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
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
      const rec = recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, w.target, '🌊 ALVO SURF / PISCINA ATINGIDA', cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, px, `⏱️ TIMEOUT ${cfg.maxHoldHours}H`, cfg, tgState);
      delete tgState.watching[sym];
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
  tgState.lastCommandId = cmd.id;
  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    for (const [sym, w] of Object.entries(tgState.watching)) {
      recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
      delete tgState.watching[sym];
    }
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    return true;
  }
  return false;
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
      `🚀 <b>E1</b> Raiz (Top 35 + Scanner Futures) · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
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
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('bot_decision_log', 'GET')
  ]);
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
    lastTradeBySym: (s?.lastTradeBySym && typeof s.lastTradeBySym === 'object') ? s.lastTradeBySym : {},
    decisionLog: Array.isArray(prevLog?.items) ? prevLog.items : [],
    signalDiagnostics: s?.signalDiagnostics && typeof s.signalDiagnostics === 'object' ? s.signalDiagnostics : null,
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, learnedProfilesNode] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    fbReq('learned_profiles', 'GET')
  ]);

  const cfg = mergeRuntimeConfig(cloudCfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  const externalRoots = await fetchExternalFuturesRootCandidates(new Set(Object.keys(stdCoins)), tgState.watching, cfg);
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set, externalRoots
  );
  const candidates = shortlistPack.symbols;

  let logDirty = false;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState);
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const sym of candidates) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: shortlistPack.preferredSideBySym[sym],
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      learnedProfile: learnedProfilesNode?.[sym] || learnedProfilesNode?.[String(sym).toUpperCase()] || null
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${nowSec}`;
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
      side: candidate.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento' });
      if (cfg.paused && appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    const openList = Object.values(tgState.watching);
    let capBlockReason = null;
    if (openList.length >= cfg.maxOpenPositions) capBlockReason = `limite_total_abertas(${openList.length}/${cfg.maxOpenPositions})`;
    else if (sig.side === 'LONG' && openList.filter((x) => x.side === 'LONG').length >= cfg.maxOpenLong) capBlockReason = `limite_vagas_long(${cfg.maxOpenLong})`;
    else if (sig.side === 'SHORT' && openList.filter((x) => x.side === 'SHORT').length >= cfg.maxOpenShort) capBlockReason = `limite_vagas_short(${cfg.maxOpenShort})`;

    if (capBlockReason) {
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: sig.tf, strategyKey: sig.strategyKey, subBotId: sig.subBotId, stage: 'EXECUTION',
        side: sig.side, score: sig.score, mlProb: sig.mlProb, verdict: 'SKIPPED', reason: capBlockReason
      })) logDirty = true;
      continue;
    }

    sig.signalId = signalId;
    tgState.watching[sym] = {
      signalId,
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
      symbol: sym,
      side: sig.side,
      strategyKey: sig.strategyKey,
      strategyBucket: sig.strategyBucket,
      subBotId: sig.subBotId,
      immuneToBtcReset: Boolean(sig.immuneToBtcReset),
      trapType: sig.trapType,
      tier: sig.tier,
      tf: sig.tf,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: sig.strategyName,
      leverage: sig.leverage,
      entry: sig.entry,
      stop: sig.stop,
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
      openedSec: nowSec,
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
      symbol: sym,
      tf: sig.tf,
      strategyKey: sig.strategyKey,
      subBotId: sig.subBotId,
      stage: 'EXECUTION',
      side: sig.side,
      leverage: sig.leverage,
      trapType: sig.trapType,
      score: sig.score,
      mlProb: sig.mlProb,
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
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        `🔒 Trava 0x0 (1m): <code>$${fmtPrice(sig.beTriggerPrice)}</code> (+${sig.beTriggerSpotPct}% Spot) | 🛡️ Parcial ${cfg.partialTakePct}%: <code>$${fmtPrice(sig.liq1)}</code>`,
        `🌊 Alvo Piscina / Surf: <code>$${fmtPrice(sig.target)}</code> | 📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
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

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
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
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25)
  });

  if (logDirty || cycle % 4 === 0) {
    await fbReq('bot_decision_log', 'PUT', {
      version: VERSION,
      updatedAt: Date.now(),
      count: (tgState.decisionLog || []).length,
      items: tgState.decisionLog || []
    });
  }

  if (stateDirty || cycle % 3 === 0) {
    const stateToSave = Object.assign({}, tgState);
    delete stateToSave.decisionLog;
    await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave, {
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      updatedAt: Date.now(),
      version: VERSION
    }));
  }

  return {
    ok: true,
    version: VERSION,
    cycle,
    botActive: cfg.botActive,
    paused: cfg.paused,
    candidatesCount: candidates.length,
    externalRootsCount: externalRoots.length,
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
  fetchExternalFuturesRootCandidates,
  getEffectiveOiTrend,
  getEffectiveHftMetrics,
  calcClosedBarAnalytics,
  auditCandidateFull,
  checkOpenVirtualSignals,
  mergeRuntimeConfig
};
 + fmtPrice(exitPx) + '</code>\n' +
      '💰 ROE líquido: <b>' + fmtSigned(rec.roePct, 1, '%') + '</b>'
    );
    return true;
  }

  const favRoe = (favPct - ROUNDTRIP_COST_PCT) * lev;
  let changed = false;
  const lockStopAtRoe = (roeTarget) => {
    const candidate = w.entry * (1 + dir * ((roeTarget / lev + ROUNDTRIP_COST_PCT) / 100));
    if (dir === 1 ? candidate > w.stop : candidate < w.stop) {
      w.stop = Number(candidate.toPrecision(8));
      w.beLocked = true;
      changed = true;
    }
  };

  if ((Number(w.surfStage) || 0) < 1 && favRoe >= 35) {
    const beLock = w.entry * (1 + dir * BE_LOCK_OFFSET);
    if (dir === 1 ? beLock > w.stop : beLock < w.stop) w.stop = Number(beLock.toPrecision(8));
    w.surfStage = 1;
    w.beLocked = true;
    changed = true;
    if (cfg.notifyPartialBe) await sendTelegramMessage(
      '🔒 <b>ESCUDO 0x0 ATIVADO — ' + esc(sym) + '</b>\n' +
      'Pico +' + favPct.toFixed(2) + '% Spot · +' + favRoe.toFixed(1) + '% ROE. Lote mantido em 100%; stop protegido: <code>
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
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
      const rec = recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, w.target, '🌊 ALVO SURF / PISCINA ATINGIDA', cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, px, `⏱️ TIMEOUT ${cfg.maxHoldHours}H`, cfg, tgState);
      delete tgState.watching[sym];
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
  tgState.lastCommandId = cmd.id;
  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    for (const [sym, w] of Object.entries(tgState.watching)) {
      recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
      delete tgState.watching[sym];
    }
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    return true;
  }
  return false;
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
      `🚀 <b>E1</b> Raiz (Top 35 + Scanner Futures) · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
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
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('bot_decision_log', 'GET')
  ]);
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
    lastTradeBySym: (s?.lastTradeBySym && typeof s.lastTradeBySym === 'object') ? s.lastTradeBySym : {},
    decisionLog: Array.isArray(prevLog?.items) ? prevLog.items : [],
    signalDiagnostics: s?.signalDiagnostics && typeof s.signalDiagnostics === 'object' ? s.signalDiagnostics : null,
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, learnedProfilesNode] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    fbReq('learned_profiles', 'GET')
  ]);

  const cfg = mergeRuntimeConfig(cloudCfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  const externalRoots = await fetchExternalFuturesRootCandidates(new Set(Object.keys(stdCoins)), tgState.watching, cfg);
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set, externalRoots
  );
  const candidates = shortlistPack.symbols;

  let logDirty = false;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState);
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const sym of candidates) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: shortlistPack.preferredSideBySym[sym],
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      learnedProfile: learnedProfilesNode?.[sym] || learnedProfilesNode?.[String(sym).toUpperCase()] || null
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${nowSec}`;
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
      side: candidate.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento' });
      if (cfg.paused && appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    const openList = Object.values(tgState.watching);
    let capBlockReason = null;
    if (openList.length >= cfg.maxOpenPositions) capBlockReason = `limite_total_abertas(${openList.length}/${cfg.maxOpenPositions})`;
    else if (sig.side === 'LONG' && openList.filter((x) => x.side === 'LONG').length >= cfg.maxOpenLong) capBlockReason = `limite_vagas_long(${cfg.maxOpenLong})`;
    else if (sig.side === 'SHORT' && openList.filter((x) => x.side === 'SHORT').length >= cfg.maxOpenShort) capBlockReason = `limite_vagas_short(${cfg.maxOpenShort})`;

    if (capBlockReason) {
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: sig.tf, strategyKey: sig.strategyKey, subBotId: sig.subBotId, stage: 'EXECUTION',
        side: sig.side, score: sig.score, mlProb: sig.mlProb, verdict: 'SKIPPED', reason: capBlockReason
      })) logDirty = true;
      continue;
    }

    sig.signalId = signalId;
    tgState.watching[sym] = {
      signalId,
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
      symbol: sym,
      side: sig.side,
      strategyKey: sig.strategyKey,
      strategyBucket: sig.strategyBucket,
      subBotId: sig.subBotId,
      immuneToBtcReset: Boolean(sig.immuneToBtcReset),
      trapType: sig.trapType,
      tier: sig.tier,
      tf: sig.tf,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: sig.strategyName,
      leverage: sig.leverage,
      entry: sig.entry,
      stop: sig.stop,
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
      openedSec: nowSec,
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
      symbol: sym,
      tf: sig.tf,
      strategyKey: sig.strategyKey,
      subBotId: sig.subBotId,
      stage: 'EXECUTION',
      side: sig.side,
      leverage: sig.leverage,
      trapType: sig.trapType,
      score: sig.score,
      mlProb: sig.mlProb,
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
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        `🔒 Trava 0x0 (1m): <code>$${fmtPrice(sig.beTriggerPrice)}</code> (+${sig.beTriggerSpotPct}% Spot) | 🛡️ Parcial ${cfg.partialTakePct}%: <code>$${fmtPrice(sig.liq1)}</code>`,
        `🌊 Alvo Piscina / Surf: <code>$${fmtPrice(sig.target)}</code> | 📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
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

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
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
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25)
  });

  if (logDirty || cycle % 4 === 0) {
    await fbReq('bot_decision_log', 'PUT', {
      version: VERSION,
      updatedAt: Date.now(),
      count: (tgState.decisionLog || []).length,
      items: tgState.decisionLog || []
    });
  }

  if (stateDirty || cycle % 3 === 0) {
    const stateToSave = Object.assign({}, tgState);
    delete stateToSave.decisionLog;
    await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave, {
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      updatedAt: Date.now(),
      version: VERSION
    }));
  }

  return {
    ok: true,
    version: VERSION,
    cycle,
    botActive: cfg.botActive,
    paused: cfg.paused,
    candidatesCount: candidates.length,
    externalRootsCount: externalRoots.length,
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
  fetchExternalFuturesRootCandidates,
  getEffectiveOiTrend,
  getEffectiveHftMetrics,
  calcClosedBarAnalytics,
  auditCandidateFull,
  checkOpenVirtualSignals,
  mergeRuntimeConfig
};
 + fmtPrice(w.stop) + '</code>.'
    );
  }

  const takePartial = async (stage, targetRoe, targetPrice, lockRoe) => {
    if ((Number(w.partialStage) || 0) >= stage) return;
    const fraction = Math.min(0.25, Math.max(0, Number(w.remWeight ?? 1)));
    if (fraction <= 0) return;
    const targetSpot = Math.abs((targetPrice - w.entry) / w.entry) * 100;
    const targetNetRoe = Math.max(0, (targetSpot - ROUNDTRIP_COST_PCT) * lev);
    w.realizedRoePct = Number((Number(w.realizedRoePct || 0) + Math.max(targetRoe, targetNetRoe) * fraction).toFixed(2));
    w.remWeight = Number(Math.max(0, Number(w.remWeight ?? 1) - fraction).toFixed(2));
    w.partialStage = stage;
    w.partialTaken = true;
    w.surfStage = stage + 1;
    lockStopAtRoe(lockRoe);
    changed = true;
    if (cfg.notifyPartialBe) await sendTelegramMessage(
      '💰 <b>PARCIAL ' + stage + ' — ' + esc(sym) + '</b>\n' +
      'Realizado: <b>25%</b> em +' + targetRoe + '% ROE · Stop do restante: +' + lockRoe + '% ROE (<code>
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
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
      const rec = recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, w.target, '🌊 ALVO SURF / PISCINA ATINGIDA', cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, px, `⏱️ TIMEOUT ${cfg.maxHoldHours}H`, cfg, tgState);
      delete tgState.watching[sym];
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
  tgState.lastCommandId = cmd.id;
  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    for (const [sym, w] of Object.entries(tgState.watching)) {
      recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
      delete tgState.watching[sym];
    }
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    return true;
  }
  return false;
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
      `🚀 <b>E1</b> Raiz (Top 35 + Scanner Futures) · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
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
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('bot_decision_log', 'GET')
  ]);
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
    lastTradeBySym: (s?.lastTradeBySym && typeof s.lastTradeBySym === 'object') ? s.lastTradeBySym : {},
    decisionLog: Array.isArray(prevLog?.items) ? prevLog.items : [],
    signalDiagnostics: s?.signalDiagnostics && typeof s.signalDiagnostics === 'object' ? s.signalDiagnostics : null,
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, learnedProfilesNode] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    fbReq('learned_profiles', 'GET')
  ]);

  const cfg = mergeRuntimeConfig(cloudCfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  const externalRoots = await fetchExternalFuturesRootCandidates(new Set(Object.keys(stdCoins)), tgState.watching, cfg);
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set, externalRoots
  );
  const candidates = shortlistPack.symbols;

  let logDirty = false;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState);
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const sym of candidates) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: shortlistPack.preferredSideBySym[sym],
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      learnedProfile: learnedProfilesNode?.[sym] || learnedProfilesNode?.[String(sym).toUpperCase()] || null
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${nowSec}`;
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
      side: candidate.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento' });
      if (cfg.paused && appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    const openList = Object.values(tgState.watching);
    let capBlockReason = null;
    if (openList.length >= cfg.maxOpenPositions) capBlockReason = `limite_total_abertas(${openList.length}/${cfg.maxOpenPositions})`;
    else if (sig.side === 'LONG' && openList.filter((x) => x.side === 'LONG').length >= cfg.maxOpenLong) capBlockReason = `limite_vagas_long(${cfg.maxOpenLong})`;
    else if (sig.side === 'SHORT' && openList.filter((x) => x.side === 'SHORT').length >= cfg.maxOpenShort) capBlockReason = `limite_vagas_short(${cfg.maxOpenShort})`;

    if (capBlockReason) {
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: sig.tf, strategyKey: sig.strategyKey, subBotId: sig.subBotId, stage: 'EXECUTION',
        side: sig.side, score: sig.score, mlProb: sig.mlProb, verdict: 'SKIPPED', reason: capBlockReason
      })) logDirty = true;
      continue;
    }

    sig.signalId = signalId;
    tgState.watching[sym] = {
      signalId,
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
      symbol: sym,
      side: sig.side,
      strategyKey: sig.strategyKey,
      strategyBucket: sig.strategyBucket,
      subBotId: sig.subBotId,
      immuneToBtcReset: Boolean(sig.immuneToBtcReset),
      trapType: sig.trapType,
      tier: sig.tier,
      tf: sig.tf,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: sig.strategyName,
      leverage: sig.leverage,
      entry: sig.entry,
      stop: sig.stop,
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
      openedSec: nowSec,
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
      symbol: sym,
      tf: sig.tf,
      strategyKey: sig.strategyKey,
      subBotId: sig.subBotId,
      stage: 'EXECUTION',
      side: sig.side,
      leverage: sig.leverage,
      trapType: sig.trapType,
      score: sig.score,
      mlProb: sig.mlProb,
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
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        `🔒 Trava 0x0 (1m): <code>$${fmtPrice(sig.beTriggerPrice)}</code> (+${sig.beTriggerSpotPct}% Spot) | 🛡️ Parcial ${cfg.partialTakePct}%: <code>$${fmtPrice(sig.liq1)}</code>`,
        `🌊 Alvo Piscina / Surf: <code>$${fmtPrice(sig.target)}</code> | 📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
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

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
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
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25)
  });

  if (logDirty || cycle % 4 === 0) {
    await fbReq('bot_decision_log', 'PUT', {
      version: VERSION,
      updatedAt: Date.now(),
      count: (tgState.decisionLog || []).length,
      items: tgState.decisionLog || []
    });
  }

  if (stateDirty || cycle % 3 === 0) {
    const stateToSave = Object.assign({}, tgState);
    delete stateToSave.decisionLog;
    await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave, {
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      updatedAt: Date.now(),
      version: VERSION
    }));
  }

  return {
    ok: true,
    version: VERSION,
    cycle,
    botActive: cfg.botActive,
    paused: cfg.paused,
    candidatesCount: candidates.length,
    externalRootsCount: externalRoots.length,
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
  fetchExternalFuturesRootCandidates,
  getEffectiveOiTrend,
  getEffectiveHftMetrics,
  calcClosedBarAnalytics,
  auditCandidateFull,
  checkOpenVirtualSignals,
  mergeRuntimeConfig
};
 + fmtPrice(w.stop) + '</code>).\n' +
      'Lote livre restante: <b>' + Math.round(Number(w.remWeight) * 100) + '%</b>.'
    );
  };
  if (favRoe >= 75) await takePartial(1, 75, w.liq1, 25);
  if (favRoe >= 150) await takePartial(2, 150, w.liq2, 50);
  if (favRoe >= 350 && Number(w.surfStage) < 4) {
    w.surfStage = 4;
    changed = true;
  }

  if ((Number(w.surfStage) || 0) >= 1) {
    const [candles15, candles1h] = await Promise.all([
      fetchKlinesResilient(sym, '15m', 80),
      fetchKlinesResilient(sym, '1h', 80)
    ]);
    const pivot15 = findRecentConfirmedPivot(candles15, w.side);
    const pivot1h = findRecentConfirmedPivot(candles1h, w.side);
    const candidates = [pivot15, pivot1h].filter((v) => Number.isFinite(v) && v > 0);
    if (candidates.length) {
      const atr15 = calcClosedBarAnalytics(candles15).atr14 || w.entry * 0.01;
      const atr1h = calcClosedBarAnalytics(candles1h).atr14 || atr15;
      const stops = candidates.map((p, i) => p - dir * (i === 0 ? atr15 : atr1h) * 0.20);
      const validStops = stops.filter((v) => dir === 1 ? v < px * 0.998 : v > px * 1.002);
      if (validStops.length) {
        const structuralStop = dir === 1
          ? Math.max(Number(w.stop), ...validStops)
          : Math.min(Number(w.stop), ...validStops);
        if (Number.isFinite(structuralStop) && (dir === 1 ? structuralStop > w.stop : structuralStop < w.stop)) {
          w.stop = Number(structuralStop.toPrecision(8));
          changed = true;
        }
      }
    }
  }

  const targetTouched = dir === 1 ? bar1mHigh >= w.target : bar1mLow <= w.target;
  if (targetTouched && !w.targetTouched) { w.targetTouched = true; changed = true; }

  if (btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
    const def = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense
      ? ADAPTIVE_RISK_MOD.evaluateBtcResetDefense({ position: w, currentPrice: px, btcRegime, coinEas: c, btcEas: stdCoins.BTCUSDT || {} })
      : { shouldTighten: false, promoteToG5: true, newStopPrice: w.stop };
    if (def.promoteToG5 && w.subBotId !== 'G5') { w.subBotId = 'G5'; w.immuneToBtcReset = true; changed = true; }
    else if (def.shouldTighten && def.newStopPrice > w.stop) { w.stop = def.newStopPrice; w.resetTightened = true; changed = true; }
  }

  const liqNow = await resolveCoinLiquidityFast(sym, px, numScalar(c?.['lsr_trend:5m'], 0) || 0, liq24x7);
  const fli = Number(liqNow?.fliRatio);
  const airPocketAlive = dir === 1
    ? Boolean(liqNow?.pocketState?.airPocketAbove || liqNow?.executedLiquidations?.cascadeState === 'SHORT_CASCADE_ACTIVE')
    : Boolean(liqNow?.pocketState?.airPocketBelow || liqNow?.executedLiquidations?.cascadeState === 'LONG_FLUSH_CASCADE');
  const fliVacuum = Number.isFinite(fli) && (dir === 1 ? fli < 0.75 : (1 / Math.max(0.05, fli)) < 0.75) && !airPocketAlive;
  const poolConsumed = Boolean(dir === 1 ? liqNow?.vacuumAbove : liqNow?.vacuumBelow);
  const killzone = poolConsumed || fliVacuum;

  const candles1m = await fetchKlinesResilient(sym, '1m', 30);
  const closed1m = Array.isArray(candles1m) ? candles1m.slice(0, -1) : [];
  const last1m = closed1m[closed1m.length - 1];
  const prev1m = closed1m.slice(-4, -1);
  const hft = getEffectiveHftMetrics(c);
  const wickPct = last1m
    ? (dir === 1
        ? ((last1m.high - Math.max(last1m.open, last1m.close)) / Math.max(1e-9, last1m.high - last1m.low)) * 100
        : ((Math.min(last1m.open, last1m.close) - last1m.low) / Math.max(1e-9, last1m.high - last1m.low)) * 100)
    : 0;
  const wickHftExhaustion = wickPct >= 42 && (hft.tpsRatio >= 1.6 || hft.trMin1 >= 750);
  const oiNow = getEffectiveOiTrend(c);
  const oiStopped = dir === 1 ? oiNow <= 0 : oiNow >= 0;
  const lsrTrend = numScalar(c?.['lsr_trend:5m'], 0) || 0;
  const rsiNow = numScalar(c?.['rsi:5m'] ?? c?.rsi, 50) || 50;
  const retailClimax = dir === 1
    ? (lsrTrend >= 0.45 && rsiNow >= 74)
    : (lsrTrend <= -0.45 && rsiNow <= 26);
  const microLoss = Boolean(last1m && prev1m.length >= 3 && (
    dir === 1 ? last1m.close < Math.min(...prev1m.map((b) => b.low)) : last1m.close > Math.max(...prev1m.map((b) => b.high))
  ));
  const exhaustionCount = [wickHftExhaustion, oiStopped, retailClimax, microLoss].filter(Boolean).length;
  if (killzone && exhaustionCount >= 2 && Number(w.remWeight ?? 1) > 0) {
    const reason = '🌊 KILLZONE SURF (' + exhaustionCount + '/4 exaustões · FLI ' + (Number.isFinite(fli) ? fli.toFixed(2) : '—') + ')';
    const rec = recordClosedAndLearn(sym, w, px, reason, cfg, tgState);
    delete tgState.watching[sym];
    if (cfg.notifyClose) await sendTelegramMessage(
      '🏄 <b>MEGA-SURF ENCERRADO — ' + esc(sym) + ' (' + w.side + ' ' + lev + 'x)</b>\n' +
      reason + '\n💰 ROE líquido total: <b>' + fmtSigned(rec.roePct, 1, '%') + '</b> · MFE: +' + rec.mfePct + '% Spot'
    );
    return true;
  }

  if (w.openedSec && (nowSec - w.openedSec) >= maxHoldSec) {
    const rec = recordClosedAndLearn(sym, w, px, '⏱️ TIMEOUT SURF', cfg, tgState);
    delete tgState.watching[sym];
    if (cfg.notifyClose) await sendTelegramMessage('⏱️ <b>SURF ENCERRADO POR HORIZONTE — ' + esc(sym) + '</b> · ROE ' + fmtSigned(rec.roePct, 1, '%'));
    return true;
  }
  return changed;
}

function findRecentConfirmedPivot(candles, side) {
  if (!Array.isArray(candles) || candles.length < 8) return null;
  const closed = candles.slice(0, -1);
  for (let i = closed.length - 3; i >= Math.max(2, closed.length - 24); i--) {
    let ok = true;
    for (let n = 1; n <= 2; n++) {
      if (side === 'LONG') {
        if (!(closed[i].low < closed[i - n].low && closed[i].low <= closed[i + n].low)) ok = false;
      } else if (!(closed[i].high > closed[i - n].high && closed[i].high >= closed[i + n].high)) ok = false;
    }
    if (ok) return Number(side === 'LONG' ? closed[i].low : closed[i].high);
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
    const rec = recordClosedAndLearn(sym, w, w.stop, reason, cfg, tgState);
    delete tgState.watching[sym];
    if (cfg.notifyClose) {
      await sendTelegramMessage('SURF ENCERRADO ' + sym + ' (' + w.side + ' ' + lev + 'x). ' +
        reason + '. ROE liquido: ' + fmtSigned(rec.roePct, 1, '%'));
    }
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
    if (cfg.notifyPartialBe) {
      await sendTelegramMessage('ESCUDO 0x0: +' + favRoe.toFixed(1) + '% ROE em ' + sym +
        '. Sem parcial; 100% do lote permanece livre.');
    }
  }

  const partialAt = async (stage, thresholdRoe, price, lockRoe) => {
    if ((Number(w.partialStage) || 0) >= stage) return;
    const fraction = Math.min(0.25, Math.max(0, Number(w.remWeight ?? 1)));
    if (!fraction) return;
    const realizedSpot = Math.abs((price - w.entry) / w.entry) * 100;
    const realizedRoe = Math.max(thresholdRoe, (realizedSpot - ROUNDTRIP_COST_PCT) * lev);
    w.realizedRoePct = Number((Number(w.realizedRoePct || 0) + realizedRoe * fraction).toFixed(2));
    w.remWeight = Number(Math.max(0, Number(w.remWeight ?? 1) - fraction).toFixed(2));
    w.partialStage = stage;
    w.partialTaken = true;
    w.surfStage = Math.max(Number(w.surfStage) || 0, stage + 1);
    lockAtRoe(lockRoe);
    changed = true;
    if (cfg.notifyPartialBe) {
      await sendTelegramMessage('PARCIAL ' + stage + ': 25% realizado em +' + thresholdRoe +
        '% ROE para ' + sym + '. Stop restante +' + lockRoe + '% ROE. Livre: ' +
        Math.round(Number(w.remWeight) * 100) + '%.');
    }
  };

  if (favRoe >= 75) await partialAt(1, 75, w.liq1, 25);
  if (favRoe >= 150) await partialAt(2, 150, w.liq2, 50);

  // A partir do escudo, a condução é por pivôs fechados 15m/1h. 1m não faz saída estrutural.
  if ((Number(w.surfStage) || 0) >= 1) {
    const [candles15, candles1h] = await Promise.all([
      fetchKlinesResilient(sym, '15m', 80),
      fetchKlinesResilient(sym, '1h', 80)
    ]);
    const pivot15 = findRecentConfirmedPivot(candles15, w.side);
    const pivot1h = findRecentConfirmedPivot(candles1h, w.side);
    const pivots = [pivot15, pivot1h].filter((v) => Number.isFinite(v) && v > 0);
    if (pivots.length) {
      const atr15 = calcClosedBarAnalytics(candles15).atr14 || w.entry * 0.01;
      const atr1h = calcClosedBarAnalytics(candles1h).atr14 || atr15;
      const stopCandidates = pivots.map((p, i) => p - dir * (i === 0 ? atr15 : atr1h) * 0.20);
      const valid = stopCandidates.filter((v) => dir === 1 ? v < px * 0.998 : v > px * 1.002);
      if (valid.length) {
        const structuralStop = dir === 1
          ? Math.max(Number(w.stop), ...valid)
          : Math.min(Number(w.stop), ...valid);
        if (Number.isFinite(structuralStop) && (dir === 1 ? structuralStop > w.stop : structuralStop < w.stop)) {
          w.stop = Number(structuralStop.toPrecision(8));
          w.stopUpdatedAtSec = nowSec;
          changed = true;
        }
      }
    }
  }

  const targetTouched = dir === 1 ? px >= w.target : px <= w.target;
  if (targetTouched && !w.targetTouched) {
    w.targetTouched = true;
    changed = true;
  }

  if (btcRegime?.inAnyReset && w.side === 'LONG' && !w.beLocked) {
    const def = ADAPTIVE_RISK_MOD?.evaluateBtcResetDefense
      ? ADAPTIVE_RISK_MOD.evaluateBtcResetDefense({
          position: w, currentPrice: px, btcRegime, coinEas: coin, btcEas: stdCoins.BTCUSDT || {}
        })
      : { shouldTighten: false, promoteToG5: true, newStopPrice: w.stop };
    if (def.promoteToG5 && w.subBotId !== 'G5') {
      w.subBotId = 'G5';
      w.immuneToBtcReset = true;
      changed = true;
    } else if (def.shouldTighten && def.newStopPrice > w.stop) {
      w.stop = def.newStopPrice;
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
  const poolConsumed = Boolean(w.targetTouched || (dir === 1 ? liquidity?.vacuumAbove : liquidity?.vacuumBelow));
  const killzone = poolConsumed || fliVacuum;

  const closed1m = Array.isArray(minuteBars) ? minuteBars.slice(0, -1) : [];
  const last1m = closed1m[closed1m.length - 1];
  const prev1m = closed1m.slice(-4, -1);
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
  const microLoss = Boolean(last1m && prev1m.length >= 3 && (
    dir === 1 ? last1m.close < Math.min(...prev1m.map((bar) => bar.low))
      : last1m.close > Math.max(...prev1m.map((bar) => bar.high))
  ));
  const exhaustionCount = [wickHft, oiStopped, retailClimax, microLoss].filter(Boolean).length;

  if (killzone && exhaustionCount >= 2 && Number(w.remWeight ?? 1) > 0) {
    const reason = 'KILLZONE SURF (' + exhaustionCount + '/4 exaustoes; FLI ' +
      (Number.isFinite(fli) ? fli.toFixed(2) : 'indisponivel') + ')';
    const rec = recordClosedAndLearn(sym, w, px, reason, cfg, tgState);
    delete tgState.watching[sym];
    if (cfg.notifyClose) await sendTelegramMessage(
      'MEGA-SURF ENCERRADO ' + sym + ' (' + w.side + ' ' + lev + 'x). ' +
      reason + '. ROE liquido total: ' + fmtSigned(rec.roePct, 1, '%') +
      '. MFE: +' + rec.mfePct + '% Spot.'
    );
    return true;
  }

  if (w.openedSec && nowSec - w.openedSec >= maxHoldSec) {
    const rec = recordClosedAndLearn(sym, w, px, 'TIMEOUT SURF', cfg, tgState);
    delete tgState.watching[sym];
    if (cfg.notifyClose) await sendTelegramMessage(
      'SURF ENCERRADO POR HORIZONTE ' + sym + '. ROE: ' + fmtSigned(rec.roePct, 1, '%')
    );
    return true;
  }
  return changed;
}

async function checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7) {
  ensureStrategyModulesLoaded();
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym] || {};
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
      if (await manageFractalSurfPosition(
        sym, w, c, px, bar1mHigh, bar1mLow, favPct, lev,
        nowSec, maxHoldSec, btcRegime, stdCoins, liq24x7, cfg, tgState
      )) changed = true;
      continue;
    }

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
      const rec = recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, w.target, '🌊 ALVO SURF / PISCINA ATINGIDA', cfg, tgState);
      delete tgState.watching[sym];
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
      const rec = recordClosedAndLearn(sym, w, px, `⏱️ TIMEOUT ${cfg.maxHoldHours}H`, cfg, tgState);
      delete tgState.watching[sym];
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
  tgState.lastCommandId = cmd.id;
  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    for (const [sym, w] of Object.entries(tgState.watching)) {
      recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
      delete tgState.watching[sym];
    }
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = cmd.symbol;
    const w = tgState.watching[sym];
    recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    return true;
  }
  return false;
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
      `🚀 <b>E1</b> Raiz (Top 35 + Scanner Futures) · 🔄 <b>E2</b> Pullback · 🎯 <b>E3</b> 2ª Pernada`,
      `⚖️ Alavancagem: <b>${cfg.adaptiveLeverageEnabled ? `Personalizada 2x–${cfg.leverage}x por Stop/Moeda` : `Fixa ${cfg.leverage}x`}</b> (${esc(cfg.sideMode)})`,
      `🛡️ Escudo G5 Dinâmico + Trava 0x0 1m + Cérebros ML 16D Especialistas`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b> | TF: <b>${esc(cfg.engineTf)}</b>`,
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
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('bot_decision_log', 'GET')
  ]);
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
    lastTradeBySym: (s?.lastTradeBySym && typeof s.lastTradeBySym === 'object') ? s.lastTradeBySym : {},
    decisionLog: Array.isArray(prevLog?.items) ? prevLog.items : [],
    signalDiagnostics: s?.signalDiagnostics && typeof s.signalDiagnostics === 'object' ? s.signalDiagnostics : null,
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

async function runCloudAlertCycle() {
  const eng = loadRealEngineInVm();
  if (!eng) return { ok: false, reason: 'engine-not-loaded' };

  const cycle = ++RUNTIME_CYCLE_COUNT;
  const tgState = await ensureRuntimeStateLoaded();
  const localSnap = readLocalIpcSnapshotIfFresh();

  const [cloudCfg, stdLatestRemote, top3Node, liq24x7, brain16d, c3Set, learnedProfilesNode] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'),
    localSnap ? Promise.resolve(localSnap) : fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('liquidity_24x7', 'GET'),
    getLiveBrain16dCached(),
    getC3SetCached(),
    fbReq('learned_profiles', 'GET')
  ]);

  const cfg = mergeRuntimeConfig(cloudCfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatestRemote);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;

  const externalRoots = await fetchExternalFuturesRootCandidates(new Set(Object.keys(stdCoins)), tgState.watching, cfg);
  const shortlistPack = selectBidirectionalShortlistWithDiagnostics(
    stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set, externalRoots
  );
  const candidates = shortlistPack.symbols;

  let logDirty = false;
  for (const sk of shortlistPack.skippedDiagnostics.slice(0, 10)) {
    if (appendDecisionToBlackBox(tgState, sk)) logDirty = true;
  }

  let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState);
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [];
  const nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const sym of candidates) {
    const coinPayload = stdCoins[sym] || shortlistPack.syntheticCoinsBySym[sym] || {};
    const res = await auditCandidateFull(sym, coinPayload, btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      liq24x7,
      brain16d,
      btcEas: stdCoins.BTCUSDT || {},
      preferredSide: shortlistPack.preferredSideBySym[sym],
      forcedBucket: shortlistPack.forcedBucketBySym[sym] || null,
      lastTradeBySym: tgState.lastTradeBySym,
      learnedProfile: learnedProfilesNode?.[sym] || learnedProfilesNode?.[String(sym).toUpperCase()] || null
    });

    const candidate = res.radarEntry || {};
    const signalId = `TG_SIG_${cycle}_${sym}_${nowSec}`;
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
      side: candidate.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym,
        tf: cfg.engineTf,
        strategyKey: res.radarEntry?.strategyKey || shortlistPack.forcedBucketBySym[sym] || null,
        subBotId: res.radarEntry?.subBotId || null,
        stage: 'DEEP_AUDIT',
        side: res.radarEntry?.side || shortlistPack.preferredSideBySym[sym] || 'LONG',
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
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: cfg.paused ? 'bot_pausado_na_desk' : 'ativo_ja_em_monitoramento' });
      if (cfg.paused && appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: cfg.engineTf, strategyKey: res.signal.strategyKey, subBotId: res.signal.subBotId,
        stage: 'EXECUTION', side: res.signal.side, score: res.signal.score, verdict: 'SKIPPED', reason: 'bot_pausado_na_desk'
      })) logDirty = true;
      continue;
    }

    const sig = res.signal;
    const openList = Object.values(tgState.watching);
    let capBlockReason = null;
    if (openList.length >= cfg.maxOpenPositions) capBlockReason = `limite_total_abertas(${openList.length}/${cfg.maxOpenPositions})`;
    else if (sig.side === 'LONG' && openList.filter((x) => x.side === 'LONG').length >= cfg.maxOpenLong) capBlockReason = `limite_vagas_long(${cfg.maxOpenLong})`;
    else if (sig.side === 'SHORT' && openList.filter((x) => x.side === 'SHORT').length >= cfg.maxOpenShort) capBlockReason = `limite_vagas_short(${cfg.maxOpenShort})`;

    if (capBlockReason) {
      updateSignalCandidate(tgState, signalId, { verdict: 'SKIPPED', reason: capBlockReason });
      if (appendDecisionToBlackBox(tgState, {
        symbol: sym, tf: sig.tf, strategyKey: sig.strategyKey, subBotId: sig.subBotId, stage: 'EXECUTION',
        side: sig.side, score: sig.score, mlProb: sig.mlProb, verdict: 'SKIPPED', reason: capBlockReason
      })) logDirty = true;
      continue;
    }

    sig.signalId = signalId;
    tgState.watching[sym] = {
      signalId,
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
      surfPresetVersion: Number(sig.surfPresetVersion) || 1,
      surfStage: 0,
      partialStage: 0,
      partial1Pct: 25,
      partial2Pct: 25,
      targetTouched: false,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: sig.strategyName,
      leverage: sig.leverage,
      entry: sig.entry,
      stop: sig.stop,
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
      openedSec: nowSec,
      telegramEntryStatus: cfg.notifyEntry ? 'pending' : 'disabled',
      telegramEntrySentAt: 0,
      telegramMessageId: null
    };
    updateSignalCandidate(tgState, signalId, { verdict: 'OPENED', openedAt: Date.now(), entry: sig.entry });

    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    appendDecisionToBlackBox(tgState, {
      symbol: sym,
      tf: sig.tf,
      strategyKey: sig.strategyKey,
      subBotId: sig.subBotId,
      stage: 'EXECUTION',
      side: sig.side,
      leverage: sig.leverage,
      trapType: sig.trapType,
      score: sig.score,
      mlProb: sig.mlProb,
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
      const liqLine = sig.approxLiqPrice ? ` (Liq Isolada ~<code>${fmtPrice(sig.approxLiqPrice)}</code>)` : '';

      const entryDelivery = await sendTelegramMessageDetailed([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>[${esc(sig.strategyKey)}] ${sig.side} ${sig.leverage}x ${esc(sym)} (${sig.subBotId})</b>`,
        `🧾 Sinal ID: <code>${esc(signalId)}</code>`,
        `🧬 ${esc(sig.strategyName)}${shieldBadge}`,
        `⚖️ Alavancagem Personalizada: <b>${sig.leverage}x</b> (${esc(sig.tier)}) • Risco Máx: <b>${fmtSigned(sig.expectedStopRoePct, 1, '% ROE')}</b>`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 2)}</b> · LSR: <b>${sig.lsrVal.toFixed(2)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b>`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Anti-Violino: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)${liqLine}`,
        `🔒 Trava 0x0 (1m): <code>$${fmtPrice(sig.beTriggerPrice)}</code> (+${sig.beTriggerSpotPct}% Spot) | 🛡️ Parcial ${cfg.partialTakePct}%: <code>$${fmtPrice(sig.liq1)}</code>`,
        `🌊 Alvo Piscina / Surf: <code>$${fmtPrice(sig.target)}</code> | 📊 Pilares: <b>${sig.score}/100</b> · ML-${esc(sig.strategyKey)}: <b>${sig.mlProb}%</b>`,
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

  await fbReq('desk_live_radar', 'PUT', {
    version: VERSION,
    cycle,
    ts: Date.now(),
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
      riskBudgetRoePct: cfg.riskBudgetRoePct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue,
    recentDecisions: (tgState.decisionLog || []).slice(0, 25)
  });

  if (logDirty || cycle % 4 === 0) {
    await fbReq('bot_decision_log', 'PUT', {
      version: VERSION,
      updatedAt: Date.now(),
      count: (tgState.decisionLog || []).length,
      items: tgState.decisionLog || []
    });
  }

  if (stateDirty || cycle % 3 === 0) {
    const stateToSave = Object.assign({}, tgState);
    delete stateToSave.decisionLog;
    await fbReq('telegram_cloud_state', 'PUT', Object.assign(stateToSave, {
      botActive: cfg.botActive,
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      adaptiveLeverageEnabled: cfg.adaptiveLeverageEnabled,
      updatedAt: Date.now(),
      version: VERSION
    }));
  }

  return {
    ok: true,
    version: VERSION,
    cycle,
    botActive: cfg.botActive,
    paused: cfg.paused,
    candidatesCount: candidates.length,
    externalRootsCount: externalRoots.length,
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
  fetchExternalFuturesRootCandidates,
  getEffectiveOiTrend,
  getEffectiveHftMetrics,
  calcClosedBarAnalytics,
  auditCandidateFull,
  checkOpenVirtualSignals,
  mergeRuntimeConfig
};

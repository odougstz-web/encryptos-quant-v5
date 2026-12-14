/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — ALTCOIN ROOT HUNTER & TRIDENTE MTF v4.3.0
 * Arquivo Oficial: cloud-worker/telegram-top3-notifier.js
 * Node.js 20 Puro (Zero Deps Externas) • Sidecar 24/7 • Sincronizado com Super Painel v1.3 & Perp Desk
 *
 * Melhorias Cirúrgicas v4.3.0 (Pass-Through F1 Copy + Tridente HFT+OI+BTC + Base Dinâmica MTF + Só Alpha):
 *  1. Alinhado ao Pass-Through Neutro do F1 ENCRYPTOS Copy: respeita __panelRank / nativeTopOrder e calcula
 *     a aceleração HFT real via trades_minute:1m/5m contra a média diária (trades:1D / 86400) quando 30m está OFF;
 *  2. Fim do Falso Veto nas Campeãs do Antigo Painel: NÃO bane mais moedas fortes por __stage===4, alta 1D ou
 *     EXP alto quando há Causa/Acumulação MTF no eAssets (15m/1h/4h R3-R5) + Tridente Vivo (HFT + OI↑ + BTC↑);
 *  3. Duas Fases do LSR + Base Dinâmica EMA21/Prateleira: aprova rompimentos de LTB/Caixa pelo Tridente antes
 *     de o LSR começar a cair (Fase 1 Pré-LTB) e mede distância em ATR até o degrau real (shelfLow5 / EMA21);
 *  4. Trava "🟡 Só Binance Alpha" Sincronizada: lê onlyBinanceAlpha de telegram_cloud_config + binance_alpha_registry
 *     (com auto-descoberta Perp-Only fapi vs spot) para filtrar 100% dos sinais em Alpha quando ativada no app;
 *  5. Roteador Paralelo 3-Engines (E1 Base MTF, E2 Reload Pós-1º Tiro, E3 Rompimento LTB/Sweep) + Second-Chance 0x0.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FIREBASE_DB_URL = String(process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
const SITE_BASE_URL = String(process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5').trim().replace(/\/+$/, '');

const POLL_SEC = Math.max(15, Number(process.env.TG_POLL_SEC || 20));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage
const ALPHA_TTL_MS = 6 * 60 * 60 * 1000;

const NO_SURF_SYMBOLS = new Set([
  'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
  'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
]);

const LEGACY_NON_ALPHA_BASES = new Set([
  'BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'TRX', 'AVAX', 'LINK',
  'DOT', 'MATIC', 'POL', 'LTC', 'BCH', 'SHIB', 'UNI', 'ATOM', 'XLM', 'ETC',
  'FIL', 'HBAR', 'ICP', 'APT', 'ARB', 'OP', 'NEAR', 'VET', 'MKR', 'AAVE',
  'GRT', 'ALGO', 'SAND', 'MANA', 'AXS', 'EOS', 'THETA', 'XTZ', 'EGLD', 'FLOW',
  'CHZ', 'CRV', 'SNX', 'COMP', 'ZEC', 'DASH', 'NEO', 'IOTA', 'KAVA', 'RUNE',
  'INJ', 'SUI', 'SEI', 'TIA', 'FET', 'RNDR', 'RENDER', 'WLD', 'PEPE', 'BONK',
  'FLOKI', 'WIF', 'ORDI', 'STX', 'IMX', 'GALA', 'LDO', 'DYDX', 'GMX', 'PENDLE',
  'ENA', 'JUP', 'PYTH', 'JTO', 'STRK', 'ZK', 'TON', 'NOT', 'JASMY', 'ENS'
]);

const ENGINE_CATALOG = Object.freeze({
  E1_BOX_IGNITION: { id: 'E1_BOX_IGNITION', code: 'E1', icon: '🔥', shortName: 'E1 · Saída Base MTF' },
  E2_RELOAD_INCUBATOR: { id: 'E2_RELOAD_INCUBATOR', code: 'E2', icon: '🔄', shortName: 'E2 · Reload Pós-1º Tiro' },
  E3_SWEEP_LTB: { id: 'E3_SWEEP_LTB', code: 'E3', icon: '🧲', shortName: 'E3 · Rompimento LTB / Sweep' }
});

const ENV_DEFAULTS = {
  paused: false,
  enabled: true,
  botActive: true,
  onlyAltsRoot: true,
  onlyBinanceAlpha: String(process.env.TG_ONLY_ALPHA || 'false').toLowerCase() === 'true',
  preferredLens: 'raiz_auto',
  maxDistEma29Pct: Number(process.env.TG_MAX_DIST_EMA29_PCT || 4.2),
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(),
  engineTf: String(process.env.TG_ENGINE_TF || '15m'),
  engineCandlesLimit: Math.max(120, Math.min(500, Number(process.env.TG_ENGINE_CANDLES || 360))),
  engineMaxCandidates: Math.max(4, Math.min(16, Number(process.env.TG_ENGINE_CANDIDATES || 10))),
  mtfEnabled: String(process.env.TG_MTF_ENABLED || 'true').toLowerCase() !== 'false',
  requireOosPositive: String(process.env.TG_REQUIRE_OOS || 'true').toLowerCase() !== 'false',
  minBacktestTrades: Math.max(1, Number(process.env.TG_MIN_BT_TRADES || 2)),
  enableReversals: String(process.env.TG_ENABLE_REVERSALS || 'true').toLowerCase() !== 'false',
  minScoreLong: Number(process.env.TG_MIN_SCORE_LONG || process.env.TG_MIN_SCORE || 66),
  minScoreShort: Number(process.env.TG_MIN_SCORE_SHORT || 72),
  minOiTrend: Number(process.env.TG_MIN_OI_TREND || 0.35),
  minPhase: String(process.env.TG_MIN_PHASE || 'F3').toUpperCase(),
  requireLtbBreak: String(process.env.TG_REQUIRE_LTB || 'false').toLowerCase() === 'true',
  requireMedian20: String(process.env.TG_REQUIRE_MEDIAN20 || 'true').toLowerCase() !== 'false',
  minTakerRatio: Number(process.env.TG_MIN_TAKER_RATIO || 1.06),
  useLiquidityFilter: String(process.env.TG_USE_LIQUIDITY || 'true').toLowerCase() !== 'false',
  minCorridorRR: Number(process.env.TG_MIN_CORRIDOR_RR || 1.25),
  maxStopPct: Math.max(0.8, Math.min(9.5, Number(process.env.TG_MAX_STOP_PCT || 3.2))),
  minStopPct: Math.max(0.4, Math.min(3.0, Number(process.env.TG_MIN_STOP_PCT || 0.8))),
  leverage: Math.max(1, Math.min(50, Number(process.env.TG_PRESET_LEVERAGE || 10))),
  partialTakePct: Math.max(10, Math.min(50, Number(process.env.TG_PARTIAL_PCT || 25))),
  partialTriggerRoePct: Math.max(5, Number(process.env.TG_PARTIAL_ROE_PCT || 20)),
  beTriggerRoePct: Math.max(4, Number(process.env.TG_BE_ROE_PCT || 12)),
  beAtrMult: Math.max(0.6, Math.min(2.2, Number(process.env.TG_BE_ATR_MULT || 1.15))),
  maxHoldHours: Math.max(4, Math.min(72, Number(process.env.TG_MAX_HOLD_HOURS || 24))),
  autoTightenVacuum: String(process.env.TG_AUTO_TIGHTEN_VACUUM || 'true').toLowerCase() !== 'false',
  maxOpenPositions: Math.max(1, Number(process.env.TG_MAX_OPEN || 6)),
  maxOpenLong: Math.max(1, Number(process.env.TG_MAX_OPEN_LONG || 4)),
  maxOpenShort: Math.max(0, Number(process.env.TG_MAX_OPEN_SHORT || 2)),
  cooldownMin: Math.max(10, Number(process.env.TG_COOLDOWN_MIN || 45)),
  beReentryCooldownMin: Math.max(3, Number(process.env.TG_BE_REENTRY_MIN || 5)),
  mlEnabled: String(process.env.TG_ML_ENABLED || 'true').toLowerCase() !== 'false',
  mlMinProb: Math.max(20, Math.min(85, Number(process.env.TG_ML_MIN_PROB || 45))),
  mlAutoTightenLosingSide: String(process.env.TG_ML_AUTO_TIGHTEN || 'true').toLowerCase() !== 'false',
  enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
  notifyEntry: true,
  notifyPartialBe: true,
  notifyVacuum: true,
  notifyClose: true,
  notifyStatusChange: true
};

const FEATURE_NAMES = ['OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT', 'Forca_vs_BTC', 'RSI_Reversao', 'OOS_Engine', 'WinRate_Engine'];
const ENGINE_LOAD_ORDER = [
  'js/ml/feature-vec16.js', 'js/ml/pattern-scorer.js', 'js/market/indicators.js',
  'js/market/market-feeds.js', 'js/market/feature-matrix.js', 'js/strategy/surf-exit.js',
  'js/strategy/wyckoff-catalog.js', 'js/strategy/adaptive-leverage-risk.js', 'js/strategy/institutional-trap-engine.js', 'js/strategy/backtest-engine.js', 'js/strategy/futures-6pillars-enhancer.js'
];
const FIVE_NEW_MODULES_ORDER = [
  'js/strategy/phases-f1-f6.js', 'js/market/trendlines-ltb.js', 'js/strategy/btc-regime-bots.js',
  'js/ui/forca-btc-lenses.js', 'js/ui/curadoria-c1c3.js'
];

let LIQ_MOD = null;
try { LIQ_MOD = require('./liquidity-24x7.js'); } catch (_) { LIQ_MOD = null; }

let CACHED_SANDBOX = null, CACHED_ENGINE = null;
let CACHED_ENGINE_INFO = { loaded: false, version: 'N/A', files: [], modules: [] };
let CACHED_BRAIN_16D = { ts: 0, payload: null };
let CACHED_C3_CLOUD = { ts: 0, set: new Set() };
const ALPHA_REGISTRY = {
  loaded: false, loading: false, ts: 0, source: 'init',
  officialBases: new Set(), perpOnlySyms: new Set(), alphaSubTypeSyms: new Set(), onboardMap: new Map()
};
const KLINE_CACHE = new Map(), PREV_EB5_MAP = new Map(), FLIPPED_EB5_TS = new Map();

function log(tag, msg) { console.log(`[${new Date().toISOString().slice(11, 19)}] [TG-BOT-v4.3:${tag}] ${msg}`); }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function clamp(v, lo, hi) { const n = Number(v); return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n)); }
function fmtSigned(v, d = 2, suf = '') { const n = Number(v) || 0; return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`; }
function cleanBaseToken(sym) { return String(sym || '').toUpperCase().replace(/(USDT|USDC|BUSD|FDUSD)$/, '').replace(/^(1000000|100000|10000|1000|100)/, ''); }

function numScalar(v, fb = null) {
  if (Array.isArray(v)) {
    if (!v.length) return fb;
    const last = v[v.length - 1], n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
    return Number.isFinite(n) ? n : fb;
  }
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fb;
}

function fmtPrice(p) {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 1000) return n.toFixed(2);
  if (n >= 10) return n.toFixed(3);
  if (n >= 1) return n.toFixed(4);
  return n >= 0.01 ? n.toFixed(5) : n.toFixed(6);
}

function calcEmaSeries(arr, period) {
  const n = Array.isArray(arr) ? arr.length : 0, out = new Array(n).fill(0);
  if (!n) return out;
  const k = 2 / (period + 1);
  let prev = Number(arr[0]) || 0;
  out[0] = prev;
  for (let i = 1; i < n; i++) { const v = Number(arr[i]); prev = Number.isFinite(v) ? (v * k + prev * (1 - k)) : prev; out[i] = prev; }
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
        if (cloudCfg.enabledBots && typeof cloudCfg.enabledBots === 'object') m.enabledBots = Object.assign({}, ENV_DEFAULTS.enabledBots, cloudCfg.enabledBots);
        continue;
      }
      if (cloudCfg[k] !== undefined && cloudCfg[k] !== null && cloudCfg[k] !== '') m[k] = cloudCfg[k];
    }
    if (cloudCfg.direction && !cloudCfg.sideMode) m.sideMode = String(cloudCfg.direction).toUpperCase();
    if (cloudCfg.manualCommand && typeof cloudCfg.manualCommand === 'object') m.manualCommand = cloudCfg.manualCommand;
    if (typeof cloudCfg.onlyBinanceAlpha === 'boolean') m.onlyBinanceAlpha = cloudCfg.onlyBinanceAlpha;
    if (typeof cloudCfg.paused === 'boolean') m.paused = cloudCfg.paused;
    else if (typeof cloudCfg.botActive === 'boolean') m.paused = !cloudCfg.botActive;
    else if (typeof cloudCfg.enabled === 'boolean') m.paused = !cloudCfg.enabled;
  }
  m.paused = Boolean(m.paused); m.botActive = !m.paused; m.enabled = !m.paused;
  m.onlyAltsRoot = m.onlyAltsRoot !== false;
  m.onlyBinanceAlpha = Boolean(m.onlyBinanceAlpha);
  m.maxDistEma29Pct = clamp(m.maxDistEma29Pct, 1.0, 14.0);
  const sm = String(m.sideMode || 'BOTH').toUpperCase();
  m.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  m.engineTf = ['5m', '15m', '1h'].includes(String(m.engineTf)) ? String(m.engineTf) : '15m';
  m.engineCandlesLimit = clamp(Number(m.engineCandlesLimit) || 360, 120, 500);
  m.engineMaxCandidates = clamp(Number(m.engineMaxCandidates) || 10, 4, 16);
  m.minPhase = ['ANY', 'F2', 'F3', 'F4'].includes(String(m.minPhase).toUpperCase()) ? String(m.minPhase).toUpperCase() : 'F3';
  m.maxStopPct = clamp(m.maxStopPct, 0.8, 9.5); m.minStopPct = clamp(m.minStopPct, 0.4, m.maxStopPct);
  m.leverage = clamp(m.leverage, 1, 50); m.partialTakePct = clamp(m.partialTakePct, 10, 50);
  m.partialTriggerRoePct = clamp(m.partialTriggerRoePct, 5, 150); m.beTriggerRoePct = clamp(m.beTriggerRoePct, 4, 60);
  m.beAtrMult = clamp(Number(m.beAtrMult) || 1.15, 0.6, 2.2);
  m.maxHoldHours = clamp(m.maxHoldHours, 4, 72); m.minTakerRatio = clamp(m.minTakerRatio, 1.0, 2.5);
  m.cooldownSec = Math.max(600, Number(m.cooldownMin || 45) * 60);
  m.beReentrySec = Math.max(180, Number(m.beReentryCooldownMin || 5) * 60);
  return m;
}

async function fbReq(pathName, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const clean = String(pathName || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  try {
    const opts = { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(12000) };
    if (bodyObj !== null && method !== 'GET') opts.body = JSON.stringify(bodyObj);
    const res = await fetch(`${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${authQ}`, opts);
    return res.ok ? await res.json() : null;
  } catch (_) { return null; }
}

/* =========================================================================
 * 1. REGISTRO BINANCE ALPHA & TELEMETRIA FIEL DE HFT/MTF (SEM 30M)
 * ========================================================================= */
function hydrateAlphaFromPackage(pkg, srcTag) {
  if (!pkg || typeof pkg !== 'object') return false;
  let added = 0;
  const loadSet = (src, dest, isBase) => {
    if (Array.isArray(src)) src.forEach((x) => { const v = String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v) { dest.add(isBase ? v : (v.endsWith('USDT') ? v : `${v}USDT`)); added++; } });
    else if (src && typeof src === 'object') Object.keys(src).forEach((x) => { if (src[x]) { const v = x.toUpperCase(); dest.add(isBase ? v : (v.endsWith('USDT') ? v : `${v}USDT`)); added++; } });
  };
  loadSet(pkg.officialBases, ALPHA_REGISTRY.officialBases, true);
  loadSet(pkg.perpOnlySyms, ALPHA_REGISTRY.perpOnlySyms, false);
  loadSet(pkg.alphaSubTypeSyms, ALPHA_REGISTRY.alphaSubTypeSyms, false);
  if (added > 0) {
    ALPHA_REGISTRY.loaded = true;
    ALPHA_REGISTRY.ts = Number(pkg.updatedAt || Date.now());
    ALPHA_REGISTRY.source = srcTag || pkg.source || 'firebase';
    return true;
  }
  return false;
}

async function ensureAlphaRegistryCached(force = false) {
  if (ALPHA_REGISTRY.loading) return ALPHA_REGISTRY;
  if (!force && ALPHA_REGISTRY.loaded && (Date.now() - ALPHA_REGISTRY.ts) < ALPHA_TTL_MS) return ALPHA_REGISTRY;
  ALPHA_REGISTRY.loading = true;
  try {
    const cloudPkg = await fbReq('binance_alpha_registry', 'GET');
    if (cloudPkg && hydrateAlphaFromPackage(cloudPkg, 'firebase-cloud') && !force && (Date.now() - ALPHA_REGISTRY.ts) < ALPHA_TTL_MS) {
      return ALPHA_REGISTRY;
    }
    const [fapiInfo, spotInfo] = await Promise.all([
      fetch('https://fapi.binance.com/fapi/v1/exchangeInfo', { signal: AbortSignal.timeout(7000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('https://data-api.binance.vision/api/v3/exchangeInfo', { signal: AbortSignal.timeout(7000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    ]);
    const spotBases = new Set();
    if (spotInfo && Array.isArray(spotInfo.symbols)) {
      for (const s of spotInfo.symbols) {
        if (s?.status === 'TRADING' && (s.quoteAsset === 'USDT' || s.quoteAsset === 'USDC')) {
          const b = String(s.baseAsset || '').toUpperCase().replace(/^(1000000|100000|10000|1000|100)/, '');
          if (b) spotBases.add(b);
        }
      }
    }
    if (fapiInfo && Array.isArray(fapiInfo.symbols)) {
      for (const s of fapiInfo.symbols) {
        if (s?.status !== 'TRADING' || s.contractType !== 'PERPETUAL' || s.quoteAsset !== 'USDT') continue;
        const sym = String(s.symbol || '').toUpperCase();
        const base = cleanBaseToken(sym);
        if (Number(s.onboardDate) > 0) ALPHA_REGISTRY.onboardMap.set(sym, Number(s.onboardDate));
        if (spotBases.size > 50 && !spotBases.has(base) && !LEGACY_NON_ALPHA_BASES.has(base)) ALPHA_REGISTRY.perpOnlySyms.add(sym);
        const subT = Array.isArray(s.underlyingSubType) ? s.underlyingSubType.join(',').toUpperCase() : '';
        if (subT && /(ALPHA|PRE|MEME|SEED|NEW)/i.test(subT) && !LEGACY_NON_ALPHA_BASES.has(base)) ALPHA_REGISTRY.alphaSubTypeSyms.add(sym);
      }
    }
    if (ALPHA_REGISTRY.perpOnlySyms.size > 0 || ALPHA_REGISTRY.officialBases.size > 0) {
      ALPHA_REGISTRY.loaded = true;
      ALPHA_REGISTRY.ts = Date.now();
      ALPHA_REGISTRY.source = 'fapi-perponly';
    }
  } catch (_) {} finally {
    ALPHA_REGISTRY.loading = false;
  }
  return ALPHA_REGISTRY;
}

function classifyBinanceAlphaCoin(sym, oiUsdHint = 0) {
  const cleanSym = String(sym || '').toUpperCase();
  if (!cleanSym || NO_SURF_SYMBOLS.has(cleanSym)) return { isAlpha: false, isPerpOnly: false, badge: '' };
  const base = cleanBaseToken(cleanSym);
  if (LEGACY_NON_ALPHA_BASES.has(base)) return { isAlpha: false, isPerpOnly: false, badge: '' };

  const isOfficial = ALPHA_REGISTRY.officialBases.has(base);
  const isPerpOnly = ALPHA_REGISTRY.perpOnlySyms.has(cleanSym);
  const isSub = ALPHA_REGISTRY.alphaSubTypeSyms.has(cleanSym);
  const onboardTs = ALPHA_REGISTRY.onboardMap.get(cleanSym) || 0;
  const ageDays = onboardTs > 0 ? Math.floor((Date.now() - onboardTs) / 86400000) : null;
  const isFresh = ageDays !== null && ageDays >= 0 && ageDays <= 150 && (oiUsdHint <= 0 || oiUsdHint <= 32e6);

  if (isOfficial && isPerpOnly) return { isAlpha: true, isPerpOnly: true, badge: '🟡 ALPHA·PERP' };
  if (isOfficial) return { isAlpha: true, isPerpOnly: false, badge: '🟡 ALPHA' };
  if (isPerpOnly) return { isAlpha: true, isPerpOnly: true, badge: '🟡 ALPHA·PERP' };
  if (isSub || isFresh) return { isAlpha: true, isPerpOnly: false, badge: '🟡 ALPHA·NEW' };
  if (!ALPHA_REGISTRY.loaded && oiUsdHint > 0 && oiUsdHint <= 22e6) return { isAlpha: true, isPerpOnly: false, badge: '🟡 ALPHA~' };
  return { isAlpha: false, isPerpOnly: false, badge: '' };
}

function extractMtfAccumulation(c) {
  const r5 = Math.round(Math.max(numScalar(c?.['range_level:5m'], 0) || 0, numScalar(c?.['range_level:1m'], 0) || 0));
  const r15 = Math.round(Math.max(numScalar(c?.['range_level:15m'], 0) || 0, numScalar(c?.['range_level:30m'], 0) || 0));
  const r1h = Math.round(numScalar(c?.['range_level:1h'], 0) || 0);
  const r4h = Math.round(numScalar(c?.['range_level:4h'], 0) || 0);
  const maxRng = Math.max(r5, r15, r1h, r4h);
  const badges = [];
  if (r4h >= 3) badges.push(`4H·R${r4h}`);
  if (r1h >= 3) badges.push(`1H·R${r1h}`);
  if (r15 >= 3) badges.push(`15M·R${r15}`);
  if (!badges.length && r5 >= 3) badges.push(`5M·R${r5}`);
  return {
    r5, r15, r1h, r4h, maxRng,
    hasHtfAccum: Boolean(r15 >= 3 || r1h >= 3 || r4h >= 3),
    label: badges.length ? `📦 ${badges.slice(0, 2).join('+')}` : 'Fluxo Direto'
  };
}

function getEffectiveHftMetrics(c) {
  const trMin1 = numScalar(c?.['trades_minute:1m'], null);
  const trMin5 = numScalar(c?.['trades_minute:5m'], null);
  const trMin30 = numScalar(c?.['trades_minute:30m'], null);
  const trades1D = numScalar(c?.['trades:1D'], null);
  const tps1Raw = numScalar(c?.['trades_second:1m'] ?? c?.trades_second, null);
  const tps5Raw = numScalar(c?.['trades_second:5m'], null);
  const tps30Raw = numScalar(c?.['trades_second:30m'], null);

  const tps1 = tps1Raw !== null && tps1Raw > 0 ? tps1Raw : (trMin1 !== null && trMin1 > 0 ? trMin1 / 60 : 0);
  const tps5 = tps5Raw !== null && tps5Raw > 0 ? tps5Raw : (trMin5 !== null && trMin5 > 0 ? trMin5 / 60 : tps1);
  const tps1dAvg = trades1D !== null && trades1D > 0 ? trades1D / 86400 : 0;
  const tps30 = tps30Raw !== null && tps30Raw > 0 ? tps30Raw : (trMin30 !== null && trMin30 > 0 ? trMin30 / 60 : 0);

  const burst = Math.max(tps1, tps5 * 0.92);
  const refs = [tps30, tps1dAvg, tps5].filter((x) => Number.isFinite(x) && x > 0);
  const calmBase = Math.max(0.30, refs.length ? Math.min(...refs) : (tps1 || 1));
  const preR = numScalar(c?.__tpsRatio, 0) || 0;
  const tpsRatio = Number(Math.max(preR, burst / calmBase).toFixed(2));
  const maxTl = Math.max(
    numScalar(c?.['trades_level:1m'], 0) || 0,
    numScalar(c?.['trades_level:5m'], 0) || 0,
    numScalar(c?.['trades_level:15m'], 0) || 0,
    numScalar(c?.['trades_level:1h'], 0) || 0
  );
  return { tps1: Number(tps1.toFixed(1)), trMin1: trMin1 || Math.round(tps1 * 60), tpsRatio, maxTl };
}

async function resolveChatIdIfMissing() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || TELEGRAM_BOT_TOKEN || '').trim();
  if (TELEGRAM_CHAT_ID || !token) return TELEGRAM_CHAT_ID;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=10`, { signal: AbortSignal.timeout(10000) });
    const data = await res.json();
    if (data?.ok && Array.isArray(data.result)) {
      for (let i = data.result.length - 1; i >= 0; i--) {
        const chat = data.result[i]?.message?.chat || data.result[i]?.channel_post?.chat || data.result[i]?.my_chat_member?.chat;
        if (chat?.id) { TELEGRAM_CHAT_ID = String(chat.id); return TELEGRAM_CHAT_ID; }
      }
    }
  } catch (_) {}
  return '';
}

async function sendTelegramMessage(htmlText) {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return false;
  const chatId = String(process.env.TELEGRAM_CHAT_ID || TELEGRAM_CHAT_ID || '').trim() || (await resolveChatIdIfMissing());
  if (!chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: htmlText, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) { log('TG-WARN', `HTTP ${res.status}: ${data.description || 'erro'}`); return false; }
    return true;
  } catch (err) { log('TG-ERR', err?.message || String(err)); return false; }
}

function loadRealEngineInVm() {
  if (CACHED_ENGINE && CACHED_SANDBOX) return CACHED_ENGINE;
  const repoRoot = path.resolve(__dirname, '..'), memStore = new Map();
  const sandbox = {
    console, Math, Date, Number, String, Boolean, Array, Object, JSON, Map, Set, RegExp,
    Error, TypeError, RangeError, Promise, parseFloat, parseInt, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    fetch: typeof fetch === 'function' ? fetch : undefined,
    AbortController: typeof AbortController === 'function' ? AbortController : undefined,
    localStorage: {
      getItem: (k) => (memStore.has(String(k)) ? memStore.get(String(k)) : null),
      setItem: (k, v) => memStore.set(String(k), String(v)),
      removeItem: (k) => memStore.delete(String(k)),
      clear: () => memStore.clear()
    },
    CustomEvent: function CustomEvent(t, o) { this.type = t; this.detail = o?.detail; },
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true,
    document: undefined
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const loadedFiles = [], loadedMods = [];
  for (const rel of ENGINE_LOAD_ORDER) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) continue;
    try { vm.runInContext(fs.readFileSync(abs, 'utf8'), sandbox, { filename: rel, timeout: 5000 }); loadedFiles.push(rel); }
    catch (err) { log('VM-ERR', `${rel}: ${err.message}`); }
  }
  for (const rel of FIVE_NEW_MODULES_ORDER) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) continue;
    try { vm.runInContext(fs.readFileSync(abs, 'utf8'), sandbox, { filename: rel, timeout: 5000 }); loadedMods.push(path.basename(rel)); }
    catch (err) { log('VM-MOD-WARN', `${rel}: ${err.message}`); }
  }
  CACHED_SANDBOX = sandbox;
  const eng = sandbox.EncryptosBacktestEngine;
  if (eng && typeof eng.runFullOptimization === 'function') {
    CACHED_ENGINE = eng;
    CACHED_ENGINE_INFO = { loaded: true, version: String(eng.VERSION || '5.2.0'), files: loadedFiles, modules: loadedMods };
    log('VM-OK', `Engine Real v${CACHED_ENGINE_INFO.version} (${loadedFiles.length} core + [${loadedMods.join(', ')}] + Liq6Ex:${Boolean(LIQ_MOD)})`);
  }
  return CACHED_ENGINE;
}

function unpackStandardizedCoins(stdLatest) {
  if (!stdLatest || typeof stdLatest !== 'object') return {};
  const curated = (stdLatest.coins && typeof stdLatest.coins === 'object') ? stdLatest.coins : ((stdLatest.data && typeof stdLatest.data === 'object') ? stdLatest.data : {});
  const nativeList = Array.isArray(stdLatest?.stagesSummary?.nativeTopOrder) ? stdLatest.stagesSummary.nativeTopOrder : [];
  const nativeRankMap = new Map();
  nativeList.forEach((s, idx) => nativeRankMap.set(String(s).toUpperCase(), idx + 1));

  const out = {};
  let ord = 0;
  for (const [k, v] of Object.entries(curated)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sym = String(k).toUpperCase();
      if (sym.endsWith('USDT')) {
        ord++;
        out[sym] = { ...v, __panelRank: Number(v.__panelRank || nativeRankMap.get(sym) || ord) };
      }
    }
  }
  const mat = stdLatest.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    for (let i = 0; i < mat.cols.length; i++) idx[mat.cols[i]] = i;
    const g = (arr, col, fb = null) => { const p = idx[col]; return (p !== undefined && p < arr.length && Number.isFinite(Number(arr[p]))) ? Number(arr[p]) : fb; };
    const colMap = {
      p: 'price', c1d: 'price_change:1D', oi5: 'oi:5m', oiTr5: 'oi_trend:5m', oiTr4h: 'oi_trend:4h',
      lsr5: 'lsr:5m', lsrTr5: 'lsr_trend:5m', lsrTr4h: 'lsr_trend:4h', tps1: 'trades_second:1m',
      tps5: 'trades_second:5m', tps30: 'trades_second:30m', tpsR: '__tpsRatio', tl1: 'trades_level:1m', tl5: 'trades_level:5m',
      e1: 'exp:1m', e5: 'exp:5m', e15: 'exp:15m', e1h: 'exp:1h', e4h: 'exp:4h',
      eb1: 'exp_btc:1m', eb5: 'exp_btc:5m', eb15: 'exp_btc:15m', eb1h: 'exp_btc:1h', eb4h: 'exp_btc:4h',
      rsi1: 'rsi:1m', rsi5: 'rsi:5m', rsi15: 'rsi:15m',
      rng5: 'range_level:5m', rng15: 'range_level:15m', rng1h: 'range_level:1h', rng4h: 'range_level:4h',
      em5: 'ema_trend:5m', em1h: 'ema_trend:1h', stg: '__stage', stgSc: '__stageScore', sc4p: '__classic4P'
    };
    for (const [symRaw, row] of Object.entries(mat.rows)) {
      if (!Array.isArray(row) || !row.length) continue;
      const up = String(symRaw).toUpperCase(), sym = up.endsWith('USDT') ? up : `${up}USDT`;
      const p = g(row, 'p', 0);
      if (!p || p <= 0) continue;
      if (!out[sym]) { ord++; out[sym] = { __panelRank: nativeRankMap.get(sym) || ord }; }
      const c = out[sym];
      for (const [mc, dest] of Object.entries(colMap)) { if (c[dest] === undefined) c[dest] = g(row, mc, dest === 'lsr:5m' ? 1.45 : 0); }
      if (!c.__session) c.__session = { hEb: g(row, 'hEb', 0), pkEb: g(row, 'pkEb', 0), hOi: g(row, 'hOi', 0), hRng: g(row, 'hRng', 0), hHft: g(row, 'hHft', 0), cooled: Boolean(g(row, 'cool', 0)) };
    }
  }
  const now = Date.now(), btcE5 = numScalar(out.BTCUSDT?.['exp:5m'], 0) || 0;
  for (const [sym, c] of Object.entries(out)) {
    let eb = numScalar(c['exp_btc:5m'], null);
    if ((eb === null || eb === 0) && sym !== 'BTCUSDT') {
      const e5 = numScalar(c['exp:5m'], 0) || 0;
      if (e5 !== 0 || btcE5 !== 0) { eb = Number((e5 - btcE5).toFixed(2)); c['exp_btc:5m'] = eb; }
    }
    const ebVal = eb || 0;
    if (PREV_EB5_MAP.has(sym) && PREV_EB5_MAP.get(sym) <= 0 && ebVal > 0.1) FLIPPED_EB5_TS.set(sym, now);
    PREV_EB5_MAP.set(sym, ebVal);
  }
  if (CACHED_SANDBOX) CACHED_SANDBOX.__ENCRYPTOS_CLOUD_LATEST__ = { ts: now, coins: out, matrix: stdLatest.matrix || null };
  return out;
}

function getEffectiveOiTrend(coinObj) {
  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, null);
  const oi15 = numScalar(coinObj?.['oi_trend:15m'], null);
  if (oi5 !== null && oi5 !== 0) return oi5;
  if (oi15 !== null && oi15 !== 0) return oi15;
  return Number(((numScalar(coinObj?.['oi_trend:4h'], 0) || 0) * 0.22).toFixed(2));
}

/* =========================================================================
 * 2. FUNIL TOP 10 -> TOP 5 (TRIDENTE HFT+OI+BTC + BASE MTF + SÓ ALPHA)
 *    NÃO bane mais campeãs do Antigo Painel por __stage===4 ou alta no dia!
 * ========================================================================= */
function selectAltRootShortlist(stdCoins, top3Now, watchingMap, cfg, secondChanceMap, c3Set = null) {
  const top3Set = new Set((Array.isArray(top3Now) ? top3Now : []).map((x) => String(x?.s || '').toUpperCase()).filter((s) => s && !NO_SURF_SYMBOLS.has(s)));
  const pool = [], now = Date.now(), nowSec = Math.floor(now / 1000);

  for (const [sym, c] of Object.entries(stdCoins)) {
    if (!sym.endsWith('USDT') || NO_SURF_SYMBOLS.has(sym) || watchingMap?.[sym]) continue;
    if ((numScalar(c?.price, 0) || 0) <= 0) continue;

    const oiUsd = numScalar(c['oi:5m'], 0) || 0;
    const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd);
    if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) continue;

    const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 50) || 50;
    const rsi15 = numScalar(c['rsi:15m'], rsi5) || rsi5;
    const e1 = numScalar(c['exp:1m'], 0) || 0, e5 = numScalar(c['exp:5m'], e1) || 0;
    const chg1d = numScalar(c['price_change:1D'], 0) || 0;
    const oiEff = getEffectiveOiTrend(c), oiTr4h = numScalar(c['oi_trend:4h'], 0) || 0;
    const lsr5 = numScalar(c['lsr:5m'], 1.40) || 1.40, lsrTr5 = numScalar(c['lsr_trend:5m'], 0) || 0;
    const eb1 = numScalar(c['exp_btc:1m'], 0) || 0, eb5 = numScalar(c['exp_btc:5m'], 0) || 0;
    const eb15 = numScalar(c['exp_btc:15m'], eb5) || 0, eb1h = numScalar(c['exp_btc:1h'], eb15) || 0, eb4h = numScalar(c['exp_btc:4h'], eb1h) || 0;

    const hft = getEffectiveHftMetrics(c);
    const accum = extractMtfAccumulation(c);
    const sess = c.__session || {};
    const flipped = FLIPPED_EB5_TS.has(sym) && (now - FLIPPED_EB5_TS.get(sym) < 900000);
    const scRec = secondChanceMap?.[sym];
    const hasSecondChance = Boolean(scRec && (nowSec - Number(scRec.exitedAtSec || 0)) <= 5400);

    const hadFirstShot = Boolean(chg1d >= 5.5 || eb1h >= 1.5 || eb4h >= 1.5 || (sess.hEb || 0) >= 2 || (sess.pkEb || 0) >= 2.5);
    const hasSolidCause = Boolean(accum.hasHtfAccum || (accum.r5 >= 4 && hadFirstShot) || (sess.hRng || 0) >= 4);

    if (cfg.sideMode !== 'SHORT_ONLY') {
      // Tridente Explícito: HFT aceso + OI entrando + Mais forte que BTC (ou Second-Chance ativa)
      const hftOn = hft.maxTl >= 1 || hft.tpsRatio >= 1.18 || hft.trMin1 >= 750;
      const oiOn = oiEff > 0.12 || oiTr4h >= 4.0;
      const btcOn = eb5 > 0 || (eb1 > 0.15 && eb1h > 0) || flipped;
      const trendOn = e5 > 0 || e1 > 0.20 || (numScalar(c['ema_trend:5m'], 0) || 0) > 0;

      if (!hasSecondChance && (!hftOn || !oiOn || !btcOn || !trendOn)) continue;

      // Diferencia Movimento Real (c/ Acumulação MTF) de Movimento Falso (vela solta s/ base ou clímax extremo)
      const isNoCauseSpikeTrap = !hasSolidCause && (rsi5 > 72 || rsi15 > 73 || (chg1d >= 30 && rsi5 > 68));
      const isExtremeClimax = (rsi5 >= 78 && rsi15 >= 76) || (lsr5 >= 2.05 && lsrTr5 > 0.40 && oiEff < 0.4);
      if (isNoCauseSpikeTrap || isExtremeClimax) continue;
    }

    // Pontuação Tridente + Causa MTF + Respeito ao Pass-Through Nativo do F1 Copy
    const scHft = Math.min(28, (hft.tpsRatio >= 3.0 ? 18 : hft.tpsRatio >= 2.0 ? 15 : hft.tpsRatio >= 1.45 ? 12 : 8) + (hft.maxTl >= 2 ? 10 : hft.maxTl === 1 ? 6 : (hft.trMin1 >= 1000 ? 7 : 2)));
    const scOi = Math.min(28, (oiEff >= 5.0 ? 20 : oiEff >= 2.0 ? 17 : oiEff >= 0.5 ? 13 : 9) + (oiTr4h >= 4.0 ? 8 : oiTr4h >= 1.5 ? 5 : 0));
    const scBtc = Math.min(24, (eb5 >= 8.0 ? 14 : eb5 >= 3.0 ? 12 : eb5 >= 0.8 ? 9 : 6) + (eb1h >= 2.0 ? 6 : eb1h > 0 ? 4 : 0) + (eb4h > 0 || flipped ? 4 : 0));
    const triadScore = scHft + scOi + scBtc;

    const mtfBonus = Math.min(18, (accum.r4h >= 3 ? 12 : 0) + (accum.r1h >= 3 ? 10 : 0) + (accum.r15 >= 3 ? 9 : 0) + (!accum.hasHtfAccum && accum.r5 >= 4 ? 5 : 0) + (hadFirstShot && accum.hasHtfAccum ? 4 : 0));
    const lsrSqueeze = lsrTr5 < -0.20 || lsr5 <= 1.05;
    const panelRank = Number(c.__panelRank || 50);
    const nativeOrderBonus = panelRank <= 15 ? Math.max(2, 16 - panelRank) : 0;
    const inC3 = Boolean(c3Set && c3Set.has(sym));

    let rank = triadScore + mtfBonus + (lsrSqueeze ? 8 : 3) + nativeOrderBonus;
    rank += (alphaInfo.isAlpha ? (alphaInfo.isPerpOnly ? 12 : 8) : 0) + (inC3 ? 10 : 0) + (top3Set.has(sym) ? 8 : 0) + (hasSecondChance ? 22 : 0);

    const lens = String(cfg.preferredLens || 'raiz_auto');
    if ((lens === 'incubadora' && sess.cooled) || (lens === 'acordando' && flipped) || (lens === 'c2_c3' && (inC3 || alphaInfo.isAlpha))) rank += 15;

    pool.push({ sym, rank, triadScore, hasHtfAccum: accum.hasHtfAccum, isAlpha: alphaInfo.isAlpha });
  }

  pool.sort((a, b) => b.rank - a.rank);
  const top10 = pool.slice(0, Math.max(10, cfg.engineMaxCandidates));
  return top10.slice(0, cfg.engineMaxCandidates).map((x) => x.sym);
}

function dedupeCandlesAsc(list) {
  const map = new Map();
  for (let i = 0; i < list.length; i++) { const b = list[i]; if (b && Number.isFinite(b.time) && b.time > 0 && Number.isFinite(b.close) && b.close > 0) map.set(b.time, b); }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

async function fetchKlinesResilient(sym, tf = '15m', limit = 360) {
  const cleanSym = String(sym || '').toUpperCase(), cacheKey = `${cleanSym}:${tf}:${limit}`;
  const hit = KLINE_CACHE.get(cacheKey);
  if (hit && Date.now() - hit.ts < 40000) return hit.rows;

  const parseBin = (arr, mult = 1) => dedupeCandlesAsc(arr.map((k) => {
    const o = parseFloat(k[1]) * mult, h = parseFloat(k[2]) * mult, l = parseFloat(k[3]) * mult, c = parseFloat(k[4]) * mult;
    const vCoin = (parseFloat(k[5]) || 0) / mult, qv = parseFloat(k[7]) || (vCoin * c), trades = Number(k[8]) || 0;
    const tbCoin = (parseFloat(k[9]) || 0) / mult, tbQuote = parseFloat(k[10]) || (tbCoin * c);
    return {
      time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c,
      volume: qv > 0 ? qv : vCoin * c, rawVolCoin: vCoin, quoteVolume: qv, trades,
      takerBuyVol: qv > 0 ? (tbQuote > 0 ? tbQuote : qv * (c >= o ? 0.56 : 0.44)) : (tbCoin > 0 ? tbCoin * c : vCoin * c * 0.5)
    };
  }));
  const tryUrl = async (url, mult = 1) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(6500) });
      if (!r.ok) return [];
      const arr = await r.json();
      return (Array.isArray(arr) && arr.length >= 30) ? parseBin(arr, mult) : [];
    } catch (_) { return []; }
  };

  // Prioriza Futuros Perpétuos (fapi) p/ moedas Perp-Only / Binance Alpha como EDEN, INIT, POWER!
  const isPerpFirst = ALPHA_REGISTRY.perpOnlySyms.has(cleanSym) || cleanSym !== 'BTCUSDT';
  const fapiUrl = `https://fapi.binance.com/fapi/v1/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;
  const spotUrl = `https://data-api.binance.vision/api/v3/klines?symbol=${cleanSym}&interval=${tf}&limit=${limit}`;

  let rows = await tryUrl(isPerpFirst ? fapiUrl : spotUrl, 1);
  if (rows.length < 30) rows = await tryUrl(isPerpFirst ? spotUrl : fapiUrl, 1);
  if (rows.length < 30 && /^1000000[A-Z0-9]+USDT$/.test(cleanSym)) rows = await tryUrl(`https://data-api.binance.vision/api/v3/klines?symbol=${cleanSym.slice(7)}&interval=${tf}&limit=${limit}`, 1000000);
  else if (rows.length < 30 && /^1000[A-Z0-9]+USDT$/.test(cleanSym)) rows = await tryUrl(`https://data-api.binance.vision/api/v3/klines?symbol=${cleanSym.slice(4)}&interval=${tf}&limit=${limit}`, 1000);

  if (rows.length < 30) {
    try {
      const base = cleanSym.replace(/^1000+/, '').replace(/USDT$/, ''), barMap = { '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H' };
      const r = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${base}-USDT-SWAP&bar=${barMap[tf] || '15m'}&limit=${Math.min(limit, 300)}`, { signal: AbortSignal.timeout(6500) });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length >= 30) {
          rows = dedupeCandlesAsc(d.data.map((k) => {
            const o = parseFloat(k[1]), h = parseFloat(k[2]), l = parseFloat(k[3]), c = parseFloat(k[4]), v = (parseFloat(k[5]) || 1) * c;
            return { time: Math.floor(Number(k[0]) / 1000), open: o, high: h, low: l, close: c, volume: v, quoteVolume: v, trades: 100, takerBuyVol: v * (c >= o ? 0.56 : 0.44) };
          }));
        }
      }
    } catch (_) {}
  }
  if (rows.length >= 30) {
    KLINE_CACHE.set(cacheKey, { ts: Date.now(), rows });
    if (KLINE_CACHE.size > 130) KLINE_CACHE.delete(KLINE_CACHE.keys().next().value);
  }
  return rows;
}

async function fetchLivePriceFallback(sym) {
  const clean = String(sym || '').toUpperCase();
  const kl = await fetchKlinesResilient(clean, '5m', 32);
  if (kl.length > 0 && kl[kl.length - 1].close > 0) return kl[kl.length - 1].close;
  try {
    const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${encodeURIComponent(clean)}`, { signal: AbortSignal.timeout(4000) });
    if (r.ok) { const px = parseFloat((await r.json())?.price); if (Number.isFinite(px) && px > 0) return px; }
  } catch (_) {}
  return 0;
}

function calcClosedBarAnalytics(candles) {
  if (!Array.isArray(candles) || candles.length < 24) {
    return {
      median20: 0, ema9: 0, ema21: 0, ema29: 0, distEma29Pct: 0, shelfLow6: 0, sup24: 0, res24: 0, atr14: 0, atrPct: 1.0,
      aboveMedian20: true, belowMedian20: true, takerRatioLong: 1.2, takerRatioShort: 1.2,
      closedBarTakerLong: 1.2, closedBarTakerShort: 1.2, liveBarTakerLong: 1.0, liveBarTakerShort: 1.0,
      closedBarBull: true, closedBarBear: false, upperWickPct: 0, lowerWickPct: 0
    };
  }
  const closedIdx = candles.length - 2, bar = candles[closedIdx], liveBar = candles[candles.length - 1], curPx = liveBar.close;
  const closes = candles.map((c) => c.close);
  const ema9 = calcEmaSeries(closes, 9)[closedIdx] || bar.close;
  const ema21 = calcEmaSeries(closes, 21)[closedIdx] || bar.close;
  const ema29 = calcEmaSeries(closes, 29)[closedIdx] || bar.close;
  const distEma29Pct = ema29 > 0 ? Number((((curPx - ema29) / ema29) * 100).toFixed(2)) : 0;
  const atr14 = calcAtr14Value(candles, closedIdx);
  const atrPct = bar.close > 0 ? Number(((atr14 / bar.close) * 100).toFixed(3)) : 1.0;

  const win6 = candles.slice(Math.max(0, closedIdx - 5), closedIdx + 1);
  const shelfLow6 = Math.min(...win6.map((c) => c.low));
  const win20 = candles.slice(closedIdx - 19, closedIdx + 1);
  const sortedCloses = win20.map((c) => c.close).sort((a, b) => a - b);
  const median20 = (sortedCloses[9] + sortedCloses[10]) * 0.5;
  const avgVol20 = win20.reduce((s, c) => s + (c.volume || 0), 0) / 20;
  const win24 = candles.slice(Math.max(0, closedIdx - 23), closedIdx + 1);
  const res24 = Math.max(...win24.map((c) => c.high)), sup24 = Math.min(...win24.map((c) => c.low));

  let buySum3 = 0, sellSum3 = 0;
  for (let i = Math.max(0, closedIdx - 2); i <= closedIdx; i++) {
    const c = candles[i], tb = Math.max(0, Math.min(c.volume, c.takerBuyVol || (c.volume * 0.5)));
    buySum3 += tb; sellSum3 += Math.max(0, c.volume - tb);
  }
  const cbBuy = Math.max(0, Math.min(bar.volume, bar.takerBuyVol || (bar.volume * 0.5))), cbSell = Math.max(1e-9, bar.volume - cbBuy);
  const closedBarTakerLong = Number((cbBuy / cbSell).toFixed(2)), closedBarTakerShort = cbBuy > 0 ? Number((cbSell / cbBuy).toFixed(2)) : 1.5;

  let liveBarTakerLong = 0, liveBarTakerShort = 0;
  if ((liveBar.volume || 0) >= Math.max(1e-9, avgVol20 * 0.40)) {
    const lbBuy = Math.max(0, Math.min(liveBar.volume, liveBar.takerBuyVol || (liveBar.volume * 0.5))), lbSell = Math.max(1e-9, liveBar.volume - lbBuy);
    liveBarTakerLong = Number((lbBuy / lbSell).toFixed(2)); liveBarTakerShort = lbBuy > 0 ? Number((lbSell / lbBuy).toFixed(2)) : 1.5;
  }

  const span = Math.max(1e-12, bar.high - bar.low);
  return {
    closedBar: bar, liveBar, median20, ema9, ema21, ema29, distEma29Pct, shelfLow6, res24, sup24, atr14, atrPct,
    aboveMedian20: bar.close >= median20 || curPx >= median20 * 1.001,
    belowMedian20: bar.close <= median20 || curPx <= median20 * 0.999,
    takerRatioLong: sellSum3 > 0 ? Number((buySum3 / sellSum3).toFixed(2)) : 1.5,
    takerRatioShort: buySum3 > 0 ? Number((sellSum3 / buySum3).toFixed(2)) : 1.5,
    closedBarTakerLong, closedBarTakerShort, liveBarTakerLong, liveBarTakerShort,
    closedBarBull: bar.close > bar.open, closedBarBear: bar.close < bar.open,
    upperWickPct: Number((((bar.high - Math.max(bar.open, bar.close)) / span) * 100).toFixed(1)),
    lowerWickPct: Number((((Math.min(bar.open, bar.close) - bar.low) / span) * 100).toFixed(1))
  };
}

async function evaluateBtcMacroRegime(stdCoins, prevRegime) {
  const [btc15, btc1h, btc4h] = await Promise.all([
    fetchKlinesResilient('BTCUSDT', '15m', 48), fetchKlinesResilient('BTCUSDT', '1h', 48), fetchKlinesResilient('BTCUSDT', '4h', 40)
  ]);
  const mod = CACHED_SANDBOX?.EncryptosBtcRegimeBots;
  if (mod?.buildMajorAssetSummary && mod?.evaluateBtcRegime) {
    const btcSum = mod.buildMajorAssetSummary('BTCUSDT', stdCoins.BTCUSDT || {}, btc15, btc1h, btc4h);
    const reg = mod.evaluateBtcRegime(btcSum, mod.computeMarketBreadth(stdCoins), { btcFunding: 0.0001, avgFunding: 0.0001 }, prevRegime);
    if (!Array.isArray(reg.bots) && mod.evaluateSubBots) reg.bots = mod.evaluateSubBots(reg);
    return reg;
  }
  const last15 = btc15[btc15.length - 1]?.close || numScalar(stdCoins.BTCUSDT?.price, 0);
  const ref30 = btc15[Math.max(0, btc15.length - 3)]?.close || last15;
  const chg30m = ref30 > 0 ? Number((((last15 - ref30) / ref30) * 100).toFixed(2)) : 0;
  const rsi15 = numScalar(stdCoins.BTCUSDT?.['rsi:5m'], 50) || 50, inAnyReset = rsi15 <= 35 || chg30m <= -1.2;
  return {
    code: inAnyReset ? 'RESET_ENTERING' : 'LATERAL', label: inAnyReset ? 'BTC ENTRANDO EM RESET' : 'Mercado lateral',
    inAnyReset, resetConfirmed: chg30m <= -1.5, chg30m, chg1h: chg30m, rsi15m: rsi15, rsi1h: rsi15, rsi4h: 50,
    blockedBotsCount: inAnyReset ? 5 : 0, totalBotsCount: 8,
    bots: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'].map((id) => ({ id, allowed: !inAnyReset || id === 'G5' || id === 'G6' }))
  };
}

function evaluatePhaseLadderReal(sym, coinObj, c5m, c15m, c1h, c4h) {
  const mod = CACHED_SANDBOX?.EncryptosPhasesF1F6;
  if (mod?.evaluateCoinPhases) {
    try {
      const res = mod.evaluateCoinPhases({ symbol: sym, coinEas: coinObj, candles5m: c5m, candles15m: c15m, candles1h: c1h, candles4h: c4h });
      if (res?.highestPhase) {
        return {
          phase: res.highestPhase, phaseName: res.verdictLabel || '', score: Number(res.score || 60),
          phases: res.phases || {}, metrics: res.metrics || {}, levels: res.levels || {}, shortBreakActive: Boolean(res.shortBreakActive)
        };
      }
    } catch (err) { log('F1F6-WARN', `${sym}: ${err.message}`); }
  }
  const rsi5 = numScalar(coinObj?.['rsi:5m'], 52) || 52, eb1h = numScalar(coinObj?.['exp_btc:1h'], 0) || 0, eb5m = numScalar(coinObj?.['exp_btc:5m'], 0) || 0;
  const phase = (eb1h > 0 && eb5m > 1.5 && rsi5 <= 70) ? 'F4' : ((eb1h >= 0 && eb5m > 0) ? 'F3' : (eb1h > 0 ? 'F2' : 'F1'));
  return { phase, phaseName: 'Escada Base', score: phase === 'F4' ? 84 : (phase === 'F3' ? 74 : 58), phases: {}, metrics: {}, levels: {} };
}

function evaluateAutoTrendlinesCausal(candles, tf) {
  const mod = CACHED_SANDBOX?.EncryptosTrendlinesLtb;
  if (mod?.computeAutoTrendlines && Array.isArray(candles) && candles.length >= 20) {
    try {
      const res = mod.computeAutoTrendlines(candles, tf, { strictBacktest: true });
      return { tf, ltb: res?.ltb || null, lta: res?.lta || null, brokenLtb: Boolean(res?.brokenLtb || res?.ltb?.broken), brokenLta: Boolean(res?.brokenLta || res?.lta?.broken) };
    } catch (_) {}
  }
  return { tf, ltb: null, lta: null, brokenLtb: false, brokenLta: false };
}

function evaluateEma46Plan4h(sym, c4h) {
  const mod = CACHED_SANDBOX?.EncryptosCuradoriaC1C3;
  if (mod?.computePlan4hFromCandles && Array.isArray(c4h) && c4h.length >= 24) {
    try { return mod.computePlan4hFromCandles(sym, c4h); } catch (_) {}
  }
  if (!Array.isArray(c4h) || c4h.length < 24) return null;
  const ci = c4h.length - 2, curPx = c4h[c4h.length - 1].close, ema46 = calcEmaSeries(c4h.map((x) => x.close), 46)[ci] || curPx;
  const pivs = [];
  for (let p = Math.max(2, ci - 60); p <= ci - 2; p++) {
    const l = c4h[p].low;
    if (l <= c4h[p - 1].low && l <= c4h[p - 2].low && l <= c4h[p + 1].low && l <= c4h[p + 2].low) pivs.push(l);
  }
  const lastLow = pivs.length ? pivs[pivs.length - 1] : c4h[ci].low, prevLow = pivs.length >= 2 ? pivs[pivs.length - 2] : null;
  return { ema46, stopPx: lastLow, hasHigherLow: Boolean(prevLow && lastLow > prevLow * 1.001), aboveEma46: curPx >= ema46 * 0.995, distToEma46Pct: ema46 > 0 ? Number((((curPx - ema46) / ema46) * 100).toFixed(1)) : 0 };
}

function createDefaultSideModel() {
  return { samples: 0, wins: 0, megaWins: 0, losses: 0, breakevens: 0, lossStreak: 0, totalRoePct: 0, bias: 0.15, weights: [0.55, 0.35, 0.40, 0.45, 0.45, 0.30, 0.50, 0.40], updatedAt: 0 };
}
function ensureMlModel(raw) {
  const m = (raw && typeof raw === 'object') ? raw : {};
  const norm = (s) => { const b = createDefaultSideModel(), o = Object.assign(b, s && typeof s === 'object' ? s : {}); if (!Array.isArray(o.weights) || o.weights.length !== FEATURE_NAMES.length) o.weights = b.weights.slice(); return o; };
  return { version: '4.3.0', featureNames: FEATURE_NAMES, long: norm(m.long), short: norm(m.short), symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {} };
}
function buildFeatureVec8FromEngine(side, coinObj, stats) {
  const isL = side === 'LONG', oiEff = getEffectiveOiTrend(coinObj), lsrVal = numScalar(coinObj?.['lsr:5m'], 1.0) || 1.0, lsr5 = numScalar(coinObj?.['lsr_trend:5m'], 0) || 0;
  const accum = extractMtfAccumulation(coinObj), hft = getEffectiveHftMetrics(coinObj);
  const eb5 = numScalar(coinObj?.['exp_btc:5m'], 0) || 0, rsi5 = numScalar(coinObj?.['rsi:5m'], 52) || 52;
  return [
    isL ? clamp((oiEff - 1.0) / 14.0, -1, 1) : clamp((-oiEff - 1.0) / 14.0, -1, 1),
    isL ? clamp((-lsr5 / 4.0) + (lsrVal < 1.35 ? 0.30 : -0.15), -1, 1) : clamp(((lsrVal - 1.85) * 1.4) + (lsr5 > 0 ? 0.25 : -0.15), -1, 1),
    clamp((accum.maxRng - 2.0) / 3.0, -0.5, 1), clamp((hft.tpsRatio - 1.0) / 0.9, -0.5, 1),
    isL ? clamp(eb5 / 5.0, -1, 1) : clamp(-eb5 / 5.0, -1, 1),
    isL ? clamp(1.0 - Math.abs(rsi5 - 57) / 22.0, -1, 1) : clamp(1.0 - Math.abs(rsi5 - 48) / 20.0, -1, 1),
    clamp((Number(stats?.oosNetPct) || 0) / 15.0, -1, 1), clamp(((Number(stats?.winRate) || 50) - 50) / 40.0, -1, 1)
  ].map((x) => Number(x.toFixed(3)));
}
function predictMlProb(mlModel, side, vec8, symbol, vec16, brain16d) {
  const b = side === 'SHORT' ? mlModel.short : mlModel.long;
  let z = Number(b.bias) || 0;
  for (let i = 0; i < FEATURE_NAMES.length; i++) z += (Number(vec8[i]) || 0) * (Number(b.weights[i]) || 0);
  const mem = mlModel.symbolMemory?.[symbol];
  if (mem && mem.losses >= 2 && mem.wins === 0) z -= 0.45; else if (mem && mem.wins >= 2 && mem.losses === 0) z += 0.25;
  const prob8 = Math.round((1 / (1 + Math.exp(-clamp(z, -6, 6)))) * 100);
  if (side === 'LONG' && brain16d?.isRealTrainedModel && Array.isArray(brain16d?.winModel?.weights) &&
      brain16d.winModel.weights.length === 16 && Array.isArray(vec16) && vec16.length === 16) {
    let z16 = Number(brain16d.winModel.bias) || 0;
    for (let j = 0; j < 16; j++) z16 += (Number(vec16[j]) || 0) * (Number(brain16d.winModel.weights[j]) || 0);
    const prob16 = Math.round((1 / (1 + Math.exp(-clamp(z16, -8, 8)))) * 100);
    return Math.round(prob16 * 0.58 + prob8 * 0.42);
  }
  return prob8;
}
function trainMlFromClosedTrade(mlModel, tradeRec) {
  if (!mlModel || !tradeRec || !Array.isArray(tradeRec.vec8) || tradeRec.vec8.length !== FEATURE_NAMES.length) return null;
  const b = mlModel[tradeRec.side === 'SHORT' ? 'short' : 'long'], roe = Number(tradeRec.roePct) || 0, mfe = Number(tradeRec.mfePct) || 0;
  let outcome = 'BE_SCRATCH', y = null, lr = 0.08;
  if (roe >= 25 || mfe >= 5.0) { outcome = 'MEGA_WIN'; y = 1.0; lr = 0.14; b.wins++; b.megaWins++; b.lossStreak = 0; }
  else if (roe >= 3.0) { outcome = 'WIN'; y = 1.0; lr = 0.09; b.wins++; b.lossStreak = 0; }
  else if (roe <= -3.5) { outcome = 'LOSS_TRAP'; y = 0.0; lr = 0.12; b.losses++; b.lossStreak = (b.lossStreak || 0) + 1; }
  else b.breakevens++;
  b.totalRoePct = Number(((b.totalRoePct || 0) + roe).toFixed(2)); b.updatedAt = Date.now();
  if (y !== null) {
    let z = Number(b.bias) || 0;
    for (let i = 0; i < FEATURE_NAMES.length; i++) z += tradeRec.vec8[i] * b.weights[i];
    const err = y - (1 / (1 + Math.exp(-clamp(z, -6, 6))));
    b.bias = Number(clamp(b.bias + lr * err * 0.5, -1.5, 1.5).toFixed(4));
    for (let i = 0; i < FEATURE_NAMES.length; i++) b.weights[i] = Number(clamp(b.weights[i] + lr * err * tradeRec.vec8[i] - 0.008 * (b.weights[i] - 0.35), -0.5, 2.2).toFixed(4));
    b.samples++;
    const pm = mlModel.symbolMemory[tradeRec.symbol] || { wins: 0, losses: 0, lastTs: 0 };
    if (y === 1.0) pm.wins++; else pm.losses++;
    pm.lastTs = Date.now(); mlModel.symbolMemory[tradeRec.symbol] = pm;
  }
  return outcome;
}

function assignSubBotTag(side, phaseObj, anyLtbBroken, distEma29Pct, coinObj, btcRegime) {
  const eb5 = numScalar(coinObj?.['exp_btc:5m'], 0) || 0, eb1h = numScalar(coinObj?.['exp_btc:1h'], 0) || 0;
  const accum = extractMtfAccumulation(coinObj);
  if (btcRegime?.inAnyReset && side === 'LONG' && eb5 > 1.5) return 'G5';
  if (anyLtbBroken) return 'G8';
  if (phaseObj?.phase === 'F4' || (accum.hasHtfAccum && eb1h > 1.2 && eb5 > 1.5)) return 'G7';
  if (accum.maxRng >= 4 || coinObj?.__session?.cooled) return 'G6';
  if (Math.abs(distEma29Pct) <= 2.2 && eb1h > 0) return 'G2';
  return 'G1';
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
 * 3. AUDITORIA PROFUNDA: ROTEADOR 3-ENGINES + BASE DINÂMICA MTF + TRIDENTE
 * ========================================================================= */
async function auditCandidateFull(sym, coinObj, btcCandlesTf, btcRegime, mlModel, cfg, extras = {}) {
  if (cfg.onlyAltsRoot && NO_SURF_SYMBOLS.has(sym)) return { signal: null, veto: 'major_excluida_surf', radarEntry: null };
  const oiUsd = numScalar(coinObj?.['oi:5m'], 0) || 0;
  const alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd);
  if (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha) return { signal: null, veto: 'nao_e_binance_alpha', radarEntry: null };

  const tf = cfg.engineTf;
  const [candlesTf, c5mRaw, c15mRaw, c1hRaw, c4h] = await Promise.all([
    fetchKlinesResilient(sym, tf, cfg.engineCandlesLimit),
    tf === '5m' ? Promise.resolve(null) : fetchKlinesResilient(sym, '5m', 110),
    tf === '15m' ? Promise.resolve(null) : fetchKlinesResilient(sym, '15m', 110),
    tf === '1h' ? Promise.resolve(null) : fetchKlinesResilient(sym, '1h', 110),
    fetchKlinesResilient(sym, '4h', 90)
  ]);
  const c5m = tf === '5m' ? candlesTf : (c5mRaw || []), c15m = tf === '15m' ? candlesTf : (c15mRaw || []), c1h = tf === '1h' ? candlesTf : (c1hRaw || []);
  const curPrice = candlesTf[candlesTf.length - 1]?.close || numScalar(coinObj?.price, 0);
  if (!candlesTf || candlesTf.length < 50 || curPrice <= 0) return { signal: null, veto: 'sem_candles', radarEntry: null };

  const eng = loadRealEngineInVm(), mode = cfg.sideMode === 'LONG_ONLY' ? 'IGNITION_LONG' : 'IGNITION_BOTH';
  let opt = null, closedLive = null;
  if (eng) {
    try {
      opt = eng.runFullOptimization({
        symbol: sym, tf, mode, candles: candlesTf, btcCandles: btcCandlesTf, eassetsSnapshot: coinObj,
        config: { leverage: cfg.leverage, stopMode: 'STRUCTURAL', beTriggerPct: cfg.beTriggerRoePct, totalCostPct: ROUNDTRIP_COST },
        autoRefinePerCoin: false
      });
      if (opt?.best && Array.isArray(opt.features) && opt.features.length >= 2 && typeof eng.evaluateLiveStatus === 'function') {
        const closedFeats = opt.features.slice(0, -1);
        if (opt.features.dataFeedMeta) closedFeats.dataFeedMeta = opt.features.dataFeedMeta;
        closedLive = eng.evaluateLiveStatus(opt.best, closedFeats, {
          symbol: sym, tf, mode, btcCandles: btcCandlesTf, eassetsSnapshot: coinObj,
          config: { leverage: cfg.leverage, stopMode: 'STRUCTURAL' }
        });
      }
    } catch (err) { log('ENG-ERR', `${sym}: ${err.message}`); }
  }

  const best = opt?.best || null, live = opt?.liveStatus || null;
  const feats = Array.isArray(opt?.features) ? opt.features : [];
  const fLive = feats.length ? feats[feats.length - 1] : null, fClosed = feats.length >= 2 ? feats[feats.length - 2] : fLive;
  const stats = best?.stats || { totalExec: 0, winRate: 50, netReturnPct: 0, oosNetPct: 0 };

  const phaseObj = evaluatePhaseLadderReal(sym, coinObj, c5m, c15m, c1h, c4h);
  const ltbTf = evaluateAutoTrendlinesCausal(candlesTf, tf);
  const ltb1h = c1h.length >= 20 ? evaluateAutoTrendlinesCausal(c1h, '1h') : ltbTf;
  const ltb4h = c4h.length >= 20 ? evaluateAutoTrendlinesCausal(c4h, '4h') : { brokenLtb: false };
  const anyLtbBroken = Boolean(ltbTf.brokenLtb || ltb1h.brokenLtb || ltb4h.brokenLtb);
  const plan4h = evaluateEma46Plan4h(sym, c4h);
  const barInfo = calcClosedBarAnalytics(candlesTf);

  const oiEff = getEffectiveOiTrend(coinObj);
  const lsrVal = numScalar(coinObj?.['lsr:5m'], 1.35) || 1.35, lsr5 = numScalar(coinObj?.['lsr_trend:5m'], 0) || 0;
  const hft = getEffectiveHftMetrics(coinObj);
  const tpsRatio = Number(Math.max(hft.tpsRatio, Number(fClosed?.tpsJumpRatio || 0), Number(fLive?.tpsJumpRatio || 0)).toFixed(2));
  const eb5 = numScalar(coinObj?.['exp_btc:5m'], 0) || 0, eb1h = numScalar(coinObj?.['exp_btc:1h'], 0) || 0, eb4h = numScalar(coinObj?.['exp_btc:4h'], eb1h) || 0;
  const chg1d = numScalar(coinObj?.['price_change:1D'], 0) || 0;
  const rsi5Eff = Number(phaseObj.metrics?.rsi5Eff ?? numScalar(coinObj?.['rsi:5m'], 52) ?? 52);
  const accum = extractMtfAccumulation(coinObj);
  const hadFirstShot = Boolean(chg1d >= 5.5 || eb1h >= 1.5 || eb4h >= 1.5 || (coinObj?.__session?.hEb || 0) >= 2);
  const hasSolidCause = Boolean(accum.hasHtfAccum || (accum.r5 >= 4 && hadFirstShot) || fClosed?.coiledFuel || fLive?.coiledFuel);

  const closedMid = barInfo.closedBar ? ((barInfo.closedBar.open + barInfo.closedBar.close) * 0.5) : curPrice;
  const closedTriggerIntact = Boolean(
    closedLive?.directTrigger &&
    ((closedLive?.livePlan?.side !== 'SHORT' && curPrice >= closedMid * 0.9985) ||
     (closedLive?.livePlan?.side === 'SHORT' && curPrice <= closedMid * 1.0015))
  );

  const rawPlan = live?.livePlan || (closedTriggerIntact ? closedLive?.livePlan : null) || live?.tacticalPlan || closedLive?.tacticalPlan || null;
  let side = rawPlan?.side ? (String(rawPlan.side).toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG') : 'LONG';
  if (cfg.sideMode === 'LONG_ONLY') side = 'LONG';
  if (cfg.sideMode === 'SHORT_ONLY') side = 'SHORT';

  // BASE DINÂMICA EM ESTRUTURA ASCENDENTE / ACUMULAÇÃO MTF (Cura do erro Base: 4.3 ATR!)
  const dynamicSupportPx = (hasSolidCause && barInfo.ema9 >= barInfo.ema21 * 0.997)
    ? Math.max(barInfo.shelfLow6, Math.min(barInfo.ema21, Number(fClosed?.decisionBoxLow || barInfo.shelfLow6)))
    : Number(fClosed?.decisionBoxLow || barInfo.sup24 || curPrice * 0.98);
  const effDistBaseAtr = barInfo.atr14 > 0
    ? Number((Math.max(0, curPrice - Math.max(dynamicSupportPx, barInfo.ema21)) / barInfo.atr14).toFixed(2))
    : Number(fLive?.distFromBaseAtr || 1.2);

  const triadPowerAlive = Boolean(
    side === 'LONG' && oiEff >= Math.min(0.25, cfg.minOiTrend) && (eb5 > 0 || eb1h > 0.8) &&
    (tpsRatio >= 1.20 || hft.maxTl >= 1 || hft.trMin1 >= 800)
  );
  const lsrSqueezePhase = (lsr5 < -0.20 || lsrVal <= 1.05) ? '🧲 LSR↓ Squeeze' : '⚡ Pré-Break LTB';

  // Teto elástico quando há Acumulação MTF (15m/1h/4h) + Tridente forte (libera POWER/EDEN e barra vela solta!)
  const maxDistAllowed = (accum.hasHtfAccum ? Math.max(6.2, cfg.maxDistEma29Pct * 1.45) : (phaseObj.phase === 'F4' ? Math.max(5.4, cfg.maxDistEma29Pct * 1.30) : cfg.maxDistEma29Pct)) + (alphaInfo.isAlpha ? 0.8 : 0);
  const maxRsiAllowed = (triadPowerAlive && hasSolidCause) ? 76 : 71;
  const isStretchedLong = side === 'LONG' && (
    (barInfo.distEma29Pct > maxDistAllowed && effDistBaseAtr > 3.1) ||
    rsi5Eff > maxRsiAllowed ||
    (!hasSolidCause && barInfo.distEma29Pct > cfg.maxDistEma29Pct)
  );

  // ROTEADOR PARALELO DAS 3 ENGINES (sincronizado com super-ensemble-panel.js v1.3)
  const boxHighRef = Number(fClosed?.decisionBoxHigh || barInfo.res24 || curPrice);
  const releaseBoxNow = Boolean(fClosed?.rangeReleaseUp || fClosed?.boxBreakoutUp || fLive?.rangeReleaseUp || fLive?.boxBreakoutUp || (hasSolidCause && curPrice >= boxHighRef * 0.999 && effDistBaseAtr <= 2.45));
  const reloadEmaNow = Boolean(fClosed?.wyckoffReaccumSweepLps || fLive?.wyckoffReaccumSweepLps || (hadFirstShot && barInfo.distEma29Pct >= -1.8 && barInfo.distEma29Pct <= 3.2 && barInfo.closedBarBull && curPrice >= barInfo.ema21 * 0.998));
  const sweepOrLtbNow = Boolean(anyLtbBroken || fClosed?.wyckoffSpringBull || fClosed?.boxSweepReclaimUp || fLive?.wyckoffSpringBull || fLive?.boxSweepReclaimUp || (barInfo.lowerWickPct >= 25 && barInfo.closedBarBull));

  const triggerE1 = Boolean(side === 'LONG' && !isStretchedLong && hasSolidCause && triadPowerAlive && releaseBoxNow);
  const triggerE2 = Boolean(side === 'LONG' && !isStretchedLong && hadFirstShot && triadPowerAlive && reloadEmaNow);
  const triggerE3 = Boolean(side === 'LONG' && !isStretchedLong && triadPowerAlive && sweepOrLtbNow);
  const chosenEngine = triggerE1 ? ENGINE_CATALOG.E1_BOX_IGNITION
    : (triggerE3 ? ENGINE_CATALOG.E3_SWEEP_LTB
      : (triggerE2 ? ENGINE_CATALOG.E2_RELOAD_INCUBATOR
        : (anyLtbBroken ? ENGINE_CATALOG.E3_SWEEP_LTB : (accum.hasHtfAccum ? ENGINE_CATALOG.E1_BOX_IGNITION : ENGINE_CATALOG.E2_RELOAD_INCUBATOR))));

  const liqSnap = cfg.useLiquidityFilter ? await resolveCoinLiquidityFast(sym, curPrice, lsr5, extras.liq24x7) : null;
  const subBotId = assignSubBotTag(side, phaseObj, anyLtbBroken, barInfo.distEma29Pct, coinObj, btcRegime);
  const botAllowedByRegime = !btcRegime?.bots || (btcRegime.bots.find((b) => b.id === subBotId)?.allowed !== false);
  const botEnabledByUser = cfg.enabledBots?.[subBotId] !== false;

  const entry = curPrice, maxDist = entry * ((alphaInfo.isAlpha ? Math.max(3.5, cfg.maxStopPct) : cfg.maxStopPct) / 100), minDist = entry * (cfg.minStopPct / 100);
  let rawStop = Number(rawPlan?.stop);
  if (side === 'LONG' && (!Number.isFinite(rawStop) || rawStop <= 0 || rawStop >= entry)) {
    const structBase = Math.min(barInfo.shelfLow6 || entry * 0.985, barInfo.ema21 || entry * 0.985) - (barInfo.atr14 * 0.22);
    rawStop = structBase > 0 && structBase < entry ? structBase : (entry - maxDist * 0.75);
  } else if (side === 'SHORT' && (!Number.isFinite(rawStop) || rawStop <= entry)) {
    rawStop = barInfo.res24 > entry ? barInfo.res24 : entry + maxDist * 0.75;
  }
  const stop = side === 'LONG' ? entry - clamp(Math.abs(entry - rawStop), minDist, maxDist) : entry + clamp(Math.abs(entry - rawStop), minDist, maxDist);

  const corridor = (cfg.useLiquidityFilter && LIQ_MOD && liqSnap?.ok)
    ? LIQ_MOD.evaluateEntryCorridor(side, entry, stop, liqSnap, cfg.minCorridorRR)
    : { allowed: true, reason: 'neutral', corridorRR: null };

  const fRef = closedTriggerIntact ? (fClosed || fLive) : (fLive || fClosed);
  const vec8 = buildFeatureVec8FromEngine(side, coinObj, stats);
  const mlProb = predictMlProb(mlModel, side, vec8, sym, fRef?.vec16, extras.brain16d);
  const liveScoreRef = Math.max(Number(live?.scoreLong || 0), closedTriggerIntact ? Number(closedLive?.scoreLong || 0) : 0);
  const baseScore = Number(side === 'LONG' ? (liveScoreRef || phaseObj.score || 64) : (live?.scoreShort ?? closedLive?.scoreShort ?? 58));

  const nowSec = Math.floor(Date.now() / 1000);
  const scRec = extras.secondChanceMap?.[sym];
  const isSecondChanceActive = Boolean(scRec && scRec.side === side && (nowSec - Number(scRec.exitedAtSec || 0)) <= 5400);
  const finalScore = clamp(Math.round(
    baseScore + (anyLtbBroken ? 7 : 0) + (accum.hasHtfAccum ? 6 : 0) +
    (alphaInfo.isAlpha ? 4 : 0) + (plan4h?.hasHigherLow && plan4h?.aboveEma46 ? 4 : 0) +
    (isSecondChanceActive ? 5 : 0) - (isStretchedLong ? 22 : 0)
  ), 15, 99);

  const effTaker = side === 'LONG'
    ? Number(Math.max(barInfo.takerRatioLong, barInfo.closedBarBull ? barInfo.closedBarTakerLong * 0.98 : 0, barInfo.liveBarTakerLong, Number(phaseObj.metrics?.takerBuyRatio || 0)).toFixed(2))
    : Number(Math.max(barInfo.takerRatioShort, barInfo.closedBarBear ? barInfo.closedBarTakerShort * 0.98 : 0, barInfo.liveBarTakerShort).toFixed(2));

  const postAbsorptionTakerOk = side === 'LONG'
    ? Boolean(effTaker >= cfg.minTakerRatio || (barInfo.closedBarBull && barInfo.closedBarTakerLong >= 1.04 && triadPowerAlive))
    : Boolean(effTaker >= cfg.minTakerRatio);

  const oosStandardPass = stats.totalExec >= cfg.minBacktestTrades && stats.oosNetPct > 0;
  const oosSilentCoilPass = hasSolidCause && stats.totalExec >= 1 && stats.netReturnPct > 0 && stats.winRate >= 50 && stats.oosNetPct >= -0.35;
  const oosTridentFreshPass = hasSolidCause && triadPowerAlive && stats.totalExec === 0; // Moeda recém-listada/acumulada onde este é o 1º rompimento
  const oosApproved = !cfg.requireOosPositive || oosStandardPass || oosSilentCoilPass || oosTridentFreshPass;

  const wyckoffStructureTrigger = side === 'LONG'
    ? Boolean(triggerE1 || triggerE2 || triggerE3 || fClosed?.rangeReleaseUp || fClosed?.boxSweepReclaimUp || fClosed?.wyckoffSpringBull || fLive?.rangeReleaseUp)
    : Boolean(fClosed?.rangeReleaseDown || fClosed?.boxSweepRejectDown || fClosed?.wyckoffUtadBear || fLive?.rangeReleaseDown);

  const secondChanceTrigger = isSecondChanceActive && side === 'LONG' && barInfo.closedBarBull && curPrice > barInfo.closedBar.open && oiEff > 0 && (eb5 > 0 || eb1h > 0.5);
  const hasRootTrigger = Boolean(
    live?.directTrigger || closedTriggerIntact || triggerE1 || triggerE2 || triggerE3 ||
    phaseObj.phase === 'F4' || (phaseObj.phase === 'F3' && (anyLtbBroken || wyckoffStructureTrigger)) || secondChanceTrigger
  );

  const mlBucket = mlModel[side === 'SHORT' ? 'short' : 'long'];
  const mlApproved = !cfg.mlEnabled || mlBucket.samples < 3 || mlProb >= cfg.mlMinProb;

  const agents12 = [
    { id: 'A1', name: `BTC REGIME ${subBotId}`, vote: (botAllowedByRegime && botEnabledByUser) ? 'OK' : 'VETO', detail: `${btcRegime.label} (${subBotId})` },
    { id: 'A2', name: 'BASE MTF eASSETS', vote: hasSolidCause ? 'OK' : 'WAIT', detail: `${accum.label} · ${phaseObj.phase}` },
    { id: 'A3', name: 'ENGINE / LTB', vote: (anyLtbBroken || wyckoffStructureTrigger) ? 'OK' : (cfg.requireLtbBreak ? 'VETO' : 'WAIT'), detail: `${chosenEngine.shortName}${anyLtbBroken ? ' · ↑LTB' : ''}` },
    { id: 'A4', name: 'BASE DINÂMICA ATR', vote: !isStretchedLong ? 'OK' : 'VETO', detail: `Base ${effDistBaseAtr} ATR · ΔEMA29 ${fmtSigned(barInfo.distEma29Pct, 1, '%')}` },
    { id: 'A5', name: 'EMA46 4H + HL', vote: (!plan4h || plan4h.aboveEma46) ? (plan4h?.hasHigherLow ? 'OK' : 'WAIT') : 'WAIT', detail: plan4h ? `EMA46 $${fmtPrice(plan4h.ema46)}${plan4h.hasHigherLow ? ' · HL✓' : ''}` : 'Base 4H' },
    { id: 'A6', name: 'EXP_BTC MTF', vote: (side === 'LONG' ? (eb5 > 0 || eb1h > 0.8) : eb5 < 0) ? 'OK' : 'VETO', detail: `5m ${fmtSigned(eb5, 1)} · 1h ${fmtSigned(eb1h, 1)}` },
    { id: 'A7', name: 'OI DINHEIRO', vote: (side === 'SHORT' || oiEff >= cfg.minOiTrend) ? 'OK' : 'VETO', detail: `OI ${fmtSigned(oiEff, 2)}` },
    { id: 'A8', name: 'FASE DO LSR', vote: (side === 'LONG' ? (lsr5 <= 0.25 || triadPowerAlive) : lsr5 >= -0.25) ? 'OK' : 'WAIT', detail: `${lsrSqueezePhase} (LSR ${lsrVal.toFixed(2)})` },
    { id: 'A9', name: 'ROBÔS HFT', vote: ((side === 'LONG' ? barInfo.aboveMedian20 : barInfo.belowMedian20) && (tpsRatio >= 1.15 || hft.trMin1 >= 750)) ? 'OK' : ((cfg.requireMedian20 && !(side === 'LONG' ? barInfo.aboveMedian20 : barInfo.belowMedian20)) ? 'VETO' : 'WAIT'), detail: `${hft.trMin1}/m (${tpsRatio}x)` },
    { id: 'A10', name: 'TAKER RAIZ', vote: postAbsorptionTakerOk ? 'OK' : 'VETO', detail: `Buy/Sell ${effTaker.toFixed(2)}` },
    { id: 'A11', name: 'BOOK & FUNDING', vote: (corridor.allowed && (!liqSnap?.ok || Math.abs(liqSnap.fundingRate) < 0.00045)) ? 'OK' : 'VETO', detail: corridor.corridorRR ? `Corredor ${corridor.corridorRR}R` : 'Book OK' },
    { id: 'A12', name: 'OOS + ML 16D', vote: (oosApproved && mlApproved) ? 'OK' : 'VETO', detail: `${oosStandardPass ? `OOS ${fmtSigned(stats.oosNetPct, 1, '%')}` : accum.label} · ML ${mlProb}%` }
  ];

  let veto = null;
  const phaseRank = { F0: 0, F1: 1, F2: 2, F3: 3, F4: 4, F5: 4, F6: 4 };
  const reqPhaseRank = cfg.minPhase === 'F4' ? 4 : cfg.minPhase === 'F3' ? 3 : cfg.minPhase === 'F2' ? 2 : 0;
  const effectivePhaseRank = Math.max(phaseRank[phaseObj.phase] || 0, (triadPowerAlive && wyckoffStructureTrigger) ? 3 : 0);

  if (!botEnabledByUser) veto = `bot_${subBotId}_desligado_desk`;
  else if (!botAllowedByRegime) veto = `btc_reset_bloqueou_${subBotId}`;
  else if (isStretchedLong) veto = `veto_esticada(Base_${effDistBaseAtr}ATR_RSI${rsi5Eff.toFixed(0)})`;
  else if (side === 'LONG' && eb5 <= 0 && eb1h <= 0.8) veto = `fraca_vs_btc(5m:${eb5.toFixed(1)})`;
  else if (side === 'LONG' && reqPhaseRank > 0 && effectivePhaseRank < reqPhaseRank) veto = `fase_${phaseObj.phase}_aguardando_${cfg.minPhase}`;
  else if (cfg.requireLtbBreak && !anyLtbBroken) veto = 'sem_rompimento_LTB';
  else if (!hasRootTrigger) veto = `aguardando_gatilho_raiz(${accum.label})`;
  else if (!oosApproved) veto = `oos(${stats.oosNetPct.toFixed(1)}%/${stats.totalExec}t)`;
  else if (side === 'LONG' && oiEff < cfg.minOiTrend) veto = `oi(${oiEff.toFixed(2)}<${cfg.minOiTrend})`;
  else if (cfg.requireMedian20 && ((side === 'LONG' && !barInfo.aboveMedian20) || (side === 'SHORT' && !barInfo.belowMedian20))) veto = 'contra_mediana20';
  else if (!postAbsorptionTakerOk) veto = `taker(${effTaker.toFixed(2)}<${cfg.minTakerRatio})`;
  else if ((side === 'LONG' && barInfo.upperWickPct > 44) || (side === 'SHORT' && barInfo.lowerWickPct > 44)) veto = 'pavio_rejeicao_44%';
  else if (!corridor.allowed) veto = corridor.reason;
  else {
    let reqSc = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
    if (cfg.mlAutoTightenLosingSide && mlBucket.lossStreak >= 2) reqSc += Math.min(10, mlBucket.lossStreak * 3);
    if (finalScore < reqSc) veto = `score(${finalScore}<${reqSc})`;
    else if (!mlApproved) veto = `ml_veto(${mlProb}%<${cfg.mlMinProb}%)`;
  }

  const smartPartial = (LIQ_MOD && liqSnap?.ok) ? LIQ_MOD.resolveSmartPartialTarget(side, entry, cfg.partialTriggerRoePct, cfg.leverage, liqSnap) : null;
  const pMove = (cfg.partialTriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100);
  const liq1 = smartPartial ? smartPartial.targetPrice : (side === 'LONG' ? entry * (1 + pMove / 100) : entry * (1 - pMove / 100));
  const surfMult = (alphaInfo.isAlpha || accum.r1h >= 4 || accum.r4h >= 3) ? 5.5 : 4.6;
  const target = Number(rawPlan?.target) > 0 ? Number(rawPlan.target) : (side === 'LONG' ? entry + Math.abs(entry - stop) * surfMult : entry - Math.abs(entry - stop) * 4.5);
  const triggerSource = triggerE1 ? 'E1_BASE_MTF' : (triggerE3 ? 'E3_LTB_SWEEP' : (triggerE2 ? 'E2_RELOAD' : (live?.directTrigger ? 'AO_VIVO' : (closedTriggerIntact ? 'VELA_FECHADA' : (secondChanceTrigger ? 'REENTRADA_0X0' : 'ESTRUTURA_RAIZ')))));
  const stratDisplay = `${chosenEngine.icon} ${chosenEngine.shortName}${alphaInfo.isAlpha ? ` · ${alphaInfo.badge}` : ''} (${accum.label})`;

  const radarEntry = {
    symbol: sym, price: curPrice, tf, side, subBotId, phase: phaseObj.phase, phaseName: phaseObj.phaseName,
    isBinanceAlpha: alphaInfo.isAlpha, alphaBadge: alphaInfo.badge, accumLabel: accum.label, lsrStage: lsrSqueezePhase,
    chosenEngine: chosenEngine.shortName, effDistBaseAtr,
    ltbBroken: anyLtbBroken, distEma29Pct: barInfo.distEma29Pct, ema46_4h: plan4h?.ema46 || null,
    hasHigherLow4h: Boolean(plan4h?.hasHigherLow), score: finalScore, mlProb, oiEff, lsr5, tps1: hft.tps1, trMin1: hft.trMin1, tpsRatio,
    takerRatio: effTaker, median20: barInfo.median20, atrPct: barInfo.atrPct, triggerSource, secondChance: isSecondChanceActive,
    verdict: veto ? 'VETOED' : 'APPROVED',
    vetoReason: veto || `TRIDENTE APROVADO (${triggerSource})`,
    strategyName: stratDisplay,
    stats: { totalExec: Number(stats.totalExec || 0), winRate: Number(stats.winRate || 0), oosNetPct: Number((stats.oosNetPct || 0).toFixed(1)) },
    plan: { entry, stop, liq1, target, f4Break: phaseObj.levels?.f4Breakout || barInfo.res24, stopDistPct: Number(((Math.abs(entry - stop) / entry) * 100).toFixed(2)) },
    agents12, ts: Date.now()
  };

  if (veto) return { signal: null, veto, radarEntry };
  return {
    veto: null, radarEntry,
    signal: {
      symbol: sym, side, subBotId, tf, entry, stop, stopDistPct: radarEntry.plan.stopDistPct, atrPct: barInfo.atrPct,
      isBinanceAlpha: alphaInfo.isAlpha, alphaBadge: alphaInfo.badge, accumLabel: accum.label, lsrStage: lsrSqueezePhase,
      effDistBaseAtr, trMin1: hft.trMin1, tpsRatio, oiEff, eb5,
      liq1, target, score: finalScore, mlProb, phase: phaseObj.phase, ltbBroken: anyLtbBroken,
      distEma29Pct: barInfo.distEma29Pct, plan4h, triggerSource, secondChance: isSecondChanceActive,
      strategyName: stratDisplay, stats: radarEntry.stats, vec8
    }
  };
}

function calcCombinedRoe(w, exitPx, cfg) {
  const lev = Number(w.leverage || cfg.leverage);
  const rawRemPct = w.side === 'SHORT' ? ((w.entry - exitPx) / w.entry) * 100 : ((exitPx - w.entry) / w.entry) * 100;
  const remRoePct = (rawRemPct - (ROUNDTRIP_COST * 100)) * lev;
  const remWeight = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 1.0;
  const totalRoePct = Number(w.realizedRoePct || 0) + (remWeight * remRoePct);
  return { totalRoePct, totalNetPct: totalRoePct / Math.max(1, lev) };
}

function recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState) {
  const res = calcCombinedRoe(w, exitPx, cfg);
  const rec = {
    id: `TG_${sym}_${w.openedSec || Date.now()}`, symbol: sym, side: w.side, subBotId: w.subBotId || 'G1',
    isBinanceAlpha: Boolean(w.isBinanceAlpha),
    setupTag: w.setupTag || 'Tridente MTF v4.3', leverage: w.leverage || cfg.leverage,
    entry: w.entry, exit: exitPx, stop: w.stop, partialTaken: Boolean(w.partialTaken),
    realizedRoePct: Number((w.realizedRoePct || 0).toFixed(2)), beLocked: Boolean(w.beLocked),
    vacWarned: Boolean(w.vacWarned), mfePct: Number((w.mfePct || 0).toFixed(2)), maePct: Number((w.maePct || 0).toFixed(2)),
    netPct: Number(res.totalNetPct.toFixed(2)), roePct: Number(res.totalRoePct.toFixed(2)),
    vec8: Array.isArray(w.vec8) ? w.vec8 : null, mlProbAtEntry: w.mlProb || null,
    openedSec: w.openedSec || 0, closedAt: Date.now(), reason
  };
  rec.mlOutcome = trainMlFromClosedTrade(tgState.mlModel, rec) || 'N/A';

  const nowSec = Math.floor(Date.now() / 1000);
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
  return rec;
}

async function checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7) {
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000), maxHoldSec = cfg.maxHoldHours * 3600;
  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym];
    let px = numScalar(c?.price, 0);
    if (!px || px <= 0) px = await fetchLivePriceFallback(sym);
    if (!px || px <= 0) continue;

    const lev = Number(w.leverage || cfg.leverage);
    const rawPct = w.side === 'SHORT' ? ((w.entry - px) / w.entry) * 100 : ((px - w.entry) / w.entry) * 100;
    const roeNow = (rawPct - (ROUNDTRIP_COST * 100)) * lev;
    if (rawPct > (w.mfePct || 0)) { w.mfePct = rawPct; changed = true; }
    if (rawPct < 0 && Math.abs(rawPct) > (w.maePct || 0)) { w.maePct = Math.abs(rawPct); changed = true; }
    w.lastPrice = px; w.lastRoePct = Number(roeNow.toFixed(1));

    if (btcRegime?.inAnyReset && w.subBotId !== 'G5' && rawPct < 0 && !w.resetTightened) {
      const mPct = (15 / Math.max(1, lev)) / 100, tightPx = w.side === 'LONG' ? w.entry * (1 - mPct) : w.entry * (1 + mPct);
      if ((w.side === 'LONG' && tightPx > w.stop) || (w.side === 'SHORT' && tightPx < w.stop)) { w.stop = Number(tightPx.toPrecision(8)); w.resetTightened = true; changed = true; }
    }

    if ((w.side === 'LONG' && px <= w.stop) || (w.side === 'SHORT' && px >= w.stop)) {
      const reason = w.beLocked ? '🛡️ STOP 0x0 / ESCADA' : (w.resetTightened ? '⚠️ STOP DEFESA BTC RESET (-15%)' : '🛑 STOP LOSS');
      const rec = recordClosedAndLearn(sym, w, px, reason, cfg, tgState);
      delete tgState.watching[sym]; changed = true;
      if (cfg.notifyClose) {
        const scNote = (rec.mlOutcome === 'BE_SCRATCH' && rec.beLocked) ? `\n🔄 <i>Vigília Second-Chance ativa (${cfg.beReentryCooldownMin}m)</i>` : '';
        await sendTelegramMessage(`${rec.roePct >= 0 ? '✅' : '🔴'} <b>ENCERRADA — ${esc(sym)} (${w.side} ${lev}x · ${esc(w.subBotId || 'G1')})</b>\n🏁 ${esc(reason)} | <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(px)}</code> | ROE: <b>${fmtSigned(rec.roePct, 1, '%')}</b>${scNote}`);
      }
      continue;
    }

    const entryAtrPct = clamp(Number(w.atrPctAtEntry) || 0.9, 0.45, 1.9);
    const minMoveForBePct = Math.max((cfg.beTriggerRoePct / Math.max(1, lev)) + (ROUNDTRIP_COST * 100), Math.min(2.2, entryAtrPct * cfg.beAtrMult + (ROUNDTRIP_COST * 100)));

    if (!w.beLocked && rawPct >= minMoveForBePct && roeNow >= cfg.beTriggerRoePct) {
      const bePx = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      if ((w.side === 'LONG' && bePx > w.stop) || (w.side === 'SHORT' && bePx < w.stop)) w.stop = bePx;
      w.beLocked = true; changed = true;
    }

    if (!w.partialTaken && roeNow >= cfg.partialTriggerRoePct) {
      const frac = cfg.partialTakePct / 100;
      w.partialTaken = true; w.realizedRoePct = Number((roeNow * frac).toFixed(2)); w.remWeight = Number((1 - frac).toFixed(2));
      const bePx = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      if ((w.side === 'LONG' && bePx > w.stop) || (w.side === 'SHORT' && bePx < w.stop)) w.stop = bePx;
      w.beLocked = true; changed = true;
      if (cfg.notifyPartialBe) await sendTelegramMessage(`🛡️ <b>PARCIAL ${cfg.partialTakePct}% + 0x0 — ${esc(sym)} (${w.side})</b>\n📈 <b>${fmtSigned(roeNow, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code> | Stop 0x0: <code>$${fmtPrice(w.stop)}</code>`);
    }

    if (!w.vacWarned && rawPct >= 2.5 && LIQ_MOD) {
      try {
        const oiNow = getEffectiveOiTrend(c || {});
        if (oiNow <= 0.25) {
          const liqNow = await resolveCoinLiquidityFast(sym, px, numScalar(c?.['lsr_trend:5m'], 0) || 0, liq24x7);
          const vac = LIQ_MOD.detectLiquidityVacuum(w.side, liqNow, c || {});
          if (vac.isVacuum) {
            w.vacWarned = true;
            if (cfg.autoTightenVacuum) {
              const lockPx = w.side === 'LONG' ? w.entry + (px - w.entry) * 0.68 : w.entry - (w.entry - px) * 0.68;
              if ((w.side === 'LONG' && lockPx > w.stop) || (w.side === 'SHORT' && lockPx < w.stop)) { w.stop = Number(lockPx.toPrecision(8)); w.beLocked = true; }
            }
            changed = true;
            if (cfg.notifyVacuum) await sendTelegramMessage(`⚠️ <b>VÁCUO DE LIQUIDEZ — ${esc(sym)}</b> | Stop protegido em <code>$${fmtPrice(w.stop)}</code>`);
          }
        }
      } catch (_) {}
    }

    if (w.openedSec && (nowSec - w.openedSec) >= maxHoldSec) {
      const rec = recordClosedAndLearn(sym, w, px, `⏱️ TIMEOUT ${cfg.maxHoldHours}H`, cfg, tgState);
      delete tgState.watching[sym]; changed = true;
      if (cfg.notifyClose) await sendTelegramMessage(`⏱️ <b>ENCERRADA POR TEMPO — ${esc(sym)}</b> | ROE: <b>${fmtSigned(rec.roePct, 1, '%')}</b>`);
    }
  }
  return changed;
}

async function processManualCommandIfAny(cfg, stdCoins, tgState, btcRegime, candidates) {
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
    const sym = String(cmd.symbol).toUpperCase(), w = tgState.watching[sym];
    recordClosedAndLearn(sym, w, numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry), '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    return true;
  }
  if (cmd.action === 'PING_TG') {
    await sendTelegramMessage(`📡 <b>PING DESK — BOT TG = ${cfg.botActive ? 'TRUE' : 'PAUSED'} (v4.3${cfg.onlyBinanceAlpha ? ' · 🟡 SÓ ALPHA' : ''})</b>\n🌱 Fila Tridente MTF: <code>${esc((candidates || []).join(', '))}</code>`);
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
    const activeBots = Object.entries(cfg.enabledBots || {}).filter(([, on]) => on !== false).map(([id]) => id).join('·');
    await sendTelegramMessage([
      `🟢 <b>BOT TELEGRAM ATIVADO — STATUS: TRUE (v4.3)</b>`,
      `🎛️ Sincronizado c/ <b>Super Painel v1.3 + F1 Copy Pass-Through</b>${cfg.onlyBinanceAlpha ? ' • <b>🟡 SÓ BINANCE ALPHA</b>' : ''}`,
      `🧭 BTC Mestre: <b>${esc(btcRegime?.label || 'Normal')}</b>`,
      `⚙️ Tridente: <b>HFT + OI ≥ ${cfg.minOiTrend} + Forte vs BTC</b> · TF <b>${esc(cfg.engineTf)}</b> · Base Dinâmica MTF`,
      `🤖 Sub-Bots: <code>${esc(activeBots)}</code> · Engines E1/E2/E3 + Second-Chance 0x0 ativos`,
      `🌱 Vigiando agora: <code>${esc((candidates || []).slice(0, 6).join(', ') || 'aguardando lote')}</code>`
    ].join('\n'));
  } else if (prevActive === true) {
    await sendTelegramMessage(`🟠 <b>BOT TELEGRAM PAUSADO PELA DESK — STATUS: PAUSED</b>\n🛡️ Entradas novas pausadas; posições abertas seguem protegidas.`);
  }
  return true;
}

let RUNTIME_TG_STATE = null, RUNTIME_CYCLE_COUNT = 0;

async function ensureRuntimeStateLoaded() {
  if (RUNTIME_TG_STATE) return RUNTIME_TG_STATE;
  const s = await fbReq('telegram_cloud_state', 'GET');
  RUNTIME_TG_STATE = {
    watching: (s?.watching && typeof s.watching === 'object') ? s.watching : {},
    history: Array.isArray(s?.history) ? s.history : [],
    cooldownBySym: (s?.cooldownBySym && typeof s.cooldownBySym === 'object') ? s.cooldownBySym : {},
    secondChanceBySym: (s?.secondChanceBySym && typeof s.secondChanceBySym === 'object') ? s.secondChanceBySym : {},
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
  const [cloudCfg, stdLatest, top3Node, liq24x7, brain16d, c3Set] = await Promise.all([
    fbReq('telegram_cloud_config', 'GET'), fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'), fbReq('liquidity_24x7', 'GET'), getLiveBrain16dCached(), getC3SetCached()
  ]);

  const cfg = mergeRuntimeConfig(cloudCfg);
  if (cfg.onlyBinanceAlpha || !ALPHA_REGISTRY.loaded) {
    await ensureAlphaRegistryCached(false);
  }

  const stdCoins = unpackStandardizedCoins(stdLatest);
  const altSyms = Object.keys(stdCoins).filter((s) => !NO_SURF_SYMBOLS.has(s) && s.endsWith('USDT'));
  if (!altSyms.length) {
    log('WAIT', `Ciclo #${cycle}: aguardando Altcoins em standardized_latest.`);
    return { ok: true, cycle, reason: 'waiting-standardized-data', botActive: cfg.botActive, paused: cfg.paused };
  }

  const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
  tgState.btcRegime = btcRegime;
  const candidates = selectAltRootShortlist(stdCoins, top3Node?.top3Now, tgState.watching, cfg, tgState.secondChanceBySym, c3Set);

  let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState, btcRegime, candidates);
  if (await notifyTelegramOnStatusFlipIfNeeded(cfg, btcRegime, candidates, tgState)) stateDirty = true;
  if (await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg, liq24x7)) stateDirty = true;

  const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);
  const scannedQueue = [], nowSec = Math.floor(Date.now() / 1000);
  let signalsSent = 0;

  for (const sym of candidates) {
    const res = await auditCandidateFull(sym, stdCoins[sym], btcCandlesTf, btcRegime, tgState.mlModel, cfg, {
      liq24x7, brain16d, secondChanceMap: tgState.secondChanceBySym
    });
    if (res.radarEntry) scannedQueue.push(res.radarEntry);
    if (cfg.paused || !res.signal || tgState.watching[sym]) continue;

    const sig = res.signal, openList = Object.values(tgState.watching);
    if (openList.length >= cfg.maxOpenPositions) continue;
    if (sig.side === 'LONG' && openList.filter((x) => x.side === 'LONG').length >= cfg.maxOpenLong) continue;
    if (sig.side === 'SHORT' && openList.filter((x) => x.side === 'SHORT').length >= cfg.maxOpenShort) continue;
    if (nowSec - (tgState.cooldownBySym[sym] || 0) < cfg.cooldownSec) continue;

    tgState.watching[sym] = {
      symbol: sym, side: sig.side, subBotId: sig.subBotId, tf: sig.tf,
      isBinanceAlpha: Boolean(sig.isBinanceAlpha),
      setupTag: `${sig.strategyName} (${sig.phase})`, leverage: cfg.leverage,
      entry: sig.entry, stop: sig.stop, liq1: sig.liq1, target: sig.target,
      atrPctAtEntry: sig.atrPct || 0.9, lastPrice: sig.entry, lastRoePct: 0, mfePct: 0, maePct: 0,
      partialTaken: false, realizedRoePct: 0, remWeight: 1.0,
      beLocked: false, vacWarned: false, mlProb: sig.mlProb, vec8: sig.vec8, openedSec: nowSec
    };
    tgState.cooldownBySym[sym] = nowSec;
    if (tgState.secondChanceBySym?.[sym]) delete tgState.secondChanceBySym[sym];
    stateDirty = true; signalsSent++;

    log('SIGNAL', `🚀 ${sig.side} ${sym} (${sig.strategyName} | ${sig.subBotId} | Base ${sig.effDistBaseAtr} ATR | Score ${sig.score})`);
    if (cfg.notifyEntry) {
      const chartLink = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const deskLink = `${SITE_BASE_URL}/desk.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
      const ema46Line = sig.plan4h ? `\n📐 4H EMA 46: <code>$${fmtPrice(sig.plan4h.ema46)}</code> (${fmtSigned(sig.plan4h.distToEma46Pct, 1, '%')})${sig.plan4h.hasHigherLow ? ' • <b>HL ✓</b>' : ''}` : '';
      const scBadge = sig.secondChance ? ' • <b>🔄 2ª CHANCE PÓS-0x0</b>' : '';
      await sendTelegramMessage([
        `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>TRIDENTE MTF — ${sig.side} ${cfg.leverage}x ${esc(sym)} (${sig.subBotId} · ${sig.phase})</b>`,
        `🧬 ${esc(sig.strategyName)} • Base: <b>${sig.effDistBaseAtr} ATR</b>${sig.ltbBroken ? ' • <b>↑ ROMPEU LTB</b>' : ''}${scBadge}`,
        `⚡ HFT: <b>${sig.trMin1}/min (${sig.tpsRatio}x)</b> · OI: <b>${fmtSigned(sig.oiEff, 1)}</b> · BTC: <b>${fmtSigned(sig.eb5, 1)}</b> · ${esc(sig.lsrStage)}${ema46Line}`,
        `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop Base: <code>$${fmtPrice(sig.stop)}</code> (-${sig.stopDistPct}%)`,
        `🛡️ Parcial ${cfg.partialTakePct}% (+0x0 ATR): <code>$${fmtPrice(sig.liq1)}</code> | 🌊 Surf: <code>$${fmtPrice(sig.target)}</code>`,
        `📊 Score: <b>${sig.score}/100</b> | ML: <b>${sig.mlProb}%</b> | OOS: <b>${fmtSigned(sig.stats.oosNetPct, 1, '%')}</b>`,
        `🔗 <a href="${deskLink}">Abrir na Perp Desk</a> · <a href="${chartLink}">Supergráfico Pro</a>`
      ].join('\n'));
    }
  }

  await fbReq('desk_live_radar', 'PUT', {
    version: '4.3.0', cycle, ts: Date.now(), botActive: cfg.botActive, paused: cfg.paused,
    onlyBinanceAlpha: cfg.onlyBinanceAlpha,
    engineInfo: CACHED_ENGINE_INFO,
    btcRegime: {
      code: btcRegime.code, label: btcRegime.label, inAnyReset: btcRegime.inAnyReset,
      blockedBotsCount: btcRegime.blockedBotsCount, rsi15m: btcRegime.rsi15m, rsi1h: btcRegime.rsi1h, rsi4h: btcRegime.rsi4h, bots: btcRegime.bots
    },
    activeConfig: {
      botActive: cfg.botActive, paused: cfg.paused, onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      sideMode: cfg.sideMode, engineTf: cfg.engineTf,
      minScoreLong: cfg.minScoreLong, minOiTrend: cfg.minOiTrend, minPhase: cfg.minPhase,
      maxDistEma29Pct: cfg.maxDistEma29Pct, preferredLens: cfg.preferredLens,
      requireLtbBreak: cfg.requireLtbBreak, leverage: cfg.leverage, maxStopPct: cfg.maxStopPct
    },
    watchingCount: Object.keys(tgState.watching).length,
    scannedQueue
  });

  if (stateDirty || cycle % 3 === 0) {
    await fbReq('telegram_cloud_state', 'PUT', {
      ...tgState, botActive: cfg.botActive, paused: cfg.paused, onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      updatedAt: Date.now(), version: '4.3.0'
    });
  }

  const vetoSummary = scannedQueue.slice(0, 4).map((q) => `${q.symbol}:${q.verdict === 'APPROVED' ? 'OK' : q.vetoReason.split('(')[0]}`).join(' | ');
  log('CYCLE', `#${cycle} OK | BotTG: ${cfg.botActive ? 'TRUE' : 'PAUSED'}${cfg.onlyBinanceAlpha ? '(ALPHA)' : ''} | BTC: ${btcRegime.label} | Fila: [${vetoSummary}] | Abertas: ${Object.keys(tgState.watching).length}`);
  return { ok: true, cycle, botActive: cfg.botActive, paused: cfg.paused, onlyBinanceAlpha: cfg.onlyBinanceAlpha, audited: scannedQueue.length, signalsSent, candidates };
}

async function runDaemon() {
  log('BOOT', `Iniciando Altcoin Root Hunter & Tridente MTF v4.3.0 (Poll ${POLL_SEC}s | Turno ${MAX_RUN_MINUTES}m)`);
  loadRealEngineInVm();
  await Promise.all([resolveChatIdIfMissing(), ensureAlphaRegistryCached(false)]);
  const deadlineMs = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  while (Date.now() < deadlineMs) {
    try { await runCloudAlertCycle(); } catch (err) { log('LOOP-ERR', err?.message || String(err)); }
    await sleep(POLL_SEC * 1000);
  }
  log('DONE', `Turno v4.3.0 concluído (${RUNTIME_CYCLE_COUNT} ciclos).`);
}

if (require.main === module) {
  runDaemon().catch((err) => { console.error('[TG-BOT-FATAL]', err?.message || err); process.exit(1); });
}

module.exports = {
  VERSION: '4.3.0',
  NO_SURF_SYMBOLS, ENGINE_CATALOG, ENV_DEFAULTS,
  mergeRuntimeConfig, unpackStandardizedCoins,
  ensureAlphaRegistryCached, classifyBinanceAlphaCoin, extractMtfAccumulation, getEffectiveHftMetrics,
  selectAltRootShortlist, getEffectiveOiTrend, calcClosedBarAnalytics,
  loadRealEngineInVm, loadRealEncryptosEngine: loadRealEngineInVm,
  auditCandidateFull, runCloudAlertCycle
};

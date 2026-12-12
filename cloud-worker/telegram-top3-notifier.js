/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — CÉREBRO UNIFICADO v4.0.0
 * Arquivo Oficial: cloud-worker/telegram-top3-notifier.js
 * Node.js 20 Puro (Zero Dependências Externas) • Sidecar 24/7 • Controlado pela Aba Desk
 *
 * O que esta v4.0.0 integra sem quebrar nada do ecossistema existente:
 *  1. Carrega a Engine Real (js/strategy/backtest-engine.js + 8 módulos) em sandbox VM seguro,
 *     mais os módulos novos (phases-f1-f6.js, trendlines-ltb.js, btc-regime-bots.js) e liquidez 6-Ex (liquidity-24x7.js);
 *  2. Corrige os 4 pontos críticos antigos:
 *     - Descompacta matrix500 + fallback de oi_trend:5m nulo para oi_trend:4h * 0.22;
 *     - Suporte automático a multiplicadores 1000PEPE / 1000000MOG na Binance Vision + OKX + Bybit;
 *     - Auditoria causal na última vela FECHADA + Mediana 20 + Taker Buy/Sell >= 1.15;
 *     - Reentrada rápida pós-0x0 (cooldown curto configurável quando sair no Break-Even);
 *  3. Regime BTC + 8 Sub-Bots (G1 -> G8) + Regra de defesa (-15% margem em posições negativas no Reset, exceto G5);
 *  4. Consenso de 12 Agentes + Telemetria Ao Vivo gravada em /encryptos_v5/desk_live_radar.json
 *     e Controle Remoto 100% via /encryptos_v5/telegram_cloud_config.json (Hot-Reload a cada 20s).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* =========================================================================
 * 1. CONFIGURAÇÕES DE AMBIENTE & DEFAULTS HOT-RELOAD (FIREBASE)
 * ========================================================================= */
const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const POLL_SEC = Math.max(15, Number(process.env.TG_POLL_SEC || 20));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage

const ENV_DEFAULTS = {
  paused: false,
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(), // BOTH | LONG_ONLY | SHORT_ONLY
  engineTf: String(process.env.TG_ENGINE_TF || '15m'),                // 5m | 15m | 1h
  engineCandlesLimit: Math.max(120, Math.min(360, Number(process.env.TG_ENGINE_CANDLES || 220))),
  engineMaxCandidates: Math.max(4, Math.min(14, Number(process.env.TG_ENGINE_CANDIDATES || 8))),
  mtfEnabled: String(process.env.TG_MTF_ENABLED || 'true').toLowerCase() !== 'false',
  requireOosPositive: String(process.env.TG_REQUIRE_OOS || 'true').toLowerCase() !== 'false',
  minBacktestTrades: Math.max(1, Number(process.env.TG_MIN_BT_TRADES || 2)),
  enableReversals: String(process.env.TG_ENABLE_REVERSALS || 'true').toLowerCase() !== 'false',
  minScoreLong: Number(process.env.TG_MIN_SCORE_LONG || process.env.TG_MIN_SCORE || 70),
  minScoreShort: Number(process.env.TG_MIN_SCORE_SHORT || 74),
  minOiTrend: Number(process.env.TG_MIN_OI_TREND || 2.5),
  minPhase: String(process.env.TG_MIN_PHASE || 'ANY').toUpperCase(),  // ANY | F2 | F3 | F4
  requireLtbBreak: String(process.env.TG_REQUIRE_LTB || 'false').toLowerCase() === 'true',
  requireMedian20: String(process.env.TG_REQUIRE_MEDIAN20 || 'true').toLowerCase() !== 'false',
  minTakerRatio: Number(process.env.TG_MIN_TAKER_RATIO || 1.15),
  useLiquidityFilter: String(process.env.TG_USE_LIQUIDITY || 'true').toLowerCase() !== 'false',
  minCorridorRR: Number(process.env.TG_MIN_CORRIDOR_RR || 1.25),
  maxStopPct: Math.max(0.8, Math.min(9.5, Number(process.env.TG_MAX_STOP_PCT || 3.0))),
  minStopPct: Math.max(0.4, Math.min(3.0, Number(process.env.TG_MIN_STOP_PCT || 1.0))),
  leverage: Math.max(1, Math.min(50, Number(process.env.TG_PRESET_LEVERAGE || 10))),
  partialTakePct: Math.max(10, Math.min(50, Number(process.env.TG_PARTIAL_PCT || 25))),
  partialTriggerRoePct: Math.max(5, Number(process.env.TG_PARTIAL_ROE_PCT || 20)),
  beTriggerRoePct: Math.max(2, Number(process.env.TG_BE_ROE_PCT || 8)),
  maxHoldHours: Math.max(4, Math.min(72, Number(process.env.TG_MAX_HOLD_HOURS || 24))),
  autoTightenVacuum: String(process.env.TG_AUTO_TIGHTEN_VACUUM || 'true').toLowerCase() !== 'false',
  maxOpenPositions: Math.max(1, Number(process.env.TG_MAX_OPEN || 6)),
  maxOpenLong: Math.max(1, Number(process.env.TG_MAX_OPEN_LONG || 4)),
  maxOpenShort: Math.max(0, Number(process.env.TG_MAX_OPEN_SHORT || 2)),
  cooldownMin: Math.max(10, Number(process.env.TG_COOLDOWN_MIN || 60)),
  beReentryCooldownMin: Math.max(5, Number(process.env.TG_BE_REENTRY_MIN || 15)),
  mlEnabled: String(process.env.TG_ML_ENABLED || 'true').toLowerCase() !== 'false',
  mlMinProb: Math.max(20, Math.min(85, Number(process.env.TG_ML_MIN_PROB || 46))),
  mlAutoTightenLosingSide: String(process.env.TG_ML_AUTO_TIGHTEN || 'true').toLowerCase() !== 'false',
  enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
  notifyEntry: true,
  notifyPartialBe: true,
  notifyVacuum: true,
  notifyClose: true
};

const FEATURE_NAMES = [
  'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
  'Forca_vs_BTC', 'RSI_Reversao', 'OOS_Engine', 'WinRate_Engine'
];

const ENGINE_LOAD_ORDER = [
  'js/ml/feature-vec16.js',
  'js/ml/pattern-scorer.js',
  'js/market/indicators.js',
  'js/market/market-feeds.js',
  'js/market/feature-matrix.js',
  'js/strategy/surf-exit.js',
  'js/strategy/wyckoff-catalog.js',
  'js/strategy/backtest-engine.js',
  'js/strategy/futures-6pillars-enhancer.js'
];

const OPTIONAL_MODULES_ORDER = [
  'js/strategy/phases-f1-f6.js',
  'js/market/trendlines-ltb.js',
  'js/strategy/btc-regime-bots.js'
];

let LIQ_MOD = null;
try {
  LIQ_MOD = require('./liquidity-24x7.js');
} catch (_) {
  LIQ_MOD = null;
}

let CACHED_SANDBOX = null;
let CACHED_ENGINE = null;
let CACHED_ENGINE_INFO = { loaded: false, version: 'N/A', files: [], modules: [] };
const KLINE_CACHE = new Map();

/* =========================================================================
 * 2. UTILITÁRIOS PUROS, FIREBASE REST & TELEGRAM API
 * ========================================================================= */
function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [TG-BOT-v4:${tag}] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : (n > hi ? hi : n);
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

function fmtPrice(p) {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 1000) return n.toFixed(2);
  if (n >= 10) return n.toFixed(3);
  if (n >= 1) return n.toFixed(4);
  if (n >= 0.01) return n.toFixed(5);
  return n.toFixed(6);
}

function fmtSigned(v, d = 2, suf = '') {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`;
}

function mergeRuntimeConfig(cloudCfg) {
  const merged = Object.assign({}, ENV_DEFAULTS, {
    enabledBots: Object.assign({}, ENV_DEFAULTS.enabledBots)
  });
  if (cloudCfg && typeof cloudCfg === 'object') {
    for (const key of Object.keys(ENV_DEFAULTS)) {
      if (key === 'enabledBots') {
        if (cloudCfg.enabledBots && typeof cloudCfg.enabledBots === 'object') {
          merged.enabledBots = Object.assign({}, ENV_DEFAULTS.enabledBots, cloudCfg.enabledBots);
        }
        continue;
      }
      if (cloudCfg[key] !== undefined && cloudCfg[key] !== null && cloudCfg[key] !== '') {
        merged[key] = cloudCfg[key];
      }
    }
    if (cloudCfg.manualCommand && typeof cloudCfg.manualCommand === 'object') {
      merged.manualCommand = cloudCfg.manualCommand;
    }
  }
  merged.paused = Boolean(merged.paused);
  const sm = String(merged.sideMode || 'BOTH').toUpperCase();
  merged.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  merged.engineTf = ['5m', '15m', '1h'].includes(String(merged.engineTf)) ? String(merged.engineTf) : '15m';
  merged.minPhase = ['ANY', 'F2', 'F3', 'F4'].includes(String(merged.minPhase).toUpperCase())
    ? String(merged.minPhase).toUpperCase() : 'ANY';
  merged.maxStopPct = clamp(merged.maxStopPct, 0.8, 9.5);
  merged.minStopPct = clamp(merged.minStopPct, 0.4, merged.maxStopPct);
  merged.leverage = clamp(merged.leverage, 1, 50);
  merged.partialTakePct = clamp(merged.partialTakePct, 10, 50);
  merged.partialTriggerRoePct = clamp(merged.partialTriggerRoePct, 5, 100);
  merged.beTriggerRoePct = clamp(merged.beTriggerRoePct, 2, 50);
  merged.maxHoldHours = clamp(merged.maxHoldHours, 4, 72);
  merged.minTakerRatio = clamp(merged.minTakerRatio, 1.0, 2.5);
  merged.cooldownSec = Math.max(600, Number(merged.cooldownMin || 60) * 60);
  merged.beReentrySec = Math.max(300, Number(merged.beReentryCooldownMin || 15) * 60);
  return merged;
}

async function fbReq(pathName, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const clean = String(pathName || '').replace(/^\/+/, '');
  const authQ = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const url = `${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${authQ}`;
  try {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    };
    if (bodyObj !== null && method !== 'GET') opts.body = JSON.stringify(bodyObj);
    const res = await fetch(url, opts);
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function resolveChatIdIfMissing() {
  if (TELEGRAM_CHAT_ID || !TELEGRAM_BOT_TOKEN) return TELEGRAM_CHAT_ID;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?limit=10`, {
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json();
    if (data?.ok && Array.isArray(data.result)) {
      for (let i = data.result.length - 1; i >= 0; i--) {
        const u = data.result[i];
        const chat = u?.message?.chat || u?.channel_post?.chat || u?.my_chat_member?.chat;
        if (chat?.id) {
          TELEGRAM_CHAT_ID = String(chat.id);
          return TELEGRAM_CHAT_ID;
        }
      }
    }
  } catch (_) {}
  return '';
}

async function sendTelegramMessage(htmlText) {
  if (!TELEGRAM_BOT_TOKEN) return false;
  const chatId = TELEGRAM_CHAT_ID || (await resolveChatIdIfMissing());
  if (!chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(12000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      log('TG-WARN', `Falha envio Telegram (${res.status}): ${data.description || 'erro'}`);
      return false;
    }
    return true;
  } catch (err) {
    log('TG-ERR', err?.message || String(err));
    return false;
  }
}

/* =========================================================================
 * 3. SANDBOX VM DA ENGINE REAL + MÓDULOS NOVOS (F1-F6, LTB, REGIME BTC)
 * ========================================================================= */
function loadRealEngineInVm() {
  if (CACHED_ENGINE && CACHED_SANDBOX) return CACHED_ENGINE;
  const repoRoot = path.resolve(__dirname, '..');
  const memStore = new Map();
  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Map,
    Set,
    RegExp,
    Error,
    Promise,
    parseFloat,
    parseInt,
    isFinite,
    isNaN,
    setTimeout,
    clearTimeout,
        setInterval: () => 0,
    clearInterval: () => {},
    fetch: typeof fetch === 'function' ? fetch : undefined,
    AbortController: typeof AbortController === 'function' ? AbortController : undefined,
    localStorage: {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k)
    },
    CustomEvent: function CustomEvent(type, opts) { this.type = type; this.detail = opts?.detail; },
    addEventListener: () => {},
    dispatchEvent: () => {}
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const loadedFiles = [];
  for (const rel of ENGINE_LOAD_ORDER) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) {
      log('VM-WARN', `Arquivo ausente: ${rel}`);
      continue;
    }
    try {
      const code = fs.readFileSync(abs, 'utf8');
      vm.runInContext(code, sandbox, { filename: rel, timeout: 5000 });
      loadedFiles.push(rel);
    } catch (err) {
      log('VM-ERR', `Falha ao carregar ${rel}: ${err.message}`);
    }
  }

  const loadedMods = [];
  for (const rel of OPTIONAL_MODULES_ORDER) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const code = fs.readFileSync(abs, 'utf8');
      vm.runInContext(code, sandbox, { filename: rel, timeout: 5000 });
      loadedMods.push(path.basename(rel));
    } catch (err) {
      log('VM-MOD-WARN', `Módulo opcional ${rel} pulado: ${err.message}`);
    }
  }

  CACHED_SANDBOX = sandbox;
  const eng = sandbox.EncryptosBacktestEngine;
  if (eng && typeof eng.runFullOptimization === 'function') {
    CACHED_ENGINE = eng;
    CACHED_ENGINE_INFO = {
      loaded: true,
      version: String(eng.VERSION || '5.0.0'),
      files: loadedFiles,
      modules: loadedMods
    };
    log('VM-OK', `Engine Real v${CACHED_ENGINE_INFO.version} (${loadedFiles.length} core + [${loadedMods.join(', ')}] + Liq6Ex:${Boolean(LIQ_MOD)})`);
  } else {
    log('VM-FATAL', 'EncryptosBacktestEngine não foi exposta no sandbox.');
  }
  return CACHED_ENGINE;
}

/* =========================================================================
 * 4. UNPACK MATRIX500 + FETCH RESILIENTE DE KLINES (SUPORTE 1000PEPE / OKX / BYBIT)
 * ========================================================================= */
function unpackStandardizedCoins(stdLatest) {
  if (!stdLatest || typeof stdLatest !== 'object') return {};
  const curated = (stdLatest.coins && typeof stdLatest.coins === 'object')
    ? stdLatest.coins
    : ((stdLatest.data && typeof stdLatest.data === 'object') ? stdLatest.data : {});

  const out = {};
  for (const [k, v] of Object.entries(curated)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[String(k).toUpperCase()] = { ...v };
  }

  const mat = stdLatest.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    for (let i = 0; i < mat.cols.length; i++) idx[mat.cols[i]] = i;
    const g = (arr, col, fb = null) => {
      const p = idx[col];
      if (p === undefined || p >= arr.length) return fb;
      const n = Number(arr[p]);
      return Number.isFinite(n) ? n : fb;
    };
    for (const [symRaw, row] of Object.entries(mat.rows)) {
      if (!Array.isArray(row) || !row.length) continue;
      const sym = String(symRaw).toUpperCase().endsWith('USDT') ? String(symRaw).toUpperCase() : `${String(symRaw).toUpperCase()}USDT`;
      const p = g(row, 'p', 0);
      if (!p || p <= 0) continue;
      if (!out[sym]) out[sym] = {};
      const c = out[sym];
      if (c.price === undefined) c.price = p;
      if (c['oi_trend:5m'] === undefined) c['oi_trend:5m'] = g(row, 'oiTr5', null);
      if (c['oi_trend:4h'] === undefined) c['oi_trend:4h'] = g(row, 'oiTr4h', 0);
      if (c['lsr:5m'] === undefined) c['lsr:5m'] = g(row, 'lsr5', 1.45);
      if (c['lsr_trend:5m'] === undefined) c['lsr_trend:5m'] = g(row, 'lsrTr5', 0);
      if (c['lsr_trend:4h'] === undefined) c['lsr_trend:4h'] = g(row, 'lsrTr4h', 0);
      if (c['trades_second:1m'] === undefined) c['trades_second:1m'] = g(row, 'tps1', 0);
      if (c['trades_second:5m'] === undefined) c['trades_second:5m'] = g(row, 'tps5', 0);
      if (c['trades_second:30m'] === undefined) c['trades_second:30m'] = g(row, 'tps30', 1);
      if (c['trades_level:1m'] === undefined) c['trades_level:1m'] = g(row, 'tl1', 0);
      if (c['exp:5m'] === undefined) c['exp:5m'] = g(row, 'e5', 0);
      if (c['exp:15m'] === undefined) c['exp:15m'] = g(row, 'e15', 0);
      if (c['exp:1h'] === undefined) c['exp:1h'] = g(row, 'e1h', 0);
      if (c['exp:4h'] === undefined) c['exp:4h'] = g(row, 'e4h', 0);
      if (c['exp_btc:5m'] === undefined) c['exp_btc:5m'] = g(row, 'eb5', 0);
      if (c['exp_btc:15m'] === undefined) c['exp_btc:15m'] = g(row, 'eb15', 0);
      if (c['exp_btc:1h'] === undefined) c['exp_btc:1h'] = g(row, 'eb1h', 0);
      if (c['exp_btc:4h'] === undefined) c['exp_btc:4h'] = g(row, 'eb4h', 0);
      if (c['rsi:5m'] === undefined) c['rsi:5m'] = g(row, 'rsi5', 50);
      if (c['range_level:5m'] === undefined) c['range_level:5m'] = g(row, 'rng5', 0);
      if (c['range_level:15m'] === undefined) c['range_level:15m'] = g(row, 'rng15', 0);
      if (c['range_level:1h'] === undefined) c['range_level:1h'] = g(row, 'rng1h', 0);
      if (c['range_level:4h'] === undefined) c['range_level:4h'] = g(row, 'rng4h', 0);
      if (c.__stage === undefined) c.__stage = g(row, 'stg', 0);
      if (c.__stageScore === undefined) c.__stageScore = g(row, 'stgSc', 0);
    }
  }
  return out;
}

function getEffectiveOiTrend(coinObj) {
  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, null);
  const oi4h = numScalar(coinObj?.['oi_trend:4h'], 0);
  if (oi5 !== null && oi5 !== 0) return oi5;
  return Number((oi4h * 0.22).toFixed(2));
}

async function fetchKlinesResilient(sym, tf = '15m', limit = 220) {
  const cleanSym = String(sym || '').toUpperCase();
  const cacheKey = `${cleanSym}:${tf}:${limit}`;
  const hit = KLINE_CACHE.get(cacheKey);
  if (hit && Date.now() - hit.ts < 45000) return hit.rows;

  let rows = [];
  const tryVision = async (querySym, mult = 1) => {
    try {
      const r = await fetch(
        `https://data-api.binance.vision/api/v3/klines?symbol=${querySym}&interval=${tf}&limit=${limit}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (!r.ok) return [];
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length < 40) return [];
      return arr.map((k) => {
        const o = parseFloat(k[1]) * mult;
        const h = parseFloat(k[2]) * mult;
        const l = parseFloat(k[3]) * mult;
        const c = parseFloat(k[4]) * mult;
        const v = (parseFloat(k[5]) || 0) / mult;
        const qv = parseFloat(k[7]) || (v * c);
        const tbv = (parseFloat(k[9]) || 0) / mult;
        return {
          time: Math.floor(Number(k[0]) / 1000),
          open: o, high: h, low: l, close: c,
          volume: v, quoteVolume: qv,
          takerBuyVol: tbv > 0 ? tbv : v * (c >= o ? 0.56 : 0.44)
        };
      });
    } catch (_) {
      return [];
    }
  };

  // 1. Binance Vision (com suporte a multiplicadores 1000PEPE / 1000000MOG)
  rows = await tryVision(cleanSym, 1);
  if (rows.length < 40 && /^1000000[A-Z0-9]+USDT$/.test(cleanSym)) {
    rows = await tryVision(cleanSym.slice(7), 1000000);
  } else if (rows.length < 40 && /^1000[A-Z0-9]+USDT$/.test(cleanSym)) {
    rows = await tryVision(cleanSym.slice(4), 1000);
  }

  // 2. Fallback OKX Swap (pares exclusivos de Futuros)
  if (rows.length < 40) {
    try {
      const base = cleanSym.replace(/USDT$/, '');
      const barMap = { '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H' };
      const r = await fetch(
        `https://www.okx.com/api/v5/market/candles?instId=${base}-USDT-SWAP&bar=${barMap[tf] || '15m'}&limit=${Math.min(limit, 300)}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length >= 40) {
          rows = d.data.slice().reverse().map((k) => {
            const o = parseFloat(k[1]), h = parseFloat(k[2]), l = parseFloat(k[3]), c = parseFloat(k[4]);
            const v = parseFloat(k[5]) || 1;
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open: o, high: h, low: l, close: c,
              volume: v, quoteVolume: v * c,
              takerBuyVol: v * (c >= o ? 0.56 : 0.44)
            };
          });
        }
      }
    } catch (_) {}
  }

  // 3. Fallback Bybit Linear
  if (rows.length < 40) {
    try {
      const ivMap = { '5m': '5', '15m': '15', '1h': '60', '4h': '240' };
      const r = await fetch(
        `https://api.bybit.com/v5/market/kline?category=linear&symbol=${cleanSym}&interval=${ivMap[tf] || '15'}&limit=${Math.min(limit, 200)}`,
        { signal: AbortSignal.timeout(7000) }
      );
      if (r.ok) {
        const d = await r.json();
        const list = d?.result?.list;
        if (Array.isArray(list) && list.length >= 40) {
          rows = list.slice().reverse().map((k) => {
            const o = parseFloat(k[1]), h = parseFloat(k[2]), l = parseFloat(k[3]), c = parseFloat(k[4]);
            const v = parseFloat(k[5]) || 1;
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open: o, high: h, low: l, close: c,
              volume: v, quoteVolume: parseFloat(k[6]) || (v * c),
              takerBuyVol: v * (c >= o ? 0.56 : 0.44)
            };
          });
        }
      }
    } catch (_) {}
  }

  if (rows.length >= 40) {
    KLINE_CACHE.set(cacheKey, { ts: Date.now(), rows });
    if (KLINE_CACHE.size > 90) KLINE_CACHE.delete(KLINE_CACHE.keys().next().value);
  }
  return rows;
}

/* =========================================================================
 * 5. MEDIANA 20, TAKER RATIO, REGIME BTC (G1-G8), F1-F6 & LTA/LTB
 * ========================================================================= */
function calcClosedBarAnalytics(candles) {
  if (!Array.isArray(candles) || candles.length < 24) {
    return { median20: 0, aboveMedian20: true, belowMedian20: true, takerRatioLong: 1.2, takerRatioShort: 1.2, upperWickPct: 0, lowerWickPct: 0 };
  }
  const closedIdx = candles.length - 2; // Última vela FECHADA (anti-ruído de vela recém-aberta!)
  const bar = candles[closedIdx];
  const win20 = candles.slice(closedIdx - 19, closedIdx + 1).map((c) => c.close).sort((a, b) => a - b);
  const median20 = (win20[9] + win20[10]) * 0.5;

  // Taker Buy / Sell acumulado nas últimas 3 velas fechadas
  let buySum = 0, sellSum = 0;
  for (let i = closedIdx - 2; i <= closedIdx; i++) {
    const c = candles[i];
    const tb = Math.max(0, Math.min(c.volume, c.takerBuyVol || (c.volume * 0.5)));
    buySum += tb;
    sellSum += Math.max(0, c.volume - tb);
  }
  const takerRatioLong = sellSum > 0 ? Number((buySum / sellSum).toFixed(2)) : 1.5;
  const takerRatioShort = buySum > 0 ? Number((sellSum / buySum).toFixed(2)) : 1.5;

  const span = Math.max(1e-12, bar.high - bar.low);
  const upperWickPct = Number((((bar.high - Math.max(bar.open, bar.close)) / span) * 100).toFixed(1));
  const lowerWickPct = Number((((Math.min(bar.open, bar.close) - bar.low) / span) * 100).toFixed(1));

  return {
    closedBar: bar,
    median20,
    aboveMedian20: bar.close >= median20,
    belowMedian20: bar.close <= median20,
    takerRatioLong,
    takerRatioShort,
    upperWickPct,
    lowerWickPct
  };
}

async function evaluateBtcMacroRegime(stdCoins, prevRegime) {
  const [btc15, btc1h, btc4h] = await Promise.all([
    fetchKlinesResilient('BTCUSDT', '15m', 48),
    fetchKlinesResilient('BTCUSDT', '1h', 48),
    fetchKlinesResilient('BTCUSDT', '4h', 40)
  ]);

  const mod = CACHED_SANDBOX?.EncryptosBtcRegimeBots;
  if (mod && typeof mod.buildMajorAssetSummary === 'function' && typeof mod.evaluateBtcRegime === 'function') {
    const btcSum = mod.buildMajorAssetSummary('BTCUSDT', stdCoins.BTCUSDT || {}, btc15, btc1h, btc4h);
    const breadth = mod.computeMarketBreadth(stdCoins);
    return mod.evaluateBtcRegime(btcSum, breadth, { btcFunding: 0.0001, avgFunding: 0.0001 }, prevRegime);
  }

  // Fallback determinístico leve caso btc-regime-bots.js não esteja no disco
  const last15 = btc15[btc15.length - 1]?.close || numScalar(stdCoins.BTCUSDT?.price, 0);
  const ref30 = btc15[Math.max(0, btc15.length - 3)]?.close || last15;
  const chg30m = ref30 > 0 ? Number((((last15 - ref30) / ref30) * 100).toFixed(2)) : 0;
  const rsi15 = numScalar(stdCoins.BTCUSDT?.['rsi:5m'], 50);
  const inAnyReset = rsi15 <= 35 || chg30m <= -1.2;
  return {
    code: inAnyReset ? 'RESET_ENTERING' : 'LATERAL',
    label: inAnyReset ? 'BTC ENTRANDO EM RESET' : 'Mercado lateral',
    inAnyReset,
    resetConfirmed: chg30m <= -1.5,
    chg30m,
    chg1h: chg30m,
    rsi15m: rsi15,
    rsi1h: rsi15,
    rsi4h: 50,
    blockedBotsCount: inAnyReset ? 5 : 0,
    totalBotsCount: 8,
    bots: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'].map((id) => ({
      id,
      allowed: !inAnyReset || id === 'G5' || id === 'G6'
    }))
  };
}

function classifyAssetPhaseF1F6(sym, coinObj, c5m, c15m, c1h, c4h) {
  const mod = CACHED_SANDBOX?.EncryptosPhasesF1F6;
  if (mod && typeof mod.evaluateCoinPhases === 'function') {
    try {
      return mod.evaluateCoinPhases(sym, { '5m': c5m, '15m': c15m, '1h': c1h, '4h': c4h }, coinObj);
    } catch (_) {}
  }
  const rsi5 = numScalar(coinObj?.['rsi:5m'], 50);
  const eb1h = numScalar(coinObj?.['exp_btc:1h'], 0);
  const eb5m = numScalar(coinObj?.['exp_btc:5m'], 0);
  if (rsi5 >= 75) return { phase: 'F5', phaseName: 'Esticado (Veto)', vetoExtended: true, score: 30 };
  if (eb1h > 0 && eb5m > 1.5) return { phase: 'F4', phaseName: 'Rompimento 5m', vetoExtended: false, score: 85 };
  if (eb1h > 0 && eb5m > 0) return { phase: 'F3', phaseName: 'Aceleração 15m', vetoExtended: false, score: 75 };
  if (eb1h > 0) return { phase: 'F2', phaseName: 'Virada 1h', vetoExtended: false, score: 62 };
  return { phase: 'F1', phaseName: 'Base 4h', vetoExtended: false, score: 45 };
}

function evaluateAutoTrendlinesCausal(candles, tf) {
  const mod = CACHED_SANDBOX?.EncryptosTrendlinesLtb;
  if (mod && typeof mod.computeAutoTrendlines === 'function' && Array.isArray(candles) && candles.length >= 24) {
    try {
      return mod.computeAutoTrendlines(candles, tf, { strictBacktest: true });
    } catch (_) {}
  }
  return { tf, ltb: null, lta: null, brokenLtb: null, brokenLta: null };
}

/* =========================================================================
 * 6. MACHINE LEARNING ONLINE POR LADO (APRENDE COM CADA TRADE FECHADO)
 * ========================================================================= */
function createDefaultSideModel() {
  return {
    samples: 0, wins: 0, megaWins: 0, losses: 0, breakevens: 0, lossStreak: 0,
    totalRoePct: 0, bias: 0.15,
    weights: [0.55, 0.35, 0.40, 0.45, 0.45, 0.30, 0.50, 0.40],
    updatedAt: 0
  };
}

function ensureMlModel(raw) {
  const m = (raw && typeof raw === 'object') ? raw : {};
  const norm = (s) => {
    const base = createDefaultSideModel();
    const out = Object.assign(base, s && typeof s === 'object' ? s : {});
    if (!Array.isArray(out.weights) || out.weights.length !== FEATURE_NAMES.length) out.weights = base.weights.slice();
    return out;
  };
  return {
    version: '4.0.0',
    featureNames: FEATURE_NAMES,
    long: norm(m.long),
    short: norm(m.short),
    symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {}
  };
}

function buildFeatureVec8FromEngine(side, coinObj, stats) {
  const isLong = side === 'LONG';
  const oiEff = getEffectiveOiTrend(coinObj);
  const lsrVal = numScalar(coinObj?.['lsr:5m'] ?? coinObj?.lsr, 1.0);
  const lsr5 = numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0);
  const rngMax = Math.max(
    numScalar(coinObj?.['range_level:5m'], 0),
    numScalar(coinObj?.['range_level:15m'], 0),
    numScalar(coinObj?.['range_level:1h'], 0),
    numScalar(coinObj?.['range_level:4h'], 0)
  );
  const tps1 = numScalar(coinObj?.['trades_second:1m'] ?? coinObj?.trades_second, 0);
  const tps30 = numScalar(coinObj?.['trades_second:30m'] ?? coinObj?.['trades_second:5m'], 1);
  const tpsRatio = tps1 > 0 ? tps1 / Math.max(0.5, tps30) : 1.0;
  const eb5 = numScalar(coinObj?.['exp_btc:5m'] ?? coinObj?.exp_btc, 0);
  const rsi5 = numScalar(coinObj?.['rsi:5m'] ?? coinObj?.rsi, 52);

  const fOi = isLong ? clamp((oiEff - 2.0) / 18.0, -1, 1) : clamp((-oiEff - 1.0) / 14.0, -1, 1);
  const fLsr = isLong
    ? clamp((-lsr5 / 4.0) + (lsrVal < 1.5 ? 0.25 : -0.25), -1, 1)
    : clamp(((lsrVal - 1.85) * 1.4) + (lsr5 > 0 ? 0.25 : -0.15), -1, 1);
  const fRange = clamp((rngMax - 2.0) / 3.0, -0.5, 1);
  const fTps = clamp((tpsRatio - 1.0) / 0.9, -0.5, 1);
  const fExpBtc = isLong ? clamp(eb5 / 5.0, -1, 1) : clamp(-eb5 / 5.0, -1, 1);
  const fRsi = isLong ? clamp(1.0 - Math.abs(rsi5 - 55) / 20.0, -1, 1) : clamp(1.0 - Math.abs(rsi5 - 48) / 20.0, -1, 1);
  const fOos = clamp((Number(stats?.oosNetPct) || 0) / 15.0, -1, 1);
  const fWr = clamp(((Number(stats?.winRate) || 50) - 50) / 40.0, -1, 1);
  return [fOi, fLsr, fRange, fTps, fExpBtc, fRsi, fOos, fWr].map((x) => Number(x.toFixed(3)));
}

function predictMlProb(mlModel, side, vec8, symbol) {
  const bucket = side === 'SHORT' ? mlModel.short : mlModel.long;
  let z = Number(bucket.bias) || 0;
  for (let i = 0; i < FEATURE_NAMES.length; i++) {
    z += (Number(vec8[i]) || 0) * (Number(bucket.weights[i]) || 0);
  }
  const mem = mlModel.symbolMemory?.[symbol];
  if (mem && mem.losses >= 2 && mem.wins === 0) z -= 0.45;
  else if (mem && mem.wins >= 2 && mem.losses === 0) z += 0.25;
  return Math.round((1 / (1 + Math.exp(-clamp(z, -6, 6)))) * 100);
}

function trainMlFromClosedTrade(mlModel, tradeRec) {
  if (!mlModel || !tradeRec || !Array.isArray(tradeRec.vec8) || tradeRec.vec8.length !== FEATURE_NAMES.length) return null;
  const bucket = mlModel[tradeRec.side === 'SHORT' ? 'short' : 'long'];
  const roe = Number(tradeRec.roePct) || 0;
  const mfe = Number(tradeRec.mfePct) || 0;

  let outcome = 'BE_SCRATCH';
  let y = null;
  let lr = 0.08;

  if (roe >= 25 || mfe >= 5.0) {
    outcome = 'MEGA_WIN'; y = 1.0; lr = 0.14; bucket.wins += 1; bucket.megaWins += 1; bucket.lossStreak = 0;
  } else if (roe >= 3.0) {
    outcome = 'WIN'; y = 1.0; lr = 0.09; bucket.wins += 1; bucket.lossStreak = 0;
  } else if (roe <= -3.5) {
    outcome = 'LOSS_TRAP'; y = 0.0; lr = 0.12; bucket.losses += 1; bucket.lossStreak = (bucket.lossStreak || 0) + 1;
  } else {
    outcome = 'BE_SCRATCH'; bucket.breakevens += 1;
  }

  bucket.totalRoePct = Number(((bucket.totalRoePct || 0) + roe).toFixed(2));
  bucket.updatedAt = Date.now();

  if (y !== null) {
    let z = Number(bucket.bias) || 0;
    for (let i = 0; i < FEATURE_NAMES.length; i++) z += tradeRec.vec8[i] * bucket.weights[i];
    const pred = 1 / (1 + Math.exp(-clamp(z, -6, 6)));
    const err = y - pred;
    bucket.bias = Number(clamp(bucket.bias + lr * err * 0.5, -1.5, 1.5).toFixed(4));
    for (let i = 0; i < FEATURE_NAMES.length; i++) {
      const nextW = bucket.weights[i] + lr * err * tradeRec.vec8[i] - 0.008 * (bucket.weights[i] - 0.35);
      bucket.weights[i] = Number(clamp(nextW, -0.5, 2.2).toFixed(4));
    }
    bucket.samples += 1;
    const prevMem = mlModel.symbolMemory[tradeRec.symbol] || { wins: 0, losses: 0, lastTs: 0 };
    if (y === 1.0) prevMem.wins += 1; else prevMem.losses += 1;
    prevMem.lastTs = Date.now();
    mlModel.symbolMemory[tradeRec.symbol] = prevMem;
  }
  return outcome;
}

/* =========================================================================
 * 7. AVALIAÇÃO UNIFICADA DE CADA CANDIDATA (ENGINE + F1-F6 + LTB + 12 AGENTES)
 * ========================================================================= */
function assignSubBotTag(side, phaseObj, ltbPack, coinObj, btcRegime) {
  const eb5 = numScalar(coinObj?.['exp_btc:5m'], 0);
  const rngMax = Math.max(numScalar(coinObj?.['range_level:5m'], 0), numScalar(coinObj?.['range_level:15m'], 0));
  if (btcRegime?.inAnyReset && side === 'LONG' && eb5 > 1.5) return 'G5';
  if (rngMax >= 4) return 'G1';
  if (ltbPack?.brokenLtb) return 'G8';
  if (phaseObj?.phase === 'F4') return 'G7';
  if (phaseObj?.phase === 'F3') return 'G2';
  return 'G6';
}

async function auditCandidateFull(sym, coinObj, btcCandlesTf, btcRegime, mlModel, cfg) {
  const tf = cfg.engineTf;
  const [candlesTf, candles1h, candles4h] = await Promise.all([
    fetchKlinesResilient(sym, tf, cfg.engineCandlesLimit),
    tf === '1h' ? Promise.resolve([]) : fetchKlinesResilient(sym, '1h', 110),
    fetchKlinesResilient(sym, '4h', 80)
  ]);

  const c1h = tf === '1h' ? candlesTf : candles1h;
  const curPrice = candlesTf[candlesTf.length - 1]?.close || numScalar(coinObj?.price, 0);
  if (!candlesTf || candlesTf.length < 60 || curPrice <= 0) {
    return { signal: null, veto: 'sem_candles', radarEntry: null };
  }

  const eng = loadRealEngineInVm();
  const mode = cfg.sideMode === 'LONG_ONLY' ? 'IGNITION_LONG' : 'IGNITION_BOTH';
  let opt = null;
  if (eng) {
    try {
      opt = eng.runFullOptimization({
        symbol: sym,
        tf,
        mode,
        candles: candlesTf,
        btcCandles: btcCandlesTf,
        eassetsSnapshot: coinObj,
        config: {
          leverage: cfg.leverage,
          stopMode: 'STRUCTURAL',
          beTriggerPct: cfg.beTriggerRoePct,
          totalCostPct: ROUNDTRIP_COST
        },
        autoRefinePerCoin: false
      });
    } catch (err) {
      log('ENG-ERR', `${sym}: ${err.message}`);
    }
  }

  const best = opt?.best || null;
  const live = opt?.liveStatus || null;
  const stats = best?.stats || { totalExec: 0, winRate: 50, netReturnPct: 0, oosNetPct: 0, maxWavePct: 0 };

  const phaseObj = classifyAssetPhaseF1F6(sym, coinObj, tf === '5m' ? candlesTf : [], tf === '15m' ? candlesTf : [], c1h, candles4h);
  const ltbTf = evaluateAutoTrendlinesCausal(candlesTf, tf);
  const ltb1h = c1h.length >= 24 ? evaluateAutoTrendlinesCausal(c1h, '1h') : ltbTf;
  const barInfo = calcClosedBarAnalytics(candlesTf);
  const oiEff = getEffectiveOiTrend(coinObj);
  const lsr5 = numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0);
  const tps1 = numScalar(coinObj?.['trades_second:1m'] ?? coinObj?.trades_second, 0);
  const tpsBase = Math.max(0.5, numScalar(coinObj?.['trades_second:30m'] ?? coinObj?.['trades_second:5m'], 1));
  const tpsRatio = Number((tps1 / tpsBase).toFixed(2));

  // Determina lado candidato
  const rawPlan = live?.livePlan || live?.tacticalPlan || null;
  let side = rawPlan?.side ? (String(rawPlan.side).toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG') : 'LONG';
  if (cfg.sideMode === 'LONG_ONLY') side = 'LONG';
  if (cfg.sideMode === 'SHORT_ONLY') side = 'SHORT';

  // Liquidez 6 Corretoras + Funding Rate
  let liqSnap = null;
  if (cfg.useLiquidityFilter && LIQ_MOD && typeof LIQ_MOD.getLiquiditySnapshot === 'function') {
    try {
      liqSnap = await LIQ_MOD.getLiquiditySnapshot(sym, curPrice, { lsrTrend: lsr5 });
    } catch (_) {}
  }

  const subBotId = assignSubBotTag(side, phaseObj, ltb1h, coinObj, btcRegime);
  const botAllowedByRegime = !btcRegime?.bots || (btcRegime.bots.find((b) => b.id === subBotId)?.allowed !== false);
  const botEnabledByUser = cfg.enabledBots?.[subBotId] !== false;

  // Calcula Stop/Entrada/Parcial
  const entry = Number(rawPlan?.entry) || curPrice;
  const maxDist = entry * (cfg.maxStopPct / 100);
  const minDist = entry * (cfg.minStopPct / 100);
  let stop = Number(rawPlan?.stop);
  if (!Number.isFinite(stop) || stop <= 0 || (side === 'LONG' && stop >= entry) || (side === 'SHORT' && stop <= entry)) {
    stop = side === 'LONG' ? entry - maxDist * 0.75 : entry + maxDist * 0.75;
  } else {
    const d = clamp(Math.abs(entry - stop), minDist, maxDist);
    stop = side === 'LONG' ? entry - d : entry + d;
  }

  const corridor = (cfg.useLiquidityFilter && LIQ_MOD && liqSnap?.ok)
    ? LIQ_MOD.evaluateEntryCorridor(side, entry, stop, liqSnap, cfg.minCorridorRR)
    : { allowed: true, reason: 'neutral', corridorRR: null };

  const vec8 = buildFeatureVec8FromEngine(side, coinObj, stats);
  const mlProb = predictMlProb(mlModel, side, vec8, sym);
  const scoreRaw = Number(side === 'LONG' ? (live?.scoreLong ?? phaseObj.score ?? 55) : (live?.scoreShort ?? 55));
  const ltbBonus = (side === 'LONG' && (ltbTf.brokenLtb || ltb1h.brokenLtb)) ? 6 : 0;
  const finalScore = Math.min(99, Math.round(scoreRaw + ltbBonus));

  // Monta os 12 Agentes Votantes (exibidos ao vivo na Desk!)
  const agents12 = [
    { id: 'A1', name: 'Regime BTC', vote: botAllowedByRegime ? 'OK' : 'VETO', detail: `${btcRegime.label} (${subBotId})` },
    { id: 'A2', name: 'Fase F1–F6', vote: phaseObj.vetoExtended ? 'VETO' : (['F3', 'F4'].includes(phaseObj.phase) ? 'OK' : 'WAIT'), detail: `${phaseObj.phase} ${phaseObj.phaseName || ''}`.trim() },
    { id: 'A3', name: 'LTA / LTB', vote: (ltbTf.brokenLtb || ltb1h.brokenLtb) ? 'OK' : 'WAIT', detail: ltb1h.brokenLtb ? '↑ Rompeu LTB 1h' : (ltbTf.brokenLtb ? `↑ Rompeu LTB ${tf}` : 'Ativa/Aguardando') },
    { id: 'A4', name: 'Engine OOS', vote: (!cfg.requireOosPositive || (stats.totalExec >= cfg.minBacktestTrades && stats.oosNetPct > 0)) ? 'OK' : 'VETO', detail: `OOS ${fmtSigned(stats.oosNetPct, 1, '%')} (${stats.totalExec}t)` },
    { id: 'A5', name: 'OI Dinheiro', vote: (side === 'SHORT' || oiEff >= cfg.minOiTrend) ? 'OK' : 'VETO', detail: `OI ${fmtSigned(oiEff, 2)}` },
    { id: 'A6', name: 'LSR Squeeze', vote: (side === 'LONG' ? lsr5 <= 0.2 : lsr5 >= -0.2) ? 'OK' : 'WAIT', detail: `LSR ${fmtSigned(lsr5, 2)}` },
    { id: 'A7', name: 'HFT Robôs/s', vote: tpsRatio >= 1.15 ? 'OK' : 'WAIT', detail: `${tps1.toFixed(0)}/s (${tpsRatio}x)` },
    { id: 'A8', name: 'Taker CVD', vote: ((side === 'LONG' ? barInfo.takerRatioLong : barInfo.takerRatioShort) >= cfg.minTakerRatio) ? 'OK' : 'VETO', detail: `Ratio ${(side === 'LONG' ? barInfo.takerRatioLong : barInfo.takerRatioShort).toFixed(2)}` },
    { id: 'A9', name: 'Mediana 20', vote: (side === 'LONG' ? barInfo.aboveMedian20 : barInfo.belowMedian20) ? 'OK' : 'VETO', detail: `$${fmtPrice(barInfo.median20)}` },
    { id: 'A10', name: 'Order Book', vote: corridor.allowed ? 'OK' : 'VETO', detail: corridor.corridorRR ? `Corredor ${corridor.corridorRR}R` : 'Book Neutro' },
    { id: 'A11', name: 'Funding', vote: (!liqSnap?.ok || Math.abs(liqSnap.fundingRate) < 0.00045) ? 'OK' : 'VETO', detail: liqSnap?.ok ? `${(liqSnap.fundingRate * 100).toFixed(3)}%` : '--' },
    { id: 'A12', name: 'ML Online', vote: (!cfg.mlEnabled || mlModel[side === 'SHORT' ? 'short' : 'long'].samples < 3 || mlProb >= cfg.mlMinProb) ? 'OK' : 'VETO', detail: `${mlProb}% prob` }
  ];

  // Validação rigorosa de vetos em cascata
  let veto = null;
  const phaseRank = { F0: 0, F1: 1, F2: 2, F3: 3, F4: 4, F5: -1, F6: 0 };
  const reqPhaseRank = cfg.minPhase === 'F4' ? 4 : cfg.minPhase === 'F3' ? 3 : cfg.minPhase === 'F2' ? 2 : 0;

  if (!botEnabledByUser) veto = `bot_${subBotId}_desligado_desk`;
  else if (!botAllowedByRegime) veto = `btc_reset_bloqueou_${subBotId}`;
  else if (phaseObj.vetoExtended || phaseObj.phase === 'F5') veto = 'fase_F5_esticado';
  else if (reqPhaseRank > 0 && (phaseRank[phaseObj.phase] || 0) < reqPhaseRank) veto = `fase_${phaseObj.phase}_menor_${cfg.minPhase}`;
  else if (cfg.requireLtbBreak && !ltbTf.brokenLtb && !ltb1h.brokenLtb) veto = 'sem_rompimento_LTB';
  else if (!live || !live.directTrigger) veto = `sem_gatilho_engine(${live?.decisionZone?.label || 'aguardando'})`;
  else if (cfg.requireOosPositive && (stats.totalExec < cfg.minBacktestTrades || stats.oosNetPct <= 0)) veto = `oos(${stats.oosNetPct.toFixed(1)}%/${stats.totalExec}t)`;
  else if (side === 'LONG' && oiEff < cfg.minOiTrend) veto = `oi(${oiEff.toFixed(2)}<${cfg.minOiTrend})`;
  else if (cfg.requireMedian20 && ((side === 'LONG' && !barInfo.aboveMedian20) || (side === 'SHORT' && !barInfo.belowMedian20))) veto = 'contra_mediana20';
  else if ((side === 'LONG' ? barInfo.takerRatioLong : barInfo.takerRatioShort) < cfg.minTakerRatio) veto = 'taker_fraco';
  else if ((side === 'LONG' && barInfo.upperWickPct > 42) || (side === 'SHORT' && barInfo.lowerWickPct > 42)) veto = 'pavio_rejeicao_42%';
  else if (!corridor.allowed) veto = corridor.reason;
  else {
    const sideBucket = side === 'SHORT' ? mlModel.short : mlModel.long;
    let reqScore = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
    if (cfg.mlAutoTightenLosingSide && sideBucket.lossStreak >= 2) reqScore += Math.min(10, sideBucket.lossStreak * 3);
    if (finalScore < reqScore) veto = `score(${finalScore}<${reqScore})`;
    else if (cfg.mlEnabled && sideBucket.samples >= 3 && mlProb < cfg.mlMinProb) veto = `ml_veto(${mlProb}%<${cfg.mlMinProb}%)`;
  }

  const smartPartial = (LIQ_MOD && liqSnap?.ok)
    ? LIQ_MOD.resolveSmartPartialTarget(side, entry, cfg.partialTriggerRoePct, cfg.leverage, liqSnap)
    : null;
  const partialMovePct = (cfg.partialTriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100);
  const liq1 = smartPartial ? smartPartial.targetPrice : (side === 'LONG' ? entry * (1 + partialMovePct / 100) : entry * (1 - partialMovePct / 100));
  const target = Number(rawPlan?.target) > 0
    ? Number(rawPlan.target)
    : (side === 'LONG' ? entry + Math.abs(entry - stop) * 4.5 : entry - Math.abs(entry - stop) * 4.5);

  const radarEntry = {
    symbol: sym,
    price: curPrice,
    tf,
    side,
    subBotId,
    phase: phaseObj.phase,
    phaseName: phaseObj.phaseName || '',
    ltbBroken: Boolean(ltbTf.brokenLtb || ltb1h.brokenLtb),
    ltbPrice: ltbTf.ltb?.currentLinePrice || ltb1h.ltb?.currentLinePrice || null,
    score: finalScore,
    mlProb,
    oiEff,
    lsr5,
    tps1,
    tpsRatio,
    takerRatio: side === 'LONG' ? barInfo.takerRatioLong : barInfo.takerRatioShort,
    median20: barInfo.median20,
    verdict: veto ? 'VETOED' : 'APPROVED',
    vetoReason: veto || 'APROVADO 12 AGENTES',
    strategyName: String(best?.strategy?.name || 'Engine v5'),
    stats: {
      totalExec: Number(stats.totalExec || 0),
      winRate: Number(stats.winRate || 0),
      oosNetPct: Number((stats.oosNetPct || 0).toFixed(1))
    },
    plan: { entry, stop, liq1, target, stopDistPct: Number(((Math.abs(entry - stop) / entry) * 100).toFixed(2)) },
    liqSummary: liqSnap?.ok ? { fliRatio: liqSnap.fliRatio, fundingRate: liqSnap.fundingRate, corridorRR: corridor.corridorRR, sources: liqSnap.sourceCount } : null,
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
      subBotId,
      tf,
      entry,
      stop,
      stopDistPct: radarEntry.plan.stopDistPct,
      liq1,
      target,
      score: finalScore,
      mlProb,
      phase: phaseObj.phase,
      ltbBroken: radarEntry.ltbBroken,
      strategyName: radarEntry.strategyName,
      stats: radarEntry.stats,
      reasons: Array.isArray(live?.reasons) ? live.reasons.slice(0, 3) : [],
      vec8
    }
  };
}

/* =========================================================================
 * 8. GESTÃO DE POSIÇÕES ABERTAS (PARCIAL + 0x0 + DEFESA -15% BTC RESET + VÁCUO)
 * ========================================================================= */
function calcCombinedRoe(w, exitPx, cfg) {
  const lev = Number(w.leverage || cfg.leverage);
  const rawRemPct = w.side === 'SHORT'
    ? ((w.entry - exitPx) / w.entry) * 100
    : ((exitPx - w.entry) / w.entry) * 100;
  const remRoePct = (rawRemPct - (ROUNDTRIP_COST * 100)) * lev;
  const remWeight = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 1.0;
  const totalRoePct = Number(w.realizedRoePct || 0) + (remWeight * remRoePct);
  return { totalRoePct, totalNetPct: totalRoePct / Math.max(1, lev), remRoePct };
}

function recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState) {
  const res = calcCombinedRoe(w, exitPx, cfg);
  const rec = {
    id: `TG_${sym}_${w.openedSec || Date.now()}`,
    symbol: sym,
    side: w.side,
    subBotId: w.subBotId || 'G1',
    setupTag: w.setupTag || 'Engine v4',
    leverage: w.leverage || cfg.leverage,
    entry: w.entry,
    exit: exitPx,
    stop: w.stop,
    partialTaken: Boolean(w.partialTaken),
    realizedRoePct: Number((w.realizedRoePct || 0).toFixed(2)),
    beLocked: Boolean(w.beLocked),
    vacWarned: Boolean(w.vacWarned),
    mfePct: Number((w.mfePct || 0).toFixed(2)),
    maePct: Number((w.maePct || 0).toFixed(2)),
    netPct: Number(res.totalNetPct.toFixed(2)),
    roePct: Number(res.totalRoePct.toFixed(2)),
    vec8: Array.isArray(w.vec8) ? w.vec8 : null,
    mlProbAtEntry: w.mlProb || null,
    openedSec: w.openedSec || 0,
    closedAt: Date.now(),
    reason
  };
  rec.mlOutcome = trainMlFromClosedTrade(tgState.mlModel, rec) || 'N/A';

  // Cooldown curto se fechou no 0x0 (reentrada rápida permitida!)
  const nowSec = Math.floor(Date.now() / 1000);
  if (rec.mlOutcome === 'BE_SCRATCH' && rec.beLocked) {
    tgState.cooldownBySym[sym] = nowSec - Math.max(0, cfg.cooldownSec - cfg.beReentrySec);
  } else {
    tgState.cooldownBySym[sym] = nowSec;
  }

  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.history.unshift(rec);
  if (tgState.history.length > 200) tgState.history.length = 200;
  return rec;
}

async function checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg) {
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym];
    const px = numScalar(c?.price, 0);
    if (!px || px <= 0) continue;

    const lev = Number(w.leverage || cfg.leverage);
    const rawPct = w.side === 'SHORT'
      ? ((w.entry - px) / w.entry) * 100
      : ((px - w.entry) / w.entry) * 100;
    const roeNow = (rawPct - (ROUNDTRIP_COST * 100)) * lev;

    if (rawPct > (w.mfePct || 0)) { w.mfePct = rawPct; changed = true; }
    if (rawPct < 0 && Math.abs(rawPct) > (w.maePct || 0)) { w.maePct = Math.abs(rawPct); changed = true; }
    w.lastPrice = px;
    w.lastRoePct = Number(roeNow.toFixed(1));

    // Defesa BTC Reset: posições NEGATIVAS apertam stop para -15% da margem (exceto G5!)
    if (btcRegime?.inAnyReset && w.subBotId !== 'G5' && rawPct < 0 && !w.resetTightened) {
      const maxLossMovePct = (15 / Math.max(1, lev)) / 100;
      const tightPx = w.side === 'LONG' ? w.entry * (1 - maxLossMovePct) : w.entry * (1 + maxLossMovePct);
      if ((w.side === 'LONG' && tightPx > w.stop) || (w.side === 'SHORT' && tightPx < w.stop)) {
        w.stop = Number(tightPx.toPrecision(8));
        w.resetTightened = true;
        changed = true;
      }
    }

    // 1. Checa Stop Loss / 0x0 / Stop Escada
    const hitStop = (w.side === 'LONG' && px <= w.stop) || (w.side === 'SHORT' && px >= w.stop);
    if (hitStop) {
      const reason = w.beLocked ? '🛡️ STOP 0x0 / ESCADA' : (w.resetTightened ? '⚠️ STOP DEFESA BTC RESET (-15%)' : '🛑 STOP LOSS');
      const rec = recordClosedAndLearn(sym, w, px, reason, cfg, tgState);
      delete tgState.watching[sym];
      changed = true;
      if (cfg.notifyClose) {
        await sendTelegramMessage([
          `${rec.roePct >= 0 ? '✅' : '🔴'} <b>ENCERRADA — ${esc(sym)} (${w.side} ${lev}x · ${esc(w.subBotId || 'G1')})</b>`,
          `🏁 Motivo: <b>${esc(reason)}</b>`,
          `🎯 <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(px)}</code>`,
          `💰 ROE Líquido: <b>${fmtSigned(rec.roePct, 1, '%')}</b> (MFE ${fmtSigned(rec.mfePct, 2, '%')})`
        ].join('\n'));
      }
      continue;
    }

    // 2. Trava 0x0 rápida em +beTriggerRoePct (padrão +8% ROE)
    if (!w.beLocked && roeNow >= cfg.beTriggerRoePct) {
      const bePx = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      if ((w.side === 'LONG' && bePx > w.stop) || (w.side === 'SHORT' && bePx < w.stop)) w.stop = bePx;
      w.beLocked = true;
      changed = true;
    }

    // 3. Parcial Única (25% em +20% ROE) + 75% livres no 0x0
    if (!w.partialTaken && roeNow >= cfg.partialTriggerRoePct) {
      const frac = cfg.partialTakePct / 100;
      w.partialTaken = true;
      w.realizedRoePct = Number((roeNow * frac).toFixed(2));
      w.remWeight = Number((1 - frac).toFixed(2));
      const bePx = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      if ((w.side === 'LONG' && bePx > w.stop) || (w.side === 'SHORT' && bePx < w.stop)) w.stop = bePx;
      w.beLocked = true;
      changed = true;
      if (cfg.notifyPartialBe) {
        await sendTelegramMessage([
          `🛡️ <b>PARCIAL ${cfg.partialTakePct}% + 0x0 — ${esc(sym)} (${w.side})</b>`,
          `📈 Bateu <b>${fmtSigned(roeNow, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
          `🔒 Restante (${Math.round(w.remWeight * 100)}%) livre no 0x0 em <code>$${fmtPrice(w.stop)}</code>`
        ].join('\n'));
      }
    }

    // 4. Vácuo de Liquidez (6 Corretoras + eAssets)
    if (!w.vacWarned && rawPct >= 2.2 && LIQ_MOD) {
      try {
        const liqNow = await LIQ_MOD.getLiquiditySnapshot(sym, px, { lsrTrend: numScalar(c?.['lsr_trend:5m'], 0) });
        const vac = LIQ_MOD.detectLiquidityVacuum(w.side, liqNow, c || {});
        if (vac.isVacuum) {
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
            await sendTelegramMessage([
              `⚠️ <b>VÁCUO DE LIQUIDEZ — ${esc(sym)}</b>`,
              `📊 Sinais: <code>${esc(vac.signals.join(' · '))}</code>`,
              `🔒 Stop ajustado para <code>$${fmtPrice(w.stop)}</code>`
            ].join('\n'));
          }
        }
      } catch (_) {}
    }

    // 5. Tempo máximo de permanência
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

/* =========================================================================
 * 9. LOOP PRINCIPAL 24/7 + CONTROLE REMOTO PELA DESK
 * ========================================================================= */
async function processManualCommandIfAny(cfg, stdCoins, tgState) {
  const cmd = cfg.manualCommand;
  if (!cmd || !cmd.id || cmd.id === tgState.lastCommandId) return false;
  tgState.lastCommandId = cmd.id;

  if (cmd.action === 'CLOSE_ALL' && tgState.watching) {
    for (const [sym, w] of Object.entries(tgState.watching)) {
      const px = numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
      recordClosedAndLearn(sym, w, px, '🎛️ FECHADO PELA DESK', cfg, tgState);
      delete tgState.watching[sym];
    }
    log('CMD', 'Comando CLOSE_ALL executado pela Desk.');
    return true;
  }
  if (cmd.action === 'CLOSE_SYM' && cmd.symbol && tgState.watching?.[cmd.symbol]) {
    const sym = String(cmd.symbol).toUpperCase();
    const w = tgState.watching[sym];
    const px = numScalar(stdCoins[sym]?.price, w.lastPrice || w.entry);
    recordClosedAndLearn(sym, w, px, '🎛️ FECHADO PELA DESK', cfg, tgState);
    delete tgState.watching[sym];
    log('CMD', `Posição ${sym} encerrada pela Desk.`);
    return true;
  }
  return false;
}

async function runDaemon() {
  log('BOOT', `Iniciando Bot v4.0.0 Unificado (Poll ${POLL_SEC}s | Turno ${MAX_RUN_MINUTES}m)`);
  loadRealEngineInVm();
  await resolveChatIdIfMissing();

  const deadlineMs = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  let savedState = await fbReq('telegram_cloud_state', 'GET');
  const tgState = {
    watching: (savedState?.watching && typeof savedState.watching === 'object') ? savedState.watching : {},
    history: Array.isArray(savedState?.history) ? savedState.history : [],
    cooldownBySym: (savedState?.cooldownBySym && typeof savedState.cooldownBySym === 'object') ? savedState.cooldownBySym : {},
    mlModel: ensureMlModel(savedState?.mlModel),
    lastCommandId: savedState?.lastCommandId || '',
    btcRegime: savedState?.btcRegime || null
  };

  let cycle = 0;

  while (Date.now() < deadlineMs) {
    cycle++;
    try {
      const [cloudCfg, stdLatest, top3Node] = await Promise.all([
        fbReq('telegram_cloud_config', 'GET'),
        fbReq('standardized_latest', 'GET'),
        fbReq('ml_top3_tracker', 'GET')
      ]);

      const cfg = mergeRuntimeConfig(cloudCfg);
      const stdCoins = unpackStandardizedCoins(stdLatest);
      const allSyms = Object.keys(stdCoins).filter((s) => s !== 'BTCUSDT' && s.endsWith('USDT'));

      if (!allSyms.length) {
        log('WAIT', `Ciclo #${cycle}: standardized_latest vazio; aguardando coletor.`);
        await sleep(POLL_SEC * 1000);
        continue;
      }

      const btcRegime = await evaluateBtcMacroRegime(stdCoins, tgState.btcRegime);
      tgState.btcRegime = btcRegime;

      let stateDirty = await processManualCommandIfAny(cfg, stdCoins, tgState);
      const watchChanged = await checkOpenVirtualSignals(stdCoins, btcRegime, tgState, cfg);
      if (watchChanged) stateDirty = true;

      // Seleciona candidatas: Top 3 do coletor + Top ranqueadas por Estágio/Score/OI
      const candSet = new Set();
      const top3Now = Array.isArray(top3Node?.top3Now) ? top3Node.top3Now : [];
      top3Now.forEach((x) => { if (x?.s && stdCoins[x.s]) candSet.add(x.s); });

      allSyms
        .map((s) => ({
          s,
          rank: (Number(stdCoins[s].__stageScore) || 50) + (stdCoins[s].__stage === 3 ? 25 : stdCoins[s].__stage === 2 ? 15 : 0) + getEffectiveOiTrend(stdCoins[s])
        }))
        .sort((a, b) => b.rank - a.rank)
        .slice(0, cfg.engineMaxCandidates)
        .forEach((x) => candSet.add(x.s));

      const candidates = Array.from(candSet).slice(0, cfg.engineMaxCandidates);
      const btcCandlesTf = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);

      const scannedQueue = [];
      const nowSec = Math.floor(Date.now() / 1000);

      for (const sym of candidates) {
        const res = await auditCandidateFull(sym, stdCoins[sym], btcCandlesTf, btcRegime, tgState.mlModel, cfg);
        if (res.radarEntry) scannedQueue.push(res.radarEntry);

        if (cfg.paused || !res.signal) continue;
        const sig = res.signal;
        if (tgState.watching[sym]) continue;

        const openList = Object.values(tgState.watching);
        const openLong = openList.filter((x) => x.side === 'LONG').length;
        const openShort = openList.filter((x) => x.side === 'SHORT').length;
        if (openList.length >= cfg.maxOpenPositions) continue;
        if (sig.side === 'LONG' && openLong >= cfg.maxOpenLong) continue;
        if (sig.side === 'SHORT' && openShort >= cfg.maxOpenShort) continue;
        if (nowSec - (tgState.cooldownBySym[sym] || 0) < cfg.cooldownSec) continue;

        tgState.watching[sym] = {
          symbol: sym,
          side: sig.side,
          subBotId: sig.subBotId,
          tf: sig.tf,
          setupTag: `${sig.strategyName} (${sig.phase})`,
          leverage: cfg.leverage,
          entry: sig.entry,
          stop: sig.stop,
          liq1: sig.liq1,
          target: sig.target,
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
          openedSec: nowSec
        };
        tgState.cooldownBySym[sym] = nowSec;
        stateDirty = true;

        log('SIGNAL', `🚀 ${sig.side} ${sym} (${sig.subBotId} | ${sig.phase} | Score ${sig.score} | ML ${sig.mlProb}%)`);
        if (cfg.notifyEntry) {
          const chartLink = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${sig.tf}`;
          await sendTelegramMessage([
            `${sig.side === 'LONG' ? '🟢' : '🔴'} <b>SINAL ${sig.side} ${cfg.leverage}x — ${esc(sym)} (${sig.subBotId} · ${sig.phase})</b>`,
            `📐 ${esc(sig.strategyName)} ${sig.ltbBroken ? '• <b>↑ ROMPEU LTB</b>' : ''}`,
            `🎯 Entrada: <code>$${fmtPrice(sig.entry)}</code> | 🛑 Stop: <code>$${fmtPrice(sig.stop)}</code> (${sig.stopDistPct}%)`,
            `🛡️ Parcial ${cfg.partialTakePct}% (+0x0): <code>$${fmtPrice(sig.liq1)}</code> | 🌊 Alvo: <code>$${fmtPrice(sig.target)}</code>`,
            `📊 Score: <b>${sig.score}/100</b> | ML: <b>${sig.mlProb}%</b> | OOS: <b>${fmtSigned(sig.stats.oosNetPct, 1, '%')}</b>`,
            `🔗 <a href="${chartLink}">Abrir no Supergráfico Pro</a>`
          ].join('\n'));
        }
      }

      // Publica telemetria ao vivo para a Aba Desk navegar automaticamente!
      await fbReq('desk_live_radar', 'PUT', {
        version: '4.0.0',
        cycle,
        ts: Date.now(),
        paused: cfg.paused,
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
          sideMode: cfg.sideMode,
          engineTf: cfg.engineTf,
          minScoreLong: cfg.minScoreLong,
          minPhase: cfg.minPhase,
          requireLtbBreak: cfg.requireLtbBreak,
          leverage: cfg.leverage,
          maxStopPct: cfg.maxStopPct
        },
        watchingCount: Object.keys(tgState.watching).length,
        scannedQueue
      });

      if (stateDirty || cycle % 3 === 0) {
        await fbReq('telegram_cloud_state', 'PUT', {
          ...tgState,
          updatedAt: Date.now(),
          version: '4.0.0'
        });
      }

      log('CYCLE', `#${cycle} OK | BTC: ${btcRegime.label} | Auditadas: ${scannedQueue.length} | Abertas: ${Object.keys(tgState.watching).length} | Paused: ${cfg.paused}`);
    } catch (err) {
      log('LOOP-ERR', err?.message || String(err));
    }

    await sleep(POLL_SEC * 1000);
  }
  log('DONE', `Turno v4.0.0 concluído (${cycle} ciclos).`);
}

if (require.main === module) {
  runDaemon().catch((err) => {
    console.error('[TG-BOT-FATAL]', err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  ENV_DEFAULTS,
  mergeRuntimeConfig,
  unpackStandardizedCoins,
  getEffectiveOiTrend,
  calcClosedBarAnalytics,
  loadRealEngineInVm,
  auditCandidateFull
};

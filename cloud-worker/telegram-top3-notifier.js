/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — MOTOR REAL DA ENGINE + ML ONLINE
 * Arquivo: cloud-worker/telegram-top3-notifier.js (v3.0.1)
 * Node.js 20 Puro (Zero Dependências Externas) • 24/7 Sidecar Daemon
 * - Carrega e executa a SUA engine real (js/strategy/backtest-engine.js + módulos oficiais)
 *   em sandbox VM seguro no Node.js — usando exatamente as mesmas regras Wyckoff, Ignição,
 *   Reversões Spring/UTAD, OOS 30% e planos táticos do chart.html / backtest.html!
 * - Modo Surf de Reversões: realiza 25% UMA ÚNICA VEZ (+20% ROE padrão) e deixa 75% livres no 0x0
 * - Escolha completa na nuvem (LONG_ONLY | SHORT_ONLY | BOTH) com Hot-Reload via Firebase
 * - Fallback automático quando ml_top3_tracker/top3Now vier vazio + Log de vetos por ciclo
 * - Histórico persistente + Machine Learning Online (aprende com cada erro e acerto real)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();

const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const POLL_SEC = Math.max(15, Number(process.env.TG_POLL_SEC || 25));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage

const ENV_DEFAULTS = {
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(), // LONG_ONLY | SHORT_ONLY | BOTH
  engineTf: String(process.env.TG_ENGINE_TF || '15m'), // 5m | 15m | 1h
  engineCandlesLimit: Math.max(120, Math.min(400, Number(process.env.TG_ENGINE_CANDLES || 240))),
  engineMaxCandidates: Math.max(3, Math.min(14, Number(process.env.TG_ENGINE_CANDIDATES || 8))),
  requireOosPositive: String(process.env.TG_REQUIRE_OOS || 'true').toLowerCase() !== 'false',
  minBacktestTrades: Math.max(1, Number(process.env.TG_MIN_BT_TRADES || 2)),
  enableReversals: String(process.env.TG_ENABLE_REVERSALS || 'true').toLowerCase() !== 'false',
  allowFallbackShortlist: String(process.env.TG_ALLOW_FALLBACK_SHORTLIST || 'true').toLowerCase() !== 'false',
  minScoreLong: Number(process.env.TG_MIN_SCORE_LONG || process.env.TG_MIN_SCORE || 68),
  minScoreShort: Number(process.env.TG_MIN_SCORE_SHORT || 72),
  minOiTrend: Number(process.env.TG_MIN_OI_TREND || 2.5),
  maxStopPct: Math.max(0.8, Math.min(9.5, Number(process.env.TG_MAX_STOP_PCT || 4.5))),
  minStopPct: Math.max(0.4, Math.min(3.0, Number(process.env.TG_MIN_STOP_PCT || 1.0))),
  leverage: Math.max(1, Math.min(50, Number(process.env.TG_PRESET_LEVERAGE || 10))),
  partialTakePct: Math.max(10, Math.min(50, Number(process.env.TG_PARTIAL_PCT || 25))),
  partialTriggerRoePct: Math.max(5, Number(process.env.TG_PARTIAL_ROE_PCT || 20)),
  maxHoldHours: Math.max(4, Math.min(72, Number(process.env.TG_MAX_HOLD_HOURS || 24))),
  autoTightenVacuum: String(process.env.TG_AUTO_TIGHTEN_VACUUM || 'false').toLowerCase() === 'true',
  maxOpenPositions: Math.max(1, Number(process.env.TG_MAX_OPEN || 6)),
  maxOpenLong: Math.max(1, Number(process.env.TG_MAX_OPEN_LONG || 4)),
  maxOpenShort: Math.max(0, Number(process.env.TG_MAX_OPEN_SHORT || 2)),
  cooldownMin: Math.max(15, Number(process.env.TG_COOLDOWN_MIN || 60)),
  mlEnabled: String(process.env.TG_ML_ENABLED || 'true').toLowerCase() !== 'false',
  mlMinProb: Math.max(20, Math.min(85, Number(process.env.TG_ML_MIN_PROB || 46))),
  mlAutoTightenLosingSide: String(process.env.TG_ML_AUTO_TIGHTEN || 'true').toLowerCase() !== 'false',
  verboseCycleLog: String(process.env.TG_VERBOSE_LOG || 'true').toLowerCase() !== 'false',
  notifyEntry: true,
  notifyPartialBe: true,
  notifyVacuum: true,
  notifyClose: true
};

const FEATURE_NAMES = [
  'OI_Fluxo',
  'LSR_Squeeze',
  'Compressao_R3_R5',
  'Salto_TPS_HFT',
  'Forca_vs_BTC',
  'RSI_Reversao',
  'OOS_Engine',
  'WinRate_Engine'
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

let CACHED_ENGINE = null;
let CACHED_ENGINE_INFO = { loaded: false, version: 'N/A', files: [] };
const KLINE_CACHE = new Map();
let CYCLE_COUNTER = 0;

/* =========================================================================
   1. UTILITÁRIOS PUROS (LOG, ESCAPE, FIREBASE REST & TELEGRAM API)
   ========================================================================= */
function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [TG-ENGINE:${tag}] ${msg}`);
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
  if (!Number.isFinite(n)) return 0;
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
  return n.toFixed(5);
}

function fmtSigned(v, d = 2, suf = '') {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`;
}

function mergeRuntimeConfig(cloudCfg) {
  const merged = Object.assign({}, ENV_DEFAULTS);
  if (cloudCfg && typeof cloudCfg === 'object') {
    for (const key of Object.keys(ENV_DEFAULTS)) {
      if (cloudCfg[key] !== undefined && cloudCfg[key] !== null && cloudCfg[key] !== '') {
        merged[key] = cloudCfg[key];
      }
    }
    // Compatibilidade com chaves alternativas de direção no Firebase
    if (!cloudCfg.sideMode && (cloudCfg.directionMode || cloudCfg.direction)) {
      merged.sideMode = cloudCfg.directionMode || cloudCfg.direction;
    }
  }
  const sm = String(merged.sideMode || 'BOTH').toUpperCase();
  merged.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  merged.engineTf = ['5m', '15m', '1h'].includes(String(merged.engineTf)) ? String(merged.engineTf) : '15m';
  merged.maxStopPct = clamp(merged.maxStopPct, 0.8, 9.5);
  merged.minStopPct = clamp(merged.minStopPct, 0.4, merged.maxStopPct);
  merged.leverage = clamp(merged.leverage, 1, 50);
  merged.partialTakePct = clamp(merged.partialTakePct, 10, 50);
  merged.partialTriggerRoePct = clamp(merged.partialTriggerRoePct, 5, 100);
  merged.maxHoldHours = clamp(merged.maxHoldHours, 4, 72);
  merged.cooldownSec = Math.max(900, Number(merged.cooldownMin || 60) * 60);

  // Normaliza mlMinProb caso tenha sido salvo em decimal (0.46 -> 46)
  const rawProb = Number(merged.mlMinProb);
  if (Number.isFinite(rawProb) && rawProb > 0 && rawProb <= 1) {
    merged.mlMinProb = Math.round(rawProb * 100);
  }
  merged.mlMinProb = clamp(merged.mlMinProb, 20, 85);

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
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000)
    };
    if (bodyObj !== null) opts.body = JSON.stringify(bodyObj);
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
        if (chat?.id) { TELEGRAM_CHAT_ID = String(chat.id); return TELEGRAM_CHAT_ID; }
      }
    }
  } catch (_) {}
  return '';
}

async function sendTelegramHtml(htmlText) {
  if (!TELEGRAM_BOT_TOKEN) return { ok: false, reason: 'missing-token' };
  const chatId = await resolveChatIdIfMissing();
  if (!chatId) return { ok: false, reason: 'missing-chat-id' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    });
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && data?.ok), description: data?.description || '' };
  } catch (err) {
    return { ok: false, reason: err?.message || 'network-error' };
  }
}

/* =========================================================================
   2. CARREGADOR REAL DA SUA ENGINE (js/strategy/backtest-engine.js EM NODE VM)
   ========================================================================= */
function findRepoRoot() {
  const candidates = [
    path.resolve(__dirname, '..'),
    process.cwd(),
    path.resolve(process.cwd(), '..')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'js/strategy/backtest-engine.js'))) return dir;
  }
  return path.resolve(__dirname, '..');
}

function loadRealEncryptosEngine() {
  if (CACHED_ENGINE) return CACHED_ENGINE;

  const repoRoot = findRepoRoot();
  const memStore = new Map();
  const localStorageShim = {
    getItem: (k) => (memStore.has(String(k)) ? memStore.get(String(k)) : null),
    setItem: (k, v) => { memStore.set(String(k), String(v)); },
    removeItem: (k) => { memStore.delete(String(k)); },
    clear: () => { memStore.clear(); }
  };

  const sandbox = {
    console,
    Math,
    Date,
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
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    localStorage: localStorageShim,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init?.detail; },
    document: undefined, // Impede auto-injeção de <script> DOM no Node.js
    module: undefined,
    exports: undefined
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  const loadedFiles = [];

  for (const relPath of ENGINE_LOAD_ORDER) {
    const absPath = path.join(repoRoot, relPath);
    if (!fs.existsSync(absPath)) continue;
    try {
      const src = fs.readFileSync(absPath, 'utf8');
      vm.runInContext(src, ctx, { filename: relPath, timeout: 5000 });
      loadedFiles.push(relPath);
    } catch (err) {
      log('LOAD-WARN', `Aviso ao carregar ${relPath}: ${err?.message || 'erro'}`);
    }
  }

  const eng = sandbox.EncryptosBacktestEngine;
  if (eng && typeof eng.runFullOptimization === 'function') {
    CACHED_ENGINE = eng;
    CACHED_ENGINE_INFO = {
      loaded: true,
      version: String(eng.VERSION || '5.0.0'),
      files: loadedFiles
    };
    log('ENGINE-OK', `⚙️ Engine Real carregada v${CACHED_ENGINE_INFO.version} (${loadedFiles.length} módulos oficiais)!`);
    return CACHED_ENGINE;
  }

  log('ENGINE-ERR', `Não foi possível inicializar window.EncryptosBacktestEngine em ${repoRoot}.`);
  return null;
}

/* =========================================================================
   3. FEED DE CANDLES SEM BLOQUEIO HTTP 451 (BINANCE VISION + OKX + BYBIT)
   ========================================================================= */
async function fetchKlinesResilient(symbol, tf, limit) {
  const sym = String(symbol || '').toUpperCase();
  const cacheKey = `${sym}_${tf}_${limit}`;
  const ttlMs = sym === 'BTCUSDT' ? 60000 : 45000;
  const cached = KLINE_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts < ttlMs)) return cached.rows;

  let rows = [];

  // 1. Binance Vision (sem geo-block nos runners US do GitHub Actions)
  try {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`, {
      signal: AbortSignal.timeout(7000)
    });
    if (r.ok) {
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 60) {
        rows = arr.map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: parseFloat(k[1]),
          high: parseFloat(k[2]),
          low: parseFloat(k[3]),
          close: parseFloat(k[4]),
          volume: parseFloat(k[5]),
          quoteVolume: parseFloat(k[7]) || 0,
          takerBuyVol: parseFloat(k[9]) || (parseFloat(k[5]) * (parseFloat(k[4]) >= parseFloat(k[1]) ? 0.56 : 0.44))
        }));
      }
    }
  } catch (_) {}

  // 2. Fallback OKX Swap (microcaps exclusivas de Futuros)
  if (rows.length < 60) {
    try {
      const base = sym.replace(/USDT$/, '');
      const barMap = { '5m': '5m', '15m': '15m', '1h': '1H' };
      const r = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${base}-USDT-SWAP&bar=${barMap[tf] || '15m'}&limit=${Math.min(limit, 300)}`, {
        signal: AbortSignal.timeout(7000)
      });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length >= 60) {
          rows = d.data.slice().reverse().map((k) => {
            const o = parseFloat(k[1]);
            const h = parseFloat(k[2]);
            const l = parseFloat(k[3]);
            const c = parseFloat(k[4]);
            const v = parseFloat(k[5]) || 1;
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open: o, high: h, low: l, close: c, volume: v,
              quoteVolume: v * c,
              takerBuyVol: v * (c >= o ? 0.56 : 0.44)
            };
          });
        }
      }
    } catch (_) {}
  }

  // 3. Fallback Bybit Linear
  if (rows.length < 60) {
    try {
      const ivMap = { '5m': '5', '15m': '15', '1h': '60' };
      const r = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${sym}&interval=${ivMap[tf] || '15'}&limit=${Math.min(limit, 200)}`, {
        signal: AbortSignal.timeout(7000)
      });
      if (r.ok) {
        const d = await r.json();
        const list = d?.result?.list;
        if (Array.isArray(list) && list.length >= 60) {
          rows = list.slice().reverse().map((k) => {
            const o = parseFloat(k[1]);
            const h = parseFloat(k[2]);
            const l = parseFloat(k[3]);
            const c = parseFloat(k[4]);
            const v = parseFloat(k[5]) || 1;
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open: o, high: h, low: l, close: c, volume: v,
              quoteVolume: parseFloat(k[6]) || (v * c),
              takerBuyVol: v * (c >= o ? 0.56 : 0.44)
            };
          });
        }
      }
    } catch (_) {}
  }

  if (rows.length >= 60) {
    KLINE_CACHE.set(cacheKey, { ts: Date.now(), rows });
    if (KLINE_CACHE.size > 60) {
      const firstKey = KLINE_CACHE.keys().next().value;
      KLINE_CACHE.delete(firstKey);
    }
  }
  return rows;
}

/* =========================================================================
   4. MACHINE LEARNING ONLINE SIMPLES E REAL (APRENDE COM ERROS E ACERTOS)
   ========================================================================= */
function createDefaultSideModel() {
  return {
    samples: 0, wins: 0, megaWins: 0, losses: 0, breakevens: 0, lossStreak: 0, totalRoePct: 0,
    bias: 0.15,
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
    version: '3.0.1',
    featureNames: FEATURE_NAMES,
    long: norm(m.long),
    short: norm(m.short),
    symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {}
  };
}

function buildFeatureVec8FromEngine(side, coinObj, stats) {
  const isLong = side === 'LONG';
  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, 0);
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

  const fOi = isLong ? clamp((oi5 - 2.0) / 18.0, -1, 1) : clamp((-oi5 - 1.0) / 14.0, -1, 1);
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
    outcome = 'MEGA_WIN'; y = 1.0; lr = 0.14;
    bucket.wins += 1; bucket.megaWins += 1; bucket.lossStreak = 0;
  } else if (roe >= 3.0) {
    outcome = 'WIN'; y = 1.0; lr = 0.09;
    bucket.wins += 1; bucket.lossStreak = 0;
  } else if (roe <= -3.5) {
    outcome = 'LOSS_TRAP'; y = 0.0; lr = 0.12;
    bucket.losses += 1; bucket.lossStreak = (bucket.lossStreak || 0) + 1;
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
    if (y === 1.0) prevMem.wins += 1;
    else prevMem.losses += 1;
    prevMem.lastTs = Date.now();
    mlModel.symbolMemory[tradeRec.symbol] = prevMem;
  }
  return outcome;
}

/* =========================================================================
   5. TRIAGEM RÁPIDA DE CANDIDATAS (COM FALLBACK SEGURO SE TOP3 VIER VAZIO)
   ========================================================================= */
function selectShortlistForEngine(stdCoins, top3Map, watching, cfg) {
  const ranked = [];
  const fallbackPool = [];

  for (const [sym, c] of Object.entries(stdCoins)) {
    if (!c || typeof c !== 'object' || sym === 'BTCUSDT' || watching[sym]) continue;
    const price = numScalar(c.price, 0);
    if (!Number.isFinite(price) || price <= 0) continue;

    const oi5 = numScalar(c['oi_trend:5m'] ?? c.oi_trend, 0);
    const lsrVal = numScalar(c['lsr:5m'] ?? c.lsr, 1.0);
    const tps1 = numScalar(c['trades_second:1m'] ?? c.trades_second, 0);
    const tps30 = numScalar(c['trades_second:30m'] ?? c['trades_second:5m'], 1);
    const tpsRatio = tps1 / Math.max(0.5, tps30);
    const rngMax = Math.max(
      numScalar(c['range_level:5m'], 0),
      numScalar(c['range_level:15m'], 0),
      numScalar(c['range_level:1h'], 0),
      numScalar(c['range_level:4h'], 0)
    );
    const eb5 = numScalar(c['exp_btc:5m'] ?? c.exp_btc, 0);
    const stageScore = numScalar(c.sc4p ?? c.__stageScore ?? c.score, 0);

    let prio = 0;
    if (top3Map[sym]) prio += 40;
    if (cfg.sideMode !== 'SHORT_ONLY' && oi5 >= cfg.minOiTrend) prio += 20 + Math.min(15, oi5 * 0.5);
    if (cfg.sideMode !== 'LONG_ONLY' && oi5 <= -1.5 && lsrVal >= 1.75) prio += 22;
    if (rngMax >= 3) prio += rngMax * 3;
    if (tpsRatio >= 1.1) prio += Math.min(15, (tpsRatio - 1) * 15);
    prio += Math.min(10, Math.abs(eb5));

    const entry = { sym, coinObj: c, prio, stageScore, rankTop3: top3Map[sym]?.rk || null, fromFallback: false };
    if (prio >= 18) {
      ranked.push(entry);
    } else if (cfg.allowFallbackShortlist) {
      // Score auxiliar para fallback quando top3Now vier vazio no Firebase
      const fbScore = (stageScore * 0.6) + Math.min(20, Math.abs(oi5) * 2) + (rngMax * 3) + Math.min(15, tpsRatio * 6);
      fallbackPool.push({ ...entry, prio: fbScore, fromFallback: true });
    }
  }

  ranked.sort((a, b) => b.prio - a.prio);

  // Se top3Now veio vazio e a shortlist principal ficou curta (< 3), completa com as melhores do painel
  if (cfg.allowFallbackShortlist && ranked.length < Math.min(3, cfg.engineMaxCandidates)) {
    fallbackPool.sort((a, b) => b.prio - a.prio);
    for (const fb of fallbackPool) {
      if (ranked.length >= cfg.engineMaxCandidates) break;
      ranked.push(fb);
    }
  }

  return ranked.slice(0, cfg.engineMaxCandidates);
}

function evaluateCoinWithRealEngine(eng, sym, coinObj, candles, btcCandles, cfg, mlModel) {
  const mode = cfg.sideMode === 'LONG_ONLY' ? 'IGNITION_LONG' : 'IGNITION_BOTH';
  const opt = eng.runFullOptimization({
    symbol: sym,
    tf: cfg.engineTf,
    mode,
    candles,
    btcCandles,
    oiPoints: [],
    lsrPoints: [],
    fundingRate: 0,
    eassetsSnapshot: coinObj,
    timelineRows: [],
    config: {
      leverage: cfg.leverage,
      stopMode: 'STRUCTURAL',
      stopFixedPct: cfg.maxStopPct,
      beTriggerPct: cfg.partialTriggerRoePct,
      totalCostPct: 0.15
    }
  });

  if (!opt?.ok || !opt.best) {
    return { signal: null, veto: 'engine_no_best' };
  }

  const best = opt.best;
  const stats = best.stats || {};
  const live = opt.liveStatus || eng.evaluateLiveStatus?.(best, opt.features, {
    symbol: sym, tf: cfg.engineTf, mode
  });

  if (!live || !live.directTrigger) {
    const st = live?.status || live?.state || 'sem_gatilho';
    return { signal: null, veto: `no_directTrigger(${st})` };
  }

  const rawPlan = live.livePlan || live.tacticalPlan;
  if (!rawPlan || !rawPlan.entry) {
    return { signal: null, veto: 'no_tacticalPlan' };
  }

  const side = String(rawPlan.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
  if (cfg.sideMode === 'LONG_ONLY' && side !== 'LONG') {
    return { signal: null, veto: 'side_LONG_ONLY' };
  }
  if (cfg.sideMode === 'SHORT_ONLY' && side !== 'SHORT') {
    return { signal: null, veto: 'side_SHORT_ONLY' };
  }

  // Filtro anti-ilusão usando as estatísticas reais do backtest da sua engine
  const totalExec = Number(stats.totalExec || 0);
  const oosNetPct = Number(stats.oosNetPct || 0);
  if (cfg.requireOosPositive) {
    if (totalExec < cfg.minBacktestTrades) {
      return { signal: null, veto: `bt_trades(${totalExec}<${cfg.minBacktestTrades})` };
    }
    if (oosNetPct <= 0) {
      return { signal: null, veto: `oos_negativo(${oosNetPct.toFixed(1)}%)` };
    }
  }

  // Filtro de dinheiro novo (OI_Trend) no LONG
  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, 0);
  if (side === 'LONG' && oi5 < cfg.minOiTrend) {
    return { signal: null, veto: `oi5m(${oi5.toFixed(2)}<${cfg.minOiTrend})` };
  }

  const score = Number(side === 'LONG' ? (live.scoreLong ?? 75) : (live.scoreShort ?? live.scoreLong ?? 75));
  const sideBucket = side === 'SHORT' ? mlModel.short : mlModel.long;
  let reqScore = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
  if (cfg.mlAutoTightenLosingSide && sideBucket.lossStreak >= 2) {
    reqScore += Math.min(10, sideBucket.lossStreak * 3);
  }
  if (score < reqScore) {
    return { signal: null, veto: `score(${Math.round(score)}<${reqScore})` };
  }

  // Aplica teto rígido de stop (ex: máx 4.5%) sobre o stop estrutural da engine
  const entry = Number(rawPlan.entry) || numScalar(coinObj?.price, 0);
  let stop = Number(rawPlan.stop);
  const maxDist = entry * (cfg.maxStopPct / 100);
  const minDist = entry * (cfg.minStopPct / 100);
  if (!Number.isFinite(stop) || stop <= 0 || (side === 'LONG' && stop >= entry) || (side === 'SHORT' && stop <= entry)) {
    stop = side === 'LONG' ? entry - maxDist : entry + maxDist;
  } else {
    const dist = clamp(Math.abs(entry - stop), minDist, maxDist);
    stop = side === 'LONG' ? entry - dist : entry + dist;
  }

  const stopDistPct = (Math.abs(entry - stop) / entry) * 100;
  const partialMovePct = (cfg.partialTriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100);
  const partialPrice = side === 'LONG' ? entry * (1 + partialMovePct / 100) : entry * (1 - partialMovePct / 100);
  const target = Number(rawPlan.target) > 0
    ? Number(rawPlan.target)
    : (side === 'LONG' ? entry + Math.abs(entry - stop) * 5.0 : entry - Math.abs(entry - stop) * 5.0);

  return {
    veto: null,
    signal: {
      symbol: sym,
      side,
      entry,
      stop,
      stopDistPct,
      liq1: partialPrice,
      target,
      score: Math.round(score),
      pillars: live.sixPillarsCount || 5,
      strategyName: String(best.strategy?.name || 'Engine Campeã'),
      stats: {
        totalExec,
        winRate: Number(stats.winRate || 0),
        netReturnPct: Number(stats.netReturnPct || 0),
        oosNetPct: Number(oosNetPct.toFixed(2)),
        maxWavePct: Number(stats.maxWavePct || 0)
      },
      reasons: Array.isArray(live.reasons) ? live.reasons.slice(0, 3) : [],
      vec8: buildFeatureVec8FromEngine(side, coinObj, stats)
    }
  };
}

/* =========================================================================
   6. GESTÃO DE SURF (1 PARCIAL 25% + 75% LIVRE NO 0x0 & TREINO ML ONLINE)
   ========================================================================= */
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
    setupTag: w.setupTag || 'Engine v5',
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
  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.history.unshift(rec);
  if (tgState.history.length > 200) tgState.history.length = 200;
  return rec;
}

async function checkOpenVirtualSignals(stdCoins, tgState, cfg) {
  if (!tgState.watching || typeof tgState.watching !== 'object') return false;
  let changed = false;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym];
    const px = numScalar(c?.price, 0);
    const lev = Number(w.leverage || cfg.leverage);

    if (nowSec - (w.openedSec || 0) > maxHoldSec) {
      const closePx = px > 0 ? px : w.entry;
      const rec = recordClosedAndLearn(sym, w, closePx, `⏱️ Encerramento ${cfg.maxHoldHours}h (Surf)`, cfg, tgState);
      if (cfg.notifyClose) {
        const ic = rec.roePct >= 0 ? '✅' : '🔴';
        await sendTelegramHtml(`${ic} <b>ENCERRADO ${cfg.maxHoldHours}H (${rec.mlOutcome}) — ${esc(sym)} (${w.side})</b>\n🎯 <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(closePx)}</code> | Total: <b>${fmtSigned(rec.roePct, 1, '% ROE')}</b>`);
      }
      delete tgState.watching[sym];
      changed = true;
      continue;
    }

    if (!px || !w.entry) continue;

    const rawPct = w.side === 'SHORT' ? ((w.entry - px) / w.entry) * 100 : ((px - w.entry) / w.entry) * 100;
    const currentLegRoePct = (rawPct - (ROUNDTRIP_COST * 100)) * lev;

    if (rawPct > (w.mfePct || 0)) { w.mfePct = Number(rawPct.toFixed(2)); changed = true; }
    if (rawPct < (w.maePct || 0)) { w.maePct = Number(rawPct.toFixed(2)); changed = true; }

    // 1. Stop inicial ou 0x0 pós-parcial
    const hitStop = (w.side === 'LONG' && px <= w.stop) || (w.side === 'SHORT' && px >= w.stop);
    if (hitStop) {
      const reason = w.partialTaken ? '🛡️ 0x0 PÓS-PARCIAL 25% (LUCRO NO BOLSO)' : '🛑 STOP LOSS';
      const rec = recordClosedAndLearn(sym, w, px, reason, cfg, tgState);
      if (cfg.notifyClose) {
        const ic = rec.roePct > 1 ? '✅' : (rec.roePct >= -1 ? '🛡️' : '🛑');
        const sb = tgState.mlModel[w.side === 'SHORT' ? 'short' : 'long'];
        await sendTelegramHtml([
          `${ic} <b>${esc(reason)} — ${esc(sym)} (${w.side} ${lev}x)</b>`,
          `🎯 <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(px)}</code> • Total: <b>${fmtSigned(rec.roePct, 1, '% ROE')}</b> (Pico +${rec.mfePct}%)`,
          `🧠 ML aprendeu (<b>${rec.mlOutcome}</b>) • ${w.side}: ${sb.wins}W / ${sb.losses}L`
        ].join('\n'));
      }
      delete tgState.watching[sym];
      changed = true;
      continue;
    }

    // 2. ÚNICA PARCIAL DE 25% + 75% LIVRE NO 0x0
    if (!w.partialTaken && currentLegRoePct >= cfg.partialTriggerRoePct) {
      const pFrac = cfg.partialTakePct / 100;
      const lockedProfitRoe = Number((pFrac * currentLegRoePct).toFixed(2));
      w.partialTaken = true;
      w.beLocked = true;
      w.remWeight = Number((1 - pFrac).toFixed(2));
      w.realizedRoePct = lockedProfitRoe;
      w.partialPrice = px;
      w.stop = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      changed = true;

      if (cfg.notifyPartialBe) {
        await sendTelegramHtml([
          `💰🛡️ <b>PARCIAL ${cfg.partialTakePct}% + 0x0 TRAVADO — ${esc(sym)} (${w.side})</b>`,
          `📈 Onda bateu <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
          `💵 Lucro garantido: <b>+${lockedProfitRoe.toFixed(1)}% ROE</b> • 🌊 <b>${Math.round(w.remWeight * 100)}% livre p/ surfar</b>`,
          `🔒 Stop no 0x0 pós-0,15%: <code>$${fmtPrice(w.stop)}</code>`
        ].join('\n'));
      }
    }

    // 3. Alerta de Vácuo / Exaustão sem cortar o surf
    if (w.partialTaken && !w.vacWarned && rawPct >= 3.0 && c) {
      const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 50);
      const oi5 = numScalar(c['oi_trend:5m'] ?? c.oi_trend, 1);
      const lsr5 = numScalar(c['lsr_trend:5m'] ?? c.lsr_trend, 0);
      const vacLong = w.side === 'LONG' && rsi5 >= 76 && oi5 <= 0 && lsr5 > 0;
      const vacShort = w.side === 'SHORT' && rsi5 <= 24 && oi5 <= 0 && lsr5 < 0;
      if (vacLong || vacShort) {
        w.vacWarned = true;
        changed = true;
        if (cfg.notifyVacuum) {
          const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${cfg.engineTf}`;
          await sendTelegramHtml([
            `⚠️ <b>ALERTA DE VÁCUO / EXAUSTÃO — ${esc(sym)}</b>`,
            `📊 Perna livre em <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> • RSI: <b>${rsi5.toFixed(1)}</b> • OI parou (<b>${oi5.toFixed(2)}</b>)`,
            `🌊 Stop segue livre no 0x0 • <a href="${chartUrl}">Abrir Gráfico</a>`
          ].join('\n'));
        }
      }
    }
  }
  return changed;
}

/* =========================================================================
   7. CICLO PRINCIPAL (ENGINE REAL + HOT-RELOAD CONFIG + DIAGNÓSTICO POR CICLO)
   ========================================================================= */
async function runCloudAlertCycle() {
  CYCLE_COUNTER++;
  if (!TELEGRAM_BOT_TOKEN) return { ok: false, reason: 'no-token' };

  const eng = loadRealEncryptosEngine();
  if (!eng) {
    log('CYCLE', `#${CYCLE_COUNTER} ABORTADO: Engine não carregada.`);
    return { ok: false, reason: 'engine-not-loaded' };
  }

  const [stdPack, top3Pack, savedState, cloudCfg] = await Promise.all([
    fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('telegram_cloud_config', 'GET')
  ]);

  const stdCoins = stdPack?.coins || stdPack?.data;
  if (!stdCoins || typeof stdCoins !== 'object') {
    log('CYCLE', `#${CYCLE_COUNTER} ABORTADO: standardized_latest sem moedas no Firebase.`);
    return { ok: false, reason: 'no-coins' };
  }

  const cfg = mergeRuntimeConfig(cloudCfg);
  const nowSec = Math.floor(Date.now() / 1000);
  const tgState = Object.assign({ cooldownBySym: {}, watching: {}, history: [], totalSent: 0 }, savedState || {});
  tgState.cooldownBySym = tgState.cooldownBySym || {};
  tgState.watching = tgState.watching || {};
  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.mlModel = ensureMlModel(tgState.mlModel);

  let stateDirty = await checkOpenVirtualSignals(stdCoins, tgState, cfg);
  for (const [k, ts] of Object.entries(tgState.cooldownBySym)) {
    if (nowSec - Number(ts) > 21600) { delete tgState.cooldownBySym[k]; stateDirty = true; }
  }

  const openVals = Object.values(tgState.watching);
  let openTotal = openVals.length;
  let openLong = openVals.filter((x) => x.side === 'LONG').length;
  let openShort = openVals.filter((x) => x.side === 'SHORT').length;

  const top3Map = {};
  if (Array.isArray(top3Pack?.top3Now)) {
    top3Pack.top3Now.forEach((t) => { if (t?.s) top3Map[t.s] = t; });
  }
  const top3Count = Object.keys(top3Map).length;

  let sentNow = 0;
  const cycleVetos = [];
  let shortlistCount = 0;
  let fallbackUsed = false;

  if (openTotal < cfg.maxOpenPositions) {
    const shortlist = selectShortlistForEngine(stdCoins, top3Map, tgState.watching, cfg);
    shortlistCount = shortlist.length;
    fallbackUsed = shortlist.some((x) => x.fromFallback);

    if (shortlist.length > 0) {
      const btcCandles = await fetchKlinesResilient('BTCUSDT', cfg.engineTf, cfg.engineCandlesLimit);

      for (const item of shortlist) {
        if (openTotal >= cfg.maxOpenPositions) break;
        const lastSent = Number(tgState.cooldownBySym[item.sym] || 0);
        if (nowSec - lastSent < cfg.cooldownSec) {
          cycleVetos.push(`${item.sym}:cooldown`);
          continue;
        }

        const candles = await fetchKlinesResilient(item.sym, cfg.engineTf, cfg.engineCandlesLimit);
        if (candles.length < 60) {
          cycleVetos.push(`${item.sym}:candles(${candles.length}<60)`);
          continue;
        }

        let evalOut = null;
        try {
          evalOut = evaluateCoinWithRealEngine(eng, item.sym, item.coinObj, candles, btcCandles, cfg, tgState.mlModel);
        } catch (err) {
          log('EVAL-WARN', `Erro da engine em ${item.sym}: ${err?.message || 'erro'}`);
          cycleVetos.push(`${item.sym}:eval_err`);
          continue;
        }
        if (!evalOut || !evalOut.signal) {
          cycleVetos.push(`${item.sym}:${evalOut?.veto || 'null'}`);
          continue;
        }

        const res = evalOut.signal;
        if (res.side === 'LONG' && openLong >= cfg.maxOpenLong) {
          cycleVetos.push(`${res.symbol}:maxLong`);
          continue;
        }
        if (res.side === 'SHORT' && openShort >= cfg.maxOpenShort) {
          cycleVetos.push(`${res.symbol}:maxShort`);
          continue;
        }

        const mlProb = predictMlProb(tgState.mlModel, res.side, res.vec8, res.symbol);
        const sideSamples = res.side === 'SHORT' ? tgState.mlModel.short.samples : tgState.mlModel.long.samples;
        if (cfg.mlEnabled && sideSamples >= 3 && mlProb < cfg.mlMinProb) {
          log('ML-VETO', `🧠 ${res.symbol} (${res.side}) vetada pelo ML (${mlProb}% < ${cfg.mlMinProb}%).`);
          cycleVetos.push(`${res.symbol}:ml(${mlProb}%<${cfg.mlMinProb}%)`);
          continue;
        }

        const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(res.symbol)}&tf=${cfg.engineTf}`;
        const dirEmoji = res.side === 'LONG' ? '🟢' : '🔴';

        const msg = [
          `${dirEmoji} <b>⚙️ ENGINE v${esc(CACHED_ENGINE_INFO.version)} — ${esc(res.symbol)} (${res.side} ${cfg.leverage}x · ${cfg.engineTf.toUpperCase()})</b>`,
          `🏆 Regra Campeã: <i>${esc(res.strategyName)}</i>`,
          `📊 Backtest: <b>${res.stats.winRate}% Win (${res.stats.totalExec}t)</b> • OOS 30%: <b>${fmtSigned(res.stats.oosNetPct, 1, '%')}</b> • Maior: <b>+${res.stats.maxWavePct}%</b>`,
          `🏛️ Score: <b>${res.score}/100</b> • 🧠 ML (${sideSamples}t): <b>${mlProb}%</b>`,
          `━━━━━━━━━━━━━━`,
          `🎯 Entrada: <code>$${fmtPrice(res.entry)}</code> • 🛑 Stop (${res.stopDistPct.toFixed(2)}%): <code>$${fmtPrice(res.stop)}</code>`,
          `💰 Parcial ${cfg.partialTakePct}% + 0x0 (+${cfg.partialTriggerRoePct}% ROE): <code>$${fmtPrice(res.liq1)}</code>`,
          `🌊 75% Livre p/ Surf: <code>$${fmtPrice(res.target)}</code> • <a href="${chartUrl}">Abrir Gráfico</a>`
        ].join('\n');

        const sent = await sendTelegramHtml(msg);
        if (sent.ok) {
          sentNow++;
          openTotal++;
          if (res.side === 'LONG') openLong++;
          else openShort++;

          tgState.totalSent = (tgState.totalSent || 0) + 1;
          tgState.cooldownBySym[res.symbol] = nowSec;
          tgState.watching[res.symbol] = {
            side: res.side,
            setupTag: res.strategyName,
            leverage: cfg.leverage,
            entry: res.entry,
            stop: res.stop,
            liq1: res.liq1,
            partialTaken: false,
            realizedRoePct: 0,
            remWeight: 1.0,
            beLocked: false,
            vacWarned: false,
            mfePct: 0,
            maePct: 0,
            vec8: res.vec8,
            mlProb,
            openedSec: nowSec
          };
          stateDirty = true;
          log('ALERT-OK', `📲 [ENGINE] ${res.symbol} (${res.side} · ${res.strategyName} · OOS ${res.stats.oosNetPct}% · ML ${mlProb}%)`);
        } else {
          cycleVetos.push(`${res.symbol}:tg_err(${sent.reason || sent.description || 'fail'})`);
        }
      }
    }
  } else {
    cycleVetos.push(`maxOpenPositions(${openTotal}/${cfg.maxOpenPositions})`);
  }

  // Log de diagnóstico claro no 1o ciclo, sempre que houver envio, ou a cada 3 ciclos (~75s)
  if (cfg.verboseCycleLog && (CYCLE_COUNTER === 1 || sentNow > 0 || CYCLE_COUNTER % 3 === 0)) {
    const vetoStr = cycleVetos.length ? cycleVetos.join(' | ') : 'nenhum';
    log(
      'CYCLE',
      `#${CYCLE_COUNTER} mode=${cfg.sideMode} tf=${cfg.engineTf} oos=${cfg.requireOosPositive ? 'ON' : 'OFF'} OI>=${cfg.minOiTrend} | top3=${top3Count}${fallbackUsed ? '(fallback)' : ''} shortlist=${shortlistCount} abertas=${openTotal}/${cfg.maxOpenPositions} enviadas=${sentNow} | vetos=[${vetoStr}]`
    );
  }

  // Atualiza heartbeat leve no Firebase a cada 6 ciclos ou quando o estado mudar
  if (stateDirty || CYCLE_COUNTER === 1 || CYCLE_COUNTER % 6 === 0) {
    tgState.engineVersion = CACHED_ENGINE_INFO.version;
    tgState.notifierVersion = '3.0.1';
    tgState.activeConfig = {
      sideMode: cfg.sideMode,
      engineTf: cfg.engineTf,
      requireOosPositive: cfg.requireOosPositive,
      maxStopPct: cfg.maxStopPct,
      partialTakePct: cfg.partialTakePct,
      partialTriggerRoePct: cfg.partialTriggerRoePct,
      minOiTrend: cfg.minOiTrend,
      mlEnabled: cfg.mlEnabled,
      mlMinProb: cfg.mlMinProb
    };
    tgState.lastCycleDiag = {
      cycle: CYCLE_COUNTER,
      top3Count,
      fallbackUsed,
      shortlistCount,
      sentNow,
      vetos: cycleVetos.slice(0, 8),
      ts: Date.now()
    };
    tgState.updatedAt = Date.now();
    await fbReq('telegram_cloud_state', 'PUT', tgState);
  }

  return { ok: true, engine: CACHED_ENGINE_INFO.version, mode: cfg.sideMode, openTotal, sentNow, shortlistCount, vetos: cycleVetos };
}

async function startDaemon() {
  if (!TELEGRAM_BOT_TOKEN) {
    log('OFF', 'TELEGRAM_BOT_TOKEN ausente; daemon encerrado.');
    return;
  }
  loadRealEncryptosEngine();
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  log('START', `Vigília v3.0.1 conectada à Engine Real v${CACHED_ENGINE_INFO.version} (ciclo ${POLL_SEC}s · TF ${ENV_DEFAULTS.engineTf} · Parcial ${ENV_DEFAULTS.partialTakePct}% em +${ENV_DEFAULTS.partialTriggerRoePct}% ROE).`);

  while (Date.now() < deadline) {
    await runCloudAlertCycle().catch((err) => log('WARN', err?.message || 'erro no ciclo'));
    await sleep(POLL_SEC * 1000);
  }
  log('END', 'Turno do notificador Telegram v3.0.1 concluído.');
}

if (require.main === module) {
  if (process.argv.includes('--once')) {
    runCloudAlertCycle().then((r) => { log('ONCE', JSON.stringify(r)); process.exit(0); });
  } else {
    startDaemon();
  }
}

module.exports = {
  loadRealEncryptosEngine,
  evaluateCoinWithRealEngine,
  mergeRuntimeConfig,
  trainMlFromClosedTrade,
  runCloudAlertCycle,
  startDaemon
};

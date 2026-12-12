l/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — MTF 4 CAMADAS + ESCADA 35/75/150/350 + LIQUIDEZ 24/7
 * Arquivo: cloud-worker/telegram-top3-notifier.js (v3.2.0)
 * Node.js 20 Puro (Zero Dependências Externas) • 24/7 Sidecar Daemon
 *
 * Arquitetura v3.2.0:
 * - Camada 1 (Permissão & Causa 1h/4h): valida causa R3-R5, EXP_BTC macro e piscinas macro
 * - Camada 2 (Gatilho Sniper 5m + Liquidez 24/7): Engine Real em VM + Stop Estrutural Prioritário
 *   + Auditoria de Corredor Livre >= 1.25R pós-0.15% e Funding Rate seguro
 * - Camada 3 (Escada Institucional 15m/1h):
 *     • +35% ROE  -> Escudo 0x0 pós-custos (+0.18%) mantendo 100% da mão
 *     • +75% ROE  -> 1ª Parcial 25% (c/ Front-Run de paredão) + Stop em +2.5% (+25% ROE) ou Estrutural 15m
 *     • +150% ROE -> 2ª Parcial 25% (c/ Front-Run de paredão) + Stop em +5.0% (+50% ROE) ou Estrutural 15m
 *     • >+350% ROE -> 50% finais livres em Trailing Stop 100% Estrutural 15m/1h (pivôs fractais - 0.25*ATR)
 * - Camada 4 (KILLZONE_EXIT + Vácuo Book 24/7): aperta stop dos 50% finais no topo ao bater exaustão/vácuo
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let LIQ_24X7 = null;
try {
  LIQ_24X7 = require('./liquidity-24x7');
} catch (_) {
  LIQ_24X7 = null;
}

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
const BE_SHIELD_BUFFER = 0.0018; // +0.18% no preço (+1.8% ROE a 10x) -> 0x0 líquido garantido

const ENV_DEFAULTS = {
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(), // LONG_ONLY | SHORT_ONLY | BOTH
  mtfEnabled: String(process.env.TG_MTF_ENABLED || 'true').toLowerCase() !== 'false',
  macroTf: String(process.env.TG_MACRO_TF || '1h'),   // Camada 1: 1h | 4h
  entryTf: String(process.env.TG_ENTRY_TF || process.env.TG_ENGINE_TF || '5m'), // Camada 2: 5m | 15m
  manageTf: String(process.env.TG_MANAGE_TF || '15m'), // Camada 3: 15m | 1h
  engineTf: String(process.env.TG_ENGINE_TF || '5m'),  // Alias retrocompatível
  requireMacroCause: String(process.env.TG_REQUIRE_MACRO_CAUSE || 'true').toLowerCase() !== 'false',
  killzoneMinSignals: Math.max(2, Math.min(5, Number(process.env.TG_KILLZONE_SIGNALS || 2))),
  engineCandlesLimit: Math.max(120, Math.min(400, Number(process.env.TG_ENGINE_CANDLES || 240))),
  engineMaxCandidates: Math.max(3, Math.min(14, Number(process.env.TG_ENGINE_CANDIDATES || 8))),
  requireOosPositive: String(process.env.TG_REQUIRE_OOS || 'false').toLowerCase() === 'true',
  minBacktestTrades: Math.max(1, Number(process.env.TG_MIN_BT_TRADES || 1)),
  enableReversals: String(process.env.TG_ENABLE_REVERSALS || 'true').toLowerCase() !== 'false',
  allowFallbackShortlist: String(process.env.TG_ALLOW_FALLBACK_SHORTLIST || 'true').toLowerCase() !== 'false',
  minScoreLong: Number(process.env.TG_MIN_SCORE_LONG || process.env.TG_MIN_SCORE || 65),
  minScoreShort: Number(process.env.TG_MIN_SCORE_SHORT || 70),
  minOiTrend: Number(process.env.TG_MIN_OI_TREND || 1.2),
  maxStopPct: Math.max(0.8, Math.min(9.5, Number(process.env.TG_MAX_STOP_PCT || 4.5))),
  minStopPct: Math.max(0.4, Math.min(3.0, Number(process.env.TG_MIN_STOP_PCT || 0.85))),
  leverage: Math.max(1, Math.min(50, Number(process.env.TG_PRESET_LEVERAGE || 10))),

  // Nova Escada Institucional: Escudo 0x0 (+35%) -> 25% (+75%) -> 25% (+150%) -> 50% Estrutural (>+350%)
  beShieldRoePct: Math.max(10, Math.min(80, Number(process.env.TG_BE_SHIELD_ROE_PCT || 35))),
  partial1TakePct: Math.max(10, Math.min(40, Number(process.env.TG_PARTIAL1_PCT || 25))),
  partial1TriggerRoePct: Math.max(20, Math.min(200, Number(process.env.TG_PARTIAL1_ROE_PCT || 75))),
  partial1StopMovePct: Math.max(0.5, Math.min(10.0, Number(process.env.TG_PARTIAL1_STOP_MOVE_PCT || 2.5))),
  partial2TakePct: Math.max(10, Math.min(40, Number(process.env.TG_PARTIAL2_PCT || 25))),
  partial2TriggerRoePct: Math.max(50, Math.min(400, Number(process.env.TG_PARTIAL2_ROE_PCT || 150))),
  partial2StopMovePct: Math.max(1.0, Math.min(25.0, Number(process.env.TG_PARTIAL2_STOP_MOVE_PCT || 5.0))),
  megaStructRoePct: Math.max(150, Math.min(1000, Number(process.env.TG_MEGA_STRUCT_ROE_PCT || 350))),
  prioritizeStructuralStop: String(process.env.TG_PRIORITIZE_STRUCT_STOP || 'true').toLowerCase() !== 'false',

  // Liquidez 24/7
  liq24x7Enabled: String(process.env.TG_LIQ_24X7_ENABLED || 'true').toLowerCase() !== 'false',
  minCorridorRR: Math.max(0.8, Math.min(3.0, Number(process.env.TG_MIN_CORRIDOR_RR || 1.25))),
  autoTightenVacuum: String(process.env.TG_AUTO_TIGHTEN_VACUUM || 'true').toLowerCase() !== 'false',

  maxHoldHours: Math.max(4, Math.min(72, Number(process.env.TG_MAX_HOLD_HOURS || 24))),
  maxOpenPositions: Math.max(1, Number(process.env.TG_MAX_OPEN || 6)),
  maxOpenLong: Math.max(1, Number(process.env.TG_MAX_OPEN_LONG || 4)),
  maxOpenShort: Math.max(0, Number(process.env.TG_MAX_OPEN_SHORT || 2)),
  cooldownMin: Math.max(15, Number(process.env.TG_COOLDOWN_MIN || 60)),
  mlEnabled: String(process.env.TG_ML_ENABLED || 'true').toLowerCase() !== 'false',
  mlMinProb: Math.max(20, Math.min(85, Number(process.env.TG_ML_MIN_PROB || 46))),
  mlAutoTightenLosingSide: String(process.env.TG_ML_AUTO_TIGHTEN || 'true').toLowerCase() !== 'false',
  verboseCycleLog: String(process.env.TG_VERBOSE_LOG || 'true').toLowerCase() !== 'false',
  notifyEntry: true,
  notifyBeShield: true,
  notifyPartialBe: true,
  notifyMegaSurf: true,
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
  return n.toFixed(7);
}

function fmtSigned(v, d = 2, suf = '') {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`;
}

function calcEmaSeries(values, period) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = [Number(values[0]) || 0];
  for (let i = 1; i < values.length; i++) {
    const v = Number(values[i]) || out[i - 1];
    out.push(v * k + out[i - 1] * (1 - k));
  }
  return out;
}

function calcAtr14Closed(closedCandles) {
  if (!Array.isArray(closedCandles) || closedCandles.length < 3) return 0;
  const period = Math.min(14, closedCandles.length - 1);
  let sumTr = 0;
  const start = closedCandles.length - period;
  for (let i = start; i < closedCandles.length; i++) {
    const cur = closedCandles[i];
    const prev = closedCandles[i - 1] || cur;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    sumTr += tr;
  }
  return sumTr / Math.max(1, period);
}

function mergeRuntimeConfig(cloudCfg) {
  const merged = Object.assign({}, ENV_DEFAULTS);
  if (cloudCfg && typeof cloudCfg === 'object') {
    for (const key of Object.keys(ENV_DEFAULTS)) {
      if (cloudCfg[key] !== undefined && cloudCfg[key] !== null && cloudCfg[key] !== '') {
        merged[key] = cloudCfg[key];
      }
    }
    if (!cloudCfg.sideMode && (cloudCfg.directionMode || cloudCfg.direction)) {
      merged.sideMode = cloudCfg.directionMode || cloudCfg.direction;
    }
    if (cloudCfg.entryTf) {
      merged.engineTf = cloudCfg.entryTf;
    } else if (cloudCfg.engineTf) {
      merged.entryTf = cloudCfg.engineTf;
    }
  }

  const sm = String(merged.sideMode || 'BOTH').toUpperCase();
  merged.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  merged.macroTf = ['1h', '4h'].includes(String(merged.macroTf)) ? String(merged.macroTf) : '1h';
  merged.entryTf = ['5m', '15m', '1h'].includes(String(merged.entryTf)) ? String(merged.entryTf) : '5m';
  merged.engineTf = merged.entryTf;
  merged.manageTf = ['15m', '1h'].includes(String(merged.manageTf)) ? String(merged.manageTf) : '15m';
  merged.killzoneMinSignals = clamp(merged.killzoneMinSignals, 2, 5);
  merged.maxStopPct = clamp(merged.maxStopPct, 0.8, 9.5);
  merged.minStopPct = clamp(merged.minStopPct, 0.4, merged.maxStopPct);
  merged.leverage = clamp(merged.leverage, 1, 50);

  merged.beShieldRoePct = clamp(merged.beShieldRoePct, 10, 80);
  merged.partial1TakePct = clamp(merged.partial1TakePct, 10, 40);
  merged.partial1TriggerRoePct = clamp(merged.partial1TriggerRoePct, 25, 250);
  merged.partial1StopMovePct = clamp(merged.partial1StopMovePct, 0.5, 10.0);
  merged.partial2TakePct = clamp(merged.partial2TakePct, 10, 40);
  merged.partial2TriggerRoePct = clamp(
    merged.partial2TriggerRoePct,
    merged.partial1TriggerRoePct + 20,
    500
  );
  merged.partial2StopMovePct = clamp(
    merged.partial2StopMovePct,
    merged.partial1StopMovePct + 0.5,
    25.0
  );
  merged.megaStructRoePct = clamp(
    merged.megaStructRoePct,
    merged.partial2TriggerRoePct + 50,
    1200
  );
  merged.minCorridorRR = clamp(merged.minCorridorRR, 0.8, 3.0);

  merged.maxHoldHours = clamp(merged.maxHoldHours, 4, 72);
  merged.cooldownSec = Math.max(900, Number(merged.cooldownMin || 60) * 60);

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
        if (chat?.id) {
          TELEGRAM_CHAT_ID = String(chat.id);
          return TELEGRAM_CHAT_ID;
        }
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
    document: undefined,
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
   3. FEED DE CANDLES SEM BLOQUEIO HTTP 451 + CÁLCULO DE STOP ESTRUTURAL CAUSAL
   ========================================================================= */
function parseSymbolVariants(symbol) {
  const sym = String(symbol || '').toUpperCase();
  const baseRaw = sym.replace(/USDT$/, '');
  const multMatch = baseRaw.match(/^(1000000|10000|1000)(.+)$/);
  const mult = multMatch ? Number(multMatch[1]) : 1;
  const cleanBase = multMatch ? multMatch[2] : baseRaw;
  return { sym, baseRaw, cleanBase, mult };
}

async function fetchKlinesResilient(symbol, tf, limit) {
  const { sym, baseRaw, cleanBase, mult } = parseSymbolVariants(symbol);
  const cacheKey = `${sym}_${tf}_${limit}`;
  const ttlMs = (tf === '1h' || tf === '4h') ? 120000 : (sym === 'BTCUSDT' ? 60000 : 35000);
  const cached = KLINE_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts < ttlMs)) return cached.rows;

  const minRows = (tf === '1h' || tf === '4h') ? 25 : 40;
  let rows = [];

  // 1. Binance Vision
  const binanceAttempts = mult > 1
    ? [{ s: sym, scale: 1 }, { s: `${cleanBase}USDT`, scale: mult }]
    : [{ s: sym, scale: 1 }];

  for (const att of binanceAttempts) {
    if (rows.length >= minRows) break;
    try {
      const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${att.s}&interval=${tf}&limit=${limit}`, {
        signal: AbortSignal.timeout(7000)
      });
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr) && arr.length >= minRows) {
          rows = arr.map((k) => ({
            time: Math.floor(Number(k[0]) / 1000),
            open: parseFloat(k[1]) * att.scale,
            high: parseFloat(k[2]) * att.scale,
            low: parseFloat(k[3]) * att.scale,
            close: parseFloat(k[4]) * att.scale,
            volume: parseFloat(k[5]),
            quoteVolume: parseFloat(k[7]) || 0,
            takerBuyVol: parseFloat(k[9]) || (parseFloat(k[5]) * (parseFloat(k[4]) >= parseFloat(k[1]) ? 0.56 : 0.44))
          }));
        }
      }
    } catch (_) {}
  }

  // 2. Fallback OKX Swap
  if (rows.length < minRows) {
    const barMap = { '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H' };
    const okxAttempts = mult > 1
      ? [{ b: baseRaw, scale: 1 }, { b: cleanBase, scale: mult }]
      : [{ b: baseRaw, scale: 1 }];

    for (const att of okxAttempts) {
      if (rows.length >= minRows) break;
      try {
        const r = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${att.b}-USDT-SWAP&bar=${barMap[tf] || '15m'}&limit=${Math.min(limit, 300)}`, {
          signal: AbortSignal.timeout(7000)
        });
        if (r.ok) {
          const d = await r.json();
          if (Array.isArray(d?.data) && d.data.length >= minRows) {
            rows = d.data.slice().reverse().map((k) => {
              const o = parseFloat(k[1]) * att.scale;
              const h = parseFloat(k[2]) * att.scale;
              const l = parseFloat(k[3]) * att.scale;
              const c = parseFloat(k[4]) * att.scale;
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
  }

  // 3. Fallback Bybit Linear
  if (rows.length < minRows) {
    const ivMap = { '5m': '5', '15m': '15', '1h': '60', '4h': '240' };
    const bybitAttempts = mult > 1
      ? [{ s: sym, scale: 1 }, { s: `${cleanBase}USDT`, scale: mult }]
      : [{ s: sym, scale: 1 }];

    for (const att of bybitAttempts) {
      if (rows.length >= minRows) break;
      try {
        const r = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${att.s}&interval=${ivMap[tf] || '15'}&limit=${Math.min(limit, 200)}`, {
          signal: AbortSignal.timeout(7000)
        });
        if (r.ok) {
          const d = await r.json();
          const list = d?.result?.list;
          if (Array.isArray(list) && list.length >= minRows) {
            rows = list.slice().reverse().map((k) => {
              const o = parseFloat(k[1]) * att.scale;
              const h = parseFloat(k[2]) * att.scale;
              const l = parseFloat(k[3]) * att.scale;
              const c = parseFloat(k[4]) * att.scale;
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
  }

  if (rows.length >= minRows) {
    KLINE_CACHE.set(cacheKey, { ts: Date.now(), rows });
    if (KLINE_CACHE.size > 140) {
      const firstKey = KLINE_CACHE.keys().next().value;
      KLINE_CACHE.delete(firstKey);
    }
  }
  return rows;
}

/**
 * Calcula Stop Estrutural Causal (Zero Look-Ahead):
 * - Pivôs fractais confirmados exigem 2 velas fechadas à esquerda e 2 à direita.
 * - Desconta buffer de ATR(14) para não violinar em agulhada rasa.
 */
function computeCausalStructuralStop(candles, side, refPrice, atrMult = 0.22) {
  if (!Array.isArray(candles) || candles.length < 15 || refPrice <= 0) return null;
  const closed = candles.slice(0, -1); // Ignora a vela atual em aberto
  if (closed.length < 10) return null;

  const atr = calcAtr14Closed(closed);
  const buffer = atr > 0 ? atr * atrMult : refPrice * 0.002;
  const isLong = side === 'LONG';

  // Busca o último pivô fractal confirmado (2 à esquerda + 2 à direita) nas últimas 28 velas fechadas
  let fractalPivot = null;
  const minIdx = Math.max(2, closed.length - 28);
  for (let i = closed.length - 3; i >= minIdx; i--) {
    const c = closed[i];
    if (isLong) {
      const isSwingLow =
        c.low <= closed[i - 1].low &&
        c.low <= closed[i - 2].low &&
        c.low <= closed[i + 1].low &&
        c.low <= closed[i + 2].low;
      if (isSwingLow && (c.low - buffer) < refPrice * 0.996) {
        fractalPivot = c.low - buffer;
        break;
      }
    } else {
      const isSwingHigh =
        c.high >= closed[i - 1].high &&
        c.high >= closed[i - 2].high &&
        c.high >= closed[i + 1].high &&
        c.high >= closed[i + 2].high;
      if (isSwingHigh && (c.high + buffer) > refPrice * 1.004) {
        fractalPivot = c.high + buffer;
        break;
      }
    }
  }

  if (fractalPivot && fractalPivot > 0) return fractalPivot;

  // Fallback estrutural: base/topo das últimas 5 velas fechadas +/- buffer ATR
  const recent5 = closed.slice(-5);
  if (isLong) {
    const recentLow = Math.min(...recent5.map((c) => c.low)) - buffer;
    return recentLow < refPrice * 0.997 ? recentLow : null;
  }
  const recentHigh = Math.max(...recent5.map((c) => c.high)) + buffer;
  return recentHigh > refPrice * 1.003 ? recentHigh : null;
}

/**
 * Combina o piso mínimo do degrau da escada (+2.5% ou +5.0%) com o Stop Estrutural 15m/1h,
 * priorizando o estrutural sempre que ele já proteger mais lucro sem colar demais no preço atual.
 */
async function resolveBestManageStop(sym, side, currentStop, floorStop, currentPx, cfg, atrMult = 0.24) {
  const isLong = side === 'LONG';
  let best = currentStop;

  if (floorStop && floorStop > 0) {
    if (isLong && floorStop > best && floorStop < currentPx * 0.998) best = floorStop;
    if (!isLong && floorStop < best && floorStop > currentPx * 1.002) best = floorStop;
  }

  if (!cfg.prioritizeStructuralStop) return best;

  const manageCandles = await fetchKlinesResilient(sym, cfg.manageTf, 60);
  const structStop = computeCausalStructuralStop(manageCandles, side, currentPx, atrMult);
  if (structStop && structStop > 0) {
    if (isLong && structStop > best && structStop < currentPx * 0.995) {
      best = structStop;
    } else if (!isLong && structStop < best && structStop > currentPx * 1.005) {
      best = structStop;
    }
  }
  return best;
}

/* =========================================================================
   4. CAMADA 1 MTF — MAPA DE CAUSA, PERMISSÃO MACRO (1h/4h) & PISCINAS DE LIQUIDEZ
   ========================================================================= */
function evaluateMacroLayer1(coinObj, macroCandles, cfg) {
  const rng1h = numScalar(coinObj?.['range_level:1h'], 0);
  const rng4h = numScalar(coinObj?.['range_level:4h'], 0);
  const rng15m = numScalar(coinObj?.['range_level:15m'], 0);
  const macroRng = Math.max(rng1h, rng4h);
  const eb1h = numScalar(coinObj?.['exp_btc:1h'], 0);
  const eb4h = numScalar(coinObj?.['exp_btc:4h'], 0);
  const oi4h = numScalar(coinObj?.['oi_trend:4h'], 0);
  const lsr5 = numScalar(coinObj?.['lsr:5m'] ?? coinObj?.lsr, 1.0);

  let macroHighPool = 0;
  let macroLowPool = 0;
  let emaBull = false;
  let emaBear = false;
  let priceAboveEma21 = false;

  const closed = Array.isArray(macroCandles) && macroCandles.length >= 25
    ? macroCandles.slice(0, -1)
    : [];

  if (closed.length >= 24) {
    const closes = closed.map((c) => c.close);
    const ema9 = calcEmaSeries(closes, 9);
    const ema21 = calcEmaSeries(closes, 21);
    const lastIdx = closed.length - 1;
    const lastClose = closes[lastIdx];

    emaBull = ema9[lastIdx] >= ema21[lastIdx];
    emaBear = ema9[lastIdx] <= ema21[lastIdx];
    priceAboveEma21 = lastClose >= ema21[lastIdx];

    const lookback = closed.slice(-24);
    macroHighPool = Math.max(...lookback.map((c) => c.high));
    macroLowPool = Math.min(...lookback.map((c) => c.low));
  }

  const hasCause = macroRng >= 3 || (rng15m >= 3 && (Math.abs(eb1h) >= 2.0 || Math.abs(oi4h) >= 8.0));
  const allowLong = (emaBull || priceAboveEma21 || eb1h > 0 || eb4h > 0 || (macroRng >= 3 && lsr5 < 1.35));
  const allowShort = (emaBear || !priceAboveEma21 || eb1h < 0 || eb4h < 0 || (macroRng >= 3 && lsr5 >= 1.75));
  const passedCause = !cfg.requireMacroCause || hasCause || Math.abs(eb1h) >= 4.0;

  return {
    tf: cfg.macroTf,
    hasCause,
    passedCause,
    allowLong: passedCause && allowLong,
    allowShort: passedCause && allowShort,
    macroRng,
    eb1h,
    eb4h,
    oi4h,
    emaBias: emaBull ? 'BULL' : (emaBear ? 'BEAR' : 'NEUTRAL'),
    macroHighPool,
    macroLowPool,
    summary: `${cfg.macroTf}:${emaBull ? '↑' : '↓'} R${macroRng} eB1h=${fmtSigned(eb1h, 1)}`
  };
}

/* =========================================================================
   5. MACHINE LEARNING ONLINE SIMPLES E REAL (APRENDE COM ERROS E ACERTOS)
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
    version: '3.2.0',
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

  if (roe >= 50 || mfe >= 7.5) {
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
   6. TRIAGEM + CAMADA 2 (ENGINE REAL + STOP ESTRUTURAL PRIORITÁRIO + LIQUIDEZ 24/7)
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
      const fbScore = (stageScore * 0.6) + Math.min(20, Math.abs(oi5) * 2) + (rngMax * 3) + Math.min(15, tpsRatio * 6);
      fallbackPool.push({ ...entry, prio: fbScore, fromFallback: true });
    }
  }

  ranked.sort((a, b) => b.prio - a.prio);

  if (cfg.allowFallbackShortlist && ranked.length < Math.min(3, cfg.engineMaxCandidates)) {
    fallbackPool.sort((a, b) => b.prio - a.prio);
    for (const fb of fallbackPool) {
      if (ranked.length >= cfg.engineMaxCandidates) break;
      ranked.push(fb);
    }
  }

  return ranked.slice(0, cfg.engineMaxCandidates);
}

async function evaluateCoinWithRealEngine(eng, sym, coinObj, candles, btcCandles, macroCtx, cfg, mlModel) {
  const mode = cfg.sideMode === 'LONG_ONLY' ? 'IGNITION_LONG' : 'IGNITION_BOTH';
  const opt = eng.runFullOptimization({
    symbol: sym,
    tf: cfg.entryTf,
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
      beTriggerPct: cfg.beShieldRoePct,
      totalCostPct: 0.15
    }
  });

  if (!opt?.ok || !opt.best) {
    return { signal: null, veto: 'engine_no_best' };
  }

  const best = opt.best;
  const stats = best.stats || {};
  const live = opt.liveStatus || eng.evaluateLiveStatus?.(best, opt.features, {
    symbol: sym, tf: cfg.entryTf, mode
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
  if (cfg.sideMode === 'LONG_ONLY' && side !== 'LONG') return { signal: null, veto: 'side_LONG_ONLY' };
  if (cfg.sideMode === 'SHORT_ONLY' && side !== 'SHORT') return { signal: null, veto: 'side_SHORT_ONLY' };

  if (cfg.mtfEnabled && macroCtx) {
    if (side === 'LONG' && !macroCtx.allowLong) return { signal: null, veto: `macro_veto_L(${macroCtx.summary})` };
    if (side === 'SHORT' && !macroCtx.allowShort) return { signal: null, veto: `macro_veto_S(${macroCtx.summary})` };
  }

  const totalExec = Number(stats.totalExec || 0);
  const oosNetPct = Number(stats.oosNetPct || 0);
  if (cfg.requireOosPositive) {
    if (totalExec < cfg.minBacktestTrades) return { signal: null, veto: `bt_trades(${totalExec}<${cfg.minBacktestTrades})` };
    if (oosNetPct <= 0) return { signal: null, veto: `oos_negativo(${oosNetPct.toFixed(1)}%)` };
  }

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

  // Stop Estrutural Prioritário desde a entrada (pivô fractal causal + estrutura da engine, respeitando teto maxStopPct)
  const entry = Number(rawPlan.entry) || numScalar(coinObj?.price, 0);
  const causalStructStop = cfg.prioritizeStructuralStop
    ? computeCausalStructuralStop(candles, side, entry, 0.20)
    : null;

  let candidateStop = Number(rawPlan.stop);
  if (causalStructStop && causalStructStop > 0) {
    const engineStopValid = Number.isFinite(candidateStop) && candidateStop > 0 &&
      ((side === 'LONG' && candidateStop < entry) || (side === 'SHORT' && candidateStop > entry));
    if (!engineStopValid) {
      candidateStop = causalStructStop;
    } else {
      // Prioriza a invalidação estrutural real (o pivô mais limpo atrás da base/caixa dentro do limite)
      candidateStop = side === 'LONG'
        ? Math.min(candidateStop, causalStructStop)
        : Math.max(candidateStop, causalStructStop);
    }
  }

  const maxDist = entry * (cfg.maxStopPct / 100);
  const minDist = entry * (cfg.minStopPct / 100);
  let stop = candidateStop;
  if (!Number.isFinite(stop) || stop <= 0 || (side === 'LONG' && stop >= entry) || (side === 'SHORT' && stop <= entry)) {
    stop = side === 'LONG' ? entry - maxDist : entry + maxDist;
  } else {
    const dist = clamp(Math.abs(entry - stop), minDist, maxDist);
    stop = side === 'LONG' ? entry - dist : entry + dist;
  }
  const stopDistPct = (Math.abs(entry - stop) / entry) * 100;

  // Integração Liquidez 24/7 (Order Book Multi-Corretoras + Funding Rate + Front-Run de Paredões)
  let liqSnap = null;
  let corridorRR = null;
  if (cfg.liq24x7Enabled && LIQ_24X7) {
    liqSnap = await LIQ_24X7.getLiquiditySnapshot(sym, entry, {
      lsrTrend: numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0)
    });
    const corridor = LIQ_24X7.evaluateEntryCorridor(side, entry, stop, liqSnap, cfg.minCorridorRR);
    if (!corridor.allowed) {
      return { signal: null, veto: `liq24x7(${corridor.reason})` };
    }
    corridorRR = corridor.corridorRR;
  }

  // Cálculo dos alvos da Escada: Escudo 0x0 (+35%), 1ª Parcial (+75%) e 2ª Parcial (+150%) c/ Front-Run
  const shieldMovePct = (cfg.beShieldRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100);
  const shieldPrice = side === 'LONG' ? entry * (1 + shieldMovePct / 100) : entry * (1 - shieldMovePct / 100);

  const p1Plan = (cfg.liq24x7Enabled && LIQ_24X7)
    ? LIQ_24X7.resolveSmartPartialTarget(side, entry, cfg.partial1TriggerRoePct, cfg.leverage, liqSnap)
    : {
        targetPrice: side === 'LONG'
          ? entry * (1 + ((cfg.partial1TriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100)) / 100)
          : entry * (1 - ((cfg.partial1TriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100)) / 100),
        effectiveRoePct: cfg.partial1TriggerRoePct,
        frontRunApplied: false
      };

  const p2Plan = (cfg.liq24x7Enabled && LIQ_24X7)
    ? LIQ_24X7.resolveSmartPartialTarget(side, entry, cfg.partial2TriggerRoePct, cfg.leverage, liqSnap)
    : {
        targetPrice: side === 'LONG'
          ? entry * (1 + ((cfg.partial2TriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100)) / 100)
          : entry * (1 - ((cfg.partial2TriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100)) / 100),
        effectiveRoePct: cfg.partial2TriggerRoePct,
        frontRunApplied: false
      };

  const megaMovePct = (cfg.megaStructRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100);
  const megaStructPrice = side === 'LONG' ? entry * (1 + megaMovePct / 100) : entry * (1 - megaMovePct / 100);

  let target = Number(rawPlan.target) > 0 ? Number(rawPlan.target) : megaStructPrice;
  const macroHighPool = Number(macroCtx?.macroHighPool || 0);
  const macroLowPool = Number(macroCtx?.macroLowPool || 0);
  if (side === 'LONG') {
    target = Math.max(target, p2Plan.targetPrice * 1.05, macroHighPool > entry * 1.02 ? macroHighPool : 0);
  } else if (macroLowPool > 0 && macroLowPool < entry * 0.98) {
    target = Math.min(target, p2Plan.targetPrice * 0.95, macroLowPool);
  }

  return {
    veto: null,
    signal: {
      symbol: sym,
      side,
      entry,
      stop,
      stopDistPct,
      shieldPrice,
      liq1: p1Plan.targetPrice,
      liq1EffectiveRoe: p1Plan.effectiveRoePct,
      liq1FrontRun: p1Plan.frontRunApplied,
      liq2: p2Plan.targetPrice,
      liq2EffectiveRoe: p2Plan.effectiveRoePct,
      liq2FrontRun: p2Plan.frontRunApplied,
      megaStructPrice,
      target,
      macroHighPool,
      macroLowPool,
      macroSummary: macroCtx?.summary || 'MTF OFF',
      liqSummary: liqSnap?.ok
        ? `${liqSnap.sourceCount}Ex F_liq=${liqSnap.fliRatio}${corridorRR ? ` (${corridorRR}R)` : ''}`
        : 'Fallback Técnico',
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
   7. CAMADAS 3 & 4 — ESCADA 35/75/150/350 + STOP ESTRUTURAL + KILLZONE 24/7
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
    setupTag: w.setupTag || 'Engine MTF v3.2',
    leverage: w.leverage || cfg.leverage,
    entry: w.entry,
    exit: exitPx,
    stop: w.stop,
    partialTaken: Boolean(w.partialTaken),
    partial2Taken: Boolean(w.partial2Taken),
    stageLadder: Number(w.stageLadder || 0),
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

async function evaluateKillzoneAndBookVacuum(sym, w, coinObj, px, rawPct, cfg) {
  let liqSnap = null;
  let bookVac = { isVacuum: false, score: 0, signals: [] };

  if (cfg.liq24x7Enabled && LIQ_24X7 && rawPct >= 4.0) {
    liqSnap = await LIQ_24X7.getLiquiditySnapshot(sym, px, {
      lsrTrend: numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0)
    });
    bookVac = LIQ_24X7.detectLiquidityVacuum(w.side, liqSnap, coinObj || {});
  }

  const inZoneLong = w.side === 'LONG' && (
    (w.macroHighPool > 0 && px >= w.macroHighPool * 0.998) || rawPct >= 7.5 || bookVac.isVacuum
  );
  const inZoneShort = w.side === 'SHORT' && (
    (w.macroLowPool > 0 && px <= w.macroLowPool * 1.002) || rawPct >= 7.5 || bookVac.isVacuum
  );
  if (!inZoneLong && !inZoneShort) return { inKillzone: false, count: 0, hits: [], tightStop: null };

  const hits = [];
  if (bookVac.isVacuum) {
    hits.push(`VacuoBook24x7(F=${liqSnap?.fliRatio ?? '--'})`);
  }

  const rsi5 = numScalar(coinObj?.['rsi:5m'] ?? coinObj?.rsi, 50);
  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, 1);
  const lsr5 = numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0);
  const tl1 = numScalar(coinObj?.['trades_level:1m'], 0);
  const tps1 = numScalar(coinObj?.['trades_second:1m'], 0);
  const tps30 = numScalar(coinObj?.['trades_second:30m'] ?? coinObj?.['trades_second:5m'], 1);
  const tpsRatio = tps1 / Math.max(0.5, tps30);
  const ema1m = numScalar(coinObj?.['ema_trend:1m'], 0);

  let tightStop = null;
  const c5 = await fetchKlinesResilient(sym, '5m', 8);
  if (Array.isArray(c5) && c5.length >= 3) {
    const last = c5[c5.length - 1];
    const prev = c5[c5.length - 2];
    const rng = Math.max(1e-12, last.high - last.low);
    const upperWickPct = ((last.high - Math.max(last.open, last.close)) / rng) * 100;
    const lowerWickPct = ((Math.min(last.open, last.close) - last.low) / rng) * 100;
    const hftActive = tl1 >= 2 || tpsRatio >= 1.3;

    if (w.side === 'LONG' && upperWickPct > 42 && hftActive) {
      hits.push(`Pavio5m(${upperWickPct.toFixed(0)}%+HFT)`);
    } else if (w.side === 'SHORT' && lowerWickPct > 42 && hftActive) {
      hits.push(`PavioInf5m(${lowerWickPct.toFixed(0)}%+HFT)`);
    }
    tightStop = w.side === 'LONG'
      ? Math.min(last.low, prev.low) * 0.9985
      : Math.max(last.high, prev.high) * 1.0015;
  }

  if (oi5 <= 0) hits.push(`OI_parou(${oi5.toFixed(2)}%)`);

  if (w.side === 'LONG' && lsr5 > 0.5 && rsi5 >= 74) {
    hits.push(`VarejoTopo(LSR+${lsr5.toFixed(1)},RSI${rsi5.toFixed(0)})`);
  } else if (w.side === 'SHORT' && lsr5 < -0.5 && rsi5 <= 26) {
    hits.push(`VarejoFundo(LSR${lsr5.toFixed(1)},RSI${rsi5.toFixed(0)})`);
  }

  if (w.side === 'LONG' && ema1m <= -2) hits.push(`Quebra1m(EMA=${ema1m})`);
  else if (w.side === 'SHORT' && ema1m >= 2) hits.push(`Quebra1m(EMA=+${ema1m})`);

  return { inKillzone: true, count: hits.length, hits, tightStop };
}

function buildStopCloseReason(w) {
  if (w.stopTightened) return '🎯 SAÍDA KILLZONE / VÁCUO 24x7 (LUCRO PROTEGIDO)';
  if (w.megaStructActive || (w.stageLadder || 0) >= 4) return '🏛️ STOP ESTRUTURAL MEGA-SURF (+350% ROE SUPERADO)';
  if (w.partial2Taken || (w.stageLadder || 0) >= 3) return '💰💰 STOP LUCRO PÓS-2ª PARCIAL (50% NO BOLSO + SURF)';
  if (w.partialTaken || (w.stageLadder || 0) >= 2) return '💰🛡️ STOP +25% ROE PÓS-1ª PARCIAL 25% (LUCRO GARANTIDO)';
  if (w.beLocked || (w.stageLadder || 0) >= 1) return '🛡️ ESCUDO 0x0 (100% PROTEGIDO SEM CORTE DE LOTE)';
  return '🛑 STOP LOSS ESTRUTURAL';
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
    const isLong = w.side !== 'SHORT';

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

    const rawPct = isLong ? ((px - w.entry) / w.entry) * 100 : ((w.entry - px) / w.entry) * 100;
    const currentLegRoePct = (rawPct - (ROUNDTRIP_COST * 100)) * lev;

    if (rawPct > (w.mfePct || 0)) { w.mfePct = Number(rawPct.toFixed(2)); changed = true; }
    if (rawPct < (w.maePct || 0)) { w.maePct = Number(rawPct.toFixed(2)); changed = true; }

    // 1. Checagem de Stop (Estrutural Inicial, 0x0, +25% ROE, +50% ROE, Mega-Surf ou Killzone)
    const hitStop = (isLong && px <= w.stop) || (!isLong && px >= w.stop);
    if (hitStop) {
      const reason = buildStopCloseReason(w);
      const rec = recordClosedAndLearn(sym, w, px, reason, cfg, tgState);
      if (cfg.notifyClose) {
        const ic = rec.roePct > 2 ? '✅' : (rec.roePct >= -1 ? '🛡️' : '🛑');
        const sb = tgState.mlModel[isLong ? 'long' : 'short'];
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

    // Retrocompatibilidade para trades já abertos na v3.1 antes do upgrade
    if (w.partialTaken && (w.stageLadder === undefined || w.stageLadder < 2)) {
      w.stageLadder = 2;
    }

    // 2. DEGRAU 1 — ESCUDO SILENCIOSO (+35% ROE): Zero parcial (100% da mão) + Stop no 0x0 real (+0.18%)
    if (!w.beLocked && !w.partialTaken && currentLegRoePct >= cfg.beShieldRoePct) {
      const beStop = isLong ? w.entry * (1 + BE_SHIELD_BUFFER) : w.entry * (1 - BE_SHIELD_BUFFER);
      const improves = isLong ? (beStop > w.stop && beStop < px) : (beStop < w.stop && beStop > px);
      if (improves) w.stop = beStop;
      w.beLocked = true;
      w.stageLadder = Math.max(Number(w.stageLadder || 0), 1);
      changed = true;

      if (cfg.notifyBeShield && currentLegRoePct < cfg.partial1TriggerRoePct) {
        await sendTelegramHtml([
          `🛡️ <b>ESCUDO 0x0 ATIVADO (100% DO LOTE MANTIDO) — ${esc(sym)} (${w.side})</b>`,
          `📈 Onda bateu <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
          `🔒 Stop subiu p/ 0x0 líquido: <code>$${fmtPrice(w.stop)}</code> • Próximo alvo: 1ª Parcial ${cfg.partial1TakePct}% em +${cfg.partial1TriggerRoePct}% ROE`
        ].join('\n'));
      }
    }

    // 3. DEGRAU 2 — 1ª PARCIAL 25% (+75% ROE ou Front-Run liq1) + STOP EM +2.5% (+25% ROE) OU ESTRUTURAL 15m
    const hitP1Price = w.liq1 > 0 && ((isLong && px >= w.liq1) || (!isLong && px <= w.liq1));
    if (!w.partialTaken && (currentLegRoePct >= cfg.partial1TriggerRoePct || hitP1Price)) {
      const p1Frac = clamp(cfg.partial1TakePct / 100, 0.10, 0.40);
      const locked1Roe = Number((p1Frac * currentLegRoePct).toFixed(2));
      const curRem = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 1.0;

      w.partialTaken = true;
      w.beLocked = true;
      w.remWeight = Number(Math.max(0.10, curRem - p1Frac).toFixed(2));
      w.realizedRoePct = Number(((Number(w.realizedRoePct) || 0) + locked1Roe).toFixed(2));
      w.partialPrice = px;
      w.stageLadder = Math.max(Number(w.stageLadder || 0), 2);

      const floor1Stop = isLong
        ? w.entry * (1 + cfg.partial1StopMovePct / 100)
        : w.entry * (1 - cfg.partial1StopMovePct / 100);
      w.stop = await resolveBestManageStop(sym, w.side, w.stop, floor1Stop, px, cfg, 0.24);
      changed = true;

      if (cfg.notifyPartialBe) {
        const stopPctLocked = ((Math.abs(w.stop - w.entry) / w.entry) * 100).toFixed(2);
        await sendTelegramHtml([
          `💰🛡️ <b>1ª PARCIAL ${cfg.partial1TakePct}% (+${cfg.partial1TriggerRoePct}% ROE) — ${esc(sym)} (${w.side})</b>`,
          `📈 Executada em <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
          `💵 Bolso acumulado: <b>+${w.realizedRoePct.toFixed(1)}% ROE</b> • 🌊 Restam <b>${Math.round(w.remWeight * 100)}%</b> na onda`,
          `🔒 Stop subiu p/ <b>+${stopPctLocked}%</b> (Estrutural/Piso): <code>$${fmtPrice(w.stop)}</code>`
        ].join('\n'));
      }
    }

    // 4. DEGRAU 3 — 2ª PARCIAL 25% (+150% ROE ou Front-Run liq2) + STOP EM +5.0% (+50% ROE) OU ESTRUTURAL 15m
    const hitP2Price = w.liq2 > 0 && ((isLong && px >= w.liq2) || (!isLong && px <= w.liq2));
    if (w.partialTaken && !w.partial2Taken && (currentLegRoePct >= cfg.partial2TriggerRoePct || hitP2Price)) {
      const curRem = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 0.75;
      const p2Frac = Math.min(curRem - 0.25, clamp(cfg.partial2TakePct / 100, 0.10, 0.40));
      const locked2Roe = Number((p2Frac * currentLegRoePct).toFixed(2));

      w.partial2Taken = true;
      w.remWeight = Number(Math.max(0.25, curRem - p2Frac).toFixed(2)); // Sobra 0.50 (50% livres!)
      w.realizedRoePct = Number(((Number(w.realizedRoePct) || 0) + locked2Roe).toFixed(2));
      w.partial2Price = px;
      w.stageLadder = Math.max(Number(w.stageLadder || 0), 3);

      const floor2Stop = isLong
        ? w.entry * (1 + cfg.partial2StopMovePct / 100)
        : w.entry * (1 - cfg.partial2StopMovePct / 100);
      w.stop = await resolveBestManageStop(sym, w.side, w.stop, floor2Stop, px, cfg, 0.25);
      changed = true;

      if (cfg.notifyPartialBe) {
        const stopPctLocked = ((Math.abs(w.stop - w.entry) / w.entry) * 100).toFixed(2);
        await sendTelegramHtml([
          `💰💰🚀 <b>2ª PARCIAL ${cfg.partial2TakePct}% (+${cfg.partial2TriggerRoePct}% ROE) — ${esc(sym)} (${w.side})</b>`,
          `📈 Executada em <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
          `💵 Bolso garantido: <b>+${w.realizedRoePct.toFixed(1)}% ROE</b> • 🌊 <b>${Math.round(w.remWeight * 100)}% LIVRES</b> p/ Mega-Onda!`,
          `🔒 Stop blindado em <b>+${stopPctLocked}%</b>: <code>$${fmtPrice(w.stop)}</code>`
        ].join('\n'));
      }
    }

    // 5. DEGRAU 4 — MEGA-SURF ESTRUTURAL CONTÍNUO (>+350% ROE) + TRAILING ESTRUTURAL 15m/1h PÓS-2ª PARCIAL
    if (w.partial2Taken) {
      const crossedMega = currentLegRoePct >= cfg.megaStructRoePct;
      if (crossedMega && !w.megaStructActive) {
        w.megaStructActive = true;
        w.stageLadder = 4;
        changed = true;
      }

      if (w.megaStructActive || cfg.prioritizeStructuralStop) {
        const nextStructStop = await resolveBestManageStop(sym, w.side, w.stop, w.stop, px, cfg, 0.25);
        const movedSignificantly = Math.abs(nextStructStop - w.stop) / w.entry >= 0.0025;
        if (movedSignificantly) {
          w.stop = nextStructStop;
          changed = true;
          if (w.megaStructActive && !w.megaNotified && cfg.notifyMegaSurf) {
            w.megaNotified = true;
            const lockedPct = ((Math.abs(w.stop - w.entry) / w.entry) * 100).toFixed(2);
            await sendTelegramHtml([
              `🏛️🌊 <b>MEGA-SURF ESTRUTURAL (+${cfg.megaStructRoePct}% ROE) — ${esc(sym)} (${w.side})</b>`,
              `🔥 Perna livre bateu <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
              `🔒 50% finais agora em Stop Estrutural ${cfg.manageTf.toUpperCase()} (+${lockedPct}%): <code>$${fmtPrice(w.stop)}</code>`
            ].join('\n'));
          }
        }
      }
    }

    // 6. CAMADA 4 — KILLZONE_EXIT + VÁCUO DE LIQUIDEZ 24/7 NO TOPO/FUNDO
    if ((w.partialTaken || w.beLocked) && !w.vacWarned && c) {
      const kz = await evaluateKillzoneAndBookVacuum(sym, w, c, px, rawPct, cfg);
      if (kz.inKillzone && kz.count >= cfg.killzoneMinSignals) {
        w.vacWarned = true;
        let stopActionTxt = `🌊 Stop atual mantido em <code>$${fmtPrice(w.stop)}</code>`;

        if (cfg.autoTightenVacuum && kz.tightStop) {
          const improvesLong = isLong && kz.tightStop > w.stop && kz.tightStop < px;
          const improvesShort = !isLong && kz.tightStop < w.stop && kz.tightStop > px;
          if (improvesLong || improvesShort) {
            w.stop = kz.tightStop;
            w.stopTightened = true;
            stopActionTxt = `🔒 Stop apertado na Killzone/Vácuo 24x7: <code>$${fmtPrice(w.stop)}</code>`;
          }
        }
        changed = true;

        if (cfg.notifyVacuum) {
          const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${cfg.manageTf}`;
          await sendTelegramHtml([
            `🚨 <b>KILLZONE & LIQUIDEZ 24x7 (${kz.count} SINAIS) — ${esc(sym)} (${w.side})</b>`,
            `📊 Perna aberta em <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
            `⚡ Sinais: <i>${esc(kz.hits.join(' + '))}</i>`,
            `${stopActionTxt} • <a href="${chartUrl}">Abrir Gráfico</a>`
          ].join('\n'));
        }
      }
    }
  }
  return changed;
}

/**
 * Evita sobrescrever fechamentos manuais feitos pelo App iPhone durante a execução do ciclo.
 */
async function safePersistTelegramState(tgState, openedThisCycleSyms) {
  const latestRemote = await fbReq('telegram_cloud_state', 'GET');
  if (latestRemote && typeof latestRemote === 'object') {
    const remoteWatching = latestRemote.watching || {};
    const remoteHistory = Array.isArray(latestRemote.history) ? latestRemote.history : [];
    const localHistIds = new Set((tgState.history || []).map((h) => h?.id).filter(Boolean));

    // Preserva qualquer registro de fechamento manual que o App tenha inserido no history
    for (const rh of remoteHistory) {
      if (rh?.id && !localHistIds.has(rh.id)) {
        tgState.history.unshift(rh);
        localHistIds.add(rh.id);
      }
    }
    if (tgState.history.length > 200) tgState.history.length = 200;

    // Se uma moeda que já existia antes deste ciclo foi removida pelo App, respeita a remoção
    for (const sym of Object.keys(tgState.watching)) {
      if (!openedThisCycleSyms.has(sym) && !remoteWatching[sym]) {
        delete tgState.watching[sym];
      }
    }
  }
  await fbReq('telegram_cloud_state', 'PUT', tgState);
}

/* =========================================================================
   8. CICLO PRINCIPAL (4 CAMADAS MTF + ESCADA 35/75/150/350 + LIQUIDEZ 24/7)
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

  // Sincroniza o nó /encryptos_v5/liquidity_24x7 no Firebase a cada 2 ciclos p/ painel mobile
  if (cfg.liq24x7Enabled && LIQ_24X7 && (CYCLE_COUNTER === 1 || CYCLE_COUNTER % 2 === 0)) {
    LIQ_24X7.syncHotCoinsLiquidityOnce().catch(() => {});
  }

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
  const openedThisCycleSyms = new Set();
  const cycleVetos = [];
  let shortlistCount = 0;
  let fallbackUsed = false;

  if (openTotal < cfg.maxOpenPositions) {
    const shortlist = selectShortlistForEngine(stdCoins, top3Map, tgState.watching, cfg);
    shortlistCount = shortlist.length;
    fallbackUsed = shortlist.some((x) => x.fromFallback);

    if (shortlist.length > 0) {
      const btcCandles = await fetchKlinesResilient('BTCUSDT', cfg.entryTf, cfg.engineCandlesLimit);

      for (const item of shortlist) {
        if (openTotal >= cfg.maxOpenPositions) break;
        const lastSent = Number(tgState.cooldownBySym[item.sym] || 0);
        if (nowSec - lastSent < cfg.cooldownSec) {
          cycleVetos.push(`${item.sym}:cooldown`);
          continue;
        }

        // Camada 1: Permissão e Causa Macro (1h/4h)
        let macroCtx = null;
        if (cfg.mtfEnabled) {
          const macroCandles = await fetchKlinesResilient(item.sym, cfg.macroTf, 60);
          macroCtx = evaluateMacroLayer1(item.coinObj, macroCandles, cfg);
          const sideBlocked =
            (cfg.sideMode === 'LONG_ONLY' && !macroCtx.allowLong) ||
            (cfg.sideMode === 'SHORT_ONLY' && !macroCtx.allowShort) ||
            (cfg.sideMode === 'BOTH' && !macroCtx.allowLong && !macroCtx.allowShort);
          if (sideBlocked) {
            cycleVetos.push(`${item.sym}:macro(${macroCtx.summary})`);
            continue;
          }
        }

        // Camada 2: Gatilho Sniper 5m + Stop Estrutural Prioritário + Liquidez 24/7
        const candles = await fetchKlinesResilient(item.sym, cfg.entryTf, cfg.engineCandlesLimit);
        if (candles.length < 60) {
          cycleVetos.push(`${item.sym}:candles(${candles.length}<60)`);
          continue;
        }

        let evalOut = null;
        try {
          evalOut = await evaluateCoinWithRealEngine(
            eng, item.sym, item.coinObj, candles, btcCandles, macroCtx, cfg, tgState.mlModel
          );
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

        const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(res.symbol)}&tf=${cfg.entryTf}`;
        const dirEmoji = res.side === 'LONG' ? '🟢' : '🔴';
        const fr1Tag = res.liq1FrontRun ? ' ⚡FrontRun' : '';
        const fr2Tag = res.liq2FrontRun ? ' ⚡FrontRun' : '';

        const msg = [
          `${dirEmoji} <b>⚙️ SNIPER MTF + LIQ 24/7 v3.2 — ${esc(res.symbol)} (${res.side} ${cfg.leverage}x)</b>`,
          `🧭 MTF: <b>${esc(res.macroSummary)}</b> ➔ Entrada <b>${cfg.entryTf.toUpperCase()}</b> ➔ Surf <b>${cfg.manageTf.toUpperCase()}</b>`,
          `💧 Book 24/7: <b>${esc(res.liqSummary)}</b> • 🧠 ML (${sideSamples}t): <b>${mlProb}%</b>`,
          `🏆 Setup: <i>${esc(res.strategyName)}</i> (Score <b>${res.score}/100</b> • Win <b>${res.stats.winRate}%</b>)`,
          `━━━━━━━━━━━━━━`,
          `🎯 Entrada: <code>$${fmtPrice(res.entry)}</code> • 🛑 Stop Estrutural (${res.stopDistPct.toFixed(2)}%): <code>$${fmtPrice(res.stop)}</code>`,
          `🛡️ Escudo 0x0 (+${cfg.beShieldRoePct}% ROE · 100% lote): <code>$${fmtPrice(res.shieldPrice)}</code>`,
          `💰 1ª Parcial ${cfg.partial1TakePct}% (+${res.liq1EffectiveRoe}% ROE${fr1Tag} ➔ Stop +${cfg.partial1StopMovePct}%): <code>$${fmtPrice(res.liq1)}</code>`,
          `💰 2ª Parcial ${cfg.partial2TakePct}% (+${res.liq2EffectiveRoe}% ROE${fr2Tag} ➔ Stop +${cfg.partial2StopMovePct}%): <code>$${fmtPrice(res.liq2)}</code>`,
          `🌊 50% Mega-Surf Estrutural (&gt;+${cfg.megaStructRoePct}% ROE): <code>$${fmtPrice(res.megaStructPrice)}</code> • <a href="${chartUrl}">Gráfico</a>`
        ].join('\n');

        const sent = cfg.notifyEntry ? await sendTelegramHtml(msg) : { ok: true };
        if (sent.ok) {
          sentNow++;
          openTotal++;
          if (res.side === 'LONG') openLong++;
          else openShort++;
          openedThisCycleSyms.add(res.symbol);

          tgState.totalSent = (tgState.totalSent || 0) + 1;
          tgState.cooldownBySym[res.symbol] = nowSec;
          tgState.watching[res.symbol] = {
            side: res.side,
            setupTag: `${res.strategyName} (${cfg.macroTf}→${cfg.entryTf})`,
            leverage: cfg.leverage,
            entry: res.entry,
            stop: res.stop,
            shieldPrice: res.shieldPrice,
            liq1: res.liq1,
            liq2: res.liq2,
            megaStructPrice: res.megaStructPrice,
            macroHighPool: res.macroHighPool,
            macroLowPool: res.macroLowPool,
            stageLadder: 0,
            beLocked: false,
            partialTaken: false,
            partial2Taken: false,
            megaStructActive: false,
            megaNotified: false,
            realizedRoePct: 0,
            remWeight: 1.0,
            vacWarned: false,
            stopTightened: false,
            mfePct: 0,
            maePct: 0,
            vec8: res.vec8,
            mlProb,
            openedSec: nowSec
          };
          stateDirty = true;
          log('ALERT-OK', `📲 [MTF+LIQ] ${res.symbol} (${res.side} · ${res.liqSummary} · ML ${mlProb}%)`);
        } else {
          cycleVetos.push(`${res.symbol}:tg_err(${sent.reason || sent.description || 'fail'})`);
        }
      }
    }
  } else {
    cycleVetos.push(`maxOpenPositions(${openTotal}/${cfg.maxOpenPositions})`);
  }

  if (cfg.verboseCycleLog && (CYCLE_COUNTER === 1 || sentNow > 0 || CYCLE_COUNTER % 3 === 0)) {
    const vetoStr = cycleVetos.length ? cycleVetos.join(' | ') : 'nenhum';
    log(
      'CYCLE',
      `#${CYCLE_COUNTER} mode=${cfg.sideMode} MTF=${cfg.macroTf}->${cfg.entryTf}->${cfg.manageTf} Liq24x7=${LIQ_24X7 && cfg.liq24x7Enabled ? 'ON' : 'OFF'} Escada=${cfg.beShieldRoePct}/${cfg.partial1TriggerRoePct}/${cfg.partial2TriggerRoePct}/${cfg.megaStructRoePct}% | abertas=${openTotal}/${cfg.maxOpenPositions} enviadas=${sentNow} | vetos=[${vetoStr}]`
    );
  }

  if (stateDirty || CYCLE_COUNTER === 1 || CYCLE_COUNTER % 6 === 0) {
    tgState.engineVersion = CACHED_ENGINE_INFO.version;
    tgState.notifierVersion = '3.2.0';
    tgState.activeConfig = {
      sideMode: cfg.sideMode,
      mtfEnabled: cfg.mtfEnabled,
      macroTf: cfg.macroTf,
      entryTf: cfg.entryTf,
      manageTf: cfg.manageTf,
      beShieldRoePct: cfg.beShieldRoePct,
      partial1TakePct: cfg.partial1TakePct,
      partial1TriggerRoePct: cfg.partial1TriggerRoePct,
      partial1StopMovePct: cfg.partial1StopMovePct,
      partial2TakePct: cfg.partial2TakePct,
      partial2TriggerRoePct: cfg.partial2TriggerRoePct,
      partial2StopMovePct: cfg.partial2StopMovePct,
      megaStructRoePct: cfg.megaStructRoePct,
      prioritizeStructuralStop: cfg.prioritizeStructuralStop,
      liq24x7Enabled: Boolean(LIQ_24X7 && cfg.liq24x7Enabled),
      minCorridorRR: cfg.minCorridorRR,
      maxStopPct: cfg.maxStopPct,
      minOiTrend: cfg.minOiTrend,
      autoTightenVacuum: cfg.autoTightenVacuum,
      mlEnabled: cfg.mlEnabled,
      mlMinProb: cfg.mlMinProb
    };
    tgState.lastCycleDiag = {
      cycle: CYCLE_COUNTER,
      top3Count,
      fallbackUsed,
      shortlistCount,
      sentNow,
      liq24x7Active: Boolean(LIQ_24X7 && cfg.liq24x7Enabled),
      vetos: cycleVetos.slice(0, 8),
      ts: Date.now()
    };
    tgState.updatedAt = Date.now();
    await safePersistTelegramState(tgState, openedThisCycleSyms);
  }

  return {
    ok: true,
    engine: CACHED_ENGINE_INFO.version,
    notifier: '3.2.0',
    liq24x7: Boolean(LIQ_24X7 && cfg.liq24x7Enabled),
    mode: cfg.sideMode,
    openTotal,
    sentNow,
    shortlistCount,
    vetos: cycleVetos
  };
}

async function startDaemon() {
  if (!TELEGRAM_BOT_TOKEN) {
    log('OFF', 'TELEGRAM_BOT_TOKEN ausente; daemon encerrado.');
    return;
  }
  loadRealEncryptosEngine();
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  log(
    'START',
    `Vigília MTF v3.2.0 + Liquidez 24/7 (${LIQ_24X7 ? 'ATIVA' : 'FALLBACK'}) conectada à Engine v${CACHED_ENGINE_INFO.version} (Escada 0x0@${ENV_DEFAULTS.beShieldRoePct}% -> 25%@${ENV_DEFAULTS.partial1TriggerRoePct}% -> 25%@${ENV_DEFAULTS.partial2TriggerRoePct}% -> 50% Estrutural >${ENV_DEFAULTS.megaStructRoePct}%).`
  );

  while (Date.now() < deadline) {
    await runCloudAlertCycle().catch((err) => log('WARN', err?.message || 'erro no ciclo'));
    await sleep(POLL_SEC * 1000);
  }
  log('END', 'Turno do notificador Telegram v3.2.0 concluído.');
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
  computeCausalStructuralStop,
  evaluateMacroLayer1,
  evaluateCoinWithRealEngine,
  evaluateKillzoneAndBookVacuum,
  mergeRuntimeConfig,
  trainMlFromClosedTrade,
  runCloudAlertCycle,
  startDaemon
};
/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER — MTF 4 CAMADAS + SEMÁFORO BTC P/ ALTS + CAIXA-PRETA eAssets + VEC16
 * Arquivo: cloud-worker/telegram-top3-notifier.js (v3.3.0)
 * Node.js 20 Puro (Zero Dependências Externas) • 24/7 Sidecar Daemon
 *
 * Novidades da v3.3.0 (mantendo 100% da v3.2.1 intacta):
 * - Semáforo BTC Mestre para Altcoins (evaluateBtcAltcoinSemaphore) baseado na metodologia Reset + LSR + Liquidez + Força Alts:
 *   1) Veto automático de LONG em PERIGO DE MARTELADA (BTC caindo com varejo aumentando LSR tentando achar fundo);
 *   2) Veto automático de LONG em EXAUSTÃO / TOPO BTC (RSI >= 73 ou Funding >= +0,045%) e veto de SHORT em fundo de Reset;
 *   3) Filtro Seletivo (SÓ DESACOPLADAS / PRESSÃO BAIXA): exige altcoin realmente desacoplada (exp_btc forte) p/ entrar em Long;
 *   4) Bônus real na JANELA DE RESET (Reset 1D / 30m / 5m + LSR cedendo): boost no score e prioridade para Short Squeeze em alts líderes.
 * - Lê /encryptos_v5/liquidity_24x7/coins/BTCUSDT.json (fliRatio, fundingRate, vacuumAbove/Below) junto com standardized_latest.
 * - Mantém 100% das 4 Camadas MTF, Caixa-Preta Compacta eAssets (easTape), vec16 Zero Look-Ahead,
 *   placar blindado de Vencedoras/Perdedoras, ml_brain_live online, neural_pattern_vault e Supabase ml_samples.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const SUPABASE_URL = String(
  process.env.SUPABASE_URL || 'https://aenhisptimkzdhgbxdeg.supabase.co'
).trim().replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_KEY || '').trim();

const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();

const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const POLL_SEC = Math.max(15, Number(process.env.TG_POLL_SEC || 25));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage

// Configuração da Caixa-Preta Ultra-Compacta do eAssets durante o trade
const EAS_TAPE_COLS = 'dtMin,px,oiTr5,lsr5,lsrTr5,tps1,tpsR,eb5,rsi5,rngMax,ema1m';
const MAX_TAPE_POINTS = 36;        // Máx ~1.4 a 1.8 KB por operação no JSON
const TAPE_MIN_INTERVAL_SEC = 120; // Amostra regular a cada 2 min (ou imediata em evento/salto de fluxo)
const MAX_HISTORY_KEEP = 160;      // Mantém o nó do Firebase rápido e enxuto (< 300 KB)

const ENV_DEFAULTS = {
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(), // LONG_ONLY | SHORT_ONLY | BOTH
  btcSemaphoreEnabled: String(process.env.TG_BTC_SEMAPHORE || 'true').toLowerCase() !== 'false',
  mtfEnabled: String(process.env.TG_MTF_ENABLED || 'true').toLowerCase() !== 'false',
  macroTf: String(process.env.TG_MACRO_TF || '1h'),   // Camada 1: 1h | 4h
  entryTf: String(process.env.TG_ENTRY_TF || process.env.TG_ENGINE_TF || '5m'), // Camada 2: 5m | 15m
  manageTf: String(process.env.TG_MANAGE_TF || '15m'), // Camada 3: 15m | 1h
  engineTf: String(process.env.TG_ENGINE_TF || '5m'),
  requireMacroCause: String(process.env.TG_REQUIRE_MACRO_CAUSE || 'true').toLowerCase() !== 'false',
  killzoneMinSignals: Math.max(2, Math.min(4, Number(process.env.TG_KILLZONE_SIGNALS || 2))),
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
let CACHED_SANDBOX = null;
const KLINE_CACHE = new Map();
let CYCLE_COUNTER = 0;

/* =========================================================================
   1. UTILITÁRIOS PUROS (LOG, ESCAPE, FIREBASE REST, SUPABASE & TELEGRAM API)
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

function roundPx(p) {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 1000) return Number(n.toFixed(2));
  if (n >= 10) return Number(n.toFixed(3));
  if (n >= 1) return Number(n.toFixed(4));
  return Number(n.toPrecision(5));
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
  merged.btcSemaphoreEnabled = merged.btcSemaphoreEnabled !== false && String(merged.btcSemaphoreEnabled).toLowerCase() !== 'false';
  merged.macroTf = ['1h', '4h'].includes(String(merged.macroTf)) ? String(merged.macroTf) : '1h';
  merged.entryTf = ['5m', '15m', '1h'].includes(String(merged.entryTf)) ? String(merged.entryTf) : '5m';
  merged.engineTf = merged.entryTf;
  merged.manageTf = ['15m', '1h'].includes(String(merged.manageTf)) ? String(merged.manageTf) : '15m';
  merged.killzoneMinSignals = clamp(merged.killzoneMinSignals, 2, 4);
  merged.maxStopPct = clamp(merged.maxStopPct, 0.8, 9.5);
  merged.minStopPct = clamp(merged.minStopPct, 0.4, merged.maxStopPct);
  merged.leverage = clamp(merged.leverage, 1, 50);
  merged.partialTakePct = clamp(merged.partialTakePct, 10, 50);
  merged.partialTriggerRoePct = clamp(merged.partialTriggerRoePct, 5, 100);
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
    if (bodyObj !== null && method !== 'DELETE') opts.body = JSON.stringify(bodyObj);
    const res = await fetch(url, opts);
    if (!res.ok) return null;
    if (method === 'DELETE') return true;
    return await res.json();
  } catch (_) {
    return null;
  }
}

/**
 * Upsert direto em public.ml_samples no Supabase respeitando a regra crítica de header:
 * sb_publishable_... / sb_secret_... enviam apenas apikey; JWT eyJ... envia também Authorization Bearer.
 */
async function upsertSampleToSupabase(samplePayload) {
  if (!SUPABASE_KEY || !SUPABASE_URL.includes('.supabase.co')) return false;
  if (!samplePayload || !Array.isArray(samplePayload.vec16) || samplePayload.vec16.length !== 16) return false;
  try {
    const headers = {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      Prefer: 'resolution=merge-duplicates,return=minimal'
    };
    if (SUPABASE_KEY.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${SUPABASE_KEY}`;
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/ml_samples?on_conflict=id`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify(samplePayload)
    });
    return res.ok;
  } catch (_) {
    return false;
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
   2. SEMÁFORO BTC MESTRE PARA ALTCOINS (RESET + LSR + LIQUIDEZ + FORÇA ALTS)
   ========================================================================= */
function evaluateBtcAltcoinSemaphore(stdCoins, liqBtc) {
  const btc = stdCoins?.BTCUSDT;
  if (!btc || typeof btc !== 'object') {
    return {
      code: 'NEUTRO',
      label: 'BTC SEM DADOS',
      vetoLong: false,
      vetoShort: false,
      requireDecoupledLong: false,
      longScoreBoost: 0,
      shortScoreBoost: 0,
      altsStrongerPct: null,
      summary: 'BTC:sem_dados'
    };
  }

  const chg1d = numScalar(btc['price_change:1D'], null);
  const rsi5 = numScalar(btc['rsi:5m'], 50);
  const rsi30 = numScalar(btc['rsi:30m'], 50);
  const rsi1d = numScalar(btc['rsi:1D'], 50);
  const lsr5 = numScalar(btc['lsr:5m'] ?? btc.lsr, 1.2);
  const lsrTr5 = numScalar(btc['lsr_trend:5m'] ?? btc.lsr_trend, 0);
  const lsrTr4h = numScalar(btc['lsr_trend:4h'], 0);
  const exp5 = numScalar(btc['exp:5m'] ?? btc.exp, 0);
  const exp1h = numScalar(btc['exp:1h'], 0);
  const rng4h = Math.round(numScalar(btc['range_level:4h'], 0) || 0);

  const fli = liqBtc ? numScalar(liqBtc.fliRatio, null) : null;
  const frRaw = liqBtc ? numScalar(liqBtc.fundingRate, null) : null;
  const frPct = frRaw !== null ? (Math.abs(frRaw) <= 0.05 ? frRaw * 100 : frRaw) : null;
  const vacAbove = Boolean(liqBtc?.vacuumAbove);
  const vacBelow = Boolean(liqBtc?.vacuumBelow);

  // Proxy de Dominância em tempo real: % de altcoins mais fortes que o BTC no 5m
  let totalAlts = 0;
  let strongerAlts = 0;
  for (const [sym, c] of Object.entries(stdCoins)) {
    if (!c || sym === 'BTCUSDT') continue;
    const eb5 = numScalar(c['exp_btc:5m'] ?? c.exp_btc, null);
    if (eb5 === null) continue;
    totalAlts++;
    if (eb5 > 0) strongerAlts++;
  }
  const altsStrongerPct = totalAlts >= 5 ? Math.round((strongerAlts / totalAlts) * 100) : null;

  const isResetDaily = rsi1d <= 35;
  const isResetIntraday = rsi30 <= 34 || rsi5 <= 30;
  const isOverbought = rsi5 >= 73 || (frPct !== null && frPct >= 0.045);

  const btcFalling = exp5 < -0.35 || (chg1d !== null && chg1d <= -1.8 && exp1h < 0);
  const retailCatchingKnife = btcFalling && lsr5 >= 1.65 && lsrTr5 > 0.25;
  const leverageEasing = lsrTr5 < -0.25 || lsrTr4h < -1.0 || lsr5 < 1.25;
  const liqPullsDown = (fli !== null && fli <= 0.78) || vacAbove;
  const liqFavorsUp = (fli !== null && fli >= 1.08) || vacBelow;

  let code = 'SO_DESACOPLADAS';
  let label = '🟠 SÓ DESACOPLADAS';
  let vetoLong = false;
  let vetoShort = false;
  let requireDecoupledLong = true;
  let longScoreBoost = 0;
  let shortScoreBoost = 0;

  if (retailCatchingKnife) {
    code = 'PERIGO_MARTELADA';
    label = '🔴 PERIGO MARTELADA';
    vetoLong = true;
    requireDecoupledLong = true;
    shortScoreBoost = 5;
  } else if (isOverbought) {
    code = 'EXAUSTAO_TOPO';
    label = '🔴 EXAUSTÃO TOPO BTC';
    vetoLong = true;
    requireDecoupledLong = true;
    shortScoreBoost = 5;
  } else if ((isResetDaily || isResetIntraday) && leverageEasing && !liqPullsDown) {
    code = isResetDaily ? 'RESET_1D' : 'RESET_INTRADAY';
    label = isResetDaily ? '🟢 RESET 1D (ALTS A+)' : '🟢 JANELA RESET (ALTS)';
    vetoShort = true; // Não vender fundo logo após limpeza de stops com LSR cedendo
    requireDecoupledLong = false;
    longScoreBoost = isResetDaily ? 8 : 5;
  } else if (!btcFalling && leverageEasing && !liqPullsDown) {
    code = 'FAVORAVEL_LONG';
    label = '🟢 FAVORÁVEL LONG ALTS';
    requireDecoupledLong = false;
    longScoreBoost = liqFavorsUp ? 4 : 2;
  } else if (btcFalling && liqPullsDown) {
    code = 'PRESSAO_BAIXA';
    label = '🔴 PRESSÃO BAIXA';
    requireDecoupledLong = true;
    longScoreBoost = -4;
    shortScoreBoost = 4;
  } else if (rng4h >= 4) {
    code = 'CAIXA_4H';
    label = `🟠 CAIXA 4H R${rng4h}`;
    requireDecoupledLong = true;
  }

  return {
    code,
    label,
    vetoLong,
    vetoShort,
    requireDecoupledLong,
    longScoreBoost,
    shortScoreBoost,
    rsi5: Number(rsi5.toFixed(1)),
    rsi1d: Number(rsi1d.toFixed(1)),
    lsr5: Number(lsr5.toFixed(2)),
    lsrTr5: Number(lsrTr5.toFixed(2)),
    fliRatio: fli !== null ? Number(fli.toFixed(2)) : null,
    fundingPct: frPct !== null ? Number(frPct.toFixed(4)) : null,
    altsStrongerPct,
    summary: `${code}(RSI=${rsi5.toFixed(0)}/${rsi1d.toFixed(0)} LSR=${lsr5.toFixed(2)}[${fmtSigned(lsrTr5, 1)}%]${fli !== null ? ` F=${fli.toFixed(2)}` : ''}${altsStrongerPct !== null ? ` Alts=${altsStrongerPct}%` : ''})`
  };
}

/* =========================================================================
   3. CARREGADOR REAL DA SUA ENGINE (js/strategy/backtest-engine.js EM NODE VM)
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
    CACHED_SANDBOX = sandbox;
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
   4. FEED DE CANDLES SEM BLOQUEIO HTTP 451 (BINANCE VISION + OKX + BYBIT)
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
  const ttlMs = (tf === '1h' || tf === '4h') ? 120000 : (sym === 'BTCUSDT' ? 60000 : 40000);
  const cached = KLINE_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts < ttlMs)) return cached.rows;

  const minRows = (tf === '1h' || tf === '4h') ? 30 : 60;
  let rows = [];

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
    if (KLINE_CACHE.size > 120) {
      const firstKey = KLINE_CACHE.keys().next().value;
      KLINE_CACHE.delete(firstKey);
    }
  }
  return rows;
}

/* =========================================================================
   5. CAIXA-PRETA COMPACTA DO eAssets DURANTE O TRADE (easTape) + VEC16 CANÔNICO
   ========================================================================= */
function buildCompactEassetsPoint(coinObj, openedSec, nowSec, fallbackPx = 0) {
  const dtMin = Number(Math.max(0, (nowSec - (openedSec || nowSec)) / 60).toFixed(1));
  const px = roundPx(numScalar(coinObj?.price, fallbackPx) || fallbackPx);
  const oiTr5 = Number((numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend ?? coinObj?.oiTr5, 0) || 0).toFixed(2));
  const lsr5 = Number((numScalar(coinObj?.['lsr:5m'] ?? coinObj?.lsr ?? coinObj?.lsr5, 1.0) || 1.0).toFixed(2));
  const lsrTr5 = Number((numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend ?? coinObj?.lsrTr5, 0) || 0).toFixed(2));
  const tps1 = Number((numScalar(coinObj?.['trades_second:1m'] ?? coinObj?.trades_second ?? coinObj?.tps1, 0) || 0).toFixed(1));
  const tps30 = numScalar(coinObj?.['trades_second:30m'] ?? coinObj?.['trades_second:5m'] ?? coinObj?.tps30, 1) || 1;
  const tpsR = Number((tps1 > 0 ? tps1 / Math.max(0.5, tps30) : 1.0).toFixed(2));
  const eb5 = Number((numScalar(coinObj?.['exp_btc:5m'] ?? coinObj?.exp_btc ?? coinObj?.eb5, 0) || 0).toFixed(2));
  const rsi5 = Number((numScalar(coinObj?.['rsi:5m'] ?? coinObj?.rsi ?? coinObj?.rsi5, 50) || 50).toFixed(1));
  const rngMax = Math.round(Math.max(
    numScalar(coinObj?.['range_level:5m'] ?? coinObj?.rng5, 0) || 0,
    numScalar(coinObj?.['range_level:15m'] ?? coinObj?.rng15, 0) || 0,
    numScalar(coinObj?.['range_level:1h'] ?? coinObj?.rng1h, 0) || 0,
    numScalar(coinObj?.['range_level:4h'] ?? coinObj?.rng4h, 0) || 0
  ));
  const ema1m = Math.round(numScalar(coinObj?.['ema_trend:1m'] ?? coinObj?.em5, 0) || 0);

  return [dtMin, px, oiTr5, lsr5, lsrTr5, tps1, tpsR, eb5, rsi5, rngMax, ema1m];
}

function ensureSeedPointFromManualEntry(w, coinObjNow, nowSec) {
  if (!w) return;
  if (Array.isArray(w.easTape) && w.easTape.length > 0) return;
  w.easCols = EAS_TAPE_COLS;
  w.easTape = [];
  const es = w.entrySnapshot;
  if (es && typeof es === 'object') {
    w.easTape.push([
      0,
      roundPx(w.entry || numScalar(coinObjNow?.price, 0)),
      Number(Number(es.oi5 ?? 0).toFixed(2)),
      Number(Number(es.lsr5 ?? 1).toFixed(2)),
      Number(Number(es.lsrTr5 ?? 0).toFixed(2)),
      Number(Number(es.tps1 ?? 0).toFixed(1)),
      Number(Number(es.tpsRatio ?? 1).toFixed(2)),
      Number(Number(es.eb5 ?? 0).toFixed(2)),
      Number(Number(es.rsi5 ?? 50).toFixed(1)),
      Math.round(Number(es.rngMax ?? 0)),
      0
    ]);
    w.lastTapeSec = Number(w.openedSec) || nowSec;
  }
}

function compactTapePreservingLandmarks(tape, side) {
  if (!Array.isArray(tape) || tape.length <= MAX_TAPE_POINTS) return tape;
  const isLong = side !== 'SHORT';
  let peakIdx = 0;
  let troughIdx = 0;

  for (let i = 1; i < tape.length; i++) {
    const px = Number(tape[i]?.[1]) || 0;
    const peakPx = Number(tape[peakIdx]?.[1]) || px;
    const troughPx = Number(tape[troughIdx]?.[1]) || px;
    if (isLong) {
      if (px > peakPx) peakIdx = i;
      if (px < troughPx) troughIdx = i;
    } else {
      if (px < peakPx) peakIdx = i;
      if (px > troughPx) troughIdx = i;
    }
  }

  const mustKeep = new Set([0, peakIdx, troughIdx, tape.length - 1, tape.length - 2, tape.length - 3]);
  const out = [];
  for (let i = 0; i < tape.length; i++) {
    if (mustKeep.has(i) || i % 2 === 0) {
      out.push(tape[i]);
    }
  }
  return out.slice(-MAX_TAPE_POINTS);
}

function appendEassetsTapeSample(w, coinObj, nowSec, px, forceEvent = false) {
  if (!w || !coinObj) return false;
  ensureSeedPointFromManualEntry(w, coinObj, nowSec);
  if (!Array.isArray(w.easTape)) w.easTape = [];
  w.easCols = EAS_TAPE_COLS;

  const openedSec = Number(w.openedSec) || nowSec;
  const pt = buildCompactEassetsPoint(coinObj, openedSec, nowSec, px);
  const last = w.easTape.length ? w.easTape[w.easTape.length - 1] : null;

  if (!last) {
    w.easTape.push(pt);
    w.lastTapeSec = nowSec;
    return true;
  }

  const elapsedSec = nowSec - (Number(w.lastTapeSec) || openedSec);
  const lastPx = Number(last[1]) || px || 1;
  const pxMovePct = lastPx > 0 ? (Math.abs(pt[1] - lastPx) / lastPx) * 100 : 0;
  const oiJump = Math.abs(pt[2] - (Number(last[2]) || 0));
  const tpsSpike = pt[6] >= 1.45 && (Number(last[6]) || 0) < 1.3;
  const emaFlip = Math.sign(pt[10]) !== Math.sign(Number(last[10]) || 0) && Math.abs(pt[10]) >= 4;

  if (!forceEvent && elapsedSec < TAPE_MIN_INTERVAL_SEC && pxMovePct < 0.45 && oiJump < 1.5 && !tpsSpike && !emaFlip) {
    return false;
  }

  if (Math.abs(pt[0] - Number(last[0])) < 0.15) {
    w.easTape[w.easTape.length - 1] = pt;
  } else {
    w.easTape.push(pt);
  }
  w.lastTapeSec = nowSec;

  if (w.easTape.length > MAX_TAPE_POINTS) {
    w.easTape = compactTapePreservingLandmarks(w.easTape, w.side);
  }
  return true;
}

function summarizeEassetsTape(easTape, side) {
  if (!Array.isArray(easTape) || easTape.length === 0) return null;
  const first = easTape[0];
  const last = easTape[easTape.length - 1];

  let oiPeak = first[2];
  let oiMin = first[2];
  let lsrMin = first[3];
  let lsrMax = first[3];
  let tpsMax = first[5];
  let tpsRatioMax = first[6];
  let ebPeak = first[7];
  let ebMin = first[7];
  let rsiPeak = first[8];
  let rsiMin = first[8];

  for (let i = 1; i < easTape.length; i++) {
    const p = easTape[i];
    if (p[2] > oiPeak) oiPeak = p[2];
    if (p[2] < oiMin) oiMin = p[2];
    if (p[3] < lsrMin) lsrMin = p[3];
    if (p[3] > lsrMax) lsrMax = p[3];
    if (p[5] > tpsMax) tpsMax = p[5];
    if (p[6] > tpsRatioMax) tpsRatioMax = p[6];
    if (p[7] > ebPeak) ebPeak = p[7];
    if (p[7] < ebMin) ebMin = p[7];
    if (p[8] > rsiPeak) rsiPeak = p[8];
    if (p[8] < rsiMin) rsiMin = p[8];
  }

  const isLong = side !== 'SHORT';
  const oiDelta = Number((last[2] - first[2]).toFixed(2));
  const lsrDelta = Number((last[3] - first[3]).toFixed(2));

  const flowConfirmed = isLong
    ? (oiPeak >= first[2] + 1.0 || last[2] > 1.5) && (lsrMin <= first[3] || last[4] <= 0)
    : (oiMin <= first[2] - 1.0 || first[3] >= 1.75) && (lsrMin <= first[3] || last[7] < 0);

  const flowDiverged = isLong
    ? (last[2] <= -1.0 && last[3] > first[3] + 0.08)
    : (last[2] >= 2.5 && last[3] < first[3] - 0.08);

  let flowDiag = `Fluxo monitorado (${easTape.length} pts): OI ${first[2]}%->${last[2]}% (pico ${oiPeak}%), LSR ${first[3]}->${last[3]}, TPS máx ${tpsMax}/s (${tpsRatioMax}x).`;
  if (flowConfirmed) {
    flowDiag = `Fluxo institucional confirmado na onda (${easTape.length} pts): OI pico ${oiPeak}%, LSR ${first[3]}->${lsrMin}, TPS máx ${tpsMax}/s (${tpsRatioMax}x).`;
  } else if (flowDiverged) {
    flowDiag = `Divergência/exaustão de fluxo durante o trade (${easTape.length} pts): OI virou p/ ${last[2]}% com LSR em ${last[3]}.`;
  }

  return {
    pts: easTape.length,
    durMin: last[0],
    oiEntry: first[2],
    oiPeak,
    oiMin,
    oiExit: last[2],
    oiDelta,
    lsrEntry: first[3],
    lsrMin,
    lsrMax,
    lsrExit: last[3],
    lsrDelta,
    tpsMax,
    tpsRatioMax,
    ebEntry: first[7],
    ebPeak: isLong ? ebPeak : ebMin,
    ebExit: last[7],
    rsiPeak,
    rsiMin,
    rsiExit: last[8],
    flowConfirmed,
    flowDiverged,
    flowDiag
  };
}

function buildCanonicalVec16AtEntry(side, coinObj, candles, btcCandles, optFeatures = null, tapePoint0 = null, btcSem = null) {
  const isLong = side !== 'SHORT';
  const dir = isLong ? 1 : -1;

  if (Array.isArray(optFeatures) && optFeatures.length > 0) {
    const lastF = optFeatures[optFeatures.length - 1];
    if (Array.isArray(lastF?.vec16) && lastF.vec16.length === 16) {
      return lastF.vec16.map((v) => Number(clamp(v, -1, 1).toFixed(4)));
    }
    try {
      const vecBuilder = CACHED_SANDBOX?.EncryptosVec16;
      if (vecBuilder && typeof vecBuilder.buildCanonicalVec16 === 'function') {
        const built = vecBuilder.buildCanonicalVec16(lastF, side);
        if (Array.isArray(built) && built.length === 16) {
          return built.map((v) => Number(clamp(v, -1, 1).toFixed(4)));
        }
      }
    } catch (_) {}
  }

  const oi5 = tapePoint0 ? Number(tapePoint0[2]) : (numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, 0) || 0);
  const lsrVal = tapePoint0 ? Number(tapePoint0[3]) : (numScalar(coinObj?.['lsr:5m'] ?? coinObj?.lsr, 1.0) || 1.0);
  const lsrTr5 = tapePoint0 ? Number(tapePoint0[4]) : (numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0) || 0);
  const tps1 = tapePoint0 ? Number(tapePoint0[5]) : (numScalar(coinObj?.['trades_second:1m'] ?? coinObj?.trades_second, 0) || 0);
  const tps30 = numScalar(coinObj?.['trades_second:30m'] ?? coinObj?.['trades_second:5m'], 1) || 1;
  const tpsRatio = tapePoint0 ? Number(tapePoint0[6]) : (tps1 > 0 ? tps1 / Math.max(0.5, tps30) : 1.0);
  const eb5 = tapePoint0 ? Number(tapePoint0[7]) : (numScalar(coinObj?.['exp_btc:5m'] ?? coinObj?.exp_btc, 0) || 0);
  const rsi5 = tapePoint0 ? Number(tapePoint0[8]) : (numScalar(coinObj?.['rsi:5m'] ?? coinObj?.rsi, 53) || 53);
  const rngMax = tapePoint0
    ? Number(tapePoint0[9])
    : Math.max(
        numScalar(coinObj?.['range_level:5m'], 0) || 0,
        numScalar(coinObj?.['range_level:15m'], 0) || 0,
        numScalar(coinObj?.['range_level:1h'], 0) || 0,
        numScalar(coinObj?.['range_level:4h'], 0) || 0
      );
  const e5 = numScalar(coinObj?.['exp:5m'] ?? coinObj?.exp, eb5) || eb5;

  let cvd4 = 0;
  let sweepScore = 0.2;
  let sosScore = 0.25;
  let antiTrapWick = 0.45;
  let baseAtrScore = 0.3;
  let liqCorridor = 0.35;
  let volRatio = 1.0;
  let emaAlign = tapePoint0 ? clamp((Number(tapePoint0[10]) * dir) / 6.0, -1, 1) : 0;

  if (Array.isArray(candles) && candles.length >= 22) {
    const last = candles[candles.length - 1];
    const prev4 = candles.slice(-4);
    let buySum = 0;
    let totSum = 0;
    for (const k of prev4) {
      buySum += Number(k.takerBuyVol) || (k.volume * 0.5);
      totSum += Math.max(1e-9, k.volume);
    }
    cvd4 = clamp((((buySum / Math.max(1e-9, totSum)) - 0.5) * 4.0) * dir, -1, 1);

    const prev16 = candles.slice(-17, -1);
    const avgVol = prev16.reduce((a, b) => a + b.volume, 0) / Math.max(1, prev16.length);
    volRatio = avgVol > 0 ? last.volume / avgVol : 1.0;

    const atr = prev16.reduce((a, b) => a + (b.high - b.low), 0) / Math.max(1, prev16.length);
    const boxHigh = Math.max(...prev16.map((b) => b.high));
    const boxLow = Math.min(...prev16.map((b) => b.low));
    const fullRng = Math.max(1e-12, last.high - last.low);
    const bodyFrac = Math.abs(last.close - last.open) / fullRng;
    const upperWick = (last.high - Math.max(last.open, last.close)) / fullRng;
    const lowerWick = (Math.min(last.open, last.close) - last.low) / fullRng;

    sweepScore = isLong
      ? (lowerWick >= 0.35 ? 0.65 : (last.low <= boxLow * 1.003 && last.close > boxLow ? 0.75 : 0.15))
      : (upperWick >= 0.35 ? 0.65 : (last.high >= boxHigh * 0.997 && last.close < boxHigh ? 0.75 : 0.15));

    sosScore = isLong
      ? ((last.close >= boxHigh * 0.998 && bodyFrac >= 0.55) ? 0.8 : clamp((bodyFrac - 0.35) * 1.6, -0.6, 0.7))
      : ((last.close <= boxLow * 1.002 && bodyFrac >= 0.55) ? 0.8 : clamp((bodyFrac - 0.35) * 1.6, -0.6, 0.7));

    const rejWick = isLong ? upperWick : lowerWick;
    antiTrapWick = rejWick > 0.42 ? clamp(-((rejWick - 0.42) * 3.0), -1, -0.1) : clamp(0.85 - rejWick * 1.5, 0, 1);

    const distBaseAtr = atr > 0
      ? (isLong ? (last.close - boxLow) / atr : (boxHigh - last.close) / atr)
      : 1.5;
    baseAtrScore = clamp(1.0 - (distBaseAtr / 4.5), -1, 1);

    const roomPct = isLong
      ? ((boxHigh * 1.025 - last.close) / Math.max(1e-9, last.close)) * 100
      : ((last.close - boxLow * 0.975) / Math.max(1e-9, last.close)) * 100;
    liqCorridor = clamp((roomPct - 0.6) / 3.0, -1, 1);

    const closes = candles.map((c) => c.close);
    const e9 = calcEmaSeries(closes, 9);
    const e21 = calcEmaSeries(closes, 21);
    const e50 = calcEmaSeries(closes, Math.min(50, closes.length));
    const idx = closes.length - 1;
    const align = (e9[idx] > e21[idx] ? 0.5 : -0.5) + (e21[idx] > e50[idx] ? 0.5 : -0.5);
    emaAlign = clamp(align * dir, -1, 1);
  }

  let btcSafe = 0.4;
  if (btcSem && btcSem.code) {
    if (isLong) {
      if (btcSem.code === 'RESET_1D' || btcSem.code === 'RESET_INTRADAY') btcSafe = 0.9;
      else if (btcSem.code === 'FAVORAVEL_LONG') btcSafe = 0.65;
      else if (btcSem.vetoLong) btcSafe = -0.85;
      else if (btcSem.code === 'PRESSAO_BAIXA') btcSafe = -0.45;
      else btcSafe = 0.15;
    } else {
      if (btcSem.code === 'PERIGO_MARTELADA' || btcSem.code === 'EXAUSTAO_TOPO') btcSafe = 0.8;
      else if (btcSem.vetoShort) btcSafe = -0.85;
      else if (btcSem.code === 'PRESSAO_BAIXA') btcSafe = 0.6;
      else btcSafe = 0.1;
    }
  } else if (Array.isArray(btcCandles) && btcCandles.length >= 10) {
    const bLast = btcCandles[btcCandles.length - 1].close;
    const bPrev = btcCandles[btcCandles.length - 6].close;
    const bRet = bPrev > 0 ? ((bLast - bPrev) / bPrev) * 100 : 0;
    btcSafe = isLong ? (bRet >= -0.8 ? 0.55 : -0.45) : (bRet <= 0.8 ? 0.55 : -0.45);
  }

  return [
    isLong ? clamp((oi5 - 1.5) / 15.0, -1, 1) : clamp((-oi5 - 1.0) / 14.0, -1, 1),          // 0 OI_Fluxo
    isLong
      ? clamp((-lsrTr5 / 5.0) + (lsrVal < 1.45 ? 0.3 : -0.25), -1, 1)
      : clamp(((lsrVal - 1.80) * 1.3) + (lsrTr5 > 0 ? 0.25 : -0.15), -1, 1),                // 1 LSR_Squeeze
    clamp((rngMax - 2.0) / 3.0, -0.6, 1),                                                   // 2 Compressao_R3_R5
    clamp((tpsRatio - 1.0) / 0.9, -0.6, 1),                                                 // 3 Salto_TPS_HFT
    cvd4,                                                                                    // 4 CVD_Agressor_4v
    clamp((eb5 * dir) / 5.0, -1, 1),                                                        // 5 Forca_vs_BTC
    sweepScore,                                                                              // 6 Sweep_Reload_LPS
    sosScore,                                                                                // 7 Saida_Caixa_SOS
    antiTrapWick,                                                                            // 8 Fechamento_AntiTrap
    baseAtrScore,                                                                            // 9 Proximidade_Base_ATR
    clamp((e5 * dir) / 6.0, -1, 1),                                                         // 10 Aceleracao_EXP_USD
    isLong
      ? (rsi5 > 73 ? -0.85 : clamp(1.0 - Math.abs(rsi5 - 57) / 22.0, -1, 1))
      : (rsi5 < 27 ? -0.85 : clamp(1.0 - Math.abs(rsi5 - 45) / 22.0, -1, 1)),               // 11 RSI_Saudavel
    btcSafe,                                                                                 // 12 Regime_BTC_Seguro
    liqCorridor,                                                                             // 13 Ima_vs_Vacuo_Liquidez
    clamp((volRatio - 1.0) / 1.8, -0.7, 1),                                                 // 14 Expansao_Volume
    emaAlign                                                                                 // 15 Alinhamento_EMAs
  ].map((x) => Number(clamp(x, -1, 1).toFixed(4)));
}

/* =========================================================================
   6. CAMADA 1 MTF — MAPA DE CAUSA, PERMISSÃO MACRO (1h/4h) & PISCINAS DE LIQUIDEZ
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
   7. MACHINE LEARNING ONLINE (8D + ATUALIZAÇÃO INCREMENTAL DO CÉREBRO 16D)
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
    version: '3.3.0',
    featureNames: FEATURE_NAMES,
    long: norm(m.long),
    short: norm(m.short),
    symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {},
    trainedTradeIds: (m.trainedTradeIds && typeof m.trainedTradeIds === 'object') ? m.trainedTradeIds : {}
  };
}

function buildFeatureVec8FromEngine(side, coinObj, stats, tapePoint0 = null) {
  const isLong = side === 'LONG';
  const oi5 = tapePoint0 ? Number(tapePoint0[2]) : (numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, 0) || 0);
  const lsrVal = tapePoint0 ? Number(tapePoint0[3]) : (numScalar(coinObj?.['lsr:5m'] ?? coinObj?.lsr, 1.0) || 1.0);
  const lsr5 = tapePoint0 ? Number(tapePoint0[4]) : (numScalar(coinObj?.['lsr_trend:5m'] ?? coinObj?.lsr_trend, 0) || 0);
  const rngMax = tapePoint0
    ? Number(tapePoint0[9])
    : Math.max(
        numScalar(coinObj?.['range_level:5m'], 0) || 0,
        numScalar(coinObj?.['range_level:15m'], 0) || 0,
        numScalar(coinObj?.['range_level:1h'], 0) || 0,
        numScalar(coinObj?.['range_level:4h'], 0) || 0
      );
  const tps1 = tapePoint0 ? Number(tapePoint0[5]) : (numScalar(coinObj?.['trades_second:1m'] ?? coinObj?.trades_second, 0) || 0);
  const tps30 = numScalar(coinObj?.['trades_second:30m'] ?? coinObj?.['trades_second:5m'], 1) || 1;
  const tpsRatio = tapePoint0 ? Number(tapePoint0[6]) : (tps1 > 0 ? tps1 / Math.max(0.5, tps30) : 1.0);
  const eb5 = tapePoint0 ? Number(tapePoint0[7]) : (numScalar(coinObj?.['exp_btc:5m'] ?? coinObj?.exp_btc, 0) || 0);
  const rsi5 = tapePoint0 ? Number(tapePoint0[8]) : (numScalar(coinObj?.['rsi:5m'] ?? coinObj?.rsi, 52) || 52);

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
  if (!mlModel || !tradeRec) return 'BE_SCRATCH';

  const tradeId = String(tradeRec.id || `${tradeRec.symbol}_${tradeRec.closedAt || Date.now()}`);
  const bucket = mlModel[tradeRec.side === 'SHORT' ? 'short' : 'long'];
  const roe = Number(tradeRec.roePct) || 0;
  const mfe = Number(tradeRec.mfePct) || 0;

  let outcome = 'BE_SCRATCH';
  let y = null;
  let lr = 0.08;

  if (roe >= 25 || (roe > 0.25 && mfe >= 6.0)) {
    outcome = 'MEGA_WIN'; y = 1.0; lr = 0.14;
  } else if (roe > 0.25) {
    outcome = 'WIN'; y = 1.0; lr = 0.09;
  } else if (roe < -0.25) {
    outcome = 'LOSS_TRAP'; y = 0.0; lr = 0.12;
  } else {
    outcome = 'BE_SCRATCH';
  }

  mlModel.trainedTradeIds = mlModel.trainedTradeIds || {};
  if (mlModel.trainedTradeIds[tradeId]) {
    return outcome;
  }
  mlModel.trainedTradeIds[tradeId] = Date.now();

  const idKeys = Object.keys(mlModel.trainedTradeIds);
  if (idKeys.length > 300) {
    idKeys.slice(0, idKeys.length - 250).forEach((k) => { delete mlModel.trainedTradeIds[k]; });
  }

  if (outcome === 'MEGA_WIN') {
    bucket.wins += 1;
    bucket.megaWins += 1;
    bucket.lossStreak = 0;
  } else if (outcome === 'WIN') {
    bucket.wins += 1;
    bucket.lossStreak = 0;
  } else if (outcome === 'LOSS_TRAP') {
    bucket.losses += 1;
    bucket.lossStreak = (bucket.lossStreak || 0) + 1;
  } else {
    bucket.breakevens += 1;
  }

  bucket.totalRoePct = Number(((bucket.totalRoePct || 0) + roe).toFixed(2));
  bucket.updatedAt = Date.now();

  if (tradeRec.easStats) {
    if (y === 1.0 && tradeRec.easStats.flowConfirmed) lr = Math.min(0.18, lr * 1.25);
    if (y === 0.0 && tradeRec.easStats.flowDiverged) lr = Math.min(0.18, lr * 1.25);
  }

  const vec8 = (Array.isArray(tradeRec.vec8) && tradeRec.vec8.length === FEATURE_NAMES.length)
    ? tradeRec.vec8
    : [0, 0, 0, 0, 0, 0, 0, 0];

  if (y !== null) {
    let z = Number(bucket.bias) || 0;
    for (let i = 0; i < FEATURE_NAMES.length; i++) z += (Number(vec8[i]) || 0) * (Number(bucket.weights[i]) || 0);
    const pred = 1 / (1 + Math.exp(-clamp(z, -6, 6)));
    const err = y - pred;
    bucket.bias = Number(clamp(bucket.bias + lr * err * 0.5, -1.5, 1.5).toFixed(4));
    for (let i = 0; i < FEATURE_NAMES.length; i++) {
      const nextW = bucket.weights[i] + lr * err * (Number(vec8[i]) || 0) - 0.008 * (bucket.weights[i] - 0.35);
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

async function updateLiveBrain16DOnline(vec16, isWin, isMega, easStats) {
  if (!Array.isArray(vec16) || vec16.length !== 16) return false;
  try {
    const brain = (await fbReq('ml_brain_live', 'GET')) || {};
    const wWin = (Array.isArray(brain.weights_win) && brain.weights_win.length === 16)
      ? brain.weights_win.map((x) => Number(x) || 0)
      : [0.45, 0.35, 0.35, 0.40, 0.38, 0.42, 0.35, 0.35, 0.30, 0.25, 0.30, 0.28, 0.30, 0.32, 0.25, 0.28];
    const wMega = (Array.isArray(brain.weights_mega) && brain.weights_mega.length === 16)
      ? brain.weights_mega.map((x) => Number(x) || 0)
      : [0.50, 0.42, 0.45, 0.42, 0.40, 0.45, 0.40, 0.38, 0.30, 0.25, 0.35, 0.25, 0.28, 0.38, 0.35, 0.30];

    const bWin = Number(brain.bias_win ?? 0.05);
    const bMega = Number(brain.bias_mega ?? -0.35);

    let lr = 0.055;
    if (easStats?.flowConfirmed && isWin) lr = 0.075;
    if (easStats?.flowDiverged && !isWin) lr = 0.075;

    const stepSgd = (weights, bias, yTarget) => {
      let z = bias;
      for (let i = 0; i < 16; i++) z += (Number(vec16[i]) || 0) * weights[i];
      const pred = 1 / (1 + Math.exp(-clamp(z, -8, 8)));
      const err = yTarget - pred;
      const nextBias = Number(clamp(bias + lr * err * 0.5, -2.0, 2.0).toFixed(4));
      const nextW = weights.map((wi, i) => Number(clamp(wi + lr * err * (Number(vec16[i]) || 0) - 0.002 * wi, -1.5, 2.8).toFixed(4)));
      return { nextW, nextBias };
    };

    const resW = stepSgd(wWin, bWin, isWin ? 1.0 : 0.0);
    const resM = stepSgd(wMega, bMega, isMega ? 1.0 : 0.0);

    const updatedBrain = Object.assign({}, brain, {
      schema: brain.schema || 'encryptos.ml.brain16.v2',
      trainedAt: Date.now(),
      trainedIso: new Date().toISOString(),
      lastOnlineSource: 'telegram_notifier_v3.3.0',
      sampleCount: (Number(brain.sampleCount) || 0) + 1,
      bias_win: resW.nextBias,
      bias_mega: resM.nextBias,
      weights_win: resW.nextW,
      weights_mega: resM.nextW
    });

    await fbReq('ml_brain_live', 'PUT', updatedBrain);
    return true;
  } catch (_) {
    return false;
  }
}

/* =========================================================================
   8. TRIAGEM RÁPIDA DE CANDIDATAS + CAMADA 2 (GATILHO SNIPER + SEMÁFORO BTC)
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

function evaluateCoinWithRealEngine(eng, sym, coinObj, candles, btcCandles, macroCtx, btcSem, cfg, mlModel) {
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
  if (cfg.sideMode === 'LONG_ONLY' && side !== 'LONG') {
    return { signal: null, veto: 'side_LONG_ONLY' };
  }
  if (cfg.sideMode === 'SHORT_ONLY' && side !== 'SHORT') {
    return { signal: null, veto: 'side_SHORT_ONLY' };
  }

  // Semáforo BTC Mestre para Altcoins (Veto Martelada / Topo + Filtro Desacopladas + Boost Reset)
  const eb5 = numScalar(coinObj?.['exp_btc:5m'] ?? coinObj?.exp_btc, 0) || 0;
  const eb1h = numScalar(coinObj?.['exp_btc:1h'], 0) || 0;
  let btcScoreAdjust = 0;

  if (cfg.btcSemaphoreEnabled && btcSem) {
    if (side === 'LONG' && btcSem.vetoLong) {
      return { signal: null, veto: `btc_veto_L(${btcSem.code})` };
    }
    if (side === 'SHORT' && btcSem.vetoShort) {
      return { signal: null, veto: `btc_veto_S(${btcSem.code})` };
    }
    if (side === 'LONG' && btcSem.requireDecoupledLong) {
      const isDecoupled = eb5 >= 2.2 || eb1h >= 3.0;
      if (!isDecoupled) {
        return { signal: null, veto: `btc_seletivo(${btcSem.code}:eB5=${eb5.toFixed(1)})` };
      }
    }
    btcScoreAdjust = side === 'LONG' ? (btcSem.longScoreBoost || 0) : (btcSem.shortScoreBoost || 0);
  }

  if (cfg.mtfEnabled && macroCtx) {
    if (side === 'LONG' && !macroCtx.allowLong) {
      return { signal: null, veto: `macro_veto_L(${macroCtx.summary})` };
    }
    if (side === 'SHORT' && !macroCtx.allowShort) {
      return { signal: null, veto: `macro_veto_S(${macroCtx.summary})` };
    }
  }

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

  const oi5 = numScalar(coinObj?.['oi_trend:5m'] ?? coinObj?.oi_trend, 0);
  if (side === 'LONG' && oi5 < cfg.minOiTrend) {
    return { signal: null, veto: `oi5m(${oi5.toFixed(2)}<${cfg.minOiTrend})` };
  }

  const baseScore = Number(side === 'LONG' ? (live.scoreLong ?? 75) : (live.scoreShort ?? live.scoreLong ?? 75));
  const score = clamp(baseScore + btcScoreAdjust, 0, 100);
  const sideBucket = side === 'SHORT' ? mlModel.short : mlModel.long;
  let reqScore = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
  if (cfg.mlAutoTightenLosingSide && sideBucket.lossStreak >= 2) {
    reqScore += Math.min(10, sideBucket.lossStreak * 3);
  }
  if (score < reqScore) {
    return { signal: null, veto: `score(${Math.round(score)}<${reqScore})` };
  }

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

  let target = Number(rawPlan.target) > 0
    ? Number(rawPlan.target)
    : (side === 'LONG' ? entry + Math.abs(entry - stop) * 5.0 : entry - Math.abs(entry - stop) * 5.0);

  const macroHighPool = Number(macroCtx?.macroHighPool || 0);
  const macroLowPool = Number(macroCtx?.macroLowPool || 0);
  if (side === 'LONG' && macroHighPool > entry * 1.02) {
    target = Math.max(target, macroHighPool);
  } else if (side === 'SHORT' && macroLowPool > 0 && macroLowPool < entry * 0.98) {
    target = Math.min(target, macroLowPool);
  }

  const vec16 = buildCanonicalVec16AtEntry(side, coinObj, candles, btcCandles, opt.features, null, btcSem);
  const vec8 = buildFeatureVec8FromEngine(side, coinObj, stats, null);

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
      macroHighPool,
      macroLowPool,
      macroSummary: macroCtx?.summary || 'MTF OFF',
      btcSemaphoreLabel: btcSem?.label || 'BTC NEUTRO',
      btcScoreAdjust,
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
      vec8,
      vec16
    }
  };
}

/* =========================================================================
   9. CAMADAS 3 & 4 + FECHAMENTO FORENSE COM FITA eAssets & ALIMENTAÇÃO 3 BANCOS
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

async function recordClosedAndFeedDatabases(sym, w, coinObjNow, exitPx, reason, cfg, tgState, btcSem) {
  const nowSec = Math.floor(Date.now() / 1000);
  const openedSec = Number(w.openedSec) || (nowSec - 900);
  const side = String(w.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
  const lev = Number(w.leverage || cfg.leverage);
  const tf = String(w.tf || cfg.entryTf || '5m');

  if (coinObjNow) {
    appendEassetsTapeSample(w, coinObjNow, nowSec, exitPx, true);
  }

  const easTape = Array.isArray(w.easTape) ? w.easTape : [];
  const tapePoint0 = easTape.length > 0 ? easTape[0] : null;
  const easStats = summarizeEassetsTape(easTape, side);

  let finalVec16 = (Array.isArray(w.vec16) && w.vec16.length === 16) ? w.vec16 : null;
  if (!finalVec16) {
    const cEntry = await fetchKlinesResilient(sym, tf, 90);
    const btcEntry = await fetchKlinesResilient('BTCUSDT', tf, 90);
    const slicedC = cEntry.filter((k) => k.time <= openedSec + 300);
    const slicedB = btcEntry.filter((k) => k.time <= openedSec + 300);
    finalVec16 = buildCanonicalVec16AtEntry(
      side,
      coinObjNow,
      slicedC.length >= 22 ? slicedC : cEntry,
      slicedB.length >= 10 ? slicedB : btcEntry,
      null,
      tapePoint0,
      btcSem
    );
  }

  const finalVec8 = (Array.isArray(w.vec8) && w.vec8.length === FEATURE_NAMES.length)
    ? w.vec8
    : buildFeatureVec8FromEngine(side, coinObjNow, null, tapePoint0);

  const res = calcCombinedRoe(w, exitPx, cfg);
  const tradeId = `TG_${sym}_${openedSec}`;

  const rec = {
    id: tradeId,
    symbol: sym,
    side,
    tf,
    setupTag: w.setupTag || 'Engine MTF v3.3',
    leverage: lev,
    entry: w.entry,
    exit: exitPx,
    stop: w.stop,
    partialTaken: Boolean(w.partialTaken),
    realizedRoePct: Number((w.realizedRoePct || 0).toFixed(2)),
    beLocked: Boolean(w.beLocked),
    vacWarned: Boolean(w.vacWarned),
    mfePct: Number((w.mfePct || 0).toFixed(2)),
    maePct: Number((w.maePct || 0).toFixed(2)),
    netPct: Number(res.totalNetPct.toFixed(3)),
    roePct: Number(res.totalRoePct.toFixed(2)),
    vec8: finalVec8,
    vec16: finalVec16,
    easCols: EAS_TAPE_COLS,
    easTape,
    easStats,
    btcSemaphoreAtEntry: w.btcSemaphoreAtEntry || null,
    mlProbAtEntry: w.mlProb || null,
    openedSec,
    closedAt: Date.now(),
    reason
  };

  rec.mlOutcome = trainMlFromClosedTrade(tgState.mlModel, rec) || 'BE_SCRATCH';

  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.history = [rec, ...tgState.history.filter((h) => h?.id !== tradeId)].slice(0, MAX_HISTORY_KEEP);

  const isWin = rec.roePct > 0.25 || rec.mlOutcome === 'WIN' || rec.mlOutcome === 'MEGA_WIN';
  const isMega = rec.mlOutcome === 'MEGA_WIN';
  const isActionable = Math.abs(rec.roePct) > 0.25;
  const safeVaultKey = `${sym}_${tf}_${openedSec}_${side}_TGCLOUD`.replace(/[.#$/[\]]/g, '_');

  const vaultRecord = {
    id: safeVaultKey,
    symbol: sym,
    tf: ['1m', '5m', '15m', '1h', '4h'].includes(tf) ? tf : '15m',
    time: openedSec,
    side,
    kind: isMega ? 'MEGA_ROOT' : (isWin ? 'STRATEGY_TRADE' : 'TRAP_STOP'),
    outcome: isWin ? 'WIN' : 'LOSS',
    isGold: Boolean(isMega || rec.mfePct >= 15 || (isWin && easStats?.flowConfirmed)),
    entryPrice: rec.entry,
    stopPrice: rec.stop,
    liq1Price: w.liq1 || rec.entry,
    exitPrice: exitPx,
    mfePct: rec.mfePct,
    mfeR: Number((rec.mfePct / 2.2).toFixed(2)),
    maePct: rec.maePct,
    maeR: Number((Math.abs(rec.maePct) / 2.2).toFixed(2)),
    netPct: rec.netPct,
    roePct: rec.roePct,
    holdBars: Math.max(1, Math.round(((nowSec - openedSec) / 60) / 15)),
    setupTag: `🤖 ${rec.setupTag} (${side} ${lev}x)`,
    exitReason: `${reason}${easStats ? ' • ' + easStats.flowDiag : ''}`,
    whyEntered: tapePoint0
      ? [`Entrada $${fmtPrice(rec.entry)} (${side}): OI5m=${tapePoint0[2]}%, LSR=${tapePoint0[3]} (Tr ${tapePoint0[4]}%), TPS=${tapePoint0[5]}/s (${tapePoint0[6]}x), EXP_BTC=${tapePoint0[7]}, RSI=${tapePoint0[8]}, Range=R${tapePoint0[9]}${w.btcSemaphoreAtEntry ? `, BTC=${w.btcSemaphoreAtEntry}` : ''}.`]
      : [`Entrada $${fmtPrice(rec.entry)} (${side}) via ${rec.setupTag}.`],
    whyOutcome: `${reason} | Total: ${fmtSigned(rec.roePct, 1, '% ROE')} (Pico +${rec.mfePct}% / Calor ${rec.maePct}%)${easStats ? ' | ' + easStats.flowDiag : ''}`,
    easCols: EAS_TAPE_COLS,
    easTape,
    easStats,
    vec16: finalVec16,
    savedAt: rec.closedAt
  };

  const tasks = [
    fbReq('neural_pattern_vault', 'PATCH', { [safeVaultKey]: vaultRecord }),
    upsertSampleToSupabase({
      id: `TG_${sym}_${openedSec}`.replace(/[^A-Za-z0-9_:-]/g, '_').slice(0, 120),
      symbol: sym,
      tf: ['1m', '5m', '15m', '1h', '4h'].includes(tf) ? tf : '15m',
      candle_time: openedSec,
      entry_price: rec.entry > 0 ? Number(rec.entry) : 0.0001,
      mfe_pct: Number(rec.mfePct.toFixed(4)),
      mae_pct: Number(rec.maePct.toFixed(4)),
      net_pct: Number(rec.netPct.toFixed(4)),
      y_win: isWin ? 1 : 0,
      y_mega: isMega ? 1 : 0,
      label: `${side}_${rec.mlOutcome}`,
      vec16: finalVec16
    })
  ];

  if (isActionable) {
    tasks.push(updateLiveBrain16DOnline(finalVec16, isWin, isMega, easStats));
  }

  await Promise.all(tasks).catch(() => {});

  return rec;
}

async function evaluateKillzoneExit4Signals(sym, w, coinObj, px, rawPct) {
  const inZoneLong = w.side === 'LONG' && (
    (w.macroHighPool > 0 && px >= w.macroHighPool * 0.998) || rawPct >= 3.0
  );
  const inZoneShort = w.side === 'SHORT' && (
    (w.macroLowPool > 0 && px <= w.macroLowPool * 1.002) || rawPct >= 3.0
  );
  if (!inZoneLong && !inZoneShort) return { inKillzone: false, count: 0, hits: [], tightStop: null };

  const hits = [];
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
  if (Array.isArray(c5) && c5.length >= 2) {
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
      ? Math.min(last.low, prev.low) * 0.999
      : Math.max(last.high, prev.high) * 1.001;
  }

  if (oi5 <= 0) {
    hits.push(`OI_parou(${oi5.toFixed(2)}%)`);
  }

  if (w.side === 'LONG' && lsr5 > 0.5 && rsi5 >= 74) {
    hits.push(`VarejoTopo(LSR+${lsr5.toFixed(1)},RSI${rsi5.toFixed(0)})`);
  } else if (w.side === 'SHORT' && lsr5 < -0.5 && rsi5 <= 26) {
    hits.push(`VarejoFundo(LSR${lsr5.toFixed(1)},RSI${rsi5.toFixed(0)})`);
  }

  if (w.side === 'LONG' && ema1m <= -2) {
    hits.push(`Quebra1m(EMA=${ema1m})`);
  } else if (w.side === 'SHORT' && ema1m >= 2) {
    hits.push(`Quebra1m(EMA=+${ema1m})`);
  }

  return { inKillzone: true, count: hits.length, hits, tightStop };
}

async function checkOpenVirtualSignals(stdCoins, tgState, cfg, btcSem) {
  if (!tgState.watching || typeof tgState.watching !== 'object') return { changed: false, closedSyms: [] };
  let changed = false;
  const closedSyms = [];
  const nowSec = Math.floor(Date.now() / 1000);
  const maxHoldSec = cfg.maxHoldHours * 3600;

  for (const [sym, w] of Object.entries(tgState.watching)) {
    const c = stdCoins[sym];
    const px = numScalar(c?.price, 0);
    const lev = Number(w.leverage || cfg.leverage);

    if (nowSec - (w.openedSec || 0) > maxHoldSec) {
      const closePx = px > 0 ? px : w.entry;
      const rec = await recordClosedAndFeedDatabases(sym, w, c, closePx, `⏱️ Encerramento ${cfg.maxHoldHours}h (Surf)`, cfg, tgState, btcSem);
      if (cfg.notifyClose) {
        const ic = rec.roePct >= 0 ? '✅' : '🔴';
        await sendTelegramHtml(`${ic} <b>ENCERRADO ${cfg.maxHoldHours}H (${rec.mlOutcome}) — ${esc(sym)} (${w.side})</b>\n🎯 <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(closePx)}</code> | Total: <b>${fmtSigned(rec.roePct, 1, '% ROE')}</b> (${rec.easTape?.length || 0} pts eAssets salvos)`);
      }
      delete tgState.watching[sym];
      closedSyms.push(sym);
      changed = true;
      continue;
    }

    if (!px || !w.entry) continue;

    let forceTapePoint = false;
    const rawPct = w.side === 'SHORT' ? ((w.entry - px) / w.entry) * 100 : ((px - w.entry) / w.entry) * 100;
    const currentLegRoePct = (rawPct - (ROUNDTRIP_COST * 100)) * lev;

    if (rawPct > (w.mfePct || 0)) {
      if (rawPct - (w.mfePct || 0) >= 0.4) forceTapePoint = true;
      w.mfePct = Number(rawPct.toFixed(2));
      changed = true;
    }
    if (rawPct < (w.maePct || 0)) {
      if ((w.maePct || 0) - rawPct >= 0.4) forceTapePoint = true;
      w.maePct = Number(rawPct.toFixed(2));
      changed = true;
    }

    if (c && appendEassetsTapeSample(w, c, nowSec, px, forceTapePoint)) {
      changed = true;
    }

    const hitStop = (w.side === 'LONG' && px <= w.stop) || (w.side === 'SHORT' && px >= w.stop);
    if (hitStop) {
      const reason = w.stopTightened
        ? '🎯 SAÍDA KILLZONE_EXIT (LUCRO PROTEGIDO)'
        : (w.partialTaken ? '🛡️ 0x0 PÓS-PARCIAL 25% (LUCRO NO BOLSO)' : '🛑 STOP LOSS');
      const rec = await recordClosedAndFeedDatabases(sym, w, c, px, reason, cfg, tgState, btcSem);
      if (cfg.notifyClose) {
        const ic = rec.roePct > 1 ? '✅' : (rec.roePct >= -1 ? '🛡️' : '🛑');
        const sb = tgState.mlModel[w.side === 'SHORT' ? 'short' : 'long'];
        await sendTelegramHtml([
          `${ic} <b>${esc(reason)} — ${esc(sym)} (${w.side} ${lev}x)</b>`,
          `🎯 <code>$${fmtPrice(w.entry)}</code> ➔ <code>$${fmtPrice(px)}</code> • Total: <b>${fmtSigned(rec.roePct, 1, '% ROE')}</b> (Pico +${rec.mfePct}%)`,
          `📼 Fita eAssets: <b>${rec.easTape?.length || 0} pts</b> • 🧠 ML (<b>${rec.mlOutcome}</b> · ${w.side}: ${sb.wins}W / ${sb.losses}L)`
        ].join('\n'));
      }
      delete tgState.watching[sym];
      closedSyms.push(sym);
      changed = true;
      continue;
    }

    if (!w.partialTaken && currentLegRoePct >= cfg.partialTriggerRoePct) {
      const pFrac = cfg.partialTakePct / 100;
      const lockedProfitRoe = Number((pFrac * currentLegRoePct).toFixed(2));
      w.partialTaken = true;
      w.beLocked = true;
      w.remWeight = Number((1 - pFrac).toFixed(2));
      w.realizedRoePct = lockedProfitRoe;
      w.partialPrice = px;
      w.stop = w.side === 'LONG' ? w.entry * (1 + ROUNDTRIP_COST) : w.entry * (1 - ROUNDTRIP_COST);
      if (c) appendEassetsTapeSample(w, c, nowSec, px, true);
      changed = true;

      if (cfg.notifyPartialBe) {
        await sendTelegramHtml([
          `💰🛡️ <b>PARCIAL ${cfg.partialTakePct}% + CONDUÇÃO ${cfg.manageTf.toUpperCase()} — ${esc(sym)} (${w.side})</b>`,
          `📈 Onda bateu <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
          `💵 Lucro garantido: <b>+${lockedProfitRoe.toFixed(1)}% ROE</b> • 🌊 <b>${Math.round(w.remWeight * 100)}% livre no ${cfg.manageTf.toUpperCase()}/${cfg.macroTf.toUpperCase()}</b>`,
          `🔒 Stop no 0x0 pós-0,15%: <code>$${fmtPrice(w.stop)}</code>`
        ].join('\n'));
      }
    }

    if (w.partialTaken && !w.vacWarned && c) {
      const kz = await evaluateKillzoneExit4Signals(sym, w, c, px, rawPct);
      if (kz.inKillzone && kz.count >= cfg.killzoneMinSignals) {
        w.vacWarned = true;
        appendEassetsTapeSample(w, c, nowSec, px, true);
        let stopActionTxt = `🌊 Stop segue livre no 0x0 (<code>$${fmtPrice(w.stop)}</code>)`;

        if (cfg.autoTightenVacuum && kz.tightStop) {
          const improvesLong = w.side === 'LONG' && kz.tightStop > w.stop && kz.tightStop < px;
          const improvesShort = w.side === 'SHORT' && kz.tightStop < w.stop && kz.tightStop > px;
          if (improvesLong || improvesShort) {
            w.stop = kz.tightStop;
            w.stopTightened = true;
            stopActionTxt = `🔒 Stop apertado automaticamente na Killzone: <code>$${fmtPrice(w.stop)}</code>`;
          }
        }
        changed = true;

        if (cfg.notifyVacuum) {
          const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=${cfg.manageTf}`;
          await sendTelegramHtml([
            `🚨 <b>KILLZONE_EXIT (${kz.count}/4 SINAIS) — ${esc(sym)} (${w.side})</b>`,
            `📊 Perna livre em <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> @ <code>$${fmtPrice(px)}</code>`,
            `⚡ Sinais: <i>${esc(kz.hits.join(' + '))}</i>`,
            `${stopActionTxt} • <a href="${chartUrl}">Abrir Gráfico</a>`
          ].join('\n'));
        }
      }
    }
  }
  return { changed, closedSyms };
}

/* =========================================================================
   10. CICLO PRINCIPAL (SEMÁFORO BTC + 4 CAMADAS + FITA eAssets + PATCH CIRÚRGICO)
   ========================================================================= */
async function runCloudAlertCycle() {
  CYCLE_COUNTER++;
  if (!TELEGRAM_BOT_TOKEN) return { ok: false, reason: 'no-token' };

  const eng = loadRealEncryptosEngine();
  if (!eng) {
    log('CYCLE', `#${CYCLE_COUNTER} ABORTADO: Engine não carregada.`);
    return { ok: false, reason: 'engine-not-loaded' };
  }

  const [stdPack, top3Pack, savedState, cloudCfg, liqBtc] = await Promise.all([
    fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('telegram_cloud_config', 'GET'),
    fbReq('liquidity_24x7/coins/BTCUSDT', 'GET')
  ]);

  const stdCoins = stdPack?.coins || stdPack?.data;
  if (!stdCoins || typeof stdCoins !== 'object') {
    log('CYCLE', `#${CYCLE_COUNTER} ABORTADO: standardized_latest sem moedas no Firebase.`);
    return { ok: false, reason: 'no-coins' };
  }

  const cfg = mergeRuntimeConfig(cloudCfg);
  const btcSem = evaluateBtcAltcoinSemaphore(stdCoins, liqBtc);
  const nowSec = Math.floor(Date.now() / 1000);
  const tgState = Object.assign({ cooldownBySym: {}, watching: {}, history: [], totalSent: 0 }, savedState || {});
  tgState.cooldownBySym = tgState.cooldownBySym || {};
  tgState.watching = tgState.watching || {};
  tgState.history = Array.isArray(tgState.history) ? tgState.history : [];
  tgState.mlModel = ensureMlModel(tgState.mlModel);

  const watchRes = await checkOpenVirtualSignals(stdCoins, tgState, cfg, btcSem);
  let stateDirty = watchRes.changed;
  const closedSymsThisCycle = watchRes.closedSyms;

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
      const btcCandles = await fetchKlinesResilient('BTCUSDT', cfg.entryTf, cfg.engineCandlesLimit);

      for (const item of shortlist) {
        if (openTotal >= cfg.maxOpenPositions) break;
        const lastSent = Number(tgState.cooldownBySym[item.sym] || 0);
        if (nowSec - lastSent < cfg.cooldownSec) {
          cycleVetos.push(`${item.sym}:cooldown`);
          continue;
        }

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

        const candles = await fetchKlinesResilient(item.sym, cfg.entryTf, cfg.engineCandlesLimit);
        if (candles.length < 60) {
          cycleVetos.push(`${item.sym}:candles(${candles.length}<60)`);
          continue;
        }

        let evalOut = null;
        try {
          evalOut = evaluateCoinWithRealEngine(eng, item.sym, item.coinObj, candles, btcCandles, macroCtx, btcSem, cfg, tgState.mlModel);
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

        const msg = [
          `${dirEmoji} <b>⚙️ MTF 4-CAMADAS v3.3 — ${esc(res.symbol)} (${res.side} ${cfg.leverage}x)</b>`,
          `🚦 Semáforo BTC: <b>${esc(res.btcSemaphoreLabel)}</b>${res.btcScoreAdjust ? ` (${fmtSigned(res.btcScoreAdjust, 0)} pts)` : ''}`,
          `🧭 Fluxo MTF: Macro <b>${esc(res.macroSummary)}</b> ➔ Entrada <b>${cfg.entryTf.toUpperCase()}</b> ➔ Surf <b>${cfg.manageTf.toUpperCase()}</b>`,
          `🏆 Regra Campeã: <i>${esc(res.strategyName)}</i>`,
          `📊 Backtest: <b>${res.stats.winRate}% Win (${res.stats.totalExec}t)</b> • OOS 30%: <b>${fmtSigned(res.stats.oosNetPct, 1, '%')}</b> • Maior: <b>+${res.stats.maxWavePct}%</b>`,
          `🏛️ Score: <b>${res.score}/100</b> • 🧠 ML (${sideSamples}t): <b>${mlProb}%</b> • 📼 Fita eAssets ON`,
          `━━━━━━━━━━━━━━`,
          `🎯 Entrada: <code>$${fmtPrice(res.entry)}</code> • 🛑 Stop (${res.stopDistPct.toFixed(2)}%): <code>$${fmtPrice(res.stop)}</code>`,
          `💰 Parcial ${cfg.partialTakePct}% + 0x0 (+${cfg.partialTriggerRoePct}% ROE): <code>$${fmtPrice(res.liq1)}</code>`,
          `🌊 75% Livre até Liquidez: <code>$${fmtPrice(res.target)}</code> • <a href="${chartUrl}">Abrir Gráfico</a>`
        ].join('\n');

        const sent = await sendTelegramHtml(msg);
        if (sent.ok) {
          sentNow++;
          openTotal++;
          if (res.side === 'LONG') openLong++;
          else openShort++;

          const initialPoint = buildCompactEassetsPoint(item.coinObj, nowSec, nowSec, res.entry);

          tgState.totalSent = (tgState.totalSent || 0) + 1;
          tgState.cooldownBySym[res.symbol] = nowSec;
          tgState.watching[res.symbol] = {
            side: res.side,
            tf: cfg.entryTf,
            setupTag: `${res.strategyName} (${cfg.macroTf}→${cfg.entryTf})`,
            leverage: cfg.leverage,
            entry: res.entry,
            stop: res.stop,
            liq1: res.liq1,
            macroHighPool: res.macroHighPool,
            macroLowPool: res.macroLowPool,
            partialTaken: false,
            realizedRoePct: 0,
            remWeight: 1.0,
            beLocked: false,
            vacWarned: false,
            stopTightened: false,
            mfePct: 0,
            maePct: 0,
            vec8: res.vec8,
            vec16: res.vec16,
            btcSemaphoreAtEntry: btcSem.code,
            easCols: EAS_TAPE_COLS,
            easTape: [initialPoint],
            lastTapeSec: nowSec,
            mlProb,
            openedSec: nowSec
          };
          stateDirty = true;
          log('ALERT-OK', `📲 [MTF+BTC:${btcSem.code}] ${res.symbol} (${res.side} · ${cfg.macroTf}->${cfg.entryTf} · ${res.strategyName} · ML ${mlProb}%)`);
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
      `#${CYCLE_COUNTER} mode=${cfg.sideMode} BTC=${btcSem.summary} MTF=${cfg.mtfEnabled ? `${cfg.macroTf}->${cfg.entryTf}->${cfg.manageTf}` : cfg.entryTf} | top3=${top3Count}${fallbackUsed ? '(fb)' : ''} shortlist=${shortlistCount} abertas=${openTotal}/${cfg.maxOpenPositions} enviadas=${sentNow} | vetos=[${vetoStr}]`
    );
  }

  if (stateDirty || CYCLE_COUNTER === 1 || CYCLE_COUNTER % 6 === 0) {
    for (const cSym of closedSymsThisCycle) {
      await fbReq(`telegram_cloud_state/watching/${cSym}`, 'DELETE');
    }

    const [freshWatchOnFb, freshHistOnFb] = await Promise.all([
      fbReq('telegram_cloud_state/watching', 'GET'),
      fbReq('telegram_cloud_state/history', 'GET')
    ]);

    const mergedWatching = {};
    if (freshWatchOnFb && typeof freshWatchOnFb === 'object') {
      for (const [k, fbW] of Object.entries(freshWatchOnFb)) {
        if (!closedSymsThisCycle.includes(k) && !tgState.watching[k]) {
          mergedWatching[k] = fbW;
        }
      }
    }
    for (const [k, v] of Object.entries(tgState.watching)) {
      const existedAtStart = Boolean(savedState?.watching?.[k]);
      const stillOnFb = Boolean(freshWatchOnFb && freshWatchOnFb[k]);
      if (existedAtStart && !stillOnFb) continue;
      mergedWatching[k] = v;
    }

    const histMap = new Map();
    for (const h of tgState.history) {
      if (h?.id) histMap.set(h.id, h);
    }
    if (Array.isArray(freshHistOnFb)) {
      for (const h of freshHistOnFb) {
        if (h?.id && !histMap.has(h.id)) histMap.set(h.id, h);
      }
    }
    const mergedHistory = Array.from(histMap.values())
      .sort((a, b) => (Number(b.closedAt) || 0) - (Number(a.closedAt) || 0))
      .slice(0, MAX_HISTORY_KEEP);

    const patchBody = {
      engineVersion: CACHED_ENGINE_INFO.version,
      notifierVersion: '3.3.0',
      totalSent: tgState.totalSent || 0,
      cooldownBySym: tgState.cooldownBySym,
      watching: mergedWatching,
      history: mergedHistory,
      mlModel: tgState.mlModel,
      activeConfig: {
        sideMode: cfg.sideMode,
        btcSemaphoreEnabled: cfg.btcSemaphoreEnabled,
        mtfEnabled: cfg.mtfEnabled,
        macroTf: cfg.macroTf,
        entryTf: cfg.entryTf,
        manageTf: cfg.manageTf,
        requireMacroCause: cfg.requireMacroCause,
        requireOosPositive: cfg.requireOosPositive,
        maxStopPct: cfg.maxStopPct,
        partialTakePct: cfg.partialTakePct,
        partialTriggerRoePct: cfg.partialTriggerRoePct,
        minOiTrend: cfg.minOiTrend,
        autoTightenVacuum: cfg.autoTightenVacuum,
        mlEnabled: cfg.mlEnabled,
        mlMinProb: cfg.mlMinProb
      },
      lastCycleDiag: {
        cycle: CYCLE_COUNTER,
        btcSemaphore: btcSem,
        top3Count,
        fallbackUsed,
        shortlistCount,
        sentNow,
        vetos: cycleVetos.slice(0, 8),
        ts: Date.now()
      },
      updatedAt: Date.now()
    };

    await fbReq('telegram_cloud_state', 'PATCH', patchBody);
  }

  return { ok: true, engine: CACHED_ENGINE_INFO.version, mode: cfg.sideMode, btc: btcSem.code, openTotal, sentNow, shortlistCount, vetos: cycleVetos };
}

async function startDaemon() {
  if (!TELEGRAM_BOT_TOKEN) {
    log('OFF', 'TELEGRAM_BOT_TOKEN ausente; daemon encerrado.');
    return;
  }
  loadRealEncryptosEngine();
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  log('START', `Vigília MTF 4-Camadas + Semáforo BTC p/ Alts v3.3.0 conectada à Engine Real v${CACHED_ENGINE_INFO.version} (ciclo ${POLL_SEC}s · ${ENV_DEFAULTS.macroTf}→${ENV_DEFAULTS.entryTf}→${ENV_DEFAULTS.manageTf}).`);

  while (Date.now() < deadline) {
    await runCloudAlertCycle().catch((err) => log('WARN', err?.message || 'erro no ciclo'));
    await sleep(POLL_SEC * 1000);
  }
  log('END', 'Turno do notificador Telegram v3.3.0 concluído.');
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
  evaluateBtcAltcoinSemaphore,
  buildCompactEassetsPoint,
  compactTapePreservingLandmarks,
  appendEassetsTapeSample,
  summarizeEassetsTape,
  buildCanonicalVec16AtEntry,
  updateLiveBrain16DOnline,
  evaluateMacroLayer1,
  evaluateCoinWithRealEngine,
  evaluateKillzoneExit4Signals,
  mergeRuntimeConfig,
  trainMlFromClosedTrade,
  runCloudAlertCycle,
  startDaemon
};
/**
 * ENCRYPTOS CLOUD TOP 3 TELEGRAM NOTIFIER & ONLINE ML — cloud-worker/telegram-top3-notifier.js (v2.1.0)
 * Node.js 20 Puro (Zero Dependências Externas) • 24/7 Sidecar Daemon
 * - Modo Reversões & Surf de Ondas Longas: realiza 25% UMA ÚNICA VEZ ao subir bem (+20% ROE padrão)
 *   e trava os 75% restantes no 0x0 real pós-0,15% (sem stop escada sufocando o surf!)
 * - Escolha completa na nuvem: LONG_ONLY | SHORT_ONLY | BOTH (Env ou Firebase Hot-Reload)
 * - Teto de Stop Loss configurável (padrão 3.0%) + Janela de Surf até 24h + Alerta de Vácuo
 * - Histórico persistente em /encryptos_v5/telegram_cloud_state/history + ML Online (erros e acertos)
 */
'use strict';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
let TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();

const SITE_BASE_URL = String(
  process.env.ENCRYPTOS_SITE_URL || 'https://odougstz-web.github.io/encryptos-quant-v5'
).trim().replace(/\/+$/, '');

const POLL_SEC = Math.max(12, Number(process.env.TG_POLL_SEC || 20));
const MAX_RUN_MINUTES = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 236));
const ROUNDTRIP_COST = 0.0015; // 0.10% Taker ida/volta + 0.05% slippage

const ENV_DEFAULTS = {
  sideMode: String(process.env.TG_SIDE_MODE || 'BOTH').toUpperCase(), // LONG_ONLY | SHORT_ONLY | BOTH
  enableReversals: String(process.env.TG_ENABLE_REVERSALS || 'true').toLowerCase() !== 'false',
  minScoreLong: Number(process.env.TG_MIN_SCORE_LONG || process.env.TG_MIN_SCORE || 72),
  minScoreShort: Number(process.env.TG_MIN_SCORE_SHORT || 78),
  minOiTrend: Number(process.env.TG_MIN_OI_TREND || 5.5),
  minTpsRatio: Number(process.env.TG_MIN_TPS_RATIO || 1.15),
  minRangeLevel: Number(process.env.TG_MIN_RANGE_LEVEL || 0),
  maxStopPct: Math.max(0.8, Math.min(9.5, Number(process.env.TG_MAX_STOP_PCT || 3.0))),
  minStopPct: Math.max(0.4, Math.min(3.0, Number(process.env.TG_MIN_STOP_PCT || 1.0))),
  leverage: Math.max(1, Math.min(50, Number(process.env.TG_PRESET_LEVERAGE || 10))),
  // Regra de Surf de Ondas: realiza 25% UMA vez ao subir bem (+20% ROE = +2% preço em 10x) e trava 75% no 0x0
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
  'AntiTrap_Pavio',
  'Regime_BTC'
];

/* =========================================================================
   1. UTILITÁRIOS PUROS (LOG, ESCAPE, FIREBASE REST & TELEGRAM API)
   ========================================================================= */
function log(tag, msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] [TG-CLOUD:${tag}] ${msg}`);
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
  }
  const sm = String(merged.sideMode || 'BOTH').toUpperCase();
  merged.sideMode = ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(sm) ? sm : 'BOTH';
  merged.maxStopPct = clamp(merged.maxStopPct, 0.8, 9.5);
  merged.minStopPct = clamp(merged.minStopPct, 0.4, merged.maxStopPct);
  merged.leverage = clamp(merged.leverage, 1, 50);
  merged.partialTakePct = clamp(merged.partialTakePct, 10, 50);
  merged.partialTriggerRoePct = clamp(merged.partialTriggerRoePct, 5, 100);
  merged.maxHoldHours = clamp(merged.maxHoldHours, 4, 72);
  merged.cooldownSec = Math.max(900, Number(merged.cooldownMin || 60) * 60);
  return merged;
}

async function fbReq(path, method = 'GET', bodyObj = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const clean = String(path || '').replace(/^\/+/, '');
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
   2. MACHINE LEARNING ONLINE SIMPLES E REAL (APRENDE COM ERROS E ACERTOS)
   ========================================================================= */
function createDefaultSideModel() {
  return {
    samples: 0,
    wins: 0,
    megaWins: 0,
    losses: 0,
    breakevens: 0,
    lossStreak: 0,
    totalRoePct: 0,
    bias: 0.15,
    // Pesos causais [OI, LSR, Range, TPS, EXP_BTC, RSI/Reversão, Pavio, BTC]
    weights: [0.55, 0.35, 0.40, 0.45, 0.45, 0.30, 0.35, 0.25],
    updatedAt: 0
  };
}

function ensureMlModel(raw) {
  const m = (raw && typeof raw === 'object') ? raw : {};
  const normalizeSide = (s) => {
    const base = createDefaultSideModel();
    const out = Object.assign(base, s && typeof s === 'object' ? s : {});
    if (!Array.isArray(out.weights) || out.weights.length !== FEATURE_NAMES.length) {
      out.weights = base.weights.slice();
    }
    return out;
  };
  return {
    version: '2.1.0',
    featureNames: FEATURE_NAMES,
    long: normalizeSide(m.long),
    short: normalizeSide(m.short),
    symbolMemory: (m.symbolMemory && typeof m.symbolMemory === 'object') ? m.symbolMemory : {}
  };
}

function buildFeatureVec8(cand, struct, btcCtx) {
  const isLong = cand.side === 'LONG';
  const fOi = isLong
    ? clamp((cand.oi5 - 2.0) / 18.0, -1, 1)
    : clamp((-cand.oi5 - 1.0) / 14.0, -1, 1);

  const fLsr = isLong
    ? clamp((-cand.lsr5 / 4.0) + (cand.lsrVal < 1.5 ? 0.25 : -0.25), -1, 1)
    : clamp(((cand.lsrVal - 1.85) * 1.4) + (cand.lsr5 > 0 ? 0.25 : -0.15), -1, 1);

  const fRange = clamp((cand.rangeMax - 2.0) / 3.0, -0.5, 1);
  const fTps = clamp((cand.tpsRatio - 1.0) / 0.9, -0.5, 1);
  const fExpBtc = isLong
    ? clamp((cand.eb5 + cand.eb15) / 8.0, -1, 1)
    : clamp(-(cand.eb5 + cand.eb15) / 8.0, -1, 1);

  // Valoriza RSI saudável ou zona de reversão (fundo 32-50 no LONG / topo 55-76 no SHORT)
  const fRsi = isLong
    ? (cand.isReversal ? clamp((52 - cand.rsi5) / 20.0, -0.5, 1) : clamp(1.0 - Math.abs(cand.rsi5 - 56) / 18.0, -1, 1))
    : (cand.isReversal ? clamp((cand.rsi5 - 48) / 24.0, -0.5, 1) : clamp(1.0 - Math.abs(cand.rsi5 - 46) / 18.0, -1, 1));

  const wickBad = isLong ? (struct?.upperWickRatio ?? 0.2) : (struct?.lowerWickRatio ?? 0.2);
  const wickGood = isLong ? (struct?.lowerWickRatio ?? 0.1) : (struct?.upperWickRatio ?? 0.1);
  const fWick = clamp(((0.35 - wickBad) / 0.35) + (wickGood >= 0.30 ? 0.25 : 0), -1, 1);

  const fBtc = isLong
    ? (btcCtx.favorsLong ? 0.6 : -0.6)
    : (btcCtx.favorsShort ? 0.6 : -0.6);

  return [fOi, fLsr, fRange, fTps, fExpBtc, fRsi, fWick, fBtc].map((x) => Number(x.toFixed(3)));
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

  const prob = 1 / (1 + Math.exp(-clamp(z, -6, 6)));
  return Math.round(prob * 100);
}

function trainMlFromClosedTrade(mlModel, tradeRec) {
  if (!mlModel || !tradeRec || !Array.isArray(tradeRec.vec8) || tradeRec.vec8.length !== FEATURE_NAMES.length) {
    return null;
  }
  const sideKey = tradeRec.side === 'SHORT' ? 'short' : 'long';
  const bucket = mlModel[sideKey];
  const roe = Number(tradeRec.roePct) || 0;
  const mfe = Number(tradeRec.mfePct) || 0;

  let outcome = 'BE_SCRATCH';
  let y = null;
  let lr = 0.08;

  if (roe >= 25 || mfe >= 5.0) {
    outcome = 'MEGA_WIN';
    y = 1.0;
    lr = 0.14;
    bucket.wins += 1;
    bucket.megaWins += 1;
    bucket.lossStreak = 0;
  } else if (roe >= 3.0) {
    // Inclui trades que realizaram 25% na subida e os 75% voltaram no 0x0 deixando lucro líquido
    outcome = 'WIN';
    y = 1.0;
    lr = 0.09;
    bucket.wins += 1;
    bucket.lossStreak = 0;
  } else if (roe <= -3.5) {
    outcome = 'LOSS_TRAP';
    y = 0.0;
    lr = 0.12;
    bucket.losses += 1;
    bucket.lossStreak = (bucket.lossStreak || 0) + 1;
  } else {
    outcome = 'BE_SCRATCH';
    bucket.breakevens += 1;
  }

  bucket.totalRoePct = Number(((bucket.totalRoePct || 0) + roe).toFixed(2));
  bucket.updatedAt = Date.now();

  if (y !== null) {
    let z = Number(bucket.bias) || 0;
    for (let i = 0; i < FEATURE_NAMES.length; i++) {
      z += tradeRec.vec8[i] * bucket.weights[i];
    }
    const pred = 1 / (1 + Math.exp(-clamp(z, -6, 6)));
    const err = y - pred;
    bucket.bias = Number(clamp(bucket.bias + lr * err * 0.5, -1.5, 1.5).toFixed(4));

    for (let i = 0; i < FEATURE_NAMES.length; i++) {
      const nextW = bucket.weights[i] + lr * err * tradeRec.vec8[i] - 0.008 * (bucket.weights[i] - 0.35);
      bucket.weights[i] = Number(clamp(nextW, -0.5, 2.2).toFixed(4));
    }
    bucket.samples += 1;

    const sym = tradeRec.symbol;
    const prevMem = mlModel.symbolMemory[sym] || { wins: 0, losses: 0, lastTs: 0 };
    if (y === 1.0) prevMem.wins += 1;
    else prevMem.losses += 1;
    prevMem.lastTs = Date.now();
    mlModel.symbolMemory[sym] = prevMem;
  }

  const memKeys = Object.keys(mlModel.symbolMemory);
  if (memKeys.length > 80) {
    memKeys.sort((a, b) => (mlModel.symbolMemory[a].lastTs || 0) - (mlModel.symbolMemory[b].lastTs || 0));
    memKeys.slice(0, memKeys.length - 80).forEach((k) => delete mlModel.symbolMemory[k]);
  }

  return outcome;
}

/* =========================================================================
   3. CANDLES 15M SEM BLOQUEIO HTTP 451 (BINANCE VISION + FALLBACK OKX)
   ========================================================================= */
async function fetch15mStructure(symbol, fallbackPrice) {
  const sym = String(symbol || '').toUpperCase();
  let highs = [];
  let lows = [];
  let closes = [];

  try {
    const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=15m&limit=32`, {
      signal: AbortSignal.timeout(6500)
    });
    if (r.ok) {
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 10) {
        highs = arr.map((k) => parseFloat(k[2]));
        lows = arr.map((k) => parseFloat(k[3]));
        closes = arr.map((k) => parseFloat(k[4]));
      }
    }
  } catch (_) {}

  if (closes.length < 10) {
    try {
      const base = sym.replace(/USDT$/, '');
      const r = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${base}-USDT-SWAP&bar=15m&limit=32`, {
        signal: AbortSignal.timeout(6500)
      });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length >= 10) {
          const rev = d.data.slice().reverse();
          highs = rev.map((k) => parseFloat(k[2]));
          lows = rev.map((k) => parseFloat(k[3]));
          closes = rev.map((k) => parseFloat(k[4]));
        }
      }
    } catch (_) {}
  }

  const px = Number(fallbackPrice) || (closes.length ? closes[closes.length - 1] : 0);
  if (closes.length < 10 || px <= 0) {
    return { atrPct: 1.25, upperWickRatio: 0.2, lowerWickRatio: 0.2 };
  }

  let trSum = 0;
  let cnt = 0;
  for (let i = 1; i < closes.length; i++) {
    const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
    if (Number.isFinite(tr)) { trSum += tr; cnt++; }
  }
  const atr = cnt > 0 ? trSum / cnt : px * 0.0125;
  const atrPct = clamp((atr / px) * 100, 0.35, 8.0);
  const last = closes.length - 1;
  const rng = Math.max(1e-9, highs[last] - lows[last]);
  const upperWickRatio = (highs[last] - closes[last]) / rng;
  const lowerWickRatio = (closes[last] - lows[last]) / rng;

  return { atrPct, upperWickRatio, lowerWickRatio };
}

/* =========================================================================
   4. FILTRO MESTRE BTC + 6 PILARES & REVERSÕES (SPRING / UTAD)
   ========================================================================= */
function evaluateBtcContext(btcObj) {
  if (!btcObj || typeof btcObj !== 'object') {
    return { label: 'NEUTRO', favorsLong: true, favorsShort: true, exp5: 0, exp15: 0 };
  }
  const exp5 = numScalar(btcObj['exp:5m'] ?? btcObj.exp, 0);
  const exp15 = numScalar(btcObj['exp:15m'], exp5);
  const oi5 = numScalar(btcObj['oi_trend:5m'] ?? btcObj.oi_trend, 0);
  const rsi5 = numScalar(btcObj['rsi:5m'] ?? btcObj.rsi, 50);
  const r4h = numScalar(btcObj['range_level:4h'], 0);

  const sharpFlush = exp5 < -2.5 && rsi5 < 34;
  const favorsLong = !sharpFlush || r4h >= 3;
  const favorsShort = exp15 < 1.5 || rsi5 >= 68;
  const label = sharpFlush ? '⚠️ FLUSH INTRADAY' : (exp15 >= 0 && oi5 >= 0 ? '🟢 FAVORÁVEL' : '🟡 CAUTELA');
  return { label, favorsLong, favorsShort, exp5, exp15 };
}

function scoreCoin6Pillars(sym, c, btcCtx, top3Meta, cfg, mlModel) {
  if (!c || typeof c !== 'object' || sym === 'BTCUSDT') return null;
  const price = numScalar(c.price, 0);
  if (!Number.isFinite(price) || price <= 0) return null;

  const exp1 = numScalar(c['exp:1m'], 0);
  const exp5 = numScalar(c['exp:5m'] ?? c.exp, 0);
  const exp15 = numScalar(c['exp:15m'], exp5);
  const eb1 = numScalar(c['exp_btc:1m'], exp1 - (btcCtx.exp5 || 0));
  const eb5 = numScalar(c['exp_btc:5m'] ?? c.exp_btc, exp5 - (btcCtx.exp5 || 0));
  const eb15 = numScalar(c['exp_btc:15m'], exp15 - (btcCtx.exp15 || 0));
  const eb1h = numScalar(c['exp_btc:1h'], eb15);

  const oi5 = numScalar(c['oi_trend:5m'] ?? c.oi_trend, 0);
  const lsrVal = numScalar(c['lsr:5m'] ?? c.lsr, 1.0);
  const lsr5 = numScalar(c['lsr_trend:5m'] ?? c.lsr_trend, 0);

  const tps1 = numScalar(c['trades_second:1m'] ?? c.trades_second, 0);
  const tps5 = numScalar(c['trades_second:5m'], 0);
  const tps30 = numScalar(c['trades_second:30m'], 0);
  const basalTps = Math.max(0.5, tps30 > 0 ? tps30 : (tps5 > 0 ? tps5 : tps1));
  const tpsRatio = tps1 > 0 ? (tps1 / basalTps) : 1.0;
  const trdLvl1 = numScalar(c['trades_level:1m'] ?? c['trades_level:5m'], 0);

  const rangeMax = Math.max(
    numScalar(c['range_level:5m'], 0),
    numScalar(c['range_level:15m'], 0),
    numScalar(c['range_level:1h'], 0),
    numScalar(c['range_level:4h'], 0)
  );
  if (cfg.minRangeLevel > 0 && rangeMax < cfg.minRangeLevel) return null;

  const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 52);
  const ema1 = numScalar(c['ema_trend:1m'] ?? c['ema_trend:5m'], 0);

  const allowLong = cfg.sideMode === 'LONG_ONLY' || cfg.sideMode === 'BOTH';
  const allowShort = cfg.sideMode === 'SHORT_ONLY' || cfg.sideMode === 'BOTH';

  // 1. LONG por Ignição de Caixa OU Reversão de Fundo (Short -> Long / Spring)
  const longReversal = allowLong && cfg.enableReversals && (
    rsi5 >= 28 && rsi5 <= 52 &&
    exp1 > 0 && eb1 > 0 &&
    oi5 >= Math.max(2.5, cfg.minOiTrend * 0.65) &&
    lsr5 < 0 &&
    (tpsRatio >= cfg.minTpsRatio || trdLvl1 >= 1)
  );

  const longIgnition = allowLong && (
    oi5 >= cfg.minOiTrend &&
    rsi5 <= 73 && rsi5 >= 38 &&
    !(lsrVal >= 2.15 && lsr5 > 0) &&
    (eb5 > 0 || eb15 > 0) &&
    (btcCtx.favorsLong || (eb5 > 1.5 && eb15 > 1.5)) &&
    (tpsRatio >= cfg.minTpsRatio || trdLvl1 >= 1)
  );

  // 2. SHORT por Long Flush OU Reversão de Topo (Long -> Short / UTAD)
  const shortReversal = allowShort && cfg.enableReversals && (
    rsi5 >= 62 && rsi5 <= 84 &&
    exp1 < 0 && eb1 < 0 &&
    lsrVal >= 1.75 &&
    oi5 <= -1.0 &&
    (tpsRatio >= cfg.minTpsRatio || trdLvl1 >= 1)
  );

  const shortFlush = allowShort && (
    lsrVal >= 1.85 &&
    oi5 <= -2.5 &&
    eb5 < -0.8 && eb15 < 0 &&
    exp5 < -0.3 &&
    rsi5 >= 30 && rsi5 <= 64 &&
    btcCtx.favorsShort &&
    (tpsRatio >= cfg.minTpsRatio || trdLvl1 >= 1)
  );

  let side = null;
  let isReversal = false;
  let setupTag = '';
  if (longReversal) { side = 'LONG'; isReversal = true; setupTag = '🔄 Reversão Spring (Fundo)'; }
  else if (longIgnition) { side = 'LONG'; setupTag = '🚀 Ignição 6 Pilares'; }
  else if (shortReversal) { side = 'SHORT'; isReversal = true; setupTag = '🔄 Reversão UTAD (Topo)'; }
  else if (shortFlush) { side = 'SHORT'; setupTag = '📉 Long Flush'; }
  else return null;

  let pillars = 0;
  let score = 0;
  if (side === 'LONG') {
    if ((eb5 > 0 && exp5 > 0) || (isReversal && eb1 > 0 && exp1 > 0)) { pillars++; score += Math.min(20, 11 + Math.max(eb5, eb1) * 1.4); }
    if (oi5 >= Math.max(2.5, cfg.minOiTrend * 0.65)) { pillars++; score += Math.min(24, 12 + oi5 * 0.45); }
    if (lsr5 < 0) { pillars++; score += Math.min(16, 10 + Math.abs(lsr5) * 1.5); }
    else if (lsrVal < 1.65) { score += 6; }
    if (tpsRatio >= cfg.minTpsRatio || trdLvl1 >= 1) { pillars++; score += Math.min(18, 9 + (tpsRatio - 1) * 10 + trdLvl1 * 2); }
    if (rangeMax >= 3 || isReversal) { pillars++; score += rangeMax >= 4 ? 14 : 11; }
    if ((rsi5 >= 30 && rsi5 <= 70) && (ema1 >= 0 || isReversal)) { pillars++; score += 10; }
  } else {
    pillars = 5;
    score = 72 + Math.min(22, Math.abs(oi5) * 0.9 + Math.max(0, lsrVal - 1.75) * 12 + (tpsRatio - 1) * 8 + (isReversal ? 4 : 0));
  }

  const sideBucket = side === 'SHORT' ? mlModel.short : mlModel.long;
  let reqScore = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;
  if (cfg.mlAutoTightenLosingSide && sideBucket.lossStreak >= 2) {
    reqScore += Math.min(12, sideBucket.lossStreak * 4);
  }

  const finalScore = Math.round(clamp(score, 0, 99));
  if (finalScore < reqScore || pillars < 4) return null;

  return {
    symbol: sym, side, isReversal, setupTag, price, score: finalScore, pillars,
    rankTop3: top3Meta?.rk || null, rangeMax,
    oi5, lsrVal, lsr5, tps1, tpsRatio, eb5, eb15, eb1h, rsi5
  };
}

function buildTacticalPlan(cand, struct, cfg) {
  const px = cand.price;
  const margin100Pct = 98.5 / cfg.leverage;
  const rawAtrStop = struct.atrPct * 1.4;
  const stopDistPct = Math.min(cfg.maxStopPct, margin100Pct, Math.max(cfg.minStopPct, rawAtrStop));
  const rDist = px * (stopDistPct / 100);

  // Alvo único da parcial de 25% + trava 0x0 (ex.: +20% ROE em 10x = +2.15% preço pós-custos)
  const partialMovePct = (cfg.partialTriggerRoePct / cfg.leverage) + (ROUNDTRIP_COST * 100);
  const stop = cand.side === 'LONG' ? px - rDist : px + rDist;
  const partialPrice = cand.side === 'LONG' ? px * (1 + partialMovePct / 100) : px * (1 - partialMovePct / 100);
  const surfTarget = cand.side === 'LONG' ? px + rDist * 5.0 : px - rDist * 5.0;

  return { entry: px, stop, liq1: partialPrice, target: surfTarget, stopDistPct, partialMovePct };
}

/* =========================================================================
   5. GESTÃO DE SURF (1 ÚNICA PARCIAL DE 25% + 75% LIVRE NO 0x0 & TREINO ML)
   ========================================================================= */
function calcCombinedRoe(w, exitPx, cfg) {
  const lev = Number(w.leverage || cfg.leverage);
  const rawRemPct = w.side === 'SHORT'
    ? ((w.entry - exitPx) / w.entry) * 100
    : ((exitPx - w.entry) / w.entry) * 100;
  const netRemPct = rawRemPct - (ROUNDTRIP_COST * 100);
  const remRoePct = netRemPct * lev;

  const remWeight = Number.isFinite(Number(w.remWeight)) ? Number(w.remWeight) : 1.0;
  const realizedRoePct = Number(w.realizedRoePct || 0);
  const totalRoePct = realizedRoePct + (remWeight * remRoePct);
  const totalNetPct = totalRoePct / Math.max(1, lev);
  return { totalRoePct, totalNetPct, remRoePct, rawRemPct };
}

function recordClosedAndLearn(sym, w, exitPx, reason, cfg, tgState) {
  const res = calcCombinedRoe(w, exitPx, cfg);
  const rec = {
    id: `TG_${sym}_${w.openedSec || Date.now()}`,
    symbol: sym,
    side: w.side,
    setupTag: w.setupTag || '6 Pilares',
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

  const outcome = trainMlFromClosedTrade(tgState.mlModel, rec);
  rec.mlOutcome = outcome || 'N/A';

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

    const rawPct = w.side === 'SHORT'
      ? ((w.entry - px) / w.entry) * 100
      : ((px - w.entry) / w.entry) * 100;
    const netPct = rawPct - (ROUNDTRIP_COST * 100);
    const currentLegRoePct = netPct * lev;

    if (rawPct > (w.mfePct || 0)) { w.mfePct = Number(rawPct.toFixed(2)); changed = true; }
    if (rawPct < (w.maePct || 0)) { w.maePct = Number(rawPct.toFixed(2)); changed = true; }

    // 1. Checa Stop Inicial ou Stop no 0x0 (após parcial de 25%, voltar no 0x0 ainda dá lucro líquido!)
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

    // 2. ÚNICA TRAVA DO SURF: ao subir bem (+20% ROE padrão), realiza 25% e crava os 75% livres no 0x0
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
          `💵 Lucro garantido no bolso: <b>+${lockedProfitRoe.toFixed(1)}% ROE</b> (mesmo se voltar no 0x0)`,
          `🌊 <b>${Math.round(w.remWeight * 100)}% do lote livre</b> para surfar a reversão sem enforcar • Stop: <code>$${fmtPrice(w.stop)}</code>`
        ].join('\n'));
      }
    }

    // 3. Alerta de Vácuo de Liquidez / Reversão de Fluxo (apenas avisa sem cortar seu surf, salvo se ativar autoTightenVacuum)
    if (w.partialTaken && !w.vacWarned && rawPct >= 3.0 && c) {
      const rsi5 = numScalar(c['rsi:5m'] ?? c.rsi, 50);
      const oi5 = numScalar(c['oi_trend:5m'] ?? c.oi_trend, 1);
      const lsr5 = numScalar(c['lsr_trend:5m'] ?? c.lsr_trend, 0);
      const vacLong = w.side === 'LONG' && rsi5 >= 76 && oi5 <= 0 && lsr5 > 0;
      const vacShort = w.side === 'SHORT' && rsi5 <= 24 && oi5 <= 0 && lsr5 < 0;
      if (vacLong || vacShort) {
        w.vacWarned = true;
        if (cfg.autoTightenVacuum) {
          const lockPx = w.side === 'LONG' ? w.entry + (px - w.entry) * 0.65 : w.entry - (w.entry - px) * 0.65;
          if ((w.side === 'LONG' && lockPx > w.stop) || (w.side === 'SHORT' && lockPx < w.stop)) w.stop = lockPx;
        }
        changed = true;
        if (cfg.notifyVacuum) {
          const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(sym)}&tf=15m`;
          await sendTelegramHtml([
            `⚠️ <b>ALERTA DE VÁCUO / EXAUSTÃO NA ONDA — ${esc(sym)}</b>`,
            `📊 Perna restante em <b>${fmtSigned(currentLegRoePct, 1, '% ROE')}</b> • RSI 5m: <b>${rsi5.toFixed(1)}</b> • OI parou (<b>${oi5.toFixed(2)}</b>)`,
            `🌊 Stop segue em <code>$${fmtPrice(w.stop)}</code> (${cfg.autoTightenVacuum ? 'apertado' : 'livre no 0x0 p/ você decidir'}) • <a href="${chartUrl}">Ver Gráfico</a>`
          ].join('\n'));
        }
      }
    }
  }
  return changed;
}

/* =========================================================================
   6. CICLO PRINCIPAL (HOT-RELOAD CONFIG + ML ONLINE + DISPARO TOP 3)
   ========================================================================= */
async function runCloudAlertCycle() {
  if (!TELEGRAM_BOT_TOKEN) return { ok: false, reason: 'no-token' };

  const [stdPack, top3Pack, savedState, cloudCfg] = await Promise.all([
    fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('telegram_cloud_state', 'GET'),
    fbReq('telegram_cloud_config', 'GET')
  ]);

  const stdCoins = stdPack?.coins || stdPack?.data;
  if (!stdCoins || typeof stdCoins !== 'object') return { ok: false, reason: 'no-coins' };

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

  const btcCtx = evaluateBtcContext(stdCoins.BTCUSDT);
  const top3Map = {};
  if (Array.isArray(top3Pack?.top3Now)) {
    top3Pack.top3Now.forEach((t) => { if (t?.s) top3Map[t.s] = t; });
  }

  const openVals = Object.values(tgState.watching);
  let openTotal = openVals.length;
  let openLong = openVals.filter((x) => x.side === 'LONG').length;
  let openShort = openVals.filter((x) => x.side === 'SHORT').length;

  const candidatePool = [];
  for (const [sym, coinObj] of Object.entries(stdCoins)) {
    if (tgState.watching[sym]) continue;
    const scored = scoreCoin6Pillars(sym, coinObj, btcCtx, top3Map[sym], cfg, tgState.mlModel);
    if (scored) candidatePool.push(scored);
  }

  candidatePool.sort((a, b) => {
    const aTop = a.rankTop3 ? 1 : 0;
    const bTop = b.rankTop3 ? 1 : 0;
    if (aTop !== bTop) return bTop - aTop;
    return b.score - a.score;
  });

  let sentNow = 0;
  for (const cand of candidatePool.slice(0, 6)) {
    if (openTotal >= cfg.maxOpenPositions) break;
    if (cand.side === 'LONG' && openLong >= cfg.maxOpenLong) continue;
    if (cand.side === 'SHORT' && openShort >= cfg.maxOpenShort) continue;

    const lastSent = Number(tgState.cooldownBySym[cand.symbol] || 0);
    if (nowSec - lastSent < cfg.cooldownSec) continue;

    const struct = await fetch15mStructure(cand.symbol, cand.price);
    if (cand.side === 'LONG' && struct.upperWickRatio > 0.42) continue;
    if (cand.side === 'SHORT' && struct.lowerWickRatio > 0.42) continue;

    const vec8 = buildFeatureVec8(cand, struct, btcCtx);
    const mlProb = predictMlProb(tgState.mlModel, cand.side, vec8, cand.symbol);
    const sideSamples = cand.side === 'SHORT' ? tgState.mlModel.short.samples : tgState.mlModel.long.samples;

    if (cfg.mlEnabled && sideSamples >= 3 && mlProb < cfg.mlMinProb) {
      log('ML-VETO', `🧠 ${cand.symbol} (${cand.side}) vetada pelo ML (${mlProb}% < ${cfg.mlMinProb}% | ${sideSamples}t).`);
      continue;
    }

    const plan = buildTacticalPlan(cand, struct, cfg);
    const chartUrl = `${SITE_BASE_URL}/chart.html?symbol=${encodeURIComponent(cand.symbol)}&tf=15m`;
    const badgeRank = cand.rankTop3 ? `🏆 TOP #${cand.rankTop3}` : '⚡ RADAR';
    const dirEmoji = cand.side === 'LONG' ? '🟢' : '🔴';

    const msg = [
      `${dirEmoji} <b>${badgeRank} — ${esc(cand.symbol)} (${cand.side} ${cfg.leverage}x)</b>`,
      `📐 ${esc(cand.setupTag)} • Score: <b>${cand.score}/100</b> • 🧠 ML (${sideSamples}t): <b>${mlProb}%</b>`,
      `📦 Range: <b>R${cand.rangeMax}</b> • ⚡ TPS: <b>${cand.tps1.toFixed(1)}/s (${cand.tpsRatio.toFixed(2)}x)</b>`,
      `💵 OI_Trend: <b>${fmtSigned(cand.oi5, 2)}</b> • LSR: <b>${cand.lsrVal.toFixed(2)} (${fmtSigned(cand.lsr5, 2)})</b>`,
      `🚀 EXP_BTC: <b>${fmtSigned(cand.eb5, 1)} / ${fmtSigned(cand.eb15, 1)} / ${fmtSigned(cand.eb1h, 1)}</b> • RSI: <b>${cand.rsi5.toFixed(1)}</b>`,
      `━━━━━━━━━━━━━━`,
      `🎯 Entrada: <code>$${fmtPrice(plan.entry)}</code> • 🛑 Stop (${plan.stopDistPct.toFixed(2)}%): <code>$${fmtPrice(plan.stop)}</code>`,
      `💰 Parcial ${cfg.partialTakePct}% + 0x0 (+${cfg.partialTriggerRoePct}% ROE): <code>$${fmtPrice(plan.liq1)}</code>`,
      `🌊 75% Livre p/ Surf: <code>$${fmtPrice(plan.target)}</code> • <a href="${chartUrl}">Abrir Gráfico</a>`
    ].join('\n');

    const sent = await sendTelegramHtml(msg);
    if (sent.ok) {
      sentNow++;
      openTotal++;
      if (cand.side === 'LONG') openLong++;
      else openShort++;

      tgState.totalSent = (tgState.totalSent || 0) + 1;
      tgState.cooldownBySym[cand.symbol] = nowSec;
      tgState.watching[cand.symbol] = {
        side: cand.side,
        setupTag: cand.setupTag,
        leverage: cfg.leverage,
        entry: plan.entry,
        stop: plan.stop,
        liq1: plan.liq1,
        partialTaken: false,
        realizedRoePct: 0,
        remWeight: 1.0,
        beLocked: false,
        vacWarned: false,
        mfePct: 0,
        maePct: 0,
        vec8,
        mlProb,
        openedSec: nowSec
      };
      stateDirty = true;
      log('ALERT-OK', `📲 ${cand.symbol} (${cand.side} · ${cand.setupTag} · Score ${cand.score} · ML ${mlProb}%)`);
    }
  }

  if (stateDirty) {
    tgState.activeConfig = {
      sideMode: cfg.sideMode,
      maxStopPct: cfg.maxStopPct,
      partialTakePct: cfg.partialTakePct,
      partialTriggerRoePct: cfg.partialTriggerRoePct,
      minOiTrend: cfg.minOiTrend,
      mlEnabled: cfg.mlEnabled,
      mlMinProb: cfg.mlMinProb
    };
    tgState.updatedAt = Date.now();
    await fbReq('telegram_cloud_state', 'PUT', tgState);
  }

  return { ok: true, mode: cfg.sideMode, openTotal, sentNow };
}

async function startDaemon() {
  if (!TELEGRAM_BOT_TOKEN) {
    log('OFF', 'TELEGRAM_BOT_TOKEN ausente; daemon encerrado.');
    return;
  }
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  log('START', `Vigília Surf & Reversões v2.1 + ML Online (Parcial ${ENV_DEFAULTS.partialTakePct}% em +${ENV_DEFAULTS.partialTriggerRoePct}% ROE ➔ 75% livre no 0x0).`);

  while (Date.now() < deadline) {
    await runCloudAlertCycle().catch((err) => log('WARN', err?.message || 'erro no ciclo'));
    await sleep(POLL_SEC * 1000);
  }
  log('END', 'Turno do notificador Telegram v2.1 concluído.');
}

if (require.main === module) {
  if (process.argv.includes('--once')) {
    runCloudAlertCycle().then((r) => { log('ONCE', JSON.stringify(r)); process.exit(0); });
  } else {
    startDaemon();
  }
}

module.exports = {
  mergeRuntimeConfig,
  buildFeatureVec8,
  predictMlProb,
  trainMlFromClosedTrade,
  calcCombinedRoe,
  runCloudAlertCycle,
  startDaemon
};

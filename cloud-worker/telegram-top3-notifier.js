/**
 * ENCRYPTOS QUANT v5 — BOT TELEGRAM 24/7 (CÉREBRO UNIFICADO v5.0.0 — PASSO 3)
 * Arquivo Oficial: cloud-worker/telegram-top3-notifier.js
 * Ambiente:        Node.js 20+ (Zero dependências externas npm • 100% Nativo)
 *
 * O que a v5.0.0 resolve definitivamente na Nuvem 24/7:
 *  1. MESMO CÉREBRO DO GRÁFICO E DO PAPER BOT (`js/strategy/super-motor-engine.js` v2.1.0):
 *     - Usa exatamente `SuperMotor.evaluateClosedCandleUnified(...)` na última vela 100% fechada
 *       (`candles[length - 2]`) + validação de preço ao vivo `0ms` pós-fechamento.
 *  2. FIM DOS 5 BLOQUEIOS SILENCIOSOS DA NUVEM:
 *     - Descompacta `standardized_latest` (tanto `coins` quanto `matrix500`) + IPC local `/tmp/eassets_live.json`
 *       e aplica fallback automático `oi_trend:4h * 0.22` quando `oi_trend:5m` vier `null`;
 *     - ZERO posições "zumbis": vigia 100% das posições abertas em `watching` buscando preço ao vivo e
 *       vela de `1m` direto na Binance USD-M (mesmo se a moeda sair do Top 35 do eAssets!);
 *     - Suporte nativo a moedas `Binance Alpha / Perp-Only` e prefixos `1000PEPE` / `1000000MOG`
 *       (`fapi.binance.com` -> `data-api.binance.vision` -> `OKX Swap`);
 *     - Trava imutável por `symbol + tf + closedCandleTime` + Reentrada rápida pós-`0x0` (15 min);
 *     - `require('./liquidity-24x7')` isolado em `try/catch` para nunca derrubar o processo em background.
 *  3. ESCADA DE 4 DEGRAUS PÓS-0,15% DE CUSTOS (FIM DAS DEVOLUÇÕES DE +60% ROE NO 0x0):
 *     - Degrau 1 (+1,50% Spot): realiza 25% + trava 0x0 real (+0,18% Spot) e avisa no Telegram;
 *     - Degrau 2 (+4,50% Spot): trava +1,60% Spot;
 *     - Degrau 3 (+6,50% Spot): realiza +15% + trava piso em +3,00% Spot e avisa no Telegram;
 *     - Degrau 4 (>= +14,0% Spot): 60% livre em Surf com Trailing ATR + aperto automático em Vácuo/UTAD.
 *  4. CONTROLE REMOTO BIDIRECIONAL COM A DESK (Hot-Reload a cada ciclo de 20s):
 *     - Obedece `telegram_cloud_config` (`paused`, `onlyBinanceAlpha`, `sideMode`, `engineTf`, `leverage`,
 *       `enabledBots`, `CLOSE_SYM`, `CLOSE_ALL`) e publica `telegram_cloud_state` + `desk_live_radar`.
 */
'use strict';

const fs = require('fs');
const path = require('path');

/* Carrega o Super Motor Unificado v2.1.0 diretamente da pasta js/strategy/ */
const SuperMotor = require(path.join(__dirname, '..', 'js', 'strategy', 'super-motor-engine.js'));

let Liquidity24x7 = null;
try {
  const liqPath = path.join(__dirname, 'liquidity-24x7.js');
  if (fs.existsSync(liqPath)) {
    Liquidity24x7 = require(liqPath);
  }
} catch (_) {
  Liquidity24x7 = null;
}

const NOTIFIER_VERSION = '5.0.0';
const POLL_SEC = Math.max(12, Number(process.env.TG_POLL_SEC) || 20);
const MAX_RUN_MINUTES = Math.max(10, Number(process.env.MAX_RUN_MINUTES) || 236);
const LOCAL_IPC_PATH = process.env.EASSETS_LOCAL_IPC_PATH || '/tmp/eassets_live.json';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const TELEGRAM_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TELEGRAM_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();

const SKIP_KEYS = {
  manifest: 1, schema: 1, source: 1, ts: 1, coincount: 1, format: 1,
  matrix: 1, coins: 1, data: 1, stagessummary: 1, stagescatalog: 1,
  sessionticks: 1, updatediso: 1, updatedat: 1, version: 1, ok: 1
};

const LEGACY_SPOT_MAJORS = {
  BTC: 1, ETH: 1, BNB: 1, SOL: 1, XRP: 1, ADA: 1, DOGE: 1, TRX: 1, AVAX: 1, LINK: 1,
  DOT: 1, POL: 1, LTC: 1, BCH: 1, UNI: 1, ATOM: 1, NEAR: 1, AAVE: 1, INJ: 1, SUI: 1, APT: 1, ARB: 1, OP: 1
};

const DEFAULT_CFG = {
  paused: false,
  botActive: true,
  enabled: true,
  onlyBinanceAlpha: false,
  sideMode: 'BOTH',
  engineTf: '15m',
  leverage: 12,
  riskBudgetRoePct: 10.5,
  minScoreLong: 68,
  minScoreShort: 70,
  minOiTrend: 0.30,
  maxPostCloseDriftPct: 1.55,
  maxOpenPositions: 6,
  cooldownMin: 45,
  beReentryCooldownMin: 15,
  shortlistSize: 10,
  verboseCycleLog: true,
  enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true }
};

let CYCLE_COUNTER = 0;
let LAST_CMD_ID = '';
const KLINE_CACHE = new Map();
const CANDLE_LOCKS = new Map();

let MARKET_CACHE = {
  prices: {},
  pricesTs: 0,
  funding: {},
  fundingTs: 0,
  perpOnlyMap: {},
  alphaSyncTs: 0
};

/* =========================================================================
 * 1. UTILITÁRIOS PUROS, LOG & HTTP COM TIMEOUT
 * ========================================================================= */
function log(tag, msg) {
  const iso = new Date().toISOString().slice(11, 19);
  console.log(`[TG-UNIFIED:${tag} ${iso}] ${msg}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function num(v, fb = 0) {
  if (v === null || v === undefined || v === '') return fb;
  if (Array.isArray(v)) {
    if (!v.length) return fb;
    const last = v[v.length - 1];
    const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
    return Number.isFinite(n) ? n : fb;
  }
  const p = parseFloat(v);
  return Number.isFinite(p) ? p : fb;
}

function clamp(v, lo, hi) {
  const n = Number(v);
  return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
}

function normSym(raw) {
  const s = String(raw || '').trim().toUpperCase()
    .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
    .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!s) return '';
  return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
}

function fmtPx(p) {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return '--';
  if (n >= 10000) return n.toFixed(1);
  if (n >= 100) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4);
  if (n >= 0.01) return n.toFixed(5);
  return n.toFixed(6);
}

async function fetchJsonWithTimeout(url, opts = {}, timeoutMs = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, Object.assign({}, opts, { signal: ctl.signal }));
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* =========================================================================
 * 2. FIREBASE RTDB + TELEGRAM SENDER
 * ========================================================================= */
function fbUrl(nodePath) {
  const clean = String(nodePath || '').replace(/^\/+/, '').replace(/\.json$/i, '');
  const auth = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  return `${FIREBASE_DB_URL}/encryptos_v5/${clean}.json${auth}`;
}

async function fbReq(nodePath, method = 'GET', body = undefined) {
  const opts = { method, headers: { Accept: 'application/json' } };
  if (body !== undefined && method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetchJsonWithTimeout(fbUrl(nodePath), opts, 9500);
}

async function sendTelegramMessage(htmlText) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return false;
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const res = await fetchJsonWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true
    })
  }, 9000);
  return Boolean(res && res.ok);
}

function mergeRuntimeConfig(cloudCfg) {
  const c = (cloudCfg && typeof cloudCfg === 'object') ? cloudCfg : {};
  const isPaused = c.paused === true || c.botActive === false || c.enabled === false;
  const sideRaw = String(c.sideMode || c.direction || DEFAULT_CFG.sideMode).toUpperCase();
  const sideMode = ['BOTH', 'LONG_ONLY', 'SHORT_ONLY'].includes(sideRaw) ? sideRaw : 'BOTH';
  const tfRaw = String(c.engineTf || DEFAULT_CFG.engineTf).toLowerCase();
  const engineTf = ['5m', '15m', '1h', '4h'].includes(tfRaw) ? tfRaw : '15m';

  return {
    paused: isPaused,
    onlyBinanceAlpha: Boolean(c.onlyBinanceAlpha),
    sideMode,
    engineTf,
    leverage: clamp(num(c.leverage, DEFAULT_CFG.leverage), 2, 20),
    riskBudgetRoePct: clamp(num(c.riskBudgetRoePct, DEFAULT_CFG.riskBudgetRoePct), 6, 16),
    minScoreLong: clamp(num(c.minScoreLong, DEFAULT_CFG.minScoreLong), 50, 95),
    minScoreShort: clamp(num(c.minScoreShort, DEFAULT_CFG.minScoreShort), 50, 95),
    minOiTrend: clamp(num(c.minOiTrend, DEFAULT_CFG.minOiTrend), 0.05, 5.0),
    maxPostCloseDriftPct: clamp(num(c.maxPostCloseDriftPct, DEFAULT_CFG.maxPostCloseDriftPct), 0.5, 3.0),
    maxOpenPositions: clamp(num(c.maxOpenPositions, DEFAULT_CFG.maxOpenPositions), 1, 12),
    cooldownMin: clamp(num(c.cooldownMin, DEFAULT_CFG.cooldownMin), 10, 240),
    beReentryCooldownMin: clamp(num(c.beReentryCooldownMin, DEFAULT_CFG.beReentryCooldownMin), 5, 60),
    shortlistSize: clamp(num(c.shortlistSize, DEFAULT_CFG.shortlistSize), 4, 16),
    verboseCycleLog: c.verboseCycleLog !== false,
    enabledBots: Object.assign({}, DEFAULT_CFG.enabledBots, c.enabledBots || {}),
    manualCommand: c.manualCommand || null
  };
}

/* =========================================================================
 * 3. DESCOMPACTADOR MATRIX500 + PREÇOS GLOBAIS BINANCE + KLINES RESILIENTES
 * ========================================================================= */
function unpackStandardizedSnapshot(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const out = {};
  const direct = (payload.coins && typeof payload.coins === 'object' && !Array.isArray(payload.coins))
    ? payload.coins
    : ((payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) ? payload.data : {});

  const mat = payload.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    mat.cols.forEach((col, i) => { idx[col] = i; });
    const g = (row, col, fb) => {
      const p = idx[col];
      if (p === undefined || p >= row.length) return fb;
      const v = Number(row[p]);
      return Number.isFinite(v) ? v : fb;
    };

    for (const rawKey of Object.keys(mat.rows)) {
      if (SKIP_KEYS[rawKey.toLowerCase()]) continue;
      const arr = mat.rows[rawKey];
      if (!Array.isArray(arr) || !arr.length) continue;
      const sym = normSym(rawKey);
      const px = MARKET_CACHE.prices[sym] || g(arr, 'p', 0);
      if (!sym || !(px > 0)) continue;

      const base = (direct[sym] && typeof direct[sym] === 'object') ? Object.assign({}, direct[sym]) : {};
      const oiTr4h = g(arr, 'oiTr4h', num(base['oi_trend:4h'], 0));
      let oiTr5 = g(arr, 'oiTr5', null);
      if (oiTr5 === null) {
        oiTr5 = base['oi_trend:5m'] != null ? num(base['oi_trend:5m'], 0) : Number((oiTr4h * 0.22).toFixed(2));
      }

      out[sym] = Object.assign(base, {
        price: px,
        'price_change:1D': g(arr, 'c1d', num(base['price_change:1D'], 0)),
        'oi:5m': g(arr, 'oi5', num(base['oi:5m'], 0)),
        'oi_trend:5m': oiTr5,
        'oi_trend:4h': oiTr4h,
        'lsr:5m': g(arr, 'lsr5', num(base['lsr:5m'], 1.25)),
        'lsr_trend:5m': g(arr, 'lsrTr5', num(base['lsr_trend:5m'], 0)),
        'trades_second:1m': g(arr, 'tps1', num(base['trades_second:1m'], 0)),
        'trades_second:30m': g(arr, 'tps30', num(base['trades_second:30m'], 1)),
        'exp:5m': g(arr, 'e5', num(base['exp:5m'], 0)),
        'exp:1h': g(arr, 'e1h', num(base['exp:1h'], 0)),
        'exp_btc:5m': g(arr, 'eb5', base['exp_btc:5m'] != null ? num(base['exp_btc:5m'], 0) : null),
        'exp_btc:1h': g(arr, 'eb1h', base['exp_btc:1h'] != null ? num(base['exp_btc:1h'], 0) : null),
        'ema_trend:5m': g(arr, 'em5', num(base['ema_trend:5m'], 0)),
        'rsi:5m': g(arr, 'rsi5', num(base['rsi:5m'], 52)),
        'range_level:5m': g(arr, 'rng5', num(base['range_level:5m'], 0)),
        'range_level:15m': g(arr, 'rng15', num(base['range_level:15m'], 0)),
        'range_level:1h': g(arr, 'rng1h', num(base['range_level:1h'], 0)),
        'range_level:4h': g(arr, 'rng4h', num(base['range_level:4h'], 0)),
        __stage: g(arr, 'stg', num(base.__stage, 0)),
        __tpsRatio: g(arr, 'tpsR', num(base.__tpsRatio, 1))
      });
    }
  }

  for (const k of Object.keys(direct)) {
    if (SKIP_KEYS[k.toLowerCase()]) continue;
    const sym = normSym(k);
    if (!sym || out[sym]) continue;
    const obj = direct[k];
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    const px = MARKET_CACHE.prices[sym] || num(obj.price != null ? obj.price : obj['price:1m'], 0);
    if (!(px > 0)) continue;
    const copy = Object.assign({}, obj, { price: px });
    if (copy['oi_trend:5m'] == null && copy['oi_trend:4h'] != null) {
      copy['oi_trend:5m'] = Number((num(copy['oi_trend:4h'], 0) * 0.22).toFixed(2));
    }
    out[sym] = copy;
  }

  const btc = out.BTCUSDT || {};
  const btcExp5 = num(btc['exp:5m'], 0);
  const btcExp1h = num(btc['exp:1h'], btcExp5);
  for (const sym of Object.keys(out)) {
    const c = out[sym];
    if (c['exp_btc:5m'] == null) c['exp_btc:5m'] = sym === 'BTCUSDT' ? 0 : Number((num(c['exp:5m'], 0) - btcExp5).toFixed(2));
    if (c['exp_btc:1h'] == null) c['exp_btc:1h'] = sym === 'BTCUSDT' ? 0 : Number((num(c['exp:1h'], c['exp:5m']) - btcExp1h).toFixed(2));
  }

  return out;
}

async function readLatestCoinsSnapshot() {
  /* Prioridade 1: IPC Local em /tmp/eassets_live.json (0ms quando roda no mesmo runner do collector.js!) */
  try {
    if (fs.existsSync(LOCAL_IPC_PATH)) {
      const stat = fs.statSync(LOCAL_IPC_PATH);
      if (Date.now() - stat.mtimeMs < 90000) {
        const raw = JSON.parse(fs.readFileSync(LOCAL_IPC_PATH, 'utf8'));
        const coins = unpackStandardizedSnapshot(raw);
        if (Object.keys(coins).length >= 5) return coins;
      }
    }
  } catch (_) {}

  /* Prioridade 2: Firebase standardized_latest */
  const remote = await fbReq('standardized_latest');
  return unpackStandardizedSnapshot(remote);
}

async function refreshGlobalMarketCaches() {
  const now = Date.now();

  /* 1. Preços ao vivo de TODOS os futuros USD-M (elimina posições zumbis fora do Top 35!) */
  if (now - MARKET_CACHE.pricesTs >= 12000) {
    const arr = await fetchJsonWithTimeout('https://fapi.binance.com/fapi/v1/ticker/price', {}, 6000);
    if (Array.isArray(arr) && arr.length > 50) {
      const mp = {};
      for (const it of arr) {
        const px = parseFloat(it && it.price);
        if (it && it.symbol && px > 0) mp[it.symbol] = px;
      }
      MARKET_CACHE.prices = mp;
      MARKET_CACHE.pricesTs = now;
    }
  }

  /* 2. Funding Rates de todos os futuros USD-M (a cada 60s) */
  if (now - MARKET_CACHE.fundingTs >= 60000) {
    const arr = await fetchJsonWithTimeout('https://fapi.binance.com/fapi/v1/premiumIndex', {}, 6500);
    if (Array.isArray(arr) && arr.length > 50) {
      const fmap = {};
      for (const it of arr) {
        const rate = parseFloat(it && it.lastFundingRate);
        if (it && it.symbol && Number.isFinite(rate)) {
          fmap[it.symbol] = rate;
          if (!MARKET_CACHE.prices[it.symbol] && parseFloat(it.markPrice) > 0) {
            MARKET_CACHE.prices[it.symbol] = parseFloat(it.markPrice);
          }
        }
      }
      MARKET_CACHE.funding = fmap;
      MARKET_CACHE.fundingTs = now;
    }
  }

  /* 3. Registro de moedas Perp-Only / Binance Alpha (a cada 30 min) */
  if (now - MARKET_CACHE.alphaSyncTs >= 1800000) {
    MARKET_CACHE.alphaSyncTs = now;
    const [fapiInfo, spotInfo] = await Promise.all([
      fetchJsonWithTimeout('https://fapi.binance.com/fapi/v1/exchangeInfo', {}, 7000),
      fetchJsonWithTimeout('https://data-api.binance.vision/api/v3/exchangeInfo', {}, 7000)
    ]);
    const spotBases = {};
    if (spotInfo && Array.isArray(spotInfo.symbols)) {
      for (const s of spotInfo.symbols) {
        if (s && s.status === 'TRADING') {
          spotBases[String(s.baseAsset || '').toUpperCase().replace(/^(1000000|1000)/, '')] = 1;
        }
      }
    }
    if (fapiInfo && Array.isArray(fapiInfo.symbols) && Object.keys(spotBases).length > 40) {
      const pMap = {};
      for (const s of fapiInfo.symbols) {
        if (s && s.status === 'TRADING' && s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT') {
          const sym = normSym(s.symbol);
          const base = sym.replace(/USDT$/, '').replace(/^(1000000|1000)/, '');
          if (!spotBases[base] && !LEGACY_SPOT_MAJORS[base]) pMap[sym] = 1;
        }
      }
      MARKET_CACHE.perpOnlyMap = pMap;
    }
  }
}

function sortUniqueBars(rows) {
  const mp = new Map();
  for (const b of rows) {
    if (b && b.time > 0 && b.close > 0) mp.set(b.time, b);
  }
  return Array.from(mp.values()).sort((a, b) => a.time - b.time);
}

async function fetchKlinesResilient(symbol, tf = '15m', limit = 160) {
  const clean = normSym(symbol);
  const cacheKey = `${clean}:${tf}:${limit}`;
  const ttlMs = tf === '1m' ? 8000 : 16000;
  const hit = KLINE_CACHE.get(cacheKey);
  if (hit && (Date.now() - hit.ts) < ttlMs) return hit.rows;

  const attempts = [
    { url: `https://fapi.binance.com/fapi/v1/klines?symbol=${clean}&interval=${tf}&limit=${limit}`, mult: 1 },
    { url: `https://data-api.binance.vision/api/v3/klines?symbol=${clean}&interval=${tf}&limit=${limit}`, mult: 1 }
  ];
  if (/^1000000[A-Z0-9]+USDT$/.test(clean)) {
    attempts.push({ url: `https://data-api.binance.vision/api/v3/klines?symbol=${clean.slice(7)}&interval=${tf}&limit=${limit}`, mult: 1000000 });
  } else if (/^1000[A-Z0-9]+USDT$/.test(clean)) {
    attempts.push({ url: `https://data-api.binance.vision/api/v3/klines?symbol=${clean.slice(4)}&interval=${tf}&limit=${limit}`, mult: 1000 });
  }

  const minBars = Math.min(limit, 26);
  for (const att of attempts) {
    const arr = await fetchJsonWithTimeout(att.url, {}, 6500);
    if (Array.isArray(arr) && arr.length >= minBars) {
      const m = att.mult;
      const rows = sortUniqueBars(arr.map((k) => {
        const o = +k[1] * m, h = +k[2] * m, l = +k[3] * m, c = +k[4] * m;
        const v = (+k[5] || 0) / m, tb = (+k[9] || 0) / m;
        return {
          time: Math.floor(+k[0] / 1000),
          open: o, high: h, low: l, close: c,
          volume: v,
          quoteVolume: +k[7] || (v * c),
          takerBuyVol: tb > 0 ? tb : v * (c >= o ? 0.55 : 0.45)
        };
      }));
      if (rows.length >= minBars) {
        if (!MARKET_CACHE.prices[clean]) MARKET_CACHE.prices[clean] = rows[rows.length - 1].close;
        KLINE_CACHE.set(cacheKey, { ts: Date.now(), rows });
        return rows;
      }
    }
  }

  /* Fallback 3: OKX Swap (imune a HTTP 451 / 403 nos runners dos EUA) */
  const base = clean.replace(/^1000+/, '').replace(/USDT$/, '');
  const okxTf = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H' }[tf] || '15m';
  const okx = await fetchJsonWithTimeout(
    `https://www.okx.com/api/v5/market/candles?instId=${base}-USDT-SWAP&bar=${okxTf}&limit=${limit}`,
    {},
    6500
  );
  if (okx && Array.isArray(okx.data) && okx.data.length >= minBars) {
    const rows = sortUniqueBars(okx.data.map((k) => {
      const o = +k[1], h = +k[2], l = +k[3], c = +k[4], v = +k[5] || 1;
      return {
        time: Math.floor(+k[0] / 1000),
        open: o, high: h, low: l, close: c,
        volume: v, quoteVolume: v * c, takerBuyVol: v * (c >= o ? 0.55 : 0.45)
      };
    }));
    if (!MARKET_CACHE.prices[clean]) MARKET_CACHE.prices[clean] = rows[rows.length - 1].close;
    KLINE_CACHE.set(cacheKey, { ts: Date.now(), rows });
    return rows;
  }

  return [];
}

/* =========================================================================
 * 4. MENSAGENS TELEGRAM LIMPAS & GESTÃO DAS POSIÇÕES ABERTAS (4 DEGRAUS)
 * ========================================================================= */
function formatEntryTelegramHtml(ev) {
  const p = ev.plan;
  const emoji = ev.side === 'SHORT' ? '🔻' : '🚀';
  const alphaTag = ev.isAlpha ? ' · 🟡 ALPHA' : '';
  const g5Tag = ev.isImmuneG5 ? ' · 🛡️ G5 IMUNE' : '';
  return [
    `${emoji} <b>ENCRYPTOS SUPER MOTOR v5.0 — ${ev.side} ${p.leverage}x</b>`,
    `<b>Ativo:</b> #${ev.symbol} (${ev.tf.toUpperCase()} Vela Fechada${alphaTag}${g5Tag})`,
    `<b>Gatilho:</b> ${ev.tag} · <b>Sub-Bot:</b> ${ev.subBotId} · <b>Score:</b> ${ev.score}/100`,
    `━━━━━━━━━━━━━━━━━━`,
    `🎯 <b>Entrada:</b> $${fmtPx(p.entry)}`,
    `🛑 <b>Stop Anti-Violino:</b> $${fmtPx(p.stop)} (-${p.stopDistPct}% Spot | ${p.expectedStopRoePct}% ROE)`,
    `🪜 <b>Escada 4 Degraus (Pós-0,15%):</b>`,
    ` • <b>D1 (0x0 + 25%):</b> $${fmtPx(p.beTriggerPrice)} (+${p.beTriggerSpotPct}%)`,
    ` • <b>D2 (Trava +1.6%):</b> $${fmtPx(p.step2TriggerPrice)}`,
    ` • <b>D3 (+15% + Piso +3%):</b> $${fmtPx(p.step3TriggerPrice)}`,
    ` • <b>D4 (Surf 60% Livre):</b> $${fmtPx(p.target)} (${p.netRR}R)`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 <b>Fluxo:</b> OI ${ev.oi5 >= 0 ? '+' : ''}${ev.oi5} · LSR ${ev.lsr5} · EXP_BTC ${ev.eb5 >= 0 ? '+' : ''}${ev.eb5} · RSI ${ev.rsiClosed}`
  ].join('\n');
}

function formatLadderStepTelegramHtml(pos, stepEvent) {
  const titles = {
    DEGRAU_1_0X0: '🛡️ <b>DEGRAU 1 ATINGIDO — 25% NO BOLSO + TRAVA 0x0 REAL</b>',
    DEGRAU_3_PLUS300: '💰 <b>DEGRAU 3 ATINGIDO — 40% REALIZADO + PISO +3.0% SPOT TRAVADO</b>',
    DEGRAU_4_MEGA_SURF: '🌊 <b>DEGRAU 4 MEGA-ONDA — 60% SURFANDO COM TRAILING ATR</b>'
  };
  if (!titles[stepEvent]) return null;
  return [
    titles[stepEvent],
    `<b>Ativo:</b> #${pos.symbol} (${pos.side} ${pos.leverage}x)`,
    `<b>Entrada:</b> $${fmtPx(pos.entry)} ➔ <b>Pico:</b> +${num(pos.mfePct, 0).toFixed(2)}% Spot`,
    `<b>Novo Stop Protegido:</b> $${fmtPx(pos.stop)}`
  ].join('\n');
}

function formatCloseTelegramHtml(rec) {
  const win = rec.roePct >= 1.5;
  const be = rec.roePct > -1.5 && rec.roePct < 1.5;
  const icon = win ? '✅' : (be ? '🛡️' : '❌');
  return [
    `${icon} <b>OPERAÇÃO ENCERRADA — #${rec.symbol} (${rec.side} ${rec.leverage}x)</b>`,
    `<b>Resultado Líquido (pós-0,15%):</b> ${rec.roePct >= 0 ? '+' : ''}${rec.roePct.toFixed(1)}% ROE (${rec.netPct >= 0 ? '+' : ''}${rec.netPct.toFixed(2)}% Spot)`,
    `<b>Entrada:</b> $${fmtPx(rec.entry)} ➔ <b>Saída:</b> $${fmtPx(rec.exit)}`,
    `<b>Onda Máx (MFE):</b> +${num(rec.mfePct, 0).toFixed(2)}% · <b>Motivo:</b> ${rec.reason}`
  ].join('\n');
}

function setSymbolCooldown(tgState, sym, minutes) {
  if (!tgState.cooldowns || typeof tgState.cooldowns !== 'object') tgState.cooldowns = {};
  tgState.cooldowns[sym] = Date.now() + minutes * 60 * 1000;
}

function isSymbolInCooldown(tgState, sym, tf, closedCandleTime) {
  const lockKey = `${sym}:${tf}:${closedCandleTime}`;
  if (CANDLE_LOCKS.has(lockKey)) return `mesma_vela_ja_operada(${closedCandleTime})`;
  if (tgState.candleLocks && tgState.candleLocks[lockKey]) return `mesma_vela_ja_operada(${closedCandleTime})`;

  const until = num(tgState.cooldowns && tgState.cooldowns[sym], 0);
  if (until > Date.now()) {
    const rem = Math.ceil((until - Date.now()) / 60000);
    return `cooldown(${rem}m)`;
  }
  return null;
}

function finalizeClosedPosition(tgState, pos, exitPrice, netSpotPct, roePct, reason, cfg) {
  const sym = normSym(pos.symbol);
  delete tgState.watching[sym];

  const isBeScratch = Math.abs(roePct) <= 3.0 && (pos.beLocked || pos.stepLevel === 1);
  const mlOutcome = roePct >= 5.0 ? (num(pos.mfePct, 0) >= 15 ? 'MEGA_WIN' : 'WIN') : (roePct <= -3.5 ? 'LOSS_TRAP' : 'BE_SCRATCH');

  /* Reentrada rápida pós-0x0 (15m) vs Cooldown normal (45m) */
  setSymbolCooldown(tgState, sym, isBeScratch ? cfg.beReentryCooldownMin : cfg.cooldownMin);

  const closedRec = {
    id: pos.id || `TG_${sym}_${pos.openedSec || Math.floor(Date.now() / 1000)}`,
    symbol: sym,
    tf: pos.tf || cfg.engineTf,
    side: pos.side || 'LONG',
    subBotId: pos.subBotId || 'G7',
    leverage: num(pos.leverage, 8),
    entry: num(pos.entry, 0),
    exit: exitPrice,
    stop: num(pos.stop, 0),
    mfePct: num(pos.mfePct, 0),
    maePct: num(pos.maePct, 0),
    netPct: netSpotPct,
    roePct: roePct,
    stepLevel: num(pos.stepLevel, 0),
    beLocked: Boolean(pos.beLocked),
    mlOutcome,
    setupTag: pos.setupTag || '',
    vec16: Array.isArray(pos.vec16) ? pos.vec16 : undefined,
    reason,
    openedSec: pos.openedSec || Math.floor((pos.openedAt || Date.now()) / 1000),
    openedAt: pos.openedAt || Date.now(),
    closedAt: Date.now()
  };

  if (!Array.isArray(tgState.history)) tgState.history = [];
  tgState.history.unshift(closedRec);
  if (tgState.history.length > 180) tgState.history.length = 180;

  return closedRec;
}

async function manageOpenPositions24x7(tgState, coinsSnap, btcInReset, cfg) {
  const watching = tgState.watching || {};
  const openSyms = Object.keys(watching);
  if (!openSyms.length) return false;

  let dirty = false;

  for (const key of openSyms) {
    const pos = watching[key];
    if (!pos || typeof pos !== 'object') {
      delete watching[key];
      dirty = true;
      continue;
    }

    const sym = normSym(pos.symbol || key);
    pos.symbol = sym;

    /* Busca 3 candles de 1m reais mesmo se a moeda saiu do Top 35 do eAssets (Zero Zumbi!) */
    const bars1m = await fetchKlinesResilient(sym, '1m', 4);
    const liveTickerPx = MARKET_CACHE.prices[sym] || num(coinsSnap[sym] && coinsSnap[sym].price, 0);
    const last1m = bars1m.length ? bars1m[bars1m.length - 1] : null;
    const prev1m = bars1m.length >= 2 ? bars1m[bars1m.length - 2] : null;

    const curPx = liveTickerPx > 0 ? liveTickerPx : (last1m ? last1m.close : num(pos.lastPrice, pos.entry));
    if (!(curPx > 0)) continue;

    pos.lastPrice = curPx;
    const snap = coinsSnap[sym] || {};

    const stepBar = {
      open: last1m ? last1m.open : curPx,
      high: last1m ? Math.max(last1m.high, curPx) : curPx,
      low: last1m ? Math.min(last1m.low, curPx) : curPx,
      close: curPx,
      atr: num(pos.atrAbs, pos.entry * (num(pos.atrPct, 1.3) / 100)),
      rsi: num(snap['rsi:5m'], 54),
      oiTrend: num(snap['oi_trend:5m'], 0),
      lsrTrend: num(snap['lsr_trend:5m'], 0),
      volRatio: num(snap.__tpsRatio, 1)
    };

    const dir = pos.side === 'SHORT' ? -1 : 1;
    const curSpotNet = ((((curPx - pos.entry) * dir) / pos.entry) * 100) - 0.15;
    pos.lastRoePct = Number(((pos.realizedSpotPct || 0) * num(pos.leverage, 8) + (curSpotNet * num(pos.remQtyFrac, 1) * num(pos.leverage, 8))).toFixed(1));

    /* Defesa Automática de Reset do BTC (-15% ROE nas posições acopladas sem Escudo G5) */
    if (btcInReset && pos.side === 'LONG' && !pos.immuneToBtcReset && pos.subBotId !== 'G5' && pos.lastRoePct <= -14.5) {
      const rec = finalizeClosedPosition(tgState, pos, curPx, Number(curSpotNet.toFixed(2)), pos.lastRoePct, 'Defesa BTC Reset (-15% ROE)', cfg);
      dirty = true;
      await sendTelegramMessage(formatCloseTelegramHtml(rec));
      log('CLOSE-RESET', `${sym} encerrada pela defesa de Reset BTC (${rec.roePct}% ROE)`);
      continue;
    }

    /* Roda a Escada de 4 Degraus oficial do Super Motor */
    const stepRes = SuperMotor.stepOpenPosition(pos, stepBar, prev1m);
    if (stepRes.closed) {
      const rec = finalizeClosedPosition(tgState, pos, stepRes.exitPrice, stepRes.netSpotPct, stepRes.roePct, stepRes.reason, cfg);
      dirty = true;
      await sendTelegramMessage(formatCloseTelegramHtml(rec));
      log('CLOSE', `${sym} ${rec.side} encerrada @ $${fmtPx(rec.exit)} | ${rec.roePct}% ROE (${rec.reason})`);
      continue;
    }

    if (stepRes.event) {
      dirty = true;
      const stepMsg = formatLadderStepTelegramHtml(pos, stepRes.event);
      if (stepMsg) {
        await sendTelegramMessage(stepMsg);
      }
      log('LADDER', `${sym} avançou para ${stepRes.event} | Stop=$${fmtPx(pos.stop)}`);
    }
  }

  return dirty;
}

/* =========================================================================
 * 5. EXECUÇÃO DE COMANDOS REMOTOS DA DESK (CLOSE_SYM / CLOSE_ALL)
 * ========================================================================= */
async function executeDeskManualCommandIfAny(tgState, cfg) {
  const cmd = cfg.manualCommand;
  if (!cmd || !cmd.id || cmd.id === LAST_CMD_ID) return false;
  if (tgState.lastExecutedCmdId === cmd.id) {
    LAST_CMD_ID = cmd.id;
    return false;
  }

  LAST_CMD_ID = cmd.id;
  tgState.lastExecutedCmdId = cmd.id;
  let dirty = true;

  const action = String(cmd.action || '').toUpperCase();
  if (action === 'CLOSE_ALL') {
    for (const sym of Object.keys(tgState.watching || {})) {
      const pos = tgState.watching[sym];
      const px = MARKET_CACHE.prices[sym] || num(pos.lastPrice, pos.entry);
      const dir = pos.side === 'SHORT' ? -1 : 1;
      const netSpot = Number((((((px - pos.entry) * dir) / pos.entry) * 100) - 0.15).toFixed(2));
      const roe = Number((netSpot * num(pos.leverage, 8)).toFixed(1));
      const rec = finalizeClosedPosition(tgState, pos, px, netSpot, roe, 'Fechar Todas (Comando Desk)', cfg);
      await sendTelegramMessage(formatCloseTelegramHtml(rec));
    }
    log('CMD', 'CLOSE_ALL executado remotamente via Perp Desk.');
  } else if (action === 'CLOSE_SYM' && cmd.symbol) {
    const sym = normSym(cmd.symbol);
    const pos = tgState.watching && tgState.watching[sym];
    if (pos) {
      const px = MARKET_CACHE.prices[sym] || num(pos.lastPrice, pos.entry);
      const dir = pos.side === 'SHORT' ? -1 : 1;
      const netSpot = Number((((((px - pos.entry) * dir) / pos.entry) * 100) - 0.15).toFixed(2));
      const roe = Number((netSpot * num(pos.leverage, 8)).toFixed(1));
      const rec = finalizeClosedPosition(tgState, pos, px, netSpot, roe, 'Fechamento Remoto (Perp Desk)', cfg);
      await sendTelegramMessage(formatCloseTelegramHtml(rec));
      log('CMD', `CLOSE_SYM executado para ${sym}.`);
    }
  }

  return dirty;
}

/* =========================================================================
 * 6. CICLO PRINCIPAL DE VIGÍLIA E AUDITORIA EM VELA FECHADA
 * ========================================================================= */
function pushDecisionLog(tgState, entry) {
  if (!Array.isArray(tgState.decisionLog)) tgState.decisionLog = [];
  tgState.decisionLog.unshift(Object.assign({ ts: Date.now() }, entry));
  if (tgState.decisionLog.length > 90) tgState.decisionLog.length = 90;
}

async function runCloudAlertCycle() {
  CYCLE_COUNTER++;

  const [cloudCfgRaw, tgStateRaw, coinsSnap, liqMapRaw] = await Promise.all([
    fbReq('telegram_cloud_config'),
    fbReq('telegram_cloud_state'),
    readLatestCoinsSnapshot(),
    Liquidity24x7 ? Promise.resolve(null) : fbReq('liquidity_6ex_latest')
  ]);

  await refreshGlobalMarketCaches();

  const cfg = mergeRuntimeConfig(cloudCfgRaw);
  const tgState = (tgStateRaw && typeof tgStateRaw === 'object') ? tgStateRaw : {};
  if (!tgState.watching || typeof tgState.watching !== 'object') tgState.watching = {};
  if (!Array.isArray(tgState.history)) tgState.history = [];
  if (!Array.isArray(tgState.decisionLog)) tgState.decisionLog = [];
  if (!tgState.candleLocks || typeof tgState.candleLocks !== 'object') tgState.candleLocks = {};

  const btcSnap = coinsSnap.BTCUSDT || { price: MARKET_CACHE.prices.BTCUSDT || 0 };
  const btcExp5 = num(btcSnap['exp:5m'], 0);
  const btcInReset = btcExp5 <= -1.55;

  let stateDirty = false;

  /* 1. Comandos manuais vindos da Desk (CLOSE_SYM / CLOSE_ALL) */
  if (await executeDeskManualCommandIfAny(tgState, cfg)) stateDirty = true;

  /* 2. Vigília 24/7 das posições abertas com Escada de 4 Degraus (mesmo se o bot estiver pausado!) */
  if (await manageOpenPositions24x7(tgState, coinsSnap, btcInReset, cfg)) stateDirty = true;

  const openTotal = Object.keys(tgState.watching).length;
  const cycleVetos = [];
  const scannedQueue = [];
  let sentNow = 0;

  /* 3. Triagem Silenciosa + Auditoria Estrita na Vela Fechada (`candles[length - 2]`) */
  const universeCount = Object.keys(coinsSnap).length;

  if (cfg.paused) {
    cycleVetos.push('bot_pausado_na_desk');
  } else if (universeCount < 3) {
    cycleVetos.push('aguardando_snapshot_eassets');
  } else if (openTotal >= cfg.maxOpenPositions) {
    cycleVetos.push(`maxOpenPositions(${openTotal}/${cfg.maxOpenPositions})`);
  } else {
    const ranked = SuperMotor.rankSuperWaves(coinsSnap, {
      btcInReset,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      sideMode: cfg.sideMode,
      maxLeverage: cfg.leverage,
      riskBudgetRoePct: cfg.riskBudgetRoePct,
      fundingMap: MARKET_CACHE.funding,
      perpOnlyMap: MARKET_CACHE.perpOnlyMap,
      limit: cfg.shortlistSize
    });

    const shortlist = ranked.topList || [];

    for (const cand of shortlist) {
      const sym = cand.symbol;
      if (tgState.watching[sym]) continue;
      if (Object.keys(tgState.watching).length >= cfg.maxOpenPositions) break;

      const candles = await fetchKlinesResilient(sym, cfg.engineTf, 160);
      if (candles.length < 28) {
        cycleVetos.push(`${sym}:candles_insuficientes(${candles.length})`);
        continue;
      }

      const liqInfo = (liqMapRaw && liqMapRaw.coins && liqMapRaw.coins[sym]) || null;
      const ev = SuperMotor.evaluateClosedCandleUnified({
        symbol: sym,
        tf: cfg.engineTf,
        candles,
        livePrice: MARKET_CACHE.prices[sym] || cand.price,
        coinSnapshot: coinsSnap[sym],
        btcSnapshot: btcSnap,
        btcInReset,
        fundingRate: MARKET_CACHE.funding[sym],
        liquidityInfo: liqInfo,
        perpOnlyMap: MARKET_CACHE.perpOnlyMap,
        cfg
      });

      scannedQueue.push({
        symbol: sym,
        price: ev.livePrice || cand.price,
        tf: cfg.engineTf,
        side: ev.side,
        subBotId: ev.subBotId,
        leverage: ev.leverage,
        score: ev.score,
        oiEff: ev.oi5,
        lsr5: ev.lsr5,
        tpsRatio: ev.tpsR,
        atrPct: ev.atrPct,
        verdict: ev.approved ? 'APPROVED' : 'VETOED',
        vetoReason: ev.vetoReason,
        plan: ev.plan,
        agents12: ev.agents12
      });

      if (!ev.approved) {
        cycleVetos.push(`${sym}:${ev.vetoReason}`);
        if (CYCLE_COUNTER % 3 === 0) {
          pushDecisionLog(tgState, {
            symbol: sym,
            side: ev.side,
            leverage: ev.leverage,
            verdict: 'VETOED',
            reason: ev.vetoReason
          });
        }
        continue;
      }

      const cdReason = isSymbolInCooldown(tgState, sym, cfg.engineTf, ev.closedCandleTime);
      if (cdReason) {
        cycleVetos.push(`${sym}:${cdReason}`);
        continue;
      }

      /* APROVADA NA VELA FECHADA! Trava vela + abre posição 24/7 + dispara Telegram */
      const lockKey = `${sym}:${cfg.engineTf}:${ev.closedCandleTime}`;
      CANDLE_LOCKS.set(lockKey, Date.now());
      tgState.candleLocks[lockKey] = Date.now();

      const p = ev.plan;
      tgState.watching[sym] = {
        id: `TG_${sym}_${ev.closedCandleTime}`,
        symbol: sym,
        tf: cfg.engineTf,
        side: ev.side,
        subBotId: ev.subBotId,
        immuneToBtcReset: Boolean(ev.isImmuneG5),
        leverage: p.leverage,
        entry: p.entry,
        lastPrice: p.entry,
        peakPrice: p.entry,
        stop: p.stop,
        beTriggerSpotPct: p.beTriggerSpotPct,
        beTriggerPrice: p.beTriggerPrice,
        target: p.target,
        atrPct: ev.atrPct,
        atrAbs: p.entry * (ev.atrPct / 100),
        remQtyFrac: 1.0,
        realizedSpotPct: 0,
        mfePct: 0,
        maePct: 0,
        lastRoePct: 0,
        stepLevel: 0,
        beLocked: false,
        setupTag: ev.tag,
        vec16: ev.vec16,
        closedCandleTime: ev.closedCandleTime,
        openedSec: Math.floor(Date.now() / 1000),
        openedAt: Date.now()
      };

      pushDecisionLog(tgState, {
        symbol: sym,
        side: ev.side,
        leverage: p.leverage,
        verdict: 'APPROVED_OPENED',
        reason: `${ev.tag} ➔ ${ev.side} (${p.leverage}x · Stop -${p.stopDistPct}% · Alvo ${p.netRR}R)`
      });

      await sendTelegramMessage(formatEntryTelegramHtml(ev));
      sentNow++;
      stateDirty = true;
      log('OPEN', `SINAL DISPARADO: ${sym} ${ev.side} ${p.leverage}x @ $${fmtPx(p.entry)} | Stop $${fmtPx(p.stop)} | Score ${ev.score}`);
    }
  }

  /* Limpa candleLocks antigos (> 24h) para manter o JSON leve */
  const cutoff24h = Date.now() - 86400000;
  for (const k of Object.keys(tgState.candleLocks)) {
    if (num(tgState.candleLocks[k], 0) < cutoff24h) delete tgState.candleLocks[k];
  }

  const nowOpenCount = Object.keys(tgState.watching).length;
  if (cfg.verboseCycleLog && (CYCLE_COUNTER === 1 || sentNow > 0 || CYCLE_COUNTER % 3 === 0)) {
    const vTxt = cycleVetos.length ? cycleVetos.slice(0, 5).join(' | ') : 'nenhum';
    log('CYCLE', `#${CYCLE_COUNTER} dir=${cfg.sideMode} tf=${cfg.engineTf} alpha=${cfg.onlyBinanceAlpha ? 'ON' : 'OFF'} | pares=${universeCount} audit=${scannedQueue.length} abertas=${nowOpenCount}/${cfg.maxOpenPositions} novos=${sentNow} | vetos=[${vTxt}]`);
  }

  /* 4. Publica Telemetria Unificada para a Desk, Caixa-Preta 24h e Paper Bot Espelho */
  if (stateDirty || CYCLE_COUNTER === 1 || CYCLE_COUNTER % 3 === 0) {
    tgState.notifierVersion = NOTIFIER_VERSION;
    tgState.superMotorVersion = SuperMotor.VERSION;
    tgState.btcInReset = btcInReset;
    tgState.activeConfig = {
      paused: cfg.paused,
      onlyBinanceAlpha: cfg.onlyBinanceAlpha,
      sideMode: cfg.sideMode,
      engineTf: cfg.engineTf,
      leverage: cfg.leverage,
      riskBudgetRoePct: cfg.riskBudgetRoePct
    };
    tgState.lastCycleDiag = {
      cycle: CYCLE_COUNTER,
      universeCount,
      auditedCount: scannedQueue.length,
      openCount: nowOpenCount,
      sentNow,
      vetos: cycleVetos.slice(0, 8),
      ts: Date.now()
    };
    tgState.updatedAt = Date.now();

    const radarPayload = {
      ts: Date.now(),
      notifierVersion: NOTIFIER_VERSION,
      btcRegime: {
        inAnyReset: btcInReset,
        code: btcInReset ? 'RESET' : (btcExp5 >= 0.8 ? 'BULL' : 'FAVORABLE'),
        label: btcInReset ? 'BTC em Reset (Escudo G5 Ativo)' : 'BTC Favorável',
        bots: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'].map((id) => ({
          id,
          allowed: cfg.enabledBots[id] !== false && (!btcInReset || id === 'G5' || id === 'G8')
        }))
      },
      scannedQueue: scannedQueue.slice(0, 12),
      decisionLog: tgState.decisionLog.slice(0, 50)
    };

    await Promise.all([
      fbReq('telegram_cloud_state', 'PUT', tgState),
      fbReq('desk_live_radar', 'PUT', radarPayload)
    ]);
  }

  return {
    ok: true,
    notifierVersion: NOTIFIER_VERSION,
    superMotorVersion: SuperMotor.VERSION,
    mode: cfg.sideMode,
    openTotal: nowOpenCount,
    sentNow,
    auditedCount: scannedQueue.length,
    vetos: cycleVetos
  };
}

async function startDaemon() {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    log('WARN', 'TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID ausente — rodando telemetria/Paper 24/7 no Firebase sem push Telegram.');
  }
  const deadline = Date.now() + MAX_RUN_MINUTES * 60 * 1000;
  log('START', `Vigília Unificada v${NOTIFIER_VERSION} + Super Motor v${SuperMotor.VERSION} iniciada (Lei da Vela Fechada + Escada 4 Degraus · ciclo ${POLL_SEC}s).`);

  while (Date.now() < deadline) {
    await runCloudAlertCycle().catch((err) => log('ERR', err && err.message ? err.message : String(err)));
    await sleep(POLL_SEC * 1000);
  }
  log('END', 'Turno do Bot Telegram Unificado v5.0.0 concluído com sucesso.');
}

if (require.main === module) {
  if (process.argv.includes('--once')) {
    runCloudAlertCycle().then((r) => {
      log('ONCE', JSON.stringify(r));
      process.exit(0);
    });
  } else {
    startDaemon();
  }
}

module.exports = {
  NOTIFIER_VERSION,
  mergeRuntimeConfig,
  unpackStandardizedSnapshot,
  fetchKlinesResilient,
  runCloudAlertCycle,
  startDaemon
};
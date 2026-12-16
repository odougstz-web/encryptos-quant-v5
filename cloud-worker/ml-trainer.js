/**
 * TREINADOR REAL DE MACHINE LEARNING 16D CURADO — cloud-worker/ml-trainer.js (v2.1.0)
 * Node.js 20 Puro (Zero npm install!) | Sincronizado c/ ml_curation_vault + 3 Gavetas + Anti-ML-100%
 *
 * O que mudou na v2.1.0:
 *  1. FIM DO ML 100% CEGO (oosLiftPct: 0%):
 *     - Balanceamento simétrico de classes (posWeight + negWeight) e regularização L2 no bias `b`
 *       impedindo que 280+ GOLD positivos saturem sigmoid(z) em 100% para qualquer moeda.
 *     - Garantia mínima de contra-exemplos negativos (>= 30% TRAP_LOSS reais) mesmo em MANUAL_ONLY,
 *       minerando armadilhas reais de topo esticado / pavio de rejeição que bateram stop.
 *  2. ESCUDO ANTI-ANOMALIA DE COTAÇÃO:
 *     - Rejeita automaticamente registros corrompidos (ex.: MAE > 35% como XMRUSDT 66.5%).
 *  3. FALLBACK MULTI-EXCHANGE PERP-ONLY / ALPHA:
 *     - Binance Vision -> Binance Futures (fapi) -> Bybit Linear -> OKX Swap para não perder
 *       histórico de moedas Perp-Only / Alpha (POWER, ICNT, EDEN, INIT, EVAA).
 */
'use strict';

const { encodeTrainerVec16 } = require('../js/ml/feature-vec16.js');

const VERSION = '2.1.0';

const FIREBASE_DB_URL = String(
  process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com'
).trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

function normalizeSupabaseUrl(raw) {
  const s = String(raw || '').trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
  if (!s) return '';
  if (/^[a-z0-9]{15,32}$/i.test(s)) return `https://${s.toLowerCase()}.supabase.co`;
  if (!/^https?:\/\//i.test(s)) return `https://${s}`;
  return s.replace(/\/rest\/v1.*$/i, '');
}

const SUPABASE_URL = normalizeSupabaseUrl(
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://aenhisptimkzdhgbxdeg.supabase.co'
);
const SUPABASE_KEY = String(
  process.env.SUPABASE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  ''
).trim().replace(/^["']+|["']+$/g, '');

const MAX_COINS = Math.max(8, Math.min(40, Number(process.env.ML_MAX_COINS || 24)));
const TFS = ['5m', '15m', '1h', '4h'];
const TF_SEC = Object.freeze({ '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 });
const HORIZON_BY_TF = Object.freeze({ '5m': 48, '15m': 48, '1h': 36, '4h': 36 });
const VALID_SQL_TFS = new Set(['1m', '5m', '15m', '30m', '1h', '4h', '1d']);
const ROUNDTRIP_COST_PCT = 0.15;
const MAX_VALID_MAE_PCT = 35.0;

const NO_SURF_SYMBOLS = new Set([
  'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
  'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
]);

// Os 16 Índices Canônicos Invioláveis do Vetor vec16 (Seção 6.1)
const FEATURE_NAMES = [
  'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
  'CVD_Agressor_4v', 'Forca_vs_BTC', 'Sweep_Limpeza', 'Saida_Caixa_Decisao',
  'Fechamento_AntiTrap', 'Proximidade_Base_ATR', 'Aceleracao_EXP_USD', 'RSI_Saudavel',
  'Regime_BTC_Seguro', 'Corredor_Livre_ATR', 'Expansao_Volume', 'Alinhamento_EMAs'
];

const clamp = (v, lo = -1, hi = 1) => (!Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4)));
const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
const dot = (w, x, b = 0) => x.reduce((s, v, i) => s + (Number(v) || 0) * (w[i] || 0), b);
const isValidVec16 = (v) => Array.isArray(v) && v.length === 16 && v.every((x) => Number.isFinite(Number(x)));

function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] [${tag}] ${msg}`);
}

/* =========================================================================
 * 1. CLIENTES REST FIREBASE & SUPABASE (PROPAGAÇÃO FIEL DE ERROS HTTP)
 * ========================================================================= */
function getActiveSupabaseKey() {
  return String(
    process.env.SUPABASE_KEY ??
    SUPABASE_KEY ??
    ''
  ).trim().replace(/^["']+|["']+$/g, '');
}

function sbHeaders(extra = {}) {
  const key = getActiveSupabaseKey();
  const hdrs = { apikey: key, ...extra };
  // Chaves modernas (sb_publishable_ / sb_secret_) usam SÓ apikey; JWT legado (eyJ...) usa Bearer
  if (key.startsWith('eyJ')) {
    hdrs.Authorization = `Bearer ${key}`;
  }
  return hdrs;
}

async function fbReq(path, method = 'GET', body = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) return null;
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const auth = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const r = await fetch(`${FIREBASE_DB_URL}/encryptos_v5/${cleanPath}.json${auth}`, {
    method,
    headers: body !== null ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    body: body !== null ? JSON.stringify(body) : undefined
  });
  if (!r.ok) {
    const errTxt = typeof r.text === 'function' ? await r.text() : '';
    throw new Error(`Firebase HTTP ${r.status} em ${cleanPath}: ${String(errTxt).slice(0, 140)}`);
  }
  return await r.json();
}

async function fbGetSafe(path) {
  try {
    return await fbReq(path, 'GET');
  } catch (err) {
    log('FB-WARN', `Leitura opcional ${path} falhou: ${err.message}`);
    return null;
  }
}

function sanitizeSqlSampleRow(s) {
  const tfClean = String(s?.tf || '15m').toLowerCase();
  return {
    id: String(s.id),
    symbol: String(s.symbol || '').toUpperCase(),
    tf: VALID_SQL_TFS.has(tfClean) ? tfClean : '15m',
    candle_time: Math.floor(Number(s.candle_time) || Math.floor(Date.now() / 1000)),
    entry_price: Number(s.entry_price) > 0 ? Number(s.entry_price) : 1,
    mfe_pct: Number((Number(s.mfe_pct) || 0).toFixed(2)),
    mae_pct: Number((Math.abs(Number(s.mae_pct) || 0)).toFixed(2)),
    net_pct: Number((Number(s.net_pct) || 0).toFixed(2)),
    y_win: s.y_win ? 1 : 0,
    y_mega: s.y_mega ? 1 : 0,
    label: String(s.label || (s.y_win ? 'WIN' : 'TRAP_LOSS')),
    vec16: s.vec16.map((v) => clamp(Number(v), -1, 1))
  };
}

async function sbInsert(table, rows, upsert = false) {
  const key = getActiveSupabaseKey();
  if (!SUPABASE_URL || !key || !Array.isArray(rows) || !rows.length) {
    return { ok: false, count: 0 };
  }
  const prefer = upsert ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal';
  const payload = table === 'ml_samples' ? rows.map(sanitizeSqlSampleRow) : rows;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: sbHeaders({
      'Content-Type': 'application/json',
      Prefer: prefer
    }),
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const errTxt = typeof r.text === 'function' ? await r.text() : '';
    throw new Error(`Supabase HTTP ${r.status} em ${table}: ${String(errTxt).slice(0, 140)}`);
  }
  return { ok: true, count: rows.length };
}

async function sbFetchRecentSamples(limit = 3500) {
  const key = getActiveSupabaseKey();
  if (!SUPABASE_URL || !key) return [];
  const r = await fetch(`${SUPABASE_URL}/rest/v1/ml_samples?select=*&order=candle_time.desc&limit=${limit}`, {
    headers: sbHeaders({ Accept: 'application/json' })
  });
  if (!r.ok) {
    const errTxt = typeof r.text === 'function' ? await r.text() : '';
    throw new Error(`Supabase HTTP ${r.status} em ml_samples: ${String(errTxt).slice(0, 140)}`);
  }
  const data = await r.json();
  return Array.isArray(data) ? data : [];
}

function mapTfToBybit(tf) {
  const m = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D' };
  return m[String(tf || '15m').toLowerCase()] || '15';
}

function mapTfToOkx(tf) {
  const m = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D' };
  return m[String(tf || '15m').toLowerCase()] || '15m';
}

async function fetchKlinesVision(sym, tf, limit = 320) {
  const cleanSym = String(sym || '').toUpperCase();
  const bnUrls = [
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(cleanSym)}&interval=${tf}&limit=${limit}`,
    `https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(cleanSym)}&interval=${tf}&limit=${limit}`
  ];

  for (const u of bnUrls) {
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 60) {
        return arr.map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: +k[1],
          high: +k[2],
          low: +k[3],
          close: +k[4],
          vol: +k[7] || (+k[5] * +k[4]),
          trades: +k[8] || 0,
          buyVol: +k[10] || ((+k[7] || 0) * 0.5)
        }));
      }
    } catch (_) {}
  }

  // Fallback 3: Bybit Linear Perp (p/ moedas Perp-Only / Alpha quando fapi retorna 451 no runner US)
  try {
    const byUrl = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(cleanSym)}&interval=${mapTfToBybit(tf)}&limit=${Math.min(200, limit)}`;
    const r = await fetch(byUrl);
    if (r.ok) {
      const d = await r.json();
      const list = d?.result?.list;
      if (Array.isArray(list) && list.length >= 60) {
        return list.slice().reverse().map((k) => {
          const open = +k[1], high = +k[2], low = +k[3], close = +k[4];
          const vol = +k[6] || (+k[5] * close);
          const buyFrac = close >= open ? 0.55 : 0.45;
          return {
            time: Math.floor(Number(k[0]) / 1000),
            open, high, low, close, vol,
            trades: Math.max(1, Math.round(vol / 1200)),
            buyVol: vol * buyFrac
          };
        });
      }
    }
  } catch (_) {}

  // Fallback 4: OKX Perpetual Swap
  try {
    const base = cleanSym.replace(/USDT$/, '');
    const okxUrl = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(base)}-USDT-SWAP&bar=${mapTfToOkx(tf)}&limit=${Math.min(200, limit)}`;
    const r = await fetch(okxUrl);
    if (r.ok) {
      const d = await r.json();
      const list = d?.data;
      if (Array.isArray(list) && list.length >= 60) {
        return list.slice().reverse().map((k) => {
          const open = +k[1], high = +k[2], low = +k[3], close = +k[4];
          const vol = +k[7] || (+k[5] * close);
          const buyFrac = close >= open ? 0.55 : 0.45;
          return {
            time: Math.floor(Number(k[0]) / 1000),
            open, high, low, close, vol,
            trades: Math.max(1, Math.round(vol / 1200)),
            buyVol: vol * buyFrac
          };
        });
      }
    }
  } catch (_) {}

  return null;
}

/* =========================================================================
 * 2. REGRAS DE CURADORIA, ANTI-SCRATCH, ANTI-ANOMALIA & CONVERSÃO VEC8 -> VEC16
 * ========================================================================= */
function parseCurationConfig(rawVault) {
  const v = rawVault && typeof rawVault === 'object' ? rawVault : {};
  const minMfe = Number(v.minCleanMfePct);
  return {
    policyMode: v.policyMode === 'MANUAL_ONLY' ? 'MANUAL_ONLY' : 'STRICT_AUTO',
    minCleanMfePct: Number.isFinite(minMfe) && minMfe >= 1.2 && minMfe <= 12 ? minMfe : 2.5,
    approvedById: v.approvedById && typeof v.approvedById === 'object' ? v.approvedById : {},
    deletedIds: v.deletedIds && typeof v.deletedIds === 'object' ? v.deletedIds : {}
  };
}

function isIdDeleted(deletedMap, rawId) {
  if (!deletedMap || !rawId) return false;
  const s = String(rawId);
  const stripped = s.replace(/^TOP3_/, '');
  return Boolean(deletedMap[s] || deletedMap[stripped] || deletedMap[`TOP3_${stripped}`]);
}

function minCleanMfeForTf(tf, base15mMfe = 2.5) {
  if (tf === '5m') return Math.max(1.8, Number((base15mMfe * 0.72).toFixed(2)));
  if (tf === '15m') return Math.max(1.8, base15mMfe);
  if (tf === '1h') return Math.max(3.6, Number((base15mMfe * 1.48).toFixed(2)));
  if (tf === '4h') return Math.max(5.0, Number((base15mMfe * 2.0).toFixed(2)));
  return base15mMfe;
}

function isCleanContrastiveSample(row, curation) {
  if (!row || !row.id || !row.symbol || !isValidVec16(row.vec16)) return false;
  const sym = String(row.symbol).toUpperCase();
  if (NO_SURF_SYMBOLS.has(sym)) return false;
  if (isIdDeleted(curation.deletedIds, row.id)) return false;

  const mae = Math.abs(Number(row.mae_pct) || 0);
  if (mae > MAX_VALID_MAE_PCT) return false; // Bloqueia spikes corrompidos (ex.: XMR MAE 66.5%)

  if (curation.approvedById[row.id]) return true;

  const lbl = String(row.label || '').toUpperCase();
  if (lbl === 'SCRATCH' || lbl === 'BE_SCRATCH' || lbl === 'TRACKING') return false;

  const mfe = Number(row.mfe_pct) || 0;
  const net = Number(row.net_pct) || 0;
  const reqMfe = minCleanMfeForTf(String(row.tf || '15m').toLowerCase(), curation.minCleanMfePct);

  const isCleanWin = Number(row.y_win) === 1 && mfe >= reqMfe && net >= 0.35;
  const isCleanTrap = Number(row.y_win) === 0 && (lbl === 'TRAP_LOSS' || lbl === 'LOSS_TRAP' || mae >= 2.0 || net <= -1.25);
  return isCleanWin || isCleanTrap;
}

function vec8ToCanonicalVec16(vec8, isWin, isMega) {
  if (!Array.isArray(vec8) || vec8.length < 6) return null;
  const [fOi, fLsr, fRng, fTps, fBtc, fRsi] = vec8.map((x) => clamp(Number(x), -1, 1));
  const dirBias = isMega ? 0.45 : (isWin ? 0.25 : -0.30);
  return [
    fOi,
    fLsr,
    fRng,
    fTps,
    clamp(fOi * 0.7 + dirBias * 0.3),
    fBtc,
    clamp(fRng * 0.6 + dirBias * 0.4),
    clamp(fRng * 0.5 + fTps * 0.4),
    clamp(dirBias + 0.25),
    clamp(fRsi * 0.8),
    clamp(fBtc * 0.85),
    fRsi,
    0.65,
    clamp(dirBias + 0.3),
    clamp(fTps * 0.85),
    clamp(fBtc * 0.6)
  ];
}

/* =========================================================================
 * 3. MINERAÇÃO CAUSAL (3 GAVETAS DE RAIZ + CONTRA-EXEMPLOS DE TOPO ARMADILHA)
 * ========================================================================= */
function calcEma(vals, per) {
  const k = 2 / (per + 1);
  const out = new Array(vals.length);
  let e = vals[0] || 0;
  for (let i = 0; i < vals.length; i++) {
    e = i === 0 ? vals[i] : vals[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mineCausalSamplesForTf(sym, tf, c, btcC, easSnap, curation) {
  if (!Array.isArray(c) || c.length < 90 || NO_SURF_SYMBOLS.has(sym)) return [];

  const closes = c.map((x) => x.close);
  const e9 = calcEma(closes, 9);
  const e21 = calcEma(closes, 21);
  const e50 = calcEma(closes, 50);

  const btcMap = new Map((btcC || []).map((b) => [b.time, b]));
  let lastBtc = btcC?.[0]?.close || 1;
  const ratio = c.map((b) => {
    if (btcMap.has(b.time)) lastBtc = btcMap.get(b.time).close;
    return sym === 'BTCUSDT' ? b.close : b.close / Math.max(1e-9, lastBtc);
  });
  const rf = calcEma(ratio, 6);
  const rs = calcEma(ratio, 18);

  const atr = new Array(c.length).fill(0);
  const rsi = new Array(c.length).fill(50);
  let ag = 0, al = 0;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(
      c[i].high - c[i].low,
      Math.abs(c[i].high - c[i - 1].close),
      Math.abs(c[i].low - c[i - 1].close)
    );
    atr[i] = i < 14 ? tr : (atr[i - 1] * 13 + tr) / 14;
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    ag = i <= 14 ? (ag * (i - 1) + g) / i : (ag * 13 + g) / 14;
    al = i <= 14 ? (al * (i - 1) + l) / i : (al * 13 + l) / 14;
    rsi[i] = 100 - 100 / (1 + (al === 0 ? 100 : ag / al));
  }

  const easOiTr = Number(easSnap?.['oi_trend:5m'] ?? easSnap?.['oi_trend:4h'] ?? 0);
  const easLsrTr = Number(easSnap?.['lsr_trend:5m'] ?? easSnap?.['lsr_trend:4h'] ?? 0);
  const easLsrVal = Number(easSnap?.['lsr:5m'] ?? 1.35);

  const samples = [];
  let cooldownUntil = 24;
  const H = HORIZON_BY_TF[tf] || 48;
  const minWinMfe = minCleanMfeForTf(tf, curation?.minCleanMfePct || 2.5);
  const minMegaMfe = tf === '5m' ? 10.0 : tf === '15m' ? 18.0 : 28.0;

  for (let i = 25; i < c.length - H; i++) {
    if (i < cooldownUntil) continue;
    const cur = c[i];
    const at = Math.max(atr[i], cur.close * 0.0025);
    const span = Math.max(cur.high - cur.low, cur.close * 0.0002);

    const w6 = c.slice(i - 6, i);
    const w12 = c.slice(i - 12, i);
    const w32 = c.slice(Math.max(0, i - 32), i);

    const boxH = Math.max(...w12.map((x) => x.high));
    const boxL = Math.min(...w12.map((x) => x.low));
    const shelfH6 = Math.max(...w6.map((x) => x.high));
    const shelfL6 = Math.min(...w6.map((x) => x.low));
    const max32 = Math.max(...w32.map((x) => x.high));
    const min32 = Math.min(...w32.map((x) => x.low));
    const span32 = Math.max(1e-9, max32 - min32);

    const compRatio = (boxH - boxL) / span32;
    const rngLvl = compRatio <= 0.26 ? 5 : compRatio <= 0.36 ? 4 : compRatio <= 0.48 ? 3 : 2;

    const medTrd = Math.max(1, median(w12.map((x) => x.trades || 1)));
    const tpsJump = (cur.trades || medTrd) / medTrd;
    const medVol = Math.max(1e-9, median(w12.map((x) => x.vol)));
    const volRatio = cur.vol / medVol;

    let d4 = 0, v4 = 0, posBars = 0;
    for (let k = i - 3; k <= i; k++) {
      const delta = 2 * c[k].buyVol - c[k].vol;
      d4 += delta;
      v4 += Math.max(1e-9, c[k].vol);
      if (delta > 0) posBars++;
    }
    const cvdPct = (d4 / v4) * 100;

    const expUsd = ((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000;
    const expBtc = sym === 'BTCUSDT' ? expUsd : ((rf[i] - rs[i]) / Math.max(1e-9, rs[i])) * 1000;
    const isTail = i >= c.length - H - 12;

    const upperWick = (cur.high - Math.max(cur.open, cur.close)) / span;
    const lowerWick = (Math.min(cur.open, cur.close) - cur.low) / span;
    const closePos = (cur.close - cur.low) / span;

    const sweepUp = Math.min(cur.low, c[i - 1].low) < boxL * 0.9992 && cur.close > boxL && cur.close > cur.open;
    const isFallingKnife =
      (e9[i] < e21[i] * 0.994 && e21[i] < e50[i] * 0.992 && expBtc < -3.0 && !sweepUp) ||
      (isTail && easSnap && easLsrVal >= 1.95 && easOiTr <= 0 && expBtc <= 0);

    // 3 Gavetas de Raiz (E1 / E2 / E3)
    const releaseUp = rngLvl >= 3 && cur.close > boxH && cur.open <= boxH * 1.005;
    const e1WaveStart = !isFallingKnife && rsi[i] < 74 && (releaseUp || sweepUp) && (tpsJump >= 1.12 || volRatio >= 1.08);

    const e2Pullback =
      !isFallingKnife &&
      e21[i] > e50[i] * 1.001 &&
      expBtc > 0 &&
      cur.low <= e21[i] * 1.008 &&
      cur.close >= e21[i] * 0.999 &&
      cur.close > cur.open &&
      rsi[i] >= 40 &&
      rsi[i] <= 65 &&
      (cvdPct >= 1.0 || tpsJump >= 1.20);

    const hadPriorImpulse = span32 >= at * 5.2 && shelfL6 > min32 * 1.012 && (shelfH6 - shelfL6) <= span32 * 0.46;
    const e3NewOpp =
      !isFallingKnife &&
      hadPriorImpulse &&
      cur.close > shelfH6 &&
      cur.close > cur.open &&
      rsi[i] >= 36 &&
      rsi[i] <= 66 &&
      (tpsJump >= 1.22 || cvdPct >= 1.2);

    const hftWake = !isFallingKnife && rsi[i] < 74 && cur.close > cur.open && tpsJump >= 1.45 && cvdPct >= 1.8;

    // 4) Candidata Contrastiva de Armadilha de Topo (Falso rompimento / esticado / pavio de rejeição)
    // Só será salva se de fato bater Stop (isRealTrap && !yWin), ensinando o ML a punir topos esticados!
    const distFromBoxLowAtr = Math.max(0, (cur.close - boxL) / at);
    const trapProbe =
      cur.close > cur.open &&
      (tpsJump >= 1.30 || volRatio >= 1.20) &&
      (rsi[i] >= 69 || distFromBoxLowAtr >= 1.85 || upperWick >= 0.42);

    const hasRootTrigger = e1WaveStart || e2Pullback || e3NewOpp || hftWake;
    if (!hasRootTrigger && !trapProbe) continue;

    const bucket = e3NewOpp
      ? 'E3_NEW_OPPORTUNITY'
      : (e1WaveStart ? 'E1_WAVE_START' : (e2Pullback ? 'E2_PULLBACK' : (hasRootTrigger ? 'E1_WAVE_START' : 'TRAP_PROBE')));

    const oiBull = isTail && easSnap ? easOiTr > 0 : (volRatio >= 1.15 && cvdPct >= 1.6);
    const lsrBull = isTail && easSnap ? (easLsrTr < 0 || easLsrVal <= 1.15) : (cvdPct >= 1.5 && rsi[i] <= 69);

    const structBaseLow = (e2Pullback || e3NewOpp) ? Math.max(boxL, Math.min(shelfL6, e21[i])) : boxL;
    const distBaseAtr = Math.max(0, (cur.close - structBaseLow) / at);
    const roomAtr = max32 > cur.close * 1.003 ? (max32 - cur.close) / at : 3.2;
    const emaScore = (cur.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 2 : -2);
    const btcBar = btcMap.get(cur.time);
    const btcPrev = btcMap.get(c[i - 4]?.time);
    const btcOk = !btcBar || !btcPrev || ((btcBar.close - btcPrev.close) / btcPrev.close) > -0.009 || expBtc > 2.2;

    const vec16 = encodeTrainerVec16(
      {
        oiBull, cvdPct, lsrBull, rngLvl, tpsJump, posBars, expBtc,
        sweepUp: Boolean(sweepUp || e2Pullback),
        lowerWick,
        releaseUp: Boolean(releaseUp || e3NewOpp),
        closePos, upperWick, distBaseAtr, expUsd, rsi, i, btcOk, roomAtr, volRatio, emaScore
      },
      clamp
    );

    const entry = cur.close;
    const risk = Math.max(at * 0.65, entry * 0.0035, Math.min(at * 2.1, entry - Math.min(cur.low, structBaseLow) + at * 0.15));
    const stop = entry - risk;
    const liq1 = entry + risk * 1.55;
    let hitStop = false, hitBe = false, maxH = entry, minL = entry;

    for (let k = i + 1; k <= i + H; k++) {
      const fk = c[k];
      if (!hitBe && fk.low < minL) minL = fk.low;
      if (!hitBe && fk.low <= stop) { hitStop = true; break; }
      if (!hitBe && fk.high >= liq1) hitBe = true;
      if (fk.high > maxH) maxH = fk.high;
    }

    const mfePct = Number((((maxH - entry) / entry) * 100).toFixed(2));
    const maePct = Number((((entry - minL) / entry) * 100).toFixed(2));
    const netPct = hitStop
      ? Number(((-risk / entry) * 100 - ROUNDTRIP_COST_PCT).toFixed(2))
      : Number(((hitBe ? mfePct * 0.68 : ((c[i + H].close - entry) / entry) * 100) - ROUNDTRIP_COST_PCT).toFixed(2));

    const yWin = (!hitStop && hitBe && mfePct >= minWinMfe && netPct > 0.35) ? 1 : 0;
    const yMega = (!hitStop && mfePct >= minMegaMfe) ? 1 : 0;
    const isRealTrap = Boolean(hitStop || maePct >= 2.2 || netPct <= -1.35);

    // Sonda de armadilha (trapProbe sem gatilho raiz) SÓ entra se realmente falhou (TRAP_LOSS)!
    if (!hasRootTrigger && (!isRealTrap || yWin === 1)) {
      cooldownUntil = i + 3;
      continue;
    }

    // Barreira contrastiva pura: descarta 100% dos SCRATCHES mornos
    if (!yWin && !isRealTrap) {
      cooldownUntil = i + 3;
      continue;
    }

    const sampleId = `${sym}_${tf}_${cur.time}`;
    if (isIdDeleted(curation?.deletedIds, sampleId)) continue;

    samples.push({
      id: sampleId,
      symbol: sym,
      tf,
      bucket,
      candle_time: cur.time,
      entry_price: entry,
      mfe_pct: mfePct,
      mae_pct: maePct,
      net_pct: netPct,
      y_win: yWin,
      y_mega: yMega,
      label: yMega ? 'MEGA_40_50' : (yWin ? 'WIN' : 'TRAP_LOSS'),
      sampleWeight: yMega ? 1.35 : (isRealTrap ? 1.15 : 1.0),
      vec16
    });
    cooldownUntil = i + 5;
  }
  return samples;
}

/* =========================================================================
 * 4. SPLIT CRONOLÓGICO COM EMBARGO TEMPORAL & SGD 16D SIMÉTRICO (ANTI-ML-100%)
 * ========================================================================= */
function splitDatasetWithTemporalEmbargo(dataset) {
  const n = dataset.length;
  const oosStartIdx = Math.min(n - 3, Math.max(12, Math.floor(n * 0.70)));
  const testSet = dataset.slice(oosStartIdx);
  const firstOosTime = testSet[0]?.candle_time || Infinity;

  const maxTrainCap = Math.max(10, Math.floor(n * 0.70) - Math.max(2, Math.ceil(n * 0.04)));
  const embargoed = dataset.slice(0, oosStartIdx).filter((s) => {
    const tfKey = String(s.tf || '15m').toLowerCase();
    const horizonSec = (HORIZON_BY_TF[tfKey] || 48) * (TF_SEC[tfKey] || 900);
    return (Number(s.candle_time) || 0) + horizonSec <= firstOosTime;
  });

  const trainSet = embargoed.length >= 10
    ? embargoed.slice(0, maxTrainCap)
    : dataset.slice(0, Math.min(maxTrainCap, Math.max(10, oosStartIdx - 2)));

  return { trainSet, testSet };
}

function trainLogisticHead(trainSet, testSet, targetKey = 'y_win') {
  const w = new Array(16).fill(0);
  let b = 0;
  const totalTr = Math.max(1, trainSet.length);
  const posCnt = Math.max(1, trainSet.filter((s) => s[targetKey] === 1).length);
  const negCnt = Math.max(1, totalTr - posCnt);

  // Balanceamento simétrico real: impede que 95% de GOLD positivos esmaguem os TRAP_LOSS
  const posWeight = Math.min(4.5, Math.max(0.35, totalTr / (2 * posCnt)));
  const negWeight = Math.min(4.5, Math.max(0.35, totalTr / (2 * negCnt)));

  const calcLoss = (arr) => {
    if (!arr.length) return 0.6931;
    let sum = 0;
    for (const s of arr) {
      const p = Math.min(0.999, Math.max(0.001, sigmoid(dot(w, s.vec16, b))));
      sum += -(s[targetKey] ? Math.log(p) : Math.log(1 - p));
    }
    return Number((sum / arr.length).toFixed(4));
  };

  const lossBefore = calcLoss(testSet);
  for (let ep = 0; ep < 240; ep++) {
    const lr = 0.048 / (1 + ep * 0.014);
    for (const s of trainSet) {
      const y = s[targetKey] ? 1 : 0;
      const p = sigmoid(dot(w, s.vec16, b));
      const curateBoost = Math.min(1.65, Math.max(0.8, Number(s.sampleWeight) || 1.0));
      const classW = y === 1 ? posWeight : negWeight;
      const err = (p - y) * classW * curateBoost;
      b -= lr * (err + 0.012 * b);
      for (let j = 0; j < 16; j++) {
        w[j] -= lr * (err * (Number(s.vec16[j]) || 0) + 0.016 * w[j]);
      }
    }
  }
  const lossAfter = calcLoss(testSet);

  let correct = 0, baseWins = 0, mlSelected = 0, mlWins = 0;
  let oosPos = 0, oosNeg = 0;
  for (const s of testSet) {
    const y = s[targetKey] ? 1 : 0;
    if (y === 1) { baseWins++; oosPos++; } else { oosNeg++; }
    const p = sigmoid(dot(w, s.vec16, b));
    if ((p >= 0.52 ? 1 : 0) === y) correct++;
    if (p >= 0.58) {
      mlSelected++;
      if (y === 1) mlWins++;
    }
  }
  const baseWr = testSet.length ? Math.round((baseWins / testSet.length) * 100) : 0;
  const mlWr = mlSelected >= 3 ? Math.round((mlWins / mlSelected) * 100) : baseWr;

  return {
    weights: w.map((n) => Number(n.toFixed(4))),
    bias: Number(b.toFixed(4)),
    lossBefore,
    lossAfter,
    oosAccuracyPct: testSet.length ? Math.round((correct / testSet.length) * 100) : 0,
    baseOosWinRatePct: baseWr,
    mlOosWinRatePct: mlWr,
    oosLiftPct: mlWr - baseWr,
    oosSelectedCount: mlSelected,
    trainPosCount: posCnt,
    trainNegCount: negCnt,
    oosPosCount: oosPos,
    oosNegCount: oosNeg,
    isBalanced: negCnt >= Math.max(5, Math.floor(totalTr * 0.20))
  };
}

function unpackCoinsFromLatest(latestCloud) {
  const out = {};
  if (!latestCloud || typeof latestCloud !== 'object') return out;
  const direct = latestCloud.coins || latestCloud.data || {};
  for (const [k, v] of Object.entries(direct)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k.toUpperCase()] = v;
  }
  const mat = latestCloud.matrix;
  if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
    const idx = {};
    mat.cols.forEach((c, i) => { idx[c] = i; });
    for (const [symRaw, row] of Object.entries(mat.rows)) {

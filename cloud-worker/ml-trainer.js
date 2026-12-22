/**
 * TREINADOR REAL DE MACHINE LEARNING 16D MULTI-ESTRATÉGIA (E1 / E2 / E3) — cloud-worker/ml-trainer.js (v2.2.1)
 * Node.js 20 Puro (Zero npm install!) | Sincronizado c/ ml_curation_vault + 3 Cérebros + Zero Falsos Traps
 *
 * O que mudou na v2.2.1:
 *  1. FIX FALSOS TRAP_LOSS EM MEGA-ONDAS (FRAX +65%, ARK +27%, INIT +26%):
 *     - Exige prejuízo real efetivo (`netPct <= -0.5%` e `mfePct < 6.0%`) para gravar `TRAP_LOSS`,
 *       impedindo que oscilações de `maePct >= 2.2%` em ondas vencedoras entrem como `y_win = 0`.
 *  2. EXPURGO AUTOMÁTICO DE FALSOS NEGATIVOS LEGADOS:
 *     - `isCleanContrastiveSample` filtra na leitura do Supabase/Firebase qualquer `TRAP_LOSS` antigo
 *       com `net_pct > -0.5` ou `mfe_pct >= 6.0` (e anomalias `mae_pct > 35%`), limpando `ml_dataset_compact`
 *       e os pesos de `E1`, `E2` e `E3` automaticamente.
 *  3. PRESERVA 100% DA v2.2.0:
 *     - 3 cérebros independentes (`modelsByStrategy: { E1, E2, E3 }`), balanceamento simétrico 2,2x,
 *       embargo temporal no OOS, dedupe anti-Postgres 21000, custos 0,15% e fallback Binance/Bybit/OKX.
 */
'use strict';

const { encodeTrainerVec16 } = require('../js/ml/feature-vec16.js');

const VERSION = '2.2.2';
const {readClosedPaperHistory} = require('../js/core/paper-account-ledger.js');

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
const BYBIT_TF = Object.freeze({ '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D' });
const OKX_TF = Object.freeze({ '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '1d': '1D' });
const HORIZON_BY_TF = Object.freeze({ '5m': 48, '15m': 48, '1h': 36, '4h': 36 });
const VALID_SQL_TFS = new Set(['1m', '5m', '15m', '30m', '1h', '4h', '1d']);
const ROUNDTRIP_COST_PCT = 0.15;

const STRATEGY_META = Object.freeze({
  E1: { id: 'E1_WAVE_START', label: '🚀 E1 · Início da Arrancada (Raiz)' },
  E2: { id: 'E2_PULLBACK', label: '🔄 E2 · Pullback / Reload LPS' },
  E3: { id: 'E3_NEW_OPPORTUNITY', label: '🎯 E3 · 2ª Pernada / Nova Caixa' }
});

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
const isNumericValue = (value) => (
  (typeof value === 'number' && Number.isFinite(value)) ||
  (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
);
const isValidVec16 = (v) => Array.isArray(v) && v.length === 16 && v.every(isNumericValue);

// Training features must be captured before entry; never synthesize them from a closed-trade label.
function resolveEntryVec16(sample) {
  return isValidVec16(sample?.vec16) ? sample.vec16.map((value) => Number(value)) : null;
}

// Cloud history is eligible only when every required field was actually recorded.
// Never replace missing execution metadata or excursions with guessed defaults.
function resolveCloudHistoryTrainingInputs(sample) {
  if (!sample || typeof sample !== 'object') return null;
  const entryPrice = Number(sample.entry);
  const openedSec = Number(sample.openedSec);
  const timeframe = String(sample.tf || sample.profileTimeframe || '').toLowerCase();
  const roePct = Number(sample.roePct);
  const mfePct = Number(sample.mfePct);
  const maeRaw = Number(sample.maePct);
  const netPct = Number(sample.netPct);
  const vec16 = resolveEntryVec16(sample);
  if (
    !String(sample.id || '').trim() ||
    !String(sample.symbol || '').trim() ||
    !isNumericValue(sample.entry) || !Number.isFinite(entryPrice) || entryPrice <= 0 ||
    !isNumericValue(sample.openedSec) || !Number.isFinite(openedSec) || openedSec <= 0 ||
    !VALID_SQL_TFS.has(timeframe) ||
    !isNumericValue(sample.roePct) || !Number.isFinite(roePct) ||
    !isNumericValue(sample.mfePct) || !Number.isFinite(mfePct) || mfePct < 0 ||
    !isNumericValue(sample.maePct) || !Number.isFinite(maeRaw) ||
    !isNumericValue(sample.netPct) || !Number.isFinite(netPct) ||
    !vec16
  ) return null;
  return {
    entryPrice,
    openedSec,
    timeframe,
    roePct,
    mfePct,
    maePct: Math.abs(maeRaw),
    netPct,
    vec16
  };
}

function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] [${tag}] ${msg}`);
}

/* =========================================================================
 * 1. CLIENTES REST FIREBASE, SUPABASE & KLINES RESILIENTES (4 FONTES)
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
  const r = await fetch(`${FIREBASE_DB_URL}/encryptos_v5${cleanPath?'/'+cleanPath:''}.json${auth}`, {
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

function dedupeRowsById(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const byId = new Map();
  for (const row of rows) {
    if (!row || !row.id) continue;
    const key = String(row.id);
    const prev = byId.get(key);
    if (!prev || (Number(row.sampleWeight) || 1) >= (Number(prev.sampleWeight) || 1)) {
      byId.set(key, row);
    }
  }
  return Array.from(byId.values());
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
    mae_pct: Number((Number(s.mae_pct) || 0).toFixed(2)),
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
  const payload = table === 'ml_samples'
    ? dedupeRowsById(rows).map(sanitizeSqlSampleRow)
    : rows;
  if (!payload.length) return { ok: false, count: 0 };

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
  return { ok: true, count: payload.length };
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

function estimateBuyVol(open, high, low, close, vol) {
  const span = high - low;
  const frac = span > 0 ? Math.max(0.24, Math.min(0.76, (close - low) / span)) : (close >= open ? 0.54 : 0.46);
  return vol * frac;
}

async function fetchKlinesVision(sym, tf, limit = 320) {
  const cleanSym = String(sym || '').toUpperCase();
  const baseAsset = cleanSym.replace(/USDT$/, '');

  const binanceUrls = [
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(cleanSym)}&interval=${tf}&limit=${limit}`,
    `https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(cleanSym)}&interval=${tf}&limit=${limit}`
  ];
  for (const u of binanceUrls) {
    try {
      const r = await fetch(u);
      if (!r.ok) continue;
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 60) {
        return arr.map((k) => {
          const open = +k[1], high = +k[2], low = +k[3], close = +k[4];
          const vol = +k[7] || (+k[5] * close);
          return {
            time: Math.floor(Number(k[0]) / 1000),
            open,
            high,
            low,
            close,
            vol,
            trades: +k[8] || 0,
            buyVol: +k[10] || estimateBuyVol(open, high, low, close, vol)
          };
        });
      }
    } catch (_) {}
  }

  const bybitInt = BYBIT_TF[tf];
  if (bybitInt) {
    try {
      const r = await fetch(
        `https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(cleanSym)}&interval=${bybitInt}&limit=${Math.min(320, limit)}`
      );
      if (r.ok) {
        const d = await r.json();
        const list = d?.result?.list;
        if (Array.isArray(list) && list.length >= 60) {
          return list.slice().reverse().map((k) => {
            const open = +k[1], high = +k[2], low = +k[3], close = +k[4];
            const vol = +k[6] || (+k[5] * close);
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open,
              high,
              low,
              close,
              vol,
              trades: 0,
              buyVol: estimateBuyVol(open, high, low, close, vol)
            };
          });
        }
      }
    } catch (_) {}
  }

  const okxBar = OKX_TF[tf];
  if (okxBar && baseAsset) {
    try {
      const r = await fetch(
        `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(`${baseAsset}-USDT-SWAP`)}&bar=${okxBar}&limit=${Math.min(300, limit)}`
      );
      if (r.ok) {
        const d = await r.json();
        const list = d?.data;
        if (Array.isArray(list) && list.length >= 60) {
          return list.slice().reverse().map((k) => {
            const open = +k[1], high = +k[2], low = +k[3], close = +k[4];
            const vol = +k[7] || (+k[5] * close);
            return {
              time: Math.floor(Number(k[0]) / 1000),
              open,
              high,
              low,
              close,
              vol,
              trades: 0,
              buyVol: estimateBuyVol(open, high, low, close, vol)
            };
          });
        }
      }
    } catch (_) {}
  }

  return null;
}

/* =========================================================================
 * 2. CLASSIFICAÇÃO POR ESTRATÉGIA (E1 / E2 / E3), CURADORIA & EXPURGO
 * ========================================================================= */
function classifyStrategyBucketFromSample(row) {
  const b = String(row?.bucket || '').toUpperCase();
  if (b === 'E1' || b === 'E1_WAVE_START') return 'E1';
  if (b === 'E2' || b === 'E2_PULLBACK') return 'E2';
  if (b === 'E3' || b === 'E3_NEW_OPPORTUNITY') return 'E3';

  const v = Array.isArray(row?.vec16) ? row.vec16 : null;
  if (!v || v.length !== 16) return 'E1';

  const comp = Number(v[2]) || 0;      // Compressao_R3_R5
  const sweep = Number(v[6]) || 0;     // Sweep_Reload_LPS
  const release = Number(v[7]) || 0;   // Saida_Caixa_SOS
  const expUsd = Number(v[10]) || 0;   // Aceleracao_EXP_USD
  const ema = Number(v[15]) || 0;      // Alinhamento_EMAs

  // E3 (2ª Pernada / Nova Caixa): moeda já em tendência/destaque (EMAs alinhadas + caixa R3–R5 ou saída acelerada)
  if (comp >= 0.30 && ema >= 0.33 && (expUsd >= 0.30 || release >= 0.35)) {
    return 'E3';
  }
  // E2 (Pullback / Reload): tendência já ativa (EMAs >= 0.33) sem caixa longa ou com toque de reload
  if (ema >= 0.33 && (comp < 0.30 || sweep >= 0.45)) {
    return 'E2';
  }
  // E1 (Início da Arrancada / Raiz): EMAs virando da base, Spring de fundo ou caixa primária silenciosa
  return 'E1';
}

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

// A manual approval must represent a reconstructable, real-price sample.
// Legacy forensic rows with entryPrice=0 are observations, not executable trades.
function isValidCuratedApproval(sample) {
  if (!sample || typeof sample !== 'object') return false;
  const status = String(sample.status || '').toUpperCase();
  const tf = String(sample.tf || '').toLowerCase();
  const entryPrice = Number(sample.entryPrice);
  // Only the original entry timestamp is valid; savedAt is a curation/persistence timestamp.
  const timeRaw = sample.timeSec;
  const timeSec = Number(timeRaw);
  const mfe = Number(sample.mfePct);
  const mae = Number(sample.maePct);
  const net = Number(sample.netPct);
  return Boolean(
    String(sample.id || '').trim() &&
    String(sample.symbol || '').trim() &&
    (status === 'GOLD' || status === 'TRAP_VETO') &&
    VALID_SQL_TFS.has(tf) &&
    isNumericValue(sample.entryPrice) && entryPrice > 0 &&
    isNumericValue(timeRaw) && Number.isFinite(timeSec) && timeSec > 0 &&
    isNumericValue(sample.mfePct) && mfe >= 0 &&
    isNumericValue(sample.maePct) && mae >= 0 &&
    isNumericValue(sample.netPct) && Number.isFinite(net) &&
    isValidVec16(sample.vec16)
  );
}

function isCloudWorkerHistoryId(rawId) {
  return /^TG_[A-Z0-9]+_\d+$/i.test(String(rawId || '').trim());
}

// Tracker ranks are observation, not executed Paper outcomes. Exclude
// them also on re-import from prior compact/Supabase/curation copies.
function isTrackerObservationId(rawId) {
  return /^TOP3_/i.test(String(rawId || '').trim());
}
function requiresLedgerProvenance(rawId) {
  return isCloudWorkerHistoryId(rawId) || /^PAPER_[A-Z0-9]+$/i.test(String(rawId || '').trim());
}
function isIdDeleted(deletedMap, rawId) {
  if (!deletedMap || !rawId) return false;
  const s = String(rawId);
  const stripped = s.replace(/^TOP3_/, '');
  return Boolean(deletedMap[s] || deletedMap[stripped] || deletedMap[`TOP3_${stripped}`]);
}

function buildNeuralVaultTrainingRow(v, vaultKey, deletedIds = {}) {
  if (!v || typeof v !== 'object' || !v.symbol || !isValidVec16(v.vec16)) return null;
  const id = String(v.id || vaultKey || '');
  const tf = String(v.tf || '').toLowerCase();
  const candleTime = Number(v.time);
  const entryPrice = Number(v.entryPrice);
  const mfe = Number(v.mfePct);
  const mae = Number(v.maePct);
  const realizedNet = Number(v.realizedNetPct);
  const realizedTradeId = String(v.realizedTradeId || '').trim();
  const resultProvenance = String(v.resultProvenance || '').toUpperCase();

  // Forensic Pattern Vault rows are not executed trades: their netPct may be
  // derived from MFE/MAE. Admit only an independently traceable realized ledger result.
  if (
    !id || isIdDeleted(deletedIds, id) ||
    resultProvenance !== 'REALIZED_TRADE_LEDGER' || !realizedTradeId ||
    !VALID_SQL_TFS.has(tf) ||
    !Number.isFinite(candleTime) || candleTime <= 0 ||
    !Number.isFinite(entryPrice) || entryPrice <= 0 ||
    !isNumericValue(v.mfePct) || !Number.isFinite(mfe) || mfe < 0 ||
    !isNumericValue(v.maePct) || !Number.isFinite(mae) || mae < 0 ||
    !isNumericValue(v.realizedNetPct) || !Number.isFinite(realizedNet)
  ) return null;

  // Financial win/loss is determined by realized net, not a forensic label/type.
  const isTrap = realizedNet <= 0;
  const isMega = !isTrap && (v.kind === 'MEGA_ROOT' || mfe >= 18);
  return {
    id,
    symbol: String(v.symbol).toUpperCase(),
    tf,
    bucket: v.bucket || null,
    candle_time: candleTime,
    entry_price: entryPrice,
    mfe_pct: mfe,
    mae_pct: Math.abs(mae),
    net_pct: realizedNet,
    y_win: isTrap ? 0 : 1,
    y_mega: isMega ? 1 : 0,
    label: isTrap ? 'TRAP_LOSS' : (isMega ? 'MEGA_40_50' : 'WIN'),
    sampleWeight: isTrap ? 2.0 : (v.isGold ? 2.0 : 1.4),
    vec16: v.vec16
  };
}

function collectRejectedNeuralVaultIds(neuralVault, deletedIds = {}) {
  const rejectedIds = new Set();
  if (!neuralVault || typeof neuralVault !== 'object') return rejectedIds;
  for (const [vaultKey, record] of Object.entries(neuralVault)) {
    const id = String(record?.id || vaultKey || '').trim();
    if (!id) continue;
    if (!buildNeuralVaultTrainingRow(record, vaultKey, deletedIds)) rejectedIds.add(id);
  }
  return rejectedIds;
}

function isRejectedPersistedNeuralVaultCopy(row, rejectedIds) {
  return Boolean(row && rejectedIds instanceof Set && rejectedIds.has(String(row.id || '').trim()));
}

function collectRejectedCuratedApprovalIds(approvedById) {
  const rejectedIds = new Set();
  if (!approvedById || typeof approvedById !== 'object') return rejectedIds;
  for (const [approvalKey, approval] of Object.entries(approvedById)) {
    const id = String(approval?.id || approvalKey || '').trim();
    if (!id) continue;
    if (!isValidCuratedApproval(approval)) rejectedIds.add(id);
  }
  return rejectedIds;
}

function isRejectedPersistedCuratedCopy(row, rejectedIds) {
  return Boolean(row && rejectedIds instanceof Set && rejectedIds.has(String(row.id || '').trim()));
}

function minCleanMfeForTf(tf, base15mMfe = 2.5) {
  if (tf === '5m') return Math.max(1.8, Number((base15mMfe * 0.72).toFixed(2)));
  if (tf === '15m') return Math.max(1.8, base15mMfe);
  if (tf === '1h') return Math.max(3.6, Number((base15mMfe * 1.48).toFixed(2)));
  if (tf === '4h') return Math.max(5.0, Number((base15mMfe * 2.0).toFixed(2)));
  return base15mMfe;
}

function isFalsePositiveTrapRow(row) {
  if (!row || Number(row.y_win) !== 0) return false;
  const mfe = Number(row.mfe_pct) || 0;
  const hasNet = row.net_pct !== undefined && row.net_pct !== null && Number.isFinite(Number(row.net_pct));
  const net = hasNet ? Number(row.net_pct) : 0;
  // Expurga falsos TRAP_LOSS que na verdade lucraram ou dispararam >= +6% (ex: FRAX +65%, ARK +27%)
  return Boolean((hasNet && net > -0.5) || mfe >= 6.0);
}

function isCleanContrastiveSample(row, curation) {
  if (!row || !row.id || isTrackerObservationId(row.id) || !row.symbol || !isValidVec16(row.vec16)) return false;
  if (
    !isNumericValue(row.entry_price) || Number(row.entry_price) <= 0 ||
    !isNumericValue(row.candle_time) || Number(row.candle_time) <= 0 ||
    !isNumericValue(row.mfe_pct) || Number(row.mfe_pct) < 0 ||
    !isNumericValue(row.mae_pct) || Number(row.mae_pct) < 0 ||
    !isNumericValue(row.net_pct)
  ) return false;
  const sym = String(row.symbol).toUpperCase();
  if (NO_SURF_SYMBOLS.has(sym)) return false;
  if (isIdDeleted(curation.deletedIds, row.id)) return false;

  // Do not train on synthetic placeholder prices/timestamps from incomplete forensics.
  const entryPrice = Number(row.entry_price);
  const candleTime = Number(row.candle_time);
  if (!Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(candleTime) || candleTime <= 0) return false;

  const mae = Math.abs(Number(row.mae_pct) || 0);
  if (mae > 35) return false;

  if (curation.approvedById[row.id] && !requiresLedgerProvenance(row.id)) return isValidCuratedApproval(curation.approvedById[row.id]);

  const lbl = String(row.label || '').toUpperCase();
  if (lbl === 'SCRATCH' || lbl === 'BE_SCRATCH' || lbl === 'TRACKING') return false;

  const mfe = Number(row.mfe_pct) || 0;
  const net = Number(row.net_pct) || 0;
  const reqMfe = minCleanMfeForTf(String(row.tf || '15m').toLowerCase(), curation.minCleanMfePct);

  const isCleanWin = Number(row.y_win) === 1 && mfe >= reqMfe && net >= 0.35;
  const isCleanTrap =
    Number(row.y_win) === 0 &&
    !isFalsePositiveTrapRow(row) &&
    (lbl === 'TRAP_LOSS' || lbl === 'LOSS_TRAP' || mae >= 2.0 || net <= -1.25);
  return isCleanWin || isCleanTrap;
}

/* =========================================================================
 * 3. MINERAÇÃO CAUSAL CONTRASTIVA NAS 3 ESTRATÉGIAS (E1 / E2 / E3 + TRAPS)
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

function calcMedian(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function mineCausalSamplesForTf(sym, tf, c, btcC, _easSnap, curation) {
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

    const medTrd = Math.max(1, calcMedian(w12.map((x) => x.trades || 0)));
    const medVol = Math.max(1e-9, calcMedian(w12.map((x) => x.vol || 0)));
    const volRatio = cur.vol / medVol;
    const tpsJump = (cur.trades > 0 && medTrd > 1) ? (cur.trades / medTrd) : volRatio;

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

    const upperWick = (cur.high - Math.max(cur.open, cur.close)) / span;
    const lowerWick = (Math.min(cur.open, cur.close) - cur.low) / span;
    const closePos = (cur.close - cur.low) / span;
    const rawDistBase = Math.max(0, (cur.close - boxL) / at);

    // 1) E1 — Início da Arrancada (inclui Spring silencioso colado na base mesmo c/ TPS calmo ou EMAs virando!)
    const sweepUp = Math.min(cur.low, c[i - 1].low) < boxL * 0.9992 && cur.close > boxL && cur.close > cur.open;
    const releaseUp = rngLvl >= 3 && cur.close > boxH && cur.open <= boxH * 1.005;
    const quietBaseSpring = sweepUp && rawDistBase <= 1.25 && rsi[i] >= 32 && rsi[i] <= 58;
    const quietBaseBreak = releaseUp && rawDistBase <= 1.25 && rsi[i] >= 36 && rsi[i] <= 62 && (tpsJump >= 0.88 || volRatio >= 0.95);
    const e1WaveStart = quietBaseSpring || quietBaseBreak || ((releaseUp || sweepUp) && (tpsJump >= 1.12 || volRatio >= 1.12 || cvdPct >= 0.8));

    // 2) E2 — Pullback / Reload LPS em tendência ativa (moeda já em destaque recuando na EMA21)
    const e2Pullback =
      e21[i] > e50[i] * 1.001 &&
      expBtc > 0 &&
      cur.low <= e21[i] * 1.009 &&
      cur.close >= e21[i] * 0.998 &&
      cur.close > cur.open &&
      rsi[i] >= 38 &&
      rsi[i] <= 65 &&
      (cvdPct >= 0.6 || tpsJump >= 1.15);

    // 3) E3 — 2ª Pernada / Nova Oportunidade (pós-1º tiro, fundo mais alto, nova caixa rompendo teto)
    const hadPriorImpulse = span32 >= at * 5.0 && shelfL6 > min32 * 1.012 && (shelfH6 - shelfL6) <= span32 * 0.46;
    const e3NewOpp =
      hadPriorImpulse &&
      cur.close > shelfH6 &&
      cur.close > cur.open &&
      rsi[i] >= 38 &&
      rsi[i] <= 66 &&
      (tpsJump >= 1.15 || cvdPct >= 1.0);

    const hftWake = cur.close > cur.open && tpsJump >= 1.45 && cvdPct >= 2.0;

    // Sonda de Armadilha Esticada (p/ treinar contraste contra topos falsos como FRAX/DODOX/ARK)
    const retailTrapProbe =
      cur.close > cur.open &&
      tpsJump >= 1.20 &&
      (rawDistBase >= 1.85 || rsi[i] >= 67 || (upperWick >= 0.40 && rawDistBase >= 1.35));

    // Historical samples may use only candle-aligned features. The current Firebase
    // snapshot is not timestamp-aligned with old candles and must not leak into training.
    const isFallingKnife =
      e9[i] < e21[i] * 0.994 && e21[i] < e50[i] * 0.992 && expBtc < -3.0 && !sweepUp;

    const isRootCandidate = !isFallingKnife && rsi[i] < 76 && (e1WaveStart || e2Pullback || e3NewOpp || hftWake);
    if (!isRootCandidate && !retailTrapProbe) continue;

    const bucket = !isRootCandidate
      ? 'RETAIL_TRAP_PROBE'
      : (e3NewOpp ? 'E3_NEW_OPPORTUNITY' : (e2Pullback ? 'E2_PULLBACK' : 'E1_WAVE_START'));

    const oiBull = volRatio >= 1.15 && cvdPct >= 1.2;
    const lsrBull = cvdPct >= 1.2 && rsi[i] <= 68;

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

    const yWin = (isRootCandidate && !hitStop && hitBe && mfePct >= minWinMfe && netPct > 0.35) ? 1 : 0;
    const yMega = (yWin === 1 && mfePct >= minMegaMfe) ? 1 : 0;

    // Fix v2.2.1: Armadilha real exige prejuízo efetivo (netPct <= -0.5%) e ausência de onda forte (mfePct < 6%)
    const isRealTrap = Boolean(
      netPct <= -0.5 &&
      mfePct < 6.0 &&
      (hitStop || (netPct <= -1.25 && maePct >= 2.0 && mfePct < 4.5))
    );

    if (!isRootCandidate && !isRealTrap) {
      cooldownUntil = i + 2;
      continue;
    }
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
      sampleWeight: yMega ? 1.45 : (yWin ? 1.0 : 1.15),
      vec16
    });
    cooldownUntil = i + 5;
  }
  return samples;
}

/* =========================================================================
 * 4. BALANCEAMENTO SIMÉTRICO (2,2x), EMBARGO TEMPORAL & 3 CÉREBROS (E1/E2/E3)
 * ========================================================================= */
function rebalanceContrastiveDataset(sortedDataset, maxRatio = 2.2) {
  const pos = sortedDataset.filter((s) => Number(s.y_win) === 1);
  const neg = sortedDataset.filter((s) => Number(s.y_win) === 0);

  const pickBest = (arr, limit) => arr
    .slice()
    .sort((a, b) => ((b.sampleWeight || 1) - (a.sampleWeight || 1)) || (b.candle_time - a.candle_time))
    .slice(0, limit);

  if (neg.length >= 10 && pos.length > Math.round(neg.length * maxRatio)) {
    const keptPos = pickBest(pos, Math.round(neg.length * maxRatio));
    return [...keptPos, ...neg].sort((a, b) => a.candle_time - b.candle_time);
  }
  if (pos.length >= 10 && neg.length > Math.round(pos.length * maxRatio)) {
    const keptNeg = pickBest(neg, Math.round(pos.length * maxRatio));
    return [...pos, ...keptNeg].sort((a, b) => a.candle_time - b.candle_time);
  }
  return sortedDataset;
}

function buildBalancedCompactSlice(sortedDataset, cap = 700) {
  const neg = sortedDataset.filter((s) => Number(s.y_win) === 0);
  const pos = sortedDataset.filter((s) => Number(s.y_win) === 1);
  const targetNeg = Math.min(neg.length, Math.max(Math.round(cap * 0.42), cap - pos.length));
  const targetPos = Math.min(pos.length, Math.max(0, cap - targetNeg));
  return [...neg.slice(-targetNeg), ...pos.slice(-targetPos)]
    .sort((a, b) => a.candle_time - b.candle_time)
    .map(sanitizeSqlSampleRow);
}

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
  const trainTotal = Math.max(1, trainSet.length);
  const posCnt = trainSet.filter((s) => s[targetKey] === 1).length;
  const negCnt = trainSet.length - posCnt;

  const posWeight = posCnt > 0 ? Math.min(4.5, Math.max(0.22, trainTotal / (2 * posCnt))) : 1.0;
  const negWeight = negCnt > 0 ? Math.min(4.5, Math.max(0.22, trainTotal / (2 * negCnt))) : 1.0;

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
  const hasBothClasses = posCnt > 0 && negCnt > 0;

  if (hasBothClasses) {
    for (let ep = 0; ep < 240; ep++) {
      const lr = 0.048 / (1 + ep * 0.014);
      for (const s of trainSet) {
        const y = s[targetKey] ? 1 : 0;
        const p = sigmoid(dot(w, s.vec16, b));
        const curateBoost = Number(s.sampleWeight) > 0 ? Math.min(2.5, Number(s.sampleWeight)) : 1.0;
        const classW = y === 1 ? posWeight : negWeight;
        const err = (p - y) * classW * curateBoost;
        b -= lr * (err + 0.012 * b);
        if (b > 2.6) b = 2.6;
        else if (b < -2.6) b = -2.6;
        for (let j = 0; j < 16; j++) {
          w[j] -= lr * (err * (Number(s.vec16[j]) || 0) + 0.014 * w[j]);
          if (w[j] > 2.8) w[j] = 2.8;
          else if (w[j] < -2.8) w[j] = -2.8;
        }
      }
    }
  }
  const lossAfter = calcLoss(testSet);

  let correct = 0, baseWins = 0, mlSelected = 0, mlWins = 0;
  for (const s of testSet) {
    const y = s[targetKey] ? 1 : 0;
    if (y === 1) baseWins++;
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
    classBalance: {
      trainPos: posCnt,
      trainNeg: negCnt,
      testPos: baseWins,
      testNeg: Math.max(0, testSet.length - baseWins)
    }
  };
}

function trainStrategySpecialists(fullDedup, fallbackGlobalHead) {
  const allNegs = fullDedup.filter((s) => Number(s.y_win) === 0);
  const out = {};

  for (const stratKey of ['E1', 'E2', 'E3']) {
    const meta = STRATEGY_META[stratKey];
    const ownPos = fullDedup.filter((s) => Number(s.y_win) === 1 && s.strategyKey === stratKey);
    const ownNeg = fullDedup.filter((s) => Number(s.y_win) === 0 && s.strategyKey === stratKey);

    let negPool = ownNeg.slice();
    if (negPool.length < Math.max(12, ownPos.length)) {
      const ownIds = new Set(negPool.map((x) => x.id));
      const extras = allNegs
        .filter((x) => !ownIds.has(x.id))
        .slice(-Math.max(16, Math.round(ownPos.length * 1.5)));
      negPool = [...negPool, ...extras];
    }

    const rawSlice = [...ownPos, ...negPool].sort((a, b) => a.candle_time - b.candle_time);
    const balanced = rebalanceContrastiveDataset(rawSlice, 2.0);
    const posFinal = balanced.filter((x) => x.y_win === 1).length;
    const negFinal = balanced.length - posFinal;

    if (posFinal < 8 || negFinal < 8 || balanced.length < 20) {
      out[stratKey] = {
        id: meta.id,
        label: meta.label,
        isDedicated: false,
        totalSamples: balanced.length,
        posSamples: posFinal,
        negSamples: negFinal,
        winModel: fallbackGlobalHead,
        topDrivers: [],
        topTraps: []
      };
      continue;
    }

    const { trainSet, testSet } = splitDatasetWithTemporalEmbargo(balanced);
    const head = trainLogisticHead(trainSet, testSet, 'y_win');
    const ranked = FEATURE_NAMES
      .map((name, idx) => ({ idx, name, weightWin: head.weights[idx] }))
      .sort((a, b) => b.weightWin - a.weightWin);

    out[stratKey] = {
      id: meta.id,
      label: meta.label,
      isDedicated: true,
      totalSamples: balanced.length,
      posSamples: posFinal,
      negSamples: negFinal,
      trainCount: trainSet.length,
      oosTestCount: testSet.length,
      winModel: head,
      topDrivers: ranked.slice(0, 4),
      topTraps: ranked.slice(-3).reverse()
    };
  }

  return out;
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
      const sym = symRaw.toUpperCase().endsWith('USDT') ? symRaw.toUpperCase() : `${symRaw.toUpperCase()}USDT`;
      if (out[sym] || !Array.isArray(row)) continue;
      out[sym] = {
        price: Number(row[idx.p]) || 0,
        'oi_trend:5m': Number(row[idx.oiTr5]) || 0,
        'oi_trend:4h': Number(row[idx.oiTr4h]) || 0,
        'lsr:5m': Number(row[idx.lsr5]) || 1.35,
        'lsr_trend:5m': Number(row[idx.lsrTr5]) || 0
      };
    }
  }
  return out;
}

/* =========================================================================
 * 5. PIPELINE PRINCIPAL DE TREINAMENTO 16D MULTI-ESTRATÉGIA (E1 / E2 / E3)
 * ========================================================================= */
async function legacyTrainer() {
  const activeKey = getActiveSupabaseKey();
  const hasSupabase = Boolean(SUPABASE_URL && activeKey);
  const keyStatus = activeKey
    ? `RECEBIDA (${activeKey.length} chars, prefixo "${activeKey.slice(0, 6)}...")`
    : 'VAZIA (0 chars — usando espelho Firebase)';
  log('ML-ENV-CHECK', `v${VERSION} | SUPABASE_URL=${SUPABASE_URL || 'VAZIA'} | SUPABASE_KEY=${keyStatus}`);

  const [curationRaw, latestCloud, prevCompact, neuralVault, ledgerPositions] = await Promise.all([
    fbGetSafe('ml_curation_vault'),
    fbGetSafe('standardized_latest'),
    fbGetSafe('ml_dataset_compact'),
    fbGetSafe('neural_pattern_vault'),
    fbGetSafe('paper_execution_ledger/positions')
  ]);

  const curation = parseCurationConfig(curationRaw);
  const deletedCount = Object.keys(curation.deletedIds).length;
  const approvedEntries = Object.values(curation.approvedById);
  const validCuratedEntries = approvedEntries.filter(entry => !isTrackerObservationId(entry?.id) && isValidCuratedApproval(entry));
  const unverifiedCloudApprovalCount = validCuratedEntries.filter((entry) => requiresLedgerProvenance(entry.id)).length;
  const validApprovedEntries = validCuratedEntries.filter((entry) => !requiresLedgerProvenance(entry.id));
  const invalidApprovedCount = approvedEntries.length - validCuratedEntries.length;
  log('ML-CURATION', `Modo=${curation.policyMode} | MFE mín=+${curation.minCleanMfePct}% | Escolhidos válidos=${validApprovedEntries.length} | Inválidos ignorados=${invalidApprovedCount} | Curadorias Cloud antigas sem proveniência ignoradas=${unverifiedCloudApprovalCount} | Banidos=${deletedCount}`);

  const easCoins = unpackCoinsFromLatest(latestCloud);
  const nativeOrder = Array.isArray(latestCloud?.stagesSummary?.nativeTopOrder) ? latestCloud.stagesSummary.nativeTopOrder : [];
  const fallbackPool = [
    'SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'XRPUSDT',
    'BNBUSDT', 'ADAUSDT', 'FETUSDT', 'PENDLEUSDT', 'TAOUSDT', 'CKBUSDT', 'ARBUSDT', 'TIAUSDT'
  ];
  const symbols = Array.from(new Set([...nativeOrder, ...Object.keys(easCoins), ...fallbackPool]))
    .map((s) => String(s || '').toUpperCase())
    .filter((s) => s.endsWith('USDT') && !NO_SURF_SYMBOLS.has(s))
    .slice(0, MAX_COINS);

  const btcByTf = {};
  for (const tf of TFS) {
    btcByTf[tf] = await fetchKlinesVision('BTCUSDT', tf, 320);
  }

  const minedSamples = [];
  const coinTfScores = {};
  const bucketStats = { E1_WAVE_START: 0, E2_PULLBACK: 0, E3_NEW_OPPORTUNITY: 0, RETAIL_TRAP_PROBE: 0 };

  for (const sym of symbols) {
    coinTfScores[sym] = {};
    for (const tf of TFS) {
      const kl = await fetchKlinesVision(sym, tf, 320);
      if (!kl) continue;
      const mined = mineCausalSamplesForTf(sym, tf, kl, btcByTf[tf], easCoins[sym], curation);
      for (const m of mined) {
        if (m.bucket && bucketStats[m.bucket] !== undefined) bucketStats[m.bucket]++;
      }
      minedSamples.push(...mined);

      const rootOnly = mined.filter((m) => m.bucket !== 'RETAIL_TRAP_PROBE');
      if (rootOnly.length >= 2) {
        const netSum = rootOnly.reduce((a, b) => a + b.net_pct, 0);
        const wr = Math.round((rootOnly.filter((m) => m.y_win === 1).length / rootOnly.length) * 100);
        const maxMfe = Math.max(...rootOnly.map((m) => m.mfe_pct));
        coinTfScores[sym][tf] = { trades: rootOnly.length, winRate: wr, netPct: Number(netSum.toFixed(1)), maxWavePct: maxMfe };
      }
    }
  }

  const realCloudSamples = [];
  // Quarantine persisted copies of any raw Neural Vault row rejected by provenance gates.
  // Otherwise an old synthetic ml_samples/compact copy could survive the raw-row rejection.
  const rejectedNeuralVaultIds = collectRejectedNeuralVaultIds(neuralVault, curation.deletedIds);
  const rejectedCuratedApprovalIds = collectRejectedCuratedApprovalIds(curation.approvedById);

  for (const ap of validApprovedEntries) {
    if (!isValidCuratedApproval(ap) || isIdDeleted(curation.deletedIds, ap.id)) continue;
    const isTrap = ap.status === 'TRAP_VETO' || Number(ap.y_win) === 0;
    const isMega = !isTrap && Number(ap.y_mega) === 1;
    realCloudSamples.push({
      id: String(ap.id),
      symbol: String(ap.symbol || '').toUpperCase(),
      tf: String(ap.tf).toLowerCase(),
      bucket: ap.bucket || null,
      candle_time: Number(ap.timeSec),
      entry_price: Number(ap.entryPrice),
      mfe_pct: Number(ap.mfePct),
      mae_pct: Math.abs(Number(ap.maePct)),
      net_pct: Number(ap.netPct),
      y_win: isTrap ? 0 : 1,
      y_mega: isMega ? 1 : 0,
      label: isTrap ? 'TRAP_LOSS' : (isMega ? 'MEGA_40_50' : 'WIN'),
      sampleWeight: ap.status === 'GOLD' ? 2.4 : (isTrap ? 2.2 : 1.65),
      vec16: ap.vec16
    });
  }

  // Top 3 stays in its own tracker; never admit the estimated outcome
  // as a supervised PAPER trade. Existing stored rows are not deleted.

  if (neuralVault && typeof neuralVault === 'object') {
    for (const [vk, v] of Object.entries(neuralVault)) {
      const row = buildNeuralVaultTrainingRow(v, vk, curation.deletedIds);
      if (row && !requiresLedgerProvenance(row.id) && isCleanContrastiveSample(row, curation)) realCloudSamples.push(row);
    }
  }

  const ledgerHistory = readClosedPaperHistory(ledgerPositions);
  log('ML-PAPER', ledgerPositions == null ? 'Ledger indisponível: sem novos resultados PAPER.' :
    `Livro canônico: ${ledgerHistory.length} fechamentos com histórico, entrada validada individualmente.`);
  for (const t of ledgerHistory) {
    if (!t || !t.symbol || t.mlOutcome === 'BE_SCRATCH') continue;
    const inputs = resolveCloudHistoryTrainingInputs(t);
    if (!inputs) continue;
    const id = String(t.id);
    if (isIdDeleted(curation.deletedIds, id) || NO_SURF_SYMBOLS.has(String(t.symbol).toUpperCase())) continue;
    const { entryPrice, openedSec, timeframe, roePct: roe, mfePct: mfe, maePct, netPct, vec16 } = inputs;
    if (Math.abs(roe) < 5.0 && mfe < curation.minCleanMfePct) continue;
    const isWin = netPct > 0 && roe >= 5.0;
    const isMega = isWin && (mfe >= 16 || roe >= 120);
    const row = {
      id,
      symbol: String(t.symbol).toUpperCase(),
      tf: timeframe,
      bucket: t.strategyBucket || null,
      candle_time: openedSec,
      entry_price: entryPrice,
      mfe_pct: mfe,
      mae_pct: maePct,
      net_pct: netPct,
      y_win: isWin ? 1 : 0,
      y_mega: isMega ? 1 : 0,
      label: isMega ? 'MEGA_40_50' : (isWin ? 'WIN' : 'TRAP_LOSS'),
      sampleWeight: isWin ? 1.6 : 1.9,
      vec16
    };
    if (isCleanContrastiveSample(row, curation)) realCloudSamples.push(row);
  }

  const dedupedCloudSamples = dedupeRowsById(realCloudSamples.filter(row => !isTrackerObservationId(row.id)));
  const strictManualActive = curation.policyMode === 'MANUAL_ONLY' && validApprovedEntries.length >= 16;
  const freshToPersist = dedupeRowsById(
    strictManualActive
      ? dedupedCloudSamples.filter((r) => Boolean(curation.approvedById[r.id]))
      : [...minedSamples, ...dedupedCloudSamples]
  );

  log(
    'ML-HARVEST',
    `Mineradas limpas (0 Scratch): ${minedSamples.length} [E1:${bucketStats.E1_WAVE_START} | E2:${bucketStats.E2_PULLBACK} | E3:${bucketStats.E3_NEW_OPPORTUNITY} | Traps:${bucketStats.RETAIL_TRAP_PROBE}] + Nuvem/Curadas únicas: ${dedupedCloudSamples.length}`
  );

  let sbSaved = 0;
  if (hasSupabase && (curation.policyMode !== 'MANUAL_ONLY' || freshToPersist.length > 0)) {
    const allowAutoWrite = curation.policyMode !== 'MANUAL_ONLY';
    const rowsForSb = dedupeRowsById(
      allowAutoWrite ? freshToPersist : dedupedCloudSamples.filter((r) => Boolean(curation.approvedById[r.id]))
    );
    for (let i = 0; i < rowsForSb.length; i += 200) {
      const r = await sbInsert('ml_samples', rowsForSb.slice(i, i + 200), true);
      sbSaved += r.count;
    }
  }

  const sbHistory = hasSupabase ? await sbFetchRecentSamples(4000) : [];
  const byId = new Map();
  let purgedFalseTraps = 0;
  let purgedUnverifiedCloudRows = 0;
  let purgedUnverifiedNeuralVaultRows = 0;
  let purgedUnverifiedCuratedRows = 0;

  const ingestCandidate = (row, defaultWeight = 1.0, source = 'persisted') => {
    if (source === 'persisted' && isRejectedPersistedNeuralVaultCopy(row, rejectedNeuralVaultIds)) {
      purgedUnverifiedNeuralVaultRows++;
      return;
    }
    if (source === 'persisted' && isRejectedPersistedCuratedCopy(row, rejectedCuratedApprovalIds)) {
      purgedUnverifiedCuratedRows++;
      return;
    }
    // Old TG_* rows may contain Vec16 values synthesized from their final outcome.
    // Rebuild them only from raw Cloud history after entry-time provenance checks.
    if (source === 'persisted' && requiresLedgerProvenance(row?.id)) {
      purgedUnverifiedCloudRows++;
      return;
    }
    if (row && !curation.approvedById[row.id] && isFalsePositiveTrapRow(row)) {
      purgedFalseTraps++;
      return;
    }
    if (!isCleanContrastiveSample(row, curation)) return;
    const ap = requiresLedgerProvenance(row.id) ? null : curation.approvedById[row.id];
    if (strictManualActive && !ap && Number(row.y_win) === 1) return;
    const weight = ap
      ? (ap.status === 'GOLD' ? 2.4 : (ap.status === 'TRAP_VETO' ? 2.2 : 1.65))
      : (Number(row.sampleWeight) || defaultWeight);
    const cleanRow = sanitizeSqlSampleRow(row);
    byId.set(String(row.id), {
      ...cleanRow,
      bucket: row.bucket || null,
      strategyKey: classifyStrategyBucketFromSample({ ...cleanRow, bucket: row.bucket || null }),
      sampleWeight: weight
    });
  };

  for (const old of (Array.isArray(prevCompact?.samples) ? prevCompact.samples : [])) ingestCandidate(old, 1.0, 'persisted');
  for (const row of sbHistory) ingestCandidate(row, 1.0, 'persisted');
  for (const cur of minedSamples) ingestCandidate(cur, cur.sampleWeight || 1.0, 'fresh-mined');
  for (const cl of dedupedCloudSamples) ingestCandidate(cl, cl.sampleWeight || 1.4, 'validated-cloud-history');

  if (purgedFalseTraps > 0) {
    log('ML-PURGE', `🧹 ${purgedFalseTraps} falso(s) TRAP_LOSS com lucro/MFE>=6% expurgado(s) do treino!`);
  }
  if (purgedUnverifiedCloudRows > 0) {
    log('ML-PURGE', `🧹 ${purgedUnverifiedCloudRows} amostra(s) Cloud persistidas sem proveniência de Vec16 de entrada ignorada(s) e aguardando reconstrução do histórico bruto!`);
  }
  if (purgedUnverifiedNeuralVaultRows > 0) {
    log('ML-PURGE', `🧹 ${purgedUnverifiedNeuralVaultRows} cópia(s) persistida(s) de Neural Vault sem proveniência de ledger ignorada(s); histórico preservado.`);
  }
  if (purgedUnverifiedCuratedRows > 0) {
    log('ML-PURGE', `🧹 ${purgedUnverifiedCuratedRows} cópia(s) persistida(s) de curadoria manual inválida ignorada(s); histórico preservado.`);
  }

  const rawSorted = Array.from(byId.values()).sort((a, b) => a.candle_time - b.candle_time);
  const dedupBuckets = new Map();
  for (const item of rawSorted) {
    const bKey = `${item.symbol}_${item.tf}_${item.y_win}_${Math.floor((item.candle_time || 0) / 2700)}`;
    const prev = dedupBuckets.get(bKey);
    if (!prev || (item.sampleWeight || 1) >= (prev.sampleWeight || 1)) {
      dedupBuckets.set(bKey, item);
    }
  }

  const fullDedup = Array.from(dedupBuckets.values()).sort((a, b) => a.candle_time - b.candle_time);
  const dataset = rebalanceContrastiveDataset(fullDedup, 2.2);
  if (dataset.length < 20) {
    throw new Error(`Amostras limpas insuficientes para treino (${dataset.length} < 20).`);
  }

  const { trainSet, testSet } = splitDatasetWithTemporalEmbargo(dataset);
  const winHead = trainLogisticHead(trainSet, testSet, 'y_win');
  const megaHead = trainLogisticHead(trainSet, testSet, 'y_mega');
  const modelsByStrategy = trainStrategySpecialists(fullDedup, winHead);

  const featureImportance = FEATURE_NAMES.map((name, idx) => ({
    idx,
    name,
    weightWin: winHead.weights[idx],
    weightMega: megaHead.weights[idx]
  })).sort((a, b) => b.weightWin - a.weightWin);

  const bestTfByCoin = {};
  for (const [sym, tfMap] of Object.entries(coinTfScores)) {
    const entries = Object.entries(tfMap).sort(
      (a, b) => (b[1].netPct + b[1].maxWavePct * 0.4) - (a[1].netPct + a[1].maxWavePct * 0.4)
    );
    if (entries.length) bestTfByCoin[sym] = { bestTf: entries[0][0], ...entries[0][1] };
  }

  const totalPos = dataset.filter((d) => d.y_win === 1).length;
  const totalNeg = dataset.length - totalPos;

  const brainPayload = {
    schema: 'encryptos.ml.brain.v2.multi_strategy',
    version: VERSION,
    isRealTrainedModel: true,
    curatedCleanOnly: true,
    balancedClasses: true,
    purgedFalseTrapsCount: purgedFalseTraps,
    curationPolicyMode: curation.policyMode,
    minCleanMfePct: curation.minCleanMfePct,
    trainedAt: Date.now(),
    trainedIso: new Date().toISOString(),
    dedicatedDbActive: Boolean(hasSupabase && sbSaved > 0),
    totalSamplesInDb: dataset.length,
    totalPosSamples: totalPos,
    totalNegSamples: totalNeg,
    trainCount: trainSet.length,
    oosTestCount: testSet.length,
    embargoDroppedCount: Math.max(0, dataset.length - trainSet.length - testSet.length),
    megaSamplesCount: dataset.filter((d) => d.y_mega === 1).length,
    curatedApprovedCount: validApprovedEntries.length,
    invalidCuratedApprovalCount: invalidApprovedCount,
    bucketCounts: bucketStats,
    featureNames: FEATURE_NAMES,
    winModel: winHead,
    megaModel: megaHead,
    modelsByStrategy,
    topDrivers: featureImportance.slice(0, 5),
    topTraps: featureImportance.slice(-3).reverse(),
    bestTfByCoin
  };

  const compactSamplesClean = buildBalancedCompactSlice(fullDedup, 700);

  await Promise.all([
    fbReq('ml_brain_live', 'PUT', brainPayload),
    fbReq('ml_dataset_compact', 'PUT', {
      updatedAt: Date.now(),
      curationMode: curation.policyMode,
      count: compactSamplesClean.length,
      posCount: compactSamplesClean.filter((x) => x.y_win === 1).length,
      negCount: compactSamplesClean.filter((x) => x.y_win === 0).length,
      samples: compactSamplesClean
    }),
    hasSupabase
      ? sbInsert('ml_models', [{
          sample_count: dataset.length,
          oos_accuracy_pct: winHead.oosAccuracyPct,
          oos_lift_pct: winHead.oosLiftPct,
          loss_before: winHead.lossBefore,
          loss_after: winHead.lossAfter,
          weights_win: winHead.weights,
          weights_mega: megaHead.weights
        }], false)
      : Promise.resolve({ ok: false, count: 0 })
  ]);

  const stratSummary = ['E1', 'E2', 'E3'].map((k) => {
    const m = modelsByStrategy[k];
    const wm = m?.winModel;
    return `${k}(${m.isDedicated ? `${m.posSamples}+/${m.negSamples}- OOS ${wm.baseOosWinRatePct}%->${wm.mlOosWinRatePct}%` : 'fallback'})`;
  }).join(' | ');

  log(
    'ML-DONE',
    `✅ Cérebro v${VERSION} Multi-Estratégia! Global: ${dataset.length} (Pos:${totalPos} / Traps:${totalNeg} | Purged:${purgedFalseTraps} | OOS Base ${winHead.baseOosWinRatePct}% -> ML ${winHead.mlOosWinRatePct}% | Lift ${winHead.oosLiftPct >= 0 ? '+' : ''}${winHead.oosLiftPct}% | SB +${sbSaved}) || Especialistas: ${stratSummary}`
  );
  return brainPayload;
}

// New official entry point. The previous SQL/mining pipeline is retained in
// code for historical reproducibility, not read or invoked by this cohort.
async function main({db=fbReq,clock=Date.now}={}) {
  const cohort=require('./ml-paper-cohort');
  const [prior,positions,curation,forensic,neural,currentBrain,currentCompact]=await Promise.all([
    db('ml_paper_v3'),db('paper_execution_ledger/positions'),db('ml_curation_vault'),
    db('forensic_ml_bank'),db('neural_pattern_vault'),db('ml_brain_live'),db('ml_dataset_compact')
  ]);
  if(!Number.isSafeInteger(prior?.cutoverMs)&&prior!==null)throw Error('Estado da coorte ML inválido; nenhum reset aplicado.');
  if(prior && prior.cohort!==cohort.COHORT)throw Error('Coorte ML diferente; nenhuma publicação efetuada.');
  const now=clock();
  const cutoverMs=prior?.cutoverMs??now;
  const refs=cohort.references(curation,forensic,neural);
  const dataset=cohort.buildRows(positions,cutoverMs,{asOfMs:now});
  const heads=rows=>({
    realized:cohort.modelFor(rows,'y_win',trainLogisticHead),
    excursion:cohort.modelFor(rows,'y_mega',trainLogisticHead)
  });
  const models={global:heads(dataset),walkForward:cohort.walkForward(dataset,trainLogisticHead)};
  for(const setup of ['E1','E2','E3'])models[setup]=heads(dataset.filter(x=>x.strategyKey===setup));
  const good=dataset.filter(x=>x.y_win===1).length;
  const status=models.global.realized.status==='SHADOW_EVALUATED'?'SHADOW_ONLY':'COLLECTING';
  const report={schema:'encryptos.ml.paper_cohort.v1',cohort:cohort.COHORT,version:cohort.VERSION,
    status,mode:'SHADOW_ONLY',cutoverMs,updatedAt:now,retainedReferences:refs,models,
    samples:dataset.length,positive:good,negative:dataset.length-good,mega:dataset.filter(x=>x.y_mega===1).length};
  const archivedAt=prior?.archivedAt??now;
  const updates={ml_paper_v3:{...report,archivedAt},
    ml_brain_live:{schema:'encryptos.ml.paper_cohort.v1',version:cohort.VERSION,cohort:cohort.COHORT,
      status,curationPolicyMode:'PAPER_V14_SHADOW',isRealTrainedModel:false,totalSamplesInDb:dataset.length,
      totalPosSamples:good,totalNegSamples:dataset.length-good,cutoverMs,updatedAt:now,retainedReferences:refs},
    ml_dataset_compact:{cohort:cohort.COHORT,curationMode:'PAPER_V14_SHADOW',updatedAt:now,count:dataset.length,
      posCount:good,negCount:dataset.length-good,samples:dataset.slice(-700)}};
  if(!prior)updates['ml_paper_v3_archive/'+archivedAt]={brain:currentBrain,compact:currentCompact,archivedAt};
  // Atomically switch active readers and save the rollback copy; no DELETE
  // against the journal, account, curated wins, forensic vault, or Supabase.
  await db('', 'PATCH',updates);
  log('ML-PAPER-V3',JSON.stringify({cutoverMs,status,references:refs,samples:dataset.length,positive:good,negative:dataset.length-good}));
  return report;
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[ML-FATAL]', err.message || err);
    process.exit(1);
  });
}

module.exports = {
  VERSION,
  FEATURE_NAMES,
  STRATEGY_META,
  NO_SURF_SYMBOLS,
  sbHeaders,
  buildSbHeaders: sbHeaders,
  dedupeRowsById,
  classifyStrategyBucketFromSample,
  isFalsePositiveTrapRow,
  isCloudWorkerHistoryId,
  isTrackerObservationId,
  requiresLedgerProvenance,
  sbInsert,
  sbFetchRecentSamples,
  fbReq,
  parseCurationConfig,
  isValidCuratedApproval,
  isCleanContrastiveSample,
  buildNeuralVaultTrainingRow,
  collectRejectedNeuralVaultIds,
  isRejectedPersistedNeuralVaultCopy,
  collectRejectedCuratedApprovalIds,
  isRejectedPersistedCuratedCopy,
  resolveEntryVec16,
  resolveCloudHistoryTrainingInputs,
  mineCausalSamplesForTf,
  rebalanceContrastiveDataset,
  splitDatasetWithTemporalEmbargo,
  trainLogisticHead,
  trainStrategySpecialists,
  legacyTrainer,
  main
};

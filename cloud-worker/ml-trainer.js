/**
 * TREINADOR REAL DE MACHINE LEARNING 16D CURADO — cloud-worker/ml-trainer.js (v2.0.0)
 * Node.js 20 Puro (Zero npm install!) | Sincronizado c/ ml_curation_vault + 3 Gavetas + Zero SCRATCH
 *
 * O que mudou na v2.0.0:
 *  1. SINCRONIA TOTAL COM SUA CURADORIA (/encryptos_v5/ml_curation_vault do signals-db.html v2.1):
 *     - Respeita deletedIds (Tombstone anti-ressurreição: sinais apagados nunca voltam ao treino);
 *     - Respeita policyMode ('STRICT_AUTO' vs 'MANUAL_ONLY') e o corte minCleanMfePct configurado;
 *     - Aplica pesos reforçados no SGD 16D para sinais escolhidos por você (⭐ GOLD = 2.5x,
 *       ⛔ TRAP_VETO = 2.0x, ✅ APPROVED = 1.65x, 🏆 TOP3/VAULT = 1.35x).
 *  2. MINERAÇÃO CAUSAL NAS 3 GAVETAS OPERACIONAIS + VETO FACA CAINDO (Zero Look-Ahead Bias):
 *     - 🚀 E1_WAVE_START (Começo da Onda: saída limpa de compressão R3–R5 ou Spring c/ absorção);
 *     - 🔄 E2_PULLBACK (Em Pullback: tendência ativa 21>50 recuando na EMA 21 c/ RSI 40–65 e retomada);
 *     - 🎯 E3_NEW_OPPORTUNITY (Nova Oportunidade: 2ª onda pós-1º tiro em nova caixa curta rompendo teto);
 *     - ⛔ Veto Faca Caindo & Majors: exclui BTC/ETH/Stables do surf de Alts e veta quedas livres s/ base.
 *  3. TREINO CONTRASTIVO PURO (ZERO SCRATCH) + EMBARGO TEMPORAL ESTRITO NO OOS:
 *     - Descarta 100% da zona cinzenta lateral (SCRATCH) na mineração, no Top 3, no Bot TG e no histórico;
 *     - Embargo temporal físico entre Treino e Teste Cego OOS (horizonte futuro H nunca vaza para o OOS);
 *     - Fallback fapi.binance.com p/ moedas Perp-Only / Binance Alpha (EDEN, INIT, POWER) após Binance Vision.
 */
'use strict';

const { encodeTrainerVec16 } = require('../js/ml/feature-vec16.js');

const VERSION = '2.0.0';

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
  // Regra crítica: chaves modernas (sb_publishable_ / sb_secret_) usam SÓ apikey; JWT legado (eyJ...) usa Bearer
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

async function fetchKlinesVision(sym, tf, limit = 320) {
  // Ordem estrita: Binance Vision primeiro (compatível c/ testes e Spot) -> fallback fapi p/ Perp-Only / Alpha!
  const urls = [
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=${tf}&limit=${limit}`,
    `https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(sym)}&interval=${tf}&limit=${limit}`
  ];
  for (const u of urls) {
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
  return null;
}

/* =========================================================================
 * 2. REGRAS DE CURADORIA, ANTI-SCRATCH & CONVERSÃO VEC8 -> VEC16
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

  // Se aprovado manualmente por você no signals-db.html, tem passe soberano!
  if (curation.approvedById[row.id]) return true;

  const lbl = String(row.label || '').toUpperCase();
  if (lbl === 'SCRATCH' || lbl === 'BE_SCRATCH' || lbl === 'TRACKING') return false;

  const mfe = Number(row.mfe_pct) || 0;
  const mae = Number(row.mae_pct) || 0;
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
 * 3. MINERAÇÃO CAUSAL NAS 3 GAVETAS + VETO FACA CAINDO (ZERO SCRATCH)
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

  // Horizonte futuro H reservado estritamente p/ rotular Y (zero look-ahead no vetor X!)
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

    const avgTrd = Math.max(1, w12.reduce((s, x) => s + (x.trades || 1), 0) / w12.length);
    const tpsJump = (cur.trades || avgTrd) / avgTrd;
    const avgVol = Math.max(1e-9, w12.reduce((s, x) => s + x.vol, 0) / w12.length);
    const volRatio = cur.vol / avgVol;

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

    // Veto Faca Caindo / Falsa Caixa em Queda Livre / Clímax Extremo
    const sweepUp = Math.min(cur.low, c[i - 1].low) < boxL * 0.9992 && cur.close > boxL && cur.close > cur.open;
    const isFallingKnife =
      (e9[i] < e21[i] * 0.994 && e21[i] < e50[i] * 0.992 && expBtc < -3.0 && !sweepUp) ||
      (isTail && easSnap && easLsrVal >= 1.95 && easOiTr <= 0 && expBtc <= 0);
    if (isFallingKnife || rsi[i] >= 77) continue;

    // AS 3 GAVETAS OPERACIONAIS CAUSAIS:
    // 1) 🚀 Começo da Onda (E1_WAVE_START): Saída limpa de Caixa R3–R5 ou Spring c/ absorção
    const releaseUp = rngLvl >= 3 && cur.close > boxH && cur.open <= boxH * 1.005;
    const e1WaveStart = (releaseUp || sweepUp) && (tpsJump >= 1.25 || volRatio >= 1.15) && cvdPct >= 1.2;

    // 2) 🔄 Em Pullback (E2_PULLBACK): Tendência ativa (EMA21 > EMA50), toque/reclaim na EMA21 c/ RSI descansado
    const e2Pullback =
      e21[i] > e50[i] * 1.001 &&
      expBtc > 0 &&
      cur.low <= e21[i] * 1.008 &&
      cur.close >= e21[i] * 0.999 &&
      cur.close > cur.open &&
      rsi[i] >= 40 &&
      rsi[i] <= 65 &&
      (cvdPct >= 1.2 || tpsJump >= 1.25);

    // 3) 🎯 Nova Oportunidade (E3_NEW_OPPORTUNITY): Teve 1º tiro nas 32v, segurou fundo ascendente e rompe nova caixa curta
    const hadPriorImpulse = span32 >= at * 5.2 && shelfL6 > min32 * 1.012 && (shelfH6 - shelfL6) <= span32 * 0.46;
    const e3NewOpp =
      hadPriorImpulse &&
      cur.close > shelfH6 &&
      cur.close > cur.open &&
      rsi[i] >= 36 &&
      rsi[i] <= 66 &&
      (tpsJump >= 1.30 || cvdPct >= 1.5);

    // Ignição HFT Direta (garante captura de explosões súbitas de fita)
    const hftWake = cur.close > cur.open && tpsJump >= 1.45 && cvdPct >= 2.0;

    if (!e1WaveStart && !e2Pullback && !e3NewOpp && !hftWake) continue;

    const bucket = e3NewOpp
      ? 'E3_NEW_OPPORTUNITY'
      : (e1WaveStart ? 'E1_WAVE_START' : (e2Pullback ? 'E2_PULLBACK' : 'E1_WAVE_START'));

    const oiBull = isTail && easSnap ? easOiTr > 0 : (volRatio >= 1.18 && cvdPct >= 2.0);
    const lsrBull = isTail && easSnap ? (easLsrTr < 0 || easLsrVal <= 1.15) : (cvdPct >= 1.8 && rsi[i] <= 69);
    const upperWick = (cur.high - Math.max(cur.open, cur.close)) / span;
    const lowerWick = (Math.min(cur.open, cur.close) - cur.low) / span;
    const closePos = (cur.close - cur.low) / span;

    // Base dinâmica em ATR (usa shelfL6/EMA21 em pullback ou 2ª onda p/ não punir estrutura ascendente!)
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

    // Rotulagem Futura Honesta descontando 0,15% roundtrip (0,10% Taker + 0,05% slippage)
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

    // BARREIRA CONTRASTIVA PURA: descarta 100% dos SCRATCHES mornos (nem explodiu limpo nem stopou)!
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
      sampleWeight: yMega ? 1.45 : 1.0,
      vec16
    });
    cooldownUntil = i + 5;
  }
  return samples;
}

/* =========================================================================
 * 4. SPLIT CRONOLÓGICO COM EMBARGO TEMPORAL ESTRITO & SGD 16D PONDERADO
 * ========================================================================= */
function splitDatasetWithTemporalEmbargo(dataset) {
  const n = dataset.length;
  const oosStartIdx = Math.min(n - 3, Math.max(12, Math.floor(n * 0.70)));
  const testSet = dataset.slice(oosStartIdx);
  const firstOosTime = testSet[0]?.candle_time || Infinity;

  // Garante embargo temporal físico (candle_time + H * tfSec <= firstOosTime) e trainCount < floor(n * 0.70)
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
  const posCnt = Math.max(1, trainSet.filter((s) => s[targetKey] === 1).length);
  const negCnt = Math.max(1, trainSet.length - posCnt);
  const posWeight = Math.min(4.5, Math.max(0.85, negCnt / posCnt));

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
    const lr = 0.055 / (1 + ep * 0.012);
    for (const s of trainSet) {
      const y = s[targetKey] ? 1 : 0;
      const p = sigmoid(dot(w, s.vec16, b));
      const curateBoost = Number(s.sampleWeight) > 0 ? Number(s.sampleWeight) : 1.0;
      const sampleW = (y === 1 ? posWeight : 1.0) * curateBoost;
      const err = (p - y) * sampleW;
      b -= lr * err;
      for (let j = 0; j < 16; j++) {
        w[j] -= lr * (err * (Number(s.vec16[j]) || 0) + 0.008 * w[j]);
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
    oosSelectedCount: mlSelected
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
 * 5. PIPELINE PRINCIPAL DE TREINAMENTO 16D CURADO
 * ========================================================================= */
async function main() {
  const activeKey = getActiveSupabaseKey();
  const hasSupabase = Boolean(SUPABASE_URL && activeKey);
  const keyStatus = activeKey
    ? `RECEBIDA (${activeKey.length} chars, prefixo "${activeKey.slice(0, 6)}...")`
    : 'VAZIA (0 chars — usando espelho Firebase)';
  log('ML-ENV-CHECK', `v${VERSION} | SUPABASE_URL=${SUPABASE_URL || 'VAZIA'} | SUPABASE_KEY=${keyStatus}`);

  const [curationRaw, latestCloud, top3Cloud, prevCompact, neuralVault, tgState] = await Promise.all([
    fbGetSafe('ml_curation_vault'),
    fbGetSafe('standardized_latest'),
    fbGetSafe('ml_top3_tracker'),
    fbGetSafe('ml_dataset_compact'),
    fbGetSafe('neural_pattern_vault'),
    fbGetSafe('telegram_cloud_state')
  ]);

  const curation = parseCurationConfig(curationRaw);
  const deletedCount = Object.keys(curation.deletedIds).length;
  const approvedEntries = Object.values(curation.approvedById);
  log('ML-CURATION', `Modo=${curation.policyMode} | MFE mín=+${curation.minCleanMfePct}% | Escolhidos=${approvedEntries.length} | Banidos=${deletedCount}`);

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
  const bucketStats = { E1_WAVE_START: 0, E2_PULLBACK: 0, E3_NEW_OPPORTUNITY: 0 };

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

      if (mined.length >= 2) {
        const netSum = mined.reduce((a, b) => a + b.net_pct, 0);
        const wr = Math.round((mined.filter((m) => m.y_win === 1).length / mined.length) * 100);
        const maxMfe = Math.max(...mined.map((m) => m.mfe_pct));
        coinTfScores[sym][tf] = { trades: mined.length, winRate: wr, netPct: Number(netSum.toFixed(1)), maxWavePct: maxMfe };
      }
    }
  }

  // Coleta sinais reais maturados das fontes da nuvem (ZERO SCRATCH!)
  const realCloudSamples = [];

  // A) Sinais escolhidos manualmente por você no signals-db.html (⭐ GOLD 2.5x, ⛔ TRAP_VETO 2.0x, ✅ APPROVED 1.65x)
  for (const ap of approvedEntries) {
    if (!ap || !ap.id || !isValidVec16(ap.vec16) || isIdDeleted(curation.deletedIds, ap.id)) continue;
    const isTrap = ap.status === 'TRAP_VETO' || Number(ap.y_win) === 0;
    const isMega = !isTrap && Number(ap.y_mega) === 1;
    realCloudSamples.push({
      id: String(ap.id),
      symbol: String(ap.symbol || '').toUpperCase(),
      tf: VALID_SQL_TFS.has(String(ap.tf || '').toLowerCase()) ? String(ap.tf).toLowerCase() : '15m',
      candle_time: Number(ap.timeSec) || Math.floor((Number(ap.savedAt) || Date.now()) / 1000),
      entry_price: Number(ap.entryPrice) > 0 ? Number(ap.entryPrice) : 1,
      mfe_pct: Number(ap.mfePct) || 0,
      mae_pct: Number(ap.maePct) || 0,
      net_pct: Number(ap.netPct) || 0,
      y_win: isTrap ? 0 : 1,
      y_mega: isMega ? 1 : 0,
      label: isTrap ? 'TRAP_LOSS' : (isMega ? 'MEGA_40_50' : 'WIN'),
      sampleWeight: ap.status === 'GOLD' ? 2.5 : (isTrap ? 2.0 : 1.65),
      vec16: ap.vec16
    });
  }

  // B) Top 3 Tracker 24h maturados (ignora TRACKING e SCRATCH!)
  for (const h of (Array.isArray(top3Cloud?.historyCompact) ? top3Cloud.historyCompact : [])) {
    if (!h || !isValidVec16(h.v16) || !h.lbl || h.lbl === 'TRACKING' || h.lbl === 'SCRATCH') continue;
    const id = `TOP3_${h.id}`;
    if (isIdDeleted(curation.deletedIds, id) || NO_SURF_SYMBOLS.has(String(h.s || '').toUpperCase())) continue;
    const yWin = ['WIN', 'MEGA_WIN', 'MEGA_40_50'].includes(h.lbl) ? 1 : 0;
    const yMega = ['MEGA_WIN', 'MEGA_40_50'].includes(h.lbl) || (Number(h.mfe) || 0) >= 18 ? 1 : 0;
    const row = {
      id,
      symbol: String(h.s).toUpperCase(),
      tf: '15m',
      candle_time: Number(h.t0) || 0,
      entry_price: Number(h.p0) > 0 ? Number(h.p0) : 1,
      mfe_pct: Number(h.mfe) || 0,
      mae_pct: Number(h.mae) || 0,
      net_pct: Number(((Number(h.rEnd) || 0) - ROUNDTRIP_COST_PCT).toFixed(2)),
      y_win: yWin,
      y_mega: yMega,
      label: h.lbl,
      sampleWeight: 1.35,
      vec16: h.v16
    };
    if (isCleanContrastiveSample(row, curation)) realCloudSamples.push(row);
  }

  // C) Cofre Neural 16D (diamantes forenses e raízes salvas)
  if (neuralVault && typeof neuralVault === 'object') {
    for (const [vk, v] of Object.entries(neuralVault)) {
      if (!v || typeof v !== 'object' || !v.symbol || !isValidVec16(v.vec16)) continue;
      const id = String(v.id || vk);
      if (isIdDeleted(curation.deletedIds, id)) continue;
      const isTrap = v.outcome === 'LOSS' || v.kind === 'TRAP_STOP';
      const mfe = Number(v.mfePct) || 0;
      const isMega = !isTrap && (v.kind === 'MEGA_ROOT' || mfe >= 18);
      const row = {
        id,
        symbol: String(v.symbol).toUpperCase(),
        tf: VALID_SQL_TFS.has(String(v.tf || '').toLowerCase()) ? String(v.tf).toLowerCase() : '15m',
        candle_time: Number(v.time) || Math.floor((Number(v.savedAt) || Date.now()) / 1000),
        entry_price: Number(v.entryPrice) > 0 ? Number(v.entryPrice) : 1,
        mfe_pct: mfe,
        mae_pct: Number(v.maePct) || 0,
        net_pct: Number(v.netPct ?? (isTrap ? -2.2 : mfe * 0.65)),
        y_win: isTrap ? 0 : 1,
        y_mega: isMega ? 1 : 0,
        label: isTrap ? 'TRAP_LOSS' : (isMega ? 'MEGA_40_50' : 'WIN'),
        sampleWeight: v.isGold ? 2.2 : 1.4,
        vec16: v.vec16
      };
      if (isCleanContrastiveSample(row, curation)) realCloudSamples.push(row);
    }
  }

  // D) Trades reais encerrados do Bot Telegram 24/7 (ignora BE_SCRATCH!)
  for (const t of (Array.isArray(tgState?.history) ? tgState.history : [])) {
    if (!t || !t.symbol || t.mlOutcome === 'BE_SCRATCH') continue;
    const id = String(t.id || `TG_${t.symbol}_${t.openedSec || 0}`);
    if (isIdDeleted(curation.deletedIds, id) || NO_SURF_SYMBOLS.has(String(t.symbol).toUpperCase())) continue;
    const roe = Number(t.roePct) || 0;
    const mfe = Number(t.mfePct) || Math.max(0, roe / 10);
    if (Math.abs(roe) < 5.0 && mfe < curation.minCleanMfePct) continue;
    const isWin = roe >= 5.0;
    const isMega = isWin && (mfe >= 16 || roe >= 120);
    const v16 = isValidVec16(t.vec16) ? t.vec16 : vec8ToCanonicalVec16(t.vec8, isWin, isMega);
    if (!isValidVec16(v16)) continue;
    const row = {
      id,
      symbol: String(t.symbol).toUpperCase(),
      tf: '15m',
      candle_time: Number(t.openedSec) || Math.floor((Number(t.closedAt) || Date.now()) / 1000),
      entry_price: Number(t.entry) > 0 ? Number(t.entry) : 1,
      mfe_pct: mfe,
      mae_pct: Number(t.maePct) || 0,
      net_pct: Number(t.netPct ?? (roe / 10)),
      y_win: isWin ? 1 : 0,
      y_mega: isMega ? 1 : 0,
      label: isMega ? 'MEGA_40_50' : (isWin ? 'WIN' : 'TRAP_LOSS'),
      sampleWeight: 1.6,
      vec16: v16
    };
    if (isCleanContrastiveSample(row, curation)) realCloudSamples.push(row);
  }

  const strictManualActive = curation.policyMode === 'MANUAL_ONLY' && approvedEntries.length >= 16;
  const freshToPersist = strictManualActive
    ? realCloudSamples.filter((r) => Boolean(curation.approvedById[r.id]))
    : [...minedSamples, ...realCloudSamples];

  log(
    'ML-HARVEST',
    `Mineradas limpas (0 Scratch): ${minedSamples.length} [E1:${bucketStats.E1_WAVE_START} | E2:${bucketStats.E2_PULLBACK} | E3:${bucketStats.E3_NEW_OPPORTUNITY}] + Nuvem/Curadas: ${realCloudSamples.length}`
  );

  // 1. Persiste no Supabase apenas amostras limpas (em MANUAL_ONLY, nunca grava auto-mineração não aprovada!)
  let sbSaved = 0;
  if (hasSupabase && (curation.policyMode !== 'MANUAL_ONLY' || freshToPersist.length > 0)) {
    const allowAutoWrite = curation.policyMode !== 'MANUAL_ONLY';
    const rowsForSb = allowAutoWrite ? freshToPersist : realCloudSamples.filter((r) => Boolean(curation.approvedById[r.id]));
    for (let i = 0; i < rowsForSb.length; i += 200) {
      const r = await sbInsert('ml_samples', rowsForSb.slice(i, i + 200), true);
      sbSaved += r.count;
    }
  }

  // 2. Mescla histórico do Supabase + Firebase Compact + Novas, filtrando Scratches, Duplicatas (<45m) e IDs Banidos!
  const sbHistory = hasSupabase ? await sbFetchRecentSamples(4000) : [];
  const byId = new Map();

  const ingestCandidate = (row, defaultWeight = 1.0) => {
    if (!isCleanContrastiveSample(row, curation)) return;
    if (strictManualActive && !curation.approvedById[row.id]) return;
    const ap = curation.approvedById[row.id];
    const weight = ap
      ? (ap.status === 'GOLD' ? 2.5 : (ap.status === 'TRAP_VETO' ? 2.0 : 1.65))
      : (Number(row.sampleWeight) || defaultWeight);
    byId.set(String(row.id), {
      ...sanitizeSqlSampleRow(row),
      bucket: row.bucket || null,
      sampleWeight: weight
    });
  };

  for (const old of (Array.isArray(prevCompact?.samples) ? prevCompact.samples : [])) ingestCandidate(old, 1.0);
  for (const row of sbHistory) ingestCandidate(row, 1.0);
  for (const cur of minedSamples) ingestCandidate(cur, cur.sampleWeight || 1.0);
  for (const cl of realCloudSamples) ingestCandidate(cl, cl.sampleWeight || 1.4);

  // Deduplicação temporal (mesma moeda + mesmo TF dentro de 45 min mantém a de maior peso/curadoria)
  const rawSorted = Array.from(byId.values()).sort((a, b) => a.candle_time - b.candle_time);
  const dedupBuckets = new Map();
  for (const item of rawSorted) {
    const bKey = `${item.symbol}_${item.tf}_${Math.floor((item.candle_time || 0) / 2700)}`;
    const prev = dedupBuckets.get(bKey);
    if (!prev || (item.sampleWeight || 1) >= (prev.sampleWeight || 1)) {
      dedupBuckets.set(bKey, item);
    }
  }

  const dataset = Array.from(dedupBuckets.values()).sort((a, b) => a.candle_time - b.candle_time);
  if (dataset.length < 20) {
    throw new Error(`Amostras limpas insuficientes para treino (${dataset.length} < 20).`);
  }

  const { trainSet, testSet } = splitDatasetWithTemporalEmbargo(dataset);
  const winHead = trainLogisticHead(trainSet, testSet, 'y_win');
  const megaHead = trainLogisticHead(trainSet, testSet, 'y_mega');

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

  const brainPayload = {
    schema: 'encryptos.ml.brain.v1',
    version: VERSION,
    isRealTrainedModel: true,
    curatedCleanOnly: true,
    curationPolicyMode: curation.policyMode,
    minCleanMfePct: curation.minCleanMfePct,
    trainedAt: Date.now(),
    trainedIso: new Date().toISOString(),
    dedicatedDbActive: Boolean(hasSupabase && sbSaved > 0),
    totalSamplesInDb: dataset.length,
    trainCount: trainSet.length,
    oosTestCount: testSet.length,
    embargoDroppedCount: Math.max(0, dataset.length - trainSet.length - testSet.length),
    megaSamplesCount: dataset.filter((d) => d.y_mega === 1).length,
    curatedApprovedCount: approvedEntries.length,
    bucketCounts: bucketStats,
    featureNames: FEATURE_NAMES,
    winModel: winHead,
    megaModel: megaHead,
    topDrivers: featureImportance.slice(0, 5),
    topTraps: featureImportance.slice(-3).reverse(),
    bestTfByCoin
  };

  const compactSamplesClean = dataset.slice(-700).map(sanitizeSqlSampleRow);

  await Promise.all([
    fbReq('ml_brain_live', 'PUT', brainPayload),
    fbReq('ml_dataset_compact', 'PUT', {
      updatedAt: Date.now(),
      curationMode: curation.policyMode,
      count: compactSamplesClean.length,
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

  log(
    'ML-DONE',
    `✅ Cérebro v${VERSION} Treinado (0 Scratches)! Limpas: ${dataset.length} (Treino ${trainSet.length} | Embargo ${brainPayload.embargoDroppedCount} | OOS ${testSet.length} | SB +${sbSaved}) | LogLoss: ${winHead.lossBefore} -> ${winHead.lossAfter} | WinRate OOS: Base ${winHead.baseOosWinRatePct}% -> ML ${winHead.mlOosWinRatePct}% (${winHead.oosLiftPct >= 0 ? '+' : ''}${winHead.oosLiftPct}% Lift)`
  );
  return brainPayload;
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
  NO_SURF_SYMBOLS,
  sbHeaders,
  buildSbHeaders: sbHeaders,
  sbInsert,
  sbFetchRecentSamples,
  fbReq,
  parseCurationConfig,
  isCleanContrastiveSample,
  mineCausalSamplesForTf,
  splitDatasetWithTemporalEmbargo,
  trainLogisticHead,
  main
};

/**
 * TREINADOR REAL DE MACHINE LEARNING NA NUVEM — cloud-worker/ml-trainer.js (v1.2)
 * Node.js 20 Puro (Zero npm install!) | Alimenta Banco Separado (Supabase SQL) + Firebase Brain
 */
'use strict';

const { buildFeatureMatrix } = require('../js/backtest-engine.js');
const { encodeEngineFeature16, VECTOR_VERSION, SAMPLE_PREFIX: VECTOR_PREFIX, splitSamples } = require('../js/ml-brain-bridge.js');
const SAMPLE_PREFIX = VECTOR_PREFIX + 'CLOUD_';
const TF_SECONDS = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14400 };
const horizonBars = tf => tf === '5m' || tf === '15m' ? 48 : 36;

const FIREBASE_DB_URL = String(process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();

function normalizeSupabaseUrl(raw) {
  const configured = String(raw || '').trim().replace(/^["']+|["']+$/g, '');
  if (!configured || /\s/.test(configured)) return '';
  const value = /^[a-z0-9]{15,32}$/i.test(configured)
    ? `https://${configured.toLowerCase()}.supabase.co`
    : (/^[a-z][a-z0-9+.-]*:/i.test(configured) ? configured : `https://${configured}`);
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !/^(?:\/|\/rest\/v1(?:\/[a-z0-9_]+)?\/?)$/i.test(url.pathname)) return '';
    return url.origin;
  } catch {
    return '';
  }
}

const SUPABASE_URL = normalizeSupabaseUrl(
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  'https://aenhisptimkzdhgbxdeg.supabase.co'
);
const SUPABASE_KEY = String(
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim().replace(/^["']+|["']+$/g, '');
const HAS_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);
const requestCoins = Number(process.env.ML_MAX_COINS || 24);
const MAX_COINS = Number.isFinite(requestCoins) ? Math.max(8, Math.min(40, Math.trunc(requestCoins))) : 24;
const TFS = ['5m', '15m', '1h', '4h'];
const CANDLE_FETCH_CONCURRENCY = 4;

const FEATURE_NAMES = [
  'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
  'CVD_Agressor_4v', 'Forca_vs_BTC', 'Sweep_Limpeza', 'Saida_Caixa_Decisao',
  'Fechamento_AntiTrap', 'Proximidade_Base_ATR', 'Aceleracao_EXP_USD', 'RSI_Saudavel',
  'Regime_BTC_Seguro', 'Corredor_Livre_ATR', 'Expansao_Volume', 'Alinhamento_EMAs'
];

const clamp = (v, lo = -1, hi = 1) => (!Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4)));
const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
const dot = (w, x, b = 0) => x.reduce((s, v, i) => s + v * (w[i] || 0), b);

function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] [${tag}] ${msg}`);
}

function sbHeaders(extra = {}) {
  const headers = { apikey: SUPABASE_KEY, ...extra };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  return headers;
}

async function fbReq(path, method = 'GET', body = null) {
  if (!FIREBASE_DB_URL.startsWith('https://')) throw new Error('FIREBASE_DB_URL inválida');
  const auth = FIREBASE_SECRET ? `?auth=${encodeURIComponent(FIREBASE_SECRET)}` : '';
  const r = await fetch(`${FIREBASE_DB_URL}/encryptos_v5/${path}.json${auth}`, {
    method,
    headers: body !== null ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
    body: body !== null ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000)
  });
  if (!r.ok) throw new Error(`Firebase ${path}: HTTP ${r.status}`);
  return r.json();
}

async function sbInsert(table, rows, upsert = false) {
  if (!rows.length) return { count: 0 };
  const prefer = upsert ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal';
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST', headers: sbHeaders({ 'Content-Type': 'application/json', Prefer: prefer }),
    body: JSON.stringify(rows), signal: AbortSignal.timeout(30000)
  });
  if (!r.ok) throw new Error(`Supabase ${table}: HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return { count: rows.length };
}

async function sbFetchRecentSamples(limit = 3500) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/ml_samples?select=*&id=like.${SAMPLE_PREFIX}*&order=candle_time.desc&limit=${limit}`, {
    headers: sbHeaders({ Accept: 'application/json' }), signal: AbortSignal.timeout(30000)
  });
  if (!r.ok) throw new Error(`Supabase ml_samples leitura: HTTP ${r.status}`);
  const data = await r.json();
  if (!Array.isArray(data)) throw new Error('Supabase ml_samples retornou dados inválidos');
  return data;
}

async function fetchKlinesVision(sym, tf, limit = 320) {
  const urls = [
    `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`,
    `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${limit}`
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 60) {
        return arr.filter(k => Number(k[6]) < Date.now()).map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: +k[1], high: +k[2], low: +k[3], close: +k[4],
          volume: +k[7] || (+k[5] * +k[4]), trades: +k[8] || 0, takerBuyVol: +k[10] || ((+k[7] || 0) * 0.5)
        }));
      }
    } catch (_) {}
  }
  return null;
}

function mineCausalSamplesForTf(sym, tf, c, btcC) {
  const features = buildFeatureMatrix({ symbol: sym, tf, candles: c, btcCandles: btcC });
  const samples = [];
  const H = horizonBars(tf), interval = TF_SECONDS[tf];
  if (!interval) return samples;
  const gaps = c.reduce((counts, candle, i) => {
    counts.push(i === 0 ? 0 : counts[i - 1] + (candle.time - c[i - 1].time !== interval ? 1 : 0));
    return counts;
  }, []);
  let cooldownUntil = 24;
  for (let i = 25; i < features.length - H; i++) {
    if (i < cooldownUntil || gaps[i + H] !== gaps[i]) continue;
    const cur = c[i], f = features[i], at = f.atr;
    const boxL = Math.min(...c.slice(i - 12, i).map(bar => bar.low));
    const sweep = f.wyckoffSpringBull || f.boxSweepReclaimUp || f.wyckoffReaccumSweepLps;
    const activity = cur.close > cur.open && f.tpsJumpRatio >= 1.45 && f.cvdImb4Pct >= 2;
    if (!sweep && !f.rangeReleaseUp && !activity && !f.liquidityVacuumTop) continue;
    const vec16 = encodeEngineFeature16(f);

    // Rotulagem Futura Honesta (descontando 0,15% de taxas + slippage)
    const entry = cur.close;
    const risk = Math.max(at * 0.65, entry * 0.0035, Math.min(at * 2.0, entry - Math.min(cur.low, boxL) + at * 0.15));
    const stop = entry - risk, liq1 = entry + risk * 1.55;
    let hitStop = false, hitBe = false, maxH = entry, minL = entry;
    let activeStop = stop, exit = c[i + H].close;
    for (let k = i + 1; k <= i + H; k++) {
      const fk = c[k];
      minL = Math.min(minL, fk.low);
      if (fk.low <= activeStop) {
        hitStop = !hitBe;
        exit = Math.min(activeStop, fk.open);
        break;
      }
      maxH = Math.max(maxH, fk.high);
      if (!hitBe && fk.high >= liq1) {
        hitBe = true;
        activeStop = entry * 1.0015;
      }
    }

    const mfePct = Number((((maxH - entry) / entry) * 100).toFixed(2));
    const maePct = Number((((entry - minL) / entry) * 100).toFixed(2));
    const netPct = Number((((hitBe ? (liq1 - entry) * 0.15 + (exit - entry) * 0.85 : exit - entry) / entry) * 100 - 0.15).toFixed(2));

    const minWinMfe = tf === '5m' ? 1.8 : tf === '15m' ? 2.6 : 4.0;
    const minMegaMfe = tf === '5m' ? 10.0 : tf === '15m' ? 18.0 : 28.0;
    const yWin = (!hitStop && hitBe && mfePct >= minWinMfe && netPct > 0.35) ? 1 : 0;
    const yMega = (!hitStop && mfePct >= minMegaMfe) ? 1 : 0;

    samples.push({
      id: `${SAMPLE_PREFIX}${sym}_${tf}_${cur.time}`,
      symbol: sym, tf, candle_time: cur.time, entry_price: entry,
      mfe_pct: mfePct, mae_pct: maePct, net_pct: netPct,
      y_win: yWin, y_mega: yMega,
      label: yMega ? 'MEGA_40_50' : yWin ? 'WIN' : (hitStop ? 'TRAP_LOSS' : 'SCRATCH'),
      vec16
    });
    cooldownUntil = i + 5;
  }
  return samples;
}

function trainLogisticHead(trainSet, testSet, targetKey = 'y_win') {
  const w = new Array(16).fill(0);
  let b = 0;
  const posCnt = Math.max(1, trainSet.filter((s) => s[targetKey] === 1).length);
  const negCnt = Math.max(1, trainSet.length - posCnt);
  const posWeight = Math.min(4.5, Math.max(1.0, negCnt / posCnt));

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
  for (let ep = 0; ep < 220; ep++) {
    const lr = 0.055 / (1 + ep * 0.012);
    for (const s of trainSet) {
      const y = s[targetKey] ? 1 : 0;
      const p = sigmoid(dot(w, s.vec16, b));
      const sampleW = y === 1 ? posWeight : 1.0;
      const err = (p - y) * sampleW;
      b -= lr * err;
      for (let j = 0; j < 16; j++) w[j] -= lr * (err * s.vec16[j] + 0.008 * w[j]);
    }
  }
  const lossAfter = calcLoss(testSet);

  let correct = 0, baseWins = 0, mlSelected = 0, mlWins = 0;
  for (const s of testSet) {
    const y = s[targetKey] ? 1 : 0;
    if (y === 1) baseWins++;
    const p = sigmoid(dot(w, s.vec16, b));
    if ((p >= 0.52 ? 1 : 0) === y) correct++;
    if (p >= 0.58) { mlSelected++; if (y === 1) mlWins++; }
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

async function main() {
  if (!SUPABASE_URL) throw new Error('SUPABASE_URL inválida. Informe a URL HTTPS do projeto ou a referência do projeto, sem parâmetros.');
  if (!SUPABASE_KEY) throw new Error('Chave Supabase ausente. Configure SUPABASE_SECRET_KEY ou SUPABASE_SERVICE_ROLE_KEY nos Secrets do Actions.');
  const [latestCloud, prevCompact] = await Promise.all([
    fbReq('standardized_latest', 'GET'),
    fbReq('ml_dataset_compact', 'GET')
  ]);

  const easCoins = latestCloud?.coins || latestCloud?.data || {};
  const fallbackPool = ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'XRPUSDT', 'BNBUSDT', 'ADAUSDT', 'FETUSDT', 'PENDLEUSDT', 'TAOUSDT', 'CKBUSDT', 'ARBUSDT', 'TIAUSDT'];
  const symbols = Array.from(new Set([...Object.keys(easCoins), ...fallbackPool]))
    .filter((s) => /^[A-Z0-9]{1,24}USDT$/.test(s) && s !== 'BTCUSDT')
    .slice(0, MAX_COINS);

  const btcByTf = Object.fromEntries(await Promise.all(TFS.map(async tf =>
    [tf, await fetchKlinesVision('BTCUSDT', tf, 320)])));

  const freshSamples = [];
  let missingSeries = 0;
  const requests = symbols.flatMap(sym => TFS.map(tf => ({ sym, tf })));
  for (let i = 0; i < requests.length; i += CANDLE_FETCH_CONCURRENCY) {
    const batch = await Promise.all(requests.slice(i, i + CANDLE_FETCH_CONCURRENCY).map(async ({ sym, tf }) => {
      const candles = await fetchKlinesVision(sym, tf, 320);
      return candles ? mineCausalSamplesForTf(sym, tf, candles, btcByTf[tf]) : null;
    }));
    for (const samples of batch) {
      if (samples) freshSamples.push(...samples);
      else missingSeries++;
    }
  }

  log('ML-HARVEST', `${freshSamples.length} amostras causais extraídas em ${symbols.length} moedas × ${TFS.length} TFs; ${missingSeries}/${requests.length} séries indisponíveis.`);
  if (missingSeries === requests.length) {
    throw new Error('Nenhuma série de velas disponível para as moedas selecionadas. O modelo anterior no Firebase foi preservado.');
  }

  // 1. Grava em lotes de 200 no Banco Geral Separado (Supabase PostgreSQL)
  let sbSaved = 0;
  if (SUPABASE_URL && SUPABASE_KEY) {
    for (let i = 0; i < freshSamples.length; i += 200) {
      const r = await sbInsert('ml_samples', freshSamples.slice(i, i + 200), true);
      sbSaved += r.count;
    }
  }

  // 2. Mescla histórico do Banco Separado (Supabase) + Buffer Firebase + Novas Amostras
  const sbHistory = await sbFetchRecentSamples(4000);
  const byId = new Map();
  for (const old of (Array.isArray(prevCompact?.samples) ? prevCompact.samples : [])) if (typeof old?.id === 'string') byId.set(old.id, old);
  for (const row of sbHistory) if (typeof row?.id === 'string' && Array.isArray(row.vec16)) byId.set(row.id, row);
  for (const cur of freshSamples) byId.set(cur.id, cur);

  const { trainSet, testSet } = splitSamples([...byId.values()].filter(row => row.id.startsWith(SAMPLE_PREFIX)), row =>
    Number(row.candle_time) + (horizonBars(row.tf) + 1) * (TF_SECONDS[row.tf] || Infinity));
  if (trainSet.length < 10 || testSet.length < 3) throw new Error('Amostras insuficientes após purga temporal.');
  const dataset = [...trainSet, ...testSet];

  const winHead = trainLogisticHead(trainSet, testSet, 'y_win');
  const megaHead = trainLogisticHead(trainSet, testSet, 'y_mega');

  // Ranking dos indicadores que a máquina realmente aprendeu que mais puxam Gain vs Stop
  const featureImportance = FEATURE_NAMES.map((name, idx) => ({
    idx, name, weightWin: winHead.weights[idx], weightMega: megaHead.weights[idx]
  })).sort((a, b) => b.weightWin - a.weightWin);

  // Timeframe escolhido apenas por amostras elegíveis de treino.
  const bestTfByCoin = {};
  const profiles = new Map();
  for (const sample of trainSet) {
    const key = sample.symbol + ':' + sample.tf;
    const p = profiles.get(key) || { symbol: sample.symbol, tf: sample.tf, trades: 0, netPct: 0, wins: 0, maxWavePct: 0 };
    p.trades++;
    p.netPct += sample.net_pct;
    p.wins += sample.y_win;
    p.maxWavePct = Math.max(p.maxWavePct, sample.mfe_pct);
    profiles.set(key, p);
  }
  for (const p of profiles.values()) {
    if (p.trades < 2) continue;
    const previous = bestTfByCoin[p.symbol];
    if (!previous || p.netPct / p.trades > previous.netPct / previous.trades) {
      bestTfByCoin[p.symbol] = { bestTf: p.tf, trades: p.trades, netPct: p.netPct,
        winRate: Math.round(p.wins * 100 / p.trades), maxWavePct: p.maxWavePct };
    }
  }

  const brainPayload = {
    schema: 'encryptos.ml.brain.v1',
    vectorVersion: VECTOR_VERSION,
    isRealTrainedModel: true,
    trainedAt: Date.now(),
    trainedIso: new Date().toISOString(),
    dedicatedDbActive: Boolean(HAS_SUPABASE && sbSaved > 0),
    totalSamplesInDb: dataset.length,
    trainCount: trainSet.length,
    oosTestCount: testSet.length,
    megaSamplesCount: dataset.filter((d) => d.y_mega === 1).length,
    featureNames: FEATURE_NAMES,
    winModel: winHead,
    megaModel: megaHead,
    topDrivers: featureImportance.slice(0, 5),
    topTraps: featureImportance.slice(-3).reverse(),
    bestTfByCoin
  };

  await sbInsert('ml_models', [{
      sample_count: dataset.length,
      oos_accuracy_pct: winHead.oosAccuracyPct,
      oos_lift_pct: winHead.oosLiftPct,
      loss_before: winHead.lossBefore,
      loss_after: winHead.lossAfter,
      weights_win: winHead.weights,
      weights_mega: megaHead.weights
    }], false);
  await fbReq('ml_dataset_compact', 'PUT', { updatedAt: Date.now(), count: Math.min(700, dataset.length), samples: dataset.slice(-700) });
  await fbReq('ml_brain_live', 'PUT', brainPayload);

  log('ML-DONE', `✅ Cérebro Treinado! Amostras: ${dataset.length} (Supabase +${sbSaved}) | LogLoss: ${winHead.lossBefore} -> ${winHead.lossAfter} | WinRate OOS: Base ${winHead.baseOosWinRatePct}% -> ML ${winHead.mlOosWinRatePct}% (Lift ${winHead.oosLiftPct >= 0 ? '+' : ''}${winHead.oosLiftPct}%)`);
}

if (require.main === module) main().catch((err) => {
  console.error('[ML-FATAL]', err.message || err);
  process.exit(1);
});

module.exports = { normalizeSupabaseUrl, mineCausalSamplesForTf, sbHeaders, sbInsert, sbFetchRecentSamples, fbReq, main };

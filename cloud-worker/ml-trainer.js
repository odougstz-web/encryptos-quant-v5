/**
 * TREINADOR REAL DE MACHINE LEARNING NA NUVEM — cloud-worker/ml-trainer.js (v1.0)
 * Node.js 20 Puro (Zero npm install!) | Alimenta Banco Separado (Supabase SQL) + Firebase Brain
 *
 * O que faz sozinho a cada ciclo na nuvem:
 * 1. Lê as moedas ativas + Top 3 maturadas do Firebase e coleta klines multi-TF (5m, 15m, 1h, 4h) via Binance Vision (imune a HTTP 451 nos EUA).
 * 2. Extrai o Vetor Causal 16D (X_t) no instante exato do gatilho (zero vazamento de futuro) e rotula o desfecho real pós-0,15% (Y_t+H).
 * 3. Grava todas as amostras no Banco Geral Separado (Supabase PostgreSQL: tabela ml_samples) + espelho compacto.
 * 4. Treina Regressão Logística 16D real via SGD + Regularização L2 (70% Treino / 30% Teste Cego OOS) para Win e Mega-Ondas (+25% a +50%+).
 * 5. Publica os pesos treinados + métricas reais de convergência (Log-Loss, OOS Accuracy, Lift e Melhor TF por moeda) em /encryptos_v5/ml_brain_live.json.
 */
'use strict';

const FIREBASE_DB_URL = String(process.env.FIREBASE_DB_URL || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim().replace(/\/+$/, '');
const FIREBASE_SECRET = String(process.env.FIREBASE_SECRET || '').trim();
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
const SUPABASE_KEY = String(process.env.SUPABASE_KEY || '').trim();
const MAX_COINS = Math.max(8, Math.min(40, Number(process.env.ML_MAX_COINS || 24)));
const TFS = ['5m', '15m', '1h', '4h'];

const FEATURE_NAMES = [
  'Proxy_OI_por_volume_CVD', 'Proxy_LSR_por_CVD_RSI', 'Compressao_R3_R5', 'Salto_TPS_HFT',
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
  const r = await fetch(`${SUPABASE_URL}/rest/v1/ml_samples?select=*&order=candle_time.desc&limit=${limit}`, {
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
      const r = await fetch(u, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) continue;
      const arr = await r.json();
      if (Array.isArray(arr) && arr.length >= 60) {
        return arr.map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: +k[1], high: +k[2], low: +k[3], close: +k[4],
          vol: +k[7] || (+k[5] * +k[4]), trades: +k[8] || 0, buyVol: +k[10] || ((+k[7] || 0) * 0.5)
        }));
      }
    } catch (_) {}
  }
  return null;
}

function calcEma(vals, per) {
  const k = 2 / (per + 1), out = new Array(vals.length);
  let e = vals[0] || 0;
  for (let i = 0; i < vals.length; i++) { e = i === 0 ? vals[i] : vals[i] * k + e * (1 - k); out[i] = e; }
  return out;
}

function mineCausalSamplesForTf(sym, tf, c, btcC) {
  const closes = c.map((x) => x.close);
  const e9 = calcEma(closes, 9), e21 = calcEma(closes, 21), e50 = calcEma(closes, 50);
  const btcMap = new Map((btcC || []).map((b) => [b.time, b]));
  let lastBtc = btcC?.[0]?.close || 1;
  const ratio = c.map((b) => { if (btcMap.has(b.time)) lastBtc = btcMap.get(b.time).close; return sym === 'BTCUSDT' ? b.close : b.close / Math.max(1e-9, lastBtc); });
  const rf = calcEma(ratio, 6), rs = calcEma(ratio, 18);

  const atr = new Array(c.length).fill(0), rsi = new Array(c.length).fill(50);
  let ag = 0, al = 0;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    atr[i] = i < 14 ? tr : (atr[i - 1] * 13 + tr) / 14;
    const d = closes[i] - closes[i - 1], g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
    ag = i <= 14 ? (ag * (i - 1) + g) / i : (ag * 13 + g) / 14;
    al = i <= 14 ? (al * (i - 1) + l) / i : (al * 13 + l) / 14;
    rsi[i] = 100 - 100 / (1 + (al === 0 ? 100 : ag / al));
  }

  const samples = [];
  let cooldownUntil = 24;

  // Horizonte futuro H reservado estritamente p/ rotular Y (zero look-ahead no vetor X!)
  const H = tf === '5m' ? 48 : tf === '15m' ? 48 : 36;
  for (let i = 25; i < c.length - H; i++) {
    if (i < cooldownUntil) continue;
    const cur = c[i], at = Math.max(atr[i], cur.close * 0.0025);
    const span = Math.max(cur.high - cur.low, cur.close * 0.0002);

    const w12 = c.slice(i - 12, i), w32 = c.slice(Math.max(0, i - 32), i);
    const boxH = Math.max(...w12.map((x) => x.high)), boxL = Math.min(...w12.map((x) => x.low));
    const span32 = Math.max(1e-9, Math.max(...w32.map((x) => x.high)) - Math.min(...w32.map((x) => x.low)));
    const compRatio = (boxH - boxL) / span32;
    const rngLvl = compRatio <= 0.26 ? 5 : compRatio <= 0.36 ? 4 : compRatio <= 0.48 ? 3 : 2;

    const avgTrd = Math.max(1, w12.reduce((s, x) => s + (x.trades || 1), 0) / w12.length);
    const tpsJump = (cur.trades || avgTrd) / avgTrd;
    const avgVol = Math.max(1e-9, w12.reduce((s, x) => s + x.vol, 0) / w12.length);
    const volRatio = cur.vol / avgVol;

    let d4 = 0, v4 = 0, posBars = 0;
    for (let k = i - 3; k <= i; k++) {
      const delta = 2 * c[k].buyVol - c[k].vol;
      d4 += delta; v4 += Math.max(1e-9, c[k].vol);
      if (delta > 0) posBars++;
    }
    const cvdPct = (d4 / v4) * 100;

    const sweepUp = Math.min(cur.low, c[i - 1].low) < boxL * 0.9992 && cur.close > boxL && cur.close > cur.open;
    const releaseUp = rngLvl >= 3 && cur.close > boxH && cur.open <= boxH * 1.004;
    const hftWake = cur.close > cur.open && tpsJump >= 1.45 && cvdPct >= 2.0;
    if (!sweepUp && !releaseUp && !hftWake) continue;

    // Proxies históricos: não atribuir observações atuais a candles passados.
    const oiBull = volRatio >= 1.22 && cvdPct >= 2.2;
    const lsrBull = cvdPct >= 1.8 && rsi[i] <= 69;
    const expUsd = ((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000;
    const expBtc = sym === 'BTCUSDT' ? expUsd : ((rf[i] - rs[i]) / Math.max(1e-9, rs[i])) * 1000;
    const upperWick = (cur.high - Math.max(cur.open, cur.close)) / span;
    const lowerWick = (Math.min(cur.open, cur.close) - cur.low) / span;
    const closePos = (cur.close - cur.low) / span;
    const distBaseAtr = (cur.close - boxL) / at;
    const resAbove = Math.max(...w32.map((x) => x.high));
    const roomAtr = resAbove > cur.close * 1.003 ? (resAbove - cur.close) / at : 3.2;
    const emaScore = (cur.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 2 : -2);
    const btcBar = btcMap.get(cur.time), btcPrev = btcMap.get(c[i - 4]?.time);
    const btcOk = !btcBar || !btcPrev || ((btcBar.close - btcPrev.close) / btcPrev.close) > -0.009 || expBtc > 2.5;

    const vec16 = [
      clamp((oiBull ? 0.65 : -0.45) + (cvdPct >= 2.2 ? 0.25 : 0)),
      clamp(lsrBull ? 0.72 : -0.45),
      clamp(((rngLvl - 2) / 3) * 0.85),
      clamp(Math.tanh((tpsJump - 1.15) / 0.95)),
      clamp(Math.tanh(cvdPct / 5.5) * 0.72 + (posBars >= 3 ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5)),
      clamp((sweepUp ? 0.85 : -0.15) + (lowerWick >= 0.26 ? 0.20 : 0)),
      clamp((releaseUp ? 0.75 : 0) + (closePos >= 0.62 ? 0.25 : -0.25)),
      clamp((upperWick <= 0.40 && closePos >= 0.55 ? 0.60 : -0.65)),
      clamp(1.0 - distBaseAtr / 2.3),
      clamp(Math.tanh(expUsd / 5.0)),
      clamp(rsi[i] >= 48 && rsi[i] <= 68 ? 0.85 : rsi[i] > 73 ? -0.90 : 0.20),
      clamp(btcOk ? 0.75 : -0.65),
      clamp(Math.tanh((roomAtr - 1.35) / 1.8)),
      clamp(Math.tanh((volRatio - 1.0) / 1.1)),
      clamp(emaScore / 6)
    ];

    // Rotulagem Futura Honesta (descontando 0,15% de taxas + slippage)
    const entry = cur.close;
    const risk = Math.max(at * 0.65, entry * 0.0035, Math.min(at * 2.0, entry - Math.min(cur.low, boxL) + at * 0.15));
    const stop = entry - risk, liq1 = entry + risk * 1.55;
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
      ? Number(((-risk / entry) * 100 - 0.15).toFixed(2))
      : Number(((hitBe ? mfePct * 0.68 : ((c[i + H].close - entry) / entry) * 100) - 0.15).toFixed(2));

    const minWinMfe = tf === '5m' ? 1.8 : tf === '15m' ? 2.6 : 4.0;
    const minMegaMfe = tf === '5m' ? 10.0 : tf === '15m' ? 18.0 : 28.0;
    const yWin = (!hitStop && hitBe && mfePct >= minWinMfe && netPct > 0.35) ? 1 : 0;
    const yMega = (!hitStop && mfePct >= minMegaMfe) ? 1 : 0;

    samples.push({
      id: `V2_${sym}_${tf}_${cur.time}`,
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
  if (!SUPABASE_URL.startsWith('https://') || !SUPABASE_KEY) throw new Error('SUPABASE_URL e SUPABASE_KEY são obrigatórias');
  log('ML-BOOT', 'Iniciando treinador com Supabase e Firebase');

  const [latestCloud, top3Cloud, prevCompact] = await Promise.all([
    fbReq('standardized_latest', 'GET'),
    fbReq('ml_top3_tracker', 'GET'),
    fbReq('ml_dataset_compact', 'GET')
  ]);

  const easCoins = latestCloud?.coins || latestCloud?.data || {};
  const fallbackPool = ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'XRPUSDT', 'BNBUSDT', 'ADAUSDT', 'FETUSDT', 'PENDLEUSDT', 'TAOUSDT', 'CKBUSDT', 'ARBUSDT', 'TIAUSDT'];
  const symbols = Array.from(new Set([...Object.keys(easCoins), ...fallbackPool]))
    .filter((s) => s.endsWith('USDT') && s !== 'BTCUSDT')
    .slice(0, MAX_COINS);

  const btcByTf = {};
  for (const tf of TFS) btcByTf[tf] = await fetchKlinesVision('BTCUSDT', tf, 320);

  const freshSamples = [];
  const coinTfScores = {};

  for (const sym of symbols) {
    coinTfScores[sym] = {};
    for (const tf of TFS) {
      const kl = await fetchKlinesVision(sym, tf, 320);
      if (!kl) continue;
      const mined = mineCausalSamplesForTf(sym, tf, kl, btcByTf[tf]);
      freshSamples.push(...mined);

      if (mined.length >= 2) {
        const netSum = mined.reduce((a, b) => a + b.net_pct, 0);
        const wr = Math.round((mined.filter((m) => m.y_win === 1).length / mined.length) * 100);
        const maxMfe = Math.max(...mined.map((m) => m.mfe_pct));
        coinTfScores[sym][tf] = { trades: mined.length, winRate: wr, netPct: Number(netSum.toFixed(1)), maxWavePct: maxMfe };
      }
    }
  }

  // Converte também cada Top 3 já maturada pelo Coletor 24h em amostra oficial de treino!
  for (const h of (top3Cloud?.historyCompact || [])) {
    if (Array.isArray(h?.v16) && h.v16.length === 16 && h.lbl && h.lbl !== 'TRACKING') {
      const yWin = ['WIN', 'MEGA_WIN', 'MEGA_40_50'].includes(h.lbl) ? 1 : 0;
      const yMega = ['MEGA_WIN', 'MEGA_40_50'].includes(h.lbl) || (h.mfe || 0) >= 18 ? 1 : 0;
      freshSamples.push({
        id: `TOP3_${h.id}`, symbol: h.s, tf: '15m', candle_time: h.t0, entry_price: h.p0,
        mfe_pct: h.mfe || 0, mae_pct: h.mae || 0, net_pct: Number(((h.rEnd || 0) - 0.15).toFixed(2)),
        y_win: yWin, y_mega: yMega, label: h.lbl, vec16: h.v16
      });
    }
  }

  log('ML-HARVEST', `${freshSamples.length} amostras causais extraídas em ${symbols.length} moedas × 4 TFs.`);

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
  for (const old of (Array.isArray(prevCompact?.samples) ? prevCompact.samples : [])) if (old?.id?.startsWith('V2_') || old?.id?.startsWith('TOP3_')) byId.set(old.id, old);
  for (const row of sbHistory) if ((row?.id?.startsWith('V2_') || row?.id?.startsWith('TOP3_')) && Array.isArray(row.vec16)) byId.set(row.id, row);
  for (const cur of freshSamples) byId.set(cur.id, cur);

  const dataset = Array.from(byId.values()).sort((a, b) => a.candle_time - b.candle_time);
  if (dataset.length < 20) throw new Error(`Amostras insuficientes para treino (${dataset.length}).`);

  const splitIdx = Math.floor(dataset.length * 0.70);
  const testSet = dataset.slice(splitIdx);
  const cutoff = testSet[0].candle_time;
  const labelHorizonSec = (s) => s.id.startsWith('TOP3_') ? 240 * 60 : ({ '5m': 48 * 300, '15m': 48 * 900, '1h': 36 * 3600, '4h': 36 * 14400 }[s.tf] || Infinity);
  const trainSet = dataset.slice(0, splitIdx).filter((s) => s.candle_time + labelHorizonSec(s) < cutoff);
  if (trainSet.length < 10 || testSet.length < 3) throw new Error('Amostras insuficientes após separação temporal do teste.');

  const winHead = trainLogisticHead(trainSet, testSet, 'y_win');
  const megaHead = trainLogisticHead(trainSet, testSet, 'y_mega');

  // Ranking dos indicadores que a máquina realmente aprendeu que mais puxam Gain vs Stop
  const featureImportance = FEATURE_NAMES.map((name, idx) => ({
    idx, name, weightWin: winHead.weights[idx], weightMega: megaHead.weights[idx]
  })).sort((a, b) => b.weightWin - a.weightWin);

  // Mapa do Melhor Timeframe aprendido por moeda
  const bestTfByCoin = {};
  for (const [sym, tfMap] of Object.entries(coinTfScores)) {
    const entries = Object.entries(tfMap).sort((a, b) => (b[1].netPct + b[1].maxWavePct * 0.4) - (a[1].netPct + a[1].maxWavePct * 0.4));
    if (entries.length) bestTfByCoin[sym] = { bestTf: entries[0][0], ...entries[0][1] };
  }

  const brainPayload = {
    schema: 'encryptos.ml.brain.v1',
    isRealTrainedModel: true,
    trainedAt: Date.now(),
    trainedIso: new Date().toISOString(),
    dedicatedDbActive: Boolean(SUPABASE_URL && SUPABASE_KEY),
    totalSamplesInDb: dataset.length, // Tamanho do conjunto de treino, não contagem total da tabela.
    sampleCountMeaning: 'dataset_de_treino',
    samplesUpserted: sbSaved,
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
  process.exitCode = 1;
});

module.exports = { sbHeaders, sbInsert, sbFetchRecentSamples, fbReq, mineCausalSamplesForTf, trainLogisticHead, main };
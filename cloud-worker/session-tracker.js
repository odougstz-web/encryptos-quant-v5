'use strict';

const { encodeSessionVec16 } = require('../js/ml/feature-vec16.js');

function createSessionTracker({ fbRequest, log, r2, normSym, numScalar, clamp1, SKIP_META_KEYS, MATRIX_COLS, LEGACY_COINS_CAP, updateTop3TrackerAndMl }) {
async function loadInitialSessionsState() {
  const base = { startedAt: Date.now(), ticks: 0, lastSaveTs: 0, bySym: {} };
  const saved = await fbRequest('sessions_tracker', 'GET');
  if (saved && saved.bySym && typeof saved.bySym === 'object') {
    base.startedAt = saved.startedAt || Date.now();
    base.ticks = Number(saved.ticks) || 0;
    base.bySym = saved.bySym;
    log('SESSIONS-BOOT', `Memória Sessions restaurada (${Object.keys(base.bySym).length} moedas acompanhadas).`);
  }
  return base;
}

async function saveSessionsState(sessionsState, force = false) {
  const now = Date.now();
  if (!force && now - sessionsState.lastSaveTs < 60000) return;
  sessionsState.lastSaveTs = now;
  await fbRequest('sessions_tracker', 'PUT', {
    schema: 'encryptos.sessions.v1',
    startedAt: sessionsState.startedAt,
    updatedAt: now,
    ticks: sessionsState.ticks,
    coinCount: Object.keys(sessionsState.bySym).length,
    bySym: sessionsState.bySym
  });
}

function decaySessionsOnCleanup(sessionsState) {
  for (const [sym, s] of Object.entries(sessionsState.bySym)) {
    s.hEb = Math.floor((s.hEb || 0) * 0.72);
    s.hOi = Math.floor((s.hOi || 0) * 0.72);
    s.hRng = Math.floor((s.hRng || 0) * 0.72);
    s.hHft = Math.floor((s.hHft || 0) * 0.72);
    s.pkEb = r2((s.pkEb || 0) * 0.80);
    if (s.hEb === 0 && s.hOi === 0 && s.hRng === 0 && s.hHft === 0) delete sessionsState.bySym[sym];
  }
}

/**
 * Classifica cada uma das 520+ moedas nos 4 Estágios Operacionais + atualiza Memória Sessions:
 * Estágio 1: 📦 ACUMULANDO NA MOLA (Range R4/R5 + OI firme + Preço/RSI quietos)
 * Estágio 2: 🧬 SESSIONS ESFRIOU (Bateu EXP_BTC várias vezes na sessão, macro vivo e RSI/TPS recuaram p/ Reload!)
 * Estágio 3: 🎯 PRESTES A ESTOURAR / SAINDO NA RAIZ (Vinha de Mola/Sessions + Ignição HFT/OI/LSR agora c/ RSI <= 65!)
 * Estágio 4: 🚀 JÁ ESTOURARAM (Score alto, mas já esticou RSI > 65 ou EXP5m >= 9.5 — alerta anti-FOMO)
 */
async function processAllCoinsSessionsAndPublish(rawJson, viaLabel, sessionsState, mlState) {
  if (!rawJson || rawJson.length < 80) return null;
  let parsed = null;
  try { parsed = JSON.parse(rawJson); } catch (_) { return null; }

  const container = (parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data))
    ? parsed.data
    : (parsed?.coins && typeof parsed.coins === 'object' ? parsed.coins : parsed);
  if (!container || typeof container !== 'object') return null;

  const entries = Object.entries(container).filter(([k, v]) => !SKIP_META_KEYS.has(k.toLowerCase()) && normSym(k) && v && typeof v === 'object');
  if (!entries.length) return null;

  sessionsState.ticks++;
  const now = Date.now();
  const btcEntry = entries.find(([k]) => normSym(k) === 'BTCUSDT');
  const btcObj = btcEntry ? btcEntry[1] : {};
  const btcExp = {
    '1m': numScalar(btcObj['exp:1m'], 0),
    '5m': numScalar(btcObj['exp:5m'], 0),
    '15m': numScalar(btcObj['exp:15m'], 0),
    '1h': numScalar(btcObj['exp:1h'], 0),
    '4h': numScalar(btcObj['exp:4h'], 0)
  };

  const matrixRows = {};
  const stages = { 1: [], 2: [], 3: [], 4: [] };
  const allEvaluated = [];
  const rawBySym = {};
  const priceMap = {};

  for (const [rawKey, raw] of entries) {
    const sym = normSym(rawKey);
    if (!sym || matrixRows[sym]) continue;
    const p = numScalar(raw['price:1m'] ?? raw.price ?? raw['price:5m'], 0);
    if (p <= 0) continue;
    priceMap[sym] = p;
    const isBtc = sym === 'BTCUSDT';

    const c1d = r2(numScalar(raw['price_change:1D'] ?? raw.price_change_24h, 0));
    const oi5 = r2(numScalar(raw['oi:5m'] ?? raw.oi, 0));
    const oiTr5Raw = numScalar(raw['oi_trend:5m'] ?? raw.oi_trend, null);
    const oiTr4h = r2(numScalar(raw['oi_trend:4h'], 0));
    const oiTr5 = r2(oiTr5Raw !== null ? oiTr5Raw : oiTr4h * 0.22);

    const lsr5 = r2(numScalar(raw['lsr:5m'] ?? raw.lsr, 1.45));
    const lsrTr5 = r2(numScalar(raw['lsr_trend:5m'] ?? raw.lsr_trend, 0));
    const lsrTr4h = r2(numScalar(raw['lsr_trend:4h'], 0));

    const tps1 = r2(numScalar(raw['trades_second:1m'] ?? raw.trades_second, 0));
    const tps5 = r2(numScalar(raw['trades_second:5m'], tps1));
    const tps30 = r2(numScalar(raw['trades_second:30m'], tps5));
    const tpsBase = Math.max(0.25, tps30 > 0 ? tps30 : (tps5 > 0 ? tps5 : (tps1 || 1)));
    const tpsR = r2(tps1 / tpsBase);
    const tl1 = numScalar(raw['trades_level:1m'], 0);
    const tl5 = numScalar(raw['trades_level:5m'], 0);
    const maxTl = Math.max(tl1, tl5);

    const e1 = r2(numScalar(raw['exp:1m'], 0));
    const e5 = r2(numScalar(raw['exp:5m'] ?? raw.exp, e1));
    const e15 = r2(numScalar(raw['exp:15m'], e5));
    const e1h = r2(numScalar(raw['exp:1h'], e15));
    const e4h = r2(numScalar(raw['exp:4h'], e1h));

    // Auto-deriva EXP_BTC caso o layout aberto no eAssets venha sem a coluna exp_btc!
    const resolveEb = (tf, eVal) => {
      if (isBtc) return 0;
      const direct = numScalar(raw[`exp_btc:${tf}`], null);
      if (direct !== null && direct !== 0) return r2(direct);
      return (eVal !== 0 || btcExp[tf] !== 0) ? r2(eVal - btcExp[tf]) : 0;
    };
    const eb1 = resolveEb('1m', e1);
    const eb5 = resolveEb('5m', e5);
    const eb15 = resolveEb('15m', e15);
    const eb1h = resolveEb('1h', e1h);
    const eb4h = resolveEb('4h', e4h);

    const rsi1 = Math.round(numScalar(raw['rsi:1m'], 50));
    const rsi5 = Math.round(numScalar(raw['rsi:5m'] ?? raw.rsi, rsi1));
    const rsi15 = Math.round(numScalar(raw['rsi:15m'] ?? raw['rsi:30m'], rsi5));

    const rng5 = numScalar(raw['range_level:5m'] ?? raw['range_level:1m'], 0);
    const rng15 = numScalar(raw['range_level:15m'], 0);
    const rng1h = numScalar(raw['range_level:1h'], 0);
    const rng4h = numScalar(raw['range_level:4h'], 0);
    const maxRng = Math.max(rng5, rng15, rng1h, rng4h);

    const em5 = numScalar(raw['ema_trend:5m'] ?? raw['ema_trend:1m'], 0);
    const em1h = numScalar(raw['ema_trend:1h'] ?? raw['ema_trend:1D'], 0);

    // Atualiza contadores Sessions da moeda
    const sess = sessionsState.bySym[sym] || { hEb: 0, pkEb: 0, hOi: 0, hRng: 0, hHft: 0 };
    if (!isBtc) {
      if (eb5 >= 1.6 || (eb15 >= 1.4 && eb1h > 0)) sess.hEb = Math.min(999, (sess.hEb || 0) + 1);
      if (eb5 > (sess.pkEb || 0)) sess.pkEb = eb5;
      if (oiTr5 > 0.25 && lsrTr5 < -0.20) sess.hOi = Math.min(999, (sess.hOi || 0) + 1);
      if (maxRng >= 4) sess.hRng = Math.min(999, (sess.hRng || 0) + 1);
      if (tpsR >= 1.40 || maxTl >= 2) sess.hHft = Math.min(999, (sess.hHft || 0) + 1);
      sessionsState.bySym[sym] = sess;
    }

    // Pontuação base dos 4 Pilares
    const p1 = Math.min(25, (oiTr5 > 0.3 ? 16 : oiTr5 > 0 ? 10 : 2) + (oiTr5 > 2.0 ? 6 : 0) + (oiTr4h > 2 ? 3 : 0));
    const p2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : lsrTr5 < 0 ? 10 : 2) + (lsrTr5 < -2.5 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
    const p3 = Math.min(25, (maxTl >= 2 ? 11 : maxTl >= 1 ? 6 : 0) + (tpsR >= 1.8 ? 10 : tpsR >= 1.3 ? 6 : 1) + (maxRng >= 4 ? 4 : maxRng === 3 ? 2 : 0));
    let p4 = (e5 > 0 ? 8 : 0) + ((isBtc ? e15 > 0 : eb5 > 0) ? 10 : 0) + ((isBtc ? e1h > 0 : eb1h > 0) ? 7 : 0);
    if (rsi5 > 74 || rsi15 > 76) p4 = Math.max(0, p4 - 16);
    const sc4p = Math.round(p1 + p2 + p3 + Math.min(25, p4));

    // Detector "Sessions Esfriou" (Apareceu várias vezes no EXP_BTC hoje, estrutura 1h/4h viva, mas RSI e TPS esfriaram!)
    const hadSessionStrength = sess.hEb >= 3 || sess.pkEb >= 3.2;
    const macroAlive = eb1h > 0 || eb4h > 0 || oiTr4h > 1.2;
    const cooledNow = !isBtc && hadSessionStrength && macroAlive && rsi5 >= 36 && rsi5 <= 57 && tpsR <= 1.22 && e1 <= 2.5;

    // Classificação nos 4 Estágios da Onda
    let stg = 0, stgSc = sc4p;
    if (!isBtc) {
      const hasCauseOrHistory = maxRng >= 3 || sess.hRng >= 3 || sess.hEb >= 2 || sess.hOi >= 2;
      const rootIgniting = hasCauseOrHistory &&
        (oiTr5 > 0 || oiTr4h > 1.5) && lsrTr5 <= 0 &&
        (tpsR >= 1.28 || maxTl >= 1) &&
        (e1 > 0 || e5 > 0) && (eb5 > 0 || eb1 > 0.3) &&
        rsi5 >= 45 && rsi5 <= 65 && rsi15 <= 67 && e5 < 9.5;

      const alreadyExploded = (sc4p >= 64 && (rsi5 > 65 || e5 >= 9.5)) || rsi5 >= 70 || e5 >= 12.0;
      const silentAccum = (maxRng >= 4 || (maxRng === 3 && sess.hRng >= 4)) &&
        rsi5 >= 38 && rsi5 <= 61 && Math.abs(e5) <= 4.5 &&
        (oiTr5 >= 0 || oiTr4h > 1.0) && lsrTr5 <= 0.35;

      if (rootIgniting) {
        stg = 3; // 🎯 Prestes a Estourar / Saindo na Raiz!
        stgSc = Math.min(99, Math.round(sc4p + (maxRng >= 4 ? 10 : 5) + Math.min(10, sess.hEb * 1.5) + (tpsR >= 1.6 ? 6 : 0)));
      } else if (cooledNow) {
        stg = 2; // 🧬 Forte vs BTC na Sessão que Esfriou (Reload LPS!)
        stgSc = Math.min(98, Math.round(52 + Math.min(22, sess.hEb * 2.5) + (maxRng >= 3 ? 10 : 0) + (oiTr5 >= 0 ? 8 : 0) + (lsrTr5 < 0 ? 6 : 0)));
      } else if (silentAccum) {
        stg = 1; // 📦 Acumulando na Mola R4/R5
        stgSc = Math.min(96, Math.round(48 + maxRng * 6 + Math.min(14, sess.hRng * 1.5) + (oiTr5 > 0 ? 8 : 0) + (lsrTr5 < 0 ? 6 : 0)));
      } else if (alreadyExploded) {
        stg = 4; // 🚀 Já Estouraram (Expansão / Cuidado Topo)
        stgSc = sc4p;
      }
    }

    const rowArr = [
      p, c1d, oi5, oiTr5, oiTr4h, lsr5, lsrTr5, lsrTr4h,
      tps1, tps5, tps30, tpsR, tl1, tl5,
      e1, e5, e15, e1h, e4h,
      eb1, eb5, eb15, eb1h, eb4h,
      rsi1, rsi5, rsi15, rng5, rng15, rng1h, rng4h, em5, em1h,
      stg, stgSc, sc4p, sess.hEb || 0, sess.pkEb || 0, sess.hOi || 0, sess.hRng || 0, sess.hHft || 0, cooledNow ? 1 : 0
    ];
    matrixRows[sym] = rowArr;

    // Enriquecimento limpo p/ dicionário curado e Top 3 Auto-ML
    rawBySym[sym] = {
      ...raw,
      price: p,
      'exp_btc:1m': eb1, 'exp_btc:5m': eb5, 'exp_btc:15m': eb15, 'exp_btc:1h': eb1h, 'exp_btc:4h': eb4h,
      __stage: stg, __stageScore: stgSc,
      __session: { hEb: sess.hEb || 0, pkEb: sess.pkEb || 0, hOi: sess.hOi || 0, hRng: sess.hRng || 0, hHft: sess.hHft || 0, cooled: cooledNow }
    };

    if (stg >= 1 && stg <= 4) stages[stg].push({ sym, stg, stgSc, sc4p, tpsR });
    if (!isBtc && rsi5 <= 73 && rsi15 <= 75) {
      const norm6 = [
        clamp1(oiTr5 > 0.3 ? 0.85 : oiTr5 > 0 ? 0.45 : -0.55),
        clamp1(lsrTr5 < -0.3 ? 0.85 : lsrTr5 < 0 ? 0.45 : -0.55),
        clamp1(maxRng >= 4 ? 0.90 : maxRng === 3 ? 0.45 : -0.25),
        clamp1(Math.tanh((tpsR - 1.15) / 0.9) * 0.72 + Math.min(1, maxTl / 3) * 0.35),
        clamp1(Math.tanh(eb5 / 4.2)),
        clamp1((rsi5 >= 46 && rsi5 <= 65) ? 0.85 : 0.15)
      ];
      allEvaluated.push({
        sym, price: p, stg, stgSc, score: sc4p, tpsRatio: tpsR, norm6,
        f10: [oiTr5, lsrTr5, lsr5, tps1, tpsR, maxTl, e5, eb5, maxRng, rsi5],
        v16: encodeSessionVec16({ norm6, maxRng, oiTr5, e5, cooledNow, lsrTr5, stg, e1, rsi5, btcExp, tpsR, em5 }, clamp1)
      });
    }
  }

  for (const k of [1, 2, 3, 4]) stages[k].sort((a, b) => (b.stgSc - a.stgSc) || (b.tpsR - a.tpsR));

  // Dicionário Smart-64 p/ retrocompatibilidade imediata antes mesmo do Passo 2
  const curatedCoins = {};
  const addCurated = (s) => {
    if (!s || curatedCoins[s] || !rawBySym[s] || Object.keys(curatedCoins).length >= LEGACY_COINS_CAP) return;
    const slim = {};
    for (const [mk, mv] of Object.entries(rawBySym[s])) slim[mk] = Array.isArray(mv) ? mv.slice(-8) : mv;
    curatedCoins[s] = slim;
  };
  addCurated('BTCUSDT');
  stages[3].slice(0, 20).forEach((x) => addCurated(x.sym));
  stages[2].slice(0, 18).forEach((x) => addCurated(x.sym));
  stages[1].slice(0, 16).forEach((x) => addCurated(x.sym));
  stages[4].slice(0, 10).forEach((x) => addCurated(x.sym));
  for (const s of Object.keys(rawBySym)) {
    if (Object.keys(curatedCoins).length >= LEGACY_COINS_CAP) break;
    addCurated(s);
  }

  const totalMatrixCoins = Object.keys(matrixRows).length;
  const stagesSummary = {
    counts: {
      total: totalMatrixCoins,
      s1_accum: stages[1].length,
      s2_cooled: stages[2].length,
      s3_igniting: stages[3].length,
      s4_exploded: stages[4].length
    },
    s3_igniting: stages[3].slice(0, 20).map((x) => x.sym),
    s2_cooled: stages[2].slice(0, 20).map((x) => x.sym),
    s1_accum: stages[1].slice(0, 20).map((x) => x.sym),
    s4_exploded: stages[4].slice(0, 15).map((x) => x.sym)
  };

  const payload = {
    schema: 'encryptos.eassets.v2.matrix500',
    source: `Cloud500-${viaLabel || 'Panel'}`,
    format: 'matrix500+smart64',
    ts: now,
    updatedIso: new Date().toISOString(),
    coinCount: totalMatrixCoins,
    sessionTicks: sessionsState.ticks,
    stagesSummary,
    matrix: { cols: MATRIX_COLS, rows: matrixRows },
    coins: curatedCoins,
    data: curatedCoins
  };

  const savedOk = await fbRequest('standardized_latest', 'PUT', payload);
  await saveSessionsState(sessionsState, false);

  if (savedOk) {
    const kb = (JSON.stringify(payload).length / 1024).toFixed(1);
    log(
      'RADAR-500',
      `☁️ ${totalMatrixCoins} moedas (${kb}KB) | 🎯Raiz:${stages[3].length} | 🧬Esfriou:${stages[2].length} | 📦Mola:${stages[1].length} | 🚀Esticadas:${stages[4].length}`
    );
    await updateTop3TrackerAndMl(allEvaluated, priceMap, mlState, false);
    return { totalMatrixCoins, stagesSummary, allEvaluated, priceMap };
  }
  return null;
}

  return { loadInitialSessionsState, saveSessionsState, decaySessionsOnCleanup, processAllCoinsSessionsAndPublish };
}

module.exports = { createSessionTracker };

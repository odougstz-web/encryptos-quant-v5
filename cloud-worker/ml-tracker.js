'use strict';

function createMlTracker({ fbRequest, log, r2, MAX_COMPACT_ML_HISTORY, TOP3_LIMIT, MAX_ACTIVE_TRACKERS, SYMBOL_COOLDOWN_SEC }) {
function defaultOnlineMlModel() {
  return { samples: 0, wins: 0, megaWins: 0, traps: 0, weights: [1, 1, 1, 1, 1, 1], updatedAt: 0 };
}

function predictOnlineMlProb(norm6, model) {
  const w = Array.isArray(model?.weights) && model.weights.length === 6 ? model.weights : [1, 1, 1, 1, 1, 1];
  let z = 0;
  for (let i = 0; i < 6; i++) z += (Number(norm6[i]) || 0) * (Number(w[i]) || 1);
  return Math.round((1 / (1 + Math.exp(-Math.max(-8, Math.min(8, z * 0.62))))) * 100);
}

function trainOnlineMlModel(model, norm6, lbl) {
  if (!model || !Array.isArray(norm6) || norm6.length !== 6 || lbl === 'SCRATCH') return;
  const isWin = lbl === 'WIN' || lbl === 'MEGA_WIN' || lbl === 'MEGA_40_50';
  const isMega = lbl === 'MEGA_WIN' || lbl === 'MEGA_40_50';
  const y = isWin ? 1 : 0;
  if (!Array.isArray(model.weights) || model.weights.length !== 6) model.weights = [1, 1, 1, 1, 1, 1];
  let z = 0;
  for (let i = 0; i < 6; i++) z += norm6[i] * model.weights[i];
  const err = y - (1 / (1 + Math.exp(-Math.max(-8, Math.min(8, z * 0.62)))));
  const lr = isMega ? 0.11 : 0.065;
  for (let i = 0; i < 6; i++) {
    model.weights[i] = Number(Math.max(0.35, Math.min(2.45, model.weights[i] + lr * err * norm6[i] - 0.006 * (model.weights[i] - 1.0))).toFixed(4));
  }
  model.samples = (model.samples || 0) + 1;
  if (isWin) { model.wins = (model.wins || 0) + 1; if (isMega) model.megaWins = (model.megaWins || 0) + 1; }
  else model.traps = (model.traps || 0) + 1;
  model.updatedAt = Date.now();
}

async function loadInitialMlTrackerState() {
  const base = { seq: 0, model: defaultOnlineMlModel(), cooldownBySym: {}, active: {}, historyCompact: [], top3Now: [], lastFirebaseSaveTs: 0 };
  const saved = await fbRequest('ml_top3_tracker', 'GET');
  if (saved && typeof saved === 'object') {
    if (Number.isFinite(saved.seq)) base.seq = saved.seq;
    if (saved.model) base.model = { ...defaultOnlineMlModel(), ...saved.model };
    if (saved.active) base.active = saved.active;
    if (Array.isArray(saved.historyCompact)) base.historyCompact = saved.historyCompact.slice(-MAX_COMPACT_ML_HISTORY);
    if (Array.isArray(saved.top3Now)) base.top3Now = saved.top3Now;
  }
  return base;
}

async function updateTop3TrackerAndMl(candidates, priceMap, mlState, forceCheckpoint = false) {
  const now = Date.now(), nowSec = Math.floor(now / 1000);
  // Prioriza Estágio 3 (Prestes a Estourar na Raiz) e Estágio 2 (Esfriou) — nunca escolhe topo esticado!
  const ranked = (candidates || []).map((c) => {
    const mlProb = predictOnlineMlProb(c.norm6, mlState.model);
    const stageBonus = c.stg === 3 ? 18 : c.stg === 2 ? 10 : c.stg === 1 ? 4 : -12;
    const rankScore = Math.round(c.stgSc * 0.78 + mlProb * 0.22 + stageBonus);
    return { ...c, mlProb, rankScore };
  }).sort((a, b) => (b.rankScore - a.rankScore) || (b.tpsRatio - a.tpsRatio));

  const top3 = ranked.slice(0, TOP3_LIMIT);
  mlState.top3Now = top3.map((c, idx) => ({ rk: idx + 1, s: c.sym, p: c.price, stg: c.stg, sc: c.score, ml: c.mlProb, rkSc: c.rankScore, f: c.f10 }));

  let dirty = forceCheckpoint;
  for (const [trackId, rec] of Object.entries(mlState.active)) {
    const curP = priceMap[rec.s];
    if (!Number.isFinite(curP) || curP <= 0 || !rec.p0) continue;
    const ageMin = Math.max(0, Math.round((now - rec.t0 * 1000) / 60000));
    rec.ageMin = ageMin;
    rec.pNow = curP;
    const retNow = r2(((curP - rec.p0) / rec.p0) * 100);
    rec.retNow = retNow;
    if (curP < rec.pMin) { rec.pMin = curP; if (rec.tBe === null) rec.mae = r2(((rec.p0 - curP) / rec.p0) * 100); }
    if (curP > rec.pMax) {
      rec.pMax = curP; rec.mfe = r2(((curP - rec.p0) / rec.p0) * 100); rec.tPk = ageMin;
      if (rec.tBe === null && rec.mfe >= 2.0) { rec.tBe = ageMin; dirty = true; }
    }
    if (ageMin >= 15 && rec.r15 === null) { rec.r15 = retNow; dirty = true; }
    if (ageMin >= 60 && rec.r60 === null) { rec.r60 = retNow; dirty = true; }
    if (ageMin >= 120 && rec.r120 === null) { rec.r120 = retNow; dirty = true; }

    if (rec.tBe === null && rec.mae >= 2.8 && rec.mfe < 1.8) rec.lbl = 'TRAP_LOSS';
    else if (rec.mfe >= 35.0 && rec.mae < 3.5) rec.lbl = 'MEGA_40_50';
    else if (rec.mfe >= 15.0 && rec.mae < 3.2) rec.lbl = 'MEGA_WIN';
    else if (rec.mfe >= 3.5 && rec.mfe >= Math.max(1.2, rec.mae * 1.6)) rec.lbl = 'WIN';

    if (ageMin >= 240 || (rec.lbl === 'TRAP_LOSS' && ageMin >= 30) || (forceCheckpoint && ageMin >= 115 && rec.lbl !== 'TRACKING')) {
      if (rec.lbl === 'TRACKING') {
        rec.lbl = rec.mfe >= 15 ? 'MEGA_WIN' : (rec.mfe >= 3.2 && rec.mfe > rec.mae * 1.5) ? 'WIN' : (rec.mae >= 2.6 || retNow <= -1.5) ? 'TRAP_LOSS' : 'SCRATCH';
      }
      if (Array.isArray(rec.n6)) trainOnlineMlModel(mlState.model, rec.n6, rec.lbl);
      mlState.seq = (mlState.seq || 0) + 1;
      mlState.historyCompact.push({
        seq: mlState.seq, id: rec.id, s: rec.s, rk: rec.rk || 1, t0: rec.t0, p0: rec.p0,
        sc: rec.sc, ml: rec.ml, f: rec.f, v16: rec.v16, mfe: rec.mfe, mae: rec.mae,
        tBe: rec.tBe, tPk: rec.tPk, r15: rec.r15, r60: rec.r60, r120: rec.r120 ?? retNow, rEnd: retNow, age: ageMin, lbl: rec.lbl
      });
      if (mlState.historyCompact.length > MAX_COMPACT_ML_HISTORY) mlState.historyCompact = mlState.historyCompact.slice(-MAX_COMPACT_ML_HISTORY);
      delete mlState.active[trackId];
      dirty = true;
    }
  }

  const activeSyms = new Set(Object.values(mlState.active).map((r) => r.s));
  for (let i = 0; i < top3.length; i++) {
    const it = top3[i];
    if (activeSyms.has(it.sym) || (!forceCheckpoint && nowSec - (mlState.cooldownBySym[it.sym] || 0) < SYMBOL_COOLDOWN_SEC)) continue;
    if (Object.keys(mlState.active).length > 0 && it.rankScore < 72) continue;
    const keys = Object.keys(mlState.active);
    if (keys.length >= MAX_ACTIVE_TRACKERS) delete mlState.active[keys.sort((a, b) => mlState.active[a].t0 - mlState.active[b].t0)[0]];
    const id = `${it.sym}_${nowSec}`;
    mlState.cooldownBySym[it.sym] = nowSec;
    mlState.active[id] = {
      id, s: it.sym, rk: i + 1, t0: nowSec, p0: it.price, pNow: it.price, pMax: it.price, pMin: it.price,
      sc: it.score, ml: it.mlProb, n6: it.norm6, f: it.f10, v16: it.v16,
      mfe: 0, mae: 0, tBe: null, tPk: 0, retNow: 0, r15: null, r60: null, r120: null, ageMin: 0, lbl: 'TRACKING'
    };
    activeSyms.add(it.sym);
    dirty = true;
    log('TOP3-ROOT', `🎯 Top #${i + 1} na Raiz (Estágio ${it.stg}): ${it.sym} ($${it.price} · Score ${it.stgSc})`);
  }

  if (dirty || now - mlState.lastFirebaseSaveTs >= 60000) {
    mlState.lastFirebaseSaveTs = now;
    const hist = mlState.historyCompact;
    const wins = hist.filter((h) => ['WIN', 'MEGA_WIN', 'MEGA_40_50'].includes(h.lbl)).length;
    const traps = hist.filter((h) => h.lbl === 'TRAP_LOSS').length;
    await fbRequest('ml_top3_tracker', 'PUT', {
      schema: 'encryptos.ml.top3.v3', seq: mlState.seq || 0, updatedAt: now, model: mlState.model,
      stats: { activeCount: Object.keys(mlState.active).length, historyCount: hist.length, wins, traps, winRatePct: (wins + traps) > 0 ? Math.round((wins / (wins + traps)) * 100) : 0 },
      top3Now: mlState.top3Now, active: mlState.active, historyCompact: hist
    });
  }
}

  return { loadInitialMlTrackerState, updateTop3TrackerAndMl };
}

module.exports = { createMlTracker };

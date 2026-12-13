/**
 * ENCRYPTOS CLOUD COLLECTOR — RASTREADOR TOP 3 & CURADORIA 3 GAVETAS ANTI-RUÍDO
 * Arquivo Oficial: cloud-worker/ml-tracker.js (v5.2.0)
 * Node.js 20 CommonJS • Zero Deps Externas • 100% Compatível c/ collector.js & collector-modules.test.cjs
 *
 * O que mudou na v5.2.0:
 *  1. DIVISÃO EXATA NAS 3 GAVETAS OPERACIONAIS + VETO FACA CAINDO:
 *     - 🚀 E1_WAVE_START (Começo da Onda): Saída limpa de acumulação primária R3–R5 c/ Tridente aceso;
 *     - 🔄 E2_PULLBACK (Em Pullback / Reload): Tendência ativa descansando RSI 40–66 e retomando OI 5m > 0;
 *     - 🎯 E3_NEW_OPPORTUNITY (Nova Oportunidade / 2ª Onda): Pós-1º tiro que corrigiu, montou nova caixa R3–R5 e religou Tridente;
 *     - ⛔ FALLING_KNIFE_VETO & COLD_ZOMBIE_VETO: Bloqueia falsas caixas em queda (LSR >= 1.85 c/ OI/BTC negativos),
 *       altas vazias de Short Covering, Majors fora do surf (BTC/ETH) e moedas zumbis (< 450 trades/min s/ salto TPS).
 *  2. SEPARAÇÃO RADAR (ARMING) vs. ARMAZENAMENTO (TRIGGERED):
 *     Moedas apenas preparando estrutura ficam visíveis em bucketsSummary, mas SÓ entram em acompanhamento
 *     no banco ML no ciclo exato em que acendem o Gatilho (TRIGGERED) com rankScore >= 72 (mesmo c/ fila vazia!).
 *  3. ZERO SCRATCH + SINCRONIA COM ml_curation_vault (signals-db.html v2.1):
 *     Descarta na hora desfechos laterais (SCRATCH abaixo de minCleanMfePct pós-0,15% de custos), respeita IDs
 *     banidos (deletedIds) e o modo MANUAL_ONLY vs. STRICT_AUTO, com fallback de preço Perp-Only (fapi).
 */
'use strict';

const NO_SURF_SYMBOLS = new Set([
  'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
  'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
]);

const BUCKET_LABELS = Object.freeze({
  E1_WAVE_START: '🚀 E1 · Começo da Onda',
  E2_PULLBACK: '🔄 E2 · Pullback / Reload',
  E3_NEW_OPPORTUNITY: '🎯 E3 · Nova Oportunidade'
});

function createMlTracker({
  fbRequest,
  log,
  r2,
  MAX_COMPACT_ML_HISTORY,
  TOP3_LIMIT,
  MAX_ACTIVE_TRACKERS,
  SYMBOL_COOLDOWN_SEC
}) {
  function defaultOnlineMlModel() {
    return {
      samples: 0,
      wins: 0,
      megaWins: 0,
      traps: 0,
      weights: [1, 1, 1, 1, 1, 1],
      updatedAt: 0
    };
  }

  function defaultCurationPolicy() {
    return {
      policyMode: 'STRICT_AUTO',
      minCleanMfePct: 2.5,
      deletedIds: {}
    };
  }

  function predictOnlineMlProb(norm6, model) {
    const w = Array.isArray(model?.weights) && model.weights.length === 6 ? model.weights : [1, 1, 1, 1, 1, 1];
    let z = 0;
    for (let i = 0; i < 6; i++) {
      z += (Number(norm6?.[i]) || 0) * (Number(w[i]) || 1);
    }
    return Math.round((1 / (1 + Math.exp(-Math.max(-8, Math.min(8, z * 0.62))))) * 100);
  }

  function trainOnlineMlModel(model, norm6, lbl) {
    if (!model || !Array.isArray(norm6) || norm6.length !== 6 || lbl === 'SCRATCH') return;
    const isWin = lbl === 'WIN' || lbl === 'MEGA_WIN' || lbl === 'MEGA_40_50';
    const isMega = lbl === 'MEGA_WIN' || lbl === 'MEGA_40_50';
    const y = isWin ? 1 : 0;
    if (!Array.isArray(model.weights) || model.weights.length !== 6) {
      model.weights = [1, 1, 1, 1, 1, 1];
    }
    let z = 0;
    for (let i = 0; i < 6; i++) z += norm6[i] * model.weights[i];
    const err = y - (1 / (1 + Math.exp(-Math.max(-8, Math.min(8, z * 0.62)))));
    const lr = isMega ? 0.11 : 0.065;
    for (let i = 0; i < 6; i++) {
      model.weights[i] = Number(
        Math.max(0.35, Math.min(2.45, model.weights[i] + lr * err * norm6[i] - 0.006 * (model.weights[i] - 1.0))).toFixed(4)
      );
    }
    model.samples = (model.samples || 0) + 1;
    if (isWin) {
      model.wins = (model.wins || 0) + 1;
      if (isMega) model.megaWins = (model.megaWins || 0) + 1;
    } else {
      model.traps = (model.traps || 0) + 1;
    }
    model.updatedAt = Date.now();
  }

  /**
   * Classifica cada ativo avaliado nas 3 Gavetas Operacionais + Veto Faca Caindo / Moeda Zumbi:
   *  f10 = [0:oiTr5, 1:lsrTr5, 2:lsr5, 3:tps1, 4:tpsR, 5:maxTl, 6:e5, 7:eb5, 8:maxRng, 9:rsi5]
   */
  function classifyOpportunityBucket(c) {
    const sym = String(c?.sym || '').toUpperCase();
    if (!sym || NO_SURF_SYMBOLS.has(sym)) {
      return { bucket: 'MAJOR_EXCLUDED', state: 'VETO', bonus: -99, label: 'Major Excluída' };
    }

    const f = Array.isArray(c?.f10) ? c.f10 : [];
    const oiTr5 = Number(f[0]) || 0;
    const lsrTr5 = Number(f[1]) || 0;
    const lsr5 = Number.isFinite(Number(f[2])) && Number(f[2]) > 0 ? Number(f[2]) : 1.35;
    const tps1 = Number(f[3]) || 0;
    const tpsR = Number(c?.tpsRatio ?? f[4]) || 1;
    const maxTl = Number(f[5]) || 0;
    const e5 = Number(f[6]) || 0;
    const eb5 = Number(f[7]) || 0;
    const maxRng = Number(f[8]) || 0;
    const rsi5 = Number.isFinite(Number(f[9])) ? Number(f[9]) : 50;
    const stg = Number(c?.stg) || 0;

    // 1. Veto Moeda Fria Zumbi / Livro Deserto (< 450 trades/min SEM salto de TPS e SEM spike level)
    if (tps1 < 7.5 && tpsR < 1.22 && maxTl < 1) {
      return { bucket: 'COLD_ZOMBIE_VETO', state: 'VETO', bonus: -99, label: 'Fria Zumbi / Sem Liquidez' };
    }

    // 2. Veto Faca Caindo / Falsa Caixa de Distribuição / Short Covering Vazio
    // Preserva stg === 2 (moedas c/ macro 1h/4h forte descansando na caixa como POWER/RIVER),
    // mas bloqueia caixas mortas onde institucional foge e varejo fica preso comprado (ex: EVAA/ZEC).
    const isDistributionTrap =
      (lsr5 >= 2.15 && oiTr5 <= 0 && eb5 <= 0) ||
      (stg !== 2 && lsr5 >= 1.85 && oiTr5 <= 0 && eb5 <= 0);
    const isMacroFallingKnife = stg !== 2 && oiTr5 <= -0.5 && eb5 <= -0.1 && e5 <= -0.5;
    const isEmptyShortCover = e5 > 0 && oiTr5 <= -1.2 && lsrTr5 > 0 && stg === 0;
    const isExtremeBlowoff = stg === 4 || rsi5 >= 77;

    if (isDistributionTrap || isMacroFallingKnife || isEmptyShortCover || isExtremeBlowoff) {
      return { bucket: 'FALLING_KNIFE_VETO', state: 'VETO', bonus: -99, label: '⛔ Faca Caindo / Armadilha' };
    }

    const hftAlive = Boolean(tps1 >= 12.0 || tpsR >= 1.22 || maxTl >= 1);
    const tridentTriggered = Boolean(
      hftAlive &&
      oiTr5 >= 0.35 &&
      eb5 > 0 &&
      e5 > 0 &&
      rsi5 >= 40 &&
      rsi5 <= 74 &&
      lsr5 < 1.92
    );

    // GAVETA 3 — 🎯 NOVA OPORTUNIDADE (2ª Onda / Reacumulação Pós-1º Tiro rompendo LTB / Caixa)
    if (stg === 2) {
      return tridentTriggered
        ? { bucket: 'E3_NEW_OPPORTUNITY', state: 'TRIGGERED', bonus: 18, label: BUCKET_LABELS.E3_NEW_OPPORTUNITY }
        : { bucket: 'E3_NEW_OPPORTUNITY', state: 'ARMING', bonus: 6, label: BUCKET_LABELS.E3_NEW_OPPORTUNITY };
    }
    if (tridentTriggered && maxRng >= 3 && (e5 >= 12.0 || eb5 >= 12.0)) {
      return { bucket: 'E3_NEW_OPPORTUNITY', state: 'TRIGGERED', bonus: 19, label: BUCKET_LABELS.E3_NEW_OPPORTUNITY };
    }

    // GAVETA 2 — 🔄 EM PULLBACK (Continuidade / Reload na Média em Tendência Já Ativa)
    if (tridentTriggered && maxRng < 3) {
      const sweetPullbackRsi = rsi5 >= 42 && rsi5 <= 66;
      return {
        bucket: 'E2_PULLBACK',
        state: 'TRIGGERED',
        bonus: sweetPullbackRsi ? 16 : 12,
        label: BUCKET_LABELS.E2_PULLBACK
      };
    }
    if (!tridentTriggered && e5 >= 3.5 && eb5 >= 2.5 && hftAlive && rsi5 >= 38 && rsi5 <= 62) {
      return { bucket: 'E2_PULLBACK', state: 'ARMING', bonus: 7, label: BUCKET_LABELS.E2_PULLBACK };
    }

    // GAVETA 1 — 🚀 COMEÇO DA ONDA (Raiz / 1º Tiro saindo da Compressão MTF R3–R5)
    if (maxRng >= 3) {
      if (tridentTriggered) {
        return { bucket: 'E1_WAVE_START', state: 'TRIGGERED', bonus: 20, label: BUCKET_LABELS.E1_WAVE_START };
      }
      if (oiTr5 >= 0.35 && lsr5 <= 1.35 && rsi5 <= 62) {
        return { bucket: 'E1_WAVE_START', state: 'ARMING', bonus: 8, label: BUCKET_LABELS.E1_WAVE_START };
      }
      return { bucket: 'E1_WAVE_START', state: 'WAIT', bonus: -8, label: BUCKET_LABELS.E1_WAVE_START };
    }

    return { bucket: 'UNCLASSIFIED', state: 'WAIT', bonus: -12, label: 'Aguardando Estrutura' };
  }

  function applyCurationVaultToState(base, rawCur) {
    if (!rawCur || typeof rawCur !== 'object') return;
    if (rawCur.policyMode === 'MANUAL_ONLY' || rawCur.policyMode === 'STRICT_AUTO') {
      base.curationPolicy.policyMode = rawCur.policyMode;
    }
    const minMfe = Number(rawCur.minCleanMfePct);
    if (Number.isFinite(minMfe) && minMfe >= 1.2 && minMfe <= 12) {
      base.curationPolicy.minCleanMfePct = minMfe;
    }
    if (rawCur.deletedIds && typeof rawCur.deletedIds === 'object') {
      base.curationPolicy.deletedIds = rawCur.deletedIds;
    }
  }

  function isDeletedInVault(deletedMap, recId) {
    if (!deletedMap || !recId) return false;
    return Boolean(deletedMap[recId] || deletedMap[`TOP3_${recId}`]);
  }

  /**
   * Busca preço ao vivo nos Futuros Perpétuos (fapi -> fallback Spot) caso uma Top 3
   * em acompanhamento saia temporariamente das Top 35 mais negociadas do minuto.
   */
  async function fetchMissingTrackedPrices(missingSyms) {
    const out = {};
    if (typeof fetch !== 'function' || !Array.isArray(missingSyms) || !missingSyms.length) return out;
    await Promise.all(
      missingSyms.slice(0, 9).map(async (sym) => {
        const urls = [
          `https://fapi.binance.com/fapi/v1/ticker/price?symbol=${encodeURIComponent(sym)}`,
          `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(sym)}`
        ];
        for (const u of urls) {
          try {
            const r = await fetch(u, { signal: AbortSignal.timeout(4000) });
            if (!r.ok) continue;
            const d = await r.json();
            const px = parseFloat(d?.price);
            if (Number.isFinite(px) && px > 0) {
              out[sym] = px;
              break;
            }
          } catch (_) {}
        }
      })
    );
    return out;
  }

  /**
   * Injeta apenas desfechos LIMPOS (WIN, MEGA_WIN, MEGA_40_50 ou TRAP_LOSS — NUNCA SCRATCH!)
   * no Cofre Neural 16D, respeitando o modo MANUAL_ONLY do signals-db.html.
   */
  async function feedCleanMaturedToNeuralVault(rec, finalNetPct, mlState) {
    if (!rec || !Array.isArray(rec.v16) || rec.v16.length !== 16) return;
    if (!['MEGA_40_50', 'MEGA_WIN', 'WIN', 'TRAP_LOSS'].includes(rec.lbl)) return;
    if (mlState.curationPolicy?.policyMode === 'MANUAL_ONLY') return;

    const id = `${rec.s}_15m_${rec.t0}_LONG_TOP3ML`;
    if (isDeletedInVault(mlState.curationPolicy?.deletedIds, id) || isDeletedInVault(mlState.curationPolicy?.deletedIds, rec.id)) {
      return;
    }

    const isLoss = rec.lbl === 'TRAP_LOSS';
    const isMega = rec.lbl === 'MEGA_40_50' || rec.lbl === 'MEGA_WIN' || rec.mfe >= 15;
    const safeKey = id.replace(/[.#$/\[\]]/g, '_');
    const bktTitle = BUCKET_LABELS[rec.bkt] || '🎯 Tridente Top 3';

    const vaultRecord = {
      id,
      symbol: rec.s,
      tf: '15m',
      time: rec.t0,
      side: 'LONG',
      bucket: rec.bkt || 'E1_WAVE_START',
      kind: isMega ? 'MEGA_ROOT' : (isLoss ? 'TRAP_STOP' : 'STRATEGY_TRADE'),
      outcome: isLoss ? 'LOSS' : 'WIN',
      isGold: Boolean(isMega || rec.mfe >= 20),
      entryPrice: rec.p0,
      stopPrice: Number((rec.p0 * 0.974).toPrecision(6)),
      liq1Price: Number((rec.p0 * 1.0215).toPrecision(6)),
      mfePct: rec.mfe,
      mfeR: Number((rec.mfe / 2.2).toFixed(2)),
      maePct: rec.mae,
      maeR: Number((rec.mae / 2.2).toFixed(2)),
      netPct: finalNetPct,
      barsToBe: rec.tBe !== null && rec.tBe !== undefined ? Math.max(1, Math.round(rec.tBe / 15)) : null,
      holdBars: Math.max(1, Math.round((rec.tPk || rec.ageMin || 15) / 15)),
      setupTag: `${bktTitle} (#${rec.rk || 1} · ${rec.sc}pts)`,
      exitReason: isLoss ? `Stop / Armadilha (-${rec.mae}%)` : `Explosão Confirmada (+${rec.mfe}%)`,
      vec16: rec.v16,
      savedAt: Date.now()
    };

    await fbRequest('neural_pattern_vault', 'PATCH', { [safeKey]: vaultRecord }).catch(() => null);
  }

  async function loadInitialMlTrackerState() {
    const base = {
      seq: 0,
      scratchesDiscarded: 0,
      model: defaultOnlineMlModel(),
      curationPolicy: defaultCurationPolicy(),
      lastCurationSyncTs: Date.now(),
      lastExtFetchTs: 0,
      cooldownBySym: {},
      active: {},
      historyCompact: [],
      top3Now: [],
      bucketsSummary: { waveStart: [], pullback: [], newOpportunity: [], vetoedCount: 0 },
      lastFirebaseSaveTs: 0
    };

    const [saved, curVault] = await Promise.all([
      fbRequest('ml_top3_tracker', 'GET'),
      Promise.resolve(fbRequest('ml_curation_vault', 'GET')).catch(() => null)
    ]);

    applyCurationVaultToState(base, curVault);

    if (saved && typeof saved === 'object') {
      if (Number.isFinite(saved.seq)) base.seq = saved.seq;
      if (Number.isFinite(saved.scratchesDiscarded)) base.scratchesDiscarded = saved.scratchesDiscarded;
      if (saved.model && typeof saved.model === 'object') {
        base.model = { ...defaultOnlineMlModel(), ...saved.model };
      }
      if (saved.active && typeof saved.active === 'object') {
        base.active = saved.active;
      }
      if (Array.isArray(saved.historyCompact)) {
        // Expurga automaticamente qualquer SCRATCH legado ou ID banido no signals-db.html!
        base.historyCompact = saved.historyCompact
          .filter((h) => h && h.lbl !== 'SCRATCH' && !isDeletedInVault(base.curationPolicy.deletedIds, h.id))
          .slice(-MAX_COMPACT_ML_HISTORY);
      }
      if (Array.isArray(saved.top3Now)) base.top3Now = saved.top3Now;
    }
    return base;
  }

  async function updateTop3TrackerAndMl(candidates, priceMap, mlState, forceCheckpoint = false) {
    const now = Date.now();
    const nowSec = Math.floor(now / 1000);
    if (!mlState.curationPolicy) mlState.curationPolicy = defaultCurationPolicy();

    // Hot-reload leve da política de curadoria a cada 3 minutos
    if (now - (mlState.lastCurationSyncTs || 0) >= 180000) {
      mlState.lastCurationSyncTs = now;
      const freshCur = await Promise.resolve(fbRequest('ml_curation_vault', 'GET')).catch(() => null);
      applyCurationVaultToState(mlState, freshCur);
    }

    const buckets = {
      E1_WAVE_START: { triggered: [], arming: [] },
      E2_PULLBACK: { triggered: [], arming: [] },
      E3_NEW_OPPORTUNITY: { triggered: [], arming: [] }
    };
    let vetoedCount = 0;
    const validForRadar = [];

    for (const c of (candidates || [])) {
      const cls = classifyOpportunityBucket(c);
      if (cls.state === 'VETO') {
        vetoedCount++;
        continue;
      }
      const mlProb = predictOnlineMlProb(c.norm6, mlState.model);
      const rankScore = Math.round((Number(c.stgSc) || Number(c.score) || 50) * 0.76 + mlProb * 0.24 + cls.bonus);
      const enriched = {
        ...c,
        mlProb,
        rankScore,
        bucket: cls.bucket,
        bucketState: cls.state,
        bucketLabel: cls.label
      };

      if (buckets[cls.bucket]) {
        if (cls.state === 'TRIGGERED') buckets[cls.bucket].triggered.push(enriched);
        else if (cls.state === 'ARMING') buckets[cls.bucket].arming.push(enriched);
      }
      if (cls.state === 'TRIGGERED' || cls.state === 'ARMING') {
        validForRadar.push(enriched);
      }
    }

    // Prioriza sempre TRIGGERED antes de ARMING no radar Top 3 ao vivo
    validForRadar.sort((a, b) => {
      const trigDiff = (b.bucketState === 'TRIGGERED' ? 1 : 0) - (a.bucketState === 'TRIGGERED' ? 1 : 0);
      if (trigDiff !== 0) return trigDiff;
      return (b.rankScore - a.rankScore) || ((b.tpsRatio || 0) - (a.tpsRatio || 0));
    });

    const top3 = validForRadar.slice(0, TOP3_LIMIT);
    mlState.top3Now = top3.map((c, idx) => ({
      rk: idx + 1,
      s: c.sym,
      p: c.price,
      stg: c.stg,
      bkt: c.bucket,
      bktSt: c.bucketState,
      sc: c.score,
      ml: c.mlProb,
      rkSc: c.rankScore,
      f: c.f10
    }));

    mlState.bucketsSummary = {
      waveStart: [
        ...buckets.E1_WAVE_START.triggered.slice(0, 4).map((x) => `${x.sym}:TRIGGERED`),
        ...buckets.E1_WAVE_START.arming.slice(0, 4).map((x) => `${x.sym}:ARMING`)
      ],
      pullback: [
        ...buckets.E2_PULLBACK.triggered.slice(0, 4).map((x) => `${x.sym}:TRIGGERED`),
        ...buckets.E2_PULLBACK.arming.slice(0, 4).map((x) => `${x.sym}:ARMING`)
      ],
      newOpportunity: [
        ...buckets.E3_NEW_OPPORTUNITY.triggered.slice(0, 4).map((x) => `${x.sym}:TRIGGERED`),
        ...buckets.E3_NEW_OPPORTUNITY.arming.slice(0, 4).map((x) => `${x.sym}:ARMING`)
      ],
      vetoedCount
    };

    // Fallback de cotação fapi/spot a cada 60s para moedas ativas que saíram temporariamente do Top 35
    const safePrices = Object.assign({}, priceMap || {});
    const missingSyms = Object.values(mlState.active || {})
      .map((r) => r?.s)
      .filter((s) => s && !(Number(safePrices[s]) > 0));

    if (missingSyms.length > 0 && (now - (mlState.lastExtFetchTs || 0) >= 60000 || forceCheckpoint)) {
      mlState.lastExtFetchTs = now;
      const extPrices = await fetchMissingTrackedPrices(Array.from(new Set(missingSyms)));
      Object.assign(safePrices, extPrices);
    }

    const minCleanMfe = Math.max(1.8, Number(mlState.curationPolicy?.minCleanMfePct) || 2.5);
    const COST_PCT = 0.15;
    let dirty = forceCheckpoint;

    // 1. Atualiza posições rastreadas e finaliza descartando 100% dos SCRATCHES!
    for (const [trackId, rec] of Object.entries(mlState.active || {})) {
      if (isDeletedInVault(mlState.curationPolicy?.deletedIds, rec?.id)) {
        delete mlState.active[trackId];
        dirty = true;
        continue;
      }

      const curP = safePrices[rec.s];
      if (!Number.isFinite(curP) || curP <= 0 || !rec.p0) continue;

      const ageMin = Math.max(0, Math.round((now - rec.t0 * 1000) / 60000));
      rec.ageMin = ageMin;
      rec.pNow = curP;
      const retNow = r2(((curP - rec.p0) / rec.p0) * 100);
      rec.retNow = retNow;

      if (curP < rec.pMin) {
        rec.pMin = curP;
        if (rec.tBe === null) rec.mae = r2(((rec.p0 - curP) / rec.p0) * 100);
      }
      if (curP > rec.pMax) {
        rec.pMax = curP;
        rec.mfe = r2(((curP - rec.p0) / rec.p0) * 100);
        rec.tPk = ageMin;
        if (rec.tBe === null && rec.mfe >= 2.15) {
          rec.tBe = ageMin;
          dirty = true;
        }
      }
      if (ageMin >= 15 && rec.r15 === null) { rec.r15 = retNow; dirty = true; }
      if (ageMin >= 60 && rec.r60 === null) { rec.r60 = retNow; dirty = true; }
      if (ageMin >= 120 && rec.r120 === null) { rec.r120 = retNow; dirty = true; }

      if (rec.tBe === null && rec.mae >= 2.6 && rec.mfe < 1.8) rec.lbl = 'TRAP_LOSS';
      else if (rec.mfe >= 35.0 && rec.mae < 3.5) rec.lbl = 'MEGA_40_50';
      else if (rec.mfe >= 15.0 && rec.mae < 3.2) rec.lbl = 'MEGA_WIN';
      else if (rec.mfe >= Math.max(3.0, minCleanMfe) && (rec.mfe - COST_PCT) >= Math.max(1.2, rec.mae * 1.5)) rec.lbl = 'WIN';

      if (ageMin >= 240 || (rec.lbl === 'TRAP_LOSS' && ageMin >= 30) || (forceCheckpoint && ageMin >= 115 && rec.lbl !== 'TRACKING')) {
        if (rec.lbl === 'TRACKING') {
          if (rec.mfe >= 15.0 && rec.mae < 3.5) rec.lbl = 'MEGA_WIN';
          else if (rec.mfe >= minCleanMfe && (rec.mfe - COST_PCT) >= Math.max(1.1, rec.mae * 1.45) && (rec.tBe !== null || retNow > 0.35)) rec.lbl = 'WIN';
          else if (rec.mae >= 2.6 || retNow <= -1.65) rec.lbl = 'TRAP_LOSS';
          else rec.lbl = 'SCRATCH';
        }

        delete mlState.active[trackId];
        dirty = true;

        // BARREIRA ANTI-RUÍDO: SCRATCH morno NUNCA é salvo no histórico nem no Cofre 16D!
        if (rec.lbl === 'SCRATCH') {
          mlState.scratchesDiscarded = (mlState.scratchesDiscarded || 0) + 1;
          log('ML-CLEAN', `🧹 Scratch lateral descartado (${rec.s} · MFE +${rec.mfe}% < +${minCleanMfe}% em ${ageMin}m)`);
          continue;
        }

        if (Array.isArray(rec.n6)) trainOnlineMlModel(mlState.model, rec.n6, rec.lbl);
        mlState.seq = (mlState.seq || 0) + 1;
        const finalNetPct = r2(retNow - COST_PCT);

        const compactRow = {
          seq: mlState.seq,
          id: rec.id,
          s: rec.s,
          rk: rec.rk || 1,
          bkt: rec.bkt || 'E1_WAVE_START',
          t0: rec.t0,
          p0: rec.p0,
          sc: rec.sc,
          ml: rec.ml,
          f: rec.f,
          v16: rec.v16,
          mfe: rec.mfe,
          mae: rec.mae,
          tBe: rec.tBe,
          tPk: rec.tPk,
          r15: rec.r15,
          r60: rec.r60,
          r120: rec.r120 ?? retNow,
          rEnd: retNow,
          netPct: finalNetPct,
          age: ageMin,
          lbl: rec.lbl
        };

        mlState.historyCompact.push(compactRow);
        if (mlState.historyCompact.length > MAX_COMPACT_ML_HISTORY) {
          mlState.historyCompact = mlState.historyCompact.slice(-MAX_COMPACT_ML_HISTORY);
        }
        await feedCleanMaturedToNeuralVault(rec, finalNetPct, mlState);
      }
    }

    // 2. Abre novos acompanhamentos EXCLUSIVAMENTE para moedas TRIGGERED com rankScore >= 72
    //    (Fecha a brecha antiga que aceitava moedas frias quando mlState.active estava vazio!)
    const activeSyms = new Set(Object.values(mlState.active).map((r) => r.s));
    for (let i = 0; i < top3.length; i++) {
      const it = top3[i];
      if (it.bucketState !== 'TRIGGERED') continue;
      if (it.rankScore < 72) continue;
      if (activeSyms.has(it.sym)) continue;
      if (!forceCheckpoint && nowSec - (mlState.cooldownBySym[it.sym] || 0) < SYMBOL_COOLDOWN_SEC) continue;

      const id = `${it.sym}_${nowSec}`;
      if (isDeletedInVault(mlState.curationPolicy?.deletedIds, id)) continue;

      const keys = Object.keys(mlState.active);
      if (keys.length >= MAX_ACTIVE_TRACKERS) {
        const oldest = keys.sort((a, b) => (mlState.active[a].t0 || 0) - (mlState.active[b].t0 || 0))[0];
        if (oldest) delete mlState.active[oldest];
      }

      mlState.cooldownBySym[it.sym] = nowSec;
      mlState.active[id] = {
        id,
        s: it.sym,
        rk: i + 1,
        bkt: it.bucket,
        t0: nowSec,
        p0: it.price,
        pNow: it.price,
        pMax: it.price,
        pMin: it.price,
        sc: it.score,
        ml: it.mlProb,
        n6: it.norm6,
        f: it.f10,
        v16: it.v16,
        mfe: 0,
        mae: 0,
        tBe: null,
        tPk: 0,
        retNow: 0,
        r15: null,
        r60: null,
        r120: null,
        ageMin: 0,
        lbl: 'TRACKING'
      };
      activeSyms.add(it.sym);
      dirty = true;
      log('TOP3-TRIGGER', `${it.bucketLabel} #${i + 1}: ${it.sym} ($${it.price} · RankSc ${it.rankScore} · ML ${it.mlProb}%)`);
    }

    if (dirty || now - (mlState.lastFirebaseSaveTs || 0) >= 60000) {
      mlState.lastFirebaseSaveTs = now;
      const hist = mlState.historyCompact.filter(
        (h) => h && h.lbl !== 'SCRATCH' && !isDeletedInVault(mlState.curationPolicy?.deletedIds, h.id)
      );
      mlState.historyCompact = hist;
      const wins = hist.filter((h) => ['WIN', 'MEGA_WIN', 'MEGA_40_50'].includes(h.lbl)).length;
      const megaWins = hist.filter((h) => ['MEGA_WIN', 'MEGA_40_50'].includes(h.lbl)).length;
      const traps = hist.filter((h) => h.lbl === 'TRAP_LOSS').length;

      await fbRequest('ml_top3_tracker', 'PUT', {
        schema: 'encryptos.ml.top3.v4.buckets3',
        seq: mlState.seq || 0,
        updatedAt: now,
        curationMode: mlState.curationPolicy?.policyMode || 'STRICT_AUTO',
        minCleanMfePct: minCleanMfe,
        model: mlState.model,
        bucketsSummary: mlState.bucketsSummary,
        stats: {
          activeCount: Object.keys(mlState.active).length,
          historyCount: hist.length,
          wins,
          megaWins,
          traps,
          scratchesDiscarded: mlState.scratchesDiscarded || 0,
          winRatePct: (wins + traps) > 0 ? Math.round((wins / (wins + traps)) * 100) : 0
        },
        top3Now: mlState.top3Now,
        active: mlState.active,
        historyCompact: hist
      });
    }
  }

  return {
    loadInitialMlTrackerState,
    updateTop3TrackerAndMl,
    classifyOpportunityBucket
  };
}

module.exports = { createMlTracker, BUCKET_LABELS, NO_SURF_SYMBOLS };

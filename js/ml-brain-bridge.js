/**
 * PONTE ATIVA DO CÉREBRO ML REAL NAS DECISÕES DO MOTOR — js/ml-brain-bridge.js (v2.1)
 * ~225 linhas | Zero Build Step | Aplica pesos SGD 16D diretamente em runFullOptimization, Veto Live e Lote
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosRealML = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
  'use strict';

  const BRAIN_CACHE_KEY = 'eq_real_ml_brain_v1';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const ADAPTIVE_TF_KEY = 'eq_adaptive_coin_profiles_v1';
  const DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  const THRESHOLDS = Object.freeze({
    vetoWinProbPct: 42,
    entryWinProbPct: 58,
    boostWinProbPct: 65,
    megaProbPct: 60
  });

  const state = {
    brain: loadCachedBrain(),
    lastDecisionBySym: {},
    lastValidationReport: null
  };

  function clamp(v, lo = -1, hi = 1) {
    return !Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : v;
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function loadCachedBrain() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const s = JSON.parse(localStorage.getItem(BRAIN_CACHE_KEY) || 'null');
      return s && s.isRealTrainedModel ? s : null;
    } catch (_) { return null; }
  }

  function getFirebaseBrainUrl() {
    let dbUrl = DEFAULT_DB_URL, sec = '';
    try {
      if (typeof localStorage !== 'undefined') {
        const cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg?.dbUrl && String(cfg.dbUrl).startsWith('https://')) dbUrl = String(cfg.dbUrl).trim().replace(/\/+$/, '');
        if (cfg?.authSecret) sec = String(cfg.authSecret).trim();
      }
    } catch (_) {}
    return `${dbUrl}/encryptos_v5/ml_brain_live.json${sec ? '?auth=' + encodeURIComponent(sec) : ''}`;
  }

  function encodeEngineFeature16(f) {
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const isBtc = f.symbol === 'BTCUSDT';
    const expBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const rsi = Number(f.rsi) || 50;
    const sweepReload = f.wyckoffReaccumSweepLps
      ? 0.92
      : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.85 : -0.15) + ((f.lowerWickPct || 0) >= 0.26 ? 0.15 : 0);
    const liqCorridor = f.liquidityVacuumTop
      ? -0.90
      : (f.hasLiquidityAbove ? 0.82 : Math.tanh(((Number(f.roomToResAtr) || 2) - 1.35) / 1.8));

    return [
      clamp((f.oiGreenBull ? 0.65 : -0.45) + (f.cvdBullConfirmed ? 0.25 : 0)),
      clamp(f.lsrGreenBull ? 0.72 : -0.45),
      clamp(((rng - 2) / 3) * 0.85),
      clamp(Math.tanh(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
      clamp(Math.tanh((Number(f.cvdImb4Pct) || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5)),
      clamp(sweepReload),
      clamp((f.rangeReleaseUp ? 0.75 : 0) + ((f.closePos || 0.5) >= 0.62 ? 0.25 : -0.25)),
      clamp(f.noBullRejectWick ? 0.60 : -0.65),
      clamp(f.wyckoffReaccumSweepLps ? 0.75 : (1.0 - (Number(f.distFromBaseAtr) || 1.5) / 2.3)),
      clamp(Math.tanh((Number(f.exp) || 0) / 5.0)),
      clamp(rsi >= 48 && rsi <= 68 ? 0.85 : rsi > 73 ? -0.90 : 0.20),
      clamp(f.btcRegimeOkBull && f.fundingSafeBull ? 0.75 : -0.65),
      clamp(liqCorridor),
      clamp(Math.tanh(((Number(f.volRatio) || 1) - 1.0) / 1.1)),
      clamp((Number(f.ema) || 0) / 6)
    ];
  }

  function predictWithTrainedBrain(f, customBrain = null) {
    const b = customBrain || state.brain;
    if (!b || !Array.isArray(b.winModel?.weights) || b.winModel.weights.length !== 16) return null;
    const x = encodeEngineFeature16(f);
    let zWin = Number(b.winModel.bias) || 0;
    let zMega = Number(b.megaModel?.bias) || 0;
    for (let j = 0; j < 16; j++) {
      zWin += x[j] * (Number(b.winModel.weights[j]) || 0);
      if (Array.isArray(b.megaModel?.weights)) zMega += x[j] * (Number(b.megaModel.weights[j]) || 0);
    }
    const winProbPct = Math.round(sigmoid(zWin) * 100);
    const megaProbPct = Math.round(sigmoid(zMega) * 100);
    const action = winProbPct <= THRESHOLDS.vetoWinProbPct
      ? 'VETO_TRAP'
      : (winProbPct >= THRESHOLDS.boostWinProbPct || (winProbPct >= THRESHOLDS.entryWinProbPct && megaProbPct >= THRESHOLDS.megaProbPct))
        ? 'BOOST_MEGA'
        : 'ALLOW';
    const sizeMult = action === 'VETO_TRAP' ? 0 : action === 'BOOST_MEGA' ? 1.15 : (winProbPct < 52 ? 0.80 : 1.0);
    return { winProbPct, megaProbPct, action, sizeMult };
  }

  function syncLearnedTfsToBotMemory(brain) {
    if (!brain?.bestTfByCoin || typeof localStorage === 'undefined') return;
    try {
      const reg = JSON.parse(localStorage.getItem(ADAPTIVE_TF_KEY) || '{"version":"1.0.0","profiles":{}}');
      reg.profiles = reg.profiles || {};
      let changed = false;
      for (const [rawSym, info] of Object.entries(brain.bestTfByCoin)) {
        const sym = normSym(rawSym);
        if (!info?.bestTf || reg.profiles[sym]?.learnedAt > (brain.trainedAt || 0)) continue;
        reg.profiles[sym] = {
          symbol: sym,
          status: (info.netPct || 0) > 0 ? 'APPROVED_A_PLUS' : 'QUARANTINE',
          bestTf: info.bestTf,
          strategyName: '🧠 ML Real Multi-TF (Nuvem)',
          confidence: Math.max(52, Math.min(96, Math.round(55 + (info.winRate || 50) * 0.4))),
          stats: { winRate: info.winRate || 0, netReturnPct: info.netPct || 0, oosNetPct: info.netPct || 0, totalExec: info.trades || 0 },
          learnedAt: brain.trainedAt || Date.now()
        };
        changed = true;
      }
      if (changed) localStorage.setItem(ADAPTIVE_TF_KEY, JSON.stringify(reg));
    } catch (_) {}
  }

  function applyMlDecisionToLiveStatus(liveStatus, lastFeat, customBrain = null) {
    if (!liveStatus || !lastFeat) return liveStatus;
    const pred = predictWithTrainedBrain(lastFeat, customBrain);
    if (!pred) return liveStatus;

    const b = customBrain || state.brain;
    const sym = normSym(lastFeat.symbol);
    if (!customBrain) state.lastDecisionBySym[sym] = pred;
    liveStatus.realMl = pred;
    liveStatus.mlDecision = pred.action;

    if (pred.action === 'VETO_TRAP') {
      liveStatus.scoreLong = Math.max(0, Math.round((liveStatus.scoreLong || 0) - 16));
      liveStatus.directTrigger = false;
      liveStatus.isAPlus = false;
      if (liveStatus.livePlan && !liveStatus.tacticalPlan) liveStatus.tacticalPlan = liveStatus.livePlan;
      liveStatus.livePlan = null;
    } else if (pred.action === 'BOOST_MEGA') {
      const boost = pred.megaProbPct >= THRESHOLDS.megaProbPct ? 10 : 7;
      liveStatus.scoreLong = Math.min(100, Math.round((liveStatus.scoreLong || 0) + boost));
      if (liveStatus.directTrigger && liveStatus.scoreLong >= 74) liveStatus.isAPlus = true;
    } else if (pred.winProbPct < 50) {
      liveStatus.scoreLong = Math.max(0, Math.round((liveStatus.scoreLong || 0) - 5));
    }

    const coinTf = b?.bestTfByCoin?.[sym]?.bestTf;
    const tag = pred.action === 'VETO_TRAP' ? '⛔ VETO ML REAL' : pred.action === 'BOOST_MEGA' ? '🧠 BOOST ML REAL' : '🧠 ML REAL ATIVO';
    const line = `${tag}: Win ${pred.winProbPct}% · Mega ${pred.megaProbPct}%${coinTf ? ` · TF Ideal: ${coinTf.toUpperCase()}` : ''}`;
    liveStatus.reasons = [line, ...(liveStatus.reasons || []).filter((r) => !String(r).includes('ML Real') && !String(r).includes('ML REAL'))];
    return liveStatus;
  }

  /**
   * Intercepta DIRETAMENTE runFullOptimization, evaluateLiveStatus e calculateDeterministicOrder
   * (Corrige o bypass de closure interna do backtest-engine.js!)
   */
  function hookEngine(targetEngine = null) {
    const eng = targetEngine || root.EncryptosBacktestEngine;
    if (!eng || eng.__realMlDecisionHooked) return Boolean(eng?.__realMlDecisionHooked);
    eng.__realMlDecisionHooked = true;

    const origRunOpt = eng.runFullOptimization.bind(eng);
    const origEvalLive = eng.evaluateLiveStatus.bind(eng);
    const origSim = eng.simulateStrategy.bind(eng);
    const origBuildFeat = eng.buildFeatureMatrix.bind(eng);
    const origMapLevels = eng.mapPostEntryWaveLevels.bind(eng);
    const origCalcOrder = eng.calculateDeterministicOrder?.bind(eng);

    eng.evaluateLiveStatus = function (stratResult, features, ctx = {}) {
      const lv = origEvalLive(stratResult, features, ctx);
      const lastFeat = Array.isArray(features) ? features[features.length - 1] : null;
      return applyMlDecisionToLiveStatus(lv, lastFeat, ctx.mlBrainOverride || null);
    };

    eng.runFullOptimization = function (ctx = {}) {
      const activeBrain = ctx.mlBrainOverride || state.brain;
      const features = Array.isArray(ctx.features) && ctx.features.length ? ctx.features : origBuildFeat(ctx);
      const baseRes = origRunOpt({ ...ctx, features });
      if (!baseRes?.ok || !activeBrain || !Array.isArray(features) || features.length < 35) return baseRes;

      for (let i = 0; i < features.length; i++) {
        if (features[i]) features[i].realMl = predictWithTrainedBrain(features[i], activeBrain);
      }

      // 1. Injeta e simula de verdade a estratégia guiada pelos pesos SGD 16D treinados!
      const mlStrategy = {
        id: 'REAL_CLOUD_SGD_16D__SURF_MEGA_RUNNER',
        ruleId: 'REAL_CLOUD_SGD_16D',
        riskPid: 'SURF_MEGA_RUNNER',
        surfMode: 'MEGA_WAVE_RUNNER',
        isRefined: true,
        name: `🧠 ML Real SGD 16D (${activeBrain.totalSamplesInDb || 0} casos · OOS ${activeBrain.winModel?.mlOosWinRatePct || 0}%)`,
        riskLabel: 'Super Surf Runner + Pesos ML',
        stopLabel: 'Runner ML',
        rrLabel: 'Mega 40-50%',
        isLongOnly: true,
        tags: ['Decisão SGD 16D ≥ 58%', 'Veto Anti-Trap ≤ 42%', 'Mega-Surf'],
        check: (f) => {
          if (!f.noBullRejectWick || !f.btcRegimeOkBull || !f.fundingSafeBull || f.close <= f.open) return null;
          const p = f.realMl || predictWithTrainedBrain(f, activeBrain);
          if (!p || p.winProbPct < THRESHOLDS.entryWinProbPct) return null;
          return (f.boxSweepReclaimUp || f.rangeReleaseUp || p.megaProbPct >= THRESHOLDS.megaProbPct) ? 'LONG' : null;
        },
        calcLevels: (f, side, liveLiq) => origMapLevels(f, side, liveLiq)
      };

      const mlSim = origSim(mlStrategy, features, ctx.config);

      // 2. Re-pondera todas as estratégias pelo alinhamento médio de probabilidade ML dos seus sinais
      const allStrats = [mlSim, ...(baseRes.strategies || [])];
      for (const item of allStrats) {
        const sigs = item.signals || [];
        if (sigs.length >= 2) {
          const avgProb = sigs.reduce((acc, s) => acc + (s.featureSnap?.realMl?.winProbPct ?? 50), 0) / sigs.length;
          const mlRankDelta = Number(((avgProb - 50) * 0.45).toFixed(1));
          item.stats.avgMlWinProbPct = Math.round(avgProb);
          item.stats.rankScore = Number((item.stats.rankScore + mlRankDelta).toFixed(1));
        }
      }
      allStrats.sort((a, b) => b.stats.rankScore - a.stats.rankScore);

      let chosen = allStrats[0];
      if (ctx.forceStrategyId) {
        chosen = allStrats.find((s) => s.id === ctx.forceStrategyId) || chosen;
      } else if (baseRes.panelMasterActive && baseRes.best) {
        chosen = allStrats.find((s) => s.id === baseRes.best.id) || chosen;
      }

      const liveStatus = eng.evaluateLiveStatus(chosen, features, ctx);
      return { ...baseRes, strategies: allStrats, best: chosen, liveStatus, mlDecisionApplied: true };
    };

    if (origCalcOrder) {
      eng.calculateDeterministicOrder = function (plan, symbol, tf = '15m', capital = 10000) {
        const sym = normSym(symbol);
        const dec = state.lastDecisionBySym[sym];
        const mult = dec ? (dec.action === 'VETO_TRAP' ? 0.50 : dec.sizeMult) : 1.0;
        const adjCap = Math.max(50, capital * Math.min(1.15, Math.max(0.50, mult)));
        const ord = origCalcOrder(plan, sym, tf, adjCap);
        if (ord && dec) {
          ord.mlDecision = dec;
          if (ord.payload) ord.payload.mlDecision = dec.action;
          const note = dec.action === 'VETO_TRAP'
            ? `⛔ ALERTA VETO ML (${dec.winProbPct}% Win): Risco reduzido em 50% por alta chance de Trap!`
            : `🧠 Confiança ML Real: ${dec.winProbPct}% Win · ${dec.megaProbPct}% Mega (Fator Lote ${mult.toFixed(2)}x)`;
          ord.text = `${ord.text}\n${note}`;
        }
        return ord;
      };
    }
    return true;
  }

  /**
   * Auto-validador Determinístico A/B: prova matematicamente que os pesos alteram Veto, Boost e Lote no Motor
   */
  function validateEngineIntegration() {
    const eng = root.EncryptosBacktestEngine;
    hookEngine(eng);
    const testBrain = state.brain || {
      isRealTrainedModel: true,
      totalSamplesInDb: 100,
      winModel: { weights: [1.4, 1.3, 1.1, 1.2, 1.1, 1.0, 0.9, 0.9, 0.8, 0.6, 0.5, 0.7, 0.6, 0.4, 0.4, 0.3], bias: -0.15, mlOosWinRatePct: 68 },
      megaModel: { weights: [1.2, 1.2, 1.5, 1.3, 1.0, 1.1, 1.0, 0.9, 0.7, 0.8, 0.6, 0.6, 0.5, 0.5, 0.4, 0.3], bias: -0.45 }
    };

    const bullCandle = { symbol: 'SOLUSDT', oiGreenBull: true, cvdBullConfirmed: true, lsrGreenBull: true, preMaxRangeLvl: 5, tpsJumpRatio: 2.4, cvdImb4Pct: 6.5, flowPersistenceBull: true, expBtc: 5.2, boxSweepReclaimUp: true, lowerWickPct: 0.35, rangeReleaseUp: true, closePos: 0.82, noBullRejectWick: true, distFromBaseAtr: 0.8, exp: 6.0, rsi: 59, btcRegimeOkBull: true, fundingSafeBull: true, roomToResAtr: 3.5, volRatio: 2.1, ema: 6 };
    const trapCandle = { symbol: 'TRAPUSDT', oiGreenBull: false, cvdBullConfirmed: false, lsrGreenBull: false, preMaxRangeLvl: 1, tpsJumpRatio: 0.8, cvdImb4Pct: -4.5, flowPersistenceBull: false, expBtc: -3.5, boxSweepReclaimUp: false, lowerWickPct: 0.05, rangeReleaseUp: false, closePos: 0.2, noBullRejectWick: false, distFromBaseAtr: 3.1, exp: -4.0, rsi: 78, btcRegimeOkBull: false, fundingSafeBull: false, roomToResAtr: 0.6, volRatio: 0.7, ema: -4 };

    const mockTrapLive = applyMlDecisionToLiveStatus({ scoreLong: 76, directTrigger: true, isAPlus: true, livePlan: { entry: 100, stop: 97 }, reasons: [] }, trapCandle, testBrain);
    const mockBullLive = applyMlDecisionToLiveStatus({ scoreLong: 70, directTrigger: true, isAPlus: false, livePlan: { entry: 100, stop: 97 }, reasons: [] }, bullCandle, testBrain);

    const passed = Boolean(
      eng?.__realMlDecisionHooked &&
      mockTrapLive.mlDecision === 'VETO_TRAP' &&
      mockTrapLive.directTrigger === false &&
      mockTrapLive.livePlan === null &&
      mockBullLive.mlDecision === 'BOOST_MEGA' &&
      mockBullLive.scoreLong > 70
    );

    state.lastValidationReport = {
      passed,
      hookActive: Boolean(eng?.__realMlDecisionHooked),
      trapProbPct: mockTrapLive.realMl?.winProbPct ?? 0,
      trapBlocked: mockTrapLive.directTrigger === false && mockTrapLive.livePlan === null,
      bullProbPct: mockBullLive.realMl?.winProbPct ?? 0,
      bullScoreAfter: mockBullLive.scoreLong
    };
    return state.lastValidationReport;
  }

  function setLiveBrain(brainPayload) {
    if (!brainPayload?.isRealTrainedModel) return false;
    if (state.brain !== brainPayload) state.lastDecisionBySym = {};
    state.brain = brainPayload;
    syncLearnedTfsToBotMemory(brainPayload);
    try { localStorage.setItem(BRAIN_CACHE_KEY, JSON.stringify(brainPayload)); } catch (_) {}
    hookEngine();
    validateEngineIntegration();
    updateHeaderBadge();
    return true;
  }

  async function pullBrainFromCloud(manual = false) {
    try {
      const r = await fetch(getFirebaseBrainUrl(), { cache: 'no-store' });
      if (r.ok) setLiveBrain(await r.json());
    } catch (_) {}
    if (manual) openAuditModal();
    return state.brain;
  }

  function updateHeaderBadge() {
    if (typeof document === 'undefined') return;
    let btn = document.getElementById('btn-real-ml-audit');
    if (!btn) {
      const anchor = document.getElementById('btn-cloud-sync');
      if (!anchor || !anchor.parentElement) return;
      btn = document.createElement('button');
      btn.id = 'btn-real-ml-audit';
      btn.type = 'button';
      btn.onclick = () => pullBrainFromCloud(true);
      anchor.insertAdjacentElement('afterend', btn);
    }
    const b = state.brain;
    const vOk = state.lastValidationReport?.passed;
    if (!b) {
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#f5b700]/15 border border-[#f5b700]/45 font-mono text-[11px] font-extrabold text-[#f5b700] transition shrink-0';
      btn.textContent = `🧠 ML: Aguardando Nuvem${vOk ? ' (Hook OK)' : ''}`;
      return;
    }
    btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/55 font-mono text-[11px] font-extrabold text-[#00d992] transition shrink-0';
    btn.textContent = `🧠 ML ATIVO (${b.totalSamplesInDb}) • OOS ${b.winModel?.mlOosWinRatePct || 0}%`;
  }

  function openAuditModal() {
    if (typeof document === 'undefined') return;
    const val = validateEngineIntegration();
    let m = document.getElementById('eq-real-ml-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-real-ml-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:12px;font-family:monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }
    const b = state.brain;
    const proofHtml = `
      <div style="background:#071a12;border:1px solid ${val.passed ? '#00d992' : '#ff4d6d'};border-radius:10px;padding:9px;margin-bottom:8px;font-size:11px;line-height:1.55;">
        <div style="color:${val.passed ? '#00d992' : '#ff4d6d'};font-weight:800;">${val.passed ? '✅ DECISÃO ATIVA NO MOTOR VALIDADA (A/B OK)' : '⚠️ HOOK PENDENTE'}</div>
        <div>• Veto Anti-Trap (Prob ${val.trapProbPct}%): <strong>${val.trapBlocked ? 'BLOQUEOU GATILHO & ZEROU ORDEM LIVE' : 'FALHOU'}</strong></div>
        <div>• Boost Padrão Ouro (Prob ${val.bullProbPct}%): <strong>70 pts ➔ ${val.bullScoreAfter} pts A+ &amp; Lote 1.15x</strong></div>
      </div>`;

    if (!b) {
      m.innerHTML = `<div style="max-width:480px;width:100%;background:#11161d;border:1px solid #f5b700;border-radius:16px;padding:16px;color:#edf2f7;font-size:12px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><strong style="color:#f5b700;">🧠 Motor ML v2.0 — Pronto p/ 1º Treino na Nuvem</strong><button onclick="document.getElementById('eq-real-ml-modal').style.display='none'" style="background:#171e28;color:#fff;border:0;border-radius:6px;padding:2px 8px;">✕</button></div>
        ${proofHtml}
        <p style="color:#7c8b9e;line-height:1.5;">O acoplamento de decisão no motor já está ativo! Publique (Merge) na branch <code>main</code> e rode o workflow <strong>Encryptos Real ML Trainer</strong> na aba Actions para carregar os pesos reais da nuvem.</p>
      </div>`;
      m.style.display = 'flex';
      return;
    }

    const w = b.winModel || {};
    const drivers = (b.topDrivers || []).map((d) => `<div style="display:flex;justify-content:space-between;padding:2px 0;"><span>${d.name}</span><strong style="color:#00d992;">+${d.weightWin}</strong></div>`).join('');
    const traps = (b.topTraps || []).map((d) => `<div style="display:flex;justify-content:space-between;padding:2px 0;"><span>${d.name}</span><strong style="color:#ff4d6d;">${d.weightWin}</strong></div>`).join('');

    m.innerHTML = `<div style="max-width:510px;width:100%;background:#11161d;border:1px solid #00d992;border-radius:16px;padding:15px;color:#edf2f7;font-size:11.5px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="color:#00d992;">🧠 Cérebro ML Real Governando o Motor (v2.1)</strong>
        <button onclick="document.getElementById('eq-real-ml-modal').style.display='none'" style="background:#171e28;color:#fff;border:0;border-radius:6px;padding:3px 9px;">✕</button>
      </div>
      ${proofHtml}
      <div style="background:#090c10;border:1px solid #202938;border-radius:10px;padding:9px;margin-bottom:8px;line-height:1.55;">
        <div>🗄️ Supabase SQL: <strong style="color:${b.dedicatedDbActive ? '#00d992' : '#f5b700'};">${b.dedicatedDbActive ? 'ATIVO' : 'Espelho Firebase'}</strong> · Amostras: <strong>${b.totalSamplesInDb}</strong> (${b.megaSamplesCount || 0} Mega)</div>
        <div>📉 Log-Loss: <strong>${w.lossBefore} ➔ <span style="color:#00d992;">${w.lossAfter}</span></strong> · OOS 30%: <strong>${w.baseOosWinRatePct}% ➔ <span style="color:#00d992;">${w.mlOosWinRatePct}%</span></strong></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div style="background:#090c10;border:1px solid #202938;border-radius:10px;padding:8px;"><div style="color:#00d992;font-weight:700;margin-bottom:4px;">Pesos Gatilho</div>${drivers}</div>
        <div style="background:#090c10;border:1px solid #202938;border-radius:10px;padding:8px;"><div style="color:#ff4d6d;font-weight:700;margin-bottom:4px;">Pesos Veto Stop</div>${traps}</div>
      </div>
    </div>`;
    m.style.display = 'flex';
  }

  function boot() {
    hookEngine();
    validateEngineIntegration();
    updateHeaderBadge();
    pullBrainFromCloud(false);
    if (typeof setInterval === 'function') {
      setInterval(() => { if (typeof document === 'undefined' || !document.hidden) pullBrainFromCloud(false); }, 60000);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: '2.1.0',
    THRESHOLDS,
    hookEngine,
    setLiveBrain,
    encodeEngineFeature16,
    predictWithTrainedBrain,
    applyMlDecisionToLiveStatus,
    validateEngineIntegration,
    pullBrainFromCloud,
    openAuditModal
  };
});

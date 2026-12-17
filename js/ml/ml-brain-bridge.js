/**
 * PONTE REAL DO CÉREBRO ML 16D — js/ml/ml-brain-bridge.js (v2.1.1)
 * Zero Build Step | 100% Completo e Sem Cortes | Aplica Pesos SGD 16D (Supabase/Firebase) no Motor
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.EncryptosRealML = api;
  if (typeof window !== 'undefined') {
    window.EncryptosRealML = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
  'use strict';

  const BRAIN_CACHE_KEY = 'eq_real_ml_brain_live_v1';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const ADAPTIVE_TF_KEY = 'eq_adaptive_coin_profiles_v1';
  const DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const MEGA_BRAIN = typeof module === 'object' && module.exports
    ? require('./mega-brain-contract.js')
    : root.EncryptosMegaBrainContract;

  const THRESHOLDS = Object.freeze({
    vetoProbPct: 42,
    boostProbPct: 65,
    megaBoostProbPct: 45
  });

  const state = {
    brain: loadCachedBrain(),
    hooked: false,
    lastValidation: null
  };

  function clamp(v, lo = -1, hi = 1) {
    return !Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4));
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
  }

  function loadCachedBrain() {
    try {
      const raw = JSON.parse(localStorage.getItem(BRAIN_CACHE_KEY) || 'null');
      if (raw && raw.isRealTrainedModel && Array.isArray(raw.winModel?.weights)) return raw;
    } catch (_) {}
    return null;
  }

  const encodeEngineFeature16 = (typeof module === 'object' && module.exports ? require('./feature-vec16.js') : root.EncryptosFeature16).createBrainEncoder({ clamp });

  function modelProbability(vector, model, expectedLength) {
    if (!Array.isArray(vector) || vector.length !== expectedLength ||
        !Array.isArray(model?.weights) || model.weights.length !== expectedLength) return null;
    let z = Number(model.bias) || 0;
    for (let i = 0; i < expectedLength; i++) z += (Number(vector[i]) || 0) * (Number(model.weights[i]) || 0);
    return Math.round(sigmoid(z) * 100);
  }

  function resolveStrategyKey(feature, context) {
    if (!MEGA_BRAIN?.normalizeStrategyKey) return null;
    return MEGA_BRAIN.normalizeStrategyKey(
      context?.strategyKey || context?.strategyBucket ||
      feature?.strategyKey || feature?.strategyBucket ||
      feature?.strategy?.key
    );
  }

  function resolveAgentVotes(feature, context) {
    return context?.agentVotes || context?.agents ||
      feature?.agentVotes || feature?.agents ||
      feature?.audit12?.agents || feature?.signalAudit?.agents || null;
  }

  function predictWithTrainedBrain(f, context = {}) {
    const b = state.brain;
    if (!b || !Array.isArray(b.winModel?.weights) || !f) return null;
    const x = encodeEngineFeature16(f);
    const globalWinProbPct = modelProbability(x, b.winModel, 16);
    if (globalWinProbPct === null) return null;

    const strategyKey = resolveStrategyKey(f, context);
    const specialist = strategyKey ? b.modelsByStrategy?.[strategyKey] : null;
    const specialistModel = specialist?.isDedicated && Array.isArray(specialist?.winModel?.weights)
      ? specialist.winModel : null;
    const specialistWinProbPct = specialistModel ? modelProbability(x, specialistModel, 16) : null;
    const specialistSampleCount = Number(specialist?.totalSamples || specialist?.sampleCount ||
      ((Number(specialist?.posSamples) || 0) + (Number(specialist?.negSamples) || 0))) || 0;
    const specialistWeight = specialistModel
      ? Math.min(0.65, specialistSampleCount / (specialistSampleCount + 80))
      : 0;
    let winProbPct = specialistWinProbPct === null
      ? globalWinProbPct
      : Math.round(globalWinProbPct * (1 - specialistWeight) + specialistWinProbPct * specialistWeight);

    let agentProbWinPct = null;
    let agentModelSource = null;
    let agentVotesUsed = false;
    const votes = resolveAgentVotes(f, context);
    const agentVector = MEGA_BRAIN?.encodeAgentVotes?.(votes);
    if (agentVector && Array.isArray(b.agentModel?.weights)) {
      const globalAgentProb = modelProbability(agentVector, b.agentModel, 24);
      if (globalAgentProb !== null) {
        const globalAgentActive = b.agentModel.isActive === true;
        agentProbWinPct = globalAgentProb;
        agentModelSource = 'GLOBAL';
        const dedicatedAgent = strategyKey ? b.agentModelsByStrategy?.[strategyKey] : null;
        let dedicatedAgentActive = false;
        if (dedicatedAgent?.isDedicated && Array.isArray(dedicatedAgent?.winModel?.weights)) {
          const strategyProb = modelProbability(agentVector, dedicatedAgent.winModel, 24);
          const count = Number(dedicatedAgent.sampleCount || 0);
          if (strategyProb !== null) {
            dedicatedAgentActive = true;
            if (globalAgentActive) {
              const weight = Math.min(0.65, count / (count + 80));
              agentProbWinPct = Math.round(globalAgentProb * (1 - weight) + strategyProb * weight);
            } else {
              agentProbWinPct = strategyProb;
            }
            agentModelSource = strategyKey;
          }
        }
        const agentCount = Number(b.agentModel.sampleCount || b.agentLearning?.sampleCount || 0);
        const effectiveCount = dedicatedAgentActive ? Number(dedicatedAgent?.sampleCount || agentCount) : agentCount;
        const agentWeight = globalAgentActive || dedicatedAgentActive
          ? Math.min(0.20, effectiveCount / (effectiveCount + 180) * 0.20)
          : 0;
        if (agentWeight > 0) {
          winProbPct = Math.round(winProbPct * (1 - agentWeight) + agentProbWinPct * agentWeight);
          agentVotesUsed = true;
        }
      }
    }

    let megaProbPct = 0;
    if (Array.isArray(b.megaModel?.weights)) {
      megaProbPct = modelProbability(x, b.megaModel, 16) || 0;
    }

    const action = winProbPct <= THRESHOLDS.vetoProbPct
      ? 'VETO_TRAP'
      : (winProbPct >= THRESHOLDS.boostProbPct || megaProbPct >= THRESHOLDS.megaBoostProbPct ? 'BOOST_A_PLUS' : 'NEUTRAL');

    return {
      winProbPct,
      globalWinProbPct,
      specialistWinProbPct,
      specialistSampleCount,
      strategyKey,
      strategySpecialistUsed: Boolean(specialistModel),
      agentProbWinPct,
      agentModelSource,
      agentVotesUsed,
      megaProbPct,
      action,
      sampleCount: b.totalSamplesInDb || 0
    };
  }

  function applyMlDecisionToLiveStatus(liveStatus, lastFeature, context = {}) {
    if (!liveStatus || !lastFeature) return liveStatus;
    const pred = predictWithTrainedBrain(lastFeature, context);
    if (!pred) return liveStatus;

    liveStatus.realMl = pred;
    if (pred.strategyKey) liveStatus.mlStrategyKey = pred.strategyKey;
    const reasons = Array.isArray(liveStatus.reasons) ? liveStatus.reasons : [];

    if (pred.action === 'VETO_TRAP') {
      liveStatus.scoreLong = Math.max(0, (liveStatus.scoreLong || 0) - 16);
      if (liveStatus.directTrigger) {
        liveStatus.directTrigger = false;
        liveStatus.isAPlus = false;
        if (liveStatus.livePlan && !liveStatus.tacticalPlan) liveStatus.tacticalPlan = liveStatus.livePlan;
        liveStatus.livePlan = null;
      }
      reasons.unshift(`⛔ VETO ML REAL: Prob. Gain ${pred.winProbPct}% (≤${THRESHOLDS.vetoProbPct}% · ${pred.sampleCount} casos)`);
    } else if (pred.action === 'BOOST_A_PLUS') {
      const delta = Math.min(12, Math.round((pred.winProbPct - 55) * 0.4));
      liveStatus.scoreLong = Math.min(100, (liveStatus.scoreLong || 0) + Math.max(4, delta));
      if (liveStatus.directTrigger && liveStatus.scoreLong >= 74) liveStatus.isAPlus = true;
      reasons.unshift(`🧠 ML REAL A+: Gain ${pred.winProbPct}% · Mega-Onda ${pred.megaProbPct}% (${pred.sampleCount} casos)`);
    } else {
      reasons.unshift(`🧬 ML Real: Gain ${pred.winProbPct}% · Mega ${pred.megaProbPct}%`);
    }
    liveStatus.reasons = reasons;
    return liveStatus;
  }

  function hookEngine() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__realMlBridgeHooked) return Boolean(eng?.__realMlBridgeHooked);
    eng.__realMlBridgeHooked = true;

    if (typeof eng.runFullOptimization === 'function') {
      const origRun = eng.runFullOptimization.bind(eng);
      eng.runFullOptimization = function (ctx = {}) {
        const res = origRun(ctx);
        if (res && res.ok && res.liveStatus && Array.isArray(res.features) && res.features.length) {
          applyMlDecisionToLiveStatus(res.liveStatus, res.features[res.features.length - 1], {
            strategyKey: ctx.strategyKey || ctx.strategyBucket || res.liveStatus.strategyKey || res.best?.strategy?.key || res.best?.strategy?.id,
            agentVotes: ctx.agentVotes || ctx.agents || res.liveStatus.agentVotes || res.liveStatus.audit12?.agents
          });
        }
        return res;
      };
    }

    if (typeof eng.evaluateLiveStatus === 'function') {
      const origEval = eng.evaluateLiveStatus.bind(eng);
      eng.evaluateLiveStatus = function (stratResult, features, ctx = {}) {
        const lv = origEval(stratResult, features, ctx);
        if (lv && Array.isArray(features) && features.length) {
          applyMlDecisionToLiveStatus(lv, features[features.length - 1], {
            strategyKey: ctx.strategyKey || ctx.strategyBucket || stratResult?.strategyKey || stratResult?.strategy?.key || stratResult?.key,
            agentVotes: ctx.agentVotes || ctx.agents || stratResult?.agentVotes || stratResult?.audit12?.agents
          });
        }
        return lv;
      };
    }

    state.hooked = true;
    return true;
  }

  function syncLearnedTfsToBotMemory(brain) {
    if (!brain?.bestTfByCoin || typeof localStorage === 'undefined') return;
    try {
      const reg = JSON.parse(localStorage.getItem(ADAPTIVE_TF_KEY) || '{"version":"1.0.0","profiles":{}}');
      reg.profiles = reg.profiles || {};
      for (const [sym, info] of Object.entries(brain.bestTfByCoin)) {
        if (!reg.profiles[sym] && info?.bestTf) {
          reg.profiles[sym] = {
            symbol: sym,
            status: (info.netPct || 0) > 0 ? 'APPROVED' : 'QUARANTINE',
            bestTf: info.bestTf,
            strategyName: 'ML Cloud Multi-TF',
            confidence: Math.min(95, Math.max(52, info.winRate || 60)),
            learnedAt: brain.trainedAt || Date.now()
          };
        }
      }
      localStorage.setItem(ADAPTIVE_TF_KEY, JSON.stringify(reg));
    } catch (_) {}
  }

  function setLiveBrain(brainPayload) {
    if (!brainPayload || !brainPayload.isRealTrainedModel) return false;
    state.brain = brainPayload;
    syncLearnedTfsToBotMemory(brainPayload);
    try { localStorage.setItem(BRAIN_CACHE_KEY, JSON.stringify(brainPayload)); } catch (_) {}
    hookEngine();
    updateHeaderBadge();
    return true;
  }

  async function pullBrainFromCloud() {
    let dbUrl = DEFAULT_FB_URL, secret = '';
    try {
      const cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (cfg?.enabled === false) return null;
      if (cfg?.dbUrl?.startsWith('https://')) dbUrl = cfg.dbUrl.trim().replace(/\/+$/, '');
      if (cfg?.authSecret) secret = cfg.authSecret.trim();
    } catch (_) {}

    try {
      const auth = secret ? `?auth=${encodeURIComponent(secret)}` : '';
      const r = await fetch(`${dbUrl}/encryptos_v5/ml_brain_live.json${auth}`, { cache: 'no-store' });
      if (!r.ok) return null;
      const data = await r.json();
      if (data && data.isRealTrainedModel) setLiveBrain(data);
      return data;
    } catch (_) {
      return null;
    }
  }

  function openAuditModal() {
    if (typeof document === 'undefined') return;
    let m = document.getElementById('eq-real-ml-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-real-ml-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:12px;font-family:monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }
    const b = state.brain;
    m.innerHTML = `
      <div style="width:100%;max-width:460px;background:#11161d;border:1px solid #c084fc;border-radius:16px;padding:15px;color:#edf2f7;font-size:11.5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="color:#e9d5ff;">🧠 Auditoria do Mega Brain</strong>
          <button id="eq-rml-close" type="button" style="background:#171e28;color:#fff;border:0;border-radius:8px;padding:4px 9px;">✕</button>
        </div>
        ${b ? `
          <div style="background:#090c10;border:1px solid #202938;border-radius:12px;padding:10px;space-y:6px;line-height:1.55;">
            <div>🗄️ Amostras Reais: <strong style="color:#00d992;">${b.totalSamplesInDb}</strong> (Supabase: ${b.dedicatedDbActive ? 'ATIVO' : 'Espelho FB'})</div>
            <div>🧪 Teste Cego OOS 30%: Base <strong>${b.winModel?.baseOosWinRatePct ?? '--'}%</strong> ➔ ML <strong style="color:#38bdf8;">${b.winModel?.mlOosWinRatePct ?? '--'}%</strong></div>
            <div>📉 Queda Log-Loss: <strong>${b.winModel?.lossBefore ?? '--'}</strong> ➔ <strong style="color:#00d992;">${b.winModel?.lossAfter ?? '--'}</strong></div>
            <div>⚙️ Motor Acoplado: <strong style="color:#00d992;">${state.hooked ? 'SIM (Veto ≤42% / Boost ≥65%)' : 'Aguardando Engine'}</strong></div>
            <div>🤖 Treino A1–A12: <strong>${b.agentLearning?.sampleCount ?? 0}</strong> operações · ${b.agentLearning?.active ? '<strong style="color:#00d992;">OOS APROVADO</strong>' : '<strong style="color:#f5b700;">em observação</strong>'}</div>
            <div>🎯 Especialistas 16D: E1 ${b.modelsByStrategy?.E1?.isDedicated ? 'DEDICADO' : 'GLOBAL'} · E2 ${b.modelsByStrategy?.E2?.isDedicated ? 'DEDICADO' : 'GLOBAL'} · E3 ${b.modelsByStrategy?.E3?.isDedicated ? 'DEDICADO' : 'GLOBAL'}</div>
            <div>🧬 Especialistas A1–A12: E1 ${b.agentModelsByStrategy?.E1?.isDedicated ? 'DEDICADO' : 'GLOBAL'} · E2 ${b.agentModelsByStrategy?.E2?.isDedicated ? 'DEDICADO' : 'GLOBAL'} · E3 ${b.agentModelsByStrategy?.E3?.isDedicated ? 'DEDICADO' : 'GLOBAL'}</div>
            <div style="margin-top:6px;color:#f5b700;">🏆 Top Pesos 16D: ${(b.topDrivers || []).slice(0, 3).map((d) => `${d.name} (${d.weightWin > 0 ? '+' : ''}${d.weightWin})`).join(' · ')}</div>
          </div>
        ` : `
          <div style="background:#090c10;border:1px solid #202938;border-radius:12px;padding:12px;color:#7c8b9e;">
            Nenhum modelo treinado recebido ainda. Conecte o botão <strong>🗄️ Supabase</strong> ao lado e toque em <strong>🧠 Treinar IA Supabase</strong>!
          </div>
        `}
      </div>`;
    m.style.display = 'flex';
    document.getElementById('eq-rml-close').onclick = () => { m.style.display = 'none'; };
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
      btn.onclick = openAuditModal;
      anchor.insertAdjacentElement('afterend', btn);
    }
    const b = state.brain;
    btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#c084fc]/15 hover:bg-[#c084fc]/25 border border-[#c084fc]/50 font-mono text-[11px] font-extrabold text-[#e9d5ff] transition shrink-0';
    btn.textContent = b ? `🧠 ML ${b.totalSamplesInDb} • OOS ${b.winModel?.mlOosWinRatePct ?? b.winModel?.oosAccuracyPct ?? '--'}%` : '🧠 ML Off';
    btn.title = b
      ? `Mega Brain v${b.version || '?'} · A1–A12: ${b.agentLearning?.sampleCount ?? 0} amostras · E1:${b.modelsByStrategy?.E1?.isDedicated ? 'dedicado' : 'global'} / E2:${b.modelsByStrategy?.E2?.isDedicated ? 'dedicado' : 'global'} / E3:${b.modelsByStrategy?.E3?.isDedicated ? 'dedicado' : 'global'}`
      : 'Mega Brain aguardando modelo treinado';
  }

  if (typeof root.addEventListener === 'function') {
    root.addEventListener('eq:cloud-config-updated', () => { pullBrainFromCloud(); });
  }

  function boot() {
    hookEngine();
    updateHeaderBadge();
    pullBrainFromCloud();
    setInterval(() => { if (!state.hooked) hookEngine(); }, 1500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: '2.2.0',
    THRESHOLDS,
    hookEngine,
    setLiveBrain,
    encodeEngineFeature16,
    predictWithTrainedBrain,
    applyMlDecisionToLiveStatus,
    pullBrainFromCloud,
    openAuditModal
  };
});

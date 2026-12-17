/**
 * PONTE REAL DO CÉREBRO ML 16D — js/ml/ml-brain-bridge.js (v2.2.0)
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

  function resolveStrategyKey(f) {
    if (!f || typeof f !== 'object') return null;
    const explicit = String(f.strategyKey || f.strategyBucket || f.bucket || f.triggerType || '').toUpperCase();
    if (/\bE1(?:_WAVE_START)?\b/.test(explicit) || explicit.includes('E1_SAIDA_BASE')) return 'E1';
    if (/\bE2(?:_PULLBACK)?\b/.test(explicit) || explicit.includes('E2_PULLBACK_RELOAD')) return 'E2';
    if (/\bE3(?:_NEW_OPPORTUNITY)?\b/.test(explicit) || explicit.includes('E3_SWEEP_RECLAIM') || explicit.includes('E3_ROMPIMENTO_LTB')) return 'E3';
    // Mapeia somente confluências explícitas do vetor vivo; sem gatilho inequívoco, usa o cérebro global.
    if (f.boxSweepReclaimUp || f.wyckoffSpringBull) return 'E3';
    if (f.boxBreakoutUp || f.rangeReleaseUp) return 'E1';
    if (f.wyckoffReaccumSweepLps) return 'E2';
    return null;
  }

  function predictWithTrainedBrain(f, context = {}) {
    const b = state.brain;
    if (!b || !Array.isArray(b.winModel?.weights) || !f) return null;
    const side = String(context.side || f.side || 'LONG').toUpperCase();
    const strategyKey = side === 'LONG' ? resolveStrategyKey(f) : null;
    const specialist = strategyKey ? b.modelsByStrategy?.[strategyKey] : null;
    const useSpecialist = Boolean(specialist?.isDedicated && Array.isArray(specialist.winModel?.weights) && specialist.winModel.weights.length === 16);
    const winHead = useSpecialist ? specialist.winModel : b.winModel;
    const x = encodeEngineFeature16(f);
    const wWin = winHead.weights;
    const bWin = Number(winHead.bias) || 0;
    const zWin = x.reduce((s, v, i) => s + v * (Number(wWin[i]) || 0), bWin);
    const winProbPct = Math.round(sigmoid(zWin) * 100);

    let megaProbPct = 0;
    if (Array.isArray(b.megaModel?.weights)) {
      const wMega = b.megaModel.weights;
      const bMega = Number(b.megaModel.bias) || 0;
      const zMega = x.reduce((s, v, i) => s + v * (Number(wMega[i]) || 0), bMega);
      megaProbPct = Math.round(sigmoid(zMega) * 100);
    }

    const action = winProbPct <= THRESHOLDS.vetoProbPct
      ? 'VETO_TRAP'
      : (winProbPct >= THRESHOLDS.boostProbPct || megaProbPct >= THRESHOLDS.megaBoostProbPct ? 'BOOST_A_PLUS' : 'NEUTRAL');

    return {
      winProbPct, megaProbPct, action,
      strategyKey,
      specialistUsed: useSpecialist,
      sampleCount: useSpecialist ? (specialist.totalSamples || b.totalSamplesInDb || 0) : (b.totalSamplesInDb || 0)
    };
  }

  function applyMlDecisionToLiveStatus(liveStatus, lastFeature) {
    if (!liveStatus || !lastFeature) return liveStatus;
    const pred = predictWithTrainedBrain(lastFeature, { side: liveStatus.side });
    if (!pred) return liveStatus;

    liveStatus.realMl = pred;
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
      reasons.unshift(`🧠 ML REAL A+: Gain ${pred.winProbPct}% · Mega-Onda ${pred.megaProbPct}% (${pred.sampleCount} casos)${pred.specialistUsed ? ` · Especialista ${pred.strategyKey}` : ''}`);
    } else {
      reasons.unshift(`🧬 ML Real: Gain ${pred.winProbPct}% · Mega ${pred.megaProbPct}%${pred.specialistUsed ? ` · Especialista ${pred.strategyKey}` : ''}`);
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
          applyMlDecisionToLiveStatus(res.liveStatus, res.features[res.features.length - 1]);
        }
        return res;
      };
    }

    if (typeof eng.evaluateLiveStatus === 'function') {
      const origEval = eng.evaluateLiveStatus.bind(eng);
      eng.evaluateLiveStatus = function (stratResult, features, ctx = {}) {
        const lv = origEval(stratResult, features, ctx);
        if (lv && Array.isArray(features) && features.length) {
          applyMlDecisionToLiveStatus(lv, features[features.length - 1]);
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

  function renderMegaBrainDetails(brain) {
    const strategies = ['E1', 'E2', 'E3'];
    const oos = brain?.agentConfluence?.oos?.strategies || {};
    const cards = strategies.map((key) => {
      const model = brain?.modelsByStrategy?.[key] || {};
      const evidence = oos[key] || {};
      const agents = Object.entries(evidence.agents || {}).sort((a, b) => {
        const count = (x) => Object.values(x.byVote || {}).reduce((n, v) => n + (Number(v.count) || 0), 0);
        return count(b[1]) - count(a[1]);
      });
      const agentRows = agents.map(([id, item]) => {
        const cells = ['OK', 'WARN', 'VETO'].map((vote) => {
          const s = item.byVote?.[vote] || {};
          return `${vote} ${s.count || 0}/${s.winRatePct === null || s.winRatePct === undefined ? '--' : `${s.winRatePct}%`}`;
        }).join(' · ');
        return `<div style="font-size:9px;color:#a1a1aa;padding:3px 0;border-top:1px solid #22252d;"><strong style="color:#e4e4e7;">${id}</strong> ${cells} · indisponível ${item.unavailable || 0}</div>`;
      }).join('');
      const head = model.winModel || {};
      return `
        <div style="background:#090c10;border:1px solid #27303b;border-radius:10px;padding:8px;margin-top:7px;">
          <div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">
            <strong style="color:#e9d5ff;">${key}</strong>
            <strong style="color:${model.isDedicated ? '#00d992' : '#f5b700'};">${model.isDedicated ? 'ESPECIALISTA' : 'FALLBACK GLOBAL'}</strong>
          </div>
          <div style="color:#a1a1aa;font-size:9.5px;margin-top:3px;">Pos ${model.posSamples ?? 0} · Neg ${model.negSamples ?? 0} · OOS ${head.mlOosWinRatePct ?? '--'}% · ${evidence.sampleCount || 0} amostras de auditoria OOS</div>
          ${agentRows || '<div style="font-size:9px;color:#71717a;margin-top:5px;">Sem evidência A1–A12 suficiente neste OOS.</div>'}
        </div>`;
    }).join('');
    return `
      <div style="margin-top:10px;">
        <strong style="color:#e9d5ff;">🧠 Mega Brain · especialistas e confluências OOS</strong>
        <div style="font-size:9.5px;color:#a1a1aa;margin-top:3px;">Os votos A1–A12 são métricas de auditoria; ainda não são um novo veto/boost operacional.</div>
        ${cards}
      </div>`;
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
      <div style="width:100%;max-width:520px;max-height:86vh;overflow:auto;background:#11161d;border:1px solid #c084fc;border-radius:16px;padding:15px;color:#edf2f7;font-size:11.5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="color:#e9d5ff;">🧠 Auditoria do Cérebro ML Real 16D</strong>
          <button id="eq-rml-close" type="button" style="background:#171e28;color:#fff;border:0;border-radius:8px;padding:4px 9px;">✕</button>
        </div>
        ${b ? `
          <div style="background:#090c10;border:1px solid #202938;border-radius:12px;padding:10px;space-y:6px;line-height:1.55;">
            <div>🗄️ Amostras Reais: <strong style="color:#00d992;">${b.totalSamplesInDb}</strong> (Supabase: ${b.dedicatedDbActive ? 'ATIVO' : 'Espelho FB'})</div>
            <div>🧪 Teste Cego OOS 30%: Base <strong>${b.winModel?.baseOosWinRatePct ?? '--'}%</strong> ➔ ML <strong style="color:#38bdf8;">${b.winModel?.mlOosWinRatePct ?? '--'}%</strong></div>
            <div>📉 Queda Log-Loss: <strong>${b.winModel?.lossBefore ?? '--'}</strong> ➔ <strong style="color:#00d992;">${b.winModel?.lossAfter ?? '--'}</strong></div>
            <div>⚙️ Motor Acoplado: <strong style="color:#00d992;">${state.hooked ? 'SIM (Veto ≤42% / Boost ≥65%)' : 'Aguardando Engine'}</strong></div>
            <div style="margin-top:6px;color:#f5b700;">🏆 Top Pesos Aprendidos: ${(b.topDrivers || []).slice(0, 3).map((d) => `${d.name} (${d.weightWin > 0 ? '+' : ''}${d.weightWin})`).join(' · ')}</div>
          </div>
          ${renderMegaBrainDetails(b)}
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
    resolveStrategyKey,
    applyMlDecisionToLiveStatus,
    pullBrainFromCloud,
    openAuditModal
  };
});

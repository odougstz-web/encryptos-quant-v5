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

  const THRESHOLDS = Object.freeze({
    vetoProbPct: 42,
    boostProbPct: 65,
    megaBoostProbPct: 45
  });

  const state = {
    brain: loadCachedBrain(),
    collecting: null,
    hooked: false,
    lastValidation: null
  };

  function clamp(v, lo = -1, hi = 1) {
    return !Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4));
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
  }

  function validHead(head) {
    return Array.isArray(head?.weights) && head.weights.length===16 &&
      Array.from(head.weights).every(Number.isFinite) &&
      (head.bias===undefined || Number.isFinite(head.bias));
  }

  function loadCachedBrain() {
    try {
      const raw = JSON.parse(localStorage.getItem(BRAIN_CACHE_KEY) || 'null');
      if (raw?.isRealTrainedModel===true && validHead(raw.winModel)) return raw;
    } catch (_) {}
    return null;
  }

  const encodeEngineFeature16 = (typeof module === 'object' && module.exports ? require('./feature-vec16.js') : root.EncryptosFeature16).createBrainEncoder({ clamp });

  function predictWithTrainedBrain(f) {
    const b = state.brain;
    if (!b || !validHead(b.winModel) || !f) return null;
    const x = encodeEngineFeature16(f);
    const wWin = b.winModel.weights;
    const bWin = Number(b.winModel.bias) || 0;
    const zWin = x.reduce((s, v, i) => s + v * (Number(wWin[i]) || 0), bWin);
    const winProbPct = Math.round(sigmoid(zWin) * 100);

    let megaProbPct = 0;
    if (validHead(b.megaModel)) {
      const wMega = b.megaModel.weights;
      const bMega = Number(b.megaModel.bias) || 0;
      const zMega = x.reduce((s, v, i) => s + v * (Number(wMega[i]) || 0), bMega);
      megaProbPct = Math.round(sigmoid(zMega) * 100);
    }

    const action = winProbPct <= THRESHOLDS.vetoProbPct
      ? 'VETO_TRAP'
      : (winProbPct >= THRESHOLDS.boostProbPct || megaProbPct >= THRESHOLDS.megaBoostProbPct ? 'BOOST_A_PLUS' : 'NEUTRAL');

    return { winProbPct, megaProbPct, action, sampleCount: b.totalSamplesInDb || 0 };
  }

  function applyMlDecisionToLiveStatus(liveStatus, lastFeature) {
    if (!liveStatus || !lastFeature) return liveStatus;
    const pred = predictWithTrainedBrain(lastFeature);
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
    if (brainPayload?.isRealTrainedModel!==true || !validHead(brainPayload.winModel)) return false;
    state.collecting=null;
    state.brain = brainPayload;
    syncLearnedTfsToBotMemory(brainPayload);
    try { localStorage.setItem(BRAIN_CACHE_KEY, JSON.stringify(brainPayload)); } catch (_) {}
    hookEngine();
    updateHeaderBadge();
    return true;
  }

  let requestId = 0;
  async function pullBrainFromCloud() {
    const id = ++requestId;
    let cfg;
    try {
      cfg = root.EncryptosCloudSync?.getConfig?.() || JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
    } catch (_) {}
    if (cfg?.enabled === false) {
      state.collecting=null;
      state.brain = null;
      updateHeaderBadge('Sincronização desativada');
      return null;
    }
    const dbUrl = cfg?.dbUrl?.startsWith('https://') ? cfg.dbUrl.trim().replace(/\/+$/, '') : DEFAULT_FB_URL;
    const auth = cfg?.authSecret ? '?auth=' + encodeURIComponent(cfg.authSecret.trim()) : '';
    try {
      const r = await fetch(dbUrl + '/encryptos_v5/ml_brain_live.json' + auth, { cache: 'no-store' });
      if (!r.ok) throw new Error('ML indisponível');
      const data = await r.json();
      if (id !== requestId) return null;
      if (!setLiveBrain(data)) {
        state.brain = null;
        state.collecting = data?.schema==='encryptos.ml.paper_cohort.v1' &&
          data.curationPolicyMode==='PAPER_V14_SHADOW' && Number.isSafeInteger(data.totalSamplesInDb)
          ? data.totalSamplesInDb : null;
        try { localStorage.removeItem(BRAIN_CACHE_KEY); } catch (_) {}
        updateHeaderBadge(state.collecting===null ? 'Aguardando publicação do modelo' :
          'Amostras da coorte v3. Os agentes do Paper aparecem no Radar, em Oportunidades.');
      }
      return data;
    } catch (_) {
      if (id === requestId) updateHeaderBadge('Falha na atualização. Exibindo a última leitura disponível.');
      return null;
    }
  }

  function renderWeights(host, brain) {
    if (!host) return;
    host.replaceChildren();
    if (!brain) return;
    const table = document.createElement('table');
    function row(values) {
      const tr = document.createElement('tr');
      for (const value of values) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        cell.style.padding = '3px 8px';
        tr.appendChild(cell);
      }
      table.appendChild(tr);
    }
    row(['Indicador', 'Win', 'Mega']);
    brain.winModel.weights.forEach((weight, i) => row([
      brain.featureNames?.[i] || 'F' + (i + 1), Number(weight).toFixed(4),
      Number(brain.megaModel?.weights?.[i] ?? 0).toFixed(4)
    ]));
    host.appendChild(table);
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
        ` : `
          <div style="background:#090c10;border:1px solid #202938;border-radius:12px;padding:12px;color:#7c8b9e;">
            ${state.collecting===null?'Aguardando um modelo válido de 16 dimensões.':
              'Paper em observação · '+state.collecting+' exemplos no treino periódico v3. Veja o aprendizado contínuo em Radar → Oportunidades → Vec16 · 12 agentes Paper. Os grupos usam critérios diferentes de inclusão.'}
          </div>
        `}
      </div>`;
    const weights = document.createElement('div');
    weights.id = 'eq-ml-weights';
    weights.style.cssText = 'max-height:35vh;overflow:auto';
    m.firstElementChild.appendChild(weights);
    renderWeights(weights, b);
    m.style.display = 'flex';
    document.getElementById('eq-rml-close').onclick = () => { m.style.display = 'none'; };
  }

  function updateHeaderBadge(message) {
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
    btn.textContent = b ? `🧠 ML ${b.totalSamplesInDb} • OOS ${b.winModel?.oosAccuracyPct ?? b.winModel?.mlOosWinRatePct ?? '--'}%` : state.collecting===null ? '🧠 ML — • OOS —%' : 'ML v3 · '+state.collecting+' em observação';
    btn.title = message || 'Auditoria do modelo 16D';
    renderWeights(document.getElementById('eq-ml-weights'), b);
  }

  function boot() {
    hookEngine();
    updateHeaderBadge();
    pullBrainFromCloud();
    setInterval(() => { if (!state.hooked) hookEngine(); }, 1500);
    setInterval(() => { if (!document.hidden) pullBrainFromCloud(); }, 180000);
    root.addEventListener?.('eq:cloud-config-updated', () => {
      state.collecting=null;
      state.brain = null;
      try { localStorage.removeItem(BRAIN_CACHE_KEY); } catch (_) {}
      pullBrainFromCloud();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: '2.1.1',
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

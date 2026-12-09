/**
 * PONTE REAL DO CÉREBRO ML 16D — js/ml-brain-bridge.js (v2.2.0)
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

  const VECTOR_VERSION = 'encryptos.engine16.v2';
  const SAMPLE_PREFIX = 'E16V2_';
  const appliedStatuses = new WeakSet();
  let cloudRequestId = 0;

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

  function isCompatibleBrain(brain) {
    const validHead = head => Array.isArray(head?.weights) && head.weights.length === 16 &&
      head.weights.every(Number.isFinite) && Number.isFinite(head.bias ?? 0);
    return brain?.isRealTrainedModel === true && brain.vectorVersion === VECTOR_VERSION &&
      validHead(brain.winModel) && (!brain.megaModel || validHead(brain.megaModel));
  }

  function splitSamples(rows, labelEndTime) {
    const ordered = rows.filter(r => String(r?.id || '').startsWith(SAMPLE_PREFIX) &&
      Number.isFinite(Number(r.candle_time)) && r.candle_time > 0 &&
      Array.isArray(r.vec16) && r.vec16.length === 16 && r.vec16.every(n => Number.isFinite(n) && Math.abs(n) <= 1))
      .sort((a, b) => Number(a.candle_time) - Number(b.candle_time));
    const cut = ordered[Math.floor(ordered.length * 0.70)];
    if (!cut) return { trainSet: [], testSet: [] };
    const cutoff = Number(cut.candle_time);
    return {
      trainSet: ordered.filter(r => Number(r.candle_time) < cutoff && labelEndTime(r) < cutoff),
      testSet: ordered.filter(r => Number(r.candle_time) >= cutoff)
    };
  }

  function loadCachedBrain() {
    try {
      const raw = JSON.parse(localStorage.getItem(BRAIN_CACHE_KEY) || 'null');
      if (isCompatibleBrain(raw)) return raw;
    } catch (_) {}
    return null;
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

  function predictWithTrainedBrain(f) {
    const b = state.brain;
    if (!b || !Array.isArray(b.winModel?.weights) || !f) return null;
    const x = encodeEngineFeature16(f);
    const wWin = b.winModel.weights;
    const bWin = Number(b.winModel.bias) || 0;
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

    return { winProbPct, megaProbPct, action, sampleCount: b.totalSamplesInDb || 0 };
  }

  function applyMlDecisionToLiveStatus(liveStatus, lastFeature) {
    if (!liveStatus || !lastFeature || appliedStatuses.has(liveStatus) ||
      (liveStatus.livePlan || liveStatus.tacticalPlan)?.side === 'SHORT') return liveStatus;
    const pred = predictWithTrainedBrain(lastFeature);
    if (!pred) return liveStatus;

    appliedStatuses.add(liveStatus);
    liveStatus.realMl = pred;
    liveStatus.mlDecision = pred.action;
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
    if (!isCompatibleBrain(brainPayload)) return false;
    state.brain = brainPayload;
    syncLearnedTfsToBotMemory(brainPayload);
    try { localStorage.setItem(BRAIN_CACHE_KEY, JSON.stringify(brainPayload)); } catch (_) {}
    hookEngine();
    updateHeaderBadge();
    return true;
  }

  async function pullBrainFromCloud() {
    const requestId = ++cloudRequestId;
    let dbUrl = DEFAULT_FB_URL, secret = '';
    try {
      const cfg = root.EncryptosCloudSync?.getConfig?.() || JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (cfg?.enabled === false) return null;
      if (cfg?.dbUrl?.startsWith('https://')) dbUrl = cfg.dbUrl.trim().replace(/\/+$/, '');
      if (cfg?.authSecret) secret = cfg.authSecret.trim();
    } catch (_) {}

    try {
      const auth = secret ? `?auth=${encodeURIComponent(secret)}` : '';
      const r = await fetch(`${dbUrl}/encryptos_v5/ml_brain_live.json${auth}`, { cache: 'no-store' });
      if (!r.ok) return null;
      const data = await r.json();
      if (requestId === cloudRequestId && data?.isRealTrainedModel) setLiveBrain(data);
      return data;
    } catch (_) {
      return null;
    }
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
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
            <div>🗄️ Amostras Reais: <strong style="color:#00d992;">${escapeHtml(b.totalSamplesInDb)}</strong> (Supabase: ${b.dedicatedDbActive ? 'ATIVO' : 'Espelho FB'})</div>
            <div>🧪 Teste Cego OOS 30%: Base <strong>${escapeHtml(b.winModel?.baseOosWinRatePct ?? '--')}%</strong> ➔ ML <strong style="color:#38bdf8;">${escapeHtml(b.winModel?.mlOosWinRatePct ?? '--')}%</strong></div>
            <div>📉 Queda Log-Loss: <strong>${escapeHtml(b.winModel?.lossBefore ?? '--')}</strong> ➔ <strong style="color:#00d992;">${escapeHtml(b.winModel?.lossAfter ?? '--')}</strong></div>
            <div>⚙️ Motor Acoplado: <strong style="color:#00d992;">${state.hooked ? 'SIM (Veto ≤42% / Boost ≥65%)' : 'Aguardando Engine'}</strong></div>
            <div style="margin-top:6px;color:#f5b700;">🏆 Top Pesos Aprendidos: ${b.winModel.weights.map((weight, i) =>
              `<div>${escapeHtml(b.featureNames?.[i] ?? ('Dimensão ' + (i + 1)))}: Win ${weight.toFixed(4)} · Mega ${b.megaModel?.weights[i]?.toFixed(4) ?? '--'}</div>`).join('')}</div>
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
    btn.textContent = b ? `🧠 ML ${b.totalSamplesInDb} • OOS ${b.winModel?.oosAccuracyPct ?? b.winModel?.mlOosWinRatePct ?? '--'}%` : '🧠 ML Off';
  }

  function boot() {
    hookEngine();
    updateHeaderBadge();
    pullBrainFromCloud();
    setInterval(() => { if (!state.hooked) hookEngine(); }, 1500);
    root.addEventListener?.('eq:cloud-config-updated', () => {
      state.brain = null;
      try { localStorage.removeItem(BRAIN_CACHE_KEY); } catch (_) {}
      updateHeaderBadge();
      pullBrainFromCloud();
    });
    setInterval(() => { if (!document.hidden) pullBrainFromCloud(); }, 15000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: '2.2.0',
    THRESHOLDS,
    VECTOR_VERSION,
    SAMPLE_PREFIX,
    splitSamples,
    hookEngine,
    setLiveBrain,
    encodeEngineFeature16,
    predictWithTrainedBrain,
    applyMlDecisionToLiveStatus,
    pullBrainFromCloud,
    openAuditModal
  };
});

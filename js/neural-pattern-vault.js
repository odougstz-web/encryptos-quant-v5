/**
 * CÉREBRO FORENSE DE MEGA-ONDAS, AUTÓPSIA HOVER & MELHOR TF 40-50% — js/neural-pattern-vault.js (v2.0)
 * Zero Build Step | Zero Dependências | Safari iOS & PC Ready | IndexedDB (28k+) + Firebase Sync
 *
 * O que esta v2.0 corrige e adiciona sobre a base v1.0:
 * 1. Hook Direto no LightweightCharts + Sniffer Passivo (OI/LSR/BTC): Plota diamantes 💎/⭐ e abre
 *    autópsia sem precisar editar o script interno de 2.000 linhas do chart.html (zero DOMException).
 * 2. Autópsia Forense Instantânea no Mouse ou Dedo (Hover/Touch HUD): Passe o mouse ou toque em
 *    qualquer candle de trade/raiz (ou qualquer vela) para ver todos os indicadores + MFE/MAE pós-vela
 *    e salvar no ML com 1 toque (⭐ Ouro 40-50% ou 🚫 Trap).
 * 3. Alimentação Real do "🤖 Ler com IA": Injeta a estratégia "🧬 IA Neural 16D — Caçador 40-50%"
 *    + BOOST OURO (+14pts) + VETO MEMÓRIA (-18pts) direto no EncryptosBacktestEngine e no Cofre DNA.
 * 4. Descobridor "🏆 Melhor TF": Testa 1m × 5m × 15m × 1H × 4H na moeda aberta, corta ruído de taxa
 *    no 1m, colhe raízes de +20% a +50%+ e salva o TF Campeão para o seu Robô.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosNeuralVault = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const IDB_NAME = 'EncryptosNeuralVaultDB_v1';
  const IDB_VERSION = 1;
  const STORE_NAME = 'patterns';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DNA_VAULT_KEY = 'eq_tv_saved_dna_v1';
  const ADAPTIVE_TF_KEY = 'eq_adaptive_coin_profiles_v1';
  const DEFAULT_FIREBASE_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const MAX_LOCAL_PATTERNS = 28000;
  const KNN_K = 11;
  const SIMILARITY_THRESHOLD_PCT = 82;

  /**
   * 16 Dimensões Causais do Vetor DNA Normalizado [-1, +1] e Pesos Institucionais
   */
  const DNA_DIMENSIONS = Object.freeze([
    { idx: 0, key: 'oiFlow', label: 'Entrada de OI (Fluxo Novo)', weight: 2.30 },
    { idx: 1, key: 'lsrDrop', label: 'Queda de LSR (Squeeze Varejo)', weight: 2.20 },
    { idx: 2, key: 'coilFuel', label: 'Combustível Range R3–R5', weight: 2.15 },
    { idx: 3, key: 'tpsBurst', label: 'Salto HFT / Trades por Seg', weight: 2.10 },
    { idx: 4, key: 'cvdAgg', label: 'Persistência & Saldo CVD', weight: 2.05 },
    { idx: 5, key: 'expBtcRel', label: 'Força Relativa vs BTC (EXP_BTC)', weight: 2.00 },
    { idx: 6, key: 'boxSweep', label: 'Agulhada de Limpeza (Box Sweep)', weight: 1.75 },
    { idx: 7, key: 'boxRelease', label: 'Saída Limpa da Região Decisão', weight: 1.70 },
    { idx: 8, key: 'antiWick', label: 'Fechamento Cheio (Anti-Trap)', weight: 1.65 },
    { idx: 9, key: 'baseTight', label: 'Proximidade da Base (ATR)', weight: 1.45 },
    { idx: 10, key: 'expUsd', label: 'Aceleração EXP USD', weight: 1.40 },
    { idx: 11, key: 'rsiHealth', label: 'Saúde do RSI (Sem Euforia)', weight: 1.35 },
    { idx: 12, key: 'macroSafe', label: 'Regime BTC & Funding Seguro', weight: 1.35 },
    { idx: 13, key: 'liqCorridor', label: 'Corredor Livre de Liquidez (R)', weight: 1.30 },
    { idx: 14, key: 'volSurge', label: 'Expansão de Volume vs Média', weight: 1.20 },
    { idx: 15, key: 'emaAlign', label: 'Alinhamento de EMAs', weight: 1.15 }
  ]);

  const TOTAL_WEIGHT = DNA_DIMENSIONS.reduce((acc, d) => acc + d.weight, 0);

  const state = {
    ready: false,
    patternsMap: new Map(),
    plotMegaRoots: true,          // Já nasce ativando os diamantes 💎 das raízes explosivas
    hoverMode: 'SIGNALS',         // 'SIGNALS' (Setas + Raízes) | 'ALL' (Qualquer Vela) | 'OFF'
    rootThresholdMode: 'AUTO',    // 'AUTO' | '15' | '25' | '40'
    lastChartEval: null,
    lastChartRoots: [],
    lastChartTradeCases: [],
    activeCoinSym: '',
    activeCoinTf: '',
    syncingCloud: false,
    observerInstalled: false,

    // Cache ao vivo do gráfico interceptado (Independente de edits no chart.html!)
    chartInstance: null,
    candleSeries: null,
    liveCandles: [],
    baseMarkers: [],
    signalTextByTime: new Map(),
    featuresByTime: new Map(),
    featuresArray: [],
    idxByTime: new Map(),
    pinnedTime: null,
    hudHovered: false,
    hudHideTimer: null,

    // Cache passivo dos feeds Binance baixados pelo chart.html
    feedCache: {
      btcByTf: {},
      oiBySym: {},
      lsrBySym: {},
      fundingBySym: {}
    }
  };

  /* =========================================================================
   * 1. UTILITÁRIOS MATEMÁTICOS E DE FORMATAÇÃO (SAFARI iOS SAFE)
   * ========================================================================= */
  function clamp(v, min = -1, max = 1) {
    if (!Number.isFinite(v)) return 0;
    return v < min ? min : v > max ? max : v;
  }

  function tanhSafe(x) {
    if (!Number.isFinite(x)) return 0;
    if (x > 10) return 1;
    if (x < -10) return -1;
    const e2x = Math.exp(2 * x);
    return (e2x - 1) / (e2x + 1);
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function fmtPrice(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    if (p >= 10000) return p.toFixed(1);
    if (p >= 100) return p.toFixed(2);
    if (p >= 1) return p.toFixed(3);
    if (p >= 0.01) return p.toFixed(5);
    return p.toFixed(6);
  }

  function fmtSigned(v, dec = 1, suf = '') {
    if (!Number.isFinite(v)) return '--';
    return `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showVaultToast(msg, tone = 'info') {
    if (typeof window === 'undefined') return;
    if (window.__EQ_CHART_BRIDGE__?.toast) {
      window.__EQ_CHART_BRIDGE__.toast(msg, tone === 'ok' ? 'ok' : tone === 'err' ? 'err' : 'info');
      return;
    }
    const wrap = document.getElementById('toast-wrap');
    if (wrap) {
      const cls = tone === 'err'
        ? 'bg-[#260f16]/95 border-[#ff4d6d]/50 text-[#ff4d6d]'
        : tone === 'ok'
          ? 'bg-[#0b1f18]/95 border-[#00d992]/50 text-[#00d992]'
          : 'bg-[#11161d]/95 border-[#c084fc]/50 text-[#e9d5ff]';
      const d = document.createElement('div');
      d.className = `pointer-events-auto px-3 py-2 rounded-xl border font-mono text-[11px] shadow-xl ${cls}`;
      d.textContent = msg;
      wrap.appendChild(d);
      setTimeout(() => d.remove(), 3200);
    }
  }

  function readDomSymbolAndTf() {
    if (typeof document === 'undefined') return { symbol: 'BTCUSDT', tf: '15m' };
    const bridgeSnap = window.__EQ_CHART_BRIDGE__?.getState?.();
    const sym = normSym(
      bridgeSnap?.symbol ||
      document.getElementById('sym-input')?.value ||
      new URLSearchParams(window.location.search).get('symbol') ||
      'BTCUSDT'
    );
    // Leitura 100% segura sem seletores CSS escapados que quebram no Safari!
    let tf = bridgeSnap?.tf || '';
    if (!tf) {
      const btns = Array.from(document.querySelectorAll('#tf-bar button[data-tf]'));
      const active = btns.find((b) => b.classList.contains('font-bold') || b.className.includes('00d992'));
      tf = active?.getAttribute('data-tf') || '15m';
    }
    return { symbol: sym, tf: String(tf).toLowerCase() };
  }

  /* =========================================================================
   * 2. VETORIZAÇÃO DNA 16D & SIMILARIDADE PONDERADA (WEIGHTED k-NN)
   * ========================================================================= */
  function encodeFeatureToDna16(f, side = 'LONG') {
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const isLong = side !== 'SHORT';
    const dir = isLong ? 1 : -1;

    const oiBool = isLong ? f.oiGreenBull : f.oiGreenBear;
    const x0 = clamp((oiBool ? 0.65 : -0.45) + (f.cvdBullConfirmed && isLong ? 0.25 : 0) + (!isLong && f.cvdBearConfirmed ? 0.25 : 0));

    const lsrBool = isLong ? f.lsrGreenBull : f.lsrGreenBear;
    const x1 = clamp((lsrBool ? 0.70 : -0.45) + (f.negativeFundingSqueeze && isLong ? 0.30 : 0));

    const rngScore = ((Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0) - 2) / 3);
    const coilScore = Math.min(1, (f.coilDurationBars || 0) / 7);
    const x2 = clamp(rngScore * 0.55 + coilScore * 0.65 - 0.20);

    const tpsJump = Number(f.tpsJumpRatio) || 1;
    const trdLvlNorm = Math.min(1, (Number(f.trdLvl) || 0) / 4);
    const x3 = clamp(tanhSafe((tpsJump - 1.15) / 0.95) * 0.70 + trdLvlNorm * 0.45);

    const cvdSigned = (Number(f.cvdImb4Pct) || 0) * dir;
    const persist = isLong ? f.flowPersistenceBull : f.flowPersistenceBear;
    const x4 = clamp(tanhSafe(cvdSigned / 5.5) * 0.72 + (persist ? 0.28 : -0.20));

    const isBtc = f.symbol === 'BTCUSDT';
    const rawExpBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const hlBonus = (isLong && f.heldHigherLowVsBtc) ? 0.35 : 0;
    const x5 = clamp(tanhSafe((rawExpBtc * dir) / 4.5) * 0.75 + hlBonus);

    const sweepHit = isLong ? Boolean(f.boxSweepReclaimUp) : Boolean(f.boxSweepRejectDown);
    const favWick = isLong ? (Number(f.lowerWickPct) || 0) : (Number(f.upperWickPct) || 0);
    const x6 = clamp((sweepHit ? 0.85 : -0.15) + (favWick >= 0.26 ? 0.25 : 0));

    const relHit = isLong ? Boolean(f.rangeReleaseUp) : Boolean(f.rangeReleaseDown);
    const dispHit = isLong ? Boolean(f.trueDisplacementUp) : Boolean(f.trueDisplacementDown);
    const inBoxPenalty = f.inDecisionZone ? -0.55 : 0.15;
    const x7 = clamp((relHit ? 0.55 : 0) + (dispHit ? 0.45 : 0) + inBoxPenalty);

    const trapWick = isLong ? (Number(f.upperWickPct) || 0) : (Number(f.lowerWickPct) || 0);
    const noTrap = isLong ? Boolean(f.noBullRejectWick) : Boolean(f.noBearRejectWick);
    const x8 = clamp((noTrap ? 0.55 : -0.65) - (trapWick > 0.35 ? (trapWick - 0.35) * 1.4 : 0));

    const distAtr = isLong ? (Number(f.distFromBaseAtr) || 1.5) : (Number(f.distFromTopAtr) || 1.5);
    const x9 = clamp(1.0 - (distAtr / 2.2));

    const expSigned = (Number(f.exp) || 0) * dir;
    const expAccel = isLong ? Boolean(f.expRising) : Boolean(f.expFalling);
    const x10 = clamp(tanhSafe(expSigned / 5.0) * 0.72 + (expAccel ? 0.28 : -0.15));

    const rsi = Number(f.rsi) || 50;
    let x11 = 0;
    if (isLong) {
      x11 = (rsi >= 50 && rsi <= 68) ? 0.85 : (rsi > 68 && rsi <= 73) ? 0.25 : (rsi > 73) ? -0.90 : (rsi >= 43 ? 0.35 : -0.45);
    } else {
      x11 = (rsi <= 50 && rsi >= 32) ? 0.85 : (rsi < 32 && rsi >= 27) ? 0.25 : (rsi < 27) ? -0.90 : (rsi <= 57 ? 0.35 : -0.45);
    }

    const btcOk = isLong ? Boolean(f.btcRegimeOkBull) : Boolean(f.btcRegimeOkBear);
    const fundOk = isLong ? Boolean(f.fundingSafeBull) : Boolean(f.fundingSafeBear);
    const x12 = clamp((btcOk ? 0.50 : -0.60) + (fundOk ? 0.45 : -0.75));

    const roomAtr = isLong ? (Number(f.roomToResAtr) || 2) : (Number(f.roomToSupAtr) || 2);
    const x13 = clamp(tanhSafe((roomAtr - 1.35) / 1.8));

    const volR = Number(f.volRatio) || 1;
    const x14 = clamp(tanhSafe((volR - 1.0) / 1.1));

    const emaSigned = (Number(f.ema) || 0) * dir;
    const x15 = clamp(emaSigned / 6);

    return [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15].map((n) => Number(n.toFixed(3)));
  }

  function computeWeightedSimilarityPct(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
    let dot = 0, normA = 0, normB = 0, sqDist = 0;
    for (let j = 0; j < 16; j++) {
      const w = DNA_DIMENSIONS[j].weight;
      const a = Number(vecA[j]) || 0;
      const b = Number(vecB[j]) || 0;
      dot += w * a * b;
      normA += w * a * a;
      normB += w * b * b;
      const diff = a - b;
      sqDist += w * diff * diff;
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    const cos01 = (1 + (denom > 1e-9 ? clamp(dot / denom, -1, 1) : 0)) / 2;
    const dist01 = Math.exp(-1.28 * Math.sqrt(sqDist / TOTAL_WEIGHT));
    return Number(clamp((0.56 * cos01 + 0.44 * dist01) * 100, 0, 99.9).toFixed(1));
  }

  /* =========================================================================
   * 3. PERSISTÊNCIA DUPLA: INDEXEDDB (28.000+) + FIREBASE + COFRE DNA IA
   * ========================================================================= */
  function openVaultIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('No IDB'));
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const st = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          st.createIndex('by_symbol', 'symbol', { unique: false });
          st.createIndex('by_kind', 'kind', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function hydrateFromIndexedDb() {
    try {
      const db = await openVaultIdb();
      const all = await new Promise((res) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const r = tx.objectStore(STORE_NAME).getAll();
        r.onsuccess = () => res(r.result || []);
        r.onerror = () => res([]);
      });
      for (const item of all) {
        if (item && item.id && Array.isArray(item.vec16) && item.vec16.length === 16) {
          state.patternsMap.set(item.id, item);
        }
      }
    } catch (_) {}
    state.ready = true;
    synthesizeGoldenDnaToStrategyVault();
    return state.patternsMap.size;
  }

  async function savePatternsBatchToIdb(records) {
    if (!Array.isArray(records) || !records.length) return 0;
    let added = 0;
    const toWrite = [];

    for (const rec of records) {
      if (!rec || !rec.id || !Array.isArray(rec.vec16) || rec.vec16.length !== 16) continue;
      const existing = state.patternsMap.get(rec.id);
      if (existing) {
        if (existing.isGold) rec.isGold = true;
        if (existing.manualTag) {
          rec.manualTag = existing.manualTag;
          rec.outcome = existing.outcome;
          rec.kind = existing.kind;
        }
      } else {
        added++;
      }
      state.patternsMap.set(rec.id, rec);
      toWrite.push(rec);
    }

    if (state.patternsMap.size > MAX_LOCAL_PATTERNS) {
      const removable = Array.from(state.patternsMap.values())
        .filter((p) => !p.isGold)
        .sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
      const idsToDelete = removable.slice(0, state.patternsMap.size - MAX_LOCAL_PATTERNS).map((x) => x.id);
      idsToDelete.forEach((id) => state.patternsMap.delete(id));
      try {
        const db = await openVaultIdb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        idsToDelete.forEach((id) => tx.objectStore(STORE_NAME).delete(id));
      } catch (_) {}
    }

    try {
      const db = await openVaultIdb();
      await new Promise((res, rej) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const st = tx.objectStore(STORE_NAME);
        for (const item of toWrite) st.put(item);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    } catch (_) {}

    synthesizeGoldenDnaToStrategyVault();
    return added;
  }

  /**
   * Traduz os padrões Ouro / Raízes 40-50% em um DNA compatível com o "🤖 Ler com IA" do chart.html e backtest.html!
   */
  function synthesizeGoldenDnaToStrategyVault() {
    if (typeof localStorage === 'undefined') return;
    const goldOrMega = [];
    state.patternsMap.forEach((p) => {
      if (p.outcome !== 'LOSS' && (p.isGold || p.kind === 'MEGA_ROOT' || (p.mfePct || 0) >= 25)) {
        goldOrMega.push(p);
      }
    });
    if (goldOrMega.length < 2) return;

    const avgDim = (idx) => goldOrMega.reduce((s, p) => s + (Number(p.vec16?.[idx]) || 0), 0) / goldOrMega.length;
    const gates = [];
    if (avgDim(0) >= 0.25) gates.push('G_OI_GREEN');
    if (avgDim(1) >= 0.25) gates.push('G_LSR_GREEN');
    if (avgDim(3) >= 0.22) gates.push('G_TPS_16X');
    if (avgDim(9) >= 0.15) gates.push('G_EARLY_ENTRY');
    if (avgDim(5) >= 0.20 && gates.length < 4) gates.push('G_EXP_ACCEL');

    const dnaSpec = {
      id: 'SAVED__NEURAL_16D_MEGA_40_50',
      name: `🧬 DNA Neural 16D 40–50% (${goldOrMega.length} raízes/ouro)`,
      baseRuleId: 'IGN_EARLY_EXPLOSION',
      gateIds: gates.slice(0, 4),
      riskPid: 'SURF_HL_STRUCT',
      isSavedDna: true,
      savedAt: Date.now()
    };

    try {
      const cur = JSON.parse(localStorage.getItem(DNA_VAULT_KEY) || '[]');
      const clean = Array.isArray(cur) ? cur.filter((x) => x && x.id !== dnaSpec.id) : [];
      clean.unshift(dnaSpec);
      localStorage.setItem(DNA_VAULT_KEY, JSON.stringify(clean.slice(0, 20)));
    } catch (_) {}
  }

  function getFirebaseVaultUrl() {
    let dbUrl = DEFAULT_FIREBASE_URL;
    let secret = '';
    try {
      if (typeof localStorage !== 'undefined') {
        const cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg && cfg.enabled === false) return '';
        if (cfg?.dbUrl && String(cfg.dbUrl).startsWith('https://')) dbUrl = String(cfg.dbUrl).trim().replace(/\/+$/, '');
        if (cfg?.authSecret) secret = String(cfg.authSecret).trim();
      }
    } catch (_) {}
    const base = `${dbUrl}/encryptos_v5/neural_pattern_vault.json`;
    return secret ? `${base}?auth=${encodeURIComponent(secret)}` : base;
  }

  async function pushHighValuePatternsToCloud(records) {
    const url = getFirebaseVaultUrl();
    if (!url || typeof fetch !== 'function' || !Array.isArray(records) || !records.length) return false;
    const selected = records
      .filter((r) => r.isGold || r.manualTag || r.kind === 'MEGA_ROOT' || (r.mfePct || 0) >= 20 || r.outcome === 'LOSS')
      .slice(-35);
    if (!selected.length) return false;

    const patchObj = {};
    for (const r of selected) {
      const safeKey = String(r.id).replace(/[.#$/[\]]/g, '_');
      patchObj[safeKey] = {
        id: r.id, symbol: r.symbol, tf: r.tf, time: r.time, side: r.side, kind: r.kind, outcome: r.outcome,
        isGold: Boolean(r.isGold), manualTag: Boolean(r.manualTag), entryPrice: r.entryPrice,
        stopPrice: r.stopPrice, liq1Price: r.liq1Price, mfePct: r.mfePct, mfeR: r.mfeR,
        maePct: r.maePct, maeR: r.maeR, netPct: r.netPct, barsToBe: r.barsToBe, holdBars: r.holdBars,
        exitReason: r.exitReason, setupTag: r.setupTag, vec16: r.vec16,
        whyEntered: (r.whyEntered || []).slice(0, 6), whyOutcome: r.whyOutcome || '', savedAt: r.savedAt || Date.now()
      };
    }
    try {
      const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patchObj) });
      return res.ok;
    } catch (_) { return false; }
  }

  async function syncVaultWithCloud(manual = false) {
    if (state.syncingCloud) return { ok: false, imported: 0 };
    const url = getFirebaseVaultUrl();
    if (!url || typeof fetch !== 'function') return { ok: false, imported: 0 };
    state.syncingCloud = true;
    try {
      const res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!res.ok) return { ok: false, imported: 0 };
      const remoteObj = await res.json();
      const incoming = [];
      if (remoteObj && typeof remoteObj === 'object') {
        for (const val of Object.values(remoteObj)) {
          if (val && val.id && Array.isArray(val.vec16) && val.vec16.length === 16) {
            const loc = state.patternsMap.get(val.id);
            if (!loc || (val.isGold && !loc.isGold)) incoming.push(val);
          }
        }
      }
      const imported = incoming.length ? await savePatternsBatchToIdb(incoming) : 0;
      if (manual) {
        const localBest = Array.from(state.patternsMap.values()).filter((p) => p.isGold || p.manualTag || (p.mfePct || 0) >= 25).slice(-40);
        if (localBest.length) await pushHighValuePatternsToCloud(localBest);
      }
      return { ok: true, imported, total: state.patternsMap.size };
    } catch (_) {
      return { ok: false, imported: 0 };
    } finally {
      state.syncingCloud = false;
    }
  }

  /* =========================================================================
   * 4. PILAR A — ENGENHARIA REVERSA DE MEGA-ONDAS (t0) & TRAJETÓRIA MFE/MAE
   * ========================================================================= */
  function getMinMegaWavePctForTf(tf) {
    if (state.rootThresholdMode !== 'AUTO') return Number(state.rootThresholdMode) || 25;
    const map = { '1m': 4.5, '5m': 9.0, '15m': 15.0, '1h': 24.0, '4h': 32.0, '1d': 40.0 };
    return map[String(tf || '15m').toLowerCase()] || 15.0;
  }

  function buildSixEntryReasons(features, idx, side = 'LONG') {
    const f = features[idx];
    if (!f) return [];
    const isLong = side !== 'SHORT';
    const isBtc = f.symbol === 'BTCUSDT';
    const slice5 = features.slice(Math.max(0, idx - 5), idx + 1);
    const maxCoil = Math.max(...slice5.map((x) => Math.max(x.coilDurationBars || 0, 0)), f.coilDurationBars || 0);
    const maxRng = Math.max(...slice5.map((x) => Math.max(x.preMaxRangeLvl || 0, x.rangeLvl || 0)));
    const hadSweep5 = slice5.some((x) => isLong ? x.boxSweepReclaimUp : x.boxSweepRejectDown);
    const posCvdCnt = slice5.filter((x) => isLong ? x.cvdImb4Pct > 0.8 : x.cvdImb4Pct < -0.8).length;

    return [
      maxRng >= 3 || maxCoil >= 3
        ? `1. Compressão Prévia: ${maxCoil} velas acumulando em Range R${Math.max(3, maxRng)} ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)}).`
        : `1. Base Estrutural: Distância curta de ${((isLong ? f.distFromBaseAtr : f.distFromTopAtr) || 0).toFixed(2)} ATR da base.`,
      hadSweep5
        ? '2. Agulhada de Limpeza (Box Sweep): Varreu stops abaixo da caixa e retomou fechamento acima.'
        : (isLong ? f.rangeReleaseUp : f.rangeReleaseDown)
          ? `2. Saída da Região de Decisão: Rompeu borda com corpo de ${Math.round((f.bodyRatio || 0.5) * 100)}% e fechamento cheio.`
          : `2. Gatilho Direcional: Pavio contra controlado (${Math.round(((isLong ? f.upperWickPct : f.lowerWickPct) || 0) * 100)}%).`,
      `3. Derivativos (OI × LSR): OI ${(isLong ? f.oiGreenBull : f.oiGreenBear) ? 'entrando (verde)' : 'neutro'} + LSR ${(isLong ? f.lsrGreenBull : f.lsrGreenBear) ? 'caindo/squeeze (verde)' : 'estável'}.`,
      `4. Ignição HFT (TPS): ${f.tpsNow || 0}/s (${(f.tpsJumpRatio || 1).toFixed(2)}x basal · Nível HFT ${f.trdLvl || 0}).`,
      `5. Agressão CVD (t-5..t0): Saldo CVD 4v em ${fmtSigned(f.cvdImb4Pct, 1, '%')} (${posCvdCnt}/${slice5.length} velas a favor · Taker ${(f.takerBuyPct || 50).toFixed(1)}%).`,
      `6. Força vs BTC & Espaço: ${isBtc ? `EXP ${fmtSigned(f.exp, 1)}` : `EXP_BTC ${fmtSigned(f.expBtc, 1)}${f.heldHigherLowVsBtc ? ' (HL vs BTC)' : ''}`} | RSI ${(f.rsi || 50).toFixed(0)} | Livre ${((isLong ? f.roomToResAtr : f.roomToSupAtr) || 2).toFixed(1)} ATR.`
    ];
  }

  function traceForensicPostEntryTrajectory(features, entryIdx, side = 'LONG', customPlan = null, forcedOutcome = null) {
    const f0 = features[entryIdx];
    const isLong = side !== 'SHORT';
    const entry = customPlan?.entry || f0.close;
    const minRisk = Math.max(f0.atr * 0.60, entry * 0.003);
    const defaultStop = isLong
      ? Math.min(f0.low, f0.decisionBoxLow || f0.low4 || f0.low) - f0.atr * 0.18
      : Math.max(f0.high, f0.decisionBoxHigh || f0.high4 || f0.high) + f0.atr * 0.18;
    const risk = Math.max(minRisk, Math.abs(entry - (customPlan?.stop || defaultStop)));
    const stop = customPlan?.stop || (isLong ? entry - risk : entry + risk);
    const liq1 = customPlan?.liq1 || (isLong ? entry + risk * 1.55 : entry - risk * 1.55);

    // Horizonte estendido para 180 velas para medir ondas inteiras de +40% a +50%+
    const horizon = Math.min(features.length - 1, entryIdx + 180);
    let maxFavPrice = entry, maxAdvPrice = entry, peakIdx = entryIdx;
    let barsToBe = null, hitStopBar = null, climaxExitBar = null;
    let peakTpsJump = f0.tpsJumpRatio || 1, positiveFlowBars = 0, inspectedBars = 0;

    for (let k = entryIdx + 1; k <= horizon; k++) {
      const fk = features[k];
      inspectedBars++;
      if ((fk.tpsJumpRatio || 1) > peakTpsJump) peakTpsJump = fk.tpsJumpRatio;

      if (isLong) {
        if (fk.cvdImb4Pct > 0 && fk.exp >= 0) positiveFlowBars++;
        if (barsToBe === null && hitStopBar === null && fk.low <= stop) {
          hitStopBar = k - entryIdx;
          if (fk.low < maxAdvPrice) maxAdvPrice = fk.low;
          break;
        }
        if (barsToBe === null && fk.low < maxAdvPrice) maxAdvPrice = fk.low;
        if (barsToBe === null && fk.high >= liq1) barsToBe = k - entryIdx;
        if (fk.high > maxFavPrice) { maxFavPrice = fk.high; peakIdx = k; }
        if (barsToBe !== null && ((fk.high - entry) / risk) >= 4.5 && fk.institutionalExhaustionTop && climaxExitBar === null) {
          climaxExitBar = k - entryIdx;
        }
      } else {
        if (fk.cvdImb4Pct < 0 && fk.exp <= 0) positiveFlowBars++;
        if (barsToBe === null && hitStopBar === null && fk.high >= stop) {
          hitStopBar = k - entryIdx;
          if (fk.high > maxAdvPrice) maxAdvPrice = fk.high;
          break;
        }
        if (barsToBe === null && fk.high > maxAdvPrice) maxAdvPrice = fk.high;
        if (barsToBe === null && fk.low <= liq1) barsToBe = k - entryIdx;
        if (fk.low < maxFavPrice) { maxFavPrice = fk.low; peakIdx = k; }
        if (barsToBe !== null && ((entry - fk.low) / risk) >= 4.5 && fk.institutionalExhaustionBot && climaxExitBar === null) {
          climaxExitBar = k - entryIdx;
        }
      }
    }

    const mfeAbs = Math.abs(maxFavPrice - entry);
    const maeAbs = Math.abs(entry - maxAdvPrice);
    const mfePct = Number(((mfeAbs / entry) * 100).toFixed(2));
    const maePct = Number(((maeAbs / entry) * 100).toFixed(2));
    const mfeR = Number((mfeAbs / risk).toFixed(2));
    const maeR = Number((maeAbs / risk).toFixed(2));
    const holdBars = Math.max(1, peakIdx - entryIdx);
    const flowSustainPct = inspectedBars > 0 ? Math.round((positiveFlowBars / inspectedBars) * 100) : 0;
    const outcome = forcedOutcome || (hitStopBar !== null ? 'LOSS' : (mfeR >= 1.55 ? 'WIN' : 'BE'));

    let exitReason = '';
    let whyOutcome = '';
    if (outcome === 'LOSS') {
      const fNext = features[Math.min(features.length - 1, entryIdx + 1)];
      const trapAbsorb = isLong ? ((f0.upperWickPct >= 0.35) || (fNext && fNext.cvdImb4Pct < 0)) : ((f0.lowerWickPct >= 0.35) || (fNext && fNext.cvdImb4Pct > 0));
      exitReason = trapAbsorb ? 'Falso Rompimento / Absorção Passiva Contra' : 'Perda de Suporte Estrutural antes de Liq 1';
      whyOutcome = `Stop em ${hitStopBar || 1} vela(s) (-${maePct}% / -${maeR}R) antes de Liq 1. ${trapAbsorb ? 'Sofreu absorção na parede oposta e CVD virou contra (Trap).' : 'Sem continuidade de OI/CVD fora da caixa.'}`;
    } else if (outcome === 'BE') {
      exitReason = 'Proteção Break-Even após Parcial Liq 1';
      whyOutcome = `Bateu Liq 1 em ${barsToBe || 1} vela(s), chegou a +${mfePct}% (+${mfeR}R) e protegeu no Break-Even.`;
    } else {
      exitReason = climaxExitBar
        ? `Saída de Clímax no Topo (+${mfePct}%)`
        : (mfePct >= 35 ? `Mega-Explosão 40-50%+ (+${mfePct}% / ${mfeR}R)` : `Expansão Pós-Caixa (+${mfePct}% / ${mfeR}R)`);
      whyOutcome = `Calor inicial de apenas -${maePct}% (-${maeR}R), travou BE em ${barsToBe ?? 1} vela(s) e surfou +${mfePct}% (+${mfeR}R) em ${holdBars} velas (TPS pico ${peakTpsJump.toFixed(1)}x · fluxo a favor em ${flowSustainPct}% da onda).`;
    }

    return {
      entryPrice: entry, stopPrice: stop, liq1Price: liq1,
      mfePct, mfeR, maePct, maeR, barsToBe, holdBars,
      peakTpsJump: Number(peakTpsJump.toFixed(2)), flowSustainPct, exitReason, whyOutcome, outcome
    };
  }

  function mineReverseMegaWaveRoots(features, tf = '15m') {
    if (!Array.isArray(features) || features.length < 30) return [];
    const symbol = normSym(features[0].symbol || 'BTCUSDT');
    const minWavePct = getMinMegaWavePctForTf(tf);
    const roots = [];
    let occupiedUntil = 8;

    for (let i = 10; i < features.length - 4; i++) {
      if (i < occupiedUntil) continue;
      const f = features[i];
      if (f.close < f.open || (f.distFromBaseAtr || 0) > 2.35) continue;

      const floor = Math.min(f.low, f.low4 || f.low) - f.atr * 0.35;
      let peakHigh = f.high, peakIdx = i, violated = false;
      const lookAhead = Math.min(features.length - 1, i + 160);

      for (let k = i + 1; k <= lookAhead; k++) {
        const fk = features[k];
        const curGain = ((peakHigh - f.close) / f.close) * 100;
        if (curGain < 3.0 && fk.close < floor) { violated = true; break; }
        if (fk.high > peakHigh) { peakHigh = fk.high; peakIdx = k; }
        if (curGain >= minWavePct && (peakHigh - fk.close) > (peakHigh - f.close) * 0.48) break;
      }
      if (violated) continue;
      const totalGain = ((peakHigh - f.close) / f.close) * 100;
      if (totalGain < minWavePct) continue;

      let rootIdx = i, bestLaunch = -999;
      for (let r = i; r <= Math.min(peakIdx - 1, i + 4); r++) {
        const fr = features[r];
        if (((peakHigh - fr.close) / fr.close) * 100 < minWavePct * 0.88 || fr.close < fr.open) continue;
        const sc = (fr.boxSweepReclaimUp ? 30 : 0) + (fr.rangeReleaseUp ? 25 : 0) + (fr.trueDisplacementUp ? 18 : 0) +
          Math.min(20, (fr.tpsJumpRatio || 1) * 8) + (fr.oiGreenBull ? 12 : 0) + (fr.lsrGreenBull ? 12 : 0) - (fr.distFromBaseAtr || 0) * 6;
        if (sc > bestLaunch) { bestLaunch = sc; rootIdx = r; }
      }

      const fRoot = features[rootIdx];
      const traj = traceForensicPostEntryTrajectory(features, rootIdx, 'LONG', null, 'WIN');
      const finalWavePct = Math.max(traj.mfePct, Number((((peakHigh - fRoot.close) / fRoot.close) * 100).toFixed(2)));
      const id = `${symbol}_${tf}_${fRoot.time}_LONG_MEGA_ROOT`;

      roots.push({
        id, symbol, tf: String(tf).toLowerCase(), time: fRoot.time, side: 'LONG',
        kind: 'MEGA_ROOT', outcome: 'WIN',
        isGold: Boolean(state.patternsMap.get(id)?.isGold || finalWavePct >= 35),
        setupTag: fRoot.boxSweepReclaimUp ? `💎 RAIZ SWEEP +${finalWavePct.toFixed(0)}%` : `💎 RAIZ +${finalWavePct.toFixed(0)}%`,
        strategyName: 'Engenharia Reversa de Mega-Onda (t0)',
        entryPrice: fRoot.close, stopPrice: traj.stopPrice, liq1Price: traj.liq1Price,
        netPct: Number((finalWavePct * 0.72 - 0.15).toFixed(2)),
        mfePct: finalWavePct, mfeR: traj.mfeR, maePct: traj.maePct, maeR: traj.maeR,
        barsToBe: traj.barsToBe, holdBars: Math.max(1, peakIdx - rootIdx),
        peakTpsJump: traj.peakTpsJump, flowSustainPct: traj.flowSustainPct,
        exitReason: traj.exitReason, whyEntered: buildSixEntryReasons(features, rootIdx, 'LONG'),
        whyOutcome: traj.whyOutcome, vec16: encodeFeatureToDna16(fRoot, 'LONG'), savedAt: Date.now()
      });

      occupiedUntil = Math.max(rootIdx + 6, Math.min(peakIdx, rootIdx + 22));
    }
    return roots;
  }

  function convertSignalsToForensicRecords(features, signals, tf = '15m', strategyName = 'Ignição & Surf') {
    if (!Array.isArray(features) || !Array.isArray(signals)) return [];
    const symbol = normSym(features[0]?.symbol || 'BTCUSDT');
    const idxMap = new Map();
    features.forEach((f, idx) => idxMap.set(f.time, idx));

    const out = [];
    for (const sig of signals) {
      if (!sig || sig.outcome === 'OPEN') continue;
      const idx = Number.isFinite(sig.idx) ? sig.idx : idxMap.get(sig.time);
      if (!Number.isFinite(idx) || !features[idx]) continue;
      const f0 = features[idx];
      const side = sig.side || 'LONG';
      const id = `${symbol}_${tf}_${f0.time}_${side}_TRADE`;
      const traj = traceForensicPostEntryTrajectory(features, idx, side, { entry: sig.entry, stop: sig.stop, liq1: sig.liq1 }, sig.outcome);

      out.push({
        id, symbol, tf: String(tf).toLowerCase(), time: f0.time, side,
        kind: sig.outcome === 'LOSS' ? 'TRAP_STOP' : 'STRATEGY_TRADE',
        outcome: sig.outcome,
        isGold: Boolean(state.patternsMap.get(id)?.isGold || (sig.outcome === 'WIN' && traj.mfePct >= 30)),
        setupTag: sig.setupTag || 'IGN', strategyName,
        entryPrice: sig.entry || f0.close, stopPrice: sig.stop || traj.stopPrice, liq1Price: sig.liq1 || traj.liq1Price,
        netPct: Number.isFinite(sig.resultPct) ? sig.resultPct : (sig.outcome === 'WIN' ? traj.mfePct * 0.6 : -traj.maePct),
        mfePct: traj.mfePct, mfeR: traj.mfeR, maePct: traj.maePct, maeR: traj.maeR,
        barsToBe: traj.barsToBe, holdBars: traj.holdBars, peakTpsJump: traj.peakTpsJump,
        flowSustainPct: traj.flowSustainPct, exitReason: traj.exitReason,
        whyEntered: buildSixEntryReasons(features, idx, side), whyOutcome: traj.whyOutcome,
        vec16: encodeFeatureToDna16(f0, side), savedAt: Date.now()
      });
    }
    return out;
  }

  /* =========================================================================
   * 5. PILAR C — WEIGHTED k-NN + INJEÇÃO DIRETA NO MOTOR DE IA & BACKTEST
   * ========================================================================= */
  function evaluateFeatureAgainstVault(feature, side = 'LONG', excludeSymbol = '', excludeTimeSec = 0) {
    if (!feature) return { verdict: 'NEUTRAL', scoreDelta: 0, maxSimilarityPct: 0, weightedWinRatePct: 0, twins: [], summaryLine: 'Sem dados.' };
    const queryVec = encodeFeatureToDna16(feature, side);
    const candidates = [];

    state.patternsMap.forEach((rec) => {
      if (rec.side !== side) return;
      if (excludeSymbol && rec.symbol === excludeSymbol && Math.abs((rec.time || 0) - excludeTimeSec) <= 14400) return;
      const sim = computeWeightedSimilarityPct(queryVec, rec.vec16);
      if (sim >= 55) candidates.push({ rec, sim });
    });

    if (candidates.length < 3) {
      return {
        verdict: 'BUILDING_SAMPLE', scoreDelta: 0, maxSimilarityPct: candidates[0]?.sim || 0,
        weightedWinRatePct: 0, queryVec,
        twins: candidates.slice(0, 3).map((c) => ({ id: c.rec.id, symbol: c.rec.symbol, tf: c.rec.tf, similarityPct: c.sim, isGold: c.rec.isGold, outcome: c.rec.outcome, mfePct: c.rec.mfePct, netPct: c.rec.netPct })),
        summaryLine: `Banco Neural acumulando amostras (${state.patternsMap.size} padrões).`
      };
    }

    candidates.sort((a, b) => (b.sim + (b.rec.isGold ? 2.5 : 0)) - (a.sim + (a.rec.isGold ? 2.5 : 0)));
    const topK = candidates.slice(0, KNN_K);
    let winWeight = 0, lossWeight = 0, megaGoldHits = 0, highSimTrapHits = 0, sumWave = 0, winCnt = 0;

    for (const item of topK) {
      const r = item.rec;
      const mult = r.isGold ? ((r.mfePct || 0) >= 35 ? 2.6 : 2.0) : 1.0;
      const baseW = Math.pow(item.sim / 100, 3) * mult;
      if (r.outcome === 'WIN' || r.kind === 'MEGA_ROOT') {
        winWeight += baseW;
        sumWave += (r.mfePct || r.netPct || 0);
        winCnt++;
        if (item.sim >= SIMILARITY_THRESHOLD_PCT && (r.kind === 'MEGA_ROOT' || r.isGold || (r.mfePct || 0) >= 18)) megaGoldHits++;
      } else if (r.outcome === 'LOSS') {
        lossWeight += baseW;
        if (item.sim >= SIMILARITY_THRESHOLD_PCT) highSimTrapHits++;
      } else {
        winWeight += baseW * 0.35;
      }
    }

    const weightedWinRatePct = Math.round((winWeight / Math.max(1e-9, winWeight + lossWeight)) * 100);
    const maxSim = topK[0].sim;
    const meanWavePct = winCnt > 0 ? Number((sumWave / winCnt).toFixed(1)) : 0;
    const twins = topK.slice(0, 4).map((c) => ({
      id: c.rec.id, symbol: c.rec.symbol, tf: c.rec.tf, similarityPct: c.sim,
      isGold: Boolean(c.rec.isGold), outcome: c.rec.outcome, mfePct: c.rec.mfePct, netPct: c.rec.netPct
    }));

    if (maxSim >= SIMILARITY_THRESHOLD_PCT && highSimTrapHits >= 2 && (100 - weightedWinRatePct) >= 58) {
      const topTrap = topK.find((x) => x.rec.outcome === 'LOSS') || topK[0];
      return {
        verdict: 'TRAP_VETO', scoreDelta: -18, maxSimilarityPct: maxSim, weightedWinRatePct, meanWavePct, queryVec, twins,
        summaryLine: `⛔ VETO MEMÓRIA: ${maxSim}% idêntico a ${highSimTrapHits} Traps que deram Stop (${topTrap.rec.symbol} ${topTrap.rec.tf.toUpperCase()}).`
      };
    }

    if (maxSim >= SIMILARITY_THRESHOLD_PCT && weightedWinRatePct >= 66 && (megaGoldHits >= 1 || weightedWinRatePct >= 76)) {
      const bestTwin = topK.find((x) => x.rec.outcome === 'WIN' || x.rec.kind === 'MEGA_ROOT') || topK[0];
      const boostPts = Math.min(14, Math.round(6 + (maxSim - 80) * 0.4 + (bestTwin.rec.isGold ? 3 : 0)));
      return {
        verdict: 'GOLD_BOOST', scoreDelta: boostPts, maxSimilarityPct: maxSim, weightedWinRatePct, meanWavePct, queryVec, twins,
        summaryLine: `🧠 BOOST OURO (+${boostPts}pts): ${maxSim}% idêntico à raiz de +${(bestTwin.rec.mfePct || 0).toFixed(1)}% em ${bestTwin.rec.symbol} (${bestTwin.rec.tf.toUpperCase()}) · Win: ${weightedWinRatePct}%.`
      };
    }

    return {
      verdict: 'NEUTRAL_MATCH',
      scoreDelta: weightedWinRatePct >= 62 ? 3 : (weightedWinRatePct <= 40 ? -6 : 0),
      maxSimilarityPct: maxSim, weightedWinRatePct, meanWavePct, queryVec, twins,
      summaryLine: `🧬 Memória 16D: ${maxSim}% similar (${weightedWinRatePct}% acerto · onda média +${meanWavePct}%).`
    };
  }

  /**
   * Conecta o Banco Neural 16D diretamente ao EncryptosBacktestEngine (Melhora Ler com IA, Lote e Robô!)
   */
  function hookBacktestEngineWithNeural16D() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__neural16DHooked) return;
    eng.__neural16DHooked = true;

    const origCatalog = eng.getBaseRulesCatalog.bind(eng);
    eng.getBaseRulesCatalog = function (symbol) {
      const cat = origCatalog(symbol);
      const isBtc = normSym(symbol) === 'BTCUSDT';
      const neuralRule = {
        id: 'NEURAL_16D_MEGA_40_50',
        name: `🧬 IA Neural 16D — Caçador Mega-Ondas 40–50% (${state.patternsMap.size} casos)`,
        isLongOnly: true,
        tags: ['k-NN 16D ≥ 80%', 'Escudo Anti-Trap', 'Raiz Compressão + Squeeze'],
        check: (f) => {
          if (!f.noBullRejectWick || !f.btcRegimeOkBull || !f.fundingSafeBull || f.close <= f.open) return null;
          if ((f.distFromBaseAtr || 0) > 2.45 || (f.rsi || 50) > 72) return null;
          const core = (f.oiGreenBull || f.lsrGreenBull) && f.hftIgnited && f.exp > 0 && (isBtc || f.expBtc > 0);
          if (!core) return null;
          if (state.patternsMap.size >= 5) {
            const ev = evaluateFeatureAgainstVault(f, 'LONG', f.symbol, f.time);
            if (ev.verdict === 'TRAP_VETO') return null;
            if (ev.verdict === 'GOLD_BOOST' || (ev.maxSimilarityPct >= 79 && ev.weightedWinRatePct >= 64)) return 'LONG';
          }
          return ((f.boxSweepReclaimUp || f.rangeReleaseUp) && f.flowPersistenceBull) ? 'LONG' : null;
        }
      };
      cat.longRules.unshift(neuralRule);
      cat.all.unshift(neuralRule);
      return cat;
    };

    const origEvalLive = eng.evaluateLiveStatus.bind(eng);
    eng.evaluateLiveStatus = function (stratResult, features, ctx = {}) {
      const res = origEvalLive(stratResult, features, ctx);
      const f = Array.isArray(features) ? features[features.length - 1] : null;
      if (!res || !f || state.patternsMap.size < 3) return res;

      const kn = evaluateFeatureAgainstVault(f, 'LONG', f.symbol, f.time);
      res.neural16D = kn;
      res.scoreLong = Math.max(0, Math.min(100, Math.round((res.scoreLong || 0) + (kn.scoreDelta || 0))));
      if (kn.verdict === 'TRAP_VETO') {
        res.directTrigger = false;
        res.isAPlus = false;
        if (res.livePlan && !res.tacticalPlan) res.tacticalPlan = res.livePlan;
        res.livePlan = null;
      } else if (kn.verdict === 'GOLD_BOOST' && res.scoreLong >= 76) {
        res.isAPlus = true;
      }
      if (Array.isArray(res.reasons) && kn.summaryLine) {
        res.reasons.unshift(kn.summaryLine);
      }
      return res;
    };
  }

  /* =========================================================================
   * 6. AUTÓPSIA FORENSE NO HOVER (MOUSE OU DEDO) + SALVAR DIRETO NO ML
   * ========================================================================= */
  function buildLiveChartContext() {
    const { symbol, tf } = readDomSymbolAndTf();
    const bridgeSnap = typeof window !== 'undefined' ? window.__EQ_CHART_BRIDGE__?.getState?.() : null;
    const candles = (Array.isArray(state.liveCandles) && state.liveCandles.length)
      ? state.liveCandles
      : (bridgeSnap?.candles || []);

    return {
      symbol,
      tf,
      candles,
      btcCandles: bridgeSnap?.btcCandles?.length ? bridgeSnap.btcCandles : (state.feedCache.btcByTf[tf] || []),
      oiPoints: bridgeSnap?.oiPoints?.length ? bridgeSnap.oiPoints : (state.feedCache.oiBySym[symbol] || []),
      lsrPoints: bridgeSnap?.lsrPoints?.length ? bridgeSnap.lsrPoints : (state.feedCache.lsrBySym[symbol] || []),
      fundingRate: bridgeSnap?.fundingRate ?? state.feedCache.fundingBySym[symbol] ?? null,
      eassetsCoin: bridgeSnap?.eassetsCoin || root.EncryptosCloudSync?.getCoinSnapshot?.(symbol) || null,
      timelineRows: bridgeSnap?.timelineRows?.length ? bridgeSnap.timelineRows : (root.EncryptosCloudSync?.getCoinTimeline?.(symbol) || [])
    };
  }

  async function recomputeLiveChartForensics() {
    const eng = root.EncryptosBacktestEngine;
    const ctx = buildLiveChartContext();
    if (!eng || !Array.isArray(ctx.candles) || ctx.candles.length < 35) return;

    const features = eng.buildFeatureMatrix(ctx);
    if (!Array.isArray(features) || !features.length) return;

    state.activeCoinSym = ctx.symbol;
    state.activeCoinTf = ctx.tf;
    state.featuresArray = features;
    state.featuresByTime.clear();
    state.idxByTime.clear();
    features.forEach((f, idx) => {
      if (f && Number.isFinite(f.time)) {
        state.featuresByTime.set(f.time, f);
        state.idxByTime.set(f.time, idx);
      }
    });

    const megaRoots = mineReverseMegaWaveRoots(features, ctx.tf);
    state.lastChartRoots = megaRoots;
    if (megaRoots.length) {
      await savePatternsBatchToIdb(megaRoots);
    }

    const lastFeat = features[features.length - 1];
    const evalRes = evaluateFeatureAgainstVault(lastFeat, 'LONG', ctx.symbol, lastFeat.time);
    state.lastChartEval = {
      symbol: ctx.symbol,
      tf: ctx.tf,
      newlyAdded: megaRoots.length,
      rootsCount: megaRoots.length,
      tradesCount: state.lastChartTradeCases.length,
      evalRes
    };

    refreshChartRootMarkers();
    renderSidebarNeuralCard();
  }

  function findNearestCandleTime(rawTime) {
    if (!Number.isFinite(rawTime)) return null;
    if (state.featuresByTime.has(rawTime)) return rawTime;
    const tfSec = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[state.activeCoinTf] || 900;
    let bestT = null, minDiff = tfSec * 1.5;
    state.featuresByTime.forEach((_f, t) => {
      const d = Math.abs(t - rawTime);
      if (d <= minDiff) { minDiff = d; bestT = t; }
    });
    return bestT;
  }

  function buildAdHocForensicRecord(time, forceType = null) {
    const idx = state.idxByTime.get(time);
    if (!Number.isFinite(idx) || !state.featuresArray[idx]) return null;
    const f0 = state.featuresArray[idx];
    const sym = state.activeCoinSym || normSym(f0.symbol);
    const tf = state.activeCoinTf || '15m';
    const mkTxt = state.signalTextByTime.get(time) || '';
    const side = /SHORT|FLUSH|▼|UTAD|SOW/i.test(mkTxt) ? 'SHORT' : 'LONG';

    const forcedOutcome = forceType === 'LOSS' ? 'LOSS' : (forceType === 'GOLD' ? 'WIN' : null);
    const traj = traceForensicPostEntryTrajectory(state.featuresArray, idx, side, null, forcedOutcome);
    const existingRoot = state.lastChartRoots.find((r) => r.time === time);
    if (existingRoot && !forceType) return existingRoot;

    const id = existingRoot?.id || `${sym}_${tf}_${time}_${side}_FORENSIC`;
    const isMega = traj.mfePct >= getMinMegaWavePctForTf(tf);

    return {
      id,
      symbol: sym,
      tf,
      time,
      side,
      kind: forceType === 'LOSS' ? 'TRAP_STOP' : (isMega ? 'MEGA_ROOT' : 'STRATEGY_TRADE'),
      outcome: traj.outcome,
      isGold: forceType === 'GOLD' ? true : Boolean(state.patternsMap.get(id)?.isGold || traj.mfePct >= 35),
      manualTag: Boolean(forceType),
      setupTag: mkTxt || (f0.boxSweepReclaimUp ? 'SWEEP+RECLAIM' : f0.rangeReleaseUp ? 'SAÍDA CAIXA' : 'VELA FORENSE'),
      strategyName: forceType === 'GOLD' ? 'Autópsia Manual Ouro (ML)' : (forceType === 'LOSS' ? 'Trap Marcado pelo Usuário' : 'Autópsia Forense Instantânea'),
      entryPrice: f0.close,
      stopPrice: traj.stopPrice,
      liq1Price: traj.liq1Price,
      netPct: Number((traj.outcome === 'LOSS' ? -traj.maePct - 0.15 : traj.mfePct * 0.68 - 0.15).toFixed(2)),
      mfePct: traj.mfePct,
      mfeR: traj.mfeR,
      maePct: traj.maePct,
      maeR: traj.maeR,
      barsToBe: traj.barsToBe,
      holdBars: traj.holdBars,
      peakTpsJump: traj.peakTpsJump,
      flowSustainPct: traj.flowSustainPct,
      exitReason: traj.exitReason,
      whyEntered: buildSixEntryReasons(state.featuresArray, idx, side),
      whyOutcome: traj.whyOutcome,
      vec16: encodeFeatureToDna16(f0, side),
      savedAt: Date.now()
    };
  }

  async function saveHoveredCandleToVault(time, mode = 'GOLD') {
    const rec = buildAdHocForensicRecord(time, mode);
    if (!rec) return;
    await savePatternsBatchToIdb([rec]);
    pushHighValuePatternsToCloud([rec]).catch(() => {});

    if (mode === 'GOLD' && !state.lastChartRoots.some((r) => r.time === time)) {
      state.lastChartRoots.push(rec);
    }
    const lastFeat = state.featuresArray[state.featuresArray.length - 1];
    if (lastFeat && state.lastChartEval) {
      state.lastChartEval.evalRes = evaluateFeatureAgainstVault(lastFeat, 'LONG', rec.symbol, lastFeat.time);
    }
    refreshChartRootMarkers();
    renderSidebarNeuralCard();
    renderHoverAutopsyHud(time, true);

    showVaultToast(
      mode === 'GOLD'
        ? `⭐ Vela salva como Padrão Ouro 16D (+${rec.mfePct}%)! Toque em "🤖 Ler com IA" p/ recalcular.`
        : `🚫 Vela salva no Escudo Anti-Trap! A IA agora veta entradas ≥82% parecidas.`,
      'ok'
    );
  }

  function renderHoverAutopsyHud(rawTime, isPinned = false) {
    const hud = document.getElementById('eq-neural-hover-hud');
    if (!hud || state.hoverMode === 'OFF') return;

    const time = findNearestCandleTime(rawTime);
    if (!time) return;
    const f = state.featuresByTime.get(time);
    const idx = state.idxByTime.get(time);
    if (!f || !Number.isFinite(idx)) return;

    const mkTxt = state.signalTextByTime.get(time) || '';
    const rootRec = state.lastChartRoots.find((r) => r.time === time);
    const isSpecialCandle = Boolean(mkTxt || rootRec);

    // No modo SIGNALS, só abre automaticamente nos candles de trade/ignição/raiz (ou se clicado!)
    if (state.hoverMode === 'SIGNALS' && !isSpecialCandle && !isPinned) return;

    if (state.hudHideTimer) { clearTimeout(state.hudHideTimer); state.hudHideTimer = null; }

    const rec = rootRec || buildAdHocForensicRecord(time, null);
    if (!rec) return;
    const kn = evaluateFeatureAgainstVault(f, rec.side, rec.symbol, time);
    const savedInVault = state.patternsMap.get(rec.id);
    const dt = new Date(time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

    const phaseTxt = f.boxSweepReclaimUp
      ? '🧲 SWEEP + RECLAIM'
      : f.rangeReleaseUp
        ? '📦➔🚀 SAÍDA DECISÃO'
        : f.inDecisionZone
          ? '📦 MEIO DA CAIXA'
          : (f.freshBullStart ? '🚀 IGNIÇÃO BASE' : '🕯️ VELA');

    hud.classList.remove('hidden');
    hud.innerHTML = `
      <div class="flex items-center justify-between gap-2 border-b border-[#202938] pb-1.5">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="text-[10px] font-extrabold ${rec.mfePct >= 30 ? 'text-[#f5b700]' : 'text-[#00d992]'}">
              🔬 AUTÓPSIA FORENSE ${isPinned ? '📌' : ''}
            </span>
            ${savedInVault?.isGold ? '<span class="text-[9.5px] text-[#fde047] font-bold">⭐OURO</span>' : ''}
          </div>
          <div class="text-[9.5px] text-[#7c8b9e] truncate">${rec.symbol} • ${rec.tf.toUpperCase()} • ${dt} • $${fmtPrice(f.close)}</div>
        </div>
        <button type="button" id="eq-nhud-close" class="px-1.5 py-0.5 rounded bg-[#171e28] text-[#7c8b9e] hover:text-white text-[10px]">✕</button>
      </div>

      <!-- Resultado Pós-Candle (Onda Surfada MFE vs Calor MAE) -->
      <div class="grid grid-cols-3 gap-1 bg-[#090c10] rounded-xl p-1.5 border border-[#202938] text-center text-[9.5px]">
        <div>
          <span class="text-[#7c8b9e] block">Onda Pós (MFE)</span>
          <strong class="${rec.mfePct >= 30 ? 'text-[#f5b700]' : 'text-[#00d992]'} text-[11px]">+${rec.mfePct}%</strong>
          <span class="text-[#7c8b9e] block">${rec.mfeR}R (${rec.holdBars}v)</span>
        </div>
        <div>
          <span class="text-[#7c8b9e] block">Calor (MAE)</span>
          <strong class="text-[#ff4d6d] text-[11px]">-${rec.maePct}%</strong>
          <span class="text-[#7c8b9e] block">BE: ${rec.barsToBe !== null ? `${rec.barsToBe}v` : '--'}</span>
        </div>
        <div>
          <span class="text-[#7c8b9e] block">Match 16D</span>
          <strong class="${kn.verdict === 'TRAP_VETO' ? 'text-[#ff4d6d]' : 'text-[#38bdf8]'} text-[11px]">${kn.maxSimilarityPct}%</strong>
          <span class="text-[#7c8b9e] block">Win ${kn.weightedWinRatePct}%</span>
        </div>
      </div>

      <!-- Todos os Indicadores do Candle no Exato Instante -->
      <div class="space-y-0.5 text-[10px] text-[#edf2f7]">
        <div class="flex justify-between"><span>Setup: <strong class="text-[#38bdf8]">${phaseTxt}</strong></span><span>4 Pilares: <strong class="text-[#00d992]">${f.ignitionScoreLong}/100</strong></span></div>
        <div class="flex justify-between"><span>Caixa: <strong class="text-[#f5b700]">R${Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0)} (${f.coilDurationBars || 0}v)</strong></span><span>Dist Base: <strong>${(f.distFromBaseAtr || 0).toFixed(1)} ATR</strong></span></div>
        <div class="flex justify-between"><span>Fluxo: <strong class="${f.oiGreenBull ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${f.oiGreenBull ? 'OI↑' : 'OI↓'}</strong> · <strong class="${f.lsrGreenBull ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${f.lsrGreenBull ? 'LSR↓' : 'LSR↑'}</strong></span><span>RSI: <strong class="${f.rsi > 73 ? 'text-[#ff4d6d]' : 'text-white'}">${(f.rsi || 50).toFixed(1)}</strong></span></div>
        <div class="flex justify-between"><span>HFT TPS: <strong class="text-[#38bdf8]">${f.tpsNow || 0}/s (${(f.tpsJumpRatio || 1).toFixed(1)}x · L${f.trdLvl || 0})</strong></span><span>CVD 4v: <strong class="${(f.cvdImb4Pct || 0) >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${fmtSigned(f.cvdImb4Pct, 1, '%')}</strong></span></div>
        <div class="flex justify-between"><span>EXP USD / BTC: <strong>${fmtSigned(f.exp, 1)}</strong> / <strong class="${(f.expBtc || 0) >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${fmtSigned(f.expBtc, 1)}</strong></span><span>Pavio Sup: <strong>${Math.round((f.upperWickPct || 0) * 100)}%</strong></span></div>
        ${mkTxt ? `<div class="text-[9.5px] text-[#e9d5ff] truncate pt-0.5">Sinal: ${escapeHtml(mkTxt)}</div>` : ''}
      </div>

      <!-- Botões Diretos p/ Machine Learning 16D & Dossiê Completo -->
      <div class="flex items-center gap-1 pt-1">
        <button type="button" id="eq-nhud-gold" class="flex-1 py-1.5 px-2 rounded-lg bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[10px]">
          ⭐ Salvar Gain ML
        </button>
        <button type="button" id="eq-nhud-trap" title="Marcar falso sinal no Escudo Anti-Trap" class="py-1.5 px-2 rounded-lg bg-[#ff4d6d]/20 border border-[#ff4d6d]/45 text-[#ff4d6d] font-bold text-[10px]">
          🚫 Trap
        </button>
        <button type="button" id="eq-nhud-dossier" title="Abrir Dossiê Forense 16D Completo" class="py-1.5 px-2 rounded-lg bg-[#c084fc]/20 border border-[#c084fc]/45 text-[#e9d5ff] font-bold text-[10px]">
          📋 16D
        </button>
      </div>
    `;

    document.getElementById('eq-nhud-close').onclick = () => {
      state.pinnedTime = null;
      hud.classList.add('hidden');
    };
    document.getElementById('eq-nhud-gold').onclick = () => saveHoveredCandleToVault(time, 'GOLD');
    document.getElementById('eq-nhud-trap').onclick = () => saveHoveredCandleToVault(time, 'LOSS');
    document.getElementById('eq-nhud-dossier').onclick = async () => {
      await savePatternsBatchToIdb([rec]);
      openForensicDossierModal(state.patternsMap.get(rec.id) || rec);
    };
  }

  /* =========================================================================
   * 7. DESCOBRIDOR DO MELHOR TIMEFRAME & ESTRATÉGIA 40–50% POR MOEDA
   * ========================================================================= */
  async function openBestTfAndStrategyModal() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng) {
      showVaultToast('Motor js/backtest-engine.js indisponível.', 'err');
      return;
    }
    const { symbol } = readDomSymbolAndTf();

    let modal = document.getElementById('eq-best-tf-neural-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-best-tf-neural-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,0.85);backdrop-filter:blur(7px);display:flex;align-items:center;justify-content:center;padding:12px;';
      modal.className = 'font-mono';
      document.body.appendChild(modal);
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    }
    modal.style.display = 'flex';
    modal.innerHTML = `<div class="w-full max-w-xl bg-[#11161d] border border-[#00d992]/50 rounded-2xl p-4 text-xs text-[#edf2f7]">⏳ Testando <strong>${symbol}</strong> em <strong>1m × 5m × 15m × 1H × 4H</strong> (extraindo Raízes de Mega-Ondas 40-50% p/ o Banco 16D + Teste Cego 30% OOS)...</div>`;

    const tfs = ['1m', '5m', '15m', '1h', '4h'];
    const pMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h' };
    const fJson = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch (_) { return null; } };
    const mapK = (k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[7] || (+k[5] * +k[4]), trades: +k[8] || 0, takerBuyVol: +k[10] || (+k[7] * 0.5) });

    let totalHarvestedRoots = 0;
    const allNewRecords = [];

    const results = (await Promise.all(tfs.map(async (tf) => {
      let [kl, btc, oi, lsr] = await Promise.all([
        fJson(`https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=${tf}&limit=500`),
        symbol === 'BTCUSDT' ? Promise.resolve(null) : fJson(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=500`),
        fJson(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=${pMap[tf]}&limit=200`),
        fJson(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${symbol}&period=${pMap[tf]}&limit=200`)
      ]);
      if (!Array.isArray(kl) || kl.length < 45) {
        kl = await fJson(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${tf}&limit=500`);
      }
      if (!Array.isArray(kl) || kl.length < 45) return null;

      const candles = kl.map(mapK);
      const opt = eng.runFullOptimization({
        symbol, tf, mode: 'IGNITION_LONG', candles,
        btcCandles: symbol === 'BTCUSDT' ? candles : (Array.isArray(btc) ? btc.map(mapK) : []),
        oiPoints: Array.isArray(oi) ? oi.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })) : [],
        lsrPoints: Array.isArray(lsr) ? lsr.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.longShortRatio) })) : []
      });
      if (!opt?.ok || !opt.best) return null;

      // Minera automaticamente todas as raízes explosivas desse TF para o Banco 16D!
      const roots = mineReverseMegaWaveRoots(opt.features, tf);
      totalHarvestedRoots += roots.length;
      allNewRecords.push(...roots);

      const st = opt.best.stats;
      const atrPct = opt.features.slice(-80).reduce((s, x) => s + ((x.atr / x.close) * 100), 0) / 80;
      const feeVeto = (tf === '1m' && atrPct < 0.40);
      const feePen = feeVeto ? -42 : ((st.expectancyPct || 0) < 0.30 ? -18 : 0);
      const megaWaveBonus = Math.min(28, (st.maxWavePct || 0) * 0.70);
      const score = Number((
        st.oosNetPct * 2.25 +
        st.netReturnPct * 0.80 +
        (st.expectancyPct || 0) * 13 +
        megaWaveBonus -
        st.maxDrawdownPct * 1.35 +
        feePen
      ).toFixed(1));

      return {
        tf,
        bestRes: opt.best,
        stratName: opt.best.strategy.name,
        stopLabel: opt.best.strategy.stopLabel,
        st,
        atrPct: Number(atrPct.toFixed(2)),
        rootsCnt: roots.length,
        maxRootPct: roots.length ? Math.max(...roots.map((r) => r.mfePct)) : st.maxWavePct,
        feeVeto,
        score
      };
    }))).filter(Boolean).sort((a, b) => b.score - a.score);

    if (allNewRecords.length) {
      await savePatternsBatchToIdb(allNewRecords);
      pushHighValuePatternsToCloud(allNewRecords).catch(() => {});
      renderSidebarNeuralCard();
    }

    const winner = results[0];
    if (winner && typeof localStorage !== 'undefined') {
      try {
        const reg = JSON.parse(localStorage.getItem(ADAPTIVE_TF_KEY) || '{"version":"1.0.0","profiles":{}}');
        reg.profiles = reg.profiles || {};
        reg.profiles[symbol] = {
          symbol,
          status: winner.st.oosNetPct >= 0 ? 'APPROVED_A_PLUS' : 'QUARANTINE',
          bestTf: winner.tf,
          strategyId: winner.bestRes.id,
          rawStrategyId: winner.bestRes.id,
          strategyName: winner.stratName,
          confidence: Math.max(55, Math.min(98, Math.round(62 + winner.st.oosNetPct * 1.8))),
          stats: winner.st,
          learnedAt: Date.now()
        };
        localStorage.setItem(ADAPTIVE_TF_KEY, JSON.stringify(reg));
      } catch (_) {}
    }

    modal.innerHTML = `
      <div class="w-full max-w-2xl max-h-[88dvh] bg-[#11161d] border border-[#00d992]/60 rounded-2xl p-4 flex flex-col gap-3 shadow-2xl text-xs text-[#edf2f7]">
        <div class="flex items-center justify-between border-b border-[#202938] pb-2.5">
          <div>
            <h3 class="text-sm font-extrabold text-[#00d992]">🏆 Melhor Timeframe &amp; Estratégia — ${symbol}</h3>
            <p class="text-[10.5px] text-[#7c8b9e]">
              Ranqueado por Teste Cego (30% OOS) + Maior Onda Surfada pós-0,15% · <strong class="text-[#e9d5ff]">+${totalHarvestedRoots} raízes salvas no ML 16D!</strong>
            </p>
          </div>
          <button type="button" id="eq-btf-close" class="w-8 h-8 rounded-xl bg-[#171e28] text-white font-bold">✕</button>
        </div>

        <div class="flex-1 overflow-y-auto clean-scroll space-y-2">
          ${results.map((r, i) => `
            <div class="bg-[#090c10] border ${i === 0 ? 'border-[#00d992]' : 'border-[#202938]'} rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="px-2 py-0.5 rounded font-extrabold text-[10px] ${i === 0 ? 'bg-[#00d992] text-[#090c10]' : 'bg-[#171e28] text-[#38bdf8]'}">
                    ${i === 0 ? '🏆 CAMPEÃO ' : ''}${r.tf.toUpperCase()}
                  </span>
                  <strong class="text-white truncate">${escapeHtml(r.stratName)}</strong>
                  ${r.feeVeto ? '<span class="px-1.5 py-0.5 rounded bg-[#ff4d6d]/20 text-[#ff4d6d] text-[9.5px]">ATR Curto vs Taxa</span>' : ''}
                </div>
                <div class="text-[10.5px] text-[#7c8b9e]">
                  Win: <strong class="text-white">${r.st.winRate}%</strong> (${r.st.wins}W/${r.st.losses}L) ·
                  Líq: <strong class="${r.st.netReturnPct >= 0 ? 'text-[#00d992]' : 'text-[#ff4d6d]'}">${fmtSigned(r.st.netReturnPct, 1, '%')}</strong> ·
                  OOS 30%: <strong class="${r.st.oosNetPct >= 0 ? 'text-[#38bdf8]' : 'text-[#ff4d6d]'}">${fmtSigned(r.st.oosNetPct, 1, '%')}</strong> ·
                  Maior Onda: <strong class="text-[#f5b700]">+${r.maxRootPct.toFixed(1)}%</strong> (${r.rootsCnt} raízes)
                </div>
              </div>
              <button type="button" data-pick-tf="${r.tf}" class="px-3 py-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[10.5px] shrink-0">
                ⚡ Abrir ${r.tf.toUpperCase()} + IA
              </button>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    document.getElementById('eq-btf-close').onclick = () => { modal.style.display = 'none'; };
    modal.querySelectorAll('[data-pick-tf]').forEach((b) => {
      b.onclick = () => {
        const targetTf = b.getAttribute('data-pick-tf');
        modal.style.display = 'none';
        const tfBtn = document.querySelector(`#tf-bar button[data-tf="${targetTf}"]`);
        if (tfBtn) tfBtn.click();
        setTimeout(() => document.getElementById('btn-run-ai')?.click(), 1250);
      };
    });
  }

  /* =========================================================================
   * 8. INGESTÃO COMPLETA, DOSSIÊ 4 BLOCOS, EXPLORADOR & SIDEBAR CARD
   * ========================================================================= */
  async function ingestChartAndEvaluate(ctx = {}) {
    const eng = root.EncryptosBacktestEngine;
    const baseCtx = (Array.isArray(ctx.candles) && ctx.candles.length) ? ctx : buildLiveChartContext();
    const symbol = normSym(baseCtx.symbol || 'BTCUSDT');
    const tf = String(baseCtx.tf || '15m').toLowerCase();
    if (!eng || !Array.isArray(baseCtx.candles) || baseCtx.candles.length < 35) return null;

    const opt = eng.runFullOptimization({
      symbol, tf, mode: baseCtx.mode || 'IGNITION_LONG',
      candles: baseCtx.candles, btcCandles: baseCtx.btcCandles || [],
      oiPoints: baseCtx.oiPoints || [], lsrPoints: baseCtx.lsrPoints || [],
      fundingRate: baseCtx.fundingRate ?? null, timelineRows: baseCtx.timelineRows || [],
      eassetsSnapshot: baseCtx.eassetsCoin || baseCtx.eassetsSnapshot || null,
      respectPanelMaster: true
    });
    if (!opt?.ok || !Array.isArray(opt.features)) return null;

    const features = opt.features;
    state.activeCoinSym = symbol;
    state.activeCoinTf = tf;
    state.featuresArray = features;
    state.featuresByTime.clear();
    state.idxByTime.clear();
    features.forEach((f, idx) => { state.featuresByTime.set(f.time, f); state.idxByTime.set(f.time, idx); });

    const megaRoots = mineReverseMegaWaveRoots(features, tf);
    const tradeRecords = opt.best?.signals ? convertSignalsToForensicRecords(features, opt.best.signals, tf, opt.best.strategy?.name) : [];
    const batch = [...megaRoots, ...tradeRecords];
    const newlyAdded = await savePatternsBatchToIdb(batch);
    if (batch.length) pushHighValuePatternsToCloud(batch).catch(() => {});

    const lastFeat = features[features.length - 1];
    const evalRes = evaluateFeatureAgainstVault(lastFeat, 'LONG', symbol, lastFeat.time);

    state.lastChartRoots = megaRoots;
    state.lastChartTradeCases = tradeRecords;
    state.lastChartEval = { symbol, tf, newlyAdded, rootsCount: megaRoots.length, tradesCount: tradeRecords.length, evalRes };

    refreshChartRootMarkers();
    renderSidebarNeuralCard();
    return state.lastChartEval;
  }

  async function toggleGoldPattern(patternId) {
    const rec = state.patternsMap.get(patternId);
    if (!rec) return null;
    rec.isGold = !rec.isGold;
    rec.savedAt = Date.now();
    await savePatternsBatchToIdb([rec]);
    pushHighValuePatternsToCloud([rec]).catch(() => {});
    refreshChartRootMarkers();
    renderSidebarNeuralCard();
    return rec.isGold;
  }

  function getVaultStats() {
    let total = 0, megaRoots = 0, goldCount = 0, wins = 0, traps = 0;
    const coinsSet = new Set();
    state.patternsMap.forEach((p) => {
      total++;
      if (p.symbol) coinsSet.add(p.symbol);
      if (p.kind === 'MEGA_ROOT') megaRoots++;
      if (p.isGold) goldCount++;
      if (p.outcome === 'WIN') wins++;
      else if (p.outcome === 'LOSS') traps++;
    });
    return { total, coinsCount: coinsSet.size, megaRoots, goldCount, wins, traps };
  }

  function mergeMarkersWithNeuralRoots(baseList) {
    const out = Array.isArray(baseList) ? [...baseList] : [];
    if (state.plotMegaRoots && Array.isArray(state.lastChartRoots) && state.lastChartRoots.length) {
      const existingRootTimes = new Set(out.filter((m) => /RAIZ|OURO \+/i.test(m.text || '')).map((m) => m.time));
      for (const r of state.lastChartRoots) {
        if (existingRootTimes.has(r.time)) continue;
        out.push({
          time: r.time,
          position: 'belowBar',
          color: r.isGold ? '#f5b700' : '#c084fc',
          shape: 'circle',
          text: r.isGold ? `⭐ OURO +${r.mfePct.toFixed(0)}%` : `💎 RAIZ +${r.mfePct.toFixed(0)}%`
        });
      }
    }
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  function refreshChartRootMarkers() {
    if (state.candleSeries && typeof state.candleSeries.__origSetMarkers === 'function') {
      state.candleSeries.__origSetMarkers(mergeMarkersWithNeuralRoots(state.baseMarkers));
    }
    const btn = document.getElementById('btn-ind-mega-roots');
    if (btn) {
      const cnt = state.lastChartRoots.length;
      btn.textContent = `💎 Raízes${cnt ? ` (${cnt})` : ''}`;
      btn.className = state.plotMegaRoots
        ? 'px-2.5 py-1 rounded-xl border bg-[#c084fc]/20 text-[#e9d5ff] border-[#c084fc]/55 font-bold transition'
        : 'px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] hover:text-white transition';
    }
  }

  function openForensicDossierModal(rec) {
    if (!rec || typeof document === 'undefined') return;
    let modal = document.getElementById('eq-forensic-dossier-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-forensic-dossier-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,0.84);backdrop-filter:blur(7px);display:flex;align-items:center;justify-content:center;padding:10px;';
      modal.className = 'font-mono';
      document.body.appendChild(modal);
      modal.addEventListener('click', (ev) => { if (ev.target === modal) modal.style.display = 'none'; });
    }

    const simNeighbors = [];
    state.patternsMap.forEach((other) => {
      if (other.id === rec.id || other.side !== rec.side) return;
      if (other.symbol === rec.symbol && Math.abs(other.time - rec.time) <= 14400) return;
      const sim = computeWeightedSimilarityPct(rec.vec16, other.vec16);
      if (sim >= 65) simNeighbors.push({ other, sim });
    });
    simNeighbors.sort((a, b) => b.sim - a.sim);
    const topTwins = simNeighbors.slice(0, 3);

    const dtStr = new Date(rec.time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    const isLoss = rec.outcome === 'LOSS';
    const outcomeTitle = rec.kind === 'MEGA_ROOT'
      ? `💎 VELA RAIZ DE MEGA-ONDA (+${rec.mfePct}%)`
      : !isLoss ? `✅ TRADE VENCEDOR (Pico +${rec.mfePct}%)` : `🛑 STOP / ARMADILHA MAPEADA (${rec.netPct}%)`;

    modal.innerHTML = `
      <div class="w-full max-w-2xl max-h-[90dvh] bg-[#11161d] border border-[#c084fc]/55 rounded-2xl p-4 flex flex-col gap-3 shadow-2xl text-xs text-[#edf2f7] overflow-hidden">
        <div class="flex items-start justify-between gap-2 border-b border-[#202938] pb-2.5">
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${isLoss ? 'bg-[#ff4d6d]/20 text-[#ff4d6d] border-[#ff4d6d]/50' : 'bg-[#00d992]/20 text-[#00d992] border-[#00d992]/50'}">${outcomeTitle}</span>
              ${rec.isGold ? '<span class="px-2 py-0.5 rounded-lg bg-[#f5b700]/20 text-[#fde047] border border-[#f5b700]/50 text-[10px] font-extrabold">⭐ PADRÃO OURO (2x PESO)</span>' : ''}
            </div>
            <h3 class="text-sm font-extrabold text-white truncate">${escapeHtml(rec.symbol)} • ${escapeHtml(rec.tf.toUpperCase())} • ${dtStr}</h3>
            <div class="text-[10.5px] text-[#7c8b9e]">Entrada: <strong class="text-white">$${fmtPrice(rec.entryPrice)}</strong> · Stop: <strong class="text-[#ff4d6d]">$${fmtPrice(rec.stopPrice)}</strong> · Liq 1 (BE): <strong class="text-[#38bdf8]">$${fmtPrice(rec.liq1Price)}</strong></div>
          </div>
          <button id="eq-dossier-close" type="button" class="w-8 h-8 rounded-xl bg-[#171e28] text-white font-bold">✕</button>
        </div>

        <div class="flex-1 overflow-y-auto clean-scroll space-y-3 pr-1">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2"><span class="text-[9.5px] text-[#7c8b9e] block">Calor (MAE)</span><strong class="text-xs text-[#ff4d6d]">-${rec.maePct ?? 0}% (${rec.maeR ?? 0}R)</strong></div>
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2"><span class="text-[9.5px] text-[#7c8b9e] block">Até Liq 1 (BE)</span><strong class="text-xs text-[#38bdf8]">${rec.barsToBe !== null && rec.barsToBe !== undefined ? `${rec.barsToBe}v` : 'Não bateu'}</strong></div>
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2"><span class="text-[9.5px] text-[#7c8b9e] block">Onda (MFE)</span><strong class="text-xs text-[#00d992]">+${rec.mfePct ?? 0}% (${rec.mfeR ?? 0}R)</strong></div>
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2"><span class="text-[9.5px] text-[#7c8b9e] block">Duração Surf</span><strong class="text-xs text-[#f5b700]">${rec.holdBars ?? 1} velas</strong></div>
          </div>

          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-3 space-y-1">
            <div class="text-[11px] font-extrabold text-[#38bdf8]">🔬 1. POR QUE INICIOU NA VELA RAIZ (t-5 ➔ t0)</div>
            ${(rec.whyEntered || []).map((l) => `<div class="text-[11px] leading-relaxed">• ${escapeHtml(l)}</div>`).join('')}
          </div>

          <div class="bg-[#090c10] border ${isLoss ? 'border-[#ff4d6d]/40' : 'border-[#00d992]/40'} rounded-xl p-3 space-y-1">
            <div class="text-[11px] font-extrabold ${isLoss ? 'text-[#ff4d6d]' : 'text-[#00d992]'}">🏁 2. TRAJETÓRIA &amp; DESFECHO (${escapeHtml(rec.exitReason || '')})</div>
            <p class="text-[11px] leading-relaxed">${escapeHtml(rec.whyOutcome || '')}</p>
          </div>

          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-3 space-y-2">
            <div class="text-[11px] font-extrabold text-[#e9d5ff]">🧬 3. VETOR DNA 16D NORMALIZADO</div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
              ${DNA_DIMENSIONS.slice(0, 8).map((dim, j) => {
                const v = Number(rec.vec16?.[j] || 0);
                return `<div class="bg-[#11161d] border border-[#202938] rounded-lg px-2 py-1"><span class="text-[9px] text-[#7c8b9e] block truncate">${escapeHtml(dim.label)}</span><strong class="${v >= 0.25 ? 'text-[#00d992]' : v <= -0.25 ? 'text-[#ff4d6d]' : 'text-[#7c8b9e]'}">${v >= 0 ? '+' : ''}${v.toFixed(2)}</strong></div>`;
              }).join('')}
            </div>
          </div>

          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-3 space-y-1.5">
            <div class="text-[11px] font-extrabold text-[#f5b700]">👯 4. GÊMEOS HISTÓRICOS NO BANCO 16D</div>
            ${topTwins.length ? topTwins.map(({ other, sim }) => `<div class="flex justify-between bg-[#11161d] border border-[#202938] rounded-lg px-2.5 py-1.5 text-[10.5px]"><span><strong class="text-[#38bdf8]">${sim}%</strong> · <strong class="text-white">${escapeHtml(other.symbol)}</strong> (${other.tf.toUpperCase()}) ${other.isGold ? '⭐' : ''}</span><strong class="${other.outcome === 'LOSS' ? 'text-[#ff4d6d]' : 'text-[#00d992]'}">${other.outcome === 'LOSS' ? `STOP ${other.netPct}%` : `+${other.mfePct}%`}</strong></div>`).join('') : '<div class="text-[10.5px] text-[#7c8b9e]">Analise mais moedas/TFs para cruzar gêmeos!</div>'}
          </div>
        </div>

        <div class="flex items-center justify-between border-t border-[#202938] pt-2.5">
          <span class="text-[10px] text-[#7c8b9e]">Banco Global: <strong class="text-white">${state.patternsMap.size}</strong> padrões</span>
          <button id="eq-dossier-gold-btn" type="button" class="px-3.5 py-2 rounded-xl font-extrabold text-xs ${rec.isGold ? 'bg-[#f5b700] text-[#090c10]' : 'bg-[#f5b700]/20 border border-[#f5b700]/55 text-[#fde047]'}">
            ${rec.isGold ? '⭐ Padrão Ouro Ativo (2x Peso)' : '⭐ Destacar Padrão Ouro (2x Peso)'}
          </button>
        </div>
      </div>
    `;
    modal.style.display = 'flex';
    document.getElementById('eq-dossier-close').onclick = () => { modal.style.display = 'none'; };
    document.getElementById('eq-dossier-gold-btn').onclick = async () => {
      const g = await toggleGoldPattern(rec.id);
      showVaultToast(g ? `⭐ ${rec.symbol} destacado como Padrão Ouro!` : 'Padrão Ouro removido.', 'ok');
      openForensicDossierModal(state.patternsMap.get(rec.id));
    };
  }

  function openVaultExplorerModal() {
    if (typeof document === 'undefined') return;
    let modal = document.getElementById('eq-vault-explorer-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-vault-explorer-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,0.85);backdrop-filter:blur(7px);display:flex;align-items:center;justify-content:center;padding:12px;';
      modal.className = 'font-mono';
      document.body.appendChild(modal);
      modal.addEventListener('click', (ev) => { if (ev.target === modal) modal.style.display = 'none'; });
    }
    const stats = getVaultStats();
    const list = Array.from(state.patternsMap.values())
      .sort((a, b) => (Number(b.isGold) - Number(a.isGold)) || ((b.mfePct || 0) - (a.mfePct || 0)))
      .slice(0, 70);

    modal.innerHTML = `
      <div class="w-full max-w-2xl max-h-[88dvh] bg-[#11161d] border border-[#38bdf8]/50 rounded-2xl p-4 flex flex-col gap-3 shadow-2xl text-xs text-[#edf2f7]">
        <div class="flex items-center justify-between border-b border-[#202938] pb-2.5">
          <div>
            <h3 class="text-sm font-extrabold text-[#e9d5ff]">🧠 Banco Neural 16D (IndexedDB + Firebase)</h3>
            <p class="text-[10.5px] text-[#7c8b9e]">${stats.total} padrões (${stats.coinsCount} moedas) · 💎 ${stats.megaRoots} Raízes · ⭐ ${stats.goldCount} Ouro · 🛑 ${stats.traps} Traps</p>
          </div>
          <button id="eq-vexp-close" type="button" class="w-8 h-8 rounded-xl bg-[#171e28] text-white font-bold">✕</button>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 bg-[#090c10] border border-[#202938] rounded-xl p-2.5 text-[11px]">
          <div class="flex items-center gap-2">
            <span class="text-[#7c8b9e]">Filtro Raiz:</span>
            <select id="eq-vexp-thr" class="bg-[#11161d] border border-[#202938] rounded-lg px-2 py-1 text-white font-bold outline-none">
              <option value="AUTO" ${state.rootThresholdMode === 'AUTO' ? 'selected' : ''}>Auto por TF</option>
              <option value="15" ${state.rootThresholdMode === '15' ? 'selected' : ''}>≥ +15%</option>
              <option value="25" ${state.rootThresholdMode === '25' ? 'selected' : ''}>≥ +25%</option>
              <option value="40" ${state.rootThresholdMode === '40' ? 'selected' : ''}>≥ +40% (Mega-Onda)</option>
            </select>
          </div>
          <div class="flex items-center gap-1.5">
            <button id="eq-vexp-cloud" type="button" class="px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/45 text-[#38bdf8] font-bold">☁️ Sync Firebase</button>
            <button id="eq-vexp-export" type="button" class="px-2.5 py-1.5 rounded-lg bg-[#00d992]/15 border border-[#00d992]/45 text-[#00d992] font-bold">⬇️ .JSON</button>
          </div>
        </div>
        <div id="eq-vexp-list" class="flex-1 overflow-y-auto clean-scroll space-y-1.5">
          ${list.length ? list.map((p) => `
            <div data-open-dossier="${escapeHtml(p.id)}" class="cursor-pointer bg-[#090c10] hover:bg-[#171e28] border border-[#202938] rounded-xl px-3 py-2 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">${p.isGold ? '<span>⭐</span>' : ''}<strong class="text-white">${escapeHtml(p.symbol)}</strong><span class="text-[10px] text-[#38bdf8]">${p.tf.toUpperCase()}</span><span class="text-[10px] text-[#7c8b9e]">${new Date(p.time * 1000).toLocaleDateString('pt-BR')}</span></div>
                <div class="text-[10px] text-[#7c8b9e] truncate">${escapeHtml(p.exitReason || p.setupTag || '')}</div>
              </div>
              <strong class="${p.outcome === 'LOSS' ? 'text-[#ff4d6d]' : 'text-[#00d992]'} shrink-0">${p.outcome === 'LOSS' ? `STOP ${p.netPct}%` : `+${p.mfePct}% (${p.mfeR}R)`}</strong>
            </div>
          `).join('') : '<div class="text-center text-[#7c8b9e] py-8">Use "🏆 Melhor TF" ou "🤖 Ler com IA" para popular o Banco 16D!</div>'}
        </div>
      </div>
    `;
    modal.style.display = 'flex';
    document.getElementById('eq-vexp-close').onclick = () => { modal.style.display = 'none'; };
    document.getElementById('eq-vexp-thr').onchange = async (ev) => {
      state.rootThresholdMode = ev.target.value || 'AUTO';
      await recomputeLiveChartForensics();
      openVaultExplorerModal();
    };
    document.getElementById('eq-vexp-cloud').onclick = async (ev) => {
      ev.target.textContent = '⏳...';
      const r = await syncVaultWithCloud(true);
      showVaultToast(r.ok ? `☁️ Firebase sincronizado (${r.total} padrões)!` : '⚠️ Falha ao sincronizar nuvem.', r.ok ? 'ok' : 'err');
      openVaultExplorerModal();
    };
    document.getElementById('eq-vexp-export').onclick = () => {
      const blob = new Blob([JSON.stringify({ schema: 'encryptos.neural.vault.v2', count: state.patternsMap.size, patterns: Array.from(state.patternsMap.values()) }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `encryptos_neural_16d_${Date.now()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    };
    document.getElementById('eq-vexp-list')?.addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-open-dossier]');
      if (!row) return;
      const rec = state.patternsMap.get(row.getAttribute('data-open-dossier'));
      if (rec) { modal.style.display = 'none'; openForensicDossierModal(rec); }
    });
  }

  function renderSidebarNeuralCard() {
    if (typeof document === 'undefined') return;
    const sideAi = document.getElementById('side-panel-ai');
    if (!sideAi) return;

    let card = document.getElementById('eq-neural-vault-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'eq-neural-vault-card';
      sideAi.insertBefore(card, sideAi.firstChild);
    }

    const stats = getVaultStats();
    const ev = state.lastChartEval?.evalRes;
    const verdict = ev?.verdict || 'IDLE';
    const badge = verdict === 'GOLD_BOOST'
      ? `<span class="px-2 py-0.5 rounded-lg bg-[#00d992]/20 text-[#00d992] border border-[#00d992]/50 text-[10px] font-extrabold">🧠 BOOST OURO (+${ev.scoreDelta}pts)</span>`
      : verdict === 'TRAP_VETO'
        ? `<span class="px-2 py-0.5 rounded-lg bg-[#ff4d6d]/20 text-[#ff4d6d] border border-[#ff4d6d]/50 text-[10px] font-extrabold">⛔ VETO MEMÓRIA</span>`
        : ev ? `<span class="px-2 py-0.5 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] border border-[#38bdf8]/40 text-[10px] font-bold">🧬 ${ev.maxSimilarityPct}% Match</span>`
        : `<span class="px-2 py-0.5 rounded-lg bg-[#171e28] text-[#7c8b9e] text-[10px]">PRONTO</span>`;

    card.className = 'bg-[#090c10] border border-[#c084fc]/50 rounded-2xl p-3 space-y-2 shadow-lg font-mono text-[11px] mb-2';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-1.5">
        <strong class="text-[#e9d5ff] text-[11px]">🧠 Banco Neural 16D (40–50%)</strong>
        ${badge}
      </div>
      <div class="grid grid-cols-3 gap-1.5 text-center text-[10px]">
        <div class="bg-[#11161d] border border-[#202938] rounded-lg p-1.5"><span class="text-[9px] text-[#7c8b9e] block">Banco DNA</span><strong class="text-white">${stats.total}</strong></div>
        <div class="bg-[#11161d] border border-[#202938] rounded-lg p-1.5"><span class="text-[9px] text-[#7c8b9e] block">Raízes/Ouro</span><strong class="text-[#f5b700]">${stats.megaRoots}/⭐${stats.goldCount}</strong></div>
        <div class="bg-[#11161d] border border-[#202938] rounded-lg p-1.5"><span class="text-[9px] text-[#7c8b9e] block">Traps Veto</span><strong class="text-[#ff4d6d]">${stats.traps}</strong></div>
      </div>
      <div class="text-[10px] text-[#edf2f7] leading-snug">${escapeHtml(ev?.summaryLine || 'Passe o mouse/dedo nas velas para Autópsia Forense ou descubra o Melhor TF.')}</div>
      <div class="flex items-center gap-1.5 pt-0.5">
        <button type="button" data-nv-best-tf="1" class="flex-1 py-1.5 px-2 rounded-xl bg-[#f5b700]/20 border border-[#f5b700]/45 text-[#f5b700] font-extrabold text-[10px]">🏆 Melhor TF</button>
        <button type="button" data-nv-mine="1" class="py-1.5 px-2.5 rounded-xl bg-[#00d992]/15 border border-[#00d992]/45 text-[#00d992] font-extrabold text-[10px]">⚡ Minerar</button>
        <button type="button" data-nv-bank="1" class="py-1.5 px-2 rounded-xl bg-[#171e28] border border-[#202938] text-[#38bdf8] font-bold text-[10px]">🗂️</button>
      </div>
    `;
    card.onclick = async (e) => {
      if (e.target.closest('[data-nv-best-tf]')) openBestTfAndStrategyModal();
      else if (e.target.closest('[data-nv-mine]')) {
        const res = await ingestChartAndEvaluate({});
        if (res) showVaultToast(`🧠 +${res.newlyAdded} padrões (${res.rootsCount} raízes) salvos no ML 16D!`, 'ok');
      } else if (e.target.closest('[data-nv-bank]')) openVaultExplorerModal();
    };
  }

  /* =========================================================================
   * 9. INTERCEPTADOR DIRETO LIGHTWEIGHT CHARTS & SNIFFER PASSIVO BINANCE
   * ========================================================================= */
  function installPassiveFeedSniffer() {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function' || window.__eqNeuralFetchHooked) return;
    window.__eqNeuralFetchHooked = true;
    const origFetch = window.fetch;
    window.fetch = async function (...args) {
      const res = await origFetch.apply(this, args);
      try {
        const u = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        if (u.includes('binance.com')) {
          const symM = u.match(/[?&]symbol=([A-Z0-9]+)/i);
          const sym = symM ? normSym(symM[1]) : '';
          if (u.includes('/klines') && sym === 'BTCUSDT') {
            const ivM = u.match(/[?&]interval=([a-z0-9]+)/i);
            const iv = (ivM ? ivM[1] : '15m').toLowerCase();
            res.clone().json().then((arr) => {
              if (Array.isArray(arr)) state.feedCache.btcByTf[iv] = arr.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[7] || 0, trades: +k[8] || 0, takerBuyVol: +k[10] || 0 }));
            }).catch(() => {});
          } else if (u.includes('openInterestHist') && sym) {
            res.clone().json().then((arr) => {
              if (Array.isArray(arr)) state.feedCache.oiBySym[sym] = arr.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value));
            }).catch(() => {});
          } else if (u.includes('globalLongShortAccountRatio') && sym) {
            res.clone().json().then((arr) => {
              if (Array.isArray(arr)) state.feedCache.lsrBySym[sym] = arr.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value));
            }).catch(() => {});
          } else if (u.includes('premiumIndex') && sym) {
            res.clone().json().then((d) => {
              if (d && d.lastFundingRate !== undefined) state.feedCache.fundingBySym[sym] = parseFloat(d.lastFundingRate);
            }).catch(() => {});
          }
        }
      } catch (_) {}
      return res;
    };
  }

  function bindToMainChart(chart) {
    if (!chart || state.chartInstance === chart) return;
    state.chartInstance = chart;

    const origAddCandles = chart.addCandlestickSeries.bind(chart);
    chart.addCandlestickSeries = function (opts) {
      const series = origAddCandles(opts);
      state.candleSeries = series;

      const origSetData = series.setData.bind(series);
      series.setData = function (data) {
        const out = origSetData(data);
        if (Array.isArray(data) && data.length >= 30) {
          state.liveCandles = data;
          state.pinnedTime = null;
          setTimeout(() => recomputeLiveChartForensics(), 90);
        }
        return out;
      };

      const origUpdate = series.update.bind(series);
      series.update = function (bar) {
        const out = origUpdate(bar);
        if (bar && Number.isFinite(bar.time) && state.liveCandles.length) {
          const last = state.liveCandles[state.liveCandles.length - 1];
          if (last && last.time === bar.time) state.liveCandles[state.liveCandles.length - 1] = { ...last, ...bar };
          else if (last && bar.time > last.time) state.liveCandles.push(bar);
        }
        return out;
      };

      const origSetMarkers = series.setMarkers.bind(series);
      series.__origSetMarkers = origSetMarkers;
      series.setMarkers = function (markers) {
        state.baseMarkers = Array.isArray(markers) ? [...markers] : [];
        state.signalTextByTime.clear();
        for (const m of state.baseMarkers) {
          if (m && m.time && m.text) {
            const prev = state.signalTextByTime.get(m.time);
            state.signalTextByTime.set(m.time, prev ? `${prev} | ${m.text}` : m.text);
          }
        }
        return origSetMarkers(mergeMarkersWithNeuralRoots(state.baseMarkers));
      };

      return series;
    };

    // Hover com Mouse ou Deslize de Dedo -> Autópsia Forense Instantânea!
    chart.subscribeCrosshairMove((param) => {
      if (state.pinnedTime !== null || state.hoverMode === 'OFF') return;
      if (!param || !param.time) {
        if (!state.hudHovered && !state.hudHideTimer) {
          state.hudHideTimer = setTimeout(() => {
            if (!state.hudHovered && state.pinnedTime === null) {
              document.getElementById('eq-neural-hover-hud')?.classList.add('hidden');
            }
          }, 1500);
        }
        return;
      }
      renderHoverAutopsyHud(Number(param.time), false);
    });

    // Clique ou Toque no Candle -> Fixa o Card de Autópsia p/ clicar em ⭐ Salvar ML ou 📋 16D!
    chart.subscribeClick((param) => {
      if (!param || !param.time || state.hoverMode === 'OFF') return;
      const mlPanelOpen = !document.getElementById('side-panel-ml')?.classList.contains('hidden');
      if (mlPanelOpen) return;
      const t = findNearestCandleTime(Number(param.time));
      if (!t) return;
      state.pinnedTime = t;
      renderHoverAutopsyHud(t, true);
    });
  }

  function hookLightweightCharts() {
    if (typeof window === 'undefined') return;
    const wrapLib = (lib) => {
      if (!lib || typeof lib.createChart !== 'function' || lib.__eqNeuralWrapped) return lib;
      lib.__eqNeuralWrapped = true;
      const origCreate = lib.createChart.bind(lib);
      lib.createChart = function (container, opts) {
        const c = origCreate(container, opts);
        if (container && container.id === 'tv-chart-mount') bindToMainChart(c);
        return c;
      };
      return lib;
    };

    if (window.LightweightCharts) {
      wrapLib(window.LightweightCharts);
    } else {
      let _lw = undefined;
      try {
        Object.defineProperty(window, 'LightweightCharts', {
          configurable: true,
          get: () => _lw,
          set: (val) => { _lw = wrapLib(val); }
        });
      } catch (_) {}
    }
  }

  function installChartDomIntegration() {
    if (typeof document === 'undefined' || state.observerInstalled) return;
    state.observerInstalled = true;
    hookBacktestEngineWithNeural16D();

    // 1. Botão "🏆 Melhor TF" ao lado de "🤖 Ler com IA"
    const runAiBtn = document.getElementById('btn-run-ai');
    if (runAiBtn && runAiBtn.parentElement && !document.getElementById('btn-best-tf-neural')) {
      const tfBtn = document.createElement('button');
      tfBtn.id = 'btn-best-tf-neural';
      tfBtn.type = 'button';
      tfBtn.title = 'Descobrir Melhor Timeframe e Estratégia (40-50%) para esta moeda';
      tfBtn.className = 'px-2.5 py-1.5 rounded-xl bg-[#f5b700]/20 hover:bg-[#f5b700]/30 border border-[#f5b700]/50 text-[#f5b700] font-mono text-[11px] font-extrabold transition';
      tfBtn.textContent = '🏆 Melhor TF';
      tfBtn.onclick = openBestTfAndStrategyModal;
      runAiBtn.parentElement.insertBefore(tfBtn, runAiBtn);

      runAiBtn.addEventListener('click', () => {
        synthesizeGoldenDnaToStrategyVault();
        setTimeout(() => ingestChartAndEvaluate({}), 450);
      });
    }

    // 2. Botão "💎 Raízes" na barra de camadas
    const flipBtn = document.getElementById('btn-ind-flip');
    if (flipBtn && flipBtn.parentElement && !document.getElementById('btn-ind-mega-roots')) {
      const rBtn = document.createElement('button');
      rBtn.id = 'btn-ind-mega-roots';
      rBtn.type = 'button';
      rBtn.onclick = () => {
        state.plotMegaRoots = !state.plotMegaRoots;
        refreshChartRootMarkers();
      };
      flipBtn.insertAdjacentElement('afterend', rBtn);
      refreshChartRootMarkers();
    }

    // 3. Pílula de Modo Hover + Card Flutuante de Autópsia dentro do Gráfico
    const chartWrap = document.getElementById('tv-chart-mount')?.parentElement;
    if (chartWrap && !document.getElementById('eq-neural-hover-hud')) {
      const modePill = document.createElement('button');
      modePill.id = 'eq-neural-hover-pill';
      modePill.type = 'button';
      modePill.className = 'absolute top-2.5 right-20 z-20 px-2.5 py-1 rounded-xl bg-[#11161d]/90 border border-[#00d992]/45 font-mono text-[10px] font-bold text-[#00d992] shadow';
      modePill.textContent = '🔬 Autópsia: Sinais & 💎';
      modePill.onclick = () => {
        state.hoverMode = state.hoverMode === 'SIGNALS' ? 'ALL' : state.hoverMode === 'ALL' ? 'OFF' : 'SIGNALS';
        state.pinnedTime = null;
        modePill.textContent = state.hoverMode === 'SIGNALS'
          ? '🔬 Autópsia: Sinais & 💎'
          : state.hoverMode === 'ALL'
            ? '🔬 Autópsia: Qualquer Vela'
            : '🔬 Autópsia: OFF';
        if (state.hoverMode === 'OFF') document.getElementById('eq-neural-hover-hud')?.classList.add('hidden');
      };
      chartWrap.appendChild(modePill);

      const hud = document.createElement('div');
      hud.id = 'eq-neural-hover-hud';
      hud.className = 'hidden absolute top-11 right-16 z-30 w-[300px] max-w-[92vw] bg-[#11161d]/95 backdrop-blur-md border border-[#c084fc]/60 rounded-2xl p-3 space-y-2 font-mono shadow-2xl';
      hud.onmouseenter = () => { state.hudHovered = true; };
      hud.onmouseleave = () => { state.hudHovered = false; };
      chartWrap.appendChild(hud);
    }

    // 4. Mantém o Card Neural sempre no topo da aba IA
    const sideAi = document.getElementById('side-panel-ai');
    if (sideAi && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        if (!document.getElementById('eq-neural-vault-card')) renderSidebarNeuralCard();
      }).observe(sideAi, { childList: true });
    }
    renderSidebarNeuralCard();
  }

  installPassiveFeedSniffer();
  hookLightweightCharts();

  async function bootNeuralVault() {
    hookBacktestEngineWithNeural16D();
    await hydrateFromIndexedDb();
    if (typeof document !== 'undefined') installChartDomIntegration();
    syncVaultWithCloud(false).then((r) => { if (r.imported > 0) renderSidebarNeuralCard(); }).catch(() => {});
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootNeuralVault);
    else bootNeuralVault();
  } else {
    hydrateFromIndexedDb();
  }

  return {
    VERSION: '2.0.0',
    IDB_NAME,
    DNA_DIMENSIONS,
    encodeFeatureToDna16,
    computeWeightedSimilarityPct,
    mineReverseMegaWaveRoots,
    convertSignalsToForensicRecords,
    traceForensicPostEntryTrajectory,
    evaluateFeatureAgainstVault,
    ingestChartAndEvaluate,
    openBestTfAndStrategyModal,
    toggleGoldPattern,
    syncVaultWithCloud,
    getVaultStats,
    openForensicDossierModal,
    openVaultExplorerModal
  };
});
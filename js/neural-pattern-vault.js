/**
 * CÉREBRO FORENSE DE MEGA-ONDAS & BANCO NEURAL 16D — js/neural-pattern-vault.js (v1.0)
 * Zero Build Step | Zero Dependências | Safari iOS & PC Ready | IndexedDB (25k+) + Firebase Sync
 *
 * Arquitetura de 3 Pilares Forenses:
 * - Pilar A: Mineração Reversa da "Vela Raiz" (t0) das grandes impulsões (+15% / +25% a +100%+) e fotografia t-5..t0.
 * - Pilar B: Banco Gigante de Vetores DNA Normalizados de 16 Dimensões (Weighted k-NN) em Dupla Camada:
 *            Local (IndexedDB: EncryptosNeuralVaultDB_v1) + Global (Firebase: /encryptos_v5/neural_pattern_vault).
 * - Pilar C: Duplo Filtro de Decisão Ao Vivo — Acelerador de Padrão Ouro (🧠 BOOST OURO) + Escudo Anti-Trap (⛔ VETO MEMÓRIA),
 *            com Dossiê Forense Completo ao tocar na vela no gráfico e botão ⭐ Destacar Padrão Ouro (2x Peso).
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
  const DEFAULT_FIREBASE_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const MAX_LOCAL_PATTERNS = 28000;
  const KNN_K = 11;
  const SIMILARITY_THRESHOLD_PCT = 82;

  /**
   * 16 Dimensões Causais do Vetor DNA Normalizado [-1, +1] e seus Pesos Institucionais (w_j)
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
    patternsMap: new Map(), // id -> pattern record
    plotMegaRoots: false,
    rootThresholdMode: 'AUTO', // 'AUTO' | '15' | '25' | '40'
    inspectAnyCandle: false,
    lastChartEval: null,
    lastChartRoots: [],
    lastChartTradeCases: [],
    activeCoinSym: '',
    activeCoinTf: '',
    activeDossierId: '',
    cloudSyncedOnce: false,
    syncingCloud: false,
    observerInstalled: false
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
    if (typeof window !== 'undefined') {
      if (window.__EQ_CHART_BRIDGE__?.toast) {
        window.__EQ_CHART_BRIDGE__.toast(msg, tone === 'ok' ? 'ok' : tone === 'err' ? 'err' : 'info');
        return;
      }
      let el = document.getElementById('eq-neural-toast');
      if (!el && document.body) {
        el = document.createElement('div');
        el.id = 'eq-neural-toast';
        el.style.cssText = 'position:fixed;top:64px;right:14px;z-index:2147483647;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#11161d;color:#00d992;border:1px solid rgba(192,132,252,0.55);box-shadow:0 12px 28px rgba(0,0,0,0.8);transition:opacity 0.25s;pointer-events:none;max-width:90vw;';
        document.body.appendChild(el);
      }
      if (el) {
        el.style.color = tone === 'err' ? '#ff4d6d' : tone === 'ok' ? '#00d992' : '#e9d5ff';
        el.textContent = msg;
        el.style.opacity = '1';
        clearTimeout(el._tm);
        el._tm = setTimeout(() => { el.style.opacity = '0'; }, 3200);
      }
    }
  }

  /* =========================================================================
   * 2. VETORIZAÇÃO DNA 16D & SIMILARIDADE PONDERADA (WEIGHTED k-NN)
   * ========================================================================= */
  /**
   * Transforma qualquer feature de vela (LONG ou SHORT) num Vetor DNA 16D em [-1, +1]
   * totalmente independente da escala nominal de preço da moeda.
   */
  function encodeFeatureToDna16(f, side = 'LONG') {
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const isLong = side !== 'SHORT';
    const dir = isLong ? 1 : -1;

    // 1. OI Flow
    const oiBool = isLong ? f.oiGreenBull : f.oiGreenBear;
    const x0 = clamp((oiBool ? 0.65 : -0.45) + (f.cvdBullConfirmed && isLong ? 0.25 : 0) + (!isLong && f.cvdBearConfirmed ? 0.25 : 0));

    // 2. LSR Squeeze / Retail Drop
    const lsrBool = isLong ? f.lsrGreenBull : f.lsrGreenBear;
    const x1 = clamp((lsrBool ? 0.70 : -0.45) + (f.negativeFundingSqueeze && isLong ? 0.30 : 0));

    // 3. Combustível de Compressão Range R3–R5
    const rngScore = ((Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0) - 2) / 3);
    const coilScore = Math.min(1, (f.coilDurationBars || 0) / 7);
    const x2 = clamp(rngScore * 0.55 + coilScore * 0.65 - 0.20);

    // 4. Salto HFT / TPS
    const tpsJump = Number(f.tpsJumpRatio) || 1;
    const trdLvlNorm = Math.min(1, (Number(f.trdLvl) || 0) / 4);
    const x3 = clamp(tanhSafe((tpsJump - 1.15) / 0.95) * 0.70 + trdLvlNorm * 0.45);

    // 5. CVD Agressor & Persistência
    const cvdSigned = (Number(f.cvdImb4Pct) || 0) * dir;
    const persist = isLong ? f.flowPersistenceBull : f.flowPersistenceBear;
    const x4 = clamp(tanhSafe(cvdSigned / 5.5) * 0.72 + (persist ? 0.28 : -0.20));

    // 6. Força Relativa EXP_BTC + Fundo Ascendente vs BTC
    const isBtc = f.symbol === 'BTCUSDT';
    const rawExpBtc = isBtc ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const hlBonus = (isLong && f.heldHigherLowVsBtc) ? 0.35 : 0;
    const x5 = clamp(tanhSafe((rawExpBtc * dir) / 4.5) * 0.75 + hlBonus);

    // 7. Box Sweep & Reclaim (Agulhada de Limpeza)
    const sweepHit = isLong ? Boolean(f.boxSweepReclaimUp) : Boolean(f.boxSweepRejectDown);
    const favWick = isLong ? (Number(f.lowerWickPct) || 0) : (Number(f.upperWickPct) || 0);
    const x6 = clamp((sweepHit ? 0.85 : -0.15) + (favWick >= 0.26 ? 0.25 : 0));

    // 8. Saída Limpa da Região de Decisão + Deslocamento Real
    const relHit = isLong ? Boolean(f.rangeReleaseUp) : Boolean(f.rangeReleaseDown);
    const dispHit = isLong ? Boolean(f.trueDisplacementUp) : Boolean(f.trueDisplacementDown);
    const inBoxPenalty = f.inDecisionZone ? -0.55 : 0.15;
    const x7 = clamp((relHit ? 0.55 : 0) + (dispHit ? 0.45 : 0) + inBoxPenalty);

    // 9. Anti-Trap (Sem Pavio de Rejeição Contra a Entrada)
    const trapWick = isLong ? (Number(f.upperWickPct) || 0) : (Number(f.lowerWickPct) || 0);
    const noTrap = isLong ? Boolean(f.noBullRejectWick) : Boolean(f.noBearRejectWick);
    const x8 = clamp((noTrap ? 0.55 : -0.65) - (trapWick > 0.35 ? (trapWick - 0.35) * 1.4 : 0));

    // 10. Proximidade da Base (Não Esticado em ATR)
    const distAtr = isLong ? (Number(f.distFromBaseAtr) || 1.5) : (Number(f.distFromTopAtr) || 1.5);
    const x9 = clamp(1.0 - (distAtr / 2.2));

    // 11. Aceleração EXP USD
    const expSigned = (Number(f.exp) || 0) * dir;
    const expAccel = isLong ? Boolean(f.expRising) : Boolean(f.expFalling);
    const x10 = clamp(tanhSafe(expSigned / 5.0) * 0.72 + (expAccel ? 0.28 : -0.15));

    // 12. Saúde do RSI (Zona Ideal 50..69 no Long / 31..50 no Short; penaliza sobrecompra >74)
    const rsi = Number(f.rsi) || 50;
    let x11 = 0;
    if (isLong) {
      if (rsi >= 50 && rsi <= 68) x11 = 0.85;
      else if (rsi > 68 && rsi <= 73) x11 = 0.25;
      else if (rsi > 73) x11 = -0.90;
      else if (rsi >= 43) x11 = 0.35;
      else x11 = -0.45;
    } else {
      if (rsi <= 50 && rsi >= 32) x11 = 0.85;
      else if (rsi < 32 && rsi >= 27) x11 = 0.25;
      else if (rsi < 27) x11 = -0.90;
      else if (rsi <= 57) x11 = 0.35;
      else x11 = -0.45;
    }

    // 13. Regime BTC & Funding Seguro
    const btcOk = isLong ? Boolean(f.btcRegimeOkBull) : Boolean(f.btcRegimeOkBear);
    const fundOk = isLong ? Boolean(f.fundingSafeBull) : Boolean(f.fundingSafeBear);
    const x12 = clamp((btcOk ? 0.50 : -0.60) + (fundOk ? 0.45 : -0.75));

    // 14. Corredor Livre de Liquidez (Espaço até Barreira em ATR)
    const roomAtr = isLong ? (Number(f.roomToResAtr) || 2) : (Number(f.roomToSupAtr) || 2);
    const x13 = clamp(tanhSafe((roomAtr - 1.35) / 1.8));

    // 15. Expansão de Volume
    const volR = Number(f.volRatio) || 1;
    const x14 = clamp(tanhSafe((volR - 1.0) / 1.1));

    // 16. Alinhamento de EMAs
    const emaSigned = (Number(f.ema) || 0) * dir;
    const x15 = clamp(emaSigned / 6);

    return [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15].map((n) =>
      Number(n.toFixed(3))
    );
  }

  /**
   * Calcula Similaridade Ponderada (0 a 100%) combinando Cosseno Ponderado + Distância Euclidiana Ponderada
   */
  function computeWeightedSimilarityPct(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    let sqDist = 0;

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
    const cosSim = denom > 1e-9 ? clamp(dot / denom, -1, 1) : 0;
    const cos01 = (1 + cosSim) / 2;

    // Distância RMS normalizada em [0, 2]
    const rmsDist = Math.sqrt(sqDist / TOTAL_WEIGHT);
    const dist01 = Math.exp(-1.28 * rmsDist);

    const blended = 0.56 * cos01 + 0.44 * dist01;
    return Number(clamp(blended * 100, 0, 99.9).toFixed(1));
  }

  /* =========================================================================
   * 3. CAMADA DUPLA DE PERSISTÊNCIA: INDEXEDDB (25.000+) + FIREBASE CLOUD
   * ========================================================================= */
  function openVaultIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB indisponível'));
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('by_symbol', 'symbol', { unique: false });
          store.createIndex('by_kind', 'kind', { unique: false });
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
      state.ready = true;
      return state.patternsMap.size;
    } catch (_) {
      state.ready = true;
      return state.patternsMap.size;
    }
  }

  async function savePatternsBatchToIdb(records) {
    if (!Array.isArray(records) || !records.length) return 0;
    let addedOrUpdated = 0;
    const toWrite = [];

    for (const rec of records) {
      if (!rec || !rec.id || !Array.isArray(rec.vec16) || rec.vec16.length !== 16) continue;
      const existing = state.patternsMap.get(rec.id);
      if (existing) {
        // Preserva selo Padrão Ouro caso o usuário já tenha destacado essa vela antes!
        if (existing.isGold) rec.isGold = true;
      } else {
        addedOrUpdated++;
      }
      state.patternsMap.set(rec.id, rec);
      toWrite.push(rec);
    }

    // Poda preventiva acima de 28.000 registros (nunca apaga padrões marcados com ⭐ isGold)
    if (state.patternsMap.size > MAX_LOCAL_PATTERNS) {
      const removable = Array.from(state.patternsMap.values())
        .filter((p) => !p.isGold)
        .sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
      const excess = state.patternsMap.size - MAX_LOCAL_PATTERNS;
      const idsToDelete = removable.slice(0, excess).map((x) => x.id);
      idsToDelete.forEach((id) => state.patternsMap.delete(id));
      try {
        const db = await openVaultIdb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const st = tx.objectStore(STORE_NAME);
        idsToDelete.forEach((id) => st.delete(id));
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

    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('eq:neural-vault-updated', { detail: getVaultStats() }));
    }
    return addedOrUpdated;
  }

  function getFirebaseVaultUrl(subKey = '') {
    let dbUrl = DEFAULT_FIREBASE_URL;
    let secret = '';
    try {
      if (typeof localStorage !== 'undefined') {
        const cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg && cfg.enabled === false) return '';
        if (cfg && cfg.dbUrl && String(cfg.dbUrl).startsWith('https://')) {
          dbUrl = String(cfg.dbUrl).trim().replace(/\/+$/, '');
        }
        if (cfg && cfg.authSecret) secret = String(cfg.authSecret).trim();
      }
    } catch (_) {}
    const tail = subKey ? `/${String(subKey).replace(/^\/+/, '')}` : '';
    const base = `${dbUrl}/encryptos_v5/neural_pattern_vault${tail}.json`;
    return secret ? `${base}?auth=${encodeURIComponent(secret)}` : base;
  }

  function toSlimCloudRecord(rec) {
    return {
      id: rec.id,
      symbol: rec.symbol,
      tf: rec.tf,
      time: rec.time,
      side: rec.side,
      kind: rec.kind,
      outcome: rec.outcome,
      isGold: Boolean(rec.isGold),
      entryPrice: rec.entryPrice,
      mfePct: rec.mfePct,
      mfeR: rec.mfeR,
      maePct: rec.maePct,
      maeR: rec.maeR,
      netPct: rec.netPct,
      barsToBe: rec.barsToBe,
      holdBars: rec.holdBars,
      exitReason: rec.exitReason,
      setupTag: rec.setupTag,
      vec16: rec.vec16,
      whyEntered: (rec.whyEntered || []).slice(0, 6),
      whyOutcome: rec.whyOutcome || '',
      preLaunchSnap: rec.preLaunchSnap || null,
      savedAt: rec.savedAt || Date.now()
    };
  }

  async function pushHighValuePatternsToCloud(records) {
    const url = getFirebaseVaultUrl('');
    if (!url || typeof fetch !== 'function' || !Array.isArray(records) || !records.length) return false;

    // Prioriza Raízes de Mega-Ondas, Padrões Ouro (⭐) e Arquétipos Claros de Gain/Trap (máx 35 por lote p/ leveza)
    const selected = records
      .filter((r) => r.isGold || r.kind === 'MEGA_ROOT' || Math.abs(r.netPct || 0) >= 1.2 || r.outcome === 'LOSS')
      .slice(-35);
    if (!selected.length) return false;

    const patchObj = {};
    for (const r of selected) {
      const safeKey = String(r.id).replace(/[.#$/[\]]/g, '_');
      patchObj[safeKey] = toSlimCloudRecord(r);
    }

    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(patchObj)
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function syncVaultWithCloud(manual = false) {
    if (state.syncingCloud) return { ok: false, imported: 0 };
    const url = getFirebaseVaultUrl('');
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
            if (!loc || (val.isGold && !loc.isGold)) {
              incoming.push(val);
            }
          }
        }
      }
      const imported = incoming.length ? await savePatternsBatchToIdb(incoming) : 0;
      if (manual) {
        const localGold = Array.from(state.patternsMap.values()).filter((p) => p.isGold || p.kind === 'MEGA_ROOT').slice(-40);
        if (localGold.length) await pushHighValuePatternsToCloud(localGold);
      }
      state.cloudSyncedOnce = true;
      return { ok: true, imported, total: state.patternsMap.size };
    } catch (_) {
      return { ok: false, imported: 0 };
    } finally {
      state.syncingCloud = false;
    }
  }

  /* =========================================================================
   * 4. PILAR A — ENGENHARIA REVERSA DE MEGA-ONDAS (t0) & AUDITORIA FORENSE
   * ========================================================================= */
  function getMinMegaWavePctForTf(tf) {
    if (state.rootThresholdMode !== 'AUTO') {
      return Number(state.rootThresholdMode) || 25;
    }
    const map = { '1m': 4.0, '5m': 8.5, '15m': 14.0, '1h': 22.0, '4h': 25.0, '1d': 30.0 };
    return map[String(tf || '15m').toLowerCase()] || 15.0;
  }

  /**
   * Constrói os 6 motivos objetivos da microestrutura na janela t-5..t0
   */
  function buildSixEntryReasons(features, idx, side = 'LONG') {
    const f = features[idx];
    if (!f) return [];
    const isLong = side !== 'SHORT';
    const isBtc = f.symbol === 'BTCUSDT';

    // Fotografa as 5 velas anteriores (t-5 .. t0)
    const slice5 = features.slice(Math.max(0, idx - 5), idx + 1);
    const maxCoil = Math.max(...slice5.map((x) => Math.max(x.coilDurationBars || 0, 0)), f.coilDurationBars || 0);
    const maxRng = Math.max(...slice5.map((x) => Math.max(x.preMaxRangeLvl || 0, x.rangeLvl || 0)));
    const hadSweep5 = slice5.some((x) => isLong ? x.boxSweepReclaimUp : x.boxSweepRejectDown);
    const posCvdCnt = slice5.filter((x) => isLong ? x.cvdImb4Pct > 0.8 : x.cvdImb4Pct < -0.8).length;

    const reasons = [];

    // 1. Compressão / Energia Potencial
    reasons.push(
      maxRng >= 3 || maxCoil >= 3
        ? `1. Compressão Prévia: ${maxCoil} velas acumulando em Range R${Math.max(3, maxRng)} ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)}).`
        : `1. Base Estrutural: Distância curta de ${(isLong ? f.distFromBaseAtr : f.distFromTopAtr).toFixed(2)} ATR da base recente.`
    );

    // 2. Limpeza (Sweep) ou Saída da Região de Decisão
    if (hadSweep5) {
      reasons.push('2. Agulhada de Limpeza (Box Sweep): Varreu stops abaixo do piso da caixa e retomou fechamento acima.');
    } else if (isLong ? f.rangeReleaseUp : f.rangeReleaseDown) {
      reasons.push(`2. Saída da Região de Decisão: Rompeu borda com corpo de ${Math.round((f.bodyRatio || 0.5) * 100)}% e fechamento cheio.`);
    } else {
      reasons.push(`2. Gatilho de Transição: Vela direcional sem pavio de armadilha (pavio contra de ${Math.round((isLong ? f.upperWickPct : f.lowerWickPct) * 100)}%).`);
    }

    // 3. Posicionamento Derivativos (OI × LSR)
    const oiOk = isLong ? f.oiGreenBull : f.oiGreenBear;
    const lsrOk = isLong ? f.lsrGreenBull : f.lsrGreenBear;
    reasons.push(
      `3. Derivativos (OI × LSR): OI ${oiOk ? 'entrando a favor (verde)' : 'neutro/sem expansão'} + LSR ${lsrOk ? 'caindo/varejo vulnerável (verde)' : 'estável'}.`
    );

    // 4. Ativação HFT / TPS
    reasons.push(
      `4. Ignição Algorítmica (TPS): ${f.tpsNow || 0}/s (${(f.tpsJumpRatio || 1).toFixed(2)}x acima do ritmo basal · Nível HFT ${f.trdLvl || 0}).`
    );

    // 5. Agressão CVD
    reasons.push(
      `5. Agressão & CVD (t-5..t0): Saldo CVD 4v em ${fmtSigned(f.cvdImb4Pct, 1, '%')} (${posCvdCnt}/${slice5.length} velas com pressão dominante · Taker ${(f.takerBuyPct || 50).toFixed(1)}%).`
    );

    // 6. Força Relativa vs BTC & Corredor de Liquidez
    const roomR = (isLong ? f.roomToResAtr : f.roomToSupAtr) || 2.0;
    const rsTxt = isBtc
      ? `EXP USD ${fmtSigned(f.exp, 1)}`
      : `EXP_BTC ${fmtSigned(f.expBtc, 1)}${f.heldHigherLowVsBtc ? ' (Fundo Ascendente vs BTC)' : ''}`;
    reasons.push(
      `6. Força vs BTC & Corredor Livre: ${rsTxt} | RSI ${(f.rsi || 50).toFixed(0)} | Espaço livre de ${roomR.toFixed(1)} ATR até a próxima barreira.`
    );

    return reasons;
  }

  /**
   * Analisa toda a trajetória pós-entrada (MAE, velas até Liq 1 BE, MFE, fluxo durante o surf e motivo exato da saída)
   */
  function traceForensicPostEntryTrajectory(features, entryIdx, side, customPlan = null, forcedOutcome = null) {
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

    const horizon = Math.min(features.length - 1, entryIdx + 140);
    let maxFavPrice = entry;
    let maxAdvPrice = entry;
    let peakIdx = entryIdx;
    let barsToBe = null;
    let hitStopBar = null;
    let climaxExitBar = null;
    let peakTpsJump = f0.tpsJumpRatio || 1;
    let positiveFlowBars = 0;
    let inspectedBars = 0;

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
        if (barsToBe === null && fk.low < maxAdvPrice) {
          maxAdvPrice = fk.low; // MAE medido antes de travar Break-Even!
        }
        if (barsToBe === null && fk.high >= liq1) {
          barsToBe = k - entryIdx;
        }
        if (fk.high > maxFavPrice) {
          maxFavPrice = fk.high;
          peakIdx = k;
        }
        const moveR = (fk.high - entry) / risk;
        if (barsToBe !== null && moveR >= 4.5 && fk.institutionalExhaustionTop && climaxExitBar === null) {
          climaxExitBar = k - entryIdx;
        }
      } else {
        if (fk.cvdImb4Pct < 0 && fk.exp <= 0) positiveFlowBars++;
        if (barsToBe === null && hitStopBar === null && fk.high >= stop) {
          hitStopBar = k - entryIdx;
          if (fk.high > maxAdvPrice) maxAdvPrice = fk.high;
          break;
        }
        if (barsToBe === null && fk.high > maxAdvPrice) {
          maxAdvPrice = fk.high;
        }
        if (barsToBe === null && fk.low <= liq1) {
          barsToBe = k - entryIdx;
        }
        if (fk.low < maxFavPrice) {
          maxFavPrice = fk.low;
          peakIdx = k;
        }
        const moveR = (entry - fk.low) / risk;
        if (barsToBe !== null && moveR >= 4.5 && fk.institutionalExhaustionBot && climaxExitBar === null) {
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
      const trapAbsorb = isLong
        ? ((f0.upperWickPct >= 0.35) || (fNext && fNext.cvdImb4Pct < 0))
        : ((f0.lowerWickPct >= 0.35) || (fNext && fNext.cvdImb4Pct > 0));
      exitReason = trapAbsorb ? 'Falso Rompimento / Absorção Passiva Contra' : 'Perda de Suporte Estrutural antes de Liq 1';
      whyOutcome = `Stop acionado em ${hitStopBar || 1} vela(s) (-${maePct}% / -${maeR}R) sem atingir Liq 1. ${
        trapAbsorb
          ? 'O salto inicial sofreu absorção passiva na parede oposta e o CVD virou negativo logo após o gatilho (Armadilha Clássica).'
          : 'O fluxo comprador não teve continuidade de OI/CVD para sustentar fora da caixa.'
      }`;
    } else if (outcome === 'BE') {
      exitReason = 'Proteção Break-Even após Parcial Liq 1';
      whyOutcome = `Bateu Liq 1 (+1.55R) em ${barsToBe || 1} vela(s) pagando taxas, chegou a +${mfePct}% (+${mfeR}R), mas perdeu força e encerrou protegido no Break-Even.`;
    } else {
      exitReason = climaxExitBar
        ? `Saída Inteligente de Clímax/Exaustão no Topo (+${mfePct}%)`
        : (mfePct >= 20 ? `Mega-Surf Institucional (+${mfePct}% / ${mfeR}R)` : `Expansão Confirmada Pós-Caixa (+${mfePct}%)`);
      whyOutcome = `Suportou apenas -${maePct}% (-${maeR}R) de calor inicial, travou Break-Even (Liq 1) em ${barsToBe ?? 1} vela(s) e surfou até +${mfePct}% (+${mfeR}R) em ${holdBars} velas (pico TPS ${peakTpsJump.toFixed(1)}x · fluxo sustentado em ${flowSustainPct}% da onda).`;
    }

    return {
      entryPrice: entry,
      stopPrice: stop,
      liq1Price: liq1,
      mfePct,
      mfeR,
      maePct,
      maeR,
      barsToBe,
      holdBars,
      peakTpsJump: Number(peakTpsJump.toFixed(2)),
      flowSustainPct,
      exitReason,
      whyOutcome,
      outcome
    };
  }

  /**
   * PILAR A: Varre o gráfico de trás para frente localizando todas as Grandes Explosões
   * e recua exatamente até a Vela Raiz da Impulsão (t0) na saída da base limpa.
   */
  function mineReverseMegaWaveRoots(features, tf = '15m') {
    if (!Array.isArray(features) || features.length < 30) return [];
    const symbol = normSym(features[0].symbol || 'BTCUSDT');
    const minWavePct = getMinMegaWavePctForTf(tf);
    const roots = [];
    const occupiedUntilIdx = { val: 8 };

    for (let i = 10; i < features.length - 4; i++) {
      if (i < occupiedUntilIdx.val) continue;
      const f = features[i];

      // Deve partir próximo da base limpa (não no meio de uma pernada já esticada) e ser vela compradora/reclaim
      if (f.close < f.open || (f.distFromBaseAtr || 0) > 2.25) continue;

      const structuralFloor = Math.min(f.low, f.low4 || f.low) - f.atr * 0.35;
      let peakHigh = f.high;
      let peakIdx = i;
      let violatedFloorBeforeWave = false;

      const lookAhead = Math.min(features.length - 1, i + 120);
      for (let k = i + 1; k <= lookAhead; k++) {
        const fk = features[k];
        // Se violar a base antes de andar +3%, esta vela i ainda não era a raiz limpa t0
        const curGainPct = ((peakHigh - f.close) / f.close) * 100;
        if (curGainPct < 3.0 && fk.close < structuralFloor) {
          violatedFloorBeforeWave = true;
          break;
        }
        if (fk.high > peakHigh) {
          peakHigh = fk.high;
          peakIdx = k;
        }
        // Encerra a medição daquela onda se devolver mais de 45% do ganho após já ter explodido
        if (curGainPct >= minWavePct && (peakHigh - fk.close) > (peakHigh - f.close) * 0.48) {
          break;
        }
      }

      if (violatedFloorBeforeWave) continue;
      const totalExpansionPct = ((peakHigh - f.close) / f.close) * 100;
      if (totalExpansionPct < minWavePct) continue;

      // Refinamento Reverso t0: verifica entre [i, min(peakIdx-1, i+4)] qual foi o candle exato do disparo (maior salto TPS/deslocamento sem violar a base)
      let rootIdx = i;
      let bestLaunchScore = -999;
      for (let r = i; r <= Math.min(peakIdx - 1, i + 4); r++) {
        const fr = features[r];
        const gainFromR = ((peakHigh - fr.close) / fr.close) * 100;
        if (gainFromR < minWavePct * 0.88 || fr.close < fr.open) continue;
        const launchScore =
          (fr.boxSweepReclaimUp ? 30 : 0) +
          (fr.rangeReleaseUp ? 25 : 0) +
          (fr.trueDisplacementUp ? 18 : 0) +
          Math.min(20, (fr.tpsJumpRatio || 1) * 8) +
          (fr.oiGreenBull ? 12 : 0) +
          (fr.lsrGreenBull ? 12 : 0) -
          (fr.distFromBaseAtr || 0) * 6;
        if (launchScore > bestLaunchScore) {
          bestLaunchScore = launchScore;
          rootIdx = r;
        }
      }

      const fRoot = features[rootIdx];
      const traj = traceForensicPostEntryTrajectory(features, rootIdx, 'LONG', null, 'WIN');
      const finalWavePct = Math.max(traj.mfePct, Number((((peakHigh - fRoot.close) / fRoot.close) * 100).toFixed(2)));
      const id = `${symbol}_${tf}_${fRoot.time}_LONG_MEGA_ROOT`;

      const slicePre = features.slice(Math.max(0, rootIdx - 5), rootIdx + 1);
      const preLaunchSnap = {
        coilBars: Math.max(...slicePre.map((x) => x.coilDurationBars || 0)),
        maxRangeLvl: Math.max(...slicePre.map((x) => Math.max(x.preMaxRangeLvl || 0, x.rangeLvl || 0))),
        hadBoxSweep: slicePre.some((x) => Boolean(x.boxSweepReclaimUp)),
        expBtcAtLaunch: Number((fRoot.expBtc || 0).toFixed(2)),
        tpsJumpAtLaunch: Number((fRoot.tpsJumpRatio || 1).toFixed(2)),
        cvdAtLaunchPct: Number((fRoot.cvdImb4Pct || 0).toFixed(2)),
        freeCorridorAtr: Number((fRoot.roomToResAtr || 2).toFixed(2))
      };

      roots.push({
        id,
        symbol,
        tf: String(tf).toLowerCase(),
        time: fRoot.time,
        side: 'LONG',
        kind: 'MEGA_ROOT',
        outcome: 'WIN',
        isGold: Boolean(state.patternsMap.get(id)?.isGold || finalWavePct >= 35),
        setupTag: fRoot.boxSweepReclaimUp ? `💎 RAIZ SWEEP +${finalWavePct.toFixed(0)}%` : `💎 RAIZ +${finalWavePct.toFixed(0)}%`,
        strategyName: 'Engenharia Reversa de Mega-Onda (t0)',
        entryPrice: fRoot.close,
        stopPrice: traj.stopPrice,
        liq1Price: traj.liq1Price,
        netPct: Number((finalWavePct * 0.72 - 0.15).toFixed(2)),
        mfePct: finalWavePct,
        mfeR: traj.mfeR,
        maePct: traj.maePct,
        maeR: traj.maeR,
        barsToBe: traj.barsToBe,
        holdBars: Math.max(1, peakIdx - rootIdx),
        peakTpsJump: traj.peakTpsJump,
        flowSustainPct: traj.flowSustainPct,
        exitReason: traj.exitReason,
        whyEntered: buildSixEntryReasons(features, rootIdx, 'LONG'),
        whyOutcome: traj.whyOutcome,
        preLaunchSnap,
        vec16: encodeFeatureToDna16(fRoot, 'LONG'),
        savedAt: Date.now()
      });

      // Avança além do pico inicial para não registrar 5 velas seguidas da mesma pernada como raízes duplicadas
      occupiedUntilIdx.val = Math.max(rootIdx + 6, Math.min(peakIdx, rootIdx + 22));
    }

    return roots;
  }

  /**
   * Converte todos os sinais de backtest (Wins & Losses/Traps) em Registros Forenses Completos p/ o Banco Gigante
   */
  function convertSignalsToForensicRecords(features, signals, tf = '15m', strategyName = 'Ignição & Surf') {
    if (!Array.isArray(features) || !Array.isArray(signals)) return [];
    const symbol = normSym(features[0]?.symbol || 'BTCUSDT');
    const idxByTime = new Map();
    features.forEach((f, idx) => idxByTime.set(f.time, idx));

    const out = [];
    for (const sig of signals) {
      if (!sig || sig.outcome === 'OPEN') continue;
      const idx = Number.isFinite(sig.idx) ? sig.idx : idxByTime.get(sig.time);
      if (!Number.isFinite(idx) || !features[idx]) continue;

      const f0 = features[idx];
      const side = sig.side || 'LONG';
      const id = `${symbol}_${tf}_${f0.time}_${side}_TRADE`;
      const traj = traceForensicPostEntryTrajectory(features, idx, side, {
        entry: sig.entry,
        stop: sig.stop,
        liq1: sig.liq1
      }, sig.outcome);

      out.push({
        id,
        symbol,
        tf: String(tf).toLowerCase(),
        time: f0.time,
        side,
        kind: sig.outcome === 'LOSS' ? 'TRAP_STOP' : 'STRATEGY_TRADE',
        outcome: sig.outcome,
        isGold: Boolean(state.patternsMap.get(id)?.isGold || (sig.outcome === 'WIN' && traj.mfePct >= 25)),
        setupTag: sig.setupTag || 'IGN',
        strategyName,
        entryPrice: sig.entry || f0.close,
        stopPrice: sig.stop || traj.stopPrice,
        liq1Price: sig.liq1 || traj.liq1Price,
        netPct: Number.isFinite(sig.resultPct) ? sig.resultPct : (sig.outcome === 'WIN' ? traj.mfePct * 0.6 : -traj.maePct),
        mfePct: traj.mfePct,
        mfeR: traj.mfeR,
        maePct: traj.maePct,
        maeR: traj.maeR,
        barsToBe: traj.barsToBe,
        holdBars: traj.holdBars,
        peakTpsJump: traj.peakTpsJump,
        flowSustainPct: traj.flowSustainPct,
        exitReason: traj.exitReason,
        whyEntered: buildSixEntryReasons(features, idx, side),
        whyOutcome: traj.whyOutcome,
        preLaunchSnap: {
          coilBars: f0.coilDurationBars || 0,
          maxRangeLvl: Math.max(f0.preMaxRangeLvl || 0, f0.rangeLvl || 0),
          hadBoxSweep: Boolean(side === 'LONG' ? f0.boxSweepReclaimUp : f0.boxSweepRejectDown),
          expBtcAtLaunch: Number((f0.expBtc || 0).toFixed(2)),
          tpsJumpAtLaunch: Number((f0.tpsJumpRatio || 1).toFixed(2)),
          cvdAtLaunchPct: Number((f0.cvdImb4Pct || 0).toFixed(2)),
          freeCorridorAtr: Number(((side === 'LONG' ? f0.roomToResAtr : f0.roomToSupAtr) || 2).toFixed(2))
        },
        vec16: encodeFeatureToDna16(f0, side),
        savedAt: Date.now()
      });
    }
    return out;
  }

  /* =========================================================================
   * 5. PILAR C — CONSULTA WEIGHTED k-NN (🧠 BOOST OURO + ⛔ VETO MEMÓRIA)
   * ========================================================================= */
  function evaluateFeatureAgainstVault(feature, side = 'LONG', excludeSymbol = '', excludeTimeSec = 0) {
    if (!feature) {
      return {
        verdict: 'NEUTRAL',
        scoreDelta: 0,
        maxSimilarityPct: 0,
        weightedWinRatePct: 0,
        twins: [],
        summaryLine: 'Sem dados da vela atual.'
      };
    }

    const queryVec = encodeFeatureToDna16(feature, side);
    const candidates = [];

    state.patternsMap.forEach((rec) => {
      if (rec.side !== side) return;
      // Anti-vazamento: ignora o próprio candle ou vizinhos imediatos (+/- 4h) da mesma moeda
      if (excludeSymbol && rec.symbol === excludeSymbol && Math.abs((rec.time || 0) - excludeTimeSec) <= 14400) {
        return;
      }
      const sim = computeWeightedSimilarityPct(queryVec, rec.vec16);
      if (sim >= 55) {
        candidates.push({ rec, sim });
      }
    });

    if (candidates.length < 3) {
      return {
        verdict: 'BUILDING_SAMPLE',
        scoreDelta: 0,
        maxSimilarityPct: candidates[0]?.sim || 0,
        weightedWinRatePct: 0,
        queryVec,
        twins: candidates.slice(0, 3).map((c) => formatTwinSummary(c.rec, c.sim)),
        summaryLine: `Banco Neural acumulando casos (${state.patternsMap.size} padrões salvos).`
      };
    }

    candidates.sort((a, b) => (b.sim + (b.rec.isGold ? 2.5 : 0)) - (a.sim + (a.rec.isGold ? 2.5 : 0)));
    const topK = candidates.slice(0, KNN_K);

    let winWeight = 0;
    let lossWeight = 0;
    let megaGoldHits = 0;
    let highSimTrapHits = 0;
    let avgMfeWinners = 0;
    let winCnt = 0;

    for (const item of topK) {
      const r = item.rec;
      const baseW = Math.pow(item.sim / 100, 3) * (r.isGold ? 2.0 : 1.0); // ⭐ Padrão Ouro tem 2x Peso!
      if (r.outcome === 'WIN' || r.kind === 'MEGA_ROOT') {
        winWeight += baseW;
        avgMfeWinners += (r.mfePct || r.netPct || 0);
        winCnt++;
        if (item.sim >= SIMILARITY_THRESHOLD_PCT && (r.kind === 'MEGA_ROOT' || r.isGold || (r.mfePct || 0) >= 15)) {
          megaGoldHits++;
        }
      } else if (r.outcome === 'LOSS') {
        lossWeight += baseW;
        if (item.sim >= SIMILARITY_THRESHOLD_PCT) {
          highSimTrapHits++;
        }
      } else {
        winWeight += baseW * 0.35;
      }
    }

    const totW = Math.max(1e-9, winWeight + lossWeight);
    const weightedWinRatePct = Math.round((winWeight / totW) * 100);
    const weightedLossRatePct = 100 - weightedWinRatePct;
    const maxSim = topK[0].sim;
    const meanWavePct = winCnt > 0 ? Number((avgMfeWinners / winCnt).toFixed(1)) : 0;
    const twins = topK.slice(0, 4).map((c) => formatTwinSummary(c.rec, c.sim));

    // 1. ESCUDO ANTI-TRAP (⛔ VETO MEMÓRIA)
    if (maxSim >= SIMILARITY_THRESHOLD_PCT && highSimTrapHits >= 2 && weightedLossRatePct >= 60) {
      const topTrap = topK.find((x) => x.rec.outcome === 'LOSS') || topK[0];
      return {
        verdict: 'TRAP_VETO',
        scoreDelta: -18,
        maxSimilarityPct: maxSim,
        weightedWinRatePct,
        meanWavePct,
        queryVec,
        twins,
        trapReason: topTrap.rec.exitReason || 'Falso rompimento / Absorção no topo',
        summaryLine: `⛔ VETO MEMÓRIA: ${maxSim}% idêntico a ${highSimTrapHits} falsos rompimentos que stoparam (${topTrap.rec.symbol} ${topTrap.rec.tf.toUpperCase()}: ${topTrap.rec.exitReason}).`
      };
    }

    // 2. ACELERADOR DE PADRÃO OURO (🧠 BOOST OURO)
    if (maxSim >= SIMILARITY_THRESHOLD_PCT && weightedWinRatePct >= 66 && (megaGoldHits >= 1 || weightedWinRatePct >= 76)) {
      const bestTwin = topK.find((x) => x.rec.outcome === 'WIN' || x.rec.kind === 'MEGA_ROOT') || topK[0];
      const boostPts = Math.min(14, Math.round(6 + (maxSim - 80) * 0.4 + (bestTwin.rec.isGold ? 3 : 0)));
      return {
        verdict: 'GOLD_BOOST',
        scoreDelta: boostPts,
        maxSimilarityPct: maxSim,
        weightedWinRatePct,
        meanWavePct,
        queryVec,
        twins,
        summaryLine: `🧠 BOOST OURO (+${boostPts}pts): ${maxSim}% idêntico à raiz de +${(bestTwin.rec.mfePct || bestTwin.rec.netPct || 0).toFixed(1)}% em ${bestTwin.rec.symbol} (${bestTwin.rec.tf.toUpperCase()}) · Win Banco: ${weightedWinRatePct}%.`
      };
    }

    return {
      verdict: 'NEUTRAL_MATCH',
      scoreDelta: weightedWinRatePct >= 62 ? 3 : (weightedWinRatePct <= 40 ? -6 : 0),
      maxSimilarityPct: maxSim,
      weightedWinRatePct,
      meanWavePct,
      queryVec,
      twins,
      summaryLine: `🧬 Memória Neural: Sim. máx ${maxSim}% (${weightedWinRatePct}% acerto nos ${topK.length} casos mais próximos).`
    };
  }

  function formatTwinSummary(rec, simPct) {
    return {
      id: rec.id,
      symbol: rec.symbol,
      tf: rec.tf,
      time: rec.time,
      similarityPct: simPct,
      isGold: Boolean(rec.isGold),
      kind: rec.kind,
      outcome: rec.outcome,
      mfePct: rec.mfePct,
      netPct: rec.netPct,
      exitReason: rec.exitReason
    };
  }

  /* =========================================================================
   * 6. INGESTÃO COMPLETA DE UM GRÁFICO (CHAMADO EM "🤖 LER COM IA" E NO ROBÔ)
   * ========================================================================= */
  async function ingestChartAndEvaluate(ctx = {}) {
    const engine = typeof globalThis !== 'undefined' ? globalThis.EncryptosBacktestEngine : null;
    const symbol = normSym(ctx.symbol || 'BTCUSDT');
    const tf = String(ctx.tf || '15m').toLowerCase();

    let features = Array.isArray(ctx.features) && ctx.features.length ? ctx.features : null;
    let signals = Array.isArray(ctx.signals) ? ctx.signals : null;
    let strategyName = ctx.strategyName || 'Ignição & Surf';

    if (!features && engine && Array.isArray(ctx.candles) && ctx.candles.length >= 35) {
      const opt = engine.runFullOptimization({
        symbol,
        tf,
        mode: ctx.mode || 'IGNITION_LONG',
        candles: ctx.candles,
        btcCandles: ctx.btcCandles || [],
        oiPoints: ctx.oiPoints || [],
        lsrPoints: ctx.lsrPoints || [],
        fundingRate: ctx.fundingRate ?? null,
        timelineRows: ctx.timelineRows || [],
        eassetsSnapshot: ctx.eassetsCoin || ctx.eassetsSnapshot || null,
        respectPanelMaster: true
      });
      if (opt && opt.ok) {
        features = opt.features;
        if (!signals && opt.best) {
          signals = opt.best.signals;
          strategyName = opt.best.strategy?.name || strategyName;
        }
      }
    }

    if (!Array.isArray(features) || features.length < 30) {
      return null;
    }

    // 1. Minera todas as Raízes de Mega-Ondas (Pilar A) + todos os Trades/Stops (Pilar B)
    const megaRoots = mineReverseMegaWaveRoots(features, tf);
    const tradeRecords = signals ? convertSignalsToForensicRecords(features, signals, tf, strategyName) : [];
    const combinedBatch = [...megaRoots, ...tradeRecords];

    const newlyAdded = await savePatternsBatchToIdb(combinedBatch);
    if (combinedBatch.length > 0) {
      pushHighValuePatternsToCloud(combinedBatch).catch(() => {});
    }

    // 2. Consulta Weighted k-NN para a vela atual ao vivo (Pilar C)
    const lastFeat = features[features.length - 1];
    const side = ctx.side || 'LONG';
    const evalRes = evaluateFeatureAgainstVault(lastFeat, side, symbol, lastFeat.time);

    state.activeCoinSym = symbol;
    state.activeCoinTf = tf;
    state.lastChartRoots = megaRoots;
    state.lastChartTradeCases = tradeRecords;
    state.lastChartEval = {
      symbol,
      tf,
      newlyAdded,
      rootsCount: megaRoots.length,
      tradesCount: tradeRecords.length,
      evalRes
    };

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
    return {
      total,
      coinsCount: coinsSet.size,
      megaRoots,
      goldCount,
      wins,
      traps
    };
  }

  /* =========================================================================
   * 7. INTEGRAÇÃO VISUAL COM O CHART.HTML (MARCADORES 💎 + CLIQUE NA VELA + DOSSIÊ)
   * ========================================================================= */
  function getActiveChartContext() {
    const bridgeSnap = typeof window !== 'undefined' ? window.__EQ_CHART_BRIDGE__?.getState?.() : null;
    if (bridgeSnap && Array.isArray(bridgeSnap.candles) && bridgeSnap.candles.length) {
      return bridgeSnap;
    }
    const sym = normSym(
      document.getElementById('sym-input')?.value ||
      (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('symbol') : '') ||
      'BTCUSDT'
    );
    const activeTfBtn = document.querySelector('#tf-bar button.text-\\[\\#00d992\\], #tf-bar button.font-bold');
    const tf = activeTfBtn?.getAttribute('data-tf') || '15m';
    const candles = (typeof window !== 'undefined' && Array.isArray(window.__EQ_MAIN_CANDLES__))
      ? window.__EQ_MAIN_CANDLES__
      : [];
    return { symbol: sym, tf, candles };
  }

  function refreshChartRootMarkers() {
    if (typeof window === 'undefined') return;
    const extraMarkers = [];
    if (state.plotMegaRoots && Array.isArray(state.lastChartRoots) && state.lastChartRoots.length) {
      for (const rootRec of state.lastChartRoots) {
        extraMarkers.push({
          time: rootRec.time,
          position: 'belowBar',
          color: rootRec.isGold ? '#f5b700' : '#c084fc',
          shape: 'circle',
          text: rootRec.isGold
            ? `⭐ OURO +${rootRec.mfePct.toFixed(0)}%`
            : `💎 RAIZ +${rootRec.mfePct.toFixed(0)}%`
        });
      }
    }
    window.__EQ_EXTRA_NEURAL_MARKERS__ = extraMarkers;
    if (typeof window.__EQ_REFRESH_MERGED_MARKERS__ === 'function') {
      window.__EQ_REFRESH_MERGED_MARKERS__();
    }

    const btn = document.getElementById('btn-ind-mega-roots');
    if (btn) {
      const cnt = state.lastChartRoots.length;
      btn.textContent = `💎 Raízes +25%${cnt ? ` (${cnt})` : ''}`;
      btn.className = state.plotMegaRoots
        ? 'px-2.5 py-1 rounded-xl border bg-[#c084fc]/20 text-[#e9d5ff] border-[#c084fc]/55 font-bold transition'
        : 'px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] hover:text-white transition';
    }
  }

  /**
   * Localiza o registro forense de uma vela clicada (com tolerância de +/- 1 candle para toque no iPhone!)
   * ou constrói na hora caso o modo "Inspecionar Qualquer Vela" esteja ativo.
   */
  async function handleMainChartCandleClick(clickedTime) {
    if (!Number.isFinite(clickedTime)) return;
    // Respeita o modo ML Vela original quando a aba ML estiver focada
    const mlPanelOpen = !document.getElementById('side-panel-ml')?.classList.contains('hidden');
    if (mlPanelOpen && !state.plotMegaRoots) return;

    const ctx = getActiveChartContext();
    const sym = normSym(ctx.symbol || state.activeCoinSym || 'BTCUSDT');
    const tf = String(ctx.tf || state.activeCoinTf || '15m').toLowerCase();
    const candles = ctx.candles || [];
    const tfSecMap = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
    const toleranceSec = tfSecMap[tf] || 900;

    // Se ainda não minerou o gráfico aberto, minera silenciosamente agora
    if ((state.activeCoinSym !== sym || state.activeCoinTf !== tf) && candles.length >= 35) {
      await ingestChartAndEvaluate(ctx);
    }

    // Procura primeiro match exato ou a +/- 1 vela (ideal para toque de dedo no iPhone!)
    const localPool = [
      ...(state.lastChartRoots || []),
      ...(state.lastChartTradeCases || [])
    ];
    // Inclui também padrões já salvos no banco para esta moeda+TF
    state.patternsMap.forEach((p) => {
      if (p.symbol === sym && p.tf === tf && !localPool.some((x) => x.id === p.id)) {
        localPool.push(p);
      }
    });

    let bestMatch = localPool.find((p) => p.time === clickedTime);
    if (!bestMatch) {
      const nearby = localPool
        .filter((p) => Math.abs(p.time - clickedTime) <= toleranceSec)
        .sort((a, b) => Math.abs(a.time - clickedTime) - Math.abs(b.time - clickedTime));
      bestMatch = nearby[0] || null;
    }

    if (bestMatch) {
      openForensicDossierModal(bestMatch);
      return;
    }

    // Se o usuário ativou "Inspecionar Qualquer Vela" no card, gera dossiê forense sob demanda p/ qualquer candle!
    if (state.inspectAnyCandle && candles.length >= 35 && window.EncryptosBacktestEngine) {
      const feats = window.EncryptosBacktestEngine.buildFeatureMatrix(ctx);
      const idx = feats.findIndex((f) => f.time === clickedTime);
      if (idx >= 8) {
        const f0 = feats[idx];
        const side = f0.close >= f0.open ? 'LONG' : 'SHORT';
        const traj = traceForensicPostEntryTrajectory(feats, idx, side, null, null);
        const adHocRec = {
          id: `${sym}_${tf}_${f0.time}_${side}_INSPECT`,
          symbol: sym,
          tf,
          time: f0.time,
          side,
          kind: traj.mfePct >= getMinMegaWavePctForTf(tf) ? 'MEGA_ROOT' : 'AD_HOC_CANDLE',
          outcome: traj.outcome,
          isGold: Boolean(state.patternsMap.get(`${sym}_${tf}_${f0.time}_${side}_INSPECT`)?.isGold),
          setupTag: `INSPEÇÃO ${tf.toUpperCase()}`,
          strategyName: 'Inspeção Forense Manual da Vela',
          entryPrice: f0.close,
          stopPrice: traj.stopPrice,
          liq1Price: traj.liq1Price,
          netPct: Number((traj.outcome === 'LOSS' ? -traj.maePct - 0.15 : traj.mfePct * 0.6 - 0.15).toFixed(2)),
          mfePct: traj.mfePct,
          mfeR: traj.mfeR,
          maePct: traj.maePct,
          maeR: traj.maeR,
          barsToBe: traj.barsToBe,
          holdBars: traj.holdBars,
          peakTpsJump: traj.peakTpsJump,
          flowSustainPct: traj.flowSustainPct,
          exitReason: traj.exitReason,
          whyEntered: buildSixEntryReasons(feats, idx, side),
          whyOutcome: traj.whyOutcome,
          vec16: encodeFeatureToDna16(f0, side),
          savedAt: Date.now()
        };
        await savePatternsBatchToIdb([adHocRec]);
        openForensicDossierModal(adHocRec);
      }
    }
  }

  function openForensicDossierModal(rec) {
    if (!rec || typeof document === 'undefined') return;
    state.activeDossierId = rec.id;

    let modal = document.getElementById('eq-forensic-dossier-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-forensic-dossier-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,0.84);backdrop-filter:blur(7px);display:flex;align-items:flex-end;justify-content:center;padding:10px;';
      modal.className = 'font-mono sm:items-center';
      document.body.appendChild(modal);
      modal.addEventListener('click', (ev) => {
        if (ev.target === modal) modal.style.display = 'none';
      });
    }

    // Busca Gêmeos Históricos desta vela no Banco Gigante
    const simNeighbors = [];
    state.patternsMap.forEach((other) => {
      if (other.id === rec.id || other.side !== rec.side) return;
      if (other.symbol === rec.symbol && Math.abs(other.time - rec.time) <= 14400) return;
      const sim = computeWeightedSimilarityPct(rec.vec16, other.vec16);
      if (sim >= 65) simNeighbors.push({ other, sim });
    });
    simNeighbors.sort((a, b) => b.sim - a.sim);
    const topTwins = simNeighbors.slice(0, 3);

    const dtStr = new Date(rec.time * 1000).toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit'
    });
    const isWin = rec.outcome === 'WIN' || rec.kind === 'MEGA_ROOT';
    const isLoss = rec.outcome === 'LOSS';
    const badgeCls = rec.kind === 'MEGA_ROOT'
      ? 'bg-[#c084fc]/20 text-[#e9d5ff] border-[#c084fc]/55'
      : isWin
        ? 'bg-[#00d992]/20 text-[#00d992] border-[#00d992]/50'
        : isLoss
          ? 'bg-[#ff4d6d]/20 text-[#ff4d6d] border-[#ff4d6d]/50'
          : 'bg-[#38bdf8]/20 text-[#38bdf8] border-[#38bdf8]/50';

    const outcomeTitle = rec.kind === 'MEGA_ROOT'
      ? `💎 VELA RAIZ DE MEGA-ONDA (+${rec.mfePct}%)`
      : isWin
        ? `✅ TRADE VENCEDOR (+${rec.netPct}% Líq. · Pico +${rec.mfePct}%)`
        : isLoss
          ? `🛑 STOP / ARMADILHA MAPEADA (${rec.netPct}%)`
          : `🛡️ PROTEGIDO EM BREAK-EVEN (${rec.netPct}%)`;

    modal.innerHTML = `
      <div class="w-full max-w-2xl max-h-[90dvh] bg-[#11161d] border border-[#c084fc]/55 rounded-2xl p-4 flex flex-col gap-3 shadow-2xl text-xs text-[#edf2f7] overflow-hidden">
        <!-- Cabeçalho do Dossiê -->
        <div class="flex items-start justify-between gap-2 border-b border-[#202938] pb-2.5">
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${badgeCls}">${outcomeTitle}</span>
              ${rec.isGold ? '<span class="px-2 py-0.5 rounded-lg bg-[#f5b700]/20 text-[#fde047] border border-[#f5b700]/50 text-[10px] font-extrabold">⭐ PADRÃO OURO (2x PESO)</span>' : ''}
            </div>
            <h3 class="text-sm font-extrabold text-white truncate">
              ${escapeHtml(rec.symbol)} • ${escapeHtml(rec.tf.toUpperCase())} • ${dtStr} (${rec.side})
            </h3>
            <div class="text-[10.5px] text-[#7c8b9e]">
              Entrada: <strong class="text-white">$${fmtPrice(rec.entryPrice)}</strong> ·
              Stop: <strong class="text-[#ff4d6d]">$${fmtPrice(rec.stopPrice)}</strong> ·
              Liq 1 (BE): <strong class="text-[#38bdf8]">$${fmtPrice(rec.liq1Price)}</strong>
            </div>
          </div>
          <button id="eq-dossier-close" type="button" class="shrink-0 w-8 h-8 rounded-xl bg-[#171e28] hover:bg-[#202938] text-[#7c8b9e] hover:text-white font-bold">✕</button>
        </div>

        <!-- Corpo Rolável -->
        <div class="flex-1 overflow-y-auto clean-scroll space-y-3 pr-1">
          <!-- KPIs Pós-Entrada (MAE, Liq 1 BE, MFE, Duração) -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2">
              <span class="text-[9.5px] text-[#7c8b9e] block">Calor Suportado (MAE)</span>
              <strong class="text-xs text-[#ff4d6d]">-${rec.maePct ?? 0}% (${rec.maeR ?? 0}R)</strong>
            </div>
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2">
              <span class="text-[9.5px] text-[#7c8b9e] block">Tempo até Liq 1 (BE)</span>
              <strong class="text-xs text-[#38bdf8]">${rec.barsToBe !== null && rec.barsToBe !== undefined ? `${rec.barsToBe} vela(s)` : 'Não bateu'}</strong>
            </div>
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2">
              <span class="text-[9.5px] text-[#7c8b9e] block">Extensão Onda (MFE)</span>
              <strong class="text-xs text-[#00d992]">+${rec.mfePct ?? 0}% (${rec.mfeR ?? 0}R)</strong>
            </div>
            <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2">
              <span class="text-[9.5px] text-[#7c8b9e] block">Duração do Surf</span>
              <strong class="text-xs text-[#f5b700]">${rec.holdBars ?? 1} velas</strong>
            </div>
          </div>

          <!-- Bloco 1: Por que iniciou o trade (6 Motivos da Microestrutura em t-5..t0) -->
          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-3 space-y-1.5">
            <div class="text-[11px] font-extrabold text-[#38bdf8]">🔬 1. POR QUE INICIOU NA VELA RAIZ (FOTOGRAFIA t-5 ➔ t0)</div>
            <div class="space-y-1 text-[11px] text-[#edf2f7] leading-relaxed">
              ${(rec.whyEntered || []).map((line) => `<div>• ${escapeHtml(line)}</div>`).join('')}
            </div>
          </div>

          <!-- Bloco 2: Por que venceu (ou por que stopou) + Motivo da Saída -->
          <div class="bg-[#090c10] border ${isLoss ? 'border-[#ff4d6d]/40' : 'border-[#00d992]/40'} rounded-xl p-3 space-y-1.5">
            <div class="text-[11px] font-extrabold ${isLoss ? 'text-[#ff4d6d]' : 'text-[#00d992]'}">
              🏁 2. ${isLoss ? 'ANATOMIA DO STOP (POR QUE FALHOU — ESCUDO ANTI-TRAP)' : 'ANATOMIA DA VITÓRIA & MOTIVO EXATO DA SAÍDA'}
            </div>
            <div class="text-[11px] text-white font-semibold">Motivo de Saída: <span class="text-[#f5b700]">${escapeHtml(rec.exitReason || '--')}</span></div>
            <p class="text-[11px] text-[#edf2f7] leading-relaxed">${escapeHtml(rec.whyOutcome || '')}</p>
          </div>

          <!-- Bloco 3: Vetor DNA 16D Normalizado (Top Motores Causais) -->
          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-3 space-y-2">
            <div class="text-[11px] font-extrabold text-[#e9d5ff]">🧬 3. ASSINATURA DO VETOR DNA (16 DIMENSÕES NORMALIZADAS)</div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
              ${DNA_DIMENSIONS.slice(0, 8).map((dim, j) => {
                const v = Number(rec.vec16?.[j] || 0);
                const col = v >= 0.25 ? 'text-[#00d992]' : v <= -0.25 ? 'text-[#ff4d6d]' : 'text-[#7c8b9e]';
                return `<div class="bg-[#11161d] border border-[#202938] rounded-lg px-2 py-1">
                  <span class="text-[9px] text-[#7c8b9e] block truncate">${escapeHtml(dim.label)}</span>
                  <strong class="${col}">${v >= 0 ? '+' : ''}${v.toFixed(2)} <small class="text-[#7c8b9e]">(w=${dim.weight})</small></strong>
                </div>`;
              }).join('')}
            </div>
          </div>

          <!-- Bloco 4: Gêmeos Históricos no Banco Gigante -->
          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-3 space-y-1.5">
            <div class="text-[11px] font-extrabold text-[#f5b700]">👯 4. GÊMEOS HISTÓRICOS MAIS IDÊNTICOS NO BANCO NEURAL</div>
            ${
              topTwins.length
                ? topTwins.map(({ other, sim }) => `
                  <div class="flex items-center justify-between bg-[#11161d] border border-[#202938] rounded-lg px-2.5 py-1.5 text-[10.5px]">
                    <span>
                      <strong class="text-[#38bdf8]">${sim}% idêntico</strong> a
                      <strong class="text-white">${escapeHtml(other.symbol)}</strong> (${other.tf.toUpperCase()})
                      ${other.isGold ? '⭐' : ''}
                    </span>
                    <strong class="${other.outcome === 'LOSS' ? 'text-[#ff4d6d]' : 'text-[#00d992]'}">
                      ${other.outcome === 'LOSS' ? `STOP (${other.netPct}%)` : `ONDA +${other.mfePct}%`}
                    </strong>
                  </div>
                `).join('')
                : '<div class="text-[10.5px] text-[#7c8b9e]">Abra e leia mais moedas com "🤖 Ler com IA" para cruzar gêmeos entre ativos diferentes!</div>'
            }
          </div>
        </div>

        <!-- Rodapé: Botão ⭐ Destacar Padrão Ouro (2x Peso) -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[#202938] pt-2.5">
          <span class="text-[10px] text-[#7c8b9e]">Banco Global: <strong class="text-white">${state.patternsMap.size}</strong> padrões salvos</span>
          <div class="flex items-center gap-2">
            <button id="eq-dossier-gold-btn" type="button" class="px-3.5 py-2 rounded-xl font-extrabold text-xs transition ${
              rec.isGold
                ? 'bg-[#f5b700] text-[#090c10] shadow-lg'
                : 'bg-[#f5b700]/20 hover:bg-[#f5b700]/30 border border-[#f5b700]/55 text-[#fde047]'
            }">
              ${rec.isGold ? '⭐ Padrão Ouro Ativo (2x Peso)' : '⭐ Destacar Padrão Ouro (2x Peso)'}
            </button>
          </div>
        </div>
      </div>
    `;

    modal.style.display = 'flex';
    document.getElementById('eq-dossier-close').onclick = () => { modal.style.display = 'none'; };
    document.getElementById('eq-dossier-gold-btn').onclick = async () => {
      const nowGold = await toggleGoldPattern(rec.id);
      showVaultToast(
        nowGold
          ? `⭐ ${rec.symbol} destacado como Padrão Ouro (2x Peso na IA + Nuvem)!`
          : `Padrão Ouro removido de ${rec.symbol}.`,
        'ok'
      );
      openForensicDossierModal(state.patternsMap.get(rec.id));
    };
  }

  /* =========================================================================
   * 8. EXPLORADOR DO BANCO GIGANTE (BACKUP .JSON, FILTRO OURO/TRAPS & SYNC)
   * ========================================================================= */
  function openVaultExplorerModal() {
    if (typeof document === 'undefined') return;
    let modal = document.getElementById('eq-vault-explorer-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-vault-explorer-modal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,0.85);backdrop-filter:blur(7px);display:flex;align-items:center;justify-content:center;padding:12px;';
      modal.className = 'font-mono';
      document.body.appendChild(modal);
      modal.addEventListener('click', (ev) => {
        if (ev.target === modal) modal.style.display = 'none';
      });
    }

    const stats = getVaultStats();
    const list = Array.from(state.patternsMap.values())
      .sort((a, b) => (Number(b.isGold) - Number(a.isGold)) || ((b.mfePct || 0) - (a.mfePct || 0)))
      .slice(0, 60);

    modal.innerHTML = `
      <div class="w-full max-w-2xl max-h-[88dvh] bg-[#11161d] border border-[#38bdf8]/50 rounded-2xl p-4 flex flex-col gap-3 shadow-2xl text-xs text-[#edf2f7]">
        <div class="flex items-center justify-between border-b border-[#202938] pb-2.5">
          <div>
            <h3 class="text-sm font-extrabold text-[#e9d5ff]">🧠 Banco Neural Gigante (IndexedDB + Firebase)</h3>
            <p class="text-[10.5px] text-[#7c8b9e]">
              ${stats.total} padrões (${stats.coinsCount} moedas) · 💎 ${stats.megaRoots} Raízes Mega-Onda · ⭐ ${stats.goldCount} Ouro · 🛑 ${stats.traps} Armadilhas
            </p>
          </div>
          <button id="eq-vexp-close" type="button" class="w-8 h-8 rounded-xl bg-[#171e28] text-[#7c8b9e] hover:text-white font-bold">✕</button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 bg-[#090c10] border border-[#202938] rounded-xl p-2.5 text-[11px]">
          <div class="flex items-center gap-2">
            <span class="text-[#7c8b9e]">Limiar Raiz:</span>
            <select id="eq-vexp-thr" class="bg-[#11161d] border border-[#202938] rounded-lg px-2 py-1 text-white font-bold outline-none">
              <option value="AUTO" ${state.rootThresholdMode === 'AUTO' ? 'selected' : ''}>Auto por TF</option>
              <option value="15" ${state.rootThresholdMode === '15' ? 'selected' : ''}>≥ +15%</option>
              <option value="25" ${state.rootThresholdMode === '25' ? 'selected' : ''}>≥ +25%</option>
              <option value="40" ${state.rootThresholdMode === '40' ? 'selected' : ''}>≥ +40%</option>
            </select>
          </div>
          <div class="flex items-center gap-1.5">
            <button id="eq-vexp-cloud" type="button" class="px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/45 text-[#38bdf8] font-bold">☁️ Sync Firebase</button>
            <button id="eq-vexp-export" type="button" class="px-2.5 py-1.5 rounded-lg bg-[#00d992]/15 border border-[#00d992]/45 text-[#00d992] font-bold">⬇️ Backup .JSON</button>
          </div>
        </div>

        <div id="eq-vexp-list" class="flex-1 overflow-y-auto clean-scroll space-y-1.5">
          ${
            list.length
              ? list.map((p) => `
                <div data-open-dossier="${escapeHtml(p.id)}" class="cursor-pointer bg-[#090c10] hover:bg-[#171e28] border border-[#202938] rounded-xl px-3 py-2 flex items-center justify-between gap-2 transition">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      ${p.isGold ? '<span>⭐</span>' : ''}
                      <strong class="text-white">${escapeHtml(p.symbol)}</strong>
                      <span class="text-[10px] text-[#38bdf8]">${p.tf.toUpperCase()}</span>
                      <span class="text-[10px] text-[#7c8b9e]">${new Date(p.time * 1000).toLocaleDateString('pt-BR')}</span>
                    </div>
                    <div class="text-[10px] text-[#7c8b9e] truncate">${escapeHtml(p.exitReason || p.setupTag || '')}</div>
                  </div>
                  <strong class="${p.outcome === 'LOSS' ? 'text-[#ff4d6d]' : 'text-[#00d992]'} shrink-0">
                    ${p.outcome === 'LOSS' ? `STOP ${p.netPct}%` : `+${p.mfePct}% (${p.mfeR}R)`}
                  </strong>
                </div>
              `).join('')
              : '<div class="text-center text-[#7c8b9e] py-8">Clique em "🤖 Ler com IA" em suas moedas para popular o Banco Neural!</div>'
          }
        </div>
      </div>
    `;

    modal.style.display = 'flex';
    document.getElementById('eq-vexp-close').onclick = () => { modal.style.display = 'none'; };
    document.getElementById('eq-vexp-thr').onchange = async (ev) => {
      state.rootThresholdMode = ev.target.value || 'AUTO';
      const ctx = getActiveChartContext();
      if (ctx.candles?.length >= 35) await ingestChartAndEvaluate(ctx);
      openVaultExplorerModal();
    };
    document.getElementById('eq-vexp-cloud').onclick = async (ev) => {
      ev.target.textContent = '⏳...';
      const res = await syncVaultWithCloud(true);
      showVaultToast(res.ok ? `☁️ Firebase sincronizado (${res.total} padrões no banco)!` : '⚠️ Verifique sua conexão Nuvem.', res.ok ? 'ok' : 'err');
      openVaultExplorerModal();
    };
    document.getElementById('eq-vexp-export').onclick = () => {
      const dump = JSON.stringify({
        schema: 'encryptos.neural.vault.v1',
        exportedAt: new Date().toISOString(),
        count: state.patternsMap.size,
        patterns: Array.from(state.patternsMap.values())
      }, null, 2);
      const blob = new Blob([dump], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `encryptos_neural_vault_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      showVaultToast(`⬇️ ${state.patternsMap.size} padrões exportados em .JSON!`, 'ok');
    };
    document.getElementById('eq-vexp-list')?.addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-open-dossier]');
      if (!row) return;
      const rec = state.patternsMap.get(row.getAttribute('data-open-dossier'));
      if (rec) {
        modal.style.display = 'none';
        openForensicDossierModal(rec);
      }
    });
  }

  /* =========================================================================
   * 9. CARD "🧠 MEMÓRIA NEURAL & RAIZ DE MEGA-ONDAS" NO SIDEBAR DO CHART.HTML
   * ========================================================================= */
  function ensureToolbarRootsButton() {
    if (typeof document === 'undefined' || document.getElementById('btn-ind-mega-roots')) return;
    const flipBtn = document.getElementById('btn-ind-flip');
    if (!flipBtn || !flipBtn.parentElement) return;

    const btn = document.createElement('button');
    btn.id = 'btn-ind-mega-roots';
    btn.type = 'button';
    btn.title = 'Plota diamantes nas Velas Raiz (t0) das grandes impulsões (+15% / +25% a +100%). Toque no diamante para abrir o Dossiê Forense!';
    btn.className = 'px-2.5 py-1 rounded-xl border bg-[#090c10] text-[#7c8b9e] border-[#202938] hover:text-white transition';
    btn.textContent = '💎 Raízes +25%';
    btn.onclick = async () => {
      state.plotMegaRoots = !state.plotMegaRoots;
      if (state.plotMegaRoots) {
        const ctx = getActiveChartContext();
        if (ctx.candles?.length >= 35 && (state.activeCoinSym !== normSym(ctx.symbol) || !state.lastChartRoots.length)) {
          await ingestChartAndEvaluate(ctx);
        }
      }
      refreshChartRootMarkers();
      renderSidebarNeuralCard();
      if (state.plotMegaRoots) {
        showVaultToast(`💎 ${state.lastChartRoots.length} Vela(s) Raiz plotadas! Toque em qualquer seta/diamante no gráfico p/ abrir o Dossiê Forense.`, 'ok');
      }
    };
    flipBtn.insertAdjacentElement('afterend', btn);
  }

  function renderSidebarNeuralCard() {
    if (typeof document === 'undefined') return;
    ensureToolbarRootsButton();

    const sideAi = document.getElementById('side-panel-ai');
    if (!sideAi) return;

    let card = document.getElementById('eq-neural-vault-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'eq-neural-vault-card';
      card.className = 'bg-[#090c10] border border-[#c084fc]/45 rounded-2xl p-3 space-y-2.5 shadow-lg font-mono text-[11px]';
      sideAi.insertBefore(card, sideAi.firstChild);
    }

    const stats = getVaultStats();
    const ev = state.lastChartEval?.evalRes;
    const verdict = ev?.verdict || 'IDLE';

    let verdictBadge = `<span class="px-2 py-0.5 rounded-lg bg-[#171e28] text-[#7c8b9e] text-[10px] font-bold">AGUARDANDO LEITURA</span>`;
    let borderTone = 'border-[#c084fc]/45';
    if (verdict === 'GOLD_BOOST') {
      verdictBadge = `<span class="px-2 py-0.5 rounded-lg bg-[#00d992]/20 text-[#00d992] border border-[#00d992]/50 text-[10px] font-extrabold">🧠 BOOST OURO (+${ev.scoreDelta}pts)</span>`;
      borderTone = 'border-[#00d992]/65';
    } else if (verdict === 'TRAP_VETO') {
      verdictBadge = `<span class="px-2 py-0.5 rounded-lg bg-[#ff4d6d]/20 text-[#ff4d6d] border border-[#ff4d6d]/50 text-[10px] font-extrabold">⛔ VETO MEMÓRIA (TRAP)</span>`;
      borderTone = 'border-[#ff4d6d]/65';
    } else if (verdict === 'NEUTRAL_MATCH' || verdict === 'BUILDING_SAMPLE') {
      verdictBadge = `<span class="px-2 py-0.5 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] border border-[#38bdf8]/40 text-[10px] font-bold">🧬 ${ev.maxSimilarityPct}% SIMILAR</span>`;
    }

    card.className = `bg-[#090c10] border ${borderTone} rounded-2xl p-3 space-y-2.5 shadow-lg font-mono text-[11px]`;

    const twinsHtml = (ev?.twins && ev.twins.length)
      ? `<div class="space-y-1 pt-1 border-t border-[#202938]">
          <div class="text-[9.5px] uppercase text-[#7c8b9e] font-bold">Gêmeos Históricos Mais Próximos (k-NN 16D):</div>
          ${ev.twins.slice(0, 3).map((tw) => `
            <button type="button" data-nv-twin="${escapeHtml(tw.id)}" class="w-full flex items-center justify-between bg-[#11161d] hover:bg-[#171e28] border border-[#202938] rounded-lg px-2 py-1 text-[10px] text-left transition">
              <span class="truncate">
                <strong class="text-[#38bdf8]">${tw.similarityPct}%</strong> ·
                <strong class="text-white">${escapeHtml(tw.symbol)}</strong> (${tw.tf.toUpperCase()}) ${tw.isGold ? '⭐' : ''}
              </span>
              <strong class="${tw.outcome === 'LOSS' ? 'text-[#ff4d6d]' : 'text-[#00d992]'} shrink-0 ml-1">
                ${tw.outcome === 'LOSS' ? `STOP ${tw.netPct}%` : `+${tw.mfePct}%`}
              </strong>
            </button>
          `).join('')}
        </div>`
      : '';

    card.innerHTML = `
      <div class="flex items-center justify-between gap-1.5">
        <strong class="text-[#e9d5ff] text-[11px]">🧠 Memória Neural &amp; Mega-Ondas</strong>
        ${verdictBadge}
      </div>

      <div class="grid grid-cols-3 gap-1.5 text-center text-[10px]">
        <div class="bg-[#11161d] border border-[#202938] rounded-lg p-1.5">
          <span class="text-[9px] text-[#7c8b9e] block">Banco DNA</span>
          <strong class="text-white">${stats.total}</strong>
        </div>
        <div class="bg-[#11161d] border border-[#202938] rounded-lg p-1.5">
          <span class="text-[9px] text-[#7c8b9e] block">Raízes / Ouro</span>
          <strong class="text-[#f5b700]">${stats.megaRoots} / ⭐${stats.goldCount}</strong>
        </div>
        <div class="bg-[#11161d] border border-[#202938] rounded-lg p-1.5">
          <span class="text-[9px] text-[#7c8b9e] block">Traps Veto</span>
          <strong class="text-[#ff4d6d]">${stats.traps}</strong>
        </div>
      </div>

      <div class="text-[10.5px] text-[#edf2f7] leading-snug">
        ${escapeHtml(ev?.summaryLine || 'Toque em "🤖 Ler com IA" (ou Minerar Raízes) para extrair as impulsões deste gráfico e consultar os Gêmeos Históricos.')}
      </div>

      ${twinsHtml}

      <div class="flex flex-wrap items-center gap-1.5 pt-1">
        <button type="button" data-nv-toggle-roots="1" class="flex-1 py-1.5 px-2 rounded-xl border text-[10px] font-extrabold transition ${
          state.plotMegaRoots
            ? 'bg-[#c084fc]/25 text-[#e9d5ff] border-[#c084fc]/60'
            : 'bg-[#171e28] text-[#edf2f7] border-[#202938] hover:border-[#c084fc]/50'
        }">
          💎 Plotar Raízes (${state.lastChartRoots.length})
        </button>
        <button type="button" data-nv-mine-now="1" class="py-1.5 px-2.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/45 text-[#00d992] font-extrabold text-[10px] transition">
          ⚡ Minerar
        </button>
        <button type="button" data-nv-open-bank="1" title="Abrir Banco Neural Completo" class="py-1.5 px-2 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] text-[#38bdf8] font-bold text-[10px]">
          🗂️
        </button>
      </div>

      <label class="flex items-center gap-1.5 text-[10px] text-[#7c8b9e] cursor-pointer pt-0.5">
        <input type="checkbox" data-nv-any-candle="1" ${state.inspectAnyCandle ? 'checked' : ''} class="accent-[#c084fc]" />
        <span>Toque em qualquer vela abre Dossiê Forense (além das setas/💎)</span>
      </label>
    `;

    card.onclick = async (evClick) => {
      const twinBtn = evClick.target.closest('[data-nv-twin]');
      if (twinBtn) {
        const rec = state.patternsMap.get(twinBtn.getAttribute('data-nv-twin'));
        if (rec) openForensicDossierModal(rec);
        return;
      }
      if (evClick.target.closest('[data-nv-toggle-roots]')) {
        document.getElementById('btn-ind-mega-roots')?.click();
        return;
      }
      if (evClick.target.closest('[data-nv-mine-now]')) {
        const ctx = getActiveChartContext();
        if (!ctx.candles || ctx.candles.length < 35) {
          showVaultToast('Aguarde os candles carregarem no gráfico.', 'err');
          return;
        }
        const res = await ingestChartAndEvaluate(ctx);
        if (res) {
          showVaultToast(`🧠 +${res.newlyAdded} novos padrões (${res.rootsCount} raízes + ${res.tradesCount} trades) salvos no Banco Neural!`, 'ok');
        }
        return;
      }
      if (evClick.target.closest('[data-nv-open-bank]')) {
        openVaultExplorerModal();
      }
    };

    card.onchange = (evChg) => {
      if (evChg.target.matches('[data-nv-any-candle]')) {
        state.inspectAnyCandle = Boolean(evChg.target.checked);
      }
    };
  }

  function installChartDomIntegration() {
    if (typeof document === 'undefined' || state.observerInstalled) return;
    state.observerInstalled = true;

    ensureToolbarRootsButton();
    renderSidebarNeuralCard();

    // 1. Dispara automaticamente quando o usuário clica em "🤖 Ler com IA"
    document.getElementById('btn-run-ai')?.addEventListener('click', () => {
      setTimeout(async () => {
        const ctx = getActiveChartContext();
        if (ctx.candles?.length >= 35) {
          await ingestChartAndEvaluate(ctx);
        }
      }, 420);
    });

    // 2. Mantém o Card Neural sempre no topo de #side-panel-ai quando o chart.html re-renderizar a aba IA
    const sideAi = document.getElementById('side-panel-ai');
    if (sideAi && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => {
        if (!document.getElementById('eq-neural-vault-card')) {
          renderSidebarNeuralCard();
        }
      });
      obs.observe(sideAi, { childList: true });
    }

    // 3. Escuta cliques nos candles capturados pelo hook do LightweightCharts
    window.addEventListener('eq:main-chart-click', (ev) => {
      const param = ev?.detail;
      if (param && param.time) {
        handleMainChartCandleClick(Number(param.time));
      }
    });

    // 4. Quando novos candles carregam (troca de moeda ou TF), limpa marcadores antigos e recalcula se Raízes estiver ON
    window.addEventListener('eq:main-candles-updated', () => {
      setTimeout(async () => {
        const ctx = getActiveChartContext();
        const sym = normSym(ctx.symbol);
        const tf = String(ctx.tf || '15m').toLowerCase();
        if (sym !== state.activeCoinSym || tf !== state.activeCoinTf) {
          state.lastChartRoots = [];
          state.lastChartTradeCases = [];
          state.lastChartEval = null;
          refreshChartRootMarkers();
          renderSidebarNeuralCard();
          if (state.plotMegaRoots && ctx.candles?.length >= 35) {
            await ingestChartAndEvaluate(ctx);
          }
        }
      }, 220);
    });
  }

  /* =========================================================================
   * 10. INICIALIZAÇÃO AUTOMÁTICA (INDEXEDDB + FIREBASE + CHART PRO)
   * ========================================================================= */
  async function bootNeuralVault() {
    await hydrateFromIndexedDb();
    if (typeof document !== 'undefined') {
      installChartDomIntegration();
    }
    syncVaultWithCloud(false).then((res) => {
      if (res.imported > 0) renderSidebarNeuralCard();
    }).catch(() => {});
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootNeuralVault);
    } else {
      bootNeuralVault();
    }
  } else {
    hydrateFromIndexedDb();
  }

  return {
    VERSION: '1.0.0',
    IDB_NAME,
    DNA_DIMENSIONS,
    encodeFeatureToDna16,
    computeWeightedSimilarityPct,
    mineReverseMegaWaveRoots,
    convertSignalsToForensicRecords,
    traceForensicPostEntryTrajectory,
    evaluateFeatureAgainstVault,
    ingestChartAndEvaluate,
    toggleGoldPattern,
    syncVaultWithCloud,
    getVaultStats,
    openForensicDossierModal,
    openVaultExplorerModal
  };
});
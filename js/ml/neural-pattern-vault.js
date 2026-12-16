/**
 * ENCRYPTOS QUANT v5 — COFRE FORENSE NEURAL 16D, WEIGHTED k-NN & AUTÓPSIA DE VELA
 * Arquivo Oficial: js/ml/neural-pattern-vault.js (v2.1.0)
 * Global / Node:   window.EncryptosNeuralVault
 * Padrão UMD / IIFE Zero-Build • Safari iOS Safe • Stealth Carbono • Zero Override CDN
 *
 * Responsabilidades:
 *  1. Codifica cada vela nos 16 Índices Canônicos (vec16) via EncryptosFeature16;
 *  2. Calcula similaridade Weighted k-NN 16D via EncryptosPatternScorer (foco em Raízes +20% a +100%
 *     com penalidade anti-esticada e anti-trap);
 *  3. Armazena até 28.000 padrões no IndexedDB (EncryptosNeuralVaultDB_v1) + cache local
 *     (eq_forensic_ml_bank_v1) + sincronia Firebase (/encryptos_v5/neural_pattern_vault.json);
 *  4. Instala o hook NEURAL_16D_MEGA_40_50 em EncryptosBacktestEngine (__neural16DHooked = true);
 *  5. Renderiza #eq-neural-hover-pill, #eq-neural-hover-hud, marcadores 💎 (__EQ_EXTRA_NEURAL_MARKERS__)
 *     e o scanner 🏆 Melhor TF (1m/5m/15m/1H/4H pós-0,15% custos) no chart.html.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosNeuralVault = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosNeuralVault = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '2.1.0';
  var IDB_NAME = 'EncryptosNeuralVaultDB_v1';
  var IDB_STORE = 'patterns16d';
  var MAX_VAULT_PATTERNS = 28000;
  var LS_FAST_BANK_KEY = 'eq_forensic_ml_bank_v1';
  var DNA_VAULT_KEY = 'eq_tv_saved_dna_v1';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var ROUNDTRIP_COST_PCT = 0.15;

  // 16 Índices Canônicos Invioláveis do Ecossistema Encryptos Quant v5
  var DNA_DIMENSIONS = [
    { idx: 0,  key: 'OI_Fluxo',              label: 'OI Dinheiro Novo',     weight: 2.40 },
    { idx: 1,  key: 'LSR_Squeeze',           label: 'LSR Short Squeeze',    weight: 2.25 },
    { idx: 2,  key: 'Compressao_R3_R5',      label: 'Causa Range R3–R5',    weight: 2.20 },
    { idx: 3,  key: 'Salto_TPS_HFT',         label: 'Salto HFT (TPS)',      weight: 2.15 },
    { idx: 4,  key: 'CVD_Agressor_4v',       label: 'CVD Taker 4 Velas',    weight: 2.05 },
    { idx: 5,  key: 'Forca_vs_BTC',          label: 'Força EXP_BTC / HL',   weight: 2.00 },
    { idx: 6,  key: 'Sweep_Reload_LPS',      label: 'Spring / Reload LPS',  weight: 1.85 },
    { idx: 7,  key: 'Saida_Caixa_SOS',       label: 'Saída Limpa SOS',      weight: 1.80 },
    { idx: 8,  key: 'Fechamento_AntiTrap',   label: 'Sem Pavio Trap >42%',  weight: 1.65 },
    { idx: 9,  key: 'Proximidade_Base_ATR',  label: 'Colado na Base (ATR)', weight: 1.55 },
    { idx: 10, key: 'Aceleracao_EXP_USD',    label: 'Aceleração EXP USD',   weight: 1.40 },
    { idx: 11, key: 'RSI_Saudavel',          label: 'RSI Raiz (48–68)',     weight: 1.35 },
    { idx: 12, key: 'Regime_BTC_Seguro',     label: 'BTC & Funding OK',     weight: 1.35 },
    { idx: 13, key: 'Ima_vs_Vacuo_Liquidez', label: 'Corredor ≥1.25R',      weight: 1.35 },
    { idx: 14, key: 'Expansao_Volume',       label: 'Expansão de Volume',   weight: 1.20 },
    { idx: 15, key: 'Alinhamento_EMAs',      label: 'Alinhamento EMAs',     weight: 1.15 }
  ];

  var TOTAL_WEIGHT = DNA_DIMENSIONS.reduce(function (acc, d) { return acc + d.weight; }, 0);

  var IS_COMPACT_MOBILE = !!(root && typeof root.matchMedia === 'function' && root.matchMedia('(max-width: 767px)').matches);

  var state = {
    mode: IS_COMPACT_MOBILE ? 'OFF' : 'SIGNALS', // 'SIGNALS' | 'ALL' | 'OFF'
    patterns: [],
    byId: new Map(),
    forensicByTime: new Map(),
    lockedTime: null,
    hudHovered: false,
    hideTimer: null,
    lastCloudSyncTs: 0,
    symbol: 'SOLUSDT',
    tf: '15m'
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS & ENCODER / SCORER 16D (COM FALLBACK p/ TESTES VM)
   * ========================================================================= */
  function clamp(v, lo, hi) {
    var minV = lo === undefined ? -1 : lo;
    var maxV = hi === undefined ? 1 : hi;
    var n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return n < minV ? minV : (n > maxV ? maxV : Number(n.toFixed(4)));
  }

  function tanhSafe(x) {
    var n = Number(x) || 0;
    if (typeof Math.tanh === 'function') return Math.tanh(n);
    var e2 = Math.exp(2 * clamp(n, -10, 10));
    return (e2 - 1) / (e2 + 1);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return 'SOLUSDT';
    if (!s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s;
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toFixed(1);
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function lsGet(key, fb) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return fb;
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function lsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function toast(msg, tone) {
    if (root && root.__EQ_CHART_BRIDGE__ && typeof root.__EQ_CHART_BRIDGE__.toast === 'function') {
      root.__EQ_CHART_BRIDGE__.toast(msg, tone || 'ok');
      return;
    }
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    var wrap = document.getElementById('toast-wrap');
    if (!wrap || typeof document.createElement !== 'function') return;
    var el = document.createElement('div');
    var cls = tone === 'err' ? 'badge-bad' : (tone === 'warn' ? 'badge-warn' : 'badge-great');
    el.className = 'pointer-events-auto px-3 py-2 rounded-xl bg-terminal-900 border shadow-xl font-mono text-[11px] font-bold ' + cls;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { try { el.remove(); } catch (_) {} }, 3100);
  }

  var featureMod = (root && root.EncryptosFeature16) || null;
  var scorerMod = (root && root.EncryptosPatternScorer) || null;

  var encodeDna16 = (featureMod && typeof featureMod.createDnaEncoder === 'function')
    ? featureMod.createDnaEncoder({ clamp: clamp, tanhSafe: tanhSafe })
    : function fallbackEncodeDna16(f, side) {
        if (!f || typeof f !== 'object') return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        var isLong = side !== 'SHORT';
        var dir = isLong ? 1 : -1;
        var rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
        var expBtc = f.symbol === 'BTCUSDT' ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
        var rsi = Number(f.rsi) || 50;
        return [
          clamp(((isLong ? f.oiGreenBull : f.oiGreenBear) ? 0.68 : -0.45) + (f.cvdBullConfirmed && isLong ? 0.22 : 0)),
          clamp(((isLong ? f.lsrGreenBull : f.lsrGreenBear) ? 0.72 : -0.45) + (f.negativeFundingSqueeze && isLong ? 0.22 : 0)),
          clamp(((rng - 2) / 3) * 0.85),
          clamp(tanhSafe(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
          clamp(tanhSafe(((Number(f.cvdImb4Pct) || 0) * dir) / 5.5) * 0.72 + ((isLong ? f.flowPersistenceBull : f.flowPersistenceBear) ? 0.28 : -0.20)),
          clamp(tanhSafe((expBtc * dir) / 4.5) + (isLong && f.heldHigherLowVsBtc ? 0.25 : 0)),
          clamp((f.wyckoffReaccumSweepLps ? 0.92 : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.85 : -0.15))),
          clamp((f.rangeReleaseUp && !f.inDecisionZone ? 0.78 : (f.inDecisionZone ? -0.45 : 0))),
          clamp((isLong ? f.noBullRejectWick : f.noBearRejectWick) ? 0.60 : -0.65),
          clamp(1.0 - ((Number(f.distFromBaseAtr) || 1.4) / 2.2)),
          clamp(tanhSafe(((Number(f.exp) || 0) * dir) / 5.0)),
          clamp(isLong ? ((rsi >= 48 && rsi <= 68) ? 0.85 : (rsi > 73 ? -0.90 : 0.20)) : ((rsi <= 52 && rsi >= 30) ? 0.85 : -0.40)),
          clamp(((isLong ? f.btcRegimeOkBull : f.btcRegimeOkBear) && (isLong ? f.fundingSafeBull : f.fundingSafeBear)) ? 0.75 : -0.65),
          clamp(f.liquidityVacuumTop ? -0.90 : tanhSafe(((Number(f.roomToResAtr) || 2) - 1.30) / 1.8)),
          clamp(tanhSafe(((Number(f.volRatio) || 1) - 1.0) / 1.1)),
          clamp(((Number(f.ema) || 0) * dir) / 6)
        ];
      };

  var computeSimilarityPct = (scorerMod && typeof scorerMod.createVaultScorer === 'function')
    ? scorerMod.createVaultScorer({ DNA_DIMENSIONS: DNA_DIMENSIONS, TOTAL_WEIGHT: TOTAL_WEIGHT, clamp: clamp })
    : function fallbackSimilarityPct(vecA, vecB) {
        if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
        var dot = 0, nA = 0, nB = 0, sq = 0;
        for (var j = 0; j < 16; j++) {
          var w = DNA_DIMENSIONS[j].weight;
          var a = Number(vecA[j]) || 0;
          var b = Number(vecB[j]) || 0;
          dot += w * a * b;
          nA += w * a * a;
          nB += w * b * b;
          sq += w * (a - b) * (a - b);
        }
        var den = Math.sqrt(nA) * Math.sqrt(nB);
        var cos01 = (1 + (den > 1e-9 ? clamp(dot / den, -1, 1) : 0)) / 2;
        var dist01 = Math.exp(-1.28 * Math.sqrt(sq / TOTAL_WEIGHT));
        return Number(clamp((0.56 * cos01 + 0.44 * dist01) * 100, 0, 99.9).toFixed(1));
      };

  /* =========================================================================
   * 2. PERSISTÊNCIA HÍBRIDA: INDEXEDDB (28K) + LOCALSTORAGE + FIREBASE
   * ========================================================================= */
  function openVaultIdb() {
    return new Promise(function (resolve) {
      if (typeof indexedDB === 'undefined' || !indexedDB) { resolve(null); return; }
      try {
        var req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (_) {
        resolve(null);
      }
    });
  }

  function upsertPatternInMemory(rec) {
    if (!rec || !rec.id || !Array.isArray(rec.vec16) || rec.vec16.length !== 16) return false;
    state.byId.set(rec.id, rec);
    return true;
  }

  function rebuildPatternsArray() {
    var arr = Array.from(state.byId.values());
    arr.sort(function (a, b) { return (Number(b.time) || 0) - (Number(a.time) || 0); });
    if (arr.length > MAX_VAULT_PATTERNS) {
      arr = arr.slice(0, MAX_VAULT_PATTERNS);
      state.byId.clear();
      arr.forEach(function (r) { state.byId.set(r.id, r); });
    }
    state.patterns = arr;
  }

  async function loadVaultFromStorage() {
    var fast = lsGet(LS_FAST_BANK_KEY, null);
    if (fast && Array.isArray(fast.samples)) {
      fast.samples.forEach(function (s) {
        if (s && s.id && Array.isArray(s.vec16) && s.vec16.length === 16) {
          upsertPatternInMemory(s);
        }
      });
    }
    var db = await openVaultIdb();
    if (db) {
      await new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readonly');
          var req = tx.objectStore(IDB_STORE).getAll();
          req.onsuccess = function () {
            (req.result || []).forEach(upsertPatternInMemory);
            resolve();
          };
          req.onerror = function () { resolve(); };
        } catch (_) { resolve(); }
      });
    }
    rebuildPatternsArray();
  }

  async function persistBatchToVault(batch) {
    if (!Array.isArray(batch) || !batch.length) return 0;
    var added = 0;
    batch.forEach(function (r) {
      if (upsertPatternInMemory(r)) added++;
    });
    if (!added) return 0;
    rebuildPatternsArray();

    // Mantém espelho compacto de 220 amostras p/ leitura instantânea no boot e no signals-db.html
    lsSet(LS_FAST_BANK_KEY, {
      version: 2,
      updatedAt: Date.now(),
      samples: state.patterns.slice(0, 220)
    });

    var db = await openVaultIdb();
    if (db) {
      await new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readwrite');
          var st = tx.objectStore(IDB_STORE);
          batch.forEach(function (r) {
            if (r && r.id && Array.isArray(r.vec16) && r.vec16.length === 16) st.put(r);
          });
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
        } catch (_) { resolve(); }
      });
    }

    syncVaultWithFirebase(false);
    return added;
  }

  function getFbConn() {
    var cfg = (root && root.EncryptosCloudSync && root.EncryptosCloudSync.getConfig && root.EncryptosCloudSync.getConfig()) || lsGet(CLOUD_CFG_KEY, {}) || {};
    var url = String(cfg.dbUrl || cfg.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) url = DEFAULT_FB_URL;
    var sec = String(cfg.authSecret || cfg.secret || cfg.auth || '').trim();
    return { url: url, sec: sec, enabled: cfg.enabled !== false };
  }

  async function syncVaultWithFirebase(pullFirst) {
    if (typeof fetch !== 'function') return;
    var conn = getFbConn();
    if (!conn.enabled) return;
    var now = Date.now();
    if (!pullFirst && now - state.lastCloudSyncTs < 35000) return;
    state.lastCloudSyncTs = now;
    var authQ = conn.sec ? ('?auth=' + encodeURIComponent(conn.sec)) : '';
    var endpoint = conn.url + '/encryptos_v5/neural_pattern_vault.json' + authQ;

    try {
      if (pullFirst) {
        var r = await fetch(endpoint, { cache: 'no-store' });
        if (r.ok) {
          var remote = await r.json();
          if (remote && Array.isArray(remote.samples)) {
            remote.samples.forEach(upsertPatternInMemory);
            rebuildPatternsArray();
          }
        }
        return;
      }
      if (state.patterns.length > 0) {
        await fetch(endpoint, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            schema: 'encryptos.neural.vault.v21',
            updatedAt: now,
            count: state.patterns.length,
            samples: state.patterns.slice(0, 260)
          })
        });
      }
    } catch (_) {}
  }

  /* =========================================================================
   * 3. WEIGHTED k-NN 16D & HOOK OFICIAL NO MOTOR (NEURAL_16D_MEGA_40_50)
   * ========================================================================= */
  function evaluateKnn16D(featureRow, side) {
    var dir = side === 'SHORT' ? 'SHORT' : 'LONG';
    var vec = encodeDna16(featureRow, dir);

    var checks = [
      { ok: Boolean(featureRow && (featureRow.coiledFuel || Math.max(featureRow.preMaxRangeLvl || 0, featureRow.rangeLvl || 0) >= 3)), label: 'Causa R3–R5' },
      { ok: Boolean(featureRow && featureRow.oiGreenBull && featureRow.lsrGreenBull), label: 'OI↑ + LSR↓' },
      { ok: Boolean(featureRow && (Number(featureRow.tpsJumpRatio) || 1) >= 1.30 && (Number(featureRow.cvdImb4Pct) || 0) >= 1.2), label: 'HFT + CVD' },
      { ok: Boolean(featureRow && (featureRow.symbol === 'BTCUSDT' || (Number(featureRow.expBtc) || 0) > 0 || featureRow.heldHigherLowVsBtc)), label: 'EXP_BTC > 0' },
      { ok: Boolean(featureRow && (Number(featureRow.distFromBaseAtr) || 0) <= 2.3 && (Number(featureRow.rsi) || 50) <= 68 && featureRow.noBullRejectWick), label: 'Raiz Anti-Topo' }
    ];
    var readyCount = checks.filter(function (c) { return c.ok; }).length;
    var priorPct = Math.round((readyCount / 5) * 92);

    if (!state.patterns.length) {
      return {
        vec16: vec,
        similarityPct: priorPct,
        expectedWavePct: readyCount >= 4 ? 24.0 : 8.5,
        trapRiskPct: featureRow && featureRow.rsi > 70 ? 68 : 14,
        nearestSymbol: null,
        readyCount: readyCount,
        checks: checks,
        totalSamples: 0
      };
    }

    var neighbors = [];
    var maxTrapSim = 0;
    var pool = state.patterns;
    var cap = Math.min(pool.length, 1600);

    for (var i = 0; i < cap; i++) {
      var s = pool[i];
      if (!s || (s.side && s.side !== dir)) continue;
      var sim = computeSimilarityPct(vec, s.vec16);
      if (s.label === 'TRAP_LOSS' || s.type === 'LOSS') {
        if (sim > maxTrapSim) maxTrapSim = sim;
      } else if (sim >= 52) {
        neighbors.push({ sim: sim, mfe: Number(s.mfePct) || 6, sym: s.symbol });
      }
    }

    neighbors.sort(function (a, b) { return b.sim - a.sim; });
    var topK = neighbors.slice(0, 7);
    var wSum = 0, simSum = 0, waveSum = 0;
    for (var k = 0; k < topK.length; k++) {
      var w = (topK[k].mfe >= 30 ? 2.6 : (topK[k].mfe >= 18 ? 1.8 : 1.0)) * (topK[k].sim / 100);
      wSum += w;
      simSum += topK[k].sim * w;
      waveSum += topK[k].mfe * w;
    }

    var knnSim = wSum > 0 ? (simSum / wSum) : priorPct;
    var blend = Math.min(0.80, state.patterns.length * 0.08);
    var trapPen = maxTrapSim >= 76 ? (maxTrapSim - 72) * 0.85 : 0;
    var finalSim = Math.round(clamp(priorPct * (1 - blend) + knnSim * blend - trapPen, 5, 99));

    return {
      vec16: vec,
      similarityPct: finalSim,
      expectedWavePct: Number((wSum > 0 ? (waveSum / wSum) : (readyCount >= 4 ? 22 : 7)).toFixed(1)),
      trapRiskPct: Math.round(maxTrapSim),
      nearestSymbol: topK[0] ? topK[0].sym : null,
      readyCount: readyCount,
      checks: checks,
      totalSamples: state.patterns.length
    };
  }

  function hookBacktestEngine() {
    var eng = root && root.EncryptosBacktestEngine;
    if (!eng || eng.__neural16DHooked) return Boolean(eng && eng.__neural16DHooked);

    if (typeof eng.getBaseRulesCatalog === 'function') {
      var origCatalog = eng.getBaseRulesCatalog.bind(eng);
      eng.getBaseRulesCatalog = function (symbol) {
        var cat = origCatalog(symbol) || { longRules: [], shortRules: [], all: [] };
        if (!Array.isArray(cat.longRules)) cat.longRules = [];
        if (!Array.isArray(cat.all)) cat.all = [];

        var exists = cat.longRules.some(function (r) { return r && r.id === 'NEURAL_16D_MEGA_40_50'; });
        if (!exists) {
          var neuralRule = {
            id: 'NEURAL_16D_MEGA_40_50',
            name: '💎 Cofre Neural 16D — Raiz Mega-Onda (+40% a +100%)',
            isLongOnly: true,
            defaultStopMode: 'STRUCTURAL',
            tags: ['Weighted k-NN 16D ≥ 72%', 'Raiz Anti-Esticada ≤ 2.3 ATR', '6 Pilares + Sem Pavio Trap'],
            check: function (f) {
              if (!f || f.close <= f.open) return null;
              if (!f.noBullRejectWick || !f.btcRegimeOkBull || !f.fundingSafeBull) return null;
              if ((Number(f.rsi) || 50) > 68 || (Number(f.distFromBaseAtr) || 0) > 2.3) return null;
              var res = evaluateKnn16D(f, 'LONG');
              return (res.similarityPct >= 72 && res.readyCount >= 4 && res.trapRiskPct < 78) ? 'LONG' : null;
            }
          };
          cat.longRules.unshift(neuralRule);
          cat.all.unshift(neuralRule);
        }
        return cat;
      };
    }

    if (typeof eng.evaluateLiveStatus === 'function') {
      var origLive = eng.evaluateLiveStatus.bind(eng);
      eng.evaluateLiveStatus = function (stratResult, features, ctx) {
        var live = origLive(stratResult, features, ctx) || {};
        try {
          if (Array.isArray(features) && features.length > 0) {
            var lastF = features[features.length - 1];
            live.neuralVault = evaluateKnn16D(lastF, 'LONG');
          }
        } catch (_) {}
        return live;
      };
    }

    eng.__neural16DHooked = true;
    return true;
  }

  /* =========================================================================
   * 4. AUTÓPSIA FORENSE VELA A VELA & MARCADORES 💎 NO SUPERGRÁFICO
   * ========================================================================= */
  function recomputeChartForensics() {
    state.forensicByTime.clear();
    var eng = root && root.EncryptosBacktestEngine;
    var snap = root && root.__EQ_CHART_BRIDGE__ && root.__EQ_CHART_BRIDGE__.getState && root.__EQ_CHART_BRIDGE__.getState();
    if (!eng || typeof eng.buildFeatureMatrix !== 'function' || !snap || !Array.isArray(snap.candles) || snap.candles.length < 35) return;

    state.symbol = normSym(snap.symbol);
    state.tf = String(snap.tf || '15m');
    var candles = snap.candles;

    var feats = eng.buildFeatureMatrix({
      symbol: state.symbol,
      tf: state.tf,
      candles: candles,
      btcCandles: snap.btcCandles || [],
      oiPoints: snap.oiPoints || [],
      lsrPoints: snap.lsrPoints || [],
      fundingRate: snap.fundingRate != null ? snap.fundingRate : null,
      eassetsSnapshot: snap.eassetsCoin || null,
      timelineRows: snap.timelineRows || []
    });

    var extraMarkers = [];
    var autoBatch = [];

    for (var i = 0; i < feats.length; i++) {
      var f = feats[i];
      if (!f) continue;

      var maxH = f.close, minBeforePeak = f.low, runMin = f.low, barsToPeak = 0;
      var horizon = Math.min(candles.length, i + 140);
      for (var k = i + 1; k < horizon; k++) {
        if (candles[k].low < runMin) runMin = candles[k].low;
        if (candles[k].high > maxH) {
          maxH = candles[k].high;
          minBeforePeak = runMin;
          barsToPeak = k - i;
        }
      }

      var mfePct = Number((((maxH - f.close) / Math.max(1e-9, f.close)) * 100 - ROUNDTRIP_COST_PCT).toFixed(2));
      var maePct = Number((((f.close - minBeforePeak) / Math.max(1e-9, f.close)) * 100).toFixed(2));
      var knn = evaluateKnn16D(f, 'LONG');
      var isRootMega = i < candles.length - 6 &&
        mfePct >= 16.0 && maePct <= 3.2 &&
        f.close > f.open && (Number(f.distFromBaseAtr) || 0) <= 2.2 && (Number(f.rsi) || 50) <= 67;

      state.forensicByTime.set(f.time, {
        f: f,
        tf: state.tf,
        mfePct: Math.max(0, mfePct),
        maePct: Math.max(0, maePct),
        barsToPeak: barsToPeak,
        knn: knn,
        isRootMega: isRootMega
      });

      if (isRootMega) {
        extraMarkers.push({
          time: f.time,
          position: 'belowBar',
          color: '#00ff88',
          shape: 'circle',
          text: (mfePct >= 35 ? '💎+' : '⭐+') + mfePct.toFixed(0) + '%'
        });

        var recId = state.symbol + '_' + state.tf + '_' + f.time;
        if (!state.byId.has(recId) && knn.readyCount >= 3) {
          autoBatch.push({
            id: recId,
            symbol: state.symbol,
            tf: state.tf,
            time: f.time,
            side: 'LONG',
            entry: f.close,
            mfePct: Math.max(0, mfePct),
            maePct: Math.max(0, maePct),
            netPct: Number((mfePct * 0.72).toFixed(2)),
            label: mfePct >= 35 ? 'MEGA_40_50' : 'MEGA_ROOT',
            vec16: knn.vec16
          });
        }
      }
    }

    if (autoBatch.length > 0) {
      persistBatchToVault(autoBatch);
    }

    if (root) {
      root.__EQ_EXTRA_NEURAL_MARKERS__ = state.mode === 'OFF' ? [] : extraMarkers.slice(-18);
      if (typeof root.__EQ_REFRESH_MERGED_MARKERS__ === 'function') {
        root.__EQ_REFRESH_MERGED_MARKERS__();
      }
    }
    updateHoverPillText();
  }

  function saveManualCandleTag(candleTime, isTrap) {
    var item = state.forensicByTime.get(candleTime);
    if (!item) return;
    var f = item.f;
    var rec = {
      id: state.symbol + '_' + state.tf + '_' + f.time,
      symbol: state.symbol,
      tf: state.tf,
      time: f.time,
      side: 'LONG',
      entry: f.close,
      mfePct: item.mfePct,
      maePct: item.maePct,
      netPct: isTrap ? -Math.max(1.5, item.maePct) : item.mfePct,
      type: isTrap ? 'LOSS' : 'WIN',
      label: isTrap ? 'TRAP_LOSS' : (item.mfePct >= 25 ? 'MEGA_40_50' : 'ROOT_WIN'),
      vec16: item.knn.vec16
    };
    persistBatchToVault([rec]).then(function () {
      updateHoverPillText();
      renderHoverHud(candleTime, true);
      toast(isTrap ? '🚫 Armadilha 16D registrada para veto futuro!' : '💎 Raiz 16D salva no Cofre Neural (' + state.patterns.length + ' padrões)!');
    });
  }

  /* =========================================================================
   * 5. HUD FLUTUANTE (#eq-neural-hover-pill / #eq-neural-hover-hud) & MELHOR TF
   * ========================================================================= */
  function updateHoverPillText() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    var pill = document.getElementById('eq-neural-hover-pill');
    if (!pill) return;
    var modeTxt = state.mode === 'SIGNALS' ? 'Raízes' : (state.mode === 'ALL' ? 'Todas' : 'OFF');
    pill.textContent = '🧬 16D (' + state.patterns.length + ') · ' + modeTxt;
  }

  function renderHoverHud(candleTime, locked) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    var hud = document.getElementById('eq-neural-hover-hud');
    if (!hud || state.mode === 'OFF') return;
    var item = state.forensicByTime.get(Number(candleTime));
    if (!item) return;

    if (state.mode === 'SIGNALS' && !item.isRootMega && item.knn.similarityPct < 70 && !locked) return;

    if (state.hideTimer) { clearTimeout(state.hideTimer); state.hideTimer = null; }
    var f = item.f, knn = item.knn;
    var dt = new Date(Number(candleTime) * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    var simCls = knn.similarityPct >= 75 ? 'sem-great' : (knn.similarityPct >= 60 ? 'sem-good' : 'sem-neutral');

    hud.classList.remove('hidden');
    hud.innerHTML =
      '<div class="flex items-center justify-between gap-2 border-b border-terminal-800 pb-1.5">' +
        '<div>' +
          '<strong class="text-[10.5px] text-white font-extrabold">🧬 AUTÓPSIA 16D ' + (locked ? '📌' : '') + '</strong>' +
          '<div class="text-[9.5px] text-[#8a8a95]">' + esc(state.symbol) + ' · ' + esc(state.tf.toUpperCase()) + ' · ' + esc(dt) + '</div>' +
        '</div>' +
        '<button type="button" id="eq-nhud-close" class="px-1.5 py-0.5 rounded bg-terminal-850 text-[#8a8a95] hover:text-white text-[10px]">✕</button>' +
      '</div>' +
      '<div class="grid grid-cols-2 gap-1.5 my-1.5 bg-terminal-950 border border-terminal-800 rounded-xl p-2 text-[10px] tabular-nums">' +
        '<div><span class="text-[#8a8a95] block">Match k-NN 16D</span><strong class="' + simCls + ' text-xs">' + knn.similarityPct + '%</strong> <span class="text-[#71717a]">(Trap ' + knn.trapRiskPct + '%)</span></div>' +
        '<div><span class="text-[#8a8a95] block">Onda Pós-Vela</span><strong class="sem-great text-xs">+' + item.mfePct.toFixed(1) + '%</strong> <span class="text-[#71717a]">(-' + item.maePct.toFixed(1) + '%)</span></div>' +
      '</div>' +
      '<div class="space-y-1 text-[9.8px] text-[#d4d4d8] tabular-nums">' +
        '<div class="flex justify-between"><span>Preço: <strong class="text-white">$' + fmtPx(f.close) + '</strong></span><span>Base: <strong>' + Number(f.distFromBaseAtr || 0).toFixed(1) + ' ATR</strong></span></div>' +
        '<div class="flex justify-between"><span>Fluxo: <strong class="' + (f.oiGreenBull ? 'sem-good' : 'sem-bad') + '">' + (f.oiGreenBull ? 'OI↑' : 'OI↓') + '</strong> · <strong class="' + (f.lsrGreenBull ? 'sem-good' : 'sem-bad') + '">' + (f.lsrGreenBull ? 'LSR↓' : 'LSR↑') + '</strong></span><span>RSI: <strong>' + Number(f.rsi || 50).toFixed(0) + '</strong></span></div>' +
        '<div class="flex justify-between"><span>HFT: <strong>' + Number(f.tpsJumpRatio || 1).toFixed(1) + 'x</strong></span><span>EXP_BTC: <strong class="' + ((f.expBtc || 0) >= 0 ? 'sem-good' : 'sem-warn') + '">' + (Number(f.expBtc || 0) >= 0 ? '+' : '') + Number(f.expBtc || 0).toFixed(1) + '</strong></span></div>' +
      '</div>' +
      '<div class="flex items-center gap-1.5 pt-2">' +
        '<button type="button" id="eq-nhud-win" class="flex-1 py-1.5 px-2 rounded-lg bg-[#00ff88] text-[#050506] font-extrabold text-[10px]">💎 Salvar Raiz</button>' +
        '<button type="button" id="eq-nhud-trap" class="py-1.5 px-2 rounded-lg badge-bad font-bold text-[10px]">🚫 Trap</button>' +
      '</div>';

    var bCls = document.getElementById('eq-nhud-close');
    if (bCls) bCls.onclick = function () { state.lockedTime = null; hud.classList.add('hidden'); };
    var bWin = document.getElementById('eq-nhud-win');
    if (bWin) bWin.onclick = function () { saveManualCandleTag(Number(candleTime), false); };
    var bTrp = document.getElementById('eq-nhud-trap');
    if (bTrp) bTrp.onclick = function () { saveManualCandleTag(Number(candleTime), true); };
  }

  async function fetchKlinesResilient(sym, tf, limit) {
    if (typeof fetch !== 'function') return [];
    var clean = normSym(sym);
    var urls = [
      { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 },
      { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 }
    ];
    if (/^1000[A-Z0-9]+USDT$/.test(clean)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(4) + '&interval=' + tf + '&limit=' + limit, m: 1000 });
    }
    for (var i = 0; i < urls.length; i++) {
      try {
        var r = await fetch(urls[i].u);
        if (!r.ok) continue;
        var arr = await r.json();
        if (Array.isArray(arr) && arr.length >= 45) {
          var mu = urls[i].m;
          return arr.map(function (k) {
            var o = +k[1] * mu, h = +k[2] * mu, l = +k[3] * mu, c = +k[4] * mu;
            var v = (+k[5] || 0) / mu, qv = +k[7] || (v * c);
            return { time: Math.floor(+k[0] / 1000), open: o, high: h, low: l, close: c, volume: qv, trades: +k[8] || 0, takerBuyVol: +k[10] || (qv * 0.52) };
          });
        }
      } catch (_) {}
    }
    return [];
  }

  async function openBestTfScannerModal() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    var eng = root && root.EncryptosBacktestEngine;
    if (!eng || typeof eng.runFullOptimization !== 'function') {
      toast('Motor de Backtest indisponível.', 'err');
      return;
    }
    var symInp = document.getElementById('sym-input');
    var sym = normSym((symInp && symInp.value) || state.symbol);

    var modal = document.getElementById('eq-neural-best-tf-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-neural-best-tf-modal';
      modal.className = 'fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 font-mono';
      modal.onclick = function (e) { if (e.target === modal) modal.classList.add('hidden'); };
      document.body.appendChild(modal);
    }
    modal.classList.remove('hidden');
    modal.innerHTML = '<div class="w-full max-w-lg bg-terminal-900 border border-terminal-700 rounded-t-3xl sm:rounded-2xl p-4 text-xs text-white">⏳ Testando <strong>' + esc(sym) + '</strong> em <strong>5m × 15m × 1H × 4H × 1m</strong> (Walk-Forward 70/30 OOS pós-0,15% custos)...</div>';

    var tfs = ['5m', '15m', '1h', '4h', '1m'];
    var results = (await Promise.all(tfs.map(async function (tf) {
      var pair = await Promise.all([
        fetchKlinesResilient(sym, tf, 360),
        sym === 'BTCUSDT' ? Promise.resolve([]) : fetchKlinesResilient('BTCUSDT', tf, 360)
      ]);
      var candles = pair[0];
      if (candles.length < 55) return null;
      var opt = eng.runFullOptimization({
        symbol: sym,
        tf: tf,
        mode: 'IGNITION_LONG',
        candles: candles,
        btcCandles: sym === 'BTCUSDT' ? candles : pair[1],
        config: { leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 8, totalCostPct: 0.0015 }
      });
      if (!opt || !opt.ok || !opt.best) return null;
      var st = opt.best.stats || {};
      var atrPct = opt.features.slice(-60).reduce(function (s, x) { return s + ((x.atr / Math.max(1e-9, x.close)) * 100); }, 0) / 60;
      var feePen = (tf === '1m' && atrPct < 0.38) ? -40 : 0;
      var rank = Number(((st.oosNetPct || 0) * 2.2 + (st.netReturnPct || 0) * 0.7 + Math.min(24, (st.maxWavePct || 0) * 0.6) - (st.maxDrawdownPct || 0) * 1.2 + feePen).toFixed(1));
      return { tf: tf, strat: opt.best.strategy.name, st: st, rank: rank };
    }))).filter(Boolean).sort(function (a, b) { return b.rank - a.rank; });

    modal.innerHTML =
      '<div class="w-full max-w-lg bg-terminal-900 border border-terminal-700 rounded-t-3xl sm:rounded-2xl p-4 space-y-3 shadow-2xl text-xs pb-[max(1rem,env(safe-area-inset-bottom))]">' +
        '<div class="flex items-center justify-between border-b border-terminal-800 pb-2">' +
          '<div><strong class="text-white text-sm">🏆 Melhor Timeframe — ' + esc(sym) + '</strong><div class="text-[10px] text-[#8a8a95]">Walk-Forward 30% OOS + Maior Onda pós-0,15%</div></div>' +
          '<button type="button" id="eq-ntf-close" class="w-8 h-8 rounded-xl bg-terminal-850 text-[#8a8a95] hover:text-white font-bold">✕</button>' +
        '</div>' +
        '<div class="space-y-2 max-h-[60dvh] overflow-y-auto clean-scroll tabular-nums">' +
          results.map(function (r, idx) {
            return '<div class="bg-terminal-950 border ' + (idx === 0 ? 'border-[#00ff88]/60' : 'border-terminal-800') + ' rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">' +
              '<div class="min-w-0 flex-1">' +
                '<div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded text-[10px] font-extrabold ' + (idx === 0 ? 'bg-[#00ff88] text-[#050506]' : 'bg-terminal-850 text-white') + '">' + (idx === 0 ? '🏆 ' : '') + esc(r.tf.toUpperCase()) + '</span><strong class="text-white truncate">' + esc(r.strat) + '</strong></div>' +
                '<div class="text-[10.5px] text-[#8a8a95] mt-1">Win <strong class="text-white">' + (r.st.winRate || 0) + '%</strong> · OOS <strong class="' + ((r.st.oosNetPct || 0) >= 0 ? 'sem-great' : 'sem-bad') + '">' + ((r.st.oosNetPct || 0) >= 0 ? '+' : '') + (r.st.oosNetPct || 0) + '%</strong> · Onda <strong class="sem-good">+' + (r.st.maxWavePct || 0) + '%</strong></div>' +
              '</div>' +
              '<button type="button" data-ntf-pick="' + esc(r.tf) + '" class="px-3 py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-[10.5px]">Abrir ' + esc(r.tf.toUpperCase()) + '</button>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>';

    var cBtn = document.getElementById('eq-ntf-close');
    if (cBtn) cBtn.onclick = function () { modal.classList.add('hidden'); };
    Array.prototype.forEach.call(modal.querySelectorAll('[data-ntf-pick]'), function (b) {
      b.onclick = function () {
        var tf = b.getAttribute('data-ntf-pick');
        modal.classList.add('hidden');
        if (root && root.__EQ_CHART_BRIDGE__ && typeof root.__EQ_CHART_BRIDGE__.setTf === 'function') {
          root.__EQ_CHART_BRIDGE__.setTf(tf);
          setTimeout(function () { if (root.__EQ_CHART_BRIDGE__.runAi) root.__EQ_CHART_BRIDGE__.runAi(); }, 900);
        }
      };
    });
  }

  function mountChartDomControls() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function' || typeof document.createElement !== 'function') return;

    var stage = document.getElementById('chart-stage');
    if (stage && !document.getElementById('eq-neural-hover-pill')) {
      var pill = document.createElement('button');
      pill.id = 'eq-neural-hover-pill';
      pill.type = 'button';
      pill.className = 'absolute z-20 font-mono font-bold border transition cursor-pointer';
      pill.onclick = function () {
        state.mode = state.mode === 'SIGNALS' ? 'ALL' : (state.mode === 'ALL' ? 'OFF' : 'SIGNALS');
        state.lockedTime = null;
        updateHoverPillText();
        if (state.mode === 'OFF') {
          var h = document.getElementById('eq-neural-hover-hud');
          if (h) h.classList.add('hidden');
        }
        recomputeChartForensics();
      };
      stage.appendChild(pill);

      var hud = document.createElement('div');
      hud.id = 'eq-neural-hover-hud';
      hud.className = 'hidden absolute z-30 w-[286px] rounded-2xl border p-3 font-mono shadow-2xl';
      hud.onmouseenter = function () { state.hudHovered = true; };
      hud.onmouseleave = function () { state.hudHovered = false; };
      stage.appendChild(hud);
      updateHoverPillText();
    }

    var aiBtn = document.getElementById('btn-run-ai');
    if (aiBtn && aiBtn.parentElement && !document.getElementById('btn-best-tf-finder')) {
      var tfBtn = document.createElement('button');
      tfBtn.id = 'btn-best-tf-finder';
      tfBtn.type = 'button';
      tfBtn.className = 'bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#00ff88] font-bold transition';
      tfBtn.title = 'Descobrir Melhor Timeframe Walk-Forward p/ esta moeda';
      tfBtn.textContent = '🏆 TF';
      tfBtn.onclick = openBestTfScannerModal;
      aiBtn.parentElement.insertBefore(tfBtn, aiBtn.nextSibling);
    }
  }

  async function boot() {
    hookBacktestEngine();
    await loadVaultFromStorage();
    mountChartDomControls();
    syncVaultWithFirebase(true);

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq:main-candles-updated', function () {
        hookBacktestEngine();
        mountChartDomControls();
        setTimeout(recomputeChartForensics, 90);
      });

      root.addEventListener('eq:main-chart-hover', function (ev) {
        if (state.lockedTime !== null || state.mode === 'OFF') return;
        var param = ev && ev.detail;
        if (!param || !param.time) {
          if (!state.hudHovered && !state.hideTimer) {
            state.hideTimer = setTimeout(function () {
              state.hideTimer = null;
              if (!state.hudHovered && state.lockedTime === null && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
                var h = document.getElementById('eq-neural-hover-hud');
                if (h) h.classList.add('hidden');
              }
            }, 1400);
          }
          return;
        }
        renderHoverHud(param.time, false);
      });

      root.addEventListener('eq:main-chart-click', function (ev) {
        if (state.mode === 'OFF') return;
        var param = ev && ev.detail;
        if (!param || !param.time) return;
        state.lockedTime = param.time;
        renderHoverHud(param.time, true);
      });
    }

    setTimeout(function () {
      hookBacktestEngine();
      mountChartDomControls();
      recomputeChartForensics();
    }, 450);
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  } else {
    hookBacktestEngine();
  }

  return {
    VERSION: VERSION,
    DNA_DIMENSIONS: DNA_DIMENSIONS,
    encodeDna16: encodeDna16,
    computeSimilarityPct: computeSimilarityPct,
    evaluateKnn16D: evaluateKnn16D,
    hookBacktestEngine: hookBacktestEngine,
    recomputeChartForensics: recomputeChartForensics,
    openBestTfScannerModal: openBestTfScannerModal,
    getPatternCount: function () { return state.patterns.length; }
  };
});

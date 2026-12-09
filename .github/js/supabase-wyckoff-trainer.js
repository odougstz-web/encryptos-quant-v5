/**
 * TREINADOR DIRETO SUPABASE & CICLO WYCKOFF + LIQUIDEZ 50% — js/supabase-wyckoff-trainer.js (v1.0)
 * Zero Build Step | Safari iOS & PC | Envia padrões e treina pesos SGD 16D direto da plataforma p/ o Supabase!
 *
 * Padrões Específicos Identificados e Enviados ao Supabase (public.ml_samples & public.ml_models):
 * 1. WYCKOFF_SPRING: Varredura de liquidez na base (EQL / Caixa SC) + Reclaim com OI↑ / LSR↓ / CVD > 0.
 * 2. WYCKOFF_RELOAD_50 (LPS): Subiu, voltou SOMENTE p/ limpar stops curtos e recarregou liquidez acima (LSR↓ / ASK).
 * 3. SOS_LIQ_CASCADE: Saída de compressão R4/R5 mirando piscina quantitativa de liquidez acima.
 * 4. VACUUM_UTAD_TRAP: Subiu muito e acabou a liquidez acima (Vácuo + UTAD + OI↓/LSR↑) -> vai voltar limpar embaixo!
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.EncryptosSupabaseTrainer = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
  'use strict';

  const SB_CFG_KEY = 'eq_supabase_direct_cfg_v1';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_SB_URL = 'https://aenhisptimkzdhgbxdeg.supabase.co';
  const DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const VALID_TFS = new Set(['1m', '5m', '15m', '30m', '1h', '4h', '1d']);

  const FEATURE_NAMES = [
    'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
    'CVD_Agressor_4v', 'Forca_vs_BTC', 'Sweep_Reload_LPS', 'Saida_Caixa_SOS',
    'Fechamento_AntiTrap', 'Proximidade_Base_ATR', 'Aceleracao_EXP_USD', 'RSI_Saudavel',
    'Regime_BTC_Seguro', 'Ima_vs_Vacuo_Liquidez', 'Expansao_Volume', 'Alinhamento_EMAs'
  ];

  const state = {
    cfg: loadSbConfig(),
    dbCount: null,
    plotMarkers: true,
    selectedCandleTime: null,
    lastMinedSamples: [],
    busy: false
  };

  function clamp(v, lo = -1, hi = 1) {
    return !Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4));
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function fmtP(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    return p >= 10000 ? p.toFixed(1) : p >= 100 ? p.toFixed(2) : p >= 1 ? p.toFixed(3) : p.toFixed(5);
  }

  function normalizeSbUrl(raw) {
    const s = String(raw || '').trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
    if (!s) return DEFAULT_SB_URL;
    if (/^[a-z0-9]{15,32}$/i.test(s)) return `https://${s.toLowerCase()}.supabase.co`;
    return (/^https?:\/\//i.test(s) ? s : `https://${s}`).replace(/\/rest\/v1.*$/i, '');
  }

  function loadSbConfig() {
    const base = { url: DEFAULT_SB_URL, key: '', autoSendOnAi: true };
    try {
      const saved = JSON.parse(localStorage.getItem(SB_CFG_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        return {
          ...base,
          ...saved,
          url: normalizeSbUrl(saved.url),
          key: String(saved.key || '').trim().replace(/^["']+|["']+$/g, '')
        };
      }
    } catch (_) {}
    return base;
  }

  function saveSbConfig(partial = {}) {
    state.cfg = { ...state.cfg, ...partial };
    state.cfg.url = normalizeSbUrl(state.cfg.url);
    state.cfg.key = String(state.cfg.key || '').trim().replace(/^["']+|["']+$/g, '');
    try { localStorage.setItem(SB_CFG_KEY, JSON.stringify(state.cfg)); } catch (_) {}
    updateHeaderButton();
    return state.cfg;
  }

  function isSbReady() {
    return Boolean(state.cfg.url && state.cfg.key && state.cfg.key.length >= 15);
  }

  function buildSbHeaders(extra = {}) {
    const h = { apikey: state.cfg.key, ...extra };
    if (state.cfg.key.startsWith('eyJ')) h.Authorization = `Bearer ${state.cfg.key}`;
    return h;
  }

  function toast(msg, tone = 'ok') {
    if (root.__EQ_CHART_BRIDGE__?.toast) return root.__EQ_CHART_BRIDGE__.toast(msg, tone);
    let el = document.getElementById('eq-sb-mini-toast');
    if (!el && typeof document !== 'undefined' && document.body) {
      el = document.createElement('div');
      el.id = 'eq-sb-mini-toast';
      el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:2147483647;padding:9px 13px;border-radius:12px;font:700 11px monospace;background:#11161d;border:1px solid #00d992;box-shadow:0 10px 28px rgba(0,0,0,.8);pointer-events:none;transition:opacity .25s;max-width:92vw;';
      document.body.appendChild(el);
    }
    if (!el) return;
    el.style.color = tone === 'err' ? '#ff4d6d' : tone === 'info' ? '#38bdf8' : '#00d992';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._tm);
    el._tm = setTimeout(() => { el.style.opacity = '0'; }, 3400);
  }

  /* =========================================================================
   * 1. CLIENTE REST DIRETO SUPABASE (UPSERT AMOSTRAS + BUSCA + SALVAR MODELO)
   * ========================================================================= */
  async function testSupabaseConnection(customUrl, customKey) {
    const url = normalizeSbUrl(customUrl ?? state.cfg.url);
    const key = String(customKey ?? state.cfg.key).trim().replace(/^["']+|["']+$/g, '');
    if (!key) return { ok: false, reason: 'Cole sua Publishable Key (sb_publishable_...) ou Anon Key (eyJ...) do Supabase.' };
    try {
      const hdrs = { apikey: key, Accept: 'application/json', Prefer: 'count=exact' };
      if (key.startsWith('eyJ')) hdrs.Authorization = `Bearer ${key}`;
      const res = await fetch(`${url}/rest/v1/ml_samples?select=id&limit=1`, { headers: hdrs });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return { ok: false, reason: `HTTP ${res.status}: verifique a chave API e se rodou o SQL v2.0 (${txt.slice(0, 80)})` };
      }
      const range = res.headers.get('content-range') || '';
      const total = Number(range.split('/')[1]) || 0;
      state.dbCount = total;
      saveSbConfig({ url, key });
      return { ok: true, total };
    } catch (e) {
      return { ok: false, reason: `Erro de rede: ${e.message}` };
    }
  }

  async function upsertSamplesToSupabase(rows) {
    if (!isSbReady() || !Array.isArray(rows) || !rows.length) return { ok: false, count: 0 };
    // Garante conformidade 100% com as constraints CHECK da tabela public.ml_samples
    const validRows = rows.filter((r) =>
      r && r.id && r.symbol && VALID_TFS.has(r.tf) &&
      Number(r.candle_time) > 1500000000 && Number(r.entry_price) > 0 &&
      (r.y_win === 0 || r.y_win === 1) && (r.y_mega === 0 || r.y_mega === 1) &&
      Array.isArray(r.vec16) && r.vec16.length === 16
    );
    if (!validRows.length) return { ok: false, count: 0 };

    let sent = 0;
    for (let i = 0; i < validRows.length; i += 150) {
      const chunk = validRows.slice(i, i + 150);
      try {
        const res = await fetch(`${state.cfg.url}/rest/v1/ml_samples`, {
          method: 'POST',
          headers: buildSbHeaders({
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal'
          }),
          body: JSON.stringify(chunk)
        });
        if (res.ok) sent += chunk.length;
        else {
          const errTxt = await res.text().catch(() => '');
          return { ok: false, count: sent, err: `HTTP ${res.status}: ${errTxt.slice(0, 90)}` };
        }
      } catch (e) {
        return { ok: false, count: sent, err: e.message };
      }
    }
    if (state.dbCount !== null) state.dbCount += sent;
    updateHeaderButton();
    return { ok: true, count: sent };
  }

  async function fetchSupabaseSamples(limit = 3000) {
    if (!isSbReady()) return [];
    try {
      const res = await fetch(`${state.cfg.url}/rest/v1/ml_samples?select=*&order=candle_time.desc&limit=${limit}`, {
        headers: buildSbHeaders({ Accept: 'application/json', Prefer: 'count=exact' })
      });
      if (!res.ok) return [];
      const range = res.headers.get('content-range') || '';
      if (range.includes('/')) state.dbCount = Number(range.split('/')[1]) || state.dbCount;
      const arr = await res.json();
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  /* =========================================================================
   * 2. DETECTOR DOS 4 PADRÕES DE LIQUIDEZ & WYCKOFF + TRAJETÓRIA ESCADA 50%
   * ========================================================================= */
  function encodeWyckoffLiquidityVec16(f) {
    if (root.EncryptosRealML?.encodeEngineFeature16) {
      return root.EncryptosRealML.encodeEngineFeature16(f).map((n) => clamp(n));
    }
    const rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const sweepScore = f.wyckoffReaccumSweepLps ? 0.92 : (f.wyckoffSpringBull || f.boxSweepReclaimUp ? 0.85 : -0.15);
    const liqCorridor = f.liquidityVacuumTop ? -0.90 : (f.hasLiquidityAbove ? 0.82 : clamp(Math.tanh(((f.roomToResAtr || 2) - 1.35) / 1.8)));
    return [
      clamp((f.oiGreenBull ? 0.65 : -0.45) + (f.cvdBullConfirmed ? 0.25 : 0)),
      clamp(f.lsrGreenBull ? 0.72 : -0.45),
      clamp(((rng - 2) / 3) * 0.85),
      clamp(Math.tanh(((f.tpsJumpRatio || 1) - 1.15) / 0.95)),
      clamp(Math.tanh((f.cvdImb4Pct || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp(Math.tanh(((f.symbol === 'BTCUSDT' ? f.exp : f.expBtc) || 0) / 4.5)),
      clamp(sweepScore),
      clamp(f.rangeReleaseUp ? 0.80 : -0.10),
      clamp(f.noBullRejectWick ? 0.60 : -0.65),
      clamp(f.wyckoffReaccumSweepLps ? 0.75 : (1.0 - (f.distFromBaseAtr || 1.5) / 2.3)),
      clamp(Math.tanh((f.exp || 0) / 5.0)),
      clamp((f.rsi >= 48 && f.rsi <= 68) ? 0.85 : (f.rsi > 74 ? -0.90 : 0.20)),
      clamp((f.btcRegimeOkBull && f.fundingSafeBull) ? 0.75 : -0.65),
      clamp(liqCorridor),
      clamp(Math.tanh(((f.volRatio || 1) - 1.0) / 1.1)),
      clamp((f.ema || 0) / 6)
    ];
  }

  function simulateSteppingWaveOutcome(features, idx, tf, isVacuumTop = false) {
    const f0 = features[idx];
    const entry = f0.close;
    const anchor = f0.postSweepAnchorLow && f0.postSweepAnchorLow < entry
      ? Math.max(f0.low4 || f0.low, f0.postSweepAnchorLow)
      : Math.min(f0.low, f0.low4 || f0.low);
    const risk = Math.max(f0.atr * 0.60, entry * 0.0035, Math.min(f0.atr * 2.0, entry - anchor + f0.atr * 0.16));
    let activeStop = entry - risk;
    const liq1 = entry + risk * 1.55;
    let hitBe = false, hitStop = false, maxH = entry, minL = entry;
    const H = Math.min(features.length - 1, idx + (tf === '5m' ? 72 : 60));

    for (let k = idx + 1; k <= H; k++) {
      const fk = features[k];
      if (!hitBe && fk.low < minL) minL = fk.low;
      if (fk.low <= activeStop) { hitStop = !hitBe; break; }
      if (!hitBe && fk.high >= liq1) {
        hitBe = true;
        activeStop = Math.max(activeStop, entry * 1.0018);
      }
      if (fk.high > maxH) maxH = fk.high;
      if (hitBe) {
        if (fk.wyckoffReaccumSweepLps && fk.postSweepAnchorLow > activeStop && fk.postSweepAnchorLow < fk.close) {
          activeStop = fk.postSweepAnchorLow - fk.atr * 0.16;
        }
        const moveR = (fk.high - entry) / risk;
        if (moveR >= 3.0 && fk.liquidityVacuumTop) {
          activeStop = Math.max(activeStop, fk.low - fk.atr * 0.12);
        }
      }
    }

    const mfePct = Number((((maxH - entry) / entry) * 100).toFixed(2));
    const maePct = Number((((entry - minL) / entry) * 100).toFixed(2));
    // Se for um Vácuo de Topo/UTAD, comprar ali é armadilha (y_win = 0 ensina a IA a vetar topos sem liquidez!)
    if (isVacuumTop) {
      const dropAfterTop = Number((((entry - minL) / entry) * 100).toFixed(2));
      const wasTrueTop = dropAfterTop >= mfePct * 0.9 || mfePct < 1.5;
      return {
        mfePct, maePct,
        netPct: wasTrueTop ? Number((-Math.max(1.2, dropAfterTop * 0.6) - 0.15).toFixed(2)) : Number((mfePct * 0.5 - 0.15).toFixed(2)),
        yWin: wasTrueTop ? 0 : 1,
        yMega: 0
      };
    }

    const netPct = hitStop
      ? Number(((-risk / entry) * 100 - 0.15).toFixed(2))
      : Number((((hitBe ? Math.max((activeStop - entry) / entry * 100, mfePct * 0.72) : ((features[H].close - entry) / entry) * 100)) - 0.15).toFixed(2));
    const minWin = tf === '1m' ? 1.0 : tf === '5m' ? 1.8 : 2.5;
    const minMega = tf === '1m' ? 5.0 : tf === '5m' ? 11.0 : tf === '15m' ? 18.0 : 28.0;
    return {
      mfePct, maePct, netPct,
      yWin: (!hitStop && hitBe && mfePct >= minWin && netPct > 0.35) ? 1 : 0,
      yMega: (!hitStop && mfePct >= minMega) ? 1 : 0
    };
  }

  function extractPatternsFromFeatures(features, rawTf = '15m') {
    if (!Array.isArray(features) || features.length < 40) return { samples: [], markers: [] };
    const tf = VALID_TFS.has(String(rawTf).toLowerCase()) ? String(rawTf).toLowerCase() : '15m';
    const sym = normSym(features[0].symbol);
    const samples = [];
    const markers = [];
    let lastSignalBar = 14;

    for (let i = 18; i < features.length - 8; i++) {
      if (i < lastSignalBar + 3) continue;
      const f = features[i];
      let patternLabel = '';

      if (f.wyckoffReaccumSweepLps && f.hasLiquidityAbove) {
        patternLabel = 'WYCKOFF_RELOAD_50';
      } else if (f.wyckoffSpringBull) {
        patternLabel = 'WYCKOFF_SPRING';
      } else if (f.liquidityVacuumTop) {
        patternLabel = 'VACUUM_UTAD_TRAP';
      } else if (f.rangeReleaseUp && !f.inDecisionZone && f.hasLiquidityAbove && f.hftIgnited && f.noBullRejectWick) {
        patternLabel = 'SOS_LIQ_CASCADE';
      }

      if (!patternLabel) continue;
      lastSignalBar = i;
      const isVac = patternLabel === 'VACUUM_UTAD_TRAP';
      const out = simulateSteppingWaveOutcome(features, i, tf, isVac);

      if (i < features.length - 12) {
        samples.push({
          id: `${sym}_${tf}_${f.time}`,
          symbol: sym,
          tf,
          candle_time: f.time,
          entry_price: f.close,
          mfe_pct: out.mfePct,
          mae_pct: out.maePct,
          net_pct: out.netPct,
          y_win: out.yWin,
          y_mega: out.yMega,
          label: patternLabel,
          vec16: encodeWyckoffLiquidityVec16(f)
        });
      }

      if (patternLabel === 'WYCKOFF_RELOAD_50') {
        markers.push({ time: f.time, position: 'belowBar', color: '#38bdf8', shape: 'arrowUp', text: `🔄 RELOAD${out.mfePct >= 8 ? ' +' + out.mfePct.toFixed(0) + '%' : ''}` });
      } else if (patternLabel === 'WYCKOFF_SPRING') {
        markers.push({ time: f.time, position: 'belowBar', color: '#00d992', shape: 'arrowUp', text: `🧲 SPRING${out.mfePct >= 8 ? ' +' + out.mfePct.toFixed(0) + '%' : ''}` });
      } else if (patternLabel === 'VACUUM_UTAD_TRAP') {
        markers.push({ time: f.time, position: 'aboveBar', color: '#fb7185', shape: 'arrowDown', text: '🕳️ VÁCUO/UTAD' });
      }
    }
    return { samples, markers };
  }

  /* =========================================================================
   * 3. TREINADOR SGD 16D NO NAVEGADOR -> GRAVA EM PUBLIC.ML_MODELS + FIREBASE
   * ========================================================================= */
  function trainSgdHeadInBrowser(trainSet, testSet, key = 'y_win') {
    const w = new Array(16).fill(0);
    let b = 0;
    const pos = Math.max(1, trainSet.filter((s) => Number(s[key]) === 1).length);
    const posW = Math.min(4.5, Math.max(1.0, (trainSet.length - pos) / pos));
    const lossOf = (arr) => {
      if (!arr.length) return 0.6931;
      let s = 0;
      for (const r of arr) {
        const p = Math.min(0.999, Math.max(0.001, sigmoid(r.vec16.reduce((a, v, j) => a + v * w[j], b))));
        s += -(Number(r[key]) === 1 ? Math.log(p) : Math.log(1 - p));
      }
      return Number((s / arr.length).toFixed(4));
    };
    const lossBefore = lossOf(testSet);
    for (let ep = 0; ep < 200; ep++) {
      const lr = 0.055 / (1 + ep * 0.012);
      for (const r of trainSet) {
        const y = Number(r[key]) === 1 ? 1 : 0;
        const p = sigmoid(r.vec16.reduce((a, v, j) => a + v * w[j], b));
        const err = (p - y) * (y === 1 ? posW : 1.0);
        b -= lr * err;
        for (let j = 0; j < 16; j++) w[j] -= lr * (err * r.vec16[j] + 0.008 * w[j]);
      }
    }
    const lossAfter = lossOf(testSet);
    let corr = 0, baseW = 0, sel = 0, selW = 0;
    for (const r of testSet) {
      const y = Number(r[key]) === 1 ? 1 : 0;
      if (y) baseW++;
      const p = sigmoid(r.vec16.reduce((a, v, j) => a + v * w[j], b));
      if ((p >= 0.52 ? 1 : 0) === y) corr++;
      if (p >= 0.58) { sel++; if (y) selW++; }
    }
    const baseWr = testSet.length ? Math.round((baseW / testSet.length) * 100) : 0;
    const mlWr = sel >= 3 ? Math.round((selW / sel) * 100) : baseWr;
    return {
      weights: w.map((n) => Number(n.toFixed(4))),
      bias: Number(b.toFixed(4)),
      lossBefore, lossAfter,
      oosAccuracyPct: testSet.length ? Math.round((corr / testSet.length) * 100) : 0,
      baseOosWinRatePct: baseWr,
      mlOosWinRatePct: mlWr,
      oosLiftPct: mlWr - baseWr
    };
  }

  async function syncChartPatternsAndTrainSupabase(doTrainAfter = true) {
    if (!isSbReady()) { openSupabaseModal(); return null; }
    if (state.busy) return null;
    state.busy = true;
    try {
      const eng = root.EncryptosBacktestEngine;
      const snap = root.__EQ_CHART_BRIDGE__?.getState?.();
      let fresh = [];

      if (eng && snap?.candles?.length >= 40) {
        const feats = eng.buildFeatureMatrix({
          symbol: snap.symbol, tf: snap.tf, candles: snap.candles,
          btcCandles: snap.btcCandles, oiPoints: snap.oiPoints, lsrPoints: snap.lsrPoints,
          fundingRate: snap.fundingRate, eassetsSnapshot: snap.eassetsCoin, timelineRows: snap.timelineRows
        });
        const mined = extractPatternsFromFeatures(feats, snap.tf);
        fresh = mined.samples;
      }

      let sentCnt = 0;
      if (fresh.length) {
        const up = await upsertSamplesToSupabase(fresh);
        if (!up.ok) { toast(`❌ Falha ao gravar no Supabase: ${up.err || 'verifique chave'}`, 'err'); return null; }
        sentCnt = up.count;
      }

      if (!doTrainAfter) {
        toast(`📤 +${sentCnt} padrões Wyckoff & Liquidez gravados direto no Supabase!`, 'ok');
        return { sentCnt };
      }

      const allDb = await fetchSupabaseSamples(3200);
      const valid = allDb.filter((r) => Array.isArray(r.vec16) && r.vec16.length === 16)
        .sort((a, b) => Number(a.candle_time) - Number(b.candle_time));
      if (valid.length < 12) {
        toast(`⚠️ Banco tem ${valid.length} amostras (mínimo 12). Envie padrões de mais 1 ou 2 moedas!`, 'info');
        return null;
      }

      const split = Math.floor(valid.length * 0.70);
      const trainSet = valid.slice(0, split), testSet = valid.slice(split);
      const winHead = trainSgdHeadInBrowser(trainSet, testSet, 'y_win');
      const megaHead = trainSgdHeadInBrowser(trainSet, testSet, 'y_mega');
      const imp = FEATURE_NAMES.map((name, idx) => ({ idx, name, weightWin: winHead.weights[idx], weightMega: megaHead.weights[idx] }))
        .sort((a, b) => b.weightWin - a.weightWin);

      // 1. Salva o novo modelo treinado direto em public.ml_models no Supabase
      await fetch(`${state.cfg.url}/rest/v1/ml_models`, {
        method: 'POST',
        headers: buildSbHeaders({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify([{
          sample_count: valid.length,
          oos_accuracy_pct: winHead.oosAccuracyPct,
          oos_lift_pct: winHead.oosLiftPct,
          loss_before: winHead.lossBefore,
          loss_after: winHead.lossAfter,
          weights_win: winHead.weights,
          weights_mega: megaHead.weights
        }])
      }).catch(() => {});

      const brainPayload = {
        schema: 'encryptos.ml.brain.v1',
        isRealTrainedModel: true,
        trainedAt: Date.now(),
        trainedIso: new Date().toISOString(),
        trainedVia: 'Platform-Direct-Supabase',
        dedicatedDbActive: true,
        totalSamplesInDb: valid.length,
        trainCount: trainSet.length,
        oosTestCount: testSet.length,
        megaSamplesCount: valid.filter((d) => Number(d.y_mega) === 1).length,
        featureNames: FEATURE_NAMES,
        winModel: winHead,
        megaModel: megaHead,
        topDrivers: imp.slice(0, 5),
        topTraps: imp.slice(-3).reverse()
      };

      // 2. Aplica na hora no motor ao vivo da página + espelha no Firebase p/ todos os aparelhos
      root.EncryptosRealML?.setLiveBrain?.(brainPayload);
      try {
        const fbCfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        const fbUrl = (fbCfg?.dbUrl || DEFAULT_FB_URL).replace(/\/+$/, '');
        const fbAuth = fbCfg?.authSecret ? `?auth=${encodeURIComponent(fbCfg.authSecret)}` : '';
        await fetch(`${fbUrl}/encryptos_v5/ml_brain_live.json${fbAuth}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(brainPayload)
        });
      } catch (_) {}

      renderChartSidebarLiquidityCard();
      root.__EQ_CHART_BRIDGE__?.runAi?.();
      toast(`🧠 IA Treinada no Supabase (${valid.length} casos · OOS ${winHead.mlOosWinRatePct}%) e aplicada ao vivo!`, 'ok');
      return brainPayload;
    } finally {
      state.busy = false;
      updateHeaderButton();
    }
  }

  async function tagSingleCandleToSupabase(patternType) {
    if (!isSbReady()) { openSupabaseModal(); return; }
    const eng = root.EncryptosBacktestEngine;
    const snap = root.__EQ_CHART_BRIDGE__?.getState?.();
    if (!eng || !snap?.candles?.length) return;
    const feats = eng.buildFeatureMatrix({
      symbol: snap.symbol, tf: snap.tf, candles: snap.candles,
      btcCandles: snap.btcCandles, oiPoints: snap.oiPoints, lsrPoints: snap.lsrPoints,
      fundingRate: snap.fundingRate, eassetsSnapshot: snap.eassetsCoin, timelineRows: snap.timelineRows
    });
    const t = state.selectedCandleTime || feats[feats.length - 2]?.time;
    let idx = feats.findIndex((f) => f.time === t);
    if (idx < 5) idx = feats.length - 2;
    const f = feats[idx];
    const isVac = patternType === 'VACUUM_UTAD_TRAP';
    const out = idx < feats.length - 5
      ? simulateSteppingWaveOutcome(feats, idx, snap.tf, isVac)
      : { mfePct: isVac ? 0.5 : 22.0, maePct: isVac ? 4.5 : 0.8, netPct: isVac ? -2.5 : 15.0, yWin: isVac ? 0 : 1, yMega: patternType === 'WYCKOFF_RELOAD_50' ? 1 : 0 };

    const tf = VALID_TFS.has(String(snap.tf).toLowerCase()) ? String(snap.tf).toLowerCase() : '15m';
    const res = await upsertSamplesToSupabase([{
      id: `${normSym(snap.symbol)}_${tf}_${f.time}`,
      symbol: normSym(snap.symbol),
      tf,
      candle_time: f.time,
      entry_price: f.close,
      mfe_pct: out.mfePct,
      mae_pct: out.maePct,
      net_pct: out.netPct,
      y_win: isVac ? 0 : 1,
      y_mega: patternType === 'WYCKOFF_RELOAD_50' ? 1 : out.yMega,
      label: patternType,
      vec16: encodeWyckoffLiquidityVec16(f)
    }]);
    toast(res.ok ? `✅ Padrão [${patternType}] enviado direto ao Supabase!` : `❌ Erro Supabase: ${res.err}`, res.ok ? 'ok' : 'err');
  }

  /* =========================================================================
   * 4. UI INTEGRADA: CARD DE LIQUIDEZ + ESCADA DE STOP + MODAL SUPABASE
   * ========================================================================= */
  function refreshChartWyckoffLiquidityMarkers() {
    const eng = root.EncryptosBacktestEngine;
    const snap = root.__EQ_CHART_BRIDGE__?.getState?.();
    if (!eng || !snap?.candles?.length || typeof root.__EQ_REFRESH_MERGED_MARKERS__ !== 'function') return;
    if (!state.plotMarkers) {
      root.__EQ_WYCKOFF_LIQ_MARKERS__ = [];
      root.__EQ_REFRESH_MERGED_MARKERS__();
      return;
    }
    const feats = eng.buildFeatureMatrix({
      symbol: snap.symbol, tf: snap.tf, candles: snap.candles,
      btcCandles: snap.btcCandles, oiPoints: snap.oiPoints, lsrPoints: snap.lsrPoints,
      fundingRate: snap.fundingRate, eassetsSnapshot: snap.eassetsCoin, timelineRows: snap.timelineRows
    });
    const mined = extractPatternsFromFeatures(feats, snap.tf);
    state.lastMinedSamples = mined.samples;
    root.__EQ_WYCKOFF_LIQ_MARKERS__ = mined.markers.slice(-22);
    root.__EQ_REFRESH_MERGED_MARKERS__();
    renderChartSidebarLiquidityCard(feats);
  }

  function renderChartSidebarLiquidityCard(precomputedFeats = null) {
    if (typeof document === 'undefined') return;
    const sideAi = document.getElementById('side-panel-ai');
    if (!sideAi) return;

    const eng = root.EncryptosBacktestEngine;
    const snap = root.__EQ_CHART_BRIDGE__?.getState?.();
    if (!eng || !snap?.candles?.length) return;

    const feats = precomputedFeats || eng.buildFeatureMatrix({
      symbol: snap.symbol, tf: snap.tf, candles: snap.candles,
      btcCandles: snap.btcCandles, oiPoints: snap.oiPoints, lsrPoints: snap.lsrPoints,
      fundingRate: snap.fundingRate, eassetsSnapshot: snap.eassetsCoin, timelineRows: snap.timelineRows
    });
    const f = feats[feats.length - 1];
    if (!f) return;

    const walls = snap.walls || [];
    const topAsk = walls.filter((w) => w.side === 'ASK' && w.price > f.close).sort((a, b) => b.usd - a.usd)[0];
    const topBid = walls.filter((w) => w.side === 'BID' && w.price < f.close).sort((a, b) => b.usd - a.usd)[0];
    const nextPoolAbove = topAsk?.price || snap.eqhEql?.eqHigh || f.poolsAbove?.[0] || (f.close + f.atr * 3.2);
    const sweepFloorBelow = f.postSweepAnchorLow || topBid?.price || snap.eqhEql?.eqLow || f.decisionBoxLow || f.low4;
    const stepStop = f.liquidityVacuumTop ? (f.low - f.atr * 0.12) : (sweepFloorBelow - f.atr * 0.16);

    const phaseTxt = f.liquidityVacuumTop
      ? '🕳️ VÁCUO DE LIQUIDEZ ACIMA (Subir Stop / Vai Limpar Embaixo!)'
      : f.wyckoffReaccumSweepLps
        ? '🔄 RELOAD LPS CONFIRMADO (Limpou Embaixo + Liquidez Acima ➔ +50%)'
        : f.wyckoffSpringBull
          ? '🧲 SPRING WYCKOFF (Captura de Liquidez na Base)'
          : f.hasLiquidityAbove
            ? '🌊 SURF ATIVO (Ímã de Liquidez Acima Presente)'
            : '📦 CONSTRUINDO LIQUIDEZ';

    let card = document.getElementById('eq-sb-wyckoff-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'eq-sb-wyckoff-card';
      sideAi.insertBefore(card, sideAi.firstChild);
    }

    card.className = 'bg-[#090c10] border border-[#00d992]/50 rounded-2xl p-3 space-y-2 shadow-lg font-mono text-[10.5px] mb-2';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-1">
        <strong class="text-[#00d992]">🪜 Surf Liquidez &amp; Supabase IA</strong>
        <button type="button" id="eq-sb-open-cfg" class="px-2 py-0.5 rounded bg-[#171e28] text-[#38bdf8] border border-[#38bdf8]/40 text-[9.5px] font-bold">
          ${isSbReady() ? `🗄️ SB ON${state.dbCount !== null ? ` (${state.dbCount})` : ''}` : '🔑 Conectar SB'}
        </button>
      </div>
      <div class="px-2 py-1.5 rounded-xl bg-[#11161d] border border-[#202938] font-bold ${f.liquidityVacuumTop ? 'text-[#ff4d6d]' : 'text-[#38bdf8]'}">
        ${phaseTxt}
      </div>
      <div class="grid grid-cols-2 gap-1.5 text-[10px]">
        <div class="bg-[#11161d] border border-[#202938] rounded-xl p-2">
          <span class="text-[#7c8b9e] block text-[9px]">🧲 Próxima Liquidez Acima</span>
          <strong class="text-[#f5b700]">$${fmtP(nextPoolAbove)}</strong>
        </div>
        <div class="bg-[#11161d] border border-[#202938] rounded-xl p-2">
          <span class="text-[#7c8b9e] block text-[9px]">🪜 Stop Escada Pós-Limpeza</span>
          <strong class="${f.liquidityVacuumTop ? 'text-[#ff4d6d]' : 'text-[#00d992]'}">$${fmtP(stepStop)}</strong>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-1.5 pt-0.5">
        <button type="button" id="eq-sb-send-chart" class="py-1.5 px-2 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#00d992]/45 text-[#00d992] font-extrabold text-[10px]">
          📤 Enviar Padrões (${state.lastMinedSamples.length})
        </button>
        <button type="button" id="eq-sb-train-live" class="py-1.5 px-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[10px]">
          🧠 Treinar IA Supabase
        </button>
      </div>
      <div class="flex items-center gap-1 pt-0.5 text-[9.5px]">
        <span class="text-[#7c8b9e] shrink-0">Gravar Vela:</span>
        <button type="button" data-sb-tag="WYCKOFF_RELOAD_50" class="flex-1 py-1 rounded-lg bg-[#38bdf8]/15 text-[#38bdf8] font-bold">🔄 Reload 50%</button>
        <button type="button" data-sb-tag="WYCKOFF_SPRING" class="flex-1 py-1 rounded-lg bg-[#00d992]/15 text-[#00d992] font-bold">🧲 Spring</button>
        <button type="button" data-sb-tag="VACUUM_UTAD_TRAP" class="flex-1 py-1 rounded-lg bg-[#ff4d6d]/15 text-[#ff4d6d] font-bold">🕳️ Vácuo</button>
      </div>
    `;

    card.querySelector('#eq-sb-open-cfg').onclick = openSupabaseModal;
    card.querySelector('#eq-sb-send-chart').onclick = () => syncChartPatternsAndTrainSupabase(false);
    card.querySelector('#eq-sb-train-live').onclick = () => syncChartPatternsAndTrainSupabase(true);
    card.querySelectorAll('[data-sb-tag]').forEach((b) => {
      b.onclick = () => tagSingleCandleToSupabase(b.getAttribute('data-sb-tag'));
    });
  }

  function openSupabaseModal() {
    if (typeof document === 'undefined') return;
    let m = document.getElementById('eq-supabase-direct-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-supabase-direct-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;padding:12px;font-family:monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }
    m.innerHTML = `
      <div style="width:100%;max-width:460px;background:#11161d;border:1px solid #00d992;border-radius:16px;padding:15px;color:#edf2f7;font-size:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="color:#00d992;">🗄️ Conexão Direta Plataforma ➔ Supabase ML</strong>
          <button id="eq-sbm-close" type="button" style="background:#171e28;color:#fff;border:0;border-radius:8px;padding:4px 9px;">✕</button>
        </div>
        <div style="font-size:10.5px;color:#7c8b9e;margin-bottom:8px;line-height:1.45;">
          Envia os padrões <strong>Spring</strong>, <strong>Reload LPS (+50%)</strong> e <strong>Vácuo de Liquidez (UTAD)</strong> direto da sua tela para <code>public.ml_samples</code> e treina os pesos SGD 16D sem depender do GitHub Actions!
        </div>
        <input id="eq-sbm-url" type="url" value="${state.cfg.url}" placeholder="https://aenhisptimkzdhgbxdeg.supabase.co" style="width:100%;background:#090c10;color:#fff;border:1px solid #202938;border-radius:10px;padding:8px;font:11px monospace;margin-bottom:6px;box-sizing:border-box;" />
        <input id="eq-sbm-key" type="password" value="${state.cfg.key}" placeholder="Cole sua Publishable Key (sb_publishable_...) ou Anon Key" style="width:100%;background:#090c10;color:#fff;border:1px solid #202938;border-radius:10px;padding:8px;font:11px monospace;margin-bottom:8px;box-sizing:border-box;" />
        <div id="eq-sbm-status" style="display:none;padding:8px;border-radius:10px;margin-bottom:8px;font-size:11px;"></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;">
          <button id="eq-sbm-test" type="button" style="background:#171e28;color:#38bdf8;border:1px solid #38bdf8;border-radius:10px;padding:8px 11px;font-weight:700;">🔌 Salvar &amp; Testar</button>
          <button id="eq-sbm-train" type="button" style="background:linear-gradient(90deg,#00d992,#38bdf8);color:#090c10;border:0;border-radius:10px;padding:8px 13px;font-weight:800;">🧠 Enviar Padrões &amp; Treinar IA</button>
        </div>
      </div>`;
    m.style.display = 'flex';
    document.getElementById('eq-sbm-close').onclick = () => { m.style.display = 'none'; };
    document.getElementById('eq-sbm-test').onclick = async () => {
      const st = document.getElementById('eq-sbm-status');
      st.style.display = 'block'; st.style.color = '#38bdf8'; st.textContent = '⏳ Testando tabela public.ml_samples no Supabase...';
      const r = await testSupabaseConnection(document.getElementById('eq-sbm-url').value, document.getElementById('eq-sbm-key').value);
      st.style.color = r.ok ? '#00d992' : '#ff4d6d';
      st.textContent = r.ok ? `✅ Conectado ao Supabase! ${r.total} amostras prontas no banco.` : `❌ ${r.reason}`;
      renderChartSidebarLiquidityCard();
    };
    document.getElementById('eq-sbm-train').onclick = async () => {
      saveSbConfig({ url: document.getElementById('eq-sbm-url').value, key: document.getElementById('eq-sbm-key').value });
      m.style.display = 'none';
      await syncChartPatternsAndTrainSupabase(true);
    };
  }

  function updateHeaderButton() {
    if (typeof document === 'undefined') return;
    let btn = document.getElementById('btn-supabase-trainer');
    if (!btn) {
      const anchor = document.getElementById('btn-real-ml-audit') || document.getElementById('btn-cloud-sync');
      if (!anchor || !anchor.parentElement) return;
      btn = document.createElement('button');
      btn.id = 'btn-supabase-trainer';
      btn.type = 'button';
      btn.onclick = openSupabaseModal;
      anchor.insertAdjacentElement('afterend', btn);
    }
    btn.className = isSbReady()
      ? 'px-2.5 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/50 font-mono text-[11px] font-extrabold text-[#00d992] transition shrink-0'
      : 'px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#38bdf8]/45 font-mono text-[11px] font-extrabold text-[#38bdf8] transition shrink-0';
    btn.textContent = state.busy ? '⏳ Treinando...' : (isSbReady() ? `🗄️ Supabase${state.dbCount !== null ? ` (${state.dbCount})` : ' ON'}` : '🗄️ Conectar SB');
  }

  function boot() {
    updateHeaderButton();
    if (isSbReady()) testSupabaseConnection().catch(() => {});

    root.addEventListener?.('eq:main-candles-updated', () => {
      setTimeout(refreshChartWyckoffLiquidityMarkers, 140);
    });
    root.addEventListener?.('eq:main-chart-click', (ev) => {
      if (ev?.detail?.time) state.selectedCandleTime = Number(ev.detail.time);
    });
    document.getElementById('btn-run-ai')?.addEventListener('click', () => {
      setTimeout(() => {
        refreshChartWyckoffLiquidityMarkers();
        if (isSbReady() && state.cfg.autoSendOnAi && state.lastMinedSamples.length) {
          upsertSamplesToSupabase(state.lastMinedSamples).catch(() => {});
        }
      }, 360);
    });
    setTimeout(refreshChartWyckoffLiquidityMarkers, 500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: '1.0.0',
    openSupabaseModal,
    testSupabaseConnection,
    upsertSamplesToSupabase,
    extractPatternsFromFeatures,
    syncChartPatternsAndTrainSupabase,
    tagSingleCandleToSupabase
  };
});

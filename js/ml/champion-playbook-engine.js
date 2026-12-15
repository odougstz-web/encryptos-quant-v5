/**
 * ENCRYPTOS QUANT v5 — CLONADOR DE MOEDAS CAMPEÃS & PLAYBOOK ADAPTATIVO (CHAMPION PLAYBOOK ENGINE)
 * Arquivo Oficial: js/ml/champion-playbook-engine.js (v1.0.0)
 * Global / Node:   window.EncryptosChampionPlaybook | require('../js/ml/champion-playbook-engine.js')
 * Padrão UMD / IIFE Zero-Build • 100% Safari iOS Safe • Stealth Carbono + Semântica 5 Níveis
 *
 * O que este módulo resolve (aprendendo a receita completa de cada moeda campeã):
 *  1. CAPTURA DO DOSSIÊ COMPLETO DA CAMPEÃ NA RAIZ (t0):
 *     - Fotografia estilo Painel eAssets (trades_minute, trades_level, oi_trend 5m/4h, lsr, lsr_trend,
 *       exp & exp_btc MTF, range_level R1–R5, rsi) + Liquidez/Piscinas (liquidity_24x7) + Vetor vec16;
 *     - Suporta captura manual em 1 clique ("🧬 Clonar Campeã" no Chart/Backtest) OU aprendizado
 *       automático a partir de trades encerrados com ganho limpo (MFE >= +6% ou ROE >= +35%).
 *  2. AUTÓPSIA INTERNA DA ONDA (STOP EM ATR + MELHOR ESTRATÉGIA DE SURF):
 *     - Mede nas velas reais após a entrada o calor máximo real (MAE em ATR) antes da explosão para
 *       calibrar a largura exata do Stop Anti-Violino (MAE_ATR + 0,25 ATR) e o gatilho de 0x0;
 *     - Simula os perfis de condução do motor dentro daquela onda para descobrir qual estratégia de
 *       Surf (FRACTAL_MTF_LIQ, LIQ_WYCKOFF_STEP, MEGA_WAVE_RUNNER, CHANDELIER_CLIMAX, HL_TRAIL ou
 *       EMA21_TRAIL) mais extraiu lucro sem devolver a pernada.
 *  3. ENCAIXE AUTOMÁTICO NAS PRÓXIMAS MOEDAS (MATCH >= 76%):
 *     - Compara cada candidata ao vivo contra os Playbooks Campeões salvos no Firebase/localStorage,
 *       aplicando a regra de encaixe, o Stop calibrado em ATR, a Alavancagem Personalizada (Passo 1)
 *       e a estratégia de Surf campeã daquele arquétipo.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosChampionPlaybook = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosChampionPlaybook = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var STORE_KEY = 'eq5_champion_playbooks_v1';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var MAX_PLAYBOOKS = 36;
  var ROUNDTRIP_COST_PCT = 0.15;

  var VEC16_WEIGHTS = [
    2.40, 2.25, 2.20, 2.15, 2.05, 2.00, 1.85, 1.80,
    1.65, 1.45, 1.40, 1.35, 1.35, 1.35, 1.20, 1.15
  ];
  var WEIGHT_SUM = VEC16_WEIGHTS.reduce(function (a, b) { return a + b; }, 0);

  var SURF_PROFILES = [
    { pid: 'SURF_FRACTAL_MTF_LIQ', mode: 'FRACTAL_MTF_LIQ', label: '🧭 Surf Fractal MTF + Piscinas Liq' },
    { pid: 'SURF_LIQ_WYCKOFF_STEP', mode: 'LIQ_WYCKOFF_STEP', label: '🪜 Escada Wyckoff + Vácuo' },
    { pid: 'SURF_MEGA_RUNNER', mode: 'MEGA_WAVE_RUNNER', label: '🏄 Mega Runner Livre' },
    { pid: 'SURF_CHANDELIER_CLIMAX', mode: 'CHANDELIER_CLIMAX', label: '💎 Chandelier Clímax ATR' },
    { pid: 'SURF_HL_STRUCT', mode: 'HL_TRAIL', label: '🌊 Pivôs Ascendentes HL' },
    { pid: 'SURF_EMA21_WAVE', mode: 'EMA21_TRAIL', label: '🚀 Tendência EMA 21' }
  ];

  var state = {
    playbooks: loadLocalPlaybooks(),
    lastCloudSyncTs: 0,
    hooked: false
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS & STORAGE (SAFARI iOS + NODE.JS 20)
   * ========================================================================= */
  function loadLocalPlaybooks() {
    try {
      if (typeof localStorage !== 'undefined') {
        var arr = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
        if (Array.isArray(arr)) return arr;
      }
    } catch (_) {}
    return [];
  }

  function saveLocalPlaybooks() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORE_KEY, JSON.stringify(state.playbooks.slice(0, MAX_PLAYBOOKS)));
      }
    } catch (_) {}
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return 'BTCUSDT';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function getAdaptiveRisk() {
    if (root && root.EncryptosAdaptiveRisk) return root.EncryptosAdaptiveRisk;
    if (typeof require === 'function') {
      try { return require('./adaptive-leverage-risk.js'); } catch (_) {}
    }
    return null;
  }

  function toast(msg, tone) {
    if (root && root.__EQ_CHART_BRIDGE__ && typeof root.__EQ_CHART_BRIDGE__.toast === 'function') {
      root.__EQ_CHART_BRIDGE__.toast(msg, tone || 'ok');
      return;
    }
    if (typeof root.showToast === 'function') {
      try { root.showToast(msg, tone || 'ok'); } catch (_) {}
    }
  }

  /* =========================================================================
   * 2. EXTRATOR DE TELEMETRIA ESTILO PAINEL eASSETS + LIQUIDEZ + VEC16
   * ========================================================================= */
  function captureEassetsPanelFingerprint(coinEas, feature, liqSnap) {
    var c = coinEas || {};
    var f = feature || {};
    var lq = liqSnap || {};

    var trMin1 = Math.round(num(c['trades_minute:1m'], num(c['trades_second:1m'], 0) * 60));
    var trMin5 = Math.round(num(c['trades_minute:5m'], num(c['trades_second:5m'], 0) * 60));
    var tlMax = Math.max(
      num(c['trades_level:1m'], 0),
      num(c['trades_level:5m'], 0),
      num(c['trades_level:15m'], 0),
      num(c['trades_level:1h'], 0),
      num(f.trdLvl, 0)
    );

    var oiTr5 = num(c['oi_trend:5m'] != null ? c['oi_trend:5m'] : c.oi_trend, f.oiGreenBull ? 2.5 : 0);
    var oiTr4h = num(c['oi_trend:4h'], 0);
    var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : (c.lsr != null ? c.lsr : f.lsrNow), 1.25);
    var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);
    var lsrTr4h = num(c['lsr_trend:4h'], 0);

    var exp5 = num(c['exp:5m'] != null ? c['exp:5m'] : c.exp, num(f.exp, 0));
    var eb5 = num(c['exp_btc:5m'] != null ? c['exp_btc:5m'] : c.exp_btc, num(f.expBtc, 0));
    var eb1h = num(c['exp_btc:1h'], eb5);
    var rsi5 = num(c['rsi:5m'] != null ? c['rsi:5m'] : (c.rsi != null ? c.rsi : f.rsi), 54);

    var r5 = num(c['range_level:5m'], num(f.rangeLvl, 0));
    var r15 = num(c['range_level:15m'], 0);
    var r1h = num(c['range_level:1h'], 0);
    var r4h = num(c['range_level:4h'], 0);
    var maxRng = Math.max(r5, r15, r1h, r4h, num(f.preMaxRangeLvl, 0));

    return {
      trMin1: trMin1,
      trMin5: trMin5,
      tlMax: tlMax,
      tpsRatio: Number(num(c.__tpsRatio || f.tpsJumpRatio, 1.35).toFixed(2)),
      oiTr5: Number(oiTr5.toFixed(2)),
      oiTr4h: Number(oiTr4h.toFixed(2)),
      lsr5: Number(lsr5.toFixed(2)),
      lsrTr5: Number(lsrTr5.toFixed(2)),
      lsrTr4h: Number(lsrTr4h.toFixed(2)),
      exp5: Number(exp5.toFixed(2)),
      eb5: Number(eb5.toFixed(2)),
      eb1h: Number(eb1h.toFixed(2)),
      rsi5: Math.round(rsi5),
      rangeLevels: { m5: r5, m15: r15, h1: r1h, h4: r4h, max: maxRng },
      liquidity: {
        shortFuelAboveUsd: num(lq.leveragePools && lq.leveragePools.totalShortFuelUsd, 0),
        longFuelBelowUsd: num(lq.leveragePools && lq.leveragePools.totalLongFuelUsd, 0),
        airPocketAbove: Boolean(lq.pocketState && lq.pocketState.airPocketAbove),
        fundingRate: Number(num(lq.fundingRate, 0).toFixed(6))
      }
    };
  }

  function encodePanelAndFeatureVec16(fp, feature, side) {
    if (feature && Array.isArray(feature.vec16) && feature.vec16.length === 16) {
      return feature.vec16.map(function (v) { return clamp(Number(v), -1, 1); });
    }
    var dir = String(side || 'LONG').toUpperCase() === 'SHORT' ? -1 : 1;
    var rng = fp.rangeLevels ? fp.rangeLevels.max : 2;
    return [
      clamp((fp.oiTr5 * dir) / 14.0, -1, 1),
      clamp(dir === 1 ? ((-fp.lsrTr5 / 4.0) + (fp.lsr5 <= 1.15 ? 0.35 : -0.10)) : (((fp.lsr5 - 1.80) * 1.4) + (fp.lsrTr5 > 0 ? 0.25 : -0.10)), -1, 1),
      clamp((rng - 2.0) / 3.0, -0.5, 1),
      clamp(Math.tanh((fp.tpsRatio - 1.15) / 0.95), -1, 1),
      clamp(dir === 1 ? 0.45 : -0.45, -1, 1),
      clamp(Math.tanh((fp.eb5 * dir) / 4.5), -1, 1),
      clamp(feature && (feature.wyckoffSpringBull || feature.boxSweepReclaimUp || feature.wyckoffUtadBear) ? 0.85 : 0.15, -1, 1),
      clamp(feature && (feature.rangeReleaseUp || feature.rangeReleaseDown) ? 0.80 : 0.20, -1, 1),
      clamp(0.60, -1, 1),
      clamp(1.0 - (num(feature && feature.distFromBaseAtr, 1.2) / 2.3), -1, 1),
      clamp(Math.tanh((fp.exp5 * dir) / 5.0), -1, 1),
      clamp(1.0 - Math.abs(fp.rsi5 - (dir === 1 ? 56 : 62)) / 24.0, -1, 1),
      clamp(0.70, -1, 1),
      clamp(fp.liquidity && fp.liquidity.airPocketAbove && dir === 1 ? 0.85 : 0.35, -1, 1),
      clamp(Math.min(1, fp.trMin1 / 4500), -0.5, 1),
      clamp(dir * 0.55, -1, 1)
    ].map(function (n) { return Number(n.toFixed(4)); });
  }

  /* =========================================================================
   * 3. AUTÓPSIA INTERNA DA ONDA: CALIBRA STOP EM ATR + ELEGE MELHOR SURF
   * ========================================================================= */
  function analyzeWaveInternalsAndBestSurf(candles, entryIdx, side, entryPrice, atrAbs) {
    var dir = String(side || 'LONG').toUpperCase() === 'SHORT' ? -1 : 1;
    var entry = num(entryPrice, 0);
    var atr = Math.max(1e-12, num(atrAbs, entry * 0.012));
    var atrPct = entry > 0 ? ((atr / entry) * 100) : 1.2;

    if (!Array.isArray(candles) || entryIdx < 0 || entryIdx >= candles.length - 2 || entry <= 0) {
      return {
        mfePct: 6.0,
        maePct: 1.1,
        maeAtr: 0.90,
        recommendedStopAtr: 1.25,
        recommendedStopPct: Number(clamp(atrPct * 1.25, 0.85, 3.8).toFixed(2)),
        recommendedBeSpotPct: Number(clamp(atrPct * 0.95 + 0.18, 0.85, 2.2).toFixed(2)),
        bestSurfPid: 'SURF_FRACTAL_MTF_LIQ',
        bestSurfLabel: '🧭 Surf Fractal MTF + Piscinas Liq',
        bestSurfNetPct: 5.5,
        barsToPeak: 12
      };
    }

    var maxEnd = Math.min(candles.length - 1, entryIdx + 96);
    var maxFavPx = entry;
    var maxAdvBeforePeakPx = entry;
    var peakIdx = entryIdx + 1;

    for (var i = entryIdx + 1; i <= maxEnd; i++) {
      var b = candles[i];
      var fav = dir === 1 ? b.high : b.low;
      if ((fav - maxFavPx) * dir > 0) {
        maxFavPx = fav;
        peakIdx = i;
      }
    }

    for (var j = entryIdx + 1; j <= peakIdx; j++) {
      var bj = candles[j];
      var adv = dir === 1 ? bj.low : bj.high;
      if ((entry - adv) * dir > (entry - maxAdvBeforePeakPx) * dir) {
        maxAdvBeforePeakPx = adv;
      }
    }

    var mfePct = Math.max(0, ((maxFavPx - entry) * dir / entry) * 100);
    var maePct = Math.max(0, ((entry - maxAdvBeforePeakPx) * dir / entry) * 100);
    var maeAtr = maePct / Math.max(0.15, atrPct);

    var recStopAtr = Number(clamp(maeAtr + 0.30, 0.90, 2.35).toFixed(2));
    var recStopPct = Number(clamp(recStopAtr * atrPct, 0.80, 4.20).toFixed(2));
    var recBeSpotPct = Number(clamp(Math.max(0.85, atrPct * 0.92 + 0.18), 0.85, 2.25).toFixed(2));

    var closes = candles.slice(0, maxEnd + 1).map(function (x) { return x.close; });
    var ema21 = [];
    var k21 = 2 / 22;
    var prevE = closes[0] || entry;
    for (var e = 0; e < closes.length; e++) {
      prevE = closes[e] * k21 + prevE * (1 - k21);
      ema21.push(prevE);
    }

    var stopDistAbs = entry * (recStopPct / 100);
    var liq1Px = entry + dir * stopDistAbs * 1.45;
    var liq2Px = entry + dir * stopDistAbs * 2.85;
    var beStopPx = entry * (1 + dir * 0.0018);

    var bestSurf = SURF_PROFILES[0];
    var bestNet = -999;

    for (var p = 0; p < SURF_PROFILES.length; p++) {
      var prof = SURF_PROFILES[p];
      var activeStop = entry - dir * stopDistAbs;
      var hit1 = false, hit2 = false;
      var realized = 0, rem = 1.0;
      var trailMult = prof.mode === 'MEGA_WAVE_RUNNER' ? 2.85 : (prof.mode === 'CHANDELIER_CLIMAX' ? 2.10 : 1.75);
      var peakRun = entry;

      for (var k = entryIdx + 1; k <= maxEnd; k++) {
        var fk = candles[k];
        var favK = dir === 1 ? fk.high : fk.low;
        var advK = dir === 1 ? fk.low : fk.high;
        if ((favK - peakRun) * dir > 0) peakRun = favK;

        if (dir === 1 ? advK <= activeStop : advK >= activeStop) {
          realized += rem * (((activeStop - entry) * dir / entry) * 100);
          rem = 0;
          break;
        }

        if (!hit1 && (dir === 1 ? favK >= liq1Px : favK <= liq1Px)) {
          hit1 = true;
          realized += 0.25 * (((liq1Px - entry) * dir / entry) * 100);
          rem -= 0.25;
          if ((beStopPx - activeStop) * dir > 0) activeStop = beStopPx;
        }

        if (hit1 && !hit2 && (dir === 1 ? favK >= liq2Px : favK <= liq2Px)) {
          hit2 = true;
          realized += 0.25 * (((liq2Px - entry) * dir / entry) * 100);
          rem -= 0.25;
          var lock1 = entry + (liq1Px - entry) * 0.90;
          if ((lock1 - activeStop) * dir > 0) activeStop = lock1;
        }

        if (hit1) {
          if (prof.mode === 'EMA21_TRAIL' && k > entryIdx + 3) {
            if (dir === 1 ? fk.close < ema21[k] : fk.close > ema21[k]) {
              realized += rem * (((fk.close - entry) * dir / entry) * 100);
              rem = 0;
              break;
            }
          } else if (hit2) {
            var candStop = peakRun - dir * atr * trailMult;
            if ((candStop - activeStop) * dir > 0 && (fk.close - candStop) * dir > 0) {
              activeStop = candStop;
            }
          }
        }
      }

      if (rem > 0) {
        realized += rem * (((candles[maxEnd].close - entry) * dir / entry) * 100);
      }
      var netSpot = realized - ROUNDTRIP_COST_PCT;
      if (netSpot > bestNet) {
        bestNet = netSpot;
        bestSurf = prof;
      }
    }

    return {
      mfePct: Number(mfePct.toFixed(2)),
      maePct: Number(maePct.toFixed(2)),
      maeAtr: Number(maeAtr.toFixed(2)),
      recommendedStopAtr: recStopAtr,
      recommendedStopPct: recStopPct,
      recommendedBeSpotPct: recBeSpotPct,
      bestSurfPid: bestSurf.pid,
      bestSurfLabel: bestSurf.label,
      bestSurfNetPct: Number(bestNet.toFixed(2)),
      barsToPeak: Math.max(1, peakIdx - entryIdx)
    };
  }

  /* =========================================================================
   * 4. APRENDER E SALVAR MOEDA CAMPEÃ (MANUAL 1-CLIQUE OU AUTOMÁTICO)
   * ========================================================================= */
  async function syncPlaybooksToFirebase() {
    var dbUrl = DEFAULT_DB_URL;
    var secret = '';
    try {
      if (typeof localStorage !== 'undefined') {
        var cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg && cfg.enabled === false) return false;
        if (cfg && cfg.dbUrl && cfg.dbUrl.indexOf('https://') === 0) dbUrl = cfg.dbUrl.replace(/\/+$/, '');
        if (cfg && cfg.authSecret) secret = String(cfg.authSecret).trim();
      }
    } catch (_) {}

    try {
      var authQ = secret ? ('?auth=' + encodeURIComponent(secret)) : '';
      var res = await fetch(dbUrl + '/encryptos_v5/champion_playbooks.json' + authQ, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: VERSION,
          updatedAt: Date.now(),
          count: state.playbooks.length,
          items: state.playbooks.slice(0, MAX_PLAYBOOKS)
        })
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function pullPlaybooksFromFirebase() {
    var dbUrl = DEFAULT_DB_URL;
    var secret = '';
    try {
      if (typeof localStorage !== 'undefined') {
        var cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg && cfg.enabled === false) return state.playbooks;
        if (cfg && cfg.dbUrl && cfg.dbUrl.indexOf('https://') === 0) dbUrl = cfg.dbUrl.replace(/\/+$/, '');
        if (cfg && cfg.authSecret) secret = String(cfg.authSecret).trim();
      }
    } catch (_) {}

    try {
      var authQ = secret ? ('?auth=' + encodeURIComponent(secret)) : '';
      var res = await fetch(dbUrl + '/encryptos_v5/champion_playbooks.json' + authQ, { cache: 'no-store' });
      if (!res.ok) return state.playbooks;
      var data = await res.json();
      if (data && Array.isArray(data.items) && data.items.length) {
        state.playbooks = data.items.slice(0, MAX_PLAYBOOKS);
        saveLocalPlaybooks();
      }
    } catch (_) {}
    return state.playbooks;
  }

  function learnChampionFromTrade(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var tf = String(o.tf || '15m').toLowerCase();
    var candles = Array.isArray(o.candles) ? o.candles : [];
    var entryIdx = o.entryIdx !== undefined ? Number(o.entryIdx) : Math.max(0, candles.length - 12);
    var entryPx = num(o.entryPrice, candles[entryIdx] ? candles[entryIdx].close : 0);
    if (entryPx <= 0) return null;

    var atrAbs = num(o.atr, 0) || (entryPx * 0.012);
    var fp = captureEassetsPanelFingerprint(o.coinEas, o.feature, o.liqSnap);
    var vec16 = encodePanelAndFeatureVec16(fp, o.feature, side);
    var wave = analyzeWaveInternalsAndBestSurf(candles, entryIdx, side, entryPx, atrAbs);

    var trapType = String(o.trapType || (side === 'SHORT' ? 'LONG_TRAP' : 'SHORT_TRAP')).toUpperCase();
    var id = 'PB_' + sym + '_' + side + '_' + tf + '_' + Math.floor(Date.now() / 60000);

    var playbook = {
      id: id,
      symbol: sym,
      side: side,
      tf: tf,
      trapType: trapType,
      name: '🏆 Molde ' + sym.replace('USDT', '') + ' (' + side + ' · ' + wave.bestSurfLabel.replace(/^[^\s]+\s/, '') + ')',
      createdAt: Date.now(),
      samplesCount: 1,
      winRatePct: 100,
      avgMfePct: wave.mfePct,
      avgMaePct: wave.maePct,
      fingerprint: fp,
      vec16: vec16,
      executionRecipe: {
        recommendedStopAtr: wave.recommendedStopAtr,
        recommendedStopPct: wave.recommendedStopPct,
        recommendedBeSpotPct: wave.recommendedBeSpotPct,
        bestSurfPid: wave.bestSurfPid,
        bestSurfLabel: wave.bestSurfLabel,
        bestSurfNetPct: wave.bestSurfNetPct,
        barsToPeak: wave.barsToPeak,
        minOiTr5: side === 'LONG' ? Math.max(0.25, Number((fp.oiTr5 * 0.45).toFixed(2))) : Math.min(-0.25, Number((fp.oiTr5 * 0.45).toFixed(2))),
        maxLsr5: side === 'LONG' ? Math.max(1.10, Number((fp.lsr5 * 1.25).toFixed(2))) : 6.0,
        minLsr5: side === 'SHORT' ? Math.min(1.85, Number((fp.lsr5 * 0.85).toFixed(2))) : 0,
        minTrMin1: Math.max(500, Math.round(fp.trMin1 * 0.45))
      }
    };

    var merged = false;
    for (var i = 0; i < state.playbooks.length; i++) {
      var ex = state.playbooks[i];
      if (ex.side === side && ex.trapType === trapType && ex.executionRecipe && ex.executionRecipe.bestSurfPid === wave.bestSurfPid) {
        var sim = computeVec16SimilarityPct(vec16, ex.vec16);
        if (sim >= 84) {
          var nOld = ex.samplesCount || 1;
          var nNew = nOld + 1;
          ex.samplesCount = nNew;
          ex.avgMfePct = Number(((ex.avgMfePct * nOld + wave.mfePct) / nNew).toFixed(2));
          ex.avgMaePct = Number(((ex.avgMaePct * nOld + wave.maePct) / nNew).toFixed(2));
          ex.executionRecipe.recommendedStopAtr = Number(((ex.executionRecipe.recommendedStopAtr * nOld + wave.recommendedStopAtr) / nNew).toFixed(2));
          ex.executionRecipe.recommendedStopPct = Number(((ex.executionRecipe.recommendedStopPct * nOld + wave.recommendedStopPct) / nNew).toFixed(2));
          for (var j = 0; j < 16; j++) {
            ex.vec16[j] = Number(((ex.vec16[j] * nOld + vec16[j]) / nNew).toFixed(4));
          }
          ex.updatedAt = Date.now();
          playbook = ex;
          merged = true;
          break;
        }
      }
    }

    if (!merged) {
      state.playbooks.unshift(playbook);
      if (state.playbooks.length > MAX_PLAYBOOKS) state.playbooks.length = MAX_PLAYBOOKS;
    }

    saveLocalPlaybooks();
    syncPlaybooksToFirebase();
    return playbook;
  }

  /* =========================================================================
   * 5. MATCHING AO VIVO: ENCAIXA NOVAS MOEDAS NOS MOLDES DE CAMPEÃS
   * ========================================================================= */
  function computeVec16SimilarityPct(vA, vB) {
    if (!Array.isArray(vA) || !Array.isArray(vB) || vA.length !== 16 || vB.length !== 16) return 0;
    var weightedDist = 0;
    for (var i = 0; i < 16; i++) {
      var diff = Math.abs((Number(vA[i]) || 0) - (Number(vB[i]) || 0)) / 2;
      weightedDist += diff * VEC16_WEIGHTS[i];
    }
    return Math.round(clamp((1 - weightedDist / WEIGHT_SUM) * 100, 0, 100));
  }

  function matchCandidateToPlaybook(opts) {
    var o = opts || {};
    var sym = normSym(o.symbol);
    var side = String(o.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    if (!state.playbooks.length) {
      return { matched: false, similarityPct: 0, playbook: null, adaptedPlan: null };
    }

    var fp = captureEassetsPanelFingerprint(o.coinEas, o.feature, o.liqSnap);
    var candVec16 = encodePanelAndFeatureVec16(fp, o.feature, side);

    var bestPb = null;
    var bestSim = 0;

    for (var i = 0; i < state.playbooks.length; i++) {
      var pb = state.playbooks[i];
      if (!pb || pb.side !== side) continue;
      var rec = pb.executionRecipe || {};

      if (side === 'LONG' && rec.minOiTr5 && fp.oiTr5 < rec.minOiTr5 * 0.5) continue;
      if (side === 'SHORT' && rec.minLsr5 && fp.lsr5 < rec.minLsr5 * 0.85) continue;

      var sim = computeVec16SimilarityPct(candVec16, pb.vec16);
      if (sim > bestSim) {
        bestSim = sim;
        bestPb = pb;
      }
    }

    if (!bestPb || bestSim < 76) {
      return { matched: false, similarityPct: bestSim, playbook: bestPb, adaptedPlan: null };
    }

    var recipe = bestPb.executionRecipe || {};
    var riskApi = getAdaptiveRisk();
    var entry = num(o.entryPrice, 0);
    var atrAbs = num(o.atr, 0) || (entry * 0.012);
    var learnedStopDistAbs = atrAbs * (recipe.recommendedStopAtr || 1.3);
    var rawStop = side === 'LONG' ? (entry - learnedStopDistAbs) : (entry + learnedStopDistAbs);

    var adaptedPlan = (riskApi && entry > 0)
      ? riskApi.computePersonalizedTradePlan({
          symbol: sym,
          side: side,
          tf: o.tf || bestPb.tf || '15m',
          entryPrice: entry,
          rawStopPrice: rawStop,
          atr: atrAbs,
          candles: o.candles,
          feature: o.feature,
          coinEas: o.coinEas,
          btcEas: o.btcEas,
          btcRegime: o.btcRegime,
          liqSnap: o.liqSnap,
          trapType: bestPb.trapType,
          setupBucket: bestPb.trapType === 'LONG_TRAP' ? 'LONG_TRAP_SHORT' : 'SHORT_TRAP_LONG',
          score: Math.max(num(o.score, 76), bestSim),
          mlProb: o.mlProb,
          capitalUsd: o.capitalUsd,
          riskPerTradePct: o.riskPerTradePct,
          userMaxLev: o.userMaxLev,
          beSpotPct: recipe.recommendedBeSpotPct
        })
      : null;

    if (adaptedPlan && adaptedPlan.feasible) {
      adaptedPlan.championPlaybookId = bestPb.id;
      adaptedPlan.championPlaybookName = bestPb.name;
      adaptedPlan.championSimilarityPct = bestSim;
      adaptedPlan.recommendedSurfPid = recipe.bestSurfPid;
      adaptedPlan.recommendedSurfLabel = recipe.bestSurfLabel;
    }

    return {
      matched: true,
      similarityPct: bestSim,
      playbook: bestPb,
      recipe: recipe,
      adaptedPlan: adaptedPlan && adaptedPlan.feasible ? adaptedPlan : null
    };
  }

  /* =========================================================================
   * 6. BOTÃO 1-TOQUE NO CHART.HTML ("🧬 Clonar Campeã") + LISTENER DE TRADES
   * ========================================================================= */
  function cloneActiveChartChampion() {
    var bridge = root && root.__EQ_CHART_BRIDGE__;
    var st = bridge && typeof bridge.getState === 'function' ? bridge.getState() : null;
    if (!st || !Array.isArray(st.candles) || st.candles.length < 20) {
      toast('Abra o gráfico de uma moeda primeiro para clonar o molde.', 'warn');
      return null;
    }

    var candles = st.candles;
    var side = (st.aiCurrent && st.aiCurrent.livePlan && st.aiCurrent.livePlan.side) || 'LONG';
    var startScan = Math.max(6, candles.length - 36);
    var bestIdx = candles.length - 8;
    if (side === 'SHORT') {
      var hi = -Infinity;
      for (var i = startScan; i < candles.length - 3; i++) {
        if (candles[i].high > hi) { hi = candles[i].high; bestIdx = i; }
      }
    } else {
      var lo = Infinity;
      for (var j = startScan; j < candles.length - 3; j++) {
        if (candles[j].low < lo) { lo = candles[j].low; bestIdx = j; }
      }
    }

    var pb = learnChampionFromTrade({
      symbol: st.symbol,
      side: side,
      tf: st.tf,
      candles: candles,
      entryIdx: bestIdx,
      entryPrice: candles[bestIdx].close,
      coinEas: st.eassetsCoin || {},
      liqSnap: root.__EQ_CHART_LIQ_SNAP__ || null
    });

    if (pb) {
      toast('🏆 Molde Campeão salvo: ' + pb.name + ' (Stop ' + pb.executionRecipe.recommendedStopAtr + ' ATR · ' + pb.executionRecipe.bestSurfLabel + ')', 'ok');
    }
    return pb;
  }

  function injectCloneButtonInChart() {
    if (typeof document === 'undefined') return;
    var mlBtn = document.getElementById('btn-open-ml-tab');
    if (!mlBtn || !mlBtn.parentElement || document.getElementById('btn-clone-champion')) return;
    var btn = document.createElement('button');
    btn.id = 'btn-clone-champion';
    btn.type = 'button';
    btn.title = 'Capturar dados eAssets + Stop ATR + Surf desta Moeda Campeã';
    btn.textContent = '🏆 Clonar';
    btn.className = 'hidden sm:inline-flex bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#00ff88] font-bold transition';
    btn.onclick = cloneActiveChartChampion;
    mlBtn.insertAdjacentElement('afterend', btn);
  }

  function boot() {
    if (state.hooked) return;
    state.hooked = true;
    injectCloneButtonInChart();
    pullPlaybooksFromFirebase();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('eq5:paperbot-closed', function (ev) {
        var rec = ev && ev.detail;
        if (!rec || (num(rec.maxWavePct, 0) < 5.5 && num(rec.roePct, 0) < 35)) return;
        var bridge = root && root.__EQ_CHART_BRIDGE__ && root.__EQ_CHART_BRIDGE__.getState ? root.__EQ_CHART_BRIDGE__.getState() : {};
        var coinEas = (root && root.__ENCRYPTOS_CLOUD_LATEST__ && root.__ENCRYPTOS_CLOUD_LATEST__.coins && root.__ENCRYPTOS_CLOUD_LATEST__.coins[rec.symbol]) || {};
        learnChampionFromTrade({
          symbol: rec.symbol,
          side: rec.side,
          tf: rec.tf || '15m',
          candles: bridge.symbol === rec.symbol ? bridge.candles : [],
          entryPrice: rec.entry,
          coinEas: coinEas
        });
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    SURF_PROFILES: SURF_PROFILES,
    getPlaybooks: function () { return state.playbooks.slice(); },
    captureEassetsPanelFingerprint: captureEassetsPanelFingerprint,
    analyzeWaveInternalsAndBestSurf: analyzeWaveInternalsAndBestSurf,
    learnChampionFromTrade: learnChampionFromTrade,
    matchCandidateToPlaybook: matchCandidateToPlaybook,
    cloneActiveChartChampion: cloneActiveChartChampion,
    syncPlaybooksToFirebase: syncPlaybooksToFirebase,
    pullPlaybooksFromFirebase: pullPlaybooksFromFirebase,
    boot: boot
  };
});

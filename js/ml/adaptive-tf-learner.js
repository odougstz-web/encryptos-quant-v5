/**
 * CÉREBRO AUTO-SELETOR MULTI-TIMEFRAME & MEMÓRIA DO ROBÔ — js/ml/adaptive-tf-learner.js (v1.0)
 * Zero Build Step | Zero Dependências | Safari iOS & GitHub Pages Ready | Sync Firebase Cloud
 *
 * O que este motor faz:
 * 1. Testa cada moeda nos timeframes ['1m', '5m', '15m', '1h'] usando Walk-Forward (70% IS / 30% OOS) pós-custos (0,15%).
 * 2. Aplica Filtro Anti-Ruído & Anti-Overtrading (bloqueia 1m quando ATR é engolido pelas taxas ou expectância/trade é baixa).
 * 3. Refina o DNA da estratégia campeã e extrai a "Assinatura dos Gains" (RSI, Salto TPS, CVD e Caixa dos trades vencedores).
 * 4. Coloca em QUARENTENA moedas erráticas que falham no Teste Cego (OOS) em todos os timeframes.
 * 5. Salva e sincroniza o Mapa Campeão (Moeda -> Melhor TF + Melhor Estratégia) no LocalStorage e no Firebase (/encryptos_v5/learned_profiles).
 * 6. Auto-injeta seu painel de controle na aba Paper Bot (index.html) e no Laboratório (backtest.html).
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosAdaptiveLearner = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const STORAGE_KEY = 'eq_adaptive_coin_profiles_v1';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_FIREBASE_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const CANDIDATE_TFS = ['1m', '5m', '15m', '1h'];
  const PROFILE_TTL_MS = 18 * 60 * 60 * 1000; // 18 horas de validade recomendada antes de re-calibrar

  const state = {
    registry: loadLocalRegistry(),
    training: false,
    abortFlag: false,
    include1m: true,
    candleLimit: 420,
    maxBasketCoins: 16,
    progressPct: 0,
    progressText: '',
    filterMode: 'ALL' // 'ALL' | 'APPROVED' | 'QUARANTINE'
  };

  /* =========================================================================
   * 1. UTILITÁRIOS E PERSISTÊNCIA (LOCALSTORAGE + FIREBASE REST)
   * ========================================================================= */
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

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function loadLocalRegistry() {
    const empty = { version: '1.0.0', updatedAt: 0, profiles: {} };
    try {
      if (typeof localStorage !== 'undefined') {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (parsed && parsed.profiles && typeof parsed.profiles === 'object') {
          return { ...empty, ...parsed };
        }
      }
    } catch (_) {}
    return empty;
  }

  function saveLocalRegistry() {
    state.registry.updatedAt = Date.now();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state.registry));
      }
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('eq:adaptive-profiles-updated', {
          detail: getSummaryStats()
        }));
      }
    } catch (_) {}
  }

  function getCloudEndpoint(subPath = 'learned_profiles') {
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
    const clean = String(subPath || '').replace(/^\/+/, '');
    const base = `${dbUrl}/encryptos_v5/${clean}.json`;
    return secret ? `${base}?auth=${encodeURIComponent(secret)}` : base;
  }

  async function pushProfilesToCloud(profilesPatch) {
    const url = getCloudEndpoint('learned_profiles');
    if (!url || !profilesPatch || !Object.keys(profilesPatch).length || typeof fetch !== 'function') return false;
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(profilesPatch)
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function pullProfilesFromCloud() {
    const url = getCloudEndpoint('learned_profiles');
    if (!url || typeof fetch !== 'function') return { ok: false, merged: 0 };
    try {
      const res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!res.ok) return { ok: false, merged: 0 };
      const remoteMap = await res.json();
      if (!remoteMap || typeof remoteMap !== 'object') return { ok: true, merged: 0 };

      let merged = 0;
      for (const [rawKey, prof] of Object.entries(remoteMap)) {
        if (!prof || typeof prof !== 'object' || !prof.symbol) continue;
        const sym = normSym(rawKey);
        const local = state.registry.profiles[sym];
        if (!local || Number(prof.learnedAt || 0) > Number(local.learnedAt || 0)) {
          state.registry.profiles[sym] = prof;
          merged++;
        }
      }
      if (merged > 0) {
        saveLocalRegistry();
        renderLearnerWidget();
      }
      return { ok: true, merged };
    } catch (_) {
      return { ok: false, merged: 0 };
    }
  }

  async function fetchJsonSafe(url) {
    try {
      const res = await fetch(url);
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  function mapKline(k) {
    return {
      time: Math.floor(Number(k[0]) / 1000),
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[7]) || parseFloat(k[5]) * parseFloat(k[4]),
      trades: Number(k[8]) || 0,
      takerBuyVol: parseFloat(k[10]) || parseFloat(k[7]) * 0.5
    };
  }

  /* =========================================================================
   * 2. EXTRAÇÃO DA ASSINATURA DOS GAINS & AVALIAÇÃO ANTI-RUÍDO POR TIMEFRAME
   * ========================================================================= */
  function calcAverageAtrPct(features) {
    if (!Array.isArray(features) || !features.length) return 0;
    const slice = features.slice(-120);
    let sum = 0;
    let cnt = 0;
    for (const f of slice) {
      if (f && f.close > 0 && Number.isFinite(f.atr)) {
        sum += (f.atr / f.close) * 100;
        cnt++;
      }
    }
    return cnt > 0 ? Number((sum / cnt).toFixed(3)) : 0;
  }

  function medianOf(nums, fallback = 0) {
    const arr = (nums || []).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    if (!arr.length) return fallback;
    const mid = Math.floor(arr.length / 2);
    return arr.length % 2 !== 0 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  }

  /**
   * Captura e organiza tudo o que realmente funcionou nos trades VENCEDORES (WIN) daquela moeda/TF
   */
  function extractWinningSignature(signals) {
    const wins = (signals || []).filter((s) => s && s.outcome === 'WIN' && s.featureSnap);
    if (!wins.length) {
      return {
        winSample: 0,
        minTpsJump: 1.35,
        rsiBand: [48, 71],
        medianRsi: 58,
        medianCvdPct: 2.2,
        avgCoilBars: 3,
        boxOrSweepRatePct: 0,
        avgWinPct: 0
      };
    }

    const rsis = wins.map((w) => w.featureSnap.rsi).filter(Number.isFinite).sort((a, b) => a - b);
    const tpsJumps = wins.map((w) => w.featureSnap.tpsJumpRatio).filter(Number.isFinite).sort((a, b) => a - b);
    const cvds = wins.map((w) => w.featureSnap.cvdImb4Pct).filter(Number.isFinite);
    const coils = wins.map((w) => w.featureSnap.coilDurationBars || 0);
    const boxOrSweepCnt = wins.filter((w) =>
      w.featureSnap.rangeReleaseUp || w.featureSnap.boxSweepReclaimUp || w.featureSnap.coiledFuel
    ).length;
    const avgWinPct = wins.reduce((acc, w) => acc + (Number(w.resultPct) || 0), 0) / wins.length;

    const lowIdx = Math.max(0, Math.floor(rsis.length * 0.15));
    const highIdx = Math.min(rsis.length - 1, Math.ceil(rsis.length * 0.85));
    const tpsP25 = tpsJumps[Math.max(0, Math.floor(tpsJumps.length * 0.25))] || 1.35;

    return {
      winSample: wins.length,
      minTpsJump: Number(Math.max(1.15, Math.min(2.2, tpsP25)).toFixed(2)),
      rsiBand: [
        Math.round(rsis[lowIdx] ?? 48),
        Math.round(rsis[highIdx] ?? 71)
      ],
      medianRsi: Number(medianOf(rsis, 58).toFixed(1)),
      medianCvdPct: Number(medianOf(cvds, 2.5).toFixed(2)),
      avgCoilBars: Number((coils.reduce((a, b) => a + b, 0) / coils.length).toFixed(1)),
      boxOrSweepRatePct: Math.round((boxOrSweepCnt / wins.length) * 100),
      avgWinPct: Number(avgWinPct.toFixed(2))
    };
  }

  /**
   * Pontua um Timeframe específico aplicando rigor fora da amostra (OOS 30%) + Barreira de Taxas (0,15%)
   */
  function scoreTimeframeCandidate(tf, stratRes, avgAtrPct) {
    const st = stratRes.stats;
    const totalExec = st.totalExec || 0;
    const netPct = st.netReturnPct || 0;
    const oosPct = st.oosNetPct || 0;
    const inSamplePct = netPct - oosPct;
    const expTrade = st.expectancyPct || 0;
    const pf = Math.min(6, st.profitFactor || 0);
    const wr = st.winRate || 0;
    const dd = st.maxDrawdownPct || 0;

    let noisePenalty = 0;
    let hardVeto = false;
    const vetoReasons = [];

    // 1. Barreira de Custo vs ATR (elimina 1m e 5m de baixa amplitude onde 0,15% corrói tudo)
    if (tf === '1m' && avgAtrPct < 0.40) {
      noisePenalty += 42;
      hardVeto = true;
      vetoReasons.push(`ATR 1m curto (${avgAtrPct.toFixed(2)}%) vs 0.15% taxa`);
    } else if (tf === '5m' && avgAtrPct < 0.26) {
      noisePenalty += 24;
      vetoReasons.push(`ATR 5m comprimido (${avgAtrPct.toFixed(2)}%)`);
    }

    // 2. Anti-Overtrading (muitas entradas com expectância fina por operação)
    const minExpRequired = tf === '1m' ? 0.48 : tf === '5m' ? 0.34 : 0.28;
    if (totalExec > 0 && expTrade < minExpRequired) {
      noisePenalty += tf === '1m' ? 28 : 16;
      if (expTrade <= 0.12) hardVeto = true;
      vetoReasons.push(`Expectância baixa (${fmtSigned(expTrade, 2, '%')}/trade)`);
    }
    if (tf === '1m' && totalExec > 18 && wr < 58) {
      noisePenalty += 25;
      hardVeto = true;
      vetoReasons.push(`Excesso de ruído (${totalExec} entradas)`);
    }

    // 3. Amostra Mínima Confiável
    // 3. Amostra mínima: duas ou três operações não sustentam a escolha de um timeframe.
    const minTrades = 20;
    if (totalExec < minTrades) {
      noisePenalty += 42;
      hardVeto = true;
      vetoReasons.push(`Amostra insuficiente (${totalExec}/${minTrades} operações)`);
    }

    // 4. Prova cega OOS: exige operações fora da amostra, não apenas retorno agregado.
    const oosClosed = Number(st.oosTrades ?? ((st.oosWins || 0) + (st.oosLosses || 0))) || 0;
    if (oosClosed < 5) {
      noisePenalty += 36;
      hardVeto = true;
      vetoReasons.push(`OOS sem amostra confiável (${oosClosed}/5 operações)`);
    }
    if (oosPct <= 0) {
      noisePenalty += Math.abs(oosPct) * 2.4 + 18;
      hardVeto = true;
      vetoReasons.push(`Reprovada no Teste Cego OOS (${fmtSigned(oosPct, 1, '%')})`);
    }

    const championScore = Number((
      oosPct * 2.25 +
      inSamplePct * 0.75 +
      expTrade * 14.0 +
      Math.min(5, pf) * 8.0 +
      wr * 0.35 -
      dd * 1.45 -
      noisePenalty
    ).toFixed(1));

    return {
      tf,
      championScore,
      hardVeto,
      vetoReason: vetoReasons[0] || '',
      avgAtrPct,
      stratRes
    };
  }

  /* =========================================================================
   * 3. MOTOR DE TREINAMENTO MULTI-TIMEFRAME POR MOEDA E EM LOTE
   * ========================================================================= */
  async function learnSingleCoinMultiTf(rawSymbol, sharedCache = {}) {
    const engine = typeof globalThis !== 'undefined' ? globalThis.EncryptosBacktestEngine : null;
    if (!engine || typeof engine.runFullOptimization !== 'function') {
      return { ok: false, reason: 'Motor EncryptosBacktestEngine indisponível.' };
    }

    const sym = normSym(rawSymbol);
    const limit = state.candleLimit || 420;
    const tfsToTest = state.include1m ? CANDIDATE_TFS : CANDIDATE_TFS.filter((t) => t !== '1m');

    // Busca derivativos únicos necessários ('5m' serve tanto p/ 1m quanto p/ 5m!)
    const [oi5m, lsr5m, oi15m, lsr15m, oi1h, lsr1h] = await Promise.all([
      fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=5m&limit=240`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=5m&limit=240`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=15m&limit=240`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=15m&limit=240`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=200`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=1h&limit=200`)
    ]);

    const parseOi = (arr) => Array.isArray(arr)
      ? arr.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value))
      : [];
    const parseLsr = (arr) => Array.isArray(arr)
      ? arr.map((x) => ({ time: Math.floor(Number(x.timestamp) / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value))
      : [];

    const derivByTf = {
      '1m': { oi: parseOi(oi5m), lsr: parseLsr(lsr5m) },
      '5m': { oi: parseOi(oi5m), lsr: parseLsr(lsr5m) },
      '15m': { oi: parseOi(oi15m), lsr: parseLsr(lsr15m) },
      '1h': { oi: parseOi(oi1h), lsr: parseLsr(lsr1h) }
    };

    const eassetsSnap =
      sharedCache.eassetsMap?.[sym] ||
      globalThis.EncryptosCloudSync?.getCoinSnapshot?.(sym) ||
      null;
    const timelineRows =
      sharedCache.timelineMap?.[sym] ||
      globalThis.EncryptosCloudSync?.getCoinTimeline?.(sym) ||
      null;

    // Busca klines dos 4 timeframes da moeda em paralelo
    const klinesByTfEntries = await Promise.all(
      tfsToTest.map(async (tf) => {
        let raw = (sym === 'BTCUSDT' && sharedCache.btcRawByTf?.[tf])
          ? sharedCache.btcRawByTf[tf]
          : await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${limit}`);
        if (!Array.isArray(raw) || raw.length < 45) {
          raw = await fetchJsonSafe(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`);
        }
        return [tf, Array.isArray(raw) && raw.length >= 45 ? raw.map(mapKline) : null];
      })
    );

    const evaluatedTfs = [];

    for (const [tf, candles] of klinesByTfEntries) {
      if (!candles) continue;

      let btcCandles = sharedCache.btcCandlesByTf?.[tf] || null;
      if (!btcCandles && sym !== 'BTCUSDT') {
        const btcRaw = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=${limit}`);
        btcCandles = Array.isArray(btcRaw) ? btcRaw.map(mapKline) : [];
        if (sharedCache.btcCandlesByTf) sharedCache.btcCandlesByTf[tf] = btcCandles;
      }

      const opt = engine.runFullOptimization({
        symbol: sym,
        tf,
        mode: 'IGNITION_LONG',
        candles,
        btcCandles: sym === 'BTCUSDT' ? candles : (btcCandles || []),
        oiPoints: derivByTf[tf]?.oi || [],
        lsrPoints: derivByTf[tf]?.lsr || [],
        eassetsSnapshot: eassetsSnap,
        timelineRows,
        respectPanelMaster: false
      });

      if (!opt || !opt.ok || !opt.best) continue;

      let chosenStrat = opt.best;

      // Auto-Refinamento de DNA: testa cortar stops se melhora ou mantém o OOS 30% sem secar a amostra
      if (chosenStrat.stats.losses >= 2 && typeof engine.refineStrategyDna === 'function') {
        const refRes = engine.refineStrategyDna(chosenStrat, opt.features, sym);
        if (
          refRes?.ok &&
          refRes.refined &&
          refRes.refined.stats.totalExec >= 3 &&
          refRes.refined.stats.oosNetPct >= chosenStrat.stats.oosNetPct &&
          refRes.refined.stats.netReturnPct > chosenStrat.stats.netReturnPct
        ) {
          chosenStrat = refRes.refined;
        }
      }

      const avgAtrPct = calcAverageAtrPct(opt.features);
      evaluatedTfs.push(scoreTimeframeCandidate(tf, chosenStrat, avgAtrPct));
    }

    if (!evaluatedTfs.length) {
      return { ok: false, reason: `Sem histórico suficiente para ${sym}.` };
    }

    evaluatedTfs.sort((a, b) => b.championScore - a.championScore);

    // Prioriza sempre um candidato sem hardVeto; se todos tiverem veto, vai p/ Quarentena
    const cleanWinner = evaluatedTfs.find((c) => {
      const s = c.stratRes.stats || {};
      const oosTrades = Number(s.oosTrades ?? ((s.oosWins || 0) + (s.oosLosses || 0))) || 0;
      return !c.hardVeto &&
        Number(s.totalExec || 0) >= 20 &&
        oosTrades >= 5 &&
        Number(s.netReturnPct || 0) >= 1.0 &&
        Number(s.oosNetPct || 0) > 0 &&
        Number(s.profitFactor || 0) >= 1.30 &&
        Number(s.expectancyPct || 0) >= 0.28;
    });

    const topEntry = cleanWinner || evaluatedTfs[0];
    const st = topEntry.stratRes.stats;
    const isApproved = Boolean(cleanWinner);
    const isAPlus = Boolean(
      isApproved &&
      st.totalExec >= 40 &&
      (Number(st.oosTrades ?? ((st.oosWins || 0) + (st.oosLosses || 0))) || 0) >= 10 &&
      st.oosNetPct >= 2.5 &&
      st.winRate >= 62 &&
      st.profitFactor >= 1.75 &&
      st.expectancyPct >= 0.55
    );

    const status = isAPlus ? 'APPROVED_A_PLUS' : (isApproved ? 'APPROVED' : 'QUARANTINE');
    const oosTradesForConfidence = Number(st.oosTrades ?? ((st.oosWins || 0) + (st.oosLosses || 0))) || 0;
    const rawConfidence = 40 +
      Math.min(22, st.oosNetPct * 2.2) +
      Math.min(18, (st.winRate - 45) * 0.5) +
      Math.min(18, st.profitFactor * 4.5);
    // Confiança encolhida em direção a 50 quando a amostra ainda é pequena.
    const sampleReliability = Math.min(1, Number(st.totalExec || 0) / 40, oosTradesForConfidence / 10);
    const confidence = isApproved
      ? Math.max(50, Math.min(90, Math.round(50 + (rawConfidence - 50) * sampleReliability)))
      : Math.max(10, Math.min(45, Math.round(25 + st.netReturnPct)));

    const winningSignature = extractWinningSignature(topEntry.stratRes.signals);
    const extractedSpec = typeof engine.extractStrategySpec === 'function'
      ? engine.extractStrategySpec(topEntry.stratRes, {
          symbol: sym,
          tf: topEntry.tf,
          stats: st,
          customName: `🧠 ${sym.replace('USDT', '')} [${topEntry.tf.toUpperCase()}] · ${topEntry.stratRes.strategy.stopLabel}`
        })
      : null;

    const now = Date.now();
    const profile = {
      symbol: sym,
      status,
      bestTf: topEntry.tf,
      strategyId: extractedSpec?.id || topEntry.stratRes.id,
      rawStrategyId: topEntry.stratRes.id,
      strategyName: topEntry.stratRes.strategy.name,
      stopLabel: topEntry.stratRes.strategy.stopLabel,
      ruleId: topEntry.stratRes.strategy.ruleId,
      riskPid: topEntry.stratRes.strategy.riskPid,
      dnaSpec: extractedSpec,
      confidence,
      quarantineReason: !isApproved ? (topEntry.vetoReason || `Retorno/OOS insuficiente (${fmtSigned(st.netReturnPct, 1, '%')})`) : '',
      stats: {
        winRate: st.winRate,
        wins: st.wins,
        losses: st.losses,
        scratches: st.scratches || 0,
        totalExec: st.totalExec,
        netReturnPct: st.netReturnPct,
        oosNetPct: st.oosNetPct,
        oosWinRate: st.oosWinRate || 0,
        expectancyPct: st.expectancyPct,
        profitFactor: st.profitFactor,
        maxDrawdownPct: st.maxDrawdownPct,
        maxWavePct: st.maxWavePct,
        avgAtrPct: topEntry.avgAtrPct
      },
      winningSignature,
      tfRanking: evaluatedTfs.map((c) => ({
        tf: c.tf,
        netPct: c.stratRes.stats.netReturnPct,
        oosPct: c.stratRes.stats.oosNetPct,
        winRate: c.stratRes.stats.winRate,
        trades: c.stratRes.stats.totalExec,
        expTrade: c.stratRes.stats.expectancyPct,
        pf: c.stratRes.stats.profitFactor,
        atrPct: c.avgAtrPct,
        score: c.championScore,
        vetoReason: c.vetoReason
      })),
      learnedAt: now,
      expiresAt: now + PROFILE_TTL_MS
    };

    state.registry.profiles[sym] = profile;
    saveLocalRegistry();
    pushProfilesToCloud({ [sym]: profile }).catch(() => {});

    return { ok: true, profile };
  }

  function resolveCandidateBasketSymbols(customList = null) {
    if (Array.isArray(customList) && customList.length) {
      return Array.from(new Set(customList.map(normSym))).filter((s) => s !== 'BTCUSDT').slice(0, state.maxBasketCoins);
    }

    // 1. Se estiver no backtest.html com input de símbolos preenchido, usa a cesta da tela
    if (typeof document !== 'undefined') {
      const inp = document.getElementById('symbols-input');
      if (inp && inp.value && inp.value.trim().length > 3) {
        const list = inp.value.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean).map(normSym).filter((s) => s !== 'BTCUSDT');
        if (list.length) return Array.from(new Set(list)).slice(0, state.maxBasketCoins);
      }
    }

    // 2. Puxa da Nuvem Firebase 15s (EncryptosCloudSync) priorizando moedas com movimento/fluxo
    const cloudBatch = globalThis.EncryptosCloudSync?.getLatestBatch?.();
    if (cloudBatch?.coins && Object.keys(cloudBatch.coins).length > 0) {
      const syms = Object.keys(cloudBatch.coins).map(normSym).filter((s) => s !== 'BTCUSDT');
      if (syms.length) return syms.slice(0, state.maxBasketCoins);
    }

    // 3. Fallback líquido padrão
    return [
      'SOLUSDT', 'SUIUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'LINKUSDT',
      'AVAXUSDT', 'NEARUSDT', 'INJUSDT', 'CKBUSDT', 'AAVEUSDT', 'PENDLEUSDT'
    ].slice(0, state.maxBasketCoins);
  }

  async function learnBasketMultiTf(customSymbols = null) {
    if (state.training) return null;
    const symbols = resolveCandidateBasketSymbols(customSymbols);
    if (!symbols.length) return null;

    state.training = true;
    state.abortFlag = false;
    state.progressPct = 2;
    state.progressText = 'Carregando referência mestre BTCUSDT (1m, 5m, 15m, 1H)...';
    renderLearnerWidget();

    const limit = state.candleLimit || 420;
    const tfs = state.include1m ? CANDIDATE_TFS : CANDIDATE_TFS.filter((t) => t !== '1m');

    try {
      const btcEntries = await Promise.all(
        tfs.map(async (tf) => {
          const raw = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=${limit}`);
          return [tf, Array.isArray(raw) ? raw : null];
        })
      );

      const btcRawByTf = {};
      const btcCandlesByTf = {};
      for (const [tf, raw] of btcEntries) {
        if (raw) {
          btcRawByTf[tf] = raw;
          btcCandlesByTf[tf] = raw.map(mapKline);
        }
      }

      const sharedCache = { btcRawByTf, btcCandlesByTf };
      const cloudPatch = {};
      let done = 0;

      // Processa 2 moedas por vez para velocidade alta sem estourar rate-limit no celular
      for (let i = 0; i < symbols.length; i += 2) {
        if (state.abortFlag) break;
        const pair = symbols.slice(i, i + 2);
        state.progressPct = Math.round(((i + 1) / symbols.length) * 100);
        state.progressText = `Aprendendo melhor TF [${pair.join(', ')}] (${Math.min(symbols.length, i + pair.length)}/${symbols.length})...`;
        renderLearnerWidget();

        const resArr = await Promise.all(
          pair.map((sym) => learnSingleCoinMultiTf(sym, sharedCache).catch(() => null))
        );

        for (const r of resArr) {
          done++;
          if (r?.ok && r.profile) {
            cloudPatch[r.profile.symbol] = r.profile;
          }
        }

        renderLearnerWidget();
        await sleep(120);
      }

      await pushProfilesToCloud(cloudPatch);
      state.progressPct = 100;
      state.progressText = `Concluído! ${done} moedas calibradas e salvas na memória do Robô + Nuvem.`;
      return getSummaryStats();
    } finally {
      state.training = false;
      renderLearnerWidget();
    }
  }

  /* =========================================================================
   * 4. CONSULTA RÁPIDA PARA O ROBÔ (js/strategy/auto-scanner-loop.js)
   * ========================================================================= */
  function getProfile(rawSymbol) {
    const sym = normSym(rawSymbol);
    return state.registry.profiles[sym] || null;
  }

  function getApprovedProfile(rawSymbol) {
    const p = getProfile(rawSymbol);
    if (!p || p.status === 'QUARANTINE') return null;
    return p;
  }

  function isQuarantined(rawSymbol) {
    const p = getProfile(rawSymbol);
    return Boolean(p && p.status === 'QUARANTINE');
  }

  /**
   * Verifica se a vela ao vivo da moeda bate com a Assinatura Histórica dos Gains daquela moeda
   */
  function evaluateSignatureAlignment(rawSymbol, liveFeature) {
    const p = getApprovedProfile(rawSymbol);
    if (!p || !p.winningSignature || !liveFeature) {
      return { matched: false, score: 50, details: [] };
    }
    const sig = p.winningSignature;
    let pts = 0;
    const details = [];

    const tpsNowJump = Number(liveFeature.tpsJumpRatio || 1);
    if (tpsNowJump >= sig.minTpsJump * 0.92) {
      pts += 35;
      details.push(`TPS ${tpsNowJump.toFixed(1)}x >= padrão ${sig.minTpsJump}x`);
    }

    const rsi = Number(liveFeature.rsi || 50);
    const [rMin, rMax] = sig.rsiBand || [48, 72];
    if (rsi >= rMin - 3 && rsi <= rMax + 2) {
      pts += 35;
      details.push(`RSI ${rsi.toFixed(0)} na zona campeã [${rMin}-${rMax}]`);
    }

    const cvd = Number(liveFeature.cvdImb4Pct || 0);
    if (cvd >= Math.min(1.8, sig.medianCvdPct * 0.6)) {
      pts += 30;
      details.push(`CVD +${cvd.toFixed(1)}% alinhado`);
    }

    return {
      matched: pts >= 65,
      score: pts,
      details
    };
  }

  function getSummaryStats() {
    const all = Object.values(state.registry.profiles || {});
    const approved = all.filter((p) => p.status !== 'QUARANTINE');
    const aPlus = all.filter((p) => p.status === 'APPROVED_A_PLUS');
    const quarantined = all.filter((p) => p.status === 'QUARANTINE');

    const tfDist = { '1m': 0, '5m': 0, '15m': 0, '1h': 0 };
    for (const p of approved) {
      if (tfDist[p.bestTf] !== undefined) tfDist[p.bestTf]++;
    }

    return {
      totalLearned: all.length,
      approvedCount: approved.length,
      aPlusCount: aPlus.length,
      quarantinedCount: quarantined.length,
      tfDistribution: tfDist,
      updatedAt: state.registry.updatedAt,
      profiles: all.sort((a, b) => (b.confidence || 0) - (a.confidence || 0))
    };
  }

  function exportLearnedProfilesJson() {
    return JSON.stringify({
      schema: 'encryptos.adaptive.profiles.v1',
      exportedAt: new Date().toISOString(),
      summary: getSummaryStats(),
      profiles: state.registry.profiles
    }, null, 2);
  }

  function clearLearnedProfiles() {
    state.registry = { version: '1.0.0', updatedAt: Date.now(), profiles: {} };
    saveLocalRegistry();
    renderLearnerWidget();
  }

  /* =========================================================================
   * 5. PAINEL VISUAL AUTO-INJETADO (INDEX.HTML ABA PAPER BOT & BACKTEST.HTML)
   * ========================================================================= */
  function mountLearnerWidget() {
    if (typeof document === 'undefined' || document.getElementById('eq-adaptive-learner-card')) return;

    // Detecta hospedeiro: Aba 4 (Paper Bot / Risco) do index.html OU topo de resultados do backtest.html
    const riskSection = document.getElementById('view-risk');
    const backtestResults = document.getElementById('result-filter-bar')?.closest('section');
    const host = riskSection || backtestResults;
    if (!host) return;

    const card = document.createElement('div');
    card.id = 'eq-adaptive-learner-card';
    card.className = 'bg-terminal-900 border border-[#c084fc]/45 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-xl font-mono';

    if (riskSection) {
      // Insere logo abaixo do bloco do Radar Automático em Loop no index.html
      const loopCard = document.getElementById('autoLoopHitsLog')?.closest('div.bg-terminal-900');
      if (loopCard && loopCard.nextSibling) {
        riskSection.insertBefore(card, loopCard.nextSibling);
      } else {
        riskSection.prepend(card);
      }
    } else if (backtestResults && backtestResults.parentElement) {
      backtestResults.parentElement.insertBefore(card, backtestResults);
    }

    card.addEventListener('click', async (ev) => {
      const trainBtn = ev.target.closest('[data-eq-learn-start]');
      if (trainBtn) {
        learnBasketMultiTf();
        return;
      }
      const stopBtn = ev.target.closest('[data-eq-learn-stop]');
      if (stopBtn) {
        state.abortFlag = true;
        return;
      }
      const syncBtn = ev.target.closest('[data-eq-learn-cloud]');
      if (syncBtn) {
        syncBtn.textContent = '⏳ Sync...';
        const r = await pullProfilesFromCloud();
        await pushProfilesToCloud(state.registry.profiles);
        syncBtn.textContent = `☁️ Sync OK (${r.merged} novos)`;
        setTimeout(() => renderLearnerWidget(), 1400);
        return;
      }
      const expBtn = ev.target.closest('[data-eq-learn-export]');
      if (expBtn) {
        const txt = exportLearnedProfilesJson();
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(txt).catch(() => {});
        }
        const blob = new Blob([txt], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `encryptos_memoria_multi_tf_${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1200);
        return;
      }
      const clrBtn = ev.target.closest('[data-eq-learn-clear]');
      if (clrBtn) {
        clearLearnedProfiles();
        return;
      }
      const filtBtn = ev.target.closest('[data-eq-learn-filter]');
      if (filtBtn) {
        state.filterMode = filtBtn.getAttribute('data-eq-learn-filter') || 'ALL';
        renderLearnerWidget();
        return;
      }
      const retrainOne = ev.target.closest('[data-eq-retrain-sym]');
      if (retrainOne && !state.training) {
        const sym = retrainOne.getAttribute('data-eq-retrain-sym');
        retrainOne.textContent = '⏳...';
        await learnSingleCoinMultiTf(sym, {});
        renderLearnerWidget();
      }
    });

    card.addEventListener('change', (ev) => {
      if (ev.target.id === 'eq-learn-inc1m') {
        state.include1m = Boolean(ev.target.checked);
      } else if (ev.target.id === 'eq-learn-maxcoins') {
        state.maxBasketCoins = Number(ev.target.value) || 16;
      }
    });

    renderLearnerWidget();
  }

  function formatTfComparisonMini(tfRanking, bestTf, status) {
    if (!Array.isArray(tfRanking) || !tfRanking.length) return '--';
    return tfRanking.map((r) => {
      const isWin = r.tf === bestTf && status !== 'QUARANTINE';
      const cls = isWin
        ? 'bg-[#00d992]/20 text-[#00d992] border-[#00d992]/50 font-extrabold'
        : r.oosPct < 0
          ? 'bg-[#090c10] text-[#7c8b9e] border-[#202938] opacity-75'
          : 'bg-[#090c10] text-[#edf2f7] border-[#202938]';
      return `<span title="Trades: ${r.trades} | OOS 30%: ${fmtSigned(r.oosPct, 1, '%')} | Exp/Trade: ${fmtSigned(r.expTrade, 2, '%')}${r.vetoReason ? ' | Veto: ' + r.vetoReason : ''}" class="inline-block px-1.5 py-0.5 rounded border text-[9.5px] ${cls}">${r.tf.toUpperCase()}:${fmtSigned(r.netPct, 1, '%')}${isWin ? '★' : ''}</span>`;
    }).join(' ');
  }

  function renderLearnerWidget() {
    const card = document.getElementById('eq-adaptive-learner-card');
    if (!card) return;

    const sum = getSummaryStats();
    const dist = sum.tfDistribution;
    const filtered = sum.profiles.filter((p) => {
      if (state.filterMode === 'APPROVED') return p.status !== 'QUARANTINE';
      if (state.filterMode === 'QUARANTINE') return p.status === 'QUARANTINE';
      return true;
    });

    card.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[#202938] pb-2.5">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-lg bg-[#c084fc]/20 text-[#e9d5ff] border border-[#c084fc]/40 text-[10px] font-extrabold">🧠 CÉREBRO MULTI-TF v1.0</span>
            <h3 class="text-xs sm:text-sm font-extrabold text-white">Auto-Aprendizado de Timeframe &amp; Estratégia por Moeda</h3>
          </div>
          <p class="text-[10.5px] text-[#7c8b9e] mt-0.5">
            Testa 1m × 5m × 15m × 1H no Teste Cego (30% OOS), bloqueia ruído devorado por taxas (0,15%) e entrega ao Robô o TF campeão de cada ativo.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 text-xs">
          <select id="eq-learn-maxcoins" class="bg-[#090c10] border border-[#202938] rounded-xl px-2 py-1.5 text-white font-bold outline-none text-[11px]">
            <option value="12" ${state.maxBasketCoins === 12 ? 'selected' : ''}>Top 12 Moedas</option>
            <option value="16" ${state.maxBasketCoins === 16 ? 'selected' : ''}>Top 16 Moedas</option>
            <option value="25" ${state.maxBasketCoins === 25 ? 'selected' : ''}>Top 25 Moedas</option>
            <option value="50" ${state.maxBasketCoins === 50 ? 'selected' : ''}>50 Moedas (Nuvem)</option>
          </select>
          <label class="inline-flex items-center gap-1 bg-[#090c10] border border-[#202938] rounded-xl px-2.5 py-1.5 text-[10.5px] text-[#edf2f7] cursor-pointer">
            <input id="eq-learn-inc1m" type="checkbox" ${state.include1m ? 'checked' : ''} class="accent-[#00d992]" />
            <span>Testar 1m (c/ Filtro Taxa)</span>
          </label>
          ${
            state.training
              ? `<button type="button" data-eq-learn-stop="1" class="px-3.5 py-1.5 rounded-xl bg-[#ff4d6d]/20 border border-[#ff4d6d]/50 text-[#ff4d6d] font-extrabold text-[11px]">⏹️ Parar</button>`
              : `<button type="button" data-eq-learn-start="1" class="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#c084fc] to-[#38bdf8] text-[#090c10] font-extrabold text-[11px] shadow-lg">🧠 Aprender Melhor TF da Cesta</button>`
          }
          <button type="button" data-eq-learn-cloud="1" class="px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#38bdf8]/40 text-[#38bdf8] font-bold text-[11px]">☁️ Sync</button>
          <button type="button" data-eq-learn-export="1" class="px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] text-[#00d992] font-bold text-[11px]">⬇️ JSON</button>
        </div>
      </div>

      ${
        state.training
          ? `<div class="bg-[#090c10] border border-[#c084fc]/40 rounded-xl p-2.5 space-y-1.5 text-[11px]">
              <div class="flex justify-between gap-2">
                <span class="text-[#e9d5ff] truncate">${state.progressText}</span>
                <strong class="text-[#00d992]">${state.progressPct}%</strong>
              </div>
              <div class="w-full h-1.5 bg-[#171e28] rounded-full overflow-hidden">
                <div class="h-full bg-gradient-to-r from-[#c084fc] to-[#00d992] transition-all duration-150" style="width:${state.progressPct}%"></div>
              </div>
            </div>`
          : ''
      }

      <!-- KPIs do Cérebro Aprendido -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
        <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5">
          <span class="text-[9.5px] text-[#7c8b9e] uppercase block">Aprovadas p/ Robô</span>
          <strong class="text-sm text-[#00d992]">${sum.approvedCount} / ${sum.totalLearned}</strong>
          <span class="text-[9.5px] text-[#7c8b9e] block">${sum.aPlusCount} Elite A+ (OOS Forte)</span>
        </div>
        <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5">
          <span class="text-[9.5px] text-[#7c8b9e] uppercase block">Timeframes Eleitos</span>
          <strong class="text-xs text-[#38bdf8]">15M:${dist['15m']} · 5M:${dist['5m']} · 1H:${dist['1h']} · 1M:${dist['1m']}</strong>
          <span class="text-[9.5px] text-[#7c8b9e] block">Mapa real pós-taxas</span>
        </div>
        <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5">
          <span class="text-[9.5px] text-[#7c8b9e] uppercase block">Em Quarentena (Veto)</span>
          <strong class="text-sm text-[#ff4d6d]">${sum.quarantinedCount}</strong>
          <span class="text-[9.5px] text-[#7c8b9e] block">Robô ignora automático</span>
        </div>
        <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5 flex flex-col justify-between">
          <span class="text-[9.5px] text-[#7c8b9e] uppercase block">Filtro da Tabela</span>
          <div class="flex items-center gap-1 pt-0.5">
            <button type="button" data-eq-learn-filter="ALL" class="px-2 py-0.5 rounded text-[10px] ${state.filterMode === 'ALL' ? 'bg-[#c084fc]/25 text-[#e9d5ff] font-bold' : 'bg-[#171e28] text-[#7c8b9e]'}">Todas</button>
            <button type="button" data-eq-learn-filter="APPROVED" class="px-2 py-0.5 rounded text-[10px] ${state.filterMode === 'APPROVED' ? 'bg-[#00d992]/20 text-[#00d992] font-bold' : 'bg-[#171e28] text-[#7c8b9e]'}">Aprov.</button>
            <button type="button" data-eq-learn-filter="QUARANTINE" class="px-2 py-0.5 rounded text-[10px] ${state.filterMode === 'QUARANTINE' ? 'bg-[#ff4d6d]/20 text-[#ff4d6d] font-bold' : 'bg-[#171e28] text-[#7c8b9e]'}">Vetos</button>
            ${sum.totalLearned > 0 ? `<button type="button" data-eq-learn-clear="1" title="Limpar memória" class="ml-auto px-1.5 py-0.5 rounded bg-[#171e28] text-[#7c8b9e] hover:text-[#ff4d6d] text-[10px]">🗑️</button>` : ''}
          </div>
        </div>
      </div>

      <!-- Lista Organizada do que Deu Certo por Moeda -->
      ${
        filtered.length
          ? `<div class="max-h-80 overflow-y-auto clean-scroll space-y-2 pr-0.5">
              ${filtered.map((p) => {
                const isQuar = p.status === 'QUARANTINE';
                const sig = p.winningSignature || {};
                const badgeCls = p.status === 'APPROVED_A_PLUS'
                  ? 'bg-[#00d992]/20 text-[#00d992] border-[#00d992]/50'
                  : !isQuar
                    ? 'bg-[#38bdf8]/20 text-[#38bdf8] border-[#38bdf8]/45'
                    : 'bg-[#ff4d6d]/15 text-[#ff4d6d] border-[#ff4d6d]/40';

                return `
                  <div class="bg-[#090c10] border ${isQuar ? 'border-[#202938] opacity-80' : 'border-[#202938] hover:border-[#00d992]/45'} rounded-xl p-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-[11px] transition">
                    <div class="space-y-1 min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <strong class="text-white text-xs">${p.symbol}</strong>
                        <span class="px-2 py-0.5 rounded-lg border font-extrabold text-[10px] ${badgeCls}">
                          ${isQuar ? '⛔ QUARENTENA' : `⏱️ MELHOR TF: ${p.bestTf.toUpperCase()} (${p.confidence}%)`}
                        </span>
                        <span class="text-[10px] text-[#edf2f7] truncate max-w-[260px]">${p.strategyName}</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-1">
                        ${formatTfComparisonMini(p.tfRanking, p.bestTf, p.status)}
                      </div>
                      <div class="text-[10px] text-[#7c8b9e]">
                        ${
                          isQuar
                            ? `<span class="text-[#ff4d6d]">Motivo do Veto: ${p.quarantineReason}</span>`
                            : `Gains passados: <strong class="text-[#00d992]">Win ${p.stats.winRate}%</strong> (${p.stats.wins}W/${p.stats.losses}L) · OOS 30%: <strong class="text-[#38bdf8]">${fmtSigned(p.stats.oosNetPct, 1, '%')}</strong> · Exp/Trade: <strong class="text-white">${fmtSigned(p.stats.expectancyPct, 2, '%')}</strong> · Padrão Gain: <span class="text-[#f5b700]">TPS &ge;${sig.minTpsJump || 1.3}x, RSI ${sig.rsiBand ? sig.rsiBand.join('-') : '50-70'}, Média +${sig.avgWinPct || 0}%</span>`
                        }
                      </div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button type="button" data-eq-retrain-sym="${p.symbol}" title="Re-aprender esta moeda agora" class="px-2.5 py-1.5 rounded-lg bg-[#171e28] hover:bg-[#202938] text-[#edf2f7] font-bold text-[10px]">↻ Re-treinar</button>
                      <a href="./chart.html?symbol=${p.symbol}" class="px-2.5 py-1.5 rounded-lg bg-[#00d992]/15 border border-[#00d992]/40 text-[#00d992] font-extrabold text-[10px]">📈 Chart</a>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>`
          : `<div class="bg-[#090c10] border border-[#202938] rounded-xl p-4 text-center text-[11px] text-[#7c8b9e]">
              Nenhuma moeda calibrada ainda. Toque em <strong class="text-[#e9d5ff]">🧠 Aprender Melhor TF da Cesta</strong> para a máquina testar <code>1m × 5m × 15m × 1H</code>, organizar o que deu certo e alimentar o seu Robô automaticamente!
            </div>`
      }
    `;
  }

  if (typeof document !== 'undefined') {
    const bootLearner = () => {
      setTimeout(() => {
        mountLearnerWidget();
        pullProfilesFromCloud().catch(() => {});
      }, 380);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootLearner);
    } else {
      bootLearner();
    }
  }

  return {
    VERSION: '1.0.0',
    STORAGE_KEY,
    CANDIDATE_TFS,
    learnSingleCoinMultiTf,
    learnBasketMultiTf,
    getProfile,
    getApprovedProfile,
    isQuarantined,
    evaluateSignatureAlignment,
    getSummaryStats,
    pullProfilesFromCloud,
    pushProfilesToCloud,
    exportLearnedProfilesJson,
    clearLearnedProfiles,
    mountLearnerWidget,
    renderLearnerWidget
  };
});
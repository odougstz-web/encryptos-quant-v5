/**
 * MACHINE LEARNING CONTEXTUAL & ROTEADOR DE ESTRATÉGIAS — js/contextual-strategy-router.js (v1.1.0)
 * Zero Build Step | Vanilla JS IIFE/UMD | Safari iOS & Desktop | Stealth Carbono + Semântica 5 Níveis
 *
 * Calibrado sobre dados reais do Scanner/Backtest:
 * 1. Separa Moldes Ouro Reais (ex: 5/5 100% Win c/ OOS+ ou 2/2 c/ OOS+) de falsos 100% de 1 único trade (OOS = 0%).
 * 2. Clusterização Cross-Asset: une sinais de 1 trade do MESMO contexto/regra em várias moedas para validar estatística.
 * 3. Auto-Cura EXP_BTC = 0 (Layout HF eAssets): recalcula EXP_BTC real pelos candles p/ destravar o Score 4 Pilares (>50).
 * 4. Roteador Ao Vivo: analisa o contexto da moeda, seleciona a melhor estratégia e decide ENTRAR, ARMAR ou VETO.
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EncryptosContextRouter = api;
  if (typeof window !== 'undefined') window.EncryptosContextRouter = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (root) {
  'use strict';

  const ATLAS_KEY = 'eq_context_strategy_atlas_v1';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  // Pesos estritamente alinhados aos 16 índices canônicos do vec16
  const VEC16_WEIGHTS = Object.freeze([
    2.40, 2.25, 2.20, 2.15, 2.05, 2.00, 1.85, 1.80,
    1.65, 1.45, 1.40, 1.35, 1.35, 1.35, 1.20, 1.15
  ]);
  const WEIGHT_SUM = VEC16_WEIGHTS.reduce((a, b) => a + b, 0);

  const CONTEXT_META = Object.freeze({
    CTX_OILSR_SQUEEZE: { label: '🧲 Squeeze Forte (OI Explodindo + LSR↓ + HFT)', tradable: true },
    CTX_BTC_LEADER:    { label: '🛡️ Caixa R4/R5 + Desacoplada vs BTC (HL/Força)', tradable: true },
    CTX_SWEEP_SPRING:  { label: '⚡ Limpeza de Fundo (Spring / Sweep + Reclaim)', tradable: true },
    CTX_BOX_RELEASE:   { label: '📦➔🚀 Saída Limpa de Caixa R4/R5 (SOS)', tradable: true },
    CTX_RELOAD_LPS:    { label: '🔄 Reload LPS em Tendência (Continuação +50%)', tradable: true },
    CTX_NOISE_VACUUM:  { label: '🕳️ Ruído Meio de Caixa / OI Caindo / Vácuo', tradable: false }
  });

  const state = {
    atlas: loadAtlas(),
    autoRoute: true,
    scanning: false,
    abort: false,
    progressPct: 0,
    progressMsg: '',
    lastDecisionBySym: {},
    hooked: false
  };

  /* =========================================================================
   * 1. UTILITÁRIOS, STORAGE SEGURO & VETOR CANÔNICO 16D (vec16)
   * ========================================================================= */
  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function clamp(v, lo = -1, hi = 1) {
    return !Number.isFinite(v) ? 0 : v < lo ? lo : v > hi ? hi : Number(v.toFixed(4));
  }

  function fmtSigned(v, dec = 1, suf = '') {
    return Number.isFinite(v) ? `${v > 0 ? '+' : ''}${v.toFixed(dec)}${suf}` : '--';
  }

  function sleep(ms) {
    return new Promise((res) => setTimeout(res, ms));
  }

  function loadAtlas() {
    const base = { version: '1.1.0', updatedAt: 0, coinMap: {}, archetypes: [], traps: [] };
    try {
      if (typeof localStorage !== 'undefined') {
        const s = JSON.parse(localStorage.getItem(ATLAS_KEY) || 'null');
        if (s && typeof s === 'object' && Array.isArray(s.archetypes)) return { ...base, ...s };
      }
    } catch (_) {}
    return base;
  }

  function saveAtlas() {
    state.atlas.updatedAt = Date.now();
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(ATLAS_KEY, JSON.stringify(state.atlas)); } catch (_) {}
    updateHeaderBadge();
  }

  function encodeCanonical16(f) {
    if (root.EncryptosFuturesEnhancer?.encodeCanonicalVec16) {
      return root.EncryptosFuturesEnhancer.encodeCanonicalVec16(f);
    }
    if (!f || typeof f !== 'object') return new Array(16).fill(0);
    const rng = Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0);
    const expBtc = f.symbol === 'BTCUSDT' ? (Number(f.exp) || 0) : (Number(f.expBtc) || 0);
    const rsi = Number(f.rsi) || 50;
    const sweepReload = f.wyckoffReaccumSweepLps
      ? 0.92
      : ((f.wyckoffSpringBull || f.boxSweepReclaimUp) ? 0.85 : -0.15) + ((f.lowerWickPct || 0) >= 0.26 ? 0.15 : 0);
    const liqCorridor = f.liquidityVacuumTop
      ? -0.90
      : (f.hasLiquidityAbove ? 0.82 : Math.tanh(((Number(f.roomToResAtr) || 2) - 1.25) / 1.8));

    return [
      clamp((f.oiGreenBull ? 0.68 : -0.45) + (f.cvdBullConfirmed ? 0.24 : 0)),
      clamp((f.lsrGreenBull ? 0.72 : -0.45) + (f.negativeFundingSqueeze ? 0.22 : 0)),
      clamp(((rng - 2) / 3) * 0.85),
      clamp(Math.tanh(((Number(f.tpsJumpRatio) || 1) - 1.15) / 0.95)),
      clamp(Math.tanh((Number(f.cvdImb4Pct) || 0) / 5.5) * 0.72 + (f.flowPersistenceBull ? 0.28 : -0.20)),
      clamp(Math.tanh(expBtc / 4.5) + (f.heldHigherLowVsBtc ? 0.25 : 0)),
      clamp(sweepReload),
      clamp((f.rangeReleaseUp && !f.inDecisionZone ? 0.75 : (f.inDecisionZone ? -0.45 : 0)) + ((f.closePos || 0.5) >= 0.62 ? 0.25 : -0.20)),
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

  function classifyBarContext(f) {
    if (!f) return 'CTX_NOISE_VACUUM';
    if (f.liquidityVacuumTop || f.rsi > 74 || !f.fundingSafeBull || (f.inDecisionZone && !f.boxSweepReclaimUp && !f.wyckoffSpringBull)) {
      return 'CTX_NOISE_VACUUM';
    }
    if (f.boxSweepReclaimUp || f.wyckoffSpringBull) return 'CTX_SWEEP_SPRING';
    if (f.wyckoffReaccumSweepLps && f.hasLiquidityAbove) return 'CTX_RELOAD_LPS';
    if (f.heldHigherLowVsBtc || (f.symbol !== 'BTCUSDT' && (f.expBtc || 0) >= 2.5 && Math.max(f.preMaxRangeLvl || 0, f.rangeLvl || 0) >= 4)) {
      return 'CTX_BTC_LEADER';
    }
    if (f.rangeReleaseUp && !f.inDecisionZone) return 'CTX_BOX_RELEASE';
    if (f.oiGreenBull && f.lsrGreenBull && (f.hftIgnited || (f.oiTrend || 0) >= 6 || f.cvdBullConfirmed) && (f.exp || 0) > 0) {
      return 'CTX_OILSR_SQUEEZE';
    }
    return 'CTX_NOISE_VACUUM';
  }

  function calcSimilarityPct(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
    let dot = 0, nA = 0, nB = 0, sq = 0;
    for (let i = 0; i < 16; i++) {
      const w = VEC16_WEIGHTS[i], a = Number(vecA[i]) || 0, b = Number(vecB[i]) || 0;
      dot += w * a * b; nA += w * a * a; nB += w * b * b;
      sq += w * (a - b) * (a - b);
    }
    const cos01 = (1 + (nA > 1e-9 && nB > 1e-9 ? clamp(dot / (Math.sqrt(nA) * Math.sqrt(nB)), -1, 1) : 0)) / 2;
    const rbf01 = Math.exp(-1.25 * Math.sqrt(sq / WEIGHT_SUM));
    return Number(Math.max(0, Math.min(99.9, (0.55 * cos01 + 0.45 * rbf01) * 100)).toFixed(1));
  }

  function computeCentroid16(vecs) {
    const out = new Array(16).fill(0);
    if (!vecs.length) return out;
    for (let k = 0; k < vecs.length; k++) {
      for (let j = 0; j < 16; j++) out[j] += Number(vecs[k][j]) || 0;
    }
    return out.map((v) => Number((v / vecs.length).toFixed(4)));
  }

  /* =========================================================================
   * 2. MINERAÇÃO ANTI-ILUSÃO (FILTRA 1-TRADE OOS=0 & AGRUPA CROSS-ASSET)
   * ========================================================================= */
  function readActiveRiskConfig() {
    if (typeof document === 'undefined') return { leverage: 10, stopMode: 'MARGIN_100', stopFixedPct: 5, beTriggerPct: 5 };
    const lev = Number(document.getElementById('sel-leverage')?.value || document.getElementById('ai-lev-sel')?.value || 10) || 10;
    const rawStop = document.getElementById('sel-stop-mode')?.value || document.getElementById('ai-stop-sel')?.value || 'MARGIN_100';
    const be = Number(document.getElementById('sel-be-trigger')?.value ?? document.getElementById('ai-be-sel')?.value ?? 5);
    return {
      leverage: lev,
      stopMode: rawStop.startsWith('FIXED_') ? 'FIXED_PCT' : rawStop,
      stopFixedPct: rawStop.startsWith('FIXED_') ? (Number(rawStop.split('_')[1]) || 5) : 5,
      beTriggerPct: Number.isFinite(be) ? be : 5
    };
  }

  async function fetchCoinDataset(sym, tf, limit, btcByTf) {
    const fJson = async (u) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch (_) { return null; } };
    const mapK = (k) => ({
      time: Math.floor(Number(k[0]) / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4],
      volume: +k[7] || (+k[5] * +k[4]), trades: +k[8] || 0, takerBuyVol: +k[10] || ((+k[7] || 0) * 0.5)
    });
    const per = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h' }[tf] || '15m';
    if (!btcByTf[tf]) {
      const bRaw = await fJson(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=${limit}`);
      btcByTf[tf] = Array.isArray(bRaw) ? bRaw.map(mapK) : [];
    }
    const [klRaw, oiRaw, lsrRaw] = await Promise.all([
      sym === 'BTCUSDT' ? Promise.resolve(null) : fJson(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${limit}`),
      fJson(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${per}&limit=250`),
      fJson(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${per}&limit=250`)
    ]);
    const candles = sym === 'BTCUSDT' ? btcByTf[tf] : (Array.isArray(klRaw) ? klRaw.map(mapK) : []);
    if (candles.length < 45) return null;
    return {
      symbol: sym, tf, candles, btcCandles: btcByTf[tf],
      oiPoints: Array.isArray(oiRaw) ? oiRaw.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value)) : [],
      lsrPoints: Array.isArray(lsrRaw) ? lsrRaw.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value)) : [],
      eassetsSnapshot: root.EncryptosCloudSync?.getCoinSnapshot?.(sym) || null
    };
  }

  function mineCoinContexts(sym, tf, features, riskCfg, crossPool) {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || !Array.isArray(features) || features.length < 45) return { champions: {}, archetypes: [], traps: [] };

    const candidates = eng.getCandidateStrategies('IGNITION_LONG', sym);
    const byCtx = {};

    for (let i = 0; i < candidates.length; i++) {
      const st = candidates[i];
      const sim = eng.simulateStrategy(st, features, riskCfg);
      const closed = (sim.signals || []).filter((sg) => sg && sg.outcome !== 'OPEN' && sg.featureSnap);
      if (!closed.length) continue;

      const grouped = {};
      for (const sg of closed) {
        const cid = classifyBarContext(sg.featureSnap);
        if (!grouped[cid]) grouped[cid] = [];
        grouped[cid].push(sg);

        // Alimenta o Pool Cross-Asset (resolve o problema de moedas com apenas 1 trade!)
        if (crossPool && CONTEXT_META[cid]?.tradable) {
          const pKey = `${tf}__${cid}__${st.id}`;
          if (!crossPool[pKey]) {
            crossPool[pKey] = { tf, contextId: cid, strategyId: st.id, ruleId: st.ruleId, strategyName: st.name, coins: new Set(), sigs: [], vecs: [] };
          }
          crossPool[pKey].coins.add(sym);
          crossPool[pKey].sigs.push(sg);
          if (sg.outcome === 'WIN') crossPool[pKey].vecs.push(encodeCanonical16(sg.featureSnap));
        }
      }

      for (const [cid, sigs] of Object.entries(grouped)) {
        if (sigs.length < 2) continue; // Bloqueia falsos 100% de 1 único trade isolado!
        let wins = 0, losses = 0, net = 0, oosNet = 0, oosCnt = 0;
        const winVecs = [], allVecs = [];
        for (const g of sigs) {
          const v16 = encodeCanonical16(g.featureSnap);
          allVecs.push(v16);
          net += g.resultPct;
          if (g.inOutSample === 'OOS') { oosNet += g.resultPct; oosCnt++; }
          if (g.outcome === 'WIN') { wins++; winVecs.push(v16); }
          else if (g.outcome === 'LOSS') losses++;
        }
        const wl = wins + losses;
        if (wl < 2) continue;
        const wr = Math.round((wins / wl) * 100);
        // Premia fortemente quem provou lucro também nos 30% cegos (OOS > 0, padrão EDENUSDT e ZETAUSDT)
        const oosProofBonus = oosNet > 0 ? Math.min(35, 14 + oosNet * 0.9) : (oosCnt === 0 ? -14 : oosNet * 1.5);
        const score = Number((net * 1.1 + wr * 1.05 + oosProofBonus + (wr === 100 && oosNet > 0 ? 25 : 0) + Math.min(6, sigs.length) * 4.5).toFixed(1));

        if (!byCtx[cid]) byCtx[cid] = [];
        byCtx[cid].push({
          id: `${sym}__${tf}__${cid}__${st.id}`,
          symbol: sym, tf, contextId: cid, strategyId: st.id, ruleId: st.ruleId, strategyName: st.name,
          trades: sigs.length, wins, losses, winRate: wr,
          netPct: Number(net.toFixed(2)), oosNetPct: Number(oosNet.toFixed(2)), score,
          centroid16: computeCentroid16(winVecs.length ? winVecs : allVecs), learnedAt: Date.now()
        });
      }
    }

    const champions = {}, archetypes = [], traps = [];
    for (const [cid, list] of Object.entries(byCtx)) {
      list.sort((a, b) => b.score - a.score);
      const top = list[0];
      if (top && top.winRate >= 62 && top.netPct > 0 && top.oosNetPct >= 0) champions[cid] = top;

      // Molde 100% Ouro Individual exige >= 2 trades E confirmação OOS > 0% (ex: EDEN 5/5 OOS +28.5%, ZETA 2/2 OOS +12.3%)
      const elite = list.find((x) =>
        ((x.winRate === 100 && x.trades >= 2 && x.oosNetPct > 0) ||
         (x.winRate >= 80 && x.trades >= 4 && x.oosNetPct > 0)) && x.netPct >= 5
      );
      if (elite && CONTEXT_META[cid]?.tradable) archetypes.push(elite);

      const worst = list[list.length - 1];
      if (worst && worst.trades >= 3 && worst.winRate <= 34 && worst.netPct < -2.5) {
        traps.push({
          id: `TRAP__${sym}__${tf}__${cid}`, symbol: sym, tf, contextId: cid,
          winRate: worst.winRate, trades: worst.trades, netPct: worst.netPct,
          centroid16: worst.centroid16, learnedAt: Date.now()
        });
      }
    }
    return { champions, archetypes, traps };
  }

  function synthesizeCrossAssetArchetypes(crossPool) {
    const out = [];
    for (const [key, item] of Object.entries(crossPool)) {
      if (item.coins.size < 3 || item.sigs.length < 4 || !item.vecs.length) continue;
      let wins = 0, losses = 0, net = 0, oosNet = 0;
      for (const g of item.sigs) {
        net += g.resultPct;
        if (g.inOutSample === 'OOS') oosNet += g.resultPct;
        if (g.outcome === 'WIN') wins++;
        else if (g.outcome === 'LOSS') losses++;
      }
      const wl = wins + losses;
      if (wl < 4) continue;
      const wr = Math.round((wins / wl) * 100);
      if (wr >= 85 && net > 8 && oosNet > 0) {
        out.push({
          id: `CROSS__${key}`,
          symbol: `CESTA(${item.coins.size}m)`,
          tf: item.tf,
          contextId: item.contextId,
          strategyId: item.strategyId,
          ruleId: item.ruleId,
          strategyName: item.strategyName,
          trades: item.sigs.length,
          wins, losses, winRate: wr,
          netPct: Number(net.toFixed(2)),
          oosNetPct: Number(oosNet.toFixed(2)),
          score: Number((net * 0.9 + wr * 1.3 + oosNet * 1.4 + item.coins.size * 5).toFixed(1)),
          centroid16: computeCentroid16(item.vecs),
          isCrossAsset: true,
          learnedAt: Date.now()
        });
      }
    }
    return out;
  }

  async function runDeepContextMapping(mode = 'BASKET') {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || state.scanning) return null;
    state.scanning = true;
    state.abort = false;
    state.progressPct = 3;
    state.progressMsg = 'Iniciando mapeamento contextual profundo...';
    renderModalIfOpen();

    const riskCfg = readActiveRiskConfig(), btcByTf = {}, crossPool = {};
    const activeSym = normSym(root.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || (typeof document !== 'undefined' ? document.getElementById('sym-input')?.value : '') || 'EDENUSDT');
    const basketInput = typeof document !== 'undefined' ? document.getElementById('symbols-input')?.value : '';
    const coins = mode === 'SINGLE'
      ? [activeSym]
      : (basketInput?.trim()
          ? Array.from(new Set(basketInput.split(/[\s,;]+/).filter(Boolean).map(normSym))).slice(0, 20)
          : Object.keys(root.EncryptosCloudSync?.getLatestBatch?.()?.coins || { EDENUSDT: 1, ZETAUSDT: 1, PIEVERSEUSDT: 1, UMAUSDT: 1, SOLUSDT: 1, SUIUSDT: 1, INJUSDT: 1, NEARUSDT: 1, LINKUSDT: 1, AVAXUSDT: 1 }).map(normSym).slice(0, 20));

    const tfs = mode === 'SINGLE' ? ['5m', '15m', '1h'] : ['15m', '5m'];
    const tasks = [];
    coins.forEach((sym) => tfs.forEach((tf) => tasks.push({ sym, tf })));

    try {
      for (let i = 0; i < tasks.length; i++) {
        if (state.abort) break;
        const { sym, tf } = tasks[i];
        state.progressPct = Math.round(((i + 1) / tasks.length) * 100);
        state.progressMsg = `[${i + 1}/${tasks.length}] Mapeando ${sym} (${tf.toUpperCase()} • ${riskCfg.leverage}x)...`;
        renderModalIfOpen();

        const pack = await fetchCoinDataset(sym, tf, 500, btcByTf);
        if (pack) {
          const feats = eng.buildFeatureMatrix(pack);
          const mined = mineCoinContexts(sym, tf, feats, riskCfg, crossPool);
          if (!state.atlas.coinMap[sym]) state.atlas.coinMap[sym] = {};
          for (const [cid, champ] of Object.entries(mined.champions)) {
            const cur = state.atlas.coinMap[sym][cid];
            if (!cur || champ.score >= cur.score) state.atlas.coinMap[sym][cid] = champ;
          }
          for (const arch of mined.archetypes) {
            state.atlas.archetypes = state.atlas.archetypes.filter((a) => a.id !== arch.id);
            state.atlas.archetypes.push(arch);
          }
          for (const tr of mined.traps) {
            state.atlas.traps = state.atlas.traps.filter((t) => t.id !== tr.id);
            state.atlas.traps.push(tr);
          }
        }
        await sleep(25);
      }

      for (const crossArch of synthesizeCrossAssetArchetypes(crossPool)) {
        state.atlas.archetypes = state.atlas.archetypes.filter((a) => a.id !== crossArch.id);
        state.atlas.archetypes.push(crossArch);
      }

      state.atlas.archetypes.sort((a, b) => (b.winRate - a.winRate) || (b.oosNetPct - a.oosNetPct) || (b.score - a.score));
      state.atlas.archetypes = state.atlas.archetypes.slice(0, 120);
      state.atlas.traps = state.atlas.traps.slice(-80);
      saveAtlas();
      state.progressMsg = `Mapeamento concluído: ${state.atlas.archetypes.length} moldes validados com OOS > 0%!`;
      root.__EQ_CHART_BRIDGE__?.runAi?.();
    } finally {
      state.scanning = false;
      renderModalIfOpen();
      renderChartSidebarCard();
    }
    return state.atlas;
  }

  /* =========================================================================
   * 3. DECISOR AO VIVO + AUTO-CURA DO BUG EXP_BTC = 0 DO LAYOUT HF EASSETS
   * ========================================================================= */
  function decideStrategyForLiveContext(symbol, tf, features, strategiesList) {
    if (!Array.isArray(features) || !features.length) return null;
    const sym = normSym(symbol), f = features[features.length - 1];
    const ctxId = classifyBarContext(f), ctxMeta = CONTEXT_META[ctxId] || CONTEXT_META.CTX_NOISE_VACUUM;
    const vecNow = encodeCanonical16(f);

    // Veto imediato se OI estiver derretendo ou no ruído/vácuo (ex: IOTX OI -7.44 / ZEC)
    if (!ctxMeta.tradable || ((f.oiTrend || 0) < -2.5 && !f.boxSweepReclaimUp)) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'VETO', verdictBadge: '🔴 NÃO ENTRAR (VETO)', similarityPct: 0,
        chosenStrategyName: 'Aguardar Limpeza ou Saída da Caixa',
        reason: (f.oiTrend || 0) < -2.5
          ? `Saída de Open Interest (${fmtSigned(f.oiTrend, 1)}) — sem dinheiro novo comprador.`
          : 'Meio da caixa de ruído ou Vácuo de Liquidez no topo.'
      };
    }

    let maxTrapSim = 0, worstTrap = null;
    for (const tr of state.atlas.traps) {
      const s = calcSimilarityPct(vecNow, tr.centroid16);
      if (s > maxTrapSim) { maxTrapSim = s; worstTrap = tr; }
    }
    if (maxTrapSim >= 86 && worstTrap) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'VETO', verdictBadge: `🔴 VETO TRAP (${maxTrapSim}%)`, similarityPct: maxTrapSim,
        chosenStrategyName: 'Bloqueado (Contexto Perdedor)',
        reason: `${maxTrapSim}% idêntico a armadilha mapeada em ${worstTrap.symbol} (${worstTrap.netPct}%).`
      };
    }

    const ownChamp = state.atlas.coinMap[sym]?.[ctxId] || null;
    const ownSim = ownChamp ? calcSimilarityPct(vecNow, ownChamp.centroid16) : 0;
    let bestArch = null, bestArchSim = 0, bestRank = -999;

    for (const arch of state.atlas.archetypes) {
      const sim = calcSimilarityPct(vecNow, arch.centroid16);
      if (sim < 72) continue;
      const rank = sim + (arch.contextId === ctxId ? 5 : 0) + (arch.isCrossAsset ? 4 : 0) + (arch.winRate === 100 ? 6 : 0);
      if (rank > bestRank) { bestRank = rank; bestArch = arch; bestArchSim = sim; }
    }

    const tpl = (ownChamp && ownSim >= 78 && ownSim + 3 >= bestArchSim) ? ownChamp : bestArch;
    const sim = tpl === ownChamp ? ownSim : bestArchSim;
    if (!tpl) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'UNMAPPED', verdictBadge: '⚪ MAPEAR CESTA', similarityPct: 0,
        chosenStrategyName: 'Toque em 🧠 Contexto p/ calibrar',
        reason: 'Rode o Mapeador Contextual para gravar os moldes de 100% OOS+.'
      };
    }

    const matched = Array.isArray(strategiesList)
      ? (strategiesList.find((s) => s.id === tpl.strategyId) || strategiesList.find((s) => s.strategy?.ruleId === tpl.ruleId))
      : null;
    const fired = matched ? Boolean(matched.strategy.check(f)) : false;
    const hftReady = (f.tpsJumpRatio || 0) >= 1.25 || (f.trdLvl || 0) >= 1;
    const origin = tpl.symbol === sym ? `DNA ${sym}` : `Molde ${tpl.symbol} (${tpl.winRate}% Win • ${tpl.trades}t • OOS +${tpl.oosNetPct}%)`;

    if (fired && sim >= 81 && hftReady) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'ENTER', verdictBadge: `🟢 ENTRAR AGORA (${sim}%)`, similarityPct: sim,
        chosenStrategyName: tpl.strategyName, matchedStratObj: matched,
        reason: `Gatilho + HFT ativos! Replica ${origin}.`
      };
    }

    const missing = !hftReady
      ? `Falta ignição HFT (TPS atual ${(f.tpsJumpRatio || 0).toFixed(2)}x < 1.25x basal)`
      : 'Aguardando candle fechar rompendo o gatilho';

    return {
      symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
      verdict: sim >= 77 ? 'WAIT_TRIGGER' : 'LOW_MATCH',
      verdictBadge: sim >= 77 ? `🟡 ARMAR (${sim}% MATCH)` : `🟠 FRACO (${sim}%)`,
      similarityPct: sim, chosenStrategyName: tpl.strategyName, matchedStratObj: matched,
      reason: `${origin}. ${missing}.`
    };
  }

  function hookBacktestEngine() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__ctxRouterV11Hooked) return Boolean(eng?.__ctxRouterV11Hooked);
    eng.__ctxRouterV11Hooked = true;

    const origRun = eng.runFullOptimization.bind(eng);
    eng.runFullOptimization = function (ctx = {}) {
      const res = origRun(ctx);
      try {
        if (!res?.ok || !Array.isArray(res.features) || !res.features.length) return res;
        const lastF = res.features[res.features.length - 1];

        // Auto-Cura do EXP_BTC = 0 quando o eAssets vem do layout HF sem a coluna exp_btc!
        if (res.liveStatus && res.symbol !== 'BTCUSDT' && Number.isFinite(lastF.expBtc) && lastF.expBtc !== 0) {
          if (res.liveStatus.pillars && res.liveStatus.pillars.p4 <= 5 && lastF.exp > 0 && lastF.expBtc > 0) {
            const fixedP4 = Math.min(25, (lastF.expRising ? 11 : 7) + (lastF.expBtcRising ? 11 : 7));
            res.liveStatus.pillars.p4 = fixedP4;
            res.liveStatus.scoreLong = Math.min(100, res.liveStatus.pillars.p1 + res.liveStatus.pillars.p2 + res.liveStatus.pillars.p3 + fixedP4);
          }
        }

        // Penaliza no ranking automático estratégias com 1 único trade e OOS = 0% quando houver opção com >=2 trades e OOS > 0
        if (!ctx.forceStrategyId && !ctx.forcePanelMaster && Array.isArray(res.strategies) && res.strategies.length > 1) {
          const proven = res.strategies.find((s) => s.stats.totalExec >= 2 && s.stats.oosNetPct > 0 && s.stats.winRate >= 65);
          if (proven && res.best.stats.totalExec <= 1 && res.best.stats.oosNetPct <= 0) {
            res.best = proven;
            res.liveStatus = eng.evaluateLiveStatus(res.best, res.features, ctx);
          }
        }

        const dec = decideStrategyForLiveContext(res.symbol, res.tf, res.features, res.strategies);
        if (dec) {
          state.lastDecisionBySym[res.symbol] = dec;
          if (state.autoRoute && !ctx.forceStrategyId && !ctx.forcePanelMaster && dec.matchedStratObj && dec.similarityPct >= 78) {
            res.best = dec.matchedStratObj;
            res.liveStatus = eng.evaluateLiveStatus(res.best, res.features, ctx);
          }
          if (res.liveStatus) {
            res.liveStatus.contextDecision = dec;
            res.liveStatus.reasons = [`🧠 ML Contexto: ${dec.verdictBadge} ➔ ${dec.chosenStrategyName} (${dec.reason})`, ...(res.liveStatus.reasons || [])];
            if (dec.verdict === 'VETO') {
              res.liveStatus.directTrigger = false;
              res.liveStatus.isAPlus = false;
              if (res.liveStatus.livePlan && !res.liveStatus.tacticalPlan) res.liveStatus.tacticalPlan = res.liveStatus.livePlan;
              res.liveStatus.livePlan = null;
            }
          }
        }
        setTimeout(renderChartSidebarCard, 40);
      } catch (_) {}
      return res;
    };

    state.hooked = true;
    return true;
  }

  /* =========================================================================
   * 4. UI COMPACTA STEALTH CARBONO (CARD LATERAL + MODAL ATLAS CONTEXTUAL)
   * ========================================================================= */
  function toneCol(v) {
    return v === 'ENTER' ? '#00ff88' : v === 'WAIT_TRIGGER' ? '#22c55e' : v === 'LOW_MATCH' ? '#f97316' : v === 'VETO' ? '#ff1e42' : '#9ca3af';
  }

  function renderChartSidebarCard() {
    if (typeof document === 'undefined') return;
    const host = document.getElementById('side-panel-ai');
    if (!host) return;
    const sym = normSym(root.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'BTCUSDT');
    const dec = state.lastDecisionBySym[sym], col = toneCol(dec?.verdict);
    let card = document.getElementById('eq-ctx-router-card');
    if (!card) { card = document.createElement('div'); card.id = 'eq-ctx-router-card'; host.insertBefore(card, host.firstChild); }

    card.className = 'bg-[#0c0c0e] border border-[#232329] rounded-2xl p-3 space-y-2 font-mono text-[10.5px] mb-2 tabular-nums';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-1.5">
        <strong class="text-white">🧠 ML Contexto &amp; Decisor</strong>
        <span style="color:${col};border:1px solid ${col}55;background:${col}18;" class="px-2 py-0.5 rounded-lg text-[9.5px] font-extrabold">
          ${dec ? dec.verdictBadge : `${state.atlas.archetypes.length} Moldes OOS+`}
        </span>
      </div>
      ${dec ? `
        <div class="text-[10px] text-[#8a8a95]">Situação: <strong class="text-[#f4f4f5]">${dec.contextLabel}</strong></div>
        <div class="text-[10px] text-[#8a8a95]">Estratégia: <strong style="color:${col};">${dec.chosenStrategyName}</strong></div>
        <div class="text-[9.5px] text-[#a1a1aa] leading-snug">${dec.reason}</div>
      ` : `<div class="text-[10px] text-[#8a8a95]">Mapeie a cesta p/ separar moldes reais 100% OOS+ de trades únicos.</div>`}
      <div class="flex gap-1.5 pt-0.5">
        <button type="button" id="eq-ctx-b1" class="flex-1 py-1.5 px-2 rounded-xl bg-[#141418] border border-[#32323b] text-white font-bold text-[10px]">🔬 Mapear ${sym.replace('USDT', '')}</button>
        <button type="button" id="eq-ctx-b2" class="py-1.5 px-2.5 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-[10px]">🌐 Cesta (${state.atlas.archetypes.length})</button>
      </div>
    `;
    card.querySelector('#eq-ctx-b1').onclick = () => runDeepContextMapping('SINGLE');
    card.querySelector('#eq-ctx-b2').onclick = openContextAtlasModal;
  }

  function renderModalIfOpen() {
    const m = typeof document !== 'undefined' ? document.getElementById('eq-ctx-atlas-modal') : null;
    if (m && m.style.display !== 'none') populateModal(m);
  }

  function populateModal(m) {
    const sym = normSym(root.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'EDENUSDT');
    m.innerHTML = `
      <div style="width:100%;max-width:620px;max-height:88dvh;overflow-y:auto;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:15px;color:#f4f4f5;font-size:11.5px;box-shadow:0 24px 60px rgba(0,0,0,.92);font-variant-numeric:tabular-nums;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #232329;padding-bottom:10px;margin-bottom:11px;">
          <div>
            <strong style="font-size:13px;color:#fff;">🧠 Atlas ML Contextual (Filtro Anti-1-Trade &amp; OOS+)</strong>
            <div style="font-size:10px;color:#8a8a95;margin-top:2px;">Exige ≥2 trades c/ OOS &gt; 0% ou confirmação Cross-Asset em ≥3 moedas</div>
          </div>
          <button id="eq-cm-x" type="button" style="background:#141418;color:#a1a1aa;border:1px solid #232329;border-radius:9px;padding:5px 10px;font-weight:800;">✕</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:11px;">
          ${state.scanning
            ? `<button id="eq-cm-stop" type="button" style="flex:1;background:rgba(255,30,66,.18);color:#ff1e42;border:1px solid #ff1e42;border-radius:11px;padding:9px;font-weight:800;">⏹️ Parar (${state.progressPct}%)</button>`
            : `<button id="eq-cm-one" type="button" style="flex:1;background:#141418;color:#fff;border:1px solid #32323b;border-radius:11px;padding:9px;font-weight:800;">🔬 Mapear ${sym}</button>
               <button id="eq-cm-all" type="button" style="flex:1.3;background:#00ff88;color:#050506;border:0;border-radius:11px;padding:9px;font-weight:800;">🌐 Mapear Cesta 20 Moedas</button>`}
        </div>
        ${(state.scanning || state.progressMsg) ? `<div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:10.5px;color:#d4d4d8;">${state.progressMsg}</div>` : ''}
        <div style="display:flex;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto;">
          ${state.atlas.archetypes.slice(0, 28).map((a) => `
            <div style="background:#050506;border:1px solid #232329;border-radius:11px;padding:8px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div style="min-width:0;">
                <div style="font-size:10.5px;"><strong style="color:#fff;">${a.symbol}</strong> <span style="color:#8a8a95;">${a.tf.toUpperCase()}</span> · <span style="color:#22c55e;">${CONTEXT_META[a.contextId]?.label || a.contextId}</span></div>
                <div style="font-size:10px;color:#8a8a95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${a.strategyName}</div>
              </div>
              <div style="text-align:right;flex-shrink:0;">
                <strong style="color:${a.winRate === 100 ? '#00ff88' : '#22c55e'};">${a.winRate}% (${a.trades}t)</strong>
                <div style="font-size:9.5px;color:#a1a1aa;">Líq ${fmtSigned(a.netPct, 1, '%')} · OOS ${fmtSigned(a.oosNetPct, 1, '%')}</div>
              </div>
            </div>
          `).join('') || '<div style="color:#8a8a95;text-align:center;padding:16px;background:#050506;border-radius:11px;">Toque em "🌐 Mapear Cesta 20 Moedas" para construir o Atlas Contextual!</div>'}
        </div>
      </div>`;
    m.querySelector('#eq-cm-x').onclick = () => { m.style.display = 'none'; };
    if (m.querySelector('#eq-cm-stop')) m.querySelector('#eq-cm-stop').onclick = () => { state.abort = true; };
    if (m.querySelector('#eq-cm-one')) m.querySelector('#eq-cm-one').onclick = () => runDeepContextMapping('SINGLE');
    if (m.querySelector('#eq-cm-all')) m.querySelector('#eq-cm-all').onclick = () => runDeepContextMapping('BASKET');
  }

  function openContextAtlasModal() {
    if (typeof document === 'undefined' || !document.body) return;
    let m = document.getElementById('eq-ctx-atlas-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-ctx-atlas-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:12px;font-family:"JetBrains Mono",monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }
    m.style.display = 'flex';
    populateModal(m);
  }

  function updateHeaderBadge() {
    if (typeof document === 'undefined') return;
    let btn = document.getElementById('btn-context-ml-router');
    if (!btn) {
      const anchor = document.getElementById('btn-run-ai') || document.getElementById('btn-start-batch') || document.getElementById('btn-cloud-sync');
      if (!anchor?.parentElement) return;
      btn = document.createElement('button');
      btn.id = 'btn-context-ml-router';
      btn.type = 'button';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] font-mono text-[11px] font-extrabold text-[#f4f4f5] transition shrink-0';
      btn.onclick = openContextAtlasModal;
      anchor.insertAdjacentElement('afterend', btn);
    }
    btn.textContent = state.atlas.archetypes.length ? `🧠 Contexto (${state.atlas.archetypes.length}★)` : '🧠 Contexto';
  }

  function boot() {
    hookBacktestEngine();
    updateHeaderBadge();
    renderChartSidebarCard();
    setInterval(() => {
      if (!state.hooked) hookBacktestEngine();
      if (typeof document !== 'undefined' && !document.getElementById('btn-context-ml-router')) updateHeaderBadge();
    }, 1500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  } else {
    hookBacktestEngine();
  }

  return {
    VERSION: '1.1.0',
    CONTEXT_META,
    encodeCanonical16,
    classifyBarContext,
    runDeepContextMapping,
    decideStrategyForLiveContext,
    openContextAtlasModal
  };
});
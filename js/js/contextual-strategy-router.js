/**
 * MACHINE LEARNING CONTEXTUAL & ROTEADOR DE ESTRATÉGIAS — js/contextual-strategy-router.js (v1.0.0)
 * Zero Build Step | 100% Vanilla JS IIFE/UMD | Safari iOS & Desktop | Stealth Carbono + Semântica 5 Níveis
 *
 * O que este motor faz:
 * 1. Mapeamento Profundo por Ativo e Cesta (5m, 15m, 1H): classifica cada vela em 6 Contextos de Microestrutura
 *    e testa todas as estratégias do catálogo separadamente DENTRO de cada contexto (pós-0,15% taxas, 70/30 OOS).
 * 2. Extração de Moldes Campeões (100% Win / Alta Precisão): grava a assinatura vetorial canônica 16D (vec16)
 *    das situações que tiveram 100% (ou >=80% c/ OOS+) de acerto, além de mapear Contextos Tóxicos (Traps).
 * 3. Replicação Cross-Asset & Decisor Ao Vivo: quando qualquer moeda começa a confluir, compara o contexto atual
 *    com o histórico do próprio ativo e com os Moldes 100% de outras moedas, escolhe automaticamente a melhor
 *    estratégia para aquele cenário e dá o veredito determinístico: ENTRAR AGORA, AGUARDAR GATILHO ou VETO.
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

  // Pesos institucionais alinhados estritamente aos 16 índices canônicos do vec16
  const VEC16_WEIGHTS = Object.freeze([
    2.35, // 0: OI_Fluxo
    2.25, // 1: LSR_Squeeze
    2.20, // 2: Compressao_R3_R5
    2.10, // 3: Salto_TPS_HFT
    2.05, // 4: CVD_Agressor_4v
    2.00, // 5: Forca_vs_BTC
    1.85, // 6: Sweep_Reload_LPS
    1.80, // 7: Saida_Caixa_SOS
    1.65, // 8: Fechamento_AntiTrap
    1.45, // 9: Proximidade_Base_ATR
    1.40, // 10: Aceleracao_EXP_USD
    1.35, // 11: RSI_Saudavel
    1.35, // 12: Regime_BTC_Seguro
    1.35, // 13: Ima_vs_Vacuo_Liquidez
    1.20, // 14: Expansao_Volume
    1.15  // 15: Alinhamento_EMAs
  ]);
  const WEIGHT_SUM = VEC16_WEIGHTS.reduce((a, b) => a + b, 0);

  const CONTEXT_META = Object.freeze({
    CTX_SWEEP_SPRING: { label: '🧲 Limpeza de Fundo (Spring / Sweep + Reclaim)', tradable: true },
    CTX_BOX_RELEASE:  { label: '📦➔🚀 Saída de Compressão R3–R5 (SOS)', tradable: true },
    CTX_RELOAD_LPS:   { label: '🔄 Reload LPS em Tendência (Rumo a +50%)', tradable: true },
    CTX_BTC_LEADER:   { label: '🛡️ Força Relativa / Desacoplada vs BTC', tradable: true },
    CTX_PURE_SQUEEZE: { label: '⚡ Ignição Short Squeeze (OI↑ + LSR↓ + HFT)', tradable: true },
    CTX_NOISE_VACUUM: { label: '🕳️ Ruído Meio de Caixa / Vácuo de Topo', tradable: false }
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
   * 1. UTILITÁRIOS PUROS, STORAGE SEGURO & VETOR CANÔNICO 16D (vec16)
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
    const base = { version: '1.0.0', updatedAt: 0, coinMap: {}, archetypes: [], traps: [] };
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
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ATLAS_KEY, JSON.stringify(state.atlas));
      }
    } catch (_) {}
    updateHeaderBadge();
  }

  function encodeCanonical16(f) {
    if (root.EncryptosFuturesEnhancer?.encodeCanonicalVec16) {
      return root.EncryptosFuturesEnhancer.encodeCanonicalVec16(f);
    }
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
    if (f.rangeReleaseUp && !f.inDecisionZone) return 'CTX_BOX_RELEASE';
    if (f.heldHigherLowVsBtc || (f.symbol !== 'BTCUSDT' && (f.expBtc || 0) >= 2.8 && f.expBtcRising)) return 'CTX_BTC_LEADER';
    if (f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && (f.exp || 0) > 0) return 'CTX_PURE_SQUEEZE';
    return 'CTX_NOISE_VACUUM';
  }

  function calcSimilarityPct(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== 16 || vecB.length !== 16) return 0;
    let dot = 0, nA = 0, nB = 0, sq = 0;
    for (let i = 0; i < 16; i++) {
      const w = VEC16_WEIGHTS[i], a = Number(vecA[i]) || 0, b = Number(vecB[i]) || 0;
      dot += w * a * b;
      nA += w * a * a;
      nB += w * b * b;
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
   * 2. MAPEADOR PROFUNDO DE CONTEXTOS E MOLDES 100% WIN (ZERO LOOK-AHEAD)
   * ========================================================================= */
  function readActiveRiskConfig() {
    if (typeof document === 'undefined') return { leverage: 10, stopMode: 'MARGIN_100', stopFixedPct: 5, beTriggerPct: 5 };
    const lev = Number(document.getElementById('sel-leverage')?.value || document.getElementById('ai-lev-sel')?.value || 10) || 10;
    const rawStop = document.getElementById('sel-stop-mode')?.value || document.getElementById('ai-stop-sel')?.value || 'MARGIN_100';
    const be = Number(document.getElementById('sel-be-trigger')?.value ?? document.getElementById('ai-be-sel')?.value ?? 5);
    const stopMode = rawStop.startsWith('FIXED_') ? 'FIXED_PCT' : rawStop;
    const stopFixedPct = rawStop.startsWith('FIXED_') ? (Number(rawStop.split('_')[1]) || 5) : 5;
    return { leverage: lev, stopMode, stopFixedPct, beTriggerPct: Number.isFinite(be) ? be : 5 };
  }

  async function fetchJsonSafe(url) {
    try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch (_) { return null; }
  }

  function mapKline(k) {
    return {
      time: Math.floor(Number(k[0]) / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4],
      volume: +k[7] || (+k[5] * +k[4]), trades: +k[8] || 0, takerBuyVol: +k[10] || ((+k[7] || 0) * 0.5)
    };
  }

  async function fetchCoinDataset(sym, tf, limit, btcByTf) {
    const per = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h' }[tf] || '15m';
    if (!btcByTf[tf]) {
      const bRaw = await fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${tf}&limit=${limit}`);
      btcByTf[tf] = Array.isArray(bRaw) ? bRaw.map(mapKline) : [];
    }
    let [klRaw, oiRaw, lsrRaw] = await Promise.all([
      sym === 'BTCUSDT' ? Promise.resolve(null) : fetchJsonSafe(`https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${tf}&limit=${limit}`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${sym}&period=${per}&limit=250`),
      fetchJsonSafe(`https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${per}&limit=250`)
    ]);
    const candles = sym === 'BTCUSDT' ? btcByTf[tf] : (Array.isArray(klRaw) ? klRaw.map(mapKline) : []);
    if (candles.length < 45) return null;
    return {
      symbol: sym,
      tf,
      candles,
      btcCandles: btcByTf[tf],
      oiPoints: Array.isArray(oiRaw) ? oiRaw.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.sumOpenInterestValue || x.sumOpenInterest) })).filter((p) => Number.isFinite(p.value)) : [],
      lsrPoints: Array.isArray(lsrRaw) ? lsrRaw.map((x) => ({ time: Math.floor(x.timestamp / 1000), value: parseFloat(x.longShortRatio) })).filter((p) => Number.isFinite(p.value)) : [],
      eassetsSnapshot: root.EncryptosCloudSync?.getCoinSnapshot?.(sym) || null
    };
  }

  function mineStrategiesByContext(sym, tf, features, riskCfg) {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || !Array.isArray(features) || features.length < 45) return { champions: {}, archetypes: [], traps: [] };

    const candidates = eng.getCandidateStrategies('IGNITION_LONG', sym);
    const byCtx = {};

    for (let sIdx = 0; sIdx < candidates.length; sIdx++) {
      const st = candidates[sIdx];
      const sim = eng.simulateStrategy(st, features, riskCfg);
      const closed = (sim.signals || []).filter((sg) => sg && sg.outcome !== 'OPEN' && sg.featureSnap);
      if (closed.length < 2) continue;

      const grouped = {};
      for (let k = 0; k < closed.length; k++) {
        const sg = closed[k];
        const cid = classifyBarContext(sg.featureSnap);
        if (!grouped[cid]) grouped[cid] = [];
        grouped[cid].push(sg);
      }

      for (const [cid, sigs] of Object.entries(grouped)) {
        if (sigs.length < 2) continue;
        let wins = 0, losses = 0, net = 0, oosNet = 0, maxW = 0;
        const winVecs = [], allVecs = [];
        for (const g of sigs) {
          const v16 = encodeCanonical16(g.featureSnap);
          allVecs.push(v16);
          net += g.resultPct;
          if (g.inOutSample === 'OOS') oosNet += g.resultPct;
          if (g.outcome === 'WIN') { wins++; winVecs.push(v16); if (g.resultPct > maxW) maxW = g.resultPct; }
          else if (g.outcome === 'LOSS') losses++;
        }
        const wl = wins + losses;
        if (wl < 2) continue;
        const wr = Math.round((wins / wl) * 100);
        const score = net * 1.15 + wr * 1.1 + oosNet * 1.8 + (wr === 100 ? 28 : 0) + Math.min(5, sigs.length) * 4;

        if (!byCtx[cid]) byCtx[cid] = [];
        byCtx[cid].push({
          id: `${sym}__${tf}__${cid}__${st.id}`,
          symbol: sym, tf, contextId: cid,
          strategyId: st.id, ruleId: st.ruleId, riskPid: st.riskPid,
          strategyName: st.name, stopLabel: st.stopLabel,
          trades: sigs.length, wins, losses, winRate: wr,
          netPct: Number(net.toFixed(2)), oosNetPct: Number(oosNet.toFixed(2)),
          maxWavePct: Number(maxW.toFixed(2)), score: Number(score.toFixed(1)),
          centroid16: computeCentroid16(winVecs.length ? winVecs : allVecs),
          learnedAt: Date.now()
        });
      }
    }

    const champions = {}, archetypes = [], traps = [];
    for (const [cid, list] of Object.entries(byCtx)) {
      list.sort((a, b) => b.score - a.score);
      const top = list[0];
      if (top && top.winRate >= 60 && top.netPct > 0 && top.oosNetPct >= -0.5) {
        champions[cid] = top;
      }
      // Moldes Replicáveis de 100% de Acerto (ou >=82% c/ amostra >=3 e Teste Cego OOS positivo!)
      const elite = list.find((x) =>
        ((x.winRate === 100 && x.trades >= 2 && x.oosNetPct >= 0) ||
         (x.winRate >= 82 && x.trades >= 3 && x.oosNetPct > 0)) && x.netPct >= 4
      );
      if (elite && CONTEXT_META[cid]?.tradable) archetypes.push(elite);

      const worst = list[list.length - 1];
      if (worst && worst.trades >= 3 && worst.winRate <= 25 && worst.netPct < -5) {
        traps.push({
          id: `TRAP__${sym}__${tf}__${cid}`,
          symbol: sym, tf, contextId: cid,
          winRate: worst.winRate, trades: worst.trades, netPct: worst.netPct,
          centroid16: worst.centroid16, learnedAt: Date.now()
        });
      }
    }
    return { champions, archetypes, traps };
  }

  function resolveBasketCoins() {
    if (typeof document !== 'undefined') {
      const inp = document.getElementById('symbols-input');
      if (inp?.value?.trim()) {
        return Array.from(new Set(inp.value.split(/[\s,;]+/).filter(Boolean).map(normSym))).slice(0, 20);
      }
    }
    const cloud = root.EncryptosCloudSync?.getLatestBatch?.();
    if (cloud?.coins) return Object.keys(cloud.coins).map(normSym).slice(0, 20);
    return ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'XRPUSDT', 'BNBUSDT', 'CKBUSDT', 'AAVEUSDT', 'PENDLEUSDT'];
  }

  async function runDeepContextMapping(mode = 'SINGLE') {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || state.scanning) return null;

    state.scanning = true;
    state.abort = false;
    state.progressPct = 3;
    state.progressMsg = 'Preparando matriz profunda de microestrutura...';
    renderModalIfOpen();

    const riskCfg = readActiveRiskConfig();
    const btcByTf = {};
    const activeSym = normSym(
      root.__EQ_CHART_BRIDGE__?.getState?.()?.symbol ||
      (typeof document !== 'undefined' ? (document.getElementById('sym-input')?.value || document.getElementById('calcSymbol')?.value) : '') ||
      'SOLUSDT'
    );

    const tasks = [];
    if (mode === 'SINGLE') {
      ['5m', '15m', '1h'].forEach((tf) => tasks.push({ sym: activeSym, tf }));
    } else {
      const coins = resolveBasketCoins();
      coins.forEach((sym) => {
        tasks.push({ sym, tf: '15m' });
        tasks.push({ sym, tf: '5m' });
      });
    }

    let newArchCount = 0;
    try {
      for (let i = 0; i < tasks.length; i++) {
        if (state.abort) break;
        const { sym, tf } = tasks[i];
        state.progressPct = Math.round(((i + 1) / tasks.length) * 100);
        state.progressMsg = `[${i + 1}/${tasks.length}] Mapeando contextos de ${sym} (${tf.toUpperCase()} • ${riskCfg.leverage}x)...`;
        renderModalIfOpen();

        const pack = await fetchCoinDataset(sym, tf, 500, btcByTf);
        if (pack) {
          const feats = eng.buildFeatureMatrix(pack);
          const mined = mineStrategiesByContext(sym, tf, feats, riskCfg);

          if (!state.atlas.coinMap[sym]) state.atlas.coinMap[sym] = {};
          for (const [cid, champ] of Object.entries(mined.champions)) {
            const cur = state.atlas.coinMap[sym][cid];
            if (!cur || champ.score >= cur.score || tf === '15m') {
              state.atlas.coinMap[sym][cid] = champ;
            }
          }

          for (const arch of mined.archetypes) {
            state.atlas.archetypes = state.atlas.archetypes.filter((a) => a.id !== arch.id);
            state.atlas.archetypes.push(arch);
            newArchCount++;
          }
          for (const tr of mined.traps) {
            state.atlas.traps = state.atlas.traps.filter((t) => t.id !== tr.id);
            state.atlas.traps.push(tr);
          }
        }
        await sleep(30); // Respira o event-loop no Safari iOS
      }

      // Mantém os Top 120 Moldes Campeões ordenados por WinRate (100% no topo) + Retorno OOS
      state.atlas.archetypes.sort((a, b) => (b.winRate - a.winRate) || (b.oosNetPct - a.oosNetPct) || (b.score - a.score));
      state.atlas.archetypes = state.atlas.archetypes.slice(0, 120);
      state.atlas.traps = state.atlas.traps.slice(-80);
      saveAtlas();
      syncAtlasWithCloud('PUT').catch(() => {});

      state.progressMsg = `Concluído! ${state.atlas.archetypes.length} Moldes Campeões ativos (+${newArchCount} atualizados).`;
      if (root.__EQ_CHART_BRIDGE__?.runAi) root.__EQ_CHART_BRIDGE__.runAi();
    } finally {
      state.scanning = false;
      renderModalIfOpen();
      renderChartSidebarCard();
    }
    return state.atlas;
  }

  /* =========================================================================
   * 3. ROTEADOR AO VIVO: ESCOLHE A ESTRATÉGIA DO CONTEXTO E DECIDE ENTRAR/VETO
   * ========================================================================= */
  function decideStrategyForLiveContext(symbol, tf, features, strategiesList) {
    if (!Array.isArray(features) || !features.length) return null;
    const sym = normSym(symbol);
    const f = features[features.length - 1];
    const ctxId = classifyBarContext(f);
    const ctxMeta = CONTEXT_META[ctxId] || CONTEXT_META.CTX_NOISE_VACUUM;
    const vecNow = encodeCanonical16(f);

    // 1. Escudo Anti-Trap Contextual (verifica se o cenário atual é gêmeo de contexto perdedor)
    let maxTrapSim = 0, worstTrap = null;
    for (const tr of state.atlas.traps) {
      const s = calcSimilarityPct(vecNow, tr.centroid16);
      if (s > maxTrapSim) { maxTrapSim = s; worstTrap = tr; }
    }

    if (!ctxMeta.tradable) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'VETO', verdictBadge: '🔴 NÃO ENTRAR (VETO CONTEXTO)',
        similarityPct: 0, chosenStrategyId: null, chosenStrategyName: 'Nenhuma (Aguardar Borda/Limpeza)',
        originTag: 'Filtro Estrutural',
        reason: f.liquidityVacuumTop
          ? 'Vácuo de Liquidez no topo detectado — proibido comprar exaustão.'
          : 'Ativo no ruído do meio da caixa ou sem fluxo direcional limpo.'
      };
    }

    if (maxTrapSim >= 86 && worstTrap) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'VETO', verdictBadge: '🔴 NÃO ENTRAR (ARMADILHA MAPEADA)',
        similarityPct: maxTrapSim, chosenStrategyId: null, chosenStrategyName: 'Bloqueado pelo ML Contextual',
        originTag: `Trap ${worstTrap.symbol}`,
        reason: `${maxTrapSim}% idêntico a contexto que deu ${100 - worstTrap.winRate}% de Stop em ${worstTrap.symbol}.`
      };
    }

    // 2. Busca Específica do Próprio Ativo + Replicação de Moldes 100% Win de Outras Moedas
    const ownChamp = state.atlas.coinMap[sym]?.[ctxId] || null;
    const ownSim = ownChamp ? calcSimilarityPct(vecNow, ownChamp.centroid16) : 0;

    let bestArch = null, bestArchSim = 0, bestRank = -999;
    for (const arch of state.atlas.archetypes) {
      const sameCtxBonus = arch.contextId === ctxId ? 4.5 : 0;
      const sameSymBonus = arch.symbol === sym ? 3.5 : 0;
      const sim = calcSimilarityPct(vecNow, arch.centroid16);
      if (sim < 72) continue;
      const rank = sim + sameCtxBonus + sameSymBonus + (arch.winRate === 100 ? 6 : 0) + Math.min(8, arch.oosNetPct * 0.25);
      if (rank > bestRank) {
        bestRank = rank;
        bestArch = arch;
        bestArchSim = sim;
      }
    }

    const winnerTemplate = (ownChamp && ownSim >= 78 && ownSim + 4 >= bestArchSim) ? ownChamp : bestArch;
    const finalSim = winnerTemplate === ownChamp ? ownSim : bestArchSim;

    if (!winnerTemplate) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'UNMAPPED', verdictBadge: '⚪ MAPEAR CONTEXTO PRIMEIRO',
        similarityPct: 0, chosenStrategyId: null, chosenStrategyName: 'Padrão do Motor Base',
        originTag: 'Sem Molde Salvo',
        reason: 'Toque em "🧠 Contexto" para mapear este ativo ou a cesta de 20 moedas.'
      };
    }

    // Localiza a estratégia recomendada dentro da lista simulada pelo motor
    const matchedStrat = Array.isArray(strategiesList)
      ? (strategiesList.find((s) => s.id === winnerTemplate.strategyId) ||
         strategiesList.find((s) => s.strategy?.ruleId === winnerTemplate.ruleId))
      : null;

    const triggerFiredNow = matchedStrat ? Boolean(matchedStrat.strategy.check(f)) : false;
    const originTag = winnerTemplate.symbol === sym
      ? `DNA Próprio ${sym} (${winnerTemplate.winRate}% Win)`
      : `Replicado de ${winnerTemplate.symbol} (${winnerTemplate.winRate}% Win • ${winnerTemplate.trades}t)`;

    if (triggerFiredNow && finalSim >= 82) {
      return {
        symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
        verdict: 'ENTER', verdictBadge: `🟢 ENTRAR AGORA (${finalSim}% MATCH)`,
        similarityPct: finalSim,
        chosenStrategyId: matchedStrat.id,
        chosenStrategyName: winnerTemplate.strategyName,
        matchedStratObj: matchedStrat,
        template: winnerTemplate,
        originTag,
        reason: `Confluência ativa! ${finalSim}% compatível com molde ${originTag} [ROE ${fmtSigned(winnerTemplate.netPct, 1, '%')}].`
      };
    }

    return {
      symbol: sym, tf, contextId: ctxId, contextLabel: ctxMeta.label,
      verdict: finalSim >= 78 ? 'WAIT_TRIGGER' : 'LOW_MATCH',
      verdictBadge: finalSim >= 78 ? `🟡 ARMAR ESTRATÉGIA (${finalSim}% MATCH)` : `🟠 BAIXA SIMILARIDADE (${finalSim}%)`,
      similarityPct: finalSim,
      chosenStrategyId: matchedStrat?.id || winnerTemplate.strategyId,
      chosenStrategyName: winnerTemplate.strategyName,
      matchedStratObj: matchedStrat,
      template: winnerTemplate,
      originTag,
      reason: finalSim >= 78
        ? `Contexto ${finalSim}% alinhado a ${originTag}. Melhor estratégia selecionada; aguarde o candle fechar o gatilho!`
        : `Similaridade atual (${finalSim}%) abaixo de 82% para replicação segura — não antecipar entrada.`
    };
  }

  function hookBacktestEngine() {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || eng.__contextRouterV1Hooked) return Boolean(eng?.__contextRouterV1Hooked);
    eng.__contextRouterV1Hooked = true;

    const origRun = eng.runFullOptimization.bind(eng);
    eng.runFullOptimization = function (ctx = {}) {
      const res = origRun(ctx);
      try {
        if (!res || !res.ok || !Array.isArray(res.features) || !res.features.length) return res;
        const dec = decideStrategyForLiveContext(res.symbol, res.tf, res.features, res.strategies);
        if (!dec) return res;
        state.lastDecisionBySym[res.symbol] = dec;

        // Roteia automaticamente para a Estratégia Campeã daquele contexto se o usuário não travou outra manualmente
        if (state.autoRoute && !ctx.forceStrategyId && !ctx.forcePanelMaster && dec.matchedStratObj && dec.similarityPct >= 78) {
          res.best = dec.matchedStratObj;
          res.liveStatus = eng.evaluateLiveStatus(res.best, res.features, ctx);
        }

        if (res.liveStatus) {
          res.liveStatus.contextDecision = dec;
          const reasons = Array.isArray(res.liveStatus.reasons) ? res.liveStatus.reasons : [];
          reasons.unshift(`🧠 ML Contexto [${dec.contextLabel}]: ${dec.verdictBadge} ➔ ${dec.chosenStrategyName} (${dec.reason})`);

          if (dec.verdict === 'VETO' && res.liveStatus.directTrigger) {
            res.liveStatus.directTrigger = false;
            res.liveStatus.isAPlus = false;
            if (res.liveStatus.livePlan && !res.liveStatus.tacticalPlan) res.liveStatus.tacticalPlan = res.liveStatus.livePlan;
            res.liveStatus.livePlan = null;
          } else if (dec.verdict === 'ENTER') {
            res.liveStatus.scoreLong = Math.min(100, (res.liveStatus.scoreLong || 70) + 8);
            res.liveStatus.isAPlus = true;
          }
          res.liveStatus.reasons = reasons;
        }
        setTimeout(renderChartSidebarCard, 40);
      } catch (_) {}
      return res;
    };

    state.hooked = true;
    return true;
  }

  /* =========================================================================
   * 4. SINCRONIA NUVEM FIREBASE & UI STEALTH CARBONO (MODAL + CARD GRÁFICO)
   * ========================================================================= */
  async function syncAtlasWithCloud(method = 'GET') {
    let dbUrl = DEFAULT_FB_URL, sec = '';
    try {
      const cfg = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (cfg?.enabled === false) return false;
      if (cfg?.dbUrl?.startsWith('https://')) dbUrl = cfg.dbUrl.trim().replace(/\/+$/, '');
      if (cfg?.authSecret) sec = cfg.authSecret.trim();
    } catch (_) {}
    const auth = sec ? `?auth=${encodeURIComponent(sec)}` : '';
    const url = `${dbUrl}/encryptos_v5/context_strategy_atlas.json${auth}`;
    try {
      if (method === 'PUT') {
        const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.atlas) });
        return r.ok;
      }
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) return false;
      const d = await r.json();
      if (d && Array.isArray(d.archetypes) && Number(d.updatedAt || 0) > Number(state.atlas.updatedAt || 0)) {
        state.atlas = { ...state.atlas, ...d };
        saveAtlas();
        return true;
      }
    } catch (_) {}
    return false;
  }

  function verdictToneColor(verdict) {
    if (verdict === 'ENTER') return '#00ff88';
    if (verdict === 'WAIT_TRIGGER') return '#22c55e';
    if (verdict === 'LOW_MATCH') return '#f97316';
    if (verdict === 'VETO') return '#ff1e42';
    return '#9ca3af';
  }

  function renderChartSidebarCard() {
    if (typeof document === 'undefined') return;
    const host = document.getElementById('side-panel-ai');
    if (!host) return;
    const sym = normSym(root.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'BTCUSDT');
    const dec = state.lastDecisionBySym[sym];

    let card = document.getElementById('eq-ctx-router-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'eq-ctx-router-card';
      host.insertBefore(card, host.firstChild);
    }
    const col = verdictToneColor(dec?.verdict);
    const perfectCnt = state.atlas.archetypes.filter((a) => a.winRate === 100).length;

    card.className = 'bg-[#0c0c0e] border border-[#232329] rounded-2xl p-3 space-y-2 font-mono text-[10.5px] mb-2 tabular-nums';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-1.5">
        <strong class="text-white">🧠 Roteador ML Contextual</strong>
        <span style="color:${col};border:1px solid ${col}55;background:${col}18;" class="px-2 py-0.5 rounded-lg text-[9.5px] font-extrabold">
          ${dec ? dec.verdictBadge : `${perfectCnt} Moldes 100%`}
        </span>
      </div>
      ${dec ? `
        <div class="text-[10px] text-[#8a8a95]">Contexto: <strong class="text-[#f4f4f5]">${dec.contextLabel}</strong></div>
        <div class="text-[10px] text-[#8a8a95]">Melhor Estratégia: <strong style="color:${col};">${dec.chosenStrategyName}</strong></div>
        <div class="text-[9.5px] text-[#a1a1aa] leading-snug">${dec.reason}</div>
      ` : `<div class="text-[10px] text-[#8a8a95]">Mapeie o ativo ou a cesta para descobrir os moldes de 100% de acerto por contexto.</div>`}
      <div class="flex gap-1.5 pt-0.5">
        <button type="button" id="eq-ctx-btn-single" class="flex-1 py-1.5 px-2 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] text-white font-bold text-[10px]">🔬 Mapear ${sym.replace('USDT', '')}</button>
        <button type="button" id="eq-ctx-btn-modal" class="py-1.5 px-2.5 rounded-xl bg-white text-[#050506] font-extrabold text-[10px]">🌐 Atlas (${state.atlas.archetypes.length})</button>
      </div>
    `;
    card.querySelector('#eq-ctx-btn-single').onclick = () => runDeepContextMapping('SINGLE');
    card.querySelector('#eq-ctx-btn-modal').onclick = openContextAtlasModal;
  }

  function renderModalIfOpen() {
    const m = typeof document !== 'undefined' ? document.getElementById('eq-ctx-atlas-modal') : null;
    if (m && m.style.display !== 'none') populateModalHtml(m);
  }

  function populateModalHtml(m) {
    const sym = normSym(root.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'SOLUSDT');
    const dec = state.lastDecisionBySym[sym];
    const perfectCnt = state.atlas.archetypes.filter((a) => a.winRate === 100).length;
    const coinsCnt = Object.keys(state.atlas.coinMap).length;

    m.innerHTML = `
      <div style="width:100%;max-width:640px;max-height:90dvh;overflow-y:auto;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:16px;color:#f4f4f5;font-size:11.5px;box-shadow:0 24px 60px rgba(0,0,0,.92);font-variant-numeric:tabular-nums;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #232329;padding-bottom:10px;margin-bottom:12px;">
          <div>
            <strong style="font-size:13px;color:#fff;">🧠 Machine Learning Contextual &amp; Moldes 100%</strong>
            <div style="font-size:10px;color:#8a8a95;margin-top:2px;">${coinsCnt} ativos mapeados · <span style="color:#00ff88;font-weight:700;">${perfectCnt} moldes com 100% Win</span> · ${state.atlas.traps.length} traps bloqueados</div>
          </div>
          <button id="eq-ctxm-close" type="button" style="background:#141418;color:#a1a1aa;border:1px solid #232329;border-radius:9px;padding:5px 10px;font-weight:800;cursor:pointer;">✕</button>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
          ${state.scanning
            ? `<button id="eq-ctxm-stop" type="button" style="flex:1;background:rgba(255,30,66,.16);color:#ff1e42;border:1px solid rgba(255,30,66,.45);border-radius:11px;padding:10px;font-weight:800;cursor:pointer;">⏹️ Parar Mapeamento (${state.progressPct}%)</button>`
            : `<button id="eq-ctxm-single" type="button" style="flex:1;background:#141418;color:#fff;border:1px solid #32323b;border-radius:11px;padding:10px;font-weight:800;cursor:pointer;">🔬 Mapear ${sym} (5m+15m+1H)</button>
               <button id="eq-ctxm-basket" type="button" style="flex:1.3;background:#00ff88;color:#050506;border:0;border-radius:11px;padding:10px;font-weight:800;cursor:pointer;">🌐 Mapear Cesta 20 Moedas (Detalhado)</button>`
          }
          <button id="eq-ctxm-toggle" type="button" style="background:#141418;color:${state.autoRoute ? '#00ff88' : '#9ca3af'};border:1px solid #232329;border-radius:11px;padding:10px;font-weight:700;cursor:pointer;">
            Auto-Roteador: ${state.autoRoute ? 'ON' : 'OFF'}
          </button>
        </div>

        ${(state.scanning || state.progressMsg) ? `
          <div style="background:#050506;border:1px solid #232329;border-radius:11px;padding:9px 11px;margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;font-size:10.5px;margin-bottom:5px;">
              <span style="color:#d4d4d8;">${state.progressMsg}</span>
              <strong style="color:#00ff88;">${state.progressPct}%</strong>
            </div>
            <div style="width:100%;height:5px;background:#141418;border-radius:99px;overflow:hidden;">
              <div style="width:${state.progressPct}%;height:100%;background:#00ff88;transition:width .18s;"></div>
            </div>
          </div>
        ` : ''}

        ${dec ? `
          <div style="background:#050506;border:1px solid ${verdictToneColor(dec.verdict)}66;border-radius:12px;padding:11px;margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <strong style="color:#fff;">Diagnóstico Atual — ${dec.symbol} (${dec.tf.toUpperCase()})</strong>
              <strong style="color:${verdictToneColor(dec.verdict)};">${dec.verdictBadge}</strong>
            </div>
            <div style="font-size:10.5px;color:#a1a1aa;">Contexto: <strong style="color:#fff;">${dec.contextLabel}</strong></div>
            <div style="font-size:10.5px;color:#a1a1aa;">Estratégia Eleita: <strong style="color:#00ff88;">${dec.chosenStrategyName}</strong> (${dec.originTag})</div>
            <div style="font-size:10px;color:#8a8a95;margin-top:4px;">${dec.reason}</div>
          </div>
        ` : ''}

        <div style="font-size:10.5px;font-weight:800;color:#a1a1aa;margin-bottom:6px;text-transform:uppercase;">🏆 Moldes Campeões Replicáveis (100% / Alta Precisão OOS)</div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:280px;overflow-y:auto;">
          ${state.atlas.archetypes.slice(0, 30).map((a) => `
            <div style="background:#050506;border:1px solid #232329;border-radius:11px;padding:8px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:6px;">
                  <strong style="color:#fff;">${a.symbol}</strong>
                  <span style="color:#9ca3af;font-size:10px;">${a.tf.toUpperCase()}</span>
                  <span style="color:#22c55e;font-size:10px;">${CONTEXT_META[a.contextId]?.label || a.contextId}</span>
                </div>
                <div style="font-size:10px;color:#8a8a95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${a.strategyName}</div>
              </div>
              <div style="text-align:right;flex-shrink:0;">
                <strong style="color:${a.winRate === 100 ? '#00ff88' : '#22c55e'};">${a.winRate}% Win (${a.trades}t)</strong>
                <div style="font-size:9.5px;color:#a1a1aa;">ROE ${fmtSigned(a.netPct, 1, '%')} · OOS ${fmtSigned(a.oosNetPct, 1, '%')}</div>
              </div>
            </div>
          `).join('') || '<div style="color:#8a8a95;text-align:center;padding:18px;background:#050506;border-radius:11px;">Clique em "🌐 Mapear Cesta 20 Moedas" acima para descobrir todas as situações de 100% de acerto!</div>'}
        </div>
      </div>
    `;

    m.querySelector('#eq-ctxm-close').onclick = () => { m.style.display = 'none'; };
    const stopBtn = m.querySelector('#eq-ctxm-stop');
    if (stopBtn) stopBtn.onclick = () => { state.abort = true; };
    const sBtn = m.querySelector('#eq-ctxm-single');
    if (sBtn) sBtn.onclick = () => runDeepContextMapping('SINGLE');
    const bBtn = m.querySelector('#eq-ctxm-basket');
    if (bBtn) bBtn.onclick = () => runDeepContextMapping('BASKET');
    m.querySelector('#eq-ctxm-toggle').onclick = () => { state.autoRoute = !state.autoRoute; populateModalHtml(m); };
  }

  function openContextAtlasModal() {
    if (typeof document === 'undefined' || !document.body) return;
    let m = document.getElementById('eq-ctx-atlas-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-ctx-atlas-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:12px;padding-bottom:max(12px,env(safe-area-inset-bottom));font-family:"JetBrains Mono",monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }
    m.style.display = 'flex';
    populateModalHtml(m);
  }

  function updateHeaderBadge() {
    if (typeof document === 'undefined') return;
    let btn = document.getElementById('btn-context-ml-router');
    if (!btn) {
      const anchor = document.getElementById('btn-run-ai') || document.getElementById('btn-start-batch') || document.getElementById('btn-cloud-sync');
      if (!anchor || !anchor.parentElement) return;
      btn = document.createElement('button');
      btn.id = 'btn-context-ml-router';
      btn.type = 'button';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] font-mono text-[11px] font-extrabold text-[#f4f4f5] transition shrink-0';
      btn.onclick = openContextAtlasModal;
      anchor.insertAdjacentElement('afterend', btn);
    }
    const perfectCnt = state.atlas.archetypes.filter((a) => a.winRate === 100).length;
    btn.textContent = perfectCnt > 0 ? `🧠 Contexto (${perfectCnt}★)` : '🧠 Contexto';
  }

  function boot() {
    hookBacktestEngine();
    updateHeaderBadge();
    renderChartSidebarCard();
    syncAtlasWithCloud('GET').then((updated) => { if (updated) renderChartSidebarCard(); }).catch(() => {});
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
    VERSION: '1.0.0',
    CONTEXT_META,
    encodeCanonical16,
    classifyBarContext,
    calcSimilarityPct,
    runDeepContextMapping,
    decideStrategyForLiveContext,
    openContextAtlasModal,
    getAtlas: () => state.atlas
  };
});
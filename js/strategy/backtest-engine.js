/**
 * MOTOR ISOLADO DE BACKTEST — js/strategy/backtest-engine.js (v4.0.1 Compact Pro • Data-Driven)
 * Zero dependências externas | Zero Build Step | Safari iOS, GitHub Pages & Node.js 20
 *
 * O que esta v4.0.0 consolida de forma enxuta e 100% íntegra:
 * 1. Hidratação completa Cloud 15s + Cache Firebase + Séries 50v eAssets + Timeline 1m.
 * 2. Todos os 17 setups (Spring, Sniper Sweep, Ciclo Wyckoff 50%, Mestre v3.5, Super Onda, etc.) + 19 Gates DNA.
 * 3. Simulador Direcional Unificado (zero código duplicado Long/Short + Simetria Short no Surf Escada).
 * 4. Suporte nativo a Alavancagem (1x–20x), Stop (100% Margem Isolada / Estrutural / % Fixo) e 0 a 0 (+5% BE).
 */
(function (root, factory) {
  'use strict';
  const api = factory(
    typeof module === 'object' && module.exports ? require('../market/indicators.js') : root.EncryptosIndicators,
    typeof module === 'object' && module.exports ? require('./surf-exit.js') : root.EncryptosSurfExit,
    typeof module === 'object' && module.exports ? require('./wyckoff-catalog.js') : root.EncryptosWyckoffCatalog,
    typeof module === 'object' && module.exports ? require('../market/market-feeds.js') : root.EncryptosMarketFeeds,
    typeof module === 'object' && module.exports ? require('../market/feature-matrix.js') : root.EncryptosFeatureMatrix
  );
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EncryptosBacktestEngine = api;
  if (typeof window !== 'undefined') window.EncryptosBacktestEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (indicators, createSurfExit, createWyckoffCatalog, createMarketFeeds, createFeatureMatrix) {
  'use strict';

  /* =========================================================================
   * 1. CONFIGURAÇÕES PADRÃO DO MOTOR & CUSTOS REAIS DE FUTUROS (0,15%)
   * ========================================================================= */
  const DEFAULT_CONFIG = Object.freeze({
    roundtripFeePct: 0.10,      // 0,10% (Taker entrada + saída Binance USD-M)
    slippagePct: 0.05,          // 0,05% buffer de slippage
    totalCostPct: 0.15,         // 0,15% descontado em toda simulação
    oosSplitRatio: 0.70,        // 70% In-Sample (Treino) / 30% Out-of-Sample (Teste Cego)
    maxHoldBars: 160,           // Horizonte para surfar ondas longas completas
    cooldownBars: 2,            // Velas mínimas de espera após encerrar trade
    maxCrowdedFunding: 0.00045, // Veto Long se Funding >= +0,045%
    defaultCapital: 10000,      // Banca base p/ cálculo determinístico
    riskPerTradeFrac: 0.005,    // 0,5% de risco por operação
    maxLeverageCap: 3.0,        // Teto nocional padrão (escalonado se leverage > 3)
    leverage: 1,                // Alavancagem isolada simulada (1x a 20x)
    stopMode: 'STRUCTURAL',     // 'STRUCTURAL' | 'MARGIN_100' | 'FIXED_PCT'
    stopFixedPct: 5.0,          // % de stop fixo quando stopMode === 'FIXED_PCT'
    beTriggerPct: 0,            // 0 = Auto Liq 1 | >0 = % p/ 0 a 0 (ex: 5) | -1 = Sem BE
    dnaStorageKey: 'eq_tv_saved_dna_v1',
    panelMasterKey: 'eq_active_panel_strategy_v1',
    pendingOrderKey: 'eq5_pending_4d_order'
  });

  const TF_MAP = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1D': '1D' };
  const TF_SEC = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
  const { calcEmaValues, calcRsiValues, calcAtrValues } = indicators;
  const { mapPostEntryWaveLevels, simulateStrategy } = createSurfExit({ DEFAULT_CONFIG, fmtUsd });

  /* =========================================================================
   * 2. UTILITÁRIOS PUROS, INDICADORES BASE & HIDRATAÇÃO NUVEM/TIMELINE
   * ========================================================================= */
  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function fmtPrice(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    return p >= 10000 ? p.toFixed(1) : p >= 100 ? p.toFixed(2) : p >= 1 ? p.toFixed(3) : p >= 0.01 ? p.toFixed(5) : p.toFixed(6);
  }

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    const abs = Math.abs(v), sign = v < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
    return `${sign}$${abs.toFixed(0)}`;
  }

  function safeLsJson(key, fallback = null) {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      }
    } catch (_) {}
    return fallback;
  }

  

  

  

  const { readEassetsScalar, readEassetsSeries, parseTimelineRawText, resolveCoinExternalFeeds, aggregateTimelineWindow } = createMarketFeeds({ TF_MAP, normSym, safeLsJson });

  

  

  

  

  /* =========================================================================
   * 3. MATRIZ DE FEATURES VELA A VELA (ZERO LOOK-AHEAD BIAS + SIMETRIA WYCKOFF)
   * ========================================================================= */
  const buildFeatureMatrix = createFeatureMatrix({ DEFAULT_CONFIG, TF_SEC, calcEmaValues, calcRsiValues, calcAtrValues, normSym, readEassetsScalar, readEassetsSeries, resolveCoinExternalFeeds, aggregateTimelineWindow });

  /* =========================================================================
   * 4. PORTÕES DNA (19 GATES), CATÁLOGO COMPLETO (17 REGRAS) & 6 PERFIS SURF
   * ========================================================================= */
  const { ATOMIC_GATES, GATE_MAP, getBaseRulesCatalog, getRiskProfilesCatalog } = createWyckoffCatalog({ normSym });
  

  

  

  /* =========================================================================
   * 5. MAPEAMENTO PÓS-ENTRADA (ESTRUTURA + LIQUIDEZ + 10X / STOP 100% / BE +5%)
   * ========================================================================= */
  

  /* =========================================================================
   * 6. COFRE GLOBAL DE ESTRATÉGIAS & ESTRATÉGIA MESTRE DO PAINEL
   * ========================================================================= */
  function dispatchBrowserEvent(name, detail) {
    try { if (typeof window !== 'undefined' && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent(name, { detail })); } catch (_) {}
  }

  function extractStrategySpec(strategyOrSpec, extraMeta = {}) {
    if (!strategyOrSpec) return null;
    const raw = strategyOrSpec.strategy ? strategyOrSpec.strategy : strategyOrSpec;
    const stats = strategyOrSpec.stats || extraMeta.stats || null, baseSpec = raw.dnaSpec || raw;
    const baseRuleId = baseSpec.baseRuleId || raw.ruleId, riskPid = baseSpec.riskPid || raw.riskPid || 'SURF_MEGA_RUNNER';
    if (!baseRuleId) return null;
    const gateIds = Array.isArray(baseSpec.gateIds) ? [...baseSpec.gateIds] : [];
    const canonicalId = `SAVED__${baseRuleId}__${gateIds.length ? gateIds.join('_') : 'BASE'}__${riskPid}`;
    const defaultName = raw.name ? (/^[⭐🧬]/.test(raw.name) ? raw.name : `⭐ ${raw.name}`) : `⭐ Estratégia ${baseRuleId}`;
    return {
      id: baseSpec.id && String(baseSpec.id).startsWith('SAVED__') ? baseSpec.id : canonicalId,
      name: extraMeta.customName || baseSpec.name || defaultName, baseRuleId, gateIds, riskPid,
      originSymbol: (extraMeta.symbol || baseSpec.originSymbol) ? normSym(extraMeta.symbol || baseSpec.originSymbol) : '',
      originTf: extraMeta.tf || baseSpec.originTf || '15m',
      winRate: stats?.winRate ?? baseSpec.winRate ?? null, netReturnPct: stats?.netReturnPct ?? baseSpec.netReturnPct ?? null,
      oosNetPct: stats?.oosNetPct ?? baseSpec.oosNetPct ?? null, isSavedDna: true, savedAt: Date.now()
    };
  }

  function loadSavedDnaSpecs(storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    const saved = safeLsJson(storageKey, []);
    return Array.isArray(saved) ? saved.filter((s) => s && s.baseRuleId && s.riskPid) : [];
  }

  function saveStrategyToVault(strategyOrSpec, extraMeta = {}, storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    const spec = extractStrategySpec(strategyOrSpec, extraMeta);
    if (!spec) return { ok: false, spec: null, list: loadSavedDnaSpecs(storageKey) };
    const sigKey = `${spec.baseRuleId}|${(spec.gateIds || []).join(',')}|${spec.riskPid}`;
    const filtered = loadSavedDnaSpecs(storageKey).filter((x) => x.id !== spec.id && `${x.baseRuleId}|${(x.gateIds || []).join(',')}|${x.riskPid}` !== sigKey);
    filtered.unshift(spec);
    const trimmed = filtered.slice(0, 20);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(storageKey, JSON.stringify(trimmed)); } catch (_) {}
    dispatchBrowserEvent('eq:vault-updated', { saved: spec, list: trimmed });
    return { ok: true, spec, list: trimmed };
  }

  function saveDnaSpecToStorage(dnaSpec, storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    return saveStrategyToVault(dnaSpec, {}, storageKey).list;
  }

  function getGlobalPanelStrategy(masterKey = DEFAULT_CONFIG.panelMasterKey) {
    const raw = safeLsJson(masterKey);
    return (raw && raw.baseRuleId && raw.riskPid) ? raw : null;
  }

  function clearGlobalPanelStrategy(masterKey = DEFAULT_CONFIG.panelMasterKey) {
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(masterKey); } catch (_) {}
    dispatchBrowserEvent('eq:panel-master-changed', null);
    return true;
  }

  function deleteStrategyFromVault(specId, storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    const list = loadSavedDnaSpecs(storageKey).filter((x) => x.id !== specId);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(storageKey, JSON.stringify(list)); } catch (_) {}
    const master = getGlobalPanelStrategy();
    if (master && master.id === specId) clearGlobalPanelStrategy();
    dispatchBrowserEvent('eq:vault-updated', { deletedId: specId, list });
    return list;
  }

  function setGlobalPanelStrategy(strategyOrSpecOrId, extraMeta = {}, masterKey = DEFAULT_CONFIG.panelMasterKey) {
    const spec = typeof strategyOrSpecOrId === 'string'
      ? (loadSavedDnaSpecs().find((x) => x.id === strategyOrSpecOrId) || null)
      : saveStrategyToVault(strategyOrSpecOrId, extraMeta).spec;
    if (!spec) return null;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(masterKey, JSON.stringify(spec)); } catch (_) {}
    dispatchBrowserEvent('eq:panel-master-changed', spec);
    return spec;
  }

  function exportVaultJson() {
    return JSON.stringify({ version: '4.0', exportedAt: new Date().toISOString(), panelMaster: getGlobalPanelStrategy(), strategies: loadSavedDnaSpecs() }, null, 2);
  }

  function importVaultJson(rawText) {
    try {
      const parsed = typeof rawText === 'string' ? JSON.parse(rawText.trim()) : rawText;
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.strategies) ? parsed.strategies : []);
      let imported = 0;
      for (let i = arr.length - 1; i >= 0; i--) if (saveStrategyToVault(arr[i]).ok) imported++;
      if (parsed?.panelMaster?.baseRuleId) setGlobalPanelStrategy(parsed.panelMaster);
      return { ok: imported > 0, count: imported, list: loadSavedDnaSpecs() };
    } catch (_) { return { ok: false, count: 0, list: loadSavedDnaSpecs() }; }
  }

  function buildStrategyFromDnaSpec(spec, rulesMap, riskMap) {
    if (!spec) return null;
    const baseRule = rulesMap.get(spec.baseRuleId), rp = riskMap.get(spec.riskPid);
    if (!baseRule || !rp) return null;
    const gates = (spec.gateIds || []).map((gid) => GATE_MAP.get(gid)).filter(Boolean);
    const id = spec.id || `SAVED__${baseRule.id}__${gates.length ? gates.map((g) => g.id).join('_') : 'BASE'}__${rp.pid}`;
    return {
      id, ruleId: baseRule.id, riskPid: rp.pid, surfMode: rp.mode,
      isRefined: gates.length > 0, isSavedDna: Boolean(spec.isSavedDna),
      dnaSpec: {
        id, name: spec.name || `⭐ ${baseRule.name}`, baseRuleId: baseRule.id, gateIds: gates.map((g) => g.id),
        riskPid: rp.pid, originSymbol: spec.originSymbol || '', originTf: spec.originTf || '',
        winRate: spec.winRate ?? null, netReturnPct: spec.netReturnPct ?? null, oosNetPct: spec.oosNetPct ?? null, isSavedDna: Boolean(spec.isSavedDna)
      },
      name: spec.name || `⭐ ${baseRule.name}`, riskLabel: rp.label, stopLabel: rp.stopLabel, rrLabel: rp.rrLabel,
      isLongOnly: baseRule.isLongOnly, tags: [...baseRule.tags, ...gates.map((g) => g.label)],
      check: (f) => {
        const side = baseRule.check(f);
        if (!side) return null;
        for (let i = 0; i < gates.length; i++) if (!gates[i].test(f, side)) return null;
        return side;
      },
      calcLevels: (f, side, liveLiq, customCfg) => mapPostEntryWaveLevels(f, side, liveLiq, customCfg)
    };
  }

  /* =========================================================================
   * 7. SIMULADOR DIRECIONAL UNIFICADO (LONG & SHORT SIMÉTRICOS + ROE% 10X)
   * ========================================================================= */
  

  /* =========================================================================
   * 8. OTIMIZADOR VARIADO POR MOEDA, REFINADOR DNA & LOTE DETERMINÍSTICO
   * ========================================================================= */
  function getCandidateStrategies(mode = 'IGNITION_LONG', symbol = 'BTCUSDT', savedDnaSpecs = null) {
    const catalog = getBaseRulesCatalog(symbol);
    const baseRules = mode === 'IGNITION_LONG' ? catalog.longRules : catalog.all;
    const riskProfiles = getRiskProfilesCatalog(), combos = [];

    for (const r of baseRules) {
      for (const rp of riskProfiles) {
        combos.push({
          id: `${r.id}__${rp.pid}`, ruleId: r.id, riskPid: rp.pid, surfMode: rp.mode,
          isRefined: false, name: r.name, riskLabel: rp.label, stopLabel: rp.stopLabel,
          rrLabel: rp.rrLabel, isLongOnly: r.isLongOnly, tags: r.tags, check: r.check,
          calcLevels: (f, side, liveLiq, customCfg) => mapPostEntryWaveLevels(f, side, liveLiq, customCfg)
        });
      }
    }

    const dnaList = Array.isArray(savedDnaSpecs) ? [...savedDnaSpecs] : loadSavedDnaSpecs();
    const panelMaster = getGlobalPanelStrategy();
    if (panelMaster && !dnaList.some((x) => x.id === panelMaster.id)) dnaList.unshift(panelMaster);

    if (dnaList.length) {
      const rulesMap = new Map(catalog.all.map((r) => [r.id, r]));
      const riskMap = new Map(riskProfiles.map((r) => [r.pid, r]));
      const seen = new Set(combos.map((c) => c.id));
      for (const spec of dnaList) {
        const built = buildStrategyFromDnaSpec({ ...spec, isSavedDna: true }, rulesMap, riskMap);
        if (built && !seen.has(built.id) && (mode !== 'IGNITION_LONG' || built.isLongOnly || (panelMaster && built.id === panelMaster.id))) {
          seen.add(built.id); combos.push(built);
        }
      }
    }
    return combos;
  }

  function evaluateLiveStatus(stratResult, features, ctx = {}) {
    const f = features[features.length - 1];
    if (!f || !stratResult) return null;

    const symbol = normSym(ctx.symbol || f.symbol);
    const feedMeta = features.dataFeedMeta || resolveCoinExternalFeeds(symbol, ctx), mtf = feedMeta.mtf || {};
    const p1 = Math.min(25, f.p1L + ((mtf.oiTrend4h ?? 0) > 0 ? 3 : 0));
    const p2 = Math.min(25, f.p2L + ((mtf.lsrTrend5m ?? 0) < 0 ? 3 : 0));
    const p3 = Math.min(25, f.p3L + ((mtf.tps1m ?? 0) > 15 || f.tlFlipBull ? 3 : 0));
    const p4 = Math.min(25, f.p4L + (mtf.mtfBullAligned ? 4 : ((mtf.expBtc1h ?? 0) > 0 ? 2 : 0)));
    const scoreLong = Math.min(100, p1 + p2 + p3 + p4);

    const directSide = stratResult.strategy.check(f);
    const preferredSide = directSide || ((ctx.mode || 'IGNITION_LONG') === 'IGNITION_LONG' ? 'LONG' : (scoreLong >= f.ignitionScoreShort ? 'LONG' : 'SHORT'));
    const mapped = stratResult.strategy.calcLevels(f, preferredSide, { walls: ctx.walls || [], eqhEql: ctx.eqhEql || null }, ctx.config);

    const planObj = {
      ...mapped, side: preferredSide, decisionBoxHigh: f.decisionBoxHigh, decisionBoxLow: f.decisionBoxLow,
      coilBars: f.coilDurationBars,
      stopLabel: mapped.stopMode && mapped.stopMode !== 'STRUCTURAL' ? mapped.stopTag : stratResult.strategy.stopLabel,
      rrLabel: `${mapped.maxLabel} (${(Math.abs(mapped.target - mapped.entry) / Math.max(1e-9, mapped.risk)).toFixed(1)}R)`
    };

    let decisionPhase = 'SEM_COMPRESSAO', decisionLabel = 'Sem Região de Decisão';
    if (f.rangeReleaseUp && directSide === 'LONG') { decisionPhase = 'RELEASE_LONG'; decisionLabel = `💥 SAINDO DA DECISÃO ▲ (R${Math.max(3, f.preMaxRangeLvl)} • ${f.coilDurationBars}v)`; }
    else if (f.rangeReleaseDown && directSide === 'SHORT') { decisionPhase = 'RELEASE_SHORT'; decisionLabel = `🩸 PERDENDO DECISÃO ▼ (R${Math.max(3, f.preMaxRangeLvl)} • ${f.coilDurationBars}v)`; }
    else if (f.inDecisionZone) { decisionPhase = 'IN_DECISION_BOX'; decisionLabel = `📦 EM REGIÃO DE DECISÃO (R${Math.max(3, f.rangeLvl || f.preMaxRangeLvl)} • ${f.coilDurationBars}v)`; }
    else if (f.coiledFuel) { decisionPhase = 'TESTING_BORDER'; decisionLabel = `🎯 Testando Borda R${Math.max(3, f.preMaxRangeLvl)} (${f.coilDurationBars}v)`; }

    const reasons = [];
    if (feedMeta.hasEassets || feedMeta.hasTimeline) {
      const src = [];
      if (feedMeta.hasEassets) src.push(mtf.fromCloud ? '☁️ Nuvem Live 15s' : `eAssets (${feedMeta.eassetsBars || 1}v)`);
      if (feedMeta.hasTimeline) src.push(`Timeline (${feedMeta.timelineMinutes || 0}m)`);
      const accel = Number.isFinite(mtf.easTpsAccelRatio) ? ` · TPS 1m: ${mtf.tps1m}/s (${mtf.easTpsAccelRatio}x vs 30m)` : '';
      reasons.push(`📡 Dados ${symbol}: ${src.join(' + ')}${accel}`);
    }
    if (decisionPhase === 'RELEASE_LONG' || decisionPhase === 'RELEASE_SHORT') reasons.push(`📦➔🚀 Rompeu Região de Decisão ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)})`);
    else if (decisionPhase === 'IN_DECISION_BOX') reasons.push(`📦 Acumulando na Caixa ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)}) — Aguardar Saída!`);
    if (f.boxSweepReclaimUp) reasons.push('🧲 Agulhada de Limpeza + Reclaim na Base da Caixa!');
    if (f.wyckoffReaccumSweepLps) reasons.push('🔄 Reload LPS: Voltou p/ limpar liquidez curta + Nova Liquidez Acima!');
    if (f.liquidityVacuumTop) reasons.push('🕳️ VÁCUO DE LIQUIDEZ ACIMA (UTAD): Suba o Stop — risco de retorno p/ limpar embaixo!');
    if (f.flowPersistenceBull) reasons.push('🔥 Persistência Compradora (CVD 3v)');
    if (f.tlFlipBull) reasons.push('⚡ Virada 1m Confirmada no Timeline');
    if (mtf.mtfBullAligned) reasons.push('🌐 eAssets Multi-TF Alinhado (5m➔4h)');
    if (f.coiledFuel) reasons.push(`🔥 Range R${Math.max(3, f.preMaxRangeLvl)} (${f.coilDurationBars}v acumuladas)`);
    if (f.oiGreenBull || (mtf.oiTrend4h ?? 0) > 0) reasons.push('🟢 OI Entrando / Trend Verde');
    if (f.lsrGreenBull || (mtf.lsrTrend5m ?? 0) < 0) reasons.push('🟢 LSR Caindo / Trend Verde');
    if (f.cvdBullConfirmed) reasons.push(`💥 CVD Comprador (+${f.cvdImb4Pct.toFixed(1)}%)`);
    if (f.hftIgnited) reasons.push(`⚡ TPS ${f.tpsJumpRatio.toFixed(1)}x (Lvl ${f.trdLvl})`);
    if (f.heldHigherLowVsBtc) reasons.push('🛡️ Fundo Ascendente vs BTC');
    else if (f.exp > 0 && (symbol === 'BTCUSDT' || f.expBtc > 0)) reasons.push('💪 Forte vs BTC & USD');
    if (f.negativeFundingSqueeze) reasons.push('🧲 Funding Negativo (Squeeze)');
    if (!f.fundingSafeBull) reasons.push('⛔ Veto: Funding Comprado Extremo');
    if (!f.noBullRejectWick) reasons.push('⚠️ Pavio Superior de Absorção');

    return {
      isRefined: Boolean(stratResult.strategy.isRefined), strategyName: stratResult.strategy.name, scoreLong,
      decisionZone: {
        phase: decisionPhase, label: decisionLabel, inBox: Boolean(f.inDecisionZone),
        releaseUp: Boolean(f.rangeReleaseUp), releaseDown: Boolean(f.rangeReleaseDown),
        coilBars: f.coilDurationBars, maxRangeLvl: Math.max(f.rangeLvl || 0, f.preMaxRangeLvl || 0),
        boxHigh: f.decisionBoxHigh, boxLow: f.decisionBoxLow, widthPct: Number((f.decisionBoxWidthPct || 0).toFixed(2))
      },
      isAPlus: Boolean(directSide && scoreLong >= 74 && (f.rangeReleaseUp || f.tlFlipBull || mtf.mtfBullAligned) && f.cvdBullConfirmed),
      dataFeed: { hasEassets: Boolean(feedMeta.hasEassets), eassetsBars: feedMeta.eassetsBars || 0, hasTimeline: Boolean(feedMeta.hasTimeline), timelineMinutes: feedMeta.timelineMinutes || 0 },
      pillars: { p1, p2, p3, p4 },
      recommendedStepStop: f.liquidityVacuumTop ? (f.low - f.atr * 0.12) : ((f.postSweepAnchorLow || f.low4 || f.low) - f.atr * 0.16),
      liquidityVacuumTop: Boolean(f.liquidityVacuumTop), wyckoffReloadLps: Boolean(f.wyckoffReaccumSweepLps),
      directTrigger: Boolean(directSide), livePlan: directSide ? planObj : null, tacticalPlan: !directSide ? planObj : null, reasons
    };
  }

  function refineStrategyDna(currentRes, features, symbol = 'BTCUSDT', customCfg = {}) {
    if (!currentRes || !features || features.length < 35) return { ok: false, reason: 'Dados insuficientes para refinar.' };
    const winsList = currentRes.signals.filter((s) => s.outcome === 'WIN');
    const lossList = currentRes.signals.filter((s) => s.outcome === 'LOSS');
    if (!lossList.length) return { ok: false, reason: 'Estratégia já está com 0 stops nesta janela!' };

    const topGates = ATOMIC_GATES.map((g) => {
      const winKeep = winsList.length ? winsList.filter((s) => g.test(s.featureSnap, s.side)).length / winsList.length : 0;
      const lossCut = lossList.filter((s) => !g.test(s.featureSnap, s.side)).length / lossList.length;
      return { id: g.id, edge: lossCut * 1.25 - (1 - winKeep), winKeep, lossCut };
    }).filter((x) => x.winKeep >= 0.45 && x.lossCut >= 0.20).sort((a, b) => b.edge - a.edge).slice(0, 4).map((x) => x.id);

    const catalog = getBaseRulesCatalog(symbol), rulesMap = new Map(catalog.all.map((r) => [r.id, r]));
    const riskList = getRiskProfilesCatalog(), riskMap = new Map(riskList.map((r) => [r.pid, r]));
    const combos = [];
    for (let i = 0; i < topGates.length; i++) {
      combos.push([topGates[i]]);
      for (let j = i + 1; j < topGates.length; j++) combos.push([topGates[i], topGates[j]]);
    }

    let bestRefined = null;
    for (const gateIds of combos) {
      for (const rp of riskList) {
        const strat = buildStrategyFromDnaSpec({
          id: `REF_${currentRes.strategy.ruleId}_${gateIds.join('_')}_${rp.pid}`,
          name: `🧬 Refinada (${gateIds.length} Filtros + ${rp.stopLabel})`,
          baseRuleId: currentRes.strategy.ruleId, gateIds, riskPid: rp.pid
        }, rulesMap, riskMap);
        if (!strat) continue;
        const sim = simulateStrategy(strat, features, customCfg);
        if (sim.stats.totalExec >= 2 && (!bestRefined || sim.stats.rankScore > bestRefined.stats.rankScore)) bestRefined = sim;
      }
    }
    if (!bestRefined) return { ok: false, reason: 'Nenhum filtro adicional superou o retorno atual.' };

    return {
      ok: true, refined: bestRefined,
      report: {
        beforeWins: currentRes.stats.wins, beforeLosses: currentRes.stats.losses,
        beforeWinRate: currentRes.stats.winRate, beforeNet: currentRes.stats.netReturnPct,
        afterWins: bestRefined.stats.wins, afterLosses: bestRefined.stats.losses,
        afterWinRate: bestRefined.stats.winRate, afterNet: bestRefined.stats.netReturnPct,
        addedTags: (bestRefined.strategy.dnaSpec?.gateIds || []).map((id) => GATE_MAP.get(id)?.label).filter(Boolean)
      }
    };
  }

  function runFullOptimization(ctx = {}) {
    const features = Array.isArray(ctx.features) && ctx.features.length ? ctx.features : buildFeatureMatrix(ctx);
    if (features.length < 35) return { ok: false, reason: 'Velas insuficientes (mínimo 35).', strategies: [], features: [] };

    const mode = ctx.mode || 'IGNITION_LONG', symbol = normSym(ctx.symbol || features[0].symbol);
    const evaluated = getCandidateStrategies(mode, symbol, ctx.savedDnaSpecs)
      .map((st) => simulateStrategy(st, features, ctx.config))
      .sort((a, b) => b.stats.rankScore - a.stats.rankScore);

    let best = evaluated[0];
    if (ctx.autoRefinePerCoin !== false && !ctx.forceStrategyId && !ctx.forcePanelMaster && best && best.stats.losses >= 2) {
      const quickRef = refineStrategyDna(best, features, symbol, ctx.config);
      if (quickRef?.ok && quickRef.refined && quickRef.refined.stats.totalExec >= 3 &&
          quickRef.refined.stats.winRate > best.stats.winRate &&
          quickRef.refined.stats.oosNetPct >= best.stats.oosNetPct &&
          quickRef.refined.stats.rankScore > best.stats.rankScore) {
        evaluated.unshift(quickRef.refined);
        best = quickRef.refined;
      }
    }

    const panelMaster = getGlobalPanelStrategy();
    let panelMasterActive = false;
    if (ctx.forceStrategyId) {
      const forced = evaluated.find((e) => e.id === ctx.forceStrategyId || e.strategy?.dnaSpec?.id === ctx.forceStrategyId);
      if (forced) best = forced;
    } else if ((ctx.forcePanelMaster === true || ctx.usePanelMaster === true) && panelMaster) {
      const match = evaluated.find((e) =>
        e.id === panelMaster.id || e.strategy?.dnaSpec?.id === panelMaster.id ||
        (e.strategy?.ruleId === panelMaster.baseRuleId && e.strategy?.riskPid === panelMaster.riskPid && (!panelMaster.gateIds || !panelMaster.gateIds.length)));
      if (match) { best = match; panelMasterActive = true; }
    }

    const liveStatus = evaluateLiveStatus(best, features, ctx);
    if (liveStatus && panelMasterActive) { liveStatus.panelMasterActive = true; liveStatus.panelMasterName = panelMaster.name; }
    return { ok: true, symbol, tf: ctx.tf || '15m', features, strategies: evaluated, best, panelMasterActive, panelMaster, liveStatus };
  }

  function calculateDeterministicOrder(plan, symbol, tf = '15m', capital = DEFAULT_CONFIG.defaultCapital) {
    if (!plan || !plan.entry || !plan.stop) return null;
    const costFrac = DEFAULT_CONFIG.totalCostPct / 100;
    const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * costFrac;
    const levCap = Math.max(DEFAULT_CONFIG.maxLeverageCap, Number(plan.leverage) || 1);
    const qty = Math.min((capital * DEFAULT_CONFIG.riskPerTradeFrac) / Math.max(1e-9, unitRisk), (capital * levCap) / plan.entry);
    const qtyFmt = plan.entry >= 100 ? qty.toFixed(3) : plan.entry >= 1 ? qty.toFixed(2) : qty.toFixed(0);

    const payload = {
      symbol: normSym(symbol), tf, side: plan.side,
      entry: Number(fmtPrice(plan.entry)), stop: Number(fmtPrice(plan.stop)),
      liq1: Number(fmtPrice(plan.liq1)), liq2: Number(fmtPrice(plan.liq2)), target: Number(fmtPrice(plan.target)),
      leverage: Number(plan.leverage) || 1, stopMode: plan.stopMode || 'STRUCTURAL', beTriggerPct: Number(plan.beTriggerPct ?? 0),
      qty: Number(qtyFmt), ts: Date.now()
    };
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(DEFAULT_CONFIG.pendingOrderKey, JSON.stringify(payload)); } catch (_) {}

    const text = [
      `🚀 PLANO IGNIÇÃO & SURF — ${payload.symbol} (${String(tf).toUpperCase()} • ${payload.leverage}x)`,
      `Direção: ${plan.side} | Stop: ${plan.stopLabel || payload.stopMode} | Lote (0.5% risco): ${qtyFmt}`,
      `Entrada Início da Onda: $${fmtPrice(plan.entry)}`,
      `Stop: $${fmtPrice(plan.stop)}`,
      `Liq 1 / 0 a 0 (BE): $${fmtPrice(plan.liq1)} (${plan.liq1Label})`,
      `Liq 2 (Pool/Parede): $${fmtPrice(plan.liq2)} (${plan.liq2Label})`,
      `Surf Máximo: $${fmtPrice(plan.target)} (${plan.maxLabel})`
    ].join('\n');
    return { payload, text, qtyFmt };
  }

  function exportSignalsCsv(symbol, tf, stratResult) {
    if (!stratResult || !Array.isArray(stratResult.signals)) return '';
    const header = 'Ativo,TF,Amostra,Data_Entrada,Lado,Setup,Entrada,Stop,Liq1_BE,Liq2,Alvo_Surf,Resultado,Retorno_Liq_Pct';
    const rows = stratResult.signals.map((s) => [
      normSym(symbol), tf, s.inOutSample || 'IS', new Date(s.time * 1000).toISOString(), s.side, s.setupTag,
      fmtPrice(s.entry), fmtPrice(s.stop), fmtPrice(s.liq1), fmtPrice(s.liq2), fmtPrice(s.target), s.outcome, s.resultPct
    ].join(','));
    return [header, ...rows].join('\n');
  }

  // Auto-carregamento seguro dos módulos complementares (Nuvem 15s + Obsidian HUD + ML Real + Supabase)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const ensureModules = () => {
      try {
        setTimeout(() => {
          const loadOnce = (globalName, src) => {
            if (window[globalName] || document.querySelector(`script[data-eq-boot="${globalName}"]`)) return;
            const sc = document.createElement('script');
            sc.src = src; sc.async = true; sc.setAttribute('data-eq-boot', globalName);
            (document.head || document.documentElement).appendChild(sc);
          };
          loadOnce('EncryptosCloudSync', './js/core/cloud-sync.js?v=2.7.4');
          loadOnce('EncryptosRealML', './js/ml/ml-brain-bridge.js?v=2.1.1');
          loadOnce('EncryptosSupabaseTrainer', './js/supabase-wyckoff-trainer.js?v=1.0.1');
        }, 300);
      } catch (_) {}
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureModules);
    else ensureModules();
  }

  return {
    VERSION: '4.0.1',
    DEFAULT_CONFIG,
    ATOMIC_GATES,
    parseTimelineRawText,
    resolveCoinExternalFeeds,
    buildFeatureMatrix,
    getBaseRulesCatalog,
    getRiskProfilesCatalog,
    mapPostEntryWaveLevels,
    simulateStrategy,
    getCandidateStrategies,
    runFullOptimization,
    evaluateLiveStatus,
    refineStrategyDna,
    extractStrategySpec,
    loadSavedDnaSpecs,
    saveDnaSpecToStorage,
    saveStrategyToVault,
    deleteStrategyFromVault,
    getGlobalPanelStrategy,
    setGlobalPanelStrategy,
    clearGlobalPanelStrategy,
    exportVaultJson,
    importVaultJson,
    calculateDeterministicOrder,
    exportSignalsCsv
  };
});
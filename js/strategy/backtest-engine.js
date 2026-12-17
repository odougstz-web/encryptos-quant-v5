/**
 * PARTE 5/5 DO MOTOR — ORQUESTRADOR CENTRAL, LIQUIDEZ 1.25R, FILTRO BTC & LOTE DETERMINÍSTICO
 * Arquivo Oficial: js/strategy/backtest-engine.js
 * Global / Node:   window.EncryptosBacktestEngine (v5.0.0 Modular)
 *
 * Conecta de forma enxuta as 4 partes anteriores (market-feeds, feature-matrix, surf-exit e wyckoff-catalog):
 *  1. Despacha todas as etapas via api.* para que ML Real 16D, Roteador Contextual, Cofre Neural e Testes
 *     atuem de verdade na otimização (corrigindo o bypass silencioso da v4.0.1);
 *  2. Audita ao vivo Regime Mestre BTC (4h R4/R5 vs Flush 5m), Corredor Livre de Liquidez >= 1.25R pós-0,15%,
 *     Alerta de Spoofing no Book, Veto Anti-Taxa no 1m e os 6 Pilares Nativos;
 *  3. Protege liveStatus contra dupla soma de score do ML Real e expõe mlDecision + realMl sincronizados;
 *  4. Bloqueia falsos campeões de 1 único trade (OOS = 0%), gerencia o Cofre Global / Estratégia Mestre,
 *     calcula o lote determinístico Q = (C * R%) / (|E - S| + E * 0,15%) e corrige o caminho do Supabase.
 */
(function (root, factory) {
  'use strict';
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(
    root,
    isNode ? require('../market/indicators.js') : root.EncryptosIndicators,
    isNode ? require('./surf-exit.js') : root.EncryptosSurfExit,
    isNode ? require('./wyckoff-catalog.js') : root.EncryptosWyckoffCatalog,
    isNode ? require('../market/market-feeds.js') : root.EncryptosMarketFeeds,
    isNode ? require('../market/feature-matrix.js') : root.EncryptosFeatureMatrix,
    isNode ? require('./adaptive-leverage-risk.js') : root.EncryptosAdaptiveRisk,
    isNode ? require('./institutional-trap-engine.js') : root.EncryptosTrapEngine
  );
  if (isNode) module.exports = api;
  root.EncryptosBacktestEngine = api;
  if (typeof window !== 'undefined') window.EncryptosBacktestEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (
  root,
  indicators,
  createSurfExit,
  createWyckoffCatalog,
  createMarketFeeds,
  createFeatureMatrix,
  adaptiveRisk,
  trapEngine
) {
  'use strict';

  /* =========================================================================
   * 1. CONFIGURAÇÕES PADRÃO DO MOTOR & CUSTOS REAIS DE FUTUROS (0,15%)
   * ========================================================================= */
  const DEFAULT_CONFIG = Object.freeze({
    roundtripFeePct: 0.10,      // 0,10% (Taker entrada + saída Binance USD-M)
    slippagePct: 0.05,          // 0,05% buffer de slippage
    totalCostPct: 0.15,         // 0,15% descontado em toda simulação e lote
    oosSplitRatio: 0.70,        // 70% In-Sample (Treino) / 30% Out-of-Sample (Teste Cego)
    maxHoldBars: 180,           // Horizonte amplo para surfar ondas de +40% a +100%
    cooldownBars: 3,            // Velas mínimas de espera após encerrar trade
    maxCrowdedFunding: 0.00045, // Veto Long se Funding >= +0,045%
    defaultCapital: 10000,      // Banca base p/ cálculo determinístico
    riskPerTradeFrac: 0.005,    // 0,5% de risco por operação
    maxLeverageCap: 3.0,        // Teto nocional padrão (escalonado se leverage > 3)
    leverage: 1,                // Alavancagem isolada simulada (1x a 20x)
    stopMode: 'STRUCTURAL',     // 'STRUCTURAL' | 'MARGIN_100' | 'FIXED_PCT'
    stopFixedPct: 5.0,          // % de stop fixo quando stopMode === 'FIXED_PCT'
    beTriggerPct: 0,            // legado: o preset fractal usa a escada ROE abaixo
    surfLadderEnabled: true,     // FRACTAL_MTF_LIQ: BE 35% ROE, parciais 25% em 75/150 e 50% surf
    surfBeTriggerRoePct: 35,
    surfPartial1RoePct: 75,
    surfPartial2RoePct: 150,
    surfPartialPct: 25,
    surfKillzoneExhaustionCount: 2,
    surfMaxHoldHours: 72,
    surfMegaRoePct: 350,
    dnaStorageKey: 'eq_tv_saved_dna_v1',
    panelMasterKey: 'eq_active_panel_strategy_v1',
    pendingOrderKey: 'eq5_pending_4d_order'
  });

  const LIQ_STORE_KEY = 'eq7_terminal_liquidity_store_v1';
  const TF_MAP = { '1m': '1m', '3m': '5m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1D', '1D': '1D' };
  const TF_SEC = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1D': 86400 };

  /* =========================================================================
   * 2. UTILITÁRIOS PUROS & CONEXÃO DAS 4 PARTES MODULARES
   * ========================================================================= */
  function normSym(raw) {
    let s = String(raw || '').toUpperCase().trim()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (s && !/(USDT|USDC|BUSD|FDUSD)$/.test(s)) s += 'USDT';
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

  const { calcEmaValues, calcRsiValues, calcAtrValues } = indicators;
  const { mapPostEntryWaveLevels, simulateStrategy } = createSurfExit({ DEFAULT_CONFIG, fmtUsd });
  const { ATOMIC_GATES, GATE_MAP, getBaseRulesCatalog, getRiskProfilesCatalog } = createWyckoffCatalog({ normSym });
  const {
    readEassetsScalar,
    readEassetsSeries,
    parseTimelineRawText,
    resolveCoinExternalFeeds,
    aggregateTimelineWindow
  } = createMarketFeeds({ TF_MAP, normSym, safeLsJson });

  const buildFeatureMatrix = createFeatureMatrix({
    DEFAULT_CONFIG,
    TF_SEC,
    calcEmaValues,
    calcRsiValues,
    calcAtrValues,
    normSym,
    readEassetsScalar,
    readEassetsSeries,
    resolveCoinExternalFeeds,
    aggregateTimelineWindow
  });

  /* =========================================================================
   * 3. FILTRO MESTRE BTC (4H R4/R5 VS FLUSH 5M) & LIQUIDEZ GRANULAR (>= 1.25R)
   * ========================================================================= */
  function evaluateMasterBtcRegime(ctx = {}, btcEas = null) {
    const cloudBtc = btcEas ||
      root?.EncryptosCloudSync?.getCoinSnapshot?.('BTCUSDT') ||
      root?.__ENCRYPTOS_CLOUD_LATEST__?.coins?.BTCUSDT ||
      ctx.eassetsMap?.BTCUSDT ||
      null;

    const r4h = readEassetsScalar(cloudBtc, 'range_level:4h', null) || 0;
    const oi4h = readEassetsScalar(cloudBtc, 'oi_trend:4h', null) || 0;
    const lsr4h = readEassetsScalar(cloudBtc, 'lsr_trend:4h', null) || 0;
    const oi5m = readEassetsScalar(cloudBtc, 'oi_trend:5m', null) || 0;
    const exp5m = readEassetsScalar(cloudBtc, 'exp:5m', null) ?? readEassetsScalar(cloudBtc, 'exp:1m', null) ?? 0;
    const ema1m = readEassetsScalar(cloudBtc, 'ema_trend:1m', null) || 0;
    const trdLvl = Math.max(
      readEassetsScalar(cloudBtc, 'trades_level:1m', null) || 0,
      readEassetsScalar(cloudBtc, 'trades_level:5m', null) || 0
    );

    let candleRet4Pct = 0;
    const btcC = Array.isArray(ctx.btcCandles) ? ctx.btcCandles : [];
    if (btcC.length >= 5) {
      const nowC = btcC[btcC.length - 1].close;
      const prevC = btcC[btcC.length - 5].close;
      candleRet4Pct = ((nowC - prevC) / Math.max(1e-9, prevC)) * 100;
    }

    const macro4hAccum = r4h >= 4 && oi4h > 1.5 && lsr4h < -2.0;
    const intradayFlush = candleRet4Pct <= -0.80 || ((trdLvl >= 2 || ema1m <= -4) && exp5m < -1.5 && oi5m < -1.2);

    let regime = 'NEUTRAL';
    let label = '🔵 BTC Neutro / Equilíbrio';
    if (macro4hAccum && intradayFlush) {
      regime = 'POST_FLUSH_4H_ACCUM';
      label = `🟠 BTC Acumulação 4h (R${r4h}) + Flush 5m (Priorizar Alts Fortes)`;
    } else if (intradayFlush) {
      regime = 'INTRADAY_5M_FLUSH';
      label = '⚠️ BTC em Flush Intraday 5m/1m (Exigir Desacoplamento)';
    } else if (macro4hAccum) {
      regime = 'MACRO_4H_ACCUM';
      label = `🟢 BTC Causa Institucional 4h (R${r4h} + OI↑ + LSR↓)`;
    } else if (exp5m > 0.5 || candleRet4Pct > 0.35) {
      regime = 'BULL_FLOW';
      label = '🟢 BTC Fluxo Comprador Favorável';
    }

    return { regime, label, macro4hAccum, intradayFlush, candleRet4Pct };
  }

  function auditGranularLiquidity(symbol, side, entry, risk, ctx = {}) {
    const sym = normSym(symbol);
    let pack = (root?.__EQ93_COINGLASS_PACK__ && normSym(root.__EQ93_COINGLASS_PACK__.symbol) === sym)
      ? root.__EQ93_COINGLASS_PACK__
      : null;

    if (!pack) {
      const store = safeLsJson(LIQ_STORE_KEY, {});
      if (store && store[sym]) pack = store[sym];
    }

    const walls = Array.isArray(ctx.walls) && ctx.walls.length
      ? ctx.walls
      : (Array.isArray(pack?.walls) ? pack.walls : []);

    const cancelled1h = Number(pack?.summary?.cancelled1h || 0);
    const placed1h = Number(pack?.summary?.placed1h || 0);
    const spoofingWarning = Boolean(pack?.spoofingWarning || (cancelled1h >= 6 && cancelled1h > Math.max(1, placed1h) * 1.35));

    if (!walls.length || !Number.isFinite(entry) || !Number.isFinite(risk) || risk <= 0) {
      return { corridorFree: true, corridorR: 3.5, blockingWall: null, spoofingWarning, magnetSide: 'EQUILIBRIO' };
    }

    let askUsdTotal = 0, bidUsdTotal = 0;
    const maxWallUsd = Math.max(...walls.map((w) => Number(w?.usd) || 0), 1);
    const heavyThreshold = Math.max(25000, maxWallUsd * 0.38);
    const opposing = [];

    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const u = Number(w?.usd) || 0;
      if (!w || u <= 0 || !Number.isFinite(w.price)) continue;
      const dist = Math.abs(w.price - entry) / entry;
      if (dist <= 0.35) {
        if (w.price > entry) askUsdTotal += u / (1 + dist * 15);
        else bidUsdTotal += u / (1 + dist * 15);
      }
      if (u >= heavyThreshold) {
        if (side === 'LONG' && w.side === 'ASK' && w.price > entry * 1.0004) opposing.push(w);
        else if (side === 'SHORT' && w.side === 'BID' && w.price < entry * 0.9996) opposing.push(w);
      }
    }

    opposing.sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));
    const nearestHeavy = opposing[0] || null;
    const unitCost = entry * (DEFAULT_CONFIG.totalCostPct / 100);
    const corridorR = nearestHeavy
      ? Number((Math.max(0, Math.abs(nearestHeavy.price - entry) - unitCost) / (risk + unitCost)).toFixed(2))
      : 4.0;
    const magnetSide = askUsdTotal > bidUsdTotal * 1.25 ? 'ACIMA' : (bidUsdTotal > askUsdTotal * 1.25 ? 'ABAIXO' : 'EQUILIBRIO');

    return {
      corridorFree: corridorR >= 1.25,
      corridorR,
      blockingWall: corridorR < 1.25 ? nearestHeavy : null,
      spoofingWarning,
      magnetSide
    };
  }

  /* =========================================================================
   * 4. COFRE GLOBAL DE ESTRATÉGIAS & ESTRATÉGIA MESTRE DO PAINEL
   * ========================================================================= */
  function dispatchBrowserEvent(name, detail) {
    try {
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent(name, { detail }));
      }
    } catch (_) {}
  }

  function extractStrategySpec(strategyOrSpec, extraMeta = {}) {
    if (!strategyOrSpec) return null;
    const raw = strategyOrSpec.strategy ? strategyOrSpec.strategy : strategyOrSpec;
    const stats = strategyOrSpec.stats || extraMeta.stats || null;
    const baseSpec = raw.dnaSpec || raw;
    const baseRuleId = baseSpec.baseRuleId || raw.ruleId;
    const riskPid = baseSpec.riskPid || raw.riskPid || 'SURF_FRACTAL_MTF_LIQ';
    if (!baseRuleId) return null;
    const gateIds = Array.isArray(baseSpec.gateIds) ? [...baseSpec.gateIds] : [];
    const canonicalId = `SAVED__${baseRuleId}__${gateIds.length ? gateIds.join('_') : 'BASE'}__${riskPid}`;
    const defaultName = raw.name ? (/^[⭐🧬]/.test(raw.name) ? raw.name : `⭐ ${raw.name}`) : `⭐ Estratégia ${baseRuleId}`;
    return {
      id: baseSpec.id && String(baseSpec.id).startsWith('SAVED__') ? baseSpec.id : canonicalId,
      name: extraMeta.customName || baseSpec.name || defaultName,
      baseRuleId,
      gateIds,
      riskPid,
      originSymbol: (extraMeta.symbol || baseSpec.originSymbol) ? normSym(extraMeta.symbol || baseSpec.originSymbol) : '',
      originTf: extraMeta.tf || baseSpec.originTf || '15m',
      winRate: stats?.winRate ?? baseSpec.winRate ?? null,
      netReturnPct: stats?.netReturnPct ?? baseSpec.netReturnPct ?? null,
      oosNetPct: stats?.oosNetPct ?? baseSpec.oosNetPct ?? null,
      isSavedDna: true,
      savedAt: Date.now()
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
    return JSON.stringify({
      version: '5.0',
      exportedAt: new Date().toISOString(),
      panelMaster: getGlobalPanelStrategy(),
      strategies: loadSavedDnaSpecs()
    }, null, 2);
  }

  function importVaultJson(rawText) {
    try {
      const parsed = typeof rawText === 'string' ? JSON.parse(rawText.trim()) : rawText;
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.strategies) ? parsed.strategies : []);
      let imported = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (saveStrategyToVault(arr[i]).ok) imported++;
      }
      if (parsed?.panelMaster?.baseRuleId) setGlobalPanelStrategy(parsed.panelMaster);
      return { ok: imported > 0, count: imported, list: loadSavedDnaSpecs() };
    } catch (_) {
      return { ok: false, count: 0, list: loadSavedDnaSpecs() };
    }
  }

  function buildStrategyFromDnaSpec(spec, rulesMap, riskMap) {
    if (!spec) return null;
    const baseRule = rulesMap.get(spec.baseRuleId);
    const rp = riskMap.get(spec.riskPid) || riskMap.get('SURF_FRACTAL_MTF_LIQ');
    if (!baseRule || !rp) return null;
    const gates = (spec.gateIds || []).map((gid) => GATE_MAP.get(gid)).filter(Boolean);
    const id = spec.id || `SAVED__${baseRule.id}__${gates.length ? gates.map((g) => g.id).join('_') : 'BASE'}__${rp.pid}`;
    return {
      id,
      ruleId: baseRule.id,
      riskPid: rp.pid,
      surfMode: rp.mode,
      isRefined: gates.length > 0,
      isSavedDna: Boolean(spec.isSavedDna),
      dnaSpec: {
        id,
        name: spec.name || `⭐ ${baseRule.name}`,
        baseRuleId: baseRule.id,
        gateIds: gates.map((g) => g.id),
        riskPid: rp.pid,
        originSymbol: spec.originSymbol || '',
        originTf: spec.originTf || '',
        winRate: spec.winRate ?? null,
        netReturnPct: spec.netReturnPct ?? null,
        oosNetPct: spec.oosNetPct ?? null,
        isSavedDna: Boolean(spec.isSavedDna)
      },
      name: spec.name || `⭐ ${baseRule.name}`,
      riskLabel: rp.label,
      stopLabel: rp.stopLabel,
      rrLabel: rp.rrLabel,
      isLongOnly: baseRule.isLongOnly,
      tags: [...(baseRule.tags || []), ...gates.map((g) => g.label)],
      check: (f) => {
        const side = baseRule.check(f);
        if (!side) return null;
        for (let i = 0; i < gates.length; i++) {
          if (!gates[i].test(f, side)) return null;
        }
        return side;
      },
      calcLevels: (f, side, liveLiq, customCfg) => api.mapPostEntryWaveLevels(f, side, liveLiq, customCfg)
    };
  }

  /* =========================================================================
   * 5. OTIMIZADOR DINÂMICO VIA api.* & AVALIADOR AO VIVO ANTI-DUPLICIDADE ML
   * ========================================================================= */
  function getCandidateStrategies(mode = 'IGNITION_LONG', symbol = 'BTCUSDT', savedDnaSpecs = null) {
    const catalog = api.getBaseRulesCatalog(symbol);
    const rawRules = mode === 'IGNITION_LONG' ? (catalog.longRules || []) : (catalog.all || []);
    const seenRuleIds = new Set();
    const baseRules = [];
    for (const r of rawRules) {
      if (r && r.id && !seenRuleIds.has(r.id)) {
        seenRuleIds.add(r.id);
        baseRules.push(r);
      }
    }

    const riskProfiles = api.getRiskProfilesCatalog();
    const combos = [];

    for (const r of baseRules) {
      for (const rp of riskProfiles) {
        combos.push({
          id: `${r.id}__${rp.pid}`,
          ruleId: r.id,
          riskPid: rp.pid,
          surfMode: rp.mode,
          isRefined: false,
          name: r.name,
          riskLabel: rp.label,
          stopLabel: rp.stopLabel,
          rrLabel: rp.rrLabel,
          isLongOnly: r.isLongOnly,
          tags: r.tags || [],
          check: r.check,
          calcLevels: (f, side, liveLiq, customCfg) => api.mapPostEntryWaveLevels(f, side, liveLiq, customCfg)
        });
      }
    }

    const dnaList = Array.isArray(savedDnaSpecs) ? [...savedDnaSpecs] : loadSavedDnaSpecs();
    const panelMaster = getGlobalPanelStrategy();
    if (panelMaster && !dnaList.some((x) => x.id === panelMaster.id)) dnaList.unshift(panelMaster);

    if (dnaList.length) {
      const allList = catalog.all && catalog.all.length ? catalog.all : baseRules;
      const rulesMap = new Map(allList.map((r) => [r.id, r]));
      const riskMap = new Map(riskProfiles.map((r) => [r.pid, r]));
      const seen = new Set(combos.map((c) => c.id));
      for (const spec of dnaList) {
        const built = buildStrategyFromDnaSpec({ ...spec, isSavedDna: true }, rulesMap, riskMap);
        if (built && !seen.has(built.id) && (mode !== 'IGNITION_LONG' || built.isLongOnly || (panelMaster && built.id === panelMaster.id))) {
          seen.add(built.id);
          combos.push(built);
        }
      }
    }
    return combos;
  }

  // Escudo que sincroniza realMl -> mlDecision e impede soma duplicada quando ml-brain-bridge envelopa 2 métodos
  function attachIdempotentMlShield(lvObj, initialReasons) {
    let _realMl = null;
    let _reasons = Array.isArray(initialReasons) ? initialReasons : [];
    let _inDupPass = false;
    let _lockedAfterFirst = null;

    Object.defineProperties(lvObj, {
      realMl: {
        enumerable: true,
        configurable: true,
        get() { return _realMl; },
        set(pred) {
          if (_realMl !== null && pred && typeof pred === 'object') {
            _inDupPass = true;
            _lockedAfterFirst = {
              scoreLong: lvObj.scoreLong,
              reasons: [..._reasons]
            };
          }
          _realMl = pred;
          if (pred && typeof pred === 'object' && pred.action) {
            lvObj.mlDecision = pred.action === 'BOOST_A_PLUS' ? 'BOOST_MEGA' : pred.action;
          }
        }
      },
      reasons: {
        enumerable: true,
        configurable: true,
        get() { return _reasons; },
        set(arr) {
          if (_inDupPass && _lockedAfterFirst) {
            lvObj.scoreLong = _lockedAfterFirst.scoreLong;
            _reasons = [..._lockedAfterFirst.reasons];
            _inDupPass = false;
            return;
          }
          _reasons = Array.isArray(arr) ? arr : [];
        }
      }
    });
    return lvObj;
  }

  function evaluateLiveStatus(stratResult, features, ctx = {}) {
    const f = features[features.length - 1];
    if (!f || !stratResult) return null;

    const symbol = normSym(ctx.symbol || f.symbol);
    const tf = String(ctx.tf || features.dataFeedMeta?.tf || '15m').toLowerCase();
    const feedMeta = features.dataFeedMeta || resolveCoinExternalFeeds(symbol, ctx);
    const mtf = feedMeta.mtf || {};
    const btcMaster = evaluateMasterBtcRegime(ctx, feedMeta.btcEas);

    const p1 = Math.min(25, (f.p1L || 0) + ((mtf.oiTrend4h ?? 0) > 0 ? 3 : 0));
    const p2 = Math.min(25, (f.p2L || 0) + ((mtf.lsrTrend5m ?? 0) < 0 ? 3 : 0));
    const p3 = Math.min(25, (f.p3L || 0) + ((mtf.tps1m ?? 0) > 15 || f.tlFlipBull ? 3 : 0));
    const p4 = Math.min(25, (f.p4L || 0) + (mtf.mtfBullAligned ? 4 : ((mtf.expBtc1h ?? 0) > 0 ? 2 : 0)));
    const scoreLong = Math.min(100, p1 + p2 + p3 + p4);

    let directSide = stratResult.strategy.check(f);
    const preferredSide = directSide || ((ctx.mode || 'IGNITION_LONG') === 'IGNITION_LONG' ? 'LONG' : (scoreLong >= (f.ignitionScoreShort || 0) ? 'LONG' : 'SHORT'));
    const liveLiq = { walls: ctx.walls || [], eqhEql: ctx.eqhEql || null };
    const mapped = stratResult.strategy.calcLevels(f, preferredSide, liveLiq, ctx.config);

    const planObj = {
      ...mapped,
      side: preferredSide,
      decisionBoxHigh: f.decisionBoxHigh,
      decisionBoxLow: f.decisionBoxLow,
      coilBars: f.coilDurationBars,
      stopLabel: mapped.stopMode && mapped.stopMode !== 'STRUCTURAL' ? mapped.stopTag : stratResult.strategy.stopLabel,
      rrLabel: `${mapped.maxLabel} (${(Math.abs(mapped.target - mapped.entry) / Math.max(1e-9, mapped.risk)).toFixed(1)}R)`
    };

    const liqAudit = auditGranularLiquidity(symbol, preferredSide, planObj.entry, planObj.risk || Math.abs(planObj.entry - planObj.stop), ctx);
    let feeNoiseVeto1m = false, avgAtr1mPct = 0;
    if (tf === '1m') {
      const slice = features.slice(-60);
      avgAtr1mPct = slice.reduce((s, x) => s + ((x.atr / Math.max(1e-9, x.close)) * 100), 0) / Math.max(1, slice.length);
      if (avgAtr1mPct < 0.38) feeNoiseVeto1m = true;
    }

    const btcFlushBlock = symbol !== 'BTCUSDT' && preferredSide === 'LONG' && btcMaster.intradayFlush &&
      !(f.heldHigherLowVsBtc || (f.expBtc || 0) >= 1.8 || (mtf.expBtc5m ?? 0) >= 1.8);

    if (!liqAudit.corridorFree || feeNoiseVeto1m || btcFlushBlock) {
      directSide = null;
    }

    let decisionPhase = 'SEM_COMPRESSAO', decisionLabel = 'Sem Região de Decisão';
    if (f.rangeReleaseUp && directSide === 'LONG') {
      decisionPhase = 'RELEASE_LONG';
      decisionLabel = `💥 SAINDO DA DECISÃO ▲ (R${Math.max(3, f.preMaxRangeLvl || 3)} • ${f.coilDurationBars}v)`;
    } else if (f.rangeReleaseDown && directSide === 'SHORT') {
      decisionPhase = 'RELEASE_SHORT';
      decisionLabel = `🩸 PERDENDO DECISÃO ▼ (R${Math.max(3, f.preMaxRangeLvl || 3)} • ${f.coilDurationBars}v)`;
    } else if (f.inDeadMidBox) {
      decisionPhase = 'IN_DECISION_BOX';
      decisionLabel = `📦 MEIO DA CAIXA R${Math.max(3, f.macroRangeLvl || f.rangeLvl || 3)} (Aguardar Borda/Saída)`;
    } else if (f.inDecisionZone) {
      decisionPhase = 'IN_DECISION_BOX';
      decisionLabel = `📦 EM REGIÃO DE DECISÃO (R${Math.max(3, f.rangeLvl || f.preMaxRangeLvl || 3)} • ${f.coilDurationBars}v)`;
    } else if (f.coiledFuel) {
      decisionPhase = 'TESTING_BORDER';
      decisionLabel = `🎯 Testando Borda R${Math.max(3, f.preMaxRangeLvl || 3)} (${f.coilDurationBars}v)`;
    }

    const sixPillarsCount = preferredSide === 'LONG' ? (f.pillars6CountLong ?? 0) : (f.pillars6CountShort ?? 0);
    const reasons = [];
    reasons.push(`${btcMaster.label} · 🏛️ Pilares: ${sixPillarsCount}/6${f.shortCoveringOnly ? ' (⚠️ Alta só por Short Covering)' : ''}`);

    if (feedMeta.hasEassets || feedMeta.hasTimeline) {
      const src = [];
      if (feedMeta.hasEassets) {
        const stgMap = { 1: '📦Mola', 2: '🧬Sessions Esfriou', 3: '🎯Raiz', 4: '🚀Esticada' };
        const stgTxt = mtf.stage ? ` · ${stgMap[mtf.stage] || ''}` : '';
        src.push((mtf.fromCloud ? '☁️ eAssets 500+ Live' : `eAssets (${feedMeta.eassetsBars || 1}v)`) + stgTxt);
      }
      if (feedMeta.hasTimeline) src.push(`Timeline (${feedMeta.timelineMinutes || 0}m)`);
      const accel = Number.isFinite(mtf.easTpsAccelRatio) ? ` · TPS 1m: ${mtf.tps1m ?? f.tpsNow}/s (${mtf.easTpsAccelRatio}x)` : '';
      reasons.push(`📡 Dados ${symbol}: ${src.join(' + ')}${accel}`);
    }

    if (!liqAudit.corridorFree) reasons.push(`🧱 VETO PAREDE < 1.25R: Parede oposta a ${liqAudit.corridorR}R ($${fmtPrice(liqAudit.blockingWall?.price)})`);
    if (liqAudit.spoofingWarning) reasons.push('🚨 ALERTA SPOOFING: Cancelamento elevado de paredes grandes no book!');
    if (feeNoiseVeto1m) reasons.push(`⚠️ VETO TAXA 1M: ATR médio (${avgAtr1mPct.toFixed(2)}%) curto p/ custo de 0,15% — prefira 5m/15m!`);
    if (btcFlushBlock) reasons.push(`⛔ TRAVA BTC: Flush intraday (${btcMaster.candleRet4Pct.toFixed(2)}%) sem desacoplamento suficiente!`);

    if (decisionPhase === 'RELEASE_LONG' || decisionPhase === 'RELEASE_SHORT') reasons.push(`📦➔🚀 Rompeu Região de Decisão ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)})`);
    else if (f.inDeadMidBox) reasons.push(`📦 Meio morto da caixa ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)}) — aguardar extremidade!`);
    else if (decisionPhase === 'IN_DECISION_BOX') reasons.push(`📦 Acumulando na Caixa ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)}) — Aguardar Saída!`);

    if (f.boxSweepReclaimUp || f.wyckoffSpringBull) reasons.push('🧲 Spring / Agulhada de Limpeza + Reclaim na Base!');
    if (f.wyckoffReaccumSweepLps) reasons.push('🔄 Reload LPS: Voltou p/ limpar liquidez curta + Estrutura HTF Viva!');
    if (f.liquidityVacuumTop) reasons.push('🕳️ VÁCUO DE LIQUIDEZ ACIMA (UTAD): Suba o Stop — risco de retorno p/ limpar embaixo!');
    if (f.flowPersistenceBull) reasons.push('🔥 Persistência Compradora (CVD 3v)');
    if (f.tlFlipBull) reasons.push('⚡ Virada 1m Confirmada no Timeline');
    if (mtf.mtfBullAligned) reasons.push('🌐 eAssets Multi-TF Alinhado (5m➔4h)');
    if (f.newMoneyOiBull ?? f.oiGreenBull) reasons.push('🟢 OI Novo Entrando / Trend Verde');
    if (f.strictLsrDrop) reasons.push('🟢 LSR Caindo (Combustível Squeeze)');
    else if (f.lsrSafeMinutoZero) reasons.push('⚡ Largada Minuto Zero (OI+TPS+BTC ativos c/ LSR limpo)');
    if (f.cvdBullConfirmed) reasons.push(`💥 CVD Comprador (+${(f.cvdImb4Pct || 0).toFixed(1)}%)`);
    if (f.hftIgnited) reasons.push(`⚡ TPS ${(f.tpsJumpRatio || 1).toFixed(1)}x (Lvl ${f.trdLvl || 0})`);
    if (f.heldHigherLowVsBtc) reasons.push('🛡️ Fundo Ascendente vs BTC');
    else if (f.exp > 0 && (symbol === 'BTCUSDT' || f.expBtc > 0)) reasons.push('💪 Forte vs BTC & USD');
    if (f.negativeFundingSqueeze) reasons.push('🧲 Funding Negativo (Squeeze)');
    if (!f.fundingSafeBull) reasons.push('⛔ Veto: Funding Comprado Extremo');
    if (!f.noBullRejectWick) reasons.push('⚠️ Pavio Superior de Absorção');

    const lvResult = {
      isRefined: Boolean(stratResult.strategy.isRefined),
      strategyName: stratResult.strategy.name,
      side: preferredSide,
      scoreLong,
      sixPillarsCount,
      btcMasterRegime: btcMaster,
      liquidityAudit: liqAudit,
      feeNoiseVeto1m,
      decisionZone: {
        phase: decisionPhase,
        label: decisionLabel,
        inBox: Boolean(f.inDecisionZone),
        inDeadMidBox: Boolean(f.inDeadMidBox),
        releaseUp: Boolean(f.rangeReleaseUp),
        releaseDown: Boolean(f.rangeReleaseDown),
        coilBars: f.coilDurationBars,
        maxRangeLvl: Math.max(f.macroRangeLvl || 0, f.rangeLvl || 0, f.preMaxRangeLvl || 0),
        boxHigh: f.decisionBoxHigh,
        boxLow: f.decisionBoxLow,
        widthPct: Number((f.decisionBoxWidthPct || 0).toFixed(2))
      },
      isAPlus: Boolean(directSide && scoreLong >= 74 && sixPillarsCount >= 5 && f.cvdBullConfirmed),
      dataFeed: {
        hasEassets: Boolean(feedMeta.hasEassets),
        eassetsBars: feedMeta.eassetsBars || 0,
        hasTimeline: Boolean(feedMeta.hasTimeline),
        timelineMinutes: feedMeta.timelineMinutes || 0,
        stage: mtf.stage || 0
      },
      pillars: { p1, p2, p3, p4 },
      recommendedStepStop: f.liquidityVacuumTop
        ? (f.low - f.atr * 0.12)
        : (Math.max(f.postSweepAnchorLow || 0, f.htfSwingLow || 0) || f.low4 || f.low) - f.atr * 0.18,
      liquidityVacuumTop: Boolean(f.liquidityVacuumTop),
      wyckoffReloadLps: Boolean(f.wyckoffReaccumSweepLps),
      directTrigger: Boolean(directSide),
      livePlan: directSide ? planObj : null,
      tacticalPlan: !directSide ? planObj : null
    };

    return attachIdempotentMlShield(lvResult, reasons);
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

    const catalog = api.getBaseRulesCatalog(symbol);
    const rulesMap = new Map((catalog.all || []).map((r) => [r.id, r]));
    const riskList = api.getRiskProfilesCatalog();
    const riskMap = new Map(riskList.map((r) => [r.pid, r]));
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
          baseRuleId: currentRes.strategy.ruleId,
          gateIds,
          riskPid: rp.pid
        }, rulesMap, riskMap);
        if (!strat) continue;
        const sim = api.simulateStrategy(strat, features, customCfg);
        if (sim.stats.totalExec >= 3 && sim.stats.oosNetPct >= 0 && (!bestRefined || sim.stats.rankScore > bestRefined.stats.rankScore)) {
          bestRefined = sim;
        }
      }
    }
    if (!bestRefined) return { ok: false, reason: 'Nenhum filtro adicional superou a validação fora da amostra (OOS).' };

    return {
      ok: true,
      refined: bestRefined,
      report: {
        beforeWins: currentRes.stats.wins,
        beforeLosses: currentRes.stats.losses,
        beforeWinRate: currentRes.stats.winRate,
        beforeNet: currentRes.stats.netReturnPct,
        afterWins: bestRefined.stats.wins,
        afterLosses: bestRefined.stats.losses,
        afterWinRate: bestRefined.stats.winRate,
        afterNet: bestRefined.stats.netReturnPct,
        addedTags: (bestRefined.strategy.dnaSpec?.gateIds || []).map((id) => GATE_MAP.get(id)?.label).filter(Boolean)
      }
    };
  }

  function runFullOptimization(ctx = {}) {
    const features = Array.isArray(ctx.features) && ctx.features.length ? ctx.features : api.buildFeatureMatrix(ctx);
    if (features.length < 35) {
      return { ok: false, reason: 'Velas insuficientes (mínimo 35).', strategies: [], features: [] };
    }

    const mode = ctx.mode || 'IGNITION_LONG';
    const symbol = normSym(ctx.symbol || features[0].symbol);
    const liveLiq = { walls: ctx.walls || [], eqhEql: ctx.eqhEql || null };

    const evaluated = api.getCandidateStrategies(mode, symbol, ctx.savedDnaSpecs)
      .map((st) => api.simulateStrategy(st, features, ctx.config, liveLiq))
      .sort((a, b) => b.stats.rankScore - a.stats.rankScore);

    let best = evaluated[0];

    // Garante que uma estratégia validada (>=2 trades c/ OOS > 0%) vença qualquer acerto único de sorte
    if (!ctx.forceStrategyId && !ctx.forcePanelMaster && evaluated.length > 1 && best && best.stats.totalExec <= 1) {
      const proven = evaluated.find((s) => s.stats.totalExec >= 2 && s.stats.oosNetPct > 0 && s.stats.winRate >= 60);
      if (proven) best = proven;
    }

    if (ctx.autoRefinePerCoin !== false && !ctx.forceStrategyId && !ctx.forcePanelMaster && best && best.stats.losses >= 2) {
      const quickRef = api.refineStrategyDna(best, features, symbol, ctx.config);
      if (quickRef?.ok && quickRef.refined && quickRef.refined.stats.totalExec >= 3 &&
          quickRef.refined.stats.winRate > best.stats.winRate &&
          quickRef.refined.stats.oosNetPct >= best.stats.oosNetPct &&
          quickRef.refined.stats.rankScore > best.stats.rankScore) {
        evaluated.unshift(quickRef.refined);
        best = quickRef.refined;
      }
    }

    const panelMaster = api.getGlobalPanelStrategy();
    let panelMasterActive = false;
    if (ctx.forceStrategyId) {
      const forced = evaluated.find((e) => e.id === ctx.forceStrategyId || e.strategy?.dnaSpec?.id === ctx.forceStrategyId);
      if (forced) best = forced;
    } else if ((ctx.forcePanelMaster === true || ctx.usePanelMaster === true) && panelMaster) {
      const match = evaluated.find((e) =>
        e.id === panelMaster.id ||
        e.strategy?.dnaSpec?.id === panelMaster.id ||
        (e.strategy?.ruleId === panelMaster.baseRuleId && e.strategy?.riskPid === panelMaster.riskPid && (!panelMaster.gateIds || !panelMaster.gateIds.length))
      );
      if (match) { best = match; panelMasterActive = true; }
    }

    const liveStatus = api.evaluateLiveStatus(best, features, ctx);
    if (liveStatus && panelMasterActive) {
      liveStatus.panelMasterActive = true;
      liveStatus.panelMasterName = panelMaster.name;
    }

    return {
      ok: true,
      symbol,
      tf: ctx.tf || '15m',
      features,
      strategies: evaluated,
      best,
      panelMasterActive,
      panelMaster,
      liveStatus
    };
  }

  /* =========================================================================
   * 6. LOTE DETERMINÍSTICO Q = (C * R%) / (|E - S| + E * 0,15%) & EXPORT CSV
   * ========================================================================= */
  function calculateDeterministicOrder(plan, symbol, tf = '15m', capital = DEFAULT_CONFIG.defaultCapital) {
    if (!plan || !plan.entry || !plan.stop) return null;
    const costFrac = DEFAULT_CONFIG.totalCostPct / 100;
    const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * costFrac;
    const levCap = Math.max(DEFAULT_CONFIG.maxLeverageCap, Number(plan.leverage) || 1);
    const qty = Math.min((capital * DEFAULT_CONFIG.riskPerTradeFrac) / Math.max(1e-9, unitRisk), (capital * levCap) / plan.entry);
    const qtyFmt = plan.entry >= 100 ? qty.toFixed(3) : plan.entry >= 1 ? qty.toFixed(2) : qty.toFixed(0);

    const payload = {
      symbol: normSym(symbol),
      tf,
      side: plan.side,
      entry: Number(fmtPrice(plan.entry)),
      stop: Number(fmtPrice(plan.stop)),
      liq1: Number(fmtPrice(plan.liq1)),
      liq2: Number(fmtPrice(plan.liq2)),
      target: Number(fmtPrice(plan.target)),
      leverage: Number(plan.leverage) || 1,
      stopMode: plan.stopMode || 'STRUCTURAL',
      beTriggerPct: Number(plan.beTriggerPct ?? 0),
      qty: Number(qtyFmt),
      ts: Date.now()
    };
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(DEFAULT_CONFIG.pendingOrderKey, JSON.stringify(payload)); } catch (_) {}

    const text = [
      `🚀 PLANO IGNIÇÃO & SURF FRACTAL — ${payload.symbol} (${String(tf).toUpperCase()} • ${payload.leverage}x)`,
      `Direção: ${plan.side} | Stop: ${plan.stopLabel || payload.stopMode} | Lote (0.5% risco pós-0.15%): ${qtyFmt}`,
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

  const api = {
    VERSION: '5.0.0',
    __sixPillarsV4Hooked: true, // Evita duplicação: os 6 Pilares, BTC Mestre e Liquidez 1.25R já são nativos na v5.0.0
    DEFAULT_CONFIG,
    ATOMIC_GATES,
    evaluateMasterBtcRegime,
    auditGranularLiquidity,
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

  // Auto-carregamento seguro dos módulos de nuvem e ML (com caminho real do Supabase sem 404!)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const ensureModules = () => {
      try {
        setTimeout(() => {
          const loadOnce = (globalName, src) => {
            const base = src.split('/').pop().split('?')[0];
            if (window[globalName] || document.querySelector(`script[data-eq-boot="${globalName}"], script[src*="${base}"]`)) return;
            const sc = document.createElement('script');
            sc.src = src;
            sc.async = true;
            sc.setAttribute('data-eq-boot', globalName);
            sc.onerror = () => {};
            (document.head || document.documentElement).appendChild(sc);
          };
          loadOnce('EncryptosCloudSync', './js/core/cloud-sync.js?v=2.9.1');
          loadOnce('EncryptosRealML', './js/ml/ml-brain-bridge.js?v=2.2.0');
          loadOnce('EncryptosSupabaseTrainer', './js/ml/supabase-wyckoff-trainer.js?v=5.0.1');
        }, 260);
      } catch (_) {}
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureModules);
    else ensureModules();
  }

  if (adaptiveRisk && typeof adaptiveRisk.hookIntoEngine === 'function') {
    adaptiveRisk.hookIntoEngine(api);
  }
  if (trapEngine && typeof trapEngine.hookIntoEngine === 'function') {
    trapEngine.hookIntoEngine(api);
  }

  return api;
});

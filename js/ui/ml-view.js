/**
 * ENCRYPTOS CHART PRO — INSPETOR FORENSE DO BOT VELA A VELA, MOEDA A MOEDA & ML LAB
 * Arquivo Oficial: js/ui/ml-view.js (v5.2.0)
 * Global / Parts:  window.EncryptosParts.mlView & window.EncryptosCandleBotInspector
 * Padrão Zero-Build IIFE • 100% Safari iOS Safe • Stealth Carbono + Escala Semântica 5 Níveis
 *
 * O que entrega na aba "🧬 ML" (Inspecionar Candle) sem alterar o chart.html:
 *  1. Autópsia Causal por Vela (Zero Look-Ahead): ao tocar em qualquer candle do gráfico (ou navegar
 *     com ◀ Anterior / Próxima ▶), reconstrói exatamente os 12 Agentes do Bot Telegram v4.3 + Guardião
 *     do Paper Bot Local até aquela vela e lista em destaque POR QUE NÃO ENTROU (valor real vs exigido).
 *  2. Scanner "Entrada por Entrada" na Moeda Atual: encontra automaticamente no gráfico todas as velas
 *     que explodiram logo depois (MFE / ROE 10x) mas foram vetadas ("Subiram s/ Entrar") e todas as
 *     entradas aprovadas, centralizando o gráfico na vela com 1 toque e plotando Entrada/Stop/0x0/Surf.
 *  3. Seletor "Moeda por Moeda" Live da Nuvem: lê /encryptos_v5/desk_live_radar, telegram_cloud_config,
 *     telegram_cloud_state e standardized_latest para mostrar o veredito real do robô 24/7 por ativo.
 *  4. Preservação 100% do Dataset & Treinador ML (.CSV / .JSON / Auto-Minerar / Treinar SGD).
 */
(function (root) {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const INSPECTOR_PREF_KEY = 'eq5_candle_bot_inspector_pref_v1';
  const DEFAULT_FIREBASE_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const ROUNDTRIP_COST_PCT = 0.15;

  const NO_SURF_MAJORS = new Set([
    'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
    'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
  ]);

  const LEGACY_NON_ALPHA_BASES = new Set([
    'BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA', 'DOGE', 'TRX', 'AVAX', 'LINK',
    'DOT', 'MATIC', 'POL', 'LTC', 'BCH', 'SHIB', 'UNI', 'ATOM', 'XLM', 'ETC',
    'FIL', 'HBAR', 'ICP', 'APT', 'ARB', 'OP', 'NEAR', 'VET', 'MKR', 'AAVE',
    'GRT', 'ALGO', 'SAND', 'MANA', 'AXS', 'EOS', 'THETA', 'XTZ', 'EGLD', 'FLOW',
    'CHZ', 'CRV', 'SNX', 'COMP', 'ZEC', 'DASH', 'NEO', 'IOTA', 'KAVA', 'RUNE',
    'INJ', 'SUI', 'SEI', 'TIA', 'FET', 'RNDR', 'RENDER', 'WLD', 'PEPE', 'BONK',
    'FLOKI', 'WIF', 'ORDI', 'STX', 'IMX', 'GALA', 'LDO', 'DYDX', 'GMX', 'PENDLE',
    'ENA', 'JUP', 'PYTH', 'JTO', 'STRK', 'ZK', 'TON', 'NOT', 'JASMY', 'ENS'
  ]);

  const DEFAULT_BOT_CFG = Object.freeze({
    botActive: true,
    paused: false,
    onlyAltsRoot: true,
    onlyBinanceAlpha: false,
    sideMode: 'BOTH',
    engineTf: '15m',
    minScoreLong: 66,
    minScoreShort: 72,
    minOiTrend: 0.35,
    minPhase: 'F3',
    requireLtbBreak: false,
    requireMedian20: true,
    minTakerRatio: 1.06,
    maxDistEma29Pct: 4.2,
    maxStopPct: 3.2,
    minStopPct: 0.8,
    leverage: 10,
    partialTakePct: 25,
    partialTriggerRoePct: 20,
    beTriggerRoePct: 12,
    requireOosPositive: true,
    minBacktestTrades: 2,
    mlEnabled: true,
    mlMinProb: 45,
    minCorridorRR: 1.25,
    cooldownMin: 45
  });

  root.EncryptosParts = root.EncryptosParts || {};

  root.EncryptosParts.mlView = function (__eqDeps) {
    const inspectorState = {
      alwaysClickInspect: true,
      entryFilter: 'MISSED_AND_APPROVED', // 'MISSED_AND_APPROVED' | 'MISSED_ONLY' | 'APPROVED_ONLY'
      wsTab: 'BOT_AUDIT',                 // 'BOT_AUDIT' | 'ML_DATASET'
      showAllAgents: true,
      showCoinDrawer: false,
      cloudLoading: false,
      cloudLastTs: 0,
      cloudRadar: null,
      cloudCfg: null,
      cloudBotState: null,
      cloudStdCoins: null,
      cloudAlphaPkg: null,
      cachedOptKey: '',
      cachedOptRes: null,
      cachedFeatsKey: '',
      cachedFeats: null,
      cachedScanKey: '',
      cachedScanRows: [],
      listenersBound: false
    };

    try {
      const savedPref = (0, __eqDeps.safeLsGet)(INSPECTOR_PREF_KEY, null);
      if (savedPref && typeof savedPref === 'object') {
        if (typeof savedPref.alwaysClickInspect === 'boolean') inspectorState.alwaysClickInspect = savedPref.alwaysClickInspect;
        if (typeof savedPref.showAllAgents === 'boolean') inspectorState.showAllAgents = savedPref.showAllAgents;
        if (savedPref.entryFilter) inspectorState.entryFilter = String(savedPref.entryFilter);
      }
    } catch (_) {}

    function saveInspectorPrefs() {
      try {
        (0, __eqDeps.safeLsSet)(INSPECTOR_PREF_KEY, {
          alwaysClickInspect: inspectorState.alwaysClickInspect,
          showAllAgents: inspectorState.showAllAgents,
          entryFilter: inspectorState.entryFilter
        });
      } catch (_) {}
    }

    function esc(v) {
      if (typeof __eqDeps.escapeHtml === 'function') return (0, __eqDeps.escapeHtml)(String(v ?? ''));
      return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function clamp(v, lo, hi) {
      const n = Number(v);
      if (!Number.isFinite(n)) return lo;
      return n < lo ? lo : (n > hi ? hi : n);
    }

    function numScalar(v, fb = null) {
      if (Array.isArray(v)) {
        if (!v.length) return fb;
        const last = v[v.length - 1];
        const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
        return Number.isFinite(n) ? n : fb;
      }
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : fb;
    }

    function fmtDtShort(tsSec) {
      if (!Number.isFinite(tsSec) || tsSec <= 0) return '--';
      try {
        return new Date(tsSec * 1000).toLocaleString('pt-BR', {
          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
        });
      } catch (_) {
        return '--';
      }
    }

    function cleanBaseToken(sym) {
      return String(sym || '').toUpperCase()
        .replace(/(USDT|USDC|BUSD|FDUSD)$/, '')
        .replace(/^(1000000|100000|10000|1000|100)/, '');
    }

    function getFirebaseConn() {
      let dbUrl = DEFAULT_FIREBASE_URL;
      let authSecret = '';
      try {
        const cfg = root.EncryptosCloudSync?.getConfig?.() || JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (cfg && typeof cfg === 'object') {
          if (cfg.dbUrl) dbUrl = String(cfg.dbUrl).trim().replace(/\/+$/, '');
          if (cfg.authSecret) authSecret = String(cfg.authSecret).trim();
        }
      } catch (_) {}
      return { dbUrl: dbUrl || DEFAULT_FIREBASE_URL, authSecret };
    }

    async function fetchFirebaseNode(pathName) {
      const { dbUrl, authSecret } = getFirebaseConn();
      if (!dbUrl.startsWith('https://')) return null;
      const clean = String(pathName || '').replace(/^\/+/, '');
      const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 7500) : 0;
      try {
        const res = await fetch(`${dbUrl}/encryptos_v5/${clean}.json${authQ}`, {
          cache: 'no-store',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function syncCloudBotTelemetry(force = false) {
      if (inspectorState.cloudLoading) return;
      const ageMs = Date.now() - inspectorState.cloudLastTs;
      if (!force && inspectorState.cloudLastTs > 0 && ageMs < 20000) return;

      inspectorState.cloudLoading = true;
      try {
        const [radar, cfg, botState, stdLatest, alphaPkg] = await Promise.all([
          fetchFirebaseNode('desk_live_radar'),
          fetchFirebaseNode('telegram_cloud_config'),
          fetchFirebaseNode('telegram_cloud_state'),
          fetchFirebaseNode('standardized_latest'),
          inspectorState.cloudAlphaPkg ? Promise.resolve(inspectorState.cloudAlphaPkg) : fetchFirebaseNode('binance_alpha_registry')
        ]);
        if (radar && typeof radar === 'object') inspectorState.cloudRadar = radar;
        if (cfg && typeof cfg === 'object') inspectorState.cloudCfg = cfg;
        if (botState && typeof botState === 'object') inspectorState.cloudBotState = botState;
        if (alphaPkg && typeof alphaPkg === 'object') inspectorState.cloudAlphaPkg = alphaPkg;
        if (stdLatest && typeof stdLatest === 'object') {
          inspectorState.cloudStdCoins = stdLatest.coins || stdLatest.data || null;
        }
        inspectorState.cloudLastTs = Date.now();
        inspectorState.cachedScanKey = '';
      } catch (_) {} finally {
        inspectorState.cloudLoading = false;
      }
    }

    function getActiveBotConfig() {
      const raw = Object.assign(
        {},
        DEFAULT_BOT_CFG,
        inspectorState.cloudRadar?.activeConfig || {},
        inspectorState.cloudCfg || {}
      );
      const paused = typeof raw.paused === 'boolean'
        ? raw.paused
        : (typeof raw.botActive === 'boolean' ? !raw.botActive : false);
      return {
        ...DEFAULT_BOT_CFG,
        ...raw,
        paused,
        botActive: !paused,
        onlyBinanceAlpha: Boolean(raw.onlyBinanceAlpha),
        sideMode: ['LONG_ONLY', 'SHORT_ONLY', 'BOTH'].includes(String(raw.sideMode || '').toUpperCase())
          ? String(raw.sideMode).toUpperCase()
          : 'BOTH',
        minScoreLong: Number(raw.minScoreLong) || DEFAULT_BOT_CFG.minScoreLong,
        minScoreShort: Number(raw.minScoreShort) || DEFAULT_BOT_CFG.minScoreShort,
        minOiTrend: Number.isFinite(Number(raw.minOiTrend)) ? Number(raw.minOiTrend) : DEFAULT_BOT_CFG.minOiTrend,
        minTakerRatio: clamp(Number(raw.minTakerRatio) || DEFAULT_BOT_CFG.minTakerRatio, 1.0, 2.5),
        maxDistEma29Pct: clamp(Number(raw.maxDistEma29Pct) || DEFAULT_BOT_CFG.maxDistEma29Pct, 1.0, 14.0),
        maxStopPct: clamp(Number(raw.maxStopPct) || DEFAULT_BOT_CFG.maxStopPct, 0.8, 9.5),
        minStopPct: clamp(Number(raw.minStopPct) || DEFAULT_BOT_CFG.minStopPct, 0.4, 4.0),
        leverage: clamp(Number(raw.leverage) || DEFAULT_BOT_CFG.leverage, 1, 50),
        partialTakePct: clamp(Number(raw.partialTakePct) || DEFAULT_BOT_CFG.partialTakePct, 10, 50),
        partialTriggerRoePct: clamp(Number(raw.partialTriggerRoePct) || DEFAULT_BOT_CFG.partialTriggerRoePct, 5, 150),
        mlMinProb: clamp(Number(raw.mlMinProb) || DEFAULT_BOT_CFG.mlMinProb, 20, 85),
        minPhase: ['ANY', 'F2', 'F3', 'F4'].includes(String(raw.minPhase || '').toUpperCase())
          ? String(raw.minPhase).toUpperCase()
          : 'F3'
      };
    }

    function isLikelyBinanceAlpha(sym, coinEas) {
      const clean = String(sym || '').toUpperCase();
      if (!clean || NO_SURF_MAJORS.has(clean)) return { isAlpha: false, badge: '' };
      const base = cleanBaseToken(clean);
      if (LEGACY_NON_ALPHA_BASES.has(base)) return { isAlpha: false, badge: '' };

      const pkg = inspectorState.cloudAlphaPkg;
      if (pkg && typeof pkg === 'object') {
        const off = Array.isArray(pkg.officialBases) ? pkg.officialBases : Object.keys(pkg.officialBases || {});
        const perp = Array.isArray(pkg.perpOnlySyms) ? pkg.perpOnlySyms : Object.keys(pkg.perpOnlySyms || {});
        if (off.some((x) => String(x).toUpperCase() === base)) return { isAlpha: true, badge: '🟡 ALPHA' };
        if (perp.some((x) => String(x).toUpperCase() === clean)) return { isAlpha: true, badge: '🟡 ALPHA·PERP' };
      }

      const radarMatch = (inspectorState.cloudRadar?.scannedQueue || []).find((q) => q && q.symbol === clean);
      if (radarMatch && typeof radarMatch.isBinanceAlpha === 'boolean') {
        return { isAlpha: radarMatch.isBinanceAlpha, badge: radarMatch.alphaBadge || (radarMatch.isBinanceAlpha ? '🟡 ALPHA' : '') };
      }

      const oiUsd = numScalar(coinEas?.['oi:5m'] ?? coinEas?.oi, 0) || 0;
      if (__eqDeps.STATE.wsIsSpot === false && oiUsd > 0 && oiUsd <= 26e6) {
        return { isAlpha: true, badge: '🟡 ALPHA~' };
      }
      return { isAlpha: false, badge: '' };
    }

    function calcEmaUpTo(candles, period, endIdx) {
      if (!Array.isArray(candles) || !candles.length) return 0;
      const last = Math.min(candles.length - 1, Math.max(0, endIdx));
      const k = 2 / (period + 1);
      let ema = Number(candles[0].close) || 0;
      for (let i = 1; i <= last; i++) {
        const v = Number(candles[i].close);
        if (Number.isFinite(v)) ema = v * k + ema * (1 - k);
      }
      return ema;
    }

    function getCoinEasSnapshot(symbol) {
      const clean = (0, __eqDeps.normSym)(symbol);
      return (
        __eqDeps.STATE.eassetsMap?.[clean] ||
        inspectorState.cloudStdCoins?.[clean] ||
        root.EncryptosCloudSync?.getCoinSnapshot?.(clean) ||
        null
      );
    }

    function ensureFeatureMatrixCurrent() {
      const candles = __eqDeps.STATE.candles || [];
      if (!root.EncryptosBacktestEngine || candles.length < 35) return [];
      const sym = __eqDeps.STATE.symbol;
      const tf = __eqDeps.STATE.tf;
      const lastBar = candles[candles.length - 1];
      const eas = getCoinEasSnapshot(sym);
      const tl = __eqDeps.STATE.timelineMap?.[sym] || [];
      const key = `${sym}:${tf}:${candles.length}:${lastBar?.time}:${lastBar?.close}:${__eqDeps.STATE.oiPoints?.length || 0}:${__eqDeps.STATE.lsrPoints?.length || 0}:${tl.length}:${eas ? 1 : 0}`;
      if (inspectorState.cachedFeatsKey === key && Array.isArray(inspectorState.cachedFeats)) {
        return inspectorState.cachedFeats;
      }
      const feats = root.EncryptosBacktestEngine.buildFeatureMatrix({
        symbol: sym,
        tf,
        candles,
        btcCandles: __eqDeps.STATE.btcCandles,
        oiPoints: __eqDeps.STATE.oiPoints,
        lsrPoints: __eqDeps.STATE.lsrPoints,
        fundingRate: __eqDeps.STATE.fundingRate,
        eassetsSnapshot: eas,
        timelineRows: tl
      });
      inspectorState.cachedFeatsKey = key;
      inspectorState.cachedFeats = feats;
      return feats;
    }

    function ensureCoinOptimizationStats() {
      if (__eqDeps.STATE.aiOptResult && __eqDeps.STATE.aiOptResult.symbol === __eqDeps.STATE.symbol && __eqDeps.STATE.aiOptResult.tf === __eqDeps.STATE.tf) {
        return __eqDeps.STATE.aiOptResult;
      }
      const candles = __eqDeps.STATE.candles || [];
      if (!root.EncryptosBacktestEngine?.runFullOptimization || candles.length < 50) return null;
      const sym = __eqDeps.STATE.symbol;
      const tf = __eqDeps.STATE.tf;
      const key = `${sym}:${tf}:${candles.length}:${candles[candles.length - 2]?.time || 0}`;
      if (inspectorState.cachedOptKey === key && inspectorState.cachedOptRes) {
        return inspectorState.cachedOptRes;
      }
      try {
        const cfg = getActiveBotConfig();
        const opt = root.EncryptosBacktestEngine.runFullOptimization({
          symbol: sym,
          tf,
          mode: cfg.sideMode === 'LONG_ONLY' ? 'IGNITION_LONG' : 'IGNITION_BOTH',
          candles,
          btcCandles: __eqDeps.STATE.btcCandles,
          oiPoints: __eqDeps.STATE.oiPoints,
          lsrPoints: __eqDeps.STATE.lsrPoints,
          fundingRate: __eqDeps.STATE.fundingRate,
          eassetsSnapshot: getCoinEasSnapshot(sym),
          timelineRows: __eqDeps.STATE.timelineMap?.[sym] || [],
          walls: __eqDeps.STATE.walls || [],
          eqhEql: __eqDeps.STATE.eqhEql || null,
          config: {
            leverage: cfg.leverage,
            stopMode: 'STRUCTURAL',
            beTriggerPct: cfg.beTriggerRoePct,
            totalCostPct: ROUNDTRIP_COST_PCT / 100
          },
          autoRefinePerCoin: false
        });
        inspectorState.cachedOptKey = key;
        inspectorState.cachedOptRes = opt;
        return opt;
      } catch (_) {
        return null;
      }
    }

    function computeMlProbForBar(feats, idx) {
      const f = feats[idx];
      let prob16 = null;
      try {
        let brain = null;
        const rawBrain = localStorage.getItem('eq_real_ml_brain_live_v1');
        if (rawBrain) brain = JSON.parse(rawBrain);
        if (brain?.isRealTrainedModel && Array.isArray(brain?.winModel?.weights) && brain.winModel.weights.length === 16 && Array.isArray(f?.vec16) && f.vec16.length === 16) {
          let z = Number(brain.winModel.bias) || 0;
          for (let j = 0; j < 16; j++) z += (Number(f.vec16[j]) || 0) * (Number(brain.winModel.weights[j]) || 0);
          prob16 = Math.round((1 / (1 + Math.exp(-clamp(z, -8, 8)))) * 100);
        }
      } catch (_) {}

      const localProb = __eqDeps.STATE.mlModel
        ? (0, __eqDeps.scoreSampleWithMlModel)((0, __eqDeps.extractMlFeatureVecFromBar)(feats, idx))
        : null;

      if (prob16 !== null && localProb !== null) return Math.round(prob16 * 0.65 + localProb * 0.35);
      if (prob16 !== null) return prob16;
      if (localProb !== null) return localProb;

      const baseP = clamp(Math.round(40 + ((f?.pillars6CountLong || 0) * 6) + (f?.rangeReleaseUp ? 6 : 0) - (f?.inDeadMidBox ? 10 : 0)), 18, 92);
      return baseP;
    }

    /**
     * AUTÓPSIA CAUSAL COMPLETA DA VELA idx (ZERO LOOK-AHEAD BIAS):
     * Avalia os 12 Agentes do Bot Telegram v4.3 + Fila Nuvem + Paper Bot Local naquela exata vela.
     */
    function auditCandleBotDecision(feats, idx) {
      const candles = __eqDeps.STATE.candles || [];
      if (!Array.isArray(feats) || idx < 5 || idx >= feats.length || idx >= candles.length) return null;

      const sym = __eqDeps.STATE.symbol;
      const tf = __eqDeps.STATE.tf;
      const f = feats[idx];
      const bar = candles[idx];
      const isTailWindow = idx >= feats.length - 3;
      const cfg = getActiveBotConfig();
      const coinEas = getCoinEasSnapshot(sym);
      const alphaInfo = isLikelyBinanceAlpha(sym, coinEas);
      const isMajorExcluded = cfg.onlyAltsRoot && NO_SURF_MAJORS.has(sym);

      // 1. Métricas causais estritas até o candle idx (sem vazamento do futuro!)
      const ema9 = Number(f.ema9 || calcEmaUpTo(candles, 9, idx));
      const ema21 = Number(f.ema21 || calcEmaUpTo(candles, 21, idx));
      const ema29 = calcEmaUpTo(candles, 29, idx) || bar.close;
      const distEma29Pct = ema29 > 0 ? Number((((bar.close - ema29) / ema29) * 100).toFixed(2)) : 0;

      const win20Start = Math.max(0, idx - 19);
      const win20 = candles.slice(win20Start, idx + 1);
      const sorted20 = win20.map((x) => x.close).sort((a, b) => a - b);
      const mid20 = sorted20.length >> 1;
      const median20 = sorted20.length
        ? ((sorted20.length & 1) === 1 ? sorted20[mid20] : (sorted20[mid20 - 1] + sorted20[mid20]) * 0.5)
        : bar.close;
      const aboveMedian20 = bar.close >= median20 * 0.9995;
      const belowMedian20 = bar.close <= median20 * 1.0005;

      let buy3 = 0, sell3 = 0;
      for (let k = Math.max(0, idx - 2); k <= idx; k++) {
        const ck = candles[k];
        const v = Math.max(1e-9, ck.volume || 0);
        const tb = clamp(Number.isFinite(ck.takerBuyVol) && ck.takerBuyVol >= 0 ? ck.takerBuyVol : v * (ck.close >= ck.open ? 0.54 : 0.46), 0, v);
        buy3 += tb;
        sell3 += Math.max(0, v - tb);
      }
      const bVol = Math.max(1e-9, bar.volume || 0);
      const bBuy = clamp(Number.isFinite(bar.takerBuyVol) && bar.takerBuyVol >= 0 ? bar.takerBuyVol : bVol * (bar.close >= bar.open ? 0.54 : 0.46), 0, bVol);
      const bSell = Math.max(1e-9, bVol - bBuy);
      const barTakerLong = Number((bBuy / bSell).toFixed(2));
      const barTakerShort = Number((bSell / Math.max(1e-9, bBuy)).toFixed(2));
      const taker3Long = sell3 > 0 ? Number((buy3 / sell3).toFixed(2)) : 1.5;
      const taker3Short = buy3 > 0 ? Number((sell3 / buy3).toFixed(2)) : 1.5;

      const span = Math.max(1e-12, bar.high - bar.low);
      const upperWickPct = Number((((bar.high - Math.max(bar.open, bar.close)) / span) * 100).toFixed(1));
      const lowerWickPct = Number((((Math.min(bar.open, bar.close) - bar.low) / span) * 100).toFixed(1));
      const barBull = bar.close > bar.open;
      const barBear = bar.close < bar.open;

      // LTB causal estrita até idx
      let ltbBroken = false;
      let ltaBroken = false;
      if (root.EncryptosTrendlinesLtb?.computeAutoTrendlines && idx >= 20) {
        try {
          const tlRes = root.EncryptosTrendlinesLtb.computeAutoTrendlines(candles.slice(0, idx + 1), tf, { strictBacktest: true });
          ltbBroken = Boolean(tlRes?.brokenLtb || tlRes?.ltb?.broken);
          ltaBroken = Boolean(tlRes?.brokenLta || tlRes?.lta?.broken);
        } catch (_) {}
      }

      // Derivativos & HFT na vela idx (usa série alinhada da vela; na cauda funde com snapshot eAssets)
      const easOi5 = isTailWindow ? numScalar(coinEas?.['oi_trend:5m'] ?? coinEas?.oi_trend, null) : null;
      const easOi4h = isTailWindow ? (numScalar(coinEas?.['oi_trend:4h'], 0) || 0) : 0;
      const hasRealOiBar = f.oiNow !== null || f.hasEassetsBar || easOi5 !== null;
      const oiEff = Number((easOi5 !== null && easOi5 !== 0 ? easOi5 : (Number(f.oiTrend) || (easOi4h * 0.22))).toFixed(2));
      const oiBullOk = hasRealOiBar
        ? (oiEff >= cfg.minOiTrend && !f.shortCoveringOnly)
        : Boolean(f.newMoneyOiBull && !f.shortCoveringOnly);

      const easLsrVal = isTailWindow ? numScalar(coinEas?.['lsr:5m'] ?? coinEas?.lsr, null) : null;
      const lsrVal = Number((f.lsrNow ?? easLsrVal ?? 1.35).toFixed(2));
      const lsrTrend = Number((Number(f.lsrTrend) || (isTailWindow ? (numScalar(coinEas?.['lsr_trend:5m'], 0) || 0) : 0)).toFixed(2));

      const trMin1 = isTailWindow ? (numScalar(coinEas?.['trades_minute:1m'], null) || Math.round((f.tpsNow || 0) * 60)) : Math.round((f.tpsNow || 0) * 60);
      const tpsRatio = Number((f.tpsJumpRatio || 1).toFixed(2));
      const trdLvl = Number(f.trdLvl || 0);
      const eb5 = Number((sym === 'BTCUSDT' ? (f.exp || 0) : (f.expBtc || 0)).toFixed(2));
      const eb1h = isTailWindow && coinEas ? (numScalar(coinEas['exp_btc:1h'], eb5) || eb5) : eb5;
      const rsiVal = Number((f.rsi || 50).toFixed(1));

      // Acumulação MTF / Caixa da Vela
      const r15Eas = isTailWindow ? (numScalar(coinEas?.['range_level:15m'], 0) || 0) : 0;
      const r1hEas = isTailWindow ? (numScalar(coinEas?.['range_level:1h'], 0) || 0) : 0;
      const r4hEas = isTailWindow ? (numScalar(coinEas?.['range_level:4h'], 0) || 0) : 0;
      const maxRng = Math.max(f.macroRangeLvl || 0, f.preMaxRangeLvl || 0, f.rangeLvl || 0, r15Eas, r1hEas, r4hEas);
      const hasHtfAccum = Boolean(r15Eas >= 3 || r1hEas >= 3 || r4hEas >= 3 || (f.macroRangeLvl || 0) >= 3 || (f.preMaxRangeLvl || 0) >= 3);
      const hasSolidCause = Boolean(hasHtfAccum || f.coiledFuel || f.intenseAccumulation);
      const accumLabel = (r4hEas >= 3 || r1hEas >= 3 || r15Eas >= 3)
        ? `📦 ${[r4hEas >= 3 ? `4H·R${r4hEas}` : '', r1hEas >= 3 ? `1H·R${r1hEas}` : '', r15Eas >= 3 ? `15M·R${r15Eas}` : ''].filter(Boolean).slice(0, 2).join('+')}`
        : (maxRng >= 3 ? `📦 Base R${maxRng} (${f.coilDurationBars || 3}v)` : 'Sem Caixa R3+');

      // Direção avaliada na vela
      let side = cfg.sideMode === 'SHORT_ONLY'
        ? 'SHORT'
        : (cfg.sideMode === 'LONG_ONLY' ? 'LONG' : ((f.ignitionScoreShort || 0) > (f.ignitionScoreLong || 0) + 12 && eb5 < 0 ? 'SHORT' : 'LONG'));

      // Tridente & Escada de Fase na vela idx
      const hftAlive = Boolean(tpsRatio >= 1.15 || trdLvl >= 1 || trMin1 >= 750);
      const triadPowerAlive = Boolean(
        side === 'LONG' &&
        oiBullOk &&
        (sym === 'BTCUSDT' ? (f.exp || 0) > 0 : (eb5 > 0 || eb1h > 0.8)) &&
        hftAlive
      );

      let phaseCode = 'F1';
      if (isTailWindow && root.EncryptosPhasesF1F6?.evaluateCoinPhases && coinEas) {
        try {
          const ph = root.EncryptosPhasesF1F6.evaluateCoinPhases({
            symbol: sym, coinEas, candles5m: candles, candles15m: candles, candles1h: candles, candles4h: candles
          });
          if (ph?.highestPhase) phaseCode = ph.highestPhase;
        } catch (_) {}
      } else {
        if ((f.rangeReleaseUp || ltbBroken || f.wyckoffSpringBull) && eb5 > 1.2 && rsiVal <= 72) phaseCode = 'F4';
        else if ((eb5 > 0 || eb1h > 0) && (hasSolidCause || f.htfTrendBull)) phaseCode = 'F3';
        else if (hasSolidCause) phaseCode = 'F2';
      }

      // Base Dinâmica em ATR & Anti-Esticada
      const win6Low = Math.min(...candles.slice(Math.max(0, idx - 5), idx + 1).map((x) => x.low));
      const dynSup = (hasSolidCause && ema9 >= ema21 * 0.997)
        ? Math.max(win6Low, Math.min(ema21, Number(f.decisionBoxLow || win6Low)))
        : Number(f.decisionBoxLow || f.low10 || bar.low);
      const effDistBaseAtr = f.atr > 0
        ? Number(Math.min(Number(f.distFromBaseAtr ?? 99), Math.max(0, (bar.close - Math.max(dynSup, ema21)) / f.atr)).toFixed(2))
        : Number((f.distFromBaseAtr || 1.2).toFixed(2));

      const maxDistAllowed = Number(((hasHtfAccum ? Math.max(6.2, cfg.maxDistEma29Pct * 1.45) : (phaseCode === 'F4' ? Math.max(5.4, cfg.maxDistEma29Pct * 1.30) : cfg.maxDistEma29Pct)) + (alphaInfo.isAlpha ? 0.8 : 0)).toFixed(2));
      const maxRsiAllowed = (triadPowerAlive && hasSolidCause) ? 76 : 71;
      const isStretchedLong = side === 'LONG' && (
        (distEma29Pct > maxDistAllowed && effDistBaseAtr > 3.1) ||
        rsiVal > maxRsiAllowed ||
        (!hasSolidCause && distEma29Pct > cfg.maxDistEma29Pct)
      );

      // Roteador das 3 Engines na vela idx
      const releaseBoxNow = Boolean(f.rangeReleaseUp || f.boxBreakoutUp || (hasSolidCause && !f.inDecisionZone && bar.close >= Number(f.decisionBoxHigh || bar.high) * 0.999 && effDistBaseAtr <= 2.5));
      const reloadEmaNow = Boolean(f.wyckoffReaccumSweepLps || (f.htfTrendBull && distEma29Pct >= -1.8 && distEma29Pct <= 3.2 && barBull && bar.close >= ema21 * 0.998 && bar.low <= ema21 * 1.008));
      const sweepOrLtbNow = Boolean(ltbBroken || f.wyckoffSpringBull || f.boxSweepReclaimUp || (lowerWickPct >= 25 && barBull && hasSolidCause));

      const triggerE1 = Boolean(side === 'LONG' && !isStretchedLong && hasSolidCause && releaseBoxNow);
      const triggerE2 = Boolean(side === 'LONG' && !isStretchedLong && reloadEmaNow);
      const triggerE3 = Boolean(side === 'LONG' && !isStretchedLong && sweepOrLtbNow);
      const engineName = triggerE1
        ? '🔥 E1 · Saída Base MTF'
        : (triggerE3 ? '🧲 E3 · Rompimento LTB / Sweep' : (triggerE2 ? '🔄 E2 · Reload EMA 21' : '⏳ Sem Gatilho Estrutural'));

      const opt = ensureCoinOptimizationStats();
      const stratCheckSide = opt?.best?.strategy?.check ? opt.best.strategy.check(f) : null;
      const wyckoffTrigger = side === 'LONG'
        ? Boolean( (triggerE1 || triggerE2 || triggerE3 || stratCheckSide === 'LONG') && !f.inDeadMidBox )
        : Boolean( (ltaBroken || f.rangeReleaseDown || f.boxSweepRejectDown || f.wyckoffUtadBear || stratCheckSide === 'SHORT') && !f.inDeadMidBox );

      const hasRootTrigger = Boolean(
        wyckoffTrigger ||
        (phaseCode === 'F4' && !f.inDeadMidBox && (side === 'LONG' ? barBull : barBear))
      );

      // Taker & Pavio
      const effTaker = side === 'LONG'
        ? Number(Math.max(taker3Long, barBull ? barTakerLong * 0.98 : 0).toFixed(2))
        : Number(Math.max(taker3Short, barBear ? barTakerShort * 0.98 : 0).toFixed(2));
      const decision = root.EncryptosE123Decision;
      const fresh = decision?.freshClosedBreak(candles.slice(0, idx + 1), tf, root.EncryptosTrendlinesLtb?.computeAutoTrendlines);
      const flowGate = decision?.evaluateTakerContext({
        ratio: side === 'LONG' ? barTakerLong : barTakerShort, minimum: cfg.minTakerRatio,
        wick: side === 'LONG' ? upperWickPct : lowerWickPct,
        realTaker: Number.isFinite(bar.takerBuyVol) && bar.takerBuyVol >= 0 && bar.volume > 0,
        freshBreak: side === 'LONG' ? fresh?.long : fresh?.short,
        directionalClose: side === 'LONG' ? barBull : barBear,
        macroCause: hasHtfAccum, flowConfirmed: hasRealOiBar && oiBullOk && tpsRatio >= 1.25,
        nearBase: effDistBaseAtr <= 3.1 && Math.abs(distEma29Pct) <= cfg.maxDistEma29Pct
      });
      const postAbsorptionTakerOk = flowGate ? flowGate.approved : (side === 'LONG' ? barTakerLong : barTakerShort) >= cfg.minTakerRatio;
      const wickOk = side === 'LONG' ? upperWickPct <= 44 : lowerWickPct <= 44;

      // Book & Funding (book ao vivo só julga as velas atuais para não distorcer velas antigas)
      const entry = bar.close;
      const maxStopDist = entry * ((alphaInfo.isAlpha ? Math.max(3.5, cfg.maxStopPct) : cfg.maxStopPct) / 100);
      const minStopDist = entry * (cfg.minStopPct / 100);
      const structStopRaw = side === 'LONG'
        ? Math.min(win6Low, ema21) - (f.atr * 0.22)
        : Math.max(...candles.slice(Math.max(0, idx - 5), idx + 1).map((x) => x.high)) + (f.atr * 0.22);
      const stop = side === 'LONG'
        ? entry - clamp(Math.abs(entry - structStopRaw), minStopDist, maxStopDist)
        : entry + clamp(Math.abs(entry - structStopRaw), minStopDist, maxStopDist);
      const riskAbs = Math.max(1e-9, Math.abs(entry - stop));
      const pMovePct = (cfg.partialTriggerRoePct / cfg.leverage) + ROUNDTRIP_COST_PCT;
      const liq1 = side === 'LONG' ? entry * (1 + pMovePct / 100) : entry * (1 - pMovePct / 100);
      const surfMult = (alphaInfo.isAlpha || maxRng >= 4) ? 5.5 : 4.6;
      const target = side === 'LONG' ? entry + riskAbs * surfMult : entry - riskAbs * 4.5;

      let corridorOk = true;
      let corridorDetail = isTailWindow ? 'Corredor livre' : 'Histórico s/ book futuro';
      if (isTailWindow && Array.isArray(__eqDeps.STATE.walls) && __eqDeps.STATE.walls.length) {
        const oppWalls = __eqDeps.STATE.walls
          .filter((w) => side === 'LONG' ? (w.price > entry * 1.001 && (w.usd || 0) >= 250000) : (w.price < entry * 0.999 && (w.usd || 0) >= 250000))
          .sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));
        if (oppWalls.length) {
          const rrWall = Number((Math.abs(oppWalls[0].price - entry) / riskAbs).toFixed(2));
          corridorDetail = `Parede $${(0, __eqDeps.fmtPrice)(oppWalls[0].price)} a ${rrWall}R`;
          if (rrWall < cfg.minCorridorRR) corridorOk = false;
        }
      }
      const fundingOk = side === 'LONG' ? f.fundingSafeBull !== false : f.fundingSafeBear !== false;

      // OOS & ML 16D & Score Final
      const stats = opt?.best?.stats || { totalExec: 0, winRate: 50, netReturnPct: 0, oosNetPct: 0 };
      const oosStandardPass = stats.totalExec >= cfg.minBacktestTrades && stats.oosNetPct > 0;
      const oosSilentCoilPass = hasSolidCause && stats.totalExec >= 1 && stats.netReturnPct > 0 && stats.winRate >= 50 && stats.oosNetPct >= -0.35;
      const oosTridentFreshPass = hasSolidCause && triadPowerAlive && stats.totalExec === 0;
      const oosApproved = !cfg.requireOosPositive || oosStandardPass || oosSilentCoilPass || oosTridentFreshPass;

      const mlProb = computeMlProbForBar(feats, idx);
      const mlApproved = !cfg.mlEnabled || mlProb >= cfg.mlMinProb;

      const rawBaseScore = side === 'LONG' ? Number(f.ignitionScoreLong || 60) : Number(f.ignitionScoreShort || 58);
      const finalScore = clamp(
        Math.round(rawBaseScore + (ltbBroken ? 7 : 0) + (hasHtfAccum ? 6 : 0) + (alphaInfo.isAlpha ? 4 : 0) - (isStretchedLong ? 22 : 0)),
        15,
        99
      );
      const reqScore = side === 'SHORT' ? cfg.minScoreShort : cfg.minScoreLong;

      const phaseRank = { F0: 0, F1: 1, F2: 2, F3: 3, F4: 4, F5: 4, F6: 4 };
      const reqPhaseRank = cfg.minPhase === 'F4' ? 4 : cfg.minPhase === 'F3' ? 3 : cfg.minPhase === 'F2' ? 2 : 0;
      const effPhaseRank = Math.max(phaseRank[phaseCode] || 0, (triadPowerAlive && wyckoffTrigger) ? 3 : 0);

      const btcOk = side === 'LONG' ? f.btcRegimeOkBull !== false : f.btcRegimeOkBear !== false;
      const lsrLongTrap = side === 'LONG' && lsrVal >= 1.95 && lsrTrend > 0.25;
      const lsrOk = side === 'LONG'
        ? (!lsrLongTrap && (f.strictLsrDrop || f.lsrSafeMinutoZero || lsrTrend <= 0.25 || lsrVal <= 1.15 || triadPowerAlive))
        : Boolean(f.lsrGreenBear || lsrVal >= 1.80 || lsrTrend >= -0.25);

      const medOk = !cfg.requireMedian20 || (side === 'LONG' ? aboveMedian20 : belowMedian20);

      // Monta os 12 Agentes com diagnóstico explícito (Observado vs Exigido)
      const agents = [
        {
          id: 'A1',
          name: 'Regime BTC & Par',
          vote: (!isMajorExcluded && (!cfg.onlyBinanceAlpha || alphaInfo.isAlpha) && btcOk) ? 'OK' : 'VETO',
          observed: isMajorExcluded ? `${sym} (Major bloqueada)` : (cfg.onlyBinanceAlpha && !alphaInfo.isAlpha ? 'Não é Binance Alpha' : (btcOk ? 'BTC favorável / Desacoplada' : 'Flush do BTC s/ HL')),
          required: cfg.onlyBinanceAlpha ? 'Altcoin 🟡 Binance Alpha + BTC OK' : 'Altcoin (não BTC/ETH) + BTC s/ Flush'
        },
        {
          id: 'A2',
          name: 'Base MTF & Fase',
          vote: (side !== 'LONG' || reqPhaseRank === 0 || effPhaseRank >= reqPhaseRank) ? (hasSolidCause ? 'OK' : 'WAIT') : 'VETO',
          observed: `${accumLabel} · Fase ${phaseCode}`,
          required: `Fase mínima ${cfg.minPhase} + Causa R3–R5`
        },
        {
          id: 'A3',
          name: 'Gatilho / Caixa / LTB',
          vote: (cfg.requireLtbBreak && !ltbBroken) ? 'VETO' : (hasRootTrigger ? 'OK' : 'VETO'),
          observed: f.inDeadMidBox
            ? `Presa no Meio da Caixa (30%–70%)`
            : (f.inDecisionZone && !wyckoffTrigger ? `Ainda dentro da Caixa ($${(0, __eqDeps.fmtPrice)(f.decisionBoxLow)}–$${(0, __eqDeps.fmtPrice)(f.decisionBoxHigh)})` : `${engineName}${ltbBroken ? ' · ↑LTB' : ''}`),
          required: cfg.requireLtbBreak ? 'Rompimento confirmado de LTB' : 'Saída da Caixa (E1), Reload EMA21 (E2) ou LTB/Spring (E3)'
        },
        {
          id: 'A4',
          name: 'Anti-Esticada (ATR/RSI)',
          vote: !isStretchedLong ? 'OK' : 'VETO',
          observed: `Base ${effDistBaseAtr} ATR · ΔEMA29 ${(0, __eqDeps.fmtSigned)(distEma29Pct, 2, '%')} · RSI ${rsiVal}`,
          required: `Base até 3.1 ATR · ΔEMA29 até +${maxDistAllowed}% · RSI até ${maxRsiAllowed}`
        },
        {
          id: 'A5',
          name: 'Estrutura EMAs HTF',
          vote: (side === 'LONG' ? f.htfTrendBull !== false : f.htfTrendBear !== false) ? 'OK' : 'WAIT',
          observed: `EMA9 $${(0, __eqDeps.fmtPrice)(ema9)} vs EMA21 $${(0, __eqDeps.fmtPrice)(ema21)}`,
          required: 'Alinhamento fractal 15m/1h favorável'
        },
        {
          id: 'A6',
          name: 'Força vs BTC (EXP_BTC)',
          vote: (side === 'LONG' ? (sym === 'BTCUSDT' ? (f.exp || 0) > 0 : (eb5 > 0 || eb1h > 0.8)) : eb5 < 0) ? 'OK' : 'VETO',
          observed: `EXP_BTC ${(0, __eqDeps.fmtSigned)(eb5, 2)} · EXP USD ${(0, __eqDeps.fmtSigned)(f.exp || 0, 2)}`,
          required: side === 'LONG' ? 'EXP_BTC acima de 0 (ou 1h acima de +0.8)' : 'EXP_BTC abaixo de 0'
        },
        {
          id: 'A7',
          name: 'Dinheiro Novo (OI)',
          vote: (side === 'SHORT' ? Boolean(f.oiGreenBear || f.cvdBearConfirmed) : oiBullOk) ? 'OK' : 'VETO',
          observed: f.shortCoveringOnly
            ? `Short Covering (preço subiu c/ OI caindo ${oiEff})`
            : (hasRealOiBar ? `OI_Trend ${(0, __eqDeps.fmtSigned)(oiEff, 2)}` : (f.newMoneyOiBull ? 'Volume + CVD institucional OK' : 'Sem expansão de OI/Volume')),
          required: `OI_Trend mínimo +${cfg.minOiTrend} (sem Short Covering)`
        },
        {
          id: 'A8',
          name: 'Posicionamento LSR',
          vote: lsrLongTrap ? 'VETO' : (lsrOk ? 'OK' : 'WAIT'),
          observed: `LSR ${lsrVal} · ΔLSR ${(0, __eqDeps.fmtSigned)(lsrTrend, 2)}${triadPowerAlive && lsrTrend > 0 ? ' (Pré-LTB Tridente)' : ''}`,
          required: 'LSR caindo / abaixo de 1.15 ou Fase 1 Pré-LTB (veta Long Trap ≥ 1.95)'
        },
        {
          id: 'A9',
          name: 'Robôs HFT & Mediana 20',
          vote: !medOk ? 'VETO' : (hftAlive ? 'OK' : 'VETO'),
          observed: `${trMin1}/min (${tpsRatio}x · Lvl ${trdLvl}) · ${aboveMedian20 ? 'Acima' : 'Abaixo'} Med20 ($${(0, __eqDeps.fmtPrice)(median20)})`,
          required: `Salto TPS ≥ 1.15x (ou ≥ 750/min)${cfg.requireMedian20 ? ' + Fechar a favor da Mediana 20' : ''}`
        },
        {
          id: 'A10',
          name: 'Taker & Pavio Anti-Trap',
          vote: (postAbsorptionTakerOk && wickOk) ? 'OK' : 'VETO',
          observed: `${side === 'LONG' ? 'Buy/Sell' : 'Sell/Buy'} vela ${side === 'LONG' ? barTakerLong : barTakerShort} · 3v ${effTaker} · Pavio oposto ${side === 'LONG' ? upperWickPct : lowerWickPct}% · ${flowGate?.mode || 'STANDARD'}`,
          required: `Taker direcional ≥ ${cfg.minTakerRatio} ou rompimento fechado contextual · Pavio oposto até 44%`
        },
        {
          id: 'A11',
          name: 'Corredor Book & Funding',
          vote: (corridorOk && fundingOk) ? 'OK' : 'VETO',
          observed: `${corridorDetail}${__eqDeps.STATE.fundingRate !== null && isTailWindow ? ` · FR ${(__eqDeps.STATE.fundingRate * 100).toFixed(4)}%` : ''}`,
          required: `Corredor livre ≥ ${cfg.minCorridorRR}R · Funding abaixo de +0.045%`
        },
        {
          id: 'A12',
          name: 'Score, OOS & ML 16D',
          vote: (finalScore >= reqScore && oosApproved && mlApproved) ? 'OK' : 'VETO',
          observed: `Score ${finalScore}/${reqScore} · OOS ${(0, __eqDeps.fmtSigned)(stats.oosNetPct || 0, 1, '%')} (${stats.totalExec || 0}t) · ML ${mlProb}%`,
          required: `Score ≥ ${reqScore} · OOS positivo (ou Mola R4/R5) · ML ≥ ${cfg.mlMinProb}%`
        }
      ];

      const vetoAgents = agents.filter((a) => a.vote === 'VETO');
      const approvedOnCandle = vetoAgents.length === 0;

      // Resultado real pós-vela (apenas para medir se a vela deu Gain depois — não entra na decisão!)
      let maxH = entry, minL = entry;
      const horizon = Math.max(8, Number(__eqDeps.STATE.mlHorizonBars) || 24);
      const endK = Math.min(candles.length - 1, idx + horizon);
      let hitStopFirst = false, hitPartialFirst = false;
      for (let k = idx + 1; k <= endK; k++) {
        const ck = candles[k];
        if (ck.high > maxH) maxH = ck.high;
        if (ck.low < minL) minL = ck.low;
        if (!hitStopFirst && !hitPartialFirst) {
          if (side === 'LONG') {
            if (ck.low <= stop) hitStopFirst = true;
            else if (ck.high >= liq1) hitPartialFirst = true;
          } else {
            if (ck.high >= stop) hitStopFirst = true;
            else if (ck.low <= liq1) hitPartialFirst = true;
          }
        }
      }
      const mfePct = Number((((side === 'LONG' ? (maxH - entry) : (entry - minL)) / Math.max(1e-9, entry)) * 100).toFixed(2));
      const maePct = Number((((side === 'LONG' ? (entry - minL) : (maxH - entry)) / Math.max(1e-9, entry)) * 100).toFixed(2));
      const mfeRoePct = Number(((mfePct - ROUNDTRIP_COST_PCT) * cfg.leverage).toFixed(1));

      // Checagem cruzada com Fila da Nuvem & Paper Bot Local (explica por que não entrou ao vivo!)
      const operationalNotes = [];
      if (cfg.paused) {
        operationalNotes.push('🟠 Bot Telegram está com status PAUSED na Desk (`telegram_cloud_config`).');
      }
      const cloudBotSt = inspectorState.cloudBotState;
      if (isTailWindow && cloudBotSt) {
        if (cloudBotSt.watching?.[sym]) {
          operationalNotes.push(`🟢 ${sym} JÁ ESTÁ ABERTA em acompanhamento na nuvem (@ $${(0, __eqDeps.fmtPrice)(cloudBotSt.watching[sym].entry)}).`);
        }
        const cdSec = Number(cloudBotSt.cooldownBySym?.[sym] || 0);
        if (cdSec > 0) {
          const remMin = Math.ceil(((cdSec + (cfg.cooldownMin * 60)) - Math.floor(Date.now() / 1000)) / 60);
          if (remMin > 0) operationalNotes.push(`⏳ Cooldown de ${cfg.cooldownMin}m ativo na nuvem para ${sym} (faltam ~${remMin} min).`);
        }
        const openCnt = Object.keys(cloudBotSt.watching || {}).length;
        if (openCnt >= Number(cfg.maxOpenPositions || 6)) {
          operationalNotes.push(`🔒 Limite máximo de posições simultâneas na nuvem atingido (${openCnt}/${cfg.maxOpenPositions || 6}).`);
        }
      }

      const radarQueue = Array.isArray(inspectorState.cloudRadar?.scannedQueue) ? inspectorState.cloudRadar.scannedQueue : [];
      const cloudQueueHit = radarQueue.find((q) => q && q.symbol === sym) || null;
      if (isTailWindow && inspectorState.cloudRadar && !cloudQueueHit && !NO_SURF_MAJORS.has(sym)) {
        const inStd = Boolean(inspectorState.cloudStdCoins?.[sym]);
        operationalNotes.push(
          inStd
            ? `📡 ${sym} está no lote do eAssets, mas ficou fora das Top ${radarQueue.length || 10} candidatas do ciclo atual na nuvem.`
            : `📡 ${sym} não veio no último lote exportado do eAssets (\`standardized_latest\`) na nuvem.`
        );
      }

      // Alerta especial do Paper Bot Local (piso minOiTrend = 5.5 padrão no paperbot-telegram-live.js!)
      const localPbCfg = root.EncryptosPaperTelegram?.getConfig?.();
      const localPbSt = root.EncryptosPaperTelegram?.getState?.();
      if (localPbCfg) {
        if (!localPbCfg.enabled) {
          operationalNotes.push('🤖 Paper Bot Local (navegador) está desativado no botão do topo.');
        } else if (Number(localPbCfg.minOiTrend) > oiEff && hasRealOiBar) {
          operationalNotes.push(`🤖 Paper Bot Local exige OI_Trend ≥ ${localPbCfg.minOiTrend} (vela está com ${oiEff}) — ajuste no modal do Paper Bot se quiser alinhar ao Tridente (${cfg.minOiTrend}).`);
        }
        if (localPbSt && Number(localPbSt.tradesToday) >= Number(localPbCfg.maxTradesShift || 3)) {
          operationalNotes.push(`🤖 Paper Bot Local atingiu o limite diário do turno (${localPbSt.tradesToday}/${localPbCfg.maxTradesShift || 3} trades).`);
        }
      }

      return {
        idx,
        time: bar.time,
        symbol: sym,
        tf,
        isTailWindow,
        price: entry,
        side,
        approvedOnCandle,
        engineName,
        phaseCode,
        accumLabel,
        alphaInfo,
        finalScore,
        reqScore,
        mlProb,
        oiEff,
        lsrVal,
        lsrTrend,
        trMin1,
        tpsRatio,
        eb5,
        rsiVal,
        distEma29Pct,
        effDistBaseAtr,
        effTaker,
        upperWickPct,
        ltbBroken,
        plan: {
          side,
          entry,
          stop,
          liq1,
          target,
          stopDistPct: Number(((riskAbs / Math.max(1e-9, entry)) * 100).toFixed(2)),
          stopLabel: `${ Number(((riskAbs / Math.max(1e-9, entry)) * 100).toFixed(2)) }% Estrut.`,
          liq1Label: `Parcial ${cfg.partialTakePct}% (+0x0)`,
          rrLabel: `${surfMult}R`
        },
        decisionZone: {
          inBox: f.inDecisionZone,
          releaseUp: f.rangeReleaseUp,
          releaseDown: f.rangeReleaseDown,
          boxHigh: f.decisionBoxHigh,
          boxLow: f.decisionBoxLow,
          maxRangeLvl: maxRng
        },
        postOutcome: {
          barsAhead: Math.max(0, endK - idx),
          mfePct,
          maePct,
          mfeRoePct,
          hitStopFirst,
          hitPartialFirst
        },
        agents,
        vetoAgents,
        cloudQueueHit,
        operationalNotes
      };
    }

    /**
     * Varre o gráfico da moeda atual para listar "Entrada por Entrada":
     *  - Todas as velas aprovadas pelo bot;
     *  - Todas as velas que SUBIRAM FORTE depois (ou ligaram HFT+EXP), mostrando o filtro exato que barrou!
     */
    function scanCoinCandidateEntries(feats) {
      const candles = __eqDeps.STATE.candles || [];
      if (!Array.isArray(feats) || feats.length < 25) return [];
      const sym = __eqDeps.STATE.symbol;
      const tf = __eqDeps.STATE.tf;
      const key = `${sym}:${tf}:${feats.length}:${candles[candles.length - 1]?.time}:${inspectorState.cloudLastTs}`;
      if (inspectorState.cachedScanKey === key && inspectorState.cachedScanRows.length) {
        return inspectorState.cachedScanRows;
      }

      const rows = [];
      const startIdx = Math.max(15, feats.length - 140);
      let lastPushedIdx = -4;

      for (let i = startIdx; i < feats.length; i++) {
        const f = feats[i];
        const bar = candles[i];
        if (!f || !bar) continue;

        // Olha se nas próximas 12 velas houve explosão real >= +1.8% ou tentativa clara de ignição na vela
        let lookMaxH = bar.close;
        const lookEnd = Math.min(candles.length - 1, i + 12);
        for (let k = i + 1; k <= lookEnd; k++) {
          if (candles[k].high > lookMaxH) lookMaxH = candles[k].high;
        }
        const waveAheadPct = ((lookMaxH - bar.close) / Math.max(1e-9, bar.close)) * 100;
        const barMovePct = ((bar.close - bar.open) / Math.max(1e-9, bar.open)) * 100;

        const isAttemptOrPump = Boolean(
          i === feats.length - 2 ||
          f.rangeReleaseUp ||
          f.boxSweepReclaimUp ||
          f.wyckoffSpringBull ||
          f.wyckoffReaccumSweepLps ||
          f.tlFlipBull ||
          (bar.close > bar.open && (f.hftIgnited || barMovePct >= 0.85) && (waveAheadPct >= 1.6 || (f.exp || 0) > 0))
        );
        if (!isAttemptOrPump) continue;

        const audit = auditCandleBotDecision(feats, i);
        if (!audit) continue;

        // Evita empilhar 5 velas seguidas idênticas da mesma pernada (mantém a raiz da pernada e todas as aprovadas)
        if (!audit.approvedOnCandle && (i - lastPushedIdx) < 2 && i !== feats.length - 2) continue;
        lastPushedIdx = i;

        rows.push({
          idx: i,
          time: bar.time,
          price: bar.close,
          approved: audit.approvedOnCandle,
          score: audit.finalScore,
          engineName: audit.engineName,
          mfePct: audit.postOutcome.mfePct,
          mfeRoePct: audit.postOutcome.mfeRoePct,
          primaryVeto: audit.vetoAgents.length
            ? `${audit.vetoAgents[0].id} ${audit.vetoAgents[0].name}: ${audit.vetoAgents[0].observed}`
            : 'PASSOU EM TODOS OS 12 AGENTES',
          vetoCount: audit.vetoAgents.length
        });
      }

      rows.reverse();
      inspectorState.cachedScanKey = key;
      inspectorState.cachedScanRows = rows.slice(0, 36);
      return inspectorState.cachedScanRows;
    }

    function focusChartOnCandleTime(targetTime, plotPlan = null, decisionZone = null) {
      const candles = __eqDeps.STATE.candles || [];
      const idx = candles.findIndex((c) => c.time === targetTime);
      if (idx < 0) return;

      __eqDeps.STATE.mlSelectedTime = targetTime;
      if (typeof __eqDeps.inspectCandleForMl === 'function') {
        (0, __eqDeps.inspectCandleForMl)(targetTime);
      } else {
        (0, __eqDeps.applyChartMarkers)();
        renderMlSidebar();
      }

      if (__eqDeps.STATE.chart?.timeScale) {
        try {
          const from = Math.max(0, idx - 32);
          const to = Math.min(candles.length + 6, idx + 18);
          __eqDeps.STATE.chart.timeScale().setVisibleLogicalRange({ from, to });
        } catch (_) {}
      }

      if (plotPlan && typeof __eqDeps.plotCustomPlanLines === 'function') {
        (0, __eqDeps.plotCustomPlanLines)(plotPlan, true, decisionZone);
      }
    }

    function bindGlobalInspectorHooksOnce() {
      if (inspectorState.listenersBound) return;
      inspectorState.listenersBound = true;

      root.addEventListener?.('eq:main-chart-click', (ev) => {
        const clickedTime = Number(ev?.detail?.time || 0);
        if (!clickedTime || !inspectorState.alwaysClickInspect) return;
        const mlPanelHidden = document.getElementById('side-panel-ml')?.classList.contains('hidden');
        // Se a aba ML já estiver aberta ou mlClickMode=true, chart-setup.js já chama inspectCandleForMl
        if (mlPanelHidden && !__eqDeps.STATE.mlClickMode) {
          __eqDeps.STATE.mlSelectedTime = clickedTime;
          if (typeof __eqDeps.inspectCandleForMl === 'function') {
            (0, __eqDeps.inspectCandleForMl)(clickedTime);
          }
        }
      });

      root.addEventListener?.('eq94:eassets-data', () => {
        inspectorState.cachedFeatsKey = '';
        inspectorState.cachedScanKey = '';
      });
    }

    function renderMlSidebar() {
      bindGlobalInspectorHooksOnce();
      const box = document.getElementById('side-panel-ml');
      if (!box) return;

      if (Date.now() - inspectorState.cloudLastTs > 25000 && !inspectorState.cloudLoading) {
        syncCloudBotTelemetry(false).then(() => {
          if (!document.getElementById('side-panel-ml')?.classList.contains('hidden')) renderMlSidebar();
        });
      }

      const candles = __eqDeps.STATE.candles || [];
      const feats = ensureFeatureMatrixCurrent();

      // Garante sempre uma vela selecionada válida ao abrir ou trocar de moeda (padrão: última vela fechada!)
      let selIdx = -1;
      if (__eqDeps.STATE.mlSelectedTime) {
        selIdx = feats.findIndex((f) => f && f.time === __eqDeps.STATE.mlSelectedTime);
      }
      if (selIdx < 5 && feats.length >= 12) {
        selIdx = Math.max(5, feats.length - 2);
        __eqDeps.STATE.mlSelectedTime = feats[selIdx]?.time || null;
      }

      const audit = selIdx >= 5 ? auditCandleBotDecision(feats, selIdx) : null;
      const scanRows = feats.length >= 25 ? scanCoinCandidateEntries(feats) : [];
      const filteredRows = scanRows.filter((r) => {
        if (inspectorState.entryFilter === 'MISSED_ONLY') return !r.approved && r.mfePct >= 1.5;
        if (inspectorState.entryFilter === 'APPROVED_ONLY') return r.approved;
        return true;
      });

      const radarQueue = Array.isArray(inspectorState.cloudRadar?.scannedQueue) ? inspectorState.cloudRadar.scannedQueue : [];
      const stdKeys = Object.keys(inspectorState.cloudStdCoins || {}).filter((s) => !NO_SURF_MAJORS.has(s));
      const winsDataset = (__eqDeps.STATE.mlDataset || []).filter((d) => d.label === 1).length;

      box.innerHTML = `
        <!-- BARRA SUPERIOR DO INSPETOR FORENSE DO BOT -->
        <div class="bg-terminal-950 border border-terminal-700 rounded-2xl p-2.5 space-y-2">
          <div class="flex items-center justify-between gap-1.5">
            <div>
              <strong class="text-white text-[11.5px] block">🕵️ Inspetor do Bot por Vela</strong>
              <span class="text-[9.5px] text-[#8a8a95]">Toque em qualquer candle p/ ver por que entrou ou vetou</span>
            </div>
            <button type="button" id="btn-insp-sync-cloud" title="Atualizar fila e parâmetros reais do Bot na Nuvem"
              class="px-2 py-1 rounded-lg bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[10px] font-bold text-[#e4e4e7] shrink-0">
              ${inspectorState.cloudLoading ? '⏳...' : '☁️ Sync'}
            </button>
          </div>

          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <button type="button" id="btn-insp-toggle-click"
              class="py-1.5 px-2 rounded-xl border font-bold transition ${(__eqDeps.STATE.mlClickMode || inspectorState.alwaysClickInspect) ? 'bg-white text-[#050506] border-white' : 'bg-terminal-900 text-[#8a8a95] border-terminal-800'}">
              🔍 Clique Vela: ${(__eqDeps.STATE.mlClickMode || inspectorState.alwaysClickInspect) ? 'ON' : 'OFF'}
            </button>
            <button type="button" id="btn-insp-coin-drawer"
              class="py-1.5 px-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#e4e4e7] font-bold transition">
              🪙 Moedas (${radarQueue.length || stdKeys.length || 0}) ▾
            </button>
          </div>

          ${inspectorState.showCoinDrawer ? `
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-2 space-y-1.5 max-h-48 overflow-y-auto clean-scroll">
              <div class="text-[9.5px] text-[#8a8a95] flex justify-between">
                <span>Fila Real Auditada na Nuvem (1 toque abre):</span>
                <span>${inspectorState.cloudRadar?.version ? `Bot v${esc(inspectorState.cloudRadar.version)}` : 'Nuvem'}</span>
              </div>
              ${(radarQueue.length ? radarQueue : stdKeys.slice(0, 18).map((s) => ({ symbol: s, verdict: 'LOTE', vetoReason: 'No lote eAssets' }))).map((q) => `
                <button type="button" data-insp-open-sym="${esc(q.symbol)}"
                  class="w-full text-left px-2 py-1.5 rounded-lg border ${q.symbol === __eqDeps.STATE.symbol ? 'bg-terminal-850 border-white/60' : 'bg-terminal-950 border-terminal-800 hover:border-terminal-700'} flex items-center justify-between gap-1.5 text-[10px]">
                  <div class="min-w-0 truncate">
                    <strong class="${q.verdict === 'APPROVED' ? 'sem-great' : 'text-white'}">${esc(q.symbol)}</strong>
                    <span class="text-[#8a8a95] ml-1">${esc(q.vetoReason || '')}</span>
                  </div>
                  <span class="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold ${q.verdict === 'APPROVED' ? 'badge-great' : (q.verdict === 'VETOED' ? 'badge-bad' : 'badge-neutral')}">
                    ${q.verdict === 'APPROVED' ? 'OK' : (q.verdict === 'VETOED' ? 'VETO' : 'VER')}
                  </span>
                </button>
              `).join('')}
            </div>
          ` : ''}
        </div>

        ${audit ? `
          <!-- CARD PRINCIPAL DA VELA SELECIONADA: VEREDITO + POR QUE NÃO ENTROU -->
          <div class="bg-terminal-950 border ${audit.approvedOnCandle ? 'border-[#00ff88]/60' : 'border-[#ff1e42]/60'} rounded-2xl p-3 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-1.5 flex-wrap">
                  <strong class="text-white text-xs">${esc(audit.symbol)} · ${esc(audit.tf.toUpperCase())}</strong>
                  ${audit.alphaInfo.isAlpha ? `<span class="px-1.5 py-0.5 rounded bg-terminal-850 border border-terminal-700 text-[9px] font-bold text-[#f97316]">${esc(audit.alphaInfo.badge)}</span>` : ''}
                  <span class="text-[9.5px] text-[#8a8a95]">${audit.idx === feats.length - 1 ? '⚡ Vela Ao Vivo' : (audit.idx === feats.length - 2 ? '🎯 Últ. Fechada' : `Vela #${audit.idx}`)}</span>
                </div>
                <div class="text-[10px] text-[#a1a1aa] mt-0.5">
                  🕒 ${fmtDtShort(audit.time)} · Fech: <strong class="text-white">$${(0, __eqDeps.fmtPrice)(audit.price)}</strong>
                </div>
              </div>
              <span class="px-2 py-1 rounded-lg text-[10px] font-extrabold shrink-0 ${audit.approvedOnCandle ? 'badge-great' : 'badge-bad'}">
                ${audit.approvedOnCandle ? `✅ ENTRARIA (${audit.side})` : `⛔ VETADA (${audit.vetoAgents.length})`}
              </span>
            </div>

            <!-- NAVEGAÇÃO VELA A VELA NO POLEGAR (IPHONE / PC) -->
            <div class="grid grid-cols-3 gap-1 text-[10px]">
              <button type="button" id="btn-insp-prev-bar" ${audit.idx <= 6 ? 'disabled' : ''}
                class="py-1.5 rounded-lg bg-terminal-900 hover:bg-terminal-850 border border-terminal-800 text-[#e4e4e7] font-bold disabled:opacity-40">
                ◀ Vela Ant.
              </button>
              <button type="button" id="btn-insp-last-closed"
                class="py-1.5 rounded-lg bg-terminal-900 hover:bg-terminal-850 border border-terminal-800 text-white font-bold">
                🎯 Últ. Fech.
              </button>
              <button type="button" id="btn-insp-next-bar" ${audit.idx >= feats.length - 1 ? 'disabled' : ''}
                class="py-1.5 rounded-lg bg-terminal-900 hover:bg-terminal-850 border border-terminal-800 text-[#e4e4e7] font-bold disabled:opacity-40">
                Próx. Vela ▶
              </button>
            </div>

            <!-- RESUMO DO QUE ACONTECEU DEPOIS DESSA VELA -->
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-2 flex items-center justify-between text-[10px]">
              <span class="text-[#8a8a95]">Onda pós-vela (${audit.postOutcome.barsAhead}v):</span>
              <span class="font-bold ${audit.postOutcome.mfePct >= 1.8 ? 'sem-great' : 'text-white'}">
                Máx +${audit.postOutcome.mfePct}% (${(0, __eqDeps.fmtSigned)(audit.postOutcome.mfeRoePct, 0, '% 10x')}) · Calor -${audit.postOutcome.maePct}%
              </span>
            </div>

            ${!audit.approvedOnCandle ? `
              <!-- EXPLICAÇÃO DIRETA DO PORQUÊ NÃO ENTROU -->
              <div class="bg-terminal-900/95 border border-[#ff1e42]/45 rounded-xl p-2.5 space-y-1.5">
                <div class="text-[10px] font-extrabold sem-bad">🔍 POR QUE NÃO ENTROU NESTA VELA:</div>
                ${audit.vetoAgents.map((v, idxV) => `
                  <div class="text-[10px] leading-snug border-t border-terminal-800/80 pt-1 first:border-0 first:pt-0">
                    <div class="font-bold text-white">${idxV + 1}. [${esc(v.id)}] ${esc(v.name)}</div>
                    <div class="text-[#f97316]">Observado: <strong>${esc(v.observed)}</strong></div>
                    <div class="text-[#8a8a95]">Exigido: ${esc(v.required)}</div>
                  </div>
                `).join('')}
              </div>
            ` : `
              <div class="bg-terminal-900/95 border border-[#00ff88]/40 rounded-xl p-2.5 space-y-1 text-[10px]">
                <div class="font-extrabold sem-great">🚀 TODOS OS 12 FILTROS APROVADOS NA VELA!</div>
                <div class="text-[#d4d4d8]">${esc(audit.engineName)} · ${esc(audit.accumLabel)} · Score <strong>${audit.finalScore}/100</strong> · ML <strong>${audit.mlProb}%</strong></div>
                <div class="text-[#8a8a95]">Stop $${(0, __eqDeps.fmtPrice)(audit.plan.stop)} (-${audit.plan.stopDistPct}%) · 0x0 $${(0, __eqDeps.fmtPrice)(audit.plan.liq1)} · Surf $${(0, __eqDeps.fmtPrice)(audit.plan.target)}</div>
              </div>
            `}

            ${audit.cloudQueueHit && audit.isTailWindow ? `
              <div class="bg-terminal-900 border border-terminal-700 rounded-xl p-2 text-[10px] space-y-0.5">
                <div class="flex items-center justify-between">
                  <span class="text-[#8a8a95]">☁️ Veredito Gravado na Nuvem 24/7:</span>
                  <strong class="${audit.cloudQueueHit.verdict === 'APPROVED' ? 'sem-great' : 'sem-warn'}">${esc(audit.cloudQueueHit.verdict)}</strong>
                </div>
                <div class="text-white font-semibold">${esc(audit.cloudQueueHit.vetoReason || '--')}</div>
              </div>
            ` : ''}

            ${audit.operationalNotes.length ? `
              <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-2 space-y-1 text-[9.5px] text-[#d4d4d8]">
                ${audit.operationalNotes.map((n) => `<div>${esc(n)}</div>`).join('')}
              </div>
            ` : ''}

            <div class="grid grid-cols-2 gap-1.5 text-[10px]">
              <button type="button" id="btn-insp-plot-plan"
                class="py-1.5 px-2 rounded-xl bg-white hover:bg-[#e4e4e7] text-[#050506] font-extrabold transition">
                📐 Plotar Níveis Vela
              </button>
              <button type="button" id="btn-insp-toggle-12ag"
                class="py-1.5 px-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-[#e4e4e7] font-bold transition">
                🏛️ 12 Agentes ${inspectorState.showAllAgents ? '▴' : '▾'}
              </button>
            </div>

            ${inspectorState.showAllAgents ? `
              <div class="space-y-1 pt-1 border-t border-terminal-800">
                ${audit.agents.map((ag) => `
                  <div class="bg-terminal-900 border border-terminal-800 rounded-lg px-2 py-1.5 text-[9.5px]">
                    <div class="flex items-center justify-between gap-1">
                      <strong class="text-white">${esc(ag.id)} · ${esc(ag.name)}</strong>
                      <span class="px-1.5 py-0.2 rounded font-extrabold ${ag.vote === 'OK' ? 'sem-great' : (ag.vote === 'VETO' ? 'sem-bad' : 'sem-warn')}">
                        ${ag.vote === 'OK' ? '✓ OK' : (ag.vote === 'VETO' ? '✕ VETO' : '• WAIT')}
                      </span>
                    </div>
                    <div class="text-[#a1a1aa] mt-0.5 truncate" title="${esc(ag.observed)}">${esc(ag.observed)}</div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : `
          <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-4 text-center text-[#8a8a95] text-[10.5px]">
            Carregando candles de ${esc(__eqDeps.STATE.symbol)} para auditar velas...
          </div>
        `}

        <!-- LISTA "ENTRADA POR ENTRADA" DA MOEDA ATUAL (SUBIRAM SEM ENTRAR & APROVADAS) -->
        <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-2.5 space-y-2">
          <div class="flex items-center justify-between gap-1">
            <strong class="text-white text-[11px]">⚡ Entrada por Entrada (${esc(__eqDeps.STATE.symbol)})</strong>
            <span class="text-[9.5px] text-[#8a8a95]">${filteredRows.length} velas</span>
          </div>
          <div class="grid grid-cols-3 gap-1 text-[9.5px]">
            <button type="button" data-insp-flt="MISSED_AND_APPROVED"
              class="py-1 rounded-lg border font-bold ${inspectorState.entryFilter === 'MISSED_AND_APPROVED' ? 'bg-terminal-850 text-white border-terminal-700' : 'bg-terminal-900 text-[#8a8a95] border-terminal-800'}">
              Todas
            </button>
            <button type="button" data-insp-flt="MISSED_ONLY"
              class="py-1 rounded-lg border font-bold ${inspectorState.entryFilter === 'MISSED_ONLY' ? 'bg-terminal-850 text-[#f97316] border-terminal-700' : 'bg-terminal-900 text-[#8a8a95] border-terminal-800'}">
              ⛔ Subiu s/ Bot
            </button>
            <button type="button" data-insp-flt="APPROVED_ONLY"
              class="py-1 rounded-lg border font-bold ${inspectorState.entryFilter === 'APPROVED_ONLY' ? 'bg-terminal-850 text-[#00ff88] border-terminal-700' : 'bg-terminal-900 text-[#8a8a95] border-terminal-800'}">
              ✅ Entraria
            </button>
          </div>

          <div class="space-y-1.5 max-h-60 overflow-y-auto clean-scroll">
            ${filteredRows.slice(0, 22).map((r) => `
              <button type="button" data-insp-jump="${r.time}"
                class="w-full text-left p-2 rounded-xl border transition ${r.time === __eqDeps.STATE.mlSelectedTime ? 'bg-terminal-850 border-white/60' : 'bg-terminal-900 border-terminal-800 hover:border-terminal-700'} space-y-0.5 text-[10px]">
                <div class="flex items-center justify-between gap-1">
                  <span class="font-bold text-white">${fmtDtShort(r.time)} · $${(0, __eqDeps.fmtPrice)(r.price)}</span>
                  <span class="px-1.5 py-0.2 rounded text-[9px] font-extrabold ${r.approved ? 'badge-great' : 'badge-bad'}">
                    ${r.approved ? `✅ OK (${r.score})` : `⛔ ${r.vetoCount} VETO`}
                  </span>
                </div>
                <div class="flex items-center justify-between text-[9.5px]">
                  <span class="text-[#8a8a95] truncate max-w-[65%]">${esc(r.primaryVeto)}</span>
                  <strong class="${r.mfePct >= 2.0 ? 'sem-great' : 'text-[#d4d4d8]'}">+${r.mfePct}%</strong>
                </div>
              </button>
            `).join('') || '<div class="text-[10px] text-[#8a8a95] text-center py-3">Nenhuma vela neste filtro para a janela atual.</div>'}
          </div>
        </div>

        <!-- BLOCO DATASET & TREINAMENTO ML ORIGINAL PRESERVADO -->
        <div class="bg-terminal-950 border border-terminal-800 rounded-2xl p-2.5 space-y-2">
          <div class="flex items-center justify-between text-[10.5px]">
            <strong class="text-white">🧬 Dataset &amp; Modelo ML</strong>
            <span class="px-2 py-0.5 rounded bg-terminal-850 text-[#d4d4d8] border border-terminal-700 text-[9.5px]">
              ${(__eqDeps.STATE.mlDataset || []).length} (${winsDataset} Gains)
            </span>
          </div>
          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <button type="button" id="btn-side-ml-mine" class="py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold">⚡ Minerar</button>
            <button type="button" id="btn-side-ml-train" class="py-1.5 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold">🧠 Treinar ML</button>
          </div>
          ${audit ? `
            <button type="button" id="btn-side-ml-add-one" class="w-full py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold text-[10px]">
              ➕ Salvar Vela Selecionada no Dataset ML
            </button>
          ` : ''}
          <button type="button" id="btn-side-ml-open-ws" class="w-full py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-[10px]">
            🖥️ Abrir Painel Completo (Moedas × Entradas × .CSV)
          </button>
        </div>
      `;

      // Bind de Eventos da Sidebar
      document.getElementById('btn-insp-sync-cloud')?.addEventListener('click', async () => {
        await syncCloudBotTelemetry(true);
        renderMlSidebar();
        (0, __eqDeps.showToast)('☁️ Telemetria e fila real do Bot sincronizadas!', 'ok');
      });

      document.getElementById('btn-insp-toggle-click')?.addEventListener('click', () => {
        const next = !(__eqDeps.STATE.mlClickMode || inspectorState.alwaysClickInspect);
        __eqDeps.STATE.mlClickMode = next;
        inspectorState.alwaysClickInspect = next;
        saveInspectorPrefs();
        renderMlSidebar();
      });

      document.getElementById('btn-insp-coin-drawer')?.addEventListener('click', () => {
        inspectorState.showCoinDrawer = !inspectorState.showCoinDrawer;
        renderMlSidebar();
      });

      box.querySelectorAll('[data-insp-open-sym]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextSym = btn.getAttribute('data-insp-open-sym');
          if (nextSym && typeof __eqDeps.changeSymbol === 'function') {
            __eqDeps.STATE.mlSelectedTime = null;
            (0, __eqDeps.changeSymbol)(nextSym);
          }
        });
      });

      document.getElementById('btn-insp-prev-bar')?.addEventListener('click', () => {
        if (audit && audit.idx > 6 && candles[audit.idx - 1]) {
          focusChartOnCandleTime(candles[audit.idx - 1].time, null, null);
        }
      });

      document.getElementById('btn-insp-last-closed')?.addEventListener('click', () => {
        if (candles.length >= 3) {
          focusChartOnCandleTime(candles[candles.length - 2].time, null, null);
        }
      });

      document.getElementById('btn-insp-next-bar')?.addEventListener('click', () => {
        if (audit && audit.idx < candles.length - 1 && candles[audit.idx + 1]) {
          focusChartOnCandleTime(candles[audit.idx + 1].time, null, null);
        }
      });

      document.getElementById('btn-insp-plot-plan')?.addEventListener('click', () => {
        if (!audit) return;
        (0, __eqDeps.plotCustomPlanLines)(audit.plan, true, audit.decisionZone);
        (0, __eqDeps.showToast)(`📐 Níveis da vela ${fmtDtShort(audit.time)} plotados no gráfico!`, 'ok');
      });

      document.getElementById('btn-insp-toggle-12ag')?.addEventListener('click', () => {
        inspectorState.showAllAgents = !inspectorState.showAllAgents;
        saveInspectorPrefs();
        renderMlSidebar();
      });

      box.querySelectorAll('[data-insp-flt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          inspectorState.entryFilter = btn.getAttribute('data-insp-flt') || 'MISSED_AND_APPROVED';
          saveInspectorPrefs();
          renderMlSidebar();
        });
      });

      box.querySelectorAll('[data-insp-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const t = Number(btn.getAttribute('data-insp-jump') || 0);
          if (!t) return;
          const hitIdx = feats.findIndex((f) => f && f.time === t);
          const hitAudit = hitIdx >= 5 ? auditCandleBotDecision(feats, hitIdx) : null;
          focusChartOnCandleTime(t, hitAudit?.plan || null, hitAudit?.decisionZone || null);
        });
      });

      document.getElementById('btn-side-ml-mine')?.addEventListener('click', __eqDeps.autoMineCurrentChartToMl);
      document.getElementById('btn-side-ml-train')?.addEventListener('click', __eqDeps.trainLogisticMlModel);
      document.getElementById('btn-side-ml-open-ws')?.addEventListener('click', () => {
        renderMlWorkspaceModal();
        document.getElementById('ml-workspace-modal')?.classList.remove('hidden');
      });
      document.getElementById('btn-side-ml-add-one')?.addEventListener('click', () => {
        if (!audit) return;
        if (typeof __eqDeps.inspectCandleForMl === 'function') (0, __eqDeps.inspectCandleForMl)(audit.time);
        const snap = __eqDeps.STATE.mlSelectedSnapshot;
        if (!snap) return;
        __eqDeps.STATE.mlDataset = (__eqDeps.STATE.mlDataset || []).filter((d) => d.id !== snap.id);
        __eqDeps.STATE.mlDataset.push(snap);
        (0, __eqDeps.safeLsSet)(__eqDeps.ML_DATASET_KEY, __eqDeps.STATE.mlDataset);
        renderMlSidebar();
        (0, __eqDeps.showToast)('🧬 Vela salva no Dataset ML!', 'ok');
      });
    }

    function renderMlWorkspaceModal() {
      const body = document.getElementById('ml-ws-body');
      if (!body) return;

      const feats = ensureFeatureMatrixCurrent();
      const scanRows = feats.length >= 25 ? scanCoinCandidateEntries(feats) : [];
      const radarQueue = Array.isArray(inspectorState.cloudRadar?.scannedQueue) ? inspectorState.cloudRadar.scannedQueue : [];
      const ds = [...(__eqDeps.STATE.mlDataset || [])].reverse();
      const wins = ds.filter((d) => d.label === 1).length;
      const missedPumps = scanRows.filter((r) => !r.approved && r.mfePct >= 1.8).length;
      const approvedCnt = scanRows.filter((r) => r.approved).length;

      body.innerHTML = `
        <!-- SELETOR DE MODO DO WORKSPACE EXPANDIDO -->
        <div class="flex flex-wrap items-center justify-between gap-2 bg-terminal-900 border border-terminal-800 rounded-2xl p-2.5">
          <div class="flex items-center gap-1.5">
            <button type="button" data-ws-mode="BOT_AUDIT"
              class="px-3 py-1.5 rounded-xl font-extrabold text-[11px] transition ${inspectorState.wsTab === 'BOT_AUDIT' ? 'bg-white text-[#050506]' : 'bg-terminal-850 text-[#a1a1aa] border border-terminal-800'}">
              🕵️ Auditoria Bot (Moeda × Entrada)
            </button>
            <button type="button" data-ws-mode="ML_DATASET"
              class="px-3 py-1.5 rounded-xl font-extrabold text-[11px] transition ${inspectorState.wsTab === 'ML_DATASET' ? 'bg-white text-[#050506]' : 'bg-terminal-850 text-[#a1a1aa] border border-terminal-800'}">
              🧬 Dataset ML (${ds.length})
            </button>
          </div>
          <button type="button" id="btn-ws-refresh-cloud" class="px-3 py-1.5 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold text-[11px]">
            ☁️ Atualizar Fila Real da Nuvem
          </button>
        </div>

        ${inspectorState.wsTab === 'BOT_AUDIT' ? `
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3">
              <span class="text-[10px] text-[#8a8a95] block">Moeda Auditada</span>
              <strong class="text-base text-white">${esc(__eqDeps.STATE.symbol)} · ${esc(__eqDeps.STATE.tf.toUpperCase())}</strong>
            </div>
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3">
              <span class="text-[10px] text-[#8a8a95] block">Entradas Aprovadas</span>
              <strong class="text-base sem-great">${approvedCnt}</strong>
            </div>
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3">
              <span class="text-[10px] text-[#8a8a95] block">Subiram ≥ +1.8% s/ Bot</span>
              <strong class="text-base sem-warn">${missedPumps}</strong>
            </div>
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3">
              <span class="text-[10px] text-[#8a8a95] block">Fila Nuvem 24/7</span>
              <strong class="text-base text-white">${radarQueue.length} moedas</strong>
            </div>
          </div>

          ${radarQueue.length ? `
            <div class="bg-terminal-900 border border-terminal-800 rounded-2xl p-3 space-y-2">
              <strong class="text-white text-xs block">☁️ Fila Moeda por Moeda na Nuvem (Toque para abrir e inspecionar as velas)</strong>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                ${radarQueue.map((q) => `
                  <button type="button" data-ws-open-coin="${esc(q.symbol)}"
                    class="text-left p-2.5 rounded-xl bg-terminal-950 border ${q.symbol === __eqDeps.STATE.symbol ? 'border-white' : 'border-terminal-800 hover:border-terminal-700'} space-y-1">
                    <div class="flex items-center justify-between">
                      <strong class="text-white">${esc(q.symbol)} <span class="text-[#8a8a95] text-[10px]">${esc(q.phase || '')}</span></strong>
                      <span class="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${q.verdict === 'APPROVED' ? 'badge-great' : 'badge-bad'}">${esc(q.verdict)}</span>
                    </div>
                    <div class="text-[10px] text-[#f97316] truncate">${esc(q.vetoReason || '')}</div>
                    <div class="text-[9.5px] text-[#8a8a95]">Score ${q.score ?? '--'} · OI ${q.oiEff ?? '--'} · TPS ${q.tpsRatio ?? '--'}x · Taker ${q.takerRatio ?? '--'}</div>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div class="bg-terminal-900 border border-terminal-800 rounded-2xl overflow-hidden">
            <div class="px-3.5 py-2.5 bg-terminal-950 border-b border-terminal-800 flex items-center justify-between">
              <strong class="text-white text-xs">⚡ Entrada por Entrada em ${esc(__eqDeps.STATE.symbol)} (Toque em qualquer linha para abrir a vela no gráfico)</strong>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-[11px] tabular-nums">
                <thead>
                  <tr class="border-b border-terminal-800 bg-terminal-950/70 text-[#8a8a95] text-[10px]">
                    <th class="py-2.5 px-3">Data / Hora</th>
                    <th class="py-2.5 px-2.5">Preço</th>
                    <th class="py-2.5 px-2.5">Veredito do Bot</th>
                    <th class="py-2.5 px-2.5">Motivo Exato / Engine</th>
                    <th class="py-2.5 px-3 text-right">Onda Pós-Vela</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-terminal-800/70">
                  ${scanRows.map((r) => `
                    <tr data-ws-jump-time="${r.time}" class="hover:bg-terminal-850 cursor-pointer transition">
                      <td class="py-2 px-3 text-white font-bold">${fmtDtShort(r.time)}</td>
                      <td class="py-2 px-2.5 text-[#e4e4e7]">$${(0, __eqDeps.fmtPrice)(r.price)}</td>
                      <td class="py-2 px-2.5">
                        <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${r.approved ? 'badge-great' : 'badge-bad'}">
                          ${r.approved ? `✅ ENTRARIA (${r.score})` : `⛔ VETADA (${r.vetoCount})`}
                        </span>
                      </td>
                      <td class="py-2 px-2.5 ${r.approved ? 'sem-good' : 'text-[#f97316]'}">${esc(r.approved ? r.engineName : r.primaryVeto)}</td>
                      <td class="py-2 px-3 text-right font-extrabold ${r.mfePct >= 2.0 ? 'sem-great' : 'text-white'}">+${r.mfePct}% (${(0, __eqDeps.fmtSigned)(r.mfeRoePct, 0, '% 10x')})</td>
                    </tr>
                  `).join('') || '<tr><td colspan="5" class="py-6 text-center text-[#8a8a95]">Nenhuma tentativa detectada nesta janela.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        ` : `
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3"><span class="text-[10px] text-[#8a8a95] block">Total de Velas</span><strong class="text-base text-white">${ds.length}</strong></div>
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3"><span class="text-[10px] text-[#8a8a95] block">Explosões (Label 1)</span><strong class="text-base sem-great">${wins}</strong></div>
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3"><span class="text-[10px] text-[#8a8a95] block">Acurácia Modelo</span><strong class="text-base ${__eqDeps.STATE.mlModel ? (0, __eqDeps.winRateToneText)(__eqDeps.STATE.mlModel.accuracy) : 'sem-neutral'}">${__eqDeps.STATE.mlModel ? `${__eqDeps.STATE.mlModel.accuracy}%` : 'Não treinado'}</strong></div>
            <div class="bg-terminal-900 border border-terminal-800 rounded-xl p-3 flex items-center justify-between">
              <span class="text-[10px] text-[#8a8a95]">Limpar Dataset</span>
              <button type="button" id="btn-ml-ws-clear" class="px-2.5 py-1 rounded-lg badge-bad font-bold text-[11px]">🗑️ Limpar</button>
            </div>
          </div>

          <div class="bg-terminal-900 border border-terminal-800 rounded-2xl overflow-hidden">
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-[11px] tabular-nums">
                <thead>
                  <tr class="border-b border-terminal-800 bg-terminal-950 text-[#8a8a95] text-[10px]">
                    <th class="py-2.5 px-3">Ativo / TF</th>
                    <th class="py-2.5 px-2.5">Data</th>
                    <th class="py-2.5 px-2.5">TPS / CVD / BTC</th>
                    <th class="py-2.5 px-2.5">Range / RSI</th>
                    <th class="py-2.5 px-2.5">Onda Pós (MFE)</th>
                    <th class="py-2.5 px-3 text-right">Rótulo ML</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-terminal-800/70">
                  ${ds.slice(0, 80).map((d) => `
                    <tr>
                      <td class="py-2 px-3 font-bold text-white">${esc(d.symbol)} <span class="text-[#8a8a95]">${esc(String(d.tf || '').toUpperCase())}</span></td>
                      <td class="py-2 px-2.5 text-[#8a8a95]">${new Date(d.time * 1000).toLocaleString('pt-BR')}</td>
                      <td class="py-2 px-2.5">${d.tpsJump}x · ${(0, __eqDeps.fmtSigned)(d.cvdPct, 1, '%')} · ${(0, __eqDeps.fmtSigned)(d.expBtc, 1)}</td>
                      <td class="py-2 px-2.5">R${d.rangeLvl} · RSI ${d.rsi}</td>
                      <td class="py-2 px-2.5 sem-great font-bold">+${d.mfePct}% (${d.mfeR}R)</td>
                      <td class="py-2 px-3 text-right font-extrabold ${d.label ? 'sem-great' : 'sem-bad'}">${d.label ? '1 (GAIN)' : '0 (STOP)'}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="6" class="py-6 text-center text-[#8a8a95]">Clique em "⚡ Auto-Minerar" acima para popular o Dataset!</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `}
      `;

      body.querySelectorAll('[data-ws-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          inspectorState.wsTab = btn.getAttribute('data-ws-mode') || 'BOT_AUDIT';
          renderMlWorkspaceModal();
        });
      });

      document.getElementById('btn-ws-refresh-cloud')?.addEventListener('click', async () => {
        await syncCloudBotTelemetry(true);
        renderMlWorkspaceModal();
        renderMlSidebar();
        (0, __eqDeps.showToast)('☁️ Fila da nuvem atualizada!', 'ok');
      });

      body.querySelectorAll('[data-ws-open-coin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextSym = btn.getAttribute('data-ws-open-coin');
          document.getElementById('ml-workspace-modal')?.classList.add('hidden');
          if (nextSym && typeof __eqDeps.changeSymbol === 'function') {
            __eqDeps.STATE.mlSelectedTime = null;
            (0, __eqDeps.changeSymbol)(nextSym);
            (0, __eqDeps.activateSidebarTab)('ml', false);
          }
        });
      });

      body.querySelectorAll('[data-ws-jump-time]').forEach((tr) => {
        tr.addEventListener('click', () => {
          const t = Number(tr.getAttribute('data-ws-jump-time') || 0);
          document.getElementById('ml-workspace-modal')?.classList.add('hidden');
          if (!t) return;
          (0, __eqDeps.activateSidebarTab)('ml', false);
          const hitIdx = feats.findIndex((f) => f && f.time === t);
          const hitAudit = hitIdx >= 5 ? auditCandleBotDecision(feats, hitIdx) : null;
          focusChartOnCandleTime(t, hitAudit?.plan || null, hitAudit?.decisionZone || null);
        });
      });

      document.getElementById('btn-ml-ws-clear')?.addEventListener('click', () => {
        __eqDeps.STATE.mlDataset = [];
        __eqDeps.STATE.mlModel = null;
        (0, __eqDeps.safeLsSet)(__eqDeps.ML_DATASET_KEY, []);
        (0, __eqDeps.safeLsSet)(__eqDeps.ML_MODEL_KEY, null);
        renderMlWorkspaceModal();
        renderMlSidebar();
        (0, __eqDeps.showToast)('🗑️ Dataset ML limpo.', 'info');
      });
    }

    function exportMlDataset(format) {
      if (!(__eqDeps.STATE.mlDataset || []).length) {
        (0, __eqDeps.showToast)('Dataset vazio. Mine o gráfico primeiro.', 'info');
        return;
      }
      let content = '';
      let mime = 'application/json';
      let ext = 'json';
      if (format === 'csv') {
        const hdr = ['id', 'symbol', 'tf', 'time', 'price', 'rsi', 'tpsJump', 'cvdPct', 'expBtc', 'rangeLvl', 'mfePct', 'mfeR', 'maeR', 'label'];
        const rows = __eqDeps.STATE.mlDataset.map((d) => hdr.map((k) => d[k]).join(','));
        content = '\uFEFF' + [hdr.join(','), ...rows].join('\n');
        mime = 'text/csv;charset=utf-8;';
        ext = 'csv';
      } else {
        content = JSON.stringify({ model: __eqDeps.STATE.mlModel, count: __eqDeps.STATE.mlDataset.length, dataset: __eqDeps.STATE.mlDataset }, null, 2);
      }
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `encryptos_ml_candles_${Date.now()}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    }

    root.EncryptosCandleBotInspector = {
      VERSION: '5.2.0',
      syncCloudBotTelemetry,
      auditCandleAtTime: (tsSec) => {
        const feats = ensureFeatureMatrixCurrent();
        const idx = feats.findIndex((f) => f && f.time === Number(tsSec));
        return idx >= 5 ? auditCandleBotDecision(feats, idx) : null;
      },
      scanCurrentCoin: () => scanCoinCandidateEntries(ensureFeatureMatrixCurrent())
    };

    return { renderMlSidebar, renderMlWorkspaceModal, exportMlDataset };
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);

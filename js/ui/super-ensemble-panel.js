/**
 * ENCRYPTOS QUANT v5 — SUPER PAINEL UNIFICADO v1.4.0 (3 GAVETAS OPERACIONAIS + RESGATE ANTI-NULL + VETO FACA CAINDO)
 * Arquivo Oficial: js/ui/super-ensemble-panel.js (v1.4.0)
 * Global / Node:   window.EncryptosSuperEnsemble
 * Padrão UMD / IIFE Zero-Build • 100% Safari iOS Safe • Stealth Carbono + Escala Semântica 5 Níveis
 *
 * O que mudou na v1.4.0:
 *  1. DIVISÃO EXATA NAS 3 GAVETAS OPERACIONAIS (SEM ESCONDER MOEDAS RESPIRANDO NO 5M):
 *     - 🚀 E1_WAVE_START (Começo da Onda): Acumulação primária MTF R3–R5 acordando na raiz (ex: EULUSDT);
 *     - 🔄 E2_PULLBACK (Em Pullback / Reload): Tendência ativa descansando RSI 38–62 na EMA 21/29 (ex: SKYAIUSDT / INITUSDT);
 *     - 🎯 E3_NEW_OPPORTUNITY (Nova Oportunidade / 2ª Onda): Pós-1º tiro que corrigiu e montou nova caixa 15m/1h R3–R5 p/ romper LTB (ex: POWERUSDT / RIVERUSDT -> EDENUSDT);
 *  2. SEPARAÇÃO CLARA ENTRE "🟢 GATILHO ACESO" vs. "🟡 ARMANDO NA BASE":
 *     Mostra moedas preparando estrutura 2 a 5 velas antes do estouro, mas SÓ libera execução automática
 *     no Paper Bot quando o gatilho real de candles + Tridente acende (zero entrada prematura!).
 *  3. CÁLCULO FIEL DE HFT SEM 30M + RESGATE AUTOMÁTICO DE PERP-ONLY COM EXP=NULL:
 *     Calcula aceleração real via trades_minute:1m/5m contra a média diária (trades:1D / 86400), lê trades_level
 *     multi-TF (1m/5m/15m/1h) e resgata moedas Alpha/Perp-Only mesmo quando coladas antes da hidratação do eAssets.
 *  4. DUPLO VETO RIGOROSO (FACA CAINDO + MOEDA ZUMBI):
 *     Bloqueia 100% das moedas frias/zumbis (< 180 trades/min) e falsas caixas em queda (LSR >= 1.85 c/ OI/BTC saindo, ex: EVAA/ZEC).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosSuperEnsemble = api;
  if (typeof window !== 'undefined') window.EncryptosSuperEnsemble = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.4.0';
  var ROUNDTRIP_COST = 0.0015;
  var STYLE_ID = 'eq-super-ensemble-style-v14';
  var HOST_ID = 'eq-super-ensemble-host';

  var LS_PREFS_KEY = 'eq5_super_ensemble_prefs_v1';
  var LS_C3_KEY = 'eq5_curadoria_c3_list_v1';
  var LS_ONBOARD_KEY = 'eq5_binance_onboard_dates_v1';
  var LS_ALPHA_REG_KEY = 'eq5_binance_alpha_registry_v1';
  var LS_ALPHA_MANUAL_KEY = 'eq5_binance_alpha_manual_v1';
  var LS_PREV_EB5_KEY = 'eq5_super_prev_eb5_v1';
  var LS_CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var LS_CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var ALPHA_TTL_MS = 6 * 60 * 60 * 1000;

  var NO_SURF_SYMBOLS = {
    BTCUSDT: 1, ETHUSDT: 1, XAUTUSDT: 1, PAXGUSDT: 1, USDCUSDT: 1,
    FDUSDUSDT: 1, BUSDUSDT: 1, TUSDUSDT: 1, USDPUSDT: 1, DAIUSDT: 1,
    EURUSDT: 1, BTCDOMUSDT: 1, DEFIUSDT: 1, ALLUSDT: 1, BTCDOM: 1
  };

  var LEGACY_NON_ALPHA_BASES = {
    BTC: 1, ETH: 1, BNB: 1, SOL: 1, XRP: 1, ADA: 1, DOGE: 1, TRX: 1, AVAX: 1, LINK: 1,
    DOT: 1, MATIC: 1, POL: 1, LTC: 1, BCH: 1, SHIB: 1, UNI: 1, ATOM: 1, XLM: 1, ETC: 1,
    FIL: 1, HBAR: 1, ICP: 1, APT: 1, ARB: 1, OP: 1, NEAR: 1, VET: 1, MKR: 1, AAVE: 1,
    GRT: 1, ALGO: 1, SAND: 1, MANA: 1, AXS: 1, EOS: 1, THETA: 1, XTZ: 1, EGLD: 1, FLOW: 1,
    CHZ: 1, CRV: 1, SNX: 1, COMP: 1, ZEC: 1, DASH: 1, NEO: 1, IOTA: 1, KAVA: 1, RUNE: 1,
    INJ: 1, SUI: 1, SEI: 1, TIA: 1, FET: 1, RNDR: 1, RENDER: 1, WLD: 1, PEPE: 1, BONK: 1,
    FLOKI: 1, WIF: 1, ORDI: 1, STX: 1, IMX: 1, GALA: 1, LDO: 1, DYDX: 1, GMX: 1, PENDLE: 1,
    ENA: 1, JUP: 1, PYTH: 1, JTO: 1, STRK: 1, ZK: 1, TON: 1, NOT: 1, JASMY: 1, ENS: 1
  };

  var ENGINE_CATALOG = {
    E1_BOX_IGNITION: { id: 'E1_BOX_IGNITION', code: 'ENGINE 1', bucket: 'E1_WAVE_START', icon: '🚀', shortName: 'E1 · Começo da Onda' },
    E2_RELOAD_INCUBATOR: { id: 'E2_RELOAD_INCUBATOR', code: 'ENGINE 2', bucket: 'E2_PULLBACK', icon: '🔄', shortName: 'E2 · Em Pullback / Reload' },
    E3_SWEEP_LTB: { id: 'E3_SWEEP_LTB', code: 'ENGINE 3', bucket: 'E3_NEW_OPPORTUNITY', icon: '🎯', shortName: 'E3 · Nova Oportunidade (2ª Onda)' }
  };

  var BUCKET_META = {
    ALL: { id: 'ALL', icon: '🌐', label: 'Todas as 3 Gavetas' },
    E1_WAVE_START: { id: 'E1_WAVE_START', engineKey: 'E1_BOX_IGNITION', icon: '🚀', label: 'Começo da Onda', shortTag: '🚀 Começo Onda' },
    E2_PULLBACK: { id: 'E2_PULLBACK', engineKey: 'E2_RELOAD_INCUBATOR', icon: '🔄', label: 'Em Pullback', shortTag: '🔄 Em Pullback' },
    E3_NEW_OPPORTUNITY: { id: 'E3_NEW_OPPORTUNITY', engineKey: 'E3_SWEEP_LTB', icon: '🎯', label: 'Nova Oportunidade', shortTag: '🎯 Nova Oport.' }
  };

  var SUBBOT_META = [
    { id: 'G1', label: 'G1 · Acumulação', rule: 'Trava no BTC Reset' },
    { id: 'G2', label: 'G2 · Médias EMA', rule: 'Trava no BTC Reset' },
    { id: 'G3', label: 'G3 · Top 20 Pós-Reset', rule: 'Aguarda fim do Reset' },
    { id: 'G4', label: 'G4 · Reload Top 10', rule: 'Trava se BTC <= -1%/30m' },
    { id: 'G5', label: 'G5 · Alpha Anti-Reset', rule: 'Livre p/ Alpha desacoplada' },
    { id: 'G6', label: 'G6 · Fundo Comprimido', rule: 'Regra própria R4/R5' },
    { id: 'G7', label: 'G7 · Long Hunter F4', rule: 'Recusa se BTC cair 1h' },
    { id: 'G8', label: 'G8 · Virada LTB', rule: 'Trava só em Reset confirmado' }
  ];

  var klineCache = new Map();
  var paperUnavailableUntil = 0;
  var top5AuditCache = new Map();

  var state = {
    open: true,
    unifiedCleanMode: true,
    onlyBinanceAlpha: false,
    activeBucketFilter: 'ALL', // 'ALL' | 'E1_WAVE_START' | 'E2_PULLBACK' | 'E3_NEW_OPPORTUNITY'
    tf: '15m',
    enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
    alphaRegistry: {
      loaded: false, loading: false, updatedAt: 0, source: 'init',
      officialBases: {}, perpOnlySyms: {}, alphaSubTypeSyms: {}, onboardMap: {}, manualAlphaMap: {}
    },
    alphaActiveInUniverse: 0,
    prevEb5Map: {},
    flippedTsMap: {},
    universeCount: 0,
    triadAliveCount: 0,
    armingCount: 0,
    mtfCauseCount: 0,
    falseMoveVetoCount: 0,
    nonAlphaSkippedCount: 0,
    bucketCounts: { E1_WAVE_START: 0, E2_PULLBACK: 0, E3_NEW_OPPORTUNITY: 0 },
    btcRegime: null,
    liq24x7: null,
    brain16d: null,
    allQualified: [],
    top10: [],
    top5Audited: [],
    auditingTop5: false,
    lastAuditKey: '',
    lastAuditTs: 0,
    pendingManual: new Set()
  };

  function lsGet(k, fb) { try { return (typeof localStorage !== 'undefined' && localStorage.getItem(k)) ? JSON.parse(localStorage.getItem(k)) : fb; } catch (_) { return fb; } }
  function lsSet(k, v) { try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function normSym(raw) { var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); return s ? (/(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : s + 'USDT') : ''; }
  function shortSym(sym) { return String(sym || '').replace(/(USDT|USDC|BUSD|FDUSD)$/, ''); }
  function cleanBaseToken(sym) { return shortSym(sym).replace(/^(1000000|100000|10000|1000|100)/, ''); }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (v === null || v === undefined || v === '') return d;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function clamp(v, lo, hi) { var n = Number(v); return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n)); }
  function fmtPx(p) { var n = Number(p); return (!Number.isFinite(n) || n <= 0) ? '--' : (n >= 10000 ? n.toFixed(1) : n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n >= 0.01 ? n.toFixed(5) : n.toFixed(6)); }
  function fmtSigned(v, d, suf) { var n = Number(v); return !Number.isFinite(n) ? '--' : ((n >= 0 ? '+' : '') + n.toFixed(d === undefined ? 1 : d) + (suf || '')); }
  function scoreBadgeClass(sc) { var n = Number(sc) || 0; return n >= 76 ? 'badge-great' : n >= 64 ? 'badge-good' : n >= 52 ? 'badge-neutral' : n >= 40 ? 'badge-warn' : 'badge-bad'; }

  function loadPrefs() {
    var p = lsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {
      if (typeof p.open === 'boolean') state.open = p.open;
      if (typeof p.unifiedCleanMode === 'boolean') state.unifiedCleanMode = p.unifiedCleanMode;
      if (typeof p.onlyBinanceAlpha === 'boolean') state.onlyBinanceAlpha = p.onlyBinanceAlpha;
      if (p.activeBucketFilter && BUCKET_META[p.activeBucketFilter]) state.activeBucketFilter = p.activeBucketFilter;
      if (p.tf && ['5m', '15m', '1h'].indexOf(p.tf) !== -1) state.tf = p.tf;
      if (p.enabledBots && typeof p.enabledBots === 'object') state.enabledBots = Object.assign({}, state.enabledBots, p.enabledBots);
    }
    var prevEb = lsGet(LS_PREV_EB5_KEY, null); if (prevEb && typeof prevEb === 'object') state.prevEb5Map = prevEb;
    var manAlpha = lsGet(LS_ALPHA_MANUAL_KEY, null); if (manAlpha && typeof manAlpha === 'object') state.alphaRegistry.manualAlphaMap = manAlpha;
    var cachedAlpha = lsGet(LS_ALPHA_REG_KEY, null); if (cachedAlpha && cachedAlpha.updatedAt) hydrateAlphaRegistry(cachedAlpha, 'local-cache');
  }

  function savePrefs() {
    lsSet(LS_PREFS_KEY, {
      open: state.open, unifiedCleanMode: state.unifiedCleanMode,
      onlyBinanceAlpha: state.onlyBinanceAlpha, activeBucketFilter: state.activeBucketFilter,
      tf: state.tf, enabledBots: state.enabledBots
    });
  }

  function toast(msg, tone) {
    if (root && typeof root.showToast === 'function') {
      try { root.showToast(msg, tone === 'err' ? 'error' : (tone === 'warn' ? 'warning' : 'success')); return; } catch (_) {}
    }
    if (typeof document === 'undefined' || !document.body) return;
    var el = document.getElementById('eq-se-toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'eq-se-toast';
      el.style.cssText = 'position:fixed;top:64px;right:14px;z-index:99999;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.85);pointer-events:none;transition:opacity .2s;max-width:90vw;';
      document.body.appendChild(el);
    }
    el.style.color = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.style.borderColor = el.style.color; el.textContent = msg; el.style.opacity = '1';
    clearTimeout(el.__t); el.__t = setTimeout(function () { el.style.opacity = '0'; }, 3200);
  }

  function calcEmaSeries(arr, period) {
    var n = Array.isArray(arr) ? arr.length : 0, out = new Array(n).fill(0);
    if (!n) return out;
    var k = 2 / (period + 1), prev = Number(arr[0]) || 0; out[0] = prev;
    for (var i = 1; i < n; i++) { var v = Number(arr[i]); prev = Number.isFinite(v) ? (v * k + prev * (1 - k)) : prev; out[i] = prev; }
    return out;
  }

  function summarizeMacroTrend(candles, timeframe) {
    var closed = Array.isArray(candles) && candles.length > 1 ? candles.slice(0, -1) : [];
    if (closed.length < 25) return { timeframe: timeframe, bias: 'UNAVAILABLE', bars: closed.length, closeVsEmaPct: null, emaSlopePct: null };
    var closes = closed.map(function (c) { return Number(c.close); });
    var ema = calcEmaSeries(closes, 21), last = closes.length - 1, prior = Math.max(0, last - 4);
    var close = closes[last], emaNow = ema[last], emaPrior = ema[prior];
    var distance = emaNow > 0 ? ((close - emaNow) / emaNow) * 100 : 0;
    var slope = emaPrior > 0 ? ((emaNow - emaPrior) / emaPrior) * 100 : 0;
    var bias = distance > 0.15 && slope > 0.02 ? 'LONG' : (distance < -0.15 && slope < -0.02 ? 'SHORT' : 'NEUTRAL');
    return { timeframe: timeframe, bias: bias, bars: closed.length, closeVsEmaPct: Number(distance.toFixed(2)), emaSlopePct: Number(slope.toFixed(3)) };
  }

  function calcAtr14(candles, endIdx) {
    if (!Array.isArray(candles) || candles.length < 3) return 0;
    var last = Math.min(candles.length - 1, Math.max(1, endIdx === undefined ? candles.length - 1 : endIdx));
    var atr = Math.max(1e-12, candles[0].high - candles[0].low);
    for (var i = 1; i <= last; i++) {
      var c = candles[i], pc = candles[i - 1].close;
      var tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
      atr = i < 14 ? ((atr * i + tr) / (i + 1)) : ((atr * 13 + tr) / 14);
    }
    return atr;
  }

  function getFbConn() {
    var cfg = (root && root.EncryptosCloudSync && root.EncryptosCloudSync.getConfig && root.EncryptosCloudSync.getConfig()) || lsGet(LS_CLOUD_CFG_KEY, {}) || {};
    var url = String(cfg.dbUrl || cfg.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) url = DEFAULT_FB_URL;
    return { url: url, sec: String(cfg.authSecret || cfg.secret || cfg.auth || '').trim(), enabled: cfg.enabled !== false };
  }

  async function fbJson(pathName, method, body) {
    if (typeof fetch !== 'function') return null;
    var conn = getFbConn(); if (!conn.enabled) return null;
    var authQ = conn.sec ? ('?auth=' + encodeURIComponent(conn.sec)) : '';
    try {
      var opts = { method: method || 'GET', cache: 'no-store', headers: { Accept: 'application/json' } };
      if (body !== undefined && body !== null && opts.method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
      var r = await fetch(conn.url + '/encryptos_v5/' + String(pathName || '').replace(/^\/+/, '') + '.json' + authQ, opts);
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }

  /* =========================================================================
   * 1. DETECTOR TRIPLO BINANCE ALPHA (OFICIAL + PERP-ONLY SEM SPOT + FIREBASE)
   * ========================================================================= */
  function hydrateAlphaRegistry(pkg, srcTag) {
    if (!pkg || typeof pkg !== 'object') return false;
    var reg = state.alphaRegistry, count = 0;
    var fill = function (src, dest, isBase) {
      if (Array.isArray(src)) src.forEach(function (x) { var v = isBase ? String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '') : normSym(x); if (v) { dest[v] = 1; count++; } });
      else if (src && typeof src === 'object') Object.keys(src).forEach(function (x) { if (src[x]) { var v = isBase ? x.toUpperCase() : normSym(x); dest[v] = 1; count++; } });
    };
    fill(pkg.officialBases, reg.officialBases, true);
    fill(pkg.perpOnlySyms, reg.perpOnlySyms, false);
    fill(pkg.alphaSubTypeSyms, reg.alphaSubTypeSyms, false);
    if (pkg.onboardMap && typeof pkg.onboardMap === 'object') Object.assign(reg.onboardMap, pkg.onboardMap);
    if (count > 0) { reg.loaded = true; reg.updatedAt = Number(pkg.updatedAt || Date.now()); reg.source = srcTag || pkg.source || 'synced'; return true; }
    return false;
  }

  async function ensureBinanceAlphaRegistryLoaded(forceRefresh) {
    var reg = state.alphaRegistry;
    if (reg.loading) return reg;
    if (!forceRefresh && reg.loaded && (Date.now() - reg.updatedAt) < ALPHA_TTL_MS) return reg;
    if (typeof fetch !== 'function') return reg;

    reg.loading = true;
    try {
      var fbPair = await Promise.all([fbJson('binance_alpha_registry', 'GET'), fbJson('telegram_cloud_config', 'GET')]);
      var cloudReg = fbPair[0], cloudCfg = fbPair[1];
      if (cloudCfg && root && root.EncryptosEngineControl) root.EncryptosEngineControl.applyRemote(cloudCfg);
      if (cloudCfg && typeof cloudCfg.onlyBinanceAlpha === 'boolean') { state.onlyBinanceAlpha = cloudCfg.onlyBinanceAlpha; savePrefs(); }
      if (cloudReg && hydrateAlphaRegistry(cloudReg, 'firebase-cloud') && !forceRefresh && (Date.now() - reg.updatedAt) < ALPHA_TTL_MS) return reg;

      var exPair = await Promise.all([
        fetch('https://fapi.binance.com/fapi/v1/exchangeInfo').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch('https://data-api.binance.vision/api/v3/exchangeInfo').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      ]);
      var fapiInfo = exPair[0], spotInfo = exPair[1], spotBases = {};
      if (spotInfo && Array.isArray(spotInfo.symbols)) {
        spotInfo.symbols.forEach(function (s) {
          if (s && s.status === 'TRADING' && (s.quoteAsset === 'USDT' || s.quoteAsset === 'USDC')) {
            var b = String(s.baseAsset || '').toUpperCase().replace(/^(1000000|100000|10000|1000|100)/, '');
            if (b) spotBases[b] = 1;
          }
        });
      }
      if (fapiInfo && Array.isArray(fapiInfo.symbols)) {
        var onboardSave = {};
        fapiInfo.symbols.forEach(function (s) {
          if (!s || s.status !== 'TRADING' || s.contractType !== 'PERPETUAL' || s.quoteAsset !== 'USDT') return;
          var sym = normSym(s.symbol), cleanBase = cleanBaseToken(sym);
          if (Number(s.onboardDate) > 0) { reg.onboardMap[sym] = Number(s.onboardDate); onboardSave[sym] = Number(s.onboardDate); }
          if (Object.keys(spotBases).length > 50 && !spotBases[cleanBase] && !LEGACY_NON_ALPHA_BASES[cleanBase]) reg.perpOnlySyms[sym] = 1;
          var subT = Array.isArray(s.underlyingSubType) ? s.underlyingSubType.join(',').toUpperCase() : '';
          if (subT && /(ALPHA|PRE|MEME|SEED|NEW)/i.test(subT) && !LEGACY_NON_ALPHA_BASES[cleanBase]) reg.alphaSubTypeSyms[sym] = 1;
        });
        if (Object.keys(onboardSave).length > 20) lsSet(LS_ONBOARD_KEY, { ts: Date.now(), map: onboardSave });
      }

      var alphaUrls = [
        'https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list',
        'https://web3.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list'
      ];
      for (var ai = 0; ai < alphaUrls.length; ai++) {
        try {
          var ar = await fetch(alphaUrls[ai]);
          if (ar && ar.ok) {
            var aj = await ar.json(), list = Array.isArray(aj && aj.data) ? aj.data : [];
            if (list.length > 0) {
              list.forEach(function (it) {
                var s1 = String((it && (it.cexCoinName || it.symbol)) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                var s2 = String((it && it.symbol) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
                if (s1 && !LEGACY_NON_ALPHA_BASES[s1]) reg.officialBases[s1] = 1;
                if (s2 && !LEGACY_NON_ALPHA_BASES[s2]) reg.officialBases[s2] = 1;
              });
              break;
            }
          }
        } catch (_) {}
      }

      if (Object.keys(reg.perpOnlySyms).length > 0 || Object.keys(reg.officialBases).length > 0) {
        reg.loaded = true; reg.updatedAt = Date.now();
        reg.source = Object.keys(reg.officialBases).length > 0 ? 'bapi-alpha+fapi' : 'fapi-perponly';
        var compactSave = { updatedAt: reg.updatedAt, source: reg.source, officialBases: Object.keys(reg.officialBases), perpOnlySyms: Object.keys(reg.perpOnlySyms), alphaSubTypeSyms: Object.keys(reg.alphaSubTypeSyms) };
        lsSet(LS_ALPHA_REG_KEY, compactSave);
        if (!cloudReg || !cloudReg.updatedAt || (Object.keys(reg.officialBases).length > ((cloudReg.officialBases && cloudReg.officialBases.length) || 0))) {
          fbJson('binance_alpha_registry', 'PUT', compactSave);
        }
      }
    } finally { reg.loading = false; }
    return reg;
  }

  function classifyBinanceAlphaCoin(sym, oiUsdHint, onboardMapFallback, hasNullExpHint) {
    var cleanSym = normSym(sym);
    if (!cleanSym || NO_SURF_SYMBOLS[cleanSym]) return { isAlpha: false, badge: '' };
    var base = cleanBaseToken(cleanSym), reg = state.alphaRegistry;
    if (reg.manualAlphaMap && reg.manualAlphaMap[cleanSym] === true) return { isAlpha: true, isPerpOnly: true, badge: '🟡 ALPHA★' };
    if (reg.manualAlphaMap && reg.manualAlphaMap[cleanSym] === false) return { isAlpha: false, badge: '' };
    if (LEGACY_NON_ALPHA_BASES[base]) return { isAlpha: false, badge: '' };

    var isOfficial = Boolean(reg.officialBases[base] || reg.officialBases[shortSym(cleanSym)]);
    var isPerpOnly = Boolean(reg.perpOnlySyms[cleanSym] || hasNullExpHint);
    var isSubAlpha = Boolean(reg.alphaSubTypeSyms[cleanSym]);
    var onboardTs = Number(reg.onboardMap[cleanSym] || (onboardMapFallback && onboardMapFallback[cleanSym]) || 0);
    var ageDays = onboardTs > 0 ? Math.floor((Date.now() - onboardTs) / 86400000) : null;
    var isFreshGrad = ageDays !== null && ageDays >= 0 && ageDays <= 150 && (oiUsdHint <= 0 || oiUsdHint <= 32e6);

    if (isOfficial && isPerpOnly) return { isAlpha: true, isPerpOnly: true, ageDays: ageDays, badge: '🟡 ALPHA·PERP' };
    if (isOfficial) return { isAlpha: true, isPerpOnly: false, ageDays: ageDays, badge: '🟡 ALPHA' };
    if (isPerpOnly) return { isAlpha: true, isPerpOnly: true, ageDays: ageDays, badge: '🟡 ALPHA·PERP' };
    if (isSubAlpha || isFreshGrad) return { isAlpha: true, isPerpOnly: false, ageDays: ageDays, badge: '🟡 ALPHA·NEW' };
    if (!reg.loaded && oiUsdHint > 0 && oiUsdHint <= 18e6) return { isAlpha: true, isPerpOnly: false, ageDays: ageDays, badge: '🟡 ALPHA~' };
    return { isAlpha: false, isPerpOnly: false, ageDays: ageDays, badge: '' };
  }

  /* =========================================================================
   * 2. INGESTÃO UNIFICADA (PASS-THROUGH F1 COPY + MATRIZ + COLAGEM DIRETA)
   * ========================================================================= */
  function collectUnified500Map(explicitBatch) {
    var batch = explicitBatch || (root && root.__ENCRYPTOS_CLOUD_LATEST__) ||
      (root && root.EncryptosCloudSync && root.EncryptosCloudSync.getLatestBatch && root.EncryptosCloudSync.getLatestBatch()) ||
      lsGet(LS_CLOUD_LATEST_KEY, null) || {};
    var out = {}, curated = (batch && (batch.coins || batch.data)) || {};
    var directBySymbol = {};
    var readRanges = root?.EncryptosE123Decision?.readEassetsRangeLevels;
    var rankOrd = 0;
    Object.keys(curated).forEach(function (k) {
      var sym = normSym(k);
      if (sym && sym.length >= 5 && curated[k] && typeof curated[k] === 'object' && !Array.isArray(curated[k])) {
        rankOrd++;
        directBySymbol[sym] = curated[k];
        out[sym] = Object.assign({ __panelRank: curated[k].__panelRank || rankOrd }, curated[k], {
          __paperInputs: root?.EncryptosE123Decision?.readPaperInputs?.(curated[k],batch.ts),
          __eassetsRangeLevels: curated[k].__eassetsRangeLevels ?? readRanges?.(curated[k])
        });
      }
    });

    var mat = batch && batch.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
      var idx = {}; for (var i = 0; i < mat.cols.length; i++) idx[mat.cols[i]] = i;
      var g = function (arr, col, fb) { var p = idx[col]; return (p !== undefined && p < arr.length && Number.isFinite(Number(arr[p]))) ? Number(arr[p]) : fb; };
      var colMap = {
        p: 'price', c1d: 'price_change:1D', oi5: 'oi:5m', oiTr5: 'oi_trend:5m', oiTr4h: 'oi_trend:4h',
        lsr5: 'lsr:5m', lsrTr5: 'lsr_trend:5m', lsrTr4h: 'lsr_trend:4h', tps1: 'trades_second:1m',
        tps5: 'trades_second:5m', tps30: 'trades_second:30m', tpsR: '__tpsRatio', tl1: 'trades_level:1m', tl5: 'trades_level:5m',
        e1: 'exp:1m', e5: 'exp:5m', e15: 'exp:15m', e1h: 'exp:1h', e4h: 'exp:4h',
        eb1: 'exp_btc:1m', eb5: 'exp_btc:5m', eb15: 'exp_btc:15m', eb1h: 'exp_btc:1h', eb4h: 'exp_btc:4h',
        rsi1: 'rsi:1m', rsi5: 'rsi:5m', rsi15: 'rsi:15m',
        rng5: 'range_level:5m', rng15: 'range_level:15m', rng1h: 'range_level:1h', rng4h: 'range_level:4h',
        em5: 'ema_trend:5m', em1h: 'ema_trend:1h', stg: '__stage', stgSc: '__stageScore', sc4p: '__classic4P'
      };
      Object.keys(mat.rows).forEach(function (rawK) {
        var row = mat.rows[rawK]; if (!Array.isArray(row) || !row.length) return;
        var sym = normSym(rawK), px = g(row, 'p', 0); if (!sym || px <= 0) return;
        if (!out[sym]) { rankOrd++; out[sym] = { __panelRank: rankOrd }; }
        var target = out[sym];
        target.__eassetsRangeLevels = directBySymbol[sym]?.__eassetsRangeLevels ??
          readRanges?.(directBySymbol[sym], mat.cols, row);
        Object.keys(colMap).forEach(function (mc) { var dest = colMap[mc]; if (target[dest] === undefined) target[dest] = g(row, mc, dest === 'lsr:5m' ? 1.45 : 0); });
        if (!target.__session) target.__session = { hEb: g(row, 'hEb', 0), pkEb: g(row, 'pkEb', 0), hOi: g(row, 'hOi', 0), hRng: g(row, 'hRng', 0), hHft: g(row, 'hHft', 0), cooled: Boolean(g(row, 'cool', 0)) };
      });
    }

    var termState = (root && (root.__EQ_TERMINAL_STATE__ || root.state)) || null;
    if (termState && termState.rawSymbolsMap && typeof termState.rawSymbolsMap === 'object') {
      Object.keys(termState.rawSymbolsMap).forEach(function (k) {
        var sym = normSym(k);
        if (sym && !out[sym] && termState.rawSymbolsMap[k]) {
          rankOrd++;
          out[sym] = Object.assign({ __panelRank: rankOrd }, termState.rawSymbolsMap[k], {
            __eassetsRangeLevels: termState.rawSymbolsMap[k].__eassetsRangeLevels ?? readRanges?.(termState.rawSymbolsMap[k])
          });
        }
      });
    }
    return out;
  }

  function resolveActiveBtcRegime(coinsMap) {
    var m3 = root && root.EncryptosBtcRegimeBots;
    var snap = m3 && typeof m3.getSnapshot === 'function' ? m3.getSnapshot() : null;
    if (snap && snap.regime) {
      var rg = snap.regime;
      if (!Array.isArray(rg.bots) && typeof m3.evaluateSubBots === 'function') rg.bots = m3.evaluateSubBots(rg);
      state.btcRegime = rg; return rg;
    }
    var btc = (coinsMap && coinsMap.BTCUSDT) || {}, rsi5 = num(btc['rsi:5m'], 52), rsi15 = num(btc['rsi:15m'], rsi5), e5 = num(btc['exp:5m'], 0), e1h = num(btc['exp:1h'], e5);
    var inReset = rsi5 <= 35 || rsi15 <= 35 || e5 <= -3.5, resetConfirmed = (rsi5 <= 33 && rsi15 <= 35) || e5 <= -5.0, fell1h = e1h < -1.2;
    var bots = SUBBOT_META.map(function (b) {
      var allowed = true;
      if (b.id === 'G1' || b.id === 'G2' || b.id === 'G3') allowed = !inReset;
      else if (b.id === 'G4') allowed = !resetConfirmed && e5 > -2.8;
      else if (b.id === 'G7') allowed = !fell1h && !inReset;
      else if (b.id === 'G8') allowed = !resetConfirmed;
      return { id: b.id, allowed: allowed };
    });
    var fbReg = {
      code: resetConfirmed ? 'RESET_CONFIRMED' : (inReset ? 'RESET_ENTERING' : (e5 >= 2 ? 'BULL_FLOW' : 'LATERAL')),
      label: resetConfirmed ? 'BTC EM RESET CONFIRMADO' : (inReset ? 'BTC ENTRANDO EM RESET' : (e5 >= 2 ? 'BTC Favorável' : 'BTC Lateral')),
      inAnyReset: inReset, resetConfirmed: resetConfirmed, rsi15m: rsi15, bots: bots
    };
    state.btcRegime = fbReg; return fbReg;
  }

  function assignNaturalSubBot(m, btcRegime) {
    if (root && root.EncryptosE123Decision && typeof root.EncryptosE123Decision.assignSubBot === 'function') {
      return root.EncryptosE123Decision.assignSubBot({
        side: 'LONG',
        bucket: m.bucket,
        btcReset: Boolean(btcRegime && btcRegime.inAnyReset),
        eb5: m.eb5,
        eb1h: m.eb1h,
        flipped: m.flipped,
        hasHtfAccum: m.hasHtfAccum,
        maxRng: m.maxRng,
        rsi5: m.rsi5,
        inC2OrC3: m.inC2OrC3
      });
    }
    if (btcRegime && btcRegime.inAnyReset && m.eb5 > 1.5 && m.eb1h >= 0) return 'G5';
    if (m.bucket === 'E3_NEW_OPPORTUNITY' || m.flipped) return 'G8';
    if (m.hasHtfAccum && m.eb1h > 1.2 && m.eb5 > 1.5) return 'G7';
    if (m.maxRng >= 4 && m.rsi5 <= 60) return 'G6';
    if (m.bucket === 'E2_PULLBACK' && m.inC2OrC3) return 'G4';
    if (m.bucket === 'E2_PULLBACK') return 'G2';
    return 'G1';
  }

  function isSubBotPermitted(subBotId, btcRegime, enabledBotsMap) {
    if (enabledBotsMap && enabledBotsMap[subBotId] === false) return { ok: false, reason: 'Sub-Bot ' + subBotId + ' desligado' };
    if (btcRegime && Array.isArray(btcRegime.bots)) {
      for (var i = 0; i < btcRegime.bots.length; i++) {
        if (btcRegime.bots[i].id === subBotId && btcRegime.bots[i].allowed === false) return { ok: false, reason: 'BTC Reset bloqueou ' + subBotId };
      }
    }
    return { ok: true, reason: 'OK' };
  }

  /* =========================================================================
   * 3. CLASSIFICADOR DAS 3 GAVETAS OPERACIONAIS + HFT SEM 30M + VETO FACA CAINDO
   * ========================================================================= */
  function extractEassetsMtfAccumulation(c) {
    if (root && root.EncryptosE123Decision && typeof root.EncryptosE123Decision.extractMtfAccumulation === 'function') return root.EncryptosE123Decision.extractMtfAccumulation(c || {});
    var r5 = Math.round(Math.max(num(c['range_level:5m'], 0), num(c['range_level:1m'], 0)));
    var r15 = Math.round(Math.max(num(c['range_level:15m'], 0), num(c['range_level:30m'], 0)));
    var r1h = Math.round(num(c['range_level:1h'], 0));
    var r4h = Math.round(Math.max(num(c['range_level:4h'], 0), num(c['range_level:1D'], 0)));
    var maxRng = Math.max(r5, r15, r1h, r4h);

    var badges = [];
    if (r4h >= 3) badges.push('4H·R' + r4h);
    if (r1h >= 3) badges.push('1H·R' + r1h);
    if (r15 >= 3) badges.push('15M·R' + r15);
    if (!badges.length && r5 >= 3) badges.push('5M·R' + r5);

    var dominantTf = r4h >= 3 ? '4h' : (r1h >= 3 ? '1h' : (r15 >= 3 ? '15m' : (r5 >= 3 ? '5m' : 'none')));
    var dominantLvl = r4h >= 3 ? r4h : (r1h >= 3 ? r1h : (r15 >= 3 ? r15 : r5));
    var hasHtfAccum = Boolean(r15 >= 3 || r1h >= 3 || r4h >= 3);

    return {
      r5: r5, r15: r15, r1h: r1h, r4h: r4h, maxRng: maxRng,
      hasHtfAccum: hasHtfAccum, dominantTf: dominantTf, dominantLvl: dominantLvl,
      label: badges.length ? ('📦 ' + badges.slice(0, 2).join(' + ')) : 'Expansão Direta'
    };
  }

  function extractHftMetricsF1Copy(c) {
    if (root && root.EncryptosE123Decision && typeof root.EncryptosE123Decision.extractHftMetrics === 'function') return root.EncryptosE123Decision.extractHftMetrics(c || {});
    var trMin1 = num(c['trades_minute:1m'], 0);
    var trMin5 = num(c['trades_minute:5m'], 0);
    var trMin30 = num(c['trades_minute:30m'], 0);
    var trades1D = num(c['trades:1D'], 0);

    var tps1Raw = num(c['trades_second:1m'] != null ? c['trades_second:1m'] : c.trades_second, 0);
    var tps5Raw = num(c['trades_second:5m'], 0);
    var tps30Raw = num(c['trades_second:30m'], 0);

    var tps1 = tps1Raw > 0 ? tps1Raw : (trMin1 > 0 ? trMin1 / 60 : 0);
    var tps5 = tps5Raw > 0 ? tps5Raw : (trMin5 > 0 ? trMin5 / 60 : tps1);
    var tps30 = tps30Raw > 0 ? tps30Raw : (trMin30 > 0 ? trMin30 / 60 : 0);
    var tps1dAvg = trades1D > 0 ? (trades1D / 86400) : 0;

    var activeBurst = Math.max(tps1, tps5 * 0.92);
    var refs = [tps30, tps1dAvg, tps5].filter(function (x) { return Number.isFinite(x) && x > 0; });
    var calmBase = Math.max(0.30, refs.length ? Math.min.apply(null, refs) : (tps1 || 1));
    var preR = num(c.__tpsRatio, 0);
    var tpsRatio = Number(Math.max(preR, activeBurst / calmBase).toFixed(2));

    var maxTl = Math.max(
      num(c['trades_level:1m'], 0),
      num(c['trades_level:5m'], 0),
      num(c['trades_level:15m'], 0),
      num(c['trades_level:1h'], 0)
    );
    var effTrMin1 = Math.round(trMin1 > 0 ? trMin1 : tps1 * 60);
    return { tps1: Number(tps1.toFixed(1)), trMin1: effTrMin1, trades1D: trades1D, tpsRatio: tpsRatio, maxTl: maxTl };
  }

  function filterQualifiedByActiveBucket(pool) {
    if (!Array.isArray(pool)) return [];
    if (!state.activeBucketFilter || state.activeBucketFilter === 'ALL') return pool;
    return pool.filter(function (x) { return x.bucket === state.activeBucketFilter; });
  }

  function evaluateSuperFunnel(explicitCoinsMap, customOpts) {
    var coinsMap = explicitCoinsMap || collectUnified500Map();
    var opts = customOpts || {};
    var enabledBots = opts.enabledBots || state.enabledBots;
    var onlyAlpha = typeof opts.onlyBinanceAlpha === 'boolean' ? opts.onlyBinanceAlpha : state.onlyBinanceAlpha;
    var btcRegime = resolveActiveBtcRegime(coinsMap), btcObj = coinsMap.BTCUSDT || {};

    var c3Map = lsGet(LS_C3_KEY, {}) || {};
    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.getC3Symbols === 'function') {
      try { root.EncryptosCuradoriaC1C3.getC3Symbols().forEach(function (s) { c3Map[s] = c3Map[s] || { addedAt: Date.now() }; }); } catch (_) {}
    }
    var onboardPkg = lsGet(LS_ONBOARD_KEY, null), onboardMap = (onboardPkg && onboardPkg.map) || {};

    var now = Date.now(), nextPrevEb = {}, approvedPool = [];
    var falseMoveVetos = 0, nonAlphaSkipped = 0, alphaInUniverse = 0, triadTriggeredCnt = 0, armingCnt = 0, mtfCauseCnt = 0, totalAlts = 0;
    var bucketCounts = { E1_WAVE_START: 0, E2_PULLBACK: 0, E3_NEW_OPPORTUNITY: 0 };

    Object.keys(coinsMap).forEach(function (rawSym) {
      var sym = normSym(rawSym);
      if (!sym || NO_SURF_SYMBOLS[sym]) return;
      var c = coinsMap[rawSym]; if (!c || typeof c !== 'object') return;
      var price = num(c['price:1m'] != null ? c['price:1m'] : c.price, 0);
      if (price <= 0) return;
      totalAlts++;

      var sharedDecisionEngine = root && root.EncryptosE123Decision;
      if (!sharedDecisionEngine || typeof sharedDecisionEngine.normalizeCoinContext !== 'function') {
        falseMoveVetos++;
        return;
      }
      var sharedContext = sharedDecisionEngine.normalizeCoinContext(c, btcObj);
      var hasNullExp = sharedContext.hasNullExp;
      var oiUsd = num(c['oi:5m'] != null ? c['oi:5m'] : c.oi, 0);
      var alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, onboardMap, hasNullExp);
      if (alphaInfo.isAlpha) alphaInUniverse++;
      if (onlyAlpha && !alphaInfo.isAlpha) { nonAlphaSkipped++; return; }

      var hft = sharedContext.hft;
      var accum = sharedContext.accum;
      var panelRank = num(c.__panelRank, 99);
      // Same native eAssets Top 35 + >=753 trades/min universe gate as Cloud.
      if (panelRank > 35 || hft.trMin1 < 753) { falseMoveVetos++; return; }

      var chg1d = sharedContext.chg1d;
      var oiTr5Raw = sharedContext.oi5Raw;
      var oiTr4h = sharedContext.oiTr4h;
      var oiEff = sharedContext.oiEff;
      var lsr5 = sharedContext.lsr5;
      var lsrTr5 = sharedContext.lsrTr5;
      var lsrTr4h = sharedContext.lsrTr4h;
      var exp1 = sharedContext.exp1;
      var exp5 = sharedContext.exp5;
      var exp15 = sharedContext.exp15;
      var exp1h = sharedContext.exp1h;
      var eb1 = sharedContext.eb1;
      var eb5 = sharedContext.eb5;
      var eb5Val = sharedContext.eb5;
      var eb15 = sharedContext.eb15;
      var eb1h = sharedContext.eb1h;
      var eb4h = sharedContext.eb4h;
      var eb1d = sharedContext.eb1d;
      var rsi1 = sharedContext.rsi1;
      var rsi5 = sharedContext.rsi5;
      var rsi15 = sharedContext.rsi15;
      var sess = sharedContext.session;
      var stg = num(c.__stage, 0);

      var prevEb = state.prevEb5Map[sym]; nextPrevEb[sym] = eb5Val;
      if (prevEb !== undefined && prevEb <= 0 && eb5Val > 0.10) state.flippedTsMap[sym] = now;
      var flipped = Boolean(state.flippedTsMap[sym] && (now - state.flippedTsMap[sym] < 15 * 60 * 1000) && eb5Val > 0);

      // 1) VETO MOEDA ZUMBI / FRIA MORTA (< 180 tr/min = livro deserto, ou < 450 tr/min sem salto real de TPS + OI macro)
      if ((hft.trMin1 > 0 && hft.trMin1 < 180) || (hft.trMin1 < 450 && (hft.tpsRatio < 1.35 || oiTr4h < -2.0))) {
        falseMoveVetos++;
        return;
      }

      var liqCoin = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym];
      var termState = (root && (root.__EQ_TERMINAL_STATE__ || root.state)) || null;
      var funding = liqCoin && Number.isFinite(liqCoin.fundingRate) ? liqCoin.fundingRate : num((termState && termState.fundingMap && termState.fundingMap[sym]) || c.funding_rate, 0);

      // 2) VETO FACA CAINDO / FALSA CAIXA DE DISTRIBUIÇÃO (Ex: EVAAUSDT e ZECUSDT bloqueadas na porta!)
      var macroAlive = Boolean(oiTr4h >= 15 && (eb1h > 0 || eb4h >= 8 || hasNullExp));
      var isDistTrap = (lsr5 >= 2.15 && oiEff <= 0 && eb5Val <= 0) || (!macroAlive && lsr5 >= 1.85 && oiEff <= 0);
      var isMacroFallingKnife = !macroAlive && oiTr4h <= -5 && oiEff <= 0 && eb5Val <= 0;
      var isClimaxTrap = (rsi5 >= 78 && rsi15 >= 76) || funding >= 0.00045;

      if (isDistTrap || isMacroFallingKnife || isClimaxTrap) {
        falseMoveVetos++;
        return;
      }

      // 3) IDENTIFICAÇÃO EXATA DAS 3 GAVETAS OPERACIONAIS (TRIGGERED vs. ARMING)
      var sharedE123 = root && root.EncryptosE123Decision;
      if (!sharedE123 || typeof sharedE123.classifyBucket !== 'function') {
        falseMoveVetos++;
        return;
      }
      var bucketDecision = sharedE123.classifyBucket(Object.assign({ side: 'LONG' }, sharedContext));;
      var hftAlive = bucketDecision.hftAlive;
      var btcAndTrendTriggerOk = bucketDecision.btcAndTrendTriggerOk;
      var tridentTriggered = bucketDecision.tridentTriggered;
      var hadFirstShot = bucketDecision.hadFirstShot;
      var hasSolidCause = bucketDecision.hasSolidCause;
      var bucket = bucketDecision.bucket;
      var bucketState = bucketDecision.bucketState;
      var armingHint = bucketDecision.armingHint;
      if (hasSolidCause) mtfCauseCnt++;

      if (!bucket) {
        falseMoveVetos++;
        return;
      }

      // Veto de vela solta esticada sem causa
      if (!hasSolidCause && bucket === 'E1_WAVE_START' && (rsi5 > 71 || chg1d >= 28)) {
        falseMoveVetos++;
        return;
      }

      var inC3 = Boolean(c3Map[sym]);
      var inC2 = inC3 || alphaInfo.isAlpha || (oiUsd >= 1.5e6 && oiUsd <= 42e6) || (oiUsd === 0 && oiTr4h >= 3.5);
      var curTier = inC3 ? 'C3' : (inC2 ? 'C2' : 'C1');

      var subBotId = assignNaturalSubBot({
        bucket: bucket, eb5: eb5Val, eb1h: eb1h, flipped: flipped,
        hasHtfAccum: accum.hasHtfAccum, maxRng: accum.maxRng, rsi5: rsi5, inC2OrC3: inC2
      }, btcRegime);

      var botPerm = isSubBotPermitted(subBotId, btcRegime, enabledBots);
      if (!botPerm.ok) { falseMoveVetos++; return; }

      if (bucketState === 'TRIGGERED') triadTriggeredCnt++; else armingCnt++;
      bucketCounts[bucket] = (bucketCounts[bucket] || 0) + 1;

      // Score Clássico 4 Pilares (Antigo Painel)
      var oldP1 = Math.min(25, (oiEff > 0.3 ? 16 : (oiEff > 0 ? 10 : 3)) + (oiEff > 2.0 ? 6 : 0) + (oiTr4h > 2 ? 3 : 0));
      var oldP2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : (lsrTr5 < 0 ? 10 : 3)) + (lsrTr5 < -2.5 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
      var oldP3 = Math.min(25, (hft.maxTl >= 2 ? 12 : (hft.maxTl >= 1 ? 7 : (hft.trMin1 >= 1000 ? 8 : 0))) + (hft.tpsRatio >= 1.8 ? 10 : (hft.tpsRatio >= 1.3 ? 6 : 2)) + (accum.maxRng >= 4 ? 3 : 0));
      var oldP4 = Math.min(25, ((exp5 > 0 || hasNullExp) ? 10 : 0) + ((eb5Val > 0 || hasNullExp) ? 10 : 0) + ((eb1h > 0 || oiTr4h >= 30) ? 5 : 0));
      var classic4P = Math.round(oldP1 + oldP2 + oldP3 + oldP4);

      // Pontuação Adaptativa por Gaveta (não pune moedas ARMING pelo respiro do 5m, mas prioriza TRIGGERED!)
      var scHft = Math.min(28,
        (hft.tpsRatio >= 3.0 ? 18 : hft.tpsRatio >= 2.0 ? 15 : hft.tpsRatio >= 1.4 ? 12 : 8) +
        (hft.maxTl >= 2 ? 9 : hft.maxTl === 1 ? 6 : (hft.trMin1 >= 1200 ? 8 : (hft.trMin1 >= 700 ? 5 : 2)))
      );
      var scOi = bucketState === 'TRIGGERED'
        ? Math.min(28, (oiEff >= 5.0 ? 20 : oiEff >= 2.0 ? 17 : 13) + (oiTr4h >= 15 ? 8 : (oiTr4h >= 3 ? 5 : 0)))
        : Math.min(24, (oiEff > 0 ? 14 : 6) + (oiTr4h >= 50 ? 10 : (oiTr4h >= 15 ? 7 : 3)));
      var scBtc = bucketState === 'TRIGGERED'
        ? Math.min(24, (eb5Val >= 8 || hasNullExp ? 14 : eb5Val >= 2 ? 11 : 8) + (eb1h > 0 || oiTr4h >= 30 ? 6 : 0) + (eb4h > 0 || flipped ? 4 : 0))
        : Math.min(22, (eb15 > 0 ? 8 : 3) + (eb1h >= 3 ? 7 : (eb1h > 0 ? 5 : 0)) + (eb4h >= 20 ? 7 : 3));
      var triadScore = scHft + scOi + scBtc;

      var mtfCauseBonus = Math.min(18,
        (accum.r4h >= 3 ? 12 : 0) + (accum.r1h >= 3 ? 10 : 0) + (accum.r15 >= 3 ? 9 : 0) +
        (!accum.hasHtfAccum && accum.r5 >= 4 ? 6 : 0) + (hadFirstShot && accum.hasHtfAccum ? 4 : 0)
      );
      var lsrSqueezeActive = Boolean(lsrTr5 < -0.20 || lsr5 <= 1.05 || lsrTr4h <= -25);
      var stateBonus = bucketState === 'TRIGGERED' ? 8 : 0;
      var extraAlphaC3 = (alphaInfo.isAlpha ? (alphaInfo.isPerpOnly ? 5 : 3) : 0) + (inC3 ? 5 : 2);

      var rawCombined = Math.max(triadScore + mtfCauseBonus * 0.72 + (lsrSqueezeActive ? 6 : 2), classic4P * 0.90 + mtfCauseBonus * 0.55);
      var ensembleScore = Math.round(clamp(rawCombined + stateBonus + extraAlphaC3, 35, 99));

      var asymmetryPotential = ensembleScore +
        (bucketState === 'TRIGGERED' ? 18 : 0) +
        (accum.hasHtfAccum ? 8 : 0) +
        (alphaInfo.isAlpha ? 9 : 0) +
        (inC3 ? 6 : 0);

      var bMeta = BUCKET_META[bucket] || BUCKET_META.E1_WAVE_START;
      var lsrStageLabel = lsrSqueezeActive ? '🧲 LSR↓ Squeeze' : '⚡ Pré-Break LTB';
      var lenses = [bMeta.shortTag];
      if (alphaInfo.isAlpha) lenses.push(alphaInfo.badge);
      if (accum.label !== 'Expansão Direta') lenses.push(accum.label);
      lenses.push(lsrStageLabel);
      if (hasNullExp) lenses.push('⚡ Auto-Candles FAPI');

      approvedPool.push({
        symbol: sym, shortSym: shortSym(sym), panelRank: num(c.__panelRank, 50),
        price: price, chg1d: Number(chg1d.toFixed(1)),
        bucket: bucket, bucketState: bucketState, bucketShortTag: bMeta.shortTag, armingHint: armingHint,
        hasNullExp: hasNullExp,
        oiUsd: oiUsd, oiEff: Number(oiEff.toFixed(2)), oiTr4h: Number(oiTr4h.toFixed(1)),
        lsr5: Number(lsr5.toFixed(2)), lsrTr5: Number(lsrTr5.toFixed(2)), lsrSqueezeActive: lsrSqueezeActive, lsrStageLabel: lsrStageLabel,
        tps1: hft.tps1, trMin1: hft.trMin1, tpsRatio: hft.tpsRatio, maxTl: hft.maxTl,
        exp5: Number(exp5.toFixed(1)), eb5: Number(eb5Val.toFixed(1)), eb15: Number(eb15.toFixed(1)), eb1h: Number(eb1h.toFixed(1)), eb4h: Number(eb4h.toFixed(1)),
        rsi5: rsi5, rsi15: rsi15, maxRng: accum.maxRng, accum: accum, hadFirstShot: hadFirstShot, hasSolidCause: hasSolidCause, stg: stg,
        classic4P: classic4P, triadScore: triadScore,
        curTier: curTier, inC3: inC3,
        isBinanceAlpha: alphaInfo.isAlpha, isPerpOnly: Boolean(alphaInfo.isPerpOnly), alphaBadge: alphaInfo.badge,
        lenses: lenses, flipped: flipped,
        subBotId: subBotId, preEngine: bMeta.engineKey, funding: funding,
        ensembleScore: ensembleScore, asymmetryPotential: asymmetryPotential, rawCoin: c, btcEas: btcObj
      });
    });

    state.prevEb5Map = nextPrevEb; lsSet(LS_PREV_EB5_KEY, nextPrevEb);

    // Ordena sempre TRIGGERED na frente, seguidas das ARMING mais fortes!
    approvedPool.sort(function (a, b) {
      var trigDiff = (b.bucketState === 'TRIGGERED' ? 1 : 0) - (a.bucketState === 'TRIGGERED' ? 1 : 0);
      if (trigDiff !== 0) return trigDiff;
      return (b.ensembleScore - a.ensembleScore) || (b.triadScore - a.triadScore) || (a.panelRank - b.panelRank);
    });

    state.allQualified = approvedPool;
    state.bucketCounts = bucketCounts;

    var scopedPool = filterQualifiedByActiveBucket(approvedPool);
    var top10 = scopedPool.slice(0, 10);
    var top5Seed = top10.slice().sort(function (a, b) {
      var trigDiff = (b.bucketState === 'TRIGGERED' ? 1 : 0) - (a.bucketState === 'TRIGGERED' ? 1 : 0);
      if (trigDiff !== 0) return trigDiff;
      return (b.asymmetryPotential - a.asymmetryPotential) || (b.ensembleScore - a.ensembleScore);
    }).slice(0, 5);

    state.universeCount = totalAlts;
    state.alphaActiveInUniverse = alphaInUniverse;
    state.nonAlphaSkippedCount = nonAlphaSkipped;
    state.triadAliveCount = triadTriggeredCnt;
    state.armingCount = armingCnt;
    state.mtfCauseCount = mtfCauseCnt;
    state.falseMoveVetoCount = falseMoveVetos;
    state.top10 = top10;

    return { universeCount: totalAlts, allQualified: approvedPool, top10: top10, top5Seed: top5Seed, btcRegime: btcRegime, bucketCounts: bucketCounts };
  }

  /* =========================================================================
   * 4. AUDITORIA PROFUNDA DE CANDLES (FAPI PERP-FIRST + 3 GAVETAS + ANTI-NULL)
   * ========================================================================= */
  async function fetchKlinesCached(sym, tf, limit) {
    if (typeof fetch !== 'function') return [];
    var clean = normSym(sym), key = clean + ':' + tf + ':' + limit, hit = klineCache.get(key);
    var stepMs = ({'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400})[tf]*1000;
    if (hit && (Date.now() - hit.ts) < 35000 && hit.rows.at(-1)?.time === Math.floor(Date.now()/stepMs)*stepMs/1000) return hit.rows;
    if (Date.now()<paperUnavailableUntil) return [];
    try {
      const url='https://fapi.binance.com/fapi/v1/klines?symbol='+clean+'&interval='+tf+'&limit='+limit;
      const response=await fetch(url);
      if (response.status===451) {
        paperUnavailableUntil=Date.now()+Math.max(180,Number(response.headers?.get?.('Retry-After'))||0)*1000;
        return [];
      }
      if (!response.ok) return [];
      const arr=await response.json(), observedAt=Date.now();
      if (!Array.isArray(arr)||arr.length<35) return [];
      const rows=arr.map(k=>{
        const observedBuyQuote=root?.EncryptosPhasesF1F6?.evidenceBarFromBinance?.(k,observedAt)??null;
        return {time:Number(k[0])/1000,open:+k[1],high:+k[2],low:+k[3],close:+k[4],
          volume:+k[7],marketSource:'BINANCE_USDM',marketSymbol:clean,marketTf:tf,
          marketOpenTimeMs:k[0],marketCloseTimeMs:k[6],marketObservedAtMs:observedAt,
          trades:+k[8],takerBuyVol:observedBuyQuote,observedBuyQuote,
          observedTrades:root?.EncryptosPhasesF1F6?.evidenceTradesFromBinance?.(k,observedAt)??null};
      });
      const open=Math.floor(observedAt/stepMs)*stepMs;
      if (!rows.slice(-26).every((b,i)=>b.marketOpenTimeMs===open-(25-i)*stepMs &&
          b.marketCloseTimeMs===b.marketOpenTimeMs+stepMs-1 &&
          [b.open,b.high,b.low,b.close].every(v=>Number.isFinite(v)&&v>0) &&
          b.low<=Math.min(b.open,b.close) && b.high>=Math.max(b.open,b.close) &&
          (i===25 || b.marketCloseTimeMs<observedAt))) return [];
      klineCache.set(key,{ts:observedAt,rows});
      if (klineCache.size>90) klineCache.delete(klineCache.keys().next().value);
      return rows;
    } catch (_) {}
    return [];
  }

  async function auditCoinAcross3Engines(candidate, tfOverride, btcCandlesShared) {
    var sym = candidate.symbol;
    var controlApi = root && root.EncryptosEngineControl;
    var sharedControl = controlApi ? controlApi.getConfig() : null;
    var layers = controlApi?.resolvePaperEntryTimeframes?.(sharedControl?.mtf?.entryTf || tfOverride || state.tf || '15m', null, sharedControl);
    var tf = layers?.entryTf || ((tfOverride || state.tf) === '15m' ? '15m' : '5m');
    var rangeLevels = candidate.rawCoin?.__eassetsRangeLevels ??
      root?.EncryptosE123Decision?.readEassetsRangeLevels?.(candidate.rawCoin) ?? {};
    var nativeInputs=candidate.rawCoin?.__paperInputs;
    var cacheKey = [sym,tf,nativeInputs?.asOfMs,candidate.bucket,candidate.bucketState,sharedControl?.revision?.id || '',JSON.stringify(sharedControl?.strategy || {}),JSON.stringify(sharedControl?.worker || {}),JSON.stringify(sharedControl?.risk || {}),Math.floor(Date.now()/((tf==='15m'?900:tf==='1m'?60:300)*1000))].join(':');
    var cached = top5AuditCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < 20000) {
      return Object.assign({}, cached.data, {
        ensembleScore: candidate.ensembleScore, classic4P: candidate.classic4P,
        bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
        curTier: candidate.curTier, inC3: candidate.inC3, isBinanceAlpha: candidate.isBinanceAlpha, eassetsRangeLevels: rangeLevels
      });
    }

    var klinePack = await Promise.all([
      fetchKlinesCached(sym, tf, 240), fetchKlinesCached(sym, '1h', 96), fetchKlinesCached(sym, '4h', 72),
      fetchKlinesCached(sym, '1d', 90),
      btcCandlesShared?.length && btcCandlesShared.at(-1)?.marketTf === tf ? Promise.resolve(btcCandlesShared) : fetchKlinesCached('BTCUSDT', tf, 240)
    ]);
    var candlesTf = klinePack[0], c1h = klinePack[1], c4h = klinePack[2], c1d = klinePack[3], btcTf = klinePack[4];
    if (!candlesTf || candlesTf.length < 45) {
      return {
        symbol: sym, shortSym: candidate.shortSym, tf: tf, price: candidate.price,
        bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
        isBinanceAlpha: candidate.isBinanceAlpha, accumLabel: candidate.accum.label, eassetsRangeLevels: rangeLevels,
        chosenEngine: ENGINE_CATALOG[candidate.preEngine] || ENGINE_CATALOG.E1_BOX_IGNITION,
        scores: { E1: 60, E2: 55, E3: 55 }, readyToEnter: false,
        status:'DATA_UNAVAILABLE',
        reason:Date.now()<paperUnavailableUntil?'Dados indisponíveis · USD_M_HTTP_451':'Dados indisponíveis · velas USD-M incompletas', candidate: candidate
      };
    }

    var closedIdx = candlesTf.length - 2, closedBar = candlesTf[closedIdx], liveBar = candlesTf[candlesTf.length - 1], curPx = liveBar.close || candidate.price;
    var closes = candlesTf.map(function (b) { return b.close; });
    var ema9 = calcEmaSeries(closes, 9)[closedIdx] || closedBar.close;
    var ema21 = calcEmaSeries(closes, 21)[closedIdx] || closedBar.close;
    var ema29 = calcEmaSeries(closes, 29)[closedIdx] || closedBar.close;
    var distEma29Pct = ema29 > 0 ? Number((((curPx - ema29) / ema29) * 100).toFixed(2)) : 0;
    var atr = calcAtr14(candlesTf, closedIdx) || (curPx * 0.012);
    var atrPct = curPx > 0 ? Number(((atr / curPx) * 100).toFixed(2)) : 1.0;

    // Auto-hidrata EXP_BTC real pelos candles FAPI caso o JSON tenha sido colado com EXP=null!
    var derivedEb = candidate.eb5;
    if (candidate.hasNullExp && btcTf && btcTf.length >= 20) {
      var altRet4 = ((curPx - candlesTf[Math.max(0, closedIdx - 3)].close) / Math.max(1e-9, candlesTf[Math.max(0, closedIdx - 3)].close)) * 100;
      var btcLast = btcTf[btcTf.length - 1].close, btcPrev = btcTf[Math.max(0, btcTf.length - 5)].close;
      var btcRet4 = ((btcLast - btcPrev) / Math.max(1e-9, btcPrev)) * 100;
      derivedEb = Number(((altRet4 - btcRet4) * 4.5).toFixed(1));
    }

    var cbSpan = Math.max(1e-12, closedBar.high - closedBar.low);
    var upperWickPct = Number((((closedBar.high - Math.max(closedBar.open, closedBar.close)) / cbSpan) * 100).toFixed(1));
    var lowerWickPct = Number((((Math.min(closedBar.open, closedBar.close) - closedBar.low) / cbSpan) * 100).toFixed(1));
    var cbBuy = Math.max(0, Math.min(closedBar.volume, (Number.isFinite(closedBar.takerBuyVol) ? closedBar.takerBuyVol : closedBar.volume * 0.5))), cbSell = Math.max(1e-9, closedBar.volume - cbBuy);
    var closedTaker = Number((cbBuy / cbSell).toFixed(2));

    var eng = root && root.EncryptosBacktestEngine, opt = null, feats = [], fLive = null, fClosed = null;
    if (eng && typeof eng.runFullOptimization === 'function') {
      try {
        var riskCfg = sharedControl && sharedControl.risk || {};
        opt = eng.runFullOptimization({
          symbol: sym, tf: tf, mode: 'IGNITION_LONG', candles: candlesTf, btcCandles: btcTf, eassetsSnapshot: candidate.rawCoin,
          config: { leverage: Number(riskCfg.maxLeverage || 10), stopMode: riskCfg.stopMode || 'STRUCTURAL', stopFixedPct: Number(riskCfg.fixedStopPct || 3), beTriggerPct: Number(riskCfg.beTriggerRoePct || 8), totalCostPct: ROUNDTRIP_COST }, autoRefinePerCoin: false
        });
        feats = Array.isArray(opt && opt.features) ? opt.features : [];
        fLive = feats.length ? feats[feats.length - 1] : null;
        fClosed = feats.length >= 2 ? feats[feats.length - 2] : fLive;
      } catch (_) {}
    }

    var phaseInfo = { highestPhase: null };
    var phaseEvidence = root?.EncryptosPhasesF1F6?.evaluateClosedPhaseEvidence?.({
      side:'LONG', series:{'1h':c1h,'4h':c4h,[tf]:candlesTf}
    });
    if (root && root.EncryptosPhasesF1F6 && typeof root.EncryptosPhasesF1F6.evaluateCoinPhases === 'function') {
      try { var phRes = root.EncryptosPhasesF1F6.evaluateCoinPhases({ symbol: sym, coinEas: candidate.rawCoin, candles5m: tf === '5m' ? candlesTf : null, candles15m: tf === '15m' ? candlesTf : null, candles1h: c1h, candles4h: c4h }); if (phRes && phRes.highestPhase) phaseInfo = phRes; } catch (_) {}
    }

    var ltbTf = { brokenLtb: false, ltb: null }, ltb1h = { brokenLtb: false, ltb: null }, ltb4h = { brokenLtb: false, ltb: null };
    if (root && root.EncryptosTrendlinesLtb && typeof root.EncryptosTrendlinesLtb.computeAutoTrendlines === 'function') {
      try {
        var rTf = root.EncryptosTrendlinesLtb.computeAutoTrendlines(candlesTf, tf, { strictBacktest: true });
        if (rTf) ltbTf = { brokenLtb: Boolean(rTf.brokenLtb || (rTf.ltb && rTf.ltb.broken)), ltb: rTf.ltb || null };
        if (c1h.length >= 20) { var r1h = root.EncryptosTrendlinesLtb.computeAutoTrendlines(c1h, '1h', { strictBacktest: true }); if (r1h) ltb1h = { brokenLtb: Boolean(r1h.brokenLtb || (r1h.ltb && r1h.ltb.broken)), ltb: r1h.ltb || null }; }
        if (c4h.length >= 20) { var r4h = root.EncryptosTrendlinesLtb.computeAutoTrendlines(c4h, '4h', { strictBacktest: true }); if (r4h) ltb4h = { brokenLtb: Boolean(r4h.brokenLtb || (r4h.ltb && r4h.ltb.broken)), ltb: r4h.ltb || null }; }
      } catch (_) {}
    }
    var anyLtbBroken = Boolean(ltbTf.brokenLtb || ltb1h.brokenLtb || ltb4h.brokenLtb);

    var plan4h = null;
    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.computePlan4hFromCandles === 'function' && c4h.length >= 24) {
      try { plan4h = root.EncryptosCuradoriaC1C3.computePlan4hFromCandles(sym, c4h); } catch (_) {}
    }

    var win6 = candlesTf.slice(Math.max(0, closedIdx - 5), closedIdx + 1);
    var win16 = candlesTf.slice(Math.max(0, closedIdx - 15), closedIdx + 1);
    var shelfLow6 = Math.min.apply(null, win6.map(function (b) { return b.low; }));
    var low16 = Math.min.apply(null, win16.map(function (b) { return b.low; }));
    var prevBoxHigh = Math.max.apply(null, candlesTf.slice(Math.max(0, closedIdx - 12), closedIdx).map(function (b) { return b.high; }));

    var boxHigh = Number((fClosed && fClosed.decisionBoxHigh) || prevBoxHigh);
    var boxLow = (candidate.hasSolidCause || candidate.bucket === 'E2_PULLBACK') && ema9 >= ema21 * 0.996
      ? Math.max(shelfLow6, Math.min(ema21, Number((fClosed && fClosed.decisionBoxLow) || shelfLow6)))
      : Number((fClosed && fClosed.decisionBoxLow) || low16);
    var effDistBaseAtr = Number((Math.max(0, curPx - Math.max(boxLow, ema21)) / Math.max(1e-9, atr)).toFixed(2));

    var maxAllowedEmaDist = (candidate.accum.hasHtfAccum ? 6.2 : 4.4) + (candidate.isBinanceAlpha ? 0.8 : 0);
    var candleShieldVeto = null;
    if (distEma29Pct > maxAllowedEmaDist && effDistBaseAtr > 3.1) {
      candleShieldVeto = 'Esticada s/ reteste (' + fmtSigned(distEma29Pct, 2, '%') + ' da EMA29)';
    } else if (upperWickPct > 44 && liveBar.close < closedBar.close) {
      candleShieldVeto = 'Pavio de Rejeição (' + upperWickPct + '% > 44%)';
    }

    var hftJump = Math.max(candidate.tpsRatio, Number((fClosed && fClosed.tpsJumpRatio) || 1), Number((fLive && fLive.tpsJumpRatio) || 1));
    var prefEngineKey = (BUCKET_META[candidate.bucket] && BUCKET_META[candidate.bucket].engineKey) || candidate.preEngine;
    var sharedEngineDecision = root && root.EncryptosE123Decision;
    if (!sharedEngineDecision || typeof sharedEngineDecision.evaluateEngines !== 'function') {
      throw new Error('Motor compartilhado E1/E2/E3 indisponível');
    }
    var paperClockSec=Math.floor(Date.now()/1000);
    var paperEvidence=sharedEngineDecision.buildPaperTriggerEvidence({
      candles:candlesTf,symbol:sym,tf,side:'LONG',asOfSec:paperClockSec,triggerOpenSec:closedBar.time
    });
    var paperBucket=sharedEngineDecision.resolvePaperTriggerBucket({
      bucket:candidate.bucket,bucketState:candidate.bucketState,evidence:paperEvidence,
      accum:candidate.accum,hasNullExp:candidate.hasNullExp===true
    });
    var paperTrigger=sharedEngineDecision.lockPaperTrigger(paperEvidence,paperBucket);
    if(paperTrigger.status==='PASS'){
      var fit=sharedEngineDecision.validatePaperTrigger(paperTrigger,{
        symbol:sym,side:'LONG',tf,setup:paperTrigger.setup,entry:curPx,asOfSec:paperClockSec
      });
      if(!fit.ok)paperTrigger=Object.assign({},paperTrigger,{status:'WAIT',reason:fit.reason});
    }
    var freshBreak = sharedEngineDecision.freshClosedBreak(candlesTf.slice(0, -1), tf, root.EncryptosTrendlinesLtb && root.EncryptosTrendlinesLtb.computeAutoTrendlines).long;
    var releaseNow = paperTrigger.status==='PASS' && paperTrigger.setup==='E1';
    var nearDynamicEmas = distEma29Pct >= -2.0 && distEma29Pct <= 3.6;
    var reloadSignal = paperTrigger.status==='PASS' && paperTrigger.setup==='E2';
    var springOr2ndWave = paperTrigger.status==='PASS' && paperTrigger.setup==='E3';
    var engineDecision = sharedEngineDecision.evaluateEngines({
      side: 'LONG',
      requirePaperTrigger:true, paperTrigger, nativeInputs,
      bucket: paperBucket,
      bucketState: candidate.bucketState,
      oiEff: candidate.oiEff,
      derivedEb: derivedEb,
      hftJump: hftJump,
      maxTl: candidate.maxTl,
      trMin1: candidate.trMin1,
      hasSolidCause: candidate.hasSolidCause,
      releaseNow: releaseNow,
      closedTaker: closedTaker,
      liveContinuation: false,
      reloadSignal: reloadSignal,
      springOr2ndWave: springOr2ndWave,
      hadFirstShot: candidate.hadFirstShot,
      candleShieldVeto: candleShieldVeto,
      accum: candidate.accum,
      lsrSqueezeActive: candidate.lsrSqueezeActive,
      nearDynamicEmas: nearDynamicEmas,
      hasHigherLow4h: Boolean(plan4h && plan4h.hasHigherLow),
      anyLtbBroken: freshBreak,
      preferredEngineKey: prefEngineKey
    });
    var triadPowerConfirmed = engineDecision.triadPowerConfirmed;
    var scoreE1 = engineDecision.scores.E1;
    var scoreE2 = engineDecision.scores.E2;
    var scoreE3 = engineDecision.scores.E3;
    var candidatesE = engineDecision.candidates;
    var winner = engineDecision.winner;
    var chosenMeta = ENGINE_CATALOG[winner.key];

    var entry = curPx;
    var structStopBase = Math.min(shelfLow6, ema21) - atr * 0.22;
    if (winner.key === 'E3_SWEEP_LTB') structStopBase = Math.min(closedBar.low, liveBar.low, shelfLow6) - atr * 0.20;
    var riskCfg = sharedControl && sharedControl.risk || {};
    var stopMode = String(riskCfg.stopMode || 'STRUCTURAL').toUpperCase();
    var stopDist = clamp(Math.abs(entry - structStopBase), entry * 0.008, entry * (candidate.isBinanceAlpha ? 0.035 : 0.032));
    if (stopMode === 'FIXED_PCT' || stopMode === 'ATR') {
      var configuredStopPct = stopMode === 'FIXED_PCT'
        ? Number(riskCfg.fixedStopPct || riskCfg.maxStopPct || 3)
        : atrPct * Number(riskCfg.atrStopMult || 1.5);
      configuredStopPct = clamp(configuredStopPct, Number(riskCfg.minStopPct || 0.75), Number(riskCfg.maxStopPct || 3));
      stopDist = entry * configuredStopPct / 100;
    }
    var stop = Number((entry - stopDist).toPrecision(8));
    var beMoveFrac = Math.max(0.012 + ROUNDTRIP_COST, Math.min(0.024, (atrPct / 100) * 1.15 + ROUNDTRIP_COST));
    var bePx = Number((entry * (1 + beMoveFrac)).toPrecision(8));
    var liq1 = Number((entry + stopDist * 1.70 + entry * ROUNDTRIP_COST).toPrecision(8));
    var target = Number((entry + stopDist * (candidate.isBinanceAlpha || candidate.accum.r1h >= 4 || candidate.accum.r4h >= 3 ? 5.6 : 4.6)).toPrecision(8));

    var liqSnap = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym];
    var adaptiveRiskPlan = null;
    var adaptivePlanValid = false;
    // Cloud's adaptive planner determines leverage in every adaptive stop mode.
    // Only STRUCTURAL consumes its structural stop/ladder; FIXED_PCT and ATR remain Desk overrides.
    var adaptivePlanRequired = String(riskCfg.leverageMode || 'ADAPTIVE').toUpperCase() !== 'FIXED';
    var adaptivePlanVeto = '';
    var adaptiveLiq2 = 0;
    if (adaptivePlanRequired) {
      var adaptiveRiskApi = root && root.EncryptosAdaptiveRisk;
      if (!adaptiveRiskApi || typeof adaptiveRiskApi.computePersonalizedTradePlan !== 'function') {
        adaptivePlanVeto = 'Planejador adaptativo compartilhado indisponível';
      } else {
        try {
          adaptiveRiskPlan = adaptiveRiskApi.computePersonalizedTradePlan({
            symbol: sym,
            side: 'LONG',
            tf: tf,
            entryPrice: entry,
            rawStopPrice: structStopBase,
            atr: atr,
            candles: candlesTf,
            feature: fClosed,
            coinEas: candidate.rawCoin || {},
            btcEas: candidate.btcEas || {},
            btcRegime: state.btcRegime,
            liqSnap: liqSnap,
            isBinanceAlpha: Boolean(candidate.isBinanceAlpha),
            isPerpOnly: Boolean(candidate.isPerpOnly),
            setupBucket: candidate.bucket,
            subBotId: candidate.subBotId,
            score: Number(candidate.ensembleScore) || 0,
            capitalUsd: Number(sharedControl && sharedControl.worker && sharedControl.worker.capitalUsd) || 1000,
            riskPerTradePct: Number(riskCfg.riskPerTradePct) || 0.5,
            userMaxLev: Number(riskCfg.maxLeverage || riskCfg.leverage) || 10,
            beTriggerInput: Number(riskCfg.beTriggerRoePct ?? 8),
            partialTriggerRoePct: Number(riskCfg.partialTriggerRoePct ?? 20)
          });
          var adaptiveEntry = Number(adaptiveRiskPlan && adaptiveRiskPlan.entry);
          var adaptiveStop = Number(adaptiveRiskPlan && adaptiveRiskPlan.stop);
          var adaptiveLev = Number(adaptiveRiskPlan && adaptiveRiskPlan.leverage);
          var adaptiveLiq1 = Number(adaptiveRiskPlan && adaptiveRiskPlan.liq1);
          var adaptiveTarget = Number(adaptiveRiskPlan && adaptiveRiskPlan.target);
          adaptiveLiq2 = Number(adaptiveRiskPlan && adaptiveRiskPlan.liq2);
          adaptivePlanValid = Boolean(
            adaptiveRiskPlan && adaptiveRiskPlan.feasible === true &&
            String(adaptiveRiskPlan.symbol || '').toUpperCase() === sym &&
            String(adaptiveRiskPlan.side || '').toUpperCase() === 'LONG' &&
            Number.isFinite(adaptiveEntry) && Math.abs(adaptiveEntry - entry) <= Math.max(entry * 0.001, 1e-8) &&
            Number.isFinite(adaptiveStop) && adaptiveStop > 0 && adaptiveStop < entry &&
            Number.isFinite(adaptiveLev) && adaptiveLev >= 1 && adaptiveLev <= 50 &&
            Number.isFinite(adaptiveLiq1) && adaptiveLiq1 > entry &&
            Number.isFinite(adaptiveTarget) && adaptiveTarget > entry
          );
          if (adaptivePlanValid) {
            if (!Number.isFinite(adaptiveLiq2) || adaptiveLiq2 <= entry) {
              adaptiveLiq2 = entry + (adaptiveTarget - entry) * 0.62;
            }
            if (stopMode === 'STRUCTURAL') {
              // Use the Cloud's asset-specific anti-violin stop and its matched leverage.
              // Keep the Paper Bot's own partial/Surf ladder geometry, recalculated from that stop.
              stop = adaptiveStop;
              stopDist = Math.abs(entry - stop);
              liq1 = Number((entry + stopDist * 1.70 + entry * ROUNDTRIP_COST).toPrecision(8));
              target = Number((entry + stopDist * (candidate.isBinanceAlpha || candidate.accum.r1h >= 4 || candidate.accum.r4h >= 3 ? 5.6 : 4.6)).toPrecision(8));
              adaptiveLiq2 = Number((entry + (target - entry) * 0.62).toPrecision(8));
            } else {
              // Match the Cloud adapter: keep explicit ATR/FIXED_PCT stops, but share adaptive leverage.
              adaptiveLiq2 = entry + (target - entry) * 0.62;
            }
          } else {
            adaptivePlanVeto = String(adaptiveRiskPlan && adaptiveRiskPlan.vetoReason || 'Plano adaptativo inválido/inviável');
          }
        } catch (adaptiveErr) {
          adaptivePlanVeto = 'Falha no planejador adaptativo: ' + String(adaptiveErr && adaptiveErr.message || adaptiveErr);
        }
      }
      if (adaptivePlanVeto) candleShieldVeto = candleShieldVeto || adaptivePlanVeto;
    }
    var corridorRR = null;
    var macroCache = { '1h': c1h, '4h': c4h, '1d': c1d };
    var macroTfs = Array.from(new Set([layers && layers.macroPrimaryTf || '4h', layers && layers.macroSecondaryTf || '1d', layers && layers.confirmationTf || '1h']));
    var macroMissing = macroTfs.filter(function (t) { return !macroCache[t] || macroCache[t].length < 25; });
    if (macroMissing.length) {
      var macroExtra = await Promise.all(macroMissing.map(function (t) { return fetchKlinesCached(sym, t, 120); }));
      macroMissing.forEach(function (t, i) { macroCache[t] = macroExtra[i]; });
    }
    var macroPrimary = summarizeMacroTrend(macroCache[layers && layers.macroPrimaryTf || '4h'], layers && layers.macroPrimaryTf || '4h');
    var macroSecondary = summarizeMacroTrend(macroCache[layers && layers.macroSecondaryTf || '1d'], layers && layers.macroSecondaryTf || '1d');
    var macroConfirmation = summarizeMacroTrend(macroCache[layers && layers.confirmationTf || '1h'], layers && layers.confirmationTf || '1h');
    var macroMode = sharedControl && sharedControl.mtf ? sharedControl.mtf.macroFilterMode : 'BALANCED';
    var macroEnabled = !(sharedControl && sharedControl.mtf && sharedControl.mtf.enabled === false);
    var macroBiasOpposes = function (snapshot) { return snapshot && snapshot.bias !== 'UNAVAILABLE' && snapshot.bias !== 'NEUTRAL' && snapshot.bias !== 'LONG'; };
    var macroBlock = macroEnabled && macroMode === 'STRICT'
      ? [macroPrimary, macroSecondary, macroConfirmation].some(function (x) { return x.bias !== 'LONG'; })
      : (macroEnabled && macroMode === 'BALANCED' && macroBiasOpposes(macroPrimary) && macroBiasOpposes(macroSecondary));
    if (sharedControl && sharedControl.strategy && sharedControl.strategy.sideMode === 'SHORT_ONLY') {
      candleShieldVeto = candleShieldVeto || 'Desk em SHORT_ONLY: Super Painel atual é um scanner LONG';
    }
    if (macroBlock && !candleShieldVeto) candleShieldVeto = macroMode === 'STRICT'
      ? 'Macro MTF rigoroso: ' + macroPrimary.timeframe + '/' + macroSecondary.timeframe + '/' + macroConfirmation.timeframe + ' não estão alinhados para LONG'
      : 'Macro MTF: ' + macroPrimary.timeframe + ' e ' + macroSecondary.timeframe + ' em tendência contrária';
    if (liqSnap && liqSnap.ok && liqSnap.nearestAskWall && liqSnap.nearestAskWall.distPct > 0) {
      var netRoom = Math.max(0, liqSnap.nearestAskWall.distPct - 0.15), effRiskPct = (stopDist / entry) * 100 + 0.15;
      corridorRR = Number((netRoom / Math.max(0.25, effRiskPct)).toFixed(2));
      if (!candleShieldVeto && corridorRR < 1.25 && liqSnap.nearestAskWall.usd > 55000) candleShieldVeto = 'Parede ASK (' + corridorRR + 'R < 1.25R)';
    }

    var strategyCfg = sharedControl && sharedControl.strategy || {};
    var flowEvidence = sharedEngineDecision.paperFlowEvidence({
      strategy: winner.bucket, reloadConfirmed: reloadSignal,proof:paperTrigger,bar:closedBar,
      inputs:nativeInputs,entry,side:'LONG',tf,minimum:Number(strategyCfg.minTakerRatio??1.15),
      minOiTrend:Number(strategyCfg.minOiTrend??2),
      macroCause:Boolean((winner.bucket==='E2'||candidate.accum.hasHtfAccum)&&!macroBlock)
    });
    var entryDecision=sharedEngineDecision.decidePaperEntry({
      proof:paperTrigger,inputs:nativeInputs,bar:closedBar,flowEvidence,
      routeApproved:engineDecision.readyToEnter,routeReason:candleShieldVeto,
      symbol:sym,side:'LONG',tf,setup:winner.bucket,entry,stop,nowMs:Date.now(),
      minOiTrend:Number(strategyCfg.minOiTrend??2),
      previousRange:sharedEngineDecision.observePaperRange(sym,'LONG',tf,nativeInputs,Date.now()),
      previous:{rejected:liveBar.close<closedBar.close}
    });
    var flowGate=entryDecision.flow;
    if (!entryDecision.approved && !candleShieldVeto) candleShieldVeto=entryDecision.reason;
    var netRR = Number((((target - entry) - entry * ROUNDTRIP_COST) / (stopDist + entry * ROUNDTRIP_COST)).toFixed(2));
    var decisionAt = Date.now();
    var structureAudit = {
      paperTrigger,entryDecision,
      structure: sharedEngineDecision.observePaperStructure({candles:candlesTf,tf,side:'LONG',asOfSec:Math.floor(decisionAt/1000),atr,entry}),
      corridor: sharedEngineDecision.observePaperCorridor({liq:liqSnap,side:'LONG',entry,stop:!adaptivePlanVeto?stop:null,nowMs:decisionAt,costPct:ROUNDTRIP_COST*100}),
      rrToTarget:netRR, routeApproved:engineDecision.readyToEnter, flowApproved:flowGate.approved,
      threshold:Number(sharedControl?.worker?.minCorridorRR ?? 1.25), emaException:false, routeTriggerOpenSec:closedBar.time
    };
    if(!candleShieldVeto && winner.bucket!=='E1' && distEma29Pct > Number(strategyCfg.maxDistEma29Pct ?? 3.5)){
      structureAudit.emaException=sharedEngineDecision.canUseStructureInsteadOfEma({
        strategy:winner.bucket,side:'LONG',tf,structure:sharedEngineDecision.paperTriggerForRisk(paperTrigger),corridor:structureAudit.corridor,
        entry,stop,rrToTarget:netRR,minimum:structureAudit.threshold,baseDistAtr:effDistBaseAtr,
        routeApproved:structureAudit.routeApproved,flowApproved:structureAudit.flowApproved,nowMs:decisionAt,
        routeTriggerOpenSec:closedBar.time
      });
      if(!structureAudit.emaException)candleShieldVeto='Distância EMA29 '+fmtSigned(distEma29Pct,2,'%')+' acima do limite Desk';
    }
    structureAudit.firstEffectiveVeto=candleShieldVeto;
    var triggerDisplay = sharedEngineDecision.describePaperTrigger?.(paperTrigger,candleShieldVeto,winner.bucket);
    var monitoringState = triggerDisplay?.state || sharedEngineDecision.monitoringState(candleShieldVeto, liveBar.close < closedBar.close);
    var readyToEnter = engineDecision.readyToEnter && !candleShieldVeto && (!adaptivePlanRequired || adaptivePlanValid) && flowGate.approved && entryDecision.approved;
    var cap = Number((typeof document !== 'undefined' && document.getElementById('calcCapital') && document.getElementById('calcCapital').value) || 1000);
    var riskPerTradePct = Number(riskCfg.riskPerTradePct) || 0.5;
    var rawQty = (stopDist + entry * ROUNDTRIP_COST) > 0 ? ((cap * riskPerTradePct / 100) / (stopDist + entry * ROUNDTRIP_COST)) : 0;
    var qtyFmt = entry >= 100 ? Number(rawQty.toFixed(3)) : (entry >= 1 ? Number(rawQty.toFixed(2)) : Math.round(rawQty));

    var ltbTag = ltb4h.brokenLtb ? 'LTB 4H' : (ltb1h.brokenLtb ? 'LTB 1H' : (ltbTf.brokenLtb ? ('LTB ' + tf) : 'LTB'));
    var reason = '';
    if (!readyToEnter) {
      reason = triggerDisplay ? ('⏳ ' + triggerDisplay.label) : candleShieldVeto
        ? ('🛡️ Escudo: ' + candleShieldVeto + (monitoringState === 'WAIT_PULLBACK' ? ' · Aguardar pullback' : monitoringState === 'PULLBACK_FORMING' ? ' · Pullback em formação; aguardar retomada' : monitoringState === 'WAIT_FLOW' ? ' · Monitorar confirmação de fluxo' : ''))
        : (candidate.armingHint
          ? ('⏳ ' + candidate.armingHint + (anyLtbBroken ? ' · ↑LTB já rompeu' : ' · Teto $' + fmtPx(boxHigh)))
          : ('Tridente ativo (' + candidate.accum.label + ') · Aguardando rompimento de $' + fmtPx(boxHigh)));
    } else if (winner.key === 'E1_BOX_IGNITION') {
      reason = '🚀 Começo da Onda: ' + candidate.accum.label + ' ➔ HFT ' + candidate.trMin1 + '/m (' + hftJump.toFixed(1) + 'x) + OI ' + fmtSigned(candidate.oiEff, 1);
    } else if (winner.key === 'E2_RELOAD_INCUBATOR') {
      reason = '🔄 Pullback Concluído: Reteste defendido em $' + fmtPx(paperTrigger.entryAnchor) + ' c/ HFT ' + candidate.trMin1 + '/m + OI ' + fmtSigned(candidate.oiEff, 1);
    } else {
      reason = (paperTrigger.triggerKind==='SECOND_LEG_RECLAIM'?'🎯 Segunda pernada no nível defendido a $':'🎯 Segunda caixa rompida no USD-M a $') + fmtPx(paperTrigger.entryAnchor) + ' c/ HFT ' + hftJump.toFixed(1) + 'x + OI ' + fmtSigned(candidate.oiEff, 1);
    }

    var auditedObj = {
      symbol: sym, shortSym: candidate.shortSym, tf: tf, price: curPx, chg1d: candidate.chg1d,
      bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
      subBotId: candidate.subBotId, curTier: candidate.curTier, inC3: candidate.inC3,
      isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge,
      accumLabel: candidate.accum.label, lsrStageLabel: candidate.lsrStageLabel,
      lenses: candidate.lenses, ensembleScore: candidate.ensembleScore, classic4P: candidate.classic4P,
      phaseEvidence: phaseEvidence || null, phase: phaseInfo.highestPhase || null, ltbBroken: anyLtbBroken, distEma29Pct: distEma29Pct, effDistBaseAtr: effDistBaseAtr, atrPct: atrPct,
      macro: { enabled: macroEnabled, mode: macroMode, primary: macroPrimary, secondary: macroSecondary, confirmation: macroConfirmation, entryTf: tf, layers: layers, veto: Boolean(macroBlock) },
      oiEff: candidate.oiEff, oiTr4h: candidate.oiTr4h, eb5: derivedEb, lsrTr5: candidate.lsrTr5,
      trMin1: candidate.trMin1, tpsRatio: hftJump, closedTaker: flowEvidence.ratio,
      chosenEngine: chosenMeta, scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      structureAudit, paperTrigger, paperBucket, eassetsRangeLevels: rangeLevels,
      nativeSnapshotAt: nativeInputs?.asOfMs ?? null,
      readyToEnter: readyToEnter, shieldVeto: candleShieldVeto, reason: reason, monitoringState: monitoringState, flowGate: flowGate, flowEvidence: flowEvidence,
      structuralStopVeto: Boolean(adaptivePlanVeto && /stop_estrutural_esticado/.test(adaptivePlanVeto)),
      adaptiveRiskPlan: adaptivePlanValid ? adaptiveRiskPlan : null,
      adaptiveRiskPlanStatus: !adaptivePlanRequired
        ? 'FIXED_OVERRIDE'
        : (!adaptivePlanValid ? 'VETO' : (stopMode === 'STRUCTURAL' ? 'STRUCTURAL_AND_LEVERAGE' : 'LEVERAGE_ONLY')),
      plan: {
        side: 'LONG', entry: entry, stop: stop, stopPct: Number(((stopDist / entry) * 100).toFixed(2)),
        bePx: bePx, liq1: liq1, liq2: adaptivePlanValid ? adaptiveLiq2 : Number((entry + (target - entry) * 0.62).toPrecision(8)),
        target: target, netRR: netRR, qty: qtyFmt,
        leverage: adaptivePlanValid ? adaptiveRiskPlan.leverage : null,
        leverageReason: adaptivePlanValid ? adaptiveRiskPlan.leverageReason : null,
        riskTier: adaptivePlanValid ? adaptiveRiskPlan.tier : null,
        expectedStopRoePct: adaptivePlanValid ? adaptiveRiskPlan.expectedStopRoePct : null,
        approxLiqPrice: adaptivePlanValid ? adaptiveRiskPlan.approxLiqPrice : null,
        ema46_4h: plan4h ? plan4h.ema46 : null, hasHigherLow4h: Boolean(plan4h && plan4h.hasHigherLow)
      }
    };
    top5AuditCache.set(cacheKey, { ts: Date.now(), data: auditedObj });
    return auditedObj;
  }

  async function refreshTop5DeepAudit(force) {
    if (state.auditingTop5) return state.top5Audited;
    var funnel = evaluateSuperFunnel(), top5Seed = funnel.top5Seed;
    if (!top5Seed.length) { root.SuperSnapshot?.publish([]); state.top5Audited = []; renderSuperPanelDom(); return []; }

    var currentControl=root.EncryptosEngineControl?.getConfig?.();
    var entryTf=root.EncryptosEngineControl?.resolvePaperEntryTimeframes?.(currentControl?.mtf?.entryTf||state.tf,null,currentControl)?.entryTf||'5m';
    var candleClock=Math.floor(Date.now()/((entryTf==='15m'?900:entryTf==='1m'?60:300)*1000));
    var keyNow = entryTf + ':' + candleClock + '|' + state.activeBucketFilter + '|' + (state.onlyBinanceAlpha ? 'ALPHA' : 'ALL') + '|' + top5Seed.map(function (x) { return x.symbol + ':' + x.bucket + ':' + x.bucketState; }).join(',');
    // Do not retain an eAssets wait result once a newer native snapshot
    // becomes available. The new audit still runs all time and identity guards.
    var freshSnapshotBySymbol = new Map(top5Seed.map(x => [x.symbol, x.rawCoin?.__paperInputs?.asOfMs]));
    var snapshotCanRetry = state.top5Audited.some(it => it.monitoringState === 'WAIT_EASSETS' &&
      Number.isSafeInteger(freshSnapshotBySymbol.get(it.symbol)) &&
      freshSnapshotBySymbol.get(it.symbol) > (it.nativeSnapshotAt ?? 0));
    if (!force && !snapshotCanRetry && keyNow === state.lastAuditKey && (Date.now() - state.lastAuditTs) < 18000 && state.top5Audited.length) {
      const picked = new Map(top5Seed.map(item => [item.symbol, item.rawCoin?.__eassetsRangeLevels ?? {}]));
      state.top5Audited.forEach(item => { if (picked.has(item.symbol)) item.eassetsRangeLevels = picked.get(item.symbol); });
      renderSuperPanelDom(); return state.top5Audited;
    }

    state.auditingTop5 = true; renderSuperPanelDom();
    try {
      var pullAux = await Promise.all([
        (Date.now() - Number((state.liq24x7 && state.liq24x7.updatedAt) || 0) > 45000) ? fbJson('liquidity_24x7', 'GET') : Promise.resolve(state.liq24x7),
        !state.brain16d ? fbJson('ml_brain_live', 'GET') : Promise.resolve(state.brain16d),
        fetchKlinesCached('BTCUSDT', entryTf, 240)
      ]);
      if (pullAux[0]) state.liq24x7 = pullAux[0];
      if (pullAux[1]) state.brain16d = pullAux[1];
      var btcTf = pullAux[2];

      var audited = await Promise.all(top5Seed.map(function (cand) { return auditCoinAcross3Engines(cand, state.tf, btcTf); }));
      audited.sort(function (a, b) {
        if (a.readyToEnter !== b.readyToEnter) return a.readyToEnter ? -1 : 1;
        return (b.ensembleScore - a.ensembleScore);
      });

      root.SuperSnapshot?.publish(audited);
      state.top5Audited = audited; state.lastAuditKey = keyNow; state.lastAuditTs = Date.now();
      return audited;
    } finally { state.auditingTop5 = false; renderSuperPanelDom(); }
  }

  function setBucketFilter(bucketId) {
    if (!BUCKET_META[bucketId]) return;
    state.activeBucketFilter = bucketId;
    savePrefs();
    evaluateSuperFunnel();
    refreshTop5DeepAudit(true);
  }

  function toggleOnlyBinanceAlphaMode() {
    state.onlyBinanceAlpha = !state.onlyBinanceAlpha; savePrefs();
    fbJson('telegram_cloud_config', 'PATCH', { onlyBinanceAlpha: state.onlyBinanceAlpha, updatedAt: Date.now() });
    evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true);
    toast(state.onlyBinanceAlpha ? '🟡 SÓ BINANCE ALPHA ATIVO (3 Gavetas + Bot Nuvem travados em Alpha)!' : '🌐 Todas as Altcoins nas 3 Gavetas ativas.', state.onlyBinanceAlpha ? 'warn' : 'ok');
  }

  function toggleManualAlphaTag(sym) {
    var clean = normSym(sym); if (!clean) return;
    var map = state.alphaRegistry.manualAlphaMap || {}, curClass = classifyBinanceAlphaCoin(clean, 0, {});
    map[clean] = !curClass.isAlpha; state.alphaRegistry.manualAlphaMap = map; lsSet(LS_ALPHA_MANUAL_KEY, map);
    evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true);
    toast(map[clean] ? ('🟡 ' + clean + ' marcada como Binance Alpha!') : ('Tag Alpha removida de ' + clean), 'warn');
  }

  async function dispatchToPaperBot(auditedItem, isManual) {
    if (!auditedItem?.plan) {
      var reason = 'Sinal sem plano de execução.';
      if (isManual) toast(reason, 'warn');
      return { ok: false, reason: reason };
    }
    if (!auditedItem.readyToEnter) {
      var blocked = auditedItem.reason || 'Gatilho ainda não confirmado.';
      if (isManual) toast(blocked, 'warn');
      return { ok: false, reason: blocked };
    }
    var p = auditedItem.plan, alphaTag = auditedItem.isBinanceAlpha ? ' · 🟡ALPHA' : '';
    var control = root && root.EncryptosEngineControl ? root.EncryptosEngineControl.getConfig() : null;
    var risk = control && control.risk || {};
    var selectedLev = Number(risk.maxLeverage || 10);
    if (risk.leverageMode !== 'FIXED' && Number(p.leverage) > 0) selectedLev = Math.min(selectedLev, Number(p.leverage));
    var orderPayload = {
      symbol: auditedItem.symbol, tf: auditedItem.tf, side: 'LONG', entry: p.entry, stop: p.stop,
      liq1: p.liq1, liq2: Number(p.liq2 || (p.entry + (p.target - p.entry) * 0.62)), target: p.target,
      leverage: selectedLev, stopMode: risk.stopMode || 'STRUCTURAL', beTriggerPct: Number(risk.beTriggerRoePct ?? 8),
      plan: p,
      adaptiveRiskPlan: auditedItem.adaptiveRiskPlan || null,
      paperTrigger:auditedItem.paperTrigger || null,
      oiTrend:auditedItem.structureAudit?.entryDecision?.data?.oiTrend,
      score: Number(auditedItem.ensembleScore) || 0,
      atrPct: Number(auditedItem.atrPct || 0), maxStopPct: Number(risk.maxStopPct || 3),
      isBinanceAlpha: Boolean(auditedItem.isBinanceAlpha),
      strategyKey: auditedItem.chosenEngine.id.slice(0,2),
      strategyName: auditedItem.chosenEngine.shortName + ' (' + auditedItem.accumLabel + alphaTag + ')',
      signalAudit: {
        version: 1, capturedAt: Date.now(), source: 'SUPER_PANEL_RADAR',
        symbol: auditedItem.symbol, timeframe: auditedItem.tf, phase: auditedItem.phase || null,
        engine: auditedItem.chosenEngine.shortName, engineId: auditedItem.chosenEngine.id,
        bucket: auditedItem.paperBucket || auditedItem.bucket, scoutedBucket:auditedItem.bucket, bucketState: auditedItem.bucketState,
        accumulation: auditedItem.accumLabel, alpha: Boolean(auditedItem.isBinanceAlpha),
        readyToEnter: Boolean(auditedItem.readyToEnter), reason: auditedItem.reason || null,
        veto: auditedItem.shieldVeto || null, lenses: Array.isArray(auditedItem.lenses) ? auditedItem.lenses.slice(0, 8) : [],
        scores: auditedItem.scores || null, ensembleScore: auditedItem.ensembleScore ?? null,
        metrics: {
          oiTrend: auditedItem.oiEff ?? null, oi4h: auditedItem.oiTr4h ?? null,
          expBtc5m: auditedItem.eb5 ?? null, lsrTrend5m: auditedItem.lsrTr5 ?? null,
          tradesPerMinute: auditedItem.trMin1 ?? null, hftRatio: auditedItem.tpsRatio ?? null,
          atrPct: auditedItem.atrPct ?? null, takerRatio: auditedItem.closedTaker ?? null, takerContext: auditedItem.flowEvidence || null, rsi5m: auditedItem.rsi5 ?? null,
          rsi15m: auditedItem.rsi15 ?? null, distanceEma29Pct: auditedItem.distEma29Pct ?? null,
          distanceBaseAtr: auditedItem.effDistBaseAtr ?? null, ltbBroken: Boolean(auditedItem.ltbBroken)
        },
        plan: { entry: p.entry, stop: p.stop, stopPct: p.stopPct ?? null, breakEven: p.bePx ?? null, liq1: p.liq1, liq2: Number(p.liq2 || (p.entry + (p.target - p.entry) * 0.62)), target: p.target, leverage: p.leverage ?? null, leverageReason: p.leverageReason ?? null, riskTier: p.riskTier ?? null, netRR: p.netRR ?? null },
        structureAudit: auditedItem.structureAudit || null,
        paperTrigger:auditedItem.paperTrigger || null,
        macro: auditedItem.macro || null
      },
      ts: Date.now()
    };
    if (state.pendingManual.has(auditedItem.symbol)) return {ok:false, reason:'Abertura pendente'};
    state.pendingManual.add(auditedItem.symbol);
    var result;
    try {
      if (typeof root.EncryptosPaperTelegram?.openPaperPosition !== 'function') {
        result = { ok: false, reason: 'Executor Paper indisponível. Nenhuma ordem enviada.' };
      } else {
        result = await root.EncryptosPaperTelegram.openPaperPosition(orderPayload, {
          manual: Boolean(isManual), source: auditedItem.chosenEngine.shortName
        });
      }
    } catch (error) {
      result = { ok: false, reason: error?.message || 'Falha ao executar a ordem no Paper Bot.' };
    }
    state.pendingManual.delete(auditedItem.symbol);
    if (result?.ok !== true) {
      result = { ok: false, reason: result?.reason || 'O Paper Bot não confirmou a abertura.' };
    }
    if (isManual) {
      toast(result.ok ? ('🚀 ' + auditedItem.symbol + ' (' + auditedItem.chosenEngine.shortName + alphaTag + ') aberta no Paper Bot!') : ('🛑 ' + result.reason), result.ok ? 'ok' : 'warn');
    }
    return result;
  }

  function renderPaperSwitch() {
    document.querySelectorAll('[data-worker-symbol]').forEach(function (line) {
      const api = root.EncryptosBacktestTelegramPaper;
      const item=state.top5Audited.find(row=>row.symbol===line.dataset.workerSymbol);
      line.textContent = api?.workerTriggerVerdict?.({symbol:line.dataset.workerSymbol,tf:item?.tf,side:'LONG',paperTrigger:item?.paperTrigger}) ||
        api?.workerVerdict?.(line.dataset.workerSymbol) || 'Cloud · consultando';
    });
    const button = document.getElementById('eq-se-btn-autoexec');
    if (!button) return;
    const api = root.EncryptosBacktestTelegramPaper;
    const status = api?.paperStatus?.();
    button.textContent = 'Auto Paper · ' + (status?.label || 'Sem confirmação');
    button.classList.toggle('is-green', Boolean(status?.active));
    button.title = !status?.confirmed ? 'Consultar worker' : status.paused ? 'Retomar Paper na nuvem' : 'Pausar Paper na nuvem';
    button.disabled = !api?.togglePauseCloudBot;
    button.onclick = async function () {
      button.disabled = true;
      try { await api.togglePauseCloudBot(); } finally { renderPaperSwitch(); }
    };
  }

  function toggleCoinInC3(sym) {
    var clean = normSym(sym); if (!clean) return;
    var map = lsGet(LS_C3_KEY, {}) || {}, added = !map[clean];
    if (added) map[clean] = { addedAt: Date.now(), note: 'Aprovada no Super Painel v1.4' }; else delete map[clean];
    lsSet(LS_C3_KEY, map);
    fbJson('curadoria_c3_cloud', 'PUT', { updatedAt: Date.now(), symbols: Object.keys(map), map: map });
    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.buildCuradoriaData === 'function') { try { root.EncryptosCuradoriaC1C3.buildCuradoriaData(); } catch (_) {} }
    evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true);
    toast(added ? ('★ ' + clean + ' incluída na C3!') : ('Removida da C3: ' + clean), added ? 'ok' : 'warn');
  }

  function applyUnifiedCleanModeToSubHosts() {
    if (typeof document === 'undefined') return;
    ['eq-m3-macro-bots-host', 'eq-m4-forca-btc-host', 'eq-m5-curadoria-host'].forEach(function (id) {
      var el = document.getElementById(id);
      if (id==='eq-m4-forca-btc-host') return;
      if (el) el.style.display = (state.unifiedCleanMode && !el.getAttribute('data-se-manual-peek')) ? 'none' : '';
    });
  }

  function peekSubModuleHost(hostId, openFn) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById(hostId); if (!el) return;
    if (hostId==='eq-m4-forca-btc-host' && !el.hidden && el.style.display!=='none') {
      root.EncryptosForcaBtcLenses?.collapse?.();
      return;
    }
    if (el.style.display !== 'none' && el.getAttribute('data-se-manual-peek') === '1') {
      el.removeAttribute('data-se-manual-peek');
      if (state.unifiedCleanMode) el.style.display = 'none';
      return;
    }
    el.setAttribute('data-se-manual-peek', '1'); el.style.display = '';
    if (typeof openFn === 'function') { try { openFn(); } catch (_) {} }
    setTimeout(function () { try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {} }, 80);
  }

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style'); st.id = STYLE_ID;
    st.textContent =
      '.eq-se-shell{background:linear-gradient(180deg,rgba(16,16,20,.98) 0%,rgba(9,9,11,.99) 100%);border:1px solid #282830;border-radius:18px;padding:14px;font-family:"JetBrains Mono",monospace;font-variant-numeric:tabular-nums;box-shadow:0 14px 36px rgba(0,0,0,.62)}' +
      '.eq-se-btn{height:29px;padding:0 10px;border-radius:9px;border:1px solid #32323b;background:#141418;color:#e4e4e7;font:700 10.5px "JetBrains Mono",monospace;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;white-space:nowrap}' +
      '.eq-se-btn.is-on{background:#fff;color:#050506;border-color:#fff;font-weight:800}' +
      '.eq-se-btn.is-green{background:rgba(0,255,136,.14);color:#00ff88;border-color:rgba(0,255,136,.45)}' +
      '.eq-se-btn.is-alpha{background:rgba(249,115,22,.18);color:#f97316;border-color:rgba(249,115,22,.65);font-weight:800}' +
      '.eq-se-bktbtn{height:31px;padding:0 11px;border-radius:10px;border:1px solid #2a2a33;background:#0c0c0e;color:#a1a1aa;font:700 10.5px "JetBrains Mono",monospace;display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap;transition:all .15s}' +
      '.eq-se-bktbtn.is-active{background:#fff;color:#050506;border-color:#fff;font-weight:800}' +
      '.eq-se-alphabadge{padding:1px 5px;border-radius:5px;background:rgba(249,115,22,.15);border:1px solid rgba(249,115,22,.55);color:#f97316;font-size:9px;font-weight:800;white-space:nowrap}' +
      '.eq-se-gchip{padding:4px 8px;border-radius:8px;font-size:10px;font-weight:700;border:1px solid #27272f;background:#0c0c0e;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}' +
      '.eq-se-top10-pill{min-width:198px;background:#070709;border:1px solid #232329;border-radius:12px;padding:8px 10px;cursor:pointer}' +
      '.eq-se-card5{background:#060608;border:1px solid #26262e;border-radius:15px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:9px}' +
      '.eq-se-card5.is-ready{border-color:rgba(0,255,136,.6);box-shadow:0 0 22px rgba(0,255,136,.09)}' +
      '.eq-se-ebar{height:5px;border-radius:99px;background:#18181e;overflow:hidden}';
    document.head.appendChild(st);
  }

  function renderSuperPanelDom() {
    if (typeof document === 'undefined') return;
    applyUnifiedCleanModeToSubHosts();
    var host = document.getElementById(HOST_ID); if (!host) return;

    var hdrBtn = document.getElementById('eq-btn-toggle-super-ensemble');
    var readyCnt = state.top5Audited.filter(function (x) { return x.readyToEnter; }).length;
    if (hdrBtn) {
      hdrBtn.setAttribute('aria-expanded', String(state.open));
      hdrBtn.setAttribute('aria-label', state.open ? 'Recolher Super Painel' : 'Abrir Super Painel');
      hdrBtn.innerHTML = '<span>' + (state.onlyBinanceAlpha ? '🟡 Alpha 3G' : '⚡ Super Funil') + '</span>' +
        '<span style="padding:0 5px;border-radius:99px;background:' + (readyCnt > 0 ? 'rgba(0,255,136,.2)' : '#232329') + ';color:' + (readyCnt > 0 ? '#00ff88' : '#a1a1aa') + ';font-size:9.5px;">' + readyCnt + '/5</span>';
    }
    if (!state.open) { host.innerHTML = ''; host.style.display = 'none'; return; }
    host.style.display = 'block';

    var rg = state.btcRegime || { label: 'Sincronizando BTC...', inAnyReset: false, bots: [] };
    var bc = state.bucketCounts || { E1_WAVE_START: 0, E2_PULLBACK: 0, E3_NEW_OPPORTUNITY: 0 };
    var totQual = (state.allQualified && state.allQualified.length) || 0;

    var bucketTabsHtml = [
      { id: 'ALL', icon: '🌐', text: 'Todas', cnt: totQual },
      { id: 'E1_WAVE_START', icon: '🚀', text: 'Começo da Onda', cnt: bc.E1_WAVE_START || 0 },
      { id: 'E2_PULLBACK', icon: '🔄', text: 'Em Pullback', cnt: bc.E2_PULLBACK || 0 },
      { id: 'E3_NEW_OPPORTUNITY', icon: '🎯', text: 'Nova Oportunidade', cnt: bc.E3_NEW_OPPORTUNITY || 0 }
    ].map(function (tab) {
      var isAct = state.activeBucketFilter === tab.id;
      return '<button type="button" data-se-bkt="' + tab.id + '" class="eq-se-bktbtn' + (isAct ? ' is-active' : '') + '">' +
        '<span>' + tab.icon + ' ' + esc(tab.text) + '</span>' +
        '<span style="padding:1px 6px;border-radius:99px;font-size:9.5px;background:' + (isAct ? '#050506' : '#18181f') + ';color:' + (isAct ? '#00ff88' : '#e4e4e7') + ';">' + tab.cnt + '</span>' +
      '</button>';
    }).join('');

    var gChipsHtml = SUBBOT_META.map(function (gm) {
      var userOn = state.enabledBots[gm.id] !== false;
      var regBot = (rg.bots || []).find(function (b) { return b.id === gm.id; });
      var regAllowed = !regBot || regBot.allowed !== false;
      var activeOk = userOn && regAllowed, dotCol = !userOn ? '#71717a' : (regAllowed ? '#00ff88' : '#ff1e42');
      return '<button type="button" data-se-gbot="' + gm.id + '" title="' + esc(gm.label + ' — ' + gm.rule) + '" class="eq-se-gchip" style="opacity:' + (activeOk ? '1' : '0.68') + ';border-color:' + (activeOk ? 'rgba(0,255,136,.32)' : '#27272f') + ';">' +
        '<span style="width:6px;height:6px;border-radius:99px;background:' + dotCol + ';"></span><strong style="color:#fff;">' + gm.id + '</strong>' +
        '<span style="color:' + dotCol + ';font-size:9px;">' + (!userOn ? 'OFF' : (regAllowed ? 'ON' : 'VETO')) + '</span></button>';
    }).join('');

    var top10Html = state.top10.length
      ? '<div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;" class="clean-scroll">' +
          state.top10.map(function (c, idx) {
            var isTrig = c.bucketState === 'TRIGGERED';
            var borderStyle = isTrig ? 'border-color:rgba(0,255,136,.48);' : 'border-color:rgba(249,115,22,.35);';
            return '<div data-se-pick-sym="' + esc(c.symbol) + '" class="eq-se-top10-pill" style="' + borderStyle + '">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:5px;">' +
                '<div style="display:flex;align-items:center;gap:4px;min-width:0;">' +
                  '<span style="font-size:9.5px;color:' + (isTrig ? '#00ff88' : '#f97316') + ';font-weight:800;">' + (isTrig ? '⚡' : '⏳') + '#' + (idx + 1) + '</span>' +
                  '<strong style="font-size:12px;color:#fff;" class="truncate">' + esc(c.shortSym) + '</strong>' +
                  (c.isBinanceAlpha ? '<span class="eq-se-alphabadge">α</span>' : '') +
                '</div>' +
                '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ' + scoreBadgeClass(c.ensembleScore) + '">' + c.ensembleScore + '</span>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:9.5px;color:#e4e4e7;margin-top:4px;">' +
                '<span>' + esc(c.bucketShortTag) + '</span>' +
                '<span class="' + (isTrig ? 'sem-great' : 'sem-warn') + '">' + (isTrig ? 'PRÉ-SINAL' : 'ARMANDO') + '</span>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:9px;color:#8a8a95;margin-top:3px;">' +
                '<span>' + c.trMin1 + '/m (' + c.tpsRatio + 'x)</span>' +
                '<span>OI5 ' + fmtSigned(c.oiEff, 1) + ' · 4H ' + fmtSigned(c.oiTr4h, 0) + '</span>' +
              '</div></div>';
          }).join('') + '</div>'
      : '<div style="padding:12px;border-radius:12px;background:#070709;border:1px solid #232329;color:#8a8a95;font-size:11px;">' +
          'Nenhuma moeda qualificada nesta gaveta no momento (Faca Caindo e Moedas Zumbis foram filtradas).' + '</div>';

    var top5Html = state.auditingTop5 && !state.top5Audited.length
      ? '<div style="padding:16px;border-radius:13px;background:#070709;border:1px solid #232329;color:#d4d4d8;font-size:11px;">⏳ Auditando candles perpétuos (FAPI) e 3 Gavetas para as <strong>Top 5</strong>...</div>'
      : (!state.top5Audited.length
        ? '<div style="padding:14px;border-radius:13px;background:#070709;border:1px solid #232329;color:#8a8a95;font-size:11px;">Nenhuma oportunidade ativa para esta gaveta agora.</div>'
        : '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(284px,1fr));gap:10px;">' +
            state.top5Audited.map(function (it, idx) {
              var p = it.plan || {}, engM = it.chosenEngine || ENGINE_CATALOG.E1_BOX_IGNITION;
              var stBadge = it.readyToEnter
                ? '<span class="px-2 py-0.5 rounded-md badge-great text-[9.5px] font-extrabold">🟢 GATILHO LOCAL</span>'
                : it.monitoringState === 'WAIT_EASSETS'
                  ? '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">⏳ AGUARDANDO EASSETS</span>'
                : (it.shieldVeto
                  ? '<span class="px-2 py-0.5 rounded-md badge-bad text-[9.5px] font-bold">' + (it.monitoringState === 'WAIT_E1' ? '⏳ AGUARDAR FECHAMENTO' : it.monitoringState === 'WAIT_E2' ? '⏳ AGUARDAR RETESTE' : it.monitoringState === 'WAIT_E3' ? '⏳ AGUARDAR NOVA CAIXA' : it.monitoringState === 'WAIT_CANDLES' ? '⏳ SEM VELAS CONFIRMADAS' : it.monitoringState === 'WAIT_SETUP' ? '⏳ A CONFIRMAR MOLDE' : it.monitoringState === 'WAIT_PULLBACK' ? '⏳ AGUARDAR PULLBACK' : it.monitoringState === 'PULLBACK_FORMING' ? '⏳ PULLBACK EM FORMAÇÃO' : it.monitoringState === 'WAIT_DATA' ? '⏳ SEM TAKER MEDIDO' : it.monitoringState === 'WAIT_FLOW' ? '⏳ AGUARDAR FLUXO' : '🛡️ VETO ESCUDO') + '</span>'
                  : '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">🟡 ARMANDO BASE</span>');
              var lensTags = (it.lenses && it.lenses.length)
                ? it.lenses.slice(0, 4).map(function (l) {
                    return String(l).indexOf('ALPHA') !== -1
                      ? '<span class="eq-se-alphabadge">' + esc(l) + '</span>'
                      : '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #2a2a33;font-size:9px;color:#d4d4d8;">' + esc(l) + '</span>';
                  }).join('')
                : '';

              return '<div class="eq-se-card5' + (it.readyToEnter ? ' is-ready' : '') + '">' +
                '<div>' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
                    '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
                      '<span style="font-size:10px;color:' + (it.readyToEnter ? '#00ff88' : '#f97316') + ';font-weight:800;">TOP ' + (idx + 1) + '</span>' +
                      '<strong style="font-size:14px;color:#fff;">' + esc(it.symbol) + '</strong>' +
                      '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #32323b;font-size:9.5px;color:#fff;font-weight:700;">' + esc(it.subBotId) + ' · ' + esc(it.curTier) + '</span>' +
                    '</div>' + stBadge +
                  '</div>' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:#a1a1aa;margin-top:4px;">' +
                    '<span>$' + fmtPx(it.price) + ' <span class="' + (it.chg1d >= 0 ? 'sem-good' : 'sem-bad') + '">(' + fmtSigned(it.chg1d, 1, '%') + ')</span></span>' +
                    '<span>4P <strong style="color:#fff;">' + (it.classic4P || '--') + '</strong> · Score <strong class="sem-great">' + it.ensembleScore + '</strong></span>' +
                  '</div>' +
                  '<div style="margin-top:7px;padding:7px 9px;border-radius:10px;background:#0c0c10;border:1px solid #23232b;">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;">' +
                      '<strong style="color:' + (it.readyToEnter ? '#00ff88' : '#f97316') + ';">' + engM.icon + ' ' + esc(engM.shortName) + '</strong>' +
                      '<span style="font-size:9.5px;color:#8a8a95;">Dist. local ' + (it.effDistBaseAtr != null ? it.effDistBaseAtr : '--') + ' ATR' + (it.ltbBroken ? ' · ↑LTB' : '') + '</span>' +
                    '</div>' +
                    '<div style="font-size:11px;color:#d4d4d8;margin-top:4px;line-height:1.4;">Radar · ' + esc(it.tf) + ' · ' + esc(it.reason || '') + '</div>' +
                    (it.phaseEvidence ? '<div style="font-size:11px;margin-top:4px;color:#8a8a95;">Fase local fechada · ' +
                      esc(it.phaseEvidence.status === 'UNAVAILABLE' ? 'sem janela confiável' : it.phaseEvidence.phase +
                      (it.phaseEvidence.status === 'PARTIAL' ? ' · dados parciais' : '')) + '</div>' : '') +
                    '<div style="font-size:11px;margin-top:4px;color:#d4d4d8;">' +
                      esc(root.EncryptosE123Decision?.describeEassetsRange?.(it.eassetsRangeLevels,it.tf) || 'Range eAssets · indisponível') + '</div>' +
                    '<div style="font-size:10px;margin-top:4px;color:#a1a1aa;">' +
                      esc(root.EncryptosE123Decision?.describeUsdMTrigger?.(it.structureAudit?.paperTrigger || it.paperTrigger) || 'Gatilho USD-M · não confirmado') +
                      ' · corredor ' + esc(root.EncryptosE123Decision?.describePaperCorridor?.(it.structureAudit?.corridor) || 'não medido') +
                      (it.structureAudit?.emaException ? ' · base confirmada acima da EMA' : '') + '</div>' +
                    '<div data-worker-symbol="' + esc(it.symbol) + '" style="font-size:11px;color:var(--eq-cyan);margin-top:5px;overflow-wrap:anywhere;"></div>' +
                    '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-top:6px;font-size:9px;color:#8a8a95;">' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🚀 E1</span><strong style="color:#fff;">' + (it.scores ? it.scores.E1 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E1 : 0) + '%;background:' + (engM.id === 'E1_BOX_IGNITION' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🔄 E2</span><strong style="color:#fff;">' + (it.scores ? it.scores.E2 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E2 : 0) + '%;background:' + (engM.id === 'E2_RELOAD_INCUBATOR' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🎯 E3</span><strong style="color:#fff;">' + (it.scores ? it.scores.E3 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E3 : 0) + '%;background:' + (engM.id === 'E3_SWEEP_LTB' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">' + lensTags + '</div>' +
                  '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;margin-top:7px;padding:7px 9px;border-radius:10px;background:#0a0a0d;border:1px solid #1f1f26;font-size:10px;color:#a1a1aa;">' +
                    '<div>Ent: <strong style="color:#fff;">$' + fmtPx(p.entry) + '</strong></div>' +
                    (it.structuralStopVeto ? '<div>Stop: <strong class="sem-bad">Estrutural inviável</strong> (sem plano aprovado)</div>' : '<div>Stop: <strong class="sem-bad">$' + fmtPx(p.stop) + '</strong> <span style="font-size:9px;">(-' + (p.stopPct || '--') + '%)</span></div>') +
                    '<div>0x0 ATR: <strong class="sem-good">$' + fmtPx(p.bePx) + '</strong></div>' +
                    '<div>Surf: <strong class="sem-great">$' + fmtPx(p.target) + '</strong> <span style="font-size:9px;">(' + (p.netRR || '--') + 'R)</span></div>' +
                    '<div>HFT: <strong style="color:#fff;">' + (it.trMin1 || 0) + '/m (' + (it.tpsRatio || 1).toFixed(1) + 'x)</strong></div>' +
                    '<div>OI 5m/4h: <strong class="' + ((it.oiEff || 0) > 0 ? 'sem-great' : 'sem-warn') + '">' + fmtSigned(it.oiEff, 1) + ' / ' + fmtSigned(it.oiTr4h || 0, 0) + '</strong></div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;padding-top:6px;border-top:1px solid #1c1c22;">' +
                  '<div style="display:flex;gap:5px;">' +
                    '<button type="button" data-se-exec="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.readyToEnter ? 'is-green' : '') + '" style="height:26px;font-size:10px;">' + (it.readyToEnter ? '🚀 Paper Bot' : '⏳ Aguardar') + '</button>' +
                    '<a href="./chart.html?symbol=' + encodeURIComponent(it.symbol) + '&tf=' + encodeURIComponent(it.tf) + '" class="eq-se-btn" style="height:26px;font-size:10px;text-decoration:none;">📈 Chart</a>' +
                    '<a href="./desk.html?symbol=' + encodeURIComponent(it.symbol) + '&tf=' + encodeURIComponent(it.tf) + '" class="eq-se-btn" style="height:26px;font-size:10px;text-decoration:none;">⚡ Desk</a>' +
                  '</div>' +
                  '<div style="display:flex;gap:4px;">' +
                    '<button type="button" data-se-alphatag="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.isBinanceAlpha ? 'is-alpha' : '') + '" style="height:26px;padding:0 6px;font-size:9.5px;" title="Marcar/Desmarcar Binance Alpha">α</button>' +
                    '<button type="button" data-se-12pts="' + esc(it.symbol) + '" class="eq-se-btn" style="height:26px;padding:0 7px;font-size:9.5px;">12Pts</button>' +
                    '<button type="button" data-se-c3="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.inC3 ? 'is-on' : '') + '" style="height:26px;padding:0 7px;font-size:10px;">★ C3</button>' +
                  '</div>' +
                '</div></div>';
            }).join('') + '</div>');

    host.innerHTML =
      '<div class="eq-se-shell space-y-3 mb-3.5" style="' + (state.onlyBinanceAlpha ? 'border-color:rgba(249,115,22,.45);' : '') + '">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13.5px;color:#fff;">⚡ SUPER PAINEL v1.4 — 3 GAVETAS (COMEÇO DA ONDA · PULLBACK · NOVA OPORTUNIDADE)</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (rg.inAnyReset ? 'badge-bad' : 'badge-great') + '">' + esc(rg.label) + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Lote: <strong style="color:#fff;">' + state.universeCount + '</strong> · Pré-sinais: <strong class="sem-great">' + state.triadAliveCount + '</strong> · Armando na Base: <strong class="sem-warn">' + state.armingCount + '</strong> · Vetadas (Faca/Zumbi): <strong class="sem-bad">' + state.falseMoveVetoCount + '</strong>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">' +
            '<button type="button" id="eq-se-btn-onlyalpha" class="eq-se-btn ' + (state.onlyBinanceAlpha ? 'is-alpha' : '') + '">' +
              (state.onlyBinanceAlpha ? ('🟡 Só Alpha: ON (' + state.alphaActiveInUniverse + ')') : ('⚪ Só Alpha: OFF (' + state.alphaActiveInUniverse + ')')) +
            '</button>' +
            '<div style="display:inline-flex;background:#08080a;border:1px solid #232329;border-radius:9px;padding:2px;">' +
              ['5m', '15m', '1h'].map(function (t) { return '<button type="button" data-se-tf="' + t + '" style="padding:3px 8px;border-radius:7px;font-size:10px;font-weight:800;cursor:pointer;border:0;background:' + (state.tf === t ? '#fff' : 'transparent') + ';color:' + (state.tf === t ? '#050506' : '#8a8a95') + ';">' + t.toUpperCase() + '</button>'; }).join('') +
            '</div>' +
            '<button type="button" id="eq-se-btn-autoexec" class="eq-se-btn" disabled>Auto Paper · Consultando</button>' +
            '<button type="button" id="eq-se-btn-cleanmode" class="eq-se-btn ' + (state.unifiedCleanMode ? 'is-on' : '') + '">' + (state.unifiedCleanMode ? '🎛️ Unificado' : '📑 Tudo Aberto') + '</button>' +
            '<button type="button" id="eq-se-btn-refresh" class="eq-se-btn">' + (state.auditingTop5 ? '⏳...' : '↻ Auditar') + '</button>' +
          '</div>' +
        '</div>' +

        '<!-- SELETOR 1-TOQUE DAS 3 GAVETAS OPERACIONAIS -->' +
        '<div style="display:flex;align-items:center;gap:6px;overflow-x:auto;padding-bottom:2px;" class="clean-scroll">' +
          bucketTabsHtml +
        '</div>' +

        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
          '<div style="display:flex;align-items:center;gap:5px;overflow-x:auto;padding-bottom:2px;" class="clean-scroll">' +
            '<span style="font-size:10px;color:#8a8a95;font-weight:700;margin-right:2px;">🛡️ ESCUDO:</span>' + gChipsHtml +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:5px;overflow-x:auto;" class="clean-scroll">' +
            '<button type="button" id="eq-se-peek-m3" class="eq-se-btn" style="height:25px;font-size:9.8px;">🧭 Detalhe Macro</button>' +
            '<button type="button" id="eq-se-peek-m4" class="eq-se-btn" style="height:25px;font-size:9.8px;">⚓ 16 Lentes BTC</button>' +
            '<button type="button" id="eq-se-peek-m5" class="eq-se-btn" style="height:25px;font-size:9.8px;">🗂️ Curadoria C1–C3</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:10.5px;">' +
            '<strong style="color:#e4e4e7;">1️⃣ RADAR TOP 10 (⚡ PRÉ-SINAL + ⏳ ARMANDO NA BASE · SEM FACA CAINDO / ZUMBIS)</strong>' +
            '<span style="color:#71717a;font-size:9.5px;">Pass-Through F1 Copy + HFT 1D</span>' +
          '</div>' + top10Html +
        '</div>' +
        '<div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;font-size:10.5px;">' +
            '<strong style="color:#00ff88;">2️⃣ TOP 5 AUDITORIA DE CANDLES (🚀 E1 Começo | 🔄 E2 Pullback | 🎯 E3 Nova Oportunidade)</strong>' +
            '<span style="color:#8a8a95;font-size:9.5px;">Base Dinâmica EMA21/Caixa · Pós-0,15% custos</span>' +
          '</div>' + top5Html +
        '</div></div>';

    var bAlpha = document.getElementById('eq-se-btn-onlyalpha'); if (bAlpha) bAlpha.onclick = toggleOnlyBinanceAlphaMode;
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-bkt]'), function (b) { b.onclick = function () { setBucketFilter(b.getAttribute('data-se-bkt')); }; });
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-tf]'), function (b) { b.onclick = function () { state.tf = b.getAttribute('data-se-tf'); savePrefs(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }; });
    renderPaperSwitch();
    var bClean = document.getElementById('eq-se-btn-cleanmode'); if (bClean) bClean.onclick = function () { state.unifiedCleanMode = !state.unifiedCleanMode; savePrefs(); ['eq-m3-macro-bots-host', 'eq-m4-forca-btc-host', 'eq-m5-curadoria-host'].forEach(function (id) { var el = document.getElementById(id); if (el) el.removeAttribute('data-se-manual-peek'); }); renderSuperPanelDom(); };
    var bRef = document.getElementById('eq-se-btn-refresh'); if (bRef) bRef.onclick = function () { top5AuditCache.clear(); ensureBinanceAlphaRegistryLoaded(true).then(function () { refreshTop5DeepAudit(true); }); };
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-gbot]'), function (b) { b.onclick = function () { var gid = b.getAttribute('data-se-gbot'); state.enabledBots[gid] = state.enabledBots[gid] === false; savePrefs(); fbJson('telegram_cloud_config/enabledBots', 'PATCH', state.enabledBots); evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }; });
    var pM3 = document.getElementById('eq-se-peek-m3'); if (pM3) pM3.onclick = function () { peekSubModuleHost('eq-m3-macro-bots-host', root.EncryptosBtcRegimeBots && root.EncryptosBtcRegimeBots.refresh); };
    var pM4 = document.getElementById('eq-se-peek-m4'); if (pM4) pM4.onclick = function () { peekSubModuleHost('eq-m4-forca-btc-host', function () { if (root.EncryptosForcaBtcLenses) root.EncryptosForcaBtcLenses.openLens(); }); };
    var pM5 = document.getElementById('eq-se-peek-m5'); if (pM5) pM5.onclick = function () { peekSubModuleHost('eq-m5-curadoria-host', function () { if (root.EncryptosCuradoriaC1C3) root.EncryptosCuradoriaC1C3.openTab(); }); };
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-pick-sym]'), function (el) { el.onclick = function () { if (root && typeof root.appSelectSymbol === 'function') root.appSelectSymbol(el.getAttribute('data-se-pick-sym'), true); }; });
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-12pts]'), function (el) { el.onclick = function () { if (root && typeof root.appSelectSymbol === 'function') root.appSelectSymbol(el.getAttribute('data-se-12pts'), true); }; });
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-alphatag]'), function (el) { el.onclick = function () { toggleManualAlphaTag(el.getAttribute('data-se-alphatag')); }; });
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-c3]'), function (el) { el.onclick = function () { toggleCoinInC3(el.getAttribute('data-se-c3')); }; });
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-exec]'), function (el) { el.onclick = function () { var item = state.top5Audited.find(function (x) { return x.symbol === el.getAttribute('data-se-exec'); }); if (item) dispatchToPaperBot(item, true); }; });
  }

  function mountDomHosts() {
    if (typeof document === 'undefined' || !document.body) return;
    var viewTop10 = document.getElementById('view-top10'); if (!viewTop10) return;
    injectStyles();
    if (!document.getElementById(HOST_ID)) { var sec = document.createElement('div'); sec.id = HOST_ID; viewTop10.insertBefore(sec, viewTop10.firstChild); }
    if (!document.getElementById('eq-btn-toggle-super-ensemble')) {
      var btn = document.createElement('button'); btn.id = 'eq-btn-toggle-super-ensemble'; btn.type = 'button'; btn.className = 'eq-se-btn is-green shrink-0';
      btn.onclick = function () { state.open = !state.open; savePrefs(); if (state.open && typeof root.switchMainTab === 'function') root.switchMainTab('top10'); renderSuperPanelDom(); };
      btn.setAttribute('aria-controls', HOST_ID);
      var toolbar = document.querySelector('[data-index-super-tools], #eq-unified-header-v1 .eq-uh-actions');
      if (toolbar) toolbar.appendChild(btn);
    }
    applyUnifiedCleanModeToSubHosts();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs(); mountDomHosts(); evaluateSuperFunnel(); renderSuperPanelDom();
    ensureBinanceAlphaRegistryLoaded(false).then(function () { evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }).catch(function () {});
    setTimeout(function () { mountDomHosts(); applyUnifiedCleanModeToSubHosts(); refreshTop5DeepAudit(false); }, 900);
    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq5:cloud-paper-history-updated', renderPaperSwitch);
      root.addEventListener('eq94:eassets-data', function () { mountDomHosts(); evaluateSuperFunnel(); refreshTop5DeepAudit(false); });
      root.addEventListener('eq:stages-updated', function () { evaluateSuperFunnel(); refreshTop5DeepAudit(false); });
    }
    setInterval(function () { if (typeof document !== 'undefined' && !document.hidden && document.getElementById('view-top10')) refreshTop5DeepAudit(false); }, 22000);
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  }

  return {
    VERSION: VERSION,
    ENGINE_CATALOG: ENGINE_CATALOG,
    BUCKET_META: BUCKET_META,
    SUBBOT_META: SUBBOT_META,
    extractEassetsMtfAccumulation: extractEassetsMtfAccumulation,
    extractHftMetricsF1Copy: extractHftMetricsF1Copy,
    ensureBinanceAlphaRegistryLoaded: ensureBinanceAlphaRegistryLoaded,
    classifyBinanceAlphaCoin: classifyBinanceAlphaCoin,
    setBucketFilter: setBucketFilter,
    toggleOnlyBinanceAlphaMode: toggleOnlyBinanceAlphaMode,
    toggleManualAlphaTag: toggleManualAlphaTag,
    collectUnified500Map: collectUnified500Map,
    resolveActiveBtcRegime: resolveActiveBtcRegime,
    evaluateSuperFunnel: evaluateSuperFunnel,
    auditCoinAcross3Engines: auditCoinAcross3Engines,
    refreshTop5DeepAudit: refreshTop5DeepAudit,
    toggleCoinInC3: toggleCoinInC3,
    getState: function () { return state; }
  };
});

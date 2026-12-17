/**
 * ENCRYPTOS QUANT v5 — SUPER PAINEL UNIFICADO v1.4.1 (3 GAVETAS OPERACIONAIS + RESGATE ANTI-NULL + VETO FACA CAINDO)
 * Arquivo Oficial: js/ui/super-ensemble-panel.js (v1.4.1)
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

  var VERSION = '1.4.1';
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
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';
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
  var top5AuditCache = new Map();

  var state = {
    open: true,
    unifiedCleanMode: true,
    onlyBinanceAlpha: false,
    activeBucketFilter: 'ALL', // 'ALL' | 'E1_WAVE_START' | 'E2_PULLBACK' | 'E3_NEW_OPPORTUNITY'
    tf: '15m',
    autoPaperExec: false,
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
    autoExecHistory: {}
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
      if (typeof p.autoPaperExec === 'boolean') state.autoPaperExec = p.autoPaperExec;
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
      tf: state.tf, autoPaperExec: state.autoPaperExec, enabledBots: state.enabledBots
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
    var rankOrd = 0;
    Object.keys(curated).forEach(function (k) {
      var sym = normSym(k);
      if (sym && sym.length >= 5 && curated[k] && typeof curated[k] === 'object' && !Array.isArray(curated[k])) {
        rankOrd++;
        out[sym] = Object.assign({ __panelRank: curated[k].__panelRank || rankOrd }, curated[k]);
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
          out[sym] = Object.assign({ __panelRank: rankOrd }, termState.rawSymbolsMap[k]);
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
    if (opts.alphaRegistry && typeof opts.alphaRegistry === 'object') {
      state.alphaRegistry = Object.assign({}, state.alphaRegistry, opts.alphaRegistry);
    }
    var btcRegime = opts.btcRegime && typeof opts.btcRegime === 'object'
      ? opts.btcRegime : resolveActiveBtcRegime(coinsMap);
    state.btcRegime = btcRegime;
    var btcObj = coinsMap.BTCUSDT || {};

    var c3Map = lsGet(LS_C3_KEY, {}) || {};
    if (Array.isArray(opts.c3Symbols)) opts.c3Symbols.forEach(function (s) { var sym = normSym(s); if (sym) c3Map[sym] = c3Map[sym] || { addedAt: Date.now(), source: 'cloud-c3' }; });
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

      var hasNullExp = (c['exp:5m'] === null || c['exp:5m'] === undefined) && (c['exp:1m'] === null || c['exp:1m'] === undefined);
      var oiUsd = num(c['oi:5m'] != null ? c['oi:5m'] : c.oi, 0);
      var alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, onboardMap, hasNullExp);
      if (alphaInfo.isAlpha) alphaInUniverse++;
      if (onlyAlpha && !alphaInfo.isAlpha) { nonAlphaSkipped++; return; }

      var hft = extractHftMetricsF1Copy(c);
      var accum = extractEassetsMtfAccumulation(c);

      var chg1d = num(c['price_change:1D'] != null ? c['price_change:1D'] : c.price_change_24h, 0);
      var oiTr5Raw = (c['oi_trend:5m'] !== null && c['oi_trend:5m'] !== undefined) ? num(c['oi_trend:5m'], null) : num(c.oi_trend, null);
      var oiTr4h = num(c['oi_trend:4h'], 0);
      var oiEff = (oiTr5Raw !== null && oiTr5Raw !== 0) ? oiTr5Raw : Number((oiTr4h * 0.22).toFixed(2));

      var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : c.lsr, 1.35);
      var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);
      var lsrTr4h = num(c['lsr_trend:4h'], 0);

      var exp1 = num(c['exp:1m'], 0);
      var exp5 = num(c['exp:5m'] != null ? c['exp:5m'] : c.exp, exp1);
      var exp15 = num(c['exp:15m'], exp5), exp1h = num(c['exp:1h'], exp15);

      var eb1 = num(c['exp_btc:1m'], 0);
      var eb5 = (c['exp_btc:5m'] !== null && c['exp_btc:5m'] !== undefined) ? num(c['exp_btc:5m'], 0) : null;
      if (!hasNullExp && (eb5 === null || eb5 === 0)) {
        var btcE5 = num(btcObj['exp:5m'], 0);
        eb5 = (exp5 !== 0 || btcE5 !== 0) ? Number((exp5 - btcE5).toFixed(2)) : 0;
      }
      var eb5Val = eb5 !== null ? eb5 : 0;
      var eb15 = num(c['exp_btc:15m'], eb5Val), eb1h = num(c['exp_btc:1h'], eb15), eb4h = num(c['exp_btc:4h'], eb1h), eb1d = num(c['exp_btc:1D'], 0);

      var rsi1 = Math.round(num(c['rsi:1m'], 50));
      var rsi5 = (c['rsi:5m'] !== null && c['rsi:5m'] !== undefined)
        ? Math.round(num(c['rsi:5m'], 50))
        : (hasNullExp ? Math.round(rsi1 * 0.88) : rsi1);
      var rsi15 = Math.round(num(c['rsi:15m'], rsi5));

      var sess = (c.__session && typeof c.__session === 'object') ? c.__session : {};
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
      var hftAlive = Boolean(hft.trMin1 >= 550 || hft.tpsRatio >= 1.25 || (hft.maxTl >= 1 && hft.trMin1 >= 300));
      var btcAndTrendTriggerOk = hasNullExp
        ? Boolean(oiEff >= 5.0 && (lsr5 <= 1.15 || lsrTr5 < -0.5))
        : Boolean(eb5Val > 0 && (exp5 > 0 || exp1 > 0.25));
      var tridentTriggered = Boolean(hftAlive && oiEff >= 0.35 && btcAndTrendTriggerOk && rsi5 <= 75);

      var hadFirstShot = Boolean(
        chg1d >= 12.0 || eb4h >= 25.0 || eb1d >= 80.0 || hft.trades1D >= 2200000 ||
        num(sess.hEb, 0) >= 3 || num(sess.pkEb, 0) >= 4.0
      );
      var hasSolidCause = Boolean(accum.hasHtfAccum || (accum.r5 >= 4 && hadFirstShot) || num(sess.hRng, 0) >= 4 || (hasNullExp && oiTr4h >= 40));
      if (hasSolidCause) mtfCauseCnt++;

      var bucket = null, bucketState = null, armingHint = '';

      // GAVETA 3 — 🎯 NOVA OPORTUNIDADE (2ª Onda / Reacumulação Pós-1º Tiro em Caixa 15m/1h R3-R5)
      if ((accum.hasHtfAccum || (hasNullExp && oiTr4h >= 40)) && hadFirstShot) {
        if (tridentTriggered) {
          bucket = 'E3_NEW_OPPORTUNITY'; bucketState = 'TRIGGERED';
        } else if (macroAlive && rsi5 >= 30 && rsi5 <= 60) {
          bucket = 'E3_NEW_OPPORTUNITY'; bucketState = 'ARMING';
          armingHint = '2º Andar (' + accum.label + ') · Aguardar romper LTB + OI 5m > 0';
        }
      }

      // GAVETA 2 — 🔄 EM PULLBACK (Tendência Ativa descansando na EMA 21/29 sem caixa longa)
      if (!bucket) {
        if (tridentTriggered && !accum.hasHtfAccum && accum.r5 < 3) {
          bucket = 'E2_PULLBACK'; bucketState = 'TRIGGERED';
        } else if (!tridentTriggered && hftAlive && (eb15 >= 3.0 || eb5Val >= 2.5) && eb1h > 0 && oiTr4h >= 15 && rsi5 >= 38 && rsi5 <= 62) {
          bucket = 'E2_PULLBACK'; bucketState = 'ARMING';
          armingHint = 'Respiro na Média (RSI ' + rsi5 + ') · Aguardar OI 5m voltar > 0';
        }
      }

      // GAVETA 1 — 🚀 COMEÇO DA ONDA (Raiz / 1º Tiro saindo de Caixa MTF R3-R5)
      if (!bucket) {
        if ((accum.maxRng >= 3 || hasNullExp) && tridentTriggered) {
          bucket = 'E1_WAVE_START'; bucketState = 'TRIGGERED';
        } else if (accum.maxRng >= 3 && oiEff >= 0.35 && (eb15 > 0 || eb1h > 0 || lsr5 <= 1.25) && rsi5 <= 62) {
          bucket = 'E1_WAVE_START'; bucketState = 'ARMING';
          armingHint = 'Absorvendo em ' + accum.label + ' c/ OI↑ · Aguardar EXP_BTC 5m > 0';
        }
      }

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
        ensembleScore: ensembleScore, asymmetryPotential: asymmetryPotential, rawCoin: c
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
    if (hit && (Date.now() - hit.ts) < 35000) return hit.rows;
    var parseK = function (arr, mult) {
      return arr.map(function (k) {
        var o = +k[1] * mult, h = +k[2] * mult, l = +k[3] * mult, c = +k[4] * mult, v = (+k[5] || 0) / mult, qv = +k[7] || (v * c);
        return { time: Math.floor(+k[0] / 1000), open: o, high: h, low: l, close: c, volume: qv > 0 ? qv : v * c, trades: +k[8] || 0, takerBuyVol: +k[10] || (qv * (c >= o ? 0.55 : 0.45)) };
      });
    };
    var isPerpFirst = Boolean(state.alphaRegistry.perpOnlySyms[clean] || clean !== 'BTCUSDT');
    var fapiEntry = { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 };
    var spotEntry = { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 };
    var urls = isPerpFirst ? [fapiEntry, spotEntry] : [spotEntry, fapiEntry];
    if (/^1000000[A-Z0-9]+USDT$/.test(clean)) urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(7) + '&interval=' + tf + '&limit=' + limit, m: 1000000 });
    else if (/^1000[A-Z0-9]+USDT$/.test(clean)) urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(4) + '&interval=' + tf + '&limit=' + limit, m: 1000 });

    for (var i = 0; i < urls.length; i++) {
      try {
        var res = await fetch(urls[i].u); if (!res.ok) continue;
        var arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 35) {
          var rows = parseK(arr, urls[i].m); klineCache.set(key, { ts: Date.now(), rows: rows });
          if (klineCache.size > 90) klineCache.delete(klineCache.keys().next().value);
          return rows;
        }
      } catch (_) {}
    }
    return [];
  }


  // Gate compartilhado de liquidez: executado pela mesma auditoria no navegador e no Cloud.
  // Dados ausentes/desatualizados ficam em observação; somente evidência fresca e multi-fonte pode vetar.
  function evaluateLiquidityEntryGate(side, entryPrice, stopPrice, snapshot, nowOverride) {
    var direction = String(side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    var now = Number(nowOverride) > 0 ? Number(nowOverride) : Date.now();
    var entry = Number(entryPrice), stop = Number(stopPrice);
    var snap = snapshot && typeof snapshot === 'object' ? snapshot : null;
    var snapTs = Number(snap && snap.ts);
    var ageMs = Number.isFinite(snapTs) && snapTs > 0 ? now - snapTs : null;
    var sourceCount = Number(snap && snap.sourceCount);
    if (!Number.isFinite(sourceCount) && snap && Array.isArray(snap.sources)) sourceCount = snap.sources.length;
    var depthObj = snap && snap.executableDepth && typeof snap.executableDepth === 'object' ? snap.executableDepth : null;
    var depth2 = depthObj ? Number(depthObj.total2PctUsd) : NaN;
    var base = {
      version: 1, mode: 'CONFIRMED_EVIDENCE_ONLY', side: direction,
      snapshotAt: Number.isFinite(snapTs) ? snapTs : null,
      ageMs: Number.isFinite(ageMs) ? Math.max(0, ageMs) : null,
      sourceCount: Number.isFinite(sourceCount) ? sourceCount : null,
      sources: snap && Array.isArray(snap.sources) ? snap.sources.slice(0, 6) : [],
      depth2PctUsd: Number.isFinite(depth2) ? depth2 : null,
      slippageRiskTag: depthObj && depthObj.slippageRiskTag ? String(depthObj.slippageRiskTag) : null,
      fundingRate: snap && Number.isFinite(Number(snap.fundingRate)) ? Number(snap.fundingRate) : null,
      allowed: true, status: 'UNAVAILABLE', reasonCode: 'snapshot_unavailable',
      reason: 'Snapshot de liquidez indisponível; entrada mantida em observação.',
      corridorRR: null, nearestFirmWall: null, skippedSpoofWalls: 0,
      airPocket: false, exhaustionVacuum: false
    };
    function finish(status, allowed, reasonCode, reason, extra) {
      return Object.assign({}, base, extra || {}, {
        status: status, allowed: allowed, reasonCode: reasonCode, reason: reason
      });
    }

    if (!snap || snap.ok !== true) {
      return finish('UNAVAILABLE', true, 'snapshot_unavailable',
        snap && snap.reason ? 'Snapshot indisponível: ' + String(snap.reason) : base.reason);
    }
    if (!Number.isFinite(snapTs) || snapTs <= 0) {
      return finish('TIMESTAMP_MISSING', true, 'snapshot_timestamp_missing',
        'Snapshot sem horário verificável; entrada mantida em observação.');
    }
    if (ageMs < -5000) {
      return finish('INVALID_TIMESTAMP', true, 'snapshot_timestamp_future',
        'Horário do snapshot inválido; entrada mantida em observação.');
    }
    if (ageMs > 75000) {
      return finish('STALE', true, 'snapshot_stale',
        'Snapshot de liquidez com mais de 75 segundos; entrada mantida em observação.');
    }
    if (!Number.isFinite(sourceCount) || sourceCount < 2) {
      return finish('LOW_SOURCE_COVERAGE', true, 'insufficient_orderbook_sources',
        'Menos de duas fontes de livro válidas; sem veto automático nesta rodada.');
    }
    if (!Number.isFinite(depth2)) {
      return finish('DEPTH_UNAVAILABLE', true, 'executable_depth_missing',
        'Profundidade executável não informada; entrada mantida em observação.');
    }
    if (depth2 < 9000) {
      return finish('BLOCKED', false, 'executable_depth_below_9k',
        'Profundidade combinada até 2% abaixo de US$ 9 mil.', {
          corridorRR: 0
        });
    }

    var fundingRate = Number(snap.fundingRate);
    if (Number.isFinite(fundingRate) &&
        ((direction === 'LONG' && fundingRate >= 0.00045) ||
         (direction === 'SHORT' && fundingRate <= -0.00045))) {
      return finish('BLOCKED', false, 'funding_extreme_against_entry',
        'Funding extremo contra a direção da entrada.', {
          fundingRate: fundingRate, corridorRR: 0
        });
    }

    var wallList = direction === 'LONG' ? snap.topAskWalls : snap.topBidWalls;
    wallList = Array.isArray(wallList) ? wallList : [];
    var skippedSpoofWalls = wallList.filter(function (wall) { return wall && wall.isSpoofSuspect === true; }).length;
    var firmWalls = wallList.filter(function (wall) {
      return wall && wall.isFirm === true && wall.isSpoofSuspect !== true &&
        Number.isFinite(Number(wall.distPct)) && Number(wall.distPct) > 0 &&
        Number.isFinite(Number(wall.usd));
    }).sort(function (a, b) { return Number(a.distPct) - Number(b.distPct); });
    var blockingWall = firmWalls.length ? firmWalls[0] : null;
    var wallEvidence = blockingWall ? {
      price: Number(blockingWall.price), distPct: Number(blockingWall.distPct),
      usd: Number(blockingWall.usd), isFirm: true,
      exchanges: Array.isArray(blockingWall.exchanges) ? blockingWall.exchanges.slice(0, 6) : []
    } : null;
    var corridorRR = null;

    if (blockingWall && Number.isFinite(entry) && entry > 0 &&
        Number.isFinite(stop) && stop > 0) {
      var netRoomPct = Math.max(0, Number(blockingWall.distPct) - 0.15);
      var riskPct = (Math.abs(entry - stop) / entry) * 100;
      var effectiveRiskPct = Math.max(0.25, riskPct + 0.15);
      corridorRR = Number((netRoomPct / effectiveRiskPct).toFixed(2));
      var supportUsd = Number(direction === 'LONG' ? snap.bidNearUsd : snap.askNearUsd) || 0;
      var magPool = direction === 'LONG' ? snap.shortLiqPoolAbove : snap.longLiqPoolBelow;
      var cascadeBoost = magPool && Number(magPool.usd) > Number(blockingWall.usd) * 1.4 ? 1.35 : 1;
      var dominantBarrier = Number(blockingWall.usd) > Math.max(45000, supportUsd * 0.58 * cascadeBoost);
      if (corridorRR < 1.25 && dominantBarrier) {
        return finish('BLOCKED', false, 'firm_opposing_wall_blocks_corridor',
          'Parede firme contra a entrada deixa corredor abaixo de 1,25R.', {
            corridorRR: corridorRR, nearestFirmWall: wallEvidence,
            skippedSpoofWalls: skippedSpoofWalls
          });
      }
    }

    var pocketState = snap.pocketState || {};
    var airPocket = direction === 'LONG'
      ? Boolean(pocketState.airPocketAbove)
      : Boolean(pocketState.airPocketBelow);
    var exhaustionVacuum = direction === 'LONG'
      ? Boolean(pocketState.exhaustionVacuumAbove || snap.vacuumAbove)
      : Boolean(pocketState.exhaustionVacuumBelow || snap.vacuumBelow);
    return finish(airPocket ? 'AIR_POCKET_FAVORABLE' : 'PASS', true,
      airPocket ? 'favorable_air_pocket' : (blockingWall ? 'corridor_clear' : 'no_firm_opposing_wall'),
      airPocket
        ? 'Bolsão de expansão favorável identificado; não tratar livro fino como veto.'
        : (blockingWall ? 'Profundidade e corredor aprovados; parede firme não bloqueia.' : 'Profundidade aprovada; nenhuma parede firme oposta identificada.'),
      {
        corridorRR: corridorRR, nearestFirmWall: wallEvidence,
        skippedSpoofWalls: skippedSpoofWalls,
        airPocket: airPocket, exhaustionVacuum: exhaustionVacuum
      });
  }

  async function auditCoinAcross3Engines(candidate, tfOverride, btcCandlesShared) {
    var sym = candidate.symbol;
    var controlApi = root && root.EncryptosEngineControl;
    var sharedControl = controlApi ? controlApi.getConfig() : null;
    var layers = controlApi ? controlApi.resolveTimeframes(tfOverride || state.tf || '15m', null, sharedControl) : null;
    var tf = layers ? layers.entryTf : (tfOverride || state.tf || '15m');
    var cacheKey = sym + ':' + tf + ':' + candidate.bucketState;
    var cached = top5AuditCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < 20000) {
      return Object.assign({}, cached.data, {
        ensembleScore: candidate.ensembleScore, classic4P: candidate.classic4P,
        bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
        curTier: candidate.curTier, inC3: candidate.inC3, isBinanceAlpha: candidate.isBinanceAlpha
      });
    }

    var klinePack = await Promise.all([
      fetchKlinesCached(sym, tf, 240), fetchKlinesCached(sym, '1h', 96), fetchKlinesCached(sym, '4h', 72),
      fetchKlinesCached(sym, '1d', 90),
      btcCandlesShared && btcCandlesShared.length ? Promise.resolve(btcCandlesShared) : fetchKlinesCached('BTCUSDT', tf, 240)
    ]);
    var candlesTf = klinePack[0], c1h = klinePack[1], c4h = klinePack[2], c1d = klinePack[3], btcTf = klinePack[4];
    if (!candlesTf || candlesTf.length < 45) {
      return {
        symbol: sym, shortSym: candidate.shortSym, tf: tf, price: candidate.price,
        bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
        isBinanceAlpha: candidate.isBinanceAlpha, accumLabel: candidate.accum.label,
        chosenEngine: ENGINE_CATALOG[candidate.preEngine] || ENGINE_CATALOG.E1_BOX_IGNITION,
        scores: { E1: 60, E2: 55, E3: 55 }, readyToEnter: false,
        reason: candidate.armingHint || 'Aguardando candles da corretora', candidate: candidate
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
    var cbBuy = Math.max(0, Math.min(closedBar.volume, closedBar.takerBuyVol || closedBar.volume * 0.5)), cbSell = Math.max(1e-9, closedBar.volume - cbBuy);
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

    var phaseInfo = { highestPhase: derivedEb > 0 && candidate.eb1h >= 0 ? 'F3' : 'F2' };
    if (root && root.EncryptosPhasesF1F6 && typeof root.EncryptosPhasesF1F6.evaluateCoinPhases === 'function') {
      try { var phRes = root.EncryptosPhasesF1F6.evaluateCoinPhases({ symbol: sym, coinEas: candidate.rawCoin, candles5m: tf === '5m' ? candlesTf : null, candles15m: tf === '15m' ? candlesTf : null, candles1h: c1h, candles4h: c4h }); if (phRes && phRes.highestPhase) phaseInfo = phRes; } catch (_) {}
    }

    // Use the same technical pack as Desk and Telegram Cloud for all LTB timeframes.
    var technicalPackApi = root && root.EncryptosDeskTechnicalPack;
    var technicalPackTf = technicalPackApi && technicalPackApi.calcTechPack ? technicalPackApi.calcTechPack(candlesTf, tf) : null;
    var technicalPack1h = c1h.length >= 20 && technicalPackApi && technicalPackApi.calcTechPack ? technicalPackApi.calcTechPack(c1h, '1h') : null;
    var technicalPack4h = c4h.length >= 20 && technicalPackApi && technicalPackApi.calcTechPack ? technicalPackApi.calcTechPack(c4h, '4h') : null;
    var ltbTf = { brokenLtb: Boolean(technicalPackTf && technicalPackTf.ltb && technicalPackTf.ltb.broken), ltb: technicalPackTf && technicalPackTf.ltb || null };
    var ltb1h = { brokenLtb: Boolean(technicalPack1h && technicalPack1h.ltb && technicalPack1h.ltb.broken), ltb: technicalPack1h && technicalPack1h.ltb || null };
    var ltb4h = { brokenLtb: Boolean(technicalPack4h && technicalPack4h.ltb && technicalPack4h.ltb.broken), ltb: technicalPack4h && technicalPack4h.ltb || null };
    var ltbBreakTimeframes = [];
    if (ltbTf.brokenLtb) ltbBreakTimeframes.push(tf);
    if (ltb1h.brokenLtb) ltbBreakTimeframes.push('1h');
    if (ltb4h.brokenLtb) ltbBreakTimeframes.push('4h');
    var anyLtbBroken = ltbBreakTimeframes.length > 0;
    var median20Value = technicalPackTf && Array.isArray(technicalPackTf.med20) ? Number(technicalPackTf.med20[closedIdx]) : NaN;
    var aboveMedian20 = Number.isFinite(median20Value) && Number(closedBar.close) >= median20Value;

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
    var deskStrategyCfg = sharedControl && sharedControl.strategy || {};
    if (!candleShieldVeto && deskStrategyCfg.requireLtbBreak === true && !anyLtbBroken) {
      candleShieldVeto = 'Desk exige LTB rompida no timeframe atual, 1H ou 4H';
    }
    if (!candleShieldVeto && deskStrategyCfg.requireMedian20 !== false && !aboveMedian20) {
      candleShieldVeto = 'Desk exige candle fechado acima da Mediana 20';
    }

    var hftJump = Math.max(candidate.tpsRatio, Number((fClosed && fClosed.tpsJumpRatio) || 1), Number((fLive && fLive.tpsJumpRatio) || 1));
    var triadPowerConfirmed = Boolean(
      candidate.bucketState === 'TRIGGERED' &&
      candidate.oiEff >= 0.35 &&
      derivedEb > 0 &&
      (hftJump >= 1.22 || candidate.maxTl >= 1 || candidate.trMin1 >= 750)
    );

    // Pontuação e Gatilhos das 3 Engines alinhados às 3 Gavetas
    var releaseNow = Boolean(
      (fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp)) ||
      (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp)) ||
      (candidate.hasSolidCause && (curPx >= boxHigh * 0.999 || closedBar.close > closedBar.open) && effDistBaseAtr <= 2.45)
    );
    var scoreE1 = clamp(Math.round(
      36 + (candidate.bucket === 'E1_WAVE_START' ? 16 : 0) + (candidate.accum.maxRng >= 3 ? 16 : 0) +
      (releaseNow ? 15 : 0) + (triadPowerConfirmed ? 12 : 0) + (candidate.lsrSqueezeActive ? 6 : 2)
    ), 15, 99);
    // E1: primeira ignição na origem da caixa, sem perseguir a perna já estendida.
    var e1AtOrigin = Boolean(candidate.bucket === 'E1_WAVE_START' && candidate.accum.maxRng >= 3 && distEma29Pct <= 3.6 && effDistBaseAtr <= 2.45);
    var triggerE1 = Boolean(!candleShieldVeto && candidate.bucket === 'E1_WAVE_START' && e1AtOrigin && triadPowerConfirmed && releaseNow && (closedTaker >= 1.04 || liveBar.close > closedBar.close));

    // E2: toque real na zona dinâmica, estrutura preservada e retomada.
    var nearDynamicEmas = distEma29Pct >= -2.0 && distEma29Pct <= 1.8;
    var pullbackTouchedZone = Boolean(closedBar.low <= ema29 * 1.012 || closedBar.low <= ema21 * 1.012 || (fClosed && fClosed.wyckoffReaccumSweepLps));
    var pullbackHeldStructure = Boolean(closedBar.close >= ema21 * 0.997 && (closedBar.low >= ema29 * 0.975 || closedBar.close >= ema21));
    var reloadSignal = Boolean(pullbackTouchedZone && pullbackHeldStructure && (closedBar.close > closedBar.open || (fClosed && fClosed.wyckoffReaccumSweepLps)) && curPx >= ema21 * 0.997 && effDistBaseAtr <= 2.0);
    var scoreE2 = clamp(Math.round(
      36 + (candidate.bucket === 'E2_PULLBACK' ? 18 : 0) + (nearDynamicEmas ? 15 : 0) +
      (reloadSignal ? 14 : 0) + (triadPowerConfirmed ? 12 : 0) + (plan4h && plan4h.hasHigherLow ? 6 : 0)
    ), 15, 99);
    var triggerE2 = Boolean(!candleShieldVeto && candidate.bucket === 'E2_PULLBACK' && triadPowerConfirmed && reloadSignal);

    // E3: primeira perna concluída, reacumulação HTF, nova caixa e rompimento próprio.
    var secondLegBaseReady = Boolean(candidate.bucket === 'E3_NEW_OPPORTUNITY' && candidate.hadFirstShot && candidate.accum.hasHtfAccum && candidate.accum.maxRng >= 3 && effDistBaseAtr <= 2.45);
    var secondLegBreakout = Boolean(
      (fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp || fClosed.boxSweepReclaimUp)) ||
      (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp || fLive.boxSweepReclaimUp)) ||
      (anyLtbBroken && releaseNow)
    );
    var springOr2ndWave = Boolean(secondLegBaseReady && secondLegBreakout);
    var scoreE3 = clamp(Math.round(
      36 + (candidate.bucket === 'E3_NEW_OPPORTUNITY' ? 18 : 0) + (anyLtbBroken ? 22 : 0) +
      (springOr2ndWave ? 14 : 0) + (triadPowerConfirmed ? 12 : 0)
    ), 15, 99);
    var triggerE3 = Boolean(!candleShieldVeto && candidate.bucket === 'E3_NEW_OPPORTUNITY' && triadPowerConfirmed && springOr2ndWave);

    var playbookApi = root && root.EncryptosStrategyPlaybook;
    var playbook = playbookApi && typeof playbookApi.evaluate === 'function'
      ? playbookApi.evaluate({
          bucket: candidate.bucket,
          initialBaseFormed: candidate.accum.maxRng >= 3,
          nearOrigin: e1AtOrigin,
          firstImpulseBreakout: releaseNow,
          firstImpulseDone: candidate.hadFirstShot || candidate.bucket === 'E2_PULLBACK',
          pullbackTouchedZone: pullbackTouchedZone,
          pullbackHeldStructure: pullbackHeldStructure,
          pullbackReclaimed: reloadSignal,
          secondBaseFormed: candidate.accum.hasHtfAccum,
          secondBoxFormed: candidate.accum.maxRng >= 3,
          secondLegBreakout: secondLegBreakout,
          flowConfirmed: Boolean(candidate.oiEff >= 0.35 && (hftJump >= 1.22 || candidate.maxTl >= 1 || candidate.trMin1 >= 750)),
          trendConfirmed: Boolean(derivedEb > 0),
          exhaustionDetected: Boolean(upperWickPct > 44 && liveBar.close < closedBar.close),
          shieldVeto: Boolean(candleShieldVeto),
          shieldReason: candleShieldVeto,
          extended: Boolean(distEma29Pct > 3.6 || effDistBaseAtr > 2.45)
        })
      : null;
    var selectedEngineKey = playbook && playbook.selectedEngine ? playbook.selectedEngine : ((BUCKET_META[candidate.bucket] && BUCKET_META[candidate.bucket].engineKey) || candidate.preEngine);
    var candidatesE = [
      { key: 'E1_BOX_IGNITION', score: scoreE1, triggered: triggerE1 },
      { key: 'E2_RELOAD_INCUBATOR', score: scoreE2, triggered: triggerE2 },
      { key: 'E3_SWEEP_LTB', score: scoreE3, triggered: triggerE3 }
    ];
    // A classificação da gaveta define o motor; outro motor não pode emprestar gatilho.
    var winner = candidatesE.find(function (x) { return x.key === selectedEngineKey; }) || candidatesE[0];
    var playbookReady = playbook ? playbook.ready === true : Boolean(winner.triggered);
    winner.triggered = playbookReady && winner.triggered;
    var chosenMeta = ENGINE_CATALOG[winner.key];

    var agentAudit = null;
    var agentApi = root && root.EncryptosAgentConsensus;
    if (agentApi && typeof agentApi.evaluateCandle12Agents === 'function') {
      try {
        agentAudit = agentApi.evaluateCandle12Agents(candlesTf, closedIdx, btcTf, {
          isNearLive: true, easSnap: candidate.rawCoin, botCfg: deskStrategyCfg, mlBrain: state.brain16d
        });
      } catch (_) { agentAudit = null; }
    }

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

    var liqSnap = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym], corridorRR = null;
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
    var liquidityDecision = evaluateLiquidityEntryGate('LONG', entry, stop, liqSnap, Date.now());
    liquidityDecision.strategy = winner.key;
    liquidityDecision.bucket = candidate.bucket;
    corridorRR = liquidityDecision.corridorRR;
    if (!liquidityDecision.allowed && !candleShieldVeto) {
      candleShieldVeto = 'Liquidez: ' + liquidityDecision.reason;
    }

    var readyToEnter = Boolean(candidate.bucketState === 'TRIGGERED' && winner.triggered && playbookReady && !candleShieldVeto);
    var netRR = Number((((target - entry) - entry * ROUNDTRIP_COST) / (stopDist + entry * ROUNDTRIP_COST)).toFixed(2));
    var cap = Number((typeof document !== 'undefined' && document.getElementById('calcCapital') && document.getElementById('calcCapital').value) || 1000);
    var riskPerTradePct = Number(riskCfg.riskPerTradePct) || 0.5;
    var rawQty = (stopDist + entry * ROUNDTRIP_COST) > 0 ? ((cap * riskPerTradePct / 100) / (stopDist + entry * ROUNDTRIP_COST)) : 0;
    var qtyFmt = entry >= 100 ? Number(rawQty.toFixed(3)) : (entry >= 1 ? Number(rawQty.toFixed(2)) : Math.round(rawQty));

    var ltbTag = ltb4h.brokenLtb ? 'LTB 4H' : (ltb1h.brokenLtb ? 'LTB 1H' : (ltbTf.brokenLtb ? ('LTB ' + tf) : 'LTB'));
    var reason = '';
    if (!readyToEnter) {
      reason = candleShieldVeto
        ? ('🛡️ Escudo: ' + candleShieldVeto)
        : ((playbook && playbook.reason)
          ? ('⏳ ' + playbook.reason)
          : (candidate.armingHint
            ? ('⏳ ' + candidate.armingHint + (anyLtbBroken ? ' · ↑LTB já rompeu' : ' · Teto $' + fmtPx(boxHigh)))
            : ('Tridente ativo (' + candidate.accum.label + ') · Aguardando rompimento de $' + fmtPx(boxHigh))));
    } else if (winner.key === 'E1_BOX_IGNITION') {
      reason = '🚀 Começo da Onda: ' + candidate.accum.label + ' ➔ HFT ' + candidate.trMin1 + '/m (' + hftJump.toFixed(1) + 'x) + OI ' + fmtSigned(candidate.oiEff, 1);
    } else if (winner.key === 'E2_RELOAD_INCUBATOR') {
      reason = '🔄 Pullback Concluído: Retomou EMA21 ($' + fmtPx(ema21) + ') c/ HFT ' + candidate.trMin1 + '/m + OI ' + fmtSigned(candidate.oiEff, 1);
    } else {
      reason = '🎯 Nova Oportunidade: ' + (anyLtbBroken ? ('↑ Rompeu ' + ltbTag) : ('2ª Onda ' + candidate.accum.label)) + ' c/ HFT ' + hftJump.toFixed(1) + 'x + OI ' + fmtSigned(candidate.oiEff, 1);
    }

    var auditedObj = {
      symbol: sym, shortSym: candidate.shortSym, tf: tf, price: curPx, chg1d: candidate.chg1d,
      bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
      subBotId: candidate.subBotId, curTier: candidate.curTier, inC3: candidate.inC3,
      isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge,
      accumLabel: candidate.accum.label, lsrStageLabel: candidate.lsrStageLabel,
      lenses: candidate.lenses, ensembleScore: candidate.ensembleScore, classic4P: candidate.classic4P,
      phase: phaseInfo.highestPhase || 'F3', ltbBroken: anyLtbBroken, ltbBreakTimeframes: ltbBreakTimeframes.slice(), aboveMedian20: aboveMedian20, deskFilterEvidence: { ltbBroken: anyLtbBroken, ltbBreakTimeframes: ltbBreakTimeframes.slice(), aboveMedian20: aboveMedian20, liquidityDecision: liquidityDecision }, distEma29Pct: distEma29Pct, effDistBaseAtr: effDistBaseAtr, atrPct: atrPct,
      macro: { enabled: macroEnabled, mode: macroMode, primary: macroPrimary, secondary: macroSecondary, confirmation: macroConfirmation, entryTf: tf, layers: layers, veto: Boolean(macroBlock) },
      oiEff: candidate.oiEff, oiTr4h: candidate.oiTr4h, eb5: derivedEb, lsrTr5: candidate.lsrTr5,
      trMin1: candidate.trMin1, tpsRatio: hftJump, closedTaker: closedTaker,
      chosenEngine: chosenMeta, scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      playbook: playbook, agentAudit: agentAudit,
      readyToEnter: readyToEnter, shieldVeto: candleShieldVeto, reason: reason,
      liquidityDecision: liquidityDecision, corridorRR: corridorRR,
      plan: {
        side: 'LONG', entry: entry, stop: stop, stopPct: Number(((stopDist / entry) * 100).toFixed(2)),
        bePx: bePx, liq1: liq1, target: target, netRR: netRR, qty: qtyFmt,
        ema46_4h: plan4h ? plan4h.ema46 : null, hasHigherLow4h: Boolean(plan4h && plan4h.hasHigherLow)
      }
    };
    top5AuditCache.set(cacheKey, { ts: Date.now(), data: auditedObj });
    return auditedObj;
  }

  async function refreshTop5DeepAudit(force) {
    if (state.auditingTop5) return state.top5Audited;
    var funnel = evaluateSuperFunnel(), top5Seed = funnel.top5Seed;
    if (!top5Seed.length) { state.top5Audited = []; renderSuperPanelDom(); return []; }

    var keyNow = state.tf + '|' + state.activeBucketFilter + '|' + (state.onlyBinanceAlpha ? 'ALPHA' : 'ALL') + '|' + top5Seed.map(function (x) { return x.symbol + ':' + x.bucketState; }).join(',');
    if (!force && keyNow === state.lastAuditKey && (Date.now() - state.lastAuditTs) < 18000 && state.top5Audited.length) {
      renderSuperPanelDom(); return state.top5Audited;
    }

    state.auditingTop5 = true; renderSuperPanelDom();
    try {
      var pullAux = await Promise.all([
        (Date.now() - Number((state.liq24x7 && state.liq24x7.updatedAt) || 0) > 45000) ? fbJson('liquidity_24x7', 'GET') : Promise.resolve(state.liq24x7),
        !state.brain16d ? fbJson('ml_brain_live', 'GET') : Promise.resolve(state.brain16d),
        fetchKlinesCached('BTCUSDT', state.tf, 240)
      ]);
      if (pullAux[0]) state.liq24x7 = pullAux[0];
      if (pullAux[1]) state.brain16d = pullAux[1];
      var btcTf = pullAux[2];

      var audited = await Promise.all(top5Seed.map(function (cand) { return auditCoinAcross3Engines(cand, state.tf, btcTf); }));
      audited.sort(function (a, b) {
        if (a.readyToEnter !== b.readyToEnter) return a.readyToEnter ? -1 : 1;
        return (b.ensembleScore - a.ensembleScore);
      });

      state.top5Audited = audited; state.lastAuditKey = keyNow; state.lastAuditTs = Date.now();
      // Segurança total: Auto-Paper SÓ executa quando readyToEnter === true (Gatilho Aceso!), nunca em ARMING!
      if (state.autoPaperExec) await Promise.all(audited.filter(function (it) { return it.readyToEnter; }).map(maybeAutoExecutePaper));
      return audited;
    } finally { state.auditingTop5 = false; renderSuperPanelDom(); }
  }

  function configureCloudAuditContext(options) {
    var opts = options && typeof options === 'object' ? options : {};
    if (opts.tf) state.tf = String(opts.tf);
    if (opts.liq24x7 && typeof opts.liq24x7 === 'object') state.liq24x7 = opts.liq24x7;
    if (opts.brain16d && typeof opts.brain16d === 'object') state.brain16d = opts.brain16d;
    if (typeof opts.onlyBinanceAlpha === 'boolean') state.onlyBinanceAlpha = opts.onlyBinanceAlpha;
    if (opts.enabledBots && typeof opts.enabledBots === 'object') state.enabledBots = Object.assign({}, state.enabledBots, opts.enabledBots);
    if (opts.alphaRegistry && typeof opts.alphaRegistry === 'object') state.alphaRegistry = opts.alphaRegistry;
    top5AuditCache.clear();
    return { ok: true, tf: state.tf, onlyBinanceAlpha: state.onlyBinanceAlpha };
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
    if (!auditedItem || !auditedItem.plan) return;
    var p = auditedItem.plan, alphaTag = auditedItem.isBinanceAlpha ? ' · 🟡ALPHA' : '';
    var control = root && root.EncryptosEngineControl ? root.EncryptosEngineControl.getConfig() : null;
    var risk = control && control.risk || {};
    var selectedLev = Number(risk.maxLeverage || 10);
    if (risk.leverageMode !== 'FIXED' && Number(p.leverage) > 0) selectedLev = Math.min(selectedLev, Number(p.leverage));
    var decisionApi = root && root.EncryptosPaperTradeDecision;
    var configRevision = String(control && control.updatedAt || '');
    var paperDecision = decisionApi && decisionApi.createApproval ? decisionApi.createApproval({
      symbol: auditedItem.symbol, side: 'LONG', approved: Boolean(isManual || auditedItem.readyToEnter === true),
      reason: auditedItem.reason || auditedItem.shieldVeto || '',
      configRevision: configRevision, configUpdatedAt: Number(control && control.updatedAt || 0),
      evidence: auditedItem.deskFilterEvidence || {}, ts: Date.now()
    }) : null;
    if (!paperDecision || (!paperDecision.approved && !isManual)) {
      return { ok: false, reason: 'Contrato de decisão Paper Trade indisponível ou sem aprovação' };
    }
    var orderPayload = {
      decision: paperDecision,
      decisionId: paperDecision.decisionId,
      configRevision: configRevision,
      sourcePipeline: 'SUPER_PANEL_RADAR',
      signalId: 'SP_' + auditedItem.symbol + '_' + Date.now(),
      signalScore: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      score: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      scoreRaw: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      scoreThreshold: Number(risk.minScoreLong ?? control?.strategy?.minScoreLong ?? 70),
      signalScoreThreshold: Number(risk.minScoreLong ?? control?.strategy?.minScoreLong ?? 70),
      mlProb: auditedItem.mlProb !== null && auditedItem.mlProb !== undefined && Number.isFinite(Number(auditedItem.mlProb)) ? Number(auditedItem.mlProb) : undefined,
      neuralVerdict: String(auditedItem.neuralVerdict || ''),
      stats: auditedItem.stats && typeof auditedItem.stats === 'object' ? auditedItem.stats : null,
      signalMetrics: {
        oiTrend: auditedItem.oiEff ?? null,
        oi4h: auditedItem.oiTr4h ?? null,
        expBtc5m: auditedItem.eb5 ?? null,
        lsrTrend5m: auditedItem.lsrTr5 ?? null,
        tradesPerMinute: auditedItem.trMin1 ?? null,
        hftRatio: auditedItem.tpsRatio ?? null,
        atrPct: auditedItem.atrPct ?? null,
        takerRatio: auditedItem.closedTaker ?? null,
        rsi5m: auditedItem.rsi5 ?? null,
        rsi15m: auditedItem.rsi15 ?? null
      },
      oiTrend: auditedItem.oiEff ?? null,
      phase: auditedItem.phase || null,
      isRootEntry: String(auditedItem.chosenEngine?.shortName || '').toUpperCase() === 'E1',
      deskFilterEvidence: auditedItem.deskFilterEvidence || { ltbBroken: auditedItem.ltbBroken === true, ltbBreakTimeframes: auditedItem.ltbBreakTimeframes || [], aboveMedian20: auditedItem.aboveMedian20 === true, liquidityDecision: auditedItem.liquidityDecision || null },
      ltbBroken: auditedItem.ltbBroken === true,
      ltbBreakTimeframes: Array.isArray(auditedItem.ltbBreakTimeframes) ? auditedItem.ltbBreakTimeframes.slice(0, 3) : [],
      aboveMedian20: auditedItem.aboveMedian20 === true,
      symbol: auditedItem.symbol, tf: auditedItem.tf, side: 'LONG', entry: p.entry, stop: p.stop,
      liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target,
      leverage: selectedLev, stopMode: risk.stopMode || 'STRUCTURAL', beTriggerPct: Number(risk.beTriggerRoePct ?? 8),
      partialTakePct: Number(risk.partialTakePct ?? 25), partialTriggerRoePct: Number(risk.partialTriggerRoePct ?? 20),
      riskPerTradePct: Number(risk.riskPerTradePct ?? 0.5), maxOpenPositions: Number(risk.maxOpenPositions ?? 6),
      cooldownMin: Number(risk.cooldownMin ?? 45), maxDailyDdPct: Number(risk.maxDailyDdPct ?? 1.5),
      atrPct: Number(auditedItem.atrPct || 0), maxStopPct: Number(risk.maxStopPct || 3),
      isBinanceAlpha: Boolean(auditedItem.isBinanceAlpha),
      strategyName: auditedItem.chosenEngine.shortName + ' (' + auditedItem.accumLabel + alphaTag + ')',
      signalAudit: {
        version: 1, capturedAt: Date.now(), source: 'SUPER_PANEL_RADAR',
        symbol: auditedItem.symbol, timeframe: auditedItem.tf, phase: auditedItem.phase || null,
        engine: auditedItem.chosenEngine.shortName, engineId: auditedItem.chosenEngine.id,
        bucket: auditedItem.bucket, bucketState: auditedItem.bucketState,
        accumulation: auditedItem.accumLabel, alpha: Boolean(auditedItem.isBinanceAlpha),
        readyToEnter: Boolean(auditedItem.readyToEnter), reason: auditedItem.reason || null,
        veto: auditedItem.shieldVeto || null, lenses: Array.isArray(auditedItem.lenses) ? auditedItem.lenses.slice(0, 8) : [],
        scores: auditedItem.scores || null, ensembleScore: auditedItem.ensembleScore ?? null,
        playbook: auditedItem.playbook || null, agentAudit: auditedItem.agentAudit || null,
        metrics: {
          oiTrend: auditedItem.oiEff ?? null, oi4h: auditedItem.oiTr4h ?? null,
          expBtc5m: auditedItem.eb5 ?? null, lsrTrend5m: auditedItem.lsrTr5 ?? null,
          tradesPerMinute: auditedItem.trMin1 ?? null, hftRatio: auditedItem.tpsRatio ?? null,
          atrPct: auditedItem.atrPct ?? null, takerRatio: auditedItem.closedTaker ?? null, rsi5m: auditedItem.rsi5 ?? null,
          rsi15m: auditedItem.rsi15 ?? null, distanceEma29Pct: auditedItem.distEma29Pct ?? null,
          distanceBaseAtr: auditedItem.effDistBaseAtr ?? null, ltbBroken: Boolean(auditedItem.ltbBroken)
        },
        plan: { entry: p.entry, stop: p.stop, stopPct: p.stopPct ?? null, breakEven: p.bePx ?? null, liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target, netRR: p.netRR ?? null },
        macro: auditedItem.macro || null,
        liquidity: auditedItem.liquidityDecision || null
      },
      ts: Date.now()
    };
    // Publish the exact same audited order to the Cloud queue. Local execution is
    // preserved even if Firebase is temporarily unavailable; Cloud fails closed.
    var cloudReceipt = await fbJson('telegram_cloud_config/paperTradeDecisions/' + paperDecision.decisionId, 'PUT', {
      schemaVersion: 1,
      status: 'PENDING',
      source: 'SUPER_PANEL_PAPER_TRADE',
      publishedAt: Date.now(),
      expiresAt: paperDecision.expiresAt,
      manual: Boolean(isManual),
      decision: paperDecision,
      orderPayload: orderPayload
    });
    orderPayload.cloudPublished = cloudReceipt !== null;
    var result = null;
    if (root && root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.openPaperPosition === 'function') {
      result = root.EncryptosPaperTelegram.openPaperPosition(orderPayload, { manual: Boolean(isManual), source: auditedItem.chosenEngine.shortName });
    } else if (isManual && root && typeof root.checkPendingExternalOrder === 'function') {
      result = root.checkPendingExternalOrder(true);
    } else {
      lsSet(PENDING_ORDER_KEY, orderPayload);
    }
    if (isManual) toast(result && result.ok === false ? ('🛑 ' + (result.reason || 'Ordem recusada')) : ('🚀 ' + auditedItem.symbol + ' (' + auditedItem.chosenEngine.shortName + alphaTag + ') enviada ao Paper Bot!'), result && result.ok === false ? 'warn' : 'ok');
    return result || { ok: false, reason: 'Paper Bot indisponível' };
  }

  async function maybeAutoExecutePaper(auditedItem) {
    if (!auditedItem.readyToEnter) return;
    if (state.onlyBinanceAlpha && !auditedItem.isBinanceAlpha) return;
    var now = Date.now();
    var history = state.autoExecHistory[auditedItem.symbol] || {};
    if (history.openedAt && now - history.openedAt < 45 * 60 * 1000) return;
    if (history.retryAfter && now < history.retryAfter) return;
    var result = await dispatchToPaperBot(auditedItem, false);
    if (result && result.ok) {
      state.autoExecHistory[auditedItem.symbol] = { openedAt: now, retryAfter: 0, positionId: result.position?.id || null };
      toast('🤖 Auto-Paper abriu ' + auditedItem.symbol + ' · ' + auditedItem.tf, 'ok');
    } else {
      state.autoExecHistory[auditedItem.symbol] = { openedAt: 0, retryAfter: now + 60000, reason: result?.reason || 'abertura_recusada' };
      toast('🛡️ Auto-Paper não abriu ' + auditedItem.symbol + ': ' + (result?.reason || 'motivo não informado'), 'warn');
    }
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
      if (el) el.style.display = (state.unifiedCleanMode && !el.getAttribute('data-se-manual-peek')) ? 'none' : '';
    });
  }

  function peekSubModuleHost(hostId, openFn) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById(hostId); if (!el) return;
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
      '.eq-se-ebar{height:5px;border-radius:99px;background:#18181e;overflow:hidden}' +
      '.eq-se-stageflow{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}' +
      '.eq-se-stage{font-size:9px;padding:3px 6px;border-radius:6px;border:1px solid #303742;color:#98a5b2;background:#0b1118}' +
      '.eq-se-stage.is-done{border-color:rgba(85,214,165,.35);color:#8ce0bf;background:rgba(85,214,165,.08)}' +
      '.eq-se-evidence{margin-top:7px;border:1px solid #26313b;border-radius:9px;background:#0a1016;overflow:hidden}' +
      '.eq-se-evidence>summary{padding:7px 9px;font-size:9.5px;color:#aebdca;font-weight:800;cursor:pointer;list-style:none}' +
      '.eq-se-evidence>summary::-webkit-details-marker{display:none}' +
      '.eq-se-agentlist{padding:0 9px 8px;display:grid;gap:4px}' +
      '.eq-se-agentrow{display:grid;grid-template-columns:88px 44px 1fr;gap:6px;align-items:center;font-size:9px;color:#8795a3;padding:4px 0;border-top:1px solid #1d2832}' +
      '.eq-se-agentrow strong{color:#dce6ee}' +
      '.eq-se-vote{font-size:8px;font-weight:900;text-align:center;border-radius:5px;padding:2px 3px}' +
      '.eq-se-vote.is-ok{color:#8ce0bf;background:rgba(85,214,165,.12)}' +
      '.eq-se-vote.is-warn{color:#f3c77c;background:rgba(243,199,124,.12)}' +
      '.eq-se-vote.is-veto{color:#ff9aa5;background:rgba(255,100,120,.12)}' +
      '.eq-se-flowgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}' +
      '.eq-se-flowcard{border:1px solid #27333e;border-radius:12px;background:#0a1118;padding:10px;min-width:0}' +
      '.eq-se-flowcard strong{display:block;color:#e5edf4;font-size:11px}' +
      '.eq-se-flowcard p{font-size:9px;line-height:1.4;color:#81909e;margin-top:4px}' +
      '.eq-se-flowcard .eq-se-flowcount{font-size:18px;font-weight:900;color:#dce8f0;margin-top:6px}' +
      '.eq-se-advanced{border:1px solid #26313b;border-radius:11px;background:#0a1016;overflow:hidden}' +
      '.eq-se-advanced>summary{padding:10px 12px;color:#9aa9b7;font-size:10px;font-weight:800;cursor:pointer;list-style:none}' +
      '.eq-se-advanced>summary::-webkit-details-marker{display:none}' +
      '.eq-se-advanced-content{padding:0 10px 10px;display:grid;gap:9px}' +
      '@media(max-width:640px){.eq-se-flowgrid{grid-template-columns:1fr}.eq-se-agentrow{grid-template-columns:62px 42px 1fr}}';
    document.head.appendChild(st);
  }

  function renderSuperPanelDom() {
    if (typeof document === 'undefined') return;
    applyUnifiedCleanModeToSubHosts();
    var host = document.getElementById(HOST_ID); if (!host) return;

    var hdrBtn = document.getElementById('eq-btn-toggle-super-ensemble');
    var readyCnt = state.top5Audited.filter(function (x) { return x.readyToEnter; }).length;
    if (hdrBtn) {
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
                '<span class="' + (isTrig ? 'sem-great' : 'sem-warn') + '">' + (isTrig ? 'GATILHO' : 'ARMANDO') + '</span>' +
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
                ? '<span class="px-2 py-0.5 rounded-md badge-great text-[9.5px] font-extrabold">🟢 GATILHO ACESO</span>'
                : (it.shieldVeto
                  ? '<span class="px-2 py-0.5 rounded-md badge-bad text-[9.5px] font-bold">🛡️ VETO ESCUDO</span>'
                  : '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">🟡 ARMANDO BASE</span>');
              var lensTags = (it.lenses && it.lenses.length)
                ? it.lenses.slice(0, 4).map(function (l) {
                    return String(l).indexOf('ALPHA') !== -1
                      ? '<span class="eq-se-alphabadge">' + esc(l) + '</span>'
                      : '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #2a2a33;font-size:9px;color:#d4d4d8;">' + esc(l) + '</span>';
                  }).join('')
                : '';
              var strategyKey = it.playbook && it.playbook.selectedKey;
              var strategyState = strategyKey && it.playbook.byStrategy ? it.playbook.byStrategy[strategyKey] : null;
              var stageProgressHtml = strategyState
                ? Object.keys(strategyState).filter(function (k) { return k !== 'ready'; }).map(function (k) {
                    var done = strategyState[k] === true;
                    return '<span class="eq-se-stage' + (done ? ' is-done' : '') + '">' + (done ? '✓ ' : '○ ') + esc(k) + '</span>';
                  }).join('')
                : '';
              var agentRowsHtml = it.agentAudit && Array.isArray(it.agentAudit.agents)
                ? it.agentAudit.agents.map(function (a) {
                    var vote = String(a.vote || 'WARN').toUpperCase();
                    var cls = vote === 'OK' ? 'is-ok' : (vote === 'VETO' ? 'is-veto' : 'is-warn');
                    return '<div class="eq-se-agentrow"><strong>' + esc(a.id) + ' · ' + esc(a.name) + '</strong><span class="eq-se-vote ' + cls + '">' + esc(vote) + '</span><span>' + esc(a.detail || '') + '</span></div>';
                  }).join('')
                : '<div class="eq-se-agentrow">Evidência A1–A12 indisponível neste candle.</div>';
              var agentSummary = it.agentAudit
                ? (it.agentAudit.okCount || 0) + ' OK · ' + (it.agentAudit.warnCount || 0) + ' atenção · ' + (it.agentAudit.vetoCount || 0) + ' veto'
                : 'Sem auditoria';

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
                      '<span style="font-size:9.5px;color:#8a8a95;">Base ' + (it.effDistBaseAtr != null ? it.effDistBaseAtr : '--') + ' ATR' + (it.ltbBroken ? ' · ↑LTB' : '') + '</span>' +
                    '</div>' +
                    '<div style="font-size:9.8px;color:#d4d4d8;margin-top:3px;line-height:1.35;">' + esc(it.reason || '') + '</div>' +
                    '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-top:6px;font-size:9px;color:#8a8a95;">' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🚀 E1</span><strong style="color:#fff;">' + (it.scores ? it.scores.E1 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E1 : 0) + '%;background:' + (engM.id === 'E1_BOX_IGNITION' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🔄 E2</span><strong style="color:#fff;">' + (it.scores ? it.scores.E2 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E2 : 0) + '%;background:' + (engM.id === 'E2_RELOAD_INCUBATOR' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🎯 E3</span><strong style="color:#fff;">' + (it.scores ? it.scores.E3 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E3 : 0) + '%;background:' + (engM.id === 'E3_SWEEP_LTB' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">' + lensTags + '</div>' +
                  (stageProgressHtml ? '<div class="eq-se-stageflow">' + stageProgressHtml + '</div>' : '') +
                  '<details class="eq-se-evidence"><summary>🧬 12 agentes · ' + esc(agentSummary) + '</summary><div class="eq-se-agentlist">' + agentRowsHtml + '</div></details>' +
                  '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;margin-top:7px;padding:7px 9px;border-radius:10px;background:#0a0a0d;border:1px solid #1f1f26;font-size:10px;color:#a1a1aa;">' +
                    '<div>Ent: <strong style="color:#fff;">$' + fmtPx(p.entry) + '</strong></div>' +
                    '<div>Stop: <strong class="sem-bad">$' + fmtPx(p.stop) + '</strong> <span style="font-size:9px;">(-' + (p.stopPct || '--') + '%)</span></div>' +
                    '<div>0x0 ATR: <strong class="sem-good">$' + fmtPx(p.bePx) + '</strong></div>' +
                    '<div>Surf: <strong class="sem-great">$' + fmtPx(p.target) + '</strong> <span style="font-size:9px;">(' + (p.netRR || '--') + 'R)</span></div>' +
                    '<div>HFT: <strong style="color:#fff;">' + (it.trMin1 || 0) + '/m (' + (it.tpsRatio || 1).toFixed(1) + 'x)</strong></div>' +
                    '<div>OI 5m/4h: <strong class="' + ((it.oiEff || 0) > 0 ? 'sem-great' : 'sem-warn') + '">' + fmtSigned(it.oiEff, 1) + ' / ' + fmtSigned(it.oiTr4h || 0, 0) + '</strong></div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;padding-top:6px;border-top:1px solid #1c1c22;">' +
                  '<div style="display:flex;gap:5px;">' +
                    '<button type="button" data-se-exec="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.readyToEnter ? 'is-green' : '') + '" style="height:26px;font-size:10px;">' + (it.readyToEnter ? '🚀 Paper Bot' : '⏳ Simular') + '</button>' +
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

    var strategyFlowHtml = [
      { key: 'E1_WAVE_START', icon: '🚀', name: 'E1 · Ignição', detail: 'Caixa inicial + rompimento na origem.' },
      { key: 'E2_PULLBACK', icon: '🔄', name: 'E2 · Reload', detail: 'Impulso + recuo + retomada da estrutura.' },
      { key: 'E3_NEW_OPPORTUNITY', icon: '🎯', name: 'E3 · Segunda perna', detail: 'Primeiro impulso + nova caixa + rompimento.' }
    ].map(function (s) {
      var poolCount = (bc[s.key] || 0);
      var ready = state.top5Audited.filter(function (x) { return x.bucket === s.key && x.readyToEnter; }).length;
      var waiting = state.top5Audited.filter(function (x) { return x.bucket === s.key && !x.readyToEnter; }).length;
      return '<div class="eq-se-flowcard"><strong>' + s.icon + ' ' + s.name + '</strong><p>' + s.detail + '</p><div class="eq-se-flowcount">' + poolCount + '</div><p>' + ready + ' confirmadas · ' + waiting + ' aguardando</p></div>';
    }).join('');

    host.innerHTML =
      '<div class="eq-se-shell space-y-3 mb-3.5" style="' + (state.onlyBinanceAlpha ? 'border-color:rgba(249,115,22,.45);' : '') + '">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13.5px;color:#fff;">⚡ CENTRAL DE ESTRATÉGIAS · E1 / E2 / E3</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (rg.inAnyReset ? 'badge-bad' : 'badge-great') + '">' + esc(rg.label) + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Lote: <strong style="color:#fff;">' + state.universeCount + '</strong> · Gatilho Aceso: <strong class="sem-great">' + state.triadAliveCount + '</strong> · Armando na Base: <strong class="sem-warn">' + state.armingCount + '</strong> · Vetadas (Faca/Zumbi): <strong class="sem-bad">' + state.falseMoveVetoCount + '</strong>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">' +
            '<button type="button" id="eq-se-btn-onlyalpha" class="eq-se-btn ' + (state.onlyBinanceAlpha ? 'is-alpha' : '') + '">' +
              (state.onlyBinanceAlpha ? ('🟡 Só Alpha: ON (' + state.alphaActiveInUniverse + ')') : ('⚪ Só Alpha: OFF (' + state.alphaActiveInUniverse + ')')) +
            '</button>' +
            '<div style="display:inline-flex;background:#08080a;border:1px solid #232329;border-radius:9px;padding:2px;">' +
              ['5m', '15m', '1h'].map(function (t) { return '<button type="button" data-se-tf="' + t + '" style="padding:3px 8px;border-radius:7px;font-size:10px;font-weight:800;cursor:pointer;border:0;background:' + (state.tf === t ? '#fff' : 'transparent') + ';color:' + (state.tf === t ? '#050506' : '#8a8a95') + ';">' + t.toUpperCase() + '</button>'; }).join('') +
            '</div>' +
            '<button type="button" id="eq-se-btn-autoexec" class="eq-se-btn ' + (state.autoPaperExec ? 'is-green' : '') + '">' + (state.autoPaperExec ? '🤖 Auto-Paper: ON' : '🤖 Auto-Paper: OFF') + '</button>' +
            '<button type="button" id="eq-se-btn-cleanmode" class="eq-se-btn ' + (state.unifiedCleanMode ? 'is-on' : '') + '">' + (state.unifiedCleanMode ? '🎛️ Unificado' : '📑 Tudo Aberto') + '</button>' +
            '<button type="button" id="eq-se-btn-refresh" class="eq-se-btn">' + (state.auditingTop5 ? '⏳...' : '↻ Auditar') + '</button>' +
          '</div>' +
        '</div>' +

        '<!-- SELETOR 1-TOQUE DAS 3 GAVETAS OPERACIONAIS -->' +
        '<div style="display:flex;align-items:center;gap:6px;overflow-x:auto;padding-bottom:2px;" class="clean-scroll">' +
          bucketTabsHtml +
        '</div>' +
        '<section aria-label="Fluxo das estratégias"><div class="eq-se-flowgrid">' + strategyFlowHtml + '</div></section>' +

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
        '<details class="eq-se-advanced"><summary>Ver radar completo · Top 10 e moedas em preparação</summary><div class="eq-se-advanced-content">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:10.5px;">' +
            '<strong style="color:#e4e4e7;">1️⃣ RADAR TOP 10 (⚡ GATILHO ACESO + ⏳ ARMANDO NA BASE · SEM FACA CAINDO / ZUMBIS)</strong>' +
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
    var bAuto = document.getElementById('eq-se-btn-autoexec'); if (bAuto) bAuto.onclick = function () { state.autoPaperExec = !state.autoPaperExec; savePrefs(); renderSuperPanelDom(); toast(state.autoPaperExec ? '🤖 Auto-Paper LIGADO (só dispara em 🟢 GATILHO ACESO)!' : '🤖 Auto-Paper desligado.', 'ok'); };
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
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-exec]'), function (el) { el.onclick = function () { var item = state.top5Audited.find(function (x) { return x.symbol === el.getAttribute('data-se-exec'); }); if (item) dispatchToPaperBot(item, true).catch(function (err) { toast('Cloud/Paper Trade: ' + (err && err.message || 'falha ao publicar decisão'), 'warn'); }); }; });
  }

  function mountDomHosts() {
    if (typeof document === 'undefined' || !document.body) return;
    var viewTop10 = document.getElementById('view-top10'); if (!viewTop10) return;
    injectStyles();
    if (!document.getElementById(HOST_ID)) { var sec = document.createElement('div'); sec.id = HOST_ID; viewTop10.insertBefore(sec, viewTop10.firstChild); }
    if (!document.getElementById('eq-btn-toggle-super-ensemble')) {
      var btn = document.createElement('button'); btn.id = 'eq-btn-toggle-super-ensemble'; btn.type = 'button'; btn.className = 'eq-se-btn is-green shrink-0';
      btn.onclick = function () { state.open = !state.open; savePrefs(); if (state.open && typeof root.switchMainTab === 'function') root.switchMainTab('top10'); renderSuperPanelDom(); };
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions'); if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
    }
    applyUnifiedCleanModeToSubHosts();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs(); mountDomHosts(); evaluateSuperFunnel(); renderSuperPanelDom();
    ensureBinanceAlphaRegistryLoaded(false).then(function () { evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }).catch(function () {});
    setTimeout(function () { mountDomHosts(); applyUnifiedCleanModeToSubHosts(); refreshTop5DeepAudit(false); }, 900);
    if (root && typeof root.addEventListener === 'function') {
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
    evaluateLiquidityEntryGate: evaluateLiquidityEntryGate,
    configureCloudAuditContext: configureCloudAuditContext,
    refreshTop5DeepAudit: refreshTop5DeepAudit,
    toggleCoinInC3: toggleCoinInC3,
    getState: function () { return state; }
  };
});
 + fmtPx(boxHigh)))
            : ('Tridente ativo (' + candidate.accum.label + ') · Aguardando rompimento de 
    } else if (winner.key === 'E1_BOX_IGNITION') {
      reason = '🚀 Começo da Onda: ' + candidate.accum.label + ' ➔ HFT ' + candidate.trMin1 + '/m (' + hftJump.toFixed(1) + 'x) + OI ' + fmtSigned(candidate.oiEff, 1);
    } else if (winner.key === 'E2_RELOAD_INCUBATOR') {
      reason = '🔄 Pullback Concluído: Retomou EMA21 ($' + fmtPx(ema21) + ') c/ HFT ' + candidate.trMin1 + '/m + OI ' + fmtSigned(candidate.oiEff, 1);
    } else {
      reason = '🎯 Nova Oportunidade: ' + (anyLtbBroken ? ('↑ Rompeu ' + ltbTag) : ('2ª Onda ' + candidate.accum.label)) + ' c/ HFT ' + hftJump.toFixed(1) + 'x + OI ' + fmtSigned(candidate.oiEff, 1);
    }

    var auditedObj = {
      symbol: sym, shortSym: candidate.shortSym, tf: tf, price: curPx, chg1d: candidate.chg1d,
      bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
      subBotId: candidate.subBotId, curTier: candidate.curTier, inC3: candidate.inC3,
      isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge,
      accumLabel: candidate.accum.label, lsrStageLabel: candidate.lsrStageLabel,
      lenses: candidate.lenses, ensembleScore: candidate.ensembleScore, classic4P: candidate.classic4P,
      phase: phaseInfo.highestPhase || 'F3', ltbBroken: anyLtbBroken, ltbBreakTimeframes: ltbBreakTimeframes.slice(), aboveMedian20: aboveMedian20, deskFilterEvidence: { ltbBroken: anyLtbBroken, ltbBreakTimeframes: ltbBreakTimeframes.slice(), aboveMedian20: aboveMedian20, liquidityDecision: liquidityDecision }, distEma29Pct: distEma29Pct, effDistBaseAtr: effDistBaseAtr, atrPct: atrPct,
      macro: { enabled: macroEnabled, mode: macroMode, primary: macroPrimary, secondary: macroSecondary, confirmation: macroConfirmation, entryTf: tf, layers: layers, veto: Boolean(macroBlock) },
      oiEff: candidate.oiEff, oiTr4h: candidate.oiTr4h, eb5: derivedEb, lsrTr5: candidate.lsrTr5,
      trMin1: candidate.trMin1, tpsRatio: hftJump, closedTaker: closedTaker,
      chosenEngine: chosenMeta, scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      playbook: playbook, agentAudit: agentAudit,
      readyToEnter: readyToEnter, shieldVeto: candleShieldVeto, reason: reason,
      liquidityDecision: liquidityDecision, corridorRR: corridorRR,
      plan: {
        side: 'LONG', entry: entry, stop: stop, stopPct: Number(((stopDist / entry) * 100).toFixed(2)),
        bePx: bePx, liq1: liq1, target: target, netRR: netRR, qty: qtyFmt,
        ema46_4h: plan4h ? plan4h.ema46 : null, hasHigherLow4h: Boolean(plan4h && plan4h.hasHigherLow)
      }
    };
    top5AuditCache.set(cacheKey, { ts: Date.now(), data: auditedObj });
    return auditedObj;
  }

  async function refreshTop5DeepAudit(force) {
    if (state.auditingTop5) return state.top5Audited;
    var funnel = evaluateSuperFunnel(), top5Seed = funnel.top5Seed;
    if (!top5Seed.length) { state.top5Audited = []; renderSuperPanelDom(); return []; }

    var keyNow = state.tf + '|' + state.activeBucketFilter + '|' + (state.onlyBinanceAlpha ? 'ALPHA' : 'ALL') + '|' + top5Seed.map(function (x) { return x.symbol + ':' + x.bucketState; }).join(',');
    if (!force && keyNow === state.lastAuditKey && (Date.now() - state.lastAuditTs) < 18000 && state.top5Audited.length) {
      renderSuperPanelDom(); return state.top5Audited;
    }

    state.auditingTop5 = true; renderSuperPanelDom();
    try {
      var pullAux = await Promise.all([
        (Date.now() - Number((state.liq24x7 && state.liq24x7.updatedAt) || 0) > 45000) ? fbJson('liquidity_24x7', 'GET') : Promise.resolve(state.liq24x7),
        !state.brain16d ? fbJson('ml_brain_live', 'GET') : Promise.resolve(state.brain16d),
        fetchKlinesCached('BTCUSDT', state.tf, 240)
      ]);
      if (pullAux[0]) state.liq24x7 = pullAux[0];
      if (pullAux[1]) state.brain16d = pullAux[1];
      var btcTf = pullAux[2];

      var audited = await Promise.all(top5Seed.map(function (cand) { return auditCoinAcross3Engines(cand, state.tf, btcTf); }));
      audited.sort(function (a, b) {
        if (a.readyToEnter !== b.readyToEnter) return a.readyToEnter ? -1 : 1;
        return (b.ensembleScore - a.ensembleScore);
      });

      state.top5Audited = audited; state.lastAuditKey = keyNow; state.lastAuditTs = Date.now();
      // Segurança total: Auto-Paper SÓ executa quando readyToEnter === true (Gatilho Aceso!), nunca em ARMING!
      if (state.autoPaperExec) await Promise.all(audited.filter(function (it) { return it.readyToEnter; }).map(maybeAutoExecutePaper));
      return audited;
    } finally { state.auditingTop5 = false; renderSuperPanelDom(); }
  }

  function configureCloudAuditContext(options) {
    var opts = options && typeof options === 'object' ? options : {};
    if (opts.tf) state.tf = String(opts.tf);
    if (opts.liq24x7 && typeof opts.liq24x7 === 'object') state.liq24x7 = opts.liq24x7;
    if (opts.brain16d && typeof opts.brain16d === 'object') state.brain16d = opts.brain16d;
    if (typeof opts.onlyBinanceAlpha === 'boolean') state.onlyBinanceAlpha = opts.onlyBinanceAlpha;
    if (opts.enabledBots && typeof opts.enabledBots === 'object') state.enabledBots = Object.assign({}, state.enabledBots, opts.enabledBots);
    if (opts.alphaRegistry && typeof opts.alphaRegistry === 'object') state.alphaRegistry = opts.alphaRegistry;
    top5AuditCache.clear();
    return { ok: true, tf: state.tf, onlyBinanceAlpha: state.onlyBinanceAlpha };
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
    if (!auditedItem || !auditedItem.plan) return;
    var p = auditedItem.plan, alphaTag = auditedItem.isBinanceAlpha ? ' · 🟡ALPHA' : '';
    var control = root && root.EncryptosEngineControl ? root.EncryptosEngineControl.getConfig() : null;
    var risk = control && control.risk || {};
    var selectedLev = Number(risk.maxLeverage || 10);
    if (risk.leverageMode !== 'FIXED' && Number(p.leverage) > 0) selectedLev = Math.min(selectedLev, Number(p.leverage));
    var decisionApi = root && root.EncryptosPaperTradeDecision;
    var configRevision = String(control && control.updatedAt || '');
    var paperDecision = decisionApi && decisionApi.createApproval ? decisionApi.createApproval({
      symbol: auditedItem.symbol, side: 'LONG', approved: Boolean(isManual || auditedItem.readyToEnter === true),
      reason: auditedItem.reason || auditedItem.shieldVeto || '',
      configRevision: configRevision, configUpdatedAt: Number(control && control.updatedAt || 0),
      evidence: auditedItem.deskFilterEvidence || {}, ts: Date.now()
    }) : null;
    if (!paperDecision || (!paperDecision.approved && !isManual)) {
      return { ok: false, reason: 'Contrato de decisão Paper Trade indisponível ou sem aprovação' };
    }
    var orderPayload = {
      decision: paperDecision,
      decisionId: paperDecision.decisionId,
      configRevision: configRevision,
      sourcePipeline: 'SUPER_PANEL_RADAR',
      signalId: 'SP_' + auditedItem.symbol + '_' + Date.now(),
      signalScore: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      score: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      scoreRaw: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      scoreThreshold: Number(risk.minScoreLong ?? control?.strategy?.minScoreLong ?? 70),
      signalScoreThreshold: Number(risk.minScoreLong ?? control?.strategy?.minScoreLong ?? 70),
      mlProb: auditedItem.mlProb !== null && auditedItem.mlProb !== undefined && Number.isFinite(Number(auditedItem.mlProb)) ? Number(auditedItem.mlProb) : undefined,
      neuralVerdict: String(auditedItem.neuralVerdict || ''),
      stats: auditedItem.stats && typeof auditedItem.stats === 'object' ? auditedItem.stats : null,
      signalMetrics: {
        oiTrend: auditedItem.oiEff ?? null,
        oi4h: auditedItem.oiTr4h ?? null,
        expBtc5m: auditedItem.eb5 ?? null,
        lsrTrend5m: auditedItem.lsrTr5 ?? null,
        tradesPerMinute: auditedItem.trMin1 ?? null,
        hftRatio: auditedItem.tpsRatio ?? null,
        atrPct: auditedItem.atrPct ?? null,
        takerRatio: auditedItem.closedTaker ?? null,
        rsi5m: auditedItem.rsi5 ?? null,
        rsi15m: auditedItem.rsi15 ?? null
      },
      oiTrend: auditedItem.oiEff ?? null,
      phase: auditedItem.phase || null,
      isRootEntry: String(auditedItem.chosenEngine?.shortName || '').toUpperCase() === 'E1',
      deskFilterEvidence: auditedItem.deskFilterEvidence || { ltbBroken: auditedItem.ltbBroken === true, ltbBreakTimeframes: auditedItem.ltbBreakTimeframes || [], aboveMedian20: auditedItem.aboveMedian20 === true, liquidityDecision: auditedItem.liquidityDecision || null },
      ltbBroken: auditedItem.ltbBroken === true,
      ltbBreakTimeframes: Array.isArray(auditedItem.ltbBreakTimeframes) ? auditedItem.ltbBreakTimeframes.slice(0, 3) : [],
      aboveMedian20: auditedItem.aboveMedian20 === true,
      symbol: auditedItem.symbol, tf: auditedItem.tf, side: 'LONG', entry: p.entry, stop: p.stop,
      liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target,
      leverage: selectedLev, stopMode: risk.stopMode || 'STRUCTURAL', beTriggerPct: Number(risk.beTriggerRoePct ?? 8),
      partialTakePct: Number(risk.partialTakePct ?? 25), partialTriggerRoePct: Number(risk.partialTriggerRoePct ?? 20),
      riskPerTradePct: Number(risk.riskPerTradePct ?? 0.5), maxOpenPositions: Number(risk.maxOpenPositions ?? 6),
      cooldownMin: Number(risk.cooldownMin ?? 45), maxDailyDdPct: Number(risk.maxDailyDdPct ?? 1.5),
      atrPct: Number(auditedItem.atrPct || 0), maxStopPct: Number(risk.maxStopPct || 3),
      isBinanceAlpha: Boolean(auditedItem.isBinanceAlpha),
      strategyName: auditedItem.chosenEngine.shortName + ' (' + auditedItem.accumLabel + alphaTag + ')',
      signalAudit: {
        version: 1, capturedAt: Date.now(), source: 'SUPER_PANEL_RADAR',
        symbol: auditedItem.symbol, timeframe: auditedItem.tf, phase: auditedItem.phase || null,
        engine: auditedItem.chosenEngine.shortName, engineId: auditedItem.chosenEngine.id,
        bucket: auditedItem.bucket, bucketState: auditedItem.bucketState,
        accumulation: auditedItem.accumLabel, alpha: Boolean(auditedItem.isBinanceAlpha),
        readyToEnter: Boolean(auditedItem.readyToEnter), reason: auditedItem.reason || null,
        veto: auditedItem.shieldVeto || null, lenses: Array.isArray(auditedItem.lenses) ? auditedItem.lenses.slice(0, 8) : [],
        scores: auditedItem.scores || null, ensembleScore: auditedItem.ensembleScore ?? null,
        playbook: auditedItem.playbook || null, agentAudit: auditedItem.agentAudit || null,
        metrics: {
          oiTrend: auditedItem.oiEff ?? null, oi4h: auditedItem.oiTr4h ?? null,
          expBtc5m: auditedItem.eb5 ?? null, lsrTrend5m: auditedItem.lsrTr5 ?? null,
          tradesPerMinute: auditedItem.trMin1 ?? null, hftRatio: auditedItem.tpsRatio ?? null,
          atrPct: auditedItem.atrPct ?? null, takerRatio: auditedItem.closedTaker ?? null, rsi5m: auditedItem.rsi5 ?? null,
          rsi15m: auditedItem.rsi15 ?? null, distanceEma29Pct: auditedItem.distEma29Pct ?? null,
          distanceBaseAtr: auditedItem.effDistBaseAtr ?? null, ltbBroken: Boolean(auditedItem.ltbBroken)
        },
        plan: { entry: p.entry, stop: p.stop, stopPct: p.stopPct ?? null, breakEven: p.bePx ?? null, liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target, netRR: p.netRR ?? null },
        macro: auditedItem.macro || null,
        liquidity: auditedItem.liquidityDecision || null
      },
      ts: Date.now()
    };
    // Publish the exact same audited order to the Cloud queue. Local execution is
    // preserved even if Firebase is temporarily unavailable; Cloud fails closed.
    var cloudReceipt = await fbJson('telegram_cloud_config/paperTradeDecisions/' + paperDecision.decisionId, 'PUT', {
      schemaVersion: 1,
      status: 'PENDING',
      source: 'SUPER_PANEL_PAPER_TRADE',
      publishedAt: Date.now(),
      expiresAt: paperDecision.expiresAt,
      manual: Boolean(isManual),
      decision: paperDecision,
      orderPayload: orderPayload
    });
    orderPayload.cloudPublished = cloudReceipt !== null;
    var result = null;
    if (root && root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.openPaperPosition === 'function') {
      result = root.EncryptosPaperTelegram.openPaperPosition(orderPayload, { manual: Boolean(isManual), source: auditedItem.chosenEngine.shortName });
    } else if (isManual && root && typeof root.checkPendingExternalOrder === 'function') {
      result = root.checkPendingExternalOrder(true);
    } else {
      lsSet(PENDING_ORDER_KEY, orderPayload);
    }
    if (isManual) toast(result && result.ok === false ? ('🛑 ' + (result.reason || 'Ordem recusada')) : ('🚀 ' + auditedItem.symbol + ' (' + auditedItem.chosenEngine.shortName + alphaTag + ') enviada ao Paper Bot!'), result && result.ok === false ? 'warn' : 'ok');
    return result || { ok: false, reason: 'Paper Bot indisponível' };
  }

  async function maybeAutoExecutePaper(auditedItem) {
    if (!auditedItem.readyToEnter) return;
    if (state.onlyBinanceAlpha && !auditedItem.isBinanceAlpha) return;
    var now = Date.now();
    var history = state.autoExecHistory[auditedItem.symbol] || {};
    if (history.openedAt && now - history.openedAt < 45 * 60 * 1000) return;
    if (history.retryAfter && now < history.retryAfter) return;
    var result = await dispatchToPaperBot(auditedItem, false);
    if (result && result.ok) {
      state.autoExecHistory[auditedItem.symbol] = { openedAt: now, retryAfter: 0, positionId: result.position?.id || null };
      toast('🤖 Auto-Paper abriu ' + auditedItem.symbol + ' · ' + auditedItem.tf, 'ok');
    } else {
      state.autoExecHistory[auditedItem.symbol] = { openedAt: 0, retryAfter: now + 60000, reason: result?.reason || 'abertura_recusada' };
      toast('🛡️ Auto-Paper não abriu ' + auditedItem.symbol + ': ' + (result?.reason || 'motivo não informado'), 'warn');
    }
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
      if (el) el.style.display = (state.unifiedCleanMode && !el.getAttribute('data-se-manual-peek')) ? 'none' : '';
    });
  }

  function peekSubModuleHost(hostId, openFn) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById(hostId); if (!el) return;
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
      '.eq-se-ebar{height:5px;border-radius:99px;background:#18181e;overflow:hidden}' +
      '.eq-se-stageflow{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}' +
      '.eq-se-stage{font-size:9px;padding:3px 6px;border-radius:6px;border:1px solid #303742;color:#98a5b2;background:#0b1118}' +
      '.eq-se-stage.is-done{border-color:rgba(85,214,165,.35);color:#8ce0bf;background:rgba(85,214,165,.08)}' +
      '.eq-se-evidence{margin-top:7px;border:1px solid #26313b;border-radius:9px;background:#0a1016;overflow:hidden}' +
      '.eq-se-evidence>summary{padding:7px 9px;font-size:9.5px;color:#aebdca;font-weight:800;cursor:pointer;list-style:none}' +
      '.eq-se-evidence>summary::-webkit-details-marker{display:none}' +
      '.eq-se-agentlist{padding:0 9px 8px;display:grid;gap:4px}' +
      '.eq-se-agentrow{display:grid;grid-template-columns:88px 44px 1fr;gap:6px;align-items:center;font-size:9px;color:#8795a3;padding:4px 0;border-top:1px solid #1d2832}' +
      '.eq-se-agentrow strong{color:#dce6ee}' +
      '.eq-se-vote{font-size:8px;font-weight:900;text-align:center;border-radius:5px;padding:2px 3px}' +
      '.eq-se-vote.is-ok{color:#8ce0bf;background:rgba(85,214,165,.12)}' +
      '.eq-se-vote.is-warn{color:#f3c77c;background:rgba(243,199,124,.12)}' +
      '.eq-se-vote.is-veto{color:#ff9aa5;background:rgba(255,100,120,.12)}' +
      '.eq-se-flowgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}' +
      '.eq-se-flowcard{border:1px solid #27333e;border-radius:12px;background:#0a1118;padding:10px;min-width:0}' +
      '.eq-se-flowcard strong{display:block;color:#e5edf4;font-size:11px}' +
      '.eq-se-flowcard p{font-size:9px;line-height:1.4;color:#81909e;margin-top:4px}' +
      '.eq-se-flowcard .eq-se-flowcount{font-size:18px;font-weight:900;color:#dce8f0;margin-top:6px}' +
      '.eq-se-advanced{border:1px solid #26313b;border-radius:11px;background:#0a1016;overflow:hidden}' +
      '.eq-se-advanced>summary{padding:10px 12px;color:#9aa9b7;font-size:10px;font-weight:800;cursor:pointer;list-style:none}' +
      '.eq-se-advanced>summary::-webkit-details-marker{display:none}' +
      '.eq-se-advanced-content{padding:0 10px 10px;display:grid;gap:9px}' +
      '@media(max-width:640px){.eq-se-flowgrid{grid-template-columns:1fr}.eq-se-agentrow{grid-template-columns:62px 42px 1fr}}';
    document.head.appendChild(st);
  }

  function renderSuperPanelDom() {
    if (typeof document === 'undefined') return;
    applyUnifiedCleanModeToSubHosts();
    var host = document.getElementById(HOST_ID); if (!host) return;

    var hdrBtn = document.getElementById('eq-btn-toggle-super-ensemble');
    var readyCnt = state.top5Audited.filter(function (x) { return x.readyToEnter; }).length;
    if (hdrBtn) {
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
                '<span class="' + (isTrig ? 'sem-great' : 'sem-warn') + '">' + (isTrig ? 'GATILHO' : 'ARMANDO') + '</span>' +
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
                ? '<span class="px-2 py-0.5 rounded-md badge-great text-[9.5px] font-extrabold">🟢 GATILHO ACESO</span>'
                : (it.shieldVeto
                  ? '<span class="px-2 py-0.5 rounded-md badge-bad text-[9.5px] font-bold">🛡️ VETO ESCUDO</span>'
                  : '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">🟡 ARMANDO BASE</span>');
              var lensTags = (it.lenses && it.lenses.length)
                ? it.lenses.slice(0, 4).map(function (l) {
                    return String(l).indexOf('ALPHA') !== -1
                      ? '<span class="eq-se-alphabadge">' + esc(l) + '</span>'
                      : '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #2a2a33;font-size:9px;color:#d4d4d8;">' + esc(l) + '</span>';
                  }).join('')
                : '';
              var strategyKey = it.playbook && it.playbook.selectedKey;
              var strategyState = strategyKey && it.playbook.byStrategy ? it.playbook.byStrategy[strategyKey] : null;
              var stageProgressHtml = strategyState
                ? Object.keys(strategyState).filter(function (k) { return k !== 'ready'; }).map(function (k) {
                    var done = strategyState[k] === true;
                    return '<span class="eq-se-stage' + (done ? ' is-done' : '') + '">' + (done ? '✓ ' : '○ ') + esc(k) + '</span>';
                  }).join('')
                : '';
              var agentRowsHtml = it.agentAudit && Array.isArray(it.agentAudit.agents)
                ? it.agentAudit.agents.map(function (a) {
                    var vote = String(a.vote || 'WARN').toUpperCase();
                    var cls = vote === 'OK' ? 'is-ok' : (vote === 'VETO' ? 'is-veto' : 'is-warn');
                    return '<div class="eq-se-agentrow"><strong>' + esc(a.id) + ' · ' + esc(a.name) + '</strong><span class="eq-se-vote ' + cls + '">' + esc(vote) + '</span><span>' + esc(a.detail || '') + '</span></div>';
                  }).join('')
                : '<div class="eq-se-agentrow">Evidência A1–A12 indisponível neste candle.</div>';
              var agentSummary = it.agentAudit
                ? (it.agentAudit.okCount || 0) + ' OK · ' + (it.agentAudit.warnCount || 0) + ' atenção · ' + (it.agentAudit.vetoCount || 0) + ' veto'
                : 'Sem auditoria';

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
                      '<span style="font-size:9.5px;color:#8a8a95;">Base ' + (it.effDistBaseAtr != null ? it.effDistBaseAtr : '--') + ' ATR' + (it.ltbBroken ? ' · ↑LTB' : '') + '</span>' +
                    '</div>' +
                    '<div style="font-size:9.8px;color:#d4d4d8;margin-top:3px;line-height:1.35;">' + esc(it.reason || '') + '</div>' +
                    '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-top:6px;font-size:9px;color:#8a8a95;">' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🚀 E1</span><strong style="color:#fff;">' + (it.scores ? it.scores.E1 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E1 : 0) + '%;background:' + (engM.id === 'E1_BOX_IGNITION' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🔄 E2</span><strong style="color:#fff;">' + (it.scores ? it.scores.E2 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E2 : 0) + '%;background:' + (engM.id === 'E2_RELOAD_INCUBATOR' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🎯 E3</span><strong style="color:#fff;">' + (it.scores ? it.scores.E3 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E3 : 0) + '%;background:' + (engM.id === 'E3_SWEEP_LTB' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">' + lensTags + '</div>' +
                  (stageProgressHtml ? '<div class="eq-se-stageflow">' + stageProgressHtml + '</div>' : '') +
                  '<details class="eq-se-evidence"><summary>🧬 12 agentes · ' + esc(agentSummary) + '</summary><div class="eq-se-agentlist">' + agentRowsHtml + '</div></details>' +
                  '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;margin-top:7px;padding:7px 9px;border-radius:10px;background:#0a0a0d;border:1px solid #1f1f26;font-size:10px;color:#a1a1aa;">' +
                    '<div>Ent: <strong style="color:#fff;">$' + fmtPx(p.entry) + '</strong></div>' +
                    '<div>Stop: <strong class="sem-bad">$' + fmtPx(p.stop) + '</strong> <span style="font-size:9px;">(-' + (p.stopPct || '--') + '%)</span></div>' +
                    '<div>0x0 ATR: <strong class="sem-good">$' + fmtPx(p.bePx) + '</strong></div>' +
                    '<div>Surf: <strong class="sem-great">$' + fmtPx(p.target) + '</strong> <span style="font-size:9px;">(' + (p.netRR || '--') + 'R)</span></div>' +
                    '<div>HFT: <strong style="color:#fff;">' + (it.trMin1 || 0) + '/m (' + (it.tpsRatio || 1).toFixed(1) + 'x)</strong></div>' +
                    '<div>OI 5m/4h: <strong class="' + ((it.oiEff || 0) > 0 ? 'sem-great' : 'sem-warn') + '">' + fmtSigned(it.oiEff, 1) + ' / ' + fmtSigned(it.oiTr4h || 0, 0) + '</strong></div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;padding-top:6px;border-top:1px solid #1c1c22;">' +
                  '<div style="display:flex;gap:5px;">' +
                    '<button type="button" data-se-exec="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.readyToEnter ? 'is-green' : '') + '" style="height:26px;font-size:10px;">' + (it.readyToEnter ? '🚀 Paper Bot' : '⏳ Simular') + '</button>' +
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

    var strategyFlowHtml = [
      { key: 'E1_WAVE_START', icon: '🚀', name: 'E1 · Ignição', detail: 'Caixa inicial + rompimento na origem.' },
      { key: 'E2_PULLBACK', icon: '🔄', name: 'E2 · Reload', detail: 'Impulso + recuo + retomada da estrutura.' },
      { key: 'E3_NEW_OPPORTUNITY', icon: '🎯', name: 'E3 · Segunda perna', detail: 'Primeiro impulso + nova caixa + rompimento.' }
    ].map(function (s) {
      var poolCount = (bc[s.key] || 0);
      var ready = state.top5Audited.filter(function (x) { return x.bucket === s.key && x.readyToEnter; }).length;
      var waiting = state.top5Audited.filter(function (x) { return x.bucket === s.key && !x.readyToEnter; }).length;
      return '<div class="eq-se-flowcard"><strong>' + s.icon + ' ' + s.name + '</strong><p>' + s.detail + '</p><div class="eq-se-flowcount">' + poolCount + '</div><p>' + ready + ' confirmadas · ' + waiting + ' aguardando</p></div>';
    }).join('');

    host.innerHTML =
      '<div class="eq-se-shell space-y-3 mb-3.5" style="' + (state.onlyBinanceAlpha ? 'border-color:rgba(249,115,22,.45);' : '') + '">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13.5px;color:#fff;">⚡ CENTRAL DE ESTRATÉGIAS · E1 / E2 / E3</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (rg.inAnyReset ? 'badge-bad' : 'badge-great') + '">' + esc(rg.label) + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Lote: <strong style="color:#fff;">' + state.universeCount + '</strong> · Gatilho Aceso: <strong class="sem-great">' + state.triadAliveCount + '</strong> · Armando na Base: <strong class="sem-warn">' + state.armingCount + '</strong> · Vetadas (Faca/Zumbi): <strong class="sem-bad">' + state.falseMoveVetoCount + '</strong>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">' +
            '<button type="button" id="eq-se-btn-onlyalpha" class="eq-se-btn ' + (state.onlyBinanceAlpha ? 'is-alpha' : '') + '">' +
              (state.onlyBinanceAlpha ? ('🟡 Só Alpha: ON (' + state.alphaActiveInUniverse + ')') : ('⚪ Só Alpha: OFF (' + state.alphaActiveInUniverse + ')')) +
            '</button>' +
            '<div style="display:inline-flex;background:#08080a;border:1px solid #232329;border-radius:9px;padding:2px;">' +
              ['5m', '15m', '1h'].map(function (t) { return '<button type="button" data-se-tf="' + t + '" style="padding:3px 8px;border-radius:7px;font-size:10px;font-weight:800;cursor:pointer;border:0;background:' + (state.tf === t ? '#fff' : 'transparent') + ';color:' + (state.tf === t ? '#050506' : '#8a8a95') + ';">' + t.toUpperCase() + '</button>'; }).join('') +
            '</div>' +
            '<button type="button" id="eq-se-btn-autoexec" class="eq-se-btn ' + (state.autoPaperExec ? 'is-green' : '') + '">' + (state.autoPaperExec ? '🤖 Auto-Paper: ON' : '🤖 Auto-Paper: OFF') + '</button>' +
            '<button type="button" id="eq-se-btn-cleanmode" class="eq-se-btn ' + (state.unifiedCleanMode ? 'is-on' : '') + '">' + (state.unifiedCleanMode ? '🎛️ Unificado' : '📑 Tudo Aberto') + '</button>' +
            '<button type="button" id="eq-se-btn-refresh" class="eq-se-btn">' + (state.auditingTop5 ? '⏳...' : '↻ Auditar') + '</button>' +
          '</div>' +
        '</div>' +

        '<!-- SELETOR 1-TOQUE DAS 3 GAVETAS OPERACIONAIS -->' +
        '<div style="display:flex;align-items:center;gap:6px;overflow-x:auto;padding-bottom:2px;" class="clean-scroll">' +
          bucketTabsHtml +
        '</div>' +
        '<section aria-label="Fluxo das estratégias"><div class="eq-se-flowgrid">' + strategyFlowHtml + '</div></section>' +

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
        '<details class="eq-se-advanced"><summary>Ver radar completo · Top 10 e moedas em preparação</summary><div class="eq-se-advanced-content">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:10.5px;">' +
            '<strong style="color:#e4e4e7;">1️⃣ RADAR TOP 10 (⚡ GATILHO ACESO + ⏳ ARMANDO NA BASE · SEM FACA CAINDO / ZUMBIS)</strong>' +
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
    var bAuto = document.getElementById('eq-se-btn-autoexec'); if (bAuto) bAuto.onclick = function () { state.autoPaperExec = !state.autoPaperExec; savePrefs(); renderSuperPanelDom(); toast(state.autoPaperExec ? '🤖 Auto-Paper LIGADO (só dispara em 🟢 GATILHO ACESO)!' : '🤖 Auto-Paper desligado.', 'ok'); };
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
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-exec]'), function (el) { el.onclick = function () { var item = state.top5Audited.find(function (x) { return x.symbol === el.getAttribute('data-se-exec'); }); if (item) dispatchToPaperBot(item, true).catch(function (err) { toast('Cloud/Paper Trade: ' + (err && err.message || 'falha ao publicar decisão'), 'warn'); }); }; });
  }

  function mountDomHosts() {
    if (typeof document === 'undefined' || !document.body) return;
    var viewTop10 = document.getElementById('view-top10'); if (!viewTop10) return;
    injectStyles();
    if (!document.getElementById(HOST_ID)) { var sec = document.createElement('div'); sec.id = HOST_ID; viewTop10.insertBefore(sec, viewTop10.firstChild); }
    if (!document.getElementById('eq-btn-toggle-super-ensemble')) {
      var btn = document.createElement('button'); btn.id = 'eq-btn-toggle-super-ensemble'; btn.type = 'button'; btn.className = 'eq-se-btn is-green shrink-0';
      btn.onclick = function () { state.open = !state.open; savePrefs(); if (state.open && typeof root.switchMainTab === 'function') root.switchMainTab('top10'); renderSuperPanelDom(); };
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions'); if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
    }
    applyUnifiedCleanModeToSubHosts();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs(); mountDomHosts(); evaluateSuperFunnel(); renderSuperPanelDom();
    ensureBinanceAlphaRegistryLoaded(false).then(function () { evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }).catch(function () {});
    setTimeout(function () { mountDomHosts(); applyUnifiedCleanModeToSubHosts(); refreshTop5DeepAudit(false); }, 900);
    if (root && typeof root.addEventListener === 'function') {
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
    evaluateLiquidityEntryGate: evaluateLiquidityEntryGate,
    configureCloudAuditContext: configureCloudAuditContext,
    refreshTop5DeepAudit: refreshTop5DeepAudit,
    toggleCoinInC3: toggleCoinInC3,
    getState: function () { return state; }
  };
});
 + fmtPx(boxHigh))));
    } else if (winner.key === 'E1_BOX_IGNITION') {
      reason = '🚀 Começo da Onda: ' + candidate.accum.label + ' ➔ HFT ' + candidate.trMin1 + '/m (' + hftJump.toFixed(1) + 'x) + OI ' + fmtSigned(candidate.oiEff, 1);
    } else if (winner.key === 'E2_RELOAD_INCUBATOR') {
      reason = '🔄 Pullback Concluído: Retomou EMA21 ($' + fmtPx(ema21) + ') c/ HFT ' + candidate.trMin1 + '/m + OI ' + fmtSigned(candidate.oiEff, 1);
    } else {
      reason = '🎯 Nova Oportunidade: ' + (anyLtbBroken ? ('↑ Rompeu ' + ltbTag) : ('2ª Onda ' + candidate.accum.label)) + ' c/ HFT ' + hftJump.toFixed(1) + 'x + OI ' + fmtSigned(candidate.oiEff, 1);
    }

    var auditedObj = {
      symbol: sym, shortSym: candidate.shortSym, tf: tf, price: curPx, chg1d: candidate.chg1d,
      bucket: candidate.bucket, bucketState: candidate.bucketState, bucketShortTag: candidate.bucketShortTag,
      subBotId: candidate.subBotId, curTier: candidate.curTier, inC3: candidate.inC3,
      isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge,
      accumLabel: candidate.accum.label, lsrStageLabel: candidate.lsrStageLabel,
      lenses: candidate.lenses, ensembleScore: candidate.ensembleScore, classic4P: candidate.classic4P,
      phase: phaseInfo.highestPhase || 'F3', ltbBroken: anyLtbBroken, ltbBreakTimeframes: ltbBreakTimeframes.slice(), aboveMedian20: aboveMedian20, deskFilterEvidence: { ltbBroken: anyLtbBroken, ltbBreakTimeframes: ltbBreakTimeframes.slice(), aboveMedian20: aboveMedian20, liquidityDecision: liquidityDecision }, distEma29Pct: distEma29Pct, effDistBaseAtr: effDistBaseAtr, atrPct: atrPct,
      macro: { enabled: macroEnabled, mode: macroMode, primary: macroPrimary, secondary: macroSecondary, confirmation: macroConfirmation, entryTf: tf, layers: layers, veto: Boolean(macroBlock) },
      oiEff: candidate.oiEff, oiTr4h: candidate.oiTr4h, eb5: derivedEb, lsrTr5: candidate.lsrTr5,
      trMin1: candidate.trMin1, tpsRatio: hftJump, closedTaker: closedTaker,
      chosenEngine: chosenMeta, scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      playbook: playbook, agentAudit: agentAudit,
      readyToEnter: readyToEnter, shieldVeto: candleShieldVeto, reason: reason,
      liquidityDecision: liquidityDecision, corridorRR: corridorRR,
      plan: {
        side: 'LONG', entry: entry, stop: stop, stopPct: Number(((stopDist / entry) * 100).toFixed(2)),
        bePx: bePx, liq1: liq1, target: target, netRR: netRR, qty: qtyFmt,
        ema46_4h: plan4h ? plan4h.ema46 : null, hasHigherLow4h: Boolean(plan4h && plan4h.hasHigherLow)
      }
    };
    top5AuditCache.set(cacheKey, { ts: Date.now(), data: auditedObj });
    return auditedObj;
  }

  async function refreshTop5DeepAudit(force) {
    if (state.auditingTop5) return state.top5Audited;
    var funnel = evaluateSuperFunnel(), top5Seed = funnel.top5Seed;
    if (!top5Seed.length) { state.top5Audited = []; renderSuperPanelDom(); return []; }

    var keyNow = state.tf + '|' + state.activeBucketFilter + '|' + (state.onlyBinanceAlpha ? 'ALPHA' : 'ALL') + '|' + top5Seed.map(function (x) { return x.symbol + ':' + x.bucketState; }).join(',');
    if (!force && keyNow === state.lastAuditKey && (Date.now() - state.lastAuditTs) < 18000 && state.top5Audited.length) {
      renderSuperPanelDom(); return state.top5Audited;
    }

    state.auditingTop5 = true; renderSuperPanelDom();
    try {
      var pullAux = await Promise.all([
        (Date.now() - Number((state.liq24x7 && state.liq24x7.updatedAt) || 0) > 45000) ? fbJson('liquidity_24x7', 'GET') : Promise.resolve(state.liq24x7),
        !state.brain16d ? fbJson('ml_brain_live', 'GET') : Promise.resolve(state.brain16d),
        fetchKlinesCached('BTCUSDT', state.tf, 240)
      ]);
      if (pullAux[0]) state.liq24x7 = pullAux[0];
      if (pullAux[1]) state.brain16d = pullAux[1];
      var btcTf = pullAux[2];

      var audited = await Promise.all(top5Seed.map(function (cand) { return auditCoinAcross3Engines(cand, state.tf, btcTf); }));
      audited.sort(function (a, b) {
        if (a.readyToEnter !== b.readyToEnter) return a.readyToEnter ? -1 : 1;
        return (b.ensembleScore - a.ensembleScore);
      });

      state.top5Audited = audited; state.lastAuditKey = keyNow; state.lastAuditTs = Date.now();
      // Segurança total: Auto-Paper SÓ executa quando readyToEnter === true (Gatilho Aceso!), nunca em ARMING!
      if (state.autoPaperExec) await Promise.all(audited.filter(function (it) { return it.readyToEnter; }).map(maybeAutoExecutePaper));
      return audited;
    } finally { state.auditingTop5 = false; renderSuperPanelDom(); }
  }

  function configureCloudAuditContext(options) {
    var opts = options && typeof options === 'object' ? options : {};
    if (opts.tf) state.tf = String(opts.tf);
    if (opts.liq24x7 && typeof opts.liq24x7 === 'object') state.liq24x7 = opts.liq24x7;
    if (opts.brain16d && typeof opts.brain16d === 'object') state.brain16d = opts.brain16d;
    if (typeof opts.onlyBinanceAlpha === 'boolean') state.onlyBinanceAlpha = opts.onlyBinanceAlpha;
    if (opts.enabledBots && typeof opts.enabledBots === 'object') state.enabledBots = Object.assign({}, state.enabledBots, opts.enabledBots);
    if (opts.alphaRegistry && typeof opts.alphaRegistry === 'object') state.alphaRegistry = opts.alphaRegistry;
    top5AuditCache.clear();
    return { ok: true, tf: state.tf, onlyBinanceAlpha: state.onlyBinanceAlpha };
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
    if (!auditedItem || !auditedItem.plan) return;
    var p = auditedItem.plan, alphaTag = auditedItem.isBinanceAlpha ? ' · 🟡ALPHA' : '';
    var control = root && root.EncryptosEngineControl ? root.EncryptosEngineControl.getConfig() : null;
    var risk = control && control.risk || {};
    var selectedLev = Number(risk.maxLeverage || 10);
    if (risk.leverageMode !== 'FIXED' && Number(p.leverage) > 0) selectedLev = Math.min(selectedLev, Number(p.leverage));
    var decisionApi = root && root.EncryptosPaperTradeDecision;
    var configRevision = String(control && control.updatedAt || '');
    var paperDecision = decisionApi && decisionApi.createApproval ? decisionApi.createApproval({
      symbol: auditedItem.symbol, side: 'LONG', approved: Boolean(isManual || auditedItem.readyToEnter === true),
      reason: auditedItem.reason || auditedItem.shieldVeto || '',
      configRevision: configRevision, configUpdatedAt: Number(control && control.updatedAt || 0),
      evidence: auditedItem.deskFilterEvidence || {}, ts: Date.now()
    }) : null;
    if (!paperDecision || (!paperDecision.approved && !isManual)) {
      return { ok: false, reason: 'Contrato de decisão Paper Trade indisponível ou sem aprovação' };
    }
    var orderPayload = {
      decision: paperDecision,
      decisionId: paperDecision.decisionId,
      configRevision: configRevision,
      sourcePipeline: 'SUPER_PANEL_RADAR',
      signalId: 'SP_' + auditedItem.symbol + '_' + Date.now(),
      signalScore: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      score: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      scoreRaw: Number.isFinite(Number(auditedItem.ensembleScore)) ? Number(auditedItem.ensembleScore) : null,
      scoreThreshold: Number(risk.minScoreLong ?? control?.strategy?.minScoreLong ?? 70),
      signalScoreThreshold: Number(risk.minScoreLong ?? control?.strategy?.minScoreLong ?? 70),
      mlProb: auditedItem.mlProb !== null && auditedItem.mlProb !== undefined && Number.isFinite(Number(auditedItem.mlProb)) ? Number(auditedItem.mlProb) : undefined,
      neuralVerdict: String(auditedItem.neuralVerdict || ''),
      stats: auditedItem.stats && typeof auditedItem.stats === 'object' ? auditedItem.stats : null,
      signalMetrics: {
        oiTrend: auditedItem.oiEff ?? null,
        oi4h: auditedItem.oiTr4h ?? null,
        expBtc5m: auditedItem.eb5 ?? null,
        lsrTrend5m: auditedItem.lsrTr5 ?? null,
        tradesPerMinute: auditedItem.trMin1 ?? null,
        hftRatio: auditedItem.tpsRatio ?? null,
        atrPct: auditedItem.atrPct ?? null,
        takerRatio: auditedItem.closedTaker ?? null,
        rsi5m: auditedItem.rsi5 ?? null,
        rsi15m: auditedItem.rsi15 ?? null
      },
      oiTrend: auditedItem.oiEff ?? null,
      phase: auditedItem.phase || null,
      isRootEntry: String(auditedItem.chosenEngine?.shortName || '').toUpperCase() === 'E1',
      deskFilterEvidence: auditedItem.deskFilterEvidence || { ltbBroken: auditedItem.ltbBroken === true, ltbBreakTimeframes: auditedItem.ltbBreakTimeframes || [], aboveMedian20: auditedItem.aboveMedian20 === true, liquidityDecision: auditedItem.liquidityDecision || null },
      ltbBroken: auditedItem.ltbBroken === true,
      ltbBreakTimeframes: Array.isArray(auditedItem.ltbBreakTimeframes) ? auditedItem.ltbBreakTimeframes.slice(0, 3) : [],
      aboveMedian20: auditedItem.aboveMedian20 === true,
      symbol: auditedItem.symbol, tf: auditedItem.tf, side: 'LONG', entry: p.entry, stop: p.stop,
      liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target,
      leverage: selectedLev, stopMode: risk.stopMode || 'STRUCTURAL', beTriggerPct: Number(risk.beTriggerRoePct ?? 8),
      partialTakePct: Number(risk.partialTakePct ?? 25), partialTriggerRoePct: Number(risk.partialTriggerRoePct ?? 20),
      riskPerTradePct: Number(risk.riskPerTradePct ?? 0.5), maxOpenPositions: Number(risk.maxOpenPositions ?? 6),
      cooldownMin: Number(risk.cooldownMin ?? 45), maxDailyDdPct: Number(risk.maxDailyDdPct ?? 1.5),
      atrPct: Number(auditedItem.atrPct || 0), maxStopPct: Number(risk.maxStopPct || 3),
      isBinanceAlpha: Boolean(auditedItem.isBinanceAlpha),
      strategyName: auditedItem.chosenEngine.shortName + ' (' + auditedItem.accumLabel + alphaTag + ')',
      signalAudit: {
        version: 1, capturedAt: Date.now(), source: 'SUPER_PANEL_RADAR',
        symbol: auditedItem.symbol, timeframe: auditedItem.tf, phase: auditedItem.phase || null,
        engine: auditedItem.chosenEngine.shortName, engineId: auditedItem.chosenEngine.id,
        bucket: auditedItem.bucket, bucketState: auditedItem.bucketState,
        accumulation: auditedItem.accumLabel, alpha: Boolean(auditedItem.isBinanceAlpha),
        readyToEnter: Boolean(auditedItem.readyToEnter), reason: auditedItem.reason || null,
        veto: auditedItem.shieldVeto || null, lenses: Array.isArray(auditedItem.lenses) ? auditedItem.lenses.slice(0, 8) : [],
        scores: auditedItem.scores || null, ensembleScore: auditedItem.ensembleScore ?? null,
        playbook: auditedItem.playbook || null, agentAudit: auditedItem.agentAudit || null,
        metrics: {
          oiTrend: auditedItem.oiEff ?? null, oi4h: auditedItem.oiTr4h ?? null,
          expBtc5m: auditedItem.eb5 ?? null, lsrTrend5m: auditedItem.lsrTr5 ?? null,
          tradesPerMinute: auditedItem.trMin1 ?? null, hftRatio: auditedItem.tpsRatio ?? null,
          atrPct: auditedItem.atrPct ?? null, takerRatio: auditedItem.closedTaker ?? null, rsi5m: auditedItem.rsi5 ?? null,
          rsi15m: auditedItem.rsi15 ?? null, distanceEma29Pct: auditedItem.distEma29Pct ?? null,
          distanceBaseAtr: auditedItem.effDistBaseAtr ?? null, ltbBroken: Boolean(auditedItem.ltbBroken)
        },
        plan: { entry: p.entry, stop: p.stop, stopPct: p.stopPct ?? null, breakEven: p.bePx ?? null, liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target, netRR: p.netRR ?? null },
        macro: auditedItem.macro || null,
        liquidity: auditedItem.liquidityDecision || null
      },
      ts: Date.now()
    };
    // Publish the exact same audited order to the Cloud queue. Local execution is
    // preserved even if Firebase is temporarily unavailable; Cloud fails closed.
    var cloudReceipt = await fbJson('telegram_cloud_config/paperTradeDecisions/' + paperDecision.decisionId, 'PUT', {
      schemaVersion: 1,
      status: 'PENDING',
      source: 'SUPER_PANEL_PAPER_TRADE',
      publishedAt: Date.now(),
      expiresAt: paperDecision.expiresAt,
      manual: Boolean(isManual),
      decision: paperDecision,
      orderPayload: orderPayload
    });
    orderPayload.cloudPublished = cloudReceipt !== null;
    var result = null;
    if (root && root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.openPaperPosition === 'function') {
      result = root.EncryptosPaperTelegram.openPaperPosition(orderPayload, { manual: Boolean(isManual), source: auditedItem.chosenEngine.shortName });
    } else if (isManual && root && typeof root.checkPendingExternalOrder === 'function') {
      result = root.checkPendingExternalOrder(true);
    } else {
      lsSet(PENDING_ORDER_KEY, orderPayload);
    }
    if (isManual) toast(result && result.ok === false ? ('🛑 ' + (result.reason || 'Ordem recusada')) : ('🚀 ' + auditedItem.symbol + ' (' + auditedItem.chosenEngine.shortName + alphaTag + ') enviada ao Paper Bot!'), result && result.ok === false ? 'warn' : 'ok');
    return result || { ok: false, reason: 'Paper Bot indisponível' };
  }

  async function maybeAutoExecutePaper(auditedItem) {
    if (!auditedItem.readyToEnter) return;
    if (state.onlyBinanceAlpha && !auditedItem.isBinanceAlpha) return;
    var now = Date.now();
    var history = state.autoExecHistory[auditedItem.symbol] || {};
    if (history.openedAt && now - history.openedAt < 45 * 60 * 1000) return;
    if (history.retryAfter && now < history.retryAfter) return;
    var result = await dispatchToPaperBot(auditedItem, false);
    if (result && result.ok) {
      state.autoExecHistory[auditedItem.symbol] = { openedAt: now, retryAfter: 0, positionId: result.position?.id || null };
      toast('🤖 Auto-Paper abriu ' + auditedItem.symbol + ' · ' + auditedItem.tf, 'ok');
    } else {
      state.autoExecHistory[auditedItem.symbol] = { openedAt: 0, retryAfter: now + 60000, reason: result?.reason || 'abertura_recusada' };
      toast('🛡️ Auto-Paper não abriu ' + auditedItem.symbol + ': ' + (result?.reason || 'motivo não informado'), 'warn');
    }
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
      if (el) el.style.display = (state.unifiedCleanMode && !el.getAttribute('data-se-manual-peek')) ? 'none' : '';
    });
  }

  function peekSubModuleHost(hostId, openFn) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById(hostId); if (!el) return;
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
      '.eq-se-ebar{height:5px;border-radius:99px;background:#18181e;overflow:hidden}' +
      '.eq-se-stageflow{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}' +
      '.eq-se-stage{font-size:9px;padding:3px 6px;border-radius:6px;border:1px solid #303742;color:#98a5b2;background:#0b1118}' +
      '.eq-se-stage.is-done{border-color:rgba(85,214,165,.35);color:#8ce0bf;background:rgba(85,214,165,.08)}' +
      '.eq-se-evidence{margin-top:7px;border:1px solid #26313b;border-radius:9px;background:#0a1016;overflow:hidden}' +
      '.eq-se-evidence>summary{padding:7px 9px;font-size:9.5px;color:#aebdca;font-weight:800;cursor:pointer;list-style:none}' +
      '.eq-se-evidence>summary::-webkit-details-marker{display:none}' +
      '.eq-se-agentlist{padding:0 9px 8px;display:grid;gap:4px}' +
      '.eq-se-agentrow{display:grid;grid-template-columns:88px 44px 1fr;gap:6px;align-items:center;font-size:9px;color:#8795a3;padding:4px 0;border-top:1px solid #1d2832}' +
      '.eq-se-agentrow strong{color:#dce6ee}' +
      '.eq-se-vote{font-size:8px;font-weight:900;text-align:center;border-radius:5px;padding:2px 3px}' +
      '.eq-se-vote.is-ok{color:#8ce0bf;background:rgba(85,214,165,.12)}' +
      '.eq-se-vote.is-warn{color:#f3c77c;background:rgba(243,199,124,.12)}' +
      '.eq-se-vote.is-veto{color:#ff9aa5;background:rgba(255,100,120,.12)}' +
      '.eq-se-flowgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}' +
      '.eq-se-flowcard{border:1px solid #27333e;border-radius:12px;background:#0a1118;padding:10px;min-width:0}' +
      '.eq-se-flowcard strong{display:block;color:#e5edf4;font-size:11px}' +
      '.eq-se-flowcard p{font-size:9px;line-height:1.4;color:#81909e;margin-top:4px}' +
      '.eq-se-flowcard .eq-se-flowcount{font-size:18px;font-weight:900;color:#dce8f0;margin-top:6px}' +
      '.eq-se-advanced{border:1px solid #26313b;border-radius:11px;background:#0a1016;overflow:hidden}' +
      '.eq-se-advanced>summary{padding:10px 12px;color:#9aa9b7;font-size:10px;font-weight:800;cursor:pointer;list-style:none}' +
      '.eq-se-advanced>summary::-webkit-details-marker{display:none}' +
      '.eq-se-advanced-content{padding:0 10px 10px;display:grid;gap:9px}' +
      '@media(max-width:640px){.eq-se-flowgrid{grid-template-columns:1fr}.eq-se-agentrow{grid-template-columns:62px 42px 1fr}}';
    document.head.appendChild(st);
  }

  function renderSuperPanelDom() {
    if (typeof document === 'undefined') return;
    applyUnifiedCleanModeToSubHosts();
    var host = document.getElementById(HOST_ID); if (!host) return;

    var hdrBtn = document.getElementById('eq-btn-toggle-super-ensemble');
    var readyCnt = state.top5Audited.filter(function (x) { return x.readyToEnter; }).length;
    if (hdrBtn) {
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
                '<span class="' + (isTrig ? 'sem-great' : 'sem-warn') + '">' + (isTrig ? 'GATILHO' : 'ARMANDO') + '</span>' +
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
                ? '<span class="px-2 py-0.5 rounded-md badge-great text-[9.5px] font-extrabold">🟢 GATILHO ACESO</span>'
                : (it.shieldVeto
                  ? '<span class="px-2 py-0.5 rounded-md badge-bad text-[9.5px] font-bold">🛡️ VETO ESCUDO</span>'
                  : '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">🟡 ARMANDO BASE</span>');
              var lensTags = (it.lenses && it.lenses.length)
                ? it.lenses.slice(0, 4).map(function (l) {
                    return String(l).indexOf('ALPHA') !== -1
                      ? '<span class="eq-se-alphabadge">' + esc(l) + '</span>'
                      : '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #2a2a33;font-size:9px;color:#d4d4d8;">' + esc(l) + '</span>';
                  }).join('')
                : '';
              var strategyKey = it.playbook && it.playbook.selectedKey;
              var strategyState = strategyKey && it.playbook.byStrategy ? it.playbook.byStrategy[strategyKey] : null;
              var stageProgressHtml = strategyState
                ? Object.keys(strategyState).filter(function (k) { return k !== 'ready'; }).map(function (k) {
                    var done = strategyState[k] === true;
                    return '<span class="eq-se-stage' + (done ? ' is-done' : '') + '">' + (done ? '✓ ' : '○ ') + esc(k) + '</span>';
                  }).join('')
                : '';
              var agentRowsHtml = it.agentAudit && Array.isArray(it.agentAudit.agents)
                ? it.agentAudit.agents.map(function (a) {
                    var vote = String(a.vote || 'WARN').toUpperCase();
                    var cls = vote === 'OK' ? 'is-ok' : (vote === 'VETO' ? 'is-veto' : 'is-warn');
                    return '<div class="eq-se-agentrow"><strong>' + esc(a.id) + ' · ' + esc(a.name) + '</strong><span class="eq-se-vote ' + cls + '">' + esc(vote) + '</span><span>' + esc(a.detail || '') + '</span></div>';
                  }).join('')
                : '<div class="eq-se-agentrow">Evidência A1–A12 indisponível neste candle.</div>';
              var agentSummary = it.agentAudit
                ? (it.agentAudit.okCount || 0) + ' OK · ' + (it.agentAudit.warnCount || 0) + ' atenção · ' + (it.agentAudit.vetoCount || 0) + ' veto'
                : 'Sem auditoria';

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
                      '<span style="font-size:9.5px;color:#8a8a95;">Base ' + (it.effDistBaseAtr != null ? it.effDistBaseAtr : '--') + ' ATR' + (it.ltbBroken ? ' · ↑LTB' : '') + '</span>' +
                    '</div>' +
                    '<div style="font-size:9.8px;color:#d4d4d8;margin-top:3px;line-height:1.35;">' + esc(it.reason || '') + '</div>' +
                    '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-top:6px;font-size:9px;color:#8a8a95;">' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🚀 E1</span><strong style="color:#fff;">' + (it.scores ? it.scores.E1 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E1 : 0) + '%;background:' + (engM.id === 'E1_BOX_IGNITION' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🔄 E2</span><strong style="color:#fff;">' + (it.scores ? it.scores.E2 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E2 : 0) + '%;background:' + (engM.id === 'E2_RELOAD_INCUBATOR' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🎯 E3</span><strong style="color:#fff;">' + (it.scores ? it.scores.E3 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E3 : 0) + '%;background:' + (engM.id === 'E3_SWEEP_LTB' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">' + lensTags + '</div>' +
                  (stageProgressHtml ? '<div class="eq-se-stageflow">' + stageProgressHtml + '</div>' : '') +
                  '<details class="eq-se-evidence"><summary>🧬 12 agentes · ' + esc(agentSummary) + '</summary><div class="eq-se-agentlist">' + agentRowsHtml + '</div></details>' +
                  '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;margin-top:7px;padding:7px 9px;border-radius:10px;background:#0a0a0d;border:1px solid #1f1f26;font-size:10px;color:#a1a1aa;">' +
                    '<div>Ent: <strong style="color:#fff;">$' + fmtPx(p.entry) + '</strong></div>' +
                    '<div>Stop: <strong class="sem-bad">$' + fmtPx(p.stop) + '</strong> <span style="font-size:9px;">(-' + (p.stopPct || '--') + '%)</span></div>' +
                    '<div>0x0 ATR: <strong class="sem-good">$' + fmtPx(p.bePx) + '</strong></div>' +
                    '<div>Surf: <strong class="sem-great">$' + fmtPx(p.target) + '</strong> <span style="font-size:9px;">(' + (p.netRR || '--') + 'R)</span></div>' +
                    '<div>HFT: <strong style="color:#fff;">' + (it.trMin1 || 0) + '/m (' + (it.tpsRatio || 1).toFixed(1) + 'x)</strong></div>' +
                    '<div>OI 5m/4h: <strong class="' + ((it.oiEff || 0) > 0 ? 'sem-great' : 'sem-warn') + '">' + fmtSigned(it.oiEff, 1) + ' / ' + fmtSigned(it.oiTr4h || 0, 0) + '</strong></div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;padding-top:6px;border-top:1px solid #1c1c22;">' +
                  '<div style="display:flex;gap:5px;">' +
                    '<button type="button" data-se-exec="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.readyToEnter ? 'is-green' : '') + '" style="height:26px;font-size:10px;">' + (it.readyToEnter ? '🚀 Paper Bot' : '⏳ Simular') + '</button>' +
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

    var strategyFlowHtml = [
      { key: 'E1_WAVE_START', icon: '🚀', name: 'E1 · Ignição', detail: 'Caixa inicial + rompimento na origem.' },
      { key: 'E2_PULLBACK', icon: '🔄', name: 'E2 · Reload', detail: 'Impulso + recuo + retomada da estrutura.' },
      { key: 'E3_NEW_OPPORTUNITY', icon: '🎯', name: 'E3 · Segunda perna', detail: 'Primeiro impulso + nova caixa + rompimento.' }
    ].map(function (s) {
      var poolCount = (bc[s.key] || 0);
      var ready = state.top5Audited.filter(function (x) { return x.bucket === s.key && x.readyToEnter; }).length;
      var waiting = state.top5Audited.filter(function (x) { return x.bucket === s.key && !x.readyToEnter; }).length;
      return '<div class="eq-se-flowcard"><strong>' + s.icon + ' ' + s.name + '</strong><p>' + s.detail + '</p><div class="eq-se-flowcount">' + poolCount + '</div><p>' + ready + ' confirmadas · ' + waiting + ' aguardando</p></div>';
    }).join('');

    host.innerHTML =
      '<div class="eq-se-shell space-y-3 mb-3.5" style="' + (state.onlyBinanceAlpha ? 'border-color:rgba(249,115,22,.45);' : '') + '">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13.5px;color:#fff;">⚡ CENTRAL DE ESTRATÉGIAS · E1 / E2 / E3</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (rg.inAnyReset ? 'badge-bad' : 'badge-great') + '">' + esc(rg.label) + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Lote: <strong style="color:#fff;">' + state.universeCount + '</strong> · Gatilho Aceso: <strong class="sem-great">' + state.triadAliveCount + '</strong> · Armando na Base: <strong class="sem-warn">' + state.armingCount + '</strong> · Vetadas (Faca/Zumbi): <strong class="sem-bad">' + state.falseMoveVetoCount + '</strong>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">' +
            '<button type="button" id="eq-se-btn-onlyalpha" class="eq-se-btn ' + (state.onlyBinanceAlpha ? 'is-alpha' : '') + '">' +
              (state.onlyBinanceAlpha ? ('🟡 Só Alpha: ON (' + state.alphaActiveInUniverse + ')') : ('⚪ Só Alpha: OFF (' + state.alphaActiveInUniverse + ')')) +
            '</button>' +
            '<div style="display:inline-flex;background:#08080a;border:1px solid #232329;border-radius:9px;padding:2px;">' +
              ['5m', '15m', '1h'].map(function (t) { return '<button type="button" data-se-tf="' + t + '" style="padding:3px 8px;border-radius:7px;font-size:10px;font-weight:800;cursor:pointer;border:0;background:' + (state.tf === t ? '#fff' : 'transparent') + ';color:' + (state.tf === t ? '#050506' : '#8a8a95') + ';">' + t.toUpperCase() + '</button>'; }).join('') +
            '</div>' +
            '<button type="button" id="eq-se-btn-autoexec" class="eq-se-btn ' + (state.autoPaperExec ? 'is-green' : '') + '">' + (state.autoPaperExec ? '🤖 Auto-Paper: ON' : '🤖 Auto-Paper: OFF') + '</button>' +
            '<button type="button" id="eq-se-btn-cleanmode" class="eq-se-btn ' + (state.unifiedCleanMode ? 'is-on' : '') + '">' + (state.unifiedCleanMode ? '🎛️ Unificado' : '📑 Tudo Aberto') + '</button>' +
            '<button type="button" id="eq-se-btn-refresh" class="eq-se-btn">' + (state.auditingTop5 ? '⏳...' : '↻ Auditar') + '</button>' +
          '</div>' +
        '</div>' +

        '<!-- SELETOR 1-TOQUE DAS 3 GAVETAS OPERACIONAIS -->' +
        '<div style="display:flex;align-items:center;gap:6px;overflow-x:auto;padding-bottom:2px;" class="clean-scroll">' +
          bucketTabsHtml +
        '</div>' +
        '<section aria-label="Fluxo das estratégias"><div class="eq-se-flowgrid">' + strategyFlowHtml + '</div></section>' +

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
        '<details class="eq-se-advanced"><summary>Ver radar completo · Top 10 e moedas em preparação</summary><div class="eq-se-advanced-content">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:10.5px;">' +
            '<strong style="color:#e4e4e7;">1️⃣ RADAR TOP 10 (⚡ GATILHO ACESO + ⏳ ARMANDO NA BASE · SEM FACA CAINDO / ZUMBIS)</strong>' +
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
    var bAuto = document.getElementById('eq-se-btn-autoexec'); if (bAuto) bAuto.onclick = function () { state.autoPaperExec = !state.autoPaperExec; savePrefs(); renderSuperPanelDom(); toast(state.autoPaperExec ? '🤖 Auto-Paper LIGADO (só dispara em 🟢 GATILHO ACESO)!' : '🤖 Auto-Paper desligado.', 'ok'); };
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
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-exec]'), function (el) { el.onclick = function () { var item = state.top5Audited.find(function (x) { return x.symbol === el.getAttribute('data-se-exec'); }); if (item) dispatchToPaperBot(item, true).catch(function (err) { toast('Cloud/Paper Trade: ' + (err && err.message || 'falha ao publicar decisão'), 'warn'); }); }; });
  }

  function mountDomHosts() {
    if (typeof document === 'undefined' || !document.body) return;
    var viewTop10 = document.getElementById('view-top10'); if (!viewTop10) return;
    injectStyles();
    if (!document.getElementById(HOST_ID)) { var sec = document.createElement('div'); sec.id = HOST_ID; viewTop10.insertBefore(sec, viewTop10.firstChild); }
    if (!document.getElementById('eq-btn-toggle-super-ensemble')) {
      var btn = document.createElement('button'); btn.id = 'eq-btn-toggle-super-ensemble'; btn.type = 'button'; btn.className = 'eq-se-btn is-green shrink-0';
      btn.onclick = function () { state.open = !state.open; savePrefs(); if (state.open && typeof root.switchMainTab === 'function') root.switchMainTab('top10'); renderSuperPanelDom(); };
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions'); if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
    }
    applyUnifiedCleanModeToSubHosts();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs(); mountDomHosts(); evaluateSuperFunnel(); renderSuperPanelDom();
    ensureBinanceAlphaRegistryLoaded(false).then(function () { evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }).catch(function () {});
    setTimeout(function () { mountDomHosts(); applyUnifiedCleanModeToSubHosts(); refreshTop5DeepAudit(false); }, 900);
    if (root && typeof root.addEventListener === 'function') {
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
    evaluateLiquidityEntryGate: evaluateLiquidityEntryGate,
    configureCloudAuditContext: configureCloudAuditContext,
    refreshTop5DeepAudit: refreshTop5DeepAudit,
    toggleCoinInC3: toggleCoinInC3,
    getState: function () { return state; }
  };
});

/**
 * ENCRYPTOS QUANT v5 — SUPER PAINEL UNIFICADO, DETECTOR BINANCE ALPHA & ROTEADOR ENSEMBLE 3-ENGINES
 * Arquivo Oficial: js/ui/super-ensemble-panel.js (v1.2.0)
 * Global / Node:   window.EncryptosSuperEnsemble
 * Padrão UMD / IIFE Zero-Build • Safari iOS Safe • Stealth Carbono + Semântica 5 Níveis
 *
 * Funil Cinético em Tempo Real (v1.2.0):
 *  [516+ Moedas] -> [Portão Cinético 4 Pilares Vivos + Escudo G1-G8 + Trava Só Alpha]
 *  -> [Top 10 Ignição na Raiz (LSR preferencial, zero topo esticado)]
 *  -> [Top 5 Potencial Assimétrico (Alpha / C1-C3 / Caixa R3-R5)]
 *  -> [Auditoria Multi-TF & Eleição Paralela Engine 1 (Caixa), Engine 2 (Reload) ou Engine 3 (Sweep/LTB)].
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EncryptosSuperEnsemble = api;
  if (typeof window !== 'undefined') window.EncryptosSuperEnsemble = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.2.0';
  var ROUNDTRIP_COST = 0.0015;
  var STYLE_ID = 'eq-super-ensemble-style-v1';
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
    E1_BOX_IGNITION: { id: 'E1_BOX_IGNITION', code: 'ENGINE 1', icon: '🔥', shortName: 'E1 · Estouro Caixa R4/R5' },
    E2_RELOAD_INCUBATOR: { id: 'E2_RELOAD_INCUBATOR', code: 'ENGINE 2', icon: '🔄', shortName: 'E2 · Reload / Incubadora' },
    E3_SWEEP_LTB: { id: 'E3_SWEEP_LTB', code: 'ENGINE 3', icon: '🧲', shortName: 'E3 · Sniper Sweep / LTB' }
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
    kineticPassCount: 0,
    shieldVetoCount: 0,
    nonAlphaSkippedCount: 0,
    btcRegime: null,
    liq24x7: null,
    brain16d: null,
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
    if (Array.isArray(v)) { if (!v.length) return d; var last = v[v.length - 1]; var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last); return Number.isFinite(n) ? n : d; }
    var p = parseFloat(v); return Number.isFinite(p) ? p : d;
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
      onlyBinanceAlpha: state.onlyBinanceAlpha, tf: state.tf,
      autoPaperExec: state.autoPaperExec, enabledBots: state.enabledBots
    });
  }

  function toast(msg, tone) {
    if (root && typeof root.showToast === 'function') { try { root.showToast(msg, tone === 'err' ? 'error' : (tone === 'warn' ? 'warning' : 'success')); return; } catch (_) {} }
    if (typeof document === 'undefined' || !document.body) return;
    var el = document.getElementById('eq-se-toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'eq-se-toast';
      el.style.cssText = 'position:fixed;top:64px;right:14px;z-index:99999;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.85);pointer-events:none;transition:opacity .2s;max-width:90vw;';
      document.body.appendChild(el);
    }
    el.style.color = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f59e0b' : '#00ff88');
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
   * DETECTOR TRIPLO BINANCE ALPHA (OFICIAL + PERP-ONLY SEM SPOT + FIREBASE)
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
                var s2 = String((it && itemSymbol(it)) || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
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

  function itemSymbol(it) { return it && it.symbol; }

  function classifyBinanceAlphaCoin(sym, oiUsdHint, onboardMapFallback) {
    var cleanSym = normSym(sym);
    if (!cleanSym || NO_SURF_SYMBOLS[cleanSym]) return { isAlpha: false, badge: '' };
    var base = cleanBaseToken(cleanSym), reg = state.alphaRegistry;
    if (reg.manualAlphaMap && reg.manualAlphaMap[cleanSym] === true) return { isAlpha: true, isPerpOnly: true, badge: '🟡 ALPHA★' };
    if (reg.manualAlphaMap && reg.manualAlphaMap[cleanSym] === false) return { isAlpha: false, badge: '' };
    if (LEGACY_NON_ALPHA_BASES[base]) return { isAlpha: false, badge: '' };

    var isOfficial = Boolean(reg.officialBases[base] || reg.officialBases[shortSym(cleanSym)]);
    var isPerpOnly = Boolean(reg.perpOnlySyms[cleanSym]);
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
   * DESCOMPACTAÇÃO 516+ MOEDAS & ESCUDO G1–G8
   * ========================================================================= */
  function collectUnified500Map(explicitBatch) {
    var batch = explicitBatch || (root && root.__ENCRYPTOS_CLOUD_LATEST__) ||
      (root && root.EncryptosCloudSync && root.EncryptosCloudSync.getLatestBatch && root.EncryptosCloudSync.getLatestBatch()) ||
      lsGet(LS_CLOUD_LATEST_KEY, null) || {};
    var out = {}, curated = (batch && (batch.coins || batch.data)) || {};
    Object.keys(curated).forEach(function (k) {
      var sym = normSym(k);
      if (sym && sym.length >= 5 && curated[k] && typeof curated[k] === 'object' && !Array.isArray(curated[k])) out[sym] = Object.assign({}, curated[k]);
    });

    var mat = batch && batch.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
      var idx = {}; for (var i = 0; i < mat.cols.length; i++) idx[mat.cols[i]] = i;
      var g = function (arr, col, fb) { var p = idx[col]; return (p !== undefined && p < arr.length && Number.isFinite(Number(arr[p]))) ? Number(arr[p]) : fb; };
      var colMap = {
        p: 'price', c1d: 'price_change:1D', oi5: 'oi:5m', oiTr5: 'oi_trend:5m', oiTr4h: 'oi_trend:4h',
        lsr5: 'lsr:5m', lsrTr5: 'lsr_trend:5m', lsrTr4h: 'lsr_trend:4h', tps1: 'trades_second:1m',
        tps5: 'trades_second:5m', tps30: 'trades_second:30m', tl1: 'trades_level:1m', tl5: 'trades_level:5m',
        e1: 'exp:1m', e5: 'exp:5m', e15: 'exp:15m', e1h: 'exp:1h', e4h: 'exp:4h',
        eb1: 'exp_btc:1m', eb5: 'exp_btc:5m', eb15: 'exp_btc:15m', eb1h: 'exp_btc:1h', eb4h: 'exp_btc:4h',
        rsi1: 'rsi:1m', rsi5: 'rsi:5m', rsi15: 'rsi:15m',
        rng5: 'range_level:5m', rng15: 'range_level:15m', rng1h: 'range_level:1h', rng4h: 'range_level:4h',
        em5: 'ema_trend:5m', em1h: 'ema_trend:1h', stg: '__stage', stgSc: '__stageScore'
      };
      Object.keys(mat.rows).forEach(function (rawK) {
        var row = mat.rows[rawK]; if (!Array.isArray(row) || !row.length) return;
        var sym = normSym(rawK), px = g(row, 'p', 0); if (!sym || px <= 0) return;
        if (!out[sym]) out[sym] = {};
        var target = out[sym];
        Object.keys(colMap).forEach(function (mc) { var dest = colMap[mc]; if (target[dest] === undefined) target[dest] = g(row, mc, dest === 'lsr:5m' ? 1.45 : 0); });
        if (!target.__session) target.__session = { hEb: g(row, 'hEb', 0), pkEb: g(row, 'pkEb', 0), hOi: g(row, 'hOi', 0), hRng: g(row, 'hRng', 0), hHft: g(row, 'hHft', 0), cooled: Boolean(g(row, 'cool', 0)) };
      });
    }

    var termState = (root && (root.__EQ_TERMINAL_STATE__ || root.state)) || null;
    if (termState && termState.rawSymbolsMap && typeof termState.rawSymbolsMap === 'object') {
      Object.keys(termState.rawSymbolsMap).forEach(function (k) {
        var sym = normSym(k);
        if (sym && !out[sym] && termState.rawSymbolsMap[k]) out[sym] = Object.assign({}, termState.rawSymbolsMap[k]);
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
    if (m.flipped || m.ltbHint) return 'G8';
    if (m.stg === 3 && m.eb1h > 1.2 && m.eb5 > 1.5) return 'G7';
    if (m.maxRng >= 4 && (m.rsi5 <= 56 || m.cooled)) return 'G6';
    if (m.isReload && m.inC2OrC3) return 'G4';
    if (m.isReload || Math.abs(m.exp5) <= 2.2) return 'G2';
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
   * FUNIL CINÉTICO 516 -> TOP 10 (4 PILARES VIVOS + LSR PREFERENCIAL) -> TOP 5
   * ========================================================================= */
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
    var vetoCount = 0, nonAlphaSkipped = 0, alphaInUniverse = 0, kineticPassed = 0, totalAlts = 0;

    Object.keys(coinsMap).forEach(function (rawSym) {
      var sym = normSym(rawSym);
      if (!sym || NO_SURF_SYMBOLS[sym]) return;
      var c = coinsMap[rawSym]; if (!c || typeof c !== 'object') return;
      var price = num(c['price:1m'] != null ? c['price:1m'] : c.price, 0);
      if (price <= 0) return;
      totalAlts++;

      var oiUsd = num(c['oi:5m'] != null ? c['oi:5m'] : c.oi, 0);
      var alphaInfo = classifyBinanceAlphaCoin(sym, oiUsd, onboardMap);
      if (alphaInfo.isAlpha) alphaInUniverse++;

      if (onlyAlpha && !alphaInfo.isAlpha) { nonAlphaSkipped++; return; }

      var chg1d = num(c['price_change:1D'] != null ? c['price_change:1D'] : c.price_change_24h, 0);
      var oiTr5Raw = num(c['oi_trend:5m'] != null ? c['oi_trend:5m'] : c.oi_trend, null);
      var oiTr4h = num(c['oi_trend:4h'], 0);
      var oiEff = (oiTr5Raw !== null && oiTr5Raw !== 0) ? oiTr5Raw : Number((oiTr4h * 0.22).toFixed(2));

      var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : c.lsr, 1.40);
      var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);

      var tps1 = num(c['trades_second:1m'] != null ? c['trades_second:1m'] : c.trades_second, 0);
      var tps5 = num(c['trades_second:5m'], 0);
      var tps30 = num(c['trades_second:30m'], 0);
      var tpsBase = Math.max(0.35, tps30 || tps5 || tps1 || 1);
      var tpsRatio = Number((c.__tpsRatio ? num(c.__tpsRatio, tps1 / tpsBase) : (tps1 / tpsBase)).toFixed(2));
      var tl1 = num(c['trades_level:1m'], 0), tl5 = num(c['trades_level:5m'], 0), maxTl = Math.max(tl1, tl5);

      var exp1 = num(c['exp:1m'], 0);
      var exp5 = num(c['exp:5m'] != null ? c['exp:5m'] : c.exp, exp1);
      var exp15 = num(c['exp:15m'], exp5);
      var exp1h = num(c['exp:1h'], exp15);
      var emaTr5 = num(c['ema_trend:5m'], 0), emaTr1h = num(c['ema_trend:1h'], 0);

      var eb1 = num(c['exp_btc:1m'], 0);
      var eb5 = num(c['exp_btc:5m'], null);
      if (eb5 === null || eb5 === 0) {
        var btcE5 = num(btcObj['exp:5m'], 0);
        eb5 = (exp5 !== 0 || btcE5 !== 0) ? Number((exp5 - btcE5).toFixed(2)) : 0;
      }
      var eb15 = num(c['exp_btc:15m'], eb5), eb1h = num(c['exp_btc:1h'], eb15), eb4h = num(c['exp_btc:4h'], eb1h);

      var rsi5 = Math.round(num(c['rsi:5m'] != null ? c['rsi:5m'] : c.rsi, 50));
      var rsi15 = Math.round(num(c['rsi:15m'], rsi5));
      var maxRng = Math.max(num(c['range_level:5m'], 0), num(c['range_level:15m'], 0), num(c['range_level:1h'], 0), num(c['range_level:4h'], 0));
      var sess = (c.__session && typeof c.__session === 'object') ? c.__session : {};
      var stg = num(c.__stage, 0);

      var prevEb = state.prevEb5Map[sym]; nextPrevEb[sym] = eb5;
      if (prevEb !== undefined && prevEb <= 0 && eb5 > 0.10) state.flippedTsMap[sym] = now;
      var flipped = Boolean(state.flippedTsMap[sym] && (now - state.flippedTsMap[sym] < 15 * 60 * 1000) && eb5 > 0);
      var turningUpBtc = Boolean(eb5 > 0 || (eb1 > 0 && eb5 >= -0.9 && eb1h >= 0) || flipped);

      // 1) PORTÃO CINÉTICO OBRIGATÓRIO (4 PILARES VIVOS NA LARGADA):
      // Moeda parada (sem OI entrando, sem robôs TPS/TrendLevel acesos ou fraca vs BTC) NÃO ocupa vaga no Top 10!
      var trendUpAlive = Boolean(exp5 > 0 || exp1 > 0.25 || emaTr5 > 0 || emaTr1h > 0);
      var oiEnteringAlive = Boolean(oiEff > 0.15 || oiTr4h >= 2.0);
      var hftTurningOn = Boolean(maxTl >= 1 || tpsRatio >= 1.15 || (tps1 >= 6 && tps1 >= tps5));
      var lsrOvercrowdedTrap = Boolean(lsr5 >= 1.95 && lsrTr5 > 0.35 && oiEff <= 0.4);

      if (!trendUpAlive || !turningUpBtc || !oiEnteringAlive || !hftTurningOn) {
        vetoCount++;
        return;
      }
      kineticPassed++;

      // 2) ESCUDO DE SEGURANÇA (G1–G8 + ANTI-ESTICADA + LSR ARMADILHA + FUNDING)
      var cooled = Boolean(sess.cooled || ((num(sess.hEb, 0) >= 2 || num(sess.pkEb, 0) >= 2.6) && (eb1h > 0 || eb4h > 0) && rsi5 >= 36 && rsi5 <= 58));
      var isReload = (eb1h > 0.9 && eb4h > 1.0 && eb5 >= -1.5 && eb5 <= 2.4 && rsi5 >= 38 && rsi5 <= 60);
      var inC3 = Boolean(c3Map[sym]);
      var inC2 = inC3 || alphaInfo.isAlpha || (oiUsd >= 1.5e6 && oiUsd <= 38e6) || (oiUsd === 0 && oiTr4h >= 3.5);
      var curTier = inC3 ? 'C3' : (inC2 ? 'C2' : 'C1');
      var ltbHint = Boolean(eb1h > 0 && flipped && maxRng >= 3);

      var subBotId = assignNaturalSubBot({
        eb5: eb5, eb1h: eb1h, flipped: flipped, ltbHint: ltbHint, stg: stg,
        maxRng: maxRng, rsi5: rsi5, cooled: cooled, isReload: isReload, inC2OrC3: inC2, exp5: exp5
      }, btcRegime);

      var botPerm = isSubBotPermitted(subBotId, btcRegime, enabledBots);
      var liqCoin = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym];
      var termState = (root && (root.__EQ_TERMINAL_STATE__ || root.state)) || null;
      var funding = liqCoin && Number.isFinite(liqCoin.fundingRate) ? liqCoin.fundingRate : num((termState && termState.fundingMap && termState.fundingMap[sym]) || c.funding_rate, 0);

      var shieldVeto = null;
      if (!botPerm.ok) shieldVeto = botPerm.reason;
      else if (stg === 4 || rsi5 > 69 || rsi15 > 71 || exp5 >= 9.0 || (chg1d >= 26 && rsi5 > 60)) shieldVeto = 'Esticada / Topo (RSI ' + rsi5 + ')';
      else if (lsrOvercrowdedTrap) shieldVeto = 'LSR Estourado (' + lsr5.toFixed(2) + '↑) sem OI';
      else if (funding >= 0.00045) shieldVeto = 'Funding Extremo (' + (funding * 100).toFixed(3) + '%)';

      if (shieldVeto) { vetoCount++; return; }

      // 3) PONTUAÇÃO DOS 4 PILARES CINÉTICOS (80% DO PESO DO TOP 10)
      // Premia o COMEÇO da ignição (RSI 46–64, TPS subindo, OI virando, Força BTC nascendo; LSR caindo soma bônus sem vetar minuto 0)
      var p1 = Math.min(25, (oiEff >= 0.3 && oiEff <= 14 ? 17 : (oiEff > 0 ? 12 : 4)) + (oiEff >= 1.8 ? 5 : 0) + (oiTr4h >= 2.0 ? 3 : 0));
      var p2 = Math.min(25, (lsrTr5 < -0.25 ? 18 : (lsrTr5 <= 0.12 ? 12 : 6)) + (lsrTr5 < -2.0 ? 4 : 0) + (lsr5 < 1.35 ? 3 : 0));
      var p3 = Math.min(25, (maxTl >= 2 ? 11 : (tl1 >= 1 ? 8 : 5)) + (tpsRatio >= 1.35 ? 10 : (tpsRatio >= 1.15 ? 7 : 3)) + (tps1 > tps5 ? 4 : 0));
      var p4 = Math.min(25, (eb5 > 0 && eb5 <= 6.5 ? 12 : (eb5 > 0 ? 8 : 5)) + (flipped || (eb1 > eb5 && eb5 < 2.5) ? 7 : 0) + (eb1h > 0 ? 6 : 0));
      var score4P = Math.round(p1 + p2 + p3 + p4);

      // Penalidade de clímax tardio para que moedas começando a andar ganhem das já esticadas
      var lateStretchPenalty = (rsi5 > 64 ? (rsi5 - 64) * 3 : 0) + (eb5 > 7.5 ? 6 : 0);

      // 4) COMPLEMENTO DE CONFLUÊNCIA (20% NO TOP 10 + DESEMPATE DECISIVO P/ PROMOVER AO TOP 5)
      var oiSeries = Array.isArray(c['oi:5m']) ? c['oi:5m'] : [], oiJumpPct = 0;
      if (oiSeries.length >= 3) {
        var oOld = num(oiSeries[oiSeries.length - 3], 0), oNew = num(oiSeries[oiSeries.length - 1], 0);
        if (oOld > 0) oiJumpPct = Number((((oNew - oOld) / oOld) * 100).toFixed(1));
      }
      var isGoQueue = !inC3 && (oiJumpPct >= 6.0 || (oiEff >= 4.0 && lsrTr5 <= 0 && maxRng >= 3));
      var isAlphaLeader = (eb5 > 1.0 && eb15 > 0.8 && eb1h > 1.0);
      var isBigMoney = (oiEff >= 2.0 && lsrTr5 <= -0.3 && tpsRatio >= 1.25);

      var lenses = [];
      if (alphaInfo.isAlpha) lenses.push(alphaInfo.badge);
      if (flipped) lenses.push('⏰ Viraram');
      if (cooled) lenses.push('🌱 Incubadora');
      if (isReload) lenses.push('〰 Reload');
      if (isAlphaLeader) lenses.push('✦ Forte BTC');
      if (isBigMoney) lenses.push('🐋 Baleias');
      if (maxRng >= 4) lenses.push('📦 R' + maxRng);

      var confluenceBonus =
        (alphaInfo.isAlpha ? (alphaInfo.isPerpOnly ? 7 : 5) : 0) +
        (inC3 ? 6 : (inC2 ? 3 : 0)) +
        (isGoQueue ? 4 : 0) +
        (flipped ? 5 : 0) +
        (maxRng >= 4 ? 4 : (maxRng === 3 ? 2 : 0)) +
        (stg === 3 ? 5 : 0);

      var ensembleScore = Math.round(clamp((score4P * 0.80) + confluenceBonus - lateStretchPenalty, 25, 99));

      // Índice de Potencial Assimétrico: decide quem entre as Top 10 sobe para as Top 5 nas Engines
      var asymmetryPotential = ensembleScore +
        (alphaInfo.isAlpha ? (alphaInfo.isPerpOnly ? 14 : 10) : 0) +
        (inC3 ? 8 : 0) +
        (maxRng >= 4 ? 7 : (maxRng === 3 ? 4 : 0)) +
        (flipped ? 6 : 0) +
        (lsrTr5 < -0.3 ? 5 : 0) -
        (rsi5 > 63 ? 8 : 0);

      var preEngine = 'E1_BOX_IGNITION';
      if (maxRng >= 3 && (stg === 3 || tpsRatio >= 1.22)) preEngine = 'E1_BOX_IGNITION';
      else if (cooled || isReload) preEngine = 'E2_RELOAD_INCUBATOR';
      else if (flipped || rsi5 <= 48) preEngine = 'E3_SWEEP_LTB';

      approvedPool.push({
        symbol: sym, shortSym: shortSym(sym), price: price, chg1d: Number(chg1d.toFixed(1)),
        oiUsd: oiUsd, oiEff: Number(oiEff.toFixed(2)), oiJumpPct: oiJumpPct,
        lsr5: Number(lsr5.toFixed(2)), lsrTr5: Number(lsrTr5.toFixed(2)),
        tps1: Number(tps1.toFixed(1)), tpsRatio: tpsRatio, maxTl: maxTl,
        exp5: Number(exp5.toFixed(1)), eb5: Number(eb5.toFixed(1)), eb1h: Number(eb1h.toFixed(1)), eb4h: Number(eb4h.toFixed(1)),
        rsi5: rsi5, rsi15: rsi15, maxRng: maxRng, stg: stg,
        pillars: { p1: p1, p2: p2, p3: p3, p4: p4 }, score4P: score4P,
        curTier: curTier, inC3: inC3, isGoQueue: isGoQueue,
        isBinanceAlpha: alphaInfo.isAlpha, isPerpOnly: Boolean(alphaInfo.isPerpOnly), alphaBadge: alphaInfo.badge,
        lenses: lenses, flipped: flipped, cooled: cooled, isReload: isReload,
        subBotId: subBotId, preEngine: preEngine, funding: funding,
        ensembleScore: ensembleScore, asymmetryPotential: asymmetryPotential, rawCoin: c
      });
    });

    state.prevEb5Map = nextPrevEb; lsSet(LS_PREV_EB5_KEY, nextPrevEb);

    // Top 10 ordenado pela força dos 4 Pilares Cinéticos + Confluência
    approvedPool.sort(function (a, b) {
      return (b.ensembleScore - a.ensembleScore) || (b.score4P - a.score4P) || (b.asymmetryPotential - a.asymmetryPotential);
    });
    var top10 = approvedPool.slice(0, 10);

    // Top 5 promovido do Top 10 pelo maior Potencial Assimétrico (Alpha / C3 / Caixa R3-R5 / Virada)
    var top5Seed = top10.slice().sort(function (a, b) {
      return (b.asymmetryPotential - a.asymmetryPotential) || (b.ensembleScore - a.ensembleScore);
    }).slice(0, 5);

    state.universeCount = totalAlts;
    state.alphaActiveInUniverse = alphaInUniverse;
    state.nonAlphaSkippedCount = nonAlphaSkipped;
    state.kineticPassCount = kineticPassed;
    state.shieldVetoCount = vetoCount;
    state.top10 = top10;

    return { universeCount: totalAlts, top10: top10, top5Seed: top5Seed, btcRegime: btcRegime };
  }

  /* =========================================================================
   * AUDITORIA DE CANDLES & ROTEADOR PARALELO DAS 3 ENGINES (TOP 5)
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
    var isPerpFirst = Boolean(state.alphaRegistry.perpOnlySyms[clean]);
    var spotEntry = { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 };
    var fapiEntry = { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 };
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

  async function auditCoinAcross3Engines(candidate, tfOverride, btcCandlesShared) {
    var sym = candidate.symbol, tf = tfOverride || state.tf || '15m', cacheKey = sym + ':' + tf;
    var cached = top5AuditCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < 22000) {
      return Object.assign({}, cached.data, { ensembleScore: candidate.ensembleScore, curTier: candidate.curTier, inC3: candidate.inC3, isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge });
    }

    var klinePack = await Promise.all([
      fetchKlinesCached(sym, tf, 240), fetchKlinesCached(sym, '1h', 96), fetchKlinesCached(sym, '4h', 72),
      btcCandlesShared && btcCandlesShared.length ? Promise.resolve(btcCandlesShared) : fetchKlinesCached('BTCUSDT', tf, 240)
    ]);
    var candlesTf = klinePack[0], c1h = klinePack[1], c4h = klinePack[2], btcTf = klinePack[3];
    if (!candlesTf || candlesTf.length < 45) {
      return {
        symbol: sym, shortSym: candidate.shortSym, tf: tf, price: candidate.price,
        isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge,
        chosenEngine: ENGINE_CATALOG[candidate.preEngine] || ENGINE_CATALOG.E1_BOX_IGNITION,
        scores: { E1: 60, E2: 55, E3: 50 }, readyToEnter: false, reason: 'Aguardando candles da corretora', candidate: candidate
      };
    }

    var closedIdx = candlesTf.length - 2, closedBar = candlesTf[closedIdx], liveBar = candlesTf[candlesTf.length - 1], curPx = liveBar.close || candidate.price;
    var ema29 = calcEmaSeries(candlesTf.map(function (b) { return b.close; }), 29)[closedIdx] || closedBar.close;
    var distEma29Pct = ema29 > 0 ? Number((((curPx - ema29) / ema29) * 100).toFixed(2)) : 0;
    var atr = calcAtr14(candlesTf, closedIdx) || (curPx * 0.012);
    var atrPct = curPx > 0 ? Number(((atr / curPx) * 100).toFixed(2)) : 1.0;

    var cbSpan = Math.max(1e-12, closedBar.high - closedBar.low);
    var upperWickPct = Number((((closedBar.high - Math.max(closedBar.open, closedBar.close)) / cbSpan) * 100).toFixed(1));
    var lowerWickPct = Number((((Math.min(closedBar.open, closedBar.close) - closedBar.low) / cbSpan) * 100).toFixed(1));
    var cbBuy = Math.max(0, Math.min(closedBar.volume, closedBar.takerBuyVol || closedBar.volume * 0.5)), cbSell = Math.max(1e-9, closedBar.volume - cbBuy);
    var closedTaker = Number((cbBuy / cbSell).toFixed(2));

    var eng = root && root.EncryptosBacktestEngine, opt = null, feats = [], fLive = null, fClosed = null;
    if (eng && typeof eng.runFullOptimization === 'function') {
      try {
        opt = eng.runFullOptimization({
          symbol: sym, tf: tf, mode: 'IGNITION_LONG', candles: candlesTf, btcCandles: btcTf, eassetsSnapshot: candidate.rawCoin,
          config: { leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 12, totalCostPct: ROUNDTRIP_COST }, autoRefinePerCoin: false
        });
        feats = Array.isArray(opt && opt.features) ? opt.features : [];
        fLive = feats.length ? feats[feats.length - 1] : null;
        fClosed = feats.length >= 2 ? feats[feats.length - 2] : fLive;
      } catch (_) {}
    }

    var phaseInfo = { highestPhase: candidate.eb5 > 0 && candidate.eb1h >= 0 ? 'F3' : 'F2' };
    if (root && root.EncryptosPhasesF1F6 && typeof root.EncryptosPhasesF1F6.evaluateCoinPhases === 'function') {
      try { var phRes = root.EncryptosPhasesF1F6.evaluateCoinPhases({ symbol: sym, coinEas: candidate.rawCoin, candles5m: tf === '5m' ? candlesTf : null, candles15m: tf === '15m' ? candlesTf : null, candles1h: c1h, candles4h: c4h }); if (phRes && phRes.highestPhase) phaseInfo = phRes; } catch (_) {}
    }

    var ltbTf = { brokenLtb: false, ltb: null }, ltb1h = { brokenLtb: false, ltb: null };
    if (root && root.EncryptosTrendlinesLtb && typeof root.EncryptosTrendlinesLtb.computeAutoTrendlines === 'function') {
      try {
        var rTf = root.EncryptosTrendlinesLtb.computeAutoTrendlines(candlesTf, tf, { strictBacktest: true });
        if (rTf) ltbTf = { brokenLtb: Boolean(rTf.brokenLtb || (rTf.ltb && rTf.ltb.broken)), ltb: rTf.ltb || null };
        if (c1h.length >= 20) { var r1h = root.EncryptosTrendlinesLtb.computeAutoTrendlines(c1h, '1h', { strictBacktest: true }); if (r1h) ltb1h = { brokenLtb: Boolean(r1h.brokenLtb || (r1h.ltb && r1h.ltb.broken)), ltb: r1h.ltb || null }; }
      } catch (_) {}
    }
    var anyLtbBroken = Boolean(ltbTf.brokenLtb || ltb1h.brokenLtb);

    var plan4h = null;
    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.computePlan4hFromCandles === 'function' && c4h.length >= 24) {
      try { plan4h = root.EncryptosCuradoriaC1C3.computePlan4hFromCandles(sym, c4h); } catch (_) {}
    }

    var baseMaxEmaDist = candidate.isBinanceAlpha ? 4.4 : 3.8;
    var maxAllowedEmaDist = phaseInfo.highestPhase === 'F4' ? (baseMaxEmaDist + 1.0) : baseMaxEmaDist;
    var candleShieldVeto = null;
    if (distEma29Pct > maxAllowedEmaDist) candleShieldVeto = 'Esticada (' + fmtSigned(distEma29Pct, 2, '%') + ' da EMA29)';
    else if (upperWickPct > 42 && liveBar.close <= closedBar.high) candleShieldVeto = 'Pavio de Trap (' + upperWickPct + '% > 42%)';

    var win20 = candlesTf.slice(Math.max(0, closedIdx - 19), closedIdx + 1);
    var low20 = Math.min.apply(null, win20.map(function (b) { return b.low; }));
    var high20 = Math.max.apply(null, win20.map(function (b) { return b.high; }));
    var boxHigh = Number((fClosed && fClosed.decisionBoxHigh) || high20), boxLow = Number((fClosed && fClosed.decisionBoxLow) || low20);
    var coiled = Boolean((fClosed && fClosed.coiledFuel) || (fLive && fLive.coiledFuel) || candidate.maxRng >= 3);
    var releaseNow = Boolean((fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp)) || (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp)) || (coiled && curPx > boxHigh && closedBar.open <= boxHigh * 1.006));
    var hftJump = Math.max(candidate.tpsRatio, Number((fClosed && fClosed.tpsJumpRatio) || 1), Number((fLive && fLive.tpsJumpRatio) || 1));

    var scoreE1 = clamp(Math.round(35 + (coiled ? 20 : 0) + (candidate.maxRng >= 4 ? 12 : (candidate.maxRng === 3 ? 6 : 0)) + (releaseNow ? 20 : 0) + (candidate.oiEff >= 0.8 ? 8 : 4) + (candidate.lsrTr5 <= 0 ? 6 : 0) + (hftJump >= 1.25 ? 8 : 0) - (distEma29Pct > 3.2 ? 12 : 0)), 15, 99);
    var triggerE1 = Boolean(!candleShieldVeto && coiled && (releaseNow || (candidate.stg === 3 && closedBar.close > closedBar.open && closedTaker >= 1.05)) && (hftJump >= 1.18 || candidate.maxTl >= 1));

    var nearEma29 = distEma29Pct >= -1.6 && distEma29Pct <= 2.4;
    var htfBull = candidate.eb1h > 0.5 || candidate.eb4h > 0.8 || Boolean(plan4h && plan4h.aboveEma46);
    var reloadSignal = Boolean((fClosed && fClosed.wyckoffReaccumSweepLps) || (fLive && fLive.wyckoffReaccumSweepLps) || (nearEma29 && closedBar.close > closedBar.open && curPx >= ema29 * 0.998 && (closedTaker >= 1.05 || candidate.oiEff >= 0.4)));
    var scoreE2 = clamp(Math.round(34 + (htfBull ? 18 : 0) + (candidate.cooled || candidate.isReload ? 16 : 0) + (nearEma29 ? 14 : 0) + (plan4h && plan4h.hasHigherLow ? 9 : 0) + (candidate.inC3 ? 8 : 4) + (reloadSignal ? 10 : 0)), 15, 99);
    var triggerE2 = Boolean(!candleShieldVeto && htfBull && (candidate.cooled || candidate.isReload || ['F3', 'F4'].indexOf(phaseInfo.highestPhase) !== -1) && reloadSignal && candidate.rsi5 <= 64);

    var springSweep = Boolean((fClosed && (fClosed.wyckoffSpringBull || fClosed.boxSweepReclaimUp)) || (fLive && (fLive.wyckoffSpringBull || fLive.boxSweepReclaimUp)) || (lowerWickPct >= 26 && closedBar.close > closedBar.open && closedBar.low <= boxLow * 1.002 && curPx > boxLow));
    var scoreE3 = clamp(Math.round(32 + (springSweep ? 26 : 0) + (anyLtbBroken ? 24 : 0) + (candidate.flipped ? 12 : 0) + (candidate.lsrTr5 < -0.3 ? 8 : 0) + (closedTaker >= 1.08 ? 7 : 0)), 15, 99);
    var triggerE3 = Boolean(!candleShieldVeto && (springSweep || (anyLtbBroken && (candidate.eb5 > 0 || candidate.flipped))) && (closedTaker >= 1.05 || candidate.oiEff > 0));

    var candidatesE = [
      { key: 'E1_BOX_IGNITION', score: scoreE1, triggered: triggerE1 },
      { key: 'E2_RELOAD_INCUBATOR', score: scoreE2, triggered: triggerE2 },
      { key: 'E3_SWEEP_LTB', score: scoreE3, triggered: triggerE3 }
    ];
    candidatesE.sort(function (a, b) { return a.triggered !== b.triggered ? (a.triggered ? -1 : 1) : (b.score - a.score); });
    var winner = candidatesE[0], chosenMeta = ENGINE_CATALOG[winner.key];

    var entry = curPx, rawStop = boxLow - atr * 0.20;
    if (winner.key === 'E2_RELOAD_INCUBATOR') rawStop = Math.max(entry * 0.968, Math.min(ema29 - atr * 0.85, (plan4h && plan4h.stopPx && plan4h.stopPx < entry) ? plan4h.stopPx : low20));
    else if (winner.key === 'E3_SWEEP_LTB') { var swLow = Math.min(closedBar.low, liveBar.low) - atr * 0.18; rawStop = swLow < entry ? swLow : (low20 - atr * 0.15); }

    var stopDist = clamp(Math.abs(entry - rawStop), entry * 0.008, entry * (candidate.isBinanceAlpha ? 0.034 : 0.030));
    var stop = Number((entry - stopDist).toPrecision(8));
    var beMoveFrac = Math.max(0.012 + ROUNDTRIP_COST, Math.min(0.024, (atrPct / 100) * 1.15 + ROUNDTRIP_COST));
    var bePx = Number((entry * (1 + beMoveFrac)).toPrecision(8));
    var liq1 = Number((entry + stopDist * 1.70 + entry * ROUNDTRIP_COST).toPrecision(8));
    var target = Number((entry + stopDist * (candidate.isBinanceAlpha ? 5.5 : 4.6)).toPrecision(8));

    var liqSnap = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym], corridorRR = null;
    if (liqSnap && liqSnap.ok && liqSnap.nearestAskWall && liqSnap.nearestAskWall.distPct > 0) {
      var netRoom = Math.max(0, liqSnap.nearestAskWall.distPct - 0.15), effRiskPct = (stopDist / entry) * 100 + 0.15;
      corridorRR = Number((netRoom / Math.max(0.25, effRiskPct)).toFixed(2));
      if (corridorRR < 1.25 && liqSnap.nearestAskWall.usd > 45000) candleShieldVeto = 'Parede ASK (' + corridorRR + 'R < 1.25R)';
    }

    var readyToEnter = Boolean(winner.triggered && !candleShieldVeto);
    var netRR = Number((((target - entry) - entry * ROUNDTRIP_COST) / (stopDist + entry * ROUNDTRIP_COST)).toFixed(2));
    var cap = Number((typeof document !== 'undefined' && document.getElementById('calcCapital') && document.getElementById('calcCapital').value) || 1000);
    var rawQty = (stopDist + entry * ROUNDTRIP_COST) > 0 ? ((cap * 0.005) / (stopDist + entry * ROUNDTRIP_COST)) : 0;
    var qtyFmt = entry >= 100 ? Number(rawQty.toFixed(3)) : (entry >= 1 ? Number(rawQty.toFixed(2)) : Math.round(rawQty));

    var reason = !readyToEnter
      ? (candleShieldVeto ? ('🛡️ Escudo: ' + candleShieldVeto)
        : winner.key === 'E1_BOX_IGNITION' ? ('Armada na Caixa: rompe em $' + fmtPx(boxHigh) + ' c/ fluxo')
        : winner.key === 'E2_RELOAD_INCUBATOR' ? ('Armada em Reload: sobre EMA29 ($' + fmtPx(ema29) + ')')
        : ('Armada p/ Sweep/LTB: base $' + fmtPx(boxLow)))
      : (winner.key === 'E1_BOX_IGNITION' ? ('Rompeu Caixa R' + Math.max(3, candidate.maxRng) + ' c/ OI↑ + HFT ' + hftJump.toFixed(1) + 'x')
        : winner.key === 'E2_RELOAD_INCUBATOR' ? ('Reload EMA29 (' + fmtSigned(distEma29Pct, 2, '%') + ') c/ 1h/4h positivo')
        : (springSweep ? ('Spring / Limpeza de fundo c/ Taker ' + closedTaker + 'x') : 'Rompimento causal de LTB + virada BTC'));

    var auditedObj = {
      symbol: sym, shortSym: candidate.shortSym, tf: tf, price: curPx, chg1d: candidate.chg1d,
      subBotId: candidate.subBotId, curTier: candidate.curTier, inC3: candidate.inC3,
      isBinanceAlpha: candidate.isBinanceAlpha, alphaBadge: candidate.alphaBadge,
      lenses: candidate.lenses, ensembleScore: candidate.ensembleScore, score4P: candidate.score4P,
      phase: phaseInfo.highestPhase || 'F3', ltbBroken: anyLtbBroken, distEma29Pct: distEma29Pct,
      oiEff: candidate.oiEff, lsrTr5: candidate.lsrTr5, tpsRatio: hftJump, closedTaker: closedTaker,
      chosenEngine: chosenMeta, scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      readyToEnter: readyToEnter, shieldVeto: candleShieldVeto, reason: reason,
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

    var keyNow = state.tf + '|' + (state.onlyBinanceAlpha ? 'ALPHA' : 'ALL') + '|' + top5Seed.map(function (x) { return x.symbol; }).join(',');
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
      audited.sort(function (a, b) { return a.readyToEnter !== b.readyToEnter ? (a.readyToEnter ? -1 : 1) : (b.ensembleScore - a.ensembleScore); });

      state.top5Audited = audited; state.lastAuditKey = keyNow; state.lastAuditTs = Date.now();
      if (state.autoPaperExec) audited.forEach(function (it) { if (it.readyToEnter) maybeAutoExecutePaper(it); });
      return audited;
    } finally { state.auditingTop5 = false; renderSuperPanelDom(); }
  }

  function toggleOnlyBinanceAlphaMode() {
    state.onlyBinanceAlpha = !state.onlyBinanceAlpha; savePrefs();
    fbJson('telegram_cloud_config', 'PATCH', { onlyBinanceAlpha: state.onlyBinanceAlpha, updatedAt: Date.now() });
    evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true);
    toast(state.onlyBinanceAlpha ? '🟡 SÓ BINANCE ALPHA ATIVO (Funil + Bot Nuvem travados em Alpha)!' : '🌐 Todas as Altcoins com 4 Pilares Vivos ativas.', state.onlyBinanceAlpha ? 'warn' : 'ok');
  }

  function toggleManualAlphaTag(sym) {
    var clean = normSym(sym); if (!clean) return;
    var map = state.alphaRegistry.manualAlphaMap || {}, curClass = classifyBinanceAlphaCoin(clean, 0, {});
    map[clean] = !curClass.isAlpha; state.alphaRegistry.manualAlphaMap = map; lsSet(LS_ALPHA_MANUAL_KEY, map);
    evaluateSuperFunnel(); top5AuditCache.clear(); refreshTop5DeepAudit(true);
    toast(map[clean] ? ('🟡 ' + clean + ' marcada como Binance Alpha!') : ('Tag Alpha removida de ' + clean), 'warn');
  }

  function dispatchToPaperBot(auditedItem, isManual) {
    if (!auditedItem || !auditedItem.plan) return;
    var p = auditedItem.plan, alphaTag = auditedItem.isBinanceAlpha ? ' · 🟡ALPHA' : '';
    var orderPayload = {
      symbol: auditedItem.symbol, tf: auditedItem.tf, side: 'LONG', entry: p.entry, stop: p.stop,
      liq1: p.liq1, liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)), target: p.target,
      leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 12, qty: p.qty, oiTrend: auditedItem.oiEff,
      isBinanceAlpha: Boolean(auditedItem.isBinanceAlpha),
      strategyName: auditedItem.chosenEngine.shortName + ' (' + auditedItem.subBotId + ' · ' + auditedItem.curTier + alphaTag + ')',
      ts: Date.now()
    };
    lsSet(PENDING_ORDER_KEY, orderPayload);
    if (root && root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.openPaperPosition === 'function') {
      root.EncryptosPaperTelegram.openPaperPosition(orderPayload, { manual: Boolean(isManual), source: auditedItem.chosenEngine.shortName });
    } else if (isManual && root && typeof root.checkPendingExternalOrder === 'function') {
      root.checkPendingExternalOrder(true);
    }
    if (isManual) toast('🚀 ' + auditedItem.symbol + ' (' + auditedItem.chosenEngine.code + alphaTag + ') enviada ao Paper Bot!', 'ok');
  }

  function maybeAutoExecutePaper(auditedItem) {
    if (state.onlyBinanceAlpha && !auditedItem.isBinanceAlpha) return;
    if (Date.now() - (state.autoExecHistory[auditedItem.symbol] || 0) < 45 * 60 * 1000) return;
    state.autoExecHistory[auditedItem.symbol] = Date.now();
    dispatchToPaperBot(auditedItem, false);
  }

  function toggleCoinInC3(sym) {
    var clean = normSym(sym); if (!clean) return;
    var map = lsGet(LS_C3_KEY, {}) || {}, added = !map[clean];
    if (added) map[clean] = { addedAt: Date.now(), note: 'Aprovada no Super Painel' }; else delete map[clean];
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
      '.eq-se-btn.is-alpha{background:rgba(245,158,11,.18);color:#fbbf24;border-color:rgba(245,158,11,.65);font-weight:800}' +
      '.eq-se-alphabadge{padding:1px 5px;border-radius:5px;background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.55);color:#fbbf24;font-size:9px;font-weight:800;white-space:nowrap}' +
      '.eq-se-gchip{padding:4px 8px;border-radius:8px;font-size:10px;font-weight:700;border:1px solid #27272f;background:#0c0c0e;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}' +
      '.eq-se-top10-pill{min-width:176px;background:#070709;border:1px solid #232329;border-radius:12px;padding:8px 10px;cursor:pointer}' +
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
      hdrBtn.innerHTML = '<span>' + (state.onlyBinanceAlpha ? '🟡 Alpha Funil' : '⚡ Super Funil') + '</span>' +
        '<span style="padding:0 5px;border-radius:99px;background:' + (readyCnt > 0 ? 'rgba(0,255,136,.2)' : '#232329') + ';color:' + (readyCnt > 0 ? '#00ff88' : '#a1a1aa') + ';font-size:9.5px;">' + readyCnt + '/5</span>';
    }
    if (!state.open) { host.innerHTML = ''; host.style.display = 'none'; return; }
    host.style.display = 'block';

    var rg = state.btcRegime || { label: 'Sincronizando BTC...', inAnyReset: false, bots: [] };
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
            var isTop5 = idx < 5, eMeta = ENGINE_CATALOG[c.preEngine] || ENGINE_CATALOG.E1_BOX_IGNITION;
            var tierCol = c.curTier === 'C3' ? '#00ff88' : (c.curTier === 'C2' ? '#38bdf8' : '#a1a1aa');
            return '<div data-se-pick-sym="' + esc(c.symbol) + '" class="eq-se-top10-pill" style="' + (isTop5 ? 'border-color:rgba(0,255,136,.38);' : '') + '">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:5px;">' +
                '<div style="display:flex;align-items:center;gap:4px;min-width:0;">' +
                  '<span style="font-size:9.5px;color:' + (isTop5 ? '#00ff88' : '#71717a') + ';font-weight:800;">#' + (idx + 1) + '</span>' +
                  '<strong style="font-size:12px;color:#fff;" class="truncate">' + esc(c.shortSym) + '</strong>' +
                  (c.isBinanceAlpha ? '<span class="eq-se-alphabadge">α</span>' : '') +
                  '<span style="font-size:9px;padding:0 4px;border-radius:4px;border:1px solid ' + tierCol + ';color:' + tierCol + ';font-weight:800;">' + c.curTier + '</span>' +
                '</div>' +
                '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ' + scoreBadgeClass(c.ensembleScore) + '">' + c.ensembleScore + '</span>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:9.5px;color:#8a8a95;margin-top:4px;">' +
                '<span>4P:<strong style="color:#fff;">' + c.score4P + '</strong> · OI ' + fmtSigned(c.oiEff, 1) + '</span>' +
                '<span class="' + (c.eb5 > 0 ? 'sem-good' : 'sem-neutral') + '">BTC ' + fmtSigned(c.eb5, 1) + '</span>' +
              '</div>' +
              '<div style="font-size:9px;color:#a1a1aa;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
                eMeta.icon + ' ' + c.tps1.toFixed(0) + '/s (' + c.tpsRatio + 'x) · LSR ' + fmtSigned(c.lsrTr5, 1) +
              '</div></div>';
          }).join('') + '</div>'
      : '<div style="padding:12px;border-radius:12px;background:#070709;border:1px solid #232329;color:#8a8a95;font-size:11px;">' +
          (state.onlyBinanceAlpha ? 'Nenhuma moeda 🟡 Binance Alpha com OI↑ + TPS↑ + TrendUp ativa neste segundo.' : 'Aguardando moedas com OI↑ + TPS↑ + Força BTC ligarem na raiz...') + '</div>';

    var top5Html = state.auditingTop5 && !state.top5Audited.length
      ? '<div style="padding:16px;border-radius:13px;background:#070709;border:1px solid #232329;color:#d4d4d8;font-size:11px;">⏳ Auditando candles das <strong>Top 5</strong> nas <strong>Engines 1, 2 e 3</strong>...</div>'
      : (!state.top5Audited.length
        ? '<div style="padding:14px;border-radius:13px;background:#070709;border:1px solid #232329;color:#8a8a95;font-size:11px;">Aguardando ignição cinética na raiz para montar o Top 5.</div>'
        : '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(282px,1fr));gap:10px;">' +
            state.top5Audited.map(function (it, idx) {
              var p = it.plan || {}, engM = it.chosenEngine || ENGINE_CATALOG.E1_BOX_IGNITION;
              var stBadge = it.readyToEnter ? '<span class="px-2 py-0.5 rounded-md badge-great text-[9.5px] font-extrabold">🟢 GATILHO ATIVO</span>'
                : (it.shieldVeto ? '<span class="px-2 py-0.5 rounded-md badge-bad text-[9.5px] font-bold">🛡️ VETO</span>' : '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">🟡 ARMADA</span>');
              var lensTags = (it.lenses && it.lenses.length)
                ? it.lenses.slice(0, 3).map(function (l) { return String(l).indexOf('ALPHA') !== -1 ? '<span class="eq-se-alphabadge">' + esc(l) + '</span>' : '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #2a2a33;font-size:9px;color:#d4d4d8;">' + esc(l) + '</span>'; }).join('')
                : '<span style="font-size:9px;color:#71717a;">4 Pilares Cinéticos</span>';

              return '<div class="eq-se-card5' + (it.readyToEnter ? ' is-ready' : '') + '">' +
                '<div>' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
                    '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">' +
                      '<span style="font-size:10px;color:#00ff88;font-weight:800;">TOP ' + (idx + 1) + '</span>' +
                      '<strong style="font-size:14px;color:#fff;">' + esc(it.symbol) + '</strong>' +
                      '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #32323b;font-size:9.5px;color:#fff;font-weight:700;">' + esc(it.subBotId) + ' · ' + esc(it.curTier) + '</span>' +
                    '</div>' + stBadge +
                  '</div>' +
                  '<div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:#a1a1aa;margin-top:4px;">' +
                    '<span>Preço <strong style="color:#fff;">$' + fmtPx(it.price) + '</strong> <span class="' + (it.chg1d >= 0 ? 'sem-good' : 'sem-bad') + '">(' + fmtSigned(it.chg1d, 1, '%') + ')</span></span>' +
                    '<span>4P <strong style="color:#fff;">' + it.score4P + '</strong> · Super <strong class="sem-great">' + it.ensembleScore + '</strong></span>' +
                  '</div>' +
                  '<div style="margin-top:7px;padding:7px 9px;border-radius:10px;background:#0c0c10;border:1px solid #23232b;">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;">' +
                      '<strong style="color:#00ff88;">' + engM.icon + ' ' + esc(engM.shortName) + '</strong>' +
                      '<span style="font-size:9.5px;color:#8a8a95;">' + esc(it.phase || 'F3') + (it.ltbBroken ? ' · ↑LTB' : '') + '</span>' +
                    '</div>' +
                    '<div style="font-size:9.8px;color:#d4d4d8;margin-top:3px;line-height:1.35;">' + esc(it.reason || '') + '</div>' +
                    '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-top:6px;font-size:9px;color:#8a8a95;">' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🔥 E1</span><strong style="color:#fff;">' + (it.scores ? it.scores.E1 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E1 : 0) + '%;background:' + (engM.id === 'E1_BOX_IGNITION' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🔄 E2</span><strong style="color:#fff;">' + (it.scores ? it.scores.E2 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E2 : 0) + '%;background:' + (engM.id === 'E2_RELOAD_INCUBATOR' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                      '<div><div style="display:flex;justify-content:space-between;"><span>🧲 E3</span><strong style="color:#fff;">' + (it.scores ? it.scores.E3 : '--') + '</strong></div><div class="eq-se-ebar"><div style="height:100%;width:' + (it.scores ? it.scores.E3 : 0) + '%;background:' + (engM.id === 'E3_SWEEP_LTB' ? '#00ff88' : '#52525b') + ';"></div></div></div>' +
                    '</div>' +
                  '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">' + lensTags + '</div>' +
                  '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:4px 8px;margin-top:7px;padding:7px 9px;border-radius:10px;background:#0a0a0d;border:1px solid #1f1f26;font-size:10px;color:#a1a1aa;">' +
                    '<div>Ent: <strong style="color:#fff;">$' + fmtPx(p.entry) + '</strong></div>' +
                    '<div>Stop: <strong class="sem-bad">$' + fmtPx(p.stop) + '</strong> <span style="font-size:9px;">(-' + (p.stopPct || '--') + '%)</span></div>' +
                    '<div>0x0 ATR: <strong class="sem-good">$' + fmtPx(p.bePx) + '</strong></div>' +
                    '<div>Surf: <strong class="sem-great">$' + fmtPx(p.target) + '</strong> <span style="font-size:9px;">(' + (p.netRR || '--') + 'R)</span></div>' +
                    '<div>OI / Taker: <strong style="color:#e4e4e7;">' + fmtSigned(it.oiEff, 1) + ' / ' + (it.closedTaker || '--') + 'x</strong></div>' +
                    '<div>ΔEMA29: <strong class="' + (Math.abs(it.distEma29Pct || 0) <= 2.5 ? 'sem-good' : 'sem-warn') + '">' + fmtSigned(it.distEma29Pct || 0, 1, '%') + '</strong></div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;padding-top:6px;border-top:1px solid #1c1c22;">' +
                  '<div style="display:flex;gap:5px;">' +
                    '<button type="button" data-se-exec="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.readyToEnter ? 'is-green' : '') + '" style="height:26px;font-size:10px;">🚀 Paper Bot</button>' +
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
      '<div class="eq-se-shell space-y-3 mb-3.5" style="' + (state.onlyBinanceAlpha ? 'border-color:rgba(245,158,11,.45);' : '') + '">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13.5px;color:#fff;">⚡ SUPER PAINEL ENSEMBLE — 4 PILARES CINÉTICOS + C1–C3 + FORÇA BTC</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (rg.inAnyReset ? 'badge-bad' : 'badge-great') + '">' + esc(rg.label) + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Funil: <strong style="color:#fff;">' + state.universeCount + ' moedas</strong> ➔ <strong style="color:#38bdf8;">' + state.kineticPassCount + ' c/ Fluxo Vivo</strong> ➔ <strong style="color:#fff;">Top 10</strong> ➔ <strong class="sem-great">Top 5 nas 3 Engines (' + readyCnt + ' prontas)</strong>' +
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
            '<strong style="color:#e4e4e7;">1️⃣ TOP 10 IGNIÇÃO NA RAIZ (TrendUp + OI↑ + TPS/Level↑ + Força BTC)</strong>' +
            '<span style="color:#71717a;font-size:9.5px;">Alpha: ' + esc(state.alphaRegistry.source) + '</span>' +
          '</div>' + top10Html +
        '</div>' +
        '<div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;font-size:10.5px;">' +
            '<strong style="color:#00ff88;">2️⃣ TOP 5 POTENCIAL MÁXIMO ➔ ROTEADOR (🔥 E1 Caixa | 🔄 E2 Reload | 🧲 E3 Sweep/LTB)</strong>' +
            '<span style="color:#8a8a95;font-size:9.5px;">Custos 0,15% descontados · Vela Atual + Última Fechada</span>' +
          '</div>' + top5Html +
        '</div></div>';

    var bAlpha = document.getElementById('eq-se-btn-onlyalpha'); if (bAlpha) bAlpha.onclick = toggleOnlyBinanceAlphaMode;
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-tf]'), function (b) { b.onclick = function () { state.tf = b.getAttribute('data-se-tf'); savePrefs(); top5AuditCache.clear(); refreshTop5DeepAudit(true); }; });
    var bAuto = document.getElementById('eq-se-btn-autoexec'); if (bAuto) bAuto.onclick = function () { state.autoPaperExec = !state.autoPaperExec; savePrefs(); renderSuperPanelDom(); toast(state.autoPaperExec ? '🤖 Auto-Paper LIGADO!' : '🤖 Auto-Paper desligado.', 'ok'); };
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
    VERSION: VERSION, ENGINE_CATALOG: ENGINE_CATALOG, SUBBOT_META: SUBBOT_META,
    ensureBinanceAlphaRegistryLoaded: ensureBinanceAlphaRegistryLoaded, classifyBinanceAlphaCoin: classifyBinanceAlphaCoin,
    toggleOnlyBinanceAlphaMode: toggleOnlyBinanceAlphaMode, toggleManualAlphaTag: toggleManualAlphaTag,
    collectUnified500Map: collectUnified500Map, resolveActiveBtcRegime: resolveActiveBtcRegime,
    evaluateSuperFunnel: evaluateSuperFunnel, auditCoinAcross3Engines: auditCoinAcross3Engines,
    refreshTop5DeepAudit: refreshTop5DeepAudit, toggleCoinInC3: toggleCoinInC3, getState: function () { return state; }
  };
});
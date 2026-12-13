/**
 * ENCRYPTOS QUANT v5 — SUPER PAINEL UNIFICADO & ROTEADOR ENSEMBLE 3-ENGINES
 * Arquivo Oficial: js/ui/super-ensemble-panel.js (v1.0.0)
 * Global / Node:   window.EncryptosSuperEnsemble
 * Padrão UMD / IIFE Zero-Build • Safari iOS Safe • Stealth Carbono + Semântica 5 Níveis
 *
 * Arquitetura de Complementaridade Real (Fim do Over-Filtering):
 *  1. Unifica em um único Super Cockpit no index.html:
 *     - Os 4/6 Pilares Principais (OI↑, LSR↓, HFT TPS, EXP / EXP_BTC);
 *     - A Curadoria C1 / C2 / C3 + Fila "Precisa do seu GO" + Idade do Contrato + EMA 46 (4h);
 *     - As Lentes de Força BTC (Viraram/Acordando, Incubadora, Reload Correção, Alpha, Baleias);
 *     - O Escudo Único de Segurança (Regime Mestre BTC + Matriz G1 a G8 + Vetos Anti-Trap).
 *  2. Funil em Tempo Real:
 *     [500+ Moedas Nuvem/WS] -> [Escudo G1-G8 & Anti-Esticada] -> [Top 10 Super Confluência]
 *     -> [Top 5 Potencial Máximo] -> [Auditoria Multi-TF & Eleição Automática Engine 1, 2 ou 3]:
 *        • ENGINE 1 (🔥 Estouro Caixa R4/R5 Minuto Zero): largada imediata de compressão;
 *        • ENGINE 2 (🔄 Reload / Incubadora EMA29 & 4H): 2ª onda em tendência c/ Higher Low;
 *        • ENGINE 3 (🧲 Sniper Sweep / Rompimento LTB): limpeza Spring ou quebra causal de LTB.
 *  3. Compatível também com Node.js 20 VM (cloud-worker/telegram-top3-notifier.js) para manter
 *     o Terminal e o Robô 24/7 operando com a mesmíssima inteligência Ensemble.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosSuperEnsemble = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosSuperEnsemble = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-super-ensemble-style-v1';
  var HOST_ID = 'eq-super-ensemble-host';

  var LS_PREFS_KEY = 'eq5_super_ensemble_prefs_v1';
  var LS_C3_KEY = 'eq5_curadoria_c3_list_v1';
  var LS_ONBOARD_KEY = 'eq5_binance_onboard_dates_v1';
  var LS_PREV_EB5_KEY = 'eq5_super_prev_eb5_v1';
  var LS_CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var LS_CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  var NO_SURF_SYMBOLS = {
    BTCUSDT: 1, ETHUSDT: 1, XAUTUSDT: 1, PAXGUSDT: 1, USDCUSDT: 1,
    FDUSDUSDT: 1, BUSDUSDT: 1, TUSDUSDT: 1, USDPUSDT: 1, DAIUSDT: 1,
    EURUSDT: 1, BTCDOMUSDT: 1, DEFIUSDT: 1, ALLUSDT: 1
  };

  var ENGINE_CATALOG = {
    E1_BOX_IGNITION: {
      id: 'E1_BOX_IGNITION',
      code: 'ENGINE 1',
      icon: '🔥',
      shortName: 'E1 · Estouro Caixa R4/R5',
      title: 'Engine 1 — Estouro de Caixa R4/R5 + Virada (Minuto Zero)',
      desc: 'Captura a 1ª vela de saída da compressão R3–R5 com OI↑ + LSR↓ + salto TPS pela mediana.'
    },
    E2_RELOAD_INCUBATOR: {
      id: 'E2_RELOAD_INCUBATOR',
      code: 'ENGINE 2',
      icon: '🔄',
      shortName: 'E2 · Reload / Incubadora',
      title: 'Engine 2 — Reload EMA 29 / EMA 46 (4H) + Sessão Esfriou',
      desc: 'Captura a 2ª onda em moeda líder vs BTC (1h/4h+) que descansou nas médias com Higher Low.'
    },
    E3_SWEEP_LTB: {
      id: 'E3_SWEEP_LTB',
      code: 'ENGINE 3',
      icon: '🧲',
      shortName: 'E3 · Sniper Sweep / LTB',
      title: 'Engine 3 — Sniper Sweep (Spring) & Rompimento Causal de LTB',
      desc: 'Captura agulhada de limpeza abaixo da base (Spring) ou rompimento confirmado de LTB.'
    }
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
    unifiedCleanMode: true,   // Recolhe gavetas redundantes M3/M4/M5 deixando botões 1-toque
    tf: '15m',                // '5m' | '15m' | '1h'
    autoPaperExec: false,     // Disparo automático opcional no Paper Bot Local ao bater Gatilho Verde
    enabledBots: { G1: true, G2: true, G3: true, G4: true, G5: true, G6: true, G7: true, G8: true },
    prevEb5Map: {},
    flippedTsMap: {},
    universeCount: 0,
    shieldVetoCount: 0,
    btcRegime: null,
    liq24x7: null,
    brain16d: null,
    top10: [],
    top5Audited: [],
    selectedTopSym: '',
    auditingTop5: false,
    lastAuditKey: '',
    lastAuditTs: 0,
    autoExecHistory: {}
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE • NODE VM SAFE • ZERO ALERT)
   * ========================================================================= */
  function lsGet(key, fb) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return fb;
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function lsSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    if (!/(USDT|USDC|BUSD|FDUSD)$/.test(s)) s += 'USDT';
    return s;
  }

  function shortSym(sym) {
    return String(sym || '').replace(/USDT$/, '');
  }

  function num(v, fb) {
    var fallback = fb === undefined ? 0 : fb;
    if (v === null || v === undefined || v === '') return fallback;
    if (Array.isArray(v)) {
      if (!v.length) return fallback;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : fallback;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : fallback;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 10000) return n.toFixed(1);
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, d, suf) {
    var dec = d === undefined ? 1 : d;
    var suffix = suf === undefined ? '' : suf;
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(dec) + suffix;
  }

  function fmtUsdCompact(v) {
    var n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n.toFixed(0);
  }

  function scoreBadgeClass(sc) {
    var n = Number(sc) || 0;
    if (n >= 76) return 'badge-great';
    if (n >= 64) return 'badge-good';
    if (n >= 52) return 'badge-neutral';
    if (n >= 40) return 'badge-warn';
    return 'badge-bad';
  }

  function loadPrefs() {
    var p = lsGet(LS_PREFS_KEY, null);
    if (p && typeof p === 'object') {
      if (typeof p.open === 'boolean') state.open = p.open;
      if (typeof p.unifiedCleanMode === 'boolean') state.unifiedCleanMode = p.unifiedCleanMode;
      if (p.tf && ['5m', '15m', '1h'].indexOf(p.tf) !== -1) state.tf = p.tf;
      if (typeof p.autoPaperExec === 'boolean') state.autoPaperExec = p.autoPaperExec;
      if (p.enabledBots && typeof p.enabledBots === 'object') {
        state.enabledBots = Object.assign({}, state.enabledBots, p.enabledBots);
      }
    }
    var prevEb = lsGet(LS_PREV_EB5_KEY, null);
    if (prevEb && typeof prevEb === 'object') state.prevEb5Map = prevEb;
  }

  function savePrefs() {
    lsSet(LS_PREFS_KEY, {
      open: state.open,
      unifiedCleanMode: state.unifiedCleanMode,
      tf: state.tf,
      autoPaperExec: state.autoPaperExec,
      enabledBots: state.enabledBots
    });
  }

  function toast(msg, tone) {
    if (root && typeof root.showToast === 'function') {
      try { root.showToast(msg, tone === 'err' ? 'error' : (tone === 'warn' ? 'warning' : 'success')); return; } catch (_) {}
    }
    if (typeof document === 'undefined' || !document.body) return;
    var el = document.getElementById('eq-se-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-se-toast';
      el.style.cssText = 'position:fixed;top:64px;right:14px;z-index:99999;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.85);pointer-events:none;transition:opacity .2s;max-width:90vw;';
      document.body.appendChild(el);
    }
    el.style.color = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.style.borderColor = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el.__t);
    el.__t = setTimeout(function () { el.style.opacity = '0'; }, 3000);
  }

  function calcEmaSeries(arr, period) {
    var n = Array.isArray(arr) ? arr.length : 0;
    var out = new Array(n).fill(0);
    if (!n) return out;
    var k = 2 / (period + 1);
    var prev = Number(arr[0]) || 0;
    out[0] = prev;
    for (var i = 1; i < n; i++) {
      var v = Number(arr[i]);
      prev = Number.isFinite(v) ? (v * k + prev * (1 - k)) : prev;
      out[i] = prev;
    }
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

  /* =========================================================================
   * 2. DESCOMPACTAÇÃO UNIFICADA 500+ MOEDAS + SINCRONIA FIREBASE LEVE
   * ========================================================================= */
  function getFbConn() {
    var cfg = (root && root.EncryptosCloudSync && root.EncryptosCloudSync.getConfig && root.EncryptosCloudSync.getConfig()) || lsGet(LS_CLOUD_CFG_KEY, {}) || {};
    var url = String(cfg.dbUrl || cfg.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) url = DEFAULT_FB_URL;
    var sec = String(cfg.authSecret || cfg.secret || cfg.auth || '').trim();
    return { url: url, sec: sec, enabled: cfg.enabled !== false };
  }

  async function fbJson(pathName, method, body) {
    if (typeof fetch !== 'function') return null;
    var conn = getFbConn();
    if (!conn.enabled) return null;
    var authQ = conn.sec ? ('?auth=' + encodeURIComponent(conn.sec)) : '';
    var clean = String(pathName || '').replace(/^\/+/, '');
    try {
      var opts = { method: method || 'GET', cache: 'no-store', headers: { Accept: 'application/json' } };
      if (body !== undefined && body !== null && opts.method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      var r = await fetch(conn.url + '/encryptos_v5/' + clean + '.json' + authQ, opts);
      return r.ok ? await r.json() : null;
    } catch (_) {
      return null;
    }
  }

  function collectUnified500Map(explicitBatch) {
    var batch = explicitBatch ||
      (root && root.__ENCRYPTOS_CLOUD_LATEST__) ||
      (root && root.EncryptosCloudSync && root.EncryptosCloudSync.getLatestBatch && root.EncryptosCloudSync.getLatestBatch()) ||
      lsGet(LS_CLOUD_LATEST_KEY, null) ||
      {};

    var out = {};
    var curated = (batch && (batch.coins || batch.data)) || {};
    Object.keys(curated).forEach(function (k) {
      var sym = normSym(k);
      if (sym && sym.length >= 5 && curated[k] && typeof curated[k] === 'object' && !Array.isArray(curated[k])) {
        out[sym] = Object.assign({}, curated[k]);
      }
    });

    // Descompacta matrix500 (todas as 520+ moedas da nuvem)
    var mat = batch && batch.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
      var idx = {};
      for (var i = 0; i < mat.cols.length; i++) idx[mat.cols[i]] = i;
      var g = function (arr, col, fb) {
        var p = idx[col];
        return (p !== undefined && p < arr.length && Number.isFinite(Number(arr[p]))) ? Number(arr[p]) : fb;
      };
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
        var row = mat.rows[rawK];
        if (!Array.isArray(row) || !row.length) return;
        var sym = normSym(rawK);
        var px = g(row, 'p', 0);
        if (!sym || px <= 0) return;
        if (!out[sym]) out[sym] = {};
        var target = out[sym];
        Object.keys(colMap).forEach(function (mc) {
          var dest = colMap[mc];
          if (target[dest] === undefined) target[dest] = g(row, mc, dest === 'lsr:5m' ? 1.45 : 0);
        });
        if (!target.__session) {
          target.__session = {
            hEb: g(row, 'hEb', 0), pkEb: g(row, 'pkEb', 0), hOi: g(row, 'hOi', 0),
            hRng: g(row, 'hRng', 0), hHft: g(row, 'hHft', 0), cooled: Boolean(g(row, 'cool', 0))
          };
        }
      });
    }

    // Mescla também snapshot local colado no index.html (rawSymbolsMap), se existir
    if (root && root.state && root.state.rawSymbolsMap && typeof root.state.rawSymbolsMap === 'object') {
      Object.keys(root.state.rawSymbolsMap).forEach(function (k) {
        var sym = normSym(k);
        if (sym && !out[sym] && root.state.rawSymbolsMap[k]) {
          out[sym] = Object.assign({}, root.state.rawSymbolsMap[k]);
        }
      });
    }

    return out;
  }

  /* =========================================================================
   * 3. ESCUDO DE SEGURANÇA (REGIME BTC + G1 A G8 + ANTI-TRAP)
   * ========================================================================= */
  function resolveActiveBtcRegime(coinsMap) {
    var m3 = root && root.EncryptosBtcRegimeBots;
    var snap = m3 && typeof m3.getSnapshot === 'function' ? m3.getSnapshot() : null;
    if (snap && snap.regime) {
      var rg = snap.regime;
      if (!Array.isArray(rg.bots) && typeof m3.evaluateSubBots === 'function') {
        rg.bots = m3.evaluateSubBots(rg);
      }
      state.btcRegime = rg;
      return rg;
    }

    var btc = (coinsMap && coinsMap.BTCUSDT) || {};
    var rsi5 = num(btc['rsi:5m'], 52);
    var rsi15 = num(btc['rsi:15m'], rsi5);
    var e5 = num(btc['exp:5m'], 0);
    var e1h = num(btc['exp:1h'], e5);
    var inReset = rsi5 <= 35 || rsi15 <= 35 || e5 <= -3.5;
    var resetConfirmed = (rsi5 <= 33 && rsi15 <= 35) || e5 <= -5.0;
    var fell1h = e1h < -1.2;

    var bots = SUBBOT_META.map(function (b) {
      var allowed = true;
      if (b.id === 'G1' || b.id === 'G2' || b.id === 'G3') allowed = !inReset;
      else if (b.id === 'G4') allowed = !resetConfirmed && e5 > -2.8;
      else if (b.id === 'G5' || b.id === 'G6') allowed = true;
      else if (b.id === 'G7') allowed = !fell1h && !inReset;
      else if (b.id === 'G8') allowed = !resetConfirmed;
      return { id: b.id, allowed: allowed };
    });

    var fallbackReg = {
      code: resetConfirmed ? 'RESET_CONFIRMED' : (inReset ? 'RESET_ENTERING' : (e5 >= 2 ? 'BULL_FLOW' : 'LATERAL')),
      label: resetConfirmed ? 'BTC EM RESET CONFIRMADO' : (inReset ? 'BTC ENTRANDO EM RESET' : (e5 >= 2 ? 'BTC Favorável (Fluxo Alta)' : 'BTC Lateral / Normal')),
      inAnyReset: inReset,
      resetConfirmed: resetConfirmed,
      rsi15m: rsi15,
      bots: bots
    };
    state.btcRegime = fallbackReg;
    return fallbackReg;
  }

  function assignNaturalSubBot(metrics, btcRegime) {
    if (btcRegime && btcRegime.inAnyReset && metrics.eb5 > 1.5 && metrics.eb1h >= 0) return 'G5';
    if (metrics.flipped || metrics.ltbHint) return 'G8';
    if (metrics.stg === 3 && metrics.eb1h > 1.2 && metrics.eb5 > 1.5) return 'G7';
    if (metrics.maxRng >= 4 && (metrics.rsi5 <= 56 || metrics.cooled)) return 'G6';
    if (metrics.isReload && metrics.inC2OrC3) return 'G4';
    if (metrics.isReload || Math.abs(metrics.exp5) <= 2.2) return 'G2';
    return 'G1';
  }

  function isSubBotPermitted(subBotId, btcRegime, enabledBotsMap) {
    if (enabledBotsMap && enabledBotsMap[subBotId] === false) {
      return { ok: false, reason: 'Sub-Bot ' + subBotId + ' desligado manualmente' };
    }
    if (btcRegime && Array.isArray(btcRegime.bots)) {
      for (var i = 0; i < btcRegime.bots.length; i++) {
        if (btcRegime.bots[i].id === subBotId && btcRegime.bots[i].allowed === false) {
          return { ok: false, reason: 'Escudo BTC (' + btcRegime.label + ') travou ' + subBotId };
        }
      }
    }
    return { ok: true, reason: 'OK' };
  }

  /* =========================================================================
   * 4. SUPER ANÁLISE: FUSÃO 4 PILARES + CURADORIA C1-C3 + LENTES FORÇA BTC
   *    (Filtra 500+ -> Top 10 Confluência -> Top 5 Potencial Máximo)
   * ========================================================================= */
  function evaluateSuperFunnel(explicitCoinsMap, customOpts) {
    var coinsMap = explicitCoinsMap || collectUnified500Map();
    var opts = customOpts || {};
    var enabledBots = opts.enabledBots || state.enabledBots;
    var btcRegime = resolveActiveBtcRegime(coinsMap);
    var btcObj = coinsMap.BTCUSDT || {};

    // Lê Curadoria C3 + Idade dos Contratos + Lentes salvas
    var c3Map = lsGet(LS_C3_KEY, {}) || {};
    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.getC3Symbols === 'function') {
      try {
        root.EncryptosCuradoriaC1C3.getC3Symbols().forEach(function (s) { c3Map[s] = c3Map[s] || { addedAt: Date.now() }; });
      } catch (_) {}
    }
    var onboardPkg = lsGet(LS_ONBOARD_KEY, null);
    var onboardMap = (onboardPkg && onboardPkg.map) || {};

    var now = Date.now();
    var nextPrevEb = {};
    var approvedPool = [];
    var vetoCount = 0;
    var totalAlts = 0;

    Object.keys(coinsMap).forEach(function (rawSym) {
      var sym = normSym(rawSym);
      if (!sym || NO_SURF_SYMBOLS[sym]) return;
      var c = coinsMap[rawSym];
      if (!c || typeof c !== 'object') return;
      var price = num(c['price:1m'] != null ? c['price:1m'] : c.price, 0);
      if (price <= 0) return;
      totalAlts++;

      var chg1d = num(c['price_change:1D'] != null ? c['price_change:1D'] : c.price_change_24h, 0);
      var oiUsd = num(c['oi:5m'] != null ? c['oi:5m'] : c.oi, 0);
      var oiTr5Raw = num(c['oi_trend:5m'] != null ? c['oi_trend:5m'] : c.oi_trend, null);
      var oiTr4h = num(c['oi_trend:4h'], 0);
      var oiEff = (oiTr5Raw !== null && oiTr5Raw !== 0) ? oiTr5Raw : Number((oiTr4h * 0.22).toFixed(2));

      var lsr5 = num(c['lsr:5m'] != null ? c['lsr:5m'] : c.lsr, 1.40);
      var lsrTr5 = num(c['lsr_trend:5m'] != null ? c['lsr_trend:5m'] : c.lsr_trend, 0);
      var lsrTr4h = num(c['lsr_trend:4h'], 0);

      var tps1 = num(c['trades_second:1m'] != null ? c['trades_second:1m'] : c.trades_second, 0);
      var tpsBase = Math.max(0.35, num(c['trades_second:30m'], 0) || num(c['trades_second:5m'], 0) || tps1 || 1);
      var tpsRatio = Number((c.__tpsRatio ? num(c.__tpsRatio, tps1 / tpsBase) : (tps1 / tpsBase)).toFixed(2));
      var maxTl = Math.max(num(c['trades_level:1m'], 0), num(c['trades_level:5m'], 0));

      var exp1 = num(c['exp:1m'], 0);
      var exp5 = num(c['exp:5m'] != null ? c['exp:5m'] : c.exp, exp1);
      var exp15 = num(c['exp:15m'], exp5);
      var exp1h = num(c['exp:1h'], exp15);
      var exp4h = num(c['exp:4h'], exp1h);

      var eb5 = num(c['exp_btc:5m'], null);
      if (eb5 === null || eb5 === 0) {
        var btcE5 = num(btcObj['exp:5m'], 0);
        eb5 = (exp5 !== 0 || btcE5 !== 0) ? Number((exp5 - btcE5).toFixed(2)) : 0;
      }
      var eb15 = num(c['exp_btc:15m'], eb5);
      var eb1h = num(c['exp_btc:1h'], eb15);
      var eb4h = num(c['exp_btc:4h'], eb1h);

      var rsi5 = Math.round(num(c['rsi:5m'] != null ? c['rsi:5m'] : c.rsi, 50));
      var rsi15 = Math.round(num(c['rsi:15m'], rsi5));
      var maxRng = Math.max(
        num(c['range_level:5m'], 0), num(c['range_level:15m'], 0),
        num(c['range_level:1h'], 0), num(c['range_level:4h'], 0)
      );

      var sess = (c.__session && typeof c.__session === 'object') ? c.__session : {};
      var stg = num(c.__stage, 0);

      // Detector "Viraram" (exp_btc:5m cruzou <= 0 -> > 0 nos últimos 15 min)
      var prevEb = state.prevEb5Map[sym];
      nextPrevEb[sym] = eb5;
      if (prevEb !== undefined && prevEb <= 0 && eb5 > 0.15) {
        state.flippedTsMap[sym] = now;
      }
      var flipped = Boolean(state.flippedTsMap[sym] && (now - state.flippedTsMap[sym] < 15 * 60 * 1000) && eb5 > 0);

      // 1) CÁLCULO DOS 4 PILARES PRINCIPAIS (0–100)
      var p1 = Math.min(25, (oiEff > 0.3 ? 16 : (oiEff > 0 ? 10 : 2)) + (oiEff > 2.0 ? 6 : 0) + (oiTr4h > 2.0 ? 3 : 0));
      var p2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : (lsrTr5 <= 0 ? 10 : 2)) + (lsrTr5 < -2.2 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
      var p3 = Math.min(25, (maxTl >= 2 ? 11 : (maxTl >= 1 ? 6 : 0)) + (tpsRatio >= 1.7 ? 10 : (tpsRatio >= 1.28 ? 6 : 1)) + (maxRng >= 4 ? 4 : (maxRng === 3 ? 2 : 0)));
      var p4 = Math.min(25, (exp5 > 0 || exp1 > 0.4 ? 8 : 0) + (eb5 > 0 ? 10 : 0) + (eb1h > 0 ? 7 : 0));
      var score4P = Math.round(p1 + p2 + p3 + p4);

      // 2) COMPLEMENTO CURADORIA C1 / C2 / C3 + FILA GO + IDADE CONTRATO
      var inC3 = Boolean(c3Map[sym]);
      var inC2 = inC3 || (oiUsd >= 1.5e6 && oiUsd <= 38e6) || (oiUsd === 0 && oiTr4h >= 3.5);
      var curTier = inC3 ? 'C3' : (inC2 ? 'C2' : 'C1');

      var oiSeries = Array.isArray(c['oi:5m']) ? c['oi:5m'] : [];
      var oiJumpPct = 0;
      if (oiSeries.length >= 3) {
        var oOld = num(oiSeries[oiSeries.length - 3], 0);
        var oNew = num(oiSeries[oiSeries.length - 1], 0);
        if (oOld > 0) oiJumpPct = Number((((oNew - oOld) / oOld) * 100).toFixed(1));
      }
      var isGoQueue = !inC3 && (oiJumpPct >= 6.0 || (oiEff >= 4.5 && lsrTr5 < -0.8 && maxRng >= 3));
      var onboardTs = Number(onboardMap[sym] || 0);
      var ageDays = onboardTs > 0 ? Math.floor((now - onboardTs) / 86400000) : null;
      var isFreshListing = ageDays !== null && ageDays <= 180;

      var curadoriaBonus = (inC3 ? 16 : (inC2 ? 8 : 2)) + (isGoQueue ? 8 : 0) + (isFreshListing ? 3 : 0);

      // 3) COMPLEMENTO LENTES DE FORÇA BTC (CONFLUÊNCIA POR SOMA)
      var cooled = Boolean(sess.cooled || ((num(sess.hEb, 0) >= 2 || num(sess.pkEb, 0) >= 2.6) && (eb1h > 0 || eb4h > 0) && rsi5 >= 36 && rsi5 <= 58));
      var isReload = (eb1h > 0.9 && eb4h > 1.0 && eb5 >= -1.8 && eb5 <= 2.4 && rsi5 >= 38 && rsi5 <= 60);
      var isAlpha = (eb5 > 1.2 && eb15 > 1.0 && eb1h > 1.2);
      var isBigMoney = (oiEff >= 2.2 && lsrTr5 <= -0.4 && (tpsRatio >= 1.25 || tps1 >= 12));
      var ltbHint = (eb1h > 0 && flipped && maxRng >= 3);

      var lenses = [];
      var lensBonus = 0;
      if (flipped) { lenses.push('⏰ Viraram'); lensBonus += 11; }
      if (cooled) { lenses.push('🌱 Incubadora'); lensBonus += 10; }
      if (isReload) { lenses.push('〰 Reload'); lensBonus += 9; }
      if (isAlpha) { lenses.push('✦ Alpha'); lensBonus += 8; }
      if (isBigMoney) { lenses.push('🐋 Baleias'); lensBonus += 7; }
      if (maxRng >= 4) { lenses.push('📦 R' + maxRng); lensBonus += 8; }

      // Pré-roteamento instantâneo da Engine especialista mais provável (confirmado nos candles p/ Top 5)
      var preEngine = 'E1_BOX_IGNITION';
      if (maxRng >= 3 && (stg === 3 || (oiEff > 0.3 && lsrTr5 <= 0 && tpsRatio >= 1.22))) {
        preEngine = 'E1_BOX_IGNITION';
      } else if (cooled || isReload) {
        preEngine = 'E2_RELOAD_INCUBATOR';
      } else if (flipped || (rsi5 <= 46 && lsrTr5 < -0.5)) {
        preEngine = 'E3_SWEEP_LTB';
      }

      // 4) ESCUDO DE SEGURANÇA (G1–G8 + ANTI-ESTICADA + FUNDING + LIQUIDEZ)
      var subBotId = assignNaturalSubBot({
        eb5: eb5, eb1h: eb1h, flipped: flipped, ltbHint: ltbHint,
        stg: stg, maxRng: maxRng, rsi5: rsi5, cooled: cooled,
        isReload: isReload, inC2OrC3: (inC3 || inC2), exp5: exp5
      }, btcRegime);

      var botPerm = isSubBotPermitted(subBotId, btcRegime, enabledBots);
      var liqCoin = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym];
      var funding = liqCoin && Number.isFinite(liqCoin.fundingRate)
        ? liqCoin.fundingRate
        : num((root && root.state && root.state.fundingMap && root.state.fundingMap[sym]) || c.funding_rate, 0);

      var shieldVeto = null;
      if (!botPerm.ok) {
        shieldVeto = botPerm.reason;
      } else if (stg === 4 || rsi5 > 70 || rsi15 > 72 || exp5 >= 9.2 || (chg1d >= 25 && rsi5 > 60)) {
        shieldVeto = 'Esticada / Topo (RSI ' + rsi5 + ')';
      } else if (funding >= 0.00045) {
        shieldVeto = 'Funding Comprado Extremo (' + (funding * 100).toFixed(3) + '%)';
      } else if (eb5 <= -1.8 && eb1h <= 0) {
        shieldVeto = 'Fraca vs BTC (EXP_BTC < 0)';
      }

      if (shieldVeto) {
        vetoCount++;
        return;
      }

      // Nota Final de Super Confluência (0–99) + Índice de Potencial p/ promover ao Top 5
      var rawEnsemble = (score4P * 0.56) + curadoriaBonus + Math.min(25, lensBonus) + (stg === 3 ? 10 : (stg === 2 ? 7 : (stg === 1 ? 5 : 0)));
      var ensembleScore = Math.round(clamp(rawEnsemble, 18, 99));

      var asymmetryPotential = ensembleScore +
        (inC3 ? 9 : 0) +
        (isGoQueue ? 6 : 0) +
        (stg === 3 ? 9 : 0) +
        (flipped ? 7 : 0) +
        (maxRng >= 4 ? 6 : 0) -
        (rsi5 > 64 ? 8 : 0);

      approvedPool.push({
        symbol: sym,
        shortSym: shortSym(sym),
        price: price,
        chg1d: Number(chg1d.toFixed(1)),
        oiUsd: oiUsd,
        oiEff: Number(oiEff.toFixed(2)),
        oiJumpPct: oiJumpPct,
        lsr5: Number(lsr5.toFixed(2)),
        lsrTr5: Number(lsrTr5.toFixed(2)),
        tps1: Number(tps1.toFixed(1)),
        tpsRatio: tpsRatio,
        exp5: Number(exp5.toFixed(1)),
        eb5: Number(eb5.toFixed(1)),
        eb1h: Number(eb1h.toFixed(1)),
        eb4h: Number(eb4h.toFixed(1)),
        rsi5: rsi5,
        rsi15: rsi15,
        maxRng: maxRng,
        stg: stg,
        pillars: { p1: p1, p2: p2, p3: p3, p4: p4 },
        score4P: score4P,
        curTier: curTier,
        inC3: inC3,
        isGoQueue: isGoQueue,
        ageDays: ageDays,
        lenses: lenses,
        flipped: flipped,
        cooled: cooled,
        isReload: isReload,
        subBotId: subBotId,
        preEngine: preEngine,
        funding: funding,
        ensembleScore: ensembleScore,
        asymmetryPotential: asymmetryPotential,
        rawCoin: c
      });
    });

    state.prevEb5Map = nextPrevEb;
    lsSet(LS_PREV_EB5_KEY, nextPrevEb);

    approvedPool.sort(function (a, b) {
      return (b.ensembleScore - a.ensembleScore) || (b.asymmetryPotential - a.asymmetryPotential);
    });

    var top10 = approvedPool.slice(0, 10);
    var top5Seed = top10.slice().sort(function (a, b) {
      return (b.asymmetryPotential - a.asymmetryPotential) || (b.ensembleScore - a.ensembleScore);
    }).slice(0, 5);

    state.universeCount = totalAlts;
    state.shieldVetoCount = vetoCount;
    state.top10 = top10;

    return {
      universeCount: totalAlts,
      shieldVetoCount: vetoCount,
      btcRegime: btcRegime,
      top10: top10,
      top5Seed: top5Seed
    };
  }

  /* =========================================================================
   * 5. AUDITORIA PROFUNDA DE CANDLES & ROTEADOR PARALELO DAS 3 ENGINES (TOP 5)
   * ========================================================================= */
  async function fetchKlinesCached(sym, tf, limit) {
    if (typeof fetch !== 'function') return [];
    var clean = normSym(sym);
    var key = clean + ':' + tf + ':' + limit;
    var hit = klineCache.get(key);
    if (hit && (Date.now() - hit.ts) < 35000) return hit.rows;

    var parseK = function (arr, mult) {
      return arr.map(function (k) {
        var o = +k[1] * mult, h = +k[2] * mult, l = +k[3] * mult, c = +k[4] * mult;
        var v = (+k[5] || 0) / mult, qv = +k[7] || (v * c);
        return {
          time: Math.floor(+k[0] / 1000),
          open: o, high: h, low: l, close: c,
          volume: qv > 0 ? qv : v * c,
          trades: +k[8] || 0,
          takerBuyVol: +k[10] || (qv * (c >= o ? 0.55 : 0.45))
        };
      });
    };

    var urls = [
      { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 },
      { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + limit, m: 1 }
    ];
    if (/^1000000[A-Z0-9]+USDT$/.test(clean)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(7) + '&interval=' + tf + '&limit=' + limit, m: 1000000 });
    } else if (/^1000[A-Z0-9]+USDT$/.test(clean)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(4) + '&interval=' + tf + '&limit=' + limit, m: 1000 });
    }

    for (var i = 0; i < urls.length; i++) {
      try {
        var res = await fetch(urls[i].u);
        if (!res.ok) continue;
        var arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 35) {
          var rows = parseK(arr, urls[i].m);
          klineCache.set(key, { ts: Date.now(), rows: rows });
          if (klineCache.size > 90) klineCache.delete(klineCache.keys().next().value);
          return rows;
        }
      } catch (_) {}
    }
    return [];
  }

  async function auditCoinAcross3Engines(candidate, tfOverride, btcCandlesShared) {
    var sym = candidate.symbol;
    var tf = tfOverride || state.tf || '15m';
    var cacheKey = sym + ':' + tf;
    var cached = top5AuditCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < 22000) {
      return Object.assign({}, cached.data, { ensembleScore: candidate.ensembleScore, curTier: candidate.curTier, inC3: candidate.inC3 });
    }

    var klinePack = await Promise.all([
      fetchKlinesCached(sym, tf, 240),
      fetchKlinesCached(sym, '1h', 96),
      fetchKlinesCached(sym, '4h', 72),
      btcCandlesShared && btcCandlesShared.length ? Promise.resolve(btcCandlesShared) : fetchKlinesCached('BTCUSDT', tf, 240)
    ]);

    var candlesTf = klinePack[0];
    var c1h = klinePack[1];
    var c4h = klinePack[2];
    var btcTf = klinePack[3];

    if (!candlesTf || candlesTf.length < 45) {
      return {
        symbol: sym,
        shortSym: candidate.shortSym,
        tf: tf,
        price: candidate.price,
        chosenEngine: ENGINE_CATALOG[candidate.preEngine] || ENGINE_CATALOG.E1_BOX_IGNITION,
        scores: { E1: 60, E2: 55, E3: 50 },
        status: 'WAITING_DATA',
        readyToEnter: false,
        reason: 'Aguardando candles da corretora',
        candidate: candidate
      };
    }

    var closedIdx = candlesTf.length - 2;
    var closedBar = candlesTf[closedIdx];
    var liveBar = candlesTf[candlesTf.length - 1];
    var curPx = liveBar.close || candidate.price;
    var closes = candlesTf.map(function (b) { return b.close; });
    var ema29Arr = calcEmaSeries(closes, 29);
    var ema29 = ema29Arr[closedIdx] || closedBar.close;
    var distEma29Pct = ema29 > 0 ? Number((((curPx - ema29) / ema29) * 100).toFixed(2)) : 0;
    var atr = calcAtr14(candlesTf, closedIdx) || (curPx * 0.012);
    var atrPct = curPx > 0 ? Number(((atr / curPx) * 100).toFixed(2)) : 1.0;

    // Pavio e agressão Taker individual da vela fechada (anti-falso-veto pós-absorção)
    var cbSpan = Math.max(1e-12, closedBar.high - closedBar.low);
    var upperWickPct = Number((((closedBar.high - Math.max(closedBar.open, closedBar.close)) / cbSpan) * 100).toFixed(1));
    var lowerWickPct = Number((((Math.min(closedBar.open, closedBar.close) - closedBar.low) / cbSpan) * 100).toFixed(1));
    var cbBuy = Math.max(0, Math.min(closedBar.volume, closedBar.takerBuyVol || closedBar.volume * 0.5));
    var cbSell = Math.max(1e-9, closedBar.volume - cbBuy);
    var closedTaker = Number((cbBuy / cbSell).toFixed(2));

    // 1. Matriz de Features (com correção Anti-Caixa-Fantasma + Mediana TPS + CVD Absorção)
    var eng = root && root.EncryptosBacktestEngine;
    var opt = null, feats = [], fLive = null, fClosed = null;
    if (eng && typeof eng.runFullOptimization === 'function') {
      try {
        opt = eng.runFullOptimization({
          symbol: sym,
          tf: tf,
          mode: 'IGNITION_LONG',
          candles: candlesTf,
          btcCandles: btcTf,
          eassetsSnapshot: candidate.rawCoin,
          config: { leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 12, totalCostPct: ROUNDTRIP_COST },
          autoRefinePerCoin: false
        });
        feats = Array.isArray(opt && opt.features) ? opt.features : [];
        fLive = feats.length ? feats[feats.length - 1] : null;
        fClosed = feats.length >= 2 ? feats[feats.length - 2] : fLive;
      } catch (_) {}
    }

    // 2. Escada F1–F6 + LTA/LTB Causais + Plano EMA 46 do 4H
    var phaseInfo = { highestPhase: candidate.eb5 > 0 && candidate.eb1h >= 0 ? 'F3' : 'F2', verdictLabel: 'Construindo Causa' };
    if (root && root.EncryptosPhasesF1F6 && typeof root.EncryptosPhasesF1F6.evaluateCoinPhases === 'function') {
      try {
        var phRes = root.EncryptosPhasesF1F6.evaluateCoinPhases({
          symbol: sym,
          coinEas: candidate.rawCoin,
          candles5m: tf === '5m' ? candlesTf : null,
          candles15m: tf === '15m' ? candlesTf : null,
          candles1h: c1h,
          candles4h: c4h
        });
        if (phRes && phRes.highestPhase) phaseInfo = phRes;
      } catch (_) {}
    }

    var ltbTf = { brokenLtb: false, ltb: null };
    var ltb1h = { brokenLtb: false, ltb: null };
    if (root && root.EncryptosTrendlinesLtb && typeof root.EncryptosTrendlinesLtb.computeAutoTrendlines === 'function') {
      try {
        var rTf = root.EncryptosTrendlinesLtb.computeAutoTrendlines(candlesTf, tf, { strictBacktest: true });
        if (rTf) ltbTf = { brokenLtb: Boolean(rTf.brokenLtb || (rTf.ltb && rTf.ltb.broken)), ltb: rTf.ltb || null };
        if (c1h.length >= 20) {
          var r1h = root.EncryptosTrendlinesLtb.computeAutoTrendlines(c1h, '1h', { strictBacktest: true });
          if (r1h) ltb1h = { brokenLtb: Boolean(r1h.brokenLtb || (r1h.ltb && r1h.ltb.broken)), ltb: r1h.ltb || null };
        }
      } catch (_) {}
    }
    var anyLtbBroken = Boolean(ltbTf.brokenLtb || ltb1h.brokenLtb);

    var plan4h = null;
    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.computePlan4hFromCandles === 'function' && c4h.length >= 24) {
      try { plan4h = root.EncryptosCuradoriaC1C3.computePlan4hFromCandles(sym, c4h); } catch (_) {}
    }

    // 3. ESCUDO DE SEGURANÇA EM CANDLE REAL (Pavio > 42%, Esticada ΔEMA29, Corredor 1.25R)
    var maxAllowedEmaDist = phaseInfo.highestPhase === 'F4' ? 4.8 : 3.8;
    var candleShieldVeto = null;
    if (distEma29Pct > maxAllowedEmaDist) {
      candleShieldVeto = 'Esticada (' + fmtSigned(distEma29Pct, 2, '%') + ' da EMA29)';
    } else if (upperWickPct > 42 && liveBar.close <= closedBar.high) {
      candleShieldVeto = 'Pavio de Trap (' + upperWickPct + '% > 42%)';
    }

    /* ---------------------------------------------------------------------
     * 4. PONTUAÇÃO E GATILHO PARALELO DAS 3 ENGINES ESPECIALISTAS ("OU")
     * --------------------------------------------------------------------- */
    var win20 = candlesTf.slice(Math.max(0, closedIdx - 19), closedIdx + 1);
    var low20 = Math.min.apply(null, win20.map(function (b) { return b.low; }));
    var high20 = Math.max.apply(null, win20.map(function (b) { return b.high; }));

    var boxHigh = Number((fClosed && fClosed.decisionBoxHigh) || high20);
    var boxLow = Number((fClosed && fClosed.decisionBoxLow) || low20);
    var coiled = Boolean((fClosed && fClosed.coiledFuel) || (fLive && fLive.coiledFuel) || candidate.maxRng >= 3);
    var releaseNow = Boolean(
      (fClosed && (fClosed.rangeReleaseUp || fClosed.boxBreakoutUp)) ||
      (fLive && (fLive.rangeReleaseUp || fLive.boxBreakoutUp)) ||
      (coiled && curPx > boxHigh && closedBar.open <= boxHigh * 1.005)
    );
    var hftJump = Math.max(candidate.tpsRatio, Number((fClosed && fClosed.tpsJumpRatio) || 1), Number((fLive && fLive.tpsJumpRatio) || 1));

    // -> ENGINE 1: Estouro de Caixa R4/R5 + Virada (Minuto Zero)
    var scoreE1 = 35 +
      (coiled ? 20 : 0) +
      (candidate.maxRng >= 4 ? 12 : (candidate.maxRng === 3 ? 6 : 0)) +
      (releaseNow ? 20 : 0) +
      (candidate.oiEff >= 0.8 ? 8 : (candidate.oiEff > 0 ? 4 : 0)) +
      (candidate.lsrTr5 <= 0 ? 6 : 0) +
      (hftJump >= 1.30 ? 8 : 0) -
      (distEma29Pct > 3.0 ? 12 : 0);
    scoreE1 = clamp(Math.round(scoreE1), 15, 99);
    var triggerE1 = Boolean(
      !candleShieldVeto &&
      coiled &&
      (releaseNow || (candidate.stg === 3 && closedBar.close > closedBar.open && closedTaker >= 1.08)) &&
      (candidate.oiEff > 0 || (fClosed && fClosed.newMoneyOiBull)) &&
      (hftJump >= 1.22 || candidate.tps1 >= 10)
    );

    // -> ENGINE 2: Reload / Incubadora (EMA 29 + EMA 46 4H + Sessão Esfriou)
    var nearEma29 = distEma29Pct >= -1.6 && distEma29Pct <= 2.3;
    var htfBull = candidate.eb1h > 0.6 || candidate.eb4h > 0.8 || Boolean(plan4h && plan4h.aboveEma46);
    var reloadSignal = Boolean(
      (fClosed && fClosed.wyckoffReaccumSweepLps) ||
      (fLive && fLive.wyckoffReaccumSweepLps) ||
      (nearEma29 && closedBar.close > closedBar.open && curPx >= ema29 * 0.998 && (closedTaker >= 1.06 || candidate.oiEff >= 0.5))
    );
    var scoreE2 = 34 +
      (htfBull ? 18 : 0) +
      (candidate.cooled || candidate.isReload ? 16 : 0) +
      (nearEma29 ? 14 : 0) +
      (plan4h && plan4h.hasHigherLow ? 9 : 0) +
      (candidate.inC3 ? 8 : (candidate.curTier === 'C2' ? 4 : 0)) +
      (reloadSignal ? 10 : 0);
    scoreE2 = clamp(Math.round(scoreE2), 15, 99);
    var triggerE2 = Boolean(
      !candleShieldVeto &&
      htfBull &&
      (candidate.cooled || candidate.isReload || ['F3', 'F4'].indexOf(phaseInfo.highestPhase) !== -1) &&
      reloadSignal &&
      candidate.rsi5 <= 63
    );

    // -> ENGINE 3: Sniper Sweep (Spring) / Rompimento Causal de LTB
    var springSweep = Boolean(
      (fClosed && (fClosed.wyckoffSpringBull || fClosed.boxSweepReclaimUp)) ||
      (fLive && (fLive.wyckoffSpringBull || fLive.boxSweepReclaimUp)) ||
      (lowerWickPct >= 26 && closedBar.close > closedBar.open && closedBar.low <= boxLow * 1.002 && curPx > boxLow)
    );
    var scoreE3 = 32 +
      (springSweep ? 26 : 0) +
      (anyLtbBroken ? 24 : 0) +
      (candidate.flipped ? 12 : 0) +
      (candidate.lsrTr5 < -0.3 ? 8 : 0) +
      (closedTaker >= 1.10 ? 7 : 0);
    scoreE3 = clamp(Math.round(scoreE3), 15, 99);
    var triggerE3 = Boolean(
      !candleShieldVeto &&
      (springSweep || (anyLtbBroken && (candidate.eb5 > 0 || candidate.flipped))) &&
      (closedTaker >= 1.06 || candidate.oiEff > 0)
    );

    // 5. ELEIÇÃO AUTOMÁTICA DA MELHOR ENGINE PARA O MOMENTO DA ONDA
    var candidatesE = [
      { key: 'E1_BOX_IGNITION', score: scoreE1, triggered: triggerE1 },
      { key: 'E2_RELOAD_INCUBATOR', score: scoreE2, triggered: triggerE2 },
      { key: 'E3_SWEEP_LTB', score: scoreE3, triggered: triggerE3 }
    ];
    candidatesE.sort(function (a, b) {
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      return b.score - a.score;
    });

    var winner = candidatesE[0];
    var chosenMeta = ENGINE_CATALOG[winner.key];

    // 6. PLANO TÁTICO DETERMINÍSTICO ESPECÍFICO DA ENGINE ELEITA (PÓS-0,15% CUSTOS)
    var entry = curPx;
    var rawStop = boxLow - atr * 0.20;
    if (winner.key === 'E2_RELOAD_INCUBATOR') {
      var emaAnchor = Math.min(ema29 - atr * 0.85, (plan4h && plan4h.stopPx && plan4h.stopPx < entry) ? plan4h.stopPx : low20);
      rawStop = Math.max(entry * 0.968, emaAnchor);
    } else if (winner.key === 'E3_SWEEP_LTB') {
      var sweepLow = Math.min(closedBar.low, liveBar.low) - atr * 0.18;
      rawStop = sweepLow < entry ? sweepLow : (low20 - atr * 0.15);
    }

    var stopDist = clamp(Math.abs(entry - rawStop), entry * 0.008, entry * 0.032);
    var stop = Number((entry - stopDist).toPrecision(8));
    var beMoveFrac = Math.max(0.012 + ROUNDTRIP_COST, Math.min(0.022, (atrPct / 100) * 1.15 + ROUNDTRIP_COST));
    var bePx = Number((entry * (1 + beMoveFrac)).toPrecision(8));
    var liq1 = Number((entry + stopDist * 1.65 + entry * ROUNDTRIP_COST).toPrecision(8));
    var target = Number((entry + stopDist * 4.6).toPrecision(8));

    // Verifica Corredor Livre >= 1.25R no cache liquidity_24x7 se disponível
    var liqSnap = state.liq24x7 && state.liq24x7.coins && state.liq24x7.coins[sym];
    var corridorRR = null;
    if (liqSnap && liqSnap.ok && liqSnap.nearestAskWall && liqSnap.nearestAskWall.distPct > 0) {
      var netRoom = Math.max(0, liqSnap.nearestAskWall.distPct - 0.15);
      var effRiskPct = (stopDist / entry) * 100 + 0.15;
      corridorRR = Number((netRoom / Math.max(0.25, effRiskPct)).toFixed(2));
      if (corridorRR < 1.25 && liqSnap.nearestAskWall.usd > 45000) {
        candleShieldVeto = 'Parede ASK bloqueando corredor (' + corridorRR + 'R < 1.25R)';
      }
    }

    var readyToEnter = Boolean(winner.triggered && !candleShieldVeto);
    var netRR = Number((((target - entry) - entry * ROUNDTRIP_COST) / (stopDist + entry * ROUNDTRIP_COST)).toFixed(2));

    var cap = Number((typeof document !== 'undefined' && document.getElementById('calcCapital') && document.getElementById('calcCapital').value) || 1000);
    var unitRisk = stopDist + entry * ROUNDTRIP_COST;
    var rawQty = unitRisk > 0 ? ((cap * 0.005) / unitRisk) : 0;
    var qtyFmt = entry >= 100 ? Number(rawQty.toFixed(3)) : (entry >= 1 ? Number(rawQty.toFixed(2)) : Math.round(rawQty));

    var armedTriggerNote = '';
    if (!readyToEnter) {
      if (candleShieldVeto) {
        armedTriggerNote = '🛡️ Escudo: ' + candleShieldVeto;
      } else if (winner.key === 'E1_BOX_IGNITION') {
        armedTriggerNote = 'Armada na Caixa: dispara ao romper $' + fmtPx(boxHigh) + ' c/ volume';
      } else if (winner.key === 'E2_RELOAD_INCUBATOR') {
        armedTriggerNote = 'Armada em Reload: aguarda candle comprador sobre EMA29 ($' + fmtPx(ema29) + ')';
      } else {
        var ltbPx = (ltbTf.ltb && ltbTf.ltb.currentLinePrice) || (ltb1h.ltb && ltb1h.ltb.currentLinePrice) || boxHigh;
        armedTriggerNote = 'Armada p/ Sweep/LTB: vigiando base $' + fmtPx(boxLow) + ' ou LTB $' + fmtPx(ltbPx);
      }
    } else {
      armedTriggerNote = winner.key === 'E1_BOX_IGNITION'
        ? 'Rompeu Caixa R' + Math.max(3, candidate.maxRng) + ' na raiz c/ fluxo OI↑ + HFT ' + hftJump.toFixed(1) + 'x'
        : (winner.key === 'E2_RELOAD_INCUBATOR'
          ? 'Reload confirmado na EMA29 (' + fmtSigned(distEma29Pct, 2, '%') + ') c/ tendência 1h/4h viva'
          : (springSweep ? 'Spring / Limpeza de fundo confirmada c/ absorção Taker ' + closedTaker + 'x' : 'Rompimento causal de LTB + virada vs BTC'));
    }

    var btStats = (opt && opt.best && opt.best.stats) || { winRate: 0, oosNetPct: 0, totalExec: 0 };

    var auditedObj = {
      symbol: sym,
      shortSym: candidate.shortSym,
      tf: tf,
      price: curPx,
      chg1d: candidate.chg1d,
      subBotId: candidate.subBotId,
      curTier: candidate.curTier,
      inC3: candidate.inC3,
      isGoQueue: candidate.isGoQueue,
      lenses: candidate.lenses,
      ensembleScore: candidate.ensembleScore,
      score4P: candidate.score4P,
      phase: phaseInfo.highestPhase || 'F3',
      ltbBroken: anyLtbBroken,
      distEma29Pct: distEma29Pct,
      oiEff: candidate.oiEff,
      lsrTr5: candidate.lsrTr5,
      tpsRatio: hftJump,
      closedTaker: closedTaker,
      upperWickPct: upperWickPct,
      corridorRR: corridorRR,
      btStats: btStats,
      chosenEngine: chosenMeta,
      scores: { E1: scoreE1, E2: scoreE2, E3: scoreE3 },
      readyToEnter: readyToEnter,
      shieldVeto: candleShieldVeto,
      reason: armedTriggerNote,
      plan: {
        side: 'LONG',
        entry: entry,
        stop: stop,
        stopPct: Number(((stopDist / entry) * 100).toFixed(2)),
        bePx: bePx,
        liq1: liq1,
        target: target,
        netRR: netRR,
        qty: qtyFmt,
        ema46_4h: plan4h ? plan4h.ema46 : null,
        hasHigherLow4h: Boolean(plan4h && plan4h.hasHigherLow)
      }
    };

    top5AuditCache.set(cacheKey, { ts: Date.now(), data: auditedObj });
    return auditedObj;
  }

  async function refreshTop5DeepAudit(force) {
    if (state.auditingTop5) return state.top5Audited;
    var funnel = evaluateSuperFunnel();
    var top5Seed = funnel.top5Seed;
    if (!top5Seed.length) {
      state.top5Audited = [];
      renderSuperPanelDom();
      return [];
    }

    var keyNow = state.tf + '|' + top5Seed.map(function (x) { return x.symbol; }).join(',');
    if (!force && keyNow === state.lastAuditKey && (Date.now() - state.lastAuditTs) < 18000 && state.top5Audited.length) {
      renderSuperPanelDom();
      return state.top5Audited;
    }

    state.auditingTop5 = true;
    renderSuperPanelDom();

    try {
      var pullAux = await Promise.all([
        (Date.now() - Number((state.liq24x7 && state.liq24x7.updatedAt) || 0) > 45000) ? fbJson('liquidity_24x7', 'GET') : Promise.resolve(state.liq24x7),
        !state.brain16d ? fbJson('ml_brain_live', 'GET') : Promise.resolve(state.brain16d),
        fetchKlinesCached('BTCUSDT', state.tf, 240)
      ]);
      if (pullAux[0]) state.liq24x7 = pullAux[0];
      if (pullAux[1]) state.brain16d = pullAux[1];
      var btcTf = pullAux[2];

      var audited = await Promise.all(top5Seed.map(function (cand) {
        return auditCoinAcross3Engines(cand, state.tf, btcTf);
      }));

      audited.sort(function (a, b) {
        if (a.readyToEnter !== b.readyToEnter) return a.readyToEnter ? -1 : 1;
        return (b.ensembleScore - a.ensembleScore);
      });

      state.top5Audited = audited;
      state.lastAuditKey = keyNow;
      state.lastAuditTs = Date.now();

      if (state.autoPaperExec) {
        audited.forEach(function (item) {
          if (item.readyToEnter) maybeAutoExecutePaper(item);
        });
      }
      return audited;
    } finally {
      state.auditingTop5 = false;
      renderSuperPanelDom();
    }
  }

  /* =========================================================================
   * 6. EXECUÇÃO 1-TOQUE (PAPER BOT / GUARDIÃO / C3 / GAVETAS AUXILIARES)
   * ========================================================================= */
  function dispatchToPaperBot(auditedItem, isManual) {
    if (!auditedItem || !auditedItem.plan) return;
    var p = auditedItem.plan;
    var orderPayload = {
      symbol: auditedItem.symbol,
      tf: auditedItem.tf,
      side: 'LONG',
      entry: p.entry,
      stop: p.stop,
      liq1: p.liq1,
      liq2: Number((p.entry + (p.target - p.entry) * 0.62).toPrecision(8)),
      target: p.target,
      leverage: 10,
      stopMode: 'STRUCTURAL',
      beTriggerPct: 12,
      qty: p.qty,
      oiTrend: auditedItem.oiEff,
      strategyName: auditedItem.chosenEngine.shortName + ' (' + auditedItem.subBotId + ' · ' + auditedItem.curTier + ')',
      ts: Date.now()
    };

    lsSet(PENDING_ORDER_KEY, orderPayload);

    if (root && root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.openPaperPosition === 'function') {
      root.EncryptosPaperTelegram.openPaperPosition(orderPayload, {
        manual: Boolean(isManual),
        source: auditedItem.chosenEngine.shortName
      });
    } else if (isManual && root && typeof root.checkPendingExternalOrder === 'function') {
      root.checkPendingExternalOrder(true);
    }

    if (isManual) {
      toast('🚀 ' + auditedItem.symbol + ' (' + auditedItem.chosenEngine.code + ') enviada ao Paper Bot!', 'ok');
    }
  }

  function maybeAutoExecutePaper(auditedItem) {
    var lastTs = state.autoExecHistory[auditedItem.symbol] || 0;
    if (Date.now() - lastTs < 45 * 60 * 1000) return;
    state.autoExecHistory[auditedItem.symbol] = Date.now();
    dispatchToPaperBot(auditedItem, false);
  }

  function toggleCoinInC3(sym) {
    var clean = normSym(sym);
    if (!clean) return;
    var map = lsGet(LS_C3_KEY, {}) || {};
    var added = false;
    if (map[clean]) {
      delete map[clean];
    } else {
      map[clean] = { addedAt: Date.now(), note: 'Aprovada no Super Painel Ensemble' };
      added = true;
    }
    lsSet(LS_C3_KEY, map);
    fbJson('curadoria_c3_cloud', 'PUT', { updatedAt: Date.now(), symbols: Object.keys(map), map: map });

    if (root && root.EncryptosCuradoriaC1C3 && typeof root.EncryptosCuradoriaC1C3.buildCuradoriaData === 'function') {
      try { root.EncryptosCuradoriaC1C3.buildCuradoriaData(); } catch (_) {}
    }

    evaluateSuperFunnel();
    top5AuditCache.clear();
    refreshTop5DeepAudit(true);
    toast(added ? ('★ ' + clean + ' incluída na Curadoria C3!') : ('Removida da C3: ' + clean), added ? 'ok' : 'warn');
  }

  function applyUnifiedCleanModeToSubHosts() {
    if (typeof document === 'undefined') return;
    var subHostIds = ['eq-m3-macro-bots-host', 'eq-m4-forca-btc-host', 'eq-m5-curadoria-host'];
    subHostIds.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (state.unifiedCleanMode && !el.getAttribute('data-se-manual-peek')) {
        el.style.display = 'none';
      } else {
        el.style.display = '';
      }
    });
  }

  function peekSubModuleHost(hostId, openFn) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById(hostId);
    if (!el) return;
    var currentlyVisible = el.style.display !== 'none' && el.getAttribute('data-se-manual-peek') === '1';
    if (currentlyVisible) {
      el.removeAttribute('data-se-manual-peek');
      if (state.unifiedCleanMode) el.style.display = 'none';
      return;
    }
    el.setAttribute('data-se-manual-peek', '1');
    el.style.display = '';
    if (typeof openFn === 'function') {
      try { openFn(); } catch (_) {}
    }
    setTimeout(function () {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
    }, 80);
  }

  /* =========================================================================
   * 7. RENDERIZAÇÃO DO SUPER PAINEL STEALTH CARBONO NO INDEX.HTML
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.eq-se-shell{background:linear-gradient(180deg,rgba(16,16,20,.98) 0%,rgba(9,9,11,.99) 100%);border:1px solid #282830;border-radius:18px;padding:14px;font-family:"JetBrains Mono",monospace;font-variant-numeric:tabular-nums;box-shadow:0 14px 36px rgba(0,0,0,.62)}',
      '.eq-se-btn{height:29px;padding:0 10px;border-radius:9px;border:1px solid #32323b;background:#141418;color:#e4e4e7;font:700 10.5px "JetBrains Mono",monospace;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;white-space:nowrap;transition:all .15s}',
      '.eq-se-btn:hover{background:#232329;color:#fff}',
      '.eq-se-btn.is-on{background:#ffffff;color:#050506;border-color:#ffffff;font-weight:800}',
      '.eq-se-btn.is-green{background:rgba(0,255,136,.14);color:#00ff88;border-color:rgba(0,255,136,.45)}',
      '.eq-se-gchip{padding:4px 8px;border-radius:8px;font-size:10px;font-weight:700;border:1px solid #27272f;background:#0c0c0e;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}',
      '.eq-se-top10-pill{min-width:166px;background:#070709;border:1px solid #232329;border-radius:12px;padding:8px 10px;cursor:pointer;transition:border-color .15s,transform .12s}',
      '.eq-se-top10-pill:hover{border-color:#3f3f4a}',
      '.eq-se-card5{background:#060608;border:1px solid #26262e;border-radius:15px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:9px}',
      '.eq-se-card5.is-ready{border-color:rgba(0,255,136,.6);box-shadow:0 0 22px rgba(0,255,136,.09)}',
      '.eq-se-ebar{height:5px;border-radius:99px;background:#18181e;overflow:hidden}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function renderSuperPanelDom() {
    if (typeof document === 'undefined') return;
    applyUnifiedCleanModeToSubHosts();

    var host = document.getElementById(HOST_ID);
    if (!host) return;

    var hdrBtn = document.getElementById('eq-btn-toggle-super-ensemble');
    var readyCnt = state.top5Audited.filter(function (x) { return x.readyToEnter; }).length;
    if (hdrBtn) {
      hdrBtn.innerHTML = '<span>⚡ Super Funil</span>' +
        '<span style="padding:0 5px;border-radius:99px;background:' + (readyCnt > 0 ? 'rgba(0,255,136,.2)' : '#232329') + ';color:' + (readyCnt > 0 ? '#00ff88' : '#a1a1aa') + ';font-size:9.5px;">' + readyCnt + '/5</span>';
    }

    if (!state.open) {
      host.innerHTML = '';
      host.style.display = 'none';
      return;
    }
    host.style.display = 'block';

    var rg = state.btcRegime || { label: 'Sincronizando BTC...', inAnyReset: false, bots: [] };
    var rgBadge = rg.inAnyReset ? 'badge-bad' : 'badge-great';

    // 1) Chips do Escudo G1–G8
    var gChipsHtml = SUBBOT_META.map(function (gm) {
      var userOn = state.enabledBots[gm.id] !== false;
      var regBot = (rg.bots || []).find(function (b) { return b.id === gm.id; });
      var regAllowed = !regBot || regBot.allowed !== false;
      var activeOk = userOn && regAllowed;
      var dotCol = !userOn ? '#71717a' : (regAllowed ? '#00ff88' : '#ff1e42');
      var stTxt = !userOn ? 'OFF' : (regAllowed ? 'ON' : 'VETO BTC');
      return '<button type="button" data-se-gbot="' + gm.id + '" title="' + esc(gm.label + ' — ' + gm.rule) + '" class="eq-se-gchip" style="opacity:' + (activeOk ? '1' : '0.68') + ';border-color:' + (activeOk ? 'rgba(0,255,136,.32)' : '#27272f') + ';">' +
        '<span style="width:6px;height:6px;border-radius:99px;background:' + dotCol + ';"></span>' +
        '<strong style="color:#fff;">' + gm.id + '</strong>' +
        '<span style="color:' + dotCol + ';font-size:9px;">' + stTxt + '</span>' +
      '</button>';
    }).join('');

    // 2) Faixa Horizontal das Top 10 Moedas (Super Confluência)
    var top10Html = state.top10.length
      ? '<div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;" class="clean-scroll">' +
          state.top10.map(function (c, idx) {
            var isTop5 = idx < 5;
            var eMeta = ENGINE_CATALOG[c.preEngine] || ENGINE_CATALOG.E1_BOX_IGNITION;
            var tierCol = c.curTier === 'C3' ? '#00ff88' : (c.curTier === 'C2' ? '#38bdf8' : '#a1a1aa');
            return '<div data-se-pick-sym="' + esc(c.symbol) + '" class="eq-se-top10-pill" style="' + (isTop5 ? 'border-color:rgba(0,255,136,.38);' : '') + '">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
                '<div style="display:flex;align-items:center;gap:4px;">' +
                  '<span style="font-size:9.5px;color:' + (isTop5 ? '#00ff88' : '#71717a') + ';font-weight:800;">#' + (idx + 1) + '</span>' +
                  '<strong style="font-size:12px;color:#fff;">' + esc(c.shortSym) + '</strong>' +
                  '<span style="font-size:9px;padding:0 4px;border-radius:4px;border:1px solid ' + tierCol + ';color:' + tierCol + ';font-weight:800;">' + c.curTier + '</span>' +
                '</div>' +
                '<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold ' + scoreBadgeClass(c.ensembleScore) + '">' + c.ensembleScore + '</span>' +
              '</div>' +
              '<div style="display:flex;justify-content:space-between;font-size:9.5px;color:#8a8a95;margin-top:4px;">' +
                '<span>4P:<strong style="color:#e4e4e7;">' + c.score4P + '</strong> · ' + c.subBotId + '</span>' +
                '<span class="' + (c.eb5 > 0 ? 'sem-good' : 'sem-neutral') + '">BTC ' + fmtSigned(c.eb5, 1) + '</span>' +
              '</div>' +
              '<div style="font-size:9px;color:#a1a1aa;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
                eMeta.icon + ' ' + esc((c.lenses.slice(0, 2).join(' · ')) || 'Fluxo Base') +
              '</div>' +
            '</div>';
          }).join('') +
        '</div>'
      : '<div style="padding:12px;border-radius:12px;background:#070709;border:1px solid #232329;color:#8a8a95;font-size:11px;">Sincronizando matriz 500+ moedas da nuvem para montar o Top 10...</div>';

    // 3) Grid Principal das Top 5 Roteadas nas 3 Engines Especialistas
    var top5Html = '';
    if (state.auditingTop5 && !state.top5Audited.length) {
      top5Html = '<div style="padding:16px;border-radius:13px;background:#070709;border:1px solid #232329;color:#d4d4d8;font-size:11px;">⏳ Auditando candles multi-timeframe das <strong>Top 5</strong> nas <strong>Engines 1, 2 e 3</strong>...</div>';
    } else if (!state.top5Audited.length) {
      top5Html = '<div style="padding:14px;border-radius:13px;background:#070709;border:1px solid #232329;color:#8a8a95;font-size:11px;">Nenhuma moeda aprovada pelo Escudo G1–G8 neste instante.</div>';
    } else {
      top5Html = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(282px,1fr));gap:10px;">' +
        state.top5Audited.map(function (it, idx) {
          var p = it.plan || {};
          var engM = it.chosenEngine || ENGINE_CATALOG.E1_BOX_IGNITION;
          var stBadge = it.readyToEnter
            ? '<span class="px-2 py-0.5 rounded-md badge-great text-[9.5px] font-extrabold">🟢 GATILHO ATIVO</span>'
            : (it.shieldVeto
              ? '<span class="px-2 py-0.5 rounded-md badge-bad text-[9.5px] font-bold">🛡️ VETO ESCUDO</span>'
              : '<span class="px-2 py-0.5 rounded-md badge-warn text-[9.5px] font-bold">🟡 ARMADA MOLA</span>');

          var lensTags = (it.lenses && it.lenses.length)
            ? it.lenses.slice(0, 3).map(function (l) {
                return '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #2a2a33;font-size:9px;color:#d4d4d8;">' + esc(l) + '</span>';
              }).join('')
            : '<span style="font-size:9px;color:#71717a;">4 Pilares Base</span>';

          return '<div class="eq-se-card5' + (it.readyToEnter ? ' is-ready' : '') + '">' +
            '<div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
                '<div style="display:flex;align-items:center;gap:6px;min-width:0;">' +
                  '<span style="font-size:10px;color:#00ff88;font-weight:800;">TOP ' + (idx + 1) + '</span>' +
                  '<strong style="font-size:14px;color:#fff;">' + esc(it.symbol) + '</strong>' +
                  '<span style="padding:1px 5px;border-radius:5px;background:#141418;border:1px solid #32323b;font-size:9.5px;color:#fff;font-weight:700;">' + esc(it.subBotId) + ' · ' + esc(it.curTier) + '</span>' +
                '</div>' +
                stBadge +
              '</div>' +

              '<div style="display:flex;align-items:center;justify-content:space-between;font-size:10.5px;color:#a1a1aa;margin-top:4px;">' +
                '<span>Preço <strong style="color:#fff;">$' + fmtPx(it.price) + '</strong> <span class="' + (it.chg1d >= 0 ? 'sem-good' : 'sem-bad') + '">(' + fmtSigned(it.chg1d, 1, '%') + ')</span></span>' +
                '<span>Super Score <strong class="sem-great">' + it.ensembleScore + '/99</strong></span>' +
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
                '<button type="button" data-se-12pts="' + esc(it.symbol) + '" class="eq-se-btn" style="height:26px;padding:0 7px;font-size:9.5px;" title="Abrir Análise 12 Pontos">12Pts</button>' +
                '<button type="button" data-se-c3="' + esc(it.symbol) + '" class="eq-se-btn ' + (it.inC3 ? 'is-on' : '') + '" style="height:26px;padding:0 7px;font-size:10px;" title="Incluir/Remover da Lista C3">★ C3</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        }).join('') +
      '</div>';
    }

    host.innerHTML =
      '<div class="eq-se-shell space-y-3 mb-3.5">' +
        '<!-- Cabeçalho Super Painel -->' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding-bottom:10px;border-bottom:1px solid #232329;">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:13.5px;color:#fff;">⚡ SUPER PAINEL ENSEMBLE — 4 PILARES + CURADORIA C1–C3 + FORÇA BTC</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + rgBadge + '">' + esc(rg.label) + '</span>' +
            '</div>' +
            '<div style="font-size:10.5px;color:#8a8a95;margin-top:2px;">' +
              'Funil Ao Vivo: <strong style="color:#fff;">' + state.universeCount + ' moedas</strong> ➔ Escudo vetou <strong class="sem-warn">' + state.shieldVetoCount + '</strong> ➔ <strong style="color:#fff;">Top 10 Confluência</strong> ➔ <strong class="sem-great">Top 5 Roteadas nas 3 Engines (' + readyCnt + ' prontas)</strong>' +
            '</div>' +
          '</div>' +

          '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;">' +
            '<div style="display:inline-flex;background:#08080a;border:1px solid #232329;border-radius:9px;padding:2px;">' +
              ['5m', '15m', '1h'].map(function (t) {
                return '<button type="button" data-se-tf="' + t + '" style="padding:3px 8px;border-radius:7px;font-size:10px;font-weight:800;cursor:pointer;border:0;background:' + (state.tf === t ? '#fff' : 'transparent') + ';color:' + (state.tf === t ? '#050506' : '#8a8a95') + ';">' + t.toUpperCase() + '</button>';
              }).join('') +
            '</div>' +
            '<button type="button" id="eq-se-btn-autoexec" class="eq-se-btn ' + (state.autoPaperExec ? 'is-green' : '') + '" title="Executar automaticamente no Paper Bot quando uma Top 5 acender Gatilho Ativo">' +
              (state.autoPaperExec ? '🤖 Auto-Paper: ON' : '🤖 Auto-Paper: OFF') +
            '</button>' +
            '<button type="button" id="eq-se-btn-cleanmode" class="eq-se-btn ' + (state.unifiedCleanMode ? 'is-on' : '') + '" title="Recolhe as gavetas gigantes separadas para manter tudo unificado">' +
              (state.unifiedCleanMode ? '🎛️ Unificado' : '📑 Tudo Aberto') +
            '</button>' +
            '<button type="button" id="eq-se-btn-refresh" class="eq-se-btn">' + (state.auditingTop5 ? '⏳...' : '↻ Auditar') + '</button>' +
          '</div>' +
        '</div>' +

        '<!-- Escudo de Segurança G1–G8 + Atalhos 1-Toque das Gavetas -->' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
          '<div style="display:flex;align-items:center;gap:5px;overflow-x:auto;padding-bottom:2px;" class="clean-scroll">' +
            '<span style="font-size:10px;color:#8a8a95;font-weight:700;margin-right:2px;">🛡️ ESCUDO:</span>' +
            gChipsHtml +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:5px;overflow-x:auto;" class="clean-scroll">' +
            '<button type="button" id="eq-se-peek-m3" class="eq-se-btn" style="height:25px;font-size:9.8px;">🧭 Detalhe Macro</button>' +
            '<button type="button" id="eq-se-peek-m4" class="eq-se-btn" style="height:25px;font-size:9.8px;">⚓ 16 Lentes BTC</button>' +
            '<button type="button" id="eq-se-peek-m5" class="eq-se-btn" style="height:25px;font-size:9.8px;">🗂️ Curadoria C1–C3</button>' +
          '</div>' +
        '</div>' +

        '<!-- Passo 1 do Funil: Top 10 Confluência -->' +
        '<div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:10.5px;">' +
            '<strong style="color:#e4e4e7;">1️⃣ TOP 10 SUPER CONFLUÊNCIA (4 Pilares + C1–C3 + Força BTC aprovadas no Escudo)</strong>' +
            '<span style="color:#71717a;font-size:9.5px;">As 5 primeiras sobem p/ auditoria profunda de candles</span>' +
          '</div>' +
          top10Html +
        '</div>' +

        '<!-- Passo 2 do Funil: Top 5 Roteadas nas 3 Engines -->' +
        '<div>' +
          '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;font-size:10.5px;">' +
            '<strong style="color:#00ff88;">2️⃣ TOP 5 POTENCIAL MÁXIMO ➔ ROTEADOR AUTOMÁTICO (🔥 E1 Caixa | 🔄 E2 Reload | 🧲 E3 Sweep/LTB)</strong>' +
            '<span style="color:#8a8a95;font-size:9.5px;">Custos 0,15% descontados · Vela Atual + Última Fechada</span>' +
          '</div>' +
          top5Html +
        '</div>' +
      '</div>';

    // Bindings interativos do Super Painel
    Array.prototype.forEach.call(host.querySelectorAll('[data-se-tf]'), function (b) {
      b.onclick = function () {
        state.tf = b.getAttribute('data-se-tf');
        savePrefs();
        top5AuditCache.clear();
        refreshTop5DeepAudit(true);
      };
    });

    var btnAuto = document.getElementById('eq-se-btn-autoexec');
    if (btnAuto) {
      btnAuto.onclick = function () {
        state.autoPaperExec = !state.autoPaperExec;
        savePrefs();
        renderSuperPanelDom();
        toast(state.autoPaperExec ? '🤖 Auto-Execução Paper Bot LIGADA p/ Gatilhos Verdes do Top 5!' : '🤖 Auto-Execução Paper Bot desligada.', 'ok');
      };
    }

    var btnClean = document.getElementById('eq-se-btn-cleanmode');
    if (btnClean) {
      btnClean.onclick = function () {
        state.unifiedCleanMode = !state.unifiedCleanMode;
        savePrefs();
        ['eq-m3-macro-bots-host', 'eq-m4-forca-btc-host', 'eq-m5-curadoria-host'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.removeAttribute('data-se-manual-peek');
        });
        renderSuperPanelDom();
      };
    }

    var btnRef = document.getElementById('eq-se-btn-refresh');
    if (btnRef) {
      btnRef.onclick = function () {
        top5AuditCache.clear();
        refreshTop5DeepAudit(true);
      };
    }

    Array.prototype.forEach.call(host.querySelectorAll('[data-se-gbot]'), function (b) {
      b.onclick = function () {
        var gid = b.getAttribute('data-se-gbot');
        state.enabledBots[gid] = state.enabledBots[gid] === false;
        savePrefs();
        fbJson('telegram_cloud_config/enabledBots', 'PATCH', state.enabledBots);
        evaluateSuperFunnel();
        top5AuditCache.clear();
        refreshTop5DeepAudit(true);
      };
    });

    var pM3 = document.getElementById('eq-se-peek-m3');
    if (pM3) pM3.onclick = function () { peekSubModuleHost('eq-m3-macro-bots-host', root.EncryptosBtcRegimeBots && root.EncryptosBtcRegimeBots.refresh); };

    var pM4 = document.getElementById('eq-se-peek-m4');
    if (pM4) pM4.onclick = function () { peekSubModuleHost('eq-m4-forca-btc-host', function () { if (root.EncryptosForcaBtcLenses) root.EncryptosForcaBtcLenses.openLens(); }); };

    var pM5 = document.getElementById('eq-se-peek-m5');
    if (pM5) pM5.onclick = function () { peekSubModuleHost('eq-m5-curadoria-host', function () { if (root.EncryptosCuradoriaC1C3) root.EncryptosCuradoriaC1C3.openTab(); }); };

    Array.prototype.forEach.call(host.querySelectorAll('[data-se-pick-sym]'), function (el) {
      el.onclick = function () {
        var sym = el.getAttribute('data-se-pick-sym');
        if (root && typeof root.appSelectSymbol === 'function') root.appSelectSymbol(sym, true);
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-se-12pts]'), function (el) {
      el.onclick = function () {
        var sym = el.getAttribute('data-se-12pts');
        if (root && typeof root.appSelectSymbol === 'function') root.appSelectSymbol(sym, true);
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-se-c3]'), function (el) {
      el.onclick = function () { toggleCoinInC3(el.getAttribute('data-se-c3')); };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-se-exec]'), function (el) {
      el.onclick = function () {
        var sym = el.getAttribute('data-se-exec');
        var item = state.top5Audited.find(function (x) { return x.symbol === sym; });
        if (item) dispatchToPaperBot(item, true);
      };
    });
  }

  function mountDomHosts() {
    if (typeof document === 'undefined' || !document.body) return;
    var viewTop10 = document.getElementById('view-top10');
    if (!viewTop10) return; // Atua exclusivamente na tela principal (index.html)

    injectStyles();

    if (!document.getElementById(HOST_ID)) {
      var sec = document.createElement('div');
      sec.id = HOST_ID;
      viewTop10.insertBefore(sec, viewTop10.firstChild);
    }

    if (!document.getElementById('eq-btn-toggle-super-ensemble')) {
      var btn = document.createElement('button');
      btn.id = 'eq-btn-toggle-super-ensemble';
      btn.type = 'button';
      btn.className = 'eq-se-btn is-green shrink-0';
      btn.onclick = function () {
        state.open = !state.open;
        savePrefs();
        if (state.open && typeof root.switchMainTab === 'function') root.switchMainTab('top10');
        renderSuperPanelDom();
      };
      var uhActions = document.querySelector('#eq-unified-header-v1 .eq-uh-actions');
      if (uhActions) uhActions.insertBefore(btn, uhActions.firstChild);
    }

    applyUnifiedCleanModeToSubHosts();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    loadPrefs();
    mountDomHosts();
    evaluateSuperFunnel();
    renderSuperPanelDom();
    refreshTop5DeepAudit(false);

    setTimeout(function () {
      mountDomHosts();
      applyUnifiedCleanModeToSubHosts();
      refreshTop5DeepAudit(false);
    }, 900);

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq94:eassets-data', function () {
        mountDomHosts();
        evaluateSuperFunnel();
        refreshTop5DeepAudit(false);
      });
      root.addEventListener('eq:stages-updated', function () {
        evaluateSuperFunnel();
        refreshTop5DeepAudit(false);
      });
    }

    setInterval(function () {
      if (typeof document !== 'undefined' && !document.hidden && document.getElementById('view-top10')) {
        refreshTop5DeepAudit(false);
      }
    }, 22000);
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    ENGINE_CATALOG: ENGINE_CATALOG,
    SUBBOT_META: SUBBOT_META,
    collectUnified500Map: collectUnified500Map,
    resolveActiveBtcRegime: resolveActiveBtcRegime,
    evaluateSuperFunnel: evaluateSuperFunnel,
    auditCoinAcross3Engines: auditCoinAcross3Engines,
    refreshTop5DeepAudit: refreshTop5DeepAudit,
    toggleCoinInC3: toggleCoinInC3,
    getState: function () { return state; }
  };
});
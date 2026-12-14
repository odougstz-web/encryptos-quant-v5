/**
 * ENCRYPTOS QUANT v5 — SUPER PAINEL UNIFICADO & FUNIL ENSEMBLE (3 ENGINES PARALELAS + ESCUDO G1–G8)
 * Arquivo Oficial: js/strategy/ensemble-super-funnel.js (v1.0.0)
 * Global / Node:   window.EncryptosSuperFunnel
 * Padrão UMD / IIFE Zero-Build • 100% Compatível com Safari iOS (iPhone), Desktop & Node.js 20 VM
 *
 * Arquitetura de Complementaridade (Fim do Over-Filtering):
 *  1. Super Análise em Tempo Real (0–100 pts): soma 4 Pilares Nativos (0–45) + 16 Lentes Força BTC (0–30)
 *     + Curadoria C1–C3 & Estrutura 4h EMA46 (0–25), sem um indicador travar o timing do outro;
 *  2. Escudo Único de Segurança (G1–G8 + Anti-Trap): aplica os bloqueios reais de regime do BTC
 *     (G1 a G8 via EncryptosBtcRegimeBots), veto de exaustão/topo (RSI > 70 / Estágio 4 / Funding >= +0,045%)
 *     e veto microestrutural (pavio > 42% ou parede < 1,25R pós-0,15% de custos);
 *  3. Funil Duplo Ao Vivo: Universo 500+ -> Filtra TOP 10 Confluência -> Promove TOP 5 Elite para
 *     auditoria com candles reais nas 3 Engines Especialistas em Paralelo (OU lógico por momento da onda):
 *       - ENGINE 1: 🔥 Estouro de Caixa R4/R5 + Virada Minuto Zero (Largada imediata na compressão)
 *       - ENGINE 2: 🔄 Reload / Incubadora (Pullback limpo EMA29 / EMA46 4h + Sessão Esfriou)
 *       - ENGINE 3: 🧲 Sniper Sweep & Rompimento Causal de LTB (Limpeza Spring + Stop curto no pavio)
 *  4. No index.html, unifica Macro G1–G8, Lentes Força BTC, Curadoria C1–C3 e 4 Pilares em um único
 *     Super Painel de Comando com abas limpas (evitando empilhar 4 blocos gigantes no celular).
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosSuperFunnel = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosSuperFunnel = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var ROUNDTRIP_COST = 0.0015; // 0,10% taxas Taker ida/volta + 0,05% slippage
  var STYLE_ID = 'eq-super-funnel-style-v1';
  var HOST_ID = 'eq-super-funnel-cockpit';
  var LS_PREFS_KEY = 'eq5_super_funnel_prefs_v1';
  var LS_C3_KEY = 'eq5_curadoria_c3_list_v1';
  var LS_WATCHLIST_KEY = 'eq5_my_watchlist_v1';
  var LS_PREV_EB5_KEY = 'eq5_super_prev_eb5_v1';
  var PENDING_ORDER_KEY = 'eq5_pending_4d_order';

  var NO_SURF_SYMBOLS = new Set([
    'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
    'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
  ]);

  var SKIP_META_KEYS = new Set([
    'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols',
    'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount', 'format',
    'matrix', 'coins', 'data', 'stagessummary', 'stagescatalog', 'sessionticks',
    'updatediso', 'updatedat', 'version', 'count', 'total', 'ok', 'status'
  ]);

  // As 3 Engines Especialistas Paralelas (cada uma domina um momento exato da onda)
  var SPECIALIST_ENGINES = Object.freeze({
    ENGINE_1: {
      id: 'ENGINE_1',
      code: 'E1_BOX_IGNITION',
      badge: '🔥 ENGINE 1',
      name: 'Estouro de Caixa R4/R5 + Virada Minuto Zero',
      momentLabel: 'Largada da Compressão (Minuto Zero)',
      color: '#00ff88',
      ruleIds: [
        'IGN_INTENSE_BOX_BREAKOUT',
        'IGN_DECISION_ZONE_RELEASE',
        'IGN_A_PLUS_COIL_SQUEEZE',
        'IGN_EASSETS_TIMELINE_FUSION',
        'IGN_EARLY_EXPLOSION',
        'IGN_PURE_TRANSITION'
      ]
    },
    ENGINE_2: {
      id: 'ENGINE_2',
      code: 'E2_RELOAD_INCUBATOR',
      badge: '🔄 ENGINE 2',
      name: 'Reload LPS / Incubadora (EMA 29 & 4h HL)',
      momentLabel: '1º Pullback / Re-Ignição Pós-Descanso',
      color: '#38bdf8',
      ruleIds: [
        'WYCKOFF_LIQ_RELOAD_50',
        'IGN_SUPER_WAVE_RUNNER',
        'IGN_BTC_DECOUPLED_LEADER',
        'ENCRYPTOS_6PILLARS_SYNC_V4',
        'IGN_SCORE_SNIPER_74'
      ]
    },
    ENGINE_3: {
      id: 'ENGINE_3',
      code: 'E3_SWEEP_LTB',
      badge: '🧲 ENGINE 3',
      name: 'Sniper Sweep de Liquidez & Rompimento LTB',
      momentLabel: 'Limpeza de Fundo (Spring) / Quebra de LTB',
      color: '#f59e0b',
      ruleIds: [
        'IGN_LIQUIDITY_SWEEP_SNIPER',
        'IGN_SNIPER_COMPLETE_V35',
        'IGN_SHORT_SQUEEZE_WAVE',
        'NEURAL_16D_MEGA_40_50'
      ]
    }
  });

  var SUB_BOT_LABELS = Object.freeze({
    G1: 'Flush Acumulação',
    G2: 'Compressão Médias',
    G3: 'Top 20 Pós-Reset',
    G4: 'Correção Top 10',
    G5: 'Alpha Pós-Reset',
    G6: 'Fundo Comprimido',
    G7: 'Long Hunter',
    G8: 'Virada LTB'
  });

  var klineCache = new Map();
  var prevEb5Mem = {};
  var flippedTsMem = {};

  var state = {
    activeDrawer: 'funnel', // 'funnel' | 'macro' | 'lenses' | 'curadoria'
    tf: '15m',
    autoPaper: false,
    leverage: 10,
    universeCount: 0,
    shieldBlockedCount: 0,
    btcRegime: null,
    top10: [],
    top5Audited: [],
    auditing: false,
    lastAuditTs: 0,
    lastAuditKey: '',
    autoFiredMap: {},
    manualCoinsFallback: {}
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS (SAFARI iOS & NODE.JS 20 VM SAFE)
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
    return String(sym || '').toUpperCase().replace(/USDT$/, '');
  }

  function numScalar(v, fb) {
    var fallback = fb === undefined ? null : fb;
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
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + n.toFixed(0);
  }

  function calcEmaLast(arr, period) {
    if (!Array.isArray(arr) || !arr.length) return 0;
    var k = 2 / (period + 1);
    var prev = Number(arr[0]) || 0;
    for (var i = 1; i < arr.length; i++) {
      var v = Number(arr[i]);
      if (Number.isFinite(v)) prev = v * k + prev * (1 - k);
    }
    return prev;
  }

  function notifyToast(msg, tone) {
    if (root && typeof root.showToast === 'function') {
      try { root.showToast(msg, tone === 'err' ? 'error' : 'success'); return; } catch (_) {}
    }
    if (typeof document === 'undefined' || !document.body) return;
    var el = document.getElementById('eq-sf-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-sf-toast';
      el.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:99999;padding:10px 16px;border-radius:8px;font-size:13px;font-family:sans-serif;box-shadow:0 4px 12px rgba(0,0,0,0.3);transition:opacity 0.3s;';
      document.body.appendChild(el);
    }
    el.style.background = tone === 'err' ? '#ef4444' : '#10b981';
    el.style.color = '#fff';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(window._eqSfToastTimer);
    window._eqSfToastTimer = setTimeout(function() {
      el.style.opacity = '0';
    }, 3000);
  }

  return {
    render: render
  };
})(typeof window !== 'undefined' ? window : this);
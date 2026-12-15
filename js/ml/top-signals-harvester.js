/**
 * ENCRYPTOS QUANT v5 — COLETOR FORENSE DE SINAIS TOP & GERADOR DE DOSSIÊ P/ SUPER MOTOR
 * Arquivo Oficial: js/ml/top-signals-harvester.js (v1.0.0)
 * Global / Node:   window.EncryptosTopHarvester
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS (iPhone) & Desktop • Stealth Carbono
 *
 * O que este módulo faz:
 *  1. Injeta o botão "🏆 Coletar TOP p/ Super Motor" direto no Banco de Sinais (signals-db.html),
 *     no modal/topo do Backtest Lote (backtest.html) e nos menus Studio do ecossistema.
 *  2. Varre e desduplica todas as fontes reais da sua nuvem Firebase + cache local:
 *     - /encryptos_v5/ml_curation_vault (suas moedas curadas GOLD, APPROVED e TRAP_VETO, respeitando deletedIds);
 *     - /encryptos_v5/telegram_cloud_state (posições abertas campeãs em watching + encerradas em history);
 *     - /encryptos_v5/ml_top3_tracker (MEGA_40_50, MEGA_WIN e WIN maturadas nas 3 gavetas E1/E2/E3);
 *     - /encryptos_v5/neural_pattern_vault (raízes forenses 16D) & /encryptos_v5/champion_playbooks;
 *     - /encryptos_v5/ml_brain_live & /encryptos_v5/telegram_cloud_config (pesos e cortes atuais).
 *  3. Reconstrói a Autópsia Forense Causal na vela exata da entrada (t0) buscando candles reais na
 *     Binance USD-M (fapi -> Binance Vision c/ suporte 1000x/Alpha-Perp), medindo:
 *     - MFE%, MAE% (calor máximo real em ATR antes de +1.5R), tempo até 0x0, pullback máximo no surf;
 *     - Confluências reais presentes na vela t0;
 *     - Ranking de "Falsos Vetos" (quais travas rígidas da engine atual teriam bloqueado suas moedas GOLD,
 *       como Corredor < 1.25R dentro de Caixa R3-R5, Pavio > 42% em Alpha Sweep ou CVD 4v negativo em absorção).
 *  4. Gera um Dossiê Quantitativo Compacto (Blueprint Estatístico + Assinatura vec16 TOP vs TRAP + JSON)
 *     com cópia síncrona 1-toque 100% compatível com Safari iOS para colar direto no chat e calibrar o Super Motor.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EncryptosTopHarvester = api;
  }
  if (typeof window !== 'undefined') {
    window.EncryptosTopHarvester = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var STYLE_ID = 'eq-top-harvester-style-v1';
  var MODAL_ID = 'eq-top-harvester-modal-v1';
  var ROUNDTRIP_COST_PCT = 0.15;

  /* 16 Índices Canônicos Invioláveis do Vetor vec16 (Seção 6.1) */
  var VEC16_NAMES = [
    '00_OI_Fluxo',
    '01_LSR_Squeeze',
    '02_Compressao_R3_R5',
    '03_Salto_TPS_HFT',
    '04_CVD_Agressor_4v',
    '05_Forca_vs_BTC',
    '06_Sweep_Reload_LPS',
    '07_Saida_Caixa_SOS',
    '08_Fechamento_AntiTrap',
    '09_Proximidade_Base_ATR',
    '10_Aceleracao_EXP_USD',
    '11_RSI_Saudavel',
    '12_Regime_BTC_Seguro',
    '13_Ima_vs_Vacuo_Liquidez',
    '14_Expansao_Volume',
    '15_Alinhamento_EMAs'
  ];

  var NO_SURF_MAJORS = {
    BTCUSDT: 1, ETHUSDT: 1, USDCUSDT: 1, FDUSDUSDT: 1, BUSDUSDT: 1,
    TUSDUSDT: 1, DAIUSDT: 1, PAXGUSDT: 1, XAUTUSDT: 1, BTCDOMUSDT: 1, EURUSDT: 1
  };

  var LEGACY_SPOT_MAJORS = {
    BTC: 1, ETH: 1, BNB: 1, SOL: 1, XRP: 1, ADA: 1, DOGE: 1, TRX: 1, AVAX: 1, LINK: 1,
    DOT: 1, POL: 1, LTC: 1, BCH: 1, UNI: 1, ATOM: 1,NEAR: 1, AAVE: 1, INJ: 1, SUI: 1, APT: 1, ARB: 1, OP: 1
  };

  var TF_SECONDS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };

  var runtime = {
    running: false,
    mode: 'GOLD_AND_MEGA', // 'GOLD_AND_MEGA' | 'ONLY_CURATED' | 'ELITE_15'
    minMfePct: 8.0,
    maxSignals: 35,
    deepCandleAutopsy: true,
    lastReportText: '',
    lastPayloadObj: null,
    lastTopList: [],
    lastTrapList: [],
    perpOnlySet: null
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE, ZERO ALERT / CONFIRM / PROMPT)
   * ========================================================================= */
  function safeLsGet(key, fallback) {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      }
    } catch (_) {}
    return fallback;
  }

  function num(v, fb) {
    var d = fb === undefined ? 0 : fb;
    if (Array.isArray(v)) {
      if (!v.length) return d;
      var last = v[v.length - 1];
      var n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : d;
    }
    var p = parseFloat(v);
    return Number.isFinite(p) ? p : d;
  }

  function r2(v) {
    var n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
  }

  function r3(v) {
    var n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(3)) : 0;
  }

  function clamp(v, lo, hi) {
    var n = Number(v);
    return !Number.isFinite(n) ? lo : (n < lo ? lo : (n > hi ? hi : n));
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c;
    });
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    if (s.length >= 2 && s.length <= 14 && !/(USDT|USDC|BUSD|FDUSD)$/.test(s)) s += 'USDT';
    return s;
  }

  function normTf(raw) {
    var t = String(raw || '15m').trim().toLowerCase();
    return TF_SECONDS[t] ? t : '15m';
  }

  function normSec(ts) {
    var n = Number(ts) || 0;
    if (n <= 0) return 0;
    return n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
  }

  function isValidVec16(v) {
    return Array.isArray(v) && v.length === 16 && v.every(function (x) { return Number.isFinite(Number(x)); });
  }

  function percentile(sortedArr, p) {
    if (!sortedArr || !sortedArr.length) return 0;
    if (sortedArr.length === 1) return r2(sortedArr[0]);
    var idx = clamp((p / 100) * (sortedArr.length - 1), 0, sortedArr.length - 1);
    var lo = Math.floor(idx);
    var hi = Math.ceil(idx);
    var frac = idx - lo;
    return r2(sortedArr[lo] * (1 - frac) + sortedArr[hi] * frac);
  }

  function fmtPx(p) {
    var n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1000) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function showMiniToast(msg, isBad) {
    if (typeof document === 'undefined') return;
    var id = 'eq-harvester-toast';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed;top:max(14px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:120;padding:8px 16px;border-radius:999px;background:#0c0c0e;border:1px solid #32323b;color:#f4f4f5;font:600 12px "Inter",system-ui,sans-serif;box-shadow:0 14px 36px rgba(0,0,0,0.85);display:none;align-items:center;gap:8px;max-width:90vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      document.body.appendChild(el);
    }
    var dotCol = isBad ? '#ff1e42' : '#00ff88';
    el.innerHTML = '<span style="width:7px;height:7px;border-radius:99px;background:' + dotCol + ';box-shadow:0 0 8px ' + dotCol + ';flex-shrink:0;"></span><span>' + esc(msg) + '</span>';
    el.style.display = 'inline-flex';
    clearTimeout(el.__tm);
    el.__tm = setTimeout(function () { el.style.display = 'none'; }, 3000);
  }

  /* Cópia 100% Síncrona no Clique (Nunca bloqueada pelo Safari iOS) */
  function copyTextSyncSafe(text) {
    if (!text) return false;
    var copied = false;
    try {
      var ta = document.getElementById('eq-th-output-ta');
      if (ta) {
        ta.value = text;
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, text.length);
        copied = Boolean(document.execCommand && document.execCommand('copy'));
      }
    } catch (_) {}

    if (!copied && typeof document !== 'undefined') {
      try {
        var temp = document.createElement('textarea');
        temp.value = text;
        temp.setAttribute('readonly', 'readonly');
        temp.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;';
        document.body.appendChild(temp);
        temp.focus();
        temp.select();
        temp.setSelectionRange(0, text.length);
        copied = Boolean(document.execCommand && document.execCommand('copy'));
        temp.remove();
      } catch (_) {}
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).catch(function () {});
        copied = true;
      }
    } catch (_) {}

    return copied;
  }

  /* =========================================================================
   * 2. CONEXÃO DIRETA AO FIREBASE RTDB + SUPABASE OPCIONAL + CACHE LOCAL
   * ========================================================================= */
  function getFirebaseCreds() {
    var cfg = safeLsGet(CLOUD_CFG_KEY, {}) || {};
    var url = String(cfg.dbUrl || cfg.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(firebaseio\.com|firebasedatabase\.app)/i.test(url)) {
      url = DEFAULT_FB_URL;
    }
    var sec = String(cfg.authSecret || cfg.secret || cfg.auth || '').trim();
    return { url: url, authQ: sec ? ('?auth=' + encodeURIComponent(sec)) : '' };
  }

  async function fbGetNode(nodePath) {
    var cred = getFirebaseCreds();
    var clean = String(nodePath || '').replace(/^\/+/, '');
    try {
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tm = ctl ? setTimeout(function () { ctl.abort(); }, 9000) : null;
      var res = await fetch(cred.url + '/encryptos_v5/' + clean + '.json' + cred.authQ, {
        cache: 'no-store',
        signal: ctl ? ctl.signal : undefined
      });
      if (tm) clearTimeout(tm);
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  async function fetchSupabaseGoldSamplesSafe() {
    var sbCfg = safeLsGet('eq_supabase_direct_cfg_v1', null);
    if (!sbCfg || !sbCfg.url || !sbCfg.key) return [];
    var baseUrl = String(sbCfg.url).trim().replace(/\/+$/, '').replace(/\/rest\/v1.*$/i, '');
    var key = String(sbCfg.key).trim();
    var headers = { apikey: key, Accept: 'application/json' };
    if (key.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + key;
    try {
      var res = await fetch(baseUrl + '/rest/v1/ml_samples?y_win=eq.1&mfe_pct=gte.6&order=mfe_pct.desc&limit=80', { headers: headers });
      if (!res.ok) return [];
      var arr = await res.json();
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function readLocalCurationBackup() {
    var keys = ['ml_curation_vault', 'eq_ml_curation_vault_v1', 'eq5_ml_curation_vault_v1', 'eq_signals_curation_v1'];
    var mergedApproved = {};
    var mergedDeleted = {};
    for (var i = 0; i < keys.length; i++) {
      var obj = safeLsGet(keys[i], null);
      if (!obj || typeof obj !== 'object') continue;
      if (obj.approvedById && typeof obj.approvedById === 'object') {
        Object.assign(mergedApproved, obj.approvedById);
      }
      if (obj.deletedIds && typeof obj.deletedIds === 'object') {
        Object.assign(mergedDeleted, obj.deletedIds);
      }
    }
    return { approvedById: mergedApproved, deletedIds: mergedDeleted };
  }

  async function loadAlphaPerpRegistrySet() {
    if (runtime.perpOnlySet) return runtime.perpOnlySet;
    var set = {};
    var cached = safeLsGet('eq5_binance_alpha_registry_v1', null);
    var manual = safeLsGet('eq5_binance_alpha_manual_v1', null);
    if (cached && Array.isArray(cached.perpOnlySyms)) {
      cached.perpOnlySyms.forEach(function (s) { set[normSym(s)] = 1; });
    }
    if (manual && typeof manual === 'object') {
      Object.keys(manual).forEach(function (k) { if (manual[k]) set[normSym(k)] = 1; });
    }
    if (Object.keys(set).length > 10) {
      runtime.perpOnlySet = set;
      return set;
    }
    try {
      var pair = await Promise.all([
        fetch('https://fapi.binance.com/fapi/v1/exchangeInfo').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch('https://data-api.binance.vision/api/v3/exchangeInfo').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      ]);
      var fapi = pair[0], spot = pair[1], spotBases = {};
      if (spot && Array.isArray(spot.symbols)) {
        spot.symbols.forEach(function (s) {
          if (s && s.status === 'TRADING') {
            spotBases[String(s.baseAsset || '').toUpperCase().replace(/^(1000000|1000)/, '')] = 1;
          }
        });
      }
      if (fapi && Array.isArray(fapi.symbols) && Object.keys(spotBases).length > 30) {
        fapi.symbols.forEach(function (s) {
          if (s && s.status === 'TRADING' && s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT') {
            var sym = normSym(s.symbol);
            var base = sym.replace(/USDT$/, '').replace(/^(1000000|1000)/, '');
            if (!spotBases[base] && !LEGACY_SPOT_MAJORS[base]) set[sym] = 1;
          }
        });
      }
    } catch (_) {}
    runtime.perpOnlySet = set;
    return set;
  }

  function isIdDeleted(deletedMap, rawId) {
    if (!deletedMap || !rawId) return false;
    var s = String(rawId);
    var stripped = s.replace(/^(TOP3_|TG_|VAULT_)/, '');
    return Boolean(deletedMap[s] || deletedMap[stripped] || deletedMap['TOP3_' + stripped]);
  }

  /* =========================================================================
   * 3. CONSOLIDAÇÃO & DESDUPLICAÇÃO DE TODAS AS FONTES DO BANCO DE SINAIS
   * ========================================================================= */
  function collectUnifiedCandidates(rawNodes, perpSet) {
    var curCloud = rawNodes.curation || {};
    var curLocal = readLocalCurationBackup();
    var approvedById = Object.assign({}, curLocal.approvedById, curCloud.approvedById || {});
    var deletedIds = Object.assign({}, curLocal.deletedIds, curCloud.deletedIds || {});

    var rawList = [];

    function pushCandidate(item) {
      if (!item || !item.symbol) return;
      var sym = normSym(item.symbol);
      if (!sym || isIdDeleted(deletedIds, item.id)) return;
      if (NO_SURF_MAJORS[sym] && item.curationStatus !== 'GOLD') return;

      var base = sym.replace(/USDT$/, '').replace(/^(1000000|1000)/, '');
      var isAlpha = Boolean((perpSet && perpSet[sym]) || /ALPHA/i.test(item.setupTag || '') || (!LEGACY_SPOT_MAJORS[base] && perpSet && Object.keys(perpSet).length === 0));
      var lev = Math.max(1, num(item.leverage, 10));
      var mfe = r2(Math.max(0, num(item.mfePct, 0)));
      var mae = r2(Math.abs(num(item.maePct, 0)));
      var netSpot = Number.isFinite(Number(item.netPct)) ? r2(item.netPct) : r2(mfe * 0.72 - ROUNDTRIP_COST_PCT);
      var roe = Number.isFinite(Number(item.roePct)) && Number(item.roePct) !== 0
        ? r2(item.roePct)
        : r2(netSpot * lev);

      rawList.push({
        id: String(item.id || (sym + '_' + (item.timeSec || 0))),
        source: item.source || 'CLOUD',
        curationStatus: item.curationStatus || 'AUTO', // 'GOLD' | 'APPROVED' | 'TRAP_VETO' | 'AUTO'
        isOpenLive: Boolean(item.isOpenLive),
        symbol: sym,
        tf: normTf(item.tf || '15m'),
        side: String(item.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG',
        subBotId: item.subBotId || null,
        isAlphaPerp: isAlpha,
        leverage: lev,
        timeSec: normSec(item.timeSec),
        entryPrice: num(item.entryPrice, 0),
        peakOrExitPrice: num(item.exitPrice, 0),
        mfePct: mfe,
        maePct: mae,
        netPct: netSpot,
        roePct: roe,
        barsToBe: item.barsToBe !== undefined ? item.barsToBe : null,
        setupTag: String(item.setupTag || '').trim(),
        statusReason: String(item.statusReason || '').trim(),
        savedAlerts: Array.isArray(item.alerts) ? item.alerts : [],
        savedConfluences: Array.isArray(item.confluences) ? item.confluences : [],
        panelSnap: item.panelSnap || null,
        vec16: isValidVec16(item.vec16) ? item.vec16.map(r3) : null,
        priorityWeight: item.curationStatus === 'GOLD' ? 100 : (item.curationStatus === 'APPROVED' ? 85 : (item.curationStatus === 'TRAP_VETO' ? 80 : 50))
      });
    }

    /* A) Cofre de Curadoria Manual (signals-db.html & backtest-telegram-paper.js) */
    Object.keys(approvedById).forEach(function (k) {
      var ap = approvedById[k];
      if (!ap || typeof ap !== 'object') return;
      var st = String(ap.status || 'APPROVED').toUpperCase();
      var isTrap = st === 'TRAP_VETO' || Number(ap.y_win) === 0;
      pushCandidate({
        id: ap.id || k,
        source: 'CURATION_VAULT',
        curationStatus: isTrap ? 'TRAP_VETO' : (st === 'GOLD' ? 'GOLD' : 'APPROVED'),
        symbol: ap.symbol || ap.s,
        tf: ap.tf || '5m',
        side: ap.side || 'LONG',
        subBotId: ap.subBotId || ap.botId || null,
        leverage: ap.leverage || 10,
        timeSec: ap.timeSec || ap.candle_time || ap.openedSec || ap.savedAt,
        entryPrice: ap.entryPrice || ap.entry || ap.p0,
        exitPrice: ap.exitPrice || ap.currentPrice || ap.exit,
        mfePct: ap.mfePct !== undefined ? ap.mfePct : ap.mfe,
        maePct: ap.maePct !== undefined ? ap.maePct : ap.mae,
        netPct: ap.netPct,
        roePct: ap.roePct,
        setupTag: ap.setupTag || ap.setup || ap.bucket || '',
        statusReason: ap.exitReason || ap.reason || ap.motivo || '',
        alerts: ap.alerts || ap.warnings,
        confluences: ap.confluences,
        vec16: ap.vec16
      });
    });

    /* B) Posições Abertas e Histórico do Bot 24/7 (telegram_cloud_state) */
    var tg = rawNodes.tgState || {};
    if (tg.watching && typeof tg.watching === 'object') {
      Object.keys(tg.watching).forEach(function (symKey) {
        var w = tg.watching[symKey];
        if (!w || typeof w !== 'object') return;
        var ent = num(w.entry, 0);
        var cur = num(w.lastPrice, ent);
        var lev = Math.max(1, num(w.leverage, 10));
        var isShort = String(w.side || 'LONG').toUpperCase() === 'SHORT';
        var liveSpot = ent > 0 ? ((isShort ? (ent - cur) : (cur - ent)) / ent) * 100 : 0;
        var mfe = Math.max(num(w.mfePct, 0), liveSpot);
        pushCandidate({
          id: w.id || ('WATCH_' + symKey + '_' + (w.openedSec || 0)),
          source: 'BOT_WATCHING_OPEN',
          curationStatus: 'AUTO',
          isOpenLive: true,
          symbol: w.symbol || symKey,
          tf: w.tf || (rawNodes.tgConfig && rawNodes.tgConfig.engineTf) || '5m',
          side: w.side || 'LONG',
          subBotId: w.subBotId || null,
          leverage: lev,
          timeSec: w.openedSec || w.openedAt,
          entryPrice: ent,
          exitPrice: cur,
          mfePct: mfe,
          maePct: w.maePct || 0,
          netPct: r2(liveSpot - ROUNDTRIP_COST_PCT),
          roePct: r2((liveSpot - ROUNDTRIP_COST_PCT) * lev),
          setupTag: w.setupTag || w.trapType || w.engineName || '',
          statusReason: w.beLocked ? 'PARCIAL / 0x0 TRAVADO · SURF LIVRE' : 'POSIÇÃO ABERTA AO VIVO',
          vec16: w.vec16
        });
      });
    }

    (Array.isArray(tg.history) ? tg.history : []).forEach(function (h) {
      if (!h || !h.symbol || h.mlOutcome === 'BE_SCRATCH') return;
      var roe = num(h.roePct, 0);
      var lev = Math.max(1, num(h.leverage, 10));
      var mfe = Math.max(num(h.mfePct, 0), roe > 0 ? roe / lev : 0);
      var isTrap = roe <= -4.5 || h.mlOutcome === 'LOSS_TRAP';
      pushCandidate({
        id: h.id || ('TG_' + h.symbol + '_' + (h.openedSec || 0)),
        source: 'BOT_24H_HISTORY',
        curationStatus: isTrap ? 'TRAP_AUTO' : 'AUTO',
        symbol: h.symbol,
        tf: h.tf || '15m',
        side: h.side || 'LONG',
        subBotId: h.subBotId || null,
        leverage: lev,
        timeSec: h.openedSec || h.openedAt || h.closedAt,
        entryPrice: h.entry,
        exitPrice: h.exit,
        mfePct: mfe,
        maePct: h.maePct || (roe < 0 ? Math.abs(roe / lev) : 0),
        netPct: h.netPct !== undefined ? h.netPct : (roe / lev),
        roePct: roe,
        setupTag: h.setupTag || h.trapType || '',
        statusReason: h.reason || h.mlOutcome || '',
        vec16: h.vec16
      });
    });

    /* C) Rastreador Top 3 24h (ml_top3_tracker: active + historyCompact) */
    var t3 = rawNodes.top3 || {};
    Object.values(t3.active || {}).forEach(function (a) {
      if (!a || !a.s || num(a.mfe, 0) < 4.0) return;
      pushCandidate({
        id: 'TOP3_' + (a.id || (a.s + '_' + a.t0)),
        source: 'TOP3_TRACKER_LIVE',
        curationStatus: 'AUTO',
        isOpenLive: true,
        symbol: a.s,
        tf: '15m',
        side: 'LONG',
        leverage: 10,
        timeSec: a.t0,
        entryPrice: a.p0,
        exitPrice: a.pMax || a.pNow,
        mfePct: a.mfe,
        maePct: a.mae,
        netPct: r2(num(a.retNow, a.mfe * 0.7) - ROUNDTRIP_COST_PCT),
        barsToBe: a.tBe !== null && a.tBe !== undefined ? Math.max(1, Math.round(a.tBe / 15)) : null,
        setupTag: a.bkt || 'E1_WAVE_START',
        statusReason: 'Top 3 em Acompanhamento (' + (a.lbl || 'TRACKING') + ')',
        panelSnap: Array.isArray(a.f) ? { oiTr5: a.f[0], lsrTr5: a.f[1], lsr5: a.f[2], tps1: a.f[3], tpsR: a.f[4], tl: a.f[5], exp5: a.f[6], eb5: a.f[7], maxRng: a.f[8], rsi5: a.f[9] } : null,
        vec16: a.v16
      });
    });

    (Array.isArray(t3.historyCompact) ? t3.historyCompact : []).forEach(function (h) {
      if (!h || !h.s || h.lbl === 'SCRATCH' || h.lbl === 'TRACKING') return;
      var isTrap = h.lbl === 'TRAP_LOSS';
      pushCandidate({
        id: 'TOP3_' + (h.id || (h.s + '_' + h.t0)),
        source: 'TOP3_TRACKER_MATURED',
        curationStatus: isTrap ? 'TRAP_AUTO' : 'AUTO',
        symbol: h.s,
        tf: '15m',
        side: 'LONG',
        leverage: 10,
        timeSec: h.t0,
        entryPrice: h.p0,
        mfePct: h.mfe,
        maePct: h.mae,
        netPct: h.netPct !== undefined ? h.netPct : (num(h.rEnd, 0) - ROUNDTRIP_COST_PCT),
        barsToBe: h.tBe !== null && h.tBe !== undefined ? Math.max(1, Math.round(h.tBe / 15)) : null,
        setupTag: h.bkt || 'E1_WAVE_START',
        statusReason: h.lbl || '',
        panelSnap: Array.isArray(h.f) ? { oiTr5: h.f[0], lsrTr5: h.f[1], lsr5: h.f[2], tps1: h.f[3], tpsR: h.f[4], tl: h.f[5], exp5: h.f[6], eb5: h.f[7], maxRng: h.f[8], rsi5: h.f[9] } : null,
        vec16: h.v16
      });
    });

    /* D) Cofre Forense Neural 16D (neural_pattern_vault) */
    var nv = rawNodes.neuralVault || {};
    Object.keys(nv).forEach(function (vk) {
      var v = nv[vk];
      if (!v || typeof v !== 'object' || !v.symbol) return;
      var isTrap = v.outcome === 'LOSS' || v.kind === 'TRAP_STOP';
      pushCandidate({
        id: v.id || vk,
        source: 'NEURAL_VAULT_16D',
        curationStatus: v.isGold && !isTrap ? 'GOLD' : (isTrap ? 'TRAP_AUTO' : 'AUTO'),
        symbol: v.symbol,
        tf: v.tf || '15m',
        side: v.side || 'LONG',
        leverage: 10,
        timeSec: v.time || v.savedAt,
        entryPrice: v.entryPrice,
        mfePct: v.mfePct,
        maePct: v.maePct,
        netPct: v.netPct,
        barsToBe: v.barsToBe,
        setupTag: v.setupTag || v.bucket || v.kind || '',
        statusReason: v.exitReason || '',
        vec16: v.vec16
      });
    });

    /* E) Moldes de Moedas Campeãs Clonadas (champion_playbooks) */
    var pbList = (rawNodes.playbooks && Array.isArray(rawNodes.playbooks.items)) ? rawNodes.playbooks.items : [];
    pbList.forEach(function (pb) {
      if (!pb || !pb.symbol) return;
      pushCandidate({
        id: pb.id || ('PB_' + pb.symbol + '_' + (pb.createdAt || 0)),
        source: 'CHAMPION_PLAYBOOK',
        curationStatus: 'GOLD',
        symbol: pb.symbol,
        tf: pb.tf || '15m',
        side: pb.side || 'LONG',
        leverage: (pb.executionRecipe && pb.executionRecipe.recommendedLeverage) || 10,
        timeSec: pb.entryTimeSec || pb.createdAt,
        entryPrice: pb.entryPrice || 0,
        mfePct: pb.avgMfePct || pb.mfePct || 12,
        maePct: pb.avgMaePct || pb.maePct || 0.9,
        setupTag: (pb.executionRecipe && pb.executionRecipe.bestSurfLabel) || 'CHAMPION_CLONE',
        panelSnap: pb.panelFingerprint || null,
        vec16: pb.vec16
      });
    });

    /* F) Amostras Top do Supabase (se conectado no navegador) */
    (rawNodes.supabaseRows || []).forEach(function (sr) {
      if (!sr || !sr.symbol) return;
      pushCandidate({
        id: sr.id,
        source: 'SUPABASE_SQL',
        curationStatus: sr.y_mega ? 'GOLD' : 'AUTO',
        symbol: sr.symbol,
        tf: sr.tf || '15m',
        side: 'LONG',
        leverage: 10,
        timeSec: sr.candle_time,
        entryPrice: sr.entry_price,
        mfePct: sr.mfe_pct,
        maePct: sr.mae_pct,
        netPct: sr.net_pct,
        setupTag: sr.label || '',
        vec16: sr.vec16
      });
    });

    /* Desduplicação Inteligente: funde registros da mesma moeda/direção dentro de 45 min mantendo a maior riqueza */
    rawList.sort(function (a, b) { return (b.priorityWeight - a.priorityWeight) || (b.mfePct - a.mfePct); });
    var merged = [];

    for (var i = 0; i < rawList.length; i++) {
      var cand = rawList[i];
      var dup = null;
      for (var j = 0; j < merged.length; j++) {
        var ex = merged[j];
        if (ex.symbol === cand.symbol && ex.side === cand.side) {
          var dt = (ex.timeSec > 0 && cand.timeSec > 0) ? Math.abs(ex.timeSec - cand.timeSec) : 0;
          if (ex.id === cand.id || (ex.timeSec > 0 && cand.timeSec > 0 && dt <= 2700)) {
            dup = ex;
            break;
          }
        }
      }
      if (!dup) {
        merged.push(cand);
      } else {
        if (!dup.vec16 && cand.vec16) dup.vec16 = cand.vec16;
        if (!dup.subBotId && cand.subBotId) dup.subBotId = cand.subBotId;
        if (!dup.setupTag && cand.setupTag) dup.setupTag = cand.setupTag;
        if (!dup.panelSnap && cand.panelSnap) dup.panelSnap = cand.panelSnap;
        if (!dup.savedAlerts.length && cand.savedAlerts.length) dup.savedAlerts = cand.savedAlerts;
        if (!dup.savedConfluences.length && cand.savedConfluences.length) dup.savedConfluences = cand.savedConfluences;
        if (cand.mfePct > dup.mfePct) {
          dup.mfePct = cand.mfePct;
          dup.roePct = Math.max(dup.roePct, cand.roePct);
        }
        if (dup.maePct === 0 && cand.maePct > 0) dup.maePct = cand.maePct;
        if (dup.entryPrice <= 0 && cand.entryPrice > 0) dup.entryPrice = cand.entryPrice;
        if (cand.isOpenLive) dup.isOpenLive = true;
      }
    }

    return merged;
  }

  /* =========================================================================
   * 4. AUTÓPSIA FORENSE NA VELA DA ENTRADA (t0) + FALSOS VETOS DA ENGINE ATUAL
   * ========================================================================= */
  function calcEmaSeries(vals, period) {
    var k = 2 / (period + 1);
    var out = new Array(vals.length);
    var e = vals[0] || 0;
    for (var i = 0; i < vals.length; i++) {
      e = i === 0 ? vals[i] : (vals[i] * k + e * (1 - k));
      out[i] = e;
    }
    return out;
  }

  async function fetchKlinesAroundEntry(symbol, tf, entrySec) {
    var tfSec = TF_SECONDS[tf] || 900;
    var hasTime = entrySec > 1600000000;
    var startMs = hasTime ? (entrySec - 42 * tfSec) * 1000 : 0;
    var endMs = hasTime ? (entrySec + 52 * tfSec) * 1000 : 0;
    var qTime = hasTime ? ('&startTime=' + startMs + '&endTime=' + endMs + '&limit=105') : '&limit=105';

    var attempts = [
      { url: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + tf + qTime, mult: 1 },
      { url: 'https://data-api.binance.vision/api/v3/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + tf + qTime, mult: 1 }
    ];
    if (/^1000[A-Z0-9]+USDT$/.test(symbol)) {
      attempts.push({ url: 'https://data-api.binance.vision/api/v3/klines?symbol=' + encodeURIComponent(symbol.slice(4)) + '&interval=' + tf + qTime, mult: 1000 });
    }

    for (var i = 0; i < attempts.length; i++) {
      try {
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var tm = ctl ? setTimeout(function () { ctl.abort(); }, 5500) : null;
        var res = await fetch(attempts[i].url, { signal: ctl ? ctl.signal : undefined });
        if (tm) clearTimeout(tm);
        if (!res.ok) continue;
        var arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 24) {
          var m = attempts[i].mult;
          return arr.map(function (k) {
            var c = +k[4] * m;
            var qv = +k[7] || (+k[5] * c);
            return {
              time: Math.floor(+k[0] / 1000),
              open: +k[1] * m,
              high: +k[2] * m,
              low: +k[3] * m,
              close: c,
              vol: qv,
              trades: +k[8] || 1,
              buyVol: +k[10] || (qv * 0.5)
            };
          });
        }
      } catch (_) {}
    }
    return null;
  }

  async function enrichSignalWithCandleAutopsy(sig) {
    if (!sig || !(sig.timeSec > 1600000000)) return sig;
    var bars = await fetchKlinesAroundEntry(sig.symbol, sig.tf, sig.timeSec);
    if (!bars || bars.length < 24) return sig;

    var tfSec = TF_SECONDS[sig.tf] || 900;
    var idx = -1;
    var bestDiff = Infinity;
    for (var i = 0; i < bars.length; i++) {
      var diff = Math.abs(bars[i].time - sig.timeSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        idx = i;
      }
    }
    if (idx < 14 || bestDiff > tfSec * 3) return sig;

    /* 1. Métricas Estritamente Causais até a Vela de Entrada (0 .. idx, Zero Look-Ahead!) */
    var isShort = sig.side === 'SHORT';
    var dir = isShort ? -1 : 1;
    var closes = bars.map(function (b) { return b.close; });
    var e9 = calcEmaSeries(closes, 9);
    var e21 = calcEmaSeries(closes, 21);
    var e29 = calcEmaSeries(closes, 29);
    var e50 = calcEmaSeries(closes, 50);

    var atr = 0, ag = 0, al = 0;
    for (var k = 1; k <= idx; k++) {
      var tr = Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close));
      atr = k < 14 ? tr : ((atr * 13 + tr) / 14);
      var d = closes[k] - closes[k - 1];
      var g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      ag = k <= 14 ? ((ag * (k - 1) + g) / k) : ((ag * 13 + g) / 14);
      al = k <= 14 ? ((al * (k - 1) + l) / k) : ((al * 13 + l) / 14);
    }
    var cur = bars[idx];
    var prev = bars[idx - 1];
    var entryPx = sig.entryPrice > 0 ? sig.entryPrice : cur.close;
    atr = Math.max(atr, entryPx * 0.0025);
    var atrPct = r2((atr / entryPx) * 100);
    var rsi14 = Math.round(100 - 100 / (1 + (al === 0 ? 100 : ag / al)));

    var w12 = bars.slice(Math.max(0, idx - 12), idx);
    var w20 = bars.slice(Math.max(0, idx - 20), idx);
    var w32 = bars.slice(Math.max(0, idx - 32), idx);

    var boxH12 = Math.max.apply(null, w12.map(function (b) { return b.high; }));
    var boxL12 = Math.min.apply(null, w12.map(function (b) { return b.low; }));
    var res20 = Math.max.apply(null, w20.map(function (b) { return b.high; }));
    var sup20 = Math.min.apply(null, w20.map(function (b) { return b.low; }));
    var max32 = Math.max.apply(null, w32.map(function (b) { return b.high; }));
    var min32 = Math.min.apply(null, w32.map(function (b) { return b.low; }));
    var span32 = Math.max(1e-9, max32 - min32);

    var compRatio = (boxH12 - boxL12) / span32;
    var rangeLvl = compRatio <= 0.26 ? 5 : (compRatio <= 0.36 ? 4 : (compRatio <= 0.48 ? 3 : (compRatio <= 0.62 ? 2 : 1)));

    var distBaseAtr = r2(Math.max(0, isShort ? (boxH12 - cur.close) : (cur.close - boxL12)) / atr);
    var distEma29Pct = r2((((cur.close - e29[idx]) / Math.max(1e-9, e29[idx])) * 100) * dir);
    var roomToResAtr = r2(Math.max(0, isShort ? (cur.close - sup20) : (res20 - cur.close)) / atr);
    if (isShort ? (cur.close <= sup20 * 1.001) : (cur.close >= res20 * 0.999)) {
      /* Rompeu o teto local de 20 velas: corredor livre aberto! */
      roomToResAtr = 3.5;
    }

    var span = Math.max(1e-9, cur.high - cur.low);
    var bodyPct = r2((Math.abs(cur.close - cur.open) / span) * 100);
    var rejectWickPct = r2(((isShort ? (Math.min(cur.open, cur.close) - cur.low) : (cur.high - Math.max(cur.open, cur.close))) / span) * 100);
    var sweepWickPct = r2(((isShort ? (cur.high - Math.max(cur.open, cur.close)) : (Math.min(cur.open, cur.close) - cur.low)) / span) * 100);

    var avgTrd = Math.max(1, w12.reduce(function (s, b) { return s + (b.trades || 1); }, 0) / w12.length);
    var avgVol = Math.max(1e-9, w12.reduce(function (s, b) { return s + b.vol; }, 0) / w12.length);
    var tpsJump = r2((cur.trades || avgTrd) / avgTrd);
    var volRatio = r2(cur.vol / avgVol);
    var sellVol1 = Math.max(1e-9, cur.vol - cur.buyVol);
    var takerRatio = r2(isShort ? (sellVol1 / Math.max(1e-9, cur.buyVol)) : (cur.buyVol / sellVol1));

    var d4 = 0, v4 = 0;
    for (var cIdx = Math.max(0, idx - 3); cIdx <= idx; cIdx++) {
      d4 += (2 * bars[cIdx].buyVol - bars[cIdx].vol);
      v4 += Math.max(1e-9, bars[cIdx].vol);
    }
    var cvd4Pct = r2((d4 / v4) * 100);

    var sweptFloorOrTop = isShort
      ? (Math.max(cur.high, prev.high) > boxH12 * 1.0004 && cur.close < boxH12)
      : (Math.min(cur.low, prev.low) < boxL12 * 0.9996 && cur.close > boxL12);
    var brokeBox = isShort ? (cur.close < boxL12) : (cur.close > boxH12);
    var emaReload = !isShort
      ? (e21[idx] > e50[idx] && cur.low <= e21[idx] * 1.008 && cur.close >= e21[idx])
      : (e21[idx] < e50[idx] && cur.high >= e21[idx] * 0.992 && cur.close <= e21[idx]);

    /* 2. Física Pós-Entrada da Onda (idx + 1 .. idx + 48) */
    var maxFavPx = entryPx, maxAdvBeforeBePx = entryPx;
    var hit15R = false, barsTo15R = null, barsToPeak = 0;
    var runningPeakPx = entryPx, maxPullbackBeforePeakAtr = 0, ddAtPeakAtr = 0;

    var endPost = Math.min(bars.length - 1, idx + 48);
    for (var f = idx + 1; f <= endPost; f++) {
      var fb = bars[f];
      var favPx = isShort ? fb.low : fb.high;
      var advPx = isShort ? fb.high : fb.low;

      if (!hit15R) {
        if (isShort ? (advPx > maxAdvBeforeBePx) : (advPx < maxAdvBeforeBePx)) {
          maxAdvBeforeBePx = advPx;
        }
        if (((favPx - entryPx) * dir) >= atr * 1.5) {
          hit15R = true;
          barsTo15R = f - idx;
        }
      }

      if (isShort ? (favPx < runningPeakPx) : (favPx > runningPeakPx)) {
        runningPeakPx = favPx;
      }
      var curPullbackAtr = ((runningPeakPx - advPx) * dir) / atr;
      if (curPullbackAtr > maxPullbackBeforePeakAtr) {
        maxPullbackBeforePeakAtr = curPullbackAtr;
      }

      if (isShort ? (favPx < maxFavPx) : (favPx > maxFavPx)) {
        maxFavPx = favPx;
        barsToPeak = f - idx;
        ddAtPeakAtr = r2(maxPullbackBeforePeakAtr);
      }
    }

    var calcMfePct = r2((((maxFavPx - entryPx) * dir) / entryPx) * 100);
    var calcMaeBeforeBePct = r2((((entryPx - maxAdvBeforeBePx) * dir) / entryPx) * 100);
    if (calcMfePct > sig.mfePct) sig.mfePct = calcMfePct;
    if (sig.maePct <= 0 && calcMaeBeforeBePct > 0) sig.maePct = calcMaeBeforeBePct;
    if (sig.entryPrice <= 0) sig.entryPrice = entryPx;

    /* 3. Auditoria de Falsos Vetos (O que a Engine rígida teria bloqueado nesta moeda!) */
    var falseVetos = [];
    if (roomToResAtr < 1.25) falseVetos.push('CORREDOR_CURTO_CAIXA(<1.25R:' + roomToResAtr + 'R)');
    if (rejectWickPct > 42) falseVetos.push('PAVIO_SUP_RIGIDO_42(' + rejectWickPct + '%)');
    if (cvd4Pct * dir < 0) falseVetos.push('CVD_4V_ABSORCAO_PASSIVA(' + cvd4Pct + '%)');
    if (tpsJump < 1.18) falseVetos.push('TPS_RAIZ_SILENCIOSA(' + tpsJump + 'x)');
    if (distBaseAtr > 1.55) falseVetos.push('DIST_BASE_2A_ONDA(' + distBaseAtr + 'ATR)');
    if (distEma29Pct > 3.9) falseVetos.push('DIST_EMA29_MOMENTUM(+' + distEma29Pct + '%)');
    if (!isShort && rsi14 > 68) falseVetos.push('RSI_IGNICAO_ALTA(' + rsi14 + ')');

    var archetype = sweptFloorOrTop
      ? 'E3_SWEEP_SPRING_ABSORCAO'
      : (brokeBox && rangeLvl >= 3
          ? 'E1_ESTOURO_CAIXA_R3_R5'
          : (emaReload ? 'E2_RELOAD_MEDIA_TENDENCIA' : 'E1_RAIZ_FLUXO_DIRETO'));

    sig.forensics = {
      archetype: archetype,
      atrPct: atrPct,
      rsi: rsi14,
      rangeLvl: rangeLvl,
      distBaseAtr: distBaseAtr,
      distEma29Pct: distEma29Pct,
      roomToResAtr: roomToResAtr,
      bodyPct: bodyPct,
      rejectWickPct: rejectWickPct,
      sweepWickPct: sweepWickPct,
      tpsJump: tpsJump,
      volRatio: volRatio,
      takerRatio: takerRatio,
      cvd4Pct: cvd4Pct,
      sweptLiquidity: sweptFloorOrTop,
      brokeBox: brokeBox
    };

    sig.wavePhysics = {
      mfeAtr: r2( sig.mfePct / Math.max(0.2, atrPct) ),
      maeBeforeBePct: calcMaeBeforeBePct,
      maeBeforeBeAtr: r2( calcMaeBeforeBePct / Math.max(0.2, atrPct) ),
      barsTo15R: barsTo15R !== null ? barsTo15R : sig.barsToBe,
      barsToPeak: barsToPeak,
      maxSurfPullbackAtr: ddAtPeakAtr
    };

    sig.falseVetos = falseVetos;
    return sig;
  }

  /* =========================================================================
   * 5. SÍNTESE ESTATÍSTICA DO SUPER MOTOR (BLUEPRINT + VEC16 + FALSOS VETOS)
   * ========================================================================= */
  function buildSuperEngineBlueprint(topSignals, trapSignals, rawNodes) {
    var mfes = topSignals.map(function (s) { return s.mfePct; }).filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; });
    var maesPct = topSignals.map(function (s) {
      return (s.wavePhysics && s.wavePhysics.maeBeforeBePct > 0) ? s.wavePhysics.maeBeforeBePct : s.maePct;
    }).filter(function (x) { return x >= 0; }).sort(function (a, b) { return a - b; });

    var maesAtr = topSignals
      .filter(function (s) { return s.wavePhysics && Number.isFinite(s.wavePhysics.maeBeforeBeAtr); })
      .map(function (s) { return s.wavePhysics.maeBeforeBeAtr; })
      .sort(function (a, b) { return a - b; });

    var surfPullbacksAtr = topSignals
      .filter(function (s) { return s.wavePhysics && s.wavePhysics.maxSurfPullbackAtr > 0; })
      .map(function (s) { return s.wavePhysics.maxSurfPullbackAtr; })
      .sort(function (a, b) { return a - b; });

    /* Frequência de Falsos Vetos nas Campeãs */
    var vetoCounter = {};
    var auditedCount = 0;
    var archetypeCounter = {};
    var botCounter = {};
    var tfCounter = {};
    var alphaWinners = 0;

    topSignals.forEach(function (s) {
      if (s.isAlphaPerp) alphaWinners++;
      tfCounter[s.tf] = (tfCounter[s.tf] || 0) + 1;
      if (s.subBotId) botCounter[s.subBotId] = (botCounter[s.subBotId] || 0) + 1;
      var arq = (s.forensics && s.forensics.archetype) || s.setupTag || 'NA';
      archetypeCounter[arq] = (archetypeCounter[arq] || 0) + 1;

      if (Array.isArray(s.falseVetos)) {
        auditedCount++;
        s.falseVetos.forEach(function (fv) {
          var code = fv.split('(')[0];
          vetoCounter[code] = (vetoCounter[code] || 0) + 1;
        });
      }
      (s.savedAlerts || []).forEach(function (al) {
        var txt = String(al || '');
        if (/corredor/i.test(txt)) vetoCounter.SAVED_ALERT_CORREDOR = (vetoCounter.SAVED_ALERT_CORREDOR || 0) + 1;
        if (/pavio/i.test(txt)) vetoCounter.SAVED_ALERT_PAVIO = (vetoCounter.SAVED_ALERT_PAVIO || 0) + 1;
        if (/cvd/i.test(txt)) vetoCounter.SAVED_ALERT_CVD = (vetoCounter.SAVED_ALERT_CVD || 0) + 1;
        if (/tps|hft/i.test(txt)) vetoCounter.SAVED_ALERT_TPS = (vetoCounter.SAVED_ALERT_TPS || 0) + 1;
      });
    });

    var falseVetoRanking = Object.keys(vetoCounter).map(function (k) {
      var cnt = vetoCounter[k];
      var denom = Math.max(1, auditedCount || topSignals.length);
      return { rule: k, blockedWinners: cnt, pctOfWinners: Math.round((cnt / denom) * 100) };
    }).sort(function (a, b) { return b.blockedWinners - a.blockedWinners; });

    /* Assinatura Contrastiva vec16: Média TOP vs Média TRAP */
    var topVecs = topSignals.map(function (s) { return s.vec16; }).filter(isValidVec16);
    var trapVecs = trapSignals.map(function (s) { return s.vec16; }).filter(isValidVec16);
    var vec16Profile = VEC16_NAMES.map(function (name, idx) {
      var meanTop = topVecs.length
        ? r3(topVecs.reduce(function (acc, v) { return acc + Number(v[idx] || 0); }, 0) / topVecs.length)
        : null;
      var meanTrap = trapVecs.length
        ? r3(trapVecs.reduce(function (acc, v) { return acc + Number(v[idx] || 0); }, 0) / trapVecs.length)
        : null;
      var delta = (meanTop !== null && meanTrap !== null) ? r3(meanTop - meanTrap) : null;
      return { idx: idx, feature: name, meanTop: meanTop, meanTrap: meanTrap, liftDelta: delta };
    });

    var recommendedStopAtr = maesAtr.length ? r2(Math.max(0.85, percentile(maesAtr, 85) + 0.22)) : 1.25;
    var recommendedStopPct = maesPct.length ? r2(Math.max(0.90, percentile(maesPct, 85) + 0.25)) : 1.45;
    var recommendedTrailAtr = surfPullbacksAtr.length ? r2(Math.max(1.35, percentile(surfPullbacksAtr, 75) + 0.20)) : 1.85;

    return {
      generatedAtIso: new Date().toISOString(),
      topCount: topSignals.length,
      goldManualCount: topSignals.filter(function (s) { return s.curationStatus === 'GOLD'; }).length,
      trapReferenceCount: trapSignals.length,
      alphaPerpSharePct: topSignals.length ? Math.round((alphaWinners / topSignals.length) * 100) : 0,
      tfDistribution: tfCounter,
      subBotDistribution: botCounter,
      archetypeDistribution: archetypeCounter,
      mfePercentilesPct: {
        p25: percentile(mfes, 25),
        medianP50: percentile(mfes, 50),
        p75: percentile(mfes, 75),
        p90: percentile(mfes, 90),
        max: mfes.length ? r2(mfes[mfes.length - 1]) : 0
      },
      maeHeatPercentilesPct: {
        medianP50: percentile(maesPct, 50),
        p80: percentile(maesPct, 80),
        p90: percentile(maesPct, 90)
      },
      calibratedSuperEngineParams: {
        antiViolinStopAtr: recommendedStopAtr,
        antiViolinStopSpotPct: recommendedStopPct,
        optimalTrailingPullbackAtr: recommendedTrailAtr,
        suggestedMaxLeverage11PctRoeBudget: clamp(Math.floor(11.0 / (recommendedStopPct + ROUNDTRIP_COST_PCT)), 2, 12)
      },
      falseVetosBlockingRealWinners: falseVetoRanking,
      vec16ContrastiveSignature: vec16Profile,
      currentCloudBotConfig: rawNodes.tgConfig ? {
        engineTf: rawNodes.tgConfig.engineTf,
        sideMode: rawNodes.tgConfig.sideMode,
        minScoreLong: rawNodes.tgConfig.minScoreLong,
        minOiTrend: rawNodes.tgConfig.minOiTrend,
        onlyBinanceAlpha: rawNodes.tgConfig.onlyBinanceAlpha,
        beTriggerRoePct: rawNodes.tgConfig.beTriggerRoePct
      } : null,
      currentMlBrainMeta: rawNodes.mlBrain ? {
        version: rawNodes.mlBrain.version,
        totalSamplesInDb: rawNodes.mlBrain.totalSamplesInDb,
        mlOosWinRatePct: rawNodes.mlBrain.winModel && rawNodes.mlBrain.winModel.mlOosWinRatePct,
        oosLiftPct: rawNodes.mlBrain.winModel && rawNodes.mlBrain.winModel.oosLiftPct
      } : null
    };
  }

  function formatDossierForGeminiPrompt(blueprint, topSignals, trapSignals) {
    var compactTop = topSignals.map(function (s, idx) {
      return {
        rk: idx + 1,
        sym: s.symbol,
        tf: s.tf,
        side: s.side,
        tag: s.curationStatus,
        open: s.isOpenLive ? 1 : 0,
        bot: s.subBotId,
        alpha: s.isAlphaPerp ? 1 : 0,
        t0: s.timeSec ? new Date(s.timeSec * 1000).toISOString().slice(0, 16) : null,
        ent: Number(fmtPx(s.entryPrice)) || s.entryPrice,
        mfe: s.mfePct,
        mae: s.maePct,
        roe10x: s.roePct,
        setup: s.setupTag || null,
         candle: s.forensics || null,
        wave: s.wavePhysics || null,
        falseVetos: (s.falseVetos && s.falseVetos.length) ? s.falseVetos : undefined,
        savedAlerts: (s.savedAlerts && s.savedAlerts.length) ? s.savedAlerts : undefined,
        v16: s.vec16 || undefined
      };
    });

    var compactTraps = trapSignals.slice(0, 12).map(function (t) {
      return {
        sym: t.symbol,
        tf: t.tf,
        side: t.side,
        tag: t.curationStatus,
        mfe: t.mfePct,
        mae: t.maePct,
        setup: t.setupTag || null,
        v16: t.vec16 || undefined
      };
    });

    var payload = {
      schema: 'encryptos.super_engine_dossier.v1',
      blueprint: blueprint,
      topWinners: compactTop,
      contrastiveTrapsSample: compactTraps
    };

    var lines = [
      '=== DOSSIÊ FORENSE DAS CAMPEÃS (ENCRYPTOS QUANT v5 -> CALIBRAÇÃO SUPER MOTOR) ===',
      'Objetivo: Analise minhas ' + topSignals.length + ' melhores entradas reais (' + blueprint.goldManualCount + ' GOLD curadas + Mega-Ondas, vs ' + trapSignals.length + ' Traps de contraste), elimine os Falsos Vetos que travaram ondas limpas e construa/atualize meu Super Motor com precisão matemática.',
      '',
      'RESUMO EXECUTIVO EXTRAÍDO DO BANCO:',
      '• Campeãs auditadas: ' + blueprint.topCount + ' (' + blueprint.alphaPerpSharePct + '% Binance Alpha/Perp-Only)',
      '• MFE Spot (P25 / Mediana / P75 / Máx): +' + blueprint.mfePercentilesPct.p25 + '% / +' + blueprint.mfePercentilesPct.medianP50 + '% / +' + blueprint.mfePercentilesPct.p75 + '% / +' + blueprint.mfePercentilesPct.max + '%',
      '• Calor MAE pré-0x0 (Mediana / P80 / P90): -' + blueprint.maeHeatPercentilesPct.medianP50 + '% / -' + blueprint.maeHeatPercentilesPct.p80 + '% / -' + blueprint.maeHeatPercentilesPct.p90 + '%',
      '• Stop Ideal Anti-Violino Calibrado: ' + blueprint.calibratedSuperEngineParams.antiViolinStopAtr + ' ATR (-' + blueprint.calibratedSuperEngineParams.antiViolinStopSpotPct + '% Spot) | Recuo Máx Surf: ' + blueprint.calibratedSuperEngineParams.optimalTrailingPullbackAtr + ' ATR',
      '• Principais Falsos Vetos nas Campeãs: ' + (blueprint.falseVetosBlockingRealWinners.slice(0, 4).map(function (f) { return f.rule + ' (' + f.pctOfWinners + '%)'; }).join(' | ') || 'Nenhum'),
      '',
      'JSON COMPLETO DAS CAMPEÃS + ASSINATURA VEC16:',
      JSON.stringify(payload)
    ];

    return { text: lines.join('\n'), payload: payload };
  }

  /* =========================================================================
   * 6. PIPELINE DE EXECUÇÃO ASSÍNCRONA (COM CONCORRÊNCIA 4X RÁPIDA)
   * ========================================================================= */
  async function runHarvestPipeline(onProgress) {
    if (runtime.running) return null;
    runtime.running = true;

    try {
      if (onProgress) onProgress('Conectando ao Firebase & Cofre de Curadoria...', 12);

      var fetched = await Promise.all([
        fbGetNode('ml_curation_vault'),
        fbGetNode('telegram_cloud_state'),
        fbGetNode('ml_top3_tracker'),
        fbGetNode('neural_pattern_vault'),
        fbGetNode('champion_playbooks'),
        fbGetNode('telegram_cloud_config'),
        fbGetNode('ml_brain_live'),
        fetchSupabaseGoldSamplesSafe(),
        loadAlphaPerpRegistrySet()
      ]);

      var rawNodes = {
        curation: fetched[0],
        tgState: fetched[1],
        top3: fetched[2],
        neuralVault: fetched[3],
        playbooks: fetched[4],
        tgConfig: fetched[5],
        mlBrain: fetched[6],
        supabaseRows: fetched[7]
      };
      var perpSet = fetched[8];

      if (onProgress) onProgress('Filtrando e desduplicando somente sinais TOP / GOLD...', 32);
      var allUnified = collectUnifiedCandidates(rawNodes, perpSet);

      var minMfe = Math.max(2.0, num(runtime.minMfePct, 8.0));
      var topPool = [];
      var trapPool = [];

      allUnified.forEach(function (c) {
        if (c.curationStatus === 'TRAP_VETO' || c.curationStatus === 'TRAP_AUTO') {
          trapPool.push(c);
          return;
        }
        var isCurated = c.curationStatus === 'GOLD' || c.curationStatus === 'APPROVED';
        if (runtime.mode === 'ONLY_CURATED') {
          if (isCurated) topPool.push(c);
        } else if (runtime.mode === 'ELITE_15') {
          if (c.curationStatus === 'GOLD' || c.mfePct >= 15.0 || c.roePct >= 120) topPool.push(c);
        } else {
          if (isCurated || c.mfePct >= minMfe || c.roePct >= minMfe * 8) topPool.push(c);
        }
      });

      /* Ordena priorizando GOLD manual -> maior MFE% -> menor MAE% */
      topPool.sort(function (a, b) {
        var gA = a.curationStatus === 'GOLD' ? 1 : 0;
        var gB = b.curationStatus === 'GOLD' ? 1 : 0;
        if (gA !== gB) return gB - gA;
        var apA = a.curationStatus === 'APPROVED' ? 1 : 0;
        var apB = b.curationStatus === 'APPROVED' ? 1 : 0;
        if (apA !== apB) return apB - apA;
        return (b.mfePct - a.mfePct) || (a.maePct - b.maePct);
      });

      trapPool.sort(function (a, b) {
        var vA = a.curationStatus === 'TRAP_VETO' ? 1 : 0;
        var vB = b.curationStatus === 'TRAP_VETO' ? 1 : 0;
        if (vA !== vB) return vB - vA;
        return b.maePct - a.maePct;
      });

      var selectedTop = topPool.slice(0, runtime.maxSignals);

      if (runtime.deepCandleAutopsy && selectedTop.length > 0) {
        var toAudit = selectedTop.slice(0, Math.min(selectedTop.length, 28));
        var done = 0;
        var cursor = 0;
        var workers = new Array(Math.min(4, toAudit.length)).fill(0).map(async function () {
          while (cursor < toAudit.length) {
            var myIdx = cursor++;
            await enrichSignalWithCandleAutopsy(toAudit[myIdx]);
            done++;
            if (onProgress) {
              var pct = 35 + Math.round((done / toAudit.length) * 55);
              onProgress('Autópsia da vela de entrada: ' + toAudit[myIdx].symbol + ' (' + done + '/' + toAudit.length + ')...', pct);
            }
          }
        });
        await Promise.all(workers);
      }

      if (onProgress) onProgress('Calculando Blueprint Matemático & Falsos Vetos...', 95);
      var blueprint = buildSuperEngineBlueprint(selectedTop, trapPool, rawNodes);
      var formatted = formatDossierForGeminiPrompt(blueprint, selectedTop, trapPool);

      runtime.lastTopList = selectedTop;
      runtime.lastTrapList = trapPool;
      runtime.lastPayloadObj = formatted.payload;
      runtime.lastReportText = formatted.text;

      if (onProgress) onProgress('Dossiê pronto para copiar!', 100);
      return {
        blueprint: blueprint,
        topList: selectedTop,
        trapList: trapPool,
        text: formatted.text,
        payload: formatted.payload
      };
    } finally {
      runtime.running = false;
    }
  }

  /* =========================================================================
   * 7. INTERFACE STEALTH CARBONO + INJEÇÃO AUTOMÁTICA NO BANCO DE SINAIS
   * ========================================================================= */
  function injectHarvesterStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.eq-th-trigger-btn {',
      '  height: 32px; padding: 0 12px; border-radius: 10px;',
      '  background: rgba(0, 255, 136, 0.14); border: 1px solid rgba(0, 255, 136, 0.48);',
      '  color: #00ff88; font: 700 11.5px "Inter", system-ui, sans-serif;',
      '  display: inline-flex !important; align-items: center; justify-content: center; gap: 6px;',
      '  cursor: pointer; white-space: nowrap; flex-shrink: 0;',
      '  transition: transform 0.14s cubic-bezier(0.22,1,0.36,1), background 0.15s ease;',
      '}',
      '.eq-th-trigger-btn:hover { background: rgba(0, 255, 136, 0.22); color: #ffffff; }',
      '.eq-th-trigger-btn:active { transform: scale(0.96); }',
      '.eq-th-fab {',
      '  position: fixed; right: 14px; bottom: calc(18px + env(safe-area-inset-bottom, 0px)); z-index: 48;',
      '  height: 38px; padding: 0 14px; border-radius: 999px;',
      '  background: #0c0c0e; border: 1px solid rgba(0, 255, 136, 0.55); color: #00ff88;',
      '  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.85); font: 700 12px "Inter", system-ui, sans-serif;',
      '  display: inline-flex; align-items: center; gap: 7px; cursor: pointer;',
      '}',
      '#' + MODAL_ID + ' {',
      '  position: fixed; inset: 0; z-index: 105; background: rgba(0, 0, 0, 0.82);',
      '  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);',
      '  display: none; align-items: flex-end; justify-content: center; padding: 0;',
      '  font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; color: #f4f4f5;',
      '}',
      '#' + MODAL_ID + '.is-open { display: flex; }',
      '@media (min-width: 640px) { #' + MODAL_ID + ' { align-items: center; padding: 16px; } }',
      '.eq-th-sheet {',
      '  width: 100%; max-width: 720px; max-height: 92dvh;',
      '  background: #0c0c0e; border: 1px solid #32323b; border-radius: 22px 22px 0 0;',
      '  display: flex; flex-direction: column; overflow: hidden;',
      '  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.95);',
      '  padding-bottom: env(safe-area-inset-bottom, 0px);',
      '}',
      '@media (min-width: 640px) { .eq-th-sheet { border-radius: 20px; max-height: 88dvh; } }',
      '.eq-th-hdr {',
      '  padding: 13px 16px; border-bottom: 1px solid #232329; background: #08080a;',
      '  display: flex; align-items: center; justify-content: space-between; gap: 10px;',
      '}',
      '.eq-th-body {',
      '  flex: 1 1 auto; overflow-y: auto; padding: 14px 16px;',
      '  display: flex; flex-direction: column; gap: 12px; -webkit-overflow-scrolling: touch;',
      '}',
      '.eq-th-controls {',
      '  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;',
      '}',
      '@media (min-width: 640px) { .eq-th-controls { grid-template-columns: 1.5fr 0.8fr 0.8fr 1fr; } }',
      '.eq-th-inp {',
      '  width: 100%; height: 36px; padding: 0 10px; border-radius: 10px;',
      '  background: #050506; border: 1px solid #232329; color: #f4f4f5;',
      '  font-size: 16px !important; font-family: "JetBrains Mono", monospace; outline: none;',
      '}',
      '.eq-th-kpis {',
      '  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;',
      '}',
      '@media (min-width: 640px) { .eq-th-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); } }',
      '.eq-th-kpi {',
      '  padding: 10px 11px; border-radius: 12px; background: #050506; border: 1px solid #232329;',
      '  font-family: "JetBrains Mono", monospace; font-variant-numeric: tabular-nums;',
      '}',
      '.eq-th-kpi span { display: block; font-size: 9.5px; color: #8a8a95; text-transform: uppercase; }',
      '.eq-th-kpi strong { display: block; font-size: 13.5px; margin-top: 3px; }',
      '.eq-th-list {',
      '  max-height: 185px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px;',
      '  padding: 8px; border-radius: 12px; background: #050506; border: 1px solid #232329;',
      '}',
      '.eq-th-row {',
      '  padding: 7px 9px; border-radius: 9px; background: #0c0c0e; border: 1px solid #232329;',
      '  font: 500 10.5px "JetBrains Mono", monospace; font-variant-numeric: tabular-nums;',
      '  display: flex; flex-direction: column; gap: 3px;',
      '}',
      '.eq-th-ftr {',
      '  padding: 11px 16px; border-top: 1px solid #232329; background: #08080a;',
      '  display: flex; align-items: center; gap: 8px;',
      '}',
      '.eq-th-cta-copy {',
      '  flex: 1; height: 42px; border-radius: 12px; border: 0;',
      '  background: #00ff88; color: #050506; font: 800 13px "Inter", system-ui, sans-serif;',
      '  cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 7px;',
      '}',
      '.eq-th-cta-copy:active { transform: scale(0.98); }',
      '.eq-th-btn-sec {',
      '  height: 42px; padding: 0 13px; border-radius: 12px; border: 1px solid #32323b;',
      '  background: #141418; color: #e4e4e7; font: 700 11.5px "JetBrains Mono", monospace; cursor: pointer;',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureHarvesterModalDom() {
    if (typeof document === 'undefined') return null;
    injectHarvesterStyles();
    var modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.innerHTML =
      '<div class="eq-th-sheet">' +
        '<div class="eq-th-hdr">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:7px;">' +
              '<span style="padding:2px 7px;border-radius:6px;background:rgba(0,255,136,0.14);border:1px solid rgba(0,255,136,0.45);color:#00ff88;font:800 10px \'JetBrains Mono\',monospace;">SUPER MOTOR LAB</span>' +
              '<strong style="font-size:13.5px;color:#fff;">Coletor Forense das Campeãs (TOP &amp; GOLD)</strong>' +
            '</div>' +
            '<div id="eq-th-progress-lbl" style="font:500 10.5px \'JetBrains Mono\',monospace;color:#8a8a95;margin-top:2px;">Pronto para auditar banco de sinais e velas reais</div>' +
          '</div>' +
          '<button type="button" id="eq-th-close-btn" style="width:32px;height:32px;border-radius:10px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-weight:700;cursor:pointer;">✕</button>' +
        '</div>' +

        '<div style="height:3px;width:100%;background:#141418;overflow:hidden;">' +
          '<div id="eq-th-progress-bar" style="height:100%;width:0%;background:#00ff88;transition:width 0.2s ease;"></div>' +
        '</div>' +

        '<div class="eq-th-body">' +
          '<div class="eq-th-controls">' +
            '<div>' +
              '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Filtro de Seleção</label>' +
              '<select id="eq-th-mode-sel" class="eq-th-inp">' +
                '<option value="GOLD_AND_MEGA" selected>⭐ GOLD + Mega-Ondas</option>' +
                '<option value="ONLY_CURATED">👑 Só Curadas Manualmente</option>' +
                '<option value="ELITE_15">🚀 Elite (MFE ≥ 15%)</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">MFE Mín (%)</label>' +
              '<input id="eq-th-mfe-inp" type="number" step="0.5" min="2" max="40" value="8.0" class="eq-th-inp" />' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Máx. TOPs</label>' +
              '<select id="eq-th-max-sel" class="eq-th-inp">' +
                '<option value="20">Top 20</option>' +
                '<option value="35" selected>Top 35</option>' +
                '<option value="55">Top 55</option>' +
              '</select>' +
            '</div>' +
            '<div style="display:flex;align-items:flex-end;">' +
              '<button type="button" id="eq-th-run-btn" style="width:100%;height:36px;border-radius:10px;background:#ffffff;color:#050506;border:0;font:800 11.5px \'Inter\',sans-serif;cursor:pointer;">⚡ Re-Coletar TOPs</button>' +
            '</div>' +
          '</div>' +

          '<label style="display:flex;align-items:center;gap:8px;font-size:11px;color:#d4d4d8;cursor:pointer;">' +
            '<input id="eq-th-autopsy-chk" type="checkbox" checked style="accent-color:#00ff88;width:15px;height:15px;" />' +
            '<span>Reconstruir autópsia da vela exata de entrada na Binance (detecta Falsos Vetos &amp; Stop Ideal em ATR)</span>' +
          '</label>' +

          '<div class="eq-th-kpis">' +
            '<div class="eq-th-kpi"><span>Campeãs TOP</span><strong id="eq-th-k-cnt" style="color:#00ff88;">--</strong></div>' +
            '<div class="eq-th-kpi"><span>MFE Mediano / Máx</span><strong id="eq-th-k-mfe" style="color:#22c55e;">--</strong></div>' +
            '<div class="eq-th-kpi"><span>Stop Anti-Violino</span><strong id="eq-th-k-stop" style="color:#f97316;">--</strong></div>' +
            '<div class="eq-th-kpi"><span>Falso Veto #1</span><strong id="eq-th-k-veto" style="color:#ff1e42;font-size:11px;">--</strong></div>' +
          '</div>' +

          '<div id="eq-th-preview-list" class="eq-th-list"></div>' +

          '<div>' +
            '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:4px;">Dossiê Pronto p/ Colar no Chat da IA (Toque no botão verde abaixo)</label>' +
            '<textarea id="eq-th-output-ta" rows="4" readonly class="eq-th-inp" style="height:92px;padding:8px;line-height:1.38;color:#a1a1aa;resize:none;"></textarea>' +
          '</div>' +
        '</div>' +

        '<div class="eq-th-ftr">' +
          '<button type="button" id="eq-th-copy-btn" class="eq-th-cta-copy">📋 Copiar Dossiê TOP p/ Colar no Chat</button>' +
          '<button type="button" id="eq-th-dl-btn" class="eq-th-btn-sec" title="Baixar arquivo .JSON">⬇️ .JSON</button>' +
        '</div>' +
      '</div>';

    modal.addEventListener('click', function (e) {
      if (e.target === modal) modal.classList.remove('is-open');
    });
    document.body.appendChild(modal);

    document.getElementById('eq-th-close-btn').onclick = function () {
      modal.classList.remove('is-open');
    };

    document.getElementById('eq-th-run-btn').onclick = function () {
      triggerModalHarvestRun();
    };

    document.getElementById('eq-th-copy-btn').onclick = function () {
      if (!runtime.lastReportText) {
        showMiniToast('Aguarde terminar a coleta das moedas TOP...', true);
        return;
      }
      var ok = copyTextSyncSafe(runtime.lastReportText);
      showMiniToast(ok ? ('Dossiê copiado (' + runtime.lastTopList.length + ' campeãs)! Agora é só colar aqui no chat.') : 'Selecione o texto da caixa acima e toque em Copiar', !ok);
    };

    document.getElementById('eq-th-dl-btn').onclick = function () {
      if (!runtime.lastPayloadObj) {
        showMiniToast('Gere o dossiê primeiro.', true);
        return;
      }
      try {
        var blob = new Blob([JSON.stringify(runtime.lastPayloadObj, null, 2)], { type: 'application/json;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'encryptos_top_dossier_' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      } catch (_) {}
    };

    return modal;
  }

  async function triggerModalHarvestRun() {
    ensureHarvesterModalDom();
    runtime.mode = document.getElementById('eq-th-mode-sel').value || 'GOLD_AND_MEGA';
    runtime.minMfePct = num(document.getElementById('eq-th-mfe-inp').value, 8.0);
    runtime.maxSignals = parseInt(document.getElementById('eq-th-max-sel').value, 10) || 35;
    runtime.deepCandleAutopsy = Boolean(document.getElementById('eq-th-autopsy-chk').checked);

    var lbl = document.getElementById('eq-th-progress-lbl');
    var bar = document.getElementById('eq-th-progress-bar');
    var listEl = document.getElementById('eq-th-preview-list');
    var ta = document.getElementById('eq-th-output-ta');

    if (listEl) listEl.innerHTML = '<div style="padding:14px;text-align:center;color:#8a8a95;font-size:11.5px;">Minerando suas campeãs no Firebase e auditando velas na Binance...</div>';

    var res = await runHarvestPipeline(function (msg, pct) {
      if (lbl) lbl.textContent = msg;
      if (bar) bar.style.width = clamp(pct, 0, 100) + '%';
    });

    if (!res) return;
    var bp = res.blueprint;

    document.getElementById('eq-th-k-cnt').textContent = bp.topCount + ' (' + bp.goldManualCount + ' GOLD)';
    document.getElementById('eq-th-k-mfe').textContent = '+' + bp.mfePercentilesPct.medianP50 + '% / +' + bp.mfePercentilesPct.max + '%';
    document.getElementById('eq-th-k-stop').textContent = bp.calibratedSuperEngineParams.antiViolinStopAtr + ' ATR (-' + bp.calibratedSuperEngineParams.antiViolinStopSpotPct + '%)';

    var topVeto = bp.falseVetosBlockingRealWinners[0];
    document.getElementById('eq-th-k-veto').textContent = topVeto
      ? (topVeto.rule.replace(/_/g, ' ').slice(0, 16) + ' (' + topVeto.pctOfWinners + '%)')
      : '0 Falsos Vetos';

    if (ta) ta.value = res.text;

    if (listEl) {
      if (!res.topList.length) {
        listEl.innerHTML = '<div style="padding:14px;text-align:center;color:#f97316;font-size:11.5px;">Nenhum sinal acima desse corte ainda. Reduza o MFE Mínimo (%) para 3.5% e toque em Re-Coletar.</div>';
      } else {
        listEl.innerHTML = res.topList.map(function (s, i) {
          var badgeCol = s.curationStatus === 'GOLD' ? '#00ff88' : '#22c55e';
          var fvTxt = (s.falseVetos && s.falseVetos.length)
            ? ('Falsos Vetos na entrada: ' + s.falseVetos.join(' · '))
            : (s.savedAlerts && s.savedAlerts.length ? ('Alertas: ' + s.savedAlerts.slice(0, 2).join(' · ')) : 'Entrada 100% limpa sem falso veto');
          return '<div class="eq-th-row">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
              '<strong style="color:#fff;">#' + (i + 1) + ' ' + esc(s.symbol) + ' · ' + esc(s.side) + ' (' + esc(s.tf.toUpperCase()) + ')' +
                (s.subBotId ? (' · ' + esc(s.subBotId)) : '') +
                (s.isAlphaPerp ? ' · <span style="color:#f59e0b;">ALPHA</span>' : '') +
              '</strong>' +
              '<strong style="color:' + badgeCol + ';">' + esc(s.curationStatus) + ' · MFE +' + s.mfePct + '% (MAE -' + s.maePct + '%)</strong>' +
            '</div>' +
            '<div style="color:#8a8a95;font-size:9.8px;">' + esc(fvTxt) + '</div>' +
          '</div>';
        }).join('');
      }
    }
  }

  function openHarvesterModal() {
    var modal = ensureHarvesterModalDom();
    if (!modal) return;
    modal.classList.add('is-open');
    if (!runtime.lastReportText && !runtime.running) {
      triggerModalHarvestRun();
    }
  }

  function createTriggerButton(id, compactLabel) {
    var btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.className = 'eq-th-trigger-btn';
    btn.title = 'Coletar todas as entradas TOP / GOLD com autópsia da vela para construir o Super Motor';
    btn.innerHTML = '<span>🏆</span><span>' + (compactLabel || 'Coletar TOP p/ Super Motor') + '</span>';
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      openHarvesterModal();
    });
    return btn;
  }

  function mountButtonsAcrossPages() {
    if (typeof document === 'undefined') return;
    injectHarvesterStyles();

    var path = '';
    try { path = String(window.location.pathname || '').toLowerCase(); } catch (_) {}
    var isSignalsDb = path.indexOf('signals-db') !== -1 ||
      (!document.getElementById('trades-modal') && !document.getElementById('tv-chart-mount') && !document.getElementById('perpDeskGrid') && !document.getElementById('top10CardsContainer'));

    /* 1. Banco de Sinais (signals-db.html): Topo + Botão Flutuante de Acesso 1-Toque no iPhone */
    if (isSignalsDb) {
      if (!document.getElementById('btn-th-signals-hdr')) {
        var hdrRow = document.querySelector('body > header > div') || document.querySelector('header');
        if (hdrRow) {
          var targetCluster = hdrRow.lastElementChild && hdrRow.lastElementChild.tagName === 'DIV' ? hdrRow.lastElementChild : hdrRow;
          targetCluster.insertBefore(createTriggerButton('btn-th-signals-hdr', 'Coletar TOP p/ Super Motor'), targetCluster.firstChild);
        }
      }
      if (!document.getElementById('btn-th-signals-fab')) {
        var fab = document.createElement('button');
        fab.id = 'btn-th-signals-fab';
        fab.type = 'button';
        fab.className = 'eq-th-fab';
        fab.innerHTML = '<span>🏆</span><span>Coletar TOPs p/ IA</span>';
        fab.onclick = openHarvesterModal;
        document.body.appendChild(fab);
      }
    }

    /* 2. Backtest Lote (backtest.html + Modal de Auditoria / Faxina & Cérebro ML) */
    var vaultBtn = document.getElementById('btn-open-vault');
    if (vaultBtn && vaultBtn.parentElement && !document.getElementById('btn-th-bt-hdr')) {
      vaultBtn.insertAdjacentElement('afterend', createTriggerButton('btn-th-bt-hdr', 'Coletar TOPs'));
    }

    var modalOrderBtn = document.getElementById('btn-modal-send-order');
    if (modalOrderBtn && modalOrderBtn.parentElement && !document.getElementById('btn-th-bt-modal')) {
      modalOrderBtn.insertAdjacentElement('beforebegin', createTriggerButton('btn-th-bt-modal', 'Coletar TOPs'));
    }

    /* 3. Studio Grid (chart.html / unified-header.js v2.0) & Perp Desk (#cfgModalBackdrop) */
    var studioGrid = document.getElementById('eq-grid-studio-tools');
    if (studioGrid && !document.getElementById('btn-th-studio')) {
      studioGrid.appendChild(createTriggerButton('btn-th-studio', 'Coletar TOPs IA'));
    }

    var deskCloudBtn = document.getElementById('btn-cloud-sync');
    if (deskCloudBtn && document.getElementById('perpDeskGrid') && deskCloudBtn.parentElement && !document.getElementById('btn-th-desk')) {
      deskCloudBtn.insertAdjacentElement('beforebegin', createTriggerButton('btn-th-desk', 'TOP DB'));
    }
  }

  function boot() {
    if (typeof document === 'undefined') return;
    mountButtonsAcrossPages();
    setTimeout(mountButtonsAcrossPages, 700);
    setTimeout(mountButtonsAcrossPages, 2000);

    var tradesModal = document.getElementById('trades-modal');
    if (tradesModal && typeof MutationObserver !== 'undefined' && !tradesModal.__eqThObserved) {
      tradesModal.__eqThObserved = true;
      new MutationObserver(function () {
        mountButtonsAcrossPages();
      }).observe(tradesModal, { childList: true, attributes: true, attributeFilter: ['class'] });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  return {
    VERSION: VERSION,
    VEC16_NAMES: VEC16_NAMES,
    openHarvesterModal: openHarvesterModal,
    runHarvestPipeline: runHarvestPipeline,
    mountButtonsAcrossPages: mountButtonsAcrossPages
  };
});
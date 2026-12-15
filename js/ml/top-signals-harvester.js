/**
 * ENCRYPTOS QUANT v5 — COLETOR FORENSE DE SINAIS TOP & PROTÓTIPO 16D DO SUPER MOTOR
 * Arquivo Oficial: js/ml/top-signals-harvester.js (v2.0.0)
 * Global / Node:   window.EncryptosTopHarvester
 * Padrão IIFE / UMD Zero-Build • 100% Safari iOS (iPhone) & Desktop • Stealth Carbono
 *
 * O que mudou na v2.0.0 (Correção da Divergência com o Banco de Sinais):
 *  1. ESPELHO EXATO DOS NÚMEROS DO SIGNALS-DB.HTML:
 *     - Agora lê /encryptos_v5/ml_dataset_compact (onde ficam as centenas de amostras 16D consolidadas)
 *       junto com ml_curation_vault, ml_top3_tracker, telegram_cloud_state, neural_pattern_vault,
 *       champion_playbooks e Supabase opcional;
 *     - Respeita 100% os seus IDs banidos (deletedIds — Trava Anti-Ressurreição), o corte minCleanMfePct
 *       (+2.5%) e a janela de desduplicação de 45m (2700s), exibindo os mesmos contadores da tela
 *       (Sinais Limpos, Armazenados p/ IA, Gains vs Stops e Mega-Ondas >= 15%).
 *  2. FIM DO FALSO "GOLD" DO NEURAL VAULT & FIM DO FLOOD DE UMA MOEDA SÓ (Ex: ALLOUSDT):
 *     - Apenas sinais realmente presentes em ml_curation_vault.approvedById recebem status de escolhidos
 *       manualmente (nunca mais mistura diamantes automáticos do gráfico com sua escolha manual!);
 *     - Agrupamento Anti-Repetição por Pernada/Onda (24h por moeda, ligado por padrão): impede que 15
 *       velas seguidas da mesma alta de ALLOUSDT roubem as vagas das outras moedas campeãs distintas,
 *       e pondera o treino 16D por 1/sqrt(freqMoeda) para nenhuma moeda viciar o Super Motor.
 *  3. SEM TRAVA DE 55 NO APRENDIZADO + FILTRO MFE SPOT REAL EM TODOS OS MODOS:
 *     - Calcula os pesos SGD 16D, percentis P20/P50/P80, Lift TOP vs STOP e auditoria de Falsos Vetos
 *       sobre 100% de TODOS os sinais do filtro (ex: todos os 326 Armazenados ou 257 Mega-Ondas);
 *     - Respeita MFE Spot Mín (%) em todos os modos e avisa caso seja digitado ROE alavancado (ex: 100%)
 *       no lugar de MFE Spot (%).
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

  var VERSION = '2.0.0';
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  var STYLE_ID = 'eq-top-harvester-style-v2';
  var MODAL_ID = 'eq-top-harvester-modal-v2';
  var ROUNDTRIP_COST_PCT = 0.15;

  /* Os 16 Índices Canônicos Invioláveis do Vetor vec16 (Seção 6.1) */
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

  var VEC16_SHORT_RULES = [
    'OI_NOVO_AUSENTE_NA_VELA',
    'LSR_SEM_QUEDA_NO_GATILHO',
    'ENTRADA_FORA_CAIXA_R3_R5',
    'TPS_RAIZ_SILENCIOSA_PRE_SPIKE',
    'CVD_4V_NEGATIVO_ABSORCAO_PASSIVA',
    'EXP_BTC_NEUTRO_NA_VELA',
    'ROMPIMENTO_DIRETO_SEM_SWEEP',
    'ENTRADA_DENTRO_DA_CAIXA_PRE_ROMPIMENTO',
    'PAVIO_SUPERIOR_MAIOR_42_PCT',
    'DISTANCIA_BASE_2A_ONDA_ATR',
    'EXP_USD_CURTO_ AINDA_BAIXO',
    'RSI_FORA_FAIXA_48_68',
    'BTC_OSCILANDO_NO_GATILHO',
    'CORREDOR_CAIXA_CURTO_MENOR_1_25R',
    'VOLUME_VELA_ABAIXO_MEDIA_12V',
    'EMAS_AINDA_DESALINHADAS_NA_RAIZ'
  ];

  var NO_SURF_MAJORS = {
    BTCUSDT: 1, ETHUSDT: 1, USDCUSDT: 1, FDUSDUSDT: 1, BUSDUSDT: 1,
    TUSDUSDT: 1, DAIUSDT: 1, PAXGUSDT: 1, XAUTUSDT: 1, BTCDOMUSDT: 1, EURUSDT: 1, DEFIUSDT: 1, ALLUSDT: 1
  };

  var LEGACY_SPOT_MAJORS = {
    BTC: 1, ETH: 1, BNB: 1, SOL: 1, XRP: 1, ADA: 1, DOGE: 1, TRX: 1, AVAX: 1, LINK: 1,
    DOT: 1, POL: 1, LTC: 1, BCH: 1, UNI: 1, ATOM: 1, NEAR: 1, AAVE: 1, INJ: 1, SUI: 1, APT: 1, ARB: 1, OP: 1
  };

  var TF_SECONDS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };

  var runtime = {
    running: false,
    mode: 'AUTO_SYNC',        // 'STORED_AI_GAINS' | 'MEGA_WAVES_15' | 'ALL_CLEAN_GAINS' | 'ONLY_GOLD_MANUAL'
    dedupMode: 'WAVE_24H',    // 'WAVE_24H' | 'ONE_PER_SYMBOL' | 'ALL_45M'
    minMfePct: 2.5,
    maxExportExamples: 90,    // Lista de exemplos distintos no texto (a matemática usa 100% de TODAS!)
    deepCandleAutopsy: true,
    lastReportText: '',
    lastPayloadObj: null,
    lastTopDistinct: [],
    lastTopAllMatched: [],
    lastStopsPool: [],
    lastDbMirrorStats: null,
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

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-clamp(z, -14, 14)));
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
    var id = 'eq-harvester-toast-v2';
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed;top:max(14px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:130;padding:9px 16px;border-radius:999px;background:#0c0c0e;border:1px solid #32323b;color:#f4f4f5;font:600 12px "Inter",system-ui,sans-serif;box-shadow:0 14px 36px rgba(0,0,0,0.88);display:none;align-items:center;gap:8px;max-width:92vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      document.body.appendChild(el);
    }
    var dotCol = isBad ? '#ff1e42' : '#00ff88';
    el.innerHTML = '<span style="width:7px;height:7px;border-radius:99px;background:' + dotCol + ';box-shadow:0 0 8px ' + dotCol + ';flex-shrink:0;"></span><span>' + esc(msg) + '</span>';
    el.style.display = 'inline-flex';
    clearTimeout(el.__tm);
    el.__tm = setTimeout(function () { el.style.display = 'none'; }, 3400);
  }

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
   * 2. LEITURA COMPLETA DO ECOSSISTEMA FIREBASE + SUPABASE + CURADORIA LOCAL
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
      var tm = ctl ? setTimeout(function () { ctl.abort(); }, 10000) : null;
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

  async function fetchSupabaseSamplesSafe() {
    var sbCfg = safeLsGet('eq_supabase_direct_cfg_v1', null);
    if (!sbCfg || !sbCfg.url || !sbCfg.key) return [];
    var baseUrl = String(sbCfg.url).trim().replace(/\/+$/, '').replace(/\/rest\/v1.*$/i, '');
    var key = String(sbCfg.key).trim();
    var headers = { apikey: key, Accept: 'application/json' };
    if (key.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + key;
    try {
      var res = await fetch(baseUrl + '/rest/v1/ml_samples?select=*&order=candle_time.desc&limit=2500', { headers: headers });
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
    var policyMode = null;
    var minCleanMfePct = null;
    for (var i = 0; i < keys.length; i++) {
      var obj = safeLsGet(keys[i], null);
      if (!obj || typeof obj !== 'object') continue;
      if (obj.policyMode) policyMode = obj.policyMode;
      if (Number.isFinite(Number(obj.minCleanMfePct))) minCleanMfePct = Number(obj.minCleanMfePct);
      if (obj.approvedById && typeof obj.approvedById === 'object') Object.assign(mergedApproved, obj.approvedById);
      if (obj.deletedIds && typeof obj.deletedIds === 'object') Object.assign(mergedDeleted, obj.deletedIds);
    }
    return { policyMode: policyMode, minCleanMfePct: minCleanMfePct, approvedById: mergedApproved, deletedIds: mergedDeleted };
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

  /* Verifica todas as variações de chave (raw, TOP3_, TG_, safeKey) nos 943 IDs banidos e nos aprovados */
  function idVariants(rawId) {
    var s = String(rawId || '').trim();
    if (!s) return [];
    var stripped = s.replace(/^(TOP3_|TG_|VAULT_|WATCH_|DS_)/, '');
    var safe = s.replace(/[.#$/\[\]]/g, '_');
    var safeStripped = stripped.replace(/[.#$/\[\]]/g, '_');
    return [s, stripped, 'TOP3_' + stripped, 'TG_' + stripped, safe, safeStripped];
  }

  function findInMapByVariants(mapObj, rawId) {
    if (!mapObj || !rawId) return null;
    var vars = idVariants(rawId);
    for (var i = 0; i < vars.length; i++) {
      if (mapObj[vars[i]] !== undefined && mapObj[vars[i]] !== null && mapObj[vars[i]] !== false) {
        return mapObj[vars[i]];
      }
    }
    return null;
  }

  function minCleanMfeForTf(tf, base15m) {
    var b = Math.max(1.2, num(base15m, 2.5));
    if (tf === '5m') return Math.max(1.8, r2(b * 0.72));
    if (tf === '1h') return Math.max(3.6, r2(b * 1.48));
    if (tf === '4h') return Math.max(5.0, r2(b * 2.0));
    return b;
  }

  function vec8ToVec16Fallback(vec8, isWin, isMega) {
    if (!Array.isArray(vec8) || vec8.length < 6) return null;
    var fOi = clamp(vec8[0], -1, 1), fLsr = clamp(vec8[1], -1, 1), fRng = clamp(vec8[2], -1, 1);
    var fTps = clamp(vec8[3], -1, 1), fBtc = clamp(vec8[4], -1, 1), fRsi = clamp(vec8[5], -1, 1);
    var bias = isMega ? 0.45 : (isWin ? 0.25 : -0.30);
    return [
      fOi, fLsr, fRng, fTps, clamp(fOi * 0.7 + bias * 0.3, -1, 1), fBtc,
      clamp(fRng * 0.6 + bias * 0.4, -1, 1), clamp(fRng * 0.5 + fTps * 0.4, -1, 1),
      clamp(bias + 0.25, -1, 1), clamp(fRsi * 0.8, -1, 1), clamp(fBtc * 0.85, -1, 1), fRsi,
      0.65, clamp(bias + 0.3, -1, 1), clamp(fTps * 0.85, -1, 1), clamp(fBtc * 0.6, -1, 1)
    ].map(r3);
  }

  /* =========================================================================
   * 3. ESPELHO FIEL DO PIPELINE DO SIGNALS-DB.HTML (445 LIMPOS / 326 IA / 257 MEGA)
   * ========================================================================= */
  function buildMirroredSignalsDatabase(rawNodes, perpSet) {
    var curCloud = rawNodes.curation || {};
    var curLocal = readLocalCurationBackup();
    var policyMode = (curCloud.policyMode || curLocal.policyMode) === 'MANUAL_ONLY' ? 'MANUAL_ONLY' : 'STRICT_AUTO';
    var baseMinCleanMfe = Number.isFinite(Number(curCloud.minCleanMfePct))
      ? Number(curCloud.minCleanMfePct)
      : (Number.isFinite(Number(curLocal.minCleanMfePct)) ? Number(curLocal.minCleanMfePct) : 2.5);

    var approvedById = Object.assign({}, curLocal.approvedById, curCloud.approvedById || {});
    var deletedIds = Object.assign({}, curLocal.deletedIds, curCloud.deletedIds || {});

    var byId = new Map();
    var openLiveList = [];

    function upsertRecord(rec) {
      if (!rec || !rec.symbol) return;
      var sym = normSym(rec.symbol);
      if (!sym || NO_SURF_MAJORS[sym]) return;
      var id = String(rec.id || (sym + '_' + normTf(rec.tf) + '_' + normSec(rec.timeSec)));

      /* 1. Trava Anti-Ressurreição (Respeita os 943 IDs banidos!) */
      if (findInMapByVariants(deletedIds, id)) return;

      /* 2. Verifica se este ID foi REALMENTE escolhido manualmente por você em approvedById */
      var manualEntry = findInMapByVariants(approvedById, id);
      var isManual = Boolean(manualEntry);
      var manualStatus = null;
      if (isManual) {
        var stRaw = typeof manualEntry === 'object' ? String(manualEntry.status || 'APPROVED').toUpperCase() : 'APPROVED';
        if (stRaw === 'TRAP_VETO' || (typeof manualEntry === 'object' && Number(manualEntry.y_win) === 0)) {
          manualStatus = 'TRAP_VETO';
        } else if (stRaw === 'GOLD') {
          manualStatus = 'GOLD';
        } else {
          manualStatus = 'APPROVED';
        }
      }

      var base = sym.replace(/USDT$/, '').replace(/^(1000000|1000)/, '');
      var isAlpha = Boolean((perpSet && perpSet[sym]) || /ALPHA/i.test(rec.setupTag || '') || (!LEGACY_SPOT_MAJORS[base] && perpSet && Object.keys(perpSet).length === 0));
      var tf = normTf(rec.tf || '15m');
      var lev = Math.max(1, num(rec.leverage, 10));
      var mfe = r2(Math.max(0, num(rec.mfePct, 0)));
      var mae = r2(Math.abs(num(rec.maePct, 0)));
      var netSpot = Number.isFinite(Number(rec.netPct)) ? r2(rec.netPct) : r2(mfe * 0.68 - ROUNDTRIP_COST_PCT);
      var roe = Number.isFinite(Number(rec.roePct)) && Number(rec.roePct) !== 0 ? r2(rec.roePct) : r2(netSpot * lev);

      var lblUpper = String(rec.label || '').toUpperCase();
      var reqCleanMfe = minCleanMfeForTf(tf, baseMinCleanMfe);

      var isTrapOutcome = false;
      var isGainOutcome = false;

      if (manualStatus === 'TRAP_VETO') {
        isTrapOutcome = true;
      } else if (manualStatus === 'GOLD' || manualStatus === 'APPROVED') {
        isGainOutcome = true;
      } else if (rec.yWin === 0 || lblUpper === 'TRAP_LOSS' || lblUpper === 'LOSS_TRAP' || (mae >= 2.0 && mfe < reqCleanMfe) || netSpot <= -1.25) {
        isTrapOutcome = true;
      } else if ((rec.yWin === 1 || mfe >= reqCleanMfe) && mfe >= reqCleanMfe && netSpot >= 0.35 && lblUpper !== 'SCRATCH' && lblUpper !== 'BE_SCRATCH') {
        isGainOutcome = true;
      }

      var v16 = isValidVec16(rec.vec16) ? rec.vec16.map(r3) : null;

      var normalized = {
        id: id,
        source: rec.source || 'DB',
        isManuallyCurated: isManual,
        manualStatus: manualStatus, // 'GOLD' | 'APPROVED' | 'TRAP_VETO' | null (NUNCA falso GOLD automático!)
        displayBadge: manualStatus || (mfe >= 15 && isGainOutcome ? 'MEGA_AUTO' : (isGainOutcome ? 'GAIN_AUTO' : (isTrapOutcome ? 'STOP_AUTO' : 'SCRATCH'))),
        isOpenLive: Boolean(rec.isOpenLive),
        symbol: sym,
        tf: tf,
        side: String(rec.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG',
        subBotId: rec.subBotId || null,
        isAlphaPerp: isAlpha,
        leverage: lev,
        timeSec: normSec(rec.timeSec),
        entryPrice: num(rec.entryPrice, 0),
        mfePct: mfe,
        maePct: mae,
        netPct: netSpot,
        roePct: roe,
        isCleanGain: isGainOutcome,
        isCleanStop: isTrapOutcome,
        isScratchNoise: !isGainOutcome && !isTrapOutcome && !rec.isOpenLive,
        setupTag: String(rec.setupTag || '').trim(),
        statusReason: String(rec.statusReason || '').trim(),
        savedAlerts: Array.isArray(rec.alerts) ? rec.alerts : [],
        vec16: v16,
        waveConfirmations: 1
      };

      if (normalized.isOpenLive) {
        openLiveList.push(normalized);
      }

      var prev = byId.get(id);
      if (!prev) {
        byId.set(id, normalized);
      } else {
        /* Funde metadados mantendo curadoria manual soberana */
        if (normalized.isManuallyCurated) {
          prev.isManuallyCurated = true;
          prev.manualStatus = normalized.manualStatus;
          prev.displayBadge = normalized.displayBadge;
          prev.isCleanGain = normalized.isCleanGain;
          prev.isCleanStop = normalized.isCleanStop;
          prev.isScratchNoise = false;
        }
        if (!prev.vec16 && normalized.vec16) prev.vec16 = normalized.vec16;
        if (!prev.subBotId && normalized.subBotId) prev.subBotId = normalized.subBotId;
        if (!prev.setupTag && normalized.setupTag) prev.setupTag = normalized.setupTag;
        if (!prev.savedAlerts.length && normalized.savedAlerts.length) prev.savedAlerts = normalized.savedAlerts;
        if (normalized.mfePct > prev.mfePct) {
          prev.mfePct = normalized.mfePct;
          prev.roePct = Math.max(prev.roePct, normalized.roePct);
        }
        if (prev.maePct === 0 && normalized.maePct > 0) prev.maePct = normalized.maePct;
        if (prev.entryPrice <= 0 && normalized.entryPrice > 0) prev.entryPrice = normalized.entryPrice;
      }
    }

    /* FONTE 1 (A Peça que faltava no v1.0!): /encryptos_v5/ml_dataset_compact */
    var compactRows = (rawNodes.datasetCompact && Array.isArray(rawNodes.datasetCompact.samples)) ? rawNodes.datasetCompact.samples : [];
    compactRows.forEach(function (s) {
      if (!s || !s.symbol) return;
      upsertRecord({
        id: s.id,
        source: 'ML_DATASET_16D',
        symbol: s.symbol,
        tf: s.tf || '15m',
        side: 'LONG',
        timeSec: s.candle_time,
        entryPrice: s.entry_price,
        mfePct: s.mfe_pct,
        maePct: s.mae_pct,
        netPct: s.net_pct,
        yWin: Number(s.y_win),
        label: s.label,
        setupTag: s.bucket || s.label || '',
        vec16: s.vec16
      });
    });

    /* FONTE 2: Supabase SQL ml_samples (quando configurado) */
    (rawNodes.supabaseRows || []).forEach(function (s) {
      if (!s || !s.symbol) return;
      upsertRecord({
        id: s.id,
        source: 'SUPABASE_SQL',
        symbol: s.symbol,
        tf: s.tf || '15m',
        side: 'LONG',
        timeSec: s.candle_time,
        entryPrice: s.entry_price,
        mfePct: s.mfe_pct,
        maePct: s.mae_pct,
        netPct: s.net_pct,
        yWin: Number(s.y_win),
        label: s.label,
        setupTag: s.label || '',
        vec16: s.vec16
      });
    });

    /* FONTE 3: /encryptos_v5/neural_pattern_vault (NUNCA mais marca GOLD manual falso!) */
    var nv = rawNodes.neuralVault || {};
    Object.keys(nv).forEach(function (vk) {
      var v = nv[vk];
      if (!v || typeof v !== 'object' || !v.symbol) return;
      var isLoss = v.outcome === 'LOSS' || v.kind === 'TRAP_STOP';
      upsertRecord({
        id: v.id || vk,
        source: 'NEURAL_VAULT_16D',
        symbol: v.symbol,
        tf: v.tf || '15m',
        side: v.side || 'LONG',
        timeSec: v.time || v.savedAt,
        entryPrice: v.entryPrice,
        mfePct: v.mfePct,
        maePct: v.maePct,
        netPct: v.netPct,
        yWin: isLoss ? 0 : 1,
        label: isLoss ? 'TRAP_LOSS' : (v.isGold ? 'MEGA_40_50' : 'WIN'),
        setupTag: v.setupTag || v.bucket || v.kind || '',
        statusReason: v.exitReason || '',
        vec16: v.vec16
      });
    });

    /* FONTE 4: /encryptos_v5/ml_top3_tracker (active + historyCompact) */
    var t3 = rawNodes.top3 || {};
    Object.values(t3.active || {}).forEach(function (a) {
      if (!a || !a.s) return;
      upsertRecord({
        id: 'TOP3_' + (a.id || (a.s + '_' + a.t0)),
        source: 'TOP3_LIVE',
        isOpenLive: true,
        symbol: a.s,
        tf: '15m',
        side: 'LONG',
        timeSec: a.t0,
        entryPrice: a.p0,
        mfePct: a.mfe,
        maePct: a.mae,
        netPct: r2(num(a.retNow, 0) - ROUNDTRIP_COST_PCT),
        label: a.lbl || 'TRACKING',
        setupTag: a.bkt || 'E1_WAVE_START',
        vec16: a.v16
      });
    });

    (Array.isArray(t3.historyCompact) ? t3.historyCompact : []).forEach(function (h) {
      if (!h || !h.s) return;
      upsertRecord({
        id: 'TOP3_' + (h.id || (h.s + '_' + h.t0)),
        source: 'TOP3_HISTORY',
        symbol: h.s,
        tf: '15m',
        side: 'LONG',
        timeSec: h.t0,
        entryPrice: h.p0,
        mfePct: h.mfe,
        maePct: h.mae,
        netPct: h.netPct !== undefined ? h.netPct : r2(num(h.rEnd, 0) - ROUNDTRIP_COST_PCT),
        yWin: ['WIN', 'MEGA_WIN', 'MEGA_40_50'].indexOf(h.lbl) !== -1 ? 1 : (h.lbl === 'TRAP_LOSS' ? 0 : null),
        label: h.lbl,
        setupTag: h.bkt || 'E1_WAVE_START',
        vec16: h.v16
      });
    });

    /* FONTE 5: /encryptos_v5/telegram_cloud_state (watching + history) */
    var tg = rawNodes.tgState || {};
    if (tg.watching && typeof tg.watching === 'object') {
      Object.keys(tg.watching).forEach(function (symKey) {
        var w = tg.watching[symKey];
        if (!w || typeof w !== 'object') return;
        var ent = num(w.entry, 0), cur = num(w.lastPrice, ent), lev = Math.max(1, num(w.leverage, 10));
        var isS = String(w.side || 'LONG').toUpperCase() === 'SHORT';
        var spotNow = ent > 0 ? (((isS ? (ent - cur) : (cur - ent)) / ent) * 100) : 0;
        var mfe = Math.max(num(w.mfePct, 0), spotNow);
        upsertRecord({
          id: w.id || ('WATCH_' + symKey + '_' + (w.openedSec || 0)),
          source: 'BOT_OPEN_24H',
          isOpenLive: true,
          symbol: w.symbol || symKey,
          tf: w.tf || '15m',
          side: w.side || 'LONG',
          subBotId: w.subBotId || null,
          leverage: lev,
          timeSec: w.openedSec || w.openedAt,
          entryPrice: ent,
          mfePct: mfe,
          maePct: w.maePct || 0,
          netPct: r2(spotNow - ROUNDTRIP_COST_PCT),
          roePct: r2((spotNow - ROUNDTRIP_COST_PCT) * lev),
          setupTag: w.setupTag || w.trapType || '',
          vec16: isValidVec16(w.vec16) ? w.vec16 : vec8ToVec16Fallback(w.vec8, mfe >= 2.5, mfe >= 15)
        });
      });
    }

    (Array.isArray(tg.history) ? tg.history : []).forEach(function (h) {
      if (!h || !h.symbol) return;
      var roe = num(h.roePct, 0), lev = Math.max(1, num(h.leverage, 10));
      var mfe = Math.max(num(h.mfePct, 0), roe > 0 ? roe / lev : 0);
      var isWin = roe >= 5.0 && h.mlOutcome !== 'BE_SCRATCH';
      var isTrap = roe <= -4.0 || h.mlOutcome === 'LOSS_TRAP';
      upsertRecord({
        id: h.id || ('TG_' + h.symbol + '_' + (h.openedSec || 0)),
        source: 'BOT_HISTORY_24H',
        symbol: h.symbol,
        tf: h.tf || '15m',
        side: h.side || 'LONG',
        subBotId: h.subBotId || null,
        leverage: lev,
        timeSec: h.openedSec || h.openedAt || h.closedAt,
        entryPrice: h.entry,
        mfePct: mfe,
        maePct: h.maePct || (roe < 0 ? Math.abs(roe / lev) : 0),
        netPct: h.netPct !== undefined ? h.netPct : r2(roe / lev),
        roePct: roe,
        yWin: isWin ? 1 : (isTrap ? 0 : null),
        label: h.mlOutcome || (isWin ? 'WIN' : (isTrap ? 'TRAP_LOSS' : 'SCRATCH')),
        setupTag: h.setupTag || h.trapType || '',
        statusReason: h.reason || '',
        vec16: isValidVec16(h.vec16) ? h.vec16 : vec8ToVec16Fallback(h.vec8, isWin, mfe >= 15)
      });
    });

    /* FONTE 6: /encryptos_v5/ml_curation_vault.approvedById (Soberania Total das Suas Escolhas!) */
    Object.keys(approvedById).forEach(function (k) {
      var ap = approvedById[k];
      if (!ap || typeof ap !== 'object') return;
      var sym = ap.symbol || ap.s || ap.sym;
      if (!sym) return;
      var st = String(ap.status || 'APPROVED').toUpperCase();
      var isTrap = st === 'TRAP_VETO' || Number(ap.y_win) === 0;
      upsertRecord({
        id: ap.id || k,
        source: 'CURATION_MANUAL',
        symbol: sym,
        tf: ap.tf || '15m',
        side: ap.side || 'LONG',
        subBotId: ap.subBotId || ap.botId || null,
        leverage: ap.leverage || 10,
        timeSec: ap.timeSec || ap.candle_time || ap.time || ap.t0 || ap.openedSec || ap.savedAt,
        entryPrice: ap.entryPrice || ap.entry_price || ap.entry || ap.p0,
        mfePct: ap.mfePct !== undefined ? ap.mfePct : (ap.mfe_pct !== undefined ? ap.mfe_pct : ap.mfe),
        maePct: ap.maePct !== undefined ? ap.maePct : (ap.mae_pct !== undefined ? ap.mae_pct : ap.mae),
        netPct: ap.netPct !== undefined ? ap.netPct : ap.net_pct,
        roePct: ap.roePct,
        yWin: isTrap ? 0 : 1,
        label: isTrap ? 'TRAP_LOSS' : (st === 'GOLD' ? 'GOLD' : 'WIN'),
        setupTag: ap.setupTag || ap.setup || ap.bucket || ap.label || '',
        statusReason: ap.exitReason || ap.reason || '',
        alerts: ap.alerts || ap.warnings,
        vec16: ap.vec16 || ap.v16
      });
    });

    /* FONTE 7: Moldes Clonados (champion_playbooks) */
    var pbs = (rawNodes.playbooks && Array.isArray(rawNodes.playbooks.items)) ? rawNodes.playbooks.items : [];
    pbs.forEach(function (pb) {
      if (!pb || !pb.symbol) return;
      upsertRecord({
        id: pb.id || ('PB_' + pb.symbol),
        source: 'CHAMPION_PLAYBOOK',
        symbol: pb.symbol,
        tf: pb.tf || '15m',
        side: pb.side || 'LONG',
        timeSec: pb.entryTimeSec || pb.createdAt,
        entryPrice: pb.entryPrice || 0,
        mfePct: pb.avgMfePct || pb.mfePct || 15,
        maePct: pb.avgMaePct || pb.maePct || 0.9,
        yWin: 1,
        label: 'GOLD',
        setupTag: 'CHAMPION_PLAYBOOK',
        vec16: pb.vec16
      });
    });

    var allRawRecords = Array.from(byId.values());

    /* Desduplicação de 45 minutos (2700s) IDÊNTICA ao signals-db.html e ml-trainer.js */
    var bucket45m = new Map();
    var noiseCount = 0;

    allRawRecords.forEach(function (item) {
      if (item.isOpenLive && !item.isManuallyCurated && !item.isCleanGain) return;
      if (item.isScratchNoise || !item.vec16) {
        noiseCount++;
        return;
      }
      var tSlot = item.timeSec > 0 ? Math.floor(item.timeSec / 2700) : item.id;
      var bKey = item.symbol + '_' + item.tf + '_' + item.side + '_' + tSlot;
      var prev = bucket45m.get(bKey);
      if (!prev) {
        bucket45m.set(bKey, item);
      } else {
        noiseCount++;
        var prevScore = (prev.isManuallyCurated ? 1000 : 0) + (prev.manualStatus === 'GOLD' ? 200 : 0) + prev.mfePct;
        var curScore = (item.isManuallyCurated ? 1000 : 0) + (item.manualStatus === 'GOLD' ? 200 : 0) + item.mfePct;
        if (curScore > prevScore) bucket45m.set(bKey, item);
      }
    });

    var clean45mList = Array.from(bucket45m.values());
    var cleanGains = clean45mList.filter(function (x) { return x.isCleanGain; });
    var cleanStops = clean45mList.filter(function (x) { return x.isCleanStop; });
    var storedForAi = policyMode === 'MANUAL_ONLY'
      ? clean45mList.filter(function (x) { return x.isManuallyCurated; })
      : clean45mList;
    var storedAiGains = storedForAi.filter(function (x) { return x.isCleanGain; });
    var megaWaves15 = cleanGains.filter(function (x) { return x.mfePct >= 15.0; });
    var manualGoldOnly = cleanGains.filter(function (x) { return x.manualStatus === 'GOLD'; });

    var mirrorStats = {
      policyMode: policyMode,
      baseMinCleanMfe: baseMinCleanMfe,
      bannedIdsCount: Object.keys(deletedIds).length,
      rawTotalCount: allRawRecords.length,
      cleanTotalCount: clean45mList.length,
      noiseScratchCount: noiseCount,
      storedForAiCount: storedForAi.length,
      storedAiGainsCount: storedAiGains.length,
      cleanGainsCount: cleanGains.length,
      cleanStopsCount: cleanStops.length,
      winRateCleanPct: clean45mList.length ? Math.round((cleanGains.length / clean45mList.length) * 100) : 0,
      megaWaves15Count: megaWaves15.length,
      manualGoldCount: manualGoldOnly.length,
      openNowCount: openLiveList.length
    };

    return {
      stats: mirrorStats,
      clean45mList: clean45mList,
      cleanGains: cleanGains,
      cleanStops: cleanStops,
      storedForAi: storedForAi,
      storedAiGains: storedAiGains,
      megaWaves15: megaWaves15,
      manualGoldOnly: manualGoldOnly,
      openLiveList: openLiveList
    };
  }

  /* =========================================================================
   * 4. AGRUPAMENTO ANTI-FLOOD POR PERNADA / MOEDA (ADEUS 15x ALLOUSDT!)
   * ========================================================================= */
  function deduplicateWavesForDiversity(signals, dedupMode) {
    if (!Array.isArray(signals) || !signals.length) return [];
    if (dedupMode === 'ALL_45M') {
      return signals.slice().sort(function (a, b) {
        return ((b.manualStatus === 'GOLD' ? 1 : 0) - (a.manualStatus === 'GOLD' ? 1 : 0)) || (b.mfePct - a.mfePct);
      });
    }

    /* Ordena cronologicamente para capturar a VELA RAIZ (início real da pernada c/ melhor relação MFE/MAE) */
    var sortedByTime = signals.slice().sort(function (a, b) { return (a.timeSec || 0) - (b.timeSec || 0); });
    var groups = [];

    sortedByTime.forEach(function (sig) {
      var matchedGroup = null;
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        if (g.symbol === sig.symbol && g.side === sig.side) {
          if (dedupMode === 'ONE_PER_SYMBOL') {
            matchedGroup = g;
            break;
          }
          /* WAVE_24H: agrupa velas da mesma moeda dentro da mesma pernada de 24h (86400s) */
          if (sig.timeSec > 0 && g.lastTimeSec > 0 && Math.abs(sig.timeSec - g.lastTimeSec) <= 86400) {
            matchedGroup = g;
            break;
          }
        }
      }

      if (!matchedGroup) {
        groups.push({
          symbol: sig.symbol,
          side: sig.side,
          lastTimeSec: sig.timeSec || 0,
          members: [sig]
        });
      } else {
        if (sig.timeSec > matchedGroup.lastTimeSec) matchedGroup.lastTimeSec = sig.timeSec;
        matchedGroup.members.push(sig);
      }
    });

    /* Em cada pernada/moeda, elege a melhor Vela Raiz (prioriza GOLD manual + maior MFE com menor calor MAE) */
    var distinctWinners = groups.map(function (g) {
      var best = g.members.slice().sort(function (a, b) {
        var gDiff = (b.manualStatus === 'GOLD' ? 1 : 0) - (a.manualStatus === 'GOLD' ? 1 : 0);
        if (gDiff !== 0) return gDiff;
        var scoreA = a.mfePct - a.maePct * 2.2;
        var scoreB = b.mfePct - b.maePct * 2.2;
        return scoreB - scoreA;
      })[0];

      var maxMfeInWave = Math.max.apply(null, g.members.map(function (m) { return m.mfePct; }));
      var minMaeInWave = Math.min.apply(null, g.members.map(function (m) { return m.maePct; }));
      var clone = Object.assign({}, best);
      clone.mfePct = r2(Math.max(clone.mfePct, maxMfeInWave));
      if (clone.maePct > minMaeInWave && minMaeInWave > 0) clone.maePct = r2(clone.maePct);
      clone.waveConfirmations = g.members.length;
      return clone;
    });

    distinctWinners.sort(function (a, b) {
      var goldDiff = (b.manualStatus === 'GOLD' ? 1 : 0) - (a.manualStatus === 'GOLD' ? 1 : 0);
      if (goldDiff !== 0) return goldDiff;
      var manDiff = (b.isManuallyCurated ? 1 : 0) - (a.isManuallyCurated ? 1 : 0);
      if (manDiff !== 0) return manDiff;
      return (b.mfePct - a.mfePct) || (a.maePct - b.maePct);
    });

    return distinctWinners;
  }

  /* =========================================================================
   * 5. AUTÓPSIA RÁPIDA DE CANDLES NA BINANCE (SÓ NAS TOP MOEDAS DISTINTAS!)
   * ========================================================================= */
  async function fetchKlinesAroundEntry(symbol, tf, entrySec) {
    var tfSec = TF_SECONDS[tf] || 900;
    if (!(entrySec > 1600000000)) return null;
    var startMs = (entrySec - 36 * tfSec) * 1000;
    var endMs = (entrySec + 48 * tfSec) * 1000;
    var qTime = '&startTime=' + startMs + '&endTime=' + endMs + '&limit=96';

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
        var tm = ctl ? setTimeout(function () { ctl.abort(); }, 4500) : null;
        var res = await fetch(attempts[i].url, { signal: ctl ? ctl.signal : undefined });
        if (tm) clearTimeout(tm);
        if (!res.ok) continue;
        var arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 22) {
          var m = attempts[i].mult;
          return arr.map(function (k) {
            var c = +k[4] * m;
            return { time: Math.floor(+k[0] / 1000), open: +k[1] * m, high: +k[2] * m, low: +k[3] * m, close: c };
          });
        }
      } catch (_) {}
    }
    return null;
  }

  async function enrichPhysicsOnDistinctCoin(sig) {
    var bars = await fetchKlinesAroundEntry(sig.symbol, sig.tf, sig.timeSec);
    if (!bars || bars.length < 22) return sig;
    var tfSec = TF_SECONDS[sig.tf] || 900;
    var idx = -1, bestDiff = Infinity;
    for (var i = 0; i < bars.length; i++) {
      var d = Math.abs(bars[i].time - sig.timeSec);
      if (d < bestDiff) { bestDiff = d; idx = i; }
    }
    if (idx < 14 || bestDiff > tfSec * 3) return sig;

    var isShort = sig.side === 'SHORT', dir = isShort ? -1 : 1;
    var atr = 0, k29 = 2 / 30, ema29 = bars[0].close;
    for (var k = 1; k <= idx; k++) {
      var tr = Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close));
      atr = k < 14 ? tr : ((atr * 13 + tr) / 14);
      ema29 = bars[k].close * k29 + ema29 * (1 - k29);
    }
    var cur = bars[idx];
    var entryPx = sig.entryPrice > 0 ? sig.entryPrice : cur.close;
    atr = Math.max(atr, entryPx * 0.0025);
    var atrPct = r2((atr / entryPx) * 100);
    var distEma29Pct = r2((((cur.close - ema29) / Math.max(1e-9, ema29)) * 100) * dir);

    var hit15R = false, maxAdvPx = entryPx, peakPx = entryPx, maxSurfPullbackAtr = 0, ddAtPeakAtr = 0;
    for (var f = idx + 1; f < bars.length; f++) {
      var fb = bars[f];
      var fav = isShort ? fb.low : fb.high;
      var adv = isShort ? fb.high : fb.low;
      if (!hit15R) {
        if (isShort ? (adv > maxAdvPx) : (adv < maxAdvPx)) maxAdvPx = adv;
        if (((fav - entryPx) * dir) >= atr * 1.5) hit15R = true;
      }
      if (isShort ? (fav < peakPx) : (fav > peakPx)) {
        peakPx = fav;
        ddAtPeakAtr = r2(maxSurfPullbackAtr);
      }
      var curPbAtr = ((peakPx - adv) * dir) / atr;
      if (curPbAtr > maxSurfPullbackAtr) maxSurfPullbackAtr = curPbAtr;
    }

    var maeBeforeBePct = r2(Math.max(0, (((entryPx - maxAdvPx) * dir) / entryPx) * 100));
    sig.wavePhysics = {
      atrPct: atrPct,
      distEma29Pct: distEma29Pct,
      maeBeforeBePct: maeBeforeBePct,
      maeBeforeBeAtr: r2(maeBeforeBePct / Math.max(0.2, atrPct)),
      maxSurfPullbackAtr: ddAtPeakAtr
    };
    return sig;
  }

  /* =========================================================================
   * 6. TREINO DO PROTÓTIPO SGD 16D PONDERADO POR MOEDA + AUDITORIA VEC16 REAL
   * ========================================================================= */
  function trainCoinBalancedPrototype16D(allTopGains, allStops) {
    var positives = allTopGains.filter(function (s) { return isValidVec16(s.vec16); });
    var negatives = allStops.filter(function (s) { return isValidVec16(s.vec16); });
    if (positives.length < 5 || negatives.length < 5) return null;

    /* Conta frequência por símbolo para que ALLOUSDT c/ 12 velas não pese 12x mais que INITUSDT! */
    var symFreq = {};
    positives.concat(negatives).forEach(function (s) {
      symFreq[s.symbol] = (symFreq[s.symbol] || 0) + 1;
    });

    var w = new Array(16).fill(0);
    var b = 0;
    var posClassBalance = clamp(negatives.length / Math.max(1, positives.length), 0.75, 3.5);
    var trainRows = positives.map(function (s) { return { y: 1, s: s }; })
      .concat(negatives.map(function (s) { return { y: 0, s: s }; }));

    for (var ep = 0; ep < 220; ep++) {
      var lr = 0.055 / (1 + ep * 0.014);
      for (var i = 0; i < trainRows.length; i++) {
        var row = trainRows[i];
        var v = row.s.vec16;
        var z = b;
        for (var j = 0; j < 16; j++) z += w[j] * v[j];
        var p = sigmoid(z);
        var coinDeBias = 1 / Math.sqrt(Math.max(1, symFreq[row.s.symbol] || 1));
        var goldBoost = row.s.manualStatus === 'GOLD' ? 1.45 : (row.s.mfePct >= 25 ? 1.25 : 1.0);
        var sw = (row.y === 1 ? posClassBalance * goldBoost : 1.15) * coinDeBias;
        var err = (p - row.y) * sw;
        b -= lr * err;
        for (var k = 0; k < 16; k++) {
          w[k] -= lr * (err * v[k] + 0.008 * w[k]);
        }
      }
    }

    var hits = 0, hiConfCnt = 0, hiConfWins = 0;
    trainRows.forEach(function (row) {
      var z = b;
      for (var j = 0; j < 16; j++) z += w[j] * row.s.vec16[j];
      var prob = sigmoid(z);
      if ((prob >= 0.52 ? 1 : 0) === row.y) hits++;
      if (prob >= 0.60) {
        hiConfCnt++;
        if (row.y === 1) hiConfWins++;
      }
    });

    var baseWr = Math.round((positives.length / trainRows.length) * 100);
    var superWr = hiConfCnt >= 5 ? Math.round((hiConfWins / hiConfCnt) * 100) : baseWr;

    return {
      trainedOnPositives: positives.length,
      trainedOnNegatives: negatives.length,
      uniqueCoinsInTraining: Object.keys(symFreq).length,
      bias: r3(b),
      weights16: w.map(r3),
      accuracyPct: Math.round((hits / trainRows.length) * 100),
      baseWinRatePct: baseWr,
      superEngineFilteredWinRatePct: superWr,
      winRateLiftPct: superWr - baseWr
    };
  }

  function buildSuperMotorBlueprintV2(allMatchedTop, distinctTop, stopsPool, dbMirrorStats, rawNodes) {
    /* Percentis calculados sobre Moedas/Ondas Distintas para zero distorção de moeda repetida! */
    var refList = distinctTop.length >= 5 ? distinctTop : allMatchedTop;
    var mfes = refList.map(function (s) { return s.mfePct; }).filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; });
    var maesPct = refList.map(function (s) {
      return (s.wavePhysics && s.wavePhysics.maeBeforeBePct > 0) ? s.wavePhysics.maeBeforeBePct : s.maePct;
    }).filter(function (x) { return x >= 0; }).sort(function (a, b) { return a - b; });

    var maesAtr = refList
      .filter(function (s) { return s.wavePhysics && s.wavePhysics.maeBeforeBeAtr > 0; })
      .map(function (s) { return s.wavePhysics.maeBeforeBeAtr; })
      .sort(function (a, b) { return a - b; });

    var pullbacksAtr = refList
      .filter(function (s) { return s.wavePhysics && s.wavePhysics.maxSurfPullbackAtr > 0; })
      .map(function (s) { return s.wavePhysics.maxSurfPullbackAtr; })
      .sort(function (a, b) { return a - b; });

    /* Análise Contrastiva Completa das 16 Dimensões de vec16 (SOBRE 100% DO BANCO FILTRADO!) */
    var topVecItems = allMatchedTop.filter(function (s) { return isValidVec16(s.vec16); });
    var stopVecItems = stopsPool.filter(function (s) { return isValidVec16(s.vec16); });

    /* Pesos despolarizados por moeda para a média vec16 não ser dominada por ALLOUSDT */
    var coinCntTop = {}, coinCntStop = {};
    topVecItems.forEach(function (s) { coinCntTop[s.symbol] = (coinCntTop[s.symbol] || 0) + 1; });
    stopVecItems.forEach(function (s) { coinCntStop[s.symbol] = (coinCntStop[s.symbol] || 0) + 1; });

    var sgdProto = trainCoinBalancedPrototype16D(topVecItems, stopVecItems);

    var vec16Signature = VEC16_NAMES.map(function (featName, idx) {
      var valsTop = [], wSumTop = 0, wTotTop = 0, negInTopCnt = 0;
      topVecItems.forEach(function (s) {
        var val = Number(s.vec16[idx] || 0);
        var cw = 1 / Math.sqrt(coinCntTop[s.symbol] || 1);
        valsTop.push(val);
        wSumTop += val * cw;
        wTotTop += cw;
        if (val < 0) negInTopCnt++;
      });
      valsTop.sort(function (a, b) { return a - b; });

      var wSumStop = 0, wTotStop = 0;
      stopVecItems.forEach(function (s) {
        var val = Number(s.vec16[idx] || 0);
        var cw = 1 / Math.sqrt(coinCntStop[s.symbol] || 1);
        wSumStop += val * cw;
        wTotStop += cw;
      });

      var meanTop = wTotTop > 0 ? r3(wSumTop / wTotTop) : null;
      var meanStop = wTotStop > 0 ? r3(wSumStop / wTotStop) : null;
      var liftDelta = (meanTop !== null && meanStop !== null) ? r3(meanTop - meanStop) : null;
      var pctNegativeInWinners = topVecItems.length ? Math.round((negInTopCnt / topVecItems.length) * 100) : 0;

      return {
        idx: idx,
        feature: featName,
        ruleWhenNegative: VEC16_SHORT_RULES[idx],
        meanTop: meanTop,
        meanStop: meanStop,
        liftDelta: liftDelta,
        sgdWeight: sgdProto ? sgdProto.weights16[idx] : null,
        p20Top: percentile(valsTop, 20),
        p50Top: percentile(valsTop, 50),
        p80Top: percentile(valsTop, 80),
        pctNegativeInWinners: pctNegativeInWinners
      };
    });

    /* Falsos Vetos Reais: Regras onde >= 22% das Campeãs estavam negativas no vec16 E o lift contra Stops é fraco (< 0.14) */
    var falseVetos = vec16Signature
      .filter(function (f) {
        return f.pctNegativeInWinners >= 22 && (f.liftDelta === null || f.liftDelta < 0.14);
      })
      .sort(function (a, b) { return b.pctNegativeInWinners - a.pctNegativeInWinners; })
      .map(function (f) {
        return {
          idx: f.idx,
          feature: f.feature,
          rule: f.ruleWhenNegative,
          pctWinnersPenalized: f.pctNegativeInWinners,
          liftVsStops: f.liftDelta,
          actionForSuperEngine: f.liftDelta !== null && f.liftDelta <= 0
            ? 'REMOVER_VETO_RIGIDO (Não separa Gain de Stop)'
            : 'TORNAR_CONTEXTUAL_POR_GAVETA'
        };
      });

    /* Pilares Ouro Reais: Features que MAIS separam as Campeãs dos 149 Stops! */
    var goldDrivers = vec16Signature
      .filter(function (f) { return f.liftDelta !== null; })
      .slice()
      .sort(function (a, b) { return (b.liftDelta || 0) - (a.liftDelta || 0); })
      .slice(0, 6);

    var tfDist = {}, setupDist = {}, alphaCnt = 0;
    refList.forEach(function (s) {
      if (s.isAlphaPerp) alphaCnt++;
      tfDist[s.tf] = (tfDist[s.tf] || 0) + 1;
      var st = s.setupTag || 'E1_WAVE_START';
      setupDist[st] = (setupDist[st] || 0) + 1;
    });

    var stopSpotCalibrated = maesPct.length ? r2(clamp(percentile(maesPct, 82) + 0.25, 0.90, 3.60)) : 1.55;
    var stopAtrCalibrated = maesAtr.length ? r2(clamp(percentile(maesAtr, 82) + 0.20, 0.85, 2.40)) : 1.25;
    var trailAtrCalibrated = pullbacksAtr.length ? r2(clamp(percentile(pullbacksAtr, 75) + 0.20, 1.35, 3.10)) : 1.85;

    return {
      generatedAtIso: new Date().toISOString(),
      harvesterVersion: VERSION,
      databaseMirrorCounts: dbMirrorStats,
      selectionSummary: {
        filterMode: runtime.mode,
        dedupMode: runtime.dedupMode,
        minMfeSpotPctApplied: runtime.minMfePct,
        totalSignalsAnalyzedInMath: allMatchedTop.length,
        distinctCoinsOrWavesCount: distinctTop.length,
        contrastiveStopsCount: stopVecItems.length,
        alphaPerpSharePct: refList.length ? Math.round((alphaCnt / refList.length) * 100) : 0,
        tfDistribution: tfDist,
        topSetupsDistribution: setupDist
      },
      mfePercentilesSpotPct: {
        p25: percentile(mfes, 25),
        medianP50: percentile(mfes, 50),
        p75: percentile(mfes, 75),
        p90: percentile(mfes, 90),
        max: mfes.length ? r2(mfes[mfes.length - 1]) : 0
      },
      maeHeatPercentilesSpotPct: {
        medianP50: percentile(maesPct, 50),
        p80: percentile(maesPct, 80),
        p90: percentile(maesPct, 90)
      },
      calibratedSuperEngineParams: {
        antiViolinStopAtr: stopAtrCalibrated,
        antiViolinStopSpotPct: stopSpotCalibrated,
        optimalTrailingPullbackAtr: trailAtrCalibrated,
        suggestedLeverageFor11PctRoeRisk: clamp(Math.floor(11.0 / (stopSpotCalibrated + ROUNDTRIP_COST_PCT)), 2, 12)
      },
      prototypeSgd16DCoinBalanced: sgdProto,
      topGoldDriversVsStops: goldDrivers,
      falseVetosPenalizingRealWinners: falseVetos,
      fullVec16ContrastiveTable: vec16Signature,
      currentCloudBotConfig: rawNodes.tgConfig ? {
        engineTf: rawNodes.tgConfig.engineTf,
        sideMode: rawNodes.tgConfig.sideMode,
        minScoreLong: rawNodes.tgConfig.minScoreLong,
        minOiTrend: rawNodes.tgConfig.minOiTrend,
        onlyBinanceAlpha: rawNodes.tgConfig.onlyBinanceAlpha,
        beTriggerRoePct: rawNodes.tgConfig.beTriggerRoePct
      } : null
    };
  }

  function formatCompactDossierForChat(blueprint, distinctTop) {
    var exportedExamples = distinctTop.slice(0, runtime.maxExportExamples).map(function (s, idx) {
      var negativeDims = [];
      if (isValidVec16(s.vec16)) {
        for (var j = 0; j < 16; j++) {
          if (s.vec16[j] <= -0.25) negativeDims.push(j);
        }
      }
      return {
        rk: idx + 1,
        sym: s.symbol,
        tf: s.tf,
        side: s.side,
        badge: s.displayBadge,
        waves: s.waveConfirmations > 1 ? s.waveConfirmations : undefined,
        alpha: s.isAlphaPerp ? 1 : 0,
        bot: s.subBotId || undefined,
        t0: s.timeSec ? new Date(s.timeSec * 1000).toISOString().slice(0, 16) : undefined,
        mfe: s.mfePct,
        mae: s.maePct,
        setup: s.setupTag || undefined,
        phys: s.wavePhysics || undefined,
        negV16Idx: negativeDims.length ? negativeDims : undefined,
        v16: s.vec16 ? s.vec16.map(function (x) { return Number(Number(x).toFixed(2)); }) : undefined
      };
    });

    var payload = {
      schema: 'encryptos.super_engine_dossier.v2',
      blueprint: blueprint,
      distinctWinningWaves: exportedExamples
    };

    var sgd = blueprint.prototypeSgd16DCoinBalanced;
    var db = blueprint.databaseMirrorCounts;
    var sel = blueprint.selectionSummary;

    var headerLines = [
      '=== DOSSIÊ OFICIAL DO BANCO 16D -> CONSTRUÇÃO DO SUPER MOTOR (ENCRYPTOS QUANT v5) ===',
      'Espelho Confirmado do Banco: ' + db.cleanTotalCount + ' Sinais Limpos 16D (' + db.cleanGainsCount + ' Gains vs ' + db.cleanStopsCount + ' Stops = ' + db.winRateCleanPct + '% WR) | ' + db.storedForAiCount + ' Armazenados p/ IA (' + db.policyMode + ') | ' + db.megaWaves15Count + ' Mega-Ondas >=15% | ' + db.bannedIdsCount + ' IDs Banidos respeitados.',
      'Amostra Analisada no Blueprint: ' + sel.totalSignalsAnalyzedInMath + ' Gains reais desduplicados em ' + sel.distinctCoinsOrWavesCount + ' Moedas/Ondas Distintas (zero flood de moeda única) vs ' + sel.contrastiveStopsCount + ' Stops reais.',
      sgd ? ('Protótipo SGD 16D (Balanceado por Moeda): Base ' + sgd.baseWinRatePct + '% -> Filtrado Super Motor ' + sgd.superEngineFilteredWinRatePct + '% (+' + sgd.winRateLiftPct + '% Lift em ' + sgd.uniqueCoinsInTraining + ' moedas distintas).') : '',
      'Física Calibrada: MFE Mediano +' + blueprint.mfePercentilesSpotPct.medianP50 + '% (P75 +' + blueprint.mfePercentilesSpotPct.p75 + '% / Máx +' + blueprint.mfePercentilesSpotPct.max + '%) | Stop Anti-Violino ' + blueprint.calibratedSuperEngineParams.antiViolinStopAtr + ' ATR (-' + blueprint.calibratedSuperEngineParams.antiViolinStopSpotPct + '% Spot) | Surf Trail ' + blueprint.calibratedSuperEngineParams.optimalTrailingPullbackAtr + ' ATR.',
      '',
      'JSON COMPLETO DO BLUEPRINT 16D + CAMPEÃS DISTINTAS:',
      JSON.stringify(payload)
    ];

    return { text: headerLines.filter(Boolean).join('\n'), payload: payload };
  }

  /* =========================================================================
   * 7. PIPELINE PRINCIPAL DE COLETA E AUDITORIA
   * ========================================================================= */
  async function runHarvestPipeline(onProgress) {
    if (runtime.running) return null;
    runtime.running = true;

    try {
      if (onProgress) onProgress('Lendo os mesmos nós do Banco de Sinais (incluindo ml_dataset_compact)...', 14);

      var fetched = await Promise.all([
        fbGetNode('ml_curation_vault'),
        fbGetNode('ml_dataset_compact'),
        fbGetNode('ml_top3_tracker'),
        fbGetNode('telegram_cloud_state'),
        fbGetNode('neural_pattern_vault'),
        fbGetNode('champion_playbooks'),
        fbGetNode('telegram_cloud_config'),
        fbGetNode('ml_brain_live'),
        fetchSupabaseSamplesSafe(),
        loadAlphaPerpRegistrySet()
      ]);

      var rawNodes = {
        curation: fetched[0],
        datasetCompact: fetched[1],
        top3: fetched[2],
        tgState: fetched[3],
        neuralVault: fetched[4],
        playbooks: fetched[5],
        tgConfig: fetched[6],
        mlBrain: fetched[7],
        supabaseRows: fetched[8]
      };
      var perpSet = fetched[9];

      if (onProgress) onProgress('Aplicando Trava Anti-Ressurreição e espelhando contadores 16D...', 34);
      var db = buildMirroredSignalsDatabase(rawNodes, perpSet);
      runtime.lastDbMirrorStats = db.stats;

      /* Na 1ª abertura automática, sincroniza o modo com a política ativa do seu signals-db.html! */
      if (runtime.mode === 'AUTO_SYNC') {
        runtime.mode = (db.stats.policyMode === 'MANUAL_ONLY' && db.storedAiGains.length >= 5)
          ? 'STORED_AI_GAINS'
          : 'MEGA_WAVES_15';
        runtime.minMfePct = db.stats.baseMinCleanMfe || 2.5;
        var selEl = typeof document !== 'undefined' ? document.getElementById('eq-th-mode-sel') : null;
        var mfeEl = typeof document !== 'undefined' ? document.getElementById('eq-th-mfe-inp') : null;
        if (selEl) selEl.value = runtime.mode;
        if (mfeEl) mfeEl.value = String(runtime.minMfePct);
      }

      var baseTopPool = [];
      if (runtime.mode === 'STORED_AI_GAINS') {
        baseTopPool = db.storedAiGains;
      } else if (runtime.mode === 'MEGA_WAVES_15') {
        baseTopPool = db.megaWaves15;
      } else if (runtime.mode === 'ONLY_GOLD_MANUAL') {
        baseTopPool = db.manualGoldOnly;
      } else {
        baseTopPool = db.cleanGains;
      }

      /* Aplica MFE Spot Mínimo REAL em TODOS os modos (nunca ignora o input!) */
      var minMfeSpot = Math.max(0, num(runtime.minMfePct, 2.5));
      var allMatchedTop = baseTopPool.filter(function (s) {
        return s.mfePct >= minMfeSpot;
      });

      /* Contraste de Stops: se estiver em modo manual e houver stops curados suficientes, prioriza; senão usa todos os 149 Stops limpos */
      var manualStops = db.storedForAi.filter(function (s) { return s.isCleanStop; });
      var stopsPool = (runtime.mode === 'STORED_AI_GAINS' && manualStops.length >= 15) ? manualStops : db.cleanStops;

      if (onProgress) onProgress('Desduplicando ondas da mesma moeda para máxima variedade...', 48);
      var distinctTop = deduplicateWavesForDiversity(allMatchedTop, runtime.dedupMode);

      if (runtime.deepCandleAutopsy && distinctTop.length > 0) {
        var toAudit = distinctTop.slice(0, Math.min(distinctTop.length, 26));
        var done = 0, cursor = 0;
        var workers = new Array(Math.min(5, toAudit.length)).fill(0).map(async function () {
          while (cursor < toAudit.length) {
            var idx = cursor++;
            await enrichPhysicsOnDistinctCoin(toAudit[idx]);
            done++;
            if (onProgress) {
              var pct = 50 + Math.round((done / toAudit.length) * 40);
              onProgress('Medindo ATR & Stop Anti-Violino nas distintas: ' + toAudit[idx].symbol + ' (' + done + '/' + toAudit.length + ')...', pct);
            }
          }
        });
        await Promise.all(workers);
      }

      if (onProgress) onProgress('Treinando Protótipo SGD 16D sobre todas as ' + allMatchedTop.length + ' amostras...', 95);
      var blueprint = buildSuperMotorBlueprintV2(allMatchedTop, distinctTop, stopsPool, db.stats, rawNodes);
      var formatted = formatCompactDossierForChat(blueprint, distinctTop);

      runtime.lastTopAllMatched = allMatchedTop;
      runtime.lastTopDistinct = distinctTop;
      runtime.lastStopsPool = stopsPool;
      runtime.lastPayloadObj = formatted.payload;
      runtime.lastReportText = formatted.text;

      if (onProgress) onProgress('Dossiê v2.0 sincronizado e pronto para copiar!', 100);
      return {
        dbStats: db.stats,
        blueprint: blueprint,
        allMatchedTop: allMatchedTop,
        distinctTop: distinctTop,
        stopsPool: stopsPool,
        text: formatted.text,
        payload: formatted.payload
      };
    } finally {
      runtime.running = false;
    }
  }

  /* =========================================================================
   * 8. MODAL STEALTH CARBONO v2.0 + INJEÇÃO AUTOMÁTICA NAS TELAS
   * ========================================================================= */
  function injectHarvesterStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var oldStyle = document.getElementById('eq-top-harvester-style-v1');
    if (oldStyle) oldStyle.remove();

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
      '  position: fixed; inset: 0; z-index: 110; background: rgba(0, 0, 0, 0.84);',
      '  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);',
      '  display: none; align-items: flex-end; justify-content: center; padding: 0;',
      '  font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; color: #f4f4f5;',
      '}',
      '#' + MODAL_ID + '.is-open { display: flex; }',
      '@media (min-width: 640px) { #' + MODAL_ID + ' { align-items: center; padding: 16px; } }',
      '.eq-th-sheet {',
      '  width: 100%; max-width: 750px; max-height: 92dvh;',
      '  background: #0c0c0e; border: 1px solid #32323b; border-radius: 22px 22px 0 0;',
      '  display: flex; flex-direction: column; overflow: hidden;',
      '  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.96);',
      '  padding-bottom: env(safe-area-inset-bottom, 0px);',
      '}',
      '@media (min-width: 640px) { .eq-th-sheet { border-radius: 20px; max-height: 89dvh; } }',
      '.eq-th-hdr {',
      '  padding: 13px 16px; border-bottom: 1px solid #232329; background: #08080a;',
      '  display: flex; align-items: center; justify-content: space-between; gap: 10px;',
      '}',
      '.eq-th-mirror-strip {',
      '  padding: 7px 14px; background: #050506; border-bottom: 1px solid #232329;',
      '  font: 600 10.2px "JetBrains Mono", monospace; color: #a1a1aa;',
      '  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px;',
      '}',
      '.eq-th-body {',
      '  flex: 1 1 auto; overflow-y: auto; padding: 13px 16px;',
      '  display: flex; flex-direction: column; gap: 11px; -webkit-overflow-scrolling: touch;',
      '}',
      '.eq-th-controls {',
      '  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;',
      '}',
      '@media (min-width: 640px) { .eq-th-controls { grid-template-columns: 1.45fr 1.25fr 0.75fr 0.85fr; } }',
      '.eq-th-inp {',
      '  width: 100%; height: 37px; padding: 0 10px; border-radius: 10px;',
      '  background: #050506; border: 1px solid #232329; color: #f4f4f5;',
      '  font-size: 16px !important; font-family: "JetBrains Mono", monospace; outline: none;',
      '}',
      '.eq-th-kpis {',
      '  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;',
      '}',
      '@media (min-width: 640px) { .eq-th-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); } }',
      '.eq-th-kpi {',
      '  padding: 9px 11px; border-radius: 12px; background: #050506; border: 1px solid #232329;',
      '  font-family: "JetBrains Mono", monospace; font-variant-numeric: tabular-nums;',
      '}',
      '.eq-th-kpi span { display: block; font-size: 9.2px; color: #8a8a95; text-transform: uppercase; }',
      '.eq-th-kpi strong { display: block; font-size: 13px; margin-top: 3px; }',
      '.eq-th-warn-box {',
      '  display: none; padding: 9px 11px; border-radius: 11px;',
      '  background: rgba(249, 115, 22, 0.13); border: 1px solid rgba(249, 115, 22, 0.45);',
      '  color: #fbbf24; font: 600 11px "JetBrains Mono", monospace; align-items: center; justify-content: space-between; gap: 8px;',
      '}',
      '.eq-th-list {',
      '  max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px;',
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
    var oldModal = document.getElementById('eq-top-harvester-modal-v1');
    if (oldModal) oldModal.remove();

    var modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.innerHTML =
      '<div class="eq-th-sheet">' +
        '<div class="eq-th-hdr">' +
          '<div>' +
            '<div style="display:flex;align-items:center;gap:7px;">' +
              '<span style="padding:2px 7px;border-radius:6px;background:rgba(0,255,136,0.14);border:1px solid rgba(0,255,136,0.45);color:#00ff88;font:800 10px \'JetBrains Mono\',monospace;">SUPER MOTOR LAB v2.0</span>' +
              '<strong style="font-size:13.5px;color:#fff;">Coletor Sincronizado c/ Banco de Sinais 16D</strong>' +
            '</div>' +
            '<div id="eq-th-progress-lbl" style="font:500 10.5px \'JetBrains Mono\',monospace;color:#8a8a95;margin-top:2px;">Conectando aos nós oficiais do Banco de Sinais...</div>' +
          '</div>' +
          '<button type="button" id="eq-th-close-btn" style="width:32px;height:32px;border-radius:10px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-weight:700;cursor:pointer;">✕</button>' +
        '</div>' +

        '<div style="height:3px;width:100%;background:#141418;overflow:hidden;">' +
          '<div id="eq-th-progress-bar" style="height:100%;width:0%;background:#00ff88;transition:width 0.2s ease;"></div>' +
        '</div>' +

        '<div id="eq-th-mirror-bar" class="eq-th-mirror-strip">' +
          '<span>Espelho do Banco: aguardando sincronia...</span>' +
        '</div>' +

        '<div class="eq-th-body">' +
          '<div class="eq-th-controls">' +
            '<div>' +
              '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Fonte Exata do Banco</label>' +
              '<select id="eq-th-mode-sel" class="eq-th-inp">' +
                '<option value="STORED_AI_GAINS">🔒 Armazenados p/ IA (Seus Escolhidos)</option>' +
                '<option value="MEGA_WAVES_15">🌊 Mega-Ondas do Banco (MFE ≥ 15%)</option>' +
                '<option value="ALL_CLEAN_GAINS">✅ Todos os Gains Limpos 16D</option>' +
                '<option value="ONLY_GOLD_MANUAL">⭐ Só Etiqueta GOLD Manual</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">Anti-Repetição de Moeda</label>' +
              '<select id="eq-th-dedup-sel" class="eq-th-inp">' +
                '<option value="WAVE_24H" selected>🧬 1 Raiz por Onda (24h)</option>' +
                '<option value="ONE_PER_SYMBOL">🪙 1 Melhor por Moeda</option>' +
                '<option value="ALL_45M">📚 Todas Velas (45m)</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:3px;">MFE Spot Mín (%)</label>' +
              '<input id="eq-th-mfe-inp" type="number" step="0.5" min="0" max="200" value="2.5" class="eq-th-inp" />' +
            '</div>' +
            '<div style="display:flex;align-items:flex-end;">' +
              '<button type="button" id="eq-th-run-btn" style="width:100%;height:37px;border-radius:10px;background:#ffffff;color:#050506;border:0;font:800 11.5px \'Inter\',sans-serif;cursor:pointer;">⚡ Coletar Agora</button>' +
            '</div>' +
          '</div>' +

          '<div id="eq-th-spot-warn" class="eq-th-warn-box">' +
            '<span id="eq-th-spot-warn-txt">Atenção: MFE Spot (%) é sem alavancagem (+10% Spot = +100% ROE em 10x).</span>' +
            '<button type="button" id="eq-th-fix-mfe10" style="height:26px;padding:0 10px;border-radius:7px;background:#ffffff;color:#050506;border:0;font:800 10.5px \'Inter\',sans-serif;cursor:pointer;flex-shrink:0;">Usar +10% Spot</button>' +
          '</div>' +

          '<label style="display:flex;align-items:center;gap:8px;font-size:11px;color:#d4d4d8;cursor:pointer;">' +
            '<input id="eq-th-autopsy-chk" type="checkbox" checked style="accent-color:#00ff88;width:15px;height:15px;" />' +
            '<span>Medir ATR &amp; Stop Anti-Violino nas velas da Binance (pesos e Falsos Vetos usam 100% do vec16 real do banco)</span>' +
          '</label>' +

          '<div class="eq-th-kpis">' +
            '<div class="eq-th-kpi"><span>Amostras ➔ Ondas Únicas</span><strong id="eq-th-k-cnt" style="color:#00ff88;">--</strong></div>' +
            '<div class="eq-th-kpi"><span>Lift Protótipo SGD 16D</span><strong id="eq-th-k-lift" style="color:#22c55e;">--</strong></div>' +
            '<div class="eq-th-kpi"><span>Stop Ideal Anti-Violino</span><strong id="eq-th-k-stop" style="color:#f97316;">--</strong></div>' +
            '<div class="eq-th-kpi"><span>Pilar #1 vs Falso Veto</span><strong id="eq-th-k-veto" style="color:#e4e4e7;font-size:10.5px;">--</strong></div>' +
          '</div>' +

          '<div id="eq-th-preview-list" class="eq-th-list"></div>' +

          '<div>' +
            '<label style="display:block;font-size:10px;color:#8a8a95;margin-bottom:4px;">Dossiê Completo 16D Pronto p/ Colar no Chat (Treinado em 100% do banco filtrado)</label>' +
            '<textarea id="eq-th-output-ta" rows="4" readonly class="eq-th-inp" style="height:88px;padding:8px;line-height:1.38;color:#a1a1aa;resize:none;"></textarea>' +
          '</div>' +
        '</div>' +

        '<div class="eq-th-ftr">' +
          '<button type="button" id="eq-th-copy-btn" class="eq-th-cta-copy">📋 Copiar Dossiê TOP p/ Colar no Chat</button>' +
          '<button type="button" id="eq-th-dl-btn" class="eq-th-btn-sec" title="Baixar arquivo .JSON completo">⬇️ .JSON</button>' +
        '</div>' +
      '</div>';

    modal.addEventListener('click', function (e) {
      if (e.target === modal) modal.classList.remove('is-open');
    });
    document.body.appendChild(modal);

    document.getElementById('eq-th-close-btn').onclick = function () {
      modal.classList.remove('is-open');
    };

    document.getElementById('eq-th-mode-sel').onchange = function (e) {
      var v = e.target.value;
      var mfeInp = document.getElementById('eq-th-mfe-inp');
      if (v === 'MEGA_WAVES_15' && num(mfeInp.value, 0) < 15) mfeInp.value = '15.0';
      else if (v !== 'MEGA_WAVES_15' && num(mfeInp.value, 0) === 15) mfeInp.value = '2.5';
      triggerModalHarvestRun(false);
    };

    document.getElementById('eq-th-dedup-sel').onchange = function () {
      triggerModalHarvestRun(false);
    };

    document.getElementById('eq-th-run-btn').onclick = function () {
      triggerModalHarvestRun(false);
    };

    document.getElementById('eq-th-fix-mfe10').onclick = function () {
      document.getElementById('eq-th-mfe-inp').value = '10.0';
      triggerModalHarvestRun(false);
    };

    document.getElementById('eq-th-copy-btn').onclick = function () {
      if (!runtime.lastReportText) {
        showMiniToast('Aguarde concluir a leitura do banco...', true);
        return;
      }
      var ok = copyTextSyncSafe(runtime.lastReportText);
      showMiniToast(
        ok
          ? ('Copiado (' + runtime.lastTopAllMatched.length + ' sinais / ' + runtime.lastTopDistinct.length + ' ondas distintas)! Cole aqui no chat.')
          : 'Toque na caixa de texto acima e escolha Copiar',
        !ok
      );
    };

    document.getElementById('eq-th-dl-btn').onclick = function () {
      if (!runtime.lastPayloadObj) return;
      try {
        var fullExport = Object.assign({}, runtime.lastPayloadObj, {
          allMatchedRawCount: runtime.lastTopAllMatched.length
        });
        var blob = new Blob([JSON.stringify(fullExport, null, 2)], { type: 'application/json;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'encryptos_super_motor_16d_' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      } catch (_) {}
    };

    return modal;
  }

  async function triggerModalHarvestRun(isInitialAuto) {
    ensureHarvesterModalDom();
    if (!isInitialAuto) {
      runtime.mode = document.getElementById('eq-th-mode-sel').value || 'STORED_AI_GAINS';
      runtime.minMfePct = num(document.getElementById('eq-th-mfe-inp').value, 2.5);
    }
    runtime.dedupMode = document.getElementById('eq-th-dedup-sel').value || 'WAVE_24H';
    runtime.deepCandleAutopsy = Boolean(document.getElementById('eq-th-autopsy-chk').checked);

    var warnBox = document.getElementById('eq-th-spot-warn');
    if (warnBox) {
      warnBox.style.display = runtime.minMfePct >= 45 ? 'flex' : 'none';
    }

    var lbl = document.getElementById('eq-th-progress-lbl');
    var bar = document.getElementById('eq-th-progress-bar');
    var listEl = document.getElementById('eq-th-preview-list');
    var ta = document.getElementById('eq-th-output-ta');
    var mirrorBar = document.getElementById('eq-th-mirror-bar');

    if (listEl) listEl.innerHTML = '<div style="padding:14px;text-align:center;color:#8a8a95;font-size:11.5px;">Sincronizando com os contadores oficiais do seu Banco de Sinais 16D...</div>';

    var res = await runHarvestPipeline(function (msg, pct) {
      if (lbl) lbl.textContent = msg;
      if (bar) bar.style.width = clamp(pct, 0, 100) + '%';
    });

    if (!res) return;
    var st = res.dbStats;
    var bp = res.blueprint;
    var sgd = bp.prototypeSgd16DCoinBalanced;

    if (mirrorBar && st) {
      mirrorBar.innerHTML =
        '<span>Limpos: <strong style="color:#fff;">' + st.cleanTotalCount + '</strong> (' + st.cleanGainsCount + 'G / ' + st.cleanStopsCount + 'S · <strong style="color:#00ff88;">' + st.winRateCleanPct + '%</strong>)</span>' +
        '<span>Armazenados IA: <strong style="color:#00ff88;">' + st.storedForAiCount + '</strong></span>' +
        '<span>Mega ≥15%: <strong style="color:#22c55e;">' + st.megaWaves15Count + '</strong></span>' +
        '<span>Banidos: <strong style="color:#f97316;">' + st.bannedIdsCount + '</strong></span>';
    }

    document.getElementById('eq-th-k-cnt').textContent = res.allMatchedTop.length + ' ➔ ' + res.distinctTop.length + ' únicas';
    document.getElementById('eq-th-k-lift').textContent = sgd
      ? (sgd.baseWinRatePct + '% ➔ ' + sgd.superEngineFilteredWinRatePct + '% (+' + sgd.winRateLiftPct + '%)')
      : ('MFE Med +' + bp.mfePercentilesSpotPct.medianP50 + '%');
    document.getElementById('eq-th-k-stop').textContent = bp.calibratedSuperEngineParams.antiViolinStopAtr + ' ATR (-' + bp.calibratedSuperEngineParams.antiViolinStopSpotPct + '%)';

    var topDriver = bp.topGoldDriversVsStops[0];
    var topFalseVeto = bp.falseVetosPenalizingRealWinners[0];
    document.getElementById('eq-th-k-veto').textContent =
      (topDriver ? ('+' + topDriver.feature.slice(3, 13)) : '16D') +
      (topFalseVeto ? (' / ⚠' + topFalseVeto.feature.slice(3, 11)) : '');

    if (ta) ta.value = res.text;

    if (listEl) {
      if (!res.distinctTop.length) {
        if (warnBox) warnBox.style.display = 'flex';
        listEl.innerHTML = '<div style="padding:14px;text-align:center;color:#f97316;font-size:11.5px;">0 moedas com MFE Spot ≥ +' + runtime.minMfePct + '%. Lembre-se: MFE Spot é sem alavancagem (+10% Spot = +100% ROE em 10x). Reduza o MFE Spot p/ 2.5% ou 10%.</div>';
      } else {
        listEl.innerHTML = res.distinctTop.slice(0, 60).map(function (s, i) {
          var badgeCol = s.manualStatus === 'GOLD' ? '#00ff88' : (s.isManuallyCurated ? '#22c55e' : '#38bdf8');
          var waveNote = s.waveConfirmations > 1 ? (' · [Raiz de ' + s.waveConfirmations + ' velas da onda]') : '';
          var negRules = [];
          if (isValidVec16(s.vec16)) {
            for (var j = 0; j < 16; j++) {
              if (s.vec16[j] < 0) negRules.push(VEC16_NAMES[j].slice(3));
            }
          }
          var subLine = negRules.length
            ? ('Travas negativas superadas no t0: ' + negRules.slice(0, 4).join(' · '))
            : '16/16 dimensões positivas na vela raiz';

          return '<div class="eq-th-row">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">' +
              '<strong style="color:#fff;">#' + (i + 1) + ' ' + esc(s.symbol) + ' · ' + esc(s.side) + ' (' + esc(s.tf.toUpperCase()) + ')' +
                (s.isAlphaPerp ? ' · <span style="color:#f59e0b;">ALPHA</span>' : '') +
                '<span style="color:#8a8a95;font-weight:500;">' + esc(waveNote) + '</span>' +
              '</strong>' +
              '<strong style="color:' + badgeCol + ';">' + esc(s.displayBadge) + ' · MFE +' + s.mfePct + '% (MAE -' + s.maePct + '%)</strong>' +
            '</div>' +
            '<div style="color:#8a8a95;font-size:9.8px;">' + esc(subLine) + '</div>' +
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
      runtime.mode = 'AUTO_SYNC';
      triggerModalHarvestRun(true);
    }
  }

  function createTriggerButton(id, compactLabel) {
    var btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.className = 'eq-th-trigger-btn';
    btn.title = 'Coletar sinais TOP sincronizados com o Banco de Sinais 16D';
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

    if (isSignalsDb) {
      var oldHdr = document.getElementById('btn-th-signals-hdr');
      if (oldHdr) oldHdr.onclick = openHarvesterModal;
      else {
        var hdrRow = document.querySelector('body > header > div') || document.querySelector('header');
        if (hdrRow) {
          var targetCluster = hdrRow.lastElementChild && hdrRow.lastElementChild.tagName === 'DIV' ? hdrRow.lastElementChild : hdrRow;
          targetCluster.insertBefore(createTriggerButton('btn-th-signals-hdr', 'Coletar TOP p/ Super Motor'), targetCluster.firstChild);
        }
      }
      var oldFab = document.getElementById('btn-th-signals-fab');
      if (oldFab) oldFab.onclick = openHarvesterModal;
      else {
        var fab = document.createElement('button');
        fab.id = 'btn-th-signals-fab';
        fab.type = 'button';
        fab.className = 'eq-th-fab';
        fab.innerHTML = '<span>🏆</span><span>Coletar TOPs p/ IA</span>';
        fab.onclick = openHarvesterModal;
        document.body.appendChild(fab);
      }
    }

    var vaultBtn = document.getElementById('btn-open-vault');
    if (vaultBtn && vaultBtn.parentElement && !document.getElementById('btn-th-bt-hdr')) {
      vaultBtn.insertAdjacentElement('afterend', createTriggerButton('btn-th-bt-hdr', 'Coletar TOPs'));
    }

    var modalOrderBtn = document.getElementById('btn-modal-send-order');
    if (modalOrderBtn && modalOrderBtn.parentElement && !document.getElementById('btn-th-bt-modal')) {
      modalOrderBtn.insertAdjacentElement('beforebegin', createTriggerButton('btn-th-bt-modal', 'Coletar TOPs'));
    }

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
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    VERSION: VERSION,
    VEC16_NAMES: VEC16_NAMES,
    openHarvesterModal: openHarvesterModal,
    runHarvestPipeline: runHarvestPipeline,
    mountButtonsAcrossPages: mountButtonsAcrossPages
  };
});
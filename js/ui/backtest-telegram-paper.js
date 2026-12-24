/**
 * ENCRYPTOS QUANT v5 — PAPER BOT & BOT TELEGRAM 24/7 (ESCADA 0-4) + MODAL FORENSE DE ENTRADAS REAIS
 * Arquivo Oficial: js/ui/backtest-telegram-paper.js (v2.6.3)
 * Carregado em:    index.html (#view-risk)
 * Padrão IIFE Zero-Build • 100% Safari iOS Safe (Zero alert/confirm/prompt) • Stealth Carbono 5 Níveis
 *
 * O que entrega na v2.5.0:
 *  1. Painel unificado Escada 0–4 com as 3 abas (#eq-tgp-tab-cloud, #eq-tgp-tab-paper, #eq-tgp-tab-closed)
 *     sincronizando Nuvem 24/7 (Firebase telegram_cloud_state) + Simulador Local (Paper Bot) + Últimos Fechados.
 *  2. Ao tocar em QUALQUER moeda entrada (Nuvem 24/7, Simulador Local ou Últimos Fechados), abre a Tela Completa
 *     de Análise Forense & Treino ML 16D com 4 abas:
 *     - 🎯 Sua Entrada (Autópsia da vela exata da entrada real + por que deu Gain/Stop + Treinar A+ / Veto Trap / Ruído)
 *     - 🕵️ Por Que Não Entrou? (Vela Atual Ao Vivo [AGORA] + Ondas sem entrada & Traps evitadas c/ filtros Todos/Ondas/Traps)
 *     - 📊 Sinais Executados (Trades da Engine Campeã nas 240 velas pós-0,15% de custos)
 *     - 🧹 Faxina & Cérebro ML (Curadoria sincronizada c/ ml_curation_vault, neural_pattern_vault, localStorage & Supabase)
 */
(function (root) {
  'use strict';

  if (root.EncryptosBacktestTelegramPaper && root.EncryptosBacktestTelegramPaper.VERSION === '2.6.3') {
    return;
  }

  var VERSION = '2.6.3';
  var ROUNDTRIP_COST = 0.0015;
  var DEFAULT_FB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  var DEFAULT_SB_URL = 'https://aenhisptimkzdhgbxdeg.supabase.co';

  var KEYS = {
    CLOUD_CFG: 'eq_cloud_sync_cfg_v1',
    CLOUD_LATEST: 'eq_cloud_standardized_latest_v1',
    SB_CFG: 'eq_supabase_direct_cfg_v1',
    CURATION: 'eq5_ml_curation_vault_v2',
    FORENSIC: 'eq_forensic_ml_bank_v1',
    BRAIN_CANDIDATE: 'eq_ml_candidate_radar_v1',
    PAPER_LIVE: 'eq5_paperbot_live_positions_v1',
    PAPER_LEG: 'eq5_risk_paperbot_state_v1',
  };

  var FEATURE_NAMES_16 = [
    'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
    'CVD_Agressor_4v', 'Forca_vs_BTC', 'Sweep_Limpeza', 'Saida_Caixa_Decisao',
    'Fechamento_AntiTrap', 'Proximidade_Base_ATR', 'Aceleracao_EXP_USD', 'RSI_Saudavel',
    'Regime_BTC_Seguro', 'Corredor_Livre_ATR', 'Expansao_Volume', 'Alinhamento_EMAs'
  ];

  var STYLE_ID = 'eq-tgp-forensic-style-v24';
  var WIDGET_ID = 'eq-tgp-widget-root';
  var MODAL_ID = 'eq-tgp-forensic-modal';
  var CONFIRM_ID = 'eq-tgp-confirm-modal';

  var klineCache = new Map();

  var STATE = {
    activeTab: 'paper', // 'cloud' | 'paper' | 'closed' — abre mostrando as posições locais do Radar/Terminal
    closedPage: 0,
    historyFilter: 'all',
    collapsed: false,
    syncing: false,
    cloudConfig: { paused: false, entryTf: '15m', minPhase: 'F3', leverage: 10 },
    cloudState: { watching: {}, history: [] },
    cloudStateSync: { available: false, syncedAt: 0 },
    cloudRadar: null,
    heartbeat: null,
    latestBatch: null,
    curation: lsGet(KEYS.CURATION, {
      schema: 'encryptos.curation.v2',
      updatedAt: 0,
      policyMode: 'STRICT_AUTO',
      minCleanMfePct: 2.5,
      approvedById: {},
      deletedIds: {}
    }),
    modal: {
      open: false,
      loading: false,
      tab: 'entry', // 'entry' | 'missed' | 'executed' | 'ml'
      missedFilter: 'ALL', // 'ALL' | 'WAVES' | 'TRAPS'
      symbol: '',
      tf: '15m',
      leverage: 10,
      tradeRec: null,
      analysis: null
    },
    confirmFn: null
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS SAFE) & CONEXÕES FIREBASE / SUPABASE
   * ========================================================================= */
  function lsGet(k, fb) {
    try {
      var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null;
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function lsSet(k, v) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(k, JSON.stringify(v));
        return true;
      }
    } catch (_) {}
    return false;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function normSym(raw) {
    var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return '';
    return /(USDT|USDC|BUSD|FDUSD)$/.test(s) ? s : (s + 'USDT');
  }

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

  function fmtSigned(v, dec, suf) {
    var n = Number(v);
    if (!Number.isFinite(n)) return '--';
    var d = dec === undefined ? 1 : dec;
    return (n >= 0 ? '+' : '') + n.toFixed(d) + (suf || '');
  }

  function fmtDt(tsSec) {
    var n = Number(tsSec);
    if (!Number.isFinite(n) || n <= 0) return '--';
    var ms = n > 1e11 ? n : n * 1000;
    return new Date(ms).toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
  }

  function isVec16(v) {
    return Array.isArray(v) && v.length === 16 && v.every(function (x) { return Number.isFinite(Number(x)); });
  }

  // Manual ML curation is only valid when the sample is a reconstructable trade.
  // Forensic observations with no real entry price must not be coerced to $1.
  function isValidCuratedSamplePayload(sample) {
    if (!sample || typeof sample !== 'object') return false;
    var price = Number(sample.price);
    var timeSec = Number(sample.timeSec);
    var mfe = Number(sample.mfePct);
    var mae = Number(sample.maePct);
    var net = Number(sample.netPct);
    var tf = String(sample.tf || '15m').toLowerCase();
    return Boolean(
      String(sample.id || '').trim() &&
      String(sample.symbol || '').trim() &&
      ['1m', '5m', '15m', '30m', '1h', '4h', '1d'].indexOf(tf) !== -1 &&
      Number.isFinite(price) && price > 0 &&
      Number.isFinite(timeSec) && timeSec > 0 &&
      Number.isFinite(mfe) && mfe >= 0 &&
      Number.isFinite(mae) && mae >= 0 &&
      Number.isFinite(net) &&
      isVec16(sample.vec16)
    );
  }

  function toast(msg, tone) {
    if (root && typeof root.showToast === 'function') {
      try {
        root.showToast(msg, tone === 'err' ? 'error' : (tone === 'warn' ? 'warning' : 'success'));
        return;
      } catch (_) {}
    }
    if (typeof document === 'undefined' || !document.body) return;
    var el = document.getElementById('eq-tgp-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-tgp-toast';
      el.style.cssText = 'position:fixed;top:62px;right:12px;z-index:100000;padding:10px 14px;border-radius:12px;background:#0c0c0e;border:1px solid #32323b;font:700 11px "JetBrains Mono",monospace;box-shadow:0 14px 32px rgba(0,0,0,.85);max-width:90vw;pointer-events:none;transition:opacity .2s;';
      document.body.appendChild(el);
    }
    var col = tone === 'err' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.style.color = col;
    el.style.borderColor = col;
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el.__tm);
    el.__tm = setTimeout(function () { el.style.opacity = '0'; }, 3300);
  }

  function getConn() {
    var fb = (root.EncryptosCloudSync && root.EncryptosCloudSync.getConfig && root.EncryptosCloudSync.getConfig()) || lsGet(KEYS.CLOUD_CFG, {}) || {};
    var sb = lsGet(KEYS.SB_CFG, {}) || {};
    var fbUrl = String(fb.dbUrl || fb.url || DEFAULT_FB_URL).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|firebasedatabase\.app)$/i.test(fbUrl)) fbUrl = DEFAULT_FB_URL;
    var sbUrl = String(sb.url || DEFAULT_SB_URL).trim().replace(/\/+$/, '').replace(/\/rest\/v1.*$/i, '') || DEFAULT_SB_URL;
    var sbKey = String(sb.key || '').trim().replace(/^["']+|["']+$/g, '');
    return { fbUrl: fbUrl, fbSec: String(fb.authSecret || fb.secret || '').trim(), sbUrl: sbUrl, sbKey: sbKey };
  }

  var paperLedgerClient = null;
  var paperLedgerClientKey = '';
  var paperLedgerLastReconcileAt = 0;

  function getPaperLedger() {
    const api = root.EncryptosPaperAccountLedger;
    if (!api || typeof api.createFirebaseLedger !== 'function') return null;
    const conn = getConn();
    const key = conn.fbUrl + '|' + conn.fbSec;
    if (!paperLedgerClient || paperLedgerClientKey !== key) {
      paperLedgerClient = api.createFirebaseLedger({
        dbUrl: conn.fbUrl,
        authSecret: conn.fbSec,
        fetchImpl: root.fetch ? root.fetch.bind(root) : fetch.bind(globalThis),
        reservationTtlMs: 90000,
        maxAttempts: 10
      });
      paperLedgerClientKey = key;
    }
    return paperLedgerClient;
  }

  function getCloudLedgerRows() {
    const watching = STATE.cloudState && STATE.cloudState.watching || {};
    return Object.entries(watching).map(function (pair) {
      const symbol = String(pair[0] || '').toUpperCase();
      const position = pair[1] || {};
      const openedAt = Number(position.openedAt);
      const openedSec = Number(position.openedSec) || (Number.isFinite(openedAt) && openedAt > 0 ? Math.floor(openedAt / 1000) : 0);
      const api = root.EncryptosPaperAccountLedger;
      const legacyKey = String(position.signalId || [symbol, position.side, position.entry, position.stop].join(':'));
      const fallbackId = openedSec > 0
        ? ('TG_' + symbol + '_' + openedSec)
        : ('TG_LEGACY_' + (api && api.stableHash ? api.stableHash(legacyKey) : legacyKey.replace(/[^A-Z0-9]/gi, '').slice(0, 48)));
      const id = String(position.id || fallbackId);
      return Object.assign({}, position, { id: id, symbol: symbol, source: 'PAPER_CLOUD' });
    });
  }

  function getRawLegacyBrowserBooks() {
    var openRows = [];
    var closedRows = [];
    var seenOpen = new Set();
    var seenClosed = new Set();
    function addBook(raw, source) {
      if (!raw || typeof raw !== 'object') return;
      const hash = root.EncryptosPaperAccountLedger && root.EncryptosPaperAccountLedger.stableHash;
      (Array.isArray(raw.openPositions) ? raw.openPositions : []).forEach(function (position) {
        if (!position || typeof position !== 'object') return;
        var row = Object.assign({}, position, { source: source });
        var symbol = String(row.symbol || row.asset || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!symbol) return;
        var openedAt = Number(row.openedAt || row.openedSec || row.ts || 0);
        var openedSec = openedAt > 1000000000000 ? Math.floor(openedAt / 1000) : Math.floor(openedAt);
        var legacyKey = [source, symbol, row.side || 'LONG', row.entry || row.entryPrice || '', row.stop || row.activeStop || '', openedSec].join(':');
        var id = String(row.id || row.uid || (source + '_LEGACY_' + (hash ? hash(legacyKey) : legacyKey.replace(/[^A-Z0-9]/gi, '').slice(0, 48))));
        if (seenOpen.has(id)) return;
        row.id = id;
        seenOpen.add(id);
        openRows.push(row);
      });
      (Array.isArray(raw.journal) ? raw.journal : []).forEach(function (record) {
        if (!record || typeof record !== 'object') return;
        var row = Object.assign({}, record, { source: source });
        var symbol = String(row.symbol || row.asset || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!symbol) return;
        var closedAt = Number(row.closedAt || row.closedAtMs || row.closedSec || 0);
        var legacyKey = [source, symbol, row.side || 'LONG', row.entry || '', row.exit || row.exitPrice || '', closedAt, row.reason || ''].join(':');
        var id = String(row.id || row.uid || (source + '_LEGACY_CLOSED_' + (hash ? hash(legacyKey) : legacyKey.replace(/[^A-Z0-9]/gi, '').slice(0, 48))));
        if (seenClosed.has(id)) return;
        row.id = id;
        seenClosed.add(id);
        closedRows.push(row);
      });
    }
    try {
      var radar = root.EncryptosPaperTelegram && root.EncryptosPaperTelegram.getState
        ? root.EncryptosPaperTelegram.getState() : null;
      addBook(radar, 'PAPER_RADAR');
    } catch (_) {}
    try {
      addBook(root.__EQ_TERMINAL_STATE__ || root.state || null, 'PAPER_TERMINAL');
    } catch (_) {}
    addBook(lsGet(KEYS.PAPER_LIVE, null), 'PAPER_RADAR');
    addBook(lsGet(KEYS.PAPER_LEG, null), 'PAPER_TERMINAL');
    return { openRows: openRows, closedRows: closedRows };
  }

  async function reconcilePaperLedger(force) {
    const ledger = getPaperLedger();
    if (!ledger) throw new Error('Ledger Paper indisponível no navegador.');
    if (!force && Date.now() - paperLedgerLastReconcileAt < 30000) return null;

    const localDatabaseKey = typeof ledger.getDatabaseKey === 'function' ? ledger.getDatabaseKey() : null;
    const workerDatabaseKey = String(STATE.cloudState && STATE.cloudState.paperLedgerDatabaseKey || '');
    if (workerDatabaseKey && localDatabaseKey && workerDatabaseKey !== localDatabaseKey) {
      STATE.paperLedgerHealth = {
        mode: 'CONFIG_MISMATCH',
        localDatabaseKey,
        workerDatabaseKey,
        checkedAt: Date.now()
      };
      throw new Error('DIVERGÊNCIA REAL: Cloud Worker e navegador usam Firebase/path diferentes. Não vou reconciliar nem abrir como conta única.');
    }
    if (!workerDatabaseKey) {
      STATE.paperLedgerHealth = {
        mode: 'CONFIG_UNVERIFIED',
        localDatabaseKey,
        checkedAt: Date.now(),
        message: 'O Worker ainda não publicou a identidade do ledger; banco comum ainda não foi comprovado.'
      };
    }

    // Each legacy executor is imported exactly once. From this point onward its local
    // state is a rebuildable execution cache, never a second account book.
    const initialLedgerState = await ledger.read();
    const needsAccountSeed = !initialLedgerState.account || !(Number(initialLedgerState.account.equityUsd) > 0);
    const legacyAccount = needsAccountSeed && typeof root.getUnifiedPaperAccountSnapshot === 'function'
      ? (root.getUnifiedPaperAccountSnapshot() || {}) : null;

    // Commit the one-time source migrations before seeding equity. This makes
    // Cloud partial PnL and a canonical close not yet mirrored to legacy history
    // visible when the initial account balance is calculated.
    const migrated = initialLedgerState.migrations?.browser_v1?.completedAt &&
      initialLedgerState.migrations?.cloud_v1?.completedAt;
    if (!migrated) {
      if (!STATE.cloudStateSync?.available) throw new Error('Migração pendente: estado Cloud indisponível.');
      const browserLegacy = getRawLegacyBrowserBooks();
      const cloudLegacyRows = getCloudLedgerRows();
      await ledger.bootstrapLegacyBook('browser_v1', browserLegacy.openRows, browserLegacy.closedRows, 'BROWSER_FIRST_BOOT');
      await ledger.bootstrapLegacyBook('cloud_v1', cloudLegacyRows,
        (Array.isArray(STATE.cloudState && STATE.cloudState.history) ? STATE.cloudState.history : [])
          .map(function (row) { return Object.assign({}, row, { source: 'PAPER_CLOUD' }); }),
        'CLOUD_FIRST_BOOT');

    }
    const existingLedgerState = migrated ? initialLedgerState : await ledger.read();
    if (!existingLedgerState.account || !(Number(existingLedgerState.account.equityUsd) > 0)) {
      const legacyEquity = Number(legacyAccount && legacyAccount.equity);
      if (!Number.isFinite(legacyEquity) || legacyEquity <= 0) {
        throw new Error('Saldo legado Paper não pôde ser confirmado; conta canônica não foi inicializada.');
      }

      // Legacy Cloud aggregated realized PnL only on final close. Add active
      // Cloud partials and ledger-only closes only when the old aggregate cannot
      // already include them. The account seed is one-time and never repeated.
      const cloudHistoryIds = new Set(
        (Array.isArray(STATE.cloudState && STATE.cloudState.history) ? STATE.cloudState.history : [])
          .map(function (row) { return String(row && (row.id || row.uid) || ''); }).filter(Boolean)
      );
      const todayKey = new Date().toISOString().slice(0, 10);
      let pendingCloudRealizedUsd = 0;
      let pendingCloudDailyUsd = 0;
      Object.values(existingLedgerState.positions || {}).forEach(function (position) {
        if (String(position && position.source || '').toUpperCase() !== 'PAPER_CLOUD') return;
        const status = String(position.status || '').toUpperCase();
        if (status === 'OPEN' || status === 'CLOSING') {
          pendingCloudRealizedUsd += Number(position.realizedNetUsd) || 0;
          const snapshot = position.snapshot || {};
          (Array.isArray(snapshot.partials) ? snapshot.partials : []).forEach(function (partial) {
            const at = Number(partial && partial.at) || 0;
            const net = Number(partial && (partial.netUsd ?? partial.realizedUsd));
            if (at > 0 && new Date(at).toISOString().slice(0, 10) === todayKey && Number.isFinite(net)) {
              pendingCloudDailyUsd += net;
            }
          });
        } else if (status === 'CLOSED' && !cloudHistoryIds.has(String(position.id))) {
          const closeRecord = position.closeRecord && typeof position.closeRecord === 'object'
            ? position.closeRecord : {};
          const history = closeRecord.history && typeof closeRecord.history === 'object'
            ? closeRecord.history : closeRecord;
          const net = Number(history.netUsd ?? history.realizedNetUsd ?? history.pnlUsd);
          if (Number.isFinite(net)) {
            pendingCloudRealizedUsd += net;
            const closedAt = Number(position.closedAt || history.closedAt || history.closedSec) || 0;
            const closedAtMs = closedAt > 1000000000000 ? closedAt : closedAt * 1000;
            if (closedAtMs > 0 && new Date(closedAtMs).toISOString().slice(0, 10) === todayKey) {
              pendingCloudDailyUsd += net;
            }
          }
        }
      });

      const legacyDaily = legacyAccount.localDay || {};
      await ledger.initializeAccount({
        equityUsd: Number((legacyEquity + pendingCloudRealizedUsd).toFixed(8)),
        source: 'LEGACY_ACCOUNT_MIGRATION',
        daily: {
          tradesOpened: legacyAccount.tradesToday ?? legacyDaily.count ?? 0,
          netUsd: Number((Number(legacyAccount.dailyPnl ?? legacyDaily.netUsd ?? 0) + pendingCloudDailyUsd).toFixed(8)),
          consecutiveLosses: legacyAccount.consecutiveLosses ?? 0,
          pauseUntilTs: legacyAccount.pauseUntilTs ?? legacyDaily.pauseUntilTs ?? 0
        }
      });
    }

    const canonicalState = needsAccountSeed ? await ledger.read() : existingLedgerState;
    STATE.canonicalPaperState = canonicalState;
    const canonicalRows = Object.values(canonicalState.positions || {});
    const terminalRows = canonicalRows.filter(function (position) {
      return String(position && position.source || '').toUpperCase() === 'PAPER_TERMINAL';
    });

    const radar = root.EncryptosPaperTelegram;
    if (radar && typeof radar.restoreCanonicalPositions === 'function') {
      await radar.restoreCanonicalPositions();
    }
    if (typeof root.restoreTerminalPaperPositionsFromLedger === 'function') {
      root.restoreTerminalPaperPositionsFromLedger(terminalRows);
    }

    function readExecutorCache(raw, source) {
      const rows = raw && Array.isArray(raw.openPositions) ? raw.openPositions : [];
      return rows.filter(function (position) {
        return position && typeof position === 'object' &&
          !['CLOSED', 'CLOSING_PENDING'].includes(String(position.status || '').toUpperCase());
      }).map(function (position) {
        return Object.assign({}, position, { source: source });
      });
    }
    const radarCache = radar && typeof radar.getState === 'function' ? radar.getState() : null;
    const terminalCache = root.__EQ_TERMINAL_STATE__ || null;
    const browserRows = readExecutorCache(radarCache, 'PAPER_RADAR')
      .concat(readExecutorCache(terminalCache, 'PAPER_TERMINAL'));
    // Cloud's tick manager is server-side, so it has no browser cache to compare.
    // Its rows are taken from the canonical book after the Worker rebuilds them.
    // Browser can observe only its real Radar/Terminal caches. The Cloud Worker
    // rebuilds its ephemeral manager from the canonical book and no longer
    // writes a competing self-comparison into state.reconciliation.
    const report = await ledger.reconcile({ browser: browserRows });
    await ledger.saveReconciliation(report);
    paperLedgerLastReconcileAt = Date.now();
    STATE.paperLedgerHealth = report;
    STATE.canonicalPaperState = await ledger.read();
    return report;
  }

  // Every dashboard read/write is bounded so one stalled Firebase request cannot freeze
  // the entire Cloud + Paper panel or leave STATE.syncing locked forever.
  var CLOUD_SYNC_REQUEST_TIMEOUT_MS = 12000;

  async function fbReq(pathName, method, bodyObj) {
    if (typeof fetch !== 'function') return null;
    var c = getConn();
    var authQ = c.fbSec ? ('?auth=' + encodeURIComponent(c.fbSec)) : '';
    var m = method || 'GET';
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeoutId = null;
    try {
      var opts = { method: m, cache: 'no-store', headers: { Accept: 'application/json' } };
      if (controller) opts.signal = controller.signal;
      if (bodyObj !== undefined && m !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(bodyObj);
      }
      var request = (async function () {
        var r = await fetch(c.fbUrl + '/encryptos_v5/' + String(pathName || '').replace(/^\/+/, '') + '.json' + authQ, opts);
        return r.ok ? await r.json() : null;
      })();
      var timeout = new Promise(function (_, reject) {
        timeoutId = setTimeout(function () {
          if (controller) {
            try { controller.abort(); } catch (_) {}
          }
          reject(new Error('Firebase request timeout after ' + CLOUD_SYNC_REQUEST_TIMEOUT_MS + 'ms'));
        }, CLOUD_SYNC_REQUEST_TIMEOUT_MS);
      });
      return await Promise.race([request, timeout]);
    } catch (_) {
      return null;
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
  }
  function sbHeaders(key, extra) {
    var h = Object.assign({ apikey: key }, extra || {});
    if (key && key.indexOf('eyJ') === 0) h.Authorization = 'Bearer ' + key;
    return h;
  }

  async function sbUpsertSamples(rows) {
    var c = getConn();
    if (!c.sbUrl || !c.sbKey || !Array.isArray(rows) || !rows.length || typeof fetch !== 'function') return false;
    try {
      var r = await fetch(c.sbUrl + '/rest/v1/ml_samples', {
        method: 'POST',
        headers: sbHeaders(c.sbKey, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(rows)
      });
      return r.ok;
    } catch (_) {
      return false;
    }
  }

  async function sbDeleteSampleIds(ids) {
    var c = getConn();
    if (!c.sbUrl || !c.sbKey || !Array.isArray(ids) || !ids.length || typeof fetch !== 'function') return false;
    try {
      var q = ids.slice(0, 60).map(function (x) { return '"' + String(x).replace(/"/g, '') + '"'; }).join(',');
      var r = await fetch(c.sbUrl + '/rest/v1/ml_samples?id=in.(' + encodeURIComponent(q) + ')', {
        method: 'DELETE',
        headers: sbHeaders(c.sbKey, { Accept: 'application/json' })
      });
      return r.ok;
    } catch (_) {
      return false;
    }
  }

  /* =========================================================================
   * 2. LEITURA UNIFICADA: NUVEM 24/7 + SIMULADOR LOCAL + ÚLTIMOS FECHADOS
   * ========================================================================= */
  function getEassetsCoinSnapshot(sym) {
    var clean = normSym(sym);
    var batch = STATE.latestBatch || root.__ENCRYPTOS_CLOUD_LATEST__ || lsGet(KEYS.CLOUD_LATEST, null) || {};
    var coins = (batch && (batch.coins || batch.data)) || {};
    if (coins[clean] && typeof coins[clean] === 'object') return coins[clean];

    if (root.EncryptosSuperEnsemble && typeof root.EncryptosSuperEnsemble.collectUnified500Map === 'function') {
      try {
        var map500 = root.EncryptosSuperEnsemble.collectUnified500Map(batch);
        if (map500 && map500[clean]) return map500[clean];
      } catch (_) {}
    }

    var mat = batch && batch.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows && mat.rows[clean]) {
      var row = mat.rows[clean], idx = {};
      mat.cols.forEach(function (col, i) { idx[col] = i; });
      var g = function (col, fb) { var p = idx[col]; return (p !== undefined && Number.isFinite(Number(row[p]))) ? Number(row[p]) : fb; };
      return {
        price: g('p', 0),
        'oi_trend:5m': g('oiTr5', 0),
        'oi_trend:4h': g('oiTr4h', 0),
        'lsr:5m': g('lsr5', 1.35),
        'lsr_trend:5m': g('lsrTr5', 0),
        'trades_second:1m': g('tps1', 0),
        'trades_second:5m': g('tps5', 0),
        'trades_second:30m': g('tps30', 0),
        __tpsRatio: g('tpsR', 1),
        'trades_level:1m': g('tl1', 0),
        'exp:5m': g('e5', 0),
        'exp_btc:5m': g('eb5', 0),
        'exp_btc:1h': g('eb1h', 0),
        'rsi:5m': g('rsi5', 50),
        'range_level:5m': g('rng5', 0),
        'range_level:15m': g('rng15', 0),
        'range_level:1h': g('rng1h', 0),
        'range_level:4h': g('rng4h', 0)
      };
    }
    return null;
  }

  function computeLadderStep(rec) {
    if (Number.isFinite(Number(rec.ladderStep))) return clamp(Math.round(Number(rec.ladderStep)), 0, 4);
    if (rec.vacWarned) return 4;
    if (rec.partialTaken && Number(rec.mfePct || 0) >= 6) return 3;
    if (rec.partialTaken) return 2;
    if (rec.beLocked) return 1;
    return 0;
  }

  function getCanonicalPaperState() {
    const ledger = getPaperLedger();
    const state = ledger && typeof ledger.getCachedState === 'function' ? ledger.getCachedState() : null;
    if (!state || !(Number(state.account?.equityUsd) > 0) ||
        !state.migrations?.browser_v1 || !state.migrations?.cloud_v1) return null;
    return state;
  }

  function getCloudOpenTrades() {
    var wMap = (STATE.cloudState && STATE.cloudState.watching) || {};
    var canonical = getCanonicalPaperState();
    if (canonical) {
      wMap = {};
      Object.values(canonical.positions || {}).forEach(function (position) {
        if (String(position.source || '').toUpperCase() !== 'PAPER_CLOUD' ||
            !['OPEN', 'CLOSING'].includes(String(position.status || '').toUpperCase())) return;
        if (!position.snapshot || typeof position.snapshot !== 'object') return;
        wMap[position.symbol] = Object.assign({}, position.snapshot, {
          id: position.id, symbol: position.symbol, source: 'PAPER_CLOUD'
        });
      });
    }
    var out = [];
    Object.keys(wMap).forEach(function (k) {
      var w = wMap[k];
      if (!w || typeof w !== 'object') return;
      var sym = normSym(w.symbol || k);
      if (!sym) return;
      var snap = getEassetsCoinSnapshot(sym);
      var entry = num(w.entry, 0);
      var curPx = num(w.lastPrice, 0) || num(snap && snap.price, entry);
      var lev = Math.max(1, num(w.leverage, STATE.cloudConfig.leverage || 10));
      var side = String(w.side || 'LONG').toUpperCase();
      var rawPct = entry > 0 && curPx > 0
        ? (side === 'SHORT' ? (((entry - curPx) / entry) * 100) : (((curPx - entry) / entry) * 100))
        : 0;
      var liveRoe = Number.isFinite(Number(w.lastRoePct))
        ? Number(w.lastRoePct)
        : Number(((rawPct - ROUNDTRIP_COST * 100) * lev).toFixed(1));
      var openedSec = num(w.openedSec, 0) || Math.floor(num(w.openedAt, Date.now()) / 1000);
      out.push({
        uid: String(w.id || ('TG_OPEN_' + sym + '_' + openedSec)),
        origin: 'CLOUD_OPEN',
        simulation: w.surfPresetVersion === 2 ? {
          qty: w.sizingSnapshot?.plannedQty, remaining: w.remWeight,
          margin: w.sizingSnapshot?.plannedMarginUsd, partials: w.partials || []
        } : null,
        liq2: num(w.liq2, 0), initialStop: num(w.initialStop, 0),
        originBadge: '☁️ Nuvem 24/7 (Aberta)',
        telegramEntryStatus: String(w.telegramEntryStatus || 'untracked'),
        symbol: sym,
        side: side,
        tf: String(w.tf || STATE.cloudConfig.entryTf || '15m').toLowerCase(),
        subBotId: String(w.subBotId || w.botId || 'G1'),
        setupTag: String(w.setupTag || w.strategyName || 'Engine MTF Nuvem'),
        leverage: lev,
        entry: entry,
        exit: curPx,
        stop: num(w.stop, 0),
        liq1: num(w.liq1 || w.partialPrice, 0),
        target: num(w.target, 0),
        mfePct: Number(Math.max(num(w.mfePct, 0), rawPct).toFixed(2)),
        maePct: Number(Math.max(num(w.maePct, 0), rawPct < 0 ? Math.abs(rawPct) : 0).toFixed(2)),
        roePct: Number(liveRoe.toFixed(1)),
        netPct: Number((liveRoe / lev).toFixed(2)),
        ladderStep: computeLadderStep(w),
        beLocked: Boolean(w.beLocked),
        partialTaken: Boolean(w.partialTaken),
        openedSec: openedSec,
        closedSec: 0,
        reason: w.vacWarned ? '🕳️ VÁCUO TOPO (STOP APERTADO)' : (w.partialTaken ? '🟢 PARCIAL FEITA · SURF LIVRE' : (w.beLocked ? '🛡️ TRAVADO NO 0x0' : '🌊 MONITORANDO ESCADA')),
        vec16: isVec16(w.vec16) ? w.vec16 : null,
        vec8: Array.isArray(w.vec8) ? w.vec8 : null,
        isOpen: true
      });
    });
    return out.sort(function (a, b) { return b.openedSec - a.openedSec; });
  }

  function getLocalOpenTrades() {
    var out = [], seen = {};
    var sources = [];
    var canonical = getCanonicalPaperState();
    if (canonical) {
      Object.values(canonical.positions || {}).forEach(function (position) {
        var source = String(position.source || '').toUpperCase();
        if (!['PAPER_RADAR', 'PAPER_TERMINAL'].includes(source) ||
            !['OPEN', 'CLOSING'].includes(String(position.status || '').toUpperCase()) ||
            !position.snapshot || typeof position.snapshot !== 'object') return;
        sources.push({
          record: Object.assign({}, position.snapshot, {
            id: position.id, symbol: position.symbol, side: position.side, source: position.source
          }),
          ledger: source === 'PAPER_RADAR' ? 'paper-telegram' : 'terminal-paper'
        });
      });
    } else {
      var pLive = lsGet(KEYS.PAPER_LIVE, null), pLeg = lsGet(KEYS.PAPER_LEG, null);
      var terminalState = root.__EQ_TERMINAL_STATE__ || root.state || null;
      if (root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.getState === 'function') {
        try {
          var runtime = root.EncryptosPaperTelegram.getState();
          if (runtime && Array.isArray(runtime.openPositions)) runtime.openPositions.forEach(function (p) { sources.push({ record: p, ledger: 'paper-telegram' }); });
        } catch (_) {}
      }
      if (pLive && Array.isArray(pLive.openPositions)) pLive.openPositions.forEach(function (p) { sources.push({ record: p, ledger: 'paper-telegram' }); });
      if (terminalState && Array.isArray(terminalState.openPositions)) {
        terminalState.openPositions.forEach(function (p) { sources.push({ record: p, ledger: 'terminal-paper' }); });
      }
      var telegramKnownIds = {};
      if (pLive) {
        (Array.isArray(pLive.openPositions) ? pLive.openPositions : []).concat(Array.isArray(pLive.journal) ? pLive.journal : []).forEach(function (p) {
          if (p && p.id) telegramKnownIds[String(p.id)] = true;
        });
      }
      if (pLeg && Array.isArray(pLeg.openPositions)) pLeg.openPositions.forEach(function (p) {
        if (p && p.id && telegramKnownIds[String(p.id)]) return;
        sources.push({ record: p, ledger: 'terminal-paper' });
      });
    }

    sources.forEach(function (source) {
      var p = source.record;
      if (!p || typeof p !== 'object') return;
      var sym = normSym(p.symbol);
      if (!sym) return;
      var openedSec = num(p.openedSec, 0) || timestampSec(p.openedAt || p.ts, Math.floor(Date.now() / 1000));
      var uid = String(p.id || ((source.ledger === 'paper-telegram' ? 'PTG_' : 'TERM_') + sym + '_' + openedSec));
      if (seen[uid]) return;
      seen[uid] = 1;
      var snap = getEassetsCoinSnapshot(sym);
      var entry = num(p.entry != null ? p.entry : p.entryPrice, 0);
      var curPx = num(p.lastPrice || p.currentPrice, 0) || num(snap && snap.price, entry);
      var lev = Math.max(1, num(p.leverage, 10));
      var side = String(p.side || 'LONG').toUpperCase();
      var rawPct = entry > 0 && curPx > 0 ? (side === 'SHORT' ? ((entry - curPx) / entry * 100) : ((curPx - entry) / entry * 100)) : 0;
      var storedRoe = Number(p.roePct);
      var roe = Number.isFinite(storedRoe) ? storedRoe : Number(((rawPct - ROUNDTRIP_COST * 100) * lev).toFixed(1));
      var isTg = source.ledger === 'paper-telegram';
      out.push({
        uid: uid, rawLocalId: p.id || sym, ledger: source.ledger, origin: 'LOCAL_OPEN',
        originBadge: isTg ? '🛡️ Paper Local · TG' : '🧪 Paper Terminal · Local',
        telegramEntryStatus: isTg ? String(p.telegramEntryStatus || 'untracked') : 'not_applicable',
        symbol: sym, side: side, tf: String(p.tf || '15m').toLowerCase(),
        subBotId: String(p.subBotId || (isTg ? 'PTG' : 'LOC')),
        setupTag: String(p.strategyName || p.viaLabel || p.setupTag || 'Paper Bot Local'),
        leverage: lev, entry: entry, exit: curPx,
        stop: num(p.stop || p.activeStop || p.stopPrice, 0),
        liq1: num(p.liq1 || p.target1 || p.partialPrice, 0),
        target: num(p.target || p.target2 || p.surfTarget || p.targetPrice, 0),
        mfePct: Number(Math.max(num(p.mfePct || p.maxFavorablePct || p.maxWavePct, 0), rawPct).toFixed(2)),
        maePct: Number(Math.max(num(p.maePct || p.maxAdversePct, 0), rawPct < 0 ? Math.abs(rawPct) : 0).toFixed(2)),
        roePct: Number(roe.toFixed(1)), netPct: Number((roe / lev).toFixed(2)),
        ladderStep: computeLadderStep(p), beLocked: Boolean(p.beLocked || p.beMoved || p.hitLiq1),
        partialTaken: Boolean(p.partialTaken || p.liq1Hit || p.hitLiq1),
        openedSec: openedSec, closedSec: 0,
        reason: p.vacuumWarned || p.vacWarned ? '⚠️ VÁCUO / STOP APERTADO' : (p.beLocked || p.beMoved || p.hitLiq1 ? '🛡️ TRAVADO NO 0x0' : '🌊 POSIÇÃO LOCAL ATIVA'),
        vec16: isVec16(p.vec16) ? p.vec16 : null, vec8: Array.isArray(p.vec8) ? p.vec8 : null, isOpen: true
      });
    });
    return out.sort(function (a, b) { return b.openedSec - a.openedSec; });
  }

  function timestampSec(value, fallback) {
    if (value === null || value === undefined || value === '') return fallback || 0;
    var n = Number(value);
    if (Number.isFinite(n) && n > 0) return n > 100000000000 ? Math.floor(n / 1000) : Math.floor(n);
    var parsed = Date.parse(value);
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : (fallback || 0);
  }

  function getClosedTradesUnified() {
    var out = [], seen = {};
    var delMap = (STATE.curation && STATE.curation.deletedIds) || {};
    var localSources = [];
    var canonical = getCanonicalPaperState();

    if (canonical) {
      Object.values(canonical.positions || {}).forEach(function (position) {
        if (String(position.status || '').toUpperCase() !== 'CLOSED') return;
        var closeRecord = position.closeRecord && typeof position.closeRecord === 'object'
          ? position.closeRecord : {};
        var record = closeRecord.history && typeof closeRecord.history === 'object'
          ? closeRecord.history : closeRecord;
        var source = String(position.source || '').toUpperCase();
        var ledger = source === 'PAPER_CLOUD' ? 'paper-cloud'
          : (source === 'PAPER_RADAR' ? 'paper-telegram' : 'terminal-paper');
        localSources.push({
          ledger: ledger,
          record: Object.assign({}, position.snapshot || {}, record, {
            id: position.id,
            symbol: position.symbol,
            source: position.source,
            closedAt: position.closedAt || record.closedAt || record.closedSec
          })
        });
      });
    } else {
      var tgHist = Array.isArray(STATE.cloudState && STATE.cloudState.history) ? STATE.cloudState.history : [];
      tgHist.forEach(function (h) {
        if (h && typeof h === 'object') localSources.push({ record: h, ledger: 'paper-cloud' });
      });

      var pLive = lsGet(KEYS.PAPER_LIVE, null), pLeg = lsGet(KEYS.PAPER_LEG, null);
      var terminalState = root.__EQ_TERMINAL_STATE__ || root.state || null;
      var radarRuntime = null;
      if (root.EncryptosPaperTelegram && typeof root.EncryptosPaperTelegram.getState === 'function') {
        try { radarRuntime = root.EncryptosPaperTelegram.getState() || null; } catch (_) {}
      }
      if (Array.isArray(radarRuntime && radarRuntime.journal)) radarRuntime.journal.forEach(function (j) { localSources.push({ record: j, ledger: 'paper-telegram' }); });
      if (Array.isArray(pLive && pLive.journal)) pLive.journal.forEach(function (j) { localSources.push({ record: j, ledger: 'paper-telegram' }); });
      if (Array.isArray(terminalState && terminalState.journal)) terminalState.journal.forEach(function (j) { localSources.push({ record: j, ledger: 'terminal-paper' }); });
      if (Array.isArray(pLeg && pLeg.journal)) pLeg.journal.forEach(function (j) { localSources.push({ record: j, ledger: 'terminal-paper' }); });
    }

    localSources.forEach(function (source) {
      var j = source.record;
      if (!j || !j.symbol) return;
      var sym = normSym(j.symbol);
      var openedSec = timestampSec(j.openedSec || j.openedAt,
        timestampSec(j.closedAt || j.closedSec, Math.floor(Date.now() / 1000)) - 900);
      var uid = String(j.id || ((source.ledger === 'paper-telegram' ? 'PTG_' : (source.ledger === 'paper-cloud' ? 'TG_' : 'TERM_')) + sym + '_' + openedSec));
      if (seen[uid] || delMap[uid]) return;
      seen[uid] = 1;
      var lev = Math.max(1, num(j.leverage, 10));
      var roe = num(j.roePct != null ? j.roePct : j.pnlPct, 0);
      var isCloud = source.ledger === 'paper-cloud';
      var isTg = source.ledger === 'paper-telegram';
      out.push({
        uid: uid,
        ledger: source.ledger,
        origin: isCloud ? 'CLOUD_CLOSED' : 'LOCAL_CLOSED',
        originBadge: isCloud ? '☁️ Nuvem 24/7 · Telegram' : (isTg ? '🛡️ Paper Local · TG' : '🧪 Paper Terminal · Local'),
        telegramEntryStatus: (isCloud || isTg) ? String(j.telegramEntryStatus || 'untracked') : 'not_applicable',
        symbol: sym,
        side: String(j.side || 'LONG').toUpperCase(),
        tf: String(j.tf || (STATE.cloudConfig && STATE.cloudConfig.entryTf) || '15m').toLowerCase(),
        subBotId: String(j.subBotId || extractSubBotTag(j.strategyName || j.setupTag || j.viaLabel) || (isCloud ? 'G8' : (isTg ? 'PTG' : 'LOC'))),
        setupTag: String(j.setupTag || j.strategyName || j.viaLabel || (isCloud ? 'Engine MTF Nuvem' : 'Paper Trade Local')),
        leverage: lev,
        entry: num(j.entry || j.entryPrice, 0),
        exit: num(j.exit || j.exitPrice, 0),
        stop: num(j.stop || j.stopPrice || j.activeStop || j.finalStop, 0),
        liq1: num(j.liq1 || j.target1, 0),
        target: num(j.target || j.target2 || j.surfTarget || j.targetPrice, 0),
        mfePct: Number(num(j.mfePct != null ? j.mfePct : (j.maxFavorablePct != null ? j.maxFavorablePct : j.maxWavePct), Math.max(0, roe / lev)).toFixed(2)),
        maePct: Number(num(j.maePct != null ? j.maePct : j.maxAdversePct, roe < 0 ? Math.abs(roe / lev) : 0).toFixed(2)),
        roePct: Number(roe.toFixed(1)),
        netPct: Number(num(j.netPct, roe / lev).toFixed(2)),
        ladderStep: computeLadderStep(j),
        beLocked: Boolean(j.beLocked || j.beMoved || j.hitLiq1),
        partialTaken: Boolean(j.partialTaken || j.liq1Hit || j.hitLiq1),
        openedSec: openedSec,
        closedSec: timestampSec(j.closedSec || j.closedAt, 0),
        reason: String(j.reason || j.exitReason || (roe >= 0 ? 'ALVO / SURF' : 'STOP LOSS')),
        vec16: isVec16(j.vec16) ? j.vec16 : null,
        vec8: Array.isArray(j.vec8) ? j.vec8 : null,
        isOpen: false
      });
    });
    return out.sort(function (a, b) { return (b.closedSec || b.openedSec) - (a.closedSec || a.openedSec); });
  }

  function extractSubBotTag(txt) {
    var m = String(txt || '').match(/\b(G[1-8])\b/i);
    return m ? m[1].toUpperCase() : '';
  }

  /* =========================================================================
   * 3. MOTOR FORENSE DE CANDLES: AUTÓPSIA DA SUA ENTRADA + ONDAS SEM ENTRADA
   * ========================================================================= */
  async function fetchKlinesPerpFirst(sym, tf, limit) {
    if (typeof fetch !== 'function') return [];
    var clean = normSym(sym), lim = limit || 240;
    var key = clean + ':' + tf + ':' + lim;
    var hit = klineCache.get(key);
    if (hit && (Date.now() - hit.ts) < 35000) return hit.rows;

    var mapRows = function (arr, mult) {
      return arr.map(function (k) {
        var o = +k[1] * mult, h = +k[2] * mult, l = +k[3] * mult, c = +k[4] * mult;
        var v = (+k[5] || 0) / mult, qv = +k[7] || (v * c);
        return {
          time: Math.floor(+k[0] / 1000),
          open: o, high: h, low: l, close: c,
          volume: qv > 0 ? qv : v * c,
          trades: +k[8] || 0,
          takerBuyVol: +k[10] || (qv * (c >= o ? 0.54 : 0.46))
        };
      });
    };

    var urls = [
      { u: 'https://fapi.binance.com/fapi/v1/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + lim, m: 1 },
      { u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean + '&interval=' + tf + '&limit=' + lim, m: 1 }
    ];
    if (/^1000000[A-Z0-9]+USDT$/.test(clean)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(7) + '&interval=' + tf + '&limit=' + lim, m: 1000000 });
    } else if (/^1000[A-Z0-9]+USDT$/.test(clean)) {
      urls.push({ u: 'https://data-api.binance.vision/api/v3/klines?symbol=' + clean.slice(4) + '&interval=' + tf + '&limit=' + lim, m: 1000 });
    }

    for (var i = 0; i < urls.length; i++) {
      try {
        var r = await fetch(urls[i].u);
        if (!r.ok) continue;
        var arr = await r.json();
        if (Array.isArray(arr) && arr.length >= 40) {
          var parsed = mapRows(arr, urls[i].m);
          klineCache.set(key, { ts: Date.now(), rows: parsed });
          if (klineCache.size > 60) klineCache.delete(klineCache.keys().next().value);
          return parsed;
        }
      } catch (_) {}
    }
    return [];
  }

  function encodeFeatureToCanonicalVec16(f) {
    if (!f) return null;
    if (root.EncryptosFeature16 && typeof root.EncryptosFeature16.encodeEngineVec16 === 'function') {
      try {
        var v = root.EncryptosFeature16.encodeEngineVec16(f, function (x, lo, hi) { return clamp(x, lo === undefined ? -1 : lo, hi === undefined ? 1 : hi); });
        if (isVec16(v)) return v.map(function (n) { return Number(Number(n).toFixed(4)); });
      } catch (_) {}
    }
    var span = Math.max(1e-9, (f.high || 1) - (f.low || 0));
    var upWick = (f.high - Math.max(f.open || f.close, f.close)) / span;
    var distAtr = f.atr > 0 ? Math.max(0, (f.close - (f.decisionBoxLow || f.low)) / f.atr) : 1.2;
    var rsiVal = num(f.rsi, 54);
    var roomR = num(f.corridorRR, 1.8);
    return [
      clamp((f.newMoneyOiBull || f.oiGreenBull) ? 0.78 : -0.45, -1, 1),
      clamp(f.strictLsrDrop ? 0.80 : (f.lsrSafeMinutoZero ? 0.35 : -0.35), -1, 1),
      clamp(((num(f.rangeLvl || f.preMaxRangeLvl, 2) - 2) / 3), -0.5, 1),
      clamp(Math.tanh((num(f.tpsJumpRatio, 1) - 1.0) / 1.1), -1, 1),
      clamp(Math.tanh(num(f.cvdImb4Pct, 0) / 8.0), -1, 1),
      clamp(Math.tanh(num(f.expBtc, 0) / 6.0), -1, 1),
      clamp((f.wyckoffSpringBull || f.boxSweepReclaimUp || f.wyckoffReaccumSweepLps) ? 0.85 : 0.0, -1, 1),
      clamp(f.rangeReleaseUp ? 0.88 : (f.inDeadMidBox ? -0.70 : 0.10), -1, 1),
      clamp(upWick > 0.42 ? -0.85 : (1 - upWick * 1.5), -1, 1),
      clamp(1.0 - (distAtr / 3.2), -1, 1),
      clamp(Math.tanh(num(f.exp, 0) / 8.0), -1, 1),
      clamp(rsiVal > 73 ? -0.85 : (1.0 - Math.abs(rsiVal - 56) / 22.0), -1, 1),
      clamp(f.fundingSafeBull === false ? -0.85 : 0.65, -1, 1),
      clamp(Math.tanh((roomR - 1.25) / 1.5), -1, 1),
      clamp(Math.tanh((num(f.volRatio, 1) - 1.0) / 1.2), -1, 1),
      clamp(num(f.emaAlignScore, 2) / 6.0, -1, 1)
    ].map(function (n) { return Number(n.toFixed(4)); });
  }

  function diagnoseFeatureGates(f, candles, idx, stratCheckPassed) {
    var missing = [], ready = [];
    if (!f) return { missing: ['Dados insuficientes na vela'], ready: [], distAtr: 0, corridorR: 1.5, upWickPct: 0, rsiVal: 50, tpsJump: 1 };

    var c = candles[idx] || f;
    var span = Math.max(1e-9, c.high - c.low);
    var upWickPct = Number((((c.high - Math.max(c.open, c.close)) / span) * 100).toFixed(1));
    var atr = Math.max(1e-9, num(f.atr, c.close * 0.012));
    var w12 = candles.slice(Math.max(0, idx - 12), idx);
    var boxLow = num(f.decisionBoxLow, w12.length ? Math.min.apply(null, w12.map(function (b) { return b.low; })) : c.low);
    var boxHigh = num(f.decisionBoxHigh, w12.length ? Math.max.apply(null, w12.map(function (b) { return b.high; })) : c.high);
    var distAtr = Number((Math.max(0, c.close - boxLow) / atr).toFixed(2));

    var w30 = candles.slice(Math.max(0, idx - 30), idx);
    var resHigh = w30.length ? Math.max.apply(null, w30.map(function (b) { return b.high; })) : c.high * 1.03;
    var riskUnit = Math.max(atr * 1.1, c.close * 0.008);
    var corridorR = resHigh > c.close * 1.002
      ? Number(((resHigh - c.close) / riskUnit).toFixed(2))
      : 2.60;

    var avgTrd = w12.length
      ? (w12.reduce(function (s, x) { return s + (x.trades || 1); }, 0) / w12.length)
      : Math.max(1, c.trades || 1);
    var tpsJump = Number(num(f.tpsJumpRatio, (c.trades || avgTrd) / Math.max(1, avgTrd)).toFixed(2));
    var cvd4 = num(f.cvdImb4Pct, ((2 * (c.takerBuyVol || c.volume * 0.5) - c.volume) / Math.max(1e-9, c.volume)) * 100);
    var rsiVal = Math.round(num(f.rsi, 54));

    var hasExactGraphTrigger = Boolean(
      f.wyckoffSpringBull || f.boxSweepReclaimUp || f.wyckoffReaccumSweepLps ||
      f.rangeReleaseUp || (c.close > boxHigh && c.open <= boxHigh * 1.006)
    );

    if (cvd4 < 1.2 && !f.cvdBullConfirmed) {
      missing.push('CVD agressor Taker de 4 velas ainda fraco / absorção passiva (' + cvd4.toFixed(1) + '%)');
    } else {
      ready.push('CVD+');
    }

    if (!hasExactGraphTrigger && !stratCheckPassed) {
      missing.push('Faltou o gatilho gráfico exato (Spring, Reload LPS ou Saída limpa da Região de Decisão)');
    } else {
      ready.push('Gatilho Gráfico OK');
    }

    if (tpsJump < 1.18 && !f.hftIgnited) {
      missing.push('Frequência HFT / TPS abaixo do gatilho (' + tpsJump.toFixed(2) + 'x vs basal)');
    } else {
      ready.push('TPS ' + tpsJump.toFixed(2) + 'x');
    }

    if (rsiVal > 68 || distAtr > 2.45) {
      missing.push('Trava Anti-Esticada: RSI ' + rsiVal + ' • Distância base ' + distAtr.toFixed(2) + ' ATR');
    } else {
      ready.push('Base ' + distAtr.toFixed(2) + ' ATR');
    }

    if (upWickPct > 42) {
      missing.push('Pavio superior de rejeição / absorção (' + upWickPct + '% > 42%)');
    } else {
      ready.push('Sem pavio trap');
    }

    if (corridorR < 1.25) {
      missing.push('Corredor até resistência curto (' + corridorR.toFixed(2) + 'R < 1,25R)');
    } else {
      ready.push('Corredor ' + corridorR.toFixed(2) + 'R');
    }

    if (f.newMoneyOiBull || f.oiGreenBull !== false) ready.push('OI↑');
    else missing.push('Sem entrada confirmada de Open Interest novo (risco de Short Covering)');

    if (f.strictLsrDrop || f.lsrSafeMinutoZero !== false) ready.push('LSR↓');
    if (num(f.expBtc, 0.5) > 0) ready.push('Forte vs BTC');
    else missing.push('Força relativa contra o BTC negativa na vela (' + fmtSigned(num(f.expBtc, 0), 1) + ')');

    if (!missing.length && !stratCheckPassed) {
      missing.push('Aguardando alinhamento completo da regra campeã no fechamento da vela');
    }

    return {
      missing: missing,
      ready: ready,
      distAtr: distAtr,
      corridorR: corridorR,
      upWickPct: upWickPct,
      rsiVal: rsiVal,
      tpsJump: tpsJump,
      cvd4: Number(cvd4.toFixed(1))
    };
  }

  async function buildFullCoinForensicAnalysis(symbol, tf, lev, tradeRec) {
    var cleanSym = normSym(symbol);
    var cleanTf = String(tf || '15m').toLowerCase();
    var leverage = Math.max(1, num(lev, 10));
    var easSnap = getEassetsCoinSnapshot(cleanSym);

    var pair = await Promise.all([
      fetchKlinesPerpFirst(cleanSym, cleanTf, 240),
      cleanSym === 'BTCUSDT' ? Promise.resolve([]) : fetchKlinesPerpFirst('BTCUSDT', cleanTf, 240)
    ]);
    var candles = pair[0];
    var btcCandles = cleanSym === 'BTCUSDT' ? candles : pair[1];

    if (!candles.length) {
      return { ok: false, symbol: cleanSym, tf: cleanTf, error: 'Não foi possível carregar candles da corretora para ' + cleanSym + '.' };
    }

    var eng = root.EncryptosBacktestEngine;
    var opt = null, features = [], best = null, liveStatus = null;
    if (eng && typeof eng.runFullOptimization === 'function') {
      try {
        opt = eng.runFullOptimization({
          symbol: cleanSym,
          tf: cleanTf,
          mode: 'IGNITION_LONG',
          candles: candles,
          btcCandles: btcCandles,
          eassetsSnapshot: easSnap,
          config: { leverage: leverage, stopMode: 'STRUCTURAL', beTriggerPct: 5, totalCostPct: ROUNDTRIP_COST }
        });
        features = Array.isArray(opt && opt.features) ? opt.features : [];
        best = (opt && opt.best) || null;
        liveStatus = (opt && opt.liveStatus) || null;
      } catch (_) {}
    }

    var stratName = (best && best.strategy && best.strategy.name) || (tradeRec && tradeRec.setupTag) || '🏄 Super Onda Explosiva (Saída de Caixa + Fluxo)';
    var stats = (best && best.stats) || { netReturnPct: 0, oosNetPct: 0, winRate: 0, profitFactor: 0, totalExec: 0 };
    var execTrades = Array.isArray(best && best.trades) ? best.trades.slice().reverse() : [];
    var enteredIdxSet = new Set();
    execTrades.forEach(function (t) {
      if (Number.isFinite(t.entryIndex)) {
        for (var k = t.entryIndex - 2; k <= t.entryIndex + 2; k++) enteredIdxSet.add(k);
      }
    });

    // 1. Vela Atual Ao Vivo (Por que não entrou agora)
    var lastIdx = candles.length - 1;
    var liveBar = candles[lastIdx];
    var liveFeat = features[lastIdx] || null;
    var liveCheck = best && best.strategy && typeof best.strategy.check === 'function' && liveFeat ? best.strategy.check(liveFeat) : null;
    var liveDiag = diagnoseFeatureGates(liveFeat || liveBar, candles, lastIdx, Boolean(liveCheck));

    // 2. Varre histórico procurando Ondas Sem Entrada e Traps Evitadas (igual ao Print 1!)
    var missedEvents = [];
    var H = cleanTf === '5m' ? 24 : 18;
    var minWavePct = cleanTf === '5m' ? 2.4 : 3.2;
    var cd = 20;

    for (var i = 20; i < candles.length - H; i++) {
      if (i < cd || enteredIdxSet.has(i)) continue;
      var bar = candles[i];
      var feat = features[i] || null;
      var maxH = bar.close, minL = bar.close;
      for (var fIdx = i + 1; fIdx <= i + H; fIdx++) {
        if (candles[fIdx].high > maxH) maxH = candles[fIdx].high;
        if (candles[fIdx].low < minL) minL = candles[fIdx].low;
      }
      var upSpotPct = Number((((maxH - bar.close) / bar.close) * 100).toFixed(2));
      var dnSpotPct = Number((((bar.close - minL) / bar.close) * 100).toFixed(2));

      var isMissedWave = upSpotPct >= minWavePct && upSpotPct > dnSpotPct * 1.6 && bar.close >= bar.open;
      var isAvoidedTrap = bar.close > bar.open && dnSpotPct >= minWavePct && dnSpotPct > upSpotPct * 1.35;

      if (!isMissedWave && !isAvoidedTrap) continue;

      var diag = diagnoseFeatureGates(feat || bar, candles, i, false);
      if (!diag.missing.length) continue;

      var netSpot = isMissedWave ? (upSpotPct - ROUNDTRIP_COST * 100) : (-dnSpotPct - ROUNDTRIP_COST * 100);
      missedEvents.push({
        id: cleanSym + '_' + cleanTf + '_' + bar.time + (isMissedWave ? '_MISSED' : '_TRAP'),
        kind: isMissedWave ? 'WAVE' : 'TRAP',
        timeSec: bar.time,
        price: bar.close,
        upSpotPct: upSpotPct,
        dnSpotPct: dnSpotPct,
        roeEqPct: Number((netSpot * leverage).toFixed(1)),
        missing: diag.missing,
        ready: diag.ready,
        vec16: encodeFeatureToCanonicalVec16(feat || bar)
      });
      cd = i + 4;
    }
    missedEvents.reverse();

    // 3. Autópsia Exata da Sua Entrada Real (Nuvem ou Local)
    var entryAutopsy = null;
    if (tradeRec) {
      var targetSec = num(tradeRec.openedSec, 0);
      var bestIdx = candles.length - 2;
      var minDiff = Infinity;
      if (targetSec > 0) {
        for (var ci = 0; ci < candles.length; ci++) {
          var df = Math.abs(candles[ci].time - targetSec);
          if (df < minDiff) { minDiff = df; bestIdx = ci; }
        }
      }
      var eBar = candles[bestIdx] || liveBar;
      var eFeat = features[bestIdx] || liveFeat || eBar;
      var eDiag = diagnoseFeatureGates(eFeat, candles, bestIdx, true);
      var v16 = isVec16(tradeRec.vec16) ? tradeRec.vec16 : encodeFeatureToCanonicalVec16(eFeat);

      var verdictBullets = [];
      var isStop = tradeRec.roePct < -2;
      if (isStop && tradeRec.mfePct < 1.2) {
        verdictBullets.push('Preço não desenvolveu onda após a entrada (MFE +' + tradeRec.mfePct.toFixed(1) + '%) — entrada vulnerável a falso rompimento / absorção.');
      } else if (isStop && tradeRec.mfePct >= 2.2) {
        verdictBullets.push('A operação chegou a andar +' + tradeRec.mfePct.toFixed(1) + '% spot (+' + (tradeRec.mfePct * leverage).toFixed(0) + '% ROE bruto) a favor antes de voltar no Stop — faltou travar 0x0 adaptativo na limpeza.');
      } else if (tradeRec.roePct >= 15) {
        verdictBullets.push('Explosão limpa a favor do fluxo (MFE +' + tradeRec.mfePct.toFixed(1) + '% / ' + fmtSigned(tradeRec.roePct, 1, '% ROE') + ') — excelente candidata a ⭐ Padrão Ouro (Treinar A+).');
      }
      if (/BTC RESET/i.test(tradeRec.reason || '')) {
        verdictBullets.push('Encerrada pelo Disjuntor de Defesa BTC Reset (-15% ROE) protegendo contra queda sistêmica do Bitcoin no Sub-Bot ' + tradeRec.subBotId + '.');
      }
      eDiag.missing.forEach(function (m) { verdictBullets.push('Alerta técnico presente na vela da entrada: ' + m); });

      entryAutopsy = {
        candleTimeSec: eBar.time,
        candlePrice: eBar.close,
        ready: eDiag.ready,
        warnings: verdictBullets,
        distAtr: eDiag.distAtr,
        corridorR: eDiag.corridorR,
        upWickPct: eDiag.upWickPct,
        rsiVal: eDiag.rsiVal,
        tpsJump: eDiag.tpsJump,
        vec16: v16
      };
    }

    var tpsNow = num(easSnap && easSnap['trades_second:1m'], 0) || Number(((liveBar.trades || 0) / (cleanTf === '5m' ? 300 : 900)).toFixed(1));
    var tpsRatioNow = num(easSnap && easSnap.__tpsRatio, liveDiag.tpsJump);
    var oiNow = num(easSnap && easSnap['oi_trend:5m'], num(easSnap && easSnap['oi_trend:4h'], 0) * 0.22);
    var ebNow = num(easSnap && easSnap['exp_btc:5m'], 0);
    var scoreNow = num(liveStatus && liveStatus.scoreLong, 68);

    return {
      ok: true,
      symbol: cleanSym,
      tf: cleanTf,
      leverage: leverage,
      strategyName: stratName,
      stats: stats,
      best: best,
      features: features,
      telemetry: {
        score: scoreNow,
        tps: Number(tpsNow.toFixed(1)),
        tpsRatio: Number(tpsRatioNow.toFixed(2)),
        oi: Number(oiNow.toFixed(2)),
        eb5: Number(ebNow.toFixed(1)),
        livePrice: liveBar.close
      },
      liveCandleDiag: liveDiag,
      entryAutopsy: entryAutopsy,
      missedEvents: missedEvents,
      execTrades: execTrades.map(function (t, idx) {
        var fAt = Number.isFinite(t.entryIndex) && features[t.entryIndex] ? features[t.entryIndex] : liveFeat;
        var netP = num(t.netReturnPct != null ? t.netReturnPct : t.pnlPct, 0);
        var roeP = num(t.roePct, netP * leverage);
        return {
          id: cleanSym + '_' + cleanTf + '_' + (t.entryTime || idx) + '_EXEC',
          entryTime: t.entryTime || 0,
          exitTime: t.exitTime || 0,
          side: t.side || 'LONG',
          entryPrice: num(t.entryPrice || t.entry, 0),
          exitPrice: num(t.exitPrice || t.exit, 0),
          mfePct: num(t.mfePct, Math.max(0, netP)),
          maePct: num(t.maePct, 0),
          netPct: Number(netP.toFixed(2)),
          roePct: Number(roeP.toFixed(1)),
          reason: String(t.exitReason || t.reason || 'Saída Estratégia'),
          vec16: encodeFeatureToCanonicalVec16(fAt)
        };
      })
    };
  }

  /* =========================================================================
   * 4. CURADORIA ML 1-TOQUE (TREINAR A+ / VETO TRAP / LIMPAR RUÍDO + RETREINO 16D)
   * ========================================================================= */
  async function curateForensicSample(sampleObj, modeTag) {
    if (!sampleObj || !sampleObj.id) return;
    var id = String(sampleObj.id);
    STATE.curation.approvedById = STATE.curation.approvedById || {};
    STATE.curation.deletedIds = STATE.curation.deletedIds || {};

    if (modeTag === 'NOISE_DELETE') {
      STATE.curation.deletedIds[id] = Date.now();
      delete STATE.curation.approvedById[id];
      STATE.curation.updatedAt = Date.now();
      lsSet(KEYS.CURATION, STATE.curation);

      // Se for um trade fechado real, remove também do histórico Nuvem / Local
      var tasks = [
        fbReq('ml_curation_vault', 'PUT', STATE.curation),
        sbDeleteSampleIds([id])
      ];
      if (Array.isArray(STATE.cloudState && STATE.cloudState.history)) {
        var beforeLen = STATE.cloudState.history.length;
        STATE.cloudState.history = STATE.cloudState.history.filter(function (h) {
          var hid = String(h && (h.id || ('TG_' + normSym(h.symbol) + '_' + (h.openedSec || 0))));
          return hid !== id;
        });
        if (STATE.cloudState.history.length !== beforeLen) {
          tasks.push(fbReq('telegram_cloud_state/history', 'PUT', STATE.cloudState.history));
        }
      }
      var pLive = lsGet(KEYS.PAPER_LIVE, null);
      if (pLive && Array.isArray(pLive.journal)) {
        pLive.journal = pLive.journal.filter(function (j) { return String(j && j.id) !== id; });
        lsSet(KEYS.PAPER_LIVE, pLive);
      }
      await Promise.all(tasks);
      renderWidget();
      renderForensicModal();
      toast('🗑️ Ruído removido e bloqueado do treinamento ML!', 'warn');
      return;
    }

    if (!isValidCuratedSamplePayload(sampleObj)) {
      toast('⚠️ Amostra não curada: exige preço real de entrada, horário, métricas completas e vetor 16D válido. Registros forenses sem preço não entram no treino.', 'warn');
      return;
    }

    var samplePrice = Number(sampleObj.price);
    var sampleTime = Number(sampleObj.timeSec);
    var isTrap = modeTag === 'TRAP_VETO';
    var mfe = Number(sampleObj.mfePct);
    var mae = Number(sampleObj.maePct);
    var net = Number(sampleObj.netPct);
    var isMega = !isTrap && mfe >= 15;
    var v16 = sampleObj.vec16;

    delete STATE.curation.deletedIds[id];
    STATE.curation.approvedById[id] = {
      id: id,
      symbol: sampleObj.symbol,
      tf: sampleObj.tf || '15m',
      timeSec: sampleTime,
      entryPrice: samplePrice,
      mfePct: mfe,
      maePct: mae,
      netPct: net,
      status: isTrap ? 'TRAP_VETO' : 'GOLD',
      weight: isTrap ? 2.0 : 2.5,
      y_win: isTrap ? 0 : 1,
      y_mega: isMega ? 1 : 0,
      vec16: v16,
      note: sampleObj.note || '',
      savedAt: Date.now()
    };
    STATE.curation.updatedAt = Date.now();
    lsSet(KEYS.CURATION, STATE.curation);

    // Salva também no banco forense local p/ k-NN 16D imediato no gráfico
    var fBank = lsGet(KEYS.FORENSIC, { version: 1, updatedAt: 0, samples: [] }) || { version: 1, updatedAt: 0, samples: [] };
    fBank.samples = Array.isArray(fBank.samples) ? fBank.samples.filter(function (s) { return String(s && s.id) !== id; }) : [];
    if (v16) {
      fBank.samples.unshift({
        id: id,
        symbol: sampleObj.symbol,
        tf: sampleObj.tf || '15m',
        time: sampleTime,
        price: samplePrice,
        mfePct: mfe,
        maePct: mae,
        netPct: net,
        outcome: isTrap ? 'LOSS' : 'WIN',
        setupTag: isTrap ? '🪤 Veto Trap Curada' : '⭐ Onda A+ Curada',
        vec16: v16
      });
      fBank.updatedAt = Date.now();
      lsSet(KEYS.FORENSIC, fBank);
    }

    var cloudTasks = [fbReq('ml_curation_vault', 'PUT', STATE.curation)];
    if (v16 && samplePrice > 0) {
      var safeKey = id.replace(/[.#$/\[\]]/g, '_');
      var patchObj = {};
      patchObj[safeKey] = {
        id: id,
        symbol: sampleObj.symbol,
        tf: sampleObj.tf || '15m',
        time: sampleTime,
        side: 'LONG',
        kind: isTrap ? 'TRAP_STOP' : (isMega ? 'MEGA_ROOT' : 'STRATEGY_TRADE'),
        outcome: isTrap ? 'LOSS' : 'WIN',
        isGold: !isTrap,
        entryPrice: samplePrice,
        mfePct: mfe,
        maePct: mae,
        netPct: net,
        setupTag: sampleObj.note || (isTrap ? 'Trap Curada pelo Usuário' : 'Padrão Ouro A+'),
        vec16: v16,
        savedAt: Date.now()
      };
      cloudTasks.push(fbReq('neural_pattern_vault', 'PATCH', patchObj));
      cloudTasks.push(sbUpsertSamples([{
        id: id,
        symbol: sampleObj.symbol,
        tf: ['1m', '5m', '15m', '30m', '1h', '4h', '1d'].indexOf(sampleObj.tf) !== -1 ? sampleObj.tf : '15m',
        candle_time: Math.floor(sampleTime),
        entry_price: samplePrice,
        mfe_pct: Number(mfe.toFixed(2)),
        mae_pct: Number(mae.toFixed(2)),
        net_pct: Number(net.toFixed(2)),
        y_win: isTrap ? 0 : 1,
        y_mega: isMega ? 1 : 0,
        label: isTrap ? 'TRAP_LOSS' : (isMega ? 'MEGA_40_50' : 'WIN_CURATED'),
        vec16: v16
      }]));
    }

    await Promise.all(cloudTasks);
    renderForensicModal();
    toast(isTrap ? '🪤 Rotulada como TRAP (IA treinada para vetar esse padrão)!' : '🚀 Salva como Padrão Ouro A+ (peso 2.5x no Cérebro 16D)!', 'ok');
  }

  async function retrainBrainFromCuratedModal() {
    var curList = Object.values(STATE.curation.approvedById || {}).filter(function (x) { return x && isVec16(x.vec16); });
    var compact = await fbReq('ml_dataset_compact', 'GET');
    var delMap = STATE.curation.deletedIds || {};
    var poolMap = new Map();

    if (compact && Array.isArray(compact.samples)) {
      compact.samples.forEach(function (s) {
        if (!s || !s.id || delMap[s.id] || !isVec16(s.vec16) || s.label === 'SCRATCH') return;
        poolMap.set(String(s.id), {
          candle_time: num(s.candle_time, 0),
          y_win: s.y_win ? 1 : 0,
          y_mega: s.y_mega ? 1 : 0,
          weight: 1.0,
          vec16: s.vec16
        });
      });
    }
    curList.forEach(function (c) {
      poolMap.set(String(c.id), {
        candle_time: num(c.timeSec, Math.floor(Date.now() / 1000)),
        y_win: c.y_win ? 1 : 0,
        y_mega: c.y_mega ? 1 : 0,
        weight: num(c.weight, 2.2),
        vec16: c.vec16
      });
    });

    var arr = Array.from(poolMap.values()).sort(function (a, b) { return a.candle_time - b.candle_time; });
    if (arr.length < 10) {
      toast('⚠️ Rotule mais alguns exemplos (atual: ' + arr.length + '/10 c/ vec16) para retreinar os pesos.', 'warn');
      return;
    }

    var splitIdx = Math.max(6, Math.floor(arr.length * 0.70));
    var trainSet = arr.slice(0, splitIdx), testSet = arr.slice(splitIdx);
    var fit = function (keyY) {
      var w = new Array(16).fill(0), b = 0;
      var sig = function (z) { return 1 / (1 + Math.exp(-clamp(z, -14, 14))); };
      var dot = function (v) { return v.reduce(function (s, x, i) { return s + Number(x) * w[i]; }, b); };
      for (var ep = 0; ep < 220; ep++) {
        var lr = 0.055 / (1 + ep * 0.012);
        for (var k = 0; k < trainSet.length; k++) {
          var row = trainSet[k], y = row[keyY] ? 1 : 0, p = sig(dot(row.vec16));
          var err = (p - y) * (row.weight || 1.0);
          b -= lr * err;
          for (var j = 0; j < 16; j++) w[j] -= lr * (err * Number(row.vec16[j]) + 0.008 * w[j]);
        }
      }
      var ok = 0;
      testSet.forEach(function (r) { if ((sig(dot(r.vec16)) >= 0.52 ? 1 : 0) === (r[keyY] ? 1 : 0)) ok++; });
      return {
        weights: w.map(function (n) { return Number(n.toFixed(4)); }),
        bias: Number(b.toFixed(4)),
        oosAccuracyPct: testSet.length ? Math.round((ok / testSet.length) * 100) : 75
      };
    };

    var winM = fit('y_win'), megaM = fit('y_mega');
    var brain = {
      schema: 'encryptos.ml.brain.v1',
      isRealTrainedModel: true,
      curatedCleanOnly: true,
      trainedAt: Date.now(),
      totalSamplesInDb: arr.length,
      featureNames: FEATURE_NAMES_16,
      winModel: Object.assign({}, winM, { mlOosWinRatePct: winM.oosAccuracyPct }),
      megaModel: megaM, status:'LOCAL_CANDIDATE', source:'RADAR'
    };
    if (!lsSet(KEYS.BRAIN_CANDIDATE, brain)) {
      toast('O navegador não salvou o candidato. O modelo ativo não mudou.', 'warn');
      return;
    }
    toast('🧠 Candidato 16D local (' + arr.length + ' amostras · Acurácia OOS ' + winM.oosAccuracyPct + '%). O modelo ativo não mudou.', 'ok');
  }

  /* =========================================================================
   * 5. SINCRONIA & COMANDOS DO PAINEL ESCADA 0-4 (PAUSAR, PING, FECHAR, ZERAR)
   * ========================================================================= */

  async function syncAllCloudAndLocal(showFeedback) {
    if (STATE.syncing) return;
    STATE.syncing = true;
    const attemptedAt=Date.now();
    let verifiedAt=0;
    STATE.lastCloudSyncAttemptAt=attemptedAt;
    const fresh = ts => Number.isFinite(ts) && ts > 0 && Date.now()-ts >= 0 && Date.now()-ts <= 120000;
    renderWidget();
    try {
      var res = await Promise.all([
        fbReq('telegram_cloud_state', 'GET'),
        fbReq('telegram_cloud_config', 'GET'),
        fbReq('collector_heartbeat', 'GET'),
        fbReq('ml_curation_vault', 'GET'),
        !STATE.latestBatch ? fbReq('standardized_latest', 'GET') : Promise.resolve(STATE.latestBatch),
        fbReq('desk_live_radar', 'GET')
      ]);
      if (res[0] && typeof res[0] === 'object') {
        STATE.cloudState = {
          paperLedgerDatabaseKey: String(res[0].paperLedgerDatabaseKey || ''),
          watching: res[0].watching && typeof res[0].watching === 'object' ? res[0].watching : {},
          history: Array.isArray(res[0].history) ? res[0].history : [],
          paperDay: res[0].paperDay || null,
          realizedPaperUsd: Number(res[0].realizedPaperUsd) || 0,
          mlModel: res[0].mlModel || null
        };
        const cloudSourceUpdatedAt = Number(res[0].updatedAt) || 0;
        STATE.cloudStateSync = {
          unifiedPaper: res[0].unifiedPaper === true,
          available: cloudSourceUpdatedAt > 0,
          syncedAt: cloudSourceUpdatedAt
        };
      }
      else STATE.cloudStateSync = { available: false, syncedAt: 0 };
      if (res[1] && typeof res[1] === 'object') {
        STATE.cloudConfig = Object.assign({}, STATE.cloudConfig, res[1]);
      }
      if (res[2] && typeof res[2] === 'object') STATE.heartbeat = res[2];
      if (res[3] && typeof res[3] === 'object' && num(res[3].updatedAt, 0) >= num(STATE.curation.updatedAt, 0)) {
        STATE.curation = Object.assign({ approvedById: {}, deletedIds: {} }, res[3]);
        lsSet(KEYS.CURATION, STATE.curation);
      }
      if (res[4] && typeof res[4] === 'object') STATE.latestBatch = res[4];
      STATE.remoteConfig = res[1] || null;
      STATE.cloudRadar = res[5] || null;
      try { root.EncryptosAgentLab?.sync(STATE.cloudRadar); } catch (_) { /* optional UI */ }
      // The canonical ledger replaces the old browser-to-Cloud open-position mirror.
      if (!STATE.cloudStateSync?.available) {
        if (showFeedback) toast('Estado Cloud indisponível. Sincronização incompleta.', 'warn');
        return;
      }
      try {
        await reconcilePaperLedger(true);
      } catch (ledgerError) {
        const message = String(ledgerError?.message || 'Falha ao reconciliar o livro.');
        STATE.lastLedgerError = { code: 'LEDGER_SYNC_FAILED', message, ts: Date.now(), source: 'Radar' };
        toast('Ledger Paper: ' + message, 'warn');
        return;
      }
      STATE.lastLedgerError = null;
      if (!res[1] || !res[5] || !STATE.cloudState.paperLedgerDatabaseKey) {
        if (showFeedback) toast('Sincronização parcial. Configuração, Radar ou identidade do Ledger pendente.', 'warn');
        return;
      }
      if (!fresh(STATE.cloudStateSync.syncedAt) || !fresh(Number(res[5].ts))) {
        if (showFeedback) toast('Cloud ou Radar com dados antigos. Mostrando dados sem confirmação de atualização.', 'warn');
        return;
      }
      verifiedAt=Math.min(STATE.cloudStateSync.syncedAt,Number(res[5].ts));
      STATE.lastVerifiedCloudSyncAt=Math.max(Number(STATE.lastVerifiedCloudSyncAt)||0,verifiedAt);
      if (showFeedback) toast('☁️ Cloud Worker, Ledger e Paper Terminal sincronizados!', 'ok');
    } finally {
      STATE.syncing = false;
      renderWidget();
      if (root && typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:cloud-paper-history-updated', {
          detail: {
            count: Array.isArray(STATE.cloudState && STATE.cloudState.history) ? STATE.cloudState.history.length : 0,
            syncedAt: verifiedAt||null,
            syncAttemptedAt: attemptedAt,
            lastVerifiedSyncAt: STATE.lastVerifiedCloudSyncAt||null
          }
        }));
      }
    }
  }

  function paperStatus() {
    return root.EncryptosEngineControl?.paperStatus?.(STATE.remoteConfig, STATE.cloudRadar) ||
      { label: 'Sem confirmação', confirmed: false, active: false, paused: null };
  }

  async function togglePauseCloudBot() {
    if (STATE.switchPending) return;
    const current = paperStatus();
    if (!current.confirmed) {
      await syncAllCloudAndLocal(true);
      return;
    }
    STATE.switchPending = true;
    try {
      const conn = getConn();
      const client = root.createDeskCloudClient(() => ({dbUrl:conn.fbUrl, authSecret:conn.fbSec}), DEFAULT_FB_URL);
      const remote = await client.read('telegram_cloud_config');
      const fresh = root.EncryptosEngineControl.paperStatus(remote.data, STATE.cloudRadar);
      if (!fresh.confirmed || fresh.paused !== current.paused) {
        toast('Estado mudou ou expirou. Atualize antes de enviar o comando.', 'warn');
        return;
      }
      const saved = await client.setPaused(!current.paused);
      STATE.remoteConfig = saved;
      toast(saved ? 'Comando salvo. Aguardando confirmação do worker.' : 'Comando sem confirmação do Firebase.', saved ? 'ok' : 'warn');
    } finally {
      STATE.switchPending = false;
      renderWidget();
      setTimeout(() => syncAllCloudAndLocal(false), 3500);
    }
  }

  async function pingCloudBot() {
    await syncAllCloudAndLocal(false);
    var hb = STATE.heartbeat;
    var ageSec = hb && hb.ts ? Math.max(0, Math.round((Date.now() - Number(hb.ts)) / 1000)) : null;
    var cloudRadarTs = Number(STATE.cloudRadar && STATE.cloudRadar.ts) || 0;
    var workerAgeSec = cloudRadarTs > 0 ? Math.max(0, Math.round((Date.now() - cloudRadarTs) / 1000)) : null;
    var workerLabel = workerAgeSec === null ? 'Worker sem heartbeat' : (workerAgeSec <= 120 ? 'Worker ONLINE ' + workerAgeSec + 's' : 'Worker desatualizado ' + workerAgeSec + 's');
    var workerCycle = STATE.cloudRadar && STATE.cloudRadar.cycle ? ' · ciclo #' + STATE.cloudRadar.cycle : '';
    var openCnt = getCloudOpenTrades().length;
    var msg = ageSec !== null
      ? ('📡 Coletor ' + (hb.status || 'ONLINE') + ' (' + ageSec + 's) · ' + workerLabel + workerCycle + ' · Nuvem ' + paperStatus().label + ' · ' + openCnt + ' aberta(s)')
      : ('📡 Firebase OK · ' + workerLabel + workerCycle + ' · Nuvem ' + paperStatus().label + ' · ' + openCnt + ' aberta(s)');
    toast(msg, 'ok');
  }

  async function closeSinglePosition(trade) {
    if (!trade) return;
    if (trade.origin === 'CLOUD_OPEN') {
      var curList = Array.isArray(STATE.cloudConfig.remoteCloseSymbols) ? STATE.cloudConfig.remoteCloseSymbols : [];
      if (curList.indexOf(trade.symbol) === -1) curList.push(trade.symbol);
      await fbReq('telegram_cloud_config', 'PATCH', { remoteCloseSymbols: curList, updatedAt: Date.now() });
      toast('📡 Comando de fechamento enviado para ' + trade.symbol + ' na nuvem!', 'warn');
      setTimeout(function () { syncAllCloudAndLocal(false); }, 3500);
      return;
    }
    if (trade.origin === 'LOCAL_OPEN') {
      if (trade.ledger === 'paper-telegram') {
        if (!root.EncryptosPaperTelegram || typeof root.EncryptosPaperTelegram.closePaperPosition !== 'function') {
          toast('Paper Bot Telegram ainda não carregou; posição mantida aberta.', 'warn');
          return;
        }
        root.EncryptosPaperTelegram.closePaperPosition(trade.rawLocalId || trade.symbol, trade.exit, 'FECHADO PELO USUÁRIO');
      } else if (trade.ledger === 'terminal-paper') {
        if (typeof root.closePaperPositionManual !== 'function') {
          toast('Paper Terminal ainda não carregou; posição mantida aberta.', 'warn');
          return;
        }
        root.closePaperPositionManual(trade.rawLocalId || trade.symbol);
      }
      renderWidget();
      toast('🛡️ Posição ' + trade.symbol + ' encaminhada ao ledger correto para fechamento.', 'ok');
    }
  }

  function openCustomConfirm(title, bodyHtml, okLabel, onConfirm) {
    STATE.confirmFn = onConfirm;
    var m = document.getElementById(CONFIRM_ID);
    if (!m) return;
    document.getElementById('eq-tgp-cfm-title').textContent = title;
    document.getElementById('eq-tgp-cfm-body').innerHTML = bodyHtml;
    document.getElementById('eq-tgp-cfm-ok').textContent = okLabel || 'Confirmar';
    m.classList.remove('hidden');
  }

  function askZeroAction() {
    if (STATE.activeTab === 'paper') {
      openCustomConfirm(
        '🛡️ Zerar Simulador Local',
        'Deseja fechar as posições locais abertas e limpar o histórico local do Paper Bot neste navegador?',
        'Zerar Simulador Local',
        function () {
          lsSet(KEYS.PAPER_LIVE, { positions: [], journal: [], updatedAt: Date.now() });
          renderWidget();
          toast('🧹 Simulador Local zerado!', 'warn');
        }
      );
      return;
    }
    var isCloudOpenTab = STATE.activeTab === 'cloud';
    openCustomConfirm(
      isCloudOpenTab ? '☁️ Fechar Posições Abertas na Nuvem' : '🧹 Limpar Histórico Fechado da Nuvem',
      isCloudOpenTab
        ? 'Enviar comando <strong>CLOSE_ALL</strong> para o robô encerrar as posições abertas em <code>telegram_cloud_state/watching</code> no próximo ciclo?'
        : 'Limpar a lista de últimos trades fechados em <code>telegram_cloud_state/history</code> (mantendo posições abertas intactas)?',
      isCloudOpenTab ? 'Fechar Abertas (CLOSE_ALL)' : 'Limpar Últimos Fechados',
      async function () {
        if (isCloudOpenTab) {
          await fbReq('telegram_cloud_config', 'PATCH', { remoteCloseAllTs: Date.now(), updatedAt: Date.now() });
          toast('📡 Comando CLOSE_ALL enviado ao Bot 24/7!', 'warn');
        } else {
          STATE.cloudState.history = [];
          await fbReq('telegram_cloud_state/history', 'PUT', []);
          renderWidget();
          toast('🧹 Histórico fechado da nuvem limpo!', 'ok');
        }
      }
    );
  }

  /* =========================================================================
   * 6. ABERTURA E RENDERIZAÇÃO DA TELA DE ANÁLISES FORENSES (PRINT 1 + ENTRADA)
   * ========================================================================= */
  async function openTradeAnalysis(tradeOrSym, explicitTf) {
    ensureDomMounted();
    var rec = (tradeOrSym && typeof tradeOrSym === 'object') ? tradeOrSym : null;
    var sym = normSym(rec ? rec.symbol : tradeOrSym);
    if (!sym) return;

    var tf = String((rec && rec.tf) || explicitTf || STATE.cloudConfig.entryTf || '15m').toLowerCase();
    if (['1m', '5m', '15m', '1h', '4h'].indexOf(tf) === -1) tf = '15m';
    var lev = Math.max(1, num(rec && rec.leverage, STATE.cloudConfig.leverage || 10));

    STATE.modal.open = true;
    STATE.modal.loading = true;
    STATE.modal.symbol = sym;
    STATE.modal.tf = tf;
    STATE.modal.leverage = lev;
    STATE.modal.tradeRec = rec;
    STATE.modal.tab = rec ? 'entry' : 'missed';
    STATE.modal.missedFilter = 'ALL';
    STATE.modal.analysis = null;
    renderForensicModal();

    var res = await buildFullCoinForensicAnalysis(sym, tf, lev, rec);
    STATE.modal.loading = false;
    STATE.modal.analysis = res;
    renderForensicModal();
  }

  function renderForensicModal() {
    var wrap = document.getElementById(MODAL_ID);
    if (!wrap) return;
    if (!STATE.modal.open) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');

    var m = STATE.modal;
    var box = document.getElementById('eq-tgp-modal-inner');
    if (!box) return;

    if (m.loading || !m.analysis) {
      box.innerHTML =
        '<div class="p-5 flex items-center justify-between border-b border-[#232329]">' +
          '<strong class="text-sm text-white">🔬 Carregando Autópsia Forense — ' + esc(m.symbol) + ' (' + esc(m.tf.toUpperCase()) + ')...</strong>' +
          '<button type="button" data-tgp-mclose="1" class="w-8 h-8 rounded-full bg-[#141418] border border-[#32323b] text-[#a1a1aa] hover:text-white">✕</button>' +
        '</div>' +
        '<div class="p-8 text-center text-xs text-[#a1a1aa]">⏳ Baixando 240 velas perpétuas (FAPI) e auditando cada gatilho, stop e onda perdida...</div>';
      bindModalEvents(box);
      return;
    }

    var a = m.analysis;
    if (!a.ok) {
      box.innerHTML =
        '<div class="p-4 flex items-center justify-between border-b border-[#232329]">' +
          '<strong class="text-sm text-white">' + esc(m.symbol) + '</strong>' +
          '<button type="button" data-tgp-mclose="1" class="w-8 h-8 rounded-full bg-[#141418] text-white">✕</button>' +
        '</div>' +
        '<div class="p-6 text-xs sem-bad">' + esc(a.error || 'Erro ao analisar ativo.') + '</div>';
      bindModalEvents(box);
      return;
    }

    var st = a.stats || {}, tel = a.telemetry || {};
    var curAll = Object.values(STATE.curation.approvedById || {});
    var curSymCnt = curAll.filter(function (x) { return x && x.symbol === a.symbol; }).length;

    var tabBtn = function (id, label, active) {
      var cls = active
        ? 'px-3 py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-[11px]'
        : 'px-3 py-1.5 rounded-xl bg-[#141418] text-[#d4d4d8] border border-[#2c2c35] font-bold text-[11px] hover:border-[#4b4b57]';
      return '<button type="button" data-tgp-mtab="' + id + '" class="' + cls + '">' + label + '</button>';
    };

    var tabsHtml =
      '<div class="flex flex-wrap items-center gap-1.5">' +
        (m.tradeRec ? tabBtn('entry', '🎯 Sua Entrada (' + (m.tradeRec.isOpen ? 'Aberta' : fmtSigned(m.tradeRec.roePct, 1, '%')) + ')', m.tab === 'entry') : '') +
        tabBtn('missed', '🕵️ Por Que Não Entrou? (' + a.missedEvents.length + ')', m.tab === 'missed') +
        tabBtn('executed', '📊 Sinais Executados (' + a.execTrades.length + ')', m.tab === 'executed') +
        tabBtn('ml', '🧹 Faxina &amp; Cérebro ML (' + curAll.length + ' curadas)', m.tab === 'ml') +
      '</div>';

    var bodyContent = '';

    // ABA 1: SUA ENTRADA REAL (NUVEM 24/7 OU SIMULADOR LOCAL)
    if (m.tab === 'entry' && m.tradeRec && a.entryAutopsy) {
      var tr = m.tradeRec, ea = a.entryAutopsy;
      var roeCls = tr.roePct >= 20 ? 'sem-great' : (tr.roePct > 0 ? 'sem-good' : (tr.roePct < 0 ? 'sem-bad' : 'sem-neutral'));
      var curStatus = STATE.curation.approvedById && STATE.curation.approvedById[tr.uid];
      var statusPill = curStatus
        ? '<span class="px-2 py-0.5 rounded-md badge-great text-[10px] font-extrabold">Curado: ' + esc(curStatus.status) + '</span>'
        : '<span class="px-2 py-0.5 rounded-md badge-neutral text-[10px] font-bold">' + esc(tr.originBadge) + '</span>';

      var warnListHtml = ea.warnings.map(function (w) {
        return '<li class="text-[#f97316] leading-relaxed">• ' + esc(w) + '</li>';
      }).join('');

      bodyContent =
        '<div class="space-y-3">' +
          '<div class="rounded-2xl bg-[#0b0b0e] border border-[#2a2a33] p-3.5 space-y-3">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
              '<div class="flex items-center gap-2 flex-wrap">' +
                '<strong class="text-white text-xs sm:text-sm">' + esc(tr.symbol) + ' · ' + esc(tr.side) + ' · ' + esc(tr.subBotId) + '</strong>' +
                statusPill +
              '</div>' +
              '<span class="text-[11px] text-[#a1a1aa]">Vela Entrada: <strong class="text-white">' + fmtDt(tr.openedSec) + '</strong></span>' +
            '</div>' +
            '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">' +
              '<div class="bg-[#060608] border border-[#22222a] rounded-xl p-2.5"><span class="text-[#8a8a95] text-[10px] block">Entrada ➔ ' + (tr.isOpen ? 'Atual' : 'Saída') + '</span><strong class="text-white">$' + fmtPx(tr.entry) + ' ➔ $' + fmtPx(tr.exit) + '</strong></div>' +
              '<div class="bg-[#060608] border border-[#22222a] rounded-xl p-2.5"><span class="text-[#8a8a95] text-[10px] block">Onda Máx (MFE)</span><strong class="sem-great">+' + tr.mfePct.toFixed(2) + '%</strong></div>' +
              '<div class="bg-[#060608] border border-[#22222a] rounded-xl p-2.5"><span class="text-[#8a8a95] text-[10px] block">Calor (MAE)</span><strong class="sem-bad">-' + tr.maePct.toFixed(2) + '%</strong></div>' +
              '<div class="bg-[#060608] border border-[#22222a] rounded-xl p-2.5"><span class="text-[#8a8a95] text-[10px] block">Resultado (' + tr.leverage + 'x)</span><strong class="' + roeCls + '">' + fmtSigned(tr.roePct, 1, '% ROE') + '</strong></div>' +
            '</div>' +
            '<div class="rounded-xl bg-[#070709] border border-[#23232b] p-3 space-y-2 text-[11.5px]">' +
              '<div class="text-white font-bold">Motivo / Status: <span class="' + roeCls + '">' + esc(tr.reason) + '</span> · Setup: <span class="text-[#d4d4d8]">' + esc(tr.setupTag) + '</span></div>' +
              '<ul class="space-y-1 text-[11px]">' + warnListHtml + '</ul>' +
              '<div class="text-[10.5px] text-[#00ff88] pt-1 border-t border-[#1e1e26]">Confluências na vela da entrada: ' + esc(ea.ready.join(' • ') || 'Fluxo em formação') + ' · RSI ' + ea.rsiVal + ' · Base ' + ea.distAtr + ' ATR · Corredor ' + ea.corridorR + 'R</div>' +
            '</div>' +
            '<div class="flex flex-wrap items-center gap-2 pt-1">' +
              '<button type="button" data-curate-entry="GOLD" class="px-3 py-2 rounded-xl badge-great font-extrabold text-[11px]">🚀 Entrada Ouro (Treinar A+)</button>' +
              '<button type="button" data-curate-entry="TRAP_VETO" class="px-3 py-2 rounded-xl badge-bad font-extrabold text-[11px]">🪤 Foi Trap / Stop Ruim (Treinar Veto IA)</button>' +
              (!tr.isOpen ? '<button type="button" data-curate-entry="NOISE_DELETE" class="px-3 py-2 rounded-xl bg-[#18181f] border border-[#32323b] text-[#a1a1aa] hover:text-white font-bold text-[11px]">🗑️ Ruído (Excluir)</button>' : '') +
            '</div>' +
          '</div>' +
        '</div>';
    }

    // ABA 2: POR QUE NÃO ENTROU? (IDÊNTICA AO PRINT 1!)
    if (m.tab === 'missed') {
      var flt = m.missedFilter;
      var filteredMissed = a.missedEvents.filter(function (ev) {
        if (flt === 'WAVES') return ev.kind === 'WAVE';
        if (flt === 'TRAPS') return ev.kind === 'TRAP';
        return true;
      });

      var liveBullets = a.liveCandleDiag.missing.map(function (msg) {
        return '<li class="text-[#f97316]">• ' + esc(msg) + '</li>';
      }).join('');

      var cardsHtml = filteredMissed.slice(0, 35).map(function (ev) {
        var isW = ev.kind === 'WAVE';
        var cur = STATE.curation.approvedById && STATE.curation.approvedById[ev.id];
        var pillHtml = isW
          ? '<span class="inline-block px-2.5 py-1 rounded-lg badge-warn text-[10.5px] font-extrabold">🚀 ONDA SEM ENTRADA (+' + ev.upSpotPct.toFixed(2) + '% spot / ' + fmtSigned(ev.roeEqPct, 1, '% ROE') + ')</span>'
          : '<span class="inline-block px-2.5 py-1 rounded-lg badge-good text-[10.5px] font-extrabold">🪤 TRAP EVITADA (-' + ev.dnSpotPct.toFixed(2) + '% queda evitada)</span>';
        var missLines = ev.missing.map(function (x) {
          return '<div class="text-[#f97316]">✖ ' + esc(x) + '</div>';
        }).join('');

        return '<div class="rounded-2xl bg-[#0b0b0e] border border-[#25252e] p-3.5 space-y-2.5">' +
          '<div class="flex items-center justify-between gap-2 flex-wrap">' +
            '<div class="text-xs font-extrabold text-white">' + esc(a.symbol) + ' • ' + fmtDt(ev.timeSec) + ' <span class="text-[#8a8a95] font-normal">Preço $' + fmtPx(ev.price) + '</span></div>' +
            (cur ? '<span class="px-2 py-0.5 rounded badge-great text-[9.5px] font-extrabold">' + esc(cur.status) + '</span>' : '') +
          '</div>' +
          pillHtml +
          '<div class="rounded-xl bg-[#070709] border border-[#22222a] p-3 space-y-1.5 text-[11px]">' +
            '<div class="text-[#e4e4e7] font-bold">Por que ' + esc(a.strategyName) + ' NÃO entrou nesta vela:</div>' +
            missLines +
            '<div class="text-[#00ff88] text-[10.5px] pt-1">Confluências que já estavam prontas: ' + esc(ev.ready.join(' • ') || 'Nenhuma') + '</div>' +
          '</div>' +
          '<div class="text-[11px] text-[#a1a1aa]">Desfecho após essa vela: Máx <strong class="sem-great">+' + ev.upSpotPct.toFixed(2) + '%</strong> • Mín <strong class="sem-bad">-' + ev.dnSpotPct.toFixed(2) + '%</strong></div>' +
          '<div class="flex flex-wrap items-center gap-2">' +
            '<button type="button" data-curate-missed="' + esc(ev.id) + '" data-curate-mode="GOLD" class="px-3 py-1.5 rounded-xl badge-great font-extrabold text-[10.5px]">🚀 Perda de Oportunidade (Treinar A+)</button>' +
            '<button type="button" data-curate-missed="' + esc(ev.id) + '" data-curate-mode="TRAP_VETO" class="px-3 py-1.5 rounded-xl badge-bad font-extrabold text-[10.5px]">🪤 Você Acertou: Foi Trap</button>' +
            '<button type="button" data-curate-missed="' + esc(ev.id) + '" data-curate-mode="NOISE_DELETE" class="px-3 py-1.5 rounded-xl bg-[#18181f] border border-[#32323b] text-[#a1a1aa] font-bold text-[10.5px]">🗑️ Ruído</button>' +
          '</div>' +
        '</div>';
      }).join('');

      bodyContent =
        '<div class="space-y-3">' +
          '<div class="flex items-center gap-1.5">' +
            '<button type="button" data-missed-flt="ALL" class="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ' + (flt === 'ALL' ? 'badge-great' : 'bg-[#141418] text-[#a1a1aa] border border-[#2a2a33]') + '">Todos</button>' +
            '<button type="button" data-missed-flt="WAVES" class="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ' + (flt === 'WAVES' ? 'badge-great' : 'bg-[#141418] text-[#a1a1aa] border border-[#2a2a33]') + '">🚀 Ondas</button>' +
            '<button type="button" data-missed-flt="TRAPS" class="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ' + (flt === 'TRAPS' ? 'badge-great' : 'bg-[#141418] text-[#a1a1aa] border border-[#2a2a33]') + '">🪤 Traps</button>' +
          '</div>' +
          '<div class="rounded-2xl bg-[#0b0b0e] border border-[#282832] p-3.5 space-y-1.5">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<strong class="text-white text-xs">📡 Vela Atual Ao Vivo ($' + fmtPx(tel.livePrice) + ') — Por que não entrou agora:</strong>' +
              '<span class="px-2 py-0.5 rounded bg-[#181820] border border-[#32323b] text-[9.5px] text-[#a1a1aa] font-bold">AGORA</span>' +
            '</div>' +
            '<ul class="space-y-1 text-[11px]">' + (liveBullets || '<li class="sem-great">• Gatilho ativo na vela atual!</li>') + '</ul>' +
          '</div>' +
          (cardsHtml || '<div class="p-6 text-center text-xs text-[#8a8a95] rounded-2xl bg-[#0b0b0e] border border-[#232329]">Nenhuma onda perdida relevante neste filtro.</div>') +
        '</div>';
    }

    // ABA 3: SINAIS EXECUTADOS PELA ENGINE NAS 240 VELAS
    if (m.tab === 'executed') {
      bodyContent = a.execTrades.length
        ? '<div class="space-y-2.5">' + a.execTrades.map(function (t) {
            var cls = t.roePct >= 20 ? 'sem-great' : (t.roePct > 0 ? 'sem-good' : 'sem-bad');
            return '<div class="rounded-2xl bg-[#0b0b0e] border border-[#25252e] p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px]">' +
              '<div>' +
                '<div class="font-extrabold text-white">' + esc(a.symbol) + ' · ' + esc(t.side) + ' · ' + fmtDt(t.entryTime) + '</div>' +
                '<div class="text-[#8a8a95] text-[10.5px]">Entrada $' + fmtPx(t.entryPrice) + ' ➔ Saída $' + fmtPx(t.exitPrice) + ' · MFE +' + t.mfePct.toFixed(1) + '% · ' + esc(t.reason) + '</div>' +
              '</div>' +
              '<div class="flex items-center gap-2">' +
                '<strong class="text-xs ' + cls + '">' + fmtSigned(t.roePct, 1, '% ROE') + '</strong>' +
                '<button type="button" data-curate-exec="' + esc(t.id) + '" data-curate-mode="GOLD" class="px-2.5 py-1 rounded-lg badge-great text-[10px] font-extrabold">🚀 A+</button>' +
                '<button type="button" data-curate-exec="' + esc(t.id) + '" data-curate-mode="TRAP_VETO" class="px-2.5 py-1 rounded-lg badge-bad text-[10px] font-extrabold">🪤 Trap</button>' +
              '</div>' +
            '</div>';
          }).join('') + '</div>'
        : '<div class="p-6 text-center text-xs text-[#8a8a95] rounded-2xl bg-[#0b0b0e] border border-[#232329]">Nenhum sinal executado pela Engine nestas 240 velas.</div>';
    }

    // ABA 4: FAXINA & CÉREBRO ML
    if (m.tab === 'ml') {
      var sortedCur = curAll.slice().sort(function (x, y) { return num(y.savedAt, 0) - num(x.savedAt, 0); });
      bodyContent =
        '<div class="space-y-3">' +
          '<div class="rounded-2xl bg-[#0b0b0e] border border-[#282832] p-3.5 flex flex-wrap items-center justify-between gap-2">' +
            '<div>' +
              '<strong class="text-white text-xs block">🧠 Cofre Curado Anti-Ruído (' + curAll.length + ' globais · ' + curSymCnt + ' de ' + esc(a.symbol) + ')</strong>' +
              '<span class="text-[10.5px] text-[#8a8a95]">IDs banidos (Ruído): ' + Object.keys(STATE.curation.deletedIds || {}).length + ' · Sincronizado c/ Firebase &amp; Supabase</span>' +
            '</div>' +
            '<div class="flex items-center gap-2">' +
              '<a href="./signals-db.html" class="px-3 py-1.5 rounded-xl bg-[#141418] border border-[#32323b] text-white font-bold text-[11px]">🗄️ Abrir Sinais DB</a>' +
              '<button type="button" id="eq-tgp-btn-retrain16" class="px-3.5 py-1.5 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-[11px]">🧠 Retreinar Cérebro 16D</button>' +
            '</div>' +
          '</div>' +
          (sortedCur.length
            ? '<div class="space-y-2">' + sortedCur.slice(0, 40).map(function (c) {
                var isT = c.status === 'TRAP_VETO' || c.y_win === 0;
                return '<div class="rounded-xl bg-[#0b0b0e] border border-[#23232b] p-2.5 flex items-center justify-between gap-2 text-[11px]">' +
                  '<div><strong class="text-white">' + esc(c.symbol) + '</strong> <span class="text-[#8a8a95]">(' + esc((c.tf || '15m').toUpperCase()) + ' · ' + fmtDt(c.timeSec) + ')</span> ' +
                  '<span class="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ' + (isT ? 'badge-bad' : 'badge-great') + '">' + esc(c.status) + '</span></div>' +
                  '<button type="button" data-del-curated="' + esc(c.id) + '" class="px-2 py-1 rounded-lg bg-[#18181f] border border-[#32323b] text-[#ff1e42] text-[10px] font-extrabold">🗑️ Remover</button>' +
                '</div>';
              }).join('') + '</div>'
            : '<div class="p-6 text-center text-xs text-[#8a8a95] rounded-2xl bg-[#0b0b0e] border border-[#232329]">Nenhuma amostra curada ainda — use os botões A+ ou Foi Trap nas abas ao lado!</div>') +
        '</div>';
    }

    box.innerHTML =
      '<div class="shrink-0 p-3.5 sm:p-4 bg-[#09090b] border-b border-[#232329] space-y-2.5">' +
        '<div class="flex items-start justify-between gap-2">' +
          '<div class="min-w-0">' +
            '<div class="text-xs sm:text-sm font-extrabold text-white truncate">' + esc(a.symbol) + ' (' + esc(a.tf.toUpperCase()) + ' • ' + a.leverage + 'x) — ' + esc(a.strategyName) + '</div>' +
            '<div class="text-[10.5px] text-[#a1a1aa] tabular-nums mt-0.5">' +
              'Retorno: <strong class="' + (num(st.netReturnPct, 0) >= 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(num(st.netReturnPct, 0), 1, '%') + '</strong> • ' +
              'OOS 30%: <strong class="' + (num(st.oosNetPct, 0) >= 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(num(st.oosNetPct, 0), 1, '%') + '</strong> • ' +
              'Win <strong class="text-white">' + Math.round(num(st.winRate, 0)) + '%</strong> • PF <strong class="text-white">' + Number(num(st.profitFactor, 0)).toFixed(2) + '</strong>' +
            '</div>' +
          '</div>' +
          '<button type="button" data-tgp-mclose="1" class="shrink-0 w-8 h-8 rounded-full bg-[#141418] border border-[#32323b] text-[#a1a1aa] hover:text-white font-bold">✕</button>' +
        '</div>' +
        '<div class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1d1d24] text-[11px] tabular-nums">' +
          '<div class="text-[#d4d4d8]">Score <strong class="text-white">' + tel.score + '/100</strong> • TPS <strong class="text-white">' + tel.tps + '/s (' + tel.tpsRatio + 'x)</strong> • OI <strong class="' + (tel.oi >= 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(tel.oi, 2) + '</strong> • BTC <strong class="' + (tel.eb5 >= 0 ? 'sem-great' : 'sem-bad') + '">' + fmtSigned(tel.eb5, 1) + '</strong></div>' +
          '<div class="flex items-center gap-1.5">' +
            '<select id="eq-tgp-modal-tf" class="rounded-lg bg-[#141418] border border-[#32323b] px-2 py-1 text-[10.5px] text-white font-bold outline-none">' +
              ['5m', '15m', '1h', '4h'].map(function (t) { return '<option value="' + t + '"' + (a.tf === t ? ' selected' : '') + '>' + t.toUpperCase() + '</option>'; }).join('') +
            '</select>' +
            '<button type="button" id="eq-tgp-btn-dna" class="px-2.5 py-1 rounded-xl bg-[#141418] border border-[#32323b] text-white font-bold text-[10.5px]">🧬 DNA</button>' +
            '<button type="button" id="eq-tgp-btn-master" class="px-2.5 py-1 rounded-xl bg-[#141418] border border-[#32323b] text-white font-bold text-[10.5px]">🌐 Mestre</button>' +
            '<a href="./chart.html?symbol=' + encodeURIComponent(a.symbol) + '&tf=' + encodeURIComponent(a.tf) + '" class="px-2.5 py-1 rounded-xl bg-[#141418] border border-[#32323b] text-white font-bold text-[10.5px]">📈 Chart</a>' +
            '<button type="button" id="eq-tgp-btn-order" class="px-3 py-1 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold text-[10.5px]">🚀 Ordem</button>' +
          '</div>' +
        '</div>' +
        tabsHtml +
      '</div>' +
      '<div class="flex-1 overflow-y-auto clean-scroll p-3.5 sm:p-4">' + bodyContent + '</div>';

    bindModalEvents(box);
  }

  function bindModalEvents(box) {
    Array.prototype.forEach.call(box.querySelectorAll('[data-tgp-mclose]'), function (b) {
      b.onclick = function () { STATE.modal.open = false; renderForensicModal(); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-tgp-mtab]'), function (b) {
      b.onclick = function () { STATE.modal.tab = b.getAttribute('data-tgp-mtab'); renderForensicModal(); };
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-missed-flt]'), function (b) {
      b.onclick = function () { STATE.modal.missedFilter = b.getAttribute('data-missed-flt'); renderForensicModal(); };
    });

    var tfSel = box.querySelector('#eq-tgp-modal-tf');
    if (tfSel) {
      tfSel.onchange = function () { openTradeAnalysis(STATE.modal.tradeRec || STATE.modal.symbol, tfSel.value); };
    }

    Array.prototype.forEach.call(box.querySelectorAll('[data-curate-entry]'), function (b) {
      b.onclick = function () {
        var tr = STATE.modal.tradeRec, ea = STATE.modal.analysis && STATE.modal.analysis.entryAutopsy;
        if (!tr || !ea) return;
        curateForensicSample({
          id: tr.uid,
          symbol: tr.symbol,
          tf: STATE.modal.tf,
          timeSec: tr.openedSec || ea.candleTimeSec,
          price: tr.entry || ea.candlePrice,
          mfePct: tr.mfePct,
          maePct: tr.maePct,
          netPct: tr.netPct,
          note: tr.setupTag + ' (' + tr.reason + ')',
          vec16: ea.vec16
        }, b.getAttribute('data-curate-entry'));
      };
    });

    Array.prototype.forEach.call(box.querySelectorAll('[data-curate-missed]'), function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-curate-missed');
        var mode = b.getAttribute('data-curate-mode');
        var ev = (STATE.modal.analysis && STATE.modal.analysis.missedEvents || []).find(function (x) { return x.id === id; });
        if (!ev) return;
        curateForensicSample({
          id: ev.id,
          symbol: STATE.modal.symbol,
          tf: STATE.modal.tf,
          timeSec: ev.timeSec,
          price: ev.price,
          mfePct: ev.upSpotPct,
          maePct: ev.dnSpotPct,
          netPct: mode === 'TRAP_VETO' ? -ev.dnSpotPct : (ev.upSpotPct * 0.68),
          note: 'Onda Forense ' + STATE.modal.symbol,
          vec16: ev.vec16
        }, mode);
      };
    });

    Array.prototype.forEach.call(box.querySelectorAll('[data-curate-exec]'), function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-curate-exec');
        var mode = b.getAttribute('data-curate-mode');
        var ex = (STATE.modal.analysis && STATE.modal.analysis.execTrades || []).find(function (x) { return x.id === id; });
        if (!ex) return;
        curateForensicSample({
          id: ex.id,
          symbol: STATE.modal.symbol,
          tf: STATE.modal.tf,
          timeSec: ex.entryTime,
          price: ex.entryPrice,
          mfePct: ex.mfePct,
          maePct: ex.maePct,
          netPct: ex.netPct,
          note: ex.reason,
          vec16: ex.vec16
        }, mode);
      };
    });

    Array.prototype.forEach.call(box.querySelectorAll('[data-del-curated]'), function (b) {
      b.onclick = function () {
        curateForensicSample({ id: b.getAttribute('data-del-curated') }, 'NOISE_DELETE');
      };
    });

    var btnRetrain = box.querySelector('#eq-tgp-btn-retrain16');
    if (btnRetrain) btnRetrain.onclick = retrainBrainFromCuratedModal;

    var btnDna = box.querySelector('#eq-tgp-btn-dna');
    if (btnDna) {
      btnDna.onclick = function () {
        var eng = root.EncryptosBacktestEngine, a = STATE.modal.analysis;
        if (!eng || !a || !a.best || typeof eng.refineStrategyDna !== 'function') {
          toast('Motor DNA indisponível nesta página.', 'warn');
          return;
        }
        var ref = eng.refineStrategyDna(a.best, a.features, a.symbol, { leverage: a.leverage, totalCostPct: ROUNDTRIP_COST });
        if (ref && ref.refined && typeof eng.saveStrategyToVault === 'function') {
          eng.saveStrategyToVault(ref.refined, a.symbol, a.tf);
          toast('🧬 DNA refinado e salvo no Cofre Global!', 'ok');
        } else {
          toast('🧬 Estratégia atual já está no pico de assertividade OOS.', 'ok');
        }
      };
    }

    var btnMaster = box.querySelector('#eq-tgp-btn-master');
    if (btnMaster) {
      btnMaster.onclick = function () {
        var eng = root.EncryptosBacktestEngine, a = STATE.modal.analysis;
        if (eng && a && a.best && typeof eng.setGlobalPanelStrategy === 'function') {
          eng.setGlobalPanelStrategy(a.best, a.symbol, a.tf);
          toast('🌐 Definida como Estratégia Mestre Global!', 'ok');
        }
      };
    }

    var btnOrder = box.querySelector('#eq-tgp-btn-order');
    if (btnOrder) {
      btnOrder.onclick = async function () {
        var a = STATE.modal.analysis;
        if (!a || btnOrder.disabled) return;
        var px = Number(a.telemetry?.livePrice);
        if (!Number.isFinite(px) || px <= 0) return toast('Sem preço confirmado para a simulação.', 'warn');
        var payload = {
          symbol: a.symbol,
          tf: a.tf,
          side: 'LONG',
          entry: px,
          stop: Number((px * 0.975).toPrecision(7)),
          liq1: Number((px * 1.022).toPrecision(7)),
          liq2: Number((px * 1.045).toPrecision(7)),
          target: Number((px * 1.085).toPrecision(7)),
          leverage: a.leverage,
          stopMode: 'STRUCTURAL',
          beTriggerPct: 5,
          strategyName: a.strategyName,
          ts: Date.now()
        };
        if (typeof root.EncryptosPaperTelegram?.openPaperPosition !== 'function') {
          return toast('Executor Paper indisponível. Nenhuma ordem enviada.', 'warn');
        }
        btnOrder.disabled = true;
        try {
          const result = await root.EncryptosPaperTelegram.openPaperPosition(payload, { manual: true, source: 'ForensicModal' });
          if (result?.ok === true) toast(a.symbol + ' · abertura Paper confirmada.', 'ok');
          else toast(a.symbol + ' · ' + (result?.reason || 'Abertura sem confirmação do executor.'), 'warn');
        } catch (_) {
          toast('Sem confirmação de abertura. Confira o Ledger antes de repetir.', 'warn');
        } finally {
          btnOrder.disabled = false;
        }
        renderWidget();
      };
    }
  }

  /* =========================================================================
   * 7. RENDERIZAÇÃO DO CARD ESCADA 0-4 (FIEL AO PRINT 2 + LINHAS CLICÁVEIS)
   * ========================================================================= */
  function renderTradeRowHtml(t) {
    var roe = Number(t.roePct), mfe = Number(t.mfePct);
    var roeCls = roe >= 20 ? 'sem-great' : (roe > 0 ? 'sem-good' : (roe < 0 ? 'sem-bad' : 'sem-neutral'));
    var icon = t.isOpen ? '🌊' : (/DESK/i.test(t.reason) ? '🎛️' : (/RESET/i.test(t.reason) ? '⚠️' : (roe > 0 ? '🟢' : '🔴')));
    var cur = STATE.curation.approvedById && STATE.curation.approvedById[t.uid];
    var curBadge = cur ? '<span class="px-1.5 py-0.5 rounded badge-great text-[9px] font-extrabold">' + esc(cur.status) + '</span>' : '';
    var tgStatus = String(t.telegramEntryStatus || 'untracked');
    var tgLabels = {
      sent: ['TG ENVIADO', 'badge-great'], failed: ['TG FALHOU', 'badge-bad'],
      disabled: ['TG DESATIVADO', 'badge-neutral'], deduped: ['TG DUPLICADO', 'badge-warn'],
      pending: ['TG PENDENTE', 'badge-warn'], not_applicable: ['SEM TELEGRAM', 'badge-neutral'],
      untracked: ['TG NÃO RASTREADO', 'badge-neutral']
    };
    var tgMeta = tgLabels[tgStatus] || tgLabels.untracked;
    var originBadge = '<span class="px-1.5 py-0.5 rounded border border-[#32323b] bg-[#141418] text-[#b7c0cc] text-[9px] font-bold">' + esc(t.originBadge || 'Origem não identificada') + '</span>';
    var tgBadge = '<span class="px-1.5 py-0.5 rounded ' + tgMeta[1] + ' text-[9px] font-extrabold">' + tgMeta[0] + '</span>';
    var ladderBar = t.isOpen
      ? '<div class="flex items-center gap-1 mt-1.5">' +
          [0, 1, 2, 3, 4].map(function (st) { return '<div class="h-1 flex-1 rounded-full ' + (t.ladderStep >= st ? 'bg-[#00ff88]' : 'bg-[#23232b]') + '"></div>'; }).join('') +
          '<span class="text-[9.5px] text-[#8a8a95] ml-1">Escada ' + t.ladderStep + '/4 · Ent $' + fmtPx(t.entry) + '</span>' +
        '</div>' : '';
    var closeBtn = t.isOpen
      ? '<button type="button" data-tgp-close-pos="' + esc(t.uid) + '" class="px-2 py-0.5 rounded-lg bg-[#1c1c24] hover:bg-[#ff1e42] text-[#d4d4d8] hover:text-white border border-[#32323b] text-[9.5px] font-extrabold">✕ Fechar</button>'
      : '';
    return '<div data-tgp-open-forensic="' + esc(t.uid) + '" class="group cursor-pointer rounded-xl bg-[#070709] hover:bg-[#111116] border border-[#22222a] hover:border-[#3b3b48] px-3 py-2.5 transition">' +
      '<div class="flex items-center justify-between gap-2 flex-wrap">' +
        '<div class="flex items-center gap-1.5 min-w-0 flex-wrap text-[11px]">' +
          '<strong class="text-white font-extrabold group-hover:underline">' + esc(t.symbol) + '</strong>' +
          '<span class="text-[#8a8a95]">' + esc(t.side) + ' • ' + esc(t.subBotId) + '</span><span>' + icon + '</span>' +
          '<span class="text-[#d4d4d8] truncate max-w-[190px] sm:max-w-[320px]">' + esc(t.reason) + '</span>' +
        '</div>' +
        '<div class="flex items-center gap-2 tabular-nums text-[11px]">' +
          '<span class="text-[#8a8a95]">MFE +' + (Number.isFinite(mfe) ? mfe.toFixed(1) : '0.0') + '%</span>' +
          '<strong class="' + roeCls + '">' + fmtSigned(Number.isFinite(roe) ? roe : 0, 1, '% ROE') + '</strong>' + closeBtn +
        '</div>' +
      '</div>' +
      '<div class="flex flex-wrap gap-1.5 mt-1">' + originBadge + tgBadge + curBadge + '</div>' +
      '<div class="mt-1 text-right"><span class="px-1.5 py-0.5 rounded-md bg-[#141418] border border-[#2e2e38] text-[9.5px] text-[#a1a1aa] font-bold">🔬 Análise</span></div>' +
      ladderBar +
    '</div>';
  }


  function finiteStat(value) {
    if (value === null || value === undefined || value === '') return null;
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function getExitCaptureStats(trades) {
    var totals = { count: 0, captureTotal: 0, givebackTotal: 0 };
    var byStrategy = {
      E1: { count: 0, captureTotal: 0, givebackTotal: 0 },
      E2: { count: 0, captureTotal: 0, givebackTotal: 0 },
      E3: { count: 0, captureTotal: 0, givebackTotal: 0 }
    };

    (Array.isArray(trades) ? trades : []).forEach(function (trade) {
      if (!trade || trade.isOpen) return;
      var mfe = finiteStat(trade.mfePct);
      var netSpotPct = finiteStat(trade.netPct);
      if (netSpotPct === null) {
        var netUsd = finiteStat(trade.netUsd);
        var notional = finiteStat(trade.notional);
        var roePct = finiteStat(trade.roePct);
        var leverage = finiteStat(trade.leverage);
        if (netUsd !== null && notional !== null && notional > 0) {
          netSpotPct = (netUsd / notional) * 100;
        } else if (roePct !== null && leverage !== null && leverage > 0) {
          netSpotPct = roePct / leverage;
        }
      }
      if (mfe === null || mfe <= 0 || netSpotPct === null) return;

      var capturePct = (netSpotPct / mfe) * 100;
      var givebackPct = mfe - netSpotPct;
      totals.count += 1;
      totals.captureTotal += capturePct;
      totals.givebackTotal += givebackPct;

      var key = String(trade.strategyKey || '').toUpperCase();
      if (byStrategy[key]) {
        byStrategy[key].count += 1;
        byStrategy[key].captureTotal += capturePct;
        byStrategy[key].givebackTotal += givebackPct;
      }
    });

    Object.keys(byStrategy).forEach(function (key) {
      var row = byStrategy[key];
      row.averageCapturePct = row.count ? row.captureTotal / row.count : null;
      row.averageGivebackPct = row.count ? row.givebackTotal / row.count : null;
      delete row.captureTotal;
      delete row.givebackTotal;
    });

    return {
      count: totals.count,
      averageCapturePct: totals.count ? totals.captureTotal / totals.count : null,
      averageGivebackPct: totals.count ? totals.givebackTotal / totals.count : null,
      byStrategy: byStrategy
    };
  }

  function getAccountPerformanceStats() {
    var account = null;
    try {
      if (root && typeof root.getUnifiedPaperAccountSnapshot === 'function') {
        account = root.getUnifiedPaperAccountSnapshot();
      }
    } catch (_) {}
    account = account && typeof account === 'object' ? account : {};
    var allClosed = Array.isArray(account.closedTrades) ? account.closedTrades : [];
    var exitCapture = getExitCaptureStats(allClosed);
    var known = allClosed.filter(function (trade) {
      return trade && finiteStat(trade.netUsd) !== null;
    });
    var wins = known.filter(function (trade) { return Number(trade.netUsd) > 0.005; });
    var losses = known.filter(function (trade) { return Number(trade.netUsd) < -0.005; });
    var breakeven = known.length - wins.length - losses.length;
    var netClosed = known.reduce(function (sum, trade) { return sum + Number(trade.netUsd); }, 0);
    var grossWins = wins.reduce(function (sum, trade) { return sum + Number(trade.netUsd); }, 0);
    var grossLosses = Math.abs(losses.reduce(function (sum, trade) { return sum + Number(trade.netUsd); }, 0));
    var profitFactor = grossLosses > 0 ? grossWins / grossLosses : (grossWins > 0 ? Infinity : null);
    var avgWin = wins.length ? grossWins / wins.length : null;
    var avgLoss = losses.length
      ? losses.reduce(function (sum, trade) { return sum + Number(trade.netUsd); }, 0) / losses.length
      : null;

    // Rebuild peak-to-trough drawdown from closed trades with a known net P&L.
    var ordered = known.slice().sort(function (a, b) {
      return (Number(a.closedAtMs) || 0) - (Number(b.closedAtMs) || 0);
    });
    var realizedCurve = 0, realizedPeak = 0, maxDrawdown = 0;
    ordered.forEach(function (trade) {
      realizedCurve += Number(trade.netUsd);
      realizedPeak = Math.max(realizedPeak, realizedCurve);
      maxDrawdown = Math.max(maxDrawdown, realizedPeak - realizedCurve);
    });

    var openPositions = Array.isArray(account.openPositions) ? account.openPositions : [];
    var allOpenPnlReady = !openPositions.length || openPositions.every(function (position) {
      return position && position.pnlReady === true;
    });
    var radarTrades = known.filter(function (trade) { return trade.source === 'PAPER_RADAR'; });
    var terminalTrades = known.filter(function (trade) { return trade.source === 'PAPER_TERMINAL'; });
    var sumNet = function (trades) {
      return trades.length ? trades.reduce(function (sum, trade) { return sum + Number(trade.netUsd); }, 0) : null;
    };

    return {
      closedCount: known.length,
      totalClosedCount: finiteStat(account.closedCount) === null ? allClosed.length : Number(account.closedCount),
      unknownClosedCount: Math.max(0, allClosed.length - known.length),
      wins: wins.length,
      losses: losses.length,
      breakeven: breakeven,
      winRate: known.length ? (wins.length / known.length) * 100 : null,
      netClosedUsd: known.length ? netClosed : null,
      profitFactor: profitFactor,
      avgWinUsd: avgWin,
      avgLossUsd: avgLoss,
      maxDrawdownUsd: known.length ? -maxDrawdown : null,
      unrealizedPnlUsd: allOpenPnlReady ? finiteStat(account.unrealizedPnl) : null,
      openCount: openPositions.length,
      totalEquityUsd: finiteStat(account.totalEquity),
      dailyPnlUsd: finiteStat(account.dailyPnl),
      dailyPnlPct: finiteStat(account.dailyPnlPct),
      radarNetClosedUsd: sumNet(radarTrades),
      radarClosedCount: radarTrades.length,
      terminalNetClosedUsd: sumNet(terminalTrades),
      terminalClosedCount: terminalTrades.length,
      exitCaptureCount: exitCapture.count,
      averageMfeCapturePct: exitCapture.averageCapturePct,
      averageMfeGivebackPct: exitCapture.averageGivebackPct,
      exitCaptureByStrategy: exitCapture.byStrategy
    };
  }

  function formatPerformanceMoney(value, withSign) {
    var number = finiteStat(value);
    if (number === null) return '—';
    var sign = withSign ? (number > 0 ? '+' : (number < 0 ? '−' : '')) : '';
    return sign + '$' + Math.abs(number).toFixed(2);
  }

  function formatPerformancePct(value, withSign) {
    var number = finiteStat(value);
    if (number === null) return '—';
    var sign = withSign ? (number > 0 ? '+' : (number < 0 ? '−' : '')) : '';
    return sign + Math.abs(number).toFixed(1) + '%';
  }

  function renderPerformanceDashboardHtml() {
    var stats = getAccountPerformanceStats();
    var tone = function (value) {
      return value === null ? 'sem-neutral' : (value > 0.005 ? 'sem-great' : (value < -0.005 ? 'sem-bad' : 'sem-neutral'));
    };
    var profitFactor = stats.profitFactor === null
      ? '—'
      : (stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2) + 'x');
    var winRate = stats.winRate === null ? '—' : stats.winRate.toFixed(1) + '%';
    var dailyNote = stats.dailyPnlPct === null
      ? 'Variação do dia indisponível'
      : 'Variação do dia: ' + stats.dailyPnlPct.toFixed(2) + '%';
    var openNote = stats.openCount + ' posição(ões) · P&L ' +
      (stats.unrealizedPnlUsd === null ? 'incompleto' : 'marcado a mercado');
    var closedNote = stats.closedCount + ' trade(s) com P&L líquido' +
      (stats.unknownClosedCount ? ' · ' + stats.unknownClosedCount + ' sem P&L auditável' : '');
    var cards = [
      ['P&L líquido realizado', formatPerformanceMoney(stats.netClosedUsd, true), closedNote, tone(stats.netClosedUsd)],
      ['P&L em aberto', formatPerformanceMoney(stats.unrealizedPnlUsd, true), openNote, tone(stats.unrealizedPnlUsd)],
      ['Patrimônio total', formatPerformanceMoney(stats.totalEquityUsd, false), 'Radar + Paper Terminal · conta unificada', 'sem-neutral'],
      ['P&L do dia', formatPerformanceMoney(stats.dailyPnlUsd, true), dailyNote, tone(stats.dailyPnlUsd)],
      ['Posições abertas', String(stats.openCount), 'Radar + Terminal · posições ao vivo', 'sem-neutral'],
      ['Taxa de acerto', winRate, stats.wins + ' gains · ' + stats.losses + ' perdas · ' + stats.breakeven + ' BE', 'sem-neutral'],
      ['Profit Factor', profitFactor, 'Ganhos líquidos ÷ perdas líquidas', 'sem-neutral'],
      ['Média por gain', formatPerformanceMoney(stats.avgWinUsd, false), stats.wins + ' trade(s) vencedores', 'sem-great'],
      ['Média por loss', formatPerformanceMoney(stats.avgLossUsd, true), stats.losses + ' trade(s) perdedores', 'sem-bad'],
      ['DD máx. realizado', formatPerformanceMoney(stats.maxDrawdownUsd, true), 'Pico a fundo · histórico com P&L conhecido', 'sem-bad'],
      ['Captura média do MFE', formatPerformancePct(stats.averageMfeCapturePct, true), stats.exitCaptureCount + ' trade(s) · retorno spot líquido ÷ MFE', 'sem-neutral'],
      ['Devolução média do pico', formatPerformancePct(stats.averageMfeGivebackPct, true), 'MFE − retorno spot líquido · pontos percentuais', 'sem-neutral']
    ];
    var cardsHtml = cards.map(function (card) {
      return '<div class="rounded-xl bg-[#070709] border border-[#22222a] px-3 py-2.5 min-w-0">' +
        '<div class="text-[9px] uppercase tracking-wide text-[#8a8a95] truncate">' + esc(card[0]) + '</div>' +
        '<strong class="block mt-1 text-sm sm:text-base font-extrabold tabular-nums ' + card[3] + '">' + esc(card[1]) + '</strong>' +
        '<div class="mt-1 text-[9px] text-[#71717a] leading-snug">' + esc(card[2]) + '</div>' +
      '</div>';
    }).join('');
    var radar = stats.radarClosedCount
      ? formatPerformanceMoney(stats.radarNetClosedUsd, true) + ' (' + stats.radarClosedCount + ')'
      : '— (0)';
    var terminal = stats.terminalClosedCount
      ? formatPerformanceMoney(stats.terminalNetClosedUsd, true) + ' (' + stats.terminalClosedCount + ')'
      : '— (0)';
    var captureByStrategy = ['E1', 'E2', 'E3'].map(function (key) {
      var row = stats.exitCaptureByStrategy[key];
      return key + ': ' + (row.count
        ? formatPerformancePct(row.averageCapturePct, true) + ' (n=' + row.count + ')'
        : '— (n=0)');
    }).join(' · ');

    return '<section class="rounded-2xl bg-[#0a0a0d] border border-[#282832] p-3 space-y-2.5">' +
      '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<div><strong class="text-[11px] sm:text-xs text-white">📊 Painel de Lucros &amp; Perdas</strong>' +
        '<div class="text-[9.5px] text-[#8a8a95]">Conta unificada · números líquidos pós-custos · sem duplicar Radar/Terminal</div></div>' +
        '<span class="text-[9px] text-[#71717a]">Atualização ao vivo</span>' +
      '</div>' +
      '<div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2">' + cardsHtml + '</div>' +
      '<div class="text-[9.5px] text-[#8a8a95] border-t border-[#22222a] pt-2">Por origem · <span class="text-[#d4d4d8]">Radar: ' + esc(radar) +
        '</span> · <span class="text-[#d4d4d8]">Terminal: ' + esc(terminal) + '</span></div>' +
      '<div class="text-[9.5px] text-[#8a8a95]">Captura do MFE por estratégia · <span class="text-[#d4d4d8]">' + esc(captureByStrategy) +
        '</span></div>' +
      '<div class="text-[9px] text-[#71717a]">Métrica em retorno spot líquido: Cloud ROE ÷ alavancagem quando necessário; nenhum ROE é convertido em USD.</div>' +
    '</section>';
  }

  function refreshPerformanceDashboard() {
    var container = typeof document !== 'undefined'
      ? document.getElementById('eq-tgp-performance-dashboard')
      : null;
    if (container) container.innerHTML = renderPerformanceDashboardHtml();
  }

  function renderWidget() {
    var host = document.getElementById(WIDGET_ID);
    if (!host) return;

    var cloudOpen = getCloudOpenTrades();
    var localOpen = getLocalOpenTrades();
    var closedAll = getClosedTradesUnified();
    var status = paperStatus();
    var paused = status.paused;
    var cloudEnabled = status.active;
    var workerTs = num(STATE.cloudRadar && STATE.cloudRadar.ts, 0);
    var workerAgeSec = workerTs > 0 ? Math.max(0, Math.round((Date.now() - workerTs) / 1000)) : null;
    var workerOnline = workerAgeSec !== null && workerAgeSec <= 120;
    var workerStatusLabel = workerAgeSec === null ? 'WORKER SEM HEARTBEAT' : (workerOnline ? 'WORKER ONLINE · ' + workerAgeSec + 's' : 'WORKER SEM ATUALIZAÇÃO · ' + workerAgeSec + 's');
    var entryTf = String((STATE.cloudConfig && STATE.cloudConfig.entryTf) || '5m');
    var minPhase = String((STATE.cloudConfig && STATE.cloudConfig.minPhase) || 'F3');
    var btcPill = (typeof document !== 'undefined' && document.getElementById('btc-regime-pill') && document.getElementById('btc-regime-pill').textContent) || 'Mercado lateral';

    var historyFiltered = closedAll.filter(function (t) {
      if (STATE.historyFilter === 'telegram') return t.telegramEntryStatus === 'sent';
      if (STATE.historyFilter === 'cloud') return t.origin === 'CLOUD_CLOSED';
      if (STATE.historyFilter === 'local') return t.origin === 'LOCAL_CLOSED';
      return true;
    });
    var pageSize = 8;
    var totalPages = Math.max(1, Math.ceil(historyFiltered.length / pageSize));
    STATE.closedPage = Math.max(0, Math.min(Number(STATE.closedPage) || 0, totalPages - 1));
    var activeList = STATE.activeTab === 'cloud'
      ? cloudOpen
      : (STATE.activeTab === 'paper' ? localOpen : historyFiltered.slice(STATE.closedPage * pageSize, (STATE.closedPage + 1) * pageSize));
    var rowsHtml = activeList.length
      ? activeList.map(renderTradeRowHtml).join('')
      : '<div class="rounded-xl bg-[#070709] border border-[#22222a] p-4 text-center text-[11px] text-[#8a8a95]">' +
          (STATE.activeTab === 'cloud' ? 'Nenhuma posição aberta na Nuvem 24/7 neste instante.' :
            (STATE.activeTab === 'paper' ? 'Nenhuma posição aberta no Paper Bot Radar / Terminal agora.' : 'Nenhum resultado para este filtro.')) +
        '</div>';
    var historyControls = '';
    if (STATE.activeTab === 'closed') {
      var cloudCount = closedAll.filter(function (t) { return t.origin === 'CLOUD_CLOSED'; }).length;
      var localCount = closedAll.filter(function (t) { return t.origin === 'LOCAL_CLOSED'; }).length;
      var telegramCount = closedAll.filter(function (t) { return t.telegramEntryStatus === 'sent'; }).length;
      var from = historyFiltered.length ? STATE.closedPage * pageSize + 1 : 0;
      var to = Math.min(historyFiltered.length, (STATE.closedPage + 1) * pageSize);
      historyControls =
        '<div class="flex flex-wrap items-center justify-between gap-2 text-[10px]">' +
          '<select id="eq-tgp-history-filter" class="px-2 py-1.5 rounded-lg bg-[#141418] border border-[#32323b] text-[#e4e4e7]">' +
            '<option value="all" ' + (STATE.historyFilter === 'all' ? 'selected' : '') + '>Todos (' + closedAll.length + ')</option>' +
            '<option value="telegram" ' + (STATE.historyFilter === 'telegram' ? 'selected' : '') + '>TG enviado (' + telegramCount + ')</option>' +
            '<option value="cloud" ' + (STATE.historyFilter === 'cloud' ? 'selected' : '') + '>Nuvem (' + cloudCount + ')</option>' +
            '<option value="local" ' + (STATE.historyFilter === 'local' ? 'selected' : '') + '>Locais (' + localCount + ')</option>' +
          '</select>' +
          '<div class="flex items-center gap-2">' +
            '<span class="text-[#8a8a95]">Página ' + (STATE.closedPage + 1) + '/' + totalPages + ' · ' + from + '–' + to + ' de ' + historyFiltered.length + '</span>' +
            '<button id="eq-tgp-history-prev" type="button" ' + (STATE.closedPage <= 0 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-[#32323b] bg-[#141418] text-[#e4e4e7] disabled:opacity-30">‹</button>' +
            '<button id="eq-tgp-history-next" type="button" ' + (STATE.closedPage >= totalPages - 1 ? 'disabled' : '') + ' class="px-2 py-1 rounded-lg border border-[#32323b] bg-[#141418] text-[#e4e4e7] disabled:opacity-30">›</button>' +
          '</div>' +
        '</div>';
    }
    var tabCls = function (tKey) {
      return STATE.activeTab === tKey
        ? 'px-3 py-1.5 rounded-xl bg-white text-[#050506] font-extrabold text-[11px]'
        : 'px-3 py-1.5 rounded-xl bg-[#141418] text-[#d4d4d8] border border-[#2a2a33] font-bold text-[11px] hover:border-[#3e3e4a]';
    };

    host.innerHTML =
      '<section class="bg-[#0c0c0e] border border-[#25252e] rounded-2xl p-3.5 sm:p-4 space-y-3 font-mono my-3">' +
        '<div class="flex flex-wrap items-start justify-between gap-2">' +
          '<div class="space-y-1">' +
            '<div class="flex items-center gap-2 flex-wrap">' +
              '<strong class="text-xs sm:text-sm text-white font-extrabold">🤖 RADAR / PAPER BOT 24/7 — CONTA OPERACIONAL</strong>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (cloudEnabled ? 'badge-great' : 'badge-warn') + '">' +
                ('Paper · ' + status.label) +
              '</span>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (workerOnline ? 'badge-great' : 'badge-warn') + '">' + esc(workerStatusLabel) + '</span>' +
            '</div>' +
            '<div class="text-[10.5px] text-[#8a8a95]">' +
              'BTC Mestre: <span class="text-[#d4d4d8]">' + esc(btcPill) + '</span> • Filtro Raiz: <strong class="text-white">TF ' + esc(entryTf) + ' / ≥ ' + esc(minPhase) + '</strong> • Custos 0,15% incluídos' +
            '</div>' +
            '<div class="text-[9.5px] text-[#71717a]">Nuvem 24/7 = worker externo com análise e posições em Firebase. Radar + Terminal local = simulador desta sessão do navegador.</div>' +
          '</div>' +
        '</div>' +
        '<div id="eq-tgp-performance-dashboard">' + renderPerformanceDashboardHtml() + '</div>' +

        '<div class="flex flex-wrap items-center gap-1.5 text-[11px]">' +
          '<button type="button" id="eq-tgp-btn-pause" class="px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] text-white font-bold">' + (!status.confirmed ? 'Atualizar estado' : paused ? 'Retomar Paper' : 'Pausar Paper') + '</button>' +
          '<button type="button" id="eq-tgp-btn-ping" class="px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] text-[#e4e4e7] font-bold">📡 Ping TG</button>' +
          '<button type="button" id="eq-tgp-btn-sync" class="px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] text-white font-bold">' + (STATE.syncing ? '⏳ Sync...' : '↻ Sync') + '</button>' +
          '<a href="./desk.html" class="px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] text-[#e4e4e7] font-bold">🎛️ Desk</a>' +
          '<a href="./signals-db.html" class="px-2.5 py-1.5 rounded-xl bg-[#141418] hover:bg-[#1c1c22] border border-[#32323b] text-[#e4e4e7] font-bold">🗄️ Sinais DB</a>' +
          '<button type="button" id="eq-tgp-btn-collapse" class="px-2.5 py-1.5 rounded-xl bg-[#141418] border border-[#2a2a33] text-[#8a8a95] hover:text-white font-bold">' + (STATE.collapsed ? '▾' : '✕') + '</button>' +
        '</div>' +

        (STATE.collapsed ? '' : (
          '<div class="space-y-2.5 pt-1 border-t border-[#1e1e26]">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
              '<div class="flex flex-wrap items-center gap-1.5">' +
                '<button type="button" id="eq-tgp-tab-cloud" class="' + tabCls('cloud') + '">☁️ Nuvem 24/7 (' + cloudOpen.length + ')</button>' +
                '<button type="button" id="eq-tgp-tab-paper" class="' + tabCls('paper') + '">🛡️ Radar + Terminal local (' + localOpen.length + ')</button>' +
                '<button type="button" id="eq-tgp-tab-closed" class="' + tabCls('closed') + '">📊 Últimos Fechados (' + closedAll.length + ')</button>' +
              '</div>' +
              '<button type="button" id="eq-tgp-btn-zero" class="px-2.5 py-1 rounded-xl badge-bad text-[10.5px] font-extrabold">' +
                (STATE.activeTab === 'paper' ? '✕ Zerar Local' : '✕ Zerar Nuvem') +
              '</button>' +
            '</div>' +
            historyControls +
            '<div class="space-y-1.5 max-h-[480px] overflow-y-auto clean-scroll pr-0.5">' + rowsHtml + '</div>' +
          '</div>'
        )) +
      '</section>';

    var bPause = document.getElementById('eq-tgp-btn-pause'); if (bPause) bPause.onclick = togglePauseCloudBot;
    var bPing = document.getElementById('eq-tgp-btn-ping'); if (bPing) bPing.onclick = pingCloudBot;
    var bSync = document.getElementById('eq-tgp-btn-sync'); if (bSync) bSync.onclick = function () { syncAllCloudAndLocal(true); };
    var bCol = document.getElementById('eq-tgp-btn-collapse'); if (bCol) bCol.onclick = function () { STATE.collapsed = !STATE.collapsed; renderWidget(); };

    var tCloud = document.getElementById('eq-tgp-tab-cloud'); if (tCloud) tCloud.onclick = function () { STATE.activeTab = 'cloud'; renderWidget(); };
    var tPaper = document.getElementById('eq-tgp-tab-paper'); if (tPaper) tPaper.onclick = function () { STATE.activeTab = 'paper'; renderWidget(); };
    var tClosed = document.getElementById('eq-tgp-tab-closed'); if (tClosed) tClosed.onclick = function () { STATE.activeTab = 'closed'; STATE.closedPage = 0; renderWidget(); };
    var historyFilter = document.getElementById('eq-tgp-history-filter'); if (historyFilter) historyFilter.onchange = function () { STATE.historyFilter = historyFilter.value || 'all'; STATE.closedPage = 0; renderWidget(); };
    var historyPrev = document.getElementById('eq-tgp-history-prev'); if (historyPrev) historyPrev.onclick = function () { STATE.closedPage = Math.max(0, STATE.closedPage - 1); renderWidget(); };
    var historyNext = document.getElementById('eq-tgp-history-next'); if (historyNext) historyNext.onclick = function () { STATE.closedPage += 1; renderWidget(); };
    var bZero = document.getElementById('eq-tgp-btn-zero'); if (bZero) bZero.onclick = askZeroAction;

    var allMap = {};
    cloudOpen.concat(localOpen).concat(closedAll).forEach(function (t) { allMap[t.uid] = t; });

    Array.prototype.forEach.call(host.querySelectorAll('[data-tgp-close-pos]'), function (btn) {
      btn.onclick = function (ev) {
        ev.stopPropagation();
        var rec = allMap[btn.getAttribute('data-tgp-close-pos')];
        if (rec) closeSinglePosition(rec);
      };
    });

    Array.prototype.forEach.call(host.querySelectorAll('[data-tgp-open-forensic]'), function (row) {
      row.onclick = function () {
        var rec = allMap[row.getAttribute('data-tgp-open-forensic')];
        if (rec) openTradeAnalysis(rec);
      };
    });
  }

  /* =========================================================================
   * 8. MONTAGEM NO DOM (INDEX.HTML / VIEW-RISK) & PONTE DE CLIQUE GLOBAL
   * ========================================================================= */
  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '@media (max-width:1023px){#' + MODAL_ID + ' select,#' + MODAL_ID + ' input{font-size:16px !important;}}';
    document.head.appendChild(st);
  }

  function findOrCreateHost() {
    if (typeof document === 'undefined' || !document.body) return null;
    var viewRisk = document.getElementById('view-risk');
    if (!viewRisk) return null;
    var existing = document.getElementById(WIDGET_ID) ||
      document.getElementById('eq-bt-tg-paper-host') ||
      document.getElementById('bt-telegram-paper-host');
    if (existing) {
      existing.id = WIDGET_ID;
      if (existing.parentNode !== viewRisk) viewRisk.insertBefore(existing, viewRisk.firstChild);
      return existing;
    }
    var host = document.createElement('div');
    host.id = WIDGET_ID;
    viewRisk.insertBefore(host, viewRisk.firstChild);
    return host;
  }

  function ensureDomMounted() {
    if (typeof document === 'undefined' || !document.body) return;
    injectStyles();
    findOrCreateHost();

    if (!document.getElementById(MODAL_ID)) {
      var m = document.createElement('div');
      m.id = MODAL_ID;
      m.className = 'hidden fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-1.5 sm:p-4 font-mono';
      m.innerHTML =
        '<div id="eq-tgp-modal-inner" class="w-full max-w-3xl max-h-[92dvh] bg-[#0c0c0e] border border-[#32323b] rounded-2xl flex flex-col overflow-hidden shadow-2xl"></div>';
      m.addEventListener('click', function (ev) {
        if (ev.target === m) { STATE.modal.open = false; renderForensicModal(); }
      });
      document.body.appendChild(m);
    }

    if (!document.getElementById(CONFIRM_ID)) {
      var c = document.createElement('div');
      c.id = CONFIRM_ID;
      c.className = 'hidden fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-3 font-mono';
      c.innerHTML =
        '<div class="w-full max-w-md bg-[#0c0c0e] border border-[#32323b] rounded-2xl p-4 space-y-3 shadow-2xl text-xs">' +
          '<div class="flex items-center justify-between border-b border-[#232329] pb-2">' +
            '<strong id="eq-tgp-cfm-title" class="text-white text-sm">Confirmar</strong>' +
            '<button type="button" id="eq-tgp-cfm-x" class="w-7 h-7 rounded-lg bg-[#141418] text-[#8a8a95] hover:text-white">✕</button>' +
          '</div>' +
          '<div id="eq-tgp-cfm-body" class="text-[#d4d4d8] leading-relaxed"></div>' +
          '<div class="flex justify-end gap-2 pt-1">' +
            '<button type="button" id="eq-tgp-cfm-cancel" class="px-3.5 py-2 rounded-xl bg-[#141418] border border-[#32323b] text-[#d4d4d8] font-bold">Cancelar</button>' +
            '<button type="button" id="eq-tgp-cfm-ok" class="px-4 py-2 rounded-xl bg-[#ff1e42] text-white font-extrabold">Confirmar</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(c);
      var closeC = function () { STATE.confirmFn = null; c.classList.add('hidden'); };
      document.getElementById('eq-tgp-cfm-x').onclick = closeC;
      document.getElementById('eq-tgp-cfm-cancel').onclick = closeC;
      document.getElementById('eq-tgp-cfm-ok').onclick = function () {
        var fn = STATE.confirmFn;
        closeC();
        if (typeof fn === 'function') fn();
      };
    }
  }

  function attachTerminalJournalDelegation() {
    if (typeof document === 'undefined' || document.__eqTgpDelegated) return;
    document.__eqTgpDelegated = true;
    document.addEventListener('click', function (ev) {
      var trg = ev.target && ev.target.closest ? ev.target.closest('[data-open-trade-forensics]') : null;
      if (!trg) return;
      var sym = trg.getAttribute('data-open-trade-forensics');
      if (sym) openTradeAnalysis(sym);
    });
  }

  function boot() {
    if (typeof document === 'undefined' || !document.getElementById('view-risk')) return;
    ensureDomMounted();
    attachTerminalJournalDelegation();
    renderWidget();
    syncAllCloudAndLocal(false);

    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('eq94:eassets-data', function (ev) {
        if (ev && ev.detail) STATE.latestBatch = ev.detail;
        renderWidget();
      });
      root.addEventListener('storage', function (ev) {
        if (!ev || !ev.key || ev.key === KEYS.PAPER_LIVE || ev.key === KEYS.PAPER_LEG || ev.key === KEYS.CURATION) {
          STATE.curation = lsGet(KEYS.CURATION, STATE.curation);
          renderWidget();
        }
      });
      var accountViewRefreshTimer = null;
      ['eq5:paperbot-account-updated', 'eq5:paperbot-opened', 'eq5:paperbot-closed'].forEach(function (eventName) {
        root.addEventListener(eventName, function () {
          // The compact performance cards can refresh immediately; the full widget
          // (open/closed tabs, counters and local rows) is coalesced to avoid a DOM
          // rebuild for every individual price tick from the Paper Bot stream.
          if (eventName === 'eq5:paperbot-opened' || eventName === 'eq5:paperbot-closed') {
          }
          refreshPerformanceDashboard();
          if (accountViewRefreshTimer !== null) return;
          accountViewRefreshTimer = setTimeout(function () {
            accountViewRefreshTimer = null;
            if (typeof document !== 'undefined' && !document.hidden) renderWidget();
          }, 1000);
        });
      });
    }

    setInterval(function () {
      if (typeof document !== 'undefined' && !document.hidden) syncAllCloudAndLocal(false);
    }, 20000);
    setInterval(function () {
      if (typeof document !== 'undefined' && !document.hidden) refreshPerformanceDashboard();
    }, 2500);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  var api = {
    VERSION: VERSION,
    openTradeAnalysis: openTradeAnalysis,
    syncAllCloudAndLocal: syncAllCloudAndLocal,
    paperStatus, togglePauseCloudBot,
    workerVerdict: symbol => root.EncryptosEngineControl.workerVerdict(STATE.cloudRadar, symbol),
    workerAgentContext: symbol => root.EncryptosAgentLab?.context(STATE.cloudRadar,symbol),
    workerLiquidationContext: symbol => root.EncryptosDeskPositions?.workerLiquidationContext?.(STATE.cloudRadar,symbol) || null,
    workerSupplementalContext: symbol => root.EncryptosDeskPositions?.workerSupplementalContext?.(STATE.cloudRadar,symbol) || null,
    workerTimelineContext: symbol => root.EncryptosDeskPositions?.workerTimelineContext?.(STATE.cloudRadar,symbol) || null,
    workerSweepContext: symbol => {
      const t=STATE.cloudRadar?.sweepContext;
      const age=Date.now()-Number(t?.asOf);
      return t?.version===1&&t.mode==='OBSERVATION_ONLY'&&t.market==='BINANCE_USDM'&&age>=0&&age<=120000
        ? t.bySymbol?.[symbol] || null : null;
    },
    workerLongVerdict: symbol => {
      const api=root.EncryptosEngineControl, radar=STATE.cloudRadar;
      if(!radar) return 'Cloud · aguardando dados';
      const rows=api.currentWorkerRows(radar).filter(row=>row.side==='LONG'&&row.symbol===symbol);
      const trace=radar.scanCoverage?.bySymbol?.[symbol];
      if(!rows.length && trace?.side==='SHORT') return 'Cloud · sem parecer LONG neste ciclo';
      return api.workerVerdict({...radar,scannedQueue:rows},symbol);
    },
    workerTriggerVerdict: ({symbol,tf,side,paperTrigger}={}) => {
      const api=root.EncryptosEngineControl, radar=STATE.cloudRadar;
      const rows=api.currentWorkerRows(radar);
      const paperKlineDetail = tape => {
        if (tape?.source === 'RECOVERED_USD_M_CLOSED_WINDOW' && !tape.failure) return ' · Velas USD-M recuperadas na Binance';
        const code = tape?.repair && /^USD_M_HTTP_\d+$/.test(tape.repair) ? tape.repair : tape?.failure;
        if (/^USD_M_HTTP_\d+$/.test(code)) return ' · Binance USD-M: HTTP ' + code.slice('USD_M_HTTP_'.length);
        const labels = {
          USD_M_MARK_NOT_CURRENT:'sem preço atual confirmado',
          USD_M_CONTIGUOUS_CLOSES_MISSING:'histórico fechado com lacuna',
          USD_M_WARMUP_INCOMPLETE:'histórico inicial insuficiente',
          USD_M_INVALID_PAYLOAD:'resposta inválida do provedor',
          USD_M_FETCH_UNAVAILABLE:'provedor temporariamente indisponível',
        };
        return Object.hasOwn(labels,code) ? ' · Binance USD-M: ' + labels[code] : '';
      };
      const matching=rows.filter(r=>r.symbol===symbol&&r.tf===tf&&r.side===side);
      const pair=matching.find(r=>root.EncryptosE123Decision?.samePaperTrigger?.(paperTrigger,r.structureAudit?.paperTrigger));
      if(pair)return api.workerVerdict({...radar,scannedQueue:[pair]},symbol)+' · mesma vela/caixa/molde'+paperKlineDetail(pair.structureAudit?.paperKlines);
      const unpaired=matching[0]||rows.find(r=>r.symbol===symbol);
      const verdict=api.workerVerdict(unpaired ? {...radar,scannedQueue:[unpaired]} : radar,symbol);
      const tape=unpaired?.structureAudit?.paperKlines;
      const trace=radar?.scanCoverage?.bySymbol?.[symbol];
      if ((unpaired?.verdict === 'VETOED' && [tape?.failure,tape?.repair].includes('USD_M_HTTP_451')) ||
          (!unpaired && trace?.status === 'DATA_UNAVAILABLE' && trace.reason === 'USD_M_HTTP_451')) return verdict;
      return unpaired
        ? verdict+' · ' +
          (root.EncryptosE123Decision?.describePaperTriggerPair?.(paperTrigger,unpaired.structureAudit?.paperTrigger) || 'sem par estrutural neste ciclo')+paperKlineDetail(unpaired.structureAudit?.paperKlines)
        : verdict+(Number(radar?.ts)>0 && Date.now()-Number(radar.ts)>=0 && Date.now()-Number(radar.ts)<=120000
          ? paperKlineDetail(radar?.scanCoverage?.bySymbol?.[symbol]?.paperKlines) : '');
    },
    curateForensicSample: curateForensicSample,
    isValidCuratedSamplePayload: isValidCuratedSamplePayload,
    retrainBrainFromCuratedModal: retrainBrainFromCuratedModal,
    getCloudOpenTrades: getCloudOpenTrades,
    getPaperDay: function () {
      const ledger = getPaperLedger();
      const canonical = ledger && typeof ledger.getCachedState === 'function' ? ledger.getCachedState() : null;
      if (canonical && Number(canonical.account?.equityUsd) > 0 &&
          canonical.migrations?.browser_v1 && canonical.migrations?.cloud_v1 && canonical.daily) return {
        date: canonical.daily.date,
        count: Number(canonical.daily.tradesOpened) || 0,
        closedPnlUsd: Number(canonical.daily.netUsd) || 0
      };
      return STATE.cloudState.paperDay;
    },
    getRealizedPaperUsd: function () { return STATE.cloudState.realizedPaperUsd || 0; },
    getCloudSyncStatus: function () {
      return {
        ledgerError: STATE.lastLedgerError || null,
        unifiedPaper: STATE.cloudStateSync?.unifiedPaper === true,
        available: Boolean(STATE.cloudStateSync && STATE.cloudStateSync.available),
        syncedAt: Number(STATE.cloudStateSync && STATE.cloudStateSync.syncedAt) || 0,
        ageMs: STATE.cloudStateSync && STATE.cloudStateSync.syncedAt
          ? Math.max(0, Date.now() - Number(STATE.cloudStateSync.syncedAt))
          : null
      };
    },
    getPaperLedger: getPaperLedger,
    getPaperLedgerConfigStatus: function () {
      const ledger = getPaperLedger();
      const localDatabaseKey = ledger && typeof ledger.getDatabaseKey === 'function' ? ledger.getDatabaseKey() : null;
      const workerDatabaseKey = String(STATE.cloudState && STATE.cloudState.paperLedgerDatabaseKey || '');
      return {
        localDatabaseKey,
        workerDatabaseKey: workerDatabaseKey || null,
        verified: Boolean(localDatabaseKey && workerDatabaseKey && localDatabaseKey === workerDatabaseKey),
        mismatch: Boolean(localDatabaseKey && workerDatabaseKey && localDatabaseKey !== workerDatabaseKey)
      };
    },
    reconcilePaperLedger: reconcilePaperLedger,
    getLocalOpenTrades: getLocalOpenTrades,
    getClosedTradesUnified: getClosedTradesUnified,
    getCloudClosedTrades: function () {
      const canonical = getCanonicalPaperState();
      if (canonical) {
        return Object.values(canonical.positions || {}).filter(function (position) {
          return String(position.source || '').toUpperCase() === 'PAPER_CLOUD' &&
            String(position.status || '').toUpperCase() === 'CLOSED' && position.closeRecord;
        }).map(function (position) {
          const record = position.closeRecord.history ||
            (position.closeRecord.id ? position.closeRecord : position.closeRecord);
          return Object.assign({}, record, { id: position.id, source: 'PAPER_CLOUD' });
        }).sort(function (a, b) {
          return Number(b.closedAt || b.closedSec || 0) - Number(a.closedAt || a.closedSec || 0);
        });
      }
      return Array.isArray(STATE.cloudState && STATE.cloudState.history)
        ? STATE.cloudState.history.slice()
        : [];
    },
    getAccountPerformanceStats: getAccountPerformanceStats,
    getExitCaptureStats: getExitCaptureStats
  };

  root.EncryptosBacktestTelegramPaper = api;
  root.openEnteredTradeForensics = openTradeAnalysis;
})(typeof globalThis !== 'undefined' ? globalThis : window);
/**
 * MOTOR DE NUVEM 500+ MOEDAS & SESSIONS — js/core/cloud-sync.js (v2.9.1 Modular)
 * Zero Build Step | 100% Safari iOS Ready | Stealth Carbono + Semântica 5 Níveis
 *
 * Correções cirúrgicas v2.9.1 (Dia 1 — Auditoria Modular):
 * 1. Remove o auto-loader fantasma (radar-sessions-stages.js) que gerava erro 404 nas 3 telas/**
 * MOTOR DE NUVEM 500+ MOEDAS & SESSIONS — js/core/cloud-sync.js (v2.9.1 Modular)
 * Zero Build Step | 100% Safari iOS Ready | Stealth Carbono + Semântica 5 Níveis
 *
 * Correções cirúrgicas v2.9.1 (Dia 1 — Auditoria Modular):
 * 1. Remove o auto-loader fantasma (radar-sessions-stages.js) que gerava erro 404 nas 3 telas
 *    e evita injeção duplicada quando o script já estiver declarado no HTML.
 * 2. Filtra chaves de metadados (manifest/schema/matrix) para nunca criar moedas falsas.
 * 3. Força o recálculo de Score 4P e Estágios (preservando contadores Sessions da nuvem)
 *    assim que o Auto-Hidratador preenche o EXP_BTC real via Binance.
 */
(function (root) {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  const DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const EXP_CACHE_TTL_MS = 90000;
  const MAX_BINANCE_HYDRATE_COINS = 48;
  const MAX_RING_HISTORY = 30;

  const SKIP_META_KEYS = new Set([
    'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols',
    'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount', 'format',
    'matrix', 'coins', 'data', 'stagessummary', 'stagescatalog', 'sessionticks',
    'updatediso', 'updatedat', 'version', 'count', 'total', 'ok', 'status'
  ]);

  const state = {
    cfg: loadConfig(),
    coins: {},
    meta: null,
    stagesSummary: null,
    stagesCatalog: emptyStagesCatalog(),
    sessionTicks: 0,
    lastTs: 0,
    syncCount: 0,
    timer: null,
    hydratingExp: false,
    expCache: new Map(),
    ringHistory: new Map(),
    localSessions: new Map()
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS, CONFIGURAÇÃO & SANITIZAÇÃO DE URL FIREBASE
   * ========================================================================= */
  function emptyStagesCatalog() {
    return {
      counts: { total: 0, s1_accum: 0, s2_cooled: 0, s3_igniting: 0, s4_exploded: 0, other: 0 },
      s3_igniting: [],
      s2_cooled: [],
      s1_accum: [],
      s4_exploded: [],
      topSessionsExpBtc: []
    };
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !/(USDT|USDC|BUSD|FDUSD)$/.test(s)) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function numVal(v, fb = null) {
    if (Array.isArray(v)) {
      if (!v.length) return fb;
      const last = v[v.length - 1];
      const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : fb;
    }
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fb;
  }

  function sanitizeDbUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let u = raw.trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
    const mCfg = u.match(/databaseURL\s*:\s*["']([^"']+)["']/i);
    if (mCfg && mCfg[1]) u = mCfg[1].trim();
    const mProj = u.match(/console\.firebase\.google\.com\/.*\/project\/([a-z0-9-]+)/i);
    if (mProj && mProj[1]) return `https://${mProj[1]}-default-rtdb.firebaseio.com`;
    u = u.replace(/\/encryptos_v5.*$/i, '').replace(/\.json(?:\?.*)?$/i, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    try {
      const p = new URL(u);
      return (p.protocol === 'https:' || p.protocol === 'http:')
        ? p.origin + p.pathname.replace(/\/+$/, '')
        : '';
    } catch (_) {
      return '';
    }
  }

  function loadConfig() {
    const base = { enabled: true, dbUrl: DEFAULT_DB_URL, authSecret: '', autoRemoteRequest: true };
    try {
      const s = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (s && typeof s === 'object') {
        return { ...base, ...s, dbUrl: sanitizeDbUrl(s.dbUrl || '') || DEFAULT_DB_URL };
      }
    } catch (_) {}
    return base;
  }

  function saveConfig(partial = {}) {
    state.cfg = { ...state.cfg, ...partial };
    state.cfg.dbUrl = sanitizeDbUrl(state.cfg.dbUrl) || DEFAULT_DB_URL;
    try {
      localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(state.cfg));
      root.dispatchEvent?.(new CustomEvent('eq:cloud-config-updated', { detail: { ...state.cfg } }));
    } catch (_) {}
    updateBadge();
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
    return { ...state.cfg };
  }

  function isConfigured() {
    return Boolean(state.cfg.enabled && state.cfg.dbUrl && state.cfg.dbUrl.startsWith('https://'));
  }

  /* =========================================================================
   * 2. CLIENTE REST FIREBASE RTDB & TOAST STEALTH CARBONO
   * ========================================================================= */
  async function cloudReq(path, method = 'GET', body = null, custom = null) {
    const dbUrl = custom?.dbUrl || state.cfg.dbUrl;
    const sec = custom?.authSecret !== undefined ? custom.authSecret : (state.cfg.authSecret || '');
    if (!dbUrl || (!custom?.force && !state.cfg.enabled)) {
      return { ok: false, status: 0, data: null, err: 'OFF' };
    }
    const clean = String(path || '').replace(/^\/+/, '');
    const authQ = sec ? '?auth=' + encodeURIComponent(sec) : '';
    const url = `${dbUrl.replace(/\/+$/, '')}/encryptos_v5/${clean}.json${authQ}`;
    try {
      const opts = { method, cache: 'no-store', headers: { Accept: 'application/json' } };
      if (body !== null && method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      const res = await fetch(url, opts);
      const txt = await res.text().catch(() => '');
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
      return {
        ok: res.ok,
        status: res.status,
        data,
        err: res.ok ? '' : (data?.error || txt.slice(0, 120))
      };
    } catch (e) {
      return { ok: false, status: 0, data: null, err: String(e?.message || 'Erro de rede') };
    }
  }

  function toast(msg, isErr = false) {
    if (root.__EQ_CHART_BRIDGE__?.toast) {
      root.__EQ_CHART_BRIDGE__.toast(msg, isErr ? 'err' : 'ok');
      return;
    }
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('eq-cloud-mini-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-cloud-mini-toast';
      el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:2147483647;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.85);pointer-events:none;transition:opacity .22s ease;';
      document.body.appendChild(el);
    }
    el.style.color = isErr ? '#ff1e42' : '#00ff88';
    el.style.borderColor = isErr ? 'rgba(255,30,66,.45)' : 'rgba(0,255,136,.45)';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 3000);
  }

  function isTyping() {
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    if (!a) return false;
    const t = (a.tagName || '').toUpperCase();
    return t === 'TEXTAREA' || t === 'SELECT' || (t === 'INPUT' && !['button', 'checkbox', 'radio', 'submit'].includes(a.type));
  }

  function ensureSilentSyncStyle() {
    if (typeof document === 'undefined' || document.getElementById('eq-cloud-silent-css')) return;
    const st = document.createElement('style');
    st.id = 'eq-cloud-silent-css';
    st.textContent = 'body.eq-cloud-silent-tick #parseProgressWrap { display: none !important; }';
    (document.head || document.documentElement).appendChild(st);
  }

  /* =========================================================================
   * 3. DESCOMPACTADOR DA MATRIZ 500+ MOEDAS + RECÁLCULO SESSIONS/ESTÁGIOS
   * ========================================================================= */
  function unpackMatrix500(matrixObj, curatedCoins) {
    const cols = Array.isArray(matrixObj?.cols) ? matrixObj.cols : null;
    const rows = matrixObj?.rows;
    if (!cols || !rows || typeof rows !== 'object') return null;

    const colIdx = {};
    for (let i = 0; i < cols.length; i++) colIdx[cols[i]] = i;
    const g = (arr, k, fb = 0) => {
      const p = colIdx[k];
      if (p === undefined || p >= arr.length) return fb;
      const n = Number(arr[p]);
      return Number.isFinite(n) ? n : fb;
    };

    const out = {};
    for (const [rawKey, arr] of Object.entries(rows)) {
      if (SKIP_META_KEYS.has(String(rawKey || '').toLowerCase())) continue;
      if (!Array.isArray(arr) || !arr.length) continue;
      const sym = normSym(rawKey);
      if (sym.length < 5) continue;
      const p = g(arr, 'p', 0);
      if (p <= 0) continue;

      const obj = {
        price: p,
        'price:1m': p,
        'price_change:1D': g(arr, 'c1d', 0),
        'oi:5m': g(arr, 'oi5', 0),
        'oi_trend:5m': g(arr, 'oiTr5', 0),
        'oi_trend:4h': g(arr, 'oiTr4h', 0),
        'lsr:5m': g(arr, 'lsr5', 1.45),
        'lsr_trend:5m': g(arr, 'lsrTr5', 0),
        'lsr_trend:4h': g(arr, 'lsrTr4h', 0),
        'trades_second:1m': g(arr, 'tps1', 0),
        'trades_second:5m': g(arr, 'tps5', 0),
        'trades_second:30m': g(arr, 'tps30', 0),
        'trades_level:1m': g(arr, 'tl1', 0),
        'trades_level:5m': g(arr, 'tl5', 0),
        'exp:1m': g(arr, 'e1', 0),
        'exp:5m': g(arr, 'e5', 0),
        'exp:15m': g(arr, 'e15', 0),
        'exp:1h': g(arr, 'e1h', 0),
        'exp:4h': g(arr, 'e4h', 0),
        'exp_btc:1m': g(arr, 'eb1', 0),
        'exp_btc:5m': g(arr, 'eb5', 0),
        'exp_btc:15m': g(arr, 'eb15', 0),
        'exp_btc:1h': g(arr, 'eb1h', 0),
        'exp_btc:4h': g(arr, 'eb4h', 0),
        'rsi:1m': g(arr, 'rsi1', 50),
        'rsi:5m': g(arr, 'rsi5', 50),
        'rsi:15m': g(arr, 'rsi15', 50),
        'range_level:5m': g(arr, 'rng5', 0),
        'range_level:15m': g(arr, 'rng15', 0),
        'range_level:1h': g(arr, 'rng1h', 0),
        'range_level:4h': g(arr, 'rng4h', 0),
        'ema_trend:5m': g(arr, 'em5', 0),
        'ema_trend:1h': g(arr, 'em1h', 0),
        __tpsRatio: g(arr, 'tpsR', 1),
        __stage: g(arr, 'stg', 0),
        __stageScore: g(arr, 'stgSc', 0),
        __score4P: g(arr, 'sc4p', 0),
        __session: {
          hEb: g(arr, 'hEb', 0),
          pkEb: g(arr, 'pkEb', 0),
          hOi: g(arr, 'hOi', 0),
          hRng: g(arr, 'hRng', 0),
          hHft: g(arr, 'hHft', 0),
          cooled: Boolean(g(arr, 'cool', 0))
        }
      };

      const cur = curatedCoins?.[sym];
      if (cur && typeof cur === 'object') {
        for (const [ck, cv] of Object.entries(cur)) {
          if (Array.isArray(cv) && cv.length > 1) obj[ck] = cv;
          else if (obj[ck] === undefined) obj[ck] = cv;
        }
      }
      out[sym] = obj;
    }
    return Object.keys(out).length ? out : null;
  }

  function enrichStageAndSessionFallback(sym, obj, updateTick = true, forceRecalc = false) {
    if (!obj || typeof obj !== 'object') return;
    if (!forceRecalc && Number.isFinite(obj.__stage) && obj.__session && typeof obj.__session === 'object') return;

    const isBtc = sym === 'BTCUSDT';
    const eb5 = numVal(obj['exp_btc:5m'] ?? obj['exp_btc:1m'], 0);
    const eb15 = numVal(obj['exp_btc:15m'], eb5);
    const eb1h = numVal(obj['exp_btc:1h'], eb15);
    const e1 = numVal(obj['exp:1m'], 0);
    const e5 = numVal(obj['exp:5m'], e1);
    const oiTr5 = numVal(obj['oi_trend:5m'] ?? obj.oi_trend, 0);
    const oiTr4h = numVal(obj['oi_trend:4h'], 0);
    const lsr5 = numVal(obj['lsr:5m'] ?? obj.lsr, 1.45);
    const lsrTr5 = numVal(obj['lsr_trend:5m'] ?? obj.lsr_trend, 0);
    const rsi5 = numVal(obj['rsi:5m'] ?? obj['rsi:1m'], 50);
    const rsi15 = numVal(obj['rsi:15m'], rsi5);
    const tps1 = numVal(obj['trades_second:1m'] ?? obj.trades_second, 0);
    const tpsBase = Math.max(0.25, numVal(obj['trades_second:30m']) || numVal(obj['trades_second:5m']) || tps1 || 1);
    const tpsR = Number((tps1 / tpsBase).toFixed(2));
    const maxTl = Math.max(numVal(obj['trades_level:1m'], 0), numVal(obj['trades_level:5m'], 0));
    const maxRng = Math.max(numVal(obj['range_level:5m'], 0), numVal(obj['range_level:15m'], 0), numVal(obj['range_level:1h'], 0), numVal(obj['range_level:4h'], 0));

    const baseSess = (obj.__session && typeof obj.__session === 'object')
      ? {
          hEb: Number(obj.__session.hEb || 0),
          pkEb: Number(obj.__session.pkEb || 0),
          hOi: Number(obj.__session.hOi || 0),
          hRng: Number(obj.__session.hRng || 0),
          hHft: Number(obj.__session.hHft || 0)
        }
      : (state.localSessions.get(sym) || { hEb: 0, pkEb: 0, hOi: 0, hRng: 0, hHft: 0 });

    if (!isBtc && (updateTick || (forceRecalc && baseSess.hEb === 0 && eb5 >= 1.6))) {
      if (eb5 >= 1.6 || (eb15 >= 1.4 && eb1h > 0)) baseSess.hEb++;
      if (eb5 > baseSess.pkEb) baseSess.pkEb = Number(eb5.toFixed(2));
      if (updateTick) {
        if (oiTr5 > 0.25 && lsrTr5 < -0.20) baseSess.hOi++;
        if (maxRng >= 4) baseSess.hRng++;
        if (tpsR >= 1.40 || maxTl >= 2) baseSess.hHft++;
      }
      state.localSessions.set(sym, baseSess);
    }

    const p1 = Math.min(25, (oiTr5 > 0.3 ? 16 : oiTr5 > 0 ? 10 : 2) + (oiTr5 > 2 ? 6 : 0) + (oiTr4h > 2 ? 3 : 0));
    const p2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : lsrTr5 < 0 ? 10 : 2) + (lsrTr5 < -2.5 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
    const p3 = Math.min(25, (maxTl >= 2 ? 11 : maxTl >= 1 ? 6 : 0) + (tpsR >= 1.8 ? 10 : tpsR >= 1.3 ? 6 : 1) + (maxRng >= 4 ? 4 : 0));
    let p4 = (e5 > 0 ? 8 : 0) + ((isBtc ? e5 > 1 : eb5 > 0) ? 10 : 0) + ((isBtc ? e5 > 2 : eb1h > 0) ? 7 : 0);
    if (rsi5 > 74 || rsi15 > 76) p4 = Math.max(0, p4 - 16);
    const sc4p = Math.round(p1 + p2 + p3 + Math.min(25, p4));

    const cooled = !isBtc && (baseSess.hEb >= 2 || baseSess.pkEb >= 2.8) && (eb1h > 0 || oiTr4h > 1.2) && rsi5 >= 36 && rsi5 <= 57 && tpsR <= 1.22;
    let stg = 0, stgSc = sc4p;
    if (!isBtc) {
      const hasCause = maxRng >= 3 || baseSess.hRng >= 2 || baseSess.hEb >= 2;
      if (hasCause && (oiTr5 > 0 || oiTr4h > 1.5) && lsrTr5 <= 0 && (tpsR >= 1.28 || maxTl >= 1) && (e1 > 0 || e5 > 0) && eb5 > 0 && rsi5 >= 45 && rsi5 <= 65 && e5 < 9.5) {
        stg = 3; stgSc = Math.min(99, sc4p + (maxRng >= 4 ? 10 : 5));
      } else if (cooled) {
        stg = 2; stgSc = Math.min(98, 54 + Math.min(20, baseSess.hEb * 3) + (maxRng >= 3 ? 8 : 0));
      } else if (maxRng >= 4 && rsi5 >= 38 && rsi5 <= 61 && Math.abs(e5) <= 4.5 && (oiTr5 >= 0 || oiTr4h > 1.0)) {
        stg = 1; stgSc = Math.min(96, 48 + maxRng * 6 + (oiTr5 > 0 ? 8 : 0));
      } else if ((sc4p >= 64 && (rsi5 > 65 || e5 >= 9.5)) || rsi5 >= 70 || e5 >= 12.0) {
        stg = 4; stgSc = sc4p;
      }
    }
    obj.__tpsRatio = tpsR;
    obj.__stage = stg;
    obj.__stageScore = stgSc;
    obj.__score4P = sc4p;
    obj.__session = { ...baseSess, cooled };
  }

  function rebuildStagesCatalog(coinsMap) {
    const cat = emptyStagesCatalog();
    const byStage = { 1: [], 2: [], 3: [], 4: [] };
    const sessionList = [];

    for (const [sym, obj] of Object.entries(coinsMap)) {
      if (sym === 'BTCUSDT' || !obj) continue;
      cat.counts.total++;
      const stg = Number(obj.__stage) || 0;
      const sess = obj.__session || {};
      const item = {
        symbol: sym,
        price: numVal(obj.price ?? obj['price:1m'], 0),
        chg1D: numVal(obj['price_change:1D'], 0),
        stage: stg,
        stageScore: Number(obj.__stageScore ?? obj.__score4P ?? 0),
        score4P: Number(obj.__score4P ?? 0),
        tps1m: numVal(obj['trades_second:1m'], 0),
        tpsRatio: Number(obj.__tpsRatio ?? 1),
        oiTrend5m: numVal(obj['oi_trend:5m'], 0),
        lsr5m: numVal(obj['lsr:5m'], null),
        lsrTrend5m: numVal(obj['lsr_trend:5m'], 0),
        exp5m: numVal(obj['exp:5m'], 0),
        expBtc5m: numVal(obj['exp_btc:5m'], 0),
        expBtc1h: numVal(obj['exp_btc:1h'], 0),
        rsi5m: numVal(obj['rsi:5m'], 50),
        maxRange: Math.max(numVal(obj['range_level:5m'], 0), numVal(obj['range_level:15m'], 0), numVal(obj['range_level:1h'], 0), numVal(obj['range_level:4h'], 0)),
        hEb: Number(sess.hEb || 0),
        pkEb: Number(sess.pkEb || 0),
        hOi: Number(sess.hOi || 0),
        hRng: Number(sess.hRng || 0),
        hHft: Number(sess.hHft || 0),
        cooled: Boolean(sess.cooled)
      };

      if (stg >= 1 && stg <= 4) byStage[stg].push(item);
      else cat.counts.other++;
      if (item.hEb > 0 || item.pkEb >= 2.0) sessionList.push(item);
    }

    for (const k of [1, 2, 3, 4]) {
      byStage[k].sort((a, b) => (b.stageScore - a.stageScore) || (b.tpsRatio - a.tpsRatio));
    }
    sessionList.sort((a, b) => (b.hEb - a.hEb) || (b.pkEb - a.pkEb));

    cat.counts.s1_accum = byStage[1].length;
    cat.counts.s2_cooled = byStage[2].length;
    cat.counts.s3_igniting = byStage[3].length;
    cat.counts.s4_exploded = byStage[4].length;
    cat.s1_accum = byStage[1];
    cat.s2_cooled = byStage[2];
    cat.s3_igniting = byStage[3];
    cat.s4_exploded = byStage[4];
    cat.topSessionsExpBtc = sessionList.slice(0, 60);
    return cat;
  }

  /* =========================================================================
   * 4. AUTO-HIDRATADOR REAL EXP_BTC (COM TETO ANTI-BAN BINANCE EM 500+ MOEDAS)
   * ========================================================================= */
  function calcEmaLast(vals, period) {
    if (!vals.length) return 0;
    const k = 2 / (period + 1);
    let ema = vals[0];
    for (let i = 1; i < vals.length; i++) ema = vals[i] * k + ema * (1 - k);
    return ema;
  }

  function calcSlope(vals, fP, sP) {
    if (vals.length < 4) return 0;
    const s = calcEmaLast(vals, sP);
    return s > 1e-12 ? Number((((calcEmaLast(vals, fP) - s) / s) * 1000).toFixed(2)) : 0;
  }

  async function fetch5mKlines(sym) {
    const urls = [
      `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=5m&limit=48`,
      `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&limit=48`,
      `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=5m&limit=48`
    ];
    for (let i = 0; i < urls.length; i++) {
      try {
        const res = await fetch(urls[i]);
        if (!res.ok) continue;
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 12) {
          return arr.map((k) => ({ t: Math.floor(Number(k[0]) / 1000), c: parseFloat(k[4]) })).filter((x) => x.c > 0);
        }
      } catch (_) {}
    }
    return null;
  }

  function computeExpPackFrom5m(altBars, btcByTime, isBtc) {
    const closes = altBars.map((b) => b.c), closes15 = [];
    for (let i = altBars.length - 1; i >= 0; i -= 3) closes15.unshift(altBars[i].c);
    const e1 = calcSlope(closes.slice(-16), 3, 9), e5 = calcSlope(closes, 9, 21), e15 = calcSlope(closes15, 5, 12);
    if (isBtc) return { 'exp:1m': e1, 'exp:5m': e5, 'exp:15m': e15, price: closes[closes.length - 1] };

    let lastBtc = 1;
    for (const v of btcByTime.values()) { lastBtc = v; break; }
    const r5 = altBars.map((b) => { if (btcByTime.has(b.t)) lastBtc = btcByTime.get(b.t); return b.c / Math.max(1e-9, lastBtc); });
    const r15 = [], r30 = [];
    for (let i = r5.length - 1; i >= 0; i -= 3) r15.unshift(r5[i]);
    for (let i = r5.length - 1; i >= 0; i -= 6) r30.unshift(r5[i]);
    return {
      'exp:1m': e1, 'exp:5m': e5, 'exp:15m': e15,
      'exp_btc:1m': calcSlope(r5.slice(-16), 3, 9),
      'exp_btc:5m': calcSlope(r5, 6, 18),
      'exp_btc:15m': calcSlope(r15, 5, 12),
      'exp_btc:1h': calcSlope(r30, 3, 8)
    };
  }

  function applyExpPack(coinObj, pack) {
    if (!coinObj || !pack) return;
    for (const [k, val] of Object.entries(pack)) {
      if (k === 'price') continue;
      const cur = numVal(coinObj[k]);
      if (cur === null || (k.startsWith('exp_btc:') && cur === 0)) coinObj[k] = val;
    }
  }

  function batchNeedsRealExpBtc(coinsMap) {
    const syms = Object.keys(coinsMap).filter((s) => s !== 'BTCUSDT');
    if (!syms.length) return false;
    let nonZero = 0;
    for (let i = 0; i < syms.length; i++) {
      const v = numVal(coinsMap[syms[i]]?.['exp_btc:5m']);
      if (v !== null && Math.abs(v) > 0.001) nonZero++;
    }
    return nonZero < Math.max(1, Math.floor(syms.length * 0.08));
  }

  async function hydrateMissingExpBtcFromBinance() {
    if (state.hydratingExp) return;
    const allAlts = Object.keys(state.coins).filter((s) => s !== 'BTCUSDT');
    if (!allAlts.length) return;

    state.hydratingExp = true;
    try {
      const now = Date.now();
      let btcEntry = state.expCache.get('BTCUSDT');
      if (!btcEntry || now - btcEntry.ts > EXP_CACHE_TTL_MS) {
        const btcBars = await fetch5mKlines('BTCUSDT');
        if (!btcBars) return;
        const byTime = new Map(btcBars.map((b) => [b.t, b.c]));
        btcEntry = { ts: now, byTime, pack: computeExpPackFrom5m(btcBars, byTime, true) };
        state.expCache.set('BTCUSDT', btcEntry);
      }
      if (state.coins.BTCUSDT) applyExpPack(state.coins.BTCUSDT, btcEntry.pack);

      const rawActive = typeof document !== 'undefined'
        ? (document.getElementById('sym-input')?.value || document.getElementById('reportSymbolSelect')?.value || '')
        : '';
      const activeSym = rawActive ? normSym(rawActive) : '';

      const prioritySyms = allAlts.sort((a, b) => {
        if (a === activeSym) return -1;
        if (b === activeSym) return 1;
        const ca = state.coins[a], cb = state.coins[b];
        const prioA = (ca.__stage === 3 ? 40 : ca.__stage === 2 ? 30 : ca.__stage === 1 ? 20 : 0) + (ca.__score4P || 0);
        const prioB = (cb.__stage === 3 ? 40 : cb.__stage === 2 ? 30 : cb.__stage === 1 ? 20 : 0) + (cb.__score4P || 0);
        return prioB - prioA;
      }).slice(0, MAX_BINANCE_HYDRATE_COINS);

      const toFetch = [];
      let updated = false;
      for (const sym of prioritySyms) {
        const c = state.expCache.get(sym);
        if (c && now - c.ts <= EXP_CACHE_TTL_MS) {
          applyExpPack(state.coins[sym], c.pack);
          enrichStageAndSessionFallback(sym, state.coins[sym], false, true);
          updated = true;
        } else toFetch.push(sym);
      }

      for (let off = 0; off < toFetch.length; off += 8) {
        const chunk = toFetch.slice(off, off + 8);
        const resArr = await Promise.all(chunk.map(fetch5mKlines));
        for (let k = 0; k < chunk.length; k++) {
          const sym = chunk[k], bars = resArr[k];
          if (!bars || !state.coins[sym]) continue;
          const pack = computeExpPackFrom5m(bars, btcEntry.byTime, false);
          state.expCache.set(sym, { ts: Date.now(), pack });
          applyExpPack(state.coins[sym], pack);
          enrichStageAndSessionFallback(sym, state.coins[sym], false, true);
          updated = true;
        }
      }

      if (updated) {
        state.stagesCatalog = rebuildStagesCatalog(state.coins);
        publishCoinsToPages(state.coins, state.lastTs || Date.now(), false, null);
      }
    } catch (_) {
    } finally {
      state.hydratingExp = false;
    }
  }

  /* =========================================================================
   * 5. INGESTÃO DO LOTE 500+ MOEDAS & DISTRIBUIÇÃO SEM FLICKER P/ AS 3 TELAS
   * ========================================================================= */
  function publishCoinsToPages(pureCoins, ts, isFirst, compactCachePayload) {
    const cnt = Object.keys(pureCoins).length;
    if (!cnt) return;

    const forScanner = {};
    for (const [sym, v] of Object.entries(pureCoins)) {
      const copy = { ...v };
      if (!Array.isArray(copy['trades_second:1m'])) {
        const live = numVal(copy['trades_second:1m'] ?? copy.trades_second);
        const base = Math.max(0.25, numVal(copy['trades_second:30m']) || numVal(copy['trades_second:5m']) || live || 1);
        if (live !== null) copy['trades_second:1m'] = [base, base, base, base, live];
      }
      forScanner[sym] = copy;
    }

    root.__ENCRYPTOS_CLOUD_LATEST__ = {
      ...state.meta,
      ts,
      coinCount: cnt,
      sessionTicks: state.sessionTicks,
      stagesSummary: state.stagesSummary,
      stagesCatalog: state.stagesCatalog,
      coins: pureCoins
    };

    if (compactCachePayload) {
      try { localStorage.setItem(CLOUD_LATEST_KEY, JSON.stringify(compactCachePayload)); } catch (_) {}
    }

    try {
      root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { data: pureCoins, ts, coinCount: cnt, fromCloud: true } }));
      root.dispatchEvent?.(new CustomEvent('eq:stages-updated', { detail: { ts, coinCount: cnt, sessionTicks: state.sessionTicks, catalog: state.stagesCatalog } }));
    } catch (_) {}

    if (typeof root.onEAssetsSync === 'function' && (isFirst || !isTyping())) {
      ensureSilentSyncStyle();
      if (!isFirst && typeof document !== 'undefined') document.body?.classList.add('eq-cloud-silent-tick');
      const hr = new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      Promise.resolve(root.onEAssetsSync(JSON.stringify({ data: forScanner }), `☁️ Radar ${cnt}m ${hr}`)).finally(() => {
        if (typeof document !== 'undefined') {
          document.body?.classList.remove('eq-cloud-silent-tick');
          if (!isFirst) {
            document.getElementById('parseProgressWrap')?.classList.add('hidden');
            ['toastContainer', 'toast-wrap'].forEach((id) => {
              const w = document.getElementById(id);
              if (w) {
                Array.from(w.children).forEach((c) => {
                  if (/moedas processadas|Scanner sincronizado/i.test(c.textContent || '')) c.remove();
                });
              }
            });
          }
        }
        try { root.EncryptosObsidianHUD?.refresh?.(); } catch (_) {}
      });
      state.syncCount++;
    }
    updateBadge();
  }

  function ingestBatch(batch, force = false) {
    if (!batch || typeof batch !== 'object') return false;
    const ts = Number(batch.ts || Date.now());
    if (!force && ts <= state.lastTs && state.syncCount > 0) {
      updateBadge();
      return false;
    }

    const rawDict = (batch.coins && typeof batch.coins === 'object' && !Array.isArray(batch.coins))
      ? batch.coins
      : ((batch.data && typeof batch.data === 'object' && !Array.isArray(batch.data)) ? batch.data : {});
    const unpacked500 = batch.matrix ? unpackMatrix500(batch.matrix, rawDict) : null;
    const sourceMap = unpacked500 || rawDict;
    if (!sourceMap || typeof sourceMap !== 'object' || Array.isArray(sourceMap)) return false;

    const now = Date.now();
    const pure = {};
    const btcSnap = sourceMap.BTCUSDT || state.expCache.get('BTCUSDT')?.pack || null;

    for (const [k, v] of Object.entries(sourceMap)) {
      if (SKIP_META_KEYS.has(String(k || '').toLowerCase())) continue;
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const sym = normSym(k);
      if (sym.length < 5) continue;
      const pCheck = numVal(v.price ?? v['price:1m'] ?? v['price:5m'], 0);
      if (pCheck <= 0) continue;

      const obj = { ...v };
      const cachedExp = state.expCache.get(sym);
      let hadCachedExp = false;
      if (cachedExp && now - cachedExp.ts <= EXP_CACHE_TTL_MS) {
        applyExpPack(obj, cachedExp.pack);
        hadCachedExp = true;
      }
      if (btcSnap && sym !== 'BTCUSDT') {
        for (const tf of ['1m', '5m', '15m', '1h', '4h']) {
          const curEb = numVal(obj[`exp_btc:${tf}`]);
          if (curEb === null || curEb === 0) {
            const ae = numVal(obj[`exp:${tf}`]), be = numVal(btcSnap[`exp:${tf}`]);
            if (ae !== null && be !== null && (ae !== 0 || be !== 0)) obj[`exp_btc:${tf}`] = Number((ae - be).toFixed(2));
          }
        }
      }

      if (!unpacked500 || hadCachedExp) {
        enrichStageAndSessionFallback(sym, obj, !unpacked500, hadCachedExp);
      }

      let ring = state.ringHistory.get(sym);
      if (!ring) { ring = []; state.ringHistory.set(sym, ring); }
      const lastTick = ring[ring.length - 1];
      if (!lastTick || ts > lastTick.ts) {
        ring.push({ ts, oi: numVal(obj['oi:5m']), lsr: numVal(obj['lsr:5m']), price: pCheck });
        if (ring.length > MAX_RING_HISTORY) ring.shift();
      }
      obj.__cloudHistory = ring;
      pure[sym] = obj;
    }

    const cnt = Object.keys(pure).length;
    if (!cnt) return false;

    const isFirst = force || state.syncCount === 0;
    state.lastTs = ts;
    state.coins = pure;
    state.sessionTicks = Number(batch.sessionTicks || state.sessionTicks + 1);
    state.stagesCatalog = rebuildStagesCatalog(pure);
    state.stagesSummary = batch.stagesSummary || { counts: state.stagesCatalog.counts };
    state.meta = {
      ts,
      coinCount: cnt,
      sessionTicks: state.sessionTicks,
      format: batch.format || (unpacked500 ? 'matrix500' : 'compacted'),
      source: batch.source || 'Cloud500'
    };

    const compactSave = batch.matrix
      ? { schema: batch.schema, source: batch.source, format: batch.format, ts, coinCount: cnt, sessionTicks: state.sessionTicks, stagesSummary: state.stagesSummary, matrix: batch.matrix, coins: rawDict }
      : { ...state.meta, coins: pure };

    publishCoinsToPages(pure, ts, isFirst, compactSave);

    if (batchNeedsRealExpBtc(pure)) hydrateMissingExpBtcFromBinance();
    return true;
  }

  async function pullStandardizedBatchFromCloud(force = false) {
    if (!isConfigured()) { updateBadge(); return { ok: false, coinCount: 0 }; }
    const r = await cloudReq('standardized_latest', 'GET');
    if (r.ok && r.data) ingestBatch(r.data, force);
    updateBadge();
    return { ok: r.ok, coinCount: Object.keys(state.coins).length };
  }

  async function testCloudConnection(rawUrl, rawSec) {
    const clean = sanitizeDbUrl(rawUrl || state.cfg.dbUrl || DEFAULT_DB_URL);
    if (!clean) return { ok: false, reason: 'URL inválida. Use https://seu-banco.firebaseio.com' };
    let sec = String(rawSec ?? state.cfg.authSecret ?? '').trim();
    let r = await cloudReq('standardized_latest', 'GET', null, { dbUrl: clean, authSecret: sec, force: true });
    if ((r.status === 401 || r.status === 403) && sec) {
      const retry = await cloudReq('standardized_latest', 'GET', null, { dbUrl: clean, authSecret: '', force: true });
      if (retry.ok) { sec = ''; r = retry; }
    }
    if (r.status === 401 || r.status === 403) return { ok: false, reason: 'HTTP 401: verifique as Regras do Realtime Database.' };
    if (!r.ok) return { ok: false, reason: `Falha HTTP ${r.status || 'CORS'} (${r.err}).` };
    saveConfig({ dbUrl: clean, authSecret: sec, enabled: true });
    if (r.data) ingestBatch(r.data, true);
    return { ok: true, url: clean, coinCount: Object.keys(state.coins).length };
  }

  async function pullCoinFromCloud(rawSym) {
    const sym = normSym(rawSym);
    if (state.coins[sym]) {
      try { root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { [sym]: state.coins[sym], fromCloud: true } })); } catch (_) {}
    }
    if (!isConfigured()) return { foundTimeline: false };
    const tl = await cloudReq(`timelines/${sym}`, 'GET');
    if (tl.ok && Array.isArray(tl.data?.rows) && tl.data.rows.length) {
      try { localStorage.setItem(`eq_cloud_cache_tl_${sym}`, JSON.stringify(tl.data)); } catch (_) {}
      try { root.dispatchEvent?.(new CustomEvent('eq94:timeline-data', { detail: { ...tl.data, symbol: sym, fromCloud: true } })); } catch (_) {}
      return { foundTimeline: true, tlCloud: tl.data };
    }
    return { foundTimeline: false };
  }

  async function requestRemoteTimelineHarvest(rawSym, silent = true) {
    if (!isConfigured()) { if (!silent) openCloudModal(); return false; }
    const sym = normSym(rawSym), ts = Date.now();
    await cloudReq('remote_queue', 'PUT', { id: `${sym}_${ts}`, symbol: sym, ts, status: 'PENDING' });
    if (!silent) toast(`☁️ Pedido Timeline 1m enviado (${sym})!`);
    return true;
  }

  /* =========================================================================
   * 6. BADGE, MODAL STEALTH CARBONO & AUTO-LOADER MODULAR SEM 404
   * ========================================================================= */
  function updateBadge() {
    if (typeof document === 'undefined') return;
    const btn = document.getElementById('btn-cloud-sync');
    if (!btn) return;
    btn.onclick = (e) => { e?.preventDefault(); openCloudModal(); };
    if (!isConfigured()) { btn.textContent = '☁️ OFF'; return; }
    const cnt = Object.keys(state.coins).length;
    const live = cnt > 0 && (Date.now() - state.lastTs) < 95000;
    const s3 = state.stagesCatalog.counts.s3_igniting || 0;
    btn.textContent = cnt > 0 ? (live ? `☁️ ${cnt}m${s3 > 0 ? ` • 🎯${s3}` : ''}` : `☁️ ${cnt}m`) : '☁️ Nuvem';
  }

  function openCloudModal() {
    if (typeof document === 'undefined' || !document.body) return;
    let m = document.getElementById('eq-cloud-modal-v27');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-cloud-modal-v27';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:12px;padding-bottom:max(12px,env(safe-area-inset-bottom));font-family:"JetBrains Mono",monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }

    const cnt = Object.keys(state.coins).length;
    const c = state.stagesCatalog.counts;
    const stCol = cnt > 0 ? '#00ff88' : '#f97316';

    m.innerHTML = `
      <div style="width:100%;max-width:450px;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:16px;color:#f4f4f5;font-size:12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 24px 56px rgba(0,0,0,.92);font-variant-numeric:tabular-nums;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;border-bottom:1px solid #232329;padding-bottom:10px;">
          <strong style="color:#f4f4f5;font-size:12.5px;">☁️ Radar 500+ &amp; Sessions (v2.9.1)</strong>
          <button id="eq-cm-close" type="button" style="background:#141418;color:#8a8a95;border:1px solid #232329;border-radius:9px;padding:4px 10px;font-weight:700;cursor:pointer;">✕</button>
        </div>
        <div style="font-size:11px;color:#8a8a95;margin-bottom:10px;">
          Status: <strong style="color:${stCol};">${cnt > 0 ? `LIVE • ${cnt} moedas (${state.sessionTicks} leituras Sessions)` : 'Aguardando sincronização'}</strong>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px;text-align:center;font-size:10px;">
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">🎯 Raiz</span><strong style="color:#00ff88;font-size:13px;">${c.s3_igniting}</strong></div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">🧬 Esfriou</span><strong style="color:#22c55e;font-size:13px;">${c.s2_cooled}</strong></div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">📦 Mola</span><strong style="color:#f97316;font-size:13px;">${c.s1_accum}</strong></div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">🚀 Topo</span><strong style="color:#ff1e42;font-size:13px;">${c.s4_exploded}</strong></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
          <input id="eq-cm-url" type="url" value="${state.cfg.dbUrl || DEFAULT_DB_URL}" placeholder="https://encryptos-cloud-default-rtdb.firebaseio.com"
            style="width:100%;background:#050506;color:#f4f4f5;border:1px solid #232329;border-radius:11px;padding:9px 11px;font:16px 'JetBrains Mono',monospace;box-sizing:border-box;outline:none;" />
          <input id="eq-cm-sec" type="password" value="${state.cfg.authSecret || ''}" placeholder="Auth Secret / Token (Opcional)"
            style="width:100%;background:#050506;color:#f4f4f5;border:1px solid #232329;border-radius:11px;padding:9px 11px;font:16px 'JetBrains Mono',monospace;box-sizing:border-box;outline:none;" />
        </div>
        <div id="eq-cm-status" style="display:none;font-size:11px;padding:9px 11px;border-radius:11px;background:#050506;border:1px solid #232329;margin-bottom:12px;"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button id="eq-cm-pull" type="button" style="background:#141418;color:#f4f4f5;border:1px solid #32323b;border-radius:11px;padding:9px 13px;font-weight:700;font-size:11.5px;cursor:pointer;">🔄 Puxar Agora</button>
          <button id="eq-cm-save" type="button" style="background:#00ff88;color:#050506;border:0;border-radius:11px;padding:9px 15px;font-weight:800;font-size:11.5px;cursor:pointer;">Salvar &amp; Testar</button>
        </div>
      </div>
    `;
    m.style.display = 'flex';

    document.getElementById('eq-cm-close').onclick = () => { m.style.display = 'none'; };
    document.getElementById('eq-cm-pull').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block'; st.style.color = '#9ca3af'; st.textContent = '⏳ Puxando matriz 500+ da nuvem...';
      const res = await pullStandardizedBatchFromCloud(true);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Sincronizado (${res.coinCount} moedas)!` : '❌ Falha ao puxar da nuvem.';
    };
    document.getElementById('eq-cm-save').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block'; st.style.color = '#9ca3af'; st.textContent = '⏳ Testando conexão com o Firebase...';
      const res = await testCloudConnection(document.getElementById('eq-cm-url').value, document.getElementById('eq-cm-sec').value);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Conectado! (${res.coinCount} moedas carregadas)` : `❌ ${res.reason}`;
      if (res.ok) setTimeout(() => { m.style.display = 'none'; }, 750);
    };
  }

  function startAutoPolling() {
    if (state.timer) clearInterval(state.timer);
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
    state.timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isConfigured()) pullStandardizedBatchFromCloud(false);
    }, 15000);
  }

  function loadEnhancerModules() {
    if (typeof document === 'undefined') return;
    const loadOnce = (globalName, src) => {
      try {
        const fileBase = src.split('/').pop().split('?')[0];
        if (root[globalName] || document.querySelector(`script[data-eq-mod="${globalName}"], script[src*="${fileBase}"]`)) return;
        const sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.setAttribute('data-eq-mod', globalName);
        sc.onerror = () => {};
        (document.head || document.documentElement).appendChild(sc);
      } catch (_) {}
    };
    loadOnce('EncryptosObsidianHUD', './js/ui/obsidian-hud-fx.js?v=1.1.0');
    setTimeout(() => {
      loadOnce('EncryptosRealML', './js/ml/ml-brain-bridge.js?v=2.1.1');
      loadOnce('EncryptosFuturesEnhancer', './js/strategy/futures-6pillars-enhancer.js?v=4.0');
      loadOnce('EncryptosContextRouter', './js/ml/contextual-strategy-router.js?v=1.1.0');
      loadOnce('EncryptosRealityValidator', './js/strategy/backtest-reality-validator.js?v=1.0');
    }, 280);
  }

  const api = {
    VERSION: '2.9.1',
    getConfig: () => ({ ...state.cfg }),
    saveConfig,
    isConfigured,
    openCloudModal,
    testCloudConnection,
    pullStandardizedBatchFromCloud,
    pullCoinFromCloud,
    requestRemoteTimelineHarvest,
    hydrateMissingExpBtcFromBinance,
    unpackMatrix500,
    getStagesCatalog: () => state.stagesCatalog,
    getLatestBatch: () => (Object.keys(state.coins).length ? {
      ...state.meta,
      sessionTicks: state.sessionTicks,
      stagesSummary: state.stagesSummary,
      stagesCatalog: state.stagesCatalog,
      coins: state.coins
    } : null),
    getCoinSnapshot: (sym) => state.coins[normSym(sym)] || null,
    getCoinTimeline: (sym) => {
      try {
        const cached = JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${normSym(sym)}`) || 'null');
        return Array.isArray(cached?.rows) ? cached.rows : [];
      } catch (_) { return []; }
    }
  };

  root.EncryptosCloudSync = api;

  if (typeof document !== 'undefined') {
    const bootCloud = () => {
      loadEnhancerModules();
      try {
        const cached = JSON.parse(localStorage.getItem(CLOUD_LATEST_KEY) || 'null');
        if (cached && (cached.matrix || (cached.coins && Object.keys(cached.coins).length))) {
          ingestBatch(cached, false);
        }
      } catch (_) {}
      updateBadge();
      startAutoPolling();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootCloud);
    else bootCloud();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

 *    e evita injeção duplicada quando o script já estiver declarado no HTML.
 * 2. Filtra chaves de metadados (manifest/schema/matrix) para nunca criar moedas falsas.
 * 3. Força o recálculo de Score 4P e Estágios (preservando contadores Sessions da nuvem)
 *    assim que o Auto-Hidratador preenche o EXP_BTC real via Binance.
 */
(function (root) {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  const DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const EXP_CACHE_TTL_MS = 90000;
  const MAX_BINANCE_HYDRATE_COINS = 48;
  const MAX_RING_HISTORY = 30;

  const SKIP_META_KEYS = new Set([
    'manifest', 'timestamp', 'exchange', 'setup', 'mode', 'scope', 'symbols',
    'limit', 'meta', 'metadata', 'schema', 'source', 'ts', 'coincount', 'format',
    'matrix', 'coins', 'data', 'stagessummary', 'stagescatalog', 'sessionticks',
    'updatediso', 'updatedat', 'version', 'count', 'total', 'ok', 'status'
  ]);

  const state = {
    cfg: loadConfig(),
    coins: {},
    meta: null,
    stagesSummary: null,
    stagesCatalog: emptyStagesCatalog(),
    sessionTicks: 0,
    lastTs: 0,
    syncCount: 0,
    timer: null,
    hydratingExp: false,
    expCache: new Map(),
    ringHistory: new Map(),
    localSessions: new Map()
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS, CONFIGURAÇÃO & SANITIZAÇÃO DE URL FIREBASE
   * ========================================================================= */
  function emptyStagesCatalog() {
    return {
      counts: { total: 0, s1_accum: 0, s2_cooled: 0, s3_igniting: 0, s4_exploded: 0, other: 0 },
      s3_igniting: [],
      s2_cooled: [],
      s1_accum: [],
      s4_exploded: [],
      topSessionsExpBtc: []
    };
  }

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !/(USDT|USDC|BUSD|FDUSD)$/.test(s)) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function numVal(v, fb = null) {
    if (Array.isArray(v)) {
      if (!v.length) return fb;
      const last = v[v.length - 1];
      const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : fb;
    }
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fb;
  }

  function sanitizeDbUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let u = raw.trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
    const mCfg = u.match(/databaseURL\s*:\s*["']([^"']+)["']/i);
    if (mCfg && mCfg[1]) u = mCfg[1].trim();
    const mProj = u.match(/console\.firebase\.google\.com\/.*\/project\/([a-z0-9-]+)/i);
    if (mProj && mProj[1]) return `https://${mProj[1]}-default-rtdb.firebaseio.com`;
    u = u.replace(/\/encryptos_v5.*$/i, '').replace(/\.json(?:\?.*)?$/i, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    try {
      const p = new URL(u);
      return (p.protocol === 'https:' || p.protocol === 'http:')
        ? p.origin + p.pathname.replace(/\/+$/, '')
        : '';
    } catch (_) {
      return '';
    }
  }

  function loadConfig() {
    const base = { enabled: true, dbUrl: DEFAULT_DB_URL, authSecret: '', autoRemoteRequest: true };
    try {
      const s = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (s && typeof s === 'object') {
        return { ...base, ...s, dbUrl: sanitizeDbUrl(s.dbUrl || '') || DEFAULT_DB_URL };
      }
    } catch (_) {}
    return base;
  }

  function saveConfig(partial = {}) {
    state.cfg = { ...state.cfg, ...partial };
    state.cfg.dbUrl = sanitizeDbUrl(state.cfg.dbUrl) || DEFAULT_DB_URL;
    try {
      localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(state.cfg));
      root.dispatchEvent?.(new CustomEvent('eq:cloud-config-updated', { detail: { ...state.cfg } }));
    } catch (_) {}
    updateBadge();
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
    return { ...state.cfg };
  }

  function isConfigured() {
    return Boolean(state.cfg.enabled && state.cfg.dbUrl && state.cfg.dbUrl.startsWith('https://'));
  }

  /* =========================================================================
   * 2. CLIENTE REST FIREBASE RTDB & TOAST STEALTH CARBONO
   * ========================================================================= */
  async function cloudReq(path, method = 'GET', body = null, custom = null) {
    const dbUrl = custom?.dbUrl || state.cfg.dbUrl;
    const sec = custom?.authSecret !== undefined ? custom.authSecret : (state.cfg.authSecret || '');
    if (!dbUrl || (!custom?.force && !state.cfg.enabled)) {
      return { ok: false, status: 0, data: null, err: 'OFF' };
    }
    const clean = String(path || '').replace(/^\/+/, '');
    const authQ = sec ? '?auth=' + encodeURIComponent(sec) : '';
    const url = `${dbUrl.replace(/\/+$/, '')}/encryptos_v5/${clean}.json${authQ}`;
    try {
      const opts = { method, cache: 'no-store', headers: { Accept: 'application/json' } };
      if (body !== null && method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      const res = await fetch(url, opts);
      const txt = await res.text().catch(() => '');
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
      return {
        ok: res.ok,
        status: res.status,
        data,
        err: res.ok ? '' : (data?.error || txt.slice(0, 120))
      };
    } catch (e) {
      return { ok: false, status: 0, data: null, err: String(e?.message || 'Erro de rede') };
    }
  }

  function toast(msg, isErr = false) {
    if (root.__EQ_CHART_BRIDGE__?.toast) {
      root.__EQ_CHART_BRIDGE__.toast(msg, isErr ? 'err' : 'ok');
      return;
    }
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('eq-cloud-mini-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-cloud-mini-toast';
      el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:2147483647;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.85);pointer-events:none;transition:opacity .22s ease;';
      document.body.appendChild(el);
    }
    el.style.color = isErr ? '#ff1e42' : '#00ff88';
    el.style.borderColor = isErr ? 'rgba(255,30,66,.45)' : 'rgba(0,255,136,.45)';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 3000);
  }

  function isTyping() {
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    if (!a) return false;
    const t = (a.tagName || '').toUpperCase();
    return t === 'TEXTAREA' || t === 'SELECT' || (t === 'INPUT' && !['button', 'checkbox', 'radio', 'submit'].includes(a.type));
  }

  function ensureSilentSyncStyle() {
    if (typeof document === 'undefined' || document.getElementById('eq-cloud-silent-css')) return;
    const st = document.createElement('style');
    st.id = 'eq-cloud-silent-css';
    st.textContent = 'body.eq-cloud-silent-tick #parseProgressWrap { display: none !important; }';
    (document.head || document.documentElement).appendChild(st);
  }

  /* =========================================================================
   * 3. DESCOMPACTADOR DA MATRIZ 500+ MOEDAS + RECÁLCULO SESSIONS/ESTÁGIOS
   * ========================================================================= */
  function unpackMatrix500(matrixObj, curatedCoins) {
    const cols = Array.isArray(matrixObj?.cols) ? matrixObj.cols : null;
    const rows = matrixObj?.rows;
    if (!cols || !rows || typeof rows !== 'object') return null;

    const colIdx = {};
    for (let i = 0; i < cols.length; i++) colIdx[cols[i]] = i;
    const g = (arr, k, fb = 0) => {
      const p = colIdx[k];
      if (p === undefined || p >= arr.length) return fb;
      const n = Number(arr[p]);
      return Number.isFinite(n) ? n : fb;
    };

    const out = {};
    for (const [rawKey, arr] of Object.entries(rows)) {
      if (SKIP_META_KEYS.has(String(rawKey || '').toLowerCase())) continue;
      if (!Array.isArray(arr) || !arr.length) continue;
      const sym = normSym(rawKey);
      if (sym.length < 5) continue;
      const p = g(arr, 'p', 0);
      if (p <= 0) continue;

      const obj = {
        price: p,
        'price:1m': p,
        'price_change:1D': g(arr, 'c1d', 0),
        'oi:5m': g(arr, 'oi5', 0),
        'oi_trend:5m': g(arr, 'oiTr5', 0),
        'oi_trend:4h': g(arr, 'oiTr4h', 0),
        'lsr:5m': g(arr, 'lsr5', 1.45),
        'lsr_trend:5m': g(arr, 'lsrTr5', 0),
        'lsr_trend:4h': g(arr, 'lsrTr4h', 0),
        'trades_second:1m': g(arr, 'tps1', 0),
        'trades_second:5m': g(arr, 'tps5', 0),
        'trades_second:30m': g(arr, 'tps30', 0),
        'trades_level:1m': g(arr, 'tl1', 0),
        'trades_level:5m': g(arr, 'tl5', 0),
        'exp:1m': g(arr, 'e1', 0),
        'exp:5m': g(arr, 'e5', 0),
        'exp:15m': g(arr, 'e15', 0),
        'exp:1h': g(arr, 'e1h', 0),
        'exp:4h': g(arr, 'e4h', 0),
        'exp_btc:1m': g(arr, 'eb1', 0),
        'exp_btc:5m': g(arr, 'eb5', 0),
        'exp_btc:15m': g(arr, 'eb15', 0),
        'exp_btc:1h': g(arr, 'eb1h', 0),
        'exp_btc:4h': g(arr, 'eb4h', 0),
        'rsi:1m': g(arr, 'rsi1', 50),
        'rsi:5m': g(arr, 'rsi5', 50),
        'rsi:15m': g(arr, 'rsi15', 50),
        'range_level:5m': g(arr, 'rng5', 0),
        'range_level:15m': g(arr, 'rng15', 0),
        'range_level:1h': g(arr, 'rng1h', 0),
        'range_level:4h': g(arr, 'rng4h', 0),
        'ema_trend:5m': g(arr, 'em5', 0),
        'ema_trend:1h': g(arr, 'em1h', 0),
        __tpsRatio: g(arr, 'tpsR', 1),
        __stage: g(arr, 'stg', 0),
        __stageScore: g(arr, 'stgSc', 0),
        __score4P: g(arr, 'sc4p', 0),
        __session: {
          hEb: g(arr, 'hEb', 0),
          pkEb: g(arr, 'pkEb', 0),
          hOi: g(arr, 'hOi', 0),
          hRng: g(arr, 'hRng', 0),
          hHft: g(arr, 'hHft', 0),
          cooled: Boolean(g(arr, 'cool', 0))
        }
      };

      const cur = curatedCoins?.[sym];
      if (cur && typeof cur === 'object') {
        for (const [ck, cv] of Object.entries(cur)) {
          if (Array.isArray(cv) && cv.length > 1) obj[ck] = cv;
          else if (obj[ck] === undefined) obj[ck] = cv;
        }
      }
      out[sym] = obj;
    }
    return Object.keys(out).length ? out : null;
  }

  function enrichStageAndSessionFallback(sym, obj, updateTick = true, forceRecalc = false) {
    if (!obj || typeof obj !== 'object') return;
    if (!forceRecalc && Number.isFinite(obj.__stage) && obj.__session && typeof obj.__session === 'object') return;

    const isBtc = sym === 'BTCUSDT';
    const eb5 = numVal(obj['exp_btc:5m'] ?? obj['exp_btc:1m'], 0);
    const eb15 = numVal(obj['exp_btc:15m'], eb5);
    const eb1h = numVal(obj['exp_btc:1h'], eb15);
    const e1 = numVal(obj['exp:1m'], 0);
    const e5 = numVal(obj['exp:5m'], e1);
    const oiTr5 = numVal(obj['oi_trend:5m'] ?? obj.oi_trend, 0);
    const oiTr4h = numVal(obj['oi_trend:4h'], 0);
    const lsr5 = numVal(obj['lsr:5m'] ?? obj.lsr, 1.45);
    const lsrTr5 = numVal(obj['lsr_trend:5m'] ?? obj.lsr_trend, 0);
    const rsi5 = numVal(obj['rsi:5m'] ?? obj['rsi:1m'], 50);
    const rsi15 = numVal(obj['rsi:15m'], rsi5);
    const tps1 = numVal(obj['trades_second:1m'] ?? obj.trades_second, 0);
    const tpsBase = Math.max(0.25, numVal(obj['trades_second:30m']) || numVal(obj['trades_second:5m']) || tps1 || 1);
    const tpsR = Number((tps1 / tpsBase).toFixed(2));
    const maxTl = Math.max(numVal(obj['trades_level:1m'], 0), numVal(obj['trades_level:5m'], 0));
    const maxRng = Math.max(numVal(obj['range_level:5m'], 0), numVal(obj['range_level:15m'], 0), numVal(obj['range_level:1h'], 0), numVal(obj['range_level:4h'], 0));

    const baseSess = (obj.__session && typeof obj.__session === 'object')
      ? {
          hEb: Number(obj.__session.hEb || 0),
          pkEb: Number(obj.__session.pkEb || 0),
          hOi: Number(obj.__session.hOi || 0),
          hRng: Number(obj.__session.hRng || 0),
          hHft: Number(obj.__session.hHft || 0)
        }
      : (state.localSessions.get(sym) || { hEb: 0, pkEb: 0, hOi: 0, hRng: 0, hHft: 0 });

    if (!isBtc && (updateTick || (forceRecalc && baseSess.hEb === 0 && eb5 >= 1.6))) {
      if (eb5 >= 1.6 || (eb15 >= 1.4 && eb1h > 0)) baseSess.hEb++;
      if (eb5 > baseSess.pkEb) baseSess.pkEb = Number(eb5.toFixed(2));
      if (updateTick) {
        if (oiTr5 > 0.25 && lsrTr5 < -0.20) baseSess.hOi++;
        if (maxRng >= 4) baseSess.hRng++;
        if (tpsR >= 1.40 || maxTl >= 2) baseSess.hHft++;
      }
      state.localSessions.set(sym, baseSess);
    }

    const p1 = Math.min(25, (oiTr5 > 0.3 ? 16 : oiTr5 > 0 ? 10 : 2) + (oiTr5 > 2 ? 6 : 0) + (oiTr4h > 2 ? 3 : 0));
    const p2 = Math.min(25, (lsrTr5 < -0.3 ? 16 : lsrTr5 < 0 ? 10 : 2) + (lsrTr5 < -2.5 ? 6 : 0) + (lsr5 < 1.35 ? 3 : 0));
    const p3 = Math.min(25, (maxTl >= 2 ? 11 : maxTl >= 1 ? 6 : 0) + (tpsR >= 1.8 ? 10 : tpsR >= 1.3 ? 6 : 1) + (maxRng >= 4 ? 4 : 0));
    let p4 = (e5 > 0 ? 8 : 0) + ((isBtc ? e5 > 1 : eb5 > 0) ? 10 : 0) + ((isBtc ? e5 > 2 : eb1h > 0) ? 7 : 0);
    if (rsi5 > 74 || rsi15 > 76) p4 = Math.max(0, p4 - 16);
    const sc4p = Math.round(p1 + p2 + p3 + Math.min(25, p4));

    const cooled = !isBtc && (baseSess.hEb >= 2 || baseSess.pkEb >= 2.8) && (eb1h > 0 || oiTr4h > 1.2) && rsi5 >= 36 && rsi5 <= 57 && tpsR <= 1.22;
    let stg = 0, stgSc = sc4p;
    if (!isBtc) {
      const hasCause = maxRng >= 3 || baseSess.hRng >= 2 || baseSess.hEb >= 2;
      if (hasCause && (oiTr5 > 0 || oiTr4h > 1.5) && lsrTr5 <= 0 && (tpsR >= 1.28 || maxTl >= 1) && (e1 > 0 || e5 > 0) && eb5 > 0 && rsi5 >= 45 && rsi5 <= 65 && e5 < 9.5) {
        stg = 3; stgSc = Math.min(99, sc4p + (maxRng >= 4 ? 10 : 5));
      } else if (cooled) {
        stg = 2; stgSc = Math.min(98, 54 + Math.min(20, baseSess.hEb * 3) + (maxRng >= 3 ? 8 : 0));
      } else if (maxRng >= 4 && rsi5 >= 38 && rsi5 <= 61 && Math.abs(e5) <= 4.5 && (oiTr5 >= 0 || oiTr4h > 1.0)) {
        stg = 1; stgSc = Math.min(96, 48 + maxRng * 6 + (oiTr5 > 0 ? 8 : 0));
      } else if ((sc4p >= 64 && (rsi5 > 65 || e5 >= 9.5)) || rsi5 >= 70 || e5 >= 12.0) {
        stg = 4; stgSc = sc4p;
      }
    }
    obj.__tpsRatio = tpsR;
    obj.__stage = stg;
    obj.__stageScore = stgSc;
    obj.__score4P = sc4p;
    obj.__session = { ...baseSess, cooled };
  }

  function rebuildStagesCatalog(coinsMap) {
    const cat = emptyStagesCatalog();
    const byStage = { 1: [], 2: [], 3: [], 4: [] };
    const sessionList = [];

    for (const [sym, obj] of Object.entries(coinsMap)) {
      if (sym === 'BTCUSDT' || !obj) continue;
      cat.counts.total++;
      const stg = Number(obj.__stage) || 0;
      const sess = obj.__session || {};
      const item = {
        symbol: sym,
        price: numVal(obj.price ?? obj['price:1m'], 0),
        chg1D: numVal(obj['price_change:1D'], 0),
        stage: stg,
        stageScore: Number(obj.__stageScore ?? obj.__score4P ?? 0),
        score4P: Number(obj.__score4P ?? 0),
        tps1m: numVal(obj['trades_second:1m'], 0),
        tpsRatio: Number(obj.__tpsRatio ?? 1),
        oiTrend5m: numVal(obj['oi_trend:5m'], 0),
        lsr5m: numVal(obj['lsr:5m'], null),
        lsrTrend5m: numVal(obj['lsr_trend:5m'], 0),
        exp5m: numVal(obj['exp:5m'], 0),
        expBtc5m: numVal(obj['exp_btc:5m'], 0),
        expBtc1h: numVal(obj['exp_btc:1h'], 0),
        rsi5m: numVal(obj['rsi:5m'], 50),
        maxRange: Math.max(numVal(obj['range_level:5m'], 0), numVal(obj['range_level:15m'], 0), numVal(obj['range_level:1h'], 0), numVal(obj['range_level:4h'], 0)),
        hEb: Number(sess.hEb || 0),
        pkEb: Number(sess.pkEb || 0),
        hOi: Number(sess.hOi || 0),
        hRng: Number(sess.hRng || 0),
        hHft: Number(sess.hHft || 0),
        cooled: Boolean(sess.cooled)
      };

      if (stg >= 1 && stg <= 4) byStage[stg].push(item);
      else cat.counts.other++;
      if (item.hEb > 0 || item.pkEb >= 2.0) sessionList.push(item);
    }

    for (const k of [1, 2, 3, 4]) {
      byStage[k].sort((a, b) => (b.stageScore - a.stageScore) || (b.tpsRatio - a.tpsRatio));
    }
    sessionList.sort((a, b) => (b.hEb - a.hEb) || (b.pkEb - a.pkEb));

    cat.counts.s1_accum = byStage[1].length;
    cat.counts.s2_cooled = byStage[2].length;
    cat.counts.s3_igniting = byStage[3].length;
    cat.counts.s4_exploded = byStage[4].length;
    cat.s1_accum = byStage[1];
    cat.s2_cooled = byStage[2];
    cat.s3_igniting = byStage[3];
    cat.s4_exploded = byStage[4];
    cat.topSessionsExpBtc = sessionList.slice(0, 60);
    return cat;
  }

  /* =========================================================================
   * 4. AUTO-HIDRATADOR REAL EXP_BTC (COM TETO ANTI-BAN BINANCE EM 500+ MOEDAS)
   * ========================================================================= */
  function calcEmaLast(vals, period) {
    if (!vals.length) return 0;
    const k = 2 / (period + 1);
    let ema = vals[0];
    for (let i = 1; i < vals.length; i++) ema = vals[i] * k + ema * (1 - k);
    return ema;
  }

  function calcSlope(vals, fP, sP) {
    if (vals.length < 4) return 0;
    const s = calcEmaLast(vals, sP);
    return s > 1e-12 ? Number((((calcEmaLast(vals, fP) - s) / s) * 1000).toFixed(2)) : 0;
  }

  async function fetch5mKlines(sym) {
    const urls = [
      `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=5m&limit=48`,
      `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=5m&limit=48`,
      `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=5m&limit=48`
    ];
    for (let i = 0; i < urls.length; i++) {
      try {
        const res = await fetch(urls[i]);
        if (!res.ok) continue;
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 12) {
          return arr.map((k) => ({ t: Math.floor(Number(k[0]) / 1000), c: parseFloat(k[4]) })).filter((x) => x.c > 0);
        }
      } catch (_) {}
    }
    return null;
  }

  function computeExpPackFrom5m(altBars, btcByTime, isBtc) {
    const closes = altBars.map((b) => b.c), closes15 = [];
    for (let i = altBars.length - 1; i >= 0; i -= 3) closes15.unshift(altBars[i].c);
    const e1 = calcSlope(closes.slice(-16), 3, 9), e5 = calcSlope(closes, 9, 21), e15 = calcSlope(closes15, 5, 12);
    if (isBtc) return { 'exp:1m': e1, 'exp:5m': e5, 'exp:15m': e15, price: closes[closes.length - 1] };

    let lastBtc = 1;
    for (const v of btcByTime.values()) { lastBtc = v; break; }
    const r5 = altBars.map((b) => { if (btcByTime.has(b.t)) lastBtc = btcByTime.get(b.t); return b.c / Math.max(1e-9, lastBtc); });
    const r15 = [], r30 = [];
    for (let i = r5.length - 1; i >= 0; i -= 3) r15.unshift(r5[i]);
    for (let i = r5.length - 1; i >= 0; i -= 6) r30.unshift(r5[i]);
    return {
      'exp:1m': e1, 'exp:5m': e5, 'exp:15m': e15,
      'exp_btc:1m': calcSlope(r5.slice(-16), 3, 9),
      'exp_btc:5m': calcSlope(r5, 6, 18),
      'exp_btc:15m': calcSlope(r15, 5, 12),
      'exp_btc:1h': calcSlope(r30, 3, 8)
    };
  }

  function applyExpPack(coinObj, pack) {
    if (!coinObj || !pack) return;
    for (const [k, val] of Object.entries(pack)) {
      if (k === 'price') continue;
      const cur = numVal(coinObj[k]);
      if (cur === null || (k.startsWith('exp_btc:') && cur === 0)) coinObj[k] = val;
    }
  }

  function batchNeedsRealExpBtc(coinsMap) {
    const syms = Object.keys(coinsMap).filter((s) => s !== 'BTCUSDT');
    if (!syms.length) return false;
    let nonZero = 0;
    for (let i = 0; i < syms.length; i++) {
      const v = numVal(coinsMap[syms[i]]?.['exp_btc:5m']);
      if (v !== null && Math.abs(v) > 0.001) nonZero++;
    }
    return nonZero < Math.max(1, Math.floor(syms.length * 0.08));
  }

  async function hydrateMissingExpBtcFromBinance() {
    if (state.hydratingExp) return;
    const allAlts = Object.keys(state.coins).filter((s) => s !== 'BTCUSDT');
    if (!allAlts.length) return;

    state.hydratingExp = true;
    try {
      const now = Date.now();
      let btcEntry = state.expCache.get('BTCUSDT');
      if (!btcEntry || now - btcEntry.ts > EXP_CACHE_TTL_MS) {
        const btcBars = await fetch5mKlines('BTCUSDT');
        if (!btcBars) return;
        const byTime = new Map(btcBars.map((b) => [b.t, b.c]));
        btcEntry = { ts: now, byTime, pack: computeExpPackFrom5m(btcBars, byTime, true) };
        state.expCache.set('BTCUSDT', btcEntry);
      }
      if (state.coins.BTCUSDT) applyExpPack(state.coins.BTCUSDT, btcEntry.pack);

      const rawActive = typeof document !== 'undefined'
        ? (document.getElementById('sym-input')?.value || document.getElementById('reportSymbolSelect')?.value || '')
        : '';
      const activeSym = rawActive ? normSym(rawActive) : '';

      const prioritySyms = allAlts.sort((a, b) => {
        if (a === activeSym) return -1;
        if (b === activeSym) return 1;
        const ca = state.coins[a], cb = state.coins[b];
        const prioA = (ca.__stage === 3 ? 40 : ca.__stage === 2 ? 30 : ca.__stage === 1 ? 20 : 0) + (ca.__score4P || 0);
        const prioB = (cb.__stage === 3 ? 40 : cb.__stage === 2 ? 30 : cb.__stage === 1 ? 20 : 0) + (cb.__score4P || 0);
        return prioB - prioA;
      }).slice(0, MAX_BINANCE_HYDRATE_COINS);

      const toFetch = [];
      let updated = false;
      for (const sym of prioritySyms) {
        const c = state.expCache.get(sym);
        if (c && now - c.ts <= EXP_CACHE_TTL_MS) {
          applyExpPack(state.coins[sym], c.pack);
          enrichStageAndSessionFallback(sym, state.coins[sym], false, true);
          updated = true;
        } else toFetch.push(sym);
      }

      for (let off = 0; off < toFetch.length; off += 8) {
        const chunk = toFetch.slice(off, off + 8);
        const resArr = await Promise.all(chunk.map(fetch5mKlines));
        for (let k = 0; k < chunk.length; k++) {
          const sym = chunk[k], bars = resArr[k];
          if (!bars || !state.coins[sym]) continue;
          const pack = computeExpPackFrom5m(bars, btcEntry.byTime, false);
          state.expCache.set(sym, { ts: Date.now(), pack });
          applyExpPack(state.coins[sym], pack);
          enrichStageAndSessionFallback(sym, state.coins[sym], false, true);
          updated = true;
        }
      }

      if (updated) {
        state.stagesCatalog = rebuildStagesCatalog(state.coins);
        publishCoinsToPages(state.coins, state.lastTs || Date.now(), false, null);
      }
    } catch (_) {
    } finally {
      state.hydratingExp = false;
    }
  }

  /* =========================================================================
   * 5. INGESTÃO DO LOTE 500+ MOEDAS & DISTRIBUIÇÃO SEM FLICKER P/ AS 3 TELAS
   * ========================================================================= */
  function publishCoinsToPages(pureCoins, ts, isFirst, compactCachePayload) {
    const cnt = Object.keys(pureCoins).length;
    if (!cnt) return;

    const forScanner = {};
    for (const [sym, v] of Object.entries(pureCoins)) {
      const copy = { ...v };
      if (!Array.isArray(copy['trades_second:1m'])) {
        const live = numVal(copy['trades_second:1m'] ?? copy.trades_second);
        const base = Math.max(0.25, numVal(copy['trades_second:30m']) || numVal(copy['trades_second:5m']) || live || 1);
        if (live !== null) copy['trades_second:1m'] = [base, base, base, base, live];
      }
      forScanner[sym] = copy;
    }

    root.__ENCRYPTOS_CLOUD_LATEST__ = {
      ...state.meta,
      ts,
      coinCount: cnt,
      sessionTicks: state.sessionTicks,
      stagesSummary: state.stagesSummary,
      stagesCatalog: state.stagesCatalog,
      coins: pureCoins
    };

    if (compactCachePayload) {
      try { localStorage.setItem(CLOUD_LATEST_KEY, JSON.stringify(compactCachePayload)); } catch (_) {}
    }

    try {
      root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { data: pureCoins, ts, coinCount: cnt, fromCloud: true } }));
      root.dispatchEvent?.(new CustomEvent('eq:stages-updated', { detail: { ts, coinCount: cnt, sessionTicks: state.sessionTicks, catalog: state.stagesCatalog } }));
    } catch (_) {}

    if (typeof root.onEAssetsSync === 'function' && (isFirst || !isTyping())) {
      ensureSilentSyncStyle();
      if (!isFirst && typeof document !== 'undefined') document.body?.classList.add('eq-cloud-silent-tick');
      const hr = new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      Promise.resolve(root.onEAssetsSync(JSON.stringify({ data: forScanner }), `☁️ Radar ${cnt}m ${hr}`)).finally(() => {
        if (typeof document !== 'undefined') {
          document.body?.classList.remove('eq-cloud-silent-tick');
          if (!isFirst) {
            document.getElementById('parseProgressWrap')?.classList.add('hidden');
            ['toastContainer', 'toast-wrap'].forEach((id) => {
              const w = document.getElementById(id);
              if (w) {
                Array.from(w.children).forEach((c) => {
                  if (/moedas processadas|Scanner sincronizado/i.test(c.textContent || '')) c.remove();
                });
              }
            });
          }
        }
        try { root.EncryptosObsidianHUD?.refresh?.(); } catch (_) {}
      });
      state.syncCount++;
    }
    updateBadge();
  }

  function ingestBatch(batch, force = false) {
    if (!batch || typeof batch !== 'object') return false;
    const ts = Number(batch.ts || Date.now());
    if (!force && ts <= state.lastTs && state.syncCount > 0) {
      updateBadge();
      return false;
    }

    const rawDict = (batch.coins && typeof batch.coins === 'object' && !Array.isArray(batch.coins))
      ? batch.coins
      : ((batch.data && typeof batch.data === 'object' && !Array.isArray(batch.data)) ? batch.data : {});
    const unpacked500 = batch.matrix ? unpackMatrix500(batch.matrix, rawDict) : null;
    const sourceMap = unpacked500 || rawDict;
    if (!sourceMap || typeof sourceMap !== 'object' || Array.isArray(sourceMap)) return false;

    const now = Date.now();
    const pure = {};
    const btcSnap = sourceMap.BTCUSDT || state.expCache.get('BTCUSDT')?.pack || null;

    for (const [k, v] of Object.entries(sourceMap)) {
      if (SKIP_META_KEYS.has(String(k || '').toLowerCase())) continue;
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const sym = normSym(k);
      if (sym.length < 5) continue;
      const pCheck = numVal(v.price ?? v['price:1m'] ?? v['price:5m'], 0);
      if (pCheck <= 0) continue;

      const obj = { ...v };
      const cachedExp = state.expCache.get(sym);
      let hadCachedExp = false;
      if (cachedExp && now - cachedExp.ts <= EXP_CACHE_TTL_MS) {
        applyExpPack(obj, cachedExp.pack);
        hadCachedExp = true;
      }
      if (btcSnap && sym !== 'BTCUSDT') {
        for (const tf of ['1m', '5m', '15m', '1h', '4h']) {
          const curEb = numVal(obj[`exp_btc:${tf}`]);
          if (curEb === null || curEb === 0) {
            const ae = numVal(obj[`exp:${tf}`]), be = numVal(btcSnap[`exp:${tf}`]);
            if (ae !== null && be !== null && (ae !== 0 || be !== 0)) obj[`exp_btc:${tf}`] = Number((ae - be).toFixed(2));
          }
        }
      }

      if (!unpacked500 || hadCachedExp) {
        enrichStageAndSessionFallback(sym, obj, !unpacked500, hadCachedExp);
      }

      let ring = state.ringHistory.get(sym);
      if (!ring) { ring = []; state.ringHistory.set(sym, ring); }
      const lastTick = ring[ring.length - 1];
      if (!lastTick || ts > lastTick.ts) {
        ring.push({ ts, oi: numVal(obj['oi:5m']), lsr: numVal(obj['lsr:5m']), price: pCheck });
        if (ring.length > MAX_RING_HISTORY) ring.shift();
      }
      obj.__cloudHistory = ring;
      pure[sym] = obj;
    }

    const cnt = Object.keys(pure).length;
    if (!cnt) return false;

    const isFirst = force || state.syncCount === 0;
    state.lastTs = ts;
    state.coins = pure;
    state.sessionTicks = Number(batch.sessionTicks || state.sessionTicks + 1);
    state.stagesCatalog = rebuildStagesCatalog(pure);
    state.stagesSummary = batch.stagesSummary || { counts: state.stagesCatalog.counts };
    state.meta = {
      ts,
      coinCount: cnt,
      sessionTicks: state.sessionTicks,
      format: batch.format || (unpacked500 ? 'matrix500' : 'compacted'),
      source: batch.source || 'Cloud500'
    };

    const compactSave = batch.matrix
      ? { schema: batch.schema, source: batch.source, format: batch.format, ts, coinCount: cnt, sessionTicks: state.sessionTicks, stagesSummary: state.stagesSummary, matrix: batch.matrix, coins: rawDict }
      : { ...state.meta, coins: pure };

    publishCoinsToPages(pure, ts, isFirst, compactSave);

    if (batchNeedsRealExpBtc(pure)) hydrateMissingExpBtcFromBinance();
    return true;
  }

  async function pullStandardizedBatchFromCloud(force = false) {
    if (!isConfigured()) { updateBadge(); return { ok: false, coinCount: 0 }; }
    const r = await cloudReq('standardized_latest', 'GET');
    if (r.ok && r.data) ingestBatch(r.data, force);
    updateBadge();
    return { ok: r.ok, coinCount: Object.keys(state.coins).length };
  }

  async function testCloudConnection(rawUrl, rawSec) {
    const clean = sanitizeDbUrl(rawUrl || state.cfg.dbUrl || DEFAULT_DB_URL);
    if (!clean) return { ok: false, reason: 'URL inválida. Use https://seu-banco.firebaseio.com' };
    let sec = String(rawSec ?? state.cfg.authSecret ?? '').trim();
    let r = await cloudReq('standardized_latest', 'GET', null, { dbUrl: clean, authSecret: sec, force: true });
    if ((r.status === 401 || r.status === 403) && sec) {
      const retry = await cloudReq('standardized_latest', 'GET', null, { dbUrl: clean, authSecret: '', force: true });
      if (retry.ok) { sec = ''; r = retry; }
    }
    if (r.status === 401 || r.status === 403) return { ok: false, reason: 'HTTP 401: verifique as Regras do Realtime Database.' };
    if (!r.ok) return { ok: false, reason: `Falha HTTP ${r.status || 'CORS'} (${r.err}).` };
    saveConfig({ dbUrl: clean, authSecret: sec, enabled: true });
    if (r.data) ingestBatch(r.data, true);
    return { ok: true, url: clean, coinCount: Object.keys(state.coins).length };
  }

  async function pullCoinFromCloud(rawSym) {
    const sym = normSym(rawSym);
    if (state.coins[sym]) {
      try { root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { [sym]: state.coins[sym], fromCloud: true } })); } catch (_) {}
    }
    if (!isConfigured()) return { foundTimeline: false };
    const tl = await cloudReq(`timelines/${sym}`, 'GET');
    if (tl.ok && Array.isArray(tl.data?.rows) && tl.data.rows.length) {
      try { localStorage.setItem(`eq_cloud_cache_tl_${sym}`, JSON.stringify(tl.data)); } catch (_) {}
      try { root.dispatchEvent?.(new CustomEvent('eq94:timeline-data', { detail: { ...tl.data, symbol: sym, fromCloud: true } })); } catch (_) {}
      return { foundTimeline: true, tlCloud: tl.data };
    }
    return { foundTimeline: false };
  }

  async function requestRemoteTimelineHarvest(rawSym, silent = true) {
    if (!isConfigured()) { if (!silent) openCloudModal(); return false; }
    const sym = normSym(rawSym), ts = Date.now();
    await cloudReq('remote_queue', 'PUT', { id: `${sym}_${ts}`, symbol: sym, ts, status: 'PENDING' });
    if (!silent) toast(`☁️ Pedido Timeline 1m enviado (${sym})!`);
    return true;
  }

  /* =========================================================================
   * 6. BADGE, MODAL STEALTH CARBONO & AUTO-LOADER MODULAR SEM 404
   * ========================================================================= */
  function updateBadge() {
    if (typeof document === 'undefined') return;
    const btn = document.getElementById('btn-cloud-sync');
    if (!btn) return;
    btn.onclick = (e) => { e?.preventDefault(); openCloudModal(); };
    if (!isConfigured()) { btn.textContent = '☁️ OFF'; return; }
    const cnt = Object.keys(state.coins).length;
    const live = cnt > 0 && (Date.now() - state.lastTs) < 95000;
    const s3 = state.stagesCatalog.counts.s3_igniting || 0;
    btn.textContent = cnt > 0 ? (live ? `☁️ ${cnt}m${s3 > 0 ? ` • 🎯${s3}` : ''}` : `☁️ ${cnt}m`) : '☁️ Nuvem';
  }

  function openCloudModal() {
    if (typeof document === 'undefined' || !document.body) return;
    let m = document.getElementById('eq-cloud-modal-v27');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-cloud-modal-v27';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:12px;padding-bottom:max(12px,env(safe-area-inset-bottom));font-family:"JetBrains Mono",monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }

    const cnt = Object.keys(state.coins).length;
    const c = state.stagesCatalog.counts;
    const stCol = cnt > 0 ? '#00ff88' : '#f97316';

    m.innerHTML = `
      <div style="width:100%;max-width:450px;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:16px;color:#f4f4f5;font-size:12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 24px 56px rgba(0,0,0,.92);font-variant-numeric:tabular-nums;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;border-bottom:1px solid #232329;padding-bottom:10px;">
          <strong style="color:#f4f4f5;font-size:12.5px;">☁️ Radar 500+ &amp; Sessions (v2.9.1)</strong>
          <button id="eq-cm-close" type="button" style="background:#141418;color:#8a8a95;border:1px solid #232329;border-radius:9px;padding:4px 10px;font-weight:700;cursor:pointer;">✕</button>
        </div>
        <div style="font-size:11px;color:#8a8a95;margin-bottom:10px;">
          Status: <strong style="color:${stCol};">${cnt > 0 ? `LIVE • ${cnt} moedas (${state.sessionTicks} leituras Sessions)` : 'Aguardando sincronização'}</strong>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px;text-align:center;font-size:10px;">
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">🎯 Raiz</span><strong style="color:#00ff88;font-size:13px;">${c.s3_igniting}</strong></div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">🧬 Esfriou</span><strong style="color:#22c55e;font-size:13px;">${c.s2_cooled}</strong></div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">📦 Mola</span><strong style="color:#f97316;font-size:13px;">${c.s1_accum}</strong></div>
          <div style="background:#050506;border:1px solid #232329;border-radius:10px;padding:6px 4px;"><span style="color:#8a8a95;display:block;">🚀 Topo</span><strong style="color:#ff1e42;font-size:13px;">${c.s4_exploded}</strong></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
          <input id="eq-cm-url" type="url" value="${state.cfg.dbUrl || DEFAULT_DB_URL}" placeholder="https://encryptos-cloud-default-rtdb.firebaseio.com"
            style="width:100%;background:#050506;color:#f4f4f5;border:1px solid #232329;border-radius:11px;padding:9px 11px;font:16px 'JetBrains Mono',monospace;box-sizing:border-box;outline:none;" />
          <input id="eq-cm-sec" type="password" value="${state.cfg.authSecret || ''}" placeholder="Auth Secret / Token (Opcional)"
            style="width:100%;background:#050506;color:#f4f4f5;border:1px solid #232329;border-radius:11px;padding:9px 11px;font:16px 'JetBrains Mono',monospace;box-sizing:border-box;outline:none;" />
        </div>
        <div id="eq-cm-status" style="display:none;font-size:11px;padding:9px 11px;border-radius:11px;background:#050506;border:1px solid #232329;margin-bottom:12px;"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button id="eq-cm-pull" type="button" style="background:#141418;color:#f4f4f5;border:1px solid #32323b;border-radius:11px;padding:9px 13px;font-weight:700;font-size:11.5px;cursor:pointer;">🔄 Puxar Agora</button>
          <button id="eq-cm-save" type="button" style="background:#00ff88;color:#050506;border:0;border-radius:11px;padding:9px 15px;font-weight:800;font-size:11.5px;cursor:pointer;">Salvar &amp; Testar</button>
        </div>
      </div>
    `;
    m.style.display = 'flex';

    document.getElementById('eq-cm-close').onclick = () => { m.style.display = 'none'; };
    document.getElementById('eq-cm-pull').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block'; st.style.color = '#9ca3af'; st.textContent = '⏳ Puxando matriz 500+ da nuvem...';
      const res = await pullStandardizedBatchFromCloud(true);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Sincronizado (${res.coinCount} moedas)!` : '❌ Falha ao puxar da nuvem.';
    };
    document.getElementById('eq-cm-save').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block'; st.style.color = '#9ca3af'; st.textContent = '⏳ Testando conexão com o Firebase...';
      const res = await testCloudConnection(document.getElementById('eq-cm-url').value, document.getElementById('eq-cm-sec').value);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Conectado! (${res.coinCount} moedas carregadas)` : `❌ ${res.reason}`;
      if (res.ok) setTimeout(() => { m.style.display = 'none'; }, 750);
    };
  }

  function startAutoPolling() {
    if (state.timer) clearInterval(state.timer);
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
    state.timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isConfigured()) pullStandardizedBatchFromCloud(false);
    }, 15000);
  }

  function loadEnhancerModules() {
    if (typeof document === 'undefined') return;
    const loadOnce = (globalName, src) => {
      try {
        const fileBase = src.split('/').pop().split('?')[0];
        if (root[globalName] || document.querySelector(`script[data-eq-mod="${globalName}"], script[src*="${fileBase}"]`)) return;
        const sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.setAttribute('data-eq-mod', globalName);
        sc.onerror = () => {};
        (document.head || document.documentElement).appendChild(sc);
      } catch (_) {}
    };
    loadOnce('EncryptosObsidianHUD', './js/ui/obsidian-hud-fx.js?v=1.1.0');
    setTimeout(() => {
      loadOnce('EncryptosRealML', './js/ml/ml-brain-bridge.js?v=2.1.1');
      loadOnce('EncryptosFuturesEnhancer', './js/strategy/futures-6pillars-enhancer.js?v=4.0');
      loadOnce('EncryptosContextRouter', './js/ml/contextual-strategy-router.js?v=1.1.0');
      loadOnce('EncryptosRealityValidator', './js/strategy/backtest-reality-validator.js?v=1.0');
    }, 280);
  }

  const api = {
    VERSION: '2.9.1',
    getConfig: () => ({ ...state.cfg }),
    saveConfig,
    isConfigured,
    openCloudModal,
    testCloudConnection,
    pullStandardizedBatchFromCloud,
    pullCoinFromCloud,
    requestRemoteTimelineHarvest,
    hydrateMissingExpBtcFromBinance,
    unpackMatrix500,
    getStagesCatalog: () => state.stagesCatalog,
    getLatestBatch: () => (Object.keys(state.coins).length ? {
      ...state.meta,
      sessionTicks: state.sessionTicks,
      stagesSummary: state.stagesSummary,
      stagesCatalog: state.stagesCatalog,
      coins: state.coins
    } : null),
    getCoinSnapshot: (sym) => state.coins[normSym(sym)] || null,
    getCoinTimeline: (sym) => {
      try {
        const cached = JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${normSym(sym)}`) || 'null');
        return Array.isArray(cached?.rows) ? cached.rows : [];
      } catch (_) { return []; }
    }
  };

  root.EncryptosCloudSync = api;

  if (typeof document !== 'undefined') {
    const bootCloud = () => {
      loadEnhancerModules();
      try {
        const cached = JSON.parse(localStorage.getItem(CLOUD_LATEST_KEY) || 'null');
        if (cached && (cached.matrix || (cached.coins && Object.keys(cached.coins).length))) {
          ingestBatch(cached, false);
        }
      } catch (_) {}
      updateBadge();
      startAutoPolling();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootCloud);
    else bootCloud();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

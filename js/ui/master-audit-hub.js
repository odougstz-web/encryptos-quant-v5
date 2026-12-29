/**
 * ENCRYPTOS MASTER AUDIT & ML HUB — js/ui/master-audit-hub.js (v1.4.0)
 * Botão Mestre Único (Zero Build / Vanilla JS IIFE / Safari iOS / Stealth Carbono).
 * Reúne em 1 painel: Acertos (Aprender) · Erros (Corrigir) · Vetados vs. Entraria (Sincronia)
 * · Top Altas Perdidas do Dia (Raiz t0 + 12 Agentes) · Envio Direto p/ ML 16D · Cópia do Dossiê.
 */
(function (root) {
  'use strict';

  if (root.EncryptosMasterAuditHub && root.EncryptosMasterAuditHub.VERSION === '1.4.0') {
    return;
  }

  const VERSION = '1.4.0';
  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const SB_CFG_KEY = 'eq_supabase_direct_cfg_v1';
  const RISK_STORE_KEY = 'eq5_risk_paperbot_state_v1';
  const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const ROUNDTRIP_COST_PCT = 0.15;

  const TF_SEC = Object.freeze({
    '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400
  });

  const NO_SURF_SYMBOLS = new Set([
    'BTCUSDT', 'ETHUSDT', 'XAUTUSDT', 'PAXGUSDT', 'USDCUSDT', 'FDUSDUSDT',
    'BUSDUSDT', 'TUSDUSDT', 'USDPUSDT', 'DAIUSDT', 'EURUSDT', 'BTCDOMUSDT', 'DEFIUSDT', 'ALLUSDT'
  ]);

  const FEATURE_NAMES = Object.freeze([
    'OI_Fluxo', 'LSR_Squeeze', 'Compressao_R3_R5', 'Salto_TPS_HFT',
    'CVD_Agressor_4v', 'Forca_vs_BTC', 'Sweep_Reload_LPS', 'Saida_Caixa_SOS',
    'Fechamento_AntiTrap', 'Proximidade_Base_ATR', 'Aceleracao_EXP_USD', 'RSI_Saudavel',
    'Regime_BTC_Seguro', 'Ima_vs_Vacuo_Liquidez', 'Expansao_Volume', 'Alinhamento_EMAs'
  ]);

  const STATE = {
    open: false,
    running: false,
    savingMl: false,
    activeTab: 'missed',
    tf: '15m',
    followCloud: true,
    progressPct: 0,
    progressMsg: 'Pronto para auditar Bot, 12 Agentes e Top Altas do Dia.',
    auditData: null,
    selectedIds: new Set(),
    klineCache: new Map(),
    lastDossierText: ''
  };

  /* =========================================================================
   * 1. UTILITÁRIOS SEGUROS (SAFARI iOS, FORMATAÇÃO, FIREBASE & SUPABASE)
   * ========================================================================= */
  function safeJsonParse(raw, fb = null) {
    try { return raw ? JSON.parse(raw) : fb; } catch (_) { return fb; }
  }

  function safeLsGet(key, fb = null) {
    try { return safeJsonParse(root.localStorage?.getItem(key), fb); } catch (_) { return fb; }
  }

  function safeNum(v, dec = 2) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(dec)) : null;
  }

  function clamp(v, lo = -1, hi = 1) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return n < lo ? lo : n > hi ? hi : Number(n.toFixed(4));
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-Math.max(-14, Math.min(14, z))));
  }

  function isValidVec16(v) {
    return Array.isArray(v) && v.length === 16 && v.every((x) => Number.isFinite(Number(x)));
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function fmtPrice(p) {
    const n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1000) return n.toFixed(1);
    if (n >= 10) return n.toFixed(3);
    if (n >= 1) return n.toFixed(4);
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, dec = 1, suffix = '%') {
    const n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return `${n >= 0 ? '+' : ''}${n.toFixed(dec)}${suffix}`;
  }

  function getCloudCfg() {
    const saved = safeLsGet(CLOUD_CFG_KEY, null);
    let url = String(saved?.dbUrl || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
    url = url.replace(/\/encryptos_v5.*$/i, '').replace(/\.json(?:\?.*)?$/i, '');
    if (!/^https?:\/\//i.test(url)) url = DEFAULT_CLOUD_URL;
    return { dbUrl: url, authSecret: String(saved?.authSecret || '').trim() };
  }

  function getSupabaseCfg() {
    const saved = safeLsGet(SB_CFG_KEY, null);
    if (!saved || !saved.url || !saved.key) return null;
    const url = String(saved.url).trim().replace(/\/+$/, '').replace(/\/rest\/v1.*$/i, '');
    const key = String(saved.key).trim();
    return (url.startsWith('https://') && key.length >= 16) ? { url, key } : null;
  }

  function buildSbHeaders(key, extra = {}) {
    const hdrs = { apikey: key, ...extra };
    if (String(key).startsWith('eyJ')) hdrs.Authorization = `Bearer ${key}`;
    return hdrs;
  }

  async function fbRequest(cfg, nodePath, method = 'GET', bodyObj = null, timeoutMs = 5500) {
    if (!cfg?.dbUrl || typeof fetch !== 'function') return null;
    const clean = String(nodePath || '').replace(/^\/+/, '');
    const authQ = cfg.authSecret ? `?auth=${encodeURIComponent(cfg.authSecret)}` : '';
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tm = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const opts = {
        method,
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: ctrl ? ctrl.signal : undefined
      };
      if (bodyObj !== null && method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(bodyObj);
      }
      const res = await fetch(`${cfg.dbUrl}/encryptos_v5/${clean}.json${authQ}`, opts);
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    } finally {
      if (tm) clearTimeout(tm);
    }
  }

  function showToast(msg, tone = 'info') {
    if (typeof root.__EQ_CHART_BRIDGE__?.toast === 'function') {
      try { root.__EQ_CHART_BRIDGE__.toast(msg, tone); return; } catch (_) {}
    }
    if (typeof document === 'undefined' || !document.body) return;
    let wrap = document.getElementById('eq-mah-toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'eq-mah-toast-wrap';
      wrap.style.cssText = [
        'position:fixed', 'top:max(0.75rem, env(safe-area-inset-top))', 'right:0.75rem', 'left:0.75rem',
        'max-width:25rem', 'margin-left:auto', 'z-index:100020', 'display:flex', 'flex-direction:column',
        'gap:6px', 'pointer-events:none', 'font-family:"JetBrains Mono",monospace'
      ].join(';');
      document.body.appendChild(wrap);
    }
    const palette = {
      ok: 'border:1px solid rgba(0,255,136,0.55);color:#00ff88;',
      err: 'border:1px solid rgba(255,30,66,0.55);color:#ff1e42;',
      warn: 'border:1px solid rgba(249,115,22,0.55);color:#f97316;',
      info: 'border:1px solid #32323b;color:#f4f4f5;'
    };
    const div = document.createElement('div');
    div.style.cssText = `background:#0c0c0e;${palette[tone] || palette.info}padding:9px 12px;border-radius:12px;font-size:11px;font-weight:700;box-shadow:0 12px 30px rgba(0,0,0,0.8);backdrop-filter:blur(8px);`;
    div.textContent = String(msg || '');
    wrap.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 220ms ease';
      setTimeout(() => div.remove(), 240);
    }, 3400);
  }

  /* =========================================================================
   * 2. BUSCA DE MERCADO (PERP-FIRST BINANCE FUTURES + FALLBACK SPOT)
   * ========================================================================= */
  async function fetchKlines(symbol, tf = '15m', limit = 180, endSec = null) {
    const sym = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const key = `${sym}_${tf}_${limit}_${endSec ?? "live"}`;
    const cached = STATE.klineCache.get(key);
    if (cached && Date.now() - cached.ts < 60000) return cached.rows;

    const urls = [
      `https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(tf)}&limit=${limit}`,
      `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(tf)}&limit=${limit}`
    ];

    // Historical comparisons require the same futures market and close boundary.
    if (endSec != null) {
      urls.length = 1;
      urls[0] += '&endTime=' + (endSec * 1000 - 1);
    }
    for (const url of urls) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tm = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
      try {
        const res = await fetch(url, { signal: ctrl ? ctrl.signal : undefined });
        if (!res.ok) continue;
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 45) {
          const rows = arr.map((k) => {
            const close = Number(k[4]);
            const quoteVol = Number(k[7]) || (Number(k[5]) * close);
            const buy = k[10] == null || k[10] === '' ? null : Number(k[10]);
            const buyQuote = Number.isFinite(buy) && buy >= 0 && buy <= quoteVol ? buy : (quoteVol * (close >= Number(k[1]) ? 0.54 : 0.46));
            const marketSource = url.includes('fapi.') ? 'BINANCE_USDM' : 'BINANCE_SPOT';
            return {
              time: Math.floor(Number(k[0]) / 1000),
              closeSec: (Number(k[6]) + 1) / 1000,
              marketSource, marketSymbol:sym, marketTf:tf,
              open: Number(k[1]),
              high: Number(k[2]),
              low: Number(k[3]),
              close,
              volume: quoteVol,
              trades: Number(k[8]) || 0,
              observedBuyQuote: root.EncryptosLiquidityWatch?.observedBuy(k, url.includes('fapi.')),
              measuredTaker: Number(k[7]) > 0 && Number.isFinite(buy) && buy >= 0 && buy <= Number(k[7]),
              takerBuyVol: buyQuote,
              marketType: url.includes('fapi.') ? 'PERP' : 'SPOT'
            };
          });
          STATE.klineCache.set(key, { ts: Date.now(), rows });
          return rows;
        }
      } catch (_) {
      } finally {
        if (tm) clearTimeout(tm);
      }
    }
    return null;
  }

  async function fetchTop24hAltGainers(maxCount = 12) {
    const urls = [
      'https://fapi.binance.com/fapi/v1/ticker/24hr',
      'https://data-api.binance.vision/api/v3/ticker/24hr'
    ];
    for (const url of urls) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tm = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
      try {
        const res = await fetch(url, { signal: ctrl ? ctrl.signal : undefined });
        if (!res.ok) continue;
        const arr = await res.json();
        if (!Array.isArray(arr) || !arr.length) continue;
        return arr
          .map((t) => ({
            symbol: String(t.symbol || '').toUpperCase(),
            chg24h: Number(t.priceChangePercent) || 0,
            quoteVol: Number(t.quoteVolume) || 0,
            lastPrice: Number(t.lastPrice) || 0,
            high24h: Number(t.highPrice) || 0,
            low24h: Number(t.lowPrice) || 0
          }))
          .filter((t) =>
            t.symbol.endsWith('USDT') &&
            !NO_SURF_SYMBOLS.has(t.symbol) &&
            t.lastPrice > 0 &&
            t.quoteVol >= 8000000 &&
            t.chg24h >= 10.0
          )
          .sort((a, b) => b.chg24h - a.chg24h)
          .slice(0, maxCount);
      } catch (_) {
      } finally {
        if (tm) clearTimeout(tm);
      }
    }
    return [];
  }

  function unpackEassetsMap(stdLatest) {
    const map = {};
    const nativeTop = Array.isArray(stdLatest?.stagesSummary?.nativeTopOrder)
      ? stdLatest.stagesSummary.nativeTopOrder.map((s) => String(s).toUpperCase())
      : [];

    const direct = stdLatest?.coins || stdLatest?.data || {};
    for (const [k, v] of Object.entries(direct)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) map[k.toUpperCase()] = v;
    }

    const mat = stdLatest?.matrix;
    if (mat && Array.isArray(mat.cols) && mat.rows && typeof mat.rows === 'object') {
      const idx = {};
      mat.cols.forEach((c, i) => { idx[c] = i; });
      const getVal = (arr, col, fb = null) => {
        const pos = idx[col];
        if (pos === undefined || pos >= arr.length) return fb;
        const n = Number(arr[pos]);
        return Number.isFinite(n) ? n : fb;
      };
      for (const [rawSym, row] of Object.entries(mat.rows)) {
        if (!Array.isArray(row)) continue;
        const sym = rawSym.toUpperCase().endsWith('USDT') ? rawSym.toUpperCase() : `${rawSym.toUpperCase()}USDT`;
        if (!map[sym]) {
          map[sym] = {
            price: getVal(row, 'p', 0),
            'oi_trend:5m': getVal(row, 'oiTr5', null),
            'oi_trend:4h': getVal(row, 'oiTr4h', null),
            'lsr:5m': getVal(row, 'lsr5', null),
            'lsr_trend:5m': getVal(row, 'lsrTr5', null),
            'trades_second:1m': getVal(row, 'tps1', null),
            __tpsRatio: getVal(row, 'tpsR', null),
            'exp:5m': getVal(row, 'e5', null),
            'exp_btc:5m': getVal(row, 'eb5', null),
            'rsi:5m': getVal(row, 'rsi5', null),
            'range_level:5m': getVal(row, 'rng5', 0),
            'range_level:15m': getVal(row, 'rng15', 0),
            'range_level:1h': getVal(row, 'rng1h', 0),
            'range_level:4h': getVal(row, 'rng4h', 0),
            __stage: getVal(row, 'stg', 0)
          };
        }
      }
    }
    return { map, nativeTop };
  }

  function scalarLast(v) {
    if (Array.isArray(v)) {
      if (!v.length) return null;
      const last = v[v.length - 1];
      const n = Number(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : null;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /* =========================================================================
   * 3. MOTOR UNIFICADO CAUSAL: 12 AGENTES + VEC16 CANÔNICO (ZERO LOOK-AHEAD)
   * ========================================================================= */
  function calcEma(vals, per) {
    const k = 2 / (per + 1);
    const out = new Array(vals.length);
    let e = vals[0] || 0;
    for (let i = 0; i < vals.length; i++) {
      e = i === 0 ? vals[i] : (vals[i] * k + e * (1 - k));
      out[i] = e;
    }
    return out;
  }

  function calcAtr(c, per = 14) {
    const out = new Array(c.length).fill(0);
    for (let i = 0; i < c.length; i++) {
      const tr = i === 0
        ? (c[i].high - c[i].low)
        : Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
      out[i] = i < per ? tr : (out[i - 1] * (per - 1) + tr) / per;
    }
    return out;
  }

  function calcRsi(closes, per = 14) {
    const out = new Array(closes.length).fill(50);
    let ag = 0, al = 0;
    for (let i = 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const g = d > 0 ? d : 0;
      const l = d < 0 ? -d : 0;
      ag = i <= per ? (ag * (i - 1) + g) / i : (ag * (per - 1) + g) / per;
      al = i <= per ? (al * (i - 1) + l) / i : (al * (per - 1) + l) / per;
      out[i] = 100 - 100 / (1 + (al === 0 ? 100 : ag / al));
    }
    return out;
  }

  function median(arr) {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function predictBrainProb(vec16, head) {
    if (!head || !Array.isArray(head.weights) || head.weights.length !== 16 || !isValidVec16(vec16)) return null;
    let z = Number(head.bias) || 0;
    for (let i = 0; i < 16; i++) z += (Number(vec16[i]) || 0) * (Number(head.weights[i]) || 0);
    return Math.round(sigmoid(z) * 100);
  }

  function evaluateCandle12Agents(candles, idx, btcCandles, opts = {}) {
    if (!Array.isArray(candles) || idx < 22 || idx >= candles.length) return null;
    const side = String(opts.side || 'LONG').toUpperCase();
    const isShort = side === 'SHORT';
    const cur = candles[idx];
    const closes = candles.slice(0, idx + 1).map((x) => x.close);
    const e9 = calcEma(closes, 9);
    const e21 = calcEma(closes, 21);
    const e29 = calcEma(closes, 29);
    const e50 = calcEma(closes, 50);
    const atrArr = calcAtr(candles.slice(0, idx + 1), 14);
    const rsiArr = calcRsi(closes, 14);

    const atr = Math.max(atrArr[idx], cur.close * 0.0025);
    const span = Math.max(cur.high - cur.low, cur.close * 0.0002);
    const bodyRatio = Math.abs(cur.close - cur.open) / span;
    const upperWickPct = ((cur.high - Math.max(cur.open, cur.close)) / span) * 100;
    const lowerWickPct = ((Math.min(cur.open, cur.close) - cur.low) / span) * 100;
    const closePos = (cur.close - cur.low) / span;

    // Caixa contínua curta pós-flush (10 velas imediatas anteriores, evitando caixa fantasma)
    const prev10 = candles.slice(Math.max(0, idx - 10), idx);
    const prev32 = candles.slice(Math.max(0, idx - 32), idx);
    const boxHigh = Math.max(...prev10.map((x) => x.high));
    const boxLow = Math.min(...prev10.map((x) => x.low));
    const max32 = Math.max(...prev32.map((x) => x.high));
    const min32 = Math.min(...prev32.map((x) => x.low));
    const span32 = Math.max(1e-9, max32 - min32);
    const compRatio = (boxHigh - boxLow) / span32;
    const rangeLvl = compRatio <= 0.26 ? 5 : compRatio <= 0.36 ? 4 : compRatio <= 0.48 ? 3 : 2;

    const distBaseAtr = isShort
      ? Math.max(0, (boxHigh - cur.close) / atr)
      : Math.max(0, (cur.close - boxLow) / atr);
    const distEma29Pct = ((cur.close - e29[idx]) / Math.max(1e-9, e29[idx])) * 100;

    // Mediana de trades/volume (imune a picos de flush antigo!)
    const medTrades = Math.max(1, median(prev10.map((x) => x.trades || 1)));
    const medVol = Math.max(1e-9, median(prev10.map((x) => x.volume || 1)));
    const tpsJump = cur.trades > 0 ? (cur.trades / medTrades) : (cur.volume / medVol);
    const volRatio = cur.volume / medVol;

    const takerBuyPct = (cur.takerBuyVol / Math.max(1e-9, cur.volume)) * 100;
    const takerSellPct = Math.max(0.1, 100 - takerBuyPct);
    const takerRatio = isShort ? (takerSellPct / Math.max(0.1, takerBuyPct)) : (takerBuyPct / takerSellPct);

    let sumD4 = 0, sumV4 = 0;
    for (let k = Math.max(0, idx - 3); k <= idx; k++) {
      sumD4 += (2 * candles[k].takerBuyVol - candles[k].volume);
      sumV4 += Math.max(1e-9, candles[k].volume);
    }
    const cvd4Pct = (sumD4 / Math.max(1e-9, sumV4)) * 100;

    // EXP USD e EXP BTC calculados diretamente dos candles (nunca zera em Perp-Only!)
    const expUsd = ((e9[idx] - e21[idx]) / Math.max(1e-9, e21[idx])) * 1000;
    let expBtc = expUsd;
    let btcSafe = true;
    if (Array.isArray(btcCandles) && btcCandles.length >= 25) {
      const btcMap = new Map(btcCandles.map((b) => [b.time, b]));
      let lastB = btcCandles[0].close;
      const ratioSeries = [];
      for (let k = 0; k <= idx; k++) {
        const bm = btcMap.get(candles[k].time);
        if (bm) lastB = bm.close;
        ratioSeries.push(candles[k].close / Math.max(1e-9, lastB));
      }
      const rf = calcEma(ratioSeries, 6);
      const rs = calcEma(ratioSeries, 18);
      expBtc = ((rf[idx] - rs[idx]) / Math.max(1e-9, rs[idx])) * 1000;
      const bCur = btcMap.get(cur.time);
      const bPrev = btcMap.get(candles[Math.max(0, idx - 4)].time);
      if (bCur && bPrev) {
        const btcRet4 = ((bCur.close - bPrev.close) / Math.max(1e-9, bPrev.close)) * 100;
        btcSafe = isShort ? (btcRet4 < 0.9 || expBtc < -2) : (btcRet4 > -0.9 || expBtc > 2);
      }
    }

    // Gatilhos gráficos de raiz (E1 Saída de Base, E3 Sweep/LTB, E2 Pullback Reload)
    const prevHigh4 = Math.max(...candles.slice(Math.max(0, idx - 5), idx).map((x) => x.high));
    const prevLow4 = Math.min(...candles.slice(Math.max(0, idx - 5), idx).map((x) => x.low));
    const sweepReclaim = !isShort
      ? (Math.min(cur.low, candles[idx - 1].low) < boxLow * 0.9992 && cur.close > boxLow && cur.close > cur.open)
      : (Math.max(cur.high, candles[idx - 1].high) > boxHigh * 1.0008 && cur.close < boxHigh && cur.close < cur.open);
    const boxBreakout = !isShort
      ? (rangeLvl >= 3 && cur.close > boxHigh && cur.open <= boxHigh * 1.006)
      : (rangeLvl >= 3 && cur.close < boxLow && cur.open >= boxLow * 0.994);
    const ltbBreak = !isShort
      ? (cur.close > prevHigh4 && cur.close > cur.open && cur.low <= e21[idx] * 1.015)
      : (cur.close < prevLow4 && cur.close < cur.open && cur.high >= e21[idx] * 0.985);
    const reloadPullback = !isShort
      ? (e21[idx] > e50[idx] && cur.low <= e21[idx] * 1.009 && cur.close >= e21[idx] && cur.close > cur.open)
      : (e21[idx] < e50[idx] && cur.high >= e21[idx] * 0.991 && cur.close <= e21[idx] && cur.close < cur.open);

    const triggerType = sweepReclaim
      ? 'E3_SWEEP_RECLAIM'
      : (boxBreakout ? 'E1_SAIDA_BASE' : (ltbBreak ? 'E3_ROMPIMENTO_LTB' : (reloadPullback ? 'E2_PULLBACK_RELOAD' : 'SEM_GATILHO')));
    const hasGraphTrigger = triggerType !== 'SEM_GATILHO';

    // Corredor livre contra topo/fundo macro (ignorando o micro-teto da própria caixa 10v!)
    const structRisk = Math.max(atr * 0.85, cur.close * 0.006, Math.min(atr * 2.2, Math.abs(cur.close - (isShort ? boxHigh : boxLow)) + atr * 0.15));
    const macroWall = isShort ? min32 : max32;
    const distMacroWall = isShort ? (cur.close - macroWall) : (macroWall - cur.close);
    const breakingMacroHigh = isShort ? (cur.close <= min32 * 1.002) : (cur.close >= max32 * 0.998);
    const corridorRR = breakingMacroHigh ? 3.2 : Number(Math.max(0.2, distMacroWall / Math.max(1e-9, structRisk)).toFixed(2));

    // Dados eAssets somente se for vela recente (evita look-ahead em velas antigas!)
    const isNearLive = Boolean(opts.isNearLive && opts.easSnap);
    const easOiTr = isNearLive ? scalarLast(opts.easSnap['oi_trend:5m'] ?? opts.easSnap['oi_trend:4h']) : null;
    const easLsrVal = isNearLive ? scalarLast(opts.easSnap['lsr:5m']) : null;
    const easLsrTr = isNearLive ? scalarLast(opts.easSnap['lsr_trend:5m']) : null;
    const easRngMax = isNearLive
      ? Math.max(
        scalarLast(opts.easSnap['range_level:5m']) || 0,
        scalarLast(opts.easSnap['range_level:15m']) || 0,
        scalarLast(opts.easSnap['range_level:1h']) || 0,
        scalarLast(opts.easSnap['range_level:4h']) || 0
      )
      : 0;
    const effRange = Math.max(rangeLvl, easRngMax);
    const rsi = rsiArr[idx];
    const emaScore = (cur.close > e9[idx] ? 2 : -2) + (e9[idx] > e21[idx] ? 2 : -2) + (e21[idx] > e50[idx] ? 2 : -2);

    // Vetor canônico vec16 (16 índices exatos da Seção 6.1)
    const dirSign = isShort ? -1 : 1;
    const oiNorm = easOiTr !== null
      ? clamp(Math.tanh((easOiTr * dirSign) / 2.5))
      : clamp((volRatio >= 1.15 && (cvd4Pct * dirSign) > 0) ? 0.65 : (takerRatio >= 1.06 ? 0.35 : -0.2));
    const lsrNorm = easLsrTr !== null
      ? clamp(Math.tanh((-easLsrTr * dirSign) / 3.0))
      : clamp((easLsrVal !== null && easLsrVal < 1.55) ? 0.55 : 0.25);
    const vec16 = [
      oiNorm,
      lsrNorm,
      clamp((effRange - 2) / 3),
      clamp(Math.tanh((tpsJump - 1.15) / 1.1)),
      clamp(Math.tanh((cvd4Pct * dirSign) / 14)),
      clamp(Math.tanh((expBtc * dirSign) / 6)),
      sweepReclaim ? 0.92 : (reloadPullback ? 0.65 : -0.15),
      boxBreakout ? 0.90 : (ltbBreak ? 0.65 : (effRange >= 3 ? 0.15 : -0.35)),
      clamp((isShort ? (1 - closePos) : closePos) * 1.4 - ((isShort ? lowerWickPct : upperWickPct) / 100) * 1.2),
      clamp(1 - distBaseAtr / 2.2),
      clamp(Math.tanh((expUsd * dirSign) / 8)),
      clamp((rsi >= 38 && rsi <= 68) ? 0.85 : (rsi > 74 || rsi < 26 ? -0.85 : 0.2)),
      btcSafe ? 0.85 : -0.55,
      clamp((corridorRR - 1.0) / 1.8),
      clamp(Math.tanh((volRatio - 1.0) / 1.1)),
      clamp((emaScore * dirSign) / 6)
    ];

    const mlProbWin = predictBrainProb(vec16, opts.mlBrain?.winModel);
    const mlProbMega = predictBrainProb(vec16, opts.mlBrain?.megaModel);

    // 12 Agentes Auditáveis (Separando Dado Ausente de Dado Negativo + Respeitando Raiz OUSDT/INITUSDT)
    const botMaxEma29 = Number(opts.botCfg?.maxDistEma29Pct) || 3.8;
    const botMinTaker = Number(opts.botCfg?.minTakerRatio) || 1.08;
    const botMinMl = Number(opts.botCfg?.mlMinProb) || 45;
    const rejectWickPct = isShort ? lowerWickPct : upperWickPct;
    const stretchedWickTrap = rejectWickPct > 45 && (distBaseAtr > 1.35 || (!isShort ? rsi >= 68 : rsi <= 32));
    const rootWickWarn = rejectWickPct > 45 && !stretchedWickTrap;

    const agents = [
      {
        id: 'A1', name: 'Base ATR',
        vote: distBaseAtr <= 1.25 ? 'OK' : (distBaseAtr <= 1.9 ? 'WARN' : 'VETO'),
        detail: `${distBaseAtr.toFixed(2)} ATR da base`
      },
      {
        id: 'A2', name: 'Compressão Caixa',
        vote: effRange >= 3 ? 'OK' : 'WARN',
        detail: `Range R${effRange}`
      },
      {
        id: 'A3', name: 'Gatilho Gráfico',
        vote: hasGraphTrigger ? 'OK' : 'VETO',
        detail: triggerType
      },
      {
        id: 'A4', name: 'Dist. EMA29',
        vote: Math.abs(distEma29Pct) <= botMaxEma29 ? 'OK' : (Math.abs(distEma29Pct) <= botMaxEma29 * 1.45 ? 'WARN' : 'VETO'),
        detail: `${fmtSigned(distEma29Pct, 2)} (teto ${botMaxEma29}%)`
      },
      {
        id: 'A5', name: 'RSI Anti-Topo',
        vote: (!isShort ? (rsi >= 36 && rsi <= 68) : (rsi >= 32 && rsi <= 64))
          ? 'OK'
          : ((!isShort ? rsi >= 75 : rsi <= 25) ? 'VETO' : 'WARN'),
        detail: `RSI ${rsi.toFixed(0)}`
      },
      {
        id: 'A6', name: 'Pavio Anti-Trap',
        vote: stretchedWickTrap ? 'VETO' : (rootWickWarn ? 'WARN' : 'OK'),
        detail: rootWickWarn
          ? `Pavio ${rejectWickPct.toFixed(0)}% na raiz (absorção)`
          : `Pavio ${rejectWickPct.toFixed(0)}% · Corpo ${(bodyRatio * 100).toFixed(0)}%`
      },
      {
        id: 'A7', name: 'OI Fluxo',
        vote: easOiTr === null ? 'WARN' : ((easOiTr * dirSign) >= 0.2 ? 'OK' : ((easOiTr * dirSign) <= -1.2 ? 'VETO' : 'WARN')),
        detail: easOiTr === null ? 'Sem OI histórico (proxy vol/cvd)' : `OI Trend ${fmtSigned(easOiTr, 2)}`
      },
      {
        id: 'A8', name: 'LSR / Squeeze',
        vote: easLsrVal === null ? 'WARN' : ((!isShort ? easLsrVal < 1.92 : easLsrVal > 1.25) ? 'OK' : 'VETO'),
        detail: easLsrVal === null ? 'Sem LSR histórico' : `LSR ${easLsrVal.toFixed(2)} (${fmtSigned(easLsrTr ?? 0, 1)})`
      },
      {
        id: 'A9', name: 'HFT / Mediana',
        vote: tpsJump >= 1.25 ? 'OK' : (tpsJump >= 0.95 ? 'WARN' : 'WARN'),
        detail: `${tpsJump.toFixed(2)}x vs mediana · Vol ${volRatio.toFixed(2)}x`
      },
      {
        id: 'A10', name: 'Taker / CVD',
        vote: takerRatio >= botMinTaker ? 'OK' : (takerRatio >= 0.96 ? 'WARN' : 'VETO'),
        detail: `Ratio ${takerRatio.toFixed(2)} · CVD4v ${fmtSigned(cvd4Pct, 1)}`
      },
      {
        id: 'A11', name: 'Corredor Macro',
        vote: corridorRR >= 1.25 ? 'OK' : (corridorRR >= 0.85 ? 'WARN' : 'VETO'),
        detail: `${corridorRR.toFixed(2)}R livre (macro 32v)`
      },
      {
        id: 'A12', name: 'Força BTC & ML',
        vote: (!btcSafe || (mlProbWin !== null && mlProbWin < Math.min(38, botMinMl)))
          ? 'VETO'
          : ((expBtc * dirSign) > 0 ? 'OK' : 'WARN'),
        detail: `EXP_BTC ${fmtSigned(expBtc, 1, '')} · ML ${mlProbWin !== null ? `${mlProbWin}%` : 'N/A'}`
      }
    ];

    const okCount = agents.filter((a) => a.vote === 'OK').length;
    const hardVetos = agents.filter((a) => a.vote === 'VETO').map((a) => `${a.id} ${a.name}: ${a.detail}`);
    const softWarns = agents.filter((a) => a.vote === 'WARN').map((a) => `${a.id} ${a.name}: ${a.detail}`);
    const score = Math.max(5, Math.min(99, Math.round((okCount / 12) * 86 + (hasGraphTrigger ? 10 : 0) - hardVetos.length * 10 + (mlProbWin ? (mlProbWin - 50) * 0.2 : 0))));
    const verdict = hardVetos.length === 0 && okCount >= 7
      ? 'ENTRARIA'
      : (hardVetos.length <= 1 && okCount >= 6 ? 'OBSERVAR' : 'VETADO');

    return {
      score,
      okCount,
      vetoCount: hardVetos.length,
      warnCount: softWarns.length,
      verdict,
      triggerType,
      agents,
      hardVetos,
      softWarns,
      vec16,
      mlProbWin,
      mlProbMega,
      metrics: {
        timeSec: cur.time,
        entryPrice: cur.close,
        distBaseAtr: safeNum(distBaseAtr, 2),
        distEma29Pct: safeNum(distEma29Pct, 2),
        rangeLvl: effRange,
        rsi: safeNum(rsi, 1),
        rejectWickPct: safeNum(rejectWickPct, 1),
        tpsJump: safeNum(tpsJump, 2),
        volRatio: safeNum(volRatio, 2),
        takerRatio: safeNum(takerRatio, 2),
        cvd4Pct: safeNum(cvd4Pct, 1),
        expUsd: safeNum(expUsd, 1),
        expBtc: safeNum(expBtc, 1),
        corridorRR
      }
    };
  }

  function measureFutureOutcome(candles, entryIdx, side = 'LONG', horizonBars = 48) {
    if (!Array.isArray(candles) || entryIdx < 0 || entryIdx >= candles.length - 1) {
      return { mfePct: 0, maePct: 0, netPct: 0, barsToPeak: 0 };
    }
    const entry = candles[entryIdx].close;
    const isShort = String(side).toUpperCase() === 'SHORT';
    const endIdx = Math.min(candles.length - 1, entryIdx + horizonBars);
    let bestPx = entry, worstPx = entry, peakBar = entryIdx;

    for (let k = entryIdx + 1; k <= endIdx; k++) {
      const b = candles[k];
      if (!isShort) {
        if (b.high > bestPx) { bestPx = b.high; peakBar = k; }
        if (b.low < worstPx) worstPx = b.low;
      } else {
        if (b.low < bestPx) { bestPx = b.low; peakBar = k; }
        if (b.high > worstPx) worstPx = b.high;
      }
    }

    const mfePct = isShort ? ((entry - bestPx) / entry) * 100 : ((bestPx - entry) / entry) * 100;
    const maePct = isShort ? ((worstPx - entry) / entry) * 100 : ((entry - worstPx) / entry) * 100;
    const endPx = candles[endIdx].close;
    const endRet = isShort ? ((entry - endPx) / entry) * 100 : ((endPx - entry) / entry) * 100;
    const netPct = (mfePct >= 6 ? mfePct * 0.68 : endRet) - ROUNDTRIP_COST_PCT;

    return {
      mfePct: safeNum(Math.max(0, mfePct), 2) || 0,
      maePct: safeNum(Math.max(0, maePct), 2) || 0,
      netPct: safeNum(netPct, 2) || 0,
      barsToPeak: Math.max(1, peakBar - entryIdx)
    };
  }

  function auditTf(botTf, selected, follow) {
    const frame = String(follow ? botTf : selected).toLowerCase();
    return Object.hasOwn(TF_SEC, frame) ? frame : '15m';
  }

  function agentSnapshot(radar, now) {
    const a = radar?.agentLearning;
    const age = now - Number(radar?.ts);
    if (!(age >= 0 && age <= 120000) || a?.schema !== 'paper.agents.v1' ||
        a.mode !== 'SHADOW_ONLY' || !Number.isSafeInteger(a.samples) || a.samples < 0 ||
        !Number.isSafeInteger(a.closed) || a.closed < a.samples ||
        !Array.isArray(a.roles) || a.roles.length !== 12 || a.lastCloseMs > radar.ts) return null;
    return {schema:a.schema, mode:a.mode, samples:a.samples, closed:a.closed,
      roles:a.roles.length, lastCloseMs:a.lastCloseMs ?? null, cohorts:a.cohorts || {}};
  }

  function countEntry(stats, h, pnl) {
    const tf = Object.hasOwn(TF_SEC,h.tf) ? h.tf : 'unknown';
    const r = stats[tf] ??= {closed:0,wins:0,losses:0,scratch:0,surfExits:0,netUsd:0};
    r.closed++;
    r[pnl > 0.005 ? 'wins' : pnl < -0.005 ? 'losses' : 'scratch']++;
    if (/^ALVO SURF M[ÁA]XIMO$/i.test(String(h.reason || h.closeReason || '').trim())) r.surfExits++;
    r.netUsd += pnl;
  }

  function entryBars(rows, symbol, tf, cut) {
    const bars = closedAuditBars(rows, tf, cut);
    if (bars.length < 50 || !bars.every((b,i) =>
      b.closeSec === cut - (bars.length-1-i)*TF_SEC[tf] &&
      b.marketSource === 'BINANCE_USDM' && b.marketSymbol === symbol && b.marketTf === tf &&
      [b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite) &&
      b.low > 0 && b.low <= Math.min(b.open,b.close) && b.high >= Math.max(b.open,b.close))) return [];
    return bars;
  }

  async function replayEntry(tr, asOfSec, botCfg) {
    const {tf, timeSec, symbol, side} = tr;
    const step = TF_SEC[tf];
    const cut = Math.floor(timeSec / step) * step;
    const entryAudit = {entrySec:timeSec, closeSec:null, status:'INVALID_TIME'};
    const result = {entryAudit, audit12:null, liquidityStudy:null};
    if (!Number.isSafeInteger(timeSec) || !(cut > 0 && timeSec <= asOfSec)) return result;
    // Only the separate liquidity study may inspect closes after entry.
    const end = tf === '15m' ? Math.min(cut+5*step, Math.floor(asOfSec/step)*step) : cut;
    const [rows, btcRows] = await Promise.all([
      fetchKlines(symbol, tf, 180 + (end-cut)/step, end),
      fetchKlines('BTCUSDT', tf, 180, cut)
    ]);
    const bars = entryBars(rows,symbol,tf,cut);
    const btc = entryBars(btcRows,'BTCUSDT',tf,cut);
    if (!bars.length || btc.length < bars.length) {
      entryAudit.status = bars.length ? 'BTC_HISTORY_MISSING' : 'USDM_HISTORY_MISSING';
      return result;
    }
    if (!bars.slice(-4).every(b=>b.measuredTaker)) {
      entryAudit.status = 'TAKER_MISSING';
      return result;
    }
    entryAudit.closeSec = cut;
    entryAudit.status = 'CLOSED_REPLAY';
    result.audit12 = evaluateCandle12Agents(bars,bars.length-1,btc,{
      side, isNearLive:false, easSnap:null, mlBrain:null, botCfg
    });
    result.liquidityStudy = studyLiquidity(rows,rows.indexOf(bars.at(-1)),tf,side,botCfg);
    return result;
  }

  function findBestMissedRoot(candles, btcCandles, botCfg) {
    if (!Array.isArray(candles) || candles.length < 50) return null;
    let best = null;
    const startIdx = Math.max(24, candles.length - 110);
    const endIdx = candles.length - 8;

    for (let i = startIdx; i <= endIdx; i++) {
      const fut = measureFutureOutcome(candles, i, 'LONG', 44);
      if (fut.mfePct < 9.5 || fut.maePct > 3.6) continue;

      const audit = evaluateCandle12Agents(candles, i, btcCandles, {
        side: 'LONG', isNearLive: false, easSnap: null, mlBrain: null, botCfg
      });
      if (!audit) continue;

      const rootQuality = (fut.mfePct / Math.max(0.55, fut.maePct)) * 1.4
        + (audit.metrics.distBaseAtr <= 1.2 ? 12 : 0)
        + (audit.triggerType !== 'SEM_GATILHO' ? 8 : 0)
        + (audit.metrics.rsi <= 62 ? 6 : 0);

      if (!best || rootQuality > best.rootQuality) {
        best = { idx: i, fut, audit, rootQuality };
      }
    }
    return best;
  }

  function checkChartEngineSync(sym, tf, candles, btcCandles, easSnap) {
    const eng = root.EncryptosBacktestEngine;
    if (!eng || typeof eng.runFullOptimization !== 'function' || !Array.isArray(candles) || candles.length < 60) {
      return null;
    }
    try {
      const res = eng.runFullOptimization({
        symbol: sym,
        tf,
        mode: 'IGNITION_BOTH',
        candles,
        btcCandles: btcCandles || [],
        eassetsSnapshot: easSnap || null,
        config: { leverage: 10, stopMode: 'STRUCTURAL', beTriggerPct: 3 }
      });
      if (!res || !res.ok) return null;
      return {
        engineVersion: String(eng.VERSION || '5.0'),
        directTrigger: Boolean(res.liveStatus?.directTrigger),
        scoreLong: safeNum(res.liveStatus?.scoreLong, 1),
        oosNetPct: safeNum(res.best?.stats?.oosNetPct, 1),
        winRate: safeNum(res.best?.stats?.winRate, 1),
        trades: safeNum(res.best?.stats?.totalExec, 0),
        strategyName: res.best?.strategy?.name || null
      };
    } catch (_) {
      return null;
    }
  }

  /* =========================================================================
   * 4. PIPELINE COMPLETO (ACERTOS + ERROS + VETADOS/SYNC + ALTAS PERDIDAS)
   * ========================================================================= */
  function setProgress(pct, msg) {
    STATE.progressPct = Math.max(0, Math.min(100, Math.round(pct)));
    STATE.progressMsg = msg;
    const bar = document.getElementById('eq-mah-prog-bar');
    const lbl = document.getElementById('eq-mah-prog-lbl');
    if (bar) bar.style.width = `${STATE.progressPct}%`;
    if (lbl) lbl.textContent = `${STATE.progressMsg} (${STATE.progressPct}%)`;
  }

  function normalizeLogArray(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter((x) => x && typeof x === 'object');
    if (Array.isArray(raw.entries)) return raw.entries.filter((x) => x && typeof x === 'object');
    if (Array.isArray(raw.items)) return raw.items.filter((x) => x && typeof x === 'object');
    if (typeof raw === 'object') return Object.values(raw).filter((x) => x && typeof x === 'object');
    return [];
  }

  // Pin analytical windows to real exchange closes. The open tail cannot set
  // the peak, trigger a retrospective entry, or participate in the sync check.
  function closedAuditBars(rows, tf, asOfSec) {
    const step = TF_SEC[tf];
    return step && Array.isArray(rows) ? rows.filter(row => Number.isSafeInteger(row?.time) &&
      row.closeSec === row.time + step && row.closeSec <= asOfSec) : [];
  }

  function paperAuditAt(candles, idx, symbol, tf, side='LONG') {
    const trigger = candles?.[idx];
    const api = root.EncryptosE123Decision;
    if (!api?.buildPaperTriggerEvidence || ![60,300,900].includes(TF_SEC[tf])) return null;
    if (!trigger || trigger.marketSource !== 'BINANCE_USDM' || trigger.marketSymbol !== symbol ||
        trigger.marketTf !== tf || trigger.closeSec !== trigger.time + TF_SEC[tf]) {
      return {status:'INSUFFICIENT_DATA',reason:'SEM_VELA_USDM_IDENTIFICADA'};
    }
    return api.buildPaperTriggerEvidence({candles:candles.slice(Math.max(0,idx-24),idx+1),
      symbol, tf, side, asOfSec:trigger.closeSec, triggerOpenSec:trigger.time});
  }

  function liveCloudAuditRows(radar, asOfMs) {
    const ts=Number(radar?.ts);
    if (!(ts>0 && asOfMs-ts>=0 && asOfMs-ts<=120000)) return [];
    const queue=Array.isArray(radar.scannedQueue)?radar.scannedQueue:[];
    const rows=queue.map(q=>{
      const tape=q.structureAudit?.paperKlines;
      const failed=[tape?.repair,tape?.failure].includes('USD_M_HTTP_451')?'USD_M_HTTP_451':tape?.failure||null;
      const botStatus=failed?'DATA_UNAVAILABLE':String(q.verdict||q.status||'AUDITED').toUpperCase();
      return {symbol:q.symbol, source:'Radar Ao Vivo',botStatus,botSide:q.side||null,botTf:q.tf||null,
        cloudTrigger:q.structureAudit?.paperTrigger||null, botKlineFailure:failed,
        botVeto:botStatus==='VETOED'?(q.structureAudit?.firstEffectiveVeto||q.vetoReason||null):null,
        cloudStopStage:failed?'DADOS':botStatus==='VETOED'?'ESTRATEGIA':null,
        botScore:failed?null:safeNum(q.score??q.finalScore,1),
        botMl:failed?null:safeNum(q.mlProb??q.ml,1)};
    });
    const seen=new Set(rows.map(x=>x.symbol));
    const coverage=radar.scanCoverage?.schemaVersion===1?Object.entries(radar.scanCoverage.bySymbol||{}):[];
    for(const [symbol,q] of coverage) {
      if(seen.has(symbol)||q.status!=='DATA_UNAVAILABLE') continue;
      rows.push({symbol,source:'Radar Ao Vivo',botStatus:'DATA_UNAVAILABLE',botSide:q.side||null,
        botTf:q.tf||null,cloudStopStage:'DADOS',botKlineFailure:q.paperKlines?.failure||q.reason||null,
        botVeto:null,botScore:null,botMl:null});
    }
    return rows;
  }

  function cloudAuditLabel(item) {
    if(item.botStatus==='DATA_UNAVAILABLE') return 'Dados indisponíveis · '+(item.botKlineFailure||'sem velas confirmadas');
    if(item.botStatus==='APPROVED') return 'Sinal aprovado · abertura não confirmada aqui';
    if(item.botStatus==='APPROVED_OPENED') return 'Abertura Paper registrada';
    if(item.botStatus==='VETOED') return 'Primeiro veto publicado · '+(item.botVeto||'motivo não registrado');
    return [item.botStatus,item.botVeto].filter(Boolean).join(' · ');
  }

  function compareCloudAudit(item, radarTs, nowMs, tf, local, audit12) {
    const fail = reason => ({divergence:null, reason});
    if (item.source !== 'Radar Ao Vivo' || !(nowMs-radarTs>=0 && nowMs-radarTs<=120000)) return fail('Sem parecer Cloud atual com identificação');
    if (item.botTf !== tf || item.botSide !== 'LONG') return fail('Outro período ou lado');
    if (item.botKlineFailure) return fail('Cloud sem prova USD-M: ' + item.botKlineFailure);
    const remote = item.cloudTrigger;
    if (!remote?.triggerCloseSec || remote.triggerCloseSec !== local?.triggerCloseSec) return fail('Sem a mesma vela fechada nos dois motores');
    if (!root.EncryptosE123Decision?.samePaperTrigger?.(local, remote)) return fail('Sem prova da mesma caixa e molde');
    if (!['APPROVED','VETOED'].includes(item.botStatus) || !audit12) return fail('Sem veredito comparável neste ciclo');
    const difference = (audit12.verdict === 'ENTRARIA' && item.botStatus === 'VETOED') ||
      (audit12.verdict === 'VETADO' && item.botStatus === 'APPROVED');
    return {divergence:difference, reason:difference ? 'Mesma estrutura; vereditos diferentes (filtros separados)' : 'Mesma vela, caixa e molde'};
  }

  function paperRallyReplay(candles, hit, symbol, tf, macro15m) {
    const seal=(proof, idx, setup) => {
      const bar=candles[idx], peakIndex=hit.idx+hit.fut.barsToPeak;
      const remaining=candles.slice(idx+1,peakIndex+1);
      if (!remaining.length) return null;
      return {setup, candleOpenSec:bar.time, candleCloseSec:bar.closeSec, price:bar.close,
        barsAfterRoot:idx-hit.idx,
        remainingMfePct:safeNum(Math.max(0,(Math.max(...remaining.map(x=>x.high))/bar.close-1)*100)),
        adverseThroughPeakPct:safeNum(Math.max(0,(1-Math.min(...remaining.map(x=>x.low))/bar.close)*100)),
        referenceLevel:proof.entryAnchor ?? proof.defendedLevel ?? proof.breakoutLevel ?? null};
    };
    const atRoot=paperAuditAt(candles,hit.idx,symbol,tf);
    const result={source:'BINANCE_USDM', scope:'REPLAY_ESTRUTURAL_SEM_EXECUCAO', rootStatus:atRoot?.status ?? 'UNSUPPORTED',
      rootReason:atRoot?.reason ?? null, firstOperationalStructure:null, firstShadowE2:null, firstShadowE3:null};
    if (!atRoot || atRoot.reason === 'SEM_VELA_USDM_IDENTIFICADA') return result;
    const shadow=root.EncryptosPaperEntryShadow?.evaluateEntryShadow;
    const snap=(rows, frame, asOfSec) => {
      if (!Array.isArray(rows) || !rows.length) return null;
      const end=Math.floor(asOfSec/TF_SEC[frame])*TF_SEC[frame];
      const bars=rows.filter(r=>r.closeSec<=end).slice(-36);
      if (bars.some(r=>r.marketSource!=='BINANCE_USDM'||r.marketSymbol!==symbol||r.marketTf!==frame)) return null;
      return {symbol,tf:frame,source:'BINANCE_USDM',observedAtSec:asOfSec,completeThroughSec:end,candles:bars};
    };
    for (let offset=0;offset<hit.fut.barsToPeak;offset++) {
      const idx=hit.idx+offset;
      const proof=offset===0?atRoot:paperAuditAt(candles,idx,symbol,tf);
      if (!result.firstOperationalStructure&&proof?.status==='PASS') result.firstOperationalStructure=seal(proof,idx,proof.setup);
      if (!shadow||!['5m','15m'].includes(tf)) continue;
      const asOfSec=candles[idx].closeSec;
      const entryCandles=snap(candles,tf,asOfSec);
      if (!entryCandles) continue;
      for (const setup of ['E2','E3']) {
        const key='firstShadow'+setup;
        if (result[key]) continue;
        const macro=setup==='E3'?snap(tf==='15m'?candles:macro15m,'15m',asOfSec):null;
        if (setup==='E3'&&!macro) continue;
        const observed=shadow({symbol,side:'LONG',strategy:setup,entryTf:tf,asOfSec,entryCandles,macro15m:macro});
        if (observed?.structure?.state==='PROVEN') result[key]=seal(observed.structure.proof,idx,setup);
      }
    }
    return result;
  }

  // A trigger at the close of the peak candle cannot capture its high.
  function firstTriggerBeforePeak(hit, evaluate, requireApproval = false) {
    for (let offset = 0; offset < hit.fut.barsToPeak; offset++) {
      const audit = offset ? evaluate(hit.idx + offset) : hit.audit;
      if (!audit?.triggerType || audit.triggerType === 'SEM_GATILHO') continue;
      if (requireApproval && audit.verdict !== 'ENTRARIA') continue;
      return {
        ok12: audit.okCount, score: audit.score, price: audit.metrics.entryPrice,
        warnings: audit.softWarns,
        missingConfirmations: Math.max(0, 7-audit.okCount),
        barsAfterRoot: offset, candleTimeSec: audit.metrics.timeSec,
        trigger: audit.triggerType, verdict: audit.verdict, vetoes: audit.hardVetos
      };
    }
    return null;
  }

  // Same fixed one-hour window for the tracked traps and retrospectively chosen roots.
  function studyLiquidity(kl, idx, tf, side, botCfg) {
    const watch = root.EncryptosLiquidityWatch;
    if (!watch || tf !== '15m' || side !== 'LONG' || idx < 18) return null;
    const minTakerRatio = Number(botCfg?.minTakerRatio) || 1.15;
    const path = [];
    for (let i=idx; i<=idx+4 && i<kl.length-1; i++) {
      const asOfSec = kl[i].time + 900;
      if (kl[i].time !== kl[idx].time + (i-idx)*900 || asOfSec > Date.now()/1000) break;
      const state = watch.inspect(kl.slice(i-18,i+1), {tf,side,asOfSec,minTakerRatio});
      path.push({closeSec:asOfSec,...state});
    }
    return {tf, minTakerRatio, complete:path.length===5 && path.every(r=>r.state!=='NO_DATA'), path};
  }

  function bucketVetoLabel(raw) {
    const low = String(raw || '').toLowerCase();
    if (!low) return 'sem_motivo';
    if (low.includes('fora do top 35')) return 'fora_top35_eassets_na_raiz';
    if (low.includes('a11') || low.includes('corredor') || low.includes('corridor')) return 'corredor_curto';
    if (/\ba1\b/.test(low) || low.includes('base atr') || low.includes('esticad') || low.includes('ema29')) return 'esticada_longe_base';
    if (low.includes('a6') || low.includes('pavio')) return 'pavio_rejeicao';
    if (low.includes('a7') || low.includes('oi')) return 'oi_ausente_ou_fraco';
    if (low.includes('a9') || low.includes('tps') || low.includes('hft')) return 'tps_hft_baixo';
    if (low.includes('a10') || low.includes('taker') || low.includes('cvd')) return 'taker_ou_cvd_fraco';
    if (low.includes('a12') || low.includes('ml_veto') || low.includes('ml ')) return 'ml_ou_btc_veto';
    if (low.includes('a3') || low.includes('sem_gatilho') || low.includes('aguardando_gatilho')) return 'sem_gatilho_grafico';
    if (low.includes('a5') || low.includes('rsi')) return 'rsi_esticado';
    if (low.includes('cooldown')) return 'cooldown_ativo';
    if (low.includes('oos')) return 'oos_insuficiente';
    return String(raw).slice(0, 44);
  }

  function rankRootFilters(rallies) {
    const filters = new Map();
    for (const row of rallies) {
      const seen = new Set();
      for (const reason of row.whyNotReasons) {
        const filter = bucketVetoLabel(reason);
        if (seen.has(filter)) continue;
        seen.add(filter);
        const hit = filters.get(filter) || {filter, count: 0, symbols: [], sample: reason};
        hit.count++;
        hit.symbols.push(row.symbol);
        filters.set(filter, hit);
      }
    }
    return [...filters.values()].sort((a, b) => b.count - a.count);
  }

  async function runFullAudit() {
    if (STATE.running) return;
    STATE.running = true;
    STATE.selectedIds = new Set();
    renderModalShell();
    setProgress(8, 'Lendo Firebase (Bot Nuvem, Caixa-Preta, Radar, Top 3 & Cérebro ML)...');

    try {
      const cfg = getCloudCfg();
      STATE.klineCache.clear();
      const auditAsOfMs = Date.now();
      const auditAsOfSec = Math.floor(auditAsOfMs/1000);

      const [
        tgState,
        tgConfig,
        radarNode,
        decisionLogRaw,
        top3Node,
        curationVault,
        mlBrain,
        stdLatest,
        ledgerPositions
      ] = await Promise.all([
        fbRequest(cfg, 'telegram_cloud_state'),
        fbRequest(cfg, 'telegram_cloud_config'),
        fbRequest(cfg, 'desk_live_radar'),
        fbRequest(cfg, 'bot_decision_log'),
        fbRequest(cfg, 'ml_top3_tracker'),
        fbRequest(cfg, 'ml_curation_vault'),
        fbRequest(cfg, 'ml_brain_live'),
        fbRequest(cfg, 'standardized_latest'),
        fbRequest(cfg, 'paper_execution_ledger/positions', 'GET', null, 12000)
      ]);

      const botCfg = radarNode?.activeConfig || tgConfig || {};
      const botTf = String(botCfg.engineTf || botCfg.mtf?.entryTf || tgConfig?.engineTf || '').toLowerCase() || null;
      const tf = STATE.tf = auditTf(botTf, STATE.tf, STATE.followCloud);
      const agentLearning = agentSnapshot(radarNode, Date.now());
      const { map: easMap, nativeTop } = unpackEassetsMap(stdLatest);
      const nativeTopSet = new Set(nativeTop);
      const approvedMap = curationVault?.approvedById || {};
      const deletedMap = curationVault?.deletedIds || {};

      setProgress(22, `Baixando BTCUSDT (${tf}) e ranking das maiores altas 24h...`);
      const [btcCandles, topGainers] = await Promise.all([
        fetchKlines('BTCUSDT', tf, 180),
        fetchTop24hAltGainers(14)
      ]);

      // 1. O Ledger canônico substituiu watching/history do nó Telegram.
      // Nunca usar rótulos do Tracker como prova de abertura ou resultado.
      const wins = [];
      const losses = [];
      const tracker = [];
      const botTouchedSyms = new Set();
      const ledgerReader = root.EncryptosPaperAccountLedger?.readClosedPaperHistory;
      const ledgerAvailable = ledgerPositions != null && typeof ledgerReader === 'function';
      const closedPaper = ledgerAvailable ? ledgerReader(ledgerPositions) : [];
      const closedTotal = ledgerAvailable ? Object.values(ledgerPositions).filter(p => p?.status==='CLOSED' && ['PAPER_CLOUD','PAPER_RADAR','PAPER_TERMINAL'].includes(p.source)).length : null;
      const paperStats = { byEntryTf:{}, available:ledgerAvailable, closedTotal, closed:0, wins:0, losses:0, scratch:0, netUsd:0, missingNetUsd:0, missingHistory:ledgerAvailable ? Math.max(0,closedTotal-closedPaper.length) : null };
      const rawBotTrades = [];
      const paperScratchReview = [];
      paperStats.entryContextCoverage = {};
      const rawTracker = [];
      const numeric = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
      const asSec = value => {
        if (!numeric(value) || Number(value) <= 0) return null;
        return Math.floor(Number(value) >= 1e12 ? Number(value)/1000 : Number(value));
      };
      for (const p of Object.values(ledgerPositions || {})) {
        if (p?.symbol && ['PAPER_CLOUD','PAPER_RADAR','PAPER_TERMINAL'].includes(p.source) &&
            (['OPEN','CLOSING'].includes(p.status) || (p.status==='CLOSED' && (asSec(p.closedAt) || 0) >= auditAsOfSec - 86400))) botTouchedSyms.add(String(p.symbol).toUpperCase());
      }
      for (const h of closedPaper) {
        const netUsd = h.netUsd ?? h.realizedNetUsd ?? h.pnlUsd;
        if (!numeric(netUsd)) { paperStats.missingNetUsd++; continue; }
        const pnl = Number(netUsd);
        countEntry(paperStats.byEntryTf,h,pnl);
        paperStats.netUsd += pnl;
        paperStats.closed++;
        if (pnl > 0.005) paperStats.wins++;
        else if (pnl < -0.005) paperStats.losses++;
        else paperStats.scratch++;
        const opened = asSec(h.openedSec ?? h.openedAt ?? h.openedAtMs);
        const snap = ledgerPositions[h.id]?.closeRecord?.snapshot || ledgerPositions[h.id]?.snapshot;
        const paperEntryContext = readOriginalPaperContext(h,snap) || readOriginalPaperContext(h,ledgerPositions[h.id]?.snapshot);
        if(h.source==='PAPER_CLOUD'&&!h.ledgerLegacy&&['E1','E2','E3'].includes(h.strategyKey)){
          const coverage=paperStats.entryContextCoverage[h.strategyKey]||={total:0,verified:0,missing:0};
          coverage.total++;coverage[paperEntryContext?'verified':'missing']++;
        }
        if(Math.abs(pnl)<=0.005){
          // Neutral trades are essential to surf review, but remain outside
          // the binary winner/loser learning cohort.
          paperScratchReview.push({positionId:h.id,symbol:h.symbol,tf:h.tf,setup:h.strategyKey,
            openedSec:opened,closedSec:asSec(h.closedAt??h.closedSec),entry:h.entry??null,
            exit:h.exit??h.exitPrice??null,initialStop:h.initialStop??snap?.initialStop??null,finalStop:h.finalStop??snap?.stop??null,
            mfePct:h.mfePct??null,maePct:h.maePct??null,partialStage:h.partialStage??snap?.partialStage??null,
            netUsd:pnl,reason:h.reason??h.closeReason??null,paperEntryContext});
          continue;
        }
        if (!opened || !TF_SEC[h.tf] ||
            !numeric(h.entry) || Number(h.entry) <= 0 || !numeric(h.netPct) ||
            !numeric(h.mfePct) || !numeric(h.maePct) || !numeric(h.roePct ?? h.realizedRoePct)) continue;
        rawBotTrades.push({
          paperEntryContext, id:h.id, source:h.source, ledgerConfirmed:true, ledgerLegacy:h.ledgerLegacy,
          symbol:h.symbol, tf:h.tf, side:String(h.side || 'LONG').toUpperCase(),
          timeSec:opened, entryPrice:Number(h.entry), mfePct:Number(h.mfePct),
          maePct:Math.abs(Number(h.maePct)), roePct:Number(h.roePct ?? h.realizedRoePct),
          netPct:Number(h.netPct), netUsd:pnl, setupTag:h.setupTag || h.strategyKey || h.closeReason || 'PAPER',
          vec16:isValidVec16(h.vec16) ? h.vec16 : null, outcome:pnl > 0 ? 'WIN' : 'LOSS'
        });
      }
      for (const r of Object.values(paperStats.byEntryTf)) r.netUsd = safeNum(r.netUsd,2);
      paperStats.netUsd = paperStats.closed ? safeNum(paperStats.netUsd,2) : null;
      paperStats.winRatePct = paperStats.closed > 0 ? safeNum(paperStats.wins / paperStats.closed * 100,1) : null;

      for (const t3 of (Array.isArray(top3Node?.historyCompact) ? top3Node.historyCompact : []).slice(-24)) {
        if (!t3?.s || t3.lbl === 'SCRATCH' || t3.lbl === 'TRACKING') continue;
        const sym = String(t3.s).toUpperCase();
        const isWin = ['WIN', 'MEGA_WIN', 'MEGA_40_50'].includes(t3.lbl);
        const mae = Math.abs(Number(t3.mae) || 0);
        if (!isWin && mae > 35) continue; // descarta anomalia de cotação (ex: XMR MAE 66%)
        rawTracker.push({
          id: `TOP3_${t3.id}`,
          ledgerConfirmed:false,
          source: 'Top 3 Cloud',
          symbol: sym,
          tf: '15m',
          side: 'LONG',
          timeSec: asSec(t3.t0),
          entryPrice: Number(t3.p0) || 0,
          mfePct: Number(t3.mfe) || 0,
          maePct: mae,
          roePct: safeNum((Number(t3.rEnd) || 0) * 10, 1) || 0,
          netPct: Number(t3.netPct ?? t3.rEnd) || 0,
          setupTag: `Top #${t3.rk || 1} (${t3.lbl})`,
          vec16: isValidVec16(t3.v16) ? t3.v16 : null,
          outcome: isWin ? 'WIN' : 'LOSS'
        });
      }

      // Independent budgets: Tracker can no longer crowd all PAPER trades out.
      const recentUnique = rows => {
        const seenTrade = new Set();
        return rows.filter(tr => !deletedMap[tr.id] && !seenTrade.has(tr.id) && seenTrade.add(tr.id))
          .sort((a,b)=>(b.timeSec||0)-(a.timeSec||0)).slice(0,14);
      };
      const uniqueTrades = [...recentUnique(rawBotTrades), ...recentUnique(rawTracker)];

      setProgress(38, `Auditando ${uniqueTrades.length} registros de curadoria nos 12 Agentes...`);
      for (let i = 0; i < uniqueTrades.length; i++) {
        const tr = uniqueTrades[i];
        const {entryAudit, audit12, liquidityStudy} = await replayEntry(tr, auditAsOfSec, botCfg);
        const finalVec16 = tr.ledgerConfirmed ? tr.vec16 : null;
        const enriched = {
          ...tr,
          entryAudit, liquidityStudy,
          vec16: finalVec16,
          audit12,
          alreadyCurated: Boolean(approvedMap[tr.id]),
          suggestedStatus: tr.outcome === 'WIN' ? 'GOLD' :
            (tr.netPct <= -0.5 && tr.mfePct < 6 ? 'TRAP_VETO' : 'REVIEW_EXIT')
        };
        if (!tr.ledgerConfirmed) {
          tracker.push(enriched);
          continue;
        }
        if (tr.outcome === 'WIN') {
          wins.push(enriched);
          if (isValidVec16(finalVec16) && !enriched.alreadyCurated && enriched.mfePct >= 5) {
            STATE.selectedIds.add(enriched.id);
          }
        } else {
          losses.push(enriched);
          if (enriched.suggestedStatus === 'TRAP_VETO' && isValidVec16(finalVec16) && !enriched.alreadyCurated) {
            STATE.selectedIds.add(enriched.id);
          }
        }
      }

      // 2. Vetados vs. Entraria (Sincronia Bot Nuvem × Motor Gráfico)
      setProgress(58, 'Cruzando Caixa-Preta 24h + Radar Ao Vivo com o Motor do Gráfico...');
      const decisionLogs = normalizeLogArray(decisionLogRaw);
      const syncCandidates = liveCloudAuditRows(radarNode,auditAsOfMs);
      const seenSync = new Set(syncCandidates.map(q=>q.symbol));
      for (const lg of [...decisionLogs].sort((a,b)=>Number(b.ts||0)-Number(a.ts||0)).slice(0,14)) {
        const sym = String(lg?.symbol || lg?.sym || lg?.s || '').toUpperCase();
        if (!sym || seenSync.has(sym) || syncCandidates.length >= 10) continue;
        seenSync.add(sym);
        syncCandidates.push({
          symbol: sym,
          source: 'Caixa-Preta 24h',
          botStatus: lg.stage==='MARKET_DATA' || lg.reason==='USD_M_HTTP_451'
            ? 'DATA_UNAVAILABLE' : String(lg.verdict || lg.status || 'SEM_VEREDITO').toUpperCase(),
          botKlineFailure:lg.stage==='MARKET_DATA' || lg.reason==='USD_M_HTTP_451' ? lg.reason||null : null,
          botVeto: lg.stage==='MARKET_DATA' || lg.reason==='USD_M_HTTP_451' ? null : lg.vetoReason || lg.veto || lg.reason || null,
          botScore: safeNum(lg.score, 1),
          botMl: safeNum(lg.mlProb, 1),
          botTf: lg.tf || botCfg.engineTf || null
        });
      }

      // Inclui a moeda aberta no chart.html para checar sincronia imediata
      const chartCtx = typeof root.__EQ_CHART_BRIDGE__?.getState === 'function' ? root.__EQ_CHART_BRIDGE__.getState() : null;
      if (chartCtx?.symbol && !seenSync.has(String(chartCtx.symbol).toUpperCase())) {
        syncCandidates.unshift({
          symbol: String(chartCtx.symbol).toUpperCase(),
          source: 'Gráfico Aberto',
          botStatus: tgState?.watching?.[chartCtx.symbol] ? 'OPEN_IN_BOT' : 'FORA_DA_FILA_RADAR',
          botVeto: tgState?.watching?.[chartCtx.symbol] ? null : 'Não está na fila ativa do Radar',
          botScore: null,
          botMl: null,
          botTf: botCfg.engineTf || null
        });
      }

      const vetoedSync = [];
      for (const item of syncCandidates.slice(0, 8)) {
        const kl = closedAuditBars(await fetchKlines(item.symbol, tf, 180),tf,auditAsOfSec);
        const closedIdx = kl.length - 1;
        const audit12 = closedIdx >= 22
          ? evaluateCandle12Agents(kl, closedIdx, btcCandles, {
            side: 'LONG', isNearLive: true, easSnap: easMap[item.symbol], mlBrain, botCfg
          })
          : null;
        const chartEng = checkChartEngineSync(item.symbol, tf, kl, btcCandles, easMap[item.symbol]);
        const comparison = compareCloudAudit(item,Number(radarNode?.ts),auditAsOfMs,tf,
          paperAuditAt(kl,closedIdx,item.symbol,tf),audit12);
        vetoedSync.push({
          ...item,
          inTop35: nativeTopSet.has(item.symbol),
          audit12,
          chartEng,
          divergence:comparison.divergence, comparisonReason:comparison.reason
        });
      }

      // 3. Top Altas Perdidas do Dia (Raiz t0 + Por que não entrou)
      setProgress(76, 'Escaneando Top Altas 24h que o Bot não pegou para achar a raiz (t0)...');
      const missedCandidates = topGainers
        .filter((g) => !botTouchedSyms.has(g.symbol))
        .slice(0, 8);

      const missedRallies = [];
      for (let i = 0; i < missedCandidates.length; i++) {
        const g = missedCandidates[i];
        setProgress(76 + Math.round(((i + 1) / Math.max(1, missedCandidates.length)) * 20), `Analisando raiz de ${g.symbol} (+${g.chg24h.toFixed(1)}% 24h)...`);
        const kl = closedAuditBars(await fetchKlines(g.symbol, tf, 180),tf,auditAsOfSec);
        if (kl.length < 50) continue;
        const rootHit = findBestMissedRoot(kl, btcCandles, botCfg);
        if (!rootHit) continue;

        // The latest queue, cooldown and universe cannot establish a past decision.
        const top35Now = nativeTopSet.size ? nativeTopSet.has(g.symbol) : null;
        const whyNotReasons = rootHit.audit.hardVetos;
        const cache = new Map();
        const evaluate = (idx) => {
          if (cache.has(idx)) return cache.get(idx);
          const history = kl.slice(0, idx + 1);
          const btc = btcCandles?.filter(b => b.time <= kl[idx].time);
          const result = evaluateCandle12Agents(history, idx, btc, {
            side: 'LONG', isNearLive: false, easSnap: null, mlBrain: null, botCfg
          });
          cache.set(idx,result);
          return result;
        };
        const firstTrigger = firstTriggerBeforePeak(rootHit, evaluate);
        const firstEligible = firstTriggerBeforePeak(rootHit, evaluate, true);
        const firstReason = firstTrigger?.vetoes?.length
          ? firstTrigger.vetoes.join(' · ')
          : firstTrigger?.missingConfirmations ? firstTrigger.ok12 + '/12 agentes favoráveis (mínimo 7)' : null;
        const liquidityStudy = studyLiquidity(kl,rootHit.idx,tf,'LONG',botCfg);
        const macro15m = tf==='5m' && kl[0]?.marketSource==='BINANCE_USDM'
          ? closedAuditBars(await fetchKlines(g.symbol,'15m',180),'15m',auditAsOfSec) : null;
        const paperReplay = paperRallyReplay(kl,rootHit,g.symbol,tf,macro15m);

        const missedId = `MISSED_${g.symbol}_${tf}_${rootHit.audit.metrics.timeSec}`;
        const rec = {
          id: missedId,
          symbol: g.symbol,
          tf,
          side: 'LONG',
          chg24h: safeNum(g.chg24h, 1),
          quoteVolM: safeNum(g.quoteVol / 1e6, 1),
          timeSec: rootHit.audit.metrics.timeSec,
          entryPrice: rootHit.audit.metrics.entryPrice,
          mfePct: rootHit.fut.mfePct,
          maePct: rootHit.fut.maePct,
          netPct: rootHit.fut.netPct,
          barsToPeak: rootHit.fut.barsToPeak,
          top35Now, firstTrigger, firstReason, firstEligible, liquidityStudy, paperReplay,
          whyNotReasons: Array.from(new Set(whyNotReasons)),
          audit12: rootHit.audit,
          vec16: rootHit.audit.vec16,
          alreadyCurated: Boolean(approvedMap[missedId]),
          suggestedStatus: 'GOLD'
        };
        missedRallies.push(rec);
        // Retrospective root is a research reference, not an automatic ML win.
      }

      // One count per filter and reconstructed root. Keep live decisions separate.
      const topBlockingFilters = rankRootFilters(missedRallies);

      const syncAlerts = [];
      if (botTf && botTf !== tf) syncAlerts.push(`TF divergente: Central em ${tf.toUpperCase()} vs Bot Nuvem em ${botTf.toUpperCase()}.`);
      if (!ledgerAvailable) syncAlerts.push('Ledger PAPER indisponível; Tracker não substitui operações.');
      if (!decisionLogs.length) syncAlerts.push('Nó bot_decision_log está vazio (usando desk_live_radar + reconstrução dos 12 Agentes).');
      if (radarNode?.paused || radarNode?.botActive === false) syncAlerts.push('Bot Telegram está PAUSADO na nuvem.');
      const divCount = vetoedSync.filter((x) => x.divergence).length;
      if (divCount > 0) syncAlerts.push(`${divCount} moeda(s) com divergência direta entre Bot Nuvem e Motor Gráfico.`);
      if (!root.EncryptosFeatureMatrix && !root.EncryptosBacktestEngine) {
        syncAlerts.push('Motor EncryptosBacktestEngine não carregado nesta página (auditoria executada pelo motor causal 12 Agentes embutido).');
      }

      STATE.auditData = {
        auditedAt: new Date().toISOString(),
        tf,
        enginesSync: {
          browserEngineVersion: String(root.EncryptosBacktestEngine?.VERSION || 'STANDALONE_12A'),
          botEngineVersion: radarNode?.engineInfo?.version || radarNode?.version || null,
          workerVersion: radarNode?.version || null,
          workerCommit: radarNode?.workerCommit || null,
          workerCycle: radarNode?.cycle ?? null,
          workerCycleAt: radarNode?.ts ?? null,
          paperEntryAuthority: radarNode?.paperEntryAuthority ?? null,
          botTf,
          botMinScoreLong: safeNum(botCfg.minScoreLong, 0),
          botMinMlProb: safeNum(botCfg.mlMinProb, 0),
          botMaxDistEma29Pct: safeNum(botCfg.maxDistEma29Pct, 2),
          botMinTakerRatio: safeNum(botCfg.minTakerRatio, 2),
          agentLearning,
          mlBrainVersion: mlBrain?.version || null,
          mlSamplesInDb: safeNum(mlBrain?.totalSamplesInDb, 0),
          mlOosWinRatePct: safeNum(mlBrain?.winModel?.mlOosWinRatePct, 1),
          collectorTop35Count: nativeTop.length || Object.keys(easMap).length
        },
        syncAlerts,
        topBlockingFilters,
        wins,
        losses,
        tracker,
        paperStats,
        paperScratchReview:paperScratchReview.sort((a,b)=>(b.closedSec||b.openedSec||0)-(a.closedSec||a.openedSec||0)).slice(0,14),
        vetoedSync,
        missedRallies
      };

      setProgress(100, `Concluído: ${wins.length} Acertos · ${losses.length} Erros · ${vetoedSync.length} Sync · ${missedRallies.length} Altas Perdidas.`);
    } catch (err) {
      setProgress(100, `Erro na auditoria: ${err?.message || 'falha de rede'}`);
      showToast(`❌ Erro na auditoria: ${err?.message || 'falha'}`, 'err');
    } finally {
      STATE.running = false;
      renderModalContent();
    }
  }

  /* =========================================================================
   * 5. APLICAR APRENDIZADO NO ML (FIREBASE CURATION VAULT + NEURAL + SUPABASE)
   * ========================================================================= */
  function getSelectableItems() {
    if (!STATE.auditData) return [];
    return [
      ...STATE.auditData.wins.map((x) => ({ ...x, group: 'WIN' })),
      ...STATE.auditData.losses.filter(x => x.suggestedStatus === 'TRAP_VETO').map((x) => ({ ...x, group: 'LOSS' })),
      ...STATE.auditData.missedRallies.map((x) => ({ ...x, group: 'MISSED' }))
    ];
  }

  async function applySelectedToMl() {
    if (STATE.savingMl || !STATE.auditData) return;
    const items = getSelectableItems().filter((x) => STATE.selectedIds.has(x.id) && isValidVec16(x.vec16));
    if (!items.length) {
      showToast('Selecione ao menos 1 sinal com vetor 16D para enviar ao ML.', 'warn');
      return;
    }

    STATE.savingMl = true;
    renderModalContent();
    try {
      const cfg = getCloudCfg();
      const now = Date.now();
      const approvedPatch = {};
      const vaultPatch = {};
      const sbRows = [];

      for (const it of items) {
        const isTrap = it.suggestedStatus === 'TRAP_VETO' || it.group === 'LOSS';
        const isMega = !isTrap && (Number(it.mfePct) >= 16);
        const safeKey = String(it.id).replace(/[.#$/\[\]]/g, '_');

        approvedPatch[safeKey] = {
          id: it.id,
          symbol: it.symbol,
          tf: it.tf || STATE.tf,
          side: it.side || 'LONG',
          timeSec: Number(it.timeSec) || Math.floor(now / 1000),
          entryPrice: Number(it.entryPrice) > 0 ? Number(it.entryPrice) : 1,
          mfePct: Number(it.mfePct) || 0,
          maePct: Number(it.maePct) || 0,
          netPct: Number(it.netPct) || 0,
          y_win: isTrap ? 0 : 1,
          y_mega: isMega ? 1 : 0,
          status: isTrap ? 'TRAP_VETO' : 'GOLD',
          origin: it.group === 'MISSED' ? 'MASTER_AUDIT_MISSED_ROOT' : `MASTER_AUDIT_${it.group}`,
          vec16: it.vec16.map((n) => clamp(n, -1, 1)),
          savedAt: now
        };

        vaultPatch[safeKey] = {
          id: it.id,
          symbol: it.symbol,
          tf: it.tf || STATE.tf,
          time: Number(it.timeSec) || Math.floor(now / 1000),
          side: it.side || 'LONG',
          kind: isTrap ? 'TRAP_STOP' : (isMega ? 'MEGA_ROOT' : 'STRATEGY_TRADE'),
          outcome: isTrap ? 'LOSS' : 'WIN',
          isGold: !isTrap,
          entryPrice: Number(it.entryPrice) > 0 ? Number(it.entryPrice) : 1,
          mfePct: Number(it.mfePct) || 0,
          maePct: Number(it.maePct) || 0,
          netPct: Number(it.netPct) || 0,
          setupTag: it.group === 'MISSED'
            ? `⭐ Raiz Perdida (+${it.mfePct}% / -${it.maePct}%)`
            : `${isTrap ? '⛔ Trap Auditada' : '⭐ Acerto Auditado'} · ${it.setupTag || ''}`,
          vec16: it.vec16.map((n) => clamp(n, -1, 1)),
          savedAt: now
        };

        sbRows.push({
          id: it.id,
          symbol: it.symbol,
          tf: ['1m', '5m', '15m', '30m', '1h', '4h', '1d'].includes(it.tf) ? it.tf : '15m',
          candle_time: Number(it.timeSec) || Math.floor(now / 1000),
          entry_price: Number(it.entryPrice) > 0 ? Number(it.entryPrice) : 1,
          mfe_pct: Number((Number(it.mfePct) || 0).toFixed(2)),
          mae_pct: Number((Number(it.maePct) || 0).toFixed(2)),
          net_pct: Number((Number(it.netPct) || 0).toFixed(2)),
          y_win: isTrap ? 0 : 1,
          y_mega: isMega ? 1 : 0,
          label: isTrap ? 'TRAP_LOSS' : (isMega ? 'MEGA_40_50' : 'WIN'),
          vec16: it.vec16.map((n) => clamp(n, -1, 1))
        });
      }

      await Promise.all([
        fbRequest(cfg, 'ml_curation_vault/approvedById', 'PATCH', approvedPatch, 7000),
        fbRequest(cfg, 'neural_pattern_vault', 'PATCH', vaultPatch, 7000)
      ]);

      let sbNote = '';
      const sbCfg = getSupabaseCfg();
      if (sbCfg && sbRows.length) {
        try {
          const r = await fetch(`${sbCfg.url}/rest/v1/ml_samples`, {
            method: 'POST',
            headers: buildSbHeaders(sbCfg.key, {
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates,return=minimal'
            }),
            body: JSON.stringify(sbRows)
          });
          if (r.ok) sbNote = ' + Supabase';
        } catch (_) {}
      }

      items.forEach((it) => {
        it.alreadyCurated = true;
        STATE.selectedIds.delete(it.id);
      });
      const goldCnt = items.filter((x) => x.suggestedStatus !== 'TRAP_VETO' && x.group !== 'LOSS').length;
      const trapCnt = items.length - goldCnt;
      showToast(`✅ ML atualizado (${goldCnt} GOLD · ${trapCnt} TRAP_VETO no Firebase${sbNote})!`, 'ok');
    } catch (err) {
      showToast(`❌ Falha ao gravar no ML: ${err?.message || 'erro'}`, 'err');
    } finally {
      STATE.savingMl = false;
      renderModalContent();
    }
  }

  /* =========================================================================
   * 6. CÓPIA DO DOSSIÊ CONSOLIDADO (SAFARI iOS SAFE)
   * ========================================================================= */
  function countDifferences(rows) {
    return rows.some(row => row.divergence != null) ? rows.filter(row => row.divergence).length : null;
  }

  // Read the original causal receipt for every supported setup. Old E1/E2
  // positions recorded the very same observation under mlEntryV3.context.
  // Do not infer a receipt from today's market data or a mismatched event.
  function readOriginalPaperContext(h,snap) {
    const r=snap?.legacyPaperReceipt, setup=h?.strategyKey;
    if(h?.source!=='PAPER_CLOUD'||h.ledgerLegacy||!['E1','E2','E3'].includes(setup)||
      r?.kind!=='PAPER_LEGACY_V14_INTRABAR'||r.symbol!==h.symbol||r.tf!==h.tf||
      r.setup!==setup||!Number.isSafeInteger(r.decidedMs)||typeof r.eventId!=='string'||!r.eventId)return null;
    const observed=snap?.paperEntryContext;
    const match=c=>c?.version===1&&c.symbol===h.symbol&&c.asOfMs===r.decidedMs;
    if(match(observed)&&observed.mode==='OBSERVATION_ONLY'&&observed.tf===h.tf&&
      observed.setup===setup&&observed.eventId===r.eventId)return observed;
    const f=snap?.mlEntryV3;
    if(f?.symbol===h.symbol&&f.tf===h.tf&&f.setup===setup&&f.eventId===r.eventId&&f.asOfMs===r.decidedMs&&match(f.context))
      return {...f.context,tf:h.tf,setup,eventId:r.eventId,mode:'OBSERVATION_ONLY',origin:'ML_ENTRY_CONTEXT_RECEIPT'};
    return null;
  }

  function buildDossierJson() {
    const d = STATE.auditData;
    if (!d) return '';
    const shrinkAudit = (a) => a ? {
      sc: a.score, ok12: a.okCount, verdict: a.verdict, trig: a.triggerType,
      mlWin: a.mlProbWin, vetos: a.hardVetos, warns: a.softWarns, m: a.metrics
    } : null;

    const payload = {
      schema: 'encryptos.master_audit_dossier.v1',
      exportedAt: new Date().toISOString(),
      tf: d.tf,
      enginesSync: d.enginesSync,
      syncAlerts: d.syncAlerts,
      horizonMinutes: 44 * TF_SEC[d.tf] / 60,
      entryAnalysis: 'TF de entrada no ledger. A caixa do setup pode ter outro período. Replay local com velas USD-M fechadas e configuração atual, sem pesos ML atuais ou OI/LSR ao vivo. O estudo de liquidez inclui o caminho posterior. paperEntryContext é a leitura original vinculada ao recibo E1/E2/E3; nunca é um veto nem um replay.',
      rootAnalysis: 'Seleção retrospectiva por MFE/MAE em até 44 velas. Vetos locais reconstruídos com configuração atual sem aplicar o ML de hoje. Top 35 e decisão Cloud na raiz desconhecidos.',
      outcomeScope: 'Wins/losses: até 14 registros recentes no total, fechados no ledger, com resultado em USD e dados suficientes para curadoria. paperStats: resultados fechados com PnL informado, incluindo scratch. surfExits conta somente saídas ALVO SURF MÁXIMO. Tracker: observação separada, ROE estimado em 10x.',
      paperStats: d.paperStats,
      paperScratchReview: d.paperScratchReview || [],
      tracker: (d.tracker || []).map(t => ({
        s:t.symbol, src:t.source, tf:t.tf, side:t.side, px:t.entryPrice, mfe:t.mfePct,
        mae:t.maePct, roe:t.roePct, outcome:t.outcome, ledgerConfirmed:false, entryAudit:t.entryAudit, audit12:shrinkAudit(t.audit12)
      })),
      topBlockingFilters: d.topBlockingFilters,
      counts: {
        wins: d.wins.length,
        losses: d.losses.length,
        tracker: (d.tracker || []).length,
        vetoedSync: d.vetoedSync.length,
        notComparable: d.vetoedSync.filter(x => x.divergence == null).length,
        cloudDataUnavailable: d.vetoedSync.filter(x => x.botStatus==='DATA_UNAVAILABLE').length,
        divergences: countDifferences(d.vetoedSync),
        missedRallies: d.missedRallies.length
      },
      wins: d.wins.map((w) => ({
        s: w.symbol, side: w.side, tf: w.tf, src: w.source, px: w.entryPrice,
        mfe: w.mfePct, mae: w.maePct, roe: w.roePct, setup: w.setupTag, positionId:w.id, netUsd:w.netUsd, ledgerConfirmed:true,
        liquidityStudy:w.liquidityStudy, entryAudit:w.entryAudit, paperEntryContext:w.paperEntryContext??null, audit12:shrinkAudit(w.audit12)
      })),
      losses: d.losses.map((l) => ({
        s: l.symbol, side: l.side, tf: l.tf, src: l.source, px: l.entryPrice,
        mfe: l.mfePct, mae: l.maePct, roe: l.roePct, setup: l.setupTag, positionId:l.id, netUsd:l.netUsd, ledgerConfirmed:true,
        liquidityStudy:l.liquidityStudy, entryAudit:l.entryAudit, paperEntryContext:l.paperEntryContext??null, audit12:shrinkAudit(l.audit12)
      })),
      vetoedSync: d.vetoedSync.map((v) => ({
        s: v.symbol, src: v.source, botTf: v.botTf, top35: v.inTop35, div: v.divergence,
        botSt: v.botStatus, botVeto: v.botVeto, botSc: v.botScore, botMl: v.botMl,
        comparisonReason:v.comparisonReason, botKlineFailure:v.botKlineFailure ?? null,
        firstCloudVeto:v.botStatus==='VETOED'?v.botVeto??null:null,
        chartEng: v.chartEng, audit12: shrinkAudit(v.audit12)
      })),
      missedRalliesOfDay: d.missedRallies.map((m) => ({
        s: m.symbol, chg24h: m.chg24h, volM: m.quoteVolM, top35: null, top35AtAudit: m.top35Now,
        cloudDecisionAtRoot: null, firstTriggerBeforePeak: m.firstTrigger,
        firstTriggerReason: m.firstReason, firstEligibleBeforePeak: m.firstEligible, liquidityStudy:m.liquidityStudy,
        paperReplay:m.paperReplay ?? null,
        rootTimeIso: new Date(m.timeSec * 1000).toISOString(),
        rootPx: m.entryPrice, mfe: m.mfePct, mae: m.maePct, barsToPk: m.barsToPeak,
        whyNot: m.whyNotReasons,
        audit12: shrinkAudit(m.audit12),
        vec16: m.vec16
      }))
    };
    return JSON.stringify(payload, null, 2);
  }

  function openIosCopyDrawer(text) {
    let dr = document.getElementById('eq-mah-copy-drawer');
    if (!dr) {
      dr = document.createElement('div');
      dr.id = 'eq-mah-copy-drawer';
      dr.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:100010', 'background:rgba(0,0,0,0.88)',
        'backdrop-filter:blur(8px)', 'display:flex', 'align-items:flex-end', 'justify-content:center',
        'padding:10px', 'font-family:"JetBrains Mono",monospace'
      ].join(';');
      dr.addEventListener('click', (ev) => { if (ev.target === dr) dr.style.display = 'none'; });
      document.body.appendChild(dr);
    }
    const kb = (text.length / 1024).toFixed(1);
    dr.innerHTML = `
      <div style="width:100%;max-width:44rem;background:#0c0c0e;border:1px solid #32323b;border-radius:20px;padding:14px;color:#f4f4f5;padding-bottom:max(14px,env(safe-area-inset-bottom));">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
          <strong style="font-size:12px;color:#ffffff;">📋 Dossiê Mestre (${kb} KB)</strong>
          <button id="eq-mah-cp-close" type="button" style="width:30px;height:30px;border-radius:9px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <textarea id="eq-mah-cp-ta" readonly rows="10" style="width:100%;box-sizing:border-box;background:#050506;border:1px solid #232329;border-radius:12px;padding:10px;color:#e4e4e7;font-family:'JetBrains Mono',monospace;font-size:16px;line-height:1.35;outline:none;"></textarea>
        <div style="display:flex;gap:8px;margin-top:10px;">
          <button id="eq-mah-cp-dl" type="button" style="padding:10px 12px;border-radius:12px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-size:11px;font-weight:700;cursor:pointer;">⬇️ .JSON</button>
          <button id="eq-mah-cp-now" type="button" style="flex:1;padding:10px 14px;border-radius:12px;background:#00ff88;border:none;color:#050506;font-size:12px;font-weight:800;cursor:pointer;">📋 Copiar Tudo Agora</button>
        </div>
      </div>
    `;
    dr.style.display = 'flex';
    const ta = document.getElementById('eq-mah-cp-ta');
    if (ta) ta.value = text;
    document.getElementById('eq-mah-cp-close')?.addEventListener('click', () => { dr.style.display = 'none'; });
    document.getElementById('eq-mah-cp-dl')?.addEventListener('click', () => {
      const blob = new Blob([text], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `encryptos_master_audit_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
    });
    document.getElementById('eq-mah-cp-now')?.addEventListener('click', () => {
      let ok = false;
      try {
        if (ta) { ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length); ok = document.execCommand('copy'); }
      } catch (_) {}
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          showToast('✅ Dossiê completo copiado! Cole no chat para calibrarmos.', 'ok');
          dr.style.display = 'none';
        }).catch(() => {
          if (ok) { showToast('✅ Dossiê completo copiado!', 'ok'); dr.style.display = 'none'; }
        });
      } else if (ok) {
        showToast('✅ Dossiê completo copiado!', 'ok');
        dr.style.display = 'none';
      }
    });
  }

  async function copyMasterDossier() {
    const text = buildDossierJson();
    if (!text) { showToast('Rode a auditoria primeiro.', 'warn'); return; }
    STATE.lastDossierText = text;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        showToast('✅ Dossiê Mestre copiado! Cole no chat para analisarmos.', 'ok');
        return;
      } catch (_) {}
    }
    openIosCopyDrawer(text);
  }

  /* =========================================================================
   * 7. INTERFACE STEALTH CARBONO (BOTÃO MESTRE ÚNICO + MODAL 4 ABAS)
   * ========================================================================= */
  function badgeStyle(kind) {
    if (kind === 'great') return 'background:rgba(0,255,136,0.14);color:#00ff88;border:1px solid rgba(0,255,136,0.42);';
    if (kind === 'good') return 'background:rgba(34,197,94,0.13);color:#22c55e;border:1px solid rgba(34,197,94,0.35);';
    if (kind === 'warn') return 'background:rgba(249,115,22,0.14);color:#f97316;border:1px solid rgba(249,115,22,0.42);';
    if (kind === 'bad') return 'background:rgba(255,30,66,0.15);color:#ff1e42;border:1px solid rgba(255,30,66,0.45);';
    return 'background:rgba(156,163,175,0.1);color:#a1a1aa;border:1px solid #2a2a32;';
  }

  function renderAgentPills(audit12) {
    if (!audit12 || !Array.isArray(audit12.agents)) {
      return '<div style="font-size:10px;color:#8a8a95;">Vela fora da janela recente de klines (usando vetor 16D salvo).</div>';
    }
    return `
      <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">
        ${audit12.agents.map((a) => {
          const st = a.vote === 'OK' ? badgeStyle('good') : (a.vote === 'VETO' ? badgeStyle('bad') : badgeStyle('warn'));
          return `<span title="${escapeHtml(a.detail)}" style="${st}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;">${escapeHtml(a.id)} ${escapeHtml(a.name)}: ${escapeHtml(a.vote)}</span>`;
        }).join('')}
      </div>
    `;
  }

  function renderTradeCard(item, isLoss) {
    const checked = STATE.selectedIds.has(item.id);
    const hasVec = item.ledgerConfirmed && item.suggestedStatus !== 'REVIEW_EXIT' && isValidVec16(item.vec16);
    const verdict = item.audit12?.verdict || 'N/A';
    const vKind = verdict === 'ENTRARIA' ? 'great' : (verdict === 'OBSERVAR' ? 'warn' : 'bad');
    return `
      <div style="background:#050506;border:1px solid ${checked ? 'rgba(0,255,136,0.5)' : '#232329'};border-radius:14px;padding:11px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
            <input type="checkbox" data-mah-chk="${escapeHtml(item.id)}" ${checked ? 'checked' : ''} ${hasVec ? '' : 'disabled'} style="width:16px;height:16px;accent-color:#00ff88;" />
            <strong style="font-size:12.5px;color:#ffffff;">${escapeHtml(item.symbol)}</strong>
            <span style="${badgeStyle(isLoss ? 'bad' : 'great')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:800;">${escapeHtml(item.side)} · ${escapeHtml(item.source)}</span>
            ${item.alreadyCurated ? `<span style="${badgeStyle('good')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;">✓ No ML</span>` : ''}
          </label>
          <div style="display:flex;align-items:center;gap:6px;font-variant-numeric:tabular-nums;">
            <span style="font-size:11px;font-weight:800;color:${isLoss ? '#ff1e42' : '#00ff88'};">MFE +${item.mfePct}% / MAE -${item.maePct}%</span>
            <a href="./chart.html?symbol=${encodeURIComponent(item.symbol)}" style="padding:3px 7px;border-radius:7px;background:#141418;border:1px solid #32323b;color:#e4e4e7;font-size:10px;text-decoration:none;font-weight:700;">📈 Chart</a>
          </div>
        </div>
        <div style="font-size:10.5px;color:#a1a1aa;margin-top:5px;">
          Entrada: <strong style="color:#fff;">$${fmtPrice(item.entryPrice)}</strong> · ${item.source === 'Top 3 Cloud' ? 'ROE estimado 10×' : 'ROE'}: <strong style="color:${item.roePct >= 0 ? '#22c55e' : '#ff1e42'};">${fmtSigned(item.roePct, 1)}</strong> ·
          Replay gráfico: <span style="${badgeStyle(vKind)}padding:1px 6px;border-radius:5px;font-size:9.5px;font-weight:800;">${verdict} (${item.audit12 ? `${item.audit12.okCount}/12` : '--'})</span>
        </div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:5px;">
          <strong>Entrada ${escapeHtml(item.tf)}</strong> · ${escapeHtml(item.setupTag || '')}
          ${item.entryAudit && !item.audit12 ? ' · Sem histórico USD-M completo para replay' : ''}
        </div>
        ${item.audit12?.hardVetos?.length ? `<div style="font-size:10px;color:#f97316;margin-top:4px;">⚠️ Alertas na vela: ${escapeHtml(item.audit12.hardVetos.join(' | '))}</div>` : ''}
        ${renderAgentPills(item.audit12)}
      </div>
    `;
  }

  function renderSyncCard(v) {
    const a12 = v.audit12;
    const gVerdict = a12?.verdict || 'N/A';
    return `
      <div style="background:#050506;border:1px solid ${v.divergence ? 'rgba(249,115,22,0.65)' : '#232329'};border-radius:14px;padding:11px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="font-size:12.5px;color:#ffffff;">${escapeHtml(v.symbol)}</strong>
            <span style="${badgeStyle('neutral')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;">${escapeHtml(v.source)}</span>
            ${v.divergence == null ? '<span>Sem comparação direta</span>' : v.divergence ? `<span style="${badgeStyle('warn')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:800;">⚡ DIVERGÊNCIA</span>` : `<span style="${badgeStyle('good')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;">Sem conflito detectado</span>`}
          </div>
          <a href="./chart.html?symbol=${encodeURIComponent(v.symbol)}" style="padding:3px 7px;border-radius:7px;background:#141418;border:1px solid #32323b;color:#e4e4e7;font-size:10px;text-decoration:none;font-weight:700;">📈 Chart</a>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:6px;margin-top:7px;font-size:10.5px;">
          <div style="background:#0c0c0e;border:1px solid #232329;border-radius:9px;padding:7px;">
            <div style="font-size:9px;color:#8a8a95;text-transform:uppercase;">Bot Nuvem (${escapeHtml(v.botTf || '--')})</div>
            <div style="color:${v.botStatus==='DATA_UNAVAILABLE'?'#f97316':v.botStatus==='VETOED'?'#ff1e42':'#a1a1aa'};font-weight:800;margin-top:2px;">${escapeHtml(cloudAuditLabel(v))}</div>
            <div style="font-size:9.5px;color:#8a8a95;margin-top:2px;">Score: ${v.botScore ?? '--'} · ML: ${v.botMl !== null ? `${v.botMl}%` : '--'} · Top35: ${v.inTop35 ? 'Sim' : 'Não'}</div>
          </div>
          <div style="background:#0c0c0e;border:1px solid #232329;border-radius:9px;padding:7px;">
            <div style="font-size:9px;color:#8a8a95;text-transform:uppercase;">Gráfico / 12 Agentes (${STATE.tf.toUpperCase()})</div>
            <div style="color:${gVerdict === 'ENTRARIA' ? '#00ff88' : (gVerdict === 'OBSERVAR' ? '#f97316' : '#ff1e42')};font-weight:800;margin-top:2px;">${gVerdict} (${a12 ? `${a12.okCount}/12 · Sc ${a12.score}` : '--'})</div>
            <div style="font-size:9.5px;color:#8a8a95;margin-top:2px;">Gatilho: ${escapeHtml(a12?.triggerType || '--')} · Base: ${a12?.metrics?.distBaseAtr ?? '--'} ATR</div>
          </div>
        </div>
        ${v.comparisonReason ? `<p style="font-size:10px;color:#a1a1aa;">${escapeHtml(v.comparisonReason)}</p>` : ''}
        ${renderAgentPills(a12)}
      </div>
    `;
  }

  function paperStudyLabel(label, r) {
    if (!r) return label + ': não encontrada antes do pico';
    return label + ': ' + r.setup + ' às ' +
      new Date(r.candleCloseSec*1000).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}) +
      ' · $' + fmtPrice(r.price) + ' · espaço observado até o pico +' + r.remainingMfePct + '%';
  }

  function renderMissedCard(m) {
    const checked = STATE.selectedIds.has(m.id);
    const dt = new Date(m.timeSec * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    return `
      <div style="background:#050506;border:1px solid ${checked ? 'rgba(0,255,136,0.55)' : '#232329'};border-radius:14px;padding:11px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:7px;cursor:pointer;">
            <input type="checkbox" data-mah-chk="${escapeHtml(m.id)}" ${checked ? 'checked' : ''} style="width:16px;height:16px;accent-color:#00ff88;" />
            <strong style="font-size:12.5px;color:#ffffff;">${escapeHtml(m.symbol)}</strong>
            <span style="${badgeStyle('great')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:800;">+${m.chg24h}% (24h)</span>
            <span style="${badgeStyle('neutral')}padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;">${m.top35Now == null ? 'Top 35 atual indisponível' : m.top35Now ? 'No Top 35 agora' : 'Fora do Top 35 agora'}</span>
          </label>
          <a href="./chart.html?symbol=${encodeURIComponent(m.symbol)}" style="padding:3px 7px;border-radius:7px;background:#141418;border:1px solid #32323b;color:#e4e4e7;font-size:10px;text-decoration:none;font-weight:700;">📈 Chart</a>
        </div>
        <div style="font-size:10.5px;color:#d4d4d8;margin-top:5px;font-variant-numeric:tabular-nums;">
          Raiz t0 (${dt}): <strong style="color:#fff;">$${fmtPrice(m.entryPrice)}</strong> ·
          Onda <strong style="color:#00ff88;">+${m.mfePct}%</strong> / Calor <strong style="color:#ff1e42;">-${m.maePct}%</strong> ·
          Base <strong>${m.audit12.metrics.distBaseAtr} ATR</strong> · RSI <strong>${m.audit12.metrics.rsi}</strong> · Corredor <strong>${m.audit12.metrics.corridorRR}R</strong>
        </div>
        <div style="background:#0c0c0e;border:1px solid rgba(249,115,22,0.35);border-radius:9px;padding:7px 9px;margin-top:6px;font-size:10px;color:#f97316;">
          <strong>Vetos locais na raiz retrospectiva</strong> · ${escapeHtml(m.whyNotReasons.join(' • ') || 'Nenhum')}<br>
          Primeiro gatilho antes do pico · ${m.firstTrigger
            ? escapeHtml(m.firstTrigger.trigger + ' (+' + m.firstTrigger.barsAfterRoot + ' velas) · ' + m.firstTrigger.verdict)
            : 'Não identificado'}<br>
          ${m.firstReason ? escapeHtml(m.firstReason) + '<br>' : ''}
          Primeiro parecer favorável dos 12 agentes (não é entrada Paper) · ${m.firstEligible
            ? escapeHtml(m.firstEligible.trigger + ' (+' + m.firstEligible.barsAfterRoot + ' velas) · $' + fmtPrice(m.firstEligible.price))
            : 'Nenhuma'}<br>
          ${m.liquidityStudy ? 'Estudo 15m · ' + escapeHtml(m.liquidityStudy.path.map(r=>r.label).join(' → ')) + '<br>' : ''}
          ${m.paperReplay && ['SEM_VELA_USDM_IDENTIFICADA','SEM_JANELA_DE_ENTRADA','VELAS_PERP_FECHADAS_INCOMPLETAS'].includes(m.paperReplay.rootReason)
            ? 'Raiz sem janela de velas USD-M comprovada.<br>' : ''}
          ${m.paperReplay?.rootStatus === 'UNSUPPORTED' ? 'Replay estrutural Paper indisponível neste período.<br>' : ''}
          ${m.paperReplay && m.paperReplay.rootStatus !== 'UNSUPPORTED' && m.paperReplay.rootReason !== 'SEM_VELA_USDM_IDENTIFICADA'
            ? escapeHtml(paperStudyLabel('Estrutura da regra atual',m.paperReplay.firstOperationalStructure)) + '<br>' +
            escapeHtml(paperStudyLabel('E2 em simulação paralela',m.paperReplay.firstShadowE2)) + '<br>' +
            escapeHtml(paperStudyLabel('E3 em simulação paralela',m.paperReplay.firstShadowE3)) + '<br>' +
            'Estrutura observada não confirma entrada ou execução.<br>' : ''}
          Decisão Cloud e Top 35 na raiz sem confirmação histórica.
        </div>
        ${renderAgentPills(m.audit12)}
      </div>
    `;
  }

  function renderModalShell() {
    if (typeof document === 'undefined' || !document.body) return;
    let modal = document.getElementById('eq-mah-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-mah-modal';
      modal.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:100000', 'background:rgba(5,5,6,0.92)',
        'backdrop-filter:blur(10px)', 'display:none', 'flex-direction:column',
        'font-family:"JetBrains Mono",monospace', 'color:#f4f4f5'
      ].join(';');
      document.body.appendChild(modal);
    }
    modal.style.display = STATE.open ? 'flex' : 'none';
    if (!STATE.open) return;

    modal.innerHTML = `
      <div style="shrink:0;background:#0c0c0e;border-bottom:1px solid #232329;padding:max(10px,env(safe-area-inset-top)) 14px 10px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <span style="${badgeStyle('great')}padding:3px 8px;border-radius:8px;font-size:10px;font-weight:800;">🧠 CENTRAL MESTRE</span>
          <strong style="font-size:12.5px;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Auditoria 12 Agentes, Sincronia &amp; ML 16D</strong>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <select id="eq-mah-tf" style="background:#050506;border:1px solid #32323b;border-radius:9px;padding:6px 8px;color:#ffffff;font-family:inherit;font-size:16px;font-weight:700;outline:none;">
            <option value="auto" ${STATE.followCloud ? 'selected' : ''}>Auto · Bot</option>
            ${Object.keys(TF_SEC).map(t=>`<option value="${t}" ${!STATE.followCloud && STATE.tf === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <button id="eq-mah-rerun" type="button" ${STATE.running ? 'disabled' : ''} style="padding:7px 11px;border-radius:9px;background:#ffffff;color:#050506;border:none;font-size:11px;font-weight:800;cursor:pointer;opacity:${STATE.running ? '0.5' : '1'};">
            ${STATE.running ? '⏳ Rodando...' : '🔄 Rodar Raio-X'}
          </button>
          <button id="eq-mah-close" type="button" style="width:32px;height:32px;border-radius:9px;background:#141418;border:1px solid #232329;color:#a1a1aa;font-weight:800;cursor:pointer;">✕</button>
        </div>
      </div>

      <div style="background:#050506;border-bottom:1px solid #232329;padding:7px 14px;">
        <div id="eq-mah-prog-lbl" style="font-size:10px;color:#a1a1aa;margin-bottom:4px;">${escapeHtml(STATE.progressMsg)}</div>
        <div style="width:100%;height:5px;background:#141418;border-radius:99px;overflow:hidden;">
          <div id="eq-mah-prog-bar" style="height:100%;background:#00ff88;width:${STATE.progressPct}%;transition:width 180ms ease;"></div>
        </div>
      </div>

      <div id="eq-mah-body" style="flex:1;overflow-y:auto;padding:12px 14px;max-width:1100px;width:100%;margin:0 auto;box-sizing:border-box;"></div>

      <div style="shrink:0;background:#0c0c0e;border-top:1px solid #232329;padding:10px 14px max(12px,env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
        <button id="eq-mah-apply-ml" type="button" style="flex:1;min-width:165px;max-width:340px;padding:11px 14px;border-radius:12px;background:#00ff88;border:none;color:#050506;font-size:12px;font-weight:800;cursor:pointer;">
          ⚡ Aplicar no ML (${STATE.selectedIds.size})
        </button>
        <button id="eq-mah-copy-all" type="button" style="flex:1;min-width:165px;max-width:340px;padding:11px 14px;border-radius:12px;background:#141418;border:1px solid #32323b;color:#ffffff;font-size:12px;font-weight:800;cursor:pointer;">
          📋 Copiar Dossiê p/ Análise
        </button>
      </div>
    `;

    document.getElementById('eq-mah-close')?.addEventListener('click', () => {
      STATE.open = false;
      modal.style.display = 'none';
    });
    document.getElementById('eq-mah-tf')?.addEventListener('change', (ev) => {
      STATE.followCloud = ev.target.value === 'auto';
      if (!STATE.followCloud) STATE.tf = ev.target.value;
      runFullAudit();
    });
    document.getElementById('eq-mah-rerun')?.addEventListener('click', () => runFullAudit());
    document.getElementById('eq-mah-apply-ml')?.addEventListener('click', () => applySelectedToMl());
    document.getElementById('eq-mah-copy-all')?.addEventListener('click', () => copyMasterDossier());

    renderModalContent();
  }

  function renderModalContent() {
    const body = document.getElementById('eq-mah-body');
    const applyBtn = document.getElementById('eq-mah-apply-ml');
    const rerunBtn = document.getElementById('eq-mah-rerun');
    const tfSelect = document.getElementById('eq-mah-tf');
    if (tfSelect) tfSelect.disabled = STATE.running;
    if (applyBtn) {
      applyBtn.textContent = STATE.savingMl ? '⏳ Salvando no ML...' : `⚡ Aplicar no ML (${STATE.selectedIds.size})`;
      applyBtn.disabled = Boolean(STATE.savingMl || STATE.running || STATE.selectedIds.size === 0);
      applyBtn.style.opacity = applyBtn.disabled ? '0.45' : '1';
    }
    if (rerunBtn) {
      rerunBtn.textContent = STATE.running ? '⏳ Rodando...' : '🔄 Rodar Raio-X';
      rerunBtn.disabled = STATE.running;
      rerunBtn.style.opacity = STATE.running ? '0.5' : '1';
    }
    if (!body) return;

    const d = STATE.auditData;
    if (!d) {
      body.innerHTML = `
        <div style="text-align:center;padding:34px 12px;color:#8a8a95;font-size:11.5px;">
          ${STATE.running ? '⏳ Coletando dados do Bot, 12 Agentes e Top Altas 24h...' : 'Toque em 🔄 Rodar Raio-X para iniciar a auditoria completa.'}
        </div>
      `;
      return;
    }

    const divCount = countDifferences(d.vetoedSync);
    const tabs = [
      { id: 'missed', label: `🚀 Altas Perdidas (${d.missedRallies.length})` },
      { id: 'sync', label: `🚫 Vetados & Sync (${d.vetoedSync.length})` },
      { id: 'wins', label: `✅ Acertos PAPER (${d.wins.length})` },
      { id: 'losses', label: `🛑 Erros PAPER (${d.losses.length})` },
      { id: 'tracker', label: `Top 3 · Observação (${(d.tracker || []).length})` }
    ];

    let tabHtml = '';
    if (STATE.activeTab === 'missed') {
      tabHtml = d.missedRallies.length
        ? d.missedRallies.map(renderMissedCard).join('')
        : '<div style="padding:18px;text-align:center;color:#8a8a95;font-size:11px;">Nenhuma alta 24h (>= +10%) com raiz limpa perdida encontrada nesta janela.</div>';
    } else if (STATE.activeTab === 'sync') {
      tabHtml = d.vetoedSync.length
        ? d.vetoedSync.map(renderSyncCard).join('')
        : '<div style="padding:18px;text-align:center;color:#8a8a95;font-size:11px;">Sem moedas na fila do Radar/Caixa-Preta neste momento.</div>';
    } else if (STATE.activeTab === 'tracker') {
      tabHtml = (d.tracker || []).length ? d.tracker.map(t => renderTradeCard(t,t.outcome==='LOSS')).join('') : '<div>Sem registros recentes do Tracker.</div>';
    } else if (STATE.activeTab === 'wins') {
      tabHtml = d.wins.length
        ? d.wins.map((w) => renderTradeCard(w, false)).join('')
        : '<div style="padding:18px;text-align:center;color:#8a8a95;font-size:11px;">Nenhum trade vencedor recente encontrado para auditar.</div>';
    } else {
      tabHtml = d.losses.length
        ? d.losses.map((l) => renderTradeCard(l, true)).join('')
        : '<div style="padding:18px;text-align:center;color:#8a8a95;font-size:11px;">Nenhum stop/trap recente encontrado para auditar.</div>';
    }

    body.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:10px;text-align:center;font-variant-numeric:tabular-nums;">
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:8px 4px;">
          <div style="font-size:9px;color:#8a8a95;">RÓTULOS WIN</div>
          <div style="font-size:16px;font-weight:800;color:#00ff88;">${d.wins.length}</div>
        </div>
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:8px 4px;">
          <div style="font-size:9px;color:#8a8a95;">RÓTULOS LOSS</div>
          <div style="font-size:16px;font-weight:800;color:#ff1e42;">${d.losses.length}</div>
        </div>
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:8px 4px;">
          <div style="font-size:9px;color:#8a8a95;">DIVERGÊNCIAS</div>
          <div style="font-size:16px;font-weight:800;color:${divCount > 0 ? '#f97316' : '#22c55e'};">${divCount ?? '—'}</div>
        </div>
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:8px 4px;">
          <div style="font-size:9px;color:#8a8a95;">ALTAS PERDIDAS</div>
          <div style="font-size:16px;font-weight:800;color:#f97316;">${d.missedRallies.length}</div>
        </div>
      </div>

      <div style="font-size:11px;color:#a1a1aa;margin:6px 0 10px;">
        Ledger PAPER: ${d.paperStats?.available ? `${d.paperStats.closed} fechados com PnL · ${d.paperStats.winRatePct ?? '—'}% win · líquido USD ${d.paperStats.netUsd} · ${d.paperStats.missingNetUsd} sem PnL informado · ${d.paperStats.missingHistory} sem histórico confirmado` : 'indisponível'}.
        <br>Entradas por período · resultados com PnL · Surf conta saídas no alvo máximo
        ${Object.entries(d.paperStats?.byEntryTf || {}).map(([t,r])=>`<div><strong>${t==='unknown'?'Sem TF':escapeHtml(t)}</strong> · ${r.wins}/${r.closed} ganhos · ${r.surfExits} Surf · US$ ${r.netUsd}</div>`).join('')}
        <br>Cartões de ganhos e perdas mostram até 14 operações recentes. Top 3 é observação separada.
        <br>Gráfico ${escapeHtml(d.tf)} · até ${44*TF_SEC[d.tf]/60} min por alta · alterar aqui afeta só a análise.
        <br>Treino periódico · ${d.enginesSync.mlSamplesInDb ?? '—'} exemplos
        <br>Agentes Paper em observação · ${d.enginesSync.agentLearning?.samples ?? '—'} entradas verificadas
        <br>O replay gráfico usa regras locais. Os agentes Paper aprendem no Cloud.
      </div>
      ${d.syncAlerts.length ? `
        <div style="background:#0c0c0e;border:1px solid rgba(249,115,22,0.45);border-radius:12px;padding:9px 11px;margin-bottom:10px;font-size:10.5px;color:#f97316;">
          <strong>⚠️ Alertas de Sincronia:</strong> ${escapeHtml(d.syncAlerts.join(' | '))}
        </div>
      ` : ''}

      ${d.topBlockingFilters.length ? `
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:12px;padding:9px 11px;margin-bottom:10px;">
          <div style="font-size:9.5px;color:#8a8a95;text-transform:uppercase;margin-bottom:6px;font-weight:700;">🔎 Vetos locais por raiz retrospectiva</div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;">
            ${d.topBlockingFilters.map((f) => `
              <span style="${badgeStyle('warn')}padding:3px 7px;border-radius:7px;font-size:10px;font-weight:700;">
                ${escapeHtml(f.filter)} (${f.count}x)
              </span>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:6px;margin-bottom:8px;">
        ${tabs.map((t) => {
          const on = STATE.activeTab === t.id;
          return `
            <button type="button" data-mah-tab="${t.id}" style="flex-shrink:0;padding:7px 11px;border-radius:10px;border:1px solid ${on ? '#ffffff' : '#232329'};background:${on ? '#ffffff' : '#141418'};color:${on ? '#050506' : '#a1a1aa'};font-family:inherit;font-size:10.5px;font-weight:800;cursor:pointer;">
              ${t.label}
            </button>
          `;
        }).join('')}
      </div>

      <div>${tabHtml}</div>
    `;

    body.querySelectorAll('[data-mah-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        STATE.activeTab = btn.getAttribute('data-mah-tab');
        renderModalContent();
      });
    });

    body.querySelectorAll('[data-mah-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const id = chk.getAttribute('data-mah-chk');
        if (chk.checked) STATE.selectedIds.add(id);
        else STATE.selectedIds.delete(id);
        renderModalContent();
      });
    });
  }

  function openHub(autoRun = true) {
    STATE.open = true;
    renderModalShell();
    if (autoRun && !STATE.auditData && !STATE.running) {
      runFullAudit();
    }
  }

  function injectMasterButton() {
    if (typeof document === 'undefined' || !document.body) return;
    if (document.getElementById('eq-master-audit-btn')) return;

    const btn = document.createElement('button');
    btn.id = 'eq-master-audit-btn';
    btn.type = 'button';
    btn.title = 'Central Mestre: Acertos, Erros, Vetados vs. Entraria, Altas Perdidas, ML 16D e Dossiê';
    btn.textContent = '🧠 Central IA';
    btn.style.cssText = [
      'display:inline-flex', 'align-items:center', 'justify-content:center', 'gap:5px',
      'padding:6px 11px', 'border-radius:10px', 'background:#00ff88', 'color:#050506',
      'border:1px solid #00ff88', 'font-family:"JetBrains Mono",monospace',
      'font-size:11px', 'font-weight:800', 'cursor:pointer', 'white-space:nowrap', 'flex-shrink:0'
    ].join(';');
    btn.addEventListener('click', () => openHub(true));

    const cloudBtn = document.getElementById('btn-cloud-sync');
    if (cloudBtn && cloudBtn.parentElement) {
      cloudBtn.insertAdjacentElement('afterend', btn);
      return;
    }

    // Fallback flutuante ergonômico acima da safe-area caso a tela não tenha #btn-cloud-sync
    btn.style.position = 'fixed';
    btn.style.right = '12px';
    btn.style.bottom = 'max(74px, calc(env(safe-area-inset-bottom) + 64px))';
    btn.style.zIndex = '99950';
    btn.style.boxShadow = '0 10px 28px rgba(0,0,0,0.75)';
    document.body.appendChild(btn);
  }

  function boot() {
    injectMasterButton();
    setTimeout(injectMasterButton, 1200);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  root.EncryptosMasterAuditHub = {
    VERSION,
    FEATURE_NAMES,
    open: () => openHub(true),
    runFullAudit,
    applySelectedToMl,
    copyMasterDossier,
    evaluateCandle12Agents,
    getState: () => ({
      tf: STATE.tf,
      auditData: STATE.auditData,
      selectedCount: STATE.selectedIds.size
    })
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
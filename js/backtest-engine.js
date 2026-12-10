/**
 * MOTOR ISOLADO DE BACKTEST — js/backtest-engine.js (v4.0.1 Compact Pro • Data-Driven)
 * Zero dependências externas | Zero Build Step | Safari iOS, GitHub Pages & Node.js 20
 *
 * O que esta v4.0.0 consolida de forma enxuta e 100% íntegra:
 * 1. Hidratação completa Cloud 15s + Cache Firebase + Séries 50v eAssets + Timeline 1m.
 * 2. Todos os 17 setups (Spring, Sniper Sweep, Ciclo Wyckoff 50%, Mestre v3.5, Super Onda, etc.) + 19 Gates DNA.
 * 3. Simulador Direcional Unificado (zero código duplicado Long/Short + Simetria Short no Surf Escada).
 * 4. Suporte nativo a Alavancagem (1x–20x), Stop (100% Margem Isolada / Estrutural / % Fixo) e 0 a 0 (+5% BE).
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EncryptosBacktestEngine = api;
  if (typeof window !== 'undefined') window.EncryptosBacktestEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  /* =========================================================================
   * 1. CONFIGURAÇÕES PADRÃO DO MOTOR & CUSTOS REAIS DE FUTUROS (0,15%)
   * ========================================================================= */
  const DEFAULT_CONFIG = Object.freeze({
    roundtripFeePct: 0.10,      // 0,10% (Taker entrada + saída Binance USD-M)
    slippagePct: 0.05,          // 0,05% buffer de slippage
    totalCostPct: 0.15,         // 0,15% descontado em toda simulação
    oosSplitRatio: 0.70,        // 70% In-Sample (Treino) / 30% Out-of-Sample (Teste Cego)
    maxHoldBars: 160,           // Horizonte para surfar ondas longas completas
    cooldownBars: 2,            // Velas mínimas de espera após encerrar trade
    maxCrowdedFunding: 0.00045, // Veto Long se Funding >= +0,045%
    defaultCapital: 10000,      // Banca base p/ cálculo determinístico
    riskPerTradeFrac: 0.005,    // 0,5% de risco por operação
    maxLeverageCap: 3.0,        // Teto nocional padrão (escalonado se leverage > 3)
    leverage: 1,                // Alavancagem isolada simulada (1x a 20x)
    stopMode: 'STRUCTURAL',     // 'STRUCTURAL' | 'MARGIN_100' | 'FIXED_PCT'
    stopFixedPct: 5.0,          // % de stop fixo quando stopMode === 'FIXED_PCT'
    beTriggerPct: 0,            // 0 = Auto Liq 1 | >0 = % p/ 0 a 0 (ex: 5) | -1 = Sem BE
    dnaStorageKey: 'eq_tv_saved_dna_v1',
    panelMasterKey: 'eq_active_panel_strategy_v1',
    pendingOrderKey: 'eq5_pending_4d_order'
  });

  const TF_MAP = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1D': '1D' };
  const TF_SEC = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

  /* =========================================================================
   * 2. UTILITÁRIOS PUROS, INDICADORES BASE & HIDRATAÇÃO NUVEM/TIMELINE
   * ========================================================================= */
  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function fmtPrice(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    return p >= 10000 ? p.toFixed(1) : p >= 100 ? p.toFixed(2) : p >= 1 ? p.toFixed(3) : p >= 0.01 ? p.toFixed(5) : p.toFixed(6);
  }

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    const abs = Math.abs(v), sign = v < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
    return `${sign}$${abs.toFixed(0)}`;
  }

  function safeLsJson(key, fallback = null) {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      }
    } catch (_) {}
    return fallback;
  }

  function calcEmaValues(values, period) {
    if (!Array.isArray(values) || !values.length) return [];
    const k = 2 / (period + 1), out = new Array(values.length);
    let ema = values[0];
    for (let i = 0; i < values.length; i++) {
      ema = i === 0 ? values[i] : values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }

  function calcRsiValues(closes, period = 14) {
    const out = new Array(closes.length).fill(50);
    if (!closes || closes.length < 2) return out;
    let avgGain = 0, avgLoss = 0;
    for (let i = 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0, loss = diff < 0 ? -diff : 0;
      if (i <= period) {
        avgGain = (avgGain * (i - 1) + gain) / i;
        avgLoss = (avgLoss * (i - 1) + loss) / i;
      } else {
        avgGain = (avgGain * (period - 1) + gain) / period;
        avgLoss = (avgLoss * (period - 1) + loss) / period;
      }
      out[i] = Number((100 - 100 / (1 + (avgLoss === 0 ? 100 : avgGain / avgLoss))).toFixed(2));
    }
    return out;
  }

  function calcAtrValues(candles, period = 14) {
    const out = new Array(candles.length).fill(0);
    if (!candles || !candles.length) return out;
    out[0] = Math.max(candles[0].high - candles[0].low, candles[0].close * 0.002);
    for (let i = 1; i < candles.length; i++) {
      const tr = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      );
      out[i] = i < period ? ((out[i - 1] * (i - 1) + tr) / i) : ((out[i - 1] * (period - 1) + tr) / period);
    }
    return out;
  }

  function readEassetsScalar(symObj, baseKey, tf) {
    if (!symObj || typeof symObj !== 'object') return null;
    const extract = (raw) => {
      const last = Array.isArray(raw) ? raw[raw.length - 1] : raw;
      const val = Array.isArray(last) ? last[last.length - 1] : last;
      const n = Number(val);
      return Number.isFinite(n) ? n : null;
    };
    if (baseKey.includes(':') && symObj[baseKey] != null) return extract(symObj[baseKey]);
    const mapped = tf ? (TF_MAP[tf] || tf) : null;
    const keys = mapped
      ? [`${baseKey}:${mapped}`, `${baseKey}:${tf}`, `${baseKey}:5m`, `${baseKey}:1m`, `${baseKey}:4h`, baseKey]
      : [baseKey, `${baseKey}:5m`, `${baseKey}:1m`, `${baseKey}:4h`];
    for (let i = 0; i < keys.length; i++) {
      if (symObj[keys[i]] != null) {
        const n = extract(symObj[keys[i]]);
        if (n !== null) return n;
      }
    }
    return null;
  }

  function readEassetsSeries(symObj, baseKey, tf) {
    if (!symObj || typeof symObj !== 'object') return [];
    const mapped = tf ? (TF_MAP[tf] || tf) : null;
    const keys = baseKey.includes(':') ? [baseKey] : (mapped ? [`${baseKey}:${mapped}`, `${baseKey}:${tf}`, baseKey] : [baseKey]);
    for (let k = 0; k < keys.length; k++) {
      const raw = symObj[keys[k]];
      if (Array.isArray(raw) && raw.length > 0) {
        const out = raw.map((item) => {
          const v = Array.isArray(item) ? parseFloat(item[item.length - 1]) : parseFloat(item);
          return Number.isFinite(v) ? v : null;
        });
        if (out.some((x) => x !== null)) return out;
      }
    }
    return [];
  }

  function parseTimelineRawText(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    const rows = [], dtRe = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;
    const parseShort = (tk) => {
      const m = tk && String(tk).trim().replace(/[,%]/g, '').match(/^([+−-]?\d+(?:\.\d+)?)([kKmMbB])?$/);
      if (!m) return NaN;
      const n = parseFloat(m[1].replace('−', '-')), u = (m[2] || '').toLowerCase();
      return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
    };
    for (const ln of rawText.split(/\r?\n/)) {
      const m = ln.match(dtRe);
      if (!m) continue;
      const tsSec = Math.floor(new Date(m[1].replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
      if (!Number.isFinite(tsSec) || tsSec <= 0) continue;
      const after = ln.slice(ln.indexOf(m[1]) + m[1].length);
      const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
      const emaDir = /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0;
      const tks = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').trim().split(/\s+/);
      const nums = tks.map((t) => ({ raw: t, val: parseShort(t) })).filter((x) => Number.isFinite(x.val));
      if (nums.length < 6 || nums[0].val <= 0) continue;
      const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
      const off = hasLvl ? 1 : 0;
      rows.push({
        time: tsSec, price: nums[0].val, chgPct: chgM ? parseFloat(chgM[1].replace('−', '-')) : 0, emaDir,
        trades: nums[1]?.val ?? 0, trdLvl: hasLvl ? nums[2].val : 0, trdMin: nums[2 + off]?.val ?? 0,
        tps: nums[3 + off]?.val ?? 0, rsi: nums[4 + off]?.val ?? 50, exp: nums[5 + off]?.val ?? 0,
        expBtc: nums[6 + off]?.val ?? 0, rangeLvl: 0
      });
    }
    return rows.sort((a, b) => a.time - b.time);
  }

  function resolveCoinExternalFeeds(symbol, ctx = {}) {
    const cleanSym = normSym(symbol), isBtc = cleanSym === 'BTCUSDT';
    let coinEas = null, fromCloudEas = false;

    const rawEas = ctx.eassetsSnapshot || ctx.eassetsMap || null;
    if (rawEas && typeof rawEas === 'object') {
      const container = (rawEas.data && typeof rawEas.data === 'object' && !Array.isArray(rawEas.data))
        ? rawEas.data
        : (rawEas.coins && typeof rawEas.coins === 'object' ? rawEas.coins : rawEas);
      if (container[cleanSym] && typeof container[cleanSym] === 'object') coinEas = container[cleanSym];
      else if (Object.keys(rawEas).some((k) => /^(price|oi|lsr|rsi|exp|trades_second|ema_trend|range_level)/i.test(k))) coinEas = rawEas;
    }
    if (!coinEas && typeof globalThis !== 'undefined') {
      const live = globalThis.EncryptosCloudSync?.getCoinSnapshot?.(cleanSym) || globalThis.__ENCRYPTOS_CLOUD_LATEST__?.coins?.[cleanSym] || null;
      if (live && typeof live === 'object') { coinEas = live; fromCloudEas = true; }
    }
    if (!coinEas) {
      const latestBatch = safeLsJson('eq_cloud_standardized_latest_v1');
      const singleCoin = !latestBatch?.coins?.[cleanSym] ? safeLsJson(`eq_cloud_cache_coin_${cleanSym}`) : null;
      if (latestBatch?.coins?.[cleanSym]) { coinEas = latestBatch.coins[cleanSym]; fromCloudEas = true; }
      else if (singleCoin?.data) { coinEas = singleCoin.data; fromCloudEas = true; }
    }

    let rawTlRows = [], fromCloudTl = false;
    if (Array.isArray(ctx.timelineRows) && ctx.timelineRows.length) rawTlRows = ctx.timelineRows;
    else if (ctx.timelinePack && normSym(ctx.timelinePack.symbol || cleanSym) === cleanSym && Array.isArray(ctx.timelinePack.rows)) rawTlRows = ctx.timelinePack.rows;
    else if (typeof ctx.timelineText === 'string' && ctx.timelineText.trim().length > 20) rawTlRows = parseTimelineRawText(ctx.timelineText);
    else {
      const cloudTl = typeof globalThis !== 'undefined' ? globalThis.EncryptosCloudSync?.getCoinTimeline?.(cleanSym) : null;
      if (Array.isArray(cloudTl) && cloudTl.length) { rawTlRows = cloudTl; fromCloudTl = true; }
      else {
        for (const k of [`eq_cloud_cache_tl_${cleanSym}`, 'eq10_eas_timeline', 'eq94_eas_timeline_ev']) {
          const saved = safeLsJson(k);
          if (saved && normSym(saved.symbol || cleanSym) === cleanSym && Array.isArray(saved.rows) && saved.rows.length) {
            rawTlRows = saved.rows;
            if (k.startsWith('eq_cloud_')) fromCloudTl = true;
            break;
          }
        }
      }
    }

    const dedupTl = new Map();
    for (const r of rawTlRows) {
      if (!r || !Number.isFinite(Number(r.time))) continue;
      const tSec = Number(r.time) > 1e11 ? Math.floor(Number(r.time) / 1000) : Math.floor(Number(r.time));
      dedupTl.set(tSec, {
        time: tSec, price: Number(r.price) || 0, chgPct: Number(r.chgPct ?? 0), emaDir: Number(r.emaDir ?? 0),
        trades: Number(r.trades ?? 0), trdLvl: Number(r.trdLvl ?? 0), trdMin: Number(r.trdMin ?? 0),
        tps: Number(r.tps ?? r.trades_second ?? 0),
        rsi: Number.isFinite(Number(r.rsi)) ? Number(r.rsi) : null,
        exp: Number.isFinite(Number(r.exp)) ? Number(r.exp) : null,
        expBtc: Number.isFinite(Number(r.expBtc ?? r.exp_btc)) ? Number(r.expBtc ?? r.exp_btc) : null,
        rangeLvl: Number(r.rangeLvl ?? r.range_level ?? 0)
      });
    }
    const timelineRows = Array.from(dedupTl.values()).sort((a, b) => a.time - b.time);
    const cloudHistory = Array.isArray(coinEas?.__cloudHistory) ? coinEas.__cloudHistory : [];
    const sc = (k, t) => readEassetsScalar(coinEas, k, t);

    const tps1m = sc('trades_second', '1m'), tps5m = sc('trades_second', '5m'), tps30m = sc('trades_second', '30m');
    const trdMin1m = sc('trades_minute', '1m'), trdMin30m = sc('trades_minute', '30m');
    let easTpsAccelRatio = null;
    if (tps1m !== null && (tps30m !== null || tps5m !== null)) {
      easTpsAccelRatio = Number((tps1m / Math.max(0.25, (tps30m !== null && tps30m > 0) ? tps30m : (tps5m || tps1m))).toFixed(2));
    } else if (trdMin1m !== null && trdMin30m !== null && trdMin30m > 0) {
      easTpsAccelRatio = Number((trdMin1m / trdMin30m).toFixed(2));
    }

    const mtf = {
      hasEassets: Boolean(coinEas), fromCloud: Boolean(fromCloudEas || fromCloudTl), cloudTicks: cloudHistory.length,
      hasTimeline: timelineRows.length > 0, timelineCount: timelineRows.length,
      exp1m: sc('exp', '1m'), exp5m: sc('exp', '5m'), exp15m: sc('exp', '15m'), exp1h: sc('exp', '1h'), exp4h: sc('exp', '4h'),
      expBtc1m: sc('exp_btc', '1m'), expBtc5m: sc('exp_btc', '5m'), expBtc15m: sc('exp_btc', '15m'), expBtc1h: sc('exp_btc', '1h'), expBtc4h: sc('exp_btc', '4h'),
      ema1h: sc('ema_trend', '1h'), ema4h: sc('ema_trend', '4h'),
      oiTrend5m: sc('oi_trend', '5m'), oiTrend4h: sc('oi_trend', '4h'),
      lsr5m: sc('lsr', '5m'), lsrTrend5m: sc('lsr_trend', '5m'), lsrTrend4h: sc('lsr_trend', '4h'),
      tps1m, tps5m, tps30m, easTpsAccelRatio, trdLvl1m: sc('trades_level', '1m'),
      range15m: sc('range_level', '15m'), range1h: sc('range_level', '1h'), range4h: sc('range_level', '4h'),
      mtfBullAligned: false, mtfBearAligned: false
    };

    if (coinEas) {
      const rsBull = isBtc ? ((mtf.exp1h ?? mtf.exp15m ?? 0) > 0 && (mtf.exp4h ?? 0) >= -1)
        : ((mtf.expBtc5m ?? 0) > 0 && (mtf.expBtc15m ?? 0) >= 0 && ((mtf.expBtc1h ?? 0) > 0 || (mtf.expBtc4h ?? 0) > 0));
      const rsBear = isBtc ? ((mtf.exp1h ?? mtf.exp15m ?? 0) < 0 && (mtf.exp4h ?? 0) <= 1)
        : ((mtf.expBtc5m ?? 0) < 0 && (mtf.expBtc15m ?? 0) <= 0 && ((mtf.expBtc1h ?? 0) < 0 || (mtf.expBtc4h ?? 0) < 0));
      mtf.mtfBullAligned = Boolean(rsBull && (((mtf.oiTrend5m ?? 0) > 0 || (mtf.oiTrend4h ?? 0) > 1.5) && ((mtf.lsrTrend5m ?? 0) <= 0 || (mtf.lsrTrend4h ?? 0) < -2)));
      mtf.mtfBearAligned = Boolean(rsBear && ((mtf.lsr5m ?? 0) >= 1.85 || (mtf.lsrTrend5m ?? 0) > 0 || (mtf.oiTrend5m ?? 0) < -0.5));
    }
    return { coinEas, timelineRows, cloudHistory, mtf };
  }

  function aggregateTimelineWindow(tlRows, startPtr, barStart, barEnd, isBtc) {
    let ptr = startPtr;
    while (ptr < tlRows.length && tlRows[ptr].time < barStart - 30) ptr++;
    if (ptr >= tlRows.length || tlRows[ptr].time >= barEnd) return { nextPtr: ptr, matched: null };

    const bucket = [];
    let scan = ptr;
    while (scan < tlRows.length && tlRows[scan].time < barEnd) {
      if (tlRows[scan].time >= barStart - 30) bucket.push(tlRows[scan]);
      scan++;
    }
    if (!bucket.length) return { nextPtr: ptr, matched: null };

    const first = bucket[0], last = bucket[bucket.length - 1];
    let maxTps = 0, sumTps = 0, maxTrdLvl = 0, maxRangeLvl = 0, hadQuiet = false, hadBull = false;
    const inspectRow = (r, lim) => {
      if (r.rangeLvl > maxRangeLvl) maxRangeLvl = r.rangeLvl;
      if ((r.exp !== null && r.exp <= lim) || (!isBtc && r.expBtc !== null && r.expBtc <= lim) || r.emaDir <= 0) hadQuiet = true;
      if ((r.exp !== null && r.exp >= -lim) || (!isBtc && r.expBtc !== null && r.expBtc >= -lim) || r.emaDir >= 0) hadBull = true;
    };
    for (let k = 0; k < bucket.length; k++) {
      const r = bucket[k];
      if (r.tps > maxTps) maxTps = r.tps;
      sumTps += r.tps;
      if (r.trdLvl > maxTrdLvl) maxTrdLvl = r.trdLvl;
      inspectRow(r, 1.2);
    }
    for (let p = Math.max(0, ptr - 4); p < ptr; p++) {
      if (barStart - tlRows[p].time <= 360) inspectRow(tlRows[p], 1.0);
    }

    const burst = maxTrdLvl >= 1 || maxTps >= Math.max(4, first.tps * 1.35);
    const tlFlipBull = Boolean(hadQuiet && last.exp !== null && last.exp > 0 && (isBtc || (last.expBtc !== null && last.expBtc > 0)) &&
      (last.emaDir > 0 || (last.exp >= 4 && (isBtc || last.expBtc >= 2))) && burst && (last.rsi === null || (last.rsi >= 52 && last.rsi <= 76)));
    const tlFlipBear = Boolean(hadBull && last.exp !== null && last.exp < 0 && (isBtc || (last.expBtc !== null && last.expBtc < 0)) &&
      (last.emaDir < 0 || (last.exp <= -4 && (isBtc || last.expBtc <= -2))) && burst && (last.rsi === null || (last.rsi <= 48 && last.rsi >= 24)));

    return {
      nextPtr: scan,
      matched: {
        minutesCount: bucket.length, tps: Number((maxTps * 0.65 + (sumTps / bucket.length) * 0.35).toFixed(2)),
        maxTps, trdLvl: maxTrdLvl, emaDir: last.emaDir, rsi: last.rsi, exp: last.exp, expBtc: last.expBtc,
        rangeLvl: maxRangeLvl, tlFlipBull, tlFlipBear
      }
    };
  }

  /* =========================================================================
   * 3. MATRIZ DE FEATURES VELA A VELA (ZERO LOOK-AHEAD BIAS + SIMETRIA WYCKOFF)
   * ========================================================================= */
  function buildFeatureMatrix(ctx = {}) {
    const symbol = normSym(ctx.symbol || 'BTCUSDT'), isBtc = symbol === 'BTCUSDT';
    const tf = String(ctx.tf || '15m').toLowerCase(), tfSec = TF_SEC[tf] || 900;
    const c = Array.isArray(ctx.candles) ? ctx.candles : [];
    if (c.length < 35) return [];

    const { coinEas, timelineRows, cloudHistory, mtf } = resolveCoinExternalFeeds(symbol, ctx);
    const closes = c.map((x) => x.close);
    const e9 = calcEmaValues(closes, 9), e21 = calcEmaValues(closes, 21), e50 = calcEmaValues(closes, 50), e100 = calcEmaValues(closes, 100);
    const rsiArr = calcRsiValues(closes, 14), atrArr = calcAtrValues(c, 14);

    const btcList = Array.isArray(ctx.btcCandles) ? ctx.btcCandles : [];
    const btcCloses = btcList.map((b) => b.close), btcE9 = calcEmaValues(btcCloses, 9), btcE21 = calcEmaValues(btcCloses, 21);
    const btcInfoByTime = new Map();
    for (let bi = 0; bi < btcList.length; bi++) {
      const b = btcList[bi];
      if (!b || !Number.isFinite(b.time) || !Number.isFinite(b.close)) continue;
      const bPrev4 = btcList[Math.max(0, bi - 4)]?.close || b.close;
      const bLowPrev8 = bi >= 16 ? Math.min(...btcList.slice(bi - 16, bi - 8).map((x) => x.low)) : b.low;
      const bLowLast8 = bi >= 8 ? Math.min(...btcList.slice(bi - 8, bi + 1).map((x) => x.low)) : b.low;
      btcInfoByTime.set(b.time, {
        close: b.close, ret4Pct: ((b.close - bPrev4) / Math.max(1e-9, bPrev4)) * 100,
        bullTrend: btcE9[bi] >= btcE21[bi] * 0.999, madeLowerLow: bLowLast8 < bLowPrev8 * 0.9995
      });
    }

    let lastBtcInfo = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const ratioCloses = c.map((bar) => {
      if (btcInfoByTime.has(bar.time)) lastBtcInfo = btcInfoByTime.get(bar.time);
      return isBtc ? bar.close : bar.close / Math.max(1e-9, lastBtcInfo.close);
    });
    const rFast = calcEmaValues(ratioCloses, 6), rSlow = calcEmaValues(ratioCloses, 18);
    const liveFunding = Number.isFinite(ctx.fundingRate) ? ctx.fundingRate : readEassetsScalar(coinEas, 'funding_rate', null);

    const hydrateDerivPts = (directPts, histField, easKey) => {
      if (Array.isArray(directPts) && directPts.length) return [...directPts];
      if (cloudHistory.length >= 2) {
        const pts = cloudHistory.filter((h) => Number.isFinite(h[histField]) && h[histField] > 0 && Number.isFinite(h.ts))
          .map((h) => ({ time: Math.floor(h.ts / 1000), value: h[histField] }));
        if (pts.length) return pts;
      }
      if (coinEas) {
        const ser = readEassetsSeries(coinEas, easKey, '5m');
        if (ser.length >= 3) {
          const lastT = c[c.length - 1].time;
          return ser.map((v, idx) => ({ time: lastT - (ser.length - 1 - idx) * 300, value: v }))
            .filter((p) => Number.isFinite(p.value) && p.value > 0);
        }
      }
      return [];
    };
    const oiPts = hydrateDerivPts(ctx.oiPoints, 'oi', 'oi');
    const lsrPts = hydrateDerivPts(ctx.lsrPoints, 'lsr', 'lsr');

    const tpsSeries = new Array(c.length).fill(0), trdLvlSeries = new Array(c.length).fill(0);
    const expSeries = new Array(c.length).fill(0), expBtcSeries = new Array(c.length).fill(0);
    const emaScoreSeries = new Array(c.length).fill(0), rangeLvlSeries = new Array(c.length).fill(0);
    const barDeltaUsdSeries = new Array(c.length).fill(0), easTailFlags = new Array(c.length).fill(false);

    for (let i = 0; i < c.length; i++) {
      const bar = c[i];
      const rawTrades = bar.trades > 0 ? bar.trades : Math.round((bar.volume / Math.max(1e-9, bar.close)) * 0.25);
      tpsSeries[i] = Number((rawTrades / tfSec).toFixed(2));
      let baseSum = 0, cnt = 0;
      for (let k = Math.max(0, i - 20); k < i; k++) { baseSum += tpsSeries[k]; cnt++; }
      const ratio = tpsSeries[i] / (cnt > 0 ? Math.max(0.2, baseSum / cnt) : Math.max(0.2, tpsSeries[i]));
      trdLvlSeries[i] = ratio >= 3.2 ? 5 : ratio >= 2.4 ? 4 : ratio >= 1.8 ? 3 : ratio >= 1.45 ? 2 : ratio >= 1.2 ? 1 : 0;
      expSeries[i] = Number((((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000).toFixed(2));
      expBtcSeries[i] = isBtc ? 0 : Number((((rFast[i] - rSlow[i]) / Math.max(1e-9, rSlow[i])) * 1000).toFixed(2));
      emaScoreSeries[i] = (bar.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 1 : -1) + (e50[i] > e100[i] ? 1 : -1);

      if (i >= 20) {
        const w10 = c.slice(i - 10, i + 1), w38 = c.slice(Math.max(0, i - 38), i + 1);
        const span10 = Math.max(...w10.map((x) => x.high)) - Math.min(...w10.map((x) => x.low));
        const span38 = Math.max(1e-9, Math.max(...w38.map((x) => x.high)) - Math.min(...w38.map((x) => x.low)));
        const cr = span10 / span38;
        rangeLvlSeries[i] = cr <= 0.25 ? 5 : cr <= 0.35 ? 4 : cr <= 0.46 ? 3 : cr <= 0.60 ? 2 : 1;
      }
      const totV = Math.max(bar.volume, 1e-9);
      const buyV = Number.isFinite(bar.takerBuyVol) && bar.takerBuyVol > 0 ? bar.takerBuyVol : totV * (bar.close >= bar.open ? 0.54 : 0.46);
      barDeltaUsdSeries[i] = 2 * buyV - totV;
    }

    const easOiTrendTail = new Array(c.length).fill(null), easLsrTrendTail = new Array(c.length).fill(null);
    let eassetsInjectedBars = 0;
    if (coinEas && c.length > 0) {
      const injectTail = (baseKey, targetArr, allowScalar = true) => {
        const ser = readEassetsSeries(coinEas, baseKey, tf);
        if (ser.length > 1) {
          const offset = c.length - ser.length;
          for (let s = 0; s < ser.length; s++) {
            const idx = offset + s;
            if (idx >= 0 && idx < c.length && ser[s] !== null) { targetArr[idx] = ser[s]; easTailFlags[idx] = true; }
          }
          if (ser.length > eassetsInjectedBars) eassetsInjectedBars = Math.min(c.length, ser.length);
        } else if (allowScalar) {
          const val = readEassetsScalar(coinEas, baseKey, tf);
          if (val !== null) { targetArr[c.length - 1] = val; easTailFlags[c.length - 1] = true; if (!eassetsInjectedBars) eassetsInjectedBars = 1; }
        }
      };
      injectTail('trades_second', tpsSeries, tf === '1m');
      injectTail('trades_level', trdLvlSeries);
      injectTail('exp', expSeries);
      if (!isBtc) injectTail('exp_btc', expBtcSeries);
      injectTail('range_level', rangeLvlSeries);
      injectTail('ema_trend', emaScoreSeries);
      injectTail('rsi', rsiArr);
      const derivSuffix = (tf === '1m' || tf === '5m' || tf === '15m') ? '5m' : '4h';
      injectTail(`oi_trend:${derivSuffix}`, easOiTrendTail);
      injectTail(`lsr_trend:${derivSuffix}`, easLsrTrendTail);
    }

    const tlWindowByBar = new Array(c.length).fill(null);
    let tlPtr = 0, timelineBarsMatched = 0;
    for (let i = 0; i < c.length && timelineRows.length > 0; i++) {
      const res = aggregateTimelineWindow(timelineRows, tlPtr, c[i].time, c[i].time + tfSec, isBtc);
      tlPtr = res.nextPtr;
      if (res.matched) {
        tlWindowByBar[i] = res.matched; timelineBarsMatched++;
        if (res.matched.tps > 0) tpsSeries[i] = res.matched.tps;
        if (res.matched.trdLvl > trdLvlSeries[i]) trdLvlSeries[i] = res.matched.trdLvl;
        if (res.matched.exp !== null) expSeries[i] = res.matched.exp;
        if (!isBtc && res.matched.expBtc !== null) expBtcSeries[i] = res.matched.expBtc;
        if (res.matched.rangeLvl > rangeLvlSeries[i]) rangeLvlSeries[i] = res.matched.rangeLvl;
      }
    }

    let oiPtr = 0, lsrPtr = 0, oiFast = 0, oiSlow = 0, lsrFast = 0, lsrSlow = 0;
    const kFast = 2 / 5, kSlow = 2 / 13;
    const confirmedSwingHighs = [], confirmedSwingLows = [];
    let lastSwingHigh = c[0].high, lastSwingLow = c[0].low;
    let lastSweptLiquidityLow = c[0].low, lastSweptLiquidityHigh = c[0].high;
    let runningBtc = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const oiAligned = new Array(c.length).fill(null), lsrAligned = new Array(c.length).fill(null);
    const features = new Array(c.length);

    for (let i = 0; i < c.length; i++) {
      let newPivotLow = null, newPivotHigh = null;
      if (i >= 4) {
        const p = i - 2, cp = c[p];
        if (cp.high >= c[p - 1].high && cp.high >= c[p - 2].high && cp.high >= c[p + 1].high && cp.high >= c[p + 2].high) {
          lastSwingHigh = cp.high; newPivotHigh = cp.high;
          confirmedSwingHighs.push({ idx: p, price: cp.high });
          if (confirmedSwingHighs.length > 30) confirmedSwingHighs.shift();
        }
        if (cp.low <= c[p - 1].low && cp.low <= c[p - 2].low && cp.low <= c[p + 1].low && cp.low <= c[p + 2].low) {
          lastSwingLow = cp.low; newPivotLow = cp.low;
          confirmedSwingLows.push({ idx: p, price: cp.low });
          if (confirmedSwingLows.length > 30) confirmedSwingLows.shift();
        }
      }

      const cur = c[i], t = cur.time;
      if (btcInfoByTime.has(t)) runningBtc = btcInfoByTime.get(t);
      const atr = Math.max(atrArr[i], cur.close * 0.0025);
      const span = Math.max(cur.high - cur.low, cur.close * 0.0002);
      const closePos = (cur.close - cur.low) / span;
      const upperWickPct = (cur.high - Math.max(cur.open, cur.close)) / span;
      const lowerWickPct = (Math.min(cur.open, cur.close) - cur.low) / span;
      const noBullRejectWick = upperWickPct <= 0.42 && closePos >= 0.54;
      const noBearRejectWick = lowerWickPct <= 0.42 && closePos <= 0.46;

      const totVol = Math.max(cur.volume, 1e-9);
      const takerBuyUsd = Number.isFinite(cur.takerBuyVol) && cur.takerBuyVol > 0 ? cur.takerBuyVol : totVol * (cur.close >= cur.open ? 0.54 : 0.46);
      const takerBuyPct = (takerBuyUsd / totVol) * 100;

      let sumDelta4 = 0, sumVol4 = 0;
      for (let k = Math.max(0, i - 3); k <= i; k++) { sumDelta4 += barDeltaUsdSeries[k]; sumVol4 += Math.max(c[k].volume, 1e-9); }
      const cvdImb4Pct = (sumDelta4 / Math.max(1e-9, sumVol4)) * 100;
      const cvdBullConfirmed = takerBuyPct >= 52.5 && cvdImb4Pct >= 2.2;
      const cvdBearConfirmed = takerBuyPct <= 47.5 && cvdImb4Pct <= -2.2;

      const prev10 = i >= 10 ? c.slice(i - 10, i) : c.slice(0, Math.max(1, i));
      const prev20 = i >= 20 ? c.slice(i - 20, i) : prev10;
      const low4 = i >= 4 ? Math.min(cur.low, c[i - 1].low, c[i - 2].low, c[i - 3].low) : cur.low;
      const high4 = i >= 4 ? Math.max(cur.high, c[i - 1].high, c[i - 2].high, c[i - 3].high) : cur.high;
      const low10 = prev10.length ? Math.min(...prev10.map((x) => x.low)) : cur.low;
      const high10 = prev10.length ? Math.max(...prev10.map((x) => x.high)) : cur.high;
      const avgVol = prev20.length ? prev20.reduce((s, x) => s + x.volume, 0) / prev20.length : cur.volume;
      const avgAtr20 = i >= 20 ? atrArr.slice(i - 20, i).reduce((s, x) => s + x, 0) / 20 : atr;
      const volRatio = cur.volume / Math.max(1e-9, avgVol);
      const distFromBaseAtr = (cur.close - low10) / atr, distFromTopAtr = (high10 - cur.close) / atr;

      const tlCur = tlWindowByBar[i];
      const trdLvl = tlCur ? Math.max(tlCur.trdLvl, trdLvlSeries[i]) : trdLvlSeries[i];
      const tpsNow = tlCur?.tps || tpsSeries[i];
      const ema = tlCur && tlCur.emaDir !== 0 ? tlCur.emaDir * 4 : emaScoreSeries[i];
      const rsi = (tlCur && tlCur.rsi !== null) ? tlCur.rsi : rsiArr[i];
      const exp = (tlCur && tlCur.exp !== null) ? tlCur.exp : expSeries[i];
      const expBtc = (tlCur && tlCur.expBtc !== null && !isBtc) ? tlCur.expBtc : expBtcSeries[i];
      const rangeLvl = tlCur ? Math.max(tlCur.rangeLvl, rangeLvlSeries[i]) : rangeLvlSeries[i];
      const tlFlipBull = Boolean(tlCur?.tlFlipBull), tlFlipBear = Boolean(tlCur?.tlFlipBear);

      let coilDurationBars = 0, preMaxRangeLvl = 0, boxHigh = -Infinity, boxLow = Infinity;
      for (let k = Math.max(0, i - 14); k < i; k++) {
        const rk = tlWindowByBar[k] ? Math.max(tlWindowByBar[k].rangeLvl, rangeLvlSeries[k]) : rangeLvlSeries[k];
        if (rk > preMaxRangeLvl) preMaxRangeLvl = rk;
        if (rk >= 3 || (k >= 6 && atrArr[k] <= avgAtr20 * 0.88)) {
          coilDurationBars++;
          if (c[k].high > boxHigh) boxHigh = c[k].high;
          if (c[k].low < boxLow) boxLow = c[k].low;
        }
      }
      if (i >= c.length - 16 && coinEas) {
        const mtfRng = Math.max(mtf.range15m || 0, mtf.range1h || 0, mtf.range4h || 0);
        if (mtfRng > preMaxRangeLvl) preMaxRangeLvl = mtfRng;
        if (mtfRng >= 4 && coilDurationBars < 4) coilDurationBars = 4;
      }
      if (!Number.isFinite(boxHigh) || !Number.isFinite(boxLow) || boxHigh <= boxLow) {
        const fb = i >= 8 ? c.slice(i - 8, i) : prev10;
        boxHigh = fb.length ? Math.max(...fb.map((x) => x.high)) : high10;
        boxLow = fb.length ? Math.min(...fb.map((x) => x.low)) : low10;
      }

      const decisionBoxMid = (boxHigh + boxLow) / 2;
      const decisionBoxWidthPct = boxLow > 0 ? ((boxHigh - boxLow) / boxLow) * 100 : 0;
      const coiledFuel = (preMaxRangeLvl >= 3 && coilDurationBars >= 3) || (i >= 6 && atrArr[i - 1] <= avgAtr20 * 0.85);
      const intenseAccumulation = (preMaxRangeLvl >= 4 && coilDurationBars >= 3) || coilDurationBars >= 5;
      const inDecisionZone = coiledFuel && cur.close <= boxHigh * 1.0005 && cur.close >= boxLow * 0.9995;
      const bodyRatio = Math.abs(cur.close - cur.open) / span;
      const trueDisplacementUp = cur.close > cur.open && bodyRatio >= 0.48 && closePos >= 0.62;
      const trueDisplacementDown = cur.close < cur.open && bodyRatio >= 0.48 && closePos <= 0.38;

      const boxBreakoutUp = coiledFuel && cur.close > boxHigh && cur.open <= boxHigh * 1.004 && (cur.close - boxHigh) <= atr * 1.85;
      const boxBreakoutDown = coiledFuel && cur.close < boxLow && cur.open >= boxLow * 0.996 && (boxLow - cur.close) <= atr * 1.85;
      const prevLow2 = i >= 1 ? Math.min(cur.low, c[i - 1].low) : cur.low;
      const prevHigh2 = i >= 1 ? Math.max(cur.high, c[i - 1].high) : cur.high;
      const boxSweepReclaimUp = coiledFuel && prevLow2 < boxLow * 0.9992 && cur.close > boxLow * 1.0004 && cur.close > cur.open &&
        (lowerWickPct >= 0.28 || (i >= 1 && c[i - 1].low < boxLow && bodyRatio >= 0.50)) && (cur.close - boxLow) <= atr * 1.4;
      const boxSweepRejectDown = coiledFuel && prevHigh2 > boxHigh * 1.0008 && cur.close < boxHigh * 0.9996 && cur.close < cur.open &&
        (upperWickPct >= 0.28 || (i >= 1 && c[i - 1].high > boxHigh && bodyRatio >= 0.50)) && (boxHigh - cur.close) <= atr * 1.4;

      let posDelta3 = 0, negDelta3 = 0;
      for (let k = Math.max(0, i - 2); k <= i; k++) {
        if (barDeltaUsdSeries[k] > 0) posDelta3++; else if (barDeltaUsdSeries[k] < 0) negDelta3++;
      }
      const flowPersistenceBull = posDelta3 >= 2 && exp > (i >= 1 ? expSeries[i - 1] - 0.2 : -99);
      const flowPersistenceBear = negDelta3 >= 2 && exp < (i >= 1 ? expSeries[i - 1] + 0.2 : 99);
      const rangeDrop = preMaxRangeLvl >= 4 && rangeLvl < preMaxRangeLvl;
      const rangeReleaseUp = boxBreakoutUp || (intenseAccumulation && rangeDrop && cur.close > decisionBoxMid && cur.close > cur.open);
      const rangeReleaseDown = boxBreakoutDown || (intenseAccumulation && rangeDrop && cur.close < decisionBoxMid && cur.close < cur.open);

      const expPrev3 = i >= 3 ? expSeries[i - 3] : 0, expBtcPrev3 = i >= 3 ? expBtcSeries[i - 3] : 0;
      const expRising = exp > 0 && exp > expPrev3, expFalling = exp < 0 && exp < expPrev3;
      const expBtcRising = isBtc ? expRising : (expBtc > 0 && expBtc > expBtcPrev3);
      const expBtcFalling = isBtc ? expFalling : (expBtc < 0 && expBtc < expBtcPrev3);

      let heldHigherLowVsBtc = false;
      if (!isBtc && i >= 16 && runningBtc.madeLowerLow) {
        const altLowPrev8 = Math.min(...c.slice(i - 16, i - 8).map((x) => x.low));
        const altLowLast8 = Math.min(...c.slice(i - 8, i + 1).map((x) => x.low));
        if (altLowLast8 > altLowPrev8 * 1.0005) heldHigherLowVsBtc = true;
      }
      const btcRegimeOkBull = isBtc || runningBtc.ret4Pct > -0.85 || expBtc >= 2.5 || heldHigherLowVsBtc;
      const btcRegimeOkBear = isBtc || runningBtc.ret4Pct < 0.85 || expBtc <= -2.5;

      const isRecent = i >= c.length - 24;
      const fundingSafeBull = !isRecent || liveFunding === null || liveFunding < DEFAULT_CONFIG.maxCrowdedFunding;
      const fundingSafeBear = !isRecent || liveFunding === null || liveFunding > -DEFAULT_CONFIG.maxCrowdedFunding;
      const negativeFundingSqueeze = isRecent && liveFunding !== null && liveFunding < -0.00008;

      let baseTpsSum = 0, baseTpsCnt = 0, wasQuietFlow = false, wasBullFlow = false;
      for (let k = Math.max(0, i - 11); k < Math.max(0, i - 1); k++) { baseTpsSum += tpsSeries[k]; baseTpsCnt++; }
      for (let k = Math.max(0, i - 7); k < i; k++) {
        if (expSeries[k] <= 1.8 || (!isBtc && expBtcSeries[k] <= 1.8) || emaScoreSeries[k] <= 0) wasQuietFlow = true;
        if (expSeries[k] >= -1.8 || (!isBtc && expBtcSeries[k] >= -1.8) || emaScoreSeries[k] >= 0) wasBullFlow = true;
      }
      const rawTpsJump = tpsNow / Math.max(0.15, baseTpsCnt > 0 ? baseTpsSum / baseTpsCnt : tpsNow);
      const tpsJumpRatio = (i >= c.length - 2 && Number.isFinite(mtf.easTpsAccelRatio) && mtf.easTpsAccelRatio > rawTpsJump) ? mtf.easTpsAccelRatio : rawTpsJump;
      const effectiveTpsDisplay = (i === c.length - 1 && Number.isFinite(mtf.tps1m) && mtf.tps1m > 0) ? mtf.tps1m : tpsNow;
      const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.35;

      // Alinhamento estrito até o fechamento da vela t + tfSec (Zero Look-Ahead Bias!)
      while (oiPtr + 1 < oiPts.length && oiPts[oiPtr + 1].time <= t + tfSec) oiPtr++;
      const oiNow = (oiPts.length && oiPts[oiPtr].time <= t + tfSec) ? oiPts[oiPtr].value : null;
      oiAligned[i] = oiNow;
      const oiPrev = i >= 3 ? oiAligned[i - 3] : null;
      let oiTrend = 0, oiDeltaPct = 0;
      const hasRealOi = Number.isFinite(oiNow) && oiNow > 0;
      if (hasRealOi) {
        oiFast = oiFast === 0 ? oiNow : oiNow * kFast + oiFast * (1 - kFast);
        oiSlow = oiSlow === 0 ? oiNow : oiNow * kSlow + oiSlow * (1 - kSlow);
        oiTrend = ((oiFast - oiSlow) / Math.max(1e-9, oiSlow)) * 1000;
        if (oiPrev && oiPrev > 0) oiDeltaPct = ((oiNow - oiPrev) / oiPrev) * 100;
      }

      while (lsrPtr + 1 < lsrPts.length && lsrPts[lsrPtr + 1].time <= t + tfSec) lsrPtr++;
      const lsrNow = (lsrPts.length && lsrPts[lsrPtr].time <= t + tfSec) ? lsrPts[lsrPtr].value : null;
      lsrAligned[i] = lsrNow;
      const lsrPrev = i >= 3 ? lsrAligned[i - 3] : null;
      let lsrTrend = 0, lsrDeltaPct = 0;
      const hasRealLsr = Number.isFinite(lsrNow) && lsrNow > 0;
      if (hasRealLsr) {
        lsrFast = lsrFast === 0 ? lsrNow : lsrNow * kFast + lsrFast * (1 - kFast);
        lsrSlow = lsrSlow === 0 ? lsrNow : lsrNow * kSlow + lsrSlow * (1 - kSlow);
        lsrTrend = ((lsrFast - lsrSlow) / Math.max(1e-9, lsrSlow)) * 1000;
        if (lsrPrev && lsrPrev > 0) lsrDeltaPct = ((lsrNow - lsrPrev) / lsrPrev) * 100;
      }

      const easOiTr = easOiTrendTail[i], easLsrTr = easLsrTrendTail[i];
      if (easOiTr !== null) oiTrend = easOiTr;
      if (easLsrTr !== null) lsrTrend = easLsrTr;

      const oiGreenBull = (hasRealOi || easOiTr !== null) ? (oiDeltaPct > 0.04 || oiTrend > 0.08) : (volRatio >= 1.25 && cvdBullConfirmed);
      const lsrGreenBull = (hasRealLsr || easLsrTr !== null) ? (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || (hasRealLsr && lsrNow <= 1.20)) : (cvdBullConfirmed && rsi <= 70);
      const oiGreenBear = (hasRealOi || easOiTr !== null) ? ((Math.abs(oiDeltaPct) > 0.05 || (easOiTr !== null && easOiTr < -0.4)) && cur.close < cur.open) : (volRatio >= 1.25 && cvdBearConfirmed);
      const lsrGreenBear = (hasRealLsr || easLsrTr !== null) ? ((hasRealLsr && lsrNow >= 1.75) || lsrDeltaPct > 0.04 || lsrTrend > 0.05) : (cvdBearConfirmed && rsi >= 30);

      const isMtfWindow = i >= c.length - 30;
      const easMtfBull = isMtfWindow && mtf.mtfBullAligned, easMtfBear = isMtfWindow && mtf.mtfBearAligned;
      const poolsAbove = confirmedSwingHighs.filter((h) => h.price > cur.close * 1.002).map((h) => h.price).sort((a, b) => a - b);
      const poolsBelow = confirmedSwingLows.filter((l) => l.price < cur.close * 0.998).map((l) => l.price).sort((a, b) => b - a);
      const roomToResAtr = ((poolsAbove[0] || cur.close + atr * 3.5) - cur.close) / atr;
      const roomToSupAtr = (cur.close - (poolsBelow[0] || cur.close - atr * 3.5)) / atr;

      const freshBullStart = i >= 10 && (wasQuietFlow || tlFlipBull) && cur.close > cur.open && noBullRejectWick && btcRegimeOkBull &&
        fundingSafeBull && exp > 0 && (isBtc || expBtc > 0) && distFromBaseAtr <= 2.6 && rsi >= 48 && rsi <= 73;
      const freshBearStart = i >= 10 && (wasBullFlow || tlFlipBear) && cur.close < cur.open && noBearRejectWick && btcRegimeOkBear &&
        fundingSafeBear && exp < 0 && (isBtc || expBtc < 0) && distFromTopAtr <= 2.6 && rsi <= 52 && rsi >= 27;

      const p1L = Math.min(25, (oiGreenBull ? 15 : 3) + (oiDeltaPct > 0.25 || (easOiTr !== null && easOiTr > 0.8) ? 5 : 0) + (cvdBullConfirmed ? 5 : 0));
      const p2L = Math.min(25, (lsrGreenBull ? 15 : 3) + (lsrDeltaPct < -0.25 || (easLsrTr !== null && easLsrTr < -0.8) || (hasRealLsr && lsrNow < 1.15) ? 6 : 0) + (negativeFundingSqueeze ? 4 : 0));
      const p3L = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseUp ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBull ? 3 : 0));
      let p4L = (exp > 0 ? (expRising ? 9 : 5) : 0) + ((isBtc ? exp > 2 : expBtc > 0) ? (expBtcRising ? 9 : 5) : 0) + (heldHigherLowVsBtc ? 4 : 0) + (easMtfBull ? 4 : 0) + (freshBullStart ? 4 : 0);
      if (rsi > 74 || distFromBaseAtr > 3.2 || !noBullRejectWick || !fundingSafeBull) p4L = Math.max(0, p4L - 16);
      p4L = Math.min(25, p4L);

      const p1S = Math.min(25, (oiGreenBear ? 15 : 3) + (cvdBearConfirmed ? 10 : 0));
      const p2S = Math.min(25, (lsrGreenBear ? 16 : 3) + (hasRealLsr && lsrNow >= 2.05 ? 9 : 0));
      const p3S = Math.min(25, (intenseAccumulation ? 8 : coiledFuel ? 5 : 0) + (rangeReleaseDown ? 6 : 0) + (trdLvl >= 2 ? 7 : trdLvl >= 1 ? 4 : 0) + (tpsJumpRatio >= 1.6 ? 6 : tpsJumpRatio >= 1.3 ? 4 : 0) + (tlFlipBear ? 3 : 0));
      let p4S = (exp < 0 ? (expFalling ? 10 : 6) : 0) + ((isBtc ? exp < -2 : expBtc < 0) ? (expBtcFalling ? 10 : 6) : 0) + (easMtfBear ? 4 : 0) + (freshBearStart ? 4 : 0);
      if (rsi < 26 || distFromTopAtr > 3.2 || !noBearRejectWick || !fundingSafeBear) p4S = Math.max(0, p4S - 16);
      p4S = Math.min(25, p4S);

      const accumFlowBull = inDecisionZone && (oiGreenBull || lsrGreenBull) && (isBtc || expBtc >= -1.5);
      const institutionalExhaustionTop = rsi >= 79 && (cur.close < cur.open || upperWickPct >= 0.42) && (!oiGreenBull || !lsrGreenBull);
      const institutionalExhaustionBot = rsi <= 21 && (cur.close > cur.open || lowerWickPct >= 0.42) && (!oiGreenBear || !lsrGreenBear);

      // Ciclo Completo Wyckoff & Liquidez 50% (Simétrico Long & Short!)
      const eqhCnt = confirmedSwingHighs.filter((h) => h.price > cur.close && Math.abs(h.price - (poolsAbove[0] || h.price)) / cur.close <= 0.004).length;
      const eqlCnt = confirmedSwingLows.filter((l) => l.price < cur.close && Math.abs(l.price - (poolsBelow[0] || l.price)) / cur.close <= 0.004).length;
      const hasLiquidityAbove = (poolsAbove.length > 0 && roomToResAtr >= 1.10) || eqhCnt >= 2 || (lsrGreenBull && oiGreenBull);
      const hasLiquidityBelow = (poolsBelow.length > 0 && roomToSupAtr >= 1.10) || eqlCnt >= 2 || (lsrGreenBear && oiGreenBear);

      const wyckoffSpringBull = Boolean((boxSweepReclaimUp || (i >= 6 && cur.low < low10 * 0.9994 && cur.close > low10 && lowerWickPct >= 0.25 && cur.close > cur.open)) && (oiGreenBull || lsrGreenBull || tpsJumpRatio >= 1.35));
      const wyckoffUtadBear = Boolean((boxSweepRejectDown || (i >= 6 && cur.high > high10 * 1.0006 && cur.close < high10 && upperWickPct >= 0.25 && cur.close < cur.open)) && (oiGreenBear || lsrGreenBear || tpsJumpRatio >= 1.35));

      const macroFloor32 = i >= 24 ? Math.min(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.low)) : low10;
      const sweptMinorLow = cur.low < (i >= 6 ? Math.min(...c.slice(i - 6, i).map((x) => x.low)) : low4) ||
        (i >= 2 && c[i - 1].low < Math.min(...c.slice(Math.max(0, i - 7), i - 1).map((x) => x.low))) || (cur.low <= e21[i] * 1.003 && cur.close > e21[i]);
      const wyckoffReaccumSweepLps = Boolean(i >= 24 && e21[i] >= e50[i] * 0.998 && cur.low > macroFloor32 * 1.012 && sweptMinorLow &&
        cur.close > cur.open && closePos >= 0.56 && cur.close >= e21[i] * 0.999 && (lsrGreenBull || oiGreenBull) &&
        (cvdBullConfirmed || barDeltaUsdSeries[i] > 0) && rsi >= 44 && rsi <= 71 && hasLiquidityAbove);

      const macroCeil32 = i >= 24 ? Math.max(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.high)) : high10;
      const sweptMinorHigh = cur.high > (i >= 6 ? Math.max(...c.slice(i - 6, i).map((x) => x.high)) : high4) || (cur.high >= e21[i] * 0.997 && cur.close < e21[i]);
      const wyckoffRedistSweepLpsy = Boolean(i >= 24 && e21[i] <= e50[i] * 1.002 && cur.high < macroCeil32 * 0.988 && sweptMinorHigh &&
        cur.close < cur.open && closePos <= 0.44 && cur.close <= e21[i] * 1.001 && (lsrGreenBear || oiGreenBear) &&
        (cvdBearConfirmed || barDeltaUsdSeries[i] < 0) && rsi >= 29 && rsi <= 56 && hasLiquidityBelow);

      if (wyckoffSpringBull || wyckoffReaccumSweepLps) lastSweptLiquidityLow = Math.min(cur.low, i >= 1 ? c[i - 1].low : cur.low);
      if (wyckoffUtadBear || wyckoffRedistSweepLpsy) lastSweptLiquidityHigh = Math.max(cur.high, i >= 1 ? c[i - 1].high : cur.high);

      const recentPeak20 = i >= 12 ? Math.max(...c.slice(Math.max(0, i - 20), i).map((x) => x.high)) : high10;
      const recentLow20 = i >= 12 ? Math.min(...c.slice(Math.max(0, i - 20), i).map((x) => x.low)) : low10;
      const liquidityVacuumTop = Boolean(i >= 15 && cur.high >= recentPeak20 * 0.999 && (roomToResAtr < 0.80 || rsi >= 75 || distFromBaseAtr >= 3.15) && (upperWickPct >= 0.36 || cur.close < cur.open) && (!oiGreenBull || !lsrGreenBull));
      const liquidityVacuumBottom = Boolean(i >= 15 && cur.low <= recentLow20 * 1.001 && (roomToSupAtr < 0.80 || rsi <= 25 || distFromTopAtr >= 3.15) && (lowerWickPct >= 0.36 || cur.close > cur.open) && (!oiGreenBear || !lsrGreenBear));

      features[i] = {
        symbol, i, time: t, open: cur.open, high: cur.high, low: cur.low, close: cur.close, atr,
        ema9: e9[i], ema21: e21[i], ema50: e50[i], volRatio, takerBuyPct, cvdImb4Pct, cvdBullConfirmed, cvdBearConfirmed,
        bodyRatio, trueDisplacementUp, trueDisplacementDown, flowPersistenceBull, flowPersistenceBear,
        boxSweepReclaimUp, boxSweepRejectDown, wyckoffSpringBull, wyckoffReaccumSweepLps, hasLiquidityAbove,
        wyckoffUtadBear, wyckoffRedistSweepLpsy, hasLiquidityBelow, liquidityVacuumTop, liquidityVacuumBottom,
        postSweepAnchorLow: lastSweptLiquidityLow, postSweepAnchorHigh: lastSweptLiquidityHigh,
        institutionalExhaustionTop, institutionalExhaustionBot, closePos, upperWickPct, lowerWickPct,
        noBullRejectWick, noBearRejectWick, coiledFuel, intenseAccumulation, coilDurationBars, preMaxRangeLvl, rangeLvl,
        decisionBoxHigh: boxHigh, decisionBoxLow: boxLow, decisionBoxMid, decisionBoxWidthPct,
        inDecisionZone, accumFlowBull, boxBreakoutUp, boxBreakoutDown, rangeReleaseUp, rangeReleaseDown,
        heldHigherLowVsBtc, btcRegimeOkBull, btcRegimeOkBear, fundingSafeBull, fundingSafeBear, negativeFundingSqueeze,
        hasTimelineBar: Boolean(tlCur), hasEassetsBar: Boolean(easTailFlags[i]), tlFlipBull, tlFlipBear, easMtfBull, easMtfBear,
        low4, high4, low10, high10, lastSwingLow, lastSwingHigh, newPivotLow, newPivotHigh,
        poolsAbove: poolsAbove.slice(0, 6), poolsBelow: poolsBelow.slice(0, 6),
        roomToResAtr, roomToSupAtr, distFromBaseAtr, distFromTopAtr,
        trdLvl, tpsNow: effectiveTpsDisplay, tpsJumpRatio, hftIgnited, ema, rsi, exp, expBtc,
        expRising, expFalling, expBtcRising, expBtcFalling, oiNow, lsrNow, oiTrend, lsrTrend,
        oiGreenBull, lsrGreenBull, oiGreenBear, lsrGreenBear, freshBullStart, freshBearStart,
        p1L, p2L, p3L, p4L, p1S, p2S, p3S, p4S,
        ignitionScoreLong: p1L + p2L + p3L + p4L, ignitionScoreShort: p1S + p2S + p3S + p4S
      };
    }

    features.dataFeedMeta = {
      symbol, tf, hasEassets: mtf.hasEassets, eassetsBars: eassetsInjectedBars,
      hasTimeline: mtf.hasTimeline, timelineMinutes: timelineRows.length,
      timelineBarsMatched: timelineBarsMatched, mtf
    };
    return features;
  }

  /* =========================================================================
   * 4. PORTÕES DNA (19 GATES), CATÁLOGO COMPLETO (17 REGRAS) & 6 PERFIS SURF
   * ========================================================================= */
  const ATOMIC_GATES = [
    { id: 'G_DECISION_RELEASE', label: 'Saída Confirmada da Região de Decisão', test: (f, s) => s === 'LONG' ? f.rangeReleaseUp : f.rangeReleaseDown },
    { id: 'G_BOX_ACCUM', label: 'Acumulação R4/R5 Sustentada (≥3v)', test: (f) => f.intenseAccumulation },
    { id: 'G_OI_GREEN', label: 'OI Entrando (Verde)', test: (f, s) => s === 'LONG' ? f.oiGreenBull : f.oiGreenBear },
    { id: 'G_LSR_GREEN', label: 'LSR Caindo (Verde)', test: (f, s) => s === 'LONG' ? f.lsrGreenBull : f.lsrGreenBear },
    { id: 'G_TL_IGNITION', label: 'Virada Confirmada Timeline / HFT', test: (f, s) => s === 'LONG' ? (f.tlFlipBull || (f.freshBullStart && f.tpsJumpRatio >= 1.6)) : (f.tlFlipBear || (f.freshBearStart && f.tpsJumpRatio >= 1.6)) },
    { id: 'G_EAS_MTF', label: 'Força MTF eAssets / EXP Acelerando', test: (f, s) => s === 'LONG' ? (f.easMtfBull || (f.expRising && f.expBtcRising)) : (f.easMtfBear || (f.expFalling && f.expBtcFalling)) },
    { id: 'G_COIL_FUEL', label: 'Combustível Compressão (R3–R5)', test: (f) => f.coiledFuel },
    { id: 'G_CVD_FLOW', label: 'CVD 4v Agressor Confirmado', test: (f, s) => s === 'LONG' ? f.cvdBullConfirmed : f.cvdBearConfirmed },
    { id: 'G_NO_WICK_TRAP', label: 'Fechamento Cheio (Sem Pavio Trap)', test: (f, s) => s === 'LONG' ? f.noBullRejectWick : f.noBearRejectWick },
    { id: 'G_BTC_SAFE', label: 'Filtro Mestre BTC / Desacoplada', test: (f, s) => s === 'LONG' ? f.btcRegimeOkBull : f.btcRegimeOkBear },
    { id: 'G_TPS_16X', label: 'TPS ≥ 1.6x Basal', test: (f) => f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2 },
    { id: 'G_TPS_20X', label: 'Explosão TPS ≥ 2.0x', test: (f) => f.tpsJumpRatio >= 2.0 || f.trdLvl >= 3 },
    { id: 'G_TRD_LVL_2', label: 'Trades Level ≥ 2', test: (f) => f.trdLvl >= 2 },
    { id: 'G_EXP_ACCEL', label: 'EXP & EXP_BTC Acelerando', test: (f, s) => s === 'LONG' ? (f.expRising && f.expBtcRising) : (f.expFalling && f.expBtcFalling) },
    { id: 'G_EARLY_ENTRY', label: 'Base Curta (Dist ≤ 2.1 ATR)', test: (f, s) => s === 'LONG' ? (f.distFromBaseAtr <= 2.1 && f.rsi <= 67) : (f.distFromTopAtr <= 2.1 && f.rsi >= 33) },
    { id: 'G_TAKER_54', label: 'Agressão Taker ≥ 54%', test: (f, s) => s === 'LONG' ? f.takerBuyPct >= 54 : f.takerBuyPct <= 46 },
    { id: 'G_EMA_ALIGN', label: 'EMA Virando a Favor', test: (f, s) => s === 'LONG' ? f.ema >= 0 : f.ema <= 0 },
    { id: 'G_CLEAR_ROOM', label: 'Espaço Livre ≥ 1.6R', test: (f, s) => (s === 'LONG' ? f.roomToResAtr : f.roomToSupAtr) >= 1.6 },
    { id: 'G_SCORE_74', label: 'Score Institucional ≥ 74', test: (f, s) => (s === 'LONG' ? f.ignitionScoreLong : f.ignitionScoreShort) >= 74 }
  ];
  const GATE_MAP = new Map(ATOMIC_GATES.map((g) => [g.id, g]));

  function getBaseRulesCatalog(symbol = 'BTCUSDT') {
    const isBtc = normSym(symbol) === 'BTCUSDT';
    const bullOk = (f) => f.noBullRejectWick && f.btcRegimeOkBull && f.fundingSafeBull;
    const bearOk = (f) => f.noBearRejectWick && f.btcRegimeOkBear && f.fundingSafeBear;
    const relBull = (f) => f.exp > 0 && (isBtc || f.expBtc > 0);
    const relBear = (f) => f.exp < 0 && (isBtc || f.expBtc < 0);

    const longRules = [
      {
        id: 'IGN_LIQUIDITY_SWEEP_SNIPER',
        name: '🧲 Sniper Sweep de Liquidez (Agulhada no Fundo + Absorção + Reclaim)',
        isLongOnly: true,
        tags: ['Sweep Mínima/Caixa', 'Pavio Absorção ≥28%', 'OI↑/LSR↓ ou CVD+', 'Stop Atrás do Pavio'],
        check: (f) => (bullOk(f) && (f.boxSweepReclaimUp || (f.low < f.low10 * 0.9995 && f.close > f.low10 && f.lowerWickPct >= 0.28 && f.close > f.open)) &&
          ((f.oiGreenBull && f.lsrGreenBull) || (f.cvdBullConfirmed && f.hftIgnited)) && f.rsi >= 40 && f.rsi <= 68 && f.distFromBaseAtr <= 2.1) ? 'LONG' : null
      },
      {
        id: 'WYCKOFF_LIQ_RELOAD_50',
        name: '🔄 Ciclo Liquidez & Wyckoff 50% (Spring Estrito + Reload LPS Confirmado)',
        isLongOnly: true,
        tags: ['Spring ou Reload LPS', 'OI↑ + LSR↓ + CVD 3v', 'Veto Vácuo Topo', 'Surf Escada 50%'],
        check: (f) => (!f.liquidityVacuumTop && bullOk(f) && f.roomToResAtr >= 1.25 && f.oiGreenBull && f.lsrGreenBull &&
          (f.cvdBullConfirmed || f.flowPersistenceBull) && relBull(f) && f.hftIgnited &&
          ((f.wyckoffSpringBull && f.rsi >= 44 && f.rsi <= 68) || (f.wyckoffReaccumSweepLps && f.hasLiquidityAbove))) ? 'LONG' : null
      },
      {
        id: 'IGN_SNIPER_COMPLETE_V35',
        name: '🎯 Mestre v3.5 (Limpeza na Base ou Saída Limpa da Decisão + Persistência)',
        isLongOnly: true,
        tags: ['Sweep+Reclaim ou Breakout Cheio', 'Persistência CVD 3v', 'OI↑ + LSR↓ + TPS↑', 'Espaço Livre ≥1.3R'],
        check: (f) => (bullOk(f) && f.roomToResAtr >= 1.25 && f.oiGreenBull && f.lsrGreenBull && relBull(f) && f.flowPersistenceBull && f.hftIgnited &&
          ((f.boxSweepReclaimUp && f.rsi >= 45 && f.rsi <= 69) ||
           (f.rangeReleaseUp && !f.inDecisionZone && f.trueDisplacementUp && (f.cvdBullConfirmed || f.tpsJumpRatio >= 1.5) && f.rsi >= 50 && f.rsi <= 73 && f.distFromBaseAtr <= 2.4))) ? 'LONG' : null
      },
      {
        id: 'IGN_SUPER_WAVE_RUNNER',
        name: '🏄 Super Onda Explosiva (Saída de Caixa ou 1º Pullback Raso + Fluxo Total)',
        isLongOnly: true,
        tags: ['Saída R3-R5 ou 1º LPS', 'OI↑ + LSR↓ + CVD', 'TPS Ativo', 'Forte vs BTC'],
        check: (f) => (bullOk(f) && f.oiGreenBull && f.lsrGreenBull && relBull(f) &&
          (((f.rangeReleaseUp || (f.coiledFuel && f.freshBullStart)) && f.hftIgnited && (f.cvdBullConfirmed || f.tpsJumpRatio >= 1.55) && f.rsi >= 50 && f.rsi <= 74 && f.distFromBaseAtr <= 2.55) ||
           (f.ema >= 4 && f.close > f.open && f.close > f.ema9 && f.low <= f.ema9 * 1.006 && f.low > f.ema21 * 0.996 && f.cvdBullConfirmed && f.expRising && (isBtc || (f.expBtc >= 1.8 && f.expBtcRising)) && f.rsi >= 52 && f.rsi <= 71 && f.distFromBaseAtr <= 2.9))) ? 'LONG' : null
      },
      {
        id: 'IGN_DECISION_ZONE_RELEASE',
        name: '📦➔🚀 Saída da Região de Decisão (Acumulação R4/R5 + Confluência Total)',
        isLongOnly: true,
        tags: ['Acumulação R4/R5', 'Rompeu Região Decisão', 'OI↑ + LSR↓ + TPS↑', 'Virada EXP & BTC > 0'],
        check: (f) => (f.rangeReleaseUp && !f.inDecisionZone && bullOk(f) && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited &&
          (f.cvdBullConfirmed || f.tlFlipBull || f.tpsJumpRatio >= 1.6) && relBull(f) && (f.ema >= 0 || (f.expRising && f.expBtcRising)) &&
          f.rsi >= 50 && f.rsi <= 74 && f.distFromBaseAtr <= 2.45) ? 'LONG' : null
      },
      {
        id: 'IGN_INTENSE_BOX_BREAKOUT',
        name: '🔥 Estouro de Caixa R4/R5 Longa (≥3v Comprimido + Virada Timeline)',
        isLongOnly: true,
        tags: ['Caixa R4/R5 ≥3v', 'Breakout Teto Decisão', 'TPS ≥1.4x + CVD', 'Forte vs BTC'],
        check: (f) => (f.intenseAccumulation && f.boxBreakoutUp && bullOk(f) && (f.oiGreenBull || f.lsrGreenBull) &&
          f.cvdBullConfirmed && f.hftIgnited && relBull(f) && f.rsi >= 52 && f.rsi <= 73) ? 'LONG' : null
      },
      {
        id: 'IGN_EASSETS_TIMELINE_FUSION',
        name: '⚡ Fusão eAssets + Virada Timeline (OI↑ + LSR↓ + TPS/TL + BTC/USD)',
        isLongOnly: true,
        tags: ['Timeline/eAssets Sync', 'OI↑ + LSR↓', 'Salto TPS/Lvl', 'EXP & BTC > 0'],
        check: (f) => ((f.tlFlipBull || (f.freshBullStart && (f.hasEassetsBar || f.easMtfBull || f.coiledFuel))) &&
          bullOk(f) && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && relBull(f) && f.distFromBaseAtr <= 2.45) ? 'LONG' : null
      },
      {
        id: 'IGN_A_PLUS_COIL_SQUEEZE',
        name: '💎 A+ Explosão Pós-Compressão (Coil + OI↑ + LSR↓ + CVD + TPS↑)',
        isLongOnly: true,
        tags: ['Compressão Prévia', 'OI↑ + LSR↓', 'CVD Comprador', 'Sem Pavio Trap'],
        check: (f) => (f.freshBullStart && f.coiledFuel && f.oiGreenBull && f.lsrGreenBull && f.cvdBullConfirmed &&
          f.hftIgnited && f.expRising && f.expBtcRising && f.distFromBaseAtr <= 2.2) ? 'LONG' : null
      },
      {
        id: 'IGN_PURE_TRANSITION',
        name: '🚀 Ignição Pura (OI↑ + LSR↓ + TPS↑ + Forte vs BTC/USD)',
        isLongOnly: true,
        tags: ['OI Trend Verde', 'LSR Caindo', 'TPS + Trd Lvl', 'EXP & EXP_BTC > 0'],
        check: (f) => (f.freshBullStart && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && f.expRising && f.expBtcRising && f.takerBuyPct >= 52) ? 'LONG' : null
      },
      {
        id: 'IGN_EARLY_EXPLOSION',
        name: '💥 Explosão na Base (Salto TPS ≥1.6x + CVD + Virada EXP/BTC)',
        isLongOnly: true,
        tags: ['TPS ≥1.6x Basal', 'CVD Positivo', 'Base ≤2.2 ATR', 'Forte vs BTC'],
        check: (f) => (f.freshBullStart && (f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2) && f.cvdBullConfirmed && relBull(f) && (f.oiGreenBull || f.lsrGreenBull) && f.distFromBaseAtr <= 2.25) ? 'LONG' : null
      },
      {
        id: 'IGN_BTC_DECOUPLED_LEADER',
        name: '🛡️ Líder Desacoplada vs BTC (HL ou EXP_BTC Forte + Fluxo Verde)',
        isLongOnly: true,
        tags: ['Forte na Queda BTC', 'OI↑ + LSR↓', 'CVD + HFT'],
        check: (f) => (f.close > f.open && f.noBullRejectWick && f.fundingSafeBull && (f.heldHigherLowVsBtc || (!isBtc && f.expBtc >= 3.0 && f.expBtcRising)) &&
          f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && f.rsi >= 48 && f.rsi <= 70 && f.distFromBaseAtr <= 2.4) ? 'LONG' : null
      },
      {
        id: 'IGN_SHORT_SQUEEZE_WAVE',
        name: '🧲 Ignição Short Squeeze (OI Entrando + Queda LSR + Agressão)',
        isLongOnly: true,
        tags: ['OI↑ + LSR↓', 'CVD ≥ +2.2%', 'EXP & BTC Positivos'],
        check: (f) => (f.close > f.open && bullOk(f) && f.oiGreenBull && f.lsrGreenBull && f.cvdBullConfirmed &&
          f.hftIgnited && relBull(f) && f.rsi >= 50 && f.rsi <= 70 && f.distFromBaseAtr <= 2.5) ? 'LONG' : null
      },
      {
        id: 'IGN_SCORE_SNIPER_74',
        name: '🎯 Sincronia Institucional A+ (4 Pilares ≥ 74 pts na Base)',
        isLongOnly: true,
        tags: ['Score Ignição ≥74', 'Base Curta', 'Acima EMA9'],
        check: (f) => (f.freshBullStart && f.ignitionScoreLong >= 74 && f.ema >= -2 && f.close > f.ema9) ? 'LONG' : null
      }
    ];

    const bothRules = [
      {
        id: 'IGN_DECISION_RELEASE_BOTH',
        name: '📦➔⚡ Saída da Região de Decisão Dupla (Breakout Long & Breakdown Short)',
        isLongOnly: false,
        tags: ['Caixa Decisão R4/R5', 'Saída Confirmada', 'OI + LSR + TPS + CVD'],
        check: (f) => (f.rangeReleaseUp && !f.inDecisionZone && bullOk(f) && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && relBull(f) && f.rsi >= 50 && f.rsi <= 74) ? 'LONG'
          : (f.rangeReleaseDown && !f.inDecisionZone && bearOk(f) && f.oiGreenBear && f.lsrGreenBear && f.hftIgnited && relBear(f) && f.rsi <= 50 && f.rsi >= 26) ? 'SHORT' : null
      },
      {
        id: 'IGN_SUPER_RUNNER_BOTH',
        name: '🏄 Super Onda Dupla (Ignição + 1º Pullback Long & Short)',
        isLongOnly: false,
        tags: ['Ignição + Continuação', 'OI + LSR + CVD', 'Forte vs BTC'],
        check: (f) => (bullOk(f) && f.oiGreenBull && f.lsrGreenBull && f.cvdBullConfirmed && f.hftIgnited && relBull(f) && f.rsi >= 50 && f.rsi <= 73 && f.distFromBaseAtr <= 2.7) ? 'LONG'
          : (bearOk(f) && f.oiGreenBear && f.lsrGreenBear && f.cvdBearConfirmed && f.hftIgnited && relBear(f) && f.rsi <= 50 && f.rsi >= 27 && f.distFromTopAtr <= 2.7) ? 'SHORT' : null
      },
      {
        id: 'IGN_BIDIRECTIONAL_CORE',
        name: '⚡ Transição Explosiva Dupla A+ (Ignição Long & Flush Short)',
        isLongOnly: false,
        tags: ['OI + LSR Sync', 'CVD Confirmado', 'EXP & BTC Alinhados'],
        check: (f) => (f.freshBullStart && f.oiGreenBull && f.lsrGreenBull && f.cvdBullConfirmed && f.hftIgnited && f.expRising && f.expBtcRising) ? 'LONG'
          : (f.freshBearStart && f.oiGreenBear && f.lsrGreenBear && f.cvdBearConfirmed && f.hftIgnited && f.expFalling && f.expBtcFalling) ? 'SHORT' : null
      },
      {
        id: 'IGN_BIDIRECTIONAL_74',
        name: '🔥 Sincronia 74+ Long & Short (Início da Onda + Anti-Trap)',
        isLongOnly: false,
        tags: ['Score ≥74', 'TPS Ativo', 'Sem Pavio Trap'],
        check: (f) => (f.freshBullStart && f.ignitionScoreLong >= 74 && f.hftIgnited) ? 'LONG'
          : (f.freshBearStart && f.ignitionScoreShort >= 74 && f.hftIgnited) ? 'SHORT' : null
      }
    ];

    return { longRules, bothRules, all: [...longRules, ...bothRules] };
  }

  function getRiskProfilesCatalog() {
    return [
      { pid: 'SURF_LIQ_WYCKOFF_STEP', mode: 'LIQ_WYCKOFF_STEP', label: '🪜 Surf Escada de Liquidez & Wyckoff (Sobe Stop Pós-Limpeza + Trava no Vácuo)', stopLabel: 'Escada Liq+Wyckoff', rrLabel: 'Onda Máx 50%' },
      { pid: 'SURF_MEGA_RUNNER', mode: 'MEGA_WAVE_RUNNER', label: '🏄 Super Surf Runner (Sem Teto nos 40% Finais + 3 Parciais + Trail HL)', stopLabel: 'Runner Livre', rrLabel: 'Super Surf' },
      { pid: 'SURF_CHANDELIER_CLIMAX', mode: 'CHANDELIER_CLIMAX', label: '💎 Surf Chandelier ATR + Dupla Parcial + Saída Clímax', stopLabel: 'Chandelier+HL', rrLabel: 'Surf Elite' },
      { pid: 'SURF_HL_STRUCT', mode: 'HL_TRAIL', label: '🌊 Surf por Pivôs Estruturais (HL) + Liquidez', stopLabel: 'Trail HL', rrLabel: 'Surf Onda' },
      { pid: 'SURF_EMA21_WAVE', mode: 'EMA21_TRAIL', label: '🚀 Surf Tendência (EMA21 Lock + BE em Liq 1)', stopLabel: 'EMA21 Surf', rrLabel: 'Onda Completa' },
      { pid: 'LIQ_POOLS_SPLIT', mode: 'LIQ_TARGETS', label: '🧲 Saída Direta nas Piscinas (Liq 1 & Liq 2)', stopLabel: 'Base+BE', rrLabel: 'Pools Liq.' }
    ];
  }

  /* =========================================================================
   * 5. MAPEAMENTO PÓS-ENTRADA (ESTRUTURA + LIQUIDEZ + 10X / STOP 100% / BE +5%)
   * ========================================================================= */
  function mapPostEntryWaveLevels(f, side, liveLiquidity = null, customCfg = null) {
    const entry = f.close, dir = side === 'LONG' ? 1 : -1;
    const cfg = customCfg ? { ...DEFAULT_CONFIG, ...customCfg } : DEFAULT_CONFIG;
    const lev = Math.max(1, Number(cfg.leverage) || 1);
    const stopMode = String(cfg.stopMode || 'STRUCTURAL').toUpperCase();
    const beTriggerPct = Number(cfg.beTriggerPct ?? 0);

    let risk = 0, stop = 0, stopTag = 'Estrutural';
    if (stopMode === 'MARGIN_100') {
      const frac = Math.min(0.95, (100 / lev) / 100);
      risk = entry * frac;
      stop = dir === 1 ? Math.max(entry * 0.01, entry - risk) : entry + risk;
      stopTag = `Stop 100% (${lev}x • ${(frac * 100).toFixed(1)}%)`;
    } else if (stopMode === 'FIXED_PCT') {
      const frac = Math.max(0.004, Math.min(0.95, (Number(cfg.stopFixedPct) || 5) / 100));
      risk = entry * frac;
      stop = dir === 1 ? Math.max(entry * 0.01, entry - risk) : entry + risk;
      stopTag = `Stop Fixo ${(frac * 100).toFixed(1)}%`;
    } else {
      const minRisk = Math.max(f.atr * 0.58, entry * 0.0028);
      let anchor = dir === 1 ? Math.min(f.low, f.low4) : Math.max(f.high, f.high4);
      if (f.coiledFuel && Number.isFinite(f.decisionBoxLow) && Number.isFinite(f.decisionBoxHigh)) {
        if (dir === 1 && f.decisionBoxLow < entry) anchor = Math.max(anchor, Math.min(f.low, f.decisionBoxWidthPct > 2.2 ? f.decisionBoxMid : f.decisionBoxLow));
        else if (dir === -1 && f.decisionBoxHigh > entry) anchor = Math.min(anchor, Math.max(f.high, f.decisionBoxWidthPct > 2.2 ? f.decisionBoxMid : f.decisionBoxHigh));
      }
      const rawStop = anchor - dir * f.atr * 0.18;
      risk = Math.min(f.atr * 2.05, Math.max(minRisk, Math.abs(entry - rawStop)));
      stop = entry - dir * risk;
    }

    const refStep = stopMode === 'STRUCTURAL' ? risk : Math.max(f.atr * 1.15, entry * 0.025);
    const walls = liveLiquidity?.walls || [], eqhEql = liveLiquidity?.eqhEql || null;
    const candidates = [];
    const pools = dir === 1 ? (f.poolsAbove || []) : (f.poolsBelow || []);
    for (const p of pools) {
      if ((p - entry) * dir > refStep * 1.15) candidates.push({ price: p, label: dir === 1 ? 'Topo/Stops' : 'Fundo/Stops', usd: 0 });
    }
    const wantSide = dir === 1 ? 'ASK' : 'BID';
    for (const w of walls) {
      if (w.side === wantSide && (w.price - entry) * dir > refStep * 1.15) {
        candidates.push({ price: w.price, label: `Parede ${w.mkt || 'BOOK'}`, usd: w.usd || 0 });
      }
    }
    if (dir === 1 && eqhEql?.eqHigh && eqhEql.eqHigh > entry + refStep * 1.15) candidates.push({ price: eqhEql.eqHigh, label: `EQH (${eqhEql.eqHighTouches}x)`, usd: 0 });
    if (dir === -1 && eqhEql?.eqLow && eqhEql.eqLow < entry - refStep * 1.15) candidates.push({ price: eqhEql.eqLow, label: `EQL (${eqhEql.eqLowTouches}x)`, usd: 0 });
    candidates.sort((a, b) => (a.price - b.price) * dir);

    let liq1 = 0, liq1Label = '';
    if (beTriggerPct > 0) {
      liq1 = entry * (1 + dir * (beTriggerPct / 100));
      liq1Label = `+${beTriggerPct}% (Trava 0 a 0)`;
    } else {
      const c1 = candidates.find((c) => Math.abs(c.price - entry) >= refStep * 1.30 && Math.abs(c.price - entry) <= refStep * 2.4);
      liq1 = c1 ? c1.price : entry + dir * refStep * 1.55;
      liq1Label = c1 ? (c1.usd ? `${c1.label} ${fmtUsd(c1.usd)}` : c1.label) : '1.55R (25% + BE)';
    }

    const minDist2 = Math.max(refStep * 2.5, Math.abs(liq1 - entry) * 1.65);
    const c2 = candidates.find((c) => Math.abs(c.price - entry) >= minDist2 && Math.abs(c.price - entry) <= refStep * 5.8);
    const fallbackLiq2 = dir === 1 ? Math.max(liq1 * 1.045, entry + refStep * 3.25) : Math.min(liq1 * 0.955, entry - refStep * 3.25);
    const liq2 = c2 ? c2.price : fallbackLiq2;
    const liq2Label = c2 ? (c2.usd ? `${c2.label} ${fmtUsd(c2.usd)}` : c2.label) : '3.25R (Parcial 2)';

    const minDist3 = Math.max(refStep * 5.3, Math.abs(liq2 - entry) * 1.45);
    const biggestWall = candidates.filter((c) => Math.abs(c.price - entry) >= minDist3)
      .sort((a, b) => (b.usd - a.usd) || (Math.abs(b.price - entry) - Math.abs(a.price - entry)))[0];
    const fallbackTarget = dir === 1 ? Math.max(liq2 * 1.09, entry + refStep * 7.0) : Math.min(liq2 * 0.91, entry - refStep * 7.0);
    const target = biggestWall ? biggestWall.price : fallbackTarget;
    const maxLabel = biggestWall ? (biggestWall.usd ? `Mega ${fmtUsd(biggestWall.usd)}` : 'Pool Macro') : 'Surf Chandelier + Clímax';

    return { entry, stop, risk, liq1, liq1Label, liq2, liq2Label, target, maxLabel, leverage: lev, stopMode, stopTag, beTriggerPct };
  }

  /* =========================================================================
   * 6. COFRE GLOBAL DE ESTRATÉGIAS & ESTRATÉGIA MESTRE DO PAINEL
   * ========================================================================= */
  function dispatchBrowserEvent(name, detail) {
    try { if (typeof window !== 'undefined' && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent(name, { detail })); } catch (_) {}
  }

  function extractStrategySpec(strategyOrSpec, extraMeta = {}) {
    if (!strategyOrSpec) return null;
    const raw = strategyOrSpec.strategy ? strategyOrSpec.strategy : strategyOrSpec;
    const stats = strategyOrSpec.stats || extraMeta.stats || null, baseSpec = raw.dnaSpec || raw;
    const baseRuleId = baseSpec.baseRuleId || raw.ruleId, riskPid = baseSpec.riskPid || raw.riskPid || 'SURF_MEGA_RUNNER';
    if (!baseRuleId) return null;
    const gateIds = Array.isArray(baseSpec.gateIds) ? [...baseSpec.gateIds] : [];
    const canonicalId = `SAVED__${baseRuleId}__${gateIds.length ? gateIds.join('_') : 'BASE'}__${riskPid}`;
    const defaultName = raw.name ? (/^[⭐🧬]/.test(raw.name) ? raw.name : `⭐ ${raw.name}`) : `⭐ Estratégia ${baseRuleId}`;
    return {
      id: baseSpec.id && String(baseSpec.id).startsWith('SAVED__') ? baseSpec.id : canonicalId,
      name: extraMeta.customName || baseSpec.name || defaultName, baseRuleId, gateIds, riskPid,
      originSymbol: (extraMeta.symbol || baseSpec.originSymbol) ? normSym(extraMeta.symbol || baseSpec.originSymbol) : '',
      originTf: extraMeta.tf || baseSpec.originTf || '15m',
      winRate: stats?.winRate ?? baseSpec.winRate ?? null, netReturnPct: stats?.netReturnPct ?? baseSpec.netReturnPct ?? null,
      oosNetPct: stats?.oosNetPct ?? baseSpec.oosNetPct ?? null, isSavedDna: true, savedAt: Date.now()
    };
  }

  function loadSavedDnaSpecs(storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    const saved = safeLsJson(storageKey, []);
    return Array.isArray(saved) ? saved.filter((s) => s && s.baseRuleId && s.riskPid) : [];
  }

  function saveStrategyToVault(strategyOrSpec, extraMeta = {}, storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    const spec = extractStrategySpec(strategyOrSpec, extraMeta);
    if (!spec) return { ok: false, spec: null, list: loadSavedDnaSpecs(storageKey) };
    const sigKey = `${spec.baseRuleId}|${(spec.gateIds || []).join(',')}|${spec.riskPid}`;
    const filtered = loadSavedDnaSpecs(storageKey).filter((x) => x.id !== spec.id && `${x.baseRuleId}|${(x.gateIds || []).join(',')}|${x.riskPid}` !== sigKey);
    filtered.unshift(spec);
    const trimmed = filtered.slice(0, 20);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(storageKey, JSON.stringify(trimmed)); } catch (_) {}
    dispatchBrowserEvent('eq:vault-updated', { saved: spec, list: trimmed });
    return { ok: true, spec, list: trimmed };
  }

  function saveDnaSpecToStorage(dnaSpec, storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    return saveStrategyToVault(dnaSpec, {}, storageKey).list;
  }

  function getGlobalPanelStrategy(masterKey = DEFAULT_CONFIG.panelMasterKey) {
    const raw = safeLsJson(masterKey);
    return (raw && raw.baseRuleId && raw.riskPid) ? raw : null;
  }

  function clearGlobalPanelStrategy(masterKey = DEFAULT_CONFIG.panelMasterKey) {
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(masterKey); } catch (_) {}
    dispatchBrowserEvent('eq:panel-master-changed', null);
    return true;
  }

  function deleteStrategyFromVault(specId, storageKey = DEFAULT_CONFIG.dnaStorageKey) {
    const list = loadSavedDnaSpecs(storageKey).filter((x) => x.id !== specId);
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(storageKey, JSON.stringify(list)); } catch (_) {}
    const master = getGlobalPanelStrategy();
    if (master && master.id === specId) clearGlobalPanelStrategy();
    dispatchBrowserEvent('eq:vault-updated', { deletedId: specId, list });
    return list;
  }

  function setGlobalPanelStrategy(strategyOrSpecOrId, extraMeta = {}, masterKey = DEFAULT_CONFIG.panelMasterKey) {
    const spec = typeof strategyOrSpecOrId === 'string'
      ? (loadSavedDnaSpecs().find((x) => x.id === strategyOrSpecOrId) || null)
      : saveStrategyToVault(strategyOrSpecOrId, extraMeta).spec;
    if (!spec) return null;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(masterKey, JSON.stringify(spec)); } catch (_) {}
    dispatchBrowserEvent('eq:panel-master-changed', spec);
    return spec;
  }

  function exportVaultJson() {
    return JSON.stringify({ version: '4.0', exportedAt: new Date().toISOString(), panelMaster: getGlobalPanelStrategy(), strategies: loadSavedDnaSpecs() }, null, 2);
  }

  function importVaultJson(rawText) {
    try {
      const parsed = typeof rawText === 'string' ? JSON.parse(rawText.trim()) : rawText;
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.strategies) ? parsed.strategies : []);
      let imported = 0;
      for (let i = arr.length - 1; i >= 0; i--) if (saveStrategyToVault(arr[i]).ok) imported++;
      if (parsed?.panelMaster?.baseRuleId) setGlobalPanelStrategy(parsed.panelMaster);
      return { ok: imported > 0, count: imported, list: loadSavedDnaSpecs() };
    } catch (_) { return { ok: false, count: 0, list: loadSavedDnaSpecs() }; }
  }

  function buildStrategyFromDnaSpec(spec, rulesMap, riskMap) {
    if (!spec) return null;
    const baseRule = rulesMap.get(spec.baseRuleId), rp = riskMap.get(spec.riskPid);
    if (!baseRule || !rp) return null;
    const gates = (spec.gateIds || []).map((gid) => GATE_MAP.get(gid)).filter(Boolean);
    const id = spec.id || `SAVED__${baseRule.id}__${gates.length ? gates.map((g) => g.id).join('_') : 'BASE'}__${rp.pid}`;
    return {
      id, ruleId: baseRule.id, riskPid: rp.pid, surfMode: rp.mode,
      isRefined: gates.length > 0, isSavedDna: Boolean(spec.isSavedDna),
      dnaSpec: {
        id, name: spec.name || `⭐ ${baseRule.name}`, baseRuleId: baseRule.id, gateIds: gates.map((g) => g.id),
        riskPid: rp.pid, originSymbol: spec.originSymbol || '', originTf: spec.originTf || '',
        winRate: spec.winRate ?? null, netReturnPct: spec.netReturnPct ?? null, oosNetPct: spec.oosNetPct ?? null, isSavedDna: Boolean(spec.isSavedDna)
      },
      name: spec.name || `⭐ ${baseRule.name}`, riskLabel: rp.label, stopLabel: rp.stopLabel, rrLabel: rp.rrLabel,
      isLongOnly: baseRule.isLongOnly, tags: [...baseRule.tags, ...gates.map((g) => g.label)],
      check: (f) => {
        const side = baseRule.check(f);
        if (!side) return null;
        for (let i = 0; i < gates.length; i++) if (!gates[i].test(f, side)) return null;
        return side;
      },
      calcLevels: (f, side, liveLiq, customCfg) => mapPostEntryWaveLevels(f, side, liveLiq, customCfg)
    };
  }

  /* =========================================================================
   * 7. SIMULADOR DIRECIONAL UNIFICADO (LONG & SHORT SIMÉTRICOS + ROE% 10X)
   * ========================================================================= */
  function simulateStrategy(strategy, features, customCfg = {}) {
    const cfg = { ...DEFAULT_CONFIG, ...customCfg };
    const surfMode = strategy.surfMode || 'MEGA_WAVE_RUNNER';
    const isLiqStep = surfMode === 'LIQ_WYCKOFF_STEP';
    const isMegaRunner = surfMode === 'MEGA_WAVE_RUNNER' || isLiqStep;
    const leverage = Math.max(1, Number(cfg.leverage) || 1);
    const beTriggerPct = Number(cfg.beTriggerPct ?? 0), beEnabled = beTriggerPct >= 0;
    const oosSplitIdx = Math.floor(features.length * cfg.oosSplitRatio);

    const signals = [], equityCurvePts = [];
    let wins = 0, losses = 0, scratches = 0, oosWins = 0, oosLosses = 0, oosNetPct = 0;
    let netReturnPct = 0, grossWinPct = 0, grossLossPct = 0, maxWavePct = 0;
    let equityCurve = 0, peakEquity = 0, maxDrawdownPct = 0, lastExitIdx = 15;

    for (let i = 16; i < features.length - 1; i++) {
      if (i < lastExitIdx + cfg.cooldownBars) continue;
      const f = features[i], side = strategy.check(f);
      if (!side) continue;

      const dir = side === 'LONG' ? 1 : -1;
      const { entry, stop, risk, liq1, liq2, target } = strategy.calcLevels(f, side, null, cfg);
      const beStopPrice = entry * (1 + dir * 0.0018);
      const moveRef = Math.min(risk, Math.max(f.atr * 1.15, entry * 0.012) * 2.2);

      let activeStop = stop, hitLiq1 = false, hitLiq2 = false, hitLiq3 = false;
      let peakFavPrice = dir === 1 ? f.high : f.low;
      let realizedPctWeighted = 0, remainingWeight = 1.0, outcome = 'OPEN', exitIdx = features.length - 1;
      const horizon = Math.min(features.length, i + (isMegaRunner ? Math.max(cfg.maxHoldBars, 200) : cfg.maxHoldBars));

      const pctMove = (price) => (((price - entry) * dir) / entry) * 100;
      const reached = (favP, lvl) => dir === 1 ? favP >= lvl : favP <= lvl;
      const improveStop = (cand, closeP) => {
        if (dir === 1 ? (cand > activeStop && cand < closeP) : (cand < activeStop && cand > closeP)) activeStop = cand;
      };

      for (let k = i + 1; k < horizon; k++) {
        const fut = features[k];
        const favP = dir === 1 ? fut.high : fut.low, advP = dir === 1 ? fut.low : fut.high;
        if ((favP - peakFavPrice) * dir > 0) peakFavPrice = favP;
        const favMoveR = ((favP - entry) * dir) / Math.max(1e-9, moveRef);

        // 1. Checagem prioritária de Stop / Break-Even / Trailing
        if (dir === 1 ? advP <= activeStop : advP >= activeStop) {
          realizedPctWeighted += remainingWeight * pctMove(activeStop);
          remainingWeight = 0; exitIdx = k;
          outcome = realizedPctWeighted > 0.28 ? 'WIN' : (hitLiq1 ? 'BE' : 'LOSS');
          break;
        }

        // 2. Liq 1 / Gatilho de 0 a 0 (Break-Even pós-custos)
        if (beEnabled && !hitLiq1 && reached(favP, liq1)) {
          hitLiq1 = true;
          const w1 = beTriggerPct > 0 ? 0.15 : (isLiqStep ? 0.15 : (isMegaRunner ? 0.20 : 0.25));
          realizedPctWeighted += w1 * pctMove(liq1);
          remainingWeight -= w1;
          if ((beStopPrice - activeStop) * dir > 0) activeStop = beStopPrice;
        }

        if (surfMode === 'LIQ_TARGETS' && hitLiq1 && reached(favP, liq2)) {
          realizedPctWeighted += remainingWeight * pctMove(liq2);
          remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
        }
        if (!isMegaRunner && reached(favP, target)) {
          realizedPctWeighted += remainingWeight * pctMove(target);
          remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
        }

        // 3. Condução em Escada / Super Surf pós-Liq 1 (Simétrica Long & Short!)
        if (hitLiq1) {
          if (!hitLiq2 && reached(favP, liq2)) {
            hitLiq2 = true;
            if (surfMode === 'CHANDELIER_CLIMAX' || isMegaRunner) {
              const w2 = isLiqStep ? 0.15 : (isMegaRunner ? 0.20 : 0.25);
              realizedPctWeighted += w2 * pctMove(liq2);
              remainingWeight -= w2;
            }
            const lockProf = entry + (liq1 - entry) * (isMegaRunner ? 0.95 : 0.90);
            if ((lockProf - activeStop) * dir > 0) activeStop = lockProf;
          }

          const newPivot = dir === 1 ? fut.newPivotLow : fut.newPivotHigh;
          const isClimax = dir === 1
            ? (fut.rsi >= 79 && (fut.close < fut.open || fut.upperWickPct >= 0.45))
            : (fut.rsi <= 21 && (fut.close > fut.open || fut.lowerWickPct >= 0.45));
          const isInstExh = dir === 1 ? fut.institutionalExhaustionTop : fut.institutionalExhaustionBot;

          if (isLiqStep) {
            const sweptDone = dir === 1 ? (fut.wyckoffReaccumSweepLps || fut.wyckoffSpringBull) : (fut.wyckoffRedistSweepLpsy || fut.wyckoffUtadBear);
            const sweepAnchor = dir === 1 ? fut.postSweepAnchorLow : fut.postSweepAnchorHigh;
            if (sweptDone && (sweepAnchor - entry) * dir > 0) improveStop(sweepAnchor - dir * fut.atr * 0.16, fut.close);
            if (hitLiq2 && newPivot && (newPivot - liq1) * dir > 0) improveStop(newPivot - dir * fut.atr * 0.28, fut.close);

            const isVacuum = dir === 1 ? fut.liquidityVacuumTop : fut.liquidityVacuumBottom;
            if (favMoveR >= 2.8 && (isVacuum || isInstExh)) {
              if (favMoveR >= 5.5 && (dir === 1 ? fut.close < fut.open : fut.close > fut.open)) {
                realizedPctWeighted += remainingWeight * pctMove(fut.close);
                remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
              }
              improveStop((dir === 1 ? fut.low : fut.high) - dir * fut.atr * 0.12, fut.close);
            }
          } else if (isMegaRunner) {
            if (!hitLiq3 && reached(favP, target)) {
              hitLiq3 = true;
              realizedPctWeighted += 0.20 * pctMove(target);
              remainingWeight -= 0.20;
              if ((liq2 - activeStop) * dir > 0) activeStop = liq2;
            }
            const extremeClimax = dir === 1
              ? (fut.rsi >= 83 && fut.close < fut.open && fut.upperWickPct >= 0.45)
              : (fut.rsi <= 17 && fut.close > fut.open && fut.lowerWickPct >= 0.45);
            if ((favMoveR >= 5.0 && isInstExh) || (favMoveR >= 7.5 && extremeClimax)) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (hitLiq2) {
              improveStop(peakFavPrice - dir * fut.atr * (hitLiq3 ? 2.65 : 3.05), fut.close);
              if (newPivot && (newPivot - liq1) * dir > 0) improveStop(newPivot - dir * fut.atr * 0.32, fut.close);
            }
          } else if (surfMode === 'CHANDELIER_CLIMAX') {
            if (favMoveR >= 4.2 && isClimax) {
              realizedPctWeighted += remainingWeight * pctMove(fut.close);
              remainingWeight = 0; exitIdx = k; outcome = 'WIN'; break;
            }
            if (hitLiq2) improveStop(peakFavPrice - dir * fut.atr * 2.25, fut.close);
            if (newPivot && (newPivot - entry) * dir > 0) improveStop(newPivot - dir * fut.atr * 0.18, fut.close);
          } else if (surfMode === 'HL_TRAIL' && newPivot && (newPivot - entry) * dir > 0) {
            improveStop(newPivot - dir * fut.atr * 0.18, fut.close);
          } else if (surfMode === 'EMA21_TRAIL' && favMoveR >= 2.0 && (dir === 1 ? fut.close < fut.ema21 : fut.close > fut.ema21)) {
            realizedPctWeighted += remainingWeight * pctMove(fut.close);
            remainingWeight = 0; exitIdx = k; outcome = realizedPctWeighted > 0.25 ? 'WIN' : 'BE'; break;
          }
        }
      }

      if (remainingWeight > 0) {
        const lastBar = features[Math.min(features.length - 1, horizon - 1)];
        realizedPctWeighted += remainingWeight * pctMove(lastBar.close);
        if (horizon < features.length) {
          exitIdx = horizon - 1;
          outcome = realizedPctWeighted > 0.28 ? 'WIN' : (realizedPctWeighted >= -0.15 ? 'BE' : 'LOSS');
        }
      }

      const rawPricePct = Number((realizedPctWeighted - cfg.totalCostPct).toFixed(2));
      const resultPct = Number(Math.max(-100, rawPricePct * leverage).toFixed(2));
      if (outcome !== 'OPEN') lastExitIdx = Math.max(i + 1, Math.min(exitIdx, i + 18));

      if (outcome === 'WIN') {
        wins++; grossWinPct += Math.max(0, resultPct);
        if (resultPct > maxWavePct) maxWavePct = resultPct;
        if (i >= oosSplitIdx) { oosWins++; oosNetPct += resultPct; }
      } else if (outcome === 'LOSS') {
        losses++; grossLossPct += Math.abs(Math.min(0, resultPct));
        if (i >= oosSplitIdx) { oosLosses++; oosNetPct += resultPct; }
      } else if (outcome === 'BE') {
        scratches++;
        if (i >= oosSplitIdx) oosNetPct += resultPct;
      }

      if (outcome !== 'OPEN') {
        netReturnPct += resultPct;
        equityCurve = Number((equityCurve + resultPct).toFixed(2));
        if (equityCurve > peakEquity) peakEquity = equityCurve;
        const dd = peakEquity - equityCurve;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;
        equityCurvePts.push({ time: features[exitIdx]?.time || f.time, equityPct: equityCurve });
      }

      const setupTag = (f.boxSweepReclaimUp || f.boxSweepRejectDown) ? `SWEEP➔🚀 ${f.tpsJumpRatio.toFixed(1)}x`
        : (f.rangeReleaseUp || f.rangeReleaseDown) ? `BOX➔🚀 ${f.tpsJumpRatio.toFixed(1)}x`
        : (f.tlFlipBull || f.tlFlipBear) ? `TL ${f.tpsJumpRatio.toFixed(1)}x`
        : f.coiledFuel ? `COIL ${f.tpsJumpRatio.toFixed(1)}x`
        : (f.tpsJumpRatio >= 2.0 || f.trdLvl >= 3) ? `IGN ${f.tpsJumpRatio.toFixed(1)}x` : 'IGN';

      signals.push({
        idx: i, time: f.time, exitTime: features[exitIdx]?.time || f.time,
        inOutSample: i >= oosSplitIdx ? 'OOS' : 'IS', side, setupTag,
        entry, stop, liq1, liq2, target, leverage, outcome, rawPricePct, resultPct, featureSnap: f
      });
    }

    const closedCount = wins + losses, totalExec = closedCount + scratches;
    const winRate = closedCount > 0 ? Math.round((wins / closedCount) * 100) : 0;
    const oosClosed = oosWins + oosLosses, oosWinRate = oosClosed > 0 ? Math.round((oosWins / oosClosed) * 100) : 0;
    const expectancyPct = totalExec > 0 ? Number((netReturnPct / totalExec).toFixed(2)) : 0;
    const profitFactor = grossLossPct > 0.05 ? Number((grossWinPct / grossLossPct).toFixed(2)) : (grossWinPct > 0 ? 9.9 : 0);
    const samplePenalty = totalExec < 3 ? -35 : (totalExec < 5 ? -12 : 0);
    const oosBonus = oosNetPct > 0 ? Math.min(20, oosNetPct * 1.25) : oosNetPct * 1.45;
    const assertScore = winRate * 0.95 + (oosClosed > 0 ? oosWinRate * 0.45 : winRate * 0.20) + (winRate >= 72 ? 14 : winRate >= 62 ? 7 : winRate < 50 ? -18 : 0);
    const rankScore = Number((netReturnPct * 1.15 + assertScore + expectancyPct * 6.5 + Math.min(6, profitFactor) * 11 + oosBonus - maxDrawdownPct * 1.35 + samplePenalty).toFixed(1));

    return {
      id: strategy.id, strategy, signals, equityCurve: equityCurvePts,
      stats: {
        wins, losses, scratches, totalExec, winRate, oosWins, oosLosses, oosWinRate,
        oosNetPct: Number(oosNetPct.toFixed(2)), expectancyPct, netReturnPct: Number(netReturnPct.toFixed(2)),
        maxWavePct: Number(maxWavePct.toFixed(2)), maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
        profitFactor, leverage, stopMode: cfg.stopMode, beTriggerPct, rankScore
      }
    };
  }

  /* =========================================================================
   * 8. OTIMIZADOR VARIADO POR MOEDA, REFINADOR DNA & LOTE DETERMINÍSTICO
   * ========================================================================= */
  function getCandidateStrategies(mode = 'IGNITION_LONG', symbol = 'BTCUSDT', savedDnaSpecs = null) {
    const catalog = getBaseRulesCatalog(symbol);
    const baseRules = mode === 'IGNITION_LONG' ? catalog.longRules : catalog.all;
    const riskProfiles = getRiskProfilesCatalog(), combos = [];

    for (const r of baseRules) {
      for (const rp of riskProfiles) {
        combos.push({
          id: `${r.id}__${rp.pid}`, ruleId: r.id, riskPid: rp.pid, surfMode: rp.mode,
          isRefined: false, name: r.name, riskLabel: rp.label, stopLabel: rp.stopLabel,
          rrLabel: rp.rrLabel, isLongOnly: r.isLongOnly, tags: r.tags, check: r.check,
          calcLevels: (f, side, liveLiq, customCfg) => mapPostEntryWaveLevels(f, side, liveLiq, customCfg)
        });
      }
    }

    const dnaList = Array.isArray(savedDnaSpecs) ? [...savedDnaSpecs] : loadSavedDnaSpecs();
    const panelMaster = getGlobalPanelStrategy();
    if (panelMaster && !dnaList.some((x) => x.id === panelMaster.id)) dnaList.unshift(panelMaster);

    if (dnaList.length) {
      const rulesMap = new Map(catalog.all.map((r) => [r.id, r]));
      const riskMap = new Map(riskProfiles.map((r) => [r.pid, r]));
      const seen = new Set(combos.map((c) => c.id));
      for (const spec of dnaList) {
        const built = buildStrategyFromDnaSpec({ ...spec, isSavedDna: true }, rulesMap, riskMap);
        if (built && !seen.has(built.id) && (mode !== 'IGNITION_LONG' || built.isLongOnly || (panelMaster && built.id === panelMaster.id))) {
          seen.add(built.id); combos.push(built);
        }
      }
    }
    return combos;
  }

  function evaluateLiveStatus(stratResult, features, ctx = {}) {
    const f = features[features.length - 1];
    if (!f || !stratResult) return null;

    const symbol = normSym(ctx.symbol || f.symbol);
    const feedMeta = features.dataFeedMeta || resolveCoinExternalFeeds(symbol, ctx), mtf = feedMeta.mtf || {};
    const p1 = Math.min(25, f.p1L + ((mtf.oiTrend4h ?? 0) > 0 ? 3 : 0));
    const p2 = Math.min(25, f.p2L + ((mtf.lsrTrend5m ?? 0) < 0 ? 3 : 0));
    const p3 = Math.min(25, f.p3L + ((mtf.tps1m ?? 0) > 15 || f.tlFlipBull ? 3 : 0));
    const p4 = Math.min(25, f.p4L + (mtf.mtfBullAligned ? 4 : ((mtf.expBtc1h ?? 0) > 0 ? 2 : 0)));
    const scoreLong = Math.min(100, p1 + p2 + p3 + p4);

    const directSide = stratResult.strategy.check(f);
    const preferredSide = directSide || ((ctx.mode || 'IGNITION_LONG') === 'IGNITION_LONG' ? 'LONG' : (scoreLong >= f.ignitionScoreShort ? 'LONG' : 'SHORT'));
    const mapped = stratResult.strategy.calcLevels(f, preferredSide, { walls: ctx.walls || [], eqhEql: ctx.eqhEql || null }, ctx.config);

    const planObj = {
      ...mapped, side: preferredSide, decisionBoxHigh: f.decisionBoxHigh, decisionBoxLow: f.decisionBoxLow,
      coilBars: f.coilDurationBars,
      stopLabel: mapped.stopMode && mapped.stopMode !== 'STRUCTURAL' ? mapped.stopTag : stratResult.strategy.stopLabel,
      rrLabel: `${mapped.maxLabel} (${(Math.abs(mapped.target - mapped.entry) / Math.max(1e-9, mapped.risk)).toFixed(1)}R)`
    };

    let decisionPhase = 'SEM_COMPRESSAO', decisionLabel = 'Sem Região de Decisão';
    if (f.rangeReleaseUp && directSide === 'LONG') { decisionPhase = 'RELEASE_LONG'; decisionLabel = `💥 SAINDO DA DECISÃO ▲ (R${Math.max(3, f.preMaxRangeLvl)} • ${f.coilDurationBars}v)`; }
    else if (f.rangeReleaseDown && directSide === 'SHORT') { decisionPhase = 'RELEASE_SHORT'; decisionLabel = `🩸 PERDENDO DECISÃO ▼ (R${Math.max(3, f.preMaxRangeLvl)} • ${f.coilDurationBars}v)`; }
    else if (f.inDecisionZone) { decisionPhase = 'IN_DECISION_BOX'; decisionLabel = `📦 EM REGIÃO DE DECISÃO (R${Math.max(3, f.rangeLvl || f.preMaxRangeLvl)} • ${f.coilDurationBars}v)`; }
    else if (f.coiledFuel) { decisionPhase = 'TESTING_BORDER'; decisionLabel = `🎯 Testando Borda R${Math.max(3, f.preMaxRangeLvl)} (${f.coilDurationBars}v)`; }

    const reasons = [];
    if (feedMeta.hasEassets || feedMeta.hasTimeline) {
      const src = [];
      if (feedMeta.hasEassets) src.push(mtf.fromCloud ? '☁️ Nuvem Live 15s' : `eAssets (${feedMeta.eassetsBars || 1}v)`);
      if (feedMeta.hasTimeline) src.push(`Timeline (${feedMeta.timelineMinutes || 0}m)`);
      const accel = Number.isFinite(mtf.easTpsAccelRatio) ? ` · TPS 1m: ${mtf.tps1m}/s (${mtf.easTpsAccelRatio}x vs 30m)` : '';
      reasons.push(`📡 Dados ${symbol}: ${src.join(' + ')}${accel}`);
    }
    if (decisionPhase === 'RELEASE_LONG' || decisionPhase === 'RELEASE_SHORT') reasons.push(`📦➔🚀 Rompeu Região de Decisão ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)})`);
    else if (decisionPhase === 'IN_DECISION_BOX') reasons.push(`📦 Acumulando na Caixa ($${fmtPrice(f.decisionBoxLow)}–$${fmtPrice(f.decisionBoxHigh)}) — Aguardar Saída!`);
    if (f.boxSweepReclaimUp) reasons.push('🧲 Agulhada de Limpeza + Reclaim na Base da Caixa!');
    if (f.wyckoffReaccumSweepLps) reasons.push('🔄 Reload LPS: Voltou p/ limpar liquidez curta + Nova Liquidez Acima!');
    if (f.liquidityVacuumTop) reasons.push('🕳️ VÁCUO DE LIQUIDEZ ACIMA (UTAD): Suba o Stop — risco de retorno p/ limpar embaixo!');
    if (f.flowPersistenceBull) reasons.push('🔥 Persistência Compradora (CVD 3v)');
    if (f.tlFlipBull) reasons.push('⚡ Virada 1m Confirmada no Timeline');
    if (mtf.mtfBullAligned) reasons.push('🌐 eAssets Multi-TF Alinhado (5m➔4h)');
    if (f.coiledFuel) reasons.push(`🔥 Range R${Math.max(3, f.preMaxRangeLvl)} (${f.coilDurationBars}v acumuladas)`);
    if (f.oiGreenBull || (mtf.oiTrend4h ?? 0) > 0) reasons.push('🟢 OI Entrando / Trend Verde');
    if (f.lsrGreenBull || (mtf.lsrTrend5m ?? 0) < 0) reasons.push('🟢 LSR Caindo / Trend Verde');
    if (f.cvdBullConfirmed) reasons.push(`💥 CVD Comprador (+${f.cvdImb4Pct.toFixed(1)}%)`);
    if (f.hftIgnited) reasons.push(`⚡ TPS ${f.tpsJumpRatio.toFixed(1)}x (Lvl ${f.trdLvl})`);
    if (f.heldHigherLowVsBtc) reasons.push('🛡️ Fundo Ascendente vs BTC');
    else if (f.exp > 0 && (symbol === 'BTCUSDT' || f.expBtc > 0)) reasons.push('💪 Forte vs BTC & USD');
    if (f.negativeFundingSqueeze) reasons.push('🧲 Funding Negativo (Squeeze)');
    if (!f.fundingSafeBull) reasons.push('⛔ Veto: Funding Comprado Extremo');
    if (!f.noBullRejectWick) reasons.push('⚠️ Pavio Superior de Absorção');

    return {
      isRefined: Boolean(stratResult.strategy.isRefined), strategyName: stratResult.strategy.name, scoreLong,
      decisionZone: {
        phase: decisionPhase, label: decisionLabel, inBox: Boolean(f.inDecisionZone),
        releaseUp: Boolean(f.rangeReleaseUp), releaseDown: Boolean(f.rangeReleaseDown),
        coilBars: f.coilDurationBars, maxRangeLvl: Math.max(f.rangeLvl || 0, f.preMaxRangeLvl || 0),
        boxHigh: f.decisionBoxHigh, boxLow: f.decisionBoxLow, widthPct: Number((f.decisionBoxWidthPct || 0).toFixed(2))
      },
      isAPlus: Boolean(directSide && scoreLong >= 74 && (f.rangeReleaseUp || f.tlFlipBull || mtf.mtfBullAligned) && f.cvdBullConfirmed),
      dataFeed: { hasEassets: Boolean(feedMeta.hasEassets), eassetsBars: feedMeta.eassetsBars || 0, hasTimeline: Boolean(feedMeta.hasTimeline), timelineMinutes: feedMeta.timelineMinutes || 0 },
      pillars: { p1, p2, p3, p4 },
      recommendedStepStop: f.liquidityVacuumTop ? (f.low - f.atr * 0.12) : ((f.postSweepAnchorLow || f.low4 || f.low) - f.atr * 0.16),
      liquidityVacuumTop: Boolean(f.liquidityVacuumTop), wyckoffReloadLps: Boolean(f.wyckoffReaccumSweepLps),
      directTrigger: Boolean(directSide), livePlan: directSide ? planObj : null, tacticalPlan: !directSide ? planObj : null, reasons
    };
  }

  function refineStrategyDna(currentRes, features, symbol = 'BTCUSDT', customCfg = {}) {
    if (!currentRes || !features || features.length < 35) return { ok: false, reason: 'Dados insuficientes para refinar.' };
    const winsList = currentRes.signals.filter((s) => s.outcome === 'WIN');
    const lossList = currentRes.signals.filter((s) => s.outcome === 'LOSS');
    if (!lossList.length) return { ok: false, reason: 'Estratégia já está com 0 stops nesta janela!' };

    const topGates = ATOMIC_GATES.map((g) => {
      const winKeep = winsList.length ? winsList.filter((s) => g.test(s.featureSnap, s.side)).length / winsList.length : 0;
      const lossCut = lossList.filter((s) => !g.test(s.featureSnap, s.side)).length / lossList.length;
      return { id: g.id, edge: lossCut * 1.25 - (1 - winKeep), winKeep, lossCut };
    }).filter((x) => x.winKeep >= 0.45 && x.lossCut >= 0.20).sort((a, b) => b.edge - a.edge).slice(0, 4).map((x) => x.id);

    const catalog = getBaseRulesCatalog(symbol), rulesMap = new Map(catalog.all.map((r) => [r.id, r]));
    const riskList = getRiskProfilesCatalog(), riskMap = new Map(riskList.map((r) => [r.pid, r]));
    const combos = [];
    for (let i = 0; i < topGates.length; i++) {
      combos.push([topGates[i]]);
      for (let j = i + 1; j < topGates.length; j++) combos.push([topGates[i], topGates[j]]);
    }

    let bestRefined = null;
    for (const gateIds of combos) {
      for (const rp of riskList) {
        const strat = buildStrategyFromDnaSpec({
          id: `REF_${currentRes.strategy.ruleId}_${gateIds.join('_')}_${rp.pid}`,
          name: `🧬 Refinada (${gateIds.length} Filtros + ${rp.stopLabel})`,
          baseRuleId: currentRes.strategy.ruleId, gateIds, riskPid: rp.pid
        }, rulesMap, riskMap);
        if (!strat) continue;
        const sim = simulateStrategy(strat, features, customCfg);
        if (sim.stats.totalExec >= 2 && (!bestRefined || sim.stats.rankScore > bestRefined.stats.rankScore)) bestRefined = sim;
      }
    }
    if (!bestRefined) return { ok: false, reason: 'Nenhum filtro adicional superou o retorno atual.' };

    return {
      ok: true, refined: bestRefined,
      report: {
        beforeWins: currentRes.stats.wins, beforeLosses: currentRes.stats.losses,
        beforeWinRate: currentRes.stats.winRate, beforeNet: currentRes.stats.netReturnPct,
        afterWins: bestRefined.stats.wins, afterLosses: bestRefined.stats.losses,
        afterWinRate: bestRefined.stats.winRate, afterNet: bestRefined.stats.netReturnPct,
        addedTags: (bestRefined.strategy.dnaSpec?.gateIds || []).map((id) => GATE_MAP.get(id)?.label).filter(Boolean)
      }
    };
  }

  function runFullOptimization(ctx = {}) {
    const features = Array.isArray(ctx.features) && ctx.features.length ? ctx.features : buildFeatureMatrix(ctx);
    if (features.length < 35) return { ok: false, reason: 'Velas insuficientes (mínimo 35).', strategies: [], features: [] };

    const mode = ctx.mode || 'IGNITION_LONG', symbol = normSym(ctx.symbol || features[0].symbol);
    const evaluated = getCandidateStrategies(mode, symbol, ctx.savedDnaSpecs)
      .map((st) => simulateStrategy(st, features, ctx.config))
      .sort((a, b) => b.stats.rankScore - a.stats.rankScore);

    let best = evaluated[0];
    if (ctx.autoRefinePerCoin !== false && !ctx.forceStrategyId && !ctx.forcePanelMaster && best && best.stats.losses >= 2) {
      const quickRef = refineStrategyDna(best, features, symbol, ctx.config);
      if (quickRef?.ok && quickRef.refined && quickRef.refined.stats.totalExec >= 3 &&
          quickRef.refined.stats.winRate > best.stats.winRate &&
          quickRef.refined.stats.oosNetPct >= best.stats.oosNetPct &&
          quickRef.refined.stats.rankScore > best.stats.rankScore) {
        evaluated.unshift(quickRef.refined);
        best = quickRef.refined;
      }
    }

    const panelMaster = getGlobalPanelStrategy();
    let panelMasterActive = false;
    if (ctx.forceStrategyId) {
      const forced = evaluated.find((e) => e.id === ctx.forceStrategyId || e.strategy?.dnaSpec?.id === ctx.forceStrategyId);
      if (forced) best = forced;
    } else if ((ctx.forcePanelMaster === true || ctx.usePanelMaster === true) && panelMaster) {
      const match = evaluated.find((e) =>
        e.id === panelMaster.id || e.strategy?.dnaSpec?.id === panelMaster.id ||
        (e.strategy?.ruleId === panelMaster.baseRuleId && e.strategy?.riskPid === panelMaster.riskPid && (!panelMaster.gateIds || !panelMaster.gateIds.length)));
      if (match) { best = match; panelMasterActive = true; }
    }

    const liveStatus = evaluateLiveStatus(best, features, ctx);
    if (liveStatus && panelMasterActive) { liveStatus.panelMasterActive = true; liveStatus.panelMasterName = panelMaster.name; }
    return { ok: true, symbol, tf: ctx.tf || '15m', features, strategies: evaluated, best, panelMasterActive, panelMaster, liveStatus };
  }

  function calculateDeterministicOrder(plan, symbol, tf = '15m', capital = DEFAULT_CONFIG.defaultCapital) {
    if (!plan || !plan.entry || !plan.stop) return null;
    const costFrac = DEFAULT_CONFIG.totalCostPct / 100;
    const unitRisk = Math.abs(plan.entry - plan.stop) + plan.entry * costFrac;
    const levCap = Math.max(DEFAULT_CONFIG.maxLeverageCap, Number(plan.leverage) || 1);
    const qty = Math.min((capital * DEFAULT_CONFIG.riskPerTradeFrac) / Math.max(1e-9, unitRisk), (capital * levCap) / plan.entry);
    const qtyFmt = plan.entry >= 100 ? qty.toFixed(3) : plan.entry >= 1 ? qty.toFixed(2) : qty.toFixed(0);

    const payload = {
      symbol: normSym(symbol), tf, side: plan.side,
      entry: Number(fmtPrice(plan.entry)), stop: Number(fmtPrice(plan.stop)),
      liq1: Number(fmtPrice(plan.liq1)), liq2: Number(fmtPrice(plan.liq2)), target: Number(fmtPrice(plan.target)),
      leverage: Number(plan.leverage) || 1, stopMode: plan.stopMode || 'STRUCTURAL', beTriggerPct: Number(plan.beTriggerPct ?? 0),
      qty: Number(qtyFmt), ts: Date.now()
    };
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(DEFAULT_CONFIG.pendingOrderKey, JSON.stringify(payload)); } catch (_) {}

    const text = [
      `🚀 PLANO IGNIÇÃO & SURF — ${payload.symbol} (${String(tf).toUpperCase()} • ${payload.leverage}x)`,
      `Direção: ${plan.side} | Stop: ${plan.stopLabel || payload.stopMode} | Lote (0.5% risco): ${qtyFmt}`,
      `Entrada Início da Onda: $${fmtPrice(plan.entry)}`,
      `Stop: $${fmtPrice(plan.stop)}`,
      `Liq 1 / 0 a 0 (BE): $${fmtPrice(plan.liq1)} (${plan.liq1Label})`,
      `Liq 2 (Pool/Parede): $${fmtPrice(plan.liq2)} (${plan.liq2Label})`,
      `Surf Máximo: $${fmtPrice(plan.target)} (${plan.maxLabel})`
    ].join('\n');
    return { payload, text, qtyFmt };
  }

  function exportSignalsCsv(symbol, tf, stratResult) {
    if (!stratResult || !Array.isArray(stratResult.signals)) return '';
    const header = 'Ativo,TF,Amostra,Data_Entrada,Lado,Setup,Entrada,Stop,Liq1_BE,Liq2,Alvo_Surf,Resultado,Retorno_Liq_Pct';
    const rows = stratResult.signals.map((s) => [
      normSym(symbol), tf, s.inOutSample || 'IS', new Date(s.time * 1000).toISOString(), s.side, s.setupTag,
      fmtPrice(s.entry), fmtPrice(s.stop), fmtPrice(s.liq1), fmtPrice(s.liq2), fmtPrice(s.target), s.outcome, s.resultPct
    ].join(','));
    return [header, ...rows].join('\n');
  }

  // Auto-carregamento seguro dos módulos complementares (Nuvem 15s + Obsidian HUD + ML Real + Supabase)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const ensureModules = () => {
      try {
        setTimeout(() => {
          const loadOnce = (globalName, src) => {
            if (window[globalName] || document.querySelector(`script[data-eq-boot="${globalName}"]`)) return;
            const sc = document.createElement('script');
            sc.src = src; sc.async = true; sc.setAttribute('data-eq-boot', globalName);
            (document.head || document.documentElement).appendChild(sc);
          };
          loadOnce('EncryptosCloudSync', './js/cloud-sync.js?v=2.7.4');
          loadOnce('EncryptosRealML', './js/ml-brain-bridge.js?v=2.1.1');
          loadOnce('EncryptosSupabaseTrainer', './js/supabase-wyckoff-trainer.js?v=1.0.1');
        }, 300);
      } catch (_) {}
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureModules);
    else ensureModules();
  }

  return {
    VERSION: '4.0.1',
    DEFAULT_CONFIG,
    ATOMIC_GATES,
    parseTimelineRawText,
    resolveCoinExternalFeeds,
    buildFeatureMatrix,
    getBaseRulesCatalog,
    getRiskProfilesCatalog,
    mapPostEntryWaveLevels,
    simulateStrategy,
    getCandidateStrategies,
    runFullOptimization,
    evaluateLiveStatus,
    refineStrategyDna,
    extractStrategySpec,
    loadSavedDnaSpecs,
    saveDnaSpecToStorage,
    saveStrategyToVault,
    deleteStrategyFromVault,
    getGlobalPanelStrategy,
    setGlobalPanelStrategy,
    clearGlobalPanelStrategy,
    exportVaultJson,
    importVaultJson,
    calculateDeterministicOrder,
    exportSignalsCsv
  };
});
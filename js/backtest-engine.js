/**
 * MOTOR ISOLADO DE BACKTEST — js/backtest-engine.js (v3.8.1 Cloud-Fed + Ciclo Wyckoff-Liquidez 50%)
 * Zero dependências externas | Zero Build Step | Compatível com Safari iOS, GitHub Pages e Node.js
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosBacktestEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  /* =========================================================================
   * 1. CONFIGURAÇÕES PADRÃO DO MOTOR DE BACKTEST & CUSTOS REAIS
   * ========================================================================= */
  const DEFAULT_CONFIG = Object.freeze({
    roundtripFeePct: 0.10,      // 0,10% (Taker entrada + saída Binance USD-M)
    slippagePct: 0.05,          // 0,05% buffer de slippage
    totalCostPct: 0.15,         // 0,15% descontado de toda operação simulada
    oosSplitRatio: 0.70,        // 70% Treino (IS) / 30% Teste Cego (OOS)
    maxHoldBars: 160,           // Horizonte ampliado para ondas longas
    cooldownBars: 2,            // Velas mínimas de espera após encerrar trade
    maxCrowdedFunding: 0.00045, // Veto Long se Funding >= +0,045%
    defaultCapital: 10000,      // Banca base para dimensionamento determinístico
    riskPerTradeFrac: 0.005,    // 0,5% de risco máximo por operação
    maxLeverageCap: 3.0,        // Teto nocional máximo (3x a banca)
    dnaStorageKey: 'eq_tv_saved_dna_v1',
    panelMasterKey: 'eq_active_panel_strategy_v1',
    pendingOrderKey: 'eq5_pending_4d_order'
  });

  /* =========================================================================
   * 2. FUNÇÕES AUXILIARES & INDICADORES BASE
   * ========================================================================= */
  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function fmtPrice(p) {
    if (!Number.isFinite(p) || p <= 0) return '--';
    if (p >= 10000) return p.toFixed(1);
    if (p >= 100) return p.toFixed(2);
    if (p >= 1) return p.toFixed(3);
    if (p >= 0.01) return p.toFixed(5);
    return p.toFixed(6);
  }

  function fmtUsd(v) {
    if (!Number.isFinite(v)) return '--';
    const abs = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}K`;
    return `${sign}$${abs.toFixed(0)}`;
  }

  function calcEmaValues(values, period) {
    if (!Array.isArray(values) || !values.length) return [];
    const k = 2 / (period + 1);
    const out = new Array(values.length);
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
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 1; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      if (i <= period) {
        avgGain = (avgGain * (i - 1) + gain) / i;
        avgLoss = (avgLoss * (i - 1) + loss) / i;
      } else {
        avgGain = (avgGain * (period - 1) + gain) / period;
        avgLoss = (avgLoss * (period - 1) + loss) / period;
      }
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      out[i] = Number((100 - 100 / (1 + rs)).toFixed(2));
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
      out[i] = i < period
        ? ((out[i - 1] * (i - 1) + tr) / i)
        : ((out[i - 1] * (period - 1) + tr) / period);
    }
    return out;
  }

  function readEassetsScalar(symObj, baseKey, tf) {
    if (!symObj || typeof symObj !== 'object') return null;
    if (baseKey.includes(':') && symObj[baseKey] !== undefined && symObj[baseKey] !== null) {
      const raw = symObj[baseKey];
      const last = Array.isArray(raw) ? raw[raw.length - 1] : raw;
      const n = Number(last);
      return Number.isFinite(n) ? n : null;
    }
    const tfMap = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1D': '1D' };
    const mapped = tf ? (tfMap[tf] || tf) : null;
    const candidates = mapped
      ? [`${baseKey}:${mapped}`, `${baseKey}:${tf}`, `${baseKey}:5m`, `${baseKey}:1m`, `${baseKey}:4h`, baseKey]
      : [baseKey, `${baseKey}:5m`, `${baseKey}:1m`, `${baseKey}:4h`];
    for (const ck of candidates) {
      if (symObj[ck] !== undefined && symObj[ck] !== null) {
        const raw = symObj[ck];
        const last = Array.isArray(raw) ? raw[raw.length - 1] : raw;
        const n = Number(last);
        if (Number.isFinite(n)) return n;
      }
    }
    return null;
  }

  function readEassetsSeries(symObj, baseKey, tf) {
    if (!symObj || typeof symObj !== 'object') return [];
    const tfMap = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D', '1D': '1D' };
    const mapped = tf ? (tfMap[tf] || tf) : null;
    const candidates = baseKey.includes(':')
      ? [baseKey]
      : (mapped ? [`${baseKey}:${mapped}`, `${baseKey}:${tf}`, baseKey] : [baseKey]);

    for (const ck of candidates) {
      const raw = symObj[ck];
      if (Array.isArray(raw) && raw.length > 0) {
        const out = [];
        for (let i = 0; i < raw.length; i++) {
          const item = raw[i];
          const v = Array.isArray(item) ? parseFloat(item[item.length - 1]) : parseFloat(item);
          out.push(Number.isFinite(v) ? v : null);
        }
        if (out.some((x) => x !== null)) return out;
      }
    }
    return [];
  }

  function parseTimelineRawText(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    const lines = rawText.split(/\r?\n/);
    const rows = [];
    const dtRe = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;
    const parseShort = (tk) => {
      if (!tk) return NaN;
      const m = String(tk).trim().replace(/,/g, '').replace(/%/g, '').match(/^([+−-]?\d+(?:\.\d+)?)([kKmMbB])?$/);
      if (!m) return NaN;
      const n = parseFloat(m[1].replace('−', '-'));
      const u = (m[2] || '').toLowerCase();
      return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
    };

    for (const ln of lines) {
      const m = ln.match(dtRe);
      if (!m) continue;
      const dtStr = m[1];
      const tsSec = Math.floor(new Date(dtStr.replace(/\//g, '-').replace(/\s+/, 'T')).getTime() / 1000);
      if (!Number.isFinite(tsSec) || tsSec <= 0) continue;
      const after = ln.slice(ln.indexOf(dtStr) + dtStr.length);
      const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
      const chgPct = chgM ? parseFloat(chgM[1].replace('−', '-')) : 0;
      const emaDir = /[⌃^▲↑]/.test(after) ? 1 : /[⌄∨▼↓]/.test(after) ? -1 : 0;
      const tks = after.replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ').replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ').trim().split(/\s+/);
      const nums = tks.map((t) => ({ raw: t, val: parseShort(t) })).filter((x) => Number.isFinite(x.val));
      if (nums.length < 6 || nums[0].val <= 0) continue;
      const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
      const off = hasLvl ? 1 : 0;
      rows.push({
        time: tsSec,
        price: nums[0].val,
        chgPct,
        emaDir,
        trades: nums[1]?.val ?? 0,
        trdLvl: hasLvl ? nums[2].val : 0,
        trdMin: nums[2 + off]?.val ?? 0,
        tps: nums[3 + off]?.val ?? 0,
        rsi: nums[4 + off]?.val ?? 50,
        exp: nums[5 + off]?.val ?? 0,
        expBtc: nums[6 + off]?.val ?? 0,
        rangeLvl: 0
      });
    }
    return rows.sort((a, b) => a.time - b.time);
  }

  function resolveCoinExternalFeeds(symbol, ctx = {}) {
    const cleanSym = normSym(symbol);
    let coinEas = null;
    let fromCloudEas = false;

    const rawEas = ctx.eassetsSnapshot || ctx.eassetsMap || null;
    if (rawEas && typeof rawEas === 'object') {
      const root = (rawEas.data && typeof rawEas.data === 'object' && !Array.isArray(rawEas.data)) ? rawEas.data : rawEas;
      if (root[cleanSym] && typeof root[cleanSym] === 'object') {
        coinEas = root[cleanSym];
      } else if (Object.keys(rawEas).some((k) => /^(price|oi|lsr|rsi|exp|trades_second|ema_trend|range_level)/i.test(k))) {
        coinEas = rawEas;
      }
    }

    if (!coinEas && typeof globalThis !== 'undefined') {
      const liveCloudCoin =
        globalThis.EncryptosCloudSync?.getCoinSnapshot?.(cleanSym) ||
        globalThis.__ENCRYPTOS_CLOUD_LATEST__?.coins?.[cleanSym] ||
        null;
      if (liveCloudCoin && typeof liveCloudCoin === 'object') {
        coinEas = liveCloudCoin;
        fromCloudEas = true;
      }
    }

    if (!coinEas && typeof localStorage !== 'undefined') {
      try {
        const latestBatch = JSON.parse(localStorage.getItem('eq_cloud_standardized_latest_v1') || 'null');
        if (latestBatch?.coins?.[cleanSym]) {
          coinEas = latestBatch.coins[cleanSym];
          fromCloudEas = true;
        }
      } catch (_) {}
    }

    let rawTlRows = [];
    let fromCloudTl = false;
    if (Array.isArray(ctx.timelineRows) && ctx.timelineRows.length) {
      rawTlRows = ctx.timelineRows;
    } else if (ctx.timelinePack && normSym(ctx.timelinePack.symbol || cleanSym) === cleanSym && Array.isArray(ctx.timelinePack.rows)) {
      rawTlRows = ctx.timelinePack.rows;
    } else if (typeof ctx.timelineText === 'string' && ctx.timelineText.trim().length > 20) {
      rawTlRows = parseTimelineRawText(ctx.timelineText);
    } else if (typeof globalThis !== 'undefined' && typeof globalThis.EncryptosCloudSync?.getCoinTimeline === 'function') {
      const cloudTl = globalThis.EncryptosCloudSync.getCoinTimeline(cleanSym);
      if (Array.isArray(cloudTl) && cloudTl.length) {
        rawTlRows = cloudTl;
        fromCloudTl = true;
      }
    }

    const dedupTl = new Map();
    for (const r of rawTlRows) {
      if (!r || !Number.isFinite(Number(r.time))) continue;
      const tSec = Number(r.time) > 1e11 ? Math.floor(Number(r.time) / 1000) : Math.floor(Number(r.time));
      dedupTl.set(tSec, {
        time: tSec,
        price: Number(r.price) || 0,
        chgPct: Number(r.chgPct ?? 0),
        emaDir: Number(r.emaDir ?? 0),
        trades: Number(r.trades ?? 0),
        trdLvl: Number(r.trdLvl ?? 0),
        trdMin: Number(r.trdMin ?? 0),
        tps: Number(r.tps ?? r.trades_second ?? 0),
        rsi: Number.isFinite(Number(r.rsi)) ? Number(r.rsi) : null,
        exp: Number.isFinite(Number(r.exp)) ? Number(r.exp) : null,
        expBtc: Number.isFinite(Number(r.expBtc ?? r.exp_btc)) ? Number(r.expBtc ?? r.exp_btc) : null,
        rangeLvl: Number(r.rangeLvl ?? r.range_level ?? 0)
      });
    }
    const timelineRows = Array.from(dedupTl.values()).sort((a, b) => a.time - b.time);

    const isBtc = cleanSym === 'BTCUSDT';
    const cloudHistory = Array.isArray(coinEas?.__cloudHistory) ? coinEas.__cloudHistory : [];
    const tps1mVal = readEassetsScalar(coinEas, 'trades_second', '1m');
    const tps5mVal = readEassetsScalar(coinEas, 'trades_second', '5m');
    const tps30mVal = readEassetsScalar(coinEas, 'trades_second', '30m');

    let easTpsAccelRatio = null;
    if (tps1mVal !== null && (tps30mVal !== null || tps5mVal !== null)) {
      const baseRef = Math.max(0.25, (tps30mVal !== null && tps30mVal > 0) ? tps30mVal : (tps5mVal || tps1mVal));
      easTpsAccelRatio = Number((tps1mVal / baseRef).toFixed(2));
    }

    const mtf = {
      hasEassets: Boolean(coinEas),
      fromCloud: Boolean(fromCloudEas || fromCloudTl),
      cloudTicks: cloudHistory.length,
      hasTimeline: timelineRows.length > 0,
      timelineCount: timelineRows.length,
      exp1m: readEassetsScalar(coinEas, 'exp', '1m'),
      exp5m: readEassetsScalar(coinEas, 'exp', '5m'),
      exp15m: readEassetsScalar(coinEas, 'exp', '15m'),
      exp1h: readEassetsScalar(coinEas, 'exp', '1h'),
      exp4h: readEassetsScalar(coinEas, 'exp', '4h'),
      expBtc1m: readEassetsScalar(coinEas, 'exp_btc', '1m'),
      expBtc5m: readEassetsScalar(coinEas, 'exp_btc', '5m'),
      expBtc15m: readEassetsScalar(coinEas, 'exp_btc', '15m'),
      expBtc1h: readEassetsScalar(coinEas, 'exp_btc', '1h'),
      expBtc4h: readEassetsScalar(coinEas, 'exp_btc', '4h'),
      ema1h: readEassetsScalar(coinEas, 'ema_trend', '1h'),
      ema4h: readEassetsScalar(coinEas, 'ema_trend', '4h'),
      oiTrend5m: readEassetsScalar(coinEas, 'oi_trend', '5m'),
      oiTrend4h: readEassetsScalar(coinEas, 'oi_trend', '4h'),
      lsr5m: readEassetsScalar(coinEas, 'lsr', '5m'),
      lsrTrend5m: readEassetsScalar(coinEas, 'lsr_trend', '5m'),
      lsrTrend4h: readEassetsScalar(coinEas, 'lsr_trend', '4h'),
      tps1m: tps1mVal,
      tps5m: tps5mVal,
      tps30m: tps30mVal,
      easTpsAccelRatio,
      trdLvl1m: readEassetsScalar(coinEas, 'trades_level', '1m'),
      range15m: readEassetsScalar(coinEas, 'range_level', '15m'),
      range1h: readEassetsScalar(coinEas, 'range_level', '1h'),
      range4h: readEassetsScalar(coinEas, 'range_level', '4h'),
      mtfBullAligned: false,
      mtfBearAligned: false
    };

    if (coinEas) {
      const rsBull = isBtc
        ? ((mtf.exp1h ?? mtf.exp15m ?? 0) > 0 && (mtf.exp4h ?? 0) >= -1)
        : ((mtf.expBtc5m ?? 0) > 0 && (mtf.expBtc15m ?? 0) >= 0 && ((mtf.expBtc1h ?? 0) > 0 || (mtf.expBtc4h ?? 0) > 0));
      const derivBull = ((mtf.oiTrend5m ?? 0) > 0 || (mtf.oiTrend4h ?? 0) > 1.5) && ((mtf.lsrTrend5m ?? 0) <= 0 || (mtf.lsrTrend4h ?? 0) < -2);
      mtf.mtfBullAligned = Boolean(rsBull && derivBull);

      const rsBear = isBtc
        ? ((mtf.exp1h ?? mtf.exp15m ?? 0) < 0 && (mtf.exp4h ?? 0) <= 1)
        : ((mtf.expBtc5m ?? 0) < 0 && (mtf.expBtc15m ?? 0) <= 0 && ((mtf.expBtc1h ?? 0) < 0 || (mtf.expBtc4h ?? 0) < 0));
      const derivBear = ((mtf.lsr5m ?? 0) >= 1.85 || (mtf.lsrTrend5m ?? 0) > 0 || (mtf.oiTrend5m ?? 0) < -0.5);
      mtf.mtfBearAligned = Boolean(rsBear && derivBear);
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

    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    let maxTps = 0, sumTps = 0, maxTrdLvl = 0, maxRangeLvl = 0;
    let hadQuietMinute = false, hadBullMinuteBefore = false;

    for (let k = 0; k < bucket.length; k++) {
      const r = bucket[k];
      if (r.tps > maxTps) maxTps = r.tps;
      sumTps += r.tps;
      if (r.trdLvl > maxTrdLvl) maxTrdLvl = r.trdLvl;
      if (r.rangeLvl > maxRangeLvl) maxRangeLvl = r.rangeLvl;
      if ((r.exp !== null && r.exp <= 1.2) || (!isBtc && r.expBtc !== null && r.expBtc <= 1.2) || r.emaDir <= 0) hadQuietMinute = true;
      if ((r.exp !== null && r.exp >= -1.2) || (!isBtc && r.expBtc !== null && r.expBtc >= -1.2) || r.emaDir >= 0) hadBullMinuteBefore = true;
    }

    const avgTps = sumTps / bucket.length;
    const effectiveTps = Number((maxTps * 0.65 + avgTps * 0.35).toFixed(2));
    const endExp = last.exp, endExpBtc = last.expBtc, endRsi = last.rsi;

    const tlFlipBull = Boolean(
      hadQuietMinute && endExp !== null && endExp > 0 &&
      (isBtc || (endExpBtc !== null && endExpBtc > 0)) &&
      (last.emaDir > 0 || (endExp >= 4 && (isBtc || endExpBtc >= 2))) &&
      (maxTrdLvl >= 1 || maxTps >= Math.max(4, first.tps * 1.35)) &&
      (endRsi === null || (endRsi >= 52 && endRsi <= 76))
    );

    const tlFlipBear = Boolean(
      hadBullMinuteBefore && endExp !== null && endExp < 0 &&
      (isBtc || (endExpBtc !== null && endExpBtc < 0)) &&
      (last.emaDir < 0 || (endExp <= -4 && (isBtc || endExpBtc <= -2))) &&
      (maxTrdLvl >= 1 || maxTps >= Math.max(4, first.tps * 1.35)) &&
      (endRsi === null || (endRsi <= 48 && endRsi >= 24))
    );

    return {
      nextPtr: scan,
      matched: {
        minutesCount: bucket.length,
        tps: effectiveTps,
        maxTps,
        trdLvl: maxTrdLvl,
        emaDir: last.emaDir,
        rsi: endRsi,
        exp: endExp,
        expBtc: endExpBtc,
        rangeLvl: maxRangeLvl,
        tlFlipBull,
        tlFlipBear
      }
    };
  }

  /* =========================================================================
   * 3. MATRIZ DE FEATURES VELA A VELA + CICLO LIQUIDEZ & WYCKOFF 50%
   * ========================================================================= */
  function buildFeatureMatrix(ctx = {}) {
    const symbol = normSym(ctx.symbol || 'BTCUSDT');
    const isBtc = symbol === 'BTCUSDT';
    const tf = String(ctx.tf || '15m').toLowerCase();
    const c = Array.isArray(ctx.candles) ? ctx.candles : [];
    if (c.length < 35) return [];

    const tfSecMap = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
    const tfSec = tfSecMap[tf] || 900;
    const { coinEas, timelineRows, cloudHistory, mtf } = resolveCoinExternalFeeds(symbol, ctx);

    const closes = c.map((x) => x.close);
    const e9 = calcEmaValues(closes, 9);
    const e21 = calcEmaValues(closes, 21);
    const e50 = calcEmaValues(closes, 50);
    const e100 = calcEmaValues(closes, 100);
    const rsiArr = calcRsiValues(closes, 14);
    const atrArr = calcAtrValues(c, 14);

    const btcList = Array.isArray(ctx.btcCandles) ? ctx.btcCandles : [];
    const btcCloses = btcList.map((b) => b.close);
    const btcE9 = calcEmaValues(btcCloses, 9);
    const btcE21 = calcEmaValues(btcCloses, 21);
    const btcInfoByTime = new Map();
    for (let bi = 0; bi < btcList.length; bi++) {
      const b = btcList[bi];
      if (!b || !Number.isFinite(b.time) || !Number.isFinite(b.close)) continue;
      const bPrev4 = btcList[Math.max(0, bi - 4)]?.close || b.close;
      const bRet4Pct = ((b.close - bPrev4) / Math.max(1e-9, bPrev4)) * 100;
      const bLowPrev8 = bi >= 16 ? Math.min(...btcList.slice(bi - 16, bi - 8).map((x) => x.low)) : b.low;
      const bLowLast8 = bi >= 8 ? Math.min(...btcList.slice(bi - 8, bi + 1).map((x) => x.low)) : b.low;
      btcInfoByTime.set(b.time, {
        close: b.close,
        ret4Pct: bRet4Pct,
        bullTrend: btcE9[bi] >= btcE21[bi] * 0.999,
        madeLowerLow: bLowLast8 < bLowPrev8 * 0.9995
      });
    }

    let lastBtcInfo = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const ratioCloses = c.map((bar) => {
      if (btcInfoByTime.has(bar.time)) lastBtcInfo = btcInfoByTime.get(bar.time);
      return isBtc ? bar.close : bar.close / Math.max(1e-9, lastBtcInfo.close);
    });
    const rFast = calcEmaValues(ratioCloses, 6);
    const rSlow = calcEmaValues(ratioCloses, 18);

    const liveFunding = Number.isFinite(ctx.fundingRate)
      ? ctx.fundingRate
      : readEassetsScalar(coinEas, 'funding_rate', null);

    let oiPts = Array.isArray(ctx.oiPoints) ? [...ctx.oiPoints] : [];
    let lsrPts = Array.isArray(ctx.lsrPoints) ? [...ctx.lsrPoints] : [];
    if (!oiPts.length && cloudHistory.length >= 2) {
      oiPts = cloudHistory.filter((h) => Number.isFinite(h.oi) && h.oi > 0).map((h) => ({ time: Math.floor(h.ts / 1000), value: h.oi }));
    }
    if (!lsrPts.length && cloudHistory.length >= 2) {
      lsrPts = cloudHistory.filter((h) => Number.isFinite(h.lsr) && h.lsr > 0).map((h) => ({ time: Math.floor(h.ts / 1000), value: h.lsr }));
    }

    const tpsSeries = new Array(c.length).fill(0);
    const trdLvlSeries = new Array(c.length).fill(0);
    const expSeries = new Array(c.length).fill(0);
    const expBtcSeries = new Array(c.length).fill(0);
    const emaScoreSeries = new Array(c.length).fill(0);
    const rangeLvlSeries = new Array(c.length).fill(0);
    const barDeltaUsdSeries = new Array(c.length).fill(0);
    const easTailFlags = new Array(c.length).fill(false);

    for (let i = 0; i < c.length; i++) {
      const bar = c[i];
      const rawTrades = bar.trades > 0 ? bar.trades : Math.round((bar.volume / Math.max(1e-9, bar.close)) * 0.25);
      const tps = Number((rawTrades / tfSec).toFixed(2));
      tpsSeries[i] = tps;

      let baseSum = 0, cnt = 0;
      for (let k = Math.max(0, i - 20); k < i; k++) { baseSum += tpsSeries[k]; cnt++; }
      const baseTps = cnt > 0 ? Math.max(0.2, baseSum / cnt) : Math.max(0.2, tps);
      const ratio = tps / baseTps;
      trdLvlSeries[i] = ratio >= 3.2 ? 5 : ratio >= 2.4 ? 4 : ratio >= 1.8 ? 3 : ratio >= 1.45 ? 2 : ratio >= 1.2 ? 1 : 0;

      expSeries[i] = Number((((e9[i] - e21[i]) / Math.max(1e-9, e21[i])) * 1000).toFixed(2));
      expBtcSeries[i] = isBtc ? 0 : Number((((rFast[i] - rSlow[i]) / Math.max(1e-9, rSlow[i])) * 1000).toFixed(2));
      emaScoreSeries[i] = (bar.close > e9[i] ? 2 : -2) + (e9[i] > e21[i] ? 2 : -2) + (e21[i] > e50[i] ? 1 : -1) + (e50[i] > e100[i] ? 1 : -1);

      if (i >= 20) {
        const w10 = c.slice(i - 10, i + 1);
        const w38 = c.slice(Math.max(0, i - 38), i + 1);
        const span10 = Math.max(...w10.map((x) => x.high)) - Math.min(...w10.map((x) => x.low));
        const span38 = Math.max(1e-9, Math.max(...w38.map((x) => x.high)) - Math.min(...w38.map((x) => x.low)));
        const compRatio = span10 / span38;
        rangeLvlSeries[i] = compRatio <= 0.25 ? 5 : compRatio <= 0.35 ? 4 : compRatio <= 0.46 ? 3 : compRatio <= 0.60 ? 2 : 1;
      }

      const totV = Math.max(bar.volume, 1e-9);
      const buyV = Number.isFinite(bar.takerBuyVol) && bar.takerBuyVol > 0 ? bar.takerBuyVol : totV * (bar.close >= bar.open ? 0.54 : 0.46);
      barDeltaUsdSeries[i] = 2 * buyV - totV;
    }

    const easOiTrendTail = new Array(c.length).fill(null);
    const easLsrTrendTail = new Array(c.length).fill(null);
    let eassetsInjectedBars = 0;

    if (coinEas && c.length > 0) {
      const injectTail = (baseKey, targetArr, allowSingleScalar = true) => {
        const ser = readEassetsSeries(coinEas, baseKey, tf);
        if (ser.length > 1) {
          const offset = c.length - ser.length;
          for (let sIdx = 0; sIdx < ser.length; sIdx++) {
            const cIdx = offset + sIdx;
            if (cIdx >= 0 && cIdx < c.length && ser[sIdx] !== null) {
              targetArr[cIdx] = ser[sIdx];
              easTailFlags[cIdx] = true;
            }
          }
          if (ser.length > eassetsInjectedBars) eassetsInjectedBars = Math.min(c.length, ser.length);
        } else if (allowSingleScalar) {
          const scalar = readEassetsScalar(coinEas, baseKey, tf);
          if (scalar !== null) {
            targetArr[c.length - 1] = scalar;
            easTailFlags[c.length - 1] = true;
            if (eassetsInjectedBars === 0) eassetsInjectedBars = 1;
          }
        }
      };
      injectTail('trades_second', tpsSeries, tf === '1m');
      injectTail('trades_level', trdLvlSeries);
      injectTail('exp', expSeries);
      if (!isBtc) injectTail('exp_btc', expBtcSeries);
      injectTail('range_level', rangeLvlSeries);
      injectTail('ema_trend', emaScoreSeries);
      injectTail('rsi', rsiArr);
      injectTail(tf === '1h' || tf === '4h' || tf === '1d' ? 'oi_trend:4h' : 'oi_trend:5m', easOiTrendTail);
      injectTail(tf === '1h' || tf === '4h' || tf === '1d' ? 'lsr_trend:4h' : 'lsr_trend:5m', easLsrTrendTail);
    }

    const tlWindowByBar = new Array(c.length).fill(null);
    let tlPtr = 0, timelineMatchedBars = 0;
    if (timelineRows.length > 0) {
      for (let i = 0; i < c.length; i++) {
        const res = aggregateTimelineWindow(timelineRows, tlPtr, c[i].time, c[i].time + tfSec, isBtc);
        tlPtr = res.nextPtr;
        if (res.matched) {
          tlWindowByBar[i] = res.matched;
          timelineMatchedBars++;
          if (res.matched.tps > 0) tpsSeries[i] = res.matched.tps;
          if (res.matched.trdLvl > trdLvlSeries[i]) trdLvlSeries[i] = res.matched.trdLvl;
          if (res.matched.exp !== null) expSeries[i] = res.matched.exp;
          if (!isBtc && res.matched.expBtc !== null) expBtcSeries[i] = res.matched.expBtc;
          if (res.matched.rangeLvl > rangeLvlSeries[i]) rangeLvlSeries[i] = res.matched.rangeLvl;
        }
      }
    }

    let oiPtr = 0, lsrPtr = 0, oiFast = 0, oiSlow = 0, lsrFast = 0, lsrSlow = 0;
    const kFast = 2 / 5, kSlow = 2 / 13;
    const confirmedSwingHighs = [], confirmedSwingLows = [];
    let lastSwingHigh = c[0].high, lastSwingLow = c[0].low;
    let runningBtc = { close: btcList[0]?.close || 1, ret4Pct: 0, bullTrend: true, madeLowerLow: false };
    const oiAligned = new Array(c.length).fill(null);
    const lsrAligned = new Array(c.length).fill(null);
    const features = new Array(c.length);
    let lastSweptLiquidityLow = c[0].low;

    for (let i = 0; i < c.length; i++) {
      let newPivotLow = null, newPivotHigh = null;
      if (i >= 4) {
        const p = i - 2;
        const cp = c[p];
        if (cp.high >= c[p - 1].high && cp.high >= c[p - 2].high && cp.high >= c[p + 1].high && cp.high >= c[p + 2].high) {
          lastSwingHigh = cp.high;
          newPivotHigh = cp.high;
          confirmedSwingHighs.push({ idx: p, price: cp.high });
          if (confirmedSwingHighs.length > 30) confirmedSwingHighs.shift();
        }
        if (cp.low <= c[p - 1].low && cp.low <= c[p - 2].low && cp.low <= c[p + 1].low && cp.low <= c[p + 2].low) {
          lastSwingLow = cp.low;
          newPivotLow = cp.low;
          confirmedSwingLows.push({ idx: p, price: cp.low });
          if (confirmedSwingLows.length > 30) confirmedSwingLows.shift();
        }
      }

      const cur = c[i];
      const t = cur.time;
      if (btcInfoByTime.has(t)) runningBtc = btcInfoByTime.get(t);

      const atr = Math.max(atrArr[i], cur.close * 0.0025);
      const candleSpan = Math.max(cur.high - cur.low, cur.close * 0.0002);
      const closePos = (cur.close - cur.low) / candleSpan;
      const upperWickPct = (cur.high - Math.max(cur.open, cur.close)) / candleSpan;
      const lowerWickPct = (Math.min(cur.open, cur.close) - cur.low) / candleSpan;
      const noBullRejectWick = upperWickPct <= 0.42 && closePos >= 0.54;
      const noBearRejectWick = lowerWickPct <= 0.42 && closePos <= 0.46;

      const totVol = Math.max(cur.volume, 1e-9);
      const takerBuyUsd = Number.isFinite(cur.takerBuyVol) && cur.takerBuyVol > 0 ? cur.takerBuyVol : totVol * (cur.close >= cur.open ? 0.54 : 0.46);
      const takerBuyPct = (takerBuyUsd / totVol) * 100;

      let sumDelta4 = 0, sumVol4 = 0;
      for (let k = Math.max(0, i - 3); k <= i; k++) {
        sumDelta4 += barDeltaUsdSeries[k];
        sumVol4 += Math.max(c[k].volume, 1e-9);
      }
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
      const distFromBaseAtr = (cur.close - low10) / atr;
      const distFromTopAtr = (high10 - cur.close) / atr;

      const tlCur = tlWindowByBar[i];
      const hasTimelineBar = Boolean(tlCur);
      const hasEassetsBar = Boolean(easTailFlags[i]);
      const trdLvl = tlCur ? Math.max(tlCur.trdLvl, trdLvlSeries[i]) : trdLvlSeries[i];
      const tpsNow = tlCur?.tps || tpsSeries[i];
      const ema = tlCur && tlCur.emaDir !== 0 ? tlCur.emaDir * 4 : emaScoreSeries[i];
      const rsi = (tlCur && tlCur.rsi !== null) ? tlCur.rsi : rsiArr[i];
      const exp = (tlCur && tlCur.exp !== null) ? tlCur.exp : expSeries[i];
      const expBtc = (tlCur && tlCur.expBtc !== null && !isBtc) ? tlCur.expBtc : expBtcSeries[i];
      const rangeLvl = tlCur ? Math.max(tlCur.rangeLvl, rangeLvlSeries[i]) : rangeLvlSeries[i];
      const tlFlipBull = Boolean(tlCur?.tlFlipBull);
      const tlFlipBear = Boolean(tlCur?.tlFlipBear);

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
        const mtfMaxRng = Math.max(mtf.range15m || 0, mtf.range1h || 0, mtf.range4h || 0);
        if (mtfMaxRng > preMaxRangeLvl) preMaxRangeLvl = mtfMaxRng;
        if (mtfMaxRng >= 4 && coilDurationBars < 4) coilDurationBars = 4;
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
      const bodyRatio = Math.abs(cur.close - cur.open) / candleSpan;
      const trueDisplacementUp = cur.close > cur.open && bodyRatio >= 0.48 && closePos >= 0.62;
      const trueDisplacementDown = cur.close < cur.open && bodyRatio >= 0.48 && closePos <= 0.38;

      const boxBreakoutUp = coiledFuel && cur.close > boxHigh && cur.open <= boxHigh * 1.004 && (cur.close - boxHigh) <= atr * 1.85;
      const boxBreakoutDown = coiledFuel && cur.close < boxLow && cur.open >= boxLow * 0.996 && (boxLow - cur.close) <= atr * 1.85;

      const prevLow2 = i >= 1 ? Math.min(cur.low, c[i - 1].low) : cur.low;
      const prevHigh2 = i >= 1 ? Math.max(cur.high, c[i - 1].high) : cur.high;
      const boxSweepReclaimUp = coiledFuel && prevLow2 < boxLow * 0.9992 && cur.close > boxLow * 1.0004 && cur.close > cur.open && (lowerWickPct >= 0.28 || (i >= 1 && c[i - 1].low < boxLow && bodyRatio >= 0.50)) && (cur.close - boxLow) <= atr * 1.4;
      const boxSweepRejectDown = coiledFuel && prevHigh2 > boxHigh * 1.0008 && cur.close < boxHigh * 0.9996 && cur.close < cur.open && (upperWickPct >= 0.28 || (i >= 1 && c[i - 1].high > boxHigh && bodyRatio >= 0.50)) && (boxHigh - cur.close) <= atr * 1.4;

      let posDeltaBars3 = 0, negDeltaBars3 = 0;
      for (let k = Math.max(0, i - 2); k <= i; k++) {
        if (barDeltaUsdSeries[k] > 0) posDeltaBars3++;
        else if (barDeltaUsdSeries[k] < 0) negDeltaBars3++;
      }
      const flowPersistenceBull = posDeltaBars3 >= 2 && exp > (i >= 1 ? expSeries[i - 1] - 0.2 : -99);
      const flowPersistenceBear = negDeltaBars3 >= 2 && exp < (i >= 1 ? expSeries[i - 1] + 0.2 : 99);

      const rangeDroppingFromPeak = preMaxRangeLvl >= 4 && rangeLvl < preMaxRangeLvl;
      const rangeReleaseUp = boxBreakoutUp || (intenseAccumulation && rangeDroppingFromPeak && cur.close > decisionBoxMid && cur.close > cur.open);
      const rangeReleaseDown = boxBreakoutDown || (intenseAccumulation && rangeDroppingFromPeak && cur.close < decisionBoxMid && cur.close < cur.open);

      const expPrev3 = i >= 3 ? expSeries[i - 3] : 0;
      const expBtcPrev3 = i >= 3 ? expBtcSeries[i - 3] : 0;
      const expRising = exp > 0 && exp > expPrev3;
      const expFalling = exp < 0 && exp < expPrev3;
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

      const isRecentWindow = i >= c.length - 24;
      const fundingSafeBull = !isRecentWindow || liveFunding === null || liveFunding < DEFAULT_CONFIG.maxCrowdedFunding;
      const fundingSafeBear = !isRecentWindow || liveFunding === null || liveFunding > -DEFAULT_CONFIG.maxCrowdedFunding;
      const negativeFundingSqueeze = isRecentWindow && liveFunding !== null && liveFunding < -0.00008;

      let baseTpsSum = 0, baseTpsCnt = 0, wasQuietFlow = false, wasBullFlow = false;
      for (let k = Math.max(0, i - 11); k < Math.max(0, i - 1); k++) { baseTpsSum += tpsSeries[k]; baseTpsCnt++; }
      for (let k = Math.max(0, i - 7); k < i; k++) {
        if (expSeries[k] <= 1.8 || (!isBtc && expBtcSeries[k] <= 1.8) || emaScoreSeries[k] <= 0) wasQuietFlow = true;
        if (expSeries[k] >= -1.8 || (!isBtc && expBtcSeries[k] >= -1.8) || emaScoreSeries[k] >= 0) wasBullFlow = true;
      }
      const avgBaseTps = Math.max(0.15, baseTpsCnt > 0 ? baseTpsSum / baseTpsCnt : tpsNow);
      const rawCandleTpsJump = tpsNow / avgBaseTps;
      const tpsJumpRatio = (i >= c.length - 2 && Number.isFinite(mtf.easTpsAccelRatio) && mtf.easTpsAccelRatio > rawCandleTpsJump)
        ? mtf.easTpsAccelRatio
        : rawCandleTpsJump;
      const effectiveTpsDisplay = (i === c.length - 1 && Number.isFinite(mtf.tps1m) && mtf.tps1m > 0) ? mtf.tps1m : tpsNow;
      const hftIgnited = trdLvl >= 1 || tpsJumpRatio >= 1.35;

      while (oiPtr + 1 < oiPts.length && oiPts[oiPtr + 1].time <= t + tfSec) oiPtr++;
      const oiNow = (oiPts.length && oiPts[oiPtr].time <= t + tfSec * 2) ? oiPts[oiPtr].value : null;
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
      const lsrNow = (lsrPts.length && lsrPts[lsrPtr].time <= t + tfSec * 2) ? lsrPts[lsrPtr].value : null;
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

      const easOiTr = easOiTrendTail[i];
      const easLsrTr = easLsrTrendTail[i];
      if (easOiTr !== null) oiTrend = easOiTr;
      if (easLsrTr !== null) lsrTrend = easLsrTr;

      const oiGreenBull = (hasRealOi || easOiTr !== null) ? (oiDeltaPct > 0.04 || oiTrend > 0.08) : (volRatio >= 1.25 && cvdBullConfirmed);
      const lsrGreenBull = (hasRealLsr || easLsrTr !== null) ? (lsrDeltaPct < -0.03 || lsrTrend < -0.05 || (hasRealLsr && lsrNow <= 1.20)) : (cvdBullConfirmed && rsi <= 70);
      const oiGreenBear = (hasRealOi || easOiTr !== null) ? ((Math.abs(oiDeltaPct) > 0.05 || easOiTr < -0.4) && cur.close < cur.open) : (volRatio >= 1.25 && cvdBearConfirmed);
      const lsrGreenBear = (hasRealLsr || easLsrTr !== null) ? ((hasRealLsr && lsrNow >= 1.75) || lsrDeltaPct > 0.04 || lsrTrend > 0.05) : (cvdBearConfirmed && rsi >= 30);

      const easMtfBull = i >= c.length - 30 && mtf.mtfBullAligned;
      const easMtfBear = i >= c.length - 30 && mtf.mtfBearAligned;

      const poolsAbove = confirmedSwingHighs.filter((h) => h.price > cur.close * 1.002).map((h) => h.price).sort((a, b) => a - b);
      const poolsBelow = confirmedSwingLows.filter((l) => l.price < cur.close * 0.998).map((l) => l.price).sort((a, b) => b - a);
      const roomToResAtr = ((poolsAbove[0] || cur.close + atr * 3.5) - cur.close) / atr;
      const roomToSupAtr = (cur.close - (poolsBelow[0] || cur.close - atr * 3.5)) / atr;

      const freshBullStart = i >= 10 && (wasQuietFlow || tlFlipBull) && cur.close > cur.open && noBullRejectWick && btcRegimeOkBull && fundingSafeBull && exp > 0 && (isBtc || expBtc > 0) && distFromBaseAtr <= 2.6 && rsi >= 48 && rsi <= 73;
      const freshBearStart = i >= 10 && (wasBullFlow || tlFlipBear) && cur.close < cur.open && noBearRejectWick && btcRegimeOkBear && fundingSafeBear && exp < 0 && (isBtc || expBtc < 0) && distFromTopAtr <= 2.6 && rsi <= 52 && rsi >= 27;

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

      // Ciclo Wyckoff & Liquidez Quantitativa (+50%): Spring -> Reload LPS -> Vácuo de Topo/UTAD
      const eqhClusterCnt = confirmedSwingHighs.filter((h) => h.price > cur.close && Math.abs(h.price - (poolsAbove[0] || h.price)) / cur.close <= 0.004).length;
      const hasLiquidityAbove = (poolsAbove.length > 0 && roomToResAtr >= 1.10) || eqhClusterCnt >= 2 || (lsrGreenBull && oiGreenBull);
      const wyckoffSpringBull = Boolean(
        (boxSweepReclaimUp || (i >= 6 && cur.low < low10 * 0.9994 && cur.close > low10 && lowerWickPct >= 0.25 && cur.close > cur.open)) &&
        (oiGreenBull || lsrGreenBull || tpsJumpRatio >= 1.35)
      );

      const macroFloor32 = i >= 24 ? Math.min(...c.slice(Math.max(0, i - 32), i - 4).map((x) => x.low)) : low10;
      const localDipLow6 = i >= 6 ? Math.min(...c.slice(i - 6, i).map((x) => x.low)) : low4;
      const sweptMinorLow = cur.low < localDipLow6 || (i >= 2 && c[i - 1].low < Math.min(...c.slice(Math.max(0, i - 7), i - 1).map((x) => x.low))) || (cur.low <= e21[i] * 1.003 && cur.close > e21[i]);
      const wyckoffReaccumSweepLps = Boolean(
        i >= 24 && e21[i] >= e50[i] * 0.998 && cur.low > macroFloor32 * 1.012 &&
        sweptMinorLow && cur.close > cur.open && closePos >= 0.56 && cur.close >= e21[i] * 0.999 &&
        (lsrGreenBull || oiGreenBull) && (cvdBullConfirmed || barDeltaUsdSeries[i] > 0) &&
        rsi >= 44 && rsi <= 71 && hasLiquidityAbove
      );

      if (wyckoffSpringBull || wyckoffReaccumSweepLps) {
        lastSweptLiquidityLow = Math.min(cur.low, i >= 1 ? c[i - 1].low : cur.low);
      }

      const recentPeak20 = i >= 12 ? Math.max(...c.slice(Math.max(0, i - 20), i).map((x) => x.high)) : high10;
      const liquidityVacuumTop = Boolean(
        i >= 15 && cur.high >= recentPeak20 * 0.999 &&
        (roomToResAtr < 0.80 || rsi >= 75 || distFromBaseAtr >= 3.15) &&
        (upperWickPct >= 0.36 || cur.close < cur.open) &&
        (!oiGreenBull || !lsrGreenBull)
      );

      features[i] = {
        symbol, i, time: t,
        open: cur.open, high: cur.high, low: cur.low, close: cur.close, atr,
        ema9: e9[i], ema21: e21[i], volRatio, takerBuyPct, cvdImb4Pct,
        cvdBullConfirmed, cvdBearConfirmed, bodyRatio, trueDisplacementUp, trueDisplacementDown,
        flowPersistenceBull, flowPersistenceBear, boxSweepReclaimUp, boxSweepRejectDown,
        wyckoffSpringBull, wyckoffReaccumSweepLps, hasLiquidityAbove,
        liquidityVacuumTop, postSweepAnchorLow: lastSweptLiquidityLow,
        institutionalExhaustionTop, institutionalExhaustionBot,
        closePos, upperWickPct, lowerWickPct, noBullRejectWick, noBearRejectWick,
        coiledFuel, intenseAccumulation, coilDurationBars, preMaxRangeLvl, rangeLvl,
        decisionBoxHigh: boxHigh, decisionBoxLow: boxLow, decisionBoxMid, decisionBoxWidthPct,
        inDecisionZone, accumFlowBull, boxBreakoutUp, boxBreakoutDown, rangeReleaseUp, rangeReleaseDown,
        heldHigherLowVsBtc, btcRegimeOkBull, btcRegimeOkBear,
        fundingSafeBull, fundingSafeBear, negativeFundingSqueeze,
        hasTimelineBar, hasEassetsBar, tlFlipBull, tlFlipBear, easMtfBull, easMtfBear,
        low4, high4, low10, high10, lastSwingLow, lastSwingHigh, newPivotLow, newPivotHigh,
        poolsAbove: poolsAbove.slice(0, 6), poolsBelow: poolsBelow.slice(0, 6),
        roomToResAtr, roomToSupAtr, distFromBaseAtr, distFromTopAtr,
        trdLvl, tpsNow: effectiveTpsDisplay, tpsJumpRatio, hftIgnited, ema, rsi, exp, expBtc,
        expRising, expFalling, expBtcRising, expBtcFalling,
        oiGreenBull, lsrGreenBull, oiGreenBear, lsrGreenBear,
        freshBullStart, freshBearStart,
        p1L, p2L, p3L, p4L, p1S, p2S, p3S, p4S,
        ignitionScoreLong: p1L + p2L + p3L + p4L,
        ignitionScoreShort: p1S + p2S + p3S + p4S
      };
    }

    features.dataFeedMeta = {
      symbol, tf, hasEassets: mtf.hasEassets, eassetsBars: eassetsInjectedBars,
      hasTimeline: mtf.hasTimeline, timelineMinutes: timelineRows.length,
      timelineBarsMatched: timelineMatchedBars, mtf
    };
    return features;
  }

  /* =========================================================================
   * 4. REGRAS DE ENTRADA + PORTÕES DE DNA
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

    const longRules = [
      {
        id: 'WYCKOFF_LIQ_RELOAD_50',
        name: '🧲 Ciclo Liquidez & Wyckoff 50% (Spring Base + Reload LPS + Liquidez Acima)',
        isLongOnly: true,
        tags: ['Spring ou Reload LPS', 'Nova Liquidez Acima (OI↑/LSR↓)', 'Veto Vácuo Topo', 'Surf Escada 50%'],
        check: (f) => {
          if (f.liquidityVacuumTop || !f.noBullRejectWick || !f.btcRegimeOkBull || !f.fundingSafeBull) return null;
          const quantFuel = (f.oiGreenBull || f.lsrGreenBull) && (isBtc || f.expBtc > -0.5);
          if (!quantFuel) return null;
          if (f.wyckoffSpringBull && (f.hftIgnited || f.cvdBullConfirmed) && f.rsi <= 69) return 'LONG';
          if (f.wyckoffReaccumSweepLps && f.hasLiquidityAbove) return 'LONG';
          if (f.rangeReleaseUp && !f.inDecisionZone && f.trueDisplacementUp && f.hasLiquidityAbove && f.hftIgnited && f.rsi >= 50 && f.rsi <= 72) return 'LONG';
          return null;
        }
      },
      {
        id: 'IGN_SNIPER_COMPLETE_V35',
        name: '🎯 Mestre v3.5 (Limpeza na Base ou Saída Limpa da Decisão + Persistência)',
        isLongOnly: true,
        tags: ['Sweep+Reclaim ou Breakout Cheio', 'Persistência CVD 3v', 'OI↑ + LSR↓ + TPS↑'],
        check: (f) => {
          if (!f.noBullRejectWick || !f.btcRegimeOkBull || !f.fundingSafeBull || f.roomToResAtr < 1.25) return null;
          const coreFlow = f.oiGreenBull && f.lsrGreenBull && f.exp > 0 && (isBtc || f.expBtc > 0) && f.flowPersistenceBull;
          if (!coreFlow) return null;
          const sweepEntry = f.boxSweepReclaimUp && f.hftIgnited && f.rsi >= 45 && f.rsi <= 69;
          const releaseEntry = f.rangeReleaseUp && !f.inDecisionZone && f.trueDisplacementUp && f.hftIgnited && (f.cvdBullConfirmed || f.tpsJumpRatio >= 1.5) && f.rsi >= 50 && f.rsi <= 73 && f.distFromBaseAtr <= 2.4;
          return (sweepEntry || releaseEntry) ? 'LONG' : null;
        }
      },
      {
        id: 'IGN_SUPER_WAVE_RUNNER',
        name: '🏄 Super Onda Explosiva (Saída de Caixa ou 1º Pullback Raso + Fluxo Total)',
        isLongOnly: true,
        tags: ['Saída R3-R5 ou 1º LPS', 'OI↑ + LSR↓ + CVD', 'Forte vs BTC'],
        check: (f) => {
          const baseValid = f.noBullRejectWick && f.btcRegimeOkBull && f.fundingSafeBull && f.oiGreenBull && f.lsrGreenBull && f.exp > 0 && (isBtc || f.expBtc > 0);
          if (!baseValid) return null;
          const breakoutLeg = (f.rangeReleaseUp || (f.coiledFuel && f.freshBullStart)) && f.hftIgnited && (f.cvdBullConfirmed || f.tpsJumpRatio >= 1.55) && f.rsi >= 50 && f.rsi <= 74 && f.distFromBaseAtr <= 2.55;
          const firstFlagLeg = f.ema >= 4 && f.close > f.open && f.close > f.ema9 && f.low <= f.ema9 * 1.006 && f.low > f.ema21 * 0.996 && f.cvdBullConfirmed && f.expRising && (isBtc || (f.expBtc >= 1.8 && f.expBtcRising)) && f.rsi >= 52 && f.rsi <= 71 && f.distFromBaseAtr <= 2.9;
          return (breakoutLeg || firstFlagLeg) ? 'LONG' : null;
        }
      },
      {
        id: 'IGN_DECISION_ZONE_RELEASE',
        name: '📦➔🚀 Saída da Região de Decisão (Acumulação R4/R5 + Confluência Total)',
        isLongOnly: true,
        tags: ['Acumulação R4/R5', 'Rompeu Região Decisão', 'OI↑ + LSR↓ + TPS↑'],
        check: (f) => (
          f.rangeReleaseUp && !f.inDecisionZone && f.noBullRejectWick && f.btcRegimeOkBull && f.fundingSafeBull &&
          f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && (f.cvdBullConfirmed || f.tlFlipBull || f.tpsJumpRatio >= 1.6) &&
          f.exp > 0 && (isBtc || f.expBtc > 0) && f.rsi >= 50 && f.rsi <= 74 && f.distFromBaseAtr <= 2.45
        ) ? 'LONG' : null
      },
      {
        id: 'IGN_EARLY_EXPLOSION',
        name: '💥 Explosão na Base (Salto TPS ≥1.6x + CVD + Virada EXP/BTC)',
        isLongOnly: true,
        tags: ['TPS ≥1.6x Basal', 'CVD Positivo', 'Base ≤2.25 ATR'],
        check: (f) => (
          f.freshBullStart && (f.tpsJumpRatio >= 1.6 || f.trdLvl >= 2) && f.cvdBullConfirmed &&
          f.exp > 0 && (isBtc || f.expBtc > 0) && (f.oiGreenBull || f.lsrGreenBull) && f.distFromBaseAtr <= 2.25
        ) ? 'LONG' : null
      },
      {
        id: 'IGN_SHORT_SQUEEZE_WAVE',
        name: '🧲 Ignição Short Squeeze (OI Entrando + Queda LSR + Agressão)',
        isLongOnly: true,
        tags: ['OI↑ + LSR↓', 'CVD ≥ +2.2%', 'EXP & BTC Positivos'],
        check: (f) => (
          f.close > f.open && f.noBullRejectWick && f.btcRegimeOkBull && f.fundingSafeBull &&
          f.oiGreenBull && f.lsrGreenBull && f.cvdBullConfirmed && f.hftIgnited &&
          f.exp > 0 && (isBtc || f.expBtc > 0) && f.rsi >= 50 && f.rsi <= 70 && f.distFromBaseAtr <= 2.5
        ) ? 'LONG' : null
      }
    ];

    const bothRules = [
      {
        id: 'IGN_DECISION_RELEASE_BOTH',
        name: '📦➔⚡ Saída da Região de Decisão Dupla (Breakout Long & Breakdown Short)',
        isLongOnly: false,
        tags: ['Caixa Decisão R4/R5', 'Saída Confirmada', 'OI + LSR + TPS'],
        check: (f) => {
          if (f.rangeReleaseUp && !f.inDecisionZone && f.noBullRejectWick && f.btcRegimeOkBull && f.fundingSafeBull && f.oiGreenBull && f.lsrGreenBull && f.hftIgnited && f.exp > 0 && (isBtc || f.expBtc > 0) && f.rsi >= 50 && f.rsi <= 74) return 'LONG';
          if (f.rangeReleaseDown && !f.inDecisionZone && f.noBearRejectWick && f.btcRegimeOkBear && f.fundingSafeBear && f.oiGreenBear && f.lsrGreenBear && f.hftIgnited && f.exp < 0 && (isBtc || f.expBtc < 0) && f.rsi <= 50 && f.rsi >= 26) return 'SHORT';
          return null;
        }
      },
      {
        id: 'IGN_BIDIRECTIONAL_CORE',
        name: '⚡ Transição Explosiva Dupla A+ (Ignição Long & Flush Short)',
        isLongOnly: false,
        tags: ['OI + LSR Sync', 'CVD Confirmado', 'EXP & BTC Alinhados'],
        check: (f) => {
          if (f.freshBullStart && f.oiGreenBull && f.lsrGreenBull && f.cvdBullConfirmed && f.hftIgnited && f.expRising && f.expBtcRising) return 'LONG';
          if (f.freshBearStart && f.oiGreenBear && f.lsrGreenBear && f.cvdBearConfirmed && f.hftIgnited && f.expFalling && f.expBtcFalling) return 'SHORT';
          return null;
        }
      }
    ];

    return { longRules, bothRules, all: [...longRules, ...bothRules] };
  }

  /* =========================================================================
   * 5. MAPEAMENTO DE LIQUIDEZ PÓS-ENTRADA & COFRE GLOBAL DE ESTRATÉGIAS
   * ========================================================================= */
  function mapPostEntryWaveLevels(f, side, liveLiquidity = null) {
    const entry = f.close;
    const minRisk = Math.max(f.atr * 0.58, entry * 0.0028);
    let baseAnchor = side === 'LONG' ? Math.min(f.low, f.low4) : Math.max(f.high, f.high4);
    if (f.coiledFuel && Number.isFinite(f.decisionBoxLow) && Number.isFinite(f.decisionBoxHigh)) {
      if (side === 'LONG' && f.decisionBoxLow < entry) {
        const boxAnchor = f.decisionBoxWidthPct > 2.2 ? f.decisionBoxMid : f.decisionBoxLow;
        baseAnchor = Math.max(baseAnchor, Math.min(f.low, boxAnchor));
      } else if (side === 'SHORT' && f.decisionBoxHigh > entry) {
        const boxAnchor = f.decisionBoxWidthPct > 2.2 ? f.decisionBoxMid : f.decisionBoxHigh;
        baseAnchor = Math.min(baseAnchor, Math.max(f.high, boxAnchor));
      }
    }
    const rawStop = side === 'LONG' ? baseAnchor - f.atr * 0.18 : baseAnchor + f.atr * 0.18;
    const risk = Math.min(f.atr * 2.05, Math.max(minRisk, Math.abs(entry - rawStop)));
    const stop = side === 'LONG' ? entry - risk : entry + risk;

    const walls = liveLiquidity?.walls || [];
    const eqhEql = liveLiquidity?.eqhEql || null;
    const candidates = [];

    if (side === 'LONG') {
      for (const p of f.poolsAbove || []) if (p > entry + risk * 1.15) candidates.push({ price: p, label: 'Topo/Stops', usd: 0 });
      for (const w of walls) if (w.side === 'ASK' && w.price > entry + risk * 1.15) candidates.push({ price: w.price, label: `Parede ${w.mkt || 'BOOK'}`, usd: w.usd || 0 });
      if (eqhEql?.eqHigh && eqhEql.eqHigh > entry + risk * 1.15) candidates.push({ price: eqhEql.eqHigh, label: `EQH (${eqhEql.eqHighTouches}x)`, usd: 0 });
      candidates.sort((a, b) => a.price - b.price);
    } else {
      for (const p of f.poolsBelow || []) if (p < entry - risk * 1.15) candidates.push({ price: p, label: 'Fundo/Stops', usd: 0 });
      for (const w of walls) if (w.side === 'BID' && w.price < entry - risk * 1.15) candidates.push({ price: w.price, label: `Parede ${w.mkt || 'BOOK'}`, usd: w.usd || 0 });
      if (eqhEql?.eqLow && eqhEql.eqLow < entry - risk * 1.15) candidates.push({ price: eqhEql.eqLow, label: `EQL (${eqhEql.eqLowTouches}x)`, usd: 0 });
      candidates.sort((a, b) => b.price - a.price);
    }

    const c1 = candidates.find((c) => Math.abs(c.price - entry) >= risk * 1.30 && Math.abs(c.price - entry) <= risk * 2.4);
    const liq1 = c1 ? c1.price : (side === 'LONG' ? entry + risk * 1.55 : entry - risk * 1.55);
    const liq1Label = c1 ? (c1.usd ? `${c1.label} ${fmtUsd(c1.usd)}` : c1.label) : '1.55R (Parcial + BE)';

    const c2 = candidates.find((c) => Math.abs(c.price - entry) >= risk * 2.5 && Math.abs(c.price - entry) <= risk * 5.2);
    const liq2 = c2 ? c2.price : (side === 'LONG' ? entry + risk * 3.25 : entry - risk * 3.25);
    const liq2Label = c2 ? (c2.usd ? `${c2.label} ${fmtUsd(c2.usd)}` : c2.label) : '3.25R (Parcial 2)';

    const megaWalls = candidates.filter((c) => Math.abs(c.price - entry) >= risk * 5.3);
    const biggestWall = megaWalls.sort((a, b) => (b.usd - a.usd) || (Math.abs(b.price - entry) - Math.abs(a.price - entry)))[0];
    const target = biggestWall ? biggestWall.price : (side === 'LONG' ? entry + risk * 7.0 : entry - risk * 7.0);
    const maxLabel = biggestWall ? (biggestWall.usd ? `Mega ${fmtUsd(biggestWall.usd)}` : 'Pool Macro') : 'Surf Escada + Liquidez';

    return { entry, stop, risk, liq1, liq1Label, liq2, liq2Label, target, maxLabel };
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

  function extractStrategySpec(strategyOrSpec, extraMeta = {}) {
    if (!strategyOrSpec) return null;
    const raw = strategyOrSpec.strategy ? strategyOrSpec.strategy : strategyOrSpec;
    const stats = strategyOrSpec.stats || extraMeta.stats || null;
    const baseSpec = raw.dnaSpec || raw;
    const baseRuleId = baseSpec.baseRuleId || raw.ruleId;
    const riskPid = baseSpec.riskPid || raw.riskPid || 'SURF_LIQ_WYCKOFF_STEP';
    if (!baseRuleId) return null;

    const gateIds = Array.isArray(baseSpec.gateIds) ? [...baseSpec.gateIds] : [];
    const gatePart = gateIds.length ? gateIds.join('_') : 'BASE';
    const canonicalId = `SAVED__${baseRuleId}__${gatePart}__${riskPid}`;
    const originSym = extraMeta.symbol || baseSpec.originSymbol || '';
    const defaultName = raw.name
      ? (raw.name.startsWith('⭐') || raw.name.startsWith('🧬') ? raw.name : `⭐ ${raw.name}`)
      : `⭐ Estratégia ${baseRuleId}`;

    return {
      id: baseSpec.id && String(baseSpec.id).startsWith('SAVED__') ? baseSpec.id : canonicalId,
      name: extra

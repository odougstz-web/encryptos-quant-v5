(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.EncryptosMarketFeeds = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function ({ TF_MAP, normSym, safeLsJson }) {
  'use strict';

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

  return { readEassetsScalar, readEassetsSeries, parseTimelineRawText, resolveCoinExternalFeeds, aggregateTimelineWindow };
});

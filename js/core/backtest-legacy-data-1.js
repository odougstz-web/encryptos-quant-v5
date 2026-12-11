(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyData1 = function (__eqDeps) {

function syncCapitalFromPaperBot() {
      try {
        const saved = JSON.parse(localStorage.getItem(__eqDeps.RISK_STORE_KEY) || 'null');
        const eq = Number(saved?.risk?.currentEquity);
        if (Number.isFinite(eq) && eq >= 50) {
          __eqDeps.STATE.capitalUsd = Math.round(eq);
          const inp = document.getElementById('inp-capital');
          if (inp) inp.value = String(__eqDeps.STATE.capitalUsd);
        }
      } catch (_) {}
    }

function cleanSeries(v) {
      if (Array.isArray(v)) {
        const out = [];
        for (let i = 0; i < v.length; i++) {
          const n = parseFloat(Array.isArray(v[i]) ? v[i][v[i].length - 1] : v[i]);
          if (Number.isFinite(n)) out.push(n);
        }
        return out;
      }
      const n = parseFloat(v);
      return Number.isFinite(n) ? [n] : [];
    }

function lastVal(v, fb = null) {
      const arr = (0, __eqDeps.cleanSeries)(v);
      return arr.length ? arr[arr.length - 1] : fb;
    }

function salvageBrokenJson(rawText) {
      const recovered = {};
      const re = /"([A-Z0-9]{2,18}(?:USDT|USDC|BUSD|FDUSD))"\s*:\s*\{/g;
      let m;
      while ((m = re.exec(rawText)) !== null) {
        const sym = m[1];
        const start = rawText.indexOf('{', m.index);
        if (start === -1) break;
        let depth = 0, inStr = false, esc = false, end = -1;
        for (let i = start; i < rawText.length; i++) {
          const ch = rawText[i];
          if (esc) { esc = false; continue; }
          if (ch === '\\') { esc = true; continue; }
          if (ch === '"') { inStr = !inStr; continue; }
          if (!inStr) {
            if (ch === '{') depth++;
            else if (ch === '}' && --depth === 0) { end = i; break; }
          }
        }
        if (end !== -1) {
          try { recovered[sym] = JSON.parse(rawText.slice(start, end + 1)); } catch (_) {}
          re.lastIndex = end + 1;
        } else break;
      }
      return recovered;
    }

function scoreScannerAsset(sym, raw, prevSummary) {
      const pSeries = (0, __eqDeps.cleanSeries)(raw['price:1m'] ?? raw.price ?? raw['price:5m']);
      const price = pSeries.length ? pSeries[pSeries.length - 1] : 0;
      if (!Number.isFinite(price) || price <= 0) return null;

      const isBtc = sym === 'BTCUSDT';
      const chg1D = (0, __eqDeps.lastVal)(raw['price_change:1D'] ?? raw.price_change_24h, 0);

      // Cálculo preciso do salto TPS tanto p/ array histórico quanto p/ escalares compacted (1m vs 30m/5m)
      const tpsSeries = (0, __eqDeps.cleanSeries)(raw['trades_second:1m'] ?? raw.trades_second);
      const tps1m = tpsSeries.length ? tpsSeries[tpsSeries.length - 1] : 0;
      const tps30m = (0, __eqDeps.lastVal)(raw['trades_second:30m'], null);
      const tps5m = (0, __eqDeps.lastVal)(raw['trades_second:5m'], null);

      let tpsBase = 1;
      if (tpsSeries.length > 4) {
        const baseSlice = tpsSeries.slice(0, -1);
        tpsBase = Math.max(0.3, baseSlice.reduce((a, b) => a + b, 0) / baseSlice.length);
      } else if (tps30m !== null && tps30m > 0) {
        tpsBase = Math.max(0.3, tps30m);
      } else if (tps5m !== null && tps5m > 0) {
        tpsBase = Math.max(0.3, tps5m);
      } else {
        const trdMin1m = (0, __eqDeps.lastVal)(raw['trades_minute:1m'], null);
        const trdMin30m = (0, __eqDeps.lastVal)(raw['trades_minute:30m'], null);
        if (trdMin1m !== null && trdMin30m !== null && trdMin30m > 0) {
          tpsBase = Math.max(0.3, tps1m / (trdMin1m / trdMin30m));
        } else {
          tpsBase = Math.max(0.4, tps1m || 1);
        }
      }

      const tpsRatio = Number((tps1m / Math.max(0.25, tpsBase)).toFixed(2));
      const maxTrdLvl = Math.max(
        (0, __eqDeps.lastVal)(raw['trades_level:1m'], 0),
        (0, __eqDeps.lastVal)(raw['trades_level:5m'], 0),
        (0, __eqDeps.lastVal)(raw['trades_level:15m'], 0)
      );

      // Fallback inteligente quando oi_trend:5m vier null no modo compacted mas oi_trend:4h existir
      const oiCurr = (0, __eqDeps.lastVal)(raw['oi:5m'] ?? raw.oi, null);
      const oiTrend5mRaw = (0, __eqDeps.lastVal)(raw['oi_trend:5m'] ?? raw.oi_trend, null);
      const oiTrend4h = (0, __eqDeps.lastVal)(raw['oi_trend:4h'], 0);
      const oiTrendBase = oiTrend5mRaw !== null ? oiTrend5mRaw : Number((oiTrend4h * 0.22).toFixed(2));

      const lsrCurr = (0, __eqDeps.lastVal)(raw['lsr:5m'] ?? raw.lsr, null);
      const lsrTrend5m = (0, __eqDeps.lastVal)(raw['lsr_trend:5m'] ?? raw.lsr_trend, 0);
      const lsrTrend4h = (0, __eqDeps.lastVal)(raw['lsr_trend:4h'], 0);

      const exp1m = (0, __eqDeps.lastVal)(raw['exp:1m'], 0);
      const exp5m = (0, __eqDeps.lastVal)(raw['exp:5m'] ?? raw['exp:1m'], 0);
      const exp15m = (0, __eqDeps.lastVal)(raw['exp:15m'], exp5m);
      const expBtc1m = (0, __eqDeps.lastVal)(raw['exp_btc:1m'], 0);
      const expBtc5m = (0, __eqDeps.lastVal)(raw['exp_btc:5m'] ?? raw['exp_btc:1m'], 0);
      const expBtc1h = (0, __eqDeps.lastVal)(raw['exp_btc:1h'] ?? raw['exp_btc:30m'], expBtc5m);
      const rsi1m = (0, __eqDeps.lastVal)(raw['rsi:1m'], 50);
      const rsi5m = (0, __eqDeps.lastVal)(raw['rsi:5m'] ?? raw['rsi:1m'], 50);
      const rsi15m = (0, __eqDeps.lastVal)(raw['rsi:15m'] ?? raw['rsi:30m'], rsi5m);

      const maxRange = Math.max(
        (0, __eqDeps.lastVal)(raw['range_level:1m'], 0),
        (0, __eqDeps.lastVal)(raw['range_level:5m'], 0),
        (0, __eqDeps.lastVal)(raw['range_level:15m'], 0),
        (0, __eqDeps.lastVal)(raw['range_level:30m'], 0),
        (0, __eqDeps.lastVal)(raw['range_level:1h'], 0),
        (0, __eqDeps.lastVal)(raw['range_level:4h'], 0)
      );

      const deltaOiPct = (prevSummary && prevSummary.oiCurr && oiCurr)
        ? Number((((oiCurr - prevSummary.oiCurr) / Math.abs(prevSummary.oiCurr)) * 100).toFixed(2))
        : null;
      const deltaLsr = (prevSummary && prevSummary.lsrCurr && lsrCurr)
        ? Number((lsrCurr - prevSummary.lsrCurr).toFixed(3))
        : null;

      const effOiTrend = Number((oiTrendBase + (deltaOiPct ? deltaOiPct * 1.5 : 0)).toFixed(2));
      const effLsrTrend = Number((lsrTrend5m + (deltaLsr ? deltaLsr * 15 : 0)).toFixed(2));
      const funding = __eqDeps.STATE.liveFundingMap[sym] ?? (0, __eqDeps.lastVal)(raw.funding_rate, null);
      const isExhausted = rsi5m > 74 || rsi15m > 76 || (funding !== null && funding >= 0.00045);

      // Candidata a Sniper v3.5 (Compressão/Caixa + Limpeza de LSR + Força vs BTC retomando)
      const isSniperCandidate = !isExhausted &&
        (maxRange >= 3 || (effLsrTrend < -1.5 && expBtc1h > 0)) &&
        (effLsrTrend < 0 || lsrTrend4h < -5) &&
        (isBtc ? exp1m >= -0.5 : (expBtc5m > 0 || expBtc1m > 0 || expBtc1h > 2));

      // 4 Pilares da Ignição Pura (0–100)
      const p1 = Math.min(25, (effOiTrend > 0.3 ? 16 : effOiTrend > 0 ? 10 : 3) + (effOiTrend > 2.0 ? 6 : 0) + (oiTrend4h > 2 ? 3 : 0));
      const p2 = Math.min(25, (effLsrTrend < -0.3 ? 16 : effLsrTrend < 0 ? 10 : 3) + (effLsrTrend < -2.5 ? 6 : 0) + (lsrCurr !== null && lsrCurr < 1.35 ? 3 : 0));
      const p3 = Math.min(25, (maxTrdLvl >= 2 ? 12 : maxTrdLvl >= 1 ? 7 : 0) + (tpsRatio >= 1.8 ? 10 : tpsRatio >= 1.30 ? 6 : 2) + (maxRange >= 4 ? 3 : 0));
      let p4 = (exp5m > 0 || exp1m > 0.5 ? 10 : 0) + ((isBtc ? exp15m > 0 : (expBtc5m > 0 || expBtc1m > 0.4)) ? 10 : 0) + ((isBtc ? exp5m > 2 : expBtc1h > 0) ? 5 : 0);
      if (isExhausted) p4 = Math.max(0, p4 - 16);
      p4 = Math.min(25, p4);

      const ignitionLong = Math.round(p1 + p2 + p3 + p4);

      let flushShort = 15;
      if (exp5m < 0 && (isBtc || expBtc5m < 0)) flushShort += 24;
      if (effOiTrend < -0.8 && (lsrCurr || 0) >= 1.85) flushShort += 25;
      if (effLsrTrend > 0.4 && exp5m < 0) flushShort += 14;
      if (tpsRatio >= 1.35 || maxTrdLvl >= 1) flushShort += 14;
      if (rsi5m < 26 || rsi1m < 24) flushShort -= 18;
      flushShort = Math.round(Math.max(5, Math.min(98, flushShort)));

      return {
        symbol: sym,
        isBtc,
        price,
        chg1D,
        tps1m: Number(tps1m.toFixed(1)),
        tpsRatio,
        maxTrdLvl,
        oiCurr,
        effOiTrend,
        deltaOiPct,
        lsrCurr: lsrCurr !== null ? Number(lsrCurr.toFixed(2)) : null,
        effLsrTrend,
        exp5m: Number(exp5m.toFixed(1)),
        expBtc5m: Number(expBtc5m.toFixed(1)),
        expBtc1h: Number(expBtc1h.toFixed(1)),
        rsi5m: Number(rsi5m.toFixed(0)),
        rsi15m: Number(rsi15m.toFixed(0)),
        maxRange,
        funding,
        isExhausted,
        isSniperCandidate,
        pillars: { p1, p2, p3, p4 },
        ignitionLong,
        flushShort,
        bestScore: Math.max(ignitionLong, flushShort)
      };
    }

async function readSnapshotsFromTerminalIndexedDB() {
      return new Promise((resolve) => {
        if (!window.indexedDB) return resolve([]);
        try {
          const req = indexedDB.open(__eqDeps.TERMINAL_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
          };
          req.onsuccess = () => {
            try {
              const db = req.result;
              if (!db.objectStoreNames.contains('snapshots')) return resolve([]);
              const tx = db.transaction('snapshots', 'readonly');
              const g = tx.objectStore('snapshots').getAll();
              g.onsuccess = () => resolve((g.result || []).sort((a, b) => b.ts - a.ts));
              g.onerror = () => resolve([]);
            } catch (_) { resolve([]); }
          };
          req.onerror = () => resolve([]);
        } catch (_) { resolve([]); }
      });
    }

    return { syncCapitalFromPaperBot, cleanSeries, lastVal, salvageBrokenJson, scoreScannerAsset, readSnapshotsFromTerminalIndexedDB };
  };
})(window);

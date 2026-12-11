(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestData = function (__eqDeps) {

    const EXTRA_META_KEYS = new Set([
      'coins', 'data', 'symbols', 'matrix', 'stagessummary', 'stagescatalog',
      'sessionticks', 'coincount', 'format', 'ts', 'updatediso', 'updatedat'
    ]);

    function syncRiskSummaryBar() {
      const lev = Number(document.getElementById('sel-leverage')?.value) || 10;
      const stVal = document.getElementById('sel-stop-mode')?.value || 'MARGIN_100';
      const beVal = Number(document.getElementById('sel-be-trigger')?.value ?? 5);

      __eqDeps.STATE.leverage = lev;
      if (stVal.startsWith('FIXED_')) {
        __eqDeps.STATE.stopMode = 'FIXED_PCT';
        __eqDeps.STATE.stopFixedPct = Number(stVal.split('_')[1]) || 5;
      } else {
        __eqDeps.STATE.stopMode = stVal;
      }
      __eqDeps.STATE.beTriggerPct = beVal;

      const stopDesc = __eqDeps.STATE.stopMode === 'MARGIN_100'
        ? `Stop 100% (-${(100 / lev).toFixed(1)}% preço)`
        : __eqDeps.STATE.stopMode === 'FIXED_PCT'
          ? `Stop Fixo -${__eqDeps.STATE.stopFixedPct}%`
          : 'Stop Estrutural';
      const beDesc = beVal > 0 ? `0x0 em +${beVal}%` : beVal === 0 ? 'BE em Liq1' : 'Sem BE';

      const sumEl = document.getElementById('active-risk-summary');
      if (sumEl) sumEl.textContent = `${lev}x · ${stopDesc} · ${beDesc}`;
      const kTitle = document.getElementById('kpi-net-title');
      if (kTitle) kTitle.textContent = lev > 1 ? `Retorno ROE (${lev}x)` : 'Retorno Líq. Soma';
    }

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

    function unpackMatrixIfPresent(parsed) {
      if (!parsed?.matrix) return null;
      if (typeof root.EncryptosCloudSync?.unpackMatrix500 === 'function') {
        return root.EncryptosCloudSync.unpackMatrix500(parsed.matrix, parsed.coins || parsed.data);
      }
      const cols = Array.isArray(parsed.matrix.cols) ? parsed.matrix.cols : null;
      const rows = parsed.matrix.rows;
      if (!cols || !rows || typeof rows !== 'object') return null;

      const idx = {};
      for (let i = 0; i < cols.length; i++) idx[cols[i]] = i;
      const g = (arr, k, fb = 0) => {
        const p = idx[k];
        if (p === undefined || p >= arr.length) return fb;
        const n = Number(arr[p]);
        return Number.isFinite(n) ? n : fb;
      };

      const curated = (parsed.coins && typeof parsed.coins === 'object') ? parsed.coins : {};
      const out = {};
      for (const [sym, arr] of Object.entries(rows)) {
        if (!Array.isArray(arr) || !arr.length) continue;
        const p = g(arr, 'p', 0);
        if (p <= 0) continue;
        out[sym] = {
          ...(curated[sym] && typeof curated[sym] === 'object' ? curated[sym] : {}),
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
          __tpsRatio: g(arr, 'tpsR', 1),
          __stage: g(arr, 'stg', 0),
          __stageScore: g(arr, 'stgSc', 0),
          __session: {
            hEb: g(arr, 'hEb', 0),
            pkEb: g(arr, 'pkEb', 0),
            hOi: g(arr, 'hOi', 0),
            hRng: g(arr, 'hRng', 0),
            hHft: g(arr, 'hHft', 0),
            cooled: Boolean(g(arr, 'cool', 0))
          }
        };
      }
      return Object.keys(out).length ? out : null;
    }

    function scoreScannerAsset(sym, raw, prevSummary) {
      const pSeries = (0, __eqDeps.cleanSeries)(raw['price:1m'] ?? raw.price ?? raw['price:5m']);
      const price = pSeries.length ? pSeries[pSeries.length - 1] : 0;
      if (!Number.isFinite(price) || price <= 0) return null;

      const isBtc = sym === 'BTCUSDT';
      const chg1D = (0, __eqDeps.lastVal)(raw['price_change:1D'] ?? raw.price_change_24h, 0);
      const tpsSeries = (0, __eqDeps.cleanSeries)(raw['trades_second:1m'] ?? raw.trades_second);
      const tps1m = tpsSeries.length ? tpsSeries[tpsSeries.length - 1] : 0;
      const tps30m = (0, __eqDeps.lastVal)(raw['trades_second:30m'], null);
      const tps5m = (0, __eqDeps.lastVal)(raw['trades_second:5m'], null);

      let tpsBase = 1;
      let tpsRatio = null;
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
        } else if (Number.isFinite(raw.__tpsRatio) && raw.__tpsRatio > 0) {
          tpsRatio = Number(raw.__tpsRatio.toFixed(2));
        } else {
          tpsBase = Math.max(0.4, tps1m || 1);
        }
      }

      if (tpsRatio === null) {
        tpsRatio = Number((tps1m / Math.max(0.25, tpsBase)).toFixed(2));
      }

      const maxTrdLvl = Math.max(
        (0, __eqDeps.lastVal)(raw['trades_level:1m'], 0),
        (0, __eqDeps.lastVal)(raw['trades_level:5m'], 0),
        (0, __eqDeps.lastVal)(raw['trades_level:15m'], 0)
      );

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

      const deltaOiPct = (prevSummary?.oiCurr && oiCurr)
        ? Number((((oiCurr - prevSummary.oiCurr) / Math.abs(prevSummary.oiCurr)) * 100).toFixed(2))
        : null;
      const deltaLsr = (prevSummary?.lsrCurr && lsrCurr)
        ? Number((lsrCurr - prevSummary.lsrCurr).toFixed(3))
        : null;
      const effOiTrend = Number((oiTrendBase + (deltaOiPct ? deltaOiPct * 1.5 : 0)).toFixed(2));
      const effLsrTrend = Number((lsrTrend5m + (deltaLsr ? deltaLsr * 15 : 0)).toFixed(2));
      const funding = __eqDeps.STATE.liveFundingMap[sym] ?? (0, __eqDeps.lastVal)(raw.funding_rate, null);
      const isExhausted = rsi5m > 74 || rsi15m > 76 || (funding !== null && funding >= 0.00045);

      const isSniperCandidate = !isExhausted &&
        (maxRange >= 3 || (effLsrTrend < -1.5 && expBtc1h > 0)) &&
        (effLsrTrend < 0 || lsrTrend4h < -5) &&
        (isBtc ? exp1m >= -0.5 : (expBtc5m > 0 || expBtc1m > 0 || expBtc1h > 2));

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
        stage: Number.isFinite(raw.__stage) ? raw.__stage : 0,
        stageScore: Number.isFinite(raw.__stageScore) ? raw.__stageScore : ignitionLong,
        session: (raw.__session && typeof raw.__session === 'object') ? raw.__session : null,
        pillars: { p1, p2, p3, p4 },
        ignitionLong,
        flushShort,
        bestScore: Math.max(ignitionLong, flushShort)
      };
    }

    async function readSnapshotsFromTerminalIndexedDB() {
      return new Promise((resolve) => {
        if (!root.indexedDB) return resolve([]);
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

    function ingestScannerPayload(rawInput, sourceLabel = 'eAssets Scanner', opts = {}) {
      if (!rawInput) return false;
      const isSilentCloudTick = Boolean(
        !opts.manual &&
        __eqDeps.STATE.scannerAssets.length > 0 &&
        /(Nuvem|Cloud|☁️|Radar)/i.test(String(sourceLabel || ''))
      );

      let parsed = null;
      if (typeof rawInput === 'string') {
        const trimmed = rawInput.trim();
        if (trimmed.length < 20) return false;
        try {
          parsed = JSON.parse(trimmed);
        } catch (_) {
          if (root.EncryptosBacktestEngine?.parseTimelineRawText) {
            const tlRows = root.EncryptosBacktestEngine.parseTimelineRawText(trimmed);
            if (tlRows.length > 0) {
              const symInp = document.getElementById('symbols-input');
              const firstSym = (0, __eqDeps.normSym)(symInp?.value.split(',')[0] || 'BTCUSDT');
              __eqDeps.STATE.timelineMap = __eqDeps.STATE.timelineMap || {};
              __eqDeps.STATE.timelineMap[firstSym] = tlRows;
              if (symInp) symInp.value = firstSym;
              (0, __eqDeps.showToast)(`⚡ Timeline de ${firstSym} (${tlRows.length}m) acoplado!`, 'ok');
              return true;
            }
          }
          parsed = (0, __eqDeps.salvageBrokenJson)(trimmed);
        }
      } else if (typeof rawInput === 'object') {
        parsed = rawInput;
      }

      if (!parsed || typeof parsed !== 'object') return false;

      if (parsed.__timeline || Array.isArray(parsed.rows)) {
        const sym = (0, __eqDeps.normSym)(parsed.symbol || 'BTCUSDT');
        if (Array.isArray(parsed.rows) && parsed.rows.length) {
          __eqDeps.STATE.timelineMap = __eqDeps.STATE.timelineMap || {};
          __eqDeps.STATE.timelineMap[sym] = parsed.rows;
          if (opts.manual) {
            const symInp = document.getElementById('symbols-input');
            if (symInp) symInp.value = sym;
            (0, __eqDeps.showToast)(`⚡ Timeline ${sym} (${parsed.rows.length}m) carregado p/ Backtest!`, 'ok');
          }
          return true;
        }
      }

      const unpackedMatrix = unpackMatrixIfPresent(parsed);
      const container = unpackedMatrix
        || ((parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) ? parsed.data : null)
        || ((parsed.coins && typeof parsed.coins === 'object' && !Array.isArray(parsed.coins)) ? parsed.coins : null)
        || ((parsed.symbols && typeof parsed.symbols === 'object' && !Array.isArray(parsed.symbols)) ? parsed.symbols : null)
        || parsed;

      if (Object.keys(__eqDeps.STATE.scannerBySym).length > 0) {
        const nextPrev = {};
        for (const [s, item] of Object.entries(__eqDeps.STATE.scannerBySym)) {
          if (item.oiCurr || item.lsrCurr) {
            nextPrev[s] = { oiCurr: item.oiCurr, lsrCurr: item.lsrCurr, price: item.price };
          }
        }
        if (Object.keys(nextPrev).length > 0) __eqDeps.STATE.prevSummaryMap = nextPrev;
      }

      const btcRef = container?.BTCUSDT || container?.btcusdt || __eqDeps.STATE.eassetsRawMap?.BTCUSDT || null;
      const list = [], bySym = {}, rawMap = {};

      for (const [k, v] of Object.entries(container || {})) {
        const lowKey = String(k || '').toLowerCase();
        if (__eqDeps.SKIP_META_KEYS?.has(lowKey) || EXTRA_META_KEYS.has(lowKey) || !v || typeof v !== 'object' || Array.isArray(v)) {
          continue;
        }
        const sym = (0, __eqDeps.normSym)(k);
        if (sym.length < 5) continue;

        let coinObj = v;
        if (btcRef && sym !== 'BTCUSDT' && v['exp_btc:5m'] === undefined && v['exp_btc:1m'] === undefined && v.exp_btc === undefined) {
          coinObj = { ...v };
          for (const tf of ['1m', '5m', '15m', '1h', '4h']) {
            const ae = (0, __eqDeps.lastVal)(v[`exp:${tf}`], null);
            const be = (0, __eqDeps.lastVal)(btcRef[`exp:${tf}`], null);
            if (ae !== null && be !== null && (ae !== 0 || be !== 0)) {
              coinObj[`exp_btc:${tf}`] = Number((ae - be).toFixed(2));
            }
          }
        }

        rawMap[sym] = coinObj;
        const scored = (0, __eqDeps.scoreScannerAsset)(sym, coinObj, __eqDeps.STATE.prevSummaryMap[sym]);
        if (scored) {
          list.push(scored);
          bySym[sym] = scored;
        }
      }

      if (!list.length) {
        if (!isSilentCloudTick) (0, __eqDeps.showToast)('Nenhuma moeda válida encontrada no JSON.', 'err');
        return false;
      }

      list.sort((a, b) => b.ignitionLong - a.ignitionLong);
      __eqDeps.STATE.eassetsRawMap = rawMap;
      __eqDeps.STATE.scannerAssets = list;
      __eqDeps.STATE.scannerBySym = bySym;
      __eqDeps.STATE.scannerSource = `${sourceLabel} (${list.length}m)`;

      (0, __eqDeps.updateScannerHeaderAndKpis)();
      if (opts.manual || (!__eqDeps.STATE.basketLocked && !__eqDeps.STATE.userEditedSymbols && !__eqDeps.STATE.running)) {
        (0, __eqDeps.applyScannerBucketToInput)(__eqDeps.STATE.activeBucket, false);
      } else {
        (0, __eqDeps.renderBasketPreviewChips)();
      }

      if (__eqDeps.STATE.results.length > 0 && !__eqDeps.STATE.running) {
        for (const r of __eqDeps.STATE.results) {
          if (bySym[r.symbol]) {
            r.scanner = bySym[r.symbol];
            r.lastPrice = bySym[r.symbol].price || r.lastPrice;
          }
        }
        (0, __eqDeps.renderBatchKpis)();
        (0, __eqDeps.renderResultsViews)();
      }

      if (!isSilentCloudTick) {
        (0, __eqDeps.showToast)(`✅ Scanner sincronizado: ${list.length} moedas!`, 'ok');
      }
      return true;
    }

    return {
      syncRiskSummaryBar,
      syncCapitalFromPaperBot,
      cleanSeries,
      lastVal,
      salvageBrokenJson,
      scoreScannerAsset,
      readSnapshotsFromTerminalIndexedDB,
      ingestScannerPayload
    };
  };
})(window);
(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalParser = function (__eqDeps) {

    const EXTRA_META_KEYS = new Set([
      'coins', 'data', 'symbols', 'matrix', 'stagessummary', 'stagescatalog',
      'sessionticks', 'coincount', 'format', 'ts', 'updatediso', 'updatedat'
    ]);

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

    function unpackMatrixIfPresent(rootObj) {
      const cols = Array.isArray(rootObj?.matrix?.cols) ? rootObj.matrix.cols : null;
      const rows = rootObj?.matrix?.rows;
      if (!cols || !rows || typeof rows !== 'object') return null;

      const idx = {};
      for (let i = 0; i < cols.length; i++) idx[cols[i]] = i;
      const g = (arr, k, fb = 0) => {
        const p = idx[k];
        if (p === undefined || p >= arr.length) return fb;
        const n = Number(arr[p]);
        return Number.isFinite(n) ? n : fb;
      };

      const curated = (rootObj.coins && typeof rootObj.coins === 'object') ? rootObj.coins : {};
      const out = {};
      for (const [sym, arr] of Object.entries(rows)) {
        if (!Array.isArray(arr) || !arr.length) continue;
        const p = g(arr, 'p', 0);
        if (p <= 0) continue;
        const tps1 = g(arr, 'tps1', 0);
        const tpsBase = Math.max(0.25, g(arr, 'tps30', 0) || g(arr, 'tps5', 0) || tps1 || 1);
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
          'trades_second:1m': [tpsBase, tpsBase, tpsBase, tpsBase, tps1],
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
      }
      return Object.keys(out).length ? out : null;
    }

    async function parseAndIngestRawText(rawText, sourceLabel = 'eAssets JSON', saveDb = true) {
      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 20) {
        (0, __eqDeps.showToast)('Conteúdo vazio ou curto demais para JSON.', 'error');
        return false;
      }

      const isSilentCloudTick = Boolean(
        !saveDb &&
        Array.isArray(__eqDeps.state?.validAssets) &&
        __eqDeps.state.validAssets.length > 0 &&
        String(sourceLabel || '').includes('☁️')
      );

      if (!isSilentCloudTick) {
        (0, __eqDeps.setProgress)(true, 'Decodificando JSON do eAssets...', 15);
        await new Promise((r) => setTimeout(r, 20));
      }

      let rootObj = null;
      let salvaged = false;
      try {
        rootObj = JSON.parse(rawText.trim());
      } catch (_) {
        salvaged = true;
        rootObj = (0, __eqDeps.salvageBrokenJson)(rawText.trim());
      }

      const unpackedMatrix = unpackMatrixIfPresent(rootObj);
      const container = unpackedMatrix
        || ((rootObj?.data && typeof rootObj.data === 'object' && !Array.isArray(rootObj.data)) ? rootObj.data : null)
        || ((rootObj?.coins && typeof rootObj.coins === 'object' && !Array.isArray(rootObj.coins)) ? rootObj.coins : null)
        || ((rootObj?.symbols && typeof rootObj.symbols === 'object' && !Array.isArray(rootObj.symbols)) ? rootObj.symbols : null)
        || rootObj;

      if (!container || typeof container !== 'object') {
        if (!isSilentCloudTick) (0, __eqDeps.setProgress)(false);
        (0, __eqDeps.showToast)('Formato JSON não reconhecido.', 'error');
        return false;
      }

      const prevList = await (0, __eqDeps.listSnapshotsFromDb)();
      if (prevList.length && prevList[0].summaryMap) {
        __eqDeps.state.prevSymbolMap = prevList[0].summaryMap;
        document.getElementById('deltaBadgeHeader')?.classList.remove('hidden');
      }

      const entries = Object.entries(container);
      const valid = [];
      const assetMap = {};
      const rawMap = {};
      const newSummaryMap = {};

      for (let i = 0; i < entries.length; i++) {
        if (!isSilentCloudTick && i % 60 === 0) {
          (0, __eqDeps.setProgress)(true, `Calculando 4 Pilares (${i}/${entries.length})...`, 20 + (i / Math.max(1, entries.length)) * 75);
          await new Promise((r) => setTimeout(r, 0));
        }
        const [k, v] = entries[i];
        const lowKey = String(k || '').toLowerCase();
        if (__eqDeps.SKIP_META_KEYS?.has(lowKey) || EXTRA_META_KEYS.has(lowKey) || !v || typeof v !== 'object' || Array.isArray(v)) {
          continue;
        }
        const sym = (0, __eqDeps.normSym)(k);
        if (sym.length < 5) continue;
        rawMap[sym] = v;
        const scored = (0, __eqDeps.scoreAssetFourPillars)(sym, v, __eqDeps.state.prevSymbolMap[sym]);
        if (scored) {
          if (Number.isFinite(v.__stage)) scored.stage = v.__stage;
          if (Number.isFinite(v.__stageScore)) scored.stageScore = v.__stageScore;
          if (v.__session && typeof v.__session === 'object') scored.session = v.__session;
          valid.push(scored);
          assetMap[sym] = scored;
          newSummaryMap[sym] = { price: scored.price, oiCurr: scored.oiCurr, lsrCurr: scored.lsrCurr };
        }
      }

      if (!isSilentCloudTick) (0, __eqDeps.setProgress)(false);

      if (!valid.length) {
        if (!isSilentCloudTick) {
          (0, __eqDeps.showToast)('Nenhuma moeda com preço válido encontrada neste arquivo.', 'error');
        }
        return false;
      }

      valid.sort((a, b) => b.bestScore - a.bestScore);
      __eqDeps.state.validAssets = valid;
      __eqDeps.state.assetMap = assetMap;
      __eqDeps.state.rawSymbolsMap = rawMap;
      __eqDeps.state.snapshotSource = sourceLabel + (salvaged ? ' (Recuperado)' : '');

      if (!assetMap[__eqDeps.state.selectedSymbol]) {
        __eqDeps.state.selectedSymbol = valid.find((x) => !x.isBtc)?.symbol || valid[0].symbol;
      }

      if (saveDb) {
        __eqDeps.state.snapshotId = await (0, __eqDeps.saveSnapshotToDb)(sourceLabel, rawText, newSummaryMap, valid.length);
      }

      (0, __eqDeps.updateHeaderAndBtcRegime)();
      (0, __eqDeps.renderTop10AndHfView)();
      (0, __eqDeps.renderScannerView)();
      (0, __eqDeps.renderReportView)();
      (0, __eqDeps.connectLiveWebSocket)();

      if (!isSilentCloudTick) {
        (0, __eqDeps.showToast)(`✅ ${valid.length} moedas processadas (${__eqDeps.state.snapshotSource})!`, 'success');
      }
      return true;
    }

    return { cleanSeries, lastVal, salvageBrokenJson, parseAndIngestRawText };
  };
})(window);
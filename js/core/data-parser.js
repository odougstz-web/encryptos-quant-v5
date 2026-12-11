(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalParser = function (__eqDeps) {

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

async function parseAndIngestRawText(rawText, sourceLabel = 'eAssets JSON', saveDb = true) {
      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 20) {
        (0, __eqDeps.showToast)('Conteúdo vazio ou curto demais para JSON.', 'error');
        return false;
      }

      (0, __eqDeps.setProgress)(true, 'Decodificando JSON do eAssets...', 15);
      await new Promise((r) => setTimeout(r, 20));

      let rootObj = null;
      let salvaged = false;
      try {
        rootObj = JSON.parse(rawText.trim());
      } catch (_) {
        salvaged = true;
        rootObj = (0, __eqDeps.salvageBrokenJson)(rawText.trim());
      }

      const container = (rootObj?.data && typeof rootObj.data === 'object' && !Array.isArray(rootObj.data))
        ? rootObj.data
        : (rootObj?.symbols && typeof rootObj.symbols === 'object' && !Array.isArray(rootObj.symbols))
          ? rootObj.symbols
          : rootObj;

      if (!container || typeof container !== 'object') {
        (0, __eqDeps.setProgress)(false);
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
        if (i % 60 === 0) {
          (0, __eqDeps.setProgress)(true, `Calculando 4 Pilares (${i}/${entries.length})...`, 20 + (i / Math.max(1, entries.length)) * 75);
          await new Promise((r) => setTimeout(r, 0));
        }
        const [k, v] = entries[i];
        if (__eqDeps.SKIP_META_KEYS.has(k.toLowerCase()) || !v || typeof v !== 'object') continue;
        const sym = (0, __eqDeps.normSym)(k);
        if (sym.length < 5) continue;
        rawMap[sym] = v;
        const scored = (0, __eqDeps.scoreAssetFourPillars)(sym, v, __eqDeps.state.prevSymbolMap[sym]);
        if (scored) {
          valid.push(scored);
          assetMap[sym] = scored;
          newSummaryMap[sym] = { price: scored.price, oiCurr: scored.oiCurr, lsrCurr: scored.lsrCurr };
        }
      }

      (0, __eqDeps.setProgress)(false);

      if (!valid.length) {
        (0, __eqDeps.showToast)('Nenhuma moeda com preço válido encontrada neste arquivo.', 'error');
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
      (0, __eqDeps.showToast)(`✅ ${valid.length} moedas processadas (${__eqDeps.state.snapshotSource})!`, 'success');
      return true;
    }

    return { cleanSeries, lastVal, salvageBrokenJson, parseAndIngestRawText };
  };
})(window);

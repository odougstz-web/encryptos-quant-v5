(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyData2 = function (__eqDeps) {

function ingestScannerPayload(rawInput, sourceLabel = 'eAssets Scanner', opts = {}) {
      if (!rawInput) return false;
      const isSilentCloudTick = Boolean(
        !opts.manual &&
        __eqDeps.STATE.scannerAssets.length > 0 &&
        String(sourceLabel || '').includes('Nuvem')
      );

      let parsed = null;
      if (typeof rawInput === 'string') {
        const trimmed = rawInput.trim();
        if (trimmed.length < 20) return false;
        try {
          parsed = JSON.parse(trimmed);
        } catch (_) {
          if (window.EncryptosBacktestEngine?.parseTimelineRawText) {
            const tlRows = window.EncryptosBacktestEngine.parseTimelineRawText(trimmed);
            if (tlRows.length > 0) {
              const firstSym = (0, __eqDeps.normSym)(document.getElementById('symbols-input')?.value.split(',')[0] || 'BTCUSDT');
              __eqDeps.STATE.timelineMap[firstSym] = tlRows;
              document.getElementById('symbols-input').value = firstSym;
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
          __eqDeps.STATE.timelineMap[sym] = parsed.rows;
          if (opts.manual) {
            document.getElementById('symbols-input').value = sym;
            (0, __eqDeps.showToast)(`⚡ Timeline ${sym} (${parsed.rows.length}m) carregado p/ Backtest!`, 'ok');
          }
          return true;
        }
      }

      const container = (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data))
        ? parsed.data
        : (parsed.coins && typeof parsed.coins === 'object' && !Array.isArray(parsed.coins))
          ? parsed.coins
          : (parsed.symbols && typeof parsed.symbols === 'object' && !Array.isArray(parsed.symbols))
            ? parsed.symbols
            : parsed;

      // Guarda resumo anterior para cálculo contínuo de ΔOI e ΔLSR entre ticks de 15s
      if (Object.keys(__eqDeps.STATE.scannerBySym).length > 0) {
        const nextPrev = {};
        for (const [s, item] of Object.entries(__eqDeps.STATE.scannerBySym)) {
          if (item.oiCurr || item.lsrCurr) {
            nextPrev[s] = { oiCurr: item.oiCurr, lsrCurr: item.lsrCurr, price: item.price };
          }
        }
        if (Object.keys(nextPrev).length > 0) __eqDeps.STATE.prevSummaryMap = nextPrev;
      }

      const list = [];
      const bySym = {};
      const rawMap = {};

      for (const [k, v] of Object.entries(container || {})) {
        if (__eqDeps.SKIP_META_KEYS.has(k.toLowerCase()) || !v || typeof v !== 'object') continue;
        const sym = (0, __eqDeps.normSym)(k);
        if (sym.length < 5) continue;
        rawMap[sym] = v;
        const scored = (0, __eqDeps.scoreScannerAsset)(sym, v, __eqDeps.STATE.prevSummaryMap[sym]);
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

      // Atualiza a cesta de entrada somente se o usuário não tiver travado/editado ou se foi ação manual
      if (opts.manual || (!__eqDeps.STATE.basketLocked && !__eqDeps.STATE.userEditedSymbols && !__eqDeps.STATE.running)) {
        (0, __eqDeps.applyScannerBucketToInput)(__eqDeps.STATE.activeBucket, false);
      } else {
        (0, __eqDeps.renderBasketPreviewChips)();
      }

      // Se já houver resultados na tabela e não estiver rodando lote, hidrata as leituras live de TPS/Score nas linhas!
      if (__eqDeps.STATE.results.length > 0 && !__eqDeps.STATE.running) {
        let updatedAny = false;
        for (const r of __eqDeps.STATE.results) {
          if (bySym[r.symbol]) {
            r.scanner = bySym[r.symbol];
            r.lastPrice = bySym[r.symbol].price || r.lastPrice;
            updatedAny = true;
          }
        }
        if (updatedAny) {
          (0, __eqDeps.renderBatchKpis)();
          (0, __eqDeps.renderResultsViews)();
        }
      }

      if (!isSilentCloudTick) {
        (0, __eqDeps.showToast)(`✅ Scanner sincronizado: ${list.length} moedas prontas para Backtest!`, 'ok');
      }
      return true;
    }

    return { ingestScannerPayload };
  };
})(window);

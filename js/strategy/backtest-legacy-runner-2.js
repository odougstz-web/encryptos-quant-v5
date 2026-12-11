(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyRunner2 = function (__eqDeps) {

async function runBatchBacktest() {
      if (__eqDeps.STATE.running) return;
      const engine = window.EncryptosBacktestEngine;
      if (!engine) {
        (0, __eqDeps.showToast)('Motor de Backtest indisponível.', 'err');
        return;
      }

      const rawInput = document.getElementById('symbols-input')?.value || '';
      const symbols = Array.from(new Set(
        rawInput.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean).map(__eqDeps.normSym)
      )).slice(0, 60);

      if (!symbols.length) {
        (0, __eqDeps.showToast)('Informe ao menos 1 moeda para rodar o lote.', 'err');
        return;
      }

      __eqDeps.STATE.tf = document.getElementById('sel-tf')?.value || '15m';
      __eqDeps.STATE.limit = Number(document.getElementById('sel-limit')?.value) || 500;
      __eqDeps.STATE.mode = document.getElementById('sel-mode')?.value || 'IGNITION_LONG';
      __eqDeps.STATE.ruleLock = document.getElementById('sel-rule-lock')?.value || 'AUTO';
      __eqDeps.STATE.surfLock = document.getElementById('sel-surf-lock')?.value || 'AUTO';
      __eqDeps.STATE.capitalUsd = Math.max(50, Number(document.getElementById('inp-capital')?.value) || 10000);
      __eqDeps.STATE.concurrency = Math.max(1, Math.min(4, Number(document.getElementById('sel-concurrency')?.value) || 3));

      __eqDeps.STATE.running = true;
      __eqDeps.STATE.abortFlag = false;
      __eqDeps.STATE.results = [];
      __eqDeps.STATE.featuresBySym = {};
      __eqDeps.STATE.ctxBySym = {};
      __eqDeps.STATE.selectedCurveSym = null;
      __eqDeps.STATE.page = 1;

      document.getElementById('btn-start-batch')?.classList.add('opacity-50', 'pointer-events-none');
      document.getElementById('btn-stop-batch')?.classList.remove('hidden');
      const progBox = document.getElementById('batch-progress-box');
      const progLbl = document.getElementById('batch-progress-label');
      const progPct = document.getElementById('batch-progress-pct');
      const progBar = document.getElementById('batch-progress-bar');
      progBox?.classList.remove('hidden');

      const startedMs = Date.now();

      try {
        progLbl.textContent = `Carregando referência mestre BTCUSDT (${__eqDeps.STATE.tf.toUpperCase()})...`;
        progPct.textContent = '4%';
        progBar.style.width = '4%';

        const [btcRaw] = await Promise.all([
          (0, __eqDeps.fetchJson)(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=${__eqDeps.STATE.tf}&limit=${__eqDeps.STATE.limit}`),
          Object.keys(__eqDeps.STATE.liveFundingMap).length ? Promise.resolve() : (0, __eqDeps.syncLiveFundingMap)()
        ]);
        const btcCandles = Array.isArray(btcRaw) ? btcRaw.map(__eqDeps.mapKline) : [];
        if (btcCandles.length) {
          document.getElementById('btc-price-pill').textContent = '$' + (0, __eqDeps.fmtPrice)(btcCandles[btcCandles.length - 1].close);
        }

        const periodMap = { '1m': '5m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d' };
        const derivPeriod = periodMap[__eqDeps.STATE.tf] || '15m';
        const savedDna = typeof engine.loadSavedDnaSpecs === 'function' ? engine.loadSavedDnaSpecs() : [];

        let completed = 0;
        for (let offset = 0; offset < symbols.length; offset += __eqDeps.STATE.concurrency) {
          if (__eqDeps.STATE.abortFlag) break;
          const chunk = symbols.slice(offset, offset + __eqDeps.STATE.concurrency);
          const pct = Math.round((Math.min(symbols.length, offset + chunk.length) / symbols.length) * 100);
          progLbl.textContent = `Turbo ${__eqDeps.STATE.concurrency}x: [${chunk.join(', ')}] (${Math.min(symbols.length, offset + chunk.length)}/${symbols.length})...`;
          progPct.textContent = `${pct}%`;
          progBar.style.width = `${pct}%`;

          const chunkResults = await Promise.all(
            chunk.map((sym) => (0, __eqDeps.evaluateSingleSymbolInBatch)(sym, btcRaw, btcCandles, derivPeriod, savedDna).catch(() => null))
          );

          for (const item of chunkResults) {
            completed++;
            if (item) __eqDeps.STATE.results.push(item);
          }

          (0, __eqDeps.renderBatchKpis)();
          (0, __eqDeps.renderEquityCurveCanvas)();
          (0, __eqDeps.renderResultsViews)();
          await new Promise((r) => setTimeout(r, 0));
        }

        const elapsedSec = ((Date.now() - startedMs) / 1000).toFixed(1);
        if (__eqDeps.STATE.results.length) {
          (0, __eqDeps.showToast)(`✅ Lote concluído em ${elapsedSec}s: ${__eqDeps.STATE.results.length} moedas avaliadas!`, 'ok');
        } else {
          (0, __eqDeps.showToast)('Nenhum par retornou histórico suficiente.', 'err');
        }
      } finally {
        __eqDeps.STATE.running = false;
        document.getElementById('btn-start-batch')?.classList.remove('opacity-50', 'pointer-events-none');
        document.getElementById('btn-stop-batch')?.classList.add('hidden');
        setTimeout(() => progBox?.classList.add('hidden'), 850);
      }
    }

    return { runBatchBacktest };
  };
})(window);

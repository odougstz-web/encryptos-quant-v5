(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyScanner = function (__eqDeps) {

function updateScannerHeaderAndKpis() {
      const easPill = document.getElementById('eas-count-pill');
      if (easPill) easPill.textContent = `(${__eqDeps.STATE.scannerAssets.length})`;
      const srcLbl = document.getElementById('scanner-source-label');
      if (srcLbl) srcLbl.textContent = `📡 Fonte Ativa: ${__eqDeps.STATE.scannerSource}`;

      const alts = __eqDeps.STATE.scannerAssets.filter((a) => !a.isBtc);
      document.getElementById('scan-kpi-ignition').textContent = String(alts.filter((a) => a.ignitionLong >= 68 && !a.isExhausted).length);
      document.getElementById('scan-kpi-range').textContent = String(alts.filter((a) => a.maxRange >= 4).length);
      document.getElementById('scan-kpi-hf').textContent = String(alts.filter((a) => a.tpsRatio >= 1.30 || a.maxTrdLvl >= 1).length);
      document.getElementById('scan-kpi-oilsr').textContent = String(alts.filter((a) => a.effOiTrend > 0.15 && a.effLsrTrend < -0.15).length);

      const btc = __eqDeps.STATE.scannerBySym['BTCUSDT'];
      if (btc) {
        document.getElementById('btc-price-pill').textContent = '$' + (0, __eqDeps.fmtPrice)(btc.price);
        const bull = btc.exp5m >= 0 && btc.effOiTrend >= 0;
        const bear = btc.exp5m < -1.5 && btc.effOiTrend < -1.0;
        const bEl = document.getElementById('btc-regime-pill');
        bEl.textContent = bull ? 'FAVORÁVEL ALTS' : bear ? 'PRESSÃO VENDA' : 'LATERAL / CAUSA';
        bEl.className = `px-1.5 py-0.5 rounded text-[10px] font-bold ${bull ? 'bg-[#00d992]/15 text-[#00d992]' : bear ? 'bg-[#ff4d6d]/15 text-[#ff4d6d]' : 'bg-[#f5b700]/15 text-[#f5b700]'}`;
      }
    }

function renderBasketPreviewChips() {
      const box = document.getElementById('basket-preview-chips');
      if (!box) return;
      if (!__eqDeps.STATE.scannerAssets.length) {
        box.classList.add('hidden');
        return;
      }
      const syms = (document.getElementById('symbols-input')?.value || '')
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map(__eqDeps.normSym)
        .slice(0, 18);

      const items = syms.map((s) => __eqDeps.STATE.scannerBySym[s]).filter(Boolean);
      if (!items.length) {
        box.classList.add('hidden');
        return;
      }

      box.classList.remove('hidden');
      box.innerHTML = `<span class="shrink-0 text-[#7c8b9e] mr-1">Prévia Live:</span>` + items.map((a) => {
        const col = a.ignitionLong >= 70 ? 'border-[#00d992]/50 text-[#00d992] bg-[#00d992]/10' : a.maxRange >= 4 ? 'border-[#f5b700]/50 text-[#f5b700] bg-[#f5b700]/10' : 'border-terminal-800 text-[#edf2f7] bg-terminal-950';
        return `<a href="./chart.html?symbol=${a.symbol}" class="shrink-0 px-2 py-0.5 rounded-lg border ${col} hover:opacity-90 transition"><strong>${a.symbol.replace('USDT', '')}</strong> ${a.ignitionLong}pts${a.maxRange >= 4 ? ` · R${a.maxRange}` : ''}</a>`;
      }).join('');
    }

function applyScannerBucketToInput(bucketKey, notify = true) {
      __eqDeps.STATE.activeBucket = bucketKey;
      if (notify) __eqDeps.STATE.userEditedSymbols = false;

      document.querySelectorAll('.bucket-pill').forEach((btn) => {
        const on = btn.getAttribute('data-bucket') === bucketKey;
        btn.className = on
          ? 'bucket-pill shrink-0 px-3 py-1.5 rounded-xl border bg-[#00d992]/15 text-[#00d992] border-[#00d992]/40 font-bold'
          : 'bucket-pill shrink-0 px-3 py-1.5 rounded-xl border bg-terminal-950 text-[#7c8b9e] border-terminal-800 hover:text-white font-semibold';
      });

      const batchMax = Number(document.getElementById('sel-batch-size')?.value) || 20;

      if (!__eqDeps.STATE.scannerAssets.length) {
        const defaultPools = {
          sniperSweep: ['SOLUSDT', 'SUIUSDT', 'CKBUSDT', 'INJUSDT', 'NEARUSDT', 'LINKUSDT', 'AVAXUSDT', 'TIAUSDT', 'SEIUSDT', 'FETUSDT', 'XRPUSDT', 'DOGEUSDT'],
          ignition: ['SOLUSDT', 'SUIUSDT', 'INJUSDT', 'NEARUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOGEUSDT', 'XRPUSDT', 'BNBUSDT', 'ETHUSDT', 'BTCUSDT', 'CKBUSDT'],
          rangeBox: ['CKBUSDT', 'STRKUSDT', 'ARBUSDT', 'OPUSDT', 'TIAUSDT', 'APTUSDT', 'SEIUSDT', 'FETUSDT', 'RENDERUSDT', 'SUIUSDT', 'SOLUSDT', 'ADAUSDT'],
          hf: ['SOLUSDT', 'DOGEUSDT', '1000PEPEUSDT', 'SUIUSDT', 'XRPUSDT', 'WIFUSDT', 'ETHUSDT', 'BTCUSDT', 'AVAXUSDT', 'LINKUSDT', 'ORDIUSDT', 'ENAUSDT'],
          oiLsr: ['SUIUSDT', 'SOLUSDT', 'INJUSDT', 'AAVEUSDT', 'PENDLEUSDT', 'TAOUSDT', 'NEARUSDT', 'LINKUSDT', 'TONUSDT', 'BNBUSDT'],
          decoupled: ['SOLUSDT', 'SUIUSDT', 'TAOUSDT', 'PENDLEUSDT', 'AAVEUSDT', 'XRPUSDT', 'BNBUSDT', 'INJUSDT', 'TRXUSDT', 'BCHUSDT'],
          flush: ['ETHUSDT', '1000PEPEUSDT', 'WIFUSDT', 'DOGEUSDT', 'ARBUSDT', 'OPUSDT', 'GALAUSDT', 'SANDUSDT'],
          allScanner: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'SUIUSDT', 'LINKUSDT', 'AVAXUSDT', 'NEARUSDT', 'INJUSDT', 'ADAUSDT']
        };
        const pool = (defaultPools[bucketKey] || defaultPools.ignition).map(__eqDeps.normSym).slice(0, batchMax);
        document.getElementById('symbols-input').value = pool.join(', ');
        (0, __eqDeps.renderBasketPreviewChips)();
        if (notify) (0, __eqDeps.showToast)(`📡 Cesta base "${bucketKey}" (${pool.length} moedas). Conecte a ☁️ Nuvem p/ filtrar as 50 moedas ao vivo!`, 'info');
        return;
      }

      const alts = __eqDeps.STATE.scannerAssets.filter((a) => !a.isBtc);
      let filtered = [];
      if (bucketKey === 'sniperSweep') {
        filtered = alts.filter((a) => a.isSniperCandidate).sort((a, b) => (b.maxRange - a.maxRange) || (b.ignitionLong - a.ignitionLong));
      } else if (bucketKey === 'ignition') {
        filtered = alts.filter((a) => a.ignitionLong >= 68 && !a.isExhausted).sort((a, b) => b.ignitionLong - a.ignitionLong);
      } else if (bucketKey === 'rangeBox') {
        filtered = alts.filter((a) => a.maxRange >= 4 && !a.isExhausted).sort((a, b) => (b.maxRange - a.maxRange) || (b.ignitionLong - a.ignitionLong));
      } else if (bucketKey === 'hf') {
        filtered = alts.filter((a) => a.tpsRatio >= 1.30 || a.maxTrdLvl >= 1).sort((a, b) => (b.tpsRatio - a.tpsRatio) || (b.tps1m - a.tps1m));
      } else if (bucketKey === 'oiLsr') {
        filtered = alts.filter((a) => a.effOiTrend > 0.15 && a.effLsrTrend < -0.15).sort((a, b) => (b.effOiTrend - a.effOiTrend));
      } else if (bucketKey === 'decoupled') {
        filtered = alts.filter((a) => (a.expBtc5m > 0 || a.expBtc1h > 0) && !a.isExhausted).sort((a, b) => b.expBtc5m - a.expBtc5m);
      } else if (bucketKey === 'flush') {
        filtered = alts.filter((a) => a.flushShort >= 62).sort((a, b) => b.flushShort - a.flushShort);
        document.getElementById('sel-mode').value = 'IGNITION_BOTH';
      } else {
        filtered = [...alts].sort((a, b) => b.bestScore - a.bestScore);
      }

      if (!filtered.length) filtered = alts.slice(0, batchMax);
      const selectedSyms = filtered.slice(0, batchMax).map((a) => a.symbol);
      document.getElementById('symbols-input').value = selectedSyms.join(', ');
      (0, __eqDeps.renderBasketPreviewChips)();
      if (notify) (0, __eqDeps.showToast)(`🎯 ${selectedSyms.length} moedas filtradas do Scanner carregadas no lote!`, 'ok');
    }

    return { updateScannerHeaderAndKpis, renderBasketPreviewChips, applyScannerBucketToInput };
  };
})(window);

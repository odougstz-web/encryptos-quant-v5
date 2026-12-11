(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestEvents = function (__eqDeps) {

function bindEvents() {
      const verBadge = document.getElementById('engine-version-badge');
      if (verBadge && window.EncryptosBacktestEngine) verBadge.textContent = `v${window.EncryptosBacktestEngine.VERSION}`;

      ['sel-leverage', 'sel-stop-mode', 'sel-be-trigger'].forEach((id) => {
        document.getElementById(id)?.addEventListener('change', __eqDeps.syncRiskSummaryBar);
      });

      document.getElementById('btn-preset-10x-100-be5')?.addEventListener('click', () => {
        document.getElementById('sel-leverage').value = '10';
        document.getElementById('sel-stop-mode').value = 'MARGIN_100';
        document.getElementById('sel-be-trigger').value = '5';
        (0, __eqDeps.syncRiskSummaryBar)();
        (0, __eqDeps.showToast)('⚡ Preset ativado: 10x • Stop 100% Margem • 0 a 0 em +5%!', 'ok');
      });

      document.getElementById('btn-preset-conservative')?.addEventListener('click', () => {
        document.getElementById('sel-leverage').value = '1';
        document.getElementById('sel-stop-mode').value = 'STRUCTURAL';
        document.getElementById('sel-be-trigger').value = '0';
        (0, __eqDeps.syncRiskSummaryBar)();
        (0, __eqDeps.showToast)('🛡️ Preset ativado: 1x • Stop Estrutural • BE em Liq 1.', 'info');
      });

      document.getElementById('btn-cloud-sync')?.addEventListener('click', __eqDeps.handleCloudButtonClick);
      document.getElementById('btn-one-tap-paste')?.addEventListener('click', async () => {
        if (navigator.clipboard?.readText) {
          try {
            const txt = await navigator.clipboard.readText();
            if (txt && txt.trim().length > 40) { (0, __eqDeps.ingestScannerPayload)(txt, 'Clipboard', { manual: true }); return; }
          } catch (_) {}
        }
        document.getElementById('paste-modal')?.classList.remove('hidden');
      });
      document.getElementById('btn-close-paste')?.addEventListener('click', () => document.getElementById('paste-modal')?.classList.add('hidden'));
      document.getElementById('btn-apply-paste')?.addEventListener('click', () => {
        if ((0, __eqDeps.ingestScannerPayload)(document.getElementById('paste-textarea')?.value || '', 'Colagem', { manual: true })) {
          document.getElementById('paste-modal')?.classList.add('hidden');
        }
      });
      document.getElementById('btn-load-cloud-cache')?.addEventListener('click', async () => {
        if (await (0, __eqDeps.hydrateFromCloud15sOrIndexedDb)(true)) document.getElementById('paste-modal')?.classList.add('hidden');
      });
      document.getElementById('btn-load-idb-cache')?.addEventListener('click', async () => {
        const snaps = await (0, __eqDeps.readSnapshotsFromTerminalIndexedDB)();
        if (snaps.length && snaps[0].rawJson) { (0, __eqDeps.ingestScannerPayload)(snaps[0].rawJson, 'Cache Local', { manual: true }); document.getElementById('paste-modal')?.classList.add('hidden'); }
      });
      document.getElementById('scanner-file-input')?.addEventListener('change', async (ev) => {
        const file = ev?.target?.files?.[0];
        if (!file) return;
        try { (0, __eqDeps.ingestScannerPayload)(await file.text(), file.name, { manual: true }); } catch (_) {}
        ev.target.value = '';
      });

      document.getElementById('btn-open-vault')?.addEventListener('click', () => { (0, __eqDeps.renderVaultModalList)(); document.getElementById('vault-modal')?.classList.remove('hidden'); });
      document.getElementById('btn-close-vault')?.addEventListener('click', () => document.getElementById('vault-modal')?.classList.add('hidden'));
      document.getElementById('btn-copy-vault-json')?.addEventListener('click', () => { const j = window.EncryptosBacktestEngine?.exportVaultJson?.(); if (j) (0, __eqDeps.copyTextSafe)(j, '📋 Cofre copiado!'); });
      document.getElementById('btn-import-vault')?.addEventListener('click', () => {
        const res = window.EncryptosBacktestEngine?.importVaultJson?.(document.getElementById('vault-import-ta')?.value || '');
        if (res?.ok) { (0, __eqDeps.refreshVaultAndMasterUI)(); (0, __eqDeps.renderVaultModalList)(); (0, __eqDeps.showToast)(`✅ ${res.count} importada(s)!`, 'ok'); }
      });
      document.getElementById('vault-list-box')?.addEventListener('click', (ev) => {
        const p = ev.target.closest('[data-vault-pin]'), d = ev.target.closest('[data-vault-del]');
        if (p) { window.EncryptosBacktestEngine?.setGlobalPanelStrategy?.(p.getAttribute('data-vault-pin')); (0, __eqDeps.refreshVaultAndMasterUI)(); (0, __eqDeps.renderVaultModalList)(); }
        if (d) { window.EncryptosBacktestEngine?.deleteStrategyFromVault?.(d.getAttribute('data-vault-del')); (0, __eqDeps.refreshVaultAndMasterUI)(); (0, __eqDeps.renderVaultModalList)(); }
      });

      document.getElementById('chk-lock-basket')?.addEventListener('change', (ev) => { __eqDeps.STATE.basketLocked = Boolean(ev.target.checked); });
      document.getElementById('symbols-input')?.addEventListener('input', () => { __eqDeps.STATE.userEditedSymbols = true; (0, __eqDeps.renderBasketPreviewChips)(); });
      document.querySelectorAll('.scanner-kpi-card').forEach((c) => c.addEventListener('click', () => (0, __eqDeps.applyScannerBucketToInput)(c.getAttribute('data-scan-bucket'), true)));
      document.getElementById('scanner-bucket-bar')?.addEventListener('click', (ev) => { const p = ev.target.closest('[data-bucket]'); if (p) (0, __eqDeps.applyScannerBucketToInput)(p.getAttribute('data-bucket'), true); });
      document.getElementById('sel-batch-size')?.addEventListener('change', () => (0, __eqDeps.applyScannerBucketToInput)(__eqDeps.STATE.activeBucket, false));
      document.getElementById('btn-live-binance-top')?.addEventListener('click', __eqDeps.fetchBinanceLiveTopVolume);

      document.getElementById('btn-start-batch')?.addEventListener('click', __eqDeps.runBatchBacktest);
      document.getElementById('btn-stop-batch')?.addEventListener('click', () => { __eqDeps.STATE.abortFlag = true; });
      document.getElementById('btn-close-trades')?.addEventListener('click', () => document.getElementById('trades-modal')?.classList.add('hidden'));
      document.getElementById('btn-modal-refine-dna')?.addEventListener('click', __eqDeps.runDnaRefinementForActiveModalCoin);
      document.getElementById('btn-modal-pin-strat')?.addEventListener('click', () => {
        const item = __eqDeps.STATE.results.find((r) => r.symbol === __eqDeps.STATE.activeAuditSym);
        if (item) { window.EncryptosBacktestEngine?.setGlobalPanelStrategy?.(item.best, { symbol: item.symbol, tf: item.tf }); (0, __eqDeps.refreshVaultAndMasterUI)(); (0, __eqDeps.showToast)('🌐 Fixada como Mestre!', 'ok'); }
      });
      document.getElementById('btn-modal-send-order')?.addEventListener('click', () => { if (__eqDeps.STATE.activeAuditSym) (0, __eqDeps.sendOrderToPaperBotBridge)(__eqDeps.STATE.activeAuditSym); });
      document.getElementById('btn-export-ranking')?.addEventListener('click', __eqDeps.exportUnifiedRankingCsv);

      const eqCanvas = document.getElementById('equity-canvas');
      if (eqCanvas) {
        const onMove = (cx) => { if (__eqDeps.STATE.results.length) (0, __eqDeps.renderEquityCurveCanvas)(cx - eqCanvas.getBoundingClientRect().left); };
        eqCanvas.addEventListener('mousemove', (ev) => onMove(ev.clientX));
        eqCanvas.addEventListener('mouseleave', () => (0, __eqDeps.renderEquityCurveCanvas)(null));
        eqCanvas.addEventListener('touchmove', (ev) => { if (ev.touches?.[0]) onMove(ev.touches[0].clientX); }, { passive: true });
      }
      document.getElementById('btn-reset-curve')?.addEventListener('click', () => { __eqDeps.STATE.selectedCurveSym = null; (0, __eqDeps.renderEquityCurveCanvas)(); });
      document.getElementById('result-search-input')?.addEventListener('input', (ev) => { __eqDeps.STATE.searchQuery = ev.target.value || ''; __eqDeps.STATE.page = 1; (0, __eqDeps.renderResultsViews)(); });
      document.getElementById('sel-sort')?.addEventListener('change', (ev) => { __eqDeps.STATE.sortBy = ev.target.value; __eqDeps.STATE.page = 1; (0, __eqDeps.renderResultsViews)(); });
      document.getElementById('result-filter-bar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-rfilter]');
        if (!btn) return;
        __eqDeps.STATE.resultFilter = btn.getAttribute('data-rfilter');
        __eqDeps.STATE.page = 1;
        document.querySelectorAll('.res-filter-btn').forEach((b) => {
          b.className = b === btn
            ? 'res-filter-btn shrink-0 px-3 py-1.5 rounded-xl border bg-white text-[#050506] border-white font-extrabold'
            : 'res-filter-btn shrink-0 px-3 py-1.5 rounded-xl border bg-terminal-950 text-[#a1a1aa] border-terminal-800';
        });
        (0, __eqDeps.renderResultsViews)();
      });
      document.getElementById('btn-prev-page')?.addEventListener('click', () => { __eqDeps.STATE.page--; (0, __eqDeps.renderResultsViews)(); });
      document.getElementById('btn-next-page')?.addEventListener('click', () => { __eqDeps.STATE.page++; (0, __eqDeps.renderResultsViews)(); });

      const onAction = (ev) => {
        const c = ev.target.closest('[data-curve-sym]'), d = ev.target.closest('[data-dna-sym]'), a = ev.target.closest('[data-audit-sym]'), p = ev.target.closest('[data-pin-sym]'), o = ev.target.closest('[data-paper-sym]');
        if (c) { __eqDeps.STATE.selectedCurveSym = c.getAttribute('data-curve-sym'); document.getElementById('hdr-chart-link').href = `./chart.html?symbol=${__eqDeps.STATE.selectedCurveSym}`; (0, __eqDeps.renderEquityCurveCanvas)(); return; }
        if (d) { (0, __eqDeps.openTradeAuditModal)(d.getAttribute('data-dna-sym'), true); return; }
        if (a) { (0, __eqDeps.openTradeAuditModal)(a.getAttribute('data-audit-sym'), false); return; }
        if (p) { const it = __eqDeps.STATE.results.find((r) => r.symbol === p.getAttribute('data-pin-sym')); if (it) { window.EncryptosBacktestEngine?.setGlobalPanelStrategy?.(it.best, { symbol: it.symbol, tf: it.tf }); (0, __eqDeps.refreshVaultAndMasterUI)(); (0, __eqDeps.showToast)('🌐 Fixada como Mestre!', 'ok'); } return; }
        if (o) { (0, __eqDeps.sendOrderToPaperBotBridge)(o.getAttribute('data-paper-sym')); }
      };
      document.getElementById('results-desktop-tbody')?.addEventListener('click', onAction);
      document.getElementById('results-mobile-cards')?.addEventListener('click', onAction);
      document.getElementById('btn-unpin-master')?.addEventListener('click', () => { window.EncryptosBacktestEngine?.clearGlobalPanelStrategy?.(); (0, __eqDeps.refreshVaultAndMasterUI)(); });
      document.getElementById('btn-export-vault')?.addEventListener('click', () => { const j = window.EncryptosBacktestEngine?.exportVaultJson?.(); if (j) (0, __eqDeps.copyTextSafe)(j, '📋 Cofre copiado!'); });
      window.addEventListener('resize', () => (0, __eqDeps.renderEquityCurveCanvas)(null));
      window.onEAssetsSync = (raw, src) => (0, __eqDeps.ingestScannerPayload)(raw, src || '☁️ Nuvem Live', { manual: false });
      window.addEventListener('eq94:eassets-data', (ev) => { if (ev?.detail) (0, __eqDeps.ingestScannerPayload)(ev.detail, '☁️ Nuvem Live', { manual: false }); });
    }

async function boot() {
      (0, __eqDeps.syncCapitalFromPaperBot)();
      (0, __eqDeps.syncRiskSummaryBar)();
      (0, __eqDeps.bindEvents)();
      (0, __eqDeps.refreshVaultAndMasterUI)();
      (0, __eqDeps.renderEquityCurveCanvas)();
      (0, __eqDeps.renderResultsViews)();
      (0, __eqDeps.syncLiveFundingMap)();
      if (!(await (0, __eqDeps.hydrateFromCloud15sOrIndexedDb)(false))) {
        document.getElementById('scanner-source-label').textContent = 'Pronto • Cesta Base ou Top Giro Binance';
      }
    }

    return { bindEvents, boot };
  };
})(window);

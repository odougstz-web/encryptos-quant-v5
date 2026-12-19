(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyEvents = function (__eqDeps) {

function bindEvents() {
      const verBadge = document.getElementById('engine-version-badge');
      if (verBadge && window.EncryptosBacktestEngine) {
        verBadge.textContent = `Engine v${window.EncryptosBacktestEngine.VERSION}`;
      }

      document.getElementById('btn-cloud-sync')?.addEventListener('click', __eqDeps.handleCloudButtonClick);
      document.getElementById('btn-one-tap-paste')?.addEventListener('click', __eqDeps.handleOneTapPaste);
      document.getElementById('btn-close-paste')?.addEventListener('click', () => document.getElementById('paste-modal')?.classList.add('hidden'));
      document.getElementById('btn-apply-paste')?.addEventListener('click', () => {
        const val = document.getElementById('paste-textarea')?.value || '';
        if ((0, __eqDeps.ingestScannerPayload)(val, 'Colagem Manual', { manual: true })) {
          document.getElementById('paste-modal')?.classList.add('hidden');
        }
      });
      document.getElementById('btn-load-cloud-cache')?.addEventListener('click', async () => {
        const ok = await (0, __eqDeps.hydrateFromCloud15sOrIndexedDb)(true);
        if (ok) document.getElementById('paste-modal')?.classList.add('hidden');
      });
      document.getElementById('btn-load-idb-cache')?.addEventListener('click', async () => {
        const snaps = await (0, __eqDeps.readSnapshotsFromTerminalIndexedDB)();
        if (snaps.length && snaps[0].rawJson) {
          (0, __eqDeps.ingestScannerPayload)(snaps[0].rawJson, 'Cache IndexedDB', { manual: true });
          document.getElementById('paste-modal')?.classList.add('hidden');
        } else {
          (0, __eqDeps.showToast)('Nenhum snapshot no IndexedDB ainda.', 'info');
        }
      });
      document.getElementById('scanner-file-input')?.addEventListener('change', __eqDeps.handleFileSelect);

      // Cofre Modal
      document.getElementById('btn-open-vault')?.addEventListener('click', () => {
        (0, __eqDeps.renderVaultModalList)();
        document.getElementById('vault-modal')?.classList.remove('hidden');
      });
      document.getElementById('btn-close-vault')?.addEventListener('click', () => document.getElementById('vault-modal')?.classList.add('hidden'));
      document.getElementById('btn-copy-vault-json')?.addEventListener('click', () => {
        const json = window.EncryptosBacktestEngine?.exportVaultJson?.();
        if (json) (0, __eqDeps.copyTextSafe)(json, '📋 Cofre completo copiado em JSON!');
      });
      document.getElementById('btn-import-vault')?.addEventListener('click', () => {
        const raw = document.getElementById('vault-import-ta')?.value || '';
        const res = window.EncryptosBacktestEngine?.importVaultJson?.(raw);
        if (res?.ok) {
          document.getElementById('vault-import-ta').value = '';
          (0, __eqDeps.refreshVaultAndMasterUI)();
          (0, __eqDeps.renderVaultModalList)();
          (0, __eqDeps.showToast)(`✅ ${res.count} estratégia(s) importada(s) para o Cofre!`, 'ok');
        } else {
          (0, __eqDeps.showToast)('JSON do Cofre inválido.', 'err');
        }
      });
      document.getElementById('vault-list-box')?.addEventListener('click', (ev) => {
        const pinBtn = ev.target.closest('[data-vault-pin]');
        if (pinBtn) {
          window.EncryptosBacktestEngine?.setGlobalPanelStrategy?.(pinBtn.getAttribute('data-vault-pin'));
          (0, __eqDeps.refreshVaultAndMasterUI)();
          (0, __eqDeps.renderVaultModalList)();
          (0, __eqDeps.showToast)('🌐 Estratégia Mestre ativada para todo o Painel!', 'ok');
          return;
        }
        const delBtn = ev.target.closest('[data-vault-del]');
        if (delBtn) {
          window.EncryptosBacktestEngine?.deleteStrategyFromVault?.(delBtn.getAttribute('data-vault-del'));
          (0, __eqDeps.refreshVaultAndMasterUI)();
          (0, __eqDeps.renderVaultModalList)();
          (0, __eqDeps.showToast)('🗑️ Estratégia removida do Cofre.', 'info');
        }
      });

      // Controles da Cesta e Scanner
      document.getElementById('chk-lock-basket')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.basketLocked = Boolean(ev.target.checked);
        (0, __eqDeps.showToast)(__eqDeps.STATE.basketLocked ? '🔒 Cesta travada contra auto-atualização da Nuvem.' : '🔓 Cesta sincronizada com os filtros do Scanner.', 'info');
      });
      document.getElementById('symbols-input')?.addEventListener('input', () => {
        __eqDeps.STATE.userEditedSymbols = true;
        (0, __eqDeps.renderBasketPreviewChips)();
      });

      document.querySelectorAll('.scanner-kpi-card').forEach((card) => {
        card.addEventListener('click', () => (0, __eqDeps.applyScannerBucketToInput)(card.getAttribute('data-scan-bucket'), true));
      });
      document.getElementById('scanner-bucket-bar')?.addEventListener('click', (ev) => {
        const pill = ev.target.closest('[data-bucket]');
        if (pill) (0, __eqDeps.applyScannerBucketToInput)(pill.getAttribute('data-bucket'), true);
      });
      document.getElementById('sel-batch-size')?.addEventListener('change', () => (0, __eqDeps.applyScannerBucketToInput)(__eqDeps.STATE.activeBucket, false));
      document.getElementById('btn-live-binance-top')?.addEventListener('click', __eqDeps.fetchBinanceLiveTopVolume);
      document.getElementById('sel-concurrency')?.addEventListener('change', (ev) => {
        const v = Number(ev.target.value) || 3;
        const btn = document.getElementById('btn-start-batch');
        if (btn) btn.textContent = v > 1 ? `🚀 Rodar Backtest Turbo (${v}x)` : '🚀 Rodar Backtest Sequencial';
      });

      document.getElementById('btn-start-batch')?.addEventListener('click', __eqDeps.runBatchBacktest);
      document.getElementById('btn-stop-batch')?.addEventListener('click', () => { __eqDeps.STATE.abortFlag = true; });

      // Eventos do Modal de Auditoria + DNA
      document.getElementById('btn-close-trades')?.addEventListener('click', () => document.getElementById('trades-modal')?.classList.add('hidden'));
      document.getElementById('btn-modal-refine-dna')?.addEventListener('click', __eqDeps.runDnaRefinementForActiveModalCoin);
      document.getElementById('btn-modal-pin-strat')?.addEventListener('click', () => {
        const sym = __eqDeps.STATE.activeAuditSym;
        const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
        if (item && window.EncryptosBacktestEngine?.setGlobalPanelStrategy) {
          window.EncryptosBacktestEngine.setGlobalPanelStrategy(item.best, {
            symbol: sym,
            tf: item.tf,
            stats: item.best.stats,
            customName: `⭐ ${sym.replace('USDT', '')} (${item.tf}) · ${item.best.strategy.stopLabel}`
          });
          (0, __eqDeps.refreshVaultAndMasterUI)();
          (0, __eqDeps.showToast)(`🌐 Estratégia de ${sym} replicada para TODO o Painel!`, 'ok');
        }
      });
      document.getElementById('btn-modal-send-order')?.addEventListener('click', () => {
        if (__eqDeps.STATE.activeAuditSym) (0, __eqDeps.sendOrderToPaperBotBridge)(__eqDeps.STATE.activeAuditSym);
      });

      document.getElementById('btn-export-ranking')?.addEventListener('click', __eqDeps.exportUnifiedRankingCsv);
      document.getElementById('btn-export-trades')?.addEventListener('click', __eqDeps.exportAllBatchTradesCsv);

      // Inspeção Interativa na Curva de Patrimônio
      const eqCanvas = document.getElementById('equity-canvas');
      if (eqCanvas) {
        const onMove = (clientX) => {
          if (!__eqDeps.STATE.results.length) return;
          const r = eqCanvas.getBoundingClientRect();
          (0, __eqDeps.renderEquityCurveCanvas)(clientX - r.left);
        };
        eqCanvas.addEventListener('mousemove', (ev) => onMove(ev.clientX));
        eqCanvas.addEventListener('mouseleave', () => (0, __eqDeps.renderEquityCurveCanvas)(null));
        eqCanvas.addEventListener('touchmove', (ev) => {
          if (ev.touches?.[0]) onMove(ev.touches[0].clientX);
        }, { passive: true });
      }

      document.getElementById('btn-reset-curve')?.addEventListener('click', () => {
        __eqDeps.STATE.selectedCurveSym = null;
        (0, __eqDeps.renderEquityCurveCanvas)();
      });

      document.getElementById('result-search-input')?.addEventListener('input', (ev) => {
        __eqDeps.STATE.searchQuery = ev.target.value || '';
        __eqDeps.STATE.page = 1;
        (0, __eqDeps.renderResultsViews)();
      });

      document.getElementById('sel-sort')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.sortBy = ev.target.value;
        __eqDeps.STATE.page = 1;
        (0, __eqDeps.renderResultsViews)();
      });

      document.getElementById('result-filter-bar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-rfilter]');
        if (!btn) return;
        __eqDeps.STATE.resultFilter = btn.getAttribute('data-rfilter');
        __eqDeps.STATE.page = 1;
        document.querySelectorAll('.res-filter-btn').forEach((b) => {
          b.className = b === btn
            ? 'res-filter-btn shrink-0 px-3 py-1.5 rounded-xl border bg-[#00d992]/15 text-[#00d992] border-[#00d992]/40 font-bold'
            : 'res-filter-btn shrink-0 px-3 py-1.5 rounded-xl border bg-terminal-950 text-[#7c8b9e] border-terminal-800';
        });
        (0, __eqDeps.renderResultsViews)();
      });

      document.getElementById('btn-prev-page')?.addEventListener('click', () => { __eqDeps.STATE.page--; (0, __eqDeps.renderResultsViews)(); });
      document.getElementById('btn-next-page')?.addEventListener('click', () => { __eqDeps.STATE.page++; (0, __eqDeps.renderResultsViews)(); });

      const onResultAction = (ev) => {
        const curveBtn = ev.target.closest('[data-curve-sym]');
        if (curveBtn) {
          __eqDeps.STATE.selectedCurveSym = curveBtn.getAttribute('data-curve-sym');
          document.getElementById('hdr-chart-link').href = `./chart.html?symbol=${__eqDeps.STATE.selectedCurveSym}`;
          (0, __eqDeps.renderEquityCurveCanvas)();
          document.getElementById('equity-canvas')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        const dnaBtn = ev.target.closest('[data-dna-sym]');
        if (dnaBtn) {
          (0, __eqDeps.openTradeAuditModal)(dnaBtn.getAttribute('data-dna-sym'), true);
          return;
        }
        const auditBtn = ev.target.closest('[data-audit-sym]');
        if (auditBtn) { (0, __eqDeps.openTradeAuditModal)(auditBtn.getAttribute('data-audit-sym'), false); return; }

        const pinBtn = ev.target.closest('[data-pin-sym]');
        if (pinBtn && window.EncryptosBacktestEngine?.setGlobalPanelStrategy) {
          const sym = pinBtn.getAttribute('data-pin-sym');
          const item = __eqDeps.STATE.results.find((r) => r.symbol === sym);
          if (item && item.best) {
            window.EncryptosBacktestEngine.setGlobalPanelStrategy(item.best, {
              symbol: sym,
              tf: item.tf,
              stats: item.best.stats,
              customName: `⭐ ${sym.replace('USDT', '')} (${item.tf}) · ${item.best.strategy.stopLabel}`
            });
            (0, __eqDeps.refreshVaultAndMasterUI)();
            (0, __eqDeps.showToast)(`🌐 Estratégia de ${sym} salva no Cofre e replicada para TODO o Painel!`, 'ok');
          }
          return;
        }

        const paperBtn = ev.target.closest('[data-paper-sym]');
        if (paperBtn) { (0, __eqDeps.sendOrderToPaperBotBridge)(paperBtn.getAttribute('data-paper-sym')); }
      };

      document.getElementById('btn-unpin-master')?.addEventListener('click', () => {
        window.EncryptosBacktestEngine?.clearGlobalPanelStrategy?.();
        (0, __eqDeps.refreshVaultAndMasterUI)();
        (0, __eqDeps.showToast)('🔓 Estratégia Mestre desafixada — voltando ao modo Auto Campeã por moeda.', 'info');
      });

      document.getElementById('btn-export-vault')?.addEventListener('click', () => {
        const json = window.EncryptosBacktestEngine?.exportVaultJson?.();
        if (json) (0, __eqDeps.copyTextSafe)(json, '📋 Cofre de Estratégias copiado em JSON!');
      });

      window.addEventListener('eq:vault-updated', __eqDeps.refreshVaultAndMasterUI);
      window.addEventListener('eq:panel-master-changed', __eqDeps.refreshVaultAndMasterUI);

      document.getElementById('results-desktop-tbody')?.addEventListener('click', onResultAction);
      document.getElementById('results-mobile-cards')?.addEventListener('click', onResultAction);
      window.addEventListener('resize', () => (0, __eqDeps.renderEquityCurveCanvas)(null));

      // Ganchos oficiais para Alimentação Contínua da Nuvem 15s (js/core/cloud-sync.js) e AutoBridge
      window.onEAssetsSync = (raw, src) => (0, __eqDeps.ingestScannerPayload)(raw, src || '☁️ Nuvem Live 15s', { manual: false });
      window.__receiveEassetsPayload = (raw, src) => (0, __eqDeps.ingestScannerPayload)(raw, src || 'AutoBridge eAssets', { manual: false });
      window.addEventListener('eq94:eassets-data', (ev) => {
        if (ev?.detail) (0, __eqDeps.ingestScannerPayload)(ev.detail, ev.detail.fromCloud ? '☁️ Nuvem Live 15s' : 'AutoBridge v11', { manual: false });
      });
      window.addEventListener('eq94:timeline-data', (ev) => {
        const pk = ev?.detail;
        if (pk?.symbol && Array.isArray(pk.rows)) {
          __eqDeps.STATE.timelineMap[(0, __eqDeps.normSym)(pk.symbol)] = pk.rows;
          if (!pk.fromCloud) (0, __eqDeps.showToast)(`⚡ Timeline ${(0, __eqDeps.normSym)(pk.symbol)} (${pk.rows.length}m) acoplado!`, 'ok');
        }
      });
    }

async function boot() {
      (0, __eqDeps.syncCapitalFromPaperBot)();
      (0, __eqDeps.bindEvents)();
      (0, __eqDeps.refreshVaultAndMasterUI)();
      (0, __eqDeps.renderEquityCurveCanvas)();
      (0, __eqDeps.renderResultsViews)();
      (0, __eqDeps.syncLiveFundingMap)();

      const loaded = await (0, __eqDeps.hydrateFromCloud15sOrIndexedDb)(false);
      if (!loaded) {
        document.getElementById('scanner-source-label').textContent = '📡 Aguardando ☁️ Nuvem 15s — usando Cesta Base ou Top Giro Binance';
      }
      window.dispatchEvent(new CustomEvent('eq94:request-data'));
    }

    return { bindEvents, boot };
  };
})(window);

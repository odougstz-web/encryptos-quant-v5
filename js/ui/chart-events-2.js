(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartEvents2 = function (__eqDeps) {

function bindEvents() {
      document.getElementById('sym-form')?.addEventListener('submit', (ev) => {
        ev.preventDefault();
        document.getElementById('sym-input')?.blur();
        (0, __eqDeps.changeSymbol)(document.getElementById('sym-input')?.value);
      });

      document.getElementById('tf-bar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-tf]');
        if (btn) (0, __eqDeps.changeTimeframe)(btn.getAttribute('data-tf'));
      });

      document.getElementById('btn-cloud-sync')?.addEventListener('click', async () => {
        if (window.EncryptosCloudSync?.openCloudModal) {
          window.EncryptosCloudSync.openCloudModal();
          return;
        }
        const ok = await (0, __eqDeps.loadEngineScriptOnce)(`./js/core/cloud-sync.js?v=2.7.3&t=${Date.now()}`, 3000);
        if (window.EncryptosCloudSync?.openCloudModal) window.EncryptosCloudSync.openCloudModal();
        else (0, __eqDeps.openFallbackCloudSyncModal)();
      });

      document.getElementById('btn-auto-pull-tl')?.addEventListener('click', async () => {
        (0, __eqDeps.showToast)(`⚡ Buscando Timeline 1m de ${__eqDeps.STATE.symbol}...`, 'info');
        if (window.EncryptosCloudSync?.pullCoinFromCloud) {
          const r = await window.EncryptosCloudSync.pullCoinFromCloud(__eqDeps.STATE.symbol);
          if (r?.foundTimeline) { (0, __eqDeps.showToast)(`☁️ Timeline 1m de ${__eqDeps.STATE.symbol} carregado!`, 'ok'); return; }
          window.EncryptosCloudSync.requestRemoteTimelineHarvest?.(__eqDeps.STATE.symbol, false);
        }
        window.dispatchEvent(new CustomEvent('eq10:pull-timeline', { detail: { symbol: __eqDeps.STATE.symbol } }));
      });

      document.getElementById('btn-open-eassets-paste')?.addEventListener('click', () => document.getElementById('eassets-paste-modal')?.classList.remove('hidden'));
      document.getElementById('btn-close-eassets-modal')?.addEventListener('click', () => document.getElementById('eassets-paste-modal')?.classList.add('hidden'));
      document.getElementById('btn-apply-eassets-json')?.addEventListener('click', () => {
        const txt = document.getElementById('eassets-paste-input')?.value || '';
        if ((0, __eqDeps.ingestEassetsJson)(txt, true)) document.getElementById('eassets-paste-modal')?.classList.add('hidden');
        else (0, __eqDeps.showToast)('Formato JSON ou Timeline não reconhecido.', 'err');
      });

      document.getElementById('btn-run-ai')?.addEventListener('click', () => (0, __eqDeps.runAiAnalysis)(true));
      document.getElementById('btn-open-ai-chat')?.addEventListener('click', () => (0, __eqDeps.activateSidebarTab)('chat', false));

      document.getElementById('btn-open-ml-tab')?.addEventListener('click', () => {
        __eqDeps.STATE.mlClickMode = !__eqDeps.STATE.mlClickMode;
        (0, __eqDeps.activateSidebarTab)('ml', false);
        (0, __eqDeps.showToast)(__eqDeps.STATE.mlClickMode ? '🧬 Modo ML Vela ON: toque em qualquer candle!' : '🧬 Aba ML aberta.', 'info');
      });

      document.getElementById('btn-toggle-ind-drawer')?.addEventListener('click', () => {
        document.getElementById('eassets-drawer')?.classList.toggle('hidden');
        (0, __eqDeps.scheduleChartResize)();
      });

      document.getElementById('btn-zen-mode')?.addEventListener('click', __eqDeps.toggleZenMode);
      document.getElementById('btn-refresh')?.addEventListener('click', () => (0, __eqDeps.loadAllData)());

      document.getElementById('btn-toggle-sidebar')?.addEventListener('click', __eqDeps.toggleSidebarPanel);
      document.getElementById('btn-close-sidebar')?.addEventListener('click', __eqDeps.closeSidebarPanel);
      __eqDeps.DOM.backdrop?.addEventListener('click', __eqDeps.closeSidebarPanel);

      document.getElementById('btn-expand-sidebar-mobile')?.addEventListener('click', (ev) => {
        __eqDeps.STATE.mobileSheetTall = !__eqDeps.STATE.mobileSheetTall;
        const sb = __eqDeps.DOM.sidebar || document.getElementById('right-sidebar');
        if (sb) {
          sb.classList.toggle('h-[64dvh]', !__eqDeps.STATE.mobileSheetTall);
          sb.classList.toggle('h-[90dvh]', __eqDeps.STATE.mobileSheetTall);
        }
        ev.currentTarget.textContent = __eqDeps.STATE.mobileSheetTall ? '⤡' : '⤢';
      });

      // Mobile Bottom HUD Dock
      document.getElementById('mobile-bottom-dock')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-mob-dock]');
        if (!btn) return;
        const action = btn.getAttribute('data-mob-dock');
        if (action === 'zen') { (0, __eqDeps.toggleZenMode)(); return; }
        if (action === 'ai' && !__eqDeps.STATE.aiAnalyzed) { (0, __eqDeps.runAiAnalysis)(true); return; }
        (0, __eqDeps.activateSidebarTab)(action, false);
      });

      document.getElementById('btn-collapse-flow')?.addEventListener('click', () => {
        __eqDeps.STATE.flowCollapsed = !__eqDeps.STATE.flowCollapsed;
        const ic = document.getElementById('flow-collapse-icon');
        if (ic) ic.textContent = __eqDeps.STATE.flowCollapsed ? '▸' : '▾';
        (0, __eqDeps.drawFlowCanvas)();
        (0, __eqDeps.scheduleChartResize)();
      });

      document.querySelectorAll('.side-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => (0, __eqDeps.activateSidebarTab)(btn.getAttribute('data-side-tab'), false));
      });

      document.getElementById('btn-ind-ai')?.addEventListener('click', () => {
        if (!__eqDeps.STATE.aiAnalyzed) { (0, __eqDeps.runAiAnalysis)(false); return; }
        __eqDeps.STATE.showAi = !__eqDeps.STATE.showAi;
        (0, __eqDeps.syncAiToggleButton)();
        (0, __eqDeps.applyChartMarkers)();
        (0, __eqDeps.renderAiPriceLines)();
      });

      document.getElementById('btn-ind-flip')?.addEventListener('click', () => {
        __eqDeps.STATE.showFlip1m = !__eqDeps.STATE.showFlip1m;
        (0, __eqDeps.persistMobileChartPrefs)();
        (0, __eqDeps.styleToggleBtn)('btn-ind-flip', __eqDeps.STATE.showFlip1m);
        (0, __eqDeps.applyChartMarkers)();
      });

      document.getElementById('btn-ind-wyckoff')?.addEventListener('click', () => {
        __eqDeps.STATE.showWyckoff = !__eqDeps.STATE.showWyckoff;
        (0, __eqDeps.styleToggleBtn)('btn-ind-wyckoff', __eqDeps.STATE.showWyckoff);
        (0, __eqDeps.renderWyckoffOverlay)();
      });

      document.getElementById('btn-ind-liq')?.addEventListener('click', () => {
        __eqDeps.STATE.showLiquidity = !__eqDeps.STATE.showLiquidity;
        (0, __eqDeps.persistMobileChartPrefs)();
        (0, __eqDeps.styleToggleBtn)('btn-ind-liq', __eqDeps.STATE.showLiquidity);
        (0, __eqDeps.renderLiquidityOverlay)();
      });

      document.getElementById('btn-ind-ema')?.addEventListener('click', () => {
        __eqDeps.STATE.showEma = !__eqDeps.STATE.showEma;
        (0, __eqDeps.persistMobileChartPrefs)();
        (0, __eqDeps.styleToggleBtn)('btn-ind-ema', __eqDeps.STATE.showEma);
        (0, __eqDeps.renderEmaOverlay)();
      });

      document.getElementById('btn-ind-flow')?.addEventListener('click', () => {
        __eqDeps.STATE.showFlow = !__eqDeps.STATE.showFlow;
        (0, __eqDeps.persistMobileChartPrefs)();
        (0, __eqDeps.styleToggleBtn)('btn-ind-flow', __eqDeps.STATE.showFlow);
        (0, __eqDeps.drawFlowCanvas)();
        (0, __eqDeps.scheduleChartResize)();
      });

      document.getElementById('btn-auto-snap')?.addEventListener('click', () => {
        __eqDeps.STATE.autoSnap = !__eqDeps.STATE.autoSnap;
        __eqDeps.STATE.chart?.priceScale('right').applyOptions({ autoScale: __eqDeps.STATE.autoSnap });
        (0, __eqDeps.styleToggleBtn)('btn-auto-snap', __eqDeps.STATE.autoSnap);
        (0, __eqDeps.scheduleHeatmapDraw)();
      });

      document.getElementById('sel-min-wall')?.addEventListener('change', (ev) => {
        __eqDeps.STATE.minWallUsd = Number(ev.target.value) || 0;
        (0, __eqDeps.renderLiquidityOverlay)();
      });

      document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
        const r = __eqDeps.STATE.chart?.timeScale().getVisibleLogicalRange();
        if (r) { const span = Math.max(12, (r.to - r.from) * 0.72); __eqDeps.STATE.chart.timeScale().setVisibleLogicalRange({ from: r.to - span, to: r.to }); }
      });
      document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
        const r = __eqDeps.STATE.chart?.timeScale().getVisibleLogicalRange();
        if (r) { const span = (r.to - r.from) * 1.38; __eqDeps.STATE.chart.timeScale().setVisibleLogicalRange({ from: r.to - span, to: r.to }); }
      });
      document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
        __eqDeps.STATE.chart?.timeScale().fitContent();
        __eqDeps.STATE.chart?.priceScale('right').applyOptions({ autoScale: true });
        (0, __eqDeps.scheduleHeatmapDraw)();
      });

      document.getElementById('btn-toggle-subpanes')?.addEventListener('click', (ev) => {
        __eqDeps.STATE.showSubPanes = !__eqDeps.STATE.showSubPanes;
        ev.currentTarget.textContent = __eqDeps.STATE.showSubPanes ? 'Abaixo: ON' : 'Abaixo: OFF';
        ev.currentTarget.className = __eqDeps.STATE.showSubPanes
          ? 'px-2 py-0.5 rounded-md border bg-white text-[#050506] border-white font-bold transition'
          : 'px-2 py-0.5 rounded-md border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
        (0, __eqDeps.renderIndicatorSubPanes)();
        (0, __eqDeps.scheduleChartResize)();
      });

      document.getElementById('btn-toggle-glue')?.addEventListener('click', (ev) => {
        __eqDeps.STATE.glueToCandles = !__eqDeps.STATE.glueToCandles;
        (0, __eqDeps.persistMobileChartPrefs)();
        ev.currentTarget.textContent = __eqDeps.STATE.glueToCandles ? 'Grudar Candles: ON' : 'Grudar Candles: OFF';
        ev.currentTarget.className = __eqDeps.STATE.glueToCandles
          ? 'px-2 py-0.5 rounded-md border bg-terminal-850 text-white border-terminal-700 font-semibold transition'
          : 'px-2 py-0.5 rounded-md border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
        (0, __eqDeps.applyChartMarkers)();
      });

      document.getElementById('btn-toggle-hud')?.addEventListener('click', (ev) => {
        __eqDeps.STATE.showHud = !__eqDeps.STATE.showHud;
        ev.currentTarget.textContent = __eqDeps.STATE.showHud ? 'HUD: ON' : 'HUD: OFF';
        ev.currentTarget.className = __eqDeps.STATE.showHud
          ? 'px-2 py-0.5 rounded-md border bg-white text-[#050506] border-white font-bold transition'
          : 'px-2 py-0.5 rounded-md border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
        (0, __eqDeps.renderEassetsChartOverlay)();
      });

      document.getElementById('eassets-toggles-bar')?.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-eas-key]');
        if (!btn) return;
        const k = btn.getAttribute('data-eas-key');
        __eqDeps.STATE.eassetsToggles[k] = !__eqDeps.STATE.eassetsToggles[k];
        (0, __eqDeps.safeLsSet)('eq_tv_eassets_toggles_v3', __eqDeps.STATE.eassetsToggles);
        (0, __eqDeps.renderEassetsToggleButtons)();
        (0, __eqDeps.renderEassetsChartOverlay)();
        (0, __eqDeps.renderIndicatorSubPanes)();
        (0, __eqDeps.applyChartMarkers)();
        (0, __eqDeps.scheduleChartResize)();
      });

      document.addEventListener('keydown', (ev) => {
        const tag = (ev.target?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if ((ev.key === 'f' || ev.key === 'F') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); (0, __eqDeps.toggleZenMode)(); }
        else if (ev.altKey && (ev.key === 'r' || ev.key === 'R')) { ev.preventDefault(); document.getElementById('btn-zoom-reset')?.click(); }
        else if (ev.key === 'Escape' && __eqDeps.STATE.zenMode) (0, __eqDeps.toggleZenMode)();
      });

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && __eqDeps.STATE.candles.length && (!__eqDeps.STATE.ws || __eqDeps.STATE.ws.readyState > 1)) {
          (0, __eqDeps.connectLiveKlineWs)(__eqDeps.STATE.symbol, __eqDeps.STATE.tf, __eqDeps.STATE.wsIsSpot);
        }
      });

      document.getElementById('btn-close-ml-ws')?.addEventListener('click', () => document.getElementById('ml-workspace-modal')?.classList.add('hidden'));
      document.getElementById('btn-ml-mine-chart')?.addEventListener('click', __eqDeps.autoMineCurrentChartToMl);
      document.getElementById('btn-ml-train-now')?.addEventListener('click', __eqDeps.trainLogisticMlModel);
      document.getElementById('btn-ml-export-csv')?.addEventListener('click', () => (0, __eqDeps.exportMlDataset)('csv'));
      document.getElementById('btn-ml-export-json')?.addEventListener('click', () => (0, __eqDeps.exportMlDataset)('json'));

      window.addEventListener('eq94:eassets-data', (ev) => { if (ev?.detail) (0, __eqDeps.ingestEassetsJson)(ev.detail, false); });
      window.addEventListener('eq94:timeline-data', (ev) => { if (ev?.detail) (0, __eqDeps.ingestTimelinePack)(ev.detail, !ev.detail.fromCloud); });
      window.addEventListener('eq93:liquidity-pack', (ev) => {
        const pk = ev?.detail;
        if (pk && (0, __eqDeps.normSym)(pk.symbol) === __eqDeps.STATE.symbol && Array.isArray(pk.walls)) {
          __eqDeps.STATE.cgPack = pk;
          __eqDeps.STATE.walls = (0, __eqDeps.mergeCoinGlassWalls)(__eqDeps.STATE.walls, pk);
          document.getElementById('hdr-cg-badge')?.classList.remove('hidden');
          (0, __eqDeps.renderLiquidityOverlay)();
          window.dispatchEvent(new CustomEvent('eq:chart-context-updated'));
        }
      });
    }

async function boot() {
      (0, __eqDeps.cacheDomRefs)();
      (0, __eqDeps.syncChartLayerButtons)();
      (0, __eqDeps.decodeUrlHashPayloads)();
      try { (0, __eqDeps.renderEassetsToggleButtons)(); } catch (_) {}
      (0, __eqDeps.bindEvents)();
      (0, __eqDeps.syncSidebarButtonStyle)();

      const [okLib] = await Promise.all([(0, __eqDeps.ensureChartLib)(), (0, __eqDeps.ensureBacktestEngine)()]);
      try { (0, __eqDeps.renderAiSidebar)(); } catch (_) {}
      try { (0, __eqDeps.renderMlSidebar)(); } catch (_) {}
      try { (0, __eqDeps.renderWatchlist)(); } catch (_) {}

      const cloudBatch = window.EncryptosCloudSync?.getLatestBatch?.();
      if (cloudBatch?.coins && Object.keys(cloudBatch.coins).length) {
        (0, __eqDeps.ingestEassetsJson)({ data: cloudBatch.coins, fromCloud: true }, false);
      }

      if (!okLib) {
        (0, __eqDeps.showToast)('❌ Não foi possível carregar a biblioteca gráfica TradingView.', 'err');
        return;
      }
      (0, __eqDeps.initChart)();
      const tf = new URLSearchParams(window.location.search).get('tf');
      if (['1m','5m','15m','1h','4h','1d'].includes(tf)) await __eqDeps.changeTimeframe(tf);
      else await (0, __eqDeps.loadAllData)();
      window.dispatchEvent(new CustomEvent('eq94:request-data'));
      window.dispatchEvent(new CustomEvent('eq93:request-liquidity'));
    }

    return { bindEvents, boot };
  };
})(window);

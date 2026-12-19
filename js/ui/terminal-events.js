(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalEvents = {
    toggleAutoScannerLoop(__eqDeps) {
window.toggleAutoScannerLoop = () => {
      if (!__eqDeps.autoLoopCtrl) {
        (0, __eqDeps.showToast)('⚠️ Módulo js/strategy/auto-scanner-loop.js não carregou. Confirme a pasta js/ no GitHub.', 'warn');
        return;
      }
      __eqDeps.autoLoopCtrl.toggleEnabled();
    };
    },

    runAutoScannerLoopNow(__eqDeps) {
window.runAutoScannerLoopNow = () => {
      if (!__eqDeps.autoLoopCtrl) {
        (0, __eqDeps.showToast)('⚠️ Módulo js/strategy/auto-scanner-loop.js não carregou. Confirme a pasta js/ no GitHub.', 'warn');
        return;
      }
      __eqDeps.autoLoopCtrl.runCycleNow(true);
    };
    },

    handleAutoLoopIntervalChange(__eqDeps) {
window.handleAutoLoopIntervalChange = (val) => __eqDeps.autoLoopCtrl?.updateConfig?.({ intervalSec: Number(val) || 180 });
    },

    handleAutoLoopTfChange(__eqDeps) {
window.handleAutoLoopTfChange = (val) => __eqDeps.autoLoopCtrl?.updateConfig?.({ tf: String(val || '5m') });
    },

    switchMainTab(__eqDeps) {
window.switchMainTab = function (tab) {
      window.EncryptosForcaBtcLenses?.collapse?.();
      __eqDeps.state.activeTab = tab;
      ['top10', 'scanner', 'report', 'risk'].forEach((t) => {
        document.getElementById(`view-${t}`)?.classList.toggle('hidden', t !== tab);
      });
      document.querySelectorAll('.nav-tab-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-tab') === tab));
        b.className = b.getAttribute('data-tab') === tab
          ? 'nav-tab-btn px-3.5 py-1.5 rounded-xl text-xs font-bold transition bg-terminal-850 text-white border border-terminal-700'
          : 'nav-tab-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold transition text-[#8a8a95] hover:text-white border border-transparent';
      });
      document.querySelectorAll('.mobile-nav-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-tab') === tab));
        b.className = b.getAttribute('data-tab') === tab
          ? 'mobile-nav-btn flex flex-col items-center justify-center py-2 rounded-xl bg-terminal-850 text-white border border-terminal-700'
          : 'mobile-nav-btn flex flex-col items-center justify-center py-2 rounded-xl text-[#8a8a95] border border-transparent';
      });
      if (tab === 'risk') (0, __eqDeps.renderRiskAndPaperBot)();
      if (tab === 'report') (0, __eqDeps.renderReportView)();
      if (tab === 'scanner') (0, __eqDeps.renderScannerView)();
    };
    },

    appSelectSymbol(__eqDeps) {
window.appSelectSymbol = function (sym, goReport = true) {
      const clean = (0, __eqDeps.normSym)(sym);
      if (!clean) return;
      __eqDeps.state.selectedSymbol = clean;
      __eqDeps.state.wsStats.symCvdUsd = 0;
      __eqDeps.state.wsStats.symTradesWindow = [];
      (0, __eqDeps.updateHeaderAndBtcRegime)();
      (0, __eqDeps.renderReportView)();
      (0, __eqDeps.connectLiveWebSocket)();
      if (goReport) window.switchMainTab('report');
    };
    },

    setTopViewMode(__eqDeps) {
window.setTopViewMode = function (mode) {
      __eqDeps.state.topViewMode = mode;
      document.getElementById('btnModeSync').className = mode === 'sync'
        ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-terminal-850 text-white border border-terminal-700 transition'
        : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#8a8a95] hover:text-white border border-transparent transition';
      document.getElementById('btnModeHF').className = mode === 'hf'
        ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-terminal-850 text-white border border-terminal-700 transition'
        : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#8a8a95] hover:text-white border border-transparent transition';
      (0, __eqDeps.renderTop10AndHfView)();
    };
    },

    applyQuickFilter(__eqDeps) {
window.applyQuickFilter = function (f) {
      __eqDeps.state.scannerFilter = f;
      __eqDeps.state.scannerPage = 1;
      document.querySelectorAll('.scanner-filter-pill').forEach((b) => {
        b.className = b.getAttribute('data-filter') === f
          ? 'scanner-filter-pill shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-white text-[#050506] border border-white'
          : 'scanner-filter-pill shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-terminal-850 text-[#a1a1aa] border border-terminal-800';
      });
      (0, __eqDeps.renderScannerView)();
    };
    },

    handleScannerSearch(__eqDeps) {
window.handleScannerSearch = (val) => { __eqDeps.state.scannerSearch = String(val || ''); __eqDeps.state.scannerPage = 1; (0, __eqDeps.renderScannerView)(); };
    },

    handleScannerSort(__eqDeps) {
window.handleScannerSort = (val) => { __eqDeps.state.scannerSort = String(val || 'bestSetup'); __eqDeps.state.scannerPage = 1; (0, __eqDeps.renderScannerView)(); };
    },

    changeScannerPage(__eqDeps) {
window.changeScannerPage = (delta) => { __eqDeps.state.scannerPage += delta; (0, __eqDeps.renderScannerView)(); };
    },

    handleOneTapClipboard(__eqDeps) {
window.handleOneTapClipboard = async function () {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        try {
          const txt = await navigator.clipboard.readText();
          if (txt && txt.trim().length > 40) {
            await (0, __eqDeps.parseAndIngestRawText)(txt, 'Clipboard 1-Toque');
            return;
          }
        } catch (_) {}
      }
      const modal = document.getElementById('pasteModal');
      const ta = document.getElementById('instantPasteTextarea');
      modal?.classList.remove('hidden');
      if (ta) { ta.value = ''; setTimeout(() => ta.focus(), 80); }
    };
    },

    handleInstantPasteInput(__eqDeps) {
window.handleInstantPasteInput = function (ta) {
      if (__eqDeps.pasteDebounceTimer) clearTimeout(__eqDeps.pasteDebounceTimer);
      __eqDeps.pasteDebounceTimer = setTimeout(() => {
        if (ta.value && ta.value.trim().length > 80) window.processManualTextareaPaste();
      }, 380);
    };
    },

    processManualTextareaPaste(__eqDeps) {
window.processManualTextareaPaste = async function () {
      const ta = document.getElementById('instantPasteTextarea');
      const val = ta?.value || '';
      if (!val.trim()) return;
      window.closeModal('pasteModal');
      await (0, __eqDeps.parseAndIngestRawText)(val, 'Colagem Manual iOS');
    };
    },

    handleFileUpload(__eqDeps) {
window.handleFileUpload = async function (ev) {
      const file = ev?.target?.files?.[0];
      if (!file) return;
      try {
        const name = file.name.toLowerCase();
        if (name.endsWith('.zip') && window.JSZip) {
          (0, __eqDeps.setProgress)(true, 'Descompactando .ZIP...', 10);
          const zip = await window.JSZip.loadAsync(file);
          const entry = Object.values(zip.files).find((f) => !f.dir && /\.(json|txt)$/i.test(f.name)) || Object.values(zip.files)[0];
          const txt = await entry.async('string');
          await (0, __eqDeps.parseAndIngestRawText)(txt, file.name);
        } else if (name.endsWith('.gz') && typeof DecompressionStream !== 'undefined') {
          (0, __eqDeps.setProgress)(true, 'Descompactando .GZ...', 10);
          const ds = new DecompressionStream('gzip');
          const txt = await new Response(file.stream().pipeThrough(ds)).text();
          await (0, __eqDeps.parseAndIngestRawText)(txt, file.name);
        } else {
          const txt = await file.text();
          await (0, __eqDeps.parseAndIngestRawText)(txt, file.name);
        }
      } catch (_) {
        (0, __eqDeps.setProgress)(false);
        (0, __eqDeps.showToast)('Erro ao ler arquivo.', 'error');
      } finally {
        ev.target.value = '';
      }
    };
    },

    loadDemoSnapshot(__eqDeps) {
window.loadDemoSnapshot = function () {
      const demoJson = JSON.stringify({
        data: {
          BTCUSDT: { 'price:1m': [88420, 88510, 88640], 'price_change:1D': 1.8, 'trades_second:1m': [62, 68, 79], 'trades_level:1m': 1, 'oi:5m': [6800, 6845], 'oi_trend:5m': 1.4, 'oi_trend:4h': 4.8, 'lsr:5m': 1.65, 'lsr_trend:5m': -3.2, 'exp:5m': 4.1, 'exp:15m': 3.5, 'rsi:5m': 58, 'rsi:15m': 56, 'range_level:15m': 4 },
          SOLUSDT: { 'price:1m': [142.8, 143.4, 144.35], 'price_change:1D': 5.8, 'trades_second:1m': [42, 58, 86], 'trades_level:1m': 3, 'oi:5m': [920, 955], 'oi_trend:5m': 4.2, 'oi_trend:4h': 6.5, 'lsr:5m': 1.42, 'lsr_trend:5m': -9.4, 'exp:5m': 12.4, 'exp:15m': 10.2, 'exp_btc:5m': 9.8, 'exp_btc:1h': 7.4, 'rsi:5m': 61, 'rsi:15m': 63, 'range_level:15m': 4 },
          SUIUSDT: { 'price:1m': [2.84, 2.86, 2.91], 'price_change:1D': 7.2, 'trades_second:1m': [26, 39, 64], 'trades_level:1m': 2, 'oi:5m': [410, 428], 'oi_trend:5m': 3.6, 'oi_trend:4h': 5.1, 'lsr:5m': 1.28, 'lsr_trend:5m': -6.1, 'exp:5m': 9.6, 'exp:15m': 8.0, 'exp_btc:5m': 7.5, 'exp_btc:1h': 5.9, 'rsi:5m': 59, 'rsi:15m': 60, 'range_level:15m': 5 },
          ETHUSDT: { 'price:1m': [3125, 3118, 3102], 'price_change:1D': -1.4, 'trades_second:1m': [55, 72, 95], 'trades_level:1m': 2, 'oi:5m': [4200, 4120], 'oi_trend:5m': -2.8, 'oi_trend:4h': 2.1, 'lsr:5m': 2.31, 'lsr_trend:5m': 2.6, 'exp:5m': -4.2, 'exp:15m': -3.1, 'exp_btc:5m': -5.4, 'exp_btc:1h': -3.8, 'rsi:5m': 38, 'rsi:15m': 41, 'range_level:15m': 3 }
        }
      });
      (0, __eqDeps.parseAndIngestRawText)(demoJson, 'Demo Ignição Pura', false);
    };
    },

    onEAssetsSync(__eqDeps) {
window.onEAssetsSync = (raw, src) => (0, __eqDeps.parseAndIngestRawText)(raw, src || 'Bridge eAssets', false);
    },

    __receiveEassetsPayload(__eqDeps) {
window.__receiveEassetsPayload = (raw, src) => (0, __eqDeps.parseAndIngestRawText)(raw, src || 'Bridge eAssets', false);
    },

    handleCloudSyncClick(__eqDeps) {
window.handleCloudSyncClick = async function () {
      if (window.EncryptosCloudSync && typeof window.EncryptosCloudSync.openCloudModal === 'function') {
        window.EncryptosCloudSync.openCloudModal();
        return;
      }
      (0, __eqDeps.showToast)('⏳ Carregando módulo js/core/cloud-sync.js...', 'info');
      const candidates = ['./js/core/cloud-sync.js', './js/Cloud-sync.js', './cloud-sync.js'];
      for (const path of candidates) {
        const loaded = await new Promise((resolve) => {
          const sc = document.createElement('script');
          sc.src = `${path}?v=2.7.3&t=${Date.now()}`;
          sc.onload = () => setTimeout(() => resolve(Boolean(window.EncryptosCloudSync?.openCloudModal)), 100);
          sc.onerror = () => resolve(false);
          document.head.appendChild(sc);
        });
        if (loaded && window.EncryptosCloudSync?.openCloudModal) {
          window.EncryptosCloudSync.openCloudModal();
          return;
        }
      }
      (0, __eqDeps.openFallbackCloudSyncModal)();
    };
    }
  };
})(window);

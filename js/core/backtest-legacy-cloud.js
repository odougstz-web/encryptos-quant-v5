(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestLegacyCloud = function (__eqDeps) {

async function handleCloudButtonClick() {
      if (window.EncryptosCloudSync && typeof window.EncryptosCloudSync.openCloudModal === 'function') {
        window.EncryptosCloudSync.openCloudModal();
        return;
      }
      (0, __eqDeps.showToast)('⏳ Carregando módulo js/core/cloud-sync.js...', 'info');
      const loaded = await new Promise((resolve) => {
        const sc = document.createElement('script');
        sc.src = `./js/core/cloud-sync.js?v=2.5&t=${Date.now()}`;
        sc.onload = () => resolve(Boolean(window.EncryptosCloudSync));
        sc.onerror = () => resolve(false);
        document.head.appendChild(sc);
      });
      if (loaded && window.EncryptosCloudSync) {
        window.EncryptosCloudSync.openCloudModal();
      } else {
        (0, __eqDeps.showToast)('❌ js/core/cloud-sync.js não carregou! Confirme o arquivo na pasta js/ do GitHub.', 'err');
      }
    }

async function hydrateFromCloud15sOrIndexedDb(manual = false) {
      // 1. Prioriza o pacote ao vivo da Nuvem Firebase 15s (memória ou localStorage)
      try {
        if (manual && window.EncryptosCloudSync?.pullStandardizedBatchFromCloud) {
          await window.EncryptosCloudSync.pullStandardizedBatchFromCloud(true);
        }
        const liveBatch = window.EncryptosCloudSync?.getLatestBatch?.();
        if (liveBatch?.coins && Object.keys(liveBatch.coins).length > 0) {
          return (0, __eqDeps.ingestScannerPayload)({ data: liveBatch.coins }, '☁️ Nuvem Live 15s', { manual });
        }
        const lsCloud = JSON.parse(localStorage.getItem('eq_cloud_standardized_latest_v1') || 'null');
        if (lsCloud?.coins && Object.keys(lsCloud.coins).length > 0) {
          return (0, __eqDeps.ingestScannerPayload)({ data: lsCloud.coins }, '☁️ Cache Nuvem 15s', { manual });
        }
      } catch (_) {}

      // 2. Fallback para o IndexedDB compartilhado com o index.html
      const snaps = await (0, __eqDeps.readSnapshotsFromTerminalIndexedDB)();
      if (snaps.length >= 2 && snaps[1].summaryMap) {
        __eqDeps.STATE.prevSummaryMap = snaps[1].summaryMap;
      }
      if (snaps.length && snaps[0].rawJson) {
        return (0, __eqDeps.ingestScannerPayload)(snaps[0].rawJson, `Cache Terminal (${snaps[0].source || 'IndexedDB'})`, { manual });
      }
      if (manual) (0, __eqDeps.showToast)('Nenhum pacote salvo na Nuvem ou no Cache Local ainda.', 'info');
      return false;
    }

async function handleOneTapPaste() {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        try {
          const txt = await navigator.clipboard.readText();
          if (txt && txt.trim().length > 40 && /^[\[{]|20\d{2}-\d{2}-\d{2}/.test(txt.trim())) {
            (0, __eqDeps.ingestScannerPayload)(txt, 'Clipboard 1-Toque', { manual: true });
            return;
          }
        } catch (_) {}
      }
      document.getElementById('paste-modal')?.classList.remove('hidden');
      const ta = document.getElementById('paste-textarea');
      if (ta) { ta.value = ''; setTimeout(() => ta.focus(), 80); }
    }

async function handleFileSelect(ev) {
      const file = ev?.target?.files?.[0];
      if (!file) return;
      try {
        const name = file.name.toLowerCase();
        if (name.endsWith('.zip') && window.JSZip) {
          const zip = await window.JSZip.loadAsync(file);
          const entry = Object.values(zip.files).find((f) => !f.dir && /\.(json|txt)$/i.test(f.name)) || Object.values(zip.files)[0];
          const txt = await entry.async('string');
          (0, __eqDeps.ingestScannerPayload)(txt, file.name, { manual: true });
        } else if (name.endsWith('.gz') && typeof DecompressionStream !== 'undefined') {
          const ds = new DecompressionStream('gzip');
          const txt = await new Response(file.stream().pipeThrough(ds)).text();
          (0, __eqDeps.ingestScannerPayload)(txt, file.name, { manual: true });
        } else {
          const txt = await file.text();
          (0, __eqDeps.ingestScannerPayload)(txt, file.name, { manual: true });
        }
      } catch (_) {
        (0, __eqDeps.showToast)('Falha ao ler arquivo.', 'err');
      } finally {
        ev.target.value = '';
      }
    }

    return { handleCloudButtonClick, hydrateFromCloud15sOrIndexedDb, handleOneTapPaste, handleFileSelect };
  };
})(window);

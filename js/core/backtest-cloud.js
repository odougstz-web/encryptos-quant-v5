(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.backtestCloud = function (__eqDeps) {

function openFallbackCloudSyncModal() {
      const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
      const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
      let cur = { enabled: true, dbUrl: DEFAULT_CLOUD_URL, authSecret: '' };
      try { const s = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null'); if (s) cur = { ...cur, ...s }; } catch (_) {}

      let modal = document.getElementById('bt-fallback-cloud-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'bt-fallback-cloud-modal';
        modal.className = 'fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-3 font-mono';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
        document.body.appendChild(modal);
      }
      modal.innerHTML = `
        <div class="w-full max-w-md bg-terminal-900 border border-terminal-700 rounded-2xl p-4 space-y-3 shadow-2xl text-xs text-white">
          <div class="flex items-center justify-between border-b border-terminal-800 pb-2">
            <strong>☁️ Sincronia Nuvem (Firebase RTDB)</strong>
            <button id="bt-fb-close" type="button" class="w-7 h-7 rounded-lg bg-terminal-850 text-[#8a8a95] hover:text-white">✕</button>
          </div>
          <input id="bt-fb-url" type="url" value="${cur.dbUrl || DEFAULT_CLOUD_URL}" class="w-full rounded-xl bg-terminal-950 border border-terminal-800 px-3 py-2 text-xs text-white outline-none" />
          <input id="bt-fb-sec" type="password" value="${cur.authSecret || ''}" placeholder="Auth Secret (Opcional)" class="w-full rounded-xl bg-terminal-950 border border-terminal-800 px-3 py-2 text-xs text-white outline-none" />
          <div id="bt-fb-status" class="text-[10.5px] text-[#a1a1aa]"></div>
          <div class="flex justify-end"><button id="bt-fb-save" type="button" class="px-4 py-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold">Salvar &amp; Puxar</button></div>
        </div>
      `;
      modal.classList.remove('hidden');
      document.getElementById('bt-fb-close').onclick = () => modal.classList.add('hidden');
      document.getElementById('bt-fb-save').onclick = async () => {
        const dbUrl = String(document.getElementById('bt-fb-url').value || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
        const authSecret = String(document.getElementById('bt-fb-sec').value || '').trim();
        try { localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify({ enabled: true, dbUrl, authSecret })); } catch (_) {}
        const st = document.getElementById('bt-fb-status');
        st.textContent = '⏳ Conectando...';
        try {
          const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';
          const r = await fetch(`${dbUrl}/encryptos_v5/standardized_latest.json${authQ}`, { cache: 'no-store' });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const d = await r.json();
          const coins = d?.coins || d?.data;
          if (coins) (0, __eqDeps.ingestScannerPayload)({ data: coins }, '☁️ Nuvem Live', { manual: true });
          st.className = 'text-[10.5px] sem-great';
          st.textContent = `✅ Conectado (${coins ? Object.keys(coins).length : 0} moedas)!`;
          setTimeout(() => modal.classList.add('hidden'), 650);
        } catch (err) {
          st.className = 'text-[10.5px] sem-bad';
          st.textContent = `❌ Erro: ${err.message}`;
        }
      };
    }

async function handleCloudButtonClick() {
      if (window.EncryptosCloudSync?.openCloudModal) { window.EncryptosCloudSync.openCloudModal(); return; }
      const loaded = await new Promise((resolve) => {
        const sc = document.createElement('script');
        sc.src = `./js/core/cloud-sync.js?v=2.7.3&t=${Date.now()}`;
        sc.onload = () => setTimeout(() => resolve(Boolean(window.EncryptosCloudSync?.openCloudModal)), 100);
        sc.onerror = () => resolve(false);
        document.head.appendChild(sc);
      });
      if (loaded && window.EncryptosCloudSync?.openCloudModal) window.EncryptosCloudSync.openCloudModal();
      else (0, __eqDeps.openFallbackCloudSyncModal)();
    }

async function hydrateFromCloud15sOrIndexedDb(manual = false) {
      try {
        if (manual && window.EncryptosCloudSync?.pullStandardizedBatchFromCloud) await window.EncryptosCloudSync.pullStandardizedBatchFromCloud(true);
        const liveBatch = window.EncryptosCloudSync?.getLatestBatch?.();
        if (liveBatch?.coins && Object.keys(liveBatch.coins).length > 0) return (0, __eqDeps.ingestScannerPayload)({ data: liveBatch.coins }, '☁️ Nuvem Live 15s', { manual });
        const lsCloud = JSON.parse(localStorage.getItem('eq_cloud_standardized_latest_v1') || 'null');
        if (lsCloud?.coins && Object.keys(lsCloud.coins).length > 0) return (0, __eqDeps.ingestScannerPayload)({ data: lsCloud.coins }, '☁️ Cache Nuvem', { manual });
      } catch (_) {}
      const snaps = await (0, __eqDeps.readSnapshotsFromTerminalIndexedDB)();
      if (snaps.length >= 2 && snaps[1].summaryMap) __eqDeps.STATE.prevSummaryMap = snaps[1].summaryMap;
      if (snaps.length && snaps[0].rawJson) return (0, __eqDeps.ingestScannerPayload)(snaps[0].rawJson, 'Cache Local', { manual });
      return false;
    }

    return { openFallbackCloudSyncModal, handleCloudButtonClick, hydrateFromCloud15sOrIndexedDb };
  };
})(window);

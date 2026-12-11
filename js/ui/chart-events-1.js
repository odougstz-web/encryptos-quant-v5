(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.chartEvents1 = function (__eqDeps) {

function decodeUrlHashPayloads() {
      try {
        const hash = window.location.hash || '';
        const tlM = hash.match(/eq94_tl=([^&]+)/);
        if (tlM && tlM[1]) {
          const pk = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(tlM[1])))));
          if (pk?.symbol) __eqDeps.STATE.symbol = (0, __eqDeps.normSym)(pk.symbol);
          if (Array.isArray(pk?.rows)) __eqDeps.STATE.timelineMap[__eqDeps.STATE.symbol] = pk.rows;
          if (window.location.protocol.startsWith('http')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        const liqM = hash.match(/eq10_liq=([^&]+)/);
        if (liqM && liqM[1]) {
          const pk = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(liqM[1])))));
          if (pk?.symbol) __eqDeps.STATE.cgPack = pk;
          if (window.location.protocol.startsWith('http')) window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      } catch (_) {}
    }

function styleToggleBtn(id, active) {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.className = active
        ? 'px-2 border bg-terminal-850 text-white border-terminal-700 font-bold transition'
        : 'px-2 border bg-terminal-900 text-[#8a8a95] border-terminal-800 transition';
    }

function openFallbackCloudSyncModal() {
      const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
      const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
      let cur = { enabled: true, dbUrl: DEFAULT_CLOUD_URL, authSecret: '' };
      try {
        const saved = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
        if (saved && typeof saved === 'object') cur = { ...cur, ...saved };
      } catch (_) {}

      let modal = document.getElementById('chart-fallback-cloud-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'chart-fallback-cloud-modal';
        modal.className = 'fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-3 font-mono';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
        document.body.appendChild(modal);
      }

      modal.innerHTML = `
        <div class="w-full max-w-md bg-terminal-900 border border-terminal-700 rounded-2xl p-4 space-y-3 shadow-2xl text-xs text-[#f4f4f5]">
          <div class="flex items-center justify-between border-b border-terminal-800 pb-2">
            <strong class="text-white">☁️ Sincronia Nuvem (Firebase RTDB)</strong>
            <button id="ch-fb-close" type="button" class="w-7 h-7 rounded-lg bg-terminal-850 text-[#8a8a95] hover:text-white font-bold">✕</button>
          </div>
          <input id="ch-fb-url" type="url" value="${(0, __eqDeps.escapeHtml)(cur.dbUrl || DEFAULT_CLOUD_URL)}" class="w-full rounded-xl bg-terminal-950 border border-terminal-800 px-3 py-2 text-xs text-white outline-none" />
          <input id="ch-fb-sec" type="password" value="${(0, __eqDeps.escapeHtml)(cur.authSecret || '')}" placeholder="Auth Secret (Opcional)" class="w-full rounded-xl bg-terminal-950 border border-terminal-800 px-3 py-2 text-xs text-white outline-none" />
          <div id="ch-fb-status" class="text-[10.5px] text-[#a1a1aa]"></div>
          <div class="flex justify-end gap-2">
            <button id="ch-fb-save" type="button" class="px-4 py-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold">Salvar &amp; Puxar</button>
          </div>
        </div>
      `;
      modal.classList.remove('hidden');
      document.getElementById('ch-fb-close').onclick = () => modal.classList.add('hidden');
      document.getElementById('ch-fb-save').onclick = async () => {
        const dbUrl = String(document.getElementById('ch-fb-url').value || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
        const authSecret = String(document.getElementById('ch-fb-sec').value || '').trim();
        (0, __eqDeps.safeLsSet)(CLOUD_CFG_KEY, { enabled: true, dbUrl, authSecret });
        const st = document.getElementById('ch-fb-status');
        st.textContent = '⏳ Conectando...';
        try {
          const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';
          const r = await fetch(`${dbUrl}/encryptos_v5/standardized_latest.json${authQ}`, { cache: 'no-store' });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const d = await r.json();
          const coins = d?.coins || d?.data;
          if (coins) (0, __eqDeps.ingestEassetsJson)({ data: coins, fromCloud: true }, true);
          st.className = 'text-[10.5px] sem-great';
          st.textContent = `✅ Conectado (${coins ? Object.keys(coins).length : 0} moedas)!`;
          setTimeout(() => modal.classList.add('hidden'), 650);
        } catch (err) {
          st.className = 'text-[10.5px] sem-bad';
          st.textContent = `❌ Erro: ${err.message}`;
        }
      };
    }

    return { decodeUrlHashPayloads, styleToggleBtn, openFallbackCloudSyncModal };
  };
})(window);

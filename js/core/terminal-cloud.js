(function (root) {
  'use strict';
  root.EncryptosParts = root.EncryptosParts || {};
  root.EncryptosParts.terminalCloud = function (__eqDeps) {

    async function pullFallbackCloudBatch(customUrl, customSecret, silent = false) {
      let cur = { enabled: true, dbUrl: __eqDeps.DEFAULT_CLOUD_URL, authSecret: '' };
      try {
        const saved = JSON.parse(localStorage.getItem(__eqDeps.CLOUD_CFG_KEY) || 'null');
        if (saved && typeof saved === 'object') cur = { ...cur, ...saved };
      } catch (_) {}

      const cleanUrl = String(customUrl || cur.dbUrl || __eqDeps.DEFAULT_CLOUD_URL)
        .trim()
        .replace(/\/+$/, '')
        .replace(/\/encryptos_v5.*$/i, '')
        .replace(/\.json$/i, '');
      const secVal = String(customSecret !== undefined ? customSecret : (cur.authSecret || '')).trim();
      const authQ = secVal ? `?auth=${encodeURIComponent(secVal)}` : '';

      const stEl = document.getElementById('idx-fb-cloud-status');
      if (stEl && !silent) {
        stEl.style.color = '#9ca3af';
        stEl.textContent = '⏳ Consultando Firebase Realtime Database...';
      }

      try {
        const res = await fetch(`${cleanUrl}/encryptos_v5/standardized_latest.json${authQ}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        const matrixRows = (payload?.matrix?.rows && typeof payload.matrix.rows === 'object') ? payload.matrix.rows : null;
        const coins = payload?.coins || payload?.data;
        const ts = Number(payload?.ts || Date.now());

        const count = matrixRows
          ? Object.keys(matrixRows).length
          : (coins && typeof coins === 'object' ? Object.keys(coins).length : 0);

        if (count > 0) {
          const btn = document.getElementById('btn-cloud-sync');
          if (btn) btn.textContent = `☁️ LIVE • ${count}m`;

          if (!silent || ts > __eqDeps.lastFallbackCloudTs) {
            __eqDeps.lastFallbackCloudTs = ts;
            try {
              localStorage.setItem('eq_cloud_standardized_latest_v1', JSON.stringify(payload));
            } catch (_) {}
            const hr = new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            const rawToParse = matrixRows ? JSON.stringify(payload) : JSON.stringify({ data: coins });
            await (0, __eqDeps.parseAndIngestRawText)(rawToParse, `☁️ Nuvem Live ${hr}`, false);
          }

          if (stEl && !silent) {
            stEl.style.color = '#00ff88';
            stEl.textContent = `✅ Conectado! ${count} moedas sincronizadas.`;
          }
          return { ok: true, count };
        }

        if (stEl && !silent) {
          stEl.style.color = '#f97316';
          stEl.textContent = '⚠️ Banco conectado, mas sem moedas em standardized_latest ainda.';
        }
        return { ok: true, count: 0 };
      } catch (err) {
        if (stEl && !silent) {
          stEl.style.color = '#ff1e42';
          stEl.textContent = `❌ Falha na conexão: ${err.message}`;
        }
        return { ok: false, count: 0 };
      }
    }

    function openFallbackCloudSyncModal() {
      let cur = { enabled: true, dbUrl: __eqDeps.DEFAULT_CLOUD_URL, authSecret: '' };
      try {
        const saved = JSON.parse(localStorage.getItem(__eqDeps.CLOUD_CFG_KEY) || 'null');
        if (saved && typeof saved === 'object') cur = { ...cur, ...saved };
      } catch (_) {}

      let modal = document.getElementById('idx-fallback-cloud-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'idx-fallback-cloud-modal';
        modal.className = 'fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-3 font-mono';
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
        document.body.appendChild(modal);
      }

      modal.innerHTML = `
        <div class="w-full max-w-md bg-terminal-900 border border-terminal-700 rounded-2xl p-4 space-y-3 shadow-2xl text-xs text-[#f4f4f5]">
          <div class="flex items-center justify-between border-b border-terminal-800 pb-2">
            <strong class="text-white">☁️ Sincronia Nuvem (Firebase RTDB)</strong>
            <button id="idx-fb-cloud-close" type="button" class="w-7 h-7 rounded-lg bg-terminal-850 text-[#8a8a95] hover:text-white font-bold">✕</button>
          </div>
          <p class="text-[10.5px] text-[#8a8a95] leading-relaxed">
            Conecte seu banco Firebase Realtime Database para puxar automaticamente as moedas da nuvem a cada 15s no Terminal.
          </p>
          <div class="space-y-2">
            <div>
              <label class="block text-[10px] text-[#8a8a95] mb-1">URL do Realtime Database</label>
              <input id="idx-fb-cloud-url" type="url" value="${cur.dbUrl || __eqDeps.DEFAULT_CLOUD_URL}" class="w-full rounded-xl bg-terminal-950 border border-terminal-800 px-3 py-2 text-[16px] sm:text-xs text-white outline-none" />
            </div>
            <div>
              <label class="block text-[10px] text-[#8a8a95] mb-1">Auth Secret / Token (Opcional)</label>
              <input id="idx-fb-cloud-secret" type="password" value="${cur.authSecret || ''}" placeholder="Opcional" class="w-full rounded-xl bg-terminal-950 border border-terminal-800 px-3 py-2 text-[16px] sm:text-xs text-white outline-none" />
            </div>
          </div>
          <div id="idx-fb-cloud-status" class="text-[10.5px] text-[#a1a1aa]"></div>
          <div class="flex items-center justify-end gap-2 pt-1">
            <button id="idx-fb-cloud-pull" type="button" class="px-3 py-2 rounded-xl bg-terminal-850 hover:bg-terminal-800 border border-terminal-700 text-white font-bold">🔄 Puxar Agora</button>
            <button id="idx-fb-cloud-save" type="button" class="px-4 py-2 rounded-xl bg-[#00ff88] text-[#050506] font-extrabold">Salvar &amp; Conectar</button>
          </div>
        </div>
      `;

      modal.classList.remove('hidden');

      document.getElementById('idx-fb-cloud-close').onclick = () => modal.classList.add('hidden');
      document.getElementById('idx-fb-cloud-pull').onclick = () => {
        (0, __eqDeps.pullFallbackCloudBatch)(
          document.getElementById('idx-fb-cloud-url').value,
          document.getElementById('idx-fb-cloud-secret').value,
          false
        );
      };
      document.getElementById('idx-fb-cloud-save').onclick = async () => {
        const nextCfg = {
          enabled: true,
          dbUrl: String(document.getElementById('idx-fb-cloud-url').value || __eqDeps.DEFAULT_CLOUD_URL).trim().replace(/\/+$/, ''),
          authSecret: String(document.getElementById('idx-fb-cloud-secret').value || '').trim()
        };
        try { localStorage.setItem(__eqDeps.CLOUD_CFG_KEY, JSON.stringify(nextCfg)); } catch (_) {}
        const res = await (0, __eqDeps.pullFallbackCloudBatch)(nextCfg.dbUrl, nextCfg.authSecret, false);
        if (res.ok) {
          if (!__eqDeps.fallbackCloudTimer) {
            __eqDeps.fallbackCloudTimer = setInterval(() => {
              if (!document.hidden && !root.EncryptosCloudSync) {
                (0, __eqDeps.pullFallbackCloudBatch)(nextCfg.dbUrl, nextCfg.authSecret, true);
              }
            }, 15000);
          }
          setTimeout(() => modal.classList.add('hidden'), 650);
        }
      };
    }

    return { pullFallbackCloudBatch, openFallbackCloudSyncModal };
  };
})(window);
/* Auto-load do Motor Fractal MTF nas 3 páginas */
(function () {
  if (typeof document === 'undefined' || document.getElementById('eq5-fractal-mtf-loader')) return;
  var s = document.createElement('script');
  s.id = 'eq5-fractal-mtf-loader';
  s.src = './js/fractal-mtf-engine.js?v=1.0.0';
  s.defer = true;
  (document.head || document.documentElement).appendChild(s);
})();
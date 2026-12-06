/**
 * MOTOR DE NUVEM GRATUITA EM TEMPO REAL — js/cloud-sync.js (v1.0)
 * Zero Build Step | Zero API Paga | Compatível com Safari iOS & PC
 *
 * Como funciona (100% Gratuito via Firebase Realtime Database REST):
 * 1. Sempre que você abre uma moeda no chart.html, busca em ~0,1s na nuvem:
 *    - /encryptos_v5/timelines/{SYMBOL}.json (Timeline 1m estruturado)
 *    - /encryptos_v5/coins/{SYMBOL}.json (Snapshot multi-TF do Painel eAssets)
 * 2. Se o Timeline da moeda não existir na nuvem (ou estiver desatualizado), grava um pedido em
 *    /encryptos_v5/remote_queue.json para que qualquer aba aberta do eAssets (ex: no seu PC)
 *    selecione a moeda sozinha, leia 10s e suba para a nuvem — atualizando seu iPhone ao vivo!
 * 3. Expõe a chave `eq_cloud_sync_cfg_v1` no localStorage para o Userscript ler automaticamente.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EncryptosCloudSync = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_STALE_MS = 4 * 60 * 1000; // 4 minutos para considerar Timeline "fresco"

  const state = {
    cfg: loadConfig(),
    lastPulledSym: '',
    lastPulledTsBySym: new Map(),
    watchTimer: null,
    pollingRemoteId: 0
  };

  /* =========================================================================
   * 1. CONFIGURAÇÃO E UTILITÁRIOS BASE (SAFARI iOS SAFE)
   * ========================================================================= */
  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function sanitizeDbUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    let u = rawUrl.trim().replace(/\/+$/, '');
    u = u.replace(/\/encryptos_v5.*$/i, '').replace(/\.json$/i, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  }

  function loadConfig() {
    const fallback = {
      enabled: true,
      dbUrl: '',
      authSecret: '',
      autoRemoteRequest: true
    };
    try {
      const saved = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        return {
          ...fallback,
          ...saved,
          dbUrl: sanitizeDbUrl(saved.dbUrl || '')
        };
      }
    } catch (_) {}
    return fallback;
  }

  function saveConfig(partial = {}) {
    state.cfg = {
      ...state.cfg,
      ...partial
    };
    state.cfg.dbUrl = sanitizeDbUrl(state.cfg.dbUrl);
    try {
      localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(state.cfg));
    } catch (_) {}
    updateCloudBadgeUI();
    window.dispatchEvent(new CustomEvent('eq:cloud-config-updated', { detail: getConfig() }));
    return getConfig();
  }

  function getConfig() {
    return { ...state.cfg };
  }

  function isConfigured() {
    return Boolean(state.cfg.enabled && state.cfg.dbUrl && state.cfg.dbUrl.startsWith('https://'));
  }

  function buildEndpoint(path) {
    if (!isConfigured()) return '';
    const cleanPath = String(path || '').replace(/^\/+/, '');
    const base = `${state.cfg.dbUrl}/encryptos_v5/${cleanPath}.json`;
    const secret = (state.cfg.authSecret || '').trim();
    return secret ? `${base}?auth=${encodeURIComponent(secret)}` : base;
  }

  function notifyToast(msg, tone = 'info') {
    if (window.__EQ_CHART_BRIDGE__?.toast) {
      window.__EQ_CHART_BRIDGE__.toast(msg, tone === 'success' ? 'ok' : tone === 'error' ? 'err' : 'info');
      return;
    }
    let el = document.getElementById('eq-cloud-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-cloud-toast';
      el.style.cssText = 'position:fixed;top:64px;right:14px;z-index:2147483646;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#11161d;color:#00d992;border:1px solid rgba(0,217,146,0.45);box-shadow:0 10px 28px rgba(0,0,0,0.7);transition:opacity 0.25s;pointer-events:none;';
      document.body.appendChild(el);
    }
    el.style.color = tone === 'error' ? '#ff4d6d' : tone === 'info' ? '#38bdf8' : '#00d992';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._tm);
    el._tm = setTimeout(() => { el.style.opacity = '0'; }, 3200);
  }

  /* =========================================================================
   * 2. CLIENTE REST PURO (GET / PUT / PATCH SEM SDK EXTERNO)
   * ========================================================================= */
  async function cloudRequest(path, method = 'GET', bodyObj = null) {
    const url = buildEndpoint(path);
    if (!url) return null;
    try {
      const opts = {
        method,
        headers: { Accept: 'application/json' }
      };
      if (bodyObj !== null && method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(bodyObj);
      }
      const res = await fetch(url, opts);
      if (!res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  async function testCloudConnection(customUrl, customSecret) {
    const prevCfg = { ...state.cfg };
    if (customUrl !== undefined) state.cfg.dbUrl = sanitizeDbUrl(customUrl);
    if (customSecret !== undefined) state.cfg.authSecret = String(customSecret || '').trim();

    if (!state.cfg.dbUrl) {
      state.cfg = prevCfg;
      return { ok: false, reason: 'Informe a URL do seu Firebase Realtime Database.' };
    }

    const pingPayload = { status: 'OK', testedAt: Date.now(), client: 'EncryptosQuantV5' };
    const writeRes = await cloudRequest('healthcheck', 'PUT', pingPayload);
    if (!writeRes || writeRes.status !== 'OK') {
      state.cfg = prevCfg;
      return {
        ok: false,
        reason: 'Falha ao gravar. Verifique se a URL termina em firebaseio.com / firebasedatabase.app e se as Regras (Rules) permitem escrita.'
      };
    }
    saveConfig({ dbUrl: state.cfg.dbUrl, authSecret: state.cfg.authSecret, enabled: true });
    return { ok: true, ts: writeRes.testedAt };
  }

  /* =========================================================================
   * 3. LEITURA E GRAVAÇÃO DE TIMELINE 1M E PAINEL POR MOEDA NA NUVEM
   * ========================================================================= */
  async function pushTimelineToCloud(symbol, timelinePack) {
    if (!isConfigured() || !timelinePack || !Array.isArray(timelinePack.rows) || !timelinePack.rows.length) {
      return false;
    }
    const sym = normSym(symbol || timelinePack.symbol);
    const slimRows = timelinePack.rows.slice(-240);
    const payload = {
      __timeline: true,
      symbol: sym,
      count: slimRows.length,
      ts: Date.now(),
      updatedIso: new Date().toISOString(),
      rows: slimRows
    };
    const res = await cloudRequest(`timelines/${sym}`, 'PUT', payload);
    return Boolean(res && res.symbol === sym);
  }

  async function pushCoinPanelToCloud(symbol, coinObj) {
    if (!isConfigured() || !coinObj || typeof coinObj !== 'object') return false;
    const sym = normSym(symbol);
    const payload = {
      symbol: sym,
      ts: Date.now(),
      data: coinObj
    };
    const res = await cloudRequest(`coins/${sym}`, 'PUT', payload);
    return Boolean(res);
  }

  /**
   * Puxa simultaneamente o Timeline 1m e o Snapshot eAssets da moeda na Nuvem
   * e injeta direto no gráfico/backtest via eventos nativos!
   */
  async function pullCoinFromCloud(rawSymbol, opts = {}) {
    if (!isConfigured()) return { foundTimeline: false, foundCoin: false };
    const sym = normSym(rawSymbol);
    const force = Boolean(opts.force);
    const allowRemoteQueue = opts.allowRemoteQueue !== false && state.cfg.autoRemoteRequest;

    const [tlCloud, coinCloud] = await Promise.all([
      cloudRequest(`timelines/${sym}`, 'GET'),
      cloudRequest(`coins/${sym}`, 'GET')
    ]);

    let foundTimeline = false;
    let timelineFresh = false;

    if (tlCloud && Array.isArray(tlCloud.rows) && tlCloud.rows.length > 0) {
      foundTimeline = true;
      const ageMs = Date.now() - Number(tlCloud.ts || 0);
      timelineFresh = ageMs <= DEFAULT_STALE_MS;

      const prevTs = state.lastPulledTsBySym.get(sym) || 0;
      if (force || Number(tlCloud.ts || 0) > prevTs) {
        state.lastPulledTsBySym.set(sym, Number(tlCloud.ts || Date.now()));
        window.dispatchEvent(new CustomEvent('eq94:timeline-data', {
          detail: {
            __timeline: true,
            symbol: sym,
            ts: tlCloud.ts || Date.now(),
            rows: tlCloud.rows,
            fromCloud: true
          }
        }));
      }
    }

    let foundCoin = false;
    if (coinCloud && coinCloud.data && typeof coinCloud.data === 'object') {
      foundCoin = true;
      window.dispatchEvent(new CustomEvent('eq94:eassets-data', {
        detail: { [sym]: coinCloud.data }
      }));
    }

    updateCloudBadgeUI(sym, foundTimeline ? tlCloud.rows.length : 0, timelineFresh);

    // Se a moeda ainda não tem Timeline fresco na nuvem, envia pedido silencioso para a fila remota (PC)
    if (!timelineFresh && allowRemoteQueue) {
      requestRemoteTimelineHarvest(sym, opts.silentQueue !== false);
    }

    return { foundTimeline, timelineFresh, foundCoin, tlCloud };
  }

  /**
   * Envia um pedido para `/encryptos_v5/remote_queue.json` para que o PC com eAssets aberto
   * troque automaticamente para esta moeda, aguarde 10s lendo o Timeline e grave na nuvem!
   */
  async function requestRemoteTimelineHarvest(rawSymbol, silent = true) {
    if (!isConfigured()) {
      if (!silent) openCloudModal();
      return false;
    }
    const sym = normSym(rawSymbol);
    const reqTs = Date.now();
    const myPollId = ++state.pollingRemoteId;

    await cloudRequest('remote_queue', 'PUT', {
      id: `${sym}_${reqTs}`,
      symbol: sym,
      ts: reqTs,
      status: 'PENDING'
    });

    if (!silent) {
      notifyToast(`☁️ Pedido enviado p/ Nuvem (${sym})! Aguardando coletor eAssets...`, 'info');
    }

    // Monitora a nuvem pelos próximos 22s esperando o PC subir os dados frescos de `sym`
    for (let step = 0; step < 9; step++) {
      await new Promise((r) => setTimeout(r, 2500));
      if (state.pollingRemoteId !== myPollId) break;
      const tlCloud = await cloudRequest(`timelines/${sym}`, 'GET');
      if (tlCloud && Array.isArray(tlCloud.rows) && tlCloud.rows.length > 0 && Number(tlCloud.ts || 0) >= reqTs) {
        state.lastPulledTsBySym.set(sym, Number(tlCloud.ts));
        window.dispatchEvent(new CustomEvent('eq94:timeline-data', {
          detail: {
            __timeline: true,
            symbol: sym,
            ts: tlCloud.ts,
            autoRunAi: !silent,
            rows: tlCloud.rows,
            fromCloud: true
          }
        }));
        updateCloudBadgeUI(sym, tlCloud.rows.length, true);
        notifyToast(`☁️ Timeline ${sym} (${tlCloud.rows.length}m) chegou da Nuvem ao vivo!`, 'success');
        return true;
      }
    }
    return false;
  }

  /* =========================================================================
   * 4. MODAL CLEAN DE CONFIGURAÇÃO DA NUVEM (100% GRATUITO / ZERO ALERT)
   * ========================================================================= */
  function updateCloudBadgeUI(sym = '', rowCount = 0, isFresh = false) {
    const btn = document.getElementById('btn-cloud-sync');
    if (!btn) return;
    if (!isConfigured()) {
      btn.textContent = '☁️ Nuvem: OFF';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] font-mono text-[11px] font-semibold text-[#7c8b9e] transition';
      return;
    }
    if (rowCount > 0) {
      btn.textContent = `☁️ ${rowCount}m${isFresh ? ' ●' : ''}`;
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/45 font-mono text-[11px] font-extrabold text-[#00d992] transition';
    } else {
      btn.textContent = '☁️ Nuvem: ON';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/45 font-mono text-[11px] font-extrabold text-[#38bdf8] transition';
    }
  }

  function openCloudModal() {
    let modal = document.getElementById('eq-cloud-config-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'eq-cloud-config-modal';
      modal.className = 'fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 font-mono';
      modal.innerHTML = `
        <div class="w-full max-w-lg bg-[#11161d] border border-[#38bdf8]/50 rounded-2xl p-4 space-y-3 shadow-2xl text-xs text-[#edf2f7]">
          <div class="flex items-center justify-between border-b border-[#202938] pb-2.5">
            <span class="font-extrabold text-[#38bdf8]">☁️ Nuvem Gratuita em Tempo Real (Timeline &amp; Painel)</span>
            <button id="eq-cloud-close" type="button" class="w-7 h-7 rounded-lg bg-[#171e28] text-[#7c8b9e] hover:text-white">✕</button>
          </div>

          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5 text-[10.5px] text-[#7c8b9e] space-y-1 leading-relaxed">
            <div class="text-white font-bold">Como criar seu banco gratuito em 1 minuto (sem cartão/API paga):</div>
            <div>1. Acesse <strong class="text-[#38bdf8]">console.firebase.google.com</strong> ➔ Criar Projeto.</div>
            <div>2. Menu <strong class="text-white">Build ➔ Realtime Database</strong> ➔ Criar Banco (Modo Teste).</div>
            <div>3. Copie o link <code class="text-[#00d992]">https://seu-app-default-rtdb.firebaseio.com</code> e cole abaixo!</div>
          </div>

          <div class="space-y-2">
            <div>
              <label class="block text-[10px] text-[#7c8b9e] mb-1">URL do Realtime Database</label>
              <input id="eq-cloud-url-inp" type="url" placeholder="https://meu-cripto-default-rtdb.firebaseio.com"
                class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#00d992] px-3 py-2 text-xs text-white outline-none select-text" />
            </div>
            <div>
              <label class="block text-[10px] text-[#7c8b9e] mb-1">Database Secret / Token (Opcional — deixe vazio no Modo Teste)</label>
              <input id="eq-cloud-secret-inp" type="password" placeholder="Opcional"
                class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#38bdf8] px-3 py-2 text-xs text-white outline-none select-text" />
            </div>
            <label class="flex items-center gap-2 text-[11px] cursor-pointer pt-1">
              <input id="eq-cloud-autoremote-chk" type="checkbox" class="accent-[#00d992]" />
              <span>Pedir moeda automaticamente ao PC na nuvem quando abrir no gráfico</span>
            </label>
          </div>

          <div id="eq-cloud-test-msg" class="hidden rounded-xl px-3 py-2 text-[10.5px] border"></div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button id="eq-cloud-pull-now" type="button" class="px-3 py-2 rounded-xl bg-[#f5b700]/20 border border-[#f5b700]/45 text-[#f5b700] font-bold text-[11px]">
              ⚡ Pedir Moeda Atual p/ Nuvem
            </button>
            <div class="flex items-center gap-2">
              <button id="eq-cloud-disable" type="button" class="px-3 py-2 rounded-xl bg-[#171e28] text-[#ff4d6d] font-bold text-[11px]">Desligar</button>
              <button id="eq-cloud-save-test" type="button" class="px-4 py-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[11px]">
                🧪 Testar &amp; Salvar
              </button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      document.getElementById('eq-cloud-close').onclick = () => modal.classList.add('hidden');
      document.getElementById('eq-cloud-disable').onclick = () => {
        saveConfig({ enabled: false });
        modal.classList.add('hidden');
        notifyToast('☁️ Sincronia em nuvem pausada.', 'info');
      };
      document.getElementById('eq-cloud-pull-now').onclick = async () => {
        const curSym = window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'BTCUSDT';
        modal.classList.add('hidden');
        await requestRemoteTimelineHarvest(curSym, false);
      };
      document.getElementById('eq-cloud-save-test').onclick = async () => {
        const urlVal = document.getElementById('eq-cloud-url-inp').value;
        const secVal = document.getElementById('eq-cloud-secret-inp').value;
        const autoRem = document.getElementById('eq-cloud-autoremote-chk').checked;
        const msgBox = document.getElementById('eq-cloud-test-msg');
        msgBox.classList.remove('hidden');
        msgBox.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#38bdf8]/40 bg-[#38bdf8]/10 text-[#38bdf8]';
        msgBox.textContent = '⏳ Testando gravação e leitura na nuvem...';

        const res = await testCloudConnection(urlVal, secVal);
        if (res.ok) {
          saveConfig({ autoRemoteRequest: autoRem, enabled: true });
          msgBox.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#00d992]/40 bg-[#00d992]/10 text-[#00d992]';
          msgBox.textContent = '✅ Nuvem conectada com sucesso! Puxando dados da moeda atual...';
          const curSym = window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'BTCUSDT';
          pullCoinFromCloud(curSym, { force: true });
          setTimeout(() => modal.classList.add('hidden'), 900);
        } else {
          msgBox.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#ff4d6d]/40 bg-[#ff4d6d]/10 text-[#ff4d6d]';
          msgBox.textContent = `❌ ${res.reason}`;
        }
      };
    }

    document.getElementById('eq-cloud-url-inp').value = state.cfg.dbUrl || '';
    document.getElementById('eq-cloud-secret-inp').value = state.cfg.authSecret || '';
    document.getElementById('eq-cloud-autoremote-chk').checked = state.cfg.autoRemoteRequest !== false;
    document.getElementById('eq-cloud-test-msg')?.classList.add('hidden');
    modal.classList.remove('hidden');
  }

  /* =========================================================================
   * 5. AUTO-SYNC CONTÍNUO QUANDO VOCÊ ENTRA OU TROCA DE MOEDA NO GRÁFICO
   * ========================================================================= */
  function startLiveCloudWatcher() {
    if (state.watchTimer) clearInterval(state.watchTimer);

    const checkActiveCoin = (force = false) => {
      if (!isConfigured() || document.hidden) return;
      const curSym = normSym(
        window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol ||
        document.getElementById('sym-input')?.value ||
        ''
      );
      if (!curSym) return;
      const changedCoin = curSym !== state.lastPulledSym;
      state.lastPulledSym = curSym;
      pullCoinFromCloud(curSym, {
        force: force || changedCoin,
        allowRemoteQueue: changedCoin
      });
    };

    // Dispara imediatamente ao trocar de símbolo no chart.html
    document.getElementById('sym-form')?.addEventListener('submit', () => {
      setTimeout(() => checkActiveCoin(true), 250);
    });
    document.getElementById('side-panel-watchlist')?.addEventListener('click', () => {
      setTimeout(() => checkActiveCoin(true), 250);
    });
    window.addEventListener('focus', () => checkActiveCoin(false));

    setTimeout(() => {
      updateCloudBadgeUI();
      checkActiveCoin(true);
    }, 700);

    // Mantém sincronia leve a cada 12s enquanto você está analisando a moeda aberta
    state.watchTimer = setInterval(() => checkActiveCoin(false), 12000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startLiveCloudWatcher);
    } else {
      startLiveCloudWatcher();
    }
  }

  return {
    VERSION: '1.0.0',
    CLOUD_CFG_KEY,
    getConfig,
    saveConfig,
    isConfigured,
    openCloudModal,
    testCloudConnection,
    pushTimelineToCloud,
    pushCoinPanelToCloud,
    pullCoinFromCloud,
    requestRemoteTimelineHarvest
  };
});

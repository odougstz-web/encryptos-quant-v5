/**
 * Sincronização de Timeline e painéis via Firebase Realtime Database REST.
 * A configuração é compartilhada com o userscript pela chave eq_cloud_sync_cfg_v1.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EncryptosCloudSync = factory();
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_STALE_MS = 4 * 60 * 1000;
  const REQUEST_FAILED = Symbol('cloud request failed');
  const state = {
    cfg: loadConfig(),
    lastPulledSym: '',
    lastPulledTsBySym: new Map(),
    configVersion: 0,
    watchTimer: null,
    pollingRemoteId: 0,
    liveStream: null,
    liveStreamSym: ''
  };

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
    try {
      const parsed = new URL(u);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch (_) { return ''; }
  }

  function loadConfig() {
    const fallback = { enabled: true, dbUrl: '', authSecret: '', autoRemoteRequest: true };
    try {
      const saved = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...fallback, ...saved, dbUrl: sanitizeDbUrl(saved.dbUrl || '') };
    } catch (_) {}
    return fallback;
  }

  function getConfig() { return { ...state.cfg }; }
  function isConfigured(cfg = state.cfg) { return Boolean(cfg.enabled && cfg.dbUrl && cfg.dbUrl.startsWith('https://')); }

  function saveConfig(partial = {}) {
    const previous = state.cfg;
    state.cfg = { ...state.cfg, ...partial };
    state.cfg.dbUrl = sanitizeDbUrl(state.cfg.dbUrl);
    try { localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(state.cfg)); } catch (_) {}
    if (previous.dbUrl !== state.cfg.dbUrl || previous.authSecret !== state.cfg.authSecret || previous.enabled !== state.cfg.enabled) {
      state.configVersion++;
      state.lastPulledTsBySym.clear();
      state.lastPulledSym = '';
      state.pollingRemoteId++;
      closeStream();
    }
    updateCloudBadgeUI();
    window.dispatchEvent(new CustomEvent('eq:cloud-config-updated', { detail: getConfig() }));
    return getConfig();
  }

  function buildEndpoint(path, opts = {}, cfg = state.cfg) {
    if (!isConfigured(cfg)) return '';
    const base = `${cfg.dbUrl}/encryptos_v5/${String(path || '').replace(/^\/+/, '')}.json`;
    const params = [];
    const secret = String(cfg.authSecret || '').trim();
    if (secret) params.push(`auth=${encodeURIComponent(secret)}`);
    if (opts.sse) params.push('sse=1');
    return params.length ? `${base}?${params.join('&')}` : base;
  }

  function readLocalCoinCache(sym) {
    try {
      return {
        tl: JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${sym}`) || 'null'),
        coin: JSON.parse(localStorage.getItem(`eq_cloud_cache_coin_${sym}`) || 'null')
      };
    } catch (_) { return { tl: null, coin: null }; }
  }

  function writeLocalCoinCache(sym, kind, payload) {
    try { localStorage.setItem(`eq_cloud_cache_${kind}_${sym}`, JSON.stringify(payload)); } catch (_) {}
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
      if (document.body) document.body.appendChild(el);
    }
    if (!el.parentNode && document.body) document.body.appendChild(el);
    el.style.color = tone === 'error' ? '#ff4d6d' : tone === 'info' ? '#38bdf8' : '#00d992';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._tm);
    el._tm = setTimeout(() => { el.style.opacity = '0'; }, 3200);
  }

  async function cloudRequest(path, method = 'GET', bodyObj = null, cfg = state.cfg) {
    const url = buildEndpoint(path, {}, cfg);
    if (!url) return REQUEST_FAILED;
    try {
      const opts = { method, headers: { Accept: 'application/json' } };
      if (bodyObj !== null && method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(bodyObj);
      }
      const res = await fetch(url, opts);
      return res.ok ? await res.json() : REQUEST_FAILED;
    } catch (_) { return REQUEST_FAILED; }
  }

  async function testCloudConnection(customUrl, customSecret, options = {}) {
    const cfg = {
      ...state.cfg,
      enabled: true,
      dbUrl: sanitizeDbUrl(customUrl === undefined ? state.cfg.dbUrl : customUrl),
      authSecret: customSecret === undefined ? state.cfg.authSecret : String(customSecret || '').trim()
    };
    if (!isConfigured(cfg)) return { ok: false, reason: 'Informe uma URL HTTPS válida do Firebase Realtime Database.' };
    const payload = { status: 'OK', testedAt: Date.now(), client: 'EncryptosQuantV5' };
    const res = await cloudRequest('healthcheck', 'PUT', payload, cfg);
    if (!res || res.status !== 'OK') return { ok: false, reason: 'Falha ao gravar. Verifique a URL e as permissões do banco.' };
    saveConfig({ dbUrl: cfg.dbUrl, authSecret: cfg.authSecret, enabled: true, ...(options.autoRemoteRequest === undefined ? {} : { autoRemoteRequest: options.autoRemoteRequest }) });
    return { ok: true, ts: res.testedAt };
  }

  async function pushTimelineToCloud(symbol, timelinePack) {
    if (!timelinePack || !Array.isArray(timelinePack.rows) || !timelinePack.rows.length) return false;
    const sym = normSym(symbol || timelinePack.symbol);
    const rows = timelinePack.rows.slice(-240);
    const payload = { __timeline: true, symbol: sym, count: rows.length, ts: Number(timelinePack.ts) || Date.now(), updatedIso: new Date().toISOString(), rows };
    writeLocalCoinCache(sym, 'tl', payload);
    if (!isConfigured()) return false;
    const res = await cloudRequest(`timelines/${sym}`, 'PUT', payload);
    return Boolean(res && res.symbol === sym);
  }

  async function pushCoinPanelToCloud(symbol, coinObj) {
    if (!coinObj || typeof coinObj !== 'object') return false;
    const sym = normSym(symbol);
    const payload = { symbol: sym, ts: Date.now(), data: coinObj };
    writeLocalCoinCache(sym, 'coin', payload);
    if (!isConfigured()) return false;
    const res = await cloudRequest(`coins/${sym}`, 'PUT', payload);
    return res !== REQUEST_FAILED && Boolean(res);
  }

  function applyTimelinePayload(sym, tlCloud, force = false, autoRunAi = false) {
    if (!tlCloud || !Array.isArray(tlCloud.rows) || !tlCloud.rows.length) return false;
    const ts = Number(tlCloud.ts) || 0;
    const prevTs = state.lastPulledTsBySym.get(sym) || 0;
    if (ts < prevTs || (!force && ts === prevTs)) return false;
    state.lastPulledTsBySym.set(sym, ts);
    writeLocalCoinCache(sym, 'tl', { ...tlCloud, symbol: sym, ts });
    window.dispatchEvent(new CustomEvent('eq94:timeline-data', { detail: { __timeline: true, symbol: sym, ts, autoRunAi, rows: tlCloud.rows, fromCloud: true } }));
    return true;
  }

  function closeStream() {
    if (state.liveStream) { try { state.liveStream.close(); } catch (_) {} }
    state.liveStream = null;
    state.liveStreamSym = '';
  }

  function connectCoinRealtimeStream(rawSymbol) {
    const sym = normSym(rawSymbol);
    closeStream();
    if (!isConfigured() || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource(buildEndpoint(`timelines/${sym}`, { sse: true }));
      state.liveStream = es;
      state.liveStreamSym = sym;
      es.addEventListener('put', (ev) => {
        try {
          const data = JSON.parse(ev.data || '{}')?.data;
          if (data && Array.isArray(data.rows) && data.rows.length && applyTimelinePayload(sym, data)) {
            updateCloudBadgeUI(sym, data.rows.length, Date.now() - Number(data.ts || 0) <= DEFAULT_STALE_MS);
          }
        } catch (_) {}
      });
      es.onerror = () => {}; // O polling continua ativo se o SSE falhar.
    } catch (_) {}
  }

  function applyCoinPayload(sym, payload) {
    if (!payload || !payload.data || typeof payload.data !== 'object') return false;
    writeLocalCoinCache(sym, 'coin', payload);
    window.dispatchEvent(new CustomEvent('eq94:eassets-data', { detail: { data: { [sym]: payload.data }, fromCloud: true } }));
    return true;
  }

  async function pullCoinFromCloud(rawSymbol, opts = {}) {
    const sym = normSym(rawSymbol);
    const force = Boolean(opts.force);
    const allowRemoteQueue = opts.allowRemoteQueue !== false && state.cfg.autoRemoteRequest;
    const cached = readLocalCoinCache(sym);
    if (cached.tl?.rows?.length) applyTimelinePayload(sym, cached.tl, force);
    applyCoinPayload(sym, cached.coin);
    if (!isConfigured()) return { foundTimeline: Boolean(cached.tl), foundCoin: Boolean(cached.coin) };

    const configVersion = state.configVersion;
    const [tlCloud, coinCloud] = await Promise.all([
      cloudRequest(`timelines/${sym}`), cloudRequest(`coins/${sym}`)
    ]);
    if (configVersion !== state.configVersion || (opts.requireActiveSymbol && state.lastPulledSym !== sym)) {
      return { foundTimeline: false, timelineFresh: false, foundCoin: false, cancelled: true };
    }
    if (tlCloud === REQUEST_FAILED || coinCloud === REQUEST_FAILED) {
      return { foundTimeline: Boolean(cached.tl), timelineFresh: false, foundCoin: Boolean(cached.coin), error: true };
    }
    const foundTimeline = Boolean(tlCloud && Array.isArray(tlCloud.rows) && tlCloud.rows.length);
    const timelineFresh = foundTimeline && Date.now() - Number(tlCloud.ts || 0) <= DEFAULT_STALE_MS;
    if (foundTimeline) applyTimelinePayload(sym, tlCloud, force);
    const foundCoin = applyCoinPayload(sym, coinCloud);
    updateCloudBadgeUI(sym, foundTimeline ? tlCloud.rows.length : (cached.tl?.rows?.length || 0), timelineFresh);
    if (!timelineFresh && allowRemoteQueue) requestRemoteTimelineHarvest(sym, opts.silentQueue !== false);
    return { foundTimeline, timelineFresh: Boolean(timelineFresh), foundCoin, tlCloud };
  }

  async function requestRemoteTimelineHarvest(rawSymbol, silent = true) {
    if (!isConfigured()) { if (!silent) openCloudModal(); return false; }
    const sym = normSym(rawSymbol);
    const reqTs = Date.now();
    const myPollId = ++state.pollingRemoteId;
    const queued = await cloudRequest('remote_queue', 'PUT', { id: `${sym}_${reqTs}`, symbol: sym, ts: reqTs, status: 'PENDING' });
    if (!queued || queued === REQUEST_FAILED) { if (!silent) notifyToast('Não foi possível enviar o pedido à Nuvem.', 'error'); return false; }
    if (!silent) notifyToast(`☁️ Pedido enviado p/ Nuvem (${sym})! Aguardando coletor eAssets...`, 'info');
    for (let step = 0; step < 18; step++) {
      await new Promise((r) => setTimeout(r, 2500));
      if (state.pollingRemoteId !== myPollId) break;
      const tlCloud = await cloudRequest(`timelines/${sym}`);
      if (state.pollingRemoteId !== myPollId) break;
      if (tlCloud && Array.isArray(tlCloud.rows) && tlCloud.rows.length && Number(tlCloud.ts || 0) >= reqTs) {
        applyTimelinePayload(sym, tlCloud, true, !silent);
        updateCloudBadgeUI(sym, tlCloud.rows.length, true);
        notifyToast(`☁️ Timeline ${sym} (${tlCloud.rows.length}m) chegou da Nuvem ao vivo!`, 'success');
        return true;
      }
    }
    if (!silent && state.pollingRemoteId === myPollId) notifyToast(`Timeline ${sym} ainda não chegou da Nuvem.`, 'info');
    return false;
  }

  function updateCloudBadgeUI(sym = '', rowCount = 0, isFresh = false) {
    const btn = document.getElementById('btn-cloud-sync');
    if (!btn || (sym && state.lastPulledSym && sym !== state.lastPulledSym)) return;
    if (!isConfigured()) {
      btn.textContent = '☁️ Nuvem: OFF';
      btn.className = 'shrink-0 px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] font-mono text-[11px] font-semibold text-[#7c8b9e] transition';
    } else if (rowCount > 0) {
      btn.textContent = `☁️ ${rowCount}m${isFresh ? ' ●' : ''}`;
      btn.className = 'shrink-0 px-2.5 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/45 font-mono text-[11px] font-extrabold text-[#00d992] transition';
    } else {
      btn.textContent = '☁️ Nuvem: ON';
      btn.className = 'shrink-0 px-2.5 py-1.5 rounded-xl bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/45 font-mono text-[11px] font-extrabold text-[#38bdf8] transition';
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
          <div class="flex items-center justify-between border-b border-[#202938] pb-2.5"><span class="font-extrabold text-[#38bdf8]">☁️ Nuvem em Tempo Real (Timeline &amp; Painel)</span><button id="eq-cloud-close" type="button" class="w-7 h-7 rounded-lg bg-[#171e28] text-[#7c8b9e] hover:text-white">✕</button></div>
          <div class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5 text-[10.5px] text-[#7c8b9e] space-y-1 leading-relaxed">
            <div class="text-white font-bold">Configure seu Firebase Realtime Database:</div>
            <div>1. Acesse <strong class="text-[#38bdf8]">console.firebase.google.com</strong> e crie um projeto.</div>
            <div>2. Em <strong class="text-white">Build ➔ Realtime Database</strong>, crie o banco.</div>
            <div>3. Copie a URL do banco e cole abaixo.</div>
          </div>
          <div class="space-y-2">
            <div><label for="eq-cloud-url-inp" class="block text-[10px] text-[#7c8b9e] mb-1">URL do Realtime Database</label><input id="eq-cloud-url-inp" type="url" placeholder="https://meu-cripto-default-rtdb.firebaseio.com" class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#00d992] px-3 py-2 text-xs text-white outline-none select-text" /></div>
            <div><label for="eq-cloud-secret-inp" class="block text-[10px] text-[#7c8b9e] mb-1">Database Secret / Token (Opcional)</label><input id="eq-cloud-secret-inp" type="password" placeholder="Opcional" class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#38bdf8] px-3 py-2 text-xs text-white outline-none select-text" /></div>
            <label class="flex items-center gap-2 text-[11px] cursor-pointer pt-1"><input id="eq-cloud-autoremote-chk" type="checkbox" class="accent-[#00d992]" /><span>Pedir moeda automaticamente ao PC na nuvem quando abrir no gráfico</span></label>
          </div>
          <div id="eq-cloud-test-msg" class="hidden rounded-xl px-3 py-2 text-[10.5px] border"></div>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button id="eq-cloud-pull-now" type="button" class="px-3 py-2 rounded-xl bg-[#f5b700]/20 border border-[#f5b700]/45 text-[#f5b700] font-bold text-[11px]">⚡ Pedir Moeda Atual p/ Nuvem</button>
            <div class="flex items-center gap-2"><button id="eq-cloud-disable" type="button" class="px-3 py-2 rounded-xl bg-[#171e28] text-[#ff4d6d] font-bold text-[11px]">Desligar</button><button id="eq-cloud-save-test" type="button" class="px-4 py-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[11px]">🧪 Testar &amp; Salvar</button></div>
          </div>
        </div>`;
      document.body.appendChild(modal);
      document.getElementById('eq-cloud-close').onclick = () => modal.classList.add('hidden');
      document.getElementById('eq-cloud-disable').onclick = () => { saveConfig({ enabled: false }); modal.classList.add('hidden'); notifyToast('☁️ Sincronia em nuvem pausada.', 'info'); };
      document.getElementById('eq-cloud-pull-now').onclick = async () => {
        const sym = window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value || 'BTCUSDT';
        modal.classList.add('hidden');
        await requestRemoteTimelineHarvest(sym, false);
      };
      document.getElementById('eq-cloud-save-test').onclick = async () => {
        const url = document.getElementById('eq-cloud-url-inp').value;
        const secret = document.getElementById('eq-cloud-secret-inp').value;
        const autoRemoteRequest = document.getElementById('eq-cloud-autoremote-chk').checked;
        const msg = document.getElementById('eq-cloud-test-msg');
        msg.classList.remove('hidden');
        msg.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#38bdf8]/40 bg-[#38bdf8]/10 text-[#38bdf8]';
        msg.textContent = '⏳ Testando gravação na nuvem...';
        const res = await testCloudConnection(url, secret, { autoRemoteRequest });
        if (res.ok) {
          msg.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#00d992]/40 bg-[#00d992]/10 text-[#00d992]';
          msg.textContent = '✅ Nuvem conectada com sucesso!';
          setTimeout(() => modal.classList.add('hidden'), 900);
        } else {
          msg.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#ff4d6d]/40 bg-[#ff4d6d]/10 text-[#ff4d6d]';
          msg.textContent = `❌ ${res.reason}`;
        }
      };
    }
    document.getElementById('eq-cloud-url-inp').value = state.cfg.dbUrl || '';
    document.getElementById('eq-cloud-secret-inp').value = state.cfg.authSecret || '';
    document.getElementById('eq-cloud-autoremote-chk').checked = state.cfg.autoRemoteRequest !== false;
    document.getElementById('eq-cloud-test-msg')?.classList.add('hidden');
    modal.classList.remove('hidden');
  }

  function startLiveCloudWatcher() {
    if (state.watchTimer) clearInterval(state.watchTimer);
    const checkActiveCoin = (force = false) => {
      if (!isConfigured() || document.hidden) return;
      const raw = window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol || document.getElementById('sym-input')?.value;
      if (!raw) return;
      const sym = normSym(raw);
      const changed = sym !== state.lastPulledSym;
      if (changed) {
        state.pollingRemoteId++;
        state.lastPulledSym = sym;
        connectCoinRealtimeStream(sym);
      }
      pullCoinFromCloud(sym, { force: force || changed, allowRemoteQueue: changed, requireActiveSymbol: true });
    };
    window.addEventListener('eq:chart-context-updated', () => checkActiveCoin(true));
    window.addEventListener('eq:cloud-config-updated', () => checkActiveCoin(true));
    window.addEventListener('focus', () => checkActiveCoin(false));
    setTimeout(() => { updateCloudBadgeUI(); checkActiveCoin(true); }, 700);
    state.watchTimer = setInterval(() => checkActiveCoin(false), 12000);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startLiveCloudWatcher);
    else startLiveCloudWatcher();
  }

  return { VERSION: '1.0.0', CLOUD_CFG_KEY, getConfig, saveConfig, isConfigured, openCloudModal, testCloudConnection, pushTimelineToCloud, pushCoinPanelToCloud, pullCoinFromCloud, requestRemoteTimelineHarvest };
});

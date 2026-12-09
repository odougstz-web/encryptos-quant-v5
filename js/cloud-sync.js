/**
 * MOTOR DE NUVEM ULTRA-LEVE — js/cloud-sync.js (v2.7.1)
 * Zero Build Step | Carrega automaticamente js/futures-6pillars-enhancer.js em index, chart e backtest!
 */
(function (root) {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  const DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';

  const state = {
    cfg: loadConfig(),
    coins: {},
    meta: null,
    hb: null,
    lastTs: 0,
    syncCount: 0,
    timer: null
  };

  function normSym(raw) {
    let s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s && !s.endsWith('USDT') && !s.endsWith('USDC')) s += 'USDT';
    return s || 'BTCUSDT';
  }

  function numVal(v) {
    if (Array.isArray(v)) {
      if (!v.length) return null;
      const last = v[v.length - 1];
      const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : null;
    }
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  }

  function sanitizeDbUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let u = raw.trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
    const mCfg = u.match(/databaseURL\s*:\s*["']([^"']+)["']/i);
    if (mCfg?.[1]) u = mCfg[1].trim();
    const mProj = u.match(/console\.firebase\.google\.com\/.*\/project\/([a-z0-9-]+)/i);
    if (mProj?.[1]) return `https://${mProj[1]}-default-rtdb.firebaseio.com`;
    u = u.replace(/\/encryptos_v5.*$/i, '').replace(/\.json(?:\?.*)?$/i, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    try {
      const p = new URL(u);
      return (p.protocol === 'https:' || p.protocol === 'http:') ? p.origin + p.pathname.replace(/\/+$/, '') : '';
    } catch (_) { return ''; }
  }

  function loadConfig() {
    const base = { enabled: true, dbUrl: DEFAULT_DB_URL, authSecret: '', autoRemoteRequest: true };
    try {
      const s = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (s && typeof s === 'object') {
        return { ...base, ...s, dbUrl: sanitizeDbUrl(s.dbUrl || '') || DEFAULT_DB_URL };
      }
    } catch (_) {}
    return base;
  }

  function saveConfig(partial = {}) {
    state.cfg = { ...state.cfg, ...partial };
    state.cfg.dbUrl = sanitizeDbUrl(state.cfg.dbUrl) || DEFAULT_DB_URL;
    try { localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(state.cfg)); } catch (_) {}
    updateBadge();
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
    return { ...state.cfg };
  }

  function isConfigured() {
    return Boolean(state.cfg.enabled && state.cfg.dbUrl && state.cfg.dbUrl.startsWith('https://'));
  }

  async function cloudReq(path, method = 'GET', body = null, custom = null) {
    const dbUrl = custom?.dbUrl || state.cfg.dbUrl;
    const sec = custom?.authSecret !== undefined ? custom.authSecret : (state.cfg.authSecret || '');
    if (!dbUrl || (!custom?.force && !state.cfg.enabled)) return { ok: false, status: 0, data: null, err: 'OFF' };
    const clean = String(path || '').replace(/^\/+/, '');
    const url = `${dbUrl.replace(/\/+$/, '')}/encryptos_v5/${clean}.json${sec ? '?auth=' + encodeURIComponent(sec) : ''}`;
    try {
      const opts = { method, cache: 'no-store', headers: { Accept: 'application/json' } };
      if (body !== null && method !== 'GET') {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
      const res = await fetch(url, opts);
      const txt = await res.text().catch(() => '');
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
      return { ok: res.ok, status: res.status, data, err: res.ok ? '' : (data?.error || txt.slice(0, 120)) };
    } catch (e) {
      return { ok: false, status: 0, data: null, err: String(e?.message || 'Erro de rede') };
    }
  }

  function toast(msg, isErr = false) {
    if (root.__EQ_CHART_BRIDGE__?.toast) {
      root.__EQ_CHART_BRIDGE__.toast(msg, isErr ? 'err' : 'ok');
      return;
    }
    let el = document.getElementById('eq-cloud-mini-toast');
    if (!el && document.body) {
      el = document.createElement('div');
      el.id = 'eq-cloud-mini-toast';
      el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:2147483647;padding:8px 12px;border-radius:12px;font:700 11px monospace;background:#11161d;border:1px solid #38bdf8;box-shadow:0 8px 24px rgba(0,0,0,.7);pointer-events:none;transition:opacity .2s;';
      document.body.appendChild(el);
    }
    if (!el) return;
    el.style.color = isErr ? '#ff4d6d' : '#00d992';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 3000);
  }

  function isTyping() {
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    if (!a) return false;
    const t = (a.tagName || '').toUpperCase();
    return t === 'TEXTAREA' || t === 'SELECT' || (t === 'INPUT' && !['button', 'checkbox', 'radio', 'submit'].includes(a.type));
  }

  function ingestBatch(batch, force = false) {
    const raw = batch?.coins || batch?.data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const ts = Number(batch.ts || Date.now());
    if (!force && ts <= state.lastTs && state.syncCount > 0) { updateBadge(); return false; }

    const pure = {};
    const forScanner = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v !== 'object') continue;
      const sym = normSym(k);
      if (sym.length < 5) continue;
      pure[sym] = v;
      const copy = { ...v };
      if (!Array.isArray(copy['trades_second:1m'])) {
        const live = numVal(copy['trades_second:1m'] ?? copy.trades_second);
        const base = Math.max(0.25, numVal(copy['trades_second:30m']) || numVal(copy['trades_second:5m']) || live || 1);
        if (live !== null) copy['trades_second:1m'] = [base, base, base, base, live];
      }
      forScanner[sym] = copy;
    }

    const cnt = Object.keys(pure).length;
    if (!cnt) return false;

    const isFirst = force || state.syncCount === 0;
    state.lastTs = ts;
    state.coins = pure;
    state.meta = { ts, coinCount: cnt, format: batch.format || 'compacted', source: batch.source || 'Cloud-15s' };
    root.__ENCRYPTOS_CLOUD_LATEST__ = { ...state.meta, coins: pure };
    try { localStorage.setItem(CLOUD_LATEST_KEY, JSON.stringify(root.__ENCRYPTOS_CLOUD_LATEST__)); } catch (_) {}

    root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { data: pure, ts, coinCount: cnt, fromCloud: true } }));

    if (typeof root.onEAssetsSync === 'function' && (isFirst || !isTyping())) {
      const hr = new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      Promise.resolve(root.onEAssetsSync(JSON.stringify({ data: forScanner }), `☁️ Nuvem Live ${hr}`)).finally(() => {
        if (!isFirst) {
          document.getElementById('parseProgressWrap')?.classList.add('hidden');
          ['toastContainer', 'toast-wrap'].forEach((id) => {
            const w = document.getElementById(id);
            if (w) Array.from(w.children).forEach((c) => { if (/moedas processadas|Scanner sincronizado/i.test(c.textContent || '')) c.remove(); });
          });
        }
      });
      state.syncCount++;
    }
    updateBadge();
    return true;
  }

  async function pullStandardizedBatchFromCloud(force = false) {
    if (!isConfigured()) { updateBadge(); return { ok: false, coinCount: 0 }; }
    const r = await cloudReq('standardized_latest', 'GET');
    if (r.ok && r.data) ingestBatch(r.data, force);
    updateBadge();
    return { ok: r.ok, coinCount: Object.keys(state.coins).length };
  }

  async function testCloudConnection(rawUrl, rawSec) {
    const clean = sanitizeDbUrl(rawUrl || state.cfg.dbUrl || DEFAULT_DB_URL);
    if (!clean) return { ok: false, reason: 'URL inválida. Use https://seu-banco.firebaseio.com' };
    let sec = String(rawSec ?? state.cfg.authSecret ?? '').trim();
    let r = await cloudReq('standardized_latest', 'GET', null, { dbUrl: clean, authSecret: sec, force: true });
    if ((r.status === 401 || r.status === 403) && sec) {
      const retry = await cloudReq('standardized_latest', 'GET', null, { dbUrl: clean, authSecret: '', force: true });
      if (retry.ok) { sec = ''; r = retry; }
    }
    if (r.status === 401 || r.status === 403) {
      return { ok: false, reason: 'HTTP 401 (Permissão negada). No Firebase ➔ Realtime Database ➔ Regras, publique {"rules":{".read":true,".write":true}}.' };
    }
    if (!r.ok) return { ok: false, reason: `Falha HTTP ${r.status || 'CORS'} (${r.err}). Confira o link no topo de Realtime Database ➔ Dados.` };
    saveConfig({ dbUrl: clean, authSecret: sec, enabled: true });
    if (r.data) ingestBatch(r.data, true);
    return { ok: true, url: clean, coinCount: Object.keys(state.coins).length };
  }

  async function pullCoinFromCloud(rawSym) {
    const sym = normSym(rawSym);
    if (state.coins[sym]) {
      root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { [sym]: state.coins[sym], fromCloud: true } }));
    }
    if (!isConfigured()) return { foundTimeline: false };
    const tl = await cloudReq(`timelines/${sym}`, 'GET');
    if (tl.ok && Array.isArray(tl.data?.rows) && tl.data.rows.length) {
      try { localStorage.setItem(`eq_cloud_cache_tl_${sym}`, JSON.stringify(tl.data)); } catch (_) {}
      root.dispatchEvent?.(new CustomEvent('eq94:timeline-data', { detail: { ...tl.data, symbol: sym, fromCloud: true } }));
      return { foundTimeline: true, tlCloud: tl.data };
    }
    return { foundTimeline: false };
  }

  async function requestRemoteTimelineHarvest(rawSym, silent = true) {
    if (!isConfigured()) { if (!silent) openCloudModal(); return false; }
    const sym = normSym(rawSym);
    const ts = Date.now();
    await cloudReq('remote_queue', 'PUT', { id: `${sym}_${ts}`, symbol: sym, ts, status: 'PENDING' });
    if (!silent) toast(`☁️ Pedido Timeline 1m enviado (${sym})!`);
    return true;
  }

  function updateBadge() {
    if (typeof document === 'undefined') return;
    const btn = document.getElementById('btn-cloud-sync');
    if (!btn) return;
    btn.onclick = (e) => { e?.preventDefault(); openCloudModal(); };
    if (!isConfigured()) { btn.textContent = '☁️ OFF'; return; }
    const cnt = Object.keys(state.coins).length;
    const live = cnt > 0 && (Date.now() - state.lastTs) < 95000;
    btn.textContent = cnt > 0 ? (live ? `☁️ LIVE • ${cnt}m` : `☁️ ${cnt}m`) : '☁️ Nuvem';
  }

  function openCloudModal() {
    let m = document.getElementById('eq-cloud-modal-v27');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-cloud-modal-v27';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;padding:12px;font-family:monospace;';
      m.innerHTML = `
        <div style="width:100%;max-width:440px;background:#11161d;border:1px solid #38bdf8;border-radius:16px;padding:14px;color:#edf2f7;font-size:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <strong style="color:#38bdf8;">☁️ Nuvem Firebase 15s (v2.7.1 Leve)</strong>
            <button id="eq-cm-close" type="button" style="background:#171e28;color:#fff;border:0;border-radius:8px;padding:4px 9px;">✕</button>
          </div>
          <div id="eq-cm-status" style="background:#090c10;border:1px solid #202938;border-radius:10px;padding:8px;margin-bottom:8px;font-size:11px;color:#7c8b9e;"></div>
          <input id="eq-cm-url" type="url" placeholder="https://encryptos-cloud-default-rtdb.firebaseio.com" style="width:100%;background:#090c10;color:#fff;border:1px solid #202938;border-radius:10px;padding:8px;font:11px monospace;margin-bottom:6px;box-sizing:border-box;" />
          <input id="eq-cm-sec" type="text" placeholder="Secret (Deixe vazio no Modo Teste)" style="width:100%;background:#090c10;color:#fff;border:1px solid #202938;border-radius:10px;padding:8px;font:11px monospace;margin-bottom:8px;box-sizing:border-box;" />
          <div id="eq-cm-msg" style="display:none;padding:8px;border-radius:10px;margin-bottom:8px;font-size:11px;"></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;">
            <button id="eq-cm-rules" type="button" style="background:#171e28;color:#38bdf8;border:1px solid #38bdf8;border-radius:10px;padding:7px 10px;font-weight:700;">📋 Copiar Regras</button>
            <button id="eq-cm-pull" type="button" style="background:#00d99222;color:#00d992;border:1px solid #00d992;border-radius:10px;padding:7px 10px;font-weight:700;">🔄 Puxar 50m</button>
            <button id="eq-cm-save" type="button" style="background:linear-gradient(90deg,#00d992,#38bdf8);color:#090c10;border:0;border-radius:10px;padding:7px 14px;font-weight:800;">💾 Salvar</button>
          </div>
        </div>`;
      document.body.appendChild(m);
      document.getElementById('eq-cm-close').onclick = () => { m.style.display = 'none'; };
      document.getElementById('eq-cm-rules').onclick = () => {
        navigator.clipboard?.writeText('{\n  "rules": {\n    ".read": true,\n    ".write": true\n  }\n}').catch(() => {});
        toast('📋 Regras copiadas! Cole na aba Regras do Firebase.');
      };
      document.getElementById('eq-cm-pull').onclick = async () => {
        const r = await pullStandardizedBatchFromCloud(true);
        toast(r.coinCount ? `☁️ ${r.coinCount} moedas carregadas!` : '⚠️ Banco ainda vazio — rode o coletor no GitHub Actions.', !r.coinCount);
      };
      document.getElementById('eq-cm-save').onclick = async () => {
        const box = document.getElementById('eq-cm-msg');
        box.style.display = 'block';
        box.style.color = '#38bdf8';
        box.textContent = '⏳ Conectando ao Firebase...';
        const r = await testCloudConnection(document.getElementById('eq-cm-url').value, document.getElementById('eq-cm-sec').value);
        box.style.color = r.ok ? '#00d992' : '#ff4d6d';
        box.textContent = r.ok ? `✅ Conectado! ${r.coinCount} moedas na nuvem.` : `❌ ${r.reason}`;
        if (r.ok) setTimeout(() => { m.style.display = 'none'; }, 900);
      };
    }
    document.getElementById('eq-cm-url').value = state.cfg.dbUrl || DEFAULT_DB_URL;
    document.getElementById('eq-cm-sec').value = state.cfg.authSecret || '';
    document.getElementById('eq-cm-msg').style.display = 'none';
    const cnt = Object.keys(state.coins).length;
    const age = state.lastTs ? Math.round((Date.now() - state.lastTs) / 1000) : null;
    document.getElementById('eq-cm-status').textContent = cnt ? `🟢 ${cnt} moedas em memória (atualizado há ${age}s)` : '🟡 Aguardando sincronia inicial com Firebase...';
    m.style.display = 'flex';
  }

  function ensureEnhancerPluginLoaded() {
    try {
      if (root.EncryptosFuturesEnhancer || typeof document === 'undefined') return;
      const sc = document.createElement('script');
      sc.src = './js/futures-6pillars-enhancer.js?v=4.0';
      sc.async = true;
      (document.head || document.documentElement).appendChild(sc);
    } catch (_) {}
  }

  function boot() {
    ensureEnhancerPluginLoaded();
    try {
      const cached = JSON.parse(localStorage.getItem(CLOUD_LATEST_KEY) || 'null');
      if (cached?.coins) { state.coins = cached.coins; state.meta = cached; state.lastTs = Number(cached.ts || 0); root.__ENCRYPTOS_CLOUD_LATEST__ = cached; }
    } catch (_) {}
    updateBadge();
    if (isConfigured()) pullStandardizedBatchFromCloud(false);
    state.timer = setInterval(() => { if (!document.hidden && isConfigured()) pullStandardizedBatchFromCloud(false); }, 15000);
    root.addEventListener?.('focus', () => { if (isConfigured()) pullStandardizedBatchFromCloud(false); });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  const api = {
    VERSION: '2.7.1',
    getConfig: () => ({ ...state.cfg }),
    saveConfig,
    isConfigured,
    openCloudModal,
    openModal: openCloudModal,
    closeCloudModal: () => { const m = document.getElementById('eq-cloud-modal-v27'); if (m) m.style.display = 'none'; },
    testCloudConnection,
    pullStandardizedBatchFromCloud,
    syncNow: () => pullStandardizedBatchFromCloud(true),
    pullCoinFromCloud,
    requestRemoteTimelineHarvest,
    pushTimelineToCloud: (sym, pk) => cloudReq(`timelines/${normSym(sym)}`, 'PUT', pk),
    pushCoinPanelToCloud: (sym, data) => cloudReq(`coins/${normSym(sym)}`, 'PUT', { symbol: normSym(sym), ts: Date.now(), data }),
    fetchCollectorHeartbeat: async () => (await cloudReq('collector_heartbeat', 'GET')).data,
    getLatestBatch: () => ({ meta: state.meta, coins: state.coins }),
    getCoinSnapshot: (sym) => state.coins[normSym(sym)] || null,
    getCoinTimeline: (sym) => { try { return JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${normSym(sym)}`) || 'null')?.rows || []; } catch (_) { return []; } }
  };

  root.EncryptosCloudSync = api;
  root.CloudSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);

/**
 * MOTOR DE NUVEM ULTRA-LEVE — js/cloud-sync.js (v2.7.5)
 * Zero Build Step | 100% Safari iOS Ready | Stealth Carbono + Semântica 5 Níveis
 *
 * Responsabilidades:
 * 1. Sincronia automática 15s com Firebase RTDB (/encryptos_v5/standardized_latest.json).
 * 2. Auto-derivação matemática de exp_btc (altExp - btcExp) quando omitido no layout do eAssets.
 * 3. Busca e cache local de Timeline 1m por moeda + pedidos remotos (remote_queue).
 * 4. Modal nativo Stealth Carbono (inputs 16px sem auto-zoom no iPhone + safe-area).
 * 5. Auto-carregamento seguro (plug-and-play) nas 3 páginas:
 *    - js/obsidian-hud-fx.js (Acabamento Obsidian HUD & Animações 120fps)
 *    - js/futures-6pillars-enhancer.js (Camada 6 Pilares, BTC Mestre & Liquidez 1.25R)
 *    - js/contextual-strategy-router.js (ML Contextual & Roteador de Estratégias OOS+)
 *    - js/backtest-reality-validator.js (Validador Quant Top 0,1%)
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
    lastTs: 0,
    syncCount: 0,
    timer: null
  };

  /* =========================================================================
   * 1. UTILITÁRIOS PUROS & SANITIZAÇÃO DE URL DO FIREBASE
   * ========================================================================= */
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
    if (mCfg && mCfg[1]) u = mCfg[1].trim();
    const mProj = u.match(/console\.firebase\.google\.com\/.*\/project\/([a-z0-9-]+)/i);
    if (mProj && mProj[1]) return `https://${mProj[1]}-default-rtdb.firebaseio.com`;
    u = u.replace(/\/encryptos_v5.*$/i, '').replace(/\.json(?:\?.*)?$/i, '');
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    try {
      const p = new URL(u);
      return (p.protocol === 'https:' || p.protocol === 'http:')
        ? p.origin + p.pathname.replace(/\/+$/, '')
        : '';
    } catch (_) {
      return '';
    }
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
    try {
      localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(state.cfg));
      root.dispatchEvent?.(new CustomEvent('eq:cloud-config-updated', { detail: { ...state.cfg } }));
    } catch (_) {}
    updateBadge();
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
    return { ...state.cfg };
  }

  function isConfigured() {
    return Boolean(state.cfg.enabled && state.cfg.dbUrl && state.cfg.dbUrl.startsWith('https://'));
  }

  /* =========================================================================
   * 2. CLIENTE REST FIREBASE RTDB & TOAST STEALTH CARBONO
   * ========================================================================= */
  async function cloudReq(path, method = 'GET', body = null, custom = null) {
    const dbUrl = custom?.dbUrl || state.cfg.dbUrl;
    const sec = custom?.authSecret !== undefined ? custom.authSecret : (state.cfg.authSecret || '');
    if (!dbUrl || (!custom?.force && !state.cfg.enabled)) {
      return { ok: false, status: 0, data: null, err: 'OFF' };
    }
    const clean = String(path || '').replace(/^\/+/, '');
    const authQ = sec ? '?auth=' + encodeURIComponent(sec) : '';
    const url = `${dbUrl.replace(/\/+$/, '')}/encryptos_v5/${clean}.json${authQ}`;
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
      return {
        ok: res.ok,
        status: res.status,
        data,
        err: res.ok ? '' : (data?.error || txt.slice(0, 120))
      };
    } catch (e) {
      return { ok: false, status: 0, data: null, err: String(e?.message || 'Erro de rede') };
    }
  }

  function toast(msg, isErr = false) {
    if (root.__EQ_CHART_BRIDGE__?.toast) {
      root.__EQ_CHART_BRIDGE__.toast(msg, isErr ? 'err' : 'ok');
      return;
    }
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('eq-cloud-mini-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-cloud-mini-toast';
      el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:2147483647;padding:9px 13px;border-radius:12px;font:700 11px "JetBrains Mono",monospace;background:#0c0c0e;border:1px solid #32323b;box-shadow:0 12px 28px rgba(0,0,0,.85);pointer-events:none;transition:opacity .22s ease;';
      document.body.appendChild(el);
    }
    el.style.color = isErr ? '#ff1e42' : '#00ff88';
    el.style.borderColor = isErr ? 'rgba(255,30,66,.45)' : 'rgba(0,255,136,.45)';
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

  /* =========================================================================
   * 3. INGESTÃO DO LOTE DE 50 MOEDAS (15S) & TIMELINE SOB DEMANDA
   * ========================================================================= */
  function ingestBatch(batch, force = false) {
    const raw = batch?.coins || batch?.data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const ts = Number(batch.ts || Date.now());
    if (!force && ts <= state.lastTs && state.syncCount > 0) {
      updateBadge();
      return false;
    }

    const pure = {};
    const forScanner = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v !== 'object') continue;
      const sym = normSym(k);
      if (sym.length < 5) continue;
      pure[sym] = { ...v };
      const copy = { ...v };
      if (!Array.isArray(copy['trades_second:1m'])) {
        const live = numVal(copy['trades_second:1m'] ?? copy.trades_second);
        const base = Math.max(0.25, numVal(copy['trades_second:30m']) || numVal(copy['trades_second:5m']) || live || 1);
        if (live !== null) copy['trades_second:1m'] = [base, base, base, base, live];
      }
      forScanner[sym] = copy;
    }

    // Auto-deriva exp_btc = exp(alt) - exp(BTC) somente quando omitido pelo layout do eAssets
    const btcSnap = pure.BTCUSDT || null;
    if (btcSnap) {
      const tfs = ['1m', '5m', '15m', '30m', '1h', '4h', '1D'];
      for (const [sym, obj] of Object.entries(pure)) {
        if (sym === 'BTCUSDT') continue;
        for (let i = 0; i < tfs.length; i++) {
          const tf = tfs[i];
          const ebKey = `exp_btc:${tf}`;
          if (numVal(obj[ebKey]) === null) {
            const altExp = numVal(obj[`exp:${tf}`]);
            const btcExp = numVal(btcSnap[`exp:${tf}`]);
            if (altExp !== null && btcExp !== null) {
              const derived = Number((altExp - btcExp).toFixed(2));
              obj[ebKey] = derived;
              if (forScanner[sym]) forScanner[sym][ebKey] = derived;
            }
          }
        }
      }
    }

    const cnt = Object.keys(pure).length;
    if (!cnt) return false;

    const isFirst = force || state.syncCount === 0;
    state.lastTs = ts;
    state.coins = pure;
    state.meta = { ts, coinCount: cnt, format: batch.format || 'compacted', source: batch.source || 'Cloud-15s' };
    root.__ENCRYPTOS_CLOUD_LATEST__ = { ...state.meta, coins: pure };
    try { localStorage.setItem(CLOUD_LATEST_KEY, JSON.stringify(root.__ENCRYPTOS_CLOUD_LATEST__)); } catch (_) {}

    try {
      root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { data: pure, ts, coinCount: cnt, fromCloud: true } }));
    } catch (_) {}

    if (typeof root.onEAssetsSync === 'function' && (isFirst || !isTyping())) {
      const hr = new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      Promise.resolve(root.onEAssetsSync(JSON.stringify({ data: forScanner }), `☁️ Nuvem Live ${hr}`)).finally(() => {
        if (!isFirst && typeof document !== 'undefined') {
          document.getElementById('parseProgressWrap')?.classList.add('hidden');
          ['toastContainer', 'toast-wrap'].forEach((id) => {
            const w = document.getElementById(id);
            if (w) {
              Array.from(w.children).forEach((c) => {
                if (/moedas processadas|Scanner sincronizado/i.test(c.textContent || '')) c.remove();
              });
            }
          });
        }
        try { root.EncryptosObsidianHUD?.refresh?.(); } catch (_) {}
      });
      state.syncCount++;
    }
    updateBadge();
    return true;
  }

  async function pullStandardizedBatchFromCloud(force = false) {
    if (!isConfigured()) {
      updateBadge();
      return { ok: false, coinCount: 0 };
    }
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
      return { ok: false, reason: 'HTTP 401 (Permissão negada). No Firebase ➔ Realtime Database ➔ Regras, verifique leitura/escrita.' };
    }
    if (!r.ok) {
      return { ok: false, reason: `Falha HTTP ${r.status || 'CORS'} (${r.err}). Confira o link do Realtime Database.` };
    }
    saveConfig({ dbUrl: clean, authSecret: sec, enabled: true });
    if (r.data) ingestBatch(r.data, true);
    return { ok: true, url: clean, coinCount: Object.keys(state.coins).length };
  }

  async function pullCoinFromCloud(rawSym) {
    const sym = normSym(rawSym);
    if (state.coins[sym]) {
      try {
        root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { [sym]: state.coins[sym], fromCloud: true } }));
      } catch (_) {}
    }
    if (!isConfigured()) return { foundTimeline: false };
    const tl = await cloudReq(`timelines/${sym}`, 'GET');
    if (tl.ok && Array.isArray(tl.data?.rows) && tl.data.rows.length) {
      try { localStorage.setItem(`eq_cloud_cache_tl_${sym}`, JSON.stringify(tl.data)); } catch (_) {}
      try {
        root.dispatchEvent?.(new CustomEvent('eq94:timeline-data', { detail: { ...tl.data, symbol: sym, fromCloud: true } }));
      } catch (_) {}
      return { foundTimeline: true, tlCloud: tl.data };
    }
    return { foundTimeline: false };
  }

  async function requestRemoteTimelineHarvest(rawSym, silent = true) {
    if (!isConfigured()) {
      if (!silent) openCloudModal();
      return false;
    }
    const sym = normSym(rawSym);
    const ts = Date.now();
    await cloudReq('remote_queue', 'PUT', { id: `${sym}_${ts}`, symbol: sym, ts, status: 'PENDING' });
    if (!silent) toast(`☁️ Pedido Timeline 1m enviado (${sym})!`);
    return true;
  }

  /* =========================================================================
   * 4. BADGE & MODAL STEALTH CARBONO (PRETO/CINZA + SEMÂNTICA 5 NÍVEIS + iOS)
   * ========================================================================= */
  function updateBadge() {
    if (typeof document === 'undefined') return;
    const btn = document.getElementById('btn-cloud-sync');
    if (!btn) return;
    btn.onclick = (e) => { e?.preventDefault(); openCloudModal(); };
    if (!isConfigured()) {
      btn.textContent = '☁️ OFF';
      return;
    }
    const cnt = Object.keys(state.coins).length;
    const live = cnt > 0 && (Date.now() - state.lastTs) < 95000;
    btn.textContent = cnt > 0 ? (live ? `☁️ LIVE • ${cnt}m` : `☁️ ${cnt}m`) : '☁️ Nuvem';
  }

  function openCloudModal() {
    if (typeof document === 'undefined' || !document.body) return;
    let m = document.getElementById('eq-cloud-modal-v27');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-cloud-modal-v27';
      m.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.85);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:12px;padding-bottom:max(12px,env(safe-area-inset-bottom));font-family:"JetBrains Mono",monospace;';
      m.onclick = (e) => { if (e.target === m) m.style.display = 'none'; };
      document.body.appendChild(m);
    }

    const cnt = Object.keys(state.coins).length;
    const statusColor = cnt > 0 ? '#00ff88' : '#f97316';
    const statusText = cnt > 0 ? `LIVE (${cnt} moedas)` : 'Aguardando sincronização';

    m.innerHTML = `
      <div style="width:100%;max-width:440px;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:16px;color:#f4f4f5;font-size:12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 24px 56px rgba(0,0,0,.92);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;border-bottom:1px solid #232329;padding-bottom:10px;">
          <strong style="color:#f4f4f5;font-size:12.5px;">☁️ Sincronia Nuvem 15s (Firebase RTDB)</strong>
          <button id="eq-cm-close" type="button" style="background:#141418;color:#8a8a95;border:1px solid #232329;border-radius:9px;padding:4px 10px;font-weight:700;cursor:pointer;">✕</button>
        </div>
        <div style="font-size:11px;color:#8a8a95;margin-bottom:12px;line-height:1.45;font-variant-numeric:tabular-nums;">
          Status atual: <strong style="color:${statusColor};">${statusText}</strong>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
          <input id="eq-cm-url" type="url" value="${state.cfg.dbUrl || DEFAULT_DB_URL}" placeholder="https://encryptos-cloud-default-rtdb.firebaseio.com"
            style="width:100%;background:#050506;color:#f4f4f5;border:1px solid #232329;border-radius:11px;padding:9px 11px;font:16px 'JetBrains Mono',monospace;box-sizing:border-box;outline:none;" />
          <input id="eq-cm-sec" type="password" value="${state.cfg.authSecret || ''}" placeholder="Auth Secret / Token (Opcional)"
            style="width:100%;background:#050506;color:#f4f4f5;border:1px solid #232329;border-radius:11px;padding:9px 11px;font:16px 'JetBrains Mono',monospace;box-sizing:border-box;outline:none;" />
        </div>
        <div id="eq-cm-status" style="display:none;font-size:11px;padding:9px 11px;border-radius:11px;background:#050506;border:1px solid #232329;margin-bottom:12px;font-variant-numeric:tabular-nums;"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button id="eq-cm-pull" type="button" style="background:#141418;color:#f4f4f5;border:1px solid #32323b;border-radius:11px;padding:9px 13px;font-weight:700;font-size:11.5px;cursor:pointer;">🔄 Puxar Agora</button>
          <button id="eq-cm-save" type="button" style="background:#00ff88;color:#050506;border:0;border-radius:11px;padding:9px 15px;font-weight:800;font-size:11.5px;cursor:pointer;">Salvar &amp; Testar</button>
        </div>
      </div>
    `;
    m.style.display = 'flex';

    document.getElementById('eq-cm-close').onclick = () => { m.style.display = 'none'; };
    document.getElementById('eq-cm-pull').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block';
      st.style.color = '#9ca3af';
      st.textContent = '⏳ Puxando standardized_latest...';
      const res = await pullStandardizedBatchFromCloud(true);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Sincronizado (${res.coinCount} moedas)!` : '❌ Não foi possível puxar da nuvem.';
    };
    document.getElementById('eq-cm-save').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block';
      st.style.color = '#9ca3af';
      st.textContent = '⏳ Testando conexão com o Firebase...';
      const res = await testCloudConnection(
        document.getElementById('eq-cm-url').value,
        document.getElementById('eq-cm-sec').value
      );
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Conectado! (${res.coinCount} moedas carregadas)` : `❌ ${res.reason}`;
      if (res.ok) setTimeout(() => { m.style.display = 'none'; }, 750);
    };
  }

  /* =========================================================================
   * 5. AUTO-POLLING 15S & CARREGADOR PLUG-AND-PLAY DOS MICRO-MÓDULOS
   * ========================================================================= */
  function startAutoPolling() {
    if (state.timer) clearInterval(state.timer);
    if (isConfigured()) {
      pullStandardizedBatchFromCloud(true);
    }
    state.timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isConfigured()) pullStandardizedBatchFromCloud(false);
    }, 15000);
  }

  function loadEnhancerModules() {
    if (typeof document === 'undefined') return;
    const loadOnce = (globalName, src) => {
      try {
        if (root[globalName] || document.querySelector(`script[data-eq-mod="${globalName}"]`)) return;
        const sc = document.createElement('script');
        sc.src = src;
        sc.async = true;
        sc.setAttribute('data-eq-mod', globalName);
        sc.onerror = () => {};
        (document.head || document.documentElement).appendChild(sc);
      } catch (_) {}
    };

    // 1. Ativa imediatamente o acabamento Obsidian HUD 120fps nas 3 páginas
    loadOnce('EncryptosObsidianHUD', './js/obsidian-hud-fx.js?v=1.0.0');

    // 2. Carrega em seguida os 6 Pilares, o Roteador ML Contextual e o Validador Quant
    setTimeout(() => {
      loadOnce('EncryptosFuturesEnhancer', './js/futures-6pillars-enhancer.js?v=4.0');
      loadOnce('EncryptosContextRouter', './js/contextual-strategy-router.js?v=1.1.0');
      loadOnce('EncryptosRealityValidator', './js/backtest-reality-validator.js?v=1.0');
    }, 320);
  }

  const api = {
    VERSION: '2.7.5',
    getConfig: () => ({ ...state.cfg }),
    saveConfig,
    isConfigured,
    openCloudModal,
    testCloudConnection,
    pullStandardizedBatchFromCloud,
    pullCoinFromCloud,
    requestRemoteTimelineHarvest,
    getLatestBatch: () => (Object.keys(state.coins).length ? { ...state.meta, coins: state.coins } : null),
    getCoinSnapshot: (sym) => state.coins[normSym(sym)] || null,
    getCoinTimeline: (sym) => {
      try {
        const cached = JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${normSym(sym)}`) || 'null');
        return Array.isArray(cached?.rows) ? cached.rows : [];
      } catch (_) {
        return [];
      }
    }
  };

  root.EncryptosCloudSync = api;

  if (typeof document !== 'undefined') {
    const bootCloud = () => {
      loadEnhancerModules();
      try {
        const cached = JSON.parse(localStorage.getItem(CLOUD_LATEST_KEY) || 'null');
        if (cached?.coins && Object.keys(cached.coins).length) ingestBatch(cached, false);
      } catch (_) {}
      updateBadge();
      startAutoPolling();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootCloud);
    else bootCloud();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
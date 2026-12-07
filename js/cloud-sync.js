/**
 * MOTOR DE NUVEM GRATUITA EM TEMPO REAL — js/cloud-sync.js (v2.0 Universal Feeder)
 * Zero Build Step | Zero API Paga | Compatível com Safari iOS & PC
 *
 * Alimenta automaticamente TODO o ecossistema a cada 15s + Stream SSE em tempo real:
 * 1. /encryptos_v5/standardized_latest.json -> Alimenta index.html, backtest.html, chart.html e backtest-engine.js
 * 2. Acumula série histórica deslizante (Rolling Buffer 15s) + linha de base TPS (1m vs 30m/5m) p/ modo compacted
 * 3. /encryptos_v5/timelines/{SYMBOL}.json + remote_queue -> Alimenta Timeline 1m sob demanda no chart.html
 * 4. /encryptos_v5/collector_heartbeat.json -> Monitora ao vivo a saúde do robô no GitHub Actions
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
  const CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  const CLOUD_ROLLING_KEY = 'eq_cloud_rolling_series_v1';
  const DEFAULT_FIREBASE_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const DEFAULT_STALE_MS = 4 * 60 * 1000; // 4 minutos para considerar Timeline "fresco"
  const BATCH_POLL_MS = 15000;            // Ciclo de 15s sincronizado com o coletor na nuvem
  const MAX_ROLLING_POINTS = 36;          // Histórico deslizante em memória (~9 min de ticks de 15s)

  const state = {
    cfg: loadConfig(),
    lastPulledSym: '',
    lastPulledTsBySym: new Map(),
    watchTimer: null,
    batchTimer: null,
    pollingRemoteId: 0,
    liveStream: null,
    liveStreamSym: '',
    batchStream: null,
    lastBatchTs: 0,
    batchSyncCount: 0,
    latestCoinsMap: {},
    latestMeta: null,
    collectorHeartbeat: null,
    pendingScannerDelivery: null,
    rollingSeries: loadRollingSeries()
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
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch (_) {
      return '';
    }
  }

  function loadConfig() {
    const fallback = {
      enabled: true,
      dbUrl: DEFAULT_FIREBASE_DB_URL,
      authSecret: '',
      autoRemoteRequest: true
    };
    try {
      const saved = JSON.parse(localStorage.getItem(CLOUD_CFG_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        const cleanSavedUrl = sanitizeDbUrl(saved.dbUrl || '');
        return {
          ...fallback,
          ...saved,
          dbUrl: cleanSavedUrl || DEFAULT_FIREBASE_DB_URL
        };
      }
    } catch (_) {}
    return fallback;
  }

  function loadRollingSeries() {
    try {
      const raw = sessionStorage.getItem(CLOUD_ROLLING_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) {}
    return {};
  }

  function saveRollingSeries() {
    try {
      sessionStorage.setItem(CLOUD_ROLLING_KEY, JSON.stringify(state.rollingSeries));
    } catch (_) {}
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
    if (isConfigured()) {
      connectBatchRealtimeStream();
      pullStandardizedBatchFromCloud(true);
    }
    return getConfig();
  }

  function getConfig() {
    return { ...state.cfg };
  }

  function isConfigured() {
    return Boolean(state.cfg.enabled && state.cfg.dbUrl && state.cfg.dbUrl.startsWith('https://'));
  }

  function buildEndpoint(path, opts = {}) {
    if (!isConfigured()) return '';
    const cleanPath = String(path || '').replace(/^\/+/, '');
    const base = `${state.cfg.dbUrl}/encryptos_v5/${cleanPath}.json`;
    const params = [];
    const secret = (state.cfg.authSecret || '').trim();
    if (secret) params.push(`auth=${encodeURIComponent(secret)}`);
    if (opts.sse) params.push('sse=1');
    return params.length ? `${base}?${params.join('&')}` : base;
  }

  function readLocalCoinCache(sym) {
    try {
      const tl = JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${sym}`) || 'null');
      const coin = JSON.parse(localStorage.getItem(`eq_cloud_cache_coin_${sym}`) || 'null');
      return { tl, coin };
    } catch (_) {
      return { tl: null, coin: null };
    }
  }

  function writeLocalCoinCache(sym, kind, payload) {
    try {
      localStorage.setItem(`eq_cloud_cache_${kind}_${sym}`, JSON.stringify(payload));
    } catch (_) {}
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
    if (!timelinePack || !Array.isArray(timelinePack.rows) || !timelinePack.rows.length) {
      return false;
    }
    const sym = normSym(symbol || timelinePack.symbol);
    const slimRows = timelinePack.rows.slice(-240);
    const payload = {
      __timeline: true,
      symbol: sym,
      count: slimRows.length,
      ts: Number(timelinePack.ts) || Date.now(),
      updatedIso: new Date().toISOString(),
      rows: slimRows
    };
    writeLocalCoinCache(sym, 'tl', payload);
    if (!isConfigured()) return false;
    const res = await cloudRequest(`timelines/${sym}`, 'PUT', payload);
    return Boolean(res && res.symbol === sym);
  }

  async function pushCoinPanelToCloud(symbol, coinObj) {
    if (!coinObj || typeof coinObj !== 'object') return false;
    const sym = normSym(symbol);
    const payload = {
      symbol: sym,
      ts: Date.now(),
      data: coinObj
    };
    writeLocalCoinCache(sym, 'coin', payload);
    if (!isConfigured()) return false;
    const res = await cloudRequest(`coins/${sym}`, 'PUT', payload);
    return Boolean(res);
  }

  /* =========================================================================
   * 3B. ALIMENTADOR GLOBAL 15S (50 MOEDAS -> SCANNER, BACKTEST, CHART & MOTOR)
   * ========================================================================= */
  function readScalarNum(v) {
    if (Array.isArray(v)) {
      if (!v.length) return null;
      const last = v[v.length - 1];
      const n = parseFloat(Array.isArray(last) ? last[last.length - 1] : last);
      return Number.isFinite(n) ? n : null;
    }
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  }

  function updateRollingCoinHistory(sym, coinObj, ts) {
    let bucket = state.rollingSeries[sym];
    if (!bucket || typeof bucket !== 'object') {
      bucket = { lastTs: 0, prices: [], oi: [], lsr: [], pts: [] };
      state.rollingSeries[sym] = bucket;
    }
    if (ts > 0 && bucket.lastTs === ts) return bucket;
    bucket.lastTs = ts;

    const price = readScalarNum(coinObj['price:1m'] ?? coinObj.price ?? coinObj['price:5m']);
    const oi = readScalarNum(coinObj['oi:5m'] ?? coinObj.oi);
    const lsr = readScalarNum(coinObj['lsr:5m'] ?? coinObj.lsr);
    const tps1m = readScalarNum(coinObj['trades_second:1m'] ?? coinObj.trades_second);
    const exp5m = readScalarNum(coinObj['exp:5m'] ?? coinObj['exp:1m']);
    const expBtc5m = readScalarNum(coinObj['exp_btc:5m'] ?? coinObj['exp_btc:1m']);

    if (price !== null && price > 0) {
      bucket.prices.push(price);
      if (bucket.prices.length > MAX_ROLLING_POINTS) bucket.prices.shift();
    }
    if (oi !== null && oi > 0) {
      bucket.oi.push(oi);
      if (bucket.oi.length > MAX_ROLLING_POINTS) bucket.oi.shift();
    }
    if (lsr !== null && lsr > 0) {
      bucket.lsr.push(lsr);
      if (bucket.lsr.length > MAX_ROLLING_POINTS) bucket.lsr.shift();
    }
    bucket.pts.push({ ts, price, oi, lsr, tps1m, exp5m, expBtc5m });
    if (bucket.pts.length > MAX_ROLLING_POINTS) bucket.pts.shift();
    return bucket;
  }

  function isUserTypingInControl() {
    if (typeof document === 'undefined') return false;
    const act = document.activeElement;
    if (!act || act === document.body) return false;
    const tag = (act.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const t = (act.type || 'text').toLowerCase();
      return !['button', 'checkbox', 'radio', 'submit'].includes(t);
    }
    return false;
  }

  function suppressSilentTickNoise() {
    try {
      document.getElementById('parseProgressWrap')?.classList.add('hidden');
      const containers = [document.getElementById('toastContainer'), document.getElementById('toast-wrap')];
      for (const wrap of containers) {
        if (!wrap) continue;
        const nodes = Array.from(wrap.children);
        for (const el of nodes) {
          const txt = el.textContent || '';
          if (txt.includes('moedas processadas') || txt.includes('Scanner sincronizado:')) {
            el.remove();
          }
        }
      }
    } catch (_) {}
  }

  function buildScannerCompatiblePayload(pureCoins) {
    const out = {};
    for (const [sym, raw] of Object.entries(pureCoins)) {
      if (!raw || typeof raw !== 'object') continue;
      const copy = {};
      for (const [k, v] of Object.entries(raw)) {
        if (k !== '__cloudHistory') copy[k] = v;
      }

      const hist = state.rollingSeries[sym];

      // No modo compacted ("Rows"), reconstrói a linha de base real 30m/5m para o cálculo exato de tpsRatio!
      if (!Array.isArray(copy['trades_second:1m'])) {
        const liveTps = readScalarNum(copy['trades_second:1m'] ?? copy.trades_second);
        if (liveTps !== null) {
          const tps30m = readScalarNum(copy['trades_second:30m']);
          const tps5m = readScalarNum(copy['trades_second:5m']);
          const baseRef = Math.max(0.25, tps30m !== null && tps30m > 0 ? tps30m : (tps5m !== null && tps5m > 0 ? tps5m : liveTps));
          copy['trades_second:1m'] = [baseRef, baseRef, baseRef, baseRef, baseRef, liveTps];
        }
      }

      if (!Array.isArray(copy['price:1m']) && hist?.prices?.length >= 2) {
        copy['price:1m'] = [...hist.prices];
      }
      if (!Array.isArray(copy['oi:5m']) && hist?.oi?.length >= 2) {
        copy['oi:5m'] = [...hist.oi];
      }
      if (!Array.isArray(copy['lsr:5m']) && hist?.lsr?.length >= 2) {
        copy['lsr:5m'] = [...hist.lsr];
      }

      out[sym] = copy;
    }
    return out;
  }

  function deliverToActiveScannerPage(pureCoins, sourceLabel, isFirstOrManual) {
    if (typeof window === 'undefined' || typeof window.onEAssetsSync !== 'function') return;

    if (!isFirstOrManual && isUserTypingInControl()) {
      state.pendingScannerDelivery = { pureCoins, sourceLabel };
      return;
    }
    state.pendingScannerDelivery = null;

    const scannerCoins = buildScannerCompatiblePayload(pureCoins);
    const jsonStr = JSON.stringify({ data: scannerCoins });
    const silentBgTick = !isFirstOrManual && state.batchSyncCount > 0;

    try {
      const maybePromise = window.onEAssetsSync(jsonStr, sourceLabel);
      if (silentBgTick) {
        suppressSilentTickNoise();
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(() => setTimeout(suppressSilentTickNoise, 25)).catch(() => {});
        } else {
          setTimeout(suppressSilentTickNoise, 25);
        }
      }
      state.batchSyncCount += 1;
    } catch (_) {}
  }

  function ingestStandardizedBatchObject(batch, force = false) {
    if (!batch || typeof batch !== 'object') return false;
    const rawCoins = (batch.coins && typeof batch.coins === 'object' && !Array.isArray(batch.coins))
      ? batch.coins
      : (batch.data && typeof batch.data === 'object' && !Array.isArray(batch.data) ? batch.data : null);

    if (!rawCoins) return false;
    const entries = Object.entries(rawCoins);
    if (!entries.length) return false;

    const batchTs = Number(batch.ts || Date.now());
    if (!force && batchTs > 0 && batchTs <= state.lastBatchTs && state.batchSyncCount > 0) {
      updateCloudBadgeUI();
      return false;
    }

    const isFirstOrManual = force || state.batchSyncCount === 0;
    state.lastBatchTs = batchTs;

    const pureCoins = {};
    const storageCoins = {};
    for (const [k, v] of entries) {
      if (!v || typeof v !== 'object') continue;
      const sym = normSym(k);
      if (!sym || sym.length < 5) continue;
      const hist = updateRollingCoinHistory(sym, v, batchTs);
      storageCoins[sym] = v;
      pureCoins[sym] = {
        ...v,
        __cloudHistory: hist.pts
      };
    }

    const coinCount = Object.keys(pureCoins).length;
    if (!coinCount) return false;

    saveRollingSeries();
    state.latestCoinsMap = pureCoins;
    state.latestMeta = {
      ts: batchTs,
      coinCount,
      format: batch.format || 'compacted',
      source: batch.source || 'Cloud-15s'
    };

    if (typeof window !== 'undefined') {
      window.__ENCRYPTOS_CLOUD_LATEST__ = {
        ...state.latestMeta,
        coins: pureCoins
      };
    }

    try {
      localStorage.setItem(CLOUD_LATEST_KEY, JSON.stringify({
        ...state.latestMeta,
        coins: storageCoins
      }));
    } catch (_) {}

    // 1. Alimenta chart.html (e qualquer listener eq94:eassets-data) com flag fromCloud para evitar eco
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('eq94:eassets-data', {
        detail: {
          data: pureCoins,
          ts: batchTs,
          coinCount,
          fromCloud: true
        }
      }));
      window.dispatchEvent(new CustomEvent('eq:cloud-batch-synced', {
        detail: state.latestMeta
      }));
    }

    // 2. Alimenta index.html e backtest.html automaticamente via window.onEAssetsSync
    const timeStr = new Date(batchTs).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    deliverToActiveScannerPage(pureCoins, `☁️ Nuvem Live ${timeStr}`, isFirstOrManual);

    updateCloudBadgeUI();
    return true;
  }

  async function pullStandardizedBatchFromCloud(force = false) {
    if (!isConfigured()) {
      updateCloudBadgeUI();
      return { ok: false, coinCount: 0 };
    }

    const batch = await cloudRequest('standardized_latest', 'GET');
    if (batch) {
      const updated = ingestStandardizedBatchObject(batch, force);
      return { ok: true, updated, coinCount: Object.keys(state.latestCoinsMap).length };
    }

    updateCloudBadgeUI();
    return { ok: false, coinCount: Object.keys(state.latestCoinsMap).length };
  }

  function connectBatchRealtimeStream() {
    if (state.batchStream) {
      try { state.batchStream.close(); } catch (_) {}
      state.batchStream = null;
    }
    if (!isConfigured() || typeof EventSource === 'undefined') return;
    const url = buildEndpoint('standardized_latest', { sse: true });
    if (!url) return;

    try {
      const es = new EventSource(url);
      state.batchStream = es;
      es.addEventListener('put', (ev) => {
        try {
          const parsed = JSON.parse(ev.data || '{}');
          if (parsed && parsed.data && typeof parsed.data === 'object') {
            ingestStandardizedBatchObject(parsed.data, false);
          }
        } catch (_) {}
      });
      es.onerror = () => {
        // O polling de 15s mantém a entrega contínua caso o Safari suspenda o SSE
      };
    } catch (_) {}
  }

  function hydrateBatchFromLocalStorageCache() {
    try {
      const saved = JSON.parse(localStorage.getItem(CLOUD_LATEST_KEY) || 'null');
      if (saved && saved.coins && typeof saved.coins === 'object' && Object.keys(saved.coins).length > 0) {
        state.latestCoinsMap = saved.coins;
        state.latestMeta = {
          ts: Number(saved.ts || 0),
          coinCount: Object.keys(saved.coins).length,
          format: saved.format || 'compacted',
          source: saved.source || 'Cache Nuvem'
        };
        if (typeof window !== 'undefined') {
          window.__ENCRYPTOS_CLOUD_LATEST__ = { ...state.latestMeta, coins: saved.coins };
        }
        return true;
      }
    } catch (_) {}
    return false;
  }

  function getCoinSnapshot(rawSymbol) {
    const sym = normSym(rawSymbol);
    if (state.latestCoinsMap[sym]) return state.latestCoinsMap[sym];
    const cached = readLocalCoinCache(sym);
    if (cached.coin?.data) return cached.coin.data;
    return null;
  }

  function getCoinTimeline(rawSymbol) {
    const sym = normSym(rawSymbol);
    const cached = readLocalCoinCache(sym);
    return Array.isArray(cached.tl?.rows) ? cached.tl.rows : [];
  }

  function getLatestBatch() {
    return {
      meta: state.latestMeta,
      coins: state.latestCoinsMap
    };
  }

  async function fetchCollectorHeartbeat() {
    if (!isConfigured()) return null;
    const hb = await cloudRequest('collector_heartbeat', 'GET');
    if (hb && typeof hb === 'object') {
      state.collectorHeartbeat = hb;
    }
    return hb;
  }
    }));
    return true;
  }

  function connectCoinRealtimeStream(rawSymbol) {
    const sym = normSym(rawSymbol);
    if (state.liveStream) {
      try { state.liveStream.close(); } catch (_) {}
      state.liveStream = null;
      state.liveStreamSym = '';
    }
    if (!isConfigured() || typeof EventSource === 'undefined') return;
    const url = buildEndpoint(`timelines/${sym}`, { sse: true });
    if (!url) return;

    try {
      const es = new EventSource(url);
      state.liveStream = es;
      state.liveStreamSym = sym;
      es.addEventListener('put', (ev) => {
        try {
          const parsed = JSON.parse(ev.data || '{}');
          const data = parsed?.data;
          if (data && Array.isArray(data.rows) && data.rows.length) {
            const applied = applyTimelinePayload(sym, data, false, false);
            if (applied) {
              const ageMs = Date.now() - Number(data.ts || 0);
              updateCloudBadgeUI(sym, data.rows.length, ageMs <= DEFAULT_STALE_MS);
            }
          }
        } catch (_) {}
      });
      es.onerror = () => {
        // Fallback silencioso para o polling periódico se o navegador fechar o SSE
      };
    } catch (_) {}
  }

  /**
   * Puxa simultaneamente o Timeline 1m e o Snapshot eAssets da moeda na Nuvem
   * e injeta direto no gráfico/backtest via eventos nativos!
   */
  async function pullCoinFromCloud(rawSymbol, opts = {}) {
    const sym = normSym(rawSymbol);
    const force = Boolean(opts.force);
    const allowRemoteQueue = opts.allowRemoteQueue !== false && state.cfg.autoRemoteRequest;

    const cached = readLocalCoinCache(sym);
    if (cached.tl && Array.isArray(cached.tl.rows) && cached.tl.rows.length) {
      applyTimelinePayload(sym, cached.tl, force, false);
      updateCloudBadgeUI(sym, cached.tl.rows.length, (Date.now() - Number(cached.tl.ts || 0)) <= DEFAULT_STALE_MS);
    }
    const memCoin = state.latestCoinsMap[sym] || cached.coin?.data || null;
    if (memCoin && typeof memCoin === 'object') {
      window.dispatchEvent(new CustomEvent('eq94:eassets-data', {
        detail: { [sym]: memCoin, fromCloud: true }
      }));
    }

    if (!isConfigured()) return { foundTimeline: Boolean(cached.tl), foundCoin: Boolean(memCoin) };

    const [tlCloud, coinCloud] = await Promise.all([
      cloudRequest(`timelines/${sym}`, 'GET'),
      state.latestCoinsMap[sym] ? Promise.resolve({ data: state.latestCoinsMap[sym] }) : cloudRequest(`coins/${sym}`, 'GET')
    ]);

    let foundTimeline = false;
    let timelineFresh = false;

    if (tlCloud && Array.isArray(tlCloud.rows) && tlCloud.rows.length > 0) {
      foundTimeline = true;
      const ageMs = Date.now() - Number(tlCloud.ts || 0);
      timelineFresh = ageMs <= DEFAULT_STALE_MS;
      applyTimelinePayload(sym, tlCloud, force, false);
    }

    let foundCoin = false;
    if (coinCloud && coinCloud.data && typeof coinCloud.data === 'object') {
      foundCoin = true;
      writeLocalCoinCache(sym, 'coin', coinCloud);
      window.dispatchEvent(new CustomEvent('eq94:eassets-data', {
        detail: { [sym]: coinCloud.data, fromCloud: true }
      }));
    }

    updateCloudBadgeUI(sym, foundTimeline ? tlCloud.rows.length : (cached.tl?.rows?.length || 0), timelineFresh);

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
          await pullCoinFromCloud(curSym, { force: true });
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
   * 4. BOTÃO AUTO-INJETADO EM TODAS AS PÁGINAS + MODAL DE SAÚDE DO COLETOR
   * ========================================================================= */
  function ensureHeaderCloudButton() {
    if (typeof document === 'undefined') return null;
    let btn = document.getElementById('btn-cloud-sync');
    if (btn) {
      btn.onclick = openCloudModal;
      return btn;
    }

    // Injeta automaticamente no cabeçalho do index.html ou backtest.html sem precisar editar o HTML!
    const anchor =
      document.getElementById('btn-one-tap-paste') ||
      document.querySelector('header button[onclick*="handleOneTapClipboard"]') ||
      document.getElementById('hdrChartProLink');

    if (!anchor || !anchor.parentElement) return null;

    btn = document.createElement('button');
    btn.id = 'btn-cloud-sync';
    btn.type = 'button';
    btn.title = 'Status da Nuvem Firebase 15s & Robô Coletor';
    btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/45 font-mono text-xs font-extrabold text-[#38bdf8] transition shrink-0';
    btn.textContent = '☁️ Nuvem';
    btn.onclick = openCloudModal;
    anchor.parentElement.insertBefore(btn, anchor);
    return btn;
  }

  function updateCloudBadgeUI(sym = '', rowCount = 0, isFresh = false) {
    const btn = ensureHeaderCloudButton();
    if (!btn) return;
    if (!isConfigured()) {
      btn.textContent = '☁️ Nuvem: OFF';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#171e28] hover:bg-[#202938] border border-[#202938] font-mono text-[11px] font-semibold text-[#7c8b9e] transition shrink-0';
      return;
    }

    const batchCount = state.latestMeta?.coinCount || Object.keys(state.latestCoinsMap).length;
    const batchAgeSec = state.lastBatchTs ? Math.max(0, Math.round((Date.now() - state.lastBatchTs) / 1000)) : 9999;
    const batchLive = batchCount > 0 && batchAgeSec <= 90;

    if (rowCount > 0) {
      btn.textContent = `☁️ ${batchCount ? batchCount + 'm · ' : ''}${rowCount}m TL${isFresh ? ' ●' : ''}`;
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/45 font-mono text-[11px] font-extrabold text-[#00d992] transition shrink-0';
    } else if (batchCount > 0) {
      btn.textContent = batchLive ? `☁️ LIVE • ${batchCount}m` : `☁️ ${batchCount}m (${ Math.round(batchAgeSec / 60) }m)`;
      btn.className = batchLive
        ? 'px-2.5 py-1.5 rounded-xl bg-[#00d992]/15 hover:bg-[#00d992]/25 border border-[#00d992]/45 font-mono text-[11px] font-extrabold text-[#00d992] transition shrink-0'
        : 'px-2.5 py-1.5 rounded-xl bg-[#f5b700]/15 hover:bg-[#f5b700]/25 border border-[#f5b700]/45 font-mono text-[11px] font-extrabold text-[#f5b700] transition shrink-0';
    } else {
      btn.textContent = '☁️ Nuvem: ON';
      btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/45 font-mono text-[11px] font-extrabold text-[#38bdf8] transition shrink-0';
    }
  }

  function renderHeartbeatBoxHtml() {
    const hb = state.collectorHeartbeat;
    const meta = state.latestMeta;
    if (!hb && !meta) {
      return '<div class="text-[#7c8b9e]">Verificando sinal do robô no GitHub Actions...</div>';
    }
    const refTs = Number(meta?.ts || hb?.ts || hb?.startedAt || 0);
    const ageSec = refTs ? Math.max(0, Math.round((Date.now() - refTs) / 1000)) : null;
    const isOnline = ageSec !== null && ageSec <= 75;
    const statusTxt = hb?.status === 'HYDRATING_120S'
      ? '🟡 HIDRATANDO PAINEL (120s)'
      : isOnline
        ? '🟢 ROBÔ ONLINE STREAMING (15s)'
        : '🟠 ÚLTIMO SNAPSHOT SALVO (Robô em espera)';

    return `
      <div class="flex flex-wrap items-center justify-between gap-1">
        <strong class="${isOnline ? 'text-[#00d992]' : 'text-[#f5b700]'}">${statusTxt}</strong>
        <span class="text-[#38bdf8]">${ageSec !== null ? `há ${ageSec}s` : '--'}</span>
      </div>
      <div class="text-[#7c8b9e] mt-1">
        Moedas na Nuvem: <strong class="text-white">${meta?.coinCount || hb?.coinLimit || 0}</strong> ·
        Ciclo: <strong class="text-white">#${hb?.cycle || 0}</strong> ·
        Via: <strong class="text-[#38bdf8]">${hb?.lastCaptureVia || meta?.source || 'Firebase'}</strong>
      </div>
    `;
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
            <span class="font-extrabold text-[#38bdf8]">☁️ Alimentação Nuvem 15s (Scanner + Chart + Motor IA)</span>
            <button id="eq-cloud-close" type="button" class="w-7 h-7 rounded-lg bg-[#171e28] text-[#7c8b9e] hover:text-white">✕</button>
          </div>

          <div id="eq-cloud-hb-box" class="bg-[#090c10] border border-[#202938] rounded-xl p-2.5 text-[10.5px] leading-relaxed">
            Verificando status do coletor...
          </div>

          <div class="space-y-2">
            <div>
              <label class="block text-[10px] text-[#7c8b9e] mb-1">URL do seu Firebase Realtime Database (mesma do Secret FIREBASE_DB_URL)</label>
              <input id="eq-cloud-url-inp" type="url" placeholder="https://encryptos-cloud-default-rtdb.firebaseio.com"
                class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#00d992] px-3 py-2 text-xs text-white outline-none select-text" />
            </div>
            <div>
              <label class="block text-[10px] text-[#7c8b9e] mb-1">Database Secret / Token (Opcional — deixe vazio no Modo Teste)</label>
              <input id="eq-cloud-secret-inp" type="password" placeholder="Opcional"
                class="w-full rounded-xl bg-[#090c10] border border-[#202938] focus:border-[#38bdf8] px-3 py-2 text-xs text-white outline-none select-text" />
            </div>
            <label class="flex items-center gap-2 text-[11px] cursor-pointer pt-1">
              <input id="eq-cloud-autoremote-chk" type="checkbox" class="accent-[#00d992]" />
              <span>Solicitar Timeline 1m automaticamente ao robô na nuvem ao abrir moeda no gráfico</span>
            </label>
          </div>

          <div id="eq-cloud-test-msg" class="hidden rounded-xl px-3 py-2 text-[10.5px] border"></div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button id="eq-cloud-force-batch" type="button" class="px-3 py-2 rounded-xl bg-[#00d992]/15 border border-[#00d992]/45 text-[#00d992] font-extrabold text-[11px]">
              🔄 Puxar 50 Moedas Agora
            </button>
            <div class="flex items-center gap-2">
              <button id="eq-cloud-pull-now" type="button" class="px-2.5 py-2 rounded-xl bg-[#f5b700]/20 border border-[#f5b700]/45 text-[#f5b700] font-bold text-[11px]">
                ⚡ Pedir TL 1m
              </button>
              <button id="eq-cloud-disable" type="button" class="px-2.5 py-2 rounded-xl bg-[#171e28] text-[#ff4d6d] font-bold text-[11px]">OFF</button>
              <button id="eq-cloud-save-test" type="button" class="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#00d992] to-[#38bdf8] text-[#090c10] font-extrabold text-[11px]">
                💾 Salvar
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
      document.getElementById('eq-cloud-force-batch').onclick = async () => {
        const res = await pullStandardizedBatchFromCloud(true);
        await fetchCollectorHeartbeat();
        const hbBox = document.getElementById('eq-cloud-hb-box');
        if (hbBox) hbBox.innerHTML = renderHeartbeatBoxHtml();
        if (res.ok && res.coinCount > 0) {
          notifyToast(`☁️ ${res.coinCount} moedas sincronizadas da Nuvem!`, 'success');
          modal.classList.add('hidden');
        } else {
          notifyToast('⚠️ Nenhum pacote em standardized_latest ainda. Confira a URL do Firebase.', 'error');
        }
      };
      document.getElementById('eq-cloud-pull-now').onclick = async () => {
        const curSym =
          window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol ||
          document.getElementById('sym-input')?.value ||
          document.getElementById('reportSymbolSelect')?.value ||
          'BTCUSDT';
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
        msgBox.textContent = '⏳ Conectando ao Firebase e puxando as 50 moedas...';

        const res = await testCloudConnection(urlVal, secVal);
        if (res.ok) {
          saveConfig({ autoRemoteRequest: autoRem, enabled: true });
          const batchRes = await pullStandardizedBatchFromCloud(true);
          msgBox.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#00d992]/40 bg-[#00d992]/10 text-[#00d992]';
          msgBox.textContent = `✅ Conectado! ${batchRes.coinCount || 0} moedas carregadas da nuvem.`;
          setTimeout(() => modal.classList.add('hidden'), 900);
        } else {
          msgBox.className = 'rounded-xl px-3 py-2 text-[10.5px] border border-[#ff4d6d]/40 bg-[#ff4d6d]/10 text-[#ff4d6d]';
          msgBox.textContent = `❌ ${res.reason}`;
        }
      };
    }

    document.getElementById('eq-cloud-url-inp').value = state.cfg.dbUrl || DEFAULT_FIREBASE_DB_URL;
    document.getElementById('eq-cloud-secret-inp').value = state.cfg.authSecret || '';
    document.getElementById('eq-cloud-autoremote-chk').checked = state.cfg.autoRemoteRequest !== false;
    document.getElementById('eq-cloud-test-msg')?.classList.add('hidden');
    const hbBox = document.getElementById('eq-cloud-hb-box');
    if (hbBox) hbBox.innerHTML = renderHeartbeatBoxHtml();
    modal.classList.remove('hidden');

    fetchCollectorHeartbeat().then(() => {
      const box = document.getElementById('eq-cloud-hb-box');
      if (box) box.innerHTML = renderHeartbeatBoxHtml();
    });
  }

  /* =========================================================================
   * 5. AUTO-SYNC CONTÍNUO EM TODAS AS TELAS (INDEX + CHART + BACKTEST)
   * ========================================================================= */
  function startLiveCloudWatcher() {
    if (state.watchTimer) clearInterval(state.watchTimer);
    if (state.batchTimer) clearInterval(state.batchTimer);

    hydrateBatchFromLocalStorageCache();
    ensureHeaderCloudButton();

    const isChartPage = Boolean(document.getElementById('tv-chart-mount') || /\/chart\.html/i.test(window.location.pathname || ''));

    const checkActiveCoin = (force = false) => {
      if (!isConfigured() || document.hidden || !isChartPage) return;
      const curSym = normSym(
        window.__EQ_CHART_BRIDGE__?.getState?.()?.symbol ||
        document.getElementById('sym-input')?.value ||
        ''
      );
      if (!curSym) return;
      const changedCoin = curSym !== state.lastPulledSym;
      if (changedCoin) {
        state.pollingRemoteId += 1;
        connectCoinRealtimeStream(curSym);
      }
      state.lastPulledSym = curSym;
      pullCoinFromCloud(curSym, {
        force: force || changedCoin,
        allowRemoteQueue: changedCoin
      });
    };

    // Espelha apenas capturas locais reais (ignora pacotes vindos da própria nuvem com fromCloud: true)
    window.addEventListener('eq94:timeline-data', (ev) => {
      const pk = ev?.detail;
      if (!pk || pk.fromCloud || !Array.isArray(pk.rows) || !pk.rows.length) return;
      const sym = normSym(pk.symbol || state.lastPulledSym);
      if (sym) pushTimelineToCloud(sym, pk);
    });

    window.addEventListener('eq94:eassets-data', (ev) => {
      const detail = ev?.detail;
      if (!detail || typeof detail !== 'object' || detail.fromCloud) return;
      const sym = normSym(state.lastPulledSym || Object.keys(detail)[0] || '');
      const coinObj = detail[sym] || (detail.data && detail.data[sym]);
      if (sym && coinObj && typeof coinObj === 'object') {
        pushCoinPanelToCloud(sym, coinObj);
      }
    });

    // Aplica imediatamente qualquer pacote retido enquanto o usuário digitava num input
    document.addEventListener('focusout', () => {
      if (state.pendingScannerDelivery && !isUserTypingInControl()) {
        const pending = state.pendingScannerDelivery;
        state.pendingScannerDelivery = null;
        deliverToActiveScannerPage(pending.pureCoins, pending.sourceLabel, false);
      }
    });

    document.getElementById('sym-form')?.addEventListener('submit', () => {
      setTimeout(() => checkActiveCoin(true), 250);
    });
    document.getElementById('side-panel-watchlist')?.addEventListener('click', () => {
      setTimeout(() => checkActiveCoin(true), 250);
    });
    window.addEventListener('eq:chart-context-updated', (ev) => {
      const sym = ev?.detail?.symbol;
      if (sym && normSym(sym) !== state.lastPulledSym) {
        checkActiveCoin(true);
      }
    });
    window.addEventListener('focus', () => {
      pullStandardizedBatchFromCloud(false);
      checkActiveCoin(false);
    });

    // Inicia Stream SSE em tempo real + 1ª puxada das 50 moedas logo após o boot da página
    setTimeout(async () => {
      ensureHeaderCloudButton();
      updateCloudBadgeUI();
      connectBatchRealtimeStream();
      await pullStandardizedBatchFromCloud(true);
      fetchCollectorHeartbeat();
      checkActiveCoin(true);
    }, 850);

    // Loop de segurança de 15s (sincronizado com o coletor)
    state.batchTimer = setInterval(() => {
      if (!document.hidden) pullStandardizedBatchFromCloud(false);
    }, BATCH_POLL_MS);

    if (isChartPage) {
      state.watchTimer = setInterval(() => checkActiveCoin(false), 12000);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startLiveCloudWatcher);
    } else {
      startLiveCloudWatcher();
    }
  }

  return {
    VERSION: '2.0.0',
    CLOUD_CFG_KEY,
    CLOUD_LATEST_KEY,
    getConfig,
    saveConfig,
    isConfigured,
    openCloudModal,
    testCloudConnection,
    pushTimelineToCloud,
    pushCoinPanelToCloud,
    pullCoinFromCloud,
    pullStandardizedBatchFromCloud,
    getLatestBatch,
    getCoinSnapshot,
    getCoinTimeline,
    fetchCollectorHeartbeat,
    requestRemoteTimelineHarvest
  };
});

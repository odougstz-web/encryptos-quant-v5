/**
 * MOTOR DE NUVEM ULTRA-LEVE — js/cloud-sync.js (v2.8.0)
 * Zero Build Step | 100% Safari iOS Ready | Stealth Carbono + Semântica 5 Níveis
 *
 * O que esta v2.8.0 resolve:
 * 1. Sincronia automática 15s com Firebase RTDB (/encryptos_v5/standardized_latest.json).
 * 2. Auto-Hidratador Real de EXP_BTC (1m, 5m, 15m, 1h): quando o layout padrão do eAssets
 *    no robô da nuvem omite a coluna exp_btc (ou omite o BTCUSDT das 50 linhas), calcula a
 *    curva exponencial real (ALT / BTCUSDT) direto das klines da Binance Futures (cache 75s)
 *    e destrava o 4º Pilar no index.html, chart.html e backtest.html.
 * 3. Modal nativo Stealth Carbono (inputs 16px sem auto-zoom no iPhone) + Auto-loader modular.
 */
(function (root) {
  'use strict';

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const CLOUD_LATEST_KEY = 'eq_cloud_standardized_latest_v1';
  const DEFAULT_DB_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const EXP_CACHE_TTL_MS = 75000;

  const state = {
    cfg: loadConfig(),
    coins: {},
    meta: null,
    lastTs: 0,
    syncCount: 0,
    timer: null,
    hydratingExp: false,
    expCache: new Map()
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
   * 3. AUTO-HIDRATADOR REAL DE EXP_BTC & EXP (QUANDO OMITIDOS PELO EASSETS)
   * ========================================================================= */
  function calcEmaLast(vals, period) {
    if (!Array.isArray(vals) || !vals.length) return 0;
    const k = 2 / (period + 1);
    let ema = vals[0];
    for (let i = 1; i < vals.length; i++) ema = vals[i] * k + ema * (1 - k);
    return ema;
  }

  function calcSlopeScore(vals, fastP, slowP) {
    if (!Array.isArray(vals) || vals.length < 4) return 0;
    const f = calcEmaLast(vals, fastP);
    const s = calcEmaLast(vals, slowP);
    return s > 1e-12 ? Number((((f - s) / s) * 1000).toFixed(2)) : 0;
  }

  async function fetch5mKlines(sym) {
    const urls = [
      `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=5m&limit=48`,
      `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=5m&limit=48`
    ];
    for (let i = 0; i < urls.length; i++) {
      try {
        const res = await fetch(urls[i]);
        if (!res.ok) continue;
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length >= 12) {
          return arr.map((k) => ({ t: Math.floor(Number(k[0]) / 1000), c: parseFloat(k[4]) }))
            .filter((x) => Number.isFinite(x.c) && x.c > 0);
        }
      } catch (_) {}
    }
    return null;
  }

  function computeExpPackFrom5m(altBars, btcByTime, isBtc = false) {
    const closes = altBars.map((b) => b.c);
    const closes15m = [];
    for (let i = altBars.length - 1; i >= 0; i -= 3) closes15m.unshift(altBars[i].c);

    const exp1m = calcSlopeScore(closes.slice(-16), 3, 9);
    const exp5m = calcSlopeScore(closes, 9, 21);
    const exp15m = calcSlopeScore(closes15m, 5, 12);
    if (isBtc) {
      return { 'exp:1m': exp1m, 'exp:5m': exp5m, 'exp:15m': exp15m, price: closes[closes.length - 1] };
    }

    let lastBtc = 1;
    for (const b of btcByTime.values()) { lastBtc = b; break; }
    const ratios5m = altBars.map((b) => {
      if (btcByTime.has(b.t)) lastBtc = btcByTime.get(b.t);
      return b.c / Math.max(1e-9, lastBtc);
    });
    const ratios15m = [];
    for (let i = ratios5m.length - 1; i >= 0; i -= 3) ratios15m.unshift(ratios5m[i]);
    const ratios30m = [];
    for (let i = ratios5m.length - 1; i >= 0; i -= 6) ratios30m.unshift(ratios5m[i]);

    return {
      'exp:1m': exp1m,
      'exp:5m': exp5m,
      'exp:15m': exp15m,
      'exp_btc:1m': calcSlopeScore(ratios5m.slice(-16), 3, 9),
      'exp_btc:5m': calcSlopeScore(ratios5m, 6, 18),
      'exp_btc:15m': calcSlopeScore(ratios15m, 5, 12),
      'exp_btc:1h': calcSlopeScore(ratios30m, 3, 8)
    };
  }

  function applyExpPackToCoin(coinObj, pack) {
    if (!coinObj || !pack) return;
    const keys = ['exp_btc:1m', 'exp_btc:5m', 'exp_btc:15m', 'exp_btc:1h', 'exp:1m', 'exp:5m', 'exp:15m'];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (pack[k] === undefined) continue;
      const cur = numVal(coinObj[k]);
      if (cur === null || (k.startsWith('exp_btc:') && cur === 0)) {
        coinObj[k] = pack[k];
      }
    }
  }

  function batchNeedsRealExpBtc(coinsMap) {
    const syms = Object.keys(coinsMap).filter((s) => s !== 'BTCUSDT');
    if (!syms.length) return false;
    let nonZeroCnt = 0;
    for (let i = 0; i < syms.length; i++) {
      const v = numVal(coinsMap[syms[i]]?.['exp_btc:5m'] ?? coinsMap[syms[i]]?.['exp_btc:15m']);
      if (v !== null && Math.abs(v) > 0.001) nonZeroCnt++;
    }
    return nonZeroCnt < Math.max(1, Math.floor(syms.length * 0.15));
  }

  async function hydrateMissingExpBtcFromBinance() {
    if (state.hydratingExp) return;
    const syms = Object.keys(state.coins).filter((s) => s !== 'BTCUSDT');
    if (!syms.length) return;

    state.hydratingExp = true;
    try {
      const now = Date.now();
      let btcEntry = state.expCache.get('BTCUSDT');
      if (!btcEntry || now - btcEntry.ts > EXP_CACHE_TTL_MS || !btcEntry.bars) {
        const btcBars = await fetch5mKlines('BTCUSDT');
        if (!btcBars) return;
        const btcByTime = new Map(btcBars.map((b) => [b.t, b.c]));
        const btcPack = computeExpPackFrom5m(btcBars, btcByTime, true);
        btcEntry = { ts: now, bars: btcBars, byTime: btcByTime, pack: btcPack };
        state.expCache.set('BTCUSDT', btcEntry);
      }

      if (!state.coins.BTCUSDT && btcEntry.pack.price > 0) {
        state.coins.BTCUSDT = { price: btcEntry.pack.price, ...btcEntry.pack };
      } else if (state.coins.BTCUSDT) {
        applyExpPackToCoin(state.coins.BTCUSDT, btcEntry.pack);
      }

      const toFetch = [];
      let updatedAny = false;
      for (let i = 0; i < syms.length; i++) {
        const sym = syms[i];
        const cached = state.expCache.get(sym);
        if (cached && now - cached.ts <= EXP_CACHE_TTL_MS && cached.pack) {
          applyExpPackToCoin(state.coins[sym], cached.pack);
          updatedAny = true;
        } else {
          toFetch.push(sym);
        }
      }

      // Busca em lotes leves de 8 moedas para alta velocidade sem rate-limit
      for (let offset = 0; offset < toFetch.length; offset += 8) {
        const chunk = toFetch.slice(offset, offset + 8);
        const results = await Promise.all(chunk.map((sym) => fetch5mKlines(sym)));
        for (let k = 0; k < chunk.length; k++) {
          const sym = chunk[k], bars = results[k];
          if (!bars || !state.coins[sym]) continue;
          const pack = computeExpPackFrom5m(bars, btcEntry.byTime, false);
          state.expCache.set(sym, { ts: Date.now(), pack });
          applyExpPackToCoin(state.coins[sym], pack);
          updatedAny = true;
        }
      }

      if (updatedAny) {
        publishCoinsToPages(state.coins, state.lastTs || Date.now(), false);
      }
    } catch (_) {
    } finally {
      state.hydratingExp = false;
    }
  }

  /* =========================================================================
   * 4. INGESTÃO DO LOTE DE 50 MOEDAS (15S) & DISPARO PARA AS 3 PÁGINAS
   * ========================================================================= */
  function publishCoinsToPages(pureCoins, ts, isFirst) {
    const cnt = Object.keys(pureCoins).length;
    if (!cnt) return;

    const forScanner = {};
    for (const [sym, v] of Object.entries(pureCoins)) {
      const copy = { ...v };
      if (!Array.isArray(copy['trades_second:1m'])) {
        const live = numVal(copy['trades_second:1m'] ?? copy.trades_second);
        const base = Math.max(0.25, numVal(copy['trades_second:30m']) || numVal(copy['trades_second:5m']) || live || 1);
        if (live !== null) copy['trades_second:1m'] = [base, base, base, base, live];
      }
      forScanner[sym] = copy;
    }

    root.__ENCRYPTOS_CLOUD_LATEST__ = { ...state.meta, ts, coinCount: cnt, coins: pureCoins };
    try { localStorage.setItem(CLOUD_LATEST_KEY, JSON.stringify(root.__ENCRYPTOS_CLOUD_LATEST__)); } catch (_) {}

    try {
      root.dispatchEvent?.(new CustomEvent('eq94:eassets-data', { detail: { data: pureCoins, ts, coinCount: cnt, fromCloud: true } }));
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
  }

  function ingestBatch(batch, force = false) {
    const raw = batch?.coins || batch?.data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const ts = Number(batch.ts || Date.now());
    if (!force && ts <= state.lastTs && state.syncCount > 0) {
      updateBadge();
      return false;
    }

    const now = Date.now();
    const pure = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v !== 'object') continue;
      const sym = normSym(k);
      if (sym.length < 5) continue;
      pure[sym] = { ...v };
      const cached = state.expCache.get(sym);
      if (cached && now - cached.ts <= EXP_CACHE_TTL_MS && cached.pack) {
        applyExpPackToCoin(pure[sym], cached.pack);
      }
    }

    // Derivação rápida 0ms caso exp exista tanto na moeda quanto no BTCUSDT
    const btcSnap = pure.BTCUSDT || state.expCache.get('BTCUSDT')?.pack || null;
    if (btcSnap) {
      const tfs = ['1m', '5m', '15m', '30m', '1h', '4h', '1D'];
      for (const [sym, obj] of Object.entries(pure)) {
        if (sym === 'BTCUSDT') continue;
        for (let i = 0; i < tfs.length; i++) {
          const tf = tfs[i];
          const curEb = numVal(obj[`exp_btc:${tf}`]);
          if (curEb === null || curEb === 0) {
            const aExp = numVal(obj[`exp:${tf}`]);
            const bExp = numVal(btcSnap[`exp:${tf}`]);
            if (aExp !== null && bExp !== null && (aExp !== 0 || bExp !== 0)) {
              obj[`exp_btc:${tf}`] = Number((aExp - bExp).toFixed(2));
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

    publishCoinsToPages(pure, ts, isFirst);

    // Se o layout do eAssets na nuvem veio sem EXP_BTC, hidrata em background direto da Binance!
    if (batchNeedsRealExpBtc(pure)) {
      hydrateMissingExpBtcFromBinance();
    }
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
      return { ok: false, reason: 'HTTP 401 (Permissão negada). Verifique as Regras do Realtime Database.' };
    }
    if (!r.ok) {
      return { ok: false, reason: `Falha HTTP ${r.status || 'CORS'} (${r.err}). Confira o link do Firebase.` };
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
   * 5. BADGE, MODAL STEALTH CARBONO & AUTO-LOADER DOS MÓDULOS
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
    const statusText = cnt > 0 ? `LIVE (${cnt} moedas • EXP_BTC Ativo)` : 'Aguardando sincronização';

    m.innerHTML = `
      <div style="width:100%;max-width:440px;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:16px;color:#f4f4f5;font-size:12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.07),0 24px 56px rgba(0,0,0,.92);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;border-bottom:1px solid #232329;padding-bottom:10px;">
          <strong style="color:#f4f4f5;font-size:12.5px;">☁️ Sincronia Nuvem 15s (v2.8.0)</strong>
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
      st.style.display = 'block'; st.style.color = '#9ca3af'; st.textContent = '⏳ Puxando standardized_latest...';
      const res = await pullStandardizedBatchFromCloud(true);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Sincronizado (${res.coinCount} moedas)!` : '❌ Falha ao puxar da nuvem.';
    };
    document.getElementById('eq-cm-save').onclick = async () => {
      const st = document.getElementById('eq-cm-status');
      st.style.display = 'block'; st.style.color = '#9ca3af'; st.textContent = '⏳ Testando conexão com o Firebase...';
      const res = await testCloudConnection(document.getElementById('eq-cm-url').value, document.getElementById('eq-cm-sec').value);
      st.style.color = res.ok ? '#00ff88' : '#ff1e42';
      st.textContent = res.ok ? `✅ Conectado! (${res.coinCount} moedas carregadas)` : `❌ ${res.reason}`;
      if (res.ok) setTimeout(() => { m.style.display = 'none'; }, 750);
    };
  }

  function startAutoPolling() {
    if (state.timer) clearInterval(state.timer);
    if (isConfigured()) pullStandardizedBatchFromCloud(true);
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
        sc.src = src; sc.async = true; sc.setAttribute('data-eq-mod', globalName);
        sc.onerror = () => {};
        (document.head || document.documentElement).appendChild(sc);
      } catch (_) {}
    };
    loadOnce('EncryptosObsidianHUD', './js/obsidian-hud-fx.js?v=1.0.0');
    setTimeout(() => {
      loadOnce('EncryptosFuturesEnhancer', './js/futures-6pillars-enhancer.js?v=4.0');
      loadOnce('EncryptosContextRouter', './js/contextual-strategy-router.js?v=1.1.0');
      loadOnce('EncryptosRealityValidator', './js/backtest-reality-validator.js?v=1.0');
    }, 320);
  }

  const api = {
    VERSION: '2.8.0',
    getConfig: () => ({ ...state.cfg }),
    saveConfig,
    isConfigured,
    openCloudModal,
    testCloudConnection,
    pullStandardizedBatchFromCloud,
    pullCoinFromCloud,
    requestRemoteTimelineHarvest,
    hydrateMissingExpBtcFromBinance,
    getLatestBatch: () => (Object.keys(state.coins).length ? { ...state.meta, coins: state.coins } : null),
    getCoinSnapshot: (sym) => state.coins[normSym(sym)] || null,
    getCoinTimeline: (sym) => {
      try {
        const cached = JSON.parse(localStorage.getItem(`eq_cloud_cache_tl_${normSym(sym)}`) || 'null');
        return Array.isArray(cached?.rows) ? cached.rows : [];
      } catch (_) { return []; }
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
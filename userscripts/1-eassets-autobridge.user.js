// ==UserScript==
// @name         1. Encryptos — AutoBridge eAssets & Timeline v11.2 (Seletor Radix + 10s)
// @namespace    https://odougstz-web.github.io/encryptos-quant-v5/
// @version      11.2.0
// @description  Vai p/ eassets.ai/timeline, abre o popover Radix (data-slot="popover-trigger"), seleciona a moeda, espera 10s lendo os dados e envia p/ o gráfico.
// @author       Encryptos Quant
// @match        https://odougstz-web.github.io/encryptos-quant-v5/*
// @match        https://*.netlify.app/*
// @match        *://*.eassets.ai/*
// @match        *://eassets.ai/*
// @match        *://*.eassets.app/*
// @match        *://eassets.app/*
// @grant        GM.setValue
// @grant        GM.getValue
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_addValueChangeListener
// @grant        GM.xmlHttpRequest
// @grant        GM_xmlhttpRequest
// @connect      firebaseio.com
// @connect      firebasedatabase.app
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  const DEFAULT_BASE_URL = 'https://odougstz-web.github.io/encryptos-quant-v5';
  const EASSETS_PANEL_URL = 'https://eassets.ai/panel';
  const EASSETS_TIMELINE_URL = 'https://eassets.ai/timeline';
  const TIMELINE_WAIT_MS = 10000;
  const CHUNK_SIZE = 650000;

  const host = (window.location.hostname || '').toLowerCase();
  const pathname = window.location.pathname || '';
  const isIOS =
    /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const isEassets = host.includes('eassets.ai') || host.includes('eassets.app');
  const isGithubTerminal = host === 'odougstz-web.github.io' && pathname.includes('/encryptos-quant-v5');
  const isNetlifyTerminal = host.endsWith('.netlify.app');

  if (!isEassets && !isGithubTerminal && !isNetlifyTerminal) return;

  const KEYS = {
    MANIFEST: 'eq10_eas_manifest',
    CHUNK_PRE: 'eq10_eas_chunk_',
    TIMELINE: 'eq10_eas_timeline',
    TIMELINE_COIN_PRE: 'eq11_eas_tl_coin_',
    TL_PULL_CMD: 'eq11_eas_tl_pull_cmd',
    LEARNED_TL_API: 'eq11_eas_learned_tl_api',
    PULL_CMD: 'eq10_eas_pull_cmd',
    HEARTBEAT: 'eq10_eas_heartbeat',
    LEARNED_BTN: 'eq10_eas_learned_btn',
    LOOP_SEC: 'eq10_eas_loop_sec',
    LAST_TERMINAL_ORIGIN: 'eq10_eas_last_origin',
    CLOUD_CFG: 'eq_cloud_sync_cfg_v1',
    CLOUD_COMPLETED: 'eq11_cloud_last_completed'
  };

  const hasAsyncGM = typeof GM !== 'undefined' && typeof GM.setValue === 'function' && typeof GM.getValue === 'function';
  const hasSyncGM = typeof GM_setValue === 'function' && typeof GM_getValue === 'function';

  function normSym(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.toUpperCase().trim()
      .replace(/^(BINANCE|BYBIT|OKX|BITGET|HYPERLIQUID)[_:\s-]/, '')
      .replace(/[_:\s-]?(PERP|PERPETUAL|SWAP|SPOT|UM|LINEAR|FUTURES)$/, '')
      .replace(/[^A-Z0-9]/g, '');
    if (!s || ['USDT', 'USDC', 'PANEL', 'TIMELINE', 'LIVE'].includes(s)) return '';
    if (s.length >= 2 && s.length <= 12 && !/(USDT|USDC|BUSD|FDUSD|USD)$/.test(s)) {
      s += 'USDT';
    }
    return /^[A-Z0-9]{4,22}$/.test(s) ? s : '';
  }

  async function gmWrite(key, value) {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    if (hasAsyncGM) { try { await GM.setValue(key, str); } catch (_) {} }
    if (hasSyncGM) { try { GM_setValue(key, str); } catch (_) {} }
    try { localStorage.setItem(key, str); } catch (_) {}
  }

  async function gmRead(key, fallback = null) {
    if (hasAsyncGM) {
      try {
        const v = await GM.getValue(key, null);
        if (v !== null && v !== undefined) {
          try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (_) { return v; }
        }
      } catch (_) {}
    }
    if (hasSyncGM) {
      try {
        const v = GM_getValue(key, null);
        if (v !== null && v !== undefined) {
          try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (_) { return v; }
        }
      } catch (_) {}
    }
    try {
      const lv = localStorage.getItem(key);
      if (lv !== null) return JSON.parse(lv);
    } catch (_) {}
    return fallback;
  }

  async function gmReadRaw(key) {
    if (hasAsyncGM) {
      try {
        const v = await GM.getValue(key, '');
        if (typeof v === 'string' && v.length) return v;
      } catch (_) {}
    }
    if (hasSyncGM) {
      try {
        const v = GM_getValue(key, '');
        if (typeof v === 'string' && v.length) return v;
      } catch (_) {}
    }
    try { return localStorage.getItem(key) || ''; } catch (_) { return ''; }
  }

  // A configuração é compartilhada entre as abas pelo armazenamento do userscript.
  async function cloudRequest(cfg, path, method = 'GET', body = null) {
    try {
      if (!cfg?.enabled || !cfg.dbUrl) return null;
      const base = new URL(cfg.dbUrl);
      if (base.protocol !== 'https:' || base.username || base.password ||
          !/(^|\.)(firebaseio\.com|firebasedatabase\.app)$/i.test(base.hostname)) return null;
      const url = `${base.origin}${base.pathname.replace(/\/+$/, '')}/encryptos_v5/${path}.json` +
        (cfg.authSecret ? `?auth=${encodeURIComponent(cfg.authSecret)}` : '');
      const data = body === null ? undefined : JSON.stringify(body);
      const xhr = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest :
        (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function' ? GM.xmlHttpRequest.bind(GM) : null);
      if (xhr) {
        return await new Promise((resolve) => {
          xhr({ method, url, data, headers: { 'Content-Type': 'application/json' }, timeout: 12000,
            onload: (res) => { try { resolve(res.status >= 200 && res.status < 300 ? JSON.parse(res.responseText) : null); } catch (_) { resolve(null); } },
            onerror: () => resolve(null), ontimeout: () => resolve(null) });
        });
      }
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(data === undefined ? {} : { body: data }) });
      return res.ok ? await res.json() : null;
    } catch (_) { return null; }
  }

  function onDomReady(fn) {
    if (document.readyState === 'interactive' || document.readyState === 'complete') {
      setTimeout(fn, 60);
    } else {
      window.addEventListener('DOMContentLoaded', () => setTimeout(fn, 60), { once: true });
    }
  }

  function runInMainWorld(fn, argObj) {
    const inject = () => {
      try {
        const target = document.head || document.documentElement || document.body;
        if (!target) return false;
        const sc = document.createElement('script');
        sc.textContent = `(${fn.toString()})(${JSON.stringify(argObj === undefined ? null : argObj)});`;
        target.appendChild(sc);
        sc.remove();
        return true;
      } catch (_) { return false; }
    };
    if (!inject()) onDomReady(inject);
  }

  function copySyncImmediate(text) {
    let ok = false;
    if (typeof GM_setClipboard === 'function') {
      try { GM_setClipboard(text, 'text'); ok = true; } catch (_) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:8px;left:8px;width:2px;height:2px;opacity:0.01;z-index:2147483647;';
      (document.body || document.documentElement).appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      if (document.execCommand('copy')) ok = true;
      ta.remove();
    } catch (_) {}
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { navigator.clipboard.writeText(text).catch(() => {}); ok = true; } catch (_) {}
    }
    return ok;
  }

  if (isEassets) {
    if ((pathname === '/' || pathname === '') && window.location.hash.includes('eq10_autopull=')) {
      window.location.replace(`${EASSETS_PANEL_URL}${window.location.hash}`);
      return;
    }
    if (window.location.hash.includes('eq11_autotl=') && !pathname.toLowerCase().startsWith('/timeline')) {
      window.location.replace(`${EASSETS_TIMELINE_URL}${window.location.hash}`);
      return;
    }

    let pendingReturnUrl = '';
    let pendingAutoTlSym = '';
    let autoRedirectOnCapture = false;
    let lastHandledCmdId = 0;
    let lastHandledTlCmdId = 0;
    let loopTimer = null;
    let loopSec = 0;
    let autoScrolling = false;
    let passiveSaveTimer = null;
    const recentTrustedClicks = [];

    const timelineMem = {
      symbol: '',
      rowsByTime: new Map(),
      rawLinesByTime: new Map()
    };

    const DT_REGEX = /\b(20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}(?::\d{2})?)\b/;

    try {
      const hashStr = window.location.hash || '';
      if (hashStr.includes('eq10_autopull=')) {
        const retMatch = hashStr.match(/ret=([^&]+)/);
        pendingReturnUrl = retMatch && retMatch[1] ? decodeURIComponent(retMatch[1]) : `${DEFAULT_BASE_URL}/index.html`;
        autoRedirectOnCapture = true;
      } else if (hashStr.includes('eq11_autotl=')) {
        const symMatch = hashStr.match(/eq11_autotl=([A-Za-z0-9_-]+)/);
        const retMatch = hashStr.match(/ret=([^&]+)/);
        pendingAutoTlSym = symMatch && symMatch[1] ? normSym(symMatch[1]) : '';
        pendingReturnUrl = retMatch && retMatch[1] ? decodeURIComponent(retMatch[1]) : `${DEFAULT_BASE_URL}/chart.html`;
      }
    } catch (_) {}

    function setHudText(msg) {
      const el = document.getElementById('eq10EasStatus');
      if (el) el.textContent = msg;
    }

    function isPanelJsonPayload(txt) {
      if (!txt || typeof txt !== 'string' || txt.length < 80) return false;
      const head = txt.slice(0, 12000);
      return /^[\[{]/.test(txt.trim()) && (
        head.includes('"trades_second') || head.includes('"exp_btc') ||
        head.includes('"range_level') || head.includes('"lsr_trend') || head.includes('USDT')
      );
    }

    function countPayloadCoins(txt) {
      const m = txt.match(/"[A-Z0-9]{2,20}(?:USDT|USDC|BUSD|PERP)"\s*:/g);
      return m ? new Set(m).size : 0;
    }

    setInterval(() => {
      gmWrite(KEYS.HEARTBEAT, {
        ts: Date.now(),
        url: window.location.href,
        inPanel: pathname.toLowerCase().startsWith('/panel'),
        inTimeline: /timeline/i.test(pathname + window.location.hash)
      });
    }, 3500);

    runInMainWorld(function () {
      if (window.__eq10EasMainHooked) return;
      window.__eq10EasMainHooked = true;

      let lastFetchUrl = '';
      const origFetch = window.fetch;
      if (typeof origFetch === 'function') {
        window.fetch = function (...args) {
          try {
            const u = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
            if (u) lastFetchUrl = u;
          } catch (_) {}
          return origFetch.apply(this, args);
        };
      }

      const emitPanelRaw = (txt, via) => {
        if (typeof txt !== 'string' || txt.length < 80 || txt.includes('"__timeline"')) return;
        window.postMessage({ __eq10EasRaw: true, txt, via: via || 'eAssets' }, '*');
      };

      if (navigator.clipboard && navigator.clipboard.writeText) {
        const origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
        navigator.clipboard.writeText = async function (t) {
          if (typeof t === 'string') emitPanelRaw(t, 'Clipboard');
          return origWrite(t).catch(() => undefined);
        };
      }

      const origParse = JSON.parse;
      JSON.parse = function (txt, rev) {
        const res = origParse.call(this, txt, rev);
        if (typeof txt === 'string' && txt.length > 90 && txt.length < 22000000 && res && typeof res === 'object') {
          try {
            const cands = [res, res.data, res.rows, res.timeline, res.history, res.list, res.data?.rows, res.data?.timeline];
            for (const arr of cands) {
              if (Array.isArray(arr) && arr.length >= 3 && arr[0] && typeof arr[0] === 'object' && !Array.isArray(arr[0])) {
                const ks = Object.keys(arr[0]).join(',');
                if (/(price|close)/i.test(ks) && /(rsi|exp|trades|tps)/i.test(ks)) {
                  const detectedSym = res.symbol || res.pair || arr[0].symbol || '';
                  window.postMessage({
                    __eq10TlApi: true,
                    sym: detectedSym,
                    apiUrl: lastFetchUrl || '',
                    rows: arr.slice(0, 2500)
                  }, '*');
                  break;
                }
              }
            }
          } catch (_) {}
        }
        return res;
      };
    });

    document.addEventListener('click', (ev) => {
      if (!ev.isTrusted || ev.target?.closest?.('#eq10EasHud') || ev.target?.closest?.('#eq10EasModal')) return;
      const btn = ev.target.closest('button, a, [role="button"], [role="menuitem"]');
      if (!btn) return;
      recentTrustedClicks.push({
        ts: Date.now(),
        sig: {
          id: btn.id || '',
          aria: btn.getAttribute('aria-label') || '',
          title: btn.getAttribute('title') || '',
          text: (btn.innerText || btn.textContent || '').trim().slice(0, 48)
        }
      });
      while (recentTrustedClicks.length > 2) recentTrustedClicks.shift();
    }, true);

    async function savePanelPayload(rawJson, via) {
      if (!isPanelJsonPayload(rawJson)) return;
      const now = Date.now();
      const coins = countPayloadCoins(rawJson);
      const sizeMb = (rawJson.length / 1048576).toFixed(2);
      const chunkCount = Math.ceil(rawJson.length / CHUNK_SIZE);

      setHudText(`⏳ Salvando ${coins || 'JSON'} (${sizeMb}MB)...`);
      const validSteps = recentTrustedClicks.filter((c) => now - c.ts < 8000).map((c) => c.sig);
      if (validSteps.length > 0) await gmWrite(KEYS.LEARNED_BTN, validSteps);

      for (let i = 0; i < chunkCount; i++) {
        await gmWrite(KEYS.CHUNK_PRE + i, rawJson.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
      }

      const manifest = { id: `${now}_${coins || rawJson.length}`, ts: now, chunkCount, coinCount: coins, sizeMb, via };
      await gmWrite(KEYS.MANIFEST, manifest);
      setHudText(`✅ ${coins || 'Painel'} sincronizado`);

      if (autoRedirectOnCapture) {
        autoRedirectOnCapture = false;
        const baseOrigin = (await gmRead(KEYS.LAST_TERMINAL_ORIGIN, DEFAULT_BASE_URL)) || DEFAULT_BASE_URL;
        const targetUrl = pendingReturnUrl || `${baseOrigin}/index.html`;
        pendingReturnUrl = '';
        setTimeout(() => { window.location.href = targetUrl; }, 180);
      }
    }

    async function triggerAutoExportClick() {
      const candidates = () => Array.from(document.querySelectorAll('button, a, [role="button"], [role="menuitem"]'))
        .filter((el) => !el.closest('#eq10EasHud') && !el.closest('#eq10EasModal'));

      const learned = await gmRead(KEYS.LEARNED_BTN, null);
      if (Array.isArray(learned) && learned.length > 0) {
        let clickedAny = false;
        for (const sig of learned) {
          const match = (sig.id && document.getElementById(sig.id)) || candidates().find((el) => {
            const t = (el.innerText || el.textContent || '').trim();
            const ar = el.getAttribute('aria-label') || '';
            const ti = el.getAttribute('title') || '';
            return (sig.text && t === sig.text) || (sig.aria && ar === sig.aria) || (sig.title && ti === sig.title);
          });
          if (match) {
            match.click();
            clickedAny = true;
            await new Promise((r) => setTimeout(r, 320));
          }
        }
        if (clickedAny) return true;
      }

      const directBtn = candidates().find((el) => {
        const label = `${el.innerText || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`.trim();
        return /\bjson\b|copiar json|copy json|exportar json|ai\b|ia\b|claude|export/i.test(label);
      });

      if (directBtn) {
        directBtn.click();
        await new Promise((r) => setTimeout(r, 320));
        return true;
      }

      setHudText('👆 Clique 1x no botão JSON do eAssets p/ memorizar!');
      return false;
    }

    function parseShortNum(str) {
      if (typeof str === 'number') return Number.isFinite(str) ? str : NaN;
      if (str === null || str === undefined) return NaN;
      const m = String(str).trim().replace(/,/g, '').replace(/%/g, '').match(/^([+−-]?\d+(?:\.\d+)?)\s*([kKmMbB])?$/);
      if (!m) return NaN;
      const n = parseFloat(m[1].replace('−', '-'));
      const u = (m[2] || '').toLowerCase();
      return u === 'b' ? n * 1e9 : u === 'm' ? n * 1e6 : u === 'k' ? n * 1e3 : n;
    }

    function parseTsSec(dtStr) {
      if (!dtStr) return NaN;
      const ms = new Date(String(dtStr).trim().replace(/\//g, '-').replace(/\s+/, 'T')).getTime();
      return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : NaN;
    }

    function findCoinPopoverTrigger() {
      const triggers = Array.from(document.querySelectorAll('button[data-slot="popover-trigger"], button[aria-haspopup="dialog"]'))
        .filter((el) => !el.closest('#eq10EasHud') && !el.closest('#eq10EasModal'));
      return triggers.find((el) => /\b[A-Z0-9]{2,15}(?:USDT|USDC|USD|PERP)\b/i.test((el.textContent || '').trim())) ||
        triggers.find((el) => el.querySelector('.lucide-chevrons-up-down, svg')) ||
        null;
    }

    function detectTimelineSymbol() {
      // 1. Prioridade absoluta: texto real do botão seletor da moeda (data-slot="popover-trigger")
      const popBtn = findCoinPopoverTrigger();
      if (popBtn) {
        const btnTxt = (popBtn.textContent || '').trim();
        const mBtn = btnTxt.match(/\b([A-Z0-9]{2,15}(?:USDT|USDC))\b/i);
        if (mBtn && mBtn[1]) return normSym(mBtn[1]);
      }

      const uMatch = window.location.href.match(/(?:[?&#](?:symbol|pair|coin)=|\/timeline\/|\/asset\/)([A-Za-z0-9]{2,16})/i);
      if (uMatch && uMatch[1]) {
        const s = normSym(uMatch[1]);
        if (s) return s;
      }
      const tMatch = (document.title || '').match(/\b([A-Z0-9]{2,15}(?:USDT|USDC))\b/i);
      if (tMatch && tMatch[1]) return normSym(tMatch[1]);

      const els = document.querySelectorAll('input, select, button, h1, h2, h3, [class*="symbol"], [class*="ticker"], header');
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (el.closest?.('#eq10EasHud') || el.closest?.('#eq10EasModal')) continue;
        const v = String(el.value || el.innerText || '').trim();
        if (v.length > 55) continue;
        const m = v.match(/\b([A-Z0-9]{2,14}(?:USDT|USDC))\b/);
        if (m && m[1]) return normSym(m[1]);
      }
      return timelineMem.symbol || 'BTCUSDT';
    }

    function syncTlSymbol(sym) {
      const clean = normSym(sym) || 'BTCUSDT';
      if (timelineMem.symbol && timelineMem.symbol !== clean && timelineMem.rowsByTime.size > 0) {
        timelineMem.rowsByTime.clear();
        timelineMem.rawLinesByTime.clear();
      }
      timelineMem.symbol = clean;
      return clean;
    }

    function detectEmaArrow(el) {
      if (!el) return 0;
      const txt = (el.innerText || el.textContent || '').trim();
      if (/[⌃^▲↑]/.test(txt)) return 1;
      if (/[⌄∨▼↓]/.test(txt)) return -1;
      const svgs = el.tagName === 'svg' ? [el] : Array.from(el.querySelectorAll('svg'));
      for (const svg of svgs) {
        const col = (svg.getAttribute('stroke') || window.getComputedStyle(svg).color || '').toLowerCase();
        if (/16,\s*185,\s*129|34,\s*211,\s*238|0,\s*217|74,\s*222|#10b981|#22c55e|green|emerald/.test(col)) return 1;
        if (/239,\s*68,\s*68|244,\s*63,\s*94|#ef4444|#f43f5e|red|rose/.test(col)) return -1;
      }
      return 0;
    }

    function detectRangeSquare(el) {
      if (!el) return 0;
      const nodes = [el, ...Array.from(el.querySelectorAll('span, div, i, svg'))];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n !== el && (n.innerText || '').trim().length > 2) continue;
        const w = n.offsetWidth || 0;
        const h = n.offsetHeight || 0;
        if (w >= 4 && w <= 24 && h >= 4 && h <= 24) {
          const bg = (window.getComputedStyle(n).backgroundColor || '').toLowerCase();
          const cls = (typeof n.className === 'string' ? n.className : '').toLowerCase();
          const mix = bg + ' ' + cls;
          if (/239,\s*68,\s*68|244,\s*63,\s*94|red|rose/.test(mix)) return 5;
          if (/249,\s*115,\s*22|251,\s*146,\s*60|245,\s*158,\s*11|234,\s*88,\s*12|orange|amber/.test(mix)) return 4;
          if (/250,\s*204,\s*21|234,\s*179,\s*8|yellow/.test(mix)) return 3;
        }
      }
      return 0;
    }

    function schedulePassiveTimelineSync() {
      if (timelineHarvestRunning) return;
      if (passiveSaveTimer) clearTimeout(passiveSaveTimer);
      passiveSaveTimer = setTimeout(async () => {
        if (timelineHarvestRunning || !timelineMem.rowsByTime.size) return;
        const sym = timelineMem.symbol || detectTimelineSymbol();
        const rows = Array.from(timelineMem.rowsByTime.values()).sort((a, b) => a.time - b.time);
        const pack = { __timeline: true, symbol: sym, count: rows.length, ts: Date.now(), rows };
        await gmWrite(KEYS.TIMELINE_COIN_PRE + sym, pack);
        await gmWrite(KEYS.TIMELINE, pack);
      }, 950);
    }

    function scanVisibleTimelineRows() {
      if (!document.body) return 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      const anchors = [];
      let n;
      while ((n = walker.nextNode())) {
        const v = n.nodeValue;
        if (!v || v.length < 14 || v.length > 120) continue;
        const m = v.match(DT_REGEX);
        if (!m) continue;
        const p = n.parentElement;
        if (!p || p.closest('#eq10EasHud') || p.closest('#eq10EasModal')) continue;
        anchors.push({ el: p, dtStr: m[1] });
      }

      if (!anchors.length) return timelineMem.rowsByTime.size;
      syncTlSymbol(detectTimelineSymbol());
      const prevSize = timelineMem.rowsByTime.size;

      for (const a of anchors) {
        const tsSec = parseTsSec(a.dtStr);
        if (!Number.isFinite(tsSec)) continue;

        let rowEl = a.el;
        let cur = a.el;
        for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
          const par = cur.parentElement;
          if (!par || par === document.body) break;
          const dates = (par.innerText || '').match(/20\d{2}[-/]\d{2}[-/]\d{2}\s+\d{2}:\d{2}/g);
          if (dates && dates.length > 1) break;
          rowEl = par;
          cur = par;
        }

        const rowText = (rowEl.innerText || '').replace(/\s+/g, ' ').trim();
        timelineMem.rawLinesByTime.set(tsSec, rowText);

        const idxDt = rowText.indexOf(a.dtStr);
        const after = (idxDt >= 0 ? rowText.slice(idxDt + a.dtStr.length) : rowText).trim();
        const chgM = after.match(/([+−-]?\d+(?:\.\d+)?)%/);
        const chgPct = chgM ? parseFloat(chgM[1].replace('−', '-')) : 0;
        const emaDir = detectEmaArrow(rowEl);
        const rangeLvl = detectRangeSquare(rowEl);

        const tokens = after
          .replace(/([+−-]?\d+(?:\.\d+)?)%/g, ' ')
          .replace(/[⌃^▲↑⌄∨▼↓—–■▪]/g, ' ')
          .split(/\s+/)
          .filter((tk) => tk && tk !== '-');

        const nums = [];
        for (const tk of tokens) {
          const val = parseShortNum(tk);
          if (Number.isFinite(val)) nums.push({ raw: tk, val });
        }
        if (nums.length < 6 || nums[0].val <= 0) continue;

        const hasLvl = nums.length >= 7 && nums[2].val >= 1 && nums[2].val <= 20 && !/[kKmMbB]/.test(nums[2].raw);
        const off = hasLvl ? 1 : 0;

        timelineMem.rowsByTime.set(tsSec, {
          time: tsSec,
          dt: a.dtStr,
          price: nums[0].val,
          chgPct: Number.isFinite(chgPct) ? chgPct : 0,
          emaDir,
          trades: nums[1]?.val ?? 0,
          trdLvl: hasLvl ? nums[2].val : 0,
          trdMin: nums[2 + off]?.val ?? 0,
          tps: nums[3 + off]?.val ?? 0,
          rsi: nums[4 + off]?.val ?? 50,
          exp: nums[5 + off]?.val ?? 0,
          expBtc: nums[6 + off]?.val ?? 0,
          rangeLvl
        });
      }

      if (timelineMem.rowsByTime.size > prevSize) {
        schedulePassiveTimelineSync();
      }

      const tlWrap = document.getElementById('eq10TlBtns');
      if (tlWrap && timelineMem.rowsByTime.size > 0) {
        tlWrap.style.display = 'flex';
        const cntEl = document.getElementById('eq10TlCnt');
        if (cntEl) cntEl.textContent = `${timelineMem.symbol}:${timelineMem.rowsByTime.size}m`;
      }
      return timelineMem.rowsByTime.size;
    }

    function setReactInputValue(inputEl, val) {
      if (!inputEl) return;
      const prevVal = inputEl.value;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(inputEl, val);
      else inputEl.value = val;
      if (inputEl._valueTracker) {
        try { inputEl._valueTracker.setValue(prevVal); } catch (_) {}
      }
      try {
        inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: val }));
      } catch (_) {
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function isPopoverOpen(btn) {
      if (!btn) return false;
      return btn.getAttribute('data-state') === 'open' || btn.getAttribute('aria-expanded') === 'true';
    }

    async function openRadixCoinPopover(btn) {
      if (!btn) return null;
      if (!isPopoverOpen(btn)) {
        btn.focus();
        btn.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, cancelable: true, composed: true,
          pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1
        }));
        btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        btn.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, cancelable: true, composed: true,
          pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0
        }));
        btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        await new Promise((r) => setTimeout(r, 160));

        if (!isPopoverOpen(btn)) {
          btn.click();
          await new Promise((r) => setTimeout(r, 200));
        }
      }

      for (let t = 0; t < 16; t++) {
        const ctrlId = btn.getAttribute('aria-controls');
        const dialog = (ctrlId && document.getElementById(ctrlId)) ||
          document.querySelector('[data-slot="popover-content"][data-state="open"], [role="dialog"][data-state="open"], [cmdk-root]');
        if (dialog) return dialog;
        await new Promise((r) => setTimeout(r, 100));
      }
      return null;
    }

    async function selectCoinInRadixPopover(cleanSym) {
      const baseCoin = cleanSym.replace(/(USDT|USDC)$/, '');

      // Aguarda o botão <button data-slot="popover-trigger"> hidratar no React/Next.js (até 8s)
      let triggerBtn = null;
      for (let w = 0; w < 32; w++) {
        triggerBtn = findCoinPopoverTrigger();
        if (triggerBtn) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!triggerBtn) return false;

      const initialBtnSym = normSym((triggerBtn.textContent || '').trim());
      if (initialBtnSym === cleanSym) return true;

      const dialog = await openRadixCoinPopover(triggerBtn);
      const scope = dialog || document;

      const searchInp = scope.querySelector(
        'input[data-slot="command-input"], input[cmdk-input], input[role="combobox"], input[type="text"], input[type="search"], input'
      );

      if (searchInp) {
        searchInp.focus();
        setReactInputValue(searchInp, '');
        await new Promise((r) => setTimeout(r, 90));
        setReactInputValue(searchInp, cleanSym);
        await new Promise((r) => setTimeout(r, 500));
      }

      const findOption = () => {
        const items = Array.from(scope.querySelectorAll(
          '[data-slot="command-item"], [cmdk-item], [role="option"], [data-value], button, li'
        )).filter((el) => el !== triggerBtn && !el.closest('#eq10EasHud') && el.offsetParent !== null);

        const exact = items.find((el) => {
          const dv = normSym(el.getAttribute('data-value') || '');
          const tx = (el.textContent || '').trim().toUpperCase().replace(/\s+/g, ' ');
          return dv === cleanSym || tx === cleanSym || tx.startsWith(cleanSym + ' ') || tx.endsWith(' ' + cleanSym);
        });
        if (exact) return exact;

        return items.find((el) => {
          const tx = (el.textContent || '').trim().toUpperCase();
          return tx === baseCoin || tx === `${baseCoin}/USDT` || tx === `${baseCoin}-USDT`;
        }) || null;
      };

      let targetItem = findOption();
      if (!targetItem && searchInp) {
        setReactInputValue(searchInp, baseCoin);
        await new Promise((r) => setTimeout(r, 450));
        targetItem = findOption();
      }

      if (targetItem) {
        targetItem.scrollIntoView({ block: 'nearest' });
        targetItem.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true }));
        targetItem.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 70));
        targetItem.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        targetItem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, buttons: 1 }));
        targetItem.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        targetItem.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, buttons: 0 }));
        targetItem.click();
        await new Promise((r) => setTimeout(r, 350));
      }

      // Fallback via Enter no cmdk-input caso o item filtrado ainda não tenha fechado o popover
      const curSymAfterClick = normSym((findCoinPopoverTrigger()?.textContent || '').trim());
      if (curSymAfterClick !== cleanSym && searchInp) {
        searchInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        await new Promise((r) => setTimeout(r, 350));
      }

      return normSym((findCoinPopoverTrigger()?.textContent || '').trim()) === cleanSym;
    }

    async function waitSecondsWithCountdown(totalMs, cleanSym) {
      const steps = Math.max(1, Math.ceil(totalMs / 1000));
      for (let s = steps; s >= 1; s--) {
        setHudText(`⏳ ${cleanSym}: lendo Timeline (${s}s)...`);
        scanVisibleTimelineRows();
        await new Promise((r) => setTimeout(r, 1000));
      }
      scanVisibleTimelineRows();
    }

    // Sequência estrita: 1. Ir p/ /timeline -> 2. Clicar em data-slot="popover-trigger" e selecionar moeda -> 3. Esperar 10s lendo -> 4. Enviar ao gráfico
    let timelineHarvestRunning = false;
    async function runAutomatedTimelineHarvest(targetSym, returnUrl = '') {
      if (timelineHarvestRunning) return null;
      timelineHarvestRunning = true;
      try {
      const cleanSym = normSym(targetSym || detectTimelineSymbol());

      // Passo 1: Garantir que está exatamente na página /timeline do eAssets
      if (!pathname.toLowerCase().startsWith('/timeline')) {
        setHudText(`1/4 Abrindo página Timeline p/ ${cleanSym}...`);
        const hashSuffix = `#eq11_autotl=${encodeURIComponent(cleanSym)}${returnUrl ? `&ret=${encodeURIComponent(returnUrl)}` : ''}`;
        window.location.href = `${EASSETS_TIMELINE_URL}${hashSuffix}`;
        return null;
      }

      // Passo 2: Abrir o botão Radix <button data-slot="popover-trigger"> e selecionar a moeda
      setHudText(`2/4 Selecionando ${cleanSym} no Timeline...`);
      if (!await selectCoinInRadixPopover(cleanSym)) {
        setHudText(`⚠️ Não foi possível selecionar ${cleanSym}.`);
        return null;
      }

      // Limpa qualquer linha residual da moeda anterior (ex: BTCUSDT) antes de iniciar a leitura de 10s
      timelineMem.symbol = cleanSym;
      timelineMem.rowsByTime.clear();
      timelineMem.rawLinesByTime.clear();

      // Passo 3: Aguardar 10 segundos completos para carregar e ler os dados da moeda selecionada
      await waitSecondsWithCountdown(TIMELINE_WAIT_MS, cleanSym);
      await autoScrollTimeline(12);
      scanVisibleTimelineRows();

      // Passo 4: Empacotar e enviar para o gráfico
      setHudText(`4/4 Enviando ${cleanSym} p/ gráfico...`);
      const pk = buildTimelinePack();
      if (pk.symbol !== cleanSym || !pk.rows.length) {
        setHudText(`⚠️ Nenhum Timeline válido de ${cleanSym} foi coletado.`);
        return null;
      }
      pk.autoRunAi = true;
      await gmWrite(KEYS.TIMELINE_COIN_PRE + cleanSym, pk);
      await gmWrite(KEYS.TIMELINE, pk);
      setHudText(`✅ ${cleanSym}: ${pk.count}m enviados!`);

      if (returnUrl) {
        const slim = { __timeline: true, symbol: cleanSym, autoRunAi: true, ts: pk.ts, rows: pk.rows.slice(-220) };
        const b64 = encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(slim)))));
        const baseRet = returnUrl.split('#')[0];
        const sep = baseRet.includes('?') ? '&' : '?';
        const finalUrl = baseRet.includes('symbol=')
          ? `${baseRet}#eq94_tl=${b64}`
          : `${baseRet}${sep}symbol=${encodeURIComponent(cleanSym)}#eq94_tl=${b64}`;
        setTimeout(() => { window.location.href = finalUrl; }, 250);
      }
      return pk;
      } finally { timelineHarvestRunning = false; }
    }

    function buildTimelinePack() {
      scanVisibleTimelineRows();
      const sym = timelineMem.symbol || detectTimelineSymbol();
      const rows = Array.from(timelineMem.rowsByTime.values()).sort((a, b) => a.time - b.time);
      const rawLines = Array.from(timelineMem.rawLinesByTime.entries()).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      return {
        __timeline: true,
        symbol: sym,
        count: rows.length,
        ts: Date.now(),
        rows,
        rawLines: rows.length ? undefined : rawLines
      };
    }

    function openManualCopyModal(text, title) {
      let modal = document.getElementById('eq10EasModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'eq10EasModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.82);display:flex;align-items:center;justify-content:center;padding:14px;backdrop-filter:blur(6px);font-family:-apple-system,system-ui,sans-serif;';
        modal.innerHTML = `
          <div style="width:100%;max-width:500px;background:#0f172a;border:1px solid #00d992;border-radius:16px;padding:14px;color:#f8fafc;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <strong id="eq10ModalTitle" style="font:700 12px monospace;color:#00d992;">📋 Dados Capturados</strong>
              <button id="eq10ModalClose" type="button" style="background:#1e293b;color:#cbd5e1;border:0;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer;">✕</button>
            </div>
            <textarea id="eq10ModalTa" readonly style="width:100%;height:165px;background:#020617;color:#a7f3d0;border:1px solid #334155;border-radius:10px;padding:8px;font:11px monospace;outline:none;"></textarea>
            <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;">
              <button id="eq10ModalCopy" type="button" style="background:#00d992;color:#020617;border:0;border-radius:10px;padding:8px 14px;font-size:12px;font-weight:800;cursor:pointer;">📋 Selecionar & Copiar</button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        document.getElementById('eq10ModalClose').onclick = () => { modal.style.display = 'none'; };
        document.getElementById('eq10ModalCopy').onclick = () => {
          const ta = document.getElementById('eq10ModalTa');
          ta.focus();
          ta.select();
          ta.setSelectionRange(0, ta.value.length);
          copySyncImmediate(ta.value);
          document.getElementById('eq10ModalTitle').textContent = '✅ Copiado!';
        };
      }
      modal.style.display = 'flex';
      document.getElementById('eq10ModalTitle').textContent = title || '📋 Dados Capturados';
      const ta = document.getElementById('eq10ModalTa');
      ta.value = text;
      setTimeout(() => { ta.focus(); ta.select(); }, 60);
    }

    async function autoScrollTimeline(maxSteps = 36) {
      const btn = document.getElementById('eq10TlScrollBtn');
      if (autoScrolling) {
        autoScrolling = false;
        if (btn) btn.textContent = '⏬ Rolar';
        return;
      }
      scanVisibleTimelineRows();
      const allDivs = document.querySelectorAll('div, main, section, [class*="table"], [class*="grid"]');
      let scroller = document.scrollingElement || document.documentElement;
      let maxDiff = 40;
      for (let i = 0; i < allDivs.length; i++) {
        const d = allDivs[i];
        const diff = d.scrollHeight - d.clientHeight;
        if (diff > maxDiff && /(auto|scroll|overlay)/.test(window.getComputedStyle(d).overflowY)) {
          maxDiff = diff;
          scroller = d;
        }
      }
      autoScrolling = true;
      if (btn) btn.textContent = '⏹️';
      const startTop = scroller.scrollTop;
      let idle = 0;
      const stepsLimit = typeof maxSteps === 'number' ? maxSteps : 36;
      for (let step = 0; step < stepsLimit && autoScrolling; step++) {
        const before = timelineMem.rowsByTime.size;
        const prevT = scroller.scrollTop;
        scroller.scrollTop = prevT + Math.max(240, Math.floor((scroller.clientHeight || 500) * 0.75));
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 210));
        scanVisibleTimelineRows();
        if (Math.abs(scroller.scrollTop - prevT) < 3 && timelineMem.rowsByTime.size === before) {
          if (++idle >= 2) break;
        } else idle = 0;
      }
      scroller.scrollTop = startTop;
      autoScrolling = false;
      if (btn) btn.textContent = '⏬ Rolar';
      const pk = buildTimelinePack();
      await gmWrite(KEYS.TIMELINE_COIN_PRE + pk.symbol, pk);
      await gmWrite(KEYS.TIMELINE, pk);
      setHudText(`✅ Timeline ${pk.symbol}: ${pk.count} min!`);
    }

    window.addEventListener('message', (ev) => {
      const d = ev.data;
      if (!d) return;
      if (d.__eq10EasRaw && typeof d.txt === 'string') {
        savePanelPayload(d.txt, d.via || 'eAssets');
      } else if (d.__eq10TlApi && Array.isArray(d.rows)) {
        const sym = syncTlSymbol(d.sym || detectTimelineSymbol());
        const base = sym.replace(/(USDT|USDC)$/, '');
        if (d.apiUrl && typeof d.apiUrl === 'string') {
          let tpl = '';
          if (d.apiUrl.includes(sym)) tpl = d.apiUrl.replace(new RegExp(sym, 'g'), '{SYM}');
          else if (d.apiUrl.includes(sym.toLowerCase())) tpl = d.apiUrl.replace(new RegExp(sym.toLowerCase(), 'g'), '{SYM}');
          else if (base.length >= 2 && new RegExp(`\\b${base}\\b`, 'i').test(d.apiUrl)) tpl = d.apiUrl.replace(new RegExp(`\\b${base}\\b`, 'gi'), '{SYM}');
          if (tpl) gmWrite(KEYS.LEARNED_TL_API, tpl);
        }
        for (const it of d.rows) {
          const rawT = it.time ?? it.timestamp ?? it.t ?? it.date;
          const tsSec = typeof rawT === 'number' ? (rawT > 1e11 ? Math.floor(rawT / 1000) : Math.floor(rawT)) : parseTsSec(rawT);
          const price = parseShortNum(it.price ?? it.close ?? it.c);
          if (!Number.isFinite(tsSec) || !Number.isFinite(price) || price <= 0) continue;
          const emaV = parseShortNum(it.ema_trend ?? it['ema_trend:1m'] ?? 0);
          timelineMem.rowsByTime.set(tsSec, {
            time: tsSec,
            dt: new Date(tsSec * 1000).toISOString().slice(0, 16).replace('T', ' '),
            price,
            chgPct: parseShortNum(it.price_change ?? it['price_change:1m'] ?? 0) || 0,
            emaDir: emaV > 0 ? 1 : emaV < 0 ? -1 : 0,
            trades: parseShortNum(it.trades ?? it['trades:1m'] ?? 0) || 0,
            trdLvl: parseShortNum(it.trades_level ?? it['trades_level:1m'] ?? 0) || 0,
            trdMin: parseShortNum(it.trades_minute ?? it['trades_minute:1m'] ?? 0) || 0,
            tps: parseShortNum(it.trades_second ?? it['trades_second:1m'] ?? 0) || 0,
            rsi: parseShortNum(it.rsi ?? it['rsi:1m'] ?? 50) || 50,
            exp: parseShortNum(it.exp ?? it['exp:1m'] ?? 0) || 0,
            expBtc: parseShortNum(it.exp_btc ?? it['exp_btc:1m'] ?? 0) || 0,
            rangeLvl: parseShortNum(it.range_level ?? it['range_level:1m'] ?? 0) || 0
          });
        }
        schedulePassiveTimelineSync();
        setHudText(`📊 ${sym}: ${timelineMem.rowsByTime.size}m`);
      }
    });

    let cloudHarvestBusy = false;
    let cloudLastAttemptId = '';
    let cloudLastAttemptTs = 0;

    async function pollCloudQueue() {
      if (cloudHarvestBusy) return;
      cloudHarvestBusy = true;
      try {
        const cfg = await gmRead(KEYS.CLOUD_CFG, null);
        const cmd = await cloudRequest(cfg, 'remote_queue');
        const sym = normSym(cmd?.symbol || '');
        const now = Date.now();
        if (!cmd?.id || cmd.status !== 'PENDING' || !sym || !Number.isFinite(Number(cmd.ts)) ||
            now - Number(cmd.ts) > 180000 || Number(cmd.ts) > now + 30000) return;
        if (cmd.id === await gmRead(KEYS.CLOUD_COMPLETED, '')) return;
        if (!pathname.toLowerCase().startsWith('/timeline')) {
          window.location.href = EASSETS_TIMELINE_URL;
          return;
        }
        if (timelineHarvestRunning || (cmd.id === cloudLastAttemptId && now - cloudLastAttemptTs < 30000)) return;
        cloudLastAttemptId = cmd.id;
        cloudLastAttemptTs = now;
        const pack = await runAutomatedTimelineHarvest(sym);
        if (!pack || pack.symbol !== sym || !pack.rows.length) return;
        const rows = pack.rows.slice(-240);
        const payload = { __timeline: true, symbol: sym, count: rows.length, ts: Date.now(), updatedIso: new Date().toISOString(), rows };
        const saved = await cloudRequest(cfg, `timelines/${sym}`, 'PUT', payload);
        if (saved?.symbol === sym) {
          await gmWrite(KEYS.CLOUD_COMPLETED, cmd.id);
          setHudText(`☁️ ${sym}: ${rows.length}m enviados à Nuvem!`);
        } else {
          setHudText(`⚠️ Não foi possível enviar ${sym} à Nuvem.`);
        }
      } finally { cloudHarvestBusy = false; }
    }

    setInterval(pollCloudQueue, 4000);

    const handleRemotePullCmd = (rawVal) => {
      try {
        const cmd = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal;
        if (cmd && cmd.id && cmd.id !== lastHandledCmdId && Date.now() - (cmd.ts || 0) < 15000) {
          lastHandledCmdId = cmd.id;
          triggerAutoExportClick();
        }
      } catch (_) {}
    };

    const handleRemoteTlCmd = (rawVal) => {
      try {
        const cmd = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal;
        if (cmd && cmd.id && cmd.id !== lastHandledTlCmdId && Date.now() - (cmd.ts || 0) < 25000) {
          lastHandledTlCmdId = cmd.id;
          runAutomatedTimelineHarvest(cmd.symbol, '');
        }
      } catch (_) {}
    };

    if (typeof GM_addValueChangeListener === 'function') {
      try {
        GM_addValueChangeListener(KEYS.PULL_CMD, (_k, _old, newVal) => handleRemotePullCmd(newVal));
        GM_addValueChangeListener(KEYS.TL_PULL_CMD, (_k, _old, newVal) => handleRemoteTlCmd(newVal));
      } catch (_) {}
    }
    window.addEventListener('storage', (ev) => {
      if (ev.key === KEYS.PULL_CMD) handleRemotePullCmd(ev.newValue);
      if (ev.key === KEYS.TL_PULL_CMD) handleRemoteTlCmd(ev.newValue);
    });

    function applyAutoLoop(seconds) {
      loopSec = Number(seconds) || 0;
      if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
      gmWrite(KEYS.LOOP_SEC, loopSec);
      const btn = document.getElementById('eq10LoopBtn');
      if (btn) {
        btn.textContent = loopSec > 0 ? `⏱️ ${loopSec / 60}m` : '⏱️ OFF';
        btn.style.background = loopSec > 0 ? '#00d992' : '#1e293b';
        btn.style.color = loopSec > 0 ? '#020617' : '#cbd5e1';
      }
      if (loopSec > 0) {
        loopTimer = setInterval(() => {
          if (pathname.toLowerCase().startsWith('/panel')) triggerAutoExportClick();
        }, loopSec * 1000);
      }
    }

    function ensureEassetsHud() {
      if (!document.body || document.getElementById('eq10EasHud')) return;

      const hud = document.createElement('div');
      hud.id = 'eq10EasHud';
      hud.style.cssText = 'position:fixed;right:10px;bottom:14px;z-index:2147483646;background:rgba(9,12,16,0.96);border:1px solid rgba(0,217,146,0.7);color:#f8fafc;padding:7px 10px;border-radius:14px;font:600 11px -apple-system,system-ui,sans-serif;display:flex;flex-wrap:wrap;align-items:center;gap:6px;max-width:96vw;box-shadow:0 12px 28px rgba(0,0,0,0.85);touch-action:manipulation;';

      hud.innerHTML = `
        <span id="eq10EasStatus" style="color:#00d992;font-family:monospace;">⚡ eAssets v11.1</span>
        <button id="eq10PullSendBtn" type="button" style="background:linear-gradient(90deg,#00d992,#38bdf8);color:#090c10;border:0;border-radius:8px;padding:6px 10px;font-weight:800;cursor:pointer;">🚀 Extrair & Ir p/ Site</button>
        <button id="eq10SilentBtn" type="button" title="Extrai sem sair desta aba" style="background:#1e293b;color:#38bdf8;border:1px solid #334155;border-radius:8px;padding:6px 8px;font-weight:700;cursor:pointer;">🔄 Só Salvar</button>
        <button id="eq10LoopBtn" type="button" title="Auto-Loop silencioso no PC" style="background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:6px 8px;font-weight:700;cursor:pointer;">⏱️ OFF</button>
        <div id="eq10TlBtns" style="display:flex;align-items:center;gap:5px;border-left:1px solid #334155;padding-left:6px;">
          <span id="eq10TlCnt" style="color:#fde047;font-family:monospace;font-size:10px;">0m</span>
          <button id="eq10TlWaitSendBtn" type="button" title="Busca moeda, aguarda 10s lendo os dados e envia ao gráfico" style="background:#f5b700;color:#090c10;border:0;border-radius:8px;padding:5px 8px;font-weight:800;cursor:pointer;">⏳ 10s + Chart</button>
          <button id="eq10TlCopyBtn" type="button" style="background:#10b981;color:#090c10;border:0;border-radius:8px;padding:5px 8px;font-weight:800;cursor:pointer;">📋 TL</button>
          <button id="eq10TlBoxBtn" type="button" style="background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:8px;padding:5px 7px;cursor:pointer;">👁️</button>
        </div>
      `;
      document.body.appendChild(hud);

      document.getElementById('eq10PullSendBtn').onclick = async () => {
        if (!pathname.toLowerCase().startsWith('/panel')) {
          const base = (await gmRead(KEYS.LAST_TERMINAL_ORIGIN, DEFAULT_BASE_URL)) || DEFAULT_BASE_URL;
          window.location.href = `${EASSETS_PANEL_URL}#eq10_autopull=1&ret=${encodeURIComponent(base + '/index.html')}`;
          return;
        }
        autoRedirectOnCapture = true;
        triggerAutoExportClick();
      };

      document.getElementById('eq10SilentBtn').onclick = () => {
        autoRedirectOnCapture = false;
        triggerAutoExportClick();
      };

      document.getElementById('eq10LoopBtn').onclick = () => {
        const cycle = [0, 60, 180, 300];
        const next = cycle[(cycle.indexOf(loopSec) + 1) % cycle.length];
        applyAutoLoop(next);
      };

      document.getElementById('eq10TlWaitSendBtn').onclick = async () => {
        const base = (await gmRead(KEYS.LAST_TERMINAL_ORIGIN, DEFAULT_BASE_URL)) || DEFAULT_BASE_URL;
        const sym = detectTimelineSymbol();
        await runAutomatedTimelineHarvest(sym, `${base}/chart.html?symbol=${encodeURIComponent(sym)}`);
      };

      document.getElementById('eq10TlCopyBtn').onclick = () => {
        const pk = buildTimelinePack();
        const txt = pk.rows.length ? JSON.stringify(pk, null, 2) : (pk.rawLines || []).join('\n');
        if (!txt) { setHudText('⚠️ Role o Timeline!'); return; }
        const ok = copySyncImmediate(txt);
        gmWrite(KEYS.TIMELINE, pk);
        if (ok) setHudText(`✅ Copiado (${pk.count}m)!`);
        else openManualCopyModal(txt, `📋 ${pk.symbol} (${pk.count}m)`);
      };

      document.getElementById('eq10TlBoxBtn').onclick = () => {
        const pk = buildTimelinePack();
        const txt = pk.rows.length ? JSON.stringify(pk, null, 2) : ((pk.rawLines || []).join('\n') || 'Abra o Timeline 1m de uma moeda.');
        gmWrite(KEYS.TIMELINE, pk);
        openManualCopyModal(txt, `📋 ${pk.symbol} (${pk.count} min)`);
      };

      gmRead(KEYS.LOOP_SEC, 0).then((savedSec) => {
        if (savedSec > 0 && !isIOS) applyAutoLoop(savedSec);
      });
    }

    onDomReady(() => {
      ensureEassetsHud();
      scanVisibleTimelineRows();

      if (pendingAutoTlSym) {
        const targetSym = pendingAutoTlSym;
        const ret = pendingReturnUrl;
        pendingAutoTlSym = '';
        pendingReturnUrl = '';
        try { window.history.replaceState(null, '', pathname + window.location.search); } catch (_) {}
        setTimeout(() => runAutomatedTimelineHarvest(targetSym, ret), 1000);
      }

      if (autoRedirectOnCapture && pathname.toLowerCase().startsWith('/panel')) {
        try { window.history.replaceState(null, '', pathname + window.location.search); } catch (_) {}
        setHudText('⏳ Auto-extraindo painel...');
        let tries = 0;
        const waitTable = setInterval(async () => {
          tries++;
          if ((document.body && document.body.innerText.includes('USDT')) || tries >= 12) {
            clearInterval(waitTable);
            await triggerAutoExportClick();
          }
        }, 650);
      }

      window.addEventListener('scroll', () => {
        scanVisibleTimelineRows();
      }, { passive: true, capture: true });

      setInterval(() => {
        ensureEassetsHud();
        if (!document.hidden) scanVisibleTimelineRows();
      }, 2000);
    });

    return;
  }

  onDomReady(async () => {
    if (isNetlifyTerminal && !document.querySelector('meta[name="eassets-terminal"]') && !/encryptos/i.test(document.title || '')) {
      return;
    }

    const isChartPage = /\/chart\.html/i.test(pathname);
    const isBacktestPage = /\/backtest\.html/i.test(pathname);

    const baseDir = window.location.origin + pathname.replace(/\/(index|chart|backtest)\.html.*$/i, '').replace(/\/$/, '');
    await gmWrite(KEYS.LAST_TERMINAL_ORIGIN, baseDir || DEFAULT_BASE_URL);

    let lastCloudConfig = '';
    async function shareCloudConfig() {
      if (!isChartPage) return;
      const raw = localStorage.getItem(KEYS.CLOUD_CFG) || '';
      if (raw === lastCloudConfig) return;
      lastCloudConfig = raw;
      if (!raw) { await gmWrite(KEYS.CLOUD_CFG, { enabled: false }); return; }
      try { await gmWrite(KEYS.CLOUD_CFG, JSON.parse(raw)); } catch (_) {}
    }
    await shareCloudConfig();
    window.addEventListener('eq:cloud-config-updated', shareCloudConfig);
    window.addEventListener('storage', (ev) => { if (ev.key === KEYS.CLOUD_CFG) shareCloudConfig(); });

    let lastManifestId = '';
    let lastTlTs = 0;

    async function assembleEassetsJson(manifest) {
      if (!manifest || !manifest.chunkCount) return '';
      const parts = [];
      for (let i = 0; i < manifest.chunkCount; i++) {
        const ch = await gmReadRaw(KEYS.CHUNK_PRE + i);
        if (!ch && i < manifest.chunkCount - 1) return '';
        parts.push(ch);
      }
      return parts.join('');
    }

    function injectIntoActivePage(rawJson, viaLabel) {
      if (!rawJson || rawJson.length < 60) return;
      if (isChartPage || isBacktestPage) {
        try {
          const parsed = JSON.parse(rawJson);
          runInMainWorld(function (obj) {
            window.dispatchEvent(new CustomEvent('eq94:eassets-data', { detail: obj }));
          }, parsed);
        } catch (_) {}
      } else {
        runInMainWorld(function (payload) {
          if (typeof window.__receiveEassetsPayload === 'function') {
            window.__receiveEassetsPayload(payload.raw, payload.via);
          } else if (typeof window.onEAssetsSync === 'function') {
            window.onEAssetsSync(payload.raw, payload.via);
          } else {
            window.dispatchEvent(new CustomEvent('eassets-bridge-payload', { detail: { payload: payload.raw, source: payload.via } }));
          }
        }, { raw: rawJson, via: viaLabel || 'AutoBridge v11.1' });
      }
    }

    async function syncFromStorage(force = false) {
      const man = await gmRead(KEYS.MANIFEST, null);
      if (man && man.id && (force || man.id !== lastManifestId)) {
        const rawJson = await assembleEassetsJson(man);
        if (rawJson) {
          lastManifestId = man.id;
          injectIntoActivePage(rawJson, man.via || 'AutoBridge v11.1');
          const st = document.getElementById('eq10SiteEasTxt');
          if (st && man.coinCount) st.textContent = `⚡ ${man.coinCount}m`;
        }
      }

      if (isChartPage || isBacktestPage) {
        const tl = await gmRead(KEYS.TIMELINE, null);
        if (tl && Array.isArray(tl.rows) && tl.rows.length && (force || tl.ts > lastTlTs)) {
          lastTlTs = tl.ts;
          runInMainWorld(function (pk) {
            window.dispatchEvent(new CustomEvent('eq94:timeline-data', { detail: pk }));
          }, tl);
        }
      }
    }

    async function triggerRemoteOrRoundtripTimeline(rawSym) {
      const sym = normSym(rawSym || document.getElementById('sym-input')?.value || new URLSearchParams(window.location.search).get('symbol') || 'BTCUSDT');
      const cmdId = Date.now();
      await gmWrite(KEYS.TL_PULL_CMD, { id: cmdId, symbol: sym, ts: cmdId });
      const hb = await gmRead(KEYS.HEARTBEAT, null);

      const tlBtn = document.getElementById('eq10BtnRemoteTl');
      if (!isIOS && hb && hb.inTimeline && Date.now() - (hb.ts || 0) < 10000) {
        if (tlBtn) tlBtn.textContent = '⏳ 10s...';
        setTimeout(() => {
          if (tlBtn) tlBtn.textContent = '⚡ TL';
          syncFromStorage(true);
        }, TIMELINE_WAIT_MS + 2200);
        return;
      }

      const retUrl = encodeURIComponent(window.location.href.split('#')[0]);
      const dest = `${EASSETS_TIMELINE_URL}#eq11_autotl=${encodeURIComponent(sym)}&ret=${retUrl}`;
      if (isIOS) window.location.href = dest;
      else window.open(dest, 'EQ10_EASSETS_TAB');
    }

    if (!document.getElementById('eq10SiteEasPill')) {
      const pill = document.createElement('div');
      pill.id = 'eq10SiteEasPill';
      pill.style.cssText = 'position:fixed;left:12px;bottom:74px;z-index:2147483640;background:rgba(17,22,29,0.94);border:1px solid rgba(0,217,146,0.55);border-radius:12px;padding:5px 9px;display:flex;align-items:center;gap:6px;font:700 11px "JetBrains Mono",monospace;color:#edf2f7;box-shadow:0 8px 24px rgba(0,0,0,0.65);backdrop-filter:blur(8px);touch-action:manipulation;';
      pill.innerHTML = `
        <span id="eq10SiteEasTxt" style="color:#00d992;">⚡ eAssets</span>
        <button id="eq10BtnRemotePull" type="button" title="Extrair Painel Geral (500+ moedas)" style="background:linear-gradient(90deg,#00d992,#38bdf8);color:#090c10;border:0;border-radius:8px;padding:4px 8px;font-weight:800;cursor:pointer;">🔄 Painel</button>
        <button id="eq10BtnRemoteTl" type="button" title="Entra no Timeline, busca moeda, espera 10s lendo e envia ao gráfico" style="background:#f5b700;color:#090c10;border:0;border-radius:8px;padding:4px 8px;font-weight:800;cursor:pointer;">⚡ TL</button>
      `;
      document.body.appendChild(pill);

      document.getElementById('eq10BtnRemoteTl').onclick = () => triggerRemoteOrRoundtripTimeline();

      document.getElementById('eq10BtnRemotePull').onclick = async () => {
        const btn = document.getElementById('eq10BtnRemotePull');
        const cmdId = Date.now();
        await gmWrite(KEYS.PULL_CMD, { id: cmdId, ts: cmdId });
        const hb = await gmRead(KEYS.HEARTBEAT, null);

        if (!isIOS && hb && Date.now() - (hb.ts || 0) < 10000) {
          btn.textContent = '⏳...';
          setTimeout(() => { btn.textContent = '🔄 Painel'; syncFromStorage(true); }, 1400);
          return;
        }

        const retUrl = encodeURIComponent(window.location.href.split('#')[0]);
        const dest = `${EASSETS_PANEL_URL}#eq10_autopull=${cmdId}&ret=${retUrl}`;
        if (isIOS) window.location.href = dest;
        else window.open(dest, 'EQ10_EASSETS_TAB');
      };
    }

    window.addEventListener('eq10:pull-timeline', (ev) => {
      triggerRemoteOrRoundtripTimeline(ev?.detail?.symbol);
    });

    async function sendCoinTimeline(rawSym) {
      const sym = normSym(rawSym || '');
      if (!sym) return;
      const savedCoinTl = await gmRead(KEYS.TIMELINE_COIN_PRE + sym, null);
      if (savedCoinTl && Array.isArray(savedCoinTl.rows) && savedCoinTl.rows.length) {
        runInMainWorld(function (pk) {
          window.dispatchEvent(new CustomEvent('eq94:timeline-data', { detail: pk }));
        }, savedCoinTl);
      }
    }
    window.addEventListener('eq10:request-coin-timeline', (ev) => sendCoinTimeline(ev?.detail?.symbol));
    if (isChartPage) {
      sendCoinTimeline(new URLSearchParams(window.location.search).get('symbol') || document.getElementById('sym-input')?.value);
    }

    window.addEventListener('eq94:request-data', () => syncFromStorage(true));
    window.addEventListener('focus', () => syncFromStorage(false));

    if (typeof GM_addValueChangeListener === 'function') {
      try {
        GM_addValueChangeListener(KEYS.MANIFEST, () => syncFromStorage(true));
        GM_addValueChangeListener(KEYS.TIMELINE, () => syncFromStorage(true));
      } catch (_) {}
    }

    setTimeout(() => syncFromStorage(true), 450);
    setInterval(() => {
      if (!document.hidden) { syncFromStorage(false); shareCloudConfig(); }
    }, 3500);
  });
})();

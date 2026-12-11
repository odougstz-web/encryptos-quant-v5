/**
 * ENCRYPTOS BACKTEST — ABA PAPER TRADE (BOT TELEGRAM NUVEM)
 * Arquivo: js/ui/backtest-telegram-paper.js (v1.0.0)
 * Zero-Build IIFE • Safari iOS Safe • Stealth Carbono • Custos Reais 0,15%
 * Sincroniza /encryptos_v5/telegram_cloud_state.json do Firebase + WebSocket USD-M ao vivo
 * e injeta a aba "🤖📲 Paper Trade (Telegram)" dentro do backtest.html sem quebrar o layout.
 */
(function (root) {
  'use strict';

  if (root.EncryptosBacktestTgPaper) return;

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const PAPER_CFG_KEY = 'eq5_bt_tg_paper_cfg_v1';
  const HISTORY_KEY = 'eq5_bt_tg_paper_history_v1';
  const ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage

  function safeRead(key, fb) {
    try {
      const raw = root.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fb;
    } catch (_) {
      return fb;
    }
  }

  function safeWrite(key, val) {
    try {
      root.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  const paperCfg = Object.assign({
    capital: 1000,
    marginUsd: 50,
    leverage: 10,
    autoMirrorToLocalPaper: true
  }, safeRead(PAPER_CFG_KEY, {}) || {});

  const state = {
    activeTab: 'backtest', // 'backtest' | 'paper_tg'
    cloudUpdatedAt: 0,
    lastSyncTs: 0,
    syncOk: false,
    syncError: '',
    totalSent: 0,
    watching: {},
    cooldownBySym: {},
    livePrices: {},
    prevWatchingSnapshot: {},
    history: Array.isArray(safeRead(HISTORY_KEY, [])) ? safeRead(HISTORY_KEY, []) : [],
    ws: null,
    wsKey: '',
    hiddenSiblings: []
  };

  function getCloudConfig() {
    const saved = safeRead(CLOUD_CFG_KEY, {}) || {};
    const dbUrl = String(saved.dbUrl || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
    const authSecret = String(saved.authSecret || '').trim();
    return { dbUrl, authSecret };
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function fmtPrice(p) {
    const n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1000) return n.toFixed(2);
    if (n >= 10) return n.toFixed(3);
    if (n >= 1) return n.toFixed(4);
    return n.toFixed(5);
  }

  function fmtSigned(v, d = 2, suf = '%') {
    const n = Number(v) || 0;
    return `${n >= 0 ? '+' : ''}${n.toFixed(d)}${suf}`;
  }

  function fmtAgo(secOrMs) {
    const n = Number(secOrMs) || 0;
    if (!n) return '--';
    const ms = n < 1e12 ? n * 1000 : n;
    const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    return `${Math.floor(diff / 3600)}h ${Math.floor((diff % 3600) / 60)}m`;
  }

  function showToast(msg, tone) {
    if (typeof root.showToast === 'function' && root.showToast !== showToast) {
      try { root.showToast(msg, tone || 'info'); return; } catch (_) {}
    }
    let box = document.getElementById('eq-bttg-toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'eq-bttg-toast';
      box.style.cssText = 'position:fixed;bottom:calc(16px + env(safe-area-inset-bottom,0px));right:16px;z-index:99999;max-width:340px;padding:10px 14px;border-radius:12px;font:700 12px Inter,system-ui,sans-serif;border:1px solid #32323b;background:#0c0c0e;color:#f4f4f5;box-shadow:0 12px 30px rgba(0,0,0,.7);transition:opacity .2s';
      document.body.appendChild(box);
    }
    box.style.borderColor = tone === 'bad' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    box.textContent = msg;
    box.style.opacity = '1';
    clearTimeout(box.__t);
    box.__t = setTimeout(() => { box.style.opacity = '0'; }, 3500);
  }

  function calcMetrics(w, price) {
    const entry = Number(w?.entry) || 0;
    const px = Number(price) || entry;
    const side = String(w?.side || 'LONG').toUpperCase();
    const lev = Math.max(1, Number(paperCfg.leverage) || 10);
    const margin = Math.max(5, Number(paperCfg.marginUsd) || 50);
    const notional = margin * lev;

    if (!entry || !px) {
      return { px: entry, rawPct: 0, netPct: 0, roePct: 0, pnlUsd: 0, notional, margin, lev };
    }
    const rawPct = side === 'SHORT'
      ? ((entry - px) / entry) * 100
      : ((px - entry) / entry) * 100;
    const netPct = rawPct - (ROUNDTRIP_COST * 100);
    const roePct = netPct * lev;
    const pnlUsd = margin * (roePct / 100);
    return { px, rawPct, netPct, roePct, pnlUsd, notional, margin, lev };
  }

  /* =========================================================================
     1. SINCRONIA FIREBASE (/telegram_cloud_state + /standardized_latest)
     ========================================================================= */
  async function pullTelegramCloudState(manual) {
    const { dbUrl, authSecret } = getCloudConfig();
    const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';

    try {
      const [resTg, resStd] = await Promise.all([
        fetch(`${dbUrl}/encryptos_v5/telegram_cloud_state.json${authQ}`, { cache: 'no-store' }),
        fetch(`${dbUrl}/encryptos_v5/standardized_latest.json${authQ}`, { cache: 'no-store' }).catch(() => null)
      ]);

      if (!resTg.ok) throw new Error(`HTTP ${resTg.status}`);
      const tgData = await resTg.json();

      if (resStd && resStd.ok) {
        const stdData = await resStd.json().catch(() => null);
        const coins = stdData?.coins || stdData?.data || {};
        Object.keys(coins).forEach((sym) => {
          const p = parseFloat(coins[sym]?.price);
          if (Number.isFinite(p) && p > 0 && !state.livePrices[sym]) {
            state.livePrices[sym] = p;
          }
        });
      }

      const nextWatching = (tgData && typeof tgData.watching === 'object' && tgData.watching) ? tgData.watching : {};

      // Detecta posições que saíram do watching (encerradas na nuvem) para gravar no diário
      Object.keys(state.prevWatchingSnapshot).forEach((sym) => {
        if (!nextWatching[sym]) {
          const oldW = state.prevWatchingSnapshot[sym];
          const exitPx = state.livePrices[sym] || oldW.entry;
          const m = calcMetrics(oldW, exitPx);
          const already = state.history.some((h) => h.symbol === sym && h.openedSec === oldW.openedSec);
          if (!already) {
            state.history.unshift({
              id: `TG_${sym}_${oldW.openedSec || Date.now()}`,
              symbol: sym,
              side: oldW.side || 'LONG',
              entry: oldW.entry,
              exit: exitPx,
              stop: oldW.stop,
              beLocked: Boolean(oldW.beLocked),
              vacWarned: Boolean(oldW.vacWarned),
              roePct: Number(m.roePct.toFixed(2)),
              pnlUsd: Number(m.pnlUsd.toFixed(2)),
              openedSec: oldW.openedSec || 0,
              closedAt: Date.now(),
              reason: oldW.beLocked ? '🛡️ Encerrado Pós-0x0 (Nuvem)' : '🏁 Encerrado na Nuvem'
            });
            if (state.history.length > 250) state.history.length = 250;
            safeWrite(HISTORY_KEY, state.history);
          }
        }
      });

      state.watching = nextWatching;
      state.prevWatchingSnapshot = JSON.parse(JSON.stringify(nextWatching));
      state.cooldownBySym = (tgData && typeof tgData.cooldownBySym === 'object' && tgData.cooldownBySym) ? tgData.cooldownBySym : {};
      state.totalSent = Number(tgData?.totalSent || 0);
      state.cloudUpdatedAt = Number(tgData?.updatedAt || 0);
      state.lastSyncTs = Date.now();
      state.syncOk = true;
      state.syncError = '';

      // Espelha novas entradas do Telegram no Paper Bot local (se carregado na página)
      if (paperCfg.autoMirrorToLocalPaper && root.EncryptosPaperTelegram?.openPaperPosition) {
        const localOpen = root.EncryptosPaperTelegram.getState?.()?.openPositions || [];
        Object.entries(state.watching).forEach(([sym, w]) => {
          if (!localOpen.some((p) => p.symbol === sym)) {
            root.EncryptosPaperTelegram.openPaperPosition({
              symbol: sym,
              tf: '15m',
              side: w.side || 'LONG',
              entry: w.entry,
              stop: w.stop,
              liq1: w.liq1,
              leverage: paperCfg.leverage,
              strategyName: 'Bot Telegram Nuvem 24/7'
            }, { manual: true, source: 'Bot Telegram Nuvem 24/7' });
          }
        });
      }

      ensureBinanceStream();
      updateTabBadge();
      if (state.activeTab === 'paper_tg') renderPaperTab();
      if (manual) showToast(`☁️ Sincronizado: ${Object.keys(state.watching).length} abertas no Bot Telegram.`, 'ok');
    } catch (err) {
      state.syncOk = false;
      state.syncError = err?.message || 'Erro de conexão Firebase';
      updateTabBadge();
      if (state.activeTab === 'paper_tg') renderPaperTab();
      if (manual) showToast(`⚠️ Falha ao ler nuvem: ${state.syncError}`, 'warn');
    }
  }

  /* =========================================================================
     2. PREÇO AO VIVO VIA WEBSOCKET BINANCE USD-M + FALLBACK REST 12s
     ========================================================================= */
  function ensureBinanceStream() {
    const syms = Object.keys(state.watching);
    const key = syms.slice().sort().join(',');

    if (!syms.length) {
      if (state.ws) { try { state.ws.close(); } catch (_) {} state.ws = null; state.wsKey = ''; }
      return;
    }
    if (state.ws && state.wsKey === key && state.ws.readyState <= 1) return;
    if (state.ws) { try { state.ws.close(); } catch (_) {} state.ws = null; }
    state.wsKey = key;

    try {
      const streams = syms.map((s) => `${s.toLowerCase()}@miniTicker`).join('/');
      const sock = new WebSocket(`wss://fstream.binance.com/stream?streams=${streams}`);
      state.ws = sock;
      sock.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data)?.data;
          const px = parseFloat(d?.c);
          if (!d?.s || !Number.isFinite(px) || px <= 0) return;
          state.livePrices[d.s] = px;
          if (state.activeTab === 'paper_tg') updateLivePricesDom();
        } catch (_) {}
      };
      sock.onclose = () => {
        if (Object.keys(state.watching).length) setTimeout(ensureBinanceStream, 4000);
      };
    } catch (_) {}
  }

  async function pollRestPrices() {
    const syms = Object.keys(state.watching);
    if (!syms.length) return;
    for (const sym of syms) {
      try {
        const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${sym}`);
        if (!r.ok) continue;
        const d = await r.json();
        const px = parseFloat(d?.price);
        if (Number.isFinite(px) && px > 0) state.livePrices[sym] = px;
      } catch (_) {}
    }
    if (state.activeTab === 'paper_tg') updateLivePricesDom();
  }

  function updateLivePricesDom() {
    let floatUsd = 0;
    Object.entries(state.watching).forEach(([sym, w]) => {
      const m = calcMetrics(w, state.livePrices[sym]);
      floatUsd += m.pnlUsd;

      const pxEl = document.getElementById(`bttg-px-${sym}`);
      const pnlEl = document.getElementById(`bttg-pnl-${sym}`);
      const roeEl = document.getElementById(`bttg-roe-${sym}`);
      if (pxEl) pxEl.textContent = `$${fmtPrice(m.px)}`;
      if (pnlEl) {
        pnlEl.textContent = fmtSigned(m.pnlUsd, 2, ' USD');
        pnlEl.style.color = m.pnlUsd >= 0 ? '#00ff88' : '#ff1e42';
      }
      if (roeEl) {
        roeEl.textContent = `${fmtSigned(m.roePct, 1, '% ROE')} (${fmtSigned(m.netPct, 2, '%')})`;
        roeEl.style.color = m.roePct >= 5 ? '#00ff88' : (m.roePct >= 0 ? '#22c55e' : '#ff1e42');
      }
    });

    const totEl = document.getElementById('bttg-kpi-float');
    if (totEl) {
      totEl.textContent = fmtSigned(floatUsd, 2, ' USD');
      totEl.style.color = floatUsd >= 0 ? '#00ff88' : '#ff1e42';
    }
  }

  function exportCsv() {
    const hdr = 'Fechamento,Ativo,Lado,Entrada,Saida,Stop,Trava_0x0,Vacuo,PnL_Liq_USD,ROE_Pct,Motivo';
    const rows = state.history.map((h) => [
      new Date(h.closedAt).toISOString(),
      h.symbol,
      h.side,
      h.entry,
      h.exit,
      h.stop || '',
      h.beLocked ? 'SIM' : 'NAO',
      h.vacWarned ? 'SIM' : 'NAO',
      h.pnlUsd,
      h.roePct,
      `"${String(h.reason || '').replace(/"/g, '""')}"`
    ].join(','));
    const blob = new Blob(['\uFEFF' + [hdr].concat(rows).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `encryptos_paper_telegram_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  /* =========================================================================
     3. INJEÇÃO DA ABA NO BACKTEST.HTML (STEALTH CARBONO • MOBILE + DESKTOP)
     ========================================================================= */
  function getMainHost() {
    return document.querySelector('main') || document.getElementById('app') || document.body;
  }

  function mountTabBarAndPanel() {
    if (document.getElementById('eq-bttg-tabbar')) return;
    const host = getMainHost();

    const bar = document.createElement('div');
    bar.id = 'eq-bttg-tabbar';
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:10px auto 12px;max-width:1440px;padding:8px 12px;border-radius:14px;background:#0c0c0e;border:1px solid #232329;font-family:Inter,system-ui,sans-serif';
    bar.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <button type="button" id="eq-bttg-tab-bt" style="padding:7px 12px;border-radius:10px;font-weight:800;font-size:12px;cursor:pointer;border:1px solid #32323b;background:#ffffff;color:#050506">🧪 Backtest em Lote</button>
        <button type="button" id="eq-bttg-tab-tg" style="display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:10px;font-weight:800;font-size:12px;cursor:pointer;border:1px solid #32323b;background:#141418;color:#f4f4f5">
          <span>🤖📲 Paper Trade (Bot Telegram)</span>
          <span id="eq-bttg-count-badge" style="padding:1px 7px;border-radius:99px;background:#232329;color:#00ff88;font-family:'JetBrains Mono',monospace;font-size:11px">0</span>
        </button>
      </div>
      <div id="eq-bttg-sync-pill" style="font-size:11px;color:#8a8a95;font-family:'JetBrains Mono',monospace">☁️ Conectando nuvem...</div>
    `;

    const panel = document.createElement('section');
    panel.id = 'eq-bttg-panel';
    panel.style.cssText = 'display:none;max-width:1440px;margin:0 auto 24px;padding:0 4px;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#f4f4f5';

    host.insertBefore(panel, host.firstChild);
    host.insertBefore(bar, panel);

    document.getElementById('eq-bttg-tab-bt')?.addEventListener('click', () => switchTab('backtest'));
    document.getElementById('eq-bttg-tab-tg')?.addEventListener('click', () => switchTab('paper_tg'));
  }

  function updateTabBadge() {
    const count = Object.keys(state.watching).length;
    const badge = document.getElementById('eq-bttg-count-badge');
    if (badge) {
      badge.textContent = String(count);
      badge.style.background = count > 0 ? 'rgba(0,255,136,0.16)' : '#232329';
      badge.style.color = count > 0 ? '#00ff88' : '#9ca3af';
    }
    const pill = document.getElementById('eq-bttg-sync-pill');
    if (pill) {
      if (state.syncOk) {
        pill.style.color = '#22c55e';
        pill.textContent = `☁️ Nuvem OK • ${count} abertas • ${state.totalSent} sinais • há ${fmtAgo(state.lastSyncTs)}`;
      } else if (state.syncError) {
        pill.style.color = '#f97316';
        pill.textContent = `⚠️ ${state.syncError}`;
      }
    }
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    const host = getMainHost();
    const bar = document.getElementById('eq-bttg-tabbar');
    const panel = document.getElementById('eq-bttg-panel');
    const btnBt = document.getElementById('eq-bttg-tab-bt');
    const btnTg = document.getElementById('eq-bttg-tab-tg');
    if (!panel) return;

    if (tabName === 'paper_tg') {
      state.hiddenSiblings = [];
      Array.from(host.children).forEach((el) => {
        if (el === bar || el === panel || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
        if (el.style.display !== 'none') {
          state.hiddenSiblings.push({ el, prev: el.style.display });
          el.style.display = 'none';
        }
      });
      panel.style.display = 'block';
      if (btnBt) { btnBt.style.background = '#141418'; btnBt.style.color = '#d4d4d8'; }
      if (btnTg) { btnTg.style.background = '#00ff88'; btnTg.style.color = '#050506'; }
      renderPaperTab();
      pullTelegramCloudState(false);
    } else {
      panel.style.display = 'none';
      state.hiddenSiblings.forEach((item) => { item.el.style.display = item.prev || ''; });
      state.hiddenSiblings = [];
      if (btnBt) { btnBt.style.background = '#ffffff'; btnBt.style.color = '#050506'; }
      if (btnTg) { btnTg.style.background = '#141418'; btnTg.style.color = '#f4f4f5'; }
    }
  }

  function renderPaperTab() {
    const panel = document.getElementById('eq-bttg-panel');
    if (!panel) return;

    const openEntries = Object.entries(state.watching);
    let floatUsd = 0;
    openEntries.forEach(([sym, w]) => { floatUsd += calcMetrics(w, state.livePrices[sym]).pnlUsd; });

    const realizedUsd = state.history.reduce((acc, h) => acc + (Number(h.pnlUsd) || 0), 0);
    const eqNow = (Number(paperCfg.capital) || 1000) + realizedUsd + floatUsd;
    const wins = state.history.filter((h) => Number(h.pnlUsd) > 0).length;
    const wr = state.history.length ? Math.round((wins / state.history.length) * 100) : 0;

    const cooldownList = Object.entries(state.cooldownBySym || {})
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 12);

    panel.innerHTML = `
      <div style="display:grid;gap:12px">
        <!-- Cabeçalho + Controles de Simulação -->
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px">
            <div>
              <div style="font-size:15px;font-weight:800;color:#ffffff">🤖📲 Paper Trade Ao Vivo — Espelho do Bot Telegram 24/7</div>
              <div style="font-size:11.5px;color:#8a8a95">Lendo <code>/encryptos_v5/telegram_cloud_state</code> • Preço WebSocket USD-M • Custos 0,15% descontados</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" id="bttg-btn-sync" style="padding:7px 12px;border-radius:10px;background:#00ff88;color:#050506;font-weight:800;font-size:11.5px;cursor:pointer">🔄 Sincronizar Nuvem</button>
              <button type="button" id="bttg-btn-csv" style="padding:7px 12px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-weight:700;font-size:11.5px;cursor:pointer">⬇️ Diário CSV</button>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;margin-bottom:12px">
            <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:10px">
              <div style="font-size:10px;color:#8a8a95">Banca Estimada</div>
              <strong style="font-size:15px;color:#ffffff;font-family:'JetBrains Mono',monospace">$${eqNow.toFixed(2)}</strong>
            </div>
            <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:10px">
              <div style="font-size:10px;color:#8a8a95">PnL Flutuante (${openEntries.length} abertas)</div>
              <strong id="bttg-kpi-float" style="font-size:15px;color:${floatUsd >= 0 ? '#00ff88' : '#ff1e42'};font-family:'JetBrains Mono',monospace">${fmtSigned(floatUsd, 2, ' USD')}</strong>
            </div>
            <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:10px">
              <div style="font-size:10px;color:#8a8a95">Realizado (${state.history.length}t • Win ${wr}%)</div>
              <strong style="font-size:15px;color:${realizedUsd >= 0 ? '#22c55e' : '#ff1e42'};font-family:'JetBrains Mono',monospace">${fmtSigned(realizedUsd, 2, ' USD')}</strong>
            </div>
            <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:10px">
              <div style="font-size:10px;color:#8a8a95">Sinais na Nuvem</div>
              <strong style="font-size:15px;color:#00ff88;font-family:'JetBrains Mono',monospace">${state.totalSent} alertas</strong>
            </div>
          </div>

          <!-- Configuração rápida do tamanho da mão simulada -->
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-top:8px;border-top:1px solid #232329;font-size:11px;color:#8a8a95">
            <label style="display:inline-flex;align-items:center;gap:5px">Banca ($):
              <input id="bttg-inp-cap" type="number" value="${paperCfg.capital}" style="width:78px;padding:5px 7px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px">Margem/Trade ($):
              <input id="bttg-inp-mrg" type="number" value="${paperCfg.marginUsd}" style="width:68px;padding:5px 7px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px">Alavancagem (x):
              <input id="bttg-inp-lev" type="number" value="${paperCfg.leverage}" style="width:54px;padding:5px 7px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#00ff88;font-size:16px;font-family:'JetBrains Mono',monospace" />
            </label>
            <button type="button" id="bttg-btn-savecfg" style="padding:6px 10px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#00ff88;font-weight:700;cursor:pointer">💾 Aplicar</button>
          </div>
        </div>

        <!-- Posições Abertas do Bot Telegram -->
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
            <strong style="font-size:13px;color:#ffffff">📡 Entradas Ativas do Bot Telegram (${openEntries.length})</strong>
            <span style="font-size:11px;color:#8a8a95">Atualiza automaticamente a cada 15s</span>
          </div>

          ${openEntries.length === 0 ? `
            <div style="padding:18px;border-radius:12px;background:#050506;border:1px dashed #232329;text-align:center;font-size:12px;color:#8a8a95">
              Nenhuma operação aberta no nó <code>telegram_cloud_state/watching</code> agora.<br/>
              Assim que o bot disparar um sinal no Telegram (ex: XPLUSDT), ela aparece aqui ao vivo em até 15 segundos.
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">
              ${openEntries.map(([sym, w]) => {
                const m = calcMetrics(w, state.livePrices[sym]);
                const isLong = String(w.side || 'LONG').toUpperCase() === 'LONG';
                const statusBadge = w.vacWarned
                  ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(249,115,22,.16);color:#f97316;font-weight:800;font-size:10px">⚠️ VÁCUO</span>'
                  : (w.beLocked
                    ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(0,255,136,.15);color:#00ff88;font-weight:800;font-size:10px">🛡️ 0x0 TRAVADO</span>'
                    : '<span style="padding:2px 7px;border-radius:6px;background:#141418;color:#d4d4d8;font-weight:700;font-size:10px">🟢 EM CURSO</span>');
                return `
                  <div style="background:#050506;border:1px solid ${m.roePct >= 5 ? 'rgba(0,255,136,.45)' : '#232329'};border-radius:14px;padding:12px;display:grid;gap:8px">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                      <div style="display:flex;align-items:center;gap:6px">
                        <strong style="font-size:14px;color:#ffffff">${esc(sym)}</strong>
                        <span style="padding:2px 6px;border-radius:6px;font-size:10px;font-weight:800;background:${isLong ? 'rgba(34,197,94,.16)' : 'rgba(255,30,66,.16)'};color:${isLong ? '#00ff88' : '#ff1e42'}">${esc(w.side || 'LONG')} ${m.lev}x</span>
                      </div>
                      ${statusBadge}
                    </div>

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;font-family:'JetBrains Mono',monospace">
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Entrada</span><strong>$${fmtPrice(w.entry)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Preço Ao Vivo</span><strong id="bttg-px-${esc(sym)}" style="color:#ffffff">$${fmtPrice(m.px)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Stop Atual</span><strong style="color:${w.beLocked ? '#00ff88' : '#ff1e42'}">$${fmtPrice(w.stop)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Alvo 0x0 (Liq 1)</span><strong style="color:#22c55e">$${fmtPrice(w.liq1)}</strong></div>
                    </div>

                    <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #232329;font-family:'JetBrains Mono',monospace">
                      <div>
                        <strong id="bttg-pnl-${esc(sym)}" style="font-size:13px;color:${m.pnlUsd >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(m.pnlUsd, 2, ' USD')}</strong>
                        <div id="bttg-roe-${esc(sym)}" style="font-size:10.5px;color:${m.roePct >= 0 ? '#22c55e' : '#ff1e42'}">${fmtSigned(m.roePct, 1, '% ROE')} (${fmtSigned(m.netPct, 2, '%')})</div>
                      </div>
                      <span style="font-size:10px;color:#8a8a95">há ${fmtAgo(w.openedSec)}</span>
                    </div>

                    <div style="display:flex;gap:6px">
                      <a href="./chart.html?symbol=${encodeURIComponent(sym)}&tf=15m" style="flex:1;text-align:center;text-decoration:none;padding:7px;border-radius:9px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-weight:700;font-size:11px">📈 Abrir Gráfico</a>
                      <button type="button" data-bttg-close="${esc(sym)}" style="padding:7px 10px;border-radius:9px;background:#141418;border:1px solid #32323b;color:#ff1e42;font-weight:800;font-size:11px;cursor:pointer">Registrar Saída</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <!-- Histórico & Cooldowns da Nuvem -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
          <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
            <strong style="font-size:13px;color:#ffffff;display:block;margin-bottom:8px">📒 Histórico de Trades Encerrados (${state.history.length})</strong>
            ${state.history.length === 0 ? `<div style="font-size:11.5px;color:#8a8a95">Os fechamentos das operações do Bot Telegram ficarão registrados aqui automaticamente.</div>` : state.history.slice(0, 12).map((h) => `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 9px;border-radius:10px;background:#050506;border:1px solid #232329;margin-bottom:6px;font-size:11px">
                <div>
                  <strong style="color:#fff">${esc(h.symbol)}</strong>
                  <span style="color:${h.side === 'LONG' ? '#22c55e' : '#ff1e42'};font-weight:800"> ${esc(h.side)}</span>
                  <div style="font-size:10px;color:#8a8a95">${esc(h.reason)} • $${fmtPrice(h.entry)} ➔ $${fmtPrice(h.exit)}</div>
                </div>
                <div style="text-align:right;font-family:'JetBrains Mono',monospace">
                  <strong style="color:${Number(h.pnlUsd) >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(h.pnlUsd, 2, ' USD')}</strong>
                  <div style="font-size:10px;color:${Number(h.roePct) >= 0 ? '#22c55e' : '#ff1e42'}">${fmtSigned(h.roePct, 1, '% ROE')}</div>
                </div>
              </div>
            `).join('')}
          </div>

          <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
            <strong style="font-size:13px;color:#ffffff;display:block;margin-bottom:8px">⏱️ Últimos Sinais em Cooldown na Nuvem (${cooldownList.length})</strong>
            ${cooldownList.length === 0 ? `<div style="font-size:11.5px;color:#8a8a95">Nenhum ativo em cooldown no momento.</div>` : `
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                ${cooldownList.map(([sym, ts]) => `
                  <a href="./chart.html?symbol=${encodeURIComponent(sym)}&tf=15m" style="text-decoration:none;padding:6px 10px;border-radius:10px;background:#050506;border:1px solid #232329;color:#f4f4f5;font-size:11px;font-family:'JetBrains Mono',monospace">
                    <strong>${esc(sym)}</strong> <span style="color:#8a8a95">há ${fmtAgo(ts)}</span>
                  </a>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    document.getElementById('bttg-btn-sync')?.addEventListener('click', () => pullTelegramCloudState(true));
    document.getElementById('bttg-btn-csv')?.addEventListener('click', exportCsv);
    document.getElementById('bttg-btn-savecfg')?.addEventListener('click', () => {
      paperCfg.capital = Math.max(50, Number(document.getElementById('bttg-inp-cap')?.value) || 1000);
      paperCfg.marginUsd = Math.max(5, Number(document.getElementById('bttg-inp-mrg')?.value) || 50);
      paperCfg.leverage = Math.max(1, Math.min(50, Number(document.getElementById('bttg-inp-lev')?.value) || 10));
      safeWrite(PAPER_CFG_KEY, paperCfg);
      showToast(`💾 Preset Paper atualizado: $${paperCfg.marginUsd} em ${paperCfg.leverage}x.`, 'ok');
      renderPaperTab();
    });

    panel.querySelectorAll('[data-bttg-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sym = btn.getAttribute('data-bttg-close');
        const w = state.watching[sym];
        if (!w) return;
        const exitPx = state.livePrices[sym] || w.entry;
        const m = calcMetrics(w, exitPx);
        state.history.unshift({
          id: `TG_MAN_${sym}_${Date.now()}`,
          symbol: sym,
          side: w.side || 'LONG',
          entry: w.entry,
          exit: exitPx,
          stop: w.stop,
          beLocked: Boolean(w.beLocked),
          vacWarned: Boolean(w.vacWarned),
          roePct: Number(m.roePct.toFixed(2)),
          pnlUsd: Number(m.pnlUsd.toFixed(2)),
          openedSec: w.openedSec || 0,
          closedAt: Date.now(),
          reason: '🖐️ Registrado Manualmente no App'
        });
        safeWrite(HISTORY_KEY, state.history);
        showToast(`✅ Saída de ${sym} registrada: ${fmtSigned(m.pnlUsd, 2, ' USD')} (${fmtSigned(m.roePct, 1, '% ROE')})`, m.pnlUsd >= 0 ? 'ok' : 'bad');
        renderPaperTab();
      });
    });
  }

  function boot() {
    mountTabBarAndPanel();
    pullTelegramCloudState(false);
    setInterval(() => pullTelegramCloudState(false), 15000);
    setInterval(pollRestPrices, 12000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.EncryptosBacktestTgPaper = {
    VERSION: '1.0.0',
    switchTab,
    pullTelegramCloudState,
    exportCsv,
    getState: () => state
  };
})(window);

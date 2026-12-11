/**
 * ENCRYPTOS BACKTEST — ABA PAPER TRADE (BOT TELEGRAM NUVEM + CONTROLE & ML ONLINE)
 * Arquivo: js/ui/backtest-telegram-paper.js (v2.1.0)
 * Zero-Build IIFE • Safari iOS Safe • Stealth Carbono • Custos Reais 0,15%
 * - Controle remoto 1-toque na nuvem: Só LONG | Só SHORT | BOTH + Stop Máx + Parcial 25% + ML
 * - Mostra Parcial de 25% realizada (+lucro garantido no bolso) e 75% livre no 0x0
 * - Placar ao vivo do ML Online (LONG vs SHORT: acertos, erros, Mega-Wins e pesos aprendidos)
 * - Exportação CSV completa: operações ABERTAS ao vivo + FECHADAS (Nuvem + Local)
 */
(function (root) {
  'use strict';

  if (root.EncryptosBacktestTgPaper) return;

  const CLOUD_CFG_KEY = 'eq_cloud_sync_cfg_v1';
  const DEFAULT_CLOUD_URL = 'https://encryptos-cloud-default-rtdb.firebaseio.com';
  const PAPER_CFG_KEY = 'eq5_bt_tg_paper_cfg_v1';
  const LOCAL_HISTORY_KEY = 'eq5_bt_tg_paper_history_v1';
  const ROUNDTRIP_COST = 0.0015; // 0,10% Taker ida/volta + 0,05% slippage

  const DEFAULT_CLOUD_BOT_CFG = {
    sideMode: 'BOTH',
    enableReversals: true,
    maxStopPct: 3.0,
    partialTakePct: 25,
    partialTriggerRoePct: 20,
    minOiTrend: 5.5,
    maxOpenPositions: 6,
    maxOpenLong: 4,
    maxOpenShort: 2,
    mlEnabled: true,
    mlMinProb: 46,
    autoTightenVacuum: false
  };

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
    activeTab: 'backtest',
    cloudUpdatedAt: 0,
    lastSyncTs: 0,
    syncOk: false,
    syncError: '',
    savingCloudCfg: false,
    totalSent: 0,
    watching: {},
    cooldownBySym: {},
    cloudHistory: [],
    localHistory: Array.isArray(safeRead(LOCAL_HISTORY_KEY, [])) ? safeRead(LOCAL_HISTORY_KEY, []) : [],
    mlModel: null,
    cloudBotCfg: Object.assign({}, DEFAULT_CLOUD_BOT_CFG),
    cloudBotCfgLoaded: false,
    livePrices: {},
    ws: null,
    wsKey: '',
    hiddenSiblings: []
  };

  function getFirebaseConfig() {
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
    box.__t = setTimeout(() => { box.style.opacity = '0'; }, 3600);
  }

  /* =========================================================================
     1. CÁLCULO EXATO COM PARCIAL 25% + 75% LIVRE NO 0x0 (PÓS-0,15%)
     ========================================================================= */
  function calcOpenMetrics(w, price) {
    const entry = Number(w?.entry) || 0;
    const px = Number(price) || entry;
    const side = String(w?.side || 'LONG').toUpperCase();
    const lev = Math.max(1, Number(w?.leverage || paperCfg.leverage || 10));
    const margin = Math.max(5, Number(paperCfg.marginUsd) || 50);

    if (!entry || !px) {
      return { px: entry, rawPct: 0, netLegPct: 0, legRoePct: 0, totalRoePct: 0, totalNetPct: 0, pnlUsd: 0, lockedUsd: 0, realizedRoePct: 0, remWeight: 1, lev, margin };
    }

    const rawPct = side === 'SHORT'
      ? ((entry - px) / entry) * 100
      : ((px - entry) / entry) * 100;
    const netLegPct = rawPct - (ROUNDTRIP_COST * 100);
    const legRoePct = netLegPct * lev;

    const partialTaken = Boolean(w?.partialTaken);
    const remWeight = Number.isFinite(Number(w?.remWeight)) ? Number(w.remWeight) : (partialTaken ? 0.75 : 1.0);
    const realizedRoePct = Number(w?.realizedRoePct || 0);
    const totalRoePct = realizedRoePct + (remWeight * legRoePct);
    const totalNetPct = totalRoePct / lev;
    const pnlUsd = margin * (totalRoePct / 100);
    const lockedUsd = margin * (realizedRoePct / 100);

    return { px, rawPct, netLegPct, legRoePct, totalRoePct, totalNetPct, pnlUsd, lockedUsd, realizedRoePct, remWeight, lev, margin };
  }

  function getMergedHistory() {
    const margin = Math.max(5, Number(paperCfg.marginUsd) || 50);
    const map = new Map();

    const addRec = (h, src) => {
      if (!h || !h.symbol) return;
      const key = h.id || `${h.symbol}_${h.openedSec || h.closedAt || 0}`;
      if (map.has(key)) return;
      const roePct = Number(h.roePct || 0);
      const pnlUsd = Number.isFinite(Number(h.pnlUsd))
        ? Number(h.pnlUsd)
        : Number((margin * (roePct / 100)).toFixed(2));
      map.set(key, Object.assign({ source: src }, h, { roePct, pnlUsd }));
    };

    (state.cloudHistory || []).forEach((h) => addRec(h, 'NUVEM'));
    (state.localHistory || []).forEach((h) => addRec(h, 'LOCAL'));

    return Array.from(map.values()).sort((a, b) => (Number(b.closedAt) || 0) - (Number(a.closedAt) || 0));
  }

  /* =========================================================================
     2. SINCRONIA FIREBASE (ESTADO + CONFIGURAÇÃO HOT-RELOAD + PREÇOS)
     ========================================================================= */
  async function saveCloudBotConfig(patch, silent) {
    const { dbUrl, authSecret } = getFirebaseConfig();
    const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';
    const nextCfg = Object.assign({}, DEFAULT_CLOUD_BOT_CFG, state.cloudBotCfg, patch || {});
    nextCfg.updatedAt = Date.now();
    state.cloudBotCfg = nextCfg;
    state.savingCloudCfg = true;
    if (state.activeTab === 'paper_tg') renderPaperTab();

    try {
      const res = await fetch(`${dbUrl}/encryptos_v5/telegram_cloud_config.json${authQ}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextCfg)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.cloudBotCfgLoaded = true;
      state.savingCloudCfg = false;
      if (!silent) showToast(`☁️ Nuvem atualizada: ${nextCfg.sideMode} • Stop ≤ ${nextCfg.maxStopPct}% • Parcial ${nextCfg.partialTakePct}% (+${nextCfg.partialTriggerRoePct}% ROE)`, 'ok');
      if (state.activeTab === 'paper_tg') renderPaperTab();
      return true;
    } catch (err) {
      state.savingCloudCfg = false;
      showToast(`⚠️ Erro ao gravar na nuvem: ${err?.message || 'rede'}`, 'warn');
      if (state.activeTab === 'paper_tg') renderPaperTab();
      return false;
    }
  }

  async function pullTelegramCloudState(manual) {
    const { dbUrl, authSecret } = getFirebaseConfig();
    const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';

    try {
      const [resTg, resCfg, resStd] = await Promise.all([
        fetch(`${dbUrl}/encryptos_v5/telegram_cloud_state.json${authQ}`, { cache: 'no-store' }),
        fetch(`${dbUrl}/encryptos_v5/telegram_cloud_config.json${authQ}`, { cache: 'no-store' }).catch(() => null),
        fetch(`${dbUrl}/encryptos_v5/standardized_latest.json${authQ}`, { cache: 'no-store' }).catch(() => null)
      ]);

      if (!resTg.ok) throw new Error(`HTTP ${resTg.status}`);
      const tgData = await resTg.json();

      if (resCfg && resCfg.ok) {
        const cfgData = await resCfg.json().catch(() => null);
        if (cfgData && typeof cfgData === 'object') {
          state.cloudBotCfg = Object.assign({}, DEFAULT_CLOUD_BOT_CFG, cfgData);
          state.cloudBotCfgLoaded = true;
        }
      } else if (!state.cloudBotCfgLoaded && tgData?.activeConfig) {
        state.cloudBotCfg = Object.assign({}, DEFAULT_CLOUD_BOT_CFG, tgData.activeConfig);
      }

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

      state.watching = (tgData && typeof tgData.watching === 'object' && tgData.watching) ? tgData.watching : {};
      state.cooldownBySym = (tgData && typeof tgData.cooldownBySym === 'object' && tgData.cooldownBySym) ? tgData.cooldownBySym : {};
      state.cloudHistory = Array.isArray(tgData?.history) ? tgData.history : [];
      state.mlModel = (tgData && typeof tgData.mlModel === 'object') ? tgData.mlModel : null;
      state.totalSent = Number(tgData?.totalSent || 0);
      state.cloudUpdatedAt = Number(tgData?.updatedAt || 0);
      state.lastSyncTs = Date.now();
      state.syncOk = true;
      state.syncError = '';

      ensureBinanceStream();
      updateTabBadge();
      if (state.activeTab === 'paper_tg') renderPaperTab();
      if (manual) showToast(`☁️ Sincronizado: ${Object.keys(state.watching).length} abertas • ${getMergedHistory().length} encerradas.`, 'ok');
    } catch (err) {
      state.syncOk = false;
      state.syncError = err?.message || 'Erro de conexão Firebase';
      updateTabBadge();
      if (state.activeTab === 'paper_tg') renderPaperTab();
      if (manual) showToast(`⚠️ Falha ao ler nuvem: ${state.syncError}`, 'warn');
    }
  }

  /* =========================================================================
     3. PREÇO AO VIVO VIA WEBSOCKET BINANCE USD-M + FALLBACK REST 12s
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
      const m = calcOpenMetrics(w, state.livePrices[sym]);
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
        roeEl.textContent = `${fmtSigned(m.totalRoePct, 1, '% ROE')} (${fmtSigned(m.totalNetPct, 2, '%')})`;
        roeEl.style.color = m.totalRoePct >= 10 ? '#00ff88' : (m.totalRoePct >= 0 ? '#22c55e' : '#ff1e42');
      }
    });

    const totEl = document.getElementById('bttg-kpi-float');
    if (totEl) {
      totEl.textContent = fmtSigned(floatUsd, 2, ' USD');
      totEl.style.color = floatUsd >= 0 ? '#00ff88' : '#ff1e42';
    }
  }

  /* =========================================================================
     4. EXPORTAÇÃO CSV COMPLETA (ABERTAS AO VIVO + FECHADAS NUVEM/LOCAL)
     ========================================================================= */
  function csvCell(v) {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCsv() {
    const hdr = [
      'Status', 'Data_Hora', 'Ativo', 'Lado', 'Setup', 'Alavancagem',
      'Entrada', 'Preco_Atual_Ou_Saida', 'Stop', 'Parcial_25_Feita',
      'ROE_Parcial_Bolso_Pct', 'Trava_0x0', 'Vacuo', 'MFE_Pct', 'MAE_Pct',
      'ML_Prob_Entrada', 'ML_Resultado', 'PnL_Liq_USD', 'ROE_Total_Pct', 'Motivo'
    ];

    const rows = [];

    // 1. Operações ABERTAS ao vivo
    Object.entries(state.watching).forEach(([sym, w]) => {
      const m = calcOpenMetrics(w, state.livePrices[sym]);
      rows.push([
        'ABERTA',
        w.openedSec ? new Date(w.openedSec * 1000).toISOString() : new Date().toISOString(),
        sym,
        w.side || 'LONG',
        w.setupTag || '6 Pilares',
        `${m.lev}x`,
        w.entry,
        m.px,
        w.stop || '',
        w.partialTaken ? 'SIM' : 'NAO',
        Number(w.realizedRoePct || 0).toFixed(2),
        w.beLocked ? 'SIM' : 'NAO',
        w.vacWarned ? 'SIM' : 'NAO',
        w.mfePct ?? '',
        w.maePct ?? '',
        w.mlProb ?? '',
        'EM_CURSO',
        m.pnlUsd.toFixed(2),
        m.totalRoePct.toFixed(2),
        w.partialTaken ? 'Parcial 25% no bolso + 75% livre no 0x0' : 'Em curso na nuvem'
      ].map(csvCell).join(','));
    });

    // 2. Operações FECHADAS (Nuvem + Local)
    getMergedHistory().forEach((h) => {
      rows.push([
        'FECHADA',
        h.closedAt ? new Date(h.closedAt).toISOString() : '',
        h.symbol,
        h.side || 'LONG',
        h.setupTag || '6 Pilares',
        `${h.leverage || paperCfg.leverage}x`,
        h.entry,
        h.exit,
        h.stop || '',
        h.partialTaken ? 'SIM' : 'NAO',
        Number(h.realizedRoePct || 0).toFixed(2),
        h.beLocked ? 'SIM' : 'NAO',
        h.vacWarned ? 'SIM' : 'NAO',
        h.mfePct ?? '',
        h.maePct ?? '',
        h.mlProbAtEntry ?? '',
        h.mlOutcome || 'N/A',
        Number(h.pnlUsd || 0).toFixed(2),
        Number(h.roePct || 0).toFixed(2),
        h.reason || 'Encerrado'
      ].map(csvCell).join(','));
    });

    const blob = new Blob(['\uFEFF' + [hdr.join(',')].concat(rows).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `encryptos_paper_telegram_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    showToast(`⬇️ CSV exportado com ${rows.length} operações (abertas + fechadas).`, 'ok');
  }

  /* =========================================================================
     5. INJEÇÃO DA ABA & RENDERIZAÇÃO (STEALTH CARBONO • MOBILE + DESKTOP)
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
        const modeTxt = state.cloudBotCfg.sideMode === 'LONG_ONLY' ? 'SÓ LONG' : (state.cloudBotCfg.sideMode === 'SHORT_ONLY' ? 'SÓ SHORT' : 'LONG+SHORT');
        pill.style.color = '#22c55e';
        pill.textContent = `☁️ ${modeTxt} • ${count} abertas • ${state.totalSent} alertas • há ${fmtAgo(state.lastSyncTs)}`;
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

  function renderMlBucketCard(title, toneColor, bucket, featureNames) {
    const b = bucket || { samples: 0, wins: 0, megaWins: 0, losses: 0, breakevens: 0, lossStreak: 0, totalRoePct: 0, weights: [] };
    const closed = (b.wins || 0) + (b.losses || 0);
    const wr = closed > 0 ? Math.round((b.wins / closed) * 100) : 0;
    const names = Array.isArray(featureNames) && featureNames.length ? featureNames : ['OI', 'LSR', 'Range', 'TPS', 'EXP_BTC', 'RSI', 'Pavio', 'BTC'];
    const pairs = (Array.isArray(b.weights) ? b.weights : []).map((w, i) => ({ name: names[i] || `F${i}`, val: Number(w) || 0 }));
    pairs.sort((a, c) => c.val - a.val);
    const topWeights = pairs.slice(0, 4);

    return `
      <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:11px;display:grid;gap:7px">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <strong style="font-size:12px;color:${toneColor}">${title}</strong>
          <span style="font-size:11px;font-family:'JetBrains Mono',monospace;color:${wr >= 58 ? '#00ff88' : (wr >= 45 ? '#d4d4d8' : '#f97316')}">Win ${wr}% (${b.samples || 0} treinos)</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:11px;font-family:'JetBrains Mono',monospace;color:#d4d4d8">
          <span>✅ <b style="color:#00ff88">${b.wins || 0}W</b> (${b.megaWins || 0} Mega)</span>
          <span>🛑 <b style="color:#ff1e42">${b.losses || 0}L</b></span>
          <span>🛡️ <b style="color:#9ca3af">${b.breakevens || 0} BE</b></span>
          <span>ROE: <b style="color:${(b.totalRoePct || 0) >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(b.totalRoePct || 0, 1, '%')}</b></span>
        </div>
        ${b.lossStreak >= 2 ? `<div style="font-size:10.5px;color:#f97316">⚠️ Sequência de ${b.lossStreak} stops: ML apertou o filtro automaticamente.</div>` : ''}
        ${topWeights.length ? `
          <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:4px;border-top:1px solid #141418">
            ${topWeights.map((p) => `<span style="padding:2px 6px;border-radius:6px;background:#141418;border:1px solid #232329;font-size:10px;font-family:'JetBrains Mono',monospace;color:#d4d4d8">${esc(p.name)}: <b style="color:${p.val >= 0.5 ? '#00ff88' : '#9ca3af'}">${p.val.toFixed(2)}</b></span>`).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderPaperTab() {
    const panel = document.getElementById('eq-bttg-panel');
    if (!panel) return;

    const openEntries = Object.entries(state.watching);
    const mergedHist = getMergedHistory();
    let floatUsd = 0;
    openEntries.forEach(([sym, w]) => { floatUsd += calcOpenMetrics(w, state.livePrices[sym]).pnlUsd; });

    const realizedUsd = mergedHist.reduce((acc, h) => acc + (Number(h.pnlUsd) || 0), 0);
    const eqNow = (Number(paperCfg.capital) || 1000) + realizedUsd + floatUsd;
    const wins = mergedHist.filter((h) => Number(h.pnlUsd) > 0).length;
    const wr = mergedHist.length ? Math.round((wins / mergedHist.length) * 100) : 0;

    const c = state.cloudBotCfg;
    const btnModeStyle = (m, activeBg, activeFg) => (
      c.sideMode === m
        ? `flex:1;min-width:105px;padding:9px 10px;border-radius:10px;font-weight:800;font-size:12px;cursor:pointer;border:1px solid ${activeBg};background:${activeBg};color:${activeFg}`
        : `flex:1;min-width:105px;padding:9px 10px;border-radius:10px;font-weight:700;font-size:12px;cursor:pointer;border:1px solid #32323b;background:#141418;color:#d4d4d8`
    );

    const cooldownList = Object.entries(state.cooldownBySym || {})
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 12);

    panel.innerHTML = `
      <div style="display:grid;gap:12px">
        <!-- 1. KPIs & Banca Simulada -->
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px">
            <div>
              <div style="font-size:15px;font-weight:800;color:#ffffff">🤖📲 Paper Trade Ao Vivo — Bot Telegram &amp; Surf de Reversões</div>
              <div style="font-size:11.5px;color:#8a8a95">Parcial única ${c.partialTakePct}% em +${c.partialTriggerRoePct}% ROE ➔ ${100 - c.partialTakePct}% livre no 0x0 • Custos 0,15% descontados</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" id="bttg-btn-sync" style="padding:7px 12px;border-radius:10px;background:#00ff88;color:#050506;font-weight:800;font-size:11.5px;cursor:pointer">🔄 Sincronizar</button>
              <button type="button" id="bttg-btn-csv" style="padding:7px 12px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-weight:700;font-size:11.5px;cursor:pointer">⬇️ CSV (${openEntries.length + mergedHist.length})</button>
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
              <div style="font-size:10px;color:#8a8a95">Realizado (${mergedHist.length}t • Win ${wr}%)</div>
              <strong style="font-size:15px;color:${realizedUsd >= 0 ? '#22c55e' : '#ff1e42'};font-family:'JetBrains Mono',monospace">${fmtSigned(realizedUsd, 2, ' USD')}</strong>
            </div>
            <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:10px">
              <div style="font-size:10px;color:#8a8a95">Sinais na Nuvem</div>
              <strong style="font-size:15px;color:#00ff88;font-family:'JetBrains Mono',monospace">${state.totalSent} alertas</strong>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-top:8px;border-top:1px solid #232329;font-size:11px;color:#8a8a95">
            <label style="display:inline-flex;align-items:center;gap:5px">Banca ($):
              <input id="bttg-inp-cap" type="number" value="${paperCfg.capital}" style="width:76px;padding:5px 7px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px">Margem/Trade ($):
              <input id="bttg-inp-mrg" type="number" value="${paperCfg.marginUsd}" style="width:66px;padding:5px 7px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px">Alavancagem (x):
              <input id="bttg-inp-lev" type="number" value="${paperCfg.leverage}" style="width:52px;padding:5px 7px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#00ff88;font-size:16px;font-family:'JetBrains Mono',monospace" />
            </label>
            <button type="button" id="bttg-btn-savecfg" style="padding:6px 10px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#00ff88;font-weight:700;cursor:pointer">💾 Aplicar Mão</button>
          </div>
        </div>

        <!-- 2. Controle Remoto da Nuvem (Hot-Reload 20s) -->
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px;display:grid;gap:10px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
            <strong style="font-size:13px;color:#ffffff">🎛️ Controle Remoto do Bot na Nuvem (Hot-Reload 20s)</strong>
            <span style="font-size:11px;color:#8a8a95">Salva direto em <code>telegram_cloud_config</code></span>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:6px">
            <button type="button" data-cloud-mode="LONG_ONLY" style="${btnModeStyle('LONG_ONLY', '#00ff88', '#050506')}">🟢 Só LONG</button>
            <button type="button" data-cloud-mode="SHORT_ONLY" style="${btnModeStyle('SHORT_ONLY', '#ff1e42', '#ffffff')}">🔴 Só SHORT</button>
            <button type="button" data-cloud-mode="BOTH" style="${btnModeStyle('BOTH', '#ffffff', '#050506')}">⚡ LONG + SHORT</button>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;font-size:10.5px;color:#8a8a95">
            <label>Stop Máx (%)
              <input id="bttg-c-stop" type="number" step="0.2" value="${c.maxStopPct}" style="width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;box-sizing:border-box" />
            </label>
            <label>Parcial (%)
              <input id="bttg-c-part" type="number" step="5" value="${c.partialTakePct}" style="width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#00ff88;font-size:16px;box-sizing:border-box" />
            </label>
            <label>Gatilho Parcial (ROE%)
              <input id="bttg-c-proe" type="number" step="2" value="${c.partialTriggerRoePct}" style="width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#00ff88;font-size:16px;box-sizing:border-box" />
            </label>
            <label>OI_Trend Mín.
              <input id="bttg-c-oi" type="number" step="0.5" value="${c.minOiTrend}" style="width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;box-sizing:border-box" />
            </label>
            <label>Máx. Abertas
              <input id="bttg-c-maxo" type="number" step="1" value="${c.maxOpenPositions}" style="width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;box-sizing:border-box" />
            </label>
            <label>ML Mín. (%)
              <input id="bttg-c-mlmin" type="number" step="2" value="${c.mlMinProb}" style="width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;background:#050506;border:1px solid #32323b;color:#fff;font-size:16px;box-sizing:border-box" />
            </label>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding-top:6px;border-top:1px solid #232329;font-size:11.5px;color:#d4d4d8">
            <div style="display:flex;flex-wrap:wrap;gap:12px">
              <label style="display:inline-flex;align-items:center;gap:5px"><input id="bttg-c-rev" type="checkbox" ${c.enableReversals ? 'checked' : ''} /> 🔄 Reversões (Spring/UTAD)</label>
              <label style="display:inline-flex;align-items:center;gap:5px"><input id="bttg-c-mlon" type="checkbox" ${c.mlEnabled ? 'checked' : ''} /> 🧠 Veto ML Online</label>
            </div>
            <button type="button" id="bttg-btn-savecloud" style="padding:8px 14px;border-radius:10px;background:#00ff88;color:#050506;font-weight:800;font-size:12px;cursor:pointer">${state.savingCloudCfg ? '⏳ Salvando...' : '☁️ Salvar Config na Nuvem'}</button>
          </div>
        </div>

        <!-- 3. Placar do Machine Learning Online (Aprende com Erros e Acertos) -->
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px;display:grid;gap:10px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
            <strong style="font-size:13px;color:#ffffff">🧠 Placar do Machine Learning Online (Aprende com Erros &amp; Acertos)</strong>
            <span style="font-size:11px;color:#8a8a95">Atualiza os pesos a cada fechamento real na nuvem</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px">
            ${renderMlBucketCard('🟢 CÉREBRO LONG (Ignição & Spring)', '#00ff88', state.mlModel?.long, state.mlModel?.featureNames)}
            ${renderMlBucketCard('🔴 CÉREBRO SHORT (Flush & UTAD)', '#ff1e42', state.mlModel?.short, state.mlModel?.featureNames)}
          </div>
        </div>

        <!-- 4. Entradas Ativas do Bot Telegram -->
        <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
            <strong style="font-size:13px;color:#ffffff">📡 Entradas Ativas do Bot Telegram (${openEntries.length})</strong>
            <span style="font-size:11px;color:#8a8a95">Atualiza ao vivo via WebSocket + Nuvem 15s</span>
          </div>

          ${openEntries.length === 0 ? `
            <div style="padding:18px;border-radius:12px;background:#050506;border:1px dashed #232329;text-align:center;font-size:12px;color:#8a8a95">
              Nenhuma operação aberta agora no modo <b>${esc(c.sideMode)}</b>. Assim que um sinal disparar no Telegram, ele aparece aqui ao vivo.
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(295px,1fr));gap:10px">
              ${openEntries.map(([sym, w]) => {
                const m = calcOpenMetrics(w, state.livePrices[sym]);
                const isLong = String(w.side || 'LONG').toUpperCase() === 'LONG';
                const statusBadge = w.vacWarned
                  ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(249,115,22,.16);color:#f97316;font-weight:800;font-size:10px">⚠️ VÁCUO</span>'
                  : (w.partialTaken
                    ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(0,255,136,.16);color:#00ff88;font-weight:800;font-size:10px">💰 25% + 0x0</span>'
                    : (w.beLocked
                      ? '<span style="padding:2px 7px;border-radius:6px;background:rgba(0,255,136,.14);color:#22c55e;font-weight:800;font-size:10px">🛡️ 0x0 TRAVADO</span>'
                      : '<span style="padding:2px 7px;border-radius:6px;background:#141418;color:#d4d4d8;font-weight:700;font-size:10px">🟢 EM CURSO</span>'));

                return `
                  <div style="background:#050506;border:1px solid ${w.partialTaken || m.totalRoePct >= 15 ? 'rgba(0,255,136,.45)' : '#232329'};border-radius:14px;padding:12px;display:grid;gap:8px">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                        <strong style="font-size:14px;color:#ffffff">${esc(sym)}</strong>
                        <span style="padding:2px 6px;border-radius:6px;font-size:10px;font-weight:800;background:${isLong ? 'rgba(34,197,94,.16)' : 'rgba(255,30,66,.16)'};color:${isLong ? '#00ff88' : '#ff1e42'}">${esc(w.side || 'LONG')} ${m.lev}x</span>
                        ${w.mlProb ? `<span style="font-size:10px;color:#9ca3af;font-family:'JetBrains Mono',monospace">🧠${w.mlProb}%</span>` : ''}
                      </div>
                      ${statusBadge}
                    </div>

                    ${w.setupTag ? `<div style="font-size:10.5px;color:#8a8a95">${esc(w.setupTag)}</div>` : ''}

                    ${w.partialTaken ? `
                      <div style="padding:6px 8px;border-radius:8px;background:rgba(0,255,136,.08);border:1px solid rgba(0,255,136,.25);font-size:10.5px;color:#00ff88;font-family:'JetBrains Mono',monospace">
                        💰 Parcial 25% no bolso: <b>+${m.realizedRoePct.toFixed(1)}% ROE (+$${m.lockedUsd.toFixed(2)})</b> • ${Math.round(m.remWeight * 100)}% livre no 0x0
                      </div>
                    ` : ''}

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;font-family:'JetBrains Mono',monospace">
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Entrada</span><strong>$${fmtPrice(w.entry)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Preço Ao Vivo</span><strong id="bttg-px-${esc(sym)}" style="color:#ffffff">$${fmtPrice(m.px)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Stop Atual</span><strong style="color:${w.beLocked ? '#00ff88' : '#ff1e42'}">$${fmtPrice(w.stop)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Alvo Parcial 25%</span><strong style="color:#22c55e">$${fmtPrice(w.liq1)}</strong></div>
                    </div>

                    <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #232329;font-family:'JetBrains Mono',monospace">
                      <div>
                        <strong id="bttg-pnl-${esc(sym)}" style="font-size:13px;color:${m.pnlUsd >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(m.pnlUsd, 2, ' USD')}</strong>
                        <div id="bttg-roe-${esc(sym)}" style="font-size:10.5px;color:${m.totalRoePct >= 0 ? '#22c55e' : '#ff1e42'}">${fmtSigned(m.totalRoePct, 1, '% ROE')} (${fmtSigned(m.totalNetPct, 2, '%')})</div>
                      </div>
                      <span style="font-size:10px;color:#8a8a95">há ${fmtAgo(w.openedSec)}</span>
                    </div>

                    <div style="display:flex;gap:6px">
                      <a href="./chart.html?symbol=${encodeURIComponent(sym)}&tf=15m" style="flex:1;text-align:center;text-decoration:none;padding:7px;border-radius:9px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-weight:700;font-size:11px">📈 Gráfico</a>
                      <button type="button" data-bttg-close="${esc(sym)}" style="padding:7px 10px;border-radius:9px;background:#141418;border:1px solid #32323b;color:#ff1e42;font-weight:800;font-size:11px;cursor:pointer">Registrar Saída</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <!-- 5. Histórico Combinado (Nuvem + Local) & Cooldowns -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">
          <div style="background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px">
            <strong style="font-size:13px;color:#ffffff;display:block;margin-bottom:8px">📒 Histórico Encerrado 24/7 (${mergedHist.length})</strong>
            ${mergedHist.length === 0 ? `<div style="font-size:11.5px;color:#8a8a95">Os fechamentos da nuvem v2.1 serão gravados aqui automaticamente (e o botão CSV já exporta todas as abertas).</div>` : mergedHist.slice(0, 15).map((h) => `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 9px;border-radius:10px;background:#050506;border:1px solid #232329;margin-bottom:6px;font-size:11px">
                <div>
                  <strong style="color:#fff">${esc(h.symbol)}</strong>
                  <span style="color:${h.side === 'LONG' ? '#22c55e' : '#ff1e42'};font-weight:800"> ${esc(h.side)}</span>
                  ${h.partialTaken ? '<span style="color:#00ff88;font-size:9.5px"> • 💰25%</span>' : ''}
                  ${h.mlOutcome && h.mlOutcome !== 'N/A' ? `<span style="color:#9ca3af;font-size:9.5px"> • 🧠${esc(h.mlOutcome)}</span>` : ''}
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
            <strong style="font-size:13px;color:#ffffff;display:block;margin-bottom:8px">⏱️ Ativos em Cooldown na Nuvem (${cooldownList.length})</strong>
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

    // Bind Eventos Locais
    document.getElementById('bttg-btn-sync')?.addEventListener('click', () => pullTelegramCloudState(true));
    document.getElementById('bttg-btn-csv')?.addEventListener('click', exportCsv);
    document.getElementById('bttg-btn-savecfg')?.addEventListener('click', () => {
      paperCfg.capital = Math.max(50, Number(document.getElementById('bttg-inp-cap')?.value) || 1000);
      paperCfg.marginUsd = Math.max(5, Number(document.getElementById('bttg-inp-mrg')?.value) || 50);
      paperCfg.leverage = Math.max(1, Math.min(50, Number(document.getElementById('bttg-inp-lev')?.value) || 10));
      safeWrite(PAPER_CFG_KEY, paperCfg);
      showToast(`💾 Mão atualizada: $${paperCfg.marginUsd} em ${paperCfg.leverage}x.`, 'ok');
      renderPaperTab();
    });

    // Bind Botões 1-toque de Direção na Nuvem (LONG_ONLY | SHORT_ONLY | BOTH)
    panel.querySelectorAll('[data-cloud-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-cloud-mode');
        saveCloudBotConfig({ sideMode: mode }, false);
      });
    });

    // Bind Botão Salvar Config Completa na Nuvem
    document.getElementById('bttg-btn-savecloud')?.addEventListener('click', () => {
      saveCloudBotConfig({
        maxStopPct: Math.max(0.8, Math.min(9.5, Number(document.getElementById('bttg-c-stop')?.value) || 3.0)),
        partialTakePct: Math.max(10, Math.min(50, Number(document.getElementById('bttg-c-part')?.value) || 25)),
        partialTriggerRoePct: Math.max(5, Math.min(100, Number(document.getElementById('bttg-c-proe')?.value) || 20)),
        minOiTrend: Number(document.getElementById('bttg-c-oi')?.value ?? 5.5),
        maxOpenPositions: Math.max(1, Math.min(20, Number(document.getElementById('bttg-c-maxo')?.value) || 6)),
        mlMinProb: Math.max(20, Math.min(85, Number(document.getElementById('bttg-c-mlmin')?.value) || 46)),
        enableReversals: Boolean(document.getElementById('bttg-c-rev')?.checked),
        mlEnabled: Boolean(document.getElementById('bttg-c-mlon')?.checked)
      }, false);
    });

    // Bind Fechamento Manual Local
    panel.querySelectorAll('[data-bttg-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sym = btn.getAttribute('data-bttg-close');
        const w = state.watching[sym];
        if (!w) return;
        const exitPx = state.livePrices[sym] || w.entry;
        const m = calcOpenMetrics(w, exitPx);
        state.localHistory.unshift({
          id: `TG_MAN_${sym}_${Date.now()}`,
          symbol: sym,
          side: w.side || 'LONG',
          setupTag: w.setupTag || '6 Pilares',
          leverage: m.lev,
          entry: w.entry,
          exit: exitPx,
          stop: w.stop,
          partialTaken: Boolean(w.partialTaken),
          realizedRoePct: Number(w.realizedRoePct || 0),
          beLocked: Boolean(w.beLocked),
          vacWarned: Boolean(w.vacWarned),
          roePct: Number(m.totalRoePct.toFixed(2)),
          pnlUsd: Number(m.pnlUsd.toFixed(2)),
          openedSec: w.openedSec || 0,
          closedAt: Date.now(),
          reason: '🖐️ Registrado Manualmente no App'
        });
        safeWrite(LOCAL_HISTORY_KEY, state.localHistory.slice(0, 200));
        showToast(`✅ Saída de ${sym} registrada: ${fmtSigned(m.pnlUsd, 2, ' USD')} (${fmtSigned(m.totalRoePct, 1, '% ROE')})`, m.pnlUsd >= 0 ? 'ok' : 'bad');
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
    VERSION: '2.1.0',
    switchTab,
    pullTelegramCloudState,
    saveCloudBotConfig,
    exportCsv,
    getState: () => state
  };
})(window);

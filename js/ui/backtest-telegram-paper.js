/**
 * ENCRYPTOS BACKTEST — ABA PAPER TRADE (BOT TELEGRAM NUVEM + CONTROLE & ML ONLINE)
 * Arquivo: js/ui/backtest-telegram-paper.js (v2.2.0)
 * Zero-Build IIFE • Safari iOS Safe • Stealth Carbono • Custos Reais 0,15%
 * - Fechar Trade Real (1 moeda ou Fechar Todas): remove de watching no Firebase e salva no histórico 24/7
 * - Limpar Histórico (Local ou Nuvem + Local) com modal customizado (sem alert/confirm nativo)
 * - Exportação CSV Blindada (Desktop + Safari iOS): download .csv + modal com cópia em 1 toque
 * - Controle remoto 1-toque na nuvem (Só LONG | Só SHORT | BOTH) + Placar ML Online recolhível
 */
(function (root) {
  'use strict';

  if (root.EncryptosBacktestTgPaper && root.EncryptosBacktestTgPaper.VERSION === '2.2.0') return;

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
    leverage: 10
  }, safeRead(PAPER_CFG_KEY, {}) || {});

  const state = {
    activeTab: 'backtest',
    cloudUpdatedAt: 0,
    lastSyncTs: 0,
    syncOk: false,
    syncError: '',
    savingCloudCfg: false,
    busyAction: false,
    showCloudControls: false,
    showMlPanel: true,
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
    hiddenSiblings: [],
    lastCsvUrl: ''
  };

  function getFirebaseConfig() {
    const saved = safeRead(CLOUD_CFG_KEY, {}) || {};
    const dbUrl = String(saved.dbUrl || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, '');
    const authSecret = String(saved.authSecret || '').trim();
    return { dbUrl, authSecret };
  }

  function fbUrl(nodePath) {
    const { dbUrl, authSecret } = getFirebaseConfig();
    const clean = String(nodePath || '').replace(/^\/+/, '');
    const authQ = authSecret ? `?auth=${encodeURIComponent(authSecret)}` : '';
    return `${dbUrl}/encryptos_v5/${clean}.json${authQ}`;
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
    if (n >= 0.01) return n.toFixed(5);
    return n.toFixed(6);
  }

  function fmtSigned(v, d = 2, suf = '') {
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
      box.className = 'eq-bttg-toast';
      document.body.appendChild(box);
    }
    box.style.borderColor = tone === 'bad' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    box.textContent = msg;
    box.style.opacity = '1';
    box.style.pointerEvents = 'auto';
    clearTimeout(box.__t);
    box.__t = setTimeout(() => {
      box.style.opacity = '0';
      box.style.pointerEvents = 'none';
    }, 3800);
  }

  /* =========================================================================
     1. ESTILOS STEALTH CARBONO (MOBILE PRO iOS + DESKTOP)
     ========================================================================= */
  function injectStylesOnce() {
    if (document.getElementById('eq-bttg-styles')) return;
    const st = document.createElement('style');
    st.id = 'eq-bttg-styles';
    st.textContent = `
      .eq-bttg-bar {
        display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;
        margin:10px auto 12px;max-width:1440px;padding:8px 12px;border-radius:14px;
        background:#0c0c0e;border:1px solid #232329;font-family:Inter,system-ui,sans-serif;
      }
      .eq-bttg-panel {
        display:none;max-width:1440px;margin:0 auto calc(28px + env(safe-area-inset-bottom,0px));
        padding:0 6px;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#f4f4f5;
      }
      .eq-bttg-card {
        background:#0c0c0e;border:1px solid #232329;border-radius:16px;padding:14px;
      }
      .eq-bttg-subcard {
        background:#050506;border:1px solid #232329;border-radius:13px;padding:12px;
      }
      .eq-bttg-mono {
        font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,monospace;
        font-variant-numeric:tabular-nums;
      }
      .eq-bttg-btn {
        display:inline-flex;align-items:center;justify-content:center;gap:5px;
        padding:8px 12px;border-radius:10px;font-weight:700;font-size:12px;
        cursor:pointer;border:1px solid #32323b;background:#141418;color:#f4f4f5;
        transition:opacity .15s,border-color .15s,background .15s;min-height:36px;
      }
      .eq-bttg-btn:hover { border-color:#52525b; }
      .eq-bttg-btn:disabled { opacity:.5;cursor:not-allowed; }
      .eq-bttg-btn-primary { background:#00ff88;color:#050506;border-color:#00ff88;font-weight:800; }
      .eq-bttg-btn-white { background:#ffffff;color:#050506;border-color:#ffffff;font-weight:800; }
      .eq-bttg-btn-danger { background:rgba(255,30,66,.12);color:#ff1e42;border-color:rgba(255,30,66,.4);font-weight:800; }
      .eq-bttg-btn-warn { background:rgba(249,115,22,.12);color:#f97316;border-color:rgba(249,115,22,.4);font-weight:800; }
      .eq-bttg-input {
        padding:7px 9px;border-radius:9px;background:#050506;border:1px solid #32323b;
        color:#ffffff;font-size:16px;box-sizing:border-box;outline:none;
      }
      .eq-bttg-input:focus { border-color:#00ff88; }
      .eq-bttg-toast {
        position:fixed;bottom:calc(18px + env(safe-area-inset-bottom,0px));right:16px;left:16px;
        margin:0 auto;max-width:380px;z-index:100001;padding:11px 14px;border-radius:12px;
        font:700 12px Inter,system-ui,sans-serif;border:1px solid #32323b;background:#0c0c0e;
        color:#f4f4f5;box-shadow:0 14px 36px rgba(0,0,0,.78);transition:opacity .2s;
        opacity:0;pointer-events:none;text-align:center;
      }
      .eq-bttg-modal-bg {
        position:fixed;inset:0;z-index:100000;background:rgba(5,5,6,.82);
        backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;
        padding:16px;padding-bottom:calc(16px + env(safe-area-inset-bottom,0px));
      }
      .eq-bttg-modal {
        width:100%;max-width:460px;background:#0c0c0e;border:1px solid #32323b;
        border-radius:18px;padding:16px;color:#f4f4f5;box-shadow:0 24px 60px rgba(0,0,0,.85);
        display:grid;gap:12px;max-height:88dvh;overflow-y:auto;
      }
      @media (max-width:640px) {
        .eq-bttg-card { padding:12px; }
        .eq-bttg-btn { padding:8px 10px;font-size:11.5px; }
      }
    `;
    document.head.appendChild(st);
  }

  /* =========================================================================
     2. MODAL CUSTOMIZADO SAFARI iOS SAFE (ZERO alert / confirm / prompt)
     ========================================================================= */
  function closeModal() {
    const old = document.getElementById('eq-bttg-modal-bg');
    if (old) old.remove();
  }

  function openModal({ title, bodyHtml, actions }) {
    closeModal();
    const bg = document.createElement('div');
    bg.id = 'eq-bttg-modal-bg';
    bg.className = 'eq-bttg-modal-bg';

    const box = document.createElement('div');
    box.className = 'eq-bttg-modal';
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <strong style="font-size:14.5px;color:#ffffff">${title}</strong>
        <button type="button" id="eq-bttg-modal-x" class="eq-bttg-btn" style="min-height:30px;padding:4px 9px">✕</button>
      </div>
      <div style="font-size:12.5px;line-height:1.45;color:#d4d4d8">${bodyHtml}</div>
      <div id="eq-bttg-modal-actions" style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;padding-top:4px"></div>
    `;

    bg.appendChild(box);
    document.body.appendChild(bg);

    bg.addEventListener('click', (ev) => { if (ev.target === bg) closeModal(); });
    document.getElementById('eq-bttg-modal-x')?.addEventListener('click', closeModal);

    const actWrap = document.getElementById('eq-bttg-modal-actions');
    (actions || []).forEach((a) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `eq-bttg-btn ${a.cls || ''}`;
      btn.textContent = a.label;
      btn.addEventListener('click', () => {
        if (typeof a.onClick === 'function') a.onClick(btn);
      });
      actWrap.appendChild(btn);
    });
  }

  /* =========================================================================
     3. CÁLCULO EXATO COM PARCIAL 25% + 75% LIVRE NO 0x0 (PÓS-0,15%)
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
     4. AÇÕES REAIS NA NUVEM: FECHAR TRADE, FECHAR TODOS & LIMPAR HISTÓRICO
     ========================================================================= */
  function buildClosedRecord(sym, w, exitPx, reason) {
    const m = calcOpenMetrics(w, exitPx);
    return {
      id: `TG_MAN_${sym}_${w.openedSec || Date.now()}`,
      symbol: sym,
      side: w.side || 'LONG',
      setupTag: w.setupTag || 'Engine v5',
      leverage: m.lev,
      entry: Number(w.entry) || 0,
      exit: Number(exitPx) || Number(w.entry) || 0,
      stop: Number(w.stop) || 0,
      partialTaken: Boolean(w.partialTaken),
      realizedRoePct: Number(w.realizedRoePct || 0),
      beLocked: Boolean(w.beLocked),
      vacWarned: Boolean(w.vacWarned),
      mfePct: Number(w.mfePct || 0),
      maePct: Number(w.maePct || 0),
      netPct: Number(m.totalNetPct.toFixed(2)),
      roePct: Number(m.totalRoePct.toFixed(2)),
      pnlUsd: Number(m.pnlUsd.toFixed(2)),
      mlProbAtEntry: w.mlProb || null,
      mlOutcome: m.totalRoePct >= 25 ? 'MEGA_WIN' : (m.totalRoePct >= 3 ? 'WIN' : (m.totalRoePct <= -3.5 ? 'LOSS_TRAP' : 'BE_SCRATCH')),
      openedSec: w.openedSec || 0,
      closedAt: Date.now(),
      reason: reason || '🖐️ Fechado Manualmente no App'
    };
  }

  async function closeTradeOnCloud(sym) {
    const w = state.watching[sym];
    if (!w) return;
    state.busyAction = true;

    try {
      const exitPx = state.livePrices[sym] || w.entry;
      const rec = buildClosedRecord(sym, w, exitPx, '🖐️ Fechado Manualmente no App');

      const curRes = await fetch(fbUrl('telegram_cloud_state'), { cache: 'no-store' });
      const curState = curRes.ok ? (await curRes.json() || {}) : {};
      const nextWatching = (curState.watching && typeof curState.watching === 'object') ? Object.assign({}, curState.watching) : Object.assign({}, state.watching);
      delete nextWatching[sym];

      const nextHistory = Array.isArray(curState.history) ? curState.history.slice() : state.cloudHistory.slice();
      nextHistory.unshift(rec);
      if (nextHistory.length > 200) nextHistory.length = 200;

      const nextPayload = Object.assign({}, curState, {
        watching: nextWatching,
        history: nextHistory,
        updatedAt: Date.now()
      });

      const putRes = await fetch(fbUrl('telegram_cloud_state'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextPayload)
      });
      if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);

      delete state.watching[sym];
      state.cloudHistory = nextHistory;
      state.localHistory.unshift(rec);
      if (state.localHistory.length > 200) state.localHistory.length = 200;
      safeWrite(LOCAL_HISTORY_KEY, state.localHistory);

      ensureBinanceStream();
      updateTabBadge();
      renderPaperTab();
      showToast(`✅ ${sym} fechado na nuvem: ${fmtSigned(rec.pnlUsd, 2, ' USD')} (${fmtSigned(rec.roePct, 1, '% ROE')})`, rec.pnlUsd >= 0 ? 'ok' : 'bad');
    } catch (err) {
      showToast(`⚠️ Erro ao fechar ${sym} na nuvem: ${err?.message || 'verifique permissão Firebase'}`, 'warn');
    } finally {
      state.busyAction = false;
    }
  }

  async function closeAllTradesOnCloud() {
    const syms = Object.keys(state.watching);
    if (!syms.length) return;
    state.busyAction = true;

    try {
      const curRes = await fetch(fbUrl('telegram_cloud_state'), { cache: 'no-store' });
      const curState = curRes.ok ? (await curRes.json() || {}) : {};
      const nextHistory = Array.isArray(curState.history) ? curState.history.slice() : state.cloudHistory.slice();

      let totalUsd = 0;
      syms.forEach((sym) => {
        const w = state.watching[sym];
        if (!w) return;
        const exitPx = state.livePrices[sym] || w.entry;
        const rec = buildClosedRecord(sym, w, exitPx, '🖐️ Fechamento Geral no App');
        totalUsd += rec.pnlUsd;
        nextHistory.unshift(rec);
        state.localHistory.unshift(rec);
      });

      if (nextHistory.length > 200) nextHistory.length = 200;
      if (state.localHistory.length > 200) state.localHistory.length = 200;

      const nextPayload = Object.assign({}, curState, {
        watching: {},
        history: nextHistory,
        updatedAt: Date.now()
      });

      const putRes = await fetch(fbUrl('telegram_cloud_state'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextPayload)
      });
      if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);

      state.watching = {};
      state.cloudHistory = nextHistory;
      safeWrite(LOCAL_HISTORY_KEY, state.localHistory);

      ensureBinanceStream();
      updateTabBadge();
      renderPaperTab();
      showToast(`✅ ${syms.length} trades fechados na nuvem (${fmtSigned(totalUsd, 2, ' USD')}).`, totalUsd >= 0 ? 'ok' : 'warn');
    } catch (err) {
      showToast(`⚠️ Erro ao fechar todos na nuvem: ${err?.message || 'rede'}`, 'warn');
    } finally {
      state.busyAction = false;
    }
  }

  async function clearHistory(clearCloud) {
    state.busyAction = true;
    try {
      state.localHistory = [];
      safeWrite(LOCAL_HISTORY_KEY, []);

      if (clearCloud) {
        const curRes = await fetch(fbUrl('telegram_cloud_state'), { cache: 'no-store' });
        const curState = curRes.ok ? (await curRes.json() || {}) : {};
        const nextPayload = Object.assign({}, curState, {
          history: [],
          updatedAt: Date.now()
        });
        const putRes = await fetch(fbUrl('telegram_cloud_state'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextPayload)
        });
        if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);
        state.cloudHistory = [];
      }

      renderPaperTab();
      showToast(clearCloud ? '🧹 Histórico limpo na Nuvem e no Navegador!' : '🧹 Histórico local limpo!', 'ok');
    } catch (err) {
      showToast(`⚠️ Falha ao limpar histórico na nuvem: ${err?.message || 'rede'}`, 'warn');
    } finally {
      state.busyAction = false;
    }
  }

  function promptCloseTrade(sym) {
    const w = state.watching[sym];
    if (!w) return;
    const m = calcOpenMetrics(w, state.livePrices[sym]);
    openModal({
      title: `Fechar Trade — ${esc(sym)} (${esc(w.side || 'LONG')})`,
      bodyHtml: `
        <div class="eq-bttg-subcard eq-bttg-mono" style="display:grid;gap:6px;margin-bottom:8px;font-size:12px">
          <div style="display:flex;justify-content:space-between"><span style="color:#8a8a95">Entrada:</span><strong>$${fmtPrice(w.entry)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:#8a8a95">Preço Ao Vivo:</span><strong>$${fmtPrice(m.px)}</strong></div>
          <div style="display:flex;justify-content:space-between"><span style="color:#8a8a95">Resultado Líq. (pós-0,15%):</span><strong style="color:${m.pnlUsd >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(m.pnlUsd, 2, ' USD')} (${fmtSigned(m.totalRoePct, 1, '% ROE')})</strong></div>
        </div>
        <div style="font-size:11.5px;color:#8a8a95">Isso remove <b>${esc(sym)}</b> das entradas ativas na nuvem (Firebase) e registra a saída no Histórico 24/7.</div>
      `,
      actions: [
        { label: 'Cancelar', onClick: closeModal },
        {
          label: 'Confirmar Fechamento',
          cls: 'eq-bttg-btn-danger',
          onClick: async (btn) => {
            btn.disabled = true;
            btn.textContent = '⏳ Fechando...';
            await closeTradeOnCloud(sym);
            closeModal();
          }
        }
      ]
    });
  }

  function promptCloseAll() {
    const count = Object.keys(state.watching).length;
    if (!count) return;
    openModal({
      title: `Fechar Todas as Operações (${count})`,
      bodyHtml: `Deseja encerrar agora todas as <b>${count} posições abertas</b> do Bot Telegram no preço ao vivo e mover todas para o histórico?`,
      actions: [
        { label: 'Cancelar', onClick: closeModal },
        {
          label: `Fechar Todas (${count})`,
          cls: 'eq-bttg-btn-danger',
          onClick: async (btn) => {
            btn.disabled = true;
            btn.textContent = '⏳ Fechando...';
            await closeAllTradesOnCloud();
            closeModal();
          }
        }
      ]
    });
  }

  function promptClearHistory() {
    const total = getMergedHistory().length;
    openModal({
      title: '🧹 Limpar Histórico de Trades',
      bodyHtml: `Você tem <b>${total} registro(s)</b> no histórico combinado. Escolha o que deseja apagar (as operações abertas não serão afetadas):`,
      actions: [
        { label: 'Cancelar', onClick: closeModal },
        {
          label: 'Só Local',
          cls: 'eq-bttg-btn-warn',
          onClick: async (btn) => {
            btn.disabled = true;
            await clearHistory(false);
            closeModal();
          }
        },
        {
          label: 'Nuvem + Local',
          cls: 'eq-bttg-btn-danger',
          onClick: async (btn) => {
            btn.disabled = true;
            btn.textContent = '⏳ Limpando...';
            await clearHistory(true);
            closeModal();
          }
        }
      ]
    });
  }

  /* =========================================================================
     5. SINCRONIA FIREBASE (ESTADO + CONFIGURAÇÃO HOT-RELOAD + PREÇOS)
     ========================================================================= */
  async function saveCloudBotConfig(patch, silent) {
    const nextCfg = Object.assign({}, DEFAULT_CLOUD_BOT_CFG, state.cloudBotCfg, patch || {});
    nextCfg.updatedAt = Date.now();
    state.cloudBotCfg = nextCfg;
    state.savingCloudCfg = true;
    if (state.activeTab === 'paper_tg') renderPaperTab();

    try {
      const res = await fetch(fbUrl('telegram_cloud_config'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextCfg)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.cloudBotCfgLoaded = true;
      state.savingCloudCfg = false;
      if (!silent) showToast(`☁️ Nuvem atualizada: ${nextCfg.sideMode} • Stop ≤ ${nextCfg.maxStopPct}% • Parcial ${nextCfg.partialTakePct}%`, 'ok');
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
    if (state.busyAction) return;
    try {
      const [resTg, resCfg, resStd] = await Promise.all([
        fetch(fbUrl('telegram_cloud_state'), { cache: 'no-store' }),
        fetch(fbUrl('telegram_cloud_config'), { cache: 'no-store' }).catch(() => null),
        fetch(fbUrl('standardized_latest'), { cache: 'no-store' }).catch(() => null)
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
     6. PREÇO AO VIVO VIA WEBSOCKET BINANCE USD-M + FALLBACK REST 12s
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
     7. EXPORTAÇÃO CSV BLINDADA (DESKTOP + SAFARI iOS + CÓPIA 1-TOQUE)
     ========================================================================= */
  function csvCell(v) {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildCsvPayload() {
    const hdr = [
      'Status', 'Data_Hora', 'Ativo', 'Lado', 'Setup', 'Alavancagem',
      'Entrada', 'Preco_Atual_Ou_Saida', 'Stop', 'Parcial_25_Feita',
      'ROE_Parcial_Bolso_Pct', 'Trava_0x0', 'Vacuo', 'MFE_Pct', 'MAE_Pct',
      'ML_Prob_Entrada', 'ML_Resultado', 'PnL_Liq_USD', 'ROE_Total_Pct', 'Motivo'
    ];

    const rows = [];

    Object.entries(state.watching).forEach(([sym, w]) => {
      const m = calcOpenMetrics(w, state.livePrices[sym]);
      rows.push([
        'ABERTA',
        w.openedSec ? new Date(w.openedSec * 1000).toISOString() : new Date().toISOString(),
        sym,
        w.side || 'LONG',
        w.setupTag || 'Engine v5',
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

    getMergedHistory().forEach((h) => {
      rows.push([
        'FECHADA',
        h.closedAt ? new Date(h.closedAt).toISOString() : '',
        h.symbol,
        h.side || 'LONG',
        h.setupTag || 'Engine v5',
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

    const csvText = [hdr.join(',')].concat(rows).join('\n');
    const filename = `encryptos_paper_telegram_${new Date().toISOString().slice(0, 10)}.csv`;
    return { csvText, count: rows.length, filename };
  }

  function copyTextSafe(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch (_) {}
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).catch(() => {});
      return true;
    }
    return false;
  }

  function triggerBlobDownload(csvText, filename) {
    try {
      if (state.lastCsvUrl) {
        try { URL.revokeObjectURL(state.lastCsvUrl); } catch (_) {}
      }
      const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      state.lastCsvUrl = url;

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 500);
      setTimeout(() => {
        if (state.lastCsvUrl === url) {
          try { URL.revokeObjectURL(url); } catch (_) {}
          state.lastCsvUrl = '';
        }
      }, 60000);
      return url;
    } catch (_) {
      return '';
    }
  }

  function exportCsv() {
    const { csvText, count, filename } = buildCsvPayload();
    if (count === 0) {
      showToast('⚠️ Não há trades abertos nem fechados para exportar ainda.', 'warn');
      return;
    }
    const blobUrl = triggerBlobDownload(csvText, filename);
    const dataUrl = `data:text/csv;charset=utf-8,${encodeURIComponent('\uFEFF' + csvText)}`;

    openModal({
      title: `⬇️ Exportar CSV (${count} operações)`,
      bodyHtml: `
        <div style="font-size:11.5px;color:#8a8a95;margin-bottom:8px">
          O download de <b>${esc(filename)}</b> foi disparado. Se o Safari do iPhone bloquear o download automático, use o link direto ou copie o texto abaixo em 1 toque:
        </div>
        <textarea id="eq-bttg-csv-ta" readonly rows="6" class="eq-bttg-input eq-bttg-mono" style="width:100%;font-size:11px;line-height:1.35;resize:vertical">${esc(csvText)}</textarea>
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
          <a href="${blobUrl || dataUrl}" download="${esc(filename)}" class="eq-bttg-btn eq-bttg-btn-primary" style="text-decoration:none;flex:1">⬇️ Baixar .CSV</a>
          <button type="button" id="eq-bttg-csv-copy" class="eq-bttg-btn" style="flex:1">📋 Copiar CSV</button>
        </div>
      `,
      actions: [{ label: 'Fechar', onClick: closeModal }]
    });

    document.getElementById('eq-bttg-csv-copy')?.addEventListener('click', () => {
      const ok = copyTextSafe(csvText);
      showToast(ok ? `📋 CSV copiado (${count} linhas)! Pode colar direto no chat.` : '⚠️ Selecione o texto acima e toque em Copiar.', ok ? 'ok' : 'warn');
    });
  }

  /* =========================================================================
     8. INJEÇÃO DA ABA & RENDERIZAÇÃO LIMPA (STEALTH CARBONO)
     ========================================================================= */
  function getMainHost() {
    return document.querySelector('main') || document.getElementById('app') || document.body;
  }

  function mountTabBarAndPanel() {
    injectStylesOnce();
    if (document.getElementById('eq-bttg-tabbar')) return;
    const host = getMainHost();

    const bar = document.createElement('div');
    bar.id = 'eq-bttg-tabbar';
    bar.className = 'eq-bttg-bar';
    bar.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <button type="button" id="eq-bttg-tab-bt" class="eq-bttg-btn eq-bttg-btn-white">🧪 Backtest em Lote</button>
        <button type="button" id="eq-bttg-tab-tg" class="eq-bttg-btn">
          <span>🤖📲 Paper Trade (Bot Telegram)</span>
          <span id="eq-bttg-count-badge" class="eq-bttg-mono" style="padding:1px 7px;border-radius:99px;background:#232329;color:#00ff88;font-size:11px">0</span>
        </button>
      </div>
      <div id="eq-bttg-sync-pill" class="eq-bttg-mono" style="font-size:11px;color:#8a8a95">☁️ Conectando nuvem...</div>
    `;

    const panel = document.createElement('section');
    panel.id = 'eq-bttg-panel';
    panel.className = 'eq-bttg-panel';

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
      if (btnBt) btnBt.className = 'eq-bttg-btn';
      if (btnTg) btnTg.className = 'eq-bttg-btn eq-bttg-btn-primary';
      renderPaperTab();
      pullTelegramCloudState(false);
    } else {
      panel.style.display = 'none';
      state.hiddenSiblings.forEach((item) => { item.el.style.display = item.prev || ''; });
      state.hiddenSiblings = [];
      if (btnBt) btnBt.className = 'eq-bttg-btn eq-bttg-btn-white';
      if (btnTg) btnTg.className = 'eq-bttg-btn';
    }
  }

  function renderMlBucketCard(title, toneColor, bucket, featureNames) {
    const b = bucket || { samples: 0, wins: 0, megaWins: 0, losses: 0, breakevens: 0, lossStreak: 0, totalRoePct: 0, weights: [] };
    const closed = (b.wins || 0) + (b.losses || 0);
    const wr = closed > 0 ? Math.round((b.wins / closed) * 100) : 0;
    const names = Array.isArray(featureNames) && featureNames.length ? featureNames : ['OI', 'LSR', 'Range', 'TPS', 'EXP_BTC', 'RSI', 'OOS', 'WinRate'];
    const pairs = (Array.isArray(b.weights) ? b.weights : []).map((w, i) => ({ name: names[i] || `F${i}`, val: Number(w) || 0 }));
    pairs.sort((a, c) => c.val - a.val);
    const topWeights = pairs.slice(0, 4);

    return `
      <div class="eq-bttg-subcard" style="display:grid;gap:7px">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <strong style="font-size:12px;color:${toneColor}">${title}</strong>
          <span class="eq-bttg-mono" style="font-size:11px;color:${wr >= 58 ? '#00ff88' : (wr >= 45 ? '#d4d4d8' : '#f97316')}">Win ${wr}% (${b.samples || 0} treinos)</span>
        </div>
        <div class="eq-bttg-mono" style="display:flex;flex-wrap:wrap;gap:8px;font-size:11px;color:#d4d4d8">
          <span>✅ <b style="color:#00ff88">${b.wins || 0}W</b> (${b.megaWins || 0} Mega)</span>
          <span>🛑 <b style="color:#ff1e42">${b.losses || 0}L</b></span>
          <span>🛡️ <b style="color:#9ca3af">${b.breakevens || 0} BE</b></span>
          <span>ROE: <b style="color:${(b.totalRoePct || 0) >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(b.totalRoePct || 0, 1, '%')}</b></span>
        </div>
        ${b.lossStreak >= 2 ? `<div style="font-size:10.5px;color:#f97316">⚠️ Sequência de ${b.lossStreak} stops: ML apertou o filtro automaticamente.</div>` : ''}
        ${topWeights.length ? `
          <div style="display:flex;flex-wrap:wrap;gap:5px;padding-top:5px;border-top:1px solid #141418">
            ${topWeights.map((p) => `<span class="eq-bttg-mono" style="padding:2px 6px;border-radius:6px;background:#141418;border:1px solid #232329;font-size:10px;color:#d4d4d8">${esc(p.name)}: <b style="color:${p.val >= 0.5 ? '#00ff88' : '#9ca3af'}">${p.val.toFixed(2)}</b></span>`).join('')}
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

    const btnModeCls = (m, activeBg, activeFg) => (
      c.sideMode === m
        ? `flex:1;min-width:100px;background:${activeBg};color:${activeFg};border-color:${activeBg};font-weight:800`
        : `flex:1;min-width:100px`
    );

    const cooldownList = Object.entries(state.cooldownBySym || {})
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 12);

    panel.innerHTML = `
      <div style="display:grid;gap:12px">
        <!-- 1. Cabeçalho + KPIs + Barra de Ações -->
        <div class="eq-bttg-card">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px">
            <div>
              <div style="font-size:15px;font-weight:800;color:#ffffff">🤖📲 Paper Trade Ao Vivo — Bot Telegram (Engine Real)</div>
              <div style="font-size:11.5px;color:#8a8a95">Parcial ${c.partialTakePct}% em +${c.partialTriggerRoePct}% ROE ➔ ${100 - c.partialTakePct}% livre no 0x0 • Custos 0,15% descontados</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" id="bttg-btn-sync" class="eq-bttg-btn eq-bttg-btn-primary">🔄 Sincronizar</button>
              <button type="button" id="bttg-btn-csv" class="eq-bttg-btn">⬇️ Baixar CSV (${openEntries.length + mergedHist.length})</button>
              <button type="button" id="bttg-btn-toggle-cfg" class="eq-bttg-btn">${state.showCloudControls ? '🎛️ Ocultar Config' : '🎛️ Config Nuvem'}</button>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px;margin-bottom:12px">
            <div class="eq-bttg-subcard" style="padding:10px">
              <div style="font-size:10px;color:#8a8a95">Banca Estimada</div>
              <strong class="eq-bttg-mono" style="font-size:15px;color:#ffffff">$${eqNow.toFixed(2)}</strong>
            </div>
            <div class="eq-bttg-subcard" style="padding:10px">
              <div style="font-size:10px;color:#8a8a95">PnL Flutuante (${openEntries.length} abertas)</div>
              <strong id="bttg-kpi-float" class="eq-bttg-mono" style="font-size:15px;color:${floatUsd >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(floatUsd, 2, ' USD')}</strong>
            </div>
            <div class="eq-bttg-subcard" style="padding:10px">
              <div style="font-size:10px;color:#8a8a95">Realizado (${mergedHist.length}t • Win ${wr}%)</div>
              <strong class="eq-bttg-mono" style="font-size:15px;color:${realizedUsd >= 0 ? '#22c55e' : '#ff1e42'}">${fmtSigned(realizedUsd, 2, ' USD')}</strong>
            </div>
            <div class="eq-bttg-subcard" style="padding:10px">
              <div style="font-size:10px;color:#8a8a95">Direção Ativa na Nuvem</div>
              <strong class="eq-bttg-mono" style="font-size:14px;color:${c.sideMode === 'LONG_ONLY' ? '#00ff88' : (c.sideMode === 'SHORT_ONLY' ? '#ff1e42' : '#ffffff')}">${c.sideMode === 'LONG_ONLY' ? '🟢 SÓ LONG' : (c.sideMode === 'SHORT_ONLY' ? '🔴 SÓ SHORT' : '⚡ LONG + SHORT')}</strong>
            </div>
          </div>

          <!-- Atalho 1-toque de Direção sempre visível -->
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
            <button type="button" data-cloud-mode="LONG_ONLY" class="eq-bttg-btn" style="${btnModeCls('LONG_ONLY', '#00ff88', '#050506')}">🟢 Só LONG</button>
            <button type="button" data-cloud-mode="SHORT_ONLY" class="eq-bttg-btn" style="${btnModeCls('SHORT_ONLY', '#ff1e42', '#ffffff')}">🔴 Só SHORT</button>
            <button type="button" data-cloud-mode="BOTH" class="eq-bttg-btn" style="${btnModeCls('BOTH', '#ffffff', '#050506')}">⚡ LONG + SHORT</button>
          </div>

          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-top:8px;border-top:1px solid #232329;font-size:11px;color:#8a8a95">
            <label style="display:inline-flex;align-items:center;gap:5px">Banca ($):
              <input id="bttg-inp-cap" type="number" value="${paperCfg.capital}" class="eq-bttg-input eq-bttg-mono" style="width:78px;padding:5px 7px" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px">Margem/Trade ($):
              <input id="bttg-inp-mrg" type="number" value="${paperCfg.marginUsd}" class="eq-bttg-input eq-bttg-mono" style="width:68px;padding:5px 7px" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px">Alavancagem (x):
              <input id="bttg-inp-lev" type="number" value="${paperCfg.leverage}" class="eq-bttg-input eq-bttg-mono" style="width:54px;padding:5px 7px;color:#00ff88" />
            </label>
            <button type="button" id="bttg-btn-savecfg" class="eq-bttg-btn" style="color:#00ff88">💾 Aplicar Mão</button>
          </div>
        </div>

        <!-- 2. Gaveta Avançada de Config na Nuvem (Recolhível para limpar a tela) -->
        ${state.showCloudControls ? `
          <div class="eq-bttg-card" style="display:grid;gap:10px">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
              <strong style="font-size:13px;color:#ffffff">🎛️ Parâmetros Avançados do Bot na Nuvem (Hot-Reload 20s)</strong>
              <span style="font-size:11px;color:#8a8a95">Salva direto em <code>telegram_cloud_config</code></span>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;font-size:10.5px;color:#8a8a95">
              <label>Stop Máx (%)
                <input id="bttg-c-stop" type="number" step="0.2" value="${c.maxStopPct}" class="eq-bttg-input eq-bttg-mono" style="width:100%;margin-top:3px" />
              </label>
              <label>Parcial (%)
                <input id="bttg-c-part" type="number" step="5" value="${c.partialTakePct}" class="eq-bttg-input eq-bttg-mono" style="width:100%;margin-top:3px;color:#00ff88" />
              </label>
              <label>Gatilho Parcial (ROE%)
                <input id="bttg-c-proe" type="number" step="2" value="${c.partialTriggerRoePct}" class="eq-bttg-input eq-bttg-mono" style="width:100%;margin-top:3px;color:#00ff88" />
              </label>
              <label>OI_Trend Mín.
                <input id="bttg-c-oi" type="number" step="0.5" value="${c.minOiTrend}" class="eq-bttg-input eq-bttg-mono" style="width:100%;margin-top:3px" />
              </label>
              <label>Máx. Abertas
                <input id="bttg-c-maxo" type="number" step="1" value="${c.maxOpenPositions}" class="eq-bttg-input eq-bttg-mono" style="width:100%;margin-top:3px" />
              </label>
              <label>ML Mín. (%)
                <input id="bttg-c-mlmin" type="number" step="2" value="${c.mlMinProb}" class="eq-bttg-input eq-bttg-mono" style="width:100%;margin-top:3px" />
              </label>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding-top:6px;border-top:1px solid #232329;font-size:11.5px;color:#d4d4d8">
              <div style="display:flex;flex-wrap:wrap;gap:12px">
                <label style="display:inline-flex;align-items:center;gap:5px"><input id="bttg-c-rev" type="checkbox" ${c.enableReversals ? 'checked' : ''} /> 🔄 Reversões (Spring/UTAD)</label>
                <label style="display:inline-flex;align-items:center;gap:5px"><input id="bttg-c-mlon" type="checkbox" ${c.mlEnabled ? 'checked' : ''} /> 🧠 Veto ML Online</label>
              </div>
              <button type="button" id="bttg-btn-savecloud" class="eq-bttg-btn eq-bttg-btn-primary">${state.savingCloudCfg ? '⏳ Salvando...' : '☁️ Salvar Config na Nuvem'}</button>
            </div>
          </div>
        ` : ''}

        <!-- 3. Entradas Ativas do Bot Telegram (Foco Principal + Fechar Trade Real) -->
        <div class="eq-bttg-card">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px">
            <div>
              <strong style="font-size:13.5px;color:#ffffff">📡 Entradas Ativas do Bot Telegram (${openEntries.length})</strong>
              <div style="font-size:11px;color:#8a8a95">Preço em tempo real via WebSocket USD-M • Sincronia Firebase 15s</div>
            </div>
            ${openEntries.length > 0 ? `<button type="button" id="bttg-btn-close-all" class="eq-bttg-btn eq-bttg-btn-danger">✖ Fechar Todas (${openEntries.length})</button>` : ''}
          </div>

          ${openEntries.length === 0 ? `
            <div class="eq-bttg-subcard" style="padding:20px;border-style:dashed;text-align:center;font-size:12px;color:#8a8a95">
              Nenhuma operação aberta agora no modo <b>${esc(c.sideMode)}</b>. Assim que a Engine disparar um sinal no Telegram, ele aparece aqui ao vivo.
            </div>
          ` : `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">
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
                  <div class="eq-bttg-subcard" style="border-color:${w.partialTaken || m.totalRoePct >= 15 ? 'rgba(0,255,136,.45)' : '#232329'};display:grid;gap:8px">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                        <strong style="font-size:14px;color:#ffffff">${esc(sym)}</strong>
                        <span style="padding:2px 6px;border-radius:6px;font-size:10px;font-weight:800;background:${isLong ? 'rgba(34,197,94,.16)' : 'rgba(255,30,66,.16)'};color:${isLong ? '#00ff88' : '#ff1e42'}">${esc(w.side || 'LONG')} ${m.lev}x</span>
                        ${w.mlProb ? `<span class="eq-bttg-mono" style="font-size:10px;color:#9ca3af">🧠${w.mlProb}%</span>` : ''}
                      </div>
                      ${statusBadge}
                    </div>

                    ${w.setupTag ? `<div style="font-size:10.5px;color:#8a8a95">${esc(w.setupTag)}</div>` : ''}

                    ${w.partialTaken ? `
                      <div class="eq-bttg-mono" style="padding:6px 8px;border-radius:8px;background:rgba(0,255,136,.08);border:1px solid rgba(0,255,136,.25);font-size:10.5px;color:#00ff88">
                        💰 Parcial 25%: <b>+${m.realizedRoePct.toFixed(1)}% ROE (+$${m.lockedUsd.toFixed(2)})</b> • ${Math.round(m.remWeight * 100)}% livre no 0x0
                      </div>
                    ` : ''}

                    <div class="eq-bttg-mono" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px">
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Entrada</span><strong>$${fmtPrice(w.entry)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Preço Ao Vivo</span><strong id="bttg-px-${esc(sym)}" style="color:#ffffff">$${fmtPrice(m.px)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Stop Atual</span><strong style="color:${w.beLocked ? '#00ff88' : '#ff1e42'}">$${fmtPrice(w.stop)}</strong></div>
                      <div><span style="color:#8a8a95;font-size:10px;display:block">Alvo Parcial 25%</span><strong style="color:#22c55e">$${fmtPrice(w.liq1)}</strong></div>
                    </div>

                    <div class="eq-bttg-mono" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #232329">
                      <div>
                        <strong id="bttg-pnl-${esc(sym)}" style="font-size:13.5px;color:${m.pnlUsd >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(m.pnlUsd, 2, ' USD')}</strong>
                        <div id="bttg-roe-${esc(sym)}" style="font-size:10.5px;color:${m.totalRoePct >= 0 ? '#22c55e' : '#ff1e42'}">${fmtSigned(m.totalRoePct, 1, '% ROE')} (${fmtSigned(m.totalNetPct, 2, '%')})</div>
                      </div>
                      <span style="font-size:10px;color:#8a8a95">há ${fmtAgo(w.openedSec)}</span>
                    </div>

                    <div style="display:flex;gap:6px">
                      <a href="./chart.html?symbol=${encodeURIComponent(sym)}&tf=15m" class="eq-bttg-btn" style="flex:1;text-decoration:none">📈 Gráfico</a>
                      <button type="button" data-bttg-close="${esc(sym)}" class="eq-bttg-btn eq-bttg-btn-danger" style="flex:1">✖ Fechar Trade</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <!-- 4. Placar do Machine Learning Online (Recolhível) -->
        <div class="eq-bttg-card" style="display:grid;gap:10px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
            <strong style="font-size:13px;color:#ffffff">🧠 Placar do Machine Learning Online (Erros &amp; Acertos)</strong>
            <button type="button" id="bttg-btn-toggle-ml" class="eq-bttg-btn" style="min-height:30px;padding:4px 10px;font-size:11px">${state.showMlPanel ? '▾ Ocultar' : '▸ Mostrar'}</button>
          </div>
          ${state.showMlPanel ? `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px">
              ${renderMlBucketCard('🟢 CÉREBRO LONG (Ignição & Spring)', '#00ff88', state.mlModel?.long, state.mlModel?.featureNames)}
              ${renderMlBucketCard('🔴 CÉREBRO SHORT (Flush & UTAD)', '#ff1e42', state.mlModel?.short, state.mlModel?.featureNames)}
            </div>
          ` : ''}
        </div>

        <!-- 5. Histórico Combinado (com Botão Limpar Histórico) & Cooldowns -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(285px,1fr));gap:12px">
          <div class="eq-bttg-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap">
              <strong style="font-size:13px;color:#ffffff">📒 Histórico Encerrado 24/7 (${mergedHist.length})</strong>
              ${mergedHist.length > 0 ? `<button type="button" id="bttg-btn-clear-hist" class="eq-bttg-btn eq-bttg-btn-warn" style="min-height:30px;padding:4px 10px;font-size:11px">🧹 Limpar Histórico</button>` : ''}
            </div>

            ${mergedHist.length === 0 ? `<div style="font-size:11.5px;color:#8a8a95">Nenhum trade encerrado ainda. Ao fechar um trade acima ou na nuvem, ele aparece aqui.</div>` : mergedHist.slice(0, 20).map((h) => `
              <div class="eq-bttg-subcard" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;margin-bottom:6px;font-size:11px">
                <div>
                  <strong style="color:#fff">${esc(h.symbol)}</strong>
                  <span style="color:${h.side === 'LONG' ? '#22c55e' : '#ff1e42'};font-weight:800"> ${esc(h.side)}</span>
                  ${h.partialTaken ? '<span style="color:#00ff88;font-size:9.5px"> • 💰25%</span>' : ''}
                  ${h.mlOutcome && h.mlOutcome !== 'N/A' ? `<span style="color:#9ca3af;font-size:9.5px"> • 🧠${esc(h.mlOutcome)}</span>` : ''}
                  <div style="font-size:10px;color:#8a8a95">${esc(h.reason)} • $${fmtPrice(h.entry)} ➔ $${fmtPrice(h.exit)}</div>
                </div>
                <div class="eq-bttg-mono" style="text-align:right">
                  <strong style="color:${Number(h.pnlUsd) >= 0 ? '#00ff88' : '#ff1e42'}">${fmtSigned(h.pnlUsd, 2, ' USD')}</strong>
                  <div style="font-size:10px;color:${Number(h.roePct) >= 0 ? '#22c55e' : '#ff1e42'}">${fmtSigned(h.roePct, 1, '% ROE')}</div>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="eq-bttg-card">
            <strong style="font-size:13px;color:#ffffff;display:block;margin-bottom:10px">⏱️ Ativos em Cooldown na Nuvem (${cooldownList.length})</strong>
            ${cooldownList.length === 0 ? `<div style="font-size:11.5px;color:#8a8a95">Nenhum ativo em cooldown no momento.</div>` : `
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                ${cooldownList.map(([sym, ts]) => `
                  <a href="./chart.html?symbol=${encodeURIComponent(sym)}&tf=15m" class="eq-bttg-subcard eq-bttg-mono" style="text-decoration:none;padding:6px 10px;color:#f4f4f5;font-size:11px">
                    <strong>${esc(sym)}</strong> <span style="color:#8a8a95">há ${fmtAgo(ts)}</span>
                  </a>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    // Bind Eventos Gerais
    document.getElementById('bttg-btn-sync')?.addEventListener('click', () => pullTelegramCloudState(true));
    document.getElementById('bttg-btn-csv')?.addEventListener('click', exportCsv);
    document.getElementById('bttg-btn-toggle-cfg')?.addEventListener('click', () => {
      state.showCloudControls = !state.showCloudControls;
      renderPaperTab();
    });
    document.getElementById('bttg-btn-toggle-ml')?.addEventListener('click', () => {
      state.showMlPanel = !state.showMlPanel;
      renderPaperTab();
    });

    document.getElementById('bttg-btn-savecfg')?.addEventListener('click', () => {
      paperCfg.capital = Math.max(50, Number(document.getElementById('bttg-inp-cap')?.value) || 1000);
      paperCfg.marginUsd = Math.max(5, Number(document.getElementById('bttg-inp-mrg')?.value) || 50);
      paperCfg.leverage = Math.max(1, Math.min(50, Number(document.getElementById('bttg-inp-lev')?.value) || 10));
      safeWrite(PAPER_CFG_KEY, paperCfg);
      showToast(`💾 Mão atualizada: $${paperCfg.marginUsd} em ${paperCfg.leverage}x.`, 'ok');
      renderPaperTab();
    });

    // Bind Botões 1-toque de Direção na Nuvem
    panel.querySelectorAll('[data-cloud-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-cloud-mode');
        saveCloudBotConfig({ sideMode: mode }, false);
      });
    });

    // Bind Salvar Config Avançada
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

    // Bind Fechar Trade (Individual e Geral) + Limpar Histórico
    document.getElementById('bttg-btn-close-all')?.addEventListener('click', promptCloseAll);
    document.getElementById('bttg-btn-clear-hist')?.addEventListener('click', promptClearHistory);
    panel.querySelectorAll('[data-bttg-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sym = btn.getAttribute('data-bttg-close');
        if (sym) promptCloseTrade(sym);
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
    VERSION: '2.2.0',
    switchTab,
    pullTelegramCloudState,
    saveCloudBotConfig,
    closeTradeOnCloud,
    closeAllTradesOnCloud,
    clearHistory,
    exportCsv,
    getState: () => state
  };
})(window);

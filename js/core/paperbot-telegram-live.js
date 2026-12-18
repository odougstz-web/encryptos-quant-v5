/**
 * ENCRYPTOS PAPER BOT LIVE & TELEGRAM ALERTS — js/core/paperbot-telegram-live.js (v1.0.0)
 * Zero-Build IIFE • Safari iOS Safe • Stealth Carbono • Custos Reais 0.15% • WebSocket + eAssets 15s
 */
(function (root) {
  'use strict';

  if (root.EncryptosPaperTelegram) return;

  const CFG_KEY = 'eq5_telegram_paperbot_cfg_v1';
  const STATE_KEY = 'eq5_paperbot_live_positions_v1';
  const PENDING_ORDER_KEY = 'eq5_pending_4d_order';

  const DEFAULT_CFG = {
    enabled: true,
    autoFromLoop: true,
    autoFromPending4d: true,
    mode: 'PRESET_10X', // 'PRESET_10X' | 'GUARDIAN_05'
    capital: 1000,
    marginUsd: 50,
    leverage: 10,
    riskPct: 0.5,
    maxLevCap: 10.0,
    beTriggerRoePct: 8.0,
    minOiTrend: 2.0,
    mlMinProb: 46,
    requireOosPositive: true,
    minBacktestTrades: 20,
    maxDailyDdPct: 1.5,
    maxOpenPositions: 6,
    maxOpenLong: 4,
    maxOpenShort: 3,
    allowUnlimitedPaperEntries: false,
    maxTradesShift: 3, // Default Paper guardrail; unlimited only via explicit Desk test mode.
    cooldownMin: 45,
    autoTightenVacuum: true,
    tgEnabled: false,
    botToken: '',
    chatId: '',
    notifyEntry: true,
    notifyBe: true,
    notifyVacuum: true,
    notifyClose: true
  };

  function safeRead(key, fb) {
    try { const r = root.localStorage.getItem(key); return r ? JSON.parse(r) : fb; } catch (_) { return fb; }
  }
  function safeWrite(key, val) {
    try { root.localStorage.setItem(key, JSON.stringify(val)); return true; } catch (_) { return false; }
  }

  const cfg = Object.assign({}, DEFAULT_CFG, safeRead(CFG_KEY, {}) || {});
  cfg.allowUnlimitedPaperEntries = cfg.allowUnlimitedPaperEntries === true;
  cfg.maxOpenPositions = cfg.allowUnlimitedPaperEntries ? 0 : Math.max(1, Math.min(50, Math.round(Number(cfg.maxOpenPositions) || 6)));
  cfg.maxTradesShift = cfg.allowUnlimitedPaperEntries ? 0 : Math.max(1, Math.min(100, Math.round(Number(cfg.maxTradesShift) || 3)));
  // The Desk is the master switch. Never allow automatic entries before a live state is confirmed.
  cfg.enabled = false;
  cfg.operationalConfirmed = false;
  cfg.operationalControlSource = 'awaiting-desk-confirmation';
  const runtime = Object.assign({
    equity: Number(cfg.capital) || 1000,
    initialEquity: Number(cfg.capital) || 1000,
    dayKey: new Date().toISOString().slice(0, 10),
    dayStartEquity: Number(cfg.capital) || 1000,
    tradesToday: 0,
    consecutiveLosses: 0,
    pauseUntilTs: 0,
    lastPendingTs: 0,
    cooldownMap: {},
    sentAlerts: {},
    openPositions: [],
    journal: []
  }, safeRead(STATE_KEY, {}) || {});

  runtime.decisionLog = Array.isArray(runtime.decisionLog) ? runtime.decisionLog : [];

  // Persist the final local execution outcome so an approved analysis cannot disappear silently.
  // This is observational only: it does not relax or bypass any guardrail.
  function recordExecutionDecision(rawOrder, verdict, reason, options, positionId) {
    const order = rawOrder && typeof rawOrder === 'object' ? rawOrder : {};
    const opts = options || {};
    const ts = Date.now();
    const strategyLabel = String(order.strategyName || order.strategy?.name || '');
    const strategyMatch = strategyLabel.match(/\b(E[1-3])\b/i);
    const decisionContract = order.decisionContract || order.signalAudit || order.audit || null;
    const contractAudit = decisionContract?.audit || {};
    const contractPlan = order.plan || decisionContract?.plan || {};
    const agents12 = Array.isArray(order.agents12) ? order.agents12 : (Array.isArray(decisionContract?.agents12) ? decisionContract.agents12 : []);
    const rootPillars = Array.isArray(order.rootPillars) ? order.rootPillars : (contractAudit.rootFivePillars || []);
    const trapPillars = Array.isArray(order.trapPillars) ? order.trapPillars : (contractAudit.trapPillars || []);
    const payload = {
      decisionId: 'PB_DEC_' + ts + '_' + runtime.decisionLog.length,
      signalId: String(order.signalId || order.id || '') || null,
      cycle: Number.isFinite(Number(order.cycleNumber)) ? Number(order.cycleNumber) : null,
      ts,
      symbol: String(order.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
      side: order.side,
      tf: String(order.tf || '15m'),
      strategyKey: String(order.strategyKey || order.strategy?.key || (strategyMatch ? strategyMatch[1].toUpperCase() : 'UNKNOWN')),
      strategyName: strategyLabel || null,
      strategyBucket: String(order.strategyBucket || decisionContract?.strategyBucket || ''),
      phase: String(order.phase || decisionContract?.phase || ''),
      score: Number.isFinite(Number(order.score)) ? Number(order.score) : (Number.isFinite(Number(decisionContract?.score)) ? Number(decisionContract.score) : null),
      scoreThreshold: Number.isFinite(Number(order.scoreThreshold)) ? Number(order.scoreThreshold) : (Number.isFinite(Number(decisionContract?.scoreThreshold)) ? Number(decisionContract.scoreThreshold) : null),
      mlProb: Number.isFinite(Number(order.mlProb)) ? Number(order.mlProb) : (Number.isFinite(Number(decisionContract?.mlProb)) ? Number(decisionContract.mlProb) : null),
      agents12: agents12.slice(0, 12),
      rootPillars: rootPillars.slice(0, 5),
      trapPillars: trapPillars.slice(0, 5),
      decisionContract,
      plan: Object.keys(contractPlan).length ? contractPlan : {
        entry: order.entry ?? null, stop: order.stop ?? null,
        liq1: order.liq1 ?? null, liq2: order.liq2 ?? null, target: order.target ?? null
      },
      reasons: Array.isArray(order.reasons) ? order.reasons.slice(0, 12) : [],
      sourcePipeline: String(order.sourcePipeline || (String(opts.source || '').includes('Auto-Loop') ? 'RADAR_AUTO_LOOP' : 'LOCAL_PAPERBOT')),
      stage: 'EXECUTION',
      verdict: String(verdict || 'SKIPPED'),
      reason: String(reason || 'motivo_nao_informado'),
      manual: Boolean(opts.manual),
      positionId: positionId || null
    };
    const api = root.EncryptosEngineControl;
    const item = api && typeof api.createDecisionEvent === 'function'
      ? api.createDecisionEvent(payload) : payload;
    runtime.decisionLog.unshift(item);
    if (runtime.decisionLog.length > 500) runtime.decisionLog.length = 500;
    saveAll();
    if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
      root.dispatchEvent(new root.CustomEvent('eq5:paperbot-decision', { detail: item }));
    }
    return item;
  }

  let ws = null;
  let wsKey = '';
  const livePrices = {};
  let latestCoins = {};

  function saveAll() {
    safeWrite(CFG_KEY, cfg);
    safeWrite(STATE_KEY, runtime);
    updateHeaderBadge();
  }

  function applyOperationalState(raw) {
    const operational = raw && raw.operational && typeof raw.operational === 'object' ? raw.operational : raw;
    const enabled = operational && typeof operational === 'object'
      ? (typeof operational.paused === 'boolean' ? !operational.paused
        : (typeof operational.enabled === 'boolean' ? operational.enabled
          : (typeof operational.botActive === 'boolean' ? operational.botActive : null)))
      : null;
    if (enabled === null) return false;
    cfg.enabled = enabled;
    cfg.operationalConfirmed = true;
    cfg.operationalControlSource = String(operational.source || 'desk-firebase');
    cfg.operationalControlUpdatedAt = Number(operational.updatedAt || Date.now());
    cfg.deskOperationalSyncAt = Date.now();
    return true;
  }

  function applyOperationalConfig(raw) {
    const api = root.EncryptosEngineControl;
    const hasConfigPayload = raw && typeof raw === 'object' &&
      (raw.risk || raw.engineControl || raw.strategy || raw.mtf || raw.leverage !== undefined);
    const control = api
      ? (hasConfigPayload ? api.normalize(raw.risk ? raw : api.fromLegacy(raw)) : api.getConfig())
      : (raw || {});
    const risk = control.risk || control;
    if (Number.isFinite(Number(risk.maxLeverage))) cfg.leverage = Number(risk.maxLeverage);
    else if (Number.isFinite(Number(risk.leverage))) cfg.leverage = Number(risk.leverage);
    if (risk.leverageMode) {
      cfg.leverageMode = String(risk.leverageMode).toUpperCase();
      cfg.mode = cfg.leverageMode === 'FIXED' ? 'PRESET_10X' : 'GUARDIAN_05';
    }
    if (Number.isFinite(Number(risk.riskPerTradePct))) cfg.riskPct = Number(risk.riskPerTradePct);
    if (Number.isFinite(Number(risk.maxLeverage))) cfg.maxLevCap = Number(risk.maxLeverage);
    if (risk.stopMode) cfg.stopMode = String(risk.stopMode).toUpperCase();
    if (Number.isFinite(Number(risk.fixedStopPct))) cfg.stopFixedPct = Number(risk.fixedStopPct);
    if (Number.isFinite(Number(risk.atrStopMult))) cfg.stopAtrMult = Number(risk.atrStopMult);
    if (Number.isFinite(Number(risk.beTriggerRoePct))) cfg.beTriggerRoePct = Number(risk.beTriggerRoePct);
    if (Number.isFinite(Number(risk.partialTakePct))) cfg.partialTakePct = Number(risk.partialTakePct);
    if (Number.isFinite(Number(risk.partialTriggerRoePct))) cfg.partialTriggerRoePct = Number(risk.partialTriggerRoePct);
    cfg.allowUnlimitedPaperEntries = risk.allowUnlimitedPaperEntries === true;
    cfg.maxOpenPositions = cfg.allowUnlimitedPaperEntries ? 0
      : Math.max(1, Math.min(50, Math.round(Number(risk.maxOpenPositions) > 0 ? Number(risk.maxOpenPositions) : 6)));
    cfg.maxOpenLong = cfg.allowUnlimitedPaperEntries ? 0
      : Math.max(1, Math.min(50, Math.round(Number(risk.maxOpenLong) > 0 ? Number(risk.maxOpenLong) : 4)));
    cfg.maxOpenShort = cfg.allowUnlimitedPaperEntries ? 0
      : Math.max(1, Math.min(50, Math.round(Number(risk.maxOpenShort) > 0 ? Number(risk.maxOpenShort) : 3)));
    if (Number.isFinite(Number(risk.maxStopPct))) cfg.maxStopPct = Number(risk.maxStopPct);
    if (Number.isFinite(Number(risk.minStopPct))) cfg.minStopPct = Number(risk.minStopPct);
    if (Number.isFinite(Number(risk.cooldownMin))) cfg.cooldownMin = Number(risk.cooldownMin);
    if (Number.isFinite(Number(risk.maxDailyDdPct))) cfg.maxDailyDdPct = Number(risk.maxDailyDdPct);
    const strategy = control.strategy || {};
    const mtf = control.mtf || {};
    if (Number.isFinite(Number(strategy.minOiTrend))) cfg.minOiTrend = Number(strategy.minOiTrend);
    if (Number.isFinite(Number(strategy.mlMinProb))) cfg.mlMinProb = Number(strategy.mlMinProb);
    if (Number.isFinite(Number(strategy.minBacktestTrades))) cfg.minBacktestTrades = Number(strategy.minBacktestTrades);
    if (Number.isFinite(Number(strategy.minScoreLong))) cfg.minScoreLong = Number(strategy.minScoreLong);
    if (Number.isFinite(Number(strategy.minScoreShort))) cfg.minScoreShort = Number(strategy.minScoreShort);
    if (Number.isFinite(Number(strategy.minTakerRatio))) cfg.minTakerRatio = Number(strategy.minTakerRatio);
    if (Number.isFinite(Number(strategy.maxDistEma29Pct))) cfg.maxDistEma29Pct = Number(strategy.maxDistEma29Pct);
    if (strategy.minPhase) cfg.minPhase = String(strategy.minPhase).toUpperCase();
    if (strategy.sideMode) cfg.sideMode = String(strategy.sideMode).toUpperCase();
    cfg.requireOosPositive = strategy.requireOosPositive !== false;
    cfg.mtfConfig = Object.assign({}, mtf);
    cfg.engineControlSnapshot = control;
    cfg.engineControlUpdatedAt = Number(control.updatedAt || Date.now());

    // Accept status from either the raw Firebase contract or the normalized event emitted by Desk.
    applyOperationalState(raw);
    saveAll();
    return { ok: true, enabled: cfg.enabled, operationalConfirmed: cfg.operationalConfirmed, config: control };
  }

  async function refreshOperationalConfig() {
    const api = root.EncryptosEngineControl;
    if (!api || typeof api.refreshRemote !== 'function') return { ok: false, reason: 'shared_config_unavailable' };
    const result = await api.refreshRemote();
    if (result && result.ok) {
      const remote = result.remote || result.config || {};
      const applied = applyOperationalConfig(remote);
      let syncAck = null;
      if (typeof api.publishSyncAck === 'function') {
        syncAck = await api.publishSyncAck('paperBot', remote, {
          consumer: 'js/core/paperbot-telegram-live.js',
          status: applied.operationalConfirmed
            ? (remote.configRevision ? 'APPLIED' : 'APPLIED_LEGACY')
            : 'CONFIG_APPLIED_OPERATIONAL_UNCONFIRMED',
          operationalConfirmed: applied.operationalConfirmed === true,
          operationalEnabled: typeof applied.enabled === 'boolean' ? applied.enabled : null
        });
      }
      if (!applied.operationalConfirmed) {
        return Object.assign({}, result, { ok: false, reason: 'operational_state_missing', syncAck });
      }
      return Object.assign({}, result, { syncAck });
    }
    return result;
  }

  function resetDayIfNeeded() {
    const today = new Date().toISOString().slice(0, 10);
    if (runtime.dayKey !== today) {
      runtime.dayKey = today;
      runtime.dayStartEquity = runtime.equity;
      runtime.tradesToday = 0;
      runtime.consecutiveLosses = 0;
    }
  }

  function getUnifiedAccountSnapshot() {
    try {
      return typeof root.getUnifiedPaperAccountSnapshot === 'function'
        ? root.getUnifiedPaperAccountSnapshot()
        : null;
    } catch (_) {
      return null;
    }
  }

  let fallbackPaperLedger = null;
  let fallbackPaperLedgerKey = '';

  function getPaperLedger() {
    const panelApi = root.EncryptosBacktestTelegramPaper;
    if (panelApi && typeof panelApi.getPaperLedger === 'function') {
      const shared = panelApi.getPaperLedger();
      if (shared) return shared;
    }
    const api = root.EncryptosPaperAccountLedger;
    if (!api || typeof api.createFirebaseLedger !== 'function') return null;
    const cloudCfg = root.EncryptosCloudSync && typeof root.EncryptosCloudSync.getConfig === 'function'
      ? root.EncryptosCloudSync.getConfig() : {};
    const storedCfg = safeRead('eq_cloud_sync_cfg_v1', {}) || {};
    const dbUrl = String(cloudCfg.dbUrl || storedCfg.dbUrl || 'https://encryptos-cloud-default-rtdb.firebaseio.com').trim();
    const authSecret = String(cloudCfg.authSecret || storedCfg.authSecret || '').trim();
    const key = dbUrl + '|' + authSecret;
    if (!fallbackPaperLedger || fallbackPaperLedgerKey !== key) {
      const fetchImpl = typeof root.fetch === 'function' ? root.fetch.bind(root) : null;
      if (!fetchImpl) return null;
      fallbackPaperLedger = api.createFirebaseLedger({
        dbUrl,
        authSecret,
        fetchImpl,
        reservationTtlMs: 90000,
        maxAttempts: 10
      });
      fallbackPaperLedgerKey = key;
    }
    return fallbackPaperLedger;
  }

  function createManualIdempotencyKey() {
    const random = root.crypto && typeof root.crypto.randomUUID === 'function'
      ? root.crypto.randomUUID()
      : (Date.now() + '_' + Math.random().toString(36).slice(2));
    return 'PAPER_RADAR:MANUAL:' + random;
  }

  function resetDailyCounters() {
    runtime.dayKey = new Date().toISOString().slice(0, 10);
    runtime.dayStartEquity = runtime.equity;
    runtime.tradesToday = 0;
    runtime.consecutiveLosses = 0;
    runtime.pauseUntilTs = 0;
    saveAll();
  }

  function fmtPrice(p) {
    const n = Number(p);
    if (!Number.isFinite(n) || n <= 0) return '--';
    if (n >= 1000) return n.toFixed(2);
    if (n >= 10) return n.toFixed(3);
    if (n >= 1) return n.toFixed(4);
    return n.toFixed(5);
  }

  function fmtSigned(n, d = 2, suf = '%') {
    const v = Number(n) || 0;
    return `${v >= 0 ? '+' : ''}${v.toFixed(d)}${suf}`;
  }

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function notifyToast(msg, tone) {
    if (typeof root.showToast === 'function' && root.showToast !== notifyToast) {
      try { root.showToast(msg, tone || 'info'); return; } catch (_) {}
    }
    let el = document.getElementById('eq-ptg-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eq-ptg-toast';
      el.style.cssText = 'position:fixed;bottom:calc(16px + env(safe-area-inset-bottom,0px));right:16px;z-index:99999;max-width:340px;padding:10px 14px;border-radius:12px;font:700 12px Inter,system-ui,sans-serif;border:1px solid #32323b;background:#0c0c0e;color:#f4f4f5;box-shadow:0 12px 30px rgba(0,0,0,.7);transition:opacity .2s';
      document.body.appendChild(el);
    }
    el.style.borderColor = tone === 'bad' ? '#ff1e42' : (tone === 'warn' ? '#f97316' : '#00ff88');
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el.__t);
    el.__t = setTimeout(() => { el.style.opacity = '0'; }, 3800);
  }

  /* 1. TELEGRAM BOT API (POST + FALLBACK GET + AUTO CHAT ID) */
  async function sendTelegram(htmlText, dedupeKey) {
    if (!cfg.tgEnabled || !cfg.botToken || !cfg.chatId) return { ok: false, reason: 'disabled' };
    if (dedupeKey && runtime.sentAlerts[dedupeKey] && (Date.now() - runtime.sentAlerts[dedupeKey] < 180000)) {
      return { ok: false, reason: 'deduped' };
    }

    const token = String(cfg.botToken).trim();
    const chatId = String(cfg.chatId).trim();
    const base = `https://api.telegram.org/bot${token}/sendMessage`;
    const markDelivered = (data) => {
      if (dedupeKey) runtime.sentAlerts[dedupeKey] = Date.now();
      safeWrite(STATE_KEY, runtime);
      return { ok: true, messageId: data?.result?.message_id || null };
    };

    try {
      const r1 = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: htmlText, parse_mode: 'HTML', disable_web_page_preview: true })
      });
      const d1 = await r1.json().catch(() => ({}));
      if (r1.ok && d1.ok === true) return markDelivered(d1);
    } catch (_) {}

    try {
      const q = `chat_id=${encodeURIComponent(chatId)}&parse_mode=HTML&disable_web_page_preview=true&text=${encodeURIComponent(htmlText)}`;
      const r2 = await fetch(`${base}?${q}`);
      const d2 = await r2.json().catch(() => ({}));
      if (r2.ok && d2.ok === true) return markDelivered(d2);
      return { ok: false, reason: d2?.description || 'telegram_rejected' };
    } catch (err) {
      return { ok: false, reason: err?.message || 'network' };
    }
  }

  async function discoverTelegramChatId(rawToken) {
    const token = String(rawToken || cfg.botToken || '').trim();
    if (!token) return { ok: false, msg: 'Cole primeiro o Bot Token do @BotFather.' };
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=10`);
      const data = await res.json();
      if (!data.ok || !Array.isArray(data.result) || !data.result.length) {
        return { ok: false, msg: 'Abra seu bot no Telegram, envie /start e toque novamente.' };
      }
      for (let i = data.result.length - 1; i >= 0; i--) {
        const u = data.result[i];
        const chat = u?.message?.chat || u?.channel_post?.chat || u?.my_chat_member?.chat;
        if (chat && chat.id) return { ok: true, chatId: String(chat.id), title: chat.username || chat.first_name || 'Chat' };
      }
      return { ok: false, msg: 'Envie /start para o bot no Telegram e tente de novo.' };
    } catch (err) {
      return { ok: false, msg: `Falha de rede: ${err?.message || 'erro'}` };
    }
  }

  /* 2. GUARDIÃO DETERMINÍSTICO & DIMENSIONAMENTO PÓS-CUSTOS (0.15%) */
  function checkGuardrails(sym, meta, isManual) {
    resetDayIfNeeded();
    if (!isManual && !cfg.operationalConfirmed) return { ok: false, reason: 'Estado operacional do Desk ainda não confirmado' };
    if (!cfg.enabled && !isManual) return { ok: false, reason: 'Paper Bot pausado pelo Desk' };
    if (!sym) return { ok: false, reason: 'Símbolo inválido' };

    // Cloud freshness is not a separate book dependency. The atomic canonical
    // Firebase ledger is the sole cross-executor admission gate below.
    if (runtime.openPositions.some((p) => p.symbol === sym)) return { ok: false, reason: `${sym} já aberta` };

    const sharedAccount = getUnifiedAccountSnapshot();
    const sharedOpenCount = Array.isArray(sharedAccount?.openPositions) ? sharedAccount.openPositions.length : runtime.openPositions.length;
    const maxOpen = cfg.allowUnlimitedPaperEntries === true ? 0
      : Math.max(1, Math.min(50, Math.round(Number(cfg.maxOpenPositions) || 6)));
    if (maxOpen > 0 && sharedOpenCount >= maxOpen) return { ok: false, reason: 'Limite de posições abertas (' + sharedOpenCount + '/' + maxOpen + ')'};
    const sharedPositions = Array.isArray(sharedAccount?.openPositions) ? sharedAccount.openPositions : runtime.openPositions;
    const cloudDuplicate = sharedPositions.find((position) =>
      position?.source === 'PAPER_CLOUD' && String(position.symbol || '').toUpperCase() === sym
    );
    if (cloudDuplicate) return { ok: false, reason: `${sym} já aberta no Telegram Cloud` };
    const requestedSide = String(meta.side || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
    const maxOpenSide = cfg.allowUnlimitedPaperEntries === true ? 0
      : Math.max(1, Math.min(50, Math.round(Number(requestedSide === 'SHORT' ? cfg.maxOpenShort : cfg.maxOpenLong) || (requestedSide === 'SHORT' ? 3 : 4))));
    const sharedSideCount = sharedPositions.filter((position) => {
      const positionSide = String(position?.side || 'LONG').toUpperCase();
      return (positionSide === 'SHORT' || positionSide === 'SELL' ? 'SHORT' : 'LONG') === requestedSide;
    }).length;
    if (maxOpenSide > 0 && sharedSideCount >= maxOpenSide) {
      return { ok: false, reason: 'Limite de posições ' + requestedSide + ' (' + sharedSideCount + '/' + maxOpenSide + ')'};
    }

    if (!isManual) {
      const sideMode = String(cfg.sideMode || 'BOTH').toUpperCase();
      if (sideMode === 'LONG_ONLY' && String(meta.side || '').toUpperCase() === 'SHORT') return { ok: false, reason: 'Desk permite somente LONG' };
      if (sideMode === 'SHORT_ONLY' && String(meta.side || '').toUpperCase() === 'LONG') return { ok: false, reason: 'Desk permite somente SHORT' };
      const score = Number(meta.score);
      const minScore = String(meta.side || '').toUpperCase() === 'SHORT' ? Number(cfg.minScoreShort) : Number(cfg.minScoreLong);
      if (!meta.isRootEntry && Number.isFinite(score) && Number.isFinite(minScore) && score < minScore) return { ok: false, reason: `Score ${score.toFixed(1)} abaixo do mínimo Desk ${minScore}` };
      const takerRatio = Number(meta.takerRatio);
      if (Number.isFinite(takerRatio) && Number.isFinite(Number(cfg.minTakerRatio)) && takerRatio < Number(cfg.minTakerRatio)) return { ok: false, reason: `Taker ${takerRatio.toFixed(2)} abaixo do mínimo Desk ${cfg.minTakerRatio}` };
      const distEma29Pct = Number(meta.distEma29Pct);
      const isStretched = String(meta.side || '').toUpperCase() === 'SHORT'
        ? distEma29Pct < -Number(cfg.maxDistEma29Pct)
        : distEma29Pct > Number(cfg.maxDistEma29Pct);
      if (!meta.isRootEntry && Number.isFinite(distEma29Pct) && Number.isFinite(Number(cfg.maxDistEma29Pct)) && isStretched) return { ok: false, reason: `Distância EMA29 ${distEma29Pct.toFixed(2)}% acima do limite Desk ${cfg.maxDistEma29Pct}%` };
      const phase = String(meta.phase || '').toUpperCase();
      const minPhase = String(cfg.minPhase || 'ANY').toUpperCase();
      if (/^F[1-6]$/.test(phase) && /^F[2-4]$/.test(minPhase) && Number(phase.slice(1)) < Number(minPhase.slice(1))) return { ok: false, reason: `Fase ${phase} abaixo da fase mínima Desk ${minPhase}` };
      const shared = getUnifiedAccountSnapshot();
      const canonicalPauseUntil = shared?.canonicalLedgerReady
        ? Number(shared.canonicalDaily?.pauseUntilTs) || 0
        : Number(runtime.pauseUntilTs) || 0;
      if (canonicalPauseUntil > Date.now()) {
        return { ok: false, reason: `Pausa disciplinar (${Math.ceil((canonicalPauseUntil - Date.now()) / 60000)}m)` };
      }
      const ddPct = shared && Number.isFinite(Number(shared.dailyPnlPct))
        ? Number(shared.dailyPnlPct)
        : ((runtime.equity - runtime.dayStartEquity) / Math.max(1, runtime.dayStartEquity)) * 100;
      const tradesToday = shared && Number.isFinite(Number(shared.tradesToday))
        ? Number(shared.tradesToday)
        : runtime.tradesToday;
      const maxTrades = cfg.allowUnlimitedPaperEntries === true ? 0 : Math.min(
        Math.max(1, Number(cfg.maxTradesShift) || 3),
        Math.max(1, Number(shared && shared.maxTradesPerDay) || Number(cfg.maxTradesShift) || 3)
      );
      if (ddPct <= -Math.abs(Number(cfg.maxDailyDdPct) || 1.5)) return { ok: false, reason: `Disjuntor diário da conta (${ddPct.toFixed(2)}%)` };
      if (maxTrades > 0 && tradesToday >= maxTrades) return { ok: false, reason: `Limite de trades da conta (${tradesToday}/${maxTrades})` };
      if (Date.now() - (runtime.cooldownMap[sym] || 0) < (Number(cfg.cooldownMin) || 45) * 60000) return { ok: false, reason: 'Cooldown ativo' };

      const oiVal = Number(meta?.oiTrend);
      const directionalOiVal = String(meta.side || '').toUpperCase() === 'SHORT' ? -oiVal : oiVal;
      if (Number(cfg.minOiTrend) > 0 && Number.isFinite(directionalOiVal) && directionalOiVal < Number(cfg.minOiTrend)) {
        return { ok: false, reason: `OI_Trend direcional ${directionalOiVal.toFixed(2)} abaixo de ${cfg.minOiTrend}` };
      }
      if (cfg.requireOosPositive && !meta.isRootEntry) {
        if (Number.isFinite(Number(meta?.trades)) && Number(meta.trades) < (Number(cfg.minBacktestTrades) || 20)) {
          return { ok: false, reason: `Amostra de backtest insuficiente (${meta.trades}/${cfg.minBacktestTrades})` };
        }
        if (Number.isFinite(Number(meta?.oosPct)) && Number(meta.oosPct) <= 0) {
          return { ok: false, reason: 'Veto OOS não-positivo' };
        }
      }
      if (!meta.isRootEntry && Number.isFinite(Number(meta?.mlProb)) && Number(meta.mlProb) < (Number.isFinite(Number(cfg.mlMinProb)) ? Number(cfg.mlMinProb) : 46)) return { ok: false, reason: `Veto ML Trap (${Number(meta.mlProb).toFixed(1)}%<${cfg.mlMinProb}%)` };
    }
    return { ok: true };
  }

  function computeSizing(entry, stop, customLev) {
    const shared = getUnifiedAccountSnapshot();
    const sharedEquity = Number(shared && shared.equity);
    const eq = shared && Number.isFinite(sharedEquity)
      ? sharedEquity : Number(runtime.equity ?? cfg.capital ?? 1000);
    const riskPct = Math.max(0.05, Math.min(3, Number(cfg.riskPct) || 0.5));
    const maxLev = Math.max(1, Math.min(50, Number(cfg.maxLevCap) || Number(cfg.leverage) || 3));
    const lev = Math.max(1, Math.min(maxLev, Number(customLev) || Number(cfg.leverage) || maxLev));
    return root.EncryptosPaperExecution.size(entry, stop, eq, riskPct, lev) || { qty: 0 };
  }

  async function openPaperPosition(rawOrder, opts) {
    const options = opts || {};
    const symbol = String(rawOrder?.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sideRaw = String(rawOrder?.side || 'LONG').toUpperCase();
    const side = (sideRaw === 'SHORT' || sideRaw === 'SELL') ? 'SHORT' : 'LONG';
    const entry = Number(rawOrder?.entry || rawOrder?.price || livePrices[symbol]);
    if (!symbol || !Number.isFinite(entry) || entry <= 0) {
      const result = { ok: false, reason: 'Entrada ausente' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }

    const snap = latestCoins[symbol] || {};
    const rawOiTrend = rawOrder?.oiTrend ?? rawOrder?.oi_trend ?? snap['oi_trend:5m'] ?? snap.oi_trend;
    const oiTrend = rawOiTrend === null || rawOiTrend === undefined || rawOiTrend === ''
      ? undefined
      : (Number.isFinite(Number(rawOiTrend)) ? Number(rawOiTrend) : undefined);
    const guard = checkGuardrails(symbol, {
      oiTrend: Number.isFinite(oiTrend) ? oiTrend : undefined,
      trades: rawOrder?.stats?.totalExec ?? rawOrder?.trades,
      oosPct: rawOrder?.stats?.oosNetPct ?? rawOrder?.oosPct,
      mlProb: rawOrder?.mlProb,
      score: rawOrder?.score ?? rawOrder?.scoreRaw,
      side,
      takerRatio: rawOrder?.takerRatio ?? rawOrder?.signalMetrics?.takerRatio ?? rawOrder?.signalAudit?.metrics?.takerRatio,
      distEma29Pct: rawOrder?.distEma29Pct ?? rawOrder?.signalMetrics?.distEma29Pct ?? rawOrder?.signalAudit?.metrics?.distEma29Pct,
      phase: rawOrder?.phase ?? rawOrder?.signalAudit?.phase ?? rawOrder?.signalAudit?.metrics?.phase,
      strategyKey: rawOrder?.strategyKey ?? rawOrder?.strategy?.key,
      strategyName: rawOrder?.strategyName ?? rawOrder?.strategy?.name,
      isRootEntry: Boolean(rawOrder?.isRootEntry ?? rawOrder?.route?.isRootEntry ?? rawOrder?.signalAudit?.route?.isRootEntry ?? /^E1(?:_|\b)/i.test(String(rawOrder?.strategyKey || rawOrder?.strategyName || rawOrder?.strategy?.name || '')))
    }, Boolean(options.manual));

    if (!guard.ok) {
      recordExecutionDecision(rawOrder, 'SKIPPED', guard.reason, options);
      if (options.manual) notifyToast(`🛑 ${guard.reason}`, 'warn');
      return guard;
    }

    const stopMode = String(cfg.stopMode || rawOrder?.stopMode || 'STRUCTURAL').toUpperCase();
    const candidateAdaptivePlan = rawOrder?.adaptiveRiskPlan && typeof rawOrder.adaptiveRiskPlan === 'object'
      ? rawOrder.adaptiveRiskPlan
      : null;
    const adaptivePlanRequired = Boolean(candidateAdaptivePlan && cfg.leverageMode !== 'FIXED');
    let adaptivePlanValid = false;
    if (adaptivePlanRequired) {
      const planEntry = Number(candidateAdaptivePlan.entry);
      const planStop = Number(candidateAdaptivePlan.stop);
      const planLev = Number(candidateAdaptivePlan.leverage);
      const planLiq1 = Number(candidateAdaptivePlan.liq1);
      const planLiq2 = Number(candidateAdaptivePlan.liq2);
      const planTarget = Number(candidateAdaptivePlan.target);
      adaptivePlanValid = Boolean(
        candidateAdaptivePlan.feasible === true &&
        String(candidateAdaptivePlan.symbol || '').toUpperCase() === symbol &&
        String(candidateAdaptivePlan.side || '').toUpperCase() === side &&
        Number.isFinite(planEntry) && Math.abs(planEntry - entry) <= Math.max(entry * 0.001, 1e-8) &&
        Number.isFinite(planStop) && planStop > 0 &&
        (side === 'LONG' ? planStop < entry : planStop > entry) &&
        Number.isFinite(planLev) && planLev >= 1 && planLev <= 50 &&
        Number.isFinite(planLiq1) && (side === 'LONG' ? planLiq1 > entry : planLiq1 < entry) &&
        Number.isFinite(planTarget) && (side === 'LONG' ? planTarget > entry : planTarget < entry) &&
        (!Number.isFinite(planLiq2) || (side === 'LONG' ? planLiq2 > entry : planLiq2 < entry))
      );
      if (!adaptivePlanValid) {
        const result = { ok: false, reason: 'Plano adaptativo de risco inválido/inviável; entrada bloqueada para não executar com alavancagem ou stop divergentes.' };
        recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
        if (options.manual) notifyToast(`🛑 ${result.reason}`, 'warn');
        return result;
      }
    }
    const adaptivePlanAppliedToStructure = Boolean(adaptivePlanValid && stopMode === 'STRUCTURAL');
    const requestedLev = adaptivePlanValid
      ? Number(candidateAdaptivePlan.leverage)
      : (Number(rawOrder?.leverage) || Number(cfg.leverage) || 10);
    const lev = cfg.leverageMode === 'FIXED'
      ? Math.max(1, Math.min(50, Number(cfg.leverage) || 10))
      : Math.max(1, Math.min(Number(cfg.leverage) || 10, requestedLev));
    const defDist = cfg.mode === 'PRESET_10X' ? (entry * (0.985 / lev)) : (entry * 0.015);
    let stop = adaptivePlanAppliedToStructure ? Number(candidateAdaptivePlan.stop) : Number(rawOrder?.stop);
    const atrPct = Number(rawOrder?.atrPct || rawOrder?.signalAudit?.metrics?.atrPct || rawOrder?.signalMetrics?.atrPct || 0);
    let stopDistPct = stopMode === 'FIXED_PCT'
      ? Number(cfg.stopFixedPct) || 3
      : (stopMode === 'ATR' && atrPct > 0 ? atrPct * (Number(cfg.stopAtrMult) || 1.5) : null);
    if (stopDistPct !== null) {
      const maxStopPct = Math.max(0.25, Number(cfg.maxStopPct) || Number(rawOrder?.maxStopPct) || 15);
      const minStopPct = Math.max(0.1, Math.min(maxStopPct, Number(cfg.minStopPct) || 0.25));
      stopDistPct = Math.max(minStopPct, Math.min(maxStopPct, stopDistPct));
      stop = side === 'LONG' ? entry * (1 - stopDistPct / 100) : entry * (1 + stopDistPct / 100);
    } else if (!Number.isFinite(stop) || stop <= 0 || (side === 'LONG' && stop >= entry) || (side === 'SHORT' && stop <= entry)) {
      stop = side === 'LONG' ? (entry - defDist) : (entry + defDist);
    }
    const actualStopPct = (Math.abs(entry - stop) / entry) * 100;
    const hardMaxStopPct = adaptivePlanAppliedToStructure
      ? Math.max(actualStopPct, Number(candidateAdaptivePlan.stopDistPct) || actualStopPct)
      : Math.max(0.25, Number(cfg.maxStopPct) || Number(rawOrder?.maxStopPct) || 15);
    if (actualStopPct > hardMaxStopPct + 1e-9) {
      const result = { ok: false, reason: 'Stop estrutural excede limite global (' + actualStopPct.toFixed(2) + '% > ' + hardMaxStopPct.toFixed(2) + '%)' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    const stopModeApplied = stopMode === 'ATR' && !(atrPct > 0) ? 'STRUCTURAL_FALLBACK_NO_ATR' : stopMode;

    const rDist = Math.abs(entry - stop);
    const planDir = side === 'LONG' ? 1 : -1;
    const stopWasOverridden = stopDistPct !== null;
    // The shared Cloud plan owns stop + leverage. Paper keeps its existing exit ladder
    // from the same signal payload, including its own BE/partial sizing and Surf manager.
    const liq1 = !stopWasOverridden && Number(rawOrder?.liq1) > 0
      ? Number(rawOrder.liq1)
      : entry + planDir * rDist * 1.4;
    const liq2 = !stopWasOverridden && Number(rawOrder?.liq2) > 0
      ? Number(rawOrder.liq2)
      : entry + planDir * rDist * 2.6;
    const target = !stopWasOverridden && Number(rawOrder?.target) > 0
      ? Number(rawOrder.target)
      : entry + planDir * rDist * 4.5;

    const sz = computeSizing(entry, stop, lev);
    const active = getUnifiedAccountSnapshot()?.openPositions || runtime.openPositions;
    const marginUsed = active.reduce((sum, row) => sum + (Number(row.margin ?? row.marginUsd) || 0), 0);
    if (sz.marginUsd + marginUsed > Number(getUnifiedAccountSnapshot()?.equity ?? runtime.equity)) {
      const result = { ok: false, reason: 'Margem simulada insuficiente' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    if (sz.qty <= 0) {
      const result = { ok: false, reason: 'Lote zero' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }

    const ledger = getPaperLedger();
    const configStatus = root.EncryptosBacktestTelegramPaper?.getPaperLedgerConfigStatus?.();
    if (configStatus?.mismatch) {
      const result = { ok: false, reason: 'DIVERGÊNCIA REAL: Radar e Cloud Worker usam Firebase/path diferentes. Entrada bloqueada.' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    if (!ledger) {
      const result = { ok: false, reason: 'Ledger Paper atômico indisponível; abertura bloqueada.' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    const accountBeforeReserve = getUnifiedAccountSnapshot() || {};
    const legacyPositions = Array.isArray(accountBeforeReserve.openPositions)
      ? accountBeforeReserve.openPositions
      : runtime.openPositions.map((position) => Object.assign({ source: 'PAPER_RADAR' }, position));
    let canonicalBeforeReserve;
    try {
      canonicalBeforeReserve = await ledger.read();
      if (!(Number(canonicalBeforeReserve.account?.equityUsd) > 0) ||
          !canonicalBeforeReserve.migrations?.browser_v1 ||
          !canonicalBeforeReserve.migrations?.cloud_v1) {
        throw new Error('Conta Paper canônica ainda não foi inicializada ou migrada pelo painel.');
      }
    } catch (ledgerError) {
      const result = { ok: false, reason: 'Ledger Paper ainda não está pronto: ' + (ledgerError?.message || ledgerError) };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    const idempotencyKey = String(options.idempotencyKey || rawOrder?.paperIdempotencyKey ||
      ((rawOrder?.signalId || rawOrder?.id)
        ? 'PAPER_RADAR:' + String(rawOrder.signalId || rawOrder.id)
        : createManualIdempotencyKey()));
    let reserveResult;
    try {
      reserveResult = await ledger.reserveOpen({
        idempotencyKey,
        symbol,
        side,
        source: 'PAPER_RADAR',
        owner: 'browser/paperbot-telegram-live.js',
        marginUsd: sz.marginUsd,
        notionalUsd: sz.notional,
        policy: {
          maxOpenPositions: cfg.allowUnlimitedPaperEntries ? 0 : cfg.maxOpenPositions,
          maxOpenLong: cfg.allowUnlimitedPaperEntries ? 0 : cfg.maxOpenLong,
          maxOpenShort: cfg.allowUnlimitedPaperEntries ? 0 : cfg.maxOpenShort,
          maxTradesPerDay: cfg.allowUnlimitedPaperEntries ? 0 : Number(cfg.maxTradesShift) || 3,
          maxDailyDdPct: Number(cfg.maxDailyDdPct) || 1.5,
          maxConsecutiveLosses: 2,
          pauseMinutes: 60,
          equityUsd: Number(accountBeforeReserve.equity) || Number(runtime.equity) || Number(cfg.capital)
        }
      });
    } catch (ledgerError) {
      const result = { ok: false, reason: 'Reserva Paper falhou: ' + (ledgerError?.message || ledgerError) };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    if (!reserveResult?.ok) {
      const result = { ok: false, reason: reserveResult?.reason || 'Reserva Paper recusada.' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      if (options.manual) notifyToast('🛑 ' + result.reason, 'warn');
      return result;
    }
    if (reserveResult.status === 'CLOSED') {
      const result = { ok: false, reason: 'Este sinal já foi encerrado no ledger; duplicata bloqueada.' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }
    if (reserveResult.status === 'OPEN' || reserveResult.status === 'CLOSING') {
      const recovered = reserveResult.position?.snapshot;
      if (recovered && !runtime.openPositions.some((position) => position.id === recovered.id)) {
        runtime.openPositions.unshift(recovered);
        saveAll();
        ensureLiveStreams();
        renderModalBodyIfOpen();
        root.dispatchEvent(new CustomEvent('eq5:paperbot-opened', { detail: recovered }));
        root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: recovered }));
      }
      return { ok: true, idempotent: true, position: recovered || null };
    }
    const reservation = reserveResult.reservation;
    if (!reservation?.reservationId || !reservation?.positionId) {
      const result = { ok: false, reason: 'Resposta de reserva Paper incompleta.' };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      return result;
    }

    const pos = {
      id: reservation.positionId,
      source: 'PAPER_RADAR',
      paperReservationId: reservation.reservationId,
      symbol,
      tf: String(rawOrder?.tf || '15m'),
      side,
      entry,
      stop,
      initialStop: stop,
      liq1,
      liq2,
      target,
      initialLiq1: liq1,
      initialLiq2: liq2,
      initialTarget: target,
      partialTakePct: root.EncryptosPaperExecution.partialPercent(cfg.partialTakePct),
      qtyInitial: sz.qty,
      qtyOpen: sz.qty,
      notionalInitial: sz.notional,
      marginUsd: sz.marginUsd,
      leverage: sz.leverage,
      stopMode: stopModeApplied,
      stopModeApplied,
      stopDistPct: Number(((Math.abs(entry - stop) / entry) * 100).toFixed(3)),
      engineControlUpdatedAt: Number(cfg.engineControlUpdatedAt || 0),
      engineControlSnapshot: root.EncryptosEngineControl ? root.EncryptosEngineControl.getConfig() : null,
      signalAudit: rawOrder?.signalAudit && typeof rawOrder.signalAudit === 'object' ? JSON.parse(JSON.stringify(rawOrder.signalAudit)) : null,
      decisionContract: (rawOrder?.decisionContract || rawOrder?.signalAudit || rawOrder?.audit) ? JSON.parse(JSON.stringify(rawOrder.decisionContract || rawOrder.signalAudit || rawOrder.audit)) : null,
      agents12: Array.isArray(rawOrder?.agents12) ? rawOrder.agents12.slice(0, 12) : (Array.isArray(rawOrder?.signalAudit?.agents12) ? rawOrder.signalAudit.agents12.slice(0, 12) : []),
      rootPillars: Array.isArray(rawOrder?.rootPillars) ? rawOrder.rootPillars.slice(0, 5) : (rawOrder?.signalAudit?.audit?.rootFivePillars || []),
      trapPillars: Array.isArray(rawOrder?.trapPillars) ? rawOrder.trapPillars.slice(0, 5) : (rawOrder?.signalAudit?.audit?.trapPillars || []),
      signalPlan: rawOrder?.plan || rawOrder?.signalAudit?.plan || null,
      adaptiveRiskPlan: adaptivePlanValid ? JSON.parse(JSON.stringify(candidateAdaptivePlan)) : null,
      adaptiveRiskPlanSource: adaptivePlanValid ? 'SHARED_ADAPTIVE_RISK' : null,
      adaptiveRiskPlanAppliedToStructure: adaptivePlanAppliedToStructure,
      adaptiveRiskTier: adaptivePlanValid ? String(candidateAdaptivePlan.tier || '') : '',
      adaptiveExpectedStopRoePct: adaptivePlanValid ? Number(candidateAdaptivePlan.expectedStopRoePct) : null,
      adaptiveApproxLiqPrice: adaptivePlanValid ? Number(candidateAdaptivePlan.approxLiqPrice) : null,
      signalReasons: Array.isArray(rawOrder?.reasons) ? rawOrder.reasons.slice(0, 12).map(String) : [],
      beTriggerRoePct: Number(cfg.beTriggerRoePct ?? rawOrder?.beTriggerPct ?? 5),
      beLocked: false,
      hitLiq1: false,
      hitLiq2: false,
      vacuumWarned: false,
      realizedUsd: 0,
      realizedGrossUsd: 0,
      feesUsd: 0,
      partials: [],
      lastPrice: entry,
      maxFavorablePct: 0,
      maxAdversePct: 0,
      strategyName: String(rawOrder?.strategyName || rawOrder?.strategy?.name || options.source || 'Sincronia 6 Pilares'),
      sourcePipeline: String(rawOrder?.sourcePipeline || (String(options.source || '').includes('Auto-Loop') ? 'RADAR_AUTO_LOOP' : 'LOCAL_PAPERBOT')),
      signalId: String(rawOrder?.signalId || rawOrder?.id || ''),
      signalCycle: Number.isFinite(Number(rawOrder?.cycleNumber)) ? Number(rawOrder.cycleNumber) : null,
      signalTs: Number.isFinite(Number(rawOrder?.signalTs ?? rawOrder?.ts)) ? Number(rawOrder.signalTs ?? rawOrder.ts) : null,
      signalScore: Number.isFinite(Number(rawOrder?.score)) ? Number(rawOrder.score) : null,
      signalScoreRaw: Number.isFinite(Number(rawOrder?.scoreRaw)) ? Number(rawOrder.scoreRaw) : null,
      signalScoreThreshold: Number.isFinite(Number(rawOrder?.scoreThreshold)) ? Number(rawOrder.scoreThreshold) : null,
      signalMlProb: Number.isFinite(Number(rawOrder?.mlProb)) ? Number(rawOrder.mlProb) : null,
      signalNeuralVerdict: String(rawOrder?.neuralVerdict || ''),
      signalStats: rawOrder?.stats && typeof rawOrder.stats === 'object' ? {
        totalExec: Number.isFinite(Number(rawOrder.stats.totalExec)) ? Number(rawOrder.stats.totalExec) : null,
        winRate: Number.isFinite(Number(rawOrder.stats.winRate)) ? Number(rawOrder.stats.winRate) : null,
        oosNetPct: Number.isFinite(Number(rawOrder.stats.oosNetPct)) ? Number(rawOrder.stats.oosNetPct) : null,
        netReturnPct: Number.isFinite(Number(rawOrder.stats.netReturnPct)) ? Number(rawOrder.stats.netReturnPct) : null
      } : null,
      signalMetrics: rawOrder?.signalMetrics && typeof rawOrder.signalMetrics === 'object' ? Object.assign({}, rawOrder.signalMetrics) : null,
      signalReasons: Array.isArray(rawOrder?.reasons) ? rawOrder.reasons.slice(0, 12).map((reason) => String(reason)) : [],
      oiTrend: Number.isFinite(oiTrend) ? oiTrend : null,
      openedAt: Date.now(),
      telegramEntryStatus: cfg.notifyEntry
        ? ((cfg.tgEnabled && cfg.botToken && cfg.chatId) ? 'pending' : 'disabled')
        : 'disabled',
      telegramEntrySentAt: 0
    };

    let ledgerCommit;
    try {
      ledgerCommit = await ledger.commitOpen(reservation.reservationId, pos);
    } catch (ledgerError) {
      ledgerCommit = { ok: false, reason: ledgerError?.message || String(ledgerError) };
    }
    if (!ledgerCommit?.ok) {
      await ledger.releaseReservation(reservation.reservationId, ledgerCommit?.reason || 'commit_open_falhou').catch(() => {});
      const result = { ok: false, reason: 'Confirmação canônica da posição falhou: ' + (ledgerCommit?.reason || 'erro desconhecido') };
      recordExecutionDecision(rawOrder, 'SKIPPED', result.reason, options);
      if (options.manual) notifyToast('🛑 ' + result.reason, 'warn');
      return result;
    }
    runtime.openPositions.unshift(pos);
    runtime.tradesToday += 1;
    runtime.cooldownMap[symbol] = Date.now();
    livePrices[symbol] = entry;
    saveAll();
    recordExecutionDecision(rawOrder, 'OPENED', 'posicao_aberta', options, pos.id);
    ensureLiveStreams();
    renderModalBodyIfOpen();

    notifyToast(`🚀 Paper Bot: ${side} ${symbol} (${pos.leverage}x)`, 'ok');
    root.dispatchEvent(new CustomEvent('eq5:paperbot-opened', { detail: pos }));
    root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: pos }));

    if (cfg.notifyEntry) {
      const oiTxt = pos.oiTrend !== null ? ` • OI_Trend: <b>${fmtSigned(pos.oiTrend, 2, '')}</b>` : '';
      const message = [
        `🟢 <b>NOVA ENTRADA PAPER BOT (${pos.side} ${pos.leverage}x)</b>`,
        `🪙 Ativo: <b>${pos.symbol}</b> (${pos.tf.toUpperCase()})`,
        `📐 Molde: <i>${esc(pos.strategyName)}</i>`,
        pos.signalId ? `🧾 Sinal ID: <code>${esc(pos.signalId)}</code> · Score: <b>${pos.signalScore === null ? '--' : pos.signalScore}</b>` : '',
        `🎯 Entrada: <code>${fmtPrice(pos.entry)}</code> | 🛑 Stop: <code>${fmtPrice(pos.stop)}</code>`,
        `🛡️ Liq 1 (0x0): <code>$${fmtPrice(pos.liq1)}</code> | 🧲 Liq 2: <code>$${fmtPrice(pos.liq2)}</code>`,
        `🌊 Surf Máx: <code>$${fmtPrice(pos.target)}</code>`,
        `💼 Margem: <b>$${pos.marginUsd.toFixed(2)}</b> (Nocional $${pos.notionalInitial.toFixed(2)})${oiTxt}`
      ].join('\n');
      sendTelegram(message, `OPEN_${pos.symbol}_${pos.side}`).then((result) => {
        const status = result.ok ? 'sent' : (result.reason === 'disabled' ? 'disabled' : (result.reason === 'deduped' ? 'deduped' : 'failed'));
        const livePos = runtime.openPositions.find((p) => p.id === pos.id);
        const closedRec = runtime.journal.find((j) => j.id === pos.id);
        if (livePos) {
          livePos.telegramEntryStatus = status;
          livePos.telegramEntrySentAt = result.ok ? Date.now() : 0;
          livePos.telegramEntryMessageId = result.messageId || null;
        }
        if (closedRec) {
          closedRec.telegramEntryStatus = status;
          closedRec.telegramEntrySentAt = result.ok ? Date.now() : 0;
          closedRec.telegramEntryMessageId = result.messageId || null;
        }
        saveAll();
        renderModalBodyIfOpen();
      });
    }
    return { ok: true, position: pos };
  }

  /* 3. GESTÃO TICK A TICK + VÁCUO DE LIQUIDEZ (15s eAssets) */
  function calcLegBreakdown(side, entry, exitPx, qty) {
    return root.EncryptosPaperExecution.leg(side, entry, exitPx, qty);
  }

  function calcLegNetUsd(side, entry, exitPx, qty) {
    return calcLegBreakdown(side, entry, exitPx, qty).netUsd;
  }

  async function evaluatePositionTick(pos, price) {
    if (!Number.isFinite(price) || price <= 0) return;
    const transition = root.EncryptosUnifiedPaperEngine?.transition
      ? root.EncryptosUnifiedPaperEngine.transition(pos, price, latestCoins[pos.symbol], cfg)
      : { ok: false, reason: 'Motor Paper unificado indisponível.' };
    if (!transition.ok) {
      console.warn('[PAPER-ENGINE-TICK]', transition.reason);
      return;
    }
    Object.assign(pos, transition.position);
    if (transition.realizedDeltaUsd) runtime.equity += transition.realizedDeltaUsd;

    for (const event of transition.events) {
      if (event.type === 'VÁCUO' ? cfg.notifyVacuum : cfg.notifyBe) {
        const label = event.fraction
          ? 'PARCIAL ' + event.type + ' (' + (event.fraction * 100).toFixed(2) + '%)'
          : event.type;
        sendTelegram(label + ' ' + pos.symbol + ' · Stop () {
    for (const pos of runtime.openPositions.slice()) {
      const price = Number(latestCoins[pos.symbol]?.price || livePrices[pos.symbol]);
      if (price > 0) await evaluatePositionTick(pos, price);
    }
  }

  async function closePaperPosition(posId, exitPxRaw, reason) {
    const idx = runtime.openPositions.findIndex((p) => p.id === posId);
    if (idx === -1) return null;
    const pos = runtime.openPositions[idx];
    if (pos.closeInProgress) return { ok: false, reason: 'fechamento_em_andamento' };
    pos.closeInProgress = true;
    const exitPx = Number(exitPxRaw) || Number(pos.lastPrice) || pos.entry;
    const remainingLeg = pos.qtyOpen > 0
      ? calcLegBreakdown(pos.side, pos.entry, exitPx, pos.qtyOpen)
      : { grossUsd: 0, feesUsd: 0, netUsd: 0 };
    const totalNet = Number((pos.realizedUsd + remainingLeg.netUsd).toFixed(2));
    const hasLegacyPartials = Array.isArray(pos.partials) && pos.partials.length > 0;
    const priorGross = Number.isFinite(Number(pos.realizedGrossUsd)) ? Number(pos.realizedGrossUsd) : (hasLegacyPartials ? null : 0);
    const priorFees = Number.isFinite(Number(pos.feesUsd)) ? Number(pos.feesUsd) : (hasLegacyPartials ? null : 0);
    const totalGross = priorGross === null ? null : Number((priorGross + remainingLeg.grossUsd).toFixed(2));
    const totalFees = priorFees === null ? null : Number((priorFees + remainingLeg.feesUsd).toFixed(2));
    const initialQty = Number(pos.qtyInitial) || Number(pos.qtyOpen) || 0;
    let rec = {
      id: pos.id,
      source: 'PAPER_RADAR',
      sourcePipeline: pos.sourcePipeline || 'LOCAL_PAPERBOT',
      signalId: pos.signalId || null,
      signalCycle: pos.signalCycle ?? null,
      signalTs: pos.signalTs ?? null,
      signalScore: pos.signalScore ?? null,
      signalScoreRaw: pos.signalScoreRaw ?? null,
      signalScoreThreshold: pos.signalScoreThreshold ?? null,
      signalMlProb: pos.signalMlProb ?? null,
      signalNeuralVerdict: pos.signalNeuralVerdict || '',
      signalStats: pos.signalStats || null,
      signalMetrics: pos.signalMetrics || null,
      signalAudit: pos.signalAudit || null,
      engineControlSnapshot: pos.engineControlSnapshot || null,
      stopModeApplied: pos.stopModeApplied || pos.stopMode || 'Não capturado',
      signalReasons: Array.isArray(pos.signalReasons) ? pos.signalReasons.slice(0, 12) : [],
      symbol: pos.symbol,
      tf: pos.tf,
      side: pos.side,
      leverage: pos.leverage,
      strategyName: pos.strategyName,
      entry: pos.entry,
      exit: exitPx,
      initialStop: Number(pos.initialStop) || pos.stop,
      finalStop: pos.stop,
      liq1: pos.initialLiq1 || pos.liq1,
      liq2: pos.initialLiq2 || pos.liq2,
      target: pos.initialTarget || pos.target,
      qtyInitial: initialQty,
      qtyClosed: initialQty,
      qtyRemaining: 0,
      notionalInitial: pos.notionalInitial,
      marginUsd: pos.marginUsd,
      grossUsd: totalGross,
      feesUsd: totalFees,
      realizedUsd: Number(pos.realizedUsd) || 0,
      netUsd: totalNet,
      netPct: Number(((totalNet / Math.max(1, pos.notionalInitial)) * 100).toFixed(2)),
      roePct: Number(((totalNet / Math.max(1, pos.marginUsd)) * 100).toFixed(2)),
      maxWavePct: Number((pos.maxFavorablePct || 0).toFixed(2)),
      maxAdversePct: Number((pos.maxAdversePct || 0).toFixed(2)),
      oiTrend: pos.oiTrend,
      partials: Array.isArray(pos.partials) ? pos.partials.slice() : [],
      partialCount: Math.max(Array.isArray(pos.partials) ? pos.partials.length : 0, Number(Boolean(pos.hitLiq1)) + Number(Boolean(pos.hitLiq2))),
      beLocked: Boolean(pos.beLocked),
      hitLiq1: Boolean(pos.hitLiq1),
      hitLiq2: Boolean(pos.hitLiq2),
      vacuumWarned: Boolean(pos.vacuumWarned),
      openedAt: Number(pos.openedAt) || null,
      openedSec: Number.isFinite(Number(pos.openedAt)) ? Math.floor(Number(pos.openedAt) / 1000) : null,
      telegramEntryStatus: pos.telegramEntryStatus || 'untracked',
      telegramEntrySentAt: Number(pos.telegramEntrySentAt) || 0,
      telegramEntryMessageId: pos.telegramEntryMessageId || null,
      reason: reason || 'MANUAL',
      closedAt: Date.now()
    };

    const ledger = getPaperLedger();
    if (!ledger) {
      pos.closeInProgress = false;
      pos.closeSyncPending = true;
      saveAll();
      notifyToast('⚠️ Fechamento aguardando conexão com o ledger Paper.', 'warn');
      return { ok: false, reason: 'ledger_paper_indisponivel' };
    }
    let canonicalClose;
    try {
      canonicalClose = await ledger.closePosition(pos.id, rec);
      if (!canonicalClose.ok) {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        saveAll();
        notifyToast('⚠️ Fechamento Paper pendente de reconciliação: ' + (canonicalClose.reason || 'ledger'), 'warn');
        return { ok: false, reason: canonicalClose.reason || 'ledger_close_pending' };
      }
      pos.closeSyncPending = false;
    } catch (ledgerError) {
      pos.closeInProgress = false;
      pos.closeSyncPending = true;
      saveAll();
      notifyToast('⚠️ Fechamento Paper não confirmado: ' + (ledgerError?.message || ledgerError), 'warn');
      return { ok: false, reason: ledgerError?.message || 'ledger_close_error' };
    }

    const currentIdx = runtime.openPositions.findIndex((position) => position.id === posId);
    if (currentIdx < 0) return { ok: true, idempotent: true, record: canonicalClose.position?.closeRecord || rec };

    const journaledRecord = (Array.isArray(runtime.journal) ? runtime.journal : [])
      .find((row) => String(row.id) === String(posId));
    const alreadyJournaled = Boolean(journaledRecord);
    const storedCloseRecord = canonicalClose.idempotent === true
      ? canonicalClose.position?.closeRecord
      : null;
    if (canonicalClose.idempotent === true) {
      if (storedCloseRecord) rec = storedCloseRecord;
      else if (journaledRecord) rec = journaledRecord;
      else {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        saveAll();
        return { ok: false, reason: 'Posição já CLOSED no ledger sem closeRecord recuperável.' };
      }
    }
    const totalRecordedNet = Number(rec.netUsd);
    // Partial legs have already been credited to local equity while the position
    // remained open. On a normal close add only the remaining leg; on an
    // idempotent recovery subtract the locally realized partials from total PnL.
    const netToApply = canonicalClose.idempotent === true
      ? totalRecordedNet - (Number(pos.realizedUsd) || 0)
      : remainingLeg.netUsd;
    if (!alreadyJournaled) {
      if (!Number.isFinite(netToApply) || !Number.isFinite(totalRecordedNet)) {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        saveAll();
        return { ok: false, reason: 'closeRecord sem netUsd confiável; fechamento aguardando reconciliação.' };
      }
      runtime.equity += netToApply;
      if (totalRecordedNet < -0.05) {
        runtime.consecutiveLosses += 1;
        if (runtime.consecutiveLosses >= 2) runtime.pauseUntilTs = Date.now() + 60 * 60000;
      } else if (totalRecordedNet > 0.05) {
        runtime.consecutiveLosses = 0;
      }
      runtime.journal.unshift(rec);
      if (runtime.journal.length > 400) runtime.journal.length = 400;
    }

    runtime.openPositions.splice(currentIdx, 1);
    saveAll();
    ensureLiveStreams();
    renderModalBodyIfOpen();
    root.dispatchEvent(new CustomEvent('eq5:paperbot-closed', { detail: rec }));
    root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: rec }));

    const ic = rec.netUsd >= 0 ? '✅' : '🔴';
    notifyToast(`${ic} ${rec.symbol}: ${fmtSigned(rec.netUsd, 2, ' USD')} (${fmtSigned(rec.roePct, 1, '% ROE')})`, rec.netUsd >= 0 ? 'ok' : 'bad');

    if (cfg.notifyClose) {
      sendTelegram([
        `${ic} <b>TRADE ENCERRADO — ${rec.symbol} (${rec.side} ${rec.leverage}x)</b>`,
        `🏁 Motivo: <b>${esc(rec.reason)}</b>`,
        `🎯 <code>$${fmtPrice(rec.entry)}</code> ➔ <code>$${fmtPrice(rec.exit)}</code>`,
        `💰 Líquido (pós-0,15%): <b>${fmtSigned(rec.netUsd, 2, ' USD')}</b> (<b>${fmtSigned(rec.roePct, 1, '% ROE')}</b>)`,
        `🏦 Banca Paper: <b>$${runtime.equity.toFixed(2)}</b>`
      ].join('\n'), `CL_${rec.id}`);
    }
    return { ok: true, idempotent: Boolean(canonicalClose.idempotent || alreadyJournaled), record: rec };
  }

  /* 4. WEBSOCKET BINANCE USD-M + FALLBACK REST 12s + LISTENERS */
  function ensureLiveStreams() {
    const syms = Array.from(new Set(runtime.openPositions.map((p) => p.symbol)));
    const nextKey = syms.slice().sort().join(',');
    if (!syms.length) {
      if (ws) { try { ws.close(); } catch (_) {} ws = null; wsKey = ''; }
      return;
    }
    if (ws && wsKey === nextKey && ws.readyState <= 1) return;
    if (ws) { try { ws.close(); } catch (_) {} ws = null; }
    wsKey = nextKey;

    try {
      const sock = new WebSocket(`wss://fstream.binance.com/stream?streams=${syms.map((s) => `${s.toLowerCase()}@miniTicker`).join('/')}`);
      ws = sock;
      sock.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data)?.data;
          const px = parseFloat(d?.c);
          if (!d?.s || !Number.isFinite(px) || px <= 0) return;
          livePrices[d.s] = px;
          runtime.openPositions.filter((p) => p.symbol === d.s).forEach((p) => {
            evaluatePositionTick(p, px).catch((err) => console.warn('[PAPER-TICK]', err));
          });
          root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: { symbol: d.s } }));
          updateLiveRowsDom();
        } catch (_) {}
      };
      sock.onclose = () => { if (runtime.openPositions.length) setTimeout(ensureLiveStreams, 3500); };
    } catch (_) {}
  }

  async function pollRestFallback() {
    if (!runtime.openPositions.length) return;
    for (const sym of Array.from(new Set(runtime.openPositions.map((p) => p.symbol)))) {
      try {
        const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${sym}`);
        const d = r.ok ? await r.json() : null;
        const px = parseFloat(d?.price);
        if (Number.isFinite(px) && px > 0) {
          livePrices[sym] = px;
          for (const position of runtime.openPositions.filter((p) => p.symbol === sym)) {
            await evaluatePositionTick(position, px);
          }
          root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: { symbol: sym } }));
        }
      } catch (_) {}
    }
    updateLiveRowsDom();
  }

  async function checkPendingOrderBridge() {
    if (!cfg.autoFromPending4d) return;
    const ord = safeRead(PENDING_ORDER_KEY, null);
    if (!ord?.symbol || !ord?.ts || Number(ord.ts) <= Number(runtime.lastPendingTs || 0)) return;
    if (Number(runtime.lastPendingAttemptTs) === Number(ord.ts) && Date.now() - Number(runtime.lastPendingAttemptAt || 0) < 30000) return;
    const ageMs = Date.now() - Number(ord.ts);
    if (!Number.isFinite(ageMs) || ageMs < -30000 || ageMs > 120000) {
      runtime.lastPendingTs = Number(ord.ts);
      saveAll();
      return;
    }
    runtime.lastPendingAttemptTs = Number(ord.ts);
    runtime.lastPendingAttemptAt = Date.now();
    const result = await openPaperPosition(ord, { manual: false, source: 'Ponte Ativa Chart/Backtest' });
    if (result && result.ok) {
      runtime.lastPendingTs = Number(ord.ts);
      saveAll();
      const banner = document.getElementById('pendingOrderBanner');
      if (banner) banner.classList.add('hidden');
    } else {
      if (String(result?.reason || '').includes('já aberta')) runtime.lastPendingTs = Number(ord.ts);
      saveAll();
      notifyToast('🛡️ Ponte Ativa não abriu ' + ord.symbol + ': ' + (result?.reason || 'abertura recusada'), 'warn');
      root.dispatchEvent(new CustomEvent('eq5:paperbot-bridge-veto', { detail: { order: ord, reason: result?.reason || 'abertura_recusada' } }));
    }
  }

  function exportJournalCsv() {
    const hdr = [
      'ID', 'Origem', 'Data_Abertura', 'Data_Fechamento', 'Ativo', 'TF', 'Lado', 'Alavancagem',
      'Estrategia', 'Entrada', 'Stop_Inicial', 'Stop_Final', 'Liq1', 'Liq2', 'Surf',
      'Qtd_Inicial', 'Qtd_Fecha', 'Notional', 'Margem', 'Gross_USD', 'Fees_USD', 'Net_USD',
      'Retorno_Pct', 'ROE_Pct', 'MFE_Pct', 'MAE_Pct', 'Parciais', 'Motivo', 'Telegram',
      'Realized_USD', 'Partials_JSON', 'Net_Reconciliation_Delta_USD'
    ];
    const escCsv = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const reconciliationDelta = (trade) => {
      const raw = [trade.grossUsd, trade.feesUsd, trade.netUsd];
      if (raw.some((value) => value === null || value === undefined || value === '')) return '';
      const values = raw.map(Number);
      if (!values.every(Number.isFinite)) return '';
      return Number((values[2] - (values[0] - values[1])).toFixed(6));
    };
    const lines = runtime.journal.map((j) => [
      j.id, 'Paper Bot Radar', j.openedAt, j.closedAt, j.symbol, j.tf, j.side, j.leverage,
      j.strategyName, j.entry, j.initialStop, j.finalStop, j.liq1, j.liq2, j.target,
      j.qtyInitial, j.qtyClosed, j.notionalInitial, j.marginUsd, j.grossUsd, j.feesUsd, j.netUsd,
      j.netPct, j.roePct, j.maxWavePct, j.maxAdversePct, j.partialCount, j.reason, j.telegramEntryStatus,
      j.realizedUsd, Array.isArray(j.partials) ? JSON.stringify(j.partials) : '', reconciliationDelta(j)
    ].map(escCsv).join(','));
    const blob = new Blob(['\uFEFF' + [hdr.map(escCsv).join(',')].concat(lines).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `encryptos_paperbot_diario_${runtime.dayKey}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  /* 5. HUD STEALTH CARBONO (BOTÃO NO TOPO + BOTTOM-SHEET MOBILE iOS) */
  function updateHeaderBadge() {
    const btn = document.getElementById('eq-ptg-header-btn');
    if (!btn) return;
    const n = runtime.openPositions.length;
    const dot = cfg.enabled ? ((cfg.tgEnabled && cfg.botToken && cfg.chatId) ? '#00ff88' : '#22c55e') : '#9ca3af';
    btn.innerHTML = `<span style="width:7px;height:7px;border-radius:99px;background:${dot};display:inline-block"></span><span>🤖📲 Paper+TG</span><strong style="color:${n > 0 ? '#00ff88' : '#d4d4d8'}">${n}</strong>`;
  }

  function openPositionDossier(pos) {
    if (!pos) return;
    const audit = pos.signalAudit && typeof pos.signalAudit === 'object' ? pos.signalAudit : {};
    const metrics = audit.metrics || pos.signalMetrics || {};
    const plan = audit.plan || {};
    const macro = audit.macroContext || audit.macro || {};
    const layers = macro.layers || pos.engineControlSnapshot?.mtf || {};
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100020;background:rgba(0,0,0,.88);display:flex;align-items:flex-end;justify-content:center;padding:8px';
    const val = (v) => v === null || v === undefined || v === '' ? 'Não capturado' : (typeof v === 'number' ? String(Number(v.toFixed(4))) : String(v));
    const cell = (label, value) => '<div style="padding:8px;background:#111116;border:1px solid #292932;border-radius:9px;min-width:0"><div style="font-size:9px;color:#92929d;margin-bottom:3px">' + esc(label) + '</div><strong style="font-size:11px;color:#f4f4f5;overflow-wrap:anywhere">' + esc(val(value)) + '</strong></div>';
    const reasons = Array.isArray(pos.signalReasons) ? pos.signalReasons : (Array.isArray(audit.reasons) ? audit.reasons : []);
    overlay.innerHTML = '<section style="width:100%;max-width:560px;max-height:88dvh;overflow:auto;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:14px;color:#f4f4f5;font-family:Inter,system-ui,sans-serif">' +
      '<header style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><div><strong style="font-size:15px">' + esc(pos.symbol) + ' · Dossiê</strong><div style="font-size:10px;color:#92929d">' + esc(pos.strategyName || 'Estratégia') + ' · ' + esc(pos.tf || '--') + ' · ' + esc(pos.side || '--') + '</div></div><button type="button" data-dossier-close style="padding:7px 10px;background:#22222a;border:1px solid #393943;border-radius:8px;color:#fff">Fechar</button></header>' +
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px">' +
      cell('Entrada',pos.entry) + cell('Saída / preço atual',pos.exit ?? pos.lastPrice) + cell('Stop aplicado',pos.finalStop ?? pos.stop) + cell('Tipo de stop',pos.stopModeApplied || pos.stopMode) +
      cell('Alavancagem',pos.leverage) + cell('Score',pos.signalScore) + cell('ML',pos.signalMlProb) + cell('ATR %',metrics.atrPct) +
      cell('EMA29 distância %',metrics.distEma29Pct) + cell('Risco %',pos.engineControlSnapshot?.risk?.riskPerTradePct) +
      cell('TF macro primário',macro.primary?.timeframe || layers.macroPrimaryTf) + cell('Viés macro primário',macro.primary?.bias) +
      cell('TF macro secundário',macro.secondary?.timeframe || layers.macroSecondaryTf) + cell('Viés macro secundário',macro.secondary?.bias) +
      cell('Confirmação',macro.confirmation?.timeframe || layers.confirmationTf) + cell('Entrada TF',pos.tf || layers.entryTf) +
      cell('Stop plano',plan.stop) + cell('Alvo plano',plan.target) + '</div>' +
      '<div style="margin-top:10px;padding:10px;background:#111116;border:1px solid #292932;border-radius:9px"><strong style="font-size:11px">Motivos / auditoria</strong><div style="font-size:10px;color:#c5c5ce;margin-top:6px;line-height:1.5">' +
      (reasons.length ? reasons.map(x => esc(x)).join('<br>') : 'Não capturado') + '</div></div>' +
      '<div style="font-size:9px;color:#777;margin-top:8px">Configuração aplicada: ' + esc(pos.engineControlUpdatedAt ? new Date(pos.engineControlUpdatedAt).toLocaleString() : 'Não capturado') + '</div></section>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay || ev.target.closest('[data-dossier-close]')) overlay.remove(); });
  }

  function renderJournalDossierRows() {
    return '<div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;margin-top:10px"><strong style="font-size:12px;color:#fff">📚 Histórico recente (' + runtime.journal.length + ')</strong>' +
      (runtime.journal.slice(0, 6).map((j) => '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid #232329;font-size:10px"><div><strong>' + esc(j.symbol) + '</strong> <span style="color:' + (Number(j.netUsd) >= 0 ? '#00ff88' : '#ff4769') + '">' + esc(j.side) + ' · ' + fmtSigned(j.roePct, 1, '% ROE') + '</span><div style="color:#8a8a95">' + esc(j.strategyName || 'Estratégia') + ' · ' + esc(j.tf || '--') + '</div></div><button type="button" data-ptg-journal="' + esc(j.id) + '" style="padding:5px 8px;background:#141418;border:1px solid #32323b;border-radius:7px;color:#00ff88">Detalhes</button></div>').join('') || '<div style="font-size:10px;color:#8a8a95;margin-top:7px">Nenhuma operação encerrada.</div>') + '</div>';
  }
  function updateLiveRowsDom() {
    const eqEl = document.getElementById('eq-ptg-equity-val');
    if (eqEl) eqEl.textContent = `$${runtime.equity.toFixed(2)}`;
    runtime.openPositions.forEach((pos) => {
      const el = document.getElementById(`eq-ptg-pnl-${pos.id}`);
      if (!el) return;
      const px = livePrices[pos.symbol] || pos.lastPrice || pos.entry;
      const net = calcLegNetUsd(pos.side, pos.entry, px, pos.qtyOpen) + pos.realizedUsd;
      const roe = (net / Math.max(1, pos.marginUsd)) * 100;
      el.textContent = `${fmtSigned(net, 2, ' USD')} (${fmtSigned(roe, 1, '%')})`;
      el.style.color = net >= 0 ? '#00ff88' : '#ff1e42';
    });
  }

  function mountHeaderButton() {
    if (document.getElementById('eq-ptg-header-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'eq-ptg-header-btn';
    btn.type = 'button';
    btn.addEventListener('click', openModal);
    const bar = document.querySelector('header .flex.items-center.gap-1\\.5, header .flex.items-center.gap-2, header nav');
    if (bar) {
      btn.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font:700 11px Inter,system-ui,sans-serif;cursor:pointer;font-variant-numeric:tabular-nums';
      bar.appendChild(btn);
    } else {
      btn.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:12px;z-index:9990;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:11px;background:#0c0c0e;border:1px solid #32323b;color:#f4f4f5;font:700 11px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.6);font-variant-numeric:tabular-nums';
      document.body.appendChild(btn);
    }
    updateHeaderBadge();
  }

  function openModal() {
    let m = document.getElementById('eq-ptg-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-ptg-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:99980;background:rgba(5,5,6,.82);backdrop-filter:blur(6px);display:flex;align-items:flex-end;justify-content:center';
      m.addEventListener('click', (e) => { if (e.target === m) m.style.display = 'none'; });
      document.body.appendChild(m);
    }
    m.style.display = 'flex';
    renderModalBodyIfOpen();
  }

  function renderModalBodyIfOpen() {
    const m = document.getElementById('eq-ptg-modal');
    if (!m || m.style.display === 'none') return;
    const wins = runtime.journal.filter((j) => j.netUsd > 0).length;
    const wr = runtime.journal.length ? Math.round((wins / runtime.journal.length) * 100) : 0;

    m.innerHTML = `
      <div style="width:100%;max-width:560px;max-height:88dvh;overflow-y:auto;background:#0c0c0e;border:1px solid #232329;border-radius:20px 20px 0 0;padding:16px 16px calc(20px + env(safe-area-inset-bottom,0px));color:#f4f4f5;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
          <div>
            <div style="font-size:14px;font-weight:800;color:#fff">🤖📲 Paper Bot Live &amp; Alertas Telegram</div>
            <div style="font-size:11px;color:#8a8a95">Custos 0,15% • WebSocket USD-M • Vácuo 15s • Guardião</div>
          </div>
          <button type="button" id="eq-ptg-x" style="padding:6px 10px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-weight:800">✕</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;text-align:center">
          <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:8px">
            <div style="font-size:10px;color:#8a8a95">Banca Paper</div>
            <strong id="eq-ptg-equity-val" style="font-size:13px;color:#00ff88;font-family:'JetBrains Mono',monospace">$${runtime.equity.toFixed(2)}</strong>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:8px">
            <div style="font-size:10px;color:#8a8a95">Abertas / Turno</div>
            <strong style="font-size:13px;color:#fff;font-family:'JetBrains Mono',monospace">${runtime.openPositions.length} / ${runtime.tradesToday}t</strong>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:8px">
            <div style="font-size:10px;color:#8a8a95">Win Rate (${runtime.journal.length}t)</div>
            <strong style="font-size:13px;color:${wr >= 58 ? '#00ff88' : '#d4d4d8'};font-family:'JetBrains Mono',monospace">${wr}%</strong>
          </div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;margin-bottom:8px">
            <strong style="font-size:12px;color:#fff">📲 1. Telegram (@BotFather)</strong>
            <label style="font-size:11px;color:#00ff88;font-weight:700;display:flex;align-items:center;gap:5px">
              <input type="checkbox" id="eq-ptg-tg-on" ${cfg.tgEnabled ? 'checked' : ''} /> Alertas ON
            </label>
          </div>
          <div style="display:grid;gap:8px">
            <input id="eq-ptg-token" type="password" placeholder="Bot Token (123456:ABC...)" value="${esc(cfg.botToken)}" style="width:100%;padding:9px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace;box-sizing:border-box" />
            <div style="display:flex;gap:6px">
              <input id="eq-ptg-chatid" type="text" placeholder="Chat ID" value="${esc(cfg.chatId)}" style="flex:1;padding:9px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace;box-sizing:border-box" />
              <button type="button" id="eq-ptg-find" style="padding:0 12px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#00ff88;font-weight:800;font-size:11px;white-space:nowrap">🔍 Puxar ID</button>
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" id="eq-ptg-save" style="flex:1;padding:9px;border-radius:10px;background:#00ff88;color:#050506;font-weight:800;font-size:12px">💾 Salvar Tudo</button>
              <button type="button" id="eq-ptg-test" style="padding:9px 12px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-weight:700;font-size:11px">📨 Testar TG</button>
            </div>
          </div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;margin-bottom:8px">
            <strong style="font-size:12px;color:#fff">⚙️ 2. Preset Operacional (controlado pelo Desk)</strong>
            <label style="font-size:11px;color:#22c55e;font-weight:700;display:flex;align-items:center;gap:5px">
              <input type="checkbox" id="eq-ptg-on" ${cfg.enabled ? 'checked' : ''} disabled /> Bot Ativo (Desk)
            </label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <div>
              <span style="font-size:10px;color:#8a8a95;display:block;margin-bottom:3px">Modo de Risco</span>
              <select id="eq-ptg-mode" disabled style="width:100%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;font-weight:700">
                <option value="PRESET_10X" ${cfg.mode === 'PRESET_10X' ? 'selected' : ''}>10x • Margem Fixa</option>
                <option value="GUARDIAN_05" ${cfg.mode === 'GUARDIAN_05' ? 'selected' : ''}>Guardião 0,5%</option>
              </select>
            </div>
            <div>
              <span style="font-size:10px;color:#8a8a95;display:block;margin-bottom:3px">Margem $ / 0x0 ROE%</span>
              <div style="display:flex;gap:5px">
                <input id="eq-ptg-mrg" type="number" value="${cfg.marginUsd}" style="width:50%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px" />
                <input id="eq-ptg-be" type="number" value="${cfg.beTriggerRoePct}" disabled style="width:50%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#00ff88;font-size:16px" />
              </div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center">
            <div>
              <span style="font-size:10px;color:#8a8a95;display:block;margin-bottom:3px">Piso OI_Trend (Loop)</span>
              <input id="eq-ptg-oi" type="number" step="0.5" value="${cfg.minOiTrend}" disabled style="width:100%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;box-sizing:border-box" />
            </div>
            <label style="font-size:11px;color:#d4d4d8;display:flex;align-items:center;gap:6px;padding-top:14px">
              <input type="checkbox" id="eq-ptg-oos" ${cfg.requireOosPositive ? 'checked' : ''} disabled /> Exigir Backtest/OOS+ (Desk)
            </label>
          </div>
          <div style="font-size:10px;color:#8a8a95;margin-top:8px">Estado, alavancagem, BE, OI, OOS e timeframe são definidos no Desk. Este painel apenas espelha esses parâmetros; configure aqui somente as notificações Telegram e a margem visual local.</div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong style="font-size:12px;color:#fff">📡 3. Posições Ao Vivo (${runtime.openPositions.length})</strong>
            <div style="display:flex;gap:6px">
              <button type="button" id="eq-ptg-sim" style="padding:5px 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-size:10.5px;font-weight:700">⚡ Simular BTC</button>
              <button type="button" id="eq-ptg-csv" style="padding:5px 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#00ff88;font-size:10.5px;font-weight:700">⬇️ Diário CSV</button>
            </div>
          </div>
          ${runtime.openPositions.length === 0 ? `<div style="font-size:11px;color:#8a8a95;padding:6px 0">Aguardando sinais A+ do Radar Loop ou cliques em "🚀 Copiar &amp; Paper Bot".</div>` : runtime.openPositions.map((p) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #232329;margin-bottom:6px;font-size:11px">
              <div>
                <strong style="color:#fff">${esc(p.symbol)}</strong>
                <span style="color:${p.side === 'LONG' ? '#00ff88' : '#ff1e42'};font-weight:800"> ${p.side} ${p.leverage}x</span>
                ${p.beLocked ? '<span style="color:#00ff88;font-size:10px"> • 🛡️0x0</span>' : ''}
                <div style="color:#8a8a95;font-size:10px">Ent $${fmtPrice(p.entry)} • Stop $${fmtPrice(p.stop)}</div>
              </div>
              <div style="text-align:right">
                <strong id="eq-ptg-pnl-${p.id}" style="display:block;font-family:'JetBrains Mono',monospace">$0.00</strong>
                <button type="button" data-ptg-detail="${p.id}" style="margin-top:3px;padding:2px 7px;border-radius:6px;background:#232329;color:#00ff88;font-weight:800;font-size:10px">Detalhes</button>
                <button type="button" data-ptg-cl="${p.id}" style="margin-top:3px;padding:2px 7px;border-radius:6px;background:#232329;color:#ff1e42;font-weight:800;font-size:10px">Fechar</button>
              </div>
            </div>
          `).join('')}
        </div>
        ${renderJournalDossierRows()}
      </div>
    `;

    updateLiveRowsDom();
    document.getElementById('eq-ptg-x')?.addEventListener('click', () => { m.style.display = 'none'; });

    const pullForm = () => {
      cfg.tgEnabled = Boolean(document.getElementById('eq-ptg-tg-on')?.checked);
      cfg.botToken = String(document.getElementById('eq-ptg-token')?.value || '').trim();
      cfg.chatId = String(document.getElementById('eq-ptg-chatid')?.value || '').trim();
      // Operational switch and strategy thresholds are owned by Desk; only local paper-account/notification fields are saved here.
      cfg.marginUsd = Math.max(5, Number(document.getElementById('eq-ptg-mrg')?.value) || 50);
      saveAll();
    };

    document.getElementById('eq-ptg-save')?.addEventListener('click', () => { pullForm(); notifyToast('💾 Paper Bot + Telegram salvos!', 'ok'); });

    document.getElementById('eq-ptg-find')?.addEventListener('click', async () => {
      notifyToast('🔍 Consultando Telegram...', 'info');
      const r = await discoverTelegramChatId(document.getElementById('eq-ptg-token')?.value);
      if (r.ok) {
        const inp = document.getElementById('eq-ptg-chatid');
        if (inp) inp.value = r.chatId;
        pullForm();
        notifyToast(`✅ Chat ID ${r.chatId} (${r.title}) preenchido!`, 'ok');
      } else {
        notifyToast(`⚠️ ${r.msg}`, 'warn');
      }
    });

    document.getElementById('eq-ptg-test')?.addEventListener('click', async () => {
      pullForm();
      cfg.tgEnabled = true;
      saveAll();
      const r = await sendTelegram([
        `⚡ <b>ENCRYPTOS QUANT v5 — CONECTADO</b>`,
        `🤖 Modo: <b>${cfg.mode === 'PRESET_10X' ? '10x • 0x0 +' + cfg.beTriggerRoePct + '% ROE' : 'Guardião 0,5%'}</b>`,
        `🛡️ Filtro OI_Trend ≥ <b>${cfg.minOiTrend}</b> | Banca: <b>$${runtime.equity.toFixed(2)}</b>`
      ].join('\n'));
      notifyToast(r.ok ? '📨 Alerta recebido no seu Telegram!' : '❌ Confira Bot Token e Chat ID.', r.ok ? 'ok' : 'bad');
      renderModalBodyIfOpen();
    });

    document.getElementById('eq-ptg-sim')?.addEventListener('click', async () => {
      pullForm();
      let px = livePrices.BTCUSDT || 0;
      if (!px) {
        try { const d = await (await fetch('https://fapi.binance.com/fapi/v1/ticker/price?symbol=BTCUSDT')).json(); px = parseFloat(d.price) || 95000; } catch (_) { px = 95000; }
      }
      await openPaperPosition({ symbol: 'BTCUSDT', tf: '15m', side: 'LONG', entry: px, leverage: cfg.leverage, strategyName: 'Simulação Ao Vivo WS' }, { manual: true });
    });

    document.getElementById('eq-ptg-csv')?.addEventListener('click', exportJournalCsv);

    m.querySelectorAll('[data-ptg-detail]').forEach((b) => {
      b.addEventListener('click', () => {
        const pos = runtime.openPositions.find((x) => x.id === b.getAttribute('data-ptg-detail'));
        if (pos) openPositionDossier(pos);
      });
    });

    m.querySelectorAll('[data-ptg-journal]').forEach((b) => {
      b.addEventListener('click', () => {
        const rec = runtime.journal.find((x) => x.id === b.getAttribute('data-ptg-journal'));
        if (rec) openPositionDossier(rec);
      });
    });

    m.querySelectorAll('[data-ptg-cl]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = b.getAttribute('data-ptg-cl');
        const pos = runtime.openPositions.find((x) => x.id === id);
        await closePaperPosition(id, pos ? (livePrices[pos.symbol] || pos.lastPrice || pos.entry) : 0, '🖐️ FECHAMENTO MANUAL');
      });
    });
  }

  async function restoreCanonicalPositions() {
    const ledger = getPaperLedger();
    if (!ledger || typeof ledger.read !== 'function') return { ok: false, reason: 'ledger_indisponivel', restored: 0, closedRecovered: 0 };
    const ledgerState = await ledger.read();
    const positions = ledgerState && ledgerState.positions && typeof ledgerState.positions === 'object'
      ? ledgerState.positions : {};
    if (!Array.isArray(runtime.journal)) runtime.journal = [];
    let restored = 0;
    let closedRecovered = 0;

    for (const canonical of Object.values(positions)) {
      if (String(canonical?.source || '').toUpperCase() !== 'PAPER_RADAR') continue;
      const id = String(canonical.id || '');
      if (!id) continue;
      const status = String(canonical.status || '').toUpperCase();
      const localIdx = runtime.openPositions.findIndex((position) => String(position.id) === id);
      if (status === 'CLOSED') {
        if (localIdx < 0 && canonical.closeRecord && !runtime.journal.some((row) => String(row.id) === id)) {
          runtime.journal.unshift(canonical.closeRecord);
          closedRecovered++;
        }
        if (localIdx >= 0) {
          const localPosition = runtime.openPositions[localIdx];
          runtime.openPositions.splice(localIdx, 1);
          const closedRecord = canonical.closeRecord;
          if (closedRecord && !runtime.journal.some((row) => String(row.id) === id)) {
            const totalNetUsd = Number(closedRecord.netUsd);
            const alreadyRealizedLocally = Number(localPosition?.realizedUsd) || 0;
            const remainingNetUsd = totalNetUsd - alreadyRealizedLocally;
            if (Number.isFinite(remainingNetUsd) && Number.isFinite(totalNetUsd) &&
                !(Number(ledgerState.account?.equityUsd) > 0)) {
              runtime.equity += remainingNetUsd;
              if (totalNetUsd < -0.05) {
                runtime.consecutiveLosses += 1;
                if (runtime.consecutiveLosses >= 2) runtime.pauseUntilTs = Date.now() + 60 * 60000;
              } else if (totalNetUsd > 0.05) {
                runtime.consecutiveLosses = 0;
              }
            }
            runtime.journal.unshift(closedRecord);
          }
          closedRecovered++;
        }
        continue;
      }
      if (!['OPEN', 'CLOSING'].includes(status) || localIdx >= 0) continue;
      if (!canonical.snapshot || typeof canonical.snapshot !== 'object') {
        console.warn('[PAPER-LEDGER-ORPHAN]', id, 'sem snapshot; posição mantida no ledger e não será duplicada.');
        continue;
      }
      const recovered = Object.assign({}, canonical.snapshot, {
        id,
        source: 'PAPER_RADAR',
        paperReservationId: canonical.reservationId || canonical.snapshot.paperReservationId || null,
        ledgerRecoveredAt: Date.now()
      });
      runtime.openPositions.unshift(recovered);
      restored++;
    }

    if (Number(ledgerState.account?.equityUsd) > 0) {
      runtime.equity = Number(ledgerState.account.equityUsd);
    }
    if (ledgerState.migrations?.browser_v1) {
      const canonicalActiveIds = new Set(Object.values(positions).filter(function (position) {
        return String(position?.source || '').toUpperCase() === 'PAPER_RADAR' &&
          ['OPEN', 'CLOSING'].includes(String(position.status || '').toUpperCase());
      }).map(function (position) { return String(position.id || ''); }));
      for (let i = runtime.openPositions.length - 1; i >= 0; i--) {
        const local = runtime.openPositions[i];
        if (String(local.source || 'PAPER_RADAR').toUpperCase() !== 'PAPER_RADAR') continue;
        if (!canonicalActiveIds.has(String(local.id || ''))) {
          runtime.openPositions.splice(i, 1);
          closedRecovered++;
        }
      }
      for (const canonical of Object.values(positions)) {
        if (String(canonical?.source || '').toUpperCase() !== 'PAPER_RADAR' ||
            !['OPEN', 'CLOSING'].includes(String(canonical.status || '').toUpperCase()) ||
            !canonical.snapshot) continue;
        const local = runtime.openPositions.find(function (position) { return String(position.id) === String(canonical.id); });
        if (local) Object.assign(local, canonical.snapshot, {
          id: canonical.id, source: 'PAPER_RADAR',
          lastPrice: local.lastPrice || canonical.snapshot.lastPrice
        });
      }
    }

    if (restored || closedRecovered) {
      saveAll();
      ensureLiveStreams();
      renderModalBodyIfOpen();
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-reconciled', {
          detail: { restored, closedRecovered, at: Date.now() }
        }));
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-account-updated', {
          detail: { restored, closedRecovered }
        }));
      }
    }
    return { ok: true, restored, closedRecovered, revision: ledgerState.revision || 0 };
  }

  function boot() {
    mountHeaderButton();
    root.addEventListener('eq5:engine-control-changed', (ev) => {
      const detail = ev?.detail || {};
      if (detail.config) applyOperationalConfig({ engineControl: detail.config, operational: detail.operational || null });
    });
    root.addEventListener('storage', (ev) => {
      if (ev && ev.key === 'eq5_engine_control_config_v1' && ev.newValue) {
        try {
          const shared = JSON.parse(ev.newValue);
          applyOperationalConfig({ engineControl: shared });
        } catch (_) {}
      } else if (ev && ev.key === 'eq5_engine_operational_state_v1' && ev.newValue) {
        try {
          const operational = JSON.parse(ev.newValue);
          if (applyOperationalState(operational)) saveAll();
        } catch (_) {}
      }
    });
    refreshOperationalConfig();
    restoreCanonicalPositions().catch((err) => console.warn('[PAPER-LEDGER-RESTORE]', err));
    setInterval(refreshOperationalConfig, 30000);
    root.addEventListener('eq94:eassets-data', (ev) => {
      const coins = ev?.detail?.coins || ev?.detail?.data || {};
      if (coins && typeof coins === 'object') {
        latestCoins = coins;
        auditLiveVacuumFromEassets().catch((err) => console.warn('[PAPER-EASSETS-TICK]', err));
      }
    });
    root.addEventListener('eq2:auto-signal', async (ev) => {
      if (!cfg.autoFromLoop) return;
      const d = ev?.detail || {};
      const sig = d.signal || d.hit || d;
      const plan = sig.livePlan || sig.tacticalPlan || sig.plan || sig;
      await openPaperPosition({
        id: sig.id || sig.signalId,
        signalId: sig.signalId || sig.id,
        sourcePipeline: sig.sourcePipeline || 'RADAR_AUTO_LOOP',
        cycleNumber: sig.cycleNumber,
        signalTs: sig.signalTs || sig.ts,
        score: sig.score,
        scoreRaw: sig.scoreRaw,
        scoreThreshold: sig.scoreThreshold,
        neuralVerdict: sig.neuralVerdict,
        mlProb: sig.mlProb,
        stats: sig.stats,
        signalMetrics: sig.signalMetrics,
        reasons: sig.reasons,
        signalAudit: sig.signalAudit || sig.audit || null,
        decisionContract: sig.decisionContract || sig.signalAudit || sig.audit || null,
        agents12: Array.isArray(sig.agents12) ? sig.agents12.slice(0, 12) : (sig.signalAudit?.agents12 || sig.audit?.agents12 || []),
        rootPillars: sig.rootPillars || sig.signalAudit?.audit?.rootFivePillars || sig.audit?.rootFivePillars || [],
        trapPillars: sig.trapPillars || sig.signalAudit?.audit?.trapPillars || sig.audit?.trapPillars || [],
        plan: sig.plan || sig.signalAudit?.plan || sig.audit?.plan || null,
        symbol: sig.symbol,
        tf: sig.tf || '15m',
        phase: sig.phase || sig.setupPhase || sig.signalAudit?.phase || sig.audit?.phase,
        strategyKey: sig.strategyKey || sig.strategy?.key,
        strategyName: sig.strategyName || sig.strategy?.name,
        isRootEntry: Boolean(sig.isRootEntry ?? sig.route?.isRootEntry ?? sig.signalAudit?.route?.isRootEntry ?? /^E1(?:_|\b)/i.test(String(sig.strategyKey || sig.strategyName || sig.strategy?.name || ''))),
        takerRatio: sig.takerRatio ?? sig.signalMetrics?.takerRatio,
        distEma29Pct: sig.distEma29Pct ?? sig.signalMetrics?.distEma29Pct,
        side: plan.side || sig.side || 'LONG',
        entry: plan.entry || sig.entry || sig.price,
        stop: plan.stop || sig.stop,
        liq1: plan.liq1 || sig.liq1,
        liq2: plan.liq2 || sig.liq2,
        target: plan.target || sig.target,
        leverage: sig.leverage || cfg.leverage,
        oiTrend: sig.oiTrend ?? sig.oi_trend ?? sig.signalMetrics?.oiTrend,
        trades: sig.stats?.totalExec ?? sig.trades,
        oosPct: sig.stats?.oosNetPct ?? sig.oosPct,
        strategyName: sig.strategyName || sig.strategy?.name || 'Radar Auto-Loop A+'
      }, { manual: false, source: 'Radar Auto-Loop A+' });
    });
    root.addEventListener('storage', (ev) => { if (ev.key === PENDING_ORDER_KEY) checkPendingOrderBridge().catch((err) => console.warn('[PAPER-BRIDGE]', err)); });

    // Processa ordem recente que já estava na Ponte quando a tela foi carregada.
    // Ordens antigas são mantidas para revisão, mas nunca executadas automaticamente.
    setInterval(() => checkPendingOrderBridge().catch((err) => console.warn('[PAPER-BRIDGE]', err)), 1600);
    setInterval(pollRestFallback, 12000);
    ensureLiveStreams();
    if (runtime.openPositions.length) pollRestFallback();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.EncryptosPaperTelegram = {
    VERSION: '1.0.0',
    openModal,
    openPaperPosition,
    closePaperPosition,
    sendTelegram,
    discoverTelegramChatId,
    exportJournalCsv,
    getConfig: () => Object.assign({}, cfg),
    applyOperationalConfig,
    refreshOperationalConfig,
    openPositionDossier,
    getState: () => runtime,
    resetDailyCounters,
    restoreCanonicalPositions
  };
})(window);
 + fmtPrice(pos.stop), event.type + '_' + pos.id);
      }
    }
    if (transition.close) {
      await closePaperPosition(pos.id, price, transition.close);
    } else if (transition.changed || pos.ledgerSyncPending) {
      const ledger = getPaperLedger();
      if (ledger) {
        try {
          const sync = await ledger.updatePosition(pos.id, pos);
          pos.ledgerSyncPending = !sync.ok;
        } catch (ledgerError) {
          pos.ledgerSyncPending = true;
          console.warn('[PAPER-LEDGER-SYNC]', ledgerError);
        }
      }
      saveAll();
    }
  }

  async function auditLiveVacuumFromEassets() {
    for (const pos of runtime.openPositions.slice()) {
      const price = Number(latestCoins[pos.symbol]?.price || livePrices[pos.symbol]);
      if (price > 0) await evaluatePositionTick(pos, price);
    }
  }

  async function closePaperPosition(posId, exitPxRaw, reason) {
    const idx = runtime.openPositions.findIndex((p) => p.id === posId);
    if (idx === -1) return null;
    const pos = runtime.openPositions[idx];
    if (pos.closeInProgress) return { ok: false, reason: 'fechamento_em_andamento' };
    pos.closeInProgress = true;
    const exitPx = Number(exitPxRaw) || Number(pos.lastPrice) || pos.entry;
    const remainingLeg = pos.qtyOpen > 0
      ? calcLegBreakdown(pos.side, pos.entry, exitPx, pos.qtyOpen)
      : { grossUsd: 0, feesUsd: 0, netUsd: 0 };
    const totalNet = Number((pos.realizedUsd + remainingLeg.netUsd).toFixed(2));
    const hasLegacyPartials = Array.isArray(pos.partials) && pos.partials.length > 0;
    const priorGross = Number.isFinite(Number(pos.realizedGrossUsd)) ? Number(pos.realizedGrossUsd) : (hasLegacyPartials ? null : 0);
    const priorFees = Number.isFinite(Number(pos.feesUsd)) ? Number(pos.feesUsd) : (hasLegacyPartials ? null : 0);
    const totalGross = priorGross === null ? null : Number((priorGross + remainingLeg.grossUsd).toFixed(2));
    const totalFees = priorFees === null ? null : Number((priorFees + remainingLeg.feesUsd).toFixed(2));
    const initialQty = Number(pos.qtyInitial) || Number(pos.qtyOpen) || 0;
    let rec = {
      id: pos.id,
      source: 'PAPER_RADAR',
      sourcePipeline: pos.sourcePipeline || 'LOCAL_PAPERBOT',
      signalId: pos.signalId || null,
      signalCycle: pos.signalCycle ?? null,
      signalTs: pos.signalTs ?? null,
      signalScore: pos.signalScore ?? null,
      signalScoreRaw: pos.signalScoreRaw ?? null,
      signalScoreThreshold: pos.signalScoreThreshold ?? null,
      signalMlProb: pos.signalMlProb ?? null,
      signalNeuralVerdict: pos.signalNeuralVerdict || '',
      signalStats: pos.signalStats || null,
      signalMetrics: pos.signalMetrics || null,
      signalAudit: pos.signalAudit || null,
      engineControlSnapshot: pos.engineControlSnapshot || null,
      stopModeApplied: pos.stopModeApplied || pos.stopMode || 'Não capturado',
      signalReasons: Array.isArray(pos.signalReasons) ? pos.signalReasons.slice(0, 12) : [],
      symbol: pos.symbol,
      tf: pos.tf,
      side: pos.side,
      leverage: pos.leverage,
      strategyName: pos.strategyName,
      entry: pos.entry,
      exit: exitPx,
      initialStop: Number(pos.initialStop) || pos.stop,
      finalStop: pos.stop,
      liq1: pos.initialLiq1 || pos.liq1,
      liq2: pos.initialLiq2 || pos.liq2,
      target: pos.initialTarget || pos.target,
      qtyInitial: initialQty,
      qtyClosed: initialQty,
      qtyRemaining: 0,
      notionalInitial: pos.notionalInitial,
      marginUsd: pos.marginUsd,
      grossUsd: totalGross,
      feesUsd: totalFees,
      realizedUsd: Number(pos.realizedUsd) || 0,
      netUsd: totalNet,
      netPct: Number(((totalNet / Math.max(1, pos.notionalInitial)) * 100).toFixed(2)),
      roePct: Number(((totalNet / Math.max(1, pos.marginUsd)) * 100).toFixed(2)),
      maxWavePct: Number((pos.maxFavorablePct || 0).toFixed(2)),
      maxAdversePct: Number((pos.maxAdversePct || 0).toFixed(2)),
      oiTrend: pos.oiTrend,
      partials: Array.isArray(pos.partials) ? pos.partials.slice() : [],
      partialCount: Math.max(Array.isArray(pos.partials) ? pos.partials.length : 0, Number(Boolean(pos.hitLiq1)) + Number(Boolean(pos.hitLiq2))),
      beLocked: Boolean(pos.beLocked),
      hitLiq1: Boolean(pos.hitLiq1),
      hitLiq2: Boolean(pos.hitLiq2),
      vacuumWarned: Boolean(pos.vacuumWarned),
      openedAt: Number(pos.openedAt) || null,
      openedSec: Number.isFinite(Number(pos.openedAt)) ? Math.floor(Number(pos.openedAt) / 1000) : null,
      telegramEntryStatus: pos.telegramEntryStatus || 'untracked',
      telegramEntrySentAt: Number(pos.telegramEntrySentAt) || 0,
      telegramEntryMessageId: pos.telegramEntryMessageId || null,
      reason: reason || 'MANUAL',
      closedAt: Date.now()
    };

    const ledger = getPaperLedger();
    if (!ledger) {
      pos.closeInProgress = false;
      pos.closeSyncPending = true;
      saveAll();
      notifyToast('⚠️ Fechamento aguardando conexão com o ledger Paper.', 'warn');
      return { ok: false, reason: 'ledger_paper_indisponivel' };
    }
    let canonicalClose;
    try {
      canonicalClose = await ledger.closePosition(pos.id, rec);
      if (!canonicalClose.ok) {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        saveAll();
        notifyToast('⚠️ Fechamento Paper pendente de reconciliação: ' + (canonicalClose.reason || 'ledger'), 'warn');
        return { ok: false, reason: canonicalClose.reason || 'ledger_close_pending' };
      }
      pos.closeSyncPending = false;
    } catch (ledgerError) {
      pos.closeInProgress = false;
      pos.closeSyncPending = true;
      saveAll();
      notifyToast('⚠️ Fechamento Paper não confirmado: ' + (ledgerError?.message || ledgerError), 'warn');
      return { ok: false, reason: ledgerError?.message || 'ledger_close_error' };
    }

    const currentIdx = runtime.openPositions.findIndex((position) => position.id === posId);
    if (currentIdx < 0) return { ok: true, idempotent: true, record: canonicalClose.position?.closeRecord || rec };

    const journaledRecord = (Array.isArray(runtime.journal) ? runtime.journal : [])
      .find((row) => String(row.id) === String(posId));
    const alreadyJournaled = Boolean(journaledRecord);
    const storedCloseRecord = canonicalClose.idempotent === true
      ? canonicalClose.position?.closeRecord
      : null;
    if (canonicalClose.idempotent === true) {
      if (storedCloseRecord) rec = storedCloseRecord;
      else if (journaledRecord) rec = journaledRecord;
      else {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        saveAll();
        return { ok: false, reason: 'Posição já CLOSED no ledger sem closeRecord recuperável.' };
      }
    }
    const totalRecordedNet = Number(rec.netUsd);
    // Partial legs have already been credited to local equity while the position
    // remained open. On a normal close add only the remaining leg; on an
    // idempotent recovery subtract the locally realized partials from total PnL.
    const netToApply = canonicalClose.idempotent === true
      ? totalRecordedNet - (Number(pos.realizedUsd) || 0)
      : remainingLeg.netUsd;
    if (!alreadyJournaled) {
      if (!Number.isFinite(netToApply) || !Number.isFinite(totalRecordedNet)) {
        pos.closeInProgress = false;
        pos.closeSyncPending = true;
        saveAll();
        return { ok: false, reason: 'closeRecord sem netUsd confiável; fechamento aguardando reconciliação.' };
      }
      runtime.equity += netToApply;
      if (totalRecordedNet < -0.05) {
        runtime.consecutiveLosses += 1;
        if (runtime.consecutiveLosses >= 2) runtime.pauseUntilTs = Date.now() + 60 * 60000;
      } else if (totalRecordedNet > 0.05) {
        runtime.consecutiveLosses = 0;
      }
      runtime.journal.unshift(rec);
      if (runtime.journal.length > 400) runtime.journal.length = 400;
    }

    runtime.openPositions.splice(currentIdx, 1);
    saveAll();
    ensureLiveStreams();
    renderModalBodyIfOpen();
    root.dispatchEvent(new CustomEvent('eq5:paperbot-closed', { detail: rec }));
    root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: rec }));

    const ic = rec.netUsd >= 0 ? '✅' : '🔴';
    notifyToast(`${ic} ${rec.symbol}: ${fmtSigned(rec.netUsd, 2, ' USD')} (${fmtSigned(rec.roePct, 1, '% ROE')})`, rec.netUsd >= 0 ? 'ok' : 'bad');

    if (cfg.notifyClose) {
      sendTelegram([
        `${ic} <b>TRADE ENCERRADO — ${rec.symbol} (${rec.side} ${rec.leverage}x)</b>`,
        `🏁 Motivo: <b>${esc(rec.reason)}</b>`,
        `🎯 <code>$${fmtPrice(rec.entry)}</code> ➔ <code>$${fmtPrice(rec.exit)}</code>`,
        `💰 Líquido (pós-0,15%): <b>${fmtSigned(rec.netUsd, 2, ' USD')}</b> (<b>${fmtSigned(rec.roePct, 1, '% ROE')}</b>)`,
        `🏦 Banca Paper: <b>$${runtime.equity.toFixed(2)}</b>`
      ].join('\n'), `CL_${rec.id}`);
    }
    return { ok: true, idempotent: Boolean(canonicalClose.idempotent || alreadyJournaled), record: rec };
  }

  /* 4. WEBSOCKET BINANCE USD-M + FALLBACK REST 12s + LISTENERS */
  function ensureLiveStreams() {
    const syms = Array.from(new Set(runtime.openPositions.map((p) => p.symbol)));
    const nextKey = syms.slice().sort().join(',');
    if (!syms.length) {
      if (ws) { try { ws.close(); } catch (_) {} ws = null; wsKey = ''; }
      return;
    }
    if (ws && wsKey === nextKey && ws.readyState <= 1) return;
    if (ws) { try { ws.close(); } catch (_) {} ws = null; }
    wsKey = nextKey;

    try {
      const sock = new WebSocket(`wss://fstream.binance.com/stream?streams=${syms.map((s) => `${s.toLowerCase()}@miniTicker`).join('/')}`);
      ws = sock;
      sock.onmessage = (ev) => {
        try {
          const d = JSON.parse(ev.data)?.data;
          const px = parseFloat(d?.c);
          if (!d?.s || !Number.isFinite(px) || px <= 0) return;
          livePrices[d.s] = px;
          runtime.openPositions.filter((p) => p.symbol === d.s).forEach((p) => {
            evaluatePositionTick(p, px).catch((err) => console.warn('[PAPER-TICK]', err));
          });
          root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: { symbol: d.s } }));
          updateLiveRowsDom();
        } catch (_) {}
      };
      sock.onclose = () => { if (runtime.openPositions.length) setTimeout(ensureLiveStreams, 3500); };
    } catch (_) {}
  }

  async function pollRestFallback() {
    if (!runtime.openPositions.length) return;
    for (const sym of Array.from(new Set(runtime.openPositions.map((p) => p.symbol)))) {
      try {
        const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${sym}`);
        const d = r.ok ? await r.json() : null;
        const px = parseFloat(d?.price);
        if (Number.isFinite(px) && px > 0) {
          livePrices[sym] = px;
          for (const position of runtime.openPositions.filter((p) => p.symbol === sym)) {
            await evaluatePositionTick(position, px);
          }
          root.dispatchEvent(new CustomEvent('eq5:paperbot-account-updated', { detail: { symbol: sym } }));
        }
      } catch (_) {}
    }
    updateLiveRowsDom();
  }

  async function checkPendingOrderBridge() {
    if (!cfg.autoFromPending4d) return;
    const ord = safeRead(PENDING_ORDER_KEY, null);
    if (!ord?.symbol || !ord?.ts || Number(ord.ts) <= Number(runtime.lastPendingTs || 0)) return;
    if (Number(runtime.lastPendingAttemptTs) === Number(ord.ts) && Date.now() - Number(runtime.lastPendingAttemptAt || 0) < 30000) return;
    const ageMs = Date.now() - Number(ord.ts);
    if (!Number.isFinite(ageMs) || ageMs < -30000 || ageMs > 120000) {
      runtime.lastPendingTs = Number(ord.ts);
      saveAll();
      return;
    }
    runtime.lastPendingAttemptTs = Number(ord.ts);
    runtime.lastPendingAttemptAt = Date.now();
    const result = await openPaperPosition(ord, { manual: false, source: 'Ponte Ativa Chart/Backtest' });
    if (result && result.ok) {
      runtime.lastPendingTs = Number(ord.ts);
      saveAll();
      const banner = document.getElementById('pendingOrderBanner');
      if (banner) banner.classList.add('hidden');
    } else {
      if (String(result?.reason || '').includes('já aberta')) runtime.lastPendingTs = Number(ord.ts);
      saveAll();
      notifyToast('🛡️ Ponte Ativa não abriu ' + ord.symbol + ': ' + (result?.reason || 'abertura recusada'), 'warn');
      root.dispatchEvent(new CustomEvent('eq5:paperbot-bridge-veto', { detail: { order: ord, reason: result?.reason || 'abertura_recusada' } }));
    }
  }

  function exportJournalCsv() {
    const hdr = [
      'ID', 'Origem', 'Data_Abertura', 'Data_Fechamento', 'Ativo', 'TF', 'Lado', 'Alavancagem',
      'Estrategia', 'Entrada', 'Stop_Inicial', 'Stop_Final', 'Liq1', 'Liq2', 'Surf',
      'Qtd_Inicial', 'Qtd_Fecha', 'Notional', 'Margem', 'Gross_USD', 'Fees_USD', 'Net_USD',
      'Retorno_Pct', 'ROE_Pct', 'MFE_Pct', 'MAE_Pct', 'Parciais', 'Motivo', 'Telegram',
      'Realized_USD', 'Partials_JSON', 'Net_Reconciliation_Delta_USD'
    ];
    const escCsv = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const reconciliationDelta = (trade) => {
      const raw = [trade.grossUsd, trade.feesUsd, trade.netUsd];
      if (raw.some((value) => value === null || value === undefined || value === '')) return '';
      const values = raw.map(Number);
      if (!values.every(Number.isFinite)) return '';
      return Number((values[2] - (values[0] - values[1])).toFixed(6));
    };
    const lines = runtime.journal.map((j) => [
      j.id, 'Paper Bot Radar', j.openedAt, j.closedAt, j.symbol, j.tf, j.side, j.leverage,
      j.strategyName, j.entry, j.initialStop, j.finalStop, j.liq1, j.liq2, j.target,
      j.qtyInitial, j.qtyClosed, j.notionalInitial, j.marginUsd, j.grossUsd, j.feesUsd, j.netUsd,
      j.netPct, j.roePct, j.maxWavePct, j.maxAdversePct, j.partialCount, j.reason, j.telegramEntryStatus,
      j.realizedUsd, Array.isArray(j.partials) ? JSON.stringify(j.partials) : '', reconciliationDelta(j)
    ].map(escCsv).join(','));
    const blob = new Blob(['\uFEFF' + [hdr.map(escCsv).join(',')].concat(lines).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `encryptos_paperbot_diario_${runtime.dayKey}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  /* 5. HUD STEALTH CARBONO (BOTÃO NO TOPO + BOTTOM-SHEET MOBILE iOS) */
  function updateHeaderBadge() {
    const btn = document.getElementById('eq-ptg-header-btn');
    if (!btn) return;
    const n = runtime.openPositions.length;
    const dot = cfg.enabled ? ((cfg.tgEnabled && cfg.botToken && cfg.chatId) ? '#00ff88' : '#22c55e') : '#9ca3af';
    btn.innerHTML = `<span style="width:7px;height:7px;border-radius:99px;background:${dot};display:inline-block"></span><span>🤖📲 Paper+TG</span><strong style="color:${n > 0 ? '#00ff88' : '#d4d4d8'}">${n}</strong>`;
  }

  function openPositionDossier(pos) {
    if (!pos) return;
    const audit = pos.signalAudit && typeof pos.signalAudit === 'object' ? pos.signalAudit : {};
    const metrics = audit.metrics || pos.signalMetrics || {};
    const plan = audit.plan || {};
    const macro = audit.macroContext || audit.macro || {};
    const layers = macro.layers || pos.engineControlSnapshot?.mtf || {};
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100020;background:rgba(0,0,0,.88);display:flex;align-items:flex-end;justify-content:center;padding:8px';
    const val = (v) => v === null || v === undefined || v === '' ? 'Não capturado' : (typeof v === 'number' ? String(Number(v.toFixed(4))) : String(v));
    const cell = (label, value) => '<div style="padding:8px;background:#111116;border:1px solid #292932;border-radius:9px;min-width:0"><div style="font-size:9px;color:#92929d;margin-bottom:3px">' + esc(label) + '</div><strong style="font-size:11px;color:#f4f4f5;overflow-wrap:anywhere">' + esc(val(value)) + '</strong></div>';
    const reasons = Array.isArray(pos.signalReasons) ? pos.signalReasons : (Array.isArray(audit.reasons) ? audit.reasons : []);
    overlay.innerHTML = '<section style="width:100%;max-width:560px;max-height:88dvh;overflow:auto;background:#0c0c0e;border:1px solid #32323b;border-radius:18px;padding:14px;color:#f4f4f5;font-family:Inter,system-ui,sans-serif">' +
      '<header style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><div><strong style="font-size:15px">' + esc(pos.symbol) + ' · Dossiê</strong><div style="font-size:10px;color:#92929d">' + esc(pos.strategyName || 'Estratégia') + ' · ' + esc(pos.tf || '--') + ' · ' + esc(pos.side || '--') + '</div></div><button type="button" data-dossier-close style="padding:7px 10px;background:#22222a;border:1px solid #393943;border-radius:8px;color:#fff">Fechar</button></header>' +
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px">' +
      cell('Entrada',pos.entry) + cell('Saída / preço atual',pos.exit ?? pos.lastPrice) + cell('Stop aplicado',pos.finalStop ?? pos.stop) + cell('Tipo de stop',pos.stopModeApplied || pos.stopMode) +
      cell('Alavancagem',pos.leverage) + cell('Score',pos.signalScore) + cell('ML',pos.signalMlProb) + cell('ATR %',metrics.atrPct) +
      cell('EMA29 distância %',metrics.distEma29Pct) + cell('Risco %',pos.engineControlSnapshot?.risk?.riskPerTradePct) +
      cell('TF macro primário',macro.primary?.timeframe || layers.macroPrimaryTf) + cell('Viés macro primário',macro.primary?.bias) +
      cell('TF macro secundário',macro.secondary?.timeframe || layers.macroSecondaryTf) + cell('Viés macro secundário',macro.secondary?.bias) +
      cell('Confirmação',macro.confirmation?.timeframe || layers.confirmationTf) + cell('Entrada TF',pos.tf || layers.entryTf) +
      cell('Stop plano',plan.stop) + cell('Alvo plano',plan.target) + '</div>' +
      '<div style="margin-top:10px;padding:10px;background:#111116;border:1px solid #292932;border-radius:9px"><strong style="font-size:11px">Motivos / auditoria</strong><div style="font-size:10px;color:#c5c5ce;margin-top:6px;line-height:1.5">' +
      (reasons.length ? reasons.map(x => esc(x)).join('<br>') : 'Não capturado') + '</div></div>' +
      '<div style="font-size:9px;color:#777;margin-top:8px">Configuração aplicada: ' + esc(pos.engineControlUpdatedAt ? new Date(pos.engineControlUpdatedAt).toLocaleString() : 'Não capturado') + '</div></section>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay || ev.target.closest('[data-dossier-close]')) overlay.remove(); });
  }

  function renderJournalDossierRows() {
    return '<div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;margin-top:10px"><strong style="font-size:12px;color:#fff">📚 Histórico recente (' + runtime.journal.length + ')</strong>' +
      (runtime.journal.slice(0, 6).map((j) => '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid #232329;font-size:10px"><div><strong>' + esc(j.symbol) + '</strong> <span style="color:' + (Number(j.netUsd) >= 0 ? '#00ff88' : '#ff4769') + '">' + esc(j.side) + ' · ' + fmtSigned(j.roePct, 1, '% ROE') + '</span><div style="color:#8a8a95">' + esc(j.strategyName || 'Estratégia') + ' · ' + esc(j.tf || '--') + '</div></div><button type="button" data-ptg-journal="' + esc(j.id) + '" style="padding:5px 8px;background:#141418;border:1px solid #32323b;border-radius:7px;color:#00ff88">Detalhes</button></div>').join('') || '<div style="font-size:10px;color:#8a8a95;margin-top:7px">Nenhuma operação encerrada.</div>') + '</div>';
  }
  function updateLiveRowsDom() {
    const eqEl = document.getElementById('eq-ptg-equity-val');
    if (eqEl) eqEl.textContent = `$${runtime.equity.toFixed(2)}`;
    runtime.openPositions.forEach((pos) => {
      const el = document.getElementById(`eq-ptg-pnl-${pos.id}`);
      if (!el) return;
      const px = livePrices[pos.symbol] || pos.lastPrice || pos.entry;
      const net = calcLegNetUsd(pos.side, pos.entry, px, pos.qtyOpen) + pos.realizedUsd;
      const roe = (net / Math.max(1, pos.marginUsd)) * 100;
      el.textContent = `${fmtSigned(net, 2, ' USD')} (${fmtSigned(roe, 1, '%')})`;
      el.style.color = net >= 0 ? '#00ff88' : '#ff1e42';
    });
  }

  function mountHeaderButton() {
    if (document.getElementById('eq-ptg-header-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'eq-ptg-header-btn';
    btn.type = 'button';
    btn.addEventListener('click', openModal);
    const bar = document.querySelector('header .flex.items-center.gap-1\\.5, header .flex.items-center.gap-2, header nav');
    if (bar) {
      btn.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font:700 11px Inter,system-ui,sans-serif;cursor:pointer;font-variant-numeric:tabular-nums';
      bar.appendChild(btn);
    } else {
      btn.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:12px;z-index:9990;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:11px;background:#0c0c0e;border:1px solid #32323b;color:#f4f4f5;font:700 11px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.6);font-variant-numeric:tabular-nums';
      document.body.appendChild(btn);
    }
    updateHeaderBadge();
  }

  function openModal() {
    let m = document.getElementById('eq-ptg-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'eq-ptg-modal';
      m.style.cssText = 'position:fixed;inset:0;z-index:99980;background:rgba(5,5,6,.82);backdrop-filter:blur(6px);display:flex;align-items:flex-end;justify-content:center';
      m.addEventListener('click', (e) => { if (e.target === m) m.style.display = 'none'; });
      document.body.appendChild(m);
    }
    m.style.display = 'flex';
    renderModalBodyIfOpen();
  }

  function renderModalBodyIfOpen() {
    const m = document.getElementById('eq-ptg-modal');
    if (!m || m.style.display === 'none') return;
    const wins = runtime.journal.filter((j) => j.netUsd > 0).length;
    const wr = runtime.journal.length ? Math.round((wins / runtime.journal.length) * 100) : 0;

    m.innerHTML = `
      <div style="width:100%;max-width:560px;max-height:88dvh;overflow-y:auto;background:#0c0c0e;border:1px solid #232329;border-radius:20px 20px 0 0;padding:16px 16px calc(20px + env(safe-area-inset-bottom,0px));color:#f4f4f5;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
          <div>
            <div style="font-size:14px;font-weight:800;color:#fff">🤖📲 Paper Bot Live &amp; Alertas Telegram</div>
            <div style="font-size:11px;color:#8a8a95">Custos 0,15% • WebSocket USD-M • Vácuo 15s • Guardião</div>
          </div>
          <button type="button" id="eq-ptg-x" style="padding:6px 10px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-weight:800">✕</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;text-align:center">
          <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:8px">
            <div style="font-size:10px;color:#8a8a95">Banca Paper</div>
            <strong id="eq-ptg-equity-val" style="font-size:13px;color:#00ff88;font-family:'JetBrains Mono',monospace">$${runtime.equity.toFixed(2)}</strong>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:8px">
            <div style="font-size:10px;color:#8a8a95">Abertas / Turno</div>
            <strong style="font-size:13px;color:#fff;font-family:'JetBrains Mono',monospace">${runtime.openPositions.length} / ${runtime.tradesToday}t</strong>
          </div>
          <div style="background:#050506;border:1px solid #232329;border-radius:12px;padding:8px">
            <div style="font-size:10px;color:#8a8a95">Win Rate (${runtime.journal.length}t)</div>
            <strong style="font-size:13px;color:${wr >= 58 ? '#00ff88' : '#d4d4d8'};font-family:'JetBrains Mono',monospace">${wr}%</strong>
          </div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;margin-bottom:8px">
            <strong style="font-size:12px;color:#fff">📲 1. Telegram (@BotFather)</strong>
            <label style="font-size:11px;color:#00ff88;font-weight:700;display:flex;align-items:center;gap:5px">
              <input type="checkbox" id="eq-ptg-tg-on" ${cfg.tgEnabled ? 'checked' : ''} /> Alertas ON
            </label>
          </div>
          <div style="display:grid;gap:8px">
            <input id="eq-ptg-token" type="password" placeholder="Bot Token (123456:ABC...)" value="${esc(cfg.botToken)}" style="width:100%;padding:9px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace;box-sizing:border-box" />
            <div style="display:flex;gap:6px">
              <input id="eq-ptg-chatid" type="text" placeholder="Chat ID" value="${esc(cfg.chatId)}" style="flex:1;padding:9px 10px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;font-family:'JetBrains Mono',monospace;box-sizing:border-box" />
              <button type="button" id="eq-ptg-find" style="padding:0 12px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#00ff88;font-weight:800;font-size:11px;white-space:nowrap">🔍 Puxar ID</button>
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" id="eq-ptg-save" style="flex:1;padding:9px;border-radius:10px;background:#00ff88;color:#050506;font-weight:800;font-size:12px">💾 Salvar Tudo</button>
              <button type="button" id="eq-ptg-test" style="padding:9px 12px;border-radius:10px;background:#141418;border:1px solid #32323b;color:#f4f4f5;font-weight:700;font-size:11px">📨 Testar TG</button>
            </div>
          </div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px;margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;margin-bottom:8px">
            <strong style="font-size:12px;color:#fff">⚙️ 2. Preset Operacional (controlado pelo Desk)</strong>
            <label style="font-size:11px;color:#22c55e;font-weight:700;display:flex;align-items:center;gap:5px">
              <input type="checkbox" id="eq-ptg-on" ${cfg.enabled ? 'checked' : ''} disabled /> Bot Ativo (Desk)
            </label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <div>
              <span style="font-size:10px;color:#8a8a95;display:block;margin-bottom:3px">Modo de Risco</span>
              <select id="eq-ptg-mode" disabled style="width:100%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;font-weight:700">
                <option value="PRESET_10X" ${cfg.mode === 'PRESET_10X' ? 'selected' : ''}>10x • Margem Fixa</option>
                <option value="GUARDIAN_05" ${cfg.mode === 'GUARDIAN_05' ? 'selected' : ''}>Guardião 0,5%</option>
              </select>
            </div>
            <div>
              <span style="font-size:10px;color:#8a8a95;display:block;margin-bottom:3px">Margem $ / 0x0 ROE%</span>
              <div style="display:flex;gap:5px">
                <input id="eq-ptg-mrg" type="number" value="${cfg.marginUsd}" style="width:50%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px" />
                <input id="eq-ptg-be" type="number" value="${cfg.beTriggerRoePct}" disabled style="width:50%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#00ff88;font-size:16px" />
              </div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center">
            <div>
              <span style="font-size:10px;color:#8a8a95;display:block;margin-bottom:3px">Piso OI_Trend (Loop)</span>
              <input id="eq-ptg-oi" type="number" step="0.5" value="${cfg.minOiTrend}" disabled style="width:100%;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #32323b;color:#fff;font-size:16px;box-sizing:border-box" />
            </div>
            <label style="font-size:11px;color:#d4d4d8;display:flex;align-items:center;gap:6px;padding-top:14px">
              <input type="checkbox" id="eq-ptg-oos" ${cfg.requireOosPositive ? 'checked' : ''} disabled /> Exigir Backtest/OOS+ (Desk)
            </label>
          </div>
          <div style="font-size:10px;color:#8a8a95;margin-top:8px">Estado, alavancagem, BE, OI, OOS e timeframe são definidos no Desk. Este painel apenas espelha esses parâmetros; configure aqui somente as notificações Telegram e a margem visual local.</div>
        </div>

        <div style="background:#050506;border:1px solid #232329;border-radius:14px;padding:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong style="font-size:12px;color:#fff">📡 3. Posições Ao Vivo (${runtime.openPositions.length})</strong>
            <div style="display:flex;gap:6px">
              <button type="button" id="eq-ptg-sim" style="padding:5px 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#d4d4d8;font-size:10.5px;font-weight:700">⚡ Simular BTC</button>
              <button type="button" id="eq-ptg-csv" style="padding:5px 9px;border-radius:8px;background:#141418;border:1px solid #32323b;color:#00ff88;font-size:10.5px;font-weight:700">⬇️ Diário CSV</button>
            </div>
          </div>
          ${runtime.openPositions.length === 0 ? `<div style="font-size:11px;color:#8a8a95;padding:6px 0">Aguardando sinais A+ do Radar Loop ou cliques em "🚀 Copiar &amp; Paper Bot".</div>` : runtime.openPositions.map((p) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px;border-radius:10px;background:#0c0c0e;border:1px solid #232329;margin-bottom:6px;font-size:11px">
              <div>
                <strong style="color:#fff">${esc(p.symbol)}</strong>
                <span style="color:${p.side === 'LONG' ? '#00ff88' : '#ff1e42'};font-weight:800"> ${p.side} ${p.leverage}x</span>
                ${p.beLocked ? '<span style="color:#00ff88;font-size:10px"> • 🛡️0x0</span>' : ''}
                <div style="color:#8a8a95;font-size:10px">Ent $${fmtPrice(p.entry)} • Stop $${fmtPrice(p.stop)}</div>
              </div>
              <div style="text-align:right">
                <strong id="eq-ptg-pnl-${p.id}" style="display:block;font-family:'JetBrains Mono',monospace">$0.00</strong>
                <button type="button" data-ptg-detail="${p.id}" style="margin-top:3px;padding:2px 7px;border-radius:6px;background:#232329;color:#00ff88;font-weight:800;font-size:10px">Detalhes</button>
                <button type="button" data-ptg-cl="${p.id}" style="margin-top:3px;padding:2px 7px;border-radius:6px;background:#232329;color:#ff1e42;font-weight:800;font-size:10px">Fechar</button>
              </div>
            </div>
          `).join('')}
        </div>
        ${renderJournalDossierRows()}
      </div>
    `;

    updateLiveRowsDom();
    document.getElementById('eq-ptg-x')?.addEventListener('click', () => { m.style.display = 'none'; });

    const pullForm = () => {
      cfg.tgEnabled = Boolean(document.getElementById('eq-ptg-tg-on')?.checked);
      cfg.botToken = String(document.getElementById('eq-ptg-token')?.value || '').trim();
      cfg.chatId = String(document.getElementById('eq-ptg-chatid')?.value || '').trim();
      // Operational switch and strategy thresholds are owned by Desk; only local paper-account/notification fields are saved here.
      cfg.marginUsd = Math.max(5, Number(document.getElementById('eq-ptg-mrg')?.value) || 50);
      saveAll();
    };

    document.getElementById('eq-ptg-save')?.addEventListener('click', () => { pullForm(); notifyToast('💾 Paper Bot + Telegram salvos!', 'ok'); });

    document.getElementById('eq-ptg-find')?.addEventListener('click', async () => {
      notifyToast('🔍 Consultando Telegram...', 'info');
      const r = await discoverTelegramChatId(document.getElementById('eq-ptg-token')?.value);
      if (r.ok) {
        const inp = document.getElementById('eq-ptg-chatid');
        if (inp) inp.value = r.chatId;
        pullForm();
        notifyToast(`✅ Chat ID ${r.chatId} (${r.title}) preenchido!`, 'ok');
      } else {
        notifyToast(`⚠️ ${r.msg}`, 'warn');
      }
    });

    document.getElementById('eq-ptg-test')?.addEventListener('click', async () => {
      pullForm();
      cfg.tgEnabled = true;
      saveAll();
      const r = await sendTelegram([
        `⚡ <b>ENCRYPTOS QUANT v5 — CONECTADO</b>`,
        `🤖 Modo: <b>${cfg.mode === 'PRESET_10X' ? '10x • 0x0 +' + cfg.beTriggerRoePct + '% ROE' : 'Guardião 0,5%'}</b>`,
        `🛡️ Filtro OI_Trend ≥ <b>${cfg.minOiTrend}</b> | Banca: <b>$${runtime.equity.toFixed(2)}</b>`
      ].join('\n'));
      notifyToast(r.ok ? '📨 Alerta recebido no seu Telegram!' : '❌ Confira Bot Token e Chat ID.', r.ok ? 'ok' : 'bad');
      renderModalBodyIfOpen();
    });

    document.getElementById('eq-ptg-sim')?.addEventListener('click', async () => {
      pullForm();
      let px = livePrices.BTCUSDT || 0;
      if (!px) {
        try { const d = await (await fetch('https://fapi.binance.com/fapi/v1/ticker/price?symbol=BTCUSDT')).json(); px = parseFloat(d.price) || 95000; } catch (_) { px = 95000; }
      }
      await openPaperPosition({ symbol: 'BTCUSDT', tf: '15m', side: 'LONG', entry: px, leverage: cfg.leverage, strategyName: 'Simulação Ao Vivo WS' }, { manual: true });
    });

    document.getElementById('eq-ptg-csv')?.addEventListener('click', exportJournalCsv);

    m.querySelectorAll('[data-ptg-detail]').forEach((b) => {
      b.addEventListener('click', () => {
        const pos = runtime.openPositions.find((x) => x.id === b.getAttribute('data-ptg-detail'));
        if (pos) openPositionDossier(pos);
      });
    });

    m.querySelectorAll('[data-ptg-journal]').forEach((b) => {
      b.addEventListener('click', () => {
        const rec = runtime.journal.find((x) => x.id === b.getAttribute('data-ptg-journal'));
        if (rec) openPositionDossier(rec);
      });
    });

    m.querySelectorAll('[data-ptg-cl]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = b.getAttribute('data-ptg-cl');
        const pos = runtime.openPositions.find((x) => x.id === id);
        await closePaperPosition(id, pos ? (livePrices[pos.symbol] || pos.lastPrice || pos.entry) : 0, '🖐️ FECHAMENTO MANUAL');
      });
    });
  }

  async function restoreCanonicalPositions() {
    const ledger = getPaperLedger();
    if (!ledger || typeof ledger.read !== 'function') return { ok: false, reason: 'ledger_indisponivel', restored: 0, closedRecovered: 0 };
    const ledgerState = await ledger.read();
    const positions = ledgerState && ledgerState.positions && typeof ledgerState.positions === 'object'
      ? ledgerState.positions : {};
    if (!Array.isArray(runtime.journal)) runtime.journal = [];
    let restored = 0;
    let closedRecovered = 0;

    for (const canonical of Object.values(positions)) {
      if (String(canonical?.source || '').toUpperCase() !== 'PAPER_RADAR') continue;
      const id = String(canonical.id || '');
      if (!id) continue;
      const status = String(canonical.status || '').toUpperCase();
      const localIdx = runtime.openPositions.findIndex((position) => String(position.id) === id);
      if (status === 'CLOSED') {
        if (localIdx < 0 && canonical.closeRecord && !runtime.journal.some((row) => String(row.id) === id)) {
          runtime.journal.unshift(canonical.closeRecord);
          closedRecovered++;
        }
        if (localIdx >= 0) {
          const localPosition = runtime.openPositions[localIdx];
          runtime.openPositions.splice(localIdx, 1);
          const closedRecord = canonical.closeRecord;
          if (closedRecord && !runtime.journal.some((row) => String(row.id) === id)) {
            const totalNetUsd = Number(closedRecord.netUsd);
            const alreadyRealizedLocally = Number(localPosition?.realizedUsd) || 0;
            const remainingNetUsd = totalNetUsd - alreadyRealizedLocally;
            if (Number.isFinite(remainingNetUsd) && Number.isFinite(totalNetUsd) &&
                !(Number(ledgerState.account?.equityUsd) > 0)) {
              runtime.equity += remainingNetUsd;
              if (totalNetUsd < -0.05) {
                runtime.consecutiveLosses += 1;
                if (runtime.consecutiveLosses >= 2) runtime.pauseUntilTs = Date.now() + 60 * 60000;
              } else if (totalNetUsd > 0.05) {
                runtime.consecutiveLosses = 0;
              }
            }
            runtime.journal.unshift(closedRecord);
          }
          closedRecovered++;
        }
        continue;
      }
      if (!['OPEN', 'CLOSING'].includes(status) || localIdx >= 0) continue;
      if (!canonical.snapshot || typeof canonical.snapshot !== 'object') {
        console.warn('[PAPER-LEDGER-ORPHAN]', id, 'sem snapshot; posição mantida no ledger e não será duplicada.');
        continue;
      }
      const recovered = Object.assign({}, canonical.snapshot, {
        id,
        source: 'PAPER_RADAR',
        paperReservationId: canonical.reservationId || canonical.snapshot.paperReservationId || null,
        ledgerRecoveredAt: Date.now()
      });
      runtime.openPositions.unshift(recovered);
      restored++;
    }

    if (Number(ledgerState.account?.equityUsd) > 0) {
      runtime.equity = Number(ledgerState.account.equityUsd);
    }
    if (ledgerState.migrations?.browser_v1) {
      const canonicalActiveIds = new Set(Object.values(positions).filter(function (position) {
        return String(position?.source || '').toUpperCase() === 'PAPER_RADAR' &&
          ['OPEN', 'CLOSING'].includes(String(position.status || '').toUpperCase());
      }).map(function (position) { return String(position.id || ''); }));
      for (let i = runtime.openPositions.length - 1; i >= 0; i--) {
        const local = runtime.openPositions[i];
        if (String(local.source || 'PAPER_RADAR').toUpperCase() !== 'PAPER_RADAR') continue;
        if (!canonicalActiveIds.has(String(local.id || ''))) {
          runtime.openPositions.splice(i, 1);
          closedRecovered++;
        }
      }
      for (const canonical of Object.values(positions)) {
        if (String(canonical?.source || '').toUpperCase() !== 'PAPER_RADAR' ||
            !['OPEN', 'CLOSING'].includes(String(canonical.status || '').toUpperCase()) ||
            !canonical.snapshot) continue;
        const local = runtime.openPositions.find(function (position) { return String(position.id) === String(canonical.id); });
        if (local) Object.assign(local, canonical.snapshot, {
          id: canonical.id, source: 'PAPER_RADAR',
          lastPrice: local.lastPrice || canonical.snapshot.lastPrice
        });
      }
    }

    if (restored || closedRecovered) {
      saveAll();
      ensureLiveStreams();
      renderModalBodyIfOpen();
      if (typeof root.dispatchEvent === 'function' && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-reconciled', {
          detail: { restored, closedRecovered, at: Date.now() }
        }));
        root.dispatchEvent(new root.CustomEvent('eq5:paperbot-account-updated', {
          detail: { restored, closedRecovered }
        }));
      }
    }
    return { ok: true, restored, closedRecovered, revision: ledgerState.revision || 0 };
  }

  function boot() {
    mountHeaderButton();
    root.addEventListener('eq5:engine-control-changed', (ev) => {
      const detail = ev?.detail || {};
      if (detail.config) applyOperationalConfig({ engineControl: detail.config, operational: detail.operational || null });
    });
    root.addEventListener('storage', (ev) => {
      if (ev && ev.key === 'eq5_engine_control_config_v1' && ev.newValue) {
        try {
          const shared = JSON.parse(ev.newValue);
          applyOperationalConfig({ engineControl: shared });
        } catch (_) {}
      } else if (ev && ev.key === 'eq5_engine_operational_state_v1' && ev.newValue) {
        try {
          const operational = JSON.parse(ev.newValue);
          if (applyOperationalState(operational)) saveAll();
        } catch (_) {}
      }
    });
    refreshOperationalConfig();
    restoreCanonicalPositions().catch((err) => console.warn('[PAPER-LEDGER-RESTORE]', err));
    setInterval(refreshOperationalConfig, 30000);
    root.addEventListener('eq94:eassets-data', (ev) => {
      const coins = ev?.detail?.coins || ev?.detail?.data || {};
      if (coins && typeof coins === 'object') {
        latestCoins = coins;
        auditLiveVacuumFromEassets().catch((err) => console.warn('[PAPER-EASSETS-TICK]', err));
      }
    });
    root.addEventListener('eq2:auto-signal', async (ev) => {
      if (!cfg.autoFromLoop) return;
      const d = ev?.detail || {};
      const sig = d.signal || d.hit || d;
      const plan = sig.livePlan || sig.tacticalPlan || sig.plan || sig;
      await openPaperPosition({
        id: sig.id || sig.signalId,
        signalId: sig.signalId || sig.id,
        sourcePipeline: sig.sourcePipeline || 'RADAR_AUTO_LOOP',
        cycleNumber: sig.cycleNumber,
        signalTs: sig.signalTs || sig.ts,
        score: sig.score,
        scoreRaw: sig.scoreRaw,
        scoreThreshold: sig.scoreThreshold,
        neuralVerdict: sig.neuralVerdict,
        mlProb: sig.mlProb,
        stats: sig.stats,
        signalMetrics: sig.signalMetrics,
        reasons: sig.reasons,
        signalAudit: sig.signalAudit || sig.audit || null,
        decisionContract: sig.decisionContract || sig.signalAudit || sig.audit || null,
        agents12: Array.isArray(sig.agents12) ? sig.agents12.slice(0, 12) : (sig.signalAudit?.agents12 || sig.audit?.agents12 || []),
        rootPillars: sig.rootPillars || sig.signalAudit?.audit?.rootFivePillars || sig.audit?.rootFivePillars || [],
        trapPillars: sig.trapPillars || sig.signalAudit?.audit?.trapPillars || sig.audit?.trapPillars || [],
        plan: sig.plan || sig.signalAudit?.plan || sig.audit?.plan || null,
        symbol: sig.symbol,
        tf: sig.tf || '15m',
        phase: sig.phase || sig.setupPhase || sig.signalAudit?.phase || sig.audit?.phase,
        strategyKey: sig.strategyKey || sig.strategy?.key,
        strategyName: sig.strategyName || sig.strategy?.name,
        isRootEntry: Boolean(sig.isRootEntry ?? sig.route?.isRootEntry ?? sig.signalAudit?.route?.isRootEntry ?? /^E1(?:_|\b)/i.test(String(sig.strategyKey || sig.strategyName || sig.strategy?.name || ''))),
        takerRatio: sig.takerRatio ?? sig.signalMetrics?.takerRatio,
        distEma29Pct: sig.distEma29Pct ?? sig.signalMetrics?.distEma29Pct,
        side: plan.side || sig.side || 'LONG',
        entry: plan.entry || sig.entry || sig.price,
        stop: plan.stop || sig.stop,
        liq1: plan.liq1 || sig.liq1,
        liq2: plan.liq2 || sig.liq2,
        target: plan.target || sig.target,
        leverage: sig.leverage || cfg.leverage,
        oiTrend: sig.oiTrend ?? sig.oi_trend ?? sig.signalMetrics?.oiTrend,
        trades: sig.stats?.totalExec ?? sig.trades,
        oosPct: sig.stats?.oosNetPct ?? sig.oosPct,
        strategyName: sig.strategyName || sig.strategy?.name || 'Radar Auto-Loop A+'
      }, { manual: false, source: 'Radar Auto-Loop A+' });
    });
    root.addEventListener('storage', (ev) => { if (ev.key === PENDING_ORDER_KEY) checkPendingOrderBridge().catch((err) => console.warn('[PAPER-BRIDGE]', err)); });

    // Processa ordem recente que já estava na Ponte quando a tela foi carregada.
    // Ordens antigas são mantidas para revisão, mas nunca executadas automaticamente.
    setInterval(() => checkPendingOrderBridge().catch((err) => console.warn('[PAPER-BRIDGE]', err)), 1600);
    setInterval(pollRestFallback, 12000);
    ensureLiveStreams();
    if (runtime.openPositions.length) pollRestFallback();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.EncryptosPaperTelegram = {
    VERSION: '1.0.0',
    openModal,
    openPaperPosition,
    closePaperPosition,
    sendTelegram,
    discoverTelegramChatId,
    exportJournalCsv,
    getConfig: () => Object.assign({}, cfg),
    applyOperationalConfig,
    refreshOperationalConfig,
    openPositionDossier,
    getState: () => runtime,
    resetDailyCounters,
    restoreCanonicalPositions
  };
})(window);
